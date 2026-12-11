# Testing with React Testing Library

Java side pe tum JUnit 5, Mockito aur Testcontainers se test likhte ho ([spring-17](#/topic/spring-17)). React mein wahi kaam Vitest (ya Jest), React Testing Library (RTL), user-event aur MSW karte hain. Frontend interviews mein testing do tarah se aati hai: theory ("`getBy` aur `queryBy` mein kya farak hai?", "act warning kya hai?", "implementation details test kyun nahi karte?") aur live task ("is counter / todo / login form ke tests likho"). Is chapter mein: RTL ki philosophy (user jaisa test karo) aur shallow rendering kyun gaya, testing pyramid vs trophy, poora stack (Vitest + jsdom + RTL + jest-dom + user-event + MSW) aur uska JUnit/Mockito mapping, queries in depth (priority order, `getBy`/`queryBy`/`findBy` table, roles aur accessible names, `screen`, `within`), `userEvent` vs `fireEvent`, async UI (`findBy`, `waitFor` ke pitfalls, `waitForElementToBeRemoved`, act warnings), mocking (`vi.fn`, `vi.mock`, MSW, fake timers), `renderHook`, providers ke liye custom `render`, forms aur fetching components, snapshots, kya test **nahi** karna, flaky tests, coverage, Server Components aur Next.js, common interview tasks aur traps. Test files `tsx` blocks hain jo real `vitest`, `@testing-library/*` aur `msw` types ke against type-check hote hain (site ka checker unhe run nahi karta; is chapter ke saare test files ek baar asli Vitest + jsdom mein chalake verify kiye gaye); jahan behaviour dikhana hai wahan `tsx run dom` blocks wahi steps jsdom mein RTL ke saath chalate hain aur `PASS ...` print karte hain. Runtime React ka development build hai, jaise `next dev`.

## Philosophy: user jaisa test karo

RTL ka guiding principle ek line ka hai: tumhare tests jitna zyada us tarah chalenge jaise software asal mein use hota hai, utna zyada confidence denge. User ke paas na component ka state hai, na uske methods, na class names. User ke paas screen hai: text, buttons, labels, inputs. Toh test bhi wahi kare: "Save" naam ka button dhundo, click karo, "Saved" text dikhna chahiye.

Isse ek seedha fayda: **refactor pe test nahi tootta**. `useState` ko `useReducer` mein badlo, component ko do mein todo, CSS class rename karo: user ko farak nahi padta, toh test ko bhi nahi padna chahiye. Test sirf tab toote jab **behaviour** toote.

Dekho. Ek counter ke do implementations hain, same behaviour. Ek test behaviour check karta hai (role + text), doosra implementation detail (CSS class `.count`):

```tsx run dom
import { useReducer, useState } from 'react';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';

// Version A: useState, the number sits in <span class="count">
function CounterA() {
  const [n, setN] = useState(0);
  return (
    <div>
      <span className="count" role="status">{n}</span>
      <button onClick={() => setN(n + 1)}>Increment</button>
    </div>
  );
}

// Version B: a refactor to useReducer, and the class was renamed to "value"
function CounterB() {
  const [n, dispatch] = useReducer((s: number, a: 'inc') => (a === 'inc' ? s + 1 : s), 0);
  return (
    <div>
      <span className="value" role="status">{n}</span>
      <button onClick={() => dispatch('inc')}>Increment</button>
    </div>
  );
}

function test(name: string, fn: () => void) {
  try { fn(); console.log('PASS', name); }
  catch (e) { console.log('FAIL', name, '-', (e as Error).message.split('\n')[0]); }
  finally { cleanup(); }
}

for (const [label, Counter] of [['A', CounterA], ['B', CounterB]] as const) {
  test(`${label}: behaviour test (role + visible text)`, () => {
    render(<Counter />);
    fireEvent.click(screen.getByRole('button', { name: 'Increment' }));
    if (screen.getByRole('status').textContent !== '1') throw new Error('expected 1');
  });
  test(`${label}: implementation test (CSS class)`, () => {
    const { container } = render(<Counter />);
    fireEvent.click(screen.getByRole('button', { name: 'Increment' }));
    const span = container.querySelector('.count');
    if (span?.textContent !== '1') throw new Error('no .count element showing 1');
  });
}
```

```output
PASS A: behaviour test (role + visible text)
PASS A: implementation test (CSS class)
PASS B: behaviour test (role + visible text)
FAIL B: implementation test (CSS class) - no .count element showing 1
```

Version B ka behaviour bilkul same hai, phir bhi implementation test fail hua. Ye **false negative** hai: test laal, app sahi. Aise tests team ko sikhate hain ki "test fail = test update karo", aur phir asli bug wala fail bhi ignore ho jaata hai. Ulta bhi hota hai (**false positive**): component ka internal state sahi update hua par button pe `disabled` laga reh gaya, toh state check karne wala test hara aur user phasa hua.

### Enzyme aur shallow rendering kyun gaye

Purane React codebases mein Enzyme tha: `shallow(<Cart />)` sirf ek level render karta tha (children render hi nahi hote the), aur `wrapper.state('items')`, `wrapper.instance().handleClick()` jaisi APIs se tum component ke **andar** jhaank sakte the. Problems:

| Enzyme style | Kya galat hai |
|---|---|
| `shallow` render | Child components render nahi hote, toh parent-child integration bugs chhup jaate hain. Hooks aur context ke saath bhi awkward tha |
| `wrapper.state()` / `setState()` | Test private state se bandh gaya; hooks mein `state()` hota hi nahi |
| `instance().method()` | Click ki jagah method seedha call: user kabhi aisa nahi karta, event wiring kabhi test nahi hui |
| `find('.btn-primary')` | CSS class rename = test fail |
| Adapter per React version | React 17 aur 18 ke liye official adapters aaye hi nahi (sirf community wale); project practically ruk gaya |

Java analogy: ye aisa hai jaise service test karne ke liye reflection se private fields padho aur private methods call karo, public API use karne ki jagah. Test chal toh jaata hai, par har refactor pe tootta hai. RTL tumhe jaan-boojh ke `state` ya `instance` deta hi nahi.

React ne bhi yahi direction li: React 19 mein `react-test-renderer` deprecated hai aur docs RTL recommend karte hain; `react-dom/test-utils` se `act` hata ke `react` package mein aa gaya (`import { act } from 'react'`), baaki test-utils helpers hata diye gaye.

::: interview
"Implementation details test na karne ka matlab kya hai?" Jawab: "Test sirf woh dekhe jo component ka user dekhta hai (rendered output, roles, text) ya jo uska developer-user use karta hai (props, callbacks). Internal state, private functions, hooks ki call count, CSS classes, child component ka naam: ye sab refactor pe badal sakte hain bina behaviour badle. Inhe test karoge toh false negatives aayenge (refactor pe red), aur false positives bhi (state sahi par UI galat)."
:::

## Testing pyramid vs trophy

Classic **pyramid**: neeche bahut saare unit tests (sasta, fast), beech mein kam integration tests, upar thode e2e tests (mehenge, slow, flaky). Frontend ke liye Testing Library community ne **testing trophy** shape suggest kiya: neeche static checks, aur sabse bada hissa **integration** tests ka, kyunki frontend mein bugs aksar pieces ke **jodne** mein hote hain (form + validation + API call + error message), akele function mein kam.

| Layer | Tool | Kya pakadta hai | Speed |
|---|---|---|---|
| Static | TypeScript, ESLint (`eslint-plugin-react-hooks`, `jsx-a11y`) | Typos, galat props, hooks rules, missing labels | Instant |
| Unit | Vitest/Jest | Pure functions: formatters, reducers, validators, custom hooks | ms |
| Integration | Vitest + RTL + user-event + MSW, jsdom mein | Component tree jaise user use kare: form bharo, submit, API mock, error dikhe | 10-100 ms |
| End-to-end | Playwright (ya Cypress) | Real browser + real Next.js server: routing, SSR, cookies, auth, CSS/layout | seconds |

```mermaid
flowchart BT
  S["Static: TS + ESLint"] --> U["Unit: pure logic, hooks"]
  U --> I["Integration: RTL, most tests"]
  I --> E["E2E: Playwright, few critical flows"]
```

Rule of thumb: logic-heavy code (price calculation, date maths) ko unit test karo; har screen/feature ko integration tests se; aur 5-10 critical user journeys (signup, checkout, login) ko e2e se. jsdom asli browser nahi hai: layout nahi karta (`getBoundingClientRect` sab 0 deta hai), CSS ka support bahut limited hai (media queries, animations, visual rendering nahi), aur asli page navigation nahi karta. Jo cheez in pe depend kare, woh e2e mein jaati hai.

## Stack: Vitest + jsdom + RTL + jest-dom + user-event + MSW

| Piece | Role | Java world mein |
|---|---|---|
| **Vitest** (ya Jest) | Test runner: `describe`/`it`/`expect`, mocks, fake timers, coverage, watch mode | JUnit 5 + AssertJ |
| **jsdom** | Node ke andar ek nakli browser DOM (document, events), bina layout ke | Servlet API ka mock environment |
| **React Testing Library** | Component ko jsdom mein render karna, user-centric queries, `act` handling | MockMvc: asli server ke bina web layer test |
| **@testing-library/jest-dom** | DOM matchers: `toBeInTheDocument`, `toHaveTextContent`, `toBeDisabled`, `toHaveValue`... | AssertJ ke custom assertions |
| **@testing-library/user-event** | Real user interactions simulate: click, type, tab, select | MockMvc `perform(post(...))` ka UI version |
| **vi.fn / vi.mock** | Spies, stubs, module mocks | Mockito `mock`/`when`/`verify`, `@MockitoBean` |
| **MSW** (Mock Service Worker) | Network level pe HTTP mock: component ka asli `fetch` code chalta hai | WireMock / `MockRestServiceServer` |
| **Playwright** | Real browser e2e | Testcontainers + Selenium jaisa "sab kuch asli" |

Vitest Vite ka runner hai: Jest-compatible API (`vi` = `jest`), ESM aur TypeScript bina extra config, fast watch mode. Next.js docs Vitest aur Jest dono ke setup guides dete hain (`next/jest` ek ready config deta hai). Interview mein dono ka naam lo; API lagbhag same hai: `jest.fn()` ↔ `vi.fn()`, `jest.mock()` ↔ `vi.mock()`, `jest.useFakeTimers()` ↔ `vi.useFakeTimers()`.

Minimal setup:

```ts
// vitest.config.ts
import { defineConfig } from 'vitest/config';

export default defineConfig({
  // In a real app also add plugins: [react()] from '@vitejs/plugin-react' (and tsconfig paths if you use aliases).
  test: {
    environment: 'jsdom',                 // a fake DOM for every test file
    setupFiles: ['./vitest.setup.ts'],    // runs before each test file
    coverage: { provider: 'v8', thresholds: { lines: 80 } },
  },
});
```

```ts
// vitest.setup.ts
import { afterEach } from 'vitest';
import { cleanup } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';   // adds toBeInTheDocument, toHaveTextContent, ... to expect

// RTL unmounts after each test by itself only when a global afterEach exists (Jest, or Vitest with globals: true).
afterEach(() => cleanup());
```

`cleanup` zaroori hai: warna pichhle test ka rendered tree `document.body` mein pada rahega aur agle test ki queries do-do elements paayengi. Jest mein (aur Vitest `globals: true` ke saath) RTL khud `afterEach(cleanup)` register karta hai.

Ek poora test file aisa dikhta hai. Component normally apni file se import hota; yahan example ke liye same file mein hai:

```tsx
// src/components/Greeting.test.tsx
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';

// In a real project: import { Greeting } from './Greeting';
function Greeting({ onGreet }: { onGreet: (name: string) => void }) {
  const [name, setName] = useState('');
  return (
    <form onSubmit={e => { e.preventDefault(); onGreet(name); }}>
      <label htmlFor="name">Your name</label>
      <input id="name" value={name} onChange={e => setName(e.target.value)} />
      <button type="submit">Greet</button>
      {name && <p>Hello, {name}!</p>}
    </form>
  );
}

describe('Greeting', () => {
  it('shows a live preview and calls onGreet with the typed name', async () => {
    const onGreet = vi.fn();                       // Mockito: mock(Consumer.class)
    const user = userEvent.setup();                // create the user before render
    render(<Greeting onGreet={onGreet} />);

    await user.type(screen.getByLabelText('Your name'), 'Asha');
    expect(screen.getByText('Hello, Asha!')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Greet' }));
    expect(onGreet).toHaveBeenCalledTimes(1);      // Mockito: verify(onGreet, times(1))
    expect(onGreet).toHaveBeenCalledWith('Asha');
  });
});
```

Pattern hamesha **Arrange → Act → Assert** hai (JUnit wala given/when/then): render, user action, expectation.

## Queries in depth

Har RTL query ka naam teen hisson se banta hai: **variant** (`getBy` / `queryBy` / `findBy`), **count** (single ya `All`), aur **kis cheez se dhundna** (`Role`, `LabelText`, `Text`...). Jaise `findAllByRole`, `queryByLabelText`.

### Priority order: kaunsi query pehle

Testing Library docs ek priority dete hain: woh query use karo jo user ke experience ke sabse kareeb ho. Jitna neeche jaoge, test utna kam "user jaisa" hoga.

| # | Query | Kab | Example |
|---|---|---|---|
| 1 | `getByRole` (with `name`) | **Default**. Lagbhag har interactive element: button, link, textbox, checkbox, heading, dialog, row | `getByRole('button', { name: /save/i })` |
| 2 | `getByLabelText` | Form fields: `<label>`, `aria-label`, `aria-labelledby` | `getByLabelText('Email')` |
| 3 | `getByPlaceholderText` | Sirf jab label na ho (placeholder label ka replacement nahi hai) | `getByPlaceholderText('Search...')` |
| 4 | `getByText` | Non-interactive text: paragraphs, messages, divs | `getByText(/no results/i)` |
| 5 | `getByDisplayValue` | Input ki current value se (pre-filled edit forms) | `getByDisplayValue('a@b.com')` |
| 6 | `getByAltText`, `getByTitle` | Images (`alt`), `title` attribute (screen readers mein inconsistent) | `getByAltText('avatar')` |
| 7 | `getByTestId` | Last resort: na role, na text (jaise canvas wrapper, ya dynamic text) | `getByTestId('chart')` |

`getByRole` top pe kyun? Kyunki woh accessibility tree se dhundta hai, jaise screen reader. Agar `getByRole('button', { name: 'Save' })` se button nahi mila, toh shayad screen reader user ko bhi nahi milega (div pe onClick, ya icon button bina label). Test likhte likhte accessibility bugs pakde jaate hain. `container.querySelector` aur `data-testid` user ko dikhte hi nahi, isliye last.

### `getBy` vs `queryBy` vs `findBy`

| Variant | 0 match | 1 match | 2+ match | Async? | Kab use karo |
|---|---|---|---|---|---|
| `getBy...` | **throw** | element | **throw** | Nahi | Element abhi hona chahiye |
| `queryBy...` | **`null`** | element | **throw** | Nahi | Sirf **absence** check: `expect(queryBy...).not.toBeInTheDocument()` |
| `findBy...` | **reject** (timeout ke baad) | resolve element | reject | **Promise**, retry karta hai (default 1000 ms) | Element **aane wala** hai (fetch, timer, async state) |
| `getAllBy...` | throw | `[el]` | array | Nahi | Kai elements, kam se kam ek |
| `queryAllBy...` | **`[]`** | `[el]` | array | Nahi | Kai elements, zero bhi chalega |
| `findAllBy...` | reject | resolve `[el]` | resolve array | Promise | Kai elements jo aane wale hain |

Dhyaan do: `queryBy` bhi **multiple matches pe throw** karta hai. "Query" ka matlab "zero chalega" hai, "kuch bhi chalega" nahi. Ab dekho har ek asal mein kya return/throw karta hai:

```tsx run dom
import { render, screen } from '@testing-library/react';

function Panel() {
  return (
    <div>
      <h1>Profile</h1>
      <label htmlFor="email">Email</label>
      <input id="email" placeholder="you@example.com" defaultValue="a@b.com" />
      <button>Save</button>
      <button aria-label="Close dialog">X</button>
      <img alt="avatar" src="a.png" />
      <span data-testid="badge">Pro</span>
    </div>
  );
}
render(<Panel />);

const show = (label: string, fn: () => unknown) => {
  try {
    const r = fn();
    const text = r === null ? 'null'
      : Array.isArray(r) ? `array of ${r.length}`
      : (r as HTMLElement).outerHTML;
    console.log(`${label.padEnd(36)} -> ${text}`);
  } catch (e) {
    console.log(`${label.padEnd(36)} -> throws: ${(e as Error).message.split('\n')[0].slice(0, 80)}`);
  }
};

show("getByRole('button', /save/i)", () => screen.getByRole('button', { name: /save/i }));
show("getByRole('button', 'Close dialog')", () => screen.getByRole('button', { name: 'Close dialog' }));
show("getByRole('button', /delete/i)", () => screen.getByRole('button', { name: /delete/i }));
show("queryByRole('button', /delete/i)", () => screen.queryByRole('button', { name: /delete/i }));
show("getByRole('button') (no name)", () => screen.getByRole('button'));
show("queryByRole('button') (no name)", () => screen.queryByRole('button'));
show("getAllByRole('button')", () => screen.getAllByRole('button'));
show("getAllByRole('link')", () => screen.getAllByRole('link'));
show("queryAllByRole('link')", () => screen.queryAllByRole('link'));
show("getByLabelText('Email')", () => screen.getByLabelText('Email'));
show("getByRole('textbox', 'Email')", () => screen.getByRole('textbox', { name: 'Email' }));
show("getByRole('heading', level 1)", () => screen.getByRole('heading', { level: 1 }));
show("getByAltText('avatar')", () => screen.getByAltText('avatar'));
show("getByText('Pro')", () => screen.getByText('Pro'));
show("getByText('pro')", () => screen.getByText('pro'));
show("getByText(/pro/i)", () => screen.getByText(/pro/i));

const pending = screen.findByText('Nope', {}, { timeout: 100 });
console.log('findByText returns a', Object.prototype.toString.call(pending));
try { await pending; } catch (e) { console.log('findByText rejected after the timeout:', (e as Error).name); }
```

```output
getByRole('button', /save/i)         -> <button>Save</button>
getByRole('button', 'Close dialog')  -> <button aria-label="Close dialog">X</button>
getByRole('button', /delete/i)       -> throws: Unable to find an accessible element with the role "button" and name `/delete/i`
queryByRole('button', /delete/i)     -> null
getByRole('button') (no name)        -> throws: Found multiple elements with the role "button"
queryByRole('button') (no name)      -> throws: Found multiple elements with the role "button"
getAllByRole('button')               -> array of 2
getAllByRole('link')                 -> throws: Unable to find an accessible element with the role "link"
queryAllByRole('link')               -> array of 0
getByLabelText('Email')              -> <input id="email" placeholder="you@example.com" value="a@b.com">
getByRole('textbox', 'Email')        -> <input id="email" placeholder="you@example.com" value="a@b.com">
getByRole('heading', level 1)        -> <h1>Profile</h1>
getByAltText('avatar')               -> <img alt="avatar" src="a.png">
getByText('Pro')                     -> <span data-testid="badge">Pro</span>
getByText('pro')                     -> throws: Unable to find an element with the text: pro. This could be because the text is
getByText(/pro/i)                    -> throws: Found multiple elements with the text: /pro/i
findByText returns a [object Promise]
findByText rejected after the timeout: TestingLibraryElementError
```

Notice karo:

- `{ name: /save/i }` regex hai: case-insensitive aur partial. String `'Close dialog'` default mein **exact** match hai (poora string, case-sensitive, whitespace normalise karke). `getByText('pro')` isi wajah se fail hua. Ulta, `/pro/i` itna dheela tha ki "Profile" aur "Pro" dono match hue aur multiple-match error aaya: regex mein anchors (`/^pro$/i`) ya poora text do.
- Icon button `<button aria-label="Close dialog">X</button>` ka accessible name "Close dialog" hai, "X" nahi: `aria-label` text content ko override karta hai.
- Error message mein RTL poora DOM aur available roles print karta hai (yahan pehli line hi dikhayi), jo debugging mein bahut kaam aata hai.
- `findBy` ek promise deta hai; bina `await` ke tum promise pe assertion laga rahe ho (Trap 3).

### Roles aur accessible names

`getByRole` **implicit ARIA roles** samajhta hai: tumhe `role="button"` likhna nahi padta, `<button>` ka role already button hai.

| HTML | Implicit role | Accessible name kahan se |
|---|---|---|
| `<button>Save</button>` | `button` | Text content, ya `aria-label` / `aria-labelledby` |
| `<a href="/x">Docs</a>` | `link` | Text. **Bina `href` ke `<a>` ka role link nahi hai** |
| `<input type="text">`, `<textarea>` | `textbox` | `<label>`, `aria-label`, `aria-labelledby` (placeholder sirf fallback) |
| `<input type="checkbox">` / `radio` | `checkbox` / `radio` | Label |
| `<select>` | `combobox` (single) / `listbox` (`multiple`) | Label |
| `<h1>`..`<h6>` | `heading` (`{ level: n }` option) | Text |
| `<ul>`/`<ol>`, `<li>` | `list`, `listitem` | |
| `<img alt="x">` | `img` (khaali `alt=""` = decorative, role `presentation`) | `alt` |
| `<table>`, `<tr>`, `<td>`, `<th>` | `table`, `row`, `cell`, `columnheader` | |
| `<form>` | `form` sirf jab uska accessible name ho | `aria-label` |
| `<nav>`, `<main>`, `<header>` | `navigation`, `main`, `banner` | |
| `<p>` | `paragraph` | |
| `<div role="alert">` | `alert` (explicit) | |
| `<dialog open>` / `role="dialog"` | `dialog` | `aria-labelledby` |

Accessible name ka computation (simplified): `aria-labelledby` > `aria-label` > native label (`<label for>`, wrapping `<label>`, `alt`) > text content > `title`/`placeholder`. Useful options: `name`, `level` (heading), `checked`, `selected`, `pressed`, `expanded`, `hidden: true` (hidden elements bhi). By default `getByRole` **hidden elements ignore** karta hai (`display: none`, `hidden` attribute, `aria-hidden`), jabki `getByText` unhe bhi dhund leta hai:

```tsx run dom
import { render, screen } from '@testing-library/react';

render(
  <div>
    <a>Docs</a>
    <a href="/guide">Guide</a>
    <p style={{ display: 'none' }}>Secret note</p>
    <button style={{ display: 'none' }}>Hidden action</button>
    <label>
      <input type="checkbox" defaultChecked /> Remember me
    </label>
  </div>
);

console.log('links:', screen.queryAllByRole('link').map(el => el.textContent));
console.log('getByText finds hidden <p>?', screen.queryByText('Secret note') !== null);
console.log('getByRole finds hidden button?', screen.queryByRole('button', { name: 'Hidden action' }) !== null);
const remember = screen.getByRole('checkbox', { name: 'Remember me' }) as HTMLInputElement;
console.log('checkbox named by its wrapping label, checked:', remember.checked);
```

```output
links: [ 'Guide' ]
getByText finds hidden <p>? true
getByRole finds hidden button? false
checkbox named by its wrapping label, checked: true
```

`<a>Docs</a>` link nahi hai (bina `href` woh sirf generic text hai), isliye `getByRole('link')` sirf Guide paata hai. Agar tumhara "link" `onClick` wala `<a>` ya `<div>` hai, toh test tumhe accessibility bug bata raha hai: keyboard user us tak Tab se nahi pahunch sakta.

Debugging helpers: `screen.debug()` (DOM pretty-print karta hai), `screen.logTestingPlaygroundURL()` (Testing Playground link jo best query suggest karta hai), aur `logRoles(container)` from `@testing-library/react` (har role aur uska name list karta hai).

### `screen` vs `render` ka return value

```tsx
// src/components/Banner.test.tsx
import { it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';

function Banner() { return <p>Sale ends tonight</p>; }

it('screen and the bound queries find the same element', () => {
  const { getByText, container } = render(<Banner />);   // queries bound to document.body
  expect(getByText('Sale ends tonight')).toBe(screen.getByText('Sale ends tonight'));
  expect(container.firstChild).toHaveTextContent('Sale ends tonight');
});
```

`render` jo queries return karta hai woh `document.body` (baseElement) se bound hain, `screen` bhi `document.body` pe hai, toh dono same. Docs `screen` recommend karte hain: destructuring ki zaroorat nahi, har test mein same style, aur jab render ka return update karna bhool jao tab bhi kaam karta hai. `container` (tumhara component jis `div` mein mount hua) sirf rare cases ke liye; `container.querySelector` user-centric nahi hai. Render ka return value in cheezon ke liye kaam ka hai: `rerender(<X newProp />)`, `unmount()`, `asFragment()`.

Portals (modals, toasts) `document.body` mein render hote hain, `container` ke bahar. `screen` unhe dhund leta hai, `container.querySelector` nahi.

### `within`: ek hisse ke andar query

Table/list mein har row mein "Delete" button hai. `getByRole('button', { name: 'Delete' })` multiple matches pe throw karega. `within(row)` query ko us row tak limit karta hai:

```tsx run dom
import { render, screen, within, fireEvent } from '@testing-library/react';
import { useState } from 'react';

function Cart() {
  const [items, setItems] = useState(['Kettle', 'Toaster', 'Mixer']);
  return (
    <ul aria-label="Cart">
      {items.map(item => (
        <li key={item}>
          <span>{item}</span>
          <button onClick={() => setItems(items.filter(i => i !== item))}>Delete</button>
        </li>
      ))}
    </ul>
  );
}

render(<Cart />);
try {
  screen.getByRole('button', { name: 'Delete' });
} catch (e) {
  console.log('without within:', (e as Error).message.split('\n')[0]);
}

const rows = within(screen.getByRole('list', { name: 'Cart' })).getAllByRole('listitem');
const row = rows.find(r => within(r).queryByText('Toaster'))!;
fireEvent.click(within(row).getByRole('button', { name: 'Delete' }));
console.log('left in cart:', screen.getAllByRole('listitem').map(li => li.firstChild?.textContent));
```

```output
without within: Found multiple elements with the role "button" and name "Delete"
left in cart: [ 'Kettle', 'Mixer' ]
```

`within(element)` wahi saari queries deta hai, bas us element ke andar. Real tests mein row dhundne ka clean tareeka: `screen.getByRole('row', { name: /toaster/i })` (table row ka name uske cells ke text se banta hai), phir `within(row)`.

### TextMatch: string, regex, function

- String: exact, poora text node, case-sensitive (`{ exact: false }` se substring + case-insensitive).
- Regex: `/save/i`, sabse common.
- Function: `(content, element) => boolean`, jab text kai elements mein tuta ho (`<p>Total: <b>₹499</b></p>`). Aise case mein aksar `getByText((_, el) => el?.textContent === 'Total: ₹499')` ya better, text ko ek element mein rakho.

## Interactions: `userEvent` vs `fireEvent`

`fireEvent` ek **single DOM event** dispatch karta hai. `user-event` ek **poora interaction** simulate karta hai jaise browser karta: click se pehle pointer events, focus; type karte waqt har character ke liye keydown, keypress, input, keyup; disabled ya `pointer-events: none` element pe click nahi hone deta. Handler log se dekho:

```tsx run dom
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const log: string[] = [];
function Field() {
  return (
    <input
      aria-label="name"
      onPointerDown={() => log.push('pointerdown')}
      onMouseDown={() => log.push('mousedown')}
      onFocus={() => log.push('focus')}
      onClick={() => log.push('click')}
      onKeyDown={e => log.push(`keydown:${e.key}`)}
      onInput={() => log.push('input')}
      onChange={e => log.push(`change:${e.target.value}`)}
      onKeyUp={e => log.push(`keyup:${e.key}`)}
    />
  );
}

render(<Field />);
fireEvent.change(screen.getByLabelText('name'), { target: { value: 'ab' } });
console.log('fireEvent.change ->', log.join(', '));
cleanup();

log.length = 0;
const user = userEvent.setup();
render(<Field />);
await user.type(screen.getByLabelText('name'), 'ab');
console.log('user.type       ->', log.join(', '));
```

```output
fireEvent.change -> change:ab
user.type       -> pointerdown, mousedown, focus, click, keydown:a, input, change:a, keyup:a, keydown:b, input, change:ab, keyup:b
```

`fireEvent.change` ne value seedha set karke sirf `change` bheja: na focus, na keydown. Agar tumhara component `onKeyDown` pe Enter handle karta hai, ya `onFocus` pe dropdown kholta hai, toh `fireEvent.change` wala test kabhi woh code path chalayega hi nahi. React ka `onChange` asal mein browser ke `input` event pe chalta hai; RTL ka `fireEvent.change` us gap ko bharne ke liye value set karke `change` event bhejta hai, jise React pakad leta hai.

Doosra farak: user-event browser ke rules maanta hai.

```tsx run dom
import { render, screen, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

function Overlayed() {
  // e.g. a button covered by a loading overlay, made unclickable with CSS
  return <button style={{ pointerEvents: 'none' }} onClick={() => console.log('  handler ran')}>Pay</button>;
}
render(<Overlayed />);
const pay = screen.getByRole('button', { name: 'Pay' });

console.log('fireEvent.click:');
fireEvent.click(pay);

console.log('user.click:');
const user = userEvent.setup();
try {
  await user.click(pay);
} catch (e) {
  console.log('  threw:', (e as Error).message.split('\n')[0]);
}
```

```output
fireEvent.click:
  handler ran
user.click:
  threw: Unable to perform pointer interaction as the element has `pointer-events: none`:
```

`fireEvent` ne bina soche click bhej diya, handler chala: test hara, jabki asli user us button ko click kar hi nahi sakta. `user-event` ne mana kar diya. Isliye default **`userEvent`**, aur `fireEvent` sirf tab jab user-event woh event support na kare (jaise `scroll`, custom events, ya media events).

### user-event API cheat sheet

| Call | Kya karta hai |
|---|---|
| `const user = userEvent.setup()` | Ek "user" session. **Render se pehle ya test ke start mein** banao; keyboard/pointer state (Shift dabaya hua, focus) session mein rehti hai |
| `await user.click(el)` / `dblClick` / `tripleClick` | Pointer events + focus + click |
| `await user.type(el, 'hi{Enter}')` | Click karke focus, phir har key; `{Enter}`, `{Backspace}`, `{Shift>}A{/Shift}` jaise special keys |
| `await user.keyboard('{Tab}')` | Focused element pe keys (bina click ke) |
| `await user.tab()` | Agle focusable element pe focus (keyboard navigation test) |
| `await user.clear(el)` | Input khaali |
| `await user.selectOptions(select, 'IN')` | `<select>` option chuno (value ya label se) |
| `await user.hover(el)` / `unhover` | Tooltip jaise cases |
| `await user.upload(input, file)` | File input |
| `await user.paste('text')` | Clipboard paste |

**Har call `await` karo.** user-event v14 ki saari APIs promise return karti hain; bina `await` ke assertion interaction khatam hone se pehle chal jaata hai (Trap 2). `userEvent.click(el)` (bina setup) bhi chalta hai, woh andar `setup()` call karta hai, par docs `setup()` recommend karte hain.

## Async UI: `findBy`, `waitFor` aur act warnings

Jab UI baad mein badalta hai (fetch, timer, Promise), test ko **intezaar** karna padta hai. Teen tools:

| Tool | Kya karta hai | Kab |
|---|---|---|
| `await screen.findByText('Asha')` | `getBy` ko retry karta hai jab tak mile ya timeout (1000 ms) | Kuch **aane** wala hai: sabse common |
| `await waitFor(() => expect(...))` | Callback ko retry karta hai jab tak throw karna band na kare: har 50 ms pe aur har DOM mutation pe | Koi assertion jo element-query nahi hai (mock call hua?, ya cheez gayab hui) |
| `await waitForElementToBeRemoved(() => screen.queryByText('Loading...'))` | Element ke **jaane** ka intezaar | Spinner/loading hatna. Element shuru mein hona chahiye, warna turant throw |

`findBy*` = `getBy*` + `waitFor` ka shortcut. Ek fetch-on-mount component ke saath teeno:

```tsx run dom
import { useEffect, useState } from 'react';
import { render, screen, waitFor, waitForElementToBeRemoved } from '@testing-library/react';

const delay = (ms: number) => new Promise(r => setTimeout(r, ms));
async function fetchUser(id: number) {
  await delay(30);                      // pretend network
  return { id, name: 'Asha Verma' };
}

function UserName({ id }: { id: number }) {
  const [name, setName] = useState<string | null>(null);
  useEffect(() => {
    let ignore = false;
    fetchUser(id).then(u => { if (!ignore) setName(u.name); });
    return () => { ignore = true; };
  }, [id]);
  return name ? <h2>{name}</h2> : <p>Loading...</p>;
}

render(<UserName id={1} />);
console.log('1. right after render :', document.body.textContent);
console.log('2. getByRole heading? :', screen.queryByRole('heading'));

await waitForElementToBeRemoved(() => screen.queryByText('Loading...'));
console.log('3. loading removed    :', document.body.textContent);

const heading = await screen.findByRole('heading', { name: 'Asha Verma' });
console.log('4. findByRole         :', heading.outerHTML);

await waitFor(() => {
  if (!screen.getByRole('heading').textContent?.startsWith('Asha')) throw new Error('not yet');
});
console.log('5. waitFor passed');

try {
  await waitForElementToBeRemoved(() => screen.queryByText('Loading...'));
} catch (e) {
  console.log('6. called again:', (e as Error).message.split('. ')[0]);
}
```

```output
1. right after render : Loading...
2. getByRole heading? : null
3. loading removed    : Asha Verma
4. findByRole         : <h2>Asha Verma</h2>
5. waitFor passed
6. called again: The element(s) given to waitForElementToBeRemoved are already removed
```

Step 6 dikhata hai: `waitForElementToBeRemoved` ko element shuru mein milna chahiye, warna woh turant fail hota hai (ye protection hai: galat query likhi toh test "pass" na ho jaaye).

### `waitFor` ke pitfalls

Teen galtiyan jo bahut common hain:

1. **Side effects andar mat daalo.** `waitFor` callback ko baar baar chalata hai (har mutation pe, har 50 ms). Click andar rakha toh click bhi baar baar hoga.
2. **Khaali callback mat do.** `await waitFor(() => {})` pehli baar hi pass ho jaata hai (callback ne throw nahi kiya), toh woh kisi cheez ka intezaar nahi karta. Jis cheez ka wait hai, uska assertion andar rakho.
3. **Ek callback mein ek assertion.** Kai assertions hon aur pehla fail ho raha ho, toh timeout tak tum sirf pehle wale ka error dekhoge, aur test bevajah slow hoga. Wait wala assertion andar, baaki `waitFor` ke baad.

```tsx run dom
import { useEffect, useState } from 'react';
import { render, screen, waitFor, fireEvent, cleanup } from '@testing-library/react';

// Pitfall 1: a side effect inside waitFor
function Clicker() {
  const [n, setN] = useState(0);
  return <button onClick={() => setN(n + 1)}>clicked {n}</button>;
}
render(<Clicker />);
let runs = 0;
await waitFor(() => {
  runs++;
  fireEvent.click(screen.getByRole('button'));              // side effect: runs on every retry
  if (screen.getByRole('button').textContent !== 'clicked 3') throw new Error('not yet');
});
console.log(`pitfall 1: callback ran ${runs} times, the button was clicked ${runs} times`);
cleanup();

// Pitfall 2: an empty callback waits for nothing
function Slow() {
  const [done, setDone] = useState(false);
  useEffect(() => { setTimeout(() => setDone(true), 30); }, []);
  return <p>{done ? 'Done' : 'Working...'}</p>;
}
render(<Slow />);
await waitFor(() => {});
console.log('pitfall 2: after waitFor(() => {}) ->', screen.getByRole('paragraph').textContent);
await screen.findByText('Done');
console.log('fixed with findByText          ->', screen.getByRole('paragraph').textContent);
```

```output
pitfall 1: callback ran 3 times, the button was clicked 3 times
pitfall 2: after waitFor(() => {}) -> Working...
fixed with findByText          -> Done
```

Pitfall 1 mein kya hua: pehli run ne click kiya (count 1) aur assertion fail hua; click se DOM badla, mutation pe `waitFor` ne callback dobara chalaya, jisne ek aur click kiya (2), phir teesra (3) aur tab assertion pass. Test hara ho gaya, par sirf isliye kyunki `waitFor` khud click karta raha. Real test mein yahi pattern "ek click = ek API call" ko teen calls bana deta hai, ya galat cheez pe pass ho jaata hai. Sahi tareeka: click `waitFor` ke **bahar** ek baar, phir `await screen.findByText(...)`.

### act warnings: matlab aur ilaaj

React ko test environment mein pata hona chahiye ki "ab ek unit of work (render, event, effects) poora ho gaya, ab DOM check karo". Iske liye `act(() => ...)` hai: andar ke saare state updates, effects aur re-renders **flush** karke hi return karta hai. Tumhe ye khud kam hi likhna padta hai, kyunki RTL already wrap karta hai:

| RTL API | act mein wrapped? |
|---|---|
| `render`, `rerender`, `unmount` | Haan |
| `fireEvent.*` | Haan |
| `userEvent` (RTL ke through `@testing-library/dom` config) | Haan |
| `findBy*`, `waitFor`, `waitForElementToBeRemoved` | Haan: intezaar ke dauraan RTL act environment ko temporarily band kar deta hai, taaki beech mein aane wale async updates browser jaise apply hon aur warning na aaye |
| `renderHook` ka `result.current.someFn()` | **Nahi**: `act(() => result.current.inc())` khud likho |
| `vi.advanceTimersByTime`, manual `setTimeout`/promise jo state update kare | **Nahi** |

Warning "An update to X inside a test was not wrapped in act(...)" ka matlab: test ke dauraan component ka state **kisi aisi jagah** se update hua jo act mein nahi tha (aam taur pe ek fetch/timer jo test ke "khatam" hone ke baad resolve hua), aur tumhare test ne us update ka intezaar nahi kiya. Matlab test shayad galat state pe assertion kar raha hai. Dekho:

```tsx run dom
import { useEffect, useState } from 'react';
import { render, screen, cleanup } from '@testing-library/react';
import { format } from 'node:util';

const warnings: string[] = [];
console.error = (...args: unknown[]) => { warnings.push(format(...args).split('\n')[0]); };

function User() {
  const [name, setName] = useState<string | null>(null);
  useEffect(() => { setTimeout(() => setName('Asha'), 20); }, []);   // e.g. a fetch
  return <p>{name ?? 'Loading...'}</p>;
}

// Bad test: asserts the loading state and "finishes", the update lands later outside act
render(<User />);
console.log('bad test sees:', screen.getByRole('paragraph').textContent);
await new Promise(r => setTimeout(r, 50));            // the next test would be running now
console.log('warnings:', warnings);
cleanup();

// Good test: wait for the final state, so the update lands while findBy is waiting (RTL handles act there)
warnings.length = 0;
render(<User />);
console.log('good test sees:', (await screen.findByText('Asha')).textContent);
console.log('warnings:', warnings);
```

```output
bad test sees: Loading...
warnings: [ 'An update to User inside a test was not wrapped in act(...).' ]
good test sees: Asha
warnings: []
```

Ilaaj **act wrap karna nahi**, balki us update ka **intezaar** karna hai jo test ke baad ho raha hai: `await screen.findBy...`. Agar test ko final state ki parwah hi nahi (sirf loading test kar rahe ho), tab bhi end mein woh async kaam settle hone do (`await findBy...`), ya mock ko kabhi-na-resolve-hone-wala promise do. Manual `act` sirf tab jab tum RTL ke bahar se kuch chala rahe ho, jaise fake timers advance karna: `act(() => { vi.advanceTimersByTime(300); })`.

`IS_REACT_ACT_ENVIRONMENT` ek global flag hai jo React ko batata hai "ye test environment hai, act warnings do"; RTL ise `true` set karta hai. Ye warnings `console.error` pe jaati hain (isi liye upar humne capture ki).

## Mocking

### `vi.fn()`: callback props aur spies

Component ke "developer-user" ka contract uske props hain. `onSubmit`, `onChange`, `onDelete` jaise callbacks ko `vi.fn()` se mock karo aur check karo ki **sahi data ke saath** call hue:

```tsx
// src/components/Rating.test.tsx
import { it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

function Rating({ onRate }: { onRate: (stars: number) => void }) {
  return (
    <div role="group" aria-label="Rate this product">
      {[1, 2, 3, 4, 5].map(n => (
        <button key={n} aria-label={`${n} stars`} onClick={() => onRate(n)}>★</button>
      ))}
    </div>
  );
}

it('calls onRate with the chosen star count', async () => {
  const onRate = vi.fn<(stars: number) => void>();
  const user = userEvent.setup();
  render(<Rating onRate={onRate} />);

  await user.click(screen.getByRole('button', { name: '4 stars' }));

  expect(onRate).toHaveBeenCalledTimes(1);
  expect(onRate).toHaveBeenCalledWith(4);
  expect(onRate.mock.calls).toEqual([[4]]);        // raw access, like ArgumentCaptor
});
```

| Mockito | Vitest |
|---|---|
| `mock(Foo.class)` | `vi.fn()` (function), `vi.mock('module')` (poora module) |
| `when(x.get()).thenReturn(v)` | `fn.mockReturnValue(v)`, `mockReturnValueOnce(v)` |
| `thenAnswer` / `thenThrow` | `mockImplementation(() => ...)`, `mockImplementation(() => { throw ... })` |
| async: `thenReturn(CompletableFuture.completedFuture(v))` | `mockResolvedValue(v)` / `mockRejectedValue(err)` |
| `verify(x).save(arg)` | `expect(fn).toHaveBeenCalledWith(arg)` |
| `verify(x, never())` | `expect(fn).not.toHaveBeenCalled()` |
| `ArgumentCaptor` | `fn.mock.calls[0][0]` |
| `spy(realObject)` | `vi.spyOn(obj, 'method')` (asli method chalta hai jab tak mock na karo) |
| `Mockito.reset` | `fn.mockReset()`, `vi.resetAllMocks()`; `vi.restoreAllMocks()` spies ko original pe lautata hai |

### `vi.mock`: poore module ko replace karna

`vi.mock(path, factory)` us module ka har import (tumhare component ke andar bhi) mock se badal deta hai. Vitest `vi.mock` calls ko file ke top pe **hoist** karta hai, isliye woh imports se pehle chalte hain. Next.js app mein classic use case: `next/navigation`, jo test mein App Router context ke bina kaam nahi karta.

```tsx
// src/components/LogoutButton.test.tsx
import { it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useRouter, usePathname } from 'next/navigation';

// Hoisted above the imports by Vitest: every import of next/navigation now gets these fakes.
vi.mock('next/navigation', () => ({
  useRouter: vi.fn(),
  usePathname: vi.fn(),
}));

// The component under test ('use client' in the real file)
function LogoutButton() {
  const router = useRouter();
  const pathname = usePathname();
  return (
    <button onClick={() => router.push(`/login?next=${encodeURIComponent(pathname)}`)}>
      Log out
    </button>
  );
}

const push = vi.fn();
beforeEach(() => {
  push.mockReset();
  vi.mocked(useRouter).mockReturnValue({ push } as unknown as ReturnType<typeof useRouter>);
  vi.mocked(usePathname).mockReturnValue('/orders/42');
});

it('sends the user to login and remembers where they were', async () => {
  const user = userEvent.setup();
  render(<LogoutButton />);
  await user.click(screen.getByRole('button', { name: 'Log out' }));
  expect(push).toHaveBeenCalledWith('/login?next=%2Forders%2F42');
});
```

Apne API module ke saath bhi same: `vi.mock('./api')` (automock: har export `vi.fn()` ban jaata hai) aur phir `vi.mocked(fetchUser).mockResolvedValue(...)`. `vi.mocked()` sirf TypeScript ke liye hai: type ko mock type bana deta hai, runtime pe kuch nahi karta.

::: warn
Module mocking powerful hai par test ko implementation se baandh deta hai: tumne mock kiya ki component `fetchUser` call karega. Kal component `getUserById` use kare toh test toot jaayega, bhale behaviour same ho. Data fetching ke liye network-level mock (**MSW**) behtar hai: component kaise bhi fetch kare, test ko farak nahi padta. `vi.mock` un cheezon ke liye rakho jo jsdom mein chal hi nahi sakti (router, analytics SDK, `next/navigation`, heavy chart library).
:::

### MSW: network ko mock karo, code ko nahi

MSW (Mock Service Worker) request ko **network level** pe intercept karta hai: browser mein Service Worker se, Node (tests) mein `setupServer` se jo `fetch`/http modules ko intercept karta hai. Tumhara component asli `fetch('/api/users/1')` chalata hai, asli JSON parse karta hai, asli error handling karta hai; sirf response nakli hai. Java mein ye WireMock jaisa hai, aur same handlers browser dev mode aur Storybook mein bhi reuse hote hain.

```ts
// src/mocks/handlers.ts
import { http, HttpResponse, delay } from 'msw';

type User = { id: string; name: string; email: string };

export const handlers = [
  http.get('/api/users/:id', async ({ params }) => {
    await delay(50);                               // realistic latency, shows loading states
    if (params.id === '404') {
      return HttpResponse.json({ message: 'Not found' }, { status: 404 });
    }
    return HttpResponse.json<User>({ id: String(params.id), name: 'Asha Verma', email: 'asha@example.com' });
  }),

  http.post('/api/login', async ({ request }) => {
    const body = (await request.json()) as { email: string; password: string };
    return body.password === 'correct-horse'
      ? HttpResponse.json({ token: 'fake-token' })
      : HttpResponse.json({ message: 'Invalid credentials' }, { status: 401 });
  }),
];
```

```tsx
// src/components/UserCard.test.tsx
import { describe, it, expect, beforeAll, afterEach, afterAll } from 'vitest';
import { render, screen } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { useEffect, useState } from 'react';

// In a real project: import { handlers } from '../mocks/handlers';
const server = setupServer(
  http.get('/api/users/:id', ({ params }) =>
    HttpResponse.json({ id: String(params.id), name: 'Asha Verma', email: 'asha@example.com' })),
);

beforeAll(() => server.listen({ onUnhandledFrame: 'error' }));  // an unmocked request fails the test
afterEach(() => server.resetHandlers());                         // drop per-test overrides
afterAll(() => server.close());

type User = { id: string; name: string; email: string };
function UserCard({ id }: { id: string }) {
  const [state, setState] = useState<{ status: 'loading' } | { status: 'error' } | { status: 'ok'; user: User }>(
    { status: 'loading' });
  useEffect(() => {
    let ignore = false;
    fetch(`/api/users/${id}`)
      .then(res => { if (!res.ok) throw new Error(`HTTP ${res.status}`); return res.json() as Promise<User>; })
      .then(user => { if (!ignore) setState({ status: 'ok', user }); })
      .catch(() => { if (!ignore) setState({ status: 'error' }); });
    return () => { ignore = true; };
  }, [id]);

  if (state.status === 'loading') return <p>Loading user...</p>;
  if (state.status === 'error') return <p role="alert">Could not load user</p>;
  return (
    <article aria-label="User card">
      <h2>{state.user.name}</h2>
      <p>{state.user.email}</p>
    </article>
  );
}

describe('UserCard', () => {
  it('shows loading, then the user', async () => {
    render(<UserCard id="1" />);
    expect(screen.getByText('Loading user...')).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: 'Asha Verma' })).toBeInTheDocument();
    expect(screen.getByText('asha@example.com')).toBeInTheDocument();
    expect(screen.queryByText('Loading user...')).not.toBeInTheDocument();
  });

  it('shows an error when the API fails', async () => {
    server.use(                                     // override for this test only
      http.get('/api/users/:id', () => HttpResponse.json({ message: 'boom' }, { status: 500 })),
    );
    render(<UserCard id="1" />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load user');
  });

  it('shows an error on a network failure', async () => {
    server.use(http.get('/api/users/:id', () => HttpResponse.error()));
    render(<UserCard id="1" />);
    expect(await screen.findByRole('alert')).toBeInTheDocument();
  });
});
```

Key pieces: `http.get(path, resolver)` (path mein `:id` params), `HttpResponse.json(body, { status })`, `HttpResponse.error()` (network failure, jaise DNS/connection error), `setupServer(...handlers)` from `msw/node`, aur lifecycle: `listen` → har test ke baad `resetHandlers` → `close`. `server.use(...)` naye handlers ko list ke **aage** jodta hai, toh woh us test ke liye default ko override karte hain. Unhandled requests pe test fail karwana achha default hai; is installed MSW v3 mein option ka naam `onUnhandledFrame` hai (MSW v2 mein `onUnhandledRequest` tha).

### Fake timers: debounced search

Search box jo typing rukne ke 300 ms baad API call kare. Real timers ke saath test slow aur flaky; fake timers ke saath time tum control karte ho (Java mein injected `Clock` jaisa). Ek gotcha: user-event khud bhi andar timers use karta hai (keystrokes ke beech `delay`), toh use batana padta hai ki fake time kaise aage badhaye: `advanceTimers` option.

```tsx
// src/components/SearchBox.test.tsx
import { it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useEffect, useState } from 'react';

function SearchBox({ search }: { search: (q: string) => Promise<string[]> }) {
  const [q, setQ] = useState('');
  const [results, setResults] = useState<string[]>([]);
  useEffect(() => {
    if (!q) return;
    const t = setTimeout(() => { search(q).then(setResults); }, 300);   // debounce
    return () => clearTimeout(t);
  }, [q, search]);
  return (
    <div>
      <input aria-label="Search" value={q} onChange={e => setQ(e.target.value)} />
      <ul>{results.map(r => <li key={r}>{r}</li>)}</ul>
    </div>
  );
}

beforeEach(() => {
  vi.useFakeTimers();
  // RTL only knows how to advance Jest's fake timers (it looks for a global `jest`). Without this stub its
  // async wrapper waits on a setTimeout(0) that never fires under Vitest's fake timers, and the test hangs.
  vi.stubGlobal('jest', { advanceTimersByTime: (ms: number) => vi.advanceTimersByTime(ms) });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('calls the API once, 300 ms after the user stops typing', async () => {
  const search = vi.fn((q: string) => Promise.resolve([`${q} hooks`, `${q} router`]));
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });   // user-event + fake timers
  render(<SearchBox search={search} />);

  await user.type(screen.getByLabelText('Search'), 'react');
  expect(search).not.toHaveBeenCalled();              // still inside the debounce window

  await act(async () => { await vi.advanceTimersByTimeAsync(299); });
  expect(search).not.toHaveBeenCalled();

  await act(async () => { await vi.advanceTimersByTimeAsync(1); });   // timer fires, promise settles inside act
  expect(search).toHaveBeenCalledTimes(1);
  expect(search).toHaveBeenCalledWith('react');
  expect(screen.getAllByRole('listitem').map(li => li.textContent)).toEqual(['react hooks', 'react router']);
});
```

Ye test asli Vitest + jsdom mein chalake check kiya gaya hai, aur teen gotchas wahin se nikle:

1. `userEvent.setup({ advanceTimers: vi.advanceTimersByTime })` na diya toh `await user.type()` atak jaata hai (test 5 s timeout se fail), kyunki keystrokes ke beech user-event ka `setTimeout` fake clock pe kabhi fire nahi hota.
2. **RTL + Vitest fake timers**: RTL ka async wrapper (jo user-event, `waitFor`, `findBy` ke around chalta hai) end mein ek `setTimeout(0)` ka intezaar karta hai, aur fake timers ko sirf tab advance karta hai jab use global `jest` dikhe. Vitest mein `jest` global nahi hota, toh woh timer kabhi fire nahi hota aur test hang. Isliye `vi.stubGlobal('jest', { advanceTimersByTime })` wala workaround (iske baad `findBy`/`waitFor` bhi fake timers ke saath chalne lagte hain). Doosra option `vi.useFakeTimers({ shouldAdvanceTime: true })` hai, par usme fake clock asli time ke saath bhi aage badhta hai, toh 299 ms jaisi exact boundary wala assertion fail ho gaya. Jest users ko ye stub nahi chahiye.
3. Timer advance karna RTL ke bahar hai, toh `act` mein wrap karo; async version (`advanceTimersByTimeAsync`) beech ke promises (`search(q).then(setResults)`) ko bhi settle hone deta hai, isliye uske baad seedha sync `getAllByRole` chal gaya.

Wahi behaviour real (chhote) timers ke saath, chalake dekho. `delay: null` user-event ko keystrokes ke beech timers ke bina type karne deta hai:

```tsx run dom
import { useEffect, useState } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const calls: string[] = [];
async function search(q: string) {
  calls.push(q);
  return [`${q} hooks`, `${q} router`];
}

function SearchBox() {
  const [q, setQ] = useState('');
  const [results, setResults] = useState<string[]>([]);
  useEffect(() => {
    if (!q) return;
    const t = setTimeout(() => { search(q).then(setResults); }, 200);   // debounce
    return () => clearTimeout(t);
  }, [q]);
  return (
    <div>
      <input aria-label="Search" value={q} onChange={e => setQ(e.target.value)} />
      <ul>{results.map(r => <li key={r}>{r}</li>)}</ul>
    </div>
  );
}

const user = userEvent.setup({ delay: null });
render(<SearchBox />);
await user.type(screen.getByLabelText('Search'), 'react');
console.log('calls right after typing:', calls);

const items = await screen.findAllByRole('listitem');
console.log('calls after the debounce:', calls);
console.log('results:', items.map(li => li.textContent));
```

```output
calls right after typing: []
calls after the debounce: [ 'react' ]
results: [ 'react hooks', 'react router' ]
```

Paanch keystrokes, ek API call, aur woh bhi poore word ke saath: debounce ka poora contract. (Debounce khud kaise likhte hain: [js-10](#/topic/js-10).)

## Custom hooks: `renderHook`

Custom hook ([react-03](#/topic/react-03)) ko akele test karna ho toh `renderHook` (RTL v13.1+ mein built-in; purana `@testing-library/react-hooks` package React 18+ ke liye deprecated hai). Ye ek chhota test component banake hook ko usme chalata hai aur `result.current` mein latest return value deta hai.

```tsx run dom
import { useCallback, useState } from 'react';
import { renderHook, act } from '@testing-library/react';

function useCounter(initial = 0, step = 1) {
  const [count, setCount] = useState(initial);
  const increment = useCallback(() => setCount(c => c + step), [step]);
  const reset = useCallback(() => setCount(initial), [initial]);
  return { count, increment, reset };
}

const { result, rerender } = renderHook(({ step }) => useCounter(10, step), {
  initialProps: { step: 1 },
});
console.log('initial:', result.current.count);

act(() => result.current.increment());          // state update outside RTL events: wrap in act
act(() => result.current.increment());
console.log('after 2 increments:', result.current.count);

rerender({ step: 5 });                            // new props for the hook
act(() => result.current.increment());
console.log('after step=5 increment:', result.current.count);

const stale = result.current;                     // a snapshot object, not live
act(() => result.current.reset());
console.log('after reset -> result.current:', result.current.count, '| stale copy:', stale.count);
```

```output
initial: 10
after 2 increments: 12
after step=5 increment: 17
after reset -> result.current: 10 | stale copy: 17
```

Do rules: hook ke functions call karo toh **`act` mein** (yahan koi DOM event nahi jo RTL wrap kare), aur hamesha **`result.current`** padho, use pehle destructure karke mat rakho (stale copy). Kab `renderHook`: reusable hooks jinka contract library jaisa hai (`useDebounce`, `useLocalStorage`, `usePagination`). Agar hook ek hi component ka hissa hai, toh component ko test karo; hook apne aap cover ho jaayega.

## Context aur providers: custom `render`

Real components ko providers chahiye: theme, auth, Redux store, TanStack Query client, i18n. Har test mein woh tree likhna boring hai aur galti-prone. Solution: ek `test-utils.tsx` jo RTL ka `render` wrap kare (`wrapper` option) aur sab kuch re-export kare. Tests phir `@testing-library/react` ki jagah `test-utils` se import karte hain.

```tsx
// src/test/test-utils.tsx
import type { ReactElement, ReactNode } from 'react';
import { createContext } from 'react';
import { render, type RenderOptions } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

export type Theme = 'light' | 'dark';
export const ThemeContext = createContext<Theme>('light');

type Options = Omit<RenderOptions, 'wrapper'> & { theme?: Theme };

export function renderWithProviders(ui: ReactElement, { theme = 'light', ...options }: Options = {}) {
  // A fresh QueryClient per test: no cache shared between tests, no retries slowing down error tests,
  // and gcTime: Infinity so no 5-minute garbage-collection timer is left running after the test.
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  function Wrapper({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={queryClient}>
        <ThemeContext value={theme}>{children}</ThemeContext>
      </QueryClientProvider>
    );
  }
  return { queryClient, ...render(ui, { wrapper: Wrapper, ...options }) };
}

export * from '@testing-library/react';   // tests import everything from here
```

Ab chalake dekho: TanStack Query ([react-06](#/topic/react-06)) wala component, fresh client per test, aur `retry: false` ka asar:

```tsx run dom
import { createContext, use, type ReactNode } from 'react';
import { render, screen, cleanup } from '@testing-library/react';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';

type Theme = 'light' | 'dark';
const ThemeContext = createContext<Theme>('light');

function renderWithProviders(ui: ReactNode, { theme = 'light' as Theme } = {}) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  const Wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>
      <ThemeContext value={theme}>{children}</ThemeContext>
    </QueryClientProvider>
  );
  return render(ui, { wrapper: Wrapper });
}

let fetchCalls = 0;
let failNext = false;
async function fetchOrders(): Promise<string[]> {
  fetchCalls++;
  await new Promise(r => setTimeout(r, 10));
  if (failNext) throw new Error('500');
  return ['#101 Kettle', '#102 Toaster'];
}

function Orders() {
  const theme = use(ThemeContext);
  const { data, isPending, isError } = useQuery({ queryKey: ['orders'], queryFn: fetchOrders });
  if (isPending) return <p>Loading orders...</p>;
  if (isError) return <p role="alert">Could not load orders</p>;
  return (
    <ul aria-label="Orders" className={theme}>
      {data.map(o => <li key={o}>{o}</li>)}
    </ul>
  );
}

async function test(name: string, fn: () => Promise<void>) {
  try { await fn(); console.log('PASS', name); }
  catch (e) { console.log('FAIL', name, '-', (e as Error).message.split('\n')[0]); }
  finally { cleanup(); }
}

await test('renders orders in the dark theme', async () => {
  renderWithProviders(<Orders />, { theme: 'dark' });
  const list = await screen.findByRole('list', { name: 'Orders' });
  if (list.className !== 'dark') throw new Error('theme not applied');
  if (screen.getAllByRole('listitem').length !== 2) throw new Error('expected 2 orders');
});

await test('shows an error (fresh client: no cached data from the previous test)', async () => {
  failNext = true;
  fetchCalls = 0;
  renderWithProviders(<Orders />);
  await screen.findByRole('alert');
  if (fetchCalls !== 1) throw new Error(`expected 1 call (retry: false), got ${fetchCalls}`);
});
```

```output
PASS renders orders in the dark theme
PASS shows an error (fresh client: no cached data from the previous test)
```

Agar QueryClient module level pe ek baar banta (sab tests share karte), toh doosre test ko pehle test ka cached data turant mil jaata: loading state kabhi nahi dikhti, pehle purana data render hota aur error baad mein, aur assertions is baat pe depend karte ki tests kis order mein chale. Classic "suite mein pass, akela chalao toh fail" flaky test. Aur `retry: false` ke bina TanStack Query default mein failed query ko 3 baar retry karta hai (exponential delay ke saath), jisse error test seconds tak latakta aur `findBy` ke 1000 ms timeout se fail ho sakta tha. `gcTime: Infinity` ek aur chhota detail hai: default mein unused query ko 5 minute baad hatane ka timer lagta hai, jo test khatam hone ke baad bhi process ko zinda rakh sakta hai (is demo mein bina iske Node process 5 minute tak exit nahi hota).

Redux Toolkit ke liye bhi yahi pattern: har test ke liye `configureStore({ reducer, preloadedState })` se naya store, aur `<Provider store={store}>` wrapper. Spring analogy: har test ke liye fresh application context slice jisme sirf zaroori beans hon, poora `@SpringBootTest` nahi.

## Forms: labels, validation, submit

Form tests woh sab check karte hain jo user karega: label se field dhundo, galat input do, error dekho, sahi input do, submit, aur pending/error states.

Component aur uske tests ek saath (real project mein component `LoginForm.tsx` mein hota, `'use client'` ke saath, aur test use import karta). Note: `type="password"` input ka koi role nahi hai (`textbox` nahi), isliye use `getByLabelText` se dhundte hain. Errors `role="alert"` wale paragraphs hain, aur galat field pe `aria-invalid`:

```tsx
// src/components/LoginForm.test.tsx
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState, type FormEvent } from 'react';

// In a real project: import { LoginForm } from './LoginForm';
type Creds = { email: string; password: string };
function LoginForm({ onLogin }: { onLogin: (c: Creds) => Promise<void> }) {
  const [errors, setErrors] = useState<{ email?: string; password?: string; form?: string }>({});
  const [pending, setPending] = useState(false);
  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fields = e.currentTarget.elements;
    const email = (fields.namedItem('email') as HTMLInputElement).value.trim();
    const password = (fields.namedItem('password') as HTMLInputElement).value;
    const next: typeof errors = {};
    if (!email) next.email = 'Email is required';
    if (password.length < 8) next.password = 'Password must be at least 8 characters';
    setErrors(next);
    if (next.email || next.password) return;
    setPending(true);
    try { await onLogin({ email, password }); }
    catch { setErrors({ form: 'Invalid email or password' }); }
    finally { setPending(false); }
  }
  return (
    <form onSubmit={handleSubmit} noValidate aria-label="Log in">
      <label htmlFor="email">Email</label>
      <input id="email" name="email" type="email" aria-invalid={!!errors.email} />
      {errors.email && <p role="alert">{errors.email}</p>}
      <label htmlFor="password">Password</label>
      <input id="password" name="password" type="password" />
      {errors.password && <p role="alert">{errors.password}</p>}
      {errors.form && <p role="alert">{errors.form}</p>}
      <button type="submit" disabled={pending}>{pending ? 'Logging in...' : 'Log in'}</button>
    </form>
  );
}

describe('LoginForm', () => {
  it('shows validation errors and does not call onLogin', async () => {
    const onLogin = vi.fn<(c: Creds) => Promise<void>>();
    const user = userEvent.setup();
    render(<LoginForm onLogin={onLogin} />);

    await user.type(screen.getByLabelText('Password'), 'short');
    await user.click(screen.getByRole('button', { name: 'Log in' }));

    const alerts = screen.getAllByRole('alert').map(a => a.textContent);
    expect(alerts).toEqual(['Email is required', 'Password must be at least 8 characters']);
    expect(screen.getByLabelText('Email')).toHaveAttribute('aria-invalid', 'true');
    expect(onLogin).not.toHaveBeenCalled();
  });

  it('submits trimmed values and disables the button while pending', async () => {
    let finish!: () => void;
    const onLogin = vi.fn((_: Creds) => new Promise<void>(r => { finish = r; }));
    const user = userEvent.setup();
    render(<LoginForm onLogin={onLogin} />);

    await user.type(screen.getByLabelText('Email'), '  dev@example.com ');
    await user.type(screen.getByLabelText('Password'), 'correct-horse{Enter}');   // Enter submits

    expect(onLogin).toHaveBeenCalledWith({ email: 'dev@example.com', password: 'correct-horse' });
    expect(screen.getByRole('button', { name: 'Logging in...' })).toBeDisabled();

    finish();
    expect(await screen.findByRole('button', { name: 'Log in' })).toBeEnabled();
  });

  it('shows a form error when login fails', async () => {
    const onLogin = vi.fn<(c: Creds) => Promise<void>>().mockRejectedValue(new Error('401'));
    const user = userEvent.setup();
    render(<LoginForm onLogin={onLogin} />);

    await user.type(screen.getByLabelText('Email'), 'dev@example.com');
    await user.type(screen.getByLabelText('Password'), 'wrong-password');
    await user.click(screen.getByRole('button', { name: 'Log in' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Invalid email or password');
  });
});
```

Same steps, chalake (mini `test` helper `node:assert` ke saath, taaki output dikhe):

```tsx run dom
import assert from 'node:assert/strict';
import { useState, type FormEvent } from 'react';
import { render, screen, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

type Creds = { email: string; password: string };
function LoginForm({ onLogin }: { onLogin: (c: Creds) => Promise<void> }) {
  const [errors, setErrors] = useState<{ email?: string; password?: string; form?: string }>({});
  const [pending, setPending] = useState(false);
  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fields = e.currentTarget.elements;
    const email = (fields.namedItem('email') as HTMLInputElement).value.trim();
    const password = (fields.namedItem('password') as HTMLInputElement).value;
    const next: typeof errors = {};
    if (!email) next.email = 'Email is required';
    if (password.length < 8) next.password = 'Password must be at least 8 characters';
    setErrors(next);
    if (next.email || next.password) return;
    setPending(true);
    try { await onLogin({ email, password }); }
    catch { setErrors({ form: 'Invalid email or password' }); }
    finally { setPending(false); }
  }
  return (
    <form onSubmit={handleSubmit} noValidate aria-label="Log in">
      <label htmlFor="email">Email</label>
      <input id="email" name="email" type="email" aria-invalid={!!errors.email} />
      {errors.email && <p role="alert">{errors.email}</p>}
      <label htmlFor="password">Password</label>
      <input id="password" name="password" type="password" />
      {errors.password && <p role="alert">{errors.password}</p>}
      {errors.form && <p role="alert">{errors.form}</p>}
      <button type="submit" disabled={pending}>{pending ? 'Logging in...' : 'Log in'}</button>
    </form>
  );
}

async function test(name: string, fn: () => Promise<void>) {
  try { await fn(); console.log('PASS', name); }
  catch (e) { console.log('FAIL', name, '-', (e as Error).message.split('\n')[0]); }
  finally { cleanup(); }
}

await test('validation errors, onLogin not called', async () => {
  const calls: Creds[] = [];
  const user = userEvent.setup();
  render(<LoginForm onLogin={async c => { calls.push(c); }} />);
  await user.type(screen.getByLabelText('Password'), 'short');
  await user.click(screen.getByRole('button', { name: 'Log in' }));
  const alerts = screen.getAllByRole('alert').map(a => a.textContent);
  console.log('  alerts:', alerts);
  assert.deepEqual(alerts, ['Email is required', 'Password must be at least 8 characters']);
  assert.equal(screen.getByLabelText('Email').getAttribute('aria-invalid'), 'true');
  assert.equal(calls.length, 0);
});

await test('submits trimmed values, button disabled while pending', async () => {
  const calls: Creds[] = [];
  let finish!: () => void;
  const user = userEvent.setup();
  render(<LoginForm onLogin={c => { calls.push(c); return new Promise<void>(r => { finish = r; }); }} />);
  await user.type(screen.getByLabelText('Email'), '  dev@example.com ');
  await user.type(screen.getByLabelText('Password'), 'correct-horse{Enter}');
  console.log('  onLogin got:', calls);
  const button = screen.getByRole('button', { name: 'Logging in...' }) as HTMLButtonElement;
  assert.equal(button.disabled, true);
  finish();
  const again = (await screen.findByRole('button', { name: 'Log in' })) as HTMLButtonElement;
  assert.equal(again.disabled, false);
});

await test('form error when login fails', async () => {
  const user = userEvent.setup();
  render(<LoginForm onLogin={() => Promise.reject(new Error('401'))} />);
  await user.type(screen.getByLabelText('Email'), 'dev@example.com');
  await user.type(screen.getByLabelText('Password'), 'wrong-password');
  await user.click(screen.getByRole('button', { name: 'Log in' }));
  assert.equal((await screen.findByRole('alert')).textContent, 'Invalid email or password');
});
```

```output
  alerts: [ 'Email is required', 'Password must be at least 8 characters' ]
PASS validation errors, onLogin not called
  onLogin got: [ { email: 'dev@example.com', password: 'correct-horse' } ]
PASS submits trimmed values, button disabled while pending
PASS form error when login fails
```

Form testing checklist: field **label se** dhundo (agar `getByLabelText` fail ho toh form accessible nahi hai), errors `role="alert"` ya `aria-describedby` se jude hon, `{Enter}` se submit bhi test karo, pending state mein double submit na ho (button disabled), aur server error ka path. Validation logic complex ho (zod/yup schema) toh schema ko alag unit tests do; form test mein do-teen representative cases kaafi hain.

## Fetching component: loading → data → error

MSW wala `UserCard` test upar dekh chuke ho. Wahi teen states, `fetch` ko haath se stub karke chalake dekho (MSW yahan run nahi hota; idea same hai: network ko nakli banao, component ka code asli rakho):

```tsx run dom
import { useEffect, useState } from 'react';
import { render, screen, cleanup } from '@testing-library/react';

type User = { id: string; name: string; email: string };
function UserCard({ id }: { id: string }) {
  const [state, setState] = useState<{ status: 'loading' } | { status: 'error' } | { status: 'ok'; user: User }>(
    { status: 'loading' });
  useEffect(() => {
    let ignore = false;
    fetch(`/api/users/${id}`)
      .then(res => { if (!res.ok) throw new Error(`HTTP ${res.status}`); return res.json() as Promise<User>; })
      .then(user => { if (!ignore) setState({ status: 'ok', user }); })
      .catch(() => { if (!ignore) setState({ status: 'error' }); });
    return () => { ignore = true; };
  }, [id]);
  if (state.status === 'loading') return <p>Loading user...</p>;
  if (state.status === 'error') return <p role="alert">Could not load user</p>;
  return <article aria-label="User card"><h2>{state.user.name}</h2><p>{state.user.email}</p></article>;
}

// A tiny stand-in for MSW: route by URL, answer with a real Response object
const requests: string[] = [];
function mockFetch(respond: (url: string) => Response | Promise<Response>) {
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    requests.push(String(input));
    await new Promise(r => setTimeout(r, 10));
    return respond(String(input));
  }) as typeof fetch;
}

mockFetch(() => Response.json({ id: '7', name: 'Asha Verma', email: 'asha@example.com' }));
render(<UserCard id="7" />);
console.log('loading :', document.body.textContent);
await screen.findByRole('heading', { name: 'Asha Verma' });
console.log('success :', screen.getByRole('heading').textContent, '|', screen.getByText(/@/).textContent);
cleanup();

mockFetch(() => Response.json({ message: 'boom' }, { status: 500 }));
render(<UserCard id="8" />);
console.log('http 500:', (await screen.findByRole('alert')).textContent);
cleanup();

mockFetch(() => Promise.reject(new TypeError('Failed to fetch')));
render(<UserCard id="9" />);
console.log('network :', (await screen.findByRole('alert')).textContent);
console.log('requests:', requests);
```

```output
loading : Loading user...
success : Asha Verma | asha@example.com
http 500: Could not load user
network : Could not load user
requests: [ '/api/users/7', '/api/users/8', '/api/users/9' ]
```

Har fetching component ke liye minimum teen tests: **loading** (pehla render), **success** (data dikha, loading gaya), **error** (HTTP error aur network error dono, kyunki `fetch` 4xx/5xx pe reject nahi karta, sirf network failure pe; `res.ok` check bhool gaye toh 500 ka JSON "user" ban ke render ho jaayega). Bonus: `id` badalne pe naya fetch aur purane response ka ignore (race condition, `ignore` flag), aur empty state.

## Snapshot tests: kab useful, kyun sadte hain

`expect(asFragment()).toMatchSnapshot()` pehli run pe output ko ek `.snap` file mein save karta hai, aur baad ki runs us se compare karti hain. `toMatchInlineSnapshot()` snapshot ko test file ke andar hi likh deta hai.

```tsx
// src/components/PriceTag.test.tsx
import { it, expect } from 'vitest';
import { render } from '@testing-library/react';

function formatPrice(paise: number) {
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(paise / 100);
}
function PriceTag({ paise }: { paise: number }) {
  return <span className="price">{formatPrice(paise)}</span>;
}

it('formats a price (small, focused snapshot)', () => {
  // Written as toMatchInlineSnapshot() with no argument; Vitest filled in the value on the first run
  expect(formatPrice(123456789)).toMatchInlineSnapshot(`"₹12,34,567.89"`);
});

it('renders the price tag markup', () => {
  const { asFragment } = render(<PriceTag paise={49900} />);
  expect(asFragment()).toMatchSnapshot();                     // stored in __snapshots__/PriceTag.test.tsx.snap
});
```

Pehli run ke baad Vitest ne ye file likhi (inline wala value bhi usi run ne test file mein bhara):

```text
// __snapshots__/PriceTag.test.tsx.snap
exports[`renders the price tag markup 1`] = `
<DocumentFragment>
  <span
    class="price"
  >
    ₹499.00
  </span>
</DocumentFragment>
`;
```

| Achha use | Bura use |
|---|---|
| Chhote, stable outputs: formatter, serializer, error message, generated config | Poore page/component ka 300-line DOM snapshot |
| Inline snapshot jo review mein padha ja sake | Snapshot jise koi padhta hi nahi |
| "Kuch bhi badla toh batao" for codegen output | Behaviour test ka replacement |

Snapshots **sadte** kyun hain: bade snapshot har chhote markup change pe fail hote hain (class rename, wrapper div), developer bina padhe `vitest -u` (update) chala deta hai, aur snapshot "jo bhi hai woh sahi hai" ban jaata hai. Woh batata hai ki kuch **badla**, ye nahi ki kuch **toota**. Rule: snapshot chhota rakho, inline rakho, aur behaviour ke liye explicit assertions likho.

## Kya test NAHI karna

- **Internal state aur private functions**: `useState` ki value, reducer ka internal action, component ke andar ka helper. Behaviour se test karo.
- **Hooks ki call count / render count** (jab tak performance hi feature na ho; woh profiling ka kaam hai, [react-04](#/topic/react-04)).
- **Third-party library ka kaam**: React Router routing karta hai ya nahi, TanStack Query cache karta hai ya nahi. Unke apne tests hain. Tum test karo ki **tumne** unhe sahi use kiya.
- **React khud**: "`useState` update hone pe re-render hota hai" test karna bekaar hai.
- **CSS/styling details**: class names, exact pixels. Visual bugs ke liye visual regression tools (Playwright screenshots) ya e2e.
- **Constants aur trivial markup**: `<h1>About</h1>` render hota hai, isse koi confidence nahi badhta.
- **Mocks ko test karna**: itna mock kiya ki test sirf mock ka return value assert kar raha hai. Mock boundaries pe karo (network, router, time), beech mein nahi.

## Flaky tests: kaaran aur ilaaj

| Symptom | Kaaran | Ilaaj |
|---|---|---|
| Kabhi pass kabhi fail, CI pe zyada | Real timers/delays pe depend (`await sleep(100)`) | `findBy`/`waitFor` (condition ka wait), ya fake timers |
| Akela pass, suite mein fail (ya ulta) | Shared state: module-level QueryClient/store, localStorage, MSW override reset nahi hua, mock reset nahi hua | Fresh client/store per test, `afterEach(server.resetHandlers)`, `vi.restoreAllMocks()`, `localStorage.clear()`, cleanup |
| "Found multiple elements" randomly | Pichhle test ka DOM pada hai (cleanup nahi chala) | `afterEach(cleanup)` setup file mein |
| Act warning + kabhi kabhi galat assertion | Async update ka wait nahi kiya | Final state ka `await findBy...` |
| Date/time based UI kabhi fail | `new Date()` asli time (month end, timezone, DST) | `vi.useFakeTimers(); vi.setSystemTime(...)`, ya Clock/`now` inject karo; CI pe `TZ` fix |
| Animation/transition ke baad wala element | jsdom mein CSS animations/transitionend nahi chalte | Animation disable karo test mein, ya e2e |
| Order-dependent random data | `Math.random()` / faker bina seed | Fixed seed ya fixed fixtures |
| e2e flaky | Hard waits, shared test data, real third-party | Playwright ke auto-waiting locators, har test ka apna data, external calls mock |

Flaky test ko "retry 3 times" se chhupana last resort hai. Pehle cause dhundo: aksar woh asli race condition hoti hai jo users ko bhi milti hai.

## Coverage: signal hai, goal nahi

`vitest run --coverage` (v8 ya istanbul provider) line/branch/function coverage deta hai, Java ke JaCoCo jaisa. Kaam ka hai: **kaunsa code bilkul test nahi hua** (error branches, edge cases) dikhata hai. Par 100% coverage ka matlab "bug-free" nahi: ek test jo component render kare aur kuch assert na kare, woh bhi lines "cover" kar deta hai. Coverage ko target bana do toh log assertion-less tests likhne lagte hain (Goodhart's law: jo measure target ban jaaye, woh achha measure nahi rehta).

Practical: ek moderate threshold CI mein (jaise 70-80% lines, taaki coverage girta na rahe), naye code ke review mein uncovered branches dekho, aur important flows (payment, auth) ke liye explicit test cases. Interview mein: "Coverage batata hai kya **test nahi** hua; ye nahi batata ki jo test hua woh **sahi** test hua."

## Server Components aur Next.js

Next.js App Router mein components teen tarah ke hain, aur testing strategy alag hai ([react-10](#/topic/react-10)):

| Kya | Kaise test karo |
|---|---|
| **Client Components** (`'use client'`) | RTL + user-event, bilkul upar jaisa. `next/navigation` ko `vi.mock` karo |
| **Sync Server Components** (bina `await`, bina server-only APIs) | Ye bas function hain jo JSX return karte hain; RTL `render` se chal jaate hain |
| **Async Server Components** (`async function Page()`) | RTL `render` abhi inhe support nahi karta (neeche demo). Logic ko alag functions mein nikalke unit test karo, aur page ko **e2e** (Playwright) se |
| **Server Actions / Route Handlers** | Plain async functions: `FormData` banao, call karo, result check karo; DB aur `next/cache` (`revalidatePath`, `updateTag`) ko mock karo |
| `proxy.ts`, caching, streaming, redirects | e2e. jsdom mein Next ka server hota hi nahi |

Next.js ke apne docs bhi yahi kehte hain (wording paraphrase): async Server Components React ecosystem mein naye hain aur Vitest/Jest unhe abhi support nahi karte; sync Server aur Client Components ko unit test karo, async wale ke liye e2e. Ye tezi se badalne wala area hai, toh latest docs check karna. Dekho RTL ke saath kya hota hai:

```tsx run dom
import { Suspense } from 'react';
import { render, screen } from '@testing-library/react';
import { format } from 'node:util';

const errors: string[] = [];
console.error = (...args: unknown[]) => { errors.push(format(...args).split('\n')[0]); };

async function getProduct() {
  await new Promise(r => setTimeout(r, 10));
  return { name: 'Kettle' };
}
// An async Server Component, as it would be in app/products/[id]/page.tsx
async function ProductPage() {
  const product = await getProduct();
  return <h1>{product.name}</h1>;
}

render(<Suspense fallback={<p>Loading</p>}><ProductPage /></Suspense>);
console.log('after render:', document.body.textContent);
try {
  await screen.findByRole('heading', {}, { timeout: 300 });
  console.log('heading found');
} catch {
  console.log('findByRole: heading never appeared');
}
console.log('React said:');
errors.forEach(e => console.log(' -', e.slice(0, 80)));
```

```output
after render: Loading
findByRole: heading never appeared
React said:
 - <ProductPage> is an async Client Component. Only Server Components can be async
 - A component suspended inside an `act` scope, but the `act` call was not awaited.
```

RTL React DOM ka **client** renderer use karta hai, aur client pe async components "Server Components only" hain: React ne pehli warning di, aur doosri ye bata rahi hai ki `render` (jo andar sync `act` hai) ke dauraan component suspend hua aur kabhi resolve nahi hua. Isliye strategy: data fetching aur transformation ko plain functions mein rakho (unit test), UI ko ek sync/presentational component mein (RTL test with props), aur async page ko patla rakho jo sirf dono ko jodta hai (e2e test). Server Action ka logic bhi aise hi nikalo:

```ts
// lib/todos.test.ts
import { describe, it, expect } from 'vitest';

// In a real project this lives in lib/todos.ts (the Server Action calls it) and is imported here.
type TodoInput = { title: string; dueDate: string | null };
function parseTodoForm(form: FormData): { ok: true; value: TodoInput } | { ok: false; error: string } {
  const title = String(form.get('title') ?? '').trim();
  if (title.length === 0) return { ok: false, error: 'Title is required' };
  if (title.length > 100) return { ok: false, error: 'Title is too long' };
  const due = String(form.get('dueDate') ?? '');
  return { ok: true, value: { title, dueDate: due === '' ? null : due } };
}

const form = (entries: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(entries)) f.set(k, v);
  return f;
};

describe('parseTodoForm', () => {
  it('trims the title and maps an empty date to null', () => {
    expect(parseTodoForm(form({ title: '  Buy milk ', dueDate: '' })))
      .toEqual({ ok: true, value: { title: 'Buy milk', dueDate: null } });
  });
  it('rejects a blank title', () => {
    expect(parseTodoForm(form({ title: '   ' }))).toEqual({ ok: false, error: 'Title is required' });
  });
});
```

Aur e2e Playwright se. Playwright ke locators bhi role-based hain (`getByRole`, `getByLabel`), toh RTL wali soch seedhi transfer hoti hai, aur woh har assertion pe khud wait karta hai (auto-waiting):

```ts nocheck
// e2e/todos.spec.ts (Playwright is not installed in this site's checker, so this block is not type-checked)
import { test, expect } from '@playwright/test';

test('a user can add a todo and it survives a reload', async ({ page }) => {
  await page.goto('/todos');
  await page.getByLabel('Title').fill('Buy milk');
  await page.getByRole('button', { name: 'Add' }).click();
  await expect(page.getByRole('listitem').filter({ hasText: 'Buy milk' })).toBeVisible();

  await page.reload();                                     // server data, not client state
  await expect(page.getByRole('listitem').filter({ hasText: 'Buy milk' })).toBeVisible();
});
```

## Common interview tasks

Live round mein aksar ek chhota component dete hain aur kehte hain "iske tests likho" (ya pehle component, phir tests). Interviewer dekhta hai: sahi queries (role/label), `userEvent` + `await`, har state cover (empty, loading, error, edge), callbacks ka contract, aur clean structure (`describe`, clear test names). Login form aur fetch-on-mount user card upar ho chuke; neeche counter aur todo list.

### Counter

Requirements: count 0 se shuru, `+` aur `-` buttons, 0 se neeche nahi (minus disabled), Reset.

```tsx
// src/components/Counter.test.tsx
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';

function Counter({ initial = 0 }: { initial?: number }) {
  const [count, setCount] = useState(initial);
  return (
    <div>
      <p role="status">Count: {count}</p>
      <button aria-label="Decrement" disabled={count === 0} onClick={() => setCount(c => c - 1)}>-</button>
      <button aria-label="Increment" onClick={() => setCount(c => c + 1)}>+</button>
      <button onClick={() => setCount(initial)}>Reset</button>
    </div>
  );
}

describe('Counter', () => {
  it('starts at the initial value with decrement disabled at 0', () => {
    render(<Counter />);
    expect(screen.getByRole('status')).toHaveTextContent('Count: 0');
    expect(screen.getByRole('button', { name: 'Decrement' })).toBeDisabled();
  });

  it('increments, decrements and resets', async () => {
    const user = userEvent.setup();
    render(<Counter initial={2} />);
    await user.click(screen.getByRole('button', { name: 'Increment' }));
    expect(screen.getByRole('status')).toHaveTextContent('Count: 3');
    await user.click(screen.getByRole('button', { name: 'Decrement' }));
    await user.click(screen.getByRole('button', { name: 'Decrement' }));
    expect(screen.getByRole('status')).toHaveTextContent('Count: 1');
    await user.click(screen.getByRole('button', { name: 'Reset' }));
    expect(screen.getByRole('status')).toHaveTextContent('Count: 2');
  });

  it('never goes below zero', async () => {
    const user = userEvent.setup();
    render(<Counter initial={1} />);
    await user.click(screen.getByRole('button', { name: 'Decrement' }));
    await user.click(screen.getByRole('button', { name: 'Decrement' }));   // disabled: user-event skips it
    expect(screen.getByRole('status')).toHaveTextContent('Count: 0');
  });
});
```

### Todo list

Requirements: input + Add button (Enter se bhi), blank todo add nahi hota, checkbox se done toggle, Delete, aur "N items left".

```tsx
// src/components/TodoList.test.tsx
import { describe, it, expect } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState, type FormEvent } from 'react';

type Todo = { id: number; title: string; done: boolean };
function TodoList() {
  const [todos, setTodos] = useState<Todo[]>([]);
  const [title, setTitle] = useState('');
  const [nextId, setNextId] = useState(1);
  function add(e: FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    setTodos([...todos, { id: nextId, title: title.trim(), done: false }]);
    setNextId(nextId + 1);
    setTitle('');
  }
  const left = todos.filter(t => !t.done).length;
  return (
    <section>
      <form onSubmit={add}>
        <label htmlFor="new-todo">New todo</label>
        <input id="new-todo" value={title} onChange={e => setTitle(e.target.value)} />
        <button type="submit">Add</button>
      </form>
      <ul aria-label="Todos">
        {todos.map(t => (
          <li key={t.id}>
            <label>
              <input type="checkbox" checked={t.done}
                onChange={() => setTodos(todos.map(x => (x.id === t.id ? { ...x, done: !x.done } : x)))} />
              {t.title}
            </label>
            <button aria-label={`Delete ${t.title}`} onClick={() => setTodos(todos.filter(x => x.id !== t.id))}>×</button>
          </li>
        ))}
      </ul>
      <p>{left} {left === 1 ? 'item' : 'items'} left</p>
    </section>
  );
}

async function addTodo(user: ReturnType<typeof userEvent.setup>, title: string) {
  await user.type(screen.getByLabelText('New todo'), `${title}{Enter}`);
}

describe('TodoList', () => {
  it('adds todos with the button and with Enter, and clears the input', async () => {
    const user = userEvent.setup();
    render(<TodoList />);
    await user.type(screen.getByLabelText('New todo'), 'Buy milk');
    await user.click(screen.getByRole('button', { name: 'Add' }));
    await addTodo(user, 'Pay rent');

    const items = within(screen.getByRole('list', { name: 'Todos' })).getAllByRole('listitem');
    expect(items.map(li => li.textContent)).toEqual(['Buy milk×', 'Pay rent×']);
    expect(screen.getByLabelText('New todo')).toHaveValue('');
    expect(screen.getByText('2 items left')).toBeInTheDocument();
  });

  it('ignores a blank todo', async () => {
    const user = userEvent.setup();
    render(<TodoList />);
    await addTodo(user, '   ');
    expect(screen.queryAllByRole('listitem')).toHaveLength(0);
  });

  it('toggles and deletes a todo', async () => {
    const user = userEvent.setup();
    render(<TodoList />);
    await addTodo(user, 'Buy milk');
    await addTodo(user, 'Pay rent');

    await user.click(screen.getByRole('checkbox', { name: 'Buy milk' }));
    expect(screen.getByRole('checkbox', { name: 'Buy milk' })).toBeChecked();
    expect(screen.getByText('1 item left')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Delete Pay rent' }));
    expect(screen.queryByRole('checkbox', { name: 'Pay rent' })).not.toBeInTheDocument();
    expect(screen.getByText('0 items left')).toBeInTheDocument();
  });
});
```

Todo ke same tests chalake:

```tsx run dom
import assert from 'node:assert/strict';
import { useState, type FormEvent } from 'react';
import { render, screen, within, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

type Todo = { id: number; title: string; done: boolean };
function TodoList() {
  const [todos, setTodos] = useState<Todo[]>([]);
  const [title, setTitle] = useState('');
  const [nextId, setNextId] = useState(1);
  function add(e: FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    setTodos([...todos, { id: nextId, title: title.trim(), done: false }]);
    setNextId(nextId + 1);
    setTitle('');
  }
  const left = todos.filter(t => !t.done).length;
  return (
    <section>
      <form onSubmit={add}>
        <label htmlFor="new-todo">New todo</label>
        <input id="new-todo" value={title} onChange={e => setTitle(e.target.value)} />
        <button type="submit">Add</button>
      </form>
      <ul aria-label="Todos">
        {todos.map(t => (
          <li key={t.id}>
            <label>
              <input type="checkbox" checked={t.done}
                onChange={() => setTodos(todos.map(x => (x.id === t.id ? { ...x, done: !x.done } : x)))} />
              {t.title}
            </label>
            <button aria-label={`Delete ${t.title}`} onClick={() => setTodos(todos.filter(x => x.id !== t.id))}>×</button>
          </li>
        ))}
      </ul>
      <p>{left} {left === 1 ? 'item' : 'items'} left</p>
    </section>
  );
}

async function test(name: string, fn: () => Promise<void>) {
  try { await fn(); console.log('PASS', name); }
  catch (e) { console.log('FAIL', name, '-', (e as Error).message.split('\n')[0]); }
  finally { cleanup(); }
}
const addTodo = (user: ReturnType<typeof userEvent.setup>, title: string) =>
  user.type(screen.getByLabelText('New todo'), `${title}{Enter}`);

await test('adds todos with the button and with Enter', async () => {
  const user = userEvent.setup();
  render(<TodoList />);
  await user.type(screen.getByLabelText('New todo'), 'Buy milk');
  await user.click(screen.getByRole('button', { name: 'Add' }));
  await addTodo(user, 'Pay rent');
  const items = within(screen.getByRole('list', { name: 'Todos' })).getAllByRole('listitem');
  console.log('  items:', items.map(li => li.textContent));
  assert.equal((screen.getByLabelText('New todo') as HTMLInputElement).value, '');
  screen.getByText('2 items left');
});

await test('ignores a blank todo', async () => {
  const user = userEvent.setup();
  render(<TodoList />);
  await addTodo(user, '   ');
  assert.equal(screen.queryAllByRole('listitem').length, 0);
});

await test('toggles and deletes a todo', async () => {
  const user = userEvent.setup();
  render(<TodoList />);
  await addTodo(user, 'Buy milk');
  await addTodo(user, 'Pay rent');
  await user.click(screen.getByRole('checkbox', { name: 'Buy milk' }));
  assert.equal((screen.getByRole('checkbox', { name: 'Buy milk' }) as HTMLInputElement).checked, true);
  screen.getByText('1 item left');
  await user.click(screen.getByRole('button', { name: 'Delete Pay rent' }));
  assert.equal(screen.queryByRole('checkbox', { name: 'Pay rent' }), null);
  console.log('  footer:', screen.getByText(/left$/).textContent);
});
```

```output
  items: [ 'Buy milk×', 'Pay rent×' ]
PASS adds todos with the button and with Enter
PASS ignores a blank todo
  footer: 0 items left
PASS toggles and deletes a todo
```

Notice: checkbox ka accessible name uske wrapping `<label>` ke text se aaya ("Buy milk"), aur Delete button ka `aria-label` har row mein unique hai (`Delete Pay rent`), isliye `within` ki zaroorat bhi nahi padi. Accessible markup = easy tests. Interviewer ko ye point bolna plus point hai.

### Login form aur user card: interviewer kya dekhta hai

| Task | Must-have tests |
|---|---|
| Login form (upar Forms section) | Empty/invalid input pe errors aur `onLogin` not called; valid submit pe sahi (trimmed) values; pending mein button disabled; server error message; Enter se submit |
| Fetch-on-mount user card | Loading pehle; data aane pe name/email aur loading gayab; HTTP 500 aur network error pe alert; `id` change pe refetch; MSW se mock, `server.use` se per-test error |

## Interview traps: "kya hoga?"

Pehle khud socho, phir answer padho.

### Trap 1: absence check with `getBy`

```tsx run dom
import { render, screen } from '@testing-library/react';

render(<form><button>Submit</button></form>);
try {
  const el = screen.getByText('Something went wrong');
  console.log('error element is', el === null ? 'null -> test passes' : 'present');
} catch (e) {
  console.log('the test crashed:', (e as Error).name);
}
console.log('queryByText ->', screen.queryByText('Something went wrong'));
```

```output
the test crashed: TestingLibraryElementError
queryByText -> null
```

**Answer:** `expect(screen.getByText('Something went wrong')).toBeNull()` kabhi `null` tak pahunchta hi nahi: `getBy` element na milne pe **throw** karta hai, toh test galat message ke saath fail hota hai. Absence ke liye `queryBy` (null deta hai): `expect(screen.queryByText(...)).not.toBeInTheDocument()`.

### Trap 2: `await` bhool gaye

```tsx run dom
import { useState } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

function Field() {
  const [v, setV] = useState('');
  return <input aria-label="City" value={v} onChange={e => setV(e.target.value)} />;
}
render(<Field />);
const user = userEvent.setup();
const input = screen.getByLabelText('City') as HTMLInputElement;

const typing = user.type(input, 'Pune');          // no await
console.log('value without await:', JSON.stringify(input.value));
await typing;
console.log('value after await  :', JSON.stringify(input.value));
```

```output
value without await: ""
value after await  : "Pune"
```

**Answer:** Bina `await` ke value khaali hai. user-event v14 ki har API promise deta hai; interaction microtasks/timers mein poora hota hai. Bina await ke assertion pehle chal jaata hai, aur kabhi kabhi test "pass" bhi ho jaata hai galat wajah se (jaise absence check). ESLint `testing-library/await-async-events` aur `no-floating-promises` ise pakadte hain.

### Trap 3: `findBy` bina `await`

```tsx run dom
import { render, screen } from '@testing-library/react';

render(<p>Ready</p>);
const result = screen.findByText('Ready');
console.log('typeof result:', typeof result, '| is an Element?', result instanceof HTMLElement);
console.log('after await:', (await result).outerHTML);
```

```output
typeof result: object | is an Element? false
after await: <p>Ready</p>
```

**Answer:** `findBy` hamesha **Promise** deta hai, element bhi present ho tab bhi. `expect(screen.findByText('Ready')).toBeInTheDocument()` Promise object pe matcher chalata hai aur fail karta hai ("received value must be an HTMLElement or an SVGElement"). Hamesha `expect(await screen.findByText(...))`.

### Trap 4: `getByRole('link')` aur `<a>` bina `href`

```tsx run dom
import { render, screen } from '@testing-library/react';

function Nav() {
  return (
    <nav>
      <a onClick={() => {}}>Pricing</a>
      <a href="/docs">Docs</a>
    </nav>
  );
}
render(<Nav />);
console.log(screen.queryByRole('link', { name: 'Pricing' }));
console.log(screen.getByRole('link', { name: 'Docs' }).getAttribute('href'));
```

```output
null
/docs
```

**Answer:** `Pricing` link nahi mila (`null`). `href` ke bina `<a>` ka role `link` nahi hota, aur woh keyboard se focus bhi nahi hota. Test ne asli accessibility bug pakda: `<a href>` (navigation) ya `<button>` (action) use karo. Test ko `getByText` se "fix" mat karo.

### Trap 5: `waitFor` ke andar click

```tsx
// What is wrong with this test?
import { it, expect, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

function LoadMore({ onLoad }: { onLoad: () => void }) {
  return <button onClick={onLoad}>Load more</button>;
}

it('loads more', async () => {
  const onLoad = vi.fn();
  const user = userEvent.setup();
  render(<LoadMore onLoad={onLoad} />);
  await waitFor(async () => {
    await user.click(screen.getByRole('button', { name: 'Load more' }));   // side effect inside waitFor
    expect(onLoad).toHaveBeenCalledTimes(1);
  });
});
```

**Answer:** Pehli koshish mein click hua aur assertion pass, toh ye case chal jaayega; par jaisa upar `waitFor` pitfalls wale demo mein dekha, agar assertion pehli baar fail ho toh `waitFor` callback dobara chalata hai aur **har retry pe naya click** hota hai: test galat cheez test karta hai, ya `toHaveBeenCalledTimes(1)` kabhi pass hi nahi hota. Side effect bahar: `await user.click(...)` phir `expect(onLoad).toHaveBeenCalledTimes(1)` (sync), ya async result ke liye `await screen.findBy...`.

### Trap 6: `renderHook` ka stale result

```tsx run dom
import { useState } from 'react';
import { renderHook, act } from '@testing-library/react';

function useToggle() {
  const [on, setOn] = useState(false);
  return { on, toggle: () => setOn(v => !v) };
}

const { result } = renderHook(() => useToggle());
const { on, toggle } = result.current;           // destructured once
act(() => toggle());
console.log('destructured on   :', on);
console.log('result.current.on :', result.current.on);
```

```output
destructured on   : false
result.current.on : true
```

**Answer:** `on` `false` hi rahega: woh pehle render ki value ki copy hai. `result.current` har render pe naye object ko point karta hai, toh hamesha `result.current.on` padho. (`toggle` call karna kaam kar gaya kyunki `setOn` stable hai; par aisi functions jo state close over karti hain, stale bhi ho sakti hain: [closures](#/topic/js-02).)

### Trap 7: `fireEvent.click` disabled-jaisa button pe

```tsx run dom
import { render, screen, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

let orders = 0;
render(
  <div>
    <button style={{ pointerEvents: 'none' }} onClick={() => orders++}>Place order</button>
  </div>
);
const button = screen.getByRole('button', { name: 'Place order' });
fireEvent.click(button);
console.log('orders after fireEvent.click:', orders);
await userEvent.setup().click(button).catch(() => console.log('user.click refused: pointer-events none'));
console.log('orders after user.click     :', orders);
```

```output
orders after fireEvent.click: 1
user.click refused: pointer-events none
orders after user.click     : 1
```

**Answer:** `fireEvent.click` ne order place kar diya (1), user-event ne mana kar diya. `fireEvent` sirf event dispatch karta hai, ye nahi dekhta ki user us element tak pahunch sakta hai ya nahi. Isliye "button kaam nahi karna chahiye" jaise tests `fireEvent` se galat pass/fail dete hain. Note: asli `disabled` attribute wale button pe React click handler nahi chalata, toh `fireEvent` bhi us case mein handler nahi chalayega; farak CSS-level blocking (`pointer-events`) aur realistic event sequence ka hai.

### Trap 8: test "khatam", update baad mein (act warning)

```tsx
// Why does this test print "not wrapped in act(...)" and sometimes check the wrong thing?
import { it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { useEffect, useState } from 'react';

function Stock({ load }: { load: () => Promise<number> }) {
  const [qty, setQty] = useState<number | null>(null);
  useEffect(() => { load().then(setQty); }, [load]);
  return <p>{qty === null ? 'Checking stock...' : `${qty} left`}</p>;
}

it('shows stock', () => {
  render(<Stock load={() => Promise.resolve(3)} />);
  expect(screen.getByText('Checking stock...')).toBeInTheDocument();   // passes...
});                                                                      // ...then setQty(3) lands outside act
```

**Answer:** Test sync hai aur loading state assert karke khatam ho gaya; `load()` ka promise baad mein resolve hua aur `setQty(3)` kisi act scope ke bahar chala, isliye warning. Fix: test `async` banao aur final state ka wait karo: `expect(await screen.findByText('3 left')).toBeInTheDocument()`. `act(...)` mein render ko wrap karna ilaaj nahi hai; ye warning batati hai ki test ne kuch miss kiya.

### Trap 9: `queryBy` multiple matches pe

```tsx run dom
import { render, screen } from '@testing-library/react';

render(<ul><li>Error: name</li><li>Error: email</li></ul>);
try {
  console.log(screen.queryByText(/error/i));
} catch (e) {
  console.log('queryByText threw:', (e as Error).message.split('\n')[0]);
}
console.log('queryAllByText length:', screen.queryAllByText(/error/i).length);
```

```output
queryByText threw: Found multiple elements with the text: /error/i
queryAllByText length: 2
```

**Answer:** `queryBy` zero pe `null` deta hai, par **do ya zyada** pe throw karta hai, `getBy` jaisa hi. Kai elements expected hon toh `All` variant: `expect(screen.queryAllByText(/error/i)).toHaveLength(2)`.

::: card
@q React Testing Library ki core philosophy kya hai?
@a Tests jitna zyada us tarah chalein jaise user software use karta hai, utna confidence. Isliye queries roles, labels aur text se, interactions user-event se, aur assertions DOM output pe. Component ka state, instance ya private functions RTL deta hi nahi, taaki tests refactor pe na toote aur sirf behaviour tootne pe fail hon.
:::

::: card
@q Implementation details test karne mein kya problem hai?
@a False negatives: refactor (useState → useReducer, class rename, component split) pe test fail jabki behaviour same; team test ko blindly update karna seekh leti hai. False positives: internal state sahi par UI galat (button disabled reh gaya) aur test hara. Implementation details = internal state, private methods, CSS classes, child component names, hook call counts.
:::

::: card
@q Enzyme shallow rendering ki jagah RTL kyun?
@a Shallow rendering children render nahi karta, toh integration bugs chhupte hain; `state()`/`instance()` private internals se test baandhte the; hooks ke saath awkward; React 17 aur 18 ke official adapters aaye hi nahi. RTL full render karta hai jsdom mein aur sirf user-visible cheezon se query karta hai. React 19 mein `react-test-renderer` bhi deprecated hai.
:::

::: card
@q RTL query priority order kya hai?
@a getByRole (name ke saath) > getByLabelText > getByPlaceholderText > getByText > getByDisplayValue > getByAltText / getByTitle > getByTestId. Upar wale accessibility tree aur user-visible cheezon pe based hain; testId user ko dikhta nahi, isliye last resort.
:::

::: card
@q getBy, queryBy aur findBy mein farak?
@a getBy: sync, 0 ya 2+ match pe throw. queryBy: sync, 0 pe null (absence check ke liye), 2+ pe throw. findBy: Promise, retry karta hai (default 1000 ms) jab tak element mile, nahi toh reject; aane wale elements ke liye. All variants arrays dete hain: getAllBy/findAllBy 0 pe fail, queryAllBy 0 pe [].
:::

::: card
@q getByRole accessible name kaise nikalta hai?
@a aria-labelledby > aria-label > native label (label for, wrapping label, img alt) > text content > title/placeholder. Icon button `<button aria-label="Close">X</button>` ka name "Close" hai. `{ name: /save/i }` regex partial/case-insensitive, string default mein exact. Hidden elements (display none, hidden, aria-hidden) default mein ignore.
:::

::: card
@q `screen` vs render ka return value?
@a Dono ki queries document.body pe bound hain, result same. `screen` recommended: destructuring nahi, consistent style. Render ka return value `rerender`, `unmount`, `asFragment`, `container` ke liye. `container.querySelector` avoid karo; portals (modals) container ke bahar render hote hain, screen unhe bhi dhundta hai.
:::

::: card
@q `within` kab use karte ho?
@a Jab query ko DOM ke ek hisse tak limit karna ho: table row, list item, dialog, form section. `within(row).getByRole('button', { name: 'Delete' })` multiple "Delete" buttons wale page pe sahi wala dhundta hai. Row khud `getByRole('row', { name: /toaster/i })` se.
:::

::: card
@q userEvent vs fireEvent?
@a fireEvent ek single DOM event dispatch karta hai (jaise sirf change). user-event poora interaction simulate karta hai: pointer events, focus, har key ke keydown/input/keyup, aur browser rules (pointer-events none ya hidden element pe click nahi). v14 mein `const user = userEvent.setup()` aur har call `await`. fireEvent sirf unsupported events ke liye.
:::

::: card
@q findBy, waitFor aur waitForElementToBeRemoved kab?
@a findBy: element aane ka wait (getBy + waitFor). waitFor: koi bhi assertion retry jab tak pass (har 50 ms aur har DOM mutation pe, timeout 1000 ms), jaise mock call hua. waitForElementToBeRemoved: spinner/loading jaane ka wait; element shuru mein hona chahiye warna turant error.
:::

::: card
@q waitFor ke common pitfalls?
@a Side effects (click, type) andar mat daalo, woh har retry pe chalenge. Khaali callback mat do, woh turant pass ho jaata hai aur kisi cheez ka wait nahi karta. Ek callback mein ek assertion rakho. Element ke liye waitFor + getBy ki jagah findBy. Absence ke liye waitForElementToBeRemoved ya waitFor + queryBy.
:::

::: card
@q "not wrapped in act(...)" warning ka matlab aur fix?
@a Test ke dauraan state update kisi act scope ke bahar hua: aam taur pe fetch/timer jo test ke assertion ke baad resolve hua. Matlab test ne us update ka wait nahi kiya aur shayad galat state check kar raha hai. RTL render, fireEvent, user-event, findBy, waitFor ko already act mein wrap karta hai. Fix: final state ka `await findBy...`; manual act sirf RTL ke bahar ki cheezon (fake timers advance, renderHook ke function calls) ke liye.
:::

::: card
@q vi.fn, vi.spyOn aur vi.mock mein farak?
@a vi.fn(): ek standalone mock function (callback props, injected deps), Mockito `mock()` jaisa. vi.spyOn(obj, 'm'): existing method pe spy, asli chalta hai jab tak mock na karo (Mockito `spy`). vi.mock('module', factory): poore module ke imports replace, top pe hoisted; `next/navigation`, analytics SDK jaisi cheezon ke liye. `vi.mocked()` sirf TypeScript typing.
:::

::: card
@q API calls mock karne ke liye MSW kyun, vi.mock kyun nahi?
@a MSW network level pe intercept karta hai (Node mein setupServer), toh component ka asli fetch, JSON parsing aur error handling chalta hai; test implementation se nahi bandhta (fetch ki jagah axios ya React Query aaye toh bhi test same). Same handlers dev aur Storybook mein reuse. Setup: listen (onUnhandledFrame 'error' in v3, onUnhandledRequest in v2) → afterEach resetHandlers → close; `server.use` per-test override. Java mein WireMock jaisa.
:::

::: card
@q Debounced input ko fake timers se kaise test karoge?
@a `vi.useFakeTimers()`, `userEvent.setup({ advanceTimers: vi.advanceTimersByTime })` (warna user-event ke internal timers atak jaate hain), type karo, assert API not called, phir `await act(async () => { await vi.advanceTimersByTimeAsync(300) })`, assert called once with final query. afterEach `vi.useRealTimers()`. Vitest gotcha: RTL sirf global `jest` dekhke fake timers advance karta hai, toh `vi.stubGlobal('jest', { advanceTimersByTime })` na ho toh RTL ka async wrapper hang ho jaata hai; `shouldAdvanceTime: true` alternative hai par exact boundaries flaky bana deta hai.
:::

::: card
@q Custom hook kaise test karte ho?
@a `renderHook(() => useX(args), { initialProps, wrapper })` from @testing-library/react. `result.current` se latest value padho (destructure karke mat rakho, stale ho jaata hai), hook ke functions `act(() => ...)` mein call karo, `rerender(newProps)` se props badlo, context chahiye toh `wrapper`. Agar hook ek hi component ka hai toh component test karo.
:::

::: card
@q Providers wale components ke liye custom render kyun?
@a Theme, auth, store, QueryClient jaise providers har test mein dohrana galti-prone hai. test-utils mein `renderWithProviders(ui, options)` jo `wrapper` lagaye aur RTL re-export kare. Har test ke liye fresh QueryClient (retry: false) / fresh store, taaki cache ya state tests ke beech leak na ho aur error tests retries se slow na hon.
:::

::: card
@q Async Server Components kaise test karoge?
@a RTL client renderer use karta hai, jo async components render nahi karta (warning aati hai, content kabhi nahi aata); Next.js docs bhi async Server Components ke liye e2e suggest karte hain. Strategy: data/logic ko plain functions mein nikalke unit test, UI ko sync presentational component mein rakhke RTL test, page ko patla rakho aur Playwright se e2e. Server Actions plain async functions ki tarah, deps mock karke.
:::

::: card
@q Snapshot tests kab useful aur kab nuksaan?
@a Useful: chhote stable outputs (formatter, serializer, error message), inline snapshots jo review mein padhe jaayen. Nuksaan: bade DOM snapshots har markup change pe fail, log bina padhe `-u` chala dete hain; woh batate hain kuch badla, ye nahi ki kuch toota. Behaviour ke liye explicit assertions.
:::

::: card
@q Flaky frontend tests ke common causes?
@a Real time pe depend (sleep), shared state tests ke beech (module-level QueryClient/store, localStorage, MSW overrides/mocks reset nahi), cleanup nahi, async update ka wait nahi (act warning), `new Date()`/timezone, random data, jsdom mein animations. Fix: findBy/waitFor ya fake timers, fresh state per test, resetHandlers/restoreAllMocks, setSystemTime, fixed seeds.
:::

::: quiz
@q Ek error message **nahi** dikhna chahiye. Sahi assertion kaunsa hai?
@options
- `expect(screen.getByText('Error')).toBeNull()`
- `expect(screen.queryByText('Error')).not.toBeInTheDocument()`
- `expect(await screen.findByText('Error')).not.toBeInTheDocument()`
- `expect(screen.getByTestId('error')).toBeFalsy()`
@answer 2
@explain `getBy` absence pe throw karta hai, `findBy` timeout ke baad reject. Absence ke liye sirf `queryBy` (null deta hai) sahi hai.
:::

::: quiz
@q Page pe do buttons hain. `screen.queryByRole('button')` kya karega?
@options
- Pehla button return karega
- `null` return karega
- Error throw karega (multiple elements)
- Dono buttons ka array dega
@answer 3
@explain `queryBy` sirf zero match pe `null` deta hai; 2+ matches pe `getBy` jaisa throw karta hai. Kai elements ke liye `queryAllByRole`.
:::

::: quiz
@q RTL docs ke hisaab se sabse pehle kaunsi query try karni chahiye?
@options
- `getByRole` with `name`
- `getByText`
- `getByTestId`
- `container.querySelector`
@answer 1
@explain `getByRole` accessibility tree se dhundta hai, jaise screen reader. testId aur querySelector user ko dikhte hi nahi, isliye last.
:::

::: quiz
@q `fireEvent.change(input, { target: { value: 'ab' } })` aur `await user.type(input, 'ab')` mein kya sach hai?
@options
- Dono same events fire karte hain
- fireEvent focus aur keydown bhi bhejta hai
- user.type sync hai, fireEvent async
- user.type focus, har key ke keydown/input/keyup bhejta hai; fireEvent.change sirf change
@answer 4
@explain fireEvent ek single event dispatch karta hai. user-event poora interaction simulate karta hai aur promise return karta hai, isliye `await` zaroori hai.
:::

::: quiz
@q `await waitFor(() => {})` kya karta hai?
@options
- Turant resolve ho jaata hai, kisi cheez ka wait nahi karta
- 1000 ms ka wait karta hai
- Saare pending effects flush karke hi resolve hota hai
- Error throw karta hai
@answer 1
@explain waitFor callback ko tab tak retry karta hai jab tak woh throw karna band na kare. Khaali callback kabhi throw nahi karta, toh pehli koshish pe hi pass. Jis cheez ka wait hai uska assertion andar rakho, ya findBy use karo.
:::

::: quiz
@q Test pass hota hai par console mein "An update to Profile inside a test was not wrapped in act(...)" aata hai. Sabse sahi fix?
@options
- `render` ko `act(() => ...)` mein wrap karo
- console.error ko mock karke warning chhupao
- Test ko async banao aur final state ka `await screen.findBy...` karo
- `IS_REACT_ACT_ENVIRONMENT = false` set karo
@answer 3
@explain Warning ka matlab hai koi async update (fetch/timer) test ke baad act ke bahar hua. Ilaaj us update ka intezaar karna hai; findBy ke intezaar ke dauraan RTL act khud handle karta hai. Warning chhupana ya flag band karna bug chhupata hai.
:::

::: quiz
@q Vitest fake timers ke saath `await user.type(...)` atak jaata hai. Kyun?
@options
- user-event keystrokes ke beech internal timers use karta hai jo fake ho gaye; `userEvent.setup({ advanceTimers: vi.advanceTimersByTime })` dena padta hai
- user-event fake timers support nahi karta
- `type` ki jagah `fireEvent.change` hi chalega
- `vi.useFakeTimers()` render ke baad call karna chahiye tha
@answer 1
@explain user-event keystrokes ke beech `delay` ke liye `setTimeout` use karta hai; fake clock pe woh kabhi fire nahi hota jab tak `advanceTimers` option se user-event ko time aage badhana na sikhao. (Vitest mein RTL ke async wrapper ke liye `jest` global stub bhi chahiye, jaisa chapter mein dikhaya.)
:::

::: quiz
@q `renderHook` ke saath `const { count, increment } = result.current; act(() => increment());` ke baad `count` kya hoga?
@options
- Nayi value, kyunki act ne re-render kiya
- Purani value, kyunki destructured copy pehle render ki hai
- `undefined`
- Error, kyunki act ke bahar destructure kiya
@answer 2
@explain `result.current` har render pe naya object point karta hai; destructured variable purani copy hai. Hamesha `result.current.count` padho.
:::

::: quiz
@q Ek test file mein module-level `const queryClient = new QueryClient()` sab tests share karte hain. Kya problem ho sakti hai?
@options
- Koi problem nahi, ye recommended hai
- Tests ke beech cached data leak hota hai, toh error/loading tests order ke hisaab se pass/fail hote hain
- QueryClient tests mein kaam hi nahi karta
- Sirf memory leak, behaviour same
@answer 2
@explain Shared cache ka matlab doosre test ko pehle ka data mil jaata hai: classic flaky test. Har test ke liye custom render mein naya QueryClient banao (retry: false ke saath).
:::

::: quiz
@q Next.js mein `async function Page()` (async Server Component) ke liye recommended testing approach?
@options
- RTL `render(<Page />)` aur `findBy`
- Shallow render with Enzyme
- Snapshot test of the page
- Logic ko functions mein nikalke unit test, UI ko sync component mein RTL se, aur page ko Playwright e2e se
@answer 4
@explain RTL ka client renderer async components render nahi karta, aur Next.js docs async Server Components ke liye e2e suggest karte hain. Isliye logic aur presentational UI ko alag test karo, aur page ko e2e se.
:::
