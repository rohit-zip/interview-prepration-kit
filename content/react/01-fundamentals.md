# React fundamentals: reconciliation & keys

Tum roz React likhte ho, Next.js mein components bante hain, state set hoti hai, screen badal jaati hai. Interview mein sawal "kaise likhte ho" nahi, "andar kya hota hai" pe aata hai: "JSX compile hoke kya banta hai?", "re-render kab hota hai, aur kya prop change se hota hai?", "index ko key banane mein kya dikkat hai?", "Fiber kya hai?", "`setCount(count + 1)` teen baar kiya toh count kitna badhega?". Is chapter mein hum React ka mental model neeche se banayenge: declarative UI aur `UI = f(state)`, elements vs components vs instances (JSX ko plain object bante dekhenge), render phase vs commit phase, re-render ke asli triggers (render counters ke saath), Fiber short mein, reconciliation ke heuristics, keys ki poori kahani (index-as-key bug chala ke dekhenge), state ka tree mein position se juda hona, batching, state snapshots, controlled vs uncontrolled inputs, lifting state up, ek toy virtual-DOM diff, aur "virtual DOM fast hai" wala myth. Browser ka rendering pipeline (layout, paint) [js-11](#/topic/js-11) mein hai, hooks ki depth [react-02](#/topic/react-02) mein, aur memoization [react-04](#/topic/react-04) mein.

Saare `tsx run dom` examples React 19.3 ke **development build** pe jsdom ke andar chalaye gaye hain (jaise `next dev`), React Testing Library ke saath. Jahan production build alag behave karta hai, wahan bataya hai.

## Declarative UI: `UI = f(state)`

Purane jQuery din yaad karo. Cart mein item add hua toh tum **steps** likhte the: badge ka text badlo, "empty" message chhupao, list mein ek `<li>` jodo, total update karo. Ye **imperative** style hai: "kaise" badalna hai, step by step. Har naye feature ke saath steps ke combinations badhte jaate hain, aur ek step bhoole toh UI aur data alag-alag kahani sunane lagte hain.

React ka funda ulta hai: tum batao ki **kisi bhi state ke liye UI kaisa dikhna chahiye**, aur React khud figure out kare ki DOM mein kya badalna hai. Component ek function hai: state aur props andar, UI ka description bahar.

```text
UI = f(state)

state: { items: [] }                 -> "Your cart is empty"
state: { items: [pen] }              -> "1 item: pen"
state: { items: [pen, book] }        -> "2 items: pen, book"
```

Spring MVC se aaye ho toh ye familiar hai: Thymeleaf template bhi `html = f(model)` hai. Controller model bharta hai, template poora page banata hai. Farak ye hai ki Thymeleaf har request pe **poora page** server pe banake bhejta hai, jabki React browser mein har state change pe `f` dobara chalata hai aur sirf **farak** DOM pe lagata hai. Same component ko alag state do, alag UI milega:

```tsx run
import { renderToString } from 'react-dom/server';

type Item = { id: number; name: string };

function Cart({ items }: { items: Item[] }) {
  if (items.length === 0) return <p>Your cart is empty</p>;
  return (
    <p>
      {items.length} item(s): {items.map(i => i.name).join(', ')}
    </p>
  );
}

console.log(renderToString(<Cart items={[]} />));
console.log(renderToString(<Cart items={[{ id: 1, name: 'pen' }]} />));
console.log(renderToString(<Cart items={[{ id: 1, name: 'pen' }, { id: 2, name: 'book' }]} />));
```

```output
<p>Your cart is empty</p>
<p>1<!-- --> item(s): <!-- -->pen</p>
<p>2<!-- --> item(s): <!-- -->pen, book</p>
```

(`<!-- -->` comments `renderToString` daalta hai taaki hydration ke time adjacent text nodes alag pehchane jaayein; isse ignore karo.)

Is model ke teen fayde interview mein bolne layak hain:

- **Predictable**: same state → same UI. Bug reproduce karna = state reproduce karna.
- **Composable**: chhote functions (components) se bade functions bante hain.
- **DOM ka kaam React ka**: tum "kya" batate ho, "kaise" React ke reconciler ka kaam hai. Isi kaam ko **reconciliation** kehte hain, jo is chapter ka core hai.

## Elements, components, instances

Teen shabd jo log mix karte hain. Interview mein inka saaf farak batana strong signal hai.

| Term | Kya hai | Example | Kaun banata hai |
|---|---|---|---|
| **Component** | Function (ya class) jo props leke elements return kare | `function Cart(props) {...}` | Tum |
| **Element** | Ek plain, immutable **object** jo batata hai "yahan kya dikhana hai" | `{ type: Cart, props: {...}, key: null }` | JSX / `jsx()` call |
| **Instance** | Tree mein us component ki zinda copy: state, hooks, effects yahan rehte hain. Function components mein ye ek **fiber** hai | React andar rakhta hai | React |

### JSX compile hoke kya banta hai

JSX koi HTML nahi, function call ka syntax sugar hai. React 17+ ka "automatic runtime" (Next.js, Vite, TypeScript `jsx: react-jsx` sab yahi use karte hain) ise aise compile karta hai:

```text
// You write:
<button className="primary" onClick={save}>Save</button>
<Cart items={items} key="c1" />

// The compiler emits (roughly):
import { jsx as _jsx } from 'react/jsx-runtime';
_jsx('button', { className: 'primary', onClick: save, children: 'Save' });
_jsx(Cart, { items: items }, 'c1');
```

Purana runtime `React.createElement(type, props, ...children)` tha, isiliye pehle har file mein `import React from 'react'` likhna padta tha. Ab compiler khud `react/jsx-runtime` import karta hai.

Ab dekho element asal mein kya hai:

```tsx run
import { jsx } from 'react/jsx-runtime';

function Cart({ count }: { count: number }) {
  return <p>{count} items</p>;
}

const a = <button className="primary">Save</button>;
const b = jsx('button', { className: 'primary', children: 'Save' });
const c = <Cart count={2} key="c1" />;

const show = (label: string, el: any) =>
  console.log(label, { type: typeof el.type === 'function' ? `[Function ${el.type.name}]` : el.type, props: el.props, key: el.key });

show('JSX   :', a);
show('jsx() :', b);
show('Cart  :', c);
console.log('$$typeof:', String((a as any).$$typeof));
console.log('frozen in dev?', Object.isFrozen(a), Object.isFrozen(a.props));
console.log('Cart called yet? No: element only describes it. Calling it now:', Cart({ count: 2 }).props);
```

```output
JSX   : {
  type: 'button',
  props: { className: 'primary', children: 'Save' },
  key: null
}
jsx() : {
  type: 'button',
  props: { className: 'primary', children: 'Save' },
  key: null
}
Cart  : { type: '[Function Cart]', props: { count: 2 }, key: 'c1' }
$$typeof: Symbol(react.transitional.element)
frozen in dev? true true
Cart called yet? No: element only describes it. Calling it now: { children: [ 2, ' items' ] }
```

Notice karo:

- Element ek **plain object** hai: `type` (string = DOM tag, function = component), `props` (children bhi props ka hissa), `key`. Koi DOM node nahi, koi state nahi.
- `key` props mein **nahi** jaata; woh element ka alag field hai (React use khud ke liye rakhta hai).
- `$$typeof` ek `Symbol` hai. Ye XSS se bachata hai: JSON mein Symbol nahi aa sakta, toh server se aaya koi fake `{type, props}` object React element ki tarah render nahi hoga.
- Dev build element ko `Object.freeze` karta hai (production mein ye check nahi hota, par rule same hai: elements immutable hain). UI badalna hai toh naya element banao, purana mat chhedo.
- `<Cart />` likhne se `Cart` **call nahi hota**. Element sirf description hai; React jab render karega tab function chalega. Isi wajah se component ko khud `Cart(props)` call karna galat hai (Trap 6).

::: interview
"Element vs component?" Component ek blueprint (function) hai; element ek chhota immutable object hai jo kehta hai "is jagah `type` ko in `props` ke saath render karo". Render ka output elements ka tree hai. Instance (fiber) React ke andar rehta hai aur wahi state aur hooks hold karta hai, isliye same element type same position pe ho toh state bachi rehti hai.
:::

## Render phase vs commit phase

"Render" shabd React mein confusing hai, kyunki roz-marra mein iska matlab "screen pe dikhana" hai. React mein **render = tumhare component function ko call karna** aur naya element tree banana. Screen tab badalti hai jab **commit** hota hai.

```mermaid
flowchart LR
  T["Trigger: setState, parent render, context"] --> R["Render phase: call components, diff"]
  R --> C["Commit phase: apply DOM changes, run layout effects"]
  C --> P["Browser paints, then passive effects run"]
```

| | Render phase | Commit phase |
|---|---|---|
| Kya hota hai | Components call hote hain, naya tree banta hai, purane se compare (reconciliation) | Calculated DOM changes apply, refs set, `useLayoutEffect` chalte hain |
| DOM touch? | Nahi | Haan |
| Pure hona chahiye? | **Haan**: same input → same output, koi side effect nahi | Side effects yahin (aur effects mein) |
| Interrupt ho sakta hai? | Haan, concurrent rendering mein (transitions) | Nahi, ek baar mein sync |
| Kitni baar chal sakta hai? | Ek se zyada baar bhi (StrictMode, discarded work) | Ek baar per update |

Sabse important consequence: **re-render ka matlab DOM update nahi**. Component chal gaya aur output same aaya toh commit mein DOM ko kuch nahi karna padta. Ye dekhne ke liye ek `MutationObserver` lagate hain jo DOM ke har change ko ginta hai:

```tsx run dom
import { useState } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';

let renders = 0;
function Parity() {
  renders++;
  const [n, setN] = useState(0);
  return (
    <div>
      <button onClick={() => setN(n + 2)}>add 2</button>
      <p>{n % 2 === 0 ? 'even' : 'odd'}</p>
    </div>
  );
}

const { container } = render(<Parity />);
const observer = new MutationObserver(() => {});
observer.observe(container, { subtree: true, childList: true, characterData: true, attributes: true });

for (let i = 1; i <= 3; i++) {
  fireEvent.click(screen.getByText('add 2'));
  const mutations = observer.takeRecords().length;
  console.log(`click ${i}: renders=${renders}, DOM mutations=${mutations}, text=${screen.getByRole('paragraph').textContent}`);
}
```

```output
click 1: renders=2, DOM mutations=0, text=even
click 2: renders=3, DOM mutations=0, text=even
click 3: renders=4, DOM mutations=0, text=even
```

Har click pe component render hua (state badli: 2, 4, 6), par output hamesha `even` tha, toh commit ne DOM ko chhua tak nahi. React ne naye aur purane tree ko compare karke dekha ki koi farak nahi. Browser ka layout/paint wala mehnga kaam [js-11](#/topic/js-11) mein dekha tha; React ka poora game wahi kaam kam karne ka hai.

### Render pure kyun hona chahiye

React render ko kabhi bhi, kitni bhi baar chala sakta hai: concurrent rendering mein aadha kaam phenk ke dobara shuru kar sakta hai, aur dev mein `<StrictMode>` jaan-boojh ke **har component do baar render karta hai** taaki impure code pakda jaaye. Render ke andar global variable badalna, API call, DOM chhedna, `Math.random()` se key banana sab impure hai.

```tsx run dom
import { StrictMode, useState } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';

const guests: string[] = [];          // module-level, outside React
let calls = 0;

function GuestList({ name }: { name: string }) {
  calls++;
  guests.push(name);                   // BAD: side effect during render
  return <p>{guests.length} guests</p>;
}

render(<StrictMode><GuestList name="Asha" /></StrictMode>);
console.log('calls:', calls, '| screen says:', screen.getByRole('paragraph').textContent, '| guests:', guests);
```

```output
calls: 2 | screen says: 2 guests | guests: [ 'Asha', 'Asha' ]
```

Ek hi `<GuestList>` tha, par StrictMode ne render do baar chalaya, aur impure code ne "2 guests" dikha diya. Production mein StrictMode double-render nahi karta, toh ye bug dev mein dikhta hai aur prod mein chhup jaata, par concurrent rendering mein wahi bug kabhi bhi aa sakta hai. Fix: render mein sirf calculate karo, side effects event handlers ya effects mein ([react-02](#/topic/react-02)).

::: tip
Rule of thumb: render ke andar sirf woh cheezein jo tum ek pure function mein karte: props/state padho, calculate karo, JSX return karo. Local variables banana aur unhe mutate karna theek hai (woh har render naye bante hain). Jo cheez render ke **bahar** exist karti hai (module variable, DOM, network, `localStorage`), use render mein mat chhedo.
:::

## Re-render kab hota hai

Interview ka favourite sawal: "component re-render kab hota hai?". Sahi jawab teen triggers hain, aur ek common galat jawab hai.

| Trigger | Re-render? | Note |
|---|---|---|
| Component ka apna state set hua (`setState`, `dispatch`) aur value badli | Haan | `Object.is` se same value ho toh React bail out karta hai ([react-02](#/topic/react-02)) |
| Parent re-render hua | **Haan**, saare children, chahe props same hon | Jab tak child `memo` na ho ([react-04](#/topic/react-04)) |
| Jo context woh `useContext`/`use` se padhta hai, uski value badli | Haan | `memo` bhi isse nahi rokta |
| "Props badle" | Khud se kabhi nahi | Props sirf parent ke render se aate hain. Parent render hua tabhi naye props aaye |
| Prop object ko mutate kiya, ref badla, plain variable badla | **Nahi** | React ko pata hi nahi chalta |

"Prop change pe re-render hota hai" aadha sach hai. Props tab badalte hain jab parent re-render hota hai, aur parent re-render hone pe child **waise bhi** re-render hota hai, props badle ho ya nahi. Ek render counter se dekho:

```tsx run dom
import { memo, useState } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';

const log: string[] = [];

function Label({ text }: { text: string }) {
  log.push(`Label(${text})`);
  return <span>{text}</span>;
}
const MemoLabel = memo(Label);

function Parent() {
  const [n, setN] = useState(0);
  log.push(`Parent(n=${n})`);
  return (
    <div>
      <button onClick={() => setN(n + 1)}>clicked {n}</button>
      <Label text="plain" />
      <MemoLabel text="memo" />
    </div>
  );
}

render(<Parent />);
console.log('mount :', log.join(', '));
log.length = 0;
fireEvent.click(screen.getByRole('button'));
console.log('click :', log.join(', '));
```

```output
mount : Parent(n=0), Label(plain), Label(memo)
click : Parent(n=1), Label(plain)
```

Click pe `Parent` ka state badla, `Label` ke props bilkul same the (`text="plain"`), phir bhi woh re-render hua. `memo` wale ne props shallow-compare karke skip kar diya. Iska matlab ye nahi ki har jagah `memo` lagao: re-render aam taur pe sasta hai (upar dekha, DOM chhua bhi nahi jaata). Kab lagana hai, [react-04](#/topic/react-04) mein.

Ab ulta case: prop object ko mutate karo, par koi state set mat karo.

```tsx run dom
import { useState } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';

const settings = { theme: 'light' };      // a plain object, outside React state
let bannerRenders = 0;

function Banner({ config }: { config: { theme: string } }) {
  bannerRenders++;
  return <p>theme: {config.theme}</p>;
}

function App() {
  const [, setTick] = useState(0);
  return (
    <div>
      <Banner config={settings} />
      <button onClick={() => setTick(t => t + 1)}>re-render App</button>
    </div>
  );
}

render(<App />);
settings.theme = 'dark';                  // mutation: React is not told
console.log('after mutation :', screen.getByRole('paragraph').textContent, '| renders:', bannerRenders);
fireEvent.click(screen.getByRole('button'));
console.log('after re-render:', screen.getByRole('paragraph').textContent, '| renders:', bannerRenders);
```

```output
after mutation : theme: light | renders: 1
after re-render: theme: dark | renders: 2
```

Mutation ke baad screen purana `light` dikhati rahi, kyunki React ko kisi ne bataya hi nahi. Jab kisi aur wajah se `App` re-render hua tab achanak `dark` aa gaya. Ye "kabhi kabhi update hota hai" wale bugs ki jad hai. React mein change ka signal sirf `setState` (ya store subscription, context) hai.

Teesra trigger, context. `memo` wala component bhi context badalne pe re-render hota hai:

```tsx run dom
import { createContext, memo, useContext, useState } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';

const log: string[] = [];
const ThemeContext = createContext('light');

const ThemedText = memo(function ThemedText() {
  const theme = useContext(ThemeContext);
  log.push(`ThemedText(${theme})`);
  return <p>{theme}</p>;
});

const Layout = memo(function Layout() {   // no props, memo: skipped on parent render
  log.push('Layout');
  return <ThemedText />;
});

function App() {
  const [theme, setTheme] = useState('light');
  log.push('App');
  return (
    <ThemeContext value={theme}>
      <button onClick={() => setTheme(t => (t === 'light' ? 'dark' : 'light'))}>toggle</button>
      <Layout />
    </ThemeContext>
  );
}

render(<App />);
log.length = 0;
fireEvent.click(screen.getByRole('button'));
console.log(log.join(' -> '), '| screen:', screen.getByRole('paragraph').textContent);
```

```output
App -> ThemedText(dark) | screen: dark
```

`Layout` skip hua (memo, props same), par `ThemedText` phir bhi re-render hua kyunki usne context padha tha aur value badli. React 19 mein `<ThemeContext value>` seedha provider hai (`<ThemeContext.Provider>` ab bhi chalta hai). Context ki puri kahani aur performance traps [react-06](#/topic/react-06) mein. Java analogy: context Spring ke DI jaisa lagta hai (upar se value "inject"), par farak ye hai ki value badalne pe saare consumers re-render hote hain.

## Fiber, short mein

React 16 mein reconciler dobara likha gaya, naam **Fiber**. Interview mein ek-do minute ka jawab kaafi hai, depth ki zaroorat nahi. Safe claims:

- **Fiber ek JS object hai**, tree mein har component/element ke liye ek. Isme hota hai: `type`, `key`, `child` / `sibling` / `return` pointers (tree ek linked structure hai), pending aur memoized props, `memoizedState` (function components mein hooks ki linked list, [react-02](#/topic/react-02)), effect flags, aur `alternate`.
- **Unit of work**: React render ko ek fiber = ek unit mein todta hai. Purana reconciler (stack reconciler) recursion se poora tree ek saans mein process karta tha; beech mein ruk nahi sakta tha. Fiber ke saath React loop mein ek-ek unit karta hai aur zaroorat ho toh **ruk ke browser ko control wapas** de sakta hai.
- **Interruptible rendering**: concurrent features (`startTransition`, `useDeferredValue`, Suspense) ke saath render phase pause, resume, ya phenk ke dobara shuru ho sakta hai, agar beech mein zyada urgent update (jaise typing) aa jaaye. Commit phase hamesha sync aur poora hota hai, isliye user kabhi aadha-adhura UI nahi dekhta.
- **Priorities (lanes)**: har update ko ek priority milti hai. React andar ise "lanes" (bitmask) se track karta hai: click/typing jaise discrete events sabse urgent, transitions kam urgent. High level pe itna bolna kaafi hai.
- **Double buffering**: React ke paas do trees hote hain: **current** (jo screen pe hai) aur **work-in-progress** (jo ban raha hai). Har fiber ka `alternate` doosre tree mein uska jodidaar hai. Commit pe React bas pointer swap karta hai: work-in-progress naya current ban jaata hai. Games mein double buffering yahi hai: next frame peeche banao, ready ho toh swap karo.

Ek **model** (asli React code nahi) jo dikhata hai ki unit-of-work loop kaise ruk sakta hai aur urgent kaam beech mein aa sakta hai:

```js run
// A MODEL of an interruptible work loop, not React's real code.
// Each "unit" is one fiber's render work. The loop yields when its time slice is used up.
function makeWork(name, units) {
  return { name, queue: Array.from({ length: units }, (_, i) => `${name}#${i + 1}`) };
}

const log = [];
let current = makeWork('transition: filter 5 rows', 5);
let urgent = null;
let slice = 0;

function workLoop(budget) {
  slice++;
  let done = 0;
  while (current.queue.length && done < budget) {
    log.push(`slice ${slice}: render ${current.queue.shift()}`);
    done++;
  }
  if (current.queue.length) log.push(`slice ${slice}: yield to the browser (work left: ${current.queue.length})`);
  else log.push(`slice ${slice}: COMMIT "${current.name}" in one go`);
}

workLoop(2);                                       // starts the low-priority render
urgent = makeWork('urgent: keystroke', 1);         // the user types meanwhile
log.push('-- keystroke arrives: drop the unfinished transition, do the urgent work first --');
const interrupted = current.name;
current = urgent;
workLoop(2);
log.push(`-- restart "${interrupted}" from scratch with the latest state --`);
current = makeWork(interrupted, 5);
workLoop(2); workLoop(2); workLoop(2);
console.log(log.join('\n'));
```

```output
slice 1: render transition: filter 5 rows#1
slice 1: render transition: filter 5 rows#2
slice 1: yield to the browser (work left: 3)
-- keystroke arrives: drop the unfinished transition, do the urgent work first --
slice 2: render urgent: keystroke#1
slice 2: COMMIT "urgent: keystroke" in one go
-- restart "transition: filter 5 rows" from scratch with the latest state --
slice 3: render transition: filter 5 rows#1
slice 3: render transition: filter 5 rows#2
slice 3: yield to the browser (work left: 3)
slice 4: render transition: filter 5 rows#3
slice 4: render transition: filter 5 rows#4
slice 4: yield to the browser (work left: 1)
slice 5: render transition: filter 5 rows#5
slice 5: COMMIT "transition: filter 5 rows" in one go
```

Asli React mein scheduler time slices (lagbhag kuch milliseconds) use karta hai aur lanes se decide karta hai kya pehle chalega; ye toy sirf shape dikhata hai: render tukdon mein, commit ek baar mein, urgent kaam aage.

::: note
Sync updates (jaise normal click handler ka `setState`) default mein bina interruption ke render hote hain. Interruptible rendering sirf tab milti hai jab update transition ho (`startTransition`, `useDeferredValue`) ya Suspense involve ho. "React 18 se sab kuch concurrent hai" bolna galat hai: concurrent **features** opt-in hain.
:::

## Reconciliation: React do trees kaise compare karta hai

Do arbitrary trees ke beech minimum edits nikalne ka general algorithm O(n³) hai: 1000 elements pe ek arab operations. React ek **O(n) heuristic** use karta hai, do assumptions ke saath:

1. **Alag type ke do elements alag trees banayenge.** Type badla toh React compare karne ki koshish nahi karta: purana subtree poora unmount, naya mount.
2. **Lists mein developer `key` se batata hai** ki kaunsa child kaun hai, taaki re-order mein React sahi match kare.

Tree level-by-level compare hota hai, ek parent ke children aapas mein. Rules:

| Purana → Naya (same position) | React kya karta hai |
|---|---|
| `<div>` → `<section>` (DOM type alag) | Poora subtree destroy (DOM nodes + andar ke saare components ka state), naya banao |
| `<Counter>` → `<Timer>` (component type alag) | Same: unmount + mount, state gaya |
| `<div className="a">` → `<div className="b">` | Same DOM node rakho, sirf badle attributes update karo |
| `<Counter step={1}>` → `<Counter step={2}>` | Same instance, naye props ke saath re-render; state bachta hai |
| Children ki list | Default: index se match; `key` ho toh key se |

### Type badla, state gaya

```tsx run dom
import { useEffect, useState } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';

const log: string[] = [];

function Counter() {
  const [count, setCount] = useState(0);
  useEffect(() => {
    log.push('Counter mounted');
    return () => { log.push('Counter unmounted'); };
  }, []);
  return <button onClick={() => setCount(c => c + 1)}>count {count}</button>;
}

function Card({ wrapper }: { wrapper: 'div' | 'section' }) {
  return wrapper === 'div' ? <div><Counter /></div> : <section><Counter /></section>;
}

const { rerender } = render(<Card wrapper="div" />);
fireEvent.click(screen.getByRole('button'));
fireEvent.click(screen.getByRole('button'));
console.log('before:', screen.getByRole('button').textContent);

rerender(<Card wrapper="section" />);
console.log('after <div> -> <section>:', screen.getByRole('button').textContent);
console.log(log.join(' | '));
```

```output
before: count 2
after <div> -> <section>: count 0
Counter mounted | Counter unmounted | Counter mounted
```

`Counter` khud same tha, same position pe, par uska parent `<div>` se `<section>` ho gaya. Rule 1: type alag → poora subtree naya, toh `Counter` unmount hua (cleanup chala) aur 0 se dobara mount hua. Real life mein ye tab hota hai jab tum loading pe `<Spinner/>` aur data pe `<div>...</div>` alag wrappers return karte ho, ya kisi HOC ko render ke andar banate ho.

### Type same, DOM node wahi

```tsx run dom
import { render, screen } from '@testing-library/react';

function Status({ ok }: { ok: boolean }) {
  return <p className={ok ? 'green' : 'red'} title={ok ? 'all good' : 'down'}>{ok ? 'UP' : 'DOWN'}</p>;
}

const { rerender } = render(<Status ok={true} />);
const before = screen.getByRole('paragraph');
console.log('before:', before.outerHTML);

rerender(<Status ok={false} />);
const after = screen.getByRole('paragraph');
console.log('after :', after.outerHTML);
console.log('same DOM node reused?', before === after);
```

```output
before: <p class="green" title="all good">UP</p>
after : <p class="red" title="down">DOWN</p>
same DOM node reused? true
```

Type `p` tha aur `p` hi raha, toh React ne naya `<p>` nahi banaya, sirf `className`, `title` aur text update kiye. Isi wajah se focus, scroll position, input ka cursor jaisi DOM state bachi rehti hai jab tak type aur position same hai.

## Keys in depth

Jab ek parent ke children ki list hoti hai, React by default unhe **index se** match karta hai: purana child 0 naye child 0 se, 1 se 1. End mein item jodne pe ye theek hai. Shuru mein jodne, delete karne ya sort karne pe sab gadbad: har position pe "update" dikhega aur DOM/state galat item ke saath chipak jaayegi.

`key` se tum React ko batate ho "ye wahi item hai". React purane children ka `key → fiber` map banata hai aur naye children ko key se dhoondhta hai.

### Index-as-key bug, chala ke dekho

Har row mein ek uncontrolled `<input>` hai (DOM khud value rakhta hai). "Apple" ki row mein note likho, phir list ke shuru mein "Mango" jodo:

```tsx run dom
import { useState } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';

type Fruit = { id: number; name: string };
const start: Fruit[] = [{ id: 1, name: 'Apple' }, { id: 2, name: 'Banana' }];

function FruitList({ useIndexKey }: { useIndexKey: boolean }) {
  const [fruits, setFruits] = useState(start);
  return (
    <div>
      <button onClick={() => setFruits([{ id: 3, name: 'Mango' }, ...fruits])}>prepend Mango</button>
      <ul>
        {fruits.map((f, i) => (
          <li key={useIndexKey ? i : f.id}>
            {f.name}: <input aria-label={`note for ${f.name}`} />
          </li>
        ))}
      </ul>
    </div>
  );
}

function rows() {
  return screen.getAllByRole('listitem')
    .map(li => `${li.textContent!.replace(':', '').trim()}=[${li.querySelector('input')!.value}]`)
    .join(' ');
}

for (const useIndexKey of [true, false]) {
  const { unmount } = render(<FruitList useIndexKey={useIndexKey} />);
  fireEvent.change(screen.getByLabelText('note for Apple'), { target: { value: 'buy 2kg' } });
  fireEvent.click(screen.getByRole('button'));
  console.log(useIndexKey ? 'key=index:' : 'key=id   :', rows());
  unmount();
}
```

```output
key=index: Mango=[buy 2kg] Apple=[] Banana=[]
key=id   : Mango=[] Apple=[buy 2kg] Banana=[]
```

Index keys ke saath note "buy 2kg" ab **Mango** ke saath dikh raha hai. Kya hua: pehle key 0 = Apple tha, prepend ke baad key 0 = Mango. React ne socha "key 0 wahi row hai, bas text badla", toh pehli `<li>` aur uska `<input>` (jisme note tha) reuse ho gaye, sirf label text "Apple" se "Mango" ho gaya. Key `id` ke saath React ne pehchaana ki Apple (key 1) ab doosri position pe hai, uska DOM node move kiya, aur Mango ke liye naya node banaya.

Same bug component state ke saath bhi hota hai (checkbox "done", expanded/collapsed, Counter): state fiber mein rehta hai, fiber key se pehchana jaata hai, toh galat key = galat item ka state (Trap 2).

### Index key kab theek hai

Index key tab safe hai jab **teeno** sach hon: list kabhi re-order/filter nahi hoti, beech mein insert/delete nahi hota, aur items ka apna state (inputs, component state) nahi hai. Jaise ek static footer links list. Warna stable id use karo.

| Key ka source | Theek hai? | Kyun |
|---|---|---|
| Database id, slug, email jaisa unique field | Haan, best | Stable aur unique |
| Index | Sirf static lists ke liye | Re-order/insert/delete pe identity shift hoti hai |
| `Math.random()` / `crypto.randomUUID()` render mein | **Nahi** | Har render nayi key → har render poori list remount, state aur focus gaya, aur slow |
| Data aate waqt ek baar generate kiya hua id (jaise fetch ke baad `map` mein `crypto.randomUUID()` assign karke state mein rakha) | Haan | Ek baar bana, phir stable |
| Content se bani key (`name`) | Tab tak jab tak unique hai | Duplicate names pe React warning deta hai aur behaviour unpredictable |

Keys ke chhote rules:

- Key sirf **siblings ke beech** unique honi chahiye, poore app mein nahi. Do alag lists same ids use kar sakti hain.
- Key **prop nahi** hai: child component `props.key` padhega toh `undefined` milega (Trap 5). Child ko id chahiye toh alag prop bhejo: `<Row key={u.id} id={u.id} />`.
- Key `map` ke andar **sabse bahar wale** element pe lagti hai, andar wale pe nahi.

### Fragments pe key

Kabhi ek item ke liye ek se zyada siblings return karne hote hain (jaise `<dt>` aur `<dd>`). Short `<>...</>` syntax key nahi le sakta, toh `Fragment` explicitly likho:

```tsx
import { Fragment } from 'react';

type Term = { id: string; word: string; meaning: string };

export function Glossary({ terms }: { terms: Term[] }) {
  return (
    <dl>
      {terms.map(t => (
        <Fragment key={t.id}>
          <dt>{t.word}</dt>
          <dd>{t.meaning}</dd>
        </Fragment>
      ))}
    </dl>
  );
}
```

### Key se jaan-boojh ke state reset karna

Key sirf lists ke liye nahi. Kisi bhi element pe key badlo toh React use **naya component** maanta hai: purana unmount, naya fresh state ke saath mount. Ye "user badla toh form ka draft reset karo" jaisa kaam bina effect ke kar deta hai:

```tsx run dom
import { useState } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';

function ProfileEditor({ userId }: { userId: string }) {
  const [draft, setDraft] = useState('');
  return (
    <label>
      bio for {userId}
      <input value={draft} onChange={e => setDraft(e.target.value)} />
    </label>
  );
}

function Page({ userId, withKey }: { userId: string; withKey: boolean }) {
  return withKey ? <ProfileEditor key={userId} userId={userId} /> : <ProfileEditor userId={userId} />;
}

for (const withKey of [false, true]) {
  const { rerender, unmount } = render(<Page userId="u1" withKey={withKey} />);
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'half-written bio of u1' } });
  rerender(<Page userId="u2" withKey={withKey} />);
  const box = screen.getByRole('textbox') as HTMLInputElement;
  console.log(withKey ? 'key={userId}:' : 'no key      :', screen.getByText(/bio for/).textContent, '->', JSON.stringify(box.value));
  unmount();
}
```

```output
no key      : bio for u2 -> "half-written bio of u1"
key={userId}: bio for u2 -> ""
```

Bina key ke u1 ka aadha likha bio u2 ki profile mein chala gaya (same type, same position → same state). `key={userId}` ke saath user badalte hi editor fresh mount hua. Ye pattern "props badle toh state reset karo" ke liye effect se behtar hai ([react-02](#/topic/react-02) mein "You might not need an effect").

## State tree mein position se juda hai

State component function ke andar nahi rehta, React ke paas **tree mein us position** (fiber) pe rehta hai. Rule: **same component, same position → state bacha rahega**. Position ya type badli → state gaya.

```tsx run dom
import { useState } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';

function Counter({ label }: { label: string }) {
  const [n, setN] = useState(0);
  return <button onClick={() => setN(n + 1)}>{label}: {n}</button>;
}

// A: ternary, same type at the same position
function TernaryVersion({ fancy }: { fancy: boolean }) {
  return <div>{fancy ? <Counter label="fancy" /> : <Counter label="plain" />}</div>;
}

// B: two separate conditional slots
function TwoSlotsVersion({ fancy }: { fancy: boolean }) {
  return (
    <div>
      {fancy && <Counter label="fancy" />}
      {!fancy && <Counter label="plain" />}
    </div>
  );
}

for (const [name, Comp] of [['ternary  ', TernaryVersion], ['two slots', TwoSlotsVersion]] as const) {
  const { rerender, unmount } = render(<Comp fancy={false} />);
  fireEvent.click(screen.getByRole('button'));
  fireEvent.click(screen.getByRole('button'));
  rerender(<Comp fancy={true} />);
  console.log(name, '->', screen.getByRole('button').textContent);
  unmount();
}
```

```output
ternary   -> fancy: 2
two slots -> fancy: 0
```

Ternary mein dono branches `<div>` ka **pehla child** hain aur type `Counter` hi hai, toh React ke liye ye wahi component hai, sirf `label` prop badla, state 2 bacha. Doosre version mein `<div>` ke do **slots** hain: `{fancy && ...}` slot 0 aur `{!fancy && ...}` slot 1 (`false` bhi ek slot gherta hai). Toggle pe slot 1 ka Counter unmount hua aur slot 0 mein naya mount hua, state 0. Dono ko alag rakhna ho (jaise do players ka score) toh ternary mein bhi `key="fancy"` / `key="plain"` laga do.

### Component ke andar component define karna

Ye real codebases mein bahut milta hai aur debug karna mushkil hai:

```tsx run dom
import { useEffect, useState } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';

const log: string[] = [];

function SearchPage() {
  const [hits, setHits] = useState(0);

  // BAD: a new component function is created on every render of SearchPage
  function SearchBox() {
    useEffect(() => {
      log.push('SearchBox mounted');
      return () => { log.push('SearchBox unmounted'); };
    }, []);
    return <input aria-label="query" />;
  }

  return (
    <div>
      <SearchBox />
      <button onClick={() => setHits(hits + 1)}>search ({hits})</button>
    </div>
  );
}

render(<SearchPage />);
fireEvent.change(screen.getByLabelText('query'), { target: { value: 'react keys' } });
console.log('typed :', JSON.stringify((screen.getByLabelText('query') as HTMLInputElement).value));
fireEvent.click(screen.getByRole('button'));
console.log('after parent re-render:', JSON.stringify((screen.getByLabelText('query') as HTMLInputElement).value));
console.log(log.join(' | '));
```

```output
typed : "react keys"
after parent re-render: ""
SearchBox mounted | SearchBox unmounted | SearchBox mounted
```

Har `SearchPage` render pe `SearchBox` ek **naya function object** hai. React type ko reference se compare karta hai (`oldType === newType`), toh har render pe "type badal gaya" → unmount + mount. Typed text gaya, focus gaya, effects har baar dobara chale. Fix: component ko bahar top level pe define karo aur jo chahiye woh props se do. Same bug HOC ko render ke andar call karne (`const Enhanced = withAuth(Page)` component body mein) se hota hai.

## Batching

Ek event handler mein teen `setState` kiye toh React teen baar render nahi karta: saare updates queue mein jaate hain aur handler khatam hone ke baad **ek render** hota hai. Ise batching kehte hain.

React 17 tak batching sirf React ke event handlers ke andar hoti thi; `setTimeout`, promise `then`, native event listeners mein har `setState` alag render karta tha. **React 18 se `createRoot` ke saath automatic batching** har jagah hai: timeouts, promises, native handlers sab. Aur zaroorat ho toh `flushSync` se batching tod ke turant DOM update karwa sakte ho.

```tsx run dom
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = false;   // real scheduling, no act()
const later = () => new Promise(r => setTimeout(r, 20));

let renders = 0;
let setters!: { setA: (n: number) => void; setB: (n: number) => void; setC: (n: number) => void };

function Stats() {
  renders++;
  const [a, setA] = useState(0);
  const [b, setB] = useState(0);
  const [c, setC] = useState(0);
  setters = { setA, setB, setC };
  return <p>{a}-{b}-{c}</p>;
}

const el = document.createElement('div');
document.body.append(el);
createRoot(el).render(<Stats />);
await later();
console.log('mounted          renders =', renders, el.textContent);

setTimeout(() => { setters.setA(1); setters.setB(1); setters.setC(1); }, 0);
await later();
console.log('3 sets in timeout renders =', renders, el.textContent);

Promise.resolve().then(() => { setters.setA(2); setters.setB(2); setters.setC(2); });
await later();
console.log('3 sets in promise renders =', renders, el.textContent);

flushSync(() => setters.setA(3));
console.log('flushSync(setA)  renders =', renders, el.textContent, '<- DOM already updated');
setters.setB(3);
console.log('plain setB       renders =', renders, el.textContent, '<- not yet');
await later();
console.log('a moment later   renders =', renders, el.textContent);
```

```output
mounted          renders = 1 0-0-0
3 sets in timeout renders = 2 1-1-1
3 sets in promise renders = 3 2-2-2
flushSync(setA)  renders = 4 3-2-2 <- DOM already updated
plain setB       renders = 4 3-2-2 <- not yet
a moment later   renders = 5 3-3-2
```

`setTimeout` aur promise dono mein teen sets = **ek** render. `flushSync` ke baad DOM turant update ho gaya (synchronous render + commit), jabki plain `setB` ke turant baad DOM purana tha: update schedule hua, render baad mein. `flushSync` kab: jab agli line ko updated DOM chahiye (naye item tak scroll, third-party DOM library ko sync karna, print se pehle). Ye mehnga hai aur batching todta hai, toh kam use karo.

::: note
Upar `act()` jaan-boojh ke use nahi kiya, kyunki `act` apne andar saare updates ek saath flush kar deta hai aur asli scheduling chhup jaati. Tests mein (RTL) `act` hi sahi hai.
:::

## State updates snapshots hain

`useState` ka value ek **snapshot** hai: us render ke liye fixed constant. `setCount` variable ko nahi badalta; woh agle render ke liye ek update queue karta hai. Handler ke andar `count` us render ki value hi rahegi.

```tsx run dom
import { useState } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';

const seen: number[] = [];

function Counter() {
  const [count, setCount] = useState(0);
  return (
    <div>
      <p>count {count}</p>
      <button
        onClick={() => {
          setCount(count + 1);   // queue: "replace with 0 + 1"
          setCount(count + 1);   // queue: "replace with 0 + 1" again
          setCount(count + 1);
          seen.push(count);      // still this render's snapshot
        }}
      >
        +3 (value)
      </button>
      <button
        onClick={() => {
          setCount(c => c + 1);  // queue: "take the latest and add 1"
          setCount(c => c + 1);
          setCount(c => c + 1);
        }}
      >
        +3 (updater)
      </button>
    </div>
  );
}

render(<Counter />);
fireEvent.click(screen.getByText('+3 (value)'));
console.log('value form   :', screen.getByRole('paragraph').textContent, '| count inside the handler was', seen[0]);
fireEvent.click(screen.getByText('+3 (updater)'));
console.log('updater form :', screen.getByRole('paragraph').textContent);
```

```output
value form   : count 1 | count inside the handler was 0
updater form : count 4
```

Pehle button ne teen baar "0 + 1 se replace karo" queue kiya, result 1. Updater function `c => c + 1` queue mein pichhle result pe chalta hai: 1 → 2 → 3 → 4. Rule: **naya state purane state pe depend kare toh updater form**. Ye closure ka hi khel hai: handler us render ke `count` ko capture karta hai ([js-02](#/topic/js-02)). `setTimeout` ke andar purani value dikhne wala "stale closure" bug bhi yahi hai (react-02 ke traps mein).

## Controlled vs uncontrolled inputs

Form input ki value kaun rakhta hai, iske do jawab:

| | Controlled | Uncontrolled |
|---|---|---|
| Source of truth | React state (`value` + `onChange`) | DOM khud (`defaultValue`, value `ref` se padho) |
| Har keystroke pe | React re-render | Koi render nahi |
| Validation/format as-you-type | Aasaan (state transform karo) | Mushkil |
| Reset/prefill programmatically | `setState('')` | DOM ko chhedna padta hai, ya key change |
| Kab | Live validation, dependent fields, formatting, disabled submit | Simple forms, file inputs (`<input type="file">` hamesha uncontrolled), bahut bade forms, React 19 form Actions ke saath `FormData` |

```tsx run dom
import { useRef, useState } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

function Forms() {
  const [code, setCode] = useState('');
  const nameRef = useRef<HTMLInputElement>(null);
  const [submitted, setSubmitted] = useState('');
  return (
    <div>
      <input aria-label="coupon" value={code} onChange={e => setCode(e.target.value.toUpperCase().slice(0, 6))} />
      <input aria-label="name" defaultValue="guest" ref={nameRef} />
      <input aria-label="frozen" value="fixed" readOnly />
      <button onClick={() => setSubmitted(`${code} / ${nameRef.current!.value}`)}>submit</button>
      <p>{submitted}</p>
    </div>
  );
}

const user = userEvent.setup();
render(<Forms />);
await user.type(screen.getByLabelText('coupon'), 'save20now');
await user.clear(screen.getByLabelText('name'));
await user.type(screen.getByLabelText('name'), 'Ravi');
await user.type(screen.getByLabelText('frozen'), 'xyz');
await user.click(screen.getByRole('button'));

const val = (label: string) => (screen.getByLabelText(label) as HTMLInputElement).value;
console.log('coupon (controlled, transformed):', val('coupon'));
console.log('name (uncontrolled, read by ref):', val('name'));
console.log('frozen (value without onChange) :', val('frozen'));
console.log('submitted:', screen.getByRole('paragraph').textContent);
```

```output
coupon (controlled, transformed): SAVE20
name (uncontrolled, read by ref): Ravi
frozen (value without onChange) : fixed
submitted: SAVE20 / Ravi
```

Controlled input ne har keystroke ko state se guzaara, uppercase kiya aur 6 characters pe kaat diya. Uncontrolled input ki value DOM mein thi, submit pe ref se padhi. `value` diya par `onChange` nahi, toh input "frozen" hai: React har render pe DOM ko `value` pe wapas set karta hai (yahan `readOnly` lagaya taaki React ki warning na aaye; bina `readOnly` ke dev mein warning aati hai ki `onChange` missing hai).

::: warn
Ek input ko **uncontrolled se controlled** mat banao: `value={user.name}` jahan pehle `user.name` `undefined` tha aur baad mein string aaya. React warning deta hai "A component is changing an uncontrolled input to be controlled". Fix: `value={user.name ?? ''}`. `null`/`undefined` value = uncontrolled.
:::

## One-way data flow aur lifting state up

React mein data **upar se neeche** bahta hai: parent props deta hai, child padhta hai. Child parent ka data seedha nahi badal sakta; parent ek callback prop deta hai aur child use call karta hai. Jab do siblings ko same data chahiye, state ko unke **closest common parent** mein le jao ("lifting state up"). Ek hi source of truth, baaki sab derive.

```tsx run dom
import { useState } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';

type Product = { id: number; name: string; price: number };
const products: Product[] = [
  { id: 1, name: 'Keyboard', price: 1500 },
  { id: 2, name: 'Monitor', price: 9000 },
  { id: 3, name: 'Mouse', price: 700 },
];

function SearchBar({ query, onQueryChange }: { query: string; onQueryChange: (q: string) => void }) {
  return <input aria-label="search" value={query} onChange={e => onQueryChange(e.target.value)} />;
}

function ResultList({ items }: { items: Product[] }) {
  return <ul>{items.map(p => <li key={p.id}>{p.name}</li>)}</ul>;
}

function Summary({ items }: { items: Product[] }) {
  const total = items.reduce((sum, p) => sum + p.price, 0);   // derived, not stored
  return <p>{items.length} shown, total {total}</p>;
}

function ProductPage() {
  const [query, setQuery] = useState('');                     // the single source of truth
  const visible = products.filter(p => p.name.toLowerCase().includes(query.toLowerCase()));
  return (
    <div>
      <SearchBar query={query} onQueryChange={setQuery} />
      <ResultList items={visible} />
      <Summary items={visible} />
    </div>
  );
}

render(<ProductPage />);
fireEvent.change(screen.getByLabelText('search'), { target: { value: 'mo' } });
console.log(screen.getAllByRole('listitem').map(li => li.textContent).join(', '), '|', screen.getByRole('paragraph').textContent);
```

```output
Monitor, Mouse | 2 shown, total 9700
```

`query` sirf `ProductPage` mein hai. `visible` aur `total` **derived** hain: render mein calculate kiye, state mein copy nahi kiye. Derived value ko alag state mein rakhna (aur effect se sync karna) ek classic anti-pattern hai: do sources of truth, ek render late, aur bugs. Java side se socho toh ye normalised data jaisa hai: total column store mat karo jo items se calculate ho sakta hai.

Jab state bahut upar chala jaaye aur beech ke components sirf props aage pass karein ("prop drilling"), tab composition (children pass karna), context ya store ([react-06](#/topic/react-06)) sochte hain.

## Ek toy virtual DOM diff (model)

"Virtual DOM" bas wahi element tree hai jo humne upar print kiya: plain JS objects. Reconciliation ka idea chhote se model mein samjho. Ye React ka code **nahi** hai: React fibers pe kaam karta hai, effects, priorities sab sambhalta hai. Ye sirf do rules dikhata hai: type alag → replace, aur children ko index vs key se match karna.

```js run
// A MODEL of a virtual-DOM diff, not React's algorithm.
const h = (type, props, ...children) => ({ type, key: props?.key ?? null, props: props || {}, children });

function diff(oldNode, newNode, path, ops) {
  if (oldNode.type !== newNode.type) {
    ops.push(`REPLACE ${path}: <${oldNode.type}> -> <${newNode.type}> (whole subtree rebuilt)`);
    return;
  }
  for (const [k, v] of Object.entries(newNode.props)) {
    if (k !== 'key' && oldNode.props[k] !== v) ops.push(`SET ${path}.${k} = ${JSON.stringify(v)}`);
  }
  const oldText = oldNode.children.filter(c => typeof c === 'string').join('');
  const newText = newNode.children.filter(c => typeof c === 'string').join('');
  if (oldText !== newText) ops.push(`TEXT ${path}: "${oldText}" -> "${newText}"`);
  diffChildren(oldNode.children.filter(c => typeof c !== 'string'), newNode.children.filter(c => typeof c !== 'string'), path, ops);
}

function diffChildren(oldKids, newKids, path, ops) {
  const keyed = newKids.every(k => k.key !== null);
  if (!keyed) {                                   // match by index
    const n = Math.max(oldKids.length, newKids.length);
    for (let i = 0; i < n; i++) {
      if (!oldKids[i]) ops.push(`INSERT ${path}[${i}] <${newKids[i].type}>`);
      else if (!newKids[i]) ops.push(`REMOVE ${path}[${i}]`);
      else diff(oldKids[i], newKids[i], `${path}[${i}]`, ops);
    }
    return;
  }
  const oldByKey = new Map(oldKids.map((k, i) => [k.key, { node: k, index: i }]));
  let lastPlaced = 0;                             // React-like idea: only nodes that fall behind move
  newKids.forEach((kid, i) => {                   // match by key
    const match = oldByKey.get(kid.key);
    if (!match) { ops.push(`INSERT ${path}[key=${kid.key}] at ${i}`); return; }
    if (match.index < lastPlaced) ops.push(`MOVE ${path}[key=${kid.key}] to ${i}`);
    else lastPlaced = match.index;
    diff(match.node, kid, `${path}[key=${kid.key}]`, ops);
    oldByKey.delete(kid.key);
  });
  for (const key of oldByKey.keys()) ops.push(`REMOVE ${path}[key=${key}]`);
}

function show(title, a, b) {
  const ops = [];
  diff(a, b, 'root', ops);
  console.log(`${title} (${ops.length} ops)\n  ${ops.join('\n  ') || 'nothing to do'}`);
}

const list = (keyed, ...names) => h('ul', null, ...names.map(n => h('li', keyed ? { key: n } : null, n)));

show('1. same tree', list(false, 'Apple', 'Banana'), list(false, 'Apple', 'Banana'));
show('2. prepend, matched by index', list(false, 'Apple', 'Banana'), list(false, 'Mango', 'Apple', 'Banana'));
show('3. prepend, matched by key', list(true, 'Apple', 'Banana'), list(true, 'Mango', 'Apple', 'Banana'));
show('4. move last to first, by key', list(true, 'A', 'B', 'C'), list(true, 'C', 'A', 'B'));
show('5. move first to last, by key', list(true, 'A', 'B', 'C'), list(true, 'B', 'C', 'A'));
show('6. type change', h('div', { className: 'card' }, h('p', null, 'hi')), h('section', { className: 'card' }, h('p', null, 'hi')));
show('7. attribute change', h('p', { className: 'red' }, 'DOWN'), h('p', { className: 'green' }, 'UP'));
```

```output
1. same tree (0 ops)
  nothing to do
2. prepend, matched by index (3 ops)
  TEXT root[0]: "Apple" -> "Mango"
  TEXT root[1]: "Banana" -> "Apple"
  INSERT root[2] <li>
3. prepend, matched by key (1 ops)
  INSERT root[key=Mango] at 0
4. move last to first, by key (2 ops)
  MOVE root[key=A] to 1
  MOVE root[key=B] to 2
5. move first to last, by key (1 ops)
  MOVE root[key=A] to 2
6. type change (1 ops)
  REPLACE root: <div> -> <section> (whole subtree rebuilt)
7. attribute change (2 ops)
  SET root.className = "green"
  TEXT root: "DOWN" -> "UP"
```

Case 2 vs 3 dekho: index se match karne pe prepend ne **har row ka text badla aur ek insert** kiya (upar wale demo mein yahi wajah thi ki input galat row ke saath chala gaya). Key se match pe sirf ek insert, baaki rows pehchani gayi aur chhui tak nahi.

Cases 4 aur 5 ek interesting detail dikhate hain. Model React jaisa idea use karta hai: naye order mein chalte hue "abhi tak ka sabse bada purana index" (`lastPlaced`) yaad rakho; jo node usse peeche reh gaya, sirf use move karo. Pehle element ko end mein bhejna (case 5) = 1 move. Par last ko first pe laana (case 4) = baaki **sab** move, kyunki C ka purana index 2 hai aur A, B ab usse "peeche" pad gaye. Ye heuristic hai, optimal nahi (React ka child reconciler bhi isi tarah ka "last placed index" idea use karta hai); aam UIs mein farak nahi padta. Case 6: wrapper ka type badla, toh andar ka same `<p>` bhi naya bana, kyunki React alag types ke andar compare karne ki koshish nahi karta.

## "Virtual DOM real DOM se fast hai": myth

Ye line bahut sunne ko milti hai, aur interview mein isko blindly bolna risky hai. Sahi framing:

- Virtual DOM **extra kaam** hai: naya tree banao, purane se compare karo, **phir** wahi DOM operations karo. Haath se likha perfect DOM update (`el.textContent = 'x'`) hamesha usse tez ya barabar hoga.
- Virtual DOM ka fayda **declarative model ko sasta banana** hai: tum har state ke liye poora UI describe karte ho, aur React ensure karta hai ki DOM pe sirf zaroori changes jaayein, batched, ek commit mein. Ye "naive full re-render" (`innerHTML` se poora page dobara) se bahut tez hai, aur hand-written imperative code se bahut aasaan.
- Mehnga kaam DOM ka **layout aur paint** hai ([js-11](#/topic/js-11)), JS objects compare karna nahi. React DOM writes ko commit mein ikattha karta hai, beech mein DOM read nahi karta, toh forced reflow kam hote hain.
- Doosre approaches bhi hain: Svelte jaisa compiler build time pe direct DOM update code generate karta hai, Solid jaise signal-based libraries fine-grained updates karti hain bina tree diff ke. React ka apna jawab React Compiler hai (auto-memoization, [react-08](#/topic/react-08)), jo re-render ka kaam kam karta hai, diff hatata nahi.

Interview line: "Virtual DOM fast nahi, *fast enough* hai, aur developer ko declarative model deta hai. Performance ka asli lever unnecessary renders kam karna aur DOM work kam karna hai."

| Claim | Sach |
|---|---|
| "VDOM real DOM se tez hai" | Nahi. VDOM ke baad bhi real DOM ops hote hain. Tez hai naive full re-render se |
| "React har render pe poora DOM rebuild karta hai" | Nahi. Sirf diff commit hota hai; same output = zero DOM writes |
| "Re-render = slow" | Zaroori nahi. Re-render JS function call hai; mehnga tab hai jab component heavy ho ya bahut zyada baar ho |
| "Keys performance ke liye hain" | Mainly **correctness** (identity) ke liye; performance bonus hai |

## Interview traps: "kya hoga?"

### Trap 1: teen baar set, ek log

```tsx run dom
import { useState } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';

function Likes() {
  const [likes, setLikes] = useState(10);
  function handleClick() {
    setLikes(likes + 1);
    setLikes(likes + 1);
    console.log('inside handler:', likes);
  }
  return <button onClick={handleClick}>likes {likes}</button>;
}

render(<Likes />);
fireEvent.click(screen.getByRole('button'));
console.log('on screen     :', screen.getByRole('button').textContent);
```

```output
inside handler: 10
on screen     : likes 11
```

**Answer:** handler mein `10`, screen pe `11`. `likes` us render ka snapshot hai; dono calls ne "10 + 1 se replace" queue kiya. `setLikes(l => l + 1)` do baar hota toh 12.

### Trap 2: index key aur component state

```tsx run dom
import { useState } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';

function Task({ title }: { title: string }) {
  const [done, setDone] = useState(false);
  return (
    <li>
      <button onClick={() => setDone(true)}>finish {title}</button>
      <span>{title}: {done ? 'done' : 'open'}</span>
    </li>
  );
}

function Tasks() {
  const [titles, setTitles] = useState(['write tests', 'deploy', 'email team']);
  return (
    <div>
      <button onClick={() => setTitles(titles.slice(1))}>remove first</button>
      <ul>{titles.map((t, i) => <Task key={i} title={t} />)}</ul>
    </div>
  );
}

render(<Tasks />);
fireEvent.click(screen.getByText('finish write tests'));
fireEvent.click(screen.getByText('remove first'));
console.log(screen.getAllByRole('listitem').map(li => li.querySelector('span')!.textContent).join(' | '));
```

```output
deploy: done | email team: open
```

**Answer:** "write tests" ko done kiya aur usi ko hataya, phir bhi ab **deploy** done dikh raha hai. Key 0 ka fiber (jisme `done = true` tha) bach gaya, bas uska `title` prop "deploy" ho gaya; key 2 wala fiber hata. Fix: `key={t}` ya asli id.

### Trap 3: `&&` ke saath `0`

```tsx run
import { renderToString } from 'react-dom/server';

function Inbox({ unread }: { unread: string[] }) {
  return <div>{unread.length && <p>{unread.length} new messages</p>}</div>;
}

console.log(renderToString(<Inbox unread={['hi', 'ping']} />));
console.log(renderToString(<Inbox unread={[]} />));
```

```output
<div><p>2<!-- --> new messages</p></div>
<div>0</div>
```

**Answer:** khaali list pe screen pe `0` chhap gaya. `0 && x` ka result `0` hai ([js-05](#/topic/js-05) coercion), aur React numbers render karta hai (sirf `false`, `null`, `undefined`, `true` ignore hote hain). Fix: `unread.length > 0 && ...` ya ternary.

### Trap 4: object mutate karke set

```tsx run dom
import { useState } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';

let renders = 0;
function Cart() {
  renders++;
  const [cart, setCart] = useState({ items: 0 });
  return (
    <div>
      <button onClick={() => { cart.items++; setCart(cart); }}>mutate + set</button>
      <button onClick={() => setCart({ ...cart, items: cart.items + 1 })}>copy + set</button>
      <p>items {cart.items}</p>
    </div>
  );
}

render(<Cart />);
fireEvent.click(screen.getByText('mutate + set'));
fireEvent.click(screen.getByText('mutate + set'));
console.log('after 2 mutations:', screen.getByRole('paragraph').textContent, '| renders', renders);
fireEvent.click(screen.getByText('copy + set'));
console.log('after 1 copy     :', screen.getByRole('paragraph').textContent, '| renders', renders);
```

```output
after 2 mutations: items 0 | renders 1
after 1 copy     : items 3 | renders 2
```

**Answer:** mutation ke baad screen `items 0` hi dikhati rahi aur koi render nahi hua: `setCart(cart)` ko wahi object mila, `Object.is(old, new)` true, React ne bail out kiya. Phir copy wale click pe naya object aaya aur screen seedha `items 3` dikhane lagi, kyunki purani mutations bhi object mein padi thi. Bug double hai: update miss hua, aur baad mein "achanak" jump. Hamesha naya object/array banao.

### Trap 5: `key` prop nahi hai

```tsx run dom
import { render, screen } from '@testing-library/react';

function Row(props: { id?: string; label: string }) {
  const seen = props as Record<string, unknown>;
  return <li>{props.label}: key prop = {String(seen.key)}, id prop = {String(props.id)}</li>;
}

render(
  <ul>
    <Row key="a" label="first" />
    <Row key="b" id="b" label="second" />
  </ul>
);
screen.getAllByRole('listitem').forEach(li => console.log(li.textContent));
```

```output
first: key prop = undefined, id prop = undefined
second: key prop = undefined, id prop = b
```

**Answer:** child ko `key` kabhi nahi milta (`undefined`); React use apne paas rakhta hai (dev mein padhne ki koshish pe warning bhi). Id chahiye toh alag prop bhejo.

### Trap 6: component ko function ki tarah call karna

```tsx run dom
import { useState } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';

function Badge() {
  const [n, setN] = useState(0);
  return <button onClick={() => setN(n + 1)}>badge {n}</button>;
}

function Header({ showBadge }: { showBadge: boolean }) {
  const [title] = useState('Inbox');
  return (
    <div>
      <h1>{title}</h1>
      {showBadge ? Badge() : null}
    </div>
  );
}

const { rerender } = render(<Header showBadge={true} />);
fireEvent.click(screen.getByRole('button'));
console.log('works?', screen.getByRole('button').textContent);
try {
  rerender(<Header showBadge={false} />);
  console.log('no error');
} catch (e) {
  console.log('error:', (e as Error).message.split('.')[0]);
}
```

```output
works? badge 1
error: Rendered fewer hooks than expected
```

**Answer:** pehle sab theek dikhta hai, par `Badge()` likhne se `Badge` ka `useState` **Header ka hi hook** ban gaya (Badge ka apna fiber hai hi nahi). Jab `showBadge` false hua, Header ne pichhli baar se kam hooks call kiye, aur React ne error phenka. Isliye component ko hamesha element ki tarah render karo: `<Badge />`. Hooks order ki wajah [react-02](#/topic/react-02) mein.

### Trap 7: ternary mein state bach gaya

```tsx run dom
import { useState } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';

function MessageBox({ to }: { to: string }) {
  const [text, setText] = useState('');
  return <input aria-label={`message to ${to}`} value={text} onChange={e => setText(e.target.value)} />;
}

function Chat() {
  const [to, setTo] = useState('Asha');
  return (
    <div>
      <button onClick={() => setTo(to === 'Asha' ? 'Vikram' : 'Asha')}>switch chat</button>
      {to === 'Asha' ? <MessageBox to="Asha" /> : <MessageBox to="Vikram" />}
    </div>
  );
}

render(<Chat />);
fireEvent.change(screen.getByRole('textbox'), { target: { value: 'meeting at 5?' } });
fireEvent.click(screen.getByRole('button'));
const box = screen.getByRole('textbox') as HTMLInputElement;
console.log(box.getAttribute('aria-label'), '->', JSON.stringify(box.value));
```

```output
message to Vikram -> "meeting at 5?"
```

**Answer:** Asha ke liye likha draft Vikram ke chat mein chala gaya. Ternary ke dono branches same type, same position: React ke liye ek hi component. Fix: `<MessageBox key={to} to={to} />`. (Agar har chat ka draft alag yaad rakhna hai toh drafts ko parent mein `{ [to]: text }` map mein rakho.)

### Trap 8: `setTimeout` mein kitne renders

Sawal: React 18+ mein `setTimeout(() => { setA(1); setB(1); setC(1); })` kitne renders karega? React 17 mein?

**Answer:** React 18+ (`createRoot`) mein **ek** render (automatic batching, upar Batching demo mein chala ke dekha). React 17 (ya purana `ReactDOM.render` root) mein teen, kyunki tab batching sirf React event handlers ke andar hoti thi. Upgrade ke baad agar koi code beech ka DOM padhta tha, use `flushSync` chahiye.

::: card
@q `UI = f(state)` ka matlab kya hai, aur imperative UI se kya farak hai?
@a Component ek function hai: state aur props andar, UI ka description bahar. Tum har state ke liye UI describe karte ho, DOM kaise badle ye React decide karta hai (reconciliation). Imperative (jQuery) mein tum steps likhte the "ye chhupao, woh jodo", jo states badhne pe bigadta hai. Spring analogy: Thymeleaf bhi `html = f(model)` hai, par poora page server pe banata hai; React client pe har change pe dobara chalata hai aur sirf farak lagata hai.
:::

::: card
@q Element, component aur instance mein farak?
@a Component: function/class jo props leke elements return kare. Element: plain immutable object `{ type, props, key }` jo JSX (`jsx()` call) se banta hai; ye sirf description hai, function call nahi hota. Instance: tree mein us component ki zinda copy, function components mein fiber, jahan state, hooks aur effects rehte hain.
:::

::: card
@q JSX compile hoke kya banta hai?
@a Automatic runtime (React 17+) mein `jsx(type, props, key)` call, `react/jsx-runtime` se (multiple children pe `jsxs`). Children `props.children` mein jaate hain, key alag argument. Purana runtime `React.createElement(type, props, ...children)` tha, isliye pehle har file mein React import karna padta tha.
:::

::: card
@q Element pe `$$typeof` kyun hota hai?
@a Ye ek Symbol hai jo batata hai ki object asli React element hai. JSON mein Symbol serialize nahi hota, toh server/user data se aaya fake `{ type, props }` object React element ki tarah render nahi hoga. XSS ka ek raasta band.
:::

::: card
@q Render phase aur commit phase mein farak?
@a Render: React component functions call karta hai, naya tree banata hai, purane se compare karta hai. DOM nahi chhuta, pure hona chahiye, concurrent mode mein interrupt/restart ho sakta hai, dev StrictMode mein do baar chalta hai. Commit: calculated DOM changes apply, refs set, layout effects run; sync aur ek baar. Paint ke baad passive effects (`useEffect`).
:::

::: card
@q Component re-render kab hota hai?
@a Teen triggers: (1) apna state set hua aur value `Object.is` se alag hai, (2) parent re-render hua (props same hon tab bhi, jab tak `memo` na ho), (3) jo context padha uski value badli (memo isse nahi rokta). "Prop change" alag trigger nahi; props parent ke render se hi aate hain. Prop object mutate karna, ref ya plain variable badalna re-render nahi karata.
:::

::: card
@q Re-render ka matlab DOM update hai?
@a Nahi. Re-render = component function call + diff. Agar output same aaya toh commit DOM ko chhuta hi nahi. Mehnga kaam DOM layout/paint hai; React use minimum rakhta hai. Isliye unnecessary re-renders tab hi problem hain jab component heavy ho ya bahut zyada baar ho.
:::

::: card
@q Fiber kya hai?
@a React 16 ka reconciler. Har component/element ke liye ek fiber object: type, key, child/sibling/return pointers, props, memoizedState (hooks), effect flags, alternate. Render ek fiber = ek unit of work ke loop mein hota hai, toh React concurrent rendering mein ruk sakta hai, urgent kaam pehle kar sakta hai, ya kaam phenk ke restart kar sakta hai. Updates ki priority lanes se track hoti hai. Commit hamesha sync.
:::

::: card
@q React mein double buffering (current vs work-in-progress) kya hai?
@a React do fiber trees rakhta hai: current (screen pe jo hai) aur work-in-progress (jo naya ban raha hai). Har fiber ka `alternate` doosre tree mein uska pair hai. Render WIP tree pe hota hai, current ko chhede bina; commit pe pointer swap: WIP naya current. Isliye aadha-bana UI kabhi screen pe nahi aata, aur abandoned render ka kuch nuksan nahi.
:::

::: card
@q Reconciliation ke heuristics kya hain?
@a O(n³) tree diff ki jagah O(n) heuristic, do assumptions: (1) alag type ke elements alag trees: type badla (div → section, ya A → B component) toh poora subtree unmount + naya mount, state gaya; (2) lists mein key batati hai kaun kaun hai. Same DOM type → same node, sirf badle attributes update. Same component type → same instance, naye props, state bacha.
:::

::: card
@q Index ko key banane mein kya problem hai?
@a Key identity hai. Shuru mein insert, delete, sort ya filter pe index shift hota hai, toh React galat fibers/DOM nodes reuse karta hai: uncontrolled input ki value ya component state (checkbox, done flag) galat item ke saath chali jaati hai, aur har row pe unnecessary updates. Index sirf static lists ke liye theek hai jinke items ka apna state nahi.
:::

::: card
@q Render mein `Math.random()` ya `crypto.randomUUID()` se key banana kyun galat hai?
@a Har render pe nayi key, toh React har baar poori list unmount karke naye sire se mount karta hai: state, focus, input values sab gaya, aur performance kharab. Id ek baar generate karke data/state ke saath store karo, render mein nahi.
:::

::: card
@q Key change karke state reset kyun aur kab karte hain?
@a Element ki key badli toh React use naya component maanta hai: purana unmount, naya fresh state ke saath mount. Use: user/item badalne pe form draft reset (`<ProfileEditor key={userId} />`), chat badalne pe message box reset. Ye "props badle toh effect mein state reset karo" se saaf hai: koi extra render nahi, koi stale frame nahi.
:::

::: card
@q "State position se juda hai" ka matlab?
@a State fiber mein rehta hai, aur fiber tree mein position + type (+ key) se pehchana jaata hai. Same type same position pe render hota rahe toh state bacha rahega, chahe JSX alag branch se aaya ho (ternary). Position badli (alag slot), type badla, ya key badli toh state reset. Isliye `{a && <C/>}{!a && <C/>}` state reset karta hai par `{a ? <C/> : <C/>}` nahi.
:::

::: card
@q Component ke andar doosra component define karna kyun bug hai?
@a Har parent render pe andar wala function naya object hai, aur React type ko reference se compare karta hai. Toh har render pe type "badal" jaata hai: unmount + mount, state, focus, input value sab gaya, effects har baar chalte hain. Components top level pe define karo; data props se do. Render ke andar HOC banana bhi same bug hai.
:::

::: card
@q Automatic batching kya hai aur `flushSync` kab use karte ho?
@a Ek tick mein kiye saare `setState` ek render mein merge hote hain. React 17 mein sirf React event handlers mein tha; React 18+ (`createRoot`) mein timeouts, promises, native listeners sab mein. `flushSync(() => setX(...))` batching todke turant render + commit karta hai, jab agli line ko updated DOM chahiye (scroll to new item, third-party DOM lib). Mehnga hai, kam use karo.
:::

::: card
@q `setCount(count + 1)` teen baar kiya toh count kitna badhega, aur kyun?
@a Sirf 1. `count` us render ka snapshot (constant) hai; teeno calls "count + 1 se replace" queue karte hain. Updater form `setCount(c => c + 1)` queue mein pichhle result pe chalta hai, toh 3 badhega. Naya state purane pe depend kare toh hamesha updater. Handler ke andar `count` log karoge toh purani value hi milegi.
:::

::: card
@q Controlled vs uncontrolled input?
@a Controlled: value React state mein (`value` + `onChange`), har keystroke pe render, validation/formatting aasaan. Uncontrolled: DOM value rakhta hai (`defaultValue`), ref ya `FormData` se padho, renders nahi. `value` bina `onChange` ke = read-only input (dev warning). `undefined` se string pe jaana uncontrolled → controlled switch warning deta hai: `value={x ?? ''}`. File input hamesha uncontrolled.
:::

::: card
@q Virtual DOM real DOM se fast hai?
@a Nahi, ye myth hai. VDOM extra kaam hai (tree banao, diff karo) aur uske baad bhi real DOM ops hote hain; perfect hand-written DOM update usse tez ya barabar hoga. Fayda ye hai ki declarative "poora UI describe karo" model sasta ho jaata hai: sirf zaroori changes, batched, ek commit mein. Mehnga kaam layout/paint hai. Svelte (compiler) aur Solid (signals) bina VDOM ke bhi kaam karte hain.
:::

::: quiz
@q `<Card />` JSX likhne pe kya hota hai?
@options
- `Card` function turant call hota hai aur DOM node banta hai
- Ek plain object (element) banta hai jo `Card` ko describe karta hai; `Card` baad mein React render ke time call karega
- `Card` ka ek class instance banta hai
- Virtual DOM ka ek fiber turant ban jaata hai
@answer 2
@explain JSX `jsx(Card, props)` ban jaata hai jo sirf `{ type: Card, props, key }` object return karta hai. Component function React tab call karta hai jab woh tree render karta hai; fibers bhi React render ke time banata hai.
:::

::: quiz
@q Parent ka state badla. Child `<Label text="hi" />` (memo nahi) ke props bilkul same hain. Kya hoga?
@options
- Child re-render nahi hoga kyunki props same hain
- Child re-render hoga, par DOM sirf tab badlega jab output alag ho
- Child unmount hoke dobara mount hoga
- Sirf child ka DOM update hoga, function call nahi hoga
@answer 2
@explain Parent re-render hone pe saare children default mein re-render hote hain (memo na ho toh props compare hi nahi hote). Output same hai toh commit DOM ko nahi chhuta. Unmount sirf type/position/key badalne pe hota hai.
:::

::: quiz
@q Kaunsa React mein re-render trigger NAHI karta?
@options
- `setState` jisme naya object diya
- Parent component ka re-render
- `useContext` se padhe gaye context ki value badalna
- Prop ke roop mein mile object ki property mutate karna
@answer 4
@explain Mutation ka React ko pata nahi chalta. Pehle teeno re-render ke asli triggers hain.
:::

::: quiz
@q `{loggedIn ? <Editor /> : <Editor readOnly />}` mein `loggedIn` toggle hua. `Editor` ke state ka kya hoga?
@options
- Bacha rahega, kyunki same type same position pe hai
- Reset hoga, kyunki JSX alag branch se aaya
- Reset hoga, kyunki props badle
- Error aayega
@answer 1
@explain React JSX ki branch nahi dekhta, tree mein position aur type dekhta hai. Dono branches `Editor` hain same slot pe, toh wahi fiber, naye props, state bacha. Reset chahiye toh alag keys do.
:::

::: quiz
@q List ke items ko key `index` di hai aur har row mein uncontrolled input hai. Pehli row delete karne pe kya hoga?
@options
- Sab sahi rahega
- React error phenkega
- Inputs ki typed values ek row upar shift dikhengi galat items ke saath, kyunki index keys shift ho gayi
- Saari rows remount ho jaayengi
@answer 3
@explain Key 0 ab doosre item ki hai, par React key 0 ka purana DOM node (aur uski input value) reuse karta hai. Last key wala node hatta hai. Stable id keys se ye nahi hota.
:::

::: quiz
@q `function Page() { function Row() { ... } return <Row />; }` mein kya problem hai?
@options
- Koi problem nahi, bas style ki baat hai
- `Row` ko hooks use karne ki ijazat nahi
- `Row` sirf ek baar render hoga
- Har `Page` render pe `Row` naya type hai, toh woh har baar unmount + mount hota hai aur apna state/focus kho deta hai
@answer 4
@explain React type ko reference se compare karta hai. Andar define hua function har render pe naya object hai, toh React ise naya component maanta hai. Component ko top level pe define karo.
:::

::: quiz
@q `onClick={() => { setN(n + 1); setN(n + 1); setN(n + 1); }}` jahan `n = 5`. Click ke baad `n`?
@options
- 6
- 8
- 5
- 7
@answer 1
@explain `n` us render ka snapshot hai (5), teeno calls "6 se replace" queue karti hain. `setN(x => x + 1)` teen baar hota toh 8.
:::

::: quiz
@q React 18+ mein `setTimeout` ke andar teen alag `setState` calls kitne renders karenge (`createRoot` app)?
@options
- 3
- 0, timeout mein state set nahi hota
- 1
- 2
@answer 3
@explain React 18 se automatic batching timeouts, promises aur native handlers mein bhi hoti hai. React 17 (legacy root) mein 3 hote.
:::

::: quiz
@q `{items.length && <List items={items} />}` jab `items` khaali array hai, screen pe kya dikhega?
@options
- Kuch nahi
- `0`
- `false`
- Error
@answer 2
@explain `0 && x` ka result `0` hai, aur React numbers render karta hai. Sirf `null`, `undefined`, `true`, `false` kuch render nahi karte. Fix: `items.length > 0 && ...`.
:::

::: quiz
@q "Virtual DOM" ke baare mein kaunsa statement sabse sahi hai?
@options
- Ye real DOM operations se hamesha tez hai
- React har render pe poora DOM dobara banata hai, VDOM bas cache hai
- Ye declarative rendering ko practical banata hai: naya tree describe karo, React diff karke sirf zaroori DOM changes batched commit karta hai
- Ye browser ka built-in feature hai
@answer 3
@explain VDOM extra kaam hai, par naive full re-render se bahut sasta, aur developer ko `UI = f(state)` model deta hai. Hand-written minimal DOM update usse tez ya barabar hoga.
:::
