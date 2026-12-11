# Closures

[Pichhle chapter](#/topic/js-01) mein dekha ki har function banate waqt apne surrounding environment ka reference (`[[Environment]]`) save kar leta hai. Bas, closure yahi hai. Par interview mein "closure kya hai?" ka textbook definition sunke koi impress nahi hota; woh dekhna chahte hain ki tum `for (var i...) setTimeout` ka bug **spec-level reason** ke saath samjha sakte ho, `once`/`memoize`/`curry` khud likh sakte ho, React ka stale closure pehchaan sakte ho, aur jaante ho ki closure memory kab leak karta hai. Is chapter mein: closure ki definition, outer function return hone ke baad environment kaise zinda rehta hai, private state aur counters, module pattern, function factories, ek call se bane do functions ka shared environment, loop + `setTimeout` bug ke teen fixes aur `let` ka per-iteration binding, `once`, `memoize`, generic `curry` aur partial application, stale closures (React ke saath), closures aur memory leaks, Java lambdas se comparison, aur end mein 9 traps. Saare `js run` examples Node 22 pe chalaye gaye hain.

## Closure kya hai

**Closure = function + us lexical environment ka reference jisme woh bana tha.** Function jab bhi chale, chahe kahin se bhi call ho, woh us environment ke variables padh aur badal sakta hai.

```js run
function makeGreeter(greeting) {
  const punctuation = '!';
  return function greet(name) {          // greet "closes over" greeting and punctuation
    return greeting + ', ' + name + punctuation;
  };
}

const hello = makeGreeter('Hello');
const namaste = makeGreeter('Namaste');

// makeGreeter has returned twice. Its local variables should be "gone"... but:
console.log(hello('Asha'));
console.log(namaste('Ravi'));
console.log(hello.name, typeof hello);
```

```output
Hello, Asha!
Namaste, Ravi!
greet function
```

`makeGreeter` do baar return ho chuka hai, phir bhi `greeting` aur `punctuation` zinda hain, aur har greeter ke paas **apni** copy hai. Teen baatein note karo:

1. Technically JS mein **har function closure hai**, kyunki har function apna `[[Environment]]` rakhta hai. Interview mein "closure" bolte waqt log aam taur pe us case ki baat karte hain jahan inner function outer function se **zyada der zinda** rehta hai (return hoke, callback banke, event listener banke).
2. Closure **variables (bindings)** ko pakadta hai, unki **values ki copy** nahi. Ye Java se sabse bada farak hai (aage dekhenge).
3. Closure kab banta hai? Function **create** hone pe, call hone pe nahi.

::: interview
"Closure kya hai?" ka crisp jawab: "Closure ek function hai jo apne lexical scope ke variables ko yaad rakhta hai, chahe woh us scope ke bahar se call ho. JS mein har function creation ke waqt apne outer environment ka reference save karta hai. Jab tak function zinda hai, woh environment garbage collect nahi hota. Use cases: private state, factories, callbacks, memoization, currying, module pattern."
:::

## Outer function return hone ke baad environment kaise bachta hai

Java mein local variables stack frame mein rehte hain aur method return hote hi frame pop. Phir JS mein `greeting` kaise bacha? Kyunki JS ka **environment record logically heap pe hai**, call stack pe nahi. Call stack frame pop hota hai, par environment record tab tak zinda rehta hai jab tak koi uska reference rakhe. Garbage collector ke liye ye ek normal object hai: reachable hai toh bacha, nahi toh collect.

```mermaid
flowchart LR
    H["hello function"] -->|"[[Environment]]"| E1["env of call 1: greeting = Hello"]
    N["namaste function"] -->|"[[Environment]]"| E2["env of call 2: greeting = Namaste"]
    E1 -->|outer| G["global env"]
    E2 -->|outer| G
```

Har **call** naya environment banata hai. Isliye do counters ek doosre ko kabhi nahi chhoote:

```js run
function makeCounter() {
  let count = 0;                       // lives in THIS call's environment
  return function next() {
    count += 1;
    return count;
  };
}

const a = makeCounter();
const b = makeCounter();
a();
a();
console.log('a:', a(), '| b:', b());   // separate environments
```

```output
a: 3 | b: 1
```

### Closure binding pakadta hai, value nahi

```js run
let discount = 10;
const priceAfterDiscount = (price) => price - discount;   // reads discount at CALL time

console.log(priceAfterDiscount(100));
discount = 30;                                             // change the variable later
console.log(priceAfterDiscount(100));                      // the closure sees the new value

function makeAccount() {
  let balance = 0;
  const deposit = (amt) => { balance += amt; };            // closures can WRITE too
  const read = () => balance;
  return { deposit, read };
}
const acc = makeAccount();
acc.deposit(500);
acc.deposit(250);
console.log('balance:', acc.read());
```

```output
90
70
balance: 750
```

Closure banate waqt `discount` 10 tha, par call ke waqt 30 hai, aur closure ne 30 use kiya. Closure ek "live wire" hai variable tak, photo nahi.

## Private state: counters aur encapsulation

ES2022 se pehle JS classes mein private fields nahi the. Closure hi asli privacy deta tha: variable ko bahar se chhoone ka koi syntax hi nahi hai.

```js run
function createWallet(owner) {
  let balance = 0;                            // private
  const history = [];                         // private

  function record(type, amount) {             // private helper
    history.push(type + ':' + amount);
  }

  return {
    owner,                                    // public, plain data
    deposit(amount) {
      if (amount <= 0) throw new RangeError('amount must be positive');
      balance += amount;
      record('dep', amount);
      return balance;
    },
    withdraw(amount) {
      if (amount > balance) throw new RangeError('insufficient balance');
      balance -= amount;
      record('wd', amount);
      return balance;
    },
    statement() { return [...history]; },     // return a copy, not the private array
  };
}

const w = createWallet('user-1');
w.deposit(1000);
w.withdraw(300);
try {
  w.withdraw(5000);
} catch (e) {
  console.log(e.constructor.name + ': ' + e.message);
}
console.log('balance field?', w.balance);    // not reachable from outside
w.statement().push('hack:1');                // mutating the copy does nothing
console.log(w.statement(), Object.keys(w));
```

```output
RangeError: insufficient balance
balance field? undefined
[ 'dep:1000', 'wd:300' ] [ 'owner', 'deposit', 'withdraw', 'statement' ]
```

`statement()` copy return karta hai; agar `history` seedha return karte toh bahar wala push karke private state badal deta. Ye "closure + defensive copy" wahi idea hai jo Java mein `Collections.unmodifiableList` ya getter se copy return karna.

Aaj class mein `#balance` (ES2022 private fields) bhi hai, jo `obj.#balance` ko class ke bahar SyntaxError bana deta hai. Farak: class ke methods prototype pe share hote hain (memory kam), closure wale object mein har instance ke apne function copies bante hain. Chhote/kam objects ke liye closure theek hai; hazaaron instances ke liye class better. Prototypes ka detail [prototypes chapter](#/topic/js-04) mein.

## Module pattern

Closure + [IIFE](#/topic/js-01) = **module pattern**: ek baar chalne wala function, jiske locals private hain aur return kiya object public API hai. ES modules se pehle jQuery, Lodash jaisi libraries aise hi likhi jaati thi.

```js run
const CartModule = (function () {
  const items = new Map();                      // private state, one instance for the whole app
  const TAX = 0.18;                             // private constant

  function subtotal() {                         // private
    let sum = 0;
    for (const { price, qty } of items.values()) sum += price * qty;
    return sum;
  }

  function add(sku, price, qty = 1) {
    const existing = items.get(sku);
    items.set(sku, { price, qty: (existing ? existing.qty : 0) + qty });
  }

  function total() {
    return Math.round(subtotal() * (1 + TAX));
  }

  return { add, total, count: () => items.size };   // "revealing module": expose chosen functions
})();

CartModule.add('pen', 50, 2);
CartModule.add('book', 400);
CartModule.add('pen', 50);
console.log(CartModule.count(), CartModule.total(), typeof CartModule.subtotal);
```

```output
2 649 undefined
```

Ise **revealing module pattern** bhi kehte hain: saare functions private likho, end mein jo expose karna hai uska object return karo. Ye ek **singleton** hai (IIFE ek hi baar chalta hai). ES modules aaj exactly yahi dete hain: module ka top-level scope private, `export` public, aur module ek hi baar evaluate hota hai. Toh mental model same hai, syntax native ho gaya.

## Function factories

Factory = function jo configuration leke **naya specialised function** return kare. Closure configuration ko yaad rakhta hai:

```js run
function makeMultiplier(factor) {
  return (n) => n * factor;
}
const double = makeMultiplier(2);
const triple = makeMultiplier(3);
console.log(double(5), triple(5));

function makeRangeValidator(min, max) {
  return (value) => {
    if (typeof value !== 'number' || Number.isNaN(value)) return 'not a number';
    if (value < min) return 'below ' + min;
    if (value > max) return 'above ' + max;
    return 'ok';
  };
}
const validAge = makeRangeValidator(18, 60);
console.log([15, 30, 75, 'x'].map(validAge));

function makeLogger(prefix) {
  let lines = 0;                                   // each logger counts its own lines
  return (msg) => console.log(`[${prefix} #${++lines}] ${msg}`);
}
const apiLog = makeLogger('api');
const dbLog = makeLogger('db');
apiLog('request received');
dbLog('query ok');
apiLog('response sent');
```

```output
10 15
[ 'below 18', 'ok', 'above 60', 'not a number' ]
[api #1] request received
[db #1] query ok
[api #2] response sent
```

Real life mein ye har jagah hai: Express/Next.js middleware factories (`rateLimit({ max: 100 })` ek function return karta hai), Redux ke action creators, React ke event handler factories (`onClick={() => remove(id)}` bhi ek chhota closure hai jo `id` yaad rakhta hai).

## Ek call, do functions: shared environment

Ek hi call ke andar bane saare inner functions **ek hi environment** share karte hain. Ek badle toh doosre ko dikhega:

```js run
function makeToggle() {
  let on = false;
  const toggle = () => { on = !on; };
  const isOn = () => on;
  return { toggle, isOn };
}

const lamp = makeToggle();
lamp.toggle();
console.log('lamp after toggle:', lamp.isOn());   // isOn sees what toggle changed

const fan = makeToggle();                         // a new call, a new environment
console.log('fan:', fan.isOn(), '| lamp:', lamp.isOn());

// Functions created in a loop body with let: one environment PER ITERATION
const pairs = [];
for (let i = 0; i < 2; i++) {
  let hits = 0;
  pairs.push({ hit: () => ++hits, read: () => `${i}:${hits}` });
}
pairs[0].hit();
pairs[0].hit();
pairs[1].hit();
console.log(pairs.map((p) => p.read()));
```

```output
lamp after toggle: true
fan: false | lamp: true
[ '0:2', '1:1' ]
```

Rule: **same call (ya same block iteration) = shared environment; alag call = alag environment.** Ye rule hi aage loop bug, stale closures aur memory leaks teeno explain karta hai.

## Classic bug: `for (var i...)` + `setTimeout`

Frontend round ka sabse famous question:

```js run
for (var i = 0; i < 3; i++) {
  setTimeout(() => console.log('var i =', i), 0);
}
```

```output
var i = 3
var i = 3
var i = 3
```

`0 1 2` nahi, `3 3 3`. Kyun:

1. `var i` function/global scope ka **ek hi** binding hai, loop ka nahi.
2. Teeno arrow functions isi ek `i` ko close over karte hain (binding, value nahi).
3. `setTimeout` ke callbacks loop khatam hone ke **baad** chalte hain ([event loop chapter](#/topic/js-06)): call stack khali hone pe. Tab tak `i` 3 ho chuka hai (`i < 3` fail hua tabhi loop ruka).

### Teen fixes

```js run
// Fix 1: let, a fresh binding per iteration
for (let i = 0; i < 3; i++) {
  setTimeout(() => console.log('fix 1 (let)  :', i), 0);
}

// Fix 2: IIFE, each call creates a new scope with its own parameter j
for (var i = 0; i < 3; i++) {
  (function (j) {
    setTimeout(() => console.log('fix 2 (IIFE) :', j), 0);
  })(i);
}

// Fix 3a: setTimeout passes extra arguments to the callback
for (var k = 0; k < 3; k++) {
  setTimeout((n) => console.log('fix 3a (arg) :', n), 0, k);
}

// Fix 3b: bind fixes the argument value right now
for (var m = 0; m < 3; m++) {
  setTimeout(console.log.bind(console, 'fix 3b (bind):', m), 0);
}
```

```output
fix 1 (let)  : 0
fix 1 (let)  : 1
fix 1 (let)  : 2
fix 2 (IIFE) : 0
fix 2 (IIFE) : 1
fix 2 (IIFE) : 2
fix 3a (arg) : 0
fix 3a (arg) : 1
fix 3a (arg) : 2
fix 3b (bind): 0
fix 3b (bind): 1
fix 3b (bind): 2
```

Teeno fixes ka common idea: **har callback ko apna alag binding ya alag value do.**

- **IIFE**: har iteration ek naya function call, toh naya environment, jisme parameter `j` us waqt ke `i` ki **value** se initialise hota hai.
- **Extra arg / `bind`**: value **abhi** pass kar di gayi, callback ko variable padhne ki zaroorat hi nahi. `bind` ka detail [this/call/apply/bind chapter](#/topic/js-03) mein.
- **`let`**: sabse clean, aur iske peeche spec ka ek special rule hai.

### `let` har iteration naya binding kyun banata hai

`for (let i = ...; ...; ...)` ke liye spec ka loop algorithm (`CreatePerIterationEnvironment` step) har iteration ke shuru mein ek **naya environment** banata hai aur usme pichhle iteration ke `i` ki **last value copy** karta hai. Phir `i++` us **naye** binding pe chalta hai. Toh har iteration ka body apne alag `i` ko dekhta hai, aur us iteration mein bane closures usi ko pakadte hain.

Proof ye hai ki body ke andar `i` badalna sirf usi iteration ke binding ko badalta hai:

```js run
const getters = [];
for (let i = 0; i < 6; i++) {
  getters.push(() => i);   // captures THIS iteration's binding
  i++;                     // changes this iteration's binding before the next copy is made
}
console.log(getters.map((g) => g()));
```

```output
[ 1, 3, 5 ]
```

Trace: iteration 1 mein `i = 0`, closure bana, body ne `i` ko 1 kiya. Naya environment bana jisme `1` copy hua, phir update `i++` se 2, check `2 < 6`, closure bana, body ne 3 kiya. Agla: copy 3, `++` se 4, closure, body 5. Agla: copy 5, `++` se 6, check fail. Har closure ne apne iteration ka **final** value dekha: `[1, 3, 5]`. Agar binding ek hi hota (var), toh teeno 6 dikhate.

::: note
`for...of` aur `for...in` mein `let`/`const` bhi har iteration fresh binding dete hain (`for (const item of list)` isliye allowed hai). Par loop ke **bahar** declare kiya `let i` (`let i; for (i = 0; ...)`) phir se ek hi shared binding hai, aur bug wapas aa jaata hai.
:::

## `once`: function sirf ek baar chale

Payment init, analytics SDK load, ek-baar ka setup: `once(fn)` ek wrapper return karta hai jo pehli call pe `fn` chalata hai aur result yaad rakhta hai; baad ki calls wahi result deti hain.

```js run
function once(fn) {
  let called = false;
  let result;
  return function (...args) {
    if (!called) {
      called = true;
      result = fn.apply(this, args);   // keep the caller's this and arguments
      fn = null;                       // drop the reference so fn (and what it captures) can be GC'd
    }
    return result;
  };
}

let initCount = 0;
const initPayments = once((merchant) => {
  initCount += 1;
  return 'sdk ready for ' + merchant;
});

console.log(initPayments('shop-a'));
console.log(initPayments('shop-b'));   // ignored: returns the first result
console.log('init ran', initCount, 'time(s)');
```

```output
sdk ready for shop-a
sdk ready for shop-a
init ran 1 time(s)
```

Details jo interviewer dekhta hai:

- `called` flag alag rakha, `result` pe check nahi kiya: `fn` `undefined` return kare toh bhi doosri baar nahi chalna chahiye.
- `fn.apply(this, args)`: method ki tarah use ho (`obj.init = once(...)`) toh `this` sahi pahunche. Isliye wrapper `function` hai, arrow nahi.
- `fn = null`: pehli call ke baad `fn` ki zaroorat nahi, reference chhodo taaki woh aur uske captured objects free ho sakein (memory section dekho).
- `called = true` **pehle** set kiya, `fn` chalane se pehle: `fn` andar se khud ko dobara call kare (re-entrancy) toh doosri baar na chale. Trade-off: `fn` throw kare toh dobara try nahi hoga. "Fail pe retry allow karo" requirement ho toh `called = true` ko successful call ke baad le jao.

## `memoize`: result cache karo

`memoize(fn)` ek cache (closure mein band `Map`) rakhta hai: same arguments dobara aaye toh `fn` chalaye bina cached result.

```js run
function memoize(fn, keyFn = (...args) => JSON.stringify(args)) {
  const cache = new Map();                 // private to this memoized function
  return function (...args) {
    const key = keyFn(...args);
    if (cache.has(key)) return cache.get(key);
    const value = fn.apply(this, args);
    cache.set(key, value);
    return value;
  };
}

let calls = 0;
const slowDistance = (x, y) => {
  calls += 1;
  return Math.sqrt(x * x + y * y);
};
const distance = memoize(slowDistance);
console.log(distance(3, 4), distance(3, 4), distance(6, 8));
console.log('real calls:', calls);

// Recursive functions must call the MEMOIZED version, or only the top call is cached
let fibCalls = 0;
const fib = memoize((n) => {
  fibCalls += 1;
  return n < 2 ? n : fib(n - 1) + fib(n - 2);   // fib here is the memoized wrapper
});
console.log('fib(50) =', fib(50), '| computed', fibCalls, 'values');
```

```output
5 5 10
real calls: 2
fib(50) = 12586269025 | computed 51 values
```

Bina memo ke `fib(50)` ko arbon calls lagti; yahan har `n` ek baar compute hua, total 51 values (0 se 50). Ye DSA ka top-down DP hai, bas cache closure mein chhupa hai.

Interview follow-ups jo poochhe jaate hain:

| Problem | Kyun | Fix |
|---|---|---|
| Object arguments | `JSON.stringify` key order pe depend karta hai, functions/`undefined` drop karta hai, aur bade objects pe mehenga hai | Custom `keyFn` (jaise `user.id`), ya single object arg ke liye `WeakMap` |
| Cache hamesha badhta hai | `Map` entries kabhi delete nahi hoti = memory leak | LRU (size limit), TTL, ya `WeakMap` jab key object ho |
| Impure function | `Date.now()`, random, network: same input, alag output | Sirf **pure** functions memoize karo |
| Async function | Promise cache hota hai, rejected promise bhi | Rejection pe `cache.delete(key)` |

`WeakMap` ki keys objects hoti hain aur weakly held: key object kahin aur use na ho toh entry khud GC ho jaati hai. React ka `useMemo`/`React.memo` bhi isi family ka hai, par sirf **last** inputs yaad rakhta hai, poora cache nahi ([performance chapter](#/topic/react-04)).

## Currying aur partial application

**Currying**: `f(a, b, c)` ko `f(a)(b)(c)` mein badalna: har call ek argument leke agla function return kare jab tak saare na mil jaayein. Har beech ka function apne mile hue args closure mein yaad rakhta hai.

### Generic `curry(fn)` using `fn.length`

`fn.length` function ke declared parameters ki ginti hai. Curry tab tak args jama karta hai jab tak ginti poori na ho:

```js run
function curry(fn) {
  return function curried(...args) {
    if (args.length >= fn.length) {
      return fn.apply(this, args);                          // enough arguments: call it
    }
    return function (...more) {                             // not enough: remember args, wait for more
      return curried.apply(this, [...args, ...more]);
    };
  };
}

const volume = (l, w, h) => l * w * h;
const cVolume = curry(volume);

console.log(cVolume(2)(3)(4));
console.log(cVolume(2, 3)(4));
console.log(cVolume(2)(3, 4));
console.log(cVolume(2, 3, 4));

const baseTwo = cVolume(2);          // reusable partially-filled functions
const baseTwoByThree = baseTwo(3);
console.log(baseTwoByThree(10), baseTwo(5)(5));
```

```output
24
24
24
24
60 50
```

Har partial call (`baseTwo`) apne `args` closure mein rakhta hai, aur `baseTwo` ko kitni bhi baar reuse kar sakte ho kyunki hum `args` ko kabhi mutate nahi karte (`[...args, ...more]` naya array banata hai). Agar `args.push(...more)` likhte, toh `baseTwo(3)` aur `baseTwo(5)` ek doosre ke args mein mil jaate: common bug.

### `fn.length` ki limitations

```js run
console.log(((a, b, c) => 0).length);       // 3
console.log(((a, b = 2, c) => 0).length);   // only params BEFORE the first default count
console.log(((a, ...rest) => 0).length);    // rest params are not counted
console.log((function () { return arguments.length; }).length);
```

```output
3
1
1
0
```

Default parameters, rest params aur `arguments` use karne wale functions ke saath `fn.length` galat ginti deta hai, toh generic curry jaldi ya kabhi nahi chalega (Trap 8). Fix: `curry(fn, arity = fn.length)` signature mein arity explicitly lene ka option do.

### Infinite currying: `sum(1)(2)(3)()`

Common frontend variant: jab tak khali call `()` na aaye, jodte raho:

```js run
function sum(a) {
  return function next(b) {
    if (b === undefined) return a;   // empty call: return the total
    return sum(a + b);               // otherwise a new closure with the running total
  };
}
console.log(sum(1)(2)(3)());
console.log(sum(10)(-4)());
console.log(sum(5)());
```

```output
6
6
5
```

### Partial application

**Partial application**: kuch arguments **abhi** fix karke baaki ke liye function lena. Currying ek-ek argument wali chain banata hai; partial application ek baar mein kitne bhi args fix karke ek normal function deta hai.

```js run
function partial(fn, ...preset) {
  return (...later) => fn(...preset, ...later);
}

function request(method, baseUrl, path) {
  return `${method} ${baseUrl}${path}`;
}

const getFromApi = partial(request, 'GET', 'https://api.example.com');
console.log(getFromApi('/users'));
console.log(getFromApi('/orders'));

const postToApi = request.bind(null, 'POST', 'https://api.example.com');   // built-in partial
console.log(postToApi('/orders'));
```

```output
GET https://api.example.com/users
GET https://api.example.com/orders
POST https://api.example.com/orders
```

| | Currying | Partial application |
|---|---|---|
| Shape | `f(a)(b)(c)`: har step ek (ya kuch) arg | `g = partial(f, a, b)`, phir `g(c)` |
| Kitni baar | Jab tak saare args na mil jaayein, chain chalti hai | Ek baar fix, ek function mila |
| Built-in | Nahi | `fn.bind(thisArg, ...args)` |
| Use | Functional composition, reusable configs | Config fix karna (base URL, logger prefix) |

## Stale closures

**Stale closure**: closure ne ek purane environment (purani "snapshot") ko pakad rakha hai, jabki tum naya data expect kar rahe ho. Ye JS ka bug nahi, closure ka normal behaviour hai, bas tumhara assumption galat hai. React mein ye sabse zyada dikhta hai kyunki **har render ek naya function call hai**, aur har render ke `const count` alag binding hai.

```js
import { useEffect, useState } from 'react';

export function Ticker() {
  const [count, setCount] = useState(0);

  useEffect(() => {
    const id = setInterval(() => {
      setCount(count + 1);   // BUG: this closure belongs to render #1, where count is 0 forever
    }, 1000);
    return () => clearInterval(id);
  }, []);                    // empty deps: the effect (and its closure) is created only once

  return count;              // shows 0, then 1, then stays at 1
}
```

Effect sirf pehle render pe bana, toh interval callback **render #1 ke environment** ko pakde hue hai jahan `count` hamesha 0 hai. Har tick `setCount(0 + 1)`. React ko simulate karke dekhte hain (asli React nahi, bas same closure mechanics):

```js run
function simulate(useFunctionalUpdate) {
  let stored = 0;                 // the state React keeps between renders
  let intervalCallback = null;    // stands in for the setInterval callback
  const screen = [];

  const setCount = (next) => {
    stored = typeof next === 'function' ? next(stored) : next;
    render();
  };

  function render() {
    const count = stored;         // every render call gets its own const binding
    screen.push(count);
    if (intervalCallback === null) {           // like useEffect(..., []): only after the first render
      intervalCallback = useFunctionalUpdate
        ? () => setCount((c) => c + 1)         // asks for the current value: nothing stale captured
        : () => setCount(count + 1);           // captures render #1's count forever
    }
  }

  render();
  intervalCallback();             // three timer ticks
  intervalCallback();
  intervalCallback();
  return screen.join(' -> ');
}

console.log('stale :', simulate(false));
console.log('fixed :', simulate(true));
```

```output
stale : 0 -> 1 -> 1 -> 1
fixed : 0 -> 1 -> 2 -> 3
```

Stale version mein teen ticks ke baad bhi count 1 pe atka: har tick render #1 ka `count` (0) padhta hai aur `0 + 1` set karta hai. (Asli React same value set hone pe re-render skip kar deta hai; simulation har baar render karta hai, isliye `1` teen baar dikha.) Functional update wale version mein callback `count` padhta hi nahi, toh 1, 2, 3 sahi chala.

React mein fixes:

1. **Functional update**: `setCount((c) => c + 1)`. Callback ko `count` padhna hi nahi padta; React current value deta hai. Timers/subscriptions ke liye sabse common fix.
2. **Sahi dependency array**: `[count]` do, toh har change pe effect naya closure banata hai (aur purana interval clear hota hai). ESLint ka `react-hooks/exhaustive-deps` rule missing deps pakadta hai.
3. **`useRef`**: `latestRef.current = value` har render pe; callback ref padhe. Ref ek mutable object hai jo saare renders share karte hain.
4. **`useEffectEvent`** (React 19.2): effect ke andar "latest props/state padhne wala" event function, jo effect ki dependency nahi banta.

Detail [Hooks deep dive](#/topic/react-02) mein aayega. Interview mein bas mechanism bolo: "har render apna scope hai, effect/callback us render ke scope ka closure hai; agar effect dobara nahi banta toh woh purane render ki values dekhta rehta hai".

Stale closure React ke bahar bhi hota hai: koi bhi callback jo **ek baar register** hua (event listener, `setInterval`, WebSocket `onmessage`) aur ek `const` snapshot padhta hai jo baad mein naye scope mein naye value se replace hua.

## Closures aur memory

Closure environment ko zinda rakhta hai, toh environment mein jo bhi hai woh GC nahi hota jab tak closure reachable hai. Normally yahi chahiye. Problem tab hai jab closure **zaroorat se zyada der** zinda rahe, ya **zaroorat se zyada** pakad ke rakhe.

### Kya retain hota hai

Spec ke hisaab se closure poore environment ka reference rakhta hai. Engines optimise karte hain: V8 sirf un variables ko heap "context" mein rakhta hai jo kisi inner function ne use kiye; baaki normal locals ki tarah function return pe chale jaate hain. Par ek catch hai: **ek scope ke saare closures ek hi context share karte hain**. Agar ek closure ne bada object use kiya, toh doosra closure (jo use chhoota bhi nahi) bhi use zinda rakhta hai:

```js run
const v8 = require('node:v8');
const vm = require('node:vm');
v8.setFlagsFromString('--expose-gc');   // demo only: lets us force a full GC
const gc = vm.runInNewContext('gc');

function onlySmall() {
  const big = new Array(1_000_000).fill(7);
  const ref = new WeakRef(big);          // lets us check later whether big was collected
  const small = () => 'small';           // never mentions big
  return { ref, small };
}

function sharedContext() {
  const big = new Array(1_000_000).fill(7);
  const ref = new WeakRef(big);
  const useBig = () => big.length;       // mentions big, so big moves into the shared context
  const small = () => 'small';
  return { ref, small };                 // useBig is thrown away, small is kept
}

function released() {
  let big = new Array(1_000_000).fill(7);
  const ref = new WeakRef(big);
  const useBig = () => big && big.length;
  const small = () => 'small';
  big = null;                            // drop the reference explicitly
  return { ref, small };
}

const a = onlySmall(), b = sharedContext(), c = released();
setImmediate(() => {                     // WeakRef targets stay alive until the current job ends
  gc();
  console.log('onlySmall    :', a.ref.deref() ? 'big retained' : 'big collected');
  console.log('sharedContext:', b.ref.deref() ? 'big retained' : 'big collected');
  console.log('released     :', c.ref.deref() ? 'big retained' : 'big collected');
});
```

```output
onlySmall    : big collected
sharedContext: big retained
released     : big collected
```

`sharedContext` mein `useBig` fenk diya gaya, phir bhi `small` ne `big` (1M elements) bachaye rakha, kyunki dono ek hi context share karte hain. Ye V8 ka implementation detail hai, spec ka nahi, par Chrome aur Node dono V8 hain, toh frontend aur backend dono pe apply hota hai. `gc()` force karna sirf is demo ke liye hai; production code mein kabhi nahi.

### Leaks ke common patterns

```js
// 1. Timer never cleared: the callback (and everything it captures) lives forever
function startPolling(bigReport) {
  setInterval(() => {
    console.log(bigReport.rows.length);    // bigReport can never be collected
  }, 5000);
}
// Fix: keep the id and clearInterval(id) when done / on unmount.

// 2. Listener never removed: the element and the handler's environment stay alive
function attach(button, hugeCache) {
  button.addEventListener('click', () => hugeCache.refresh());
}
// Fix: removeEventListener with the SAME function reference, or an AbortController:
function attachSafely(button, hugeCache) {
  const controller = new AbortController();
  button.addEventListener('click', () => hugeCache.refresh(), { signal: controller.signal });
  return () => controller.abort();         // call this on cleanup: removes the listener
}

// 3. Unbounded cache inside a closure (memoize without a limit)
const memo = new Map();
function render(user) {
  if (!memo.has(user.id)) memo.set(user.id, { user, html: '<div>' + user.name + '</div>' });
  return memo.get(user.id).html;           // grows with every user ever seen
}
// Fix: LRU with a size limit, a TTL, or a WeakMap keyed by the user object.
```

Checklist:

- **Timers**: har `setInterval`/`setTimeout` ka cleanup (React mein `useEffect` ka return function).
- **Listeners/subscriptions**: remove karo, ya `{ signal }` + `AbortController` se ek baar mein sab hatao.
- **Bade objects**: closure ko poora object mat do, sirf jo chahiye woh nikal ke do (`const { id } = bigResponse;` aur closure mein sirf `id`).
- **Caches**: size limit ya `WeakMap`.
- **Dhundhna kaise**: Chrome DevTools → Memory → heap snapshot, do snapshots compare karo, "Retainers" panel mein `(closure)` aur `context` dikhte hain. Node mein `--inspect` se same DevTools.

Java mein bhi yahi kahani hai: static collection mein pada object ya na hataya listener leak karta hai ([Java leaks chapter](#/topic/java-17)). GC reachable cheezein nahi chhoota, chahe tumhe unki zaroorat ho ya nahi.

## Java se comparison: lambdas vs JS closures

Java lambdas aur anonymous classes bhi enclosing variables capture karte hain, par **sirf final ya effectively final locals**, aur **value copy** karke ([Java fundamentals](#/topic/java-01), [lambdas chapter](#/topic/java-11)):

```java nocheck
int count = 0;
Runnable r = () -> count++;   // compile error: local variables referenced from a lambda
                              // expression must be final or effectively final
```

Java mein mutable counter chahiye toh variable ko kisi heap object mein daalna padta hai, jo JS environment record ka manual version hai:

```java
import java.util.concurrent.atomic.AtomicInteger;
import java.util.function.IntSupplier;

public class CounterFactory {
    static IntSupplier makeCounter() {
        AtomicInteger count = new AtomicInteger();   // the reference is effectively final, the object is mutable
        return count::incrementAndGet;
    }

    public static void main(String[] args) {
        IntSupplier a = makeCounter();
        IntSupplier b = makeCounter();
        a.getAsInt();
        a.getAsInt();
        System.out.println("a: " + a.getAsInt() + " | b: " + b.getAsInt());   // a: 3 | b: 1
    }
}
```

| | JS closure | Java lambda / anonymous class |
|---|---|---|
| Kya capture hota hai | **Binding** (live variable) | **Value** (copy) |
| Capture ke baad variable badal sakte ho? | Haan, andar aur bahar dono | Nahi, compile error |
| Mutable state ka tareeka | Seedha `let` | `AtomicInteger`, `int[1]`, field |
| Kahan rehta hai | Environment record (heap) | Copied value lambda object ke andar |
| Loop mein | `var`: shared (bug), `let`: per-iteration | Enhanced for ka variable har iteration naya, effectively final, toh bug possible hi nahi |
| `this` | Arrow: lexical; normal function: call site se ([js-03](#/topic/js-03)) | Lambda mein `this` = enclosing instance; anonymous class mein khud ka object |

Java ne copy-semantics kyun chuni? Local variables stack frame mein hain aur lambda frame se zyada jee sakta hai (doosre thread pe bhi chal sakta hai). Copy + "badalna mana hai" se data race aur confusion dono bache. JS single-threaded hai ([event loop](#/topic/js-06)) aur environment heap pe hai, toh live binding safe hai. Ye ek line interview mein bolo, bahut achha impression padta hai.

## Interview traps: "kya hoga?"

Pehle khud socho, phir answer padho.

### Trap 1: closure baad ki value dekhta hai

```js run
let rate = 5;
const interest = (p) => (p * rate) / 100;
rate = 8;
console.log(interest(1000));
```

**Answer:** `80`, `50` nahi.

```output
80
```

Closure `rate` **binding** pakadta hai. Call ke waqt `rate` 8 hai.

### Trap 2: `var` aur `let` loop ek saath

```js run
for (var i = 0; i < 3; i++) setTimeout(() => console.log('var', i));
for (let j = 0; j < 3; j++) setTimeout(() => console.log('let', j));
```

**Answer:** pehle teen baar `var 3`, phir `let 0`, `let 1`, `let 2`.

```output
var 3
var 3
var 3
let 0
let 1
let 2
```

Saare timers same delay ke hain toh register hone ke order mein chalte hain. `var` wale ek shared `i` dekhte hain (loop ke baad 3), `let` wale apne iteration ka binding.

### Trap 3: do counters, ek factory

```js run
function counter() {
  let n = 0;
  return () => ++n;
}
const c1 = counter();
const c2 = counter();
c1();
c1();
c2();
console.log(c1(), c2(), counter()());
```

**Answer:** `3 2 1`.

```output
3 2 1
```

Har `counter()` call naya environment. `counter()()` ek bilkul naya counter banake turant call karta hai, isliye 1.

### Trap 4: functions array mein `var`

```js run
function build() {
  var fns = [];
  for (var k = 0; k < 3; k++) {
    fns.push(function () { return k * 10; });
  }
  return fns;
}
const fns = build();
console.log(fns[0](), fns[1](), fns[2]());
```

**Answer:** `30 30 30`.

```output
30 30 30
```

`setTimeout` ki zaroorat bhi nahi: teeno functions ek hi `k` share karte hain, aur call ke waqt `k` 3 hai. `setTimeout` bas is bug ko "async" bana deta hai, asli wajah shared binding hai.

### Trap 5: `let` binding body mein badla

```js run
const out = [];
for (let i = 0; i < 4; i++) {
  out.push(() => i);
  i += 1;
}
console.log(out.map((f) => f()));
```

**Answer:** `[ 1, 3 ]`.

```output
[ 1, 3 ]
```

Iteration 1: `i = 0`, closure, body ne 1 kiya. Naye binding mein 1 copy, `++` se 2, closure, body ne 3 kiya. Agla: copy 3, `++` se 4, check fail. Do closures, har ek apne binding ki last value dekhta hai.

### Trap 6: closure `this` capture nahi karta

```js run
const box = {
  label: 'box',
  regular() {
    return function () { return this === globalThis ? 'globalThis' : this && this.label; };
  },
  arrow() {
    return () => this.label;
  },
};
console.log(box.regular()(), box.arrow()());
```

**Answer:** `globalThis box`.

```output
globalThis box
```

Closure **variables** capture karta hai. `this` variable nahi hai: normal function ka `this` call site se aata hai, aur yahan plain call hai (sloppy mode mein `globalThis`, strict mein `undefined`). Arrow function apna `this` nahi rakhta, toh `arrow()` call ke waqt ka `this` (box) lexically leta hai. Detail [this chapter](#/topic/js-03) mein.

### Trap 7: `once` jo kuch return nahi karta

```js run
function badOnce(fn) {
  let result;
  return (...args) => {
    if (result === undefined) result = fn(...args);
    return result;
  };
}
let sent = 0;
const sendWelcomeEmail = badOnce(() => { sent += 1; });   // returns undefined
sendWelcomeEmail();
sendWelcomeEmail();
sendWelcomeEmail();
console.log('emails sent:', sent);
```

**Answer:** `emails sent: 3`.

```output
emails sent: 3
```

`result === undefined` ko "abhi tak nahi chala" maan liya, par `fn` khud `undefined` return karta hai. Isliye sahi `once` mein alag `called` flag hota hai.

### Trap 8: curry aur default parameter

```js run
function curry(fn) {
  return function curried(...args) {
    if (args.length >= fn.length) return fn(...args);
    return (...more) => curried(...args, ...more);
  };
}
const add = (a, b = 10) => a + b;
const cAdd = curry(add);
const r = cAdd(1);
console.log(typeof r, r);
try {
  console.log(cAdd(1)(2));
} catch (e) {
  console.log(e.constructor.name + ': ' + e.message);
}
```

**Answer:** `number 11`, phir `TypeError: cAdd(...) is not a function`.

```output
number 11
TypeError: cAdd(...) is not a function
```

`add.length` 1 hai (default wale param aur uske baad ke count nahi hote). Toh `cAdd(1)` turant `add(1)` chala deta hai = 11, aur `11(2)` TypeError. Fix: arity explicitly lo.

### Trap 9: shared environment wala getter/setter

```js run
function makeUser() {
  let name = 'guest';
  return {
    name,                                  // copies the CURRENT value into a property
    getName: () => name,                   // reads the live binding
    setName: (n) => { name = n; },
  };
}
const u = makeUser();
u.setName('asha');
console.log(u.name, u.getName());
```

**Answer:** `guest asha`.

```output
guest asha
```

`{ name }` shorthand us waqt ki **value** ko property mein copy karta hai; property aur variable ab alag hain. `getName` closure hai jo live binding padhta hai. Redux store ka `getState()` function hona (aur state ko seedha property na banana) isi wajah se hai.

::: card
@q Closure kya hai? Ek line mein aur example ke saath.
@a Function + us lexical environment ka reference jisme woh bana. Function kahin se bhi call ho, apne outer scope ke variables padh/badal sakta hai. Example: `makeCounter()` ek `let count` rakhta hai aur `() => ++count` return karta hai; makeCounter return ho gaya phir bhi count zinda hai. Technically har JS function closure hai.
:::

::: card
@q Outer function return hone ke baad uske variables kaise zinda rehte hain?
@a Environment record logically heap pe hai, call stack pe nahi. Stack frame pop hota hai, par jo inner function return hua uske `[[Environment]]` slot mein us environment ka reference hai. GC ke liye environment reachable hai, toh bacha rehta hai. Closure unreachable hua toh environment bhi collect.
:::

::: card
@q Closure value capture karta hai ya variable?
@a Variable (binding). Closure banne ke baad variable badla toh closure naya value dekhega, aur closure khud bhi variable badal sakta hai. Isliye `let rate = 5; const f = () => rate; rate = 8; f()` 8 deta hai. Ek hi call ke saare closures ek hi binding share karte hain.
:::

::: card
@q `for (var i = 0; i < 3; i++) setTimeout(() => console.log(i))` 3 3 3 kyun print karta hai? Fixes?
@a `var i` ek hi function-scoped binding hai, teeno callbacks use share karte hain, aur callbacks loop khatam hone ke baad chalte hain jab `i` 3 hai. Fixes: (1) `let i`, har iteration naya binding; (2) IIFE `(function (j) {...})(i)`, har call naya scope; (3) value abhi pass karo: `setTimeout(fn, 0, i)` ya `fn.bind(null, i)`.
:::

::: card
@q `let` loop mein har iteration naya binding kaise banata hai?
@a Spec ka `for` algorithm (`CreatePerIterationEnvironment`) har iteration se pehle naya environment banata hai aur pichhle iteration ke binding ki last value usme copy karta hai; increment naye binding pe hota hai. Isliye har iteration ke closures apna alag `i` pakadte hain. Loop ke bahar declared `let` pe ye nahi hota.
:::

::: card
@q Closure se private state kaise banate ho? Class private fields se compare karo.
@a Factory function mein `let` variable rakho aur sirf methods wala object return karo; variable ko bahar se chhoone ka koi syntax nahi. ES2022 `#field` bhi true privacy deta hai. Farak: class methods prototype pe share hote hain (memory kam), closure-based objects mein har instance ki apni function copies. Mutable private arrays/objects return karte waqt copy do.
:::

::: card
@q Module pattern kya hai aur ES modules se kaise related hai?
@a IIFE jo private locals rakhe aur public API ka object return kare; ek hi baar chalta hai, toh singleton. Revealing module pattern: saare functions private likho, end mein chosen ko expose karo. ES modules native version hain: module scope private, `export` public, module ek baar evaluate hota hai.
:::

::: card
@q Function factory kya hai? Real examples?
@a Function jo config leke naya specialised function return kare, aur closure config yaad rakhe: `makeMultiplier(2)`, `makeRangeValidator(18, 60)`, `makeLogger('api')`. Real life: Express/Next middleware factories (`rateLimit({ max })`), Redux action creators, React handlers `onClick={() => remove(id)}`.
:::

::: card
@q Ek hi call se bane do functions environment share karte hain?
@a Haan. Same call (ya same `let` loop iteration) ke saare inner functions ek hi environment dekhte hain: `toggle` ne `on` badla toh `isOn` ko dikhega. Alag calls = alag environments. V8 mein iska side effect: ek closure ka use kiya bada object same scope ke doosre closures bhi zinda rakhte hain.
:::

::: card
@q `once(fn)` implement karo. Kin baaton ka dhyaan?
@a Closure mein `called` flag aur `result`. Pehli call pe `called = true`, `result = fn.apply(this, args)`, phir `fn = null` (memory free). Baad mein `result` return. Dhyaan: `result === undefined` ko flag mat banao (fn undefined return kar sakta hai); `this` aur args forward karo, isliye wrapper normal function; throw pe retry chahiye ya nahi, ye decide karo.
:::

::: card
@q `memoize(fn)` implement karo. Pitfalls?
@a Closure mein `Map` cache; key = `JSON.stringify(args)` ya custom keyFn; hit pe cached value, miss pe `fn.apply(this, args)` aur store. Pitfalls: recursive function ko memoized wrapper call karna chahiye; JSON key object order pe depend karta hai; cache unbounded (LRU/TTL/WeakMap); sirf pure functions; async mein rejected promise cache se hatao.
:::

::: card
@q Generic `curry(fn)` kaise likhoge?
@a `curried(...args)`: agar `args.length >= fn.length` toh `fn.apply(this, args)`, warna ek function return karo jo `curried(...args, ...more)` call kare. Args ko mutate mat karo (naya array banao) taaki partially applied functions reusable rahein. Limitation: `fn.length` default params, rest params aur `arguments` ko count nahi karta, toh arity optional parameter ke roop mein lo.
:::

::: card
@q Currying aur partial application mein farak?
@a Currying n-argument function ko ek-ek argument wali chain banata hai: `f(a)(b)(c)`, jab tak saare args na milein. Partial application kuch args ek baar mein fix karke baaki ke liye ek normal function deta hai: `g = partial(f, a, b); g(c)`. Built-in partial: `f.bind(null, a, b)`. Dono closures se args yaad rakhte hain.
:::

::: card
@q `sum(1)(2)(3)()` kaise implement karoge?
@a `function sum(a) { return (b) => b === undefined ? a : sum(a + b); }`. Har call naya closure banata hai jisme running total hai; khali call pe total return. Variant: `valueOf`/`toString` override karke bina `()` ke number jaisa behave karwana, par explicit empty call zyada clear hai.
:::

::: card
@q Stale closure kya hai? React mein kaise hota hai?
@a Callback ne purane scope ki values pakad rakhi hain jabki naya data aa chuka hai. React mein har render ek naya function call hai jiska apna `count` const hai; `useEffect(..., [])` ka interval callback render #1 ka closure hai, toh hamesha `count = 0` dekhta hai. Fixes: functional update `setCount(c => c + 1)`, sahi deps array, `useRef` for latest value, ya React 19.2 ka `useEffectEvent`.
:::

::: card
@q Closures memory leak kaise karte hain?
@a Closure ka environment tab tak zinda jab tak closure reachable. Leaks: clear na kiya `setInterval`, remove na kiya event listener, unbounded memoize cache, aur bade objects jo sirf ek field ke liye capture hue. V8 mein ek scope ke saare closures ek context share karte hain, toh ek closure ka bada object doosra bhi bachaye rakhta hai. Fix: cleanup functions, AbortController, sirf zaroori data capture karo, WeakMap/LRU; heap snapshot ke Retainers mein dhundho.
:::

::: card
@q JS closures aur Java lambdas mein capture ka farak?
@a Java lambda sirf final/effectively final locals capture karta hai, value copy karke; capture ke baad badalna compile error. Mutable state ke liye `AtomicInteger`/array/field. JS closure live binding pakadta hai, andar-bahar dono badal sakte hain, kyunki environment heap pe hai aur JS single-threaded hai. Java ki choice data races aur stack lifetime ki wajah se hai.
:::

::: card
@q Kya closure `this` bhi capture karta hai?
@a Normal function nahi: `this` variable nahi hai, call site se decide hota hai, toh returned inner function plain call pe `globalThis` (sloppy) ya `undefined` (strict) deta hai. Arrow function apna `this` nahi rakhta aur enclosing scope ka `this` lexically use karta hai, jaise closure variable ko. Isliye callbacks mein arrow functions ya `bind`.
:::

::: card
@q `const { name } = obj` ya `{ name }` property aur closure mein kya farak hai?
@a Destructuring/property shorthand us waqt ki value copy karta hai; baad mein variable badla toh property purani rahegi. Closure (`() => name`) live binding padhta hai. Isliye stores getter function dete hain (`getState()`), aur React mein state ko render-time snapshot samjho.
:::

::: card
@q `setTimeout` loop bug ka React/real-world version kya hai?
@a Koi bhi callback jo baad mein chale aur shared mutable binding padhe: loop mein `var` se bane click handlers (sab last index dekhte hain), ya ek baar register hua listener/interval jo purane render ka snapshot padhe. Root cause dono mein same: callback ka environment woh nahi jo tum soch rahe ho.
:::

::: quiz
@q `let x = 1; const f = () => x; x = 2; console.log(f());` kya print karega?
@options
- `1`
- `2`
- `undefined`
- ReferenceError
@answer 2
@explain Closure variable ki binding pakadta hai, value ki copy nahi. Call ke waqt `x` 2 hai.
:::

::: quiz
@q `for (var i = 0; i < 3; i++) setTimeout(() => console.log(i));` ka output?
@options
- `0 1 2`
- `3 3 3`
- `2 2 2`
- `undefined` teen baar
@answer 2
@explain Ek hi function-scoped `i` hai jo teeno callbacks share karte hain. Callbacks loop khatam hone ke baad chalte hain, jab `i` 3 hai.
:::

::: quiz
@q Upar wala bug fix karne ke liye inme se kaunsa kaam **nahi** karega?
@options
- `var` ki jagah `let`
- Callback ko IIFE mein wrap karke `i` ko parameter banana
- `setTimeout(fn, 0, i)` aur callback mein parameter use karna
- Loop se pehle `let i;` declare karke `for (i = 0; i < 3; i++)` likhna
@answer 4
@explain Loop ke bahar declared `let` ek hi shared binding hai; per-iteration binding sirf `for (let i = ...)` ke header mein declare karne pe milta hai.
:::

::: quiz
@q `function c() { let n = 0; return () => ++n; } const a = c(), b = c(); a(); a(); console.log(a() + b());`
@options
- `2`
- `4`
- `3`
- `5`
@answer 2
@explain `a` aur `b` alag calls se bane, alag environments. `a()` teesri baar 3 deta hai, `b()` pehli baar 1. Total 4.
:::

::: quiz
@q `const add = (a, b = 5) => a + b;` aur fn.length-based generic `curry`. `curry(add)(1)` kya return karega?
@options
- Ek function jo `b` ka intezaar kare
- `6`
- `NaN`
- TypeError
@answer 2
@explain `add.length` 1 hai, kyunki default wala param count nahi hota. Ek arg milte hi curry `add(1)` chala deta hai: 1 + 5 = 6.
:::

::: quiz
@q React mein `useEffect(() => { const id = setInterval(() => setCount(count + 1), 1000); return () => clearInterval(id); }, [])`. Count screen pe kya dikhega?
@options
- 0, 1, 2, 3... har second badhega
- 0, phir 1, phir 1 pe atak jaayega
- Hamesha 0
- Infinite re-render error
@answer 2
@explain Effect sirf pehle render pe bana, toh callback render #1 ke `count = 0` ka closure hai. Har tick `setCount(1)`; pehli baar badla, phir same value. Fix: `setCount(c => c + 1)` ya `[count]` deps.
:::

::: quiz
@q Closure-based `once` mein pehli call ke baad `fn = null` kyun karte hain?
@options
- Taaki doosri call TypeError de
- Taaki `fn` aur uske captured objects garbage collect ho sakein
- Strict mode ki requirement hai
- `this` ko reset karne ke liye
@answer 2
@explain Wrapper zinda hai toh uska environment zinda hai, aur usme `fn` ka reference bhi. `fn` ki ab zaroorat nahi, toh reference chhodne se woh aur jo kuch usne capture kiya, sab free ho sakta hai.
:::

::: quiz
@q Java mein `int count = 0; Runnable r = () -> count++;` compile kyun nahi hota, jabki JS mein `let count = 0; const r = () => count++;` chal jaata hai?
@options
- Java mein lambdas variables capture hi nahi kar sakte
- Java lambda value copy karta hai aur sirf effectively final locals allow karta hai; JS closure heap pe rakhe live binding ko pakadta hai
- JS mein `count` global ban jaata hai
- Java mein `++` operator lambda mein allowed nahi
@answer 2
@explain Java locals stack frame mein hote hain aur lambda frame se zyada jee sakta hai (doosre thread pe bhi), toh Java copy leta hai aur badalna mana karta hai. JS environment record heap pe hai aur JS single-threaded hai, toh live binding safe hai.
:::

::: quiz
@q V8 mein ek function ke andar `const big = hugeArray; const useBig = () => big.length; const small = () => 1; return small;`. Kya `big` GC ho sakta hai jab tak `small` zinda hai?
@options
- Haan, kyunki `small` `big` ko use nahi karta
- Nahi, kyunki same scope ke closures ek hi context share karte hain aur `big` us context mein hai
- Haan, kyunki `useBig` return nahi hua
- Nahi, kyunki `const` kabhi GC nahi hota
@answer 2
@explain `useBig` ne `big` use kiya, toh V8 ne use shared context mein rakha. `small` usi context ko reference karta hai, toh `big` zinda rehta hai. Fix: kaam ke baad `big = null` (let ho toh) ya bada data closure scope se bahar rakho.
:::

::: quiz
@q `function makeUser() { let name = 'guest'; return { name, getName: () => name, setName: n => { name = n; } }; }` ke baad `u.setName('asha'); console.log(u.name, u.getName());`
@options
- `asha asha`
- `guest guest`
- `guest asha`
- `asha guest`
@answer 3
@explain `{ name }` creation ke waqt ki value property mein copy karta hai. `getName` closure live binding padhta hai jo `setName` ne badli.
:::
