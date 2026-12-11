# Design: Video Streaming (YouTube / Netflix)

Video streaming internet ka sabse bada traffic hai. Har minute sainkdon ghante ka video upload hota hai, aur crores log ek saath kuch na kuch dekh rahe hote hain: phone pe metro mein 480p, TV pe raat ko 4K. Ye problem interview mein isliye pasand hai kyunki isme **do bilkul alag systems** chhupe hain: ek **upload + processing pipeline** (bade files, heavy compute, async DAG) aur ek **playback system** (petabytes ka egress, CDN, adaptive bitrate). Database ka hissa yahan chhota hai; asli game bytes ko sahi jagah, sahi format mein, sahi time pe pahunchane ka hai.

YouTube (user-generated content, koi bhi upload kare) aur Netflix (curated catalog, company khud upload karti hai) ke beech kuch farak hain, aur hum unhe CDN deep dive mein use karenge. CDN basics [hld-06](#/topic/hld-06) mein, estimation [hld-07](#/topic/hld-07) mein, object storage aur DB choices [hld-08](#/topic/hld-08) mein, aur queues [hld-18](#/topic/hld-18) mein hain.

## Problem and scope

Ek video platform banana hai jahan creators video **upload** karein, platform use process karke kai qualities mein ready kare, aur viewers duniya bhar mein usse **smoothly stream** karein, network ke hisaab se quality adjust karte hue. Saath mein video metadata (title, description, thumbnails), view counts, aur ek home page jahan recommendations dikhein (sirf high level).

Clarifying questions:

- **UGC (YouTube) ya curated catalog (Netflix)?** *Assume: YouTube-style UGC as base; Netflix ke differences jahan matter karein.*
- **Live streaming?** *Assume: nahi, sirf on-demand (VOD). Live ek alag design hai.*
- **Scale?** *Assume: ~50 crore (500M) daily viewers, ~500 hours of video uploaded per minute (public figures is order ke hain).*
- **Devices?** *Assume: mobile, web, smart TVs; quality 144p se 4K tak.*
- **Upload limits?** *Assume: max ~256 GB / 12 hours per video (YouTube jaisa order), mostly 5–20 min videos.*
- **Kitni jaldi watchable ho?** *Assume: low-res minutes mein, HD/4K thodi der baad bhi chalega.*
- **DRM / paid content?** *Assume: Netflix-style premium ke liye DRM chahiye; UGC ke liye signed URLs kaafi.*

::: tip
Pehle hi bol do: "Main is design ko do halves mein todunga: upload/processing pipeline aur playback/delivery. Read side (playback) bandwidth-dominated hai, toh CDN design ka centre hai." Interviewer ko turant structure dikhta hai.
:::

## Requirements

### Functional

1. Creator video **upload** kare (bade files, flaky networks pe bhi), metadata set kare (title, description, visibility, thumbnail).
2. Platform video ko kai **resolutions aur codecs** mein transcode kare, thumbnails aur captions banaye.
3. Viewer video **stream** kare: fast start, seek, network ke hisaab se automatic quality change (adaptive bitrate).
4. Video page pe metadata, **view count**, likes; channel pages.
5. Home page / up-next **recommendations** (high level).
6. Upload status: `UPLOADING → PROCESSING → READY` (ya `FAILED` / `BLOCKED`).

### Non-functional

| Requirement | Target | Kyun |
|---|---|---|
| Playback start time | < 2 s (p90), < 1 s on good networks | Har second ki der pe viewers chhodte hain |
| Rebuffering | Rebuffer ratio < 1% of watch time | Spinner sabse bura UX hai |
| Availability | 99.99% playback | Video na chale = product na chale |
| Upload reliability | Resumable; network toote toh shuru se nahi | 4 GB file 90% pe fail = creator ka gussa |
| Processing time | Low-res within minutes, full ladder within ~1 hour (length pe depend) | Creator jaldi publish karna chahta hai |
| Durability | Original + renditions kabhi lose nahi (11 nines class object storage) | Creator ka content irreplaceable |
| Consistency | Metadata eventual ok; view counts approximate, lagging ok | Exact view count real-time zaroori nahi |
| Cost | Storage aur egress per GB minimize | Ye business ka sabse bada infra kharcha hai |

### Out of scope

- Live streaming, video calling.
- Recommendation ML internals, search ranking internals (search [hld-25](#/topic/hld-25) ka inverted index).
- Comments, monetization / ads serving, creator analytics dashboards ka andar ka design.
- Copyright matching ka algorithm (bas pipeline mein ek box).

## Back-of-the-envelope estimates

| Assumption | Value |
|---|---|
| Daily viewers | 500M |
| Avg watch time | 30 min/day |
| Avg delivered bitrate | ~3 Mbps (mobile low, TVs high, mix) |
| Upload volume | ~500 hours/min ≈ 720K hours/day |
| Avg video length | ~10 min → ~4M uploads/day |
| Upload (original) size | ~1 GB per 10-min 1080p video (~13 Mbps camera bitrate, rounded) |

Steps:

1. **Egress (sabse important)**: 500M × 1,800 s × 3 Mbps = 2.7 × 10^18 bits/day. ÷ 10^5 s ≈ 2.7 × 10^13 bits/s ≈ **~30 Tbps avg**, peak (shaam ko) 2–3× ≈ **~60–90 Tbps**. Ek data center ka uplink ye nahi de sakta. **CDN mandatory, aur ISPs ke andar tak**.
2. **Upload rate**: 4M uploads/day / 10^5 ≈ **~40 uploads/s** avg (chhota number), par har upload GBs ka: 4M × 1 GB = **~4 PB/day ingest** originals.
3. **Storage**: original + transcoded ladder. Ladder (240p se 1080p, 2–3 codecs) roughly original jitna ya thoda zyada. Toh ~8 PB/day ≈ **~3 EB/year** before replication. Erasure coding (~1.3–1.5× overhead) use karo, 3× replication nahi. Purane, kam dekhe videos cold storage tier mein.
4. **Transcoding compute**: ek ghante ke video ko poori ladder (kai resolutions × codecs) mein encode karna tens of CPU-hours le sakta hai (AV1 jaise naye codecs bahut mehenge). 720K hours/day × ~20 CPU-hours ≈ **~14M CPU-hours/day ≈ ~600K cores** continuously. Isliye bade players custom hardware (Google ne apne video transcoding ASICs banaye) aur popularity-based encoding karte hain.
5. **Metadata QPS**: har viewer ~10 video pages/day → 5 × 10^9 / 10^5 ≈ **~50K QPS avg**, peak ~150K. Read-heavy, cache-friendly.
6. **View events**: har playback session pe heartbeat (jaise har 30–60 s) → 500M × 30 min / 1 min ≈ 1.5 × 10^10 events/day ≈ **~150K events/s**. Isliye view counting stream aggregation se, DB row update se nahi.

Conclusion: (1) playback = CDN problem, (2) upload = durable object storage + massive async compute, (3) metadata = normal cached service, (4) counters = stream processing.

## API design

**Resumable upload** (3 steps; chunked upload deep dive 1 mein):

```http
POST /v1/uploads
Authorization: Bearer <creator-token>
{ "fileName": "goa-vlog.mp4", "sizeBytes": 4294967296, "contentType": "video/mp4", "sha256": "9f2c..." }

200 OK
{ "uploadId": "up_7Hq2", "chunkSizeBytes": 16777216, "totalChunks": 256,
  "chunkUrlTemplate": "https://upload.example.com/up_7Hq2/chunks/{n}?sig=...", "expiresAt": "2026-12-12T10:00:00Z" }
```

```http
PUT https://upload.example.com/up_7Hq2/chunks/17?sig=...
Content-Length: 16777216
Content-MD5: <chunk checksum>
<bytes>

200 OK   { "chunk": 17, "received": true }
```

```http
GET  /v1/uploads/up_7Hq2           -> { "receivedChunks": [0,1,...,16,18], "missing": [17, 19, ...] }   (resume after a crash)
POST /v1/uploads/up_7Hq2/complete  -> { "videoId": "v_K3n9", "status": "PROCESSING" }
```

**Metadata**:

```http
PATCH /v1/videos/v_K3n9   { "title": "Goa in 4 days", "description": "...", "visibility": "PUBLIC", "tags": ["travel"] }
GET   /v1/videos/v_K3n9   -> { "id": "v_K3n9", "title": "...", "channel": {...}, "durationSec": 612,
                               "viewCount": 128734, "status": "READY", "thumbnails": {...} }
```

**Playback** (metadata service ek short-lived signed manifest URL deta hai, bytes CDN se aate hain):

```http
GET /v1/videos/v_K3n9/playback?device=android&drm=widevine
-> {
     "hls":  "https://cdn.example.com/v/K3n9/master.m3u8?token=eyJ...&exp=1765450000",
     "dash": "https://cdn.example.com/v/K3n9/manifest.mpd?token=eyJ...&exp=1765450000",
     "licenseUrl": "https://license.example.com/widevine",
     "startPositionSec": 184
   }
```

**Playback events** (batched from the player, analytics ke liye):

```http
POST /v1/playback-events
{ "sessionId": "ps_88", "videoId": "v_K3n9", "events": [
    { "type": "START", "t": 0, "startupMs": 820 },
    { "type": "HEARTBEAT", "t": 30, "rendition": "720p", "bufferSec": 14.2 },
    { "type": "REBUFFER", "t": 47, "durationMs": 1300 } ] }
```

**Home**: `GET /v1/home?cursor=...` → recommended video cards (metadata cache se hydrated).

## Data model

```text
videos                       (sharded MySQL / Vitess-style, shard key: video_id)
  video_id, channel_id, title, description, status, visibility,
  duration_sec, original_object_key, default_thumbnail, created_at, published_at
  index: (channel_id, published_at DESC) for channel pages

video_renditions             (same shard as the video)
  video_id, codec (h264/vp9/av1/hevc), height, bitrate_kbps,
  segment_duration_sec, playlist_key, status

upload_sessions              (Redis or a small DB, TTL ~1 week)
  upload_id, user_id, size_bytes, chunk_size, received_chunks (bitmap), sha256, expires_at

processing_jobs              (workflow engine state)
  job_id, video_id, dag_step, status, attempts, worker_id, updated_at

view_counts                  (counter store: wide-column / Redis, updated by stream jobs)
  video_id -> total_views, views_last_48h
```

**Object storage layout**:

```text
originals/{videoId}/source.mp4
renditions/{videoId}/{codec}_{height}p/init.mp4
renditions/{videoId}/{codec}_{height}p/seg_000001.m4s ... seg_000153.m4s
manifests/{videoId}/master.m3u8, manifest.mpd, {codec}_{height}p.m3u8
thumbs/{videoId}/{n}_{width}.jpg
```

Kyun aise:

- **Metadata** relational hai (video → channel, status, visibility) aur size chhota (crores rows × ~KB) → sharded MySQL by `video_id` (YouTube ne MySQL scale karne ke liye Vitess banaya tha, jo ab open source CNCF project hai). Saamne heavy cache, kyunki metadata read-heavy hai ([hld-13](#/topic/hld-13)).
- **Video bytes** kabhi DB mein nahi. Object storage: sasta, durable, practically unlimited, CDN ka origin banne ke liye perfect.
- **View counts** alag store mein, kyunki unka write pattern (150K events/s) metadata DB ko maar dega.

## High-level design

```mermaid
flowchart LR
    CR["Creator app"] --> UP["Upload service"]
    UP --> RAW[("Object storage: originals")]
    UP --> K[["Kafka: video-uploaded"]]
    K --> ORC["Transcoding orchestrator (DAG)"]
    ORC --> TW["Transcode worker fleet"]
    TW --> REN[("Object storage: renditions + manifests")]
    ORC --> MD[("Metadata DB + cache")]
    V["Viewer player"] --> API["Video API"]
    API --> MD
    V --> CDN["CDN edge / ISP caches"]
    CDN --> SH["Origin shield"]
    SH --> REN
    V --> EV["Playback events"] --> AGG["Stream aggregation"] --> VC[("View counts")]
```

**Upload path**:

1. Creator app `POST /uploads` se session banata hai, phir chunks parallel (2–4 at a time) pre-signed URLs pe upload karta hai. Network toota toh `GET /uploads/{id}` se missing chunks dekh ke wahi dobara.
2. `complete` pe upload service checksum verify karta hai, chunks ko ek original object mein assemble (object storage multipart complete), `videos` row `PROCESSING` mein, aur `video-uploaded` event Kafka mein.
3. Orchestrator DAG start karta hai: inspect → split → parallel encode (har rendition × har chunk) → package (HLS/DASH manifests) → thumbnails, captions, moderation/copyright checks parallel mein.
4. Jaise hi pehli low-res renditions + manifest ready, status `READY` (ya creator ne schedule kiya ho toh us time pe publish). Higher renditions aate rehte hain, manifest update hota hai.

**Playback path**:

1. Player `GET /videos/{id}` (metadata, cached) aur `/playback` se signed manifest URL leta hai.
2. Player master manifest CDN se laata hai: isme saari renditions ki list hai.
3. Player low/medium rendition se shuru karta hai, segment by segment download karta hai, aur har segment ke baad throughput + buffer dekh ke agla segment kis quality ka ho, decide karta hai (ABR).
4. Segments CDN edge se aate hain (popular content ka hit ratio 95%+); miss pe origin shield, phir object storage.
5. Player periodically events bhejta hai → Kafka → stream aggregation → view counts aur QoE dashboards (startup time, rebuffering).

## Deep dives

### 1. Upload pipeline: resumable, chunked upload

4 GB file ek single HTTP request mein bhejna = mobile network pe kabhi poora nahi hoga, aur 90% pe fail hua toh sab dobara. Isliye:

- **Chunking**: file ko 8–16 MB chunks mein todo. Har chunk independent request, apna checksum. Fail hua chunk hi retry.
- **Resumable sessions**: server `upload_sessions` mein received chunks ka bitmap rakhta hai. App crash / phone restart ke baad bhi resume. Industry mein ye pattern common hai (cloud storage ke resumable upload APIs, open **tus** protocol, S3 multipart upload).
- **Direct to object storage**: chunks pre-signed URLs ke through seedha object storage mein; upload service sirf control plane hai. Isse app servers GBs ka traffic nahi uthate.
- **Parallel chunks**: 2–4 chunks ek saath, bandwidth better use hoti hai.
- **Integrity**: har chunk ka checksum + poori file ka SHA-256 complete pe verify. Corrupted upload processing mein jaaye toh baad mein bahut paisa waste.
- **Dedup (optional)**: same SHA-256 wala file pehle se hai (re-upload), toh processing skip karke existing renditions reuse.

::: note
Upload ke turant baad video ko "processing" dikhao aur creator ko metadata bharne do. Processing aur metadata entry parallel chalte hain; creator ka perceived wait kam ho jaata hai.
:::

### 2. Transcoding DAG: resolutions, codecs, packaging

Camera ka original (maybe 4K HEVC, ya koi ajeeb format) har device pe nahi chalega aur bahut bada hai. Transcoding ka kaam: **ek original → ek "ladder"** of renditions, har device aur network ke liye.

**Ladder example** (per-title tuning se badalta hai):

| Rendition | Approx bitrate (H.264) | Kiske liye |
|---|---|---|
| 240p | ~0.3–0.4 Mbps | Bahut weak 2G/3G |
| 480p | ~1 Mbps | Mobile on 4G, data saver |
| 720p | ~2.5 Mbps | Mobile/laptop default |
| 1080p | ~5 Mbps | Laptop, TV |
| 2160p (4K) | ~15 Mbps (lower with AV1/HEVC) | 4K TVs, fast broadband |

**Codecs**: **H.264/AVC** sab jagah chalta hai (fallback, hamesha banao). **VP9** aur **AV1** same quality pe kaafi kam bits (AV1 sabse efficient, encode sabse mehenga; naye phones/TVs mein hardware decode hai). **HEVC/H.265** Apple devices aur TVs pe. Har extra codec = extra compute + storage, par egress bachata hai. Isliye **popularity-based encoding**: har video ke liye H.264 ladder turant; jaise hi video popular hota hai, AV1/VP9 renditions bana do (jo bandwidth bachaate hain wahi jahan views zyada).

**DAG** (workflow engine jaise Temporal / Step Functions / internal orchestrator; ek step fail ho toh sirf wahi retry):

```mermaid
flowchart LR
    I["Inspect + validate"] --> S["Split into GOP-aligned chunks"]
    S --> E1["Encode 240p..1080p H.264 (per chunk, parallel)"]
    S --> E2["Encode VP9 / AV1 (later, if popular)"]
    I --> A["Audio tracks"]
    I --> T["Thumbnails"]
    I --> M["Moderation + copyright check"]
    I --> C["Captions (speech-to-text)"]
    E1 --> P["Package HLS/DASH (CMAF) + manifests"]
    A --> P
    P --> R["Mark READY"]
    M --> R
```

Key ideas:

- **Split and parallelize**: 1 ghante ka video ek machine pe encode = ghante. Use ~5–10 s ke **GOP-aligned chunks** mein todo (keyframe boundaries pe, warna chunks jodne pe glitch), har chunk alag worker pe. 360 chunks × 6 renditions = 2,160 parallel tasks: wall-clock minutes mein.
- **Fast lane first**: pehle 360p/720p H.264 banao aur video watchable kar do; 4K aur AV1 baad mein. Creator ko jaldi "live" milta hai.
- **Per-title / per-scene encoding** (Netflix ne popular kiya): cartoon ya static slides kam bits mein achhe dikhte hain, action scenes ko zyada chahiye. Content complexity analyse karke har video ka apna ladder.
- **Idempotent tasks**: har task ka output deterministic path pe (`renditions/{id}/h264_720p/seg_000017.m4s`). Worker crash pe task dobara chale toh same file overwrite; koi corruption nahi.
- **Workers spot/preemptible machines** pe (sasta), kyunki tasks chhote aur retryable hain.
- **Priority queues**: bade creators / trending uploads fast lane mein; bulk backlog ke liye low priority.

### 3. Adaptive bitrate streaming: HLS, DASH, segments, manifests

Pura video ek file mein download karna (progressive download) do wajah se bura: network badla toh quality nahi badal sakti, aur seek ke liye bade range requests. **Adaptive bitrate (ABR) streaming** mein har rendition chhote **segments** (2–6 s) mein kata hota hai, aur ek **manifest** batata hai kaunse segments hain.

- **HLS** (HTTP Live Streaming, Apple ne banaya): manifests `.m3u8` playlists. Apple devices pe native.
- **MPEG-DASH**: open standard, manifest `.mpd` (XML). Android, smart TVs, web (Media Source Extensions ke through).
- **CMAF**: common fragmented-MP4 segment format, taaki **same segments** HLS aur DASH dono serve karein; sirf manifests alag. Storage aur CDN cache dono aadhe.

```text
master.m3u8 (simplified)
#EXTM3U
#EXT-X-STREAM-INF:BANDWIDTH=1000000,RESOLUTION=854x480,CODECS="avc1.4d401e,mp4a.40.2"
h264_480p.m3u8
#EXT-X-STREAM-INF:BANDWIDTH=2500000,RESOLUTION=1280x720,CODECS="avc1.4d401f,mp4a.40.2"
h264_720p.m3u8
#EXT-X-STREAM-INF:BANDWIDTH=5000000,RESOLUTION=1920x1080,CODECS="avc1.640028,mp4a.40.2"
h264_1080p.m3u8
```

Har rendition playlist (`h264_720p.m3u8`) mein segments ki list hoti hai. Saari renditions ke segments **time-aligned** hote hain (segment 17 har quality mein same 68–72 s cover karta hai), isliye player segment boundary pe quality switch kar sakta hai bina glitch ke.

**ABR ka decision player mein hota hai**, server mein nahi. Player do signals dekhta hai: **measured throughput** (pichhle segments kitni tez aaye) aur **buffer level** (kitne seconds aage ka video ready hai). Rules of thumb: start low (fast first frame), buffer bhara ho tabhi quality ek step badhao, throughput gira toh turant neeche aao, aur buffer khatarnaak tarah kam ho toh aur neeche. Neeche ek chhota simulation hai: do moving averages (fast aur slow) mein se kam wala estimate maana jaata hai, 20% headroom ke saath:

```java run
import java.util.*;

record Rendition(String name, int kbps) {}

class AbrController {
    static final double SEGMENT_SECONDS = 4.0;
    private final List<Rendition> ladder;   // sorted from lowest to highest bitrate
    private double fastEwma = -1, slowEwma = -1;   // two moving averages of measured throughput
    private int current = 0;                // start low for a fast first frame

    AbrController(List<Rendition> ladder) { this.ladder = ladder; }

    Rendition current() { return ladder.get(current); }

    // Called after each segment download with the measured throughput.
    void onSegmentDownloaded(double measuredKbps, double bufferSeconds) {
        if (fastEwma < 0) { fastEwma = measuredKbps; slowEwma = measuredKbps; }
        fastEwma = 0.5 * fastEwma + 0.5 * measuredKbps;   // reacts quickly to drops
        slowEwma = 0.9 * slowEwma + 0.1 * measuredKbps;   // ignores short spikes
        double estimateKbps = Math.min(fastEwma, slowEwma); // pessimistic: trust the lower one
        double safeKbps = 0.8 * estimateKbps;              // keep 20% headroom
        int best = 0;
        for (int i = 0; i < ladder.size(); i++) if (ladder.get(i).kbps() <= safeKbps) best = i;

        if (bufferSeconds < 8) {
            current = Math.min(current, best);         // low buffer: never go up, drop if needed
            if (bufferSeconds < 4) current = Math.max(0, current - 1);   // panic: one extra step down
        } else if (best > current) {
            current = current + 1;                     // go up one rung at a time
        } else {
            current = best;                            // go down straight to what fits
        }
    }
}

class Main {
    public static void main(String[] args) {
        List<Rendition> ladder = List.of(
                new Rendition("240p", 400), new Rendition("480p", 1000), new Rendition("720p", 2500),
                new Rendition("1080p", 5000), new Rendition("2160p", 15000));
        AbrController abr = new AbrController(ladder);

        // Network bandwidth (kbps) seen during each segment: good Wi-Fi, then a dip (a lift or tunnel), then recovery.
        int[] bandwidth = {8000, 8000, 8000, 8000, 8000, 1500, 1200, 1200, 6000, 9000, 9000, 9000};
        double buffer = 0;
        int stalls = 0;
        for (int seg = 0; seg < bandwidth.length; seg++) {
            Rendition r = abr.current();
            double downloadSec = r.kbps() * AbrController.SEGMENT_SECONDS / bandwidth[seg];
            buffer -= downloadSec;                    // playback drains the buffer while we download
            if (buffer < 0) {                         // ran dry: the user sees a spinner
                if (seg > 0) stalls++;                // the very first segment is startup, not a stall
                buffer = 0;
            }
            buffer += AbrController.SEGMENT_SECONDS;
            System.out.printf("seg %2d  net %5d kbps  played %-5s  buffer %4.1f s%n",
                    seg, bandwidth[seg], r.name(), buffer);
            abr.onSegmentDownloaded(bandwidth[seg], buffer);
        }
        System.out.println("stalls: " + stalls);
    }
}
```

```output
seg  0  net  8000 kbps  played 240p   buffer  4.0 s
seg  1  net  8000 kbps  played 240p   buffer  7.8 s
seg  2  net  8000 kbps  played 240p   buffer 11.6 s
seg  3  net  8000 kbps  played 480p   buffer 15.1 s
seg  4  net  8000 kbps  played 720p   buffer 17.9 s
seg  5  net  1500 kbps  played 1080p  buffer  8.5 s
seg  6  net  1200 kbps  played 720p   buffer  4.2 s
seg  7  net  1200 kbps  played 480p   buffer  4.9 s
seg  8  net  6000 kbps  played 480p   buffer  8.2 s
seg  9  net  9000 kbps  played 720p   buffer 11.1 s
seg 10  net  9000 kbps  played 1080p  buffer 12.9 s
seg 11  net  9000 kbps  played 1080p  buffer 14.6 s
stalls: 0
```

Seg 5 pe network 8 Mbps se 1.5 Mbps gira jab player 1080p le raha tha: buffer 17.9 s se 8.5 s pe aa gaya, par buffer ne bacha liya. Fast EWMA ne drop jaldi pakda, player 720p phir 480p pe utra, aur **ek bhi stall nahi**. Network wapas aaya toh quality ek-ek step upar gayi. Real players (hls.js, ExoPlayer / Media3, Shaka, AVPlayer) isi idea ke sophisticated versions chalate hain (buffer-based algorithms jaise BOLA, throughput + buffer hybrids).

::: interview
"Bitrate kaun decide karta hai, server ya client?" Jawab: client. Server sirf saari renditions ke segments aur manifest deta hai; player apne network aur buffer ke hisaab se har segment ki quality chunta hai. Isse server stateless rehta hai aur CDN pe sab cacheable hai.
:::

**Startup aur seek**: chhote pehle segments (ya low rung) se fast first frame; seek pe sirf us time ka segment chahiye, manifest se pata chal jaata hai. Thumbnails ke liye "trick play" sprite images (scrub bar pe preview).

### 4. CDN strategy: commercial CDN vs ISP-embedded appliances

~30–90 Tbps ka egress kisi bhi origin se possible nahi. CDN ka kaam bytes ko user ke **network ke andar** ya paas rakhna ([hld-06](#/topic/hld-06)).

**Popularity ka skew**: thode videos bahut zyada dekhe jaate hain (head), bahut saare videos kam (long tail). Head CDN edges pe hamesha hot rehta hai (hit ratio 95%+), long tail ka hit ratio kam, woh regional caches / origin shield se aata hai.

| | Commercial CDN (Akamai, CloudFront, Fastly...) | Own appliances inside ISPs (Netflix Open Connect, Google Global Cache) |
|---|---|---|
| Kaise | Provider ke PoPs, pay per GB | Company apne cache servers ISPs / IXPs mein free deti hai |
| Fill | Pull: miss pe origin se laata hai | Netflix: **proactive fill** off-peak hours mein, predicted popularity ke basis pe |
| Cost | Egress per GB (scale pe bahut mehenga) | Hardware + ops; per-GB cost bahut kam; ISP ka transit bachta hai |
| Control | Kam | Poora (routing, caching logic, telemetry) |
| Kab | Startups, medium scale, multi-CDN mix | Jab tum national internet traffic ka bada hissa ho |

**Netflix ka case** khaas hai: catalog **pehle se pata** hai (ek naya show kal 12 baje release hoga), toh raat bhar off-peak mein files ISP ke andar wale Open Connect boxes pe push ho jaati hain. Release ke waqt almost sab traffic ISP ke andar se, backbone pe kuch nahi. **YouTube (UGC)** mein naya viral video pehle se pata nahi, toh pull-based caching + popularity signals pe pre-positioning + Google ke apne edge network aur ISP caches.

Design choices hamare system ke liye:

- **Multi-tier**: edge (ISP / city) → regional mid-tier → **origin shield** (ek layer jo saare misses collapse karti hai) → object storage. Shield ke bina viral naye video pe 1,000 edges ek saath origin pe aate.
- **Request collapsing** at edge/shield: same segment ke 500 concurrent misses = origin pe ek request.
- **Multi-CDN + steering**: player/steering service per region best CDN chune (QoE data se); ek CDN down ho toh doosra.
- **Cache keys**: segments immutable hain (naam mein version), toh lambi TTL. Manifests thodi chhoti TTL (naye renditions add hote hain).
- **Access control**: signed URLs/tokens (expiry + path scope) CDN pe validate; premium content pe **DRM** (Widevine, FairPlay, PlayReady) with license server. DRM segments encrypt karta hai, keys license server deta hai.

::: warn
Segment naming mein version/hash rakho (`.../v3/h264_720p/seg_000017.m4s`). Re-encode hua toh naye URLs; purane CDN copies ko invalidate karne ki zaroorat nahi. CDN pe invalidation slow aur mehenga hai, immutable URLs sabse simple cache strategy hai.
:::

### 5. Metadata aur view counts

**Metadata**: video page ka data (title, channel, thumbnail URLs, duration, counts) ~150K QPS peak pe read hota hai, likha kam jaata hai. Sharded MySQL + Redis/Memcached cache (cache-aside, invalidate on edit) + in-process L1 for trending videos. Viral video ki metadata key **hot key** banti hai → L1 cache aur key replication ([hld-13](#/topic/hld-13)).

**View counts**: naive approach `UPDATE videos SET views = views + 1` har view pe = ek row pe hazaaron writes/s, row lock contention, DB khatam. Iske bajaye:

1. Player events (`START`, heartbeats) Kafka mein.
2. **Stream job** (Flink / Kafka Streams) validity rules lagata hai: kam se kam kuch seconds dekha, bot/fraud signals, same user ka repeat loop count kam. Isiliye platforms pe view count kabhi kabhi "atak" jaata hai: verification ho rahi hai.
3. Per video per minute aggregate → counter store mein `+N` (batch increments, ek video ke 10K views/min = ek write).
4. Display ke liye approximate number cache se ("1.2M views"). Unique viewers ke liye **HyperLogLog** ([hld-23](#/topic/hld-23)): crores users ka unique count kuch KB mein, ~1% error.

Watch history aur "resume from 3:04" ke liye: per user per video last position, wide-column store mein (user_id partition), heartbeats se update (har heartbeat pe nahi, har 10–30 s ya pause pe).

### 6. Recommendations (sirf high level)

YouTube pe zyada tar watch time recommendations se aata hai, par interview mein ye ek box + shape hai:

1. **Candidate generation**: watch history, subscriptions, similar videos (co-watch / embeddings), trending in region → kuch hazaar candidates.
2. **Ranking**: ML model predicted watch time / satisfaction se score karta hai (features: user history, video freshness, creator, device).
3. **Re-ranking**: diversity, already watched hatao, policy filters.
4. Serving: per-user candidates offline/nearline precompute, request time pe light ranking. Fallback: trending + subscriptions.

Isse zyada interviewer ne nahi poocha toh mat jaana; "separate recommendation service, offline training on watch events from the same Kafka stream" kaafi hai.

## Trade-offs and alternatives

| Decision | Option A | Option B | What we chose and why |
|---|---|---|---|
| Upload | Single request | Chunked resumable, direct to object storage | **Chunked resumable**: flaky networks, huge files, app servers out of the data path |
| Transcoding | One machine per video | Split into GOP chunks, parallel workers | **Parallel chunks** via a DAG: minutes instead of hours, cheap preemptible workers, per-task retries |
| Codecs | Every codec for every video | H.264 for all, AV1/VP9 for popular videos | **Popularity-based**: compute and storage spent only where egress savings are big |
| Streaming format | Progressive MP4 | ABR (HLS + DASH via CMAF) | **ABR with CMAF**: quality adapts per segment; one set of segments for both protocols |
| Delivery | Commercial CDN | Own ISP-embedded caches | **Multi-CDN to start**, own edge appliances only at very large scale (Netflix/YouTube level) |
| View counts | Increment DB row per view | Events → stream aggregation → counter store | **Stream aggregation**: batched writes, fraud filtering, approximate display |
| Storage | 3× replication | Erasure coding + cold tiers | **Erasure coding + tiering**: exabytes scale, cost is the main constraint |

## Failures, bottlenecks and scaling

**What breaks at 10×**:

- **Egress cost and capacity**: more ISP-embedded caches, more AV1 (fewer bits for the same quality), smarter ladder (per-title).
- **Transcoding backlog**: queue depth grows. Autoscale on queue lag, prioritise popular / big creators, defer expensive codecs.
- **Storage**: delete or never create unwatched high-res renditions (some platforms transcode long-tail renditions on demand), move old originals to archive tiers.

**Failure scenarios**:

| Failure | Impact | Recovery |
|---|---|---|
| CDN outage in a region | Playback fails / slow | Multi-CDN steering moves traffic; player retries segment on alternate CDN host from the manifest |
| Viral new video, cold caches | Origin stampede | Origin shield + request collapsing; pre-warm edges for big launches (Netflix proactive fill) |
| Transcode worker crashes mid-task | One chunk missing | DAG retries that task only (idempotent output path); job heartbeat timeout |
| Corrupt or unsupported upload | Pipeline fails | Inspect step validates early; status FAILED with a clear reason to the creator |
| Metadata DB shard down | Video pages fail for that shard | Replica failover; cached metadata keeps playback working (playback mostly needs manifest URLs) |
| Counter pipeline lag | Views stale | Fine, counts are eventual; alert only if lag > threshold |
| Bad encoder release | Broken renditions | Canary encoder versions on a small share of uploads, keep originals so everything can be re-encoded |

**Monitoring (QoE first)**: video startup time (p50/p90), rebuffer ratio, average delivered bitrate, playback failure rate, per CDN and per ISP. Pipeline side: upload success rate, time-to-READY per length bucket, transcoding queue lag, task retry rate. Cost: egress per GB per CDN, cache hit ratio, storage growth.

::: tip
Interview mein "QoE metrics" (startup time, rebuffering ratio, bitrate) naam lena strong signal hai. Video platform ki health server ke 5xx se nahi, **player** ke experience se naapi jaati hai, isiliye player events pipeline itni important hai.
:::

## How to run this in a 45-minute interview

| Minutes | What to do |
|---|---|
| 0–5 | Clarify: UGC vs catalog, VOD only, scale, devices, DRM |
| 5–10 | Estimates: egress ~30–90 Tbps (→ CDN), uploads ~40/s but PBs/day, transcoding compute, metadata QPS |
| 10–14 | APIs: resumable upload (init, chunk, status, complete), playback (signed manifest), events |
| 14–18 | Data model: metadata DB, renditions, object storage layout, counters separate |
| 18–25 | High-level: upload half and playback half, walk both paths |
| 25–38 | Deep dives: transcoding DAG (chunks, ladder, codecs), ABR (HLS/DASH, manifests, client-side decision), CDN tiers and Open Connect vs commercial |
| 38–43 | View counting, failures, QoE monitoring |
| 43–45 | Recap and trade-offs |

**L4 answer must cover**: object storage for bytes, async transcoding to multiple resolutions, HLS/DASH segments + manifests and client-side ABR, CDN for delivery, metadata DB with cache, resumable uploads.

**L5 signals**: egress math driving the design, GOP-aligned parallel chunk encoding with an idempotent DAG, popularity-based codecs and per-title ladders, CMAF, multi-tier CDN with origin shield and request collapsing, the Open Connect proactive-fill vs pull trade-off, view counting via stream aggregation with fraud filtering, QoE metrics.

**Common follow-ups**:

- *"Creator ne video delete kiya?"* Metadata status DELETED (turant playback API band), signed URLs expire, object storage se async delete; CDN copies apne TTL pe chale jaate hain (ya purge for urgent legal takedown).
- *"Private / unlisted video?"* Playback API authorization check, signed URLs short expiry; unlisted = koi listing/search mein nahi par link se chale.
- *"4K sirf premium users ke liye?"* Playback API manifest ko user ke plan ke hisaab se filter karke deta hai (4K renditions hata ke), plus DRM license policy.
- *"Netflix pe naya season release pe spike?"* Catalog known hai, toh release se pehle off-peak mein ISP caches pe proactive fill; release pe traffic local.
- *"Upload ke beech app band hui?"* Session id se status API, missing chunks hi upload; session expiry ke andar resume.

## Quick recap

- Video platform = **upload/processing pipeline** + **playback/delivery**. Playback bandwidth-dominated (~tens of Tbps), isliye CDN centre mein.
- Upload: chunked, resumable, pre-signed URLs se direct object storage, checksums, session bitmap.
- Transcoding DAG: inspect → GOP-aligned split → parallel encode (ladder × codecs) → package (CMAF; HLS + DASH manifests) → READY; thumbnails, captions, moderation parallel. Fast lane first, AV1/VP9 for popular videos.
- ABR: segments (2–6 s) + manifests; **player** throughput aur buffer dekh ke har segment ki quality chunta hai.
- CDN: edge → regional → origin shield → storage; immutable versioned segment URLs; multi-CDN steering. Netflix Open Connect = ISP ke andar apne boxes, proactive off-peak fill.
- Metadata: sharded SQL + cache; view counts = events → stream aggregation → counters (fraud filtering, approximate).
- Health = QoE: startup time, rebuffer ratio, bitrate.

::: card
@q Video streaming design ko kin do halves mein todte ho?
@a Upload/processing pipeline (resumable upload, object storage, async transcoding DAG, packaging) aur playback/delivery (metadata API, signed manifest, CDN tiers, client-side ABR). Read side bandwidth-dominated hai (tens of Tbps), isliye CDN design ka centre hai; write side compute-dominated hai.
:::

::: card
@q Bade video uploads resumable kaise banate ho?
@a File ko 8–16 MB chunks mein todo, upload session banao jo received chunks ka bitmap rakhe, har chunk pre-signed URL se seedha object storage mein, apne checksum ke saath. Failure pe sirf missing chunks dobara. Complete pe poori file ka hash verify karke assemble (multipart complete) aur processing event.
:::

::: card
@q Transcoding ko fast kaise banate ho?
@a Video ko GOP-aligned (keyframe boundary) chunks mein split karo aur har chunk × har rendition ko alag worker pe parallel encode karo, DAG orchestrator ke saath. Outputs deterministic paths pe, toh task retry idempotent. Pehle low/medium H.264 banao taaki video jaldi watchable ho, mehenge codecs baad mein.
:::

::: card
@q Adaptive bitrate streaming kaise kaam karta hai?
@a Har rendition 2–6 s ke time-aligned segments mein kati hoti hai aur manifest (HLS .m3u8 ya DASH .mpd) saari renditions aur segments list karta hai. Player har segment ke baad measured throughput aur buffer level dekh ke agle segment ki quality chunta hai. Decision client pe, server stateless aur sab CDN-cacheable.
:::

::: card
@q HLS, DASH aur CMAF mein kya relation hai?
@a HLS Apple ka protocol (m3u8 playlists), DASH open standard (mpd XML manifest). CMAF ek common fragmented MP4 segment format hai jisse same segments dono protocols serve kar sakte hain, sirf manifests alag. Storage aur CDN cache ki duplication khatam.
:::

::: card
@q Saare videos ko AV1 mein encode kyun nahi karte?
@a AV1 same quality pe kam bits deta hai par encode bahut mehenga hai. UGC mein zyada tar videos kam dekhe jaate hain, unpe compute waste. Isliye sabke liye H.264 ladder (universal), aur jab video popular ho tab AV1/VP9: jahan views zyada wahan egress bachat zyada.
:::

::: card
@q Netflix Open Connect commercial CDN se kaise alag hai?
@a Netflix apne cache appliances ISPs aur IXPs ke andar rakhta hai aur catalog pehle se pata hone ki wajah se unhe off-peak hours mein predicted popular content se proactively fill karta hai. Peak time pe traffic ISP ke andar se serve hota hai. Commercial CDN pull-based hai aur per-GB charge karta hai; small/medium scale ke liye wahi sahi hai.
:::

::: card
@q Origin shield kya hai aur viral video mein kyun zaroori hai?
@a Edges aur origin ke beech ek caching layer jo saare edge misses collapse karti hai. Naya viral video sab edges pe ek saath miss hoga; bina shield 1,000 edges origin ko maarenge. Shield + request collapsing se origin pe har segment ki ek hi request jaati hai.
:::

::: card
@q View count ke liye har view pe DB row increment kyun nahi?
@a Viral video pe ek row pe hazaaron writes/s, lock contention, DB down. Player events Kafka mein jaate hain, stream job validity/fraud rules lagake per video per minute aggregate karta hai aur counter store mein batch increment. Display approximate aur thoda lagging, jo acceptable hai. Unique viewers ke liye HyperLogLog.
:::

::: card
@q Video platform ki health kaunse metrics se naapte ho?
@a QoE: video startup time, rebuffer ratio, average delivered bitrate, playback failure rate, per CDN aur per ISP. Pipeline side: time-to-READY, transcoding queue lag, upload success rate. Cost side: CDN hit ratio, egress per GB. Server 5xx kaafi nahi, player ka experience asli metric hai.
:::

::: card
@q Video segments ki CDN caching strategy kya rakhte ho?
@a Segments immutable rakho, URL mein version/hash, lambi TTL; re-encode pe naye URLs, invalidation ki zaroorat nahi. Manifests ki TTL chhoti kyunki renditions baad mein add hoti hain. Access ke liye signed tokens with expiry, premium content pe DRM.
:::

::: quiz
@q 50 crore viewers, 30 min/day, ~3 Mbps average. Average egress roughly kitna hai?
@options
- ~30 Gbps
- ~3 Tbps
- ~30 Tbps
- ~3 Pbps
@answer 3
@explain 5 × 10^8 × 1,800 s × 3 × 10^6 bits ≈ 2.7 × 10^18 bits/day; ÷ ~10^5 s ≈ 2.7 × 10^13 bits/s ≈ 30 Tbps. Isliye CDN aur ISP-level caching mandatory hai.
:::

::: quiz
@q Adaptive bitrate streaming mein kis rendition ka segment agla download hoga, ye kaun decide karta hai?
@options
- Origin server
- CDN edge
- Client player, throughput aur buffer dekh ke
- Transcoding service
@answer 3
@explain Server sirf manifest aur saari renditions ke segments deta hai. Player apne network aur buffer ke hisaab se chunta hai, isse server stateless aur caching simple rehti hai.
:::

::: quiz
@q Transcoding ke liye video ko chunks mein todte waqt boundaries kahan honi chahiye?
@options
- Har exact 1 MB pe
- GOP / keyframe boundaries pe
- Random positions pe
- Sirf audio silence pe
@answer 2
@explain Encoded video keyframes se decode hota hai. GOP-aligned chunks independently encode aur baad mein bina glitch ke jud sakte hain.
:::

::: quiz
@q CMAF ka main fayda kya hai?
@options
- Video ko encrypt karta hai
- Same media segments HLS aur DASH dono ke liye use ho sakte hain
- Live streaming ki latency zero kar deta hai
- AV1 ko H.264 mein convert karta hai
@answer 2
@explain CMAF common fMP4 segment format hai. Do protocols ke liye segments duplicate nahi karne padte, sirf manifests alag; storage aur CDN cache dono bachte hain.
:::

::: quiz
@q Netflix apne naye show ke release pe ISP traffic spike ko kaise handle karta hai?
@options
- Release ke waqt origin servers badha ke
- Off-peak hours mein Open Connect appliances (ISPs ke andar) pe content proactively fill karke
- Sab users ko 240p de ke
- Release ko regions mein stagger karke hi
@answer 2
@explain Curated catalog pehle se pata hota hai, toh popular content ko raat mein ISP-embedded caches pe push kar dete hain. Peak pe traffic local serve hota hai.
:::

::: quiz
@q Ek video viral hua aur view counter DB row pe lock contention aa gaya. Sahi redesign kya hai?
@options
- Row pe optimistic locking
- Bada DB server
- Playback events → Kafka → stream aggregation → counter store mein batched increments
- View count dikhana band karo
@answer 3
@explain Per-view row update scale nahi karta. Events ko aggregate karke batch increments karo; fraud filtering bhi isi stage pe hoti hai, aur display approximate ho sakta hai.
:::

::: quiz
@q Re-encode ke baad purane segments CDN pe atke na rahein, iska sabse simple tareeka?
@options
- Har segment ka TTL 1 second
- Segment URLs mein version/hash rakho, naye encode ke naye URLs
- Har deploy pe poora CDN purge
- CDN use mat karo
@answer 2
@explain Immutable, versioned URLs ke saath lambi TTL safe hai aur invalidation ki zaroorat hi nahi padti. Manifest naye URLs ki taraf point karta hai.
:::
