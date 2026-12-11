# Performance & memoization

React performance interviews mein do tarah ke log fail hote hain: ek jo har cheez `useMemo`/`useCallback` mein lapet dete hain ("performance ke liye"), aur doosre jo bata hi nahi paate ki component re-render **kyun** hua. Is chapter ka goal hai ki tum dono se bacho: pehle **measure**, phir samjho ki render kyun hua, phir sabse sasta fix chuno. Aage: kaise measure karein (React DevTools Profiler, "why did this render", React 19.2 ke Chrome Performance Tracks, dev vs production build, `<Profiler>` API); render kya hai aur "wasted render" kab hota hai; `React.memo` aur woh kab fail hota hai (inline objects, functions, `children`); `useMemo` aur `useCallback` asal mein kya karte hain aur kab bekaar hain; memoization ki cost; **structural fixes** jo memo se behtar hain (state neeche le jao, content upar uthao, context split karo); context performance aur selectors; badi lists ke liye virtualization; `useTransition` aur `useDeferredValue`; code splitting, bundle size aur Core Web Vitals; layout thrashing; aur **React Compiler 1.0**, jo memoization build time pe khud kar deta hai, aur jiske baad bhi kab manual memo chahiye. End mein "symptom → fix" table, traps, cards aur quiz. Saare `tsx run dom` demos jsdom mein React 19.3 ke **development build** pe chale hain (`next dev` jaisa); render counts print kiye hain, time nahi, kyunki time machine pe depend karta hai.

## Pehle measure karo

Java mein bhi tum bina profiler (JFR, async-profiler) ke "ye method slow hai" nahi bolte. React mein bhi same: **guess mat karo, measure karo**. Tools:

| Tool | Kya batata hai |
|---|---|
| **React DevTools → Profiler** | Ek interaction record karo; har commit ka flamegraph: kaunsa component render hua, kitna time laga, "ranked" view mein sabse mehenge upar |
| **"Record why each component rendered while profiling"** (Profiler settings) | Har component ke saath reason: "Props changed: (onClick)", "Hook 2 changed", "The parent component rendered", "Context changed" |
| **"Highlight updates when components render"** (DevTools settings) | Screen pe re-render hone wale components flash karte hain; extra renders aankh se dikh jaate hain |
| **Chrome DevTools → Performance** | Main thread ka poora timeline: long tasks, scripting vs layout vs paint. React 19.2 se isme **React Performance Tracks** bhi aate hain: Scheduler track (blocking, transition, Suspense, idle kaam alag-alag) aur Components track (kaunsa component kab render/effect chala) |
| **Web Vitals** (Lighthouse, CrUX, `web-vitals` library) | Real users ke liye LCP, INP, CLS ([js-11](#/topic/js-11)) |

### Dev build vs production build

`next dev` (aur ye chapter ke demos) **development build** pe chalte hain. Dev build jaan-boojh ke slow hai: Strict Mode components ko **do baar render** karta hai aur effects ko mount → cleanup → mount, extra warnings aur checks chalte hain, code minify nahi hota. Isliye:

- Performance numbers hamesha **production build** pe naapo: `next build && next start` (ya Vite mein `vite build && vite preview`).
- Production mein profiling chahiye toh profiling build (`react-dom/profiling`; Next.js mein `next build --profile`).
- Dev mein "ye component 2 baar render hua" dikhe toh pehle Strict Mode socho, bug baad mein.

### `<Profiler>` API: code se measure

React ka `<Profiler id onRender>` component har commit pe callback deta hai: kaunsa subtree, `mount` tha ya `update`, kitna time (`actualDuration`) laga, aur bina memoization ke kitna lagta (`baseDuration`). Production monitoring ya tests mein render counts assert karne ke kaam aata hai:

```tsx run dom
import { Profiler, useState, type ProfilerOnRenderCallback } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';

const commits: string[] = [];
const onRender: ProfilerOnRenderCallback = (id, phase, actualDuration) => {
  // actualDuration is in ms and depends on the machine, so we only check that it exists
  commits.push(`${id}:${phase}(${typeof actualDuration})`);
};

function SearchPage() {
  const [query, setQuery] = useState('');
  return (
    <>
      <input aria-label="q" value={query} onChange={e => setQuery(e.target.value)} />
      <Profiler id="results" onRender={onRender}>
        <p>results for {query || 'everything'}</p>
      </Profiler>
    </>
  );
}

render(<SearchPage />);
fireEvent.change(screen.getByLabelText('q'), { target: { value: 'shoes' } });
console.log(commits.join(' | '));
```

```output
results:mount(number) | results:update(number)
```

## Render kya hai, aur "wasted render" kab hota hai

Do phases yaad rakho ([react-01](#/topic/react-01)):

- **Render phase**: React tumhara component function call karta hai aur naya JSX tree banata hai, phir purane se diff karta hai. Ye pure JS hai, DOM nahi chhoota.
- **Commit phase**: jo badla sirf wahi DOM mein lagta hai, phir effects chalte hain.

Toh **re-render ≠ DOM update**. Component re-render hua par output same tha, toh DOM ko kuch nahi hua; bas CPU time gaya. Usually ye sasta hai. Problem tab hai jab component **mehenga** ho (badi list, heavy calculation, chart) aur bina wajah baar-baar render ho, ya ek keystroke pe 500 components render hon aur typing atke (INP kharab).

Component re-render hone ke teen hi triggers hain:

1. Uski **apni state** badli (`useState`/`useReducer` setter, value alag).
2. Uska **parent re-render** hua. Default mein React saare children ko bhi render karta hai, **props badle hon ya nahi**.
3. Jo **context** woh padhta hai uski value badli.

"Props badle toh re-render" ek myth hai. Props tabhi badalte hain jab parent render hua, aur parent render hone pe child waise bhi render hota hai. Demo:

```tsx run dom
import { useState } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';

const renders: Record<string, number> = {};
const track = (name: string) => { renders[name] = (renders[name] ?? 0) + 1; };

function Header() {               // no props at all
  track('Header');
  return <h1>Shop</h1>;
}
function Price({ amount }: { amount: number }) {
  track('Price');
  return <p>Rs {amount}</p>;
}
function Page() {
  track('Page');
  const [clicks, setClicks] = useState(0);
  return (
    <>
      <Header />
      <Price amount={499} />
      <button onClick={() => setClicks(c => c + 1)}>clicked {clicks}</button>
    </>
  );
}

render(<Page />);
fireEvent.click(screen.getByRole('button'));
fireEvent.click(screen.getByRole('button'));
console.log(renders);
```

```output
{ Page: 3, Header: 3, Price: 3 }
```

`Header` ke paas koi prop hi nahi, `Price` ka prop hamesha `499` hai, phir bhi dono 3 baar render hue (1 mount + 2 clicks). Ye React ka default hai, aur aksar theek hai: React assume karta hai ki render sasta hai. Jab sasta nahi, tab ke tools aage hain.

## `React.memo`: props same toh render skip

`memo(Component)` ek wrapper hai: parent re-render ho toh React naye props ko purane se **shallow compare** karta hai (har prop `Object.is` se). Sab same → render skip, pichhla output reuse.

```tsx run dom
import { memo, useState } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';

const renders: Record<string, number> = {};
const track = (name: string) => { renders[name] = (renders[name] ?? 0) + 1; };

function Chart({ points }: { points: number }) {
  track('Chart');
  return <p>chart with {points} points</p>;
}
const MemoChart = memo(function MemoChart({ points }: { points: number }) {
  track('MemoChart');
  return <p>chart with {points} points</p>;
});

function Dashboard() {
  const [theme, setTheme] = useState('light');
  const [points, setPoints] = useState(100);
  return (
    <div className={theme}>
      <Chart points={points} />
      <MemoChart points={points} />
      <button onClick={() => setTheme(t => (t === 'light' ? 'dark' : 'light'))}>theme</button>
      <button onClick={() => setPoints(p => p + 1)}>add point</button>
    </div>
  );
}

render(<Dashboard />);
fireEvent.click(screen.getByText('theme'));       // points unchanged
fireEvent.click(screen.getByText('theme'));
fireEvent.click(screen.getByText('add point'));   // points changed
console.log(renders);
```

```output
{ Chart: 4, MemoChart: 2 }
```


`Chart` 4 baar (mount + 3 clicks), `MemoChart` sirf 2 baar (mount + jab `points` sach mein badla). Theme wale do clicks pe `MemoChart` ne compare kiya (`100 === 100`) aur skip kiya.

`memo` kya **nahi** rokta:

- Component ki **apni state** badle toh render hoga.
- Jo **context** woh padhta hai (`useContext`/`use`) badle toh render hoga.
- Ye sirf ek **performance hint** hai: React ki guarantee nahi ki har baar skip karega. Correctness kabhi `memo` pe depend nahi honi chahiye.

### `memo` kab fail hota hai: har render naye references

Shallow compare `Object.is` hai. Primitives (`499`, `'dark'`, `true`) value se compare hote hain, par objects, arrays, functions aur JSX **reference** se. Parent ke har render mein `{}`, `[]`, `() => {}` aur `<Icon />` **naye** objects bante hain:

```tsx run dom
import { memo, useState, type ReactNode } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';

const renders: Record<string, number> = {};
const track = (name: string) => { renders[name] = (renders[name] ?? 0) + 1; };

const Box = memo(function Box(props: { label: string; style?: object; tags?: string[]; onPick?: () => void; children?: ReactNode }) {
  track(props.label);
  return <div>{props.children}</div>;
});

function Parent() {
  const [n, setN] = useState(0);
  return (
    <>
      <Box label="primitive only" />
      <Box label="inline object" style={{ color: 'red' }} />
      <Box label="inline array" tags={['new', 'sale']} />
      <Box label="inline function" onPick={() => console.log('picked')} />
      <Box label="children JSX"><b>hi</b></Box>
      <button onClick={() => setN(n + 1)}>re-render {n}</button>
    </>
  );
}

render(<Parent />);
fireEvent.click(screen.getByRole('button'));
fireEvent.click(screen.getByRole('button'));
console.log(renders);
```

```output
{
  'primitive only': 1,
  'inline object': 3,
  'inline array': 3,
  'inline function': 3,
  'children JSX': 3
}
```

Sirf `primitive only` ne skip kiya. Baaki chaaron ka `memo` **bekaar** hai: har render mein ek prop naya reference tha. `children` wala sabse sneaky hai: `<b>hi</b>` bhi `React.createElement` ka naya object hai har render. Matlab **`children` lene wale component pe `memo` almost kabhi kaam nahi karta**, jab tak children khud memoized na hon.

Fix: un props ko **stable** banao: constants component ke bahar (`const STYLE = { color: 'red' }`), computed values `useMemo` mein, functions `useCallback` mein. Ya React Compiler use karo (aage).

### Custom compare function

`memo(Component, arePropsEqual)` doosra argument leta hai: `(prevProps, nextProps) => boolean`. **`true` = equal = render skip karo.** (Class components ke `shouldComponentUpdate` ka ulta: wahan `true` = render karo.)

```tsx run dom
import { memo, useState } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';

type Point = { x: number; y: number };
let renders = 0;

// Compare only what matters: the coordinates, not the object identity
const Marker = memo(
  function Marker({ position }: { position: Point }) {
    renders++;
    return <span>({position.x}, {position.y})</span>;
  },
  (prev, next) => prev.position.x === next.position.x && prev.position.y === next.position.y,
);

function MapView() {
  const [zoom, setZoom] = useState(1);
  const [x, setX] = useState(10);
  return (
    <>
      <Marker position={{ x, y: 20 }} />   {/* a new object every render */}
      <button onClick={() => setZoom(z => z + 1)}>zoom {zoom}</button>
      <button onClick={() => setX(v => v + 5)}>move</button>
    </>
  );
}

render(<MapView />);
fireEvent.click(screen.getByText(/zoom/));
fireEvent.click(screen.getByText(/zoom/));
fireEvent.click(screen.getByText('move'));
console.log('Marker renders:', renders, '| shows', screen.getByText(/\(/).textContent);
```

```output
Marker renders: 2 | shows (15, 20)
```

Zoom ke do clicks pe `position` naya object tha, par compare function ne `x`/`y` same paaye toh skip; `move` pe `x` badla toh render. Total 2 (mount + move).

Custom compare ke khatre:

- **Function props ignore kiye** (`onClick` compare nahi kiya) toh child purana callback rakhega, jo purane props/state dekhta hai: stale closure bug.
- **Deep equality** (`JSON.stringify` ya lodash `isEqual`) badi objects pe har render khud mehenga hai; kabhi-kabhi render se bhi mehenga.
- Naya prop add kiya aur compare function update karna bhool gaye: woh prop kabhi update nahi hoga.

Zyada tar cases mein behtar hai ki props stable banao, compare function mat likho.

## `useMemo`: calculation ka result yaad rakho

`useMemo(() => compute(a, b), [a, b])` pehle render pe compute chalata hai aur result cache karta hai. Agle renders pe deps `Object.is` se compare: same → cached value, badle → dobara compute. Do kaam:

1. **Mehenga calculation** har render pe na chale.
2. **Referential stability**: object/array ka same reference de, taaki `memo` child ya effect deps bina wajah na badlein.

```tsx run dom
import { useMemo, useState } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';

const products = Array.from({ length: 5000 }, (_, i) => ({ id: i, name: `item ${i}`, price: (i * 37) % 1000 }));
let filterRuns = 0;

function filterProducts(maxPrice: number) {
  filterRuns++;                                        // pretend this is slow
  return products.filter(p => p.price <= maxPrice);
}

function Catalog({ memoize }: { memoize: boolean }) {
  const [maxPrice, setMaxPrice] = useState(100);
  const [darkMode, setDarkMode] = useState(false);
  const visible = memoize
    ? useMemo(() => filterProducts(maxPrice), [maxPrice])     // demo only: see the note below
    : filterProducts(maxPrice);
  return (
    <div className={darkMode ? 'dark' : 'light'}>
      <p>{visible.length} products</p>
      <button onClick={() => setDarkMode(d => !d)}>toggle theme</button>
      <button onClick={() => setMaxPrice(p => p + 100)}>raise max price</button>
    </div>
  );
}

for (const memoize of [false, true]) {
  filterRuns = 0;
  const { unmount } = render(<Catalog memoize={memoize} />);
  fireEvent.click(screen.getByText('toggle theme'));
  fireEvent.click(screen.getByText('toggle theme'));
  fireEvent.click(screen.getByText('toggle theme'));
  fireEvent.click(screen.getByText('raise max price'));
  console.log(`${memoize ? 'useMemo   ' : 'no useMemo'}: filter ran ${filterRuns} times in 5 renders, shows "${screen.getByRole('paragraph').textContent}"`);
  unmount();
}
```

```output
no useMemo: filter ran 5 times in 5 renders, shows "1005 products"
useMemo   : filter ran 2 times in 5 renders, shows "1005 products"
```

Theme toggle ka filter se koi lena-dena nahi, phir bhi bina `useMemo` ke har render pe 5000 items filter hue. `useMemo` ke saath sirf 2 baar: mount aur jab `maxPrice` badla. (Demo mein `useMemo` ko condition ke andar rakha hai taaki dono versions ek component mein dikh sakein; ye sirf isliye chala kyunki `memoize` prop kabhi nahi badalta. Real code mein ye rules of hooks todta hai, aisa mat likhna.)

Kya "mehenga" hai? React docs ka thumb rule: `console.time` se naapo; agar ek calculation **~1 ms ya zyada** le raha hai toh memoize karna samajhdaari hai. `array.filter` 100 items pe mehenga nahi hai. Aur naapna slow machine pe (Chrome mein CPU throttling 4x/6x), production build mein.

::: warn
`useMemo` **performance optimization** hai, **semantic guarantee** nahi. React future mein (ya kuch cases mein, jaise offscreen/hidden content) cache phenk ke dobara calculate kar sakta hai. Agar tumhara code tabhi sahi chalta hai jab calculation **exactly ek baar** ho (jaise andar ID generate karna ya subscription banana), toh woh `useMemo` ka kaam nahi: state (`useState(() => ...)`) ya ref use karo. Dev Strict Mode mein `useMemo` ka function bhi **do baar** chalta hai, taaki impure calculation pakda jaaye.
:::

## `useCallback`: function ka reference yaad rakho

`useCallback(fn, deps)` bilkul `useMemo(() => fn, deps)` hai: function ko **call nahi** karta, bas wahi function object wapas deta hai jab tak deps same hain. Function banana sasta hai; `useCallback` ka fayda **sirf reference stability** hai. Toh ye tabhi kaam ka hai jab koi us reference ki parwah kare:

1. Function ek **`memo` child** ko prop mein ja raha hai.
2. Function kisi **effect/useMemo ke deps** mein hai.
3. Function ek **custom hook se return** ho raha hai ([react-03](#/topic/react-03)).

```tsx run dom
import { memo, useCallback, useState } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';

const renders: Record<string, number> = {};
const track = (name: string) => { renders[name] = (renders[name] ?? 0) + 1; };

function PlainRow({ name, onDelete }: { name: string; onDelete: (name: string) => void }) {
  track(name);
  return <button onClick={() => onDelete(name)}>delete {name}</button>;
}
const MemoRow = memo(PlainRow);

function List() {
  const [count, setCount] = useState(0);
  const onDeleteInline = (name: string) => console.log('delete', name);
  const onDeleteStable = useCallback((name: string) => console.log('delete', name), []);
  return (
    <>
      <PlainRow name="A: plain + useCallback" onDelete={onDeleteStable} />
      <MemoRow name="B: memo + inline fn" onDelete={onDeleteInline} />
      <MemoRow name="C: memo + useCallback" onDelete={onDeleteStable} />
      <button onClick={() => setCount(c => c + 1)}>bump {count}</button>
    </>
  );
}

render(<List />);
fireEvent.click(screen.getByText(/bump/));
fireEvent.click(screen.getByText(/bump/));
console.log(renders);
```

```output
{
  'A: plain + useCallback': 3,
  'B: memo + inline fn': 3,
  'C: memo + useCallback': 1
}
```

- **A**: `useCallback` lagaya par child `memo` nahi, toh child waise bhi har parent render pe render hua. `useCallback` ne kuch nahi bachaya, ulta deps compare ka kaam badhaya.
- **B**: child `memo` hai par function inline, har render naya, toh `memo` fail.
- **C**: dono saath: tabhi skip hua.

Yaad rakho: **`memo` aur `useCallback`/`useMemo` jodi mein kaam karte hain.** Akela `useCallback` (bina memo child ya deps ke) almost hamesha bekaar hai.

`useCallback` mein state chahiye toh deps mein daalo, ya functional update use karo taaki deps khaali reh sakein: `useCallback(() => setItems(items => [...items, x]), [x])`.

## Memoization free nahi hai

Har `useMemo`/`useCallback`/`memo` ki cost:

| Cost | Detail |
|---|---|
| Har render pe kaam | Deps array banta hai aur har dep compare hota hai; `memo` har parent render pe props compare karta hai |
| Memory | Pichhli value aur deps cache mein rehte hain |
| Code complexity | Har function `useCallback` mein, har deps array maintain karna, padhna mushkil |
| Bugs | Galat deps = stale closure. Deps "chhupane" ke liye `eslint-disable` = bug ka ghar |
| Jhooti security | Ek naya inline prop aur poori memo chain chupchaap toot jaati hai |

Kab memoize karo:

- Profiler mein dikha ki ek component **mehenga** hai aur **bina wajah** render ho raha hai.
- Calculation sach mein slow hai (~1 ms+).
- Value kisi `memo` child ya effect deps mein jaa rahi hai aur uski identity matter karti hai.

Kab nahi: chhote, saste components (buttons, text) jinke props waise bhi har baar badalte hain. Ya jab tumne abhi tak measure hi nahi kiya.

Interview line: "Main pehle Profiler se dekhta hoon kya slow hai. Phir structural fix try karta hoon, state neeche le jaana ya children as props. Memo last resort hai, aur agar project React Compiler use karta hai toh manual memo ki zaroorat bahut kam hoti hai."

## Structural fixes jo memo se behtar hain

Memo ka matlab hai "render hone do, par phir skip karo". Behtar hai ki component render ke raaste mein hi na aaye. Do classic patterns, dono React team ke recommended.

### 1. State neeche le jao (move state down)

Problem: ek input ki state poore page ke top pe hai, toh har keystroke pe page ka mehenga hissa bhi render hota hai.

```tsx run dom
import { useState } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';

const renders: Record<string, number> = {};
const track = (name: string) => { renders[name] = (renders[name] ?? 0) + 1; };

function ExpensiveFeed() {
  track('ExpensiveFeed');
  return <ul><li>post 1</li><li>post 2</li></ul>;
}

// BEFORE: the search text lives in the page, so typing re-renders the feed too
function PageBefore() {
  const [text, setText] = useState('');
  return (
    <>
      <input aria-label="search" value={text} onChange={e => setText(e.target.value)} />
      <ExpensiveFeed />
    </>
  );
}

// AFTER: the state moved down into the only component that uses it
function SearchInput() {
  const [text, setText] = useState('');
  return <input aria-label="search" value={text} onChange={e => setText(e.target.value)} />;
}
function PageAfter() {
  return (
    <>
      <SearchInput />
      <ExpensiveFeed />
    </>
  );
}

for (const [name, Page] of [['before', PageBefore], ['after ', PageAfter]] as const) {
  renders.ExpensiveFeed = 0;
  const { unmount } = render(<Page />);
  for (const t of ['r', 're', 'rea', 'reac', 'react']) {
    fireEvent.change(screen.getByLabelText('search'), { target: { value: t } });
  }
  console.log(`${name}: ExpensiveFeed rendered ${renders.ExpensiveFeed} times for 5 keystrokes`);
  unmount();
}
```

```output
before: ExpensiveFeed rendered 6 times for 5 keystrokes
after : ExpensiveFeed rendered 1 times for 5 keystrokes
```

Koi `memo` nahi, koi `useCallback` nahi. Bas state ko us component mein le gaye jo use karta hai. Re-render hamesha **state ke owner se neeche** jaata hai; owner jitna neeche, blast radius utna chhota.

### 2. Content upar uthao: `children` as props

Kabhi state upar hi chahiye, jaise ek wrapper jo scroll position ya hover track karta hai aur andar poora page hai. Yahan trick: mehenga content wrapper ke **andar define mat karo**, use **`children` prop** ki tarah pass karo:

```tsx run dom
import { useState, type ReactNode } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';

let feedRenders = 0;
function ExpensiveFeed() {
  feedRenders++;
  return <ul><li>post 1</li></ul>;
}

// BEFORE: the wrapper owns the state AND creates <ExpensiveFeed /> itself
function HoverCardBefore() {
  const [hovered, setHovered] = useState(false);
  return (
    <div onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)} className={hovered ? 'lift' : ''}>
      <ExpensiveFeed />
    </div>
  );
}

// AFTER: the wrapper owns the state, but the feed element is created by the PARENT
function HoverCard({ children }: { children: ReactNode }) {
  const [hovered, setHovered] = useState(false);
  return (
    <div onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)} className={hovered ? 'lift' : ''}>
      {children}
    </div>
  );
}

for (const [name, ui] of [
  ['before', <HoverCardBefore />],
  ['after ', <HoverCard><ExpensiveFeed /></HoverCard>],
] as const) {
  feedRenders = 0;
  const { container, unmount } = render(ui);
  const card = container.firstElementChild as HTMLElement;
  for (let i = 0; i < 3; i++) {
    fireEvent.mouseEnter(card);
    fireEvent.mouseLeave(card);
  }
  console.log(`${name}: ExpensiveFeed rendered ${feedRenders} times for 6 hover changes`);
  unmount();
}
```

```output
before: ExpensiveFeed rendered 7 times for 6 hover changes
after : ExpensiveFeed rendered 1 times for 6 hover changes
```

Kyun kaam karta hai: `<ExpensiveFeed />` element **parent** ne banaya tha. `HoverCard` re-render hua toh `children` prop wahi purana element object hai (parent render nahi hua). React ko same element reference mila toh usne us subtree ko render karna skip kiya. Ye wahi "same element bailout" hai jo React Compiler bhi use karta hai (aage dekhoge). Layouts, modals, providers, sab isi pattern pe bante hain: provider component state rakhta hai, par `children` uske bahar bante hain.

### 3. Aur structural tools

- **Context split karo** (agla section).
- **`key` se reset karo**: prop badalne pe state "sync" karne ke liye effect + setState (do renders) ki jagah `<Profile key={userId} />` do; React component ko naye sire se mount karega ([react-01](#/topic/react-01)).
- **Derived state mat rakho**: jo cheez props/state se calculate ho sakti hai use state mein copy karke effect se sync mat karo; render mein calculate karo (zaroorat ho toh `useMemo`).
- **Component split karo**: ek component jo 5 alag cheezein render karta hai aur ek state pe poora render hota hai, use todo taaki state sirf apne hisse ko render kare.

## Context performance

Context ka rule simple aur kathor hai: Provider ki `value` badli (`Object.is` se) toh **har consumer** re-render hota hai, chahe woh value ka koi bhi hissa use kare, aur **`memo` isse nahi rokta** (context change apne aap mein trigger hai). Teen common problems aur unke fixes.

### Problem 1: inline value object

```tsx run dom
import { createContext, memo, useContext, useMemo, useState } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';

type Cart = { items: string[]; add: (item: string) => void };
const CartContext = createContext<Cart | null>(null);

const renders: Record<string, number> = {};
const CartBadge = memo(function CartBadge({ name }: { name: string }) {
  renders[name] = (renders[name] ?? 0) + 1;
  const cart = useContext(CartContext)!;
  return <span>{cart.items.length} items</span>;
});

function App({ memoizeValue }: { memoizeValue: boolean }) {
  const [items, setItems] = useState<string[]>([]);
  const [theme, setTheme] = useState('light');          // unrelated to the cart
  const add = (item: string) => setItems(prev => [...prev, item]);
  const inlineValue = { items, add };                    // new object every render
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `add` only uses the stable setter
  const memoValue = useMemo(() => ({ items, add }), [items]);
  return (
    // React 19: <Context value={...}> works as the provider
    <CartContext value={memoizeValue ? memoValue : inlineValue}>
      <div className={theme}>
        <CartBadge name={memoizeValue ? 'memoized value' : 'inline value'} />
        <button onClick={() => setTheme(t => (t === 'light' ? 'dark' : 'light'))}>theme</button>
      </div>
    </CartContext>
  );
}

for (const memoizeValue of [false, true]) {
  const { unmount } = render(<App memoizeValue={memoizeValue} />);
  fireEvent.click(screen.getByText('theme'));
  fireEvent.click(screen.getByText('theme'));
  unmount();
}
console.log(renders);
```

```output
{ 'inline value': 3, 'memoized value': 1 }
```

`CartBadge` `memo` hai aur uska prop kabhi nahi badla, phir bhi inline value ke saath theme toggle pe render hua: Provider ko har render naya `{ items, add }` object mila, toh har consumer ko signal gaya. Fix: value `useMemo` mein (aur functions `useCallback` mein ya stable setters se).

### Problem 2: ek context mein sab kuch

Ek bada `AppContext` (user, theme, cart, notifications) ho toh notification aane pe user avatar, theme toggle, cart, sab consumers render honge. Fix: **context ko concern ke hisaab se todo**, aur **state aur dispatch alag contexts mein** rakho. Dispatch (`useReducer` ka) hamesha stable hai, toh jo components sirf actions bhejte hain (Add button) woh state badalne pe render hi nahi honge:

```tsx run dom
import { createContext, memo, useContext, useReducer, type Dispatch, type ReactNode } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';

type Action = { type: 'add'; item: string };
const CartStateContext = createContext<string[]>([]);
const CartDispatchContext = createContext<Dispatch<Action>>(() => {});

function cartReducer(state: string[], action: Action) {
  return action.type === 'add' ? [...state, action.item] : state;
}

function CartProvider({ children }: { children: ReactNode }) {
  const [items, dispatch] = useReducer(cartReducer, []);
  return (
    <CartStateContext value={items}>
      <CartDispatchContext value={dispatch}>{children}</CartDispatchContext>
    </CartStateContext>
  );
}

const renders: Record<string, number> = {};
const track = (name: string) => { renders[name] = (renders[name] ?? 0) + 1; };

const CartCount = memo(function CartCount() {
  track('CartCount (reads state)');
  return <span>{useContext(CartStateContext).length} in cart</span>;
});
const AddButton = memo(function AddButton({ item }: { item: string }) {
  track('AddButton (reads dispatch only)');
  const dispatch = useContext(CartDispatchContext);
  return <button onClick={() => dispatch({ type: 'add', item })}>add {item}</button>;
});

render(
  <CartProvider>
    <CartCount />
    <AddButton item="pen" />
  </CartProvider>,
);
fireEvent.click(screen.getByText('add pen'));
fireEvent.click(screen.getByText('add pen'));
fireEvent.click(screen.getByText('add pen'));
console.log(screen.getByText(/in cart/).textContent, renders);
```

```output
3 in cart { 'CartCount (reads state)': 4, 'AddButton (reads dispatch only)': 1 }
```

`AddButton` sirf mount pe render hua; 3 adds ke baad bhi nahi, kyunki uska context (dispatch) kabhi nahi badla. Dhyaan do ki `CartProvider` ne `children` liye (structural fix #2), toh provider ke render se children apne aap render nahi hote; sirf context consumers hote hain.

### Problem 3: context mein selectors nahi hain

Context poori value deta hai; "sirf `user.name` badle tab render karo" bolne ka tareeka nahi. Badi, baar-baar badalti state (filters, editor state, live data) ke liye **external store with selectors** use karo: Zustand, Redux (`useSelector`), ya khud `useSyncExternalStore` ([react-03](#/topic/react-03)). Selector ka result `Object.is` se compare hota hai, aur component sirf tab render hota hai jab **uska slice** badle:

```tsx run dom
import { create } from 'zustand';
import { render, act } from '@testing-library/react';

type State = { count: number; userName: string; increment: () => void; rename: (n: string) => void };
const useAppStore = create<State>()(set => ({
  count: 0,
  userName: 'guest',
  increment: () => set(s => ({ count: s.count + 1 })),
  rename: userName => set({ userName }),
}));

const renders: Record<string, number> = {};
const track = (name: string) => { renders[name] = (renders[name] ?? 0) + 1; };

function Counter() {
  track('Counter');
  const count = useAppStore(s => s.count);              // subscribes to ONE field
  return <span>{count}</span>;
}
function Avatar() {
  track('Avatar');
  const name = useAppStore(s => s.userName);
  return <span>{name}</span>;
}

render(<><Counter /><Avatar /></>);
act(() => useAppStore.getState().increment());
act(() => useAppStore.getState().increment());
act(() => useAppStore.getState().rename('asha'));
console.log(renders);
```

```output
{ Counter: 3, Avatar: 2 }
```

Do increments pe sirf `Counter`, rename pe sirf `Avatar`. Context ke saath dono har baar render hote. Zustand v5 mein selector se **naya object** return mat karo (`s => ({ a: s.a, b: s.b })`): har baar naya reference matlab infinite loop ya har baar render; `useShallow` use karo. Detail [react-06](#/topic/react-06) mein.

| Context theek hai | Store (selectors) behtar hai |
|---|---|
| Kam badalne wali values: theme, locale, auth user, feature flags | Baar-baar badalne wali state: form/editor state, filters, live prices |
| Dependency injection jaisa use: services, config (Spring ke DI jaisa) | Bahut saare consumers jo alag-alag slices padhte hain |

## Badi lists: virtualization aur pagination

10,000 rows render karna slow hai chahe har row memo ho: 10,000 DOM nodes banana, layout aur memory, sab mehenga. Solution: **virtualization (windowing)**: sirf woh rows render karo jo viewport mein dikh rahi hain (plus thoda "overscan"), aur baaki ki jagah ek lamba khaali container, taaki scrollbar sahi dikhe. Core math chhota sa hai:

```tsx run dom
import { useState } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';

type Props = { items: string[]; rowHeight: number; height: number; overscan?: number };

function VirtualList({ items, rowHeight, height, overscan = 3 }: Props) {
  const [scrollTop, setScrollTop] = useState(0);
  const first = Math.max(0, Math.floor(scrollTop / rowHeight) - overscan);
  const last = Math.min(items.length, Math.ceil((scrollTop + height) / rowHeight) + overscan);
  return (
    <div data-testid="viewport" style={{ height, overflowY: 'auto' }} onScroll={e => setScrollTop(e.currentTarget.scrollTop)}>
      {/* one tall spacer keeps the scrollbar the size of the full list */}
      <div style={{ height: items.length * rowHeight, position: 'relative' }}>
        {items.slice(first, last).map((item, i) => (
          <div key={first + i} role="row" style={{ position: 'absolute', top: (first + i) * rowHeight, height: rowHeight }}>
            {item}
          </div>
        ))}
      </div>
    </div>
  );
}

const items = Array.from({ length: 10_000 }, (_, i) => `order #${i}`);
render(<VirtualList items={items} rowHeight={40} height={400} />);
const rows = () => screen.getAllByRole('row');
console.log(`top   : ${rows().length} rows in the DOM, ${rows()[0].textContent} .. ${rows().at(-1)!.textContent}`);

const viewport = screen.getByTestId('viewport');
viewport.scrollTop = 200_000;                        // jsdom has no layout, so we set it by hand
fireEvent.scroll(viewport);
console.log(`scroll: ${rows().length} rows in the DOM, ${rows()[0].textContent} .. ${rows().at(-1)!.textContent}`);
```

```output
top   : 13 rows in the DOM, order #0 .. order #12
scroll: 16 rows in the DOM, order #4997 .. order #5012
```

10,000 orders, DOM mein kabhi ~13–16 rows. Production mein ye haath se nahi likhte: **TanStack Virtual** (`useVirtualizer`, headless, variable heights, horizontal/grid) ya **react-window** (`FixedSizeList` jaise components). Inke saath dhyaan ki baatein: variable row height ka measurement, sticky headers, Ctrl+F browser search sirf rendered rows dhundh payega, aur accessibility (screen reader ko total count `aria-rowcount` se batao).

Doosre options:

- **Pagination / "Load more" / infinite scroll**: data hi kam laao. Server pe bhi kaam bachta hai. TanStack Query ka `useInfiniteQuery` + IntersectionObserver sentinel ([react-03](#/topic/react-03) `useInView`).
- **CSS `content-visibility: auto`**: browser off-screen sections ka layout/paint skip karta hai; React render phir bhi hota hai, par lambi static pages ke liye sasta win.
- **Stable keys** (ID, index nahi) taaki React rows ko reuse kare aur state galat row pe na chipke ([react-01](#/topic/react-01)).

## Concurrent features: `useTransition` aur `useDeferredValue`

Memo render ko **kam** karta hai. Concurrent features render ko **interruptible** banate hain: React urgent updates (typing, click ka feedback) ko pehle karta hai aur heavy update ko background mein, jise naya input aane pe beech mein chhoda ja sakta hai. Debounce ki tarah fixed delay nahi: fast machine pe turant, slow pe jab time mile.

### `useDeferredValue`: value ka "pichhe chalne wala" version

```tsx run dom
import { memo, useDeferredValue, useState } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';

const log: string[] = [];

// memo matters: without it, SlowResults would ALSO re-render in the urgent pass
const SlowResults = memo(function SlowResults({ query }: { query: string }) {
  log.push(`    SlowResults("${query}")`);
  return <ul><li>results for {query || 'everything'}</li></ul>;
});

function Search() {
  const [query, setQuery] = useState('');
  const deferredQuery = useDeferredValue(query);
  const isStale = query !== deferredQuery;
  log.push(`  render: query="${query}" deferred="${deferredQuery}"${isStale ? ' (stale, dim the list)' : ''}`);
  return (
    <>
      <input aria-label="q" value={query} onChange={e => setQuery(e.target.value)} />
      <div style={{ opacity: isStale ? 0.5 : 1 }}>
        <SlowResults query={deferredQuery} />
      </div>
    </>
  );
}

render(<Search />);
log.push('type "a":');
fireEvent.change(screen.getByLabelText('q'), { target: { value: 'a' } });
console.log(log.join('\n'));
```

```output
  render: query="" deferred=""
    SlowResults("")
type "a":
  render: query="a" deferred="" (stale, dim the list)
  render: query="a" deferred="a"
    SlowResults("a")
```

Ek keystroke, do renders:

1. **Urgent render**: `query` naya, `deferredQuery` purana. Input turant update, aur kyunki `SlowResults` memo hai aur uska prop (purana deferred) same hai, woh skip hua. User ko typing mein lag nahi.
2. **Background render**: `deferredQuery` bhi naya, ab `SlowResults` render hua. Agar is beech user ne aur type kiya, toh React ye render beech mein chhod ke naye value se dobara shuru karta. (Test mein `act` sab flush kar deta hai toh dono renders turant dikhte hain; asli browser mein doosra render interruptible hai.)

`isStale` se purani list ko dim karo, taaki user ko pata chale naye results aa rahe hain.

### `useTransition`: update ko non-urgent mark karo

Jab setter tumhare control mein ho (tab switch, filter apply), `startTransition` mein lapeto:

```tsx run dom
import { useState, useTransition } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';

const log: string[] = [];

function Tabs() {
  const [tab, setTab] = useState('home');
  const [isPending, startTransition] = useTransition();
  log.push(`  render: tab=${tab} isPending=${isPending}`);
  return (
    <>
      <button onClick={() => startTransition(() => setTab('reports'))}>reports</button>
      <section>{tab === 'reports' ? 'heavy reports page' : 'home page'}</section>
    </>
  );
}

render(<Tabs />);
log.push('click "reports":');
fireEvent.click(screen.getByText('reports'));
console.log(log.join('\n'));
```

```output
  render: tab=home isPending=false
click "reports":
  render: tab=home isPending=true
  render: tab=reports isPending=false
```

Click pe pehle ek urgent render aaya jisme `isPending = true` aur purana tab abhi bhi dikh raha hai (spinner dikhao, purana content mat hatao). Phir transition render naye tab ke saath. Fayde: heavy page render ke beech user doosra tab click kare toh React purana kaam chhod deta hai; aur Suspense ke saath transition purana UI dikhata rehta hai, fallback se nahi badalta ([react-05](#/topic/react-05)). React 19 mein `startTransition` async function bhi le sakta hai (Actions, [react-08](#/topic/react-08)).

| | `useTransition` | `useDeferredValue` |
|---|---|---|
| Kya wrap hota hai | State **update** (setter call) | Ek **value** |
| Kab | Setter tumhare haath mein hai | Value prop se aa rahi hai, ya setter library ke andar hai |
| Pending signal | `isPending` | `value !== deferredValue` |
| Dhyaan | Controlled input ka setter transition mein mat daalo (typing atkegi) | Slow child ko `memo` karo, warna urgent pass mein bhi render hoga |

::: note
Ye tools slow code ko **fast nahi** banate; bas usse UI block nahi hone dete. Agar ek render 500 ms ka hai toh use theek karo (memo, virtualization, kam kaam). Aur ye sirf React rendering ke liye hain: ek 500 ms ka sync loop (`JSON.parse` of a huge file) transition mein bhi main thread block karega; uske liye Web Worker.
:::

## Code splitting, bundle size aur Core Web Vitals

Rendering ke alawa, bahut saari "React app slow hai" complaints asal mein **JS bahut zyada** ki hoti hain: download, parse, execute, hydrate. Metrics [js-11](#/topic/js-11) mein detail se hain; React ke angle se:

| Metric | Kya naapta hai | React/Next.js side ke fixes |
|---|---|---|
| **LCP** (Largest Contentful Paint) | Sabse bada content kab dikha | Server rendering/streaming; LCP image ko lazy mat karo, use priority/preload do; fonts `next/font` se (self-hosted, layout shift kam); critical path pe kam JS |
| **INP** (Interaction to Next Paint) | Click/keypress ke baad agla paint kitni der mein | Lambe renders todo: state neeche, memo, virtualization, `useTransition`; kam hydration (Server Components, [react-10](#/topic/react-10)); heavy kaam Worker mein |
| **CLS** (Cumulative Layout Shift) | Content kitna khiska | Images/ads ko width/height ya aspect-ratio do (`next/image` deta hai); skeletons ka size final content jaisa; fonts ka fallback match |

Bundle chhota karne ke tareeke:

- **Code splitting**: route-level splitting Next.js khud karta hai (har route ka alag chunk). Component-level ke liye `React.lazy` + `Suspense` ya `next/dynamic`: modal, chart, rich-text editor jaisi heavy cheezein tabhi load hon jab chahiye ([react-05](#/topic/react-05)).
- **Measure**: Next.js 16.5 mein `next build --analyze` (bundle analyzer), ya `source-map-explorer`. Dekho kaunsa package sabse bada hai.
- **Heavy libraries badlo**: poora `lodash` import karne ki jagah specific functions ya native JS; `moment` ki jagah `date-fns` ya `Intl`; icons ka poora set nahi, sirf jo chahiye.
- **Barrel files** (`index.ts` jo sab re-export kare) kabhi-kabhi tree-shaking bigaadte hain; direct imports.
- **Server Components** ka code client bundle mein jaata hi nahi; data formatting, markdown parsing jaisi cheezein server pe rakho ([react-10](#/topic/react-10)).

### Layout thrashing se bacho

Browser layout (positions, sizes) lazily calculate karta hai. Agar tum ek loop mein **padhte** (`offsetHeight`) aur **likhte** (`style.height = ...`) ho, toh har read pe browser ko poora layout dobara karna padta hai ("forced synchronous layout"). React components mein ye aksar `useLayoutEffect` mein measurement ke time hota hai:

```tsx
import { useLayoutEffect, useRef } from 'react';

export function EqualHeightCards({ texts }: { texts: string[] }) {
  const listRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const cards = Array.from(listRef.current?.children ?? []) as HTMLElement[];
    // BAD (thrashing): read, write, read, write ... forces a layout on every read
    //   cards.forEach(c => { c.style.height = 'auto'; c.style.height = c.offsetHeight + 'px'; });

    // GOOD: all writes, then all reads (one layout), then all writes
    cards.forEach(c => { c.style.height = 'auto'; });
    const tallest = Math.max(...cards.map(c => c.offsetHeight));
    cards.forEach(c => { c.style.height = `${tallest}px`; });
  }, [texts]);
  return <div ref={listRef}>{texts.map(t => <article key={t}>{t}</article>)}</div>;
}
```

Rule: **saare reads pehle, saare writes baad mein**. Animations ke liye `transform`/`opacity` (layout trigger nahi karte), aur resize/scroll handlers ko `requestAnimationFrame` se throttle karo ([js-10](#/topic/js-10), [js-11](#/topic/js-11) rendering pipeline). `useLayoutEffect` paint se pehle synchronously chalta hai, toh usme sirf woh kaam jo paint se pehle zaroori ho (measure → position); baaki `useEffect` mein.

## React Compiler 1.0: memoization build time pe

Upar tumne dekha ki manual memoization kitna nazuk hai: ek inline object aur poori chain toot gayi. **React Compiler** (1.0 stable, October 2025) ye kaam build time pe khud karta hai. Ye ek Babel plugin hai (`babel-plugin-react-compiler`) jo tumhare components aur hooks ko analyze karke unme memoization daal deta hai: calculated values, callbacks, aur JSX elements tak. Tum plain code likhte ho, compiler use "jitna zaroori ho utna" memoize karta hai.

Manual memo se behtar kaise:

- **Fine-grained**: har value apni dependencies ke hisaab se alag cache hoti hai, poore component ka ek `useMemo` nahi.
- **Conditional code ke baad bhi**: compiler early return ke baad bhi memoize kar sakta hai; `useMemo` hook hai toh wahan call hi nahi kar sakte.
- **JSX ko bhi cache karta hai**: same element reference wapas mile toh React child ko skip karta hai, **bina `memo` wrapper** ke (wahi "same element bailout" jo `children` pattern mein dekha).
- Deps galat hone ka sawaal hi nahi: compiler data flow se khud nikalta hai.

### Compiler tumhare code ke saath kya karta hai (ek model)

Input: ek normal component, koi `useMemo`/`useCallback`/`memo` nahi:

```tsx
import { useState } from 'react';

type Product = { id: number; category: string; name: string };

function RelatedList({ items, onSelect }: { items: Product[]; onSelect: (id: number) => void }) {
  return <ul>{items.map(p => <li key={p.id} onClick={() => onSelect(p.id)}>{p.name}</li>)}</ul>;
}

export function ProductPage({ products, productId }: { products: Product[]; productId: number }) {
  const [qty, setQty] = useState(1);
  const product = products.find(p => p.id === productId);
  const related = products.filter(p => p.category === product?.category && p.id !== productId);
  return (
    <>
      <button onClick={() => setQty(q => q + 1)}>qty {qty}</button>
      <RelatedList items={related} onSelect={id => console.log('open', id)} />
    </>
  );
}
```

Compiler ka asli output `react/compiler-runtime` ke ek cache hook (`c`) se ek array leta hai aur har value ko "deps badle toh dobara banao, warna cache se lo" pattern mein badal deta hai. Neeche **haath se likha model** hai (asli output nahi, par shape wahi hai), aur demo jo dikhata hai ki `RelatedList` ab **bina `memo` ke** skip hota hai:

```tsx run dom
import { useState } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';

type Product = { id: number; category: string; name: string };
let relatedRenders = 0;

function RelatedList({ items }: { items: Product[]; onSelect: (id: number) => void }) {
  relatedRenders++;                                   // NOT wrapped in memo
  return <ul>{items.map(p => <li key={p.id}>{p.name}</li>)}</ul>;
}

// What you write
function ProductPage({ products, productId }: { products: Product[]; productId: number }) {
  const [qty, setQty] = useState(1);
  const product = products.find(p => p.id === productId);
  const related = products.filter(p => p.category === product?.category && p.id !== productId);
  return (
    <>
      <button onClick={() => setQty(q => q + 1)}>qty {qty}</button>
      <RelatedList items={related} onSelect={id => console.log('open', id)} />
    </>
  );
}

// A MODEL of what the compiler roughly produces (the real one uses `c` from 'react/compiler-runtime')
const EMPTY = Symbol('empty');
function useMemoCache(size: number): unknown[] {
  const [cache] = useState(() => new Array<unknown>(size).fill(EMPTY));
  return cache;
}

function ProductPageCompiled({ products, productId }: { products: Product[]; productId: number }) {
  const $ = useMemoCache(7);
  const [qty, setQty] = useState(1);

  let related: Product[];
  if ($[0] !== products || $[1] !== productId) {      // recompute only when inputs change
    const product = products.find(p => p.id === productId);
    related = products.filter(p => p.category === product?.category && p.id !== productId);
    $[0] = products; $[1] = productId; $[2] = related;
  } else {
    related = $[2] as Product[];
  }

  let onSelect: (id: number) => void;                 // depends on nothing: created once
  if ($[3] === EMPTY) {
    onSelect = (id: number) => console.log('open', id);
    $[3] = onSelect;
  } else {
    onSelect = $[3] as (id: number) => void;
  }

  let list: React.ReactElement;                       // the JSX element itself is cached
  if ($[4] !== related || $[5] !== onSelect) {
    list = <RelatedList items={related} onSelect={onSelect} />;
    $[4] = related; $[5] = onSelect; $[6] = list;
  } else {
    list = $[6] as React.ReactElement;
  }

  return (
    <>
      <button onClick={() => setQty(q => q + 1)}>qty {qty}</button>
      {list}
    </>
  );
}

const catalog: Product[] = [
  { id: 1, category: 'pens', name: 'Blue pen' },
  { id: 2, category: 'pens', name: 'Red pen' },
  { id: 3, category: 'ink', name: 'Ink bottle' },
];
for (const [name, Page] of [['as written', ProductPage], ['compiled  ', ProductPageCompiled]] as const) {
  relatedRenders = 0;
  const { unmount } = render(<Page products={catalog} productId={1} />);
  for (let i = 0; i < 3; i++) fireEvent.click(screen.getByText(/qty/));
  console.log(`${name}: RelatedList rendered ${relatedRenders} times (mount + 3 qty clicks)`);
  unmount();
}
```

```output
as written: RelatedList rendered 4 times (mount + 3 qty clicks)
compiled  : RelatedList rendered 1 times (mount + 3 qty clicks)
```

Qty badalne pe compiled version mein `related` array aur `onSelect` function cache se aaye, toh `<RelatedList>` element bhi cache se aaya, aur React ne same element dekh ke us subtree ko skip kiya. Tumne ek bhi `useMemo`, `useCallback` ya `memo` nahi likha. (Demo mein `React.ReactElement` global `React` namespace se type hai; asli compiler output ko tum kabhi haath se nahi likhte, ye bas samajhne ke liye hai.)

### Compiler kya maangta hai

Compiler assume karta hai ki tumhara code **Rules of React** follow karta hai:

- Components aur hooks **pure** hain: same props/state → same output, render mein side effects nahi (render mein `fetch`, global variable mutate karna, `Math.random()` se output decide karna nahi).
- Props, state, aur hook se mili values ko **mutate nahi** karte (`props.items.push(x)` nahi).
- **Rules of hooks** (top level, sirf components/hooks se).
- Render ke dauraan **refs read/write nahi** (`ref.current` sirf effects/handlers mein).

Jab compiler ko koi component unsafe lagta hai toh woh use **skip** kar deta hai (bina memoization ke as-is chalata hai, kuch todta nahi). Isliye `eslint-plugin-react-hooks` ka `recommended` preset ab compiler-powered rules ke saath aata hai: woh batata hai kahan code rules tod raha hai (jaise `react-hooks/purity`, `react-hooks/refs`, `react-hooks/set-state-in-render`, `react-hooks/immutability`, `react-hooks/incompatible-library`), taaki tum fix kar sako.

Escape hatches:

- **`"use no memo"`**: function (ya file) ke top pe directive; compiler use skip karega. Temporary debugging ya kisi incompatible library ke saath kaam karne wale component ke liye.
- **`compilationMode: 'annotation'`**: sirf woh functions compile hon jinme `"use memo"` directive ho. Bade codebase mein dheere-dheere adopt karne ke liye.

### Setup

```ts
// next.config.ts
import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  reactCompiler: true,                 // stable since Next.js 16, NOT on by default
  // reactCompiler: { compilationMode: 'annotation' },   // opt in per function with "use memo"
};

export default nextConfig;
```

```tsx
// app/components/LegacyChart.tsx
'use client';

export function LegacyChart({ data }: { data: number[] }) {
  'use no memo';                       // the compiler skips this component
  return <canvas data-points={data.length} />;
}
```

Next.js ke bahar (Vite, etc.) Babel plugin `babel-plugin-react-compiler` lagate hain, aur React 17/18 apps `react-compiler-runtime` package ke saath bhi chala sakti hain. Compiler build time badhata hai (Babel pass), isliye Next.js apne heuristics se sirf relevant files pe chalata hai.

### Compiler ke baad bhi manual memo kab

React Compiler ke saath naye code mein `useMemo`/`useCallback`/`memo` ki zaroorat bahut kam hai, par zero nahi:

| Situation | Kyun |
|---|---|
| Effect deps pe **exact control** chahiye (effect sirf tab chale jab X badle) | Compiler memoization ek optimization hai; jahan identity **correctness** ke liye zaroori hai wahan explicit `useMemo`/`useCallback` rakho. Compiler existing manual memoization ko respect karta hai (`preserve-manual-memoization` lint) |
| Component compiler ne **skip** kiya (rules todta hai, ya `"use no memo"`) | Wahan koi auto-memo nahi; pehle code theek karo, ya manual memo |
| **Incompatible libraries** (jo mutable objects ya non-pure APIs dete hain) | Lint `incompatible-library` batata hai; un components mein manual control |
| Mehenga kaam jo **components ke beech** share ho | Compiler (aur `useMemo`) per component instance cache karta hai; shared cache ke liye module-level cache, TanStack Query, ya server caching |
| Kaam render ka hai hi nahi (10k rows ka DOM, 2 MB bundle, slow API) | Compiler render ko skip karta hai, DOM nodes/bundle/network kam nahi karta: virtualization, code splitting, caching chahiye |

Existing code mein jo `useMemo`/`useCallback` already hain unhe hatane ki jaldi mat karo; React docs bhi kehte hain unhe rehne do (hatane se compiled output badal sakta hai), aur naye code mein compiler pe bharosa karo.

## Symptom → fix: decision table

| Symptom (Profiler mein dikha) | Pehla fix | Agar woh kaafi na ho |
|---|---|---|
| Typing ke saath poora page render hota hai | State neeche le jao (input ki state input component mein) | `useDeferredValue` + slow hissa `memo` |
| Wrapper ki state (hover, scroll, open) pe andar ka heavy content render | Content `children` as props pass karo | `memo` heavy child pe |
| `memo` child phir bhi render hota hai | Profiler "why did this render": konsa prop badla? Inline object/array/function/children ko stable karo | React Compiler on karo |
| Context badalne pe bahut saare components render | Value `useMemo`; context split (state vs dispatch, concern-wise) | Store with selectors (Zustand/Redux) |
| Ek heavy calculation har render chalta hai | `useMemo` (agar ~1 ms+) | Calculation server pe, ya Worker mein |
| Badi list (1000+ rows) slow | Virtualization (TanStack Virtual / react-window) | Pagination / infinite scroll |
| Tab/filter switch pe UI freeze | `useTransition` | Heavy view ko lazy load + Suspense |
| Prop badalne pe effect se state reset karna (do renders) | `key` se remount | Derived value render mein calculate karo |
| Pehla load slow (LCP), bahut JS | Code splitting (`lazy`, `next/dynamic`), bundle analyze, Server Components | Images/fonts optimize, streaming |
| Click ke baad paint late (INP) | Lambe renders todo, transitions, kam hydration | Heavy JS Worker mein |
| Sirf dev mein double render/effect | Strict Mode hai, bug nahi | Production build pe naapo |

## Interview traps: "kya hoga?"

Pehle khud socho, phir answer padho.

### Trap 1: `memo` + `children`

```tsx run dom
import { memo, useState, type ReactNode } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';

let cardRenders = 0;
const Card = memo(function Card({ title, children }: { title: string; children: ReactNode }) {
  cardRenders++;
  return <section><h2>{title}</h2>{children}</section>;
});

function Page() {
  const [n, setN] = useState(0);
  return (
    <>
      <Card title="Summary"><p>static text</p></Card>
      <button onClick={() => setN(n + 1)}>{n}</button>
    </>
  );
}

render(<Page />);
fireEvent.click(screen.getByRole('button'));
fireEvent.click(screen.getByRole('button'));
console.log('Card renders:', cardRenders);
```

```output
Card renders: 3
```

**Answer: 3**, yaani `memo` ne kuch nahi bachaya. `title` same tha, par `children` (`<p>static text</p>`) har `Page` render mein **naya element object** hai, toh shallow compare fail. Fix: children ko stable karo (`const summaryBody = useMemo(() => <p>static text</p>, [])`, ya component ke bahar constant), structure badlo, ya React Compiler (woh JSX cache karta hai).

### Trap 2: `useCallback` bina `memo` child ke

```tsx run dom
import { useCallback, useState } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';

let rowRenders = 0;
function Row({ onSave }: { onSave: () => void }) {
  rowRenders++;
  return <button onClick={onSave}>save</button>;
}

function Form() {
  const [text, setText] = useState('');
  const onSave = useCallback(() => console.log('saving'), []);   // "for performance"
  return (
    <>
      <input aria-label="t" value={text} onChange={e => setText(e.target.value)} />
      <Row onSave={onSave} />
    </>
  );
}

render(<Form />);
for (const t of ['a', 'ab', 'abc']) fireEvent.change(screen.getByLabelText('t'), { target: { value: t } });
console.log('Row renders:', rowRenders);
```

```output
Row renders: 4
```

**Answer: 4.** `Row` `memo` nahi hai, toh parent ke har render pe render hoga; `onSave` stable hai ya nahi, koi farak nahi. `useCallback` yahan bas extra kaam hai. Ya toh `Row` ko `memo` karo (agar woh sach mein mehenga hai), ya `useCallback` hata do.

### Trap 3: object dependency wala effect

```tsx run dom
import { useEffect, useState } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';

let fetches = 0;
function Results({ category }: { category: string }) {
  const [n, setN] = useState(0);
  const filters = { category, inStock: true };       // a new object every render
  useEffect(() => {
    fetches++;                                         // imagine fetch('/api/search', filters)
  }, [filters]);
  return <button onClick={() => setN(n + 1)}>refresh view {n}</button>;
}

render(<Results category="pens" />);
fireEvent.click(screen.getByRole('button'));
fireEvent.click(screen.getByRole('button'));
console.log('fetches:', fetches);
```

```output
fetches: 3
```

**Answer: 3**, jabki `category` ek baar bhi nahi badli. Deps `Object.is` se compare hote hain aur `filters` har render naya object hai. Fix: primitives deps mein daalo (`[category]`) aur object effect ke **andar** banao, ya `useMemo(() => ({ category, inStock: true }), [category])`. Yahi bug custom hooks ke options object ke saath bhi hota hai ([react-03](#/topic/react-03)).

### Trap 4: custom compare ulta likha

```tsx run dom
import { memo, useState } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';

// The author thought "return true when it should re-render" (like shouldComponentUpdate)
const Price = memo(
  function Price({ amount }: { amount: number }) {
    return <p>Rs {amount}</p>;
  },
  (prev, next) => prev.amount !== next.amount,
);

function Cart() {
  const [amount, setAmount] = useState(100);
  return (
    <>
      <Price amount={amount} />
      <button onClick={() => setAmount(a => a + 50)}>add item</button>
    </>
  );
}

render(<Cart />);
fireEvent.click(screen.getByRole('button'));
fireEvent.click(screen.getByRole('button'));
console.log('state is 200, screen shows:', screen.getByRole('paragraph').textContent);
```

```output
state is 200, screen shows: Rs 100
```

**Answer: screen pe `Rs 100` atka rehta hai.** `memo` ka compare function **"kya props equal hain?"** poochhta hai: `true` = skip. Yahan amount badla toh function ne `true` diya → skip; same hota toh `false` → render. Bilkul ulta. Ye `shouldComponentUpdate` (class components) se confusion hai, jahan `true` ka matlab "render karo" tha. Isi liye custom compare kam se kam likho.

### Trap 5: same value set karna

```tsx run dom
import { useState } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';

let renders = 0;
let childRenders = 0;
function Child() {
  childRenders++;
  return null;
}
function Toggle() {
  renders++;
  const [on, setOn] = useState(false);
  return (
    <>
      <button onClick={() => setOn(false)}>{String(on)}</button>
      <Child />
    </>
  );
}

render(<Toggle />);
fireEvent.click(screen.getByRole('button'));        // false -> false
fireEvent.click(screen.getByRole('button'));
fireEvent.click(screen.getByRole('button'));
console.log('Toggle renders:', renders, '| Child renders:', childRenders);
```

```output
Toggle renders: 1 | Child renders: 1
```

**Answer:** state `false` thi aur `false` hi set hui, toh React `Object.is` se same dekh ke **bail out** karta hai: koi re-render nahi, na `Toggle` ka na `Child` ka. (Kuch cases mein React bail out se pehle component ko ek baar aur call kar sakta hai, par children tak nahi jaata aur commit nahi hota; ispe logic mat banao.) Objects ke saath ye kaam nahi karta: `setUser({ ...user })` hamesha naya reference hai, toh hamesha re-render.

### Trap 6: context consumer pe `memo`

```tsx run dom
import { createContext, memo, useContext, useState } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';

const ThemeContext = createContext('light');
let labelRenders = 0;

const Label = memo(function Label() {              // no props at all
  labelRenders++;
  return <span>{useContext(ThemeContext)}</span>;
});

function App() {
  const [theme, setTheme] = useState('light');
  return (
    <ThemeContext value={theme}>
      <Label />
      <button onClick={() => setTheme(t => (t === 'light' ? 'dark' : 'light'))}>toggle</button>
    </ThemeContext>
  );
}

render(<App />);
fireEvent.click(screen.getByRole('button'));
fireEvent.click(screen.getByRole('button'));
console.log('Label renders:', labelRenders, '| shows', screen.getByText(/light|dark/).textContent);
```

```output
Label renders: 3 | shows light
```

**Answer: 3.** `memo` sirf **props** compare karta hai. Context change ek alag trigger hai jo `memo` ko bypass karke seedha consumer ko render karta hai. Yahan woh sahi bhi hai (theme dikhana hai). Agar consumers zyada render ho rahe hain toh fix context ke side pe hai: value memoize, context split, ya selectors.

### Trap 7: `useMemo` jiske deps har render badalte hain

```tsx run dom
import { useMemo, useState } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';

let sorts = 0;
function Leaderboard({ scores }: { scores: number[] }) {
  const [n, setN] = useState(0);
  const options = { descending: true };                // new object every render
  const sorted = useMemo(() => {
    sorts++;
    return [...scores].sort((a, b) => (options.descending ? b - a : a - b));
  }, [scores, options]);
  return <button onClick={() => setN(n + 1)}>top: {sorted[0]} ({n})</button>;
}

const scores = [40, 90, 70];
render(<Leaderboard scores={scores} />);
fireEvent.click(screen.getByRole('button'));
fireEvent.click(screen.getByRole('button'));
console.log('sorted', sorts, 'times in 3 renders');
```

```output
sorted 3 times in 3 renders
```

**Answer: 3 baar**, `useMemo` bekaar. Ek bhi dep har render naya ho toh cache kabhi hit nahi hota, aur ab tum compare ka kharcha bhi de rahe ho. Fix: `options.descending` (primitive) ko deps mein daalo, ya `options` ko component ke bahar constant banao. Lint (`exhaustive-deps`) aise case mein warn karta hai ki ye object har render badalta hai.

### Trap 8: `useDeferredValue` aur un-memoized child

```tsx run dom
import { useDeferredValue, useState } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';

let slowRenders = 0;
function SlowList({ query }: { query: string }) {      // NOT memo
  slowRenders++;
  return <p>results for {query}</p>;
}

function Search() {
  const [query, setQuery] = useState('');
  const deferred = useDeferredValue(query);
  return (
    <>
      <input aria-label="q" value={query} onChange={e => setQuery(e.target.value)} />
      <SlowList query={deferred} />
    </>
  );
}

render(<Search />);
slowRenders = 0;
fireEvent.change(screen.getByLabelText('q'), { target: { value: 'pen' } });
console.log('SlowList renders for one keystroke:', slowRenders);
```

```output
SlowList renders for one keystroke: 2
```

**Answer: 2.** Urgent render mein `Search` render hua, toh uska child `SlowList` bhi render hua (purane `deferred` ke saath, bekaar kaam); phir background render mein naye value ke saath. `useDeferredValue` ka fayda tabhi milta hai jab slow child `memo` ho, taaki urgent pass mein woh skip ho jaaye (upar wale demo mein 1 tha). React docs bhi yahi pairing batate hain.

::: card
@q React component re-render kab hota hai?
@a Teen triggers: (1) uski apni state badli (setter, value alag), (2) parent re-render hua (default mein saare children render hote hain, props badle hon ya nahi), (3) jo context woh padhta hai uski value badli. "Props badle toh render" myth hai: props tabhi badalte hain jab parent render ho. Re-render ka matlab DOM update nahi; DOM sirf diff wale hisse pe badalta hai.
:::

::: card
@q Performance problem kaise investigate karoge?
@a Pehle measure: React DevTools Profiler (flamegraph, ranked, "why did this render"), highlight updates, Chrome Performance panel (React 19.2 ke Performance Tracks ke saath), real users ke liye Web Vitals. Production build pe naapo, dev build Strict Mode ki wajah se double render karta hai. Phir sabse sasta fix: structural (state neeche, children as props), phir memo, virtualization, transitions.
:::

::: card
@q `React.memo` kya karta hai aur kab kaam nahi karta?
@a Parent render hone pe props ko shallow compare (`Object.is` per prop) karta hai; sab same → render skip. Kaam nahi karta jab: inline object/array/function props (har render naya reference), `children` JSX pass ho, component ki apni state badle, ya uska context badle. Ye performance hint hai, guarantee nahi.
:::

::: card
@q `memo` ka custom compare function kaise kaam karta hai?
@a `memo(Comp, (prev, next) => boolean)`: `true` = props equal = render skip. `shouldComponentUpdate` ka ulta. Khatre: function props ignore kiye toh stale closures, deep compare khud mehenga, naya prop add karke compare update karna bhool gaye toh woh prop kabhi update nahi hoga. Behtar: props stable banao.
:::

::: card
@q `useMemo` kab use karna chahiye?
@a Do cases: (1) sach mein mehenga calculation (~1 ms+, slow device pe naapo) jo unrelated renders pe dobara chalta hai; (2) object/array ki identity stable rakhni hai kyunki woh `memo` child ya effect deps mein jaa raha hai. Ye optimization hai, semantic guarantee nahi: React cache phenk sakta hai, aur Strict Mode mein function do baar chalta hai.
:::

::: card
@q `useCallback` aur `useMemo` mein kya farak hai?
@a `useCallback(fn, deps)` = `useMemo(() => fn, deps)`. `useMemo` function call karke result cache karta hai; `useCallback` function ko hi cache karta hai (call nahi karta). Function banana sasta hai, toh `useCallback` ka fayda sirf stable reference hai: memo child ko prop, effect/memo deps, ya custom hook ka return.
:::

::: card
@q `useCallback` kab bekaar hai?
@a Jab function ek non-memo child ko jaa raha hai (child waise bhi render hoga), ya kisi deps mein nahi hai, ya DOM element (`<button onClick>`) ko jaa raha hai. Tab ye sirf extra kaam aur complexity hai. `memo` aur `useCallback`/`useMemo` jodi mein hi kaam karte hain.
:::

::: card
@q Memoization ki cost kya hai?
@a Har render pe deps array banana aur compare karna, memory mein purani values, code complexity (har jagah deps maintain), galat deps se stale closure bugs, aur jhoothi security: ek naya inline prop aur poori memo chain chupchaap toot jaati hai. Isliye measure karke, mehenge components pe hi.
:::

::: card
@q "Move state down" aur "lift content up" kya hain?
@a Memo se behtar structural fixes. Move state down: state ko us component mein le jao jo use karta hai, taaki re-render ka blast radius chhota ho (input ki state input component mein, page mein nahi). Lift content up: wrapper state rakhe par heavy content `children` prop se aaye; wrapper render ho toh `children` wahi purana element hai, React use skip kar deta hai.
:::

::: card
@q Context se performance problem kyun hoti hai aur fix kya hai?
@a Provider value badle (`Object.is`) toh har consumer render hota hai, `memo` bhi nahi rokta, aur context mein selectors nahi hain. Fixes: value `useMemo` karo (inline object nahi), context ko concern-wise todo, state aur dispatch alag contexts mein (dispatch stable hai), aur baar-baar badalne wali state ke liye selector wala store (Zustand, Redux, `useSyncExternalStore`).
:::

::: card
@q Virtualization kya hai aur kab chahiye?
@a Badi list (hazaaron rows) mein sirf visible rows (+ overscan) render karo, baaki jagah ek tall spacer se scrollbar sahi rakho. DOM nodes, layout aur memory kam. Libraries: TanStack Virtual (`useVirtualizer`), react-window. Trade-offs: variable heights measure karni padti hain, browser Ctrl+F sirf rendered rows dekhta hai, accessibility ke liye `aria-rowcount`. Alternatives: pagination, infinite scroll, `content-visibility: auto`.
:::

::: card
@q `useTransition` aur `useDeferredValue` mein farak?
@a Dono update ko non-urgent banate hain taaki urgent kaam (typing) pehle ho aur heavy render interruptible ho. `useTransition` setter call ko wrap karta hai (`startTransition(() => setTab(x))`) aur `isPending` deta hai. `useDeferredValue` ek value ka lagging copy deta hai, jab setter tumhare haath mein na ho. Deferred ke saath slow child `memo` hona chahiye. Ye slow code fast nahi karte, bas UI block nahi hone dete.
:::

::: card
@q Debounce aur `useDeferredValue` mein kya farak hai?
@a Debounce fixed delay ka wait karta hai (300 ms) aur tab tak kuch nahi karta, fast machine pe bhi. `useDeferredValue` mein koi fixed delay nahi: React turant background render shuru karta hai, aur naya input aaye toh use chhod deta hai; fast device pe almost instant. Network calls kam karne ke liye debounce abhi bhi sahi hai; rendering ke liye deferred value.
:::

::: card
@q React Compiler kya hai?
@a React Compiler 1.0 (stable, Oct 2025) ek build-time Babel plugin (`babel-plugin-react-compiler`) hai jo components aur hooks mein automatic, fine-grained memoization daalta hai: values, callbacks aur JSX elements cache hote hain, early return ke baad bhi. Tum plain code likhte ho; manual `useMemo`/`useCallback`/`memo` ki zaroorat bahut kam ho jaati hai. Next.js 16 mein `reactCompiler: true` (stable, default off).
:::

::: card
@q React Compiler kin rules pe depend karta hai, aur todne pe kya hota hai?
@a Rules of React: render pure ho, props/state/hook values mutate na ho, rules of hooks, render mein refs read/write na ho. Jo component rules todta hai, compiler use skip kar deta hai (as-is chalta hai, todta nahi). `eslint-plugin-react-hooks` ka recommended preset compiler-powered rules se ye violations batata hai. Escape hatch: `"use no memo"`; incremental adoption: `compilationMode: 'annotation'` + `"use memo"`.
:::

::: card
@q React Compiler ke baad bhi manual memoization kab chahiye?
@a Jab effect deps pe exact control chahiye (identity correctness ke liye zaroori), jahan compiler component skip kare (rules violation, incompatible library), mehenga kaam jo components ke beech share ho (alag cache chahiye), aur jab problem render ki hai hi nahi (bahut DOM nodes, bada bundle, slow network). Existing `useMemo`/`useCallback` ko rehne do.
:::

::: card
@q React se Core Web Vitals kaise improve karoge?
@a LCP: server rendering/streaming, LCP image ko priority, fonts `next/font`, critical path pe kam JS. INP: lambe renders todo (state neeche, memo, virtualization), `useTransition`, kam hydration (Server Components), heavy kaam Worker mein. CLS: images ko dimensions/aspect-ratio, skeleton ka size final jaisa. Bundle: code splitting (`lazy`, `next/dynamic`), analyzer, heavy libraries hatao.
:::

::: card
@q Layout thrashing kya hai?
@a Ek loop mein DOM se layout padhna (`offsetHeight`, `getBoundingClientRect`) aur likhna (`style.height`) mix karna; har read browser ko layout dobara karne pe majboor karta hai (forced synchronous layout). Fix: saare reads pehle, phir saare writes; animations mein `transform`/`opacity`; scroll/resize handlers rAF se throttle. React mein aksar `useLayoutEffect` measurements mein hota hai.
:::

::: card
@q Setter ko same value dene pe kya hota hai?
@a React naye aur purane state ko `Object.is` se compare karta hai; same ho toh bail out: children render nahi hote, commit nahi hota (kabhi-kabhi component function ek baar aur call ho sakta hai). Objects/arrays ke liye naya reference (`{...obj}`) hamesha "alag" hai, toh render hoga. Isliye state immutable update karo, par bina zaroorat naye objects mat banao.
:::

::: quiz
@q Parent re-render hua. Child ko koi props nahi milte aur woh `memo` nahi hai. Kya hoga?
@options
- Child render nahi hoga, props nahi badle
- Child render hoga, default mein parent ke saath saare children render hote hain
- Sirf pehli baar render hoga
- Child tabhi render hoga jab uska DOM badle
@answer 2
@explain Props badle ho ya nahi, parent render pe children by default render hote hain. Skip karwana ho toh `memo`, structural fixes ya React Compiler.
:::

::: quiz
@q `memo(Card)` ko `<Card title="x"><p>hi</p></Card>` diya. Parent ke har render pe?
@options
- Card skip hoga, title same hai
- Card sirf tab render hoga jab `<p>` ka text badle
- Error, memo children ke saath allowed nahi
- Card render hoga, kyunki `children` har render naya element object hai
@answer 4
@explain JSX element har render naya object hai, toh shallow compare fail. Children ko stable karo ya compiler use karo.
:::

::: quiz
@q `useCallback` kab sach mein fayda deta hai?
@options
- Jab function `memo` child ko prop mein jaaye ya kisi effect/memo ke deps mein ho
- Hamesha, function banana mehenga hai
- Jab function `<button onClick>` ko diya jaaye
- Jab function async ho
@answer 1
@explain `useCallback` sirf reference stable rakhta hai. Fayda tabhi jab koi us reference ki parwah kare: memo child ya deps.
:::

::: quiz
@q `memo(Comp, (prev, next) => prev.id !== next.id)` likha. `id` badalne pe kya hoga?
@options
- Render hoga
- Render skip hoga, kyunki compare `true` return karta hai jiska matlab "equal hai"
- Error aayega
- Har render hoga
@answer 2
@explain Compare function `true` = props equal = skip. Ye ulta likha hai; sahi hai `prev.id === next.id`.
:::

::: quiz
@q Provider `<Ctx value={{ user, logout }}>` inline object ke saath. Provider ka parent kisi aur wajah se render hua. Consumers?
@options
- Render nahi honge, user same hai
- Sirf memo consumers render honge
- Saare consumers render honge, value naya object hai
- Sirf pehla consumer render hoga
@answer 3
@explain Context `Object.is` se compare karta hai. Inline object har render naya, toh har consumer (memo wale bhi) render. Value ko `useMemo` karo.
:::

::: quiz
@q `useDeferredValue(query)` use kiya par slow child `memo` nahi hai. Ek keystroke pe slow child kitni baar render hoga?
@options
- 1
- 0
- 2: urgent render mein purani value se, phir background mein nayi se
- Har character pe 3
@answer 3
@explain Urgent pass mein parent render hua toh non-memo child bhi render hua. Isliye deferred value ke saath slow child ko `memo` karo.
:::

::: quiz
@q React Compiler ke baare mein kaunsa sahi hai?
@options
- Runtime pe har render ka profile karke memoize karta hai
- Sirf class components ke saath kaam karta hai
- Next.js 16 mein default on hai aur band nahi ho sakta
- Build time pe components/hooks mein memoization daalta hai, JSX elements bhi cache karta hai, aur rules todne wale components skip karta hai
@answer 4
@explain Compiler ek build-time Babel plugin hai. Next.js 16 mein `reactCompiler: true` se on hota hai (default off). `"use no memo"` se kisi component ko skip kar sakte ho.
:::

::: quiz
@q Typing pe poora dashboard re-render hota hai kyunki search input ki state `Dashboard` mein hai. Sabse sasta pehla fix?
@options
- Search ki state ek chhote `SearchBox` component mein le jaana (move state down)
- Har child ko `memo` mein lapetna
- Redux mein daalna
- Har handler ko `useCallback` karna
@answer 1
@explain Re-render state ke owner se neeche jaata hai. State ko usse use karne wale chhote component mein le jao: koi memo nahi chahiye.
:::

::: quiz
@q 10,000 rows ki table slow hai, har row `memo` hai. Next step?
@options
- Har cell ko bhi `memo` karo
- Virtualization: sirf visible rows render karo (TanStack Virtual / react-window), ya pagination
- `useCallback` har row handler pe
- Production build mein ye apne aap theek ho jaata hai
@answer 2
@explain Problem 10,000 DOM nodes aur unka layout/memory hai, render skip karna nahi. Windowing se DOM mein sirf ~visible rows rehti hain.
:::

::: quiz
@q `const opts = { desc: true }; useMemo(() => sort(list, opts), [list, opts])` component ke andar. Kya hoga?
@options
- Sort sirf `list` badalne pe chalega
- Sort kabhi nahi chalega
- Sort har render chalega, kyunki `opts` har render naya object hai
- TypeScript error
@answer 3
@explain Ek bhi dep har render naya ho toh `useMemo` ka cache kabhi hit nahi hota. Primitive (`opts.desc`) deps mein daalo ya `opts` ko component ke bahar le jao.
:::
