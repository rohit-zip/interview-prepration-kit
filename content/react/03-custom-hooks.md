# Custom hooks

[Hooks deep dive](#/topic/react-02) mein tumne dekha ki `useState`, `useEffect`, `useRef` andar kaise kaam karte hain. Ab unhe **jodkar apne hooks** banana seekhte hain. Custom hook React ka sabse simple idea hai (bas ek function jo hooks call karta hai), par interviews mein ye bahut aata hai, kyunki ek chhote se `useDebounce` ya `useFetch` mein closures, effects ka cleanup, race conditions, refs aur TypeScript sab ek saath test ho jaate hain. Aage: custom hook kya hai aur kyun woh **logic share karta hai, state nahi**; `use` naming aur lint usse kyun jude hain; hook ka API kaise design karein (tuple vs object, stable callbacks, options object); phir interview ke favourite hooks ek-ek karke, har ek runnable demo aur edge cases ke saath: `useToggle`, `usePrevious`, `useDebounce`, `useDebouncedCallback`, `useThrottledCallback`, `useLocalStorage`, `useFetch`, `useInterval`, `useEventListener`, `useOnClickOutside`, `useMediaQuery`, `useWindowSize`, `useInView`; phir `renderHook` se testing, generic TypeScript hooks, composition, common mistakes aur traps. Saare `tsx run dom` demos jsdom ke andar React 19.3 ke **development build** pe chalaye gaye hain (`next dev` jaisa), output Node ke `console.log` format mein hai.

## Custom hook kya hai

Custom hook ek normal JavaScript function hai jiska naam `use` se shuru hota hai aur jo andar doosre hooks call karta hai. Bas. Koi special API nahi, koi registration nahi. React ke liye ye function exist hi nahi karta: jab component render hota hai aur woh `useCounter()` call karta hai, toh React ko sirf andar wale `useState` calls dikhte hain, jaise tumne woh code seedha component mein likha ho.

Sabse important baat: **custom hook logic share karta hai, state nahi**. Do components ek hi hook use karein toh dono ko apni-apni alag state milti hai:

```tsx run dom
import { useState } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';

// A custom hook: a plain function whose name starts with "use" and that calls other hooks
function useCounter(initial = 0) {
  const [count, setCount] = useState(initial);
  const increment = () => setCount(c => c + 1);
  return { count, increment };
}

function LikeButton() {
  const { count, increment } = useCounter();
  return <button onClick={increment}>likes: {count}</button>;
}

function CartButton() {
  const { count, increment } = useCounter(10);
  return <button onClick={increment}>cart: {count}</button>;
}

render(
  <>
    <LikeButton />
    <LikeButton />
    <CartButton />
  </>,
);
const [firstLike] = screen.getAllByText(/likes/);
fireEvent.click(firstLike);
fireEvent.click(firstLike);
fireEvent.click(screen.getByText(/cart/));
console.log(screen.getAllByRole('button').map(b => b.textContent).join(' | '));
```

```output
likes: 2 | likes: 0 | cart: 11
```

Pehle `LikeButton` pe do click hue, doosra `LikeButton` 0 pe hi raha. Kyun? State **component instance (fiber)** mein rehti hai, hook mein nahi. Har component jab `useCounter()` call karta hai toh uske andar ka `useState` us component ki hook list mein ek naya slot leta hai ([react-02](#/topic/react-02)). Mental model: hook call ko "copy-paste" samjho. `useCounter` ka body us component ke andar inline likha hua maan lo; jo usse hota, wahi hota hai.

Java side se dekho toh custom hook ek **helper method** jaisa hai jo caller ke `this` pe fields bana deta hai. Spring ke ek singleton bean jaisa nahi, jahan sab callers ek hi object share karte hain. Agar sach mein state share karni hai (cart count header aur checkout dono mein), toh woh state kisi **ek jagah** rehni chahiye: common parent (lift state up), Context, ya ek store. Ye hook se state share karna nahi, store se karna hai. Chhota example jahan hook ek module-level store ko padhta hai:

```tsx run dom
import { useSyncExternalStore } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';

// The state lives OUTSIDE React, in one module-level store
let cartCount = 0;
const listeners = new Set<() => void>();
const cartStore = {
  add() {
    cartCount++;
    listeners.forEach(notify => notify());
  },
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  getSnapshot: () => cartCount,
};

// The hook shares the LOGIC of reading the store; the store shares the STATE
function useCartCount() {
  return useSyncExternalStore(cartStore.subscribe, cartStore.getSnapshot);
}

function Header() {
  return <span>header: {useCartCount()}</span>;
}
function Checkout() {
  const count = useCartCount();
  return <button onClick={cartStore.add}>checkout: {count}</button>;
}

render(<><Header /><Checkout /></>);
fireEvent.click(screen.getByRole('button'));
fireEvent.click(screen.getByRole('button'));
console.log(screen.getByText(/header/).textContent, '|', screen.getByRole('button').textContent);
```

```output
header: 2 | checkout: 2
```

Ab dono ek hi number dikha rahe hain, kyunki state ek jagah hai. Zustand, Redux (`react-redux`) aur TanStack Query andar yahi pattern use karte hain: ek external store + `useSyncExternalStore` wala hook. Detail [react-06](#/topic/react-06) mein.

### Custom hook kab banao

Rule of thumb: jab tum **ek hi hook-combination** do-teen components mein copy kar rahe ho, ya jab component ka "kaise" (timer lagao, listener hatao, request cancel karo) uske "kya" (search results dikhao) ko dhak raha ho. Hook ek naam deta hai: `useDebounce(query, 300)` padhte hi intent samajh aata hai, `useEffect` + `setTimeout` + `clearTimeout` ke 8 lines padhkar nahi.

| Achha custom hook | Bura custom hook |
|---|---|
| Ek kaam, naam se clear: `useOnlineStatus`, `useDebounce` | `useDashboard` jo 20 cheezein return kare |
| Concrete use case pe based (`useChatRoom(roomId)`) | Lifecycle wrappers: `useMount(fn)`, `useUpdateEffect` jo bas `useEffect` chhupate hain |
| Cleanup andar sambhalta hai | Caller pe chhod deta hai ki "unmount pe `stop()` call karna" |
| Stable return values deta hai | Har render naye functions/objects |

::: note
React docs khud `useMount`-type wrappers se mana karte hain: woh dependency array ko chhupa dete hain, toh lint tumhari missing dependency nahi pakad paata. Custom hook ka kaam abstraction dena hai, effects ko "lifecycle methods" mein badalna nahi.
:::

## `use` naming: sirf convention nahi

Hook ka naam `use` + capital letter (`useCart`, `useOnlineStatus`). Ye teen wajah se zaroori hai:

1. **Lint rules isi pe chalte hain.** `eslint-plugin-react-hooks` ka `rules-of-hooks` rule sirf do jagah hook calls allow karta hai: components (naam capital letter se) aur hooks (naam `use` se). Tumne `getCounter()` ke andar `useState` call kiya toh lint error: hook ek aisi function mein call hua jo na component hai na hook. Naam se hi lint pehchanta hai kahan rules lagane hain.
2. **React Compiler** bhi naming se samajhta hai ki kaunsa call hook hai ([react-04](#/topic/react-04)). React Compiler 1.0 ke saath `eslint-plugin-react-hooks` ke `recommended` preset mein compiler-powered rules bhi aa gaye (v6 se flat config default hai), jo render ke dauraan ref padhna, render mein setState jaise patterns pakadte hain.
3. **Padhne wale ke liye signal**: `use` dekhkar pata chalta hai ki is function ke andar state/effects ho sakte hain, toh ise condition ya loop mein call nahi kar sakte.

Ulta bhi utna hi important hai: **jo function koi hook call nahi karta, uska naam `use` se mat rakho.** `useFormatPrice(amount)` agar andar sirf `Intl.NumberFormat` chalata hai, toh `use` prefix bina wajah ki restrictions laga deta hai (ab ise `if` ke andar ya loop mein call nahi kar sakte). Plain function `formatPrice` rakho.

Rules of hooks ka quick recap (depth [react-02](#/topic/react-02) mein):

- Hooks sirf **top level** pe: `if`, loop, early `return` ke baad, ya nested function ke andar nahi.
- Sirf **React functions** se: components ya custom hooks. Normal functions, class components ya event handlers se nahi.
- Exception: React 19 ka `use()` API condition ke andar call ho sakta hai ([react-08](#/topic/react-08)). Baaki sab hooks nahi.

Rule kyun hai: React hooks ko **call order** se pehchanta hai, naam se nahi. Agar ek render mein hook ek condition ki wajah se skip hua, toh baaki sab slots khisak jaate hain:

```tsx run dom
import { useState } from 'react';
import { renderHook } from '@testing-library/react';

function useFilters(showAdvanced: boolean) {
  if (showAdvanced) {
    useState('advanced');                  // BUG: a hook inside a condition
  }
  const [query] = useState('shoes');
  return query;
}

const { result, rerender } = renderHook(({ advanced }) => useFilters(advanced), {
  initialProps: { advanced: false },
});
console.log('first render:', result.current);
try {
  rerender({ advanced: true });            // now there is one more hook than last time
} catch (e) {
  console.log('second render threw:', (e as Error).message.split('.')[0]);
}
```

```output
first render: shoes
second render threw: Should have a queue
```

Pehle render mein ek hi `useState` tha. Doosre render mein ek extra `useState` pehle aa gaya, toh React ka slot-matching toot gaya aur dev build ne error phenka (stderr pe "React has detected a change in the order of Hooks" warning bhi aati hai). Fix: hook hamesha call karo, condition uske **andar** ya uske result pe lagao.

## Hook ka API design karna

Custom hook ek chhota sa public API hai. Teen decisions sabse zyada matter karte hain.

### Tuple return karo ya object?

| | Tuple `[value, setter]` | Object `{ data, error, isLoading }` |
|---|---|---|
| Kab | 2 values, aur caller unhe aksar **rename** karega | 3+ values, ya caller ko sirf kuch chahiye |
| Example | `const [isOpen, toggleOpen] = useToggle()` | `const { data, error } = useFetch(url)` |
| Rename | Free: `const [dark, toggleDark] = ...` | `const { data: user } = ...` (thoda lamba) |
| Order yaad rakhna | Padta hai | Nahi |
| Naya field add karna | Order tootne ka darr | Aasaan, backward compatible |
| TypeScript | `as const` zaroori (neeche Trap dekho) | Seedha infer hota hai |

`useState` jaisa feel chahiye toh tuple; zyada cheezein hain toh object. Ek hi component mein hook do baar use hoga (do toggles), toh tuple rename mein aasaan hai.

### Stable references return karo

Hook jo function ya object return karta hai, woh caller ke `useEffect` deps, `useMemo` deps ya `memo` child ke props mein ja sakta hai. Agar woh har render naya bane, toh caller ka effect har render dobara chalega:

```tsx run dom
import { useCallback, useEffect, useMemo, useState } from 'react';
import { renderHook } from '@testing-library/react';

function useToggleUnstable() {
  const [on, setOn] = useState(false);
  const toggle = () => setOn(v => !v);        // a new function on every render
  return { on, toggle };                        // a new object on every render
}

function useToggleStable() {
  const [on, setOn] = useState(false);
  const toggle = useCallback(() => setOn(v => !v), []);    // same function every render
  return useMemo(() => ({ on, toggle }), [on, toggle]);   // new object only when `on` changes
}

function measure(name: string, useToggleHook: () => { on: boolean; toggle: () => void }) {
  let effectRuns = 0;
  const { rerender } = renderHook(() => {
    const t = useToggleHook();
    useEffect(() => { effectRuns++; }, [t.toggle]);   // e.g. a keyboard shortcut that calls toggle
    return t;
  });
  rerender();
  rerender();
  rerender();
  console.log(`${name}: effect ran ${effectRuns} times in 4 renders`);
}

measure('unstable', useToggleUnstable);
measure('stable  ', useToggleStable);
```

```output
unstable: effect ran 4 times in 4 renders
stable  : effect ran 1 times in 4 renders
```

Library-quality hooks returned functions ko `useCallback` aur returned objects ko `useMemo` mein lapet-te hain, kyunki unhe pata nahi caller unke saath kya karega. App ke andar ek-baar wale hooks mein ye zaroori nahi; aur agar project **React Compiler** use karta hai toh ye memoization compiler khud kar deta hai ([react-04](#/topic/react-04)). `useState` ka setter aur `useRef` object React khud stable rakhta hai, unhe wrap karne ki zaroorat nahi.

### Options object, boolean flags nahi

```tsx
import { useEffect, useState } from 'react';

// Hard to read at the call site: what do true and false mean?
//   useDebouncedQueryFlags(query, 300, true, false)

type DebounceOptions = { delay?: number; flushOnClear?: boolean };

// Readable and easy to extend later
export function useDebouncedQuery(query: string, { delay = 300, flushOnClear = false }: DebounceOptions = {}) {
  const [debounced, setDebounced] = useState(query);
  useEffect(() => {
    const wait = flushOnClear && query === '' ? 0 : delay;   // clearing the box should not wait
    const id = setTimeout(() => setDebounced(query), wait);
    return () => clearTimeout(id);
  }, [query, delay, flushOnClear]);   // primitives in deps, not the options object
  return debounced;
}
```

Dhyaan: caller `useDebouncedQuery(q, { delay: 300 })` likhta hai toh **har render naya options object** banta hai. Isliye options ko destructure karke **primitives** deps mein daalo, poora object nahi. Required, pehle aane wali cheezein positional rakho (`value`, `url`), optional config ek object mein.

## Interview favourites, ek-ek karke

Har hook ke saath: implementation, runnable demo, aur woh edge case jo interviewer poochhta hai. Demos `renderHook` use karte hain: ye ek chhota test component banata hai jo tumhara hook call karta hai, aur `result.current` mein latest return value deta hai (testing section neeche).

### `useToggle`

```tsx run dom
import { useCallback, useState } from 'react';
import { renderHook, act } from '@testing-library/react';

function useToggle(initial = false) {
  const [on, setOn] = useState(initial);
  const toggle = useCallback(() => setOn(v => !v), []);   // functional update: never stale
  return [on, toggle, setOn] as const;                     // setOn for "force open/close"
}

// The buggy version reads `on` from the render's closure
function useToggleBuggy(initial = false) {
  const [on, setOn] = useState(initial);
  const toggle = () => setOn(!on);
  return [on, toggle] as const;
}

const good = renderHook(() => useToggle());
act(() => {
  good.result.current[1]();
  good.result.current[1]();          // two toggles in the same event
});
console.log('functional update, toggled twice ->', good.result.current[0]);

const buggy = renderHook(() => useToggleBuggy());
act(() => {
  buggy.result.current[1]();
  buggy.result.current[1]();
});
console.log('setOn(!on), toggled twice        ->', buggy.result.current[0]);

act(() => good.result.current[2](true));
console.log('setOn(true)                      ->', good.result.current[0]);
```

```output
functional update, toggled twice -> false
setOn(!on), toggled twice        -> true
setOn(true)                      -> true
```

Do toggles ke baad `false` aana chahiye. Buggy version mein dono calls ne us render ka `on = false` padha, dono ne `setOn(true)` bheja. Ye wahi stale closure hai jo [js-02](#/topic/js-02) mein dekha: har render ka apna `on`. Functional update `v => !v` hamesha latest queued value pe chalta hai.

Edge case: `onClick={toggle}` likhoge toh React `toggle(event)` call karega. Agar tumhara toggle `toggle(next?: boolean)` jaisa hai aur `next ?? !v` karta hai, toh state mein **event object** chala jaayega. TypeScript yahan bacha leta hai (`MouseEvent` boolean ko assign nahi hota), plain JS mein nahi. Isliye toggle ko bina argument rakho aur explicit value ke liye `setOn` do.

### `usePrevious`

"Pichhle render ki value chahiye" (price badha ya ghata, animation direction). Classic implementation ref + effect hai:

```tsx run dom
import { useEffect, useRef, useState } from 'react';
import { renderHook } from '@testing-library/react';

// Classic: the value from the previous RENDER
function usePrevious<T>(value: T): T | undefined {
  const ref = useRef<T | undefined>(undefined);
  useEffect(() => {
    ref.current = value;             // runs after the render is committed
  });
  return ref.current;                // still holds the value from the last render
}

// React docs style: the previous DIFFERENT value, kept in state
function usePreviousDistinct<T>(value: T): T | undefined {
  const [current, setCurrent] = useState(value);
  const [previous, setPrevious] = useState<T | undefined>(undefined);
  if (!Object.is(value, current)) {  // adjusting state during render, guarded by a condition
    setPrevious(current);
    setCurrent(value);
  }
  return previous;
}

const { result, rerender } = renderHook(({ price }) => [usePrevious(price), usePreviousDistinct(price)], {
  initialProps: { price: 100 },
});
const show = (step: string) =>
  console.log(`${step.padEnd(28)} ref: ${result.current[0]}, distinct: ${result.current[1]}`);

show('render 1, price 100');
rerender({ price: 120 });
show('render 2, price 120');
rerender({ price: 120 });          // re-render for some other reason
show('render 3, price 120 again');
rerender({ price: 90 });
show('render 4, price 90');
```

```output
render 1, price 100          ref: undefined, distinct: undefined
render 2, price 120          ref: 100, distinct: 100
render 3, price 120 again    ref: 120, distinct: 100
render 4, price 90           ref: 120, distinct: 120
```

Do cheezein dekho:

- **Ref version "pichhla render" deta hai, "pichhli value" nahi.** Render 3 kisi aur wajah se hua (parent re-render), toh ref ab `120` deta hai, jo current ke barabar hai. Agar tum "price badha?" `price > prev` se check kar rahe the, toh render 3 pe galat jawab. Interview mein ye farak bolo.
- **Distinct version** value badalne pe hi `previous` update karta hai, toh render 3 pe bhi `100` (asli pichhli price). Render ke dauraan `setPrevious` call karna yahan allowed hai kyunki woh **isi component** ki state hai aur ek condition se guarded hai: React current render ka result phenk ke turant dobara render karta hai, children tak galat value nahi pahunchti. Ye React docs ka "storing information from previous renders" pattern hai.

Ek aur point: ref version render ke dauraan `ref.current` **padhta** hai. React Compiler ke lint rules (`eslint-plugin-react-hooks` recommended) render mein ref read/write pe warn karte hain, kyunki ref ki value render ke result ko affect kare toh compiler us render ko safely skip/memoize nahi kar sakta. State wala version compiler-friendly hai. Interview mein dono likh sakte ho, bas trade-off bolo.

### `useDebounce`: value ko debounce karna

Debounce ka algorithm [js-10](#/topic/js-10) mein detail mein hai; React mein do flavours chahiye. Pehla: **value** debounce karo (search box ki query), aur jab debounced value badle tab effect mein fetch karo. Implementation mein effect ka cleanup hi debounce hai:

```tsx run dom
import { useEffect, useState } from 'react';
import { renderHook, act } from '@testing-library/react';

let timersFired = 0;                      // only for the demo

function useDebounce<T>(value: T, delay = 300): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => {
      timersFired++;
      setDebounced(value);
    }, delay);
    return () => clearTimeout(id);        // a new value (or unmount) cancels the pending timer
  }, [value, delay]);
  return debounced;
}

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

const { result, rerender, unmount } = renderHook(({ q }) => useDebounce(q, 100), {
  initialProps: { q: '' },
});
for (const q of ['r', 're', 'rea', 'reac', 'react']) rerender({ q });   // fast typing
console.log('right after typing:', JSON.stringify(result.current));

await act(() => sleep(250));
console.log('after the pause   :', JSON.stringify(result.current), '| timers fired:', timersFired);

rerender({ q: 'react hooks' });
unmount();                                // the user leaves before the delay
await sleep(250);
console.log('after unmount     : timers fired:', timersFired);
```

```output
right after typing: ""
after the pause   : "react" | timers fired: 1
after unmount     : timers fired: 1
```

Mount pe `''` ke liye timer laga; har rerender ne pichhle effect ka cleanup chalaya (`clearTimeout`) aur naya timer lagaya. 5 keystrokes, par sirf aakhri timer (`'react'`) fire hua: **ek** state update, ek fetch. Unmount ke baad bhi cleanup ne pending timer hata diya, toh unmounted component pe koi update nahi. `await act(...)` isliye ki timer ke andar ka `setDebounced` React ke `act` ke andar process ho aur `result.current` updated mile (testing section dekho).

Edge cases jo interviewer poochhta hai:

- **Pehla render**: debounced value turant initial value hoti hai (yahan `''`), delay ke baad nahi. Agar initial pe fetch nahi chahiye toh caller `if (!debounced) return` karega.
- **`delay` badla** toh timer restart hota hai (woh deps mein hai).
- **Object value**: `useDebounce({ q, page })` har render naya object hai, toh har render timer restart hoga aur value kabhi settle nahi hogi agar parent baar-baar render ho. Primitives debounce karo, ya object ko `useMemo` karo.

### `useDebouncedCallback`: function ko debounce karna

Doosra flavour: **callback** debounce karo (autosave, analytics event). Yahan teen traps hain: har render naya debounced function (kuch debounce hi nahi hota, [js-10](#/topic/js-10) "React mein debounce"), **stale callback** (debounced function ne pehle render ka callback pakad liya), aur unmount ke baad call.

```tsx run dom
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { renderHook, act } from '@testing-library/react';

// BUG: created once with the FIRST callback, so it calls a stale closure forever
function useDebouncedCallbackStale<A extends unknown[]>(callback: (...args: A) => void, delay: number) {
  return useMemo(() => {
    let id: ReturnType<typeof setTimeout> | undefined;
    return (...args: A) => {
      clearTimeout(id);
      id = setTimeout(() => callback(...args), delay);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the bug on purpose
  }, [delay]);
}

function useDebouncedCallback<A extends unknown[]>(callback: (...args: A) => void, delay: number) {
  const callbackRef = useRef(callback);
  useLayoutEffect(() => {
    callbackRef.current = callback;                 // always remember the latest callback
  });
  const timerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timerRef.current), []);   // cancel on unmount

  return useMemo(() => {
    const debounced = (...args: A) => {
      clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => callbackRef.current(...args), delay);
    };
    debounced.cancel = () => clearTimeout(timerRef.current);
    return debounced;
  }, [delay]);                                       // stable identity unless delay changes
}

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

for (const [name, useHook] of [['stale', useDebouncedCallbackStale], ['fixed', useDebouncedCallback]] as const) {
  // The callback closes over `docId`, which changes between renders
  const { result, rerender, unmount } = renderHook(
    ({ docId }) => useHook((text: string) => console.log(`  ${name}: save "${text}" to ${docId}`), 50),
    { initialProps: { docId: 'doc-1' } },
  );
  const first = result.current;
  rerender({ docId: 'doc-2' });                     // the user switched documents
  console.log(`${name}: same function after re-render?`, first === result.current);
  result.current('hel');
  result.current('hello');
  await act(() => sleep(120));

  result.current('unsaved');
  unmount();                                         // leave before the delay
  await sleep(120);
}
```

```output
stale: same function after re-render? true
  stale: save "hello" to doc-1
  stale: save "unsaved" to doc-1
fixed: same function after re-render? true
  fixed: save "hello" to doc-2
```

Stale version ne `doc-2` pe hote hue bhi `doc-1` mein save kiya: `useMemo` ne pehle render ka `callback` pakad ke rakha, aur woh closure purana `docId` dekhta hai. Ye data corruption type bug hai. Fixed version mein debounced function **stable** hai (same identity, toh `memo` children ya effect deps ke liye safe), aur woh hamesha `callbackRef.current` call karta hai, jo latest render ka callback hai. Unmount pe `"unsaved"` wala call fixed version ne cancel kar diya; stale version ke paas unmount cleanup nahi tha, toh woh component jaane ke baad bhi chala.

Ref update ke baare mein do baatein:

- `callbackRef.current = callback` ko render ke beech mein mat likho. Render pure hona chahiye: concurrent rendering mein ek render discard bhi ho sakta hai, aur compiler lint render mein ref write pe warn karta hai. `useLayoutEffect` (ya `useInsertionEffect`) commit ke turant baad chalta hai, kisi bhi user event se pehle, toh handler ko hamesha latest callback milta hai.
- React 19.2 ka **`useEffectEvent`** bhi "latest callback" deta hai, par uska contract hai: sirf **effects ke andar se** call karo. Debounced callback event handlers se call hota hai, toh yahan ref pattern sahi hai. `useInterval` aur `useEventListener` mein (jahan callback effect ke andar subscribe hota hai) `useEffectEvent` fit hai, neeche dekhoge.

::: tip
Production mein aksar `use-debounce` package ya lodash `debounce` + upar wala ref pattern milta hai. Interview mein "library use karunga" theek hai, par ye teen cheezein bolni aani chahiye: stable identity, latest callback, unmount pe cancel. Ek aur follow-up: `flush()` (pending call abhi chala do, jaise page chhodte waqt autosave).
:::

### `useThrottledCallback`

Throttle = "har `interval` mein max ek call" (scroll, resize, mouse move, "save" button spam). Leading + trailing version: pehla call turant, window ke andar aaye calls mein se **aakhri** wala window khatam hone pe:

```tsx run dom
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { renderHook, act } from '@testing-library/react';

function useThrottledCallback<A extends unknown[]>(callback: (...args: A) => void, interval: number) {
  const callbackRef = useRef(callback);
  useLayoutEffect(() => {
    callbackRef.current = callback;
  });
  const timerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const pendingRef = useRef<A | null>(null);        // latest args seen during the window
  useEffect(() => () => clearTimeout(timerRef.current), []);

  return useMemo(() => {
    const endWindow = () => {
      if (pendingRef.current) {                       // trailing call with the latest args
        const args = pendingRef.current;
        pendingRef.current = null;
        callbackRef.current(...args);
        timerRef.current = setTimeout(endWindow, interval);   // that call opens a new window
      } else {
        timerRef.current = undefined;
      }
    };
    return (...args: A) => {
      if (timerRef.current === undefined) {
        callbackRef.current(...args);                 // leading call
        timerRef.current = setTimeout(endWindow, interval);
      } else {
        pendingRef.current = args;                    // remember only the latest
      }
    };
  }, [interval]);
}

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
const { result } = renderHook(() =>
  useThrottledCallback((y: number) => console.log('  handle scrollY =', y), 80));

console.log('burst 1: scrollY 10, 20, 30, 40');
for (const y of [10, 20, 30, 40]) result.current(y);
await act(() => sleep(250));

console.log('burst 2: scrollY 500');
result.current(500);
await act(() => sleep(250));
```

```output
burst 1: scrollY 10, 20, 30, 40
  handle scrollY = 10
  handle scrollY = 40
burst 2: scrollY 500
  handle scrollY = 500
```

Burst 1 mein 4 calls the: `10` turant (leading), `20` aur `30` drop, `40` window khatam hone pe (trailing). Trailing call kyun zaroori hai: scroll ki **final** position handle honi chahiye, warna UI 10 pe atka rahega jabki user 40 pe hai. Burst 2 window band hone ke baad aaya toh phir leading. Value-based variant (`useThrottle(value, ms)`) bhi isi tarah state + effect se banta hai. Scroll/resize ke liye aksar `requestAnimationFrame` throttle behtar hai (har frame max ek update), [js-10](#/topic/js-10) mein hai.

### `useLocalStorage<T>`

`useState` jaisa API, par value `localStorage` mein persist ho. Interview mein ye checklist ka hook hai, kyunki isme paanch edge cases chhupe hain:

1. **Lazy initial state**: `localStorage.getItem` + `JSON.parse` har render pe nahi, sirf pehli baar (`useState(() => ...)`).
2. **Corrupted JSON** ya blocked storage (Safari private mode, quota full): `try/catch`, warna poora page crash.
3. **SSR**: Next.js mein client component bhi pehle server pe render hota hai, jahan `window` hai hi nahi. `typeof window === 'undefined'` guard.
4. **Functional updates**: `setValue(prev => ...)` bhi chalna chahiye.
5. **Tabs ke beech sync**: doosre tab mein value badli toh `window` pe `storage` event aata hai.

```tsx run dom
import { useEffect, useState } from 'react';
import { renderHook, act } from '@testing-library/react';

function readStored<T>(key: string, fallback: T): T {
  if (typeof window === 'undefined') return fallback;       // server render: no localStorage
  try {
    const raw = window.localStorage.getItem(key);
    return raw === null ? fallback : (JSON.parse(raw) as T);
  } catch {
    return fallback;                                          // corrupted JSON or storage blocked
  }
}

function useLocalStorage<T>(key: string, initialValue: T) {
  const [value, setValue] = useState<T>(() => readStored(key, initialValue));   // lazy: runs once

  useEffect(() => {                                            // persist after every change
    try {
      window.localStorage.setItem(key, JSON.stringify(value));
    } catch {
      /* quota exceeded or private mode: keep the in-memory value */
    }
  }, [key, value]);

  useEffect(() => {                                            // another TAB changed the same key
    const onStorage = (e: StorageEvent) => {
      if (e.storageArea !== window.localStorage || e.key !== key) return;
      setValue(readStored(key, initialValue));
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [key, initialValue]);

  return [value, setValue] as const;                           // setValue accepts T or (prev: T) => T
}

localStorage.setItem('theme', '{oops not json');              // a corrupted value from an old release
const { result } = renderHook(() => useLocalStorage('theme', 'light'));
console.log('1. corrupted JSON -> fallback:', result.current[0]);

act(() => result.current[1]('dark'));
console.log('2. after set:', result.current[0], '| stored raw:', localStorage.getItem('theme'));

const cart = renderHook(() => useLocalStorage<string[]>('cart', []));
act(() => cart.result.current[1](items => [...items, 'pen']));
act(() => cart.result.current[1](items => [...items, 'ink']));
console.log('3. functional updates:', cart.result.current[0], '| stored raw:', localStorage.getItem('cart'));

// Simulate another tab writing the key: the browser fires "storage" only in OTHER tabs
localStorage.setItem('theme', '"solarized"');
act(() => {
  window.dispatchEvent(new StorageEvent('storage', {
    key: 'theme', newValue: '"solarized"', storageArea: localStorage,
  }));
});
console.log('4. after a storage event from another tab:', result.current[0]);

// Two hooks with the same key in the SAME tab do not see each other's writes
const a = renderHook(() => useLocalStorage('lang', 'en'));
const b = renderHook(() => useLocalStorage('lang', 'en'));
act(() => a.result.current[1]('hi'));
console.log('5. same tab: a =', a.result.current[0], '| b =', b.result.current[0]);
```

```output
1. corrupted JSON -> fallback: light
2. after set: dark | stored raw: "dark"
3. functional updates: [ 'pen', 'ink' ] | stored raw: ["pen","ink"]
4. after a storage event from another tab: solarized
5. same tab: a = hi | b = en
```

Line 5 sabse interesting hai: `storage` event **sirf doosre tabs/documents** mein fire hota hai, jis tab ne likha usme nahi. Toh ek hi page pe do components same key use karein toh woh out of sync ho jaate hain. Fix: ek module-level store (listeners ka `Set`) jo same-tab writes pe sabko notify kare, aur `storage` event pe bhi, aur use `useSyncExternalStore` se padho (upar ka cart store pattern). `usehooks-ts` jaisi libraries custom event dispatch karke yahi karti hain.

Aur edge cases jo bolne layak hain:

- **`key` badli** toh `useState` ka lazy initializer dobara nahi chalta: state purani key ki value rakhegi. Component ko `key={storageKey}` dekar remount karo, ya key change pe state reset karo.
- **`initialValue` object/array** ho (`[]`) toh woh har render naya hai, toh `storage` wala effect har render re-subscribe karega. Kaam karega par fizool; module-level constant pass karo ya ref mein rakho.
- **Kya store karna**: localStorage sync, synchronous aur ~5 MB string-only hai, aur har JS (XSS) use padh sakta hai. Auth tokens yahan mat rakho; httpOnly cookie better ([js-11](#/topic/js-11)).

#### SSR aur hydration mismatch

`typeof window` guard sirf **crash** rokta hai, mismatch nahi. Next.js mein ye hota hai: server pe `window` nahi, toh HTML mein `'light'` render hua. Browser mein hydration ke waqt lazy initializer `'dark'` padhta hai. Pehla client render server HTML se alag, toh React **hydration mismatch** report karta hai. Options:

| Approach | Kaise | Trade-off |
|---|---|---|
| Effect mein padho | Pehle `initialValue` render karo, mount ke baad `useEffect` mein storage padho | Mismatch nahi, par ek frame ke liye default dikhta hai (flash) |
| `useSyncExternalStore` | `getServerSnapshot` = default; React hydration ke time server snapshot use karta hai, phir client snapshot pe re-render | Mismatch nahi, same flash, par clean API |
| Cookie | Server cookie padh ke sahi value render kare | Flash nahi; sabse achha theme/locale ke liye |
| Inline script | `<head>` mein chhota script jo paint se pehle `<html class="dark">` set kare | Flash nahi; `next-themes` yahi karta hai |

```tsx
'use client';
import { useSyncExternalStore } from 'react';

function subscribe(onChange: () => void) {
  window.addEventListener('storage', onChange);
  return () => window.removeEventListener('storage', onChange);
}

// Returns the raw string, so the snapshot is a primitive and stays stable between calls
export function useStoredTheme(): string {
  return useSyncExternalStore(
    subscribe,
    () => window.localStorage.getItem('theme') ?? 'light',   // client snapshot
    () => 'light',                                            // server snapshot (and during hydration)
  );
}
```

### `useFetch`: loading, error, data, aur race conditions

Har frontend interview ka classic: "ek `useFetch(url)` likho". Basic version 10 lines ka hai; interviewer asli mein ye dekhta hai ki tum **race condition** pakadte ho ya nahi. Scenario: user profile 1 khola (slow response), turant profile 2 khola (fast response). Profile 2 ka data aaya, phir profile 1 ka **purana** response aaya aur usne overwrite kar diya. Screen pe URL `/users/2`, data user 1 ka.

```tsx run dom
import { useEffect, useState } from 'react';
import { renderHook, act } from '@testing-library/react';

type User = { id: number; name: string };
const log: string[] = [];
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

// A fake API: user 1 is slow, user 2 is fast. It respects an AbortSignal like fetch() does.
function fetchUser(url: string, signal?: AbortSignal): Promise<User> {
  const id = Number(url.split('/').pop());
  log.push(`start ${url}`);
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      log.push(`response ${url}`);
      resolve({ id, name: id === 1 ? 'Asha' : 'Ravi' });
    }, id === 1 ? 120 : 30);
    signal?.addEventListener('abort', () => {
      clearTimeout(timer);
      log.push(`aborted ${url}`);
      reject(new DOMException('Aborted', 'AbortError'));
    });
  });
}

// BUG: no cleanup, whichever response arrives LAST wins
function useFetchNaive(url: string) {
  const [data, setData] = useState<User | null>(null);
  useEffect(() => {
    fetchUser(url).then(setData);
  }, [url]);
  return data;
}

// FIX: abort the old request and ignore anything that still arrives for it
function useFetchSafe(url: string) {
  const [data, setData] = useState<User | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    let ignore = false;
    fetchUser(url, controller.signal).then(
      user => { if (!ignore) setData(user); },
      (err: unknown) => { if (!controller.signal.aborted) console.log('real error', err); },
    );
    return () => {
      ignore = true;              // correctness, even if the API ignores the signal
      controller.abort();         // saves bandwidth and server work
    };
  }, [url]);
  return data;
}

for (const [name, useHook] of [['naive', useFetchNaive], ['safe ', useFetchSafe]] as const) {
  log.length = 0;
  const { result, rerender } = renderHook(({ url }) => useHook(url), { initialProps: { url: '/users/1' } });
  rerender({ url: '/users/2' });                  // the user clicks the next profile quickly
  await act(() => sleep(200));
  console.log(`${name}: url /users/2 shows ${result.current?.name} | ${log.join(', ')}`);
}
```

```output
naive: url /users/2 shows Asha | start /users/1, start /users/2, response /users/2, response /users/1
safe : url /users/2 shows Ravi | start /users/1, aborted /users/1, start /users/2, response /users/2
```

Naive mein `/users/1` ka response baad mein aaya aur jeet gaya. Safe mein `url` badalte hi purane effect ka cleanup chala: request abort, aur `ignore = true`. Dono kyun? `abort()` network bachata hai, par kuch APIs signal support nahi karti (ya response abort se pehle hi aa chuka hota hai), toh `ignore` flag correctness ki guarantee hai. React docs bhi yahi `ignore` pattern sikhate hain.

#### Ek poora `useFetch<T>`: status ke saath, aur Strict Mode

```tsx run dom
import { StrictMode, useEffect, useState } from 'react';
import { renderHook, act } from '@testing-library/react';

type FetchState<T> =
  | { status: 'loading'; data?: undefined; error?: undefined }
  | { status: 'success'; data: T; error?: undefined }
  | { status: 'error'; data?: undefined; error: Error };

type Loader<T> = (url: string, signal: AbortSignal) => Promise<T>;

function useFetch<T>(url: string, load: Loader<T>): FetchState<T> {
  // Remember WHICH url the result belongs to, so a new url is "loading" without a setState in the effect
  const [result, setResult] = useState<{ url: string; state: FetchState<T> } | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    let ignore = false;
    load(url, controller.signal).then(
      data => { if (!ignore) setResult({ url, state: { status: 'success', data } }); },
      (error: unknown) => {
        if (ignore) return;
        setResult({ url, state: { status: 'error', error: error instanceof Error ? error : new Error(String(error)) } });
      },
    );
    return () => {
      ignore = true;
      controller.abort();
    };
  }, [url, load]);                     // `load` must be stable: a module-level function or useCallback

  if (result === null || result.url !== url) return { status: 'loading' };   // derived, never stale
  return result.state;
}

// The loader: a fake fetch that respects the signal
const calls: string[] = [];
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
async function loadJson(url: string, signal: AbortSignal): Promise<{ title: string }> {
  calls.push(url);
  await sleep(20);
  if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
  if (url.endsWith('/404')) throw new Error('HTTP 404');
  return { title: `post at ${url}` };
}

const { result, rerender } = renderHook(({ url }) => useFetch(url, loadJson), {
  initialProps: { url: '/posts/1' },
  wrapper: StrictMode,                // like next dev: effects run, clean up, and run again
});
console.log('1.', result.current.status);
await act(() => sleep(60));
console.log('2.', result.current.status, result.current.data);

rerender({ url: '/posts/404' });
console.log('3.', result.current.status, '(no stale post shown while loading)');
await act(() => sleep(60));
console.log('4.', result.current.status, result.current.error?.message);
console.log('requests started:', calls);
```

```output
1. loading
2. success { title: 'post at /posts/1' }
3. loading (no stale post shown while loading)
4. error HTTP 404
requests started: [ '/posts/1', '/posts/1', '/posts/404' ]
```

Teen design points:

- **Discriminated union** (`status: 'loading' | 'success' | 'error'`): `if (state.status === 'success')` ke baad TypeScript jaanta hai `data` `T` hai. `isLoading`, `isError` jaise teen alag booleans mein impossible combinations bante hain (`isLoading && isError`).
- **Loading derive kiya, effect mein set nahi kiya.** Result ke saath uska `url` store kiya; render mein `result.url !== url` matlab naya url abhi load ho raha hai. Isse effect ke andar sync `setState({ status: 'loading' })` nahi karna pada (compiler lint `set-state-in-effect` us pe warn karta hai, aur woh ek extra render bhi hai), aur url badalte hi purana data kabhi nahi dikhta.
- **Strict Mode** (dev only) mein effect mount → cleanup → mount hota hai, isliye `/posts/1` ki request **do baar** start hui aur pehli abort ho gayi. Ye bug nahi, React tumhe dikha raha hai ki cleanup sahi hai. Production build mein ek hi request jaati.

#### Real apps mein TanStack Query kyun

Upar wala hook interview ke liye perfect hai, par production mein data fetching ke liye **TanStack Query** (ya SWR), ya Next.js App Router mein **server pe fetch** ([react-12](#/topic/react-12)). Kyunki asli problems inke bahar hain:

| Chahiye | Apne `useFetch` mein | TanStack Query |
|---|---|---|
| Cache (wapas aaye toh turant dikhao) | Nahi | Query key se cache, stale-while-revalidate |
| Do components same data maangein | Do requests | Ek request (dedupe) |
| Retry with backoff | Haath se | Built-in |
| Tab focus / reconnect pe refetch | Haath se | Built-in |
| Mutation ke baad related data refresh | Haath se | `invalidateQueries` |
| Pagination, infinite scroll | Mushkil | `useInfiniteQuery` |
| Race conditions, abort | Upar jaisa | Handled, `signal` query fn ko milta hai |

Interview line: "Main `useFetch` likh sakta hoon aur race condition handle karunga, par real app mein server-state ke liye TanStack Query use karunga, kyunki caching, dedupe, retries aur invalidation solved problems hain." Java analogy: apna `RestTemplate` wrapper vs Spring Cache + Resilience4j. Detail [react-06](#/topic/react-06) mein.

### `useInterval`: stale closure ka sabse famous bug

`setInterval` ko React mein seedha lagao toh ek mashhoor bug aata hai. Counter har tick pe badhna chahiye, par 1 pe atak jaata hai:

```tsx run dom
import { useEffect, useLayoutEffect, useRef, useState, useEffectEvent } from 'react';
import { renderHook, act } from '@testing-library/react';

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
// Let time pass in small act() steps, so React renders between ticks (like advancing fake timers)
async function advance(ms: number) {
  for (let t = 0; t < ms; t += 10) await act(() => sleep(10));
}

// BUG: the interval callback is created once and sees count = 0 forever
function useTickerBuggy() {
  const [count, setCount] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setCount(count + 1), 20);   // count is always 0 here
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the bug on purpose
  }, []);
  return count;
}

// The classic fix: the interval is set up once, but always calls the LATEST callback
function useInterval(callback: () => void, delay: number | null) {
  const savedCallback = useRef(callback);
  useLayoutEffect(() => {
    savedCallback.current = callback;
  });
  useEffect(() => {
    if (delay === null) return;                               // null pauses the interval
    const id = setInterval(() => savedCallback.current(), delay);
    return () => clearInterval(id);
  }, [delay]);
}

// React 19.2: useEffectEvent is made for exactly this "latest callback inside an effect" job
function useIntervalEvent(callback: () => void, delay: number | null) {
  const onTick = useEffectEvent(callback);
  useEffect(() => {
    if (delay === null) return;
    const id = setInterval(() => onTick(), delay);
    return () => clearInterval(id);
  }, [delay]);                                                // onTick is never a dependency
}

const buggy = renderHook(() => useTickerBuggy());
await advance(150);
console.log('buggy count after ~7 ticks:', buggy.result.current);
buggy.unmount();

for (const [name, useHook] of [['ref version', useInterval], ['useEffectEvent', useIntervalEvent]] as const) {
  const { result, unmount } = renderHook(() => {
    const [count, setCount] = useState(0);
    useHook(() => setCount(count + 1), count < 3 ? 20 : null);  // stop at 3 by passing null
    return count;
  });
  await advance(200);
  console.log(`${name}: count = ${result.current} (stopped itself at 3)`);
  unmount();
}
```

```output
buggy count after ~7 ticks: 1
ref version: count = 3 (stopped itself at 3)
useEffectEvent: count = 3 (stopped itself at 3)
```

Buggy version: effect sirf mount pe chala, toh interval callback ne **pehle render ka** `count` (0) pakda. Har tick `setCount(0 + 1)`, yaani hamesha 1. Ye [js-02](#/topic/js-02) wala closure hai: function apne banne ke waqt ka scope yaad rakhta hai.

Teen galat fixes jo log interview mein dete hain:

- **`count` ko deps mein daalo**: kaam karta hai, par har tick pe interval clear hoke naya lagta hai. Delay drift karta hai, aur agar component kisi aur wajah se `delay` se tez re-render ho toh interval kabhi fire hi nahi hota.
- **`callback` ko deps mein daalo** (`[callback, delay]`): caller ka inline callback har render naya hai, toh wahi reset problem.
- **`setCount(c => c + 1)`**: is specific counter ke liye sahi fix hai, par agar callback ko props/state **padhni** hain (jaise `if (isPaused) return`), toh woh phir stale.

Sahi pattern: **interval ek baar lagao, callback ref se latest padho**. Ye pattern ek popular blog post se famous hua ("Making setInterval Declarative with React Hooks"). Do bonus: `delay` badalne pe interval restart hota hai, aur `null` dene se pause. React 19.2 mein `useEffectEvent` yahi kaam official tareeke se karta hai: effect ke andar se call hone wala ek function jo hamesha latest props/state dekhta hai, aur jo **deps mein nahi jaata**. Rule: `useEffectEvent` ka function sirf effects (aur unke andar lage callbacks) se call karo, render ya event handlers se nahi, aur use doosre components/hooks ko pass mat karo.

### `useEventListener`

Window/document pe listener lagana, cleanup ke saath, aur handler hamesha latest. `useEffectEvent` ka textbook use case:

```tsx run dom
import { useEffect, useEffectEvent, useState } from 'react';
import { renderHook, act } from '@testing-library/react';

function useWindowEvent<K extends keyof WindowEventMap>(
  type: K,
  handler: (event: WindowEventMap[K]) => void,   // typed: 'keydown' gives a KeyboardEvent
) {
  const onEvent = useEffectEvent(handler);
  useEffect(() => {
    const listener = (event: WindowEventMap[K]) => onEvent(event);
    window.addEventListener(type, listener);
    return () => window.removeEventListener(type, listener);
  }, [type]);                                      // a new handler does NOT re-subscribe
}

// Count real subscriptions to prove it
let subscriptions = 0;
const realAdd = window.addEventListener.bind(window);
window.addEventListener = ((type: string, ...rest: [EventListenerOrEventListenerObject, boolean?]) => {
  if (type === 'keydown') subscriptions++;
  realAdd(type, ...rest);
}) as typeof window.addEventListener;

const { result, rerender, unmount } = renderHook(({ shortcut }) => {
  const [hits, setHits] = useState<string[]>([]);
  useWindowEvent('keydown', e => {
    if (e.key === shortcut) setHits(h => [...h, e.key]);    // reads the latest `shortcut`
  });
  return hits;
}, { initialProps: { shortcut: 's' } });

const press = (key: string) => act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key })); });
press('s');
press('x');
rerender({ shortcut: 'x' });           // new handler, same subscription
press('s');
press('x');
console.log('hits:', result.current, '| subscriptions:', subscriptions);
unmount();
press('x');                            // no listener after unmount, nothing happens
console.log('after unmount, subscriptions still', subscriptions, '(the listener was removed)');
```

```output
hits: [ 's', 'x' ] | subscriptions: 1
after unmount, subscriptions still 1 (the listener was removed)
```

Handler badla (`shortcut` 's' se 'x'), par listener ek hi baar laga. Bina `useEffectEvent` ke ya toh handler ko deps mein daalna padta (har render remove + add), ya ref pattern. Library versions (`usehooks-ts`, `ahooks`) mein overloads hote hain taaki `document`, ek element ka ref, ya `MediaQueryList` bhi target ho sake, aur `{ passive: true }` jaise options bhi.

::: warn
Cleanup mein **wahi function reference** remove karo jo add kiya tha. `addEventListener('scroll', () => onScroll())` aur `removeEventListener('scroll', () => onScroll())` do alag functions hain, toh kuch remove nahi hota aur listener leak hota hai ([js-10 Trap 4](#/topic/js-10)). Upar `listener` variable isi liye hai.
:::

### `useOnClickOutside`

Dropdown, modal, popover: bahar click ho toh band karo. Logic: document pe `pointerdown`/`mousedown` suno, aur check karo ki target hamare element ke **andar** hai ya nahi (`node.contains(target)`):

```tsx run dom
import { useEffect, useEffectEvent, useRef, useState, type RefObject } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';

function useOnClickOutside<T extends HTMLElement>(ref: RefObject<T | null>, onOutside: (event: MouseEvent) => void) {
  const handle = useEffectEvent((event: MouseEvent) => {
    const node = ref.current;
    if (!node || node.contains(event.target as Node)) return;   // inside (or not mounted): ignore
    onOutside(event);
  });
  useEffect(() => {
    const listener = (event: MouseEvent) => handle(event);
    document.addEventListener('mousedown', listener);
    return () => document.removeEventListener('mousedown', listener);
  }, []);
}

function Menu() {
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  useOnClickOutside(boxRef, () => setOpen(false));
  return (
    <div>
      <div ref={boxRef}>
        {/* the trigger is INSIDE the box, so clicking it does not count as "outside" */}
        <button onClick={() => setOpen(o => !o)}>menu</button>
        {open && <ul><li>Profile</li><li>Logout</li></ul>}
      </div>
      <p>page content</p>
    </div>
  );
}

render(<Menu />);
const state = () => (screen.queryByText('Profile') ? 'open' : 'closed');
const clickOn = (el: HTMLElement) => { fireEvent.mouseDown(el); fireEvent.mouseUp(el); fireEvent.click(el); };

clickOn(screen.getByText('menu'));
console.log('1. click trigger     ->', state());
clickOn(screen.getByText('Profile'));
console.log('2. click inside menu ->', state());
clickOn(screen.getByText('page content'));
console.log('3. click outside     ->', state());
clickOn(screen.getByText('menu'));
clickOn(screen.getByText('menu'));
console.log('4. trigger twice     ->', state());
```

```output
1. click trigger     -> open
2. click inside menu -> open
3. click outside     -> closed
4. trigger twice     -> closed
```

Edge cases jo interview mein poochhe jaate hain:

- **Trigger button box ke bahar ho** toh: trigger pe mousedown → "outside" → band; phir click → toggle → wapas khul gaya. Menu kabhi band hi nahi hota. Isliye trigger ko ref wale container ke andar rakho (upar jaisa), ya trigger ko bhi ignore list mein daalo.
- **`mousedown` vs `click`**: `click` sunoge toh user andar text select karte hue bahar mouse chhode, toh bhi band ho jaayega. `mousedown`/`pointerdown` zyada predictable hai. Touch devices ke liye `pointerdown` ya `touchstart` bhi.
- **Portals**: menu `createPortal` se `document.body` mein render hua toh woh DOM mein `boxRef` ke andar nahi hai; `contains` false dega aur portal ke andar click "outside" maana jaayega. Portal node ka bhi ref rakho. (React ke synthetic events portal se React tree mein bubble karte hain, par yahan hum **native** document listener use kar rahe hain.)
- **Shadow DOM / iframes**: `event.composedPath()` use karo; iframe ke andar ke clicks parent document tak aate hi nahi.

### `useMediaQuery` with `useSyncExternalStore`

"Mobile hai ya desktop", "user ne dark mode / reduced motion chuna hai?" CSS media queries ka JS version `window.matchMedia(query)` hai, jo ek `MediaQueryList` deta hai (`matches` + `change` event). Ye ek **external store** hai: value React ke bahar rehti hai aur badalti rehti hai. Uske liye React ka official hook `useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot)` hai.

jsdom mein `window.matchMedia` hota hi nahi (tests mein log ise mock karte hain), toh demo mein ek chhota fake banaya hai:

```tsx run dom
import { useCallback, useSyncExternalStore } from 'react';
import { render, screen, act } from '@testing-library/react';
import { renderToString } from 'react-dom/server';

// ---- A fake matchMedia for jsdom (it has none). Supports "(max-width: Npx)" only. ----
let viewportWidth = 1280;
const changeListeners = new Set<() => void>();
window.matchMedia = (query: string) => {
  const max = Number(/max-width:\s*(\d+)px/.exec(query)?.[1] ?? Infinity);
  return {
    media: query,
    get matches() { return viewportWidth <= max; },
    addEventListener: (_type: string, cb: () => void) => changeListeners.add(cb),
    removeEventListener: (_type: string, cb: () => void) => changeListeners.delete(cb),
  } as unknown as MediaQueryList;
};
function resizeTo(width: number) {
  viewportWidth = width;
  act(() => changeListeners.forEach(cb => cb()));
}

// ---- The hook ----
function useMediaQuery(query: string, serverFallback = false): boolean {
  const subscribe = useCallback((onChange: () => void) => {
    const mql = window.matchMedia(query);
    mql.addEventListener('change', onChange);
    return () => mql.removeEventListener('change', onChange);
  }, [query]);                                       // stable, or React re-subscribes every render
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(query).matches,          // client snapshot: a boolean, so always stable
    () => serverFallback,                            // used on the server and during hydration
  );
}

let renders = 0;
function Layout() {
  renders++;
  const isMobile = useMediaQuery('(max-width: 640px)');
  return <p>{isMobile ? 'mobile layout' : 'desktop layout'}</p>;
}

console.log('server HTML:', renderToString(<Layout />));
renders = 0;

render(<Layout />);
console.log('1. width 1280:', screen.getByRole('paragraph').textContent, '| renders', renders);
resizeTo(500);
console.log('2. width 500 :', screen.getByRole('paragraph').textContent, '| renders', renders);
resizeTo(420);
console.log('3. width 420 :', screen.getByRole('paragraph').textContent, '| renders', renders, '(same snapshot, no render)');
resizeTo(900);
console.log('4. width 900 :', screen.getByRole('paragraph').textContent, '| renders', renders);
```

```output
server HTML: <p>desktop layout</p>
1. width 1280: desktop layout | renders 1
2. width 500 : mobile layout | renders 2
3. width 420 : mobile layout | renders 2 (same snapshot, no render)
4. width 900 : desktop layout | renders 3
```

Teen points:

- **Snapshot same ho toh re-render nahi.** Width 500 → 420 pe `change` notify hua (hamare fake ne bheja; asli browser `change` sirf tab bhejta jab `matches` flip ho), par snapshot `true` hi raha, toh React ne `Object.is` se compare karke render skip kiya.
- **Server snapshot**: `renderToString` ne `serverFallback` (`false`) use kiya: server pe `window` nahi hai. Hydration ke waqt bhi React pehle server snapshot use karta hai (mismatch nahi), phir client value pe re-render.
- **`useState` + `useEffect` version kyun nahi?** Usme pehla render hamesha default value dikhata hai (flash), ek extra render lagta hai, aur concurrent rendering mein ek hi render ke beech value badle toh alag components alag values dikha sakte hain (**tearing**). `useSyncExternalStore` in teeno ko handle karta hai. Rule: React ke bahar ki mutable value (browser API, global store) padhni hai toh yahi hook.

### `useWindowSize` aur "getSnapshot should be cached"

Width aur height dono chahiye. Pehla instinct: snapshot mein ek object return karo. Ye infinite loop hai:

```tsx run dom
import { useSyncExternalStore } from 'react';
import { renderHook, act } from '@testing-library/react';

function subscribe(onChange: () => void) {
  window.addEventListener('resize', onChange);
  return () => window.removeEventListener('resize', onChange);
}

// BUG: a NEW object on every getSnapshot call
function useWindowSizeBroken() {
  return useSyncExternalStore(subscribe, () => ({ width: window.innerWidth, height: window.innerHeight }));
}

try {
  renderHook(() => useWindowSizeBroken());
} catch (e) {
  console.log('broken:', (e as Error).message.split('.')[0]);
}

// FIX: cache the snapshot and return the SAME object until the size really changes
type Size = { width: number; height: number };
let cached: Size = { width: 0, height: 0 };
function getSnapshot(): Size {
  if (cached.width !== window.innerWidth || cached.height !== window.innerHeight) {
    cached = { width: window.innerWidth, height: window.innerHeight };
  }
  return cached;
}
const SERVER_SIZE: Size = { width: 0, height: 0 };   // a constant, not a new object per call

function useWindowSize(): Size {
  return useSyncExternalStore(subscribe, getSnapshot, () => SERVER_SIZE);
}

const { result } = renderHook(() => useWindowSize());
console.log('fixed:', result.current);
act(() => {
  window.innerWidth = 375;
  window.innerHeight = 667;
  window.dispatchEvent(new Event('resize'));
});
console.log('after resize:', result.current);
```

```output
broken: Maximum update depth exceeded
fixed: { width: 1024, height: 768 }
after resize: { width: 375, height: 667 }
```

`useSyncExternalStore` har render pe `getSnapshot()` call karke `Object.is` se compare karta hai. Har call naya object → React ko lagta hai store badal gaya → phir render → phir naya object... dev mein "The result of getSnapshot should be cached" warning aur phir "Maximum update depth exceeded". Fix: snapshot **cache** karo (ya primitive return karo: `useWindowWidth()` aur `useWindowHeight()` alag hooks). Same rule `getServerSnapshot` pe bhi.

::: tip
`resize` bahut tez fire hota hai. Har resize pe poora layout re-render mehenga hai, toh `useWindowSize` ko throttle karo (rAF ya 100 ms), ya behtar: agar sirf breakpoint chahiye toh `useMediaQuery` use karo, jo sirf breakpoint cross hone pe render karta hai. Element ka size chahiye (window ka nahi) toh `ResizeObserver`.
:::

### `useInView` (IntersectionObserver)

Element screen pe aaya ya nahi: lazy-loading, infinite scroll ka "sentinel", ad/analytics impressions, scroll animations. jsdom mein `IntersectionObserver` nahi hai, toh ye block sirf type-check hota hai (tests mein ise mock karte hain):

```tsx
import { useCallback, useState } from 'react';

type InViewOptions = { rootMargin?: string; threshold?: number };

// Returns a callback ref. React 19: a ref callback may return a cleanup function.
export function useInView<T extends Element>({ rootMargin = '0px', threshold = 0 }: InViewOptions = {}) {
  const [inView, setInView] = useState(false);
  const ref = useCallback((node: T | null) => {
    if (!node) return;
    const observer = new IntersectionObserver(
      ([entry]) => setInView(entry.isIntersecting),
      { rootMargin, threshold },
    );
    observer.observe(node);
    return () => observer.disconnect();          // runs when the node unmounts or the ref changes
  }, [rootMargin, threshold]);
  return [ref, inView] as const;
}

export function Feed({ loadMore }: { loadMore: () => void }) {
  const [sentinelRef, atBottom] = useInView<HTMLDivElement>({ rootMargin: '200px' });
  if (atBottom) {
    // In a real feed: trigger loadMore from an effect when atBottom becomes true (not during render)
  }
  return (
    <>
      {/* ...items... */}
      <div ref={sentinelRef} aria-hidden="true" />
      <button onClick={loadMore}>Load more</button>
    </>
  );
}
```

`useRef` + `useEffect` ki jagah **callback ref** kyun? Effect ko pata nahi chalta ki ref ka node kab badla (conditional render se element baad mein aaye, ya replace ho). Callback ref node attach/detach pe hi chalta hai. React 19 se ref callback **cleanup function return** kar sakta hai, toh observer ka `disconnect` wahin likh diya. Pehle (React 18) node `null` aane pe cleanup karna padta tha. Options primitives mein rakhe taaki `useCallback` stable rahe; `threshold: [0, 0.5, 1]` jaisa array doge toh har render naya array, naya observer. Images ke liye pehle native `<img loading="lazy">` socho.

## Custom hooks ko test karna: `renderHook` + `act`

Upar har demo mein `renderHook` use hua. Full testing [react-07](#/topic/react-07) mein hai; yahan sirf hooks wala hissa:

| API | Kaam |
|---|---|
| `renderHook(cb, { initialProps, wrapper })` | Ek chhota test component banata hai jo `cb(props)` call karta hai. `wrapper` mein providers (Context, `QueryClientProvider`, `StrictMode`) |
| `result.current` | **Latest** render ki return value (har render pe badalti hai) |
| `rerender(newProps)` | Naye props se dobara render |
| `unmount()` | Unmount, taaki cleanup test ho |
| `act(fn)` | State updates ko flush karta hai; `await act(async () => ...)` timers/promises ke liye |

Sabse common galti: `result.current` ko jaldi destructure kar lena:

```tsx run dom
import { useState } from 'react';
import { renderHook, act } from '@testing-library/react';

function useCounter() {
  const [count, setCount] = useState(0);
  return { count, increment: () => setCount(c => c + 1) };
}

const { result } = renderHook(() => useCounter());
const { count, increment } = result.current;     // a snapshot of the FIRST render
act(() => increment());
act(() => increment());
console.log('destructured early:', count);
console.log('result.current    :', result.current.count);
```

```output
destructured early: 0
result.current    : 2
```

`count` ek plain number hai jo pehle render pe copy ho gaya; `result.current` ek getter jaisa hai jo hamesha latest render deta hai. Doosra point: RTL ke `render`/`fireEvent`/`rerender` pehle se `act` mein lipte hain; tumhe `act` sirf tab chahiye jab tum **khud** state badlo (hook ka function call karo, timer chalao, event dispatch karo). `act` ke bina update ka warning stderr pe aata hai aur `result.current` purana mil sakta hai. Ek subtle baat: ek `act` scope ke andar hue updates scope **khatam hone pe** render hote hain. Isliye `useInterval` wale demo mein time ko chhote `act` steps (`advance(ms)`) mein aage badhaya, taaki har tick ke beech render ho. Ek hi `await act(() => sleep(200))` mein saare ticks pehle render ka callback chalate. Test files mein timers ke liye `vi.useFakeTimers()` + `vi.advanceTimersByTime(300)` use karte hain ([js-10](#/topic/js-10) "fake clock"); yahan demos real chhote timers aur `await act(() => sleep(ms))` use karte hain.

## Generic typed hooks (TypeScript)

Hook generic ho toh caller ka type poore hook mein flow karta hai ([js-13](#/topic/js-13)):

```tsx
import { useState } from 'react';

export function useLocalStorageTyped<T>(key: string, initialValue: T) {
  const [value, setValue] = useState<T>(initialValue);
  return [value, setValue] as const;
}

type Prefs = { theme: 'light' | 'dark'; fontSize: number };

export function Settings() {
  const [prefs, setPrefs] = useLocalStorageTyped<Prefs>('prefs', { theme: 'light', fontSize: 16 });
  const [recent] = useLocalStorageTyped('recent', [] as string[]);   // T inferred as string[]

  // @ts-expect-error Type '"blue"' is not assignable to type '"light" | "dark"'.
  setPrefs({ theme: 'blue', fontSize: 16 });

  setPrefs(p => ({ ...p, fontSize: p.fontSize + 1 }));               // functional update, typed
  return <p>{prefs.theme} {recent.length}</p>;
}
```

Teen TypeScript traps:

- **`as const` bhoole toh tuple nahi, array type**: `return [value, setValue]` ka type `(T | Dispatch<...>)[]` infer hota hai, toh `const [v, set] = ...` mein `set` ka type union hai aur call nahi hota. Neeche Trap 7 mein exact error.
- **`useState([])` bina type ke** `never[]` deta hai; `useState<string[]>([])` likho, ya `[] as string[]`.
- **JSON.parse `any` deta hai**: `as T` ek promise hai, check nahi. Bahar se aaya data (storage, API) runtime pe galat ho sakta hai; serious code mein schema (zod jaisa) se validate karo.

`.tsx` file mein arrow-function generic `<T>(x: T) => ...` JSX tag jaisa dikh sakta hai; `function` keyword use karo ya `<T,>` likho.

## Composition: hooks ke andar hooks

Custom hooks doosre custom hooks call kar sakte hain, aur yahi unki asli taakat hai. React ke liye sab flatten hokar ek list hai: `useUserSearch` ke andar `useDebounce` ke 2 hooks + `useFetch` ka 1 `useState` + 1 `useEffect`, sab component ki ek hook list mein, call order mein.

```tsx run dom
import { useEffect, useState } from 'react';
import { render, screen, fireEvent, act } from '@testing-library/react';

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
const requests: string[] = [];

function useDebounce<T>(value: T, delay: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(id);
  }, [value, delay]);
  return debounced;
}

function useSearchResults(query: string): string[] | null {
  const [result, setResult] = useState<{ query: string; items: string[] } | null>(null);
  useEffect(() => {
    if (!query) return;
    let ignore = false;
    requests.push(query);
    sleep(10).then(() => {
      if (!ignore) setResult({ query, items: [`${query} 1`, `${query} 2`] });
    });
    return () => { ignore = true; };
  }, [query]);
  return result?.query === query ? result.items : null;
}

// Composition: a new hook built from two smaller ones
function useUserSearch(input: string) {
  const query = useDebounce(input.trim(), 80);
  const results = useSearchResults(query);
  return { results, isSettling: input.trim() !== query };
}

function SearchBox() {
  const [input, setInput] = useState('');
  const { results, isSettling } = useUserSearch(input);
  return (
    <>
      <input aria-label="search" value={input} onChange={e => setInput(e.target.value)} />
      <p>{isSettling ? 'typing...' : results ? results.join(', ') : 'no results'}</p>
    </>
  );
}

render(<SearchBox />);
const box = screen.getByLabelText('search');
for (const text of ['a', 'as', 'ash', 'asha']) fireEvent.change(box, { target: { value: text } });
console.log('while typing :', screen.getByRole('paragraph').textContent);
for (let t = 0; t < 200; t += 20) await act(() => sleep(20));   // let time pass in small act() steps
console.log('after a pause:', screen.getByRole('paragraph').textContent);
console.log('requests sent:', requests);
```

```output
while typing : typing...
after a pause: asha 1, asha 2
requests sent: [ 'asha' ]
```

4 keystrokes, 1 request. `SearchBox` ko pata hi nahi ki andar debounce aur race-safety hai; usne bas `useUserSearch(input)` bola. Doosre examples: `useDarkMode = useLocalStorage + useMediaQuery('(prefers-color-scheme: dark)')` (user ne chuna ho toh woh, warna OS preference), `useAutosave = useDebouncedCallback + useEventListener('beforeunload')`.

## Common mistakes

| Galti | Kya hota hai | Fix |
|---|---|---|
| Hook ko `if`/loop/early `return` ke baad call karna | Slots khisakte hain, error ya galat state | Hook top level pe, condition andar |
| "Do components ek hook use karenge toh state share hogi" | Har component ki alag state | Lift state up, Context ya store ([react-06](#/topic/react-06)) |
| Har render naya function/object return karna | Caller ke effects har render chalte hain, `memo` children re-render | `useCallback`/`useMemo`, ya React Compiler |
| Cleanup bhool jaana (listener, timer, subscription, request) | Memory leak, unmounted component pe update, duplicate listeners | Effect se cleanup return karo; Strict Mode isse pakadta hai |
| Stale closure (interval/debounce/listener mein purani state) | Purani value use hoti hai | Functional update, ref, ya `useEffectEvent` |
| Options object ya inline callback deps mein | Effect har render chalta hai | Primitives destructure karo, callback ref mein |
| Ek giant hook (`useDashboard`) | Sab kuch ek saath re-run, test karna mushkil | Har concern ka chhota hook, phir compose |
| `use` naam par andar koi hook nahi | Bina wajah rules of hooks lag jaate hain | Plain function naam rakho |
| Derived value ke liye state + effect (`useEffect(() => setFull(a + b))`) | Extra render, ek frame ke liye galat value | Render mein calculate karo ([react-02](#/topic/react-02)) |
| `getSnapshot` se naya object | Infinite loop | Cache karo ya primitive return karo |

## Interview traps: "kya hoga?"

Pehle khud socho, phir answer padho.

### Trap 1: ek component mein same hook do baar

```tsx run dom
import { useState } from 'react';
import { renderHook, act } from '@testing-library/react';

function useCounter() {
  const [count, setCount] = useState(0);
  return { count, increment: () => setCount(c => c + 1) };
}

const { result } = renderHook(() => {
  const likes = useCounter();
  const shares = useCounter();
  return { likes, shares };
});
act(() => result.current.likes.increment());
act(() => result.current.likes.increment());
act(() => result.current.shares.increment());
console.log('likes:', result.current.likes.count, '| shares:', result.current.shares.count);
```

```output
likes: 2 | shares: 1
```

**Answer:** do alag counters. Har `useCounter()` call ka apna `useState` slot hai (component ki hook list mein slot 1 aur slot 2). Hook ek "instance" nahi banata jo share ho; woh bas code hai jo caller ke andar chalta hai.

### Trap 2: early `return` ke baad hook

```tsx run dom
import { useMemo, useState } from 'react';
import { render, screen } from '@testing-library/react';

type User = { first: string; last: string };

function useGreeting(user: User | null) {
  const [prefix] = useState('Hello');
  if (!user) return `${prefix}, guest`;            // early return...
  const full = useMemo(() => `${user.first} ${user.last}`, [user]);   // ...before a hook
  return `${prefix}, ${full}`;
}

function Greeting({ user }: { user: User | null }) {
  return <p>{useGreeting(user)}</p>;
}

const { rerender } = render(<Greeting user={null} />);
console.log('1.', screen.getByRole('paragraph').textContent);
try {
  rerender(<Greeting user={{ first: 'Asha', last: 'Rao' }} />);   // the user logs in
  console.log('2.', screen.getByRole('paragraph').textContent);
} catch (e) {
  console.log('2. threw:', (e as Error).message.split('.')[0]);
}
```

```output
1. Hello, guest
2. threw: Rendered more hooks than during the previous render
```

**Answer:** pehla render (guest) theek, doosre mein crash. Pehle render mein `useMemo` tak pahunche hi nahi (1 hook), doosre mein pahunche (2 hooks). Early return bhi ek "condition" hai. Fix: saare hooks pehle, `return` baad mein: `const full = useMemo(() => (user ? `${user.first} ${user.last}` : ''), [user]); if (!user) return ...`. Lint (`rules-of-hooks`) ise pakad leta hai. Note: agar galat hook ke baad aur hooks hon, toh error message aur bhi ajeeb ho sakta hai (ek hook doosre hook ka slot padhta hai), jaise upar section mein "Should have a queue" aaya tha.

### Trap 3: render mein setState

```tsx run dom
import { useState } from 'react';
import { renderHook } from '@testing-library/react';

function useUpperCase(text: string) {
  const [upper, setUpper] = useState('');
  setUpper(text.toUpperCase());          // called on EVERY render, no condition
  return upper;
}

try {
  renderHook(() => useUpperCase('react'));
} catch (e) {
  console.log((e as Error).message.split('.')[0]);
}
```

```output
Too many re-renders
```

**Answer:** infinite loop, React render limit pe rokta hai. Render mein setState → naya render → phir setState... `usePreviousDistinct` mein setState isliye chala kyunki woh **condition** ke andar tha (value badli tabhi). Yahan state ki zaroorat hi nahi: `return text.toUpperCase()`. Derived value ko render mein calculate karo, state mein mat rakho.

### Trap 4: `useDebounce` ko object diya

```tsx run dom
import { useEffect, useState } from 'react';
import { renderHook, act } from '@testing-library/react';

function useDebounce<T>(value: T, delay: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(id);
  }, [value, delay]);
  return debounced;
}

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
async function advance(ms: number) {
  for (let t = 0; t < ms; t += 10) await act(() => sleep(10));
}

// The input never changes. The parent re-renders ONCE for an unrelated reason.
let renders = 0;
const withObject = renderHook(() => {
  renders++;
  return useDebounce({ q: 'shoes', page: 1 }, 50);
});
withObject.rerender();
await advance(300);
const objectAt300 = renders;
await advance(300);
console.log('object value: still rendering by itself after 0.3 s?', renders > objectAt300);
withObject.unmount();

renders = 0;
const withString = renderHook(() => {
  renders++;
  return useDebounce('shoes', 50);
});
withString.rerender();
await advance(300);
const stringAt300 = renders;
await advance(300);
console.log('string value: still rendering by itself after 0.3 s?', renders > stringAt300, '| total renders:', renders);
withString.unmount();
```

```output
object value: still rendering by itself after 0.3 s? true
string value: still rendering by itself after 0.3 s? false | total renders: 2
```

**Answer:** object wala hook parent ke **ek** re-render ke baad **hamesha ke liye** har 50 ms re-render karta rehta hai, jabki input kabhi nahi badla. Chain: `{ q, page }` har render naya object → effect deps "badle" → naya timer → timer ne `setDebounced(us render ka object)` kiya, jo state wale object se alag hai → `Object.is` false → re-render → phir naya object → phir timer... (Mount pe loop nahi tha, kyunki tab state aur effect dono ke paas **same** pehla object tha.) String ke saath timer ne same `'shoes'` set kiya, React ne bail out kiya, loop wahin khatam: total 2 renders (mount + parent ka ek). Aur agar parent `delay` se tez re-render ho raha ho (live clock, ticker), toh object version kabhi settle hi nahi hota. Fix: primitives debounce karo (`useDebounce(q, 300)`), ya object ko `useMemo(() => ({ q, page }), [q, page])` karo.

### Trap 5: `useCallback(fn, [])` jo state padhta hai

```tsx run dom
import { useCallback, useState } from 'react';
import { renderHook, act } from '@testing-library/react';

function useDraft() {
  const [text, setText] = useState('');
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the bug on purpose
  const save = useCallback(() => `saved "${text}"`, []);
  return { text, setText, save };
}

const { result } = renderHook(() => useDraft());
act(() => result.current.setText('hello world'));
console.log('text :', result.current.text);
console.log('save():', result.current.save());
```

```output
text : hello world
save(): saved ""
```

**Answer:** `save` khaali string save karta hai. `[]` deps ka matlab hai function pehle render pe bana aur kabhi update nahi hua, toh uska closure `text = ''` dekhta hai. `exhaustive-deps` lint yahi pakadta hai. Fix: `[text]` deps (function `text` badalne pe naya banega), ya stable identity bhi chahiye toh `text` ko ref mein rakho.

### Trap 6: parent aur child ke hooks ke effects ka order

```tsx run dom
import { useEffect } from 'react';
import { render } from '@testing-library/react';

const log: string[] = [];
function useLogger(name: string) {
  useEffect(() => {
    log.push(`mount ${name}`);
    return () => { log.push(`cleanup ${name}`); };
  }, [name]);
}

function Child() {
  useLogger('child');
  return null;
}
function Parent() {
  useLogger('parent-1');
  useLogger('parent-2');
  return <Child />;
}

const { unmount } = render(<Parent />);
console.log(log.join(', '));
log.length = 0;
unmount();
console.log(log.join(', '));
```

```output
mount child, mount parent-1, mount parent-2
cleanup parent-1, cleanup parent-2, cleanup child
```

**Answer:** mount pe **child ke effects pehle**, phir parent ke (commit bottom-up hota hai: parent ka effect chalne tak uske saare children DOM mein aa chuke hote hain). Ek component ke andar hooks **call order** mein chalte hain (`parent-1`, phir `parent-2`). Unmount pe cleanups top-down chalte hain: parent pehle, phir child. Custom hook ke andar ke effects bhi bas usi component ki list ka hissa hain, unka koi alag order nahi.

### Trap 7: Strict Mode mein "do baar connect"

```tsx run dom
import { StrictMode, useEffect, useState } from 'react';
import { renderHook } from '@testing-library/react';

const log: string[] = [];
function useChatConnection(roomId: string) {
  const [status] = useState('online');
  useEffect(() => {
    log.push(`connect ${roomId}`);
    return () => { log.push(`disconnect ${roomId}`); };
  }, [roomId]);
  return status;
}

const { rerender } = renderHook(({ room }) => useChatConnection(room), {
  initialProps: { room: 'general' },
  wrapper: StrictMode,
});
console.log('mount   :', log.join(', '));
log.length = 0;
rerender({ room: 'random' });
console.log('room change:', log.join(', '));
```

```output
mount   : connect general, disconnect general, connect general
room change: disconnect general, connect random
```

**Answer:** Strict Mode (dev) mein mount pe effect **setup → cleanup → setup** chalta hai, taaki missing cleanup turant dikh jaaye. Production build mein sirf ek `connect general` hota. Room badalne pe normal flow: purane ka cleanup, naye ka setup (ek baar). Agar tumhara hook double connect se toot jaata hai, toh bug hook mein hai (cleanup sahi nahi), Strict Mode mein nahi. "Effect ko ek hi baar chalane ke liye ref flag lagao" galat fix hai.

### Trap 8: hook ka tuple bina `as const`

```tsx
import { useState } from 'react';

function useToggleLoose() {
  const [on, setOn] = useState(false);
  return [on, () => setOn(v => !v)];      // inferred as (boolean | (() => void))[]
}

export function Panel() {
  const [open, toggle] = useToggleLoose();
  // @ts-expect-error This expression is not callable. Not all constituents of type 'boolean | (() => void)' are callable.
  toggle();
  return <p>{String(open)}</p>;
}
```

**Answer:** TypeScript error. Array literal ka type "tuple" nahi, "array of union" infer hota hai: har element `boolean | (() => void)` ho sakta hai, toh `toggle` call nahi hota (aur `open` bhi boolean nahi, union hai). Fix: `return [on, toggle] as const` (readonly tuple `readonly [boolean, () => void]`), ya explicit return type `: [boolean, () => void]`. Object return karte toh ye problem hi nahi aati.

::: card
@q Custom hook kya hai?
@a Ek normal function jiska naam `use` se shuru hota hai aur jo andar doosre hooks call karta hai. Koi special API nahi: React ko sirf andar ke hook calls dikhte hain, jaise woh code component mein inline likha ho. Kaam: stateful logic (effects, subscriptions, timers) ko reuse karna aur component ko "kya" pe focus rakhna, "kaise" pe nahi.
:::

::: card
@q Do components same custom hook use karein toh kya state share hoti hai?
@a Nahi. Hook logic share karta hai, state nahi. State component instance (fiber) ki hook list mein rehti hai; har call apna slot leta hai, ek hi component mein do baar call kiya toh bhi do alag states. Share karni ho toh lift state up, Context, ya external store (Zustand, `useSyncExternalStore`).
:::

::: card
@q Hook ka naam `use` se shuru karna kyun zaroori hai?
@a `eslint-plugin-react-hooks` naam se hi pehchanta hai ki kaunsi function hook hai aur wahan rules of hooks lagata hai; React Compiler bhi naming pe depend karta hai; aur padhne wale ko signal milta hai ki isme state/effects hain, condition mein call nahi kar sakte. Ulta: jo function koi hook call nahi karta, use `use` naam mat do.
:::

::: card
@q Hook se tuple return karein ya object?
@a Tuple jab 2 values hon aur caller unhe rename karega (`const [open, toggleOpen] = useToggle()`), `useState` jaisa feel; TypeScript mein `as const` zaroori. Object jab 3+ values hon ya caller ko kuch hi chahiye (`const { data, error } = useFetch(url)`); naya field add karna backward compatible.
:::

::: card
@q Custom hook se returned functions ko `useCallback` mein kyun lapet-te hain?
@a Caller unhe effect deps, `useMemo` deps ya `memo` child ke props mein daal sakta hai. Har render naya function → caller ka effect har render chalega, memo child har baar re-render. Library hooks isliye stable references dete hain. React Compiler wale project mein compiler ye khud karta hai; `useState` setter aur ref pehle se stable hain.
:::

::: card
@q `useDebounce` (value) aur `useDebouncedCallback` mein farak?
@a `useDebounce(value, ms)` ek value deta hai jo `ms` tak na badle tab update hoti hai: state + effect jisme `setTimeout` aur cleanup `clearTimeout`. Search query ke liye, phir effect/TanStack Query debounced value pe chalao. `useDebouncedCallback(fn, ms)` ek stable debounced function deta hai jo latest `fn` call kare (ref se) aur unmount pe cancel ho; autosave, analytics jaise event-handler cases ke liye.
:::

::: card
@q Debounced callback hook mein teen cheezein kya sahi karni hain?
@a (1) Stable identity: function ek baar bane (`useMemo`/`useRef`), warna har render naya timer aur debounce kaam nahi karta. (2) Latest callback: ref mein rakho aur `useLayoutEffect` mein update karo, warna stale closure (purane props/state). (3) Unmount pe cancel, warna component jaane ke baad call. Bonus: `cancel`/`flush`.
:::

::: card
@q `useInterval` mein stale closure bug kya hai aur fix kya?
@a `useEffect(() => setInterval(() => setCount(count + 1)), [])` mein callback pehle render ka `count` (0) pakadta hai, toh count 1 pe atak jaata hai. `count` deps mein daalo toh har tick interval reset. Fix: interval ek baar lagao (`[delay]` deps), aur callback ref mein rakho jo har render update ho; ya React 19.2 ka `useEffectEvent`. `delay = null` se pause.
:::

::: card
@q `useEffectEvent` kya hai aur kab use karte hain?
@a React 19.2 ka hook: effect ka non-reactive "event" hissa. Usse bana function hamesha latest props/state dekhta hai par deps mein nahi jaata, toh effect re-run nahi hota. Use: interval callback, event listener handler, "connected" pe notification jo theme padhe. Rules: sirf effects (aur unke andar ke callbacks) se call karo, render ya event handlers se nahi, aur doosre components ko pass mat karo.
:::

::: card
@q `useFetch` mein race condition kya hai aur kaise fix karte ho?
@a Id 1 ki slow request ke beech id 2 ki fast request aayi; 2 ka data aaya, phir 1 ka purana response aaya aur overwrite kar diya. Fix: effect cleanup mein `ignore = true` (response aane pe check) aur `AbortController.abort()` (network bachao). `ignore` correctness deta hai chahe API signal ignore kare. Strict Mode mein isi wajah se pehli request abort dikhti hai.
:::

::: card
@q Production mein apna `useFetch` kyun nahi, TanStack Query kyun?
@a Apna hook loading/error/data aur race handle kar leta hai, par caching, dedupe (do components ek request), retries with backoff, focus/reconnect pe refetch, stale-while-revalidate, mutations ke baad invalidation, pagination nahi. TanStack Query (ya SWR) ye sab deta hai. Next.js App Router mein data aksar Server Components mein fetch hota hai.
:::

::: card
@q `useLocalStorage` mein kaunse edge cases handle karoge?
@a Lazy init (`useState(() => read())`), corrupted JSON aur blocked storage pe `try/catch`, SSR mein `typeof window === 'undefined'` guard, functional updates, doosre tab ke changes ke liye `storage` event (ye same tab mein fire nahi hota), key change pe reset, aur hydration mismatch (server default vs client stored value). Sensitive data (tokens) localStorage mein nahi.
:::

::: card
@q `useSyncExternalStore` kab use karte ho?
@a Jab React ke bahar ki mutable value padhni ho: browser APIs (`matchMedia`, `navigator.onLine`, window size), global stores. `subscribe(cb)` change pe notify kare, `getSnapshot()` current value de (cached/immutable), `getServerSnapshot()` SSR aur hydration ke liye. Fayde: pehle render se sahi value, tearing nahi, snapshot same ho toh render skip. `subscribe` stable rakho.
:::

::: card
@q "The result of getSnapshot should be cached" warning ka matlab?
@a `getSnapshot` har call pe naya object return kar raha hai. React snapshots ko `Object.is` se compare karta hai, toh use har baar change dikhta hai aur infinite re-render hota hai (Maximum update depth exceeded). Fix: primitive return karo ya object cache karo aur tabhi naya banao jab data sach mein badle; server snapshot bhi constant ho.
:::

::: card
@q `useOnClickOutside` kaise likhoge aur kya edge cases hain?
@a Document pe `mousedown`/`pointerdown` listener, `ref.current.contains(event.target)` false ho toh `onOutside`. Handler latest rakho (`useEffectEvent`/ref), cleanup mein remove. Edge cases: trigger button container ke andar ho (warna close+reopen), portals DOM mein bahar hote hain, `click` ki jagah `mousedown` (drag-select), touch ke liye pointer events, shadow DOM ke liye `composedPath()`.
:::

::: card
@q `usePrevious` ka ref version kya return karta hai?
@a Pichhle **render** ki value, pichhli **distinct** value nahi. Ref effect mein update hota hai, render mein padha jaata hai. Unrelated re-render pe woh current ke barabar ho jaata hai. Distinct chahiye toh state mein `previous` aur `current` rakho aur value badalne pe (condition ke saath) render ke dauraan update karo. Ref ko render mein padhna compiler lint flag karta hai.
:::

::: card
@q Custom hook ko kaise test karte ho?
@a RTL ka `renderHook(() => useX(args), { initialProps, wrapper })`. `result.current` latest return value deta hai (jaldi destructure mat karo), `rerender(props)` naye props, `unmount()` cleanup test karne ke liye. Hook ka function khud call karo toh `act()` mein lapeto; timers ke liye fake timers + `act`. Providers (QueryClient, Context) `wrapper` se.
:::

::: card
@q React 19 mein callback ref ka kya naya hai, aur hooks mein ye kahan kaam aata hai?
@a Ref callback ab cleanup function return kar sakta hai, jo node detach hone pe chalta hai. `useInView` jaise hooks mein `IntersectionObserver`/`ResizeObserver` ko callback ref mein `observe` karo aur cleanup mein `disconnect`. Effect + `useRef` ke mukable callback ref ko pata chalta hai jab node conditional render se baad mein aaye ya replace ho.
:::

::: card
@q Custom hooks likhte waqt common galtiyan kaunsi hain?
@a Hook conditionally/early return ke baad call karna; state share hone ki ummeed; har render naye objects/functions return karna; cleanup bhoolna (listeners, timers, requests); stale closures; options object ya inline callback deps mein; ek giant hook jo sab kare; `use` naam bina hooks ke; derived data ke liye state + effect.
:::

::: quiz
@q Do alag components `useCounter()` use karte hain. Ek mein increment kiya. Doosre ka count?
@options
- Woh bhi badh jaata hai, hook ki state shared hai
- Same rehta hai, har component ki apni state hai
- Sirf tab badhta hai jab dono same parent mein hon
- Error aata hai, ek hook do jagah use nahi ho sakta
@answer 2
@explain Custom hook logic share karta hai, state nahi. Har component ka `useState` us component ki hook list mein apna slot leta hai.
:::

::: quiz
@q `useInterval` mein `setInterval(() => setCount(count + 1), 1000)` effect ke andar `[]` deps ke saath. Kya hoga?
@options
- Count har second badhega
- Count kabhi nahi badhega
- Infinite loop error
- Count 1 pe atak jaayega
@answer 4
@explain Interval callback ne pehle render ka `count` (0) pakda, toh har tick `setCount(1)`. Fix: functional update, callback ref, ya `useEffectEvent`.
:::

::: quiz
@q `useEffectEvent` se bana function kahan se call karna chahiye?
@options
- Kahin se bhi, render ke dauraan bhi
- Sirf event handlers (`onClick`) se
- Sirf effects aur unke andar lagaye gaye callbacks se, aur use deps mein nahi daalte
- Sirf doosre custom hooks ko pass karke
@answer 3
@explain `useEffectEvent` effect ka non-reactive hissa hai: effect ke andar (ya uske listener/timer callback mein) call karo, deps mein mat daalo, render mein ya props ke through pass mat karo.
:::

::: quiz
@q `useSyncExternalStore(subscribe, () => ({ w: window.innerWidth }))` mein kya problem hai?
@options
- `getSnapshot` har call naya object deta hai, toh infinite re-render
- Koi problem nahi
- `subscribe` mein `resize` event exist nahi karta
- Server pe crash, aur kuch nahi
@answer 1
@explain React snapshots ko `Object.is` se compare karta hai. Har call naya object → har baar "badla" → render loop. Snapshot cache karo ya primitive return karo.
:::

::: quiz
@q `useFetch(id)` mein id 1 → 2 jaldi badla, id 1 ka response baad mein aaya. Naive hook (bina cleanup) kya dikhayega?
@options
- id 2 ka data
- id 1 ka data, jabki screen id 2 ki hai
- Error
- Loading hamesha
@answer 2
@explain Jo response aakhri aaye woh jeet-ta hai. Fix: cleanup mein `ignore = true` aur `AbortController.abort()`.
:::

::: quiz
@q `useLocalStorage` mein ek tab mein value set ki. Usi tab mein same key wala doosra component?
@options
- `storage` event se turant update hoga
- Page reload ke bina kabhi nahi, kisi bhi tab mein
- Error, ek key do jagah use nahi ho sakti
- Update nahi hoga, `storage` event sirf doosre tabs mein fire hota hai
@answer 4
@explain Browser `storage` event sirf doosre documents mein bhejta hai. Same tab sync ke liye shared store + listeners (ya custom event) chahiye.
:::

::: quiz
@q Hook se `return [value, setValue]` (bina `as const`) TypeScript mein kya type deta hai?
@options
- `readonly [T, Dispatch<SetStateAction<T>>]`
- `[T, Dispatch<SetStateAction<T>>]`
- `(T | Dispatch<SetStateAction<T>>)[]`, toh destructured setter call nahi hota
- `any[]`
@answer 3
@explain Array literal union array infer hota hai. `as const` ya explicit tuple return type se tuple milta hai.
:::

::: quiz
@q `renderHook` ke baad `const { count, increment } = result.current; act(() => increment());` ke baad `count`?
@options
- Purani value, kyunki destructuring pehle render ka snapshot hai
- Nayi value, `act` ne update kar diya
- `undefined`
- Error, `act` ke bahar destructure nahi kar sakte
@answer 1
@explain `count` ek plain value hai jo copy ho chuki. Latest value ke liye har baar `result.current.count` padho.
:::

::: quiz
@q Strict Mode (dev) mein `useChatConnection('general')` mount hua. Effect log?
@options
- connect general
- connect general, connect general
- connect general, disconnect general, connect general
- disconnect general, connect general
@answer 3
@explain Dev Strict Mode mount pe setup → cleanup → setup chalata hai taaki missing cleanup pakda jaaye. Production mein ek hi connect.
:::

::: quiz
@q Custom hook mein `if (!user) return null;` ke baad `useMemo` hai. `user` null se value bana. Kya hoga?
@options
- Sab theek, `useMemo` ab chalega
- Error: pichhle render se zyada hooks render hue
- `useMemo` pehle render ki value dega
- Sirf lint warning, runtime pe koi farak nahi
@answer 2
@explain Early return bhi condition hai. Pehle render mein 0 hooks, doosre mein 1, toh React ka call-order matching toot-ta hai. Saare hooks return se pehle rakho.
:::
