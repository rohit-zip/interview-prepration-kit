# Rendering: SSR, SSG, ISR

Ab tak tumne Server aur Client Components dekhe ([react-10](#/topic/react-10)): kaunsa code kahan chalta hai. Ye chapter ek level upar ka sawaal poochta hai: **HTML kab banta hai, kahan banta hai, aur kitni der tak valid rehta hai?** Interview mein ye aise aata hai: "SSR aur SSG mein farak?", "ISR andar se kaise kaam karta hai?", "hydration kya hai aur slow kyun hai?", "e-commerce product page ke liye kaunsi strategy?", "Next.js kaise decide karta hai ki route static hai ya dynamic?". Aage: pehle saari strategies as concepts (CSR, SSR, SSG, ISR, streaming SSR, Partial Prerendering) timelines ke saath, ek badi comparison table, Core Web Vitals aur CDN se mapping; phir hydration (cost, "TTI gap", mismatch, selective hydration); phir React ke real server renderer se streaming aur PPR ke runnable demos; ek ISR/stale-while-revalidate ka toy model; phir Next.js 16 ka decision logic, **dono** models mein: purana (route segment config + `fetch` options, jo bahut saare codebases mein abhi bhi hai) aur naya Cache Components model (`'use cache'` + PPR, jo 16.4 se recommended hai); ISR in practice (time-based aur on-demand), `generateStaticParams`, Edge vs Node runtime, paanch real pages ke liye strategy, Spring MVC + HTTP caching se comparison, aur traps. Caching APIs ki poori depth (`'use cache'` variants, `cacheLife` profiles, cache handlers) [react-13](#/topic/react-13) mein hai; Server Actions se revalidation [react-12](#/topic/react-12) mein.

::: note
Saare `tsx run` demos React 19.3 ke **asli** server renderer (`react-dom/server`, `react-dom/static`) pe Node mein chalaye gaye hain. Next.js server yahan nahi chal sakta, isliye Next.js code `tsx` blocks mein hai jo installed `next@16.5.1` types ke against type-check hote hain, aur Next ka caching behaviour prose, tables, timelines aur ek clearly-labelled toy model se samjhaya gaya hai.
:::

## Asli sawaal: HTML kab aur kahan banta hai?

Har rendering strategy teen sawaalon ka jawab hai:

1. **Kab?** Build time pe (ek baar), har request pe, ya background mein (kabhi-kabhi)?
2. **Kahan?** Server pe, browser mein, ya CDN pe rakha hua ready-made?
3. **Kitna?** Poora page ek saath, ya pehle ek shell aur baaki tukdon mein?

Spring Boot wale dimaag se socho: Thymeleaf controller har request pe HTML banata hai (SSR). `index.html` ko `static/` folder mein rakh do toh woh build time ka HTML hai (SSG). React SPA jo JSON API call karti hai, woh browser mein HTML banati hai (CSR). Baaki strategies inhi ke mix hain.

### CSR: Client-Side Rendering (SPA)

Server ek lagbhag khaali HTML bhejta hai (`<div id="root"></div>` + script tag). Browser JS download karta hai, chalata hai, API se data laata hai, tab UI banta hai.

```text
Browser                         Server / CDN                    API
  | GET /products/42  --------->  |
  | <--- empty shell + bundle.js  |   (static file, very fast TTFB)
  | download + parse + run JS     |
  | GET /api/products/42  ------------------------------------> |
  | <--------------------------------------------- JSON -------- |
  | render UI                     |
  | first meaningful paint   (late: after JS + API round trip)
```

Fayde: server sasta (sirf static files), page ke andar navigation fast, deploy simple. Nuksaan: user ko pehle kuch nahi dikhta (white screen / spinner), bada JS bundle, aur SEO/social previews ke liye crawler ko khaali HTML milta hai (Google JS render kar leta hai par delay aur budget ke saath; bahut saare link-preview bots nahi karte).

### SSR: Server-Side Rendering (har request pe)

Server har request pe data fetch karta hai, components render karta hai, aur **poora HTML** bhejta hai. Browser turant dikhata hai; phir JS aake **hydrate** karta hai (event handlers jodta hai).

```text
Browser                         Server                          DB / API
  | GET /products/42  --------->  |
  |                               | fetch data  --------------->  |
  |                               | <---------------------------- |
  |                               | render HTML
  | <------------- full HTML ---  |   (TTFB = data time + render time)
  | paint (content visible)       |
  | download JS, hydrate          |
  | interactive                   |
```

Fresh data har request pe, personalisation possible (cookies padh sakte ho), SEO best. Par har request server ko CPU deta hai, aur **TTFB = sabse slow query**: ek 2-second query poore page ko 2 second rok deti hai.

### SSG: Static Site Generation (build pe)

`next build` ke time HTML ek baar ban jaata hai, files ki tarah CDN pe rakha jaata hai. Request aaye toh bas file serve.

```text
next build:  fetch data -> render -> /products/42.html  (stored, pushed to the CDN)

Browser                         CDN edge (near the user)
  | GET /products/42  --------->  |
  | <---------- ready HTML -----  |   (TTFB: a few ms, no server work)
  | paint, then hydrate           |
```

Sabse fast aur sabse sasta, par data utna hi fresh jitna last build. 10 lakh product pages ho toh build ghanton ka, aur price badla toh rebuild?

### ISR: Incremental Static Regeneration

SSG + background refresh. Page static hai aur cache se serve hota hai, par ek **revalidate window** ke baad agli request ko purana (stale) page milta hai **aur** server background mein naya page bana leta hai. Uske baad wale users ko naya page milta hai. Ye wahi **stale-while-revalidate** idea hai jo HTTP caching mein hai ([hld-13](#/topic/hld-13)).

```text
revalidate = 60 s

t=0    build: page v1 cached
t=10   request -> v1 (HIT, fresh)
t=61   request -> v1 (STALE)  + background render of v2 starts
t=62   request -> v1 (STALE)    (still rendering, nobody waits)
t=64   v2 replaces v1 in the cache
t=70   request -> v2 (HIT)
```

Pages ko build ke time banana zaroori bhi nahi: pehli request pe ban ke cache ho sakte hain. Isliye "incremental".

### Streaming SSR

SSR ka problem tha "TTFB = sabse slow query". Streaming mein server pehle **shell** bhej deta hai (layout, heading, `<Suspense>` fallbacks), aur jaise jaise slow parts ready hote hain, unka HTML **usi response mein** chunks ki tarah aata hai.

```text
Browser                         Server
  | GET /products/42  --------->  |
  | <-- chunk 1: shell + "Loading reviews..."   (TTFB = shell render only)
  | paint shell                   | ...reviews query still running
  | <-- chunk 2: reviews HTML + tiny <script> that swaps it in
  | <-- chunk 3: ...              |
  | response ends                 |
```

Ek hi HTTP response hai (chunked transfer), naye requests nahi. Fayda: TTFB aur FCP data se decouple ho jaate hain.

### PPR: Partial Prerendering

Streaming SSR mein bhi shell har request pe server banata hai. PPR kehta hai: shell toh har user ke liye same hai, use **build pe hi prerender** kar do aur CDN se serve karo; sirf "holes" (cart count, "Hi Asha", personalised recommendations) request pe stream karo.

```text
next build:  prerender static shell (nav, product info, fallbacks) + remember where the holes are

Browser                    CDN / server
  | GET /products/42  --->  |
  | <-- static shell (instant, prerendered)
  |                         | resume rendering only the holes (cookies, cart...)
  | <-- hole 1 HTML + swap script
  | <-- hole 2 HTML + swap script
```

Ek route mein static aur dynamic dono: SSG jaisa TTFB, SSR jaisi personalisation. Next.js 16 mein Cache Components ka default behaviour yahi hai.

## Ek badi comparison table

| | CSR (SPA) | SSR | SSG | ISR | Streaming SSR | PPR |
|---|---|---|---|---|---|---|
| **HTML kab banta hai** | Browser mein, JS ke baad | Har request pe | Build pe, ek baar | Build pe / pehli request pe, phir background mein refresh | Har request pe, tukdon mein | Shell build pe; holes request pe |
| **TTFB** | Bahut kam (static file) | Zyada (data + render) | Bahut kam (CDN) | Bahut kam (cache se) | Kam (sirf shell) | Bahut kam (static shell) |
| **Content kab dikhta hai** | Late (JS + API ke baad) | TTFB ke baad poora | Turant | Turant | Shell turant, baaki progressively | Shell turant, holes progressively |
| **Freshness** | Hamesha fresh (client fetch) | Hamesha fresh | Last build jitna | `revalidate` window tak stale ho sakta hai | Fresh | Shell = build/cache jitna; holes fresh |
| **Server cost** | Sabse kam (API calls alag) | Sabse zyada (har request render) | Lagbhag zero | Kam (kabhi-kabhi regenerate) | Zyada (har request) | Kam-medium (sirf holes) |
| **SEO** | Kamzor | Best | Best | Best | Achha (content stream hota hai; HTML-limited bots ke liye Next blocking render karta hai) | Achha |
| **Personalisation** | Haan (client pe) | Haan (cookies) | Nahi (sabko same) | Nahi (sabko same) | Haan | Haan, sirf holes mein |
| **CDN cacheable** | Shell haan | Nahi (aam taur pe) | Haan | Haan (`s-maxage` + SWR) | Nahi | Shell haan |
| **Typical use** | Logged-in dashboards, internal tools | Search results, per-user pages | Docs, marketing, blog | Product catalog, blog with CMS | Data-heavy pages with slow parts | E-commerce PDP: static product + dynamic cart |

::: interview
"SSR vs SSG" ka crisp jawab: **dono server pe HTML banate hain; farak sirf "kab" ka hai.** SSG build time pe ek baar (sabko same, CDN se), SSR har request pe (fresh + personalised, par har request server cost). ISR beech ka raasta: static jaisa serve, time-based ya on-demand refresh. Streaming aur PPR "kitna ek saath" ka jawab hain.
:::

## Core Web Vitals aur CDN se mapping

Core Web Vitals ki detail [js-11](#/topic/js-11) mein hai; yahan sirf strategy ka asar:

| Metric | Kya naapta hai | Kaunsi strategy kaise affect karti hai |
|---|---|---|
| **TTFB** (Time To First Byte) | Request se pehle byte tak | SSG/ISR/PPR shell: CDN se, ms mein. SSR: data + render jitna. Streaming: sirf shell jitna. |
| **FCP** (First Contentful Paint) | Pehla text/image paint | CSR mein JS ke baad hi; SSR/SSG mein HTML aate hi. |
| **LCP** (Largest Contentful Paint) | Sabse bada element (hero image, title) | LCP element ko **Suspense ke bahar**/shell mein rakho. Agar woh streaming hole mein hai toh woh hole ke data ka wait karega. |
| **INP** (Interaction to Next Paint) | Click ke baad agla paint kitni der mein | Hydration main thread block karta hai. Bada bundle = lamba hydration = clicks slow. Selective hydration (Suspense boundaries) kaam tukdon mein todta hai. |
| **CLS** (Cumulative Layout Shift) | Layout kitna kooda | Fallback aur final content ka size alag ho toh swap pe layout shift. Skeleton ko asli size ka banao. CSR mein data aane pe bhi shift. |

CDN ke angle se ([hld-06](#/topic/hld-06)): CDN wahi cheez cache kar sakta hai jo **sab users ke liye same** ho. SSG, ISR aur PPR ka static shell CDN-friendly hain; per-request SSR response aam taur pe nahi (usme cookies-based content hai). Next.js ye `Cache-Control` headers set karta hai (installed 16.5 docs ke hisaab se):

| Route type | `Cache-Control` |
|---|---|
| Static (no revalidation) | `s-maxage=31536000` (1 saal) |
| ISR (time-based) | `s-maxage=<revalidate>, stale-while-revalidate=<expire - revalidate>` |
| Dynamic | `private, no-cache, no-store, max-age=0, must-revalidate` |
| `/_next/static/*` (hashed JS/CSS) | `public, max-age=31536000, immutable` |

::: warn
CDN pe cached ISR page ko `revalidateTag`/`revalidatePath` **nahi chhoote**: woh sirf Next.js server ka cache invalidate karte hain. CDN apni copy `s-maxage` khatam hone tak serve karta rahega, jab tak tum CDN ka purge API bhi call na karo (ya hosting platform ye integrate na kare).
:::

## Hydration: HTML dikh raha hai, par "zinda" nahi

SSR/SSG ne HTML bhej diya, user ko button dikh raha hai. Par us button pe `onClick` nahi hai: HTML mein functions nahi hote. **Hydration** woh step hai jab browser mein React wahi components dobara chalata hai, server wale DOM ko apne virtual tree se match karta hai, aur existing DOM nodes pe event handlers attach karta hai (DOM dobara nahi banata).

```tsx run dom
import { useState, act } from 'react';
import { renderToString } from 'react-dom/server';
import { hydrateRoot } from 'react-dom/client';

function LikeButton() {
  const [likes, setLikes] = useState(0);
  return <button onClick={() => setLikes(l => l + 1)}>Likes: {likes}</button>;
}

// 1. "Server": produce HTML
const html = renderToString(<LikeButton />);
console.log('server HTML:', html);

// 2. Browser receives the HTML: visible, but not interactive yet
const container = document.createElement('div');
container.innerHTML = html;
document.body.appendChild(container);
const button = container.querySelector('button')!;
button.click();
button.click();
console.log('clicked twice before hydration ->', button.textContent);

// 3. The JS bundle arrives and hydrates: React attaches handlers to the existing DOM
await act(async () => { hydrateRoot(container, <LikeButton />); });
console.log('same DOM node reused?', container.querySelector('button') === button);
await act(async () => { button.click(); });
console.log('clicked once after hydration ->', button.textContent);
```

```output
server HTML: <button>Likes: <!-- -->0</button>
clicked twice before hydration -> Likes: 0
same DOM node reused? true
clicked once after hydration -> Likes: 1
```

Teen cheezein dekho: server HTML mein `<!-- -->` text separators hain (React inhe hydration mein text nodes match karne ke liye use karta hai); hydration se pehle ke do clicks **kho gaye** (yahan koi handler hi nahi tha); aur hydration ke baad wahi `<button>` node reuse hua.

### "TTI gap" kyun hota hai

```text
time ->
|--- HTML arrives ---|--- JS downloads ---|--- JS parses + runs ---|--- hydrate ---|
                     ^ FCP/LCP: page LOOKS ready                                    ^ TTI: page IS ready
                     <------------------------ the "TTI gap" ---------------------->
                       (user clicks here; nothing happens, or the click is delayed)
```

Hydration ka kharcha: (1) **poora** JS bundle download (jo components server pe chal chuke, unka code bhi), (2) parse/compile, (3) har component dobara render (server pe kiya hua kaam browser mein phir se), (4) tree compare + handlers attach. Ye sab main thread pe hai, isliye beech mein click aaye toh INP kharab. SSR "fast dikhta hai" par "fast chalta" tab hai jab JS chhota ho.

React ke jawab:

- **Server Components** ([react-10](#/topic/react-10)): jo component `'use client'` nahi hai, uska JS browser mein jaata hi nahi aur woh hydrate nahi hota. Sirf client boundaries hydrate hoti hain. Hydration cost ka sabse bada fix yahi hai.
- **Selective hydration** (React 18+): har `<Suspense>` boundary ek alag hydration unit hai. React boundaries ko alag-alag tasks mein hydrate karta hai aur beech mein browser ko yield karta hai. User ne kisi abhi-tak-hydrate-nahi-hue boundary pe click kiya toh React **us boundary ko priority** deta hai, aur jo discrete events (jaise click) hydration ke dauraan aaye, unhe hydration ke baad replay karne ki koshish karta hai. (Upar ke demo mein clicks isliye khoye kyunki hydration shuru hi nahi hui thi, root bhi nahi bana tha.)
- **Islands** (ek line mein): Astro jaisa model jahan page default plain static HTML hai aur sirf chhote interactive "islands" hydrate hote hain. RSC + client boundaries lagbhag wahi idea hai, React ke tree ke andar.

### Hydration mismatch

Hydration maanta hai ki client pe pehla render **bilkul wahi** output dega jo server ne diya. Agar render mein `Date.now()`, `Math.random()`, `typeof window !== 'undefined'` branch, ya `localStorage` jaisa kuch hai toh output alag hoga:

```tsx run dom
import { act } from 'react';
import { renderToString } from 'react-dom/server';
import { hydrateRoot } from 'react-dom/client';

let isServer = true;
function Greeting() {
  // Bug: different output on server and client (like Date.now() or a window check in render)
  return <p>Rendered on: {isServer ? 'server' : 'client'}</p>;
}

const container = document.createElement('div');
container.innerHTML = renderToString(<Greeting />);
document.body.appendChild(container);
console.log('before hydration:', container.innerHTML);

isServer = false;
await act(async () => {
  hydrateRoot(container, <Greeting />, {
    onRecoverableError(error) {
      console.log('recoverable error:', (error as Error).message.split('\n')[0]);
    },
  });
});
console.log('after hydration :', container.innerHTML);
```

```output
before hydration: <p>Rendered on: <!-- -->server</p>
recoverable error: Hydration failed because the server rendered text didn't match the client. As a result this tree will be regenerated on the client. This can happen if a SSR-ed Client Component used:
after hydration : <p>Rendered on: client</p>
```

React ne mismatch pakda, server ka HTML phenka aur us tree ko **client pe dobara render** kiya: kaam double, aur user ko content "blink" karta dikhta hai. Fix: render ko deterministic rakho. Browser-only value chahiye toh pehle render mein server wala value do aur `useEffect` mein update karo, ya woh part client-only rakho. Next.js Cache Components mein `Date.now()`/`Math.random()` ko render mein seedha use karne pe dev overlay warning deta hai (aage dekhenge).

## Streaming SSR andar se: shell, phir chunks

Ab React ka asli streaming renderer chalate hain. `renderToReadableStream` (Web Streams; Node mein `renderToPipeableStream` bhi hai) ek stream deta hai; hum har chunk print karenge. React ka inline `<script>` runtime lamba hai, use chhota karke dikhaya hai.

```tsx run
import { Suspense, use } from 'react';
import { renderToReadableStream } from 'react-dom/server';

const wait = <T,>(ms: number, value: T) => new Promise<T>(r => setTimeout(() => r(value), ms));
// Two slow data sources (think: two DB queries started in parallel)
const reviews = wait(60, ['Great camera', 'Battery ok']);
const similar = wait(15, ['Pixel 9', 'Galaxy S26']);

function Reviews() {
  return <ul>{use(reviews).map(r => <li key={r}>{r}</li>)}</ul>;
}
function Similar() {
  return <p>Similar: {use(similar).join(', ')}</p>;
}

function ProductPage() {
  return (
    <main>
      <h1>Pixel 10</h1>
      <p>Price: Rs 79,999</p>
      <Suspense fallback={<p>Loading reviews...</p>}>
        <Reviews />
      </Suspense>
      <Suspense fallback={<p>Loading similar...</p>}>
        <Similar />
      </Suspense>
    </main>
  );
}

// Shorten React's inline <script> runtime so the output stays readable
const show = (html: string) => html.replace(/<script>([\s\S]*?)<\/script>/g, (_, s: string) => {
  const swap = s.match(/\$RC\("[^"]+","[^"]+"\)/);
  return swap ? `<script>${swap[0]}</script>` : '<script>/* runtime */</script>';
});

const stream = await renderToReadableStream(<ProductPage />);
const reader = stream.getReader();
const decoder = new TextDecoder();
let html = '';
for (;;) {
  const { done, value } = await reader.read();
  if (done) break;
  html += decoder.decode(value);
}
// Every flush React sends ends with an inline <script>; split there to see the pieces in arrival order.
// (Splitting the text, not printing each read(), keeps the demo stable: a busy machine can merge reads.)
html.split(/(?<=<\/script>)/).forEach((piece, i) => {
  console.log(`--- chunk ${i + 1} ---`);
  console.log(show(piece));
});
```

```output
--- chunk 1 ---
<main><h1>Pixel 10</h1><p>Price: Rs 79,999</p><!--$?--><template id="B:0"></template><p>Loading reviews...</p><!--/$--><!--$?--><template id="B:1"></template><p>Loading similar...</p><!--/$--></main><script>/* runtime */</script>
--- chunk 2 ---
<div hidden id="S:1"><p>Similar: <!-- -->Pixel 9, Galaxy S26</p></div><script>$RC("B:1","S:1")</script>
--- chunk 3 ---
<div hidden id="S:0"><ul><li>Great camera</li><li>Battery ok</li></ul></div><script>$RC("B:0","S:0")</script>
```

Line by line:

- **Chunk 1 (shell)**: heading aur price turant, aur har Suspense boundary ki jagah `<!--$?-->` marker + `<template id="B:0">` placeholder + fallback. Browser ise turant paint kar deta hai. TTFB ab 60 ms ki reviews query pe depend nahi karta.
- **Chunk 2**: `Similar` (15 ms) reviews (60 ms) se pehle ready hua, toh **pehle** aaya, chahe JSX mein woh neeche hai. Ise out-of-order streaming kehte hain. Content ek `<div hidden id="S:1">` mein aata hai aur `$RC("B:1","S:1")` script fallback ko hata ke asli content us jagah daal deta hai.
- **Chunk 3**: reviews, same tareeke se. Phir stream band.

Next.js mein ye stream aur bhi cheezein le jaata hai: `<head>` mein CSS/JS/font ke `<link>` (browser server ke "soch" time mein hi assets download karne lagta hai), aur RSC payload ke inline scripts jinse client hydrate karta hai (implementation detail, version ke saath badalti hai). Client-side navigation pe HTML nahi, sirf RSC payload aata hai.

### Next.js mein: `loading.tsx` aur `<Suspense>`

`loading.tsx` file segment ke `page.tsx` ko automatically ek `<Suspense>` mein wrap kar deti hai, jiska fallback tumhara loading component hai:

```tsx
// app/products/[id]/loading.tsx
export default function Loading() {
  return <div className="skeleton" style={{ height: 480 }}>Loading product...</div>;
}
```

Granular control ke liye `<Suspense>` khud lagao, taaki ek slow widget poore page ko skeleton na bana de:

```tsx
// app/products/[id]/page.tsx
import { Suspense } from 'react';

type Review = { id: string; text: string };

async function Reviews({ productId }: { productId: string }) {
  const res = await fetch(`https://api.example.com/products/${productId}/reviews`);
  const reviews: Review[] = await res.json();
  return <ul>{reviews.map(r => <li key={r.id}>{r.text}</li>)}</ul>;
}

export default async function ProductPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <main>
      <h1>Product {id}</h1>
      {/* LCP content stays outside Suspense, in the shell */}
      <Suspense fallback={<p style={{ minHeight: 200 }}>Loading reviews...</p>}>
        <Reviews productId={id} />
      </Suspense>
    </main>
  );
}
```

### Streaming ka HTTP contract

Streaming shuru hote hi **status code aur headers ja chuke hote hain** (`200 OK`). Isliye:

- Suspense ke andar `notFound()` chala toh status `404` nahi ho sakta. Next.js streamed HTML mein `<meta name="robots" content="noindex">` daal deta hai aur not-found UI dikhata hai, par status 200 rehta hai. Asli 404 chahiye toh existence check **Suspense se pehle** karo.
- Suspense ke andar `redirect()` HTTP 307 nahi, client-side redirect ban jaata hai.
- Beech mein koi buffer karne wala proxy (Nginx default mein buffer karta hai; fix: `X-Accel-Buffering: no`), compression layer, ya CDN poora response jama karke bheje toh streaming ka fayda khatam.

## SSG ka model: prerender sab ka wait karta hai

Same React, alag API: `prerender` (`react-dom/static`) "build time" ki tarah kaam karta hai. Woh stream nahi karta; **saare** Suspense boundaries resolve hone ka wait karta hai aur ek finished document deta hai. Static generation ka core yahi hai.

```tsx run
import { Suspense, use } from 'react';
import { prerender } from 'react-dom/static';

const wait = <T,>(ms: number, value: T) => new Promise<T>(r => setTimeout(() => r(value), ms));
const reviews = wait(40, ['Great camera', 'Battery ok']);

function Reviews() {
  return <ul>{use(reviews).map(r => <li key={r}>{r}</li>)}</ul>;
}
function ProductPage() {
  return (
    <main>
      <h1>Pixel 10</h1>
      <Suspense fallback={<p>Loading reviews...</p>}>
        <Reviews />
      </Suspense>
    </main>
  );
}

async function readAll(stream: ReadableStream<Uint8Array>) {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let html = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return html;
    html += decoder.decode(value);
  }
}

// prerender = "build time": it waits for ALL data, then gives one finished document
const { prelude } = await prerender(<ProductPage />);
console.log(await readAll(prelude));
```

```output
<main><h1>Pixel 10</h1><!--$--><ul><li>Great camera</li><li>Battery ok</li></ul><!--/$--></main>
```

Koi fallback nahi, koi swap script nahi: `<!--$-->` (resolved boundary) ke andar seedha reviews. Ye file CDN pe rakh do, bas.

## PPR: static shell + dynamic holes

Ab mazedaar hissa. React 19.2 ne `react-dom` mein Partial Prerendering ke APIs diye: `prerender` ko beech mein **abort** karo toh jo ban chuka woh "prelude" (static shell) hai, aur jo baaki hai uski jagah ek `postponed` state milti hai. Request ke time `resume` sirf baaki hissa render karta hai. Next.js ka PPR conceptually isi pe chalta hai.

```tsx run
import { Suspense, use } from 'react';
import { prerender } from 'react-dom/static';
import { resume } from 'react-dom/server';

// "Request data": at build time there is no request, so it never resolves.
let cartPromise: Promise<number> = new Promise(() => {});

function CartCount() {
  const count = use(cartPromise);
  return <span>Cart ({count})</span>;
}

function Page() {
  return (
    <main>
      <h1>Pixel 10</h1>
      <p>Price: Rs 79,999</p>
      <Suspense fallback={<span>Cart (...)</span>}>
        <CartCount />
      </Suspense>
    </main>
  );
}

const show = (html: string) => html.replace(/<script>([\s\S]*?)<\/script>/g, (_, s: string) => {
  const swap = s.match(/\$RC\("[^"]+","[^"]+"\)/);
  return swap ? `<script>${swap[0]}</script>` : '<script>/* runtime */</script>';
});
async function readAll(stream: ReadableStream<Uint8Array>) {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let html = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return html;
    html += decoder.decode(value);
  }
}

// BUILD: prerender, then abort once the static parts are done
const controller = new AbortController();
const pending = prerender(<Page />, { signal: controller.signal });
setTimeout(() => controller.abort(), 10);
const { prelude, postponed } = await pending;
console.log('BUILD prelude (static shell):');
console.log(show(await readAll(prelude)));
console.log('postponed state saved?', postponed !== null);

// REQUEST: only the hole is rendered
cartPromise = Promise.resolve(3);
const rest = await resume(<Page />, postponed!);
console.log('REQUEST resume stream:');
console.log(show(await readAll(rest)));
```

```output
BUILD prelude (static shell):
<main><h1>Pixel 10</h1><p>Price: Rs 79,999</p><!--$?--><template id="B:0"></template><span>Cart (...)</span><!--/$--></main><script>/* runtime */</script>
postponed state saved? true
REQUEST resume stream:
<div hidden id="S:0"><span>Cart (<!-- -->3<!-- -->)</span></div><script>$RC("B:0","S:0")</script>
```

Build pe heading, price aur cart ka fallback ek static file ban gaye (CDN pe rakho). Request pe server ne **sirf** `CartCount` render kiya aur swap script ke saath bheja. Real Next.js mein "request data" `cookies()`, `headers()`, `searchParams`, ya uncached fetch hota hai: prerender ke time ye resolve nahi hote, toh Next unhe hole bana deta hai, bilkul upar ki tarah.

::: tip
Is demo ko interview mein words mein aise bolo: "PPR = build pe React tree ko tab tak render karo jab tak request-specific data na aaye; wahan Suspense fallback shell mein chala jaata hai aur render postpone hota hai. Request pe shell CDN se turant jaata hai aur server sirf postponed holes resume karke usi response mein stream karta hai."
:::

## ISR: stale-while-revalidate ka model

ISR ka behaviour ek toy model se samjho. Ye **Next.js code nahi hai**, bas mechanism ka model hai, fake clock ke saath (seconds mein). `revalidate = 60`, aur background render 3 second leta hai.

```js run
// A MODEL of ISR / stale-while-revalidate (not Next.js code). Time is a fake clock in seconds.
const REVALIDATE = 60;      // like `export const revalidate = 60` or cacheLife({ revalidate: 60 })
const RENDER_TIME = 3;      // a background render takes 3 s of fake time

let cmsPrice = 999;         // the "database"
let renders = 0;
let failNextRender = false;

function render(now) {
  renders++;
  if (failNextRender) { failNextRender = false; throw new Error('CMS timeout'); }
  return { html: `<p>Price: ${cmsPrice}</p>`, builtAt: now };
}

let entry = null;            // the cached page
let regen = null;            // { startedAt, readyAt } while a background render is running
let staleByTag = false;      // set by an on-demand revalidation

function request(now) {
  // a background render that has finished by now replaces the cached page
  if (regen && regen.readyAt <= now) {
    try {
      entry = render(regen.startedAt);
      staleByTag = false;
    } catch (e) {
      console.log(`  t=${regen.readyAt}: background render failed (${e.message}), keep old page`);
    }
    regen = null;
  }
  if (!entry) {                                   // nothing cached: render while the user waits
    entry = render(now);
    return `MISS   ${entry.html} (user waited for the render)`;
  }
  const age = now - entry.builtAt;
  if (age < REVALIDATE && !staleByTag) return `HIT    ${entry.html} age=${age}s`;
  if (!regen) regen = { startedAt: now, readyAt: now + RENDER_TIME };   // only ONE regeneration at a time
  return `STALE  ${entry.html} age=${age}s, regenerating in background`;
}

const log = (t, note = '') => console.log(`t=${String(t).padStart(3)}  ${request(t)}${note}`);

log(0, '   <- first request (or the build)');
log(10);
cmsPrice = 899; console.log('        (t=30: price changed in the CMS)');
log(59);
log(61, '  <- first request after 60 s');
log(62, '  <- still stale: regeneration not done');
log(70, '  <- fresh page now');
failNextRender = true;
log(131);
log(140, '  <- render failed: old page served, retry starts');
log(141, '  <- retry still running');
log(150);
cmsPrice = 849; staleByTag = true; console.log('        (t=160: revalidateTag("price", "max") after a CMS webhook)');
log(161);
log(165);
console.log('total renders:', renders);
```

```output
t=  0  MISS   <p>Price: 999</p> (user waited for the render)   <- first request (or the build)
t= 10  HIT    <p>Price: 999</p> age=10s
        (t=30: price changed in the CMS)
t= 59  HIT    <p>Price: 999</p> age=59s
t= 61  STALE  <p>Price: 999</p> age=61s, regenerating in background  <- first request after 60 s
t= 62  STALE  <p>Price: 999</p> age=62s, regenerating in background  <- still stale: regeneration not done
t= 70  HIT    <p>Price: 899</p> age=9s  <- fresh page now
t=131  STALE  <p>Price: 899</p> age=70s, regenerating in background
  t=134: background render failed (CMS timeout), keep old page
t=140  STALE  <p>Price: 899</p> age=79s, regenerating in background  <- render failed: old page served, retry starts
t=141  STALE  <p>Price: 899</p> age=80s, regenerating in background  <- retry still running
t=150  HIT    <p>Price: 899</p> age=10s
        (t=160: revalidateTag("price", "max") after a CMS webhook)
t=161  STALE  <p>Price: 899</p> age=21s, regenerating in background
t=165  HIT    <p>Price: 849</p> age=4s
total renders: 5
```

"Request N pe kya hoga" waale sawaal ka jawab isi table se padho:

| Request | Kya mila | Kyun |
|---|---|---|
| t=0 | MISS (user ne wait kiya) | Cache khaali. Build pe prerender hota toh ye bhi HIT hota. |
| t=10, t=59 | HIT, purana price 999 | Price t=30 pe badla, par window (60 s) abhi khatam nahi hui. **Revalidate window = maximum staleness.** |
| t=61 | STALE (999) + background render | Window khatam hone ke baad ki **pehli request** regeneration trigger karti hai. Timer khud kuch nahi karta. |
| t=62 | STALE (999) | Regeneration chal rahi hai; doosri regeneration start nahi hoti (ek time pe ek). |
| t=70 | HIT, naya price 899 | Background render complete ho chuka. |
| t=131 → t=140 | Render fail hua, purana page serve hota raha | Failure pe last good page bacha rehta hai; agli request retry karti hai. |
| t=161 | STALE + regen | On-demand `revalidateTag(tag, 'max')` ne entry ko stale mark kiya; agli request SWR karti hai. |

Real Next.js mein ye states `x-nextjs-cache` response header mein dikhte hain: `HIT`, `STALE`, `MISS`, `REVALIDATED` (on-demand ke baad).

::: warn
ISR ke production gotchas: (1) **Multiple instances** chal rahe hain aur default filesystem cache hai toh har instance ka apna cache hai; on-demand revalidation sirf us instance ko lagta hai jisko call mila. Shared cache handler (Redis jaisa) lagao. (2) Background regeneration us instance pe chalta hai jisne trigger wali request li: serverless pe ye extra compute bill hota hai. (3) Koi traffic nahi aaya toh page kabhi regenerate nahi hoga; 2 ghante baad aane wala pehla user 2 ghante purana page dekhega (aur wahi regen trigger karega).
:::

## Next.js 16 kaise decide karta hai: static ya dynamic?

App Router mein tum "SSR" ya "SSG" naam ka koi switch on nahi karte. Next.js `next build` ke time tumhare route ko **prerender karne ki koshish** karta hai, aur dekhta hai ki render ko request-time ki cheez chahiye ya nahi.

**Request-time APIs** (jo route/component ko dynamic banate hain):

| API | Kyun dynamic |
|---|---|
| `await cookies()` (`next/headers`) | Har user ki cookies alag |
| `await headers()` (`next/headers`) | Request headers (user-agent, auth...) |
| `searchParams` prop (page ka) | `?q=shoes` har request alag |
| `await draftMode()` | Preview mode request pe depend |
| `await connection()` (`next/server`) | Explicitly "asli request ka wait karo" (jaise `Math.random()`/`Date.now()` se pehle) |
| Uncached data (Cache Components mein) / `cache: 'no-store'` fetch (purane model mein) | Fresh data har request |
| `params` | Dynamic segment `[id]`: value pata ho (`generateStaticParams`) toh static, warna request pe |

Next.js 15 se ye APIs async hain aur Next 16 mein sync access hata diya gaya: `params: Promise<{ id: string }>`, `await cookies()`.

Ab is decision ka **granularity** model pe depend karta hai. Do models hain, aur dono tumhe codebases mein milenge.

### Purana model (Cache Components off): route-level switch

Is model mein **poora route** ya toh static hai ya dynamic. Ek bhi request-time API kahin (layout mein bhi) use hui toh poora route har request pe render hoga.

Controls:

```tsx
// app/blog/[slug]/page.tsx   (previous model: cacheComponents is NOT enabled)
import { notFound } from 'next/navigation';

export const revalidate = 60;          // ISR: the route's HTML/data are refreshed at most every 60 s
export const dynamicParams = true;     // slugs not returned below are rendered on first request, then cached

type Post = { slug: string; title: string; body: string };

export async function generateStaticParams() {
  const posts: Post[] = await fetch('https://cms.example.com/posts', { cache: 'force-cache' }).then(r => r.json());
  return posts.map(p => ({ slug: p.slug }));          // prerendered at build time
}

export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const res = await fetch(`https://cms.example.com/posts/${slug}`, {
    next: { revalidate: 60, tags: ['posts', `post-${slug}`] },   // cached data with a lifetime and tags
  });
  if (!res.ok) notFound();
  const post: Post = await res.json();
  return <article><h1>{post.title}</h1><p>{post.body}</p></article>;
}
```

| Control | Values | Matlab |
|---|---|---|
| `export const dynamic` | `'auto'` (default), `'force-dynamic'`, `'error'`, `'force-static'` | `force-dynamic` = har request SSR, saare fetch uncached. `force-static` = zabardasti prerender; `cookies()`/`headers()` khaali values dete hain. `error` = prerender karo, dynamic API mili toh build error. |
| `export const revalidate` | `false` (default), `0`, number (seconds) | Route ka default revalidate (ISR). `0` = hamesha dynamic. Value statically analyzable honi chahiye: `600` chalega, `60 * 10` nahi. |
| `fetch(url, { cache })` | `'force-cache'`, `'no-store'`, ya kuch nahi | Next ka server-side Data Cache. |
| `fetch(url, { next: { revalidate, tags } })` | seconds, string tags | Per-request lifetime + tags for on-demand revalidation. |
| `export const fetchCache` | `'auto'`, `'force-cache'`, `'force-no-store'`, ... | Advanced: poore route ke fetches ka default override. |
| `unstable_cache(fn, keyParts, { revalidate, tags })` | | Non-fetch (DB/ORM) results cache karne ke liye. |

Kuch rules jo interview mein poochte hain:

- **Next.js 15 se `fetch` default mein cached nahi hai** (Next 14 mein tha). Par "cached nahi" ka matlab "route dynamic" nahi! Bina option wala fetch agar kisi request-time API se **pehle** pahunchta hai toh `next build` mein ek baar chalta hai aur route static prerender ho jaata hai. Har request pe fresh chahiye toh `cache: 'no-store'` ya koi request-time API.
- Route ke saare layouts/pages/fetches mein **sabse kam** `revalidate` poore route ka ISR interval banta hai.
- Development (`next dev`) mein pages hamesha on-demand render hote hain; caching ka asli behaviour `next build && next start` pe dekho.
- `GET` same URL + options wale `fetch` ek render pass mein **memoize** hote hain (dedupe), cache ho ya na ho. Ye ek request tak hi hai; persistent caching alag cheez hai.

### Naya model: Cache Components (`cacheComponents: true`)

Next.js 16 ne Cache Components introduce kiya (pehle `experimental.dynamicIO` + `experimental.ppr` the). **16.4 se ye sab apps ke liye recommended hai, `create-next-app` ise default on karta hai, aur Next.js 17 mein ye default banega.** Is model mein:

- **Sab kuch default mein dynamic hai** (uncached). Cache karna hai toh explicitly `'use cache'` likho (function, component ya file ke top pe) aur `cacheLife` se lifetime do.
- Decision **component level** pe hota hai, route level pe nahi. Prerender ke time jo static hai ya `'use cache'` hai woh static shell mein; jo request-time data padhta hai woh `<Suspense>` ke peeche ek hole ban jaata hai. Ye hi **PPR** hai, ab default behaviour.
- Request-time data ko Suspense ke bahar padha (ya uncached await kiya) toh dev overlay ek "blocking route" insight dikhata hai aur build validation fail karta hai, fix ke saath: Suspense mein daalo, ya `'use cache'` karo. Har route ka static shell bane, ye guarantee chahiye.

```ts
// next.config.ts
import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,   // 16.5 docs: set it explicitly next to cacheComponents
};

export default nextConfig;
```

Ek PDP (product detail page) teeno tarah ke content ke saath:

```tsx
// app/products/[id]/page.tsx   (Cache Components model)
import { Suspense } from 'react';
import { cookies } from 'next/headers';
import { cacheLife, cacheTag } from 'next/cache';

type Product = { id: string; name: string; price: number };

// Cached data: becomes part of the static shell, refreshed in the background (ISR-like)
async function getProduct(id: string): Promise<Product> {
  'use cache';
  cacheLife('hours');
  cacheTag(`product-${id}`);
  const res = await fetch(`https://api.example.com/products/${id}`);
  return res.json();
}

// Request-time data: a hole that streams per request
async function CartBadge() {
  const cartId = (await cookies()).get('cartId')?.value;
  const res = await fetch(`https://api.example.com/carts/${cartId ?? 'guest'}/count`);
  const { count }: { count: number } = await res.json();
  return <span>Cart ({count})</span>;
}

async function ProductInfo({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const product = await getProduct(id);
  return <><h1>{product.name}</h1><p>Rs {product.price}</p></>;
}

export async function generateStaticParams() {
  return [{ id: 'pixel-10' }, { id: 'galaxy-s26' }];   // top sellers prerendered; must not be empty
}

export default function Page({ params }: { params: Promise<{ id: string }> }) {
  return (
    <main>
      <header>
        <nav>Shop</nav>   {/* static: no data at all */}
        <Suspense fallback={<span>Cart (...)</span>}>
          <CartBadge />
        </Suspense>
      </header>
      <Suspense fallback={<p>Loading product...</p>}>
        <ProductInfo params={params} />
      </Suspense>
    </main>
  );
}
```

Build pe: nav + dono fallbacks shell mein; `pixel-10` aur `galaxy-s26` ke liye `ProductInfo` bhi (cached data) shell mein aa jaata hai. Request pe sirf `CartBadge` render hota hai. Kisi unlisted id pe (16.3+, Partial Prefetching ke saath) user ko turant ek generic "App Shell" milta hai, product stream hota hai, aur Next background mein us URL ka complete page bana ke cache kar leta hai: ye Cache Components wala ISR hai.

`Date.now()`, `Math.random()`, `crypto.randomUUID()` render mein use kiye toh Next poochta hai: "ye har request pe naya chahiye ya sabke liye ek?":

```tsx
// app/order/confirm/page.tsx
import { Suspense } from 'react';
import { connection } from 'next/server';

async function RequestId() {
  await connection();                 // "wait for a real request": excluded from the prerender
  return <p>Request id: {crypto.randomUUID()}</p>;
}

export default function Page() {
  return (
    <Suspense fallback={<p>...</p>}>
      <RequestId />
    </Suspense>
  );
}
```

### Purana vs naya: mapping

| Purana model | Cache Components model |
|---|---|
| Default: route static jab tak dynamic API na mile | Default: data uncached/dynamic; static jo bina data ka ya `'use cache'` hai |
| Granularity: poora route | Granularity: component / function |
| `fetch(url, { cache: 'force-cache', next: { revalidate: 3600, tags: ['x'] } })` | `'use cache'` function + `cacheLife('hours')` + `cacheTag('x')` |
| `export const revalidate = 3600` | `'use cache'` + `cacheLife(...)` |
| `export const dynamic = 'force-dynamic'` / `revalidate = 0` | Hata do: uncached data already request time pe chalta hai |
| `export const dynamic = 'force-static'` / `'error'` | `'use cache'` explicit karo; strict static chahiye toh `ensureStatic` (16.4+) |
| `unstable_cache` | `'use cache'` |
| `dynamicParams = false` | Supported nahi; missing item pe `notFound()` |
| `generateStaticParams` returning `[]` (sab runtime pe) | Kam se kam ek param return karna zaroori |
| `cookies()` layout mein = poora route dynamic | `cookies()` sirf apne `<Suspense>` hole ko dynamic banata hai |
| `export const runtime = 'edge'` | Supported nahi; Node.js runtime only |

::: interview
"Next.js mein page SSR hoga ya SSG, kaise decide hota hai?" Jawab: "Build pe Next route ko prerender karne ki koshish karta hai. Purane model mein agar render ne `cookies()`, `headers()`, `searchParams`, `no-store` fetch jaisa kuch use kiya toh **poora route** dynamic (per-request SSR), warna static (SSG/ISR, `revalidate` ke saath). Cache Components model (16.4 se recommended, 17 mein default) mein ye decision **component level** pe hai: static aur `'use cache'` parts static shell mein, request-time parts `<Suspense>` holes mein stream hote hain, yaani PPR."
:::

## ISR in practice

### Time-based

- Purana model: `export const revalidate = 60` (route), ya `fetch(url, { next: { revalidate: 60 } })` (data).
- Cache Components: `'use cache'` + `cacheLife(...)`. Built-in profiles `'seconds'`, `'minutes'`, `'hours'`, `'days'`, `'weeks'`, `'max'` (aur `'default'`), ya object `{ stale, revalidate, expire }`. `revalidate` = kitni der baad background refresh shuru ho; `expire` = itni der traffic na aaye toh entry khatam, agli request blocking. Profiles ki values aur `stale` ka client-side matlab [react-13](#/topic/react-13) mein.

### On-demand

Time ka intezaar kyun karna jab pata hai ki data abhi badla (CMS publish, admin ne price badla)?

| API | Kahan call kar sakte ho | Behaviour |
|---|---|---|
| `revalidatePath('/blog/hello')` | Server Function / Route Handler | Us path ka cached data/page invalidate. Regeneration agli request pe. |
| `revalidateTag('posts', 'max')` | Server Function / Route Handler | Tag wala data **stale** mark; agli request ko stale milta hai aur background refresh (SWR). `'max'` recommended. Ek-argument form deprecated hai. |
| `revalidateTag('posts', { expire: 0 })` | Same | Turant expire; agli request blocking (fresh). Webhook/Route Handler mein jab stale bilkul nahi chahiye. |
| `updateTag('posts')` | **Sirf Server Actions** | Turant expire + current route re-render: user ko apna change turant dikhe (read-your-own-writes). |
| `refresh()` | Sirf Server Actions | Server cache invalidate kiye bina current route ka uncached/dynamic data dobara laao. |

CMS webhook ka typical Route Handler:

```ts
// app/api/revalidate/route.ts
import type { NextRequest } from 'next/server';
import { revalidateTag } from 'next/cache';

export async function POST(request: NextRequest) {
  if (request.headers.get('x-webhook-secret') !== 'replace-with-env-secret') {
    return Response.json({ revalidated: false }, { status: 401 });
  }
  const { slug }: { slug: string } = await request.json();
  revalidateTag(`post-${slug}`, 'max');   // readers get the old post once, the next one gets the new
  revalidateTag('posts', 'max');          // the list pages too
  return Response.json({ revalidated: true });
}
```

(Real code mein secret `process.env` se aata hai aur constant-time compare hota hai.) Server Actions ke andar revalidation, `updateTag` aur `refresh` ka use [react-12](#/topic/react-12) mein.

::: note
`revalidateTag` ka TypeScript signature ab do arguments maangta hai, toh purana code compile hi nahi hota:

```ts
import { revalidateTag } from 'next/cache';

// @ts-expect-error Expected 2 arguments, but got 1. (the single-argument form is deprecated in Next 16)
revalidateTag('posts');
revalidateTag('posts', 'max');
```
:::

## `generateStaticParams` aur `dynamicParams`

Dynamic route (`app/blog/[slug]/page.tsx`) ke liye Next ko pata nahi ki kaun se slugs prerender kare. `generateStaticParams` batata hai (Pages Router ka `getStaticPaths`):

```tsx
// app/shop/[category]/[product]/page.tsx
type Params = { category: string; product: string };

export async function generateStaticParams(): Promise<Params[]> {
  // Prerender only the best sellers; the long tail is generated on first visit
  return [
    { category: 'phones', product: 'pixel-10' },
    { category: 'laptops', product: 'thinkpad-x1' },
  ];
}

export default async function Page({ params }: { params: Promise<Params> }) {
  const { category, product } = await params;
  return <h1>{category} / {product}</h1>;
}
```

| Setting | Unlisted path (jaise `/shop/phones/old-model`) |
|---|---|
| Purana model, `dynamicParams = true` (default) | Pehli request pe render, phir cache (ISR jaisa). Pages Router ka `fallback: 'blocking'` jaisa. |
| Purana model, `dynamicParams = false` | 404 |
| Purana model, `generateStaticParams` returns `[]` | Build pe kuch prerender nahi; sab pehli visit pe (aur cache, agar route static hai) |
| Cache Components | `dynamicParams` supported nahi. Kam se kam ek param return karna zaroori. Unlisted path: App Shell turant (Partial Prefetching ke saath), phir background mein upgrade aur cache. Item exist nahi karta toh page mein `notFound()`. |

Strategy: **sab kuch build pe mat banao**. 10 lakh products ka build ghanton chalega aur zyaadatar pages deploy se pehle koi visit bhi nahi karega. Top N prerender karo, baaki on-demand.

## Edge vs Node runtime

Edge runtime ka idea tha: route ko CDN ke paas lightweight V8 isolates mein chalao (fast cold start, user ke paas), par limited APIs (no `fs`, no native modules, kai Node APIs nahi). Next.js 16 mein direction saaf Node ki taraf hai: `proxy.ts` (purana `middleware.ts`) Node.js runtime pe chalta hai, installed 16.5 docs `export const runtime = 'edge'` ko **deprecated** batate hain, aur Cache Components `runtime` export support hi nahi karta (Node only). Hosting platforms ki apni edge offerings alag cheez hain. Interview mein bolo: "Edge = latency kam par runtime constrained; aaj Next ka default aur recommended Node runtime hai, static shell CDN se serve karke edge ka fayda zyaadatar mil jaata hai."

## Strategy chunna: paanch common pages

| Page | Strategy | Kyun |
|---|---|---|
| **Blog / docs** | SSG + on-demand revalidation (`revalidateTag` from CMS webhook), ya time-based ISR | Sabke liye same content, SEO zaroori, rarely badalta hai. Webhook se freshness seconds mein. |
| **E-commerce PDP** | PPR: product info `'use cache'` (hours + tag, price change pe `revalidateTag`/`updateTag`), cart/"Hi user"/personalised recs Suspense holes mein. Top sellers `generateStaticParams`. | LCP (image, title, price) shell mein = fast + SEO; personalisation holes mein. Stock/price ke liye chhoti lifetime ya on-demand. |
| **Logged-in dashboard** | Dynamic (per request), streaming with Suspense per widget; ya CSR with TanStack Query for live widgets | Har user alag, SEO irrelevant. Static shell (nav, layout) phir bhi prerender ho sakta hai. |
| **Search results** (`?q=`) | Dynamic SSR (searchParams), streaming; popular queries ke liye search function `'use cache'` (short lifetime) | Infinite query space, SEO ke liye server HTML chahiye. Shell + results hole. |
| **User profile** (public, `/u/[handle]`) | ISR: `generateStaticParams` for popular, baaki on-demand; profile edit pe `updateTag` | Sab dekhne walon ke liye same; owner ko read-your-writes. Agar "follow" button jaisa viewer-specific part hai toh woh hole. |

::: tip
Strategy chunne ke liye teen sawaal poocho: (1) Kya ye content **sab users ke liye same** hai? Haan → static/ISR (CDN). (2) Kitna **stale** chal sakta hai? Seconds → on-demand revalidation ya dynamic; ghante → time-based ISR. (3) **SEO** chahiye? Nahi aur per-user hai → CSR/dynamic theek hai.
:::

## Spring MVC se comparison

Spring MVC + Thymeleaf (ya JSP) classic SSR hai: controller data laata hai, template HTML banata hai, har request pe. Hydration nahi hota kyunki interactivity aam taur pe alag JS (jQuery/HTMX) se aati hai; aur isi wajah se "same component server aur client dono pe" wala fayda/kharcha nahi hai.

Caching Spring mein do jagah hoti hai:

- **Data caching**: `@Cacheable` (Caffeine/Redis) = Next ka `'use cache'` / `unstable_cache` / fetch Data Cache. `@CacheEvict` = `revalidateTag`/`updateTag`.
- **HTTP caching**: response pe `Cache-Control` aur `ETag` headers, jinhe browser aur CDN follow karte hain. ISR ka CDN-level roop yahi headers hain.

```java nocheck
@GetMapping("/products/{id}")
public ResponseEntity<ProductDto> product(@PathVariable long id) {
    ProductDto p = productService.find(id);           // @Cacheable inside: the data cache
    return ResponseEntity.ok()
        .cacheControl(CacheControl.maxAge(Duration.ZERO)          // browsers: revalidate each time
            .sMaxAge(Duration.ofSeconds(60))                       // CDN: fresh for 60 s
            .staleWhileRevalidate(Duration.ofHours(24)))           // CDN: then serve stale while refetching
        .eTag("\"" + p.version() + "\"")                           // 304 Not Modified if unchanged
        .body(p);
}
```

```http
HTTP/1.1 200 OK
Cache-Control: max-age=0, s-maxage=60, stale-while-revalidate=86400
ETag: "17"
```

| Spring MVC | Next.js |
|---|---|
| Thymeleaf controller har request | Dynamic rendering (purana model `force-dynamic`, ya Cache Components mein uncached data) |
| `static/index.html` / build-time generated files | SSG |
| `Cache-Control: s-maxage=60, stale-while-revalidate=...` + CDN | ISR (Next khud yahi headers set karta hai) |
| `@Cacheable` + `@CacheEvict` | `'use cache'` + `cacheTag` + `revalidateTag`/`updateTag` |
| `ETag` + `ShallowEtagHeaderFilter` → `304` | Next har page ke liye ETag banata hai (`generateEtags`, default on) |
| `StreamingResponseBody` / SSE | Streaming SSR (par React ka streaming HTML ke beech mein Suspense holes fill karta hai) |

Badi conceptual difference: Spring mein cache layers (data cache, HTTP cache) tum alag-alag haath se configure karte ho; Next.js inhe rendering model ke saath jodta hai: kya cache hai, usse decide hota hai ki kya prerender hoga.

## Interview traps: "kya hoga?"

### Trap 1: fetch "not cached by default", toh page dynamic hai?

```tsx
// app/news/page.tsx   (previous model, no cacheComponents)
type Item = { id: number; title: string };

export default async function Page() {
  const res = await fetch('https://api.example.com/news');   // no cache option
  const items: Item[] = await res.json();
  return <ul>{items.map(i => <li key={i.id}>{i.title}</li>)}</ul>;
}
```

**Answer:** `next build` pe ye fetch **ek baar** chalta hai aur page **static** ban jaata hai: production mein sab users ko build-time wali news dikhegi, hamesha. "Fetch cached nahi hai" ka matlab sirf ye hai ki Data Cache mein store nahi hota; route mein koi request-time API nahi hai toh route prerender ho jaata hai. Dev mein har request fresh dikhta hai, isliye bug production mein pakda jaata hai. Fix: `cache: 'no-store'` (har request), ya `next: { revalidate: 300 }` (ISR), ya `export const revalidate = 300`.

### Trap 2: layout mein `cookies()`

```tsx
// app/layout.tsx   (previous model)
import { cookies } from 'next/headers';

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const theme = (await cookies()).get('theme')?.value ?? 'light';
  return <html lang="en" data-theme={theme}><body>{children}</body></html>;
}
```

**Answer:** Purane model mein root layout ne `cookies()` padha toh **app ke saare routes** dynamic ho gaye: blog, docs, sab per-request SSR, koi CDN caching nahi. Ek line ne poori site ka SSG khatam kar diya. Fixes: theme client pe padho (CSS/`data-theme` script) ya route-specific rakho; Cache Components model mein `cookies()` sirf apne `<Suspense>` hole ko dynamic banata hai (aur root `<html>` pe use karna hai toh woh part Suspense mein nahi aa sakta, isliye theme ko client-side set karna hi behtar).

### Trap 3: `revalidate = 60`, par 2 ghante koi nahi aaya

**Answer:** Background mein koi timer page regenerate nahi karta. 2 ghante baad pehle visitor ko **2 ghante purana** (stale) page milta hai aur wahi regeneration trigger karta hai; uske baad wale ko naya. `revalidate` ka matlab "har 60 s pe rebuild" nahi, balki "60 s ke baad ki pehli request pe background rebuild". Upar ke model mein t=61 dekho. Strict freshness chahiye toh on-demand revalidation (webhook) lagao.

### Trap 4: Suspense ke andar `notFound()`

```tsx
// app/posts/[slug]/page.tsx
import { Suspense } from 'react';
import { notFound } from 'next/navigation';

async function PostBody({ slug }: { slug: string }) {
  const res = await fetch(`https://api.example.com/posts/${slug}`, { cache: 'no-store' });
  if (res.status === 404) notFound();
  const post: { body: string } = await res.json();
  return <article>{post.body}</article>;
}

export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return (
    <Suspense fallback={<p>Loading...</p>}>
      <PostBody slug={slug} />
    </Suspense>
  );
}
```

**Answer:** Galat slug pe HTTP status **200** jaata hai, 404 nahi. Shell (fallback) stream hote hi status commit ho chuka tha; Next not-found UI dikhata hai aur `<meta name="robots" content="noindex">` inject karta hai, par monitoring/SEO tools 200 dekhenge. Asli 404 ke liye existence check Suspense ke **bahar**, streaming se pehle karo (ya `proxy.ts` mein).

### Trap 5: do fetch, do alag revalidate

```tsx
// app/home/page.tsx   (previous model)
export default async function Page() {
  const banner = await fetch('https://api.example.com/banner', { next: { revalidate: 3600 } }).then(r => r.json());
  const deals = await fetch('https://api.example.com/deals', { next: { revalidate: 30 } }).then(r => r.json());
  return <main>{JSON.stringify(banner)}{JSON.stringify(deals)}</main>;
}
```

**Answer:** Route ka ISR interval **30 s** ho jaata hai (sabse kam jeetta hai), toh page har 30 s ke baad regenerate hoga. Banner ka data phir bhi apne 3600 s tak Data Cache se aayega, isliye regeneration sasta rehta hai. Bonus trap: ye dono fetch **sequential** hain (waterfall); independent hain toh `Promise.all` ([react-12](#/topic/react-12)).

### Trap 6: hero image Suspense ke andar

```tsx
// app/products/[id]/page.tsx
import { Suspense } from 'react';

async function Hero({ id }: { id: string }) {
  const p: { image: string; name: string } = await fetch(`https://api.example.com/products/${id}`, { cache: 'no-store' }).then(r => r.json());
  return <img src={p.image} alt={p.name} width={800} height={600} />;
}

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <Suspense fallback={<div style={{ height: 600 }} />}><Hero id={id} /></Suspense>;
}
```

**Answer:** TTFB/FCP achhe dikhenge (shell turant), par **LCP kharab** hoga: sabse bada element (hero image) tab tak paint nahi hoga jab tak API respond na kare, swap script na chale aur phir image download na ho. LCP elements ko shell mein rakho: product data ko `'use cache'`/ISR karo taaki hero static shell mein aaye, aur sirf truly dynamic parts (stock, cart) Suspense mein. Fallback ki fixed height ne CLS bachaya, ye achha hai.

### Trap 7: `revalidatePath` aur teen pods

**Answer:** Self-hosted Next.js, Kubernetes pe 3 replicas, default filesystem cache. Admin ne price badla, Server Action ne `revalidatePath('/products/42')` call kiya. Request jis pod pe gayi sirf uska cache invalidate hua; baaki do pods purana price dikhate rahenge apni window tak. Users ko refresh karne pe kabhi naya kabhi purana price dikhega. Fix: shared cache handler (Redis jaisa) aur distributed tag coordination; ya managed platform jo ye handle kare. Ye wahi "local cache vs distributed cache" problem hai jo Spring mein Caffeine vs Redis ke saath hoti hai ([hld-13](#/topic/hld-13)).

### Trap 8: render mein `new Date()`

```tsx
// app/footer.tsx
export function Footer() {
  return <footer>Page generated at {new Date().toLocaleTimeString()}</footer>;
}
```

**Answer:** Teen problems ho sakti hain. (1) Static page mein ye **build ka time** hamesha dikhayega. (2) Agar ye Client Component ka hissa hota toh server aur browser ke time alag honge: **hydration mismatch** (upar ka demo), React tree client pe dobara render karta. (3) Cache Components mein dev overlay "current time" wala blocking-prerender insight dikhayega: decide karo ki per-request chahiye (`await connection()` + Suspense) ya sabke liye ek cached value (`'use cache'`).

::: card
@q CSR, SSR, SSG aur ISR ek-ek line mein?
@a CSR: browser JS chala ke HTML banata hai (fast TTFB, late content, kamzor SEO). SSR: server har request pe HTML banata hai (fresh + personalised, par har request cost, TTFB = slowest query). SSG: build pe ek baar HTML, CDN se serve (sabse fast/sasta, data build jitna purana). ISR: SSG + `revalidate` window ke baad background regeneration (stale-while-revalidate) ya on-demand revalidation.
:::

::: card
@q SSR aur SSG mein asli farak kya hai?
@a Dono server pe React ko HTML mein render karte hain; farak "kab" ka hai. SSG build time pe ek baar, output sab users ke liye same aur CDN cacheable. SSR har request pe, isliye cookies/headers padh ke personalise kar sakta hai aur data hamesha fresh, par har request pe server CPU aur zyada TTFB.
:::

::: card
@q ISR andar se kaise kaam karta hai?
@a Page cache mein rehta hai builtAt ke saath. Age < revalidate: HIT. Window ke baad ki pehli request ko stale page turant milta hai aur ek background regeneration start hota hai (ek time pe ek). Regeneration complete hone pe cache replace. Regeneration fail ho toh purana page serve hota rehta hai aur agli request retry karti hai. Koi timer nahi: traffic hi trigger hai.
:::

::: card
@q Streaming SSR kya hai aur kya fayda deta hai?
@a Server pehle shell (layout + Suspense fallbacks) bhej deta hai, phir har Suspense boundary ka HTML ready hote hi usi HTTP response mein chunk ki tarah, chhoti inline script ke saath jo fallback ko replace karti hai. TTFB/FCP slowest query se decouple ho jaate hain, slow widgets ek doosre ko block nahi karte (out-of-order), aur selective hydration ke liye boundaries milti hain.
:::

::: card
@q Partial Prerendering (PPR) kya hai?
@a Ek route mein static + dynamic: build pe React tree ko tab tak prerender karo jab tak request-specific data (cookies, headers, searchParams, uncached fetch) na aaye; wahan Suspense fallback static shell mein jaata hai aur render postpone hota hai. Request pe shell CDN se turant, aur server sirf holes resume karke stream karta hai. React 19.2 ke `prerender`/`resume` APIs; Next 16 mein Cache Components ka default.
:::

::: card
@q Hydration kya hai aur expensive kyun hai?
@a Server ke HTML ko interactive banana: browser mein React wahi components dobara render karta hai, existing DOM se match karta hai aur event handlers attach karta hai. Kharcha: poora client JS download + parse, har component ka dobara render, tree comparison; sab main thread pe. Isliye page "ready dikhta" hai par click kaam nahi karta (TTI gap) aur INP kharab hota hai.
:::

::: card
@q Hydration mismatch kya hai aur kaise bachte ho?
@a Client ka pehla render server ke HTML se alag output de (Date.now, Math.random, `typeof window` branch, localStorage, locale formatting). React error report karta hai aur us tree ko client pe dobara render karta hai (double kaam, blink). Fix: render deterministic rakho; browser-only value effect mein set karo, ya woh part client-only render karo.
:::

::: card
@q Selective hydration kya hai?
@a React 18+ mein har `<Suspense>` boundary alag hydration unit hai. React boundaries ko chhote tasks mein hydrate karta hai aur browser ko yield karta hai; user jis boundary se interact kare use priority milti hai, aur hydration ke dauraan aaye discrete events hydration ke baad replay karne ki koshish hoti hai. Bina boundaries ke poora page ek blocking pass mein hydrate hota.
:::

::: card
@q Server Components hydration cost kaise ghatate hain?
@a Server Component ka JS browser mein jaata hi nahi aur woh hydrate nahi hota; sirf `'use client'` boundaries ka code bundle mein jaata hai aur hydrate hota hai. Isliye interactive hissa chhota rakho aur `'use client'` tree mein jitna neeche ho sake lagao.
:::

::: card
@q Next.js mein kaun si cheezein route/component ko dynamic banati hain?
@a Request-time APIs: `await cookies()`, `await headers()`, `searchParams`, `await draftMode()`, `await connection()`; uncached data (purane model mein `cache: 'no-store'`/`revalidate: 0`, Cache Components mein `'use cache'` ke bahar ka koi bhi async data); aur `params` jinki value `generateStaticParams` ne nahi di. Next 15+ mein ye APIs async hain.
:::

::: card
@q Purane model mein `fetch` ka default kya hai, aur woh route ko dynamic banata hai?
@a Next 15 se default "auto no cache": Data Cache mein store nahi hota. Par agar route mein koi request-time API nahi hai toh `next build` pe woh fetch ek baar chalta hai aur route static prerender ho jaata hai. Har request fresh chahiye toh `cache: 'no-store'`; cache chahiye toh `force-cache` ya `next.revalidate`.
:::

::: card
@q Route segment config `dynamic` ke values kya karte hain? (purana model)
@a `'auto'` default. `'force-dynamic'`: har request render, saare fetch uncached. `'force-static'`: zabardasti prerender, `cookies()`/`headers()`/`useSearchParams()` khaali values. `'error'`: prerender zaroori, dynamic API mili toh build error. Cache Components mein `dynamic`, `revalidate`, `fetchCache`, `dynamicParams` removed hain.
:::

::: card
@q Cache Components model purane model se kaise alag hai?
@a `cacheComponents: true` (16.4 se recommended, create-next-app default, Next 17 mein default). Sab kuch default dynamic; cache explicitly `'use cache'` + `cacheLife` + `cacheTag` se. Decision component level pe: static/cached parts static shell mein, request-time parts `<Suspense>` holes mein (PPR). Request-time data Suspense ke bahar padha toh dev/build validation error.
:::

::: card
@q `revalidatePath`, `revalidateTag`, `updateTag` aur `refresh` mein farak?
@a revalidatePath: ek path ka cache invalidate (Server Function/Route Handler). revalidateTag(tag, 'max'): tag wala data stale mark, agli request SWR (stale + background refresh); `{ expire: 0 }` = turant expire. updateTag(tag): sirf Server Actions, turant expire + route re-render, read-your-own-writes. refresh(): sirf Server Actions, cache chhede bina current route ka uncached data dobara.
:::

::: card
@q `generateStaticParams` aur `dynamicParams` kya karte hain?
@a generateStaticParams dynamic route ke kaun se params build pe prerender karne hain woh return karta hai (getStaticPaths ka replacement). Purane model mein `dynamicParams = true` (default) unlisted params ko pehli request pe render + cache karta hai, `false` = 404. Cache Components mein dynamicParams supported nahi, kam se kam ek param return karna zaroori, unlisted ko App Shell + background upgrade.
:::

::: card
@q Streaming ke saath HTTP status code ki kya problem hai?
@a Pehla chunk jaate hi status aur headers commit ho jaate hain (200). Suspense ke andar `notFound()` 404 nahi de sakta: Next noindex meta inject karke not-found UI dikhata hai; `redirect()` client-side redirect ban jaata hai. Asli 404/redirect ke liye check Suspense se pehle ya `proxy.ts` mein karo.
:::

::: card
@q Next.js static, ISR aur dynamic pages pe kaunse Cache-Control headers set karta hai?
@a Static: `s-maxage=31536000`. ISR: `s-maxage=<revalidate>, stale-while-revalidate=<expire - revalidate>`. Dynamic: `private, no-cache, no-store, max-age=0, must-revalidate`. Hashed assets `/_next/static`: `public, max-age=31536000, immutable`. On-demand revalidation CDN ki copy purge nahi karta.
:::

::: card
@q E-commerce product page ke liye kaunsi rendering strategy?
@a PPR / hybrid: product info (title, images, price) cached (`'use cache'` + lifetime + tag), static shell mein, taaki LCP fast aur SEO achha; price/stock change pe `revalidateTag`/`updateTag`. Cart count, "Hi user", personalised recommendations Suspense holes mein per request. Top sellers `generateStaticParams`, baaki on-demand. Purane model mein: ISR + client-side cart.
:::

::: card
@q Spring MVC ki duniya mein ISR ka equivalent kya hai?
@a HTTP caching headers + CDN: `Cache-Control: s-maxage=60, stale-while-revalidate=86400` ke saath CDN 60 s fresh copy serve karta hai, phir stale serve karte hue background mein origin se refetch. Data level pe `@Cacheable`/`@CacheEvict` ≈ `'use cache'`/`revalidateTag`. Thymeleaf controller = per-request SSR, bina hydration ke.
:::

::: card
@q Edge runtime vs Node runtime, Next 16 mein kya stand hai?
@a Edge: V8 isolates CDN ke paas, fast cold start, par limited APIs (no fs, no native modules). Next 16 mein `proxy.ts` Node pe chalta hai, 16.5 docs `runtime = 'edge'` ko deprecated batate hain aur Cache Components sirf Node runtime support karta hai. Static shell CDN se aata hai, isliye edge latency ka zyaadatar fayda bina edge runtime ke mil jaata hai.
:::

::: quiz
@q Ek page jiska data har 10 minute mein badalta hai, sab users ke liye same hai, aur SEO zaroori hai. Sabse sahi choice?
@options
- CSR with a loading spinner
- SSR on every request
- ISR / cached data with a ~10 minute lifetime
- SSG without any revalidation
@answer 3
@explain Same content sabke liye + SEO = static/CDN. Data badalta hai toh time-based revalidation (ISR, ya Cache Components mein `'use cache'` + `cacheLife`). SSR har request ka kharcha bekaar karta hai; plain SSG stale rahega.
:::

::: quiz
@q `export const revalidate = 60` wala ISR page 2 ghante tak kisi ne nahi khola. Ab pehla visitor aata hai. Use kya milega?
@options
- 2 ghante purana page; uski request background regeneration trigger karti hai
- Naya page, kyunki server har 60 s pe regenerate karta raha
- Request block hogi jab tak naya page na bane
- 404, kyunki entry expire ho gayi
@answer 1
@explain ISR traffic-driven hai: koi timer nahi. Window ke baad ki pehli request ko stale page milta hai aur wahi background regeneration start karti hai; agle visitor ko naya page.
:::

::: quiz
@q Purane model (Cache Components off) mein ek page bina kisi option ke `fetch()` karta hai aur koi request-time API use nahi karta. Production mein kya hoga?
@options
- Har request pe fetch chalega
- Fetch build pe ek baar chalega aur page static prerender ho jaayega
- Build error aayega
- Fetch browser mein chalega
@answer 2
@explain Next 15+ mein fetch Data Cache mein store nahi hota, par route mein dynamic API nahi hai toh `next build` route ko prerender kar deta hai, aur fetch usi waqt chalta hai. Har request ke liye `cache: 'no-store'` chahiye.
:::

::: quiz
@q Streaming SSR ke chunk mein `<template id="B:0">` aur baad mein `$RC("B:0","S:0")` kya karte hain?
@options
- B:0 ek client component hai jo hydrate hoga
- `$RC` CSS load karta hai
- Ye React DevTools ke markers hain, production mein nahi aate
- B:0 Suspense boundary ki jagah ka placeholder hai; baad mein aaya hidden `S:0` content `$RC` script se us jagah swap hota hai
@answer 4
@explain Shell mein har pending boundary ke liye placeholder + fallback jaata hai. Content ready hone pe `<div hidden id="S:0">` aur ek chhoti inline script aati hai jo fallback hata ke content us jagah daalti hai, chahe chunks kisi bhi order mein aayein.
:::

::: quiz
@q Hydration ke baare mein kaunsa statement sahi hai?
@options
- Hydration server ke HTML ko phenk ke DOM naya banata hai
- Hydration existing DOM ko reuse karke event handlers attach karta hai; mismatch hone pe us tree ko client pe dobara render karna padta hai
- Server Components bhi browser mein hydrate hote hain
- Hydration sirf CSR apps mein hota hai
@answer 2
@explain Normal case mein DOM reuse hota hai (demo mein same button node). Mismatch pe React fall back karke client render karta hai. Server Components ka JS client pe jaata hi nahi, woh hydrate nahi hote; hydration SSR/SSG ka step hai, CSR ka nahi.
:::

::: quiz
@q Cache Components on hai. Ek component `await cookies()` karta hai aur kisi `<Suspense>` ke andar nahi hai. Kya hoga?
@options
- Poora route chupchap dynamic ho jaayega, jaise purane model mein
- Cookies khaali milengi
- Dev overlay "blocking route" insight dikhayega aur build validation fail karegi, fix: Suspense mein daalo ya route ko us data se alag karo
- Component cache ho jaayega
@answer 3
@explain Cache Components har route ka static shell guarantee karna chahta hai. Request-time data Suspense ke bahar shell ko block karta hai, isliye Next ise error/insight ki tarah surface karta hai aur fix batata hai.
:::

::: quiz
@q Server Action mein user ne apna profile update kiya aur redirect ke baad use turant naya data dikhna chahiye. Kaunsa API sahi hai?
@options
- `revalidateTag('profile', 'max')`
- `updateTag('profile')`
- `export const revalidate = 0`
- Kuch nahi, cache khud update hota hai
@answer 2
@explain `updateTag` sirf Server Actions mein chalta hai aur turant expire karke current route re-render karta hai (read-your-own-writes). `'max'` profile ke saath `revalidateTag` agli request ko stale data dega.
:::

::: quiz
@q PPR mein `prerender` ko abort karne pe React kya deta hai?
@options
- Ek error, render fail ho jaata hai
- Sirf fallback-free HTML
- Poora page dobara render karne ka instruction
- `prelude` (static shell, fallbacks ke saath) aur `postponed` state, jise request pe `resume` sirf baaki holes render karne ke liye use karta hai
@answer 4
@explain Demo mein dekha: build pe shell + `postponed`, request pe `resume(<Page />, postponed)` ne sirf `CartCount` render karke swap script ke saath bheja.
:::

::: quiz
@q Hero image ek uncached fetch ke saath `<Suspense>` ke andar hai. Kaunsa metric sabse zyada kharab hoga?
@options
- LCP
- TTFB
- CLS (agar fallback ki height fixed hai)
- Build time
@answer 1
@explain Shell turant aata hai toh TTFB/FCP achhe hain, par sabse bada element tab tak paint nahi hoga jab tak data, swap script aur image download na ho jaaye. LCP elements ko shell mein rakho.
:::

::: quiz
@q Self-hosted Next.js ke 3 replicas hain (default filesystem cache). Ek replica pe `revalidatePath('/products/42')` chala. Kya hoga?
@options
- Teeno replicas ka cache turant invalidate
- Sirf us replica ka cache invalidate; baaki purana page apni window tak serve karte rahenge
- CDN aur teeno replicas purge
- Error, kyunki revalidatePath multi-instance mein allowed nahi
@answer 2
@explain Default cache per instance hai. Consistent invalidation ke liye shared cache handler aur distributed tag coordination chahiye; CDN ki copy alag se purge karni padti hai.
:::
