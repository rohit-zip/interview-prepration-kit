# Server Actions & data fetching

[react-11](#/topic/react-11) mein dekha ki HTML kab aur kahan banta hai. Ab data ki baat: App Router mein data **padhte** kaise ho (reads) aur **badalte** kaise ho (writes). Purani React duniya mein dono ke liye ek hi raasta tha: browser se `fetch` ek API ko, `useEffect` + loading state + error state. App Router mein reads zyaadatar **Server Components** mein seedha `await` se hote hain, aur writes **Server Actions** se, jo ek normal async function jaisi dikhti hain par server pe chalti hain. Interview mein ye aata hai: "request waterfall kya hai aur kaise todoge?", "`React.cache` vs `'use cache'`?", "Server Action andar se kya hai?", "Server Action secure kaise karoge?", "`useActionState` aur `useFormStatus` mein farak?", "redirect try/catch ke andar kyun nahi?", "mutation ke baad UI fresh kaise hoga?". Aage: Server Components mein fetching (fetch aur DB dono), waterfalls (ek fake clock ke saath measure karke), dedupe (`fetch` memoization, `React.cache`, preload), promise ko client tak bhejna (`use()`), client-side fetching kab, Route Handlers vs Server Actions vs tumhari Spring Boot API (BFF); phir Server Actions: `'use server'`, round trip ka model, forms aur progressive enhancement, `useActionState` + `useFormStatus` (jsdom mein asli form submit ke saath), validation, errors return vs throw, `redirect`, revalidation (`revalidatePath`, `revalidateTag`, `updateTag`, `refresh`), optimistic UI with rollback, security checklist, file uploads, Spring `@PostMapping` se comparison, aur traps. Hooks ki depth (`useActionState`, `useOptimistic`, `use`) [react-08](#/topic/react-08) mein hai; caching APIs ki depth [react-13](#/topic/react-13) mein.

::: note
Next.js code yahan chal nahi sakta (Next server nahi hai), isliye woh `tsx`/`ts` blocks mein hai jo installed `next@16.5.1` aur React 19.3 types ke against type-check hote hain. Database aur auth ke liye har block mein ek `declare` stand-in hai (`// stand-in for: import { db } from '@/lib/db'`), taaki code compile ho. Mechanisms (action round trip, waterfalls) ko runnable models se dikhaya hai, aur React ke hooks (`useActionState`, `useFormStatus`, `useOptimistic`) jsdom mein asli React ke saath chalaye gaye hain.
:::

## Reads: Server Components mein seedha `await`

Server Component ek `async` function ho sakta hai. Woh server pe chalta hai, toh `fetch` kar sakta hai, ya **seedha database** query kar sakta hai: koi API layer, koi `useEffect`, koi loading state nahi:

```tsx
// app/orders/page.tsx  (Server Component: no 'use client')
type Order = { id: string; total: number; createdAt: Date };

// stand-in for: import { db } from '@/lib/db'   (a Drizzle/Prisma-style client)
declare const db: {
  order: { findMany(args: { where: { userId: string }; orderBy: { createdAt: 'desc' }; take: number }): Promise<Order[]> };
};
// stand-in for: import { getSession } from '@/lib/auth'
declare function getSession(): Promise<{ userId: string } | null>;

export default async function OrdersPage() {
  const session = await getSession();
  if (!session) return <p>Please log in.</p>;

  const orders = await db.order.findMany({
    where: { userId: session.userId },
    orderBy: { createdAt: 'desc' },
    take: 20,
  });

  return (
    <ul>
      {orders.map(o => (
        <li key={o.id}>#{o.id}: Rs {o.total} on {o.createdAt.toISOString().slice(0, 10)}</li>
      ))}
    </ul>
  );
}
```

Isme kya mila:

- **Secrets server pe hi rehte hain**: DB password, internal API keys kabhi bundle mein nahi jaate. Server-only modules pe `import 'server-only'` laga do: galti se Client Component mein import hua toh build error.
- **Ek round trip kam**: browser → Next server → DB, na ki browser → HTML → JS → API → DB.
- **Bundle chhota**: ORM, date libraries, markdown parser sab server pe; client ko sirf HTML/RSC payload.
- **Data ka shape tum control karte ho**: Client Component ko sirf woh fields props mein do jo UI ko chahiye (props serialize hoke browser jaate hain, [react-10](#/topic/react-10)).

Spring ki nazar se: ye Thymeleaf controller jaisa hai jahan controller aur template ek hi function mein hain. "Data Access Layer" (DAL) pattern recommended hai: saari DB access + auth checks `lib/dal.ts` jaise ek server-only module mein, jaise Spring mein Service/Repository layer.

## Waterfalls: sequential vs parallel

**Waterfall** = ek request tab shuru ho jab pichhli khatam ho, jabki dono independent thi. Server Components mein `await` likhna itna aasaan hai ki waterfall galti se ban jaata hai. Ek fake clock ke saath measure karte hain (real waiting nahi, timers time order mein fire hote hain):

```ts run
// Fake clock: timers fire in time order, and "now" jumps forward (no real waiting)
let now = 0;
const timers: { at: number; fire: () => void }[] = [];
const sleep = (ms: number) => new Promise<void>(fire => timers.push({ at: now + ms, fire }));
async function measure(label: string, work: () => Promise<unknown>) {
  now = 0;
  let done = false;
  work().then(() => { done = true; });
  while (!done) {
    await new Promise(r => setTimeout(r, 0));          // let pending microtasks run
    timers.sort((a, b) => a.at - b.at);
    const next = timers.shift();
    if (next) { now = next.at; next.fire(); }
  }
  console.log(`${label.padEnd(34)} ${now} ms`);
}

// Fake data layer: each call takes a fixed time
const db = {
  product: async (id: string) => { await sleep(100); return { id, name: 'Pixel 10', sellerId: 's7' }; },
  reviews: async (id: string) => { await sleep(150); return ['Great camera']; },
  stock: async (id: string) => { await sleep(50); return 12; },
  seller: async (sellerId: string) => { await sleep(80); return { sellerId, rating: 4.6 }; },
};

await measure('sequential awaits (waterfall)', async () => {
  const product = await db.product('p1');
  const reviews = await db.reviews('p1');
  const stock = await db.stock('p1');
  return { product, reviews, stock };
});

await measure('Promise.all (parallel)', async () => {
  const [product, reviews, stock] = await Promise.all([db.product('p1'), db.reviews('p1'), db.stock('p1')]);
  return { product, reviews, stock };
});

await measure('dependent call, rest in parallel', async () => {
  const product = await db.product('p1');              // seller needs product.sellerId
  const [seller, reviews] = await Promise.all([db.seller(product.sellerId), db.reviews('p1')]);
  return { product, seller, reviews };
});

await measure('preload: start early, await late', async () => {
  const reviewsPromise = db.reviews('p1');            // kicked off first, not awaited yet
  const product = await db.product('p1');
  const seller = await db.seller(product.sellerId);
  return { product, seller, reviews: await reviewsPromise };
});
```

```output
sequential awaits (waterfall)      300 ms
Promise.all (parallel)             150 ms
dependent call, rest in parallel   250 ms
preload: start early, await late   180 ms
```

- Sequential: 100 + 150 + 50 = **300 ms**. Teen independent queries ek ke baad ek.
- `Promise.all`: sabse lamba = **150 ms**. Promise banate hi kaam shuru hota hai ([js-07](#/topic/js-07)); `Promise.all` bas sabka intezaar karta hai.
- Dependent: seller ko product ka `sellerId` chahiye, toh woh wait zaroori hai (100), par reviews ko seller ke saath parallel chalao: 100 + max(80, 150) = **250 ms**.
- Preload: reviews ko **sabse pehle start** kar do aur baad mein await karo: product → seller chain 180 ms, reviews 150 ms pe pehle hi ready = **180 ms**.

### Component tree ka waterfall

Code mein `await` ek ke neeche ek nahi bhi dikhe, tab bhi component nesting waterfall bana deti hai:

```tsx
// app/products/[id]/page.tsx   (waterfall: Reviews cannot start until ProductPage finished awaiting)
type Product = { id: string; name: string };
declare function getProduct(id: string): Promise<Product>;      // 100 ms
declare function getReviews(id: string): Promise<string[]>;     // 150 ms

async function Reviews({ id }: { id: string }) {
  const reviews = await getReviews(id);          // starts only when this component renders
  return <ul>{reviews.map(r => <li key={r}>{r}</li>)}</ul>;
}

export default async function ProductPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const product = await getProduct(id);          // Reviews is not rendered until this resolves
  return <main><h1>{product.name}</h1><Reviews id={id} /></main>;
}
```

Fixes, situation ke hisaab se:

1. **Siblings + Suspense**: `Product` aur `Reviews` ko sibling components banao, har ek apne `<Suspense>` mein. React dono ko saath render karta hai, dono ke fetch parallel, aur jo pehle aaye woh pehle stream ([react-11](#/topic/react-11)).
2. **Parent mein dono start karo**: `const productP = getProduct(id); const reviewsP = getReviews(id);` phir `await productP`, aur `reviewsP` (promise) child ko prop mein do.
3. **Preload function**: `preload(id)` jo `void getReviews(id)` call kare (React.cache ke saath, neeche), taaki child jab same call kare toh in-flight result mile.

::: tip
Ye JPA ke **N+1** jaisa hi bug hai. N+1 mein loop ke andar har item ke liye ek query; yahan component tree ke har level pe ek sequential request. Aur list mein har item ka apna `async` component jo khud fetch kare, woh literally N+1 hai: `posts.map(p => <AuthorName id={p.authorId} />)` jahan `AuthorName` DB call kare. Fix bhi wahi: batch karo (ek `WHERE id IN (...)` query, ya DataLoader-style batching), ya parent se data pass karo.
:::

## Dedupe: `fetch` memoization aur `React.cache`

Layout, page, `generateMetadata` aur teen components sab ko current user chahiye. Har jagah `getUser()` call karna safe hai?

- **`fetch` (GET)**: same URL + options wale `fetch` ek render pass ke andar Next automatically **memoize** karta hai: network call ek hi baar. Ye sirf ek request tak hai; persistent caching (`'use cache'`, Data Cache) alag cheez hai. Route Handlers mein ye memoization nahi hota (woh component tree ka hissa nahi).
- **DB/ORM calls**: `fetch` nahi hain, toh unhe `cache` (from `react`) mein wrap karo. Ye **per-request** memoization hai: ek server request ke andar same arguments pe function ek baar chalta hai, aur result (promise) share hota hai. Agli request pe fresh.

```tsx
// lib/data.ts  (server-only module)
import { cache } from 'react';

type User = { id: string; name: string; plan: 'free' | 'pro' };
declare const db: { user: { findUnique(args: { where: { id: string } }): Promise<User | null> } };

export const getUser = cache(async (id: string) => {
  return db.user.findUnique({ where: { id } });       // runs once per request per id
});

export const preloadUser = (id: string) => {
  void getUser(id);                                    // start now, await later (no waterfall)
};
```

Ek gotcha: `React.cache` **sirf Server Components (RSC environment) mein** memoize karta hai. Normal React build (Client Components, ya plain Node script) mein ye ek pass-through hai. Isliye yahan ka demo (normal React, RSC nahi) dedupe **nahi** dikhata:

```tsx run
import { cache } from 'react';

let calls = 0;
const getUser = cache(async (id: string) => { calls++; return { id }; });

await getUser('u1');
await getUser('u1');
console.log('db calls outside a Server Component render:', calls);
```

```output
db calls outside a Server Component render: 2
```

React ke client build mein `cache(fn)` literally `(...args) => fn(...args)` hai. Server Components ke andar, ek request ke scope mein, wahi do calls `1` dete. Interview mein ye farak yaad rakho:

| | `React.cache` | `fetch` memoization | `'use cache'` (Next, [react-13](#/topic/react-13)) | Spring analogy |
|---|---|---|---|---|
| Scope | Ek server request / render | Ek render pass | Requests ke beech (shared) | `@RequestScope` bean vs `@Cacheable` |
| Kis cheez pe | Koi bhi function | Sirf `fetch` GET | Function / component / file | |
| Invalidation | Request khatam = gaya | Request khatam = gaya | `cacheLife`, `cacheTag` + `revalidateTag`/`updateTag` | `@CacheEvict` |
| Use | Duplicate DB calls hatana (user, session) | Automatic | Expensive, shareable data cache karna | |

## Promise ko server se client tak: `use()`

Kabhi data Client Component mein chahiye (interactive chart, filterable table), par fetch server pe hi shuru karna hai. Server Component promise **banao par await mat karo**, prop mein bhejo; Client Component `use(promise)` se padhe, `<Suspense>` ke andar. Server baaki page stream kar deta hai aur promise resolve hote hi value client tak pahunchti hai:

```tsx
// app/dashboard/page.tsx  (Server Component)
import { Suspense, use } from 'react';

type Point = { day: string; revenue: number };
declare function getRevenue(): Promise<Point[]>;

// In a real app this lives in its own file with 'use client' at the top
function RevenueChart({ dataPromise }: { dataPromise: Promise<Point[]> }) {
  const points = use(dataPromise);               // suspends until the server resolves it
  return <ol>{points.map(p => <li key={p.day}>{p.day}: {p.revenue}</li>)}</ol>;
}

export default function Dashboard() {
  const dataPromise = getRevenue();              // started, NOT awaited: the shell is not blocked
  return (
    <main>
      <h1>Dashboard</h1>
      <Suspense fallback={<p>Loading chart...</p>}>
        <RevenueChart dataPromise={dataPromise} />
      </Suspense>
    </main>
  );
}
```

Client Component mein `use()` ko render ke dauraan naya promise mat do (har render naya promise = infinite suspend); promise server se aaye ya cached ho. `use()` ki poori detail [react-08](#/topic/react-08) mein.

## Client-side fetching kab?

Server-first default hai, par client fetching gayab nahi hua. Client pe fetch karo jab:

- Data **user interaction ke baad** chahiye aur URL mein nahi rakhna (typeahead suggestions, "load more", infinite scroll).
- **Polling / live data**: har 5 s price ticker, notification count (ya WebSocket/SSE).
- Highly interactive client state jahan cache, retries, background refetch, optimistic updates chahiye: TanStack Query ([react-06](#/topic/react-06)).
- Third-party API jo browser se hi call hoti hai.

```tsx
// app/search/suggestions.tsx
'use client';
import { useQuery } from '@tanstack/react-query';

export function Suggestions({ q }: { q: string }) {
  const { data, isPending, error } = useQuery({
    queryKey: ['suggest', q],
    queryFn: async ({ signal }) => {
      const res = await fetch(`/api/suggest?q=${encodeURIComponent(q)}`, { signal });   // a Route Handler
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return (await res.json()) as string[];
    },
    enabled: q.length >= 2,
    staleTime: 30_000,
  });
  if (q.length < 2) return null;
  if (isPending) return <p>...</p>;
  if (error) return <p role="alert">Could not load suggestions</p>;
  return <ul>{data.map(s => <li key={s}>{s}</li>)}</ul>;
}
```

Hybrid bhi common hai: Server Component pehla data laake TanStack Query ka cache "hydrate" kare, aur client baad ke refetch sambhale.

## Route Handlers vs Server Actions vs tumhari Spring Boot API

Teen tareeke hain server tak pahunchne ke, aur interview mein "kab kaunsa" poochte hain:

| | Server Component fetch | Server Action | Route Handler (`app/api/.../route.ts`) |
|---|---|---|---|
| Kya hai | Render ke dauraan data padhna | `'use server'` function, React ke action mechanism se call (form, `startTransition`) | Normal HTTP endpoint: `GET`, `POST`, ... export karo |
| HTTP | Koi alag request nahi (render ka hissa) | Hamesha `POST` page ke URL pe, action id ke saath | Jo method tum export karo |
| Kaun call karta hai | Next khud | Tumhara React UI (par koi bhi seedha POST bhej sakta hai) | Koi bhi: mobile app, webhook, third party, `curl` |
| Response | HTML / RSC payload | Return value + (revalidate kiya toh) naya UI, ek hi response mein | Jo tum return karo (`Response.json`, stream, file) |
| Best for | Reads | UI se mutations | Public/external APIs, webhooks, reads jo client se cache/poll karne hain |
| Caching | `'use cache'` / fetch options | Kabhi cache nahi (POST) | `GET` handlers cache ho sakte hain |

### BFF pattern: Next.js ke peeche Spring Boot

Tumhari company mein asli business logic Spring Boot services mein hai. Next.js ko **Backend For Frontend** ki tarah use karo: browser sirf Next se baat kare; Next server-to-server Spring ko call kare.

```text
Browser  --cookie (httpOnly session)-->  Next.js server  --Authorization: Bearer <token>-->  Spring Boot API
          same origin: no CORS             (Server Components, Server Actions, Route Handlers)   (private network)
```

Fayde: (1) **CORS khatam**: browser same-origin Next ko hi call karta hai; server-to-server calls pe CORS lagta hi nahi (CORS browser ka rule hai, [js-11](#/topic/js-11)). (2) Access token httpOnly cookie/session mein, JS tak kabhi nahi. (3) Next kai Spring calls ko parallel karke UI ke shape mein ek response bana sakta hai. (4) Spring API internal network pe reh sakti hai.

```tsx
// app/account/page.tsx  (Server Component calling the Spring Boot API)
import { cookies } from 'next/headers';

type Account = { id: string; name: string; balance: string };

async function springGet<T>(path: string): Promise<T> {
  const token = (await cookies()).get('access_token')?.value;
  const res = await fetch(`http://accounts-service.internal:8080${path}`, {
    headers: { Authorization: `Bearer ${token ?? ''}`, Accept: 'application/json' },
    cache: 'no-store',                                  // per-user data: never share
  });
  if (!res.ok) throw new Error(`accounts-service ${res.status}`);
  return res.json() as Promise<T>;
}

export default async function AccountPage() {
  const account = await springGet<Account>('/api/v1/accounts/me');
  return <p>{account.name}: Rs {account.balance}</p>;
}
```

::: warn
BFF ka matlab ye nahi ki Spring ko auth check karna band kar do. Spring API ko phir bhi token verify karna hai: defence in depth. Next sirf token aage bhejta hai.
:::

## Server Actions: `'use server'`

Server Action (React ki bhaasha mein **Server Function**, jab action ki tarah use ho) ek `async` function hai jispe `'use server'` directive laga hai. Do jagah likh sakte ho:

**File-level**: file ke top pe `'use server'`, toh saare exports Server Functions. Client Components inhe import kar sakte hain. File se sirf async functions export ho sakte hain (types theek hain, woh compile mein mit jaate hain).

```ts
// app/posts/actions.ts
'use server';
import { revalidatePath } from 'next/cache';

// stand-ins for: import { db } from '@/lib/db'; import { getSession } from '@/lib/auth'
declare const db: { post: { create(args: { data: { title: string; authorId: string } }): Promise<{ id: string }> } };
declare function getSession(): Promise<{ userId: string } | null>;

export async function createDraft(formData: FormData) {
  const session = await getSession();
  if (!session) throw new Error('Unauthorized');
  const title = String(formData.get('title') ?? '').trim() || 'Untitled';
  await db.post.create({ data: { title, authorId: session.userId } });
  revalidatePath('/posts');
}
```

**Inline**: Server Component ke andar function body ke top pe `'use server'`. Client Component ke andar inline Server Function define nahi kar sakte; wahan file-level wala import karo.

```tsx
// app/posts/[id]/page.tsx  (Server Component with an inline Server Function)
import { revalidatePath } from 'next/cache';

declare const db: { post: { publish(id: string, version: number): Promise<void>; latestVersion(id: string): Promise<number> } };
declare function getSession(): Promise<{ userId: string } | null>;

export default async function PostPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const versionShown = await db.post.latestVersion(id);

  async function publish() {
    'use server';
    // id and versionShown are closed over: Next encrypts them before they go to the client
    const session = await getSession();
    if (!session) throw new Error('Unauthorized');
    if (versionShown !== (await db.post.latestVersion(id))) throw new Error('Post changed since you opened it');
    await db.post.publish(id, versionShown);
    revalidatePath(`/posts/${id}`);
  }

  return (
    <form action={publish}>
      <button type="submit">Publish v{versionShown}</button>
    </form>
  );
}
```

### Andar kya hota hai

`'use server'` ek **compiler instruction** hai. Build pe:

1. Function ka implementation server bundle mein rehta hai. Client bundle mein uski jagah ek **reference** aata hai: ek action ID + dispatcher jo call hone pe server ko `POST` karta hai (page ke hi URL pe).
2. Client pe `createDraft(formData)` call karna = arguments serialize karke POST bhejna. Server ID se function dhoondhta hai, arguments deserialize karta hai, function chalata hai, return value serialize karke wapas.
3. Action ne revalidate/redirect kiya toh **usi response** mein current route ka naya rendered UI (RSC payload) bhi aata hai: return value + fresh UI, ek round trip.
4. Inline action ke closed-over variables (upar `id`, `versionShown`) client ko jaate hain aur wapas aate hain, isliye Next unhe **encrypt** karta hai (key har build pe naya; multi-instance self-hosting mein `NEXT_SERVER_ACTIONS_ENCRYPTION_KEY` se ek stable key do). Next ki docs khud kehti hain ki sensitive values ke liye sirf encryption pe bharosa mat karo.

Iska ek model (Next.js ka asli wire format React ka Flight encoding aur Next ke apne headers hain; ye sirf moving parts dikhata hai):

```ts run
// A MODEL of a Server Action round trip. Next.js really uses React's Flight encoding and its own
// headers; this keeps only the moving parts: action id -> POST -> server function -> serialized result.

type Session = { userId: string };
type Post = { id: string; ownerId: string; title: string };
type Ctx = { session: Session | null };
type ServerFn = (formData: FormData, ctx: Ctx) => Promise<unknown>;

const sessions = new Map<string, Session>([['sid-1', { userId: 'u1' }]]);
const posts = new Map<string, Post>([
  ['p1', { id: 'p1', ownerId: 'u1', title: 'My first post' }],
  ['p2', { id: 'p2', ownerId: 'u2', title: 'Someone else' }],
]);

// ---------- server: the compiler turns every 'use server' function into an entry here ----------
const registry = new Map<string, ServerFn>();
function serverAction(name: string, fn: ServerFn): string {
  const id = `${name}#${registry.size + 1}`;      // real ids are opaque, encrypted, rotated per build
  registry.set(id, fn);
  return id;
}

// BAD: trusts a hidden form field for ownership
const renameUnsafe = serverAction('renameUnsafe', async (fd) => {
  const post = posts.get(String(fd.get('postId')));
  if (!post || post.ownerId !== fd.get('ownerId')) return { ok: false, error: 'Not your post' };
  post.title = String(fd.get('title'));
  return { ok: true, title: post.title };
});

// GOOD: identity from the session, ownership from the database, input validated
const renameSafe = serverAction('renameSafe', async (fd, { session }) => {
  if (!session) return { ok: false, error: 'Please log in' };
  const title = String(fd.get('title') ?? '').trim();
  if (title.length < 3 || title.length > 80) return { ok: false, error: 'Title must be 3-80 chars' };
  const post = posts.get(String(fd.get('postId')));
  if (!post || post.ownerId !== session.userId) return { ok: false, error: 'Forbidden' };
  post.title = title;
  return { ok: true, title };                        // only what the UI needs, never the whole row
});

async function handleActionRequest(req: Request): Promise<Response> {
  const host = new URL(req.url).host;
  const origin = req.headers.get('origin');
  if (!origin || new URL(origin).host !== host) return new Response('origin mismatch', { status: 403 });
  const fn = registry.get(req.headers.get('x-action-id') ?? '');
  if (!fn) return new Response('Failed to find Server Action', { status: 404 });
  const sid = /sid=([^;]+)/.exec(req.headers.get('cookie') ?? '')?.[1];
  const result = await fn(await req.formData(), { session: sessions.get(sid ?? '') ?? null });
  return Response.json(result);
}

// ---------- client: importing an action gives you a stub that POSTs the action id ----------
function clientStub(actionId: string, origin = 'https://blog.example', cookie = 'sid=sid-1') {
  return async (fd: FormData) => {
    const res = await handleActionRequest(new Request('https://blog.example/posts/p1', {
      method: 'POST',
      headers: { 'x-action-id': actionId, origin, cookie },
      body: fd,                                       // multipart/form-data, like a native form post
    }));
    return res.ok ? res.json() : `HTTP ${res.status} ${await res.text()}`;
  };
}

const form = (fields: Record<string, string>) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.append(k, v);
  return fd;
};

console.log('1. UI form, own post   :', await clientStub(renameSafe)(form({ postId: 'p1', title: 'Renamed' })));
console.log('2. forged hidden field :', await clientStub(renameUnsafe)(form({ postId: 'p2', ownerId: 'u2', title: 'pwned' })));
console.log('   p2 title is now     :', posts.get('p2')!.title);
console.log('3. same attack, safe   :', await clientStub(renameSafe)(form({ postId: 'p2', title: 'pwned again' })));
console.log('4. no session cookie   :', await clientStub(renameSafe, undefined, '')(form({ postId: 'p1', title: 'x' })));
console.log('5. bad input           :', await clientStub(renameSafe)(form({ postId: 'p1', title: 'x' })));
console.log('6. cross-site Origin   :', await clientStub(renameSafe, 'https://evil.example')(form({ postId: 'p1', title: 'Hacked' })));
console.log('7. old build, stale id :', await clientStub('renameSafe#99')(form({ postId: 'p1', title: 'Hi there' })));
```

```output
1. UI form, own post   : { ok: true, title: 'Renamed' }
2. forged hidden field : { ok: true, title: 'pwned' }
   p2 title is now     : pwned
3. same attack, safe   : { ok: false, error: 'Forbidden' }
4. no session cookie   : { ok: false, error: 'Please log in' }
5. bad input           : { ok: false, error: 'Title must be 3-80 chars' }
6. cross-site Origin   : HTTP 403 origin mismatch
7. old build, stale id : HTTP 404 Failed to find Server Action
```

Har line ek lesson hai:

1. Normal flow: form → POST → function → serialized result.
2. **Sabse important**: action ek public HTTP endpoint hai. Attacker ne UI use hi nahi kiya, khud POST banaya, aur hidden field `ownerId` mein p2 ke owner ka id daal diya. Unsafe action ne client ki baat maan li aur doosre ka post badal diya.
3. Safe action identity **session** se leta hai aur ownership **database** se check karta hai: Forbidden.
4. Auth check action ke **andar**. "Form sirf logged-in page pe dikhta hai" security nahi hai.
5. Input validation server pe (client validation sirf UX hai).
6. Next ka built-in CSRF check: `Origin` header `Host` (ya `X-Forwarded-Host`) se match hona chahiye. Proxy/CDN ke peeche alag domain ho toh `experimental.serverActions.allowedOrigins`.
7. Naye deploy ke baad action IDs badal jaate hain; purane build wala open tab "Failed to find Server Action" dekhta hai. Rolling deploys aur UI mein "refresh karke retry" path rakho.

Do aur Next-specific baatein:

- **Sequential dispatch**: ek client se Next Server Actions **ek-ek karke** bhejta hai (doosra pehle ke khatam hone ka wait karta hai), taaki re-rendered UI consistent rahe. Isliye client se `Promise.all([action1(), action2()])` parallel nahi chalega; parallel kaam ek hi action ke andar karo.
- **Arguments aur return values serializable hone chahiye**: primitives, plain objects, arrays, `Date`, `Map`, `Set`, `FormData`, typed arrays, promises, aur doosri Server Functions chalti hain. Normal functions, class instances (built-ins ke alawa), non-global symbols nahi.

## Forms aur progressive enhancement

React 19 `<form action={fn}>` ko function accept karne deta hai. Server Component mein Server Action ke saath form **JavaScript load hone se pehle bhi kaam karta hai**: woh ek normal HTML form POST hai. JS aa gaya toh React submit intercept karke bina full page reload ke action chalata hai. Ye **progressive enhancement** hai: slow 3G pe hydration se pehle click kiya toh bhi submit ho jaata hai (react-11 ka "TTI gap" yahan nahi kaatta).

```tsx
// app/products/[id]/page.tsx  (Server Component: works with JavaScript disabled)
import { revalidateTag } from 'next/cache';

declare const db: { cart: { add(userId: string, productId: string, qty: number): Promise<void> } };
declare function getSession(): Promise<{ userId: string } | null>;

async function addToCart(productId: string, formData: FormData) {
  'use server';
  const session = await getSession();
  if (!session) throw new Error('Unauthorized');
  const qty = Number(formData.get('qty'));
  if (!Number.isInteger(qty) || qty < 1 || qty > 10) throw new Error('Invalid quantity');
  await db.cart.add(session.userId, productId, qty);
  revalidateTag(`cart-${session.userId}`, 'max');
}

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const addThisProduct = addToCart.bind(null, id);     // extra argument without a hidden input
  return (
    <form action={addThisProduct}>
      <input type="number" name="qty" defaultValue={1} min={1} max={10} />
      <button type="submit">Add to cart</button>
    </form>
  );
}
```

`bind` se extra arguments (jaise `productId`) jaate hain, hidden input ki zaroorat nahi, aur progressive enhancement bhi bana rehta hai. Bound arguments bhi client se aate hain, toh unhe bhi untrusted maano: yahan `productId` ko trust karna theek hai kyunki koi bhi product cart mein add kar sakta hai, par "kis user ka cart" session se aaya.

Ek form mein do actions chahiye (Save draft / Publish)? `<button formAction={saveDraft}>` aur `<button formAction={publish}>`.

## `useActionState` + `useFormStatus`: errors aur pending

Server Component form fire-and-forget hai. Validation errors dikhane, pending state, ya result ke liye form ko Client Component banao aur `useActionState` lagao. Action ka signature badal jaata hai: pehla argument **previous state**, doosra `FormData`.

```tsx
// app/posts/new/new-post-form.tsx
'use client';
import { useActionState } from 'react';
import { useFormStatus } from 'react-dom';

export type FormState = { errors: { title?: string }; message: string; values: { title: string } };
// stand-in for: import { createPost } from '../actions'   (a 'use server' file)
declare function createPost(prev: FormState, formData: FormData): Promise<FormState>;

function SubmitButton() {
  const { pending } = useFormStatus();              // must be INSIDE the <form>
  return <button type="submit" disabled={pending}>{pending ? 'Saving...' : 'Save'}</button>;
}

export function NewPostForm() {
  const [state, formAction, isPending] = useActionState(createPost, {
    errors: {}, message: '', values: { title: '' },
  });
  return (
    <form action={formAction}>
      <input name="title" defaultValue={state.values.title} aria-invalid={!!state.errors.title} />
      {state.errors.title && <p role="alert">{state.errors.title}</p>}
      <SubmitButton />
      <p aria-live="polite">{isPending ? 'Working...' : state.message}</p>
    </form>
  );
}
```

Ab yahi pattern jsdom mein asli React ke saath chalate hain. Action fake hai (ek promise jise hum khud resolve karte hain, "DB write" ki tarah), par form submission asli hai: `userEvent` button click karta hai, React submit event pakadta hai, `FormData` banata hai aur action ko deta hai.

```tsx run dom
import { useActionState } from 'react';
import { useFormStatus } from 'react-dom';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

type State = { errors: { title?: string }; message: string; values: { title: string } };
const initial: State = { errors: {}, message: '', values: { title: '' } };

let finishSave: () => void = () => {};
// A fake Server Action: same signature useActionState expects (prevState, formData)
async function createPost(prev: State, formData: FormData): Promise<State> {
  const title = String(formData.get('title') ?? '').trim();
  console.log(`  [action] title=${JSON.stringify(title)}`);
  if (title.length < 3) {
    return { errors: { title: 'Title needs 3+ characters' }, message: '', values: { title } };
  }
  await new Promise<void>(resolve => { finishSave = resolve; });   // the "DB write"
  return { errors: {}, message: `Saved: ${title}`, values: { title: '' } };
}

function SubmitButton() {
  const { pending } = useFormStatus();          // reads the status of the parent <form>
  return <button type="submit" disabled={pending}>{pending ? 'Saving...' : 'Save'}</button>;
}

function NewPost() {
  const [state, formAction, isPending] = useActionState(createPost, initial);
  return (
    <form action={formAction}>
      <input name="title" aria-label="title" defaultValue={state.values.title} />
      {state.errors.title && <p role="alert">{state.errors.title}</p>}
      <SubmitButton />
      <output>{isPending ? 'pending' : state.message || 'idle'}</output>
    </form>
  );
}

const user = userEvent.setup();
render(<NewPost />);
const input = screen.getByLabelText('title') as HTMLInputElement;
const status = () => `button="${screen.getByRole('button').textContent}" output="${document.querySelector('output')!.textContent}" input="${input.value}"`;

console.log('1. submit "Hi"');
await user.type(input, 'Hi');
await user.click(screen.getByRole('button'));
await screen.findByRole('alert');
console.log('   error:', screen.getByRole('alert').textContent);
console.log('  ', status());

console.log('2. submit "Hello world"');
await user.clear(input);
await user.type(input, 'Hello world');
await user.click(screen.getByRole('button'));
await screen.findByText('Saving...');
console.log('  ', status());

finishSave();
await screen.findByText(/Saved/);
console.log('3. after the action finished');
console.log('  ', status(), 'alert?', screen.queryByRole('alert') !== null);
```

```output
1. submit "Hi"
  [action] title="Hi"
   error: Title needs 3+ characters
   button="Save" output="idle" input="Hi"
2. submit "Hello world"
  [action] title="Hello world"
   button="Saving..." output="pending" input="Hello world"
3. after the action finished
   button="Save" output="Saved: Hello world" input="" alert? false
```

Dekho kya hua:

- **Step 1**: validation fail, action ne error **return** kiya (throw nahi), state update hui, alert dikha. Input mein "Hi" bacha raha kyunki humne submitted value state mein wapas bheji aur `defaultValue` mein lagayi. React 19 successful form action ke baad uncontrolled form ko **automatically reset** karta hai; `defaultValue` from state ke bina user ka typed text error ke baad gayab ho jaata (Trap 6).
- **Step 2**: pending ke dauraan `useFormStatus` ne button "Saving..." aur disabled kiya (double submit nahi), aur `useActionState` ka teesra value `isPending` true.
- **Step 3**: success, message dikha, alert hata, form reset (`values.title` khaali).

`useFormStatus` vs `useActionState`:

| | `useActionState(action, initial)` | `useFormStatus()` |
|---|---|---|
| Package | `react` | `react-dom` |
| Kahan call | Form wala component | Form ke **andar** render hone wala child (parent form ka status padhta hai) |
| Deta hai | `[state, formAction, isPending]` | `{ pending, data, method, action }` |
| Use | Action ka result/errors + pending | Reusable submit button / spinner jo kisi bhi form mein lage |

`useActionState` ka teesra optional argument `permalink` hai: progressive enhancement mein JS load hone se pehle submit ho toh browser kahan jaaye.

## Validation: schema se, server pe

Client-side validation (HTML `required`, `min`) sirf UX hai; attacker seedha POST kar sakta hai. Server pe schema validation karo. Real projects mein Zod/Valibot jaisi library hoti hai; yahan ek chhota hand-rolled validator, taaki mechanism saaf dikhe:

```ts run
// A tiny schema validator in the style of zod's safeParse (no library installed here)
type Check<T> = (raw: FormDataEntryValue | null) => { ok: true; value: T } | { ok: false; error: string };

const str = (min: number, max: number): Check<string> => raw => {
  if (typeof raw !== 'string') return { ok: false, error: 'Required' };
  const v = raw.trim();
  if (v.length < min) return { ok: false, error: `At least ${min} characters` };
  if (v.length > max) return { ok: false, error: `At most ${max} characters` };
  return { ok: true, value: v };
};
const int = (min: number, max: number): Check<number> => raw => {
  const n = Number(raw);
  if (raw === null || raw === '' || !Number.isInteger(n)) return { ok: false, error: 'Must be a whole number' };
  if (n < min || n > max) return { ok: false, error: `Must be ${min}-${max}` };
  return { ok: true, value: n };
};
const oneOf = <T extends string>(...allowed: T[]): Check<T> => raw =>
  allowed.includes(raw as T) ? { ok: true, value: raw as T } : { ok: false, error: `One of: ${allowed.join(', ')}` };

function safeParse<S extends Record<string, Check<unknown>>>(schema: S, fd: FormData) {
  const data: Record<string, unknown> = {};
  const fieldErrors: Record<string, string> = {};
  for (const [key, check] of Object.entries(schema)) {
    const r = check(fd.get(key));
    if (r.ok) data[key] = r.value; else fieldErrors[key] = r.error;
  }
  return Object.keys(fieldErrors).length
    ? { success: false as const, fieldErrors }
    : { success: true as const, data: data as { [K in keyof S]: S[K] extends Check<infer T> ? T : never } };
}

const ReviewSchema = { title: str(3, 60), rating: int(1, 5), visibility: oneOf('public', 'private') };

const form = (o: Record<string, string>) => { const fd = new FormData(); for (const k in o) fd.append(k, o[k]); return fd; };

console.log(safeParse(ReviewSchema, form({ title: '  Great phone ', rating: '5', visibility: 'public' })));
console.log(safeParse(ReviewSchema, form({ title: 'ok', rating: '9', visibility: 'friends' })));
console.log(safeParse(ReviewSchema, form({ rating: '4.5', visibility: 'private' })));
```

```output
{
  success: true,
  data: { title: 'Great phone', rating: 5, visibility: 'public' }
}
{
  success: false,
  fieldErrors: {
    title: 'At least 3 characters',
    rating: 'Must be 1-5',
    visibility: 'One of: public, private'
  }
}
{
  success: false,
  fieldErrors: { title: 'Required', rating: 'Must be a whole number' }
}
```

Validation ke baad bhi **authorization** alag check hai: schema sirf shape check karta hai. Ek perfectly valid `{ postId: 'p2' }` bhi kisi aur ka post ho sakta hai (upar model ka case 2/3).

### Errors: return karo ya throw?

| Error ka type | Kya karo | Kyun |
|---|---|---|
| **Expected**: validation fail, "email already taken", out of stock | **Return** karo as state (`{ errors, message }`) | User ko form ke paas, field ke saath dikhana hai; `useActionState` isi ke liye hai |
| **Unexpected**: DB down, bug, auth missing | **Throw** karo | Nearest error boundary (`error.tsx`) pakadta hai. Next production build mein error message client ko nahi bhejta (sirf ek generic message + `digest` id, jisse server logs mein dhoondho), taaki internal details leak na hon |
| `redirect()` / `notFound()` | Inhe throw hone do (khud ye throw karte hain) | Control flow ke liye special errors hain (Trap 2) |

## Mutation ke baad: `redirect` aur revalidation

Mutation ke baad do kaam: (1) jo cached data purana ho gaya use invalidate karo, (2) user ko sahi jagah bhejo.

```ts
// app/posts/actions.ts
'use server';
import { updateTag, revalidateTag } from 'next/cache';
import { redirect } from 'next/navigation';

declare const db: { post: { create(args: { data: { title: string; authorId: string } }): Promise<{ id: string }> } };
declare function getSession(): Promise<{ userId: string } | null>;

export async function publishPost(formData: FormData) {
  const session = await getSession();
  if (!session) throw new Error('Unauthorized');

  let postId: string;
  try {
    const title = String(formData.get('title') ?? '').trim();
    if (title.length < 3) throw new Error('Title too short');
    ({ id: postId } = await db.post.create({ data: { title, authorId: session.userId } }));
  } catch (e) {
    console.error('publishPost failed', e);
    throw new Error('Could not publish the post');
  }

  updateTag(`author-${session.userId}-posts`);   // the author must see it right away (read-your-own-writes)
  revalidateTag('home-feed', 'max');             // everyone else: stale-while-revalidate is fine
  redirect(`/posts/${postId}`);                  // throws: nothing after this line runs
}
```

Rules:

- **`redirect()` throw karta hai** (ek special `NEXT_REDIRECT` error). Isliye `try` ke **bahar** rakho, warna tumhara `catch` use pakad ke nigal jaayega (Trap 2). Agar kisi catch mein ye control-flow errors aa sakte hain toh `unstable_rethrow(e)` (`next/navigation`) catch ke shuru mein call karo.
- Revalidation calls `redirect` se **pehle**, kyunki redirect ke baad ka code chalta hi nahi.
- Server Action mein `redirect` ek client-side navigation karta hai (JS ho toh), aur bina JS wale form submit pe `303` deta hai taaki browser `GET` kare.

Kaunsa revalidation API? (Next 16, installed 16.5 docs ke hisaab se)

| API | Server Action mein effect | Kab use karo |
|---|---|---|
| `updateTag(tag)` | Tag turant expire; current route **usi response mein** re-render, user ko fresh data | User ne khud kuch badla aur use turant dikhna chahiye (read-your-own-writes). **Sirf Server Actions.** |
| `revalidateTag(tag, 'max')` | Tag stale mark; agli read pe stale + background refresh. Immediate re-render **nahi** | Doosre users ke liye thoda stale chalega (feed, catalog). Route Handlers/webhooks mein bhi chalta hai. |
| `revalidateTag(tag, { expire: 0 })` | Turant expire (Server Action mein `updateTag` jaisa effect) | Route Handler/webhook se jab stale bilkul nahi chahiye (wahan `updateTag` allowed nahi) |
| `revalidatePath(path)` | Us path ka cache invalidate; current route re-render | Ek hi page affected hai aur tags lagana overkill hai |
| `refresh()` | Cache chhede bina current route ka uncached data dobara laao | Action ne aisa state badla jo cache mein nahi tha (jaise uncached query, external system) |
| Cookie set/delete (`(await cookies()).set(...)`) | Current page automatically re-render | Theme/locale/session change |

In mein se koi throw nahi karta (sirf `redirect` karta hai), toh inke baad action value return kar sakta hai. Purane model wale codebases mein jahan `cacheComponents` off hai, `fetch(..., { next: { tags } })` / `unstable_cache` ke tags ke saath bhi yahi APIs chalte hain. Revalidation ke caching side ki depth [react-11](#/topic/react-11) aur [react-13](#/topic/react-13) mein.

::: interview
"Mutation ke baad page purana data kyun dikha raha hai?" Teen common wajah: (1) action ne revalidate hi nahi kiya; (2) `revalidateTag(tag, 'max')` kiya jo jaan-boojh ke stale-while-revalidate hai, isliye user ko apna change agli read tak nahi dikha: yahan `updateTag` chahiye tha; (3) tag galat/case mismatch (tags case-sensitive hain) ya data us tag ke saath cache hi nahi hua tha.
:::

## Optimistic UI aur event handlers se actions

Har action form se call nahi hota: like button, drag-and-drop reorder, toggle. Event handler se action call karo `startTransition` ke andar (taaki pending tracking aur `useOptimistic` kaam kare). `useOptimistic` server ke jawab se pehle UI update kar deta hai; transition khatam hone pe optimistic value hat jaati hai aur **confirmed state** dikhta hai, toh failure pe rollback apne aap.

```tsx run dom
import { useOptimistic, useState, startTransition } from 'react';
import { render, screen, act } from '@testing-library/react';

// A fake Server Action whose result we control from the test
let settle: { ok: () => void; fail: () => void } = { ok() {}, fail() {} };
let serverLikes = 10;
function likePost(): Promise<number> {
  return new Promise((resolve, reject) => {
    settle = {
      ok: () => resolve(++serverLikes),
      fail: () => reject(new Error('rate limited')),
    };
  });
}

function LikeButton() {
  const [likes, setLikes] = useState(serverLikes);          // confirmed (server) state
  const [error, setError] = useState('');
  const [optimisticLikes, addOptimistic] = useOptimistic(likes, (current: number, delta: number) => current + delta);

  function onClick() {
    startTransition(async () => {
      addOptimistic(1);                                        // shows instantly
      try {
        const confirmed = await likePost();
        startTransition(() => { setLikes(confirmed); setError(''); });
      } catch (e) {
        startTransition(() => setError((e as Error).message));
      }
    });                                                        // transition ends -> optimistic value is dropped
  }

  return (
    <div>
      <button onClick={onClick}>Like ({optimisticLikes})</button>
      {error && <span role="alert"> {error}</span>}
    </div>
  );
}

render(<LikeButton />);
const show = (label: string) => console.log(label.padEnd(22), document.querySelector('div')!.textContent);

show('initial');
await act(async () => { screen.getByRole('button').click(); });
show('clicked (pending)');
await act(async () => { settle.ok(); });
show('server said ok');

await act(async () => { screen.getByRole('button').click(); });
show('clicked again');
await act(async () => { settle.fail(); });
show('server failed');
```

```output
initial                Like (10)
clicked (pending)      Like (11)
server said ok         Like (11)
clicked again          Like (12)
server failed          Like (11) rate limited
```

- Click pe turant 11 (optimistic), server ne confirm kiya toh confirmed state 11.
- Doosra click: turant 12; server fail hua, transition khatam, optimistic value gayi, confirmed state 11 wapas: **automatic rollback**, plus error message.
- `await` ke baad ke `setState` ko phir se `startTransition` mein wrap kiya hai: abhi React `await` ke baad wale updates ko apne aap transition nahi maanta.

Real Next app mein `likePost` ek imported Server Action hota aur confirmed state server se aati (action `updateTag`/`revalidatePath` kare toh naya RSC payload props ke through confirmed value le aata hai).

## Security checklist: har Server Action ek public endpoint hai

`'use server'` likhte hi tumne internet pe ek POST endpoint khol diya. Spring mein `@PostMapping` likhte waqt tum security config, `@PreAuthorize`, `@Valid` sochte ho; yahan bhi wahi socho.

| Risk | Kya karo |
|---|---|
| Auth bypass | Har action ke **andar** session check karo (authN) aur resource ownership/role check karo (authZ). Page/layout pe check kaafi nahi. Proxy (`proxy.ts`) ka check optimistic hai, final nahi. |
| Untrusted input | `FormData`, bound args, sab untrusted. Schema validation (type, length, range, enum). |
| Hidden fields / client IDs | Client se sirf "kis cheez pe" (ID) aur "kya badlav" lo. Owner, price, role, userId kabhi client se nahi: session/DB se. |
| Data leak in return values | Return value serialize hoke browser jaata hai. Poori DB row (password hash, internal flags) return mat karo; sirf UI ko chahiye woh. Closures ke secrets ke liye sirf encryption pe bharosa mat karo. |
| CSRF | Next `Origin` vs `Host` compare karta hai aur sirf POST allow karta hai; SameSite cookies bhi madad karti hain. Reverse proxy alag host se aaye toh `experimental.serverActions.allowedOrigins`. |
| Abuse / brute force | Expensive actions (email bhejna, OTP, payment) pe rate limit (per user/IP, Redis token bucket, [hld-20](#/topic/hld-20)). |
| Double submit | UI mein pending pe button disable (`useFormStatus`), aur server pe **idempotency key** (form render pe ek UUID hidden field, DB mein unique constraint), [hld-17](#/topic/hld-17). Payment/order jaise actions pe zaroori. |
| Big payloads | Default body limit 1 MB; uploads ke liye `experimental.serverActions.bodySizeLimit` badhao, aur file size/type server pe check karo. |
| Stale clients after deploy | Action IDs naye build mein badalte hain; "Failed to find Server Action" ko retry/refresh UI mein handle karo. Multi-instance self-hosting mein `NEXT_SERVER_ACTIONS_ENCRYPTION_KEY` same rakho. |

Ek "achha" action (DAL ke saath):

```ts
// app/admin/actions.ts
'use server';
import { updateTag } from 'next/cache';

type Session = { userId: string; role: 'admin' | 'member' };
declare function getSession(): Promise<Session | null>;
declare const db: {
  product: {
    findFirst(args: { where: { id: string; storeId: string } }): Promise<{ id: string } | null>;
    update(args: { where: { id: string }; data: { price: number } }): Promise<unknown>;
  };
  member: { storeOf(userId: string): Promise<string> };
};
declare function rateLimit(key: string, perMinute: number): Promise<boolean>;

export async function updatePrice(productId: string, formData: FormData): Promise<{ ok: boolean; error?: string }> {
  const session = await getSession();                                   // 1. authenticate
  if (!session) return { ok: false, error: 'Please log in' };
  if (session.role !== 'admin') return { ok: false, error: 'Forbidden' }; // 2. authorize (role)

  if (!(await rateLimit(`price:${session.userId}`, 30))) return { ok: false, error: 'Too many requests' };

  const price = Number(formData.get('price'));                          // 3. validate
  if (!Number.isFinite(price) || price <= 0 || price > 1_000_000) return { ok: false, error: 'Invalid price' };

  const storeId = await db.member.storeOf(session.userId);              // 4. ownership from the DB
  const product = await db.product.findFirst({ where: { id: productId, storeId } });
  if (!product) return { ok: false, error: 'Not found' };

  await db.product.update({ where: { id: product.id }, data: { price } });
  updateTag(`product-${product.id}`);
  return { ok: true };                                                  // 5. minimal return value
}
```

## File uploads

`FormData` mein files `File` objects ki tarah aati hain. `<input type="file" name="avatar">` + `<form action={uploadAvatar}>`:

```ts
// app/settings/actions.ts
'use server';
import { revalidatePath } from 'next/cache';

declare function getSession(): Promise<{ userId: string } | null>;
declare const storage: { put(key: string, bytes: ArrayBuffer, contentType: string): Promise<string> };
declare const db: { user: { setAvatar(userId: string, url: string): Promise<void> } };

const MAX_BYTES = 2 * 1024 * 1024;
const ALLOWED = new Set(['image/png', 'image/jpeg', 'image/webp']);

export async function uploadAvatar(formData: FormData): Promise<{ ok: boolean; error?: string }> {
  const session = await getSession();
  if (!session) return { ok: false, error: 'Please log in' };

  const file = formData.get('avatar');
  if (!(file instanceof File) || file.size === 0) return { ok: false, error: 'Choose a file' };
  if (file.size > MAX_BYTES) return { ok: false, error: 'Max 2 MB' };
  if (!ALLOWED.has(file.type)) return { ok: false, error: 'PNG, JPEG or WebP only' };   // also sniff bytes in real code

  const url = await storage.put(`avatars/${session.userId}`, await file.arrayBuffer(), file.type);
  await db.user.setAvatar(session.userId, url);
  revalidatePath('/settings');
  return { ok: true };
}
```

```ts
// next.config.ts
import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  experimental: {
    serverActions: {
      bodySizeLimit: '3mb',                         // default is 1 MB
      allowedOrigins: ['shop.example.com'],         // extra trusted hosts behind a proxy/CDN
    },
  },
};

export default nextConfig;
```

Badi files (videos, 100 MB+) Server Action se mat bhejo: woh tumhare Next server ki memory aur request time khaate hain. Object storage ka **presigned upload URL** do (action se URL generate karo), browser seedha S3 jaisi storage pe upload kare.

## Spring se comparison

Same feature ("product ka price update karo") Spring Boot mein:

```java nocheck
public record PriceUpdate(@NotNull @Positive @Max(1_000_000) BigDecimal price) {}

@RestController
@RequestMapping("/api/products")
class ProductController {
    private final ProductService service;
    ProductController(ProductService service) { this.service = service; }

    @PostMapping("/{id}/price")
    @PreAuthorize("hasRole('ADMIN') and @storeGuard.ownsProduct(authentication, #id)")
    ResponseEntity<Map<String, Object>> updatePrice(@PathVariable String id,
                                                    @Valid @RequestBody PriceUpdate body) {
        service.updatePrice(id, body.price());       // @CacheEvict(value = "product", key = "#id") inside
        return ResponseEntity.ok(Map.of("ok", true));
    }
}
```

| Concern | Spring Boot | Server Action |
|---|---|---|
| Endpoint | `@PostMapping("/api/products/{id}/price")`, URL tum chunte ho | `'use server'` function; framework POST endpoint + action ID banata hai |
| Input binding | `@RequestBody` JSON → DTO (Jackson) | `FormData` ya serialized args |
| Validation | `@Valid` + Bean Validation annotations, `MethodArgumentNotValidException` → 400 | Khud likho (Zod/Valibot ya hand-rolled), errors **return** karo |
| AuthN | Spring Security filter chain (JWT/session) har request pe | Tumhe action ke andar `getSession()` call karna hai; framework kuch enforce nahi karta |
| AuthZ | `@PreAuthorize`, method security | Action ke andar if-checks (ya DAL function mein) |
| CSRF | Spring Security CSRF token (session apps) ya stateless JWT mein off | `Origin` vs `Host` check built-in + POST-only |
| Cache invalidation | `@CacheEvict` | `updateTag` / `revalidateTag` / `revalidatePath` |
| Response | JSON; frontend khud UI update kare | Return value **+ re-rendered UI** ek hi response mein |
| Client call | `fetch('/api/...')` + CORS (agar alag origin) | `import` karke function call; same origin, koi CORS nahi |
| Versioning / external clients | Haan (mobile app, partners) | Nahi: IDs build ke saath badalte hain. External clients ke liye Route Handler ya Spring API |

Sabse bada mindset shift: Spring mein security **default-on** hai (filter chain sab requests pe), Server Actions mein **default-off** hai: har action mein khud check likhna hai. Isliye DAL pattern use karo jahan har data function khud auth check kare.

## Interview traps: "kya hoga?"

### Trap 1: page pe auth check, action mein nahi

```tsx
// app/admin/users/page.tsx
import { redirect } from 'next/navigation';

declare function getSession(): Promise<{ userId: string; role: 'admin' | 'member' } | null>;
declare const db: { user: { delete(id: string): Promise<void> } };

async function deleteUser(formData: FormData) {
  'use server';
  await db.user.delete(String(formData.get('userId')));   // no check here
}

export default async function AdminUsers() {
  const session = await getSession();
  if (session?.role !== 'admin') redirect('/login');      // only the PAGE is protected
  return (
    <form action={deleteUser}>
      <input name="userId" />
      <button type="submit">Delete</button>
    </form>
  );
}
```

**Answer:** Koi bhi logged-in member (ya bina login ka attacker, agar action ID mil jaaye) seedha POST karke users delete kar sakta hai. Page ka check sirf **render** ko rokta hai; action ek alag HTTP endpoint hai jo page render se guzarta hi nahi. Fix: `deleteUser` ke andar session + role check (aur destructive action pe audit log). Model ke case 2/4 yahi dikhate hain.

### Trap 2: `redirect` try/catch ke andar

`redirect` ek special error throw karke kaam karta hai. Model:

```ts run
// A MODEL of next/navigation's redirect(): it works by throwing a special error
class RedirectError extends Error { constructor(public url: string) { super('NEXT_REDIRECT'); } }
function redirect(url: string): never { throw new RedirectError(url); }

// What the framework does around your action
async function runAction(action: () => Promise<unknown>) {
  try {
    const result = await action();
    return `returned ${JSON.stringify(result)}, user stays on the page`;
  } catch (e) {
    if (e instanceof RedirectError) return `navigates to ${e.url}`;
    return `error boundary: ${(e as Error).message}`;
  }
}

async function saveBuggy() {
  try {
    // ...db write succeeded...
    redirect('/orders/42');
  } catch (e) {
    console.log('  catch swallowed:', (e as Error).message);
    return { error: 'Something went wrong' };
  }
}

async function saveFixed() {
  try {
    // ...db write succeeded...
  } catch (e) {
    return { error: 'Something went wrong' };
  }
  redirect('/orders/42');            // outside try: the framework sees the redirect
}

console.log('buggy:', await runAction(saveBuggy));
console.log('fixed:', await runAction(saveFixed));
```

```output
  catch swallowed: NEXT_REDIRECT
buggy: returned {"error":"Something went wrong"}, user stays on the page
fixed: navigates to /orders/42
```

**Answer:** Order save ho gaya par user ko "Something went wrong" dikha aur redirect nahi hua: tumhare `catch` ne redirect ka control-flow error nigal liya. Fix: `redirect()` ko `try/catch` ke bahar rakho, ya catch ki pehli line mein `unstable_rethrow(e)` (`next/navigation`), jo Next ke internal errors (`redirect`, `notFound`, ...) ko aage phenk deta hai. `notFound()` ke saath bhi yahi trap hai.

### Trap 3: revalidate bhool gaye

```ts
// app/todos/actions.ts
'use server';
declare const db: { todo: { create(args: { data: { text: string } }): Promise<unknown> } };

export async function addTodo(formData: FormData) {
  await db.todo.create({ data: { text: String(formData.get('text')) } });
  // no updateTag / revalidatePath / refresh
}
```

**Answer:** Todo DB mein chala gaya, par list wahi purani dikhti hai jab tak user hard refresh na kare (aur cached data ho toh uske baad bhi). Action ne koi revalidation nahi ki, toh response mein naya UI nahi aaya aur Next ka client router purana RSC payload hi dikhata raha. Fix: `updateTag('todos')` (agar list `cacheTag('todos')` se cached hai) ya `revalidatePath('/todos')`; uncached data ke liye `refresh()`.

### Trap 4: non-serializable return value

```ts
// app/cart/actions.ts
'use server';
class Money {
  constructor(public paise: number) {}
  format() { return `Rs ${(this.paise / 100).toFixed(2)}`; }
}

export async function cartTotal() {
  return { total: new Money(129900), recalc: () => 0 };   // class instance + function
}
```

**Answer:** Return value browser tak serialize hoke jaata hai. Function (`recalc`) aur custom class instance (`Money`) serializable nahi: React error deta hai. Plain data lautao: `{ totalPaise: 129900, totalLabel: 'Rs 1299.00' }`. `Date`, `Map`, `Set`, `BigInt` chalte hain. Yahi rule Server Component se Client Component ko diye props pe bhi hai ([react-10](#/topic/react-10)).

### Trap 5: reads ke liye Server Actions

```tsx
// app/search/search-box.tsx
'use client';
import { useState, useTransition } from 'react';

// stand-in for: import { searchProducts } from './actions'   ('use server' file)
declare function searchProducts(q: string): Promise<string[]>;

export function SearchBox() {
  const [results, setResults] = useState<string[]>([]);
  const [, startTransition] = useTransition();
  return (
    <>
      <input onChange={e => {
        const q = e.target.value;
        startTransition(async () => {
          const r = await searchProducts(q);
          startTransition(() => setResults(r));
        });
      }} />
      <ul>{results.map(r => <li key={r}>{r}</li>)}</ul>
    </>
  );
}
```

**Answer:** Chalega, par galat tool hai. (1) Server Actions ek client se **sequential** dispatch hote hain: har keystroke ka action pichhle ke khatam hone ka wait karega, typing lag karegi, aur results queue mein purane order mein aayenge. (2) POST hai, toh HTTP/CDN cache nahi, TanStack Query jaisi dedupe/caching nahi. (3) Actions mutations ke liye designed hain. Reads ke liye: Server Component (search query URL `searchParams` mein), ya `GET` Route Handler + client fetching with debounce ([js-10](#/topic/js-10)) and cancellation.

### Trap 6: error ke baad form khaali

```tsx run dom
import { useActionState } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

async function subscribe(prev: string, formData: FormData): Promise<string> {
  const email = String(formData.get('email'));
  return email.includes('@') ? `Subscribed ${email}` : 'Invalid email';
}

function Newsletter() {
  const [message, formAction] = useActionState(subscribe, '');
  return (
    <form action={formAction}>
      <input name="email" aria-label="email" />
      <button type="submit">Subscribe</button>
      <p>{message}</p>
    </form>
  );
}

const user = userEvent.setup();
render(<Newsletter />);
const input = screen.getByLabelText('email') as HTMLInputElement;
await user.type(input, 'asha.example.com');
console.log('typed:', JSON.stringify(input.value));
await user.click(screen.getByRole('button'));
await screen.findByText('Invalid email');
console.log('after the error:', JSON.stringify(input.value), '| message:', screen.getByText('Invalid email').textContent);
```

```output
typed: "asha.example.com"
after the error: "" | message: Invalid email
```

**Answer:** Action ne error **return** kiya, toh React ke liye action "successfully" complete hua, aur React 19 ne uncontrolled form ko **reset** kar diya: user ka typed email gayab, use dobara type karna padega. Fix: action se submitted values bhi state mein lautao aur `defaultValue={state.values.email}` lagao (upar wala `NewPost` demo), ya input ko controlled banao.

### Trap 7: double submit on a payment

```ts
// app/checkout/actions.ts
'use server';
declare const db: { order: { create(args: { data: { userId: string; cartId: string } }): Promise<{ id: string }> } };
declare const payments: { charge(orderId: string): Promise<void> };
declare function getSession(): Promise<{ userId: string } | null>;

export async function placeOrder(cartId: string) {
  const session = await getSession();
  if (!session) throw new Error('Unauthorized');
  const order = await db.order.create({ data: { userId: session.userId, cartId } });
  await payments.charge(order.id);
}
```

**Answer:** Slow network pe user ne "Place order" do baar dabaya, ya pehli request timeout hui aur browser/user ne retry kiya: do orders, do charges. Next ka sequential dispatch ek tab ke andar clicks ko queue karta hai, **rokta nahi**; doosra tab ya direct POST toh bilkul nahi rukta. Fix: UI mein pending pe disable (`useFormStatus`), aur server pe **idempotency**: checkout page render pe ek idempotency key (UUID) form mein, `orders.idempotency_key` pe unique constraint, duplicate aaye toh pehla order return karo. Payment provider ko bhi wahi key do ([hld-17](#/topic/hld-17)).

### Trap 8: client se `Promise.all` actions

```tsx
// app/bulk/bulk-buttons.tsx
'use client';
import { startTransition } from 'react';

declare function archive(id: string): Promise<void>;   // a Server Action

export function ArchiveAll({ ids }: { ids: string[] }) {
  return (
    <button onClick={() => startTransition(async () => {
      await Promise.all(ids.map(id => archive(id)));    // 50 ids
    })}>
      Archive {ids.length}
    </button>
  );
}
```

**Answer:** Developer sochta hai 50 parallel requests; Next client inhe **ek-ek karke** bhejta hai (sequential dispatch), toh 50 round trips line mein, aur har ek apna re-render bhi la sakta hai. Fix: ek action `archiveMany(ids)` jo server pe ek batch query (`UPDATE ... WHERE id IN (...)`) chalaye, authorization ke saath ki saare ids is user ke hain.

::: card
@q App Router mein data fetching ka default tareeka kya hai?
@a Server Components (async functions) mein seedha `await fetch(...)` ya direct DB/ORM query, ek Data Access Layer ke through. Koi `useEffect` ya API layer nahi; secrets aur heavy libraries server pe rehte hain; Client Components ko sirf zaroori serializable data props mein. Client-side fetching (TanStack Query) sirf interactive/live cases ke liye.
:::

::: card
@q Request waterfall kya hai aur kaise todte ho?
@a Independent requests ka ek ke baad ek chalna (sequential awaits, ya component nesting jahan child ka fetch parent ke await ke baad hi start hota hai). Fix: `Promise.all`, kaam pehle start karke baad mein await (preload), siblings ko alag `<Suspense>` mein, promise ko child tak prop mein bhejna. Dependent calls ka wait zaroori hai, par baaki ko unke saath parallel chalao. JPA N+1 jaisa bug hai.
:::

::: card
@q `React.cache` kya karta hai aur `'use cache'` se kaise alag hai?
@a `React.cache(fn)` per-request memoization: ek server request ke andar same args pe fn ek baar chalta hai (user/session jaise duplicate DB calls hatane ke liye); request khatam, cache khatam. Sirf Server Components mein kaam karta hai, client build mein pass-through hai. `'use cache'` Next ka cross-request persistent cache hai (`cacheLife`, `cacheTag`, revalidation ke saath).
:::

::: card
@q Next.js mein `fetch` memoization kya hai?
@a Same URL + options wale GET `fetch` ek render pass ke andar (layouts, pages, generateMetadata, components) automatically ek hi baar chalte hain aur result share hota hai. Ye persistent caching nahi hai; request khatam toh khatam. Route Handlers mein lagoo nahi hota.
:::

::: card
@q Server se client tak promise kaise bhejte ho aur kyun?
@a Server Component promise banata hai par await nahi karta, aur Client Component ko prop mein deta hai; client `use(promise)` se padhta hai, `<Suspense>` ke andar. Fetch server pe jaldi start hota hai, shell block nahi hota, aur data interactive client component tak stream hota hai. Client pe render ke dauraan naya promise banake `use()` mat karo.
:::

::: card
@q Server Action kya hai, andar se?
@a `'use server'` wala async function (React Server Function). Compiler implementation server pe rakhta hai aur client bundle mein ek reference (encrypted action ID + dispatcher) deta hai. Call = page URL pe POST with serialized args; server ID se function chalata hai aur serialized return value (aur revalidate/redirect kiya toh naya RSC payload) ek hi response mein bhejta hai.
:::

::: card
@q File-level aur inline `'use server'` mein farak?
@a File ke top pe: saare exports Server Functions, sirf async functions export ho sakte hain; Client Components inhe import kar sakte hain. Inline: Server Component ke andar function body ke top pe; outer scope ke variables close over kar sakta hai (Next unhe encrypt karke client ko bhejta hai). Client Component ke andar inline Server Function define nahi kar sakte.
:::

::: card
@q Server Actions ke saath progressive enhancement kya hai?
@a Server Component mein `<form action={serverAction}>` JS load hone se pehle bhi normal HTML form POST ki tarah kaam karta hai. JS aane ke baad React submit intercept karke bina full reload ke action chalata hai. `bind` se extra args bhi progressive enhancement ke saath kaam karte hain. Isse hydration se pehle ke clicks bhi kaam karte hain.
:::

::: card
@q `useActionState` kya deta hai aur action ka signature kaise badalta hai?
@a `const [state, formAction, isPending] = useActionState(action, initialState)`. Action ab `(prevState, formData)` leta hai aur naya state return karta hai (errors, message, submitted values). `formAction` ko `<form action>` ya `formAction` mein lagao. Optional teesra arg `permalink` progressive enhancement ke liye.
:::

::: card
@q `useFormStatus` kya hai aur kahan call karna padta hai?
@a `react-dom` ka hook jo parent `<form>` ka status deta hai: `{ pending, data, method, action }`. Form ke **andar** render hone wale child component mein hi kaam karta hai (form wale component mein nahi). Reusable submit buttons / spinners ke liye.
:::

::: card
@q Server Action mein error return karein ya throw?
@a Expected errors (validation, "email taken", out of stock) return karo as state, taaki form ke paas dikhein. Unexpected (DB down, bug) throw karo: nearest error boundary pakadta hai aur production mein message chhupa ke sirf digest bhejta hai. `redirect()`/`notFound()` khud throw karte hain, unhe pakdo mat.
:::

::: card
@q `redirect()` ko try/catch ke andar kyun nahi rakhna chahiye?
@a `redirect` ek special `NEXT_REDIRECT` error throw karke kaam karta hai. try ke andar ho toh tumhara catch use nigal leta hai: mutation ho jaata hai par navigation nahi. Use try ke bahar rakho (revalidation calls usse pehle), ya catch mein `unstable_rethrow(e)` pehle call karo.
:::

::: card
@q Mutation ke baad `updateTag`, `revalidateTag(tag, 'max')`, `revalidatePath` aur `refresh` mein se kya chunoge?
@a User ko apna change turant dikhna hai: `updateTag` (sirf Server Actions, turant expire + same response mein re-render). Doosron ke liye thoda stale chalega: `revalidateTag(tag, 'max')` (SWR, immediate re-render nahi; Route Handlers mein bhi). Ek page affected: `revalidatePath`. Data cache mein tha hi nahi: `refresh()`. Webhook se turant: `revalidateTag(tag, { expire: 0 })`.
:::

::: card
@q `useOptimistic` failure pe rollback kaise karta hai?
@a Optimistic value sirf transition/action chalne tak dikhti hai. Transition khatam hone pe React optimistic updates hata deta hai aur base (confirmed) state dikhata hai. Success pe tum confirmed state update karte ho; failure pe nahi karte, toh UI apne aap purani value pe aa jaati hai. Error message alag state mein dikhao.
:::

::: card
@q Server Actions secure kaise karte ho?
@a Har action public POST endpoint hai: andar authN + authZ (ownership/role DB se), schema validation, client ke IDs/hidden fields pe bharosa nahi (owner/price/role session/DB se), minimal return values, expensive actions pe rate limiting, payments jaise actions pe idempotency keys, uploads pe size/type checks. Next ka CSRF Origin check, encrypted IDs aur body limit sirf framework-level baseline hain.
:::

::: card
@q Next.js Server Actions ko CSRF se kaise bachata hai?
@a Actions sirf POST se invoke hote hain, aur Next request ka `Origin` header `Host` (ya `X-Forwarded-Host`) se compare karta hai; mismatch reject. SameSite cookies bhi madad karti hain. Reverse proxy/CDN alag host se aaye toh `experimental.serverActions.allowedOrigins` mein trusted hosts do.
:::

::: card
@q Route Handler, Server Action aur Server Component fetch kab use karoge?
@a Reads: Server Component. UI se mutations: Server Action (form/startTransition, revalidation ke saath ek round trip). Public/external API, webhooks, mobile clients, cacheable GET endpoints, streaming responses: Route Handler. Spring Boot backend ho toh Next ko BFF banao: browser → Next (same origin, koi CORS nahi) → Spring server-to-server with token.
:::

::: card
@q BFF pattern Next.js + Spring Boot ke saath kya fayda deta hai?
@a Browser sirf Next se baat karta hai (same origin), toh CORS khatam; tokens httpOnly cookie/session mein rehte hain, JS tak nahi; Next kai Spring calls ko parallel karke UI ke shape ka response banata hai; Spring API private network pe reh sakti hai. Spring ko phir bhi token verify karna hai (defence in depth).
:::

::: card
@q Server Actions client se parallel kyun nahi chalte?
@a Next ka client dispatcher ek client ke actions ko ek-ek karke bhejta hai, taaki har action ke baad aaya re-rendered UI consistent rahe. Isliye `Promise.all([a(), b()])` sequential chalega; reads ke liye actions mat use karo, aur bulk kaam ek hi action (batch query) mein karo. Server khud actions queue nahi karta.
:::

::: card
@q Spring ke `@PostMapping` + `@Valid` + `@PreAuthorize` se Server Action kaise compare hota hai?
@a Spring mein security default-on hai (filter chain), validation annotations se, authZ `@PreAuthorize` se, response JSON. Server Action mein framework sirf CSRF Origin check + POST deta hai; authN/authZ/validation tumhe action ke andar khud likhni hai (DAL mein centralise karo). Fayda: koi URL/DTO/CORS nahi, aur return value + fresh UI ek response mein. Versioned external API ke liye Spring/Route Handler hi sahi.
:::

::: quiz
@q Teen independent queries 100, 150 aur 50 ms ki hain. Sequential `await` vs `Promise.all` mein total time kitna?
@options
- 300 ms vs 100 ms
- 150 ms vs 150 ms
- 300 ms vs 150 ms
- 300 ms vs 300 ms
@answer 3
@explain Sequential = sum (100 + 150 + 50). `Promise.all` sab ek saath start karta hai, toh total = sabse lamba (150).
:::

::: quiz
@q Ek layout aur do components teeno `getUser(id)` call karte hain jo `React.cache` mein wrapped DB query hai. Ek request mein DB query kitni baar chalegi?
@options
- Ek baar
- Teen baar
- Zero, result build time pe cache hai
- Har deploy pe ek baar
@answer 1
@explain `React.cache` Server Components mein per-request memoization karta hai: same args, same request = ek call. Agli request pe phir ek baar. (Client build ya plain script mein ye pass-through hota.)
:::

::: quiz
@q Server Action ke baare mein kaunsa statement sahi hai?
@options
- Ye sirf usi page se call ho sakta hai jahan import hua, isliye auth check page pe kaafi hai
- Ye ek public POST endpoint hai; authentication aur authorization action ke andar check karni chahiye
- Next.js automatically session check karta hai
- Action IDs permanent hote hain, isliye mobile app inhe call kar sakti hai
@answer 2
@explain Koi bhi jiske paas action reference hai woh seedha POST kar sakta hai, page render se guzre bina. Next sirf CSRF Origin check, encrypted IDs aur body limit deta hai; IDs builds ke saath badalte hain.
:::

::: quiz
@q Ye code: `try { await db.save(x); redirect('/done'); } catch (e) { return { error: 'failed' }; }`. Kya hoga?
@options
- Save hoga aur `/done` pe redirect
- Save nahi hoga
- Build error
- Save hoga, par redirect ka error catch mein pakda jaayega aur user ko 'failed' dikhega
@answer 4
@explain `redirect` throw karke kaam karta hai; catch ne use nigal liya. `redirect` ko try ke bahar rakho ya `unstable_rethrow(e)` use karo.
:::

::: quiz
@q User ne apna profile update kiya; redirect ke baad use turant naya data dikhna chahiye. Server Action mein kya call karoge?
@options
- `updateTag('profile-' + userId)`
- `revalidateTag('profile-' + userId, 'max')`
- Kuch nahi
- `export const revalidate = 0`
@answer 1
@explain `updateTag` read-your-own-writes ke liye hai: tag turant expire aur fresh data. `'max'` profile ke saath `revalidateTag` stale-while-revalidate karta hai, toh pehli read purana data de sakti hai.
:::

::: quiz
@q `useFormStatus()` ko us component mein call kiya jo khud `<form>` render karta hai. `pending` kya dega?
@options
- Sahi pending state
- Error throw karega
- Hamesha `false`, kyunki ye sirf parent form ka status padhta hai; ise form ke andar ke child component mein call karna hai
- `undefined`
@answer 3
@explain `useFormStatus` context ki tarah parent `<form>` ko dekhta hai. Form render karne wala component us form ka child nahi hai, isliye use status nahi milta. Submit button ko alag component banao.
:::

::: quiz
@q Ek action error return karta hai (`useActionState` ke saath, uncontrolled inputs, koi `defaultValue` from state nahi). React 19 mein input ka kya hota hai?
@options
- User ka typed text waisa hi rehta hai
- Form reset ho jaata hai aur typed text gayab ho jaata hai
- Input disabled ho jaata hai
- React error throw karta hai
@answer 2
@explain Action complete hone ke baad React 19 uncontrolled form reset karta hai, chahe tumne error return kiya ho. Submitted values state mein lautao aur `defaultValue` mein lagao, ya controlled inputs use karo.
:::

::: quiz
@q Client se `Promise.all(ids.map(id => archive(id)))` jahan `archive` ek Server Action hai. Kya hoga?
@options
- Saare requests parallel jaayenge
- Sirf pehla chalega
- Build error
- Next ka client inhe ek-ek karke bhejega (sequential dispatch), toh ye slow hoga
@answer 4
@explain Next ek client ke Server Actions sequential dispatch karta hai taaki UI consistent rahe. Bulk kaam ke liye ek action jo server pe batch query chalaye.
:::

::: quiz
@q Server Action se kaunsa return value safe hai (serialize ho jaayega)?
@options
- `{ total: new Money(129900) }` jahan Money ek custom class hai
- `{ ok: true, createdAt: new Date(), tags: new Set(['a']) }`
- `{ recalc: () => 0 }`
- Poori DB row including `passwordHash`
@answer 2
@explain Plain objects, `Date`, `Set`, `Map` serializable hain. Custom class instances aur normal functions nahi. Poori row serialize ho jaayegi par browser tak secrets leak karegi: kabhi mat lautao.
:::

::: quiz
@q Next.js app ek Spring Boot API se data leti hai. Browser seedha Spring ko call karta tha aur CORS errors aate the. BFF approach mein kya badlega?
@options
- Spring mein `@CrossOrigin("*")` lagana padega
- Server Components/Route Handlers server-to-server Spring ko call karenge; browser sirf same-origin Next se baat karega, toh CORS ka sawaal hi nahi
- Browser ko token localStorage mein rakhna padega
- Spring ko auth check band karna hoga
@answer 2
@explain CORS browser ka rule hai; server-to-server calls pe lagta hi nahi. Token httpOnly cookie/session mein rehta hai aur Next use aage bhejta hai. Spring phir bhi token verify kare.
:::
