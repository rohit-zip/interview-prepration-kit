# Networking II: HTTP/1.1 vs 2 vs 3, DNS, typing a URL

[misc-08](#/topic/misc-08) mein TCP, UDP aur TLS ka neeche wala level dekha. Ab uske upar: HTTP ke teen versions kaise kaam karte hain aur kyun aaye, DNS ka poora safar, aur interview ka sabse famous sawaal "browser mein URL type karke Enter dabaya, ab kya hota hai?". [hld-01](#/topic/hld-01) mein in sab ka short version hai; yahan wire format tak jaayenge. Chapter mein: HTTP/1.1 ki framing (Content-Length vs chunked), caching headers aur 304 (manual clock wala simulation), HTTP/2 ke frames aur streams, HPACK (RFC ke test vectors se match karta hua encoder), priorities, Rapid Reset aur MadeYouReset, ek lost packet ka asar HTTP/1.1 vs 2 vs 3 pe (simulation), QUIC aur HTTP/3, Java `HttpClient` ka HTTP/3, DNS ka hierarchy, record types, caching aur JVM DNS cache, ek asli DNS packet banana aur parse karna, URL walkthrough, aur proxies + `X-Forwarded-For`. Saare `java run` examples JDK 25 pe chalaye gaye hain.

## HTTP/1.1: text protocol, ek connection pe ek request

### Request aur response wire pe

HTTP/1.1 plain text hai: ek request line, headers (har line `Name: value`, `\r\n` se khatam), ek khaali line, phir optional body.

```http
GET /products?page=2 HTTP/1.1
Host: shop.example.com
Accept: application/json
Accept-Encoding: gzip, br, zstd
If-None-Match: "v1"
Connection: keep-alive
```

- **`Host` header HTTP/1.1 mein mandatory hai.** Isi se ek IP pe hazaaron sites (virtual hosting) chalti hain; HTTP/1.0 mein ye nahi tha. TLS mein yahi kaam SNI karta hai ([misc-08](#/topic/misc-08)), HTTP/2 aur 3 mein `:authority` pseudo-header.
- **Persistent connections default hain**: response ke baad connection khula rehta hai, jab tak koi side `Connection: close` na bole ya idle timeout na ho.

### Body ki framing: Content-Length vs chunked

TCP byte stream hai, toh receiver ko pata hona chahiye ki body kahan khatam hui, warna agla response kahan se shuru hoga? Do tareeke:

1. **`Content-Length: 17`**: body exactly 17 bytes ki hai. Server ko poora size pehle pata hona chahiye.
2. **`Transfer-Encoding: chunked`**: body tukdon mein aati hai, har tukde se pehle uska size **hex** mein, aur aakhir mein size `0` ka chunk. Streaming responses ke liye (size pehle se pata nahi), jaise Spring ka `StreamingResponseBody` ya ek bada report jo bante bante bheja jaaye.

```http
HTTP/1.1 200 OK
Content-Type: application/json
Transfer-Encoding: chunked
Cache-Control: max-age=60
ETag: "v1"

a
{"items":[
7
1,2,3]}
0

```

`a` = 10 bytes (`{"items":[`), `7` = 7 bytes (`1,2,3]}`), `0` = khatam. Kul body `{"items":[1,2,3]}`, 17 bytes. Chunked ke baad trailers bhi aa sakte hain (headers jo body ke baad pata chalein); gRPC isi idea ko HTTP/2 trailers mein `grpc-status` ke liye use karta hai.

::: warn
**Request smuggling**: agar front proxy aur backend body ki length alag tareeke se samjhein (ek `Content-Length` maane, doosra `Transfer-Encoding`), toh attacker ek request ke andar doosri request "smuggle" kar sakta hai jo kisi aur user ke connection pe chipak jaaye. Bachav: proxies aur servers updated rakho, dono headers wali ambiguous requests reject karo, aur proxy se backend tak HTTP/2 ya consistent parsing. Interview mein naam aur ek line ka idea kaafi hai.
:::

### Pipelining, head-of-line blocking aur 6 connections

Persistent connection pe bhi HTTP/1.1 mein **ek waqt mein ek hi request-response** chalta hai: request bhejo, poora response aane do, phir agli. **Pipelining** (bina response ka wait kiye teen requests ek saath bhej do) spec mein tha, par responses **usi order mein** aane zaroori the. Pehla response slow (ek bada image ya slow DB query) toh peeche wale tayyar hone ke bawajood atke: **HTTP-level head-of-line blocking**. Upar se buggy proxies pipelined requests ko galat handle karte the, toh browsers ne pipelining kabhi default on nahi ki.

Workaround jo browsers ne kiye:

- **Har origin ke liye ~6 parallel TCP connections** (Chrome, Firefox). 6 se zyada resources ho toh baaki queue mein.
- Developers ne hacks kiye: **domain sharding** (`static1.example.com`, `static2.example.com` taaki 12 ya 18 connections mil jaayein), CSS sprites, JS/CSS bundling, chhoti images ko inline karna.

Har connection ka apna TCP handshake, TLS handshake aur slow start ([misc-08](#/topic/misc-08)). Yahi cost HTTP/2 ki motivation hai, aur HTTP/2 mein ye saare hacks **ulta nuksaan** karte hain (Trap 1).

### Caching headers aur conditional requests

Sabse tez request woh hai jo network pe jaaye hi nahi. CDN wala view [hld-06](#/topic/hld-06) mein; yahan headers ka exact matlab:

| Header | Matlab |
|---|---|
| `Cache-Control: max-age=60` | 60 s tak **fresh**: cache bina server se pooche use kar sakta hai |
| `s-maxage=300` | Shared caches (CDN, proxy) ke liye alag max-age |
| `public` / `private` | `private` = sirf browser cache kare, CDN nahi (user-specific data) |
| `no-cache` | Store kar sakte ho, par **har use se pehle revalidate** karo (naam confusing hai) |
| `no-store` | Bilkul store mat karo (banking pages, secrets) |
| `immutable` | Fingerprinted assets (`app.3f9a1c.js`) jo kabhi nahi badlenge: revalidate bhi mat karo |
| `stale-while-revalidate=30` | Stale hone ke 30 s baad tak purana do, background mein revalidate karo |
| `ETag: "v1"` | Resource ke version ka identifier |
| `If-None-Match: "v1"` | Client: "mere paas v1 hai, badla ho toh hi body bhejo" |
| `304 Not Modified` | Server: "nahi badla, apni copy use karo" (body nahi, sirf headers) |
| `Last-Modified` / `If-Modified-Since` | Purana date-based version of ETag (1 s granularity) |
| `Vary: Accept-Encoding` | Cache key mein ye request header bhi shaamil karo (gzip vs br copy alag) |

Flow: **fresh** hai toh network nahi (DevTools mein `200 (from disk cache)` / `(from memory cache)`). **Stale** hai toh conditional request: badla nahi toh `304` (chhota response, body nahi), badla toh `200` + naya body. Neeche ek manual clock wala simulation: `max-age=60`, ETag version se bana hai, aur beech mein ek deploy resource badalta hai.

```java run
import java.util.*;

public class Main {
    // ---- the origin server: one resource, an ETag derived from its version ----
    static class Origin {
        String body = "{\"price\":499}";
        int version = 1;
        int requests = 0;

        String etag() { return "\"v" + version + "\""; }

        Response get(String ifNoneMatch) {
            requests++;
            if (etag().equals(ifNoneMatch)) return new Response(304, null, etag(), 60);   // no body
            return new Response(200, body, etag(), 60);                                  // Cache-Control: max-age=60
        }
    }

    record Response(int status, String body, String etag, int maxAge) {}

    // ---- a private browser-style cache entry ----
    static class Entry {
        String body; String etag; long storedAt; int maxAge;
        boolean fresh(long now) { return now - storedAt < maxAge; }
    }

    static Entry entry;          // a cache for a single URL is enough for the demo

    static String fetch(Origin origin, long now) {
        if (entry != null && entry.fresh(now)) {
            return "t=" + now + "s  200 (from cache, age " + (now - entry.storedAt) + "s, no network)  " + entry.body;
        }
        String conditional = entry == null ? null : entry.etag;        // stale: revalidate with If-None-Match
        Response r = origin.get(conditional);
        if (r.status() == 304) {
            entry.storedAt = now;                                       // still valid: refresh freshness only
            return "t=" + now + "s  304 Not Modified (If-None-Match " + conditional + ", 0 body bytes)  " + entry.body;
        }
        entry = new Entry();
        entry.body = r.body(); entry.etag = r.etag(); entry.storedAt = now; entry.maxAge = r.maxAge();
        return "t=" + now + "s  200 OK (" + (conditional == null ? "first visit" : "changed") + ", ETag " + r.etag() + ")  " + r.body();
    }

    public static void main(String[] args) {
        Origin origin = new Origin();
        System.out.println(fetch(origin, 0));
        System.out.println(fetch(origin, 30));
        System.out.println(fetch(origin, 59));
        System.out.println(fetch(origin, 75));
        System.out.println(fetch(origin, 100));
        origin.body = "{\"price\":449}";
        origin.version = 2;                                             // deploy changes the resource
        System.out.println(fetch(origin, 120));
        System.out.println(fetch(origin, 140));
        System.out.println(fetch(origin, 200));
        System.out.println("requests that reached the origin: " + origin.requests + " of 8");
    }
}
```

```output
t=0s  200 OK (first visit, ETag "v1")  {"price":499}
t=30s  200 (from cache, age 30s, no network)  {"price":499}
t=59s  200 (from cache, age 59s, no network)  {"price":499}
t=75s  304 Not Modified (If-None-Match "v1", 0 body bytes)  {"price":499}
t=100s  200 (from cache, age 25s, no network)  {"price":499}
t=120s  200 (from cache, age 45s, no network)  {"price":499}
t=140s  200 OK (changed, ETag "v2")  {"price":449}
t=200s  304 Not Modified (If-None-Match "v2", 0 body bytes)  {"price":449}
requests that reached the origin: 4 of 8
```

Ye output kya dikhata hai:

- t=30 aur t=59: fresh (age < 60), **koi network request nahi**. t=75 pe stale, toh `If-None-Match: "v1"` gaya aur `304` aaya: body dobara nahi aayi, aur freshness t=75 se phir 60 s ke liye shuru.
- t=120 pe origin pe price 449 ho chuka hai, par cache **purana 499** de raha hai (t=75 ke 304 ke baad abhi bhi fresh). Ye `max-age` ka trade-off hai: jitna lamba max-age, utna kam traffic aur utna zyada stale data. Isliye HTML/API ke liye chhota max-age (ya `no-cache`), aur fingerprinted JS/CSS ke liye `max-age=31536000, immutable` (naya version = naya URL).
- 8 page loads mein sirf 4 requests origin tak gayi, aur unme se 2 bina body ke `304`.

**Compression**: client `Accept-Encoding: gzip, br, zstd` bhejta hai, server ek choose karke `Content-Encoding: br` lagata hai aur `Vary: Accept-Encoding`. JSON/HTML/JS pe 70–90% size kam ho jaata hai; already compressed cheezein (JPEG, MP4) pe compression CPU ki barbaadi hai. Spring Boot mein `server.compression.enabled=true`, par production mein aksar ye kaam CDN/LB karta hai.

## HTTP/2: binary frames, streams, ek connection

HTTP/2 (RFC 9113) ne **semantics nahi badle** (methods, status codes, headers wahi), sirf wire format badla. Goal: ek TCP connection pe saari requests **parallel**, bina HTTP-level HOL blocking ke.

### Frames aur streams

Har cheez ek **frame** mein jaati hai, aur har frame ka 9-byte header hai:

```text
+-----------------------------------------------+
|                 Length (24)                   |
+---------------+---------------+---------------+
|   Type (8)    |   Flags (8)   |
+-+-------------+---------------+-------------------------------+
|R|                 Stream Identifier (31)                      |
+-+-------------------------------------------------------------+
|                   Frame Payload (Length bytes)                ...
```

- **Stream** = ek request-response pair, ek number ke saath. Client ke streams odd (1, 3, 5, ...), server ke even. Stream 0 = connection-level control.
- Ek connection pe kai streams ke frames **interleave** hote hain: stream 1 ka DATA, phir stream 3 ka HEADERS, phir stream 1 ka aur DATA. Receiver stream id se alag karta hai. Yahi **multiplexing** hai.
- Connection shuru hota hai ek fixed **preface** (`PRI * HTTP/2.0\r\n\r\nSM\r\n\r\n`) aur `SETTINGS` frame se. Browsers HTTP/2 sirf TLS pe karte hain, aur version TLS handshake ke **ALPN** (`h2`) se tay hota hai, extra RTT ke bina. Bina TLS wala `h2c` service-to-service (jaise gRPC inside a mesh) mein dikhta hai.

| Frame | Kaam |
|---|---|
| `HEADERS` | Request/response headers (HPACK compressed), naya stream kholta hai |
| `DATA` | Body |
| `SETTINGS` | Connection parameters: `MAX_CONCURRENT_STREAMS` (aksar ~100), `INITIAL_WINDOW_SIZE`, max frame size (default 16 KB) |
| `WINDOW_UPDATE` | Flow control credit (per stream aur per connection) |
| `RST_STREAM` | Ek stream cancel, connection chalta rahe (HTTP/1.1 mein cancel = poora connection band) |
| `PING` | Liveness + RTT measure |
| `GOAWAY` | "Naye streams mat kholo, main band ho raha hoon"; graceful shutdown/deploy ke liye |
| `PRIORITY_UPDATE` | RFC 9218 priorities (neeche) |
| `PUSH_PROMISE` | Server push (deprecated) |
| `CONTINUATION` | Bade header block ka baaki hissa |

### HPACK: header compression

HTTP/1.1 mein har request same headers (`User-Agent`, `Cookie`, `Accept`...) baar baar plain text mein bhejti hai, aksar 500–800 bytes. HTTP/2 ka **HPACK** (RFC 7541) teen tricks use karta hai:

1. **Static table**: 61 common headers ki fixed list. `:method: GET` index 2 hai, toh poora header **1 byte** (`0x82`) ban jaata hai.
2. **Dynamic table**: connection pe ek baar bheja gaya header (jaise `:authority: www.example.com` ya lamba `cookie`) dono sides yaad rakhti hain; agli baar sirf index jaata hai.
3. **Huffman coding** literal strings ke liye (is toy mein off).

Neeche ek mini HPACK encoder (static table ke kuch entries + dynamic table, Huffman ke bina) jo **RFC 7541 Appendix C.3** ke teen requests encode karta hai aur output ko RFC ke published bytes se match karta hai:

```java run
import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.*;

public class Main {
    // A few entries of the HPACK static table (RFC 7541 Appendix A); the real table has 61.
    static final String[][] STATIC = {
        null,
        {":authority", ""}, {":method", "GET"}, {":method", "POST"}, {":path", "/"},
        {":path", "/index.html"}, {":scheme", "http"}, {":scheme", "https"},
    };
    static final Map<String, Integer> STATIC_NAMES = Map.of(":authority", 1, "cache-control", 24);

    // Dynamic table: newest entry first, indices start right after the 61 static entries.
    static final Deque<String[]> dynamic = new ArrayDeque<>();

    static int find(String name, String value) {
        for (int i = 1; i < STATIC.length; i++)
            if (STATIC[i][0].equals(name) && STATIC[i][1].equals(value)) return i;
        int i = 62;
        for (String[] e : dynamic) {
            if (e[0].equals(name) && e[1].equals(value)) return i;
            i++;
        }
        return -1;
    }

    static void string(ByteArrayOutputStream out, String s) {   // no Huffman: H bit 0, 7-bit length (short strings)
        byte[] b = s.getBytes(StandardCharsets.US_ASCII);
        out.write(b.length);
        out.write(b, 0, b.length);
    }

    static byte[] encode(String[][] headers) {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        for (String[] h : headers) {
            int idx = find(h[0], h[1]);
            if (idx > 0) {
                out.write(0x80 | idx);                          // indexed field: 1 byte
            } else {
                Integer nameIdx = STATIC_NAMES.get(h[0]);
                out.write(0x40 | (nameIdx == null ? 0 : nameIdx)); // literal with incremental indexing
                if (nameIdx == null) string(out, h[0]);         // new name: send it as a string
                string(out, h[1]);
                dynamic.addFirst(h);                             // both sides now remember this field
            }
        }
        return out.toByteArray();
    }

    static String hex(byte[] b) { return HexFormat.of().formatHex(b); }

    static byte[] frameHeader(int length, int type, int flags, int streamId) {
        return new byte[] { (byte) (length >>> 16), (byte) (length >>> 8), (byte) length,
                            (byte) type, (byte) flags,
                            (byte) (streamId >>> 24), (byte) (streamId >>> 16), (byte) (streamId >>> 8), (byte) streamId };
    }

    public static void main(String[] args) {
        String[][] r1 = { {":method", "GET"}, {":scheme", "http"}, {":path", "/"}, {":authority", "www.example.com"} };
        String[][] r2 = { {":method", "GET"}, {":scheme", "http"}, {":path", "/"}, {":authority", "www.example.com"},
                          {"cache-control", "no-cache"} };
        String[][] r3 = { {":method", "GET"}, {":scheme", "https"}, {":path", "/index.html"},
                          {":authority", "www.example.com"}, {"custom-key", "custom-value"} };
        String[] expected = {   // RFC 7541 Appendix C.3.1, C.3.2, C.3.3
            "828684410f7777772e6578616d706c652e636f6d",
            "828684be58086e6f2d6361636865",
            "828785bf400a637573746f6d2d6b65790c637573746f6d2d76616c7565" };

        String[][][] requests = { r1, r2, r3 };
        for (int i = 0; i < 3; i++) {
            byte[] block = encode(requests[i]);
            System.out.printf("request %d: %2d bytes  %s  matches RFC: %b%n",
                    i + 1, block.length, hex(block), hex(block).equals(expected[i]));
        }
        System.out.println("dynamic table now: " + dynamic.stream().map(e -> e[0] + "=" + e[1]).toList());

        // HEADERS frame (type 0x1) on stream 1, flags END_STREAM (0x1) | END_HEADERS (0x4)
        System.out.println("HEADERS frame header for a 20-byte block on stream 1: " + hex(frameHeader(20, 0x1, 0x5, 1)));
    }
}
```

```output
request 1: 20 bytes  828684410f7777772e6578616d706c652e636f6d  matches RFC: true
request 2: 14 bytes  828684be58086e6f2d6361636865  matches RFC: true
request 3: 29 bytes  828785bf400a637573746f6d2d6b65790c637573746f6d2d76616c7565  matches RFC: true
dynamic table now: [custom-key=custom-value, cache-control=no-cache, :authority=www.example.com]
HEADERS frame header for a 20-byte block on stream 1: 000014010500000001
```

Ye output kya dikhata hai:

- Request 1: `82` = `:method GET` (static 2), `86` = `:scheme http` (static 6), `84` = `:path /` (static 4), phir `41 0f "www.example.com"`: literal value, name static index 1 (`:authority`), aur "dynamic table mein daal do". 
- Request 2 mein `:authority` ab **ek byte `be`** (dynamic index 62) hai. Plain text HTTP/1.1 mein ye `Host: www.example.com\r\n` = 23 bytes hota. Naya `cache-control: no-cache` table mein jaata hai aur `:authority` 63 pe khisak jaata hai, isliye request 3 mein woh `bf` hai.
- Teeno outputs RFC 7541 ke Appendix C.3 ke bytes se exact match: ye toy asli HPACK encoding karta hai. Frame header `000014 01 05 00000001` = length 20, type HEADERS, flags END_STREAM + END_HEADERS, stream 1.

Real duniya mein `cookie` aur `authorization` jaise bade headers dynamic table mein jaane se fayda bahut hota hai. Dynamic table **connection-scoped state** hai, isliye HPACK frames ka order matter karta hai; QUIC mein ye problem banti hai (QPACK neeche).

### Priorities, flow control aur server push

- **Priorities**: HTTP/2 ka original dependency-tree priority scheme itna complex tha ki zyada tar servers ne sahi implement hi nahi kiya; RFC 9113 ne use deprecate kar diya. Naya **RFC 9218 "Extensible Priorities"**: simple `priority: u=1, i` header (urgency 0–7, default 3; `i` = incremental, thoda thoda bhejna chalega) aur `PRIORITY_UPDATE` frame. HTTP/3 mein bhi yahi scheme hai. Browser CSS ko high urgency deta hai, images ko low.
- **Flow control**: TCP ke `rwnd` ki tarah, par per stream bhi aur per connection bhi (`WINDOW_UPDATE`, initial window 65,535 bytes). Taaki ek bada download baaki streams ka buffer na kha jaaye.
- **Server push**: server bina maange CSS/JS bhej de (`PUSH_PROMISE`). Theory mein achha, practice mein aksar already-cached cheezein bhi push hoti thi. Chrome ne 2022 mein hata diya aur baaki browsers ne bhi; replacement **`103 Early Hints`** (server final response se pehle bata de "ye CSS chahiye hogi, preload kar lo") aur `<link rel=preload>`.

### TCP-level HOL blocking abhi bhi hai

HTTP/2 ne HTTP-level HOL hata diya (streams independent), par saare streams **ek TCP connection** pe hain. TCP ko streams ka pata hi nahi; uske liye sab ek byte stream hai. Ek packet kho gaya toh uske baad ke **saare** bytes, chahe kisi bhi stream ke hon, retransmission tak buffer mein atke rehte hain ([misc-08](#/topic/misc-08) ka TCP HOL). Lossy mobile network pe HTTP/2 kabhi kabhi 6 connections wale HTTP/1.1 se bhi bura karta hai, kyunki HTTP/1.1 mein loss sirf ek connection ko rokta tha. HTTP/3 ka asli reason yahi hai. Neeche simulation: 12 responses, har ek 2 packets, response R2 ka pehla packet lost aur 4 ticks late aata hai. Teeno versions ko same bandwidth milti hai.

```java run
import java.util.*;
import java.util.function.Function;

public class Main {
    // One packet of one response. 'lane' = the TCP connection or the QUIC stream that orders it.
    record Packet(String resource, int sentAt, boolean lost) {}

    static final int RETRANSMIT_DELAY = 4;   // a lost packet arrives 4 ticks late (one RTO / RTT)

    // In-order delivery per lane: a packet is handed to the app only after every earlier packet of its lane.
    static Map<String, Integer> completion(List<Packet> packets, Function<Packet, String> lane) {
        Map<String, Integer> lastDeliveredInLane = new HashMap<>();
        Map<String, Integer> done = new TreeMap<>(Comparator.comparingInt((String r) -> Integer.parseInt(r.substring(1))));
        for (Packet p : packets) {                                   // packets are listed in send order
            int arrives = p.sentAt() + (p.lost() ? RETRANSMIT_DELAY : 0);
            int delivered = Math.max(arrives, lastDeliveredInLane.getOrDefault(lane.apply(p), 0));
            lastDeliveredInLane.put(lane.apply(p), delivered);
            done.merge(p.resource(), delivered, Math::max);
        }
        return done;
    }

    // HTTP/1.1: 6 connections, resource i on connection i % 6, one packet per connection per tick.
    static List<Packet> http1(String lostPacket) {
        List<Packet> list = new ArrayList<>();
        int[] tick = new int[6];
        for (int r = 1; r <= 12; r++) {
            for (int k = 1; k <= 2; k++) {
                int conn = (r - 1) % 6;
                String id = "R" + r + "#" + k;
                list.add(new Packet("R" + r, ++tick[conn], id.equals(lostPacket)));
            }
        }
        list.sort(Comparator.comparingInt(Packet::sentAt));
        return list;
    }

    // HTTP/2 and HTTP/3: all 12 responses interleaved on one connection, 6 packets per tick (same bandwidth).
    static List<Packet> multiplexed(String lostPacket) {
        List<Packet> list = new ArrayList<>();
        int slot = 0;
        for (int k = 1; k <= 2; k++) {
            for (int r = 1; r <= 12; r++) {
                String id = "R" + r + "#" + k;
                list.add(new Packet("R" + r, slot / 6 + 1, id.equals(lostPacket)));
                slot++;
            }
        }
        return list;
    }

    static int connOf(Packet p) { return (Integer.parseInt(p.resource().substring(1)) - 1) % 6; }

    public static void main(String[] args) {
        String lost = "R2#1";                                         // first packet of response R2 is dropped
        Map<String, Map<String, Integer>> base = new LinkedHashMap<>(), loss = new LinkedHashMap<>();
        for (String l : new String[] { "", lost }) {
            Map<String, Map<String, Integer>> target = l.isEmpty() ? base : loss;
            target.put("HTTP/1.1", completion(http1(l), p -> "conn" + connOf(p)));
            target.put("HTTP/2", completion(multiplexed(l), p -> "the one TCP connection"));
            target.put("HTTP/3", completion(multiplexed(l), p -> "stream " + p.resource()));
        }

        System.out.println("Completion tick per response (no loss -> with " + lost + " lost)");
        System.out.println("resp   HTTP/1.1 x6   HTTP/2 (TCP)   HTTP/3 (QUIC)");
        for (String r : base.get("HTTP/2").keySet()) {
            StringBuilder row = new StringBuilder(String.format("%-5s", r));
            for (String proto : base.keySet()) {
                int b = base.get(proto).get(r), w = loss.get(proto).get(r);
                row.append(String.format("  %-13s", b == w ? String.valueOf(b) : b + " -> " + w));
            }
            System.out.println(row.toString().stripTrailing());
        }
        for (String proto : base.keySet()) {
            long delayed = base.get(proto).keySet().stream()
                    .filter(r -> !base.get(proto).get(r).equals(loss.get(proto).get(r))).count();
            System.out.println(proto + ": " + delayed + " of 12 responses delayed by one lost packet");
        }
    }
}
```

```output
Completion tick per response (no loss -> with R2#1 lost)
resp   HTTP/1.1 x6   HTTP/2 (TCP)   HTTP/3 (QUIC)
R1     2              3 -> 5         3
R2     2 -> 5         3 -> 5         3 -> 5
R3     2              3 -> 5         3
R4     2              3 -> 5         3
R5     2              3 -> 5         3
R6     2              3 -> 5         3
R7     4              4 -> 5         4
R8     4 -> 5         4 -> 5         4
R9     4              4 -> 5         4
R10    4              4 -> 5         4
R11    4              4 -> 5         4
R12    4              4 -> 5         4
HTTP/1.1: 2 of 12 responses delayed by one lost packet
HTTP/2: 12 of 12 responses delayed by one lost packet
HTTP/3: 1 of 12 responses delayed by one lost packet
```

Ye output kya dikhata hai:

- **HTTP/1.1**: R2 aur R8 ek hi connection (conn 2) pe the. R2 ka packet kho gaya, toh R2 aur uske peeche queue mein khada R8 dono tick 5 tak ruke. Baaki 5 connections pe koi asar nahi.
- **HTTP/2**: sab ek TCP connection pe interleaved hain. R2#1 tick 1 pe kho gaya, toh TCP uske baad ka **koi bhi byte** app ko nahi deta jab tak retransmit na aaye: 12 ke 12 responses tick 5 tak atke, R1 bhi (R1 ka doosra packet R2#1 ke baad stream mein tha).
- **HTTP/3**: QUIC har stream ka order alag rakhta hai, toh sirf R2 ruka. Same ek connection, same bandwidth, par loss ka blast radius sirf ek stream.

### gRPC aur HTTP/2

gRPC HTTP/2 pe chalta hai: har RPC ek stream, request/response protobuf messages DATA frames mein length-prefixed (1 byte compressed flag + 4 byte length), aur status `grpc-status` **trailers** mein. Streaming RPCs (server, client, bidirectional) HTTP/2 streams ka natural use hain. Do practical baatein: (1) long-lived single connection ki wajah se L4 load balancer pe imbalance ([misc-08](#/topic/misc-08) ka interview box), (2) browsers trailers aur raw HTTP/2 frames expose nahi karte, isliye browser se gRPC-Web chahiye. REST vs gRPC ka design view [hld-02](#/topic/hld-02) mein.

### HTTP/2 ke DoS attacks: Rapid Reset aur MadeYouReset

Multiplexing ka ek side effect: ek connection pe server bahut saara kaam kar sakta hai, aur `MAX_CONCURRENT_STREAMS` hi limit hai. Do famous attacks isi limit ko bypass karte hain:

- **Rapid Reset (CVE-2023-44487, Oct 2023)**: client stream kholta hai (HEADERS) aur turant `RST_STREAM` bhej deta hai. Cancelled stream "concurrent" count mein nahi rehta, toh client ek connection pe lakhon requests per second shuru karwa sakta hai, aur server har ek ke liye backend kaam shuru kar deta hai. Record-size DDoS isi se hue the.
- **MadeYouReset (CVE-2025-8671, Aug 2025)**: client khud reset nahi bhejta; jaan-boojh ke **galat frames** bhejta hai (jaise zero increment wala `WINDOW_UPDATE`, ya closed stream pe DATA) jinki wajah se **server** stream reset karta hai. Protocol ke hisaab se stream band, par backend kaam chalta rehta hai. Rapid Reset ke "client resets count karo" wale mitigations isse nahi pakadte the. Tomcat (CVE-2025-48989), gRPC implementations aur kai servers affected the.

Java backend ke liye lesson: embedded Tomcat/Netty/Jetty ko patched version pe rakho (Spring Boot ke patch releases ye laate hain), aur edge pe (CDN/LB) HTTP/2 abuse protection. Interview mein: "HTTP/2 multiplexing se attacker ko ek connection pe bahut leverage milta hai; Rapid Reset aur MadeYouReset ne dikhaya ki stream limits ko reset ke through bypass kiya ja sakta hai."

## HTTP/3 aur QUIC

### QUIC kya hai

**QUIC** (RFC 9000) UDP ke upar ek naya transport hai jo userspace (browser, server library) mein chalta hai. HTTP/3 (RFC 9114) = HTTP semantics QUIC ke upar. QUIC woh sab deta hai jo TCP + TLS milke dete the, plus streams:

- **Streams transport level pe independent**: har stream ka apna ordering, toh ek stream ka loss doosre ko nahi rokta (upar ka simulation).
- **TLS 1.3 built in** (RFC 9001): TLS handshake messages QUIC ke `CRYPTO` frames mein jaate hain, aur TLS ki keys se QUIC packets encrypt hote hain. Packet numbers aur zyada tar header bhi encrypted hai; middleboxes sirf connection ID dekh paate hain. Plaintext QUIC hota hi nahi.
- **Handshake**: transport + crypto ek saath, toh naya connection **1 RTT** (TCP + TLS 1.3 = 2 RTT). Resumption pe **0-RTT**: request pehle packet mein hi (replay caveat wahi jo [misc-08](#/topic/misc-08) mein TLS 0-RTT ka tha: sirf idempotent requests).
- **Connection IDs aur migration**: TCP connection 4-tuple se bandha hai, toh phone Wi-Fi se mobile data pe gaya (IP badla) toh connection toot jaata hai aur naya handshake. QUIC connection ek **connection ID** se pehchana jaata hai; naye IP se packets aate hain, server path validate karta hai (`PATH_CHALLENGE`/`PATH_RESPONSE`) aur connection chalta rehta hai.
- **Loss recovery behtar**: har packet ka naya packet number (retransmit ka bhi), toh "ye ACK original ka hai ya retransmit ka" wali TCP ki ambiguity nahi; ACKs mein bahut saare ranges.
- **Userspace**: naye congestion control ya features ke liye OS kernel update ka wait nahi. Cost: kernel TCP ke muqable zyada CPU per byte (offloads kam), jo bade servers pe feel hota hai.

Handshake aur migration ek nazar mein:

```mermaid
sequenceDiagram
    participant C as Phone
    participant S as Server
    C->>S: Initial - ClientHello in CRYPTO frame, connection ID abc
    S->>C: Initial + Handshake - ServerHello, cert, Finished
    C->>S: Handshake Finished + HTTP/3 request (1 RTT total)
    S-->>C: Response on stream 0
    Note over C: Wi-Fi se mobile data, naya IP aur port
    C->>S: Request from new address, same connection ID abc
    S->>C: PATH_CHALLENGE
    C->>S: PATH_RESPONSE
    Note over C,S: Same connection chalta raha, naya handshake nahi
```

### QPACK kyun, HPACK kyun nahi

HPACK ka dynamic table har HEADERS frame ke **exact order** pe depend karta hai (insert hua, index khiska). TCP pe order guaranteed tha. QUIC mein streams independent hain, toh stream 5 ka header block stream 3 se pehle pahunch sakta hai, aur agar woh stream 3 ke inserted entry ko refer kare toh decoder atak jaayega, yaani HOL wapas. **QPACK** (RFC 9204) dynamic table updates ko alag **encoder/decoder unidirectional streams** pe bhejta hai, aur encoder decide kar sakta hai ki sirf acknowledged entries refer kare (blocking avoid) ya thoda block accept kare (better compression).

### HTTP/3 discovery aur fallback

Browser ko kaise pata ki server HTTP/3 bolta hai? Pehli request toh TCP pe hi jaati hai:

1. **`Alt-Svc` header**: server HTTP/2 response mein bolta hai `alt-svc: h3=":443"; ma=86400` ("UDP 443 pe HTTP/3 bhi hai, 1 din yaad rakhna"). Agli requests QUIC pe.
2. **HTTPS DNS record** (RFC 9460): DNS hi bata de `alpn="h3,h2"`, toh pehli request se HTTP/3 (DNS section mein example).

Agar network UDP block karta hai (bahut saare corporate firewalls UDP 443 rokte hain), QUIC handshake time out hoga. Isliye browsers **TCP aur QUIC race** karte hain ya QUIC fail hone pe TCP pe aa jaate hain aur yaad rakhte hain. Server ko hamesha HTTP/2 over TCP bhi serve karna padta hai (Trap 2).

**Adoption**: W3Techs ke hisaab se 2026 mein ~38–40% websites HTTP/3 support karti hain; bade CDNs pe ye ek toggle hai. Fayda sabse zyada lossy/mobile networks aur long-distance users ko milta hai; datacenter ke andar service-to-service calls mein (kam loss, chhota RTT) HTTP/2 ya HTTP/1.1 keep-alive aksar kaafi hai.

::: interview
"Kya hum apne internal microservices ke beech HTTP/3 use karein?" Model answer: "HTTP/3 ka fayda lossy, high-latency aur mobile networks pe hai: independent streams, 1-RTT/0-RTT setup, connection migration. Datacenter ke andar loss aur RTT bahut kam hain, connections long-lived pooled hain, toh handshake aur HOL ka gain chhota hai, jabki QUIC userspace mein zyada CPU leta hai aur tooling (load balancers, mesh, observability) TCP jitna mature nahi. Toh edge pe (users ke liye, CDN pe) HTTP/3 haan; andar HTTP/2 (gRPC) ya HTTP/1.1 keep-alive kaafi hai, jab tak measurement kuch aur na bole."
:::

### Java `HttpClient` aur HTTP/3

JDK 26 (JEP 517, March 2026) ne `java.net.http.HttpClient` mein HTTP/3 jod diya: **opt-in**, default version abhi bhi HTTP/2, client side only, aur HTTP/3 na chale toh HTTP/2 ya 1.1 pe fallback. JDK 25 LTS mein ye nahi hai (isliye neeche ka snippet compile-check nahi hota):

```java nocheck
// JDK 26+ (JEP 517). HTTP/3 is opt-in; without it the client keeps preferring HTTP/2.
HttpClient client = HttpClient.newBuilder()
        .version(HttpClient.Version.HTTP_3)                 // prefer HTTP/3, may fall back to HTTP/2 or 1.1
        .connectTimeout(Duration.ofSeconds(2))
        .build();

HttpRequest req = HttpRequest.newBuilder(URI.create("https://api.example.com/products"))
        // ANY (default): race/try QUIC directly; ALT_SVC: use HTTP/3 only after an Alt-Svc h3 hint;
        // HTTP_3_URI_ONLY: QUIC at this exact host:port or fail
        .setOption(HttpOption.H3_DISCOVERY, HttpOption.Http3DiscoveryMode.ALT_SVC)
        .build();

HttpResponse<String> resp = client.send(req, HttpResponse.BodyHandlers.ofString());
System.out.println(resp.version());                         // HTTP_3, or HTTP_2 / HTTP_1_1 after a fallback
```

Proxy configured ho toh HTTP/3 nahi chalta (client HTTP/2 ya 1.1 pe aa jaata hai; `HTTP_3_URI_ONLY` mein request fail hoti hai).

### HTTP/1.1 vs HTTP/2 vs HTTP/3

| | HTTP/1.1 | HTTP/2 | HTTP/3 |
|---|---|---|---|
| RFC | 9112 (originally 1997) | 9113 (originally 2015) | 9114 (2022) |
| Transport | TCP | TCP | QUIC over UDP |
| Encoding | Text | Binary frames | Binary frames (QUIC streams) |
| Parallel requests | Ek connection pe ek; ~6 connections per origin | Multiplexed streams, ek connection | Multiplexed, independent streams |
| HTTP-level HOL | Haan | Nahi | Nahi |
| Transport-level HOL | Per connection | **Haan, poore connection pe** | Nahi (sirf affected stream) |
| Header compression | Nahi | HPACK | QPACK |
| TLS | Optional | Browsers mein mandatory (ALPN `h2`) | Mandatory, built in (TLS 1.3) |
| New connection (to first request) | TCP 1 RTT + TLS 1 RTT | Same | 1 RTT; resumption 0-RTT |
| Network change | Connection toot-ta hai | Toot-ta hai | Connection migration (connection ID) |
| Server push | Nahi | Spec mein, browsers ne hata diya | Spec mein, practically unused |
| Discovery | Default | ALPN in TLS | `Alt-Svc` header / HTTPS DNS record |
| Middlebox issues | Kam | Kam | UDP block ho sakta hai, fallback chahiye |
| Domain sharding | Helpful | Harmful | Harmful |

::: interview
"HTTP/2 ne head-of-line blocking solve kiya ya nahi?" Model answer: "Aadha. HTTP/1.1 mein HTTP-level HOL tha: ek connection pe response order mein aate hain, toh slow response peeche walon ko rokta hai. HTTP/2 multiplexing se ye khatam hua, streams interleave hote hain. Par saare streams ek TCP connection pe hain, aur TCP ordered byte stream deta hai, toh ek lost packet sab streams ko retransmit tak rokta hai: transport-level HOL. Lossy networks pe ye HTTP/1.1 ke 6 connections se bhi bura ho sakta hai. HTTP/3 QUIC pe chalta hai jahan har stream ka order alag hai, toh loss sirf us stream ko rokta hai."
:::

## DNS deep dive

[hld-01](#/topic/hld-01) mein DNS ka flow aur record types ka short version hai. Yahan: kaun kya karta hai, wire format, caching ke kone, aur woh production bugs jo DNS se aate hain.

### Kaun kaun hai is kahaani mein

| Role | Kya karta hai | Example |
|---|---|---|
| **Stub resolver** | App/OS ke andar ka chhota client. Khud kuch dhoondhta nahi, bas recursive resolver se poochta hai ("RD = recursion desired") | glibc `getaddrinfo`, Java `InetAddress`, systemd-resolved, macOS mDNSResponder |
| **Recursive resolver** | Poori dhoondh karta hai: root → TLD → authoritative, aur results cache karta hai | ISP resolver, `1.1.1.1`, `8.8.8.8`, VPC resolver (`169.254.169.253` / VPC base + 2), Kubernetes CoreDNS (forwarder) |
| **Root servers** | Batate hain ki `.com` ke servers kaun hain | 13 naam (`a`–`m.root-servers.net`), anycast ke through duniya bhar mein sainkdon instances |
| **TLD servers** | Batate hain ki `example.com` ke authoritative servers kaun hain | `a.gtld-servers.net` (`.com`) |
| **Authoritative server** | Zone ka asli data rakhta hai, final jawab deta hai | Route 53, Cloudflare DNS, apna BIND |

### Iterative resolution step by step

Cache bilkul khaali hai aur tumne `www.example.com` ka A record maanga:

1. App → stub resolver → recursive resolver: "`www.example.com` A? (RD=1)".
2. Recursive → **root**: "`www.example.com`?". Root jawab nahi deta, **referral** deta hai: "`.com` ke NS ye hain" + unke IPs (glue).
3. Recursive → **`.com` TLD**: referral: "`example.com` ke NS `ns1.example.com`, `ns2.example.com`" + glue IPs.
4. Recursive → **authoritative** (`ns1.example.com`): asli jawab: "`www.example.com` CNAME `cdn.example.com`; `cdn.example.com` A `192.0.2.10`, `192.0.2.11`".
5. Recursive sab cache karta hai (har record apne TTL ke liye) aur stub ko jawab deta hai.

```mermaid
sequenceDiagram
    participant App as App (stub resolver)
    participant R as Recursive resolver
    participant Root as Root server
    participant TLD as .com TLD server
    participant Auth as ns1.example.com
    App->>R: www.example.com A? (RD=1)
    R->>Root: www.example.com A?
    Root-->>R: Referral - .com NS + glue
    R->>TLD: www.example.com A?
    TLD-->>R: Referral - example.com NS + glue
    R->>Auth: www.example.com A?
    Auth-->>R: CNAME cdn.example.com, A 192.0.2.10, 192.0.2.11 (aa)
    Note over R: Har record apne TTL tak cache
    R-->>App: Answers (ra)
```

Recursive resolver **iterative** queries karta hai (har server sirf referral deta hai, khud aage nahi poochta); client se recursive ki query **recursive** hai. Agli baar `.com` ke NS cache mein honge (TTL 2 din), toh root tak jaana hi nahi padega. Real duniya mein zyada tar lookups resolver ke cache se aate hain.

```bash
dig www.example.com A               # ask the configured resolver
dig +short www.example.com          # just the answers
dig @1.1.1.1 www.example.com AAAA   # ask a specific resolver
dig +trace www.example.com          # do the iteration yourself: root -> TLD -> authoritative
dig example.com HTTPS               # HTTPS/SVCB record (alpn, ech, ip hints)
dig -x 192.0.2.10                   # reverse lookup (PTR)
dig +norecurse @ns1.example.com www.example.com   # ask the authoritative server directly
```

`dig +trace` iteration khud karke dikhata hai (illustrative transcript; root aur `.com` servers asli hain, `example.com` ke nameservers aur addresses examples hain):

```text
$ dig +trace www.example.com

; <<>> DiG 9.20.x <<>> +trace www.example.com
;; global options: +cmd
.			518400	IN	NS	a.root-servers.net.
.			518400	IN	NS	b.root-servers.net.
;; (11 more root servers)
;; Received 525 bytes from 127.0.0.53#53(127.0.0.53) in 2 ms

com.			172800	IN	NS	a.gtld-servers.net.
com.			172800	IN	NS	b.gtld-servers.net.
;; (11 more .com servers)
;; Received 1170 bytes from 198.41.0.4#53(a.root-servers.net) in 24 ms

example.com.		172800	IN	NS	ns1.example.com.
example.com.		172800	IN	NS	ns2.example.com.
;; Received 196 bytes from 192.5.6.30#53(a.gtld-servers.net) in 31 ms

www.example.com.	3600	IN	CNAME	cdn.example.com.
cdn.example.com.	60	IN	A	192.0.2.10
cdn.example.com.	60	IN	A	192.0.2.11
;; Received 94 bytes from 203.0.113.53#53(ns1.example.com) in 18 ms
```

Normal `dig` ka output padhna bhi aana chahiye:

```text
$ dig www.example.com

;; ->>HEADER<<- opcode: QUERY, status: NOERROR, id: 6699
;; flags: qr rd ra; QUERY: 1, ANSWER: 3, AUTHORITY: 0, ADDITIONAL: 1

;; QUESTION SECTION:
;www.example.com.		IN	A

;; ANSWER SECTION:
www.example.com.	2917	IN	CNAME	cdn.example.com.
cdn.example.com.	37	IN	A	192.0.2.10
cdn.example.com.	37	IN	A	192.0.2.11

;; Query time: 1 msec
;; SERVER: 127.0.0.53#53(127.0.0.53) (UDP)
```

- TTL `2917` aur `37`: ye resolver ke cache se aaya hai, TTL **count down** ho raha hai (original 3600 aur 60). Query time 1 ms = cache hit.
- `flags: qr rd ra` = response, recursion desired, recursion available. Authoritative server se seedha poochoge toh `aa` (authoritative answer) flag dikhega.
- `status: NXDOMAIN` = naam exist hi nahi karta; `NOERROR` + 0 answers (NODATA) = naam hai par ye type nahi; `SERVFAIL` = resolver ko jawab nahi mila (DNSSEC fail, authoritative down).

### Caching, TTL aur negative caching

- Har record ka **TTL** (seconds) batata hai ki use kitni der cache kar sakte ho. Caches har layer pe hain: browser (Chrome ka apna), OS, recursive resolver, aur app (JVM, connection pools).
- **Negative caching** (RFC 2308): "ye naam nahi hai" (NXDOMAIN) bhi cache hota hai, zone ke SOA record ke TTL/minimum field ke hisaab se. Naya subdomain banane se pehle kisi ne use query kar liya toh kuch der tak NXDOMAIN cached rahega.
- **TTL trade-off**: lamba TTL = kam queries, tez lookups, DNS provider down hone pe bhi cached answers chalte rehte hain; chhota TTL = IP badalne/failover pe jaldi asar, par zyada queries aur latency. Aam values: stable records 300–3600 s, failover/load-balancing records 30–60 s.
- Kuch resolvers TTL ko clamp karte hain (minimum ya maximum), aur clients cache "forever" kar sakte hain (JVM section). Isliye DNS-based failover kabhi instant nahi hota.

### Record types jo aane chahiye

| Type | Kaam | Note |
|---|---|---|
| `A` / `AAAA` | Naam → IPv4 / IPv6 | Kai A records = simple round robin |
| `CNAME` | Naam → doosra naam (alias) | Us naam pe aur koi record nahi ho sakta, isliye **zone apex pe CNAME nahi** |
| `ALIAS` / `ANAME` / Route 53 **alias** | Apex pe CNAME jaisa behaviour (provider server side resolve karke A/AAAA deta hai) | Standard nahi, provider feature |
| `NS` | Zone ke authoritative servers | Delegation |
| `SOA` | Zone ka metadata: primary NS, serial, refresh/retry/expire, negative TTL | Har zone mein ek |
| `MX` | Mail servers, priority ke saath | |
| `TXT` | Free text: SPF, DKIM, DMARC, domain ownership verification (ACME DNS-01) | |
| `SRV` | `_service._proto.name` → priority, weight, port, target | Service discovery (Kubernetes named ports, SIP, XMPP) |
| `CAA` | Kaun se CAs is domain ke certs issue kar sakte hain | CA issue karne se pehle check karta hai |
| `PTR` | IP → naam (reverse DNS) | Mail servers, logs |
| `HTTPS` / `SVCB` | Service binding (RFC 9460): ALPN (`h3`, `h2`), port, IP hints, **ECH config** | Pehli request se HTTP/3, ECH; alias mode apex pe bhi chalta hai |

**Apex pe CNAME kyun nahi?** Zone apex (`example.com`) pe `SOA` aur `NS` records hona zaroori hai, aur CNAME ka rule hai ki jis naam pe CNAME ho, us pe koi aur record nahi ho sakta. Isliye `example.com → my-alb-123.us-east-1.elb.amazonaws.com` CNAME se nahi hota; Route 53 alias record ya provider ka ALIAS/"CNAME flattening" use karo (Trap 3).

```text
$ dig +short example.com HTTPS
1 . alpn="h3,h2" ipv4hint=192.0.2.10,192.0.2.11 ech=AEX+DQBBpQAgACB/...
```

`1 .` = priority 1, target "same name"; `alpn="h3,h2"` = HTTP/3 aur HTTP/2 dono, toh browser pehli request se QUIC try kar sakta hai; `ech=` = Encrypted Client Hello ki public config ([misc-08](#/topic/misc-08)).

### UDP, TCP, EDNS aur encrypted DNS

- DNS normally **UDP port 53** pe hai: ek packet sawaal, ek packet jawab, koi handshake nahi.
- Classic limit 512 bytes thi. **EDNS(0)** se client bada buffer advertise karta hai (aaj ~1232 bytes recommended, taaki fragmentation na ho). Jawab phir bhi bada ho (bahut saare records, DNSSEC signatures) toh server **TC (truncated)** flag lagata hai aur client **TCP pe retry** karta hai. Zone transfers (AXFR) TCP pe hote hain. Matlab firewall pe TCP 53 band karna galti hai.
- Plain DNS **unencrypted** hai: beech wala dekh bhi sakta hai aur spoof bhi. Encrypted options: **DoT** (DNS over TLS, port 853), **DoH** (DNS over HTTPS, RFC 8484, port 443, normal HTTPS traffic jaisa dikhta hai), **DoQ** (over QUIC). Browsers DoH support karte hain. **DNSSEC** alag cheez hai: answers ko sign karta hai (authenticity), encrypt nahi karta.

### DNS-based routing aur failover

- **GeoDNS / latency-based routing**: authoritative server poochne wale resolver ki location (ya EDNS Client Subnet) dekh ke nazdeeki region ka IP deta hai. Route 53 ek line mein: simple, weighted, latency-based, geolocation, geoproximity, failover (health checks ke saath) aur multivalue routing policies deta hai.
- **DNS failover**: health check fail → DNS answer doosre region ka IP. Asar tabhi jab caches expire hon, toh TTL 30–60 s rakhte hain, aur phir bhi kuch clients purana IP pakde rehte hain. Seconds wala failover chahiye toh anycast ya global load balancer (ek stable IP) better hai.
- **Migration playbook**: IP badalna hai aur current TTL 86400 (1 din) hai? **Pehle** TTL 60 karo, purane TTL (1 din) ke expire hone ka wait karo, phir IP badlo, sab theek ho toh TTL wapas badhao (Trap 4).
- **Happy Eyeballs** (RFC 8305): client A aur AAAA dono maangta hai, IPv6 ko thodi head start deke dono pe connect race karta hai, jo pehle connect ho woh jeetta hai. Toota hua IPv6 path users ko dheere nahi karta.

::: interview
"DNS-based failover mein TTL 60 rakha, phir bhi kuch users ko 10–15 minute lage. Kyun?" Model answer: "TTL sirf ek hint hai jo har cache layer ko maanna chahiye. Recursive resolvers kabhi minimum TTL clamp karte hain, browsers aur OS apna cache rakhte hain, JVM jaise runtimes ka apna DNS cache hai, aur sabse bada: already-open connections (keep-alive, pools) DNS dobara poochte hi nahi, woh purane IP pe chalte rehte hain jab tak band na hon. Isliye seconds-level failover ke liye DNS akela kaafi nahi; anycast ya ek global load balancer ka stable IP better hai, aur clients pe connection max lifetime finite rakho."
:::

### JVM DNS cache: ek production pitfall

Java `InetAddress` apna cache rakhta hai, `java.security` properties se controlled:

| Property | Default | Matlab |
|---|---|---|
| `networkaddress.cache.ttl` | 30 s (jab koi security manager na ho) | Successful lookups kitni der cache. `-1` = forever |
| `networkaddress.cache.negative.ttl` | 10 s | Failed lookups kitni der cache |

Purane setups mein security manager hone pe default **forever** tha, aur kai apps ne "performance" ke liye `-1` set kar diya. Tab DNS failover ke baad bhi JVM purane IP pe jaati rehti hai jab tak restart na ho. JDK 24 se security manager permanently disabled hai, toh aaj default 30 s hai, par explicit setting check karo. Isse bhi bada issue: **DNS sirf naye connections pe asar karta hai**. Connection pool (HikariCP, HTTP client pool, Kafka/Redis clients) ke khule connections purane IP pe hi rehte hain jab tak band na hon. Fix: pool ka `maxLifetime` / connection TTL finite rakho (minutes mein), taaki naye connections naya DNS answer lein.

```java
import java.net.InetAddress;
import java.security.Security;

public class DnsCacheConfig {
    public static void main(String[] args) throws Exception {
        // Must run before the first lookup (or set it in $JAVA_HOME/conf/security/java.security)
        Security.setProperty("networkaddress.cache.ttl", "30");          // positive answers: 30 s
        Security.setProperty("networkaddress.cache.negative.ttl", "5");  // NXDOMAIN and friends: 5 s
        for (InetAddress a : InetAddress.getAllByName("example.com")) {
            System.out.println(a.getHostAddress());
        }
    }
}
```

### Ek asli DNS packet: banana aur padhna

DNS ka wire format (RFC 1035) chhota aur seedha hai: 12-byte header (id, flags, 4 counts), phir question (`QNAME` labels: har label ke aage uski length, aakhir mein `0`; phir `QTYPE`, `QCLASS`), phir answers. Answers mein naam baar baar repeat na hon, isliye **compression pointer**: jis byte ke top 2 bits `11` hon, woh "naam yahan se padho" ka 14-bit offset hai. Neeche program `www.example.com` A ka query packet banata hai (fixed transaction id `0x1a2b`) aur hex dump karta hai, phir ek hard-coded response packet (CNAME + do A records) parse karta hai, har pointer follow karte hue:

```java run
import java.io.ByteArrayOutputStream;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.util.*;

public class Main {
    // ---------- building a query (RFC 1035 section 4) ----------
    static byte[] query(int id, String name, int qtype) {
        ByteBuffer b = ByteBuffer.allocate(512);
        b.putShort((short) id);          // ID: echoed back in the response
        b.putShort((short) 0x0100);      // flags: QR=0 (query), OPCODE=0, RD=1 (please recurse)
        b.putShort((short) 1);           // QDCOUNT
        b.putShort((short) 0);           // ANCOUNT
        b.putShort((short) 0);           // NSCOUNT
        b.putShort((short) 0);           // ARCOUNT
        for (String label : name.split("\\.")) {      // QNAME = length-prefixed labels, ends with 0
            byte[] l = label.getBytes(StandardCharsets.US_ASCII);
            b.put((byte) l.length).put(l);
        }
        b.put((byte) 0);
        b.putShort((short) qtype);       // QTYPE: 1 = A
        b.putShort((short) 1);           // QCLASS: 1 = IN
        return Arrays.copyOf(b.array(), b.position());
    }

    static void dump(byte[] p) {
        for (int i = 0; i < p.length; i += 16) {
            StringBuilder sb = new StringBuilder(String.format("%04x ", i));
            for (int j = i; j < Math.min(i + 16, p.length); j++) sb.append(String.format(" %02x", p[j] & 0xff));
            System.out.println(sb);
        }
    }

    // ---------- parsing, including compression pointers (two top bits 11 = pointer) ----------
    static int pos;   // read cursor

    static String readName(byte[] p, int at, List<Integer> jumps) {
        StringBuilder sb = new StringBuilder();
        int i = at;
        boolean jumped = false;
        while (true) {
            int len = p[i] & 0xff;
            if ((len & 0xc0) == 0xc0) {                          // pointer: 14-bit offset from packet start
                int target = ((len & 0x3f) << 8) | (p[i + 1] & 0xff);
                jumps.add(target);
                if (!jumped) pos = i + 2;
                jumped = true;
                i = target;
                continue;
            }
            if (len == 0) { if (!jumped) pos = i + 1; break; }
            if (sb.length() > 0) sb.append('.');
            sb.append(new String(p, i + 1, len, StandardCharsets.US_ASCII));
            i += len + 1;
        }
        return sb.toString();
    }

    static int u16(byte[] p) { int v = ((p[pos] & 0xff) << 8) | (p[pos + 1] & 0xff); pos += 2; return v; }
    static long u32(byte[] p) { long v = ((long) u16(p) << 16) | u16(p); return v; }

    static String type(int t) { return switch (t) { case 1 -> "A"; case 5 -> "CNAME"; case 28 -> "AAAA"; default -> "TYPE" + t; }; }

    public static void main(String[] args) {
        byte[] q = query(0x1a2b, "www.example.com", 1);
        System.out.println("query: " + q.length + " bytes");
        dump(q);

        // A canned response to that query: www.example.com CNAME cdn.example.com, cdn.example.com A x2
        ByteArrayOutputStream r = new ByteArrayOutputStream();
        r.writeBytes(new byte[] { 0x1a, 0x2b, (byte) 0x81, (byte) 0x80, 0, 1, 0, 3, 0, 0, 0, 0 }); // QR RD RA, 3 answers
        r.writeBytes(Arrays.copyOfRange(q, 12, q.length));                       // question echoed (offset 12)
        int cnameRdataAt = r.size() + 12;                                        // where "cdn" will start
        r.writeBytes(new byte[] { (byte) 0xc0, 0x0c, 0, 5, 0, 1, 0, 0, 0x0e, 0x10, 0, 6,  // name -> offset 12, CNAME, TTL 3600
                                  3, 'c', 'd', 'n', (byte) 0xc0, 0x10 });          // "cdn" + pointer to "example.com" (16)
        for (int last : new int[] { 10, 11 }) {
            r.writeBytes(new byte[] { (byte) 0xc0, (byte) cnameRdataAt, 0, 1, 0, 1, 0, 0, 0, 60, 0, 4,  // A, TTL 60
                                      (byte) 192, 0, 2, (byte) last });
        }
        byte[] p = r.toByteArray();
        System.out.println("response: " + p.length + " bytes");

        pos = 0;
        int id = u16(p), flags = u16(p), qd = u16(p), an = u16(p);
        pos = 12;
        String qname = readName(p, pos, new ArrayList<>());
        pos += 4;                                                                // skip QTYPE + QCLASS
        System.out.printf("id=0x%04x qr=%d rd=%d ra=%d rcode=%d questions=%d answers=%d question=%s%n",
                id, flags >> 15, (flags >> 8) & 1, (flags >> 7) & 1, flags & 0xf, qd, an, qname);

        for (int i = 0; i < an; i++) {
            List<Integer> jumps = new ArrayList<>();
            String name = readName(p, pos, jumps);
            int t = u16(p);
            u16(p);                                                              // class IN
            long ttl = u32(p);
            int rdlen = u16(p);
            String data;
            if (t == 1) {
                data = (p[pos] & 0xff) + "." + (p[pos + 1] & 0xff) + "." + (p[pos + 2] & 0xff) + "." + (p[pos + 3] & 0xff);
                pos += rdlen;
            } else {
                int end = pos + rdlen;
                data = readName(p, pos, jumps);
                pos = end;
            }
            System.out.printf("  %-16s %-5s ttl=%-5d %-16s pointers followed to offsets %s%n", name, type(t), ttl, data, jumps);
        }
    }
}
```

```output
query: 33 bytes
0000  1a 2b 01 00 00 01 00 00 00 00 00 00 03 77 77 77
0010  07 65 78 61 6d 70 6c 65 03 63 6f 6d 00 00 01 00
0020  01
response: 83 bytes
id=0x1a2b qr=1 rd=1 ra=1 rcode=0 questions=1 answers=3 question=www.example.com
  www.example.com  CNAME ttl=3600  cdn.example.com  pointers followed to offsets [12, 16]
  cdn.example.com  A     ttl=60    192.0.2.10       pointers followed to offsets [45, 16]
  cdn.example.com  A     ttl=60    192.0.2.11       pointers followed to offsets [45, 16]
```

Ye output kya dikhata hai:

- **Query, byte by byte**: `1a 2b` id, `01 00` flags (sirf RD bit), `00 01` ek question, baaki counts 0. Phir `03 77 77 77` = length 3 + "www", `07` + "example", `03` + "com", `00` = root. `00 01` = type A, `00 01` = class IN. Kul 33 bytes: ek UDP packet mein aaram se.
- Response ka header `81 80` = QR (response), RD, RA (resolver recursion karta hai), RCODE 0 (NOERROR).
- **Pointers**: CNAME record ka naam `c0 0c` = offset 12 (question ka `www.example.com`). CNAME ka data `03 "cdn"` + `c0 10` = offset 16, jahan question ke andar "example.com" shuru hota hai, yaani pointer naam ke **beech** mein bhi ja sakta hai. A records ka naam offset 45 pe point karta hai (CNAME ke data ka "cdn"), jo khud aage offset 16 pe point karta hai: pointer ke andar pointer. Compression ke bina har answer mein poora naam dobara likhna padta.
- Response 83 bytes ka hai; `dig +trace` wale transcript mein yahi jawab 94 bytes dikha, kyunki `dig` EDNS bhejta hai aur jawab mein 11-byte OPT record bhi aata hai.

Ye packet sach mein kisi resolver ko UDP port 53 pe bheja ja sakta hai (`DatagramSocket` se, [misc-08](#/topic/misc-08) jaisa); yahan network ke bina deterministic output ke liye canned response use kiya.

## Proxies: forward, reverse aur client ka asli IP

| | Forward proxy | Reverse proxy |
|---|---|---|
| Kiski taraf se | **Client** ki taraf se (client ko pata hai) | **Server** ki taraf se (client ko lagta hai yahi server hai) |
| Use | Corporate egress, content filtering, caching, anonymity | Load balancing, TLS termination, caching, compression, WAF, routing |
| Examples | Squid, corporate proxy (`HTTPS_PROXY`), Zscaler-type cloud proxy | Nginx, Envoy, HAProxy, AWS ALB, CDN edge, Spring Cloud Gateway |
| HTTPS | `CONNECT host:443` tunnel (proxy encrypted bytes aage badhata hai), ya TLS inspection (proxy ka root CA client pe install) | TLS terminate karta hai |

L4 vs L7 load balancing ka farak [misc-08](#/topic/misc-08) aur [hld-05](#/topic/hld-05) mein. Reverse proxy ke peeche app ko ek problem hoti hai: TCP connection proxy se aata hai, toh `request.getRemoteAddr()` proxy ka IP deta hai, user ka nahi. Isliye proxies headers jodte hain:

```http
X-Forwarded-For: 203.0.113.7, 198.51.100.4
X-Forwarded-Proto: https
X-Forwarded-Host: shop.example.com
Forwarded: for=203.0.113.7;proto=https;host=shop.example.com
```

- `X-Forwarded-For` ek **list** hai: har proxy apne se pehle wale ka IP **end mein** jodta hai. Left-most = original client (jo client ne kaha), right-most = tumhare sabse nazdeeki proxy ne jo dekha. `Forwarded` (RFC 7239) standard version hai.
- **Spoofing**: client khud `X-Forwarded-For: 1.2.3.4` bhej sakta hai, aur tumhara proxy uske aage jod dega. Toh rate limiting ya IP allowlist ke liye left-most IP pe bharosa mat karo. Sahi tareeka: sirf apne **trusted proxies** ke jode hue entries maano, right se ginti karke (jitne proxies tumhare hain utne hops).
- Spring Boot: `server.forward-headers-strategy=native` (Tomcat ka `RemoteIpValve`, trusted internal proxies ke saath) ya `framework` (Spring ka `ForwardedHeaderFilter`). Iske baad `request.getRemoteAddr()`, `isSecure()` aur generated redirect URLs (`https://...`) sahi aate hain. Isko na karo toh classic bug: app ko lagta hai request `http` pe aayi aur woh `http://` pe redirect karta hai.

**CORS preflight** ek line mein: browser cross-origin "non-simple" request (jaise `PUT`, ya `Content-Type: application/json`, ya custom header) se pehle `OPTIONS` request bhejta hai `Origin` aur `Access-Control-Request-Method` ke saath; server `Access-Control-Allow-Origin/Methods/Headers` (aur `Max-Age`) se permission deta hai. CORS **browser** enforce karta hai, server ko protect nahi karta (curl ko koi farak nahi). Detail [js-11](#/topic/js-11) mein.

## "URL type karke Enter dabaya": SDE-2 depth pe

[hld-01](#/topic/hld-01) ka 12-step version yaad hai. SDE-2 interview mein expectation hai ki tum har step ke andar ka mechanism bata sako aur interviewer ke interest ke hisaab se zoom in karo. Tum `https://shop.example.com/products` type karke Enter dabate ho:

```mermaid
sequenceDiagram
    participant B as Browser
    participant R as Recursive resolver
    participant E as CDN edge
    participant L as Load balancer
    participant A as App (Spring)
    participant D as Redis / DB
    B->>B: Parse URL, HSTS check, HTTP cache check
    B->>R: DNS A/AAAA/HTTPS for shop.example.com
    R-->>B: IPs + alpn h3,h2 (from cache or iteration)
    B->>E: QUIC handshake, or TCP + TLS 1.3 (SNI, ALPN)
    B->>E: GET /products (HTTP/3 or HTTP/2)
    E->>E: Cache lookup, miss
    E->>L: Forward over a pooled connection
    L->>A: Pick a healthy instance, add X-Forwarded-For
    A->>D: Cache-aside lookup, then DB query on miss
    D-->>A: Rows
    A-->>L: 200 + JSON or HTML + Cache-Control
    L-->>E: Response
    E-->>B: Response (stored at edge if cacheable)
    B->>B: Parse HTML, DOM + CSSOM, layout, paint, composite
    B->>E: CSS, JS, images on the same connection
```

**1. URL parse aur pehle checks (browser, 0 network)**
- Omnibox decide karta hai ki ye URL hai ya search query. Scheme, host, port (default 443), path alag hote hain; host IDN ho toh punycode.
- **HSTS**: agar domain HSTS preload list mein hai ya pehle `Strict-Transport-Security` header mil chuka hai, toh `http://` likhne pe bhi browser khud `https://` use karta hai (insecure redirect hop aur SSL-stripping attack dono bachte hain).
- Service worker registered hai toh request pehle usse jaati hai. Phir **HTTP cache**: fresh copy hai toh network ki zaroorat hi nahi.

**2. DNS (0 se ~100 ms)**
- Browser ka DNS cache → OS cache (`/etc/hosts` bhi) → recursive resolver (cache ya root → TLD → authoritative). DoH configured ho toh ye HTTPS pe.
- A, AAAA aur HTTPS records parallel. HTTPS record mein `alpn="h3"` mila toh seedha QUIC try. Happy Eyeballs IPv6/IPv4 race karta hai.

**3. Connection (1–2 RTT)**
- **TCP**: SYN, SYN-ACK, ACK ([misc-08](#/topic/misc-08)). Phir **TLS 1.3**: ClientHello (SNI `shop.example.com`, ALPN `h2,http/1.1`, key share) → server ka certificate chain verify (SAN match, expiry, chain to root) → keys ready. Total 2 RTT.
- **QUIC**: transport + TLS ek saath, 1 RTT; resumption pe 0-RTT.
- Pehle se khula connection (same origin, ya HTTP/2 connection coalescing ke saath same cert wala doosra subdomain) ho toh ye poora step skip.

**4. HTTP request**
- `GET /products` + headers: `:authority`, `cookie`, `accept`, `accept-encoding`, `user-agent`, aur agar purani copy hai toh `if-none-match`. HTTP/2/3 mein HPACK/QPACK compressed.

**5. Edge aur server side ka safar**
- **CDN edge** (anycast IP se nazdeeki PoP): TLS yahan terminate, cache key match hua toh yahin se jawab ([hld-06](#/topic/hld-06)). Miss pe origin ki taraf, pooled connection pe.
- **Load balancer** (ALB/Envoy): healthy instance chunna, `X-Forwarded-For`/`Proto` jodna, timeouts ([hld-05](#/topic/hld-05)). Beech mein API gateway ho toh auth, rate limit.
- **App server**: Tomcat ka connector connection accept karta hai, request ek worker thread (ya virtual thread) ko milti hai → filters (security, logging) → `DispatcherServlet` → controller → service ([spring-06](#/topic/spring-06)). Service pehle Redis (cache-aside, [misc-05](#/topic/misc-05)), miss pe HikariCP pool se DB query.
- Response: `200`, `Content-Type`, `Cache-Control`, `ETag`, `Set-Cookie`, body compressed (`br`/`gzip`) edge ya app pe.

**6. Browser rendering**
- HTML bytes aate hi parse: tokens → **DOM**. Preload scanner aage dekh ke CSS/JS/images ki requests jaldi shuru karta hai.
- CSS → **CSSOM**. CSS render-blocking hai (bina CSS ke paint nahi hota). `<script>` bina `defer`/`async` ke parser ko rokta hai.
- DOM + CSSOM → **render tree** → **layout** (har box ki position/size) → **paint** (pixels, layers mein) → **composite** (GPU layers jodna). JS baad mein DOM badle toh layout/paint dobara (reflow). Detail [js-11](#/topic/js-11) mein.
- Subresources (CSS, JS, fonts, images, API calls) usi HTTP/2/3 connection pe multiplexed; doosre origins (CDN, analytics) ke liye naye DNS + connections (isliye `preconnect` hints).

**7. Baad mein**
- Connection keep-alive se khula rehta hai, DNS aur resources cached; agli navigation bahut tez. Server se mila `Alt-Svc` agli baar HTTP/3 dilwa sakta hai.

| Interviewer kahan ruka | Kya expand karo |
|---|---|
| "Network side batao" | DNS iteration + caching/TTL, TCP handshake, TLS 1.3 messages, HTTP/2 vs 3, `Alt-Svc` |
| "Security" | HSTS, certificate validation, SNI/ECH, CORS, cookies (`Secure`, `HttpOnly`, `SameSite`) |
| "Backend / scale" | CDN hit ratio, LB algorithm aur health checks, stateless app servers, cache-aside, DB pool, timeouts |
| "Performance" | RTTs count karo (DNS + TCP + TLS + request), connection reuse, compression, caching headers, critical rendering path |
| "Browser" | DOM/CSSOM, render-blocking resources, layout/paint/composite, `defer`/`async` |

::: interview
"Browser mein URL type karke Enter dabaya, kya hota hai?" Opening (30 seconds): "Browser URL parse karke HSTS aur apna cache check karta hai; DNS se IP milta hai (browser, OS, resolver caches, phir root/TLD/authoritative); TCP + TLS 1.3 handshake (ya QUIC mein ek saath); HTTP request CDN edge pe jaati hai, miss pe LB → app server → cache/DB; response caching headers ke saath aata hai; browser HTML se DOM, CSS se CSSOM, phir layout, paint, composite; subresources usi connection pe." Phir: "Kis part mein deep jaaun: network, server side ya rendering?" Ye ek line hi SDE-2 signal hai.
:::

## Interview traps: "kya hoga?"

### Trap 1: HTTP/2 pe migrate kiya, par domain sharding rakhi

Site ne HTTP/2 on kiya, par images abhi bhi `img1`, `img2`, `img3.example.com` pe sharded hain. Page tez hone ki jagah kabhi kabhi slow hai.

**Answer**: HTTP/2 ka fayda ek connection pe multiplexing aur shared HPACK table / congestion window hai. Sharding se har shard ka alag DNS lookup, alag TCP + TLS handshake, alag slow start, aur priorities ek connection ke andar kaam nahi karti. HTTP/2 mein sharding hatao (ya sab shards same certificate + IP pe rakho taaki browser **connection coalescing** kar sake). Bundling/sprites ki bhi ab utni zaroorat nahi.

### Trap 2: HTTP/3 on kiya, kuch users ke liye site hang

CDN pe HTTP/3 enable kiya. Ek corporate customer ke users bolte hain ki pehli load bahut slow hai.

**Answer**: unka firewall **UDP 443 block** karta hai. Browser QUIC try karta hai, timeout/race ke baad TCP pe fallback karta hai, aur aage ke liye yaad rakhta hai. Isliye HTTP/3 hamesha HTTP/2 over TCP ke **saath** serve hota hai, kabhi akela nahi. Server side pe UDP 443 ka firewall/security group rule bhi chahiye, warna `Alt-Svc` advertise karke khud ka nuksaan.

### Trap 3: zone apex ko ALB pe point karna

`example.com` (bina `www`) ko ALB `my-alb-123.us-east-1.elb.amazonaws.com` pe CNAME karna hai. DNS console error deta hai.

**Answer**: apex pe SOA aur NS records zaroori hain aur CNAME kisi aur record ke saath ek naam pe nahi reh sakta. ALB ka IP fixed nahi hota toh A record bhi nahi daal sakte. Fix: Route 53 **alias record** (ya doosre providers ka ALIAS/ANAME / CNAME flattening), jo server side pe resolve karke A/AAAA deta hai. `www` subdomain pe normal CNAME chalta hai.

### Trap 4: migration ke din TTL kam kiya

Database/API ko naye IP pe le jaana hai. TTL 86400 tha; migration ke din subah TTL 60 kiya aur IP badal diya. Ghanton tak aadhe users purane IP pe.

**Answer**: TTL change bhi ek record change hai: resolvers ke paas purana record (purane **86400** TTL ke saath) pehle se cached hai, woh naya TTL tabhi dekhenge jab purana cache expire ho. Sahi playbook: migration se **kam se kam purane TTL jitna pehle** (yahan 1 din) TTL 60 karo, phir IP badlo, verify karke TTL wapas badhao. Aur JVM/app caches + open connections bhi purane IP pe rahenge (Trap 6).

### Trap 5: `304` vs `200 (from disk cache)`

DevTools mein ek JS file `200 (from disk cache)` dikha rahi hai aur ek API `304`. Teammate bolta hai "dono cache hit hain, same cheez".

**Answer**: `200 (from disk cache)` = copy **fresh** thi (`max-age` ke andar), **koi network request nahi gayi**. `304` = copy stale thi, browser ne server se conditional request (`If-None-Match`) bheji, server ne kaha "nahi badla": ek poora round trip laga, bas body nahi aayi. Fingerprinted assets pe `max-age=31536000, immutable` lagao taaki 304 bhi na lage; HTML/API pe chhota max-age ya `no-cache` taaki deploy jaldi dikhe. Aur `no-cache` ≠ `no-store`.

### Trap 6: DNS failover hua, par Java service purane IP pe

Primary region down, DNS failover ne record doosre region ke IP pe kar diya (TTL 60). Browser users 1–2 min mein theek, par ek Java microservice 20 min baad bhi purane IP pe connect kar rahi hai.

**Answer**: teen suspects. (1) JVM DNS cache: `networkaddress.cache.ttl=-1` (forever) set hai, ya purana JDK/security manager setup. (2) **Connection pools**: khule HTTP/DB connections purane IP pe hain, aur pool unhe tab tak reuse karega jab tak woh toot-te nahi; DNS naye connections pe hi asar karta hai. (3) App ne startup pe ek baar resolve karke IP store kar liya. Fix: finite JVM DNS TTL (30–60 s), pool `maxLifetime`/connection TTL finite, aur connect failures pe connection evict karo.

### Trap 7: rate limiter user ke IP pe, `X-Forwarded-For` se

API rate limiter `X-Forwarded-For` ka **pehla** IP use karta hai. Ek abuser ka traffic kabhi limit nahi hota.

**Answer**: `X-Forwarded-For` client bhi bhej sakta hai; abuser har request mein random fake IP daalta hai aur tumhara LB asli IP **end** mein jodta hai. Pehla entry attacker-controlled hai. Sahi: sirf apne trusted proxies ke jode entries maano (right se, trusted hops ginke), ya LB ka diya hua verified client IP (Spring mein `RemoteIpValve` + trusted proxies config). Rate limiting design [hld-20](#/topic/hld-20) mein.

### Trap 8: "HTTP/3 hai toh 0-RTT pe sab bhej do"

Mobile app team: "QUIC 0-RTT se checkout API ek RTT jaldi ho jaayegi".

**Answer**: QUIC 0-RTT bhi TLS 1.3 early data hi hai, toh **replay** ho sakta hai. Checkout/payment jaise non-idempotent calls 0-RTT mein nahi; server/CDN unhe `425 Too Early` se mana kare. 0-RTT ka fayda safe GETs (catalog, config) ko do, aur payment API waise bhi idempotency key se dedupe kare ([hld-17](#/topic/hld-17)).

## Quick recap

- HTTP/1.1: text, `Host` mandatory, persistent connections, ek connection pe ek request; pipelining practically dead; HTTP-level HOL, isliye browsers ~6 connections per origin + sharding/bundling hacks.
- Body framing: `Content-Length` ya `Transfer-Encoding: chunked` (hex sizes, `0` pe khatam). Dono mein disagreement = request smuggling.
- Caching: `max-age` ke andar fresh = no network (`200 from cache`); stale = `If-None-Match` → `304` (no body) ya `200`. `no-cache` = revalidate, `no-store` = store hi nahi, `immutable` fingerprinted assets ke liye. Lamba max-age = stale data ka risk.
- HTTP/2: binary frames (9-byte header), streams multiplexed on one TCP connection, ALPN `h2`, HPACK (static + dynamic table + Huffman), RFC 9218 priorities, per-stream flow control, `RST_STREAM`, `GOAWAY`; server push gaya (103 Early Hints). TCP-level HOL bacha hai.
- HTTP/2 attacks: Rapid Reset (client RST flood), MadeYouReset (malformed frames → server resets). Servers patched rakho.
- HTTP/3 = HTTP over QUIC (UDP): independent streams, TLS 1.3 built in, 1-RTT / 0-RTT, connection IDs + migration, QPACK. Discovery `Alt-Svc` ya HTTPS DNS record; UDP block pe TCP fallback zaroori. ~38–40% websites. Java `HttpClient` HTTP/3 JDK 26 se opt-in.
- DNS: stub → recursive → root → TLD → authoritative (iterative), har layer pe cache with TTL, negative caching. Apex pe CNAME nahi (alias/ALIAS use karo). HTTPS/SVCB records (alpn, ECH). UDP 53, bade jawab TC → TCP; DoT/DoH/DoQ encrypt karte hain, DNSSEC sign karta hai.
- Migration: TTL pehle (purane TTL jitna advance) ghatao. JVM `networkaddress.cache.ttl` aur connection pools DNS changes ko late karte hain.
- DNS wire format: 12-byte header, length-prefixed labels, compression pointers (`0xC0` + offset).
- Proxies: forward (client ki taraf) vs reverse (server ki taraf). `X-Forwarded-For` ka left-most IP spoofable; trusted hops se padho. Spring `server.forward-headers-strategy`.
- URL walkthrough: parse + HSTS + cache → DNS → TCP+TLS / QUIC → HTTP → CDN → LB → app (DispatcherServlet) → cache/DB → response → DOM/CSSOM/layout/paint/composite → subresources. 30-second overview, phir poocho kahan deep jaayein.

::: card
@q HTTP/1.1 mein head-of-line blocking kya hai aur browsers ne ise kaise jhela?
@a Ek connection pe ek waqt mein ek request-response; pipelining mein bhi responses order mein aane zaroori the, toh ek slow response peeche wale sab rokta hai. Browsers ne pipelining band rakhi aur har origin ke ~6 parallel connections khole; developers ne domain sharding, bundling, sprites kiye. HTTP/2 multiplexing ne ye HTTP-level HOL hataya.
:::

::: card
@q `Content-Length` aur `Transfer-Encoding: chunked` mein kab kya?
@a Body ka size pehle se pata ho toh `Content-Length`. Streaming response jiska size pehle nahi pata (report, SSE-type streams, `StreamingResponseBody`) toh chunked: har chunk se pehle hex size, aakhir mein `0` chunk, optional trailers. Proxy aur backend dono ko same tareeke se body length samajhni chahiye, warna request smuggling.
:::

::: card
@q `no-cache`, `no-store`, `max-age` aur `immutable` mein farak?
@a `max-age=N`: N seconds tak fresh, bina server ke use karo. `no-cache`: store kar sakte ho par har use se pehle revalidate (`If-None-Match` → 304/200). `no-store`: kahin store hi mat karo (sensitive data). `immutable`: fingerprinted assets jo kabhi nahi badlenge, fresh period mein revalidate bhi mat karo. Naam ke ulat, `no-cache` caching allow karta hai.
:::

::: card
@q ETag aur 304 Not Modified ka flow samjhao.
@a Server response mein `ETag: "v1"` deta hai. Copy stale hone pe client `If-None-Match: "v1"` bhejta hai. Resource nahi badla toh server `304` deta hai bina body ke, client apni copy use karta hai aur freshness reset karta hai; badla toh `200` + naya body + naya ETag. Bandwidth bachti hai par ek RTT lagta hai, fresh cache hit (`200 from disk cache`) mein woh bhi nahi.
:::

::: card
@q HTTP/2 ki main features kya hain?
@a Binary framing (9-byte frame header), ek TCP connection pe multiplexed streams (client odd ids), HPACK header compression (static table, connection-scoped dynamic table, Huffman), per-stream aur per-connection flow control, `RST_STREAM` se ek request cancel bina connection tode, `GOAWAY` se graceful shutdown, aur RFC 9218 priorities. Semantics HTTP/1.1 wale hi; browsers mein sirf TLS pe, ALPN `h2` se negotiate.
:::

::: card
@q HPACK kaise compress karta hai?
@a Teen tarike: static table (61 common headers, jaise `:method GET` = index 2 = ek byte `0x82`), dynamic table (connection pe pehle bheje headers dono side yaad rakhti hain, agli baar sirf index), aur literals pe Huffman coding. Bade repeated headers (cookie, authorization, user-agent) ek-do bytes ke ho jaate hain. Dynamic table order-dependent state hai, isliye QUIC ko QPACK chahiye tha.
:::

::: card
@q HTTP/2 server push kyun hataya gaya?
@a Server bina maange resources (CSS/JS) bhej deta tha, par use pata nahi hota tha ki browser ke cache mein woh pehle se hai ya nahi, toh aksar bandwidth waste aur priorities kharab. Real gains kam mile. Chrome ne 2022 mein hata diya, baaki browsers ne bhi. Replacement: `103 Early Hints` aur `<link rel=preload>`, jahan browser khud decide karta hai.
:::

::: card
@q Rapid Reset aur MadeYouReset attacks kya hain?
@a Dono HTTP/2 ke `MAX_CONCURRENT_STREAMS` limit ko bypass karte hain. Rapid Reset (CVE-2023-44487): client stream kholke turant `RST_STREAM` bhejta hai, reset stream concurrent count mein nahi rehta, server har ek pe kaam shuru karta hai. MadeYouReset (CVE-2025-8671): client malformed frames bhej ke server se hi reset karwata hai, toh client-side reset counting wale mitigations miss ho jaate. Fix: patched servers (Tomcat, Netty, gRPC) aur edge protection.
:::

::: card
@q QUIC TCP + TLS se kaise alag hai?
@a UDP pe userspace transport: streams transport level pe independent (ek loss sirf us stream ko rokta hai), TLS 1.3 andar built-in (handshake CRYPTO frames mein, headers bhi mostly encrypted), naya connection 1 RTT aur resumption 0-RTT, connection ID se identity toh IP badalne pe connection migration, har packet ka unique number (retransmit ambiguity nahi). Cost: kernel TCP se zyada CPU, aur UDP block hone pe fallback chahiye.
:::

::: card
@q QPACK kyun chahiye tha, HPACK kyun nahi chala?
@a HPACK ka dynamic table har header block ke exact order pe depend karta hai, jo TCP pe guaranteed tha. QUIC mein streams independent hain, toh ek header block us entry ko refer kar sakta hai jo doosre stream pe abhi pahunchi hi nahi: decoder block, yaani HOL wapas. QPACK table updates ko alag encoder/decoder streams pe bhejta hai aur encoder choose kar sakta hai ki blocking se bache ya better compression le.
:::

::: card
@q Browser ko kaise pata chalta hai ki server HTTP/3 support karta hai?
@a Do tareeke: (1) pehla response TCP (HTTP/2) pe aata hai jisme `alt-svc: h3=":443"; ma=86400` header hota hai, agli requests QUIC pe; (2) DNS ka HTTPS record `alpn="h3,h2"` deta hai toh pehli request se QUIC. UDP block ho toh browser TCP pe fallback karta hai aur yaad rakhta hai, isliye server ko HTTP/2 bhi serve karna padta hai.
:::

::: card
@q DNS resolution step by step: recursive aur iterative mein farak?
@a Stub resolver recursive resolver se recursive query karta hai ("poora jawab do"). Recursive resolver cache miss pe iterative queries karta hai: root se `.com` NS ka referral, `.com` TLD se domain ke NS ka referral, authoritative se final answer. Har record apne TTL tak cache hota hai, negative answers bhi (SOA ke hisaab se), toh zyada tar lookups cache se aate hain.
:::

::: card
@q Zone apex pe CNAME kyun nahi lag sakta, aur solution kya hai?
@a Apex pe SOA aur NS records hona zaroori hai, aur jis naam pe CNAME ho us pe koi aur record nahi ho sakta. Toh `example.com` CNAME nahi ho sakta. Solution: provider ke alias records (Route 53 alias, ALIAS/ANAME, CNAME flattening) jo server side pe target resolve karke A/AAAA dete hain, ya HTTPS record ka alias mode.
:::

::: card
@q DNS TTL chhota rakhna chahiye ya lamba?
@a Trade-off. Lamba TTL: kam queries, tez lookups, DNS provider outage mein bhi cached answers chalte hain. Chhota TTL: failover aur IP change jaldi propagate hote hain, par zyada queries. Stable records 300–3600 s, failover records 30–60 s. Migration se pehle, purane TTL jitna advance mein TTL ghatao; aur yaad rakho ki kuch resolvers aur apps TTL ka respect nahi karte.
:::

::: card
@q JVM mein DNS caching ka kya pitfall hai?
@a `InetAddress` apna cache rakhta hai: `networkaddress.cache.ttl` (security manager na ho toh default 30 s; `-1` = forever) aur negative ke liye 10 s. Kisi ne forever set kiya ho toh DNS failover ke baad JVM restart tak purane IP pe. Usse bhi common: connection pools ke khule connections purane IP pe rehte hain, kyunki DNS sirf naye connections pe asar karta hai. Fix: finite TTL aur pool `maxLifetime`.
:::

::: card
@q DNS UDP pe kyun chalta hai, aur TCP kab use hota hai?
@a Query aur answer chhote hain, ek packet mein; UDP mein handshake ka RTT nahi aur server pe connection state nahi. Jawab EDNS buffer (~1232 bytes) se bada ho toh server TC flag lagata hai aur client TCP pe retry karta hai; zone transfers bhi TCP pe. Isliye TCP 53 band karna galti hai. Privacy ke liye DoT (853), DoH (443) ya DoQ.
:::

::: card
@q `X-Forwarded-For` ka sahi use kya hai?
@a Reverse proxy ke peeche app ko client ka IP isi se milta hai: har proxy pichhle hop ka IP list ke end mein jodta hai. Left-most entry client bhej sakta hai, toh spoofable hai; rate limiting/allowlist ke liye sirf trusted proxies ke jode entries right se ginke maano. Spring Boot mein `server.forward-headers-strategy` (native `RemoteIpValve` ya framework filter) se `getRemoteAddr()`, `isSecure()` aur redirects sahi hote hain.
:::

::: card
@q Forward proxy aur reverse proxy mein farak?
@a Forward proxy client ki taraf baithta hai aur client ko pata hai (corporate egress, filtering, `CONNECT` tunnel for HTTPS). Reverse proxy server ki taraf, client ko lagta hai wahi server hai (Nginx, Envoy, ALB, CDN): load balancing, TLS termination, caching, compression, WAF, routing. API gateway ek specialised reverse proxy hai.
:::

::: card
@q "URL type karke Enter" ka SDE-2 level answer kaise structure karoge?
@a Pehle 30-second overview: URL parse + HSTS + browser cache → DNS (caches, root/TLD/authoritative) → TCP + TLS 1.3 ya QUIC → HTTP request → CDN edge → LB → app server (filters, DispatcherServlet, cache, DB) → response with caching headers → DOM, CSSOM, render tree, layout, paint, composite → subresources usi connection pe. Phir poocho kahan deep jaaun, aur us part ke mechanisms (TTL, handshake messages, LB health checks, critical rendering path) kholo.
:::

::: quiz
@q Ek resource `Cache-Control: max-age=60` aur `ETag: "v1"` ke saath t=0 pe aaya. t=90 pe browser dobara maangta hai aur server pe resource nahi badla. Kya hoga?
@options
- Koi network request nahi, `200 (from disk cache)`
- Conditional request `If-None-Match: "v1"` jaayegi aur `304 Not Modified` aayega, bina body ke
- Full `200` response naye body ke saath
- Browser error dega kyunki copy expire ho gayi
@answer 2
@explain t=90 pe age 90 > 60, toh copy stale hai: browser revalidate karta hai aur nahi badla toh 304. Network-free hit sirf max-age ke andar hota; full 200 tab jab ETag match na kare.
:::

::: quiz
@q `Cache-Control: no-cache` ka sahi matlab kya hai?
@options
- Response kahin bhi store nahi hona chahiye
- Sirf CDN cache kar sakta hai, browser nahi
- Response store ho sakta hai, par har use se pehle server se revalidate karna zaroori hai
- Response hamesha 1 second ke liye cache hota hai
@answer 3
@explain `no-cache` = store karo par use se pehle revalidate. Bilkul store na karna `no-store` hai; browser vs CDN ka farak `private`/`s-maxage` se hota hai.
:::

::: quiz
@q HTTP/2 connection pe 12 responses multiplexed aa rahe hain aur ek TCP packet kho jaata hai. Sabse sahi statement?
@options
- Sirf us packet wale stream ka response late hoga
- Koi asar nahi, HTTP/2 ne head-of-line blocking poori tarah khatam kar di
- HTTP/2 automatically HTTP/1.1 pe fallback karega
- Packet ke baad ke saare bytes, har stream ke, retransmission tak app ko nahi milenge
@answer 4
@explain TCP ordered byte stream deta hai aur streams ke baare mein kuch nahi jaanta, toh lost packet sab streams ko rokta hai (transport-level HOL). Sirf affected stream ka late hona HTTP/3/QUIC ka behaviour hai.
:::

::: quiz
@q HPACK mein `:method: GET` header ko encode karne mein kitne bytes lagte hain?
@options
- 1 byte, kyunki ye static table ka index 2 hai
- 3 bytes
- 11 bytes, plain text ki tarah
- 0 bytes, HTTP/2 mein method bheja hi nahi jaata
@answer 1
@explain Static table entry ko indexed representation se bheja jaata hai: `0x80 | 2 = 0x82`, ek byte. Method HTTP/2 mein `:method` pseudo-header ke roop mein jaata hi hai.
:::

::: quiz
@q QUIC connection migration kis cheez se possible hota hai?
@options
- TCP ke 4-tuple se
- Connection ID se, jo IP/port badalne pe bhi same rehta hai
- DNS ke TTL se
- TLS session ticket se
@answer 2
@explain TCP connection 4-tuple se bandha hai, IP badla toh connection gaya. QUIC packets connection ID carry karte hain, toh naye path pe (path validation ke baad) wahi connection chalta hai. Session ticket resumption ke liye hai, migration ke liye nahi.
:::

::: quiz
@q Ek company ke network mein UDP 443 blocked hai. Ek site HTTP/3 aur HTTP/2 dono serve karti hai. Users ke saath kya hoga?
@options
- Site bilkul nahi khulegi
- Browser QUIC try karke HTTP/2 over TCP pe fallback karega; pehli baar thoda delay ho sakta hai
- Browser HTTP/1.0 pe chala jaayega
- DNS resolution fail ho jaayega
@answer 2
@explain Browsers QUIC aur TCP race karte hain ya QUIC fail hone pe TCP use karte hain, aur yaad rakhte hain. Isliye server ko HTTP/3 ke saath HTTP/2 bhi serve karna chahiye. DNS ka isse lena-dena nahi.
:::

::: quiz
@q `example.com` (zone apex) ko ek AWS ALB pe point karna hai. Kaunsa option sahi hai?
@options
- `example.com` pe CNAME record ALB ke DNS name ki taraf
- ALB ka current IP A record mein daal do
- Route 53 alias record (ya provider ka ALIAS/CNAME flattening)
- MX record use karo
@answer 3
@explain Apex pe SOA/NS hone ki wajah se CNAME allowed nahi; ALB ke IPs badalte rehte hain toh hardcoded A record toot jaayega. Alias record server side pe resolve karke sahi IPs deta hai. MX mail ke liye hai.
:::

::: quiz
@q Ek record ka TTL 86400 hai aur kal IP badalna hai. Downtime kam karne ka sahi tareeka?
@options
- Kal subah TTL 60 karo aur saath hi IP badal do
- Aaj hi (kam se kam ek din pehle) TTL 60 karo, kal IP badlo, verify karke TTL wapas badhao
- TTL 0 karo, phir kabhi cache hi nahi hoga
- TTL se fark nahi padta, resolvers har query pe authoritative se poochte hain
@answer 2
@explain Resolvers ke paas purana record purane 86400 TTL ke saath cached hai; naya TTL tabhi dikhega jab woh expire ho, toh TTL ghatana kam se kam purane TTL jitna pehle karna padta hai. Resolvers cache karte hain, har baar authoritative se nahi poochte; TTL 0 bhi kai resolvers clamp kar dete hain aur load badhata hai.
:::

::: quiz
@q Ek Java service ke peeche AWS ALB hai aur woh rate limiting ke liye `X-Forwarded-For: 198.51.100.9, 203.0.113.7` ka pehla IP use karti hai. Problem kya hai?
@options
- Koi problem nahi, pehla IP hamesha asli client ka hota hai
- `X-Forwarded-For` mein IPv6 nahi aa sakta
- ALB `X-Forwarded-For` bhejta hi nahi
- Pehla entry client khud bhej sakta hai, toh abuser fake IP daal ke limit bypass kar sakta hai; trusted proxy ka joda hua entry (right se) use karna chahiye
@answer 4
@explain Proxies apne pichhle hop ka IP list ke end mein jodte hain, toh client ka bheja hua jo bhi ho woh left mein rehta hai. Yahan 203.0.113.7 woh IP hai jo ALB ne dekha. IPv6 bhi aa sakta hai aur ALB ye header jodta hai.
:::

::: quiz
@q DNS failover ke baad record naye IP pe hai (TTL 60), par ek Java service 20 minute baad bhi purane IP pe ja rahi hai. Sabse kam likely wajah kaunsi hai?
@options
- JVM ka `networkaddress.cache.ttl` -1 (forever) set hai
- Connection pool ke khule connections purane IP pe hain aur reuse ho rahe hain
- Authoritative DNS server ne TTL ignore kar diya
- App ne startup pe ek baar resolve karke IP store kar liya
@answer 3
@explain Authoritative server khud TTL define karta hai, use ignore karne jaisa kuch nahi; ye cause nahi. Baaki teeno classic client-side wajah hain: JVM DNS cache forever, pooled connections purane IP pe, aur app-level cached IP.
:::
