# async/await & error handling

[Promises chapter](#/topic/js-07) mein tumne `.then().catch()` chains aur `Promise.all`/`allSettled`/`race`/`any` dekhe. `async`/`await` unhi promises ke upar syntax hai: code sequential dikhta hai, par neeche wahi promises aur microtasks chal rahe hain. Next.js mein tum roz `await fetch(...)` likhte ho, isliye ye chapter syntax nahi sikhayega; ye "kyun" sikhayega jo interview mein poocha jaata hai. Aage: `async` function hamesha promise kyun deta hai, `await` kya unwrap karta hai, `await` andar se kaise kaam karta hai (generator + promise model, continuation microtask), sequential vs parallel awaits aur waterfall bug, `try/catch/finally`, **`return` vs `return await`**, loops mein `await` (`forEach` wala bug), concurrency limit, async generators aur `for await...of`, top-level await, `AbortController` se cancellation aur aise timeouts jo sach mein kaam rokte hain, custom errors aur `cause`, kahan catch karna hai, unhandled rejections aur floating promises, async constructors, event handlers/React effects, retry with backoff, aur aakhir mein 8 "kya hoga?" traps. Saare `js run` examples Node 22 pe chalaye gaye hain; output Node ke `console.log` format mein hai.

## `async` function: hamesha ek promise

`async` keyword function ka return type badal deta hai. Andar kuch bhi ho, bahar ek **promise** hi aata hai:

- `return value` → promise `value` se fulfill hota hai.
- `throw err` → promise `err` se reject hota hai. Function synchronously throw **nahi** karta.
- `return somePromise` → bahar wala promise us promise ko "adopt" karta hai (uske settle hone ka wait), par woh **wahi object nahi** hota.

```js run
async function getNumber() {
  return 42;
}
async function fail() {
  throw new Error('boom');
}
const inner = Promise.resolve('inner value');
async function passThrough() {
  return inner;
}

const p1 = getNumber();
console.log(p1);                                 // already fulfilled
console.log(p1 instanceof Promise);

const p2 = fail();                               // no exception here!
p2.catch(e => console.log('p2 rejected with:', e.message));

const p3 = passThrough();
console.log(p3 === inner, p3);                   // a new promise, still pending
p3.then(v => console.log('p3 fulfilled with:', v));
```

```output
Promise { 42 }
true
false Promise { <pending> }
p2 rejected with: boom
p3 fulfilled with: inner value
```

Teen baatein note karo:

1. `console.log(p1)` Node mein `Promise { 42 }` dikhata hai: promise call ke turant baad hi fulfilled hai, kyunki function mein koi `await` nahi tha. Browser console isse `Promise {<fulfilled>: 42}` jaisa dikhata hai.
2. `fail()` ne exception synchronously nahi phenka. Isliye `try { fail(); } catch {}` kuch nahi pakadta (Trap 3).
3. `p3` naya promise hai aur abhi pending hai. Async function ka promise kisi doosre promise se resolve ho toh use adopt karne mein kuch extra microtask ticks lagte hain (Trap 2).

::: note
Java se compare karo: Java mein method ka signature batata hai ki woh `CompletableFuture<T>` deta hai ya `T`. JS mein `async` likhte hi return type `Promise<T>` ho jaata hai, aur TypeScript mein `async function f(): Promise<number>` hi likhna padta hai; `async function f(): number` compile error hai.
:::

## `await`: kya unwrap karta hai

`await x` ka matlab: "x ko promise mein badlo (`Promise.resolve(x)` jaisa), uske settle hone tak is function ko pause karo, phir value do ya error throw karo". Isliye `await` teen tarah ki cheezon pe chalta hai:

| `await` kis pe | Kya hota hai |
|---|---|
| Native promise | Uska settle hona wait, phir value ya throw |
| Non-promise value (`await 7`, `await null`) | Turant value, par continuation phir bhi **microtask** mein (function pause hota hai) |
| Thenable (koi object jisme `then` method ho) | Uska `then(resolve, reject)` call hota hai; jo woh resolve kare wahi value |
| Rejected promise | `await` wali line pe **throw** hota hai, jaise sync code mein |

```js run
const thenable = {
  then(resolve) {
    console.log('  thenable.then() was called by await');
    resolve('value from thenable');
  },
};

async function main() {
  console.log(await 7);
  console.log(await Promise.resolve('value from promise'));
  console.log(await thenable);
  try {
    await Promise.reject(new TypeError('bad input'));
    console.log('never printed');
  } catch (e) {
    console.log('await threw ->', e.constructor.name + ': ' + e.message);
  }
}

main();
```

```output
7
value from promise
  thenable.then() was called by await
value from thenable
await threw -> TypeError: bad input
```

Thenable support isliye hai taaki purani promise libraries (jQuery Deferred, Bluebird) aur custom objects bhi `await` ho sakein. Side effect: koi object jisme galti se `then` naam ka method ho, use `await` karne pe woh method chal jaayega.

::: tip
`await` sirf `async` function ke andar (ya ES module ke top level pe) chalta hai. Normal function ke andar `await` likhoge toh `SyntaxError` aata hai, runtime error nahi.
:::

## `await` andar se kaise kaam karta hai

### Sync part pehle await tak chalta hai

Sabse important rule: async function call karte hi uska code **synchronously** chalna shuru hota hai, pehle `await` tak. `await` pe function pause hota hai, caller ko promise mil jaata hai, aur baaki function (continuation) **microtask** ke roop mein baad mein chalta hai. Event loop ki detail [js-06](#/topic/js-06) mein hai; yahan sirf itna: current sync code khatam → saare microtasks → phir agla macrotask (jaise `setTimeout`).

```js run
console.log('1. script start');

async function task() {
  console.log('2. task: sync part, runs immediately');
  await null;
  console.log('4. task: after await (microtask)');
}

setTimeout(() => console.log('6. setTimeout callback (macrotask)'), 0);
task();
Promise.resolve().then(() => console.log('5. a .then callback (microtask)'));
console.log('3. script end');
```

```output
1. script start
2. task: sync part, runs immediately
3. script end
4. task: after await (microtask)
5. a .then callback (microtask)
6. setTimeout callback (macrotask)
```

`task()` call hua toh "2" turant chhapa. `await null` pe continuation microtask queue mein gaya. Phir `.then` wala callback bhi queue mein gaya, uske peeche. Script khatam ("3") → microtasks FIFO order mein ("4", "5") → phir timer ("6"). `await null` bhi function ko pause karta hai; ye trick kabhi kabhi "baaki kaam current sync code ke baad karo" ke liye use hoti hai.

### Mental model: generator + promise

ES2017 mein `async/await` aane se pehle log yahi kaam **generators** se karte the (`co` library). `yield` function ko pause karta hai, aur ek chhota "runner" har yield kiye promise ke settle hone pe generator ko resume karta hai. Ye runner likhna ek accha interview exercise hai, aur isse `await` ka model saaf ho jaata hai:

```js run
// A tiny "co"-style runner: turns a generator function into an async-like function
function run(genFn) {
  return function (...args) {
    const gen = genFn.apply(this, args);
    return new Promise((resolve, reject) => {
      function step(method, input) {
        let result;
        try {
          result = gen[method](input);            // resume the generator: next(value) or throw(error)
        } catch (e) {
          return reject(e);                       // generator threw and did not catch it
        }
        if (result.done) return resolve(result.value);
        Promise.resolve(result.value).then(       // "await" the yielded value
          value => step('next', value),
          error => step('throw', error),
        );
      }
      step('next', undefined);
    });
  };
}

const delay = (ms, value) => new Promise(resolve => setTimeout(() => resolve(value), ms));

const loadUserGen = run(function* (id) {
  const user = yield delay(30, { id, name: 'user-' + id });
  try {
    yield Promise.reject(new Error('orders service down'));
  } catch (e) {
    console.log('  generator caught:', e.message);
  }
  return user.name;
});

async function loadUserAsync(id) {
  const user = await delay(30, { id, name: 'user-' + id });
  try {
    await Promise.reject(new Error('orders service down'));
  } catch (e) {
    console.log('  async fn caught:', e.message);
  }
  return user.name;
}

(async () => {
  console.log('generator version ->', await loadUserGen(7));
  console.log('async version     ->', await loadUserAsync(7));
})();
```

```output
  generator caught: orders service down
generator version -> user-7
  async fn caught: orders service down
async version     -> user-7
```

Mapping yaad rakho:

| async/await | Generator model |
|---|---|
| `async function f()` | `run(function* f() {...})` |
| `await p` | `yield p`, runner `p.then(next, throw)` karta hai |
| Rejected promise ka `await` pe throw | Runner `gen.throw(err)` karta hai, isliye `try/catch` kaam karta hai |
| `return v` | `done: true`, runner outer promise resolve karta hai |
| Continuation microtask mein | Runner ka `.then` callback microtask hai |

Engines async functions ko natively implement karte hain (tumhara code generator mein rewrite nahi hota), par pause/resume ka behaviour yahi hai. TypeScript/Babel jab purane target ke liye compile karte hain, toh output bilkul isi shape ka hota hai (`__awaiter` helper + generator, ya aur purane target pe state machine).

::: interview
"`await` thread ko block karta hai?" Nahi. JS mein ek hi main thread hai. `await` sirf **is function** ko pause karta hai: function ka state (local variables, kahan ruka) save hota hai aur call stack khaali ho jaata hai, taaki event loop baaki kaam (doosre requests, UI events) kar sake. Java ke virtual threads ([mt-13](#/topic/mt-13)) se yahi milta julta hai: code blocking dikhta hai, par carrier thread free hota hai. Farak: JS mein pause point explicit hai (sirf `await` pe), Java virtual thread mein har blocking call pe.
:::

## Sequential vs parallel awaits

### Waterfall bug

Do independent calls ek ke baad ek `await` karoge toh doosri call pehli ke khatam hone ke baad hi **shuru** hogi. Latencies jud jaati hain. Ise "waterfall" kehte hain (DevTools ke Network tab mein seedhi seedhi pairs dikhti hain).

```js run
const log = [];
function fakeCall(name, ms) {
  log.push('start ' + name);
  return new Promise(resolve =>
    setTimeout(() => {
      log.push('end ' + name);
      resolve(name);
    }, ms));
}

async function sequential() {
  const user = await fakeCall('user', 60);       // orders cannot start until this line finishes
  const orders = await fakeCall('orders', 30);
  return [user, orders];
}

async function startThenAwait() {
  const userP = fakeCall('user', 60);            // both calls start now
  const ordersP = fakeCall('orders', 30);
  return [await userP, await ordersP];
}

async function withPromiseAll() {
  return Promise.all([fakeCall('user', 60), fakeCall('orders', 30)]);
}

(async () => {
  for (const fn of [sequential, startThenAwait, withPromiseAll]) {
    log.length = 0;
    const result = await fn();
    console.log(fn.name.padEnd(14), log.join(' -> '), '| result', result);
  }
})();
```

```output
sequential     start user -> end user -> start orders -> end orders | result [ 'user', 'orders' ]
startThenAwait start user -> start orders -> end orders -> end user | result [ 'user', 'orders' ]
withPromiseAll start user -> start orders -> end orders -> end user | result [ 'user', 'orders' ]
```

Log ka shape dekho. `sequential` mein orders tabhi start hua jab user khatam hua: ~60 + 30 = ~90 ms. Baaki dono mein dono calls saath start hui: ~60 ms (slowest call). Teen calls 200 ms ki hon toh 600 ms vs 200 ms; page load pe ye seedha user ko dikhta hai.

### Start-then-await ka chhupa hua bug

`startThenAwait` parallel hai, par ek trap hai. Agar `ordersP` reject ho jaaye **jab tum abhi `userP` ka wait kar rahe ho**, toh us waqt `ordersP` pe koi handler nahi hai. Node aur browser use **unhandled rejection** maan lete hain:

```js run
process.on('unhandledRejection', reason => console.log('[global] unhandledRejection:', reason.message));
process.on('rejectionHandled', () => console.log('[global] rejectionHandled: a handler was attached late'));

const delay = (ms, value) => new Promise(resolve => setTimeout(() => resolve(value), ms));

async function loadPage() {
  const userP = delay(90, 'user');                                    // slow
  const adsP = delay(30).then(() => { throw new Error('ads down'); }); // fails fast
  const user = await userP;              // adsP rejects at ~30 ms while we wait here: no handler yet
  try {
    await adsP;
  } catch (e) {
    console.log('caught later:', e.message);
  }
  return user;
}

loadPage().then(u => console.log('page loaded with', u));
```

```output
[global] unhandledRejection: ads down
caught later: ads down
page loaded with user
[global] rejectionHandled: a handler was attached late
```

Code ke hisaab se error "handle" ho gaya, phir bhi global handler ne unhandled rejection report kiya. Node 15+ mein bina `unhandledRejection` listener ke ye **process crash** kar deta (default mode `throw`). `Promise.all` ye problem nahi deta, kyunki woh turant har promise pe handler laga deta hai, aur pehle rejection pe fail-fast bhi hota hai. Isliye rule:

::: tip
Parallel calls ke liye `Promise.all` (sab chahiye) ya `Promise.allSettled` (partial results chalenge) use karo ([js-07](#/topic/js-07)). "Pehle saare promises banao, phir ek ek await karo" tabhi theek hai jab tum har promise pe turant `.catch` laga do.
:::

### Kab sequential hi sahi hai

Waterfall hamesha bug nahi hai:

- **Data dependency**: orders ke liye `user.id` chahiye. Phir bhi jo calls independent hain unhe group karo:

```js
async function loadDashboard(userId) {
  const user = await getUser(userId);                   // needed by both calls below
  const [orders, prefs] = await Promise.all([
    getOrders(user.accountId),
    getPreferences(user.accountId),
  ]);
  return { user, orders, prefs };
}
```

- **Order matter karta hai**: pehle payment capture, phir order confirm email. Ya DB migration steps.
- **Rate limits / load**: 10,000 calls ek saath fire karna server ya third-party API ko gira dega. Yahan "thoda parallel" chahiye: concurrency limit (aage loops section mein).

## Error handling: `try/catch/finally`

`await` ka sabse bada fayda: async errors bhi normal `try/catch` se pakde jaate hain, jaise Java mein blocking code ke saath. Rejected promise `await` wali line pe throw hota hai, aur `finally` hamesha chalta hai.

```js run
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

async function transfer(amount) {
  console.log(`transfer(${amount})`);
  try {
    if (amount <= 0) throw new RangeError('amount must be positive');   // sync throw, before any await
    await delay(20);                                                    // pretend: call the bank
    if (amount > 1000) throw new Error('insufficient balance');         // throw after an await
    console.log('  done');
    return 'ok';
  } catch (e) {
    console.log('  catch:', e.constructor.name + ': ' + e.message);
    return 'failed';
  } finally {
    console.log('  finally: release the account lock');
  }
}

(async () => {
  for (const amount of [500, -5, 5000]) {
    console.log('  result =', await transfer(amount));
  }
})();
```

```output
transfer(500)
  done
  finally: release the account lock
  result = ok
transfer(-5)
  catch: RangeError: amount must be positive
  finally: release the account lock
  result = failed
transfer(5000)
  catch: Error: insufficient balance
  finally: release the account lock
  result = failed
```

`await` se pehle throw ho ya baad mein, `catch` dono pakadta hai, aur `finally` teeno cases mein chala. Java developer ke liye ye bilkul familiar hai.

### `await` ke bina `try/catch` kuch nahi pakadta

Promise-returning function ko `try` mein call kiya par `await` nahi kiya, toh `try` block turant khatam ho jaata hai. Rejection baad mein aata hai, jab `try` ka koi matlab nahi bacha:

```js run
process.on('unhandledRejection', reason => console.log('[global] unhandledRejection:', reason.message));

async function saveToDb() {
  await null;
  throw new Error('db write failed');
}

async function handlerWithoutAwait() {
  try {
    saveToDb();                                    // missing await
    console.log('without await: "saved!" (a lie)');
  } catch (e) {
    console.log('without await: caught', e.message);   // never runs
  }
}

async function handlerWithAwait() {
  try {
    await saveToDb();
    console.log('with await: "saved!"');
  } catch (e) {
    console.log('with await: caught ->', e.message);
  }
}

handlerWithoutAwait().then(handlerWithAwait);
```

```output
without await: "saved!" (a lie)
with await: caught -> db write failed
[global] unhandledRejection: db write failed
```

Ye production ka sabse common async bug hai: user ko "saved" dikha, data save hua hi nahi, aur error sirf global log mein. TypeScript ke saath `@typescript-eslint/no-floating-promises` lint rule ise compile time pe pakad leta hai (floating promises section).

### `.catch()` aur `try/catch` mix karna

Ek single call ke liye default value chahiye toh `await p.catch(...)` short hai:

```js
const prefs = await getPreferences(userId).catch(() => DEFAULT_PREFS);   // optional data: degrade
```

`await` ke saath `.then()` chains mat milao; ek function mein ek style rakho. Aur `catch` mein error ko "kha" mat jao: ya handle karo (fallback, retry, user ko message), ya log karke rethrow karo.

## `return` vs `return await`

Interview ka favourite. `try` block ke andar `return promise` aur `return await promise` alag behave karte hain:

- `return promise`: function **turant** return karta hai. `try` block khatam, `finally` chal gaya, aur promise baad mein reject hua toh woh is function ke `catch` mein nahi aata; seedha caller tak jaata hai.
- `return await promise`: function `try` ke andar hi wait karta hai. Reject hua toh `await` wahi throw karta hai, `catch` pakadta hai, aur `finally` settle hone ke **baad** chalta hai.

```js run
const failLater = () => new Promise((_, reject) =>
  setTimeout(() => {
    console.log('  (payment promise rejects now)');
    reject(new Error('payment declined'));
  }, 20));

async function withReturn() {
  try {
    return failLater();
  } catch (e) {
    return 'recovered: ' + e.message;
  } finally {
    console.log('  finally ran');
  }
}

async function withReturnAwait() {
  try {
    return await failLater();
  } catch (e) {
    return 'recovered: ' + e.message;
  } finally {
    console.log('  finally ran');
  }
}

(async () => {
  for (const fn of [withReturn, withReturnAwait]) {
    console.log(fn.name + ':');
    try {
      console.log('  caller got value ->', await fn());
    } catch (e) {
      console.log('  caller got error ->', e.message);
    }
  }
})();
```

```output
withReturn:
  finally ran
  (payment promise rejects now)
  caller got error -> payment declined
withReturnAwait:
  (payment promise rejects now)
  finally ran
  caller got value -> recovered: payment declined
```

`withReturn` mein `finally` rejection se **pehle** chala aur `catch` skip hua; error caller tak gaya. `withReturnAwait` mein rejection pehle aaya, `catch` ne recover kiya, phir `finally`. Agar `finally` mein lock release ya DB connection close ho raha hai, toh `return promise` ke saath woh kaam khatam hone se pehle hi resource chhod dega.

| Kahan | `return p` | `return await p` |
|---|---|---|
| `try/catch` ke andar | Catch **nahi** chalega, bug | Sahi |
| `try/finally` ke andar | `finally` jaldi chalega | `finally` settle hone ke baad |
| Bahar, plain `return` | Theek | Theek; stack trace mein ye function dikhta hai (async stack traces) |

Purane articles kehte the "`return await` redundant hai, mat likho", aur ESLint ka `no-return-await` rule yahi enforce karta tha. Woh rule ab deprecated hai, kyunki engines ne extra tick ka cost hata diya aur `try` ke andar woh galat advice thi. TypeScript projects mein `@typescript-eslint/return-await` rule (default `in-try-catch`) `try/catch` ke andar `return await` **zaroori** karta hai.

::: interview
Crisp answer: "`try` ke andar `return await` likho, warna rejection is function ke `catch`/`finally` se bach ke nikal jaata hai, kyunki function promise ke settle hone se pehle hi return kar chuka hota hai. Bahar dono same result dete hain, `return await` se async stack trace mein ye frame bhi dikhta hai."
:::

## Loops mein `await`

### `forEach` await nahi karta

`Array.prototype.forEach` callback ka return value ignore karta hai. Async callback ek promise return karta hai jise koi await nahi karta. Matlab `forEach` turant khatam, aur kaam baad mein:

```js run
const delay = (ms, value) => new Promise(resolve => setTimeout(() => resolve(value), ms));
const PRICES = { A: 100, B: 250, C: 40 };
const cart = [{ sku: 'A', qty: 2 }, { sku: 'B', qty: 1 }, { sku: 'C', qty: 3 }];

async function priceOf(sku) {
  return delay(20, PRICES[sku]);
}

async function totalWithForEach() {
  let total = 0;
  const ret = cart.forEach(async item => {
    const price = await priceOf(item.sku);
    total += price * item.qty;
    console.log(`  forEach callback finished ${item.sku}, total now ${total}`);
  });
  console.log('  forEach returned', ret);
  return total;                                   // runs before any callback finished
}

async function totalWithForOf() {                 // sequential: one request at a time
  let total = 0;
  for (const item of cart) {
    const price = await priceOf(item.sku);
    total += price * item.qty;
  }
  return total;
}

async function totalWithPromiseAll() {            // parallel: all requests at once
  const prices = await Promise.all(cart.map(item => priceOf(item.sku)));
  return prices.reduce((sum, price, i) => sum + price * cart[i].qty, 0);
}

(async () => {
  console.log('forEach    ->', await totalWithForEach());
  await delay(50);                                // let the orphaned callbacks finish
  console.log('for...of   ->', await totalWithForOf());
  console.log('Promise.all->', await totalWithPromiseAll());
})();
```

```output
  forEach returned undefined
forEach    -> 0
  forEach callback finished A, total now 200
  forEach callback finished B, total now 450
  forEach callback finished C, total now 570
for...of   -> 570
Promise.all-> 570
```

`forEach` ne `undefined` return kiya aur function ne total `0` de diya; callbacks baad mein chupchaap chale. Agar koi callback reject hota toh woh unhandled rejection hota. Yahi problem `map`, `filter`, `reduce`, `some` ke async callbacks ke saath hai: `filter(async x => ...)` sab kuch rakh leta hai, kyunki har promise truthy hai.

| Tareeka | Behaviour | Kab |
|---|---|---|
| `forEach(async ...)` | Await nahi karta, errors unhandled | Kabhi nahi |
| `for...of` + `await` | Sequential, ek ke baad ek | Order zaroori ho, ya load kam rakhna ho |
| `Promise.all(items.map(async ...))` | Sab parallel, pehli failure pe reject | Items kam hain, sab chahiye |
| `Promise.allSettled(...)` | Sab parallel, har result ka status | Partial failure chalega |
| Concurrency limit (pool) | Max N ek saath | Bahut saare items, rate limits |

ESLint ka core rule `no-await-in-loop` `for...of` ke andar `await` pe warn karta hai, taaki tum sochke decide karo ki sequential chahiye ya nahi. Sequential sahi ho toh us line pe rule disable karna theek hai.

### Concurrency limit

1,000 images upload karni hain. `Promise.all` 1,000 requests ek saath bhejega (browser ek host pe ~6 HTTP/1.1 connections hi kholta hai, baaki queue; server rate-limit karega). `for...of` bahut slow. Beech ka raasta: **max N ek saath**. Sabse simple implementation: N "workers" jo ek shared index se agla item uthate hain. Interview version (`runWithLimit(tasks, k)`) aur uske edge cases [js-07](#/topic/js-07) mein hain; yahan wahi idea async/await ke saath, `map` jaise API mein:

```js run
const delay = (ms, value) => new Promise(resolve => setTimeout(() => resolve(value), ms));

async function mapLimit(items, limit, fn) {
  const results = new Array(items.length);
  let next = 0;
  let inFlight = 0;
  let maxInFlight = 0;

  async function worker() {
    while (next < items.length) {
      const i = next++;                           // safe: no await between the read and the increment
      inFlight++;
      maxInFlight = Math.max(maxInFlight, inFlight);
      try {
        results[i] = await fn(items[i], i);
      } finally {
        inFlight--;
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  console.log('  max in flight =', maxInFlight);
  return results;                                 // same order as the input
}

const files = ['a.png', 'b.png', 'c.png', 'd.png', 'e.png'];
const uploadMs = [120, 40, 40, 120, 40];

mapLimit(files, 2, async (file, i) => {
  console.log('  start', file);
  await delay(uploadMs[i]);
  console.log('  done ', file);
  return file.replace('.png', '.webp');
}).then(result => console.log('result:', result));
```

```output
  start a.png
  start b.png
  done  b.png
  start c.png
  done  c.png
  start d.png
  done  a.png
  start e.png
  done  e.png
  done  d.png
  max in flight = 2
result: [ 'a.webp', 'b.webp', 'c.webp', 'd.webp', 'e.webp' ]
```

`next++` bina lock ke safe hai kyunki JS single-threaded hai aur read + increment ke beech koi `await` nahi hai. Java mein yahi likhte toh `AtomicInteger` chahiye hota. Result input ke order mein hai, chahe completion order alag ho. Ek worker fail ho toh `Promise.all` reject hoga, par baaki workers apna current item khatam karte rehte hain; production mein `AbortSignal` pass karke unhe bhi rok sakte ho. Libraries: `p-limit`, `p-map`.

## Async iterators, async generators aur `for await...of`

Paginated API: pehle page mein 3 orders aur ek `nextCursor`, phir agla page. Caller ko pages ki jhanjhat nahi chahiye, use bas "saare orders ek ek karke" chahiye. **Async generator** (`async function*`) yahi deta hai: andar `await` bhi kar sakte ho aur `yield` bhi.

```js run
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const DB = Array.from({ length: 7 }, (_, i) => `order-${i + 1}`);

async function fetchPage(cursor) {                // fake API: 3 items per page
  await delay(10);
  console.log(`  GET /orders?cursor=${cursor}`);
  const items = DB.slice(cursor, cursor + 3);
  const nextCursor = cursor + 3 < DB.length ? cursor + 3 : null;
  return { items, nextCursor };
}

async function* allOrders() {
  let cursor = 0;
  try {
    while (cursor !== null) {
      const page = await fetchPage(cursor);       // await inside a generator
      yield* page.items;                          // hand out items one by one
      cursor = page.nextCursor;
    }
  } finally {
    console.log('  generator cleanup (finally)');
  }
}

(async () => {
  const it = allOrders();
  const first = it.next();
  console.log('next() returns', first);           // a promise of { value, done }
  console.log('awaited       ', await first);
  await it.return();                              // stop it early, runs finally

  console.log('--- for await, all items ---');
  const all = [];
  for await (const order of allOrders()) all.push(order);
  console.log(all.join(', '));

  console.log('--- for await, break after 4 ---');
  let count = 0;
  for await (const order of allOrders()) {
    console.log(order);
    if (++count === 4) break;                     // break calls return(): no extra page is fetched
  }
})();
```

```output
next() returns Promise { <pending> }
  GET /orders?cursor=0
awaited        { value: 'order-1', done: false }
  generator cleanup (finally)
--- for await, all items ---
  GET /orders?cursor=0
  GET /orders?cursor=3
  GET /orders?cursor=6
  generator cleanup (finally)
order-1, order-2, order-3, order-4, order-5, order-6, order-7
--- for await, break after 4 ---
  GET /orders?cursor=0
order-1
order-2
order-3
  GET /orders?cursor=3
order-4
  generator cleanup (finally)
```

Points:

- Async iterator ka `next()` ek **promise** of `{ value, done }` deta hai. Pehle `console.log` mein woh pending promise dikh raha hai. `for await...of` har `next()` ko await karta hai.
- Generator **lazy** hai: page tabhi fetch hota hai jab consumer agla item maange. `break` ke baad teesra page fetch nahi hua, aur `break` ne generator ka `return()` call kiya, jisse `finally` chala. Yahan connection/cursor close karo.
- Koi bhi object jisme `[Symbol.asyncIterator]()` method ho, `for await` ke saath chalta hai. Node ke streams aur `readline` interface async iterable hain, aur browser ka `ReadableStream` bhi (naye browsers mein; har jagah nahi, toh check kar lo). `fetch` response body ko chunk by chunk padhna isi se hota hai.
- `Array.fromAsync(asyncIterable)` saare items ek array mein collect karta hai (naya API; Node 22 mein hai).
- `for await` sync iterable of promises pe bhi chalta hai (`for await (const x of [p1, p2])`), par woh unhe ek ek karke await karta hai. `p2` pehle reject ho jaaye toh wahi "handler late laga" wali unhandled-rejection problem aati hai. Promises ke array ke liye `Promise.all` behtar hai.

## Top-level await

ES modules (`.mjs`, `"type": "module"`, `<script type="module">`) mein `await` function ke bahar bhi likh sakte ho. CommonJS script aur classic `<script>` mein ye `SyntaxError` hai (`await is only valid in async functions and the top level bodies of modules`).

Catch: jo module top-level await karta hai, use **import karne wale modules** tab tak evaluate nahi hote jab tak woh await khatam na ho. Demo mein `data:` URL ek inline module hai (sirf demo ke liye; real code mein ye alag file hoti, jaise `config.mjs`):

```js run module
import { config } from 'data:text/javascript,console.log("config module: loading...");await new Promise(r => setTimeout(r, 30));export const config = { region: "ap-south-1" };console.log("config module: ready");';

console.log('main module body runs only now:', config);
const flags = await Promise.resolve({ newCheckout: true });
console.log('top-level await here too:', flags);
```

```output
config module: loading...
config module: ready
main module body runs only now: { region: 'ap-south-1' }
top-level await here too: { newCheckout: true }
```

Use cases: config/secrets load karna, DB connection banana, dynamic `import()` with fallback, WASM init. Risk: ek slow top-level await poore app ka startup rok deta hai, aur jo module import hota hai uski import chain mein sab wait karte hain. Library code mein top-level await se bacho; app ke entry point pe theek hai.

## Cancellation: `AbortController`

JS mein promise ko bahar se "cancel" karne ka koi built-in tareeka nahi hai. Standard pattern **`AbortController`** hai: controller ke paas `abort()` hai, aur uska `signal` kaam karne wale function ko pass hota hai. `fetch`, Node ke `timers/promises`, `fs.readFile`, `addEventListener` (option `signal`) sab signal samajhte hain. Apne functions mein support tumhe khud likhna padta hai.

### Abortable sleep (aur timers ki cleanup)

```js run
function sleep(ms, { signal } = {}) {
  return new Promise((resolve, reject) => {
    signal?.throwIfAborted();                     // already aborted: reject right away
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    function onAbort() {
      clearTimeout(timer);                        // cleanup: no orphan timer keeps running
      reject(signal.reason);
    }
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

async function attempt(label, promise) {
  try {
    await promise;
    console.log(label, '-> finished');
  } catch (e) {
    console.log(label, '->', e.name + ': ' + e.message);
  }
}

(async () => {
  const c1 = new AbortController();
  setTimeout(() => c1.abort(), 30);
  await attempt('abort()             ', sleep(5000, { signal: c1.signal }));

  const c2 = new AbortController();
  setTimeout(() => c2.abort(new Error('user left the page')), 30);
  await attempt('abort(custom reason)', sleep(5000, { signal: c2.signal }));

  await attempt('AbortSignal.timeout ', sleep(5000, { signal: AbortSignal.timeout(30) }));

  const user = new AbortController();
  const either = AbortSignal.any([user.signal, AbortSignal.timeout(5000)]);
  setTimeout(() => user.abort(), 30);
  await attempt('AbortSignal.any     ', sleep(5000, { signal: either }));

  await attempt('already aborted     ', sleep(10, { signal: AbortSignal.abort() }));
  await attempt('not aborted         ', sleep(10, { signal: new AbortController().signal }));
})();
```

```output
abort()              -> AbortError: This operation was aborted
abort(custom reason) -> Error: user left the page
AbortSignal.timeout  -> TimeoutError: The operation was aborted due to timeout
AbortSignal.any      -> AbortError: This operation was aborted
already aborted      -> AbortError: This operation was aborted
not aborted          -> finished
```

Script 5-second sleeps ke bawajood turant khatam hua, kyunki abort pe `clearTimeout` ho gaya. Cleanup bhool jaate toh promise reject ho jaata par timer chalta rehta (aur Node process 5 s tak zinda rehta).

| API | Kya deta hai |
|---|---|
| `controller.abort(reason?)` | `signal.aborted = true`, `signal.reason` set, `abort` event fire. Reason na do toh `DOMException` named `AbortError` |
| `signal.reason` | Abort ka reason; functions isi se reject karte hain |
| `signal.throwIfAborted()` | Aborted ho toh `reason` throw karta hai. Lambe loops mein checkpoints ke liye |
| `AbortSignal.timeout(ms)` | `ms` ke baad khud abort hone wala signal, reason `DOMException` named `TimeoutError` |
| `AbortSignal.any([s1, s2])` | Jo bhi signal pehle abort ho, uske reason ke saath abort (user cancel **ya** timeout) |
| `AbortSignal.abort(reason?)` | Pehle se aborted signal (tests ke liye handy) |

`AbortError` ka message runtime pe depend karta hai (upar Node ka hai; Chrome alag text dikhata hai), isliye code mein `e.name` check karo, message nahi. `AbortSignal.any` naya API hai; bahut purane browsers support karne hon toh check kar lo.

### Abortable `fetch`

Browser (aur Node 18+) ka `fetch` signal leta hai. Abort hone pe request network level pe band hoti hai aur promise `signal.reason` se reject hota hai:

```js
async function getJson(url, { signal, timeoutMs = 5000 } = {}) {
  // cancel if the caller aborts OR the timeout passes, whichever comes first
  const combined = signal ? AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]) : AbortSignal.timeout(timeoutMs);
  const res = await fetch(url, { signal: combined });
  if (!res.ok) throw new Error(`GET ${url} failed with ${res.status}`);
  return res.json();
}

const controller = new AbortController();
document.querySelector('#cancel').addEventListener('click', () => controller.abort());

try {
  const report = await getJson('/api/reports/42', { signal: controller.signal, timeoutMs: 8000 });
  render(report);
} catch (e) {
  if (e.name === 'AbortError') showToast('Cancelled');
  else if (e.name === 'TimeoutError') showToast('Server is slow, try again');
  else throw e;                                   // a real error: let the caller/boundary handle it
}
```

Ek detail: `fetch` sirf network failure pe reject hota hai. 404/500 pe woh **resolve** hota hai, isliye `res.ok` check karna zaroori hai. Search-as-you-type mein purani request abort karna [js-10](#/topic/js-10) mein detail mein hai.

### Timeout jo sach mein kaam rokta hai

Common "timeout" `Promise.race([work, timeoutPromise])` se banta hai. Ye sirf **wait** khatam karta hai, kaam nahi. Java ka `CompletableFuture.orTimeout` bhi yahi karta hai ([mt-08](#/topic/mt-08)). Kaam rokna ho toh signal kaam tak pahunchana padega:

```js run
function sleep(ms, { signal } = {}) {
  return new Promise((resolve, reject) => {
    signal?.throwIfAborted();
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => {
      clearTimeout(timer);
      reject(signal.reason);
    }, { once: true });
  });
}

async function generateReport(signal) {           // 4 steps of 50 ms each
  for (let step = 1; step <= 4; step++) {
    await sleep(50, { signal });
    console.log(`  step ${step} done`);
  }
  return 'report.pdf';
}

function raceTimeout(promise, ms) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`timed out after ${ms} ms`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

(async () => {
  console.log('A) Promise.race timeout (125 ms):');
  try {
    await raceTimeout(generateReport(), 125);
  } catch (e) {
    console.log('  caller gave up:', e.message);
  }
  await sleep(150);                               // watch what the abandoned work does

  console.log('B) AbortSignal.timeout(125) passed into the work:');
  try {
    await generateReport(AbortSignal.timeout(125));
  } catch (e) {
    console.log('  caller gave up:', e.name);
  }
  await sleep(150);
  console.log('  (no more steps: the work really stopped)');
})();
```

```output
A) Promise.race timeout (125 ms):
  step 1 done
  step 2 done
  caller gave up: timed out after 125 ms
  step 3 done
  step 4 done
B) AbortSignal.timeout(125) passed into the work:
  step 1 done
  step 2 done
  caller gave up: TimeoutError
  (no more steps: the work really stopped)
```

Case A mein caller ne 125 ms pe haar maan li, par steps 3 aur 4 phir bhi chale. Report generation mein ye sirf CPU waste hai; payment ya email mein double side effect ho sakta hai. Case B mein signal har step tak gaya aur kaam wahi ruk gaya. Cancellation **cooperative** hai: function ko signal lena aur check karna padta hai (Java mein interrupt flag check karne jaisa).

## Error handling patterns

### Custom error classes aur `cause`

`catch` mein `if (e.message.includes('404'))` jaisa string matching fragile hai. Apni error classes banao, `instanceof` se check karo, aur low-level error ko `cause` mein rakh ke context mat khoo (`Error.cause`, ES2022; Java ke `new RuntimeException(msg, cause)` jaisa):

```js run
class AppError extends Error {
  constructor(message, options) {
    super(message, options);                      // options = { cause }
    this.name = new.target.name;                  // 'HttpError', 'OrderNotFoundError', ...
  }
}

class HttpError extends AppError {
  constructor(status, message, options) {
    super(message, options);
    this.status = status;
  }
}

class OrderNotFoundError extends AppError {
  constructor(orderId, options) {
    super(`order ${orderId} not found`, options);
    this.orderId = orderId;
  }
}

// data layer: speaks HTTP
async function httpGet(url) {
  await null;
  throw new HttpError(404, `GET ${url} returned 404`);
}

// service layer: translates to a domain error, keeps the original as cause
async function getOrder(id) {
  try {
    return await httpGet(`/orders/${id}`);
  } catch (e) {
    if (e instanceof HttpError && e.status === 404) throw new OrderNotFoundError(id, { cause: e });
    throw e;                                      // anything else: not ours to handle
  }
}

function describe(err) {                          // walk the cause chain
  const parts = [];
  for (let e = err; e; e = e.cause) parts.push(`${e.name}: ${e.message}`);
  return parts.join('\n  caused by ');
}

(async () => {
  try {
    await getOrder(42);
  } catch (e) {
    console.log(e instanceof OrderNotFoundError, e instanceof AppError, e instanceof Error);
    console.log(String(e));
    console.log('orderId =', e.orderId, '| cause status =', e.cause.status);
    console.log(describe(e));
  }
})();
```

```output
true true true
OrderNotFoundError: order 42 not found
orderId = 42 | cause status = 404
OrderNotFoundError: order 42 not found
  caused by HttpError: GET /orders/42 returned 404
```

Details jo galat ho jaati hain:

- `this.name` set karo, warna `String(e)` aur logs mein sab "Error" dikhega. `new.target.name` subclass ka naam khud uthata hai.
- `super(message, options)` mein `options` pass karo, tabhi `cause` set hota hai.
- Hamesha `Error` (ya subclass) throw karo. `throw 'failed'` ya `throw { code: 1 }` mein stack trace nahi hota. Isi wajah se TypeScript (`strict` mein `useUnknownInCatchVariables`) `catch (e)` ko `unknown` type deta hai: pehle `e instanceof Error` se narrow karo ([js-13](#/topic/js-13)).
- Purane TypeScript targets (ES5) pe `extends Error` ke saath `instanceof` toot jaata tha. Modern targets (ES2015+) pe ye problem nahi hai.

### Go-style `[err, data]` helper

Kuch teams `try/catch` ki nesting se bachne ke liye Go jaisa tuple pattern use karti hain:

```js run
async function to(promise) {
  try {
    return [null, await promise];
  } catch (err) {
    return [err, undefined];
  }
}

const findUser = async id => {
  if (id !== 1) throw new Error(`user ${id} not found`);
  return { id, name: 'Asha' };
};

(async () => {
  for (const id of [1, 2]) {
    const [err, user] = await to(findUser(id));
    if (err) {
      console.log('handled inline:', err.message);
      continue;
    }
    console.log('got', user);
  }
})();
```

```output
got { id: 1, name: 'Asha' }
handled inline: user 2 not found
```

Fayda: error handling call ke paas, explicit. Nuksaan: har call pe `if (err)` bhoolna aasaan hai, aur bina check kiye error chupchaap gayab ho jaata hai (exceptions kam se kam bubble up karte hain). Achha use: jab ek function mein kai optional calls hon jinke failure pe alag alag fallback chahiye. Default ke liye normal `try/catch` + exceptions upar bubble karne do.

### Kahan catch karein: layer-wise boundaries

Har function mein `try/catch` lagana galat hai. Rule: **wahi catch karo jahan tum kuch useful kar sako**. Baaki jagah error ko bubble hone do.

| Layer | Kya karta hai |
|---|---|
| Data/client (HTTP, DB) | Low-level errors ko meaningful errors mein badlo (`HttpError`, `DbError`), `cause` ke saath. Timeout/abort signal lagao |
| Service/domain | Domain errors banao (`OrderNotFoundError`), retry/fallback jahan business sense ho. Baaki rethrow |
| Handler/controller/UI | Error ko response mein map karo: 404/409/500 JSON, ya UI mein toast/error state. Yahan log karo |
| Global safety net | Node: `process.on('unhandledRejection')` + error middleware; browser: `window.addEventListener('unhandledrejection')`; React: error boundaries ([react-05](#/topic/react-05)). Sirf log + alert; normal flow ka hissa nahi |

Spring developer ke liye: ye `@ControllerAdvice` ([spring-07](#/topic/spring-07)) jaisa hai. Repository `DataAccessException` deta hai, service domain exception, aur advice use HTTP response mein map karta hai. Express mein error middleware, Next.js App Router mein `error.tsx` boundary yahi role nibhate hain.

::: warn
Anti-pattern: `catch (e) { console.log(e); }` aur aage badh jaana. Function ab `undefined` return karta hai aur caller sochta hai sab theek hai. Ya toh handle karo (fallback value, user message), ya log karke `throw e` karo. Log aur rethrow dono har layer pe kiya toh ek error 4 baar log hoga; log sirf boundary pe.
:::

## Unhandled rejections aur floating promises

**Floating promise** = aisa promise jise na koi `await` kar raha hai, na `.catch`. Do problems: (1) error ka koi owner nahi, (2) caller sochta hai kaam ho gaya.

```js run
process.on('unhandledRejection', reason => {
  console.log('[global] unhandledRejection:', reason.message);
});

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

async function sendAuditLog(event, ms) {
  await delay(ms);
  throw new Error(`audit service down (${event})`);
}

async function placeOrder() {
  sendAuditLog('order-1', 20);                    // floating: nobody owns this promise
  console.log('order-1 placed, response sent');
}

async function placeOrderFixed() {
  // deliberate fire-and-forget: say so, and give the promise an owner
  void sendAuditLog('order-2', 60).catch(e => console.log('audit failed, logged:', e.message));
  console.log('order-2 placed, response sent');
}

placeOrder().then(placeOrderFixed);
```

```output
order-1 placed, response sent
order-2 placed, response sent
[global] unhandledRejection: audit service down (order-1)
audit failed, logged: audit service down (order-2)
```

Default behaviour (koi listener na ho):

| Runtime | Unhandled rejection pe |
|---|---|
| Node 15+ | Error print, **process exit code 1** (mode `throw`; flag `--unhandled-rejections` se badal sakte ho) |
| Browser | Console mein "Uncaught (in promise)" error, `unhandledrejection` event; page chalta rehta hai |

Server pe iska matlab: ek bhoola hua `.catch` poora Node process gira sakta hai. Fixes:

- **Await karo** jab result ya error caller ke liye matter karta hai.
- Fire-and-forget sach mein chahiye (analytics, audit, cache warm-up) toh `.catch(log)` lagao, aur `void` se intent dikhao.
- TypeScript projects mein `@typescript-eslint/no-floating-promises` on karo; ye har floating promise pe error deta hai (`void` wale ko chhod ke). Saath mein `@typescript-eslint/no-misused-promises` async functions ko wahan pass karne pe pakadta hai jahan void-return callback expected hai.
- Global `unhandledRejection` handler sirf safety net hai: log karo, alert karo. Use normal error handling mat banao.

::: note
Serverless (Lambda, Vercel functions) pe ek aur twist: response return hone ke baad runtime freeze ho sakta hai, toh floating promise ka kaam aadha hi ho. Background kaam ke liye platform ka API (jaise Next.js ka `after()`) ya queue use karo.
:::

## Async constructors

`constructor` async nahi ho sakta: `new` ko object chahiye, promise nahi. Initialization mein network/DB call chahiye toh standard pattern **static async factory** hai:

```js run
try {
  eval('class Broken { async constructor() {} }');
} catch (e) {
  console.log(e.name + ': ' + e.message);
}

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

class DbClient {
  #conn;

  constructor(conn) {                             // cheap and sync; callers should use create()
    this.#conn = conn;
  }

  static async create(url) {
    await delay(20);                              // pretend: open a connection, run a health check
    if (!url.startsWith('postgres://')) throw new Error(`bad url ${url}`);
    return new DbClient({ id: 'conn-1', url });
  }

  query(sql) {
    return `${this.#conn.id} ran: ${sql}`;
  }
}

(async () => {
  const db = await DbClient.create('postgres://localhost/shop');
  console.log(db.query('SELECT 1'));
  try {
    await DbClient.create('mysql://x');
  } catch (e) {
    console.log('create failed:', e.message);
  }
})();
```

```output
SyntaxError: Class constructor may not be an async method
conn-1 ran: SELECT 1
create failed: bad url mysql://x
```

Kyun ye behtar hai: object kabhi "aadha bana hua" state mein bahar nahi aata, errors normal `await` se aate hain. Doosre options aur unki problems: `constructor` mein `this.ready = this.init()` (har method ko pehle `await this.ready` yaad rakhna padta hai), ya alag `await obj.init()` (bhoolne pe adhoora object). Java mein bhi heavy kaam constructor se bahar static factory ya builder mein rakhte hain; idea wahi hai.

## Event handlers aur React effects

### Async event handlers

`addEventListener` handler ka return value ignore karta hai. Async handler ka error ek unhandled rejection ban jaata hai, aur `preventDefault()` sirf pehle `await` se pehle kaam karta hai (uske baad event dispatch khatam ho chuka hota hai):

```js
form.addEventListener('submit', async event => {
  event.preventDefault();                         // must happen before the first await
  submitButton.disabled = true;                   // also blocks double submits
  try {
    await saveForm(new FormData(form));
    showToast('Saved');
  } catch (e) {
    showError(e instanceof ValidationError ? e.message : 'Something went wrong');
  } finally {
    submitButton.disabled = false;
  }
});
```

### React `useEffect` mein async

`useEffect` ka callback khud `async` nahi ho sakta, kyunki React us callback ka return value **cleanup function** maanta hai, promise nahi. Andar async function banao, aur cleanup mein abort karo taaki purana response naye state ko overwrite na kare (race condition). Hooks ki detail [react-02](#/topic/react-02) mein:

```js
import { useEffect, useState } from 'react';

export function useOrder(orderId) {
  const [state, setState] = useState({ status: 'loading' });

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const res = await fetch(`/api/orders/${orderId}`, { signal: controller.signal });
        if (!res.ok) throw new Error(`status ${res.status}`);
        setState({ status: 'ok', order: await res.json() });
      } catch (e) {
        if (e.name !== 'AbortError') setState({ status: 'error', error: e });
      }
    }
    load();
    return () => controller.abort();              // orderId changed or component unmounted
  }, [orderId]);

  return state;
}
```

Real apps mein data fetching aksar TanStack Query ya Next.js Server Components (jahan component khud `async` ho sakta hai) se hoti hai, par ye pattern interview mein poocha jaata hai.

## Retry with backoff

Transient failures (503, timeout, network blip) pe retry karna sahi hai; 400/404 pe nahi. Exponential backoff + jitter, taaki saare clients ek saath retry karke server ko dobara na giraayein. Java mein ye Spring `@Retryable` ya Resilience4j `Retry` deta hai ([spring-14](#/topic/spring-14)); JS mein async/await se ye ek chhota loop hai ([js-07](#/topic/js-07) mein promise-based retry hai; yahan `shouldRetry`, jitter aur `signal` ke saath). Demo deterministic rakhne ke liye `sleep` aur `random` inject kiye gaye hain (fake sleep virtual time aage badhata hai):

```js run
async function retry(fn, {
  retries = 3,                     // retries after the first attempt
  baseMs = 100,
  maxMs = 2000,
  shouldRetry = () => true,
  signal,
  sleep = ms => new Promise(resolve => setTimeout(resolve, ms)),
  random = Math.random,
  onRetry = () => {},
} = {}) {
  for (let attempt = 0; ; attempt++) {
    signal?.throwIfAborted();
    try {
      return await fn(attempt);                   // return await: so the catch below sees the failure
    } catch (err) {
      if (attempt >= retries || !shouldRetry(err)) throw err;
      const cap = Math.min(maxMs, baseMs * 2 ** attempt);
      const wait = Math.round(random() * cap);    // "full jitter": anywhere in [0, cap]
      onRetry(err, attempt + 1, wait);
      await sleep(wait);
    }
  }
}

class HttpError extends Error {
  constructor(status) {
    super(`HTTP ${status}`);
    this.name = 'HttpError';
    this.status = status;
  }
}

let virtualNow = 0;                               // fake clock for a deterministic demo
const options = {
  shouldRetry: e => e instanceof HttpError && e.status >= 500,
  sleep: async ms => { virtualNow += ms; },
  random: () => 0.5,
  onRetry: (e, n, wait) => console.log(`  t=${virtualNow}ms ${e.message}, retry #${n} in ${wait}ms`),
};

function flaky(statuses) {                        // fails with the given statuses, then succeeds
  return async attempt => {
    if (attempt < statuses.length) throw new HttpError(statuses[attempt]);
    return `ok on attempt ${attempt + 1} at t=${virtualNow}ms`;
  };
}

(async () => {
  for (const [label, statuses] of [['two 503s', [503, 503]], ['a 400', [400]], ['always 503', [503, 503, 503, 503]]]) {
    virtualNow = 0;
    console.log(label + ':');
    try {
      console.log('  ' + await retry(flaky(statuses), options));
    } catch (e) {
      console.log(`  gave up at t=${virtualNow}ms: ${e.message}`);
    }
  }
})();
```

```output
two 503s:
  t=0ms HTTP 503, retry #1 in 50ms
  t=50ms HTTP 503, retry #2 in 100ms
  ok on attempt 3 at t=150ms
a 400:
  gave up at t=0ms: HTTP 400
always 503:
  t=0ms HTTP 503, retry #1 in 50ms
  t=50ms HTTP 503, retry #2 in 100ms
  t=150ms HTTP 503, retry #3 in 200ms
  gave up at t=350ms: HTTP 503
```

Production checklist:

- **Sirf idempotent operations retry karo** (GET, ya idempotency key wala POST). Warna "timeout hua par payment ho gayi thi" → double charge.
- **Kya retry karna hai**: 5xx, 429 (aur `Retry-After` header respect karo), network errors, timeouts. 4xx validation errors nahi.
- **Jitter** zaroori hai: bina jitter ke 10,000 clients ek hi millisecond pe retry karte hain (thundering herd).
- **Total budget** rakho (`AbortSignal.timeout` pass karo), aur user-facing request mein 2-3 retries se zyada nahi.
- Layers mein double retry mat karo (client 3 x gateway 3 x service 3 = 27 calls).

## Interview traps: "kya hoga?"

Pehle khud output socho, phir answer padho. Saare outputs Node 22 ke actual runs hain. Ordering wale puzzles (1, 2, 8) ka order spec se fixed hai, isliye browsers mein bhi same aata hai; `process.on` aur `Promise { ... }` printing Node-specific hain.

### Trap 1: classic ordering puzzle

```js run
async function a1() {
  console.log('a1 start');
  await a2();
  console.log('a1 end');
}
async function a2() {
  console.log('a2');
}

console.log('script start');
setTimeout(() => console.log('setTimeout'), 0);
a1();
new Promise(resolve => {
  console.log('promise executor');
  resolve();
}).then(() => console.log('then 1')).then(() => console.log('then 2'));
console.log('script end');
```

**Answer:**

```output
script start
a1 start
a2
promise executor
script end
a1 end
then 1
then 2
setTimeout
```

Sync phase: "script start", `a1()` ka sync part ("a1 start"), `a2()` poora sync chalta hai ("a2") aur already-fulfilled promise deta hai, `await` pe `a1` pause. Promise executor **synchronously** chalta hai ("promise executor"). "script end". Microtasks FIFO: pehle `a1` ka continuation ("a1 end"), phir "then 1", uske baad hi "then 2" queue hota hai. Aakhir mein macrotask "setTimeout". Native promise ka `await` ek hi microtask tick leta hai, isliye "a1 end" "then 1" se pehle aaya.

### Trap 2: `return value` vs `return promise` ka timing

```js run
async function returnsValue() {
  return 'v';
}
async function returnsPromise() {
  return Promise.resolve('p');
}

returnsPromise().then(v => console.log('returnsPromise ->', v));
returnsValue().then(v => console.log('returnsValue ->', v));
Promise.resolve()
  .then(() => console.log('tick 1'))
  .then(() => console.log('tick 2'))
  .then(() => console.log('tick 3'));
```

**Answer:**

```output
returnsValue -> v
tick 1
tick 2
returnsPromise -> p
tick 3
```

`returnsPromise` pehle call hua, phir bhi uska result do ticks baad aaya. Async function ka promise kisi thenable (yahan ek promise) se resolve hota hai toh spec ek extra job queue karta hai jo `p.then(resolve, reject)` call kare, aur phir `p` ka reaction ek aur job. Value return karne pe ye nahi hota. Real code mein ye kabhi matter nahi karna chahiye; agar tumhara logic microtask ticks pe depend karta hai, toh design galat hai. Interview mein point bas ye hai ki "async function ka promise aur return kiya hua promise do alag objects hain".

### Trap 3: validation error before the first await

```js run
async function validate(input) {
  if (!input) throw new Error('input required');  // before any await
  await null;
  return input;
}

let p;
try {
  p = validate('');
  console.log('A: no exception reached the try block');
} catch (e) {
  console.log('B: caught synchronously');
}
p.catch(e => console.log('C: rejected promise ->', e.message));
```

**Answer:**

```output
A: no exception reached the try block
C: rejected promise -> input required
```

Async function **kabhi synchronously throw nahi karta**, chahe error pehli line pe ho. Throw promise ki rejection ban jaata hai. "B" kabhi nahi chhapta. Normal (non-async) function jo promise return kare, woh validation pe synchronously throw kar sakta hai, toh caller ko dono handle karne padte; isi wajah se promise-returning APIs ko `async` banana cleaner hai: ek hi error channel.

### Trap 4: `total += await` race

```js run
const delay = (ms, value) => new Promise(resolve => setTimeout(() => resolve(value), ms));

async function sumSlowly(values) {
  let total = 0;
  await Promise.all(values.map(async v => {
    total += await delay(30 * v, v);
  }));
  return total;
}

sumSlowly([3, 1, 2]).then(total => console.log('total =', total));
```

**Answer:**

```output
total = 3
```

6 nahi, 3. `total += await x` ka matlab `total = total + (await x)` hai, aur JS `total` ki value **await se pehle** padh leta hai. Teeno callbacks ne `total = 0` padha, phir apni value add karke likha; jo aakhir mein khatam hua (3, 90 ms pe) uski write bachi. Single thread hai, par `await` pe interleaving hoti hai, toh read-modify-write across `await` race hai. Fix: pehle `const v = await ...;` phir `total += v;`, ya better, results collect karke end mein sum.

### Trap 5: `finally` mein `return`

```js run
async function charge() {
  try {
    return await Promise.reject(new Error('card declined'));
  } finally {
    return 'from finally';
  }
}

charge().then(
  v => console.log('resolved:', v),
  e => console.log('rejected:', e.message),
);
```

**Answer:**

```output
resolved: from finally
```

`finally` ka `return` pending exception ko **override** kar deta hai, aur error gayab. Ye sync JS aur Java dono mein bhi hota hai, async kuch naya nahi karta. ESLint ka `no-unsafe-finally` rule ise pakadta hai. `finally` sirf cleanup ke liye.

### Trap 6: `map` with async callback

```js run
const ids = [1, 2, 3];
const users = ids.map(async id => ({ id }));
console.log(users);
console.log(users.length, typeof users[0].then);
Promise.all(users).then(list => console.log(list));
```

**Answer:**

```output
[ Promise { { id: 1 } }, Promise { { id: 2 } }, Promise { { id: 3 } } ]
3 function
[ { id: 1 }, { id: 2 }, { id: 3 } ]
```

`map` async callback ke saath **promises ka array** deta hai, users ka nahi. `users[0].id` `undefined` hoga. `Promise.all` se unwrap karo. (Node fulfilled promise ko `Promise { value }` dikhata hai; browser console mein `Promise {<fulfilled>: ...}` jaisa.)

### Trap 7: timer callback ka error `try/catch` se bahar

```js run
process.on('uncaughtException', e => console.log('[global] uncaughtException:', e.message));
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

async function schedule() {
  try {
    setTimeout(() => {
      throw new Error('thrown inside a timer callback');
    }, 10);
    await delay(30);
    console.log('schedule() finished normally');
  } catch (e) {
    console.log('caught:', e.message);
  }
}

schedule();
```

**Answer:**

```output
[global] uncaughtException: thrown inside a timer callback
schedule() finished normally
```

`try` sirf woh errors pakadta hai jo is function ke execution mein (ya iske `await` kiye promise se) aaye. Timer callback baad mein, alag call stack pe chalta hai; uska error `uncaughtException` banta hai (Node mein bina listener ke process crash, browser mein console error). Callback APIs ko promise mein wrap karo (`new Promise` ke andar `reject` call karo) taaki error `await` se aaye. Yahi baat event emitters aur Node ke callback-style APIs pe bhi hai.

### Trap 8: do async functions ki interleaving

```js run
async function worker(name) {
  for (let i = 1; i <= 3; i++) {
    console.log(name, i);
    await null;
  }
}

worker('A');
worker('B');
console.log('sync code done');
```

**Answer:**

```output
A 1
B 1
sync code done
A 2
B 2
A 3
B 3
```

`worker('A')` ka sync part "A 1" tak chala aur `await` pe ruk gaya; phir `worker('B')` ka "B 1"; phir "sync code done". Uske baad microtasks baari baari: A ka continuation, B ka, A ka... Har `await` ek yield point hai. Java threads jaisi preemption nahi hai (kisi bhi statement ke beech switch nahi hota), par **do awaits ke beech** doosra code chal sakta hai. Isliye Trap 4 jaise races hote hain: shared state ko `await` ke aar-paar consistent mat maano.

::: card
@q `async` function kya return karta hai?
@a Hamesha ek promise. `return v` → promise `v` se fulfill, `throw e` → promise `e` se reject (synchronously throw kabhi nahi), `return p` → naya promise `p` ko adopt karta hai, `p` khud return nahi hota. Isliye TypeScript mein return type `Promise<T>` hi likhna padta hai.
:::

::: card
@q `await` kya karta hai? Thread block hota hai?
@a `await x`: x ko `Promise.resolve(x)` jaisa promise banata hai, function ko pause karta hai, aur settle hone pe value deta hai ya rejection ko usi line pe throw karta hai. Thread block nahi hota: function ka state save hota hai, call stack khaali, event loop baaki kaam karta hai, aur continuation microtask mein chalta hai. Non-promise aur thenables pe bhi chalta hai.
:::

::: card
@q Async function call karne pe kitna code synchronously chalta hai?
@a Pehle `await` tak sab kuch, caller ke call stack pe hi. Pehle `await` pe function pause hota hai aur caller ko pending promise milta hai. Isliye `console.log` order puzzles mein async function ka pehla log turant aata hai, aur await ke baad wala sync code khatam hone ke baad (microtask).
:::

::: card
@q async/await ko generators se kaise samjhaoge?
@a `async function` ≈ generator + runner. `await p` ≈ `yield p`; runner `p.then(v => gen.next(v), e => gen.throw(e))` karta hai, isliye rejection `try/catch` mein aata hai. `return` pe `done: true` aur runner outer promise resolve karta hai. `co` library yahi karti thi, aur TS/Babel purane targets ke liye isi shape ka code (`__awaiter` + generator) banate hain.
:::

::: card
@q Waterfall bug kya hai aur fix kya hai?
@a Independent calls ko ek ke baad ek `await` karna, toh latency sum ho jaati hai (60 + 30 = 90 ms). Fix: dono pehle start karo aur `Promise.all([a(), b()])` karo, latency = slowest call. Sequential tabhi jab doosri call ko pehli ka result chahiye, order matter kare, ya load control karna ho.
:::

::: card
@q "Pehle promises banao, phir ek ek await karo" mein kya problem hai?
@a Parallel toh hai, par agar baad wala promise pehle reject ho jaaye jab tum pehle wale ka wait kar rahe ho, toh us waqt uspe koi handler nahi hai: unhandled rejection (Node 15+ default mein process crash). Baad mein `await` karne se `rejectionHandled` aata hai, par damage ho chuka. `Promise.all`/`allSettled` turant handlers lagata hai, isliye wahi use karo.
:::

::: card
@q `try` ke andar `return p` aur `return await p` mein farak?
@a `return p` turant return karta hai: `finally` jaldi chalta hai aur `p` ki rejection is function ke `catch` mein nahi aati, seedha caller tak jaati hai. `return await p` try ke andar wait karta hai, toh catch pakadta hai aur finally settle ke baad chalta hai. `try` ke bahar dono same; `@typescript-eslint/return-await` (in-try-catch) yahi enforce karta hai. Purana `no-return-await` rule deprecated hai.
:::

::: card
@q `forEach` ke saath `async` callback kyun kaam nahi karta?
@a `forEach` callback ka return value (promise) ignore karta hai aur `undefined` return karta hai, toh koi wait nahi hota: function aage badh jaata hai aur callbacks baad mein chalte hain; rejections unhandled. Sequential ke liye `for...of` + await, parallel ke liye `Promise.all(items.map(async ...))`, limited parallel ke liye pool. `filter(async ...)` bhi galat: har promise truthy hai.
:::

::: card
@q Concurrency limit (max N parallel) kaise implement karoge?
@a N workers banao jo shared index se agla item uthate hain: `while (next < items.length) { const i = next++; results[i] = await fn(items[i]); }`, aur `Promise.all(workers)`. JS single-threaded hai aur read-increment ke beech await nahi, toh lock nahi chahiye. Results index se rakho taaki input order bana rahe. Libraries: p-limit, p-map.
:::

::: card
@q Async generator aur `for await...of` kya hai?
@a `async function*` mein `await` aur `yield` dono. Uska iterator `next()` pe promise of `{ value, done }` deta hai; `for await` har `next()` ko await karta hai. Lazy hai: consumer maange tab hi agla page fetch. `break`/`return` iterator ka `return()` call karta hai, jisse generator ka `finally` chalta hai (cleanup). Use: paginated APIs, streams, `readline`, `ReadableStream`.
:::

::: card
@q Top-level await kahan chalta hai aur risk kya hai?
@a Sirf ES modules mein (`.mjs`, `"type": "module"`, `<script type="module">`); CommonJS/classic script mein SyntaxError. Jo module TLA karta hai, use import karne wale modules uske khatam hone tak evaluate nahi hote. Risk: slow TLA poore app ka startup rokta hai. App entry point pe config/DB init ke liye theek, library code mein avoid.
:::

::: card
@q JS mein promise ko cancel kaise karte hain?
@a Promise khud cancel nahi hota; `AbortController` cooperative pattern hai. `controller.abort(reason)` signal ko aborted karta hai aur `abort` event fire karta hai. Kaam karne wala function signal leta hai (`fetch(url, { signal })`), event pe apna kaam rokta hai, timers clear karta hai aur `signal.reason` se reject karta hai. Lambe loops mein `signal.throwIfAborted()` checkpoints.
:::

::: card
@q `AbortSignal.timeout` aur `AbortSignal.any` kya karte hain?
@a `AbortSignal.timeout(ms)` ms ke baad khud abort hone wala signal deta hai, reason `DOMException` named `TimeoutError`. `AbortSignal.any([a, b])` combined signal deta hai jo kisi bhi input ke abort hone pe usi reason se abort ho: "user cancel ya 5 s timeout, jo pehle". Manual `abort()` ka default reason `AbortError` hota hai, toh `e.name` se dono alag pehchaan sakte ho.
:::

::: card
@q `Promise.race` wala timeout kya nahi karta?
@a Sirf caller ka wait khatam karta hai. Kaam chalta rehta hai: network call, CPU, side effects (payment, email) sab. Java ka `CompletableFuture.orTimeout` bhi yahi karta hai. Kaam rokne ke liye signal kaam tak pass karo (`AbortSignal.timeout(ms)`), aur function ko har step pe signal respect karna chahiye. Race wale timeout mein `clearTimeout` bhi karo, warna timer latakta hai.
:::

::: card
@q Custom error class JS mein sahi tareeke se kaise banate hain?
@a `class X extends Error { constructor(msg, options) { super(msg, options); this.name = new.target.name; } }` aur extra fields (status, orderId). `options` pass karo taaki `cause` set ho: `throw new OrderNotFoundError(id, { cause: httpErr })`, context nahi khota (Java ke cause jaisa). `instanceof` se check, message string matching se nahi. Hamesha Error objects throw karo, strings nahi; TS mein catch variable `unknown` hota hai, pehle narrow karo.
:::

::: card
@q Async code mein errors kis layer pe catch karne chahiye?
@a Jahan kuch useful kar sako. Data layer: low-level errors ko meaningful errors mein badlo (`cause` ke saath). Service: retry/fallback jahan business sense ho, baaki rethrow. Handler/UI: error ko HTTP response ya UI state mein map karo aur yahin log. Global: `unhandledRejection`/`unhandledrejection`, React error boundaries, sirf safety net. Catch karke chupchaap aage badhna sabse bura.
:::

::: card
@q Floating promise kya hai aur kaise bachoge?
@a Promise jo na await hua na `.catch`: error ka owner nahi, aur caller sochta hai kaam ho gaya. Node 15+ mein unhandled rejection default se process crash karta hai; browser mein console error. Fix: await karo; sach mein fire-and-forget ho toh `void p.catch(log)`; `@typescript-eslint/no-floating-promises` aur `no-misused-promises` lint rules on karo; global handler sirf safety net.
:::

::: card
@q Async constructor kyun nahi ho sakta aur alternative kya hai?
@a `new` ko object return karna hota hai, promise nahi; `async constructor` SyntaxError hai. Pattern: cheap sync constructor + `static async create(...)` factory jo await karke `new X(...)` return kare. Object kabhi half-initialized bahar nahi aata, aur errors `await` se aate hain. `this.ready = this.init()` jaise patterns mein har method ko `await this.ready` yaad rakhna padta hai.
:::

::: card
@q Retry with backoff likhte waqt kin cheezon ka dhyaan rakhoge?
@a Sirf transient errors (5xx, 429, network, timeout) retry, 4xx nahi. Exponential backoff (`base * 2^attempt`, cap ke saath) + jitter taaki thundering herd na ho. Max retries aur total time budget (signal). Sirf idempotent operations (ya idempotency key). Loop ke andar `return await fn()` taaki catch failure dekhe. Layers mein retries multiply mat karo.
:::

::: quiz
@q `async function f() { throw new Error('x'); }` ke liye `try { f(); console.log('A'); } catch { console.log('B'); }` kya chhapega?
@options
- B
- A, phir ek unhandled rejection
- A aur B dono
- Kuch nahi, SyntaxError
@answer 2
@explain Async function synchronously throw nahi karta; throw uske promise ki rejection banta hai. `try` ko koi exception nahi mila toh "A" chhapa, aur rejected promise pe koi handler nahi hai, toh unhandled rejection.
:::

::: quiz
@q `async function t() { console.log(2); await null; console.log(4); }` aur script: `console.log(1); t(); Promise.resolve().then(() => console.log(5)); console.log(3);`. Output?
@options
- 1 2 3 4 5
- 1 2 3 5 4
- 1 3 2 4 5
- 1 2 4 3 5
@answer 1
@explain `t()` ka sync part (2) turant chalta hai, `await` pe continuation microtask queue mein. Phir `.then` callback uske peeche queue hota hai. Sync code (3) khatam, phir microtasks FIFO: 4, phir 5.
:::

::: quiz
@q `try { return fetchData(); } catch (e) { return fallback; }` async function ke andar hai aur `fetchData()` reject hota hai. Kya hoga?
@options
- `fallback` return hoga
- SyntaxError
- Function `undefined` return karega
- Rejection catch se bach ke caller tak jaayega
@answer 4
@explain `return p` (bina await) function turant return kar deta hai; `try` block khatam ho chuka hota hai jab `p` reject hota hai, toh catch nahi chalta. `return await fetchData()` likhna chahiye.
:::

::: quiz
@q `getUser()` 200 ms aur `getOrders()` 300 ms leti hai, dono independent. `const u = await getUser(); const o = await getOrders();` vs `const [u, o] = await Promise.all([getUser(), getOrders()]);`. Approximate latency?
@options
- Dono ~300 ms
- Pehla ~500 ms, doosra ~300 ms
- Pehla ~300 ms, doosra ~500 ms
- Dono ~500 ms
@answer 2
@explain Sequential awaits mein `getOrders` tabhi start hoti hai jab `getUser` khatam ho: 200 + 300. `Promise.all` dono saath start karta hai, latency = slowest = 300 ms.
:::

::: quiz
@q `let total = 0; items.forEach(async i => { total += await price(i); }); console.log(total);` kya chhapega (price async hai, items non-empty)?
@options
- Sahi total
- `undefined`
- 0
- `Promise { <pending> }`
@answer 3
@explain `forEach` async callbacks ka wait nahi karta, toh `console.log` kisi bhi price ke aane se pehle chalta hai aur `total` abhi 0 hai. Aur baad mein bhi total galat ho sakta hai, kyunki `total += await` total ko await se pehle padhta hai.
:::

::: quiz
@q `Promise.race([work(), timeout(1000)])` mein timeout pehle reject hota hai. `work()` ka kya hota hai?
@options
- `work()` chalta rehta hai; sirf caller ka wait khatam hua
- `work()` automatically cancel ho jaata hai
- `work()` ka promise bhi reject ho jaata hai
- Process crash hota hai
@answer 1
@explain Race sirf pehla settle hone wala result leta hai; baaki promises aur unke peeche ka kaam chalta rehta hai. Kaam rokna ho toh `AbortSignal` (jaise `AbortSignal.timeout(1000)`) kaam tak pass karo.
:::

::: quiz
@q `const c = new AbortController(); c.abort();` ke baad `c.signal.reason` kya hai?
@options
- `undefined`
- `'aborted'` string
- `DOMException` jiska `name` `'AbortError'` hai
- `Error` jiska `name` `'TimeoutError'` hai
@answer 3
@explain Bina reason ke `abort()` ek `DOMException` named `AbortError` set karta hai. `AbortSignal.timeout()` wale signal ka reason `TimeoutError` hota hai. `abort(myError)` diya toh reason wahi object.
:::

::: quiz
@q Node 22 mein ek rejected promise pe koi handler nahi hai aur `unhandledRejection` listener bhi nahi. Default kya hota hai?
@options
- Kuch nahi, rejection ignore hota hai
- Sirf ek warning print hoti hai
- Error print hota hai aur process exit code 1 ke saath band ho jaata hai
- Promise automatically retry hota hai
@answer 3
@explain Node 15 se default `--unhandled-rejections=throw` hai: unhandled rejection uncaught exception ki tarah treat hota hai aur process crash karta hai. Browser mein sirf console error aata hai.
:::

::: quiz
@q Class ko initialize karne ke liye DB connection (async) chahiye. Best pattern kaunsa hai?
@options
- `async constructor() { this.conn = await connect(); }`
- Constructor mein `connect().then(c => this.conn = c)` aur turant use karna
- Cheap sync constructor + `static async create()` factory jo connect karke `new X(conn)` return kare
- Global variable mein connection
@answer 3
@explain `async constructor` SyntaxError hai, aur constructor mein `.then` se object half-initialized bahar aata hai. Static async factory object ko poora ready hone ke baad hi deta hai aur errors `await` se aate hain.
:::

::: quiz
@q `async function* pages()` ko `for await (const p of pages()) { if (done) break; }` se consume kiya. `break` pe kya hota hai?
@options
- Generator background mein chalta rehta hai aur saare pages fetch karta hai
- Iterator ka `return()` call hota hai, generator ka `finally` chalta hai, aur aage koi page fetch nahi hota
- Error throw hota hai
- Generator agla `yield` tak chalta hai phir rukta hai
@answer 2
@explain `for await` (aur `for...of`) early exit pe iterator ka `return()` call karte hain. Async generator lazy hai, toh aage ka kaam hota hi nahi, aur `finally` mein cleanup (cursor/connection close) chalta hai.
:::
