# Design: File Storage & Sync (Dropbox / Google Drive)

Laptop pe ek folder mein file daalo, aur 5 second baad woh phone pe, office ke desktop pe aur colleague ke laptop pe (jisse folder share kiya tha) bhi aa jaati hai. 2 GB ki video mein sirf ek chhota edit kiya, toh poori 2 GB dobara upload nahi hoti, sirf badla hua hissa. Do jagah se ek hi file offline edit hui, toh koi data lose nahi hota; ek "conflicted copy" ban jaati hai. Yeh sab Dropbox / Google Drive / OneDrive jaise **file storage and sync** systems karte hain.

Is problem ki khoobsurti yeh hai ki do bilkul alag tarah ka data hai: **bytes** (petabytes, immutable chunks, object store mein) aur **metadata** (kaunsi file, kis folder mein, kaunsa version, kin chunks se bani: chhota par strongly consistent). Dono ko alag karna hi design ki pehli jeet hai. Is chapter mein chunking aur content-addressed dedup, metadata service vs block storage, pre-signed URL uploads, sync protocol aur change notifications, conflicts, versioning aur sharing dekhenge.

## Problem and scope

Users apni files cloud pe store karte hain aur unke saare devices (desktop client, mobile, web) automatically sync rehte hain. Files folders mein hain, share ho sakti hain, aur purane versions restore ho sakte hain.

Clarifying questions:

- **Desktop sync client hai ya sirf web upload?** Assume: desktop + mobile sync clients (background sync), plus web.
- **Max file size?** Assume: 50 GB tak (resumable uploads zaroori).
- **Collaborative real-time editing (Google Docs jaisa)?** Nahi; woh [hld-d11](#/topic/hld-d11). Yahan whole-file sync hai.
- **Sharing?** Haan: folder aur file sharing, viewer/editor roles, links.
- **Versioning?** Haan, ~30 din ki history (plan pe depend).
- **Scale?** Assume: 500M registered users, 100M DAU.
- **Offline?** Desktop pe offline edits; reconnect pe sync.

## Requirements

### Functional

- Upload, download, delete, rename, move files aur folders.
- **Automatic sync** across devices: ek device pe change, baaki pe seconds mein.
- Bade files ke liye **resumable, delta uploads** (sirf badle hisse).
- Conflicts pe **koi data loss nahi** (conflicted copy).
- **Version history** aur restore; deleted files recover (trash).
- **Sharing**: folders/files with roles; shared folder sabke devices pe sync.

### Non-functional

| Property | Target |
|---|---|
| Durability | 99.999999999% (eleven 9s) for file bytes; ek bhi committed file lose nahi |
| Availability | 99.9%+ for sync; read/download 99.99% |
| Consistency | Metadata strongly consistent per namespace (folder tree); sync eventually (seconds) |
| Sync latency | Change doosre online device pe p95 < 5–10 s (small files) |
| Bandwidth efficiency | Sirf changed chunks upload/download; dedup |
| Scale | 100M DAU, exabyte-scale storage |

### Out of scope

- Real-time co-editing of documents, file preview/thumbnail generation (ek async pipeline, mention only), full-text search inside files, antivirus scanning details.

## Back-of-the-envelope estimates

| Quantity | Math | Result |
|---|---|---|
| Registered / DAU | given | 500M / 100M |
| Avg storage used per user | ~2 GB | 500M × 2 GB = **~1 EB logical** |
| After dedup + compression | maan lo ~30% bachat | ~700 PB physical (+ replication / erasure coding overhead) |
| File changes/day | 100M DAU × ~2 | 200M/day → **~2K commits/s avg, ~6K peak** |
| Upload bytes/day | 200M × ~1 MB changed (delta) | ~200 TB/day → ~2 GB/s ≈ **~16 Gbps** ingest |
| Storage growth | 200 TB/day | ~70 PB/year (dedup se kam) |
| Files total | 500M × ~200 files | ~100B file rows |
| Metadata size | 100B × ~500 B | **~50 TB** (sharded) |
| Online devices | ~50M connected at peak | 50M long-poll / WebSocket connections |
| Sync checks | har change ~3 devices ko notify | ~6K × 3 = ~20K notifications/s peak |

Isse kya decide hua:

- **Bytes**: exabyte scale, immutable → object store (S3/GCS ya apna block store, jaisa Dropbox ne "Magic Pocket" banaya). DB mein bytes kabhi nahi.
- **Metadata**: ~50 TB, ~6K writes/s, strong consistency chahiye → **sharded relational DB** (MySQL/Postgres), shard by namespace.
- **50M connections**: notification tier alag, stateless-ish gateways, ~500–1,000 servers ([hld-03](#/topic/hld-03)).
- Bandwidth sabse bada cost hai: isliye **chunking + dedup + delta sync** sirf optimization nahi, core requirement hai.

## API design

Upload do phases mein hota hai: pehle batao kaunse chunks hain (server bolta hai kaunse missing), phir missing chunks seedha object store pe, phir **commit**.

```http
POST /v1/uploads/prepare
Authorization: Bearer <token>
{ "namespaceId": "ns_42", "path": "/Reports/q4.pdf", "size": 12582912,
  "blocks": ["sha256:a1f3...", "sha256:9be0...", "sha256:77c2..."] }

200 OK
{ "uploadId": "up_7", "missing": ["sha256:9be0..."],
  "urls": { "sha256:9be0...": "https://blocks.s3.example/9be0...?X-Amz-Signature=..." } }
```

```http
PUT https://blocks.s3.example/9be0...?X-Amz-Signature=...     # client -> object store directly
<4 MB chunk bytes>
```

```http
POST /v1/files/commit
Idempotency-Key: up_7
{ "namespaceId": "ns_42", "path": "/Reports/q4.pdf", "blocks": [...3 hashes...],
  "size": 12582912, "baseRevision": 17, "deviceId": "dev_mac_1" }

200 OK        { "fileId": "f_881", "revision": 18, "journalId": 90412 }
409 Conflict  { "error": "revision_conflict", "currentRevision": 18 }
```

Sync / changes:

```http
GET /v1/changes?namespaceId=ns_42&cursor=90400&limit=500
200 OK
{ "entries": [ { "journalId": 90412, "path": "/Reports/q4.pdf", "revision": 18,
                 "blocks": [...], "deleted": false } ],
  "cursor": 90412, "hasMore": false }

GET /v1/changes/wait?cursors=ns_42:90412,ns_77:5511&timeout=60      # long poll
200 OK   { "changed": ["ns_42"] }          # or { "changed": [] } after timeout
```

Others: `GET /v1/files/{fileId}/revisions`, `POST /v1/files/{fileId}/restore {revision}`, `POST /v1/shares {namespaceId|fileId, principal, role}`, `POST /v1/links {fileId, role, expiresAt}`.

## Data model

**Metadata DB** (sharded MySQL/Postgres, shard key `namespace_id`). **Namespace** = ek user ka root folder, ya ek shared folder. Ek namespace ki saari metadata ek shard pe, toh folder-level operations (move, list, journal) ek hi shard ke andar transactions hain.

| Table | Columns | Keys |
|---|---|---|
| `namespaces` | `namespace_id, owner_id, type (root/shared), created_at` | PK |
| `file_journal` | `namespace_id, journal_id, path, file_id, revision, block_list, size, deleted, device_id, user_id, created_at` | PK `(namespace_id, journal_id)`; append-only; `journal_id` monotonic per namespace |
| `files_latest` | `namespace_id, path, file_id, revision, block_list, size, deleted, updated_at` | PK `(namespace_id, path)`; index `file_id` |
| `acl` | `namespace_id, principal_id, role` | PK `(namespace_id, principal_id)`; index `principal_id` |
| `mounts` | `user_id, namespace_id, mount_path` | Shared folder user ke tree mein kahan dikhe |
| `devices` | `device_id, user_id, last_seen, cursors (per namespace)` | PK |

**Block index** (separate KV / sharded DB, key = hash):

| Key | Value |
|---|---|
| `sha256 hash` | `size, storage_location, refcount (ya last_referenced_at), created_at` |

**Block store**: object store, key = content hash (content-addressed). Chunks immutable; same hash = same bytes.

`file_journal` system ka dil hai: ek namespace mein har change ek naya row with increasing `journal_id`. Device ka **cursor** = "main is namespace ke journal_id X tak dekh chuka hoon". Sync = "X ke baad ke rows do". `files_latest` journal ka materialized current view hai (fast listing ke liye), dono ek transaction mein update hote hain.

## High-level design

```mermaid
flowchart LR
    D["Desktop / mobile client (watcher + chunker)"] -->|"prepare, commit, changes"| API["Metadata service"]
    D -->|"PUT / GET chunks via pre-signed URLs"| BS[("Block store: S3")]
    D -->|"long poll / WebSocket"| NS["Notification service"]
    API --> MDB[("Metadata DB: sharded by namespace")]
    API --> BI[("Block index KV")]
    API -->|"namespace changed"| BUS["Kafka / pub-sub"]
    BUS --> NS
    BUS --> X["Async: thumbnails, search, GC"]
```

**Upload / write path (laptop pe file save hui):**

1. Client ka file watcher change dekhta hai, file ko **chunks** mein todta hai (~4 MB), har chunk ka SHA-256.
2. `prepare` call: metadata service block index mein dekhta hai kaunse hashes pehle se hain; sirf missing chunks ke liye **pre-signed PUT URLs** deta hai.
3. Client missing chunks **seedha S3 pe** upload karta hai (parallel, resumable; app servers bytes nahi dekhte).
4. `commit` call with `baseRevision`. Metadata service verify karta hai saare chunks block store mein hain, phir ek DB transaction mein: `file_journal` row (naya `journal_id`), `files_latest` update (revision check ke saath), block refs. Commit = file ka naya version visible.
5. Service `namespace ns_42 changed` event publish karta hai.

**Sync / read path (phone ko pata chalna):**

1. Phone ka ek long poll `changes/wait` notification service pe khula hai. Event aate hi woh return karta hai: `changed: [ns_42]`.
2. Phone `GET /changes?cursor=...` se naye journal entries leta hai.
3. Har changed file ke block list mein se jo chunks phone ke paas nahi hain, unke pre-signed GET URLs leke download (CDN ke peeche bhi ho sakte hain), file reassemble, cursor aage.

## Deep dives

### 1. Chunking aur content-addressed dedup

File ko chhote **chunks** (blocks) mein todo aur har chunk ko uske **content ke hash** se pehchano. Teen bade fayde:

- **Delta sync**: 2 GB video mein beech ka 4 MB badla → sirf ek naya chunk upload. Baaki chunks ke hash same, server ke paas pehle se.
- **Dedup**: do users ne same PDF upload kiya, ya ek user ne file copy kar di → same chunks, ek hi baar store. Storage aur bandwidth dono bache.
- **Resumable upload**: 50 GB upload beech mein toota → jo chunks pahunch gaye woh pahunch gaye; resume pe sirf baaki.

Demo: chunk size 8 bytes (real mein ~4 MB). Pehle v1 upload, phir middle chunk edit (v2), phir kisi aur user ki same copy, phir shuru mein ek byte insert (v3).

```java run
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

class Main {
    static final int CHUNK_SIZE = 8; // bytes here; real systems use ~4 MB

    // content-addressed block store: hash -> bytes
    static final Map<String, byte[]> blockStore = new LinkedHashMap<>();

    static String sha256(byte[] data) {
        try {
            byte[] d = MessageDigest.getInstance("SHA-256").digest(data);
            return HexFormat.of().formatHex(d).substring(0, 10); // short prefix just for printing
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }

    // Splits the file, returns its "manifest" (ordered list of chunk hashes),
    // and uploads only the chunks the store does not have yet.
    static List<String> upload(String name, String content) {
        byte[] bytes = content.getBytes(StandardCharsets.UTF_8);
        List<String> manifest = new ArrayList<>();
        int uploaded = 0;
        for (int off = 0; off < bytes.length; off += CHUNK_SIZE) {
            byte[] chunk = java.util.Arrays.copyOfRange(bytes, off, Math.min(off + CHUNK_SIZE, bytes.length));
            String h = sha256(chunk);
            manifest.add(h);
            if (!blockStore.containsKey(h)) {
                blockStore.put(h, chunk);
                uploaded++;
            }
        }
        System.out.printf("%-12s chunks=%d uploaded=%d manifest=%s%n", name, manifest.size(), uploaded, manifest);
        return manifest;
    }

    public static void main(String[] args) {
        upload("report-v1", "AAAAAAAABBBBBBBBCCCCCCCC");
        upload("report-v2", "AAAAAAAAXXXXXXXXCCCCCCCC"); // middle chunk edited
        upload("copy-of-v1", "AAAAAAAABBBBBBBBCCCCCCCC"); // same bytes, another user
        upload("report-v3", "ZAAAAAAAABBBBBBBBCCCCCCCC"); // one byte inserted at the start
        System.out.println("unique blocks stored: " + blockStore.size());
    }
}
```

```output
report-v1    chunks=3 uploaded=3 manifest=[c34ab6abb7, 2f858775d7, acea9bbeb3]
report-v2    chunks=3 uploaded=1 manifest=[c34ab6abb7, aa20840b0e, acea9bbeb3]
copy-of-v1   chunks=3 uploaded=0 manifest=[c34ab6abb7, 2f858775d7, acea9bbeb3]
report-v3    chunks=4 uploaded=4 manifest=[449be531eb, ea6e214bb1, db7d215a55, 6b23c0d5f3]
unique blocks stored: 8
```

Teen lessons:

- v2 mein sirf **1 chunk** upload hua (delta sync).
- copy-of-v1 mein **0 chunks** (dedup): file ka "upload" sirf ek metadata commit tha. Isliye Dropbox pe kabhi kabhi bada file turant "upload" ho jaata hai.
- v3 mein shuru mein sirf ek byte daala aur **saare 4 chunks** naye ho gaye, kyunki fixed-size boundaries ek byte khisak gayi. Yeh **fixed-size chunking ki kamzori** hai.

**Fix: content-defined chunking (CDC)**. Boundaries fixed offsets pe nahi, balki content ke pattern pe: ek rolling hash (Rabin fingerprint jaisa) har byte pe slide karta hai, aur jab `hash % 2^k == 0` ho tab chunk boundary. Insert sirf aas-paas ke ek do chunks ko badalta hai; baaki boundaries content ke saath "chalti" hain. Backup tools (restic, borg jaise) CDC use karte hain. Sync products ke liye trade-off: CDC zyada CPU leta hai, aur zyada tar user files (Office docs, images, videos) poori tarah rewrite hoti hain, toh fixed ~4 MB blocks simple aur achhe-khaase kaam karte hain. Dropbox ne historically 4 MB fixed blocks use kiye; interview mein dono batao aur trade-off bolo.

**Global vs per-user dedup**: cross-user dedup storage bachata hai, par ek privacy side channel kholta hai: koi check kar sakta hai "yeh exact file kisi ke paas already hai?" (upload instant hua = haan). Mitigations: dedup sirf user/namespace ke andar, ya server-side dedup jo client ko "already exists" na bataye (client hamesha upload kare, server chupchap dedup kare: bandwidth ka fayda gaya, storage ka bacha).

### 2. Metadata service vs block storage, aur pre-signed uploads

Do planes:

| | Block storage | Metadata |
|---|---|---|
| Data | Immutable chunks, hash-addressed | Paths, revisions, block lists, ACLs, journal |
| Size | Exabytes | Tens of TB |
| Access | Bade sequential PUT/GET | Chhote transactional reads/writes |
| Consistency | Immutable, toh trivially consistent | Strong per namespace |
| Store | S3 / GCS / custom (erasure coded) | Sharded MySQL/Postgres |

**Pre-signed URLs**: metadata service object store ke liye ek short-lived signed URL banata hai ("is key pe, agle 15 minute tak, sirf PUT allowed"). Client bytes seedha S3 pe bhejta hai. Fayde:

- App servers bandwidth aur CPU pe bytes ka bojh nahi; S3 virtually unlimited throughput deta hai.
- Auth control hamare haath: URL sirf usi chunk ke liye, expire hone wala.
- Bade chunks / files ke liye S3 multipart upload (parts parallel, resumable).

**Commit protocol ka order** zaroori hai: **pehle chunks, phir metadata**. Metadata commit karne se pehle service verify kare ki saare block hashes store mein present hain (block index ya HEAD request). Ulta kiya toh doosra device metadata dekh ke woh chunk maangega jo exist hi nahi karta.

Ulta case bhi hai: chunks upload ho gaye par commit kabhi nahi hua (client crash). Woh **orphan chunks** hain; garbage collector unhe kuch din baad (refcount 0 aur older than X) delete kar deta hai.

Server ko client ke diye hash pe bharosa? Malicious client hash A bol ke bytes B upload kar sakta hai. Isliye block store mein likhte waqt (ya async verify job mein) server hash recompute karke match kare; mismatch = reject.

### 3. Sync protocol aur change notifications

Har device ke paas har namespace ka **cursor** (last seen `journal_id`). Sync loop:

```mermaid
sequenceDiagram
    participant L as Laptop
    participant M as Metadata service
    participant N as Notification service
    participant P as Phone
    P->>N: long poll wait (ns_42 at cursor 90400)
    L->>M: commit q4.pdf (base rev 17)
    M->>M: journal_id 90412, rev 18
    M-->>L: ok rev 18
    M->>N: ns_42 changed
    N-->>P: changed: ns_42
    P->>M: GET changes after 90400
    M-->>P: entries up to 90412
    P->>P: download missing chunks, apply, cursor = 90412
```

Design choices:

- **Notification sirf "kuch badla" bolta hai**, data nahi deta. Data hamesha `changes` API se (cursor based). Isse notification tier simple, lossy ho sakta hai: notification miss hua toh bhi next poll/timeout pe client sync kar lega. Correctness journal + cursor se, speed notifications se.
- **Long poll vs WebSocket** ([hld-03](#/topic/hld-03)): long poll (`wait` with ~60 s timeout) simple, proxies/firewalls friendly, aur Dropbox jaise clients ne isse bade scale pe chalaya hai. WebSocket bhi theek hai, especially web client ke liye. Dono mein ek connection tier chahiye jo "namespace → connected devices" map rakhe.
- Notification service ko pub/sub (Kafka topic partitioned by namespace, ya Redis pub/sub) se events milte hain; har gateway node sirf un namespaces ke events subscribe kare jinke devices us pe connected hain.
- **Apne hi changes**: laptop ko apne commit ka notification aaye toh woh journal entry mein `device_id` dekh ke skip kar deta hai (dobara download nahi).
- Bahut purana cursor (device 6 mahine offline) aur journal compact ho chuka → server bolta hai "reset": device poora `files_latest` listing leke local state se diff karta hai.

### 4. Conflict handling: conflicted copies

Laptop aur desktop dono pe `q4.pdf` revision 17 tha. Dono offline edit hue. Laptop pehle online aaya, commit kiya → revision 18. Ab desktop commit karta hai `baseRevision: 17` ke saath.

Metadata service **optimistic concurrency** karta hai: `UPDATE files_latest ... WHERE path = ? AND revision = 17`. Row ab revision 18 pe hai, toh 0 rows updated → `409 Conflict`.

Kya karein? Binary files (PDF, PSD, video) ko automatically merge nahi kar sakte. Options:

| Option | Result | Problem |
|---|---|---|
| Last writer wins | Desktop ka version jeeta | Laptop ke edits **chupchap gayab**: data loss |
| Reject desktop ka edit | Laptop jeeta | Desktop ka kaam gayab |
| **Conflicted copy** | Dono rakho: `q4.pdf` (rev 18, laptop) + `q4 (Desktop's conflicted copy 2026-12-11).pdf` | User ko manually dekhna padta hai, par kuch lose nahi |

Hum **conflicted copy** lete hain, kyunki storage product ka pehla vaada hai "tumhara data kabhi lose nahi hoga". Client 409 milne pe apna version naye naam se commit karta hai aur server ka version download karta hai. Google Docs jaise formats ke liye real merge (OT/CRDT, [hld-d11](#/topic/hld-d11)) alag system hai.

Folder-level conflicts bhi hote hain: ek device ne folder delete kiya, doosre ne usme file add ki. Common rule: **delete se data loss nahi**: file add wali jeetti hai ya folder recreate hota hai; deleted items trash mein, recoverable.

### 5. Versioning, deletion aur sharing

**Versioning** free mein milta hai: har commit ek naya journal row hai with naya block list. Purane chunks delete nahi hote jab tak koi version unhe refer karta hai.

- Restore = purane revision ka block list leke ek **naya commit** (naya revision). History linear rehti hai.
- Retention: plan ke hisaab se (jaise 30 din / 180 din). Expired versions ke journal rows compact, phir unke chunks ke refs ghatte hain.
- **Delete** = journal mein `deleted: true` row (tombstone) + trash. Hard delete retention ke baad.
- **Garbage collection**: chunks ka refcount ya periodic **mark-and-sweep** (saare live block lists scan karke referenced hashes mark, baaki purane unreferenced delete). Refcount ke saath race conditions tricky hain (chunk delete ho raha hai aur usi waqt koi naya upload usko reference kar raha hai), isliye grace period: unreferenced chunk ko X din baad hi delete karo, aur commit pe hash ki existence verify.

**Sharing**:

- Shared folder = ek alag **namespace** with apna journal aur ACL. Members ke `mounts` table mein entry: "ns_77 mere tree mein `/Team Docs` pe dikhe". Har member ka device us namespace ka bhi cursor rakhta hai.
- Isliye ek shared folder mein change sirf ek namespace ke journal mein jaata hai, aur sab members ko notification usi namespace pe. Har member ki copy alag se update karne ki zaroorat nahi.
- Roles: owner / editor / viewer. Commit aur download URLs dene se pehle ACL check (metadata service pe). Pre-signed URLs short-lived hain, toh revoke ke baad naye URLs nahi milenge.
- Public links: `link_id → (file_id, role, expiry, password?)`; download pe pre-signed GET, CDN ke through for popular files.

## Trade-offs and alternatives

| Decision | Option A | Option B | Hum kya chunte hain aur kyun |
|---|---|---|---|
| File transfer | Whole file | Chunks with hashes | Chunks: delta sync, dedup, resumable |
| Chunk boundaries | Fixed size (~4 MB) | Content-defined (rolling hash) | Fixed: simple, sasta; CDC jab inserts common hon (backups, logs) |
| Byte path | Through app servers | Pre-signed URLs direct to S3 | Pre-signed: servers bytes nahi dhote, S3 scale |
| Metadata DB | NoSQL KV | Sharded relational by namespace | Relational: transactions for journal + latest + revision check |
| Change detection | Clients poll every N s | Long poll / WebSocket notify + cursor pull | Notify + pull: fast aur correct; notification lossy chal jaata hai |
| Conflict | Last writer wins | Conflicted copy | Conflicted copy: data loss kabhi nahi |
| Dedup scope | Global cross-user | Per-user / per-namespace | Per-namespace (ya server-side global): privacy side channel se bachav |
| Chunk cleanup | Immediate refcount delete | Mark-and-sweep with grace period | Grace period: race conditions se data loss nahi |

## Failures, bottlenecks and scaling

- **10x users**: block store (S3) scale karta hai; metadata shards badhao (namespace-based, consistent hashing ya directory). Notification gateways horizontally.
- **Hot namespace**: ek company-wide shared folder jisme 50,000 members aur bahut saare changes. Notification fan-out bada: batching (har 1–2 s ek "changed" event), aur clients changes API pe jitter ke saath aayein (thundering herd se bachao).
- **Bahut bada namespace** (crores files, ek shard pe bhaari): rare hai, par split karna mushkil kyunki transactions namespace ke andar hain. Limits lagao ya sub-namespaces.
- **Upload beech mein toota**: chunks idempotent (same hash = same object), resume pe `prepare` phir se missing batata hai.
- **Commit hua par notification lost**: client long poll timeout ya next periodic sync pe pakad lega (journal source of truth).
- **Metadata shard down**: us shard ke namespaces read-only / unavailable; replicas se failover ([hld-10](#/topic/hld-10)). Block store alag hai, toh downloads (agar URLs/metadata cached) kuch der chal sakte hain.
- **Corrupt chunk**: object store checksums + server-side hash verify; erasure coding / replicas se repair.
- **Mass-delete / ransomware** (malware ne saari files encrypt kar di aur sync ho gayi): version history + "restore folder to a point in time" + unusual activity alerts.

Monitoring: sync latency (commit se doosre device tak), upload/download error rates, `409` conflict rate, dedup ratio, orphan chunk count, notification connections per gateway, changes API latency, journal lag per shard, GC backlog.

## How to run this in a 45-minute interview

| Minutes | Kya karna hai |
|---|---|
| 0–5 | Scope: sync clients, file sizes, sharing, versioning, scale |
| 5–9 | Estimates: storage (EB), commits/s, bandwidth, connections → bytes aur metadata alag |
| 9–14 | APIs: prepare (missing chunks), pre-signed PUT, commit with baseRevision, changes + long poll |
| 14–18 | Data model: namespace, file_journal + cursor, files_latest, block index |
| 18–25 | HLD: metadata service vs block store, upload path, sync path |
| 25–40 | Deep dives: chunking + dedup (+ fixed vs CDC), sync protocol with notifications, conflicted copies |
| 40–45 | Versioning + GC, sharing as namespaces, failures |

**L4 answer must cover**: chunking with hashes, metadata DB vs object store, upload flow, notification of changes to other devices, basic conflict handling, versioning.

**L5 extras**: pre-signed URLs and commit ordering (chunks first), journal + cursor sync with lossy notifications, CDC vs fixed chunking, dedup privacy side channel, optimistic concurrency + conflicted copies, GC with grace period, shared folders as namespaces, hot-namespace fan-out.

Common follow-ups:

- **"Ek byte badla aur poori 2 GB file upload kyun ho rahi hai?"** Chunking nahi hai, ya fixed-size chunking mein insert hua. Chunking + (zaroorat ho toh) CDC.
- **"Do devices ne same file edit ki?"** baseRevision mismatch → 409 → conflicted copy; kuch lose nahi.
- **"Notification miss ho gaya?"** Journal + cursor source of truth hai; next poll pe sync. Notification sirf latency ke liye.
- **"Chunk kab delete karoge?"** Jab koi live version refer nahi karta, aur grace period ke baad (mark-and-sweep).
- **"Mobile pe bandwidth bachani hai?"** Sirf metadata sync, files on-demand download (placeholder / "online-only" files), thumbnails CDN se.

## Quick recap

- Do planes: **block storage** (immutable, content-addressed chunks, S3) aur **metadata** (journal, revisions, ACL; sharded SQL by namespace).
- Files ~4 MB chunks mein, har chunk SHA-256 se pehchana: **delta sync, dedup, resumable**.
- Fixed-size chunking insert pe saare chunks badal deta hai; **content-defined chunking** (rolling hash) iska fix, CPU ke cost pe.
- Upload: prepare (missing chunks) → **pre-signed URLs** se seedha S3 → commit with baseRevision. Chunks pehle, metadata baad mein.
- Sync: per-namespace **journal + device cursor**; long poll/WebSocket sirf "changed" bolta hai, data changes API se.
- Conflict: optimistic concurrency, `409` → **conflicted copy**; kabhi data loss nahi.
- Versioning journal se free; restore = naya commit; GC mark-and-sweep with grace period.
- Shared folder = alag namespace + mounts + ACL.

::: card
@q Dropbox jaise system mein metadata aur file bytes alag kyun rakhte ho?
@a Dono ki nature alag hai. Bytes exabytes mein, immutable, bade sequential reads/writes: object store (S3) best. Metadata (paths, revisions, block lists, ACL, journal) chhota par transactional aur strongly consistent chahiye: sharded relational DB. Mila ke rakhoge toh dono ka scaling bigdega.
:::

::: card
@q Files ko chunks mein kyun todte ho?
@a Teen fayde: delta sync (sirf badla chunk upload), dedup (same hash wala chunk ek hi baar store, file copy = sirf metadata), aur resumable uploads (toota upload sirf baaki chunks se resume). Chunk ka naam uske content ka hash hai (content-addressed).
:::

::: card
@q Fixed-size chunking ki kamzori kya hai, aur fix?
@a File ke shuru mein ek byte insert karo toh saari boundaries khisak jaati hain aur har chunk ka hash badal jaata hai, sab dobara upload. Fix: content-defined chunking: rolling hash (Rabin jaisa) se boundary content pattern pe banti hai, toh insert sirf aas-paas ke chunks badalta hai. Cost: zyada CPU.
:::

::: card
@q Pre-signed URL kya hai aur upload mein kyun use karte ho?
@a Metadata service object store ke liye ek short-lived signed URL banata hai jo sirf ek key pe, limited time ke liye PUT/GET allow karta hai. Client bytes seedha S3 pe bhejta hai, app servers bandwidth ka bojh nahi uthaate, aur auth control phir bhi hamare haath mein rehta hai.
:::

::: card
@q Upload commit ka sahi order kya hai aur kyun?
@a Pehle saare chunks block store mein, phir metadata commit (jo verify kare ki chunks exist karte hain). Ulta kiya toh doosra device metadata dekh ke non-existent chunk maangega. Commit na hone pe bache orphan chunks GC grace period ke baad saaf karta hai.
:::

::: card
@q Sync protocol kaise kaam karta hai?
@a Har namespace ka append-only journal with increasing journal_id, aur har device ke paas har namespace ka cursor. Notification (long poll/WebSocket) sirf "ns changed" bolta hai; device changes API se cursor ke baad ki entries leta hai, missing chunks download karta hai, cursor aage. Correctness journal se, speed notification se.
:::

::: card
@q Notification lost ho jaaye toh kya data inconsistency hoti hai?
@a Nahi. Notification sirf hint hai, data nahi. Device ka long poll timeout ya periodic sync cursor se changes API call karega aur sab kuch pakad lega. Isliye notification tier lossy aur simple reh sakta hai.
:::

::: card
@q Do devices ne offline same file edit ki. Kya hoga?
@a Commit baseRevision ke saath hota hai (optimistic concurrency). Pehla commit jeeta, doosre ko 409 milta hai. Binary files merge nahi ho sakti, toh doosra version "conflicted copy" naam se alag file ban ke save hota hai. Last-writer-wins chupchap data lose karta, isliye nahi.
:::

::: card
@q Cross-user dedup ka privacy risk kya hai?
@a Agar upload "instant" ho jaaye kyunki server ke paas woh chunks pehle se hain, toh attacker check kar sakta hai ki koi exact file kisi aur ke paas already hai (side channel). Mitigation: dedup per user/namespace, ya client hamesha upload kare aur server chupchap dedup kare.
:::

::: card
@q Versioning aur chunk garbage collection kaise kaam karte hain?
@a Har commit naya journal row with apna block list, toh purane versions free mein. Restore = purane block list ka naya commit. Chunk tabhi delete jab koi live version refer na kare: mark-and-sweep (ya refcount) plus grace period, taaki concurrent naye upload ke saath race mein data delete na ho.
:::

::: card
@q Shared folders ko model kaise karte ho?
@a Shared folder ek alag namespace hai, apne journal aur ACL ke saath. Members ke mounts table mein entry hoti hai ki woh unke tree mein kahan dikhe, aur har member device us namespace ka cursor rakhta hai. Ek change ek hi journal mein jaata hai, sab members ko usi namespace ka notification.
:::

::: quiz
@q Fixed 4 MB chunking mein ek 1 GB file ke bilkul shuru mein 1 byte insert kiya. Kya hoga?
@options
- Sirf pehla chunk naya upload hoga
- Lagbhag saare chunks ke hash badal jayenge aur sab dobara upload honge
- Koi chunk upload nahi hoga
- Sirf aakhri chunk upload hoga
@answer 2
@explain Fixed boundaries ek byte khisak jaati hain, toh har chunk ka content (aur hash) badal jaata hai. Content-defined chunking isi problem ka fix hai.
:::

::: quiz
@q File bytes upload karne ka sabse scalable tareeka?
@options
- Client bytes app server ko bheje, app server DB BLOB mein likhe
- Client bytes app server ko bheje, app server S3 pe forward kare
- Metadata service pre-signed URL de, client seedha object store pe upload kare
- Bytes notification service ke through bhejo
@answer 3
@explain Pre-signed URLs se app servers ka bandwidth bachta hai, object store ka scale milta hai, aur URL short-lived + key-specific hone se auth control bhi rehta hai.
:::

::: quiz
@q Sync mein notification service ka role kya hona chahiye?
@options
- Poora changed file content push karna
- Sirf batana ki namespace badla; device changes API se cursor ke baad ki entries khud le
- Har 1 second pe saare devices ko full listing bhejna
- Conflicts resolve karna
@answer 2
@explain Notification hint hai, data journal + cursor se. Isse notification tier simple rehta hai aur lost notification correctness nahi todta.
:::

::: quiz
@q Desktop commit karta hai baseRevision 17 ke saath, par server pe revision 18 hai. Sabse sahi behaviour?
@options
- Desktop ka version chupchap overwrite kar de (last writer wins)
- Desktop ka edit discard kar do
- 409 return karo; client apna version conflicted copy ke roop mein save kare
- Dono files ke bytes ko automatically merge kar do
@answer 3
@explain Storage product ka vaada hai "data loss nahi". Binary files merge nahi ho sakti, toh dono versions rakho aur user decide kare.
:::

::: quiz
@q Metadata DB ka shard key kya hona chahiye?
@options
- file_id ka random hash
- namespace_id (user root ya shared folder)
- chunk hash
- created_at
@answer 2
@explain Ek namespace ki journal, files_latest aur revision checks ek hi shard pe hon toh folder operations aur commits single-shard transactions ban jaate hain.
:::

::: quiz
@q Chunks upload ho gaye par client commit se pehle crash ho gaya. Un chunks ka kya?
@options
- Turant delete karo jab upload ho
- Woh orphan hain; GC unhe grace period ke baad delete karta hai agar koi version refer na kare
- Hamesha ke liye rakho
- Unhe kisi random file se attach kar do
@answer 2
@explain Orphan chunks normal hain (crash, cancel). Grace period isliye ki client resume karke commit kar sakta hai, ya koi naya upload same hash reuse kar sakta hai.
:::

::: quiz
@q Shared folder ko alag namespace banane ka main fayda?
@options
- Storage dedup band ho jaata hai
- Ek change ek hi journal mein jaata hai aur sab members us namespace ko sync karte hain; har member ki alag copy update nahi karni
- Sharing ke liye ACL ki zaroorat nahi
- Files ka size kam ho jaata hai
@answer 2
@explain Namespace apna journal, ACL aur cursor rakhta hai. Members mount karte hain, toh writes ek jagah aur fan-out sirf notifications ka.
:::
