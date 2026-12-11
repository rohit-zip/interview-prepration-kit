# Next.js App Router basics

Ab tak React track mein humne React ko as a **library** dekha: components, hooks, Suspense, state. Is chapter se Next.js shuru hota hai, jo React ke upar ek **framework** hai. Tum kaam pe Next.js likhte ho, toh `page.tsx` banana aata hai; interview mein sawaal ye hote hain: "layout aur template mein kya farak hai?", "`error.tsx` layout ka error kyun nahi pakadta?", "Next 16 mein `params` Promise kyun hai?", "`redirect()` ko try/catch mein rakha toh kya hoga?", "parallel aur intercepting routes se modal kaise banta hai?", "Route Handler kab aur Server Action kab?". Aage: framework kyun chahiye, App Router vs Pages Router, file-system routing aur special files, unki component hierarchy (ek runnable model ke saath), layout vs template, dynamic segments, route groups aur private folders, parallel aur intercepting routes, Promise wale `params`/`searchParams`, `generateStaticParams` aur metadata, navigation (`<Link>`, `useRouter`, `usePathname`, `useSearchParams`), `redirect`/`notFound` andar se kaise kaam karte hain, Route Handlers, `proxy.ts` ka overview, project structure, `next.config.ts`, Spring MVC se mapping, aur traps. Server vs Client Components ki depth [react-10](#/topic/react-10) mein, rendering strategies (SSR/SSG/ISR) [react-11](#/topic/react-11) mein, Server Actions [react-12](#/topic/react-12) mein aur Next 16 ke Cache Components/`proxy.ts` ki depth [react-13](#/topic/react-13) mein hai. Saara Next.js code Next.js **16.5** ke types ke against type-check kiya gaya hai; jo cheezein sirf Next server ke andar chal sakti hain (routing, navigation), unke liye humne chhote runnable **models** banaye hain, aur unhe model hi kaha gaya hai.

## Framework kyun chahiye

React khud sirf UI banata hai: state se DOM. Ek real product ke liye aur bahut kuch chahiye, aur pure React (Vite + React Router) mein ye sab tum khud jodte ho:

| Zaroorat | Pure React SPA mein | Next.js mein |
|---|---|---|
| Routing | React Router install karo, routes ka config likho | Folders hi routes hain (`app/products/[id]/page.tsx`) |
| Bundling, code splitting | Vite/webpack config; route-wise splitting khud | Turbopack (Next 16 mein default), har route apne aap split |
| Pehla HTML (SEO, fast first paint) | Khaali `<div id="root">`, JS aane ke baad content | Server pe HTML banta hai (SSR/SSG/streaming), [react-11](#/topic/react-11) |
| Data fetching | `useEffect` + fetch, ya TanStack Query; client se API pe waterfalls | Server Components seedha DB/API padhte hain ([react-10](#/topic/react-10)) |
| Backend endpoints | Alag server (Spring Boot, Express) | Route Handlers (`route.ts`) aur Server Actions |
| Caching | Khud | Framework-level caching (`'use cache'`, [react-13](#/topic/react-13)) |
| Images, fonts, metadata | Khud | `next/image`, `next/font`, `metadata` export |
| Deployment | Static hosting + alag API | Node server, static export, ya platform adapters |

React team bhi ab naye apps ke liye framework recommend karti hai, aur Create React App 2025 mein deprecate ho chuka hai. Interview mein ye line kaam aati hai: "React ek rendering library hai; routing, data loading, server rendering aur bundling jaise decisions framework leta hai, isliye in sab ka ek coherent design milta hai."

::: note
Framework ka matlab ye nahi ki SPA galat hai. Login ke peeche ka ek internal dashboard, jahan SEO nahi chahiye aur sab kuch interactive hai, Vite + React Router + TanStack Query se bhi bilkul theek chalta hai. Next tab chamakta hai jab pehla load, SEO, server-side data aur ek hi codebase mein UI + endpoints chahiye.
:::

## App Router vs Pages Router

Next.js mein do routers hain. **Pages Router** (`pages/` folder) purana hai; **App Router** (`app/` folder) Next 13 mein aaya aur React Server Components pe bana hai. Dono ek hi app mein saath reh sakte hain (migration ke liye), par ek hi URL dono mein define nahi kar sakte.

| | Pages Router (`pages/`) | App Router (`app/`) |
|---|---|---|
| Route kaun banata hai | Har file ek route (`pages/about.tsx`) | Folder = segment, sirf `page.tsx`/`route.ts` public |
| Components | Sab client components (SSR ke baad hydrate) | Default **Server Components**, `'use client'` se client |
| Data fetching | `getServerSideProps`, `getStaticProps`, `getStaticPaths` | Async Server Components, `generateStaticParams`, `'use cache'` |
| Layouts | `_app.tsx` + manual nesting | Nested `layout.tsx`, navigation pe state preserve |
| Loading/error UI | Khud banao | `loading.tsx` (Suspense), `error.tsx` (error boundary) |
| Streaming | Nahi | Built-in (Suspense ke saath) |
| HTML shell | `_document.tsx` | Root `layout.tsx` (`<html>`, `<body>`) |
| API | `pages/api/*.ts` (`req`, `res`) | `route.ts` (Web `Request`/`Response`) |
| Navigation hooks | `next/router` (`useRouter`) | `next/navigation` (`useRouter`, `usePathname`, `useSearchParams`) |
| Mutations | API route + client fetch | Server Actions ([react-12](#/topic/react-12)) |
| Status | Supported, maintenance mode jaisa | Naye features yahin; naye apps ke liye recommended |

::: warn
Sabse common galti: App Router mein `import { useRouter } from 'next/router'`. Woh Pages Router ka hook hai; App Router mein `next/navigation` se import karo. Purane tutorials copy karte waqt ye galti hoti hai.
:::

## File-system routing: folders hi segments hain

App Router mein `app/` ke andar har **folder ek URL segment** hai. Par folder ka public route tabhi banta hai jab uske andar `page.tsx` (UI) ya `route.ts` (API) ho. Isse tum components, tests, styles **colocate** kar sakte ho: `app/products/product-card.tsx` khud se koi URL nahi banata.

```text
app/
  layout.tsx                 -> root layout (required): <html>, <body>
  page.tsx                   -> /
  products/
    page.tsx                 -> /products
    product-card.tsx         -> not a route (no special name), just a colocated component
    [id]/
      page.tsx               -> /products/42
      loading.tsx            -> Suspense fallback for this segment
      error.tsx              -> error boundary for this segment
  api/
    orders/
      route.ts               -> /api/orders (GET, POST ...)
```

### Special files

| File | Kya hai | Client/Server | Note |
|---|---|---|---|
| `layout.tsx` | Shared UI jo `children` wrap karta hai | Server (default) | Navigation pe **remount nahi** hota, state bachi rehti hai |
| `template.tsx` | Layout jaisa, par har navigation pe naya instance | Server (default) | Unique key, effects dobara chalte hain |
| `page.tsx` | Route ka unique UI; isi se route public banta hai | Server (default) | `params`, `searchParams` props (dono Promise) |
| `loading.tsx` | Segment ka loading UI | Server (default) | Andar se `<Suspense fallback={<Loading />}>` |
| `error.tsx` | Segment ka error UI | **Client hona zaroori** (`'use client'`) | Andar se React error boundary; `error`, `reset` props |
| `not-found.tsx` | `notFound()` throw ho ya URL match na ho | Server (default) | Root wala unmatched URLs ke liye |
| `global-error.tsx` | Root layout ka error bhi pakde | Client | Root layout ko replace karta hai, toh apna `<html>`/`<body>` chahiye |
| `route.ts` | HTTP endpoint (`GET`, `POST`...) | Server | Same folder mein `page.tsx` ke saath nahi reh sakta |
| `default.tsx` | Parallel route slot ka fallback | Server (default) | Next 16 mein har slot ke liye explicitly chahiye |

### Ye files ek doosre ko kaise wrap karti hain

Ek segment ki special files milkar ek fixed component hierarchy banati hain. Next.js docs is shape ko aise dikhate hain:

```jsx
<Layout>
  <Template>
    <ErrorBoundary fallback={<Error />}>
      <Suspense fallback={<Loading />}>
        <ErrorBoundary fallback={<NotFound />}>
          <Page />
        </ErrorBoundary>
      </Suspense>
    </ErrorBoundary>
  </Template>
</Layout>
```

Nested segment ho (`app/dashboard/settings/`), toh child segment ki poori hierarchy parent ke `<Page />` ki jagah (parent layout ke `children` mein) baith jaati hai:

```mermaid
flowchart TD
  RL["app/layout.tsx"] --> RE["app/error.tsx boundary"]
  RE --> DL["dashboard/layout.tsx"]
  DL --> DE["dashboard/error.tsx boundary"]
  DE --> DS["dashboard/loading.tsx Suspense"]
  DS --> P["dashboard/page.tsx"]
```

Is order se teen important consequences nikalte hain:

1. `error.tsx` boundary **layout ke andar** hai. Isliye page crash ho toh layout (nav, sidebar) dikhta rehta hai, sirf page ki jagah error UI aata hai.
2. Usi wajah se **same segment ke layout ka error** us segment ka `error.tsx` nahi pakad sakta (boundary layout ke andar hai, upar nahi). Woh error **parent segment** ke `error.tsx` tak jaata hai. Root layout ka error sirf `global-error.tsx` pakadta hai.
3. `loading.tsx` ka Suspense error boundary ke andar hai, toh loading ke dauraan error aaye toh bhi wahi `error.tsx` handle karta hai.

Ise apni aankhon se dekhte hain. Neeche ek chhota **model** hai (Next.js ka source nahi): har segment ko `Layout > ErrorBoundary > Suspense > children` mein wrap kiya, bilkul upar wali shape mein.

```tsx run dom
// A MODEL of how Next.js nests a segment's special files (not Next.js source)
import { Component, Suspense, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';

type ErrorUI = (p: { error: Error }) => ReactNode;
class ErrorBoundary extends Component<{ fallback: ErrorUI; children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  render() { return this.state.error ? this.props.fallback({ error: this.state.error }) : this.props.children; }
}

// layout > error boundary (error.tsx) > Suspense (loading.tsx) > children
function Segment(p: { layout: (q: { children: ReactNode }) => ReactNode; errorUI: ErrorUI; children: ReactNode }) {
  const Layout = p.layout;
  return (
    <Layout>
      <ErrorBoundary fallback={p.errorUI}>
        <Suspense fallback={<p>loading...</p>}>{p.children}</Suspense>
      </ErrorBoundary>
    </Layout>
  );
}

let crash: 'nothing' | 'page' | 'dashboard-layout' = 'nothing';
const RootLayout = ({ children }: { children: ReactNode }) => <div>[root nav]{children}</div>;
const RootError: ErrorUI = ({ error }) => <b>app/error.tsx: {error.message}</b>;
function DashboardLayout({ children }: { children: ReactNode }) {
  if (crash === 'dashboard-layout') throw new Error('sidebar query failed');
  return <section>[dashboard sidebar]{children}</section>;
}
const DashboardError: ErrorUI = ({ error }) => <i>dashboard/error.tsx: {error.message}</i>;
function DashboardPage() {
  if (crash === 'page') throw new Error('orders query failed');
  return <p>orders table</p>;
}

function App() {
  return (
    <Segment layout={RootLayout} errorUI={RootError}>
      <Segment layout={DashboardLayout} errorUI={DashboardError}>
        <DashboardPage />
      </Segment>
    </Segment>
  );
}

for (const c of ['nothing', 'page', 'dashboard-layout'] as const) {
  crash = c;
  const el = document.createElement('div');
  const root = createRoot(el);
  flushSync(() => root.render(<App />));
  console.log(`${('crash: ' + c).padEnd(24)} -> ${el.textContent}`);
  root.unmount();
}
```

```output
crash: nothing           -> [root nav][dashboard sidebar]orders table
crash: page              -> [root nav][dashboard sidebar]dashboard/error.tsx: orders query failed
crash: dashboard-layout  -> [root nav]app/error.tsx: sidebar query failed
```

Teesri line dhyaan se padho: dashboard layout fata toh `dashboard/error.tsx` kuch nahi kar paaya, error ek level upar `app/error.tsx` tak gaya aur poora dashboard (sidebar bhi) chala gaya. Interview mein iska fix poochte hain: layout ka risky data fetch (jaise sidebar counts) layout se nikal ke ek chhote child component mein daalo jiske upar apna boundary ho, ya error ko parent segment ke `error.tsx` pe chhod do.

### `error.tsx` aur `global-error.tsx`

```tsx
// app/dashboard/error.tsx
'use client'; // error boundaries are class components under the hood, so this file must be a Client Component

import { useEffect } from 'react';

export default function DashboardError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    // Send to your error tracker; in production the message of a server error is hidden
    console.error('dashboard failed', error.digest ?? error.message);
  }, [error]);

  return (
    <div role="alert">
      <h2>Dashboard load nahi hua</h2>
      <button onClick={() => reset()}>Try again</button>
    </div>
  );
}
```

Kuch details jo interview mein kaam aati hain:

- **Production mein** Server Component ka error message client tak nahi bheja jaata (secrets leak na hon). Client ko generic message aur ek `digest` (hash) milta hai, jise server logs se match karte ho.
- `reset()` boundary ko dobara render karne ko kehta hai. Agar error server pe data fetch se aaya tha, toh sirf `reset()` se server data dobara nahi aata; tab `router.refresh()` ke saath `startTransition` mein `reset()` karte hain. Installed Next 16.5 mein error component ko `retry` prop bhi milta hai jo yahi dono kaam ek transition mein karta hai.
- Error boundaries sirf **render** ke errors pakadti hain, event handlers ke nahi ([react-05](#/topic/react-05)). Click handler mein error aaye toh khud `try/catch` karo.

```tsx
// app/global-error.tsx
'use client';

export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  // It replaces the root layout, so it must render its own <html> and <body>
  return (
    <html lang="en">
      <body>
        <h2>Kuch bahut galat ho gaya</h2>
        <p>Ref: {error.digest}</p>
        <button onClick={() => reset()}>Reload section</button>
      </body>
    </html>
  );
}
```

### `loading.tsx`: route-level Suspense

```tsx
// app/products/[id]/loading.tsx
export default function Loading() {
  return <div aria-busy="true">Product load ho raha hai...</div>;
}
```

`loading.tsx` likhte hi Next us segment ke `page` (aur neeche ke segments) ko `<Suspense fallback={<Loading />}>` mein wrap kar deta hai. Fayde: navigation pe ye fallback **turant** dikhta hai (layout + loading UI prefetch ho chuka hota hai), aur server HTML **stream** karta hai: pehle shell + fallback, phir data aane pe content ([react-05](#/topic/react-05), [react-11](#/topic/react-11)). Pure page ki jagah sirf ek widget ke liye skeleton chahiye toh page ke andar khud `<Suspense>` lagao; `loading.tsx` poore segment ke liye hai.

## Layouts: persist karte hain, templates remount

**Layout** navigation ke dauraan **wahi instance** rehta hai. `/dashboard/orders` se `/dashboard/settings` pe gaye toh dashboard layout dobara mount nahi hota: uska state (search box ka text, sidebar ka collapsed flag), uske effects, aur uska DOM sab bacha rehta hai. Sirf `children` (page wala hissa) badalta hai. Isse navigation tez hoti hai (layout ka data dobara nahi chahiye) aur UX smooth.

**Template** bhi `children` wrap karta hai, par Next har route ke liye use **unique key** deta hai. React ke reconciliation rule se ([react-01](#/topic/react-01)) key badli toh component remount: state reset, DOM naya, effects dobara. Neeche ek **model** hai: layout element wahi rehta hai, template ko `key={pathname}` milta hai, bilkul Next ki tarah.

```tsx run dom
// A MODEL: the layout element stays in place across navigations, while the template
// gets a new key per route, so React remounts it (not Next.js source).
import { useState, useEffect, type ReactNode } from 'react';
import { render, screen, fireEvent, act } from '@testing-library/react';

function Layout({ children }: { children: ReactNode }) {
  const [searchText, setSearchText] = useState('');
  useEffect(() => { console.log('  layout mounted'); }, []);
  return (
    <div>
      <input aria-label="layout search" value={searchText} onChange={e => setSearchText(e.target.value)} />
      {children}
    </div>
  );
}
function Template({ children }: { children: ReactNode }) {
  const [feedback, setFeedback] = useState('');
  useEffect(() => { console.log('  template mounted (log a page view here)'); }, []);
  return (
    <div>
      <input aria-label="template feedback" value={feedback} onChange={e => setFeedback(e.target.value)} />
      {children}
    </div>
  );
}
function Shell({ pathname, page }: { pathname: string; page: ReactNode }) {
  return <Layout><Template key={pathname}>{page}</Template></Layout>;
}

console.log('open /blog/a');
const { rerender } = render(<Shell pathname="/blog/a" page={<p>post A</p>} />);
fireEvent.change(screen.getByLabelText('layout search'), { target: { value: 'react' } });
fireEvent.change(screen.getByLabelText('template feedback'), { target: { value: 'nice post' } });

console.log('navigate to /blog/b');
await act(async () => { rerender(<Shell pathname="/blog/b" page={<p>post B</p>} />); });
console.log('layout search   =', JSON.stringify((screen.getByLabelText('layout search') as HTMLInputElement).value));
console.log('template input  =', JSON.stringify((screen.getByLabelText('template feedback') as HTMLInputElement).value));
```

```output
open /blog/a
  template mounted (log a page view here)
  layout mounted
navigate to /blog/b
  template mounted (log a page view here)
layout search   = "react"
template input  = ""
```

Do baatein output se: (1) navigation ke baad layout ka effect dobara nahi chala aur search text `"react"` bacha raha; template ka effect dobara chala aur uska input khaali ho gaya. (2) Pehle render pe child (template) ka effect parent (layout) se **pehle** chala: React effects bottom-up chalata hai.

| Kab kya | Layout | Template |
|---|---|---|
| Navigation pe | Same instance, state preserve | Naya instance, state reset |
| Effects | Ek baar (mount pe) | Har navigation pe |
| Use cases | Nav, sidebar, shell, providers, persistent player | Har page view pe analytics/effect, enter animation, har page pe fresh form/feedback widget |
| Default choice | Haan, almost hamesha | Sirf jab remount hi chahiye |

::: interview
"Layout ka state navigation pe kyun nahi jaata, aur agar mujhe reset chahiye toh?" Jawab: layout element tree mein usi position pe same type ke saath rehta hai, toh React use reuse karta hai. Reset chahiye toh `template.tsx` use karo, ya sirf us widget pe `key={pathname}` lagao (client component mein `usePathname()` se). Poore layout ko template mat banao: har navigation pe sab remount hoga, jo mehenga hai.
:::

### Root layout aur nested layouts

Root layout **required** hai aur sirf wahi `<html>` aur `<body>` render karta hai. Next khud `<head>` manage karta hai (metadata se), toh `<head>` haath se mat likho.

```tsx
// app/layout.tsx
import type { Metadata } from 'next';
import type { ReactNode } from 'react';

export const metadata: Metadata = {
  title: { default: 'Kirana Mart', template: '%s | Kirana Mart' },
  description: 'Groceries delivered in 20 minutes',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <header>Kirana Mart</header>
        <main>{children}</main>
      </body>
    </html>
  );
}
```

```tsx
// app/dashboard/layout.tsx
import Link from 'next/link';
import type { ReactNode } from 'react';

export default async function DashboardLayout({ children }: { children: ReactNode }) {
  // A layout is a Server Component by default, so it can await data directly
  const unread = await countUnreadAlerts();
  return (
    <div style={{ display: 'flex' }}>
      <nav>
        <Link href="/dashboard/orders">Orders</Link>
        <Link href="/dashboard/settings">Settings</Link>
        <span>{unread} alerts</span>
      </nav>
      <section>{children}</section>
    </div>
  );
}

async function countUnreadAlerts(): Promise<number> {
  return 3; // stands in for a DB query
}
```

Layout rules:

- Layout ko `searchParams` **nahi** milte, kyunki navigation pe layout re-render nahi hota (query badle toh stale value dikhegi). Query chahiye toh page mein padho, ya client component mein `useSearchParams`.
- Layout ko `params` milte hain (apne segment aur upar ke dynamic segments ke), as a Promise.
- Layout se page ko props pass nahi kar sakte. Dono ko same data chahiye toh dono mein fetch karo; `fetch` aur `React.cache` duplicate call ko ek request ke andar dedupe kar dete hain ([react-10](#/topic/react-10)).

## Dynamic segments

| Folder | URL | `await params` |
|---|---|---|
| `app/products/[id]/page.tsx` | `/products/42` | `{ id: '42' }` |
| `app/docs/[...slug]/page.tsx` | `/docs/react/hooks` | `{ slug: ['react', 'hooks'] }` |
| `app/docs/[...slug]/page.tsx` | `/docs` | match nahi (catch-all ko kam se kam ek segment chahiye) |
| `app/shop/[[...filters]]/page.tsx` | `/shop` | `{ filters: undefined }` |
| `app/shop/[[...filters]]/page.tsx` | `/shop/men/shoes` | `{ filters: ['men', 'shoes'] }` |
| `app/[locale]/blog/[postId]/page.tsx` | `/en/blog/7` | `{ locale: 'en', postId: '7' }` |

Params hamesha **strings** (ya string arrays) hote hain: `/products/42` mein `id` `'42'` hai, number nahi. Validate aur convert khud karo.

Matching ka order: **static segment pehle**, phir dynamic `[id]`, phir catch-all `[...slug]`, phir optional catch-all. Isliye `app/products/new/page.tsx` aur `app/products/[id]/page.tsx` saath reh sakte hain: `/products/new` static wale pe jaayega. Neeche ek chhota **model** matcher hai (Next.js ka algorithm nahi, uska simplified version) jo dikhata hai ki URL kis file pe jaata hai, `params` kya bante hain, aur kaunse layouts wrap karte hain. Isme route groups aur private folders bhi hain, jo agle section mein samjhenge.

```ts run
// A MODEL of App Router matching (simplified, not Next.js source): app/ files -> URL -> params + layouts
const files = [
  'app/layout.tsx', 'app/page.tsx', 'app/not-found.tsx',
  'app/(marketing)/layout.tsx', 'app/(marketing)/about/page.tsx',
  'app/(shop)/layout.tsx', 'app/(shop)/products/page.tsx',
  'app/(shop)/products/new/page.tsx',
  'app/(shop)/products/[id]/page.tsx', 'app/(shop)/products/[id]/loading.tsx',
  'app/(shop)/products/[id]/error.tsx',
  'app/docs/[...slug]/page.tsx',
  'app/shop/[[...filters]]/page.tsx',
  'app/_lib/db.ts',
  'app/api/orders/route.ts',
];

type Params = Record<string, string | string[]>;
type Route = { file: string; dirs: string[]; segs: string[] };

// 1. Which folders make a route? Private folders (_x) are skipped, route groups ((x)) add no URL segment.
const routes: Route[] = files
  .filter(f => /\/(page\.tsx|route\.ts)$/.test(f) && !f.split('/').some(p => p.startsWith('_')))
  .map(f => {
    const dirs = f.split('/').slice(1, -1);                       // folders below app/
    return { file: f, dirs, segs: dirs.filter(d => !/^\(.*\)$/.test(d)) };
  });

// 2. Match one route against the URL parts.
function match(r: Route, parts: string[]): Params | null {
  const params: Params = {};
  for (let i = 0; i < r.segs.length; i++) {
    const s = r.segs[i];
    let m: RegExpMatchArray | null;
    if ((m = s.match(/^\[\[\.\.\.(\w+)\]\]$/))) {                 // optional catch-all: 0+ parts
      if (parts.length > i) params[m[1]] = parts.slice(i);         // 0 parts: the key stays undefined
      return params;
    }
    if ((m = s.match(/^\[\.\.\.(\w+)\]$/))) {                     // catch-all: 1+ parts
      if (parts.length <= i) return null;
      params[m[1]] = parts.slice(i);
      return params;
    }
    if (i >= parts.length) return null;
    if ((m = s.match(/^\[(\w+)\]$/))) params[m[1]] = parts[i];    // dynamic
    else if (s !== parts[i]) return null;                          // static
  }
  return r.segs.length === parts.length ? params : null;
}

// 3. Static beats dynamic beats catch-all beats optional catch-all.
const rank = (s: string) => (s.startsWith('[[') ? 3 : s.startsWith('[...') ? 2 : s.startsWith('[') ? 1 : 0);
const score = (r: Route) => r.segs.map(rank);

function resolve(url: string) {
  const parts = url.split('/').filter(Boolean);
  const hits = routes
    .map(r => ({ r, params: match(r, parts) }))
    .filter((h): h is { r: Route; params: Params } => h.params !== null)
    .sort((a, b) => {
      const x = score(a.r), y = score(b.r);
      for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) - (y[i] ?? 0);
      return 0;
    });
  if (!hits.length) return console.log(`${url.padEnd(22)} -> app/not-found.tsx (404)`);
  const { r, params } = hits[0];
  console.log(`${url.padEnd(22)} -> ${r.file}  params=${JSON.stringify(params)}`);
  if (r.file.endsWith('route.ts')) return;
  // Every folder on the path (route groups included) can add a layout, loading or error file
  const dirsOnPath = ['app', ...r.dirs.map((_, i) => 'app/' + r.dirs.slice(0, i + 1).join('/'))];
  const has = (kind: string) => dirsOnPath.filter(d => files.includes(`${d}/${kind}.tsx`)).map(d => `${d}/${kind}`);
  const boundaries = [...has('loading'), ...has('error')];
  console.log(`${''.padEnd(25)}layouts: ${has('layout').join(' > ')}${boundaries.length ? ' | also: ' + boundaries.join(', ') : ''}`);
}

['/', '/about', '/products', '/products/new', '/products/42', '/docs/react/hooks/use',
 '/docs', '/shop', '/shop/men/shoes', '/api/orders', '/_lib/db'].forEach(resolve);
```

```output
/                      -> app/page.tsx  params={}
                         layouts: app/layout
/about                 -> app/(marketing)/about/page.tsx  params={}
                         layouts: app/layout > app/(marketing)/layout
/products              -> app/(shop)/products/page.tsx  params={}
                         layouts: app/layout > app/(shop)/layout
/products/new          -> app/(shop)/products/new/page.tsx  params={}
                         layouts: app/layout > app/(shop)/layout
/products/42           -> app/(shop)/products/[id]/page.tsx  params={"id":"42"}
                         layouts: app/layout > app/(shop)/layout | also: app/(shop)/products/[id]/loading, app/(shop)/products/[id]/error
/docs/react/hooks/use  -> app/docs/[...slug]/page.tsx  params={"slug":["react","hooks","use"]}
                         layouts: app/layout
/docs                  -> app/not-found.tsx (404)
/shop                  -> app/shop/[[...filters]]/page.tsx  params={}
                         layouts: app/layout
/shop/men/shoes        -> app/shop/[[...filters]]/page.tsx  params={"filters":["men","shoes"]}
                         layouts: app/layout
/api/orders            -> app/api/orders/route.ts  params={}
/_lib/db               -> app/not-found.tsx (404)
```

Output se padho: `(shop)` URL mein nahi aaya par uska layout `/products` ko wrap kar raha hai; `/products/new` static wali file pe gaya, `[id]` pe nahi; `/docs` pe catch-all match nahi hua (404) jabki `/shop` pe optional catch-all ne `filters` ko undefined chhod diya (`JSON.stringify` undefined key ko chhaapta nahi); `_lib/db.ts` kabhi route nahi bana.

## Route groups aur private folders

**Route group** `(name)`: folder ka naam parentheses mein ho toh woh URL mein nahi aata. Do kaam:

1. **Organise karna** bina URL badle: `(marketing)/about`, `(shop)/products`.
2. **Alag layouts** dena: `(marketing)/layout.tsx` (landing style header) aur `(shop)/layout.tsx` (cart wala header). Ek hi app mein multiple root layouts bhi ban sakte hain (har group ka apna `<html>`/`<body>` wala layout, top-level `app/layout.tsx` hata ke); in groups ke beech navigation **full page load** karti hai.

Dhyaan: do groups ek hi URL resolve nahi kar sakte. `(marketing)/about/page.tsx` aur `(shop)/about/page.tsx` dono `/about` banate hain, toh build error.

**Private folder** `_name`: underscore se shuru hone wala folder aur uske saare children routing se bahar. `app/_lib/`, `app/_components/` mein helpers rakho, koi accidentally route nahi banega. (Colocation waise bhi safe hai kyunki sirf `page`/`route` public hote hain; `_` folder intent clear karta hai aur future special file names se takraav bachata hai.)

## Parallel routes: `@slot`

Ek hi layout mein **do ya zyada pages ek saath** render karne ho (dashboard mein analytics aur team panel, jo independently load/error hon), toh **slots** banao: `@` wale folders. Slot URL segment nahi hai; woh layout ko ek extra prop ki tarah milta hai.

```text
app/dashboard/
  layout.tsx           -> receives children, analytics, team
  page.tsx             -> the implicit "children" slot
  default.tsx          -> fallback for children
  @analytics/
    page.tsx
    loading.tsx        -> each slot can stream and fail on its own
    default.tsx
  @team/
    page.tsx
    settings/page.tsx  -> /dashboard/settings changes only this slot
    default.tsx
```

```tsx
// app/dashboard/layout.tsx
import type { ReactNode } from 'react';

export default function DashboardLayout({
  children,
  analytics,
  team,
}: {
  children: ReactNode;
  analytics: ReactNode;
  team: ReactNode;
}) {
  return (
    <div className="grid">
      <section>{children}</section>
      <aside>{analytics}</aside>
      <aside>{team}</aside>
    </div>
  );
}
```

**`default.tsx` kyun?** Maan lo `/dashboard` se `/dashboard/settings` pe gaye. `@team` slot mein `settings/page.tsx` hai, par `@analytics` mein nahi. **Soft navigation** (client-side) pe Next `@analytics` ka purana active state dikhata rehta hai. Par **hard navigation** (refresh ya direct URL) pe use pata nahi kya dikhaye, toh woh slot ki `default.tsx` render karta hai. Next 16 mein har parallel slot ke liye `default.tsx` **explicitly** chahiye; nahi hai toh build fail hota hai. Kuch nahi dikhana toh `return null` ya `notFound()`.

```tsx
// app/dashboard/@analytics/default.tsx
export default function AnalyticsDefault() {
  return null; // nothing to show for URLs this slot does not know
}
```

Slots ke saath conditional UI bhi easy hai: layout mein `isAdmin ? admin : user` (dono slots) render karo.

## Intercepting routes: modal pattern

Instagram jaisa feed socho: grid mein photo pe click kiya toh **modal** khulta hai aur URL `/photos/7` ho jaata hai; link share karo ya refresh karo toh `/photos/7` ek **poora page** dikhata hai. Isse URL shareable bhi rehta hai aur feed ka context bhi nahi tootta. Next mein ye **parallel route + intercepting route** se banta hai.

| Convention | Kya intercept karta hai |
|---|---|
| `(.)photos` | Same level ka segment |
| `(..)photos` | Ek level upar ka |
| `(..)(..)photos` | Do level upar ka |
| `(...)photos` | `app` root se |

Ye levels **route segments** pe count hote hain, file-system folders pe nahi: `@modal` jaise slots aur `(group)` folders count nahi hote.

```text
app/
  layout.tsx                    -> renders {children} and {modal}
  page.tsx                      -> the photo grid (feed)
  photos/[id]/page.tsx          -> full page: direct link, refresh, shared URL
  @modal/
    default.tsx                 -> return null (no modal by default)
    (.)photos/[id]/page.tsx     -> the same URL shown as a modal during client navigation
```

```tsx
// app/@modal/(.)photos/[id]/page.tsx
export default async function PhotoModal({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <dialog open aria-label={`Photo ${id}`}>
      <img src={`/photos/${id}.jpg`} alt={`Photo ${id}`} />
    </dialog>
  );
}
```

```tsx
// app/@modal/close-button.tsx
'use client';

import { useRouter } from 'next/navigation';

export function CloseButton() {
  const router = useRouter();
  // Going back removes the intercepted URL, and the modal slot falls back to default.tsx
  return <button onClick={() => router.back()}>Close</button>;
}
```

Flow: feed se `<Link href="/photos/7">` pe click (soft navigation) → Next dekhta hai ki `@modal` mein `(.)photos/[id]` hai → URL `/photos/7` ho jaata hai, `children` mein feed hi rehta hai, `modal` slot mein modal page aata hai. Refresh kiya (hard navigation) → interception nahi hota, `app/photos/[id]/page.tsx` poora page render hota hai. Login modal, cart drawer, quick-view jaise cases mein yahi pattern hai.

## `params` aur `searchParams` Promises hain (Next 16)

Next 15 ne `params`, `searchParams`, `cookies()`, `headers()` aur `draftMode()` ko async banaya tha (sync access ek warning ke saath chal jaata tha). **Next 16 mein sync access hata diya gaya**: inhe `await` karna hi padega.

**Kyun?** Ye values **request** pe depend karti hain. Jab tak tum inhe padhte nahi, Next page ka baaki hissa pehle se (build time pe ya cached shell ki tarah) render kar sakta hai; Promise padhna ek explicit signal hai ki "yahan se aage request-specific hai". Isi pe Partial Prerendering aur Cache Components ([react-13](#/topic/react-13)) bane hain.

```tsx
// app/products/[id]/page.tsx  (Server Component)
import { notFound } from 'next/navigation';

type Props = {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
};

export default async function ProductPage({ params, searchParams }: Props) {
  const { id } = await params;
  const { tab = 'details' } = await searchParams;

  const productId = Number(id);
  if (!Number.isInteger(productId) || productId <= 0) notFound();

  const product = await findProduct(productId);
  if (!product) notFound();

  return (
    <article>
      <h1>{product.name}</h1>
      <p>Tab: {Array.isArray(tab) ? tab[0] : tab}</p>
    </article>
  );
}

async function findProduct(id: number): Promise<{ name: string } | null> {
  return id === 42 ? { name: 'Basmati rice 5 kg' } : null; // stands in for a DB query
}
```

`searchParams` ka type `string | string[] | undefined` kyun? `?tag=a&tag=b` pe `tag` array hota hai, aur na ho toh undefined. Production code mein ise Zod jaisi library se parse karo.

Client Component page ho toh `async` nahi ho sakta; wahan React 19 ka `use()` Promise ko unwrap karta hai ([react-08](#/topic/react-08)):

```tsx
// app/compare/[a]/[b]/page.tsx
'use client';

import { use, useState } from 'react';

export default function ComparePage({ params }: { params: Promise<{ a: string; b: string }> }) {
  const { a, b } = use(params);
  const [swapped, setSwapped] = useState(false);
  return (
    <div>
      <p>{swapped ? `${b} vs ${a}` : `${a} vs ${b}`}</p>
      <button onClick={() => setSwapped(s => !s)}>Swap</button>
    </div>
  );
}
```

TypeScript yahan tumhe bachata hai. Purani aadat se `params.id` likha toh:

```tsx
// app/products/[id]/page.tsx  (the Next 14 habit)
export default function ProductPage({ params }: { params: Promise<{ id: string }> }) {
  // @ts-expect-error Property 'id' does not exist on type 'Promise<{ id: string; }>'.
  return <h1>Product {params.id}</h1>;
}
```

Bina TypeScript ke ye silently `undefined` dikhata. Migration ke liye Next ek codemod deta hai (`npx @next/codemod@canary upgrade latest`), aur `next build`/`next typegen` ke baad global `PageProps<'/products/[id]'>` jaise typed helpers bhi milte hain jo route se hi params ka type nikaalte hain. Hum is chapter mein types explicitly likh rahe hain taaki saaf dikhe.

::: tip
Kahan kya Promise hai, yaad rakhne ka shortcut: `page` ko `params` + `searchParams`, `layout` ko sirf `params`, `route.ts` ke handler ko doosre argument mein `{ params }`, `generateMetadata` ko `{ params, searchParams }`. Sab Promise. Client components mein URL chahiye toh hooks: `useParams()`, `useSearchParams()`, `usePathname()` (ye Promise nahi, seedhe values).
:::

## `generateStaticParams` aur metadata

### `generateStaticParams`

Dynamic route ke kuch (ya saare) params **build time** pe pata hain? `generateStaticParams` se Next un pages ko pehle se render kar leta hai (SSG). Pages Router ka `getStaticPaths` yahi tha.

```tsx
// app/blog/[slug]/page.tsx
type Post = { slug: string; title: string };

async function getPosts(): Promise<Post[]> {
  return [
    { slug: 'hello-next', title: 'Hello Next' },
    { slug: 'app-router', title: 'App Router basics' },
  ]; // stands in for a CMS call
}

// Runs at build time: one page per returned object
export async function generateStaticParams() {
  const posts = await getPosts();
  return posts.map(post => ({ slug: post.slug }));
}

// false: any slug not returned above gives a 404 instead of rendering on demand
export const dynamicParams = false;

export default async function PostPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const post = (await getPosts()).find(p => p.slug === slug);
  return <h1>{post?.title}</h1>;
}
```

- Return type: params objects ka array. Catch-all ke liye value array hoti hai (`{ slug: ['a', 'b'] }`).
- `dynamicParams` default `true`: list se bahar wala slug pehli request pe render hota hai (aur cache ho sakta hai). `false` = sirf listed wale, baaki 404.
- Hazaaron products? Sirf top N pehle se banao, baaki on-demand: build time chhota rehta hai. Rendering aur revalidation ki depth [react-11](#/topic/react-11) mein.

### `metadata` aur `generateMetadata`

`<head>` ke tags (title, description, Open Graph) ke liye `layout`/`page` se `metadata` object export karo (static), ya `generateMetadata` function (dynamic). Dono ek file mein saath nahi; aur ye sirf **Server Components** mein chalte hain.

```tsx
// app/products/[id]/page.tsx
import type { Metadata, ResolvingMetadata } from 'next';
import { cache } from 'react';

type Props = { params: Promise<{ id: string }> };

// cache(): generateMetadata and the page share one call per request
const getProduct = cache(async (id: string) => {
  return { name: `Product ${id}`, summary: 'Fresh and organic', image: `/img/${id}.jpg` }; // stands in for a DB query
});

export async function generateMetadata({ params }: Props, parent: ResolvingMetadata): Promise<Metadata> {
  const { id } = await params;
  const product = await getProduct(id);              // same request: deduped with the page's call
  const parentImages = (await parent).openGraph?.images ?? [];
  return {
    title: product.name,                              // becomes "Product 42 | Kirana Mart" via the root template
    description: product.summary,
    openGraph: { images: [product.image, ...parentImages] },
  };
}

export default async function Page({ params }: Props) {
  const { id } = await params;
  const product = await getProduct(id);
  return <h1>{product.name}</h1>;
}
```

Metadata **merge** hota hai: root layout ka `title.template: '%s | Kirana Mart'` child ke `title` pe lagta hai, aur child ke fields parent ke same fields ko override karte hain. `getProduct` ko `cache()` mein lapeta hai, isliye `generateMetadata` aur page ek hi request mein DB ek hi baar hit karte hain. (Plain async function hota toh do queries; Next ka `fetch` GET apne aap dedupe hota hai. `cache` ki depth [react-10](#/topic/react-10) mein.)

## Navigation

### `<Link>` aur prefetching

`<Link>` ek `<a>` render karta hai par click pe **client-side (soft) navigation** karta hai: page reload nahi, shared layouts bache rehte hain, sirf badla hua segment server se (RSC payload ke roop mein, [react-10](#/topic/react-10)) aata hai.

```tsx
// app/products/product-links.tsx
import Link from 'next/link';

export function ProductLinks() {
  return (
    <nav>
      <Link href="/products/42">Rice</Link>
      <Link href={{ pathname: '/products', query: { page: 2 } }}>Page 2</Link>
      <Link href="/terms" prefetch={false}>Terms</Link>
      <Link href="/checkout" replace scroll={false}>Checkout</Link>
    </nav>
  );
}
```

Prefetching (sirf **production** build mein, dev mein nahi):

- Link **viewport** mein aate hi (aur hover pe) Next us route ko background mein prefetch karta hai.
- **Static** route: poora prefetch. **Dynamic** route: default mein partial, yaani shared layouts aur nearest `loading.tsx` tak. Isliye `loading.tsx` rakhne se dynamic pages pe bhi click turant feel hota hai.
- `prefetch={false}` = band (lambi lists mein sau links ek saath prefetch na hon). `prefetch={true}` = dynamic route bhi poora.
- Prefetched data client-side router cache mein rehta hai; back/forward turant hota hai.

`replace` history mein naya entry nahi daalta; `scroll={false}` page ko top pe scroll nahi karta.

### `useRouter`, `usePathname`, `useSearchParams`, `useParams`

Ye sab `next/navigation` se aate hain aur **Client Components** mein hi chalte hain (hooks hain).

```tsx
// app/products/filters.tsx
'use client';

import { usePathname, useRouter, useSearchParams } from 'next/navigation';

export function SortSelect() {
  const router = useRouter();
  const pathname = usePathname();            // "/products" (no query string)
  const searchParams = useSearchParams();    // read-only URLSearchParams

  function onChange(sort: string) {
    const next = new URLSearchParams(searchParams.toString());
    next.set('sort', sort);
    next.delete('page');                      // a new sort starts at page 1
    router.replace(`${pathname}?${next.toString()}`, { scroll: false });
  }

  return (
    <select value={searchParams.get('sort') ?? 'popular'} onChange={e => onChange(e.target.value)}>
      <option value="popular">Popular</option>
      <option value="price-asc">Price: low to high</option>
    </select>
  );
}
```

| API | Kya karta hai |
|---|---|
| `router.push(href)` | Naya history entry ke saath navigate |
| `router.replace(href)` | Current entry replace (filters, sort, tabs ke liye accha) |
| `router.refresh()` | Current route ka server data dobara laao, client state (useState) aur scroll bachakar |
| `router.back()` / `forward()` | Browser history |
| `router.prefetch(href)` | Manually prefetch |
| `usePathname()` | Current path, bina query ke |
| `useSearchParams()` | Read-only `URLSearchParams` |
| `useParams()` | Current route ke dynamic params (object, Promise nahi) |

**`useSearchParams` aur Suspense.** Static (prerendered) route pe build time pe query string pata hi nahi. Isliye jo client component `useSearchParams()` padhta hai, woh nearest `<Suspense>` boundary tak **client pe hi render** hota hai. Boundary na ho toh production build error deta hai (missing Suspense boundary with `useSearchParams`). Fix: us component ko `<Suspense fallback={...}>` mein wrap karo, taaki baaki page static rahe:

```tsx nocheck
// app/products/page.tsx
import { Suspense } from 'react';
import { SortSelect } from './filters'; // the component above

export default function ProductsPage() {
  return (
    <>
      <h1>Products</h1>
      <Suspense fallback={<span>Sort</span>}>
        <SortSelect />
      </Suspense>
    </>
  );
}
```

Ab sirf sort dropdown client pe render hota hai, heading aur baaki page static HTML mein rehta hai. Doosra option: page (Server Component) mein `await searchParams` karke value prop mein bhejo; tab poora page dynamic (har request pe render) ho jaata hai.

::: warn
`router.refresh()` page reload nahi hai: client state (input values, `useState`) bacha rehta hai, sirf server components dobara render hokar naya RSC payload aata hai. Aur ye Pages Router ka `router.reload()` nahi hai. Server Action ke andar ke liye Next 16 mein `refresh()` (`next/cache`) alag API hai ([react-12](#/topic/react-12)).
:::

## `redirect`, `permanentRedirect`, `notFound`

| Function | Effect | Status |
|---|---|---|
| `redirect('/login')` | Doosre URL pe bhejo | 307 (Server Action ke andar 303) |
| `permanentRedirect('/new-url')` | Permanent move (SEO ko batao) | 308 |
| `notFound()` | Nearest `not-found.tsx` render karo | 404 |

Ye teeno **throw karke** kaam karte hain, return nahi. Andar ek special error banta hai jiske `digest` mein `NEXT_REDIRECT;...` ya `NEXT_HTTP_ERROR_FALLBACK;404` likha hota hai; framework upar use pakad ke redirect/404 mein badalta hai. Isliye inke baad ka code nahi chalta (TypeScript mein return type `never` hai, toh `if (!product) notFound();` ke baad `product` non-null ho jaata hai, upar ke example mein dekho).

Iska side effect: agar tumne `redirect()` ko apne **try/catch** mein rakh diya, toh tumhara `catch` us special error ko nigal leta hai. Neeche ek **model** hai (Next ka simplified version) jo yahi dikhata hai:

```js run
// A MODEL of how redirect() works (simplified from what Next.js does internally)
function redirect(url) {
  const e = new Error('NEXT_REDIRECT');
  e.digest = `NEXT_REDIRECT;replace;${url};307;`;   // Next marks its control-flow errors with a digest
  throw e;
}
const isNextControlFlow = e => typeof e?.digest === 'string' && e.digest.startsWith('NEXT_');
function rethrowIfNext(e) { if (isNextControlFlow(e)) throw e; }   // what unstable_rethrow does

// The framework: renders the page and turns the special error into an HTTP redirect
function renderPage(page) {
  try {
    return `200 ${page()}`;
  } catch (e) {
    if (isNextControlFlow(e)) return `307 Location: ${e.digest.split(';')[2]}`;
    return `500 error.tsx shows: ${e.message}`;
  }
}

const session = null;   // not logged in

function DashboardBuggy() {
  try {
    if (!session) redirect('/login');
    return 'dashboard';
  } catch (e) {
    console.log('  buggy catch swallowed:', e.message);
    return 'Something went wrong';           // the redirect never reaches Next.js
  }
}
function DashboardFixed() {
  if (!session) redirect('/login');          // outside try/catch
  return 'dashboard';
}
function DashboardRethrow() {
  try {
    if (!session) redirect('/login');
    return 'dashboard';
  } catch (e) {
    rethrowIfNext(e);                         // let Next's own errors pass through
    return 'Something went wrong';
  }
}

console.log('buggy  :', renderPage(DashboardBuggy));
console.log('fixed  :', renderPage(DashboardFixed));
console.log('rethrow:', renderPage(DashboardRethrow));
```

```output
  buggy catch swallowed: NEXT_REDIRECT
buggy  : 200 Something went wrong
fixed  : 307 Location: /login
rethrow: 307 Location: /login
```

Asli Next mein bhi yahi do fixes hain:

```tsx
// app/account/page.tsx
import { redirect, unstable_rethrow } from 'next/navigation';

async function getSession(): Promise<{ userId: string } | null> {
  return null; // stands in for reading the session cookie
}

export default async function AccountPage() {
  let session: { userId: string } | null = null;
  try {
    session = await getSession();
  } catch (err) {
    unstable_rethrow(err); // re-throws Next.js internal errors (redirect, notFound, dynamic bail-outs)
    console.error('session lookup failed', err);
  }
  if (!session) redirect('/login'); // best: call it outside the try block
  return <h1>Welcome {session.userId}</h1>;
}
```

Aur `redirect` client component mein **render ke dauraan** chal jaata hai, par **event handler** mein nahi; click pe navigate karna ho toh `router.push`.

## Route Handlers: `route.ts`

`app/**/route.ts` ek HTTP endpoint hai. Exported function ka naam HTTP method hai: `GET`, `POST`, `PUT`, `PATCH`, `DELETE`, `HEAD`, `OPTIONS`. Ye Web standard `Request`/`Response` use karte hain (Next unke upar `NextRequest`/`NextResponse` helpers deta hai). Ek hi folder mein `route.ts` aur `page.tsx` saath nahi ho sakte.

Kyunki handler bas ek function hai jo `Request` leta hai aur `Response` deta hai, use bina server ke bhi chala sakte hain. Ye block sirf Web APIs use karta hai, isliye plain Node mein chal gaya:

```ts run
// app/api/orders/route.ts -- written with the Web Request/Response APIs, so it also runs in plain Node
type Order = { id: string; status: 'paid' | 'pending'; total: number };
const orders: Order[] = [
  { id: '1', status: 'paid', total: 999 },
  { id: '2', status: 'pending', total: 450 },
];

export async function GET(request: Request) {
  const status = new URL(request.url).searchParams.get('status');
  return Response.json(status ? orders.filter(o => o.status === status) : orders);
}

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { total?: unknown } | null;
  if (typeof body?.total !== 'number' || body.total <= 0) {
    return Response.json({ error: 'total must be a positive number' }, { status: 400 });
  }
  const order: Order = { id: String(orders.length + 1), status: 'pending', total: body.total };
  orders.push(order);
  return Response.json(order, { status: 201, headers: { Location: `/api/orders/${order.id}` } });
}

// ---- demo only: call the handlers the way Next.js would ----
const base = 'http://localhost:3000/api/orders';
const show = async (label: string, res: Response) =>
  console.log(label.padEnd(26), res.status, res.headers.get('location') ?? '', JSON.stringify(await res.json()));

await show('GET ?status=paid', await GET(new Request(`${base}?status=paid`)));
await show('POST {"total":1200}', await POST(new Request(base, { method: 'POST', body: '{"total":1200}' })));
await show('POST not-json', await POST(new Request(base, { method: 'POST', body: 'oops' })));
await show('GET (all)', await GET(new Request(base)));
```

```output
GET ?status=paid           200  [{"id":"1","status":"paid","total":999}]
POST {"total":1200}        201 /api/orders/3 {"id":"3","status":"pending","total":1200}
POST not-json              400  {"error":"total must be a positive number"}
GET (all)                  200  [{"id":"1","status":"paid","total":999},{"id":"2","status":"pending","total":450},{"id":"3","status":"pending","total":1200}]
```

Ek bonus lesson: ye handlers unit-test karna Spring ke `MockMvc` se bhi aasaan hai, bas `new Request(...)` banao aur function call karo. (Asli app mein in-memory array mat rakho: serverless/multi-instance deploy pe har instance ki apni copy hogi.)

Dynamic segment wala handler, `NextRequest` ke helpers ke saath:

```ts
// app/api/orders/[id]/route.ts
import { NextResponse, type NextRequest } from 'next/server';

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;                                     // a Promise here too
  const fields = request.nextUrl.searchParams.get('fields') ?? 'all';
  const token = request.cookies.get('session')?.value;
  if (!token) return NextResponse.json({ error: 'unauthenticated' }, { status: 401 });

  const order = id === '1' ? { id, total: 999 } : null;             // stands in for a DB query
  if (!order) return NextResponse.json({ error: 'not found' }, { status: 404 });
  return NextResponse.json({ ...order, fields }, { headers: { 'Cache-Control': 'private, no-store' } });
}

export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  console.log('cancel order', id);
  return new Response(null, { status: 204 });
}
```

Caching note: Next 15 se `GET` handlers **default mein cache nahi** hote (14 mein hote the). Caching ab explicit hai; Cache Components wali duniya mein woh `'use cache'` se hoti hai ([react-13](#/topic/react-13)).

### Route Handler ya Server Action?

| Situation | Choice |
|---|---|
| Apne hi Next UI se form submit / mutation (add to cart, update profile) | **Server Action** ([react-12](#/topic/react-12)): type-safe function call, progressive enhancement, cache revalidation built-in |
| Mobile app, doosri service ya public API ko JSON chahiye | **Route Handler** |
| Webhooks (payment gateway, GitHub) | **Route Handler** (fixed URL, raw body, signature verify) |
| File download, CSV export, image/OG generation, streaming response | **Route Handler** |
| Custom status codes, headers, CORS, HTTP caching | **Route Handler** |
| Server Component ko data chahiye | **Dono nahi**: seedha DB/service call karo. Apne hi Route Handler ko server se `fetch` karna ek extra HTTP hop hai |

Aakhri row interview favourite hai: Server Component pehle se server pe hai, toh `fetch('http://localhost:3000/api/...')` karna Spring mein apne hi controller ko `RestTemplate` se call karne jaisa hai.

## `proxy.ts`: request se pehle ka code (overview)

Next 16 mein `middleware.ts` ka naya naam **`proxy.ts`** hai (project root ya `src/` mein, `app/` ke andar nahi). Ye har matching request pe route render hone se **pehle** chalta hai: redirect, rewrite, headers set karna, cookie dekh ke jaldi se login pe bhejna, A/B bucket. Next 16 mein `proxy` **Node.js runtime** pe chalta hai; purana `middleware.ts` deprecated hai aur Edge runtime ke liye abhi rakha gaya hai.

```ts
// proxy.ts
import { NextResponse, type NextRequest } from 'next/server';

export function proxy(request: NextRequest) {
  const hasSession = request.cookies.has('session');
  if (!hasSession) {
    const login = new URL('/login', request.url);
    login.searchParams.set('next', request.nextUrl.pathname);
    return NextResponse.redirect(login);
  }
  const response = NextResponse.next();
  response.headers.set('x-request-path', request.nextUrl.pathname);
  return response;
}

export const config = {
  matcher: ['/dashboard/:path*', '/account/:path*'],
};
```

Iska role Spring Security ke filter chain jaisa hai, par ek fark yaad rakho: proxy mein sirf **optimistic** check karo (cookie hai ya nahi). Asli authorization data access ke paas (Server Component, Server Action, Route Handler) bhi karo; 2025 mein middleware bypass ki ek security vulnerability ne yahi sikhaya ki sirf middleware pe bharosa risky hai. Proxy mein heavy DB calls mat karo, har request pe chalta hai. Matcher, rewrites aur migration ki depth [react-13](#/topic/react-13) mein.

## Project structure aur `next.config.ts`

```text
my-app/
  app/                    -> routing only: layouts, pages, route handlers, colocated bits
    (marketing)/...
    (shop)/...
    _components/          -> private, never routed
    api/.../route.ts
  components/             -> shared UI (or src/components)
  lib/                    -> data access, utils (server-only code here)
  public/                 -> static files served as-is: /logo.png
  proxy.ts                -> runs before matching requests
  next.config.ts
  tsconfig.json           -> "@/*" path alias
  .env.local              -> secrets, never committed
```

Next koi ek structure force nahi karta. Common choices: sab `app/` ke bahar rakho aur `app/` sirf routing ke liye, ya features ko route ke paas colocate karo. `src/` folder optional hai. `@/` alias se imports saaf rehte hain (`import { db } from '@/lib/db'`).

Config TypeScript mein, `NextConfig` type ke saath (galat key pe compile error):

```ts
// next.config.ts
import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  reactCompiler: true,            // React Compiler (stable support in Next 16, not on by default)
  cacheComponents: true,          // 'use cache' + Partial Prerendering (react-13)
  typedRoutes: true,              // <Link href> checked against your real routes
  images: {
    remotePatterns: [{ protocol: 'https', hostname: 'cdn.example.com' }],
  },
  async redirects() {
    return [{ source: '/old-blog/:slug', destination: '/blog/:slug', permanent: true }];
  },
};

export default nextConfig;
```

Next 16 ke kuch config changes: Turbopack default bundler hai (`next build --webpack` se opt out), `next lint` command hata diya gaya (ESLint seedha chalao), aur `serverRuntimeConfig`/`publicRuntimeConfig` hata diye gaye (environment variables use karo). Details [react-13](#/topic/react-13) mein.

## Spring MVC se mapping

| Spring MVC / Boot | Next.js App Router | Note |
|---|---|---|
| `@GetMapping("/products/{id}")` | `app/products/[id]/page.tsx` | Annotation ki jagah folder path |
| `@PathVariable Long id` | `const { id } = await params` | Hamesha string; khud convert/validate |
| `@RequestParam` | `await searchParams` / `useSearchParams()` | |
| `@RestController` + `ResponseEntity` | `route.ts` + `Response`/`NextResponse` | |
| Thymeleaf layout dialect (`layout:decorate`) | `layout.tsx` | Next ka layout navigation pe remount nahi hota |
| `@ControllerAdvice` / `@ExceptionHandler` | `error.tsx` per segment, `global-error.tsx` | Next ka per-segment hai, aur UI ka ek hissa hi replace karta hai |
| `ResponseStatusException(NOT_FOUND)` | `notFound()` + `not-found.tsx` | Dono throw-based |
| `return "redirect:/login"` | `redirect('/login')` | Next wala throw karta hai, return nahi |
| Servlet `Filter` / `HandlerInterceptor` / Security filter chain | `proxy.ts` | Ek file, `matcher` se scope |
| `application.yml` | `next.config.ts` + `.env*` | |
| `@ModelAttribute` form POST | Server Action ([react-12](#/topic/react-12)) | |

Mental model same hai: request aata hai → filters → URL se handler → handler data laata hai → view render. Farak: Next mein "view" ek React tree hai jo browser mein aage interactive bhi hota hai, aur navigation ke baad sirf badla hua hissa aata hai.

## Interview traps: "kya hoga?"

Pehle khud socho, phir answer padho.

### Trap 1: layout mein form, navigation ke baad purana text

```tsx
// app/support/layout.tsx
'use client';

import { useState, type ReactNode } from 'react';

export default function SupportLayout({ children }: { children: ReactNode }) {
  const [message, setMessage] = useState('');
  return (
    <div>
      {children}
      <textarea value={message} onChange={e => setMessage(e.target.value)} placeholder="Feedback for this article" />
    </div>
  );
}
```

User `/support/refunds` pe feedback likhta hai aur bina bheje `/support/delivery` pe jaata hai. Textarea mein kya hoga?

**Answer:** Purana text wahi rehta hai, kyunki layout navigation pe remount nahi hota. Agar "har article ka fresh feedback box" chahiye, toh ye widget `template.tsx` mein daalo, ya `key={usePathname()}` lagao. Agar draft preserve karna hi feature hai, toh layout sahi jagah hai. Dono behaviour valid hain; interviewer dekhta hai ki tum reason jaante ho.

### Trap 2: layout ka error, usi folder ka `error.tsx`

```text
app/dashboard/layout.tsx   -> throws while loading sidebar counts
app/dashboard/error.tsx    -> 'use client' error UI
app/dashboard/page.tsx
app/error.tsx
```

**Answer:** `dashboard/error.tsx` ise **nahi** pakadta, kyunki uska boundary dashboard layout ke **andar** hai. Error `app/error.tsx` tak jaata hai aur poora dashboard area (sidebar bhi) error UI se replace hota hai. Root layout ka error sirf `global-error.tsx` pakadta hai. Upar wala run model ka output yahi tha.

### Trap 3: `params.id` bina await

```jsx
// app/orders/[id]/page.jsx (JavaScript project, no type check)
export default async function OrderPage({ params }) {
  const order = await fetch(`https://api.example.com/orders/${params.id}`);
  return <pre>{JSON.stringify(await order.json())}</pre>;
}
```

**Answer:** Next 16 mein `params` Promise hai, toh `params.id` `undefined` hai aur request `/orders/undefined` pe jaati hai: 404 ya galat data, koi crash nahi. Fix: `const { id } = await params;` (client component mein `use(params)`). TypeScript project mein ye compile hi nahi hota (TS2339, upar dekha). Isiliye bolna: "Next 15 ne sync access deprecate kiya tha, 16 ne hata diya."

### Trap 4: `useSearchParams` aur static page

```tsx
// app/search/search-box.tsx
'use client';

import { useSearchParams } from 'next/navigation';

export function SearchBox() {
  const q = useSearchParams().get('q') ?? '';
  return <input defaultValue={q} aria-label="Search" />;
}
```

Page ise bina `<Suspense>` ke render karta hai aur `next build` chalaya. Kya hoga?

**Answer:** Build fail: Next bolta hai ki `useSearchParams()` ko Suspense boundary mein wrap karo. Static prerender ke time query string pata nahi, toh is component (aur boundary tak ka sab) ko client pe render karna padta hai; bina boundary ke poora page client-rendered ho jaata. Fix: `<Suspense fallback={...}><SearchBox /></Suspense>`, ya page mein `await searchParams` karke prop bhejo (page dynamic ho jaayega).

### Trap 5: `redirect` try/catch mein

```tsx
// app/checkout/page.tsx
import { redirect } from 'next/navigation';

async function getCart(): Promise<{ items: number }> {
  return { items: 0 };
}

export default async function CheckoutPage() {
  try {
    const cart = await getCart();
    if (cart.items === 0) redirect('/cart');
    return <h1>Checkout</h1>;
  } catch (e) {
    return <p>Could not load checkout</p>;
  }
}
```

**Answer:** Khaali cart pe user ko `/cart` nahi bheja jaata, "Could not load checkout" dikhta hai. `redirect` ek special error throw karta hai, jo tumhare `catch` ne nigal liya (upar ka model). Fix: `redirect` ko try ke bahar le jao, ya `catch` ki pehli line `unstable_rethrow(e)`. Same rule `notFound()` pe bhi.

### Trap 6: parallel slot bina `default.tsx`

```text
app/dashboard/layout.tsx         -> renders {children} {analytics}
app/dashboard/page.tsx
app/dashboard/@analytics/page.tsx
app/dashboard/settings/page.tsx
```

Next 16 mein `next build`, phir koi browser mein seedha `/dashboard/settings` kholta hai. Kya hoga?

**Answer:** Next 16 mein build hi fail ho jaata hai: har parallel slot (yahan `@analytics`) ke liye `default.tsx` explicitly chahiye. Purane versions mein hard navigation pe unmatched slot 404 deta tha. `@analytics/default.tsx` (aur zaroorat ho toh `app/dashboard/default.tsx`) mein `return null` ya `notFound()` rakho.

### Trap 7: do route groups, ek URL

```text
app/(marketing)/pricing/page.tsx
app/(shop)/pricing/page.tsx
```

**Answer:** Dono `/pricing` banate hain kyunki groups URL mein nahi aate: Next error deta hai ki do parallel pages same path resolve kar rahe hain. Group sirf organisation/layout ke liye hai, URL namespace ke liye nahi. Same type ka conflict `page.tsx` + `route.ts` ek hi folder mein hone pe bhi hota hai.

### Trap 8: Server Component mein `useRouter`

```tsx
// app/profile/page.tsx (no 'use client')
import { useRouter } from 'next/navigation';

export default function ProfilePage() {
  const router = useRouter();
  return <button onClick={() => router.push('/settings')}>Settings</button>;
}
```

**Answer:** Error: hooks aur event handlers Server Component mein nahi chal sakte (Server Component browser mein chalta hi nahi). Fix: ya toh `<Link href="/settings">` (Server Component mein bhi chalta hai, aur prefetch bhi milta hai), ya chhota sa `'use client'` button component banao. Server pe navigate karna ho (data dekh ke) toh `redirect()`. Ye boundary ki baatein [react-10](#/topic/react-10) mein detail mein.

::: card
@q React ke saath Next.js jaisa framework kyun chahiye?
@a React sirf UI rendering library hai. Real app ko routing, bundling aur code splitting, server rendering (SEO, fast first paint), server-side data fetching, caching, API endpoints, image/font optimisation aur deployment chahiye. Framework ye sab ek coherent design mein deta hai; React team bhi naye apps ke liye framework recommend karti hai. Pure SPA (Vite + React Router) internal dashboards ke liye ab bhi theek hai.
:::

::: card
@q App Router aur Pages Router mein main farak?
@a App Router (`app/`) React Server Components pe bana hai: default server components, nested layouts jo navigation pe state preserve karte hain, `loading`/`error` files, streaming, async components se data fetching, Server Actions, `next/navigation` hooks. Pages Router (`pages/`) mein har file route, sab client components, `getServerSideProps`/`getStaticProps`, `_app`/`_document`, `next/router`. Pages Router supported hai, par naye features App Router mein aate hain.
:::

::: card
@q App Router mein folder kab public route banta hai?
@a Har folder ek URL segment hai, par route tabhi public hota hai jab folder mein `page.tsx` ya `route.ts` ho. Baaki files (components, tests, styles) safely colocate ho sakti hain. `(group)` folders URL mein nahi aate, `_private` folders routing se bilkul bahar.
:::

::: card
@q Ek segment ki special files kis order mein wrap hoti hain?
@a `layout > template > error boundary (error.tsx) > Suspense (loading.tsx) > not-found boundary > page`. Child segment ki poori hierarchy parent layout ke `children` mein baithti hai. Consequence: page ka error layout ke andar dikhta hai (nav bacha rehta hai), par same segment ke layout ka error us segment ka `error.tsx` nahi pakad sakta, woh parent ke `error.tsx` tak jaata hai.
:::

::: card
@q Layout aur template mein kya farak hai?
@a Layout navigation pe same instance rehta hai: state, DOM, effects preserve; sirf `children` badalta hai. Template ko Next har route pe unique key deta hai, toh woh remount hota hai: state reset, effects dobara. Default layout use karo; template tab jab har navigation pe effect (page view log), enter animation ya fresh widget chahiye.
:::

::: card
@q `error.tsx` client component kyun hona chahiye, aur use kya props milte hain?
@a Error boundaries React mein class components (`getDerivedStateFromError`) se bante hain aur browser mein recovery karte hain, isliye `'use client'` zaroori hai. Props: `error` (production mein server errors ka message hidden, sirf `digest`) aur `reset()` (boundary dobara render). Server data dobara chahiye toh `router.refresh()` + `reset()` ek transition mein. Root layout ke errors ke liye `global-error.tsx`, jo apna `<html>`/`<body>` render karta hai.
:::

::: card
@q `loading.tsx` andar se kya karta hai?
@a Segment ke page (aur neeche ke segments) ko `<Suspense fallback={<Loading />}>` mein wrap karta hai. Server pe shell + fallback pehle stream hota hai, data aane pe content. Navigation pe fallback turant dikhta hai kyunki dynamic routes nearest `loading.tsx` tak prefetch ho jaate hain. Chhote widget ke liye page ke andar khud `<Suspense>` lagao.
:::

::: card
@q `[id]`, `[...slug]` aur `[[...slug]]` mein farak?
@a `[id]` ek segment, value string. `[...slug]` catch-all: ek ya zyada segments, value string array (`/docs` pe match nahi). `[[...slug]]` optional catch-all: zero ya zyada, `/shop` pe value undefined. Matching priority: static > dynamic > catch-all > optional catch-all, isliye `products/new` aur `products/[id]` saath reh sakte hain.
:::

::: card
@q Route groups kis kaam aate hain?
@a `(name)` folder URL mein nahi aata. Use: code organise karna (`(marketing)`, `(shop)`), alag sections ko alag layouts dena, ya multiple root layouts (groups ke beech navigation full page load karti hai). Do groups same URL resolve nahi kar sakte, build error.
:::

::: card
@q Parallel routes kya hain aur Next 16 mein `default.tsx` kyun zaroori hai?
@a `@slot` folders ek hi layout mein kai pages ek saath render karte hain (layout ko slot prop milta hai); har slot independently stream/error ho sakta hai. Soft navigation pe unmatched slot purana state rakhta hai, par hard navigation (refresh) pe Next ko pata nahi kya dikhaye, toh `default.tsx` render hota hai. Next 16 mein har slot ke liye `default.tsx` explicitly chahiye, warna build fail.
:::

::: card
@q Intercepting routes se modal kaise banta hai?
@a Root layout mein `@modal` slot, `@modal/default.tsx` jo `null` deta hai, aur `@modal/(.)photos/[id]/page.tsx` jo modal render kare; saath mein `app/photos/[id]/page.tsx` poora page. Feed se Link pe soft navigation hui toh route intercept hota hai: URL `/photos/7`, feed `children` mein bacha, modal slot mein. Refresh/direct link pe interception nahi, poora page. Close = `router.back()`. `(.)`, `(..)`, `(...)` route segments pe count hote hain, folders pe nahi.
:::

::: card
@q Next 16 mein `params` aur `searchParams` Promise kyun hain?
@a Ye request-specific values hain. Promise rakhne se Next page ka baaki hissa pehle (build time ya cached shell) render kar sakta hai, aur in values ka padhna ek explicit dynamic boundary ban jaata hai (PPR / Cache Components). Next 15 ne sync access deprecate kiya tha, Next 16 ne hata diya. Server mein `await params`, client mein `use(params)`. `cookies()`, `headers()`, `draftMode()` bhi await hote hain.
:::

::: card
@q `generateStaticParams` aur `dynamicParams` kya karte hain?
@a `generateStaticParams` build time pe params ki list deta hai, Next un pages ko pehle se render karta hai (Pages Router ka `getStaticPaths`). `dynamicParams = true` (default) list ke bahar wale params pehli request pe render hote hain; `false` pe 404. Badi catalog mein top N pre-render karo, baaki on-demand.
:::

::: card
@q `metadata` aur `generateMetadata` mein farak?
@a `metadata` static object export, `generateMetadata` async function jo `params`/`searchParams` (Promises) aur parent metadata leke dynamic title, description, Open Graph deta hai. Ek file mein dono nahi, aur sirf Server Components (layout/page) mein. Metadata layouts se merge hota hai (`title.template: '%s | Site'`). Same data ka fetch page ke saath request ke andar dedupe hota hai.
:::

::: card
@q `<Link>` prefetching kaise kaam karti hai?
@a Sirf production mein. Link viewport mein aaye ya hover ho toh route background mein prefetch hota hai. Static route poora; dynamic route default mein partial, shared layouts aur nearest `loading.tsx` tak, isliye loading UI turant dikhta hai. `prefetch={false}` band karta hai, `true` poora prefetch. Click pe soft navigation: shared layouts bache, sirf naya segment aata hai.
:::

::: card
@q `router.push`, `replace` aur `refresh` mein farak?
@a `push` naya history entry. `replace` current entry replace karta hai (filters, sort, tabs ke liye; back button pe har filter change wapas na aaye). `refresh` current route ke server components dobara render karwake naya data laata hai, bina client state (useState, inputs) aur scroll khoye; ye full page reload nahi hai. Sab `next/navigation` ke `useRouter` se, sirf client components mein.
:::

::: card
@q `redirect()` aur `notFound()` try/catch mein kyun dikkat dete hain?
@a Ye return nahi karte, ek special error throw karte hain (digest `NEXT_REDIRECT...` / `NEXT_HTTP_ERROR_FALLBACK;404`) jise framework pakad ke 307/308 redirect ya 404 banata hai. Tumhara apna `catch` use nigal le toh redirect kabhi nahi hota. Fix: try ke bahar call karo, ya catch mein pehle `unstable_rethrow(err)`. `redirect` 307 deta hai (Server Action mein 303), `permanentRedirect` 308.
:::

::: card
@q Route Handler kab, Server Action kab?
@a Server Action: apne Next UI se mutations (forms, buttons), type-safe call, progressive enhancement, revalidation. Route Handler: public/mobile API, webhooks, file download, streaming, custom status/headers/CORS. Server Component ko data chahiye toh dono nahi, seedha DB/service call karo; apne hi Route Handler ko server se fetch karna faltu HTTP hop hai. GET handlers Next 15 se default cache nahi hote.
:::

::: card
@q `proxy.ts` kya hai aur usme kya nahi karna chahiye?
@a Next 16 mein `middleware.ts` ka naya naam; root pe `export function proxy(request)` + `config.matcher`, Node.js runtime pe har matching request se pehle chalta hai: redirects, rewrites, headers, cookie-based optimistic auth check. Middleware deprecated hai (Edge ke liye abhi hai). Heavy DB calls mat karo, aur authorization sirf proxy pe mat chhodo; data access ke paas bhi check karo.
:::

::: card
@q Spring MVC developer ko App Router kaise samjhaoge?
@a `@GetMapping("/products/{id}")` ki jagah folder `app/products/[id]/page.tsx`, `@PathVariable` ki jagah `await params`, `@RestController` ki jagah `route.ts`, `@ControllerAdvice` ki jagah per-segment `error.tsx`, servlet filter / security chain ki jagah `proxy.ts`, Thymeleaf layout ki jagah `layout.tsx`, `"redirect:/x"` ki jagah `redirect('/x')` (throw-based). Farak: view ek React tree hai jo browser mein interactive hota hai, aur navigation pe sirf badla segment aata hai.
:::

::: quiz
@q `/dashboard/settings` se `/dashboard/orders` pe `<Link>` se gaye. `app/dashboard/layout.tsx` ke `useState` ka kya hoga?
@options
- Reset ho jaata hai kyunki page badal gaya
- Bacha rehta hai kyunki layout remount nahi hota
- Sirf production build mein bacha rehta hai
- Tabhi bachta hai jab layout `'use client'` na ho
@answer 2
@explain Layout navigation pe same instance rehta hai, sirf `children` badalta hai. Har navigation pe reset chahiye toh `template.tsx` ya `key`.
:::

::: quiz
@q `app/dashboard/layout.tsx` render ke dauraan throw karta hai. Kaun pakdega?
@options
- `app/dashboard/error.tsx`
- `app/dashboard/not-found.tsx`
- Parent ka `app/error.tsx` (aur root layout ke liye `global-error.tsx`)
- Koi nahi, page blank ho jaata hai
@answer 3
@explain Segment ka error boundary uske layout ke andar hota hai, toh layout ka error ek level upar ke boundary tak jaata hai.
:::

::: quiz
@q Next 16 Server Component page mein `params` sahi tarah kaise padhoge?
@options
- `const { id } = params;`
- `const { id } = useParams();`
- `const { id } = await params;`
- `const id = params.get('id');`
@answer 3
@explain Next 16 mein `params` Promise hai aur sync access hata diya gaya hai. Server mein `await`, client component mein `use(params)` (ya `useParams()` hook).
:::

::: quiz
@q `app/shop/[[...filters]]/page.tsx` pe `/shop` khola. `(await params).filters` kya hai?
@options
- `undefined`
- `[]`
- `''`
- Route match nahi hota, 404
@answer 1
@explain Optional catch-all zero segments pe bhi match karta hai, aur tab value undefined hoti hai. `[...filters]` (bina double brackets) `/shop` pe match hi nahi karta.
:::

::: quiz
@q Ye code khaali cart pe kya karega? `try { if (cart.items === 0) redirect('/cart'); return <Checkout />; } catch { return <ErrorView />; }`
@options
- `/cart` pe redirect
- `ErrorView` dikhata hai
- Build error
- Infinite redirect loop
@answer 2
@explain `redirect` ek special error throw karta hai; tumhara catch use nigal leta hai. Try ke bahar rakho ya `unstable_rethrow`.
:::

::: quiz
@q Client component `useSearchParams()` padhta hai aur static page mein bina `<Suspense>` ke render hota hai. `next build` pe?
@options
- Sab theek, query string build time pe mil jaati hai
- Runtime pe khaali string milegi, koi error nahi
- Page automatically ISR ban jaata hai
- Build error: `useSearchParams` ko Suspense boundary chahiye
@answer 4
@explain Prerender ke time query pata nahi, toh component boundary tak client pe render hota hai. Boundary na ho toh build fail. Fix: `<Suspense>` mein wrap karo.
:::

::: quiz
@q Parallel routes mein `default.tsx` ke baare mein kaunsa sahi hai (Next 16)?
@options
- Sirf `@modal` slot ke liye chahiye
- Har slot ke liye explicitly chahiye; hard navigation pe unmatched slot isi ko render karta hai
- Soft navigation pe har baar render hota hai
- Next 16 mein hata diya gaya
@answer 2
@explain Soft navigation pe unmatched slot purana active state rakhta hai; hard navigation pe `default.tsx`. Next 16 mein missing default pe build fail hota hai.
:::

::: quiz
@q Ek mobile app ko tumhare Next backend se orders JSON chahiye. Kya banaoge?
@options
- `app/api/orders/route.ts` mein `GET` Route Handler
- Server Action
- `proxy.ts` mein response
- Server Component jo JSON return kare
@answer 1
@explain Non-React/external clients ke liye fixed URL wala HTTP endpoint chahiye: Route Handler. Server Actions apne Next UI se mutations ke liye hain.
:::

::: quiz
@q Intercepting route `@modal/(.)photos/[id]` ke saath user `/photos/7` pe page refresh karta hai. Kya dikhega?
@options
- Feed ke upar modal
- 404
- `app/photos/[id]/page.tsx` ka poora page
- Khaali page jab tak user back na kare
@answer 3
@explain Interception sirf client-side (soft) navigation pe hota hai. Hard navigation (refresh, direct link) pe normal route render hota hai, aur modal slot `default.tsx` (null) dikhata hai.
:::

::: quiz
@q Next 16 mein `proxy.ts` ke baare mein kaunsa statement sahi hai?
@options
- Ye `app/` folder ke andar har segment mein rakha jaata hai
- Ye sirf Edge runtime pe chalta hai
- Ye Route Handlers ko replace karta hai
- Ye `middleware.ts` ka naya naam hai, Node.js runtime pe chalta hai, aur `config.matcher` se scope hota hai
@answer 4
@explain `proxy.ts` project root (ya `src/`) mein, `export function proxy`, Node.js runtime. `middleware.ts` deprecated hai aur Edge ke liye abhi rakha gaya hai.
:::
