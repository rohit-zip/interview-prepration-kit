# Design: Chat App (WhatsApp)

"Design WhatsApp" interview ka favourite hai kyunki isme har mushkil cheez ek saath aati hai: crores **long-lived connections**, real-time delivery jahan 1 second ka delay bhi dikhta hai, offline users, ticks (sent / delivered / read) jo kabhi galat na hon, message order jo kabhi na toote, groups jahan ek message 1,000 logon tak jaata hai, aur upar se end-to-end encryption jisme server message padh hi nahi sakta. [hld-03](#/topic/hld-03) mein WebSockets dekhe the, [hld-17](#/topic/hld-17) mein IDs aur idempotency, [hld-18](#/topic/hld-18) mein queues. Yahan sab jod ke ek poora messaging system banayenge.

## Problem and scope

Ek mobile-first messaging app: 1:1 aur group chats, text + media, delivery aur read receipts, online/last-seen, offline users ko push notification, aur end-to-end encryption. Scale: WhatsApp jaisa, crores daily users.

Clarifying questions (aur assumptions):

- **Scale?** ~50 crore (500M) DAU, har user ~40 messages/day bhejta hai.
- **Group size?** Max ~1,000 members (WhatsApp ki limit is range mein hai). Lakhs-member broadcast channels out of scope.
- **Multi-device?** Haan: ek phone + kuch linked devices (web/desktop). Har device ko message milna chahiye.
- **Message history server pe?** Server messages **store-and-forward** karta hai: jab tak saare devices tak deliver na ho, tab tak rakhta hai (max ~30 din), phir delete. Long-term history client pe (aur client ka encrypted backup, out of scope). Ye WhatsApp jaisa model hai; Telegram/Slack jaisa "server pe poori history" alternative trade-offs mein.
- **E2EE?** Haan, default. Server sirf ciphertext aur routing metadata dekhta hai.
- **Media?** Images, video, voice notes, documents (max ~100 MB+), object storage mein.
- **Voice/video calls?** Out of scope.

## Requirements

### Functional

1. 1:1 aur group messages (text, media, voice notes).
2. Receipts: **sent** (server ne le liya), **delivered** (recipient device pe pahuncha), **read** (recipient ne dekha). Group mein per-member info.
3. Offline user ko baad mein saare messages, sahi order mein; push notification.
4. Online / last seen / typing indicator.
5. Multi-device sync.
6. Media share.

### Non-functional

| Requirement | Target | Kyun |
|---|---|---|
| Delivery latency | p99 < 500 ms sender se online recipient tak (same region), p50 < 100 ms | Chat "real-time" lagni chahiye |
| Availability | 99.99% for send/receive | Log is pe roz depend karte hain |
| Durability | Server ne "sent" ack diya toh message kabhi lost nahi | Ek tick ka matlab promise hai |
| Ordering | Ek conversation ke andar sabko same order | "Haan" pehle aur sawaal baad mein dikhe toh matlab badal jaata hai |
| Exactly-once display | Retries se duplicate nahi dikhna chahiye | At-least-once delivery + dedup |
| Security | E2EE; server content nahi padh sakta | Privacy |
| Battery / data | Mobile pe kam bandwidth, kam wake-ups | Mobile-first |

### Out of scope

- Voice/video calls (WebRTC, TURN servers: alag design).
- Lakhs-member channels / communities ka broadcast.
- Search across message history (E2EE ki wajah se sirf client-side).
- Spam/abuse ML (metadata-based, mention only).

## Back-of-the-envelope estimates

| Quantity | Math / assumption | Result (approx) |
|---|---|---|
| DAU | assumption | 5 × 10^8 |
| Messages/day | 5 × 10^8 × 40 | 2 × 10^10 |
| Send QPS (avg) | 2 × 10^10 / 10^5 | ~2 lakh/s |
| Send QPS (peak, 3x; New Year midnight 5–10x) | | ~6 lakh/s normal peak, plan for ~15 lakh/s spikes |
| Deliveries/s (groups ki wajah se fan-out ~2x avg) | 2 lakh × 2 | ~4 lakh/s avg |
| Receipts | har delivery pe ~2 (delivered + read) | ~8 lakh/s avg, messages se zyada! |
| Avg text message on wire / in store | ciphertext ~100 B + metadata ~150 B | ~250 B |
| Transient store (messages alive till delivered, most within minutes; assume avg ~1 day held) | 2 × 10^10 × 250 B | ~5 TB live, × 3 replicas ≈ 15 TB |
| If full history were kept server-side (alternative) | 5 TB/day × 365 | ~1.8 PB/year (× 3 replicas) |
| Media messages | ~5% of messages, avg ~200 KB | 10^9/day × 200 KB ≈ 200 TB/day into object storage |
| Concurrent connections (peak ~20–30% of DAU online) | 5 × 10^8 × 0.25 | ~12.5 crore |
| Connections per gateway server | assumption (tuned epoll / Netty / Erlang-class server) | ~5 lakh |
| Gateway servers | 12.5 crore / 5 lakh × 2 headroom | ~500 |

**Decisions**: (1) Connections sabse bada resource hai: ek alag **gateway tier** jo sirf connections sambhaale, stateless business logic alag. (2) Receipts messages se zyada hain: unhe sasta banana padega (batching, "read up to seq N" style). (3) Store-and-forward mein live data kuch TB hi hai, par write rate bahut high hai (har message write + delete): write-optimized, TTL-friendly store (Cassandra/ScyllaDB-style wide rows, [hld-09](#/topic/hld-09)). (4) Media ka volume text se 40x: alag path, object storage + CDN ([hld-06](#/topic/hld-06)).

## API design

Do channels: **persistent WebSocket** (ya MQTT jaisa lightweight protocol over TLS) real-time ke liye, aur **HTTPS REST** baaki ke liye (login, media upload URL, history sync, key bundles). Production mein frames binary (protobuf) hote hain; yahan readability ke liye JSON.

**Connect**

```http
GET /v1/ws
Upgrade: websocket
Authorization: Bearer <device-token>
X-Device-Id: d-7f3a
```

**Send message (client → server frame)**

```json
{
  "type": "send",
  "clientMsgId": "c-01JF3K8Z2Q",
  "conversationId": "dm:u42:u77",
  "recipientDevices": {
    "u77:d-11": "<ciphertext for device d-11>",
    "u77:d-12": "<ciphertext for device d-12>",
    "u42:d-9":  "<ciphertext for sender's own other device>"
  },
  "msgType": "text",
  "sentAtClient": "2026-12-11T18:30:02.114Z"
}
```

**Server ack (single tick)**

```json
{ "type": "ack", "clientMsgId": "c-01JF3K8Z2Q", "messageId": "m-7290481123", "seq": 5812, "serverTs": "2026-12-11T18:30:02.180Z" }
```

**Delivery to recipient, and receipts**

```json
{ "type": "message", "conversationId": "dm:u42:u77", "seq": 5812, "messageId": "m-7290481123", "from": "u42:d-8", "ciphertext": "<...>", "serverTs": "2026-12-11T18:30:02.180Z" }
```

```json
{ "type": "receipt", "conversationId": "dm:u42:u77", "status": "READ", "upToSeq": 5812 }
```

- `clientMsgId` = **idempotency key** ([hld-17](#/topic/hld-17)). Network gaya, client ne dobara bheja: server same `messageId`/`seq` lautata hai, duplicate nahi banata.
- Receipts **cumulative** hain (`upToSeq`): ek frame se 50 messages "read" ho jaate hain. Har message ka alag receipt nahi.
- Recipient har `message` frame ko `deliveredAck` (ya cumulative) se confirm karta hai; tab tak server use pending maanta hai.

**REST**

```http
POST /v1/media/upload-url          -> { "uploadUrl": "https://...signed...", "mediaId": "md-91x" }
GET  /v1/sync?since=<device-cursor>&limit=500   -> pending messages + receipts, cursor pagination
GET  /v1/keys/{userId}             -> identity key + signed prekey + one-time prekey per device
POST /v1/groups                    -> create group
```

## Data model

**Message store (wide-column: Cassandra / ScyllaDB / HBase)**

`messages` (store-and-forward, TTL ~30 days):

| Column | Role |
|---|---|
| `conversation_id` + `bucket` | **Partition key** (bucket = day, taaki ek chatty conversation ki partition unbounded na ho) |
| `seq` | **Clustering key** (ascending): partition ke andar sorted, range read "seq > X" ek sequential scan |
| `message_id` | Globally unique (Snowflake-style, [hld-17](#/topic/hld-17)) |
| `sender_device`, `msg_type`, `server_ts` | |
| `payloads` | Map: device → ciphertext (1:1) ya ek sender-key ciphertext (group) |
| `media_ref` | Media id + encrypted key + hash (media khud object storage mein) |

**Wide row** ka matlab: ek conversation ke saare messages ek partition mein, seq se sorted, disk pe saath saath. "Is chat mein seq 5,800 ke baad ke messages" = ek partition, ek sequential read. Yahi wajah hai ki chat ke liye wide-column stores natural fit hain (Discord ne bhi isi model pe Cassandra aur phir ScyllaDB use kiya).

`device_inbox` (har device ki pending list):

| Column | Role |
|---|---|
| `device_id` | Partition key |
| `conversation_id`, `seq` | Clustering key |
| `message_id` | Pointer (body `messages` mein, ek hi baar stored) |

Device ne deliver-ack diya → us device ki inbox se row delete. Saare target devices ne ack kar diya → message row bhi delete ho sakti hai (ya TTL pe chhod do). Cassandra mein heavy deletes = tombstones; isliye TTL + time-bucketed partitions + compaction tuning (TWCS jaisi time-window compaction) zaroori hai.

**Cursors aur receipts**: `conversation_cursors(conversation_id, user_id) → delivered_up_to, read_up_to`. Group mein per-member, per-message nahi: 1,000 members × har message ka alag row bahut mehenga.

**Metadata (relational ya KV)**: `users`, `devices(user_id, device_id, push_token, identity_key)`, `groups(group_id, name, created_by)`, `group_members(group_id, user_id, role, joined_seq)`, aur reverse `user_groups(user_id → group_id)`. Group membership chhota aur consistency-sensitive hai (kaun member hai = kaun message padh sakta hai), toh strongly consistent store (sharded MySQL/Postgres ya Spanner jaisa).

**Ephemeral state (Redis / in-memory)**:

- **Session registry**: `session:{userId}` → hash `{deviceId → gatewayId:connId}`, TTL heartbeat se refresh.
- **Presence**: `presence:{userId}` → `{online, lastSeen}`, TTL.
- **Seq allocator**: per conversation counter (deep dive 3).

## High-level design

```mermaid
flowchart LR
    A["Sender app"] <-->|WebSocket| GW1["Gateway A"]
    B["Recipient app"] <-->|WebSocket| GW2["Gateway B"]
    GW1 --> CS["Chat service"]
    CS --> SEQ[("Seq allocator")]
    CS --> MS[("Message store: wide rows")]
    CS --> SR[("Session registry")]
    CS --> K["Kafka: per-gateway delivery topics"]
    K --> GW2
    CS --> PN["Push service: APNs / FCM"]
    A --> MED["Media service: object storage + CDN"]
```

**Write path (A sends to B, B online)**

1. A ka app message ko B ke har device ke liye encrypt karta hai (E2EE, deep dive 5) aur WebSocket pe `send` frame bhejta hai.
2. Gateway A frame ko (auth context ke saath) chat service ko forward karta hai.
3. Chat service `clientMsgId` dedup check karta hai, conversation ka agla **seq** leta hai, message store mein likhta hai (quorum write) aur B ke devices ki inbox mein pointer.
4. Durable hote hi A ko `ack` (seq ke saath): **single tick**.
5. Chat service session registry se B ke devices ke gateways dekhta hai aur us gateway ke delivery topic/channel pe message daalta hai.
6. Gateway B WebSocket pe push karta hai; B ka app `deliveredAck` bhejta hai; inbox row delete; A ko `DELIVERED` receipt: **double tick**.
7. B chat kholta hai → `READ upToSeq` → A ko **blue ticks**.

**Read path (B offline tha, ab online aaya)**

1. B connect karta hai, gateway session registry mein entry likhta hai.
2. B `sync` karta hai (cursor ke saath): server us device ki `device_inbox` se saare pending messages, conversation aur seq ke order mein, pages mein bhejta hai.
3. B batch ack karta hai; server inbox saaf karta hai aur senders ko `DELIVERED` receipts (cumulative) bhejta hai.

## Deep dives

### 1. Connection gateway, session registry aur presence

**Gateway tier** ka ek hi kaam hai: crores TCP/WebSocket connections ko zinda rakhna. Business logic yahan nahi, taaki gateway deploy rarely ho (har deploy = lakhs reconnects).

- Har server ~5 lakh connections: non-blocking I/O (epoll, Netty, ya Erlang/BEAM jaise runtime; WhatsApp historically Erlang pe hi tha). Har connection ki memory chhoti rakho (buffers lazily, TLS session resumption).
- **L4 load balancer** (TCP pass-through ya TLS termination) connections ko gateways mein baant-ta hai. Sticky nahi chahiye kyunki connection khud hi lamba chalta hai.
- **Heartbeats**: app har ~30–60 s ping karta hai (mobile networks pe NAT entries idle hone pe gayab ho jaati hain). Miss hue toh connection dead maana jaata hai.
- **Reconnect storms**: ek gateway gira = 5 lakh clients ek saath reconnect. Clients ko **exponential backoff with jitter** sikhao, aur gateways pe connection accept rate limit.
- **Graceful deploy**: gateway drain mode mein naye connections nahi leta, purano ko dheere dheere "reconnect elsewhere" bolta hai.

**Session registry**: "user u77 ka device d-11 abhi kis gateway pe hai?" Ye Redis Cluster (user id se sharded) mein: connect pe write, disconnect pe delete, heartbeat pe TTL refresh. Registry thoda stale ho sakta hai (gateway crash hua, entry TTL tak padi hai): delivery fail hogi, message inbox mein hi rahega, aur push fallback chalega. Isliye registry ko **hint** maano, truth nahi; truth `device_inbox` hai.

**Chat service → gateway** routing: chat service seedha gateway ko RPC kar sakta hai, ya har gateway ka ek Kafka topic/partition ho (`deliver.gw-0412`) jo wo consume kare. Seedha RPC = kam latency; queue = gateway slow ho toh buffer. Hum direct RPC + failure pe inbox/push fallback lete hain, kyunki durability already message store mein hai.

**Presence (online / last seen / typing)**:

- Naive: user online hua toh uske saare 500 contacts ko notify karo. 12.5 crore online users × har status change × contacts = presence traffic messages se bhi zyada.
- Better: **pull/subscribe on demand**. Presence sirf tab bhejo jab koi us user ki chat screen khole (subscribe), aur chat band hote hi unsubscribe. Last seen `presence:{userId}` (TTL ke saath) se padha jaata hai.
- Updates **throttle/debounce** karo (flapping network pe 10 baar online/offline na bheje).
- **Typing indicator** fire-and-forget hai: store nahi hota, deliver na ho toh koi baat nahi, sirf online recipient ko.
- Privacy settings ("last seen: nobody") server pe enforce.

### 2. 1:1 message flow, receipts, offline delivery aur push

```mermaid
sequenceDiagram
    participant A as Sender app
    participant G1 as Gateway A
    participant CS as Chat service
    participant DB as Message store
    participant G2 as Gateway B
    participant B as Recipient app
    A->>G1: send (clientMsgId, ciphertexts)
    G1->>CS: forward
    CS->>DB: write message + inbox rows (seq 5812)
    CS-->>A: ack seq 5812 (single tick)
    CS->>G2: deliver to B's device
    G2->>B: message seq 5812
    B-->>CS: deliveredAck upTo 5812
    CS->>DB: delete inbox row
    CS-->>A: receipt DELIVERED (double tick)
    B-->>CS: receipt READ upTo 5812
    CS-->>A: receipt READ (blue ticks)
```

Key rules:

- **Ack sirf durable write ke baad.** Agar memory mein rakh ke ack diya aur server crash hua, single tick jhooth bolega. Quorum write (W = 2 of 3) ke baad hi ack.
- **At-least-once delivery + client dedup** = effectively exactly-once display. Server tab tak resend karta rahega jab tak device ack na kare; device `messageId`/`seq` se duplicate ignore karta hai.
- **Receipts bhi messages hain**: sender offline hai toh receipts bhi uski inbox mein jaate hain. Cumulative (`upToSeq`) hone se ek receipt bahut messages cover karta hai aur out-of-order receipts harmless (status sirf aage badhta hai: SENT < DELIVERED < READ).
- **Read receipts privacy**: user ne off kiya hai toh client READ bhejta hi nahi.

**Offline delivery aur push**:

1. Registry mein B ka koi live session nahi (ya delivery fail/timeout hui).
2. Message `device_inbox` mein already hai (step 3 mein likha gaya), toh kuch lost nahi.
3. Push service B ke devices ko **APNs (iOS) / FCM (Android)** se notification bhejta hai. E2EE ki wajah se payload mein ya toh kuch content nahi ("new message", app wake up karke khud fetch kare) ya encrypted payload jise app ka notification extension decrypt kare.
4. Push best-effort hai: OS deliver kare ya na kare, throttle kare. Isliye push sirf "jagaane" ka signal hai, data ka raasta nahi. Data hamesha sync se aata hai.
5. Push dedup/collapse: 50 messages aaye toh 50 notifications nahi; collapse key per conversation, aur rate limit per device.
6. 30 din tak device nahi aaya → pending messages expire (TTL). Sender ko kabhi double tick nahi milega.

### 3. Message ordering, IDs aur idempotency

Distributed system mein "sabko same order" kaise? Options:

| Approach | Problem |
|---|---|
| Client timestamp se sort | Phones ki ghadi galat hoti hai; ek user ki ghadi 5 min peeche toh uske messages upar chale jaayenge |
| Server timestamp | Alag servers ki clocks mein skew; same millisecond mein do messages ka order random |
| Global sequence (poore system ka ek counter) | Bottleneck aur SPOF, aur zaroorat bhi nahi |
| **Per-conversation sequence** | Sirf ek chat ke andar order chahiye: ek counter per conversation, contention sirf usi chat ke participants tak |

**Choice**: har conversation ka monotonic `seq`, saath mein globally unique `messageId` (Snowflake-style: timestamp + machine + counter, [hld-17](#/topic/hld-17)) referencing aur dedup ke liye.

`seq` kaun allocate karega?

- **Redis `INCR conv:{id}:seq`**: atomic, sub-ms. Failover pe async replication ki wajah se counter peeche ja sakta hai (duplicate seq!). Fix: counter ko blocks mein allocate karo aur high-water mark DB mein persist karo, ya recovery pe `max(seq)` DB se padh ke aage se.
- **Conversation owner (single writer)**: conversation id ko consistent hashing se ek chat-service instance pe route karo ([hld-12](#/topic/hld-12)), wo in-memory counter rakhe aur DB mein persist kare. Ownership badle (instance down) toh naya owner DB se last seq padh ke shuru kare; fencing token se purana owner likh na sake.
- **DB conditional write** (`IF seq = expected`, Cassandra LWT / Paxos): correct par har message pe consensus round trip, mehenga.

Hum **Redis INCR with persisted high-water mark** lete hain (simple, fast), aur L5 discussion mein single-writer ownership ka option bolte hain.

Client side: messages network se out of order aa sakte hain (alag gateways, retries). Client ek chhota **reorder buffer** rakhta hai: seq ke order mein dikhata hai, gap ho toh thodi der wait karke `sync` maangta hai. Duplicate seq ignore.

```java run
import java.util.*;

enum Status { SENT, DELIVERED, READ } // order matters: a status may only move forward

// Server side: one sequence counter per conversation, dedup by client message id,
// and per-message status that never moves backwards (receipts can arrive out of order).
class Conversation {
    private long nextSeq = 1;
    private final Map<String, Long> seqByClientId = new HashMap<>();
    private final TreeMap<Long, Status> statusBySeq = new TreeMap<>();

    long append(String clientMsgId) {
        Long existing = seqByClientId.get(clientMsgId);
        if (existing != null) return existing;      // retry of the same send: idempotent
        long seq = nextSeq++;
        seqByClientId.put(clientMsgId, seq);
        statusBySeq.put(seq, Status.SENT);
        return seq;
    }

    // "Read up to seq N" style receipt: advances every message <= upTo, never downgrades.
    void receipt(long upTo, Status s) {
        for (Map.Entry<Long, Status> e : statusBySeq.headMap(upTo, true).entrySet()) {
            if (s.compareTo(e.getValue()) > 0) e.setValue(s);
        }
    }

    String statuses() { return statusBySeq.toString(); }
}

// Client side: deliver messages to the UI in sequence order and detect gaps.
class ReceiverBuffer {
    private long expected = 1;
    private final TreeMap<Long, String> pending = new TreeMap<>();
    final List<String> shown = new ArrayList<>();

    void onMessage(long seq, String text) {
        if (seq < expected) return;                 // duplicate delivery, ignore
        pending.put(seq, text);
        while (pending.containsKey(expected)) shown.add(pending.remove(expected++));
    }

    String gap() { return pending.isEmpty() ? "none" : "waiting for seq " + expected; }
}

class Main {
    public static void main(String[] args) {
        Conversation chat = new Conversation();
        long a = chat.append("c-101");
        long b = chat.append("c-102");
        long retry = chat.append("c-101");          // network retry of the first message
        long c = chat.append("c-103");
        System.out.println("seqs: " + a + " " + b + " " + retry + " " + c);

        chat.receipt(3, Status.DELIVERED);
        chat.receipt(2, Status.READ);
        chat.receipt(3, Status.DELIVERED);          // late duplicate receipt, no downgrade
        System.out.println("statuses: " + chat.statuses());

        ReceiverBuffer phone = new ReceiverBuffer();
        phone.onMessage(2, "kal milte hain");       // arrives before seq 1
        System.out.println("shown=" + phone.shown + " gap=" + phone.gap());
        phone.onMessage(1, "hi");
        phone.onMessage(1, "hi");                   // duplicate push
        phone.onMessage(3, "7 baje?");
        System.out.println("shown=" + phone.shown + " gap=" + phone.gap());
    }
}
```

```output
seqs: 1 2 1 3
statuses: {1=READ, 2=READ, 3=DELIVERED}
shown=[] gap=waiting for seq 1
shown=[hi, kal milte hain, 7 baje?] gap=none
```

Teen cheezein dikh rahi hain: retry pe same seq (idempotent send), receipts cumulative aur kabhi downgrade nahi, aur client out-of-order messages ko seq ke order mein hi dikhata hai.

::: interview
"Messages ka order kaise maintain karoge?" pe "timestamp se sort" bolna red flag hai. Bolo: "Global order ki zaroorat nahi, sirf per-conversation. Har conversation ka monotonic seq server allocate karta hai, client seq se sort karta hai aur gaps pe sync maangta hai. Dedup clientMsgId se."
:::

### 4. Group chat fan-out

Group mein 1 message → N members × unke devices. Do strategies ([hld-18](#/topic/hld-18) ka fan-out discussion):

| | Fan-out on write | Fan-out on read |
|---|---|---|
| Kaise | Message ek baar `messages` mein, har member device ki inbox mein pointer + online devices ko push | Message sirf group ke log mein; members khud group ka log padhte hain (cursor se) |
| Write cost | N inbox writes per message | 1 write |
| Read cost | Device sirf apni inbox padhe: sasta | Har group ka cursor check: user ke 200 groups = 200 reads per sync |
| Real-time push | Natural | Phir bhi online members ko push karna padega |
| Kab | Chhote/medium groups (≤ ~1,000) | Bahut bade channels/broadcast |

**Choice**: groups ≤ ~1,000 ke liye **fan-out on write** (pointer-only, body ek baar). Average group chhota hota hai (10–50 members), toh N writes sasti hain aur offline sync simple rehta hai. Lakhs-member channels (out of scope) ke liye fan-out on read + online members ko push.

Fan-out ko async karo: chat service message ko durable likhke sender ko ack de, aur fan-out jobs Kafka mein `group_id` se partitioned daale ([hld-18](#/topic/hld-18)). Workers members list (cached) padh ke inbox writes + live pushes karte hain. Partition by `group_id` = ek group ke messages ka fan-out order mein.

Group-specific points:

- **Membership consistency**: naya member join hua toh `joined_seq` save karo; usse pehle ke messages use nahi milne chahiye (aur E2EE mein uske paas purane keys hain hi nahi). Member hata toh agle message se pehle fan-out list se hata do, aur sender keys rotate.
- **Receipts in groups**: har member ka `delivered_up_to` / `read_up_to` cursor. "Message info" screen pe per-member ticks unhi cursors se. Double tick tab jab saare members ko deliver ho gaya (min of cursors), blue jab sabne padh liya.
- **Hot groups**: 1,000 members wala active group jisme har second messages: fan-out workers pe load spike. Batching (ek inbox write mein kai messages), aur online members ka push gateway-wise group karo (ek gateway ke 50 members ko ek RPC).
- **E2EE in groups**: sender har member ko alag encrypt kare toh 1,000x encryption. Signal protocol ka **sender keys** approach: sender ek group key (sender key) members ko pehle 1:1 encrypted channel se de deta hai, phir har message ek baar encrypt; server same ciphertext sabko fan-out karta hai.

### 5. Storage, end-to-end encryption aur media

**Storage choices**

- Messages: Cassandra/ScyllaDB-style wide rows (`conversation_id + day bucket` partition, `seq` clustering). Write-heavy, TTL, sequential reads by range: LSM-based wide-column store best fit ([hld-08](#/topic/hld-08), [hld-09](#/topic/hld-09)).
- Partition size control: day bucket (ya 10K messages per bucket) taaki ek chatty group ki partition GBs ki na ho. Read "seq > X" ke liye client cursor se bucket pata hota hai.
- Tombstones: store-and-forward mein har message delete hota hai. Explicit deletes ki jagah **TTL + time-window compaction** better: poora SSTable expire hoke ek saath drop.
- Multi-region: user ka "home region" jahan uska inbox rehta hai; cross-region messages region ke beech async replicate. Ya globally distributed store, latency ke trade-off ke saath ([hld-10](#/topic/hld-10)).

**End-to-end encryption (high level)**

WhatsApp Signal protocol use karta hai. Interview ke liye itna samajhna kaafi hai:

1. Har device apni **identity key pair**, ek **signed prekey** aur bahut saari **one-time prekeys** generate karke public parts server ki **key service** pe upload karta hai. Private keys device chhodti hi nahi.
2. A pehli baar B ko message bhejta hai: server se B ke har device ka prekey bundle leta hai aur ek asynchronous key agreement (X3DH family; Signal ne iska post-quantum variant bhi introduce kiya hai) se shared secret banata hai, B offline ho tab bhi.
3. Har message ke liye **Double Ratchet**: har message naye key se encrypt, toh ek key leak hone pe purane messages safe (forward secrecy) aur kuch messages baad future bhi (post-compromise security).
4. **Multi-device**: har device ka apna session; sender har recipient device (aur apne doosre devices) ke liye alag ciphertext banata hai (client-side fan-out). Isliye `send` frame mein per-device payloads the.
5. Server ko kya dikhta hai: ciphertext, kis conversation mein, kis device se kis device ko, kab, kitna bada. **Metadata** visible hai, content nahi.
6. Verification: users "safety number" / QR code compare karke check kar sakte hain ki beech mein koi key nahi badli (MITM).

Design pe asar: server-side search, content moderation, link previews server pe nahi ho sakte; history server pe ho bhi toh server padh nahi sakta; naye device pe history transfer device-to-device ya encrypted backup se.

**Media**

1. Sender app file ko ek random **media key** (AES) se encrypt karta hai, thumbnail banata hai.
2. Media service se **pre-signed upload URL** leta hai aur encrypted blob seedha object storage (S3 jaisa) mein upload karta hai: bada data chat servers se hokar nahi guzarta. Bade videos ke liye resumable/chunked upload.
3. Phir normal chat message bhejta hai: `{mediaId, mediaKey, sha256, mimeType, size, thumbnail}`, ye sab E2EE ke andar.
4. Recipient CDN se encrypted blob download karta hai ([hld-06](#/topic/hld-06)), hash verify, media key se decrypt.
5. Forwarding: same blob, same key, dobara upload nahi (popular forwarded media ka CDN hit ratio achha).
6. Retention: blob ka TTL (jaise 30 din ya sab recipients ke download ke baad), lifecycle rules se cheaper storage class.

Cost ka sabse bada hissa media hai (200 TB/day). Client-side compression (images/video transcode before upload), dedup of forwards, aur aggressive lifecycle policies yahan paisa bachate hain.

## Trade-offs and alternatives

| Decision | Option A | Option B | What we chose and why |
|---|---|---|---|
| Real-time transport | Long polling / SSE | Persistent WebSocket (or MQTT) | WebSocket: bidirectional, low overhead per message, mobile-friendly with heartbeats |
| Server history | Store everything forever (Telegram/Slack style) | Store-and-forward till delivered (WhatsApp style) | Store-and-forward: E2EE ke saath server history ka value kam, storage kam; backup client ka |
| Ordering | Timestamps | Per-conversation seq + unique messageId | Seq: clock skew-proof, contention sirf per chat |
| Delivery semantics | Exactly-once (impossible over networks without dedup) | At-least-once + client dedup | At-least-once + dedup by messageId/seq |
| Receipts | Per message per recipient | Cumulative cursors (upToSeq) | Cumulative: receipts traffic messages se zyada hota, batching se kam |
| Group fan-out | On read | On write (pointer only) | On write for groups ≤ ~1,000: cheap sync; on read only for huge channels |
| Message store | Relational sharded | Wide-column LSM (Cassandra/ScyllaDB) | Wide rows: write-heavy, TTL, range by seq |
| Presence | Push to all contacts | Subscribe on chat open + throttling | On demand: presence traffic otherwise exceeds messages |
| Media path | Through chat servers | Pre-signed upload to object storage + CDN download | Direct: chat tier light rehta hai, CDN reuse for forwards |

## Failures, bottlenecks and scaling

**10x traffic pe (jaise New Year midnight ka spike)**: gateway tier connections ke saath linearly; chat service stateless, autoscale; message store partitions badhao. Pehle tootne wali cheezein: seq allocator (hot groups), session registry ops, push provider rate limits (APNs/FCM per-app throttling), fan-out workers ka backlog.

| Failure | Impact | Mitigation |
|---|---|---|
| Gateway server crash | 5 lakh clients disconnect, reconnect storm | Clients backoff with jitter; registry entries TTL se expire; messages inbox mein safe, reconnect pe sync |
| Chat service crash after DB write, before ack | Client retries | clientMsgId dedup: same seq/messageId, no duplicate |
| Message store node down | Kuch partitions pe ek replica kam | RF = 3, quorum writes; hinted handoff ([hld-d03](#/topic/hld-d03)) |
| Seq allocator (Redis) failover | Counter peeche jaa sakta hai, duplicate seq | Persisted high-water mark / block allocation; owner fencing |
| Stale session registry | Delivery ek dead gateway pe | Delivery timeout → inbox + push fallback; registry is a hint |
| Push provider throttling / down | Offline users ko notification late | Messages durable; push retries with collapse keys; user app khole toh sync |
| Hot group (1,000 members, high traffic) | Fan-out lag | Kafka partition by group, batching, gateway-grouped pushes, per-group rate limit |
| Region outage | Us region ke users disconnect | Clients doosre region pe reconnect; home-region data replicated async (kuch seconds ka loss window explicitly accepted ya sync replication for inbox) |

**Monitoring** ([hld-22](#/topic/hld-22)): send-to-deliver latency p50/p99 (end-to-end, client-reported), ack latency, concurrent connections per gateway, reconnect rate (spike = gateway/network issue), undelivered inbox size and age, fan-out lag (Kafka consumer lag), push success rate per provider, duplicate-detected rate, seq gaps reported by clients, message store write latency, media upload failure rate.

## How to run this in a 45-minute interview

| Minutes | What you do |
|---|---|
| 0–5 | Clarify: 1:1 + groups, group size, receipts, multi-device, E2EE, history server pe ya nahi, media |
| 5–9 | Estimates: ~2 lakh msgs/s, receipts > messages, ~12 crore connections → ~500 gateways, media 200 TB/day |
| 9–14 | API: WebSocket frames (send, ack, message, receipt), REST for sync/media/keys; data model (wide rows, inbox, cursors, registry) |
| 14–21 | HLD: gateway tier, chat service, registry, store, push, media; online send flow end-to-end |
| 21–38 | Deep dives: gateway + registry + presence, receipts + offline + push, ordering with seq + dedup, group fan-out, E2EE + media at a high level |
| 38–45 | Failures (gateway crash, reconnect storm, allocator failover), monitoring, follow-ups |

**L4 (SDE-2) answer**: WebSocket gateways + session registry, ack after durable write, offline inbox + push, per-conversation ordering (not timestamps), group fan-out choice, media via object storage + CDN, wide-column store.

**L5 answer**: at-least-once + idempotent dedup ka explicit reasoning, cumulative receipts aur receipts-traffic ka estimate, registry as hint (inbox as truth), seq allocator ki failure modes aur fencing, presence fan-out problem aur subscribe-on-demand, E2EE ke design consequences (per-device payloads, sender keys, no server search), reconnect storm aur graceful gateway drain, TTL + time-window compaction for tombstones.

**Common follow-ups**

- *"Message edit / delete for everyone?"* Ek naya control message (`edit`/`revoke` with target messageId) same conversation mein naye seq ke saath; clients apply karte hain. Server content badal nahi sakta (E2EE).
- *"Naya phone, purani chats?"* Server ke paas history nahi; encrypted backup (cloud) ya purane device se direct transfer.
- *"Last seen ko scale kaise karoge?"* Redis with TTL, subscribe on chat open, throttled updates, privacy settings server-side.
- *"Messages kitni der server pe rehte hain?"* Delivery tak (inbox ack), max ~30 din TTL; media blobs ki apni lifecycle.
- *"Spam kaise rokoge bina content padhe?"* Metadata signals: naya account, bahut saare unknown contacts ko messages, forward counts, user reports (report karne pe user khud recent messages share karta hai), rate limits ([hld-20](#/topic/hld-20)).

## Quick recap

- Connections sabse bada resource: alag gateway tier (~5 lakh connections/server), heartbeats, backoff with jitter, graceful drain.
- Session registry (Redis, TTL) batata hai kaunsa device kis gateway pe; ye hint hai, truth `device_inbox` hai.
- Ack (single tick) sirf durable quorum write ke baad; delivered (double) device ack pe; read (blue) client ke READ upToSeq pe. Receipts cumulative aur sirf aage badhte hain.
- At-least-once delivery + clientMsgId/seq dedup = user ko exactly-once dikhta hai.
- Ordering per conversation seq se, timestamps se nahi; client reorder buffer aur gap pe sync.
- Offline: inbox mein durable, push (APNs/FCM) sirf jagaane ke liye, data sync se.
- Groups ≤ ~1,000: fan-out on write (pointers), async via Kafka partitioned by group; per-member cursors for receipts; sender keys for E2EE.
- Storage: wide rows (conversation + bucket partition, seq clustering), TTL + time-window compaction.
- E2EE: per-device keys, prekeys on server, Double Ratchet; server sees metadata, not content.
- Media: client-encrypted, pre-signed upload to object storage, CDN download, key travels inside the E2EE message.

::: card
@q Chat app mein gateway tier alag kyun rakhte hain?
@a Crores long-lived WebSocket connections sabse bada resource hai. Gateway sirf connections, heartbeats aur framing sambhaalta hai, business logic stateless chat service mein. Isse gateway rarely deploy hota hai (har deploy = lakhs reconnects), aur dono tiers alag scale hote hain. ~5 lakh connections per server ka rough budget.
:::

::: card
@q Session registry kya hai aur ise truth kyun nahi maante?
@a Redis mein userId → {deviceId → gatewayId} map, connect pe likha, heartbeat se TTL refresh. Gateway crash pe entries TTL tak stale reh sakti hain. Isliye delivery fail ho toh message device_inbox mein safe hai aur push fallback chalta hai. Registry routing hint hai, delivery ka truth inbox hai.
:::

::: card
@q Single tick, double tick aur blue tick kab dete ho?
@a Single: server ne message durable (quorum) likh liya, tab ack. Double: recipient device ne deliveredAck bheja. Blue: recipient ne chat kholke READ upToSeq bheja (agar read receipts on hain). Receipts cumulative hain aur status sirf aage badhta hai, toh out-of-order receipts se ticks galat nahi hote.
:::

::: card
@q Chat mein exactly-once delivery kaise achieve karte ho?
@a Network pe true exactly-once nahi hota. Server at-least-once deliver karta hai (ack tak resend), aur send side pe clientMsgId idempotency key se retry pe same messageId/seq milta hai. Client messageId/seq se duplicates ignore karta hai. Result: user ko har message ek hi baar dikhta hai.
:::

::: card
@q Message ordering timestamps se kyun nahi?
@a Phone clocks galat hote hain aur servers ke beech skew hota hai; same millisecond pe order random. Global order chahiye hi nahi, sirf per-conversation. Server har conversation ka monotonic seq allocate karta hai (Redis INCR with persisted high-water mark ya single-writer owner), client seq se sort karta hai aur gaps pe sync maangta hai.
:::

::: card
@q Recipient offline hai toh message ka kya hota hai?
@a Message aur device_inbox pointer pehle hi durable likhe ja chuke hain. Push service APNs/FCM se notification bhejti hai (E2EE ki wajah se generic ya encrypted payload). Push best-effort hai, sirf jagaane ke liye. Device online aake cursor se sync karta hai, batch ack deta hai, sender ko cumulative DELIVERED milta hai. ~30 din TTL ke baad pending expire.
:::

::: card
@q Group chat mein fan-out on write vs on read?
@a On write: message ek baar store, har member device ki inbox mein pointer + online ko push; sync sasta, write N guna. On read: sirf group log mein, members cursor se padhte hain; write sasta par har sync pe har group check. Groups ≤ ~1,000 ke liye on write (async via Kafka partitioned by group), bade channels ke liye on read.
:::

::: card
@q Presence (online/last seen) ko scale kaise karoge?
@a Har status change saare contacts ko push karna messages se zyada traffic hai. Isliye subscribe on demand: jab koi chat screen khole tab us user ka presence subscribe, band pe unsubscribe. Redis mein presence with TTL, updates debounce/throttle, typing indicators fire-and-forget, privacy settings server-side enforce.
:::

::: card
@q Messages ke liye Cassandra-style wide rows kyun?
@a Partition = conversation + day bucket, clustering = seq. Ek chat ke messages disk pe sorted saath saath, "seq > X" ek sequential range read. Write-heavy aur TTL-friendly LSM store. Bucket se partition size bounded. Store-and-forward deletes ke liye TTL + time-window compaction, explicit deletes ke tombstones se bachne ke liye.
:::

::: card
@q E2EE ka design pe kya asar padta hai?
@a Har device ki keys alag, toh sender per-device ciphertext banata hai (client-side fan-out); groups mein sender keys se ek baar encrypt. Server prekey bundles store karta hai par content nahi padh sakta: server-side search, moderation, link previews nahi. Metadata (kaun, kisko, kab, size) visible rehta hai. Naye device pe history backup ya device transfer se.
:::

::: card
@q Chat app mein media kaise bhejte ho?
@a Client file ko random media key se encrypt karta hai, pre-signed URL se seedha object storage mein upload karta hai, phir chat message mein mediaId + key + hash + thumbnail bhejta hai (E2EE ke andar). Recipient CDN se encrypted blob download karke verify aur decrypt karta hai. Forwards same blob reuse karte hain. Chat servers pe bada data nahi aata.
:::

::: card
@q Gateway crash hone pe reconnect storm kaise handle karoge?
@a 5 lakh clients ek saath reconnect karenge. Clients exponential backoff with jitter use karein, L4 LB aur gateways pe accept rate limits, registry entries TTL se expire. Messages inbox mein durable hain toh kuch lost nahi; reconnect pe sync. Planned deploys mein graceful drain: naye connections band, purane dheere dheere migrate.
:::

::: quiz
@q Sender ko single tick (server ack) kab bhejna chahiye?
@options
- Gateway ko frame milte hi
- Message durable store mein quorum write hone ke baad
- Recipient device ke deliveredAck ke baad
- Push notification bhejne ke baad
@answer 2
@explain Ack ek promise hai ki message lost nahi hoga. Memory mein rakh ke ack diya aur crash hua toh tick jhooth bolega. Device ack double tick ke liye hai.
:::

::: quiz
@q Ek conversation mein messages ka order sabke liye same rakhne ka sahi tareeka?
@options
- Sender ke phone ka timestamp
- Har conversation ka server-allocated monotonic sequence number
- Server ka wall-clock timestamp
- Pura system ek global counter
@answer 2
@explain Client aur server clocks skew karte hain. Global counter bottleneck hai aur zaroorat bhi nahi. Per-conversation seq sirf usi chat ke andar order deta hai, jo chahiye.
:::

::: quiz
@q Network timeout ke baad client ne same message dobara bheja. Duplicate se kaise bachoge?
@options
- Client ko retry karne hi mat do
- clientMsgId ko idempotency key maan ke server same messageId/seq lautaye
- Do minute tak saare messages block karo
- Recipient ko dono dikha do
@answer 2
@explain At-least-once retries normal hain. Server-side dedup clientMsgId pe, aur client-side dedup messageId/seq pe, milke user ko exactly-once dikhate hain.
:::

::: quiz
@q Receipts traffic messages se zyada ho raha hai. Sabse effective optimisation?
@options
- Read receipts band kar do
- Cumulative receipts: "read up to seq N" ek frame mein bahut messages cover kare
- Receipts DB mein mat likho
- Har receipt ke liye alag WebSocket
@answer 2
@explain Cumulative cursor ek receipt se poori range cover karta hai aur out-of-order receipts harmless bana deta hai, kyunki status sirf aage badhta hai.
:::

::: quiz
@q 800 members wale group mein message bhejne ka recommended fan-out?
@options
- Sender client har member ko alag WebSocket message bheje
- Fan-out on write: message ek baar store, har member device ki inbox mein pointer, async workers ke through
- Fan-out on read: koi push nahi, members khud poll karein
- Message 800 baar poora copy karke store karo
@answer 2
@explain Chhote/medium groups mein on-write sync ko sasta rakhta hai. Body ek hi baar store hoti hai, sirf pointers N baar. Pure fan-out on read mein real-time push phir bhi chahiye aur har sync pe har group check.
:::

::: quiz
@q Push notifications (APNs/FCM) ka chat design mein sahi role kya hai?
@options
- Messages ka primary delivery channel
- Best-effort wake-up signal; actual data app khulne pe sync se aata hai
- Read receipts bhejna
- Media download karna
@answer 2
@explain OS push ko throttle, delay ya drop kar sakta hai, aur E2EE mein payload generic hota hai. Durability inbox mein hai; push sirf app ko jagata hai.
:::

::: quiz
@q E2EE chat mein server ko kya dikhta hai?
@options
- Message ka plaintext
- Sirf ciphertext aur metadata (kaun, kisko, kab, size)
- Kuch bhi nahi, metadata bhi nahi
- Sirf media files ka content
@answer 2
@explain Content device pe encrypt/decrypt hota hai, private keys device se bahar nahi jaati. Routing ke liye metadata server ko dikhna zaroori hai.
:::

::: quiz
@q Gateway server crash hua aur session registry mein us gateway ki stale entries hain. Naye message ka kya hoga?
@options
- Message lost ho jaayega
- Delivery fail/timeout hogi, message device_inbox mein safe rahega, push fallback chalega aur reconnect pe sync
- Server message reject kar dega
- Sender ko error milega aur dobara bhejna padega
@answer 2
@explain Message ack se pehle durable likha ja chuka hai. Registry sirf routing hint hai; delivery ka truth inbox hai, isliye stale entry se sirf delay hota hai, loss nahi.
:::
