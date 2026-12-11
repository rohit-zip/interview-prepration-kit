# Promises & combinators

[Event loop chapter](#/topic/js-06) mein tumne dekha ki promise callbacks microtasks hain. Ab promise ko as an object samjhte hain: ye "future value" ka ek dabba hai jo ek baar settle hota hai, aur jiske upar `then` lagake tum pipeline banate ho. Java side se aaye ho toh ye `CompletableFuture` ka JS cousin hai ([mt-08](#/topic/mt-08)), bas ek thread pe. Interviews mein promises do tarah se aate hain: theory ("resolved aur fulfilled mein kya farak hai?", "`Promise.all` vs `allSettled`?") aur coding ("`runWithLimit(tasks, k)` likho", "retry with backoff likho", "callback API ko promisify karo"). Aage: promise kyun bana (callback hell, inversion of control), states aur "resolved = locked in", executor sync kyun chalta hai, `then`/`catch`/`finally` naya promise kyun dete hain, flattening (Java ka `thenApply` vs `thenCompose`), thenables, error propagation aur `catch` ki placement, `finally` ke rules, unhandled rejections, chaaron combinators ek table mein (empty array ke saath bhi), `Promise.withResolvers` aur `Promise.try`, promisify, timeout with `race`, sequential vs parallel, retry with backoff, concurrency-limited pool, promise memoization, aur traps. Combinators ke **polyfills** [js-12](#/topic/js-12) mein hain, aur `async/await` ki depth [js-08](#/topic/js-08) mein. Saare `js run` examples Node 22 pe chalaye gaye hain; output Node ke `console.log` format mein hai.

## Promise kyun bana

### Callback hell

Promises se pehle async ka ek hi tareeka tha: function ko callback de do. Node ka convention "error-first" callback tha: `cb(err, result)`. Teen dependent steps aise dikhte the:

```js run
// Fake async APIs in Node's error-first callback style
function getUser(id, cb) { setTimeout(() => cb(null, { id, name: 'Asha' }), 30); }
function getOrders(user, cb) { setTimeout(() => cb(null, [{ id: 7, total: 499 }]), 30); }
function getInvoice(order, cb) {
  setTimeout(() => (order.id === 7 ? cb(null, `INV-${order.id}`) : cb(new Error('no invoice'))), 30);
}

getUser(1, (err, user) => {
  if (err) return console.log('failed:', err.message);
  getOrders(user, (err, orders) => {
    if (err) return console.log('failed:', err.message);
    getInvoice(orders[0], (err, invoice) => {
      if (err) return console.log('failed:', err.message);
      console.log(`${user.name} -> order ${orders[0].id} -> ${invoice}`);
    });
  });
});
```

```output
Asha -> order 7 -> INV-7
```

Problems: code right ki taraf khisakta jaata hai ("pyramid of doom"), har level pe `if (err)` dohrana padta hai, ek bhool gaye toh error gayab, aur sync `throw` callback ke andar kisi `try/catch` tak nahi pahunchta ([js-06 Trap 1](#/topic/js-06)).

### Inversion of control

Badi problem trust ki hai. Callback dete hi tum control **doosre ke code** ko de dete ho. Woh tumhara callback do baar call kar de, kabhi na kare, sync call kar de ya error nigal le, tum kuch nahi kar sakte. Ek buggy payment SDK socho:

```js run
// A buggy third-party SDK: it calls back twice after a retry
function chargeCard(amount, cb) {
  setTimeout(() => cb(null, 'charged ' + amount), 10);
  setTimeout(() => cb(null, 'charged ' + amount + ' (retry)'), 20);
}

let emails = 0;
chargeCard(999, (err, msg) => {
  emails++;
  console.log('callback:', msg, '-> receipt emails sent:', emails);
});

// The same SDK wrapped in a promise: a promise settles only once
const charged = new Promise((resolve, reject) => {
  chargeCard(999, (err, msg) => (err ? reject(err) : resolve(msg)));
});
charged.then(msg => console.log('promise :', msg, '(the second call was ignored)'));
```

```output
callback: charged 999 -> receipt emails sent: 1
promise : charged 999 (the second call was ignored)
callback: charged 999 (retry) -> receipt emails sent: 2
```

Promise ye trust wapas deta hai. Guarantees:

- Ek promise **sirf ek baar settle** hota hai: pehla `resolve`/`reject` jeetta hai, baaki ignore.
- `then` callbacks **hamesha async** (microtask) chalte hain, kabhi sync nahi, chahe promise pehle se settled ho.
- Har registered callback ek baar chalta hai, registration order mein.
- Errors (`throw` ho ya `reject`) chain mein neeche bahte hain jab tak koi `catch` na mile.
- Promise ek **value** hai: return kar sakte ho, array mein rakh sakte ho, combinators ko de sakte ho.

## States aur "resolved" ka asli matlab

| State | Matlab | Badal sakta hai? |
|---|---|---|
| **pending** | Abhi result nahi | Haan, ek baar |
| **fulfilled** | Value aa gayi | Kabhi nahi |
| **rejected** | Reason (aam taur pe `Error`) aa gaya | Kabhi nahi |

**Settled** = fulfilled ya rejected (pending nahi). Ab tricky word: **resolved**. Interview mein "resolved = fulfilled" bologe toh galat hai. Resolved ka matlab hai **promise ka fate lock ho gaya**: ya toh woh settle ho chuka hai, ya kisi doosre promise/thenable ko follow kar raha hai. Resolved promise abhi bhi **pending** ho sakta hai, aur baad mein **rejected** bhi ho sakta hai:

```js run
const { inspect } = require('node:util');

let rejectInner;
const inner = new Promise((_, reject) => { rejectInner = reject; });

let resolveOuter;
const outer = new Promise(resolve => { resolveOuter = resolve; });

resolveOuter(inner);                      // outer is now "resolved": it follows inner
resolveOuter('something else');           // ignored: the fate is already locked in
console.log('outer after resolve(inner):', inspect(outer));

rejectInner(new Error('inner failed'));
outer.catch(e => console.log('outer was "resolved", yet it rejected with:', e.message));
```

```output
outer after resolve(inner): Promise { <pending> }
outer was "resolved", yet it rejected with: inner failed
```

`resolve(x)` ka matlab hai "mera result `x` jaisa hoga". `x` plain value hai toh fulfilled; `x` promise/thenable hai toh uske saath chalega. Isiliye spec ki terminology hai: resolve function ko "resolve" kehte hain, "fulfill" nahi. `reject(x)` mein aisa nahi hota: `x` promise ho tab bhi woh hi reason ban jaata hai.

### Executor sync chalta hai, aur resolve ek hi baar

`new Promise(executor)` executor ko **turant, synchronously** chalata hai. Async sirf `then` callbacks hain.

```js run
console.log('1. before new Promise');
const p = new Promise((resolve, reject) => {
  console.log('2. executor runs synchronously');
  resolve('first');
  console.log('3. code after resolve still runs (resolve is not return)');
  resolve('second');                 // ignored
  reject(new Error('too late'));     // ignored
});
p.then(v => console.log('5. then got:', v));
console.log('4. after new Promise');

const boom = new Promise(() => {
  throw new Error('thrown inside executor');   // becomes a rejection, not a crash
});
boom.catch(e => console.log('6. caught:', e.message));
```

```output
1. before new Promise
2. executor runs synchronously
3. code after resolve still runs (resolve is not return)
4. after new Promise
5. then got: first
6. caught: thrown inside executor
```

Do lessons: `resolve` function se bahar nahi nikalta (`return resolve(x)` likho agar aage ka code nahi chalana), aur executor ke andar sync `throw` khud rejection ban jaata hai. Par executor ke andar **async callback** se throw kiya (jaise `setTimeout` ke andar), toh woh promise tak nahi pahunchta (Trap 8).

## `then`, `catch`, `finally` hamesha naya promise dete hain

`p.then(onFulfilled, onRejected)` callbacks register karta hai aur ek **naya promise** return karta hai, jiska fate callback ke result se tay hota hai:

| Callback kya karta hai | Naya promise |
|---|---|
| Value return kare (`return 5`) | Us value se fulfilled |
| Kuch return na kare | `undefined` se fulfilled |
| Throw kare | Us error se rejected |
| Promise/thenable return kare | Us promise ko follow karega (flatten) |
| Matching callback hi nahi (fulfilled pe sirf `catch`) | Pichhla result as-is aage (pass-through) |

`catch(fn)` bas `then(undefined, fn)` hai.

```js run
const p = Promise.resolve(2);
const q = p.then(x => x * 10);
console.log('p === q ?', p === q);

p.then(x => x * 10)            // 20
  .then(x => { x + 1; })       // forgot "return": next step gets undefined
  .then(x => {
    console.log('after the missing return:', x);
    return 'ok';
  })
  .catch(() => 'never runs')   // no error: skipped, 'ok' passes through
  .then(x => console.log('pass-through:', x));
```

```output
p === q ? false
after the missing return: undefined
pass-through: ok
```

### Chaining vs branching

`p.then(a).then(b)` ek **chain** hai: `b` ko `a` ka result milta hai. `p.then(a); p.then(b);` **branching** hai: dono ko `p` ka hi result milta hai, aur ek ka error doosre ko affect nahi karta.

```js run
const price = Promise.resolve(100);

price.then(p => p * 2).then(p => console.log('chain:  ', p));     // 200
price.then(p => p + 1);                                            // a separate branch
price.then(p => console.log('branch: ', p));                       // still 100
```

```output
branch:  100
chain:   200
```

## Promise return karo toh flatten hota hai

`then` callback ne promise return kiya toh chain **us promise ka intezaar** karti hai aur uski value aage deti hai. Promise ke andar promise kabhi nahi milta:

```js run
const findUser = id => new Promise(r => setTimeout(() => r({ id, name: 'Asha' }), 20));
const findOrders = user => new Promise(r => setTimeout(() => r([`order-of-${user.name}`]), 20));

findUser(7)
  .then(user => findOrders(user))      // returns a promise ...
  .then(orders => console.log('orders:', orders));   // ... but we get the array, not a promise

Promise.resolve(Promise.resolve(Promise.resolve('deep')))
  .then(v => console.log('nested promises collapse to:', v));
```

```output
nested promises collapse to: deep
orders: [ 'order-of-Asha' ]
```

Java mein ye do methods the ([mt-08](#/topic/mt-08)): `thenApply` (map) aur `thenCompose` (flatMap). JS ka `then` dono hai: return value promise jaisi dikhi toh flatten, warna map. Isliye `CompletableFuture<CompletableFuture<T>>` jaisi galti JS mein ho hi nahi sakti, par flip side: tum "promise ka promise" chahte bhi ho toh nahi bana sakte.

| JS | Java `CompletableFuture` | Note |
|---|---|---|
| `then(v => value)` | `thenApply` | map |
| `then(v => promise)` | `thenCompose` | flatMap, JS mein automatic |
| `catch(e => value)` | `exceptionally` | recover |
| `then(onOk, onErr)` | `handle` (lagbhag) | dono cases ek jagah |
| `finally(() => ...)` | `whenComplete` | observe; JS mein callback ko value/error nahi milta |
| `Promise.resolve(v)` / `Promise.reject(e)` | `completedFuture` / `failedFuture` | |
| `Promise.all` | `allOf` | JS fail-fast hai aur values deta hai; Java `allOf` `Void` deta hai aur sabka wait karta hai |
| `Promise.race` | `anyOf` | Dono "pehla settle", failure bhi jeet sakti hai |
| `Promise.any` | Seedha equivalent nahi | Pehla **success** |
| `Promise.withResolvers()` | `new CompletableFuture<>()` + `complete` | Bahar se resolve |
| Callback kis thread pe | Hamesha ek hi JS thread, microtask | `thenApply` vs `thenApplyAsync` ka thread confusion yahan nahi |

## Thenables aur `Promise.resolve`

Promise machinery sirf native promises nahi, koi bhi **thenable** (jis object pe `then` method ho) adopt karti hai. Isi se purani libraries (jQuery Deferred, Bluebird) aur native promises mix ho paaye.

```js run
const native = Promise.resolve(1);
console.log('Promise.resolve(native) === native ?', Promise.resolve(native) === native);

const thenable = {
  then(onFulfilled) {
    console.log('  our then() was called by the promise machinery');
    onFulfilled(42);
  },
};
Promise.resolve(thenable).then(v => console.log('adopted thenable value:', v));

// Accidental thenable: any object with a "then" function gets adopted, not passed as data
const config = { name: 'app', then() { /* never calls back */ } };
Promise.resolve(config).then(() => console.log('never printed: the promise stays pending'));
console.log('sync end');
```

```output
Promise.resolve(native) === native ? true
sync end
  our then() was called by the promise machinery
adopted thenable value: 42
```

Teen baatein:

- `Promise.resolve(nativePromise)` wahi object return karta hai (naya wrap nahi).
- Thenable ka `then` ek **microtask mein** call hota hai (sync nahi), isliye `sync end` pehle chhapa.
- Kisi data object pe `then` naam ki method rakhi toh `resolve`/`await` use adopt karne ki koshish karenge. Kuch query builders jaan-boojh ke thenable hote hain (`await query` query chala deta hai); apne objects mein `then` naam se bacho.

## Error propagation

Rejection chain mein neeche bahta hai aur beech ke saare fulfilled-handlers skip hote hain, jab tak koi rejection-handler (`catch` ya `then` ka doosra argument) na mile. Bilkul `try` block jaisa:

```js run
Promise.resolve('order-42')
  .then(id => {
    console.log('1. validate', id);
    throw new Error('payment declined');     // same as returning Promise.reject(...)
  })
  .then(() => console.log('2. never runs: skipped'))
  .then(() => console.log('3. never runs: skipped'))
  .catch(e => {
    console.log('4. catch:', e.message);
    return 'show retry button';               // recovered: the chain is fulfilled again
  })
  .then(v => console.log('5. continues with:', v))
  .catch(() => console.log('6. not reached, nothing failed after step 4'));
```

```output
1. validate order-42
4. catch: payment declined
5. continues with: show retry button
```

### `catch` ki placement

`catch` sirf apne **upar** wale errors pakadta hai. Teen common shapes:

```js run
const fail = () => Promise.reject(new Error('fetch failed'));

// A. catch at the end: catches errors from fetch AND from the success handler
fail().then(v => v.toUpperCase()).catch(e => console.log('A caught:', e.message));

// B. then(onOk, onErr): onErr does NOT catch an error thrown by onOk
Promise.resolve(null)
  .then(
    v => v.toUpperCase(),                                  // throws TypeError
    e => console.log('B onErr: never called for that')
  )
  .catch(e => console.log('B: escaped to the next catch ->', e.constructor.name));

// C. catch in the middle, then continue: a fallback value for later steps
fail()
  .catch(() => 'cached value')
  .then(v => console.log('C continued with:', v));

// Rethrow: handle part of it (log), keep the chain rejected
fail()
  .catch(e => { console.log('D logged, rethrowing'); throw e; })
  .then(() => console.log('D never'))
  .catch(e => console.log('D outer handler got:', e.message));
```

```output
D logged, rethrowing
A caught: fetch failed
B: escaped to the next catch -> TypeError
C continued with: cached value
D outer handler got: fetch failed
```

Rule of thumb: **ek `catch` chain ke end mein** (A) almost hamesha sahi hai. Middle `catch` (C) tab jab sach mein recover karke aage badhna ho. `then(ok, err)` (B) tab jab tumhe specifically sirf upstream ka error handle karna ho, success handler ka nahi.

::: tip
Hamesha `Error` objects se reject karo (`reject(new Error('...'))`, `throw new Error(...)`), strings ya plain objects se nahi. `Error` ke saath stack trace aata hai, aur `e.message`, `instanceof` checks aur logging tools sab expect karte hain ki reason ek `Error` hai. ES2022 se `new Error('msg', { cause: original })` se original error bhi saath rakh sakte ho.
:::

## `finally`: value pass-through, par throw override karta hai

`finally(fn)` cleanup ke liye hai (spinner band karo, connection release karo). Rules:

- `fn` ko **koi argument nahi** milta (success hai ya failure, pata nahi chalta).
- `fn` ka return value **ignore** hota hai; original value ya rejection as-is aage jaata hai.
- `fn` ne promise return kiya toh chain uska **wait** karti hai (async cleanup).
- Par `fn` ne **throw** kiya ya **rejected promise** return kiya, toh woh naya error original result ko replace kar deta hai.

```js run
const ok = Promise.resolve('data');
const bad = Promise.reject(new Error('original error'));

ok.finally(() => 'ignored').then(v => console.log('1.', v));
bad.finally(() => 'ignored').catch(e => console.log('2.', e.message));
ok.finally(() => { throw new Error('cleanup failed'); }).catch(e => console.log('3.', e.message));
bad.finally(() => Promise.reject(new Error('cleanup rejected'))).catch(e => console.log('4.', e.message));
ok.finally(() => new Promise(r => setTimeout(r, 20)))
  .then(v => console.log('5.', v, '(after waiting for async cleanup)'));
```

```output
3. cleanup failed
1. data
2. original error
4. cleanup rejected
5. data (after waiting for async cleanup)
```

Output ka order 1-5 nahi hai, kyunki pass-through ke liye `finally` andar ek extra promise step banata hai, jabki throw wala case seedha reject hota hai; ye tick-level detail hai, isme mat atko. Case 4 dekho: original error kho gaya. Java ke `try/finally` mein bhi `finally` se throw karo toh original exception chhup jaata hai; same lesson: cleanup code ko throw mat karne do.

## Unhandled rejections

Rejected promise jiska koi handler nahi, woh "unhandled rejection" hai. Kab report hota hai: jab microtasks drain ho jaayein aur tab tak kisi ne handler na lagaya ho.

- **Node**: v15 se default mode `throw` hai: unhandled rejection uncaught exception ki tarah treat hota hai aur process **exit code 1 ke saath crash** hota hai (agar `unhandledRejection` listener na ho). Pehle sirf warning aati thi.
- **Browser**: `window` pe `unhandledrejection` event fire hota hai, console mein "Uncaught (in promise)" error dikhta hai, page chalta rehta hai. Baad mein handler laga toh `rejectionhandled` event.

```js run
process.on('unhandledRejection', (reason) => {
  console.log('unhandledRejection event:', reason.message);
});

Promise.reject(new Error('nobody handles me'));

const handled = Promise.reject(new Error('handled in time'));
handled.catch(e => console.log('caught:', e.message));

console.log('sync end');
```

```output
sync end
caught: handled in time
unhandledRejection event: nobody handles me
```

Pehla rejection kisi ne nahi pakda, toh microtasks ke baad event aaya. Production mein ye listener **logging/alerting** ke liye lagate hain, recover karne ke liye nahi; Node mein aksar log karke process ko restart hone dete hain kyunki state ka bharosa nahi.

```js
// Browser: global safety net for logging
window.addEventListener('unhandledrejection', (event) => {
  reportToMonitoring(event.reason);   // send to your error tracker
  // event.preventDefault();          // would hide the default console error
});
```

::: warn
Sabse common source: **floating promise**. `then` ke andar promise banaya par `return` nahi kiya, ya `async` function call kiya par `await`/`catch` nahi lagaya (`saveDraft();`). Error kahin nahi jaata, aur Node mein process gir sakta hai. ESLint ka `no-floating-promises` (typescript-eslint) aise bugs pakadta hai.
:::

## Combinators: `all`, `allSettled`, `race`, `any`

Chaaron ek iterable lete hain (array, Set, kuch bhi). Andar ki non-promise values `Promise.resolve` se wrap ho jaati hain, toh `[1, p, 'x']` bhi chalega.

| | Kab resolve | Kab reject | Result | Empty `[]` |
|---|---|---|---|---|
| `Promise.all` | Sab fulfill | **Pehla** reject (fail-fast) | Values ka array, **input order** mein | Turant fulfilled `[]` |
| `Promise.allSettled` | Sab settle | **Kabhi nahi** | `{ status: 'fulfilled', value }` / `{ status: 'rejected', reason }` ka array, input order | Turant fulfilled `[]` |
| `Promise.race` | Pehla settle **fulfilled** ho | Pehla settle **rejected** ho | Us pehle wale ki value/reason | **Hamesha pending** |
| `Promise.any` | **Pehla fulfill** | Sab reject | Pehli value; fail pe `AggregateError` (`.errors` input order mein) | Turant rejected `AggregateError` |

Kisi bhi combinator mein baaki promises **cancel nahi** hote; woh chalte rehte hain. Promises mein cancellation ka concept hi nahi hai.

### `Promise.all`: order preserved, fail-fast

```js run
const delay = (ms, value, fail = false) =>
  new Promise((resolve, reject) =>
    setTimeout(() => {
      console.log(`  ${value} settled at ~${ms} ms`);
      fail ? reject(new Error(value + ' failed')) : resolve(value);
    }, ms));

async function main() {
  const values = await Promise.all([delay(150, 'slow'), delay(50, 'fast'), 'plain value']);
  console.log('all ->', values);          // input order, not completion order

  try {
    await Promise.all([delay(150, 'A'), delay(50, 'B', true), delay(100, 'C')]);
  } catch (e) {
    console.log('all rejected early with:', e.message);
  }
  await delay(200, 'later');              // A and C were NOT cancelled: they still settle
}
main();
```

```output
  fast settled at ~50 ms
  slow settled at ~150 ms
all -> [ 'slow', 'fast', 'plain value' ]
  B settled at ~50 ms
all rejected early with: B failed
  C settled at ~100 ms
  A settled at ~150 ms
  later settled at ~200 ms
```

`B` 50 ms pe fail hua aur `all` turant reject ho gaya, par `C` aur `A` baad mein bhi settle hue. Agar woh payment ya DB writes the, toh woh ho chuke honge. Note: `all` ke reject hone ke baad baaki promises ke rejections bhi "handled" maane jaate hain (`all` ne unpe handler lagaya hua hai), toh woh unhandled rejection nahi banate.

### `Promise.allSettled`: sabka result, kabhi reject nahi

Dashboard pe 5 widgets: ek ka API fail ho toh baaki 4 dikhne chahiye. Yahan `all` galat hai, `allSettled` sahi:

```js run
const api = (name, ms, fail) =>
  new Promise((resolve, reject) =>
    setTimeout(() => (fail ? reject(new Error(`${name} 503`)) : resolve(`${name} data`)), ms));

Promise.allSettled([api('sales', 30), api('traffic', 60, true), api('orders', 90)])
  .then(results => {
    for (const r of results) {
      console.log(r.status === 'fulfilled' ? `ok    ${r.value}` : `error ${r.reason.message}`);
    }
    const ok = results.filter(r => r.status === 'fulfilled').map(r => r.value);
    console.log('render', ok.length, 'of', results.length, 'widgets');
  });
```

```output
ok    sales data
error traffic 503
ok    orders data
render 2 of 3 widgets
```

### `Promise.race`: pehla settle (failure bhi jeet sakti hai)

```js run
const after = (ms, value, fail) =>
  new Promise((resolve, reject) => setTimeout(() => (fail ? reject(new Error(value)) : resolve(value)), ms));

Promise.race([after(100, 'mirror-1'), after(50, 'mirror-2')])
  .then(v => console.log('race winner:', v));

Promise.race([after(100, 'mirror-1'), after(50, 'mirror-2 crashed', true)])
  .then(v => console.log('never'), e => console.log('race rejected first:', e.message));
```

```output
race winner: mirror-2
race rejected first: mirror-2 crashed
```

### `Promise.any`: pehla success

```js run
const after = (ms, value, fail) =>
  new Promise((resolve, reject) => setTimeout(() => (fail ? reject(new Error(value)) : resolve(value)), ms));

Promise.any([after(30, 'cdn-1 down', true), after(80, 'cdn-2'), after(120, 'cdn-3')])
  .then(v => console.log('any: first success ->', v));

Promise.any([after(30, 'cdn-1 down', true), after(60, 'cdn-2 down', true)])
  .catch(e => {
    console.log('any:', e.constructor.name, '-', e.message);
    console.log('errors (input order):', e.errors.map(x => x.message));
  });
```

```output
any: AggregateError - All promises were rejected
errors (input order): [ 'cdn-1 down', 'cdn-2 down' ]
any: first success -> cdn-2
```

`race` ne pehli failure pe reject kar diya tha; `any` failures ko ignore karke pehli success ka intezaar karta hai, aur sab fail hon tabhi `AggregateError`. Use case: kai mirrors/CDNs mein se jo pehle **sahi** jawab de.

### Empty array: favourite interview trap

```js run
Promise.all([]).then(v => console.log('all([])        ->', v));
Promise.allSettled([]).then(v => console.log('allSettled([]) ->', v));
Promise.any([]).catch(e => console.log('any([])        -> rejected:', e.constructor.name));

const r = Promise.race([]);
let settled = false;
r.then(() => { settled = true; }, () => { settled = true; });
setTimeout(() => console.log('race([]) settled after 50 ms?', settled), 50);
```

```output
all([])        -> []
allSettled([]) -> []
any([])        -> rejected: AggregateError
race([]) settled after 50 ms? false
```

Logic: `all` ka matlab "sab fulfill hue" hai, aur khaali set ke liye ye vacuously true hai. `any` ka matlab "koi ek fulfill hua", jo khaali set mein kabhi sach nahi, toh turant reject. `race` mein koi participant hi nahi toh koi jeetega hi nahi: **forever pending**. Real bug: `await Promise.race(list)` jahan `list` filter ke baad khaali ho gayi, aur request hamesha ke liye atak gayi.

::: interview
"`Promise.all` vs `allSettled` vs `race` vs `any` ek line mein": "`all`: sab chahiye, ek bhi fail toh turant fail, results input order mein. `allSettled`: sabka outcome chahiye, kabhi reject nahi. `race`: jo pehle settle ho, success ya failure, jaise timeout. `any`: pehli success chahiye, sab fail hon toh `AggregateError`. Kisi mein baaki promises cancel nahi hote." Empty array wala follow-up bhi taiyaar rakho.
:::

## `Promise.withResolvers` aur `Promise.try`

### `Promise.withResolvers()` (ES2024)

Kabhi resolve/reject ko executor ke **bahar** chahiye: event aane pe resolve karna, ya request-reply map. Pehle ye "deferred" pattern haath se likhte the (`let resolve; new Promise(r => resolve = r)`). Ab:

```js run
const { EventEmitter } = require('node:events');

// Wait for the first matching event, like Java's new CompletableFuture<>() + complete()
function waitFor(emitter, eventName) {
  const { promise, resolve } = Promise.withResolvers();
  emitter.once(eventName, resolve);
  return promise;
}

// Request-reply: correlation id -> pending promise
const pending = new Map();
function sendRequest(id) {
  const deferred = Promise.withResolvers();
  pending.set(id, deferred);
  return deferred.promise;
}
function onReply(id, body, isError) {
  const d = pending.get(id);
  if (!d) return;
  pending.delete(id);
  isError ? d.reject(new Error(body)) : d.resolve(body);
}

const bus = new EventEmitter();
waitFor(bus, 'ready').then(v => console.log('event arrived:', v));
sendRequest('r1').then(v => console.log('reply r1:', v));
sendRequest('r2').catch(e => console.log('reply r2 failed:', e.message));

setTimeout(() => bus.emit('ready', 'db connected'), 10);
setTimeout(() => onReply('r2', 'timeout at broker', true), 20);
setTimeout(() => onReply('r1', '{"ok":true}'), 30);
```

```output
event arrived: db connected
reply r2 failed: timeout at broker
reply r1: {"ok":true}
```

Ye wahi pattern hai jo [mt-08](#/topic/mt-08) mein Java ke Kafka request-reply ke liye `new CompletableFuture<>()` + `complete()` se bana tha.

### `Promise.try(fn)` (ES2025)

Problem: ek function kabhi sync value deta hai, kabhi promise, aur kabhi **sync throw** karta hai. `Promise.resolve(fn())` likha toh sync throw promise chain tak nahi pahunchta, seedha bahar phatta hai. `Promise.try(fn)` `fn` ko turant chalata hai aur har case ko promise mein badal deta hai: return value → fulfilled, promise → follow, sync throw → rejected.

```js
// ES2025. Check runtime support first: Node 22.13 (used for this chapter) does not have it yet.
Promise.try(() => JSON.parse(userInput))     // a sync throw becomes a rejection
  .then(config => applyConfig(config))
  .catch(e => showError(e.message));
```

Purane runtime pe same behaviour:

```js run
const tryPromise = (fn, ...args) => new Promise(resolve => resolve(fn(...args)));

tryPromise(() => JSON.parse('{"theme":"dark"}'))
  .then(cfg => console.log('parsed:', cfg));

tryPromise(() => JSON.parse('{bad json'))
  .catch(e => console.log('sync throw became a rejection:', e.constructor.name));

try {
  Promise.resolve(JSON.parse('{bad json')).catch(() => console.log('never'));
} catch (e) {
  console.log('Promise.resolve(fn()) let it escape synchronously:', e.constructor.name);
}
```

```output
Promise.resolve(fn()) let it escape synchronously: SyntaxError
parsed: { theme: 'dark' }
sync throw became a rejection: SyntaxError
```

Executor ke andar throw rejection ban jaata hai (pichhla section), isliye `new Promise(resolve => resolve(fn()))` kaam karta hai. Farak: `Promise.try` `fn` ko sync chalata hai, `Promise.resolve().then(fn)` ek microtask baad.

## Callback API ko promisify karna

Common coding question: "error-first callback wale function ko promise-returning bana do". Node mein ready-made `util.promisify` hai, aur zyadatar core modules ke promise versions bhi (`node:fs/promises`), par interview mein khud likhna padta hai:

```js run
function promisify(fn) {
  return function (...args) {
    return new Promise((resolve, reject) => {
      fn.call(this, ...args, (err, result) => {     // keep "this" for methods
        if (err) reject(err);
        else resolve(result);
      });
    });
  };
}

// A callback-style API we do not control
function readConfig(name, cb) {
  setTimeout(() => {
    if (name === 'missing.json') cb(new Error(`ENOENT: ${name}`));
    else cb(null, { name, port: 8080 });
  }, 10);
}

const readConfigAsync = promisify(readConfig);
readConfigAsync('app.json').then(cfg => console.log('loaded:', cfg));
readConfigAsync('missing.json').catch(e => console.log('failed:', e.message));

const db = {
  prefix: 'db',
  get(key, cb) { setTimeout(() => cb(null, `${this.prefix}:${key}`), 20); },
};
db.getAsync = promisify(db.get);
db.getAsync('user:1').then(v => console.log('method kept this ->', v));
```

```output
loaded: { name: 'app.json', port: 8080 }
failed: ENOENT: missing.json
method kept this -> db:user:1
```

Details jo interviewer dekhta hai: callback **aakhri** argument hai; `err` truthy ho toh reject; `this` preserve karna (method ke liye `fn.call(this, ...)`, isliye arrow function nahi, `function` return kiya); aur promise ek hi baar settle hota hai toh double-callback wali SDK bhi safe ho gayi. `util.promisify` aur bhi cheezein handle karta hai (jaise functions jo custom promisified version declare karte hain), toh real code mein wahi use karo.

## Timeout with `race`, aur woh kaam kyun nahi rokta

```js run
function withTimeout(promise, ms) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`timed out after ${ms} ms`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer)); // no leftover timer
}

function slowReport() {
  return new Promise(resolve =>
    setTimeout(() => {
      console.log('  slowReport finished anyway (work was not cancelled)');
      resolve('report');
    }, 150));
}

withTimeout(slowReport(), 50)
  .then(v => console.log('got', v))
  .catch(e => console.log('caller sees:', e.message));

withTimeout(Promise.resolve('fast'), 50).then(v => console.log('fast path:', v));
```

```output
fast path: fast
caller sees: timed out after 50 ms
  slowReport finished anyway (work was not cancelled)
```

Caller ko 50 ms pe timeout mil gaya, par report 150 ms pe phir bhi bani. `race` sirf **intezaar** khatam karta hai, kaam nahi; Java ke `orTimeout` jaisa hi ([mt-08](#/topic/mt-08)). Asli cancellation ke liye kaam ko cancellable banana padta hai: `fetch` aur bahut si Node APIs `AbortSignal` leti hain (`AbortSignal.timeout(ms)` bhi hai). Detail [js-08](#/topic/js-08) mein. `finally(clearTimeout)` mat bhoolna: warna har call ek timer chhod jaata hai (Node process utni der zinda rehta hai).

## Sequential vs parallel

Independent kaam ko ek ke baad ek chalana sabse common performance bug hai. Time print karne ki jagah events ka order dekho:

```js run
const log = [];
const job = (name, ms) => () =>
  new Promise(resolve => {
    log.push(`start ${name}`);
    setTimeout(() => { log.push(`end ${name}`); resolve(name); }, ms);
  });
const jobs = [job('A', 60), job('B', 20), job('C', 40)];

async function main() {
  // Sequential with reduce: each job starts after the previous one finishes
  const seq = await jobs.reduce(
    (chain, run) => chain.then(results => run().then(r => [...results, r])),
    Promise.resolve([])
  );
  console.log('sequential:', log.join(', '), '->', seq);

  log.length = 0;
  // Parallel: start all first (calling run() starts the work), then wait for all
  const par = await Promise.all(jobs.map(run => run()));
  console.log('parallel:  ', log.join(', '), '->', par);
}
main();
```

```output
sequential: start A, end A, start B, end B, start C, end C -> [ 'A', 'B', 'C' ]
parallel:   start A, start B, start C, end B, end C, end A -> [ 'A', 'B', 'C' ]
```

Sequential mein kul time ≈ 60 + 20 + 40, parallel mein ≈ max = 60. Dono mein results input order mein. Yaad rakho: promise **banate hi** kaam shuru ho jaata hai; `Promise.all` kaam start nahi karta, sirf intezaar karta hai. Isiliye jobs ko functions (`() => promise`) ki tarah rakha, taaki start kab ho woh hum decide karein. Sequential sahi tab hai jab steps dependent hon, ya order zaroori ho (migrations), ya rate limit ho. `for...of` + `await` wala sequential version [js-08](#/topic/js-08) mein.

## Retry with exponential backoff

Flaky network call ko kuch baar retry karo, har baar zyada intezaar ke saath (100, 200, 400 ms...), taaki struggling server pe aur load na pade:

```js run
const sleep = ms => new Promise(r => setTimeout(r, ms));

function retry(fn, { retries = 3, baseMs = 10, shouldRetry = () => true } = {}) {
  const attempt = n =>
    fn(n).catch(err => {
      if (n >= retries || !shouldRetry(err)) throw err;   // give up: keep the last error
      const wait = baseMs * 2 ** n;                        // 10, 20, 40 ...
      console.log(`  attempt ${n + 1} failed (${err.message}), retrying in ${wait} ms`);
      return sleep(wait).then(() => attempt(n + 1));
    });
  return attempt(0);
}

// Fails twice, then succeeds
let calls = 0;
const flaky = () => (++calls <= 2 ? Promise.reject(new Error('503')) : Promise.resolve('payload'));

retry(flaky)
  .then(v => console.log('success after', calls, 'calls:', v))
  .then(() => retry(() => Promise.reject(new Error('400 bad request')), {
    shouldRetry: e => !e.message.startsWith('4'),       // do not retry client errors
  }))
  .catch(e => console.log('gave up immediately:', e.message));
```

```output
  attempt 1 failed (503), retrying in 10 ms
  attempt 2 failed (503), retrying in 20 ms
success after 3 calls: payload
gave up immediately: 400 bad request
```

Interview mein ye points bolo: (1) **sirf transient errors** retry karo (5xx, timeout, network), 4xx nahi. (2) Real systems mein **jitter** daalo (`wait * random`), warna hazaar clients ek saath retry karke "thundering herd" banate hain (yahan output deterministic rakhne ke liye nahi daala). (3) Max attempts aur max delay ki cap. (4) Retry wala operation **idempotent** ho, warna payment do baar ([HLD: timeouts, retries, circuit breaker](#/topic/hld-21)).

## Concurrency-limited pool: `runWithLimit(tasks, k)`

Bahut common coding question: "1000 URLs fetch karne hain, par ek waqt mein max `k` requests." `Promise.all(urls.map(fetch))` sab 1000 ek saath chala dega; sequential bahut slow. Beech ka raasta: **k workers**, har worker queue se agla task uthata hai.

```js run
function runWithLimit(tasks, k) {
  const results = new Array(tasks.length);
  let next = 0;

  async function worker() {
    while (next < tasks.length) {
      const i = next++;                 // claim an index (safe: one thread, no await in between)
      results[i] = await tasks[i]();    // keep the input order in results
    }
  }

  const workers = Array.from({ length: Math.min(k, tasks.length) }, worker);
  return Promise.all(workers).then(() => results);
}

// Demo: track how many run at once
let running = 0;
let maxRunning = 0;
const task = (name, ms) => () => {
  running++;
  maxRunning = Math.max(maxRunning, running);
  console.log(`start ${name} (running: ${running})`);
  return new Promise(resolve =>
    setTimeout(() => {
      running--;
      console.log(`  end ${name}`);
      resolve(name.toUpperCase());
    }, ms));
};

runWithLimit([task('a', 200), task('b', 100), task('c', 60), task('d', 120), task('e', 40)], 2)
  .then(res => console.log('results:', res, '| max running:', maxRunning));
```

```output
start a (running: 1)
start b (running: 2)
  end b
start c (running: 2)
  end c
start d (running: 2)
  end a
start e (running: 2)
  end e
  end d
results: [ 'A', 'B', 'C', 'D', 'E' ] | max running: 2
```

Timeline: `a` aur `b` start. `b` 100 ms pe khatam → `c` start (160 pe khatam) → `d` start (280). `a` 200 pe khatam → `e` start (240). Kabhi 2 se zyada nahi chale, aur results **input order** mein hain, completion order mein nahi. Follow-ups jo aa sakte hain:

- **Fail-fast**: ek task reject hua toh `Promise.all(workers)` reject ho jaayega (upar wala code yahi karta hai), par baaki workers apna current task khatam karke agla bhi utha lenge. Rokna ho toh ek `failed` flag rakho jo `while` check kare.
- **Saare outcomes chahiye**: har task ko `try/catch` mein lapeto aur `{ status, value/reason }` store karo (allSettled jaisa).
- **Ye `.then` style mein** likhna ho toh: ek `launchNext()` function jo index claim karke task chalaye aur `.then(launchNext)` kare, plus total completed ka counter.
- Libraries: `p-limit` jaise packages yahi karte hain.

::: interview
Is question mein interviewer teen cheezein dekhta hai: limit kabhi cross nahi hoti, results ka order input jaisa hai, aur empty array / `k > tasks.length` pe code atakta nahi (`Math.min` aur empty `Promise.all([])` turant resolve). Index claim (`next++`) aur `await` ek hi sync step mein nahi, par JS single-threaded hai toh do workers ek hi index kabhi nahi utha sakte; ye point bolke batao, Java mein yahan `AtomicInteger` chahiye hota.
:::

## Promise ko memoize karna (in-flight dedupe)

Teen components ek saath `getUser(1)` maangte hain. Value cache karoge toh teeno ko miss milega (value abhi aayi hi nahi) aur teen network calls jaayengi. Trick: **promise cache karo**, value nahi. Teeno ko ek hi in-flight promise milega:

```js run
let networkCalls = 0;
function fetchUser(id) {
  networkCalls++;
  return new Promise((resolve, reject) =>
    setTimeout(() => (id < 0 ? reject(new Error('bad id')) : resolve({ id, name: `user-${id}` })), 30));
}

const cache = new Map();
function getUser(id) {
  if (!cache.has(id)) {
    const p = fetchUser(id).catch(err => {
      cache.delete(id);        // do not cache failures: the next call should retry
      throw err;
    });
    cache.set(id, p);
  }
  return cache.get(id);
}

Promise.all([getUser(1), getUser(1), getUser(1)]).then(users => {
  console.log('same object for all 3?', users[0] === users[2], '| network calls:', networkCalls);
  return getUser(-1).catch(e => console.log('failed:', e.message, '| still cached?', cache.has(-1)));
});
```

```output
same object for all 3? true | network calls: 1
failed: bad id | still cached? false
```

Dhyaan: failure cache se hatao (warna ek temporary error hamesha ke liye cache), aur real cache mein TTL/size limit chahiye. React Query/SWR jaisi libraries andar yahi dedupe karti hain.

## Interview traps: "kya hoga?"

Pehle khud socho, phir answer padho.

### Trap 1: `return Promise.resolve(4)` ke extra ticks

```js run
Promise.resolve()
  .then(() => { console.log(0); return Promise.resolve(4); })
  .then(v => console.log(v));

Promise.resolve()
  .then(() => console.log(1))
  .then(() => console.log(2))
  .then(() => console.log(3))
  .then(() => console.log(5))
  .then(() => console.log(6));
```

```output
0
1
2
3
4
5
6
```

**Answer: 0 1 2 3 4 5 6.** Intuition kehti hai `4` turant `0` ke baad aayega. Par `then` callback ne promise return kiya, toh chain ka promise use **adopt** karta hai: ek microtask mein engine returned promise pe `then` lagata hai, doosre microtask mein value aage jaati hai, aur teesre mein `v => console.log(v)` chalta hai. Tab tak doosri chain `1 2 3` chhaap chuki. Plain `return 4` hota toh output `0 1 4 2 3 5 6` hota. Ye exact tick count engine/spec ki detail hai; asli lesson ye hai ki do independent chains ke relative order pe kabhi logic mat banao. Event loop side [js-06](#/topic/js-06) Level 7 mein.

### Trap 2: `then(ok, err)` apna hi error nahi pakadta

```js run
Promise.resolve({ items: null })
  .then(
    res => res.items.length,
    err => { console.log('handler 1:', err.message); return 0; }
  )
  .then(n => console.log('count =', n))
  .catch(e => console.log('outer catch:', e.constructor.name));
```

```output
outer catch: TypeError
```

**Answer: `outer catch: TypeError`.** `onRejected` sirf upstream promise ke rejection ke liye hai; `onFulfilled` ka throw agle step tak jaata hai. Isliye end mein ek `catch` rakho.

### Trap 3: try/catch bina `await` ke

```js run
process.on('unhandledRejection', e => console.log('unhandledRejection:', e.message));

function loadProfile() {
  return Promise.reject(new Error('profile 404'));
}

try {
  loadProfile();
  console.log('no exception here, try block finished');
} catch (e) {
  console.log('caught:', e.message);
}
```

```output
no exception here, try block finished
unhandledRejection: profile 404
```

**Answer: `catch` kabhi nahi chalta.** `loadProfile()` ne throw nahi kiya, ek rejected promise **return** kiya, jise humne phenk diya (floating promise). Sync `try/catch` sirf sync throws pakadta hai. Fix: `.catch()` lagao, ya `async` function ke andar `await loadProfile()` ko `try` mein rakho ([js-08](#/topic/js-08)). Bina listener ke Node yahan crash karta.

### Trap 4: `catch` ke baad `then`

```js run
Promise.reject(new Error('down'))
  .catch(e => console.log('caught', e.message))
  .then(v => console.log('then runs with', v))
  .finally(() => console.log('finally'));
```

```output
caught down
then runs with undefined
finally
```

**Answer:** `catch` ne kuch return nahi kiya, toh chain `undefined` se **fulfilled** ho gayi aur agla `then` chala. `catch` ka matlab "recover" hai. Agar aage ke steps skip karne the, toh `catch` mein `throw` karo ya `catch` ko chain ke end mein rakho.

### Trap 5: `async` executor

```js run
process.on('unhandledRejection', e => console.log('unhandledRejection:', e.message));

const p = new Promise(async (resolve, reject) => {
  const data = await Promise.resolve('raw');
  throw new Error('parse failed: ' + data);     // thrown after an await
});
p.catch(e => console.log('p.catch:', e.message));

setTimeout(() => console.log('p is still pending, p.catch never ran'), 50);
```

```output
unhandledRejection: parse failed: raw
p is still pending, p.catch never ran
```

**Answer:** `p.catch` kabhi nahi chalta, `p` hamesha pending rehta hai, aur error unhandled rejection ban jaata hai. Async executor ek alag promise return karta hai jise `new Promise` ignore karta hai; `await` ke baad ka throw usi ignored promise ko reject karta hai. Executor kabhi `async` mat banao (ESLint rule: `no-async-promise-executor`). Async kaam karna hai toh seedha `async` function likho.

### Trap 6: `Promise.all` aur side effects

```js run
const saved = [];
const save = (id, ms, fail) =>
  new Promise((resolve, reject) =>
    setTimeout(() => {
      if (fail) return reject(new Error(`row ${id} invalid`));
      saved.push(id);
      resolve(id);
    }, ms));

Promise.all([save(1, 20), save(2, 10, true), save(3, 40)])
  .catch(e => console.log('all failed:', e.message, '| saved so far:', saved));

setTimeout(() => console.log('a bit later, saved:', saved), 80);
```

```output
all failed: row 2 invalid | saved so far: []
a bit later, saved: [ 1, 3 ]
```

**Answer:** `all` 10 ms pe fail hua jab tak koi row save nahi hui thi, par rows 1 aur 3 **baad mein phir bhi save** ho gayi. "All or nothing" chahiye toh ye promise ka kaam nahi, DB transaction ka hai. Promises cancel nahi hote.

### Trap 7: `finally` jo throw karta hai

```js run
function release() { throw new Error('release failed'); }

Promise.resolve('order placed')
  .finally(() => release())
  .then(v => console.log('then:', v))
  .catch(e => console.log('catch:', e.message));
```

```output
catch: release failed
```

**Answer: `catch: release failed`.** Success thi, par `finally` ke throw ne result ko replace kar diya. Cleanup code ke apne `try/catch` rakho.

### Trap 8: executor ke andar `setTimeout` mein throw

```js run
process.on('uncaughtException', e => console.log('uncaughtException:', e.message));

const p = new Promise((resolve, reject) => {
  setTimeout(() => {
    throw new Error('thrown inside a timer');   // not inside the executor's own call
  }, 0);
});
p.catch(e => console.log('p.catch:', e.message));
setTimeout(() => console.log('p never settled'), 30);
```

```output
uncaughtException: thrown inside a timer
p never settled
```

**Answer:** Executor ka **sync** throw rejection banta hai, par timer callback baad mein ek alag task mein chalta hai, executor ke bahar. Error promise tak nahi pahunchta: uncaught exception (bina listener ke crash), aur `p` hamesha pending. Fix: timer ke andar `reject(err)` call karo, ya `try/catch` + `reject`.

### Trap 9: `race` with empty list

```js run
async function firstResponse(urls) {
  const calls = urls.map(u => new Promise(r => setTimeout(() => r(`from ${u}`), 10)));
  return Promise.race(calls);
}

firstResponse(['a.example', 'b.example']).then(v => console.log('got', v));

const healthy = [];                                  // every mirror was filtered out
let done = false;
firstResponse(healthy).then(() => { done = true; });
setTimeout(() => console.log('empty list settled?', done, '-> the request would hang forever'), 60);
```

```output
got from a.example
empty list settled? false -> the request would hang forever
```

**Answer:** Do mirrors ke saath pehla jawab mil gaya; khaali list pe `race` kabhi settle nahi hota. Guard lagao: `if (urls.length === 0) throw new Error('no mirrors')`, ya `any` use karo (khaali pe turant `AggregateError`).

::: card
@q Promise kya problem solve karta hai jo callbacks nahi karte?
@a Callbacks mein nesting (pyramid of doom), har level pe manual error handling, aur inversion of control: third-party code callback do baar, kabhi nahi, ya sync bhi call kar sakta hai. Promise ek value hai jo sirf ek baar settle hoti hai, `then` callbacks hamesha async chalte hain, errors chain mein neeche bahte hain, aur promises compose (all, race...) ho jaate hain.
:::

::: card
@q Promise ke states kya hain, aur "resolved" ka matlab kya hai?
@a States: pending, fulfilled, rejected; settled = fulfilled ya rejected. Resolved ka matlab hai fate lock ho gaya: ya settle ho chuka, ya kisi aur promise/thenable ko follow kar raha hai. Resolved promise abhi pending ho sakta hai aur baad mein reject bhi ho sakta hai. Isliye resolved != fulfilled.
:::

::: card
@q Promise executor sync chalta hai ya async?
@a Sync, `new Promise` ke andar turant. Sirf `then`/`catch`/`finally` callbacks async (microtask) hain. Executor mein sync `throw` rejection ban jaata hai. `resolve` ke baad ka code bhi chalta hai (resolve return nahi karta), aur doosra `resolve`/`reject` ignore hota hai.
:::

::: card
@q `then` kya return karta hai aur callback ke return se uska kya hota hai?
@a Hamesha ek naya promise. Callback value return kare → us value se fulfilled; kuch return na kare → `undefined`; throw kare → rejected; promise/thenable return kare → us promise ko follow karta hai (flatten). Matching handler na ho toh result as-is pass through.
:::

::: card
@q JS ka `then` Java ke `thenApply` hai ya `thenCompose`?
@a Dono. Callback plain value de toh map (`thenApply`), promise/thenable de toh flatten (`thenCompose`). Isliye JS mein promise-of-promise kabhi nahi banta. `catch` ≈ `exceptionally`, `finally` ≈ `whenComplete` (par finally callback ko value/error nahi milta).
:::

::: card
@q Thenable kya hai aur `Promise.resolve` uske saath kya karta hai?
@a Koi bhi object jiske paas `then` method ho. `Promise.resolve(thenable)` aur `resolve(thenable)` uska `then` (ek microtask mein) call karke uski value adopt karte hain. Native promise pe `Promise.resolve(p)` wahi `p` return karta hai. Gotcha: data object pe `then` naam ki method ho toh woh bhi adopt hone ki koshish hoti hai.
:::

::: card
@q Promise chain mein error kaise propagate hota hai?
@a Throw ya rejection ke baad saare fulfillment handlers skip hote hain jab tak koi rejection handler (`catch` ya `then` ka doosra arg) na mile. `catch` value return kare toh chain recover hokar fulfilled ho jaati hai; aage propagate karna ho toh `catch` mein rethrow. try/catch jaisa hi model.
:::

::: card
@q `.then(ok, err)` aur `.then(ok).catch(err)` mein farak?
@a `then(ok, err)` mein `err` sirf upstream promise ke rejection ke liye hai; `ok` ke andar throw hua toh woh nahi pakadta, agle step pe jaata hai. `.then(ok).catch(err)` dono pakadta hai: upstream rejection bhi aur `ok` ka throw bhi. Default: chain ke end mein ek `catch`.
:::

::: card
@q `finally` ke rules kya hain?
@a Callback ko koi argument nahi milta. Uska return value ignore hota hai, original value/rejection aage jaata hai. Promise return kare toh chain uska wait karti hai. Par throw kare ya rejected promise return kare toh woh naya error original result ko replace kar deta hai (original error kho jaata hai).
:::

::: card
@q Unhandled rejection kya hai, browser aur Node mein kya hota hai?
@a Rejected promise jiska microtasks drain hone tak koi handler na laga ho. Browser: `unhandledrejection` event aur console mein "Uncaught (in promise)", page chalta rehta hai; handler baad mein lage toh `rejectionhandled`. Node 15+: default `throw` mode, process exit code 1 se crash, jab tak `process.on('unhandledRejection')` listener na ho. Listener logging ke liye hai, recover karne ke liye nahi.
:::

::: card
@q `Promise.all` vs `allSettled` vs `race` vs `any`?
@a all: sab fulfill → values input order mein; pehla reject → turant reject (fail-fast). allSettled: sab settle hone ka wait, kabhi reject nahi, `{status, value/reason}` array. race: pehla settle (success ya failure). any: pehla fulfill; sab reject → `AggregateError` with `.errors`. Kisi mein baaki promises cancel nahi hote.
:::

::: card
@q Empty array pe chaaron combinators kya karte hain?
@a `all([])` aur `allSettled([])` turant `[]` se fulfill. `any([])` turant `AggregateError` se reject (koi success possible nahi). `race([])` hamesha pending rehta hai, kabhi settle nahi hota; `await` kiya toh code hamesha ke liye atak jaata hai.
:::

::: card
@q `Promise.withResolvers()` kya hai aur kab use karoge?
@a ES2024: `{ promise, resolve, reject }` deta hai, taaki resolve/reject executor ke bahar ho. Use: event aane pe resolve karna, request-reply (correlation id → pending deferred ka map), test helpers. Pehle ye "deferred" pattern haath se likhte the. Java mein `new CompletableFuture<>()` + `complete()` jaisa.
:::

::: card
@q `Promise.try` kya karta hai?
@a ES2025: `fn` ko turant (sync) chalata hai aur result ko promise bana deta hai: value → fulfilled, promise → follow, sync throw → rejected. `Promise.resolve(fn())` mein sync throw bahar phat jaata hai. Purane runtimes mein `new Promise(r => r(fn()))` same kaam karta hai. Naya feature hai, runtime support check karo.
:::

::: card
@q Timeout `Promise.race` se kaise lagate ho aur iski limitation kya hai?
@a `race([work, timeoutPromise])` jahan timeoutPromise `ms` baad reject kare, aur `finally` mein `clearTimeout`. Limitation: race sirf intezaar khatam karta hai, kaam cancel nahi hota; work chalta rehta hai aur side effects karta hai. Asli cancel ke liye `AbortController`/`AbortSignal.timeout` jo API support kare (jaise `fetch`).
:::

::: card
@q Sequential aur parallel execution mein kya farak hai, aur galti kahan hoti hai?
@a Promise banate hi kaam start ho jaata hai. Parallel: sab pehle start karo, phir `Promise.all` (time ≈ max). Sequential: har kaam pichhle ke baad (reduce chain ya `for...of` + `await`; time ≈ sum). Independent calls ko sequential chalana common performance bug hai; sequential tab jab steps dependent hon, order zaroori ho, ya rate limit ho.
:::

::: card
@q Concurrency-limited pool (`runWithLimit(tasks, k)`) kaise likhoge?
@a Tasks functions hon (`() => promise`). `min(k, n)` workers banao; har worker loop mein shared index `next++` claim kare, `await tasks[i]()` kare aur `results[i]` mein store kare (input order). `Promise.all(workers)` ke baad results return. Single thread hai toh index claim safe hai. Follow-ups: fail-fast flag, allSettled style outcomes, empty input.
:::

::: card
@q Retry with exponential backoff mein kin cheezon ka dhyaan rakhoge?
@a Sirf transient errors (5xx, timeout, network) retry, 4xx nahi; delay `base * 2^attempt` with max cap; jitter (random) taaki saare clients ek saath retry na karein; max attempts ke baad last error rethrow; aur operation idempotent ho (warna double payment).
:::

::: card
@q Promise memoization (in-flight dedupe) kya hai?
@a Value ki jagah promise cache karo: ek saath aaye teen `getUser(1)` calls ko ek hi in-flight promise milta hai, toh network call ek hi. Rejection pe cache entry delete karo taaki failure hamesha ke liye cache na ho, aur TTL/size limit rakho. React Query/SWR jaise tools yahi dedupe karte hain.
:::

::: quiz
@q `const p = new Promise(r => { console.log('A'); r(); console.log('B'); }); p.then(() => console.log('C')); console.log('D');` Output?
@options
- A B C D
- A B D C
- D A B C
- A D B C
@answer 2
@explain Executor sync chalta hai (A, B; resolve ke baad bhi code chalta hai), phir sync `D`, phir microtask mein `C`.
:::

::: quiz
@q `Promise.reject(new Error('x')).catch(e => 'fallback').then(v => console.log(v))` kya print karega?
@options
- Error: x
- undefined
- Kuch nahi, chain rejected rahegi
- fallback
@answer 4
@explain `catch` ne value return karke recover kiya, toh chain 'fallback' se fulfilled hui aur `then` chala.
:::

::: quiz
@q `Promise.resolve(1).finally(() => 2).then(v => console.log(v))` kya print karega?
@options
- 2
- 1
- undefined
- [1, 2]
@answer 2
@explain `finally` ka return value ignore hota hai; original value 1 aage jaati hai. Sirf throw ya rejected promise return karna result ko badal sakta hai.
:::

::: quiz
@q Teen promises: A 100 ms pe fulfill, B 50 ms pe reject, C 30 ms pe fulfill. `Promise.any([A, B, C])` kya dega?
@options
- B ka error, 50 ms pe
- C ki value, 30 ms pe
- A ki value, 100 ms pe
- AggregateError
@answer 2
@explain `any` pehli **fulfillment** leta hai aur rejections ignore karta hai jab tak sab reject na hon. C sabse pehle 30 ms pe fulfill hua.
:::

::: quiz
@q Same setup (A 100 ms fulfill, B 50 ms reject, C 30 ms fulfill). `Promise.race([A, B, C])`?
@options
- C ki value
- B ka error
- A ki value
- Hamesha pending
@answer 1
@explain `race` pehle settle hone wale ko leta hai, chahe success ho ya failure. C 30 ms pe sabse pehle settle hua.
:::

::: quiz
@q `Promise.race([])` kya karta hai?
@options
- Turant `undefined` se fulfill
- Turant `AggregateError` se reject
- Hamesha pending rehta hai
- TypeError phenkta hai
@answer 3
@explain Koi participant hi nahi toh koi settle nahi karega. `all([])`/`allSettled([])` turant `[]` dete hain, aur `any([])` turant `AggregateError` se reject hota hai.
:::

::: quiz
@q `Promise.all([p1, p2, p3])` mein p2 jaldi reject hua. p1 aur p3 ka kya hota hai?
@options
- Automatically cancel ho jaate hain
- Unke rejections unhandled ban jaate hain
- Chalte rehte hain aur settle hote hain; unke results bas `all` ke result mein nahi aate
- `all` unka wait karke phir reject karta hai
@answer 3
@explain Promises mein cancellation nahi hai. `all` fail-fast reject karta hai, par baaki kaam (aur uske side effects) chalta rehta hai. `all` ne sab pe handler lagaya hai, isliye unke rejections unhandled nahi bante.
:::

::: quiz
@q `p.then(v => { throw new Error('bad'); }, e => console.log('handled'))` mein `then` ka throw kaun pakdega?
@options
- Usi `then` ka doosra argument
- Agla `catch` ya rejection handler chain mein
- Koi nahi, ye sync exception hai
- `finally`
@answer 2
@explain Doosra argument sirf upstream (`p`) ke rejection ke liye hai. Fulfillment handler ka throw naye promise ko reject karta hai, jise aage ka `catch` pakadta hai.
:::

::: quiz
@q `new Promise(async (resolve) => { await x; throw new Error('e'); })` ka kya hota hai?
@options
- Promise hamesha pending rehta hai aur error unhandled rejection ban jaata hai
- Promise `e` se reject hota hai
- Error sync throw hota hai
- Promise `undefined` se fulfill hota hai
@answer 1
@explain Async executor ka return kiya hua promise `new Promise` ignore karta hai. `await` ke baad ka throw usi ignored promise ko reject karta hai, toh outer promise kabhi settle nahi hota. Executor ko async mat banao.
:::

::: quiz
@q `runWithLimit(tasks, 3)` 10 tasks ke saath. Kaunsa statement sahi hai?
@options
- Results completion order mein aate hain
- Pehle 3 tasks khatam hone ke baad hi agle 3 start hote hain (batches)
- Saare 10 ek saath start hote hain, bas 3 ka result return hota hai
- Kabhi bhi 3 se zyada tasks ek saath nahi chalte, aur results input order mein hote hain
@answer 4
@explain Worker pool mein jaise hi koi task khatam hota hai, woh worker agla task uthata hai (batches nahi, sliding). Results index se store hote hain, toh order input jaisa rehta hai.
:::
