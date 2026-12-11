# Server vs Client Components

[App Router chapter](#/topic/react-09) mein tumne dekha ki `app/` ka har `page` aur `layout` default mein **Server Component** hai, aur interactivity ke liye `'use client'` likhna padta hai. Ye chapter us line ko gehraai se samjhata hai, kyunki App Router ke saare interview sawaal isi ke aas-paas ghoomte hain: "Client Component sirf browser mein render hota hai na?" (nahi!), "`'use client'` har file mein lagana padta hai?", "Server Component se Client Component ko function prop kyun nahi de sakte?", "Client Component ke andar Server Component kaise dikhaoge?", "hydration mismatch kya hai aur kaise theek karoge?", "secret key client bundle mein leak kaise hoti hai?". Aage: do environments ka mental model aur RSC vs SSR ka confusion, `'use client'` boundary aur module graph, kaun kya kar sakta hai (table), RSC payload kya hota hai (ek runnable toy model), boundary ke paar props ke rules, composition pattern (Server Components as `children`), Context aur providers, leaks rokna (`server-only`, `NEXT_PUBLIC_`), Server Components mein data fetching (waterfall vs parallel, `React.cache`), Suspense se streaming, server se Promise bhej ke client mein `use()`, hydration aur mismatches (asli `hydrateRoot` ke saath chala ke), bundle size, third-party components, aur Thymeleaf/SPA se comparison. Rendering strategies (SSR/SSG/ISR) [react-11](#/topic/react-11) mein aur Server Actions [react-12](#/topic/react-12) mein hain. Runnable blocks React 19.3 ke development build pe chalaye gaye hain; jo RSC mechanics sirf Next ke bundler ke andar chalte hain, unke liye humne chhote **models** banaye hain aur unhe model hi kaha hai.

## Do duniya: mental model

React Server Components (RSC) ke saath ek React tree do environments mein bant jaata hai:

| | Server Component | Client Component |
|---|---|---|
| Kahan render hota hai | Sirf server pe (build time ya request time) | Server pe (HTML ke liye, SSR) **aur** browser mein |
| Code browser mein jaata hai? | **Kabhi nahi** | Haan, JS bundle mein |
| Hydrate hota hai? | Nahi, uska output bas data hai | Haan |
| `async` component? | Haan | Nahi |
| Directive | Kuch nahi (App Router ka default) | File ke top pe `'use client'` |
| Re-render kab | Navigation / `router.refresh()` / revalidation pe server pe | State/props change pe browser mein |

Sabse bada confusion: **"Client Component = client-side rendering"**. Galat. "Client" ka matlab hai "ye component browser mein bhi chalega (interactive hoga)", ye nahi ki server pe render nahi hoga. Pehli request pe Next Client Components ka bhi HTML server pe banata hai (classic SSR), taaki user ko turant content dikhe; phir browser mein JS aake us HTML ko **hydrate** karta hai (event handlers jodta hai). Dekho, ek "client" component server pe render ho raha hai:

```tsx run
import { useState, useEffect } from 'react';
import { renderToString } from 'react-dom/server';

// In Next.js this file would start with 'use client'
function LikeButton({ initialLikes }: { initialLikes: number }) {
  const [likes, setLikes] = useState(initialLikes);
  console.log('LikeButton render, likes =', likes);
  useEffect(() => { console.log('effect: never printed on the server'); }, []);
  return <button onClick={() => setLikes(l => l + 1)}>Likes: {likes}</button>;
}

const html = renderToString(<LikeButton initialLikes={12} />);
console.log('HTML sent to the browser:', html);
console.log('onClick in the HTML?', html.includes('onClick') || html.includes('setLikes'));
```

```output
LikeButton render, likes = 12
HTML sent to the browser: <button>Likes: <!-- -->12</button>
onClick in the HTML? false
```

Teen baatein: (1) `useState` server pe bhi chala aur initial value se HTML bana, (2) `useEffect` server pe **kabhi nahi** chalta, (3) HTML mein click handler nahi hai; woh hydration ke baad JS se judta hai. (`<!-- -->` React ka marker hai jo do adjacent text nodes ko alag rakhta hai.)

Toh RSC aur SSR do **alag** cheezein hain jo saath chalti hain:

- **RSC** decide karta hai *kaunsa code kahan chalega*: Server Components ka code sirf server pe, output ek serialized tree (RSC payload).
- **SSR** decide karta hai *pehla HTML kaise banega*: Server Components ka output + Client Components ka server render milke HTML.

```text
First request to /products/7
  server:  1. run Server Components (DB queries, secrets OK)  -> RSC payload
           2. SSR: turn payload + Client Components into HTML  -> stream HTML (+ payload inline)
  browser: 3. paint HTML (user sees content, buttons not yet clickable)
           4. download JS for Client Components only
           5. hydrate: attach handlers, now interactive

Later client-side navigation to /products/8 (<Link>)
  server:  run Server Components for the changed segments      -> RSC payload only (no HTML)
  browser: React merges the payload into the current tree; layouts and client state stay
```

::: interview
"Server Components aur SSR mein kya farak hai?" Short answer: SSR ek **rendering technique** hai (React tree ko HTML string banana, pehle load ke liye), jo Pages Router mein bhi tha. Server Components ek **component type** hai jiska code sirf server pe chalta hai aur kabhi bundle nahi hota; uska output HTML nahi, ek serialized React tree hai jo navigation pe bhi aata hai. App Router dono use karta hai: RSC se tree, SSR se pehla HTML.
:::

## `'use client'`: ek boundary, label nahi

`'use client'` file ki **pehli line** pe likha jaata hai (imports se bhi pehle) aur kehta hai: "ye module aur jo kuch ye import karta hai, sab client bundle mein jaayega". Ye ek **entry point** hai server se client ki duniya mein. Har client file pe lagana zaroori nahi: boundary ke neeche import hue modules apne aap client ban jaate hain.

```mermaid
flowchart TD
  L["app/layout.tsx (server)"] --> P["app/products/page.tsx (server)"]
  P --> R["reviews.tsx (server)"]
  P --> B["add-to-cart.tsx: 'use client'"]
  B --> Q["quantity-picker.tsx (client, via import)"]
  B --> F["lib/format.ts (bundled for client)"]
  P --> F2["lib/format.ts (also used on server)"]
```

```tsx
// app/products/[id]/add-to-cart.tsx
'use client';

import { useState } from 'react';

export function AddToCart({ productId, price }: { productId: number; price: number }) {
  const [qty, setQty] = useState(1);
  return (
    <div>
      <button onClick={() => setQty(q => Math.max(1, q - 1))}>-</button>
      <span>{qty}</span>
      <button onClick={() => setQty(q => q + 1)}>+</button>
      <button onClick={() => console.log('add', productId, qty)}>Add for Rs {price * qty}</button>
    </div>
  );
}
```

```tsx nocheck
// app/products/[id]/page.tsx  (Server Component: no directive)
import { AddToCart } from './add-to-cart';
import { db } from '@/lib/db';

export default async function ProductPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const product = await db.product.findUnique({ where: { id: Number(id) } });
  if (!product) return <p>Not found</p>;
  return (
    <article>
      <h1>{product.name}</h1>
      <p>{product.description}</p>
      <AddToCart productId={product.id} price={product.price} />
    </article>
  );
}
```

Rules jo isse nikalte hain:

- Server Component, Client Component ko **import aur render** kar sakta hai (upar jaisa).
- Client Component, Server Component ko **import nahi** kar sakta. Kiya toh woh file client module ban jaayegi (agar usme DB ya `async` component hai toh error). Server UI client ke andar dikhani hai toh `children`/props se bhejo (composition pattern, aage).
- `'use client'` sirf modules ke liye boundary hai. Ek baar boundary ke andar aa gaye toh neeche sab client.
- `'use server'` iska ulta **nahi** hai. `'use server'` Server Functions (Server Actions) mark karta hai, yaani aise functions jo client se call ho sakein ([react-12](#/topic/react-12)). Server Component banane ke liye koi directive nahi chahiye; default hi server hai.

## Kaun kya kar sakta hai

| Kaam | Server Component | Client Component |
|---|---|---|
| `async/await` se data (DB, ORM, internal service) | Haan, seedha | Nahi (async component nahi); `use(promise)` ya TanStack Query |
| Secrets (API keys, DB password) | Haan | **Nahi**, bundle public hai |
| Heavy libraries (markdown, syntax highlight) bina bundle cost | Haan | Bundle mein jaayengi |
| `useState`, `useReducer`, `useEffect`, `useRef` | Nahi | Haan |
| Event handlers (`onClick`, `onChange`) | Nahi | Haan |
| Browser APIs (`window`, `localStorage`, `IntersectionObserver`) | Nahi | Haan (effects/handlers mein) |
| Context padhna (`useContext`, `use(Context)`) | Nahi | Haan |
| Context provider banana | Nahi (`createContext` client-side) | Haan |
| Custom hooks jo state/effects use karein | Nahi | Haan |
| `cookies()`, `headers()` (`next/headers`) | Haan | Nahi |
| `metadata` / `generateMetadata` export | Haan | Nahi |

Request ki cheezein (cookies, headers) Server Component seedha padh sakta hai; Next 16 mein ye functions Promise dete hain:

```tsx
// app/components/delivery-banner.tsx  (Server Component)
import { cookies, headers } from 'next/headers';

export async function DeliveryBanner() {
  const city = (await cookies()).get('city')?.value ?? 'your city';
  const lang = (await headers()).get('accept-language')?.split(',')[0] ?? 'en';
  return <p>Delivering to {city} (language: {lang})</p>;
}
```

Simple rule of thumb: **default server, aur sirf us leaf ko client banao jise state, effects, event handlers ya browser APIs chahiye.**

## RSC payload: server kya bhejta hai

Server Components ka output HTML nahi, ek **serialized React tree** hai, jise RSC payload (React ke andar "Flight" format) kehte hain. Usme hota hai:

- Server Components ka **rendered result** (unka code nahi): `<h1>`, `<p>`, text.
- Client Components ki jagah ek **reference** (kaunsa module, kaunsa export) aur unke **props**.
- Suspense boundaries ke liye placeholders, jo data aane pe stream mein bhare jaate hain.

Browser mein React payload padhta hai, references ke liye client modules load karta hai aur DOM update karta hai. Asli format internal hai aur badalta rehta hai, toh neeche ek chhota **toy model** hai jo sirf idea dikhata hai:

```js run module
// A MODEL of the RSC idea (React's real wire format is different and internal)
const CLIENT_REF = Symbol.for('model.client.reference');
// On the server, importing a 'use client' module gives a reference, not the component code
const clientRef = (id, name) => ({ $$typeof: CLIENT_REF, id, name });
const h = (type, props, ...children) => ({ type, props: { ...props, children } });

// ---- server-only world ----
const db = { 7: { name: 'Cotton kurta', price: 999, costPrice: 410 } };   // costPrice is a secret
const AddToCart = clientRef('app/products/add-to-cart.tsx', 'default');

async function ProductPage({ id }) {                       // Server Component: async, reads the DB
  const p = db[id];
  return h('main', null,
    h('h1', null, p.name),
    h('p', null, `Rs ${p.price}`),
    h(AddToCart, { productId: id, price: p.price }));
}

function checkProps(props) {
  for (const [k, v] of Object.entries(props)) {
    if (typeof v === 'function') throw new Error(`prop "${k}" is a function: it cannot cross to a Client Component`);
  }
}

async function toPayload(node) {
  if (node === null || typeof node !== 'object') return node;          // text, numbers
  if (Array.isArray(node)) return Promise.all(node.map(toPayload));
  const { type, props } = node;
  if (typeof type === 'function') return toPayload(await type(props)); // run the Server Component
  const { children, ...rest } = props;
  const kids = await toPayload(children.length === 1 ? children[0] : children);
  if (type.$$typeof === CLIENT_REF) {
    checkProps(rest);
    return { client: `${type.id}#${type.name}`, props: rest };          // a hole for the browser to fill
  }
  return { tag: type, ...(kids === undefined || (Array.isArray(kids) && !kids.length) ? {} : { kids }) };
}

const payload = await toPayload(h(ProductPage, { id: 7 }));
const wire = JSON.stringify(payload);
console.log(wire);
console.log('contains "ProductPage"?', wire.includes('ProductPage'), '| contains costPrice?', wire.includes('costPrice'));

// ---- browser world: only client modules are in the bundle ----
const clientModules = {
  'app/products/add-to-cart.tsx#default': ({ productId }) => `<button data-product="${productId}">Add to cart</button>`,
};
function toHtml(n) {
  if (n === null || typeof n !== 'object') return String(n ?? '');
  if (Array.isArray(n)) return n.map(toHtml).join('');
  if (n.client) return clientModules[n.client](n.props);
  return `<${n.tag}>${toHtml(n.kids)}</${n.tag}>`;
}
console.log(toHtml(JSON.parse(wire)));

// A function prop cannot be serialized
try {
  await toPayload(h(AddToCart, { productId: 7, onAdded: () => console.log('added') }));
} catch (e) {
  console.log('payload error:', e.message);
}
```

```output
{"tag":"main","kids":[{"tag":"h1","kids":"Cotton kurta"},{"tag":"p","kids":"Rs 999"},{"client":"app/products/add-to-cart.tsx#default","props":{"productId":7,"price":999}}]}
contains "ProductPage"? false | contains costPrice? false
<main><h1>Cotton kurta</h1><p>Rs 999</p><button data-product="7">Add to cart</button></main>
payload error: prop "onAdded" is a function: it cannot cross to a Client Component
```

Model se jo seekhna hai:

1. `ProductPage` ka code aur `db` payload mein nahi hain, sirf unka output hai. Isiliye Server Component mein DB query likhna safe hai.
2. `costPrice` leak nahi hua kyunki humne use render nahi kiya aur props mein nahi bheja. Ulta bhi sach hai: jo field tum Client Component ko prop mein doge, woh payload mein (yaani public) chali jaayegi, chahe UI mein dikhao ya nahi.
3. Client Component ek "hole" hai: module ka naam + props. Browser apne bundle se component nikaal ke bharta hai. (Asli SSR mein ye hole server pe bhi bhara jaata hai taaki pehla HTML poora ho.)
4. Function prop serialize nahi ho sakta (aage detail).

Next pehli request pe ye payload HTML ke saath inline scripts mein bhi bhejta hai (hydration ke liye), aur client-side navigation pe **sirf payload** fetch karta hai. DevTools ke Network tab mein navigation pe `?_rsc=...` wali requests yahi hain.

## Boundary ke paar props: serializable hone chahiye

Server Component se Client Component ko jo props jaate hain, woh payload mein serialize hote hain. React docs ke hisaab se (exact list React version ke saath badal sakti hai):

| Chal jaata hai | Nahi chalta |
|---|---|
| string, number, bigint, boolean, `null`, `undefined` | Normal functions (event handlers, callbacks) |
| Plain objects aur arrays (andar bhi serializable values) | Class instances (custom classes, ORM entities ke methods) |
| `Date`, `Map`, `Set`, typed arrays, `ArrayBuffer` | Null-prototype objects |
| `Symbol.for('x')` jaise globally registered symbols | `Symbol('x')` (unregistered) |
| JSX elements (Server ya Client Components) | DOM events, DOM nodes |
| Promises (client mein `use()` se padho) | |
| Server Functions (`'use server'` wale) | |

Function kyun nahi? Function ek closure hai jo server ki memory mein rehta hai; use network pe bhejne ka koi matlab nahi. Kiya toh React ka error kuch is tarah ka hota hai: functions Client Components ko seedha pass nahi kar sakte jab tak unhe `"use server"` se expose na karo. Do sahi raaste:

- Handler **client side** pe likho (Client Component ke andar).
- Server pe kuch karwana hai (DB update) toh **Server Function/Action** pass karo; woh ek reference ban ke jaata hai aur call hone pe server pe POST hota hai ([react-12](#/topic/react-12)).

::: warn
ORM entity (JPA entity jaisa object, jisme methods aur lazy relations hon) seedha prop mat bhejo. Ek chhota DTO banao jisme sirf UI ke fields hon. Ye wahi lesson hai jo Spring mein entity ko seedha JSON mein expose na karne ka hai: serialization fail ho sakta hai, aur `passwordHash`, `costPrice` jaise fields public ho jaate hain.
:::

## Composition: Server Components as `children`

Client Component Server Component ko **import** nahi kar sakta, par use **prop** ki tarah (aksar `children`) le sakta hai. Kyunki JSX element serializable hai: server pehle Server Component render karta hai aur uska result Client Component ke `children` slot mein payload ke andar bhar deta hai. Client Component ko pata bhi nahi ki `children` kahan se aaye.

Classic use: ek interactive shell (drawer, tabs, accordion, modal) jiske andar heavy server-rendered content ho.

```tsx
// app/products/filter-drawer.tsx
'use client';

import { useState, type ReactNode } from 'react';

export function FilterDrawer({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <aside>
      <button onClick={() => setOpen(o => !o)}>{open ? 'Hide filters' : 'Show filters'}</button>
      {open && <p>price, size, colour</p>}
      {children}
    </aside>
  );
}
```

```tsx nocheck
// app/products/page.tsx  (Server Component)
import { FilterDrawer } from './filter-drawer';
import { ProductList } from './product-list';   // a Server Component that queries the DB

export default function ProductsPage() {
  return (
    <FilterDrawer>
      <ProductList />   {/* rendered on the server, passed in as children */}
    </FilterDrawer>
  );
}
```

Ek bonus fayda bhi hai jo plain React mein bhi sach hai: drawer ka state badalne pe `children` **dobara render nahi** hote, kyunki `children` element parent (page) ne banaya tha aur woh same reference hai ([react-04](#/topic/react-04)). Ye chalake dekho:

```tsx run dom
import { useState, type ReactNode } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

let productListRenders = 0;
// Imagine this is a Server Component (heavy, data-driven, no interactivity)
function ProductList() {
  productListRenders++;
  return <ul><li>Kurta</li><li>Saree</li></ul>;
}

// 'use client' in a real app: only the drawer toggle needs state
function FilterDrawer({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <aside>
      <button onClick={() => setOpen(o => !o)}>{open ? 'Hide filters' : 'Show filters'}</button>
      {open && <p>price, size, colour</p>}
      {children}
    </aside>
  );
}

render(<FilterDrawer><ProductList /></FilterDrawer>);
const user = userEvent.setup();
await user.click(screen.getByRole('button'));
await user.click(screen.getByRole('button'));
await user.click(screen.getByRole('button'));
console.log('drawer toggled 3 times, button now says:', screen.getByRole('button').textContent);
console.log('ProductList renders:', productListRenders);
```

```output
drawer toggled 3 times, button now says: Hide filters
ProductList renders: 1
```

RSC mein to ye aur bhi strong hai: `ProductList` browser mein kabhi render hi nahi hota (uska code bundle mein hai hi nahi); drawer toggle sirf client state hai.

### Client boundaries chhote rakho

Galat pattern: poore page ya layout ke top pe `'use client'`, sirf ek search box ke liye. Isse woh file aur jo kuch woh import karti hai (header, nav, footer, unki libraries) sab client bundle mein, aur us file ka data fetching wapas `useEffect` mein. (Jo pages layout ko `children` ki tarah milte hain woh phir bhi server rehte hain, kyunki Next unhe compose karta hai, import nahi.) Sahi pattern: interactive **leaf** ko client banao.

```text
Bad:  layout.tsx 'use client'  -> header, nav, footer, search and their libraries ship as client JS;
                                 the layout cannot be async or read cookies/DB directly
Good: layout.tsx (server)
        header (server)
          logo, nav links (server)
          <SearchBox />  'use client'   <- only this ships JS
        {children}
        footer (server)
```

## Context aur Server Components

Server Components mein Context **nahi** chalta: na `createContext`, na `useContext`. Wajah: Context render ke dauraan parent se child tak value pahunchata hai aur re-render trigger karta hai; Server Components ka koi re-render/state model nahi. Theme, auth user, cart jaise providers isliye **Client Components** hote hain aur upar wale composition pattern se Server Components ko `children` ki tarah wrap karte hain.

```tsx
// app/theme-provider.tsx
'use client';

import { createContext, useContext, useState, type ReactNode } from 'react';

type Theme = 'light' | 'dark';
const ThemeContext = createContext<{ theme: Theme; toggle: () => void } | null>(null);

export function ThemeProvider({ initial, children }: { initial: Theme; children: ReactNode }) {
  const [theme, setTheme] = useState<Theme>(initial);
  const toggle = () => setTheme(t => (t === 'light' ? 'dark' : 'light'));
  return <ThemeContext value={{ theme, toggle }}>{children}</ThemeContext>;   // React 19: <Context> as provider
}

export function useTheme() {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be used inside <ThemeProvider>');
  return ctx;
}
```

```tsx nocheck
// app/layout.tsx  (Server Component)
import { cookies } from 'next/headers';
import { ThemeProvider } from './theme-provider';

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const theme = (await cookies()).get('theme')?.value === 'dark' ? 'dark' : 'light';
  return (
    <html lang="en" className={theme}>
      <body>
        <ThemeProvider initial={theme}>{children}</ThemeProvider>
      </body>
    </html>
  );
}
```

Dhyaan do:

- Provider ke andar `children` ab bhi **Server Components** reh sakte hain. Provider sirf ek client boundary hai, uske neeche ke sab components client nahi ban jaate (kyunki woh import se nahi, `children` se aaye).
- Providers ko jitna neeche ho sake utna rakho. `<html>` ke paas rakhoge toh Next ke liye static parts optimise karna mushkil hota hai.
- Server side pe "har jagah current user" chahiye toh Context nahi, ek `cache()` wala function (`getCurrentUser()`) banao aur jahan chahiye wahan call karo; ek request mein ek hi baar chalega (aage dekhenge). Spring mein ye request-scoped bean jaisa hai, DI ki jagah function call.

## Leaks rokna: `server-only`, `client-only`, env vars

### `server-only`

Agar koi Client Component galti se DB wala module import kar le, toh woh module client bundle mein chala jaayega (secrets ke saath, ya runtime pe crash). `server-only` package isko **build error** bana deta hai:

```ts
// lib/pricing.ts
import 'server-only';

export async function getCostPrice(productId: number): Promise<number> {
  const key = process.env.PRICING_API_KEY;              // secret: must never reach the browser
  const res = await fetch(`https://pricing.internal.example/cost/${productId}`, {
    headers: { Authorization: `Bearer ${key}` },
  });
  const body = (await res.json()) as { cost: number };
  return body.cost;
}
```

Ab koi `'use client'` file (ya uska koi import) `lib/pricing.ts` import kare toh `next build` fail ho jaata hai, ek message ke saath ki ye module sirf Server Component mein chal sakta hai. Ulta, `import 'client-only'` browser-only modules (jo `window` chhoote hain) ko server pe import hone se rokta hai. Next.js ye dono packages samajhta hai; data access layer (`lib/db.ts`, `lib/auth.ts`) mein `server-only` lagana achhi aadat hai.

### Environment variables

| Variable | Server Component / Route Handler | Client Component |
|---|---|---|
| `DATABASE_URL`, `PRICING_API_KEY` | `process.env.X` se milta hai | Client bundle mein nahi pahunchta (value nahi milegi) |
| `NEXT_PUBLIC_API_BASE` | Milta hai | **Build time pe bundle mein inline** ho jaata hai, sabko dikhta hai |

```tsx
// app/components/support-chat.tsx
'use client';

export function SupportChatLink() {
  // Inlined at build time: changing the env var later needs a rebuild
  const base = process.env.NEXT_PUBLIC_SUPPORT_URL ?? 'https://support.example.com';
  return <a href={`${base}/chat`}>Chat with us</a>;
}
```

Do traps: (1) `NEXT_PUBLIC_` mein kabhi secret mat daalo, woh JS file mein plain text hai. (2) `NEXT_PUBLIC_` values **build time** pe freeze hoti hain; ek Docker image ko dev/staging/prod mein alag values ke saath chalana hai toh public config ko server pe padh ke props se bhejo, ya runtime config endpoint banao.

## Server Components mein data fetching

Server Component `async` ho sakta hai aur seedha DB/service call kar sakta hai: na `useEffect`, na loading state ka boilerplate, na alag API endpoint.

```tsx
// app/dashboard/page.tsx
import type { Metadata } from 'next';

export const metadata: Metadata = { title: 'Dashboard' };   // metadata exports work only in Server Components

type User = { name: string };
type Order = { id: number; total: number };

async function getUser(): Promise<User> { return { name: 'Asha' }; }               // stands in for DB calls
async function getOrders(): Promise<Order[]> { return [{ id: 1, total: 999 }]; }
async function getOffers(): Promise<string[]> { return ['10% off on rice']; }

export default async function DashboardPage() {
  // Independent queries: start all three together, then wait
  const [user, orders, offers] = await Promise.all([getUser(), getOrders(), getOffers()]);
  return (
    <section>
      <h1>Hi {user.name}</h1>
      <p>{orders.length} orders</p>
      <ul>{offers.map(o => <li key={o}>{o}</li>)}</ul>
    </section>
  );
}
```

### Waterfall vs parallel

Server pe bhi waterfall ban sakta hai: har `await` agle query ko rok deta hai, chahe woh independent ho. Ye JPA ke N+1 jaisa smell hai: kaam sahi, latency jud-jud ke badhti hai.

```js run module
// Fake data layer: each call takes a different time and logs start/end
const sleep = ms => new Promise(r => setTimeout(r, ms));
let log = [];
async function query(name, ms) { log.push(`start ${name}`); await sleep(ms); log.push(`end ${name}`); return name; }

// Waterfall: each await blocks the next query, even though they are independent
async function DashboardWaterfall() {
  const user = await query('user', 30);
  const orders = await query('orders', 20);
  const offers = await query('offers', 10);
  return [user, orders, offers];
}
// Parallel: start all three, then wait for all
async function DashboardParallel() {
  const [user, orders, offers] = await Promise.all([query('user', 30), query('orders', 20), query('offers', 10)]);
  return [user, orders, offers];
}
await DashboardWaterfall();
console.log('waterfall:', log.join(' -> '));
log = [];
await DashboardParallel();
console.log('parallel :', log.join(' -> '));
```

```output
waterfall: start user -> end user -> start orders -> end orders -> start offers -> end offers
parallel : start user -> start orders -> start offers -> end offers -> end orders -> end user
```

Waterfall mein total time 30 + 20 + 10 = 60 ms, parallel mein max = 30 ms. Asli dependency ho (orders ke liye pehle `user.id` chahiye) toh sequential theek hai. Ek aur hidden waterfall: **parent-child**. Parent Server Component `await` karke phir child render kare, aur child apna `await` kare, toh child ki query parent ke baad hi shuru hoti hai. Fix: dono queries parent mein ek saath shuru karo, ya slow wale ko `<Suspense>` mein daal ke stream karo (aage). `Promise.all` vs `allSettled` ka farak [js-07](#/topic/js-07) mein.

### `React.cache`: ek request mein dedupe

Ek page ke kai components (layout, page, `generateMetadata`, sidebar) ko same data chahiye, jaise current user. Props drilling ki jagah har component khud `getUser()` call kare, aur `React.cache` ensure kare ki **ek request ke andar** DB sirf ek baar hit ho.

```ts
// lib/user.ts
import 'server-only';
import { cache } from 'react';

export const getCurrentUser = cache(async (sessionId: string) => {
  console.log('DB query for', sessionId);       // runs once per request per sessionId
  return { id: 1, name: 'Asha' };
});
```

Do important baatein. Pehli: `cache` sirf **Server Components** ke liye hai. React ke normal (client) build mein ye bas function ko as-is chala deta hai, koi caching nahi:

```tsx run
import { cache } from 'react';

let calls = 0;
const getUser = cache(async (id: string) => { calls++; return { id }; });
await getUser('1');
await getUser('1');
console.log('calls outside a Server Components environment:', calls);
```

```output
calls outside a Server Components environment: 2
```

Doosri: server pe bhi cache **har request ke saath naya** hota hai (request khatam, cache khatam). Ye cross-request cache nahi hai (woh `'use cache'` hai, [react-13](#/topic/react-13)). Neeche ek **model** hai jo `AsyncLocalStorage` se per-request store banake yahi behaviour dikhata hai:

```js run module
// A MODEL of React.cache on the server: memoize per request, forget after the request
import { AsyncLocalStorage } from 'node:async_hooks';
const requestStore = new AsyncLocalStorage();

function cache(fn) {
  return (...args) => {
    const store = requestStore.getStore();
    if (!store) return fn(...args);                    // outside a request: no caching
    let perFn = store.get(fn);
    if (!perFn) store.set(fn, (perFn = new Map()));
    const key = JSON.stringify(args);
    if (!perFn.has(key)) perFn.set(key, fn(...args));  // store the promise, so parallel callers share it
    return perFn.get(key);
  };
}

let dbCalls = 0;
const getUser = cache(async id => { dbCalls++; return { id, name: 'Asha' }; });

// Three Server Components of one page all need the user
const Header = async () => `header:${(await getUser(1)).name}`;
const Sidebar = async () => `sidebar:${(await getUser(1)).name}`;
const Page = async () => `page:${(await getUser(1)).name}`;

async function handleRequest(n) {
  return requestStore.run(new Map(), async () => {
    const html = await Promise.all([Header(), Sidebar(), Page()]);
    console.log(`request ${n}: ${html.join(' ')} | db calls so far: ${dbCalls}`);
  });
}
await handleRequest(1);
await handleRequest(2);
```

```output
request 1: header:Asha sidebar:Asha page:Asha | db calls so far: 1
request 2: header:Asha sidebar:Asha page:Asha | db calls so far: 2
```

Har request mein teen components ne user maanga, DB ek hi baar gaya; doosri request ne fresh query ki. Model mein promise store hota hai (value nahi), isliye parallel callers bhi ek hi query share karte hain. Next mein `fetch` ke GET calls bhi ek render pass ke andar isi tarah memoize hote hain; DB/ORM calls ke liye `cache()` khud lagao. Spring analogy: request-scoped bean / Hibernate first-level cache (ek session ke andar same entity dobara DB se nahi aati).

## Suspense se streaming

Server Component slow query pe `await` kare toh poora page us query ka intezaar karega. Usse `<Suspense>` mein daal do toh server pehle baaki page + fallback bhej deta hai, aur data aane pe usi HTTP response mein content stream kar deta hai. Ye React ka streaming SSR hai; neeche plain `react-dom/server` ke saath chala ke chunks dekhte hain (Next andar yahi mechanism RSC ke saath use karta hai):

```tsx run
import { Suspense, use } from 'react';
import { renderToReadableStream } from 'react-dom/server';

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
const reviewsPromise = sleep(50).then(() => ['soft fabric', 'true to size']);

function Reviews() {
  const reviews = use(reviewsPromise);
  return <ul>{reviews.map(r => <li key={r}>{r}</li>)}</ul>;
}
function Page() {
  return (
    <main>
      <h1>Cotton kurta</h1>
      <Suspense fallback={<p>loading reviews...</p>}>
        <Reviews />
      </Suspense>
    </main>
  );
}

const stream = await renderToReadableStream(<Page />);
const reader = stream.getReader();
const decoder = new TextDecoder();
let n = 0;
for (;;) {
  const { done, value } = await reader.read();
  if (done) break;
  const html = decoder.decode(value);
  const [markup] = html.split('<script>');                       // hide React's inline runtime script
  console.log(`chunk ${++n}: ${markup}${html.includes('<script>') ? ' + <script>' : ''}`);
}
```

```output
chunk 1: <main><h1>Cotton kurta</h1><!--$?--><template id="B:0"></template><p>loading reviews...</p><!--/$--></main> + <script>
chunk 2: <div hidden id="S:0"><ul><li>soft fabric</li><li>true to size</li></ul></div> + <script>
```

Chunk 1 mein heading turant aa gayi, reviews ki jagah fallback aur ek placeholder (`B:0`). Chunk 2 mein reviews ek hidden `div` (`S:0`) mein aaye, aur saath ki inline script unhe placeholder ki jagah swap kar deti hai. Connection ek hi hai, bas response khatam hone mein waqt lagta hai. Next mein `loading.tsx` ya apna `<Suspense>` yahi karta hai; TTFB aur FCP achhe, slow widget baaki page ko nahi rokta. Rendering strategies ki depth [react-11](#/topic/react-11) mein, Suspense basics [react-05](#/topic/react-05) mein.

## Server se Promise bhejo, client mein `use()`

Ek aur pattern: Server Component query **shuru** kare par `await` na kare, aur Promise ko prop ki tarah Client Component ko de de. Client Component `use(promise)` se padhta hai aur `<Suspense>` fallback dikhata hai. Fayda: query jaldi shuru ho jaati hai (server pe), page ka shell block nahi hota, aur data ek interactive component ke andar milta hai (jaise reviews jinhe user sort/filter kare).

```tsx
// app/products/[id]/reviews.tsx
'use client';

import { use, useState } from 'react';

export function Reviews({ reviewsPromise }: { reviewsPromise: Promise<string[]> }) {
  const reviews = use(reviewsPromise);                      // suspends until the server resolves it
  const [newestFirst, setNewestFirst] = useState(true);
  const list = newestFirst ? reviews : [...reviews].reverse();
  return (
    <section>
      <button onClick={() => setNewestFirst(v => !v)}>Sort</button>
      <ul>{list.map(r => <li key={r}>{r}</li>)}</ul>
    </section>
  );
}
```

```tsx nocheck
// app/products/[id]/page.tsx  (Server Component)
import { Suspense } from 'react';
import { Reviews } from './reviews';
import { getProduct, getReviews } from '@/lib/catalog';

export default async function ProductPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const reviewsPromise = getReviews(id);        // started, NOT awaited
  const product = await getProduct(id);         // the main content is awaited
  return (
    <article>
      <h1>{product.name}</h1>
      <Suspense fallback={<p>loading reviews...</p>}>
        <Reviews reviewsPromise={reviewsPromise} />
      </Suspense>
    </article>
  );
}
```

Client side ka behaviour plain React mein chala ke dekh sakte hain (yahan "server" ka kaam ek promise kar raha hai jise hum baad mein resolve karte hain):

```tsx run dom
import { Suspense, use, act } from 'react';
import { createRoot } from 'react-dom/client';

// Client Component: reads a promise that the server started
function Reviews({ reviewsPromise }: { reviewsPromise: Promise<string[]> }) {
  const reviews = use(reviewsPromise);
  return <ul>{reviews.map(r => <li key={r}>{r}</li>)}</ul>;
}

// Stand-in for the server page: start the query, do not await it, pass the promise down
let finishQuery!: (rows: string[]) => void;
const reviewsPromise = new Promise<string[]>(res => { finishQuery = res; });

const container = document.createElement('div');
const root = createRoot(container);
await act(async () => root.render(
  <main>
    <h1>Cotton kurta</h1>
    <Suspense fallback={<p>loading reviews...</p>}>
      <Reviews reviewsPromise={reviewsPromise} />
    </Suspense>
  </main>
));
console.log('before:', container.innerHTML);
await act(async () => finishQuery(['soft fabric', 'true to size']));
console.log('after: ', container.innerHTML);
```

```output
before: <main><h1>Cotton kurta</h1><p>loading reviews...</p></main>
after:  <main><h1>Cotton kurta</h1><ul><li>soft fabric</li><li>true to size</li></ul></main>
```

Ek rule: Client Component ke andar **render ke dauraan naya promise mat banao** (`use(fetch(...))`), har render pe naya promise banega aur component baar-baar suspend hoga. Promise server se aaye, ya kisi cache/library (TanStack Query) se stable mile ([react-08](#/topic/react-08)).

## Hydration aur hydration mismatches

**Hydration** = browser mein React server ke HTML ko "apna" banata hai: wahi component tree browser mein render karta hai, existing DOM nodes ko reuse karta hai aur event handlers jodta hai. Iski shart: browser ka **pehla render server ke HTML jaisa hi** ho. Farak aaya toh **hydration mismatch**: React 19 us hisse ko (nearest Suspense boundary tak, boundary na ho toh root tak) phenk ke client pe naya render karta hai, aur `onRecoverableError` se report karta hai (dev mein console error).

Neeche asli `renderToString` + `hydrateRoot` ke saath paanch cases chalaye hain. `clock()` woh value hai jo server aur browser pe alag aati hai (jaise `new Date().toLocaleTimeString()` ya `typeof window` wala branch):

```tsx run dom
import { Suspense, act, useEffect, useState, type ReactNode } from 'react';
import { renderToString } from 'react-dom/server';
import { hydrateRoot } from 'react-dom/client';

// Stands in for new Date().toLocaleTimeString() / typeof window checks: differs between server and browser
let where: 'server' | 'browser' = 'server';
const clock = () => (where === 'server' ? '10:00:00' : '10:00:03');

const Plain = () => <span>{clock()}</span>;
const Suppressed = () => <span suppressHydrationWarning>{clock()}</span>;
function AfterMount() {
  const [time, setTime] = useState<string | null>(null);
  useEffect(() => setTime(clock()), []);        // runs only in the browser, after hydration
  return <span>{time ?? '--:--:--'}</span>;
}
const BadNesting = () => <p>Total <div>42</div></p>;   // the HTML parser moves <div> out of <p>

async function hydrate(label: string, widget: ReactNode, withBoundary: boolean) {
  const App = () => (
    <main>
      <button>Pay</button>
      {withBoundary ? <Suspense fallback={null}>{widget}</Suspense> : widget}
    </main>
  );
  where = 'server';
  const container = document.createElement('div');
  container.innerHTML = renderToString(<App />);
  const serverButton = container.querySelector('button');
  where = 'browser';
  const errors: string[] = [];
  await act(async () => {
    hydrateRoot(container, <App />, { onRecoverableError: e => errors.push((e as Error).message.split('.')[0]) });
  });
  console.log(`${label}`);
  console.log(`   error: ${errors[0] ?? 'none'}`);
  console.log(`   text: "${container.textContent}" | server <button> reused: ${container.querySelector('button') === serverButton}`);
}

await hydrate('1. time text, no Suspense', <Plain />, false);
await hydrate('2. time text, inside Suspense', <Plain />, true);
await hydrate('3. suppressHydrationWarning', <Suppressed />, true);
await hydrate('4. set the value in useEffect', <AfterMount />, true);
await hydrate('5. <div> inside <p>', <BadNesting />, true);
```

```output
1. time text, no Suspense
   error: Hydration failed because the server rendered text didn't match the client
   text: "Pay10:00:03" | server <button> reused: false
2. time text, inside Suspense
   error: Hydration failed because the server rendered text didn't match the client
   text: "Pay10:00:03" | server <button> reused: true
3. suppressHydrationWarning
   error: none
   text: "Pay10:00:00" | server <button> reused: true
4. set the value in useEffect
   error: none
   text: "Pay10:00:03" | server <button> reused: true
5. <div> inside <p>
   error: Hydration failed because the server rendered HTML didn't match the client
   text: "PayTotal 42" | server <button> reused: true
```

Har case padho:

1. **Bina boundary ke mismatch**: React ne poora root client pe dobara banaya. Server ka `<button>` node phenk diya gaya (`reused: false`): SSR ka fayda gaya, focus/scroll jump ho sakta hai, aur kaam double.
2. **Suspense ke andar mismatch**: sirf woh boundary dobara bani; Pay button wahi server wala node raha.
3. **`suppressHydrationWarning`**: error chup ho gaya, par text **server wala (`10:00:00`) hi reh gaya**. Ye fix nahi, sirf "mujhe pata hai, ignore karo" hai. Ye sirf usi element ke text/attributes pe, ek level tak kaam karta hai. Sahi use: timestamps jahan thoda farak chalta hai, ya `<html>` pe jab theme script/browser extension class badal de.
4. **`useEffect` mein value set karna**: server aur browser ka pehla render same (`--:--:--`), hydration ke baad effect asli value daalta hai. Ye standard fix hai; cost: ek extra render aur thodi der placeholder.
5. **Invalid HTML nesting**: `<p>` ke andar `<div>` HTML mein allowed nahi, toh browser ka parser DOM ko alag shape deta hai aur React ko expected tree nahi milta. Dev mein React stderr pe "In HTML, `<div>` cannot be a descendant of `<p>`" warning bhi deta hai. Same issue `<a>` ke andar `<a>`, `<table>` bina `<tbody>`, ya `<button>` ke andar `<button>` se.

| Mismatch ka cause | Fix |
|---|---|
| `Date.now()`, `new Date()`, `toLocaleString()` (server ka timezone/locale alag) | Server pe fixed format/timezone, ya `useEffect` ke baad client value |
| `Math.random()`, `crypto.randomUUID()` render mein | Stable IDs ke liye `useId()`, random value effect mein |
| `typeof window !== 'undefined'` / `localStorage` render mein branch | `useEffect` ke baad padho, ya `useSyncExternalStore` with `getServerSnapshot` |
| Invalid HTML nesting | Markup theek karo |
| Browser extensions / third-party scripts DOM badal dein | `suppressHydrationWarning` (aksar `<html>`/`<body>` pe), ya ignore |
| Server aur client pe alag data (cache stale) | Same data server se prop mein bhejo |

### `browser()`: subtree ko server pe skip karna (React 19.3)

Kabhi poora widget hi browser-only hota hai (canvas chart, `window` size wala badge, map). React 19.3 ne `react-dom` se `browser()` introduce kiya hai: `use(browser())` likhne se server us subtree ko render nahi karta, nearest `<Suspense>` ka fallback bhejta hai, aur browser hydration ke time asli content render karta hai, bina mismatch error ke. Release notes mein iska stable/experimental label clear nahi hai, toh production mein lagane se pehle current docs check karo. Installed React 19.3.1 pe ye aise chalta hai:

```tsx run dom
import { Suspense, use, act } from 'react';
import { browser } from 'react-dom';
import { renderToString } from 'react-dom/server';
import { hydrateRoot } from 'react-dom/client';

function ViewportBadge() {
  use(browser('reads window.innerWidth'));   // skip this subtree on the server (React 19.3)
  return <p>viewport: {window.innerWidth}px</p>;
}
function Report() {
  return (
    <main>
      <h1>Sales report</h1>
      <Suspense fallback={<p>measuring...</p>}>
        <ViewportBadge />
      </Suspense>
    </main>
  );
}

const html = renderToString(<Report />);   // a real server has no window: browser() keeps this safe
console.log('server HTML has fallback?', html.includes('measuring...'), '| has viewport text?', html.includes('viewport:'));

const container = document.createElement('div');
container.innerHTML = html;
const errors: unknown[] = [];
await act(async () => {
  hydrateRoot(container, <Report />, { onRecoverableError: e => errors.push(e) });
});
console.log('after hydration:', container.innerHTML);
console.log('recoverable errors:', errors.length);
```

```output
server HTML has fallback? true | has viewport text? false
after hydration: <main><h1>Sales report</h1><p>viewport: 1024px</p></main>
recoverable errors: 0
```

(`1024` jsdom ki default window width hai.) Pehle ye kaam `useEffect` + `mounted` flag se, ya Next ke `dynamic(() => import(...), { ssr: false })` se hota tha (wo option sirf Client Components ke andar chalta hai).

::: note
React 19.3 se Strict Mode development mein hydration ke dauraan bhi effects double-invoke karta hai (pehle sirf normal mount pe karta tha). Effects mein cleanup sahi hai toh koi farak nahi padta; agar dev mein hydration ke baad koi effect do baar chalta dikhe toh yahi wajah hai. Production pe asar nahi.
:::

## Bundle size ka asar

Server Component jo libraries import karta hai, woh **client bundle mein nahi jaati**. Markdown parser, syntax highlighter, date/currency formatting ki badi libraries, PDF/CSV parsers, SDKs: sab server pe reh sakti hain.

```text
Blog post page, all client (Pages Router style or 'use client' everywhere):
  react + react-dom + markdown parser + syntax highlighter + date library  -> all downloaded and parsed
Same page with Server Components:
  post body rendered to HTML on the server, the libraries stay on the server
  only the "Copy code" button and the like button ship JS
```

Kam JS = kam download, kam parse/compile, jaldi interactive (INP/TTI behtar, [js-11](#/topic/js-11) ke Core Web Vitals). Par Server Component zero-cost nahi: har navigation pe RSC payload aata hai, aur bahut bada serialized data (5000-row JSON prop mein) payload aur HTML dono phula deta hai. Client Component ko sirf zaroori fields bhejo.

## Third-party components aur `'use client'` wrapper

Bahut si npm libraries (carousel, charts, date pickers) hooks use karti hain par unki files mein `'use client'` nahi hota (RSC se pehle ki likhi hain). Unhe seedha Server Component mein render kiya toh error aata hai (hook Server Component mein). Fix: ek chhoti wrapper file jo boundary banaye:

```tsx nocheck
// app/ui/carousel.tsx
'use client';

// Re-export the library from a client module, so Server Components can render <Carousel />
export { Carousel } from 'acme-carousel';
```

Ab Server Component `import { Carousel } from '@/app/ui/carousel'` karke render kar sakta hai (props serializable hone chahiye). Context providers wali libraries (theme, i18n, TanStack Query ka `QueryClientProvider`) ke liye bhi yahi: ek `providers.tsx` `'use client'` file, jo root layout mein `children` wrap kare.

## Thymeleaf aur SPA se comparison

| | Spring MVC + Thymeleaf | SPA (Vite + React) | Next.js App Router (RSC) |
|---|---|---|---|
| Pehla HTML | Server pe poora | Khaali shell, JS ke baad | Server pe poora (streaming bhi) |
| Data kahan se | Controller → service → template | Browser se REST API calls | Server Components seedha service/DB |
| Interactivity | Alag JS (jQuery/Alpine) haath se jodo | Poora app React | Sirf Client Components hydrate |
| Navigation | Full page reload, saara state gaya | Client-side, state bachta hai | Client-side, payload aata hai, layouts/state bachte hain |
| JS bundle | Chhota (sirf sprinkles) | Bada (saara UI + data libs) | Sirf client parts |
| Ek language/component model | Nahi (template + JS alag) | Haan | Haan, server aur client dono React |
| Secrets | Server pe safe | Kabhi browser mein nahi rakh sakte, alag backend | Server Components mein safe |

Thymeleaf se RSC ka sabse kareebi rishta: dono server pe data padh ke UI banate hain. Farak: Thymeleaf ka output dead HTML hai, jise interactive banane ke liye alag JS duniya chahiye; RSC ka output ek React tree hai jisme Client Components ke "holes" hain, toh server aur client ek hi component model mein milte hain, aur navigation pe poora page reload nahi hota.

## Interview traps: "kya hoga?"

Pehle khud socho, phir answer padho.

### Trap 1: "client component sirf browser mein"

```tsx
// app/components/greeting.tsx
'use client';

export function Greeting() {
  const name = localStorage.getItem('name') ?? 'guest';
  return <p>Hello {name}</p>;
}
```

**Answer:** Pehli request pe Next is component ko server pe bhi render karta hai (SSR), jahan `localStorage` hai hi nahi: `ReferenceError: localStorage is not defined`, aur request error deti hai. `'use client'` ka matlab "browser mein bhi chalega" hai, "sirf browser mein" nahi. Fix: `useEffect` mein padho (pehle render pe `'guest'`), ya `useSyncExternalStore` with server snapshot, ya subtree ko browser-only banao (React 19.3 `use(browser())`, Suspense fallback ke saath).

### Trap 2: Server Component se `onClick`

```tsx nocheck
// app/products/page.tsx  (Server Component)
import { BuyButton } from './buy-button';   // a 'use client' component that accepts onBuy

export default function ProductsPage() {
  return <BuyButton onBuy={() => console.log('bought')} />;
}
```

**Answer:** Error: functions Client Components ko seedha pass nahi ho sakte (sirf `'use server'` wale Server Functions). Function server ki memory ka closure hai, serialize nahi hota. Fix: handler `BuyButton` ke andar likho, ya server pe kaam karna hai toh Server Action pass karo ([react-12](#/topic/react-12)). TypeScript ye nahi pakadta (types ke hisaab se prop function hi hai); error Next ke render ke time aata hai.

### Trap 3: Client Component ke andar Server Component import

```text
app/cart/cart-drawer.tsx    'use client'  -> import { CartItems } from './cart-items'
app/cart/cart-items.tsx     async function CartItems() { const items = await db.cart.find(...) }
```

**Answer:** `cart-items.tsx` ab client module ban gaya (import boundary ke neeche hai). Async component client pe support nahi, aur `db` client bundle mein jaane ki koshish karega: error (aur `server-only` laga ho toh build hi fail). Fix: composition. Page (server) mein `<CartDrawer><CartItems /></CartDrawer>` likho, drawer `children` render kare.

### Trap 4: `'use client'` har jagah

Team ne "safe rehne ke liye" `app/layout.tsx` ke top pe `'use client'` laga diya. Kya badlega?

**Answer:** Layout aur jo kuch woh import karta hai (header, nav, footer, unki libraries) client bundle mein chala gaya. Layout ab `async` nahi ho sakta, `cookies()`/DB seedha nahi padh sakta, aur `metadata` export nahi chalega (Client Component se `metadata` export allowed nahi). Ek common misconception: "ab poora app client hai". Nahi: pages layout ko `children` ki tarah milte hain (Next unhe compose karta hai, layout unhe import nahi karta), toh woh Server Components hi rehte hain. App chalega aur SSR bhi hoga, par bundle bada aur layout ka saara data kaam client pe. Fix: layout server rakho, sirf interactive hissa (`<SearchBox />`, `<ThemeToggle />`) chhoti client files mein.

### Trap 5: secret ka leak

```tsx
// app/components/maps.tsx
'use client';

export function StoreMap() {
  const key = process.env.NEXT_PUBLIC_MAPS_SECRET;   // "it worked only after I added NEXT_PUBLIC_"
  return <iframe title="map" src={`https://maps.example.com/embed?key=${key}`} />;
}
```

**Answer:** Key build time pe JS bundle mein plain text inline ho gayi, koi bhi DevTools se padh sakta hai. Bina prefix ke value client pe aati hi nahi thi, isliye developer ne prefix laga diya: yahi leak ka classic raasta hai. Fix: secret wala kaam server pe karo (Server Component, Route Handler, ya signed URL banake bhejo); browser keys sirf woh jo public hone ke liye bani hon (domain-restricted). `server-only` se data modules ko guard karo.

### Trap 6: `suppressHydrationWarning` = fix?

```tsx
// app/components/last-updated.tsx
'use client';

export function LastUpdated({ at }: { at: string }) {
  return <time suppressHydrationWarning>{new Date(at).toLocaleString()}</time>;
}
```

Server UTC mein, user IST mein. Screen pe kaunsa time dikhega?

**Answer:** Server wala (UTC formatted) time hi dikhta rehta hai, jab tak component kisi aur wajah se re-render na ho. `suppressHydrationWarning` sirf warning chhupata hai, text patch nahi karta (upar run ka case 3). Fix: server pe ek fixed timezone (`timeZone` option) mein format karo, ya `useEffect` ke baad user ke locale mein dikhao.

### Trap 7: Server Component mein Context

```tsx
// app/dashboard/page.tsx  (Server Component)
import { createContext } from 'react';

const UserContext = createContext<{ name: string } | null>(null);

export default function DashboardPage() {
  return (
    <UserContext value={{ name: 'Asha' }}>
      <h1>Dashboard</h1>
    </UserContext>
  );
}
```

**Answer:** Next error deta hai: `createContext` sirf Client Components mein chalta hai. Server Components React ke alag "react-server" build ke against chalte hain, jisme `createContext`, `useContext`, `useState`, `useEffect` export hi nahi hote (installed React 19.3.1 mein check kiya: `use`, `cache`, `useId`, `useMemo`, `Suspense` jaise kuch hi APIs hain). TypeScript isse nahi pakadta, ye runtime/build error hai. Provider ko `'use client'` file mein le jao aur `children` se wrap karo; server pe "shared request data" chahiye toh `cache()` wala getter use karo, Context nahi.

### Trap 8: `Math.random()` se id

```tsx
// app/components/field.tsx
'use client';

export function Field({ label }: { label: string }) {
  const id = 'f-' + Math.random().toString(36).slice(2);
  return (
    <div>
      <label htmlFor={id}>{label}</label>
      <input id={id} />
    </div>
  );
}
```

**Answer:** Server aur browser alag random number banate hain, `id`/`htmlFor` attributes mismatch: hydration error aur us boundary ka client re-render. Fix: `const id = useId();` ([react-02](#/topic/react-02)), jo server aur client pe same tree position ke liye same id deta hai.

::: card
@q Server Component aur Client Component mein basic farak?
@a Server Component sirf server pe render hota hai (build ya request time), `async` ho sakta hai, DB/secrets seedha use kar sakta hai, aur uska code kabhi browser bundle mein nahi jaata. Client Component (`'use client'`) server pe SSR ke liye bhi render hota hai aur browser mein hydrate hoke chalta hai; state, effects, event handlers, browser APIs, Context sirf yahan. App Router mein default server hai.
:::

::: card
@q Kya Client Component sirf browser mein render hota hai?
@a Nahi. Pehli request pe Next Client Components ka bhi HTML server pe banata hai (SSR), phir browser mein hydration se handlers judte hain. Isliye Client Component ke render mein `window`/`localStorage` direct use karna server pe crash karta hai. `useEffect` server pe kabhi nahi chalta, `useState` ka initial value server HTML mein jaata hai.
:::

::: card
@q RSC aur SSR mein farak kya hai?
@a SSR ek technique hai: React tree ko HTML string mein badalna, pehle load ke liye. RSC ek component type hai: code sirf server pe chalta hai aur output ek serialized React tree (RSC payload) hai, HTML nahi. App Router dono use karta hai: pehli request pe RSC payload + Client Components milke SSR HTML banate hain; baad ki navigation pe sirf payload aata hai.
:::

::: card
@q `'use client'` exactly kya karta hai?
@a File ki pehli line pe likha jaata hai aur server se client ki duniya mein ek boundary (entry point) banata hai: ye module aur iske saare imports client bundle mein jaate hain. Har client file pe lagana zaroori nahi, boundary ke neeche sab client. Ye component ko "client-only" nahi banata (SSR phir bhi hota hai). `'use server'` iska ulta nahi, woh Server Functions mark karta hai.
:::

::: card
@q RSC payload mein kya hota hai?
@a Server Components ka rendered output (elements, text), Client Components ki jagah module reference + serialized props, aur Suspense placeholders jo stream mein bharte hain. Server Components ka code ya unke imports nahi. Next pehli request pe ise HTML ke saath inline bhejta hai, aur client navigation pe sirf payload fetch karta hai (`?_rsc` requests). React ise merge karke tree update karta hai, client state bachakar.
:::

::: card
@q Server se Client Component ko kaunse props bhej sakte ho?
@a Serializable: primitives, plain objects/arrays, `Date`, `Map`, `Set`, typed arrays, registered symbols, JSX elements, Promises aur Server Functions. Nahi: normal functions/callbacks, class instances, null-prototype objects, unregistered symbols, DOM events. Aur jo bhi bhejo woh payload mein public hai, isliye entity nahi, chhota DTO bhejo.
:::

::: card
@q Client Component ke andar Server Component kaise dikhaoge?
@a Import nahi kar sakte (import kiya toh woh client module ban jaayega). Composition: Server Component (page/layout) mein `<ClientShell><ServerThing /></ClientShell>` likho, Client Component `children` (ya koi aur ReactNode prop) render kare. Server pehle `ServerThing` render karke result slot mein bhar deta hai. Providers, drawers, tabs, modals isi pattern se bante hain.
:::

::: card
@q Client boundaries chhote kyun rakhne chahiye?
@a Boundary ke neeche ke saare imports bundle mein jaate hain aur woh components server pe data/secrets use nahi kar sakte. Layout ya page ke top pe `'use client'` lagane se us file aur uske poore import tree ke liye RSC ka fayda (kam JS, server data fetching, secrets safety) khatam (`children` se aaye pages phir bhi server rehte hain). Interactive leaf (search box, button, toggle) ko client banao, baaki server.
:::

::: card
@q Server Components mein Context kyun nahi chalta, aur alternative kya hai?
@a Context render-time propagation aur re-render pe based hai, Server Components ka state/re-render model nahi, isliye `createContext`/`useContext` server pe available nahi. Providers `'use client'` components hote hain jo `children` (jo Server Components reh sakte hain) wrap karte hain, aur jitna neeche ho sake rakhe jaate hain. Server pe shared request data ke liye `cache()` wala getter (jaise `getCurrentUser()`) use karo.
:::

::: card
@q `server-only` package kya karta hai?
@a Module mein `import 'server-only'` likhne se agar koi Client Component (ya client graph ka koi module) use import kare toh build fail ho jaata hai. Isse DB access, API keys wale modules galti se client bundle mein nahi jaate. Ulta `client-only` browser-only modules ko server pe import hone se rokta hai.
:::

::: card
@q `NEXT_PUBLIC_` environment variables ke baare mein kya yaad rakhna hai?
@a Sirf `NEXT_PUBLIC_` prefix wale vars client code mein milte hain, aur woh build time pe bundle mein plain text inline hote hain: kabhi secret mat daalo, aur value badalne ke liye rebuild chahiye. Bina prefix wale sirf server pe (`process.env`) milte hain. Runtime pe alag public config chahiye toh server pe padh ke props se bhejo.
:::

::: card
@q Server Components mein data fetching ke best practices?
@a Component ko `async` banao aur seedha DB/service call karo. Independent queries `Promise.all` se parallel; parent-child waterfall se bacho (queries upar ek saath shuru karo). Slow hisse `<Suspense>` mein daal ke stream karo. Same data kai components ko chahiye toh `React.cache` se per-request dedupe. Apne hi Route Handler ko server se fetch mat karo.
:::

::: card
@q `React.cache` kya hai aur `'use cache'` se kaise alag hai?
@a `cache(fn)` Server Components mein ek request ke andar same arguments pe result (promise) memoize karta hai; request khatam, cache khatam. Client build mein ye passthrough hai. `'use cache'` (Next Cache Components) cross-request cache hai jo build/runtime pe results store karta hai aur tags/profiles se revalidate hota hai. Spring analogy: `cache` request-scoped/first-level cache jaisa, `'use cache'` `@Cacheable` jaisa.
:::

::: card
@q Server Component se Client Component ko Promise kyun bhejoge?
@a Server query shuru kare par `await` na kare, Promise prop mein de; Client Component `use(promise)` se padhe, `<Suspense>` fallback ke saath. Query jaldi shuru hoti hai, shell block nahi hota, aur data interactive component ko milta hai. Client mein render ke dauraan naya promise mat banao, warna har render pe suspend.
:::

::: card
@q Hydration kya hai aur mismatch pe React 19 kya karta hai?
@a Browser mein React server HTML ke upar wahi tree render karke DOM nodes reuse karta hai aur handlers jodta hai. Pehla client render server HTML se alag ho toh mismatch: React nearest Suspense boundary tak (ya poore root ko) client pe dobara render karta hai aur `onRecoverableError`/console se report karta hai. Nuksaan: server HTML phenka gaya, extra kaam, UI jump.
:::

::: card
@q Hydration mismatch ke common causes aur fixes?
@a Causes: `Date`/`toLocaleString` (timezone/locale), `Math.random`, `typeof window`/`localStorage` branches render mein, invalid HTML nesting (`<div>` in `<p>`, nested `<a>`), extensions ka DOM badalna. Fixes: browser-only value `useEffect` ke baad, ids ke liye `useId`, `useSyncExternalStore` with server snapshot, markup theek karna, fixed timezone formatting, React 19.3 `use(browser())` se subtree server pe skip, aur last resort `suppressHydrationWarning`.
:::

::: card
@q `suppressHydrationWarning` kya karta hai aur kya nahi?
@a Sirf usi element ke text/attributes ka mismatch warning ek level tak chhupata hai. Woh value patch nahi karta: server wali value hi dikhti rehti hai. Common sahi use: `<html>` pe (theme script ya extensions class/attribute badalte hain) aur timestamps. Asli fix ke liye value effect ke baad set karo.
:::

::: card
@q Third-party component Server Component mein error de raha hai (hooks), kya karoge?
@a Library ki file mein `'use client'` nahi hai. Ek wrapper file banao jiske top pe `'use client'` ho aur woh component re-export kare (`export { Carousel } from 'acme-carousel'`), phir Server Component mein wrapper use karo, serializable props ke saath. Provider wali libraries ke liye ek `providers.tsx` client file jo layout mein `children` wrap kare.
:::

::: card
@q RSC ko Thymeleaf aur SPA se compare karo.
@a Thymeleaf: server pe data padh ke poora HTML, par output dead HTML; interactivity alag JS, navigation pe full reload. SPA: khaali shell, browser se API calls, poora UI bundle mein, client-side navigation. RSC: server components Thymeleaf ki tarah server pe data padhte hain aur code ship nahi karte, Client Components sirf interactive hisse hydrate karte hain, aur navigation pe sirf payload aata hai, layouts/state bachte hain.
:::

::: quiz
@q `'use client'` wala component pehli request pe kahan render hota hai?
@options
- Sirf browser mein
- Server pe (SSR HTML ke liye) aur phir browser mein hydrate
- Sirf server pe
- Sirf build time pe
@answer 2
@explain Client Component ka bhi HTML server pe banta hai; browser mein JS aake hydrate karta hai. Isliye render mein `window` direct use karna server pe crash karta hai.
:::

::: quiz
@q Server Component se Client Component ko kaunsa prop **nahi** bhej sakte?
@options
- `new Date()`
- `new Map([['a', 1]])`
- Ek Promise
- `onSelect={() => setX(1)}` jaisa normal function
@answer 4
@explain Normal functions serialize nahi hote; sirf `'use server'` wale Server Functions reference ban ke jaate hain. Date, Map aur Promise supported hain.
:::

::: quiz
@q Client file `drawer.tsx` ek async Server Component `Items` (jo DB padhta hai) ko **import** karke render karti hai. Kya hoga?
@options
- `Items` client module ban jaata hai; async component/DB access client pe fail
- Sab theek, Next automatically `Items` ko server pe chala deta hai
- `Items` render hi nahi hota, khaali jagah
- Sirf dev mein warning
@answer 1
@explain Import boundary ke neeche sab client hai. Sahi tareeka composition: page mein `<Drawer><Items /></Drawer>`.
:::

::: quiz
@q `NEXT_PUBLIC_API_KEY` ke baare mein kaunsa sahi hai?
@options
- Sirf server pe milta hai
- Runtime pe har request pe padha jaata hai
- Build time pe client bundle mein inline hota hai, sab dekh sakte hain
- Encrypt hoke browser jaata hai
@answer 3
@explain `NEXT_PUBLIC_` values build time pe JS mein plain text inline hoti hain. Secret kabhi aise mat rakho.
:::

::: quiz
@q Teen independent queries ek Server Component mein `await a(); await b(); await c();` se likhi hain (30, 20, 10 ms). Kya better hai?
@options
- Kuch nahi, server pe waterfall nahi hota
- `await Promise.all([a(), b(), c()])`, total ~30 ms
- Har query ko alag Client Component mein `useEffect` se
- `React.cache` lagao
@answer 2
@explain Sequential awaits ~60 ms lete hain; independent queries ko ek saath shuru karke wait karo. `cache` dedupe karta hai, parallel nahi.
:::

::: quiz
@q React 19 mein Suspense boundary ke andar hydration mismatch hua. Kya hota hai?
@options
- Page crash ho jaata hai
- React server HTML hi rakhta hai, koi error nahi
- Poora app client pe dobara render hota hai
- Sirf us boundary ka content client pe dobara render hota hai aur recoverable error report hota hai
@answer 4
@explain React nearest Suspense boundary tak client render pe switch karta hai; boundary na ho toh root tak. `onRecoverableError` ya console mein report aata hai.
:::

::: quiz
@q `<span suppressHydrationWarning>{new Date().toLocaleTimeString()}</span>`: hydration ke baad screen pe kaunsa time?
@options
- Server pe render hua time, jab tak re-render na ho
- Browser ka time, React text patch kar deta hai
- Khaali span
- Dono times
@answer 1
@explain `suppressHydrationWarning` sirf warning chhupata hai; text patch nahi hota. Browser ki value chahiye toh `useEffect` ke baad set karo.
:::

::: quiz
@q `React.cache(getUser)` ke baare mein kaunsa sahi hai?
@options
- Ye `@Cacheable` jaisa cross-request cache hai
- Browser mein bhi results cache karta hai
- Server Components mein ek request ke andar dedupe karta hai; agli request pe fresh
- Sirf `fetch` calls pe kaam karta hai
@answer 3
@explain `cache` per-request memoization hai (client build mein passthrough). Cross-request caching ke liye Next ka `'use cache'` hai.
:::

::: quiz
@q Server Components mein Theme Context chahiye. Sahi approach?
@options
- Server Component mein `createContext` aur provider
- Har Server Component mein `useContext`
- Theme ko global variable mein rakho
- `'use client'` ThemeProvider banao jo layout mein `children` wrap kare; children Server Components reh sakte hain
@answer 4
@explain Context sirf Client Components mein chalta hai. Provider client hota hai, aur `children` se aaye Server Components server hi rehte hain.
:::

::: quiz
@q Form field mein `id={'f-' + Math.random()}` use kiya hai. Hydration ka kya fix hai?
@options
- `suppressHydrationWarning` lagao
- `useId()` use karo
- `Math.random()` ko `useMemo` mein rakho
- Field ko `'use server'` bana do
@answer 2
@explain `useId` server aur client pe same tree position ke liye same id deta hai. `useMemo` server aur browser ke alag renders ko same nahi banata.
:::
