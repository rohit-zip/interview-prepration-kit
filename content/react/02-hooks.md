# Hooks deep dive

[Fundamentals chapter](#/topic/react-01) mein dekha ki state component ke andar nahi, React ke fiber mein rehta hai, aur render ek pure function call hai. Hooks wahi pul hain jinse ek function component fiber pe state rakhta hai, effects register karta hai aur bahar ki duniya se judta hai. Interview mein hooks pe sawal "use kaise karte ho" se aage jaate hain: "hooks loop ya `if` mein kyun nahi likh sakte?", "effect kab chalta hai aur cleanup kis order mein?", "StrictMode mein effect do baar kyun chala?", "fetch karte waqt race condition kaise rokoge?", "`useLayoutEffect` kab?", "`useSyncExternalStore` kya solve karta hai?", "`useEffectEvent` kyun aaya?". Is chapter mein: rules of hooks aur unki wajah (ek toy `useState` likh ke), `useState` aur `useReducer` ki details, `useEffect` poori depth mein (deps, cleanup order, StrictMode, infinite loops, race conditions), `useLayoutEffect`, `useInsertionEffect`, `useRef` aur React 19 ref cleanup, `useMemo`/`useCallback` short mein, `useContext`, `useId`, `useSyncExternalStore`, `useTransition`/`useDeferredValue`, React 19.2 ka `useEffectEvent`, `useImperativeHandle`, "You might not need an effect", har hook ki ek table, aur traps. Apne hooks banana [react-03](#/topic/react-03) mein, memoization ki depth [react-04](#/topic/react-04) mein, aur React 19 ke `use()`, `useActionState`, `useOptimistic` [react-08](#/topic/react-08) mein.

Saare `tsx run dom` examples React 19.3 ke **development build** pe jsdom mein chalaye gaye hain (React Testing Library ke saath). Jahan `<StrictMode>` use kiya hai, wahan bataya hai; production mein StrictMode ka double-invoke nahi hota.

## Rules of hooks, aur unki wajah

Do rules:

1. Hooks sirf **top level** pe call karo: `if`, loop, nested function, early `return` ke baad nahi.
2. Hooks sirf **React function components ya custom hooks** se call karo, normal JS functions ya class components se nahi.

`eslint-plugin-react-hooks` ye rules check karta hai (v6 mein flat config default hai, aur `recommended` preset mein React Compiler wale extra lint rules bhi aa gaye). Par interview mein "lint bolta hai" jawab nahi hai. Asli wajah:

**React hooks ko naam se nahi, call order se pehchanta hai.** Har fiber pe hooks ki ek linked list hoti hai (`memoizedState`). Pehle render mein har hook call ek naya node jodta hai; agle render mein React list ko shuru se chalata hai: pehla `useState` call = pehla node, doosra = doosra node. `useState('Asha')` mein `'Asha'` sirf pehli baar use hota hai; baad mein React position se hi purani value deta hai.

Ise samajhne ka best tareeka ek toy implementation hai. Ye React ka code nahi, ek **model** hai: hooks ek array mein, ek cursor ke saath.

```js run
// A MODEL of how hooks are stored: one list per component, read by call order.
let hooks = [];
let cursor = 0;

function useState(initial) {
  const i = cursor++;
  if (i >= hooks.length) hooks[i] = typeof initial === 'function' ? initial() : initial;   // first render only
  const setState = next => { hooks[i] = typeof next === 'function' ? next(hooks[i]) : next; };
  return [hooks[i], setState];
}

function renderComponent(Component, props) {
  cursor = 0;                       // every render walks the list from the start
  return Component(props);
}

function SignupForm({ askAge }) {
  const [name, setName] = useState('Asha');
  let age = '(not asked)';
  if (askAge) {                     // BREAKS THE RULE: a hook inside a condition
    [age] = useState(30);
  }
  const [city, setCity] = useState('Pune');
  return { name, age, city, setCity };
}

let out = renderComponent(SignupForm, { askAge: true });
console.log('render 1:', out.name, out.age, out.city, '| hooks:', JSON.stringify(hooks));
out.setCity('Delhi');
out = renderComponent(SignupForm, { askAge: true });
console.log('render 2:', out.name, out.age, out.city, '| hooks:', JSON.stringify(hooks));
out = renderComponent(SignupForm, { askAge: false });
console.log('render 3:', out.name, out.age, out.city, '  <- city read slot 1, which belongs to age');
```

```output
render 1: Asha 30 Pune | hooks: ["Asha",30,"Pune"]
render 2: Asha 30 Delhi | hooks: ["Asha",30,"Delhi"]
render 3: Asha (not asked) 30   <- city read slot 1, which belongs to age
```

Render 3 mein `askAge` false hua, toh `city` wala `useState` doosra call ban gaya aur usne slot 1 padha, jo `age` ka tha. Real React yahan dev mein "change in the order of Hooks" warning deta hai, aur jab hooks ki ginti hi kam-zyada ho jaaye toh "Rendered fewer/more hooks than expected" error ([react-01 Trap 6](#/topic/react-01)). Isiliye:

- Condition hook ke **andar** rakho, hook ko condition ke andar nahi: `useEffect(() => { if (!enabled) return; ... }, [enabled])`.
- Early return hamesha saare hooks ke **baad**.
- List ke har item ke liye hook chahiye toh item ko alag component banao (har component ka apna fiber, apni list).

::: note
React 19 ka `use()` exception hai: woh `if` aur loop ke andar call ho sakta hai, kyunki woh hook list mein slot pe depend nahi karta (promise ya context padhta hai). Details [react-08](#/topic/react-08) mein. Baaki saare `use...` hooks pe rules lagte hain.
:::

## `useState`

### Lazy initializer

`useState(initial)` ka initial value sirf pehle render mein use hota hai, par expression **har render pe evaluate** hota hai. Mehnga calculation hai (bada `localStorage` parse, heavy computation) toh function pass karo:

```tsx run dom
import { useState } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';

let parses = 0;
function loadDraft(): string {
  parses++;                                    // imagine JSON.parse(localStorage.getItem(...))
  return 'saved draft';
}

function EagerEditor() {
  const [text, setText] = useState(loadDraft());     // called on EVERY render
  return <input aria-label="eager" value={text} onChange={e => setText(e.target.value)} />;
}

function LazyEditor() {
  const [text, setText] = useState(loadDraft);       // called once, on mount
  return <input aria-label="lazy" value={text} onChange={e => setText(e.target.value)} />;
}

for (const [label, Editor] of [['eager', EagerEditor], ['lazy', LazyEditor]] as const) {
  parses = 0;
  const { unmount } = render(<Editor />);
  for (const word of ['a', 'ab', 'abc']) fireEvent.change(screen.getByLabelText(label), { target: { value: word } });
  console.log(`${label}: 4 renders, loadDraft called ${parses} time(s)`);
  unmount();
}
```

```output
eager: 4 renders, loadDraft called 4 time(s)
lazy: 4 renders, loadDraft called 1 time(s)
```

`useState(loadDraft)` (bina `()`) mein React function khud ek baar call karta hai. Dhyan do: state mein function hi store karna ho toh `useState(() => myFn)` likhna padega, warna React use initializer samajh ke call kar dega. Same baat setter pe: `setHandler(fn)` ko React updater samjhega, isliye `setHandler(() => fn)`.

### Updater function

[React-01](#/topic/react-01) mein dekha: `setCount(count + 1)` snapshot se kaam karta hai, `setCount(c => c + 1)` queue ke latest value se. Updater pure hona chahiye (dev StrictMode use bhi do baar chala sakta hai). Naming convention: argument ka naam state ke first letter ya `prev` rakho (`setCount(c => c + 1)`, `setTodos(prev => [...prev, t])`).

### `Object.is` bailout

Setter ko wahi value di jo pehle thi (`Object.is(old, new)` true), toh React re-render skip karta hai. Ek subtlety: React kabhi-kabhi **ek baar component ko render kar leta hai** compare karne ke liye, aur phir children aur commit skip karta hai. Isliye "same value set karo toh zero renders" guarantee nahi hai, par children kabhi re-render nahi hote:

```tsx run dom
import { useState } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';

const log: string[] = [];
function Child() { log.push('Child'); return <span>child</span>; }

function Toggle() {
  const [mode, setMode] = useState('off');
  log.push(`Toggle(${mode})`);
  return (
    <div>
      <button onClick={() => setMode('on')}>on</button>
      <Child />
    </div>
  );
}

render(<Toggle />);
for (let i = 1; i <= 3; i++) {
  log.length = 0;
  fireEvent.click(screen.getByRole('button'));
  console.log(`click ${i}:`, log.join(', ') || '(nothing rendered)');
}
```

```output
click 1: Toggle(on), Child
click 2: Toggle(on)
click 3: (nothing rendered)
```

Click 1 pe value badli, normal render. Click 2 pe value same thi, phir bhi `Toggle` ek baar chala (React ne render karke dekha ki state same hai) par `Child` render nahi hua aur kuch commit nahi hua. Click 3 pe React ne render se pehle hi bail out kar diya. Lesson: render ko hamesha pure aur sasta rakho; "same value pe render hi nahi hoga" pe logic mat banao.

### Objects aur arrays: hamesha naya banao

`Object.is` reference compare karta hai, toh object ya array ko mutate karke set karna React ko dikhta hi nahi ([react-01 Trap 4](#/topic/react-01)). Immutable updates ki cheat sheet:

| Kaam | Mutate (galat) | Naya banao (sahi) |
|---|---|---|
| Add | `arr.push(x)` | `[...arr, x]` |
| Remove | `arr.splice(i, 1)` | `arr.filter(x => x.id !== id)` |
| Replace one | `arr[i] = x` | `arr.map(x => x.id === id ? { ...x, done: true } : x)` |
| Sort / reverse | `arr.sort()`, `arr.reverse()` | `arr.toSorted()`, `arr.toReversed()` (ES2023) ya `[...arr].sort()` |
| Object field | `obj.name = 'x'` | `{ ...obj, name: 'x' }` |
| Nested field | `user.address.city = 'x'` | `{ ...user, address: { ...user.address, city: 'x' } }` |

Spread **shallow** copy hai: nested object badalna ho toh har level copy karna padta hai. Deep nesting bahut ho toh state ko flat (normalised) rakho, ya Immer jaisi library use karo (Redux Toolkit andar Immer use karta hai, [react-06](#/topic/react-06)).

## `useReducer`

`useReducer(reducer, initialState)` wahi kaam karta hai jo `useState`, par update logic ek **pure function** `(state, action) => newState` mein jaata hai. Component sirf batata hai "kya hua" (`dispatch({ type: 'added', item })`), "kaise state badle" reducer decide karta hai. Java side se socho toh ye ek chhoti state machine hai: events aate hain, ek jagah transitions likhe hain, aur reducer ko bina React ke unit test kar sakte ho.

```tsx run dom
import { useReducer, useRef } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';

type Item = { sku: string; qty: number };
type Action =
  | { type: 'added'; sku: string }
  | { type: 'removed'; sku: string }
  | { type: 'cleared' };

function cartReducer(state: Item[], action: Action): Item[] {
  switch (action.type) {
    case 'added': {
      const found = state.find(i => i.sku === action.sku);
      return found
        ? state.map(i => (i.sku === action.sku ? { ...i, qty: i.qty + 1 } : i))
        : [...state, { sku: action.sku, qty: 1 }];
    }
    case 'removed':
      return state.filter(i => i.sku !== action.sku);
    case 'cleared':
      return [];
  }
}

const dispatchSeen = new Set<unknown>();

function Cart() {
  const [items, dispatch] = useReducer(cartReducer, []);
  dispatchSeen.add(dispatch);
  const renders = useRef(0);
  renders.current++;
  return (
    <div>
      <button onClick={() => dispatch({ type: 'added', sku: 'pen' })}>add pen</button>
      <button onClick={() => dispatch({ type: 'added', sku: 'book' })}>add book</button>
      <button onClick={() => dispatch({ type: 'removed', sku: 'pen' })}>remove pen</button>
      <p>{items.map(i => `${i.sku} x${i.qty}`).join(', ') || 'empty'}</p>
    </div>
  );
}

render(<Cart />);
for (const label of ['add pen', 'add pen', 'add book', 'remove pen']) {
  fireEvent.click(screen.getByText(label));
  console.log(`${label.padEnd(10)} -> ${screen.getByRole('paragraph').textContent}`);
}
console.log('distinct dispatch functions across all renders:', dispatchSeen.size);

// The reducer is a plain function: test it without React
console.log('unit test:', JSON.stringify(cartReducer([{ sku: 'pen', qty: 2 }], { type: 'added', sku: 'pen' })));
```

```output
add pen    -> pen x1
add pen    -> pen x2
add book   -> pen x2, book x1
remove pen -> book x1
distinct dispatch functions across all renders: 1
unit test: [{"sku":"pen","qty":3}]
```

`dispatch` ki identity har render pe same rehti hai (5 renders, ek hi function). Isliye use effects ki deps mein ya `memo` children ko pass karna safe hai. `useState` ka setter bhi stable hai, same guarantee.

| `useState` prefer karo jab | `useReducer` prefer karo jab |
|---|---|
| Ek-do independent values (toggle, input text) | Kai fields jo saath badalte hain (form, cart, wizard) |
| Update logic ek line ka hai | Agla state kai cheezon pe depend karta hai, ya ek event kai fields badalta hai |
| | Logic ko component se bahar nikaal ke test karna hai |
| | Bahut saare event handlers same state ko alag tareeke se badalte hain |

Reducer ke rules: pure (no API calls, no `Date.now()`, no mutation), har action ke liye naya state return karo, unknown action pe throw ya same state. StrictMode dev mein reducer ko do baar call karta hai taaki impurity pakdi jaaye. `useReducer` + context ka combo chhote apps ke liye "mini Redux" hai ([react-06](#/topic/react-06)).

## `useEffect`

Effect ka kaam: component ko **React ke bahar** ki kisi cheez se sync karna: network, browser API (`document.title`, event listeners, `IntersectionObserver`), timers, third-party widgets, WebSocket. Render pure hai, toh ye kaam render ke baad, commit ke baad hota hai.

### Kab chalta hai

```text
render (pure)  ->  commit (DOM updated)  ->  browser paints  ->  useEffect runs
                                       \->  useLayoutEffect runs here, before paint
```

Aam taur pe `useEffect` paint ke **baad** chalta hai taaki screen jaldi dikhe. (Ek exception: agar update kisi discrete user event jaise click se aaya, React effects ko paint se pehle bhi flush kar sakta hai. Logic ke liye bas itna maano: commit ke baad, asynchronously.)

### Dependency array

| Likha | Kab chalega |
|---|---|
| `useEffect(fn)` | Har commit ke baad |
| `useEffect(fn, [])` | Sirf mount pe (aur cleanup unmount pe) |
| `useEffect(fn, [a, b])` | Mount pe, aur jab bhi `a` ya `b` pichhle render se alag ho (`Object.is` se, har dep alag compare) |

Har re-run se **pehle** pichhle run ka cleanup chalta hai (purani values ke saath), aur unmount pe aakhri cleanup. Logs se dekho:

```tsx run dom
import { useEffect } from 'react';
import { render } from '@testing-library/react';

const log: string[] = [];

function ChatRoom({ roomId, theme }: { roomId: string; theme: string }) {
  log.push(`render ${roomId}/${theme}`);
  useEffect(() => {
    log.push(`  connect ${roomId}`);
    return () => { log.push(`  disconnect ${roomId}`); };   // closes over the OLD roomId
  }, [roomId]);
  return null;
}

const step = (title: string, fn: () => void) => { log.length = 0; fn(); console.log(`${title}\n${log.join('\n')}`); };
let ui!: ReturnType<typeof render>;
step('1. mount general', () => { ui = render(<ChatRoom roomId="general" theme="light" />); });
step('2. theme changes', () => ui.rerender(<ChatRoom roomId="general" theme="dark" />));
step('3. room changes', () => ui.rerender(<ChatRoom roomId="travel" theme="dark" />));
step('4. unmount', () => ui.unmount());
```

```output
1. mount general
render general/light
  connect general
2. theme changes
render general/dark
3. room changes
render travel/dark
  disconnect general
  connect travel
4. unmount
  disconnect travel
```

Step 2 mein render hua par effect nahi chala (`roomId` same). Step 3 mein pehle **purane** room ka disconnect, phir naye ka connect. Cleanup ko us render ki values milti hain jisme effect bana tha (closure, [js-02](#/topic/js-02)), isliye `disconnect general` sahi room band karta hai.

### Parent aur child effects ka order

```tsx run dom
import { useEffect, useLayoutEffect } from 'react';
import { render } from '@testing-library/react';

const log: string[] = [];

function Child({ v }: { v: number }) {
  log.push(`render Child ${v}`);
  useLayoutEffect(() => {
    log.push(`  layout Child ${v}`);
    return () => { log.push(`  layout cleanup Child ${v}`); };
  }, [v]);
  useEffect(() => {
    log.push(`  effect Child ${v}`);
    return () => { log.push(`  cleanup Child ${v}`); };
  }, [v]);
  return null;
}

function Parent({ v }: { v: number }) {
  log.push(`render Parent ${v}`);
  useEffect(() => {
    log.push(`  effect Parent ${v}`);
    return () => { log.push(`  cleanup Parent ${v}`); };
  }, [v]);
  return <Child v={v} />;
}

const step = (title: string, fn: () => void) => { log.length = 0; fn(); console.log(`${title}\n${log.join('\n')}`); };
let ui!: ReturnType<typeof render>;
step('MOUNT', () => { ui = render(<Parent v={1} />); });
step('UPDATE', () => ui.rerender(<Parent v={2} />));
step('UNMOUNT', () => ui.unmount());
```

```output
MOUNT
render Parent 1
render Child 1
  layout Child 1
  effect Child 1
  effect Parent 1
UPDATE
render Parent 2
render Child 2
  layout cleanup Child 1
  layout Child 2
  cleanup Child 1
  cleanup Parent 1
  effect Child 2
  effect Parent 2
UNMOUNT
  layout cleanup Child 2
  cleanup Parent 2
  cleanup Child 2
```

Pattern yaad rakho:

- **Render** upar se neeche (parent pehle), kyunki parent ka output hi batata hai child kaun hai.
- **Effects** neeche se upar (child pehle): parent ka effect jab chale tab tak poora subtree ready ho. Isiliye parent ke effect mein child ka DOM ref available hota hai.
- **Layout effects** saare passive effects se pehle.
- **Update** pe: pehle saare purane cleanups (child, phir parent), phir saare naye effects (child, phir parent). Ek component ka cleanup aur effect interleave nahi hote; saare cleanups pehle.
- **Unmount** pe React passive cleanups ko tree mein upar se neeche chalata hai (yahan parent ka cleanup child se pehle aaya). Ye detail interviews mein kam poochi jaati hai; cleanups ko ek-doosre ke order pe depend mat karao.

### StrictMode: dev mein mount, unmount, mount

Dev mein `<StrictMode>` har component ko mount karne ke turant baad ek baar **fake unmount aur remount** karta hai: effects chalte hain, cleanups chalte hain, effects phir chalte hain. Wajah: production mein React components ko unmount kiye bina hata ke wapas la sakta hai (jaise `<Activity>` hidden/visible, fast refresh, future features), toh har effect ko "connect → disconnect → connect" jhelna aana chahiye. Jis effect ka cleanup missing ya adhura hai, woh yahin pakda jaata hai.

```tsx run dom
import { StrictMode, useEffect } from 'react';
import { render } from '@testing-library/react';

const log: string[] = [];
let openSockets = 0;

function LiveScore({ withCleanup }: { withCleanup: boolean }) {
  useEffect(() => {
    openSockets++;
    log.push(`open socket (open now: ${openSockets})`);
    if (!withCleanup) return;
    return () => {
      openSockets--;
      log.push(`close socket (open now: ${openSockets})`);
    };
  }, [withCleanup]);
  return null;
}

for (const withCleanup of [false, true]) {
  log.length = 0;
  openSockets = 0;
  const { unmount } = render(<StrictMode><LiveScore withCleanup={withCleanup} /></StrictMode>);
  console.log(withCleanup ? 'WITH cleanup:' : 'NO cleanup:', log.join(' -> '), `| sockets left open after mount: ${openSockets}`);
  unmount();
}
```

```output
NO cleanup: open socket (open now: 1) -> open socket (open now: 2) | sockets left open after mount: 2
WITH cleanup: open socket (open now: 1) -> close socket (open now: 0) -> open socket (open now: 1) | sockets left open after mount: 1
```

Bina cleanup ke dev mein do sockets khul gaye: yahi bug production mein room switch pe leak banta. Fix effect ka cleanup hai, StrictMode band karna nahi. React 19.3 se StrictMode hydration ke time bhi effects double-invoke karta hai. Production build mein ye extra cycle nahi hota.

::: interview
"Mera effect dev mein do baar chal raha hai, kaise rokun?" Sahi jawab: rokna nahi, cleanup likho jo setup ko undo kare (unsubscribe, abort, clearTimeout, disconnect). Agar sach mein "app start pe sirf ek baar" kaam hai (jaise analytics init), use component ke bahar module level pe karo ya ek module-level flag lagao, effect mein ref-hack mat karo.
:::

### Missing dependency: stale value

Effect jo bhi prop/state padhta hai, woh deps mein hona chahiye. Bhool gaye toh effect purani value pe atka rehta hai:

```tsx run dom
import { useEffect } from 'react';
import { render } from '@testing-library/react';

const log: string[] = [];

function Room({ roomId, fixed }: { roomId: string; fixed: boolean }) {
  useEffect(() => {
    log.push(`connect ${roomId}`);
    return () => { log.push(`disconnect ${roomId}`); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, fixed ? [roomId] : []);
  return <p>showing {roomId}</p>;
}

for (const fixed of [false, true]) {
  log.length = 0;
  const { rerender, container, unmount } = render(<Room roomId="general" fixed={fixed} />);
  rerender(<Room roomId="travel" fixed={fixed} />);
  console.log(fixed ? 'deps [roomId]:' : 'deps []      :', container.textContent, '| socket log:', log.join(', '));
  unmount();
}
```

```output
deps []      : showing travel | socket log: connect general
deps [roomId]: showing travel | socket log: connect general, disconnect general, connect travel
```

`[]` ke saath UI "travel" dikha raha hai par socket abhi bhi "general" se juda hai. Lint rule `react-hooks/exhaustive-deps` yahi pakadta hai. Deps ko jhooth mat bolo: agar koi value effect ko re-run nahi karwani chahiye, toh code badlo (value effect ke andar le jao, updater function use karo, ya `useEffectEvent`, neeche).

### Object/function deps: har render naya, effect har baar

Deps `Object.is` se compare hote hain. Render ke andar bana object ya function **har render naya** hota hai, toh effect har render chalega, chahe andar ki values same hon. Agar effect state set kare toh infinite loop:

```tsx run dom
import { useEffect, useState } from 'react';
import { render } from '@testing-library/react';

let effectRuns = 0;

function SearchResults({ query, stable }: { query: string; stable: boolean }) {
  const [results, setResults] = useState<string[]>([]);
  const options = { query, limit: 10 };                    // a new object on every render

  useEffect(() => {
    effectRuns++;
    if (effectRuns > 5) return;                            // guard so this demo stops
    setResults([`result for ${options.query}`]);           // new array -> re-render -> new options -> ...
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, stable ? [query] : [options]);

  return <p>{results.join()}</p>;
}

for (const stable of [false, true]) {
  effectRuns = 0;
  const { unmount } = render(<SearchResults query="react" stable={stable} />);
  console.log(stable ? 'deps [query]  :' : 'deps [options]:', `effect ran ${effectRuns} time(s)`, stable ? '' : '(stopped only by the guard)');
  unmount();
}
```

```output
deps [options]: effect ran 6 time(s) (stopped only by the guard)
deps [query]  : effect ran 1 time(s)
```

Bina guard ke pehla version hamesha chalta rehta (React dev mein "Maximum update depth exceeded" warning deta hai). Fixes, preference order mein:

1. Primitive deps use karo (`[query]`, `[options.query]`), object nahi.
2. Object/function ko **effect ke andar** banao, toh woh dep hi nahi rahega.
3. Component ke bahar le jao agar woh props/state pe depend nahi karta.
4. Last resort: `useMemo` / `useCallback` se identity stable karo ([react-04](#/topic/react-04)). React Compiler ye automatic kar deta hai.

### Fetching in effects aur race conditions

Effect mein fetch karte waqt classic bug: user ne profile 1 khola, phir jaldi se profile 2. Profile 1 ka response **baad mein** aaya aur usne profile 2 ka data overwrite kar diya. Network response order ki koi guarantee nahi.

```tsx run dom
import { useEffect, useState } from 'react';
import { render, act } from '@testing-library/react';

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
const delays: Record<string, number> = { u1: 60, u2: 10 };     // u1's response is slow

async function fetchUser(id: string, signal?: AbortSignal): Promise<string> {
  await sleep(delays[id]);
  if (signal?.aborted) throw new DOMException('aborted', 'AbortError');
  return `profile of ${id}`;
}

function NaiveProfile({ userId }: { userId: string }) {
  const [data, setData] = useState('loading');
  useEffect(() => {
    fetchUser(userId).then(setData);                       // whoever answers last wins
  }, [userId]);
  return <p>{userId}: {data}</p>;
}

function IgnoreFlagProfile({ userId }: { userId: string }) {
  const [data, setData] = useState('loading');
  useEffect(() => {
    let ignore = false;
    fetchUser(userId).then(d => { if (!ignore) setData(d); });
    return () => { ignore = true; };                       // this render's request is now stale
  }, [userId]);
  return <p>{userId}: {data}</p>;
}

function AbortProfile({ userId }: { userId: string }) {
  const [data, setData] = useState('loading');
  useEffect(() => {
    const controller = new AbortController();
    fetchUser(userId, controller.signal)                   // real code: fetch(url, { signal })
      .then(setData)
      .catch(e => { if (e.name !== 'AbortError') setData('error'); });
    return () => controller.abort();
  }, [userId]);
  return <p>{userId}: {data}</p>;
}

for (const [name, Profile] of [['naive  ', NaiveProfile], ['ignore ', IgnoreFlagProfile], ['abort  ', AbortProfile]] as const) {
  const { rerender, container, unmount } = render(<Profile userId="u1" />);
  rerender(<Profile userId="u2" />);                       // switch before u1 answers
  await act(() => sleep(100));                             // let both responses arrive
  console.log(name, '->', container.textContent);
  unmount();
}
```

```output
naive   -> u2: profile of u1
ignore  -> u2: profile of u2
abort   -> u2: profile of u2
```

Naive version `u2` ke page pe `u1` ka data dikha raha hai. `ignore` flag har effect run ka apna boolean hai: cleanup chalte hi purana run "stale" mark ho jaata hai aur uska response phenk diya jaata hai. `AbortController` ek kadam aage: request network level pe cancel hoti hai (bandwidth bachti hai), aur `AbortError` ko ignore karna hota hai. Ye wahi idea hai jo [js-07](#/topic/js-07) mein promises ke cancel na hone pe dekha tha.

::: tip
Production apps mein effect mein haath se fetch karna kam karo: caching, dedupe, retries, race conditions sab khud sambhalna padta hai. Client pe TanStack Query / SWR ([react-06](#/topic/react-06)), aur Next.js mein Server Components ya framework data fetching ([react-12](#/topic/react-12)) better default hain. Interview mein haath wala version (ignore flag / AbortController) zaroor aana chahiye.
:::

## `useLayoutEffect`

Same API as `useEffect`, par commit ke baad **paint se pehle, synchronously** chalta hai. Iske andar kiya `setState` bhi paint se pehle sync re-render karta hai, toh user ko beech ki galat frame kabhi nahi dikhti. Use case: DOM **measure** karke kuch position karna (tooltip, popover, auto-resize textarea, scroll position restore).

```tsx
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';

export function Tooltip({ anchor, children }: { anchor: DOMRect; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [top, setTop] = useState(anchor.top - 40);      // first guess: above the anchor

  useLayoutEffect(() => {
    const height = ref.current!.getBoundingClientRect().height;   // measure the real size
    if (anchor.top - height < 0) setTop(anchor.bottom);            // no room above: flip below
    else setTop(anchor.top - height);
  }, [anchor]);

  return <div ref={ref} style={{ position: 'fixed', top, left: anchor.left }}>{children}</div>;
}
```

`useEffect` se ye karte toh pehle tooltip galat jagah paint hota, phir jump karta (flicker). Par `useLayoutEffect` paint ko **block** karta hai, toh heavy kaam isme mat daalo; default `useEffect` hi rakho.

Server rendering pe layout effects (aur effects) chalte hi nahi, kyunki server pe na DOM hai na paint. React 18 tak server pe `useLayoutEffect` ek warning deta tha; React 19 ne woh warning hata di, par behaviour same hai: pehla HTML bina measurement ke aata hai aur measurement hydration ke baad hota hai. Jo UI measurement ke bina galat dikhe, use client-only render karo ya initial state aisa rakho jo server pe theek dikhe.

## `useInsertionEffect`

Sirf CSS-in-JS library authors ke liye: DOM mutations se pehle `<style>` tags inject karne ke liye, taaki layout effects ko styles ready milein. App code mein iski zaroorat nahi.

## `useRef`

`useRef(initial)` ek mutable box `{ current }` deta hai jo har render pe **wahi object** rehta hai. `ref.current` badalne se re-render nahi hota. Teen use:

1. DOM node ka handle (`ref={inputRef}` → focus, scroll, measure).
2. Render se independent values: timer id, `AbortController`, pichhli value, "kya mounted hai".
3. Instance-variable jaisa kuch (Java class field jaisa), jo screen pe nahi dikhta.

```tsx run dom
import { useRef, useState } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';

let renders = 0;

function ClickStats() {
  renders++;
  const refClicks = useRef(0);
  const [stateClicks, setStateClicks] = useState(0);
  return (
    <div>
      <button onClick={() => { refClicks.current++; }}>ref +1</button>
      <button onClick={() => setStateClicks(s => s + 1)}>state +1</button>
      <p>ref {refClicks.current} | state {stateClicks}</p>
    </div>
  );
}

render(<ClickStats />);
const text = () => screen.getByRole('paragraph').textContent;
fireEvent.click(screen.getByText('ref +1'));
fireEvent.click(screen.getByText('ref +1'));
console.log('after 2 ref clicks  :', text(), '| renders', renders);
fireEvent.click(screen.getByText('state +1'));
console.log('after 1 state click :', text(), '| renders', renders);
```

```output
after 2 ref clicks  : ref 0 | state 0 | renders 1
after 1 state click : ref 2 | state 1 | renders 2
```

Ref badalta raha par screen tab tak purani rahi jab tak kisi state ne render nahi karaya. Rule: jo **screen pe dikhta hai** woh state; jo sirf logic ke liye yaad rakhna hai woh ref. Aur `ref.current` ko render ke dauraan padhna/likhna avoid karo (sirf event handlers aur effects mein): render pure hona chahiye, aur React Compiler ke lint rules render-time ref access ko flag karte hain. Upar ka demo yahi galti jaan-boojh ke dikhata hai.

### DOM refs aur ref callbacks (React 19 cleanup)

`ref` prop ko object ki jagah **function** bhi de sakte ho (ref callback). React use DOM node ke saath call karta hai jab node attach hota hai. React 19 se callback ek **cleanup function** return kar sakta hai jo detach pe chalta hai (pehle React detach pe callback ko `null` ke saath call karta tha):

```tsx run dom
import { useCallback, useState } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';

const log: string[] = [];

function Gallery({ stableRef }: { stableRef: boolean }) {
  const [count, setCount] = useState(0);
  const [show, setShow] = useState(true);

  const inline = (node: HTMLDivElement) => {
    log.push(`attach ${node.className}`);
    return () => { log.push('cleanup'); };
  };
  const stable = useCallback((node: HTMLDivElement) => {
    log.push(`attach ${node.className}`);
    return () => { log.push('cleanup'); };
  }, []);

  return (
    <div>
      <button onClick={() => setCount(count + 1)}>re-render ({count})</button>
      <button onClick={() => setShow(false)}>hide</button>
      {show && <div className="slide" ref={stableRef ? stable : inline} />}
    </div>
  );
}

for (const stableRef of [false, true]) {
  log.length = 0;
  const { unmount } = render(<Gallery stableRef={stableRef} />);
  fireEvent.click(screen.getByText(/re-render/));
  fireEvent.click(screen.getByText('hide'));
  console.log(stableRef ? 'useCallback ref:' : 'inline ref     :', log.join(' -> '));
  unmount();
}
```

```output
inline ref     : attach slide -> cleanup -> attach slide -> cleanup
useCallback ref: attach slide -> cleanup
```

Inline ref callback har render pe naya function hai, toh React har re-render pe purane ka cleanup aur naye ka attach chalata hai. `useCallback` wala stable hai: sirf mount pe attach aur hide pe cleanup. Ref callback ke andar `IntersectionObserver` ya `ResizeObserver` lagana ab aasaan hai: observe karo, cleanup mein disconnect.

### Pichhli value yaad rakhna

```tsx run dom
import { useState } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';

function PriceTag({ price }: { price: number }) {
  // Store the previous prop in state and adjust during render (no effect, no ref read in render)
  const [prev, setPrev] = useState(price);
  const [trend, setTrend] = useState('-');
  if (price !== prev) {
    setPrev(price);
    setTrend(price > prev ? 'up' : 'down');
  }
  return <p>{price} ({trend})</p>;
}

const { rerender } = render(<PriceTag price={100} />);
const seen = [screen.getByRole('paragraph').textContent];
for (const p of [120, 90, 90]) {
  rerender(<PriceTag price={p} />);
  seen.push(screen.getByRole('paragraph').textContent);
}
console.log(seen.join(' -> '));
```

```output
100 (-) -> 120 (up) -> 90 (down) -> 90 (down)
```

Render ke dauraan `setState` sirf isi component ka aur sirf condition ke andar (warna infinite loop): React current render ka output phenk ke turant naye state ke saath dobara render karta hai, children tak purani value pahunchti hi nahi. Purane codebases mein `usePrevious` hook milta hai jo effect mein `ref.current = value` karta hai aur render mein `ref.current` padhta hai; chalta hai, par render mein ref padhna wahi impurity hai jo upar bataayi. Behtar ye hai ki derived cheez seedha calculate karo, aur zaroori ho toh upar wala state pattern.

## `useMemo` aur `useCallback`, short mein

- `useMemo(() => compute(a, b), [a, b])`: calculation ka **result** cache karta hai jab tak deps same hain.
- `useCallback(fn, [deps])`: **function ki identity** cache karta hai. `useCallback(fn, deps)` = `useMemo(() => fn, deps)`.

Dono ke do kaam hain: mehnga calculation har render pe na ho, aur `memo` child / effect deps ko stable reference mile. Har jagah lagana fayda nahi deta (deps compare ka bhi kharcha hai, aur code ulajhta hai). Ye cache semantic guarantee nahi, performance hint hai: React ise kabhi bhi phenk sakta hai. **React Compiler** (1.0, Oct 2025; Next.js 16 mein `reactCompiler: true` se on) build time pe ye memoization khud daal deta hai, toh naye code mein haath se `useMemo`/`useCallback` ki zaroorat kam ho rahi hai. Kab aur kaise, poori depth [react-04](#/topic/react-04) mein.

## `useContext`, short mein

`useContext(SomeContext)` sabse paas wale provider ki value deta hai (koi provider nahi toh `createContext(default)` wala default). Value badalne pe har consumer re-render hota hai, `memo` ke bawajood ([react-01](#/topic/react-01) demo). React 19 mein `use(SomeContext)` bhi context padhta hai aur condition ke andar call ho sakta hai. Context "dependency injection" ke liye badhiya hai (theme, current user, locale), par tez badalti values ke liye har consumer ka re-render mehnga pad sakta hai. Split contexts, selectors aur stores [react-06](#/topic/react-06) mein.

## `useId`

Accessibility ke liye unique ids (`htmlFor` + `id`, `aria-describedby`) jo **server aur client pe same** banein, taaki hydration mismatch na ho. Counter (`let id = 0; id++`) ya `Math.random()` server aur client pe alag values denge.

```tsx run dom
import { useId } from 'react';
import { renderToString } from 'react-dom/server';
import { render } from '@testing-library/react';

function EmailField() {
  const id = useId();
  return (
    <div>
      <label htmlFor={id}>Email</label>
      <input id={id} aria-describedby={`${id}-hint`} />
      <small id={`${id}-hint`}>We never share it</small>
    </div>
  );
}

const html = renderToString(<><EmailField /><EmailField /></>);
console.log('server ids:', [...html.matchAll(/ id="([^"]+)"/g)].map(m => m[1]).join(', '));

const { container } = render(<><EmailField /><EmailField /></>);
console.log('client-only render ids:', [...container.querySelectorAll('input')].map(i => i.id).join(', '));
```

```output
server ids: _R_1_, _R_1_-hint, _R_2_, _R_2_-hint
client-only render ids: _r_0_, _r_1_
```

Har component instance ki alag id, aur ek id se `-hint` jaise suffix bana ke related ids. Exact format React ka internal detail hai (React 19.2 se ye `_r_`/`_R_` jaise prefix use karta hai, jo CSS selectors aur `querySelector` mein valid hai); isse parse mat karo. `useId` list keys ke liye **nahi** hai: keys data se aani chahiye ([react-01](#/topic/react-01)).

## `useSyncExternalStore`

React ke bahar ka koi store (Redux, Zustand, browser APIs jaise `navigator.onLine`, `matchMedia`, ya tumhara khud ka singleton) React components ko kaise padhaaye? Purana tareeka: `useEffect` mein subscribe + `useState` mein copy. Concurrent rendering mein isme **tearing** ka risk hai: ek hi render ke dauraan store badal gaya toh kuch components purani value aur kuch nayi dikha sakte hain. `useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot?)` ye guarantee deta hai ki ek render mein sab ek hi snapshot dekhein. Zustand, Redux (`react-redux`) andar yahi use karte hain.

```tsx run dom
import { useSyncExternalStore } from 'react';
import { render, screen, act } from '@testing-library/react';

// A tiny external store: plain JS, knows nothing about React
function createStore<T>(initial: T) {
  let state = initial;
  const listeners = new Set<() => void>();
  return {
    getSnapshot: () => state,
    setState(update: (prev: T) => T) {
      state = update(state);                 // must produce a NEW object when something changes
      listeners.forEach(l => l());
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    listenerCount: () => listeners.size,
  };
}

const cartStore = createStore({ items: 0, coupon: '' });

function useCart() {
  return useSyncExternalStore(cartStore.subscribe, cartStore.getSnapshot);
}

function Badge() {
  const { items } = useCart();
  return <span>badge: {items}</span>;
}
function Summary() {
  const { items, coupon } = useCart();
  return <p>summary: {items} items {coupon && `(coupon ${coupon})`}</p>;
}

const { unmount } = render(<><Badge /><Summary /></>);
console.log('subscribers:', cartStore.listenerCount());
act(() => cartStore.setState(s => ({ ...s, items: s.items + 2 })));          // e.g. from a WebSocket
act(() => cartStore.setState(s => ({ ...s, coupon: 'SAVE10' })));
console.log(screen.getByText(/badge/).textContent, '|', screen.getByText(/summary/).textContent);
unmount();
console.log('subscribers after unmount:', cartStore.listenerCount());
```

```output
subscribers: 2
badge: 2 | summary: 2 items (coupon SAVE10)
subscribers after unmount: 0
```

Do rules jo galti se tootte hain:

- `getSnapshot` ko **same value** return karni chahiye jab tak store nahi badla. Har call pe naya object (`() => ({ ...state })` ya `() => state.items.filter(...)`) diya toh React ko har baar "badla hua" dikhega aur infinite loop / error milega. Derived data chahiye toh component mein calculate karo ya memoized selector use karo.
- `subscribe` ko component ke **bahar** define karo (ya stable rakho); har render naya function hua toh React har render pe resubscribe karega.

`getServerSnapshot` SSR aur hydration ke liye initial value deta hai (jaise `navigator.onLine` server pe nahi hai, toh `() => true`).

## `useTransition` aur `useDeferredValue`

Ye concurrent features hain ([react-01](#/topic/react-01) Fiber section). Idea: kuch updates **urgent** hain (input mein typing, click feedback), kuch **non-urgent** (badi list filter karna, naya tab ka content). Non-urgent ko transition mark karo, toh React unhe background mein render karta hai, beech mein urgent update aaye toh unhe interrupt karta hai, aur purani UI dikhata rehta hai jab tak naya ready na ho.

- `const [isPending, startTransition] = useTransition()`: tum update ko `startTransition(() => setTab('reports'))` mein lapetate ho. `isPending` batata hai ki transition chal raha hai (spinner/opacity dikhane ke liye).
- `const deferred = useDeferredValue(value)`: jab update tumhare control mein nahi (prop aaya), toh value ka ek "peeche chalne wala" version. Pehle render mein purani value, phir background render mein nayi.

```tsx run dom
import { useDeferredValue, useState, useTransition } from 'react';
import { render, screen, fireEvent, act } from '@testing-library/react';

const log: string[] = [];

// 1. useDeferredValue: the input updates now, the heavy list follows in a second render
function Search() {
  const [query, setQuery] = useState('');
  const deferredQuery = useDeferredValue(query);
  log.push(`render query="${query}" deferred="${deferredQuery}"`);
  return <input aria-label="search" value={query} onChange={e => setQuery(e.target.value)} />;
}

render(<Search />);
log.length = 0;
fireEvent.change(screen.getByLabelText('search'), { target: { value: 'r' } });
console.log(log.join('\n'));

// 2. useTransition with an async action (React 19): isPending stays true until it finishes
let finishSave!: () => void;
function SaveButton() {
  const [isPending, startTransition] = useTransition();
  const [status, setStatus] = useState('draft');
  log.push(`render isPending=${isPending} status=${status}`);
  return (
    <button
      disabled={isPending}
      onClick={() =>
        startTransition(async () => {
          await new Promise<void>(resolve => { finishSave = resolve; });   // a fake server call
          startTransition(() => setStatus('saved'));                       // state set after await
        })
      }
    >
      {isPending ? 'saving...' : 'save'}
    </button>
  );
}

log.length = 0;
render(<SaveButton />);
await act(async () => { fireEvent.click(screen.getByRole('button')); });
console.log('\n' + log.join('\n'), '| button:', screen.getByRole('button').textContent);
log.length = 0;
await act(async () => { finishSave(); });
console.log(log.join('\n'), '| button:', screen.getByRole('button').textContent);
```

```output
render query="r" deferred=""
render query="r" deferred="r"

render isPending=false status=draft
render isPending=true status=draft | button: saving...
render isPending=true status=draft
render isPending=false status=saved | button: save
```

Pehle part mein ek keystroke pe **do renders**: pehla urgent (input turant `r` dikhata hai, list abhi purane `""` pe), doosra background mein (`deferred` bhi `r`). Asli app mein heavy list `deferredQuery` se render hoti (aur `memo` hoti), toh typing kabhi atakti nahi; naya keystroke aaye toh background render beech mein chhod diya jaata hai.

Doosre part mein React 19 ka async transition: click pe `isPending` true, button disabled; jab tak promise pending hai woh true rehta hai; promise resolve hone ke baad aakhri commit mein `isPending` false aur status `saved` **saath** aate hain, toh user kabhi "saved" ke bina khatam hua spinner nahi dekhta. (Beech mein React ek extra render kar sakta hai, jaisa log mein dikha; render count pe logic mat banao.) `await` ke baad wala `setStatus` dobara `startTransition` mein lapeta hai, kyunki abhi React `await` ke baad ke updates ko automatically transition nahi maan paata (docs mein bhi yahi pattern hai). Forms ke liye isi pe bane `useActionState`, `useFormStatus`, `useOptimistic` [react-08](#/topic/react-08) mein.

::: note
Transitions debounce nahi hain. Debounce ([js-10](#/topic/js-10)) kaam ko **der se shuru** karta hai; transition kaam **turant** shuru karta hai par use interruptible rakhta hai. Text input ki value khud kabhi transition mein mat daalo: input controlled hai toh woh urgent update hona chahiye.
:::

## `useEffectEvent` (React 19.2)

Problem: effect ke andar koi value chahiye jo **sirf padhni** hai, uspe effect ko re-run nahi karna. Jaise chat room effect `roomId` pe reconnect kare (sahi), par "connected" toast ke liye `theme` bhi padhta hai. `theme` deps mein daala toh theme badalne pe chat reconnect hoga (galat). Deps se hataya toh lint chillaayega aur stale theme milega.

`useEffectEvent(fn)` ek function banata hai jo effect ke andar se call hota hai aur hamesha **latest props/state** dekhta hai, par khud "reactive" nahi hai, toh deps mein nahi jaata.

```tsx run dom
import { useEffect, useEffectEvent } from 'react';
import { render } from '@testing-library/react';

// A fake chat server: lets the test push a message into a room
const rooms = new Map<string, (msg: string) => void>();
const log: string[] = [];
function connect(roomId: string, onMessage: (msg: string) => void) {
  log.push(`  connect ${roomId}`);
  rooms.set(roomId, onMessage);
  return () => { log.push(`  disconnect ${roomId}`); rooms.delete(roomId); };
}

function ChatWithThemeDep({ roomId, theme }: { roomId: string; theme: string }) {
  useEffect(() => {
    return connect(roomId, msg => log.push(`  toast "${msg}" in ${theme} theme`));
  }, [roomId, theme]);                                    // theme here = reconnect on theme change
  return null;
}

function ChatWithEffectEvent({ roomId, theme }: { roomId: string; theme: string }) {
  const onMessage = useEffectEvent((msg: string) => {
    log.push(`  toast "${msg}" in ${theme} theme`);       // always the latest theme
  });
  useEffect(() => {
    return connect(roomId, msg => onMessage(msg));
  }, [roomId]);                                           // onMessage is NOT a dependency
  return null;
}

for (const [name, Chat] of [['theme in deps', ChatWithThemeDep], ['useEffectEvent', ChatWithEffectEvent]] as const) {
  log.length = 0;
  const { rerender, unmount } = render(<Chat roomId="general" theme="light" />);
  log.push(' theme -> dark');
  rerender(<Chat roomId="general" theme="dark" />);
  log.push(' message arrives');
  rooms.get('general')!('hi all');
  console.log(`${name}:\n${log.join('\n')}`);
  unmount();
}
```

```output
theme in deps:
  connect general
 theme -> dark
  disconnect general
  connect general
 message arrives
  toast "hi all" in dark theme
useEffectEvent:
  connect general
 theme -> dark
 message arrives
  toast "hi all" in dark theme
```

Pehle version mein theme badalte hi socket band hua aur dobara khula: user ke liye ek reconnect, server pe extra load. `useEffectEvent` version mein connection bana raha, phir bhi message aane pe toast ne **latest** `dark` theme padha. Rules (React docs ke mutabik):

- Effect event ko **sirf effects ke andar** se call karo (ya un functions se jo effect ne setup kiye, jaise callback). Render ke dauraan call karoge toh React error deta hai.
- Use deps mein mat daalo, aur doosre components/hooks ko pass mat karo.
- Ye "deps ko chup karane" ka tareeka nahi hai: sirf us logic ke liye jo sach mein event jaisa hai (kuch hua, us pal ki values padho), reactive logic ke liye nahi.

Isse pehle log yahi kaam `useRef` mein latest callback rakh ke karte the (`latestRef.current = fn` har render); `useEffectEvent` uska official, lint-friendly version hai.

## `useImperativeHandle` (ref as prop, React 19)

Kabhi parent ko child ka ek chhota **imperative API** chahiye: `focus()`, `scrollToTop()`, `play()`. Poora DOM node dene ki jagah `useImperativeHandle` se sirf chuni hui methods expose karo. React 19 mein function components `ref` ko normal prop ki tarah le sakte hain, `forwardRef` ki zaroorat nahi:

```tsx run dom
import { useImperativeHandle, useRef, type Ref } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';

export type SearchBoxHandle = { focus: () => void; clear: () => void };

function SearchBox({ ref }: { ref?: Ref<SearchBoxHandle> }) {
  const inputRef = useRef<HTMLInputElement>(null);
  useImperativeHandle(ref, () => ({
    focus: () => inputRef.current!.focus(),
    clear: () => { inputRef.current!.value = ''; },
  }), []);
  return <input aria-label="search" defaultValue="old query" ref={inputRef} />;
}

function Toolbar() {
  const searchRef = useRef<SearchBoxHandle>(null);
  return (
    <div>
      <SearchBox ref={searchRef} />
      <button onClick={() => {
        console.log('parent sees only:', Object.keys(searchRef.current!));
        searchRef.current!.clear();
        searchRef.current!.focus();
      }}>
        new search
      </button>
    </div>
  );
}

render(<Toolbar />);
fireEvent.click(screen.getByRole('button'));
const input = screen.getByLabelText('search') as HTMLInputElement;
console.log('value:', JSON.stringify(input.value), '| focused:', document.activeElement === input);
```

```output
parent sees only: [ 'focus', 'clear' ]
value: "" | focused: true
```

Parent ko sirf `focus` aur `clear` mile, input ka poora DOM nahi. Imperative handles kam use karo: jo cheez props se ho sakti hai (`isOpen` prop), woh props se karo. Ye modals, media players, form libraries jaisi jagah ke liye hai.

## "You might not need an effect"

React docs ka ek poora page is pe hai, aur interviews mein ye senior-level signal hai. Effect sirf **bahar ki duniya se sync** ke liye hai. Common misuse:

| Misuse | Kya hota hai | Behtar |
|---|---|---|
| Props/state se derived value ko effect mein `setState` karna | Extra render, ek frame stale UI | Render mein calculate karo (mehnga ho toh `useMemo`) |
| User action ka logic effect mein (`useEffect(() => { if (submitted) post() }, [submitted])`) | Logic indirect, double-run bugs | Event handler mein seedha karo |
| Prop badalne pe state reset effect mein | Pehle purane state ke saath render, phir reset | `key` badlo ([react-01](#/topic/react-01)) ya render ke dauraan adjust |
| Effects ki chain (A badla → effect B set kare → effect C set kare) | Har kadi ek extra render, flow samajhna mushkil | Saara next state ek handler/reducer mein calculate karo |
| Parent ko data bhejne ke liye effect (`useEffect(() => onChange(value), [value])`) | Ek render late, double updates | Handler mein hi `onChange` call karo, ya state upar lift karo |

Derived state wala case render counter se:

```tsx run dom
import { useEffect, useState } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';

const log: string[] = [];

function WithEffect() {
  const [first, setFirst] = useState('Asha');
  const [fullName, setFullName] = useState('');
  useEffect(() => { setFullName(`${first} Verma`); }, [first]);     // derived state synced by an effect
  log.push(`render: first=${first}, shows "${fullName}"`);
  return <input aria-label="first" value={first} onChange={e => setFirst(e.target.value)} />;
}

function Derived() {
  const [first, setFirst] = useState('Asha');
  const fullName = `${first} Verma`;                                 // just calculate it
  log.push(`render: first=${first}, shows "${fullName}"`);
  return <input aria-label="first" value={first} onChange={e => setFirst(e.target.value)} />;
}

for (const [name, C] of [['effect ', WithEffect], ['derived', Derived]] as const) {
  log.length = 0;
  const { unmount } = render(<C />);
  fireEvent.change(screen.getByLabelText('first'), { target: { value: 'Ravi' } });
  console.log(`${name}:\n  ${log.join('\n  ')}`);
  unmount();
}
```

```output
effect :
  render: first=Asha, shows ""
  render: first=Asha, shows "Asha Verma"
  render: first=Ravi, shows "Asha Verma"
  render: first=Ravi, shows "Ravi Verma"
derived:
  render: first=Asha, shows "Asha Verma"
  render: first=Ravi, shows "Ravi Verma"
```

Effect version ne mount pe aur har change pe **do renders** kiye, aur beech wale render mein UI galat tha (`first=Ravi` par naam abhi "Asha Verma", mount pe toh khaali). Derived version har baar ek render, hamesha consistent. Effect se pehle khud se poocho: "ye kaam is wajah se ho raha hai ki component **dikha**, ya is wajah se ki user ne **kuch kiya**?" Dikha → effect (sync). Kiya → event handler.

## Saare hooks ek table mein

| Hook | Kaam | Kab chalta / kya deta hai | Common galti |
|---|---|---|---|
| `useState` | Local state | Render mein value + stable setter | Snapshot bhool ke `set(x + 1)` baar baar; object mutate karke set |
| `useReducer` | State + transitions ek pure function mein | Render mein state + stable `dispatch` | Reducer mein side effect ya mutation |
| `useEffect` | Bahar ki duniya se sync | Commit ke baad (aam taur pe paint ke baad); cleanup re-run se pehle aur unmount pe | Missing deps, object deps se loop, cleanup na likhna, derived state ke liye use |
| `useLayoutEffect` | DOM measure + paint se pehle adjust | Commit ke baad, paint se pehle, sync | Heavy kaam daal ke paint block karna; server pe chalne ki ummeed |
| `useInsertionEffect` | CSS-in-JS styles inject | DOM mutations se pehle | App code mein use karna |
| `useRef` | Mutable box / DOM handle | Har render same object; badalne pe render nahi | Render mein `ref.current` padhna/likhna; UI value ref mein rakhna |
| `useMemo` | Calculation ka result cache | Render mein, deps badle toh recompute | Har jagah lagana; galat deps; semantic guarantee maan lena |
| `useCallback` | Function identity cache | Render mein | Bina `memo` child ya deps ke use, koi fayda nahi |
| `useContext` | Nearest provider ki value | Render mein; value badle toh re-render | Tez badalti value context mein, saare consumers re-render |
| `useId` | SSR-safe unique id | Render mein, stable per instance | List keys ke liye use karna |
| `useSyncExternalStore` | External store subscribe, tearing-free | Render mein snapshot | `getSnapshot` har call naya object; har render naya `subscribe` |
| `useTransition` | Update ko non-urgent mark karna, `isPending` | `startTransition` ke andar ke updates | Controlled input ki value transition mein daalna |
| `useDeferredValue` | Value ka peeche chalta version | Pehle purani, phir background mein nayi | Bina `memo` heavy child ke fayda nahi |
| `useEffectEvent` | Effect ke andar non-reactive logic, latest values | Sirf effects se call | Deps mein daalna; render mein call; deps chupane ke liye use |
| `useImperativeHandle` | Parent ko chhota imperative API | Commit pe ref set | Jo props se ho sakta tha woh imperatively karna |
| `useDebugValue` | Custom hook ka label DevTools mein | DevTools | Mehnga formatting bina formatter fn ke |

React 19 ke `use`, `useActionState`, `useFormStatus`, `useOptimistic` [react-08](#/topic/react-08) mein.

## Interview traps: "kya hoga?"

### Trap 1: stale closure in `setInterval`

```tsx run dom
import { useEffect, useState } from 'react';
import { render, act } from '@testing-library/react';

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

function Timer({ fixed }: { fixed: boolean }) {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    let ticks = 0;
    const id = setInterval(() => {
      if (fixed) setSeconds(s => s + 1);      // reads the latest value from the queue
      else setSeconds(seconds + 1);           // `seconds` is frozen at 0 in this closure
      if (++ticks === 3) clearInterval(id);   // stop after exactly 3 ticks for the demo
    }, 10);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return <p>{seconds}s</p>;
}

for (const fixed of [false, true]) {
  const { container, unmount } = render(<Timer fixed={fixed} />);
  await act(() => sleep(80));
  console.log(fixed ? 'updater form:' : 'stale closure:', container.textContent, 'after 3 ticks');
  unmount();
}
```

```output
stale closure: 1s after 3 ticks
updater form: 3s after 3 ticks
```

**Answer:** stale version 3 ticks ke baad bhi `1s` dikhata hai. Effect `[]` ke saath ek hi baar chala, uska callback pehle render ke `seconds = 0` ko capture karke baitha hai ([js-02](#/topic/js-02) closures), toh har tick `setSeconds(0 + 1)`. Fix: updater `s => s + 1`, ya complex logic ke liye `useReducer` / `useEffectEvent`. `seconds` ko deps mein daalna bhi chalega par har second interval todega aur naya banayega.

### Trap 2: effect order puzzle

```tsx run dom
import { useEffect, useLayoutEffect } from 'react';
import { render } from '@testing-library/react';

const out: string[] = [];
function B() {
  out.push('B render');
  useEffect(() => { out.push('B effect'); });
  useLayoutEffect(() => { out.push('B layout'); });
  return null;
}
function A() {
  out.push('A render');
  useEffect(() => { out.push('A effect'); });
  return <B />;
}
render(<A />);
console.log(out.join(', '));
```

```output
A render, B render, B layout, B effect, A effect
```

**Answer:** render upar se neeche (A, B), layout effects pehle, phir passive effects neeche se upar (B, A). Interview mein ye order bata ke wajah bolo: child ke effects pehle taaki parent ke effect tak subtree ready ho.

### Trap 3: cleanup kis value ke saath chalta hai

```tsx run dom
import { useEffect } from 'react';
import { render } from '@testing-library/react';

function Page({ title }: { title: string }) {
  useEffect(() => {
    console.log(`subscribe ${title}`);
    return () => console.log(`unsubscribe ${title}`);
  }, [title]);
  return null;
}

const { rerender, unmount } = render(<Page title="A" />);
rerender(<Page title="B" />);
rerender(<Page title="C" />);
unmount();
```

```output
subscribe A
unsubscribe A
subscribe B
unsubscribe B
subscribe C
unsubscribe C
```

**Answer:** har cleanup **apne** render ki value ke saath chalta hai (A, phir B, phir C), aur naye effect se pehle. Cleanup ko "current" value nahi milti; isi wajah se purana subscription sahi id se band hota hai.

### Trap 4: `useState(prop)` prop ke saath sync nahi hota

```tsx run dom
import { useState } from 'react';
import { render, screen } from '@testing-library/react';

function EditName({ initialName }: { initialName: string }) {
  const [name] = useState(initialName);
  return <p>{name}</p>;
}

const { rerender } = render(<EditName initialName="Asha" />);
rerender(<EditName initialName="Ravi" />);
console.log(screen.getByRole('paragraph').textContent);
```

```output
Asha
```

**Answer:** `Asha`. Initial value sirf pehle mount pe use hoti hai. Agar prop hi source of truth hai toh state mat banao, seedha prop use karo. Agar ye editable draft hai jo naye user pe reset hona chahiye, toh `<EditName key={userId} ... />`. Prop ka naam `initialX` rakhna convention hai jo batata hai "baad ke changes ignore honge".

### Trap 5: `async` effect callback

```tsx
import { useEffect, useState } from 'react';

export function Orders({ userId }: { userId: string }) {
  const [orders, setOrders] = useState<string[]>([]);

  // @ts-expect-error -- Argument of type '() => Promise<void>' is not assignable to parameter of type 'EffectCallback'.
  useEffect(async () => {
    const res = await fetch(`/api/orders?user=${userId}`);
    setOrders(await res.json());
  }, [userId]);

  // Correct: an async function inside the effect, plus a cleanup
  useEffect(() => {
    let ignore = false;
    async function load() {
      const res = await fetch(`/api/orders?user=${userId}`);
      const data: string[] = await res.json();
      if (!ignore) setOrders(data);
    }
    load();
    return () => { ignore = true; };
  }, [userId]);

  return <p>{orders.length} orders</p>;
}
```

**Answer:** TypeScript hi rok deta hai: effect callback ka return sirf `undefined` ya cleanup function ho sakta hai, aur `async` function hamesha promise return karta hai. Plain JS mein ye "chal" jaata hai par React promise ko cleanup samajh nahi sakta (dev warning), aur race condition handle karne ki jagah nahi bachti. Async function andar banao aur call karo.

### Trap 6: no deps + setState

```tsx
import { useEffect, useState } from 'react';

export function Clock() {
  const [now, setNow] = useState(0);
  useEffect(() => {
    setNow(n => n + 1);        // runs after EVERY commit, and causes another commit
  });                          // missing dependency array
  return <p>{now}</p>;
}
```

**Answer:** infinite loop: har commit ke baad effect, effect state set karta hai, naya commit, phir effect. Dev mein React "Maximum update depth exceeded" warning deta hai aur CPU 100%. Deps array lagao (`[]` ya sahi deps), aur poochho ki ye effect chahiye bhi ya nahi.

### Trap 7: ref badla, screen nahi

Sawal: `const count = useRef(0)`; button `onClick={() => count.current++}` aur JSX mein `{count.current}`. Teen click ke baad screen?

**Answer:** `0` (jab tak koi aur cheez re-render na karaye). Ref badalne se render nahi hota; upar `useRef` demo mein yahi dekha. Screen pe dikhana hai toh state.

### Trap 8: StrictMode mein API do baar call hui

Sawal: dev mein network tab mein `/api/track-view` do baar dikhta hai, production mein ek baar. Bug hai?

**Answer:** dev mein ye StrictMode ka mount → unmount → mount hai. Agar woh request effect mein hai aur do baar jaana nuksaan karta hai (jaise view count double), toh production mein bhi problem aa sakti hai (remounts hote hain). Analytics jaisa kaam ya toh event handler/route change pe karo, ya effect mein `ignore`/abort cleanup rakho; data fetching ke liye cache library dedupe kar deti hai. StrictMode hataana fix nahi hai.

::: card
@q Hooks ko `if` ya loop mein kyun nahi likh sakte?
@a React hooks ko naam se nahi, call order se pehchanta hai. Har fiber pe hooks ki linked list hoti hai; har render mein React list shuru se chalata hai aur pehla hook call pehle node ko milta hai. Condition se ek hook skip hua toh baad ke saare hooks galat slot padhenge (state mix), ya "Rendered fewer hooks than expected" error. Condition hook ke andar rakho. React 19 ka `use()` exception hai.
:::

::: card
@q `useState(expensive())` vs `useState(expensive)`?
@a Pehle mein `expensive()` har render pe chalta hai (result sirf pehli baar use hota hai, baaki phenk diya jaata hai). Doosra lazy initializer hai: React function sirf mount pe ek baar call karta hai. State mein function hi rakhna ho toh `useState(() => fn)` aur `setX(() => fn)`.
:::

::: card
@q `Object.is` bailout kya hai?
@a Setter ko same value (`Object.is`) di toh React re-render skip karta hai: children render nahi hote, commit nahi hota. Kabhi React compare karne ke liye component ko ek baar render kar leta hai, toh "zero renders" ki guarantee nahi. Object/array mutate karke wahi reference set kiya toh React ko change dikhta hi nahi: hamesha naya object banao.
:::

::: card
@q `useReducer` kab prefer karoge?
@a Jab kai fields saath badalte hain, agla state complex logic pe depend karta hai, ya kai handlers same state ko alag tareeke se badalte hain. Logic ek pure `(state, action) => state` function mein jaata hai jo bina React ke test ho sakta hai; component sirf "kya hua" dispatch karta hai. `dispatch` identity stable hai, toh deps/memo children ke liye safe. StrictMode dev mein reducer do baar chala ke impurity pakadta hai.
:::

::: card
@q `useEffect` kab chalta hai aur dependency array ke teen forms?
@a Commit ke baad, aam taur pe paint ke baad, asynchronously. `useEffect(fn)` har commit ke baad; `[]` sirf mount pe (cleanup unmount pe); `[a, b]` mount pe aur jab bhi koi dep `Object.is` se badle. Har re-run se pehle pichhla cleanup (purani values ke saath) chalta hai.
:::

::: card
@q Parent aur child ke effects kis order mein chalte hain?
@a Render parent → child. Layout effects pehle, phir passive effects, dono child → parent (taaki parent ke effect tak subtree ready ho). Update pe pehle saare purane cleanups, phir saare naye effects. Cleanup hamesha us render ki values ke saath chalta hai jisne effect banaya tha.
:::

::: card
@q StrictMode mein effect do baar kyun chalta hai?
@a Dev mein StrictMode mount ke turant baad fake unmount + remount karta hai: setup, cleanup, setup. Maqsad un effects ko pakadna jinka cleanup missing/adhura hai, kyunki React production mein bhi components ko hata ke wapas la sakta hai (Activity, fast refresh). Fix: sahi cleanup, StrictMode band karna nahi. Production mein extra cycle nahi hota. React 19.3 se hydration pe bhi double-invoke.
:::

::: card
@q Object ya function ko effect dependency banane se kya hota hai?
@a Render mein bana object/function har render naya reference hai, toh `Object.is` hamesha "badla" bolega aur effect har render chalega. Effect state set kare toh infinite loop. Fix: primitive deps, object effect ke andar banao, component ke bahar le jao, ya last resort `useMemo`/`useCallback` (React Compiler ye khud karta hai).
:::

::: card
@q Effect mein fetch karte waqt race condition kaise rokoge?
@a Responses kisi bhi order mein aa sakte hain, toh purana response naye ko overwrite kar sakta hai. Har effect run mein `let ignore = false`, response pe `if (!ignore) setData(...)`, cleanup mein `ignore = true`. Ya `AbortController`: `fetch(url, { signal })` aur cleanup mein `abort()`, `AbortError` ignore karo; isse request network level pe cancel hoti hai. Production mein TanStack Query/SWR ya framework data fetching.
:::

::: card
@q `useLayoutEffect` vs `useEffect`?
@a Layout effect commit ke baad, paint se pehle, sync chalta hai; uske andar `setState` bhi paint se pehle re-render karta hai, toh flicker nahi. Use: DOM measure karke position (tooltip, popover), scroll restore. Paint block karta hai, toh default `useEffect`. Server pe dono nahi chalte; React 19 ne server wali `useLayoutEffect` warning hata di par behaviour same.
:::

::: card
@q `useRef` aur `useState` mein farak?
@a Dono renders ke beech value yaad rakhte hain. State badalne pe re-render hota hai aur value snapshot hai; ref ek mutable box `{ current }` hai, badalne pe render nahi hota aur turant badal jaata hai. Screen pe dikhne wali value → state; timer id, AbortController, DOM node, pichhli value jaisi cheezein → ref. Render ke dauraan ref padhna/likhna avoid karo.
:::

::: card
@q React 19 mein ref callbacks mein kya badla?
@a Ref callback ab cleanup function return kar sakta hai jo node detach hone pe chalta hai (pehle React detach pe callback ko `null` ke saath call karta tha). Inline ref callback har render naya function hai, toh har re-render pe cleanup + attach; stable chahiye toh `useCallback`. Saath hi `ref` function components mein normal prop hai, `forwardRef` ki zaroorat nahi.
:::

::: card
@q `useId` kyun chahiye, `Math.random()` kyun nahi?
@a Accessibility ids (`htmlFor`, `aria-describedby`) server aur client pe same honi chahiye, warna hydration mismatch. `useId` tree position se deterministic id banata hai jo dono jagah same hai. Ek id se suffix laga ke related ids banao. List keys ke liye `useId` nahi, keys data se aati hain.
:::

::: card
@q `useSyncExternalStore` kya solve karta hai?
@a React ke bahar ke store (Redux, Zustand, `navigator.onLine`, khud ka singleton) ko safely subscribe karna. Effect + useState wale tareeke mein concurrent rendering ke dauraan tearing ho sakti hai (ek render mein alag components alag values). Ye hook ek render mein ek snapshot guarantee karta hai. Rules: `getSnapshot` same value lautaaye jab tak store na badle (naya object har call = loop), `subscribe` stable rakho, SSR ke liye `getServerSnapshot`.
:::

::: card
@q `useTransition` aur `useDeferredValue` mein farak?
@a Dono update ko non-urgent banate hain taaki urgent updates (typing) atke nahi, aur render interruptible ho. `useTransition` tab jab tum setter call kar rahe ho: `startTransition(() => setTab(x))`, saath mein `isPending`. React 19 mein async functions bhi (await ke baad ke sets ko phir `startTransition` mein lapeto). `useDeferredValue(value)` tab jab value bahar se aayi: pehle purani value, phir background mein nayi. Debounce nahi hai: kaam turant shuru hota hai, bas interrupt ho sakta hai.
:::

::: card
@q `useEffectEvent` kya hai aur kab use karoge?
@a React 19.2 ka hook. Effect ke andar ka woh logic jo latest props/state padhta hai par jiske badalne pe effect re-run nahi hona chahiye (jaise chat `roomId` pe reconnect kare, par toast ke liye `theme` sirf padhe). Effect event sirf effects ke andar se call hota hai, deps mein nahi jaata, doosre components ko pass nahi hota. Purana jugaad: latest callback ko ref mein rakhna.
:::

::: card
@q "You might not need an effect": kin cases mein effect galat hai?
@a Derived data (render mein calculate karo), user action ka logic (event handler mein), prop badalne pe state reset (`key` ya render mein adjust), effects ki chain (ek handler/reducer mein poora next state), parent ko notify karna (handler mein `onChange`). Effect sirf bahar ki duniya (network, DOM API, subscriptions, timers) se sync ke liye. Har galat effect = extra render + ek stale frame.
:::

::: card
@q `useImperativeHandle` kab use karte ho?
@a Jab parent ko child ka chhota imperative API chahiye (`focus`, `scrollToTop`, `play`) bina poora DOM node diye. React 19 mein `ref` normal prop hai: `function Input({ ref }: { ref?: Ref<Handle> })` aur `useImperativeHandle(ref, () => ({ focus() {...} }), [])`. Jo props se ho sakta hai (isOpen) woh props se karo.
:::

::: card
@q `setInterval` ke andar state hamesha purani kyun dikhti hai?
@a Effect `[]` ke saath ek baar chala aur uske callback ne pehle render ka state capture kiya (closure). Har tick wahi purani value pe calculate karta hai: `setCount(count + 1)` hamesha 1. Fix: updater `setCount(c => c + 1)`, ya `useReducer`, ya latest value ke liye `useEffectEvent`. Deps mein count daalna bhi kaam karta hai par har change pe interval recreate hota hai.
:::

::: quiz
@q Hooks ko condition ke andar call karne se problem kyun hoti hai?
@options
- Hooks async hote hain aur condition unhe block karti hai
- React hooks ko call order (position) se pehchanta hai; condition se order badla toh hooks galat state padhte hain
- Condition ke andar hooks ka naam change ho jaata hai
- Ye sirf lint ka style rule hai, runtime pe kuch nahi hota
@answer 2
@explain Fiber pe hooks ek list mein call order se store hote hain. Ek call skip hua toh baad ke saare shift ho jaate hain, ya hooks ki ginti badalne pe React error deta hai.
:::

::: quiz
@q `useEffect(fn, [user])` jahan `user` har render pe `{ ...data }` se naya object banta hai. Kya hoga?
@options
- Effect sirf mount pe chalega
- Effect sirf jab `user.id` badle tab chalega
- Effect har render ke baad chalega, kyunki deps `Object.is` se compare hote hain aur object har baar naya hai
- React deep compare karke decide karega
@answer 3
@explain React deps ko shallow `Object.is` se compare karta hai. Naya object = alag reference = effect phir chalega. Primitive dep (`user.id`) use karo.
:::

::: quiz
@q `roomId` "a" se "b" hua. `useEffect(() => { connect(roomId); return () => disconnect(roomId); }, [roomId])` kya log karega (sirf is update ke liye)?
@options
- `connect b`, phir `disconnect a`
- `disconnect b`, phir `connect b`
- Sirf `connect b`
- `disconnect a`, phir `connect b`
@answer 4
@explain Re-run se pehle pichhle run ka cleanup chalta hai, aur cleanup ke paas us run ki purani value ("a") hai.
:::

::: quiz
@q Dev mein `<StrictMode>` ke andar ek naya component mount hua. Uske effect (with cleanup) ka log kya hoga?
@options
- setup, cleanup, setup
- setup
- setup, setup
- cleanup, setup
@answer 1
@explain StrictMode dev mein mount ke baad fake unmount + remount karta hai taaki missing cleanup pakda jaaye. Production mein sirf setup.
:::

::: quiz
@q Parent `A` ke andar child `B`, dono mein `useEffect`. Mount pe effects kis order mein chalenge?
@options
- A, phir B
- Random
- B, phir A
- Sirf A ka, B ka baad mein click pe
@answer 3
@explain Render upar se neeche, par effects neeche se upar: child ke effects pehle, taaki parent ke effect tak poora subtree ready ho.
:::

::: quiz
@q Tooltip ko uski height measure karke paint se pehle position karna hai. Kaunsa hook?
@options
- `useEffect`
- `useLayoutEffect`
- `useInsertionEffect`
- `useMemo`
@answer 2
@explain `useLayoutEffect` commit ke baad paint se pehle sync chalta hai, toh measurement aur adjusted position ek hi paint mein dikhte hain, flicker nahi.
:::

::: quiz
@q `useSyncExternalStore` mein `getSnapshot = () => ({ ...store.state })` likha. Kya hoga?
@options
- Sab theek, bas thoda slow
- Har call pe naya object, toh React ko store hamesha badla hua dikhega: infinite re-render loop / error
- Snapshot kabhi update nahi hoga
- TypeScript error aayega
@answer 2
@explain `getSnapshot` ko same reference return karna chahiye jab tak store sach mein na badle. Naya object har call = React har baar re-render karna chahega.
:::

::: quiz
@q Chat effect `roomId` pe reconnect karta hai, par message toast ke liye latest `theme` padhna hai bina reconnect ke. Best option?
@options
- `theme` ko deps mein daalo
- `theme` ko deps se hata ke lint disable karo
- Har render pe naya connection banao
- Toast logic ko `useEffectEvent` mein rakho aur effect se call karo; deps sirf `[roomId]`
@answer 4
@explain Effect event latest props/state padhta hai par reactive nahi hai, toh deps mein nahi jaata. Deps mein `theme` = bekaar reconnect; lint disable = stale theme.
:::

::: quiz
@q `const [s, setS] = useState(0)` aur effect `[]` mein `setInterval(() => setS(s + 1), 1000)`. 5 second baad screen?
@options
- 1
- 5
- 0
- Error
@answer 1
@explain Interval ka callback pehle render ka `s = 0` capture karta hai, toh har tick `setS(1)`. Updater `setS(x => x + 1)` se 5 hota.
:::

::: quiz
@q `firstName` state se `fullName` banana hai. Sabse sahi tareeka?
@options
- `useEffect(() => setFullName(first + ' ' + last), [first, last])`
- `useRef` mein rakho aur effect mein update karo
- Render mein seedha `const fullName = first + ' ' + last`
- `useLayoutEffect` mein set karo taaki flicker na ho
@answer 3
@explain Derived value state nahi hai. Effect se sync karne pe har change pe extra render aur ek stale frame aata hai. Mehnga calculation ho toh `useMemo`.
:::
