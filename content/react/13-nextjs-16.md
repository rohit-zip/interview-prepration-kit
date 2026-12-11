# Next.js 16: Turbopack, Cache Components, proxy.ts

Track ka aakhri chapter. Ab tak tumne App Router ([react-09](#/topic/react-09)), Server vs Client Components ([react-10](#/topic/react-10)), SSR/SSG/ISR ([react-11](#/topic/react-11)) aur Server Actions ([react-12](#/topic/react-12)) dekhe. Next.js 16 (Oct 2025) aur uski 16.x line (16.0 se 16.5, Dec 2026) ne teen badi cheezein badli: **bundler** (Turbopack default), **caching ka mental model** (Cache Components: sab dynamic by default, caching `'use cache'` se explicit), aur **request ke aage wali layer** (`middleware.ts` ka naya naam `proxy.ts`, Node.js runtime pe). Saath mein kuch breaking changes: `params`/`cookies()` ab sirf async, `revalidateTag` ko doosra argument chahiye, AMP aur `next lint` hat gaye. Interview mein ye chapter do tarah se aata hai: "Next 16 mein kya badla aur kyun?" (design reasoning) aur "ye code kya karega?" (`'use cache'` ke andar `cookies()`, `revalidateTag` vs `updateTag`, proxy mein DB call). Aage: Turbopack aur incremental computation ka model, caching ki kahani 14 → 15 → 16, Cache Components aur Partial Prerendering (React ke asli `prerender`/`resume` APIs ke saath ek runnable demo), `cacheLife`/`cacheTag`/cache keys, ek fake clock pe `'use cache'` ka runnable model, revalidation APIs, purana vs naya table, `proxy.ts` (Spring Security filter chain se comparison), async request APIs, baaki breaking changes, 16.1–16.5 highlights, upgrade checklist aur traps. Next.js ka code yahan chal nahi sakta (Next server nahi hai), isliye Next ke snippets `tsx`/`ts` blocks hain jo installed `next@16.5.1` ke types ke against type-check hote hain; behaviour dikhane ke liye chhote **models** `ts run`/`js run` mein hain, aur unhe model hi bola gaya hai.

## Next.js 16 ek nazar mein

| Area | Pehle (15) | Ab (16.x) | Kyun |
|---|---|---|---|
| Bundler | Webpack default, Turbopack `next dev --turbopack` se opt-in | **Turbopack default** `dev` aur `build` dono mein; `--webpack` se opt-out | Tez builds aur Fast Refresh; ek hi bundler dev aur prod mein |
| Caching model | Implicit: fetch options, `unstable_cache`, route segment `revalidate`/`dynamic` | **Cache Components** (`cacheComponents: true`): dynamic by default, `'use cache'` se opt-in | Caching explicit aur ek jagah, guesswork khatam |
| Partial Prerendering | `experimental.ppr` | Cache Components ka hissa | Static shell turant, dynamic parts stream |
| Request layer | `middleware.ts` (Edge runtime default) | **`proxy.ts`**, Node.js runtime; `middleware.ts` deprecated (Edge ke liye abhi bhi) | Naam se saaf ho ki ye network boundary pe proxy hai |
| Revalidation | `revalidateTag(tag)` | `revalidateTag(tag, profile)` + naye `updateTag`, `refresh` | Stale-while-revalidate vs read-your-writes alag-alag APIs |
| Request APIs | `params`, `cookies()` async, par sync access warning ke saath chalta tha | **Sirf async**; sync access hata diya | Prerendering ke liye zaroori |
| React | React 19 | React 19.2 features (View Transitions, `Activity`, `useEffectEvent`), 16.4 se React 19.3 | |
| React Compiler | experimental | `reactCompiler: true` stable (default off) | |
| Hataye gaye | | AMP, `next lint`, `serverRuntimeConfig`/`publicRuntimeConfig` | |
| Minimum | Node 18.18 | **Node 20.9+, TypeScript 5.1+** | |

Agar interviewer bas ek line maange: "Next 16 ne caching ko implicit se explicit banaya (`'use cache'` + Cache Components), Turbopack ko default bundler banaya, aur middleware ko `proxy.ts` naam dekar Node runtime pe le aaya."

## Turbopack: ab default bundler

### Kya badla

Next 16 mein `next dev` **aur** `next build` dono Turbopack se chalte hain. Kuch flag nahi chahiye. Webpack chahiye toh opt-out:

```text
next dev              # Turbopack
next build            # Turbopack
next build --webpack  # opt out: the old webpack pipeline
next dev --webpack
```

Ek gotcha jo upgrade mein pakadta hai: agar `next.config` mein custom `webpack` function hai aur tum `next build` chalate ho, toh Next build **fail** kar deta hai (taaki tumhara webpack config chupchaap ignore na ho). Options: config Turbopack mein migrate karo, ya jab tak migrate nahi hota `--webpack` lagao.

Turbopack ka config top-level `turbopack` key mein hai (pehle `experimental.turbo` tha):

```ts
// next.config.ts
import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  turbopack: {
    resolveAlias: {
      // like webpack's resolve.alias
      'legacy-lib': './src/shims/legacy-lib.ts',
    },
    resolveExtensions: ['.tsx', '.ts', '.jsx', '.js', '.json'],
    rules: {
      // run a webpack-style loader for *.svg files
      '*.svg': { loaders: ['@svgr/webpack'], as: '*.js' },
    },
  },
};

export default nextConfig;
```

Bahut saare webpack loaders `turbopack.rules` mein chal jaate hain, par webpack **plugins** nahi (Turbopack ka plugin model alag hai). Isliye migration mein pehle dekho ki tumhara custom webpack config kya kar raha tha.

### Tez kyun hai: incremental computation

Turbopack Rust mein likha hai, par asli farak architecture ka hai. Ise ek **incremental computation engine** pe banaya gaya hai: bundling ka kaam chhote-chhote functions (tasks) mein toota hai, jaise "ye file padho", "ise parse karo", "ise transform karo", "is route ka chunk banao". Har task ka result **cache** hota hai aur engine yaad rakhta hai ki kaunsa task kis input pe depend karta hai. File badli toh sirf woh tasks dobara chalte hain jo us file pe depend karte hain; baaki sab cache se. Iske upar dev mein **lazy** bundling: jo route browser ne maanga sirf wahi compile hota hai.

Java side se socho: ye IntelliJ/Gradle ke incremental compile jaisa hai, jahan ek class badalne pe poora project recompile nahi hota. Ek chhota **model** (Turbopack ka real code nahi, sirf idea):

```js run
// A MODEL of function-level caching in an incremental bundler (the idea behind Turbopack).
const files = { 'page.tsx': 'v1', 'button.tsx': 'v1', 'utils.ts': 'v1' };
const imports = { 'page.tsx': ['button.tsx', 'utils.ts'], 'button.tsx': ['utils.ts'], 'utils.ts': [] };

let cache = new Map();          // task id -> { inputs, value }
let executed = [];

// Run a task only if its inputs changed since the last run
function task(id, inputs, compute) {
  const sig = JSON.stringify(inputs);
  const hit = cache.get(id);
  if (hit && hit.sig === sig) return hit.value;
  executed.push(id);
  const value = compute();
  cache.set(id, { sig, value });
  return value;
}

const compile = file => task('compile ' + file, [files[file]], () => `js(${file}@${files[file]})`);

function bundle(entry) {
  const seen = new Set();
  const walk = f => { if (seen.has(f)) return; seen.add(f); imports[f].forEach(walk); };
  walk(entry);
  const modules = [...seen].map(compile);                 // inputs = compiled modules
  return task('bundle ' + entry, modules, () => `chunk[${modules.length} modules]`);
}

function build(label) {
  executed = [];
  const out = bundle('page.tsx');
  console.log(`${label.padEnd(28)} ran ${executed.length} task(s): ${executed.join(', ') || '-'}  -> ${out}`);
}

build('cold start');
build('no change');
files['button.tsx'] = 'v2';                                // edit one file
build('edit button.tsx');

const onDisk = JSON.stringify([...cache]);                 // filesystem cache (16.1: on by default in dev)
cache = new Map(JSON.parse(onDisk));                       // "restart" the dev server
build('restart with disk cache');
cache = new Map();
build('restart without disk cache');
```

```output
cold start                   ran 4 task(s): compile page.tsx, compile button.tsx, compile utils.ts, bundle page.tsx  -> chunk[3 modules]
no change                    ran 0 task(s): -  -> chunk[3 modules]
edit button.tsx              ran 2 task(s): compile button.tsx, bundle page.tsx  -> chunk[3 modules]
restart with disk cache      ran 0 task(s): -  -> chunk[3 modules]
restart without disk cache   ran 4 task(s): compile page.tsx, compile button.tsx, compile utils.ts, bundle page.tsx  -> chunk[3 modules]
```

Real Turbopack inputs compare nahi karta, woh dependency graph track karke sirf affected tasks ko "dirty" mark karta hai, par idea yahi hai: **kaam ka size change ke size jitna**, project ke size jitna nahi. Aakhri do lines filesystem cache ka point dikhati hain: cache disk pe hai toh dev server restart ke baad bhi warm start.

### 16.x mein Turbopack

| Version | Kya aaya |
|---|---|
| 16.0 | Turbopack stable aur default (`dev` + `build`) |
| 16.1 | `next dev` ke liye **filesystem cache** stable aur default on: restart ke baad compile tez; experimental bundle analyzer |
| 16.2 | Dev startup aur rendering aur tez |
| 16.5 | Turbopack builds aur tez; `next build --analyze` |

Build ke liye bhi disk cache hai: installed 16.5.1 ke config types mein `experimental.turbopackFileSystemCacheForBuild` ka default `true` likha hai (ye kis exact version mein default hua, woh release notes se confirm karo). Speed ke numbers Next team ke blog mein hain, par interview mein "mere app pe itna tez hua" tabhi bolo jab tumne khud measure kiya ho; safe line: "incremental computation + function-level caching + lazy bundling, isliye cold start aur HMR dono tez".

::: interview
"Turbopack webpack se tez kyun hai?" Achha jawab: "Rust ki wajah se kuch hai, par main wajah architecture hai. Turbopack ek incremental computation engine pe bana hai: har chhota step (read, parse, transform, chunk) ek cached function hai aur engine dependencies track karta hai, toh file change pe sirf affected functions dobara chalte hain. Dev mein sirf requested routes compile hote hain, aur 16.1 se cache disk pe persist hota hai, toh restart bhi warm hai. Trade-off: webpack plugins seedha nahi chalte, loaders `turbopack.rules` se chal jaate hain."
:::

## Caching ki kahani: 14 → 15 → 16

Cache Components samajhne se pehle ye samjho ki problem kya thi. Next ka caching model teen baar badla:

| Version | `fetch()` default | GET Route Handlers | Page default | Mental model |
|---|---|---|---|---|
| 13 / 14 | **Cached** (`force-cache`) | Cached (static) | Static jab tak dynamic API na chhuo | "Sab cached hai jab tak opt-out na karo" |
| 15 | **Not cached** | Not cached | Static jab tak dynamic API na chhuo | "Uncached default, fetch options / `unstable_cache` / segment config se opt-in" |
| 16 + `cacheComponents` | Not cached | Not cached | **Dynamic by default**, static shell automatic (PPR) | "Jo cache karna hai uspe `'use cache'` lagao" |

Next 14 mein sabse common complaint thi: "maine DB update kiya, page purana kyun dikha raha hai?" Kyunki fetch chupchaap cache ho raha tha, aur route bhi build time pe static ban gaya tha. Caching ke knobs chaar jagah bikhre the: `fetch` options, `unstable_cache`, `export const revalidate`/`dynamic`, aur `cookies()` jaisi APIs jo poore route ko dynamic bana deti thi. Ek line add karo aur poora page static se dynamic ho jaaye, ye debug karna mushkil tha.

Next 15 ne default ulta kiya (fetch uncached). Next 16 ka Cache Components model aage jaata hai: **caching code ke paas, explicit, aur ek hi primitive se** (`'use cache'`). Spring developer ke liye socho: framework chupchaap har repository call cache kar de, versus tum khud chuno ki kis method pe `@Cacheable` lagana hai. Next 14 pehla tha, Cache Components doosra hai.

## Cache Components: dynamic by default, caching opt-in

### On karna

```ts
// next.config.ts
import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  cacheComponents: true,
};

export default nextConfig;
```

Ye ek flag purane `experimental.dynamicIO` aur `experimental.ppr` ki jagah leta hai. Is flag ke saath teen cheezein milti hain: `'use cache'` directive, `cacheLife`/`cacheTag` APIs, aur **Partial Prerendering** (PPR). 16.4 ke blog ke hisaab se Cache Components ab saare apps ke liye recommended hain, `create-next-app` inhe default on karta hai, aur Next.js 17 mein ye default banenge. Installed 16.5.1 mein config ka default abhi bhi `false` hai, toh purane app mein flag khud lagana padta hai.

### Naya mental model

Cache Components ke saath har Server Component ka data teen mein se ek category mein aata hai:

| Category | Example | Kahan render hota hai |
|---|---|---|
| **Pure / sync** | Static JSX, imported constants | Build time pe, static shell mein |
| **Cached** | `'use cache'` wala function/component | Build time pe (shell mein), phir `cacheLife` ke hisaab se revalidate |
| **Dynamic (request-time)** | Uncached `fetch`/DB call, `cookies()`, `headers()`, `searchParams`, `connection()` | Har request pe; **`<Suspense>` ke andar hona chahiye** |

Rule jo sabse zyada pakadta hai: Cache Components on hain aur tumne **uncached data ya runtime API ko `<Suspense>` boundary ke bahar** access kiya (aur `'use cache'` bhi nahi lagaya), toh `next build` error deta hai. Matlab Next tumse explicitly puchta hai: "ye cache karna hai (`'use cache'`) ya request time pe stream karna hai (`<Suspense>`)?" Beech ka "pata nahi, chhod do" option ab nahi hai.

### `'use cache'` teen levels pe

Directive function ki **pehli line** pe ya file ke **top** pe. Teen jagah use hota hai:

```ts
// app/lib/products.ts  -- function level
import { cacheLife, cacheTag } from 'next/cache';

type Product = { id: string; name: string; price: number };
declare const db: { product: { findById(id: string): Promise<Product> } };

export async function getProduct(id: string): Promise<Product> {
  'use cache';
  cacheLife('hours');            // how long this entry lives (see the cacheLife section)
  cacheTag(`product:${id}`);     // a label to invalidate it later
  return db.product.findById(id);
}
```

```tsx
// app/components/price-list.tsx  -- component level
import { cacheLife, cacheTag } from 'next/cache';

declare const db: { price: { findMany(): Promise<{ sku: string; amount: number }[]> } };

export async function PriceList() {
  'use cache';
  cacheLife('minutes');
  cacheTag('prices');
  const prices = await db.price.findMany();
  return (
    <ul>
      {prices.map(p => <li key={p.sku}>{p.sku}: {p.amount}</li>)}
    </ul>
  );
}
```

```tsx
// app/blog/page.tsx  -- file level: every export of this file is cached
'use cache';

import { cacheLife } from 'next/cache';

declare function getPosts(): Promise<{ slug: string; title: string }[]>;

export default async function BlogPage() {
  cacheLife('days');
  const posts = await getPosts();
  return <ul>{posts.map(p => <li key={p.slug}>{p.title}</li>)}</ul>;
}
```

File-level `'use cache'` mein file ke saare exports async functions hone chahiye. Page ya layout level pe lagaya toh poora route segment ek cached unit ban jaata hai: ye purane `export const dynamic = 'force-static'` ka naya roop hai.

::: tip
`'use cache'` ek **compiler transform** hai, Spring ki tarah runtime proxy nahi. Spring mein `@Cacheable` method ko same class ke andar se call karo toh proxy bypass hota hai aur cache kaam nahi karta (self-invocation pitfall, [spring-05](#/topic/spring-05)). `'use cache'` function ko compiler khud wrap karta hai, toh same file se call karo ya doosri file se, cache lagta hai.
:::

### Partial Prerendering: static shell + dynamic holes

Cache Components ke saath har route **build time pe prerender** hota hai. Prerender ke dauraan Next component tree render karta hai: jo pure/cached hai woh HTML ban jaata hai, aur jo dynamic hai (Suspense ke andar) uski jagah **fallback** chala jaata hai. Ye HTML = **static shell**. Request aane pe shell turant (CDN se bhi) chala jaata hai, aur server usi response mein dynamic holes ko render karke **stream** kar deta hai.

```tsx
// app/products/[id]/page.tsx
import { Suspense } from 'react';
import { cookies } from 'next/headers';

declare function getProduct(id: string): Promise<{ name: string; price: number }>;  // the 'use cache' function above
declare function getCart(sessionId: string | undefined): Promise<{ count: number }>;

export default async function ProductPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <main>
      <h1>Store</h1>                                   {/* static: in the shell */}
      <Suspense fallback={<p>Loading product...</p>}>
        <ProductInfo params={params} />                {/* cached data, keyed by id */}
      </Suspense>
      <Suspense fallback={<p>Loading cart...</p>}>
        <CartBadge />                                  {/* per user: a dynamic hole */}
      </Suspense>
    </main>
  );
}

async function ProductInfo({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const product = await getProduct(id);                // 'use cache' inside
  return <p>{product.name}: {product.price}</p>;
}

async function CartBadge() {
  const session = (await cookies()).get('session')?.value;   // runtime API: request time
  const cart = await getCart(session);
  return <span>Cart: {cart.count}</span>;
}
```

`params` bhi request-time data hai jab tak tum `generateStaticParams` se build time pe known values na do, isliye `ProductInfo` ko bhi Suspense mein rakha. `generateStaticParams` diya toh un ids ke liye product info bhi shell mein aa sakta hai.

```mermaid
flowchart LR
  B["next build: prerender"] --> S["Static shell HTML: h1 + fallbacks"]
  B --> P["Postponed holes: CartBadge"]
  R["Request"] --> S
  R --> D["Server renders holes"]
  D --> St["Streamed into the same response"]
```

Ye Next ka private jaadu nahi hai. React 19.2 ne `react-dom` mein Partial Prerendering ke APIs diye: `prerender` (static output + "postponed state") aur `resume` (baad mein bache hue holes render karo). Neeche **React ke asli APIs** se PPR ka chhota demo hai. `Cart` component build time pe ek aise promise pe atak jaata hai jo kabhi resolve nahi hota, bilkul jaise `connection()` prerender ke dauraan kabhi resolve nahi hota; hum prerender ko abort karte hain toh woh hole ban jaata hai:

```tsx run
import { Suspense, use } from 'react';
import { prerender } from 'react-dom/static';
import { resume } from 'react-dom/server';

let isRequest = false;                        // false during "next build"
const neverDuringBuild = new Promise<void>(() => {});
let cartPromise: Promise<string> | null = null;

function Cart() {
  if (!isRequest) use(neverDuringBuild);      // like connection(): never resolves while prerendering
  cartPromise ??= Promise.resolve('3 items'); // per-request data
  return <span>Cart: {use(cartPromise)}</span>;
}

function Page() {
  return (
    <main>
      <h1>Store</h1>
      <p>Static product grid</p>
      <Suspense fallback={<span>Loading cart...</span>}>
        <Cart />
      </Suspense>
    </main>
  );
}

const html = async (stream: ReadableStream<Uint8Array>) => {
  let s = '';
  for await (const chunk of stream as unknown as AsyncIterable<Uint8Array>) s += Buffer.from(chunk).toString();
  return s.replace(/<script>[\s\S]*?<\/script>/g, '<script>...</script>');
};

// 1. Build time: prerender, then abort whatever is still waiting
const controller = new AbortController();
const pending = prerender(<Page />, { signal: controller.signal, onError() {} });
setTimeout(() => controller.abort(), 10);
const { prelude, postponed } = await pending;
console.log('BUILD   static shell:', await html(prelude));
const saved = JSON.stringify(postponed);      // Next stores this next to the shell
console.log('BUILD   postponed state saved:', postponed !== null, `(${typeof saved})`);

// 2. Request time: send the shell (from a CDN), then resume only the holes
isRequest = true;
const rest = await resume(<Page />, JSON.parse(saved));
console.log('REQUEST streamed hole:', await html(rest));
```

```output
BUILD   static shell: <main><h1>Store</h1><p>Static product grid</p><!--$?--><template id="B:0"></template><span>Loading cart...</span><!--/$--></main><script>...</script>
BUILD   postponed state saved: true (string)
REQUEST streamed hole: <div hidden id="S:0"><span>Cart: <!-- -->3 items</span></div><script>...</script>
```

Output padho: shell mein `h1`, static grid aur cart ka **fallback** hai, plus ek placeholder (`<template id="B:0">`). Request time pe `resume` sirf hole render karta hai: hidden `div` mein asli cart (`<!-- -->` bas React ka text separator hai) aur ek chhota inline script jo use placeholder ki jagah swap kar deta hai. Static hissa dobara render nahi hua. Next yahi karta hai, bas shell ko build output mein store karke, aur dono ko ek hi HTTP response mein bhejke. (`Buffer` yahan Node ka hai; scripts output mein chhota karke dikhaye.)

### `connection()`: "mujhe asli request chahiye"

Kabhi component koi runtime API nahi chhoota par phir bhi har request pe alag hona chahiye, jaise `new Date()` ya `Math.random()` ya koi non-fetch SDK call. Prerender ke time ye values build time pe hi freeze ho jaatin. `connection()` (from `next/server`) bolta hai: "is line ke aage ka kaam request time pe hoga". Types ke docs ke words mein: prerender ke dauraan ye kabhi resolve nahi hota, request ke time turant resolve hota hai.

```tsx
// app/components/server-time.tsx
import { connection } from 'next/server';

export async function ServerTime() {
  await connection();                          // everything below is request-time
  const now = new Date().toISOString();
  return <time dateTime={now}>Rendered at {now}</time>;
}
// Render it inside <Suspense> so the rest of the page stays in the static shell.
```

Ye purane `unstable_noStore()` ka replacement hai. Cache Components ke saath agar tum `new Date()`/`Math.random()` uncached component mein bina `connection()` ke use karte ho, toh Next prerender ke dauraan error/warning deta hai, taaki galti se build-time value freeze na ho.

::: note
16.3 ne `cacheComponents: true` + `partialPrefetching: true` ke saath opt-in "Instant Navigations" diye: `<Link>` prefetch sirf route ka static hissa laata hai. 16.4 ne `next/cache` se `navigation()` diya: `await navigation()` ke neeche ka kaam per-user runtime prefetch mein nahi, asli navigation pe hota hai (types ke docs ke mutabik, `connection()` ki tarah ye subtree ko request-dependent mark nahi karta). Ye naye, niche APIs hain; interview mein naam pata hona kaafi hai.
:::

## `cacheLife`: stale, revalidate, expire

`cacheLife` batata hai ki `'use cache'` entry kitni der zinda rahe. Teen numbers (seconds mein):

| Field | Kiske liye | Matlab |
|---|---|---|
| **stale** | Client (browser router cache) | Itni der tak client cached result bina server se puche use kar sakta hai |
| **revalidate** | Server | Itne time ke baad agli request pe **purana value turant milta hai** aur background mein naya banta hai (stale-while-revalidate) |
| **expire** | Server | Itni der tak koi request na aaye toh entry expire; agli request **naya value ka wait** karti hai (blocking) |

Types ki docs ek achha analogy deti hain: ye lagbhag `Cache-Control: max-age=stale, s-maxage=revalidate, stale-while-revalidate=(expire - revalidate)` jaisa hai ([CDN caching hld-06](#/topic/hld-06) mein ye headers dekhe the).

Built-in profiles (installed `next@16.5.1` ke types aur config defaults se):

| Profile | stale | revalidate | expire | Kab |
|---|---|---|---|---|
| `default` | 5 min | 15 min | never | Profile na do toh |
| `seconds` | 30 s | 1 s | 1 min | Live-ish data (scores, stock) |
| `minutes` | 5 min | 1 min | 1 hour | Feeds, counts |
| `hours` | 5 min | 1 hour | 1 day | Product details, inventory |
| `days` | 5 min | 1 day | 1 week | Blog posts |
| `weeks` | 5 min | 1 week | 30 days | Docs, rarely changing pages |
| `max` | 5 min | 30 days | bahut lamba (types: "never") | Static content jo sirf tag se invalidate ho |

Custom profile do tarah se:

```ts
// next.config.ts
import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  cacheComponents: true,
  cacheLife: {
    catalog: { stale: 300, revalidate: 900, expire: 86_400 },   // a named profile
  },
};

export default nextConfig;
```

```ts
// app/lib/catalog.ts
import { cacheLife } from 'next/cache';

declare function loadCategories(): Promise<string[]>;
declare function loadBanner(): Promise<string>;

export async function getCategories() {
  'use cache';
  cacheLife('catalog');                                // the custom profile from next.config.ts
  return loadCategories();
}

export async function getBanner() {
  'use cache';
  cacheLife({ stale: 60, revalidate: 120, expire: 600 });   // inline
  return loadBanner();
}
```

Do details jo interview mein kaam aati hain:

- **Nested caches**: cached function andar doosra cached function call kare toh andar wali chhoti lifetime bahar wali entry tak propagate ho sakti hai (khaaskar jab bahar wala apna `cacheLife` na de). Types ki docs kehti hain ki jo field nahi diya, uske liye doosre `cacheLife` calls ka **sabse chhota** value lagta hai. Exact rules current docs se confirm karo; practical rule: bahar wali entry pe bhi soch ke `cacheLife` do.
- **Bahut chhoti lifetime** wale caches (docs ke hisaab se roughly `revalidate: 0` ya expire 5 minute se kam, jaise `seconds`) ko Next static shell mein nahi daalta; woh request time pe chalte hain, toh unhe `<Suspense>` chahiye. Logic: jo cheez har second badalti hai usse build-time HTML mein freeze karna bekaar hai.

::: tip
Spring se mapping: `cacheLife.revalidate` ≈ Caffeine ka `refreshAfterWrite` (purana value do, background mein reload), `cacheLife.expire` ≈ `expireAfterAccess`/`expireAfterWrite` (entry gayi, agla caller wait karega), `cacheTag` + `updateTag` ≈ `@CacheEvict`. Caching strategies ka general discussion [hld-13](#/topic/hld-13) mein.
:::

## Cache keys, `cacheTag` aur kya nahi kar sakte

### Key kaise banti hai

`'use cache'` function ki entry ki key mein ye cheezein jaati hain:

1. **Build ID** (naya deploy = naye keys, jab tak remote cache ko cross-deployment na bolo; neeche dekho)
2. **Function ki identity** (kaunsi file, kaunsa function)
3. **Arguments**, serialize karke
4. **Closed-over values**: function bahar ke scope ka koi variable use karta hai toh woh bhi argument ki tarah key mein

```tsx
// app/products/page.tsx
import { cacheLife } from 'next/cache';

declare function priceIn(currency: string, sku: string): Promise<number>;

export default async function Page({ searchParams }: { searchParams: Promise<{ cur?: string }> }) {
  const currency = (await searchParams).cur ?? 'INR';

  async function price(sku: string) {
    'use cache';
    cacheLife('hours');
    return priceIn(currency, sku);   // `currency` is closed over: it becomes part of the key
  }

  return <p>{await price('sku-1')} {currency}</p>;
}
```

`price('sku-1')` ki INR aur USD wali entries alag hain, kyunki `currency` key mein hai. (Ye page `searchParams` padhta hai, toh ise kisi `<Suspense>` ke andar render hona chahiye; layout mein boundary maan ke chalo.)

Arguments aur return values **serializable** hone chahiye (React Server Components wali serialization: primitives, plain objects, arrays, `Date`, `Map`, `Set`, JSX...). Class instances, functions ya `Symbol` key mein nahi ja sakte. Ek exception: `children` jaise non-serializable props ko cached component **pass-through** kar sakta hai (andar unhe padhe ya badle bina sirf render kare); tab woh key ka hissa nahi bante, toh bahar ka dynamic content cached shell ke andar slot ho sakta hai.

### `cacheTag`

`cacheTag('a', 'b')` entry pe labels lagata hai. Baad mein `revalidateTag('a', 'max')` ya `updateTag('a')` se us label wali **saari** entries invalidate hoti hain, chahe woh kisi bhi function ki hon. Naming tip: entity + id (`product:42`) aur collection (`products`) dono lagao, taaki ek product badle toh `product:42` aur listing badle toh `products`.

### `'use cache'` ke andar kya nahi kar sakte

Default `'use cache'` entry **sab users mein share** hoti hai. Isliye uske andar request-specific APIs allowed nahi: `cookies()`, `headers()`, `searchParams` andar padhoge toh Next error deta hai. Fix: **bahar padho, argument mein pass karo**, taaki woh value key ka hissa bane:

```tsx
// app/dashboard/page.tsx
import { Suspense } from 'react';
import { cookies } from 'next/headers';
import { cacheLife, cacheTag } from 'next/cache';

declare function loadOrders(userId: string): Promise<{ id: string }[]>;

// Wrong: reading cookies() inside 'use cache' is an error at runtime/build
// async function getMyOrders() {
//   'use cache';
//   const userId = (await cookies()).get('uid')?.value;
//   ...
// }

// Right: read outside, pass in; the userId becomes part of the cache key
async function getOrders(userId: string) {
  'use cache';
  cacheLife('minutes');
  cacheTag(`orders:${userId}`);
  return loadOrders(userId);
}

async function Orders() {
  const userId = (await cookies()).get('uid')?.value ?? 'guest';
  const orders = await getOrders(userId);
  return <p>{orders.length} orders</p>;
}

export default function Page() {
  return (
    <Suspense fallback={<p>Loading orders...</p>}>
      <Orders />
    </Suspense>
  );
}
```

Doosri cheez jo andar mat karo: side effects (email bhejna, counter badhana) aur "abhi ka time" dikhana. Cached function **har baar nahi chalta**, toh side effect kabhi-kabhi hi hoga, aur `new Date()` cache bante waqt ka time freeze kar dega (Trap 6).

### `'use cache: remote'` aur `'use cache: private'`

Default `'use cache'` ka storage server ka **in-memory** cache hai (plus build time pe static shell). Serverless/multiple instances pe har instance ki memory alag hoti hai aur cold start pe khaali. Do variants:

| Directive | Kahan store | Kab | Dhyaan |
|---|---|---|---|
| `'use cache'` | Server memory (default handler) + prerender output | Shared data, zyada tar cases | Instances ke beech share nahi |
| `'use cache: remote'` | **Remote cache handler** (config mein `cacheHandlers.remote`, jaise Redis/KV) | Dynamic context mein bhi shared, durable cache chahiye (jaise `connection()`/`cookies()` ke baad) | Har read pe network hop; handler tum configure karte ho (ya platform deta hai). 16.5: remote entries **deployments ke beech** reuse ho sakti hain |
| `'use cache: private'` | Sirf browser memory (server pe store nahi, docs ke mutabik) | Per-user data jahan `cookies()`/`headers()` andar padhna zaroori ho | Naya aur kam use hone wala; exact rules current docs se confirm karo |

```ts
// next.config.ts
import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  cacheComponents: true,
  cacheHandlers: {
    remote: './cache-handlers/redis-handler.js',   // your CacheHandler implementation
  },
};

export default nextConfig;
```

`CacheHandler` ka type `next/cache` se export hota hai, toh custom handler type-safe likh sakte ho. Ye Spring ke `CacheManager` ko Caffeine se Redis pe switch karne jaisa hai: annotation wahi, storage alag.

## Runnable model: `'use cache'` ek fake clock pe

Ab sab ek saath: key from args, tags, `revalidate`/`expire`, `revalidateTag(tag, 'max')` aur `updateTag(tag)`. Ye **model** hai, Next ka asli code nahi; clock fake hai taaki timeline deterministic rahe.

```ts run
// A MODEL of 'use cache' + cacheLife + cacheTag + revalidateTag/updateTag. Not Next.js code.
type Profile = { revalidate: number; expire: number };
type Entry = { value: unknown; at: number; tags: string[]; profile: Profile; stale: boolean; expired: boolean };

let now = 0;                                         // fake clock, seconds
const store = new Map<string, Entry>();
const log = (msg: string) => console.log(`t=${String(now).padStart(5)}  ${msg}`);

function serialize(args: unknown[]): string {
  return JSON.stringify(args, (_k, v) => {
    if (typeof v === 'function' || typeof v === 'symbol') throw new TypeError('argument is not serializable');
    return v;
  });
}

function cached<A extends unknown[], R>(
  fnId: string, profile: Profile, tagsFor: (...a: A) => string[], fn: (...a: A) => R,
) {
  return (...args: A): R => {
    const key = fnId + serialize(args);              // function identity + arguments
    const e = store.get(key);
    const compute = (why: string) => {
      const value = fn(...args);
      store.set(key, { value, at: now, tags: tagsFor(...args), profile, stale: false, expired: false });
      log(`${key.padEnd(20)} ${why} -> ${value}`);
      return value;
    };
    if (!e) return compute('MISS, computed (caller waited)');
    const age = now - e.at;
    if (e.expired || age >= e.profile.expire) return compute('EXPIRED, recomputed (caller waited)');
    if (e.stale || age >= e.profile.revalidate) {
      log(`${key.padEnd(20)} STALE, served ${e.value} immediately`);
      compute('  background refresh');           // the next request gets this one
      return e.value as R;
    }
    log(`${key.padEnd(20)} HIT -> ${e.value}`);
    return e.value as R;
  };
}

function revalidateTag(tag: string, profile: 'max') {   // stale-while-revalidate
  for (const e of store.values()) if (e.tags.includes(tag)) e.stale = true;
  log(`revalidateTag('${tag}', '${profile}'): marked stale`);
}
function updateTag(tag: string) {                        // expire now: read-your-writes
  for (const e of store.values()) if (e.tags.includes(tag)) e.expired = true;
  log(`updateTag('${tag}'): expired`);
}

// --- the "database" and one cached function with cacheLife('minutes') ---
const db: Record<string, number> = { p1: 499, p2: 999 };
let dbReads = 0;
const getPrice = cached('getPrice', { revalidate: 60, expire: 3600 },
  (id: string) => [`product:${id}`],
  (id: string) => { dbReads++; return db[id]; });

now = 0;    getPrice('p1');
now = 10;   getPrice('p1'); getPrice('p2');
now = 30;   db.p1 = 449; log('db: p1 = 449 (nobody invalidated)');
now = 40;   getPrice('p1');
now = 70;   getPrice('p1');
now = 75;   getPrice('p1');
now = 100;  db.p1 = 399; revalidateTag('product:p1', 'max');
now = 101;  getPrice('p1');
now = 102;  getPrice('p1');
now = 200;  db.p1 = 349; updateTag('product:p1');
now = 201;  getPrice('p1');
now = 5000; getPrice('p2');
try {
  (getPrice as unknown as (x: unknown) => number)(() => 'p1');
} catch (e) {
  log(`getPrice(() => 'p1') threw: ${(e as Error).message}`);
}
console.log('db reads:', dbReads);
```

```output
t=    0  getPrice["p1"]       MISS, computed (caller waited) -> 499
t=   10  getPrice["p1"]       HIT -> 499
t=   10  getPrice["p2"]       MISS, computed (caller waited) -> 999
t=   30  db: p1 = 449 (nobody invalidated)
t=   40  getPrice["p1"]       HIT -> 499
t=   70  getPrice["p1"]       STALE, served 499 immediately
t=   70  getPrice["p1"]         background refresh -> 449
t=   75  getPrice["p1"]       HIT -> 449
t=  100  revalidateTag('product:p1', 'max'): marked stale
t=  101  getPrice["p1"]       STALE, served 449 immediately
t=  101  getPrice["p1"]         background refresh -> 399
t=  102  getPrice["p1"]       HIT -> 399
t=  200  updateTag('product:p1'): expired
t=  201  getPrice["p1"]       EXPIRED, recomputed (caller waited) -> 349
t= 5000  getPrice["p2"]       EXPIRED, recomputed (caller waited) -> 999
t= 5000  getPrice(() => 'p1') threw: argument is not serializable
db reads: 6
```

Timeline padho:

- `t=0`: pehli baar MISS. `t=10`: same args HIT; `p2` alag args, alag key, MISS.
- `t=30` pe DB badla par kisi ne invalidate nahi kiya, toh `t=40` pe bhi purana 499 (abhi `revalidate` window ke andar). Cache ka yahi trade-off hai.
- `t=70`: age 70 ≥ revalidate 60. Caller ko **turant purana 499** mila, background mein 449 ban gaya. `t=75` pe naya value. Ye stale-while-revalidate hai: kisi user ne wait nahi kiya, par ek user ne purana data dekha.
- `t=100`: `revalidateTag(tag, 'max')` bhi yahi karta hai, bas time ka wait kiye bina: entry stale mark, agla reader (t=101) purana 449 paata hai, uske baad wala (t=102) 399.
- `t=200`: `updateTag` entry **expire** karta hai: agla reader (t=201) wait karta hai aur seedha 349 paata hai. Jisne abhi price badla, use apna hi purana price nahi dikhna chahiye: read-your-writes.
- `t=5000`: `p2` ko 3600 s tak kisi ne nahi padha, entry expire; blocking recompute.
- Function argument serializable nahi, toh key hi nahi ban sakti.

## Revalidation APIs in Next 16

| API | Kahan call | Kya karta hai | Kab |
|---|---|---|---|
| `revalidateTag(tag, 'max')` | Server Actions **aur** Route Handlers | Tag wali entries stale; agli read purana value deti hai aur background mein refresh (SWR) | CMS webhook, background jobs, jahan thodi der purana chal jaaye |
| `revalidateTag(tag, { expire: 0 })` | Same | Turant expire (Server Action mein `updateTag` jaisa client effect bhi) | Rare; zyada tar `updateTag` likho |
| `updateTag(tag)` | **Sirf Server Actions** | Tag wali entries turant expire, agli read fresh data ka wait karti hai; current route re-render aur client cache invalidate | User ne form submit kiya aur turant apna change dekhna chahiye |
| `refresh()` | **Sirf Server Actions** | Current route ko server se dobara laata hai; **server cache ko nahi chhoota** | Uncached/dynamic data dikha rahe ho (jaise notification count) aur cache invalidate karne ki zaroorat nahi |
| `revalidatePath(path, type?)` | Server Actions, Route Handlers | Path ke cached data/route ko invalidate | Jab tags nahi lagaye, ya poora path refresh karna ho |

```ts
// app/products/actions.ts
'use server';

import { updateTag, revalidateTag, refresh } from 'next/cache';

declare const db: {
  product: { updatePrice(id: string, price: number): Promise<void> };
  notification: { markRead(id: string): Promise<void> };
};

export async function changePrice(id: string, price: number) {
  await db.product.updatePrice(id, price);
  updateTag(`product:${id}`);          // the admin sees the new price right away
  revalidateTag('products', 'max');    // listing pages can refresh in the background
}

export async function markNotificationRead(id: string) {
  await db.notification.markRead(id);  // this data is not cached at all
  refresh();                           // just re-fetch the current route
}
```

```ts
// app/api/cms-webhook/route.ts
import { revalidateTag } from 'next/cache';

export async function POST(request: Request) {
  const { slug } = (await request.json()) as { slug: string };
  revalidateTag(`post:${slug}`, 'max');   // allowed in a Route Handler; updateTag is not
  return Response.json({ revalidated: slug });
}
```

Single-argument `revalidateTag` deprecated hai, aur 16.5.1 ke types mein doosra argument **required** hai, toh TypeScript hi pakad leta hai:

```ts
import { revalidateTag } from 'next/cache';

// @ts-expect-error -- TS2554: Expected 2 arguments, but got 1.
revalidateTag('products');
```

Profile `'max'` recommended hai: entry stale mark hoti hai par lambi lifetime ke saath, toh users ko hamesha kuch na kuch turant milta hai. "Read-your-writes" chahiye toh profile badalne ki jagah `updateTag` use karo.

::: interview
"`revalidateTag` aur `updateTag` mein farak?" Jawab: "`revalidateTag(tag, 'max')` stale-while-revalidate hai: entry stale mark hoti hai, agla request purana data turant paata hai aur background mein naya banta hai; Server Actions aur Route Handlers dono se chalta hai, jaise CMS webhook. `updateTag(tag)` sirf Server Action se: entry turant expire, agla read fresh data ka wait karta hai, aur current route re-render hota hai, toh jisne mutation kiya use apna change turant dikhta hai. `refresh()` cache ko chhoota hi nahi, bas uncached data ke liye route dobara laata hai."
:::

## Purana vs naya: migration table

| Pehle (Next 14/15) | Cache Components ke saath | Note |
|---|---|---|
| `fetch(url, { cache: 'force-cache' })` | Fetch ko `'use cache'` function mein rakho | Caching function level pe, sirf fetch nahi: DB/SDK calls bhi |
| `fetch(url, { next: { revalidate: 3600 } })` | `'use cache'` + `cacheLife('hours')` ya `cacheLife({ revalidate: 3600 })` | |
| `fetch(url, { next: { tags: ['posts'] } })` | `cacheTag('posts')` | |
| `unstable_cache(fn, keyParts, { revalidate, tags })` | `'use cache'` + `cacheLife` + `cacheTag` | Key parts manually nahi dene padte: args se automatic |
| `export const revalidate = 60` | `cacheLife({ revalidate: 60 })` cached scope ke andar | Segment config ki jagah code ke paas |
| `export const dynamic = 'force-dynamic'` | Hata do | Dynamic ab default hai |
| `export const dynamic = 'force-static'` | Page/layout pe `'use cache'` (+ `cacheLife('max')`) | |
| `export const fetchCache = ...` | Hata do | |
| `unstable_noStore()` | `await connection()` | |
| `experimental.dynamicIO` / `experimental.ppr` | `cacheComponents: true` | `export const experimental_ppr` bhi hata do |
| `unstable_cacheLife` / `unstable_cacheTag` | `cacheLife` / `cacheTag` | `unstable_` prefix hata (purane naam abhi alias hain) |
| `revalidateTag('posts')` | `revalidateTag('posts', 'max')` ya action mein `updateTag('posts')` | |

Cache Components on karne ke baad `dynamic`, `revalidate`, `fetchCache` jaise route segment configs ka koi role nahi bachta; Next unke liye error deta hai, toh inhe hatao aur `'use cache'`/`cacheLife` pe le aao.

Migration steps jo practically kaam karte hain:

1. Pehle Next 16 pe upgrade karo (codemod, neeche checklist), **bina** `cacheComponents` ke. App chalna chahiye.
2. `cacheComponents: true` lagao aur `next build` chalao. Build errors list dega: "is route ne uncached data Suspense ke bahar access kiya".
3. Har error pe decide karo: ye data **shared aur thoda purana chal sakta hai**? → `'use cache'` + `cacheLife` + `cacheTag`. **Per-user ya hamesha fresh**? → component ko `<Suspense>` mein rakho.
4. Purane segment configs, `unstable_cache`, fetch caching options hatao.
5. Mutations mein `revalidateTag(tag)` ko `revalidateTag(tag, 'max')` ya `updateTag(tag)` mein badlo.
6. Production build pe har route dekho ki shell mein kya gaya aur kya stream hua.

## `proxy.ts`: `middleware.ts` ka naya naam

### Kyun rename hua

"Middleware" naam se log Express/Spring jaisa samajhte the: ek jagah jahan sab kuch (auth, DB lookups, business logic) ho sakta hai. Asal mein ye file **routes ke aage ek network boundary** hai: request aati hai, tum redirect/rewrite/header set karte ho, aur request aage jaati hai. Next team ne ise `proxy` naam diya taaki role saaf ho. Saath mein: `proxy.ts` **Node.js runtime** pe chalta hai (purana middleware default Edge runtime pe tha). `middleware.ts` deprecated hai par Edge runtime ke use cases ke liye abhi bhi rakha gaya hai; `proxy.ts` mein runtime Edge pe set nahi kar sakte.

### Signature aur matcher

File project root pe (ya `src/` ke andar), `app/` ke bagal mein:

```ts
// proxy.ts
import { NextResponse, type NextRequest } from 'next/server';

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const session = request.cookies.get('session')?.value;

  // 1. Optimistic auth redirect: only checks that a cookie exists
  if (pathname.startsWith('/dashboard') && !session) {
    const login = new URL('/login', request.url);
    login.searchParams.set('from', pathname);
    return NextResponse.redirect(login);
  }

  // 2. A/B test: keep the bucket in a cookie, rewrite to the variant (URL stays the same)
  if (pathname === '/pricing') {
    const bucket = request.cookies.get('bucket')?.value ?? 'a';
    const res = NextResponse.rewrite(new URL(`/pricing/${bucket}`, request.url));
    res.cookies.set('bucket', bucket);
    return res;
  }

  // 3. Pass a header down to Server Components and add one to the response
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set('x-pathname', pathname);
  const res = NextResponse.next({ request: { headers: requestHeaders } });
  res.headers.set('x-frame-options', 'DENY');
  return res;
}

export const config = {
  // Skip static files, images and API routes
  matcher: ['/((?!api|_next/static|_next/image|favicon.ico).*)'],
};
```

`export default function proxy(...)` bhi chalta hai. Type chahiye toh `NextProxy` (aur config ke liye `ProxyConfig`) `next/server` se aate hain; purane `NextMiddleware`/`MiddlewareConfig` deprecated aliases hain. Config option `skipMiddlewareUrlNormalize` bhi `skipProxyUrlNormalize` ban gaya.

Typical uses:

| Use | Kaise |
|---|---|
| Auth redirect (optimistic) | Cookie hai ya nahi, nahi toh `/login` pe redirect |
| Rewrites | `NextResponse.rewrite`: URL same, andar doosra route (A/B, multi-tenant `acme.example.com` → `/tenants/acme`) |
| i18n | `Accept-Language`/cookie dekh ke `/en`, `/hi` pe redirect |
| Headers | Security headers, request id, request headers ko neeche forward karna |
| Bots/geo | Simple allow/deny, region-based redirect |

### Kya NAHI karna

- **Heavy data fetching / DB calls**: proxy matcher wale **har** request pe chalta hai, prefetch requests samet. Yahan 50 ms ka DB call har navigation mein 50 ms jod deta hai. Session ko yahan sirf "hai ya nahi" check karo ya signed token ko locally verify karo, network call mat karo.
- **Isse apna poora auth mat samjho**: proxy optimistic check hai. Server Components, Server Actions aur Route Handlers mein **dobara verify** karo, kyunki Server Action ek POST endpoint hai jise koi bhi seedha call kar sakta hai, aur matcher galat ho toh route proxy se bach bhi sakta hai. Rule: "authorization data ke paas" ([react-12](#/topic/react-12) mein Server Actions ki security).
- **Rendering logic**: response body banana proxy ka kaam nahi; woh routes karte hain.

### Spring Security filter chain se comparison

| | Spring Security filter chain ([spring-11](#/topic/spring-11)) | Next.js `proxy.ts` |
|---|---|---|
| Position | `DispatcherServlet` se pehle, servlet filters | Routes/rendering se pehle |
| Kaun se requests | `securityMatcher` / `requestMatchers` | `config.matcher` |
| Kya kar sakta hai | Authenticate, authorize, headers, redirect, reject | Redirect, rewrite, headers, cookies, short-circuit response |
| Chain | Kai filters, order configurable | Ek function; "chain" tum khud compose karte ho |
| Auth ka final jawab | Haan: `SecurityContext` + method security (`@PreAuthorize`) | **Nahi**: optimistic; asli check page/action/route handler mein |
| Runtime | JVM | Node.js |

Sabse bada farak: Spring Security ek poora authorization framework hai jo controller tak `SecurityContext` le jaata hai; proxy sirf ek gatekeeper hai, aur Next mein final check data access ke paas hota hai.

Ek chhota **model** jo dikhata hai ki matcher kaunse requests chhodta hai aur proxy kya decide karta hai (Web standard `URL` ke saath, Next ke bina):

```ts run
// A MODEL of proxy.ts decisions. Not Next.js code: plain URL objects and a regex matcher.
type Req = { url: string; cookies: Record<string, string>; lang?: string };
type Decision = string;

const matcher = /^\/((?!api|_next\/static|_next\/image|favicon\.ico).*)$/;

function proxy(req: Req): Decision {
  const url = new URL(req.url);
  const path = url.pathname;
  if (path === '/' && !req.cookies.locale && req.lang?.startsWith('hi')) return 'redirect -> /hi';
  if (path.startsWith('/dashboard') && !req.cookies.session) return `redirect -> /login?from=${encodeURIComponent(path)}`;
  if (path === '/pricing') return `rewrite  -> /pricing/${req.cookies.bucket ?? 'a'} (URL unchanged)`;
  return 'next     (+ x-pathname header)';
}

function handle(req: Req) {
  const path = new URL(req.url).pathname;
  const decision = matcher.test(path) ? proxy(req) : 'skipped by matcher, proxy never ran';
  console.log(`${path.padEnd(24)} ${decision}`);
}

const site = 'https://shop.example.com';
handle({ url: `${site}/_next/static/app.js`, cookies: {} });
handle({ url: `${site}/api/orders`, cookies: {} });
handle({ url: `${site}/`, cookies: {}, lang: 'hi-IN' });
handle({ url: `${site}/dashboard/orders`, cookies: {} });
handle({ url: `${site}/dashboard/orders`, cookies: { session: 'abc' } });
handle({ url: `${site}/pricing`, cookies: { bucket: 'b' } });
handle({ url: `${site}/products/42`, cookies: {} });
```

```output
/_next/static/app.js     skipped by matcher, proxy never ran
/api/orders              skipped by matcher, proxy never ran
/                        redirect -> /hi
/dashboard/orders        redirect -> /login?from=%2Fdashboard%2Forders
/dashboard/orders        next     (+ x-pathname header)
/pricing                 rewrite  -> /pricing/b (URL unchanged)
/products/42             next     (+ x-pathname header)
```

Dhyaan do: `/api/orders` matcher ne chhod diya, toh API routes pe proxy ki auth check **lagi hi nahi**. Isliye har route handler/action apna auth khud check kare.

### Migration

```text
npx @next/codemod@canary upgrade latest     # runs the Next 16 codemods, incl. middleware -> proxy
npx @next/codemod@canary middleware-to-proxy .   # only this one
```

Haath se: file ka naam `middleware.ts` → `proxy.ts`, exported function `middleware` → `proxy`, aur `skipMiddlewareUrlNormalize` → `skipProxyUrlNormalize`. Agar tum sach mein Edge runtime pe depend karte ho (jaise kisi platform ki edge location pe chalana), toh abhi `middleware.ts` rakh sakte ho, par woh deprecated path hai.

## Async request APIs: ab sirf `await`

Next 15 ne `params`, `searchParams`, `cookies()`, `headers()`, `draftMode()` ko async banaya tha, par purana sync access ek warning ke saath chalne diya. **Next 16 mein sync access hat gaya.** Ye prerendering ki wajah se zaroori tha: Next ko pata chalna chahiye ki component kab request data pe "wait" karta hai, taaki us point pe static shell rok sake. Promise pe `await` hi woh signal hai.

```tsx
// app/blog/[slug]/page.tsx
import { cookies, headers, draftMode } from 'next/headers';
import type { Metadata } from 'next';

type Props = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  return { title: `Post: ${slug}` };
}

export default async function PostPage({ params, searchParams }: Props) {
  const { slug } = await params;
  const { ref } = await searchParams;
  const theme = (await cookies()).get('theme')?.value ?? 'light';
  const ua = (await headers()).get('user-agent') ?? 'unknown';
  const { isEnabled: preview } = await draftMode();
  return (
    <article data-theme={theme}>
      <h1>{slug}</h1>
      <p>ref={String(ref)} preview={String(preview)} ua={ua.length > 0 ? 'yes' : 'no'}</p>
    </article>
  );
}
```

Client Component mein `params` promise mile toh React 19 ka `use()` lagao (ya `useParams()` hook):

```tsx
// app/blog/[slug]/client-view.tsx
'use client';

import { use } from 'react';

export function ClientView({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params);
  return <p>Viewing {slug}</p>;
}
```

Bhoolne pe kya hota hai? Purana code `params.slug` padhta hai, par `params` ab Promise hai. TypeScript ise pakad leta hai (`Promise` pe `slug` property nahi), par JS file ya `any` mein ye chupchaap `undefined` deta hai:

```js run
// What old sync code sees in Next 16: params is a Promise now
const params = Promise.resolve({ slug: 'nextjs-16' });

const slugOld = params.slug;                       // sync access: no such property on a Promise
console.log('sync access  ->', slugOld);
console.log('template     ->', `/blog/${params.slug}`);

(async () => {
  const { slug } = await params;
  console.log('await params ->', slug);
})();
```

```output
sync access  -> undefined
template     -> /blog/undefined
await params -> nextjs-16
```

Codemod `next-async-request-api` (Next 15 ke time se) zyada tar jagah `await` laga deta hai; jahan woh nahi kar paata wahan comment chhodta hai.

## Baaki breaking changes aur naye features

### Hataye ya badle gaye

| Change | Kya karo |
|---|---|
| **AMP** support hata | AMP pages normal pages bana do |
| **`next lint`** command hata; `next build` ab lint nahi karta | ESLint (ya Biome) seedha chalao; codemod `next-lint-to-eslint-cli` |
| `serverRuntimeConfig` / `publicRuntimeConfig` hata | Environment variables (`process.env`, client ke liye `NEXT_PUBLIC_*`) |
| Sync `params`/`cookies()`/... hata | `await` (upar) |
| Parallel routes: har slot ko **explicit `default.tsx`** chahiye | Nahi toh build fail; `default.tsx` mein `null` ya `notFound()` |
| `next/image` defaults badle: `minimumCacheTTL` 60 s se **4 ghante** | Jaldi badalne wali images ke liye config mein kam karo |
| `experimental.dynamicIO`, `experimental.ppr` | `cacheComponents` |
| `middleware.ts` deprecated | `proxy.ts` |
| Single-arg `revalidateTag` deprecated | Profile do |
| Node.js **20.9+**, TypeScript **5.1+** | CI images update karo |

Parallel route slot ka `default.tsx`:

```tsx
// app/@modal/default.tsx
export default function Default() {
  return null;   // nothing to show in this slot when no route matches it
}
```

`default.tsx` ki zaroorat kyun: hard navigation (refresh) pe Next ko har slot ke liye kuch render karna hota hai; jab slot ka koi segment current URL se match nahi karta, toh `default` hi fallback hai. Pehle `default` missing hone pe ye bug sirf hard refresh pe 404 ke roop mein dikhta tha; ab build hi fail hota hai, taaki woh production tak na pahunche.

### React Compiler (stable support)

```ts
// next.config.ts
import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  reactCompiler: true,   // needs babel-plugin-react-compiler installed; not on by default
};

export default nextConfig;
```

React Compiler 1.0 (Oct 2025) components aur hooks ko build time pe auto-memoize karta hai, toh manual `useMemo`/`useCallback`/`memo` ki zaroorat kam hoti hai ([react-04](#/topic/react-04), [react-08](#/topic/react-08)). Next 16 mein support stable hai par **default off**, kyunki compiler Babel se chalta hai aur build time badhta hai. Ye bhi yaad rakho ki compiler tabhi sahi chalta hai jab code Rules of React follow kare (render pure, props/state mutate nahi).

### React 19.2 / 19.3 App Router mein

Next 16 ka App Router React ke latest canary features ke saath aata hai, aur 16.4 se React 19.3 ship karta hai:

- **View Transitions**: `<ViewTransition>` se elements ke beech animation, sirf Transition-marked updates pe (navigation Transitions hote hain). 16.2 ne `next/link` pe `transitionTypes` prop diya, taaki navigation ke type ke hisaab se animation chuno:

```tsx
// app/components/nav.tsx
import Link from 'next/link';

export function Nav() {
  return (
    <nav>
      <Link href="/products" transitionTypes={['slide-forward']}>Products</Link>
      <Link href="/" transitionTypes={['slide-back']}>Home</Link>
    </nav>
  );
}
```

- **`<Activity mode="hidden">`**: UI chhupao par state rakho (tabs, back navigation). Next isse routes ka state preserve karne mein use kar sakta hai.
- **`useEffectEvent`**: Effect ka non-reactive "event" hissa.

Inki depth [react-08](#/topic/react-08) mein hai; yahan bas itna ki Next 16 pe ye bina extra setup available hain.

### Build Adapters

16.0 mein Build Adapters API (alpha) aaya aur 16.2 mein stable hua: deployment platforms (Vercel ke alawa bhi) ek adapter likh ke Next ke build output ko apne infra ke hisaab se customize kar sakte hain (config key `adapterPath`). Interview angle: "Next sirf Vercel pe hi achha chalta hai?" Jawab mein ye point kaam aata hai: adapters + self-hosting (`output: 'standalone'`) + custom cache handlers.

### `catchError` (16.3)

16.3 ne `next/error` se `catchError` diya: component level pe error boundary banane ka helper, `error.tsx` ka granular counterpart. Fallback function ko props aur `ErrorInfo` (jisme `retry` hai) milta hai. Ye client module graph mein hi chalta hai:

```tsx
// app/components/widget-boundary.tsx
'use client';

import { catchError, type ErrorInfo } from 'next/error';

function WidgetFallback(props: { title: string }, info: ErrorInfo) {
  return (
    <div role="alert">
      <p>{props.title} failed to load.</p>
      <button onClick={() => info.retry()}>Retry</button>
    </div>
  );
}

export default catchError(WidgetFallback);
```

Error boundaries ka concept [react-05](#/topic/react-05) mein. 16.3 ne **root params** (`next/root-params`) bhi introduce kiye, jisse layout ke root dynamic segment (jaise `[lang]`) ko deep components bina prop drilling ke padh sakein; iske types project ke `.next` folder mein generate hote hain, toh exact usage current docs se dekho.

## 16.1 se 16.5: highlights

| Version | Date | Highlights |
|---|---|---|
| **16.0** | Oct 2025 | Cache Components (`cacheComponents`), `proxy.ts`, Turbopack default, React Compiler support stable, `revalidateTag(tag, profile)`, `updateTag`, `refresh`, async-only request APIs, AMP / `next lint` / runtime configs hataye, Node 20.9+ |
| **16.1** | Dec 2025 | `next dev` ke liye Turbopack filesystem cache stable aur default on; experimental bundle analyzer |
| **16.2** | Mar 2026 | Tez dev startup aur rendering; `next/link` pe `transitionTypes`; Build Adapters stable |
| **16.3** | Aug 2026 | `next build` mein type checking ke liye TypeScript 7; App Router SSR mein Node native streams; `catchError` (`next/error`); root params (`next/root-params`); opt-in Instant Navigations (`cacheComponents` + `partialPrefetching`) |
| **16.4** | Oct 2026 | Cache Components sab apps ke liye recommended, `create-next-app` mein default on, aur **Next.js 17 mein default**; React 19.3; `navigation()` (`next/cache`) |
| **16.5** | Dec 2026 | Tez Turbopack builds; `'use cache: remote'` ke liye cross-deployment caching; `next build --analyze`; experimental Go route handlers (`route.go`) |

**Aage kya**: 16.4 ke blog ke mutabik Next.js 17 mein Cache Components default ho jaayenge. Matlab aaj naya code likhte waqt `'use cache'` + Suspense wala model hi seekhna aur use karna sahi bet hai; purane `fetch` caching options aur segment configs legacy path hain.

## Upgrade checklist: Next 14/15 → 16

1. **Runtime**: Node 20.9+ (CI, Docker base image, Vercel/hosting setting), TypeScript 5.1+.
2. **Codemod**: `npx @next/codemod@canary upgrade latest`. Ye Next aur React versions bump karta hai aur Next 16 codemods chalata hai (middleware → proxy, `experimental.ppr`/`unstable_` prefixes hatana, `next lint` → ESLint CLI).
3. **14 se aa rahe ho** toh pehle Next 15 ke changes: async request APIs (`next-async-request-api` codemod), fetch/GET route handlers ab uncached by default (jo pehle chupchaap cached tha, ab har request pe chalega: load test karo).
4. **Sync request APIs**: `params`, `searchParams`, `cookies()`, `headers()`, `draftMode()` sab `await` (types `Promise<...>`).
5. **Turbopack**: custom `webpack` config hai? Migrate to `turbopack` (`rules`, `resolveAlias`), ya abhi ke liye `next build --webpack`.
6. **`middleware.ts` → `proxy.ts`**, function ka naam `proxy`; proxy mein heavy kaam hai toh nikaalo.
7. **Revalidation**: `revalidateTag(tag)` → `revalidateTag(tag, 'max')`, actions mein read-your-writes chahiye toh `updateTag(tag)`.
8. **Parallel routes**: har `@slot` mein `default.tsx`.
9. **Removed features**: AMP, `serverRuntimeConfig`/`publicRuntimeConfig` → env vars, `next lint` → `eslint` script.
10. **Images**: `minimumCacheTTL` aur dusre `next/image` defaults review karo.
11. **Optional**: `reactCompiler: true` try karo (build time vs runtime gain measure karo).
12. **Phir** `cacheComponents: true` (alag PR mein), upar wale migration steps ke saath.
13. Production build ke route output aur Core Web Vitals ([js-11](#/topic/js-11)) pehle aur baad mein compare karo.

::: warn
Sab kuch ek PR mein mat karo. "Next 16 upgrade" aur "Cache Components adopt" do alag kaam hain: pehle mein mostly mechanical changes hain, doosre mein har route pe caching ka product decision (kya kitna purana chal sakta hai). Mix karoge toh regression kahan se aaya, pata nahi chalega.
:::

## Interview traps: "kya hoga?"

Pehle khud socho, phir answer padho.

### Trap 1: `'use cache'` ke andar `cookies()`

```tsx
// app/components/greeting.tsx
import { cookies } from 'next/headers';

export async function Greeting() {
  'use cache';
  const name = (await cookies()).get('name')?.value ?? 'guest';
  return <p>Hello, {name}</p>;
}
```

**Answer:** TypeScript khush hai, par Next error deta hai: `'use cache'` scope ke andar `cookies()` allowed nahi. Agar allowed hota toh soch ke dekho: entry sab users mein share hoti, aur pehle user ka naam sabko dikhta. Fix: `cookies()` bahar (Suspense ke andar wale component mein) padho aur `name` argument ki tarah cached function ko do (woh key ka hissa ban jaayega), ya agar ye bas ek chhota per-user label hai toh ise cache hi mat karo.

### Trap 2: `revalidateTag('products')`

```ts
// app/admin/actions.ts
'use server';
import { revalidateTag } from 'next/cache';

declare function savePrice(id: string, price: number): Promise<void>;

export async function updatePrice(id: string, price: number) {
  await savePrice(id, price);
  // @ts-expect-error -- TS2554: Expected 2 arguments, but got 1.
  revalidateTag('products');
}
```

**Answer:** Next 16 mein single-arg form deprecated hai aur 16.5.1 ke types mein compile error. Aur bada sawaal: admin ne price badla aur page refresh kiya, toh kya woh naya price dekhega? `revalidateTag('products', 'max')` ke saath **pehli** read purana data de sakti hai (stale-while-revalidate). Server Action mein jahan user ko apna change turant dikhna chahiye, `updateTag('products')` sahi hai.

### Trap 3: Proxy mein DB call

```ts
// proxy.ts
import { NextResponse, type NextRequest } from 'next/server';

declare const db: { session: { find(token: string): Promise<{ role: string } | null> } };

export async function proxy(request: NextRequest) {
  const token = request.cookies.get('session')?.value ?? '';
  const session = await db.session.find(token);     // a database round trip
  if (!session) return NextResponse.redirect(new URL('/login', request.url));
  return NextResponse.next();
}
```

**Answer:** Chalega, par galat jagah hai. Koi matcher nahi, toh ye **har** request pe chalta hai: pages, prefetches, images bhi. Har navigation mein DB round trip latency judti hai, aur DB pe load request count jitna. Better: proxy mein sirf cookie ka hona ya signed token (JWT signature) locally check karo, matcher se static files chhodo, aur asli session/role check data access ke paas karo (page, Server Action, Route Handler). Spring mein bhi har request pe filter ke andar DB hit karna anti-pattern hai; wahan bhi token verify karke `SecurityContext` bharte ho.

### Trap 4: `await params` bhool gaye

```tsx
// app/users/[id]/page.tsx
export default async function UserPage({ params }: { params: Promise<{ id: string }> }) {
  // @ts-expect-error -- TS2339: Property 'id' does not exist on type 'Promise<{ id: string; }>'.
  const id: string = params.id;
  return <h1>User {id}</h1>;
}
```

**Answer:** TypeScript pakad leta hai (`Promise` pe `id` nahi). JS ya `any` mein `id` `undefined` hota aur page "User undefined" dikhata, ya DB query `WHERE id = undefined` chalti. Next 16 mein sync access ka compatibility shim hata diya gaya hai, toh `const { id } = await params;` hi sahi hai.

### Trap 5: "Fetch toh cache hota hai na?"

```tsx
// app/stats/page.tsx
export default async function Stats() {
  const res = await fetch('https://api.example.com/stats');   // no options
  const stats = (await res.json()) as { users: number };
  return <p>{stats.users} users</p>;
}
```

**Answer:** Next 14 mein ye default cache hota tha. Next 15 se fetch **uncached by default** hai, toh har request pe API call. Cache Components ke saath to ye uncached data hai jo Suspense ke bahar access hua, toh `next build` error dega. Decide karo: shared stats thode purane chal sakte hain → fetch ko `'use cache'` + `cacheLife('minutes')` wale function mein rakho; hamesha fresh chahiye → component ko `<Suspense>` mein rakho.

### Trap 6: Cached component mein "abhi ka time"

```tsx
// app/components/stock.tsx
import { cacheLife } from 'next/cache';

declare function getStock(sku: string): Promise<number>;

export async function Stock({ sku }: { sku: string }) {
  'use cache';
  cacheLife('hours');
  const qty = await getStock(sku);
  return <p>{qty} left (checked at {new Date().toLocaleTimeString('en-IN')})</p>;
}
```

**Answer:** "checked at" woh time dikhata hai jab entry **bani** thi, abhi ka nahi; ek ghante tak same time sabko. Yahi problem side effects ke saath hai (cached function mein email bhejna kabhi-kabhi hi chalega). Time hamesha fresh chahiye toh woh hissa cached component ke bahar `connection()` ke baad wale chhote component mein rakho, ya time bhi cache ka hissa maan lo aur label badlo ("updated hourly").

### Trap 7: `updateTag` Route Handler mein

```ts
// app/api/products/[id]/route.ts
import { updateTag } from 'next/cache';

declare function savePrice(id: string, price: number): Promise<void>;

export async function PUT(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const { price } = (await request.json()) as { price: number };
  await savePrice(id, price);
  updateTag(`product:${id}`);
  return Response.json({ ok: true });
}
```

**Answer:** Type-check pass, par runtime pe `updateTag` error deta hai: ye **sirf Server Actions** ke liye hai (read-your-writes ka matlab hai "jis user ne action kiya, usi ke agle render ko fresh data"). Route Handler mein `` revalidateTag(`product:${id}`, 'max') `` use karo (ya turant expire chahiye toh `{ expire: 0 }`).

### Trap 8: Parallel route bina `default.tsx`

```text
app/
  layout.tsx          -> renders {children} and {modal}
  page.tsx
  @modal/
    login/page.tsx    -> no @modal/default.tsx
```

**Answer:** Next 16 mein build fail: har parallel route slot ko explicit `default` chahiye. Pehle soft navigation pe slot apna pichla state rakh leta tha, par `/` pe hard refresh karne pe `@modal` ke liye koi match nahi tha. `app/@modal/default.tsx` mein `return null` daalo.

### Trap 9: Custom webpack config ke saath `next build`

```ts
// next.config.ts
import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  webpack: (config) => {
    config.resolve.fallback = { ...config.resolve.fallback, fs: false };
    return config;
  },
};

export default nextConfig;
```

**Answer:** Next 16 mein `next build` Turbopack se chalta hai aur custom `webpack` config dekh ke build **fail** karta hai (taaki tumhe lage nahi ki config laga hua hai jabki woh ignore ho raha ho). Options: is case mein Turbopack ka `turbopack.resolveAlias` (browser ke liye `fs` ko empty module pe point karna) use karo, ya temporarily `next build --webpack`. Migrate hone ke baad webpack function hatao.

::: card
@q Next.js 16 ke teen sabse bade changes ek line mein?
@a Caching explicit hui: Cache Components (`cacheComponents: true`) mein sab dynamic by default aur `'use cache'` se opt-in caching, saath mein Partial Prerendering. Turbopack `dev` aur `build` dono ka default bundler bana (`--webpack` se opt-out). `middleware.ts` ka naam `proxy.ts` hua aur woh Node.js runtime pe chalta hai. Saath mein breaking: async-only request APIs, `revalidateTag` ko profile chahiye, AMP/`next lint` hataye, Node 20.9+.
:::

::: card
@q Turbopack tez kyun hai?
@a Incremental computation engine: bundling chhote cached functions (read, parse, transform, chunk) mein toota hai aur engine dependencies track karta hai, toh change pe sirf affected tasks dobara chalte hain. Dev mein sirf requested routes compile hote hain (lazy). 16.1 se dev ka filesystem cache default on hai, toh restart bhi warm. Rust bhi madad karta hai, par main wajah architecture hai.
:::

::: card
@q Next 16 mein custom webpack config wale project ka `next build` kya karega?
@a Turbopack default hai, aur custom `webpack` config mila toh build fail hota hai taaki config chupchaap ignore na ho. Options: config ko `turbopack` key (`rules` for loaders, `resolveAlias`, `resolveExtensions`) mein migrate karo, ya abhi `next build --webpack`. Loaders zyada tar chal jaate hain, webpack plugins nahi.
:::

::: card
@q Next 14, 15 aur 16 (Cache Components) mein caching default kaise badla?
@a 14: fetch aur GET route handlers default cached, routes static jab tak dynamic API na chhuo; confusion ka source. 15: fetch aur GET handlers uncached by default, caching fetch options/`unstable_cache`/segment config se opt-in. 16 + Cache Components: sab dynamic by default, caching sirf `'use cache'` se, aur static shell PPR se automatic.
:::

::: card
@q Cache Components on hone pe ek Server Component ka data kin categories mein aata hai?
@a Pure/sync (static JSX) → build time pe static shell mein. Cached (`'use cache'`) → shell mein, `cacheLife` ke hisaab se revalidate. Dynamic (uncached fetch/DB, `cookies()`, `headers()`, `searchParams`, `connection()`) → request time; inhe `<Suspense>` ke andar hona chahiye, warna `next build` error deta hai.
:::

::: card
@q `'use cache'` kahan-kahan laga sakte ho?
@a Function ki pehli line (data function), async Server Component ki pehli line (component), ya file ke top pe (saare exports cached; sab async functions hone chahiye). Page/layout pe lagao toh poora segment cached, purane `dynamic = 'force-static'` jaisa. Ye compiler transform hai, toh Spring `@Cacheable` wala self-invocation problem nahi.
:::

::: card
@q `cacheLife` ke stale, revalidate, expire ka matlab?
@a stale: client router cache itni der server se puche bina result use kar sakta hai. revalidate: itne time baad agla request purana value turant paata hai aur background mein naya banta hai (SWR). expire: itni der traffic na aaye toh entry khatam, agla request fresh value ka wait karta hai. Lagbhag `max-age`, `s-maxage`, `stale-while-revalidate` jaisa.
:::

::: card
@q Built-in `cacheLife` profiles kaunse hain?
@a `default` (revalidate 15 min, expire never), `seconds` (1 s / 1 min), `minutes` (1 min / 1 h), `hours` (1 h / 1 day), `days` (1 day / 1 week), `weeks` (1 week / 30 days), `max` (30 days / bahut lamba). Custom profiles `next.config` ke `cacheLife` mein ya inline object `{ stale, revalidate, expire }`.
:::

::: card
@q `'use cache'` entry ki cache key mein kya jaata hai?
@a Build ID, function ki identity (file + function), serialized arguments, aur closed-over variables (bahar ke scope ki values jo function use karta hai). Args aur return value serializable hone chahiye. `children` jaise non-serializable props pass-through ho sakte hain agar andar unhe inspect na karo; tab woh key ka hissa nahi bante.
:::

::: card
@q `'use cache'` ke andar `cookies()` kyun nahi padh sakte, aur fix kya hai?
@a Default entry sab users mein share hoti hai; andar cookie padhne se ek user ka data doosre ko dikh sakta tha, isliye Next error deta hai. Fix: `cookies()`/`headers()` bahar padho aur value argument mein pass karo, taaki woh key ka hissa bane. Per-user caching jahan andar hi padhna zaroori ho, uske liye `'use cache: private'` (naya, docs confirm karo).
:::

::: card
@q `'use cache'`, `'use cache: remote'` aur `'use cache: private'` mein farak?
@a `'use cache'`: server ka in-memory cache + prerender output; instances ke beech share nahi. `'use cache: remote'`: configured remote handler (Redis/KV jaisa, `cacheHandlers.remote`) mein, durable aur shared, network hop ki cost; 16.5 se deployments ke beech reuse. `'use cache: private'`: per-user, docs ke mutabik sirf browser memory mein (server pe store nahi), andar cookies padh sakte ho; naya feature, details docs se confirm karo.
:::

::: card
@q Partial Prerendering kaise kaam karta hai?
@a Build pe route prerender hota hai: static aur cached parts HTML ban jaate hain, dynamic parts (Suspense ke andar) ki jagah fallback; ye static shell hai, saath mein "postponed state". Request pe shell turant (CDN se bhi) jaata hai aur server sirf holes render karke usi response mein stream karta hai. React 19.2 ke `prerender` aur `resume` APIs yahi karte hain.
:::

::: card
@q `connection()` kya karta hai?
@a `next/server` se. "Iske aage ka code asli request ke time chalega." Prerender ke dauraan kabhi resolve nahi hota, request pe turant. Use: `new Date()`, `Math.random()`, ya non-fetch SDK call jo har request pe alag hona chahiye. `unstable_noStore()` ka replacement. Component ko Suspense mein rakho.
:::

::: card
@q `revalidateTag`, `updateTag`, `refresh` aur `revalidatePath` mein farak?
@a `revalidateTag(tag, 'max')`: stale-while-revalidate; Server Actions aur Route Handlers dono. `updateTag(tag)`: sirf Server Actions; turant expire, agla read fresh ka wait karta hai (read-your-writes), route re-render. `refresh()`: sirf Server Actions; server cache nahi chhoota, current route ka uncached data dobara laata hai. `revalidatePath(path)`: path ke cached data ko invalidate.
:::

::: card
@q `middleware.ts` ko `proxy.ts` kyun banaya?
@a Naam se role saaf ho: ye routes ke aage network boundary hai (redirect, rewrite, headers), poora app-logic layer nahi. `proxy.ts` Node.js runtime pe chalta hai, `export function proxy(request: NextRequest)` (ya default export) aur `config.matcher`. `middleware.ts` deprecated hai, Edge runtime ke liye abhi bhi. Codemod: `middleware-to-proxy`.
:::

::: card
@q Proxy mein kya karna chahiye aur kya nahi?
@a Karo: optimistic auth redirect (cookie/token present?), rewrites (A/B, multi-tenant), i18n redirect, headers aur cookies. Mat karo: DB/heavy network calls (har matched request pe chalta hai, prefetch samet), rendering, aur isse final auth mat samjho: Server Components, Server Actions, Route Handlers mein dobara verify karo, kyunki matcher se bache routes aur direct POSTs proxy ko bypass kar sakte hain.
:::

::: card
@q Spring Security filter chain aur Next `proxy.ts` mein kya farak hai?
@a Dono request ko handler se pehle dekhte hain aur matcher se scope karte hain. Spring Security ek poora authn/authz framework hai: filters chain, `SecurityContext` controller tak, method security. Proxy ek function hai jo sirf redirect/rewrite/headers karta hai; auth optimistic hai aur final check data access ke paas (page/action/route handler) hota hai.
:::

::: card
@q Next 16 mein `params` aur `cookies()` ke saath kya badla?
@a `params`, `searchParams`, `cookies()`, `headers()`, `draftMode()` ab sirf async: `await` karo (Client Component mein `use(params)`). Next 15 mein sync access warning ke saath chalta tha, 16 mein hata diya. Wajah: prerendering ko pata chalna chahiye ki component kab request data pe wait karta hai. Types: `params: Promise<{ id: string }>`.
:::

::: card
@q Next 16 mein kya hataya gaya aur minimum versions kya hain?
@a AMP, `next lint` (aur build ke dauraan linting), `serverRuntimeConfig`/`publicRuntimeConfig`, sync request APIs, `experimental.ppr`/`dynamicIO` (ab `cacheComponents`). Parallel route slots ko explicit `default.tsx` chahiye. `next/image` ka `minimumCacheTTL` 4 ghante. Node.js 20.9+, TypeScript 5.1+.
:::

::: card
@q 16.1 se 16.5 tak ke highlights aur Next 17 ke baare mein kya pata hai?
@a 16.1: dev ke liye Turbopack filesystem cache default. 16.2: `next/link` `transitionTypes`, adapters stable, tez dev. 16.3: TypeScript 7 type checking, `catchError`, root params, Instant Navigations (opt-in). 16.4: Cache Components recommended aur `create-next-app` default, React 19.3, `navigation()`. 16.5: tez Turbopack builds, `'use cache: remote'` cross-deployment, `next build --analyze`. Next 17 mein Cache Components default honge (16.4 blog).
:::

::: quiz
@q Cache Components on hain. Ek Server Component Suspense ke bahar bina `'use cache'` ke DB query karta hai. `next build` pe kya hoga?
@options
- Query build time pe chal ke result hamesha ke liye static ho jaayega
- Query har request pe chalegi, koi warning nahi
- Build error: uncached data Suspense boundary ke bahar access hua
- Next automatically result 15 minute ke liye cache kar lega
@answer 3
@explain Cache Components mein uncached data ya runtime API ko ya toh `'use cache'` se cache karna hai ya `<Suspense>` mein rakh ke request time pe stream karna hai. Dono nahi kiya toh build error.
:::

::: quiz
@q `cacheLife('minutes')` (revalidate 1 min, expire 1 hour). Entry 90 seconds purani hai, request aati hai. Kya hoga?
@options
- Request purana value turant paati hai, background mein naya value banta hai
- Request naye value ka wait karti hai
- Entry delete ho jaati hai aur error aata hai
- Purana value milta hai aur kabhi refresh nahi hota
@answer 1
@explain Age revalidate (60 s) se zyada par expire (3600 s) se kam: stale-while-revalidate. Caller ko purana data turant, agla caller naya. Expire ke baad hi caller ko wait karna padta.
:::

::: quiz
@q Ek Server Action mein user apna profile naam badalta hai aur turant updated naam dekhna chahiye. Kaunsa call sahi hai?
@options
- `revalidateTag('profile', 'max')`
- `refresh()`
- `revalidateTag('profile')`
- `updateTag('profile')`
@answer 4
@explain `updateTag` entry turant expire karta hai aur agla read fresh data ka wait karta hai: read-your-writes. `'max'` wala `revalidateTag` pehli read pe purana naam de sakta hai. `refresh()` server cache ko nahi chhoota. Single-arg `revalidateTag` deprecated hai.
:::

::: quiz
@q CMS ek webhook bhejta hai ki blog post badla. Route Handler mein kya call karoge?
@options
- `updateTag('post:slug')`
- `revalidateTag('post:slug', 'max')`
- `refresh()`
- Kuch nahi, cache khud expire hoga
@answer 2
@explain `updateTag` aur `refresh` sirf Server Actions mein allowed hain. Route Handler se `revalidateTag(tag, profile)` chalta hai, aur readers ko stale-while-revalidate milta hai.
:::

::: quiz
@q `'use cache'` function ke andar `(await cookies()).get('uid')` likha. Kya hoga?
@options
- Kaam karega, har user ki alag entry automatically banegi
- Next error dega; cookie bahar padh ke argument mein pass karni chahiye
- Cookie hamesha `undefined` milegi
- Sirf development mein error, production mein chalega
@answer 2
@explain Default `'use cache'` entry sab users mein share hoti hai, isliye andar request APIs allowed nahi. Bahar padho aur argument do, taaki value cache key ka hissa bane.
:::

::: quiz
@q `proxy.ts` ke baare mein kaunsa statement sahi hai?
@options
- Ye Edge runtime pe chalta hai aur `middleware.ts` se zyada fast hai
- Isme ki gayi auth check ke baad Server Actions mein check ki zaroorat nahi
- Ye Node.js runtime pe chalta hai; matcher se bache routes aur direct POSTs ke liye auth data access ke paas dobara check karna chahiye
- Ye sirf API routes pe chalta hai
@answer 3
@explain `proxy.ts` Node.js runtime pe chalta hai (Edge ke liye deprecated `middleware.ts`). Ye optimistic gatekeeper hai; final authorization page/action/route handler mein.
:::

::: quiz
@q Next 16 mein Page component mein `params` ka sahi type kya hai?
@options
- `Promise<{ id: string }>`
- `{ id: string }`
- `() => { id: string }`
- `URLSearchParams`
@answer 1
@explain Next 15 se `params` aur `searchParams` Promises hain, aur Next 16 mein sync access hata diya gaya. Server Component mein `await params`, Client Component mein `use(params)`.
:::

::: quiz
@q Cached function `getPrice(currency)` ko bahar ke scope ka `region` variable bhi use karta hai (closure). `region` badle toh?
@options
- Same entry milegi kyunki sirf arguments key mein hain
- Closed-over values bhi key ka hissa hain, toh alag entry
- Build fail hoga, closures allowed nahi
- Cache disable ho jaata hai
@answer 2
@explain `'use cache'` closed-over values ko bhi arguments ki tarah serialize karke key mein daalta hai. Isliye wahi function alag `region` ke liye alag entry banata hai.
:::

::: quiz
@q Next 16 upgrade ke baad custom `webpack` function wale project mein `next build` fail ho raha hai. Sabse seedha temporary fix?
@options
- `next build --webpack`
- `reactCompiler: true` lagao
- `cacheComponents: false` lagao
- `middleware.ts` ko `proxy.ts` banao
@answer 1
@explain Turbopack default hai aur custom webpack config dekh ke build fail karta hai. `--webpack` purane pipeline pe chalata hai; long term mein config ko `turbopack` key mein migrate karo.
:::

::: quiz
@q React 19.2 ke `prerender` + `resume` APIs ka Next.js 16 mein kya role hai?
@options
- Client-side routing ke liye
- Server Actions ko serialize karne ke liye
- Turbopack ke incremental cache ke liye
- Partial Prerendering: build pe static shell + postponed state, request pe sirf dynamic holes render karke stream karna
@answer 4
@explain `prerender` static output aur postponed state deta hai; `resume` baad mein bache hue Suspense holes render karta hai. Cache Components ka PPR isi pe based hai.
:::
