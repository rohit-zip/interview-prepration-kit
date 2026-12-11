# Polyfills: map, bind, Promise.all, deep clone

Frontend rounds ka ek pakka format hai: "`Array.prototype.map` ka polyfill likho", phir jab tum 6 line ka loop likh ke khush ho jaate ho, interviewer poochta hai "sparse array pe kya hoga?", "`thisArg`?", "callback ne array mein push kiya toh?". `bind` pe "`new` ke saath bound function call karo toh?", `Promise.all` pe "empty array?", deep clone pe "cycle?". Polyfill ka asli test edge cases hain, aur edge cases spec se aate hain. Is chapter mein har polyfill ke liye: spec ka woh behaviour jo matter karta hai, ek clean implementation (naam `myX`), ek runnable test jo normal + edge cases ko native ke saath compare karta hai, aur common mistakes. Cover: `map`, `filter`, `forEach`, `reduce`, `flat`, `call`/`apply`/`bind`, `Promise.all`/`allSettled`/`race`/`any`, ek chhota `MyPromise`, `Object.create`/`new`/`instanceof`, deep clone (JSON ke pitfalls, apna `deepClone`, `structuredClone`), deep equal, `EventEmitter`, aur nested object ko dot-paths mein flatten karna. End mein ek table "polyfill → edge cases jo interviewer check karta hai", 10 traps, flashcards aur quiz.

`memoize`, `curry` aur `once` [closures chapter](#/topic/js-02) mein hain, `debounce`/`throttle` [js-10](#/topic/js-10) mein. Promise ke semantics (states, microtasks, chaining) [js-07](#/topic/js-07) mein detail se hain; yahan unhe implement karenge. Saare examples Node 22 pe chalaye gaye hain, aur output Node ke `console.log` format mein hai.

## Polyfill kya hai, aur install kaise karte hain

**Polyfill** = code jo kisi purane environment mein ek missing **API** ko implement kar de, us API ke spec ke hisaab se. **Transpiler** (Babel, TypeScript, SWC) alag kaam karta hai: woh **syntax** badalta hai (`?.`, `class`, arrow functions ko purane JS mein). Arrow function ka polyfill nahi ho sakta, use transpile karna padta hai; `Array.prototype.flat` ka polyfill ho sakta hai. Real projects mein ye kaam `core-js` jaisi library karti hai, aur bundler/`browserslist` decide karta hai kaunse polyfills chahiye.

Polyfill ke do rules:

1. **Feature detection guard**: native maujood hai toh use mat chhuo. `if (!Array.prototype.flat) { ... }`. Native implementation fast aur spec-complete hai.
2. **Non-enumerable install**: `Array.prototype.x = fn` likhne se `x` **enumerable** property ban jaati hai, aur har array pe `for...in` usse bhi dikhayega. "Proper" tareeka `Object.defineProperty` hai, jisme `enumerable` default `false` hota hai, bilkul built-in methods jaisa.

```js run
const arr = [10, 20];

Array.prototype.myLast = function () { return this[this.length - 1]; }; // plain assignment
const keys1 = [];
for (const k in arr) keys1.push(k);
console.log('assignment     :', keys1);
delete Array.prototype.myLast;

Object.defineProperty(Array.prototype, 'myLast', {
  value: function () { return this[this.length - 1]; },
  writable: true,
  configurable: true, // enumerable defaults to false, like built-ins
});
const keys2 = [];
for (const k in arr) keys2.push(k);
console.log('defineProperty :', keys2, arr.myLast());
console.log('map enumerable?', Object.getOwnPropertyDescriptor(Array.prototype, 'map').enumerable);
```

```output
assignment     : [ '0', '1', 'myLast' ]
defineProperty : [ '0', '1' ] 20
map enumerable? false
```

Interview mein simple assignment + guard chal jaata hai; ek line mein bol do ki "production polyfill `defineProperty` se non-enumerable install hota hai". Is chapter mein readability ke liye assignment use karenge.

::: warn
Apne app code mein built-in prototypes extend mat karo (sirf `my`-prefixed interview practice ya genuine polyfills). Agar baad mein language usi naam se method add kare aur behaviour alag ho, toh web toot jaata hai. Ye sach mein hua hai: ek purani library ke `Array.prototype.flatten` ki wajah se standard method ka naam `flatten` ki jagah `flat` rakhna pada ("smooshgate").
:::

## `Array.prototype.map`

Spec ka jo hissa interview mein matter karta hai:

- `this` ko object banao (`Object(this)`), taaki array-likes (`arguments`, `NodeList`, strings) pe bhi chale. `null`/`undefined` pe `TypeError`.
- `callback` function nahi hai toh **loop se pehle** `TypeError`.
- `length` **ek baar, shuru mein** padho. Callback array mein push kare toh naye elements visit nahi hote.
- Result **same length** ka naya array. Har index `k` ke liye: `k in O` (yaani hole nahi hai) tabhi callback call karo; **holes result mein bhi holes rehte hain**.
- Callback ko `(element, index, array)` milte hain, `this = thisArg`.
- Element callback call ke **waqt** padha jaata hai, toh pehle ke callbacks ne aage ka element badla ya delete kiya toh woh dikhega.

```js run
if (!Array.prototype.myMap) {
  Array.prototype.myMap = function (callback, thisArg) {
    if (this == null) throw new TypeError('Array.prototype.myMap called on null or undefined');
    if (typeof callback !== 'function') throw new TypeError(`${callback} is not a function`);
    const O = Object(this);
    const len = O.length >>> 0;          // length read once, at the start
    const result = new Array(len);       // same length; untouched slots stay holes
    for (let k = 0; k < len; k++) {
      if (k in O) {                      // skip holes
        result[k] = callback.call(thisArg, O[k], k, O);
      }
    }
    return result;
  };
}

// ---- tests ----
const nums = [1, 2, 3];
console.log('basic      :', nums.myMap(x => x * 2), nums.map(x => x * 2));
console.log('args       :', ['a', 'b'].myMap((v, i, arr) => `${v}${i}/${arr.length}`));
const config = { factor: 10 };
console.log('thisArg    :', nums.myMap(function (x) { return x * this.factor; }, config));
console.log('arrow+this :', nums.myMap(() => this === config)); // arrows ignore thisArg

let calls = 0;
const sparse = [1, , 3];
const doubled = sparse.myMap(x => { calls++; return x * 2; });
console.log('holes      :', doubled, 'calls =', calls, 'native:', sparse.map(x => x * 2));

const grow = [1, 2, 3];
console.log('push inside:', grow.myMap((x, i, arr) => { if (i === 0) arr.push(99); return x; }), grow);
const shrink = [1, 2, 3];
console.log('delete     :', shrink.myMap((x, i, arr) => { if (i === 0) delete arr[2]; return x; }));

console.log('array-like :', Array.prototype.myMap.call({ length: 2, 0: 'a', 1: 'b' }, s => s.toUpperCase()));
console.log('string     :', Array.prototype.myMap.call('hi', c => c + c));
for (const bad of [() => [1].myMap(undefined), () => [1].map(undefined)]) {
  try { bad(); } catch (e) { console.log('error      :', `${e.constructor.name}: ${e.message}`); }
}
```

```output
basic      : [ 2, 4, 6 ] [ 2, 4, 6 ]
args       : [ 'a0/2', 'b1/2' ]
thisArg    : [ 10, 20, 30 ]
arrow+this : [ false, false, false ]
holes      : [ 2, <1 empty item>, 6 ] calls = 2 native: [ 2, <1 empty item>, 6 ]
push inside: [ 1, 2, 3 ] [ 1, 2, 3, 99 ]
delete     : [ 1, 2, <1 empty item> ]
array-like : [ 'A', 'B' ]
string     : [ 'hh', 'ii' ]
error      : TypeError: undefined is not a function
error      : TypeError: undefined is not a function
```

`O.length >>> 0` spec ke `ToLength` ka chhota version hai (negative/`NaN` length ko 0 bana deta hai); interview mein bas bol do "length ko non-negative integer mein convert karte hain".

**Common mistakes:**

- Polyfill ko **arrow function** se likhna: `Array.prototype.myMap = (cb) => { ... this ... }`. Arrow ka `this` lexical hai, array nahi milega ([this chapter](#/topic/js-03)).
- `result.push(...)` use karna: holes gaayab, aur result ki length galat.
- `for...of` ya `forEach` se loop: `for...of` holes ko `undefined` ki tarah visit karta hai (callback extra baar chalega).
- Callback ko sirf `element` dena, index aur array nahi; `thisArg` bhool jaana.
- `length` har iteration mein padhna (`k < this.length`): callback push kare toh infinite loop.

## `filter` aur `forEach`

`filter` mein do farak: result **dense** hota hai (holes nahi, kyunki sirf passing elements push hote hain), aur jo value push hoti hai woh callback se **pehle** padhi gayi value hai, chahe callback ne array mein use badal diya ho. `forEach` hamesha `undefined` return karta hai aur ise `break` nahi kar sakte; `return` sirf current callback se nikalta hai.

```js run
Array.prototype.myFilter = function (callback, thisArg) {
  if (typeof callback !== 'function') throw new TypeError(`${callback} is not a function`);
  const O = Object(this);
  const len = O.length >>> 0;
  const result = [];
  for (let k = 0; k < len; k++) {
    if (k in O) {
      const value = O[k];                              // read before the callback can change it
      if (callback.call(thisArg, value, k, O)) result.push(value);
    }
  }
  return result;
};

Array.prototype.myForEach = function (callback, thisArg) {
  if (typeof callback !== 'function') throw new TypeError(`${callback} is not a function`);
  const O = Object(this);
  const len = O.length >>> 0;
  for (let k = 0; k < len; k++) {
    if (k in O) callback.call(thisArg, O[k], k, O);
  }
  // no return value: forEach always gives undefined
};

// ---- tests ----
console.log([1, , 3, 4].myFilter(x => x % 2), [1, , 3, 4].filter(x => x % 2));
console.log([0, 1, '', 'a', null, NaN, {}].myFilter(Boolean));
const data = [1, 2, 3];
console.log(data.myFilter((x, i, arr) => { arr[i] = x * 10; return true; }), data);

const seen = [];
const ret = [5, , 7].myForEach((x, i) => { if (x === 5) return; seen.push(`${i}:${x}`); });
console.log(seen, ret);
```

```output
[ 1, 3 ] [ 1, 3 ]
[ 1, 'a', {} ]
[ 1, 2, 3 ] [ 10, 20, 30 ]
[ '2:7' ] undefined
```

`filter(Boolean)` truthy values rakhne ka idiom hai: `0`, `''`, `null`, `NaN` gaye, `{}` (truthy) bacha. `forEach` ke andar `await` ka trap neeche Trap 7 mein hai.

## `reduce`

`reduce` ka sabse important edge case **initial value hai ya nahi**:

- Initial value **di** hai (chahe woh `undefined` ho!): accumulator = woh, loop index 0 se.
- **Nahi di**: pehla *present* element (holes skip) accumulator banta hai, loop uske agle index se.
- Array khaali (ya sirf holes) aur initial value nahi: `TypeError: Reduce of empty array with no initial value`.
- Khaali array + initial value: callback kabhi nahi chalta, seedha initial value return.

"Initial value di ya nahi" ko `initial === undefined` se check karna classic bug hai: `reduce(fn, undefined)` valid call hai. Sahi check: **arguments ki count**.

```js run
Array.prototype.myReduce = function (callback, ...rest) {
  if (typeof callback !== 'function') throw new TypeError(`${callback} is not a function`);
  const O = Object(this);
  const len = O.length >>> 0;
  let k = 0;
  let acc;
  if (rest.length > 0) {
    acc = rest[0];                            // initial value given, even if it is undefined
  } else {
    while (k < len && !(k in O)) k++;         // skip leading holes
    if (k >= len) throw new TypeError('Reduce of empty array with no initial value');
    acc = O[k++];
  }
  for (; k < len; k++) {
    if (k in O) acc = callback(acc, O[k], k, O);
  }
  return acc;
};

// ---- tests ----
console.log('sum          :', [1, 2, 3, 4].myReduce((a, b) => a + b, 0));
const indices = [];
[10, 20, 30].myReduce((a, b, i) => { indices.push(i); return a + b; });
console.log('no init, idx :', indices);
console.log('empty + init :', [].myReduce(() => { throw new Error('never called'); }, 'init'));
console.log('only a value :', [, , 5].myReduce(() => 'never called'));
console.log('init undef   :', [1, 2].myReduce((a, b) => String(a) + b, undefined), 'vs', [1, 2].myReduce((a, b) => String(a) + b));
console.log('group by     :', ['apple', 'avocado', 'banana'].myReduce((g, w) => {
  (g[w[0]] ??= []).push(w);
  return g;
}, {}));
for (const bad of [() => [].myReduce((a, b) => a + b), () => [].reduce((a, b) => a + b)]) {
  try { bad(); } catch (e) { console.log('empty        :', `${e.constructor.name}: ${e.message}`); }
}
```

```output
sum          : 10
no init, idx : [ 1, 2 ]
empty + init : init
only a value : 5
init undef   : undefined12 vs 12
group by     : { a: [ 'apple', 'avocado' ], b: [ 'banana' ] }
empty        : TypeError: Reduce of empty array with no initial value
empty        : TypeError: Reduce of empty array with no initial value
```

`[, , 5]` pe callback ek baar bhi nahi chala: pehla present element 5 accumulator bana, aur uske baad kuch bacha hi nahi. `reduceRight` bilkul same hai, bas `k = len - 1` se neeche ki taraf. `Object.groupBy` ab built-in hai, par "reduce se group by likho" abhi bhi common sawaal hai.

**Common mistakes:** initial value ko `acc = initial || arr[0]` se set karna (`0` aur `''` initial values tod deta hai), no-init case mein loop `k = 1` se shuru karna bina holes dekhe, empty array pe error na phenkna, aur callback ko index/array na dena.

## `flat(depth)`

- `depth` default **1**; `Infinity` se poora flatten. Spec `depth` ko integer mein badalta hai (`NaN` → 0).
- Sirf **real arrays** (`Array.isArray`) flatten hote hain, array-like objects nahi.
- **Holes hata diye jaate hain**, `depth = 0` pe bhi.

Recursive version seedha hai; iterative version (stack) interviewer ka follow-up hota hai: "bahut deep nesting pe stack overflow?"

```js run
Array.prototype.myFlat = function (depth = 1) {
  const d = Math.trunc(Number(depth)) || 0;   // NaN -> 0, Infinity stays Infinity
  const result = [];
  (function flatten(arr, level) {
    for (let i = 0; i < arr.length; i++) {
      if (!(i in arr)) continue;              // holes are dropped
      const item = arr[i];
      if (Array.isArray(item) && level > 0) flatten(item, level - 1);
      else result.push(item);
    }
  })(Object(this), d);
  return result;
};

// Iterative: an explicit stack of [value, remaining depth], pushed in reverse to keep the order
function flatIterative(arr, depth = 1) {
  const result = [];
  const stack = [];
  for (let i = arr.length - 1; i >= 0; i--) if (i in arr) stack.push([arr[i], depth]);
  while (stack.length) {
    const [item, level] = stack.pop();
    if (Array.isArray(item) && level > 0) {
      for (let i = item.length - 1; i >= 0; i--) if (i in item) stack.push([item[i], level - 1]);
    } else {
      result.push(item);
    }
  }
  return result;
}

// ---- tests ----
const nested = [1, [2, [3, [4]]]];
console.log(nested.myFlat(), nested.flat());
console.log(nested.myFlat(2), flatIterative(nested, 2));
console.log(nested.myFlat(Infinity), flatIterative(nested, Infinity));
console.log([1, , 3, [4, , 6]].myFlat(), [1, , 3].myFlat(0), [1, , 3].flat(0));
console.log([1, { length: 1, 0: 2 }].myFlat());

let deep = [0];
for (let i = 0; i < 100000; i++) deep = [deep];
try { deep.myFlat(Infinity); } catch (e) { console.log('recursive :', e.constructor.name); }
console.log('iterative :', flatIterative(deep, Infinity));
```

```output
[ 1, 2, [ 3, [ 4 ] ] ] [ 1, 2, [ 3, [ 4 ] ] ]
[ 1, 2, 3, [ 4 ] ] [ 1, 2, 3, [ 4 ] ]
[ 1, 2, 3, 4 ] [ 1, 2, 3, 4 ]
[ 1, 3, 4, 6 ] [ 1, 3 ] [ 1, 3 ]
[ 1, { '0': 2, length: 1 } ]
recursive : RangeError
iterative : [ 0 ]
```

1,00,000 levels pe recursive version call stack phaad deta hai (`RangeError`), iterative wala aaram se chalta hai. Interview mein recursive likho, phir khud bolo "production ke liye iterative, explicit stack ke saath". `reduce` + `concat` wala one-liner (`arr.reduce((a, x) => a.concat(Array.isArray(x) ? x.myFlat(d - 1) : x), [])`) bhi chalta hai, par har step pe naya array banata hai: O(n²) copying.

## `Function.prototype.call` aur `apply`

Trick: function ko context object pe ek **temporary method** bana ke call karo, kyunki `obj.fn()` mein `this = obj` hota hai ([this ke rules](#/topic/js-03)). Details jo interviewer dekhta hai:

- Temporary key ek **`Symbol`** ho, taaki context ki kisi existing property (`fn`, `temp`) ko overwrite ya delete na kare (Trap 9).
- `null`/`undefined` context → **`globalThis`** (sloppy mode ka rule). Primitives (`42`, `'hi'`) → **boxed** (`Object(42)`), kyunki primitive pe property set nahi ho sakti.
- `finally` mein key delete karo, chahe function throw kare.
- `apply` ka doosra argument array-like hona chahiye; `null`/`undefined` = koi argument nahi; primitive = `TypeError`.

```js run
Function.prototype.myCall = function (ctx, ...args) {
  if (typeof this !== 'function') throw new TypeError('myCall must be called on a function');
  ctx = ctx == null ? globalThis : Object(ctx);  // sloppy-mode rules: null/undefined -> globalThis, box primitives
  const key = Symbol('fn');                      // unique: cannot clash with ctx's own keys
  ctx[key] = this;
  try {
    return ctx[key](...args);
  } finally {
    delete ctx[key];
  }
};

Function.prototype.myApply = function (ctx, argsArray) {
  if (argsArray == null) return this.myCall(ctx);
  if (typeof argsArray !== 'object' && typeof argsArray !== 'function') {
    throw new TypeError('CreateListFromArrayLike called on non-object');
  }
  return this.myCall(ctx, ...Array.from(argsArray));
};

// ---- tests ----
function introduce(greeting, punct) { return `${greeting}, I am ${this.name}${punct}`; }
const user = { name: 'Asha' };
console.log(introduce.myCall(user, 'Hi', '!'), '|', introduce.myApply(user, ['Hello', '.']));
console.log('leftover keys:', Reflect.ownKeys(user));
console.log('max via apply:', Math.max.myApply(null, [3, 9, 4]));

function kind() { return typeof this; }
function strictKind() { 'use strict'; return typeof this; }
function isGlobal() { return this === globalThis; }
console.log('sloppy, 42   :', kind.myCall(42), kind.call(42));
console.log('strict, 42   :', strictKind.myCall(42), strictKind.call(42));
console.log('null ctx     :', isGlobal.myCall(null), isGlobal.call(null));
try { introduce.myApply(user, 5); } catch (e) { console.log('apply(5)     :', e.message); }
try { introduce.apply(user, 5); } catch (e) { console.log('native       :', e.message); }

const frozen = Object.freeze({ name: 'Ravi' });
try { console.log(introduce.myCall(frozen, 'Hey', '?')); } catch (e) { console.log('frozen ctx   :', `${e.constructor.name}: ${e.message}`); }
console.log('native frozen:', introduce.call(frozen, 'Hey', '?'));
```

```output
Hi, I am Asha! | Hello, I am Asha.
leftover keys: [ 'name' ]
max via apply: 9
sloppy, 42   : object object
strict, 42   : object number
null ctx     : true true
apply(5)     : CreateListFromArrayLike called on non-object
native       : CreateListFromArrayLike called on non-object
frozen ctx   : TypeError: ctx[key] is not a function
native frozen: Hey, I am Ravi?
```

Do honest limitations jo bolne se impression banta hai:

- **Strict-mode functions**: native `call` strict function ko primitive `this` **bina box kiye** deta hai (`'number'`), aur `null` ko `null` hi rehne deta hai. Polyfill hamesha box karta hai, kyunki property set karne ke liye object chahiye.
- **Frozen/non-extensible context**: hum `ctx` pe property add nahi kar sakte. Sloppy mode mein assignment chupchaap fail hua aur call `TypeError` de gaya. Native `call` ko koi property add karni hi nahi padti.

Isliye ye "trick" polyfill hai, perfect emulation nahi; engine ke paas `this` set karne ka seedha internal raasta hai.

## `Function.prototype.bind`

`bind` ek **naya function** return karta hai jiska `this` fix hai aur kuch arguments pehle se bhare hain (partial application). Edge cases:

- **Partial args**: `add.bind(ctx, 10)(1)` = `add.call(ctx, 10, 1)`.
- **Bind twice**: pehla bound `this` jeetta hai; doosra `bind` sirf aur args jod sakta hai.
- **`new` ke saath**: bound function ko `new` se call karo toh bound `this` **ignore** hota hai, naya object banta hai jiska prototype original function ka `prototype` hai, aur partial args phir bhi lagte hain. `instance instanceof Original` aur `instance instanceof Bound` dono `true`.
- Arrow functions pe `bind` ka `this` kaam nahi karta (args phir bhi bind hote hain).

Classic interview version (ES5 style, `this instanceof bound` se `new` detect karna):

```js run
Function.prototype.myBind = function (ctx, ...boundArgs) {
  const target = this;
  if (typeof target !== 'function') throw new TypeError('Bind must be called on a function');
  function bound(...args) {
    const calledWithNew = this instanceof bound;          // new bound(...) => this is a fresh bound instance
    return target.apply(calledWithNew ? this : ctx, [...boundArgs, ...args]);
  }
  // instances made with new bound() must inherit from target.prototype
  if (target.prototype) bound.prototype = Object.create(target.prototype);
  return bound;
};

// ---- tests ----
const counter = { count: 5 };
function add(a, b) { return this.count + a + b; }
console.log('partial     :', add.myBind(counter, 10)(1), add.bind(counter, 10)(1));
console.log('bind twice  :', add.myBind({ count: 1 }).myBind({ count: 100 })(0, 0),
  add.bind({ count: 1 }).bind({ count: 100 })(0, 0));

function Point(x, y) { this.x = x; this.y = y; }
Point.prototype.sum = function () { return this.x + this.y; };
const ignored = { note: 'bound this' };

const MyPointAt1 = Point.myBind(ignored, 1);
const p = new MyPointAt1(2);
console.log('new (mine)  :', p, p.sum(), p instanceof Point, p instanceof MyPointAt1, ignored);

const NativePointAt1 = Point.bind(ignored, 1);
const q = new NativePointAt1(2);
console.log('new (native):', q, q.sum(), q instanceof Point, q instanceof NativePointAt1, ignored);

console.log('name/length :', NativePointAt1.name, NativePointAt1.length, 'prototype' in NativePointAt1,
  '| mine:', MyPointAt1.name, MyPointAt1.length, 'prototype' in MyPointAt1);
```

```output
partial     : 16 16
bind twice  : 1 1
new (mine)  : Point { x: 1, y: 2 } 3 true true { note: 'bound this' }
new (native): Point { x: 1, y: 2 } 3 true true { note: 'bound this' }
name/length : bound Point 1 false | mine: bound 0 true
```

`new` wale test mein `ignored` object untouched raha (dono versions mein), aur `x = 1` bound arg se aaya. Native bound function ka naam `bound Point` hai, `length` = `max(0, Point.length - boundArgs)` = 1, aur uski apni `prototype` property nahi hoti; polyfill ye sab nahi copy karta (chahiye toh `Object.defineProperty(bound, 'name', ...)`).

ES5 version ki do kamiyan: `this instanceof bound` ko fool kiya ja sakta hai (`bound.call(Object.create(bound.prototype))` ko `new` samjhega), aur `target` agar **class** hai toh `target.apply(...)` fail hota hai, kyunki class constructor bina `new` ke call nahi hota. ES2015+ version `new.target` aur `Reflect.construct` se dono theek karta hai:

```js run
Function.prototype.myBind2 = function (ctx, ...boundArgs) {
  const target = this;
  if (typeof target !== 'function') throw new TypeError('Bind must be called on a function');
  const bound = function (...args) {
    if (new.target) {                                     // called with new
      return Reflect.construct(target, [...boundArgs, ...args], new.target === bound ? target : new.target);
    }
    return target.apply(ctx, [...boundArgs, ...args]);
  };
  // make `x instanceof bound` behave like native: delegate to the target
  Object.defineProperty(bound, Symbol.hasInstance, { value: v => v instanceof target });
  return bound;
};

// the ES5 version from above, compact
Function.prototype.myBind = function (ctx, ...boundArgs) {
  const target = this;
  function bound(...args) { return target.apply(this instanceof bound ? this : ctx, [...boundArgs, ...args]); }
  if (target.prototype) bound.prototype = Object.create(target.prototype);
  return bound;
};

class Temperature {
  constructor(unit, value) { this.unit = unit; this.value = value; }
}
const Celsius = Temperature.myBind2(null, 'C');
const t = new Celsius(36.6);
console.log(t, t instanceof Temperature, t instanceof Celsius);

try { new (Temperature.myBind(null, 'C'))(36.6); } catch (e) { console.log('ES5 myBind :', e.message); }
console.log('plain call :', function () { return this.tag; }.myBind2({ tag: 'ok' })());
```

```output
Temperature { unit: 'C', value: 36.6 } true true
ES5 myBind : Class constructor Temperature cannot be invoked without 'new'
plain call : ok
```

**Common mistakes:** `new` case handle na karna (sabse common), `prototype` link na karna (`p.sum` undefined), bound args aur call args ka order ulta karna, aur `bound.prototype = target.prototype` likhna (direct assignment: bound ke prototype pe kuch add karo toh original bhi badlega; isliye `Object.create`).

## `Promise.all`

Spec behaviour ([promise semantics](#/topic/js-07)):

- Input koi bhi **iterable** (array, `Set`, string, generator), sirf array nahi. Non-iterable → returned promise **reject** (throw nahi).
- Har item `Promise.resolve(item)` se guzarta hai: plain values aur thenables bhi chalte hain.
- Result **input order** mein, completion order mein nahi.
- **Fail-fast**: pehla rejection poore `Promise.all` ko reject karta hai. Baaki promises **cancel nahi hote**, chalte rehte hain (promise mein cancel ka concept hi nahi).
- **Empty iterable** → turant `[]` se resolve (phir bhi `then` callback microtask mein chalega).

```js run
Promise.myAll = function (iterable) {
  return new Promise((resolve, reject) => {
    const results = [];
    let total = 0;
    let settled = 0;
    for (const item of iterable) {           // throws for non-iterables -> the executor rejects
      const index = total++;
      Promise.resolve(item).then(value => {
        results[index] = value;              // keep input order
        if (++settled === total) resolve(results);
      }, reject);                            // first rejection wins; later calls are ignored
    }
    if (total === 0) resolve(results);       // empty input
  });
};

// ---- tests ----
const delay = (ms, value, fail = false) =>
  new Promise((res, rej) => setTimeout(() => (fail ? rej(new Error(value)) : res(value)), ms));

async function show(label, promise) {
  try {
    console.log(label, '->', await promise);
  } catch (e) {
    console.log(label, '-> rejected:', `${e.constructor.name}: ${e.message}`);
  }
}

let done = false;
Promise.myAll([]).then(() => { done = true; });
console.log('then() callback ran synchronously?', done);

(async () => {
  await show('order kept  ', Promise.myAll([delay(30, 'slow'), delay(10, 'fast'), 'plain', 42]));
  const slow = delay(50, 'slow one');
  slow.then(() => console.log('(the 50 ms promise still settled later: nothing was cancelled)'));
  await show('fail fast   ', Promise.myAll([slow, delay(10, 'boom', true)]));
  await show('empty       ', Promise.myAll([]));
  await show('a Set       ', Promise.myAll(new Set([1, Promise.resolve(2)])));
  await show('a string    ', Promise.myAll('ab'));
  await show('thenable    ', Promise.myAll([{ then(resolve) { resolve('from thenable'); } }]));
  await show('not iterable', Promise.myAll(5));
  await show('native      ', Promise.all(5));
})();
```

```output
then() callback ran synchronously? false
order kept   -> [ 'slow', 'fast', 'plain', 42 ]
fail fast    -> rejected: Error: boom
empty        -> []
a Set        -> [ 1, 2 ]
a string     -> [ 'a', 'b' ]
thenable     -> [ 'from thenable' ]
not iterable -> rejected: TypeError: iterable is not iterable
native       -> rejected: TypeError: number 5 is not iterable (cannot read property Symbol(Symbol.iterator))
(the 50 ms promise still settled later: nothing was cancelled)
```

Error message native se thoda alag hai, behaviour same: reject, throw nahi. (Native `Promise.all` `Promise.resolve` ki jagah `this.resolve` use karta hai taaki subclasses chalein; interview mein bolna kaafi hai.)

**Common mistakes:**

- `results.push(value)`: completion order mein result aayega, input order nahi.
- `if (results.length === input.length)`: `results[2] = x` karte hi `length` 3 ho jaata hai jabki index 0 aur 1 abhi khaali hain. **Alag counter** rakho.
- Empty input handle na karna: promise kabhi resolve nahi hota.
- `input.length` aur `input.forEach` use karna: `Set`/string/generator pe toot jaata hai.
- Non-promise values ko `.then` karna bina `Promise.resolve` ke: `(42).then is not a function` wala crash.

## `allSettled`, `race`, `any`

| Combinator | Resolve kab | Reject kab | Empty input |
|---|---|---|---|
| `all` | Sab fulfil hon (values array) | Pehla reject | `[]` turant |
| `allSettled` | Sab settle hon (`{status, value/reason}` array) | Kabhi nahi (input iterable na ho tab hi) | `[]` turant |
| `race` | Pehla settle (fulfil **ya** reject) | Pehla settle reject ho | **Hamesha pending** |
| `any` | Pehla fulfil | Sab reject: `AggregateError` (errors input order mein) | Turant `AggregateError` |

```js run
Promise.myAllSettled = function (iterable) {
  return new Promise(resolve => {
    const results = [];
    let total = 0;
    let settled = 0;
    const record = (index, outcome) => {
      results[index] = outcome;
      if (++settled === total) resolve(results);
    };
    for (const item of iterable) {
      const index = total++;
      Promise.resolve(item).then(
        value => record(index, { status: 'fulfilled', value }),
        reason => record(index, { status: 'rejected', reason }),
      );
    }
    if (total === 0) resolve(results);
  });
};

Promise.myRace = function (iterable) {
  return new Promise((resolve, reject) => {
    for (const item of iterable) Promise.resolve(item).then(resolve, reject); // first one to settle wins
  });
};

Promise.myAny = function (iterable) {
  return new Promise((resolve, reject) => {
    const errors = [];
    let total = 0;
    let rejected = 0;
    for (const item of iterable) {
      const index = total++;
      Promise.resolve(item).then(resolve, reason => {
        errors[index] = reason;
        if (++rejected === total) reject(new AggregateError(errors, 'All promises were rejected'));
      });
    }
    if (total === 0) reject(new AggregateError([], 'All promises were rejected'));
  });
};

// ---- tests ----
const delay = (ms, value, fail = false) =>
  new Promise((res, rej) => setTimeout(() => (fail ? rej(new Error(value)) : res(value)), ms));
const describe = e => (e instanceof AggregateError
  ? `AggregateError: ${e.message} [${e.errors.map(x => x.message).join(', ')}]`
  : `${e.constructor.name}: ${e.message}`);

async function show(label, promise) {
  try { console.log(label, '->', await promise); } catch (e) { console.log(label, '-> rejected:', describe(e)); }
}

(async () => {
  const settled = await Promise.myAllSettled([delay(10, 'ok'), delay(5, 'bad', true), 3]);
  console.log('allSettled   ->', settled.map(r => (r.status === 'fulfilled' ? r : { ...r, reason: describe(r.reason) })));
  await show('race        ', Promise.myRace([delay(20, 'slow'), delay(10, 'fast')]));
  await show('race reject ', Promise.myRace([delay(20, 'slow'), delay(10, 'fast fail', true)]));
  await show('race value  ', Promise.myRace([delay(10, 'timer'), 'plain value wins']));
  await show('race []     ', Promise.myRace([Promise.myRace([]), delay(20, 'still pending after 20 ms')]));
  await show('any         ', Promise.myAny([delay(5, 'early fail', true), delay(15, 'first success'), delay(25, 'later')]));
  await show('any all fail', Promise.myAny([delay(10, 'e1', true), delay(5, 'e2', true)]));
  await show('any []      ', Promise.myAny([]));
  await show('native any[]', Promise.any([]));
})();
```

```output
allSettled   -> [
  { status: 'fulfilled', value: 'ok' },
  { status: 'rejected', reason: 'Error: bad' },
  { status: 'fulfilled', value: 3 }
]
race         -> fast
race reject  -> rejected: Error: fast fail
race value   -> plain value wins
race []      -> still pending after 20 ms
any          -> first success
any all fail -> rejected: AggregateError: All promises were rejected [e1, e2]
any []       -> rejected: AggregateError: All promises were rejected []
native any[] -> rejected: AggregateError: All promises were rejected []
```

`any all fail` mein errors **input order** mein hain (`e1, e2`), jabki `e2` pehle reject hua tha. `race([])` kabhi settle nahi hota, isliye use timeout ke saath `race` mein daal ke dikhaya. Real use: `Promise.race([fetch(url), timeout(3000)])` wala timeout pattern (par loser `fetch` cancel nahi hota; uske liye `AbortController`, [async/await chapter](#/topic/js-08)).

## Bonus: ek chhota `MyPromise`

Senior frontend rounds mein kabhi-kabhi "Promise khud implement karo" aata hai. Core ideas:

1. Teen states: `pending` → `fulfilled` / `rejected`, sirf ek baar transition.
2. `then` hamesha **naya promise** return karta hai; callback ka return value us naye promise ko resolve karta hai, throw use reject karta hai. Callback na ho toh value/error **pass-through**.
3. Callbacks hamesha **async** (microtask) chalte hain, chahe promise pehle se settled ho: `queueMicrotask`.
4. Resolve karte waqt value agar **thenable** hai toh uski state **adopt** karo (native ki tarah ek alag microtask mein), aur khud se resolve karna `TypeError` (chaining cycle).

```js run
class MyPromise {
  #state = 'pending';
  #value = undefined;
  #handlers = [];

  constructor(executor) {
    let called = false;                                   // resolve/reject work only once
    const resolve = value => { if (!called) { called = true; this.#resolveWith(value); } };
    const reject = reason => { if (!called) { called = true; this.#settle('rejected', reason); } };
    try {
      executor(resolve, reject);
    } catch (e) {
      reject(e);                                          // ignored if already resolved
    }
  }

  #resolveWith(x) {
    if (x === this) return this.#settle('rejected', new TypeError('Chaining cycle detected for promise'));
    if (x !== null && (typeof x === 'object' || typeof x === 'function')) {
      let then;
      try { then = x.then; } catch (e) { return this.#settle('rejected', e); }
      if (typeof then === 'function') {                   // thenable: adopt its state in a later microtask
        queueMicrotask(() => {
          let done = false;
          try {
            then.call(x,
              v => { if (!done) { done = true; this.#resolveWith(v); } },
              r => { if (!done) { done = true; this.#settle('rejected', r); } });
          } catch (e) {
            if (!done) { done = true; this.#settle('rejected', e); }
          }
        });
        return;
      }
    }
    this.#settle('fulfilled', x);
  }

  #settle(state, value) {
    if (this.#state !== 'pending') return;
    this.#state = state;
    this.#value = value;
    for (const h of this.#handlers) this.#schedule(h);
    this.#handlers = [];
  }

  #schedule({ onFulfilled, onRejected, resolve, reject }) {
    queueMicrotask(() => {
      const fulfilled = this.#state === 'fulfilled';
      const callback = fulfilled ? onFulfilled : onRejected;
      if (typeof callback !== 'function') {               // pass-through
        return fulfilled ? resolve(this.#value) : reject(this.#value);
      }
      try {
        resolve(callback(this.#value));
      } catch (e) {
        reject(e);
      }
    });
  }

  then(onFulfilled, onRejected) {
    return new MyPromise((resolve, reject) => {
      const handler = { onFulfilled, onRejected, resolve, reject };
      if (this.#state === 'pending') this.#handlers.push(handler);
      else this.#schedule(handler);
    });
  }

  catch(onRejected) { return this.then(undefined, onRejected); }

  finally(onFinally) {
    return this.then(
      value => MyPromise.resolve(onFinally()).then(() => value),
      reason => MyPromise.resolve(onFinally()).then(() => { throw reason; }),
    );
  }

  static resolve(value) { return value instanceof MyPromise ? value : new MyPromise(r => r(value)); }
  static reject(reason) { return new MyPromise((_, r) => r(reason)); }
}

// ---- same scenario on both implementations, compare the order ----
function scenario(P, log) {
  P.resolve().then(() => log('a1')).then(() => log('a2')).then(() => log('a3')).then(() => log('a4'));
  new P(resolve => resolve(P.resolve('x'))).then(v => log('b:' + v));   // resolving with a promise costs extra ticks
  P.reject(new Error('e')).catch(e => log('c:' + e.message)).finally(() => log('d:finally'));
  new P((resolve, reject) => { resolve('first'); reject(new Error('ignored')); throw new Error('ignored too'); })
    .then(v => log('e:' + v));
  P.resolve(1).then(2).then(v => log('f:pass-through ' + v));            // non-function handler
  log('sync');
}

const nativeLog = [];
scenario(Promise, m => nativeLog.push(m));
setTimeout(() => {
  const myLog = [];
  scenario(MyPromise, m => myLog.push(m));
  setTimeout(() => {
    console.log('native   :', nativeLog.join(' '));
    console.log('MyPromise:', myLog.join(' '));
    console.log('same order:', nativeLog.join() === myLog.join());
    const p = new MyPromise(r => setTimeout(r, 0));
    const loop = p.then(() => loop);
    loop.catch(e => console.log('cycle    :', `${e.constructor.name}: ${e.message}`));
  }, 0);
}, 0);
```

```output
native   : sync a1 c:e e:first a2 d:finally f:pass-through 1 a3 b:x a4
MyPromise: sync a1 c:e e:first a2 d:finally f:pass-through 1 a3 b:x a4
same order: true
cycle    : TypeError: Chaining cycle detected for promise
```

Order bilkul native jaisa hai, `b:x` ke late aane samet: promise se resolve karna (`resolve(P.resolve('x'))`) do extra microtask ticks leta hai (ek thenable adopt karne ka job, ek `then` callback ka). Yahi wajah hai ki `async` function se `return somePromise` karna kuch ticks late settle hota hai. Is implementation mein nahi hai: unhandled rejection tracking (native Node/browser warning deta hai), subclassing, aur `Symbol.species`. Is structure ko Promises/A+ test suite se verify kar sakte ho.

## `Object.create`, `new` aur `instanceof`

Teeno prototype chain ke chhote polyfills hain; prototypes ki poori kahani [js-04](#/topic/js-04) mein hai.

```js run
function objectCreate(proto, propertiesObject) {
  if (proto !== null && typeof proto !== 'object' && typeof proto !== 'function') {
    throw new TypeError('Object prototype may only be an Object or null: ' + proto);
  }
  function F() {}
  F.prototype = proto;
  const obj = new F();                                  // obj.__proto__ === proto
  if (proto === null) Object.setPrototypeOf(obj, null); // new F() alone falls back to Object.prototype
  if (propertiesObject !== undefined) Object.defineProperties(obj, propertiesObject);
  return obj;
}

function myNew(Ctor, ...args) {
  if (typeof Ctor !== 'function' || !Ctor.prototype) throw new TypeError(`${Ctor.name || Ctor} is not a constructor`);
  const obj = Object.create(Ctor.prototype);            // 1. new object linked to Ctor.prototype
  const result = Ctor.apply(obj, args);                 // 2. run the constructor with this = obj
  const isObject = result !== null && (typeof result === 'object' || typeof result === 'function');
  return isObject ? result : obj;                       // 3. an object returned by Ctor wins
}

function myInstanceof(value, Ctor) {
  if (typeof Ctor !== 'function') throw new TypeError("Right-hand side of 'instanceof' is not callable");
  if (value === null || (typeof value !== 'object' && typeof value !== 'function')) return false;
  let proto = Object.getPrototypeOf(value);
  while (proto !== null) {                              // walk the chain
    if (proto === Ctor.prototype) return true;
    proto = Object.getPrototypeOf(proto);
  }
  return false;
}

// ---- tests ----
const animal = { speak() { return `${this.name} makes a sound`; } };
const dog = objectCreate(animal, { name: { value: 'Tommy', enumerable: true } });
console.log(dog.speak(), Object.getPrototypeOf(dog) === animal, dog);
const dict = objectCreate(null);
console.log(Object.getPrototypeOf(dict), 'toString' in dict);

function User(name) { this.name = name; }
User.prototype.hi = function () { return 'hi ' + this.name; };
function Weird() { this.a = 1; return { b: 2 }; }
function Prim() { this.a = 1; return 42; }
console.log(myNew(User, 'Neha').hi(), myNew(Weird), myNew(Prim), new Weird(), new Prim());
try { myNew(() => {}); } catch (e) { console.log('arrow:', e.message); }
class Account {}
try { myNew(Account); } catch (e) { console.log('class:', e.message); }

console.log(myInstanceof([], Array), myInstanceof([], Object), myInstanceof(5, Number), myInstanceof(dict, Object));
console.log(myInstanceof(myNew(User, 'x'), User), myInstanceof(() => {}, Function), [] instanceof Array);
```

```output
Tommy makes a sound true { name: 'Tommy' }
null false
hi Neha { b: 2 } Prim { a: 1 } { b: 2 } Prim { a: 1 }
arrow: () => {} is not a constructor
class: Class constructor Account cannot be invoked without 'new'
true true false false
true true true
```

- `objectCreate(null)` ES5 ke `F` trick se possible nahi tha (`F.prototype = null` hone pe `new F()` ko `Object.prototype` mil jaata hai); isliye purane polyfills `null` support nahi karte the.
- `myNew`: constructor object (ya function) return kare toh **wahi** milta hai; primitive return ignore hota hai. Arrow functions ka `prototype` nahi hota, toh woh constructor nahi. **Class** ko `apply` se call nahi kar sakte, isliye real-world "`new` polyfill" `Reflect.construct(Ctor, args)` hai.
- `myInstanceof` mein `Symbol.hasInstance` ka hook skip kiya hai; native `instanceof` pehle woh check karta hai (`myBind2` ne isi ko use kiya tha).

## Deep clone

### `JSON.parse(JSON.stringify(x))` ke pitfalls

Sabse common "deep clone" one-liner kai cheezein chupchaap badal deta hai:

```js run
const original = {
  when: new Date('2026-01-15T10:00:00Z'),
  missing: undefined,
  greet() { return 'hi'; },
  tags: new Set(['a', 'b']),
  scores: new Map([['x', 1]]),
  ratio: NaN,
  limit: Infinity,
  pattern: /ab+c/gi,
  list: [1, undefined, () => 1],
  [Symbol('id')]: 7,
};
const copy = JSON.parse(JSON.stringify(original));
console.log(copy);
console.log(typeof copy.when);
try { copy.when.getTime(); } catch (e) { console.log(`${e.constructor.name}: ${e.message}`); }

const cyclic = { name: 'node' };
cyclic.self = cyclic;
try { JSON.stringify(cyclic); } catch (e) { console.log(`${e.constructor.name}: ${e.message.split('\n')[0]}`); }
try { JSON.stringify({ big: 10n }); } catch (e) { console.log(`${e.constructor.name}: ${e.message}`); }
```

```output
{
  when: '2026-01-15T10:00:00.000Z',
  tags: {},
  scores: {},
  ratio: null,
  limit: null,
  pattern: {},
  list: [ 1, null, null ]
}
string
TypeError: copy.when.getTime is not a function
TypeError: Converting circular structure to JSON
TypeError: Do not know how to serialize a BigInt
```

| Input | JSON round-trip ke baad |
|---|---|
| `Date` | ISO **string** (methods gaye) |
| `undefined`, function, Symbol (object property) | Property hi **gayab** |
| `undefined`, function (array element) | `null` |
| `Map`, `Set`, `RegExp` | `{}` (khaali object) |
| `NaN`, `Infinity`, `-Infinity` | `null` |
| Symbol keys | Gayab |
| Class instance | Plain object (prototype aur methods gaye) |
| Cycle | **`TypeError`**: Converting circular structure to JSON |
| `BigInt` | **`TypeError`** |

Pure JSON data (API response) ke liye ye theek aur fast hai; baaki sab ke liye galat.

### Apna `deepClone`

Requirements: primitives as-is, arrays (holes ke saath), plain objects, `Date`, `RegExp`, `Map`, `Set`, **cycles aur shared references** (`WeakMap` cache: original → copy), **prototype preserve**, Symbol keys aur property descriptors. Functions share hote hain (function clone karna meaningful nahi).

```js run
function deepClone(value, seen = new WeakMap()) {
  if (value === null || typeof value !== 'object') return value;  // primitives and functions are shared
  if (seen.has(value)) return seen.get(value);                     // cycles and shared references

  if (value instanceof Date) return new Date(value.getTime());
  if (value instanceof RegExp) {
    const re = new RegExp(value.source, value.flags);
    re.lastIndex = value.lastIndex;
    return re;
  }
  if (value instanceof Map) {
    const copy = new Map();
    seen.set(value, copy);                                         // register BEFORE recursing
    value.forEach((v, k) => copy.set(deepClone(k, seen), deepClone(v, seen)));
    return copy;
  }
  if (value instanceof Set) {
    const copy = new Set();
    seen.set(value, copy);
    value.forEach(v => copy.add(deepClone(v, seen)));
    return copy;
  }
  if (Array.isArray(value)) {
    const copy = new Array(value.length);                          // keeps holes
    seen.set(value, copy);
    for (const key of Object.keys(value)) copy[key] = deepClone(value[key], seen);
    return copy;
  }
  const copy = Object.create(Object.getPrototypeOf(value));        // keep the prototype (class instances)
  seen.set(value, copy);
  for (const key of Reflect.ownKeys(value)) {                      // string + symbol keys, non-enumerable too
    const desc = Object.getOwnPropertyDescriptor(value, key);
    if ('value' in desc) desc.value = deepClone(desc.value, seen);
    Object.defineProperty(copy, key, desc);
  }
  return copy;
}

// ---- tests ----
class Money {
  constructor(amount, currency) { this.amount = amount; this.currency = currency; }
  format() { return `${this.amount} ${this.currency}`; }
}
const shared = { note: 'shared' };
const source = {
  price: new Money(499, 'INR'),
  createdAt: new Date('2026-01-15T10:00:00Z'),
  pattern: /ab+c/gi,
  meta: new Map([['k', { deep: true }]]),
  tags: new Set(['x']),
  nested: { list: [1, [2, 3], , 5] },
  a: shared,
  b: shared,
  [Symbol('id')]: 42,
};
source.self = source;

const c = deepClone(source);
console.log('class     :', c.price.format(), c.price instanceof Money, c.price !== source.price);
console.log('date      :', c.createdAt instanceof Date, c.createdAt.getTime() === source.createdAt.getTime(), c.createdAt !== source.createdAt);
console.log('regexp    :', c.pattern, c.pattern !== source.pattern);
console.log('map       :', c.meta.get('k'), c.meta.get('k') !== source.meta.get('k'));
console.log('set, holes:', c.tags.has('x'), c.nested.list);
console.log('cycle     :', c.self === c, '| shared kept:', c.a === c.b, '| new object:', c.a !== shared);
console.log('symbol    :', c[Object.getOwnPropertySymbols(c)[0]]);
c.nested.list[1].push(99);
console.log('isolated  :', source.nested.list[1], c.nested.list[1]);
```

```output
class     : 499 INR true true
date      : true true true
regexp    : /ab+c/gi true
map       : { deep: true } true
set, holes: true [ 1, [ 2, 3 ], <1 empty item>, 5 ]
cycle     : true | shared kept: true | new object: true
symbol    : 42
isolated  : [ 2, 3 ] [ 2, 3, 99 ]
```

`WeakMap` do kaam karta hai: cycle pe infinite recursion rokta hai, aur **shared references** ko shared rakhta hai (`c.a === c.b`, jaise original mein). Copy ko `seen` mein **recurse karne se pehle** daalna zaroori hai, warna `source.self` pe cache miss aur stack overflow. `WeakMap` (Map nahi) isliye ki clone ke baad cache garbage collect ho sake.

Ye abhi bhi cover nahi karta: typed arrays, `ArrayBuffer`, `Error`, `Blob`, DOM nodes, `#private` class fields (bahar se copy nahi ho sakte), aur getter ko value mein badalna (yahan getter descriptor as-is copy hota hai). Interview mein ye list bol do; poora likhne ki ummeed nahi hoti.

### `structuredClone`

Modern browsers aur Node 17+ mein built-in **`structuredClone`** hai: wahi algorithm jo `postMessage`, IndexedDB aur workers use karte hain. Ye `Date`, `RegExp`, `Map`, `Set`, typed arrays, `Error`, `Blob` aur **cycles** handle karta hai. Par kya **nahi** karta, woh output mein dekho:

```js run
class Money {
  constructor(amount, currency) { this.amount = amount; this.currency = currency; }
  format() { return `${this.amount} ${this.currency}`; }
}

const sc = structuredClone({
  d: new Date(0), m: new Map([[1, 'one']]), s: new Set([1]), r: /x/g,
  n: NaN, u: undefined, big: 10n, holes: [1, , 3], err: new RangeError('bad range'),
});
console.log(sc.d instanceof Date, sc.m.get(1), sc.s.has(1), sc.r, sc.n, 'u' in sc, sc.big, sc.holes);
console.log(sc.err instanceof RangeError, sc.err.message);

const loop = { name: 'loop' };
loop.self = loop;
const lc = structuredClone(loop);
console.log('cycle      :', lc.self === lc);

const money = structuredClone(new Money(1, 'USD'));
console.log('class      :', money, money instanceof Money, typeof money.format);
console.log('symbol key :', structuredClone({ [Symbol('s')]: 1, visible: 1 }));
console.log('getter     :', Object.getOwnPropertyDescriptor(structuredClone({ get now() { return 'computed'; } }), 'now'));
try { structuredClone({ fn() {} }); } catch (e) { console.log('function   :', `${e.name}: ${e.message}`); }
```

```output
true one true /x/g NaN true 10n [ 1, <1 empty item>, 3 ]
true bad range
cycle      : true
class      : { amount: 1, currency: 'USD' } false undefined
symbol key : { visible: 1 }
getter     : {
  value: 'computed',
  writable: true,
  enumerable: true,
  configurable: true
}
function   : DataCloneError: fn() {} could not be cloned.
```

| | `JSON` round-trip | `structuredClone` | Apna `deepClone` (upar) |
|---|---|---|---|
| `Date`, `RegExp`, `Map`, `Set` | ✗ | ✓ | ✓ |
| `undefined`, `NaN`, `BigInt` | ✗ / `null` / throw | ✓ | ✓ |
| Cycles, shared refs | Throw | ✓ | ✓ |
| Class prototype (methods) | ✗ | ✗ (plain object ban jaata hai) | ✓ |
| Functions | Gayab | **Throw** (`DataCloneError`) | Shared reference |
| Symbol keys | ✗ | ✗ | ✓ |
| Getters | Value ban jaata hai | Value ban jaata hai | Descriptor copy |
| DOM nodes | ✗ | Throw (browser mein) | ✗ |

Practical rule: data (state, API payloads, Date/Map wale objects) ke liye `structuredClone`. Class instances chahiye toh class ka apna `clone()` method, ya `deepClone` jaisa custom. Lodash `cloneDeep` bhi option hai. Aur yaad rakho, spread `{ ...obj }` aur `Object.assign` **shallow** hain (Trap 8).

## Deep equal

Deep clone ka saathi sawaal: "do objects structurally same hain?" Decisions jo tumhe bolne chahiye: `NaN` equal maano (`Object.is`), prototype compare karo, holes vs `undefined`, aur cycles.

```js run
function deepEqual(a, b, seen = new WeakMap()) {
  if (Object.is(a, b)) return true;                         // same ref, NaN === NaN (but +0 !== -0)
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Object.getPrototypeOf(a) !== Object.getPrototypeOf(b)) return false;
  if (seen.get(a) === b) return true;                       // already comparing this pair: cycle
  seen.set(a, b);

  if (a instanceof Date) return a.getTime() === b.getTime();
  if (a instanceof RegExp) return String(a) === String(b);
  if (a instanceof Map) {
    if (a.size !== b.size) return false;
    for (const [k, v] of a) if (!b.has(k) || !deepEqual(v, b.get(k), seen)) return false;
    return true;
  }
  if (a instanceof Set) {
    if (a.size !== b.size) return false;
    for (const v of a) if (!b.has(v)) return false;         // primitives / same references only
    return true;
  }
  const keysA = Reflect.ownKeys(a);
  const keysB = Reflect.ownKeys(b);
  if (keysA.length !== keysB.length) return false;
  for (const k of keysA) {
    if (!Object.prototype.hasOwnProperty.call(b, k) || !deepEqual(a[k], b[k], seen)) return false;
  }
  return true;
}

// ---- tests ----
console.log('nested      :', deepEqual({ a: [1, { b: 2 }] }, { a: [1, { b: 2 }] }));
console.log('key order   :', deepEqual({ x: 1, y: 2 }, { y: 2, x: 1 }));
console.log('NaN         :', deepEqual([NaN], [NaN]), '| +0 vs -0:', deepEqual(0, -0));
console.log('hole/undef  :', deepEqual([1, , 3], [1, undefined, 3]));
console.log('dates       :', deepEqual(new Date(5), new Date(5)), deepEqual(new Date(5), new Date(6)));
console.log('maps        :', deepEqual(new Map([['k', { v: 1 }]]), new Map([['k', { v: 1 }]])));
class P { constructor() { this.x = 1; } }
console.log('class/plain :', deepEqual(new P(), { x: 1 }));
const c1 = { id: 1 }; c1.me = c1;
const c2 = { id: 1 }; c2.me = c2;
console.log('cycles      :', deepEqual(c1, c2));
console.log('extra key   :', deepEqual({ a: 1 }, { a: 1, b: undefined }));
```

```output
nested      : true
key order   : true
NaN         : true | +0 vs -0: false
hole/undef  : false
dates       : true false
maps        : true
class/plain : false
cycles      : true
extra key   : false
```

`{ a: 1 }` vs `{ a: 1, b: undefined }` ko `false` maana, kyunki key count alag hai. Kuch libraries ise equal maanti hain; dono valid choices hain, bas decide karke bolo. `Set` of objects ke liye har element ka deep match chahiye (O(n²)), jo yahan skip kiya.

## `EventEmitter`: on, off, once, emit

Node ka `EventEmitter` aur browser ka `EventTarget` isi pattern pe hain, aur "pub-sub likho" frontend rounds ka common machine-coding sawaal hai. Edge cases:

- **`once`** ek wrapper register karta hai jo chalne se pehle khud ko hata deta hai. `off(event, originalListener)` se `once` wala listener bhi hatna chahiye, toh wrapper pe original ka reference rakho.
- **`emit` ke dauran `off`**: listener array ki **copy** pe loop karo, warna ek listener ke hatne se agla skip ho jaata hai (array shift hota hai).
- Same listener do baar add kiya toh do baar chalega; `off` ek registration hataata hai (Node sabse recently added wala hataata hai).
- `emit` ka return: listeners the ya nahi (`true`/`false`). Chaining ke liye `on`/`off` `this` return karein.

```js run
class MyEmitter {
  #events = new Map();                                 // event name -> array of listeners

  on(event, listener) {
    if (typeof listener !== 'function') throw new TypeError('listener must be a function');
    if (!this.#events.has(event)) this.#events.set(event, []);
    this.#events.get(event).push(listener);
    return this;                                       // chaining
  }

  off(event, listener) {
    const list = this.#events.get(event);
    if (!list) return this;
    const i = list.findLastIndex(l => l === listener || l.original === listener); // most recent, like Node
    if (i !== -1) list.splice(i, 1);
    if (list.length === 0) this.#events.delete(event);
    return this;
  }

  once(event, listener) {
    const wrapper = (...args) => {
      this.off(event, wrapper);                        // remove first, so a re-emit inside does not loop
      listener.apply(this, args);
    };
    wrapper.original = listener;                       // lets off(event, listener) find it
    return this.on(event, wrapper);
  }

  emit(event, ...args) {
    const list = this.#events.get(event);
    if (!list) return false;
    for (const listener of [...list]) listener.apply(this, args); // copy: listeners may call off()
    return true;
  }

  listenerCount(event) { return this.#events.get(event)?.length ?? 0; }
}

// ---- same scenario on Node's EventEmitter and on MyEmitter ----
function scenario(Emitter) {
  const e = new Emitter();
  const log = [];
  const a = x => log.push('a' + x);
  const b = x => { log.push('b' + x); e.off('tick', c); };   // removes c in the middle of an emit
  const c = x => log.push('c' + x);
  const onlyOnce = x => log.push('once' + x);
  e.on('tick', a).on('tick', b).on('tick', c);
  e.once('tick', onlyOnce);
  e.emit('tick', 1);
  e.emit('tick', 2);
  e.on('dup', a).on('dup', a);
  e.emit('dup', 3);
  e.once('ping', onlyOnce);
  e.off('ping', onlyOnce);                                   // off with the original listener
  log.push('ping had listeners: ' + e.emit('ping'));
  log.push('tick listeners left: ' + e.listenerCount('tick'));
  return log.join(' | ');
}

const { EventEmitter } = require('node:events');
console.log('node:', scenario(EventEmitter));
console.log('mine:', scenario(MyEmitter));
```

```output
node: a1 | b1 | c1 | once1 | a2 | b2 | a3 | a3 | ping had listeners: false | tick listeners left: 2
mine: a1 | b1 | c1 | once1 | a2 | b2 | a3 | a3 | ping had listeners: false | tick listeners left: 2
```

Dono same. Pehle emit mein `c1` phir bhi chala, kyunki `emit` ne loop shuru hone se pehle listeners ki copy le li thi; doosre emit mein `c` gaya. Node ka ek extra rule: `'error'` event bina listener ke emit karo toh woh **throw** karta hai (unhandled error chupchaap na jaaye). Memory leak ka angle bhi bolo: component unmount pe `off` na kiya toh listener (aur uska closure) zinda rehta hai; Node ek event pe 10 se zyada listeners pe warning deta hai.

## Nested object ko dot-paths mein flatten karna

Common sawaal: `{ user: { address: { city: 'Pune' } } }` → `{ 'user.address.city': 'Pune' }` (form libraries, query params, i18n keys, Mongo-style updates). Plus ulta `unflatten`. Decisions: arrays ke index path mein (`tags.1.x`), khaali object/array ko leaf maano (warna gayab ho jaayenge), `Date` aur `null` leaf hain.

```js run
function flattenObject(obj, prefix = '', out = {}) {
  for (const [key, value] of Object.entries(obj)) {
    const path = prefix ? `${prefix}.${key}` : key;
    const isBranch = value !== null && typeof value === 'object' && !(value instanceof Date)
      && Object.keys(value).length > 0;                    // empty {} / [] stay as leaves
    if (isBranch) flattenObject(value, path, out);
    else out[path] = value;
  }
  return out;
}

function unflattenObject(flat) {
  const root = {};
  for (const [path, value] of Object.entries(flat)) {
    const keys = path.split('.');
    let node = root;
    keys.forEach((key, i) => {
      if (i === keys.length - 1) node[key] = value;
      else node = node[key] ??= /^\d+$/.test(keys[i + 1]) ? [] : {};  // next key numeric -> array
    });
  }
  return root;
}

// ---- tests ----
const profile = {
  user: { name: 'Neha', address: { city: 'Pune', pin: '411001' } },
  tags: ['admin', { level: 2 }],
  prefs: {},
  history: [],
  lastLogin: new Date('2026-01-15T10:00:00Z'),
  manager: null,
};
const flat = flattenObject(profile);
console.log(flat);
const back = unflattenObject(flat);
console.log(JSON.stringify(back) === JSON.stringify(profile));
console.log(unflattenObject({ 'a.b': 1, 'a.c.0': 'x', 'a.c.1': 'y' }));
```

```output
{
  'user.name': 'Neha',
  'user.address.city': 'Pune',
  'user.address.pin': '411001',
  'tags.0': 'admin',
  'tags.1.level': 2,
  prefs: {},
  history: [],
  lastLogin: 2026-01-15T10:00:00.000Z,
  manager: null
}
true
{ a: { b: 1, c: [ 'x', 'y' ] } }
```

Follow-up edge cases: key mein khud dot ho (`'v1.2'`), toh ambiguity: escape karo ya path ko array rakho. Cycle hai toh `WeakSet` se detect karo, warna infinite recursion. Bahut deep object pe iterative (stack) version, `flat` ki tarah.

## Polyfill → edge cases jo interviewer check karta hai

| Polyfill | Edge cases |
|---|---|
| `map` | `thisArg`; callback ko `(el, i, arr)`; holes skip aur result mein hole; `length` shuru mein capture; callback function na ho toh `TypeError`; array-likes; arrow function se polyfill mat likho |
| `filter` | Result dense; value callback se pehle padho; truthiness (`filter(Boolean)`) |
| `forEach` | `undefined` return; `break` nahi; `async` callback await nahi hota |
| `reduce` | Initial value ka check arguments count se (`undefined` valid hai); no-init pe pehla present element; empty + no-init `TypeError`; holes skip |
| `flat` | Default depth 1; `Infinity`; holes hatao (depth 0 pe bhi); sirf real arrays; deep nesting pe iterative |
| `call` / `apply` | Symbol key; primitive boxing; `null`/`undefined` → `globalThis`; `finally` mein cleanup; `apply` ke args array-like; strict-mode aur frozen-object limitations |
| `bind` | Partial args; bind twice (pehla `this` jeetta hai); **`new` pe bound `this` ignore + prototype chain**; class targets (`Reflect.construct`) |
| `Promise.all` | Input order; fail-fast; non-promise values aur thenables; empty → `[]`; koi bhi iterable; non-iterable → reject; counter, `results.length` nahi |
| `allSettled` / `race` / `any` | Result shape `{status, value/reason}`; `race([])` hamesha pending; `any` → `AggregateError` input order mein; `any([])` turant reject |
| `MyPromise` | Single transition; `then` naya promise; callbacks microtask mein; pass-through; thenable adoption; chaining cycle `TypeError` |
| `Object.create` / `new` / `instanceof` | `null` prototype; constructor ka object return; arrow/class with `new`; primitives pe `instanceof` false |
| Deep clone | Date, RegExp, Map, Set, holes, cycles + shared refs (`WeakMap`), prototype, Symbol keys; JSON pitfalls; `structuredClone` ki limits |
| Deep equal | `NaN`, `+0/-0`, holes vs `undefined`, prototype check, cycles, key order |
| `EventEmitter` | `once` + `off(original)`; `emit` ke dauran `off` (copy pe loop); duplicate listeners; `'error'` event; memory leaks |
| Flatten object | Arrays ke index paths; empty object/array; `Date`/`null` leaf; dots in keys; cycles |

## Interview traps: "kya hoga?"

Pehle khud socho, phir answer padho.

### Trap 1: `map(parseInt)`

```js run
console.log(['1', '2', '3'].map(parseInt));
console.log(['1', '2', '3'].map(s => parseInt(s, 10)), ['1', '2', '3'].map(Number));
```

**Answer: `[1, NaN, NaN]`.** `map` callback ko `(element, index, array)` deta hai, aur `parseInt` ka doosra parameter **radix** hai. Toh calls hain `parseInt('1', 0)` (radix 0 = default 10 → 1), `parseInt('2', 1)` (radix 1 invalid → `NaN`), `parseInt('3', 2)` (binary mein 3 digit hi nahi → `NaN`). Isi liye polyfill mein callback ko teeno args dena zaroori hai: behaviour usi pe depend karta hai.

```output
[ 1, NaN, NaN ]
[ 1, 2, 3 ] [ 1, 2, 3 ]
```

### Trap 2: holes, spread aur `new Array(n)`

```js run
console.log(new Array(3).map((_, i) => i));
console.log(Array.from({ length: 3 }).map((_, i) => i));
console.log([...[1, , 3]].map(x => x * 2), [1, , 3].map(x => x * 2));
console.log(Array.from({ length: 3 }, (_, i) => i * i));
```

**Answer:** `new Array(3)` mein teen **holes** hain, values nahi, toh `map` callback ek baar bhi nahi chalata. `Array.from` aur spread holes ko `undefined` values mein badal dete hain, toh callback har index pe chalta hai (`undefined * 2 = NaN`). Range banane ka sahi tareeka `Array.from({ length: n }, fn)`.

```output
[ <3 empty items> ]
[ 0, 1, 2 ]
[ 2, NaN, 6 ] [ 2, <1 empty item>, 6 ]
[ 0, 1, 4 ]
```

### Trap 3: `reduce` bina initial value, objects pe

```js run
const items = [{ price: 10 }, { price: 20 }, { price: 30 }];
console.log(items.slice(0, 2).reduce((a, b) => a.price + b.price));
console.log(items.reduce((a, b) => a.price + b.price));
console.log(items.reduce((sum, item) => sum + item.price, 0));
```

**Answer: `30`, phir `NaN`, phir `60`.** Bina initial value ke pehla element (ek **object**) accumulator hai. Do items pe ek hi call: `10 + 20 = 30`, sahi lagta hai. Teen items pe doosri call mein accumulator number `30` hai, aur `30.price` `undefined`, toh `NaN`. Tests do items pe pass, production mein fail. Objects ke saath hamesha initial value do.

```output
30
NaN
60
```

### Trap 4: bind ke baad bind, aur `call`

```js run
function who() { return this.name; }
const bound = who.bind({ name: 'first' });
console.log(bound.bind({ name: 'second' })(), bound.call({ name: 'third' }));
const arrow = () => typeof this;
console.log(arrow.bind({ name: 'x' })(), arrow.call(42));
```

**Answer: `first first`.** Bound function ka `this` permanently fix hai; doosra `bind`, `call`, `apply` use nahi badal sakte (sirf `new` bound `this` ko ignore karta hai). Arrow functions ka `this` lexical hai: yahan CommonJS module ka top-level `this` (`module.exports`, ek object), toh `'object'`, chahe kuch bhi bind/call karo.

```output
first first
object object
```

### Trap 5: `Promise.all` reject ho gaya, baaki kaam ruka?

```js run
const sideEffects = [];
const task = (name, ms, fail) => new Promise((res, rej) => setTimeout(() => {
  sideEffects.push(name);
  fail ? rej(new Error(name + ' failed')) : res(name);
}, ms));

Promise.all([task('charge card', 30), task('validate', 10, true), task('send email', 20)])
  .catch(e => console.log('caught:', e.message, '| side effects so far:', sideEffects));
setTimeout(() => console.log('later, side effects:', sideEffects), 50);
```

**Answer:** `Promise.all` 10 ms pe reject ho gaya, par "send email" aur "charge card" phir bhi ho gaye. Promises eager hain: bante hi kaam shuru, aur `all` unhe cancel nahi kar sakta. Rollback chahiye toh `allSettled` + compensation, ya kaam ko sequential rakho, ya `AbortController` pass karo.

```output
caught: validate failed | side effects so far: [ 'validate' ]
later, side effects: [ 'validate', 'send email', 'charge card' ]
```

### Trap 6: empty inputs

```js run
const state = p => Promise.race([p.then(v => ['fulfilled', v], e => ['rejected', e.constructor.name]), new Promise(r => setTimeout(() => r(['pending']), 10))]);
(async () => {
  console.log('all([])       ', await state(Promise.all([])));
  console.log('allSettled([])', await state(Promise.allSettled([])));
  console.log('any([])       ', await state(Promise.any([])));
  console.log('race([])      ', await state(Promise.race([])));
})();
```

**Answer:** `all` aur `allSettled` turant `[]` se fulfil, `any` turant `AggregateError` se reject (koi fulfil hone wala nahi), aur `race([])` **hamesha pending** (koi jeetne wala nahi). `race([])` pe `await` karne wala function kabhi aage nahi badhega.

```output
all([])        [ 'fulfilled', [] ]
allSettled([]) [ 'fulfilled', [] ]
any([])        [ 'rejected', 'AggregateError' ]
race([])       [ 'pending' ]
```

### Trap 7: `forEach` aur `async`

```js run
const wait = (ms, v) => new Promise(r => setTimeout(() => r(v), ms));
async function saveAll(ids) {
  const saved = [];
  ids.forEach(async id => {
    await wait(10 * id);
    saved.push(id);
  });
  return saved;
}
async function saveAllProperly(ids) {
  const saved = [];
  for (const id of ids) {
    await wait(10 * id);
    saved.push(id);
  }
  return saved;
}
(async () => {
  console.log('forEach  :', await saveAll([3, 1, 2]));
  console.log('for...of :', await saveAllProperly([3, 1, 2]));
})();
```

**Answer: `forEach` wala `[]` deta hai.** `forEach` callback ka return (yahan promise) ignore karta hai, toh koi await nahi hota, aur function turant khaali array return kar deta hai. Polyfill mein dekha: `forEach` callback call karta hai, result kahin rakhta hi nahi. Sequential chahiye toh `for...of` + `await`; parallel chahiye toh `await Promise.all(ids.map(async id => ...))`.

```output
forEach  : []
for...of : [ 3, 1, 2 ]
```

### Trap 8: spread "clone"

```js run
const settings = { theme: 'dark', layout: { sidebar: true } };
const copy = { ...settings };
copy.theme = 'light';
copy.layout.sidebar = false;
console.log(settings, copy.layout === settings.layout);
const real = structuredClone(settings);
real.layout.sidebar = true;
console.log(settings.layout.sidebar, real.layout.sidebar);
```

**Answer:** `theme` original mein nahi badla, par `layout.sidebar` badal gaya. Spread aur `Object.assign` **shallow** hain: top-level keys copy, nested objects ka reference share. React state updates mein yahi bug sabse common hai (nested object mutate kiya, reference same raha, re-render nahi hua).

```output
{ theme: 'dark', layout: { sidebar: false } } true
false true
```

### Trap 9: `myCall` mein string key

```js run
Function.prototype.naiveCall = function (ctx, ...args) {
  ctx.fn = this;                 // string key!
  const result = ctx.fn(...args);
  delete ctx.fn;
  return result;
};
const job = { name: 'report', fn: () => 'original job function' };
function describe() { return 'describing ' + this.name; }
console.log(describe.naiveCall(job));
console.log('job.fn after naiveCall:', job.fn);
```

**Answer:** call toh chal gaya, par object ki apni `fn` property **overwrite hui aur phir delete** ho gayi. Isi liye `Symbol()` key: har baar unique, kisi existing key se clash ho hi nahi sakti, aur `for...in`/`Object.keys` mein dikhti bhi nahi.

```output
describing report
job.fn after naiveCall: undefined
```

### Trap 10: `results.length` se count

```js run
Promise.buggyAll = function (promises) {
  return new Promise((resolve, reject) => {
    const results = [];
    promises.forEach((p, i) => Promise.resolve(p).then(v => {
      results[i] = v;
      if (results.length === promises.length) resolve(results);   // bug
    }, reject));
  });
};
const later = (ms, v) => new Promise(r => setTimeout(() => r(v), ms));
Promise.buggyAll([later(20, 'a'), later(10, 'b'), 'c']).then(r => console.log('buggy:', r));
Promise.all([later(20, 'a'), later(10, 'b'), 'c']).then(r => console.log('real :', r));
```

**Answer:** `'c'` sabse pehle aaya aur `results[2] = 'c'` hote hi `results.length` 3 ho gaya, toh buggy version ne turant `[ <2 empty items>, 'c' ]` resolve kar diya. Sparse array ka `length` "kitne bhare" nahi batata. Alag counter rakho.

```output
buggy: [ <2 empty items>, 'c' ]
real : [ 'a', 'b', 'c' ]
```

::: card
@q Polyfill aur transpiler mein kya farak hai?
@a Polyfill missing **API** ko JS mein implement karta hai (`Array.prototype.flat`, `Promise.allSettled`, `structuredClone`), feature-detection guard ke saath. Transpiler (Babel, TS, SWC) naya **syntax** purane syntax mein badalta hai (`?.`, arrow, class); syntax ka polyfill nahi ho sakta. Real projects mein `core-js` + browserslist decide karte hain kya chahiye.
:::

::: card
@q Polyfill ko `Object.defineProperty` se kyun install karte hain?
@a `Array.prototype.x = fn` enumerable property banata hai, toh har array pe `for...in` usse bhi dikhayega aur purana code toot sakta hai. `defineProperty` mein `enumerable` default false hai, built-ins jaisa. Saath mein guard: `if (!Array.prototype.x)`, taaki native implementation overwrite na ho.
:::

::: card
@q `map` polyfill mein kaunse edge cases handle karne chahiye?
@a `this` ko `Object(this)`; callback function na ho toh TypeError; `length` shuru mein ek baar; result same length ka (`new Array(len)`); `k in O` se holes skip aur result mein hole; callback ko `(el, i, arr)` aur `this = thisArg`; array-likes pe bhi chale. Polyfill khud arrow function nahi ho sakta.
:::

::: card
@q `reduce` polyfill mein initial value ka check kaise karoge?
@a Arguments ki count se (`rest.length > 0` ya `arguments.length > 1`), `initial === undefined` se nahi, kyunki `reduce(fn, undefined)` valid hai. Initial nahi hai toh pehla present (non-hole) element accumulator, loop uske agle index se; array khaali (ya sirf holes) ho toh `TypeError: Reduce of empty array with no initial value`.
:::

::: card
@q `flat` ka recursive aur iterative version kab?
@a Recursive seedha hai, par bahut deep nesting (lakhon levels) pe `RangeError: Maximum call stack size exceeded`. Iterative version explicit stack pe `[item, remainingDepth]` rakhta hai, children ko reverse order mein push karke order bachata hai. Dono mein holes hatao, sirf `Array.isArray` wale flatten karo, default depth 1.
:::

::: card
@q `call` polyfill kaise likhoge?
@a Function ko context pe temporary method bana ke call karo, kyunki `obj.fn()` mein `this = obj`. Key `Symbol()` ho taaki existing property clash na ho; `null`/`undefined` → `globalThis`, primitives → `Object(x)` box; `finally` mein delete. `apply` = same, args array-like se. Limitations: strict functions ko boxed `this` milta hai, aur frozen objects pe property add nahi hoti.
:::

::: card
@q `bind` polyfill mein `new` ka case kya hai?
@a `new boundFn()` pe bound `this` ignore hona chahiye: naya object banta hai jiska prototype original ka `prototype` hai, partial args phir bhi lagte hain. ES5 tareeka: `this instanceof bound` check + `bound.prototype = Object.create(target.prototype)`. ES2015+: `new.target` + `Reflect.construct(target, args, newTarget)`, jo class targets pe bhi chalta hai.
:::

::: card
@q Bind ke baad dobara bind ya `call` karo toh `this` kya hoga?
@a Pehla bound `this` hi rahega. Bound function andar `target.apply(ctx, ...)` fix ctx ke saath karta hai, toh bahar ka `this` use hi nahi hota. Doosra `bind` sirf aur args prepend kar sakta hai. Exception: `new` bound `this` ko ignore karta hai.
:::

::: card
@q `Promise.all` polyfill ke edge cases?
@a Koi bhi iterable (`for...of`, `.length` nahi); har item `Promise.resolve` se (values, thenables); results input order mein, index se; alag counter (`results.length` sparse array pe jhooth bolta hai); pehla reject → reject (fail-fast, baaki cancel nahi); empty → `[]` turant; non-iterable → reject.
:::

::: card
@q `all`, `allSettled`, `race` aur `any` mein farak?
@a `all`: sab fulfil → values, pehla reject → reject. `allSettled`: sab settle hone pe `{status, value|reason}` array, kabhi reject nahi. `race`: pehla settle (fulfil ya reject) jeetta. `any`: pehla fulfil jeetta, sab reject → `AggregateError` (errors input order mein). Empty: `all`/`allSettled` → `[]`, `any` → turant `AggregateError`, `race` → hamesha pending.
:::

::: card
@q Apna Promise implement karne ke core rules kya hain?
@a States pending → fulfilled/rejected ek hi baar; `then` naya promise return karta hai jise callback ka return resolve kare aur throw reject kare; callback na ho toh pass-through; callbacks hamesha microtask (`queueMicrotask`) mein, chahe promise settled ho; thenable se resolve karo toh uski state adopt karo (ek extra microtask mein); khud se resolve → `TypeError` (chaining cycle); executor ka throw reject karta hai.
:::

::: card
@q `new` operator internally kya karta hai?
@a (1) `Ctor.prototype` se linked naya object, (2) constructor `this = obj` ke saath chalao, (3) constructor ne object/function return kiya toh wahi result, warna `obj`. Arrow functions aur methods ka `prototype` nahi, toh woh constructor nahi. Class ko `apply` se call nahi kar sakte, isliye real polyfill `Reflect.construct`.
:::

::: card
@q `instanceof` kaise kaam karta hai?
@a Pehle `Ctor[Symbol.hasInstance]` check (custom hook), warna left side ki prototype chain (`Object.getPrototypeOf` baar-baar) mein `Ctor.prototype` dhundo. Primitives pe false. Right side callable na ho toh `TypeError`. Isliye `Object.create(null)` wala object `instanceof Object` false hai, aur iframes ke arrays `instanceof Array` false de sakte hain (alag realm); `Array.isArray` safe hai.
:::

::: card
@q `JSON.parse(JSON.stringify(x))` deep clone ke pitfalls?
@a Date → string; `undefined`, functions, Symbols → property gayab (array mein `null`); Map/Set/RegExp → `{}`; `NaN`/`Infinity` → `null`; class instance → plain object; cycle aur BigInt → `TypeError`. Sirf pure JSON data ke liye theek.
:::

::: card
@q Apne `deepClone` mein `WeakMap` kyun?
@a Original → copy ka cache. Cycles pe infinite recursion rokta hai, aur shared references ko copy mein bhi shared rakhta hai. Copy ko recurse karne se **pehle** cache mein daalo. `WeakMap` isliye ki keys (originals) weakly held hain, clone ke baad garbage collect ho sakein. Saath mein Date/RegExp/Map/Set ke special cases, `Object.create(getPrototypeOf)` se prototype, `Reflect.ownKeys` se Symbol keys.
:::

::: card
@q `structuredClone` kya clone nahi karta?
@a Functions (aur functions wale objects) pe `DataCloneError` throw karta hai; DOM nodes bhi throw. Class instances plain objects ban jaate hain (prototype aur methods gaye). Symbol keys aur property descriptors (getters value ban jaate hain) nahi bachte. Date, RegExp, Map, Set, BigInt, Error, typed arrays, cycles sab theek.
:::

::: card
@q Spread `{...obj}` aur `structuredClone` mein farak?
@a Spread/`Object.assign` shallow hain: top-level keys copy, nested objects ka reference share, toh `copy.nested.x = 1` original ko bhi badalta hai. `structuredClone` deep hai (cycles, Date, Map bhi). React mein nested state update ke liye har level pe spread (immutable update) ya Immer.
:::

::: card
@q `EventEmitter` likhte waqt kaunse edge cases?
@a `once` wrapper jo pehle khud ko hata ke phir listener chalaye, aur wrapper pe original ka reference taaki `off(event, original)` kaam kare; `emit` listeners ki copy pe loop kare taaki emit ke dauran `off` se koi skip na ho; duplicate listeners do baar chalte hain aur `off` ek hataata hai; chaining ke liye `this` return; Node mein bina listener ka `'error'` event throw karta hai; unmount pe `off` na karna = memory leak.
:::

::: card
@q Deep equal mein kaunse decisions bolne chahiye?
@a `Object.is` se primitives (NaN equal, +0/-0 alag, chaho toh badlo); prototype compare (class vs plain object alag); arrays mein holes vs `undefined` (keys alag); Date by time, RegExp by string; Map/Set by size + entries; key order ignore; cycles ke liye `WeakMap` of compared pairs; `{a:1}` vs `{a:1, b:undefined}` equal maano ya nahi, decide karke bolo.
:::

::: quiz
@q `[1, , 3].myMap(x => x * 2)` ek spec-correct polyfill se kya dega?
@options
- `[2, NaN, 6]`
- `[2, 6]`
- `[2, <1 empty item>, 6]`
- `[2, 0, 6]`
@answer 3
@explain `map` holes ke liye callback call nahi karta, aur result same length ka hota hai, toh hole result mein bhi hole rehta hai. `[2, 6]` `filter` jaisa behaviour hota; `NaN` tab aata jab hole ko `undefined` ki tarah visit kiya jaata (spread/`Array.from` ke baad).
:::

::: quiz
@q `['1', '2', '3'].map(parseInt)` kya return karta hai?
@options
- `[1, NaN, NaN]`
- `[1, 2, 3]`
- `[NaN, NaN, NaN]`
- `[1, NaN, 3]`
@answer 1
@explain `map` callback ko `(element, index, array)` deta hai, aur `parseInt` ka doosra argument radix hai: `parseInt('1', 0)` = 1, `parseInt('2', 1)` = NaN (invalid radix), `parseInt('3', 2)` = NaN (binary mein 3 nahi).
:::

::: quiz
@q `[].reduce((a, b) => a + b)` kya karta hai?
@options
- `undefined` return karta hai
- `0` return karta hai
- `TypeError: Reduce of empty array with no initial value` phenkta hai
- `NaN` return karta hai
@answer 3
@explain Bina initial value ke accumulator pehla element hota, par array khaali hai. Initial value do (`reduce(fn, 0)`) toh callback chale bina `0` milta hai.
:::

::: quiz
@q `reduce` polyfill mein "initial value di gayi hai ya nahi" check karne ka sahi tareeka?
@options
- `if (initial === undefined)`
- `if (!initial)`
- Arguments ki count dekho (`arguments.length > 1` ya rest param ki length)
- `if (initial == null)`
@answer 3
@explain `arr.reduce(fn, undefined)` valid call hai jisme accumulator `undefined` se shuru hota hai. `!initial` toh `0` aur `''` bhi tod deta hai. Sirf argument count sach batata hai.
:::

::: quiz
@q `function Point(x, y) { this.x = x; this.y = y; }`, `const B = Point.bind({ z: 9 }, 1)`, `const p = new B(2)`. Kya sahi hai?
@options
- `p` hai `{ z: 9, x: 1, y: 2 }`
- `p` ek naya `Point` hai `{ x: 1, y: 2 }`, bound `this` ignore hua, aur `p instanceof Point` true
- `TypeError`, bound functions constructor nahi ho sakte
- `p` hai `{ x: 2, y: undefined }`
@answer 2
@explain `new` bound `this` ko ignore karta hai, naya object Point ke prototype ke saath banta hai, aur bound partial arg `1` phir bhi pehle lagta hai. Polyfill mein yahi `new` case sabse zyada chhoot jaata hai.
:::

::: quiz
@q `call` polyfill mein temporary key ke liye `Symbol()` kyun?
@options
- Symbol properties faster hain
- String key (`ctx.fn`) context ki existing property ko overwrite aur phir delete kar sakti hai; Symbol hamesha unique hai
- Symbol ke bina `this` set nahi hota
- Strict mode mein string keys allowed nahi
@answer 2
@explain `obj.fn()` pattern se `this` set hota hai, key kuch bhi ho. Par `fn` naam ki property object pe pehle se ho sakti hai; unique Symbol se clash impossible hai aur woh `Object.keys`/`for...in` mein dikhti bhi nahi.
:::

::: quiz
@q `Promise.all([slow(100), failsAt(10), slow(50)])` ke baare mein kya sahi hai?
@options
- 100 ms pe reject hota hai, sabke khatam hone ke baad
- ~10 ms pe reject hota hai, aur baaki dono promises cancel ho jaate hain
- ~10 ms pe reject hota hai; baaki promises chalte rehte hain aur unke side effects hote hain
- Resolve hota hai, failed wale ki jagah `undefined`
@answer 3
@explain `Promise.all` fail-fast hai, par promises mein cancellation nahi hoti: jo kaam shuru ho chuka woh chalta rahega. "Sab ka result chahiye, fail ho ya pass" ke liye `allSettled`.
:::

::: quiz
@q `Promise.race([])` aur `Promise.any([])` kya karte hain?
@options
- Dono turant `undefined` se resolve
- `race` hamesha pending rehta hai; `any` turant `AggregateError` se reject
- `race` turant reject; `any` hamesha pending
- Dono `TypeError` phenkte hain
@answer 2
@explain `race` pehle settle hone wale ka intezaar karta hai, aur koi hai hi nahi. `any` ko kam se kam ek fulfilment chahiye; khaali input mein woh kabhi nahi aayega, toh turant `AggregateError`.
:::

::: quiz
@q `structuredClone(new Money(5, 'INR'))` (jahan `Money` ek class hai jiska `format()` method hai) kya deta hai?
@options
- Ek `Money` instance jiska `format()` kaam karta hai
- Ek plain object `{ amount: 5, currency: 'INR' }`, `format` undefined, `instanceof Money` false
- `DataCloneError`
- `{}`
@answer 2
@explain Structured clone own data properties copy karta hai par prototype nahi; class instance plain object ban jaata hai. `DataCloneError` tab aata jab object mein function **property** hoti (prototype pe method nahi gina jaata).
:::

::: quiz
@q Apne `deepClone` mein copy ko `WeakMap` cache mein kab daalna chahiye?
@options
- Saare children clone karne ke baad
- Sirf top-level object ke liye
- Cache ki zaroorat nahi, recursion khud cycle pakad leta hai
- Copy banate hi, children pe recurse karne se pehle
@answer 4
@explain Cycle mein child wapas parent ko point karta hai. Agar parent ki copy cache mein recurse karne se pehle nahi hai, toh child ke clone ke dauran parent ka cache miss hoga aur infinite recursion (stack overflow). Pehle register karne se shared references bhi shared rehte hain.
:::
