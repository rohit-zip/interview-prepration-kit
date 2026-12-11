# Debounce, throttle & event delegation

"Debounce implement karo" frontend rounds ka shayad sabse common machine-coding sawaal hai, aur "event delegation kya hai" sabse common DOM sawaal. Dono ek hi problem se aate hain: browser events bahut tez aur bahut saare aate hain, aur har event pe bhaari kaam (API call, layout, re-render) karna app ko slow kar deta hai. Is chapter mein: problem, ek **fake clock** jisse timers ka behaviour exact print ho sake, debounce step by step (trailing, `this` aur args, leading, `cancel`/`flush`, `maxWait`), throttle ke teen versions aur ek sahi leading + trailing implementation, dono ek hi timeline pe, real-world usage (search box mein stale requests, rAF se scroll/resize, infinite scroll), React mein debounce ke pitfalls, phir DOM events: capture → target → bubble, `addEventListener` options, `target` vs `currentTarget`, `stopPropagation` family, jo events bubble nahi karte, aur event delegation ek poore todo-list example ke saath. Aakhir mein interviewer ke follow-ups aur "kya hoga?" traps. Closures ([js-02](#/topic/js-02)) aur `this` ([js-03](#/topic/js-03)) is chapter ki neev hain.

## Problem: events bahut tez aate hain

| Event | Kitni baar fire hota hai | Har event pe kaam karoge toh | Kya chahiye |
|---|---|---|---|
| `input` (search box) | Har keystroke, 5–10/sec | Har letter pe API call, server pe load, results flicker | User rukne ke baad **ek** call: debounce |
| `resize` | Drag ke dauraan dozens/sec | Har baar layout calculate, jank | Rukne pe ek baar (debounce) ya har frame max ek baar (rAF) |
| `scroll` | Har frame tak (~60/sec ya zyada) | Har baar DOM padhna/likhna, scroll atakta hai | Regular interval pe update: throttle / rAF |
| `mousemove` / drag | Har frame tak | Same | Throttle / rAF |
| Button `click` (submit) | User double-click karta hai | Do orders, do payments | Pehla click lo, baaki ignore: leading debounce ya button disable |

Do tools:

- **Debounce**: "jab tak events aate rahein, ruko; events band hone ke `wait` ms baad ek baar chalao". Burst ka **ek** result.
- **Throttle**: "kitne bhi events aayein, har `wait` ms mein max ek baar chalao". Burst ke dauraan bhi **regular** updates.

Analogy: lift ka darwaza debounce hai (har naya aadmi aane pe timer reset, sab ke aane ke baad band). Machine gun ka fire rate throttle hai (trigger dabaye rakho, phir bhi fixed rate).

## Testing setup: fake clock

Real `setTimeout` ke saath output timing pe depend karta hai. Jest/Vitest ke **fake timers** yahi problem solve karte hain: `setTimeout`, `clearTimeout` aur `Date.now` ko replace karke ek virtual clock chalate hain jo sirf tab aage badhta hai jab test bole. Is chapter ke runnable demos mein wahi idea ek chhote harness se:

```js run
// Fake timers (the idea behind jest.useFakeTimers): virtual time, fully deterministic
let now = 0, seq = 0;
const timers = new Map();                                  // id -> { at, fn }
globalThis.setTimeout = (fn, ms = 0) => { timers.set(++seq, { at: now + ms, fn }); return seq; };
globalThis.clearTimeout = id => { timers.delete(id); };
Date.now = () => now;
function advanceTo(t) {                                    // run every timer due up to t, earliest first
  for (;;) {
    let id = null;
    for (const [k, v] of timers) if (v.at <= t && (id === null || v.at < timers.get(id).at)) id = k;
    if (id === null) break;
    const { at, fn } = timers.get(id);
    timers.delete(id);
    now = at;
    fn();
  }
  now = t;
}

setTimeout(() => console.log(`timer A fired at t=${Date.now()}`), 300);
const b = setTimeout(() => console.log('timer B (cancelled, never prints)'), 200);
setTimeout(() => console.log(`timer C fired at t=${Date.now()}`), 100);
clearTimeout(b);
advanceTo(250);
console.log(`advanced to t=${Date.now()}, pending timers: ${timers.size}`);
advanceTo(1000);
console.log(`advanced to t=${Date.now()}, pending timers: ${timers.size}`);
```

```output
timer C fired at t=100
advanced to t=250, pending timers: 1
timer A fired at t=300
advanced to t=1000, pending timers: 0
```

Convention: agar kisi millisecond pe timer bhi due hai aur naya event bhi aata hai, toh demo mein **pehle due timers chalte hain, phir event**. Aage ke har demo mein yahi harness upar hai (har code block self-contained hai). Interview mein "apna debounce test kaise karoge?" ka jawab bhi yahi hai: fake timers + `advanceTimersByTime`.

## Debounce: trailing version, step by step

### Pehli koshish: har call pe naya timer (galat)

```js run
let now = 0, seq = 0;
const timers = new Map();
globalThis.setTimeout = (fn, ms = 0) => { timers.set(++seq, { at: now + ms, fn }); return seq; };
globalThis.clearTimeout = id => { timers.delete(id); };
function advanceTo(t) {
  for (;;) {
    let id = null;
    for (const [k, v] of timers) if (v.at <= t && (id === null || v.at < timers.get(id).at)) id = k;
    if (id === null) break;
    const { at, fn } = timers.get(id);
    timers.delete(id);
    now = at;
    fn();
  }
  now = t;
}

function search(query) {
  console.log(`  search("${query}") at t=${now}`);
}

// Attempt 1: only delays every call. Nothing is cancelled.
function delayOnly(fn, wait) {
  return (...args) => setTimeout(() => fn(...args), wait);
}

// Attempt 2: the real debounce. Each call cancels the previous timer.
function debounce(fn, wait) {
  let timer = null;                       // lives in the closure, shared by all calls
  return function debounced(...args) {
    clearTimeout(timer);                  // forget the previous pending call
    timer = setTimeout(() => {
      timer = null;
      fn.apply(this, args);               // arrow function: `this` of debounced(), latest args
    }, wait);
  };
}

const typing = [[0, 'r'], [100, 're'], [200, 'rea'], [300, 'reac'], [400, 'react']];
for (const [label, wrap] of [['delayOnly', delayOnly], ['debounce', debounce]]) {
  console.log(label + ':');
  const onInput = wrap(search, 300);
  for (const [t, text] of typing) {
    advanceTo(t);
    onInput(text);
  }
  advanceTo(2000);
}
```

```output
delayOnly:
  search("r") at t=300
  search("re") at t=400
  search("rea") at t=500
  search("reac") at t=600
  search("react") at t=700
debounce:
  search("react") at t=700
```

`delayOnly` ne kuch bachaya nahi: paanch calls, bas 300 ms late. Debounce ki jaan `clearTimeout(timer)` hai: har naya keystroke pichhla pending timer cancel karta hai. Last keystroke (t=400) ke 300 ms baad tak koi naya event nahi aaya, toh sirf `search("react")` t=700 pe chala.

Implementation ke teen hisse jo interviewer dekhta hai:

1. **Closure**: `timer` variable `debounce()` ke scope mein hai, isliye har `debounced()` call wahi timer dekhti hai ([js-02](#/topic/js-02)). Agar `timer` `debounced` ke andar declare karte, toh har call ka apna timer hota aur kuch cancel na hota.
2. **Latest args**: timer callback `args` ko closure se leta hai; har call naya timer banati hai, toh jo chalta hai usme last call ke args hain.
3. **`this`**: `debounced` normal `function` hai, taaki method ki tarah call ho (`obj.onInput(...)`) toh `this = obj` mile. Timer callback **arrow function** hai, isliye woh `debounced` ka `this` use karta hai, aur `fn.apply(this, args)` wahi `this` aage deta hai ([js-03](#/topic/js-03)).

### `this` kyun matter karta hai

```js run
let now = 0, seq = 0;
const timers = new Map();
globalThis.setTimeout = (fn, ms = 0) => { timers.set(++seq, { at: now + ms, fn }); return seq; };
globalThis.clearTimeout = id => { timers.delete(id); };
function advanceTo(t) {
  for (;;) {
    let id = null;
    for (const [k, v] of timers) if (v.at <= t && (id === null || v.at < timers.get(id).at)) id = k;
    if (id === null) break;
    const { at, fn } = timers.get(id);
    timers.delete(id);
    now = at;
    fn();
  }
  now = t;
}

function debounce(fn, wait) {
  let timer = null;
  return function (...args) {
    clearTimeout(timer);
    timer = setTimeout(() => fn.apply(this, args), wait);
  };
}

function debounceArrow(fn, wait) {        // a common mistake: arrow wrapper + plain fn() call
  let timer = null;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), wait);
  };
}

function save(text) {
  console.log(`${this?.name ?? '(wrong this, no name)'} saved "${text}" at t=${now}`);
}

const editor = {
  name: 'editor#1',
  onChange: debounce(save, 500),
  onChangeBroken: debounceArrow(save, 500),
};

editor.onChange('hello');
editor.onChangeBroken('hello');
advanceTo(1000);
```

```output
editor#1 saved "hello" at t=500
(wrong this, no name) saved "hello" at t=500
```

`debounceArrow` mein do galtiyan hain: wrapper arrow hai (uska `this` method call se set nahi hota) aur `fn(...args)` plain call hai. Is sloppy-mode Node script mein plain call ka `this` `globalThis` hai, jiska `name` undefined hai; strict mode ya class methods mein `this` seedha `undefined` hota aur `this.name` crash karta. Isiliye interview mein `fn.apply(this, args)` likhna zaroori hai.

## Debounce options: leading, `cancel`, `flush`, `maxWait`

Trailing debounce burst ke **end** pe chalta hai. Kabhi burst ke **start** pe chahiye: double-click submit mein pehla click turant process ho, baaki ignore. Ye **leading** (ya "immediate") debounce hai. Lodash ka signature: `debounce(fn, wait, { leading, trailing, maxWait })` plus `.cancel()` aur `.flush()`.

```js run
let now = 0, seq = 0;
const timers = new Map();
globalThis.setTimeout = (fn, ms = 0) => { timers.set(++seq, { at: now + ms, fn }); return seq; };
globalThis.clearTimeout = id => { timers.delete(id); };
function advanceTo(t) {
  for (;;) {
    let id = null;
    for (const [k, v] of timers) if (v.at <= t && (id === null || v.at < timers.get(id).at)) id = k;
    if (id === null) break;
    const { at, fn } = timers.get(id);
    timers.delete(id);
    now = at;
    fn();
  }
  now = t;
}

function debounce(fn, wait, { leading = false, trailing = true } = {}) {
  let timer = null;
  let pendingArgs = null, pendingThis = null;      // the call waiting for the trailing edge

  function runPending() {
    const args = pendingArgs, ctx = pendingThis;
    pendingArgs = pendingThis = null;
    fn.apply(ctx, args);
  }

  function debounced(...args) {
    const burstStarting = timer === null;
    clearTimeout(timer);
    if (leading && burstStarting) {
      fn.apply(this, args);                         // leading edge: run now
    } else {
      pendingArgs = args;                           // remember the latest call
      pendingThis = this;
    }
    timer = setTimeout(() => {
      timer = null;
      if (trailing && pendingArgs) runPending();    // trailing edge, only if a call is waiting
      pendingArgs = pendingThis = null;
    }, wait);
  }

  debounced.cancel = () => {                        // drop the pending call, end the burst
    clearTimeout(timer);
    timer = null;
    pendingArgs = pendingThis = null;
  };

  debounced.flush = () => {                         // run the pending call right now
    if (timer === null) return;
    clearTimeout(timer);
    timer = null;
    if (trailing && pendingArgs) runPending();
    pendingArgs = pendingThis = null;
  };

  return debounced;
}

// The same timeline in every demo: a burst at 0..400, a second burst at 1000 and 1100. wait = 300.
const CALLS = [0, 100, 200, 300, 400, 1000, 1100];
function simulate(label, makeWrapped, extra = () => {}) {
  now = 0;
  timers.clear();
  const fired = [];
  const wrapped = makeWrapped(arg => fired.push(`${arg}@${now}`));
  CALLS.forEach((t, i) => {
    advanceTo(t);
    wrapped(`c${i}`);
    extra(wrapped, t);
  });
  advanceTo(5000);
  console.log(label.padEnd(26), fired.join('  ') || '(nothing)');
}

simulate('trailing (default)', f => debounce(f, 300));
simulate('leading only', f => debounce(f, 300, { leading: true, trailing: false }));
simulate('leading + trailing', f => debounce(f, 300, { leading: true, trailing: true }));
simulate('cancel() at t=1100', f => debounce(f, 300), (w, t) => { if (t === 1100) w.cancel(); });
simulate('flush() at t=200', f => debounce(f, 300), (w, t) => { if (t === 200) w.flush(); });
```

```output
trailing (default)         c4@700  c6@1400
leading only               c0@0  c5@1000
leading + trailing         c0@0  c4@700  c5@1000  c6@1400
cancel() at t=1100         c4@700
flush() at t=200           c2@200  c4@700  c6@1400
```

Har line ko timeline se milao (calls `c0`..`c6` at 0, 100, 200, 300, 400, 1000, 1100):

- **trailing**: pehla burst t=400 pe khatam, `c4` t=700 pe. Doosra burst ka last call `c6` (1100) → t=1400.
- **leading only**: burst ka pehla call `c0` turant. Burst ke dauraan har call timer reset karta hai, toh "burst" t=700 tak chala; t=1000 pe naya burst, `c5` turant. `c6` ignore.
- **leading + trailing**: dono edges. Note: agar burst mein sirf ek hi call hoti, toh woh sirf leading pe chalti, trailing pe dobara nahi (`pendingArgs` khaali). Lodash bhi yahi karta hai.
- **cancel()**: `c6` ka pending call drop. Use: component unmount, form reset, route change.
- **flush()**: t=200 pe pending `c2` turant chala, phir naya burst (`c3`, `c4`) normal t=700 pe. Use: page chhodne se pehle pending autosave turant bhej do (`beforeunload`/`visibilitychange` pe).

### `maxWait`: debounce jo kabhi bhookha na rakhe

Trailing debounce ki problem: user lagataar type karta rahe (ya scroll karta rahe), toh `fn` **kabhi** nahi chalta. Autosave mein ye khatarnak hai: 10 minute ki typing, ek bhi save nahi. `maxWait` guarantee deta hai: "burst chal raha ho tab bhi, har `maxWait` ms mein kam se kam ek baar". Idea: ek doosra timer jo burst ki shuruaat se chalta hai aur reset nahi hota.

```js run
let now = 0, seq = 0;
const timers = new Map();
globalThis.setTimeout = (fn, ms = 0) => { timers.set(++seq, { at: now + ms, fn }); return seq; };
globalThis.clearTimeout = id => { timers.delete(id); };
function advanceTo(t) {
  for (;;) {
    let id = null;
    for (const [k, v] of timers) if (v.at <= t && (id === null || v.at < timers.get(id).at)) id = k;
    if (id === null) break;
    const { at, fn } = timers.get(id);
    timers.delete(id);
    now = at;
    fn();
  }
  now = t;
}

function debounceWithMaxWait(fn, wait, maxWait) {
  let timer = null, maxTimer = null, pending = null;
  function run() {
    clearTimeout(timer);
    clearTimeout(maxTimer);
    timer = maxTimer = null;
    const { ctx, args } = pending;
    pending = null;
    fn.apply(ctx, args);
  }
  return function (...args) {
    pending = { ctx: this, args };
    clearTimeout(timer);
    timer = setTimeout(run, wait);                       // the normal debounce timer, reset on every call
    if (maxTimer === null) maxTimer = setTimeout(run, maxWait); // started once per burst, never reset
  };
}

function debounce(fn, wait) {
  let timer = null;
  return function (...args) {
    clearTimeout(timer);
    timer = setTimeout(() => fn.apply(this, args), wait);
  };
}

// A user types without a 300 ms pause for 1.4 s: a keystroke every 100 ms from t=0 to t=1400
for (const [label, make] of [
  ['debounce(300)', f => debounce(f, 300)],
  ['debounce(300, maxWait 500)', f => debounceWithMaxWait(f, 300, 500)],
]) {
  now = 0;
  timers.clear();
  const saves = [];
  const onType = make(text => saves.push(`save(${text})@${now}`));
  for (let t = 0; t <= 1400; t += 100) {
    advanceTo(t);
    onType(`k${t / 100}`);
  }
  advanceTo(5000);
  console.log(label.padEnd(27), saves.join('  '));
}
```

```output
debounce(300)               save(k14)@1700
debounce(300, maxWait 500)  save(k4)@500  save(k9)@1000  save(k14)@1500
```

Plain debounce ne typing ke 1.4 second mein ek bhi save nahi kiya; pehla (aur akela) save typing rukne ke baad t=1700 pe hua. `maxWait` ke saath har 500 ms pe us waqt ka latest text save hua (500, 1000, 1500), aur last keystroke `k14` bhi t=1500 pe save ho gaya, trailing timer (1700) ka wait kiye bina. Lodash mein `throttle` andar se bas `debounce(fn, wait, { leading: true, trailing: true, maxWait: wait })` hai: throttle = "maxWait wala debounce".

## Throttle: teen versions

Throttle ka contract: `fn` do baar `wait` ms se kam gap mein nahi chalega. Implementations kis edge pe chalti hain, usme farak hai.

```js run
let now = 0, seq = 0;
const timers = new Map();
globalThis.setTimeout = (fn, ms = 0) => { timers.set(++seq, { at: now + ms, fn }); return seq; };
globalThis.clearTimeout = id => { timers.delete(id); };
Date.now = () => now;
function advanceTo(t) {
  for (;;) {
    let id = null;
    for (const [k, v] of timers) if (v.at <= t && (id === null || v.at < timers.get(id).at)) id = k;
    if (id === null) break;
    const { at, fn } = timers.get(id);
    timers.delete(id);
    now = at;
    fn();
  }
  now = t;
}

// 1. Timestamp version: leading edge only. Calls inside the window are dropped.
function throttleTimestamp(fn, wait) {
  let last = -Infinity;
  return function (...args) {
    const t = Date.now();
    if (t - last >= wait) {
      last = t;
      fn.apply(this, args);
    }
  };
}

// 2. Timer version: trailing edge only. The first call waits a full window.
function throttleTimer(fn, wait) {
  let timer = null, lastArgs = null, lastThis = null;
  return function (...args) {
    lastArgs = args;
    lastThis = this;
    if (timer !== null) return;
    timer = setTimeout(() => {
      timer = null;
      fn.apply(lastThis, lastArgs);
    }, wait);
  };
}

// 3. Leading + trailing: fire at the start of a window, and once more at its end with the latest
//    args if calls came in meanwhile. Consecutive runs are always >= wait apart.
function throttle(fn, wait, { leading = true, trailing = true } = {}) {
  let timer = null;                               // non-null while a window is open
  let pendingArgs = null, pendingThis = null;

  function windowEnd() {
    if (trailing && pendingArgs) {
      const args = pendingArgs, ctx = pendingThis;
      pendingArgs = pendingThis = null;
      fn.apply(ctx, args);
      timer = setTimeout(windowEnd, wait);        // a trailing run opens a new window
    } else {
      timer = null;                               // quiet: the next call is a leading call again
    }
  }

  function throttled(...args) {
    if (timer === null) {
      if (leading) fn.apply(this, args);
      else { pendingArgs = args; pendingThis = this; }
      timer = setTimeout(windowEnd, wait);
    } else {
      pendingArgs = args;                         // keep only the latest call for the trailing edge
      pendingThis = this;
    }
  }

  throttled.cancel = () => {
    clearTimeout(timer);
    timer = pendingArgs = pendingThis = null;
  };
  return throttled;
}

const CALLS = [0, 100, 200, 300, 400, 1000, 1100];
function simulate(label, makeWrapped) {
  now = 0;
  timers.clear();
  const fired = [];
  const wrapped = makeWrapped(arg => fired.push(`${arg}@${now}`));
  CALLS.forEach((t, i) => {
    advanceTo(t);
    wrapped(`c${i}`);
  });
  advanceTo(5000);
  console.log(label.padEnd(26), fired.join('  '));
}

simulate('timestamp (leading only)', f => throttleTimestamp(f, 300));
simulate('timer (trailing only)', f => throttleTimer(f, 300));
simulate('leading + trailing', f => throttle(f, 300));
simulate('trailing: false', f => throttle(f, 300, { trailing: false }));
simulate('leading: false', f => throttle(f, 300, { leading: false }));
```

```output
timestamp (leading only)   c0@0  c3@300  c5@1000
timer (trailing only)      c2@300  c4@600  c6@1300
leading + trailing         c0@0  c2@300  c4@600  c5@1000  c6@1300
trailing: false            c0@0  c3@300  c5@1000
leading: false             c2@300  c4@600  c6@1300
```

Same calls (`c0`..`c6` at 0, 100, 200, 300, 400, 1000, 1100), wait 300:

- **Timestamp**: `c0`@0, phir `c3`@300 (300 − 0 ≥ 300), phir `c5`@1000. **`c4` (burst ka last value) kabhi nahi chala.** Scroll position ya slider value ke liye ye bug hai: UI last position se pehle wali value pe atak jaata hai.
- **Timer**: pehli call 300 ms late (`c2`@300), aur har window ke end pe latest args. Final value (`c4`, `c6`) milti hai, par response mein delay hai.
- **Leading + trailing**: turant response (`c0`@0) **aur** final value (`c4`@600, `c6`@1300). Har run kam se kam 300 ms ke gap pe. Production mein yahi chahiye; lodash ka default bhi yahi hai.
- `trailing: false` timestamp version jaisa hai, `leading: false` timer version jaisa.

::: interview
"Throttle implement karo" pe sirf timestamp version likh ke ruk gaye, toh follow-up aata hai: "user ne scroll kiya aur ruk gaya, last position update hui?" Nahi hui, kyunki window ke andar ki last call drop ho gayi. Jawab: trailing call ke liye pending args rakho aur window ke end pe chalao, aur trailing run ke baad nayi window kholo taaki do runs ka gap `wait` se kam na ho.
:::

## Debounce vs throttle: ek timeline pe

Upar ke dono demos ka output ek table mein (calls at 0, 100, 200, 300, 400 | 1000, 1100; wait = 300 ms):

| Strategy | Fires (call@time) | Kab use karein |
|---|---|---|
| Debounce, trailing | `c4`@700, `c6`@1400 | Search-as-you-type, form validation, autosave, resize ke baad layout |
| Debounce, leading | `c0`@0, `c5`@1000 | Double-click/double-submit rokna |
| Debounce, leading + trailing | `c0`@0, `c4`@700, `c5`@1000, `c6`@1400 | Turant feedback + final value |
| Throttle, timestamp | `c0`@0, `c3`@300, `c5`@1000 | Rate limiting jahan last value matter nahi (analytics ping) |
| Throttle, timer | `c2`@300, `c4`@600, `c6`@1300 | Batching jahan delay chalega |
| Throttle, leading + trailing | `c0`@0, `c2`@300, `c4`@600, `c5`@1000, `c6`@1300 | Scroll/drag/mousemove progress, live preview |

```mermaid
flowchart LR
    E["events: c0..c4 every 100 ms, then c5, c6"] --> D["debounce 300: waits for silence, one call per burst"]
    E --> T["throttle 300: at most one call per 300 ms, steady during the burst"]
```

Ek line mein: **debounce = "ruko, phir ek baar"; throttle = "regular interval pe, beech mein bhi"**. Burst lamba ho toh debounce burst ke dauraan kuch nahi karta (jab tak `maxWait` na ho), throttle karta rehta hai.

## Real-world usage

### Search box: debounce + stale responses

Debounce calls kam karta hai, par race condition nahi hatata. User ne "java" type kiya, ruk gaya (request 1 gayi), phir "javascript" (request 2). Agar request 1 slow hai aur request 2 fast, toh pehle "javascript" ke results dikhenge, phir **purane "java" ke results unhe overwrite kar denge**. Demo (real timers, 30 ms vs 90 ms latency):

```js run
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const LATENCY = { java: 90, javascript: 30 };       // the older query is slower

async function fakeSearchApi(query, { signal } = {}) {
  signal?.throwIfAborted();
  await new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, LATENCY[query]);
    signal?.addEventListener('abort', () => {
      clearTimeout(timer);
      reject(signal.reason);
    }, { once: true });
  });
  return `${query.length} results for "${query}"`;
}

// 1. Naive: whichever response arrives last wins
function naiveBox() {
  const screen = { text: '' };
  async function onSearch(q) {
    screen.text = await fakeSearchApi(q);
  }
  return { screen, onSearch };
}

// 2. Abort the previous request when a new one starts
function abortingBox() {
  const screen = { text: '' };
  let controller = null;
  async function onSearch(q) {
    controller?.abort();                              // cancel the stale request (network level with fetch)
    controller = new AbortController();
    try {
      screen.text = await fakeSearchApi(q, { signal: controller.signal });
    } catch (e) {
      if (e.name !== 'AbortError') throw e;
      console.log(`  "${q}" aborted`);
    }
  }
  return { screen, onSearch };
}

// 3. No cancel support: tag each request and ignore responses that are not the latest
function latestOnlyBox() {
  const screen = { text: '' };
  let latest = 0;
  async function onSearch(q) {
    const id = ++latest;
    const result = await fakeSearchApi(q);
    if (id !== latest) {
      console.log(`  ignored stale response for "${q}"`);
      return;
    }
    screen.text = result;
  }
  return { screen, onSearch };
}

(async () => {
  for (const [label, make] of [['naive', naiveBox], ['abort previous', abortingBox], ['latest only', latestOnlyBox]]) {
    const box = make();
    console.log(label + ':');
    box.onSearch('java');
    await sleep(10);
    box.onSearch('javascript');                       // the user typed more
    await sleep(150);                                 // both requests are done by now
    console.log(`  screen shows: ${box.screen.text}`);
  }
})();
```

```output
naive:
  screen shows: 4 results for "java"
abort previous:
  "java" aborted
  screen shows: 10 results for "javascript"
latest only:
  ignored stale response for "java"
  screen shows: 10 results for "javascript"
```

Naive box ne user ke last query ("javascript") ki jagah purana result dikhaya. Dono fixes kaam karte hain; **abort behtar hai** kyunki network request aur server ka kaam bhi bachta hai. "Latest only" tab jab API cancel support nahi karti. Browser mein poora search box (debounce + abort + error handling):

```js
function debounce(fn, wait) {
  let timer = null;
  return function (...args) {
    clearTimeout(timer);
    timer = setTimeout(() => fn.apply(this, args), wait);
  };
}

const input = document.querySelector('#search');
const list = document.querySelector('#results');
let controller = null;

async function runSearch(query) {
  controller?.abort();                                    // stale request: cancel it
  if (query.trim().length < 2) {
    list.replaceChildren();
    return;
  }
  controller = new AbortController();
  try {
    const res = await fetch(`/api/search?q=${encodeURIComponent(query)}`, { signal: controller.signal });
    if (!res.ok) throw new Error(`search failed: ${res.status}`);
    const items = await res.json();
    list.replaceChildren(...items.map(item => {
      const li = document.createElement('li');
      li.textContent = item.title;                          // textContent, not innerHTML: no XSS
      return li;
    }));
  } catch (e) {
    if (e.name === 'AbortError') return;                    // expected: a newer query replaced this one
    list.textContent = 'Could not load results';
  }
}

input.addEventListener('input', debounce(event => runSearch(event.target.value), 300));
```

`AbortController` aur async error handling ki detail [js-08](#/topic/js-08) mein hai. Server pe bhi rate limit rakho; client-side debounce sirf achhe clients ko control karta hai.

### Scroll aur resize: `requestAnimationFrame` throttle

Visual updates (sticky header, progress bar, parallax) ke liye time-based throttle se behtar **frame-based** throttle hai: browser har frame paint se pehle `requestAnimationFrame` callbacks chalata hai, toh "har frame mein max ek update" screen ke refresh rate se match karta hai (60 Hz, 120 Hz, jo bhi ho), aur background tab mein khud ruk jaata hai.

```js
function rafThrottle(fn) {
  let frame = null;
  let lastArgs = null;
  return function (...args) {
    lastArgs = args;                                        // always keep the latest event
    if (frame !== null) return;                             // an update is already scheduled
    frame = requestAnimationFrame(() => {
      frame = null;
      fn.apply(this, lastArgs);
    });
  };
}

const bar = document.querySelector('#read-progress');
const onScroll = rafThrottle(() => {
  const max = document.documentElement.scrollHeight - window.innerHeight;
  bar.style.transform = `scaleX(${max > 0 ? window.scrollY / max : 0})`;   // transform: no layout
});

window.addEventListener('scroll', onScroll, { passive: true });           // passive: never blocks scrolling
```

`passive: true` browser ko batata hai ki listener `preventDefault()` nahi karega, toh browser scroll ko listener ka wait kiye bina turant chala sakta hai (mobile pe smooth scrolling). Chrome aur Firefox `window`/`document`/`body` pe `touchstart`/`touchmove`/`wheel` listeners ko default passive maante hain.

### Infinite scroll

Purana tareeka: throttled `scroll` listener + `scrollTop + clientHeight >= scrollHeight - 200` check. Modern tareeka: **`IntersectionObserver`**. List ke end pe ek "sentinel" element rakho; browser khud batata hai jab woh viewport ke paas aaye. Na scroll listener, na throttle, na har scroll pe layout read:

```js
const sentinel = document.querySelector('#load-more-sentinel');
let loading = false;
let nextCursor = 0;

const observer = new IntersectionObserver(async entries => {
  if (!entries[0].isIntersecting || loading || nextCursor === null) return;
  loading = true;                                           // guard: no duplicate page loads
  try {
    const page = await fetch(`/api/feed?cursor=${nextCursor}`).then(r => r.json());
    appendItems(page.items);
    nextCursor = page.nextCursor;
    if (nextCursor === null) observer.disconnect();
  } finally {
    loading = false;
  }
}, { rootMargin: '300px' });                                // start loading 300 px before the end

observer.observe(sentinel);
```

`loading` flag yahan bhi ek tarah ka "leading debounce" hai: ek request chal rahi ho toh doosri mat bhejo. Resize ke liye bhi `ResizeObserver` element-level size changes deta hai, poore window ke `resize` event se behtar.

## React mein debounce

Sabse common bug: component ke andar har render pe naya debounced function banana. Har render naya closure, naya `timer`; toh har keystroke ka apna timer hai aur kuch cancel nahi hota. Debounce kaam hi nahi karta. Hooks ki detail [react-02](#/topic/react-02) aur memoization [react-04](#/topic/react-04) mein:

```js
import { useEffect, useMemo, useRef, useState } from 'react';
import { debounce } from './debounce.js';

// BUG: `debounced` is a brand-new function on every render, each with its own timer
export function useSearchBuggy(search) {
  const [query, setQuery] = useState('');
  const debounced = debounce(search, 300);
  function onChange(event) {
    setQuery(event.target.value);                           // re-render, so a new debounced next time
    debounced(event.target.value);
  }
  return { query, onChange };
}

// FIX: create the debounced function once, always call the latest callback, cancel on unmount
export function useDebouncedCallback(callback, wait) {
  const callbackRef = useRef(callback);
  useEffect(() => {
    callbackRef.current = callback;                         // latest props/state, no stale closure
  });
  const debounced = useMemo(
    () => debounce((...args) => callbackRef.current(...args), wait),
    [wait],
  );
  useEffect(() => () => debounced.cancel(), [debounced]);   // no call after unmount
  return debounced;
}

// Alternative: debounce the VALUE, then fetch in an effect when it changes
export function useDebouncedValue(value, wait) {
  const [debouncedValue, setDebouncedValue] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedValue(value), wait);
    return () => clearTimeout(timer);                       // each change cancels the previous timer
  }, [value, wait]);
  return debouncedValue;
}
```

Teen points:

- `useMemo`/`useRef` se function **ek baar** bano. `useMemo([callback])` dependency mein `callback` daala toh parent ka har naya inline function phir se naya debounced bana dega; isliye ref pattern.
- Unmount pe `cancel()`, warna unmounted component pe state update ya bekaar API call.
- `useDebouncedValue` mein effect ka cleanup hi debounce hai: value badli → pichhla timer clear. Fetching ke liye ise TanStack Query ki query key mein daal sakte ho. React 19.2 ka `useEffectEvent` effects ke andar latest callback padhne ke liye hai; event handlers ya debounced callbacks mein use call karna uska intended use nahi, isliye yahan ref pattern theek hai.

Production mein aksar lodash (`lodash.debounce`/`lodash.throttle` ya `lodash-es`) use hota hai: `_.debounce(fn, wait, { leading, trailing, maxWait })`, `.cancel()`, `.flush()`; `_.throttle(fn, wait, { leading, trailing })`, default dono `true`. Interview mein "lodash use karunga" bolna theek hai, par implement karna aana chahiye.

## DOM events: capture → target → bubble

Jab tum kisi button pe click karte ho, event sirf button pe nahi aata. DOM tree mein event teen phases mein travel karta hai:

1. **Capture phase**: `window` se `document`, phir neeche target ke parent tak. Sirf `capture: true` wale listeners chalte hain.
2. **Target phase**: target element pe. Current DOM spec mein target pe bhi pehle capture listeners, phir non-capture (purane browsers registration order follow karte the).
3. **Bubble phase**: target ke parent se upar `window` tak. Normal listeners (default `capture: false`). Sirf un events ke liye jinka `bubbles` true hai.

```mermaid
flowchart LR
    W["window"] -->|capture| D["document"] -->|capture| C["div#card"] -->|capture| B["button#buy (target)"]
    B -->|bubble| C2["div#card"] -->|bubble| D2["document"] -->|bubble| W2["window"]
```

Node mein DOM nahi hai, aur Node ka built-in `EventTarget` **tree nahi jaanta**: woh sirf ek object pe listeners chalata hai, bubbling ya capture phase nahi. Isliye neeche ek chhota fake DOM hai jo spec ka dispatch algorithm follow karta hai. Ye khud ek achha interview exercise hai ("apna event system with bubbling likho"):

```js run
class FakeEvent {
  constructor(type, { bubbles = true, cancelable = true } = {}) {
    this.type = type;
    this.bubbles = bubbles;
    this.cancelable = cancelable;
    this.target = null;
    this.currentTarget = null;
    this.eventPhase = 0;                                  // 1 capture, 2 at target, 3 bubble
    this.defaultPrevented = false;
    this.stopped = false;
    this.stoppedNow = false;
  }
  stopPropagation() { this.stopped = true; }
  stopImmediatePropagation() { this.stopped = true; this.stoppedNow = true; }
  preventDefault() { if (this.cancelable) this.defaultPrevented = true; }
}

class El {
  constructor(name, dataset = {}) {
    this.name = name;
    this.dataset = dataset;
    this.parent = null;
    this.children = [];
    this.listeners = [];
  }
  append(...kids) {
    for (const kid of kids) { kid.parent = this; this.children.push(kid); }
    return this;
  }
  addEventListener(type, fn, options = {}) {
    const capture = typeof options === 'boolean' ? options : Boolean(options.capture);
    if (this.listeners.some(l => l.type === type && l.fn === fn && l.capture === capture)) return; // no duplicates
    this.listeners.push({ type, fn, capture, once: Boolean(options.once) });
  }
  removeEventListener(type, fn, options = {}) {
    const capture = typeof options === 'boolean' ? options : Boolean(options.capture);
    this.listeners = this.listeners.filter(l => !(l.type === type && l.fn === fn && l.capture === capture));
  }
  dispatchEvent(event) {
    event.target = this;
    const path = [];
    for (let el = this; el; el = el.parent) path.unshift(el);         // root ... target
    const ancestors = path.slice(0, -1);
    const invoke = (el, phase, capture) => {
      if (event.stopped) return;                         // stopPropagation: no further nodes
      event.currentTarget = el;
      event.eventPhase = phase;
      for (const l of [...el.listeners]) {               // a copy: changes during dispatch do not count
        if (l.type !== event.type || l.capture !== capture) continue;
        if (l.once) el.removeEventListener(l.type, l.fn, l.capture);
        l.fn.call(el, event);
        if (event.stoppedNow) return;                    // stopImmediatePropagation: not even this node
      }
    };
    for (const el of ancestors) invoke(el, 1, true);                   // 1. capture, top-down
    invoke(this, 2, true);                                             // 2. target: capture listeners
    invoke(this, 2, false);                                            //    then the others
    if (event.bubbles) for (const el of ancestors.reverse()) invoke(el, 3, false); // 3. bubble, bottom-up
    event.currentTarget = null;
    event.eventPhase = 0;
    return !event.defaultPrevented;                      // like the real dispatchEvent
  }
}

const PHASE = ['none', 'capture', 'target', 'bubble'];
const doc = new El('document');
const card = new El('div#card');
const buy = new El('button#buy');
doc.append(card.append(buy));

for (const el of [doc, card, buy]) {
  el.addEventListener('click', e => console.log(`  ${PHASE[e.eventPhase].padEnd(7)} ${e.currentTarget.name}`), { capture: true });
  el.addEventListener('click', e => console.log(`  ${PHASE[e.eventPhase].padEnd(7)} ${e.currentTarget.name}`));
}

console.log('1) click on button#buy:');
buy.dispatchEvent(new FakeEvent('click'));

console.log('2) card stops propagation in the bubble phase:');
const stopAtCard = e => { e.stopPropagation(); console.log('  (card called stopPropagation)'); };
card.addEventListener('click', stopAtCard);
buy.dispatchEvent(new FakeEvent('click'));
card.removeEventListener('click', stopAtCard);

console.log('3) a non-bubbling event (like focus):');
buy.dispatchEvent(new FakeEvent('click', { bubbles: false }));

console.log('4) preventDefault:');
buy.addEventListener('submit', e => e.preventDefault());
console.log('  dispatchEvent returned', buy.dispatchEvent(new FakeEvent('submit')));
```

```output
1) click on button#buy:
  capture document
  capture div#card
  target  button#buy
  target  button#buy
  bubble  div#card
  bubble  document
2) card stops propagation in the bubble phase:
  capture document
  capture div#card
  target  button#buy
  target  button#buy
  bubble  div#card
  (card called stopPropagation)
3) a non-bubbling event (like focus):
  capture document
  capture div#card
  target  button#buy
  target  button#buy
4) preventDefault:
  dispatchEvent returned false
```

Output padho:

1. Capture neeche aata hai (document → card), target pe pehle capture phir normal listener, phir bubble upar (card → document). `eventPhase` target pe dono listeners ke liye 2 hai.
2. Card pe ek naya bubble listener (`stopAtCard`) add hua jo `stopPropagation()` karta hai. Card ka purana bubble listener pehle register hua tha, toh woh pehle chala ("bubble div#card"), phir `stopAtCard`. Uske baad event document tak nahi gaya. Same element ke baaki listeners stop ke baad bhi chalte (Trap 3).
3. `bubbles: false`: capture phase aur target phase **phir bhi** chale; sirf bubble phase skip hua. Isi wajah se non-bubbling events ko ancestor pe capture listener se pakad sakte ho.
4. `preventDefault()` propagation nahi rokta; woh browser ka default action (form submit, link navigation, checkbox toggle) rokta hai. `dispatchEvent` cancelled event pe `false` return karta hai.

## `addEventListener` options

```js
element.addEventListener('click', handler, {
  capture: false,   // true: run in the capture phase
  once: true,       // remove the listener automatically after the first call
  passive: true,    // promise: this listener never calls preventDefault (scroll/touch performance)
  signal,           // AbortSignal: abort() removes the listener
});
element.addEventListener('click', handler, true);   // old form: third argument = capture
```

Inme se `once`, `signal` aur `capture` matching Node ke `EventTarget` mein bhi same kaam karte hain, toh woh real API pe chala ke dekh sakte hain:

```js run
const button = new EventTarget();                    // Node's built-in EventTarget: no tree, no bubbling
const log = label => () => console.log('  ' + label);

console.log('once:');
button.addEventListener('click', log('once listener ran'), { once: true });
button.dispatchEvent(new Event('click'));
button.dispatchEvent(new Event('click'));            // already removed

console.log('signal (remove many listeners with one abort):');
const controller = new AbortController();
button.addEventListener('hover', log('hover listener'), { signal: controller.signal });
button.addEventListener('press', log('press listener'), { signal: controller.signal });
button.dispatchEvent(new Event('hover'));
button.dispatchEvent(new Event('press'));
controller.abort();                                  // e.g. a component unmounted
button.dispatchEvent(new Event('hover'));
button.dispatchEvent(new Event('press'));
console.log('  (nothing ran after abort)');

console.log('remove needs the same function AND the same capture flag:');
function onTap() { console.log('  onTap ran'); }
button.addEventListener('tap', onTap, { capture: true });
button.removeEventListener('tap', onTap);            // capture flag differs: not removed
button.dispatchEvent(new Event('tap'));
button.removeEventListener('tap', onTap, { capture: true });
button.dispatchEvent(new Event('tap'));
console.log('  (removed now)');

console.log('same function added twice is registered once:');
function onKey() { console.log('  onKey ran'); }
button.addEventListener('key', onKey);
button.addEventListener('key', onKey);
button.dispatchEvent(new Event('key'));

console.log('stopImmediatePropagation:');
button.addEventListener('pay', e => { console.log('  first pay listener'); e.stopImmediatePropagation(); });
button.addEventListener('pay', log('second pay listener'));
button.dispatchEvent(new Event('pay'));
```

```output
once:
  once listener ran
signal (remove many listeners with one abort):
  hover listener
  press listener
  (nothing ran after abort)
remove needs the same function AND the same capture flag:
  onTap ran
  (removed now)
same function added twice is registered once:
  onKey ran
stopImmediatePropagation:
  first pay listener
```

- **`signal`** cleanup ka sabse saaf tareeka hai: ek component/widget ke saare listeners ek controller se jodo, aur unmount pe ek `abort()`. Har listener ka reference sambhaal ke `removeEventListener` karne ki zaroorat nahi.
- **`removeEventListener`** tabhi hataata hai jab type, **same function reference** aur **same capture flag** match karein. Inline arrow (`addEventListener('click', () => ...)`) ko kabhi remove nahi kar sakte, kyunki remove ke time naya arrow alag object hai.
- **`passive`**: browser mein passive listener ke andar `preventDefault()` ignore hota hai (console warning ke saath). Node ka `EventTarget` ye enforce nahi karta, isliye uska demo yahan nahi hai.

## `target` vs `currentTarget`, aur `stopPropagation` family

| Property/method | Matlab |
|---|---|
| `event.target` | Jis element pe event **shuru** hua (sabse andar wala, jaise button ke andar ka `<svg>`/`<span>`). Poori dispatch mein same rehta hai |
| `event.currentTarget` | Jis element ka listener **abhi** chal raha hai (jispe `addEventListener` kiya). Normal function listener mein `this` bhi yahi hai. Dispatch ke baad `null` ho jaata hai |
| `stopPropagation()` | Aage ke **elements** tak event nahi jaayega. Current element ke baaki listeners phir bhi chalenge |
| `stopImmediatePropagation()` | Aage ke elements **aur** current element ke baaki listeners, dono band |
| `preventDefault()` | Browser ka default action rokta hai (navigation, submit, checkbox toggle, scroll). Propagation pe koi asar nahi |
| `return false` | `addEventListener` handler mein kuch nahi karta. Sirf inline `onclick="..."` / `el.onclick` property handlers mein ye `preventDefault` jaisa hai (aur jQuery mein dono) |

::: warn
`stopPropagation()` shauk se mat lagao. Ek component ne click bubbling rok di toh document pe lage "click outside to close dropdown" handlers, analytics, aur event delegation sab chupchaap toot jaate hain. Pehle socho: kya `event.target` check se kaam ho sakta hai?
:::

Debugging tip: `event.currentTarget` ko `setTimeout` ya `await` ke baad padhoge toh `null` milega (dispatch khatam ho chuka). Zaroorat ho toh pehle variable mein le lo.

## Events jo bubble nahi karte

| Bubble nahi karta | Bubbling alternative |
|---|---|
| `focus`, `blur` | `focusin`, `focusout` |
| `mouseenter`, `mouseleave` | `mouseover`, `mouseout` (par ye child elements pe bhi fire hote hain) |
| `load`, `error` (image/script pe), `unload` | Capture listener on ancestor, ya element pe seedha listener |
| `scroll` (element pe) | Capture listener; document scroll `window`/`document` pe sunte hain |
| Media events (`play`, `pause`, ...) | Capture listener |

Do tareeke: bubbling twin use karo (`focusin` se poore form ka "kaunsa field focused hai" ek listener se), ya ancestor pe `capture: true` lagao, kyunki capture phase non-bubbling events ke liye bhi hota hai (fake DOM demo ka case 3). `mouseenter` har element ke liye alag fire hota hai aur children ke andar-bahar jaane pe dobara fire nahi hota, isliye hover effects ke liye woh `mouseover` se aasaan hai, par delegation ke kaam ka nahi.

## Event delegation

Idea: har child pe listener lagane ki jagah **ek listener parent pe** lagao. Event bubble hoke parent tak aata hai, aur `event.target` se pata chalta hai ki kahan click hua. `closest('[data-action]')` target se upar chalke pehla matching ancestor deta hai, toh button ke andar ke icon pe click bhi button tak resolve ho jaata hai.

Fayde:

- **Dynamic children** automatically kaam karte hain: jo items listener lagane ke baad add hue, unke liye bhi.
- **Kam listeners, kam memory**: 1,000 rows pe 3,000 listeners ki jagah 1.
- **Cleanup aasaan**: rows hatao toh unke listeners ka leak ka sawaal hi nahi.

Fake DOM pe runnable demo (sirf `[data-x]` selector support karne wala chhota `closest` ke saath):

```js run
class FakeEvent {
  constructor(type) {
    this.type = type;
    this.target = null;
    this.currentTarget = null;
    this.stopped = false;
  }
  stopPropagation() { this.stopped = true; }
}

class El {
  constructor(name, dataset = {}) {
    this.name = name;
    this.dataset = dataset;
    this.parent = null;
    this.children = [];
    this.listeners = [];
  }
  append(...kids) {
    for (const kid of kids) { kid.parent = this; this.children.push(kid); }
    return this;
  }
  remove() {
    this.parent.children = this.parent.children.filter(c => c !== this);
    this.parent = null;
  }
  addEventListener(type, fn) { this.listeners.push({ type, fn }); }
  closest(selector) {                                     // supports only "[data-key]"
    const key = selector.match(/^\[data-([a-z]+)\]$/)[1];
    for (let el = this; el; el = el.parent) if (key in el.dataset) return el;
    return null;
  }
  contains(other) {
    for (let el = other; el; el = el.parent) if (el === this) return true;
    return false;
  }
  click() {                                               // bubble phase only, enough for delegation
    const event = new FakeEvent('click');
    event.target = this;
    for (let el = this; el && !event.stopped; el = el.parent) {
      event.currentTarget = el;
      for (const l of el.listeners) if (l.type === 'click') l.fn.call(el, event);
    }
  }
}

const page = new El('body');
const list = new El('ul#todos');
page.append(list);

// ONE listener for every current and future row
let listenerCount = 0;
list.addEventListener('click', event => {
  const button = event.target.closest('[data-action]');
  if (!button || !list.contains(button)) return;          // a click outside any action, or outside the list
  const row = button.closest('[data-id]');
  console.log(`  ${button.dataset.action} todo ${row.dataset.id}` +
    ` (target: ${event.target.name}, currentTarget: ${event.currentTarget.name})`);
  if (button.dataset.action === 'delete') row.remove();
});
listenerCount++;

function addTodo(id) {
  const icon = new El('svg.trash-icon');
  const del = new El('button.delete', { action: 'delete' }).append(icon);
  const done = new El('button.done', { action: 'toggle' });
  const text = new El('span.text');
  const row = new El(`li#todo-${id}`, { id }).append(done, text, del);
  list.append(row);
  return { row, icon, done, text };
}

const a = addTodo('1');
console.log('click the icon inside the delete button of todo 1:');
a.icon.click();
console.log('click the plain text of a row (no data-action):');
const b = addTodo('2');                                   // added AFTER the listener was attached
b.text.click();
console.log('  (ignored)');
console.log('click toggle on todo 2:');
b.done.click();
console.log(`rows left: ${list.children.map(r => r.name).join(', ')}; listeners on the list: ${listenerCount}`);
```

```output
click the icon inside the delete button of todo 1:
  delete todo 1 (target: svg.trash-icon, currentTarget: ul#todos)
click the plain text of a row (no data-action):
  (ignored)
click toggle on todo 2:
  toggle todo 2 (target: button.done, currentTarget: ul#todos)
rows left: li#todo-2; listeners on the list: 1
```

`event.target` sabse andar ka element hai (icon), `currentTarget` list. `closest` ne icon se upar jaake button dhoondha. Todo 2 listener lagane ke **baad** add hua, phir bhi kaam kiya. Text pe click ka koi `data-action` ancestor nahi tha, toh ignore.

Browser mein poora todo list (add, toggle, delete, inline edit) ek hi click listener aur ek keydown listener ke saath:

```js
const list = document.querySelector('#todos');
const form = document.querySelector('#new-todo');
let nextId = 1;

function renderTodo(text) {
  const li = document.createElement('li');
  li.dataset.id = String(nextId++);
  li.innerHTML = `
    <input type="checkbox" data-action="toggle" aria-label="Done">
    <span class="text" data-action="edit"></span>
    <button type="button" data-action="delete" aria-label="Delete">
      <svg aria-hidden="true" width="16" height="16"><use href="#icon-trash"></use></svg>
    </button>`;
  li.querySelector('.text').textContent = text;          // user text via textContent: no XSS
  return li;
}

form.addEventListener('submit', event => {
  event.preventDefault();                                 // no page reload
  const input = form.elements.namedItem('title');
  const text = input.value.trim();
  if (!text) return;
  list.append(renderTodo(text));                          // no listener needed on the new row
  input.value = '';
});

// One click listener handles toggle, edit and delete for every row, present and future
list.addEventListener('click', event => {
  const control = event.target.closest('[data-action]');
  if (!control || !list.contains(control)) return;
  const row = control.closest('li[data-id]');
  switch (control.dataset.action) {
    case 'toggle':
      row.classList.toggle('done', control.checked);
      break;
    case 'delete':
      row.remove();
      break;
    case 'edit':
      control.contentEditable = 'true';
      control.focus();
      break;
  }
});

// Enter finishes editing; keydown bubbles, so delegation works here too
list.addEventListener('keydown', event => {
  if (event.key === 'Enter' && event.target.matches('.text[contenteditable="true"]')) {
    event.preventDefault();
    event.target.contentEditable = 'false';
  }
});

// focusout bubbles (blur does not), so one listener also ends editing when focus leaves
list.addEventListener('focusout', event => {
  if (event.target.matches('.text[contenteditable="true"]')) event.target.contentEditable = 'false';
});
```

Delegation ke saath dhyaan rakhne wali baatein:

- `event.target` text node nahi hota click mein, par SVG ke andar ka `<use>`/`<path>` ho sakta hai. Isliye `target === button` check mat karo, `closest` use karo.
- `list.contains(control)` check: nested lists ya list ke bahar ke ancestor pe bhi `data-action` ho sakta hai.
- Jo events bubble nahi karte (`focus`, `blur`, `mouseenter`) unke liye bubbling twin ya capture listener.
- Kisi child ne `stopPropagation()` kiya toh delegation wala listener event dekhega hi nahi.
- Bahut high-frequency events (`mousemove`) ko root pe delegate karne se har move pe `closest` chalta hai; wahan specific element pe listener (aur throttle) behtar.
- React khud delegation use karta hai: React 17 se events root container pe attach hote hain (pehle `document` pe), aur tumhare `onClick` props wahan se dispatch hote hain. Isliye React mein har row pe `onClick` likhna performance problem nahi hai.

::: interview
"Event delegation kya hai aur kyun?" ka crisp jawab: "Bubbling ka fayda uthake ek listener parent pe lagate hain aur `event.target.closest(selector)` se decide karte hain kis child ne trigger kiya. Isse dynamically add hue children bhi handle hote hain, listeners aur memory kam hoti hai, aur cleanup aasaan hai. Limitations: non-bubbling events (`focus`/`blur` ke liye `focusin`/`focusout` ya capture), aur beech mein koi `stopPropagation` kare toh toot jaata hai."
:::

## Interview follow-ups: "debounce implement karo" ke baad

Basic trailing debounce likhne ke baad interviewer aksar ye poochta hai. Har ek ka short jawab:

| Follow-up | Jawab |
|---|---|
| "Leading/immediate option do" | Burst ke pehle call pe (`timer === null`) turant chalao; trailing tabhi jab burst mein aur calls aayi hon |
| "Cancel kaise karoge?" | `debounced.cancel = () => { clearTimeout(timer); timer = null; pending = null; }` |
| "Pending call turant chalao (flush)" | Timer clear karo, pending args ke saath `fn` abhi chalao. Use: page unload pe autosave |
| "User lagataar type kare toh?" | `maxWait`: burst start pe doosra timer jo reset nahi hota |
| "Return value?" | Sync debounce ka return value bekaar hai (call abhi hui hi nahi). Promise return karo jo burst ke result se resolve ho (neeche) |
| "Har document ka alag autosave" | Key ke hisaab se `Map<key, debounced>`; ek doc ki typing doosre ka save cancel na kare |
| "Ise test kaise karoge?" | Fake timers (`vi.useFakeTimers()` / `jest.useFakeTimers()`), `advanceTimersByTime`, aur assert kitni baar aur kis args ke saath call hua |
| "`this` aur args?" | Wrapper normal `function`, timer mein arrow, `fn.apply(this, args)` |

Promise-returning debounce (burst ke saare callers ko ek hi result milta hai), fake clock ke saath:

```js run
let now = 0, seq = 0;
const timers = new Map();
globalThis.setTimeout = (fn, ms = 0) => { timers.set(++seq, { at: now + ms, fn }); return seq; };
globalThis.clearTimeout = id => { timers.delete(id); };
function advanceTo(t) {
  for (;;) {
    let id = null;
    for (const [k, v] of timers) if (v.at <= t && (id === null || v.at < timers.get(id).at)) id = k;
    if (id === null) break;
    const { at, fn } = timers.get(id);
    timers.delete(id);
    now = at;
    fn();
  }
  now = t;
}

function debounceAsync(fn, wait) {
  let timer = null;
  let waiters = [];                                       // everyone who called during this burst
  return function (...args) {
    clearTimeout(timer);
    return new Promise((resolve, reject) => {
      waiters.push({ resolve, reject });
      timer = setTimeout(async () => {
        const batch = waiters;
        waiters = [];
        timer = null;
        try {
          const value = await fn.apply(this, args);       // runs once, with the latest args
          batch.forEach(w => w.resolve(value));
        } catch (e) {
          batch.forEach(w => w.reject(e));
        }
      }, wait);
    });
  };
}

let apiCalls = 0;
const validateUsername = debounceAsync(async name => {
  apiCalls++;
  return name.length >= 4 ? `"${name}" is available` : `"${name}" is too short`;
}, 300);

const typed = [[0, 'ash'], [100, 'asha'], [200, 'asha_k']];
const promises = typed.map(([t, name]) => {
  advanceTo(t);
  return validateUsername(name).then(msg => console.log(`call made at t=${t} for "${name}" got: ${msg}`));
});
advanceTo(1000);
Promise.all(promises).then(() => console.log(`API calls: ${apiCalls}`));
```

```output
call made at t=0 for "ash" got: "asha_k" is available
call made at t=100 for "asha" got: "asha_k" is available
call made at t=200 for "asha_k" got: "asha_k" is available
API calls: 1
```

Teeno callers ko last value (`asha_k`) ka result mila, aur API sirf ek baar call hui. Agar tum chahte ho ki purane callers reject hon (taaki UI unhe ignore kare), toh pichhle waiters ko `AbortError` se reject kar sakte ho; ye design choice interviewer ke saath discuss karo.

## Interview traps: "kya hoga?"

Pehle khud socho, phir answer padho. Timer wale traps fake clock pe chale hain, isliye output exact hai.

### Trap 1: debounce har baar naya

```js run
let now = 0, seq = 0;
const timers = new Map();
globalThis.setTimeout = (fn, ms = 0) => { timers.set(++seq, { at: now + ms, fn }); return seq; };
globalThis.clearTimeout = id => { timers.delete(id); };
function advanceTo(t) {
  for (;;) {
    let id = null;
    for (const [k, v] of timers) if (v.at <= t && (id === null || v.at < timers.get(id).at)) id = k;
    if (id === null) break;
    const { at, fn } = timers.get(id);
    timers.delete(id);
    now = at;
    fn();
  }
  now = t;
}

function debounce(fn, wait) {
  let timer = null;
  return function (...args) {
    clearTimeout(timer);
    timer = setTimeout(() => fn.apply(this, args), wait);
  };
}

const search = q => console.log(`search("${q}") at t=${now}`);
function onInput(text) {
  debounce(search, 300)(text);              // looks right, is it?
}

for (const [t, text] of [[0, 'n'], [100, 'ne'], [200, 'nex']]) {
  advanceTo(t);
  onInput(text);
}
advanceTo(1000);
```

**Answer:**

```output
search("n") at t=300
search("ne") at t=400
search("nex") at t=500
```

Har `onInput` call naya `debounce(...)` banata hai, naye closure aur naye `timer` ke saath. Koi kisi ka timer cancel nahi karta: teen searches, bas 300 ms late. React ke "debounce inside component body" bug ka yahi root cause hai. Debounced function **ek baar** banao aur wahi reuse karo.

### Trap 2: throttled scroll ki last value

```js run
let now = 0, seq = 0;
const timers = new Map();
globalThis.setTimeout = (fn, ms = 0) => { timers.set(++seq, { at: now + ms, fn }); return seq; };
Date.now = () => now;
function advanceTo(t) {
  for (;;) {
    let id = null;
    for (const [k, v] of timers) if (v.at <= t && (id === null || v.at < timers.get(id).at)) id = k;
    if (id === null) break;
    const { at, fn } = timers.get(id);
    timers.delete(id);
    now = at;
    fn();
  }
  now = t;
}

function throttle(fn, wait) {
  let last = -Infinity;
  return function (...args) {
    if (Date.now() - last >= wait) {
      last = Date.now();
      fn.apply(this, args);
    }
  };
}

let shownScrollY = 0;
const onScroll = throttle(y => { shownScrollY = y; }, 100);
for (let t = 0; t <= 250; t += 50) {        // scroll events at 0, 50, ..., 250 with y = t * 2
  advanceTo(t);
  onScroll(t * 2);
}
advanceTo(2000);                             // the user stopped scrolling long ago
console.log('real scrollY = 500, shown =', shownScrollY);
```

**Answer:**

```output
real scrollY = 500, shown = 400
```

Timestamp throttle ne 0, 100, 200 pe chalaya (y = 0, 200, 400), aur t=250 wala last event (y = 500) window ke andar tha, toh drop ho gaya. User ruk gaya, par UI 400 pe atka. Fix: leading + trailing throttle (trailing call last value deta hai), ya rAF throttle jo hamesha `lastArgs` use karta hai.

### Trap 3: propagation order with `stopPropagation`

Neeche wahi fake DOM hai (compact), kyunki Node ke `EventTarget` mein bubbling nahi hai.

```js run
function dispatch(target, type) {
  const path = [];
  for (let el = target; el; el = el.parent) path.unshift(el);
  const event = { type, target, stopped: false, stopPropagation() { this.stopped = true; } };
  const run = (el, capture) => {
    if (event.stopped) return;
    for (const l of el.listeners) if (l.capture === capture) l.fn(event, el);
  };
  for (const el of path.slice(0, -1)) run(el, true);
  run(target, true);
  run(target, false);
  for (const el of path.slice(0, -1).reverse()) run(el, false);
}
const node = (name, parent = null) => ({ name, parent, listeners: [] });
const on = (el, fn, capture = false) => el.listeners.push({ fn, capture });

const outer = node('outer');
const inner = node('inner', outer);
const btn = node('btn', inner);

on(outer, () => console.log('outer capture'), true);
on(outer, () => console.log('outer bubble'));
on(inner, () => console.log('inner capture'), true);
on(inner, e => { console.log('inner bubble 1'); e.stopPropagation(); });
on(inner, () => console.log('inner bubble 2'));
on(btn, () => console.log('btn listener'));
dispatch(btn, 'click');
```

**Answer:**

```output
outer capture
inner capture
btn listener
inner bubble 1
inner bubble 2
```

Capture pehle upar se neeche (outer, inner), phir target, phir bubble. `stopPropagation` ne `outer bubble` roka, par `inner bubble 2` **chala**, kyunki stop sirf aage ke elements ko rokta hai, current element ke baaki listeners ko nahi. `stopImmediatePropagation` hota toh `inner bubble 2` bhi nahi chalta.

### Trap 4: `removeEventListener` jo kuch remove nahi karta

```js run
const button = new EventTarget();
let count = 0;

button.addEventListener('click', () => count++);
button.removeEventListener('click', () => count++);

const handler = { handleEvent() { count += 10; } };     // an object with handleEvent also works
button.addEventListener('click', handler, true);
button.removeEventListener('click', handler, false);

button.dispatchEvent(new Event('click'));
console.log('count =', count);
```

**Answer:**

```output
count = 11
```

Dono removes fail hue. Pehla: remove mein naya arrow function hai, register kiya hua alag object tha. Doosra: capture flag alag hai (`true` vs `false`), toh browser use alag listener maanta hai. Isliye 1 + 10 = 11. (Bonus: `handleEvent` method wala object bhi listener ban sakta hai.) Fix: function ko variable mein rakho aur same options ke saath remove karo, ya better, `signal` option + `AbortController`.

### Trap 5: `event.currentTarget` baad mein

```js run
const button = new EventTarget();
button.addEventListener('click', event => {
  console.log('sync    :', event.currentTarget === button);
  setTimeout(() => console.log('later   :', event.currentTarget));
  Promise.resolve().then(() => console.log('microtask:', event.currentTarget === button ? 'button' : event.currentTarget));
});
button.dispatchEvent(new Event('click'));
console.log('dispatch done');
```

**Answer:**

```output
sync    : true
dispatch done
microtask: null
later   : null
```

`currentTarget` sirf listener ke **synchronous** execution ke dauraan set hota hai. Dispatch khatam hote hi woh `null` ho jaata hai, toh `setTimeout`/`await` ke baad padhoge toh `null`. Yahan microtask bhi `null` dekhta hai: script ka `dispatchEvent` call sync tha, aur microtasks poori script ke baad chale. Browser mein jab user click karta hai, toh har listener ke baad microtasks chalte hain (callback stack khaali hota hai), toh wahan microtask mein value alag dikh sakti hai. Safe rule: async kaam se pehle `const el = event.currentTarget;` le lo.

### Trap 6: leading debounce aur double submit

```js run
let now = 0, seq = 0;
const timers = new Map();
globalThis.setTimeout = (fn, ms = 0) => { timers.set(++seq, { at: now + ms, fn }); return seq; };
globalThis.clearTimeout = id => { timers.delete(id); };
function advanceTo(t) {
  for (;;) {
    let id = null;
    for (const [k, v] of timers) if (v.at <= t && (id === null || v.at < timers.get(id).at)) id = k;
    if (id === null) break;
    const { at, fn } = timers.get(id);
    timers.delete(id);
    now = at;
    fn();
  }
  now = t;
}

function debounceLeading(fn, wait) {
  let timer = null;
  return function (...args) {
    if (timer === null) fn.apply(this, args);
    clearTimeout(timer);
    timer = setTimeout(() => { timer = null; }, wait);
  };
}

const placeOrder = debounceLeading(id => console.log(`order placed (click ${id}) at t=${now}`), 1000);
for (const [t, id] of [[0, 1], [150, 2], [900, 3], [1800, 4], [3000, 5]]) {
  advanceTo(t);
  placeOrder(id);
}
advanceTo(5000);
```

**Answer:**

```output
order placed (click 1) at t=0
order placed (click 5) at t=3000
```

Click 1 turant. Click 2 (150) aur 3 (900) burst mein the, aur har click ne timer reset kiya, toh "quiet" tab hua jab 900 + 1000 = 1900 tak koi click nahi aaya. Click 4 (1800) bhi isi burst mein aa gaya (1900 se pehle) aur timer 2800 tak badh gaya. Click 5 (3000) naya burst. Matlab bechain user baar baar click karta rahe toh window aage khisakti rehti hai. Payments ke liye time-based debounce kaafi nahi: button ko request ke dauraan **disable** karo aur server pe **idempotency key** lagao.

::: card
@q Debounce aur throttle mein kya farak hai?
@a Debounce: events aate rahein toh wait karo; `wait` ms ki khamoshi ke baad ek baar chalao (burst ka ek result). Throttle: kitne bhi events aayein, har `wait` ms mein max ek baar chalao (burst ke dauraan bhi regular updates). Search/autosave/validation → debounce; scroll/drag/mousemove progress → throttle (ya rAF).
:::

::: card
@q Basic debounce implement karo aur har line explain karo.
@a `function debounce(fn, wait) { let timer = null; return function (...args) { clearTimeout(timer); timer = setTimeout(() => fn.apply(this, args), wait); }; }`. `timer` closure mein, toh saari calls ek hi timer share karti hain. `clearTimeout` pichhla pending call cancel karta hai. Wrapper normal function taaki method call ka `this` mile; timer mein arrow taaki wahi `this` aur latest `args` `apply` se aage jaayein.
:::

::: card
@q Debounce mein `this` aur arguments kaise preserve karte hain?
@a Returned wrapper normal `function` ho (arrow nahi), taaki `obj.handler()` jaisi call mein `this = obj` mile. `...args` se saare arguments lo. Timer callback arrow ho, jo wrapper ka `this` lexically use kare, aur `fn.apply(this, args)` se call. Arrow wrapper ya `fn(...args)` likha toh `this` kho jaata hai.
:::

::: card
@q Leading (immediate) debounce kya hai aur kab use karte hain?
@a Burst ke pehle call pe turant chalao, phir jab tak calls aati rahein (aur `wait` ki khamoshi na ho) ignore. Use: double-click/double-submit rokna, "pehla action turant feel ho". `leading + trailing` dono ho toh burst ke start aur end dono pe; burst mein ek hi call ho toh sirf ek baar.
:::

::: card
@q `cancel()` aur `flush()` kya karte hain?
@a `cancel()`: pending timer clear aur pending args drop; kuch nahi chalega. Use: unmount, route change, form reset. `flush()`: pending call abhi turant chalao aur timer clear. Use: page chhodne se pehle pending autosave bhejna. Lodash ke debounce/throttle dono deta hai.
:::

::: card
@q `maxWait` kyun chahiye?
@a Trailing debounce mein events kabhi na rukein (lagataar typing/scroll) toh function kabhi nahi chalta. `maxWait` guarantee deta hai ki burst ke dauraan bhi har `maxWait` ms mein kam se kam ek baar chale: ek doosra timer jo burst start pe lagta hai aur reset nahi hota. Lodash mein throttle = debounce with `maxWait = wait`, leading + trailing.
:::

::: card
@q Throttle ke timestamp aur timer versions mein farak?
@a Timestamp: `if (now - last >= wait)` toh turant chalao; leading edge, par window ke andar ki last call drop hoti hai (final scroll position miss). Timer: pehli call pe `setTimeout(wait)` aur latest args window ke end pe; final value milti hai par pehla response `wait` late. Production mein leading + trailing: turant response bhi aur last value bhi.
:::

::: card
@q Leading + trailing throttle sahi kaise likhoge?
@a Window based: window band ho toh call turant chalao (leading) aur `wait` ka timer kholo. Window khuli ho toh sirf latest args/this yaad rakho. Timer pe: pending ho toh use chalao aur nayi window kholo (taaki do runs ka gap `wait` se kam na ho), warna window band. Options `leading: false` / `trailing: false` usi structure mein.
:::

::: card
@q Scroll/resize handlers ke liye `requestAnimationFrame` throttle kyun?
@a rAF callbacks har frame paint se pehle chalte hain, toh "har frame max ek update" display refresh rate se match karta hai (60/120 Hz), aur hidden tab mein ruk jaata hai. Time-based throttle ya toh frames miss karta hai ya bekaar kaam. Latest event args rakho, ek frame schedule karo, frame mein DOM update. Saath mein `{ passive: true }` listener.
:::

::: card
@q Search-as-you-type mein debounce ke alawa kya chahiye?
@a Stale responses ka handling: purani slow request naye results ko overwrite kar sakti hai. Fix: naye query pe pichhli request `AbortController` se abort (network bhi bachta hai), ya request id rakh ke sirf latest response render karo. Saath mein min length, `encodeURIComponent`, error state, `textContent` (XSS se bachne ke liye), aur server-side rate limit.
:::

::: card
@q React mein debounce ka common bug kya hai?
@a Component body mein `const d = debounce(fn, 300)` likhna: har render naya function aur naya timer, toh kuch cancel nahi hota aur debounce kaam nahi karta. Fix: `useMemo`/`useRef` se ek baar banao, latest callback ref mein rakho (stale closure se bachne ke liye), aur unmount pe `cancel()`. Ya value debounce karo: effect mein `setTimeout` + cleanup mein `clearTimeout`.
:::

::: card
@q DOM event propagation ke phases kya hain?
@a Capture: `window` se target ke parent tak, sirf `capture: true` listeners. Target: target element pe (current spec mein pehle capture listeners, phir baaki). Bubble: target ke parent se `window` tak, normal listeners, sirf `bubbles: true` events ke liye. Non-bubbling events mein bhi capture aur target phase hote hain.
:::

::: card
@q `event.target` aur `event.currentTarget` mein farak?
@a `target`: jahan event shuru hua (sabse andar wala element, jaise button ke andar ka icon); poori dispatch mein same. `currentTarget`: jis element ka listener abhi chal raha hai (jispe `addEventListener` kiya), normal function listener mein `this` bhi wahi. Dispatch ke baad `currentTarget` `null` ho jaata hai, isliye async kaam se pehle variable mein lo.
:::

::: card
@q `stopPropagation`, `stopImmediatePropagation` aur `preventDefault` mein farak?
@a `stopPropagation`: event aage ke elements tak nahi jaata, current element ke baaki listeners chalte hain. `stopImmediatePropagation`: current element ke baaki listeners bhi nahi. `preventDefault`: browser ka default action (submit, navigation, checkbox toggle, scroll) rokta hai, propagation pe koi asar nahi; `dispatchEvent` cancelled event pe false deta hai. `addEventListener` handler mein `return false` kuch nahi karta.
:::

::: card
@q `addEventListener` ke options `once`, `passive`, `signal`, `capture` kya karte hain?
@a `capture`: capture phase mein chalao. `once`: pehli call ke baad listener khud hat jaata hai. `passive`: promise ki `preventDefault` nahi karoge, toh browser scroll/touch ko wait kiye bina chala sakta hai (andar `preventDefault` ignore hota hai). `signal`: `AbortSignal` ke `abort()` pe listener hat jaata hai; ek controller se poore component ke listeners saaf.
:::

::: card
@q `removeEventListener` kaam kyun nahi karta kabhi kabhi?
@a Ye sirf tab hataata hai jab type, same function reference aur same capture flag match karein. Inline arrow ko remove karne mein naya arrow pass hota hai jo alag object hai; aur `capture: true` se add kiya listener bina capture ke remove call se nahi hatta. `once`/`passive` matching mein count nahi hote. Fix: function variable mein rakho, ya `signal` option use karo.
:::

::: card
@q Kaun se events bubble nahi karte aur unhe delegate kaise karoge?
@a `focus`/`blur`, `mouseenter`/`mouseleave`, element `scroll`, `load`/`error` (images, scripts), media events. Bubbling twins use karo (`focusin`/`focusout`, `mouseover`/`mouseout`), ya ancestor pe `capture: true` listener lagao, kyunki capture phase non-bubbling events ke liye bhi hota hai.
:::

::: card
@q Event delegation kya hai aur iske fayde/limitations?
@a Har child pe listener ki jagah parent pe ek listener; `event.target.closest('[data-action]')` se pata karo kis child ne trigger kiya aur `container.contains(match)` check karo. Fayde: dynamic children automatically, kam listeners/memory, cleanup aasaan. Limitations: non-bubbling events, beech mein koi `stopPropagation` kare toh event nahi aata, high-frequency events pe har baar `closest`. React 17+ khud root container pe delegate karta hai.
:::

::: card
@q Debounce/throttle ko test kaise karoge?
@a Fake timers: `jest.useFakeTimers()` / `vi.useFakeTimers()`, function ko mock (`vi.fn()`) se wrap, calls karo, `advanceTimersByTime(299)` pe assert "abhi nahi chala", `advanceTimersByTime(1)` pe "ek baar, last args ke saath". Leading/trailing, cancel, flush aur maxWait ke cases alag. Real timers + `sleep` wale tests slow aur flaky hote hain.
:::

::: quiz
@q Trailing debounce (wait 300 ms) ko calls t = 0, 100, 200 pe milti hain, phir kuch nahi. Function kab aur kis call ke args ke saath chalega?
@options
- t=300, pehli call ke args
- t=500, last call (t=200) ke args
- Teen baar: 300, 400, 500
- t=0 pe turant, pehli call ke args
@answer 2
@explain Har call pichhla timer cancel karke naya 300 ms ka timer lagati hai. Last call t=200 pe thi, toh 200 + 300 = 500 pe ek baar, latest args ke saath.
:::

::: quiz
@q Debounce ke andar `timer` variable returned function ke andar (`return function () { let timer; ... }`) declare kiya. Kya hoga?
@options
- Normal debounce ki tarah kaam karega
- Function kabhi nahi chalega
- SyntaxError
- Har call ka apna timer hoga, kuch cancel nahi hoga, har call delay ke baad chalegi
@answer 4
@explain Debounce closure pe chalta hai: `timer` outer function ke scope mein hona chahiye taaki saari calls ek hi timer share karein. Andar declare kiya toh har call ka naya `timer`, aur `clearTimeout` kuch cancel nahi karta.
:::

::: quiz
@q Timestamp-based throttle (wait 100) ko scroll events t = 0, 50, 100, 150 pe milte hain, phir user ruk jaata hai. Kaunse events process honge?
@options
- Sirf t=0
- t=0 aur t=100; t=150 wali last position drop
- t=0, 100 aur 150
- Saare chaaron
@answer 2
@explain t=0 chala (last = 0), 50 drop, 100 chala (100 − 0 ≥ 100), 150 drop (150 − 100 < 100). Koi trailing call nahi hai, toh final position UI tak nahi pahunchti. Leading + trailing throttle ye fix karta hai.
:::

::: quiz
@q Search box: user "java" type karta hai (slow response), phir "javascript" (fast response). Sirf debounce lagaya hai. Kya risk hai?
@options
- Purana "java" response baad mein aakar naye results overwrite kar sakta hai
- Koi risk nahi, debounce sab handle karta hai
- Dono requests kabhi nahi jaayengi
- Browser automatically purani request cancel kar deta hai
@answer 1
@explain Debounce calls kam karta hai, par jo requests chali gayi unka order guarantee nahi. Naye query pe pichhli request `AbortController` se abort karo, ya request id se sirf latest response render karo.
:::

::: quiz
@q `document > div > button` pe sab elements pe capture aur bubble listeners hain. Button click pe order kya hai?
@options
- button, div, document (sirf bubble)
- document(capture), div(capture), button, div(bubble), document(bubble)
- div(capture), document(capture), button, document(bubble), div(bubble)
- button(capture), div(capture), document(capture), phir bubble
@answer 2
@explain Capture phase top-down `document` se target ke parent tak, phir target pe listeners, phir bubble phase bottom-up wapas `document` tak.
:::

::: quiz
@q Ek element ke do click listeners hain. Pehla `event.stopPropagation()` call karta hai. Kya hoga?
@options
- Doosra listener nahi chalega, aur parent tak event nahi jaayega
- Doosra listener chalega aur parent tak bhi jaayega
- Doosra listener chalega, par parent tak event nahi jaayega
- Browser ka default action bhi ruk jaayega
@answer 3
@explain `stopPropagation` sirf aage ke elements tak jaana rokta hai; usi element ke baaki listeners chalte hain. Wo bhi rokna ho toh `stopImmediatePropagation`. Default action sirf `preventDefault` se rukta hai.
:::

::: quiz
@q `el.addEventListener('click', fn, { capture: true }); el.removeEventListener('click', fn);` ke baad click karne pe kya hoga?
@options
- `fn` nahi chalega, listener hat gaya
- `fn` chalega, kyunki capture flag match nahi hua aur listener nahi hata
- Error throw hoga
- `fn` do baar chalega
@answer 2
@explain Listener ki identity type + function + capture flag hai. Remove bina capture ke hai, toh woh ek alag (non-existent) listener dhoondhta hai. Same options ke saath remove karo, ya `signal` use karo.
:::

::: quiz
@q Input fields ka "focused" state ek parent form pe ek hi listener se track karna hai. Kaunsa event?
@options
- `focus` bubble phase mein
- `mouseenter`
- `change`
- `focusin` (bubble karta hai), ya `focus` capture listener ke saath
@answer 4
@explain `focus` bubble nahi karta, toh bubble-phase listener parent pe kabhi nahi chalega. `focusin` bubbling twin hai; ya parent pe `addEventListener('focus', fn, true)` kyunki capture phase non-bubbling events ke liye bhi hota hai.
:::

::: quiz
@q Event delegation mein button ke andar `<svg>` icon pe click hua. Handler mein button kaise milega?
@options
- `event.currentTarget`
- `event.target`, kyunki woh hamesha button hota hai
- `event.target.closest('[data-action]')`
- `event.relatedTarget`
@answer 3
@explain `event.target` sabse andar ka element hai (svg ya uska `<use>`), aur `currentTarget` woh container hai jispe listener laga hai. `closest` target se upar chalke pehla matching ancestor (button) deta hai; phir `container.contains(button)` check karo.
:::

::: quiz
@q React component body mein `const onSearch = debounce(search, 300);` likha aur input ke `onChange` mein call kiya (har keystroke pe state update hota hai). Kya hoga?
@options
- Debounce sahi kaam karega
- Har render naya debounced function banega, toh har keystroke pe search chalegi (300 ms late)
- Search kabhi nahi chalegi
- React error dega
@answer 2
@explain Har render naya closure aur naya `timer`, toh koi call pichhli call ka timer cancel nahi karti. Debounced function `useMemo`/`useRef` se ek baar banao aur unmount pe `cancel()` karo.
:::
