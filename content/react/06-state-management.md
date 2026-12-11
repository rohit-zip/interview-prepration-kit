# State management: Context, Redux Toolkit, Zustand, TanStack Query

"Kaunsi state management library use karte ho, aur kyun?" ye frontend rounds ka pakka sawaal hai, aur galat jawab hai "Redux, kyunki sab use karte hain". Sahi jawab ek sawaal se shuru hota hai: **ye state hai kis type ki?** Server se aaya data, ek dropdown ka open/close, URL ka filter, form ka input: chaaron alag cheezein hain aur chaaron ke liye alag tool sahi hai. Is chapter mein: state ko classify karna (sabse important table), Context (kab theek hai, kyun saare consumers re-render hote hain, aur uske fixes, render counts ke saath), Context + `useReducer` mini-store, Redux Toolkit (slice, Immer, `configureStore`, `useSelector`/`useDispatch`, `createSelector`, `createAsyncThunk`, RTK Query), Zustand (selectors se re-render control, React ke bahar access, middleware), TanStack Query (server state ek cache hai: `staleTime` vs `gcTime`, dedupe, mutations, invalidation, optimistic updates, `useSuspenseQuery`) aur "useEffect + fetch" kyun kaafi nahi, URL state, form state, Next.js App Router mein ye sab kaise badalta hai, ek comparison table, aur traps. Saare `run dom` examples React 19.3 ke development build pe jsdom mein chalaye gaye hain, installed versions ke saath: Redux Toolkit 2, react-redux 9, Zustand 5, TanStack Query 5.

## Pehle state ko classify karo

| Type | Example | Kahan rehti hai | Sahi tool |
|---|---|---|---|
| **Local UI state** | Modal open hai?, input ki value, hover, selected tab | Ek component (ya uske paas) | `useState` / `useReducer` |
| **Shared client state** | Cart (checkout se pehle), theme, sidebar collapsed, multi-step wizard, editor ka document | Kai door-door ke components | Context (kam badle toh), Zustand, Redux Toolkit |
| **Server state** | Products list, user profile, orders, notifications | **Server pe.** Client ke paas bas ek copy (cache) hai jo purani ho sakti hai | TanStack Query, RTK Query, SWR; Next.js mein Server Components |
| **URL state** | Search query, filters, sort, page number, selected item id | URL (`?q=shoes&page=2`) | Router: `useSearchParams`, Next.js `searchParams` |
| **Form state** | Field values, validation errors, submitting/dirty | Form ke andar | Uncontrolled + `FormData`, React 19 Actions (`useActionState`), React Hook Form |

Sabse badi galti: **server state ko client state ki tarah treat karna.** Products ko Redux store mein daal ke `useEffect` se bharna, phir khud loading flags, caching, refetch, invalidation likhna. Server state ki problems alag hain: ye purani (stale) ho jaati hai, kai components ek hi data maangte hain (dedupe), mutation ke baad refresh chahiye, network fail hota hai (retry). Inke liye bana tool (TanStack Query) lagao, aur jo bacha (asli client state) woh aksar itna chhota hota hai ki `useState` + thoda Context kaafi hai.

::: interview
"State management kaise choose karte ho?" Jawab ka structure: (1) pehle classify karo: local, shared client, server, URL, form; (2) local ko local rakho (colocation), lift tabhi karo jab zaroorat ho; (3) server state ke liye TanStack Query/RTK Query (ya Next.js mein Server Components); (4) filters/pagination URL mein; (5) jo shared client state bachi, woh kam badle toh Context, zyada badle ya bada team ho toh Zustand/Redux Toolkit. Example do: "theme Context mein, cart Zustand mein, products TanStack Query mein, filters URL mein".
:::

## Local state pehle, aur colocation

State ko utna hi upar rakho jitna zaroori hai. Do siblings ko same value chahiye toh common parent mein lift karo ([react-02](#/topic/react-02)). Global store mein sab kuch daalne ki aadat se: har keystroke pe global update, har component store se juda, aur "ye value kaun badal raha hai" dhoondhna mushkil. Java mein bhi har cheez ko singleton bean mein nahi rakhte; request-scoped ya method-local variable kaafi hota hai.

Prop drilling (5 level tak prop pass karna) ka pehla ilaaj Context nahi, **composition** hai: beech ke components ko `children` ya slot props do, taaki data seedha wahan pahunche jahan chahiye:

```tsx
import type { ReactNode } from 'react';

type User = { name: string };

function Layout({ header, children }: { header: ReactNode; children: ReactNode }) {
  return <div><header>{header}</header><main>{children}</main></div>;
}
function Avatar({ user }: { user: User }) {
  return <span>{user.name}</span>;
}

// Layout never sees `user`: the page passes the finished <Avatar> as a slot.
export function Page({ user }: { user: User }) {
  return (
    <Layout header={<Avatar user={user} />}>
      <p>Welcome back</p>
    </Layout>
  );
}
```

## Context

### Basics (React 19 syntax)

Context ek value ko tree mein neeche "broadcast" karta hai bina props ke. React 19 mein provider ke liye seedha `<ThemeContext value={...}>` likhte ho (`.Provider` abhi bhi chalta hai, par purana style hai), aur padhne ke liye `useContext(ThemeContext)` ya `use(ThemeContext)` (`use` ko `if` ke andar bhi call kar sakte ho).

```tsx run dom
import { createContext, use, useContext, useState } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';

type Theme = 'light' | 'dark';
const ThemeContext = createContext<{ theme: Theme; toggle: () => void } | null>(null);

function useTheme() {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be used inside <ThemeProvider>');
  return ctx;
}

function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setTheme] = useState<Theme>('light');
  const toggle = () => setTheme(t => (t === 'light' ? 'dark' : 'light'));
  return <ThemeContext value={{ theme, toggle }}>{children}</ThemeContext>;   // React 19: no .Provider
}

function Toolbar() {
  const { theme, toggle } = useTheme();
  return <button onClick={toggle}>theme: {theme}</button>;
}
function Banner({ show }: { show: boolean }) {
  if (!show) return null;
  const ctx = use(ThemeContext);           // `use` may sit after an early return
  return <p>banner in {ctx?.theme} mode</p>;
}

render(<ThemeProvider><Toolbar /><Banner show /></ThemeProvider>);
fireEvent.click(screen.getByRole('button'));
console.log(screen.getByRole('button').textContent, '|', screen.getByText(/banner/).textContent);

try {
  render(<Toolbar />);                      // no provider above
} catch (e) {
  console.log('without provider:', (e as Error).message);
}
```

```output
theme: dark | banner in dark mode
without provider: useTheme must be used inside <ThemeProvider>
```

`null` default + custom hook jo provider na hone pe throw kare: ye pattern bugs ko jaldi pakadta hai (warna consumer chupchaap default value pe chalta rehta).

Spring se aaye ho toh: Context **dependency injection** jaisa hai, state manager nahi. `@Autowired` ki tarah ye batata hai "ye cheez kahan se milegi"; value kaise store/update hogi woh `useState`/`useReducer` (ya koi store) ka kaam hai. Context ka sabse achha use ek **stable dependency** inject karna hai: theme, logged-in user, locale, feature flags, ek API client, ya ek store ka reference.

### Performance problem: har consumer re-render hota hai

Context ka rule simple aur sakht hai: provider ki `value` badli (by reference, `Object.is`) toh **har** component jo us context ko padhta hai re-render hota hai, chahe usne value ka sirf ek field use kiya ho jo badla hi nahi. Context mein selector nahi hota.

```tsx run dom
import { createContext, useContext, useState, memo } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';

type AppState = { theme: string; user: string; setTheme: (t: string) => void };
const AppContext = createContext<AppState | null>(null);
const renders: Record<string, number> = { ThemeLabel: 0, UserBadge: 0, Sidebar: 0 };

function AppProvider({ children }: { children: React.ReactNode }) {
  const [theme, setTheme] = useState('light');
  const [user] = useState('asha');
  return <AppContext value={{ theme, user, setTheme }}>{children}</AppContext>;
}
const ThemeLabel = memo(function ThemeLabel() {
  renders.ThemeLabel++;
  const { theme, setTheme } = useContext(AppContext)!;
  return <button onClick={() => setTheme('dark')}>{theme}</button>;
});
const UserBadge = memo(function UserBadge() {
  renders.UserBadge++;
  const { user } = useContext(AppContext)!;     // only reads `user`
  return <span>{user}</span>;
});
const Sidebar = memo(function Sidebar() {         // does not read the context at all
  renders.Sidebar++;
  return <nav>links</nav>;
});

render(<AppProvider><ThemeLabel /><UserBadge /><Sidebar /></AppProvider>);
console.log('mount      :', renders);
fireEvent.click(screen.getByRole('button'));
console.log('theme only :', renders);
```

```output
mount      : { ThemeLabel: 1, UserBadge: 1, Sidebar: 1 }
theme only : { ThemeLabel: 2, UserBadge: 2, Sidebar: 1 }
```

Theme badla, `user` nahi, phir bhi `UserBadge` re-render hua: woh context padhta hai, aur context ki value naya object hai. `memo` bhi nahi bachata, kyunki context change `memo` ko bypass karta hai. `Sidebar` context nahi padhta, aur `children` ke roop mein aaya tha (provider ke parent ne banaya), isliye bach gaya.

Theme jaisi cheez ke liye ye theek hai: saal mein do baar badalti hai. Problem tab hai jab Context mein **tez badalne wali** state daalo (form input, mouse position, cart jisme har click pe update) aur uske 200 consumers hon.

### Fixes

1. **Context split karo**: jo cheezein saath nahi badalti unhe alag contexts mein. `ThemeContext`, `UserContext`: theme badle toh sirf theme ke consumers.
2. **Value memoize karo**: provider ka parent kisi aur wajah se re-render ho toh `value={{...}}` naya object banata hai aur saare consumers re-render. `useMemo` se value tabhi badlo jab andar ka data badle.
3. **State aur dispatch alag**: jo components sirf actions bhejte hain (buttons) unhe state wala context mat padhao. `dispatch` (aur `useState` ka setter) stable hota hai, toh dispatch-only context kabhi nahi badalta.
4. **Selector chahiye toh store lo**: Zustand/Redux mein component sirf apna slice subscribe karta hai. Context ko selector dene wali libraries bhi hain (`use-context-selector`), par us point pe aksar store hi behtar hai.

Fix 2 ka effect dekho. Provider ke parent ka ek unrelated counter badalta hai:

```tsx run dom
import { createContext, useContext, useMemo, useState, memo } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';

type Session = { user: string; logout: () => void };
const SessionContext = createContext<Session | null>(null);
let consumerRenders = 0;

const UserBadge = memo(function UserBadge() {
  consumerRenders++;
  return <span>{useContext(SessionContext)!.user}</span>;
});

function App({ memoize }: { memoize: boolean }) {
  const [clicks, setClicks] = useState(0);         // unrelated state in the provider's owner
  const [user, setUser] = useState('asha');
  const plain = { user, logout: () => setUser('guest') };
  const memoized = useMemo(() => ({ user, logout: () => setUser('guest') }), [user]);
  return (
    <SessionContext value={memoize ? memoized : plain}>
      <button onClick={() => setClicks(clicks + 1)}>clicks {clicks}</button>
      <UserBadge />
    </SessionContext>
  );
}

for (const memoize of [false, true]) {
  consumerRenders = 0;
  const { unmount } = render(<App memoize={memoize} />);
  for (let i = 0; i < 3; i++) fireEvent.click(screen.getByRole('button'));
  console.log(`value ${memoize ? 'useMemo  ' : 'new object'}: UserBadge rendered ${consumerRenders} time(s) for 1 mount + 3 unrelated clicks`);
  unmount();
}
```

```output
value new object: UserBadge rendered 4 time(s) for 1 mount + 3 unrelated clicks
value useMemo  : UserBadge rendered 1 time(s) for 1 mount + 3 unrelated clicks
```

React Compiler ([react-04](#/topic/react-04), [react-08](#/topic/react-08)) aise object literals ko khud memoize kar deta hai, par compiler na ho toh `useMemo` haath se lagao.

### Context + `useReducer`: ek mini-store

Medium apps mein ek seedha pattern: `useReducer` se state + actions, aur **do contexts**: ek state ke liye, ek `dispatch` ke liye. Buttons sirf dispatch padhte hain, isliye state badalne pe re-render nahi hote:

```tsx run dom
import { createContext, useContext, useReducer, memo, type Dispatch, type ReactNode } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';

type Item = { id: string; qty: number };
type Action = { type: 'add'; id: string } | { type: 'remove'; id: string };

function cartReducer(items: Item[], action: Action): Item[] {
  switch (action.type) {
    case 'add': {
      const found = items.find(i => i.id === action.id);
      return found
        ? items.map(i => (i.id === action.id ? { ...i, qty: i.qty + 1 } : i))
        : [...items, { id: action.id, qty: 1 }];
    }
    case 'remove':
      return items.filter(i => i.id !== action.id);
  }
}

const CartState = createContext<Item[]>([]);
const CartDispatch = createContext<Dispatch<Action>>(() => {});

function CartProvider({ children }: { children: ReactNode }) {
  const [items, dispatch] = useReducer(cartReducer, []);
  return (
    <CartDispatch value={dispatch}>
      <CartState value={items}>{children}</CartState>
    </CartDispatch>
  );
}

const renders = { AddButton: 0, CartCount: 0 };
const AddButton = memo(function AddButton({ id }: { id: string }) {
  renders.AddButton++;
  const dispatch = useContext(CartDispatch);        // dispatch identity never changes
  return <button onClick={() => dispatch({ type: 'add', id })}>add {id}</button>;
});
const CartCount = memo(function CartCount() {
  renders.CartCount++;
  const items = useContext(CartState);
  return <p>{items.reduce((n, i) => n + i.qty, 0)} items</p>;
});

render(<CartProvider><AddButton id="pen" /><CartCount /></CartProvider>);
fireEvent.click(screen.getByText('add pen'));
fireEvent.click(screen.getByText('add pen'));
console.log(screen.getByText(/items/).textContent, renders);
```

```output
2 items { AddButton: 1, CartCount: 3 }
```

`AddButton` sirf ek baar render hua (mount), do clicks ke baad bhi. Reducer pure function hai, toh use alag se test kar sakte ho (`cartReducer([], { type: 'add', id: 'pen' })`), bilkul Redux jaisa. Ye "Redux without Redux" chhote-medium apps ke liye kaafi hai. Limit: `CartState` padhne wala har component har cart change pe re-render hoga (selector nahi hai), aur devtools/middleware nahi hain.

## Redux Toolkit (RTK)

Redux ka model: poori app ki shared state **ek store** mein, ek plain object. UI state ko seedha nahi badalta; woh ek **action** (`{ type, payload }`) **dispatch** karta hai. **Reducer** (pure function `(state, action) => newState`) naya state banata hai. Components **selectors** se store ka hissa padhte hain, aur sirf tab re-render hote hain jab unka selected hissa badle.

```mermaid
flowchart LR
  UI["Component"] -->|"dispatch(action)"| Store
  Store -->|"reducer(state, action)"| Store
  Store -->|"useSelector(selector)"| UI
```

Purana Redux boilerplate ka ghar tha (action types, action creators, switch reducers, immutable spreads). **Redux Toolkit** (RTK) ab official tareeka hai, aur ye sab ek `createSlice` mein samet deta hai:

| RTK API | Kya karta hai |
|---|---|
| `createSlice({ name, initialState, reducers })` | Reducer + action creators ek saath. Reducers ke andar "mutate" karne wala code likho; **Immer** use draft pe chala ke naya immutable state banata hai |
| `configureStore({ reducer })` | Store + Redux DevTools + thunk middleware + dev checks (state mutate karna, non-serializable values) |
| `useSelector` / `useDispatch` (react-redux) | Store padho / action bhejo. `withTypes<RootState>()` se typed hooks |
| `createSelector` | Memoized derived data (input same → purana result, dobara compute nahi) |
| `createAsyncThunk` | Async logic: `pending` / `fulfilled` / `rejected` actions khud dispatch karta hai |
| `createApi` (RTK Query) | Server state: fetching, caching, invalidation, hooks generate karta hai |

Poora flow chala ke dekho: slice, store, Provider, typed hooks, memoized selector, async thunk, aur render counts:

```tsx run dom
import { configureStore, createSlice, createAsyncThunk, createSelector, type PayloadAction } from '@reduxjs/toolkit';
import { Provider, useSelector, useDispatch } from 'react-redux';
import { createRoot } from 'react-dom/client';
import { act } from '@testing-library/react';

type Item = { id: string; price: number; qty: number };
type CartState = { items: Item[]; coupon: string | null; status: 'idle' | 'loading' | 'failed' };
const initialState: CartState = { items: [], coupon: null, status: 'idle' };

// Async logic: dispatches cart/load/pending, then cart/load/fulfilled (or /rejected)
const loadCart = createAsyncThunk('cart/load', async (userId: string) => {
  await new Promise(r => setTimeout(r, 5));            // pretend HTTP call for userId
  return [{ id: 'pen', price: 20, qty: 2 }] as Item[];
});

const cartSlice = createSlice({
  name: 'cart',
  initialState,
  reducers: {
    added(state, action: PayloadAction<Item>) {
      state.items.push(action.payload);                // looks like a mutation; Immer makes it immutable
    },
    couponApplied(state, action: PayloadAction<string>) {
      state.coupon = action.payload;
    },
  },
  extraReducers: builder => {
    builder
      .addCase(loadCart.pending, state => { state.status = 'loading'; })
      .addCase(loadCart.fulfilled, (state, action) => { state.status = 'idle'; state.items = action.payload; })
      .addCase(loadCart.rejected, state => { state.status = 'failed'; });
  },
});
const { added, couponApplied } = cartSlice.actions;

const store = configureStore({ reducer: { cart: cartSlice.reducer } });
type RootState = ReturnType<typeof store.getState>;
type AppDispatch = typeof store.dispatch;
const useAppSelector = useSelector.withTypes<RootState>();
const useAppDispatch = useDispatch.withTypes<AppDispatch>();

let totalComputations = 0;
const selectTotal = createSelector([(s: RootState) => s.cart.items], items => {
  totalComputations++;
  return items.reduce((sum, i) => sum + i.price * i.qty, 0);
});

const renders = { Total: 0, Coupon: 0 };
function Total() {
  renders.Total++;
  return <p>Total {useAppSelector(selectTotal)}</p>;
}
function Coupon() {
  renders.Coupon++;
  const coupon = useAppSelector(s => s.cart.coupon);
  const dispatch = useAppDispatch();
  return <button onClick={() => dispatch(couponApplied('SAVE10'))}>coupon {coupon ?? '-'}</button>;
}

console.log('action object:', added({ id: 'book', price: 300, qty: 1 }));
const el = document.createElement('div');
await act(async () => createRoot(el).render(<Provider store={store}><Total /><Coupon /></Provider>));
console.log('mount         :', el.innerHTML, renders, 'computations', totalComputations);

await act(async () => { store.dispatch(couponApplied('SAVE10')); });
console.log('coupon change :', renders, 'computations', totalComputations);

await act(async () => { store.dispatch(added({ id: 'book', price: 300, qty: 1 })); });
console.log('item added    :', el.innerHTML, renders, 'computations', totalComputations);

const pending = store.dispatch(loadCart('u-1'));
console.log('thunk started : status =', store.getState().cart.status);
await act(async () => { await pending; });
console.log('thunk done    : status =', store.getState().cart.status, '|', el.innerHTML);
```

```output
action object: { type: 'cart/added', payload: { id: 'book', price: 300, qty: 1 } }
mount         : <p>Total 0</p><button>coupon -</button> { Total: 1, Coupon: 1 } computations 1
coupon change : { Total: 1, Coupon: 2 } computations 1
item added    : <p>Total 300</p><button>coupon SAVE10</button> { Total: 2, Coupon: 2 } computations 2
thunk started : status = loading
thunk done    : status = idle | <p>Total 40</p><button>coupon SAVE10</button>
```

Padhne layak baatein:

- **Action** bas ek plain object hai: `type` slice ke `name` + reducer ke naam se bana.
- **Coupon change** pe sirf `Coupon` re-render hua; `Total` ka selected value (number) same tha, toh woh nahi hua, aur `createSelector` ne total dobara compute nahi kiya (input `items` array same reference tha). Ye Context se bada fark hai: **har component sirf apna slice subscribe karta hai.**
- **Item added** pe `items` naya array bana (Immer ne), toh total dobara compute hua aur `Total` re-render.
- **Thunk** ne `pending` turant dispatch kiya (status `loading`), aur promise poora hone pe `fulfilled`. Component ko bas `dispatch(loadCart(id))` karna hai.

### Selector ke rules

`useSelector(selector)` har dispatch ke baad selector chalata hai aur result ko pichhle result se `===` compare karta hai. Alag hua toh re-render. Isliye:

- Selector se **primitive ya store ka existing reference** lauto (`s.cart.coupon`, `s.cart.items`).
- `s.cart.items.filter(...)` ya `{ a: s.x, b: s.y }` jaisa **naya object/array har baar** lautaoge toh har dispatch pe re-render (Trap 3). Derived data ke liye `createSelector`, ya kai fields ke liye `shallowEqual` (react-redux) second argument.
- Derived values store mein mat rakho (total, count): selectors se nikaalo. Store mein minimal, normalized data (entities by id, `createEntityAdapter`).

### RTK Query (brief)

Server state ke liye RTK ka apna TanStack-Query-jaisa layer: endpoints declare karo, hooks generate hote hain, cache + dedupe + invalidation tags milte hain. Redux already use kar rahe ho toh ye natural choice hai:

```tsx
import { createApi, fetchBaseQuery } from '@reduxjs/toolkit/query/react';

type Todo = { id: number; title: string };

export const api = createApi({
  reducerPath: 'api',
  baseQuery: fetchBaseQuery({ baseUrl: '/api' }),
  tagTypes: ['Todo'],
  endpoints: build => ({
    getTodos: build.query<Todo[], void>({ query: () => 'todos', providesTags: ['Todo'] }),
    addTodo: build.mutation<Todo, Omit<Todo, 'id'>>({
      query: body => ({ url: 'todos', method: 'POST', body }),
      invalidatesTags: ['Todo'],           // after a successful add, getTodos refetches
    }),
  }),
});

export const { useGetTodosQuery, useAddTodoMutation } = api;
// Store setup: reducer: { [api.reducerPath]: api.reducer }, middleware: gDM => gDM().concat(api.middleware)
```

### Redux kab worth it hai, kab overkill

| Worth it | Overkill |
|---|---|
| Badi team, bahut saari shared client state, strict conventions chahiye | Chhoti/medium app jiski zyaadatar state server se aati hai |
| Complex updates jinhe trace/replay karna hai (Redux DevTools: time-travel, action log) | Sirf theme + logged-in user share karna hai |
| Undo/redo, collaborative editing, offline queue jaisi event-like logic | Har form input global store mein daalna |
| Already Redux codebase (tab server state ke liye RTK Query) | Next.js App Router app jahan data Server Components se aata hai |

Interview line: "Redux predictable updates (pure reducers, ek direction, har change ek action) aur tooling deta hai, cost hai indirection aur ceremony. RTK ne ceremony bahut kam kar di, par chhoti app ke liye Zustand ya sirf Context + TanStack Query zyada simple hai."

## Zustand

Zustand ek chhota (~1 KB) store hai: ek hook jo store bhi hai. Na Provider, na actions/reducers ki ceremony. State aur usse badalne wale functions (actions) ek hi object mein, aur components **selector** se sirf apna hissa padhte hain:

```tsx run dom
import { create } from 'zustand';
import { useShallow } from 'zustand/react/shallow';
import { createRoot } from 'react-dom/client';
import { act } from '@testing-library/react';

type CartStore = {
  items: string[];
  coupon: string | null;
  add: (id: string) => void;
  applyCoupon: (code: string) => void;
};

const useCart = create<CartStore>()(set => ({
  items: [],
  coupon: null,
  add: id => set(state => ({ items: [...state.items, id] })),   // immutable update, merged shallowly
  applyCoupon: code => set({ coupon: code }),
}));

const renders = { Count: 0, CouponLabel: 0, WholeStore: 0, Picked: 0 };
function Count() {
  renders.Count++;
  const n = useCart(s => s.items.length);            // re-renders only when the length changes
  return <p>{n} items</p>;
}
function CouponLabel() {
  renders.CouponLabel++;
  const coupon = useCart(s => s.coupon);
  return <p>coupon {coupon ?? '-'}</p>;
}
function WholeStore() {
  renders.WholeStore++;
  const store = useCart();                             // no selector: re-renders on every change
  return <p>whole {store.items.length}</p>;
}
function Picked() {
  renders.Picked++;
  // several fields as an object: useShallow compares them field by field
  const { coupon, add } = useCart(useShallow(s => ({ coupon: s.coupon, add: s.add })));
  return <button onClick={() => add('pen')}>picked {coupon ?? '-'}</button>;
}

const el = document.createElement('div');
await act(async () => createRoot(el).render(<><Count /><CouponLabel /><WholeStore /><Picked /></>));
console.log('mount        :', renders);
await act(async () => useCart.getState().add('pen'));          // outside React: getState()
console.log('item added   :', renders);
await act(async () => useCart.getState().applyCoupon('SAVE10'));
console.log('coupon set   :', renders);

// Outside React: subscribe and setState (e.g. from a WebSocket handler or a test)
const unsubscribe = useCart.subscribe((state, prev) =>
  console.log(`subscriber: items ${prev.items.length} -> ${state.items.length}`));
useCart.setState({ items: [] });
unsubscribe();
```

```output
mount        : { Count: 1, CouponLabel: 1, WholeStore: 1, Picked: 1 }
item added   : { Count: 2, CouponLabel: 1, WholeStore: 2, Picked: 1 }
coupon set   : { Count: 2, CouponLabel: 2, WholeStore: 3, Picked: 2 }
subscriber: items 1 -> 0
```

- **Item added**: `Count` (length badla) aur `WholeStore` (sab subscribe) re-render; `CouponLabel` aur `Picked` nahi, kyunki unka selected data same tha.
- **Coupon set**: `CouponLabel`, `WholeStore`, `Picked` re-render; `Count` nahi.
- `useCart()` bina selector = poore store ka subscription: Context jaisa hi "sab re-render". Hamesha selector do.
- `useShallow`: selector naya object lautaye (`{ coupon, add }`) toh normally har baar "badla hua" lagega (Zustand 5 mein ye infinite loop warning tak ja sakta hai). `useShallow` fields ko ek-ek karke compare karta hai.
- `getState()`, `setState()`, `subscribe()` React ke **bahar** chalte hain: WebSocket handler, analytics, tests, ya non-React code store ko padh/badal sakta hai. Redux mein bhi `store.getState()`/`store.dispatch` milta hai, Context mein ye nahi hota.

### Middleware: persist aur devtools

```tsx
import { create } from 'zustand';
import { devtools, persist, createJSONStorage } from 'zustand/middleware';

type Prefs = { theme: 'light' | 'dark'; toggleTheme: () => void };

export const usePrefs = create<Prefs>()(
  devtools(                                         // shows actions in Redux DevTools
    persist(                                        // saves to localStorage, restores on load
      set => ({
        theme: 'light',
        toggleTheme: () => set(s => ({ theme: s.theme === 'light' ? 'dark' : 'light' })),
      }),
      { name: 'prefs', storage: createJSONStorage(() => localStorage) },
    ),
  ),
);
```

`immer` middleware bhi hai (Redux jaisa "mutate" syntax). Next.js mein dhyan: module-level store **server pe saari requests mein shared** hota hai (Node process ek hai). User-specific data waale store ko SSR mein per-request banana padta hai (store ko Context ke through provide karo, `createStore` + provider pattern), warna ek user ka data doosre ke HTML mein leak ho sakta hai. Persisted state se hydration mismatch bhi ho sakta hai (server ko localStorage nahi dikhta).

## TanStack Query: server state ek cache hai

### "useEffect + fetch" kyun kaafi nahi

Ek bug se shuru karo. User jaldi-jaldi profile badalta hai: pehle id 1 (slow response), phir id 2 (fast). Bina cleanup ke:

```tsx run dom
import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { act } from '@testing-library/react';

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
let finished = 0;
async function fetchUser(id: number): Promise<string> {
  await sleep(id === 1 ? 30 : 5);                  // the first request is slower
  finished++;
  return `User ${id}`;
}

function NaiveProfile({ id }: { id: number }) {
  const [name, setName] = useState('loading');
  useEffect(() => { fetchUser(id).then(setName); }, [id]);
  return <p>id={id} shows {name}</p>;
}
function SafeProfile({ id }: { id: number }) {
  const [name, setName] = useState('loading');
  useEffect(() => {
    let ignore = false;
    fetchUser(id).then(n => { if (!ignore) setName(n); });
    return () => { ignore = true; };                // a stale response is dropped
  }, [id]);
  return <p>id={id} shows {name}</p>;
}

for (const Profile of [NaiveProfile, SafeProfile]) {
  finished = 0;
  const el = document.createElement('div');
  const root = createRoot(el);
  await act(async () => root.render(<Profile id={1} />));
  await act(async () => root.render(<Profile id={2} />));   // user switches quickly
  while (finished < 2) await act(async () => { await sleep(10); });   // wait for both responses
  console.log(Profile.name.padEnd(13), el.innerHTML);
}
```

```output
NaiveProfile  <p>id=2 shows User 1</p>
SafeProfile   <p>id=2 shows User 2</p>
```

Naive version id 2 pe **User 1** dikha raha hai: slow purana response baad mein aaya aur naye ko overwrite kar diya (race condition). Cleanup flag ise theek karta hai, par list abhi lambi hai jo har `useEffect` fetch mein haath se likhni padegi:

| Zaroorat | useEffect + fetch | TanStack Query |
|---|---|---|
| Race conditions | Har jagah `ignore` flag / `AbortController` | Key ke hisaab se khud |
| Caching (wapas aao toh turant data) | Nahi, har mount pe naya fetch + spinner | Cache by `queryKey` |
| Dedupe (5 components, same data) | 5 requests | 1 request |
| Background refresh (stale data) | Khud likho | Mount, window focus, reconnect, interval pe |
| Retry on failure | Khud likho | Default 3 retries, exponential backoff |
| Mutation ke baad refresh | Manually refetch functions pass karo | `invalidateQueries` |
| Pagination, infinite scroll, prefetch | Khud likho | `placeholderData`, `useInfiniteQuery`, `prefetchQuery` |
| Loading/error state | Har component mein 3 `useState` | `isPending`, `isError`, `isFetching` |

Spring analogy: TanStack Query client ka `@Cacheable` hai: `queryKey` = cache key, `queryFn` = method body, `invalidateQueries` = `@CacheEvict`. Plus woh "stale" hone ka concept aur background refresh deta hai, jo Spring cache mein TTL se approximate karte ho ([hld-13](#/topic/hld-13)).

### Core concepts

- **`QueryClient`**: cache ka malik. App ke upar `<QueryClientProvider client={queryClient}>`.
- **`queryKey`**: array, cache ki key. Jo bhi query ko change karta hai woh key mein daalo: `['todos', { status, page }]`. Key badli = alag cache entry = naya fetch.
- **`queryFn`**: promise lautane wala function (fetch, axios, kuch bhi). Error throw kare toh query error state mein.
- **States**: `isPending` (abhi tak data nahi), `isFetching` (koi request chal rahi hai, background refetch bhi), `isError`, `isSuccess`. Pehli load = pending + fetching; background refresh = success + fetching (purana data dikhta rehta hai).

**`staleTime` vs `gcTime`** (interview favourite, v4 mein `gcTime` ka naam `cacheTime` tha):

| | `staleTime` | `gcTime` |
|---|---|---|
| Sawaal | Data kitni der tak "fresh" maana jaaye? | Koi use nahi kar raha toh cache mein kitni der rakhein? |
| Default | `0` (turant stale) | 5 minute |
| Effect | Fresh data pe mount/focus pe refetch **nahi** hota. Stale pe cache se turant dikhao **aur** background mein refetch | Last observer unmount hone ke baad timer; khatam hone pe entry delete |
| Kab badhao | Data kam badalta hai (config, country list): `staleTime: 5 * 60_000` ya `Infinity` | Rarely; navigation back pe instant data chahiye toh default kaafi |

Ek line mein: **staleTime = kab refetch karna hai, gcTime = kab bhool jaana hai.**

### Demo: dedupe, loading → success, mutation + invalidation

Do components same `['todos']` maangte hain. Fake server har call print karta hai:

```tsx run dom
import { QueryClient, QueryClientProvider, useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

const db = ['Buy milk'];
let gets = 0;
async function fetchTodos(): Promise<string[]> {
  gets++;
  console.log(`  [server] GET /todos (call ${gets})`);
  await new Promise(r => setTimeout(r, 10));
  return [...db];
}
async function addTodo(title: string): Promise<void> {
  await new Promise(r => setTimeout(r, 5));
  db.push(title);
  console.log(`  [server] POST /todos "${title}"`);
}

function TodoCount() {
  const todos = useQuery({ queryKey: ['todos'], queryFn: fetchTodos });
  const count = todos.isPending ? 'loading' : todos.isError ? 'error' : todos.data.length;
  return <p>count: {count}{todos.isFetching ? ' (fetching)' : ''}</p>;
}
function TodoList() {
  const queryClient = useQueryClient();
  const todos = useQuery({ queryKey: ['todos'], queryFn: fetchTodos });
  const add = useMutation({
    mutationFn: addTodo,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['todos'] }),   // mark stale + refetch
  });
  if (todos.isPending) return <p>list: loading</p>;
  if (todos.isError) return <p>list: {todos.error.message}</p>;
  return (
    <div>
      <ul>{todos.data.map(t => <li key={t}>{t}</li>)}</ul>
      <button onClick={() => add.mutate('Pay rent')}>add</button>
    </div>
  );
}

const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
const { container, unmount } = render(
  <QueryClientProvider client={queryClient}>
    <TodoCount />
    <TodoList />
  </QueryClientProvider>
);
console.log('1. first render:', container.innerHTML);
await screen.findByText('Buy milk');
console.log('2. loaded      :', container.innerHTML);

fireEvent.click(screen.getByText('add'));
await screen.findByText('Pay rent');
await waitFor(() => { if (container.innerHTML.includes('fetching')) throw new Error('still fetching'); });
console.log('3. after add   :', container.innerHTML);
console.log('GET calls:', gets);

unmount();
queryClient.clear();        // drop cache timers so the process can exit
```

```output
  [server] GET /todos (call 1)
1. first render: <p>count: loading (fetching)</p><p>list: loading</p>
2. loaded      : <p>count: 1</p><div><ul><li>Buy milk</li></ul><button>add</button></div>
  [server] POST /todos "Pay rent"
  [server] GET /todos (call 2)
3. after add   : <p>count: 2</p><div><ul><li>Buy milk</li><li>Pay rent</li></ul><button>add</button></div>
GET calls: 2
```

- Do components, **ek** GET (call 1): same key ki in-flight query share hoti hai ([js-07](#/topic/js-07) ka promise memoization, library level pe).
- Pehle render pe `count: loading (fetching)` aur `list: loading`: dono same cache entry dekh rahe hain.
- Mutation ke `onSuccess` mein `invalidateQueries(['todos'])` ne query ko stale mark kiya aur active observers ke liye refetch chalaya (call 2), dono components naye data ke saath. Koi manual "refresh list" prop drilling nahi.

### `staleTime` ka effect

Component unmount karke dobara mount karo (jaise tab badal ke wapas aana):

```tsx run dom
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';

let gets = 0;
const fetchRates = async () => {
  gets++;
  await new Promise(r => setTimeout(r, 5));
  return { usd: 84 };
};

function Rates({ staleTime }: { staleTime: number }) {
  const { data, isFetching } = useQuery({ queryKey: ['rates', staleTime], queryFn: fetchRates, staleTime });
  return <p>{data ? `USD ${data.usd}` : 'loading'}{isFetching ? ' (refetching)' : ''}</p>;
}

for (const staleTime of [0, 60_000]) {
  gets = 0;
  const queryClient = new QueryClient();
  const ui = <QueryClientProvider client={queryClient}><Rates staleTime={staleTime} /></QueryClientProvider>;
  const first = render(ui);
  await screen.findByText('USD 84');
  first.unmount();

  const second = render(ui);                      // come back to the screen
  console.log(`staleTime ${String(staleTime).padEnd(5)} remount shows: ${second.container.textContent}`);
  await screen.findByText('USD 84');
  console.log(`staleTime ${String(staleTime).padEnd(5)} GET calls: ${gets}`);
  second.unmount();
  queryClient.clear();
}
```

```output
staleTime 0     remount shows: USD 84 (refetching)
staleTime 0     GET calls: 2
staleTime 60000 remount shows: USD 84
staleTime 60000 GET calls: 1
```

Dono cases mein remount pe data **turant** cache se dikha (koi spinner nahi; `gcTime` abhi khatam nahi hua tha). Farak: `staleTime: 0` pe data stale tha, toh background refetch hua (`(refetching)`, 2 calls); 60 s pe data fresh tha, koi request nahi (1 call). Ye **stale-while-revalidate** hai: purana dikhao, peeche se naya lao ([hld-06](#/topic/hld-06) mein CDN ka SWR same idea hai).

### Optimistic updates

User ne "like" dabaya; server ke jawab ka wait kiye bina UI turant update karo, aur fail hone pe rollback. TanStack Query mein cache-level pattern:

```tsx
import { useMutation, useQueryClient } from '@tanstack/react-query';

type Todo = { id: number; title: string };

export function useAddTodo() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (todo: Todo) => {
      const res = await fetch('/api/todos', { method: 'POST', body: JSON.stringify(todo) });
      if (!res.ok) throw new Error('save failed');
    },
    onMutate: async newTodo => {
      await queryClient.cancelQueries({ queryKey: ['todos'] });          // stop in-flight refetches overwriting us
      const previous = queryClient.getQueryData<Todo[]>(['todos']);      // snapshot for rollback
      queryClient.setQueryData<Todo[]>(['todos'], old => [...(old ?? []), newTodo]);
      return { previous };                                               // passed to onError
    },
    onError: (_error, _todo, context) => {
      queryClient.setQueryData(['todos'], context?.previous);            // rollback
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['todos'] }),  // sync with the server either way
  });
}
```

Simple cases ke liye v5 ek aur tareeka deta hai: cache ko chhuo hi mat, list render karte waqt `mutation.variables` ko "pending" item ki tarah (halka grey) dikha do jab tak `isPending` hai. React 19 ka `useOptimistic` bhi isi idea ka built-in version hai, Actions ke saath ([react-08](#/topic/react-08)).

### `useSuspenseQuery`

`useQuery` ka Suspense version: loading pe component suspend hota hai (nearest `<Suspense>` ka fallback), error pe nearest error boundary, aur `data` ka type hamesha defined (koi `undefined` check nahi). Pattern aur waterfall ki caveat [react-05](#/topic/react-05) mein hai: ek component mein do `useSuspenseQuery` sequential chalenge (pehla suspend hua toh doosra start hi nahi hua), toh `useSuspenseQueries` ya prefetch use karo.

```tsx
import { Suspense } from 'react';
import { QueryClient, QueryClientProvider, queryOptions, useSuspenseQuery } from '@tanstack/react-query';

type Product = { id: string; name: string };

// queryOptions keeps key + fn together and typed, reusable for prefetching
const productOptions = (id: string) =>
  queryOptions({
    queryKey: ['product', id],
    queryFn: async (): Promise<Product> => (await fetch(`/api/products/${id}`)).json(),
    staleTime: 60_000,
  });

function ProductTitle({ id }: { id: string }) {
  const { data } = useSuspenseQuery(productOptions(id));   // data: Product, never undefined
  return <h1>{data.name}</h1>;
}

const queryClient = new QueryClient();
void queryClient.prefetchQuery(productOptions('p-1'));     // start early: render-as-you-fetch

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <Suspense fallback={<p>Loading product...</p>}>
        <ProductTitle id="p-1" />
      </Suspense>
    </QueryClientProvider>
  );
}
```

## URL state

Filters, search, sort, page, selected tab: agar user chahega ki link share kare, refresh pe wahi dikhe, ya back button kaam kare, toh woh state **URL** mein honi chahiye, store mein nahi. URL hi "source of truth", aur component use padh ke render karta hai. Next.js App Router mein:

```tsx
// app/products/filters.tsx
'use client';

import { usePathname, useRouter, useSearchParams } from 'next/navigation';

export function SortSelect() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const sort = searchParams.get('sort') ?? 'popular';

  function onChange(value: string) {
    const next = new URLSearchParams(searchParams.toString());
    next.set('sort', value);
    next.delete('page');                                  // a new sort starts at page 1
    router.replace(`${pathname}?${next.toString()}`, { scroll: false });
  }

  return (
    <select value={sort} onChange={e => onChange(e.target.value)}>
      <option value="popular">Popular</option>
      <option value="price-asc">Price: low to high</option>
    </select>
  );
}
```

```tsx
// app/products/page.tsx
type SearchParams = Promise<{ sort?: string; page?: string }>;

export default async function ProductsPage({ searchParams }: { searchParams: SearchParams }) {
  const { sort = 'popular', page = '1' } = await searchParams;   // Next.js 16: searchParams is a Promise
  return <p>Showing page {page}, sorted by {sort}</p>;
}
```

Server page URL se seedha padhta hai aur data server pe hi fetch karta hai; client ka select sirf URL badalta hai. Koi client store nahi, koi sync bug nahi. Plain React SPA mein React Router ka `useSearchParams` ya `nuqs` jaisi library same kaam karti hai.

## Form state

Form ki state ko global store mein daalna aam galti hai. Options:

- **Uncontrolled + `FormData`**: inputs apni value khud rakhte hain, submit pe `new FormData(form)`. Sabse kam re-renders.
- **React 19 Actions**: `<form action={fn}>`, `useActionState` (result + pending), `useFormStatus`, `useOptimistic`. Next.js Server Actions isi pe bane hain ([react-08](#/topic/react-08), [react-12](#/topic/react-12)).
- **React Hook Form** (+ Zod schema): bade forms, field-level validation, kam re-renders (uncontrolled-first).
- Controlled `useState` per field: chhote forms ke liye theek, bade forms mein har keystroke pe poora form re-render.

## Next.js App Router angle

App Router mein data **Server Components** mein server pe fetch hota hai ([react-10](#/topic/react-10), [react-12](#/topic/react-12)). Iska matlab: products, profile, orders jaisi server state ka bada hissa kabhi client cache tak aata hi nahi, HTML/RSC payload ban ke aata hai. Mutation ke baad Server Action `revalidatePath`/`updateTag`/`refresh()` se page ka data refresh karta hai. Client state libraries ka role chhota ho jaata hai:

| Pehle (SPA) | App Router mein |
|---|---|
| TanStack Query har list/detail ke liye | Server Components + Next cache; TanStack Query sirf client-heavy hisson ke liye (polling, infinite scroll, optimistic UI, dashboards) |
| Redux mein products/users | Server pe fetch, props se neeche |
| Filters store mein | URL `searchParams` (server page padhta hai) |
| Context har cheez ke liye | Context sirf client UI ke liye (theme, toasts), ek `'use client'` provider mein |

Context Providers Client Components hote hain, toh unhe ek chhoti `'use client'` file mein rakho aur root layout (Server Component) se wrap karo:

```tsx
// app/providers.tsx
'use client';

import { useState, type ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

export function Providers({ children }: { children: ReactNode }) {
  // useState, not a module-level client: one QueryClient per browser session,
  // and never shared between users' requests on the server
  const [queryClient] = useState(() => new QueryClient({ defaultOptions: { queries: { staleTime: 60_000 } } }));
  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
}
```

```tsx nocheck
// app/layout.tsx
import type { ReactNode } from 'react';
import { Providers } from './providers';

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
```

`children` Server Components hi rehte hain: client provider ke andar "pass through" hone se woh client component nahi bante ([react-10](#/topic/react-10) composition rules).

## Comparison: Context vs Redux Toolkit vs Zustand vs TanStack Query

| | Context (+ useReducer) | Redux Toolkit | Zustand | TanStack Query |
|---|---|---|---|---|
| **Kis liye** | Dependency injection; kam badalne wali shared client state (theme, user, locale) | Badi, complex shared client state; strict patterns | Shared client state, kam ceremony | **Server state**: fetch, cache, sync |
| **Boilerplate** | Kam (provider + hook) | Medium (slice, store, typed hooks) | Bahut kam | Kam (key + fn) |
| **Re-render control** | Koi selector nahi: value badli toh saare consumers | Selector + `===`; `createSelector` | Selector + `useShallow` | Har observer apni query; `select` option se subset |
| **React ke bahar access** | Nahi | `store.getState()` / `dispatch` | `getState` / `setState` / `subscribe` | `queryClient.getQueryData` / `setQueryData` |
| **Devtools** | React DevTools (component props/context) | Redux DevTools: action log, time travel | Redux DevTools via `devtools` middleware | TanStack Query Devtools |
| **Async** | Khud (effects) | Thunks, listener middleware, RTK Query | Actions mein seedha `async` | Built-in (yahi uska kaam hai) |
| **SSR / Next.js** | Provider `'use client'` file mein | Per-request store banana padta hai | Module store server pe shared: per-request store pattern | Per-request `QueryClient`; server pe prefetch + `HydrationBoundary` |
| **Bundle** | 0 (React ka part) | Bada | Bahut chhota | Medium |

Ek practical combo jo kaafi apps mein chalta hai: **server state TanStack Query (ya Next.js Server Components), URL state router, forms Actions/React Hook Form, aur bachi hui chhoti client state Zustand ya Context.** Redux tab jab team/codebase ki zaroorat ho.

## Interview traps: "kya hoga?"

### Trap 1: memo + context

```tsx run dom
import { createContext, memo, useContext, useState } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';

const CountContext = createContext(0);
let renders = 0;
const Display = memo(function Display() {
  renders++;
  return <p>{useContext(CountContext)}</p>;
});

function App() {
  const [count, setCount] = useState(0);
  return (
    <CountContext value={count}>
      <button onClick={() => setCount(c => c + 1)}>+</button>
      <Display />
    </CountContext>
  );
}
render(<App />);
fireEvent.click(screen.getByRole('button'));
fireEvent.click(screen.getByRole('button'));
console.log('Display renders:', renders, '| shows', screen.getByRole('paragraph').textContent);
```

```output
Display renders: 3 | shows 2
```

**Answer:** 3 (mount + 2). `memo` sirf **props** compare karta hai; `Display` ke props nahi badle, par woh `CountContext` padhta hai aur context ki value badli, toh React use re-render karta hai. Context change `memo` ko bypass karta hai. Bachna hai toh component context na padhe, ya value split/stable ho.

### Trap 2: provider ka value object

```tsx nocheck
function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [toasts, setToasts] = useState([]);
  return <AuthContext value={{ user, setUser }}>{children}{toasts.map(...)}</AuthContext>;
}
```

Toast aane pe saare `useContext(AuthContext)` consumers re-render hote hain, jabki `user` nahi badla. Kyun?

**Answer:** Toast state badla → `AuthProvider` re-render → `{ user, setUser }` **naya object** → context value "badli" (reference) → saare consumers re-render. Fix: `useMemo(() => ({ user, setUser }), [user])`, aur unrelated state (toasts) ko apne alag component/provider mein le jao. Upar ke `useMemo` demo mein 4 vs 1 renders yahi tha.

### Trap 3: selector jo naya array lautata hai

```tsx run dom
import { configureStore, createSlice, createSelector, type PayloadAction } from '@reduxjs/toolkit';
import { Provider, useSelector } from 'react-redux';
import { createRoot } from 'react-dom/client';
import { act } from '@testing-library/react';

type Todo = { id: number; done: boolean };
const todos = createSlice({
  name: 'todos',
  initialState: { list: [{ id: 1, done: true }, { id: 2, done: false }] as Todo[], filterText: '' },
  reducers: { typed(state, a: PayloadAction<string>) { state.filterText = a.payload; } },
});
const store = configureStore({ reducer: { todos: todos.reducer } });
type RootState = ReturnType<typeof store.getState>;

const renders = { Inline: 0, Memoized: 0 };
function InlineDone() {
  renders.Inline++;
  const done = useSelector((s: RootState) => s.todos.list.filter(t => t.done));   // new array every time
  return <p>{done.length} done</p>;
}
const selectDone = createSelector([(s: RootState) => s.todos.list], list => list.filter(t => t.done));
function MemoizedDone() {
  renders.Memoized++;
  const done = useSelector(selectDone);
  return <p>{done.length} done</p>;
}

const el = document.createElement('div');
await act(async () => createRoot(el).render(<Provider store={store}><InlineDone /><MemoizedDone /></Provider>));
for (const text of ['a', 'ab', 'abc']) {
  await act(async () => { store.dispatch(todos.actions.typed(text)); });   // unrelated to `list`
}
console.log(renders);
```

```output
{ Inline: 4, Memoized: 1 }
```

**Answer:** `InlineDone` har dispatch pe re-render hua (filter text se koi lena-dena nahi), kyunki `filter` har baar **naya array** deta hai aur `useSelector` `===` se compare karta hai. react-redux dev mode mein iske liye warning bhi deta hai. `createSelector` input (`list`) same hone pe purana array lautata hai, toh `MemoizedDone` sirf mount pe render hua.

### Trap 4: Zustand bina selector

```tsx nocheck
const { user } = useStore();   // destructuring the whole store
```

Store mein `user` ke alawa `cart`, `notifications`, `ui` bhi hain. Notification aane pe ye component re-render hoga?

**Answer:** Haan. `useStore()` bina selector poore store ko subscribe karta hai; koi bhi field badle, re-render. Destructuring sirf ek variable nikaalta hai, subscription nahi ghatata. Likho `useStore(s => s.user)`. Kai fields chahiye toh `useShallow(s => ({ a: s.a, b: s.b }))`.

### Trap 5: server data ko store mein copy karna

```tsx nocheck
const { data } = useQuery({ queryKey: ['user'], queryFn: getUser });
useEffect(() => { if (data) setUserInStore(data); }, [data]);
// ... the rest of the app reads the user from the Zustand/Redux store
```

Isme kya dikkat hai?

**Answer:** Do sources of truth. Background refetch ya mutation ke baad cache update hota hai, par store ki copy ek render late hai (aur effect ke chain mein extra render), aur kahin bhool gaye toh purani. Query cache ko hi source rakho: jahan user chahiye wahan `useQuery({ queryKey: ['user'], ... })` (dedupe ki wajah se extra request nahi) ya ek `useUser()` custom hook ([react-03](#/topic/react-03)).

### Trap 6: `queryKey` mein variable bhool gaye

```tsx nocheck
function Orders({ status }: { status: string }) {
  const { data } = useQuery({ queryKey: ['orders'], queryFn: () => fetchOrders(status) });
}
```

`status` 'open' se 'closed' hua. Kya dikhega?

**Answer:** Purane 'open' orders. Key nahi badli toh TanStack Query ke liye ye wahi query hai: cache wahi, koi naya fetch nahi. Baad mein kabhi window focus pe refetch hua toh 'closed' wala data usi entry mein aa jaayega: ek hi key ke peeche do alag cheezein ulat-pulat. Rule: `queryFn` jo bhi variable use kare woh `queryKey` mein ho: `['orders', status]`. ESLint plugin `@tanstack/eslint-plugin-query` ise pakadta hai, bilkul `exhaustive-deps` jaisa.

### Trap 7: Context se high-frequency state

Ek drawing app mein mouse position Context mein hai, aur 300 shapes `useContext(PointerContext)` padhte hain. App lag kyun karta hai, aur fix?

**Answer:** Har `mousemove` (60+/sec) pe context value badalti hai aur **saare 300 consumers** re-render hote hain, chahe unhe position ki zaroorat ho ya nahi. Fix: tez badalne wali state ko store mein rakho jahan components selector se sirf apna hissa padhein (Zustand), ya ref + subscription (render ke bina DOM update), ya state ko sirf usi component mein rakho jo cursor dikhata hai.

### Trap 8: `isPending` vs `isFetching`

List pehle se dikh rahi hai, user tab pe wapas aaya (window focus), background refetch chal raha hai. Agar code `if (isFetching) return <Spinner />` hai toh kya hoga?

**Answer:** Har background refresh pe poori list spinner se replace hogi: flicker aur scroll position gayab. `isFetching` background refetch mein bhi true hota hai; `isPending` sirf tab jab koi data hi nahi hai. Spinner `isPending` pe, aur `isFetching` pe sirf chhota indicator.

::: card
@q React app mein state ke types kya hain aur har ek ke liye kaunsa tool?
@a Local UI state (`useState`/`useReducer`), shared client state (Context agar kam badle; Zustand/Redux Toolkit agar zyada ya bada app), server state (TanStack Query/RTK Query/SWR; Next.js mein Server Components), URL state (router search params), form state (uncontrolled + FormData, React 19 Actions, React Hook Form). Pehle classify karo, phir tool.
:::

::: card
@q Server state client state se alag kyun hai?
@a Server state ka source of truth server hai; client ke paas sirf ek cache hai jo stale ho sakta hai. Iski problems: caching, dedupe (kai components same data), background refresh, mutation ke baad invalidation, retries, race conditions, pagination. Inke liye TanStack Query jaisi library. Client state (modal open, theme) synchronous hai aur poori tarah client ki hai.
:::

::: card
@q Context kab use karna theek hai aur kab nahi?
@a Theek: kam badalne wali, bahut jagah chahiye wali values: theme, logged-in user, locale, feature flags, ek service/store ka reference (dependency injection jaisa). Nahi: tez badalne wali state (input, mouse, timers) jise kai consumers padhte hon, kyunki value badalte hi saare consumers re-render hote hain, selector nahi hota. Prop drilling ka pehla ilaaj composition (children/slots) hai.
:::

::: card
@q Context consumers kab re-render hote hain, aur kya `memo` bachata hai?
@a Provider ki `value` `Object.is` se badli toh har consumer re-render, chahe usne jo field padha woh same ho. `memo` nahi bachata: woh props compare karta hai, context change use bypass karta hai. Provider ke parent ke re-render pe `value={{...}}` naya object = saare consumers re-render.
:::

::: card
@q Context ke performance fixes kya hain?
@a (1) Contexts split karo (jo saath nahi badalte). (2) Value ko `useMemo` karo (aur callbacks `useCallback`), ya React Compiler. (3) State aur dispatch alag contexts mein; dispatch stable hai. (4) Unrelated state provider se bahar. (5) Selector chahiye toh Zustand/Redux ya `use-context-selector`.
:::

::: card
@q Context + useReducer pattern kya hai?
@a `useReducer` se state + pure reducer, aur do contexts: ek state ka, ek `dispatch` ka. Action bhejne wale components sirf dispatch context padhte hain, isliye state badalne pe re-render nahi hote. Reducer alag se test hota hai. Chhoti-medium apps ke liye "Redux without Redux"; limits: selector nahi, devtools/middleware nahi.
:::

::: card
@q Redux ka core flow aur principles kya hain?
@a Ek store (single source of truth), state read-only: badalne ka ek hi tareeka action dispatch karna. Reducers pure functions `(state, action) => newState`. Components selectors se store ka hissa padhte hain aur tabhi re-render hote hain jab selected value (`===`) badle. Isse updates predictable, traceable (DevTools time travel) aur testable hote hain.
:::

::: card
@q Redux Toolkit purane Redux se kaise behtar hai?
@a `createSlice` reducer + action creators ek saath banata hai (action types khud); Immer se reducers mein "mutating" syntax jo immutable update banata hai; `configureStore` DevTools, thunk aur dev checks (mutation, non-serializable) pehle se set karta hai; `createAsyncThunk` async lifecycle actions deta hai; `createSelector` memoized selectors; `createEntityAdapter` normalized data; RTK Query server state ke liye.
:::

::: card
@q `createSelector` kyun chahiye?
@a `useSelector` har dispatch ke baad selector chalata hai aur `===` se compare karta hai. Selector `filter`/`map`/object literal se naya reference lautaye toh har dispatch pe re-render (aur mehenga compute). `createSelector` inputs same hon toh cached result (same reference) lautata hai. Derived data store mein nahi, memoized selectors se nikaalo.
:::

::: card
@q `createAsyncThunk` kya karta hai?
@a Async function (`payloadCreator`) ko wrap karke teen actions dispatch karta hai: `pending` (start), `fulfilled` (result payload), `rejected` (error). Slice ke `extraReducers` mein in par status/data update karte ho. `dispatch(thunk(arg))` ek promise deta hai (`.unwrap()` se result/throw). Server state zyada ho toh RTK Query behtar.
:::

::: card
@q Redux kab worth it hai aur kab overkill?
@a Worth it: badi team, complex shared client state, strict conventions, DevTools se debugging/time travel, undo/redo ya event-like logic, already Redux codebase. Overkill: chhoti app, zyaadatar server state (TanStack Query lo), sirf theme/user share karna, Next.js App Router app jahan data Server Components se aata hai.
:::

::: card
@q Zustand kaise kaam karta hai aur re-renders kaise control karta hai?
@a `create` ek hook deta hai jo store bhi hai; state aur actions ek object mein, `set` se immutable update (shallow merge). Component `useStore(s => s.slice)` se sirf apna hissa subscribe karta hai aur tabhi re-render hota hai jab woh `Object.is` se badle. Bina selector = poora store subscribe. Object lautana ho toh `useShallow`. Provider nahi chahiye.
:::

::: card
@q Zustand store ko React ke bahar kaise use karte ho, aur Next.js mein kya dhyaan rakhna hai?
@a `useStore.getState()`, `setState()`, `subscribe()` kahin se bhi (WebSocket handler, tests, utility code). Next.js mein module-level store server pe saari requests mein shared hota hai, toh user-specific state ke liye per-request store (`createStore` + Context provider) banao; `persist` (localStorage) se hydration mismatch ka dhyaan.
:::

::: card
@q TanStack Query mein `staleTime` aur `gcTime` ka farak?
@a `staleTime` (default 0): data kitni der fresh maana jaaye; fresh data pe mount/focus/reconnect pe refetch nahi hota. Stale data cache se turant dikhta hai aur background mein refetch hota hai. `gcTime` (default 5 min, pehle `cacheTime`): koi observer na ho toh unused entry kitni der cache mein rahe. staleTime = kab refetch, gcTime = kab bhoolna.
:::

::: card
@q `useEffect` + `fetch` se data lene mein kya problems hain?
@a Race conditions (purana slow response naye ko overwrite; `ignore` flag/AbortController chahiye), koi cache nahi (har mount pe spinner), dedupe nahi, retry nahi, background refresh nahi, mutation ke baad manual refetch, har component mein loading/error boilerplate, waterfalls, aur StrictMode dev mein double fetch dikhna. TanStack Query ya framework data fetching ye sab sambhalte hain.
:::

::: card
@q TanStack Query mein mutation ke baad UI kaise update karte ho?
@a `useMutation({ mutationFn, onSuccess })` aur `onSuccess`/`onSettled` mein `queryClient.invalidateQueries({ queryKey })`: matching queries stale mark hoti hain aur active wali refetch. Response mein naya data ho toh `setQueryData` se seedha cache update. Optimistic: `onMutate` mein `cancelQueries`, snapshot, `setQueryData`; `onError` mein rollback; `onSettled` mein invalidate.
:::

::: card
@q `queryKey` design ke rules kya hain?
@a Array jisme resource ka naam aur har woh variable jo `queryFn` use karta hai: `['orders', { status, page }]`. Key badli = alag cache entry + fetch. Variable key mein na ho toh purana data dikhta hai. Hierarchical keys se invalidation aasaan: `invalidateQueries({ queryKey: ['orders'] })` saare orders queries. `queryOptions` helper key + fn ko saath rakhta hai.
:::

::: card
@q URL state kab use karni chahiye?
@a Jab state share/bookmark/refresh/back button se survive karni chahiye: search, filters, sort, pagination, selected tab/item. URL source of truth, component use padhe; store mein copy mat rakho. Next.js: client mein `useSearchParams` + `router.replace`, server page mein `searchParams` (Next 16 mein Promise, `await` karo).
:::

::: card
@q Next.js App Router ne state management ko kaise badla?
@a Server Components server pe data fetch karte hain, toh zyaadatar server state client cache tak aati hi nahi; mutations Server Actions + revalidation (`revalidatePath`, `updateTag`, `refresh()`) se. URL filters server page padhta hai. Client libraries (TanStack Query, Zustand) sirf interactive client hisson ke liye. Providers `'use client'` file mein, aur `QueryClient`/stores per request/session banao, module-level shared nahi.
:::

::: quiz
@q Product list (server se), modal open/close, search filters, aur cart (checkout se pehle) ke liye sabse sahi combination kaunsa hai?
@options
- Sab Redux store mein
- Sab Context mein
- Products `useEffect` + `useState`, baaki Redux
- Products TanStack Query, modal `useState`, filters URL, cart Zustand/Context
@answer 4
@explain Har type ka apna tool: server state ke liye query cache, local UI state local, shareable filters URL mein, aur shared client state (cart) ek chhote store ya Context mein.
:::

::: quiz
@q Context value `{ theme, user }` hai. Sirf `theme` badla. `user` padhne wala `memo` component?
@options
- Re-render nahi hoga, `memo` bachayega
- Re-render nahi hoga, kyunki `user` same hai
- Re-render hoga, kyunki context value naya object hai aur context change `memo` ko bypass karta hai
- Sirf StrictMode mein re-render hoga
@answer 3
@explain Context mein selector nahi hota. Value ka reference badla toh har consumer re-render hota hai. Fix: contexts split karo.
:::

::: quiz
@q Context + useReducer mein state aur `dispatch` ko alag contexts mein kyun rakhte hain?
@options
- `dispatch` stable hai, toh sirf actions bhejne wale components state badalne pe re-render nahi hote
- `useReducer` ek hi context mein dono allow nahi karta
- Taaki reducer async ho sake
- DevTools ke liye
@answer 1
@explain `dispatch` ki identity kabhi nahi badalti, toh dispatch-only context ki value constant hai aur uske consumers (jaise buttons) state change pe re-render nahi hote.
:::

::: quiz
@q `useSelector(s => s.todos.filter(t => t.done))` mein kya problem hai?
@options
- Kuch nahi
- Har dispatch pe naya array banta hai, `===` fail hota hai, toh component har dispatch pe re-render hota hai
- `filter` Redux state ko mutate karta hai
- Selector async nahi ho sakta
@answer 2
@explain `useSelector` reference equality se compare karta hai. Derived arrays ke liye `createSelector` use karo jo inputs same hon toh cached result lautaye.
:::

::: quiz
@q RTK ke `createSlice` reducer mein `state.items.push(item)` likhna kyun theek hai?
@options
- Redux ab mutable state allow karta hai
- Immer draft pe ye changes record karke naya immutable state banata hai
- `push` ek special Redux method hai
- Ye theek nahi hai, bug hai
@answer 2
@explain RTK reducers Immer ke draft pe chalte hain. "Mutation" syntax sirf draft pe hai; Immer usse naya immutable object banata hai. Bas ya toh draft mutate karo ya naya state return karo, dono ek saath nahi.
:::

::: quiz
@q Zustand mein `const store = useCart()` (bina selector) likhne ka asar?
@options
- Component store ke kisi bhi field ke badalne pe re-render hoga
- Component kabhi re-render nahi hoga
- Error aayega
- Sirf actions milenge, state nahi
@answer 1
@explain Bina selector poora store subscribe hota hai. Sirf zaroori hissa lo: `useCart(s => s.items.length)`; kai fields ke liye `useShallow`.
:::

::: quiz
@q TanStack Query mein `staleTime: 0` (default) hai. User screen se jaata hai aur 10 second baad wapas aata hai. Kya hoga?
@options
- Spinner, phir naya data
- Cache se data, koi request nahi
- Error, kyunki data stale hai
- Cache se purana data turant, aur background mein refetch
@answer 4
@explain `gcTime` (5 min) abhi khatam nahi hua toh entry cache mein hai, turant dikhegi. Data stale hai toh mount pe background refetch hoga (stale-while-revalidate). Request rokni ho toh `staleTime` badhao.
:::

::: quiz
@q Teen components same `queryKey: ['me']` ke saath `useQuery` ek saath mount karte hain. Network requests kitni?
@options
- 3
- 1
- 0, jab tak koi `refetch` na kare
- 2
@answer 2
@explain Same key = same cache entry. Pehla observer fetch start karta hai, baaki usi in-flight request ko share karte hain (dedupe).
:::

::: quiz
@q `useQuery({ queryKey: ['orders'], queryFn: () => fetchOrders(status) })` mein `status` badalne pe kya hoga?
@options
- Naya fetch, naya data
- Error
- Key same hai toh wahi cache entry: purana data dikhta rahega
- Query automatically disable ho jaayegi
@answer 3
@explain Cache key ke hisaab se chalta hai. `queryFn` jo variable use kare woh key mein hona chahiye: `['orders', status]`.
:::

::: quiz
@q Next.js App Router app mein product list aur product details kahan se aani chahiye (default choice)?
@options
- Redux store, `useEffect` se bhar ke
- Server Components mein server pe fetch, aur filters URL `searchParams` se
- Zustand persist middleware se localStorage
- Har component mein `useEffect` + `fetch`
@answer 2
@explain App Router mein server state default roop se Server Components server pe fetch karte hain; filters/pagination URL mein. Client libraries interactive client hisson ke liye bachti hain.
:::
