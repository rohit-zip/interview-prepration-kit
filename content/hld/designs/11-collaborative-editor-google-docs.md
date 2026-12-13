# Design: Collaborative Editor (Google Docs)

Google Docs kholo, ek doc ka link teen dost ko bhejo, aur sab ek saath type karo. Har kisi ko doosre ka cursor dikhta hai, letters live aate hain, aur 10 minute baad bhi sabki screen pe **bilkul same text** hota hai. Yeh "bilkul same" hi is problem ka dil hai. Chat app ([hld-d05](#/topic/hld-d05)) mein messages ek list mein append hote hain; yahan sab log **ek hi string ko ek hi waqt pe** beech beech mein edit kar rahe hain. Do log same position pe type karein toh kaunsa letter pehle aayega? Network slow ho toh? Koi offline chala gaya aur 20 minute baad wapas aaya toh?

Is chapter mein hum ek real-time collaborative text editor design karenge: concurrency ka algorithm (OT vs CRDT), har document ke liye ek "session server" aur us tak routing, operation log + snapshots, cursors aur presence, offline edits, aur permissions. Real-time transport (WebSocket) ki basics [hld-03](#/topic/hld-03) mein ho chuki hain, yahan use karenge.

## Problem and scope

Hum ek web-based rich text editor bana rahe hain jisme ek document ko multiple users ek saath edit kar sakein, har edit doosron ko ~100–200 ms mein dikhe, aur aakhir mein sabke paas same content ho (convergence). Document save hota rehta hai (koi "Save" button nahi), version history milti hai, aur sharing (viewer / commenter / editor) hoti hai.

Interviewer se yeh clarifying questions poochho:

- **Sirf plain text ya rich text?** Assume: rich text (bold, headings, lists), par design ko hum text operations pe samjhayenge; formatting bhi "operations" hi hain.
- **Ek doc pe kitne log ek saath?** Assume: typically 1–10, max ~100 active editors per doc (Google Docs bhi ek limit rakhta hai, us ke baad users view-only mode mein aate hain).
- **Offline editing chahiye?** Assume: haan, thodi der ka offline (flight mein) support karna hai, reconnect pe merge.
- **Version history?** Haan, "kisne kab kya badla" aur purane version pe restore.
- **Comments, suggestions mode?** Comments haan (simple), suggestion mode out of scope.
- **Scale?** Assume: 10 crore (100M) DAU, ~1 billion documents.

## Requirements

### Functional

- Document create, open, edit; changes auto-save.
- **Real-time collaboration**: multiple users ek doc ko ek saath edit karein, sabko live updates dikhein.
- **Convergence**: sab clients aakhir mein same document state pe pahunchein, chahe edits kisi bhi order mein pahunchein.
- **Presence**: kaun doc mein hai (avatars), aur sabke cursors / selections live.
- **Offline edits**: network jaane pe bhi type kar sako; wapas aane pe merge.
- **Version history**: purane versions dekho, restore karo.
- **Sharing**: owner / editor / commenter / viewer roles; link sharing.
- Comments on a text range.

### Non-functional

| Property | Target |
|---|---|
| Local typing latency | 0 ms feel (optimistic, local apply), kabhi network pe wait nahi |
| Remote edit visible | p99 < 200–300 ms same region mein |
| Durability | Ek acknowledged edit kabhi lose nahi hona chahiye |
| Consistency | Per-document **strong ordering** (ek doc ki edits ka ek total order), clients eventually converge |
| Availability | 99.95%+; ek session server gire toh doc few seconds mein doosre pe reopen |
| Scale | 100M DAU, ~1B docs, ~10M concurrent open docs at peak |

### Out of scope

- Spreadsheet / slides (same ideas, alag data model).
- Suggestion mode, real-time voice/video.
- Full-text search across docs ([hld-25](#/topic/hld-25) ka inverted index wahan lagta).
- Rendering engine aur rich-text layout ki details.

## Back-of-the-envelope estimates

Assumptions (rough, round numbers, [hld-07](#/topic/hld-07) style):

| Quantity | Assumption / math | Result |
|---|---|---|
| DAU | given | 100M |
| Peak concurrent open docs | ~10% DAU ek saath doc khole | ~10M open docs |
| Concurrent connections | ~1.2 user per open doc avg (zyada docs solo hote hain) | ~12M WebSockets |
| Edit ops per active typist | ~2–5 ops/s jab type kar raha ho; batching ke baad ~1–2 msgs/s | |
| Users actively typing at peak | ~20% of connected users | ~2.4M typists |
| Op messages/s at peak | 2.4M × ~2 | **~5M ops/s** (write) |
| Fan-out | har op baaki collaborators ko; avg doc mein ~1.2 users | ~1–2M outbound msgs/s extra |
| Op size | position + text + metadata ~100 bytes | |
| Op log per day | 5M ops/s peak, average ~1M ops/s × 10^5 s × 100 B | ~10 TB/day raw |
| Doc storage | 1B docs × avg 50 KB snapshot | ~50 TB snapshots (× 3 replicas ≈ 150 TB) |

Isse kya decide hua:

- **~12M WebSocket connections**: ek server ~50K–100K connections comfortable handle kare toh ~150–250 gateway servers. Connection tier alag aur horizontally scalable hona chahiye.
- **~5M ops/s** total, par **per document** rate chhota hai (ek doc pe max kuch dozen ops/s). Matlab problem "ek bahut hot DB" nahi, balki **lakhon chhote, independent streams** hai. Har doc ko ek single owner (session) pe serialize kar sakte hain.
- **~10 TB/day op log**: poora op log hamesha rakhna mehenga hai. Isliye **snapshots + log compaction** zaroori; purane ops ko version history ke liye coarse checkpoints mein merge kar do.

## API design

Do tarah ke APIs: normal REST (doc metadata, sharing, history) aur ek **WebSocket session** (live editing).

### REST

```http
POST /v1/docs
Authorization: Bearer <token>
{ "title": "Q4 planning" }

201 Created
{ "docId": "d_8f3k2", "title": "Q4 planning", "ownerId": "u_42", "revision": 0 }
```

```http
GET /v1/docs/d_8f3k2
200 OK
{ "docId": "d_8f3k2", "title": "Q4 planning", "revision": 1842,
  "snapshot": { "revision": 1800, "content": "..." },
  "opsSinceSnapshot": [ /* ops 1801..1842 */ ],
  "role": "editor" }
```

```http
GET /v1/docs/d_8f3k2/history?before=1842&limit=50     # version history, cursor pagination
POST /v1/docs/d_8f3k2/restore   { "revision": 1500 }    # restore = a NEW op that sets content, history stays
POST /v1/docs/d_8f3k2/permissions  { "principal": "u_77", "role": "commenter" }
```

### WebSocket session (live editing)

Client `wss://collab.example.com/v1/docs/d_8f3k2/session` se connect karta hai (auth token handshake mein). Messages JSON (ya production mein compact binary):

```jsonc
// client -> server: "I made these ops on top of revision 1842"
{ "type": "ops", "clientId": "c_19", "clientSeq": 57, "baseRevision": 1842,
  "ops": [ { "insert": "Hello", "at": 120 } ] }

// server -> author: acknowledged, your ops became revision 1843
{ "type": "ack", "clientSeq": 57, "revision": 1843 }

// server -> everyone else: transformed ops at revision 1843
{ "type": "remoteOps", "revision": 1843, "author": "u_42",
  "ops": [ { "insert": "Hello", "at": 120 } ] }

// presence (not persisted, can be dropped)
{ "type": "cursor", "userId": "u_42", "anchor": 125, "head": 125 }
```

`clientId + clientSeq` ek **idempotency key** jaisa kaam karta hai ([hld-17](#/topic/hld-17)): reconnect ke baad client same batch dobara bheje toh server use pehchaan ke duplicate apply nahi karta, sirf ack dobara bhej deta hai.

## Data model

| Store | Kya rakhte hain | Key / partition | Kyun yeh store |
|---|---|---|---|
| **Doc metadata** (SQL, e.g. sharded Postgres / Spanner jaisa) | `doc_id, title, owner_id, created_at, latest_revision, latest_snapshot_rev` | `doc_id` | Strong consistency chahiye, chhota data, transactions |
| **ACL table** (same SQL) | `doc_id, principal_id, role, granted_by` + `link_sharing_mode` | PK `(doc_id, principal_id)`, index `(principal_id)` for "shared with me" | Permission check har open pe, consistent hona chahiye |
| **Op log** (wide-column / KV, e.g. Bigtable / Cassandra) | `doc_id, revision, author_id, client_id, client_seq, ops_blob, ts` | Partition `doc_id`, clustering `revision` | Append-heavy, range scan "rev X ke baad ke ops" sasta ([hld-09](#/topic/hld-09) LSM) |
| **Snapshots** (object store, S3/GCS) | Poora doc content at revision N | `docs/{doc_id}/snap/{revision}` | Bade blobs, sasta, durable |
| **Presence** (in-memory, session server) | Cursors, online users | per doc, RAM mein | Ephemeral; persist karne ki zaroorat nahi |
| **Comments** (SQL / document DB) | `comment_id, doc_id, anchor (range), text, author` | `doc_id` | Normal CRUD |

Op log row ka shape:

```text
PK: (doc_id, revision)          revision = 1, 2, 3 ... (gap-free, assigned by the session server)
cols: author_id, client_id, client_seq, ops (binary), created_at
unique: (doc_id, client_id, client_seq)   -> dedupe retried batches
```

`revision` har doc ke liye ek **monotonic, gap-free counter** hai. Yahi woh "total order" hai jispe saare clients agree karte hain. Ise ek doc ka session server hi assign karta hai, isliye koi distributed counter nahi chahiye.

## High-level design

```mermaid
flowchart LR
    C["Browser editor (local copy)"] -->|WebSocket| GW["WS gateway tier"]
    C -->|"REST: open, share, history"| API["Doc API service"]
    GW --> R["Session router (doc to server map)"]
    R --> S["Doc session server (one owner per doc)"]
    S --> LOG[("Op log: Bigtable / Cassandra")]
    S --> SNAP[("Snapshots: object store")]
    API --> META[("Metadata + ACL: SQL")]
    API --> SNAP
    S --> META
```

**Write path (ek user type karta hai):**

1. User "Hello" type karta hai. Editor turant **local apply** karta hai (screen pe dikh gaya, 0 ms) aur op ko "pending" list mein rakhta hai.
2. Client op ko `baseRevision` ke saath WebSocket pe bhejta hai. Gateway check karta hai ki is doc ka owner kaunsa session server hai (router se) aur message wahan forward karta hai.
3. Session server ke paas doc ka **in-memory state + latest revision** hai. Agar client ka `baseRevision` latest se peeche hai (beech mein doosron ki edits aa gayi), toh server op ko un ops ke against **transform** karta hai (OT, neeche deep dive).
4. Server op ko next revision number deta hai, **op log mein durably append** karta hai (yahi commit point hai), phir author ko `ack` aur baaki sab ko `remoteOps` bhejta hai.
5. Har ~100–500 ops ya kuch seconds pe server background mein **snapshot** likhta hai aur metadata mein `latest_snapshot_rev` update karta hai.

**Read path (doc kholna):**

1. Client REST se doc maangta hai. API ACL check karta hai, phir latest snapshot (object store se, CDN/cache se bhi ho sakta hai) + us ke baad ke ops (op log range scan) return karta hai.
2. Client snapshot pe ops replay karke current state banata hai, phir WebSocket session kholta hai "main revision 1842 pe hoon" bolke.
3. Session server us revision ke baad ka koi naya op ho toh bhej deta hai; ab client live stream pe hai.

## Deep dives

### 1. Concurrency: OT vs CRDT

Asli problem ek chhote example se samjho. Doc mein `"abc"` hai. Alice (site 1) position 1 pe `X` daalti hai, **usi waqt** Bob (site 2) position 2 pe `YZ` daalta hai. Dono apne local copy pe turant apply karte hain:

- Alice ki screen: `aXbc`. Ab Bob ka op aata hai "pos 2 pe YZ" → `aXYZbc`.
- Bob ki screen: `abYZc`. Ab Alice ka op aata hai "pos 1 pe X" → `aXbYZc`.

Dono ki screen alag! Problem yeh hai ki Bob ka "pos 2" Bob ke purane view ke hisaab se tha; Alice ke X daalne ke baad woh jagah ek aage khisak chuki hai. Iske do famous solutions hain.

**Operational Transformation (OT)**: jab ek op aisa doc pe apply karna ho jise woh op "nahi jaanta tha", toh pehle op ko **transform** karo. Rule (sirf inserts ke liye): agar remote insert meri insert ke *baad* ki position pe hai, toh uski position meri inserted length jitni aage khiskao. Same position pe tie ho toh ek fixed rule (jaise chhota siteId pehle). Ab Alice ke yahan Bob ka op `pos 2 → pos 3` ban jaata hai → `aXbYZc`. Bob ke yahan Alice ka op `pos 1` hi rehta hai (woh pehle hai) → `aXbYZc`. Converge ho gaye.

```java run
record Insert(int pos, String text, int siteId) {}

class Main {
    // Transform op `a` so it can run after `b`, when both were made on the same base version.
    // Tie on the same position: the lower siteId goes first (a fixed, global rule).
    static Insert transform(Insert a, Insert b) {
        boolean aFirst = a.pos() < b.pos() || (a.pos() == b.pos() && a.siteId() < b.siteId());
        if (aFirst) return a;
        return new Insert(a.pos() + b.text().length(), a.text(), a.siteId());
    }

    static String apply(String doc, Insert op) {
        return doc.substring(0, op.pos()) + op.text() + doc.substring(op.pos());
    }

    static void run(String label, String base, Insert a, Insert b) {
        // Without OT: each site applies the remote op exactly as received.
        String naiveA = apply(apply(base, a), b);
        String naiveB = apply(apply(base, b), a);
        // With OT: the remote op is transformed against the local one first.
        String siteA = apply(apply(base, a), transform(b, a));
        String siteB = apply(apply(base, b), transform(a, b));
        System.out.println(label);
        System.out.println("  without OT: siteA=" + naiveA + " siteB=" + naiveB
                + (naiveA.equals(naiveB) ? " (same)" : " (diverged)"));
        System.out.println("  with OT:    siteA=" + siteA + " siteB=" + siteB
                + (siteA.equals(siteB) ? " (converged)" : " (diverged)"));
    }

    public static void main(String[] args) {
        String base = "abc";
        run("Case 1: different positions", base,
                new Insert(1, "X", 1), new Insert(2, "YZ", 2));
        run("Case 2: same position, tie broken by siteId", base,
                new Insert(1, "X", 1), new Insert(1, "Q", 2));
    }
}
```

```output
Case 1: different positions
  without OT: siteA=aXYZbc siteB=aXbYZc (diverged)
  with OT:    siteA=aXbYZc siteB=aXbYZc (converged)
Case 2: same position, tie broken by siteId
  without OT: siteA=aQXbc siteB=aXQbc (diverged)
  with OT:    siteA=aXQbc siteB=aXQbc (converged)
```

Real OT mein insert ke saath delete, retain aur formatting ops bhi hote hain, aur har pair (insert-insert, insert-delete, delete-delete...) ka transform function likhna padta hai. Peer-to-peer OT (jahan koi central server nahi) mein yeh functions bahut tricky properties satisfy karne chahiye, aur academic literature mein kai published algorithms baad mein galat nikle. Isliye practical systems (Google Docs ki lineage, Jupiter-style) ek **central server** rakhte hain: server ek total order decide karta hai, aur har client sirf server ke stream ke against transform karta hai. Tab sirf ek simpler property chahiye aur cheez manageable ho jaati hai.

**CRDT (Conflict-free Replicated Data Type)**: positions ko integer index ki jagah **unique, stable IDs** do. Har character ka ek ID hota hai (jaise `(siteId, counter)`) aur insert bolta hai "ID `a1` ke baad yeh character daalo". Kyunki ID kabhi nahi khiskti, kisi transform ki zaroorat nahi; ops kisi bhi order mein aayein, merge ka result same aata hai (commutative). Deletes "tombstone" ban jaate hain (character hidden, ID zinda). Yjs aur Automerge popular CRDT libraries hain.

| | OT | CRDT |
|---|---|---|
| Position kaise represent | Integer index | Har element ka unique ID |
| Concurrent ops | Server order + transform | Merge function, order matter nahi |
| Central server | Practically zaroori | Optional (P2P, local-first possible) |
| Metadata overhead | Kam (sirf ops) | Zyada (per-char IDs, tombstones; modern libs compress karti hain) |
| Offline / long divergence | Lamba offline = bahut saare transforms | Natural fit, merge kabhi bhi |
| Maturity | Google Docs jaise products decades se | Yjs/Automerge production mein, editors mein badhta use |

**Humara choice**: server-centric **OT** (ya equivalently ek server-ordered CRDT). Reasons: hamare paas waise bhi per-doc session server hai (permissions, durability, ordering ke liye), ops chhote rehte hain, aur Google Docs jaisa product isi model pe chalta hai. Interview mein bolo: "CRDT bhi valid hai, khaas kar agar offline-first ya P2P chahiye; main server-ordered model le raha hoon kyunki ordering aur auth ek jagah ho jaata hai."

::: interview
"OT aur CRDT mein difference?" ka 30-second answer: OT integer positions use karta hai aur concurrent ops ko ek doosre ke against transform karta hai, practically central server ke saath. CRDT har element ko stable unique ID deta hai, isliye ops commute karte hain aur kisi bhi order mein merge same result deta hai, par metadata (IDs, tombstones) ka overhead hai. Dono convergence dete hain.
:::

### 2. Per-document session server aur routing

OT ka simple version tab chalta hai jab **ek doc ke saare ops ek hi jagah serialize** hon. Toh rule: *har open document ka ek hi owner session server hota hai*. Woh doc ka in-memory state, latest revision, pending transforms aur connected clients ki list rakhta hai.

Routing kaise:

- **Consistent hashing** ([hld-12](#/topic/hld-12)) on `doc_id` → session server. Gateway hash karke seedha sahi server pe bhejta hai. Server add/remove pe sirf thode docs move hote hain.
- Ya ek **lease-based directory**: coordination service (etcd / ZooKeeper, [hld-15](#/topic/hld-15)) mein `doc_id → server` ka lease. Doc pehli baar khula toh koi server lease leta hai; lease expire hone pe doosra le sakta hai.

Hum consistent hashing + lease dono lete hain: hash batata hai "kaun hona chahiye", lease guarantee karta hai ki **ek waqt pe ek hi** owner ho (warna do servers ek doc ko alag alag revisions de denge: split brain).

```mermaid
sequenceDiagram
    participant A as Alice client
    participant G as WS gateway
    participant S as Session server (doc owner)
    participant L as Op log
    participant B as Bob client
    A->>G: ops (base rev 1842, clientSeq 57)
    G->>S: forward (route by doc_id)
    S->>S: transform vs ops 1843.. if base is old
    S->>L: append rev 1843 (conditional on rev not taken)
    L-->>S: ok
    S-->>A: ack rev 1843
    S-->>B: remoteOps rev 1843
```

Failure handling:

- Session server crash → lease expire (few seconds) → naya server lease leta hai, latest snapshot + op log tail padh ke state rebuild karta hai, clients reconnect karte hain aur apne unacked ops dobara bhejte hain (dedupe `clientId + clientSeq` se).
- **Fencing**: op log append ko conditional banao ("revision 1843 tabhi likho jab woh khaali ho"), ya lease ke saath ek **fencing token** (epoch) likho. Purana zombie server jo samajhta hai woh abhi bhi owner hai, uske writes reject ho jaayenge.
- Hot doc (company-wide all-hands doc, 500 viewers): editors ka count cap karo; viewers ko read-only fan-out tier se updates do (session server ek pub/sub topic pe publish kare, fan-out nodes viewers ko bhejein).

### 3. Operation log + snapshots

Document ka source of truth **op log** hai: revision 1 se N tak ke saare ops. Current content = snapshot + baad ke ops ka replay. Yeh event sourcing ka hi roop hai ([hld-19](#/topic/hld-19)).

- **Commit point**: op tab "committed" hai jab op log mein durable ho gaya. Ack usi ke baad jaata hai. Server crash hua toh committed ops log mein hain; uncommitted ops client ke pending list mein hain, woh dobara bhejega.
- **Snapshots**: har ~N ops ya kuch seconds idle hone pe poora doc serialize karke object store mein. Doc open = ek snapshot + max kuch sau ops, toh load fast.
- **Compaction aur version history**: 1 saal purane doc ke 10 lakh keystroke-level ops rakhna bekaar hai. Purane ops ko compress karke "checkpoint versions" bana do (jaise har editing session ya har ghante ka ek version), aur detailed ops delete. Version history UI waise bhi "Alice ne 3:40 pm pe edit kiya" granularity dikhata hai.
- **Restore**: purane version pe "restore" history ko mitata nahi; woh ek **naya op** hai jo content ko us version jaisa bana deta hai. Isse sab clients ke liye normal op flow hi chalta hai.

Batching: client keystroke-by-keystroke nahi bhejta; ~50–100 ms ke ops ek batch mein, aur **ek time pe sirf ek batch in-flight** (ack aane tak naye ops buffer). Yeh Jupiter-style protocol ka simple trick hai jo client-side transform ko bhi simple rakhta hai: client ke paas max do cheezein hoti hain, "in-flight batch" aur "buffer".

### 4. Cursors aur presence

Cursors aur "kaun online hai" **ephemeral** data hai: lose ho jaaye toh koi nuksaan nahi, agla update 100 ms mein aa jaayega.

- Presence session server ki memory mein; op log mein kabhi nahi.
- Cursor position bhi ek position hai, toh remote ops aane pe **cursor ko bhi transform** karna padta hai (Bob ne Alice ke cursor se pehle 5 letters daale, toh Alice ka cursor 5 aage khiske). Same transform function use hota hai.
- **Throttle**: cursor moves ~10 updates/s tak cap, aur latest-wins (purane cursor updates queue mein ho toh drop). Presence messages ko lower priority do; network choke ho toh edits pehle.
- Heartbeat: client har ~15–30 s ping; miss hone pe avatar hata do.

### 5. Offline edits aur reconnect

Client ka local state: last known server `revision`, aur **pending ops** jo server ne ack nahi kiye. Offline jaane pe user type karta rehta hai, sab pending mein jaata hai (IndexedDB mein persist, taaki tab band hone pe bhi bache).

Reconnect pe:

1. Client bolta hai "mera base revision 1842 hai, mere paas 300 pending ops hain".
2. Server 1843 se current (maan lo 1990) tak ke ops bhejta hai. Client apne pending ops ko in sab ke against transform karta hai (aur remote ops ko apne pending ke against), local view update karta hai.
3. Client transformed pending ops ek ek batch mein bhejta hai; server unhe normal flow se accept karta hai.

Bahut lamba offline (ghanton, hazaaron ops dono taraf) OT ke liye costly hai aur intent bhi gadbad ho sakta hai (dono ne same paragraph rewrite kiya). Practical rules: offline window limit karo, ya reconnect pe bahut bada divergence ho toh user ko dikhao "aapke offline changes merge kiye gaye", aur version history se purana dekhne do. Yahi jagah hai jahan CRDT natural fit hai, aur isliye offline-first apps (local-first tools) CRDT prefer karte hain.

### 6. Permissions aur sharing

- Roles: owner > editor > commenter > viewer. Link sharing: "restricted", "anyone in org with link", "anyone with link" + role.
- **Check kahan**: doc open (REST) pe full ACL check, aur WebSocket session banate waqt bhi. Session server har op pe DB nahi maarta; session start pe role cache karta hai.
- **Revocation**: owner ne Bob ka access hataya → ACL update → ek event (pub/sub) session server ko → server Bob ke session ko viewer mein downgrade ya disconnect kare. Isse revoke ka asar seconds mein, next reconnect ka wait nahi.
- Viewer ke ops server pe reject (client UI pe bharosa nahi). Commenter sirf comment ops bhej sakta hai.
- "Shared with me" list ke liye ACL pe `(principal_id)` index, ya ek alag denormalized table per user.

## Trade-offs and alternatives

| Decision | Option A | Option B | Hum kya chunte hain aur kyun |
|---|---|---|---|
| Concurrency algorithm | OT (server ordered) | CRDT (Yjs/Automerge style) | OT: central server waise bhi hai, ops chhote, proven. Offline-first ho toh CRDT |
| Ordering | Ek owner per doc (session server) | Har server kisi bhi op ko le, DB mein order | Owner per doc: in-memory transform, gap-free revisions, simple |
| Ownership mapping | Consistent hashing | Lease directory (etcd) | Dono: hash for placement, lease + fencing for single-writer safety |
| Transport | WebSocket | Long polling / SSE | WebSocket: bidirectional, low latency; fallback long polling ([hld-03](#/topic/hld-03)) |
| Storage of doc | Op log + snapshots | Sirf latest blob overwrite | Op log: durability, history, replay; snapshots fast load ke liye |
| Op log store | Wide-column (Bigtable/Cassandra) | SQL table | Wide-column: append-heavy, partition per doc, horizontal scale |
| Presence | Session server memory | Redis | Memory: per doc local hai, persist nahi chahiye; cross-region ke liye Redis pub/sub |
| Ack timing | Log mein durable hone ke baad | Memory apply ke baad | Durable ke baad: acknowledged edit kabhi lose nahi |

## Failures, bottlenecks and scaling

- **10x users**: gateways stateless hain, add karo. Session servers consistent hashing se badhte hain; har server lakhon chhote docs handle karta hai kyunki per-doc load chhota hai.
- **Hot doc**: ek doc pe 1,000 log (live event notes). Session server ka CPU nahi, **fan-out** bottleneck hai. Editors cap karo, viewers ko fan-out tier + batched updates (har 200–500 ms ek batch) do.
- **Session server crash**: lease expire → reassignment → snapshot + log tail se rebuild (~seconds). Clients ka pending buffer kuch lose nahi hone deta.
- **Op log store slow**: ack latency badhegi. Per-doc append chhota hai, toh write batching (group commit) aur partition-per-doc kaafi hai. Alert: p99 append latency.
- **Split brain**: do servers ek doc ke owner samjhein. Fencing token / conditional append hi bachav hai.
- **Bad op / client bug**: ek malformed op doc ko corrupt kar de. Server pe op validate karo (position range mein ho), aur snapshot + log ki wajah se purane revision pe rollback possible hai.
- **Multi-region**: ek doc ka owner ek region mein. Door ke user ka latency zyada (150–250 ms) hoga, par local apply ki wajah se typing pe asar nahi. Owner ko us region mein rakho jahan zyada editors hain.

Monitoring jo matter karta hai: op ack latency (p50/p99), remote op delivery latency, transform failures / resyncs, session reassignment count, WebSocket connection count per gateway, snapshot lag (ops since last snapshot), aur divergence detector (clients periodically doc ka checksum bhejein; mismatch = bug alert).

## How to run this in a 45-minute interview

| Minutes | Kya karna hai |
|---|---|
| 0–5 | Scope: rich text, collaborators per doc, offline, history, scale |
| 5–8 | Estimates: concurrent connections, ops/s, per-doc rate chhota hai yeh point |
| 8–13 | APIs: REST for docs/sharing, WebSocket messages (ops, ack, remoteOps, cursor) |
| 13–18 | Data model: metadata + ACL (SQL), op log (wide-column), snapshots (object store) |
| 18–25 | HLD diagram, write path (local apply → server order → log → broadcast), read path (snapshot + ops) |
| 25–40 | Deep dives: OT vs CRDT with example, session ownership + fencing, offline reconnect |
| 40–45 | Failures, hot doc, monitoring, wrap-up |

**L4 (SDE-2) answer must cover**: concurrent edit ka problem aur OT ya CRDT ka basic idea with an example, WebSocket + per-doc server, op log + snapshot, optimistic local apply, basic permissions.

**L5 extras**: single-writer per doc with leases aur fencing, one-batch-in-flight client protocol, cursor transform, compaction aur history granularity, offline divergence limits, hot-doc fan-out tier, convergence checksum monitoring.

Common follow-ups:

- **"Server crash ho gaya beech mein toh?"** Committed ops log mein hain; uncommitted ops client pending mein. Naya owner log tail se rebuild karta hai, clients resend karte hain, `clientId + clientSeq` se dedupe.
- **"Undo kaise?"** Undo apne hi last op ka **inverse op** hai, jo current state ke against transform karke naya op ki tarah bheja jaata hai. Doosre ka edit undo nahi hota.
- **"Rich text formatting?"** Formatting bhi ops hain (range pe "bold on"), aur unke bhi transform rules hain; ya text ko attributes ke saath runs ke roop mein model karo.
- **"P2P bina server ke?"** CRDT lo; har peer ops exchange kare, merge commutative hai.

## Quick recap

- Core problem: concurrent edits integer positions ko shift kar dete hain; bina handling ke clients diverge karte hain.
- **OT**: ops ko ek doosre ke against transform karo, central server total order deta hai. **CRDT**: stable unique IDs, ops commute, merge order-independent.
- Har open doc ka **ek owner session server** (consistent hashing + lease + fencing); woh gap-free revision numbers deta hai.
- Typing **optimistic**: local apply turant, server ack baad mein; ek batch in-flight.
- Source of truth = **op log**, fast load = **snapshots**; compaction se history coarse ho jaati hai.
- Cursors/presence ephemeral, memory mein, throttled, aur remote ops ke saath transform hote hain.
- Offline: pending ops IndexedDB mein, reconnect pe transform aur resend; lamba offline CRDT ka strong point.
- Permissions: open aur session start pe check, revoke pe live session downgrade, server pe har op validate.

::: card
@q Collaborative editor mein do users same doc ko ek saath edit karein toh core problem kya hai?
@a Dono apne local copy pe turant apply karte hain, aur ek ka op doosre ke op ke baad positions shift kar deta hai. Remote op ko as-is apply kiya toh dono ki screen alag ho jaati hai (divergence). Humein aisa mechanism chahiye jisse kisi bhi order mein ops aayein, sab same state pe converge karein: OT ya CRDT.
:::

::: card
@q Operational Transformation (OT) kya hai, ek line ke example ke saath?
@a Remote op ko apply karne se pehle un concurrent ops ke against transform karo jo is site pe pehle lag chuke hain. "abc" pe Alice ne pos 1 pe X daala, Bob ne pos 2 pe YZ. Alice ke yahan Bob ka op pos 3 ban jaata hai (X ki wajah se ek aage), toh dono "aXbYZc" pe pahunchte hain.
:::

::: card
@q CRDT kaise convergence deta hai?
@a Har character ko ek stable unique ID milta hai (siteId, counter), aur insert bolta hai "is ID ke baad daalo". IDs kabhi shift nahi hoti, isliye ops commute karte hain aur kisi bhi order mein merge same result deta hai. Delete tombstone ban jaata hai. Cost: per-element metadata aur tombstones.
:::

::: card
@q OT vs CRDT: kab kya chunoge?
@a Central server waala online editor (Google Docs style): OT, kyunki server ordering waise bhi deta hai aur ops chhote hain. Offline-first, local-first ya P2P: CRDT, kyunki merge kabhi bhi, kisi bhi order mein ho sakta hai. Dono convergence dete hain; trade-off complexity aur metadata ka hai.
:::

::: card
@q Har document ka ek hi session server kyun?
@a OT ke liye ek doc ke saare ops ka ek total order chahiye. Ek owner server ops ko memory mein serialize karta hai, gap-free revision deta hai, aur sirf apne stream ke against transform karta hai. Load problem nahi kyunki per-doc op rate chhota hai; lakhon docs servers mein consistent hashing se bat jaate hain.
:::

::: card
@q Session server ownership mein split brain kaise rokte ho?
@a Lease (etcd/ZooKeeper) se ek waqt pe ek owner, aur har lease ke saath ek fencing token / epoch. Op log append conditional hota hai (revision khaali ho, ya epoch latest ho), toh purana zombie server likhne ki koshish kare toh reject ho jaata hai.
:::

::: card
@q Op log aur snapshot dono kyun rakhte ho?
@a Op log source of truth hai: durability, version history, crash ke baad replay. Par sirf log se doc kholna = lakhon ops replay, slow. Snapshot har N ops pe poora state rakhta hai, toh open = latest snapshot + thode ops. Purane ops compaction se coarse versions mein merge ho jaate hain.
:::

::: card
@q Edit ka ack kab bhejte ho, aur kyun?
@a Op ko revision mila aur op log mein durably append ho gaya, uske baad. Memory apply ke baad ack bheja aur server crash hua toh user samjhega save ho gaya par edit gayab. Durable-then-ack ka matlab acknowledged edit kabhi lose nahi hota.
:::

::: card
@q Client side pe "one batch in flight" protocol kya hai?
@a Client ops ko ~50–100 ms ke batch mein bhejta hai aur jab tak us batch ka ack nahi aata, naye ops ek buffer mein jama karta hai. Isse client ke paas sirf do cheezein hoti hain (in-flight + buffer), transform logic simple rehta hai, aur keystroke-per-message ka network load bhi nahi.
:::

::: card
@q Cursors aur presence ko kaise handle karte ho?
@a Ephemeral data hai: session server memory mein, op log mein nahi. ~10 updates/s tak throttle, latest-wins. Remote ops aane pe cursor positions bhi transform hoti hain. Heartbeat miss hone pe user ko presence se hatao. Network choke ho toh edits ko priority, cursors drop.
:::

::: card
@q User 30 minute offline edit karke wapas aaya. Kya hota hai?
@a Uske pending ops IndexedDB mein the. Reconnect pe woh apna base revision bhejta hai; server tab se ke saare ops deta hai; client pending ops ko unke against transform karke batches mein bhejta hai, server normal flow se accept karta hai. Duplicates clientId + clientSeq se dedupe. Bahut lamba offline ho toh merge intent ke hisaab se ajeeb ho sakta hai, isliye limits ya CRDT.
:::

::: card
@q Owner ne kisi ka access revoke kiya, woh abhi doc mein live hai. Kya karoge?
@a ACL update ke saath ek event publish karo jo session server tak jaata hai; server us user ka session turant downgrade (viewer) ya disconnect karta hai. Session start pe cached role pe hamesha bharosa nahi kar sakte. Aur server har op pe role validate karta hai, client UI pe nahi.
:::

::: quiz
@q Doc "abc" hai. Site 1 pos 1 pe "X" daalta hai, site 2 concurrently pos 2 pe "YZ". Site 1 pe Bob (site 2) ka op OT ke baad kya banega?
@options
- Insert "YZ" at 2
- Insert "YZ" at 3
- Insert "YZ" at 1
- Op discard ho jaayega
@answer 2
@explain Site 1 pe X pehle se pos 1 pe lag chuka hai, jo Bob ke pos 2 se pehle hai. Isliye Bob ka op 1 (X ki length) aage khisakta hai: pos 3. Result "aXbYZc", jo site 2 ke result se match karta hai.
:::

::: quiz
@q CRDT based text editing mein concurrent ops ko transform karne ki zaroorat kyun nahi padti?
@options
- Kyunki CRDT sirf ek user ko edit karne deta hai
- Kyunki har element ka stable unique ID hota hai aur ops commute karte hain
- Kyunki server har op ko lock karta hai
- Kyunki CRDT last-writer-wins se poora doc overwrite karta hai
@answer 2
@explain Insert "ID a1 ke baad" bolta hai, integer position nahi. IDs kabhi shift nahi hoti, isliye kisi bhi order mein apply karo, result same. Iska cost per-element metadata aur tombstones hai.
:::

::: quiz
@q Per-document single session server design mein do servers ek hi doc ke owner na banein, iske liye sabse sahi mechanism?
@options
- Client-side retry
- Lease + fencing token ke saath conditional append to op log
- Bada cache TTL
- Round-robin load balancing
@answer 2
@explain Lease ek waqt pe ek owner deta hai, aur fencing token / conditional append ensure karta hai ki purana zombie owner (jiska lease expire ho chuka) log mein likh hi na paaye.
:::

::: quiz
@q Edit ka ack client ko kab jaana chahiye taaki acknowledged edit kabhi lose na ho?
@options
- Gateway ko message milte hi
- Session server ki memory mein apply hone ke baad
- Op log mein durably append hone ke baad
- Agle snapshot ke baad
@answer 3
@explain Commit point op log ka durable append hai. Usse pehle ack bheja aur server crash hua toh edit gayab. Snapshot ka wait karna latency bahut badha dega.
:::

::: quiz
@q Cursor positions aur presence ke liye sabse sahi storage approach?
@options
- Op log mein har cursor move persist karo
- SQL table mein har 100 ms update
- Session server memory, throttled, latest-wins, persist nahi
- Object store mein snapshot ke saath
@answer 3
@explain Presence ephemeral hai; lose ho toh agla update turant aa jaata hai. Persist karna sirf load aur cost badhata hai.
:::

::: quiz
@q Ek doc ko 1,000 log ek saath dekh rahe hain (live event notes). Sabse pehla bottleneck kya hoga aur fix?
@options
- Op log storage; DB shard karo
- Transform CPU; OT hata do
- Fan-out to viewers; editors cap karo aur viewers ko separate fan-out tier se batched updates do
- DNS; TTL badhao
@answer 3
@explain Per-doc op rate abhi bhi chhota hai, par har op 1,000 connections tak bhejna session server pe bhaari hai. Read-only viewers ko pub/sub + fan-out nodes se batched updates dena standard fix hai.
:::

::: quiz
@q Version history mein "restore to revision 1500" ko kaise implement karna chahiye?
@options
- Op log ko 1500 ke baad truncate kar do
- Ek naya op likho jo content ko revision 1500 jaisa bana de
- Snapshot 1500 ko latest bana do aur clients ko force reload
- Restore support mat karo
@answer 2
@explain Restore bhi ek normal op hai. History mitti nahi, connected clients ke liye wahi op flow chalta hai, aur restore khud bhi undo ho sakta hai.
:::
