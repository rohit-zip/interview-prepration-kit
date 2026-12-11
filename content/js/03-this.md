# this, call, apply, bind

Java mein `this` ka matlab kabhi confuse nahi karta: jis object ka method chal raha hai, wahi `this`. Compiler ko class dekh ke pata hai. JavaScript mein `this` **function ke likhe jaane se nahi, function ke call hone ke tareeke se** decide hota hai. Same function ek line pe `user` ko dekhta hai, agli line pe `undefined` ko, aur `setTimeout` ke andar kisi teesri cheez ko. Frontend rounds mein "kya print hoga?" wale sawaal sabse zyada isi topic se aate hain, aur React/Node code mein "Cannot read properties of undefined" ka ek bada source yahi hai. Aage: `this` call time pe kaise decide hota hai, **4 binding rules** (default, implicit, explicit, `new`) aur unki precedence, `this` kho jaane ke saare tareeke aur unke fixes, arrow functions ka lexical `this`, classes mein `this` (aur class-field arrow vs `bind` vs prototype method ka memory trade-off), `call` vs `apply` vs `bind` with real uses (method borrowing, `Math.max.apply`, partial application), bound functions ki ajeeb properties, DOM event listeners mein `this`, `globalThis`, aur end mein 10 "kya hoga?" traps. Saare runnable examples Node 22 pe chalaye gaye hain; jahan browser alag behave karta hai, wahan bataya hai.

## `this` call time pe decide hota hai

Java mein ek method hamesha kisi class ka hota hai, aur `this` us class ka current instance hai. JS mein function ek akeli value hai: use kisi bhi object pe laga do, variable mein rakh do, callback bana ke de do. Function ke andar `this` ek **hidden parameter** jaisa hai jo har call pe caller bharta hai.

```js run
function describe() {
  return 'I am ' + this.name;
}

const laptop = { name: 'laptop', describe };
const phone = { name: 'phone', describe };

console.log(laptop.describe());            // called on laptop
console.log(phone.describe());             // same function, called on phone
console.log(laptop.describe === phone.describe);

const loose = laptop.describe;             // just the function, no object attached
console.log(loose());                      // plain call
```

```output
I am laptop
I am phone
true
I am undefined
```

Ek hi function object, teen alag `this`. Last line mein `this.name` `undefined` aaya, kyunki plain call mein `this` global object hai (sloppy mode) aur uspe `name` nahi hai. Strict mode hota toh `this` khud `undefined` hota aur `this.name` pe TypeError aata.

Mental model jo poore chapter mein kaam aayega: **function ki definition mat dekho, call site dekho.** Call site pe chaar cheezein ho sakti hain, aur unhi se chaar rules bante hain.

| Call site | Rule | `this` |
|---|---|---|
| `fn()` | Default binding | Sloppy: `globalThis`. Strict: `undefined` |
| `obj.fn()` | Implicit binding | `obj` (dot ke left wala object) |
| `fn.call(x)`, `fn.apply(x)`, `fn.bind(x)()` | Explicit binding | `x` |
| `new Fn()` | `new` binding | Naya bana object |
| Arrow function `() => ...` | Koi rule nahi | Bahar wale scope ka `this` (lexical) |

::: note
Java se comparison: Java mein `this` compile time pe class se tied hai, aur method reference `obj::method` (dekho [Java 8 lambdas](#/topic/java-11)) receiver ko saath le kar chalta hai. JS mein `obj.method` likh ke function nikaalo toh receiver **saath nahi aata**; sirf function aata hai. Java ka `obj::method` JS mein `obj.method.bind(obj)` ke barabar hai.
:::

## Rule 1: Default binding

Jab function bina kisi object ke, seedha `fn()` se call ho, toh default binding lagti hai:

- **Sloppy mode**: `this` = global object (`globalThis`; browser mein `window`, Node mein `global`).
- **Strict mode**: `this` = `undefined`.

```js run
function sloppy() {
  return this === globalThis;
}

function strict() {
  'use strict';
  return this;
}

console.log('sloppy this is globalThis?', sloppy());
console.log('strict this:', strict());
```

```output
sloppy this is globalThis? true
strict this: undefined
```

Strict mode function ke andar ki directive se decide hota hai, call site se nahi. ES modules (`import`/`export` wali files) aur `class` bodies **hamesha strict** hain, toh modern code mein default binding ka matlab almost hamesha `undefined` hai. Strict mode ki detail [scope chapter](#/topic/js-01) mein hai.

### Sloppy mode ka khatra: galti se global variable

Sloppy mode mein default binding chupchaap global object pe likh deta hai:

```js run
function Counter() {
  this.count = 0;                     // meant for a new object
}

const c = Counter();                  // forgot `new`
console.log('c =', c);
console.log('globalThis.count =', globalThis.count);
```

```output
c = undefined
globalThis.count = 0
```

`new` bhool gaye, toh `this` global object bana aur `count` global ban gaya. Koi error nahi, bas ek leak. Strict mode mein yahi line `TypeError` deti (`this` `undefined` hai, uspe property set nahi ho sakti), aur `class` ko bina `new` call karo toh seedha error aata hai (aage dekhenge). Strict mode ka ek bada fayda yahi hai: bug jaldi pakda jaata hai.

### Top-level `this`: browser vs Node

Function ke bahar, file ke top level pe `this` kya hai, ye environment pe depend karta hai:

| Jagah | Top-level `this` |
|---|---|
| Browser classic `<script>` | `window` |
| Browser `<script type="module">` / koi bhi ES module | `undefined` |
| Node CommonJS file (`.cjs`, ya bina `"type": "module"` wala `.js`) | `module.exports` (shuru mein `{}`) |
| Node ES module (`.mjs`) | `undefined` |

```js run
console.log('top-level this:', this);
console.log('is module.exports?', this === module.exports);
var answer = 42;
console.log('globalThis.answer =', globalThis.answer);
```

```output
top-level this: {}
is module.exports? true
globalThis.answer = undefined
```

Node CommonJS mein har file ek function ke andar wrap hoti hai, isliye top-level `this` `module.exports` hai aur top-level `var` local rehta hai. Browser ki classic script mein ye alag hai:

```js
// Browser, classic <script> (not a module)
var answer = 42;
console.log(this === window);      // true
console.log(window.answer);        // 42: top-level var becomes a window property
let other = 1;
console.log(window.other);         // undefined: let/const never become window properties
```

Interview mein "top-level `this` kya hai?" ka jawab hamesha "**kahaan chal raha hai uspe depend karta hai**" se shuru karo, phir table bolo.

## Rule 2: Implicit binding

`obj.fn()` mein function `obj` ke through call hua, toh `this` = `obj`. Rule simple hai: **call ke waqt dot (ya bracket) ke left mein jo object hai, wahi `this`**. Chain ho toh sirf last dot ka left side matter karta hai.

```js run
function whoAmI() {
  return this.id;
}

const team = {
  id: 'team',
  lead: { id: 'lead', whoAmI },
  whoAmI,
};

console.log(team.whoAmI());          // this = team
console.log(team.lead.whoAmI());     // this = team.lead, not team
console.log(team['lead']['whoAmI']()); // bracket access is the same as dot
```

```output
team
lead
lead
```

Function object kisi object ka "owner" nahi hai. `team.whoAmI` aur `team.lead.whoAmI` ek hi function hain, bas call alag object ke through hua. Java mein method class ka hissa hota hai; JS mein object ke paas function ka sirf **reference** hai.

## `this` kho jaana (lost binding)

Implicit binding sirf tab tak hai jab call `obj.fn()` shape mein ho. Jaise hi function object se alag hokar call hota hai, default binding lag jaati hai. Ye JS ka sabse common `this` bug hai, aur iske paanch roop hain:

```js run
'use strict';

const cart = {
  owner: 'guest',
  items: ['pen', 'book'],
  describe() {
    return this ? this.owner + ' has ' + this.items.length + ' items' : 'this is ' + this;
  },
  label(item) {
    return this ? this.owner + ':' + item : 'this is ' + this;
  },
};

// 1. Assigning the method to a variable
const d = cart.describe;
console.log('1.', d());

// 2. Destructuring the method
const { describe } = cart;
console.log('2.', describe());

// 3. Passing it as a callback (any function that calls it plainly)
function runLater(fn) { return fn(); }
console.log('3.', runLater(cart.describe));

// 4. Array methods call the callback plainly
console.log('4.', cart.items.map(cart.label));

// 5. Still bound: grouping parentheses do not change the reference
console.log('5.', (cart.describe)());
```

```output
1. this is undefined
2. this is undefined
3. this is undefined
4. [ 'this is undefined', 'this is undefined' ]
5. guest has 2 items
```

Pehle chaar cases mein function "nikal" gaya aur plain call hua, toh strict mode mein `this` `undefined`. Pattern yaad rakho: **`cart.describe` (bina `()` ke) sirf function value hai, object ka reference us value ke saath nahi jaata.** Case 5 mein `(cart.describe)()` abhi bhi `obj.fn()` hi hai (parentheses sirf grouping hain), isliye `this` bacha.

### `setTimeout(obj.method)`

`setTimeout` ko bhi tum sirf function de rahe ho. Timer us function ko baad mein apne tareeke se call karta hai:

```js run
const player = {
  name: 'p1',
  ready() {
    console.log('ready() this.name =', this.name, '| this is a', this.constructor.name);
  },
};

setTimeout(player.ready, 0);                       // this lost
setTimeout(() => player.ready(), 10);              // fix 1: wrapper keeps obj.fn() shape
setTimeout(player.ready.bind(player), 20);         // fix 2: bind
```

```output
ready() this.name = undefined | this is a Timeout
ready() this.name = p1 | this is a Object
ready() this.name = p1 | this is a Object
```

Node mein timer callback ko `Timeout` object ke saath call karta hai, isliye `this` ek `Timeout` hai. Browser mein `setTimeout` callback ka `this` `window` hota hai (sloppy function ke liye). Dono jagah tumhara `player` gayab hai, bas "galat `this`" alag hai.

### Fixes, ek jagah

| Fix | Code | Kab use karein |
|---|---|---|
| Wrapper arrow | `() => obj.fn()` / `x => obj.fn(x)` | Call site pe, sabse readable. Har baar latest `obj.fn` call hota hai |
| `bind` | `obj.fn.bind(obj)` | Function ko `this` ke saath "pack" karke kahin bhejna ho, jaise event listener |
| `thisArg` | `arr.map(obj.fn, obj)` | Array methods (`map`, `forEach`, `filter`, `some`, `every`, `find`...) ka doosra argument |
| Class field arrow | `handle = () => {...}` | Class instance ke methods jo hamesha callback bante hain (aage classes section) |

```js run
const pricing = {
  rate: 1.18,
  withTax(amount) { return Math.round(amount * this.rate); },
};
const amounts = [100, 250];

console.log(amounts.map(a => pricing.withTax(a)));       // wrapper
console.log(amounts.map(pricing.withTax.bind(pricing))); // bind
console.log(amounts.map(pricing.withTax, pricing));      // thisArg
```

```output
[ 118, 295 ]
[ 118, 295 ]
[ 118, 295 ]
```

Teeno sahi hain. `thisArg` kam log jaante hain, interview mein bolna accha impression deta hai, par code review mein wrapper arrow sabse clear hai.

## Rule 3: Explicit binding: `call`, `apply`, `bind`

Har function ke paas teen methods hain jo `this` khud set karne dete hain (arrows ke paas bhi hain, bas unka `this` inse nahi badalta). Ye `Function.prototype` pe hain, isliye har function inhe inherit karta hai ([prototypes chapter](#/topic/js-04)).

| | `call` | `apply` | `bind` |
|---|---|---|---|
| Signature | `fn.call(thisArg, a, b, c)` | `fn.apply(thisArg, [a, b, c])` | `fn.bind(thisArg, a, b)` |
| Arguments | Ek-ek karke | Ek array (ya array-like) | Ek-ek, partially (baaki baad mein) |
| Function turant chalta hai? | Haan | Haan | **Nahi**: naya bound function return karta hai |
| Return | Function ka result | Function ka result | Naya function |
| Yaad rakhne ki trick | **C**all = **C**omma | **A**pply = **A**rray | Bind = baad mein |

```js run
function introduce(greeting, punctuation) {
  return greeting + ', I am ' + this.name + punctuation;
}

const asha = { name: 'Asha' };
const ravi = { name: 'Ravi' };

console.log(introduce.call(asha, 'Hello', '!'));
console.log(introduce.apply(ravi, ['Hi', '.']));

const ashaIntro = introduce.bind(asha, 'Namaste');   // this and first arg fixed
console.log(typeof ashaIntro);
console.log(ashaIntro('?'));
console.log(ashaIntro.call(ravi, '!!'));              // call cannot override a bound this
```

```output
Hello, I am Asha!
Hi, I am Ravi.
function
Namaste, I am Asha?
Namaste, I am Asha!!
```

Last line dhyaan se dekho: bound function pe `call(ravi)` kiya, phir bhi Asha aaya. Bound function ka `this` **permanently fixed** hai (detail aage "Bound functions" section mein).

### `thisArg` mein primitive, `null` ya `undefined`

`call`/`apply`/`bind` mein `this` ke liye kuch bhi pass kar sakte ho. Sloppy aur strict mode yahan alag behave karte hain:

```js run
function sloppyThis() { return this; }
function strictThis() { 'use strict'; return this; }

console.log('sloppy, call(5):', typeof sloppyThis.call(5), sloppyThis.call(5) instanceof Number);
console.log('sloppy, call(null) is globalThis?', sloppyThis.call(null) === globalThis);
console.log('strict, call(5):', strictThis.call(5), typeof strictThis.call(5));
console.log('strict, call(null):', strictThis.call(null));
console.log('strict, call(undefined):', strictThis.call(undefined));
```

```output
sloppy, call(5): object true
sloppy, call(null) is globalThis? true
strict, call(5): 5 number
strict, call(null): null
strict, call(undefined): undefined
```

- **Sloppy**: primitive ko wrapper object mein "box" kar deta hai (`5` → `Number {5}`), aur `null`/`undefined` ko `globalThis` se replace karta hai.
- **Strict**: jo diya wahi milta hai. `5` primitive hi rehta hai, `null` `null` hi.

Isliye purane code mein `fn.apply(null, args)` likha milta hai: "mujhe `this` ki parwah nahi, bas args array ke roop mein dene hain".

### Use 1: method borrowing

Ek object ka method kisi doosre object pe chalana jo "dikhta" waisa hi hai. Sabse classic: `arguments` (array-like, par Array nahi) pe Array methods.

```js run
function oldStyle() {
  console.log('Array.isArray(arguments):', Array.isArray(arguments));
  // arguments has indexes and length, but no Array methods
  const args = Array.prototype.slice.call(arguments);
  console.log('borrowed slice:', args, Array.isArray(args));
  console.log('borrowed join:', Array.prototype.join.call(arguments, '-'));
}
oldStyle('a', 'b', 'c');

// Strings are array-like too
console.log(Array.prototype.map.call('abc', ch => ch.toUpperCase()));

// The most reliable type check borrows Object.prototype.toString
const typeOf = v => Object.prototype.toString.call(v);
console.log(typeOf([]), typeOf(null), typeOf(new Date(0)), typeOf(/x/));
```

```output
Array.isArray(arguments): false
borrowed slice: [ 'a', 'b', 'c' ] true
borrowed join: a-b-c
[ 'A', 'B', 'C' ]
[object Array] [object Null] [object Date] [object RegExp]
```

`Array.prototype.slice` ko bas itna chahiye ki `this` pe `length` aur `0, 1, 2...` indexes hon. Aaj ke code mein `Array.from(arguments)` ya rest params `(...args)` likho, par interview mein `slice.call(arguments)` pehchanna aur samjhana expected hai. `Object.prototype.toString.call(x)` wala trick `typeof null === 'object'` jaise quirks se bachne ke liye libraries mein use hota hai ([coercion chapter](#/topic/js-05)).

### Use 2: `apply` se array ko arguments banana

ES2015 se pehle spread nahi tha, toh array ko "arguments list" banane ka ek hi tareeka tha `apply`:

```js run
const scores = [72, 95, 88, 61];

console.log(Math.max.apply(null, scores));   // pre-ES2015 style
console.log(Math.max(...scores));            // modern spread, same result

// Both put every element on the call stack as a separate argument
const huge = new Array(1_000_000).fill(1);
try {
  Math.max.apply(null, huge);
} catch (e) {
  console.log('apply with 1e6 items ->', e.constructor.name + ': ' + e.message);
}
try {
  Math.max(...huge);
} catch (e) {
  console.log('spread with 1e6 items ->', e.constructor.name + ': ' + e.message);
}
console.log('reduce ->', huge.reduce((m, x) => (x > m ? x : m), -Infinity));
```

```output
95
95
apply with 1e6 items -> RangeError: Maximum call stack size exceeded
spread with 1e6 items -> RangeError: Maximum call stack size exceeded
reduce -> 1
```

`apply` aur spread dono har element ko ek alag argument bana ke stack pe daalte hain. Bahut bade arrays pe engine ki argument limit toot jaati hai aur `RangeError` aata hai (exact limit engine pe depend karti hai). Lakhon elements ho sakte hain toh `reduce` ya simple loop likho.

### Use 3: `bind` se partial application

`bind` ke extra arguments **pehle se fix** ho jaate hain. `this` ki zaroorat na ho toh `null` do:

```js run
function multiply(a, b) {
  return a * b;
}

const double = multiply.bind(null, 2);       // a = 2 fixed
const triple = multiply.bind(null, 3);
console.log(double(10), triple(10));

function log(level, module, message) {
  return '[' + level + '] ' + module + ': ' + message;
}
const authWarn = log.bind(null, 'WARN', 'auth');
console.log(authWarn('token expires in 5 min'));
```

```output
20 30
[WARN] auth: token expires in 5 min
```

Ye currying jaisa lagta hai par currying nahi hai: currying ek argument at a time naya function deta hai, `bind` ek baar mein jitne chaaho utne fix karta hai. Closure se yahi kaam `const double = b => multiply(2, b)` bhi karta hai ([closures chapter](#/topic/js-02)), jo aaj zyada readable mana jaata hai.

## Bound functions ki properties

`bind` ek **bound function exotic object** banata hai: ek wrapper jo andar original function, fixed `this` aur fixed args rakhta hai. Iske kuch rules interview mein poochhe jaate hain:

```js run
function show(a, b, c) {
  return this.tag + ' ' + [a, b, c].join(',');
}

const first = show.bind({ tag: 'first' }, 1);
const second = first.bind({ tag: 'second' }, 2);    // try to re-bind

console.log(second(3));                              // this is still 'first'; args pile up
console.log('name:', first.name, '|', second.name);
console.log('length:', show.length, first.length, second.length);
console.log('has prototype?', 'prototype' in first);
console.log('same function?', first === show.bind({ tag: 'first' }, 1));
```

```output
first 1,2,3
name: bound show | bound bound show
length: 3 2 1
has prototype? false
same function? false
```

1. **Re-bind nahi hota**: `first.bind(...)` ka naya `this` ignore hua, kyunki `second` andar `first` ko call karta hai aur `first` apna fixed `this` use karta hai. Arguments zaroor jud gaye: `1` (first ka) + `2` (second ka) + `3` (call ka).
2. **`.name`** `"bound show"` ho jaata hai; double bind pe `"bound bound show"`. Stack traces mein ye dikhta hai.
3. **`.length`** fix kiye gaye args se kam hota hai (kabhi negative nahi).
4. Bound function ka apna `prototype` nahi hota.
5. Har `bind` call **naya function** deta hai. Isliye `addEventListener('click', fn.bind(this))` ke baad `removeEventListener('click', fn.bind(this))` kaam nahi karta (DOM section mein).

`call`/`apply` bhi bound function ka `this` nahi badal sakte, jaisa upar dekha. Sirf ek cheez bound `this` ko override karti hai: `new`.

::: tip
`bind` ka polyfill likhna (incl. `new` ke saath behaviour) ek classic interview task hai. Woh [polyfills chapter](#/topic/js-12) mein step by step hai; yahan bas behaviour samjho.
:::

## Rule 4: `new` binding

`new Fn(args)` karne pe engine ek **naya object** banata hai, uska prototype `Fn.prototype` set karta hai, `Fn` ko us naye object ko `this` bana ke call karta hai, aur (agar `Fn` koi object return na kare toh) wahi naya object return karta hai. Chaar steps ki detail aur `myNew` implementation [prototypes chapter](#/topic/js-04) mein hai. Yahan sirf `this` wali baat:

```js run
function Account(owner) {
  this.owner = owner;
  this.balance = 0;
}

const a = new Account('asha');
console.log(a, a instanceof Account);

class Wallet {
  constructor(owner) { this.owner = owner; }
}
try {
  Wallet('ravi');                              // classes refuse to run without new
} catch (e) {
  console.log(e.constructor.name + ': ' + e.message);
}
```

```output
Account { owner: 'asha', balance: 0 } true
TypeError: Class constructor Wallet cannot be invoked without 'new'
```

Constructor function ko `new` ke bina call karna sloppy mode mein global leak karta hai (Rule 1 ka demo), isliye ES2015 classes ne ye rule hi bana diya ki bina `new` ke call karo toh `TypeError`.

## Precedence: jab ek se zyada rules lagein

Ek call site pe kabhi do rules ek saath apply hote hain, jaise `obj.fn.call(other)` (implicit bhi, explicit bhi). Order:

**`new` > explicit (`bind`/`call`/`apply`) > implicit (`obj.fn()`) > default**

Aur arrow function in sab se bahar hai: uska `this` koi rule nahi badal sakta.

```js run
function whoAmI() {
  return this && this.id;
}

const objA = { id: 'A', whoAmI };
const objB = { id: 'B' };

// explicit beats implicit
console.log('1. objA.whoAmI.call(objB) ->', objA.whoAmI.call(objB));

// a bound function stored on an object: bind still wins
objA.bound = whoAmI.bind(objB);
console.log('2. objA.bound()           ->', objA.bound());

// new beats bind: the bound this is ignored, a fresh object is used
function Point(x) {
  this.x = x;
  this.id = 'fresh object';
}
const BoundPoint = Point.bind({ id: 'ignored' }, 7);
const p = new BoundPoint();
console.log('3. new BoundPoint()       ->', p.id, '| x =', p.x, '| instanceof Point?', p instanceof Point);
```

```output
1. objA.whoAmI.call(objB) -> B
2. objA.bound()           -> B
3. new BoundPoint()       -> fresh object | x = 7 | instanceof Point? true
```

Case 3 interesting hai: `new` ne bind ka `this` ignore kiya, par **bind ke pre-filled args (`7`) rakhe**. Aur result `Point` ka instance hai, kyunki bound function `new` ke saath original function ko hi target karta hai.

```mermaid
flowchart TD
    S["Function call hua"] --> AR{"Arrow function hai?"}
    AR -- Haan --> L["Bahar wale scope ka this"]
    AR -- Nahi --> N{"new se call hua?"}
    N -- Haan --> NO["Naya object"]
    N -- Nahi --> E{"bind/call/apply?"}
    E -- Haan --> EX["Diya gaya thisArg"]
    E -- Nahi --> I{"obj.fn() shape?"}
    I -- Haan --> O["obj"]
    I -- Nahi --> D["Strict: undefined, sloppy: globalThis"]
```

::: interview
"JS mein `this` kaise decide hota hai?" ka crisp jawab: "`this` call time pe, call site se decide hota hai, definition se nahi. Chaar rules hain, precedence ke order mein: `new` se call ho toh naya object; `call`/`apply`/`bind` se toh diya gaya object; `obj.fn()` se toh `obj`; plain `fn()` mein strict mode mein `undefined`, sloppy mein global object. Arrow functions ka apna `this` hota hi nahi; woh bahar wale scope ka `this` lexically use karte hain aur koi rule use badal nahi sakta."
:::

## Arrow functions: lexical `this`

Arrow function ka **apna `this` nahi hota**. Woh `this` ko ek normal variable ki tarah dekhta hai: jahan arrow **likha** gaya, us scope ka `this`. Isliye call site, `call`/`apply`/`bind`, kuch bhi use nahi badalta.

```js run
'use strict';

const timer = {
  label: 'timer',
  startClassic() {
    return [1, 2].map(function (n) {
      return this ? this.label + n : 'undefined this';  // own this: plain call -> undefined
    });
  },
  startArrow() {
    return [1, 2].map(n => this.label + n);             // borrows startArrow's this
  },
};

console.log(timer.startClassic());
console.log(timer.startArrow());

const arrow = () => this;                                // top-level this of this file
console.log('arrow.call({x: 1}) ->', arrow.call({ x: 1 }));
console.log('bound arrow        ->', arrow.bind({ x: 1 })());
```

```output
[ 'undefined this', 'undefined this' ]
[ 'timer1', 'timer2' ]
arrow.call({x: 1}) -> {}
bound arrow        -> {}
```

Arrow ke top-level `this` Node CommonJS mein `module.exports` (`{}`) hai; `call` aur `bind` ka `{ x: 1 }` chupchaap ignore hua. Arguments zaroor pass hote hain, bas `this` wala part ignore hota hai.

### Arrow ke paas aur kya nahi hai

| | Normal `function` | Arrow `=>` |
|---|---|---|
| Apna `this` | Haan, call site se | Nahi, lexical |
| Apna `arguments` | Haan | Nahi (bahar wale function ka dikhta hai) |
| `new` kar sakte ho? | Haan | Nahi: `TypeError: x is not a constructor` |
| `prototype` property | Haan | Nahi |
| `super`, `new.target` | Apne | Lexical (bahar wale ke) |
| `call`/`bind` `this` badal sakte hain? | Haan | Nahi |

```js run
function outer() {
  const inner = () => arguments.length;     // sees outer's arguments
  return inner('x');
}
console.log('inner sees arguments.length =', outer(1, 2, 3));

const Make = () => ({});
console.log('prototype:', Make.prototype);
try {
  new Make();
} catch (e) {
  console.log(e.constructor.name + ': ' + e.message);
}
```

```output
inner sees arguments.length = 3
prototype: undefined
TypeError: Make is not a constructor
```

`inner('x')` ko ek argument mila, par `arguments.length` 3 aaya, kyunki arrow ne `outer` ka `arguments` dekha. Arrow mein apne args chahiye toh rest params `(...args)` likho.

### Pitfall: object literal mein arrow method

Ye galti har team mein ek baar hoti hai:

```js run
const profile = {
  name: 'Asha',
  greetArrow: () => 'Hi ' + (this && this.name),   // this = outer scope, NOT profile
  greetMethod() {
    return 'Hi ' + this.name;
  },
};

console.log(profile.greetArrow());
console.log(profile.greetMethod());
```

```output
Hi undefined
Hi Asha
```

Object literal `{ ... }` **scope nahi banata**. Arrow `profile` ke andar likha hai, par uska lexical `this` woh hai jo object literal ke bahar hai: yahan Node module ka `module.exports` (`{}`, jispe `name` nahi), browser classic script mein `window` (aur `window.name` ek real property hai jo aksar `""` hoti hai, toh "Hi " print hota, koi error bhi nahi). Rule: **object ke methods shorthand `greet() {}` se likho, arrow se nahi.** Arrow tab use karo jab tumhe bahar wala `this` chahiye, jaise method ke andar callbacks mein.

## Nested functions mein `this`

Method ke andar ek normal function banaya, toh woh normal function **apna `this`** laata hai, method ka nahi. ES2015 se pehle iske teen fixes the; aaj arrow sabse saaf hai.

```js run
'use strict';

const report = {
  title: 'Sales',
  rows: ['north', 'south'],

  broken() {
    return this.rows.map(function (r) {
      return (this ? this.title : 'undefined') + '/' + r;   // inner function: plain call
    });
  },
  withSelf() {
    const self = this;                                      // pre-ES2015 pattern
    return this.rows.map(function (r) { return self.title + '/' + r; });
  },
  withBind() {
    return this.rows.map(function (r) { return this.title + '/' + r; }.bind(this));
  },
  withArrow() {
    return this.rows.map(r => this.title + '/' + r);        // modern fix
  },
};

console.log('broken   ', report.broken());
console.log('withSelf ', report.withSelf());
console.log('withBind ', report.withBind());
console.log('withArrow', report.withArrow());
```

```output
broken    [ 'undefined/north', 'undefined/south' ]
withSelf  [ 'Sales/north', 'Sales/south' ]
withBind  [ 'Sales/north', 'Sales/south' ]
withArrow [ 'Sales/north', 'Sales/south' ]
```

`self`/`that` wala pattern purane codebases (jQuery era) mein bahut milega. Ye asal mein closure hai: `this` ko ek normal variable mein copy kiya, aur closures normal variables ko yaad rakhte hain. Arrow function bhi engine ke andar yahi karta hai.

## Classes aur `this`

Class syntax ke saath do baatein yaad rakho:

1. **Class body hamesha strict mode hai.** Isliye nikala hua method plain call pe `this = undefined` paata hai aur `this.x` pe `TypeError` aata hai (sloppy mode wala silent global leak yahan nahi hota).
2. Class methods **prototype pe** hote hain, instance pe nahi; `this` phir bhi call site se aata hai.

```js run
class Button {
  constructor(label) {
    this.label = label;
    this.clicks = 0;
  }
  onClick() {
    this.clicks++;
    return this.label + ' clicked ' + this.clicks + 'x';
  }
}

const save = new Button('Save');
console.log(save.onClick());

// Simulate a UI library that stores the handler and calls it later
function registerHandler(handler) {
  return () => handler();               // plain call, like an event system would do
}

const fire = registerHandler(save.onClick);
try {
  fire();
} catch (e) {
  console.log(e.constructor.name + ': ' + e.message);
}
```

```output
Save clicked 1x
TypeError: Cannot read properties of undefined (reading 'clicks')
```

Error message `reading 'clicks'` hai, kyunki `this` `undefined` tha aur pehli property access `this.clicks` thi. React class components ke zamane mein `this.handleClick = this.handleClick.bind(this)` constructor mein isi wajah se likha jaata tha.

### Teen fixes aur unka trade-off

```js run
class Proto {
  constructor(name) { this.name = name; }
  handle() { return this.name; }                  // on Proto.prototype, shared
}

class BindInCtor {
  constructor(name) {
    this.name = name;
    this.handle = this.handle.bind(this);         // own property per instance
  }
  handle() { return this.name; }
}

class ArrowField {
  name;
  constructor(name) { this.name = name; }
  handle = () => this.name;                       // class field: own arrow per instance
}

for (const C of [Proto, BindInCtor, ArrowField]) {
  const a = new C('a');
  const b = new C('b');
  const detached = a.handle;
  let result;
  try { result = detached(); } catch (e) { result = e.constructor.name; }
  console.log(
    C.name.padEnd(10),
    '| detached call:', String(result).padEnd(9),
    '| own property?', String(Object.hasOwn(a, 'handle')).padEnd(5),
    '| shared between instances?', a.handle === b.handle,
  );
}
```

```output
Proto      | detached call: TypeError | own property? false | shared between instances? true
BindInCtor | detached call: a         | own property? true  | shared between instances? false
ArrowField | detached call: a         | own property? true  | shared between instances? false
```

| Approach | Detached call safe? | Memory | Subclass `super.handle()` / prototype pe mock | Note |
|---|---|---|---|---|
| Prototype method | Nahi | Ek function, saare instances share | Haan | Default choice; call site pe wrapper arrow do |
| `bind` in constructor | Haan | Har instance pe ek extra bound function (prototype wala bhi rehta hai) | Haan, prototype method abhi bhi hai | Purana React pattern |
| Class-field arrow | Haan | Har instance pe ek naya function | **Nahi**: woh prototype pe hai hi nahi | Callback-heavy UI code mein convenient |

Memory wala point practical hai: 10,000 instances ka matlab class-field arrow mein 10,000 alag function objects, prototype method mein ek. UI components (kuch dozen instances) ke liye ye farak negligible hai, par ek data model class (lakhon rows) mein arrow fields mat lagao.

Ek aur subtle baat: class-field arrow prototype pe nahi hai, toh subclass usse `super.handle()` se call nahi kar sakta, aur tests mein `jest.spyOn(Proto.prototype, 'handle')` jaise prototype spies usse pakad nahi paate. Fields instance bante hi set hote hain: base class mein constructor body chalne se pehle, derived class mein `super()` return hote hi. Inheritance ki detail [prototypes chapter](#/topic/js-04) mein.

::: note
`static` methods mein `this` class khud hoti hai (agar `ClassName.method()` se call ho). Subclass se `Child.create()` call karo toh `this` `Child` hai, isliye `return new this()` wala factory pattern subclasses ke saath sahi kaam karta hai.
:::

```js run
class Model {
  static create() {
    return new this();          // `this` is whichever class the call went through
  }
}
class User extends Model {}

console.log(Model.create().constructor.name);
console.log(User.create().constructor.name);
```

```output
Model
User
```

## Fluent APIs: `return this`

Method chaining (`builder.setA().setB().build()`) bas implicit binding ka use hai: har method `this` return karta hai, toh agla `.method()` usi object pe chalta hai. Java ke Builder pattern jaisa hi ([LLD builder](#/topic/lld-06)).

```js run
class QueryBuilder {
  #parts = [];                       // private field (see the prototypes chapter)
  select(cols) { this.#parts.push('SELECT ' + cols); return this; }
  from(table) { this.#parts.push('FROM ' + table); return this; }
  where(cond) { this.#parts.push('WHERE ' + cond); return this; }
  build() { return this.#parts.join(' '); }
}

console.log(new QueryBuilder().select('id, name').from('users').where('active = 1').build());
```

```output
SELECT id, name FROM users WHERE active = 1
```

Agar kisi method mein `return this` bhool gaye toh agla call `undefined.where` pe `TypeError` deta hai, aur arrow class fields mein `return this` bhi sahi kaam karta hai (lexical `this` = instance).

## DOM event listeners mein `this`

Browser mein `addEventListener` ka handler normal `function` ho toh browser use **`this = event.currentTarget`** (jis element pe listener laga hai) ke saath call karta hai. Arrow handler mein `this` lexical hai. Ye browser-only code hai, isliye yahan run nahi hota:

```js
const list = document.querySelector('#todo-list');

list.addEventListener('click', function (e) {
  console.log(this === e.currentTarget);   // true: the <ul> the listener is on
  console.log(e.target);                   // the actual <li> that was clicked (could be a child)
});

list.addEventListener('click', (e) => {
  console.log(this === e.currentTarget);   // false: arrow uses the outer this
  console.log(e.currentTarget);            // use this instead of `this` inside arrows
});
```

`this`/`currentTarget` aur `target` ka farak event delegation ka base hai ([event delegation chapter](#/topic/js-10)): `currentTarget` woh element jis pe listener laga hai, `target` woh jo asal mein click hua.

Class ke andar listener lagate waqt do galtiyaan common hain:

```js
class Modal {
  constructor(el) {
    this.el = el;
    this.isOpen = false;
    // Bug 1: this.close would run with this = the button element, not the Modal
    // el.querySelector('.close').addEventListener('click', this.close);

    // Fix: keep ONE bound reference so it can be removed later
    this.onClose = this.close.bind(this);
    el.querySelector('.close').addEventListener('click', this.onClose);
  }
  close() {
    this.isOpen = false;
    this.el.hidden = true;
  }
  destroy() {
    // Bug 2: removeEventListener('click', this.close.bind(this)) removes nothing:
    // every bind() returns a new function, so it never matches the one that was added.
    this.el.querySelector('.close').removeEventListener('click', this.onClose);
  }
}
```

Ek kam-jaana tareeka bhi hai: listener ki jagah ek object do jiska `handleEvent` method ho. Browser `obj.handleEvent(e)` call karta hai, toh `this` = woh object, bina bind ke:

```js
const tracker = {
  count: 0,
  handleEvent(e) {
    this.count++;                            // this = tracker
    console.log(e.type, this.count);
  },
};
document.addEventListener('click', tracker);
```

Inline HTML handler `<button onclick="console.log(this)">` mein bhi `this` woh element hota hai. React mein `onClick={this.handle}` DOM listener nahi hai; React synthetic event system handler ko plain call karta hai, isliye class components mein `this` `undefined` aata tha. Function components mein `this` hai hi nahi, toh ye poori problem gayab ho gayi.

## `globalThis`

Har environment mein global object ka naam alag tha: browser main thread mein `window` (aur `self`, `frames`), Web Workers mein `self`, Node mein `global`. Cross-platform library likhni ho toh `typeof window !== 'undefined' ? window : ...` jaisa jugaad likhna padta tha. **ES2020** ne `globalThis` diya: har jagah global object.

```js run
console.log(typeof globalThis);
console.log('globalThis === global (Node)?', globalThis === global);
console.log('typeof window in Node:', typeof window);

globalThis.appVersion = '2.4.0';            // explicit global, visible everywhere
function readVersion() { return appVersion; }
console.log(readVersion());
delete globalThis.appVersion;
```

```output
object
globalThis === global (Node)? true
typeof window in Node: undefined
2.4.0
```

Browser mein `globalThis === window` true hai (technically ek `WindowProxy`, par practically wahi). Default binding sloppy mode mein isi object pe jaati hai. Globals pe kuch likhna generally bad practice hai; modules use karo.

## Quick reference: call site → `this`

| Code | `this` (non-strict function) | `this` (strict function / class method) |
|---|---|---|
| `fn()` | `globalThis` | `undefined` |
| `obj.fn()` / `obj['fn']()` / `(obj.fn)()` | `obj` | `obj` |
| `(0, obj.fn)()` / `(obj.fn = obj.fn)()` / `const f = obj.fn; f()` | `globalThis` | `undefined` |
| `fn.call(x)` / `fn.apply(x)` | `x` (primitive boxed, `null` → global) | `x` as-is |
| `fn.bind(x)()` | `x` | `x` |
| `new Fn()` | Naya object | Naya object |
| `new (fn.bind(x))()` | Naya object (bind ka `x` ignore) | Naya object |
| `arr.map(fn, x)` | `x` | `x` |
| `setTimeout(fn)` | Browser: `window`; Node: `Timeout` object | Browser: `window`; Node: `Timeout` object |
| `el.addEventListener('click', fn)` | `el` (currentTarget) | `el` |
| Arrow `() => this` | Jahan likha, wahan ka `this` | Same |
| `static` method via `Cls.m()` | `Cls` | `Cls` |

::: warn
`setTimeout` wali row mein strict function ka bhi `window`/`Timeout` aata hai, kyunki timer function ko explicitly us object ke saath call karta hai (jaise `call`), plain call nahi. Strict mode sirf **default binding** ko `undefined` banata hai, explicitly diya gaya `this` nahi badalta.
:::

## Interview traps: "kya hoga?"

Pehle khud socho, phir answer padho. Saare outputs Node 22 (CommonJS script) ke hain; jahan browser alag ho, answer mein likha hai.

### Trap 1: method ko variable mein rakha

```js run
const user = {
  name: 'Asha',
  getName() { return this.name; },
};

const getName = user.getName;
console.log(user.getName());
console.log(getName());
```

```output
Asha
undefined
```

**Answer:** pehla `Asha`, doosra `undefined`. `getName` sirf function value hai; plain call → default binding → sloppy mode mein `globalThis`, jis pe `name` nahi hai. Browser classic script mein bhi aksar `""` aata hai, kyunki `window.name` ek built-in property hai (default empty string). Strict mode / class hota toh `TypeError`.

### Trap 2: arrow method aur normal method

```js run
const counter = {
  count: 10,
  incArrow: () => {
    return typeof this.count;
  },
  incNormal() {
    return ++this.count;
  },
};

console.log(counter.incArrow());
console.log(counter.incNormal());
```

```output
undefined
11
```

**Answer:** `undefined` (typeof) aur `11`. Object literal scope nahi banata, toh arrow ka `this` file ka top-level `this` hai (Node CJS mein `{}`, browser mein `window`). Dono jagah `count` nahi milta.

### Trap 3: setTimeout ke andar `function` vs arrow

```js run
const order = {
  id: 42,
  later() {
    setTimeout(function () {
      console.log('function:', this.id);
    }, 0);
    setTimeout(() => {
      console.log('arrow:', this.id);
    }, 5);
  },
};
order.later();
```

```output
function: undefined
arrow: 42
```

**Answer:** `function: undefined`, phir `arrow: 42`. Normal function ko timer apne `this` (Node: `Timeout`, browser: `window`) ke saath chalata hai. Arrow ne `later` ka `this` (`order`) capture kiya.

### Trap 4: double bind

```js run
function tag() {
  return this.v;
}
const once = tag.bind({ v: 'first' });
const twice = once.bind({ v: 'second' });
console.log(twice());
console.log(twice.call({ v: 'third' }));
```

```output
first
first
```

**Answer:** dono `first`. Bound function ka `this` dobara bind ya `call` se nahi badalta. `twice` andar `once` ko call karta hai, aur `once` hamesha `{ v: 'first' }` use karta hai.

### Trap 5: `new` on a bound function

```js run
function Car(model) {
  this.model = model;
}
const obj = { model: 'none' };
const BoundCar = Car.bind(obj);
const c = new BoundCar('sedan');
console.log(c.model);
console.log(obj.model);
console.log(c instanceof Car);
```

```output
sedan
none
true
```

**Answer:** `sedan`, `none`, `true`. `new` ki precedence `bind` se upar hai: naya object bana, `obj` untouched raha, aur instance `Car` ka hai.

### Trap 6: parentheses aur comma

```js run
const box = {
  label: 'box',
  read() { return this === box ? 'box' : 'lost'; },
};

console.log((box.read)());
console.log((0, box.read)());
console.log((box.read = box.read)());
console.log((box.read || null)());
```

```output
box
lost
lost
lost
```

**Answer:** `box`, `lost`, `lost`, `lost`. Sirf grouping parentheses `(box.read)` reference ko waise hi rehne dete hain. Comma operator, assignment aur `||` ek **value** return karte hain (sirf function), toh object ka link toot jaata hai. Bundlers (Babel/TypeScript output) jaan-boojh ke `(0, obj.fn)()` likhte hain jab unhe `this` nahi chahiye.

### Trap 7: `arguments[0]()` aur `length`

```js run
globalThis.length = 10;

function fn() {
  console.log(this.length);
}

const holder = {
  length: 5,
  method(callback) {
    callback();
    arguments[0]();
  },
};

holder.method(fn, 1);
delete globalThis.length;
```

```output
10
2
```

**Answer:** `10`, phir `2`. Pehla `callback()` plain call hai → `this` = global object, jis pe humne `length = 10` rakha. Doosra `arguments[0]()` asal mein `arguments.0()` hai: function `arguments` object ke through call hua, toh `this` = `arguments`, aur `arguments.length` = 2 (`fn` aur `1`). `holder.length` (5) kabhi print nahi hota, kyunki `fn` kabhi `holder.fn()` shape mein call hi nahi hua. Is puzzle ka popular version top level pe `var length = 10` se shuru hota hai aur browser ko maan ke chalta hai; humne `globalThis.length` explicitly set kiya, kyunki Node CommonJS mein top-level `var` global property nahi banta. Interview mein ye farak bol do, bonus points milte hain.

### Trap 8: class method as callback

```js run
class Logger {
  prefix = '[app]';
  log(msg) {
    return this.prefix + ' ' + msg;
  }
}

const logger = new Logger();
try {
  console.log(['a', 'b'].map(logger.log));
} catch (e) {
  console.log(e.constructor.name + ': ' + e.message);
}
console.log(['a', 'b'].map(logger.log, logger));
```

```output
TypeError: Cannot read properties of undefined (reading 'prefix')
[ '[app] a', '[app] b' ]
```

**Answer:** pehla `TypeError` (class body strict hai, `map` callback ko `this = undefined` ke saath chalata hai), doosra `[ '[app] a', '[app] b' ]` kyunki `map` ka `thisArg` diya.

### Trap 9: `call` se arrow ka `this`

```js run
const team = {
  name: 'core',
  getNamer() {
    return () => this.name;
  },
};

const namer = team.getNamer();
console.log(namer());
console.log(namer.call({ name: 'other' }));

const detached = team.getNamer;
const namer2 = detached.call({ name: 'payments' });
console.log(namer2());
```

```output
core
core
payments
```

**Answer:** `core`, `core`, `payments`. Arrow ka `this` us waqt fix hua jab `getNamer` chala tha, aur `call` use nahi badal sakta. Teesre case mein `getNamer` khud `call({ name: 'payments' })` se chala, toh usne jo arrow banaya uska lexical `this` `payments` wala object hai. Arrow ka `this` "outer function ki call" pe depend karta hai, arrow ki call pe nahi.

### Trap 10: nested object ka method

```js run
const company = {
  name: 'Acme',
  dept: {
    name: 'Platform',
    getName() {
      return this.name;
    },
  },
};

console.log(company.dept.getName());
const fn = company.dept.getName;
console.log(String(fn()));
console.log(company.dept.getName.call(company));
```

```output
Platform
undefined
Acme
```

**Answer:** `Platform`, `undefined`, `Acme`. Chain mein sirf **last dot ka left side** `this` banta hai, yaani `company.dept`, `company` nahi.

::: card
@q JavaScript mein `this` kaise decide hota hai, aur Java se kya farak hai?
@a JS mein `this` call time pe call site se decide hota hai, function kahaan likha hai usse nahi. Ek hi function alag calls mein alag `this` dekh sakta hai. Java mein `this` hamesha current instance hai, class se compile time pe tied. Java ka `obj::method` receiver saath le jaata hai; JS mein `obj.method` nikaalo toh sirf function aata hai, object nahi.
:::

::: card
@q `this` ke 4 binding rules aur unki precedence?
@a Precedence order: (1) `new Fn()` → naya object; (2) explicit: `call`/`apply`/`bind` → diya gaya thisArg; (3) implicit: `obj.fn()` → `obj`; (4) default: plain `fn()` → strict mein `undefined`, sloppy mein `globalThis`. Arrow functions in rules se bahar hain: lexical `this`.
:::

::: card
@q Default binding strict aur sloppy mode mein kaise alag hai?
@a Plain `fn()` call pe sloppy mode mein `this` global object (`window`/`global`) hota hai, strict mein `undefined`. Sloppy mein `this.x = ...` chupchaap global variable bana deta hai (jaise constructor bina `new` ke call karna); strict mein TypeError aata hai. ES modules aur class bodies hamesha strict hain.
:::

::: card
@q Top-level `this` kya hota hai?
@a Environment pe depend karta hai. Browser classic script: `window`. Koi bhi ES module (browser ya Node): `undefined`. Node CommonJS file: `module.exports` (shuru mein `{}`), kyunki file ek wrapper function mein chalti hai. Isiliye Node CJS mein top-level `var` bhi global property nahi banta, browser classic script mein banta hai.
:::

::: card
@q Method ka `this` kin tareekon se kho jaata hai?
@a Jab bhi function object se alag hoke plain call ho: variable mein assign (`const f = obj.m`), destructuring (`const { m } = obj`), callback ke roop mein pass karna (`run(obj.m)`, `arr.map(obj.m)`, `setTimeout(obj.m)`), event listener, aur `(0, obj.m)()` / `(obj.m = obj.m)()` jaise expressions. Sirf `(obj.m)()` safe hai, kyunki grouping parentheses reference nahi todte.
:::

::: card
@q Lost `this` ke fixes kya hain?
@a (1) Call site pe wrapper arrow: `() => obj.m()`. (2) `obj.m.bind(obj)`. (3) Array methods ka `thisArg`: `arr.map(obj.m, obj)`. (4) Classes mein class-field arrow (`m = () => {...}`) ya constructor mein `this.m = this.m.bind(this)`. Listener baad mein remove karna ho toh bound function ka ek reference store karo.
:::

::: card
@q `call`, `apply` aur `bind` mein farak?
@a Teeno `this` explicitly set karte hain. `call(thisArg, a, b)` args ek-ek karke leta hai aur turant chalata hai. `apply(thisArg, [a, b])` args array mein leta hai, turant chalata hai. `bind(thisArg, a)` chalata nahi, naya bound function return karta hai jisme `this` aur diye gaye args fixed hain (partial application). Trick: Call = Comma, Apply = Array.
:::

::: card
@q Method borrowing kya hai? Example do.
@a Ek type ka method doosre "similar" object pe `call`/`apply` se chalana. `Array.prototype.slice.call(arguments)` se array-like `arguments` ko real array banana, `Array.prototype.map.call('abc', fn)` string pe map, aur `Object.prototype.toString.call(v)` se reliable type tag (`[object Array]`, `[object Null]`). Aaj `Array.from`/rest params better hain, par concept interview mein poochha jaata hai.
:::

::: card
@q `Math.max.apply(null, arr)` kyun likha jaata tha aur iski limit kya hai?
@a ES2015 spread se pehle array ko argument list banane ka tareeka `apply` hi tha; `this` ki zaroorat nahi thi toh `null`. Aaj `Math.max(...arr)` same hai. Dono har element ko alag argument bana ke stack pe daalte hain, toh bahut bade arrays (lakhon elements) pe `RangeError: Maximum call stack size exceeded`. Wahan `reduce` ya loop use karo.
:::

::: card
@q Bound function ko dobara bind karo toh kya hota hai?
@a `this` nahi badalta: pehla bind jeetta hai, kyunki naya bound function andar purane bound function ko call karta hai jo apna fixed `this` use karta hai. `call`/`apply` bhi bound `this` override nahi kar sakte. Arguments zaroor jud jaate hain (pehle bind ke, phir doosre ke, phir call ke). Sirf `new` bound `this` ko ignore karta hai.
:::

::: card
@q `new` ko bound function pe call karo toh kya hota hai?
@a `new` ki precedence `bind` se zyada hai: bind ka `this` ignore hota hai aur naya object banta hai, par bind ke pre-filled arguments use hote hain. Result original function ka instance hota hai (`instanceof` original ke against true). Bound function ka apna `prototype` nahi hota. `bind` polyfill mein ye case handle karna tricky part hai.
:::

::: card
@q Bound function ka `name` aur `length` kya hota hai?
@a `name` = `"bound " + original name` (double bind pe `"bound bound f"`). `length` = original ki `length` minus fixed args, minimum 0. Har `bind` call ek naya function object deta hai, toh `f.bind(x) === f.bind(x)` false hai.
:::

::: card
@q Arrow functions aur `this`: kya rules hain?
@a Arrow ka apna `this` nahi hota; woh jahan likha gaya us scope ka `this` lexically use karta hai, jaise ek normal variable. Call site, `call`/`apply`/`bind`, kuch bhi use nahi badal sakta. Arrow ke paas apna `arguments`, `prototype`, `super`, `new.target` bhi nahi, aur `new` karne pe `TypeError: x is not a constructor`.
:::

::: card
@q Object literal mein method arrow se likhna kyun galat hai?
@a Object literal scope nahi banata, toh arrow ka `this` object nahi balki bahar wala `this` hai (browser classic script mein `window`, ES module mein `undefined`, Node CJS mein `module.exports`). `this.name` galat ya undefined milega. Object methods shorthand `greet() {}` se likho; arrows method ke andar callbacks ke liye rakho jahan bahar wala `this` chahiye.
:::

::: card
@q Class method ko callback banao toh `TypeError` kyun aata hai?
@a Class body hamesha strict mode hai. `arr.map(obj.method)` ya `onClick={this.method}` function ko plain call karta hai, toh default binding se `this = undefined`, aur `this.x` pe `TypeError: Cannot read properties of undefined`. Fix: wrapper arrow, `bind` in constructor, class-field arrow, ya `thisArg`.
:::

::: card
@q Class-field arrow vs constructor `bind` vs prototype method: trade-off?
@a Prototype method: ek function sab instances share karte hain, sabse kam memory, par detach karne pe `this` khota hai. Constructor `bind`: har instance pe ek extra bound function, detach safe, prototype method bhi bacha rehta hai. Class-field arrow: har instance pe naya function, detach safe, par prototype pe nahi hai, toh subclass `super.m()` nahi kar sakta aur prototype spies (mocks) use nahi pakadte. Bahut saare instances (data models) mein arrow fields avoid karo.
:::

::: card
@q DOM event listener mein `this` kya hota hai?
@a Normal `function` handler mein browser `this = event.currentTarget` set karta hai: woh element jis pe listener laga hai (`event.target` woh element hai jo asal mein click hua, child bhi ho sakta hai). Arrow handler mein `this` lexical hai, toh `e.currentTarget` use karo. Object with `handleEvent` method bhi listener ban sakta hai, tab `this` woh object hai.
:::

::: card
@q `removeEventListener(type, this.fn.bind(this))` kaam kyun nahi karta?
@a Har `bind` naya function object banata hai. `removeEventListener` same function reference se match karta hai, aur ye naya bound function kabhi add hi nahi hua tha, toh kuch remove nahi hota aur listener leak hota hai. Fix: bound function ek baar banao (`this.onClick = this.fn.bind(this)`), wahi add aur remove karo; ya class-field arrow; ya `AbortController` ka `signal`.
:::

::: card
@q `globalThis` kya hai aur kyun aaya?
@a ES2020 ka standard naam har environment ke global object ke liye: browser mein `window`, workers mein `self`, Node mein `global`. Pehle cross-platform code ko `typeof window !== 'undefined' ? ...` jaise checks likhne padte the. Sloppy mode ki default binding isi object pe jaati hai.
:::

::: card
@q Strict mode mein `fn.call(5)` aur `fn.call(null)` pe `this` kya hota hai?
@a Strict: jo diya wahi milta hai, `5` (primitive) aur `null`. Sloppy: primitive box ho jaata hai (`Number {5}`, `typeof` = `'object'`), aur `null`/`undefined` ki jagah `globalThis` aa jaata hai.
:::

::: quiz
@q Ye code (sloppy mode) kya print karega?
```js
const obj = { x: 1, getX() { return this.x; } };
const f = obj.getX;
console.log(f());
```
@options
- `1`
- `undefined`
- TypeError
- `null`
@answer 2
@explain `f` sirf function value hai. Plain call pe default binding: sloppy mode mein `this` global object, jispe `x` nahi, toh `undefined`. Strict mode ya class mein `this` `undefined` hota aur TypeError aata.
:::

::: quiz
@q `this` binding rules ki sahi precedence (highest pehle) kaunsi hai?
@options
- implicit > explicit > new > default
- new > explicit (bind) > implicit > default
- explicit > new > implicit > default
- default > implicit > explicit > new
@answer 2
@explain `new` bound function ka `this` bhi ignore kar deta hai; bind/call implicit `obj.fn()` ko override karte hain; aur default binding tabhi lagti hai jab koi aur rule na lage.
:::

::: quiz
@q `const g = f.bind({ v: 1 }).bind({ v: 2 }); g.call({ v: 3 })` ke andar `this.v` kya hoga?
@options
- 1
- 2
- 3
- undefined
@answer 1
@explain Pehla bind jeetta hai. Doosra bind aur `call` dono bound function ka `this` nahi badal sakte; sirf `new` usse ignore kar sakta hai.
:::

::: quiz
@q Object literal mein `greet: () => this.name` likha hai, aur code browser ke ES module mein chal raha hai. `obj.greet()` kya karega?
@options
- `obj.name` return karega
- `window.name` return karega
- TypeError: Cannot read properties of undefined
- `undefined` return karega bina error ke
@answer 3
@explain Arrow ka `this` lexical hai aur object literal scope nahi banata, toh `this` module ka top-level `this` hai, jo ES module mein `undefined` hai. `undefined.name` pe TypeError. Classic script mein `this` `window` hota.
:::

::: quiz
@q `fn.apply(ctx, [1, 2])` ke barabar kya hai?
@options
- `fn.bind(ctx, [1, 2])`
- `fn.call(ctx, [1, 2])`
- `fn.call(ctx, 1, 2)`
- `fn.bind(ctx)([1, 2])`
@answer 3
@explain `apply` args array ko spread karke deta hai, `call` ek-ek karke leta hai. `call(ctx, [1, 2])` function ko ek hi argument (array) dega. `bind` turant chalata hi nahi.
:::

::: quiz
@q `function Car(m) { this.m = m } const B = Car.bind({ m: 'x' }); const c = new B('y');` ke baad `c.m` aur `c instanceof Car` kya honge?
@options
- `'x'`, `false`
- `'y'`, `true`
- `'y'`, `false`
- TypeError: bound functions cannot be constructors
@answer 2
@explain `new` bound `this` ko ignore karke naya object banata hai, toh `c.m = 'y'`. Bound function `new` ke saath original `Car` ko target karta hai, isliye instance `Car` ka hai.
:::

::: quiz
@q Class `Logger` ka method `log()` `this.prefix` use karta hai. `['a'].map(logger.log)` kya karega?
@options
- `['[app] a']` return karega
- `[undefined]` return karega
- TypeError, kyunki class body strict hai aur `this` `undefined` hai
- `map` automatically `this` = `logger` set kar dega
@answer 3
@explain `map` callback ko plain call karta hai (ya diye gaye `thisArg` ke saath). Class code strict hai, toh `this` `undefined` aur `this.prefix` pe TypeError. Fix: `map(x => logger.log(x))` ya `map(logger.log, logger)`.
:::

::: quiz
@q DOM mein `button.addEventListener('click', function (e) { ... })` ke andar `this` kya hai?
@options
- `window`
- `undefined`
- `e.currentTarget`, yaani `button`
- `e.target`, hamesha
@answer 3
@explain Normal function handler ko browser `this = currentTarget` (jis element pe listener laga) ke saath call karta hai. `e.target` click hua element hai, jo child bhi ho sakta hai. Arrow handler hota toh `this` lexical hota.
:::

::: quiz
@q Class component ke constructor mein `this.onClick = this.onClick.bind(this)` likhne ka kya matlab hai?
@options
- Prototype ka method delete ho jaata hai
- Instance pe ek own property banti hai jo bound function hai, toh detach karke call karne pe bhi `this` instance rehta hai
- Saare instances ek hi bound function share karte hain
- Ye sirf performance ke liye hai, behaviour nahi badalta
@answer 2
@explain `this.onClick` (prototype se mila) ko bind karke instance pe own property bana di jo prototype wale ko shadow karti hai. Har instance ka alag bound function hai; prototype method bhi wahin rehta hai.
:::

::: quiz
@q `(0, obj.method)()` mein `this` kya hoga (sloppy mode)?
@options
- `obj`
- `0`
- `globalThis`
- `undefined`, hamesha
@answer 3
@explain Comma operator last value (sirf function) return karta hai, object reference nahi. Toh ye plain call hai: sloppy mein `globalThis`, strict mein `undefined`. `(obj.method)()` hota toh `this` `obj` rehta.
:::
