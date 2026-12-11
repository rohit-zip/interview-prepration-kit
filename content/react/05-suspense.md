# Suspense, lazy & error boundaries

Har React app do "unhappy" states se joojhta hai: **abhi data/code aaya nahi** (loading) aur **kuch toot gaya** (error). Purane tareeke mein har component apna `isLoading` aur `error` flag rakhta tha, aur poora page spinners ka mela ban jaata tha. React ne in dono ke liye declarative boundaries di hain: `<Suspense>` loading ke liye, aur error boundary errors ke liye. Dono ka idea same hai, jaise Java mein `try/catch`: neeche kahin bhi problem aaye, sabse paas wali boundary sambhal leti hai. Is chapter mein: loading-state ka mess aur request waterfalls, Suspense ka mental model (suspend hona andar se kya hai), `React.lazy` se code splitting, boundaries kahan lagayein (granularity, nesting, layout shift), React 19 ka `use(promise)` aur promise ko stable kyun rakhna padta hai, Suspense + transitions, SSR streaming (`renderToPipeableStream` ka asli output), error boundaries (class component kyun, kya pakadte hain aur kya nahi, reset kaise), React 19 ke root error callbacks, Next.js ki `loading.tsx` / `error.tsx` / `global-error.tsx` files, data fetching ke practical options, aur traps. Saare `run dom` examples React 19.3 ke **development build** pe jsdom mein chalaye gaye hain (jaise `next dev`); React ki dev warnings stderr pe jaati hain aur yahan nahi dikhti.

## Problem: har jagah loading state, aur waterfalls

`useEffect` + `fetch` wala classic pattern socho. Har component khud fetch karta hai, khud `loading` flag rakhta hai:

```tsx
import { useEffect, useState } from 'react';

type User = { id: number; name: string };

export function UserCard({ id }: { id: number }) {
  const [user, setUser] = useState<User | null>(null);
  const [error, setError] = useState<Error | null>(null);

  useEffect(() => {
    let ignore = false;
    fetch(`/api/users/${id}`)
      .then(r => r.json() as Promise<User>)
      .then(u => { if (!ignore) setUser(u); }, e => { if (!ignore) setError(e); });
    return () => { ignore = true; };
  }, [id]);

  if (error) return <p>Could not load user</p>;
  if (!user) return <p>Loading...</p>;
  return <h2>{user.name}</h2>;
}
```

Teen dikkatein:

1. **Boilerplate har jagah.** Har component mein wahi teen states (`data`, `loading`, `error`) aur race condition se bachne ka `ignore` flag ([react-02](#/topic/react-02) mein effects ka cleanup).
2. **Spinner ka mela.** Page pe 6 components hain toh 6 alag spinners, alag-alag time pe gaayab hote hain, aur layout baar-baar khisakta hai.
3. **Waterfall.** Child tabhi mount hota hai jab parent ka data aa jaaye, aur child ka fetch uske *baad* start hota hai. Calls parallel ho sakti thi par sequential ho gayi. Ye JPA ke N+1 jaisa hi smell hai: har level apni query tab chalata hai jab upar wala khatam ho.

Waterfall ko chala ke dekho. `inFlight` count karta hai ki ek saath kitni requests chal rahi thi:

```tsx run dom
import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { act } from '@testing-library/react';

let inFlight = 0, maxInFlight = 0;
const log: string[] = [];
function fakeFetch<T>(name: string, value: T, ms: number): Promise<T> {
  log.push(`start ${name}`);
  inFlight++; maxInFlight = Math.max(maxInFlight, inFlight);
  return new Promise(r => setTimeout(() => { inFlight--; log.push(`done  ${name}`); r(value); }, ms));
}

// Fetch-on-render: Posts mounts only after Profile has its user
function Posts({ userId }: { userId: number }) {
  const [posts, setPosts] = useState<string[] | null>(null);
  useEffect(() => { fakeFetch('posts', ['p1', 'p2'], 10).then(setPosts); }, [userId]);
  return <p>{posts ? posts.length + ' posts' : 'Loading posts...'}</p>;
}
function Profile() {
  const [user, setUser] = useState<{ id: number; name: string } | null>(null);
  useEffect(() => { fakeFetch('user', { id: 1, name: 'Asha' }, 10).then(setUser); }, []);
  if (!user) return <p>Loading user...</p>;
  return <div><h2>{user.name}</h2><Posts userId={user.id} /></div>;
}

const el = document.createElement('div');
await act(async () => createRoot(el).render(<Profile />));
while (!el.textContent!.includes('posts') || el.textContent!.includes('Loading')) {
  await act(async () => { await new Promise(r => setTimeout(r, 15)); });  // let timers fire, flush updates
}
console.log(log.join('\n'));
console.log('max requests in flight:', maxInFlight);
console.log(el.innerHTML);
```

```output
start user
done  user
start posts
done  posts
max requests in flight: 1
<div><h2>Asha</h2><p>2 posts</p></div>
```

`maxInFlight` 1 hai: dono calls ek-ke-baad-ek chali, total time = dono ka sum. Posts ko sirf `userId` chahiye tha, jo shayad URL se pehle hi pata tha. Is chapter ke end mein dekhenge ki fetches ko **render se pehle start** karna (render-as-you-fetch) waterfall kaise todta hai. Suspense loading UI ko declarative banata hai, par waterfall apne aap nahi todta: woh kaam "fetch kab start hua" ka hai.

## Suspense kya hai: mental model

`<Suspense fallback={...}>` ek component hai jo kehta hai: "mere andar ka koi bhi child abhi render nahi ho sakta (code ya data ready nahi), toh tab tak `fallback` dikhao. Jab ready ho jaaye, asli content dikhao."

```tsx
import { Suspense, type ReactNode } from 'react';

export function ProductPage({ details, reviews }: { details: ReactNode; reviews: ReactNode }) {
  return (
    <main>
      {details}
      <Suspense fallback={<p>Loading reviews...</p>}>
        {reviews}
      </Suspense>
    </main>
  );
}
```

Child jab render ke beech kehta hai "main abhi nahi ban sakta, ye promise pura hone ka wait karo", use **suspend** karna kehte hain. React us render ko chhod deta hai, sabse paas ki `<Suspense>` boundary ka fallback dikhata hai, promise pe subscribe karta hai, aur promise settle hone pe us subtree ko **dobara render** karta hai.

Andar se ye kaise hota hai? Ek toy model dekho. Ye React ka asli code **nahi** hai, bas idea hai: component ek promise "throw" karta hai, renderer use pakadta hai jaise `catch` block, fallback dikhata hai, aur promise poora hone pe retry karta hai.

```js run
// A TOY model of Suspense, not React's real implementation.
const cache = new Map();

function readUser(id) {
  const entry = cache.get(id);
  if (!entry) {
    const promise = new Promise(r => setTimeout(() => r({ name: 'Asha' }), 10))
      .then(user => { cache.set(id, { status: 'done', user }); });
    cache.set(id, { status: 'pending', promise });
    throw promise;                              // "suspend": I cannot render yet
  }
  if (entry.status === 'pending') throw entry.promise;
  return entry.user;
}

function Greeting() {
  return `<h1>Hello ${readUser(1).name}</h1>`;
}

let attempt = 0;
function renderWithSuspense(component, fallback) {
  attempt++;
  try {
    console.log(`render ${attempt}:`, component());
  } catch (thrown) {
    if (typeof thrown?.then !== 'function') throw thrown;   // a real error: not our job
    console.log(`render ${attempt}:`, fallback, '(suspended, waiting for the promise)');
    thrown.then(() => renderWithSuspense(component, fallback));  // retry when it settles
  }
}

renderWithSuspense(Greeting, '<p>Loading...</p>');
```

```output
render 1: <p>Loading...</p> (suspended, waiting for the promise)
render 2: <h1>Hello Asha</h1>
```

Is model se teen baatein samajh aati hain:

- Suspend hona ek **control-flow jump** hai, `throw` jaisa: component ka baaki code nahi chalta, aur React nearest boundary tak "unwind" karta hai. Isliye boundary ko **upar** hona chahiye, jaise `catch` ko `try` ke bahar.
- Retry pe component **shuru se** chalta hai. Isliye data kahin **bahar cache** mein hona chahiye (yahan `cache` Map), component ke andar nahi.
- React 19 ka asli mechanism `use()` hai. Andar React ek special internal exception use karta hai aur promise ko track karta hai, tumhe kuch throw nahi karna.

::: warn
Apne code mein khud promise `throw` mat karo. Ye React ka undocumented internal contract tha (React 18 ke zamane ki libraries isi pe bani thi) aur officially supported nahi hai. Suspend karne ke supported tareeke: `React.lazy`, `use(promise)`, aur Suspense-enabled frameworks/libraries (Next.js App Router, TanStack Query ka `useSuspenseQuery`, Relay).
:::

| Kya suspend karta hai | Kya suspend **nahi** karta |
|---|---|
| `lazy()` component jiska code abhi load ho raha hai | `useEffect` ke andar fetch (woh render ke baad chalta hai) |
| `use(promise)` jab promise pending ho | Event handler mein fetch |
| Next.js mein async Server Component (server pe) | Tumhara khud ka `isLoading` state |
| Suspense-enabled library hooks (`useSuspenseQuery`) | `fetch()` ko component body mein bina `use` ke call karna |

Java analogy: `try/catch` exceptions ke liye boundary hai; `<Suspense>` "abhi ready nahi" ke liye boundary hai. Dono mein handling component ke **bahar** likha jaata hai, aur beech ke components ko pata bhi nahi hota.

## `React.lazy` aur dynamic `import()`: code splitting

Bundler (Turbopack, webpack, Vite) normally saara code ek bade bundle mein daal deta hai. `import('./Chart')` (dynamic import) bundler ko signal hai: "isko alag **chunk** mein rakho, aur tab download karo jab ye line chale". `React.lazy` us promise ko ek component bana deta hai:

```tsx nocheck
import { lazy, Suspense } from 'react';

// Declared ONCE at module top level. './Chart' is your own file with a default export.
const Chart = lazy(() => import('./Chart'));

// Named export? Map it to { default: ... }
const Editor = lazy(() => import('./editor').then(m => ({ default: m.Editor })));

export function Dashboard() {
  return (
    <Suspense fallback={<p>Loading chart...</p>}>
      <Chart />
    </Suspense>
  );
}
```

Rules:

- `lazy(load)` ko ek function chahiye jo **promise of a module** de, jiska `default` ek component ho. Named export ke liye upar jaisa `.then(m => ({ default: m.X }))`.
- `load` tab tak call nahi hota jab tak component pehli baar render na ho. Phir result cache hota hai: doosri baar render pe dobara load nahi.
- Lazy component ko kahin upar `<Suspense>` chahiye, warna load hote waqt koi fallback nahi milega.

Chala ke dekho. Yahan `import()` ki jagah ek resolved promise hai (asli app mein ye network se chunk laata):

```tsx run dom
import { Suspense, lazy } from 'react';
import { render, screen } from '@testing-library/react';

let loads = 0;
function ChartImpl() {
  return <p>Chart loaded</p>;
}
// In a real app: lazy(() => import('./Chart'))
const Chart = lazy(() => {
  loads++;
  return Promise.resolve({ default: ChartImpl });
});

function Dashboard() {
  return (
    <Suspense fallback={<p>Loading chart...</p>}>
      <Chart />
    </Suspense>
  );
}

const first = render(<Dashboard />);
console.log('first commit :', first.container.innerHTML);
await screen.findByText('Chart loaded');
console.log('after load   :', first.container.innerHTML);
first.unmount();

const second = render(<Dashboard />);
console.log('second mount :', second.container.innerHTML);
console.log('load() called', loads, 'time(s)');
```

```output
first commit : <p>Loading chart...</p>
after load   : <p>Chart loaded</p>
second mount : <p>Chart loaded</p>
load() called 1 time(s)
```

Promise pehle se resolved tha, phir bhi pehli baar fallback dikha: `lazy` ko promise ka result tab pata chalta hai jab promise ka `then` chale (microtask, [js-06](#/topic/js-06)), aur tab tak render ruk chuka hota hai. Doosri mount pe module ka result cache mein tha, toh seedha content aaya, aur `load()` sirf ek baar chala.

### Kab split karo, kab nahi

| Split karo | Mat karo |
|---|---|
| Route-level pages (har route ek chunk; Next.js ye khud karta hai) | Chhote components (chunk ka HTTP overhead fayde se zyada) |
| Bhaari, kabhi-kabhi dikhne wali cheezein: chart library, rich-text editor, map, PDF viewer | Above-the-fold content jo pehli paint mein chahiye (lazy = extra round trip, LCP kharab) |
| Modal/drawer jo click pe khulta hai | Aisa component jo har page pe turant render hota hai |

**Preload trick:** click ka wait mat karo. Hover ya focus pe hi `import('./Editor')` call kar do; module system promise cache karta hai, toh baad mein `lazy` ko woh turant mil jaata hai:

```tsx nocheck
const loadEditor = () => import('./Editor');
const Editor = lazy(loadEditor);

<button onMouseEnter={loadEditor} onFocus={loadEditor} onClick={() => setOpen(true)}>
  Edit
</button>
```

Next.js mein `next/dynamic` (`dynamic(() => import('./Chart'), { loading: () => <p>...</p> })`) `lazy` + `Suspense` ka hi wrapper hai, aur Client Components ke liye kaam ka hai. App Router mein routes pehle se split hote hain, aur Server Components ka code client bundle mein jaata hi nahi ([react-10](#/topic/react-10)).

::: interview
"Code splitting kaise karte ho React mein?" Jawab: dynamic `import()` bundler ko alag chunk banane ko kehta hai; `React.lazy` us promise ko component banata hai; `<Suspense>` load hote waqt fallback dikhata hai. Route-level splitting sabse zyada fayda deti hai; bhaari, kabhi-kabhi use hone wale widgets doosre number pe. Saath mein bolo ki above-the-fold content lazy mat karo (LCP), aur hover pe preload kar sakte ho.
:::

## Boundaries kahan lagayein

Suspense boundary ek design decision hai: "kaunsi cheezein ek saath dikhni chahiye?" Ek boundary ke andar ke **saare** children ek unit hain: jab tak sab ready nahi, sabka fallback; ready hote hi sab ek saath.

| Placement | Kya hota hai |
|---|---|
| Ek boundary poore page pe | Sab ready hone tak full-page spinner. Simple, par ek slow widget poore page ko rok deta hai |
| Har chhote component pe apni boundary | "Popcorn" UI: 10 cheezein alag-alag time pe pop hoti hain, layout baar-baar hilta hai |
| **Meaningful sections pe** (header + main content ek saath, slow sidebar/reviews alag) | Sabse achha: page ka skeleton jaldi, slow parts apni jagah pe baad mein |

### Nested boundaries: bahar se andar reveal

Boundaries nest ho sakti hain. Rule: **andar wala content kabhi bahar wale se pehle nahi dikhta.** Neeche comments pehle aa gaye, phir bhi post ka header aane tak dono chhupe rahe:

```tsx run dom
import { Suspense, use } from 'react';
import { createRoot } from 'react-dom/client';
import { act } from '@testing-library/react';

// A deferred promise: the demo decides when the "request" finishes.
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(r => { resolve = r; });
  return { promise, resolve };
}
const header = deferred<string>();
const comments = deferred<string[]>();

function Header() {
  return <h1>{use(header.promise)}</h1>;
}
function Comments() {
  return <ul>{use(comments.promise).map(c => <li key={c}>{c}</li>)}</ul>;
}
function Post() {
  return (
    <Suspense fallback={<p>Loading post...</p>}>
      <Header />
      <Suspense fallback={<p>Loading comments...</p>}>
        <Comments />
      </Suspense>
    </Suspense>
  );
}

const el = document.createElement('div');
const root = createRoot(el);
await act(async () => root.render(<Post />));
console.log('1. nothing ready     :', el.innerHTML);
await act(async () => comments.resolve(['Nice', 'Agreed']));
console.log('2. comments ready    :', el.innerHTML);
await act(async () => header.resolve('Suspense 101'));
console.log('3. header ready too  :', el.innerHTML);
```

```output
1. nothing ready     : <p>Loading post...</p>
2. comments ready    : <p>Loading post...</p>
3. header ready too  : <h1>Suspense 101</h1><ul><li>Nice</li><li>Agreed</li></ul>
```

Ulta order hota (header pehle) toh step 2 mein header + "Loading comments..." dikhta. Ye wahi behaviour hai jo tum chahte ho: page ka frame pehle, details baad mein, aur kabhi "comments hain par post nahi".

### Layout shift se bacho

Fallback aur asli content ka size alag ho toh content aate hi page koodta hai (CLS, Core Web Vitals, [js-11](#/topic/js-11)). Isliye:

- Fallback **skeleton** banao jo asli content jitni jagah le (same height ke grey blocks), "Loading..." text nahi.
- Images/charts ke liye fixed `width`/`height` ya `aspect-ratio`.
- Boundary aisi jagah lagao jahan content ke aane se upar ka kuch na khiske (page ke neeche wale sections, ya fixed-size cards).

### Fallback flash

Data 50 ms mein aa gaya toh 50 ms ke liye skeleton dikhna "flicker" lagta hai. Do upaay: jo content **pehle se dikh raha hai** usse fallback se replace hone se bachao (transitions, aage), aur boundaries itni granular mat rakho ki har chhoti cheez flash kare. React khud bhi nested boundaries ke reveal ko thoda throttle karta hai taaki cheezein ek saath khulein, par is timing pe logic mat banao.

## `use(promise)`: Suspense ke saath data (React 19)

React 19 ka `use` ek API hai jo promise (ya context) **padhti** hai. Promise pending hai toh component suspend hota hai; fulfilled hai toh value milti hai; rejected hai toh error nearest **error boundary** tak jaata hai. Baaki hooks ke ulat, `use` ko `if` ke andar ya loop mein call kar sakte ho (par component ya hook ke andar hi).

```tsx run dom
import { Suspense, use } from 'react';
import { createRoot } from 'react-dom/client';
import { act } from '@testing-library/react';

// A deferred promise: the demo decides when the "request" finishes.
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(r => { resolve = r; });
  return { promise, resolve };
}

type User = { name: string };
const request = deferred<User>();
let fetches = 0;
function fetchUser(): Promise<User> {
  fetches++;
  return request.promise;          // finishes when the demo calls request.resolve(...)
}

// The promise is created ONCE, outside any render.
const userPromise = fetchUser();

function Profile({ userPromise }: { userPromise: Promise<User> }) {
  const user = use(userPromise);   // suspends while pending
  return <h2>{user.name}</h2>;
}

const el = document.createElement('div');
const root = createRoot(el);
await act(async () => root.render(
  <Suspense fallback={<p>Loading profile...</p>}>
    <Profile userPromise={userPromise} />
  </Suspense>
));
console.log('pending :', el.innerHTML);
await act(async () => request.resolve({ name: 'Asha' }));
console.log('resolved:', el.innerHTML);
console.log('fetches :', fetches);
```

```output
pending : <p>Loading profile...</p>
resolved: <h2>Asha</h2>
fetches : 1
```

Demo mein `act` aur `deferred()` (ek promise jiska `resolve` bahar se call hota hai, `Promise.withResolvers` jaisa, [js-07](#/topic/js-07)) isliye hain ki output deterministic rahe: hum khud tay karte hain ki "network" kab jawab de ([react-07](#/topic/react-07) mein testing ka yahi tareeka hai).

### Promise stable hona chahiye: render mein banaoge toh loop

Sabse common galti: `use(fetchUser())` seedha component ke andar. Har render naya promise banata hai. Component suspend hua, promise resolve hua, React ne retry kiya, retry ne **naya** promise banaya, woh pending hai, phir suspend... ye chakkar kabhi khatam nahi hota. Neeche ek guard laga hai (6th render pe ruk jaata hai) taaki demo khatam ho; asli app mein ye guard nahi hota:

```tsx run dom
import { Suspense, use, useMemo } from 'react';
import { createRoot } from 'react-dom/client';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = false;   // plain browser-like scheduling for this demo
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
async function until(check: () => boolean) { while (!check()) await sleep(5); }

let fetches = 0;
function fetchName(): Promise<string> {
  fetches++;
  return new Promise(r => setTimeout(() => r('Asha'), 5));
}

let renders = 0;
function ProfileBuggy() {
  renders++;
  if (renders > 5) return <p>(demo guard stopped the loop)</p>;
  const name = use(fetchName());      // BUG: a new promise on every render
  return <p>{name}</p>;
}

let memoRenders = 0;
function ProfileWithUseMemo() {
  memoRenders++;
  if (memoRenders > 5) return <p>(demo guard stopped the loop)</p>;
  const promise = useMemo(() => fetchName(), []);   // still a BUG on first mount
  return <p>{use(promise)}</p>;
}

for (const [label, C] of [['use(fetch()) in render', ProfileBuggy], ['useMemo + use        ', ProfileWithUseMemo]] as const) {
  fetches = 0;
  const el = document.createElement('div');
  createRoot(el).render(<Suspense fallback={<p>loading</p>}><C /></Suspense>);
  await until(() => el.textContent!.includes('guard') || el.textContent === 'Asha');
  console.log(`${label}: fetches = ${fetches}, shows ${el.innerHTML}`);
}
```

```output
use(fetch()) in render: fetches = 5, shows <p>(demo guard stopped the loop)</p>
useMemo + use        : fetches = 5, shows <p>(demo guard stopped the loop)</p>
```

`useMemo` ne bhi nahi bachaya! Wajah: component ne kabhi **commit** hi nahi kiya (pehli mount pe hi suspend ho gaya), toh React ke paas uska koi saved state nahi hai. Suspend hua render poora phenk diya jaata hai, `useState`/`useMemo`/`useRef` sab ke saath. Retry bilkul naye component ki tarah chalta hai. React dev mode mein iske liye stderr pe warning bhi deta hai ("A component was suspended by an uncached promise").

**Sahi tareeke:** promise ko render ke **bahar** ya **upar** banao, aur stable rakho.

1. **Parent / Server Component se pass karo.** Next.js App Router ka recommended pattern: Server Component fetch start karta hai (await nahi karta), promise prop ke roop mein Client Component ko deta hai, aur client `use(promise)` se padhta hai ([react-10](#/topic/react-10), [react-12](#/topic/react-12)).
2. **Cache se lo.** Same key pe same promise ([js-07](#/topic/js-07) ka promise memoization):

```tsx run dom
import { Suspense, use } from 'react';
import { createRoot } from 'react-dom/client';
import { act } from '@testing-library/react';

let fetches = 0;
const cache = new Map<number, Promise<string>>();
function getUserName(id: number): Promise<string> {
  let p = cache.get(id);
  if (!p) {
    fetches++;
    p = new Promise<string>(r => setTimeout(() => r(`User ${id}`), 5));
    cache.set(id, p);              // same id -> the same promise object, every render
  }
  return p;
}

function Name({ id }: { id: number }) {
  return <b>{use(getUserName(id))}</b>;
}

const el = document.createElement('div');
const root = createRoot(el);
await act(async () => root.render(
  <Suspense fallback={<p>loading</p>}>
    <p>Author: <Name id={7} /></p>
    <p>Reviewer: <Name id={7} /></p>
    <p>Editor: <Name id={9} /></p>
  </Suspense>
));
while (!el.textContent!.includes('User 9')) {
  await act(async () => { await new Promise(r => setTimeout(r, 10)); });
}
console.log(el.innerHTML);
console.log('fetches:', fetches, '(id 7 was fetched once for two components)');
```

```output
<p>Author: <b>User 7</b></p><p>Reviewer: <b>User 7</b></p><p>Editor: <b>User 9</b></p>
fetches: 2 (id 7 was fetched once for two components)
```

Ye toy cache hai: isme invalidation, error pe retry, ya memory limit nahi hai. Production mein ye kaam framework (Next.js) ya library (TanStack Query, [react-06](#/topic/react-06)) karti hai. Isliye React docs bhi kehte hain: Client Component mein khud promise bana ke `use` karna abhi supported pattern nahi hai, sivaay Suspense-compatible library/framework ke through.

### Rejected promise → error boundary

`use` rejected promise pe error throw karta hai, jo nearest error boundary pakadti hai (error boundary aage detail mein). Matlab loading aur error dono declarative ho gaye:

```tsx
import { Suspense, use, Component, type ReactNode } from 'react';

class ErrorBoundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

function Orders({ ordersPromise }: { ordersPromise: Promise<string[]> }) {
  const orders = use(ordersPromise);
  return <ul>{orders.map(o => <li key={o}>{o}</li>)}</ul>;
}

export function OrdersSection({ ordersPromise }: { ordersPromise: Promise<string[]> }) {
  return (
    <ErrorBoundary fallback={<p>Could not load orders.</p>}>
      <Suspense fallback={<p>Loading orders...</p>}>
        <Orders ordersPromise={ordersPromise} />
      </Suspense>
    </ErrorBoundary>
  );
}
```

Ye combo (bahar error boundary, andar Suspense) itna common hai ki ise yaad rakh lo: **pending → Suspense fallback, rejected → error boundary fallback, fulfilled → content.**

## Suspense + transitions: purana UI rakho, fallback mat dikhao

Ek baar content screen pe aa gaya, ab user tab badalta hai aur naya tab suspend karta hai. Do possible behaviours:

- **Urgent update** (normal `setState`): React dikh raha content chhupa ke **fallback wapas** dikha deta hai. User ko lagta hai page "blink" hua.
- **Transition** (`startTransition` / `useTransition`): React kehta hai "ye update urgent nahi hai". Woh naya UI background mein tayaar karta hai aur tab tak **purana content dikhata rehta hai**. `isPending` se tum chhota sa indicator dikha sakte ho.

```tsx run dom
import { Suspense, use, useState, useTransition } from 'react';
import { createRoot } from 'react-dom/client';
import { act } from '@testing-library/react';

// A deferred promise: the demo decides when the "request" finishes.
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(r => { resolve = r; });
  return { promise, resolve };
}

// One stable deferred promise per tab, so the demo controls when each tab's data arrives.
const tabs = new Map<string, { promise: Promise<string>; resolve: (v: string) => void }>();
tabs.set('home', { promise: Promise.resolve('Home feed'), resolve: () => {} });
function load(tab: string) {
  if (!tabs.has(tab)) tabs.set(tab, deferred<string>());
  return tabs.get(tab)!.promise;
}

function TabBody({ tab }: { tab: string }) {
  return <p>{use(load(tab))}</p>;
}

let goUrgent!: (t: string) => void;
let goInTransition!: (t: string) => void;
function App() {
  const [tab, setTab] = useState('home');
  const [isPending, startTransition] = useTransition();
  goUrgent = t => setTab(t);
  goInTransition = t => startTransition(() => setTab(t));
  return (
    <div>
      <b>{isPending ? 'switching...' : tab}</b>
      <Suspense fallback={<i>Loading tab...</i>}>
        <TabBody tab={tab} />
      </Suspense>
    </div>
  );
}

const el = document.createElement('div');
const root = createRoot(el);
await act(async () => root.render(<App />));
console.log('start          :', el.innerHTML);

await act(async () => goInTransition('photos'));
console.log('transition     :', el.innerHTML);
await act(async () => tabs.get('photos')!.resolve('Photo grid'));
console.log('photos arrived :', el.innerHTML);

await act(async () => goUrgent('videos'));
console.log('urgent update  :', el.innerHTML);
await act(async () => tabs.get('videos')!.resolve('Video list'));
console.log('videos arrived :', el.innerHTML);
```

```output
start          : <div><b>home</b><p>Home feed</p></div>
transition     : <div><b>switching...</b><p>Home feed</p></div>
photos arrived : <div><b>photos</b><p>Photo grid</p></div>
urgent update  : <div><b>videos</b><p style="display: none !important;">Photo grid</p><i>Loading tab...</i></div>
videos arrived : <div><b>videos</b><p style="">Video list</p></div>
```

Line by line:

- **transition**: tab abhi bhi `home` ka content dikha raha hai, header mein `switching...`. Koi fallback nahi.
- **urgent update**: purana `<p>` DOM se hataya nahi gaya, `display: none !important` se **chhupaya** gaya, aur fallback dikh gaya. React chhupe subtree ka state bhi rakhta hai (isliye content wapas aane pe `style=""` reset hota hai).
- Rule: transition sirf **pehle se dikh rahe** content ko fallback se bachata hai. Pehli baar mount ho rahi boundary toh fallback dikhayegi hi.

`useDeferredValue` same idea ka value-version hai: search box mein typed value turant, par results purani value pe tab tak jab tak naye ready na hon ([react-04](#/topic/react-04)). Next.js mein `<Link>` navigation aur `router.push` already transitions hain, isliye navigation pe purana page tab tak dikhta hai jab tak `loading.tsx` ya naya page ready na ho. React 19.3 ka `<ViewTransition>` bhi transition-marked updates (aur Suspense reveals) ko hi animate karta hai ([react-08](#/topic/react-08)).

::: tip
Search, filter, tabs, pagination: jahan bhi user ki action se already-dikh-raha content suspend ho sakta hai, update ko `startTransition` mein lapeto. Input field ki apni value (jo user type kar raha hai) urgent rakho, warna typing atakegi.
:::

## SSR streaming with Suspense

Spring MVC + Thymeleaf mein controller saara data laata hai, phir template poora HTML banata hai, phir response jaata hai. Ek slow query (reviews) poore page ko rokti hai. React ka purana `renderToString` bhi aisa hi tha: sync, sab ek saath. Suspense ke saath React server pe **stream** kar sakta hai:

1. Pehle **shell**: jo ready hai woh HTML, aur suspended boundaries ki jagah unka **fallback** HTML. Browser turant paint kar deta hai.
2. Jab boundary ka data aata hai, React usi HTTP response mein ek naya **chunk** bhejta hai: hidden `<div>` mein asli HTML + ek chhota inline `<script>` jo fallback ko us HTML se replace karta hai.

Asli output dekho (lambi inline scripts ko `<script>...</script>` se chhota kiya hai):

```tsx run
import { Suspense, use } from 'react';
import { renderToPipeableStream } from 'react-dom/server';
import { Writable } from 'node:stream';

const reviews = new Promise<string[]>(r => setTimeout(() => r(['Great phone', 'Battery ok']), 30));

function Reviews() {
  const list = use(reviews);
  return <ul>{list.map(t => <li key={t}>{t}</li>)}</ul>;
}

function ProductPage() {
  return (
    <main>
      <h1>Phone X</h1>
      <Suspense fallback={<p>Loading reviews...</p>}>
        <Reviews />
      </Suspense>
    </main>
  );
}

let n = 0;
const response = new Writable({
  write(chunk, _encoding, done) {
    const html = chunk.toString().replace(/<script>[\s\S]*?<\/script>/g, '<script>...</script>');
    console.log(`--- chunk ${++n} ---\n${html}`);
    done();
  },
  final(done) { console.log('--- response ended ---'); done(); },
});

const { pipe } = renderToPipeableStream(<ProductPage />, {
  onShellReady() {
    console.log('[onShellReady] send the shell now');
    pipe(response);
  },
  onAllReady() { console.log('[onAllReady] every boundary has resolved'); },
  onError(error) { console.log('[onError]', (error as Error).message); },
});
```

```output
[onShellReady] send the shell now
--- chunk 1 ---
<main><h1>Phone X</h1><!--$?--><template id="B:0"></template><p>Loading reviews...</p><!--/$--></main><script>...</script>
[onAllReady] every boundary has resolved
--- chunk 2 ---
<div hidden id="S:0"><ul><li>Great phone</li><li>Battery ok</li></ul></div><script>...</script>
--- response ended ---
```

Markers padho:

- `<!--$?-->` ... `<!--/$-->`: ek **pending** Suspense boundary. Andar `<template id="B:0">` placeholder aur fallback `<p>`.
- Chunk 2 mein `<div hidden id="S:0">`: boundary ka asli content, chhupa hua. Script (andar `$RC("B:0","S:0")`) `B:0` wale fallback ko `S:0` ke content se swap karti hai.
- Ye sab **ek hi HTTP response** hai (chunked transfer encoding). Koi alag API call nahi.

`onShellReady` = shell bhejne ka time (users ke liye). `onAllReady` = sab ready (crawlers / static generation ke liye, jahan poora HTML ek saath chahiye). Web streams wala version `renderToReadableStream` hai (Edge/Deno/Bun), aur static pre-rendering ke liye `prerender` / `prerenderToNodeStream` hain ([react-11](#/topic/react-11)).

**Selective hydration:** HTML aa gaya, par JS hydrate hona baaki hai. Suspense boundaries hydration ko bhi tukdon mein baant deti hain: React har boundary ko alag hydrate kar sakta hai, aur jis hisse pe user click karta hai use priority deta hai. Ek bhaari widget poore page ki interactivity nahi rokta.

**React 19.2:** SSR streaming mein Suspense reveals ab thodi der ke liye **batch** hote hain, taaki kai boundaries ek saath reveal hon (client-side behaviour jaisa), har chunk pe alag-alag pop nahi.

Next.js App Router ye sab khud karta hai: async Server Component + `<Suspense>` (ya `loading.tsx`) = streaming. Tum `renderToPipeableStream` kabhi seedha call nahi karoge, par interview mein "streaming SSR andar se kaise kaam karta hai" ka jawab yahi hai.

## Error boundaries

### Boundary nahi toh poori app gayab

React 16 se rule hai: render ke dauran error aaya aur koi error boundary nahi pakadti, toh React **poora root unmount** kar deta hai. Aadha-toota UI dikhane se better blank screen maana gaya (galat data dikhana, jaise galat balance, zyada khatarnak hai).

```tsx run dom
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = false;
let clearCart!: () => void;
function Cart() {
  const [items, setItems] = useState<string[] | null>(['pen']);
  clearCart = () => setItems(null);          // a bug: should be []
  return <p>{items!.length} items</p>;
}

const el = document.createElement('div');
const root = createRoot(el, {
  onUncaughtError(error) { console.log('onUncaughtError:', (error as Error).message); },
});
flushSync(() => root.render(<><h1>Shop</h1><Cart /></>));
console.log('before:', el.innerHTML);
flushSync(() => clearCart());
console.log('after :', JSON.stringify(el.innerHTML));
```

```output
before: <h1>Shop</h1><p>1 items</p>
onUncaughtError: Cannot read properties of null (reading 'length')
after : ""
```

Ek chhote se `Cart` ki galti ne header bhi uda diya. Isliye production apps mein error boundaries zaroori hain.

### Class component: `getDerivedStateFromError` + `componentDidCatch`

Error boundary ek class component hai jisme in dono mein se kam se kam ek static/lifecycle method ho:

| Method | Kab chalta hai | Kya karo |
|---|---|---|
| `static getDerivedStateFromError(error)` | **Render phase** mein, error ke turant baad | Naya state return karo (`{ error }`) taaki agla render fallback dikhaye. Pure rakho: koi side effect nahi |
| `componentDidCatch(error, info)` | **Commit phase** mein, fallback commit hone ke baad | Side effects: logging/monitoring (Sentry), `info.componentStack` bhejo |

```tsx run dom
import { Component, type ErrorInfo, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { act, fireEvent } from '@testing-library/react';

type Props = { name: string; fallback: ReactNode; children: ReactNode };
type State = { error: Error | null };

class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };                      // render phase: just switch to the fallback
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    // commit phase: side effects are fine here (send to a monitoring service)
    console.log(`[${this.props.name}] componentDidCatch: ${error.message}`);
  }

  render() {
    return this.state.error ? this.props.fallback : this.props.children;
  }
}

function Price({ amount }: { amount: number | null }) {
  return <span>Rs {amount!.toFixed(2)}</span>;   // crashes when amount is null
}
function BuyButton() {
  return <button onClick={() => { throw new Error('click handler failed'); }}>Buy</button>;
}

// In a browser an error thrown in an event handler reaches window's "error" event.
window.addEventListener('error', e => {
  e.preventDefault();
  console.log('window error event:', e.error.message);
});

const el = document.createElement('div');
const root = createRoot(el, {
  onCaughtError(error, info) {
    console.log('onCaughtError:', (error as Error).message, '| componentStack?', typeof info.componentStack === 'string');
  },
});
await act(async () => root.render(
  <ErrorBoundary name="page" fallback={<p>Page failed</p>}>
    <ErrorBoundary name="price" fallback={<p>Price unavailable</p>}>
      <Price amount={null} />
    </ErrorBoundary>
    <BuyButton />
  </ErrorBoundary>
));
console.log('after render:', el.innerHTML);

fireEvent.click(el.querySelector('button')!);
console.log('after click :', el.innerHTML);
```

```output
onCaughtError: Cannot read properties of null (reading 'toFixed') | componentStack? true
[price] componentDidCatch: Cannot read properties of null (reading 'toFixed')
after render: <p>Price unavailable</p><button>Buy</button>
window error event: click handler failed
after click : <p>Price unavailable</p><button>Buy</button>
```

Dekho kya hua:

- `Price` toota, toh **sabse paas** wali boundary (`price`) ne pakda. `BuyButton` aur baaki page bach gaye. Boundary ka scope = failure ka blast radius.
- Root ka `onCaughtError` (React 19, aage detail) pehle chala, phir boundary ka `componentDidCatch`.
- Button click ka error kisi boundary ne **nahi** pakda: UI waisa hi raha, error seedha `window` ke `error` event pe gaya.

### Hook version kyun nahi hai?

Interview favourite. Boundary ko teen cheezein chahiye: (1) **children ke render** mein aaye error ko pakadna, (2) us error se apna state **render phase mein hi** badalna taaki usi pass mein fallback render ho, aur (3) commit ke baad side effect (log). Function component ke hooks apne hi component ke liye chalte hain, children ke render errors ke liye koi hook-level "catch" slot React ne abhi tak nahi diya. Class lifecycles (`getDerivedStateFromError`, `componentDidCatch`) ye contract pehle se poora karte hain. Practical jawab: ek baar class likho ya `react-error-boundary` library use karo, aur baaki app function components mein.

### Kya error boundaries **nahi** pakadti

| Error kahan | Boundary pakdegi? | Kya karo |
|---|---|---|
| Render, lifecycle methods, constructor (children ke) | Haan | |
| `use(rejectedPromise)` | Haan | |
| Event handlers (`onClick`) | **Nahi** | `try/catch` handler mein; UI chahiye toh error ko state mein daalo aur render mein throw karo |
| Async code (`setTimeout`, promise `.then`, effect ke andar fetch) | **Nahi** | Same: catch karo aur state ke through render tak lao |
| Server-side rendering | **Nahi** (server pe boundaries nahi chalti) | Streaming SSR ka `onError`; client pe boundary dobara try karti hai |
| Boundary ke **khud** ke render/fallback mein error | **Nahi** (khud ko nahi) | Error **parent** boundary tak jaata hai |

Event handler wala case upar dikha. Async wala aur uska fix:

```tsx run dom
import { Component, useEffect, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { act } from '@testing-library/react';

class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  render() {
    return this.state.error ? <p>Boundary caught: {this.state.error.message}</p> : this.props.children;
  }
}

process.on('unhandledRejection', (e: Error) => console.log('unhandledRejection:', e.message));
const fetchOrders = () => Promise.reject<string[]>(new Error('503 from /api/orders'));

function OrdersNaive() {
  const [orders, setOrders] = useState<string[] | null>(null);
  useEffect(() => { fetchOrders().then(setOrders); }, []);      // rejection goes nowhere
  return <p>{orders ? orders.join(', ') : 'Loading orders...'}</p>;
}

function OrdersFixed() {
  const [orders, setOrders] = useState<string[] | null>(null);
  const [error, setError] = useState<Error | null>(null);
  useEffect(() => { fetchOrders().then(setOrders, setError); }, []);
  if (error) throw error;              // re-throw during render: now the boundary sees it
  return <p>{orders ? orders.join(', ') : 'Loading orders...'}</p>;
}

const a = document.createElement('div');
await act(async () => createRoot(a).render(<ErrorBoundary><OrdersNaive /></ErrorBoundary>));
await act(async () => { await new Promise(r => setTimeout(r, 10)); });
console.log('naive:', a.innerHTML);

const b = document.createElement('div');
await act(async () => createRoot(b).render(<ErrorBoundary><OrdersFixed /></ErrorBoundary>));
console.log('fixed:', b.innerHTML);
```

```output
unhandledRejection: 503 from /api/orders
naive: <p>Loading orders...</p>
fixed: <p>Boundary caught: 503 from /api/orders</p>
```

Naive version hamesha "Loading" pe atka raha (user ke liye sabse bura: na data, na error), aur rejection unhandled gaya. Fixed version ne error ko **state** mein rakha aur render mein throw kiya: ab boundary ke paas pahuncha. `react-error-boundary` ka `showBoundary(error)` yahi kaam karta hai.

### Reset: boundary ko wapas normal kaise karein

Boundary ek baar fallback pe gayi toh **wahi rehti hai**, chahe props badal jaayein: uska `error` state khud clear nahi hota. Do tareeke:

1. **Reset callback**: fallback mein "Try again" button jo boundary ka state `null` kare (aur jo cheez fail hui thi use theek/refetch karne ka mauka de).
2. **`key` se remount**: boundary ko aisi `key` do jo context ke saath badle (jaise `userId` ya route). Key badli = naya boundary instance = fresh state.

```tsx run dom
import { Component, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { act, fireEvent } from '@testing-library/react';

type Props = { children: ReactNode; onReset?: () => void };
class ErrorBoundary extends Component<Props, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  reset = () => {
    this.props.onReset?.();
    this.setState({ error: null });          // render the children again
  };
  render() {
    if (!this.state.error) return this.props.children;
    return <div><p>Failed: {this.state.error.message}</p><button onClick={this.reset}>Try again</button></div>;
  }
}

// 1. Reset callback
let serviceUp = false;
function Weather() {
  if (!serviceUp) throw new Error('weather service down');
  return <p>Sunny, 31 C</p>;
}
const a = document.createElement('div');
await act(async () => createRoot(a).render(<ErrorBoundary><Weather /></ErrorBoundary>));
console.log('1a.', a.innerHTML);
serviceUp = true;                            // the service recovers
await act(async () => { fireEvent.click(a.querySelector('button')!); });
console.log('1b.', a.innerHTML);

// 2. Props change without a key: the boundary stays stuck
function UserPanel({ userId }: { userId: string }) {
  if (userId === 'u-bad') throw new Error('corrupt profile ' + userId);
  return <p>Profile of {userId}</p>;
}
const b = document.createElement('div');
const rootB = createRoot(b);
await act(async () => rootB.render(<ErrorBoundary><UserPanel userId="u-bad" /></ErrorBoundary>));
await act(async () => rootB.render(<ErrorBoundary><UserPanel userId="u-2" /></ErrorBoundary>));
console.log('2.  no key  :', b.innerHTML);

// 3. With key={userId}: a new user = a fresh boundary
const c = document.createElement('div');
const rootC = createRoot(c);
await act(async () => rootC.render(<ErrorBoundary key="u-bad"><UserPanel userId="u-bad" /></ErrorBoundary>));
await act(async () => rootC.render(<ErrorBoundary key="u-2"><UserPanel userId="u-2" /></ErrorBoundary>));
console.log('3.  with key:', c.innerHTML);
```

```output
1a. <div><p>Failed: weather service down</p><button>Try again</button></div>
1b. <p>Sunny, 31 C</p>
2.  no key  : <div><p>Failed: corrupt profile u-bad</p><button>Try again</button></div>
3.  with key: <p>Profile of u-2</p>
```

Case 2 classic bug hai: user ne doosre profile pe navigate kiya, data theek tha, phir bhi purana error dikh raha hai. `key` wala fix ([react-01](#/topic/react-01) mein keys se remount) ya `react-error-boundary` ke `resetKeys` isi ke liye hain.

### `react-error-boundary` library

Har project apni class likhne ki jagah zyaadatar ye chhoti library use karta hai. Ye `ErrorBoundary` component (`fallback`, `FallbackComponent` ya `fallbackRender` ke saath), `onError` (logging), `onReset`, `resetKeys` (in values ke badalne pe auto reset), aur `useErrorBoundary()` hook deti hai jiska `showBoundary(error)` async/event errors ko boundary tak bhejta hai:

```jsx
import { ErrorBoundary, useErrorBoundary } from 'react-error-boundary';

function Fallback({ error, resetErrorBoundary }) {
  return (
    <div role="alert">
      <p>Something went wrong: {error.message}</p>
      <button onClick={resetErrorBoundary}>Try again</button>
    </div>
  );
}

function SaveButton({ save }) {
  const { showBoundary } = useErrorBoundary();
  return <button onClick={() => save().catch(showBoundary)}>Save</button>;
}

export function Settings({ userId, save }) {
  return (
    <ErrorBoundary FallbackComponent={Fallback} resetKeys={[userId]} onError={(e, info) => console.error(e, info)}>
      <SaveButton save={save} />
    </ErrorBoundary>
  );
}
```

(Ye block plain `jsx` hai kyunki library is repo ke tools mein installed nahi hai; API naam library ke docs ke hisaab se hain.)

### Boundaries kahan lagayein

Suspense jaisa hi socho: **blast radius**. Ek top-level boundary (poori app ke liye "Something went wrong, reload"), har route/page pe ek, aur risky widgets (third-party embeds, charts, user-generated content render) pe apni. Har chhote component pe boundary lagana noise hai. Boundary ka fallback simple rakho: fallback khud crash hua toh error **parent** boundary tak jaayega.

## React 19: root-level error callbacks

React 19 se `createRoot` aur `hydrateRoot` teen options lete hain, jo poori app ki error reporting ek jagah laate hain (Sentry/Datadog jaise tools yahin hook karte hain):

| Option | Kab | Default (agar tum na do) |
|---|---|---|
| `onCaughtError(error, info)` | Kisi error boundary ne error pakda | `console.error` |
| `onUncaughtError(error, info)` | Kisi boundary ne nahi pakda (root unmount hoga) | `reportError` (browser mein window `error` event) |
| `onRecoverableError(error, info)` | React ne khud recover kar liya, jaise hydration mismatch pe client render par switch | `reportError` |

```tsx
import { createRoot } from 'react-dom/client';

function report(kind: string, error: unknown, componentStack?: string) {
  const message = error instanceof Error ? error.message : String(error);
  navigator.sendBeacon('/api/client-errors', JSON.stringify({ kind, message, componentStack }));
}

const container = document.getElementById('root')!;
const root = createRoot(container, {
  onCaughtError: (error, info) => report('caught', error, info.componentStack),
  onUncaughtError: (error, info) => report('uncaught', error, info.componentStack),
  onRecoverableError: (error, info) => report('recoverable', error, info.componentStack),
});
root.render(<h1>App</h1>);
```

`info.componentStack` batata hai ki kaunse component tree se error aaya (Java stack trace jaisa, par components ka). React 19 ne logging bhi saaf ki: pehle dev mein ek hi error do-teen baar log hota tha (caught error bhi rethrow hota tha), ab har error ek baar report hota hai. Next.js ye root khud banata hai, toh wahan ye options seedha nahi milte; Next mein `error.tsx` + instrumentation ke through reporting hoti hai.

## Next.js App Router: `loading.tsx`, `error.tsx`, `global-error.tsx`

App Router ([react-09](#/topic/react-09)) ye boundaries **files** ke through deta hai. Har route segment mein:

| File | React ka kaunsa concept | Note |
|---|---|---|
| `loading.tsx` | `<Suspense fallback={<Loading />}>` page ke around | Default Server Component; navigation pe turant dikhta hai, prefetch hota hai |
| `error.tsx` | Error boundary page (aur nested segments) ke around | **Client Component hona zaroori** (`'use client'`), kyunki boundary client pe chalti hai |
| `global-error.tsx` | Root layout ke errors ke liye boundary | Apna `<html>` aur `<body>` khud render karta hai, root layout replace karta hai |
| `not-found.tsx` | `notFound()` ke liye UI | |

Nesting order (ek segment ke andar): `layout` → `error` boundary → `loading` Suspense → `page`. Matlab `error.tsx` usi folder ke `layout.tsx` ke errors **nahi** pakadti (woh boundary ke bahar hai); unke liye parent segment ki `error.tsx` (ya root pe `global-error.tsx`).

```tsx
// app/dashboard/loading.tsx
export default function Loading() {
  return <div className="skeleton" style={{ height: 240 }} aria-busy="true" />;
}
```

```tsx
// app/dashboard/error.tsx
'use client'; // error boundaries must be Client Components

import { useEffect } from 'react';

export default function DashboardError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error); // send to your monitoring service
  }, [error]);

  const message = error instanceof Error ? error.message : 'Unknown error';
  return (
    <div role="alert">
      <h2>Dashboard failed to load</h2>
      <p>{message}</p>
      <button onClick={() => retry()}>Try again</button>
    </div>
  );
}
```

```tsx
// app/global-error.tsx
'use client';

export default function GlobalError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <html lang="en">
      <body>
        <h2>Something went wrong</h2>
        <button onClick={() => retry()}>Reload</button>
      </body>
    </html>
  );
}
```

Next.js 16 ki details jo version ke saath badli hain:

- `error.tsx` ke props: `error` (type `unknown`: Server Component ka error production mein generic message + `digest` ke saath aata hai, taaki secrets client tak leak na hon), `retry()` (segment ko **dobara fetch + render** karta hai, transition ke andar; 16.3 se stable) aur `reset()` (sirf error state clear karke re-render, refetch nahi). Purane tutorials sirf `reset` dikhate hain.
- `catchError` (`next/error`, 16.3): `error.tsx` ka component-level version. Ek fallback function do, ek boundary component wapas milta hai jo `retry` deta hai aur Next ke internal `redirect()`/`notFound()` "errors" ko galti se nahi pakadta (khud ki class boundary se ye galti ho sakti hai).

```tsx
// app/components/widget-boundary.tsx
'use client';

import { catchError, type ErrorInfo } from 'next/error';

function WidgetFallback(props: { title: string }, { error, retry }: ErrorInfo) {
  const message = error instanceof Error ? error.message : String(error);
  return (
    <div role="alert">
      <h3>{props.title} is unavailable</h3>
      <p>{message}</p>
      <button onClick={() => retry()}>Retry</button>
    </div>
  );
}

export default catchError(WidgetFallback);
```

Spring analogy: `error.tsx` ek `@ControllerAdvice` jaisa hai jo sirf ek URL subtree ke liye ho, aur `global-error.tsx` "whitelabel error page" ka replacement.

## Suspense for data fetching: practice mein kya use karein

Upar ka toy cache production ke liye nahi hai. Real options:

| Setup | Suspense kaise milta hai |
|---|---|
| **Next.js App Router** | Async Server Components server pe await karte hain; `<Suspense>`/`loading.tsx` streaming deta hai. Client ko promise pass karke `use()` ([react-10](#/topic/react-10), [react-12](#/topic/react-12)) |
| **TanStack Query** | `useSuspenseQuery`: data hamesha defined, loading Suspense pe, error boundary pe; cache, dedupe, refetch library sambhalti hai ([react-06](#/topic/react-06)) |
| **Relay / SWR** | Relay Suspense-first hai; SWR ka `suspense: true` option |
| **Plain SPA, koi library nahi** | Suspense sirf `lazy` ke liye; data ke liye library lo, khud ka cache mat banao |

```tsx
import { Suspense } from 'react';
import { useSuspenseQuery } from '@tanstack/react-query';

type Invoice = { id: string; total: number };

function Invoices() {
  // data is always defined here: loading is handled by Suspense, errors by an error boundary
  const { data } = useSuspenseQuery({
    queryKey: ['invoices'],
    queryFn: async (): Promise<Invoice[]> => (await fetch('/api/invoices')).json(),
  });
  return <ul>{data.map(i => <li key={i.id}>{i.id}: Rs {i.total}</li>)}</ul>;
}

export function InvoicesPage() {
  return (
    <Suspense fallback={<p>Loading invoices...</p>}>
      <Invoices />
    </Suspense>
  );
}
```

### Suspense ke saath bhi waterfall ho sakta hai

Suspense **dikhaana** sambhalta hai, **fetch kab start ho** woh nahi. Agar `Posts` tabhi render hota hai (aur tabhi uski query start hoti hai) jab `Profile` resume hua, toh waterfall wapas. Fix: dono fetch **render se pehle** start karo (route loader, event handler, ya parent/Server Component mein), phir `use` karo. Isse **render-as-you-fetch** kehte hain:

```tsx run dom
import { Suspense, use } from 'react';
import { createRoot } from 'react-dom/client';
import { act } from '@testing-library/react';

let inFlight = 0, maxInFlight = 0;
function fakeFetch<T>(value: T, ms: number): Promise<T> {
  inFlight++; maxInFlight = Math.max(maxInFlight, inFlight);
  return new Promise(r => setTimeout(() => { inFlight--; r(value); }, ms));
}

type User = { id: number; name: string };
function Posts({ postsPromise }: { postsPromise: Promise<string[]> }) {
  return <p>{use(postsPromise).length} posts</p>;
}
function Profile({ userPromise, postsPromise }: { userPromise: Promise<User>; postsPromise: Promise<string[]> }) {
  const user = use(userPromise);
  return <div><h2>{user.name}</h2><Posts postsPromise={postsPromise} /></div>;
}

// Both requests start BEFORE rendering (e.g. in a route loader or a Server Component)
const userPromise = fakeFetch<User>({ id: 1, name: 'Asha' }, 10);
const postsPromise = fakeFetch(['p1', 'p2'], 10);

const el = document.createElement('div');
await act(async () => createRoot(el).render(
  <Suspense fallback={<p>Loading...</p>}>
    <Profile userPromise={userPromise} postsPromise={postsPromise} />
  </Suspense>
));
while (!el.textContent!.includes('posts')) {
  await act(async () => { await new Promise(r => setTimeout(r, 10)); });
}
console.log(el.innerHTML);
console.log('max requests in flight:', maxInFlight);
```

```output
<div><h2>Asha</h2><p>2 posts</p></div>
max requests in flight: 2
```

Chapter ki shuruaat wale waterfall mein `maxInFlight` 1 tha; yahan 2: dono requests ek saath chali, total time ≈ sabse slow wali. Rule of thumb: **"fetch early, read late"**. Next.js Server Components mein ye `Promise.all` ya bina-await-kiye promises pass karke hota hai ([react-12](#/topic/react-12)).

## Interview traps: "kya hoga?"

Har puzzle mein code padho, output socho, phir answer dekho.

### Trap 1: `lazy` component ke andar declare kiya

```tsx run dom
import { Suspense, lazy, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { act, fireEvent } from '@testing-library/react';

type EditorModule = { default: () => React.JSX.Element };
const pendingLoads: ((m: EditorModule) => void)[] = [];   // the demo decides when a "chunk" arrives
function EditorImpl() {
  return <textarea defaultValue="draft" />;
}

function Page() {
  const [clicks, setClicks] = useState(0);
  // BUG: a brand-new lazy component on every render of Page
  const Editor = lazy(() => new Promise<EditorModule>(resolve => { pendingLoads.push(resolve); }));
  return (
    <>
      <button onClick={() => setClicks(clicks + 1)}>clicks {clicks}</button>
      <Suspense fallback={<i>loading editor</i>}>
        <Editor />
      </Suspense>
    </>
  );
}

const el = document.createElement('div');
const root = createRoot(el);
await act(async () => root.render(<Page />));
await act(async () => pendingLoads[0]({ default: EditorImpl }));      // the chunk arrives
console.log('loaded       :', el.innerHTML);
await act(async () => { fireEvent.click(el.querySelector('button')!); });
console.log('after click  :', el.innerHTML);
console.log('load() calls :', pendingLoads.length);
```

```output
loaded       : <button>clicks 0</button><textarea>draft</textarea>
after click  : <button>clicks 1</button><textarea style="display: none !important;">draft</textarea><i>loading editor</i>
load() calls : 2
```

**Answer:** Har render naya `lazy` object banata hai, jiska factory dobara chalta hai aur jo pehli baar "pending" hota hai. Ek unrelated click pe editor **chhup gaya aur fallback wapas aa gaya** (asli app mein browser `import()` ka module cache karta hai, toh chunk dobara download nahi hota, par naya `lazy` phir bhi ek baar pending se guzarta hai). React docs ye bhi warn karte hain ki is pattern mein state reset ho sakta hai. Fix: `lazy` hamesha **module top level** pe, component ke bahar.

### Trap 2: try/catch JSX ke around

```tsx run dom
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = false;
function Chart(): never {
  throw new Error('chart crashed');
}
function SafeChart() {
  try {
    return <Chart />;
  } catch {
    return <p>Chart unavailable</p>;
  }
}

const el = document.createElement('div');
const root = createRoot(el, { onUncaughtError: e => console.log('uncaught:', (e as Error).message) });
flushSync(() => root.render(<><h1>Report</h1><SafeChart /></>));
console.log('DOM:', JSON.stringify(el.innerHTML));
```

```output
uncaught: chart crashed
DOM: ""
```

**Answer:** `catch` kabhi nahi chala. `<Chart />` sirf ek **element object** banata hai (`{ type: Chart, props }`); `Chart` function baad mein React call karta hai, `SafeChart` ke `try` block ke khatam hone ke baad. Error uncaught gaya aur poora root (header samet) unmount hua. Children ke render errors sirf **error boundary** pakadti hai.

### Trap 3: click pe throw

```tsx nocheck
<ErrorBoundary fallback={<p>Oops</p>}>
  <button onClick={() => JSON.parse('{bad json')}>Import</button>
</ErrorBoundary>
```

Button click karne pe "Oops" dikhega?

**Answer:** Nahi. Event handlers render ke bahar chalte hain, toh boundary ko pata hi nahi chalta (upar ke `BuyButton` demo jaisa). Error `window` ke `error` event pe jaata hai aur UI waisa hi rehta hai. Handler mein `try/catch` karo aur error message state mein dikhao, ya boundary chahiye toh `setError(e)` + render mein `throw`, ya `showBoundary(e)`.

### Trap 4: boundary ka fallback hi crash ho gaya

```tsx run dom
import { Component, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { act } from '@testing-library/react';

class Boundary extends Component<{ name: string; fallback: () => ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error: Error) { console.log(`${this.props.name} caught: ${error.message}`); }
  render() { return this.state.failed ? this.props.fallback() : this.props.children; }
}
function Widget(): never { throw new Error('widget broke'); }
function brokenFallback(): never { throw new Error('fallback broke too'); }

const el = document.createElement('div');
await act(async () => createRoot(el).render(
  <Boundary name="outer" fallback={() => <p>Outer fallback</p>}>
    <Boundary name="inner" fallback={brokenFallback}>
      <Widget />
    </Boundary>
  </Boundary>
));
console.log(el.innerHTML);
```

```output
outer caught: fallback broke too
<p>Outer fallback</p>
```

**Answer:** Sirf `outer caught: fallback broke too`. Inner boundary ne `getDerivedStateFromError` se fallback pe switch kiya, par fallback render karte hi naya error aaya. Boundary **apne khud ke** render errors nahi pakad sakti, toh error outer tak gaya. Inner ka fallback kabhi commit hi nahi hua, isliye uska `componentDidCatch` bhi nahi chala: `widget broke` ka log kahin nahi hai, monitoring mein asli root cause gayab. Lesson: fallback UI dumb aur safe rakho (koi data access nahi, koi risky formatting nahi).

### Trap 5: siblings ek hi boundary mein

```tsx run dom
import { Suspense, use } from 'react';
import { createRoot } from 'react-dom/client';
import { act } from '@testing-library/react';

// A deferred promise: the demo decides when the "request" finishes.
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(r => { resolve = r; });
  return { promise, resolve };
}
const fast = deferred<string>();
const slow = deferred<string>();
function Stock() { return <p>{use(fast.promise)}</p>; }
function Reviews() { return <p>{use(slow.promise)}</p>; }

const el = document.createElement('div');
await act(async () => createRoot(el).render(
  <Suspense fallback={<p>Loading product...</p>}>
    <Stock />
    <Reviews />
  </Suspense>
));
await act(async () => fast.resolve('In stock'));
console.log('fast done:', el.innerHTML);
await act(async () => slow.resolve('4.5 stars'));
console.log('slow done:', el.innerHTML);
```

```output
fast done: <p>Loading product...</p>
slow done: <p>In stock</p><p>4.5 stars</p>
```

**Answer:** `In stock` ready tha, phir bhi nahi dikha: ek boundary = ek unit, sab ya kuch nahi. Stock important hai aur reviews slow, toh `Reviews` ko apni alag `<Suspense>` do.

### Trap 6: `renderToString` aur Suspense

```tsx run
import { Suspense, use } from 'react';
import { renderToString } from 'react-dom/server';

const never = new Promise<string>(() => {});      // data that is still loading
function Price() {
  return <b>{use(never)}</b>;
}

const html = renderToString(
  <div><h1>Phone X</h1><Suspense fallback={<i>Loading price...</i>}><Price /></Suspense></div>
);
// The dev build adds a long explanation inside <template>; shorten it for printing
console.log(html.replace(/<template[\s\S]*?<\/template>/, '<template ...></template>'));
```

```output
<div><h1>Phone X</h1><!--$!--><template ...></template><i>Loading price...</i><!--/$--></div>
```

**Answer:** `renderToString` data ka wait nahi karta, aur streaming bhi nahi karta. Suspended boundary ka **fallback** HTML mein jaata hai, `<!--$!-->` marker ke saath jo kehta hai "is boundary ko client pe render karna". SEO ke liye price HTML mein hi nahi aaya. Server pe Suspense chahiye toh `renderToPipeableStream` / `renderToReadableStream` (ya framework).

### Trap 7: data aa gaya, phir bhi "Loading" pe atka

```tsx nocheck
function Profile({ id }: { id: number }) {
  const user = use(fetch(`/api/users/${id}`).then(r => r.json()));
  return <h2>{user.name}</h2>;
}
```

Network tab mein request baar-baar ja rahi hai, UI hamesha "Loading...". Kyun?

**Answer:** Promise render mein ban raha hai, toh har retry naya promise aur naya fetch banata hai: infinite loop (upar ka `fetches = 5` demo). `useMemo` bhi nahi bachata, kyunki suspend hue first render ka koi state save nahi hota. Promise ko render ke bahar banao: parent/Server Component se prop, ya cache (TanStack Query, framework).

### Trap 8: search box pe har keystroke pe skeleton

Results list `use(searchPromise(query))` se padhti hai (promise cached hai), aur `query` normal `setState` se update hoti hai. User har letter type karta hai toh poori list skeleton ban jaati hai. Kya badloge?

**Answer:** Update urgent hai, toh React dikh rahe results ko chhupa ke fallback dikhata hai (transition demo ka "urgent update" case). Input ki value urgent rakho, par results wali query `useDeferredValue(query)` se lo, ya update `startTransition` mein karo: purane results tab tak dikhenge jab tak naye ready nahi, aur `isPending` pe halka sa opacity de do.

::: card
@q Suspense kya hai aur "suspend" hone ka matlab kya hai?
@a `<Suspense fallback>` ek boundary hai jo apne children ke ready na hone tak fallback dikhati hai. Child suspend tab karta hai jab render ke beech use code (lazy) ya data (`use(promise)`, Suspense-enabled library) chahiye jo abhi ready nahi. React woh render chhod deta hai, nearest boundary ka fallback dikhata hai, aur promise settle hone pe subtree dobara render karta hai. Mental model: `try/catch`, par error ki jagah "abhi ready nahi".
:::

::: card
@q Kya cheezein Suspense trigger karti hain aur kya nahi?
@a Trigger: `React.lazy` (code load), `use(promise)` pending promise pe, Next.js async Server Components, Suspense-enabled libraries (`useSuspenseQuery`, Relay). Nahi: `useEffect` mein fetch (render ke baad chalta hai), event handler mein fetch, apna `isLoading` state. Khud promise throw karna unsupported internal trick hai.
:::

::: card
@q `React.lazy` kaise kaam karta hai aur iske rules kya hain?
@a `lazy(() => import('./X'))`: function jo module ka promise de, jiska `default` component ho (named export ke liye `.then(m => ({ default: m.X }))`). Factory pehli render pe call hoti hai, result cache hota hai. Upar `<Suspense>` chahiye. Lazy ko module top level pe declare karo, component ke andar nahi, warna har render pe naya lazy = fallback flash aur state reset ka risk.
:::

::: card
@q Code splitting kahan karna chahiye?
@a Route level pe sabse zyada fayda (Next.js khud karta hai). Phir bhaari aur kabhi-kabhi dikhne wale widgets: charts, editors, maps, modals. Chhote components ya above-the-fold content ko lazy mat karo: extra round trip, LCP kharab. Hover/focus pe `import()` call karke preload kar sakte ho.
:::

::: card
@q Suspense boundary kahan lagani chahiye?
@a "Kya ek saath dikhna chahiye" ke hisaab se. Ek boundary ke saare children ek unit hain (sab ya kuch nahi). Poore page pe ek = ek slow widget sab rokta hai; har component pe ek = popcorn UI aur layout shift. Achha: page shell/main content ek saath, slow sections (reviews, recommendations) apni boundary mein. Fallback skeleton asli content ke size ka ho taaki CLS na ho.
:::

::: card
@q Nested Suspense boundaries ka reveal order kya hota hai?
@a Bahar se andar. Inner boundary ka content outer boundary ke content se pehle kabhi nahi dikhta: comments ready hon par post header nahi, toh outer fallback hi dikhega. Outer resolve hote hi jo inner ready hain woh saath mein dikhte hain, baaki apne fallback ke saath.
:::

::: card
@q `use(promise)` kya karta hai, aur ye baaki hooks se alag kaise hai?
@a React 19 API: promise pending ho toh component suspend, fulfilled ho toh value return, rejected ho toh error nearest error boundary tak. Context bhi padh sakta hai. Baaki hooks ke ulat `if`/loop ke andar call ho sakta hai (par component/hook ke andar hi). Promise stable hona chahiye: parent/Server Component se aaye ya cache se.
:::

::: card
@q Render ke andar promise banake `use` karne se kya hota hai?
@a Infinite loop: suspend → promise resolve → retry → naya promise → phir suspend. Har retry naya fetch. `useMemo`/`useState` bhi nahi bachate kyunki pehli mount pe suspend hue render ka koi state commit nahi hota, React use phenk deta hai. Fix: promise render ke bahar banao (Server Component/parent prop, route loader) ya cache/library se lo.
:::

::: card
@q Transitions Suspense ke behaviour ko kaise badalte hain?
@a Urgent update ne already-dikh-raha content suspend kiya toh React use chhupa ke (`display: none`, state preserved) fallback dikhata hai. Wahi update `startTransition`/`useTransition` mein ho toh React purana UI dikhata rehta hai jab tak naya ready na ho, aur `isPending` true hota hai. Pehli baar mount hone wali boundary transition mein bhi fallback dikhati hai. Next.js navigations transitions hain.
:::

::: card
@q Streaming SSR Suspense ke saath kaise kaam karta hai?
@a `renderToPipeableStream`/`renderToReadableStream` pehle shell bhejta hai: ready HTML + suspended boundaries ke fallback (`<!--$?-->`, `<template id="B:0">`). Data aane pe usi response mein naya chunk: `<div hidden id="S:0">` mein asli HTML + inline script jo fallback ko swap karti hai. `onShellReady` pe pipe karo users ke liye, `onAllReady` crawlers/static ke liye. Selective hydration: har boundary alag hydrate, user interaction wale ko priority. React 19.2 se SSR reveals thodi der batch hote hain.
:::

::: card
@q `renderToString` Suspense ke saath kya karta hai?
@a Wait nahi karta aur stream nahi karta. Suspended boundary ka fallback HTML mein jaata hai, client-render marker (`<!--$!-->`) ke saath, aur woh boundary client pe render hoti hai. Data HTML mein nahi aata (SEO/first paint ka nuksaan). Server Suspense ke liye streaming APIs ya framework use karo.
:::

::: card
@q Error boundary kya hai aur kaise likhte ho?
@a Class component jisme `static getDerivedStateFromError(error)` (render phase, pure, fallback ke liye state return) aur/ya `componentDidCatch(error, info)` (commit phase, logging, `info.componentStack`). Children ke render, lifecycle, constructor aur `use(rejectedPromise)` ke errors pakadti hai. Boundary na ho toh React 16+ poora root unmount kar deta hai.
:::

::: card
@q Error boundary ka hook version kyun nahi hai?
@a Boundary ko children ke render errors pakadne hain, render phase mein hi state badal ke usi pass mein fallback dikhana hai, aur commit ke baad log karna hai. Ye contract class lifecycles (`getDerivedStateFromError`, `componentDidCatch`) deti hain; React ne function components ke liye iska equivalent hook nahi diya. Practice mein ek class likho ya `react-error-boundary` use karo.
:::

::: card
@q Error boundaries kaunse errors nahi pakadti?
@a Event handlers, async code (setTimeout, promise callbacks, effect ke andar fetch), server-side rendering, aur boundary ke apne render/fallback ke errors (woh parent tak jaate hain). Fix: handler/async mein `try/catch`; boundary tak lana ho toh error state mein rakho aur render mein `throw` karo, ya `react-error-boundary` ka `showBoundary(error)`.
:::

::: card
@q Error boundary ko reset kaise karte ho?
@a Boundary ka error state khud clear nahi hota, props badalne pe bhi nahi. (1) Reset callback: fallback ka "Try again" `setState({ error: null })` kare (aur cause ko refetch/fix karne ka mauka de). (2) `key` badlo (jaise `key={userId}` ya route): naya instance, fresh state. `react-error-boundary` mein `resetErrorBoundary` aur `resetKeys`.
:::

::: card
@q React 19 ke `onCaughtError`, `onUncaughtError`, `onRecoverableError` kya hain?
@a `createRoot`/`hydrateRoot` ke options. `onCaughtError`: kisi boundary ne pakda (default `console.error`). `onUncaughtError`: kisi ne nahi pakda, root unmount hoga (default `reportError`). `onRecoverableError`: React ne khud recover kiya, jaise hydration mismatch pe client rendering (default `reportError`). Sab ko `error` aur `info.componentStack` milta hai; monitoring yahin hook karti hai.
:::

::: card
@q Next.js mein `loading.tsx`, `error.tsx` aur `global-error.tsx` kya map karte hain?
@a `loading.tsx` = page ke around `<Suspense>` (instant loading state, streaming). `error.tsx` = segment ke around error boundary, `'use client'` zaroori; props `error` (unknown; server errors production mein generic message + `digest`), `retry()` (refetch + re-render, 16.3 se stable) aur `reset()`. Same segment ka `layout` iske bahar hai. `global-error.tsx` root layout ke errors ke liye, apna `<html>`/`<body>` render karta hai. Component-level ke liye `catchError` (`next/error`).
:::

::: card
@q Suspense waterfalls kaise rokta hai, ya nahi rokta?
@a Khud nahi rokta. Suspense sirf loading UI declarative banata hai. Agar child ka fetch parent ke resume hone ke baad start hota hai toh waterfall rahega. Fix: render-as-you-fetch: saare independent fetches render se pehle (route loader, event handler, Server Component, `Promise.all`) start karo aur promises neeche pass karke `use` karo. "Fetch early, read late."
:::

::: card
@q Production mein Suspense se data fetching kaise karte ho?
@a Khud ka promise cache nahi banate. Next.js App Router: async Server Components + `<Suspense>`/`loading.tsx` streaming, ya server se client ko promise pass karke `use()`. SPA: TanStack Query ka `useSuspenseQuery` (cache, dedupe, retry, invalidation library karti hai) ya Relay/SWR suspense mode. Bahar error boundary, andar Suspense.
:::

::: quiz
@q Ek `<Suspense>` ke andar `<Stock />` (100 ms) aur `<Reviews />` (2 s) dono suspend karte hain. User ko kya dikhega?
@options
- 100 ms pe Stock, 2 s pe Reviews
- 2 s tak fallback, phir dono ek saath
- Stock turant, Reviews ka apna spinner
- Error, ek boundary mein do suspending children allowed nahi
@answer 2
@explain Ek boundary ke saare children ek unit hain: jab tak sab ready nahi, fallback. Stock ko jaldi dikhana hai toh Reviews ko alag `<Suspense>` do.
:::

::: quiz
@q `function P() { const u = use(fetchUser()); ... }` jahan `fetchUser()` har call pe naya promise deta hai. Kya hoga?
@options
- Pehli baar fallback, phir user dikhega
- Compile error
- Suspend aur retry ka infinite loop, har retry naya fetch
- React promise ko automatically cache kar lega
@answer 3
@explain Retry pe component shuru se chalta hai aur naya pending promise banata hai, toh woh phir suspend hota hai. Promise render ke bahar banao ya cache/library se lo.
:::

::: quiz
@q Upar wali galti ko `const p = useMemo(() => fetchUser(), [])` + `use(p)` se fix karne ki koshish ki. Pehli mount pe kya hoga?
@options
- Theek ho gaya, useMemo promise yaad rakhega
- Loop chalta rahega, kyunki suspend hue first render ka state (useMemo samet) save nahi hota
- `use` useMemo ke saath allowed nahi
- Sirf StrictMode mein loop hoga
@answer 2
@explain Component ne kabhi commit nahi kiya, toh React ke paas uska koi hook state nahi. Har retry fresh mount jaisa hai, `useMemo` dobara chalta hai, naya promise.
:::

::: quiz
@q Tab A dikh raha hai. User tab B pe click karta hai, B ka data load ho raha hai. Update `startTransition` mein hai. Kya dikhega?
@options
- Tab A ka content (aur `isPending` true) jab tak B ready na ho
- Suspense fallback
- Khaali screen
- Tab B ka half-rendered content
@answer 1
@explain Transition mein React already-dikh-raha content ko fallback se replace nahi karta; purana UI rakhta hai aur naya background mein tayaar karta hai. Urgent update hota toh fallback dikhta.
:::

::: quiz
@q Error boundary in mein se kaunsa error pakdegi?
@options
- `onClick` handler ke andar throw
- `setTimeout` callback ke andar throw
- Child component ke render ke dauran `undefined.name` padhna
- Boundary ke apne fallback render mein throw
@answer 3
@explain Boundary sirf children ke render/lifecycle errors (aur `use(rejectedPromise)`) pakadti hai. Event handler aur async errors render ke bahar hain; boundary ka apna error parent boundary tak jaata hai.
:::

::: quiz
@q `getDerivedStateFromError` aur `componentDidCatch` mein sahi farak kaunsa hai?
@options
- Dono same hain, koi bhi use karo
- `getDerivedStateFromError` commit phase mein logging ke liye, `componentDidCatch` render phase mein state ke liye
- `componentDidCatch` sirf server pe chalta hai
- `getDerivedStateFromError` render phase mein (pure, state return karke fallback), `componentDidCatch` commit phase mein (side effects jaise logging)
@answer 4
@explain Static `getDerivedStateFromError` render ke dauran chalta hai, isliye pure hona chahiye aur sirf state return karta hai. `componentDidCatch` commit ke baad chalta hai, logging/monitoring yahan.
:::

::: quiz
@q Error boundary fallback pe gayi. Ab parent ne naye, sahi props diye (`userId` badla). Boundary ka kya hoga?
@options
- Automatically reset hokar naya content dikhayegi
- Fallback hi dikhati rahegi, jab tak reset na ho ya `key` na badle
- Crash ho jaayegi
- Parent boundary ko error bhej degi
@answer 2
@explain Boundary ka error state props badalne se clear nahi hota. `key={userId}` se remount karo, ya reset callback / `resetKeys` use karo.
:::

::: quiz
@q React 19 mein kisi error ko koi boundary nahi pakadti. Kya hota hai?
@options
- Sirf woh component gayab hota hai
- Error ignore hota hai aur purana UI rehta hai
- Poora root unmount hota hai aur `onUncaughtError` (default `reportError`) chalta hai
- `onCaughtError` chalta hai
@answer 3
@explain Uncaught render error pe React poora root tree unmount kar deta hai (React 16 se). React 19 mein ye `onUncaughtError` root option ke through report hota hai; `onCaughtError` sirf boundary ke pakde errors ke liye hai.
:::

::: quiz
@q `renderToPipeableStream` mein `onShellReady` aur `onAllReady` ka sahi use kya hai?
@options
- `onShellReady` pe users ke liye stream shuru karo; `onAllReady` crawlers/static generation ke liye jahan poora HTML chahiye
- Dono same time pe chalte hain
- `onAllReady` pe users ke liye pipe karo, `onShellReady` sirf logging ke liye
- `onShellReady` sirf client pe chalta hai
@answer 1
@explain Shell (ready HTML + fallbacks) jaldi bhejne se first paint fast hota hai, baaki boundaries chunks mein stream hoti hain. `onAllReady` tab chalta hai jab sab boundaries resolve ho gayi: crawlers ya static output ke liye.
:::

::: quiz
@q Next.js App Router mein `app/dashboard/error.tsx` kaunsa error **nahi** pakdegi?
@options
- `app/dashboard/page.tsx` ka render error
- `app/dashboard/settings/page.tsx` ka render error
- Dashboard page ke andar ke Client Component ka render error
- `app/dashboard/layout.tsx` ka render error
@answer 4
@explain Segment ke andar order hai layout → error boundary → loading → page. Same segment ka layout boundary ke bahar hai, toh uske errors parent segment ki `error.tsx` (ya root pe `global-error.tsx`) pakadti hai.
:::
