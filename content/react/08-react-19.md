# React 19 → 19.3: Actions, use(), Compiler, Activity, View Transitions

Pichhle chapters mein React ka core dekha: reconciliation ([react-01](#/topic/react-01)), hooks ([react-02](#/topic/react-02)), memoization ([react-04](#/topic/react-04)), Suspense ([react-05](#/topic/react-05)). Ab ek release-by-release tour, kyunki SDE-2 frontend rounds mein "React 19 mein kya naya hai, aur kyun?" ab standard sawaal hai, aur Next.js 16 ka App Router in sab features pe khada hai. Har feature ke liye teen cheezein: **kaunsi problem solve karta hai**, **code**, aur jahan React DOM dikha sakta hai wahan **runnable demo**. Aage: React 19 ke Actions (`startTransition(async ...)`, `useActionState`, `<form action>`, `useFormStatus`, `useOptimistic`), `use()`, ref as a prop aur ref cleanup, `<Context>` as provider, document metadata, stylesheets/scripts/preloading, behtar hydration errors, kya hata diya gaya; phir React Compiler 1.0; React 19.2 (`<Activity>`, `useEffectEvent`, `cacheSignal`, Partial Pre-rendering, Performance Tracks, `useId` prefix); React 19.3 (`<ViewTransition>`, `addTransitionType`, Fragment refs, `browser()`, Trusted Types, Strict Mode during hydration); upgrade checklist; ek summary table; aur traps.

Saare demos installed **React 19.3.1** ke **development build** pe chalaye gaye hain (jaise `next dev`): jsdom ke andar React DOM aur React Testing Library ke saath. Jahan production build alag behave karta hai, wahan bataya hai. Server Components aur Server Actions ki depth [react-10](#/topic/react-10) aur [react-12](#/topic/react-12) mein hai; yahan sirf utna jitna is chapter ke features samajhne ke liye chahiye.

## Release timeline ek nazar mein

| Release | Kab | Headline |
|---|---|---|
| React 19 | Dec 2024 | Actions, `useActionState`, `useFormStatus`, `useOptimistic`, `use()`, ref as prop, `<Context>` provider, metadata/stylesheet/preload support, Server Components stable for frameworks |
| React 19.1 | 2025 | Owner Stacks (`captureOwnerStack`, dev-only), chhote fixes |
| React 19.2 | Oct 1, 2025 | `<Activity>`, `useEffectEvent`, `cacheSignal`, Partial Pre-rendering APIs, Performance Tracks, batched Suspense reveals, `useId` prefix `_r_` |
| React Compiler 1.0 | Oct 7, 2025 | Auto-memoization stable, Babel plugin, compiler-powered lint rules |
| React 19.3 | Sept 9, 2026 | `<ViewTransition>`, `addTransitionType`, Fragment refs, `browser()`, Trusted Types, Strict Mode double effects during hydration |

React 20 abhi nahi aaya. Next.js 16.4+ React 19.3 ship karta hai, toh Next app mein ye sab available hai.

::: interview
"React 19 ka sabse bada idea ek line mein?" Achha jawab: "**Actions**: async kaam (form submit, mutation) ko transition ke andar chalao, aur React khud pending state, errors, optimistic UI aur form reset sambhaalta hai. Baaki features (`useActionState`, `useFormStatus`, `useOptimistic`, `<form action>`) isi model ke tukde hain." Phir `use()` aur Compiler pe aao.
:::

## Actions: async kaam ka naya model

### Pehle kya likhte the

React 18 mein har mutation ke liye yahi boilerplate tha:

```tsx
import { useState } from 'react';

declare function updateName(name: string): Promise<string | null>;

export function OldNameForm() {
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isPending, setIsPending] = useState(false);

  async function handleSubmit() {
    setIsPending(true);                 // 1. manual pending flag
    const err = await updateName(name);
    setIsPending(false);                // 2. easy to forget on the error path
    if (err) { setError(err); return; } // 3. manual error state
    setError(null);
  }

  return (
    <>
      <input value={name} onChange={(e) => setName(e.target.value)} />
      <button onClick={handleSubmit} disabled={isPending}>Save</button>
      {error && <p>{error}</p>}
    </>
  );
}
```

Teen state variables, aur bugs ke liye bahut jagah: `throw` hua toh `isPending` kabhi `false` nahi hoga, do clicks ka response ulta aaya toh purana result naye ko overwrite karega, optimistic UI chahiye toh rollback khud likho. Spring MVC mein ye sab server pe hota tha (form POST → controller → redirect); SPA mein ye client ka sar-dard ban gaya.

### Async transition: `startTransition(async () => ...)`

React 18 mein transition sirf sync function leta tha. React 19 mein transition ke andar **async function** de sakte ho. Isi ko React **Action** kehta hai: ek function jo transition ke andar chalta hai. Jab tak async function chal raha hai, `isPending` `true` rehta hai, chahe beech mein kitne bhi `await` hon.

```tsx run dom
import { Component, useState, useTransition, type ReactNode } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

// A fake server we answer by hand, so the output never depends on timing
const waiting: Array<() => void> = [];
const serverReply = () => new Promise<void>((r) => waiting.push(r));
const respond = () => waiting.shift()?.();

async function updateName(name: string): Promise<string | null> {
  await serverReply();
  if (name === '') return 'Name is required';             // expected error: return it
  if (name === 'crash') throw new Error('500 from server'); // unexpected error: throw
  return null;
}

class ErrorBoundary extends Component<{ children: ReactNode }, { error: string }> {
  state = { error: '' };
  static getDerivedStateFromError(e: Error) { return { error: e.message }; }
  render() { return this.state.error ? <p>Boundary caught: {this.state.error}</p> : this.props.children; }
}

function NameForm() {
  const [name, setName] = useState('Asha');
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const save = (next: string) => {
    startTransition(async () => {
      const err = await updateName(next);
      startTransition(() => {             // state updates after an await: wrap them again
        if (err) setError(err);
        else { setName(next); setError(null); }
      });
    });
  };

  return (
    <>
      <button onClick={() => save('Ravi')}>save Ravi</button>
      <button onClick={() => save('')}>save empty</button>
      <button onClick={() => save('crash')}>save crash</button>
      <p>name: {name}</p>
      {isPending && <p>Saving...</p>}
      {error && <p>error: {error}</p>}
    </>
  );
}

const user = userEvent.setup();
render(<ErrorBoundary><NameForm /></ErrorBoundary>);
const status = () => `${screen.getByText(/name:/).textContent} | Saving shown: ${!!screen.queryByText('Saving...')}`;

await user.click(screen.getByText('save Ravi'));
console.log('A. right after click :', status());
respond();
await screen.findByText('name: Ravi');
console.log('B. after the action  :', status());
await user.click(screen.getByText('save empty'));
respond();
console.log('C.', (await screen.findByText(/error:/)).textContent);
await user.click(screen.getByText('save crash'));
respond();
console.log('D.', (await screen.findByText(/Boundary caught/)).textContent);
```

```output
A. right after click : name: Asha | Saving shown: true
B. after the action  : name: Ravi | Saving shown: false
C. error: Name is required
D. Boundary caught: 500 from server
```

Kya hua:

- **A**: click ke turant baad `isPending` true, naam abhi purana. Humne `setIsPending` kabhi nahi likha.
- **B**: async function khatam hui aur andar wala update commit hua, tab `isPending` false.
- **C**: expected errors (validation) ko **return** karo aur state mein dikhao.
- **D**: Action ke andar **throw** hua error nearest error boundary tak jaata hai, jaise render error. Java ke unchecked exception jaisa: expected cases ko value banao, unexpected ko upar bubble hone do.

::: warn
**`await` ke baad wale state updates ko dobara `startTransition` mein lapeto.** JavaScript abhi async context ko `await` ke paar carry nahi kar sakta (AsyncContext proposal aane tak), toh React ko pata nahi chalta ki `await` ke baad ka `setName` usi transition ka hissa hai. Bina wrap kiye woh normal urgent update ban jaata hai (Suspense fallback dikha sakta hai, transition ke saath batch nahi hota). React docs isse known limitation bolte hain. `useActionState` aur `<form action>` mein ye dikkat nahi, kyunki wahan state return value se aati hai.
:::

Action kya-kya deta hai:

| Cheez | Kaise |
|---|---|
| Pending state | Transition shuru hote hi `isPending = true`, async function settle hone tak |
| Errors | Throw → error boundary; expected errors return karo |
| Optimistic updates | `useOptimistic` (neeche) |
| Forms | `<form action={fn}>`, `<button formAction={fn}>`: submit pe fn transition mein chalta hai, success ke baad uncontrolled fields reset |
| Sequencing | `useActionState` calls queue mein ek-ek karke chalte hain |

### `useActionState`: action + state ek hook mein

Signature:

```tsx
import { useActionState } from 'react';

type State = { message: string };
async function action(previousState: State, formData: FormData): Promise<State> {
  return { message: `got ${String(formData.get('q'))} after "${previousState.message}"` };
}

export function Search() {
  // [current state, the action to pass to <form>/call, isPending]
  const [state, formAction, isPending] = useActionState(action, { message: '' });
  return (
    <form action={formAction}>
      <input name="q" />
      <button disabled={isPending}>Go</button>
      <p>{state.message}</p>
    </form>
  );
}
```

Pattern **reducer** jaisa hai: action ko `(previousState, payload)` milta hai aur woh **naya state return** karta hai (async ho sakta hai). Form se call hua toh payload `FormData` hota hai. Teesra optional argument `permalink` hai: Server Functions ke saath progressive enhancement ke liye, JS load hone se pehle form submit ho toh browser us URL pe jaaye.

Ab ek form ke saath poora flow. `useFormStatus` wala button alag component hai (kyun, woh agle section mein):

```tsx run dom
import { useActionState } from 'react';
import { useFormStatus } from 'react-dom';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

// A fake server we answer by hand, so the output never depends on timing
const waiting: Array<() => void> = [];
const serverReply = () => new Promise<void>((r) => waiting.push(r));
const respond = () => waiting.shift()?.();
const log: string[] = [];

type State = { msg: string; count: number };
async function subscribe(prev: State, formData: FormData): Promise<State> {
  const email = String(formData.get('email') ?? '');
  log.push(`action called: prev.count=${prev.count}, email="${email}"`);
  await serverReply();
  if (!email.includes('@')) return { msg: 'Invalid email', count: prev.count };
  return { msg: `Subscribed ${email}`, count: prev.count + 1 };
}

function SubmitButton() {
  const { pending } = useFormStatus();          // reads the status of the PARENT <form>
  log.push(`SubmitButton pending=${pending}`);
  return <button type="submit" disabled={pending}>{pending ? 'Saving...' : 'Subscribe'}</button>;
}

function Newsletter() {
  const [state, formAction, isPending] = useActionState(subscribe, { msg: '', count: 0 });
  log.push(`Newsletter render: isPending=${isPending}, msg="${state.msg}"`);
  return (
    <form action={formAction}>
      <input name="email" aria-label="email" />
      <SubmitButton />
      <p role="status">{state.msg}</p>
    </form>
  );
}

const user = userEvent.setup();
render(<Newsletter />);
await user.type(screen.getByLabelText('email'), 'dev@example.com');
log.length = 0;
await user.click(screen.getByRole('button'));
console.log(log.splice(0).join('\n'));
respond();
await screen.findByText('Subscribed dev@example.com');
console.log(log.join('\n'));
console.log('input after success:', JSON.stringify((screen.getByLabelText('email') as HTMLInputElement).value));
```

```output
action called: prev.count=0, email="dev@example.com"
Newsletter render: isPending=true, msg=""
SubmitButton pending=true
Newsletter render: isPending=false, msg="Subscribed dev@example.com"
SubmitButton pending=false
input after success: ""
```

Notice karo:

- Humne `onSubmit`, `e.preventDefault()`, `new FormData(e.target)` kuch nahi likha. `<form action={fn}>` pe React submit intercept karta hai, `FormData` banata hai aur action ko transition mein chalata hai.
- `isPending` (form wale component mein) aur `useFormStatus().pending` (child mein) dono true hue.
- Action ke baad **uncontrolled input reset** ho gaya (`""`). React 19 function-action wale forms ko action successfully khatam hone pe reset karta hai, jaise browser ka native form submit karta. Manual reset chahiye toh `requestFormReset(form)` (react-dom) hai. Validation error pe bhi reset hota hai, isliye Trap 5 dekho.

**Queueing**: `useActionState` ka dispatch baar-baar call karo toh calls **ek ke baad ek** chalte hain, aur har call ko pichhle ka result milta hai. Isse "do clicks, responses ulte aaye" wala race khatam:

```tsx run dom
import { useActionState, startTransition } from 'react';
import { render, screen, act } from '@testing-library/react';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const log: string[] = [];

async function addToCart(prevQty: number, delta: number) {
  log.push(`start delta=${delta} prev=${prevQty}`);
  await sleep(10);
  log.push(`end   delta=${delta} -> ${prevQty + delta}`);
  return prevQty + delta;
}

let dispatchRef: (delta: number) => void = () => {};
function Cart() {
  const [qty, dispatch, isPending] = useActionState(addToCart, 0);
  dispatchRef = dispatch;
  return <p>qty={qty} pending={String(isPending)}</p>;
}

render(<Cart />);
act(() => {
  // Called outside a form: wrap the dispatch in startTransition
  startTransition(() => { dispatchRef(1); dispatchRef(2); dispatchRef(3); });
});
await screen.findByText('qty=6 pending=false');
console.log(log.join('\n'));
```

```output
start delta=1 prev=0
end   delta=1 -> 1
start delta=2 prev=1
end   delta=2 -> 3
start delta=3 prev=3
end   delta=3 -> 6
```

Teeno calls ek saath aaye, par action ek waqt pe ek hi chala. Ye ek built-in **serial queue** hai, kuch-kuch `Executors.newSingleThreadExecutor()` jaisa. Flip side: slow action ho toh baad wale clicks wait karte hain; agar "sirf latest jeete" chahiye toh `useActionState` sahi tool nahi, wahan cancel/ignore logic (AbortController) chahiye.

::: note
Form ke bahar dispatch call karna ho (button `onClick`, keyboard shortcut), toh use `startTransition` mein lapeto. Warna React dev warning deta hai ("An async function with useActionState was called outside of a transition...") aur `isPending` update nahi hota (Trap 7). `<form action>` aur `formAction` prop pe ye khud ho jaata hai.
:::

### `<form action>` aur `useFormStatus`

React DOM ne `<form>`, `<button>` aur `<input type="submit">` ko function actions sikhaye:

- `<form action={fn}>`: submit pe `fn(formData)` transition mein chalta hai.
- `<button formAction={fn}>`: ek form mein alag-alag buttons ke alag actions (Save draft / Publish).
- `action` mein string URL doge toh purana native behaviour.

`useFormStatus()` (import `react-dom` se, `react` se nahi) parent `<form>` ka status deta hai: `{ pending, data, method, action }`. Ye context ki tarah kaam karta hai, isliye **sirf us component mein jo form ke andar render ho**. Jis component ne `<form>` khud render kiya, uske liye `pending` hamesha `false` (Trap 1). Isi wajah se design-system ka `<SubmitButton>` bina props ke apne aap disable ho sakta hai: koi prop drilling nahi.

Server Functions ke saath (Next.js mein `'use server'`) yahi `<form action={serverFn}>` JavaScript load hone se pehle bhi kaam karta hai (progressive enhancement): browser normal POST bhejta hai. Uski poori kahani [react-12](#/topic/react-12) mein.

### `useOptimistic`: pehle dikhao, server baad mein bataye

Like button, chat message, todo add: user ko turant feedback chahiye, server 300 ms baad haan/naa bolega. `useOptimistic(actualState, reducer)` ek **temporary** value deta hai jo sirf tab tak dikhti hai jab tak Action chal raha hai. Action khatam hote hi React optimistic value phenk deta hai aur `actualState` pe wapas aata hai. Success pe tumne asli state update kar di hoti hai, toh fark nahi dikhta; failure pe asli state badli hi nahi, toh **rollback apne aap**.

```tsx run dom
import { useOptimistic, useState, startTransition } from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

type Todo = { text: string; pending?: boolean };
// A fake server we answer by hand, so the output never depends on timing
const waiting: Array<() => void> = [];
const serverReply = () => new Promise<void>((r) => waiting.push(r));
const respond = () => waiting.shift()?.();

async function saveTodo(text: string): Promise<Todo> {
  await serverReply();
  if (text.includes('fail')) throw new Error('server rejected');
  return { text };
}

function Todos() {
  const [todos, setTodos] = useState<Todo[]>([{ text: 'buy milk' }]);
  const [error, setError] = useState('');
  const [optimisticTodos, addOptimistic] = useOptimistic(
    todos,
    (current: Todo[], text: string) => [...current, { text, pending: true }],
  );

  function add(text: string) {
    startTransition(async () => {
      addOptimistic(text);                                      // shows instantly
      try {
        const saved = await saveTodo(text);
        startTransition(() => { setTodos((t) => [...t, saved]); setError(''); });  // the real state
      } catch (e) {
        // real state untouched: the optimistic item just disappears when the action ends
        startTransition(() => setError((e as Error).message));
      }
    });
  }

  return (
    <>
      <button onClick={() => add('call mom')}>add ok</button>
      <button onClick={() => add('fail me')}>add bad</button>
      <ul>
        {optimisticTodos.map((t) => (
          <li key={t.text}>{t.text}{t.pending ? ' (saving...)' : ''}</li>
        ))}
      </ul>
      {error && <p>Error: {error}</p>}
    </>
  );
}

const items = () => screen.getAllByRole('listitem').map((li) => li.textContent).join(', ');
const user = userEvent.setup();
render(<Todos />);

await user.click(screen.getByText('add ok'));
console.log('right after click :', items());
respond();
await waitFor(() => { if (items().includes('saving')) throw new Error('still saving'); });
console.log('after server ok  :', items());

await user.click(screen.getByText('add bad'));
console.log('right after click :', items());
respond();
await screen.findByText(/Error:/);
console.log('after server fail:', items(), '|', screen.getByText(/Error:/).textContent);
```

```output
right after click : buy milk, call mom (saving...)
after server ok  : buy milk, call mom
right after click : buy milk, call mom, fail me (saving...)
after server fail: buy milk, call mom | Error: server rejected
```

Rules jo interviewer sunna chahta hai:

1. Optimistic setter **Action/transition ke andar** call karo. Bahar call kiya toh value ek render ke liye dikhti hai aur turant gayab (Trap 3).
2. Rollback ka code nahi likhna padta: optimistic state "derived overlay" hai, asli state ke upar.
3. `pending: true` jaisa flag daalke UI mein "saving..." dikhao, taaki user ko pata ho ki abhi confirm nahi hua.
4. Key stable rakho (yahan text; real app mein client-generated id), taaki optimistic item se real item pe switch hone pe DOM remount na ho.

## `use()`: promise aur context ko render mein padhna

`use(resource)` ek naya API hai jo **promise** ya **context** padhta hai. Ye hook jaisa dikhta hai par ek bada farak: **`if` ya loop ke andar call kar sakte ho** (hooks ki tarah top-level ki shart nahi). Bas component ya hook ke andar hona chahiye, aur `try/catch` ke andar nahi.

### `use(promise)` + Suspense

`use(promise)` promise pending ho toh component ko **suspend** karta hai (nearest `<Suspense>` ka fallback dikhta hai), fulfilled ho toh value return karta hai, rejected ho toh nearest error boundary ko error deta hai. Suspense ki mechanics [react-05](#/topic/react-05) mein hain.

```tsx run dom
import { Suspense, use } from 'react';
import { render, screen, act } from '@testing-library/react';

const log: string[] = [];
let renders = 0;

// Created ONCE, outside render (in real apps: a Server Component, a router loader, or a cache).
// We settle it by hand below, so the demo does not depend on timing.
type User = { id: number; name: string };
let resolveUser: (u: User) => void = () => {};
const userPromise = new Promise<User>((resolve) => { resolveUser = resolve; });

function Profile({ promise }: { promise: Promise<User> }) {
  renders++;
  const user = use(promise);            // suspends until the promise settles
  log.push(`Profile got ${user.name}`);
  return <h2>{user.name}</h2>;
}

const { container } = await act(async () => render(
  <Suspense fallback={<p>Loading profile...</p>}>
    <Profile promise={userPromise} />
  </Suspense>
));
console.log('first paint:', container.innerHTML);
resolveUser({ id: 7, name: 'user-7' });   // "the server responded"
await screen.findByText('user-7');
console.log('after await:', container.innerHTML);
console.log(log.join(' | '), '| rendered more than once?', renders > 1);
```

```output
first paint: <p>Loading profile...</p>
after await: <h2>user-7</h2>
Profile got user-7 | rendered more than once? true
```

`use()` component ko "pause" nahi karta: suspend hone par us render ka kaam phenk diya jaata hai, aur promise resolve hone pe React component ko **upar se dobara** chalata hai. Dusri baar `use(promise)` ko wahi (ab fulfilled) promise milta hai, toh value turant aati hai. Isliye **promise ki identity stable honi chahiye**. Render ke andar `fetch()` karke naya promise banaya toh har retry pe naya promise, naya suspend: infinite loop (Trap 2). React docs saaf kehte hain: client component mein render ke dauran bane promises support nahi; promise Server Component se aaye, ya kisi Suspense-compatible library/cache se.

Next.js mein common pattern: Server Component fetch **shuru** karta hai (await nahi karta) aur promise client component ko prop mein deta hai. Server pe data stream hota hai, client `use()` se padhta hai:

```tsx
// app/orders/page.tsx  (Server Component; in a real app OrderList lives in its own 'use client' file)
import { Suspense, use } from 'react';

type Order = { id: string; total: number };

async function getOrders(): Promise<Order[]> {
  const res = await fetch('https://api.example.com/orders');
  return res.json();
}

export default function OrdersPage() {
  const ordersPromise = getOrders();          // start the fetch, do NOT await: the page shell streams first
  return (
    <Suspense fallback={<p>Loading orders...</p>}>
      <OrderList ordersPromise={ordersPromise} />
    </Suspense>
  );
}

// app/orders/order-list.tsx  ('use client' at the top of that file)
function OrderList({ ordersPromise }: { ordersPromise: Promise<Order[]> }) {
  const orders = use(ordersPromise);
  return <ul>{orders.map((o) => <li key={o.id}>{o.id}: {o.total}</li>)}</ul>;
}
```

### `use(context)`: conditional context

`useContext` hook ke rules follow karta hai: early return ke baad call nahi kar sakte. `use(Context)` kar sakta hai:

```tsx run dom
import { createContext, use } from 'react';
import { render } from '@testing-library/react';

const ThemeContext = createContext('light');

function Badge({ show }: { show: boolean }) {
  if (!show) return null;                 // early return BEFORE reading context
  const theme = use(ThemeContext);        // fine with use(); not allowed with useContext
  return <span>badge:{theme}</span>;
}

const { container } = render(
  <ThemeContext value="dark">
    <Badge show={false} />
    <Badge show />
  </ThemeContext>
);
console.log(container.innerHTML);
```

```output
<span>badge:dark</span>
```

| | `useContext(C)` | `use(C)` | `use(promise)` | `await` (Server Component) |
|---|---|---|---|---|
| Kahan | Component/hook top level | Component/hook, `if`/loop mein bhi | Component/hook, `if`/loop mein bhi | Sirf `async` Server Component |
| Pending pe | n/a | n/a | Suspend → fallback | Server pe render rukta hai |
| Error pe | n/a | n/a | Nearest error boundary | Error boundary / `error.tsx` |
| `try/catch` mein | Haan | Nahi | Nahi (`promise.catch` use karo) | Haan |

## Ref as a prop, ref cleanup, `<Context>` as provider

Teen chhote par roz ke kaam ke badlaav, ek demo mein:

```tsx run dom
import { createContext, use, useRef, useState, type Ref } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const log: string[] = [];

// 1. ref is a normal prop now: no forwardRef wrapper
function TextInput({ label, ref }: { label: string; ref?: Ref<HTMLInputElement> }) {
  return <input aria-label={label} ref={ref} />;
}

// 2. A ref callback can return a cleanup function
function Tracked({ name }: { name: string }) {
  return (
    <div
      ref={(node) => {
        log.push(`attach ${name} (${node?.tagName})`);
        return () => { log.push(`cleanup ${name}`); };
      }}
    >
      {name}
    </div>
  );
}

// 3. <Context value> is the provider
const LocaleContext = createContext('en-IN');
function Price({ amount }: { amount: number }) {
  const locale = use(LocaleContext);
  return <span>{locale}: {amount}</span>;
}

function App() {
  const inputRef = useRef<HTMLInputElement>(null);
  const [show, setShow] = useState(true);
  return (
    <LocaleContext value="hi-IN">
      <TextInput label="search" ref={inputRef} />
      <button onClick={() => inputRef.current?.focus()}>focus</button>
      <button onClick={() => setShow((s) => !s)}>toggle</button>
      {show && <Tracked name="banner" />}
      <Price amount={499} />
    </LocaleContext>
  );
}

const user = userEvent.setup();
render(<App />);
await user.click(screen.getByText('focus'));
console.log('focused element:', document.activeElement?.getAttribute('aria-label'));
await user.click(screen.getByText('toggle'));
await user.click(screen.getByText('toggle'));
console.log(log.join(' | '));
console.log(screen.getByText(/hi-IN/).textContent);
```

```output
focused element: search
attach banner (DIV) | cleanup banner | attach banner (DIV)
hi-IN: 499
```

**1. `ref` as a prop.** Function components ab `ref` ko normal prop ki tarah le sakte hain. `forwardRef` ki zaroorat nahi. `forwardRef` abhi bhi kaam karta hai, aur React team ne kaha hai ki future version mein ise deprecate karenge; naye code mein mat likho. Ek side effect: `element.ref` padhna deprecated hai (ab `element.props.ref`). Class components pe `ref` abhi bhi instance deta hai, prop nahi.

**2. Ref cleanup.** Ref callback se function return karo toh React unmount pe woh cleanup chalata hai, `null` ke saath callback call nahi karta. `ResizeObserver`/`IntersectionObserver` lagana ab ek jagah pe ho jaata hai, `useEffect` + `useRef` ki jodi ke bina. TypeScript gotcha: `ref={el => (x = el)}` jaisa implicit return ab type error hai, kyunki return value cleanup samjhi jaati hai; braces lagao. Aur inline ref callback har render pe naya function hai, toh cleanup + attach har render pe chalega (Trap 4).

**3. `<Context value>`.** `<ThemeContext.Provider value>` ki jagah seedha `<ThemeContext value>`. `.Provider` abhi kaam karta hai, aage deprecate hoga. Codemod available hai.

## Document metadata, stylesheets, scripts aur preloading

### `<title>`, `<meta>`, `<link>` kahin bhi render karo

Pehle `<title>` badalne ke liye `react-helmet` ya `useEffect(() => { document.title = ... })` lagta tha. React 19 mein component tree mein kahin bhi `<title>`, `<meta>`, `<link>` likho, React DOM unhe `<head>` mein **hoist** kar deta hai, client pe bhi aur server rendering mein bhi:

```tsx run dom
import { useState } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

function ProductPage({ name }: { name: string }) {
  return (
    <article>
      <title>{`${name} | Shop`}</title>
      <meta name="description" content={`Buy ${name}`} />
      <h1>{name}</h1>
    </article>
  );
}

function App() {
  const [name, setName] = useState('Desk Lamp');
  return <><button onClick={() => setName('Office Chair')}>next</button><ProductPage name={name} /></>;
}

const user = userEvent.setup();
const { container } = render(<App />);
console.log('head :', document.head.innerHTML);
console.log('title:', document.title);
console.log('body :', container.innerHTML);
await user.click(screen.getByText('next'));
console.log('after navigation -> title:', document.title, '| <title> tags in head:', document.head.querySelectorAll('title').length);
```

```output
head : <title>Desk Lamp | Shop</title><meta name="description" content="Buy Desk Lamp">
title: Desk Lamp | Shop
body : <button>next</button><article><h1>Desk Lamp</h1></article>
after navigation -> title: Office Chair | Shop | <title> tags in head: 1
```

`<title>` ka text ek single string do (`{`${name} | Shop`}`), `{name} | Shop` nahi; warna woh do text nodes ban jaate hain aur React warning deta hai. Next.js mein metadata ke liye apna `metadata` / `generateMetadata` API hai (streaming aur dedupe ke saath), wahan wahi use karo ([react-09](#/topic/react-09)); React ka built-in support plain React apps aur libraries ke liye kaam ka hai.

### Stylesheets with `precedence`, async scripts, preloading APIs

Server rendering mein dekho kya hota hai:

```tsx run
import { preload, preinit, prefetchDNS, preconnect } from 'react-dom';
import { renderToString } from 'react-dom/server';

function ProductPage({ name }: { name: string }) {
  preload('/fonts/inter.woff2', { as: 'font', type: 'font/woff2', crossOrigin: 'anonymous' });
  preinit('/js/analytics.js', { as: 'script' });      // load AND execute
  prefetchDNS('https://cdn.example.com');
  preconnect('https://api.example.com');
  return (
    <article>
      <title>{`${name} | Shop`}</title>
      <meta name="description" content={`Buy ${name}`} />
      <link rel="stylesheet" href="/css/product.css" precedence="default" />
      <link rel="stylesheet" href="/css/base.css" precedence="low" />
      <script async src="/js/reviews.js" />
      <h1>{name}</h1>
      <script async src="/js/reviews.js" />
    </article>
  );
}

const html = renderToString(<html><head /><body><ProductPage name="Desk Lamp" /></body></html>);
console.log(html.replace(/></g, '>\n<'));
```

```output
<html>
<head>
<link href="https://cdn.example.com" rel="dns-prefetch"/>
<link rel="preconnect" href="https://api.example.com"/>
<link rel="preload" href="/fonts/inter.woff2" as="font" crossorigin="" type="font/woff2"/>
<link rel="stylesheet" href="/css/product.css" data-precedence="default"/>
<link rel="stylesheet" href="/css/base.css" data-precedence="low"/>
<script src="/js/analytics.js" async="">
</script>
<script async="" src="/js/reviews.js">
</script>
<title>Desk Lamp | Shop</title>
<meta name="description" content="Buy Desk Lamp"/>
</head>
<body>
<article>
<h1>Desk Lamp</h1>
</article>
</body>
</html>
```

Ek-ek karke:

- **Hoisting**: `<body>` mein likhi har cheez `<head>` mein pahunchi; article mein sirf `<h1>` bacha.
- **Priority order**: is output mein dekho, React head ko priority se likhta hai: DNS prefetch/preconnect → preloads → stylesheets → scripts → metadata. Browser ko jaldi pata chalta hai kya download karna hai.
- **`precedence`**: `<link rel="stylesheet" precedence="...">` wali stylesheets React manage karta hai: dedupe, aur same precedence wali group mein. Groups ka order precedence string ke naam se nahi, **pehli baar dikhne ke order** se tay hota hai (yahan "default" pehle mila, toh "low" ke upar). Client pe React aisi stylesheet ke load hone tak us content ko commit nahi karta jo use karta hai, toh unstyled flash nahi hota. `precedence` na do toh plain `<link>` jaisa behaviour, React manage nahi karta.
- **Async scripts dedupe**: `<script async src>` do baar render kiya, HTML mein ek baar aaya. Do components jo same widget script maangte hain, ab dono apne paas `<script>` rakh sakte hain.
- **Resource APIs** (`react-dom` se): `prefetchDNS(href)`, `preconnect(href)`, `preload(href, { as })`, `preloadModule`, `preinit(href, { as: 'script' | 'style' })` (download **aur** execute/apply), `preinitModule`. Render mein ya event handler mein call kar sakte ho; SSR mein woh `<head>` mein jaate hain, client pe DOM mein inject hote hain. Frameworks (Next.js) andar yahi use karte hain.

::: tip
Interview mein ise Core Web Vitals se jodo ([js-11](#/topic/js-11)): font ka `preload` LCP aur CLS sudharta hai, third-party domain ka `preconnect` TLS handshake ka time bachata hai, `precedence` wali stylesheets FOUC rokti hain. "React 19 resource loading ko component ke paas le aaya, jahan pata hai ki kya chahiye."
:::

## Hydration errors ab padhne layak hain

React 18 mein ek mismatch pe console mein kai alag errors aate the ("Text content did not match", "An error occurred during hydration...") bina ye bataye ki kya alag tha. React 19 **ek** error deta hai, common causes ki list aur **diff** ke saath:

```tsx run dom
import { hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { act } from '@testing-library/react';

function Clock({ time }: { time: string }) {
  return <p>Rendered at {time}</p>;
}

const container = document.createElement('div');
container.innerHTML = renderToString(<Clock time="10:00:00" />);      // server HTML
await act(async () => {
  hydrateRoot(container, <Clock time="10:00:01" />, {                 // client renders a different time
    onRecoverableError(e: unknown) { console.log((e as Error).message); },
  });
});
console.log('final DOM:', container.innerHTML);
```

```output
Hydration failed because the server rendered text didn't match the client. As a result this tree will be regenerated on the client. This can happen if a SSR-ed Client Component used:

- A server/client branch `if (typeof window !== 'undefined')`.
- Variable input such as `Date.now()` or `Math.random()` which changes each time it's called.
- Date formatting in a user's locale which doesn't match the server.
- External changing data without sending a snapshot of it along with the HTML.
- Invalid HTML tag nesting.

It can also happen if the client has a browser extension installed which messes with the HTML before React loaded.

https://react.dev/link/hydration-mismatch

  <Clock time="10:00:01">
    <p>
+     10:00:01
-     10:00:00

final DOM: <p>Rendered at 10:00:01</p>
```

`+` client ka, `-` server ka. React ne us tree ko client pe dobara render karke recover kiya (isliye "recoverable"). Ye diff development build mein hai; production mein message chhota hota hai. React 19 ne ek aur purani pareshani hataayi: browser extensions jo `<head>`/`<body>` mein apne tags daalte hain, unhe hydration ab mostly skip kar deta hai, toh unke kaaran mismatch nahi aata. `createRoot`/`hydrateRoot` ko `onCaughtError` aur `onUncaughtError` options bhi mile, taaki error reporting (Sentry jaisa) ek jagah se ho.

## React 19 mein kya hata diya gaya

Interview mein "deprecated" aur "removed" ka farak bolna important hai. React 19 ne ye **hata diye** (18.3 mein inke liye warnings aa chuki thi):

| Hataya gaya | Ab kya karo |
|---|---|
| Function components pe `propTypes` checks aur `defaultProps` | TypeScript types, aur ES default parameters (`{ name = 'Guest' }`). Class components pe `defaultProps` abhi bhi chalta hai |
| Legacy context (`contextTypes`, `getChildContext`) | `createContext` + `<Context value>` |
| String refs (`ref="input"`) | `useRef` / ref callbacks |
| Module pattern factories, `React.createFactory` | Normal components / JSX |
| `ReactDOM.render`, `ReactDOM.hydrate` | `createRoot(el).render(...)`, `hydrateRoot(el, ...)` |
| `unmountComponentAtNode` | `root.unmount()` |
| `ReactDOM.findDOMNode` | Refs |
| `react-dom/test-utils` (sab kuch, `act` ke alawa) | `act` ab `react` se import; baaki ke liye React Testing Library |
| `react-test-renderer/shallow` | React Testing Library |

**Deprecated (abhi chalte hain, warning dete hain)**: `react-test-renderer` (React Testing Library use karo, [react-07](#/topic/react-07)), `element.ref`, aur `useFormState` (naam badalke `useActionState`, ab `react` se). UMD builds bhi band ho gaye.

Ek runnable proof:

```tsx run
import * as React from 'react';
import * as ReactDOM from 'react-dom';
import { renderToString } from 'react-dom/server';

function Greeting({ name }: { name?: string }) {
  return <p>Hello {name}</p>;
}
Greeting.defaultProps = { name: 'Guest' };        // React 19: silently ignored for function components

function GreetingFixed({ name = 'Guest' }: { name?: string }) {   // ES default parameter
  return <p>Hello {name}</p>;
}

class Banner extends React.Component<{ text?: string }> {
  static defaultProps = { text: 'Sale' };         // classes still support defaultProps
  render() { return <b>{this.props.text}</b>; }
}

console.log(renderToString(<><Greeting /><GreetingFixed /><Banner /></>));
console.log('ReactDOM.render exists?', 'render' in ReactDOM, '| hydrate?', 'hydrate' in ReactDOM,
  '| findDOMNode?', 'findDOMNode' in ReactDOM);
console.log('act exported from react?', typeof React.act);
```

```output
<p>Hello </p><p>Hello <!-- -->Guest</p><b>Sale</b>
ReactDOM.render exists? false | hydrate? false | findDOMNode? false
act exported from react? function
```

Pehla `<p>` khaali hai: `defaultProps` chupchaap ignore hua, koi error nahi. Purane design-system components mein yahi bug upgrade ke baad sabse pehle dikhta hai.

### TypeScript side ke badlaav (`@types/react` 19)

```tsx
import { useRef, type JSX as ReactJSX } from 'react';

// @ts-expect-error -- "Cannot find namespace 'JSX'": the global JSX namespace is gone
const a: JSX.Element = <p />;
const b: ReactJSX.Element = <p />;                 // import it from 'react' (or write React.JSX)

export function Box() {
  // @ts-expect-error -- "Expected 1 arguments, but got 0": useRef now needs an argument
  const r1 = useRef<HTMLDivElement>();
  const r2 = useRef<HTMLDivElement>(null);         // RefObject<HTMLDivElement | null>
  const store: { el: HTMLDivElement | null } = { el: null };
  return (
    <>
      {/* @ts-expect-error -- an implicit return from a ref callback is read as a cleanup function */}
      <div ref={(el) => (store.el = el)} />
      <div ref={(el) => { store.el = el; }} />
      <div ref={r2}>{String(r1)}{String(a)}{String(b)}</div>
    </>
  );
}
```

Aur: `ReactElement` ke `props` ab default `unknown` hain (pehle `any`), aur `MutableRefObject` deprecated hai (`useRef` hamesha `RefObject` deta hai, jiska `current` writable hai).

## React Compiler 1.0

### Kya karta hai

[react-04](#/topic/react-04) mein dekha ki re-renders rokne ke liye `useMemo`, `useCallback`, `React.memo` haath se lagane padte hain, aur galat dependency array ya ek bhoola hua `useCallback` poora memo tod deta hai. **React Compiler** (1.0 stable, Oct 2025) ek **build-time** Babel plugin hai jo tumhare components aur hooks ko analyse karke **apne aap memoize** karta hai: har value aur JSX element ko unki dependencies ke saath cache karta hai, aur dependency badle tabhi dobara compute karta hai. Ye runtime library nahi, compiler hai: output plain JavaScript hai jo ek chhote cache array (`react/compiler-runtime` ka `c`) ka use karta hai.

Ye component likho:

```tsx
function ShopPlain({ currency }: { currency: string }) {
  const items = [499, 999];                       // new array every render
  return <PriceList items={items} currency={currency} />;
}
declare function PriceList(props: { items: number[]; currency: string }): React.ReactNode;
```

Compiler kuch aisa output deta hai (simplified, asli output thoda alag dikhta hai):

```jsx
import { c as _c } from 'react/compiler-runtime';

function ShopPlain({ currency }) {
  const $ = _c(2);                         // 2 cache slots for this component
  let t0;
  if ($[0] !== currency) {                 // re-create only when an input changed
    t0 = <PriceList items={[499, 999]} currency={currency} />;
    $[0] = currency;
    $[1] = t0;
  } else {
    t0 = $[1];                             // same element object as last render
  }
  return t0;
}
```

Same JSX element object wapas aaya, toh React child ko **skip** kar deta hai (props object same hai), `React.memo` ke bina bhi. Ek hand-written model se effect dekho (`useCacheSlots` compiler ke `_c` ki jagah ek chhota stand-in hai):

```tsx run dom
import { useState, type ReactElement } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

// A tiny stand-in for the compiler's runtime cache (the real one is `c` from react/compiler-runtime)
const EMPTY = Symbol('empty');
function useCacheSlots(size: number): unknown[] {
  const [slots] = useState(() => new Array<unknown>(size).fill(EMPTY));
  return slots;
}

let listRenders = 0;
function PriceList({ items, currency }: { items: number[]; currency: string }) {
  listRenders++;
  return <ul>{items.map((p) => <li key={p}>{currency}{p}</li>)}</ul>;
}

// What you write
function ShopPlain() {
  const [clicks, setClicks] = useState(0);
  const items = [499, 999];
  return (
    <>
      <button onClick={() => setClicks(clicks + 1)}>plain {clicks}</button>
      <PriceList items={items} currency="Rs " />
    </>
  );
}

// Roughly what the compiler turns it into (hand-written model)
function ShopCompiled() {
  const $ = useCacheSlots(1);
  const [clicks, setClicks] = useState(0);
  let list;
  if ($[0] === EMPTY) {                       // depends on nothing reactive: build once
    list = <PriceList items={[499, 999]} currency="Rs " />;
    $[0] = list;
  } else {
    list = $[0] as ReactElement;
  }
  return (
    <>
      <button onClick={() => setClicks(clicks + 1)}>compiled {clicks}</button>
      {list}
    </>
  );
}

const user = userEvent.setup();
for (const [Comp, label] of [[ShopPlain, 'plain'], [ShopCompiled, 'compiled']] as const) {
  listRenders = 0;
  const { unmount } = render(<Comp />);
  for (let i = 0; i < 3; i++) await user.click(screen.getByText(new RegExp(label)));
  console.log(`${label.padEnd(8)}: 3 clicks -> PriceList rendered ${listRenders} times`);
  unmount();
}
```

```output
plain   : 3 clicks -> PriceList rendered 4 times
compiled: 3 clicks -> PriceList rendered 1 times
```

Plain version mein har click pe `PriceList` dobara render hua (1 mount + 3). Compiled model mein sirf mount pe. Compiler ye granular memoization har component mein karta hai, conditional branches ke andar bhi, jo `useMemo` se possible nahi (hooks `if` mein nahi lag sakte).

### Enable kaise karte hain

```js
// babel.config.js (any Babel-based setup; the compiler plugin must run first)
module.exports = {
  plugins: [
    ['babel-plugin-react-compiler', { target: '19' }],   // for React 17/18: target '17'/'18' + react-compiler-runtime
  ],
};
```

Next.js 16 mein ek top-level flag (stable, par default off; Next.js andar Babel plugin hi chalata hai, sirf un files pe jinmein JSX/hooks hain):

```ts
// next.config.ts
import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  reactCompiler: true,
  // or, to opt in file by file with the "use memo" directive:
  // reactCompiler: { compilationMode: 'annotation' },
};

export default nextConfig;
```

Install: `npm install -D babel-plugin-react-compiler`. Vite mein `@vitejs/plugin-react` ke `babel.plugins` mein daalo. Compiler React 17+ ke saath chalta hai (17/18 ke liye `react-compiler-runtime` package); React 19 mein runtime built-in hai.

### Compiler kin rules pe bharosa karta hai

Compiler maan ke chalta hai ki tumhara code **Rules of React** follow karta hai. Jo component rule todta hua dikhe, compiler use **chhod deta hai** (compile nahi karta, crash nahi), isliye galat code "slow but correct" rehta hai:

1. Render **pure** ho: same props/state → same JSX; render mein side effects nahi (network, global mutation, `Math.random()` se JSX).
2. Props, state aur hooks ke return values **immutable** treat ho: `props.items.push(x)` nahi, naya array banao.
3. Render ke dauran `ref.current` na padho/likho (sirf effects/handlers mein).
4. Hooks ke rules: top level, same order, sirf components/hooks mein.

`eslint-plugin-react-hooks` (v6+) ke `recommended` preset mein compiler-powered rules aa gaye hain jo ye galtiyan editor mein hi pakadte hain, compiler enable kiye bina bhi. Kisi component ko escape hatch chahiye (jaise koi library jo mutation pe chalti hai) toh function ki pehli line mein directive:

```tsx
export function LegacyChart({ data }: { data: number[] }) {
  'use no memo';                 // the compiler skips this component
  return <canvas data-points={data.length} />;
}
```

`'use no memo'` temporary escape hatch hai, permanent solution nahi; reason comment mein likho aur baad mein theek karo.

### `useMemo`/`useCallback` ki aadatein

- Naye code mein compiler ON hai toh `useMemo`/`useCallback`/`React.memo` **default mein mat lagao**; compiler better granularity se karta hai.
- Purane wale **hatane ki jaldi mat karo**: compiler unke saath bhi kaam karta hai, aur hatane se memoization ka output badal sakta hai (khaaskar jab value kisi effect ki dependency ho).
- `useMemo` ab bhi tab kaam ka jab tumhe **semantic guarantee** chahiye (jaise effect dependency ki identity stable rakhni hai) ya compiler use nahi ho raha.
- Compiler expensive kaam ko fast nahi banata; woh sirf **dobara** kaam karna rokta hai. Slow algorithm slow hi rahega.

Detail aur profiling [react-04](#/topic/react-04) mein.

::: interview
"React Compiler aane ke baad `useMemo` khatam?" Balanced jawab: "Day-to-day memoization compiler karega, aur granular karega, conditionals ke andar bhi. Par woh tabhi kaam karta hai jab code pure ho aur Rules of React follow kare; jo component rule todta hai use woh skip kar deta hai. `useMemo` escape hatch ki tarah rehta hai, jab effect dependency ki identity control karni ho. Aur compiler build-time hai, runtime nahi: bundle mein sirf ek chhota cache helper aata hai."
:::

## React 19.2 (Oct 2025)

### `<Activity>`: chhupao, par state mat khoo

Tabs, sidebar panels, wizard steps: user dusre tab pe gaya aur wapas aaya. `{tab === 'chat' && <Chat />}` se chhupaya toh `Chat` **unmount** hota hai: draft text, scroll position, fetched data sab gaya. CSS se `display: none` kiya toh state bachi par effects (socket, timers, video) background mein chalte rehte hain.

`<Activity mode="visible" | "hidden">` beech ka raasta hai:

- **hidden**: children `display: none` se chhupte hain, **state aur DOM rehte hain**, par **effects unmount** hote hain (cleanups chalte hain), aur unke updates low priority pe defer hote hain.
- **visible**: effects wapas mount hote hain, state jaisi thi waisi.

```tsx run dom
import { Activity, useEffect, useState } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const log: string[] = [];

function Chat() {
  const [draft, setDraft] = useState('');
  useEffect(() => {
    log.push('Chat effect: subscribe to socket');
    return () => { log.push('Chat cleanup: unsubscribe'); };
  }, []);
  log.push(`Chat render (draft="${draft}")`);
  return <input aria-label="draft" value={draft} onChange={(e) => setDraft(e.target.value)} />;
}

function App() {
  const [tab, setTab] = useState<'chat' | 'profile'>('chat');
  return (
    <>
      <button onClick={() => setTab('chat')}>Chat</button>
      <button onClick={() => setTab('profile')}>Profile</button>
      <Activity mode={tab === 'chat' ? 'visible' : 'hidden'}>
        <Chat />
      </Activity>
      {tab === 'profile' && <p>Profile page</p>}
    </>
  );
}

const user = userEvent.setup();
const { container } = render(<App />);
await user.type(screen.getByLabelText('draft'), 'hi');
console.log('1.', log.splice(0).join(' | '));

await user.click(screen.getByText('Profile'));
console.log('2.', log.splice(0).join(' | '));
console.log('   DOM:', container.innerHTML.replace(/<button>.*?<\/button>/g, ''));

await user.click(screen.getByText('Chat'));
console.log('3.', log.splice(0).join(' | '));
console.log('   draft kept:', (screen.getByLabelText('draft') as HTMLInputElement).value);
```

```output
1. Chat render (draft="") | Chat effect: subscribe to socket | Chat render (draft="h") | Chat render (draft="hi")
2. Chat cleanup: unsubscribe | Chat render (draft="hi")
   DOM: <input aria-label="draft" value="hi" style="display: none !important;"><p>Profile page</p>
3. Chat render (draft="hi") | Chat effect: subscribe to socket
   draft kept: hi
```

Line by line:

1. Mount, effect, phir typing se do renders.
2. Hide pe effect ka **cleanup** chala (socket band). `Chat` ek baar phir render hua kyunki parent `App` re-render hua (Chat memo nahi hai); hidden subtree ka ye render low priority pe hota hai. DOM mein input wahi hai, `display: none !important` ke saath, value `hi` ke saath.
3. Wapas visible: effect phir se subscribe, aur draft `hi` bacha hua.

**Pre-rendering**: Activity shuru se `hidden` ho toh React children ko background mein render kar deta hai (DOM ban jaata hai, effects nahi chalte). User agla tab khole toh woh turant dikhta hai, data bhi pehle se load ho sakta hai:

```tsx run dom
import { Activity, useEffect } from 'react';
import { render } from '@testing-library/react';

const log: string[] = [];
function Settings() {
  log.push('Settings render');
  useEffect(() => { log.push('Settings effect'); }, []);
  return <p>settings</p>;
}

const { container } = render(<Activity mode="hidden"><Settings /></Activity>);
console.log(log.join(' | '), '|', container.innerHTML);
```

```output
Settings render | <p style="display: none !important;">settings</p>
```

Render hua, DOM bana, effect **nahi** chala. Gotchas: hidden mein bhi DOM rehta hai, toh `<video>` jaise elements ko effect cleanup mein pause karo (DOM side effect apne aap nahi rukta); aur bahut saare hidden tabs memory lete hain. Next.js 16 ke docs ke mutabik Cache Components enable ho toh Next navigation pe pichhle route ko isi tarah hidden rakh ke uski state bachata hai ([react-13](#/topic/react-13)).

| | `{cond && <X />}` | CSS `display: none` | `<Activity mode="hidden">` |
|---|---|---|---|
| State | Kho jaata hai | Rehta hai | Rehta hai |
| DOM | Hat jaata hai | Rehta hai | Rehta hai (hidden) |
| Effects | Cleanup | **Chalte rehte hain** | Cleanup, visible pe wapas |
| Hidden mein updates | n/a | Normal priority | Deferred (low priority) |

### `useEffectEvent`: effect ka non-reactive hissa

Detail [react-02](#/topic/react-02) mein; yahan short recap. Effect mein kuch values sirf **padhni** hoti hain (latest theme, latest analytics props) par unke badalne pe effect dobara nahi chalna chahiye. `useEffectEvent(fn)` ek function deta hai jo hamesha latest props/state dekhta hai, aur **dependency array mein nahi jaata**:

```tsx run dom
import { useEffect, useEffectEvent, useState } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const log: string[] = [];
function ChatRoom({ roomId, theme }: { roomId: string; theme: string }) {
  const onConnected = useEffectEvent(() => {
    log.push(`toast "connected to ${roomId}" in ${theme} theme`);   // always reads the latest theme
  });
  useEffect(() => {
    log.push(`connect ${roomId}`);
    onConnected();
    return () => { log.push(`disconnect ${roomId}`); };
  }, [roomId]);                                    // theme is NOT a dependency
  return <p>{roomId}</p>;
}

function App() {
  const [roomId, setRoomId] = useState('general');
  const [theme, setTheme] = useState('light');
  return (
    <>
      <button onClick={() => setTheme('dark')}>dark</button>
      <button onClick={() => setRoomId('random')}>random</button>
      <ChatRoom roomId={roomId} theme={theme} />
    </>
  );
}

const user = userEvent.setup();
render(<App />);
await user.click(screen.getByText('dark'));
console.log('after theme change:', log.splice(0).join(' | '));
await user.click(screen.getByText('random'));
console.log('after room change :', log.join(' | '));
```

```output
after theme change: connect general | toast "connected to general" in light theme
after room change : disconnect general | connect random | toast "connected to random" in dark theme
```

Theme badla toh reconnect nahi hua (pehli line mein sirf initial connect hai), aur room badla toh toast ne **latest** theme (`dark`) padha. Rules: Effect Event sirf effects (ya doosre Effect Events) se call karo, render ya event handlers se nahi; dependency array mein mat daalo (lint plugin v6 ise samajhta hai); aur ise "dependency chhupane" ke liye mat use karo, sirf us logic ke liye jo sach mein event jaisa hai.

### `cacheSignal` (sirf Server Components)

React Server Components mein `cache(fn)` ek request ke liye result memoize karta hai. `cacheSignal()` ek `AbortSignal` deta hai jo tab abort hota hai jab us `cache()` ki lifetime khatam ho: render poora ho gaya, abort hua, ya fail hua. Isse woh fetch cancel kar sakte ho jiska result ab kisi kaam ka nahi. Server Components ke bahar ye `null` deta hai.

```tsx
import { cache, cacheSignal } from 'react';

const getUser = cache(async (id: string) => {
  const res = await fetch(`https://api.example.com/users/${id}`, { signal: cacheSignal() });
  return res.json();
});
```

### Partial Pre-rendering: `prerender` aur `resume`

Idea: page ka **static shell** build time pe (ya pehli baar) render karke CDN pe rakho, aur request aane pe sirf **dynamic holes** bharo. React 19.2 ne iske low-level APIs `react-dom` mein diye: `prerender` (react-dom/static) abort hone pe `{ prelude, postponed }` deta hai; `prelude` static HTML hai, `postponed` woh state jisse baad mein `resume` (react-dom/server) baaki stream kar sake. Node ke liye `prerenderToNodeStream` / `resumeToPipeableStream` variants, aur `resumeAndPrerender` bhi hai. Next.js Cache Components isi pe bana hai ([react-11](#/topic/react-11), [react-13](#/topic/react-13)). Ek model jo installed React pe chalta hai:

```tsx run
import { Suspense, use } from 'react';
import { prerender } from 'react-dom/static';
import { resume } from 'react-dom/server';

// "Request data": unknown at build time, known only at request time
let requestUser: Promise<string> = new Promise(() => {});   // never settles during prerender

function Greeting() {
  const name = use(requestUser);
  return <p>Hi {name}</p>;
}
function Page() {
  return (
    <main>
      <h1>Store</h1>
      <Suspense fallback={<p>Loading greeting...</p>}>
        <Greeting />
      </Suspense>
      <footer>static footer</footer>
    </main>
  );
}

const noScripts = (html: string) => html.replace(/<script>[^]*?<\/script>/g, '');

// Build time: prerender, then abort whatever is still waiting
const controller = new AbortController();
setTimeout(() => controller.abort(), 10);
const { prelude, postponed } = await prerender(<Page />, { signal: controller.signal, onError() {} });
console.log('static shell :', noScripts(await new Response(prelude).text()));
const saved = JSON.stringify(postponed);            // store it next to the HTML (CDN / disk)
console.log('postponed state saved?', postponed !== null);

// Request time: fill only the holes
requestUser = Promise.resolve('Asha');
const stream = await resume(<Page />, JSON.parse(saved));
console.log('resume chunk :', noScripts(await new Response(stream).text()));
```

```output
static shell : <main><h1>Store</h1><!--$?--><template id="B:0"></template><p>Loading greeting...</p><!--/$--><footer>static footer</footer></main>
postponed state saved? true
resume chunk : <div hidden id="S:0"><p>Hi <!-- -->Asha</p></div>
```

Shell mein heading, footer aur Suspense fallback hai (`B:0` placeholder ke saath). Resume ne sirf hole ka content bheja (`S:0`), jise React ki inline script (yahan print se hata di) placeholder ki jagah laga deti hai. Header/footer dobara render nahi hue. Spring ki duniya mein socho: Thymeleaf page ka static part CDN se, aur sirf user-specific fragment origin se, par ek hi HTML stream mein.

### Baaki 19.2 ki cheezein

- **Performance Tracks**: Chrome DevTools ke Performance panel mein React ke apne tracks: **Scheduler** track (kaunsa kaam kis priority pe chala: blocking, transition, Suspense, idle) aur **Components** track (kaunsa component kab render hua, effects kab chale). "Ye click slow kyun hai?" ka jawab profiler se.
- **Batched Suspense reveals (SSR)**: streaming mein boundaries jo lagbhag saath-saath ready hoti hain, unhe React ab thoda rok ke ek saath reveal karta hai, client-side behaviour jaisa. Kam layout jumps, aur ViewTransition ke saath animations ke liye zameen taiyaar.
- **`useId` prefix**: generated ids ab `_r_...` format mein hain (pehle `:r0:` aur 19.1 mein `«r0»`), taaki woh valid CSS selectors aur `view-transition-name` ban sakein. Server rendering mein `_R_` (capital):

```tsx run dom
import { useId } from 'react';
import { createRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { act } from '@testing-library/react';

function Field({ label }: { label: string }) {
  const id = useId();
  return <label htmlFor={id}>{label}<input id={id} /></label>;
}

console.log('server:', renderToString(<><Field label="Email" /><Field label="Phone" /></>));
const el = document.createElement('div');
await act(async () => { createRoot(el).render(<Field label="Email" />); });
console.log('client:', el.innerHTML);
```

```output
server: <label for="_R_1_">Email<input id="_R_1_"/></label><label for="_R_2_">Phone<input id="_R_2_"/></label>
client: <label for="_r_0_">Email<input id="_r_0_"></label>
```

Lesson: `useId` ka exact format kabhi test snapshot ya CSS mein hardcode mat karo; ye minor versions mein badla hai. Ek page pe do React roots ho toh `createRoot(el, { identifierPrefix })` se clash roko.

- **`eslint-plugin-react-hooks` v6**: flat config default, aur compiler-powered rules `recommended` mein.

## React 19.3 (Sept 2026)

### `<ViewTransition>` aur `addTransitionType`

Browser ka **View Transition API** (`document.startViewTransition`) purani aur nayi screen ka snapshot lekar cross-fade/slide animate karta hai. Problem: React ko pata hona chahiye ki DOM update kab hoga, aur kaunsa element "wahi" element hai. `<ViewTransition>` (import `react` se) ye wiring karta hai: jo content iske andar hai, us pe `view-transition-name` lagta hai, aur React DOM mutation ko `startViewTransition` ke andar karta hai.

**Sabse important rule**: animation sirf **Transition-marked updates** pe hoti hai: `startTransition`, `useDeferredValue`, Actions, aur Suspense ka fallback → content reveal. Plain urgent `setState` (typing, click ka direct update) kabhi animate nahi hota, kyunki woh turant commit hona chahiye. Demo: jsdom mein View Transition API nahi hai, toh browser wala hissa fake kiya aur sirf ye record kiya ki React ne `startViewTransition` kab call kiya:

```tsx run dom
import { ViewTransition, addTransitionType, startTransition, useState } from 'react';
import { render, screen, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

// jsdom has no View Transition API: fake the browser part and record each call
const calls: string[] = [];
Object.assign(document, {
  fonts: { status: 'loaded', ready: Promise.resolve() },
  startViewTransition({ update, types }: { update: () => void; types?: string[] }) {
    calls.push(`startViewTransition(types=[${(types ?? []).join(',')}])`);
    const done = Promise.resolve().then(update);
    return { ready: done, finished: done, updateCallbackDone: done, skipTransition() {} };
  },
});
document.documentElement.getAnimations = () => [];
Object.assign(globalThis, { CSS: { escape: (s: string) => s } });
Object.assign(Element.prototype, { animate: () => ({}) });

function Gallery() {
  const [index, setIndex] = useState(0);
  return (
    <>
      <button onClick={() => setIndex((i) => i + 1)}>next (plain setState)</button>
      <button onClick={() => startTransition(() => setIndex((i) => i + 1))}>next (transition)</button>
      <button onClick={() => startTransition(() => { addTransitionType('nav-forward'); setIndex((i) => i + 1); })}>
        next (typed)
      </button>
      <ViewTransition>
        <p>photo #{index}</p>
      </ViewTransition>
    </>
  );
}

const user = userEvent.setup();
render(<Gallery />);
for (const label of ['next (plain setState)', 'next (transition)', 'next (typed)']) {
  calls.length = 0;
  await user.click(screen.getByText(label));
  await act(async () => {});
  console.log(`${label.padEnd(22)} -> ${screen.getByText(/photo/).textContent} | ${calls.join(', ') || 'no view transition'}`);
}
```

```output
next (plain setState)  -> photo #1 | no view transition
next (transition)      -> photo #2 | startViewTransition(types=[])
next (typed)           -> photo #3 | startViewTransition(types=[nav-forward])
```

Teeno ne DOM update kiya, par view transition sirf transition wale do updates pe shuru hua. `addTransitionType('nav-forward')` transition pe ek **type** lagata hai jo browser tak `types` mein jaata hai, taaki "aage jaane" aur "peeche aane" pe alag animation ho.

Animation khud CSS mein likhte ho. `<ViewTransition>` ke props (`default`, `enter`, `exit`, `update`, `share`) view-transition **class** ka naam lete hain, aur type ke hisaab se alag class bhi de sakte ho:

```tsx
import { ViewTransition, type ReactNode } from 'react';

export function Page({ children }: { children: ReactNode }) {
  return (
    <ViewTransition
      enter={{ 'nav-forward': 'slide-from-right', 'nav-back': 'slide-from-left', default: 'fade-in' }}
      exit={{ 'nav-forward': 'slide-to-left', 'nav-back': 'slide-to-right', default: 'fade-out' }}
      update="none"
    >
      {children}
    </ViewTransition>
  );
}
```

```css
/* The browser builds these pseudo-elements during a view transition */
::view-transition-old(.slide-to-left) { animation: 200ms ease-in both slide-out-left; }
::view-transition-new(.slide-from-right) { animation: 200ms ease-out both slide-in-right; }
@keyframes slide-out-left { to { transform: translateX(-100%); } }
@keyframes slide-in-right { from { transform: translateX(100%); } }
@media (prefers-reduced-motion: reduce) {
  ::view-transition-group(*), ::view-transition-old(*), ::view-transition-new(*) { animation: none; }
}
```

Chaar triggers:

| Prop | Kab |
|---|---|
| `enter` | Ye `<ViewTransition>` transition mein **mount** hua |
| `exit` | Ye transition mein **unmount** hua |
| `update` | Andar ka DOM badla, ya andar ka koi `<ViewTransition>` resize hua |
| `share` | Same `name` wala ek `<ViewTransition>` unmount hua aur doosra mount: "shared element" (list ka thumbnail → detail page ki badi image) |

`onEnter`/`onExit`/`onUpdate`/`onShare` callbacks se JavaScript animations bhi kar sakte ho (Web Animations API). Next.js 16.2+ mein `next/link` ka `transitionTypes` prop navigation transition pe types laga deta hai:

```tsx
// app/products/[id]/page.tsx
import Link from 'next/link';
import { ViewTransition } from 'react';

export default async function ProductPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <>
      <Link href="/products" transitionTypes={['nav-back']}>Back to list</Link>
      <ViewTransition name={`product-image-${id}`} share="morph">
        <img src={`/img/${id}.jpg`} alt="" />
      </ViewTransition>
    </>
  );
}
```

List page pe same `name` (`product-image-${id}`) wala `<ViewTransition>` ho toh navigation pe image ek jagah se doosri jagah "morph" karegi. Jis browser mein View Transition API nahi, wahan update bina animation ke ho jaata hai; kuch toot-ta nahi.

### Fragment refs

`<Fragment>` DOM mein koi node nahi banata, toh pehle us pe ref nahi laga sakte the. Wrapper `<div>` daalna padta tha (layout/CSS grid tootta tha) ya har child pe alag ref. React 19.3 mein `<Fragment ref={...}>` ek **`FragmentInstance`** deta hai jo uske saare **top-level DOM children** ko ek group ki tarah treat karta hai: `addEventListener`/`removeEventListener` (har child pe), `focus()` (pehla focusable child), `focusLast()`, `blur()`, `observeUsing(observer)` (IntersectionObserver/ResizeObserver har child pe), `getClientRects()`, `scrollIntoView()`, `getRootNode()`, `dispatchEvent()`.

```tsx run dom
import { Fragment, useEffect, useRef, type FragmentInstance } from 'react';
import type {} from 'react-dom';   // react-dom's types add the DOM methods to FragmentInstance
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const log: string[] = [];

function Toolbar() {
  const groupRef = useRef<FragmentInstance>(null);
  useEffect(() => {
    const group = groupRef.current;
    if (!group) return;
    const onClick = (e: Event) => log.push(`click on ${(e.target as HTMLElement).textContent}`);
    group.addEventListener('click', onClick);      // attached to every child element
    group.focus();                                 // focuses the first focusable child
    return () => group.removeEventListener('click', onClick);
  }, []);
  return (
    <div>
      <span>title</span>
      <Fragment ref={groupRef}>
        <button>Bold</button>
        <button>Italic</button>
      </Fragment>
    </div>
  );
}

const user = userEvent.setup();
render(<Toolbar />);
console.log('focused:', document.activeElement?.textContent);
await user.click(screen.getByText('Italic'));
await user.click(screen.getByText('title'));      // outside the fragment: no log
console.log(log.join(' | '));
```

```output
focused: Bold
click on Italic
```

Listener sirf fragment ke children pe laga, isliye `title` ka click log nahi hua. Use cases: ek component jo children ka visibility track kare (impression logging) bina wrapper div ke, focus management (modal ke andar pehla button), ya ek group ka scroll. Fragment mein baad mein naya child aaye toh React fragment pe lage event listeners us naye child pe bhi laga deta hai (humne jsdom mein check kiya).

### `browser()`: subtree ko sirf client pe render karo

Kuch UI server pe ban hi nahi sakta: user ka timezone, `localStorage` wali preference, `window.matchMedia`. Pehle iske liye "mounted" flag wala hack tha (`useEffect(() => setMounted(true))`), jo ek extra render aur layout shift laata tha. React 19.3 ne `react-dom` mein `browser()` diya: `use(browser())` subtree ko **server rendering se skip** karwa deta hai. Server pe nearest Suspense boundary ka fallback jaata hai, aur client pe woh subtree normally render hota hai. Optional argument `reason` sirf diagnostics ke liye hai. (Isko React ke release notes ke hisaab se padho: naya API hai, docs ke saath confirm karke use karo.)

```tsx run
import { Suspense, use } from 'react';
import { browser } from 'react-dom';
import { renderToString } from 'react-dom/server';

function LocalTime() {
  use(browser('reads the user timezone'));     // skip this subtree on the server
  return <span>{Intl.DateTimeFormat().resolvedOptions().timeZone}</span>;
}

const html = renderToString(
  <div><h1>Orders</h1><Suspense fallback={<span>clock loading</span>}><LocalTime /></Suspense></div>
);
console.log(html.replace(/<template[^]*?<\/template>/, '<template/>'));
```

```output
<div><h1>Orders</h1><!--$!--><template/><span>clock loading</span><!--/$--></div>
```

Server HTML mein fallback hai, aur `<!--$!-->` marker batata hai ki ye boundary client pe render hogi (`<template>` mein dev-only diagnostics the, yahan print se hataye). Hydration ke waqt client `LocalTime` ko seedha render karta hai. Trade-off: woh hissa server HTML mein nahi hai, toh SEO aur first paint pe nahi dikhega; sirf sach mein browser-only cheezon ke liye use karo.

### Trusted Types aur Strict Mode during hydration

- **Trusted Types**: jo apps CSP header `require-trusted-types-for 'script'` lagati hain, unme browser `innerHTML` jaise "sinks" mein raw strings reject karta hai aur sirf policy se bane `TrustedHTML` objects maanta hai. React 19.3 ne Trusted Types support add kiya: React DOM aise trusted values ko bina string mein badle DOM tak pahunchata hai, toh `dangerouslySetInnerHTML={{ __html: trustedHtml }}` strict CSP wale pages pe bhi chalta hai. XSS defence-in-depth; security-focused companies mein ye follow-up aata hai.
- **Strict Mode double-invokes effects during hydration**: dev mein `<StrictMode>` effects ko mount → cleanup → mount chalata hai taaki missing cleanups pakde jaayein. Ab ye `hydrateRoot` pe bhi hota hai, `createRoot` jaisa, toh SSR apps (Next.js) mein bhi woh bugs dikhenge:

```tsx run dom
import { StrictMode, useEffect } from 'react';
import { createRoot, hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { act } from '@testing-library/react';

const log: string[] = [];
function Header() {
  useEffect(() => {
    log.push('subscribe');
    return () => { log.push('unsubscribe'); };
  }, []);
  return <h1>Orders</h1>;
}

const ssr = document.createElement('div');
ssr.innerHTML = renderToString(<Header />);
await act(async () => { hydrateRoot(ssr, <StrictMode><Header /></StrictMode>); });
console.log('hydrateRoot + StrictMode:', log.splice(0).join(' -> '));

const csr = document.createElement('div');
await act(async () => { createRoot(csr).render(<StrictMode><Header /></StrictMode>); });
console.log('createRoot  + StrictMode:', log.splice(0).join(' -> '));
```

```output
hydrateRoot + StrictMode: subscribe -> unsubscribe -> subscribe
createRoot  + StrictMode: subscribe -> unsubscribe -> subscribe
```

Production build mein double invocation nahi hota; har jagah ek hi `subscribe`. Agar upgrade ke baad Next.js dev mein "do baar fetch/subscribe" dikhe, toh ye feature hai: cleanup sahi likho.

## Migration: React 18 → 19 checklist

1. **Pehle React 18.3 pe jao**: ye 18.2 jaisa hi hai par React 19 mein hatne wali har cheez pe warning deta hai. Saari warnings theek karo.
2. **Codemods chalao**:
   - `npx codemod@latest react/19/migration-recipe` (ek saath: `replace-reactdom-render`, `replace-string-ref`, `replace-act-import`, `replace-use-form-state`, `prop-types-typescript`)
   - TypeScript: `npx types-react-codemod@latest preset-19 ./src` (scoped JSX namespace, `useRef` argument, implicit ref-callback returns, `ReactElement` props `unknown`)
3. **Roots**: `ReactDOM.render`/`hydrate` → `createRoot`/`hydrateRoot`; `unmountComponentAtNode` → `root.unmount()`.
4. **Function components**: `defaultProps` → ES default params; `propTypes` → TypeScript.
5. **Tests**: `act` ko `react` se import karo; `react-dom/test-utils` aur `react-test-renderer` → React Testing Library.
6. **Libraries**: UI kit, form library, state manager ke React 19 compatible versions; `forwardRef` wale components chalte rahenge.
7. **Error handling**: render errors ab do baar log nahi hote; `onCaughtError`/`onUncaughtError` se reporting wire karo.
8. **Phir naye features dheere-dheere**: forms → Actions, `react-helmet` → built-in `<title>`, tab state → `<Activity>`, aur compiler ek directory se shuru karke (`compilationMode: 'annotation'`), lint rules pehle.

::: tip
Next.js app mein React ka version Next khud tay karta hai (App Router React ke canary/latest features use karta hai), toh Next upgrade karo, React alag se pin mat karo. Next 16 ke breaking changes (async `params`, `proxy.ts`) [react-13](#/topic/react-13) mein.
:::

## Summary table

| Feature | Version | Ek line mein use | Interview one-liner |
|---|---|---|---|
| Async transitions (Actions) | 19.0 | `startTransition(async () => ...)` | "Pending, errors, ordering React sambhaalta hai; await ke baad ka setState dobara wrap karo" |
| `useActionState` | 19.0 | `[state, action, isPending]`, reducer jaisa | "Action ko previous state milta hai; calls queue mein serial chalte hain" |
| `<form action>` | 19.0 | Submit pe function action, FormData ke saath | "No preventDefault; success pe uncontrolled fields reset; Server Function ke saath JS ke bina bhi" |
| `useFormStatus` | 19.0 (react-dom) | Parent form ka `pending` | "Sirf form ke andar wale child mein kaam karta hai" |
| `useOptimistic` | 19.0 | Temporary overlay value | "Action khatam → asli state; failure pe rollback free" |
| `use()` | 19.0 | Promise/context padho, conditionally bhi | "Promise stable chahiye; render mein bana promise = infinite suspend" |
| `ref` as prop, ref cleanup | 19.0 | `forwardRef` nahi; ref callback cleanup return kare | "forwardRef aage deprecate hoga" |
| `<Context value>` | 19.0 | `.Provider` ki jagah | "Same semantics, kam boilerplate" |
| Metadata, stylesheets, preloading | 19.0 | `<title>` kahin bhi; `precedence`; `preload`/`preinit` | "React resource loading component ke paas laaya" |
| Removed legacy APIs | 19.0 | `ReactDOM.render`, string refs, function `defaultProps`... | "18.3 pe warnings, phir codemods" |
| React Compiler 1.0 | Oct 2025 | Build-time auto-memoization | "Pure code pe granular memo; rule tode toh skip" |
| `<Activity>` | 19.2 | Hide with state, effects off | "Unmount aur display:none ke beech ka raasta, pre-render bhi" |
| `useEffectEvent` | 19.2 | Effect ka non-reactive part | "Latest value padho bina effect re-run ke; deps mein nahi" |
| `cacheSignal` | 19.2 | RSC `cache()` lifetime ka AbortSignal | "Bekaar fetches cancel" |
| `prerender` / `resume` | 19.2 | Static shell + dynamic holes | "Partial Pre-rendering ka React-level primitive" |
| `<ViewTransition>`, `addTransitionType` | 19.3 | Browser view transitions, typed | "Sirf Transition updates animate hote hain" |
| Fragment refs | 19.3 | `FragmentInstance` group API | "Wrapper div ke bina children pe listeners/focus/observers" |
| `browser()` | 19.3 | `use(browser())` = client-only subtree | "Mounted-flag hack ka replacement; server pe fallback" |

## Interview traps: "kya hoga?"

Pehle khud socho, phir answer padho.

### Trap 1: `useFormStatus` usi component mein jisne form banaya

```tsx run dom
import { useActionState } from 'react';
import { useFormStatus } from 'react-dom';
import { render, screen, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const seen: string[] = [];

function BrokenForm() {
  const { pending } = useFormStatus();
  seen.push(String(pending));
  const [, action] = useActionState(async () => { await sleep(10); return 1; }, 0);
  return <form action={action}><button>Send</button></form>;
}

const user = userEvent.setup();
render(<BrokenForm />);
await user.click(screen.getByText('Send'));
await act(() => sleep(30));
console.log('renders:', seen.length > 1 ? 'several' : 'one', '| distinct pending values:', [...new Set(seen)].join(', '));
```

```output
renders: several | distinct pending values: false
```

**Answer: component kai baar render hua (action chala, state badli), par `pending` kabhi `true` nahi hua.** `useFormStatus` apne **parent** `<form>` ka status padhta hai, context ki tarah. `BrokenForm` khud form render karta hai, form uske upar nahi, toh use hamesha "no form" status milta hai. Fix: button ko alag `<SubmitButton>` component banao jo form ke andar render ho, ya isi component mein `useActionState` ka `isPending` use karo.

### Trap 2: render ke andar promise banaya

```tsx run dom
import { Suspense, use } from 'react';
import { createRoot } from 'react-dom/client';
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = false; // browser-like scheduling

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let fetches = 0;
function fetchUser() {
  fetches++;
  return sleep(10).then(() => ({ name: 'user-7' }));
}

function Profile() {
  const user = use(fetchUser());       // BUG: a new promise on every render
  return <h2>{user.name}</h2>;
}

const el = document.createElement('div');
const root = createRoot(el);
root.render(<Suspense fallback={<p>Loading...</p>}><Profile /></Suspense>);
for (let waited = 0; fetches < 5 && waited < 3000; waited += 10) await sleep(10);
console.log(el.innerHTML, '| fetched 5+ times and still loading?', fetches >= 5);
root.unmount();                        // stop the loop so the demo can exit
```

```output
<p>Loading...</p> | fetched 5+ times and still loading? true
```

**Answer: page hamesha "Loading..." pe atka, aur fetch baar-baar chala.** Har render naya promise banata hai → suspend → resolve pe retry → phir naya promise → phir suspend. Ye Suspense ka infinite loop hai jo network ko hammer karta hai. Fix: promise ko render ke **bahar** banao (Server Component, route loader, event handler), ya cache karo (`cache()` RSC mein, TanStack Query/SWR ka Suspense mode client pe), taaki retry pe **wahi** promise mile.

### Trap 3: `useOptimistic` bina transition ke

```tsx run dom
import { useOptimistic, useState } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const seen: number[] = [];
function LikeButton() {
  const [likes] = useState(10);
  const [optimisticLikes, addLike] = useOptimistic(likes, (n: number) => n + 1);
  seen.push(optimisticLikes);
  return <button onClick={() => addLike(undefined)}>likes {optimisticLikes}</button>;
}

const warnings: string[] = [];
console.error = (m: unknown) => { warnings.push(String(m).split('\n')[0]); };
const user = userEvent.setup();
render(<LikeButton />);
await user.click(screen.getByRole('button'));
console.log('values rendered:', seen.join(', '), '| button now:', screen.getByRole('button').textContent);
console.log('dev warning:', warnings[0]);
```

```output
values rendered: 10, 11, 10 | button now: likes 10
dev warning: An optimistic state update occurred outside a transition or action. To fix, move the update to an action, or wrap with startTransition.
```

**Answer: 11 ek render ke liye aaya aur turant 10 pe wapas.** Optimistic value sirf tab tak zinda hai jab tak koi Action pending hai. Yahan koi Action tha hi nahi, toh React ne use agle hi render mein phenk diya (aur dev warning di). Fix: `startTransition(async () => { addLike(); await saveLike(); ... })`, ya form action ke andar call karo.

### Trap 4: inline ref callback with cleanup

```tsx run dom
import { useCallback, useState } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const log: string[] = [];
function Search() {
  const [q, setQ] = useState('');
  return (
    <input
      aria-label="q"
      value={q}
      onChange={(e) => setQ(e.target.value)}
      ref={(node) => {
        log.push('observe');
        return () => { log.push('unobserve'); };
      }}
    />
  );
}
function SearchStable() {
  const [q, setQ] = useState('');
  const measure = useCallback((node: HTMLInputElement) => {
    log.push('observe');
    return () => { log.push('unobserve'); };
  }, []);
  return <input aria-label="q2" value={q} onChange={(e) => setQ(e.target.value)} ref={measure} />;
}

const user = userEvent.setup();
render(<><Search /><SearchStable /></>);
log.length = 0;
await user.type(screen.getByLabelText('q'), 'ab');
console.log('inline ref :', log.splice(0).join(', '));
await user.type(screen.getByLabelText('q2'), 'ab');
console.log('stable ref :', log.splice(0).join(', ') || '(nothing)');
```

```output
inline ref : unobserve, observe, unobserve, observe
stable ref : (nothing)
```

**Answer: har keystroke pe observer hata aur dobara laga.** Inline arrow har render pe **naya function** hai; React purane ref ka cleanup chalata hai aur naye ko attach karta hai. Sasta kaam ho toh chalta hai, par `ResizeObserver`/subscriptions ke saath bekaar churn. Fix: `useCallback` (ya React Compiler, jo ye khud stable kar deta hai) ya function component ke bahar define karo.

### Trap 5: validation error aur form reset

```tsx run dom
import { useActionState } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

type State = { error: string; email: string };
async function signup(_prev: State, form: FormData): Promise<State> {
  const email = String(form.get('email'));
  return email.includes('@') ? { error: '', email: '' } : { error: 'Invalid email', email };
}

function Signup({ keepValue }: { keepValue: boolean }) {
  const [state, action] = useActionState(signup, { error: '', email: '' });
  return (
    <form action={action}>
      <input name="email" aria-label="email" defaultValue={keepValue ? state.email : undefined} />
      <button>Sign up</button>
      <p>{state.error}</p>
    </form>
  );
}

const user = userEvent.setup();
for (const keepValue of [false, true]) {
  const { unmount } = render(<Signup keepValue={keepValue} />);
  await user.type(screen.getByLabelText('email'), 'dev.example.com');
  await user.click(screen.getByText('Sign up'));
  await screen.findByText('Invalid email');
  const value = (screen.getByLabelText('email') as HTMLInputElement).value;
  console.log(`keepValue=${keepValue}: error shown, input now "${value}"`);
  unmount();
}
```

```output
keepValue=false: error shown, input now ""
keepValue=true: error shown, input now "dev.example.com"
```

**Answer: error dikha, par user ka typed text gayab.** Action ne error **return** kiya (throw nahi), toh React ke liye action successful tha, aur form reset ho gaya. User ko poora email dobara type karna padega: bura UX. Fix: submitted values state mein wapas bhejo aur `defaultValue={state.email}` lagao (reset default value pe jaata hai), ya controlled inputs use karo.

### Trap 6: plain `setState` aur `<ViewTransition>`

```tsx
import { ViewTransition, useState } from 'react';

export function Tabs() {
  const [tab, setTab] = useState('a');
  return (
    <>
      <button onClick={() => setTab('b')}>Show B</button>
      <ViewTransition>{tab === 'a' ? <p>Tab A</p> : <p>Tab B</p>}</ViewTransition>
    </>
  );
}
```

**Answer: tab badal jaata hai par koi animation nahi hoti.** `<ViewTransition>` sirf Transition updates pe animate karta hai; `setTab` urgent update hai. Fix: `onClick={() => startTransition(() => setTab('b'))}`. Upar wale Gallery demo mein yahi dikha: plain setState pe `startViewTransition` call hi nahi hua.

### Trap 7: `useActionState` dispatch seedha `onClick` se

```tsx run dom
import { useActionState, startTransition } from 'react';
import { render, act } from '@testing-library/react';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const seen: string[] = [];
let save: (n: number) => void = () => {};

function Counter() {
  const [count, dispatch, isPending] = useActionState(async (prev: number, n: number) => {
    await sleep(20);
    return prev + n;
  }, 0);
  save = dispatch;
  seen.push(`${count}/${isPending}`);
  return <p>{count}</p>;
}

render(<Counter />);
await act(async () => { save(5); await sleep(40); });
console.log('direct call     :', seen.splice(0).join(', '));
await act(async () => { startTransition(() => save(5)); await sleep(40); });
console.log('in a transition :', seen.join(', '));
```

```output
direct call     : 0/false, 5/false
in a transition : 5/true, 10/false
```

**Answer: direct call mein `isPending` kabhi `true` nahi hua** (renders: initial `0/false`, phir `5/false`), aur dev mein warning aayi. State update hui, par spinner kabhi nahi dikhega. Transition ke andar dispatch karne pe `5/true` (pending) aur phir `10/false`. Rule: form ke bahar dispatch → `startTransition`.

### Trap 8: `use()` ko `try/catch` mein lapetna

```tsx run dom
import { Suspense, use } from 'react';
import { render, act } from '@testing-library/react';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const namePromise = sleep(20).then(() => 'Asha');

function Profile({ promise }: { promise: Promise<string> }) {
  let name = 'unknown';
  try {
    name = use(promise);        // looks harmless...
  } catch {
    name = 'error';
  }
  return <p>{name}</p>;
}

const { container } = await act(async () => render(
  <Suspense fallback={<i>loading</i>}><Profile promise={namePromise} /></Suspense>
));
console.log('first :', container.innerHTML);
await act(() => sleep(40));
console.log('later :', container.innerHTML);
```

```output
first : <p>error</p>
later : <p>error</p>
```

**Answer: "error" dikha, aur data aane ke baad bhi "error" hi raha.** Suspend karne ke liye `use()` andar ek special exception throw karke render rokta hai. Tumhara `catch` us signal ko nigal gaya, toh component ne kabhi suspend nahi kiya, Suspense fallback nahi dikha, aur React ko retry ka mauka nahi mila. Dev mein React error log karta hai: "`use` was called from inside a try/catch block. This is not allowed..." (stderr pe, isliye output mein nahi). Fix: errors ke liye `<ErrorBoundary>` lagao, ya promise ko pehle hi `promise.catch(() => fallbackValue)` se value mein badlo.

::: card
@q React 19 mein "Action" kya hai?
@a Ek function jo transition ke andar chalta hai, aur React 19 mein woh async bhi ho sakta hai (`startTransition(async () => ...)`). React pending state (`isPending` jab tak async function settle na ho), errors (throw → error boundary), optimistic updates (`useOptimistic`) aur forms (`<form action>`, success pe reset) sambhaalta hai. Gotcha: `await` ke baad wale state updates ko dobara `startTransition` mein wrap karo.
:::

::: card
@q `useActionState` ka signature aur behaviour?
@a `const [state, formAction, isPending] = useActionState(action, initialState, permalink?)`. Action ko `(previousState, payload)` milta hai (form se aaye toh `FormData`), aur woh naya state return karta hai, async bhi. Reducer jaisa. Multiple dispatches queue mein serial chalte hain, har ek ko pichhle ka result milta hai. Form ke bahar dispatch kiya toh `startTransition` mein wrap karo.
:::

::: card
@q `useFormStatus` kahan se import hota hai aur kahan kaam karta hai?
@a `react-dom` se. Ye parent `<form>` ka `{ pending, data, method, action }` deta hai, context ki tarah. Isliye sirf us component mein kaam karta hai jo form ke andar render ho; jo component khud `<form>` render karta hai usme `pending` hamesha false. Use case: reusable `<SubmitButton>` jo bina props ke disable ho jaaye.
:::

::: card
@q `<form action={fn}>` React 19 mein kya karta hai?
@a Submit intercept karta hai (preventDefault nahi likhna), `FormData` banata hai aur `fn(formData)` ko transition mein chalata hai. Action successful hone pe uncontrolled fields reset hote hain (`requestFormReset` se manual bhi). `<button formAction={fn}>` se ek form mein alag actions. Server Function ke saath JS load hone se pehle bhi normal POST se kaam karta hai (progressive enhancement).
:::

::: card
@q `useOptimistic` kaise kaam karta hai aur rollback kaise hota hai?
@a `const [optimistic, addOptimistic] = useOptimistic(actualState, reducer)`. Action ke andar `addOptimistic(x)` call karo; jab tak Action pending hai, UI reducer ka result dikhata hai. Action khatam hote hi React optimistic overlay phenk deta hai aur `actualState` dikhata hai. Success pe tumne asli state update kar di thi, failure pe nahi, toh rollback apne aap. Transition ke bahar call kiya toh value turant gayab + warning.
:::

::: card
@q `use()` hooks se kaise alag hai?
@a `use(promise)` aur `use(context)` `if`/loop ke andar call ho sakte hain (hooks nahi), bas component/hook ke andar aur `try/catch` ke bahar. Promise pending → suspend (Suspense fallback), rejected → error boundary, fulfilled → value. Context ke liye ye `useContext` ka flexible version hai, early return ke baad bhi.
:::

::: card
@q `use(promise)` ke saath sabse common galti kya hai?
@a Render ke andar promise banana (`use(fetch(...))`). Suspend ke baad React component ko upar se dobara chalata hai, toh naya promise banta hai, phir suspend: infinite loop aur baar-baar network calls. Promise render ke bahar banao (Server Component jo promise prop mein de, loader, event handler) ya cache karo (RSC `cache()`, TanStack Query/SWR).
:::

::: card
@q React 19 mein refs ke kya badlaav hain?
@a (1) `ref` function components ke liye normal prop hai, `forwardRef` ki zaroorat nahi (abhi chalta hai, future mein deprecate hoga). (2) Ref callback cleanup function return kar sakta hai; tab React unmount pe cleanup chalata hai, `null` ke saath call nahi karta. TS mein implicit return ab error hai. (3) `element.ref` deprecated, `element.props.ref` use karo.
:::

::: card
@q React 19 document metadata aur resources kaise handle karta hai?
@a `<title>`, `<meta>`, `<link>` component mein kahin bhi likho, React DOM unhe `<head>` mein hoist karta hai (client aur SSR dono). `<link rel="stylesheet" precedence>` wali stylesheets dedupe aur order hoti hain, aur client pe load hone tak dependent content commit nahi hota (no FOUC). `<script async>` dedupe hota hai. `preload`, `preinit`, `prefetchDNS`, `preconnect` (react-dom) se resource hints. Next.js mein metadata ke liye uska Metadata API prefer karo.
:::

::: card
@q React 19 ne kaunse legacy APIs hataye?
@a Function components ke `propTypes` checks aur `defaultProps` (class mein defaultProps chalta hai), legacy context (`contextTypes`/`getChildContext`), string refs, module pattern factories, `createFactory`, `ReactDOM.render`/`hydrate`, `unmountComponentAtNode`, `findDOMNode`, `react-dom/test-utils` (`act` ab `react` se), `react-test-renderer/shallow`. Deprecated: `react-test-renderer`, `element.ref`. Pehle 18.3 pe warnings theek karo, phir codemods.
:::

::: card
@q React Compiler kya karta hai aur kis cheez pe depend karta hai?
@a Build-time Babel plugin (1.0 stable Oct 2025) jo components/hooks ko auto-memoize karta hai: values aur JSX elements ko dependencies ke saath cache, conditionals ke andar bhi. Same element object milne pe React child skip karta hai. Depend karta hai Rules of React pe: pure render, props/state immutable, render mein refs nahi, hooks rules. Rule todne wale component ko skip karta hai. Next.js mein `reactCompiler: true`; opt-out `'use no memo'`.
:::

::: card
@q Compiler aane ke baad `useMemo`/`useCallback` ka kya karein?
@a Naye code mein default mein mat lagao, compiler better granularity se karta hai. Purane hatane ki jaldi mat karo, output badal sakta hai. Escape hatch ki tarah rakho jab effect dependency ki identity control karni ho ya compiler nahi chal raha. Compiler dobara kaam rokta hai, slow algorithm fast nahi karta.
:::

::: card
@q `<Activity>` kya hai aur conditional rendering se kaise alag?
@a React 19.2: `<Activity mode="visible" | "hidden">`. Hidden pe children `display: none` se chhupte hain, state aur DOM rehte hain, effects unmount (cleanup) hote hain, updates low priority pe. Visible pe effects wapas. `{cond && <X/>}` state kho deta hai; CSS hide effects chalne deta hai. Shuru se hidden ho toh content background mein pre-render hota hai (effects nahi).
:::

::: card
@q `useEffectEvent` kab use karte ho?
@a React 19.2. Jab effect ke andar koi value sirf padhni ho (latest theme, analytics props) par uske badalne pe effect dobara nahi chalna chahiye. `useEffectEvent(fn)` hamesha latest props/state dekhta hai aur dependency array mein nahi jaata. Sirf effects se call karo, render/handlers se nahi; dependencies chhupane ke liye mat use karo.
:::

::: card
@q Partial Pre-rendering ke React APIs kya hain?
@a React 19.2 `react-dom`: `prerender` (react-dom/static) render karta hai aur abort hone pe `{ prelude, postponed }` deta hai: prelude static shell HTML, postponed baaki kaam ki serializable state. Request pe `resume(element, postponed)` (react-dom/server) sirf dynamic holes stream karta hai. Node variants: `prerenderToNodeStream`, `resumeToPipeableStream`; aur `resumeAndPrerender`. Next.js Cache Components isi pe bana hai.
:::

::: card
@q `<ViewTransition>` kab animate karta hai?
@a Sirf Transition-marked updates pe: `startTransition`, `useDeferredValue`, Actions, aur Suspense fallback → content reveal. Plain urgent setState animate nahi hota. Triggers: enter (mount), exit (unmount), update (DOM change), share (same name ek jagah unmount, doosri jagah mount). Animation CSS `::view-transition-old/new/group` pseudo-elements se. `addTransitionType('nav-back')` se type-specific animation; Next.js `<Link transitionTypes>`.
:::

::: card
@q Fragment refs kya dete hain?
@a React 19.3: `<Fragment ref={ref}>` ek `FragmentInstance` deta hai jo fragment ke top-level DOM children ko group ki tarah treat karta hai: `addEventListener`/`removeEventListener`, `focus`/`focusLast`/`blur`, `observeUsing` (Intersection/ResizeObserver), `getClientRects`, `scrollIntoView`, `dispatchEvent`, `getRootNode`. Wrapper div ke bina children pe listeners, focus aur observers; baad mein aaye naye children pe listeners React khud laga deta hai.
:::

::: card
@q `use(browser())` kya karta hai?
@a React 19.3 `react-dom` ka `browser()`: `use(browser())` us subtree ko server rendering se skip karwata hai. Server HTML mein nearest Suspense ka fallback jaata hai, client pe subtree normally render hota hai. Timezone, localStorage, matchMedia jaisi browser-only cheezon ke liye, "mounted flag" hack ki jagah. Trade-off: woh content server HTML mein nahi (SEO, first paint).
:::

::: card
@q React 18 se 19 upgrade kaise karoge?
@a Pehle 18.3 (same as 18.2 + deprecation warnings), warnings fix. Codemods: `npx codemod@latest react/19/migration-recipe` aur TS ke liye `npx types-react-codemod@latest preset-19`. Roots → createRoot/hydrateRoot, function defaultProps → default params, `act` react se, test-utils/test-renderer → RTL, libraries upgrade. Phir naye features dheere-dheere: Actions, built-in metadata, Activity, compiler pehle annotation mode/lint se.
:::

::: quiz
@q `useActionState(action, initial)` ka action kis signature se call hota hai jab woh `<form action>` se chale?
@options
- `action(formData)`
- `action(previousState, formData)`
- `action(event)`
- `action(formData, previousState)`
@answer 2
@explain Reducer jaisa: pehla argument previous state, doosra payload. Form submit pe payload `FormData` hota hai. Return value naya state banta hai.
:::

::: quiz
@q Ek component `<form action={fn}>` render karta hai aur usi component mein `useFormStatus()` call karta hai. Submit ke dauran `pending` kya hoga?
@options
- `true` jab tak action chal raha hai
- Pehle `true`, phir error
- Hamesha `false`
- `undefined`
@answer 3
@explain `useFormStatus` parent form ka status padhta hai. Jo component khud form render karta hai, uske upar koi form nahi, toh pending hamesha false. Button ko alag child component banao.
:::

::: quiz
@q `useOptimistic` ki value kab apne aap asli state pe wapas aati hai?
@options
- Jab component unmount ho
- Jab user dobara click kare
- Kabhi nahi, manually reset karna padta hai
- Jab woh Action/transition khatam ho jisme optimistic update kiya gaya tha
@answer 4
@explain Optimistic state sirf pending Action ke dauran ka overlay hai. Action settle hote hi React actual state dikhata hai; failure pe actual state badli nahi thi, isliye rollback free hai.
:::

::: quiz
@q `function P() { const data = use(fetch('/api').then(r => r.json())); ... }` client component mein kya hoga?
@options
- Data ek baar fetch hoga aur dikhega
- Har render naya promise: component baar-baar suspend hoga aur fetch repeat hoga
- TypeScript compile error
- `use` promise ko ignore karke `undefined` dega
@answer 2
@explain Suspend ke baad React component dobara chalata hai, naya promise banta hai, phir suspend. Promise render ke bahar banao ya cache karo.
:::

::: quiz
@q React 19 mein inme se kaun sa API **hata diya gaya** hai (sirf deprecated nahi)?
@options
- `ReactDOM.render`
- `forwardRef`
- `<Context.Provider>`
- `react-test-renderer`
@answer 1
@explain `ReactDOM.render`, `hydrate`, `findDOMNode`, `unmountComponentAtNode` hata diye gaye; `createRoot`/`hydrateRoot` use karo. `forwardRef` aur `.Provider` abhi chalte hain (aage deprecate honge), `react-test-renderer` deprecated hai par hai.
:::

::: quiz
@q `<Activity mode="hidden">` ke andar ek component ka kya hota hai?
@options
- Unmount ho jaata hai, state kho jaati hai
- State aur DOM rehte hain, effects cleanup hote hain, updates deferred hote hain
- Sirf CSS se chhupta hai, effects chalte rehte hain
- Render hi nahi hota jab tak visible na ho
@answer 2
@explain Activity unmount aur `display: none` ke beech hai: state/DOM preserved, effects unmounted (visible pe wapas mount), hidden updates low priority. Shuru se hidden ho toh background mein pre-render bhi hota hai.
:::

::: quiz
@q `<ViewTransition>` ke andar content ek update se badla, par animation nahi hui. Sabse likely wajah?
@options
- `<ViewTransition>` ko `name` prop chahiye
- CSS mein `transition` property nahi thi
- Update plain `setState` se hua, `startTransition` se nahi
- React 19.3 sirf Next.js mein view transitions support karta hai
@answer 3
@explain View transitions sirf Transition-marked updates (startTransition, useDeferredValue, Actions, Suspense reveals) pe chalte hain. Urgent updates turant commit hone chahiye, isliye unpe animation nahi.
:::

::: quiz
@q React Compiler ek component ko compile nahi kar pata kyunki woh render mein `props.items.push(x)` karta hai. Kya hota hai?
@options
- Build fail ho jaata hai
- Compiler us component ko skip karta hai; woh bina auto-memoization ke normal chalta hai
- Compiler mutation ko apne aap theek kar deta hai
- App runtime pe crash karta hai
@answer 2
@explain Compiler Rules of React maan ke chalta hai; rule todne wala code dikhe toh us component ko chhod deta hai (default `panicThreshold: 'none'`). Lint rules ye pehle hi bata dete hain.
:::

::: quiz
@q `useEffectEvent` se bane function ke baare mein kya sahi hai?
@options
- Use effect ki dependency array mein daalna zaroori hai
- Ise render ke dauran call karke value nikal sakte ho
- Ye har render pe effect ko dobara chalata hai
- Ye hamesha latest props/state padhta hai aur dependency array mein nahi jaata
@answer 4
@explain Effect Event effect ka non-reactive hissa hai: latest values dekhta hai, par uske badalne se effect re-run nahi hota. Sirf effects se call karo.
:::

::: quiz
@q React 19 upgrade ka recommended pehla step kya hai?
@options
- React 18.3 pe jao aur uski deprecation warnings theek karo
- Seedha React 19.3 install karke dekho kya tootta hai
- Saare `forwardRef` hatao
- React Compiler enable karo
@answer 1
@explain 18.3 bilkul 18.2 jaisa hai par React 19 mein hatne/badalne wali cheezon pe warnings deta hai. Phir codemods (`react/19/migration-recipe`, `types-react-codemod preset-19`) aur upgrade.
:::
