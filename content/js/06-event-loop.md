# Event loop: microtasks vs macrotasks

Java mein tum request aane pe ek thread pakadte ho (Tomcat ka pool), aur thread block ho jaaye toh koi aur thread kaam sambhal leta hai. JavaScript mein tumhare code ke liye **ek hi thread** hai, phir bhi ek Node server hazaaron connections sambhal leta hai aur browser tab scroll karte waqt network calls bhi karta hai. Ye jaadu **event loop** ka hai. Frontend rounds mein "is code ka output order batao" wala sawaal lagbhag pakka aata hai, aur uska jawab tabhi confidently doge jab queues ka model dimaag mein saaf ho. Aage: engine single-threaded kyun hai par runtime nahi, call stack (aur stack overflow), task queue vs microtask queue, loop ka exact algorithm (ek task → saare microtasks → shayad render → agla task), `setTimeout(fn, 0)` sach mein 0 kyun nahi, microtask starvation, main thread block karna aur kaam ko chunks mein todna, `await` ka microtask wala sach, Node ke event loop phases, `process.nextTick` aur `setImmediate`, browser vs Node ka farak, 8 levels ki output-order puzzles, Java ke thread model se comparison, aur aakhir mein traps. Saare `js run` examples Node 22 pe chalaye gaye hain; output Node ke `console.log` format mein hai.

## Engine single-threaded hai, runtime nahi

Do cheezein alag samjho:

- **Engine** (Chrome/Node mein V8, Firefox mein SpiderMonkey, Safari mein JavaScriptCore): tumhara JS parse, compile aur execute karta hai. Iske paas ek **call stack** aur ek **heap** hai. Tumhara code ek time pe ek hi jagah chalta hai: ek stack, ek thread.
- **Runtime / host** (browser ya Node): engine ko ghar deta hai aur woh saari cheezein jo language mein hain hi nahi. `setTimeout`, `fetch`, DOM events, `fs.readFile` ECMAScript spec ka hissa nahi; ye host APIs hain. Browser mein inhe "Web APIs" kehte hain; Node mein ye libuv (C library: event loop + thread pool) aur Node ki apni bindings se aati hain.

Jab tum `setTimeout(cb, 100)` likhte ho, JS thread 100 ms ruk ke nahi baithta. Timer host ke paas register hota hai, JS aage badh jaata hai. 100 ms baad host `cb` ko ek **queue** mein daal deta hai, aur jab JS thread free hoga tab event loop use stack pe chadhayega. Network ka intezaar OS karta hai (epoll/kqueue), file I/O ka libuv ka thread pool; tumhara JS sirf "kaam ho gaya" wale callbacks chalata hai.

```mermaid
flowchart LR
    S["Call stack (JS thread)"] -->|"setTimeout, fetch, fs"| H["Host: Web APIs / libuv"]
    H -->|"timer fired, response came"| T["Task queue"]
    S -->|"then, queueMicrotask, await"| M["Microtask queue"]
    M -->|"drained first"| S
    T -->|"one task when stack is empty"| S
```

```js run
console.log('1. sync: register a 100 ms timer');
setTimeout(() => console.log('4. timer callback (host queued it, loop ran it)'), 100);
console.log('2. sync: JS did not wait for the timer');
for (let i = 0; i < 3; i++) {}
console.log('3. sync: script finished, call stack is empty now');
```

```output
1. sync: register a 100 ms timer
2. sync: JS did not wait for the timer
3. sync: script finished, call stack is empty now
4. timer callback (host queued it, loop ran it)
```

Isliye kehte hain: **JS single-threaded hai, par JS runtime nahi**. Engine ka ek thread tumhara code chalata hai; intezaar (timers, network, disk) host ke dusre threads ya OS karta hai.

::: interview
"JavaScript single-threaded hai toh async kaise hota hai?" ka crisp jawab: "Mera JS code ek thread pe ek call stack mein chalta hai. Waiting ka kaam host karta hai: browser ke Web APIs ya Node mein libuv aur OS. Kaam khatam hone pe host callback ko queue mein daalta hai, aur event loop stack khaali hone pe queue se agla callback chalata hai. Toh concurrency hai, par mere code ka parallel execution nahi."
:::

## Call stack aur heap

**Call stack** function calls ka stack hai: function call hua toh frame push, return hua toh pop. Jab tak stack khaali nahi hota, event loop koi naya callback shuru nahi kar sakta. Ye ek line poore chapter ki chaabi hai: **callbacks sirf tab chalte hain jab stack khaali ho** (ek microtask apne aap mein bhi ek callback hai jo khaali stack pe chalta hai).

```js run
function c() { console.log('    in c (stack: main > a > b > c)'); }
function b() { console.log('  enter b'); c(); console.log('  leave b'); }
function a() { console.log('enter a'); b(); console.log('leave a'); }
a();
console.log('stack empty, now the loop can pick the next callback');
```

```output
enter a
  enter b
    in c (stack: main > a > b > c)
  leave b
leave a
stack empty, now the loop can pick the next callback
```

Stack ki size limited hai. Base case bhool gaye toh frames bharte jaate hain aur engine `RangeError` phenkta hai. Java ke `StackOverflowError` ka cousin, par ye ek normal JS exception hai jo catch ho sakta hai:

```js run
function countDown(n) {
  return countDown(n - 1); // no base case
}

try {
  countDown(10);
} catch (e) {
  console.log(e instanceof RangeError, '|', e.name, '|', e.message);
}
```

```output
true | RangeError | Maximum call stack size exceeded
```

Kitni depth pe phatega woh engine, frame size aur stack size pe depend karta hai (Node mein hazaaron frames), isliye maine number print nahi kiya. Ek misconception bhi saaf karo: `setTimeout(recurse, 0)` se "recursion" karo toh stack overflow **nahi** hota, kyunki har call ek naye task mein khaali stack pe shuru hoti hai.

**Heap** woh jagah hai jahan objects, closures aur arrays rehte hain; garbage collector yahi saaf karta hai. Event loop ke liye heap ka role bas itna hai ki callback jo variables capture karta hai (closure, [js-02](#/topic/js-02)) woh heap pe zinda rehte hain jab tak callback queue mein pada hai.

## Do tarah ki queues: tasks aur microtasks

HTML spec "task" aur "microtask" bolta hai; community mein "task" ko **macrotask** bhi kehte hain. Same cheez.

| | Task (macrotask) | Microtask |
|---|---|---|
| Kaun banata hai | `setTimeout`, `setInterval`, I/O callbacks, UI events (click, keypress), `MessageChannel` message, Node mein `setImmediate` | Promise reactions (`then`/`catch`/`finally` callbacks), `await` ke baad ka code, `queueMicrotask`, `MutationObserver` (browser) |
| Ek loop iteration mein kitne | **Ek** | **Saare**, jab tak queue khaali na ho (beech mein naye aaye toh woh bhi) |
| Queue | Kai task queues ho sakti hain (timers, user input, network); browser chunta hai kis queue se agla task le | Ek hi microtask queue (FIFO) |
| Rendering beech mein? | Do tasks ke beech browser render kar sakta hai | Microtasks ke beech kabhi nahi |

Yaad rakhne ka tareeka: **microtask = "is kaam ke turant baad, kisi aur kaam se pehle"**. Promise ka `then` isi liye microtask hai: jo code abhi chal raha hai uske khatam hote hi, par kisi naye event ya timer se pehle, result handle ho jaaye.

Node mein ek teesri cheez bhi hai: **`process.nextTick` queue**, jo promise microtasks se bhi pehle khaali hoti hai. Uski baat Node wale section mein.

## Event loop ka algorithm

Simplified browser loop (HTML spec ka saar, pseudo-code):

```js
// Pseudo-code of one browser event loop iteration (not real API)
while (true) {
  const task = pickOldestTaskFromSomeTaskQueue(); // timers, input, network...
  if (task) run(task);                             // runs until the call stack is empty

  while (microtaskQueue.length > 0) {              // microtask checkpoint
    const job = microtaskQueue.shift();
    run(job);                                      // may enqueue more microtasks: they run too
  }

  if (isRenderingOpportunity()) {                  // roughly once per display frame (~16.7 ms at 60 Hz)
    runAnimationFrameCallbacks();                  // requestAnimationFrame callbacks
    recalcStyleLayoutAndPaint();
  }
}
```

Teen rules jo saari puzzles solve karte hain:

1. **Sync code pehle**: poora script (khud ek task hai) chalega, beech mein koi callback nahi.
2. **Har task ke baad microtask queue poori khaali**: aur draining ke dauraan jo naye microtasks bane, woh bhi isi round mein chalenge.
3. **Phir hi agla task**: ek loop iteration mein sirf ek task.

```js run
console.log('script start');                       // part of the first task (the script)

setTimeout(() => console.log('timeout (a new task)'), 0);

Promise.resolve().then(() => {
  console.log('micro 1');
  Promise.resolve().then(() => console.log('micro 3 (queued while draining)'));
});
queueMicrotask(() => console.log('micro 2'));

console.log('script end');
```

```output
script start
script end
micro 1
micro 2
micro 3 (queued while draining)
timeout (a new task)
```

Step by step:

| Step | Chal raha hai | Microtask queue | Task queue |
|---|---|---|---|
| 1 | Script: `script start`, timer register, 2 microtasks queue, `script end` | `micro 1`, `micro 2` | `timeout` (timer fire hone ke baad) |
| 2 | Drain: `micro 1` (naya `micro 3` queue hua) | `micro 2`, `micro 3` | `timeout` |
| 3 | Drain: `micro 2`, phir `micro 3` | khaali | `timeout` |
| 4 | Agla task: `timeout` | khaali | khaali |

`micro 3` timer se pehle aaya kyunki rule 2: draining tab tak chalti hai jab tak queue khaali na ho, chahe naye microtasks beech mein aate rahein.

### Rendering kahan aata hai

Browser roughly har display frame pe (60 Hz screen pe ~16.7 ms) render karne ka *mauka* leta hai, **tasks ke beech**, aur sirf tab jab kuch badla ho. Render se pehle `requestAnimationFrame` (rAF) callbacks chalte hain. Iske teen practical matlab:

- Ek hi task mein DOM ko do baar badla toh user sirf aakhri state dekhega; beech ki state kabhi paint nahi hoti.
- Microtasks render se pehle poore chalte hain, toh microtask mein kiya DOM change usi frame mein dikhega.
- Animation ke liye `setTimeout(fn, 16)` nahi, `requestAnimationFrame(fn)`: ye frame ke saath sync rehta hai aur hidden tab mein pause ho jaata hai.

```js
// Browser-only
const box = document.querySelector('#box');

button.addEventListener('click', () => {
  box.style.display = 'block';   // never painted ...
  box.style.display = 'none';    // ... only the final state of this task is rendered
});

function slideRight() {
  let x = 0;
  function frame() {
    x += 4;
    box.style.transform = `translateX(${x}px)`;   // one update per frame
    if (x < 300) requestAnimationFrame(frame);    // runs before the next paint
  }
  requestAnimationFrame(frame);
}
```

| Browser mein ek frame ka order | Kya hota hai |
|---|---|
| 1. Ek task | Jaise click handler, timer callback, ya message |
| 2. Microtask checkpoint | Saare promise callbacks, `await` continuations, `MutationObserver` |
| 3. (Rendering opportunity ho toh) rAF callbacks | Har rAF callback ke baad bhi microtasks drain hote hain |
| 4. Style → layout → paint | Screen update |
| 5. Agla task | Loop continue |

::: note
Ye order spec ka model hai; browsers frames skip kar sakte hain (kuch badla hi nahi, tab hidden hai, ya machine busy hai). Isliye "rAF timeout se pehle chalega ya baad" jaise sawaal ka jawab browser aur timing pe depend karta hai. Interview mein bolo ki rAF next paint se pehle chalta hai, aur render tasks ke beech hota hai, microtasks ke beech nahi.
:::

## Macrotasks vs microtasks: kaun kahan

```js run
const { port1, port2 } = new MessageChannel();
port1.onmessage = () => {
  console.log('task: MessageChannel message');
  port1.close();
};
port2.postMessage('hi');

Promise.resolve().then(() => console.log('micro: promise then'));
queueMicrotask(() => console.log('micro: queueMicrotask'));
(async () => {
  await undefined;
  console.log('micro: code after await');
})();

console.log('sync: script end');
```

```output
sync: script end
micro: promise then
micro: queueMicrotask
micro: code after await
task: MessageChannel message
```

Message pehle post hua tha, phir bhi teeno microtasks (`then`, `queueMicrotask`, `await` ke baad ka code) sync ke turant baad aaye, us order mein jis order mein queue hue (FIFO); message task sabse baad. Ek baat: alag task sources ke *aapas* ka order (jaise timer vs message) Node aur browsers mein alag ho sakta hai aur timing pe depend karta hai, isliye uspe logic mat banao. Isi wajah se maine is demo mein timer nahi daala.

`queueMicrotask(fn)` seedha microtask queue karta hai, bina promise object banaye. Do fayde: koi promise allocation nahi, aur `fn` throw kare toh error **normal uncaught error** ki tarah report hota hai (promise ke andar hota toh woh rejected promise ban jaata aur kahin chhup sakta tha).

`MutationObserver` (browser) DOM changes ko microtask mein batch karta hai: ek task mein 100 DOM changes, callback ek baar, sab records ke saath.

```js
// Browser-only: the observer callback is a microtask
const target = document.querySelector('#list');
new MutationObserver(records => console.log('mutations:', records.length))
  .observe(target, { childList: true });

target.append(document.createElement('li'));
target.append(document.createElement('li'));
console.log('sync done');
// sync done
// mutations: 2   <- one microtask with both records, before any timer
```

## `setTimeout(fn, 0)` sach mein 0 nahi hai

`setTimeout(fn, delay)` ka matlab hai: **"kam se kam `delay` ms baad `fn` ko task queue mein daalna"**. Ye *exact* time ki guarantee nahi, *minimum* hai. Asli delay = delay + jitna time queue mein pehle se pade kaam aur current sync code ko lage.

| Rule | Browser | Node |
|---|---|---|
| `0` ka matlab | Spec mein 0, par timer hamesha ek naye task mein chalta hai | `delay < 1` ya `> 2147483647` ko 1 ms maan leta hai |
| Nested timers | Spec: nesting level 5 se zyada ho toh minimum **4 ms** (clamping) | Ye clamping nahi hai |
| Background tab | Browsers timers throttle karte hain (aam taur pe ~1 second mein ek baar tak; lambe hidden tabs pe Chrome aur bhi aggressive) | Lagu nahi |
| Bahut bada delay | 32-bit signed se zyada ho toh overflow, aksar turant chal jaata hai | 1 ms maan leta hai (warning ke saath), Trap 8 |

Same delay wale timers registration order mein chalte hain, aur chhota delay pehle:

```js run
setTimeout(() => console.log('C: 10 ms'), 10);
setTimeout(() => console.log('A: 0 ms'), 0);
setTimeout(() => console.log('B: 0 ms, registered after A'), 0);
console.log('sync first, always');
```

```output
sync first, always
A: 0 ms
B: 0 ms, registered after A
C: 10 ms
```

### `setInterval` drift aur recursive `setTimeout`

`setInterval(fn, 100)` har 100 ms pe "fn ko queue karo" bolta hai, par agar main thread busy hai toh callbacks late hote hain, aur `fn` khud lamba ho toh intervals ka gap chhota pad jaata hai. Ticks **jama nahi hote** (busy thread ke baad 5 missed ticks ek saath nahi chalte), bas chhoot jaate hain ya khisak jaate hain. Do common fixes:

```js
// 1. Recursive setTimeout: the next run is scheduled only after this one finishes,
//    so there is always a full gap and runs never overlap.
function poll() {
  fetch('/api/status')
    .then(r => r.json())
    .then(render)
    .finally(() => setTimeout(poll, 5000));
}
poll();

// 2. For a clock or countdown, never count ticks: compute from the real time on every tick.
const endsAt = Date.now() + 60_000;
const timer = setInterval(() => {
  const left = Math.max(0, endsAt - Date.now());
  label.textContent = `${Math.ceil(left / 1000)} s`;
  if (left === 0) clearInterval(timer);
}, 250);
```

::: tip
Countdown timer ya OTP resend button banana ho (machine coding mein common), toh "har second `count--`" mat karo; background tab throttling aur busy thread ke baad count galat ho jaayega. End time store karo aur har tick pe `endsAt - Date.now()` nikalo.
:::

## Microtask starvation

Rule 2 ka ulta pehlu: microtask queue **khaali hone tak** drain hoti hai. Agar har microtask naya microtask queue karta rahe, toh loop kabhi agle task ya render tak pahunchta hi nahi. Timers, clicks, network callbacks, paint: sab ruk jaate hain. Bounded demo (1 lakh microtasks, phir ruk jaata hai):

```js run
let count = 0;
setTimeout(() => console.log(`timer ran only after ${count} microtasks`), 0);

function spin() {
  count++;
  if (count < 100000) queueMicrotask(spin); // each microtask queues the next one
}
queueMicrotask(spin);
console.log('sync done, timer is already due');
```

```output
sync done, timer is already due
timer ran only after 100000 microtasks
```

Timer 0 ms ka tha aur turant "due" tha, phir bhi usne 1 lakh microtasks ka intezaar kiya. Agar `count < 100000` ki shart hata do, toh timer kabhi nahi chalega aur browser tab freeze ho jaayega (Node mein process 100% CPU pe atka):

```js
// Never do this: the microtask queue never empties, so no task or render ever runs again
function forever() {
  Promise.resolve().then(forever);
}
forever();
```

Same loop `setTimeout(forever, 0)` se banao toh page freeze **nahi** hota: har iteration ek naya task hai, aur do tasks ke beech browser render aur input handle kar leta hai. Yahi microtask aur task ka core trade-off hai: microtask = jaldi aur turant, par baaki sabko rok ke; task = thoda late, par sabko baari milti hai.

## Main thread block karna

Ek hi thread hai, toh lamba sync kaam (bada JSON parse, 1 lakh rows sort, heavy loop) chalte waqt **kuch bhi** nahi chalta: na timer, na click handler, na paint. Browser mein page "jam" lagta hai; Node server mein us waqt aayi saari requests wait karti hain.

```js run
const start = Date.now();
setTimeout(() => {
  console.log('timer asked for 10 ms; ran after the loop:', Date.now() - start >= 100);
}, 10);

while (Date.now() - start < 100) {
  // busy loop: blocks the only JS thread for ~100 ms
}
console.log('busy loop done');
```

```output
busy loop done
timer asked for 10 ms; ran after the loop: true
```

Timer 10 ms pe due tha, par loop chal raha tha, toh woh ~100 ms ke baad hi chal paya. Browser mein 50 ms se lamba task "long task" kehlata hai aur input responsiveness (INP) kharab karta hai.

### Kaam ko chunks mein todo (yield to the loop)

Lamba kaam todo aur beech mein loop ko saans lene do, taaki doosre tasks (clicks, render) ko baari mile:

```js run
const items = Array.from({ length: 9 }, (_, i) => i + 1);
let sum = 0;

function processChunk(from) {
  const to = Math.min(from + 3, items.length);
  for (let i = from; i < to; i++) sum += items[i];
  console.log(`chunk ${from}-${to - 1} done, sum so far ${sum}`);
  if (to < items.length) setTimeout(() => processChunk(to), 0); // yield, continue in a new task
  else console.log('all done, sum =', sum);
}

setTimeout(() => console.log('  >> a click handler got its turn'), 0); // some other pending task
processChunk(0);
```

```output
chunk 0-2 done, sum so far 6
  >> a click handler got its turn
chunk 3-5 done, sum so far 21
chunk 6-8 done, sum so far 45
all done, sum = 45
```

Pehla chunk sync chala, phir "click" wale task ko baari mili, phir baaki chunks. Agar sab ek loop mein hota, click poore kaam ke baad hi chalta. Browser mein yield karne ke options:

```js
// Browser-only ways to yield between chunks
await new Promise(r => setTimeout(r, 0));            // works everywhere (nested timers may get the 4 ms clamp)

if (globalThis.scheduler?.yield) {
  await scheduler.yield();                           // newer API (Chromium-based browsers), check support first
}

// A promise or queueMicrotask does NOT yield: it is a microtask, so nothing else runs in between
await Promise.resolve();                             // no click, no paint happens here
```

### Sach mein CPU-heavy kaam: Web Workers

Image processing, bade CSV ka parse, crypto: inhe main thread se hata ke **Web Worker** mein daalo. Worker ek alag thread pe apne event loop ke saath chalta hai, DOM access nahi kar sakta, aur main thread se sirf messages (`postMessage`, structured clone) se baat karta hai.

```js
// main.js (browser)
const worker = new Worker(new URL('./parse-worker.js', import.meta.url), { type: 'module' });
worker.onmessage = (e) => renderTable(e.data);   // arrives as a task on the main thread
worker.postMessage(csvText);                     // copied (structured clone), not shared

// parse-worker.js
self.onmessage = (e) => {
  const rows = e.data.split('\n').map(line => line.split(','));   // heavy work, off the main thread
  self.postMessage(rows);
};
```

Node mein iska equivalent `worker_threads` hai. Node ka libuv thread pool (default 4 threads, `UV_THREADPOOL_SIZE`) `fs`, `dns.lookup`, `crypto` ke kuch functions aur `zlib` ka kaam karta hai; network sockets OS ke async mechanism se chalte hain, thread pool se nahi. Tumhara JS fir bhi ek hi thread pe hai.

## `await` = microtask continuation

`async` function **sync chalna shuru hota hai** aur pehle `await` tak sync hi chalta hai. `await x` pe function "pause" hota hai: baaki body ek continuation ban jaati hai jo `x` settle hone ke baad **microtask** ki tarah chalegi, aur caller ko turant ek pending promise mil jaata hai. Detail [js-08](#/topic/js-08) mein; yahan sirf loop wala hissa:

```js run
async function loadUser() {
  console.log('2. loadUser: sync part, before await');
  const name = await 'Asha';               // even a plain value: the rest waits for a microtask
  console.log('4. loadUser: after await, got', name);
}

console.log('1. before call');
const p = loadUser();
console.log('3. after call, p is', p);
p.then(() => console.log('5. loadUser promise fulfilled'));
```

```output
1. before call
2. loadUser: sync part, before await
3. after call, p is Promise { <pending> }
4. loadUser: after await, got Asha
5. loadUser promise fulfilled
```

`p` print kiya tab woh `Promise { <pending> }` tha (Node ka format; Chrome console `Promise {<pending>}` dikhata hai). `await` ka matlab "thread ko rok do" **nahi** hai: caller aage badh gaya aur `3` pehle chhapa. Java mein `future.get()` thread block karta hai; JS ka `await` sirf apne function ko suspend karta hai.

### Kitne ticks?

Ye usually interview depth se zyada hai, par puzzles mein kaam aata hai. Modern engines mein (ES2019 ke optimisation ke baad):

- `await nativePromise` ya `await value`: continuation **1 microtask tick** baad.
- `async` function se `return value`: promise turant fulfill, `then` callback 1 tick baad.
- `async` function se `return somePromise` (ya `resolve(somePromise)`): **2 extra ticks**, kyunki engine pehle ek job mein us promise pe `then` lagata hai, aur phir ek aur job mein result adopt karta hai.

Tick counter se dekho:

```js run
const out = [];
async function plain() { return 'value'; }
async function wrapped() { return Promise.resolve('promise'); }
async function awaited() { await null; return 'await'; }

wrapped().then(() => out.push('return promise'));
plain().then(() => out.push('return value'));
awaited().then(() => out.push('await then return'));

let tick = 0;
(function count() {
  out.push(`tick${++tick}`);
  if (tick < 5) Promise.resolve().then(count);
})();

setTimeout(() => console.log(out.join(' | ')), 0);
```

```output
tick1 | return value | tick2 | await then return | tick3 | return promise | tick4 | tick5
```

`return value` pehle tick ke saath, `await` wala ek tick baad, aur `return promise` aur ek tick baad. Practical lesson: `return await p` aur `return p` ke beech output order mein ek-do ticks ka farak aa sakta hai; isliye real code mein kabhi bhi do independent promise chains ke **relative** order pe logic mat banao. Ye ticks engine optimisations se pehle badal chuke hain (pehle `await` 3 ticks leta tha), isliye exact counts ko "Node 22 pe aisa hai" ki tarah bolo.

## Node.js ka event loop: phases

Node ka loop libuv chalata hai aur iske **phases** hain. Har phase ki apni FIFO queue hai:

```mermaid
flowchart TB
    A["timers: setTimeout, setInterval"] --> B["pending callbacks: some deferred system errors"]
    B --> C["idle, prepare: internal"]
    C --> D["poll: get new I/O events, run I/O callbacks, may wait here"]
    D --> E["check: setImmediate"]
    E --> F["close callbacks: socket.on close"]
    F --> A
```

| Phase | Kya chalta hai |
|---|---|
| timers | Jin `setTimeout`/`setInterval` ka time aa gaya |
| pending callbacks | Kuch system-level callbacks jo pichhle round se deferred the (jaise kuch TCP errors) |
| idle, prepare | Node internal |
| poll | Naye I/O events lo aur unke callbacks chalao (fs, network). Kuch aur karne ko na ho toh yahin wait karta hai |
| check | `setImmediate` callbacks |
| close callbacks | `socket.on('close')` jaise |

Aur sabse important: **har ek callback ke baad** (kisi bhi phase mein) Node pehle `process.nextTick` queue khaali karta hai, phir promise microtask queue. Node 11 se pehle ye phase ke end mein hota tha, isliye purane blogs mein alag output milega; ab Node browser jaisa behave karta hai:

```js run
setTimeout(() => {
  console.log('timer 1');
  Promise.resolve().then(() => console.log('  micro from timer 1'));
}, 20);
setTimeout(() => {
  console.log('timer 2');
  Promise.resolve().then(() => console.log('  micro from timer 2'));
}, 20);
```

```output
timer 1
  micro from timer 1
timer 2
  micro from timer 2
```

Dono timers same timers phase mein the, phir bhi timer 1 ka microtask timer 2 se pehle chala.

### `process.nextTick`: promise microtasks se bhi pehle

`process.nextTick(fn)` Node-only hai, aur iski queue **promise microtask queue se pehle** khaali hoti hai. Naam confusing hai: ye "next tick of the loop" pe nahi, balki "current operation ke turant baad" chalta hai.

```js run
Promise.resolve().then(() => console.log('then 1'));
process.nextTick(() => console.log('nextTick 1'));
Promise.resolve().then(() => console.log('then 2'));
process.nextTick(() => console.log('nextTick 2'));
console.log('sync');
```

```output
sync
nextTick 1
nextTick 2
then 1
then 2
```

Kab use karein? Library code mein jab API ko **hamesha async** behave karwana ho (callback kabhi sync, kabhi async ho toh bugs aate hain, "Zalgo" problem), ya event emit karne se pehle caller ko listener lagane ka mauka dena ho. Node docs khud kehte hain ki zyadatar cases mein `queueMicrotask` ya `setImmediate` behtar hai. Aur starvation ka risk yahan bhi hai: recursive `nextTick` I/O ko bhookha maar sakta hai.

### `setImmediate` vs `setTimeout(fn, 0)`

Main module se dono ko ek saath lagao toh **order guaranteed nahi**: depends karta hai ki loop shuru hone tak 1 ms ka timer due hua ya nahi (machine ki speed, process load).

```js
// Main module: the order of these two is NOT deterministic
setTimeout(() => console.log('timeout'), 0);
setImmediate(() => console.log('immediate'));
```

Par kisi **I/O callback ke andar** (poll phase) ya **timer callback ke andar** order fix hai: loop ka agla phase check hai, toh `setImmediate` pehle; timer agle round ke timers phase tak rukta hai.

```js run
const fs = require('node:fs');

fs.readFile(__filename, () => {              // we are in the poll phase now
  setTimeout(() => console.log('I/O: timeout'), 0);
  setImmediate(() => console.log('I/O: immediate'));
});
```

```output
I/O: immediate
I/O: timeout
```

```js run
setTimeout(() => {                           // we are in the timers phase now
  setTimeout(() => console.log('timer: timeout'), 0);
  setImmediate(() => console.log('timer: immediate'));
}, 0);
```

```output
timer: immediate
timer: timeout
```

Maine dono ko kai baar chala ke dekha: order har baar same. Interview line: "`setImmediate` check phase mein chalta hai, poll ke turant baad; I/O callback ke andar woh hamesha pehle aayega. Main module se dono ka order process timing pe depend karta hai."

### Browser vs Node

| Cheez | Browser | Node |
|---|---|---|
| Waiting kaun karta hai | Browser ke Web APIs / threads | libuv (OS async I/O + thread pool) |
| Task sources | Timers, user input, network, `MessageChannel`, `postMessage` | Phases: timers, poll (I/O), check (`setImmediate`), close |
| Microtasks | Promise reactions, `queueMicrotask`, `MutationObserver` | Promise reactions, `queueMicrotask`; plus `process.nextTick` queue jo inse pehle chalti hai |
| Rendering step | Haan: rAF → style → layout → paint, tasks ke beech | Nahi |
| `setImmediate` | Standard nahi | Haan (check phase) |
| `setTimeout(fn, 0)` | Nested 5+ levels pe 4 ms clamp; background tab throttling | 1 ms minimum, koi nesting clamp nahi |
| Microtasks kab drain | Har task ke baad, aur har callback ke baad jab stack khaali ho | Har callback ke baad (Node 11+): pehle nextTick queue, phir promises |
| CPU-heavy kaam | Web Workers | `worker_threads`, child processes |

## Output-order puzzles: easy se hard

Har puzzle ko pehle khud solve karo: kagaz pe teen columns banao (stack/sync, microtasks, tasks) aur ek ek line chalao. Phir output dekho.

### Level 1: sync + timeout + promise

```js run
console.log('A');
setTimeout(() => console.log('B'), 0);
Promise.resolve().then(() => console.log('C'));
console.log('D');
```

```output
A
D
C
B
```

Sync: `A`, `D`. Microtask queue: `C`. Task queue: `B`. Sync → microtasks → task.

### Level 2: do promise chains interleave karti hain

```js run
Promise.resolve()
  .then(() => console.log('a1'))
  .then(() => console.log('a2'))
  .then(() => console.log('a3'));

Promise.resolve()
  .then(() => console.log('b1'))
  .then(() => console.log('b2'));
```

```output
a1
b1
a2
b2
a3
```

Common galat jawab: `a1 a2 a3 b1 b2`. Har `then` callback tabhi queue hota hai jab pichhla step **fulfill** ho. Shuru mein queue = [a1, b1]. `a1` chala → uska promise fulfill → `a2` queue ke **peeche** laga: [b1, a2]. `b1` chala → [a2, b2]. Aise hi zig-zag. Chain ka har step ek alag microtask hai.

### Level 3: timeout ke andar promise, promise ke andar timeout

```js run
setTimeout(() => {
  console.log('t1');
  Promise.resolve().then(() => console.log('t1 -> micro'));
}, 0);

Promise.resolve().then(() => {
  console.log('p1');
  setTimeout(() => console.log('p1 -> timeout'), 0);
});

setTimeout(() => console.log('t2'), 0);
console.log('sync');
```

```output
sync
p1
t1
t1 -> micro
t2
p1 -> timeout
```

| Step | Chala | Microtasks | Tasks |
|---|---|---|---|
| Script | `sync` | [p1] | [t1, t2] |
| Drain | `p1` (naya timer) | [] | [t1, t2, p1->timeout] |
| Task t1 | `t1` | [t1->micro] | [t2, p1->timeout] |
| Drain | `t1 -> micro` | [] | [t2, p1->timeout] |
| Task t2 | `t2` | [] | [p1->timeout] |
| Task | `p1 -> timeout` | [] | [] |

Key: `t1 -> micro` **t2 se pehle**, kyunki har task ke baad microtasks drain hote hain. Aur promise ke andar ka timer queue ke end mein laga.

### Level 4: async function aur await

```js run
async function load() {
  console.log('load start');
  await null;
  console.log('load after await');
}

console.log('script start');
load();
Promise.resolve().then(() => console.log('then'));
console.log('script end');
```

```output
script start
load start
script end
load after await
then
```

`load()` ka `await` tak ka hissa sync hai, isliye `load start` script ke beech mein. `await null` ne continuation queue kiya **`then` se pehle**, toh `load after await` pehle.

### Level 5: queueMicrotask, then aur draining

```js run
queueMicrotask(() => {
  console.log('m1');
  queueMicrotask(() => console.log('m3 (queued by m1)'));
});
Promise.resolve().then(() => console.log('m2'));
setTimeout(() => console.log('task'), 0);
console.log('sync');
```

```output
sync
m1
m2
m3 (queued by m1)
task
```

`queueMicrotask` aur `then` ek hi FIFO queue mein jaate hain. `m3` queue ke end mein laga (m2 ke baad), par task se pehle chala.

### Level 6: `process.nextTick` vs `then` (Node)

```js run
Promise.resolve().then(() => {
  console.log('then 1');
  process.nextTick(() => console.log('nextTick queued by then 1'));
});
process.nextTick(() => {
  console.log('nextTick 1');
  Promise.resolve().then(() => console.log('then queued by nextTick 1'));
});
setImmediate(() => console.log('immediate'));
Promise.resolve().then(() => console.log('then 2'));
console.log('sync');
```

```output
sync
nextTick 1
then 1
then 2
then queued by nextTick 1
nextTick queued by then 1
immediate
```

| Step | Chala | nextTick queue | Promise queue |
|---|---|---|---|
| Script | `sync` | [nt1] | [then1, then2] |
| nextTicks pehle | `nextTick 1` | [] | [then1, then2, then-from-nt1] |
| Promise queue poori | `then 1` (naya nextTick), `then 2`, `then queued by nextTick 1` | [nt-from-then1] | [] |
| Phir nextTicks | `nextTick queued by then 1` | [] | [] |
| Check phase | `immediate` | | |

Surprise wali line: `nextTick queued by then 1` promise queue khatam hone ke **baad** aaya. Node pehle nextTick queue drain karta hai, phir V8 ki promise queue (V8 use poora khaali karta hai), aur phir dobara nextTicks check karta hai. Promise queue ke beech mein nextTick ghus nahi sakta.

### Level 7: `return promise` ke extra ticks

```js run
async function a() { return 'a'; }
async function b() { return Promise.resolve('b'); }

b().then(v => console.log(v));
a().then(v => console.log(v));
Promise.resolve()
  .then(() => console.log('p1'))
  .then(() => console.log('p2'))
  .then(() => console.log('p3'));
```

```output
a
p1
p2
b
p3
```

`b` pehle call hua phir bhi baad mein chhapa. `b` ka promise ek doosre promise se resolve ho raha hai: tick 1 mein engine inner promise pe `then` lagata hai, tick 2 mein outer resolve hota hai, tick 3 mein `b` ka `then` callback. Tab tak `a`, `p1`, `p2` nikal chuke. Ye wahi "2 extra ticks" hain.

### Level 8: classic mega puzzle

```js run
async function async1() {
  console.log('async1 start');
  await async2();
  console.log('async1 end');
}
async function async2() {
  console.log('async2');
}

console.log('script start');
setTimeout(() => console.log('setTimeout'), 0);
async1();
new Promise(resolve => {
  console.log('promise1');
  resolve();
}).then(() => console.log('promise2'));
console.log('script end');
```

```output
script start
async1 start
async2
promise1
script end
async1 end
promise2
setTimeout
```

1. `script start` (sync). Timer register.
2. `async1()`: `async1 start` sync. `async2()` call: `async2` sync, woh fulfilled promise return karta hai. `await` continuation (async1 end) microtask queue mein.
3. `new Promise` ka executor **sync** chalta hai: `promise1`. `resolve()` → `then` callback (promise2) queue mein, `async1 end` ke peeche.
4. `script end`.
5. Microtasks: `async1 end`, `promise2`. Phir task: `setTimeout`.

::: interview
Aise sawaal ka jawab dete waqt sirf output mat bolo, **queues bolte hue** solve karo: "ye sync hai, ye microtask queue mein gaya, ye task queue mein, ab stack khaali hai toh microtasks drain honge..." Interviewer reasoning grade karta hai. Aur jo cheez guaranteed nahi (jaise main module mein `setTimeout` vs `setImmediate`), use confidently "non-deterministic" bolna bhi marks deta hai.
:::

## Java se comparison

| | Java (Spring MVC / Tomcat) | Java (virtual threads) | Node.js |
|---|---|---|---|
| Model | Thread per request, pool se (Tomcat default max 200) | Har request ek virtual thread, blocking sasta | Ek JS thread + event loop |
| Request DB call pe wait kare | Woh thread block, baaki threads kaam karte hain | Virtual thread park, carrier free | Callback/`await`; thread free rehta hai doosri requests ke liye |
| Shared state | Threads ke beech: locks, `volatile`, `ConcurrentHashMap` ([MT track](#/topic/mt-06)) | Same | Ek thread, toh data race nahi (par async steps ke beech state badal sakti hai) |
| CPU-heavy kaam | Bas thread pool badhao, cores use honge | Same | Main thread block, poora server ruk jaata hai; `worker_threads` chahiye |
| Async composition | `CompletableFuture` ([mt-08](#/topic/mt-08)) | Seedha blocking code ([mt-13](#/topic/mt-13)) | Promises, `async/await` ([js-07](#/topic/js-07), [js-08](#/topic/js-08)) |

Java mein bhi event-loop wali duniya hai: Netty, Vert.x aur Spring WebFlux ek chhote se event-loop thread group pe chalte hain, aur unka bhi golden rule wahi hai: **event loop thread ko block mat karo**. WebFlux handler mein JDBC call daali toh woh Node mein `while` loop jaisa hi nuksaan karti hai. Javascript mein ek fayda bhi hai: ek thread hone se "do threads ne ek saath counter badhaya" wali race nahi hoti. Par **logical races** phir bhi hoti hain: `await` ke beech koi aur callback same state badal sakta hai (jaise do clicks ne do fetch chalaye aur purana response baad mein aaya). Woh debounce/abort se handle hota hai ([js-10](#/topic/js-10)).

::: interview
"Node single thread pe hazaaron connections kaise sambhalta hai jabki Tomcat ko 200 threads chahiye?" Jawab: "I/O-bound workload mein zyadatar time waiting mein jaata hai. Tomcat har waiting request ke liye ek OS thread rakhta hai (memory + context switch). Node waiting ko OS/libuv pe chhod deta hai aur ek thread sirf ready callbacks chalata hai, toh per-connection cost bahut kam hai. Trade-off: CPU-heavy kaam se poora loop ruk jaata hai. Java 21 ke virtual threads ne Java mein bhi ye cost ghata di, blocking style rakhte hue."
:::

## Interview traps: "kya hoga?"

Pehle khud socho, phir answer padho.

### Trap 1: try/catch aur timer ke andar ka error

```js run
process.on('uncaughtException', (err) => console.log('uncaughtException:', err.message));

try {
  setTimeout(() => {
    throw new Error('boom inside timer');
  }, 0);
} catch (e) {
  console.log('caught by try/catch:', e.message);
}
console.log('try block finished');
```

```output
try block finished
uncaughtException: boom inside timer
```

**Answer: try/catch kuch nahi pakadta.** Jab callback chala, tab `try` wala stack frame kab ka khatam ho chuka tha; callback ek naye task mein khaali stack pe chala. Maine `process.on('uncaughtException')` lagaya hai sirf dikhane ke liye; uske bina Node process stack trace ke saath crash ho jaata (browser console mein "Uncaught Error" aata, page chalta rehta). Fix: try/catch callback ke **andar**, ya promise/`await` use karo jahan error chain mein aata hai.

### Trap 2: busy-wait jo kabhi khatam nahi hota

```js
let done = false;
setTimeout(() => { done = true; }, 100);
while (!done) {
  // wait for the timer...
}
console.log('finished');
```

**Answer: infinite loop, `finished` kabhi nahi.** Timer callback ko chalne ke liye stack khaali hona chahiye, aur stack khaali tabhi hoga jab `while` khatam ho, jo tabhi hoga jab callback chale. Deadlock jaisa, ek hi thread pe. Java mein doosra thread `done` set kar deta (agar `volatile` hota); JS mein woh doosra thread hai hi nahi.

### Trap 3: `setTimeout(fn, 1)` vs `setTimeout(fn, 0)` (Node)

```js run
setTimeout(() => console.log('1 ms timer'), 1);
setTimeout(() => console.log('0 ms timer'), 0);
```

```output
1 ms timer
0 ms timer
```

**Answer: Node mein `1 ms timer` pehle.** Node 0 ko 1 bana deta hai, toh dono ka delay barabar, aur same delay pe registration order chalta hai. Browser mein `0` ko 1 mein convert karna spec ka hissa nahi; modern browsers mein output ulta ho sakta hai. Lesson: chhote delays ke beech order pe kabhi bharosa mat karo.

### Trap 4: `async` function jisme `await` hi nahi

```js run
async function getCount() {
  console.log('inside getCount');
  return 42;
}

console.log('before');
const result = getCount();
console.log('after, result =', result);
result.then(v => console.log('then got', v));
```

```output
before
inside getCount
after, result = Promise { 42 }
then got 42
```

**Answer:** Body poori sync chali (`inside getCount` beech mein), aur result number nahi, **already-fulfilled promise** hai: Node `Promise { 42 }` dikhata hai, Chrome `Promise {<fulfilled>: 42}`. `async` hamesha promise return karta hai, aur value pane ke liye `then`/`await` chahiye, jo 1 microtask baad milegi.

### Trap 5: ES module mein nextTick vs then

```js run module
process.nextTick(() => console.log('nextTick'));
Promise.resolve().then(() => console.log('then'));
console.log('sync');
```

```output
sync
then
nextTick
```

**Answer: ESM mein `then` pehle!** CommonJS mein (Level 6) nextTick pehle tha. Kyun? ES module ka evaluation Node ke module loader ke andar ek async (promise-based) operation ka hissa hota hai, yaani module ka sync code khatam hote hi hum already microtask processing ke beech hote hain. V8 pehle apni microtask queue drain karta hai (`then`), aur nextTick queue uske baad process hoti hai. Lesson: nextTick vs promise ka order context pe depend karta hai; isliye "nextTick hamesha pehle" mat bolo, "CommonJS script mein pehle" bolo.

### Trap 6: `el.click()` vs asli click

```js
// Browser-only
const button = document.querySelector('button');
button.addEventListener('click', () => {
  Promise.resolve().then(() => console.log('micro 1'));
  console.log('listener 1');
});
button.addEventListener('click', () => {
  Promise.resolve().then(() => console.log('micro 2'));
  console.log('listener 2');
});

button.click(); // programmatic
```

**Answer: user ke asli click pe** `listener 1, micro 1, listener 2, micro 2`; **`button.click()` se** `listener 1, listener 2, micro 1, micro 2`. Asli click mein browser har listener ko alag callback ki tarah chalata hai aur har ek ke baad stack khaali hota hai, toh microtasks beech mein drain ho jaate hain. `button.click()` mein listeners tumhare script ke andar **synchronously** chalte hain; `click()` ke frame ki wajah se stack kabhi khaali nahi hota, toh microtasks script khatam hone pe chalte hain. Tests (jaise `el.click()` wale) mein event handling ka order isliye real user se alag dikh sakta hai.

### Trap 7: `setImmediate` vs `setTimeout` andar aur bahar

```js run
setTimeout(() => {
  console.log('outer timer');
  setTimeout(() => console.log('inner timeout'), 0);
  setImmediate(() => console.log('inner immediate'));
  process.nextTick(() => console.log('inner nextTick'));
}, 0);
```

```output
outer timer
inner nextTick
inner immediate
inner timeout
```

**Answer:** Timer callback ke turant baad nextTick (har callback ke baad drain), phir loop timers phase se aage badh ke check phase mein `setImmediate`, aur naya timer agle round mein. Ye order har run mein same hai. Agar yahi do lines main module mein hoti, `timeout` vs `immediate` ka order fixed nahi hota.

### Trap 8: 30 din ka timer

```js run
const THIRTY_DAYS = 30 * 24 * 60 * 60 * 1000;
setTimeout(() => console.log('30-day reminder fired!'), THIRTY_DAYS);
setTimeout(() => console.log('10 ms timer'), 10);
console.log('scheduled');
```

```output
scheduled
30-day reminder fired!
10 ms timer
```

**Answer: 30 din wala turant chal gaya!** Timer delay 32-bit signed integer mein store hota hai (max 2147483647 ms, ~24.8 din). 30 din = 2592000000 ms, jo limit se bada hai. Node ise 1 ms maan leta hai aur stderr pe `TimeoutOverflowWarning` deta hai (yahan warnings band hain); browsers mein bhi overflow ki wajah se timer lagbhag turant chal jaata hai. Lambe schedules ke liye stored `dueAt` + chhote periodic checks, ya backend job scheduler ([hld-d17](#/topic/hld-d17)).

::: card
@q JavaScript single-threaded hai toh async I/O kaise hota hai?
@a Engine (V8) ka ek thread aur ek call stack mera code chalata hai. Waiting host karta hai: browser ke Web APIs ya Node mein libuv (OS async I/O + thread pool). Kaam khatam hone pe host callback ko queue mein daalta hai; event loop stack khaali hone pe use chalata hai. Concurrency hai, mere JS ka parallel execution nahi.
:::

::: card
@q Event loop ka algorithm ek line mein?
@a Ek task (macrotask) chalao jab tak stack khaali na ho → microtask queue poori drain karo, draining ke dauraan aaye naye microtasks bhi → browser mein rendering opportunity ho toh rAF callbacks, style, layout, paint → agla task. Ek iteration mein ek task, par saare microtasks.
:::

::: card
@q Macrotasks aur microtasks ke examples?
@a Macrotasks: `setTimeout`, `setInterval`, I/O callbacks, UI events (click, keypress), `MessageChannel`/`postMessage`, Node mein `setImmediate`. Microtasks: promise reactions (`then`/`catch`/`finally`), `await` ke baad ka code, `queueMicrotask`, `MutationObserver`. Node mein `process.nextTick` ki alag queue hai jo promise microtasks se pehle drain hoti hai (CommonJS context mein).
:::

::: card
@q `setTimeout(fn, 0)` turant kyun nahi chalta?
@a Delay ek minimum hai, guarantee nahi. `fn` ek naye task mein jaata hai, toh pehle current sync code aur saare microtasks chalenge, aur queue mein pehle se pade tasks bhi. Node 0 ko 1 ms maanta hai; browsers 5 levels se zyada nested timers ko 4 ms pe clamp karte hain aur background tabs mein timers throttle karte hain.
:::

::: card
@q Microtask starvation kya hai?
@a Microtask queue khaali hone tak drain hoti hai. Agar har microtask naya microtask queue kare (recursive `then`/`queueMicrotask`), loop kabhi agle task ya render tak nahi pahunchta: timers, clicks, paint sab ruk jaate hain, tab freeze. Same recursion `setTimeout` se karo toh har step naya task hai aur beech mein baaki kaam ho jaata hai.
:::

::: card
@q Rendering event loop mein kab hota hai?
@a Tasks ke beech, roughly har display frame pe (60 Hz pe ~16.7 ms), aur sirf zaroorat ho toh. Order: task → microtasks → rAF callbacks → style → layout → paint. Microtasks ke beech kabhi render nahi hota, aur ek task mein kiye do DOM changes mein se sirf aakhri state dikhti hai.
:::

::: card
@q `requestAnimationFrame` `setTimeout(fn, 16)` se behtar kyun hai?
@a rAF next paint se theek pehle chalta hai, toh har frame mein ek update, display refresh rate ke saath sync. `setTimeout(16)` frames ke saath align nahi hota (drift, kabhi do updates ek frame mein, kabhi frame skip, jank). rAF hidden tab mein pause bhi ho jaata hai, battery bachti hai.
:::

::: card
@q Lamba sync kaam main thread pe kya karta hai, aur fix kya hai?
@a Jab tak woh chal raha hai, na timer, na click handler, na paint: page jam (50 ms se lamba "long task" INP kharab karta hai); Node mein saari requests ruk jaati hain. Fix: kaam ko chunks mein todo aur beech mein task-based yield karo (`setTimeout`, `MessageChannel`, `scheduler.yield()` jahan supported ho), ya CPU-heavy kaam Web Worker / `worker_threads` mein bhejo. Promise ya `queueMicrotask` se yield nahi hota.
:::

::: card
@q `await` thread ko block karta hai?
@a Nahi. `async` function pehle `await` tak sync chalta hai. `await x` pe function suspend hota hai, caller ko pending promise milta hai aur thread aage badh jaata hai. `x` settle hone pe baaki body microtask ki tarah resume hoti hai. Java ka `future.get()` thread block karta hai; JS ka `await` sirf apne function ko roke.
:::

::: card
@q Node ke event loop phases kaun se hain?
@a timers (`setTimeout`/`setInterval`) → pending callbacks (kuch deferred system callbacks) → idle/prepare (internal) → poll (naye I/O events aur unke callbacks, zaroorat ho toh yahin wait) → check (`setImmediate`) → close callbacks (`socket.on('close')`). Har callback ke baad nextTick queue, phir promise microtasks drain hote hain (Node 11+).
:::

::: card
@q `process.nextTick` aur `Promise.then` mein kaun pehle chalta hai?
@a CommonJS script mein `nextTick` pehle: Node har callback ke baad pehle nextTick queue drain karta hai, phir V8 ki promise queue. Par promise queue ke beech mein queue hua nextTick us queue ke poore khaali hone ke baad chalta hai. ES module ke top level pe ulta dikhta hai (`then` pehle), kyunki module evaluation khud microtask processing ke andar hota hai.
:::

::: card
@q `setImmediate` vs `setTimeout(fn, 0)`: order?
@a Main module se: non-deterministic, kyunki loop shuru hone tak 1 ms ka timer due hua ya nahi, ye process timing pe depend karta hai. I/O callback (poll phase) ya timer callback ke andar: `setImmediate` hamesha pehle, kyunki agla phase check hai aur naya timer agle round ke timers phase mein chalega.
:::

::: card
@q Node 11 mein event loop ka kya behaviour badla?
@a Pehle microtasks aur nextTicks ek phase ki saari callbacks ke baad drain hote the (do timers ke beech nahi). Node 11 se har individual `setTimeout`/`setImmediate` callback ke baad drain hote hain, browser jaisa. Isliye "timer1, timer2, micro1, micro2" wale purane blogs ab galat hain; ab "timer1, micro1, timer2, micro2".
:::

::: card
@q `queueMicrotask` kyun hai jab `Promise.resolve().then(fn)` hai?
@a Dono microtask queue karte hain, par `queueMicrotask` promise object nahi banata (sasta), intent saaf hai, aur `fn` ka error normal uncaught exception ki tarah report hota hai. `then` ke andar error rejected promise ban jaata hai jo handle na ho toh unhandled rejection banta hai.
:::

::: card
@q `setInterval` mein drift kyun aata hai aur fix kya hai?
@a Callback tabhi chalta hai jab thread free ho, toh busy thread ya lambe callback se gaps khisakte hain; missed ticks jama nahi hote. Background tabs mein throttling bhi. Fix: recursive `setTimeout` (agla run pichhle ke khatam hone ke baad, overlap nahi), aur clocks/countdowns mein ticks gino mat, har tick pe real time (`endsAt - Date.now()`) se calculate karo.
:::

::: card
@q Node ke single thread aur Tomcat ke thread-per-request model ka trade-off?
@a Tomcat har in-flight request ko ek OS thread deta hai: simple blocking code, CPU-heavy kaam cores pe parallel, par waiting threads memory aur context switches khaate hain. Node waiting ko libuv/OS pe chhod deta hai, ek thread sirf ready callbacks chalata hai, toh I/O-heavy load pe sasta; par CPU-heavy kaam poora loop rokta hai. Java 21 virtual threads blocking style ke saath ye cost kam karte hain.
:::

::: card
@q Agar JS single-threaded hai toh race conditions ho sakti hain?
@a Memory-level data race (do threads ek saath ek variable likhein) nahi, kyunki ek waqt pe ek hi callback chalta hai. Par logical races hoti hain: `await` ke beech doosre callbacks state badal sakte hain, jaise search box mein purana response naye ke baad aa jaaye aur UI galat dikhe. Fix: latest request track karo, `AbortController`, debounce.
:::

::: card
@q `button.click()` aur asli user click mein microtask order alag kyun hota hai?
@a Asli click mein browser har listener alag callback ki tarah chalata hai; har listener ke baad stack khaali hota hai aur microtasks drain hote hain (listener1, micro1, listener2, micro2). `click()` script ke andar synchronously saare listeners chalata hai, stack khaali nahi hota, toh microtasks script ke end pe (listener1, listener2, micro1, micro2).
:::

::: card
@q `try { setTimeout(() => { throw err }) } catch {}` error kyun nahi pakadta?
@a Callback baad mein ek naye task mein khaali stack pe chalta hai; tab tak `try` ka frame khatam ho chuka. Error uncaught hota hai: browser console mein "Uncaught Error", Node mein process crash (jab tak `uncaughtException` handler na ho). Fix: try/catch callback ke andar, ya promises/`await` jahan error chain mein propagate hota hai.
:::

::: quiz
@q Output kya hoga? `console.log('A'); setTimeout(() => console.log('B'), 0); Promise.resolve().then(() => console.log('C')); console.log('D');`
@options
- A B C D
- A D B C
- A D C B
- A C D B
@answer 3
@explain Sync pehle (A, D), phir microtask (C), phir agla task (B). Promise ka `then` timer se pehle chalta hai kyunki har task ke baad microtask queue drain hoti hai.
:::

::: quiz
@q Do chains: `P.then(a1).then(a2)` aur `P.then(b1).then(b2)` (dono already resolved). Order?
@options
- a1 a2 b1 b2
- a1 b1 a2 b2
- b1 b2 a1 a2
- a1 b1 b2 a2
@answer 2
@explain Har `then` callback tab queue hota hai jab pichhla step fulfill ho. Shuru mein [a1, b1]; a1 ke baad a2 queue ke end mein lagta hai, isliye chains interleave karti hain.
:::

::: quiz
@q Ek microtask ke andar naya microtask queue kiya, aur ek `setTimeout(fn, 0)` pehle se due hai. Naya microtask kab chalega?
@options
- Timer ke baad, agle loop iteration mein
- Agle render ke baad
- Kabhi nahi, ek checkpoint mein ek hi microtask chalta hai
- Timer se pehle, isi microtask checkpoint mein
@answer 4
@explain Microtask queue khaali hone tak drain hoti hai, draining ke dauraan aaye microtasks bhi. Timer ek task hai, woh is drain ke baad hi chalega.
:::

::: quiz
@q Inme se kaun microtask NAHI hai?
@options
- `Promise.resolve().then(fn)` ka `fn`
- `queueMicrotask(fn)`
- `MessageChannel` ka `onmessage`
- `MutationObserver` ka callback
@answer 3
@explain `MessageChannel` message ek task (macrotask) hai; isiliye React ka scheduler jaise libraries isse "yield to the browser" ke liye use karti hain. Baaki teeno microtasks hain.
:::

::: quiz
@q Node CommonJS script: `Promise.resolve().then(() => log('then')); process.nextTick(() => log('tick')); log('sync');` Output?
@options
- sync then tick
- tick sync then
- then tick sync
- sync tick then
@answer 4
@explain Sync pehle. Phir Node nextTick queue drain karta hai, phir promise microtasks. (ES module ke top level pe `then` pehle aata hai, kyunki wahan hum already microtask processing ke andar hote hain.)
:::

::: quiz
@q `fs.readFile` ke callback ke andar `setTimeout(t, 0)` aur `setImmediate(i)` lagaye. Kya chalega pehle?
@options
- Hamesha `t`
- Hamesha `i`
- Random, machine pe depend
- Dono ek saath
@answer 2
@explain I/O callback poll phase mein chalta hai; agla phase check hai jahan `setImmediate` chalta hai. Timer agle round ke timers phase tak rukta hai. Random sirf main module se dono lagane pe hota hai.
:::

::: quiz
@q `async function f() { console.log(1); await null; console.log(3); } f(); console.log(2);` Output?
@options
- 1 3 2
- 2 1 3
- 1 2 3
- 1 2, aur 3 kabhi nahi
@answer 3
@explain `async` function pehle `await` tak sync chalta hai (1). `await` pe function suspend, caller aage (2). Continuation microtask mein (3).
:::

::: quiz
@q Ek click handler 300 ms ka sync loop chalata hai. Us dauraan kya hota hai?
@options
- Browser loop ko pause karke render kar deta hai
- Timers aur doosre events chalte rehte hain, sirf paint rukta hai
- Kuch nahi chalta: na timers, na doosre handlers, na paint, jab tak loop khatam na ho
- Browser loop ko automatically Web Worker mein bhej deta hai
@answer 3
@explain Ek hi JS thread hai aur render tasks ke beech hota hai. 300 ms ka task sab kuch rok deta hai (long task). Fix: chunks + task-based yield, ya Web Worker.
:::

::: quiz
@q `function loop() { Promise.resolve().then(loop); } loop();` aur `function loop2() { setTimeout(loop2, 0); } loop2();` mein kya farak hai?
@options
- Pehla page freeze karta hai (microtask queue kabhi khaali nahi hoti); doosra nahi, har step naya task hai
- Koi farak nahi, dono page freeze karte hain
- Pehla stack overflow deta hai, doosra nahi
- Doosra page freeze karta hai, pehla nahi
@answer 1
@explain Microtasks render aur tasks se pehle poore drain hote hain, toh infinite microtask chain starvation karti hai. `setTimeout` chain mein har step ke beech browser render aur input handle kar sakta hai. Stack overflow kisi mein nahi, kyunki har call khaali stack pe shuru hoti hai.
:::

::: quiz
@q `try { setTimeout(() => { throw new Error('x'); }, 0); } catch (e) { console.log('caught'); }` kya karega?
@options
- `caught` print karega
- Error uncaught rahega: Node mein (bina handler ke) process crash, browser mein "Uncaught Error"
- Error silently ignore ho jaayega
- `setTimeout` khud throw karega
@answer 2
@explain Callback ek naye task mein chalta hai jab `try` ka frame khatam ho chuka hai, toh catch use nahi pakad sakta. Try/catch callback ke andar lagao.
:::
