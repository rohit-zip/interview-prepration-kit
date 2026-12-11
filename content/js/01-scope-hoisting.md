# Scope, hoisting & TDZ

JS tum roz likhte ho, par interview mein jab `console.log(x); var x = 5;` ya `let a = a + 1` dikhate hain, toh "pata nahi kyun aisa hota hai" wala jawab SDE-2 pe nahi chalta. Interviewer spec-level "why" sunna chahta hai: engine code chalane se **pehle** kya set up karta hai, `var` aur `let` ka farak sirf "block scope" nahi balki TDZ bhi hai, aur browser ka global object Node se alag kyun behave karta hai. Is chapter mein: execution context (creation vs execution phase), scope ke chaar types, lexical scope aur scope chain, `var`/`let`/`const` ki poori comparison, kya-kya hoist hota hai aur kaise, function-vs-var naam ka takraav, TDZ detail mein, shadowing aur illegal shadowing, `const` ke saath objects aur `Object.freeze`, strict mode, IIFE ka itihaas, block ke andar function declaration ka quirk, `globalThis`, aur end mein 9 "kya hoga?" traps. Saare `js run` examples Node 22 pe chalaye gaye hain; jahan browser alag behave karta hai, wahan alag se bataya hai.

## Execution context: code chalne se pehle kya hota hai

Java mein compiler pehle poori class padh leta hai, isliye method neeche likha ho toh bhi call ho jaata hai. JS engine bhi code ko line-by-line "seedha" nahi chalata. Jab bhi koi code unit chalne wala hota hai (poori script, ek module, ya ek function call), engine ek **execution context** banata hai. Teen tarah ke:

- **Global execution context**: script shuru hote hi ek baar.
- **Function execution context**: har function **call** pe naya (definition pe nahi). Recursion mein 10 calls = 10 alag contexts.
- **Eval context**: `eval()` ke andar ka code. Practically ignore karo.

Ye contexts ek **call stack** pe push/pop hote hain, bilkul Java ke stack frames jaise. Har context ke andar spec ke hisaab se kuch components hote hain, jinme interview ke liye ye kaafi hain:

| Component | Kya hai |
|---|---|
| **LexicalEnvironment** | Is context ke `let`/`const`/`class` ki bindings + **outer** environment ka reference |
| **VariableEnvironment** | `var` aur top-level function declarations ki bindings. Ye poore function mein same rehta hai, jabki har `{ }` block ke liye LexicalEnvironment naya banta hai |
| **`this` binding** | Function Environment Record mein rakha jaata hai ([this chapter](#/topic/js-03) mein detail) |

Har **Environment Record** basically ek map hai: naam → value, plus ek pointer "agar mere paas nahi mila toh is outer environment mein dhundo". Yahi pointer-chain aage **scope chain** banti hai.

### Do phases: creation aur execution

Context banne ke baad do phase hote hain. Spec isse "creation phase" nahi bolta (woh popular naam hai), spec mein ye kaam `GlobalDeclarationInstantiation` aur `FunctionDeclarationInstantiation` naam ke steps karte hain. Par mental model ye hai:

**1. Creation phase (memory setup)**: engine poore code ko scan karke saare declarations pehle register karta hai:

- `var` naam → binding bana ke **`undefined`** se initialise.
- **Function declaration** → binding bana ke **poora function object** daal diya. Isliye function declaration ko upar se call kar sakte ho.
- `let`, `const`, `class` → binding **ban jaati hai par uninitialised** rehti hai. Isko access karna = `ReferenceError`. Yahi **TDZ** hai.
- Function context mein: parameters bind hote hain, `arguments` object banta hai (arrow functions mein nahi), `this` decide hota hai.

**2. Execution phase**: ab code upar se neeche chalta hai. Assignments (`x = 5`) hote hain, `let x = 5` wali line pe pahunchte hi `x` initialise hota hai aur TDZ khatam.

```js run
function demo() {
  // At this point the creation phase has already run for demo's context.
  console.log('a =', a);               // var: binding exists, value undefined
  console.log('greet() =', greet());   // function declaration: fully ready
  try {
    console.log(b);                    // let: binding exists but uninitialised (TDZ)
  } catch (e) {
    console.log(e.constructor.name + ': ' + e.message);
  }

  var a = 10;
  let b = 20;
  function greet() { return 'hello'; }

  console.log('after the lines ran:', a, b);
}
demo();
```

```output
a = undefined
greet() = hello
ReferenceError: Cannot access 'b' before initialization
after the lines ran: 10 20
```

Teeno lines `console.log` se **pehle** likhi declarations ke baare mein jaanti hain: `a` hai par `undefined`, `greet` poora ready hai, aur `b` "hai, par abhi chhoona mana hai". Agar `b` ka binding bana hi na hota toh error "b is not defined" hota; yahan message "Cannot access 'b' before initialization" hai. Ye farak yaad rakho, aage TDZ mein kaam aayega.

::: interview
"Hoisting kya hai?" ka SDE-2 level jawab: "Code physically upar move nahi hota. Execution context ke creation phase mein engine saare declarations pehle register kar leta hai: `var` ko `undefined` se, function declarations ko poore function object se, aur `let`/`const`/`class` ko uninitialised state mein (TDZ). Isliye `var` aur functions declaration se pehle accessible lagte hain, aur `let`/`const` hoisted hote hue bhi `ReferenceError` dete hain."
:::

## Scope ke types: global, function, block, module

**Scope** = code ka woh region jahan ek naam (binding) visible hai. JS mein chaar levels:

| Scope | Kaun banata hai | Kaun se declarations isme rehte hain |
|---|---|---|
| **Global** | Script ka top level | Top-level `var`, `let`, `const`, `function`, `class` |
| **Function** | Har function call | Parameters, `var`, aur baaki sab jo function body mein top-level pe hai |
| **Block** | `{ }`: `if`, `for`, `while`, `try/catch`, ya plain block | Sirf `let`, `const`, `class` (aur strict mode mein function declarations). **`var` block ko ignore karta hai** |
| **Module** | ES module file (`import`/`export`) | Module ke top-level declarations; ye global nahi bante |

```js run
function scopes() {
  var fnScoped = 'var lives in the whole function';
  if (true) {
    var leaks = 'var ignores the if-block';
    let blockOnly = 'let stays inside the block';
    const alsoBlock = 'const too';
    console.log('inside block :', blockOnly, '|', alsoBlock);
  }
  console.log('outside block:', leaks);
  console.log('typeof blockOnly outside:', typeof blockOnly);
  console.log(fnScoped);
}
scopes();
try {
  console.log(fnScoped);
} catch (e) {
  console.log(e.constructor.name + ': ' + e.message);
}
```

```output
inside block : let stays inside the block | const too
outside block: var ignores the if-block
typeof blockOnly outside: undefined
var lives in the whole function
ReferenceError: fnScoped is not defined
```

`var leaks` block ke bahar bhi mila kyunki `var` sirf function boundary maanta hai. `typeof blockOnly` bahar `"undefined"` aaya kyunki wahan koi binding hai hi nahi (undeclared naam pe `typeof` error nahi deta; TDZ mein deta hai, aage dekhenge). Aur `fnScoped` function ke bahar `ReferenceError`.

Java se compare karo toh Java mein har variable block-scoped hai, aur `let`/`const` exactly wahi behaviour wapas laate hain. `var` hi odd one out hai.

### Module scope

ES module (`.mjs`, ya `<script type="module">`, ya Next.js ki har file jo bundler module ki tarah treat karta hai) ka apna scope hota hai. Top-level declarations bahar leak nahi hote, module automatically **strict mode** mein hota hai, aur top-level `this` `undefined` hota hai:

```js run module
var counter = 1;           // module-scoped, not global, even with var
const secret = 'abc';
console.log('top-level this:', this);
console.log('globalThis.counter:', globalThis.counter);
console.log('strict mode?', (function () { return this === undefined; })());
export {};
```

```output
top-level this: undefined
globalThis.counter: undefined
strict mode? true
```

Last line ek trick hai: plain function call mein `this` sloppy mode mein `globalThis` hota aur strict mode mein `undefined` ([this chapter](#/topic/js-03)). `true` aaya, matlab module strict hai.

## Lexical scope aur scope chain

JS **lexically scoped** hai: koi function kaunse variables dekh sakta hai, ye is baat se decide hota hai ki function **code mein kahan likha hai**, is se nahi ki **kahan se call hua**. Har function banate waqt engine us function mein uske surrounding environment ka reference save kar leta hai (spec mein internal slot `[[Environment]]`). Call hone pe naya environment banta hai jiska outer = woh saved reference.

```js run
const label = 'global';

function printLabel() {
  console.log('printLabel sees:', label);   // looks up where printLabel was WRITTEN
}

function caller() {
  const label = 'caller';                    // a different binding, invisible to printLabel
  printLabel();
}

caller();

function outer() {
  const a = 'outer-a';
  function middle() {
    const b = 'middle-b';
    function inner() {
      const c = 'inner-c';
      console.log(a, b, c, label);           // inner -> middle -> outer -> global
    }
    inner();
  }
  middle();
}
outer();
```

```output
printLabel sees: global
outer-a middle-b inner-c global
```

`printLabel` ne `'global'` print kiya, `'caller'` nahi. Agar JS **dynamic scoping** follow karta (jaise purane Lisp ya bash), toh caller ka `label` dikhta. Ek exception yaad rakho: **`this` dynamic hai** (call site se decide hota hai), baaki saare naam lexical. Isi wajah se arrow functions, jo apna `this` nahi rakhte, `this` ko bhi lexically lete hain.

**Scope chain lookup**: naam milte hi ruk jaao; global tak bhi na mile toh `ReferenceError: x is not defined` (read pe). Sloppy mode mein **assignment** undeclared naam pe error nahi deta, global bana deta hai (strict mode section dekho).

```mermaid
flowchart LR
    I["inner env: c"] -->|outer| M["middle env: b"]
    M -->|outer| O["outer env: a"]
    O -->|outer| G["global env: label, outer"]
    G -->|outer| N["null"]
```

Chain **upar** jaati hai, neeche kabhi nahi: `outer` ko `c` nahi dikhta. Isi retained `[[Environment]]` reference ki wajah se closures kaam karte hain, jo [agla chapter](#/topic/js-02) hai.

::: note
`eval("var x = 1")` sloppy mode mein caller ke scope mein naya `var` daal sakta hai, aur `with (obj) {}` scope chain mein ek object ghusa deta hai. Dono lexical scope ko runtime pe badalte hain, engines ke optimisations todte hain, aur `with` strict mode mein SyntaxError hai. Interview mein bas itna bolna kaafi hai ki "ye do cheezein lexical scoping ko cheat karti hain, isliye avoid".
:::

## `var` vs `let` vs `const`

Ye table interview mein seedha poochhi jaati hai, isko ratt lo:

| | `var` | `let` | `const` |
|---|---|---|---|
| Scope | Function (ya global) | Block | Block |
| Hoisted? | Haan, `undefined` se initialise | Haan, par **uninitialised** | Haan, par **uninitialised** |
| TDZ | Nahi | Haan | Haan |
| Same scope mein redeclare | ✓ allowed (chupchaap) | ✗ SyntaxError | ✗ SyntaxError |
| Reassign | ✓ | ✓ | ✗ TypeError |
| Initializer zaroori? | Nahi | Nahi (`undefined` milta hai) | **Haan**, warna SyntaxError |
| Browser mein top-level pe `window` ki property banta hai? | ✓ | ✗ | ✗ |
| Loop mein har iteration naya binding? | ✗ (ek hi shared) | ✓ ([closures chapter](#/topic/js-02)) | ✓ (`for...of`/`for...in` mein) |

Errors dekh lo, messages interview mein pehchaanne chahiye. SyntaxError parse time pe aata hai, toh poori file hi nahi chalti; demo ke liye `eval` ke andar daala hai taaki catch ho sake:

```js run
function show(code) {
  try {
    eval(code);
    console.log('OK          :', code);
  } catch (e) {
    console.log(e.constructor.name.padEnd(12) + ':', code, '->', e.message);
  }
}

show('var a = 1; var a = 2;');
show('let b = 1; let b = 2;');
show('var c = 1; let c = 2;');
show('const d;');
show('const e = 1; e = 2;');
show('let f; f = 5;');
```

```output
OK          : var a = 1; var a = 2;
SyntaxError : let b = 1; let b = 2; -> Identifier 'b' has already been declared
SyntaxError : var c = 1; let c = 2; -> Identifier 'c' has already been declared
SyntaxError : const d; -> Missing initializer in const declaration
TypeError   : const e = 1; e = 2; -> Assignment to constant variable.
OK          : let f; f = 5;
```

Dhyaan do: `const e = 1; e = 2;` **runtime** `TypeError` hai (parse ho gaya, chalte waqt fail), jabki `const d;` aur double `let` **parse-time** `SyntaxError` hain. Real file mein SyntaxError ka matlab hai ki uski ek bhi line nahi chalegi.

::: tip
Modern code ka default: **`const` by default, `let` jab reassign karna ho, `var` kabhi nahi**. ESLint ke `no-var` aur `prefer-const` rules yahi enforce karte hain. `var` sirf purana code padhne aur interview traps ke liye seekhna hai.
:::

**Java developer ke liye mapping**: `let` ≈ normal Java local variable (block scope, declare se pehle use karna compile error; JS mein ye runtime TDZ error hai). `const` ≈ `final` local: reference fix, object mutable. `var` ka Java mein koi equivalent nahi; Java 10 ka `var` sirf type inference hai, uska scope normal block wala hai, naam same hone se confuse mat hona.

## Hoisting: kya hoist hota hai aur kaise

"Hoisting" sab declarations ka hota hai, farak **initial value** ka hai:

| Declaration | Creation phase mein value | Declaration se pehle use kiya toh |
|---|---|---|
| `var x = 5` | `undefined` | `undefined` milta hai (koi error nahi) |
| `function f() {}` (declaration) | Poora function | Chal jaata hai |
| `var f = function () {}` (expression) | `f` = `undefined` | `f()` → `TypeError: f is not a function` |
| `let f = function () {}` / `const f = () => {}` | Uninitialised | `ReferenceError: Cannot access 'f' before initialization` |
| `class C {}` | Uninitialised | `ReferenceError` (TDZ) |
| `import { x } from './m.js'` | Module linking ke waqt hi bind ho jaata hai | Chal jaata hai (imports bhi "hoist" hote hain; circular imports mein exporter ka `let`/`class` abhi TDZ mein ho sakta hai) |

```js run
function attempt(label, fn) {
  try {
    console.log(label.padEnd(24), '->', fn());
  } catch (e) {
    console.log(label.padEnd(24), '->', e.constructor.name + ': ' + e.message);
  }
}

function hoistingTable() {
  attempt('function declaration', () => declared());
  attempt('var function expression', () => varExpr());
  attempt('let function expression', () => letExpr());
  attempt('const arrow function', () => arrow());
  attempt('class', () => new Widget().name);
  attempt('plain var', () => plain);

  function declared() { return 'declared works'; }
  var varExpr = function () { return 'varExpr works'; };
  let letExpr = function () { return 'letExpr works'; };
  const arrow = () => 'arrow works';
  class Widget { name = 'widget'; }
  var plain = 'plain var';

  console.log('--- after all declarations ran ---');
  attempt('var function expression', () => varExpr());
  attempt('class', () => new Widget().name);
}
hoistingTable();
```

```output
function declaration     -> declared works
var function expression  -> TypeError: varExpr is not a function
let function expression  -> ReferenceError: Cannot access 'letExpr' before initialization
const arrow function     -> ReferenceError: Cannot access 'arrow' before initialization
class                    -> ReferenceError: Cannot access 'Widget' before initialization
plain var                -> undefined
--- after all declarations ran ---
var function expression  -> varExpr works
class                    -> widget
```

Sabse important line: **`var` wala function expression `TypeError` deta hai, `ReferenceError` nahi**. Kyunki `varExpr` naam exist karta hai (value `undefined`), aur `undefined()` call karna type ki galti hai. Interviewer exact error type poochh sakta hai.

### Function vs `var`: same naam ka takraav

Creation phase ka order samjho: pehle function declarations apna function object daalte hain, phir `var` names register hote hain, **par agar naam pehle se hai toh `var` use `undefined` se overwrite nahi karta**. Execution phase mein `var x = 1` ka assignment wala hissa chalta hai aur tab function overwrite hota hai.

```js run
function conflict() {
  console.log('1:', typeof foo);   // creation phase: function wins
  var foo = 1;                     // execution: the assignment overwrites it
  function foo() { return 'fn'; }
  console.log('2:', typeof foo);
}
conflict();

function twoDeclarations() {
  function pick() { return 'first'; }
  function pick() { return 'second'; }   // the later declaration wins
  return pick();
}
console.log('3:', twoDeclarations());

function varWithoutValue() {
  var bar;                         // no initializer: does nothing at runtime
  function bar() {}
  return typeof bar;
}
console.log('4:', varWithoutValue());
```

```output
1: function
2: number
3: second
4: function
```

Rules:

1. Creation phase mein **function declaration > var** (var bina initializer ke function ko chhoota bhi nahi).
2. Do function declarations same naam ki: **last wali jeetti hai**.
3. Execution phase mein jo **assignment** chalta hai, wahi final value hai.

`let`/`const` ke saath ye drama hota hi nahi: `let foo; function foo() {}` same scope mein `SyntaxError: Identifier 'foo' has already been declared` hai.

### Named function expression ka naam

`const fact = function inner(n) {...}` mein `inner` naam **sirf function ke andar** visible hai (recursion aur stack traces ke liye), bahar nahi. Aur andar woh read-only hai:

```js run
const fact = function inner(n) {
  return n <= 1 ? 1 : n * inner(n - 1);    // inner is visible here
};
console.log(fact(5), typeof inner);       // but not outside

const sloppy = function g() {
  g = 42;                                 // sloppy mode: silently ignored
  return typeof g;
};
console.log(sloppy());

const strict = function h() {
  'use strict';
  try {
    h = 42;                               // strict mode: throws
  } catch (e) {
    return e.constructor.name + ': ' + e.message;
  }
};
console.log(strict());
```

```output
120 undefined
function
TypeError: Assignment to constant variable.
```

## Temporal Dead Zone (TDZ) detail mein

**TDZ** = scope ki shuruaat se lekar `let`/`const`/`class` ki declaration line **evaluate hone** tak ka time. Is beech binding exist karta hai par uninitialised hai, toh read, write, `typeof` sab `ReferenceError` dete hain.

Naam mein "temporal" (time) hai, "spatial" (position) nahi. Matlab: ye **kab** chala ye matter karta hai, code mein **kahan** likha hai ye nahi.

```js run
function readValue() {
  return value;               // written ABOVE the declaration...
}

try {
  readValue();                // ...called while value is still in TDZ
} catch (e) {
  console.log('call 1:', e.constructor.name + ': ' + e.message);
}

let value = 42;               // TDZ for value ends here

console.log('call 2:', readValue());   // same function, now fine
```

```output
call 1: ReferenceError: Cannot access 'value' before initialization
call 2: 42
```

`readValue` ka code declaration ke upar likha hai, phir bhi doosri call kaam karti hai kyunki tab tak `let value = 42` chal chuka tha. Isiliye top-level pe `let` config aur neeche helper functions ka pattern safe hai, bas helpers ko initialisation se pehle call mat karo.

### `typeof` bhi TDZ mein throw karta hai

ES2015 se pehle `typeof x === 'undefined'` hamesha safe tha. TDZ ke saath ye guarantee toot gayi:

```js run
console.log('undeclared:', typeof neverDeclared);   // no binding anywhere: "undefined"

{
  try {
    console.log(typeof inTdz);                       // binding exists, uninitialised: throws
  } catch (e) {
    console.log('in TDZ    :', e.constructor.name + ': ' + e.message);
  }
  let inTdz = 'ready';
  console.log('after     :', typeof inTdz);
}
```

```output
undeclared: undefined
in TDZ    : ReferenceError: Cannot access 'inTdz' before initialization
after     : string
```

### Default parameters ki TDZ

Parameters left se right initialise hote hain, aur un sab ka apna scope hota hai. Ek default value sirf apne **pehle** wale parameters ko dekh sakti hai:

```js run
function ok(a = 1, b = a + 1) {
  return [a, b];
}
console.log('ok():', ok());

function broken(a = b, b = 2) {        // a's default reads b while b is in TDZ
  return [a, b];
}
try {
  broken();
} catch (e) {
  console.log('broken():', e.constructor.name + ': ' + e.message);
}
console.log('broken(5):', broken(5));  // default not evaluated, so no TDZ read
```

```output
ok(): [ 1, 2 ]
broken(): ReferenceError: Cannot access 'b' before initialization
broken(5): [ 5, 2 ]
```

`broken(5)` chal gaya kyunki `a` ko value mil gayi, default expression `b` evaluate hi nahi hua. TDZ error sirf tab aata hai jab woh read sach mein **hota** hai.

### Class ki TDZ

Class declarations `let` jaise behave karte hain, function declarations jaise nahi. Java mein class order matter nahi karta, JS mein karta hai:

```js run
try {
  const early = new Engine();          // class is in TDZ here
} catch (e) {
  console.log(e.constructor.name + ': ' + e.message);
}

class Engine {
  start() { return 'vroom'; }
}
console.log(new Engine().start());

try {
  class Car extends Vehicle {}         // the extends clause is evaluated now: Vehicle is in TDZ
  class Vehicle {}
} catch (e) {
  console.log(e.constructor.name + ': ' + e.message);
}
```

```output
ReferenceError: Cannot access 'Engine' before initialization
vroom
ReferenceError: Cannot access 'Vehicle' before initialization
```

Doosra case real codebase mein circular imports pe aata hai: module A ki class module B ki class extend kare, aur B abhi evaluate na hua ho, toh yahi "Cannot access ... before initialization" error milta hai.

### `let x = x` aur shadow wala TDZ

```js run
const price = 100;

function applyTax() {
  try {
    let price = price * 1.18;          // right side reads the NEW inner price, which is in TDZ
    return price;
  } catch (e) {
    return e.constructor.name + ': ' + e.message;
  }
}
console.log(applyTax());

function applyTaxFixed() {
  const priceWithTax = price * 1.18;   // different name, so price resolves to the outer one
  return priceWithTax;
}
console.log(applyTaxFixed());
```

```output
ReferenceError: Cannot access 'price' before initialization
118
```

Ye sabse common real-life TDZ bug hai. `let price = price * 1.18` mein right side ka `price` **naye inner** `price` ko refer karta hai (kyunki block mein woh naam already declared hai), outer wale ko nahi. Aur inner abhi TDZ mein hai. Java mein same code compile error deta ("variable price might not have been initialized" ya shadowing error), JS mein runtime pe phatta hai.

### `switch` ke andar `let`

Poora `switch` ek hi block hai, saare `case` usi ko share karte hain:

```js run
function classify(code) {
  switch (code) {
    case 1:
      let message = 'one';
      return message;
    case 2:
      message = 'two';             // same block, but `let message` never ran: TDZ
      return message;
  }
}
console.log(classify(1));
try {
  classify(2);
} catch (e) {
  console.log(e.constructor.name + ': ' + e.message);
}
```

```output
one
ReferenceError: Cannot access 'message' before initialization
```

Fix: har `case` ko apne braces do, `case 1: { let message = 'one'; return message; }`. Do cases mein same naam ka `let` likha toh `SyntaxError` (same block mein redeclaration) aata hai.

### TDZ hai hi kyun?

1. **Bugs pakadne ke liye**: declaration se pehle use karna lagbhag hamesha galti hai. `var` chupchaap `undefined` deta tha aur bug aage kahin aur phat'ta tha.
2. **`const` ka matlab bachane ke liye**: agar `const` bhi `undefined` se shuru hota, toh ek hi `const` do alag values dikhata (`undefined` phir asli value). TDZ guarantee karta hai ki `const` ki sirf ek hi value kabhi dikhegi.

::: interview
"Kya `let` hoisted hota hai?" Trap question. Sahi jawab: "**Haan**, `let`/`const`/`class` hoisted hote hain: scope shuru hote hi binding ban jaati hai. Par initialise nahi hoti, isliye declaration tak access karna `ReferenceError` deta hai. Proof: agar hoisted na hote toh `let x = 1; { console.log(x); let x = 2; }` outer `x` yaani 1 print karta, par ye `ReferenceError` deta hai, kyunki block ka `x` pehle se register hai aur outer ko shadow kar raha hai."
:::

## Shadowing aur illegal shadowing

**Shadowing**: inner scope mein same naam declare karna, jisse outer wala us scope mein chhup jaata hai. Ye legal hai aur aksar useful bhi (loop ke andar `const item`), bas readability ka dhyaan rakho.

**Illegal shadowing**: jab `var` block se "bahar nikal ke" function scope mein jaata hai aur wahan same naam ka `let`/`const` already hai. `var` block ko maanta hi nahi, toh woh asal mein `let` wale scope mein redeclare kar raha hai:

```js run
function check(code) {
  try {
    eval(code);
    console.log('legal  :', code);
  } catch (e) {
    console.log('ILLEGAL:', code, '->', e.constructor.name + ': ' + e.message);
  }
}

check('var a = 1; { let a = 2; }');          // let shadows var inside the block
check('let b = 1; { let b = 2; }');          // let shadows let
check('let c = 1; { var c = 2; }');          // var escapes the block, clashes with let c
check('function f(x) { var x = 2; }');       // var may redeclare a parameter
check('function g(x) { let x = 2; }');       // let may not
check('function h(x) { { let x = 2; } }');   // a nested block is fine
check('try {} catch (err) { let err = 1; }');// catch param and let in the same block
check('try {} catch (err) { var err = 1; }');// allowed (a legacy exception)
```

```output
legal  : var a = 1; { let a = 2; }
legal  : let b = 1; { let b = 2; }
ILLEGAL: let c = 1; { var c = 2; } -> SyntaxError: Identifier 'c' has already been declared
legal  : function f(x) { var x = 2; }
ILLEGAL: function g(x) { let x = 2; } -> SyntaxError: Identifier 'x' has already been declared
legal  : function h(x) { { let x = 2; } }
ILLEGAL: try {} catch (err) { let err = 1; } -> SyntaxError: Identifier 'err' has already been declared
legal  : try {} catch (err) { var err = 1; }
```

Short rules:

- `let`/`const` same scope mein kisi bhi existing naam (`var`, `let`, parameter, function) ke saath clash karte hain.
- `var` inner block se outer `let` ke saath clash karta hai, kyunki woh asal mein outer scope ka hai.
- Shadowing tab legal hai jab naya declaration **sach mein naye scope** mein ho.
- `catch (err) { var err }` ek purana legacy exception hai jo web compatibility ke liye allowed hai. Use mat karo.

::: warn
Legal shadowing bhi bugs laata hai. `const user = getUser(); if (x) { const user = user.trim(); }` TDZ phenkega (upar wala `let price = price` bug). Naya naam do: `trimmedUser`. ESLint ka `no-shadow` rule ye pakadta hai.
:::

## `const` aur objects: binding vs value

`const` **binding** ko freeze karta hai, **value** ko nahi. `const cart = {...}` ka matlab: `cart` naam hamesha isi object ko point karega. Object ke andar ki properties badal sakti ho. Java ka `final List<String> list` bilkul yahi hai.

```js run
const cart = { items: ['pen'], total: 10 };
cart.items.push('book');        // mutating the object: fine
cart.total = 60;                // changing a property: fine
console.log(cart);

try {
  cart = { items: [] };         // rebinding the name: not allowed
} catch (e) {
  console.log(e.constructor.name + ': ' + e.message);
}
```

```output
{ items: [ 'pen', 'book' ], total: 60 }
TypeError: Assignment to constant variable.
```

### `Object.freeze` shallow hai

Value bhi immutable chahiye toh `Object.freeze(obj)`: properties add/delete/change nahi hongi. Par ye **shallow** hai, nested objects freeze nahi hote. Aur sloppy mode mein frozen object pe write **chupchaap ignore** hota hai, strict mode mein `TypeError`:

```js run
const config = Object.freeze({
  env: 'prod',
  db: { host: 'db.internal', port: 5432 },
});

config.env = 'dev';              // sloppy mode: silently ignored
config.db.port = 9999;           // nested object is NOT frozen: this works
config.extra = true;             // adding a property: silently ignored
console.log(config);
console.log('frozen?', Object.isFrozen(config), '| db frozen?', Object.isFrozen(config.db));

function strictWrite() {
  'use strict';
  try {
    config.env = 'dev';
  } catch (e) {
    console.log(e.constructor.name + ': ' + e.message);
  }
}
strictWrite();

function deepFreeze(obj) {
  for (const value of Object.values(obj)) {
    if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
      deepFreeze(value);
    }
  }
  return Object.freeze(obj);
}
const settings = deepFreeze({ theme: { colors: { primary: 'blue' } } });
settings.theme.colors.primary = 'red';
console.log(settings.theme.colors.primary, Object.isFrozen(settings.theme.colors));
```

```output
{ env: 'prod', db: { host: 'db.internal', port: 9999 } }
frozen? true | db frozen? false
TypeError: Cannot assign to read only property 'env' of object '#<Object>'
blue true
```

`deepFreeze` mein `!Object.isFrozen(value)` check cycles (object jo khud ko refer kare) mein infinite recursion se bhi bachata hai. Ek related family yaad rakho: `Object.preventExtensions` (naye props nahi), `Object.seal` (add/delete nahi, change allowed), `Object.freeze` (kuch bhi nahi). Teeno shallow.

::: tip
React/Redux mein "immutable update" ka matlab yahi hai: object freeze nahi karte, naya object banate ho (`{ ...state, total: 60 }`). `const` us mein madad nahi karta; `const` sirf variable ko dobara assign hone se rokta hai. Spread ka detail [ES6+ chapter](#/topic/js-09) mein.
:::

## Strict mode basics

Strict mode JS ka "safer subset" hai jo ES5 mein aaya. Enable kaise hota hai:

- File ya function ke **top pe** `'use strict';` (pehla statement hona chahiye).
- **ES modules aur `class` bodies automatically strict hain.** Toh Next.js/React ke modern code mein tum hamesha strict mode mein ho. Node ke CommonJS (`.cjs`, ya bina `"type": "module"` ki `.js`) files default sloppy hain.

Sabse important farak: **accidental globals**. Sloppy mode mein undeclared naam pe assign karna chupchaap ek global variable bana deta hai:

```js run
function sloppyCounter() {
  count = 1;                 // typo or forgotten let: creates a global!
}
sloppyCounter();
console.log('sloppy created globalThis.count =', globalThis.count);

function strictCounter() {
  'use strict';
  try {
    total = 1;               // strict mode: ReferenceError instead
  } catch (e) {
    console.log('strict:', e.constructor.name + ': ' + e.message);
  }
}
strictCounter();
console.log('globalThis.total =', globalThis.total);
```

```output
sloppy created globalThis.count = 1
strict: ReferenceError: total is not defined
globalThis.total = undefined
```

Baaki strict mode changes jo interview mein aate hain:

| Cheez | Sloppy mode | Strict mode |
|---|---|---|
| Undeclared variable pe assign | Global bana deta hai | `ReferenceError` |
| Plain function call mein `this` | `globalThis` | `undefined` ([this chapter](#/topic/js-03)) |
| Read-only / frozen property pe write | Chupchaap ignore | `TypeError` |
| Duplicate parameter names `f(a, a)` | Allowed | `SyntaxError` |
| `delete plainVariable` | `false` return | `SyntaxError` |
| `with` statement | Allowed | `SyntaxError` |
| `0755` jaise legacy octal literals | Allowed | `SyntaxError` (use `0o755`) |
| Block ke andar function declaration | Block + function scope dono (Annex B quirk, neeche) | Sirf block scope |

```js run
function tryParse(code) {
  try {
    eval(code);
    console.log('OK:', code);
  } catch (e) {
    console.log(e.constructor.name + ':', code, '->', e.message);
  }
}
tryParse('function dup(a, a) { return a; }');
tryParse('"use strict"; function dup(a, a) { return a; }');
tryParse('"use strict"; var v = 1; delete v;');
tryParse('"use strict"; with (Math) { max(1, 2); }');
```

```output
OK: function dup(a, a) { return a; }
SyntaxError: "use strict"; function dup(a, a) { return a; } -> Duplicate parameter name not allowed in this context
SyntaxError: "use strict"; var v = 1; delete v; -> Delete of an unqualified identifier in strict mode.
SyntaxError: "use strict"; with (Math) { max(1, 2); } -> Strict mode code may not include a with statement
```

## IIFE: kyun bana tha

**IIFE** (Immediately Invoked Function Expression) = function jo banta hai aur turant chal jaata hai: `(function () { ... })();`. ES2015 se pehle JS mein na `let`/`const` the na modules. Private scope banane ka **ek hi** tareeka tha: function. Har `<script>` file ke top-level `var` global (`window`) pe aate the, aur do libraries ka `var utils` aapas mein takraata tha. IIFE se poori file ek function scope mein band ho jaati thi:

```js run
var appName = 'outer app';

var Counter = (function () {
  var count = 0;               // private: nobody outside can touch it
  var appName = 'counter';     // does not clash with the outer appName
  return {
    increment: function () { count += 1; return count; },
    name: function () { return appName; },
  };
})();

Counter.increment();
console.log(Counter.increment(), Counter.name(), appName, typeof count);
```

```output
2 counter outer app undefined
```

Ye **module pattern** hai (jQuery ka poora code aise hi wrap tha); iski closure wali detail [closures chapter](#/topic/js-02) mein. Syntax ki baatein:

- Bahar wale parentheses zaroori hain: `function () {}()` statement ki shuruaat mein **function declaration** parse hota hai, aur bina naam ke declaration `SyntaxError` hai. `(...)` se woh **expression** ban jaata hai. Purane code mein `!function () {}()` ya `void function () {}()` bhi isi liye dikhte hain.
- Purani files `;(function () {...})()` se shuru hoti thi: agar pichhli concatenated file semicolon bhool gayi, toh `(` us ki last expression ko function call bana deta.

**Aaj kya use karein?** Scope ke liye block `{ }` + `let`/`const`, aur file isolation ke liye ES modules. IIFE ka ek modern use bacha hai: CommonJS file mein top-level `await` nahi hota, toh `(async () => { await main(); })();`. Next.js mein bhi `useEffect` ke andar async kaam ke liye log yahi pattern likhte hain.

## Block ke andar function declaration: ek quirk

ES2015 ne kaha function declarations bhi block-scoped hain. Par purani websites sloppy mode mein `if (x) { function f() {} }` likh chuki thi aur unhe todna nahi tha. Toh spec ke **Annex B** (web compatibility rules) ne sloppy mode ke liye ek beech ka rasta banaya: block ke andar declared function block-scoped bhi hai, **aur** function scope mein ek `var` jaisa binding bhi banta hai jo block evaluate hone pe assign hota hai.

```js run
function sloppyBlocks() {
  console.log('before block :', typeof helper);   // var-like binding, still undefined
  {
    function helper() { return 'hi'; }
  }
  console.log('after block  :', typeof helper);   // copied out when the block ran

  if (false) {
    function neverRuns() {}
  }
  console.log('if (false)   :', neverRuns);       // binding exists, block never ran
}
sloppyBlocks();

function strictBlocks() {
  'use strict';
  {
    function helper() { return 'hi'; }
  }
  console.log('strict after :', typeof helper);   // block-scoped only
}
strictBlocks();
```

```output
before block : undefined
after block  : function
if (false)   : undefined
strict after : undefined
```

Same code, mode ke hisaab se alag result. Isliye rule simple hai: **block ke andar function chahiye toh `const helper = () => {...}` likho**, declaration nahi. Interview mein bas itna bolo ki "sloppy mode mein Annex B ki wajah se block-level function declaration function scope mein leak hoti hai, strict mode/modules mein nahi; isliye main use avoid karta hoon".

## `globalThis` aur global object

Har JS environment mein ek global object hota hai, par naam alag the: browser mein `window` (aur `self`, `frames`), Web Workers mein `self`, Node mein `global`. Universal code likhne ke liye log jugaad karte the. **ES2020 ne `globalThis` diya**, jo har jagah global object deta hai.

Browser classic script (`<script>`, bina `type="module"`) mein global scope do hisson mein hai:

- **Object record** = `window` khud. Top-level `var` aur function declarations yahan **properties** bante hain.
- **Declarative record**. Top-level `let`, `const`, `class` yahan rehte hain: global hain (doosri scripts bhi dekh sakti hain), par `window` ki property **nahi**.

```js
// Browser, classic <script> (NOT what Node prints):
var a = 1;
let b = 2;
function f() {}
console.log(window.a);        // 1
console.log(window.b);        // undefined: let is global but not a window property
console.log(typeof window.f); // "function"
console.log(globalThis === window); // true

var name = 42;                // collides with the built-in window.name
console.log(typeof name);     // "string": window.name converts every value to a string
```

Last wala real bug hai: browser ke global scope mein `var name`, `var status`, `var top` jaise naam built-in `window` properties se takraate hain. Ek aur difference: do alag `<script>` tags mein top-level `let x` declare kiya toh doosri script `SyntaxError` deti hai, kyunki dono ek hi global declarative record share karti hain.

**Node alag hai.** CommonJS mein har file ek function ke andar wrap hoti hai, roughly `(function (exports, require, module, __filename, __dirname) { /* your file */ })`. Isliye top-level `var` us function ka local hai, global nahi, aur top-level `this` `module.exports` hai:

```js run
var topVar = 'module local';
function topFn() {}
console.log('globalThis.topVar:', globalThis.topVar);
console.log('globalThis.topFn :', globalThis.topFn);
console.log('top-level this   :', this, '| === module.exports?', this === module.exports);
console.log('globalThis === global?', globalThis === global);
console.log('wrapper args present?', typeof require, typeof module, typeof __filename);
```

```output
globalThis.topVar: undefined
globalThis.topFn : undefined
top-level this   : {} | === module.exports? true
globalThis === global? true
wrapper args present? function object string
```

| Environment | Top-level `var` global property banta hai? | Top-level `this` |
|---|---|---|
| Browser classic script | ✓ (`window.x`) | `window` |
| Browser module / any ES module | ✗ | `undefined` |
| Node CommonJS | ✗ (module wrapper function) | `module.exports` (`{}`) |
| Node REPL | ✓ | `globalThis` |

Interview mein "top-level `this` kya hai?" ka jawab "depends on environment" se shuru karo, phir ye table bolo.

## Interview traps: "kya hoga?"

Pehle khud socho, phir answer padho. Har output Node 22 ka hai.

### Trap 1: local `var` global ko chhupa deta hai

```js run
var x = 'global';
function show() {
  console.log(x);
  var x = 'local';
  console.log(x);
}
show();
```

**Answer:** `undefined`, phir `local`.

```output
undefined
local
```

Bahut log pehli line `global` bolte hain. Par `show` ke andar `var x` hoist hoke function scope mein `undefined` se register ho chuka hai, aur ye local `x` global ko shadow karta hai. Lookup local scope mein hi ruk jaata hai.

### Trap 2: `let` wala version

```js run
let y = 'outer';
{
  try {
    console.log(y);
  } catch (e) {
    console.log(e.constructor.name + ': ' + e.message);
  }
  let y = 'inner';
}
```

**Answer:** `outer` nahi, `ReferenceError`.

```output
ReferenceError: Cannot access 'y' before initialization
```

Block ka `y` scope shuru hote hi register hai (hoisted) aur outer ko shadow kar raha hai, bas TDZ mein hai. Ye wahi proof hai ki `let` hoist hota hai.

### Trap 3: function aur var ka takraav

```js run
function test() {
  console.log(typeof value);
  var value = 'text';
  function value() {}
  console.log(typeof value);
}
test();
```

**Answer:** `function`, phir `string`.

```output
function
string
```

Creation phase mein function declaration jeeta (bina-value wala `var` use overwrite nahi karta). Execution phase mein `value = 'text'` assignment chala, ab string.

### Trap 4: function hidden by a nested declaration

```js run
var a = 1;
function b() {
  a = 10;
  return;
  function a() {}
}
b();
console.log(a);
```

**Answer:** `1`.

```output
1
```

`return` ke baad likha `function a() {}` bhi creation phase mein hoist hota hai, toh `b` ke andar ek **local** `a` hai. `a = 10` us local ko assign karta hai, global `a` untouched rehta hai. Unreachable code bhi scope banata hai.

### Trap 5: function expression vs declaration

```js run
try {
  console.log(square(3));
  console.log(cube(3));
} catch (e) {
  console.log(e.constructor.name + ': ' + e.message);
}
function square(n) { return n * n; }
var cube = function (n) { return n * n * n; };
```

**Answer:** `9`, phir `TypeError: cube is not a function`.

```output
9
TypeError: cube is not a function
```

`square` declaration hai (poora hoist). `cube` sirf `var` ki tarah `undefined` hai, aur `undefined(3)` TypeError hai, ReferenceError nahi. `const cube = ...` hota toh ReferenceError aata.

### Trap 6: `if (false)` ke andar `var`

```js run
function check() {
  if (false) {
    var ghost = 'never assigned';
  }
  console.log(ghost);
  try {
    console.log(phantom);
  } catch (e) {
    console.log(e.constructor.name + ': ' + e.message);
  }
}
check();
```

**Answer:** `undefined`, phir `ReferenceError: phantom is not defined`.

```output
undefined
ReferenceError: phantom is not defined
```

Hoisting parse ke waqt hota hai, condition runtime pe check hoti hai. Block kabhi nahi chala, phir bhi `var ghost` function scope mein register ho gaya. `phantom` kahin declared hi nahi.

### Trap 7: `typeof` ka double standard

```js run
console.log(typeof notHere);
try {
  console.log(typeof later);
  const later = 1;
} catch (e) {
  console.log(e.constructor.name + ': ' + e.message);
}
```

**Answer:** `undefined`, phir `ReferenceError`.

```output
undefined
ReferenceError: Cannot access 'later' before initialization
```

Undeclared naam pe `typeof` safe hai, TDZ wale naam pe nahi. Feature detection ke liye `typeof window !== 'undefined'` (SSR mein "kya main browser mein hoon?") isliye safe hai kyunki `window` Node mein declared hi nahi; par agar tumhari file mein neeche `const window = ...` likha ho, toh wahi check phat jaayega.

### Trap 8: accidental global chain

```js run
function make() {
  let p = q = 5;
}
make();
console.log(typeof p, typeof q, q);
```

**Answer:** `undefined number 5`.

```output
undefined number 5
```

`let p = q = 5` ka matlab `let p = (q = 5)` hai. Sirf `p` declared hai. `q = 5` undeclared assignment hai, sloppy mode mein global ban gaya. Strict mode mein ye `ReferenceError: q is not defined` hota. Dono ko declare karna ho toh `let p = 5, q = 5;`.

### Trap 9: frozen `const`

```js run
'use strict';
const team = Object.freeze({ name: 'core', members: ['asha'] });
team.members.push('ravi');
console.log(team.members.length);
try {
  team.name = 'platform';
} catch (e) {
  console.log(e.constructor.name + ': ' + e.message);
}
```

**Answer:** `2`, phir `TypeError`.

```output
2
TypeError: Cannot assign to read only property 'name' of object '#<Object>'
```

`freeze` shallow hai: `members` array khud frozen nahi, push chal gaya. `team.name` pe write strict mode (file ki pehli line `'use strict'`) mein TypeError deta hai; sloppy mode mein write chupchaap ignore hota aur catch wali line print hi na hoti.

::: card
@q Execution context kya hota hai aur kab banta hai?
@a Code ka ek unit chalane ka environment: global (script start pe ek baar), function (har **call** pe naya), aur eval. Isme LexicalEnvironment (let/const/class + outer reference), VariableEnvironment (var) aur `this` binding hote hain. Contexts call stack pe push/pop hote hain, Java ke stack frames jaise.
:::

::: card
@q Creation phase aur execution phase mein kya hota hai?
@a Creation phase mein engine saare declarations register karta hai: `var` → `undefined`, function declaration → poora function object, `let`/`const`/`class` → uninitialised (TDZ), plus parameters, `arguments` aur `this`. Execution phase mein code line by line chalta hai aur assignments hote hain. Spec mein ye kaam `FunctionDeclarationInstantiation` / `GlobalDeclarationInstantiation` karte hain.
:::

::: card
@q Hoisting kya hai? Kya code sach mein upar move hota hai?
@a Nahi, code move nahi hota. Hoisting creation phase ka effect hai: declarations scope shuru hote hi register ho jaate hain. `var` `undefined` milta hai, function declarations poore milte hain, `let`/`const`/`class` hoisted hain par TDZ mein hain, toh access pe ReferenceError.
:::

::: card
@q `var`, `let` aur `const` mein farak batao.
@a `var`: function-scoped, `undefined` se hoisted, redeclare allowed, browser mein top-level pe `window` property. `let`: block-scoped, TDZ, redeclare SyntaxError, reassign allowed. `const`: `let` jaisa, plus initializer zaroori aur reassign TypeError. Loops mein `let` har iteration naya binding deta hai. Default: const, zaroorat ho toh let, var kabhi nahi.
:::

::: card
@q TDZ kya hai aur kyun hai?
@a Temporal Dead Zone: scope shuru hone se `let`/`const`/`class` ki declaration line evaluate hone tak ka time. Binding exist karti hai par uninitialised hai, toh read, write aur `typeof` bhi ReferenceError dete hain. "Temporal" hai: matter karta hai kab chala, kahan likha nahi. Kyun: declaration se pehle use wale bugs pakadne ke liye, aur taaki `const` kabhi do values (undefined + asli) na dikhaye.
:::

::: card
@q Kya `let` hoisted hota hai? Proof do.
@a Haan, par uninitialised. Proof: `let x = 1; { console.log(x); let x = 2; }` ReferenceError deta hai. Agar block ka `x` hoisted na hota toh lookup outer `x` tak jaata aur 1 print hota. Block ka `x` pehle se register hai aur outer ko shadow kar raha hai, bas TDZ mein hai.
:::

::: card
@q Function declaration aur function expression ki hoisting mein farak?
@a Declaration (`function f() {}`) poora hoist hota hai, upar se call kar sakte ho. `var f = function () {}` mein sirf `var f` hoist hota hai `undefined` ke saath, toh pehle call karne pe `TypeError: f is not a function`. `let`/`const` wala expression ya arrow TDZ mein hota hai, toh `ReferenceError`.
:::

::: card
@q Same naam ka `var` aur function declaration ho toh kya hoga?
@a Creation phase mein function jeetta hai; bina initializer wala `var` existing binding ko `undefined` se overwrite nahi karta. Execution phase mein `var x = 1` ka assignment chalne ke baad value number ho jaati hai. Do function declarations same naam ki ho toh last wali jeetti hai. `let` ke saath same naam SyntaxError hai.
:::

::: card
@q `typeof` undeclared variable pe aur TDZ variable pe kya deta hai?
@a Undeclared pe `"undefined"`, koi error nahi; isliye `typeof window !== 'undefined'` SSR checks mein safe hai. Par jis naam ka `let`/`const`/`class` scope mein hai aur abhi TDZ mein hai, us pe `typeof` bhi ReferenceError phenkta hai.
:::

::: card
@q Lexical scope ka kya matlab hai?
@a Function kaunse variables dekh sakta hai, ye is se decide hota hai ki function code mein kahan likha hai, kahan se call hua is se nahi. Function banate waqt engine uska surrounding environment `[[Environment]]` mein save karta hai; call pe naye environment ka outer wahi hota hai. Exception: `this` dynamic hai (call site se), arrow functions use bhi lexically lete hain.
:::

::: card
@q Scope chain kaise kaam karti hai?
@a Har environment ke paas outer environment ka reference hai. Naam resolve karte waqt engine current scope se shuru karke outer, phir uska outer, global tak dhundta hai; pehla match use hota hai. Global mein bhi na mile toh read pe `ReferenceError: x is not defined`. Chain sirf upar jaati hai, inner scopes ke naam outer ko nahi dikhte.
:::

::: card
@q Illegal shadowing kya hai?
@a Jab `var` kisi inner block mein declare ho aur outer scope mein same naam ka `let`/`const` ho: `let a; { var a; }`. `var` block ignore karke outer function scope mein jaata hai, toh ye asal mein `let a` ka redeclaration hai: SyntaxError. Ulta (`var a; { let a; }`) legal shadowing hai. `function f(x) { let x; }` bhi SyntaxError, `var x` allowed.
:::

::: card
@q `const` object ko immutable banata hai?
@a Nahi. `const` binding fix karta hai, value nahi: properties change, push sab allowed, bas naam ko dobara assign nahi kar sakte (TypeError). Java ka `final` reference jaisa. Value immutable chahiye toh `Object.freeze`, jo shallow hai (nested objects ke liye deepFreeze), aur sloppy mode mein frozen object pe write chupchaap ignore hota hai, strict mein TypeError.
:::

::: card
@q Strict mode kya badalta hai aur kaise on hota hai?
@a File/function ke top pe `'use strict'`; ES modules aur class bodies automatically strict. Changes: undeclared assignment ReferenceError (accidental global nahi), plain call mein `this` undefined, read-only property pe write TypeError, duplicate params / `with` / `delete variable` / legacy octal SyntaxError, block functions sirf block-scoped.
:::

::: card
@q IIFE kya hai aur kyun use hota tha? Aaj bhi zaroori hai?
@a `(function () { ... })()`: banate hi call. ES2015 se pehle block scope aur modules nahi the, toh private scope aur global pollution se bachne ka ek hi tareeka function tha; module pattern isi pe bana (jQuery etc.). Aaj blocks + `let`/`const` aur ES modules ye kaam karte hain. Modern use: CommonJS mein `(async () => { await main(); })()` kyunki wahan top-level await nahi hai.
:::

::: card
@q Block ke andar function declaration ka behaviour kya hai?
@a Strict mode/modules mein sirf block-scoped. Sloppy mode mein Annex B (web compatibility) ki wajah se function scope mein ek var-jaisa binding bhi banta hai, `undefined` se shuru, jo block chalne pe function se assign hota hai; `if (false) { function f() {} }` ke baad `f` undefined hai. Mode pe depend karta hai, isliye block mein `const f = () => {}` likho.
:::

::: card
@q `globalThis` kya hai? Top-level `var` hamesha global property banta hai?
@a ES2020 ka standard naam global object ke liye: browser mein `window`, workers mein `self`, Node mein `global`, sab `globalThis` se. Top-level `var`/function sirf browser classic script (aur Node REPL) mein `window` property bante hain. ES modules aur Node CommonJS (module wrapper function) mein nahi. Top-level `let`/`const`/`class` kabhi global object ki property nahi bante, browser mein bhi nahi.
:::

::: card
@q Node CommonJS file mein top-level `this` kya hai aur kyun?
@a `module.exports` (shuru mein `{}`). Node har CJS file ko `(function (exports, require, module, __filename, __dirname) { ... })` mein wrap karke `this = module.exports` ke saath call karta hai. Isi wrapper ki wajah se top-level `var` file ka local hai. ES module mein top-level `this` `undefined` hai, browser classic script mein `window`.
:::

::: card
@q Default parameters mein TDZ kaise aata hai?
@a Parameters left se right initialise hote hain aur default expression sirf apne pehle ke params dekh sakta hai. `function f(a = b, b = 2)` mein `f()` ReferenceError deta hai kyunki `a` ka default `b` ko TDZ mein padhta hai. `f(5)` chal jaata hai kyunki tab default evaluate hi nahi hota. `function f(a = 1, b = a + 1)` theek hai.
:::

::: card
@q JS scoping ko Java se compare karo.
@a Java mein har local block-scoped hai aur declare se pehle use compile error hai; JS mein `let`/`const` same block scope dete hain par use-before-declare runtime TDZ error hai. `const` ≈ `final` (reference fix, object mutable). `var` ka Java mein koi equivalent nahi (Java 10 ka `var` sirf type inference hai). Java classes order-independent hain, JS `class` declarations TDZ mein hoti hain.
:::

::: quiz
@q `function f() { console.log(n); var n = 5; } f();` kya print karega?
@options
- `5`
- `undefined`
- `ReferenceError: n is not defined`
- `ReferenceError: Cannot access 'n' before initialization`
@answer 2
@explain `var n` creation phase mein `undefined` se register ho jaata hai; `= 5` assignment execution phase mein `console.log` ke baad chalta hai.
:::

::: quiz
@q `greet(); var greet = function () { return 'hi'; };` chalane pe kya milega?
@options
- `'hi'`
- `undefined`
- `TypeError: greet is not a function`
- `ReferenceError: greet is not defined`
@answer 3
@explain Sirf `var greet` hoist hota hai, value `undefined`. `undefined()` call karna TypeError hai. Function declaration hota toh chal jaata, `const` hota toh ReferenceError.
:::

::: quiz
@q `let x = 1; { console.log(x); let x = 2; }` ka result?
@options
- `1`
- `2`
- `undefined`
- `ReferenceError`
@answer 4
@explain Block ka `x` block shuru hote hi hoisted hai aur outer `x` ko shadow karta hai, par TDZ mein hai. Isliye outer `1` nahi milta, ReferenceError aata hai.
:::

::: quiz
@q Inme se kaunsa `SyntaxError` deta hai?
@options
- `var a = 1; { let a = 2; }`
- `let b = 1; { var b = 2; }`
- `let c = 1; { let c = 2; }`
- `function f(d) { var d = 2; }`
@answer 2
@explain `var b` block ko ignore karke outer scope mein jaata hai jahan `let b` already hai: illegal shadowing. Baaki teeno legal hain (naya scope ya var-param redeclare).
:::

::: quiz
@q `typeof undeclaredName` aur TDZ mein `typeof tdzName` kya dete hain?
@options
- Dono `"undefined"`
- Dono ReferenceError
- Pehla `"undefined"`, doosra ReferenceError
- Pehla ReferenceError, doosra `"undefined"`
@answer 3
@explain Undeclared naam pe `typeof` safe hai. TDZ mein binding exist karti hai par uninitialised hai, aur koi bhi access, `typeof` bhi, ReferenceError deta hai.
:::

::: quiz
@q `const cfg = Object.freeze({ db: { port: 1 } }); cfg.db.port = 2;` ke baad `cfg.db.port` kya hai?
@options
- `1`, kyunki freeze sab kuch freeze karta hai
- `2`, kyunki `Object.freeze` shallow hai
- TypeError, kyunki `cfg` const hai
- `undefined`
@answer 2
@explain `Object.freeze` sirf top-level properties freeze karta hai. `cfg.db` khud frozen nahi, toh uski property badal gayi. `const` sirf `cfg` ke rebinding ko rokta hai.
:::

::: quiz
@q Sloppy mode mein `function f() { let a = b = 3; } f();` ke baad bahar `typeof a` aur `typeof b`?
@options
- `"number"`, `"number"`
- `"undefined"`, `"number"`
- `"undefined"`, `"undefined"`
- ReferenceError
@answer 2
@explain `let a = (b = 3)`: `a` local hai, `b` undeclared assignment hai jo sloppy mode mein global ban jaata hai. Strict mode mein `b = 3` ReferenceError deta.
:::

::: quiz
@q Node CommonJS file mein top-level `var count = 1; console.log(globalThis.count);` kya print karega?
@options
- `1`
- `undefined`
- ReferenceError
- `{}`
@answer 2
@explain Node har CJS file ko module wrapper function mein chalata hai, toh top-level `var` us function ka local hai. Browser classic script mein yahi code `1` print karta.
:::

::: quiz
@q `function f(a = b, b = 2) { return a + b; }` ke liye kaunsa sahi hai?
@options
- `f()` 4 return karta hai
- `f()` ReferenceError deta hai, par `f(1)` 3 return karta hai
- `f()` aur `f(1)` dono ReferenceError dete hain
- Ye SyntaxError hai
@answer 2
@explain `f()` mein `a` ka default `b` ko padhta hai jab `b` TDZ mein hai. `f(1)` mein `a` ka default evaluate hi nahi hota, `b` 2 hai, result 3.
:::

::: quiz
@q Sloppy mode mein `function t() { if (false) { function g() {} } return typeof g; }` kya return karega?
@options
- `"function"`
- `"undefined"`
- ReferenceError
- SyntaxError
@answer 2
@explain Annex B ki wajah se sloppy mode mein `g` ka var-jaisa binding function scope mein `undefined` se banta hai, aur block chalne pe hi function assign hota. Block kabhi nahi chala, toh `"undefined"`. Strict mode mein `g` block ke bahar exist hi nahi karta, aur tab bhi `typeof g` `"undefined"` hota, par reason alag.
:::
