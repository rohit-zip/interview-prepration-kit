# Design: Email Service

Email 50 saal purana protocol hai aur phir bhi duniya ka sabse bada "federated" system hai: tumhara Gmail account kisi chhoti company ke apne mail server ko mail bhejta hai, aur dono ke beech koi central authority nahi. Isliye Gmail jaisa service design karna do alag duniyaon ko jodna hai: **bahar** ki duniya (SMTP, DNS ke MX records, spam bhejne wale, SPF/DKIM/DMARC), aur **andar** ki duniya (arabon mailboxes ka storage, search, threads, labels, aur fast web inbox).

Is chapter mein: SMTP inbound/outbound flow, MX records, mailbox storage (metadata DB + blob store), per-user search index, threading aur labels, spam pipeline, email authentication, aur sending reputation + retries. Concepts jo kaam aayenge: inverted index [hld-25](#/topic/hld-25), sharding [hld-11](#/topic/hld-11), queues [hld-18](#/topic/hld-18), idempotency [hld-17](#/topic/hld-17), Bloom filters [hld-23](#/topic/hld-23).

## Problem and scope

Hum Gmail jaisa email service bana rahe hain: users ka `@ourmail.com` address hai, woh duniya ke kisi bhi email address ko mail bhej sakte hain aur kisi se bhi receive kar sakte hain. Web aur mobile client se inbox dekhna, threads mein padhna, labels lagana, attachments, aur poore mailbox mein search.

Clarifying questions:

- **Scale?** Maan lo ~1 billion accounts, ~50 crore DAU.
- **Protocol support?** Bahar ke servers ke saath SMTP zaroori. Clients ke liye hamari web/mobile API; IMAP/POP support ek adapter layer (line mein mention).
- **Attachments ka size?** Max ~25 MB per mail (bada ho toh "cloud link"). Storage quota per user ~15 GB.
- **Search kitna powerful?** Full-text body + subject + sender, operators jaise `from:`, `has:attachment`, `label:`, date range.
- **Spam?** Haan, high level pipeline.
- **Out of scope:** calendar, chat, contacts sync ki details, ads.

## Requirements

### Functional

1. **Receive**: internet se aayi mail accept karna (SMTP), spam/virus check, sahi mailbox mein deliver.
2. **Send**: user ki mail internal recipients ko seedha, external ko SMTP se deliver karna; drafts, reply, forward.
3. **Inbox view**: labels (INBOX, SENT, custom) ke hisaab se threads ki list, latest pehle, unread counts.
4. **Read**: thread khol ke messages aur attachments dekhna.
5. **Organize**: labels add/remove, archive, star, read/unread, trash, spam report.
6. **Search** poore mailbox mein.
7. **Notifications**: nayi mail aate hi web/mobile pe dikhe.

### Non-functional

| Property | Target | Kyun |
|---|---|---|
| Durability | Accept kiya hua email kabhi lose nahi (blob store level ki 11-nines jaisi durability) | Email legal/financial record hai |
| Availability | Read/send 99.99%; inbound SMTP kabhi "down" na dikhe (bahar wale retry karte hain, par ghante bhar ki delay buri hai) | Business critical |
| Inbox latency | List load p99 < ~200 ms | Web app ka feel |
| Search latency | p99 < ~500 ms–1 s | User type karke wait kar raha hai |
| Delivery latency | Internal mail seconds mein; external mail depends on remote server | Chat jaisa expectation nahi, par minutes bhi nahi |
| Consistency | Apne actions ke liye read-your-writes (bheji mail Sent mein turant dikhe, label badla toh turant) | Warna user confused |
| Security/privacy | Encryption at rest + in transit (TLS), strict per-user isolation | Sabse private data |

### Out of scope

- Calendar, chat, contacts ki details.
- Ads aur promotions ka ranking.
- End-to-end encryption (S/MIME, PGP) ka deep design.
- Mailing list software, bulk marketing platform.

## Back-of-the-envelope estimates

Saare numbers **approximate**; asli point scale ka order samajhna hai.

| Quantity | Assumption | Result |
|---|---|---|
| Accounts / DAU | 1B / 50 crore | |
| Inbound accepted mails | Har account ~40/day (edge pe reject hua spam count nahi) | 40B/day → **~4.6 lakh/s avg**, peak ~10 lakh/s |
| Outbound (sent) | DAU × ~5 mails | 2.5B/day → **~30K/s** |
| Inbox/thread reads | DAU × ~20 opens | 10B/day → **~1.2 lakh/s** |
| Avg stored size per mail | Body + headers ~50 KB, attachments amortized + compression + dedup | **~75 KB** |
| New storage per day | 40B × 75 KB | **~3 PB/day** → ~1 EB/year (before replication/erasure coding) |
| Metadata per mail | ~1–2 KB per recipient copy | 40B × 1.5 KB ≈ **60 TB/day** |
| Search index | ~30% of indexed text (~10 KB text/mail) | 40B × 3 KB ≈ **120 TB/day** |

Conclusions jo design badalte hain:

- **Exabyte scale blobs**: bodies aur attachments ek database mein nahi; **blob/object store** with erasure coding aur hot/cold tiering. DB mein sirf metadata.
- Har query **ek user ke mailbox** ke andar hai. Toh partition key = `user_id`, aur search index bhi per-user.
- 4.6 lakh writes/s metadata ke liye: LSM-based wide-column store ([hld-09](#/topic/hld-09)) jo write-heavy load aaram se le.
- Ek user ka mailbox realistically lakhs mails ka ho sakta hai (15 GB quota), par phir bhi ek partition mein fit hai.

## API design

Do surfaces: bahar ke mail servers ke liye **SMTP**, aur apne clients ke liye **HTTPS API** (OAuth/session auth).

```http
GET /api/v1/threads?label=INBOX&pageSize=50&pageToken=eyJ0cyI6MTczMzg4...
```

```json
{
  "threads": [
    { "threadId": "t_9f2c", "subject": "Offer letter", "snippet": "PFA the revised...",
      "participants": ["hr@acme.com"], "lastMessageAt": "2026-12-11T09:12:03Z",
      "messageCount": 3, "unread": true, "labels": ["INBOX", "IMPORTANT"], "hasAttachment": true }
  ],
  "nextPageToken": "eyJ0cyI6MTczMzg3..."
}
```

Cursor pagination (`pageToken` = last thread ka `(lastMessageAt, threadId)`), offset nahi: inbox mein nayi mails aati rehti hain, offset pages shift kar dega.

```http
GET  /api/v1/threads/{threadId}                       -> messages with headers, body refs, attachment metadata
GET  /api/v1/messages/{messageId}/attachments/{attId} -> 302 to a short-lived signed blob URL
POST /api/v1/attachments:upload  (resumable)          -> { "attachmentId": "a_77..." }
```

```http
POST /api/v1/messages:send
Idempotency-Key: 2b7d0c1e-...
Content-Type: application/json

{
  "to": ["priya@ourmail.com", "dev@partner.io"],
  "cc": [], "subject": "Design review notes",
  "bodyHtml": "<p>Notes attached</p>",
  "attachmentIds": ["a_77..."],
  "inReplyTo": "<CAF8x...@ourmail.com>"      // keeps the thread together
}
```

```json
HTTP/1.1 202 Accepted
{ "messageId": "m_51c0", "threadId": "t_9f2c", "status": "QUEUED" }
```

`Idempotency-Key` zaroori hai: mobile pe "Send" dabaya, network gaya, app ne retry kiya; bina key ke recipient ko do mails ([hld-17](#/topic/hld-17)).

```http
POST /api/v1/threads/{threadId}:modify     { "addLabels": ["work"], "removeLabels": ["INBOX"] }   (archive)
GET  /api/v1/search?q=from:hr@acme.com has:attachment after:2026/11/01&pageToken=...
GET  /api/v1/changes?sinceChangeId=88123   -> list of changes since a cursor, for client sync
```

`/changes` mobile app ka delta sync hai: har mailbox ka ek monotonically badhta change id; app "88123 ke baad kya badla" poochhti hai, poora inbox dobara download nahi karti. Push notification sirf "kuch badla" ka signal hai; data `/changes` se aata hai.

## Data model

Do bilkul alag stores: **metadata** (chhota, bahut zyada queries, structured) aur **content** (bada, immutable, kam padha jaata).

**Metadata: wide-column store (Bigtable / Cassandra / HBase type), partition key `user_id`**

| Table | Key | Columns |
|---|---|---|
| `messages` | `(user_id, message_id)` | thread_id, rfc_message_id, from, to, cc, subject, snippet, received_at, size, labels (set), flags (read, starred), body_blob_ref, attachments [{name, size, mime, blob_ref}], spam_score |
| `threads` | `(user_id, thread_id)` | subject, participants, last_message_at, message_ids, labels summary, unread count |
| `label_index` | `(user_id, label_id, last_message_at DESC, thread_id)` | (empty / small) |
| `label_counts` | `(user_id, label_id)` | total, unread |
| `thread_lookup` | `(user_id, rfc_message_id)` | thread_id (threading ke liye) |
| `changes` | `(user_id, change_id)` | type, message/thread id (TTL ~30 days) |

`label_index` hi inbox hai: "INBOX label wale threads, latest pehle" = ek partition ke andar ek range scan. Label lagana/hatana = is table mein row add/delete + `threads` update. Ek user ke saare rows ek partition (ya ek tablet range) mein, toh ek user ki saari queries ek shard pe ([hld-11](#/topic/hld-11)).

**Content: blob store**

```text
blob key = sha256(content)             (content-addressed, so identical bytes are stored once)
blob     = compressed + encrypted MIME body or attachment
refcount maintained per blob; garbage collected when it reaches 0
```

Ek mail 50 internal recipients ko gayi: 50 metadata rows (har mailbox ki apni copy, apne labels/read state ke saath) par body aur attachment blob **ek hi** baar. Viral PDF jo lakhs logon ke paas hai, ek baar stored. (Dedup aur encryption-at-rest saath kaise chalte hain, ye key management ka detail hai; per-tenant keys ke saath dedup sirf usi scope mein hota hai. Interview mein ek line kaafi.)

**Kyun ye choice?** Metadata write-heavy (4.6 lakh/s) aur key-access patterned hai, cross-user joins nahi: LSM wide-column store fit hai. Relational DB (sharded Postgres/MySQL by user_id) bhi chal sakta hai; bade providers historically apne custom stores pe chalte hain. Blobs ke liye object store: sasta, practically unlimited, erasure coded, tiered (6 mahine se purani mail cold tier pe).

## High-level design

```mermaid
flowchart LR
    EXT["External mail servers"] --> MXE["Inbound SMTP edge (MX hosts)"]
    MXE --> SP["Spam and malware pipeline"]
    SP --> DS[Delivery service]
    DS --> MD[("Metadata store (by user_id)")]
    DS --> BL[("Blob store")]
    DS --> K[["Event log (Kafka)"]]
    K --> IDX["Search indexer"]
    K --> NT["Notification service"]
    C["Web and mobile clients"] --> API["API servers"]
    API --> MD
    API --> BL
    API --> SR["Search service (per-user index)"]
    API --> SND[Send service]
    SND --> DS
    SND --> OQ[["Outbound queue"]]
    OQ --> OUT["Outbound MTAs (DKIM signing, IP pools)"]
    OUT --> EXT
```

**Write path 1: inbound (internet se mail aayi)**

1. Remote server DNS mein `ourmail.com` ka **MX record** dekhta hai aur hamare inbound SMTP edge se TCP connection kholta hai.
2. Edge: IP reputation aur rate limit check, STARTTLS, SPF/DKIM/DMARC verify, recipient exist karta hai ya nahi (nahi toh `550` reject).
3. Message **durably queue** hone ke baad hi `250 OK` (ab responsibility hamari).
4. Spam/malware pipeline score deta hai: reject, SPAM label, ya INBOX.
5. Delivery service har recipient ke liye: body/attachments blob store mein (dedup), metadata rows, thread assign, labels, counts update, change log entry.
6. Event Kafka pe: search indexer index update karta hai, notification service user ke devices ko push bhejti hai.

**Write path 2: outbound (user ne mail bheji)**

1. Client `POST /messages:send` (idempotency key ke saath). Send service: per-user rate limit, size check, sender ki mailbox mein Sent label ke saath store.
2. Internal recipients (`@ourmail.com`): seedha delivery service, SMTP ki zaroorat nahi (seconds mein).
3. External: outbound queue → outbound MTA DKIM signature lagata hai, recipient domain ka MX lookup, SMTP se deliver, `4xx` pe retry with backoff, `5xx` pe bounce mail sender ko.

**Read path:**

1. Inbox: `label_index` range scan (user_id, INBOX) → top 50 threads → `threads` rows (batch get). Hot users ke liye recent page cache.
2. Thread kholna: messages metadata + body blobs (chhote bodies metadata ke saath inline cache kiye ja sakte hain), attachments signed URL se direct blob store/CDN se.
3. Search: search service user ke index shard pe query, matching message ids → metadata batch fetch.

## Deep dives

### 1. SMTP flow aur MX records

**MX record** DNS mein batata hai "is domain ki mail kaun receive karta hai":

```text
ourmail.com.   MX  10  mx1.ourmail.com.
ourmail.com.   MX  10  mx2.ourmail.com.
ourmail.com.   MX  20  mx-backup.ourmail.com.
```

Kam number = zyada priority. Same priority wale hosts pe sender load spread karta hai; sab fail ho toh 20 wala try. Har MX hostname ke peeche hamara anycast/load-balanced SMTP edge fleet hota hai ([hld-05](#/topic/hld-05)).

**SMTP conversation** (simplified):

```mermaid
sequenceDiagram
    participant S as Sender MTA
    participant E as Our SMTP edge
    participant Q as Durable queue
    S->>E: TCP connect port 25, EHLO sender.io
    E-->>S: 250 capabilities incl. STARTTLS
    S->>E: STARTTLS, then EHLO again over TLS
    S->>E: MAIL FROM bounce@sender.io
    S->>E: RCPT TO priya@ourmail.com
    E-->>S: 250 OK (recipient exists)
    S->>E: DATA, headers and body
    E->>Q: persist message (replicated)
    Q-->>E: stored
    E-->>S: 250 OK queued
```

Sabse important rule: **`250 OK` = humne responsibility le li**. Iske baad sender apni copy delete kar deta hai. Isliye `250` tabhi bolo jab message replicated durable storage mein ho (store-and-forward). Agar hum overload mein hain, toh `421`/`451` (temporary failure) bolo: sender ka MTA khud baad mein retry karega, mail lose nahi hogi. Ye SMTP ka built-in backpressure hai.

Response codes ka matlab: `2xx` success, `4xx` temporary (retry karo), `5xx` permanent (mat karo, bounce). Recipient exist nahi karta → `550` turant, taaki spammers ke liye "backscatter" bounce na banayein.

**Outbound** mein hum hi "sender MTA" hain: recipient domain ka MX lookup (DNS cache ke saath), priority order mein connect, STARTTLS (aur jahan domain MTA-STS publish kare, wahan TLS mandatory), deliver.

Clients (Outlook, Thunderbird) ke liye submission port 587 (authenticated SMTP) aur mailbox access ke liye IMAP: dono ek **protocol adapter layer** hain jo andar wahi APIs call karti hai.

### 2. Mailbox storage: metadata vs blobs

Galat design: ek `emails` table jisme body aur attachments BLOB columns mein. Problems: inbox list (jisme sirf subject/snippet chahiye) bhi bade rows padhegi, DB ka storage exabytes mein, backups impossible, compaction pe 25 MB values.

Sahi split:

| | Metadata store | Blob store |
|---|---|---|
| Size per item | ~1–2 KB | KBs se 25 MB |
| Access | Bahut frequent (list, labels, flags) | Kabhi kabhi (thread kholne pe) |
| Mutability | Mutable (labels, read flag) | **Immutable** (mail kabhi badalti nahi) |
| Store | LSM wide-column, partition by user_id | Object store, content-addressed, erasure coded |
| Caching | Recent inbox pages | CDN/signed URLs for attachments |

**Delivery ka order (crash-safe):** (1) blob likho (content hash key; dobara likha toh same key, idempotent), (2) metadata rows likho (message_id deterministic, e.g. hash of queue id + recipient, taaki retry duplicate na banaye), (3) counts + change log. Beech mein crash? Queue se message dobara process hoga; har step idempotent hai. Orphan blobs (metadata ban hi nahi paaya) background GC saaf karta hai.

**Tiering aur quota:** recent (30–90 din) mail hot tier pe, purani cold/cheaper tier pe (thread kholne pe thodi zyada latency theek hai). Quota per user = sum of sizes of their messages (dedup ka fayda user ko nahi, provider ko milta hai).

**Delete:** Trash label, 30 din baad hard delete: metadata delete + blob refcount decrement. Legal hold wale accounts pe delete band.

### 3. Search over mail: per-user inverted index

Search ka core inverted index hai ([hld-25](#/topic/hld-25)): term → list of message ids. Sawal hai **kaisa partition**:

| Option | Kaise | Problem |
|---|---|---|
| Ek global index (term → saare users ke docs) | Term-partitioned, jaise web search | Har query ko user filter lagana padega; "meeting" jaise term ki posting list arabon entries ki; privacy risk; ek user ka delete poore index mein |
| **Per-user index** | Har user ka chhota apna index, user_id se shard | Har query sirf ek chhote index pe; isolation natural; mailbox delete = index delete |

**Per-user index** chunte hain. Ek user ka index MBs se kuch GB tak; shards pe user_id se distribute. Inactive users ke index cold storage pe, query aane pe load (pehli search thodi slow, theek hai).

**Indexing pipeline:** delivery event → Kafka → indexer: MIME parse, HTML strip, tokenization (multiple languages), attachments ka text extraction (PDF, docs) sandboxed workers mein, phir user ke index mein append. **Near real-time**: mail aane ke kuch seconds baad searchable. LSM jaisa: naye docs chhote in-memory segments mein, background merge.

**Query:** `from:hr@acme.com has:attachment offer after:2026/11/01`. Structured operators (from, to, label, has:attachment, date) **fields** hain jo filter bante hain; free text (`offer`) inverted index pe. Results relevance + recency se sort (email mein recency zyada matter karti hai). Labels badalte rehte hain, toh label filter index ke bajaye metadata se apply karna practical hai (ya index mein label field ko jaldi update karna).

::: tip
Interview mein bolo: "Email search web search jaisa nahi hai. Har query ek user ke andar hai, toh index ko user se partition karna sab kuch simple kar deta hai: chhoti posting lists, natural isolation, aur account delete pe ek index file hatao."
:::

### 4. Threading aur labels

**Threading:** kaunsi mail kis conversation ki hai?

1. Headers: har mail ka unique `Message-ID`. Reply mein `In-Reply-To` (parent ka id) aur `References` (poori chain). Agar inme se koi id user ke `thread_lookup` mein mil gaya → usi thread mein daalo.
2. Fallback: kuch clients headers sahi nahi bhejte. Tab normalized subject ("Re:", "Fwd:" hata ke) + participants overlap + time window (e.g. kuch hafte) pe heuristic.
3. Thread per user hai: same mail do users ke paas alag thread ids mein ho sakti hai.

**Labels vs folders:** folder mein ek mail ek hi jagah; label many-to-many (ek mail "work" aur "travel" dono mein). Folders labels ka special case hain. System labels: INBOX, SENT, DRAFT, SPAM, TRASH, UNREAD, STARRED. "Archive" = INBOX label hatao, bas.

Thread level pe labels = uske messages ke labels ka union (ek message pe bhi INBOX hai toh thread inbox mein). Unread counts har label ke liye **counter** maintain karo (`label_counts`), har read/unread/label change pe increment/decrement. Har baar count query karna (label ke saare threads scan) mehenga hota. Counters kabhi drift karein toh background job recompute karti hai.

IMAP adapter labels ko folders jaisa dikhata hai (ek mail do "folders" mein dikhegi); ye protocol mapping ka detail hai.

### 5. Spam filtering pipeline

Spam inbound traffic ka bahut bada hissa hai (industry estimates aksar aadhe ya usse zyada batate hain). Har layer sasti se mehengi ki taraf, taaki zyada spam sasti layer pe hi ruk jaaye:

| Layer | Kab | Checks | Action |
|---|---|---|---|
| 1. Connection | TCP/EHLO pe | Sender IP reputation, known-bad lists, rate per IP, reverse DNS | Connection reject / throttle (`421`) |
| 2. Envelope | RCPT TO pe | Recipient exists? Dictionary attack pattern | `550` |
| 3. Authentication | DATA ke baad | SPF, DKIM, DMARC results (neeche) | DMARC `p=reject` fail → reject |
| 4. Content | Accept ke baad | ML classifier (text, headers, structure), URL reputation, known spam fingerprints (hashes) | Score |
| 5. Malware | Accept ke baad | Attachment scanning, risky file types, sandbox detonation for suspicious files | Quarantine / strip |
| 6. User signals | Hamesha | "Report spam"/"Not spam", contacts, per-user filters | Model feedback, per-user overrides |

Final decision: score threshold se SPAM label ya INBOX. Model inputs mein sender reputation (domain + IP), user ka us sender ke saath history, aur aggregate signals ("is campaign ko 10 lakh users ne spam mark kiya") hote hain. Known-bad URL/hash sets ke liye Bloom filter ek sasta pre-check hai ([hld-23](#/topic/hld-23)).

Reject at SMTP time vs accept-and-label: pakka spam ho toh SMTP pe hi reject (storage bachi, sender ko pata chala). Doubtful ho toh accept karke SPAM folder (false positive se user ki zaroori mail gayab nahi hoti; woh spam folder mein dhoondh sakta hai).

### 6. SPF, DKIM, DMARC, reputation aur retries

Email ka `From:` header koi bhi kuch bhi likh sakta hai. Ye teen DNS-based mechanisms spoofing rokte hain:

| Mechanism | Kya prove karta hai | Kaise |
|---|---|---|
| **SPF** | Ye IP is domain ki taraf se bhejne ke liye authorized hai | Domain DNS TXT record mein allowed IPs/ranges list karta hai; receiver envelope sender (MAIL FROM) ke domain ka record check karta hai |
| **DKIM** | Message rasta mein badla nahi aur is domain ne sign kiya | Sending server headers + body ka hash private key se sign karta hai; public key DNS mein (`selector._domainkey.domain`); receiver verify karta hai |
| **DMARC** | Visible `From:` domain SPF ya DKIM se **aligned** hai, aur fail pe kya karna hai | DNS policy `p=none / quarantine / reject` + aggregate reports domain owner ko |

Outbound pe hum: har mail DKIM sign karte hain (keys periodically rotate), apne sending IPs SPF mein publish karte hain, aur apna DMARC policy rakhte hain. Inbound pe yahi teen verify karte hain. Forwarding SPF tod deta hai (forwarder ka IP alag hai); isliye DKIM zyada robust hai, aur ARC jaisa mechanism forwarding chain ka auth result carry karta hai.

**Sending reputation:** receiving providers hamare IPs aur domain ko score karte hain. Agar hamare users (ya hack hue accounts) spam bhejein, toh hamari saari users ki mail doosre providers pe spam mein jaane lagegi. Bachaav:

- **Per-user outbound rate limits** (e.g. per day recipients ki limit) aur anomaly detection: account achanak hazaaron anjaan logon ko mail bhej raha hai = shayad compromised, send rok do.
- Outbound bhi spam classifier se guzarta hai.
- **IP pools**: alag traffic types (user mail vs system notifications) alag IPs se, taaki ek ki reputation doosre ko na giraye. Naye IPs ko dheere dheere "warm up" karo.
- Receiving providers ke feedback loops aur bounce rates monitor karo.

**Retries:** remote server ne `4xx` diya (greylisting, overload, mailbox temporarily full), ya connect hi nahi hua: message outbound queue mein rehta hai, **exponential backoff** se retry (minutes, phir ghante), total kuch dinon tak (common MTA defaults lagbhag 4–5 din). Har domain ke liye concurrency limit, taaki ek receiver ko flood na karein (warna woh humein throttle karega). `5xx` ya retries khatam → sender ko **bounce** (delivery status notification) mail. Ek domain down ho toh uski queue doosre domains ko block na kare: per-destination-domain queues.

## Trade-offs and alternatives

| Decision | Option A | Option B | Humne kya chuna aur kyun |
|---|---|---|---|
| Body storage | DB mein BLOB column | Blob store + metadata DB | **Split**: list queries chhote rows padhein, exabytes sasta object store mein, blobs immutable |
| Metadata DB | Sharded relational | LSM wide-column | **Wide-column** (by user_id): write-heavy, per-user range scans; relational bhi chal sakta hai chhote scale pe |
| Attachment storage | Per-recipient copy | Content-addressed dedup + refcount | **Dedup**: ek mail 50 logon ko = ek blob; refcount GC ki complexity accept |
| Search index | Global term-partitioned | Per-user index | **Per-user**: har query ek user ki, chhote indexes, isolation, delete simple |
| Indexing | Sync on delivery | Async via Kafka | **Async**: delivery fast rahe, index kuch seconds peeche theek hai |
| SMTP ack | Ack phir store | Durable store phir `250` | **Store first**: `250` ke baad responsibility hamari |
| Spam decision | Sab reject | Doubtful → SPAM folder | **Layered**: pakka spam reject, doubtful accept-and-label (false positives recoverable) |
| Folders vs labels | Folders | Labels (many-to-many) | **Labels**: folders ek special case; IMAP adapter folders ki tarah dikhata hai |
| Unread counts | Query time pe count | Maintained counters | **Counters** + periodic reconcile: inbox load fast |
| Client sync | Poll full inbox | Change log cursor + push signal | **Change log** + push "kuch badla" |

## Failures, bottlenecks and scaling

**10x pe kya tootega:**

- **Inbound edge** spam waves pe: connection-level filtering sasta rakhna, IP reputation cache in-memory, autoscale edge fleet, `421` se backpressure.
- **Big mailbox users** (kuch accounts ke paas crores mails, ya ek inbox jisme automated system har second mail bhej raha): partition hot. Per-sender rate limits inbound pe, aur bahut bade mailboxes ko sub-partitions (user_id + time bucket) mein split.
- **Viral mail** (company-wide announcement 5 lakh employees ko): delivery fan-out bada; blob ek baar, metadata writes batch mein, queue se smooth.
- **Search index** growth: inactive users ke index cold tier pe, merge/compaction tuning.

**Failure scenarios:**

| Failure | Kya hota hai | Recovery |
|---|---|---|
| Inbound edge overloaded | Naye connections slow | `421/451` temporary failures; remote MTAs retry karte hain, mail lose nahi |
| Delivery worker crash mid-delivery | Kuch steps ho gaye, kuch nahi | Queue redelivery; blob (hash key) aur metadata (deterministic id) idempotent; orphan GC |
| Metadata shard down | Kuch users ka inbox nahi khulta | Replication + failover ([hld-10](#/topic/hld-10)); inbound queue mein mail rukti hai, khoti nahi |
| Search index lag | Nayi mail search mein nahi | Recent mails ka fallback metadata scan; Kafka lag alert |
| Remote domain down | Outbound mails atak gayi | Per-domain queue, backoff retries kuch din tak, phir bounce |
| Our IP blocklisted | Bheji mail spam mein ya reject | Compromised accounts block, IP pool rotate, delisting process, reputation dashboards |
| Region outage | Users read/send nahi kar paate | Multi-region replicas; inbound MX multiple regions mein (MX priorities) |

**Monitoring:** inbound accept rate vs temp-fail rate, end-to-end delivery latency (SMTP accept → inbox visible), outbound queue depth per destination domain, bounce rate, spam false-positive reports ("Not spam" clicks), DMARC failure rate, index lag, inbox API p99 ([hld-22](#/topic/hld-22)).

## How to run this in a 45-minute interview

| Minute | Kya karna hai |
|---|---|
| 0–5 | Scope: send/receive internet-wide, inbox, labels, search, attachments, spam. Scale numbers |
| 5–9 | Estimates: inbound mails/s, PB/day storage → metadata vs blob split; per-user queries |
| 9–13 | APIs: threads list (cursor), send (idempotency), search, changes; SMTP as external interface |
| 13–18 | Data model: messages/threads/label_index by user_id, blob store content-addressed |
| 18–25 | HLD: MX → SMTP edge → spam → delivery → stores + Kafka → indexer/notifications; outbound queue → MTAs |
| 25–38 | Deep dives: SMTP + `250` durability + retries; per-user search index; spam layers + SPF/DKIM/DMARC |
| 38–43 | Threading/labels, failures, reputation |
| 43–45 | Recap |

**L4 (SDE-2) answer mein zaroor ho:** MX + SMTP inbound/outbound, metadata vs blob split, partition by user_id, inbox via label index, async search indexing, spam pipeline ka outline, send idempotency.

**L5 signal:** `250 OK` = responsibility (store before ack), 4xx/5xx semantics aur per-domain retry queues, per-user index ka reasoning, content-addressed dedup with refcount GC, SPF/DKIM/DMARC ko alignment ke saath samjhana, sending reputation (rate limits, compromised accounts, IP pools), idempotent multi-step delivery.

**Common follow-ups:**

- *"Ek mail 1 lakh internal users ko gayi, kitna storage?"* Body/attachment blob ek baar; 1 lakh metadata rows (~1–2 KB each, ~150 MB). Fan-out async queue se.
- *"Hamara server down tha, kya mails kho gayi?"* Nahi: sender MTAs `250` na milne pe kuch dinon tak retry karte hain; aur multiple MX hosts hain.
- *"Search mein nayi mail kitni der baad?"* Async indexing, target few seconds; tab tak recent mail metadata scan se.
- *"Phishing mail jo bank ke naam se aayi, kaise pakdoge?"* DMARC alignment fail (From domain bank ka, par SPF/DKIM bank ke nahi), lookalike domain detection, URL reputation, content model.
- *"Hacked account se spam ja raha hai?"* Outbound rate limits, anomaly detection, outbound spam scoring, account lock + user ko notify.

## Quick recap

- Email = federated system. Bahar: DNS **MX records** + **SMTP**; andar: mailbox storage, search, threads, labels.
- **`250 OK` = responsibility hamari**: message durable hone ke baad hi ack; overload pe `4xx` (sender retry karega). `5xx` = permanent, bounce.
- Storage split: **metadata** (wide-column, partition `user_id`, mutable labels/flags) vs **blobs** (object store, immutable, content-addressed dedup + refcount, tiered).
- Inbox = `label_index` range scan; unread counts = maintained counters; client sync = change-log cursor + push signal.
- Search: **per-user inverted index**, async near-real-time indexing via Kafka, operators as structured filters.
- Threading: `Message-ID` / `In-Reply-To` / `References`, fallback normalized subject; labels many-to-many, archive = INBOX label hatao.
- Spam: layered (connection → envelope → auth → content → malware → user signals); pakka spam reject, doubtful SPAM folder.
- **SPF** (authorized IPs), **DKIM** (signature), **DMARC** (From alignment + policy). Outbound: DKIM sign, rate limits, IP pools, backoff retries for days, per-domain queues, bounce on failure.

::: card
@q MX record kya hai aur multiple MX records kyun?
@a DNS record jo batata hai ki domain ki mail kaunse hosts receive karte hain, priority number ke saath (kam = zyada priority). Same priority pe sender load spread karta hai, upar wale fail hon toh agli priority try karta hai. Isse inbound redundancy aur load balancing dono milte hain.
:::

::: card
@q SMTP mein "250 OK" ka kya matlab hai, aur design pe iska asar?
@a 250 ke baad responsibility receiver ki ho jaati hai; sender apni copy hata deta hai. Isliye 250 tabhi bolo jab message replicated durable storage mein ho (store-and-forward). Overload mein 421/451 temporary failure do: sender ka MTA baad mein khud retry karega, mail lose nahi hogi.
:::

::: card
@q 4xx aur 5xx SMTP responses mein farak? Outbound retries kaise?
@a 4xx temporary (greylisting, overload): message queue mein rakho, exponential backoff se kuch dinon tak retry. 5xx permanent (mailbox exist nahi): retry mat karo, sender ko bounce bhejo. Retries per destination domain queue mein, concurrency limits ke saath, taaki ek down domain baaki ko block na kare.
:::

::: card
@q Email body aur attachments DB mein kyun nahi rakhte?
@a Scale PB/day ka hai, aur inbox list ko sirf chhoti metadata chahiye. Body DB mein ho toh har list query bade rows padhegi, storage aur backup unmanageable. Metadata (labels, flags, subject, snippet) wide-column DB mein by user_id; body/attachments immutable blobs object store mein, content hash se dedup, erasure coding aur cold tiering.
:::

::: card
@q Ek mail 50 internal recipients ko gayi. Storage kaise hoga?
@a Har recipient ke mailbox mein apni metadata row (kyunki labels, read state, thread id har user ke alag hain), par body aur attachments content-addressed blob mein ek hi baar, refcount 50. Delete pe refcount ghatta hai; zero hone pe GC blob hata deta hai.
:::

::: card
@q Email search ke liye per-user index kyun, global index kyun nahi?
@a Har search ek hi user ke mailbox ke andar hai. Global index mein har query pe user filter, aur common words ki posting lists arabon entries ki. Per-user index chhota hai, user_id se shard hota hai, isolation natural hai, aur account delete = index delete. Indexing async (Kafka) aur near real-time.
:::

::: card
@q Email threading kaise karte ho?
@a Headers se: har mail ka Message-ID, reply mein In-Reply-To aur References. Inme se koi id user ke thread_lookup mein mila toh usi thread mein. Headers na hon toh fallback: normalized subject (Re:/Fwd: hata ke) + participants + time window. Thread per-user hota hai.
:::

::: card
@q Labels aur folders mein kya farak hai, aur inbox query kaise fast hoti hai?
@a Folder mein mail ek jagah, label many-to-many; folders labels ka special case. Archive = INBOX label hatana. Inbox = label_index table (user_id, label, last_message_at desc, thread_id) pe ek partition ka range scan. Unread counts per label counters mein maintained, har baar count nahi karte.
:::

::: card
@q SPF, DKIM aur DMARC mein farak batao.
@a SPF: domain DNS mein batata hai kaunse IPs uski taraf se bhej sakte hain. DKIM: sending server message ko private key se sign karta hai, public key DNS mein; receiver verify karta hai ki message badla nahi. DMARC: visible From domain SPF ya DKIM se aligned hona chahiye, aur fail pe policy (none/quarantine/reject) + reports. Teeno milke spoofing aur phishing rokte hain.
:::

::: card
@q Spam filtering pipeline ki layers?
@a Sasti se mehengi: connection (IP reputation, rate limits), envelope (recipient exists, dictionary attacks), authentication (SPF/DKIM/DMARC), content (ML classifier, URL reputation, fingerprints), malware (attachment scanning, sandbox), user signals (report spam, contacts). Pakka spam SMTP pe reject, doubtful accept karke SPAM folder.
:::

::: card
@q Sending reputation kya hai aur kaise bachate ho?
@a Doosre providers hamare IPs/domain ko score karte hain; hamare users spam bhejein toh sabki mail spam mein jaayegi. Bachaav: per-user outbound rate limits, compromised account anomaly detection, outbound spam scoring, alag traffic ke liye IP pools aur naye IPs ka warm-up, bounce/complaint rates monitor karna, DKIM/SPF/DMARC sahi.
:::

::: card
@q Mobile app inbox ko efficiently sync kaise rakhti hai?
@a Har mailbox ka ek monotonic change log (change id). App last change id yaad rakhti hai aur `/changes?since=` se sirf delta laati hai. Nayi mail pe push notification sirf "kuch badla" ka signal hai; data delta API se aata hai. Change log purana ho gaya (TTL) toh full resync.
:::

::: quiz
@q Hamara inbound SMTP server overloaded hai. Mail lose kiye bina sabse sahi response kya hai?
@options
- 250 OK bol ke message memory mein rakh lo
- 421/451 temporary failure, sender ka MTA baad mein retry karega
- 550 permanent failure
- Connection ko bina response ke hang chhod do
@answer 2
@explain 4xx SMTP ka built-in backpressure hai: sender queue mein rakh ke retry karta hai. 250 bina durable storage ke = crash pe mail lost. 550 = sender bounce bhej dega.
:::

::: quiz
@q Email system mein metadata aur blobs ko alag stores mein kyun rakhte hain?
@options
- Kyunki SMTP aisa maangta hai
- Metadata chhota, mutable aur bahut frequently padha jaata hai; bodies/attachments bade, immutable aur kam padhe jaate hain
- Blob store mein search fast hota hai
- Metadata DB mein encryption nahi hoti
@answer 2
@explain Access pattern alag hai. Inbox list sirf metadata padhti hai; bodies exabytes mein hain aur object store sasta, durable, tiered hai. Immutable blobs dedup bhi ho sakte hain.
:::

::: quiz
@q Email ke metadata tables ka partition key kya hona chahiye?
@options
- message_id
- sender domain
- user_id (mailbox owner)
- received date
@answer 3
@explain Lagbhag har query (inbox, thread, labels, search) ek user ke mailbox ke andar hai. user_id pe partition = ek user ki queries ek shard pe, cross-shard queries nahi.
:::

::: quiz
@q Ek mail ka visible From: "support@bank.com" hai, par SPF aur DKIM dono kisi aur domain ke liye pass hote hain. Kaunsa mechanism ise pakadta hai?
@options
- MX record
- DMARC alignment check
- STARTTLS
- Greylisting
@answer 2
@explain DMARC check karta hai ki visible From domain SPF ya DKIM ke authenticated domain se aligned hai. Yahan alignment fail hai, aur bank ki DMARC policy reject/quarantine bolegi.
:::

::: quiz
@q Remote domain ka server ghante bhar se down hai. Hamari outbound mails ka kya hona chahiye?
@options
- Turant bounce kar do
- Per-domain queue mein rakh ke exponential backoff se kuch dinon tak retry, phir bounce
- Doosre domain pe bhej do
- Har second retry karte raho
@answer 2
@explain Connection failure temporary maana jaata hai. Backoff se retry (aur per-domain concurrency limit) remote server ko flood nahi karta; retries khatam hone par sender ko bounce notification.
:::

::: quiz
@q Gmail jaise system mein search index ka sabse practical partitioning?
@options
- Ek global index, term se partitioned
- Per-user index, user_id se sharded
- Koi index nahi, har search pe saari mails scan
- Sender domain se partitioned index
@answer 2
@explain Har query ek mailbox tak limited hai. Per-user index chhote posting lists, natural privacy isolation aur simple deletion deta hai.
:::

::: quiz
@q Mobile client ne "Send" dabaya, network timeout hua aur app ne retry kiya. Recipient ko do mails jaane se kaun rokta hai?
@options
- DKIM signature
- Send API pe Idempotency-Key, jiske duplicate pe server pehla result lautata hai
- SPF record
- Spam filter
@answer 2
@explain Server idempotency key ke saath pehla messageId store karta hai; same key ka retry naya message nahi banata. DKIM/SPF authentication ke liye hain, dedupe ke liye nahi.
:::
