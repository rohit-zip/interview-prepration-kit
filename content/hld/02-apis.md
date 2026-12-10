# APIs: REST vs gRPC vs GraphQL

Tumne Spring Boot mein `@RestController` likh ke saikdon endpoints banaye hain, toh API tumhare liye nayi cheez nahi. Lekin HLD interview mein sawaal "endpoint kaise likhte hain" nahi hota. Sawaal hota hai: **contract kaisa ho** ki mobile app, web app aur doosri services saalon tak bina toote usse use kar sakein, aur **kaunsa style** (REST, gRPC ya GraphQL) kis jagah sahi hai. [Chapter 1](#/topic/hld-01) mein humne HTTP methods, status codes aur headers dekhe the. Is chapter mein unhi ke upar API design karna seekhenge, phir gRPC aur GraphQL ko REST ke saath compare karenge.

## API contract kya hota hai?

**API contract** ek promise hai jo server apne clients se karta hai: "ye endpoints hain, ye request shape hai, ye response shape hai, ye errors aa sakte hain, aur inka matlab ye hai." Client is promise pe code likhta hai, server is promise ke peeche apna implementation kabhi bhi badal sakta hai.

- **Implementation badlo, contract mat todo.** Tum MySQL se Postgres pe jao, monolith ko 5 services mein todo, client ko pata bhi nahi chalna chahiye.
- **Contract todna mehenga hai.** Web app toh ek deploy mein update ho jaata hai, par mobile app ke purane versions mahino tak users ke phone pe chalte rehte hain. Ek field ka naam badla aur lakhon purane apps crash.
- **Public API sabse sakht contract hai.** Razorpay ya Stripe apni API ek baar publish kar de, toh hazaron merchants us pe depend karte hain. Isliye wahan versioning aur backward compatibility pe itna zor hota hai.

### HLD interview mein API step

Har design problem ka flow yaad karo: requirements → estimates → **API** → data model → high-level design → deep dives. API step 3–5 minute ka hota hai aur iska kaam hai functional requirements ko concrete banana. Whiteboard pe bas itna likho:

| Kya likhna hai | Example |
|---|---|
| Method + path | `POST /v1/bookings` |
| Important request fields | `showId, seatIds[], paymentToken` + header `Idempotency-Key` |
| Response ka shape | `201 {bookingId, status, expiresAt}` |
| Main error cases | `409` seat already booked, `410` hold expired |
| Pagination / auth agar relevant | `?cursor=...&limit=20`, `Authorization: Bearer ...` |

Sirf **4–6 core endpoints**. Admin APIs, profile update, settings jaise boring endpoints skip karo, jab tak interviewer na pooche.

::: interview
API step mein sabse common galti: 15 endpoints likh dena aur design ke liye time na bachna. Doosri galti: endpoints itne vague likhna (`/getData`) ki aage data model aur flow unse connect hi na ho. Har endpoint ek functional requirement se map hona chahiye, aur aage high-level design mein har box kisi na kisi endpoint ko serve karta dikhna chahiye.
:::

## Teen styles ek nazar mein

| Style | Soch | Ek line mein |
|---|---|---|
| **REST** | Resource-oriented | Duniya ko **nouns** (orders, users, seats) mein baanto, HTTP methods se un pe kaam karo |
| **gRPC** | RPC (remote procedure call) | Doosri service ka **function** aise call karo jaise local method ho, schema `.proto` file mein |
| **GraphQL** | Query language | Ek endpoint, client **khud batata hai** kaunse fields chahiye |

Teeno ek doosre ke dushman nahi hain. Ek typical bada system teeno use karta hai: bahar ki duniya ke liye REST, andar services ke beech gRPC, aur mobile/web apps ke liye ek GraphQL layer.

## REST: resources ke around design

REST (Representational State Transfer) ka idea Roy Fielding ki 2000 ki PhD thesis se aaya. Practical matlab: tumhara system **resources** ka collection hai, har resource ka ek URI hai, aur standard HTTP methods unpe kaam karte hain. Server stateless hai (har request apne aap mein complete), aur responses cacheable ho sakte hain.

### Resources nouns hain, verbs nahi

URI resource ka **naam** hai, action HTTP method batata hai.

| Bad (RPC style URL) | Good (REST) |
|---|---|
| `GET /getUser?id=7` | `GET /users/7` |
| `POST /createOrder` | `POST /orders` |
| `POST /deleteOrder/9876` | `DELETE /orders/9876` |
| `GET /getOrdersOfUser?userId=7` | `GET /users/7/orders` |
| `POST /updateOrderStatus` | `PATCH /orders/9876` with `{"status": "SHIPPED"}` |

Kuch conventions jo sab follow karte hain:

- **Plural collection names**: `/orders`, `/orders/9876`. Singular aur plural mix mat karo.
- **Lowercase, hyphen**: `/delivery-partners`, `/deliveryPartners` nahi.
- **IDs opaque rakho**: client ID ko parse na kare. Aaj auto-increment hai, kal Snowflake ID (hld-17) ho sakti hai.
- **Nesting 1 level tak**: `/users/7/orders` theek hai, kyunki order user ka hai. `/users/7/orders/9876/items/3/reviews` mat banao. Order ki apni pehchaan hai toh seedha `/orders/9876` bhi chalna chahiye.

### Collection aur item pe methods

Methods ki semantics (safe, idempotent) chapter 1 mein ho chuki hai. API design mein mapping aisi dikhti hai:

| Request | Matlab | Success response |
|---|---|---|
| `GET /orders` | Orders ki list (filter + pagination ke saath) | `200` + list |
| `POST /orders` | Naya order banao | `201` + `Location: /orders/9876` |
| `GET /orders/9876` | Ek order padho | `200` |
| `PUT /orders/9876` | Poora order replace karo | `200` / `204` |
| `PATCH /orders/9876` | Kuch fields badlo | `200` |
| `DELETE /orders/9876` | Delete / cancel | `204` |

**PATCH ka body** do standard formats mein aata hai: **JSON Merge Patch** (RFC 7396), jisme bas badle hue fields bhejte ho (`{"status": "SHIPPED"}`, aur `null` matlab field hatao), aur **JSON Patch** (RFC 6902), jisme operations ki list hoti hai (`[{"op": "replace", "path": "/status", "value": "SHIPPED"}]`). Zyada tar APIs merge patch jaisa simple format use karti hain.

### Jo action CRUD mein fit nahi hota

"Order cancel karo", "payment refund karo", "OTP resend karo": ye pure CRUD nahi hain. Do tareeke:

1. **Action ko resource bana do**: `POST /orders/9876/cancellations`, `POST /payments/555/refunds`. Refund ka apna ID, status aur history hoti hai, toh ye natural bhi hai.
2. **Pragmatic action sub-path**: `POST /orders/9876/cancel`, ya Google style `POST /orders/9876:cancel`. Purist REST nahi, par saaf aur bahut common.

Interview mein dono chalte hain. Bas consistent raho aur `GET` se kabhi state change mat karo.

### Filtering, sorting, field selection

Collection endpoints pe query parameters:

```http
GET /v1/products?category=mobiles&brand=apple,samsung&minPrice=20000&sort=-rating,price&fields=id,name,price&limit=20
```

- **Filter**: simple equality ke liye seedhe params (`category=mobiles`). Complex search (full-text, facets) ke liye alag search endpoint, jo andar Elasticsearch jaisa engine use kare (hld-25).
- **Sort**: `sort=-rating,price` (minus = descending) common convention hai.
- **Field selection**: `fields=id,name,price` se mobile client chhota response le sakta hai. Ye GraphQL wali flexibility ka halka version hai.

### Pagination: offset vs cursor

List endpoint kabhi bhi saari rows ek saath nahi deta. Do main tareeke hain.

**Offset pagination**: `GET /orders?offset=40&limit=20`, andar SQL `LIMIT 20 OFFSET 40`.

Simple hai, "page 7 pe jao" support karta hai. Par do problems:

1. **Deep pages slow hain.** `OFFSET 1000000` ka matlab hai DB ko 10 lakh rows padh ke phenkni padti hain, tab jaake 20 milti hain. Page number badhta hai, latency badhti hai.
2. **Data badalta hai toh pages khisakte hain.** User page 1 padh raha tha, tabhi 3 naye orders upar aa gaye. Ab page 2 (`OFFSET 20`) mein page 1 ke last 3 orders dobara dikhenge. Delete hua toh kuch rows skip ho jaayengi. Feed ya chat jaisi live lists mein ye bahut dikhta hai.

**Cursor (keyset) pagination**: "page number" ki jagah client bolta hai "jahan pichli baar ruke the, wahan se aage do". Cursor pichle page ki last row ki sort key hoti hai.

```sql
-- First page
SELECT order_id, created_at, total
FROM orders
WHERE user_id = 42
ORDER BY created_at DESC, order_id DESC
LIMIT 21;                      -- ask for limit + 1 to know if there is a next page

-- Next page: cursor = (created_at, order_id) of the last row already shown
SELECT order_id, created_at, total
FROM orders
WHERE user_id = 42
  AND (created_at, order_id) < ('2026-11-30 10:15:00', 98123)
ORDER BY created_at DESC, order_id DESC
LIMIT 21;
```

- Index `(user_id, created_at, order_id)` pe seedha seek hota hai, toh page 1 ho ya page 5000, cost same.
- Beech mein naye rows aayein toh bhi koi duplicate ya skip nahi, kyunki hum position se nahi, value se chal rahe hain.
- `order_id` tie-breaker hai: do orders ka same `created_at` ho sakta hai, unique key ke bina cursor ambiguous ho jaata.
- Trade-off: "seedha page 50 pe jao" nahi kar sakte, sirf next/previous. Infinite scroll aur feeds ke liye ye bilkul theek hai.

Cursor ko client ke saamne **opaque token** banake do (Base64), taaki client uske andar ki cheezein parse ya edit na kare aur kal tum sort key badal sako:

```java
import java.nio.charset.StandardCharsets;
import java.util.Base64;

// Opaque cursor: clients see only a token, never the raw sort key
record Cursor(String createdAt, long orderId) {

    String encode() {
        String raw = createdAt + "|" + orderId;
        return Base64.getUrlEncoder().withoutPadding()
                .encodeToString(raw.getBytes(StandardCharsets.UTF_8));
    }

    static Cursor decode(String token) {
        String raw = new String(Base64.getUrlDecoder().decode(token), StandardCharsets.UTF_8);
        int sep = raw.lastIndexOf('|');
        return new Cursor(raw.substring(0, sep), Long.parseLong(raw.substring(sep + 1)));
    }
}
```

Response aisa dikhta hai:

```http
HTTP/1.1 200 OK
Content-Type: application/json

{
  "items": [ {"orderId": 98140, "total": 1299}, {"orderId": 98123, "total": 549} ],
  "nextCursor": "MjAyNi0xMS0zMCAxMDoxNTowMHw5ODEyMw",
  "hasMore": true
}
```

| | Offset | Cursor / keyset |
|---|---|---|
| Deep page performance | Kharab, skip ki gayi rows bhi padhni padti hain | Constant, index seek |
| Live data pe consistency | Duplicates / skips | Stable |
| Page number pe jump | Haan | Nahi (sirf next/prev) |
| Implementation | Bahut simple | Thoda zyada (sort key + tie-breaker + index) |
| Kahan use | Admin tables, chhote datasets | Feeds, timelines, chat history, public APIs |

::: tip
`totalCount` har page pe mat bhejo. Badi table pe `COUNT(*)` khud ek mehengi query hai. Zaroorat ho toh alag endpoint, ya "10,000+" jaisa approximate number.
:::

### Versioning aur backward compatibility

Sabse pehle samjho kaunse changes **breaking** hain:

| Non-breaking (safe) | Breaking |
|---|---|
| Response mein naya optional field jodna | Field hatana ya rename karna |
| Naya endpoint jodna | Field ka type badalna (`"price": "499"` → `499`) |
| Request mein naya **optional** field | Naya **required** request field |
| Enum mein naya value (agar clients unknown value handle karte hain) | Status code ya error format badalna |
| | Kisi field ka matlab badalna (paise → rupaye) |

Rule: **add karo, kabhi hatao ya badlo mat**. Clients ko bhi **tolerant reader** banna chahiye: unknown fields ignore karo (Jackson mein `FAIL_ON_UNKNOWN_PROPERTIES = false`; Spring ka auto-configured mapper ise traditionally off rakhta hai, par Jackson 3 / Boot 4 upgrade ke baad ek test se confirm kar lo).

Jab breaking change zaroori ho jaaye, tab naya version. Tareeke:

| Strategy | Example | Plus | Minus |
|---|---|---|---|
| URI path | `/v1/orders`, `/v2/orders` | Sabse simple, logs aur browser mein dikhta hai, routing easy | URI "resource ka naam" hona chahiye tha, version uska hissa nahi |
| Custom header | `API-Version: 2` | URIs saaf rehte hain | Browser/curl se test karna mushkil, caches ko `Vary` header chahiye |
| Media type | `Accept: application/vnd.shop.v2+json` | REST purists ka favourite | Sabse complex, tooling support kam |
| Query param | `/orders?version=2` | Easy | Caching aur defaults messy |

Industry mein URI versioning sabse common hai, aur interview mein bhi `/v1/...` likhna bilkul theek hai. Version sirf **major breaking changes** pe badlo; chhote additive changes same version mein. Purana version band karne se pehle deprecation period do, aur response mein `Deprecation` aur `Sunset` headers bhejo taaki clients ko pata chale kab tak chalega.

::: note
Spring Framework 7 (Spring Boot 4) mein API versioning built-in hai: `@GetMapping(path = "/orders/{id}", version = "2")` jaisa likh sakte ho, aur version kahan se aayega (header, path, query param, media type) wo configure hota hai. Detail Spring Boot track mein.
:::

### Errors: Problem Details (RFC 9457)

Har team apna error format banaye toh client ka code har API ke liye alag hoga. **RFC 9457 "Problem Details for HTTP APIs"** (purane RFC 7807 ka replacement) ek standard JSON shape deta hai, media type `application/problem+json`:

```http
HTTP/1.1 409 Conflict
Content-Type: application/problem+json

{
  "type": "https://api.bookmyshow.example/problems/seat-unavailable",
  "title": "Seat already booked",
  "status": 409,
  "detail": "Seats A7 and A8 were booked by another user.",
  "instance": "/v1/shows/812/holds",
  "unavailableSeats": ["A7", "A8"]
}
```

- `type`: error category ka URI (docs page). Client isi pe `switch` kare, `title` text pe nahi.
- `title`: human-readable summary, `detail`: is specific case ki detail, `instance`: kis request/resource pe hua.
- Extra fields (`unavailableSeats`) allowed hain.
- Kabhi bhi stack trace ya SQL error client ko mat bhejo.

Spring mein `ProblemDetail` class isi standard ka Java version hai:

```java nocheck
@RestControllerAdvice
class ApiErrors {

    @ExceptionHandler(SeatUnavailableException.class)
    ProblemDetail seatUnavailable(SeatUnavailableException ex) {
        ProblemDetail pd = ProblemDetail.forStatusAndDetail(HttpStatus.CONFLICT, ex.getMessage());
        pd.setType(URI.create("https://api.bookmyshow.example/problems/seat-unavailable"));
        pd.setTitle("Seat already booked");
        pd.setProperty("unavailableSeats", ex.seats());
        return pd;
    }
}
```

Spring ke built-in exceptions (validation fail, method not allowed) bhi isi format mein aayein, iske liye `spring.mvc.problemdetails.enabled=true`.

### POST retry aur idempotency key

Chapter 1 mein dekha: `POST` idempotent nahi hai. Client ne `POST /payments` bheja, response aane se pehle timeout ho gaya. Payment hua ya nahi? Retry kiya toh double charge ka risk.

Fix: client har logical operation ke liye ek unique **`Idempotency-Key`** (UUID) generate karta hai aur retry mein **wahi key** bhejta hai. Server pehli baar key ke saath result store karta hai; same key dobara aaye toh kaam dobara nahi karta, stored response lauta deta hai. Stripe, Razorpay jaisi payment APIs aise hi kaam karti hain. Storage, TTL aur race conditions ki detail [hld-17](#/topic/hld-17) mein.

```http
POST /v1/payments HTTP/1.1
Idempotency-Key: 6f1c2a8e-5b7d-4e0a-9c3f-2d8b1e7a4c90
Content-Type: application/json

{"orderId": 9876, "amount": 149900, "currency": "INR"}
```

### Bulk aur batch endpoints

Mobile app ko 50 notifications "read" mark karni hain. 50 alag `PATCH` calls = 50 round trips. Isliye bulk endpoint:

```http
POST /v1/notifications:batchMarkRead
{"ids": [101, 102, 103]}
```

Teen design decisions bolo:

- **Limit**: ek request mein max items (jaise 100), warna ek request poore server ko jam kar degi.
- **Partial failure**: sab ya kuch nahi (atomic), ya per-item result? Per-item ho toh response mein har item ka status do (`200` ke saath results array, ya WebDAV ka `207 Multi-Status`).
- **Idempotency**: batch retry hua toh kya hoga? Item-level operations idempotent rakho.

### Long-running operations: 202 + status resource

Kuch kaam seconds ya minutes lete hain: video transcode, bada report export, bulk import. HTTP request ko itni der khula rakhna galat hai (LB/gateway timeouts, client ka connection toot sakta hai). Pattern:

```mermaid
sequenceDiagram
    participant C as Client
    participant A as API
    participant W as Worker
    C->>A: POST /v1/exports
    A->>W: Job queue mein daala
    A-->>C: 202 Accepted, Location /v1/exports/77
    loop Thodi thodi der mein
        C->>A: GET /v1/exports/77
        A-->>C: 200 status RUNNING, progress 40
    end
    W-->>A: Job complete
    C->>A: GET /v1/exports/77
    A-->>C: 200 status DONE, downloadUrl
```

- `POST` turant `202 Accepted` + `Location` header deta hai, ek **operation/job resource** ka URL.
- Client us resource ko poll karta hai (`Retry-After` header se batao kitni der baad), ya server kaam khatam hone pe **webhook** bhejta hai (neeche dekhenge), ya push channel (WebSocket/SSE, [hld-03](#/topic/hld-03)).
- Job ka state: `PENDING → RUNNING → DONE / FAILED`, saath mein result ya error.

### HATEOAS aur Richardson maturity model

Leonard Richardson ne REST ko 4 levels mein baanta:

| Level | Kya hai | Example |
|---|---|---|
| 0 | Ek URL, sab kuch POST se (RPC over HTTP) | Purane SOAP services, `POST /api` |
| 1 | Alag resources, alag URLs | `/orders/9876`, par sab POST |
| 2 | Resources + sahi HTTP methods aur status codes | Aaj ki zyada tar "REST" APIs |
| 3 | + **HATEOAS** (Hypermedia as the Engine of Application State) | Response mein links: "ab tum ye kar sakte ho" |

HATEOAS ka matlab: response khud batata hai agle possible actions.

```json
{
  "orderId": 9876,
  "status": "PLACED",
  "_links": {
    "self":   { "href": "/v1/orders/9876" },
    "cancel": { "href": "/v1/orders/9876/cancellations", "method": "POST" },
    "pay":    { "href": "/v1/payments", "method": "POST" }
  }
}
```

Order shipped ho gaya toh `cancel` link gayab, client ko business rule khud hardcode nahi karna padta. Theory mein elegant hai, practice mein kam APIs pura Level 3 karti hain (GitHub API kuch hyperlinks deti hai, Spring HATEOAS library bhi hai). Interview mein "Level 2 + kuch links" bolna kaafi hai.

### OpenAPI: contract ko likhna

**OpenAPI** (pehle Swagger) REST API ka machine-readable contract hai, YAML/JSON mein: paths, parameters, request/response schemas, error formats.

- **Code-first**: Spring controllers likho, `springdoc-openapi` khud spec aur Swagger UI generate karta hai. Fast start.
- **Contract-first**: pehle OpenAPI spec likho, review karo, phir usse server stubs aur client SDKs generate karo (`openapi-generator`). Bade teams aur public APIs ke liye better, kyunki mobile aur backend team parallel kaam kar sakti hain.
- Spec se mock servers, contract tests aur breaking-change detection (CI mein do versions ka diff) bhi milte hain.

## gRPC: internal services ki fast language

gRPC Google ne 2015 mein open-source kiya (andar unka purana system "Stubby" saalon se chal raha tha). Ab ye CNCF project hai. Idea: doosri service ka method aise call karo jaise local method ho. Schema **Protocol Buffers** mein, transport **HTTP/2**, aur client/server code **generate** hota hai.

```mermaid
flowchart LR
    P["inventory.proto"] --> G[protoc codegen]
    G --> S["Java server base class"]
    G --> C1["Java client stub"]
    G --> C2["Go / Python / Node stubs"]
    C1 -->|"HTTP/2 + protobuf binary"| S
```

### Protocol Buffers (protobuf)

`.proto` file contract hai, language-neutral:

```protobuf
syntax = "proto3";

package inventory.v1;

option java_multiple_files = true;
option java_package = "com.shop.inventory.v1";

service InventoryService {
  rpc GetStock(GetStockRequest) returns (StockReply);             // unary
  rpc WatchStock(WatchStockRequest) returns (stream StockReply);  // server streaming
  rpc UploadCounts(stream CountRecord) returns (UploadSummary);   // client streaming
  rpc SyncStock(stream StockUpdate) returns (stream StockUpdate); // bidirectional
}

message GetStockRequest {
  string sku = 1;
  string warehouse_id = 2;
}

message StockReply {
  string sku = 1;
  int32 quantity = 2;
  reserved 3;                // field 3 ("price") was removed; its number is never reused
  reserved "price";
  int64 updated_at_ms = 4;
}
```

Har field ke saath ek **field number** (`= 1`, `= 2`) hai. Wire pe field ka naam nahi jaata, sirf number + value jaati hai, compact binary encoding mein. Isliye protobuf message usi data ke JSON se aksar kai guna chhota hota hai aur parse bhi fast hota hai. (Field numbers 1–15 sirf 1 byte ka tag lete hain, isliye frequent fields ko chhote numbers do.)

**Compatibility rules (ye interview mein poochte hain):**

| Change | Safe? | Kyun |
|---|---|---|
| Naya field, naye number ke saath | ✓ | Purane clients unknown field ignore kar dete hain, naye clients purane messages mein default value dekhte hain |
| Field hatana, number ko `reserved` karke | ✓ | Koi galti se wahi number reuse nahi kar payega |
| Hataye gaye field ka number reuse karna | ✗ | Purana client naye data ko purane matlab se padhega: silent data corruption |
| Field ka number badalna | ✗ | Wire pe wo ek alag field ban gaya |
| Field ka type incompatible badalna (`int32` → `string`) | ✗ | Decode galat ya fail |
| Field rename karna | Binary mein ✓ | Wire pe naam nahi jaata; par JSON mapping (transcoding) aur generated code toot sakte hain |

proto3 mein har field ka ek default hota hai (`0`, `""`, `false`), isliye "field bheja hi nahi" aur "0 bheja" mein fark karna ho toh `optional` keyword ya wrapper types use karo. (Protobuf ab "editions" naam ka naya syntax bhi laaya hai, par proto3 abhi bhi sabse common dikhta hai.)

### HTTP/2 pe kyun?

gRPC ko HTTP/2 ki teen cheezein chahiye (chapter 1 ki HTTP/2 wali table yaad karo):

- **Multiplexing**: ek TCP connection pe hazaron concurrent calls, connection-per-request ka overhead nahi.
- **Binary framing + header compression**: chhote messages, kam bytes.
- **Streams aur trailers**: long-lived streams pe dono taraf se messages, aur call ka final status (`grpc-status`) HTTP/2 **trailers** mein aata hai.

### Chaar tarah ke RPC

| Type | Proto | Real example |
|---|---|---|
| Unary | `rpc GetStock(Req) returns (Reply)` | Normal request/response: price lao, user lao |
| Server streaming | `returns (stream Reply)` | Server lagataar updates bheje: stock changes, LLM tokens, badi file chunks mein |
| Client streaming | `rpc Upload(stream Rec) returns (Summary)` | Client bahut saare records bheje, end mein ek summary: metrics/log upload |
| Bidirectional streaming | `stream` dono taraf | Dono independently bolein: chat, live location, multiplayer game sync |

REST mein streaming ke liye alag mechanisms chahiye (SSE, WebSocket); gRPC mein ye contract ka hi hissa hai.

### Java mein kaisa dikhta hai

Generated code ke saath server aur client roughly aise dikhte hain (Spring Boot mein Spring gRPC project ya grpc-java seedha):

```java nocheck
// Server: extend the generated base class
public class InventoryGrpcService extends InventoryServiceGrpc.InventoryServiceImplBase {

    @Override
    public void getStock(GetStockRequest req, StreamObserver<StockReply> out) {
        int qty = stockRepository.quantityOf(req.getSku(), req.getWarehouseId());
        out.onNext(StockReply.newBuilder().setSku(req.getSku()).setQuantity(qty).build());
        out.onCompleted();
    }
}

// Client: blocking stub, always with a deadline
ManagedChannel channel = ManagedChannelBuilder.forTarget("dns:///inventory:9090")
        .usePlaintext()            // only inside a trusted network or mesh with mTLS
        .build();
InventoryServiceGrpc.InventoryServiceBlockingStub stub = InventoryServiceGrpc.newBlockingStub(channel);

StockReply reply = stub.withDeadlineAfter(200, TimeUnit.MILLISECONDS)
        .getStock(GetStockRequest.newBuilder().setSku("SKU-42").setWarehouseId("BLR-1").build());
```

Koi JSON mapping nahi, koi URL string nahi, koi manual HTTP client nahi. Type galat hai toh compile time pe pata chal jaata hai.

### Deadlines aur cancellation

gRPC mein by default **koi deadline nahi hoti**: client hamesha wait kar sakta hai. Production mein har call pe deadline lagao.

Asli taakat **propagation** mein hai. Order service ne 300 ms deadline ke saath Inventory ko call kiya, Inventory ne andar Pricing ko call kiya. grpc-java mein bachi hui deadline (jaise 250 ms) automatically aage chali jaati hai. Client ne cancel kiya ya deadline nikal gayi, toh poori chain mein kaam cancel ho jaata hai. Fayda: koi service us request pe mehnat nahi karti jiska jawab sunne wala ab koi nahi.

```mermaid
sequenceDiagram
    participant O as Order service
    participant I as Inventory
    participant P as Pricing
    O->>I: GetStock, deadline 300 ms
    I->>P: GetPrice, bachi hui deadline 250 ms
    Note over O: 300 ms khatam
    O--xI: Cancelled
    I--xP: Cancellation propagate
```

REST mein ye sab manually karna padta hai (timeouts har client pe alag, koi standard propagation nahi).

### Status codes, metadata, interceptors

gRPC ke apne 17 status codes hain (HTTP status nahi). Main wale aur unke HTTP "cousins":

| gRPC code | Kab | HTTP jaisa |
|---|---|---|
| `OK` | Success | 200 |
| `INVALID_ARGUMENT` | Input galat | 400 |
| `UNAUTHENTICATED` | Credentials missing/invalid | 401 |
| `PERMISSION_DENIED` | Allowed nahi | 403 |
| `NOT_FOUND` | Resource nahi mila | 404 |
| `ALREADY_EXISTS` | Duplicate create | 409 |
| `FAILED_PRECONDITION` | System ki state allow nahi karti | 400/409 |
| `RESOURCE_EXHAUSTED` | Rate limit / quota | 429 |
| `DEADLINE_EXCEEDED` | Deadline nikal gayi | 504 |
| `UNAVAILABLE` | Service temporarily down; retry safe | 503 |
| `INTERNAL` | Server bug | 500 |

- **Metadata**: HTTP headers jaisa key-value data (auth token, trace id, tenant id).
- **Interceptors**: Spring ke filters/interceptors jaisa cross-cutting layer, client aur server dono side: logging, auth, metrics, tracing, retries.

### gRPC ki kamzoriyan

1. **Browser seedha gRPC nahi bol sakta.** Browser JavaScript ko HTTP/2 frames aur trailers ka control nahi milta. Workaround: **gRPC-Web** (beech mein Envoy jaisa proxy translate karta hai; sirf unary aur server streaming support), ya **Connect** protocol (Buf ka; HTTP/1.1 aur HTTP/2 dono pe chalta hai, browser-friendly). Isliye public/browser APIs ke liye REST ya GraphQL zyada common hain.
2. **Debugging mushkil.** Binary payload `curl` se padh nahi sakte. `grpcurl`, Postman ka gRPC support aur server reflection chahiye.
3. **Schema coupling.** Har client ke paas `.proto` ka sahi version hona chahiye; shared proto repo aur CI mein breaking-change checks (jaise `buf breaking`) lagte hain.
4. **Load balancing gotcha.** gRPC ek long-lived HTTP/2 connection pe saari calls multiplex karta hai. Agar beech mein L4 load balancer hai (jo connections balance karta hai, requests nahi), toh ek client ki saari calls ek hi backend pe jaayengi, aur naye pods ko traffic hi nahi milega. Fix: L7 (HTTP/2-aware) LB, client-side load balancing, ya server pe max connection age. Detail [hld-05](#/topic/hld-05) mein.

::: tip
REST clients ke liye gRPC service chhupani hai? **JSON transcoding**: `.proto` mein `google.api.http` annotations likho, aur gateway (grpc-gateway, Envoy ka transcoder filter) bahar REST/JSON aur andar gRPC bolta hai. Ek contract, do faces.
:::

## GraphQL: client batata hai kya chahiye

GraphQL Facebook ne 2012 mein apne mobile app ke liye banaya aur 2015 mein open-source kiya; ab ye Linux Foundation ke under GraphQL Foundation ke paas hai. Problem ye thi: News Feed screen ko ek post, uska author, comments aur unke authors chahiye the. REST mein ye 5–6 calls, aur har call zarurat se zyada data.

### Schema, query, response

Server ek **typed schema** publish karta hai (SDL, Schema Definition Language):

```graphql
type Query {
  show(id: ID!): Show
  movie(id: ID!): Movie
}

type Mutation {
  holdSeats(showId: ID!, seatIds: [ID!]!): SeatHold!
}

type Subscription {
  seatStatusChanged(showId: ID!): Seat!
}

type Show {
  id: ID!
  startsAt: String!
  screen: Screen!
  movie: Movie!
  seats(status: SeatStatus): [Seat!]!
}

type Movie { id: ID!  title: String!  durationMins: Int!  rating: Float }
type Screen { id: ID!  name: String!  theatre: Theatre! }
type Theatre { id: ID!  name: String!  city: String! }
type Seat { id: ID!  label: String!  status: SeatStatus!  price: Int! }
type SeatHold { holdId: ID!  expiresAt: String! }

enum SeatStatus { AVAILABLE HELD BOOKED }
```

Client **ek hi endpoint** (`POST /graphql`) pe query bhejta hai, aur exactly wahi fields maangta hai jo screen pe dikhane hain:

```graphql
query ShowPage($id: ID!) {
  show(id: $id) {
    startsAt
    movie { title durationMins }
    screen { name theatre { name } }
    seats(status: AVAILABLE) { label price }
  }
}
```

Response ka shape query ke shape jaisa hota hai:

```json
{
  "data": {
    "show": {
      "startsAt": "2026-12-12T18:30:00+05:30",
      "movie": { "title": "Interstellar", "durationMins": 169 },
      "screen": { "name": "Audi 3", "theatre": { "name": "PVR Phoenix" } },
      "seats": [ { "label": "A7", "price": 350 }, { "label": "A8", "price": 350 } ]
    }
  }
}
```

Teen operation types:

- **Query**: read.
- **Mutation**: write (`holdSeats`). Mutations sequentially chalte hain.
- **Subscription**: server push, usually WebSocket (`graphql-ws` protocol) ya SSE ke upar. Real-time transports [hld-03](#/topic/hld-03) mein.

### Over-fetching aur under-fetching

| Problem | REST mein | GraphQL mein |
|---|---|---|
| **Over-fetching**: zarurat se zyada data | `GET /movies/9` poora movie object (cast, crew, reviews) bhejta hai, list screen ko sirf title chahiye | Client sirf `title` maangta hai |
| **Under-fetching**: ek call kaafi nahi | Show page ke liye `/shows/812`, `/movies/9`, `/screens/3`, `/theatres/1`, `/shows/812/seats`: 5 round trips | Ek query, ek round trip |

Slow mobile network pe har round trip 100–300 ms ka ho sakta hai, isliye mobile-heavy products ko GraphQL ka ye fayda sabse zyada dikhta hai. Har naye screen ke liye backend team ko naya endpoint bhi nahi banana padta.

### Resolvers aur N+1 problem

Server pe har field ke peeche ek **resolver** function hota hai. `show` ka resolver show laata hai, `movie` ka resolver us show ki movie, aur aage. Simple hai, par ek trap hai.

Query: "Is theatre ke aaj ke 20 shows, har show ki movie ka title."

- 1 query: 20 shows lao.
- Har show ke liye `movie` resolver: 20 alag `SELECT * FROM movies WHERE id = ?`.

Total **1 + N = 21 queries**. Nested lists ho toh ye aur phat jaata hai. Ye wahi N+1 hai jo JPA lazy loading mein dikhta hai.

Fix: **DataLoader** (batching + per-request caching). Resolvers turant DB hit nahi karte, bas bolte hain "mujhe movie 9 chahiye". DataLoader us request ke saare IDs ikattha karke **ek** batch call karta hai: `SELECT * FROM movies WHERE id IN (9, 12, 15)`. Same ID do baar maanga toh cache se. 21 queries → 2.

Spring for GraphQL mein `@BatchMapping` yahi karta hai:

```java nocheck
@Controller
class ShowGraphController {

    @QueryMapping
    List<Show> showsForTheatre(@Argument String theatreId, @Argument String date) {
        return showRepository.findByTheatreAndDate(theatreId, date);
    }

    // Called once per request with all shows, instead of once per show
    @BatchMapping
    Map<Show, Movie> movie(List<Show> shows) {
        Set<String> ids = shows.stream().map(Show::movieId).collect(Collectors.toSet());
        Map<String, Movie> byId = movieRepository.findAllById(ids).stream()
                .collect(Collectors.toMap(Movie::id, m -> m));
        return shows.stream().collect(Collectors.toMap(s -> s, s -> byId.get(s.movieId())));
    }
}
```

### Caching mushkil hai

REST mein `GET /movies/9` ka ek stable URL hai: browser cache, CDN, ETag, sab free mein. GraphQL mein sab kuch usually `POST /graphql` pe jaata hai, body mein alag alag queries. HTTP caches POST body ke hisaab se cache nahi karte, toh CDN caching lagbhag khatam.

Fixes:

- **Persisted queries**: query ka text pehle se server pe register, client sirf uska hash/ID bhejta hai. Ab request `GET /graphql?id=<hash>&variables=...` ban sakti hai, jo CDN cache kar sakta hai. Payload bhi chhota.
- **APQ (Automatic Persisted Queries, Apollo)**: client pehle sirf SHA-256 hash bhejta hai; server ko nahi pata toh "not found" bolta hai, client ek baar poori query bhejta hai, server yaad rakh leta hai.
- **Client-side normalized cache** (Apollo Client, Relay): objects `id` se store hote hain, ek jagah update hua toh har screen update.
- **Server-side**: resolver level pe Redis/data caching.

### Security: har query ek alag cost

Client query khud likhta hai, toh ek malicious client aisi query bhej sakta hai:

```graphql
query {
  show(id: "1") { movie { shows { movie { shows { movie { shows { seats { label } } } } } } } }
}
```

Ek request, lakhon resolver calls. REST mein har endpoint ka cost tumhe pata hota hai, GraphQL mein nahi. Bachav:

- **Depth limit** (jaise max 8 levels) aur **complexity/cost limit** (har field ka weight, total budget per query).
- List fields pe mandatory pagination (`first: 20`).
- **Trusted documents / persisted query allowlist**: first-party apps ke liye sirf pehle se approved queries chalne do, baaki reject. Sabse strong bachav.
- Production mein introspection band karna (public API na ho toh).
- Rate limiting requests ki ginti se nahi, **query cost** se.

### Errors aur partial data

GraphQL response mein `data` aur `errors` dono saath aa sakte hain: 10 fields mein se 1 resolver fail hua toh baaki 9 ka data aa jaata hai aur `errors` array batata hai kya fail hua.

```json
{
  "data": { "show": { "startsAt": "2026-12-12T18:30:00+05:30", "movie": null } },
  "errors": [ { "message": "Movie service timed out", "path": ["show", "movie"] } ]
}
```

Traditionally GraphQL servers aise responses **HTTP 200** ke saath bhejte hain. Matlab monitoring sirf status codes dekh ke "sab theek hai" bol dega; errors ko alag se track karna padta hai. Naya GraphQL-over-HTTP spec (`application/graphql-response+json`) parse/validation errors ke liye 4xx allow karta hai, par field-level partial errors ab bhi 200 ke saath hi aate hain.

### Federation: bahut saari teams, ek graph

Ek company mein 30 teams hain: shows, payments, users, offers. Ek single GraphQL server sab ka code rakhe toh wo naya monolith ban jaata hai. **Federation** (jaise Apollo Federation) mein har team apna **subgraph** chalati hai, aur ek **router/gateway** sabko ek **supergraph** mein jod deta hai. Client ko ek hi schema dikhta hai, andar query plan banke alag subgraphs pe jaata hai. Ye BFF (Backend for Frontend) ka bhi ek roop hai; gateway patterns [hld-05](#/topic/hld-05) mein.

::: note
Spring ecosystem mein **Spring for GraphQL** (`spring-boot-starter-graphql`) official hai: schema files `resources/graphql` mein, aur `@QueryMapping`, `@MutationMapping`, `@SchemaMapping`, `@BatchMapping` annotations controllers mein.
:::

## Webhooks: server-to-server callback

Ab tak client server ko call kar raha tha. Kabhi ulta chahiye: **Razorpay ko tumhe batana hai ki payment capture ho gaya**. Tum har second poll karo ("payment hua kya?") ye wasteful hai. **Webhook** = tum apna ek URL register karte ho, aur event hone par provider us URL pe `POST` bhejta hai.

Design checklist (dono taraf ke liye):

- **Signature verify karo**: provider body ka HMAC (shared secret se) header mein bhejta hai. Bina verify kiye koi bhi fake "payment success" bhej sakta hai.
- **Jaldi 2xx lautao**: event queue mein daalo, processing async karo. Slow response = provider timeout maan ke retry karega.
- **At-least-once delivery maan ke chalo**: provider retries (exponential backoff) karta hai, toh same event do baar aa sakta hai. Event ID se dedupe karo, handler idempotent rakho.
- **Order ki guarantee nahi**: `payment.captured` se pehle `payment.refunded` aa sakta hai. Event mein timestamp/version dekho, ya provider ki API se latest state fetch karo.
- Missed events ke liye reconciliation: periodic "list events since X" API call.

## Head-to-head comparison

| | REST | gRPC | GraphQL |
|---|---|---|---|
| Style | Resources + HTTP methods | Remote function calls | Query language over a typed graph |
| Transport | HTTP/1.1, 2, 3 | HTTP/2 | Usually HTTP (POST), subscriptions WebSocket/SSE pe |
| Payload | JSON (mostly) | Protobuf binary | JSON |
| Contract | Optional (OpenAPI) | Mandatory (`.proto`), codegen | Mandatory (schema SDL), strongly typed |
| Endpoints | Bahut saare URLs | Service + methods | Ek endpoint |
| Streaming | Built-in nahi (SSE/WebSocket alag) | First-class: server, client, bidi | Subscriptions |
| Browser support | Native | Proxy chahiye (gRPC-Web / Connect) | Native |
| HTTP caching | Excellent (GET + URL) | Practically nahi | Kamzor (persisted queries se behtar) |
| Performance | Achha | Sabse fast, sabse chhota payload | Network calls kam, server pe resolver overhead |
| Error model | HTTP status + Problem Details | 17 gRPC status codes | 200 + `errors` array, partial data |
| Debugging | `curl`, browser, sabse easy | `grpcurl`, reflection | GraphiQL / playground, achha tooling |
| Best for | Public APIs, CRUD, simple integrations | Internal service-to-service, low latency, polyglot | Many clients with different data needs, mobile, BFF |

## Decision guide

```mermaid
flowchart TD
    A[Kaun call karega?] --> B{Bahar ke developers ya partners?}
    B -->|Haan| R[REST + OpenAPI]
    B -->|Nahi| C{Internal service-to-service?}
    C -->|Haan| G[gRPC]
    C -->|"Nahi, apne web/mobile apps"| D{Screens ko alag alag data shapes chahiye?}
    D -->|"Haan, bahut saare clients"| Q[GraphQL ya BFF]
    D -->|"Nahi, simple CRUD"| R
```

- **Public API, partners, webhooks**: REST. Har language mein bina extra tooling chalta hai, HTTP caching milti hai, docs aur debugging easy.
- **Internal microservices, high QPS, low latency, streaming**: gRPC. Strict contract, codegen, deadlines, chhota payload.
- **Bahut saare frontends (Android, iOS, web, TV) jinko alag data chahiye**: GraphQL, ya har client ke liye ek BFF (REST). GraphQL tab worth hai jab screens zyada aur tezi se badalte hon.
- **Simple CRUD app, ek frontend**: REST. GraphQL ka extra complexity (N+1, caching, security) yahan faltu hai.
- Real systems mix karte hain: mobile app → GraphQL/BFF → andar gRPC → bahar partners ke liye REST + webhooks.

::: interview
Interviewer poochhe "gRPC kyun nahi?" ya "GraphQL kyun nahi?", toh trade-off bolo, opinion nahi. Example: "Ye public API hai, merchants ko curl se test karna hai aur responses CDN pe cache honge, isliye REST. Internal Order → Inventory calls high QPS pe hain aur hume deadline propagation chahiye, wahan gRPC."
:::

## Interview angle: API section kaisa dikhe

### Worked example: BookMyShow

Functional requirements maan lo: city + movie se shows dekhna, seat map dekhna, seats ko kuch minute hold karna, payment karke booking confirm karna, apni bookings dekhna.

| # | Endpoint | Request | Response / errors |
|---|---|---|---|
| 1 | `GET /v1/movies/{movieId}/shows?city=mumbai&date=2026-12-12` | | `200` shows list (theatre, screen, time, min price) |
| 2 | `GET /v1/shows/{showId}/seats` | | `200` seat map: `{seatId, label, status, price}` |
| 3 | `POST /v1/shows/{showId}/holds` | `{seatIds: [...]}` | `201 {holdId, expiresAt}` · `409` agar koi seat already held/booked |
| 4 | `POST /v1/bookings` | Header `Idempotency-Key`, body `{holdId, paymentToken}` | `201 {bookingId, status: CONFIRMED}` · `202` agar payment async confirm hoga · `410 Gone` agar hold expire ho gaya |
| 5 | `GET /v1/users/me/bookings?cursor=...&limit=20` | | `200 {items, nextCursor}` |

Is table ke saath 30-second ki explanation:

- **Hold aur booking alag resources** hain, kyunki seat ko payment ke dauraan temporary lock chahiye (hold ka TTL, maan lo 10 minute). Ye deep dive ka seed hai: "double booking kaise rokoge?"
- **`POST /bookings` pe idempotency key**, kyunki payment wala retry duplicate booking/charge na kare.
- **Seat conflict = 409**, validation galti = 400, hold expire = 410.
- **Bookings list cursor-paginated**, kyunki history badhti rehti hai.
- Seat map live update chahiye toh baad mein bolo: "seat status changes WebSocket/SSE se push karenge" ([hld-03](#/topic/hld-03)).
- Auth sab pe `Authorization: Bearer <token>`; user id token se aati hai, body se nahi (isliye `/users/me/...`).

### Chhota example: URL shortener

```http
POST /v1/urls
{"longUrl": "https://example.com/some/very/long/path", "customAlias": null, "expiresAt": null}
→ 201 Created  {"shortCode": "aZ3x9Q", "shortUrl": "https://sho.rt/aZ3x9Q"}
→ 409 Conflict  if customAlias is taken

GET /{shortCode}
→ 302 Found  Location: https://example.com/some/very/long/path
→ 404 Not Found  if unknown or expired
```

Redirect wala endpoint versioned nahi hai (`/aZ3x9Q`, `/v1/aZ3x9Q` nahi), kyunki short URL hi product hai aur wo hamesha chalna chahiye. 301 vs 302 ka trade-off chapter 1 mein dekha tha.

::: interview
API section ke end pe ek line bolo jo aage ka bridge bane: "Read path (`GET /shows`, `GET /seats`) bahut heavy hai, write path (`POST /holds`, `POST /bookings`) kam par consistency-critical. Isliye design mein reads ke liye cache, aur seat hold ke liye strong consistency rakhenge." Isse interviewer ko dikhta hai ki tum API se seedha architecture tak soch rahe ho.
:::

::: interview
Agar interviewer poochhe "REST hi kyun?", toh short answer: "Ye client-facing API hai, browser aur mobile dono use karenge, aur GET responses cache honge. Internal services ke beech main gRPC use karunga." Ek sentence, trade-off ke saath, phir aage badho.
:::

## Quick recap

- API contract ek promise hai: implementation badlo, contract mat todo. Mobile apps ke purane versions saalon chalte hain.
- HLD interview mein API step = 4–6 core endpoints: method + path + key fields + response + main errors.
- REST: nouns as resources, methods se actions, nesting 1 level. Non-CRUD actions ko resource banao ya `:action` sub-path.
- Pagination: offset simple par deep pages slow aur live data pe duplicates/skips; cursor/keyset stable aur constant cost, opaque token ke saath.
- Versioning: additive changes safe, breaking pe naya major version (`/v1` → `/v2`), deprecation period ke saath.
- Errors: RFC 9457 Problem Details (`application/problem+json`), Spring mein `ProblemDetail`.
- POST retries ke liye `Idempotency-Key`; slow jobs ke liye `202` + status resource; bulk endpoints mein limit aur partial failure define karo.
- gRPC: protobuf (field numbers, kabhi reuse nahi, `reserved`), HTTP/2, codegen, 4 RPC types, deadlines with propagation. Browser aur debugging kamzor, L4 LB ke saath connection-level imbalance.
- GraphQL: ek endpoint, client fields chunta hai, over/under-fetching khatam. N+1 → DataLoader, caching → persisted queries, security → depth/cost limits aur allowlist. Errors 200 ke saath, partial data.
- Webhooks: signature verify, jaldi 2xx, at-least-once maan ke idempotent handler.
- Public → REST, internal → gRPC, many clients with different needs → GraphQL/BFF.

::: card
@q API contract kya hai aur use todna itna mehenga kyun hai?
@a Contract server ka promise hai: endpoints, request/response shapes, errors aur unka matlab. Clients isi pe code likhte hain. Web app ek deploy mein update ho jaata hai, par purane mobile app versions mahino tak chalte hain aur public API ke clients (merchants) tumhare control mein hi nahi. Isliye implementation badlo, contract additive tareeke se evolve karo, breaking change sirf naye version mein.
:::

::: card
@q HLD interview ke API step mein kya likhte ho?
@a 4–6 core endpoints, har ek functional requirement se mapped: method + path, important request fields (aur headers jaise Idempotency-Key), response shape, main error codes (409, 404, 429), aur jahan relevant ho pagination aur auth. Admin ya settings jaise endpoints skip. End mein ek line jo read-heavy vs write-critical paths ko design se jode.
:::

::: card
@q REST mein resources ko kaise naam dete ho? Non-CRUD action jaise "cancel order" kaise model karoge?
@a Plural nouns (`/orders`, `/orders/9876`), lowercase-hyphen, opaque IDs, nesting max 1 level (`/users/7/orders`). Action HTTP method batata hai, URL nahi. Cancel jaise action ko resource bana do (`POST /orders/9876/cancellations`) ya pragmatic sub-path (`POST /orders/9876:cancel`). Bas GET se kabhi state change nahi.
:::

::: card
@q Offset pagination ki problems kya hain? Cursor pagination kaise fix karta hai?
@a Offset: `OFFSET 1000000` pe DB saari skip ki gayi rows padh ke phenkta hai, toh deep pages slow; aur beech mein inserts/deletes hue toh duplicates ya skipped rows. Cursor/keyset: pichle page ki last row ki sort key (created_at, id) se `WHERE (created_at, id) < (?, ?) ORDER BY ... LIMIT n`. Index seek se har page same cost, live data pe stable. Trade-off: random page jump nahi.
:::

::: card
@q Cursor ko opaque token kyun banate hain, aur tie-breaker kyun chahiye?
@a Opaque (Base64) token client ko andar ki sort key parse ya edit karne se rokta hai, aur server kal sort key ya format badal sake bina contract tode. Tie-breaker (unique id) isliye kyunki do rows ka same created_at ho sakta hai; sirf timestamp pe cursor ho toh rows skip ya repeat ho jaati hain. Limit+1 fetch karke `hasMore` bhi pata chalta hai.
:::

::: card
@q Kaunse API changes breaking hain aur kaunse safe?
@a Safe: response mein naya optional field, naya endpoint, naya optional request field, enum mein naya value (agar clients unknown handle karein). Breaking: field hatana/rename, type badalna, naya required field, status code ya error format badalna, field ka matlab/unit badalna. Rule: add karo, hatao ya badlo mat; clients tolerant reader banein (unknown fields ignore).
:::

::: card
@q API versioning ke tareeke aur unke trade-offs?
@a URI path (`/v1/orders`): sabse simple, visible, routing easy, par version URI ka hissa ban jaata hai. Header (`API-Version: 2`): URIs saaf, par test karna mushkil aur caches ko Vary chahiye. Media type (`Accept: application/vnd.x.v2+json`): purist, par complex. Practically URI versioning sabse common; version sirf breaking changes pe, deprecation period aur Sunset header ke saath.
:::

::: card
@q RFC 9457 Problem Details kya hai?
@a HTTP APIs ke errors ka standard JSON format, media type `application/problem+json`. Fields: `type` (error category ka URI, client isi pe branch kare), `title`, `status`, `detail`, `instance`, plus custom fields. Purane RFC 7807 ko replace karta hai. Spring mein `ProblemDetail` class aur `spring.mvc.problemdetails.enabled=true`. Stack traces kabhi client ko nahi.
:::

::: card
@q Long-running operation (video transcode, bada export) ki API kaise design karoge?
@a `POST /exports` turant `202 Accepted` + `Location: /exports/77` lautata hai; kaam queue se worker karta hai. Client job resource poll karta hai (`Retry-After` ke saath) ya webhook/WebSocket se completion sunta hai. Job state PENDING → RUNNING → DONE/FAILED, result URL ya error ke saath. Request ko minutes tak khula rakhna galat hai: LB/gateway timeouts aur toote connections.
:::

::: card
@q HATEOAS aur Richardson maturity model kya hai?
@a Richardson levels: 0 = ek URL, sab POST (RPC over HTTP); 1 = alag resources; 2 = resources + sahi HTTP methods aur status codes (aaj ki zyada tar APIs); 3 = HATEOAS, yaani response mein links jo agle possible actions batate hain (order shipped toh cancel link gayab). Level 3 elegant hai par kam APIs poora karti hain; interview mein Level 2 + kuch links kaafi.
:::

::: card
@q gRPC REST se fast kyun hai?
@a Protobuf binary encoding: wire pe field names nahi, sirf field numbers + compact values, toh payload JSON se kai guna chhota aur parse fast. HTTP/2: ek connection pe multiplexing, header compression, connection setup ka overhead nahi. Plus codegen se koi manual JSON mapping nahi. Isliye high-QPS internal calls ke liye best.
:::

::: card
@q Protobuf schema ko backward-compatible kaise evolve karte hain?
@a Naye fields naye numbers ke saath add karo: purane clients unknown fields ignore karte hain, naye clients missing fields ka default dekhte hain. Field hatao toh uska number (aur naam) `reserved` karo. Kabhi field number reuse ya change mat karo, type incompatibly mat badlo: purana client naye data ko galat matlab se padhega. Rename binary mein safe hai (naam wire pe nahi jaata) par JSON mapping tod sakta hai.
:::

::: card
@q gRPC ke 4 RPC types example ke saath batao.
@a Unary: ek request, ek response (GetStock). Server streaming: ek request, bahut responses (stock updates, LLM tokens). Client streaming: bahut requests, end mein ek response (metrics upload). Bidirectional: dono taraf independent streams (chat, live location). Streaming `.proto` contract mein `stream` keyword se, HTTP/2 streams ke upar.
:::

::: card
@q gRPC deadlines aur propagation kyun important hain?
@a gRPC mein default koi deadline nahi, client hamesha wait kar sakta hai, toh har call pe deadline lagao. Propagation: service A ne 300 ms deadline di, B ne andar C ko call kiya toh bachi hui deadline aage jaati hai; timeout ya client cancel pe poori chain cancel hoti hai. Isse koi service us request pe resources waste nahi karti jiska jawab ab koi nahi sunega.
:::

::: card
@q gRPC ki limitations kya hain?
@a (1) Browser native gRPC nahi bol sakta (HTTP/2 frames/trailers ka access nahi), gRPC-Web proxy ya Connect chahiye. (2) Binary payload, curl se debug nahi; grpcurl/reflection chahiye. (3) `.proto` sharing aur versioning ka overhead. (4) Long-lived HTTP/2 connections ki wajah se L4 LB connection-level balance karta hai, ek backend pe saara traffic; L7 LB, client-side LB ya max connection age chahiye.
:::

::: card
@q GraphQL over-fetching aur under-fetching kaise solve karta hai?
@a Over-fetching: REST endpoint fixed poora object bhejta hai chahe screen ko 2 fields chahiye; GraphQL mein client sirf wahi fields maangta hai. Under-fetching: ek screen ke liye REST mein 5 calls (show, movie, screen, theatre, seats); GraphQL mein ek query, ek round trip. Slow mobile networks pe sabse bada fayda, aur naye screen ke liye naya endpoint nahi banana padta.
:::

::: card
@q GraphQL mein N+1 problem kya hai aur DataLoader kaise fix karta hai?
@a Har field ka resolver alag chalta hai: 20 shows laaye, phir har show ke movie resolver ne alag query maari, 1 + 20 queries. DataLoader resolvers ke maange IDs ek request ke andar ikattha karke ek batch call karta hai (`WHERE id IN (...)`) aur per-request cache rakhta hai, toh 21 queries → 2. Spring for GraphQL mein `@BatchMapping`.
:::

::: card
@q GraphQL mein caching aur security ki challenges kya hain?
@a Caching: sab POST /graphql pe, URL same, body alag, toh HTTP/CDN caching kaam nahi karti. Fix: persisted queries/APQ (hash se GET request, CDN cacheable), client normalized cache, server resolver caching. Security: client arbitrary nested query bhej sakta hai jo lakhon resolvers chala de. Fix: depth limit, cost/complexity limit, list pagination, trusted documents allowlist, cost-based rate limiting.
:::

::: card
@q GraphQL errors REST se kaise alag hain?
@a GraphQL response mein `data` aur `errors` dono ho sakte hain: ek resolver fail hua toh baaki fields ka data aa jaata hai (partial data) aur `errors` mein path ke saath reason. Traditionally ye HTTP 200 ke saath aata hai, toh sirf status codes pe monitoring errors miss kar degi. Naya GraphQL-over-HTTP spec parse/validation errors pe 4xx allow karta hai, par field errors ab bhi 200.
:::

::: card
@q Webhook receiver design karte waqt kya dhyan rakhoge?
@a HMAC signature verify karo (warna koi bhi fake event bhej de), jaldi 2xx lautao aur processing queue se async karo, at-least-once delivery maan ke event ID se dedupe aur idempotent handler, order ki guarantee nahi toh timestamp/version dekho ya provider se latest state fetch karo, aur missed events ke liye periodic reconciliation.
:::

::: card
@q REST, gRPC aur GraphQL mein kab kya choose karoge?
@a Public/partner APIs aur simple CRUD: REST (universal, HTTP caching, easy debugging). Internal service-to-service, high QPS, streaming, polyglot: gRPC (protobuf, HTTP/2, codegen, deadlines). Bahut saare frontends jinko alag data shapes chahiye (mobile, web, TV): GraphQL ya BFF. Real systems mix karte hain: app → GraphQL/BFF → andar gRPC → partners ke liye REST + webhooks.
:::

::: quiz
@q Ek feed API `OFFSET` pagination use karti hai. User page 1 padh raha tha, tabhi feed mein 3 naye posts upar aa gaye. Page 2 kholne pe kya hoga?
@options
- Page 2 bilkul sahi aayega
- Page 1 ke last 3 posts page 2 mein dobara dikhenge
- Page 2 khaali aayega
- DB error aayega
@answer 2
@explain Naye posts ne saari rows ko 3 position neeche khiska diya, toh `OFFSET 20` ab un rows se shuru hota hai jo pehle page 1 ke end mein thi. Cursor pagination value se chalta hai, position se nahi, isliye ye problem nahi hoti.
:::

::: quiz
@q Kaunsa API change backward-compatible (non-breaking) hai?
@options
- Response field `price` ko `amount` rename karna
- Request mein naya required field jodna
- Response mein naya optional field `discount` jodna
- `price` ka type string se number karna
@answer 3
@explain Naya optional response field purane clients ignore kar dete hain (tolerant reader). Rename, type change aur naya required request field, teeno purane clients ko tod dete hain.
:::

::: quiz
@q Protobuf message se field 3 hata diya. Aage kya karna sahi hai?
@options
- Field 3 ka number agle naye field ko de do
- Field 3 ka number aur naam `reserved` kar do
- Baaki fields ke numbers ek ek ghata do
- Kuch nahi, protobuf khud handle karega
@answer 2
@explain Number reuse kiya toh purane clients naye data ko purane field ke matlab se padhenge: silent corruption. `reserved` compiler ko wo number dobara use karne se rok deta hai. Numbers renumber karna toh har field ko tod dega.
:::

::: quiz
@q gRPC call bina deadline ke bheji aur server hang ho gaya. Default behaviour kya hai?
@options
- 30 second baad automatic timeout
- Client indefinitely wait kar sakta hai, kyunki default koi deadline nahi
- gRPC turant UNAVAILABLE deta hai
- Load balancer request doosre server pe bhej deta hai
@answer 2
@explain gRPC mein default deadline nahi hoti. Isliye har call pe `withDeadlineAfter(...)` lagao; deadline aage ki calls mein propagate bhi hoti hai.
:::

::: quiz
@q React web app ko seedha browser se ek gRPC service call karni hai. Kya chahiye?
@options
- Kuch nahi, browsers HTTP/2 support karte hain toh gRPC bhi chalega
- gRPC-Web (proxy ke saath) ya Connect jaisa browser-friendly protocol
- WebSocket pe protobuf bhejna mandatory hai
- Service ko GraphQL mein convert karna padega
@answer 2
@explain Browser JS ko HTTP/2 frames aur trailers ka control nahi milta, jo gRPC ko chahiye. gRPC-Web (Envoy jaisa proxy translate karta hai, unary + server streaming) ya Connect protocol iska standard workaround hai.
:::

::: quiz
@q GraphQL query 50 orders laati hai aur har order ka customer bhi. Server 51 DB queries chala raha hai. Fix kya hai?
@options
- Query depth limit lagao
- DataLoader / batch loading, taaki saare customers ek `IN (...)` query mein aayein
- Persisted queries use karo
- Response ko HTTP cache karo
@answer 2
@explain Ye N+1 problem hai: har order ka customer resolver alag query maar raha hai. DataLoader ek request ke saare customer IDs ikattha karke ek batch query chalata hai. Depth limit aur persisted queries security/caching ke tools hain, N+1 ke nahi.
:::

::: quiz
@q GraphQL API ki responses CDN pe cache nahi ho rahi. Sabse effective fix kya hai?
@options
- Har query ko `POST /graphql` pe hi bhejte raho
- Persisted queries, taaki request `GET` + hash/ID ban jaaye jo CDN cache kar sake
- Introspection band karo
- Subscriptions use karo
@answer 2
@explain CDNs POST body ke hisaab se cache nahi karte. Persisted queries (ya APQ) ke saath client query ka hash GET request mein bhejta hai, jo stable URL banta hai aur cache ho sakta hai.
:::

::: quiz
@q Video transcode API ko 3–5 minute lagte hain. `POST /v1/transcodes` ka best response kya hai?
@options
- Connection 5 minute khula rakho aur end mein `200`
- `202 Accepted` + `Location` header mein job status resource ka URL
- `201 Created` turant, transcoded video ke URL ke saath
- `503`, client baad mein retry kare
@answer 2
@explain Kaam async hai, toh turant `202` aur ek job resource do jise client poll kare (ya webhook/push se completion bhejo). Lamba khula connection LB/gateway timeouts mein marega, aur `201` jhooth hoga kyunki video abhi bana hi nahi.
:::

::: quiz
@q Payment provider tumhare webhook endpoint pe `payment.captured` event do baar bhej deta hai. Sahi design kya hai?
@options
- Provider ko complain karo, ye bug hai
- Event ID se dedupe karo aur handler idempotent rakho, kyunki delivery at-least-once hoti hai
- Doosra event 500 lauta ke reject karo
- Signature verification band kar do taaki processing fast ho
@answer 2
@explain Webhooks retries ke saath at-least-once deliver hote hain, toh duplicates normal hain. Event ID store karke dedupe karo; 500 lautane se provider aur retries karega, aur signature verification kabhi band nahi karte.
:::
