# Type coercion & equality

Java mein `"5" - 3` likho toh compiler wahin rok deta hai. JS mein ye `2` deta hai, `"5" + 3` `"53"` deta hai, aur `[] == ![]` `true` hai. Ye "JS ki weirdness" nahi, ek **likha hua algorithm** hai: spec ke abstract operations (ToPrimitive, ToNumber, ToString, ToBoolean) aur `==` ke steps. Interviewer ka maqsad tumse 30 puzzles ratwana nahi; woh dekhna chahta hai ki tum kisi bhi naye expression ko in rules se **derive** kar sakte ho. Aage: JS ke 8 types aur `typeof` ke quirks, primitives vs wrapper objects, ToPrimitive (`valueOf`/`toString`/`Symbol.toPrimitive`), ToNumber/ToString/ToBoolean ki tables, `+` vs `- * /`, `==` ka algorithm step by step (`[] == ![]` ka poora trace), `===` / `Object.is` / SameValueZero, relational comparison (`null >= 0`), NaN checks, floating point aur BigInt, `||` vs `??`, explicit conversion ke best practices, object keys vs `Map` keys, puzzles ki list aur 8 interview traps. Saare outputs Node 22 pe chalaye gaye hain; browser console kahin alag dikhaye toh wahin bataya hai.

## JS ke 8 types

JS mein **variable ka type nahi hota, value ka hota hai**. Java mein `int x` declare kiya toh `x` hamesha int rahega; JS mein `let x = 5; x = 'five';` bilkul valid hai. Spec ke hisaab se kul 8 types hain: 7 primitives aur 1 object.

| Type | Example values | Note |
|---|---|---|
| `undefined` | `undefined` | "value abhi set hi nahi hui": missing property, missing argument |
| `null` | `null` | "jaan-boojh ke khaali": developer ne set kiya |
| `boolean` | `true`, `false` | |
| `number` | `42`, `3.14`, `NaN`, `Infinity`, `-0` | Sirf ek number type: IEEE 754 double (Java ka `double`). Alag `int` nahi |
| `bigint` | `10n`, `2n ** 64n` | Arbitrary precision integers (ES2020) |
| `string` | `'hi'`, `` `hi` `` | Immutable UTF-16 code units, Java ki `String` jaisa |
| `symbol` | `Symbol('id')` | Unique, property key ke liye (ES2015, [js-09](#/topic/js-09)) |
| `object` | `{}`, `[]`, functions, `Date`, `Map`, ... | Baaki sab. Functions bhi objects hain, bas callable |

Primitives **immutable** hain aur **value se compare** hote hain; objects **reference se**. Ye Java jaisa hi hai: `int` value hai, `Object` reference. Farak ye hai ki JS mein string bhi primitive hai, toh `'abc' === 'abc'` `true` hai (Java ke `==` jaisa pool wala sawaal hi nahi, [java-02](#/topic/java-02) yaad karo).

## `typeof` aur uske quirks

```js run
const samples = [
  ['undefined', undefined], ['null', null], ['true', true], ['42', 42], ['NaN', NaN],
  ['10n', 10n], ["'hi'", 'hi'], ["Symbol('id')", Symbol('id')], ['{}', {}], ['[]', []],
  ['function () {}', function () {}], ['() => {}', () => {}], ['class {}', class {}],
  ['new Date(0)', new Date(0)], ['/re/', /re/], ['new Number(5)', new Number(5)],
];
for (const [label, value] of samples) console.log(label.padEnd(16), typeof value);

console.log('undeclared'.padEnd(16), typeof notDeclaredAnywhere); // no ReferenceError
try {
  typeof inTdz;                                                    // let in its TDZ
  let inTdz = 1;
} catch (e) {
  console.log(e.constructor.name + ': ' + e.message);
}
console.log(typeof typeof 42);
```

```output
undefined        undefined
null             object
true             boolean
42               number
NaN              number
10n              bigint
'hi'             string
Symbol('id')     symbol
{}               object
[]               object
function () {}   function
() => {}         function
class {}         function
new Date(0)      object
/re/             object
new Number(5)    object
undeclared       undefined
ReferenceError: Cannot access 'inTdz' before initialization
string
```

Quirks jo yaad rakhne hain:

1. **`typeof null === 'object'`**: ye 1995 ka bug hai. Pehli implementation mein values ke saath ek type tag hota tha, object ka tag `0` tha aur `null` ka pointer bhi zero tha, toh `null` object ban gaya. Fix karne se web toot jaata, isliye spec mein hi rakh diya. Null check hamesha `x === null` se.
2. **Functions ke liye `'function'`**: function object hi hai, par `typeof` callable objects ke liye alag answer deta hai. Classes bhi functions hain, isliye `'function'`.
3. **Arrays, Date, RegExp, Map sab `'object'`**: array check `Array.isArray(x)` se.
4. **Undeclared variable pe `typeof` error nahi deta**, `'undefined'` deta hai. Isi liye purana code `typeof window !== 'undefined'` se check karta tha ki browser hai ya server (Next.js SSR code mein aaj bhi dikhta hai).
5. **TDZ mein `typeof` bhi phenkta hai**: `let`/`const` declare hai par initialize nahi, toh `ReferenceError`. Detail [js-01](#/topic/js-01) mein.
6. `typeof typeof x` hamesha `'string'`, kyunki `typeof` string return karta hai.

Precise type chahiye toh `Object.prototype.toString`:

```js run
const tag = v => Object.prototype.toString.call(v);
console.log(tag(null), tag(undefined), tag([]), tag(new Date(0)), tag(/x/), tag(new Map()), tag(1n));
console.log(Array.isArray([]), Array.isArray({ length: 0 }));
```

```output
[object Null] [object Undefined] [object Array] [object Date] [object RegExp] [object Map] [object BigInt]
true false
```

## Primitives vs wrapper objects

Agar `'hello'` primitive hai toh `'hello'.length` kaise chala? **Autoboxing**: property access ke waqt engine primitive ko temporary wrapper object (`String`, `Number`, `Boolean`, `Symbol`, `BigInt`) mein lapet deta hai, method chalata hai, aur wrapper phenk deta hai. Java ke autoboxing (`int` ↔ `Integer`) jaisa idea hai, par JS mein ye har property access pe chupke se hota hai.

```js run
const s = 'hello';
console.log(s.length, s.toUpperCase());     // temporary String wrapper per access

s.extra = 42;                               // sloppy mode: written on a throwaway wrapper
console.log(s.extra);                       // so it is gone

const a = 5;
const b = new Number(5);                    // an OBJECT wrapping 5
console.log(typeof a, typeof b);
console.log(a == b, a === b);               // == unwraps via valueOf, === compares types
console.log(new Number(5) === new Number(5));

const flag = new Boolean(false);
console.log(flag ? 'new Boolean(false) is truthy' : 'falsy');

console.log(typeof Number('5'), typeof String(5), typeof Boolean(''));  // without new = conversion
```

```output
5 HELLO
undefined
number object
true false
false
new Boolean(false) is truthy
number string boolean
```

Strict mode (aur har ES module) mein wahi assignment chupchaap ignore nahi hota, error deta hai:

```js run module
const s = 'hello';
try {
  s.extra = 42;
} catch (e) {
  console.log(e.constructor.name + ': ' + e.message);
}
```

```output
TypeError: Cannot create property 'extra' on string 'hello'
```

Rule simple hai: **`new Number`/`new String`/`new Boolean` kabhi mat likho**. Bina `new` ke `Number(x)`, `String(x)`, `Boolean(x)` conversion functions hain aur primitive return karte hain. `new Boolean(false)` object hai, aur har object truthy hai, toh `if (new Boolean(false))` andar chala jaata hai. `Symbol` aur `BigInt` pe `new` lagao toh `TypeError` milta hai, kyunki unke liye wrappers ka koi use case hi nahi.

::: note
Java mein bhi yahi jaal hai, ulti side se: `Integer a = 128, b = 128; a == b` `false` deta hai kyunki `==` references compare karta hai aur cache sirf -128..127 tak hai ([java-03](#/topic/java-03)). JS mein `new Number(5) === new Number(5)` bhi do alag objects hain. Dono languages ka sabak same: wrappers ko identity se compare mat karo.
:::

## Abstract operations: engine andar kya karta hai

Spec mein kuch internal functions hain jo har operator use karta hai. Inke naam interview mein bolna strong signal hai: "yahan ToPrimitive hint number ke saath chalega, phir ToNumber".

### ToPrimitive: object ko primitive banana

Jab kisi operator ko primitive chahiye aur mila object, toh ToPrimitive(input, hint) chalta hai. **Hint** batata hai ki operator kya pasand karega:

| Hint | Kaun bhejta hai | Order |
|---|---|---|
| `"number"` | `- * / %`, unary `+`, `<` `>` `<=` `>=`, `Number(x)`, `Math.*` | `valueOf()` pehle, phir `toString()` |
| `"string"` | Template literal `` `${x}` ``, `String(x)`, property key `obj[x]`, `alert(x)` | `toString()` pehle, phir `valueOf()` |
| `"default"` | Binary `+`, `==` (object vs primitive) | `valueOf()` pehle (number jaisa); **`Date` ke liye string jaisa** |

Algorithm: pehla method call karo; agar woh **primitive** return kare toh wahi answer. Object return kare toh doosra method try karo. Dono object dein toh `TypeError`.

```js run
const price = {
  valueOf() { console.log('  valueOf called'); return 42; },
  toString() { console.log('  toString called'); return 'Price(42)'; },
};

console.log('price * 2  (hint number):');
console.log(price * 2);
console.log('`${price}` (hint string):');
console.log(`${price}`);
console.log("price + '' (hint default):");
console.log(price + '');
console.log('price == 42 (hint default):');
console.log(price == 42);
```

```output
price * 2  (hint number):
  valueOf called
84
`${price}` (hint string):
  toString called
Price(42)
price + '' (hint default):
  valueOf called
42
price == 42 (hint default):
  valueOf called
true
```

`+` ke saath bhi `valueOf` jeeta, isliye `price + ''` `'42'` hai, `'Price(42)'` nahi. Ye common galatfehmi hai ki "string ke saath `+` hai toh `toString` chalega". **Pehle ToPrimitive (default hint → `valueOf`) chalta hai, string concatenation baad mein hota hai.**

Plain objects aur arrays pe kya hota hai? Unka `valueOf` (jo `Object.prototype` se aata hai) **object khud ko** return karta hai, jo primitive nahi, toh fallback `toString` pe jaata hai:

```js run
const obj = {};
const arr = [1, [2, 3]];
console.log(obj.valueOf() === obj, arr.valueOf() === arr); // valueOf returns the object itself
console.log(String(obj), String(arr), String([]));         // so toString decides
console.log(obj * 1, arr * 1, [] * 1, [7] * 1);           // '[object Object]' -> NaN, '' -> 0, '7' -> 7

const broken = { valueOf() { return {}; }, toString() { return {}; } };
try {
  console.log(broken + 1);
} catch (e) {
  console.log(e.constructor.name + ': ' + e.message);
}

const d = new Date(0);
console.log(typeof (d + 1), typeof (d - 1), d - 0);        // Date: default hint behaves like string
```

```output
true true
[object Object] 1,2,3
NaN NaN 0 7
TypeError: Cannot convert object to primitive value
string number 0
```

`Date` khaas hai: uske liye default hint string ki tarah treat hota hai, toh `date + 1` ek lambi string deta hai (timezone-dependent, isliye yahan sirf `typeof` print kiya) jabki `date - 1` number. Isi liye `Date` objects ka difference `d2 - d1` milliseconds deta hai.

### `Symbol.toPrimitive`: poora control

ES2015 se object `[Symbol.toPrimitive](hint)` method de sakta hai. Ye ho toh `valueOf`/`toString` ka dance skip, aur hint seedha tumhe milta hai:

```js run
const money = {
  amount: 500,
  [Symbol.toPrimitive](hint) {
    console.log('  hint =', hint);
    return hint === 'string' ? `INR ${this.amount}` : this.amount;
  },
};

console.log(+money);
console.log(`${money}`);
console.log(money + 1);
console.log(money * 2);
console.log(money > 100);
console.log(String(money));
console.log(money == 500);
```

```output
  hint = number
500
  hint = string
INR 500
  hint = default
501
  hint = number
1000
  hint = number
true
  hint = string
INR 500
  hint = default
true
```

Production mein ye kam dikhta hai (`Date` khud isi ka use karta hai: `Date.prototype[Symbol.toPrimitive]`), par interview mein "hint kya hota hai, kitne hain, kaun bhejta hai" puchha jaata hai. Teen hints: `number`, `string`, `default`.

### ToNumber

Jab primitive chahiye aur number chahiye (`- * /`, unary `+`, `Number(x)`, relational comparison), toh ToNumber:

| Input | Result | Kyun |
|---|---|---|
| `undefined` | `NaN` | "value hi nahi hai" |
| `null` | `0` | "khaali" ko zero maana |
| `true` / `false` | `1` / `0` | |
| `''`, `'   '`, `'\n'` | `0` | Whitespace trim, khaali string = 0 (bahut bugs ki jad) |
| `' 12 '` | `12` | Aage-peeche ka whitespace trim |
| `'12px'` | `NaN` | Poori string number honi chahiye (`parseInt` alag hai) |
| `'0x1F'`, `'0b101'`, `'1e3'` | `31`, `5`, `1000` | Numeric literal grammar |
| `[]` | `0` | ToPrimitive → `''` → 0 |
| `[5]`, `['7']` | `5`, `7` | ToPrimitive → `'5'` → 5 |
| `[1, 2]` | `NaN` | ToPrimitive → `'1,2'` → NaN |
| `{}` | `NaN` | ToPrimitive → `'[object Object]'` → NaN |
| `10n` | `Number(10n)` = 10, par `+10n` = `TypeError` | Sirf explicit conversion allowed |
| `Symbol()` | `TypeError` | |

```js run
const inputs = [
  ['undefined', undefined], ['null', null], ['true', true], ["''", ''], ["'   '", '   '],
  ["' 12 '", ' 12 '], ["'12px'", '12px'], ["'0x1F'", '0x1F'], ["'1e3'", '1e3'], ["'-0'", '-0'],
  ['[]', []], ['[5]', [5]], ["['7']", ['7']], ['[1, 2]', [1, 2]], ['{}', {}], ['[null]', [null]],
];
for (const [label, value] of inputs) {
  const n = Number(value);
  console.log(label.padEnd(10), Object.is(n, -0) ? '-0' : n);
}
console.log('Number(10n) =', Number(10n));
for (const bad of [() => +10n, () => Number(Symbol('x'))]) {
  try { bad(); } catch (e) { console.log(e.constructor.name + ': ' + e.message); }
}
```

```output
undefined  NaN
null       0
true       1
''         0
'   '      0
' 12 '     12
'12px'     NaN
'0x1F'     31
'1e3'      1000
'-0'       -0
[]         0
[5]        5
['7']      7
[1, 2]     NaN
{}         NaN
[null]     0
Number(10n) = 10
TypeError: Cannot convert a BigInt value to a number
TypeError: Cannot convert a Symbol value to a number
```

`[null]` bhi `0` hai: array ka `toString` `join(',')` hai aur `join` `null`/`undefined` ko khaali string likhta hai. `[null]` → `''` → `0`.

### ToString

| Input | Result |
|---|---|
| `undefined`, `null` | `'undefined'`, `'null'` |
| `true` | `'true'` |
| `-0` | `'0'` (sign chala jaata hai) |
| `1e21`, `0.0000005` | `'1e+21'`, `'5e-7'` (bade/chhote numbers exponent mein) |
| `[1, [2, 3]]` | `'1,2,3'` (nested arrays bhi join) |
| `[null, undefined]` | `','` |
| `{}` | `'[object Object]'` |
| `Symbol('x')` | `String(sym)` = `'Symbol(x)'`, par `sym + ''` aur `` `${sym}` `` = `TypeError` |

```js run
console.log(String(-0), String(1e21), String(0.0000005), String([1, [2, 3]]), String([null, undefined]));
const sym = Symbol('x');
console.log(String(sym), sym.toString(), sym.description);
try {
  console.log(`${sym}`);
} catch (e) {
  console.log(e.constructor.name + ': ' + e.message);
}
```

```output
0 1e+21 5e-7 1,2,3 ,
Symbol(x) Symbol(x) x
TypeError: Cannot convert a Symbol value to a string
```

Symbol ka implicit conversion jaan-boojh ke error hai, taaki symbol galti se string key na ban jaaye. `-0` ka sign ToString mein khota hai, par `console.log(-0)` Node mein `-0` dikhata hai (console apna formatter use karta hai, ToString nahi).

### ToBoolean: falsy list ratt lo

`if`, `while`, `? :`, `!`, `&&`, `||` sab ToBoolean use karte hain. Ye sabse simple hai: **falsy values ki list fixed hai**, baaki sab truthy.

| Falsy (sirf ye) |
|---|
| `false` |
| `0`, `-0` |
| `0n` |
| `''` (empty string) |
| `null` |
| `undefined` |
| `NaN` |
| `document.all` (browser ka ek legacy object, sirf compatibility ke liye falsy; Node mein nahi hai) |

```js run
const falsy = [false, 0, -0, 0n, '', null, undefined, NaN];
console.log(falsy.map(Boolean).join(' '));

const surprisinglyTruthy = ['0', 'false', ' ', [], {}, [0], new Boolean(false), function () {}, -1, Infinity];
console.log(surprisinglyTruthy.map(Boolean).join(' '));
```

```output
false false false false false false false false
true true true true true true true true true true
```

`'0'`, `'false'`, `' '`, `[]`, `{}` sab truthy. Real bug: `localStorage.getItem('darkMode')` hamesha string deta hai, toh saved `'false'` bhi `if` mein truthy hai. Fix: `getItem('darkMode') === 'true'` ya `JSON.parse`.

::: interview
"Falsy values kitni hain?" Jawab mein 8 values gin ke bolo: `false`, `0`, `-0`, `0n`, `''`, `null`, `undefined`, `NaN`, aur bonus point ke liye `document.all`. Phir ek line: "empty array aur empty object truthy hain, isliye array empty check `arr.length === 0` se karte hain, `if (arr)` se nahi."
:::

## `+` operator vs `- * /`

`+` JS ka akela operator hai jo do kaam karta hai: number addition aur string concatenation. Spec ke steps (binary `+`):

1. Dono operands pe **ToPrimitive (hint default)**.
2. Agar dono mein se **koi bhi string** hai → dono ko ToString karke concatenate.
3. Warna dono pe ToNumeric aur add (number + bigint mix hua toh `TypeError`).

`- * / % **` mein koi dilemma nahi: hamesha ToNumeric. Isi liye `'5' - 3` `2` hai aur `'5' + 3` `'53'`.

```js run
const fmt = v => typeof v === 'string' ? `'${v}'` : Object.is(v, -0) ? '-0' : String(v);
const show = (...exprs) => exprs.forEach(e => console.log(e.padEnd(18), '->', fmt((0, eval)(e))));

show("'5' + 3", "'5' - 3", "'5' * '2'", "'7' % '4'", "'2' ** '3'");
show("1 + 2 + '3'", "'1' + 2 + 3", "1 + '2' - 1");
show('[1, 2] + [3]', "({}) + 'x'", '[] + []', '[] + {}');
show('true + true', 'true + 1', 'null + 1', 'undefined + 1', "'a' - 1");
show("+''", "+' '", "+'3.5'", '+[]', '+[7]', '+{}', '+null', '+undefined', '+true', "-'5'");
```

```output
'5' + 3            -> '53'
'5' - 3            -> 2
'5' * '2'          -> 10
'7' % '4'          -> 3
'2' ** '3'         -> 8
1 + 2 + '3'        -> '33'
'1' + 2 + 3        -> '123'
1 + '2' - 1        -> 11
[1, 2] + [3]       -> '1,23'
({}) + 'x'         -> '[object Object]x'
[] + []            -> ''
[] + {}            -> '[object Object]'
true + true        -> 2
true + 1           -> 2
null + 1           -> 1
undefined + 1      -> NaN
'a' - 1            -> NaN
+''                -> 0
+' '               -> 0
+'3.5'             -> 3.5
+[]                -> 0
+[7]               -> 7
+{}                -> NaN
+null              -> 0
+undefined         -> NaN
+true              -> 1
-'5'               -> -5
```

Left-to-right evaluation dekho: `1 + 2 + '3'` mein pehle `1 + 2 = 3` (dono numbers), phir `3 + '3' = '33'`. `'1' + 2 + 3` mein pehla step hi string bana deta hai, toh `'123'`. `1 + '2' - 1`: `'12'` bana, phir `-` ne use number banaya: `11`.

`[1, 2] + [3]`: dono arrays ToPrimitive se `'1,2'` aur `'3'` bane, string jeeti, `'1,23'`. `[] + {}`: `''` + `'[object Object]'`.

::: tip
Form inputs, query params, `localStorage`, `dataset`, regex matches: browser se aane wali har value **string** hai. `input.value + 1` concatenate karega. Pehle explicitly convert karo (`Number(input.value)`), phir maths. TypeScript isme aadha bachata hai: `'5' - 3` TS mein compile error hai, par `'5' + 3` allowed hai kyunki string concat valid hai ([js-13](#/topic/js-13)).
:::

## `==` ka algorithm step by step

`==` (spec mein IsLooselyEqual) random nahi hai. `x == y` ke steps, is order mein:

1. **Same type** hai → `===` jaisa compare karo (NaN kisi ke barabar nahi, `+0 == -0`).
2. **`null` aur `undefined`**: ek-doosre ke barabar, aur **kisi aur cheez ke nahi**. `null == 0` false, `undefined == ''` false, `null == false` bhi false.
3. **number vs string** → string ko ToNumber karo, phir compare.
4. **bigint vs string** → string ko BigInt mein parse karo (fail ho toh false).
5. **Koi ek boolean hai** → **boolean ko ToNumber** karo (`true` → 1, `false` → 0), phir dobara `==`.
6. **object vs primitive** (number/string/bigint/symbol) → object pe **ToPrimitive (default hint)**, phir dobara `==`.
7. **bigint vs number** → mathematically compare (`1n == 1` true).
8. Kuch aur → `false` (do alag objects, object vs `null`/`undefined`, etc.).

Do baatein jo log galat samajhte hain:

- Step 5: boolean ko **number** banate hain, doosri side ko boolean nahi. `'0' == false` → `'0' == 0` → `0 == 0` → **true**. Jabki `if ('0')` mein `'0'` truthy hai. Toh `x == true` aur `if (x)` **alag sawaal** hain.
- Step 8: do objects `==` mein bhi **reference** se compare hote hain. `[1] == [1]` false, `{} == {}` false. Coercion tabhi hota hai jab ek side primitive ho.

### Worked trace: `[] == ![]`

| Step | Expression | Kya hua |
|---|---|---|
| 0 | `[] == ![]` | Pehle `!` evaluate hota hai: `![]` → `[]` truthy hai → `false` |
| 1 | `[] == false` | Ek side boolean: step 5, `false` → ToNumber → `0` |
| 2 | `[] == 0` | Object vs number: step 6, ToPrimitive(`[]`) → `valueOf` object deta hai → `toString` → `''` |
| 3 | `'' == 0` | String vs number: step 3, ToNumber(`''`) → `0` |
| 4 | `0 == 0` | Same type → **true** |

Ek array jo apne hi negation ke "barabar" hai. Koi magic nahi, bas `!` ne ToBoolean use kiya aur `==` ne ToNumber/ToPrimitive. Dono alag rules hain, isliye contradiction lagta hai.

```js run
const fmt = v => typeof v === 'string' ? `'${v}'` : String(v);
const show = (...exprs) => exprs.forEach(e => console.log(e.padEnd(24), '->', fmt((0, eval)(e))));

show('[] == ![]', '[] == false', '[0] == false', "'0' == false", "!!'0'", "'' == 0", "' \\n ' == 0");
show('null == undefined', 'null == 0', 'null == false', "undefined == ''", 'NaN == NaN');
show("[1, 2] == '1,2'", '[1] == 1', '[1] == [1]', "({}) == '[object Object]'", '1n == 1', "1n == '1'");
show("'true' == true", "'1' == true", '2 == true');
```

```output
[] == ![]                -> true
[] == false              -> true
[0] == false             -> true
'0' == false             -> true
!!'0'                    -> true
'' == 0                  -> true
' \n ' == 0              -> true
null == undefined        -> true
null == 0                -> false
null == false            -> false
undefined == ''          -> false
NaN == NaN               -> false
[1, 2] == '1,2'          -> true
[1] == 1                 -> true
[1] == [1]               -> false
({}) == '[object Object]' -> true
1n == 1                  -> true
1n == '1'                -> true
'true' == true           -> false
'1' == true              -> true
2 == true                -> false
```

`'true' == true` false hai, kyunki `true` → `1`, aur `'true'` → `NaN`. Aur `2 == true` bhi false (`true` → 1, 2 ≠ 1), jabki `if (2)` truthy hai. Kabhi `x == true` mat likho.

::: interview
"`==` kab use karna theek hai?" Ek hi idiom jo bahut codebases allow karte hain: **`x == null`**, jo `null` aur `undefined` dono pakadta hai aur kuch nahi (step 2 ki wajah se `0`, `''`, `false` nahi pakdega). ESLint ka `eqeqeq` rule isi liye `"smart"` aur `{ "null": "ignore" }` options deta hai. Baaki har jagah `===`. Ye jawab dikhata hai ki tumhe rule ka *reason* pata hai, sirf "hamesha === use karo" ratta nahi.
:::

## `===`, `Object.is` aur SameValueZero

`===` (IsStrictlyEqual) mein coercion nahi: type alag toh seedha false. Par do edge cases mein ye bhi "galat" lagta hai: `NaN === NaN` false hai, aur `+0 === -0` true. Isliye spec mein total **chaar** equality algorithms hain:

| Algorithm | Kahan use hota hai | Coercion | `NaN` vs `NaN` | `+0` vs `-0` |
|---|---|---|---|---|
| IsLooselyEqual | `==`, `!=` | Haan | false | true |
| IsStrictlyEqual | `===`, `!==`, `indexOf`, `lastIndexOf`, `switch` cases | Nahi | false | true |
| SameValue | `Object.is`, React ka state/deps compare (`useState` bailout, `useEffect` deps, `memo`) | Nahi | **true** | **false** |
| SameValueZero | `includes`, `Map`/`Set` keys, TypedArray `includes` | Nahi | **true** | true |

```js run
console.log(NaN === NaN, Object.is(NaN, NaN));
console.log(0 === -0, Object.is(0, -0));

const arr = [1, NaN, -0];
console.log(arr.indexOf(NaN), arr.includes(NaN));   // === vs SameValueZero
console.log(arr.indexOf(0), arr.includes(0));       // both treat -0 as 0

const set = new Set([NaN, NaN, 0, -0]);
console.log(set.size, [...set]);                    // one NaN, one zero
const m = new Map([[-0, 'zero']]);
console.log(m.get(0), [...m.keys()]);               // Map stores -0 as +0

switch (NaN) {
  case NaN: console.log('matched NaN'); break;
  default: console.log('switch uses ===, NaN never matches');
}
```

```output
false true
true false
-1 true
2 true
2 [ NaN, 0 ]
zero [ 0 ]
switch uses ===, NaN never matches
```

`-0` kahan se aata hai? `-1 * 0`, `Math.round(-0.4)`, `0 / -5`. Normally farak nahi padta (`-0 + 1 === 1`), par `1 / -0 === -Infinity`, aur kuch cases mein sign meaningful hai (direction/velocity). Detect karna ho toh `Object.is(x, -0)`. `JSON.stringify(-0)` bhi `'0'` deta hai.

::: tip
React state mein object mutate karke same reference `setState` karo toh re-render nahi hota, kyunki React `Object.is(old, new)` karta hai aur same reference true deta hai. Isi liye naya object/array banate hain (`{ ...state, x: 1 }`). Detail [react-02](#/topic/react-02) mein.
:::

Java se comparison: Java ka `==` primitives pe value, objects pe reference; `equals()` logical equality ([java-03](#/topic/java-03)). JS mein `===` bhi primitives pe value aur objects pe reference hai, par **JS mein `equals()` ka koi built-in equivalent nahi**. Do objects ki deep equality ke liye khud likho ya library (`lodash.isEqual`); aur `Map`/`Set` keys hamesha reference se match hoti hain, `hashCode/equals` override ka koi option nahi.

## Relational comparison: `<`, `>`, `<=`, `>=`

`<` ka algorithm (IsLessThan):

1. Dono pe ToPrimitive **hint number**.
2. **Dono strings** hain → lexicographic, UTF-16 code unit by code unit. Number conversion **nahi** hota.
3. Warna dono pe ToNumeric aur numeric compare. Koi `NaN` hua toh result `undefined`, jo `false` maana jaata hai.

Aur `a >= b` spec mein **`!(a < b)`** ki tarah define hai (NaN wale case ko chhod ke). Yahin se famous puzzle aata hai:

```js run
const show = (...exprs) => exprs.forEach(e => console.log(e.padEnd(22), '->', String((0, eval)(e))));

show('null >= 0', 'null > 0', 'null == 0');          // >= uses ToNumber, == has a null rule
show('undefined >= 0', 'undefined == 0', 'NaN <= NaN');
show("'10' < '9'", "10 < '9'", "'10' < 9", "'B' < 'a'", "'apple' < 'apricot'");
show('1 < 2 < 3', '3 > 2 > 1', "'a' < 'b' < 'c'");
show('[2] > 1', "[1, 2] < '1,3'");
```

```output
null >= 0              -> true
null > 0               -> false
null == 0              -> false
undefined >= 0         -> false
undefined == 0         -> false
NaN <= NaN             -> false
'10' < '9'             -> true
10 < '9'               -> false
'10' < 9               -> false
'B' < 'a'              -> true
'apple' < 'apricot'    -> true
1 < 2 < 3              -> true
3 > 2 > 1              -> false
'a' < 'b' < 'c'        -> false
[2] > 1                -> true
[1, 2] < '1,3'         -> true
```

- **`null >= 0` true, `null > 0` false, `null == 0` false**: relational operators `null` ko ToNumber karke `0` banate hain, toh `0 >= 0` true aur `0 > 0` false. Par `==` ka step 2 kehta hai `null` sirf `undefined` ke barabar hai. Do alag algorithms, isliye "zero se bada-ya-barabar par zero ke barabar nahi".
- `undefined` ToNumber pe `NaN` banta hai, toh har comparison false.
- **`'10' < '9'` true**: dono strings, toh character by character: `'1'` (code 49) `<` `'9'` (code 57). Ek side number ho (`10 < '9'`) toh numeric compare. Uppercase letters ke codes lowercase se chhote hain, isliye `'B' < 'a'`.
- **`3 > 2 > 1` false**: `(3 > 2)` → `true`, phir `true > 1` → `1 > 1` → false. `1 < 2 < 3` sirf sanyog se true hai (`true < 3`).
- `'a' < 'b' < 'c'`: `true < 'c'` → `1 < NaN` → false.

Iska sabse common production bug: **`Array.prototype.sort()` bina comparator ke elements ko string bana ke compare karta hai**.

```js run
console.log([10, 9, 1, 100, 25].sort());
console.log([10, 9, 1, 100, 25].sort((a, b) => a - b));
console.log(['b', 'B', 'a', 'A'].sort(), ['b', 'B', 'a', 'A'].sort((x, y) => x.localeCompare(y, 'en')));
```

```output
[ 1, 10, 100, 25, 9 ]
[ 1, 9, 10, 25, 100 ]
[ 'A', 'B', 'a', 'b' ] [ 'a', 'A', 'b', 'B' ]
```

Java ka `Collections.sort(List<Integer>)` natural order (numeric) use karta hai; JS ka default string order hai. Numbers ke liye hamesha `(a, b) => a - b`, aur human text ke liye `localeCompare` ya `Intl.Collator`.

## NaN checks: `isNaN` vs `Number.isNaN`

`NaN` ("Not a Number") ka `typeof` `'number'` hai, aur ye khud ke barabar bhi nahi. Check karne ke tareeke:

```js run
const show = (...exprs) => exprs.forEach(e => console.log(e.padEnd(26), '->', String((0, eval)(e))));

show("isNaN('abc')", "Number.isNaN('abc')");          // global isNaN coerces first
show("isNaN('')", "isNaN(' ')", 'isNaN([])', 'isNaN({})', 'isNaN(undefined)');
show('Number.isNaN(NaN)', "Number.isNaN(Number('abc'))", 'Object.is(NaN, NaN)');
show('[NaN].includes(NaN)', '[NaN].indexOf(NaN)', '[NaN].findIndex(Number.isNaN)');
```

```output
isNaN('abc')               -> true
Number.isNaN('abc')        -> false
isNaN('')                  -> false
isNaN(' ')                 -> false
isNaN([])                  -> false
isNaN({})                  -> true
isNaN(undefined)           -> true
Number.isNaN(NaN)          -> true
Number.isNaN(Number('abc')) -> true
Object.is(NaN, NaN)        -> true
[NaN].includes(NaN)        -> true
[NaN].indexOf(NaN)         -> -1
[NaN].findIndex(Number.isNaN) -> 0
```

- **Global `isNaN(x)`** pehle ToNumber karta hai: matlab "kya ye value number banne pe NaN ho jaayegi?". `isNaN('abc')` true (string NaN banegi), `isNaN('')` false (`''` → 0). Ye "valid number input hai?" ka sawaal bhi theek se answer nahi karta.
- **`Number.isNaN(x)`** (ES2015) coercion nahi karta: sirf tab true jab `x` sach mein `NaN` value hai. Hamesha yahi use karo.
- Purana trick: `x !== x` sirf NaN ke liye true hai.
- Input validate karna ho ("kya ye ek finite number hai?") toh `Number.isFinite(Number(s))` aur empty string alag se check karo (neeche explicit conversion section).

Similarly global `isFinite('12')` coerce karta hai (true), `Number.isFinite('12')` nahi (false).

## Floating point: `0.1 + 0.2`

JS ka `number` IEEE 754 64-bit double hai: **Java ka `double` bilkul yahi hai**, toh Java mein bhi `0.1 + 0.2` `0.30000000000000004` deta hai. Farak bas ye hai ki Java mein tum `int`/`long`/`BigDecimal` pe ja sakte ho, JS mein default sab double hai.

```js run
console.log(0.1 + 0.2, 0.1 + 0.2 === 0.3);
console.log(0.1 * 3, 1.1 * 3, 0.3 - 0.1);

const nearlyEqual = (a, b) => Math.abs(a - b) < Number.EPSILON * Math.max(1, Math.abs(a), Math.abs(b));
console.log(nearlyEqual(0.1 + 0.2, 0.3), Number.EPSILON);

console.log(Number.MAX_SAFE_INTEGER, Number.isSafeInteger(2 ** 53), 2 ** 53 === 2 ** 53 + 1);
console.log(9007199254740993);                         // not representable: prints its neighbour

const fromJavaBackend = JSON.parse('{"id": 9007199254740993, "idStr": "9007199254740993"}');
console.log(fromJavaBackend.id, fromJavaBackend.idStr);
```

```output
0.30000000000000004 false
0.30000000000000004 3.3000000000000003 0.19999999999999998
true 2.220446049250313e-16
9007199254740991 false true
9007199254740992
9007199254740992 9007199254740993
```

- `0.1` binary mein exactly represent nahi hota (jaise 1/3 decimal mein), toh chhoti rounding error aati hai. Floats ko `===` se compare mat karo; tolerance (`Number.EPSILON` relative) ke saath karo.
- **Safe integers**: 2^53 − 1 (`9007199254740991`) tak har integer exact hai. Usse upar gaps hain: `2 ** 53 === 2 ** 53 + 1` true!
- **Java backend wala real bug**: Java ka `long` id (jaise Snowflake-style 64-bit ids, [ID generation chapter](#/topic/hld-17)) JSON mein number bankar aaya toh `JSON.parse` use double mein daal ke **chupchaap badal deta hai**. Upar `...993` → `...992` ho gaya. Fix: backend pe badi ids **string** mein serialize karo (Jackson mein `@JsonSerialize(using = ToStringSerializer.class)` ya global config), aur frontend pe string hi rakho.

### `toFixed` aur rounding surprises

```js run
console.log((1.005).toFixed(2), (1.005).toPrecision(20));
console.log((8.345).toFixed(2), (1.45).toFixed(1), (2.5).toFixed(0));
console.log(Math.round(2.5), Math.round(-2.5), Math.round(-0.4));
console.log(typeof (1.5).toFixed(1));

const paise = [1999, 2999, 5];                         // money as integer paise
const total = paise.reduce((a, b) => a + b, 0);
console.log(total, (total / 100).toFixed(2));
console.log(new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(total / 100));
```

```output
1.00 1.0049999999999998934
8.35 1.4 3
3 -2 -0
string
5003 50.03
₹50.03
```

- `(1.005).toFixed(2)` `'1.00'` hai, `'1.01'` nahi, kyunki `1.005` asal mein `1.00499999...` store hota hai. `toFixed` bug nahi, stored value hi chhoti hai. Isi wajah se `(1.45).toFixed(1)` `'1.4'` (neeche store hua) jabki `(8.345).toFixed(2)` `'8.35'` (thoda upar store hua). Result decimal digits se nahi, binary value se tay hota hai.
- `toFixed` **string** return karta hai. `(price.toFixed(2) + tax)` phir concatenation ban jaata hai.
- `Math.round` `.5` pe **+Infinity ki taraf** round karta hai: `Math.round(-2.5)` `-2`. (Java ka `Math.round(-2.5)` bhi `-2` deta hai.) Aur `Math.round(-0.4)` `-0` deta hai.
- **Paisa**: Java mein `BigDecimal` use karte ho; JS mein built-in decimal type nahi hai. Common practice: **smallest unit (paise/cents) mein integers** rakho, display ke waqt `Intl.NumberFormat`. Badi rakam ya complex maths ke liye decimal library.

## BigInt

ES2020 ka `bigint` arbitrary-size integers deta hai: literal mein `n` suffix, ya `BigInt('...')`. Java ke `BigInteger` jaisa, par operators (`+ - * / % **`) seedhe kaam karte hain.

```js run
const big = 2n ** 64n;
console.log(typeof big, big, BigInt('9007199254740993') + 1n);
console.log(7n / 2n, -7n / 2n);                        // integer division truncates toward zero

const tryIt = (label, fn) => {
  try { console.log(label, '->', fn()); } catch (e) { console.log(label, '->', e.constructor.name + ': ' + e.message); }
};
tryIt('1n + 1', () => 1n + 1);
tryIt('Math.max(1n, 2n)', () => Math.max(1n, 2n));
tryIt('JSON.stringify({ id: 1n })', () => JSON.stringify({ id: 1n }));
tryIt('BigInt(1.5)', () => BigInt(1.5));
tryIt("BigInt('12px')", () => BigInt('12px'));

console.log(1n == 1, 1n === 1, 2n > 1, 0n ? 'truthy' : 'falsy');
console.log(Number(2n ** 64n), BigInt(Number.MAX_SAFE_INTEGER) + 2n);
console.log(new Set([1, 1n]).size);                    // different types: two keys
```

```output
bigint 18446744073709551616n 9007199254740994n
3n -3n
1n + 1 -> TypeError: Cannot mix BigInt and other types, use explicit conversions
Math.max(1n, 2n) -> TypeError: Cannot convert a BigInt value to a number
JSON.stringify({ id: 1n }) -> TypeError: Do not know how to serialize a BigInt
BigInt(1.5) -> RangeError: The number 1.5 cannot be converted to a BigInt because it is not an integer
BigInt('12px') -> SyntaxError: Cannot convert 12px to a BigInt
true false true falsy
18446744073709552000 9007199254740993n
2
```

Rules:

- **Number aur BigInt mix nahi hote** arithmetic mein: `1n + 1` `TypeError`. Explicit `Number(b)` ya `BigInt(n)` karo. Spec ne implicit conversion isliye band kiya kyunki dono taraf precision kho sakti hai.
- **Comparison mix ho sakta hai**: `1n == 1` true, `2n > 1` true. `===` false kyunki types alag.
- `/` integer division hai (truncate). `Math.*` BigInt nahi leta. Unary `+1n` bhi `TypeError`.
- `JSON.stringify` BigInt pe `TypeError` deta hai. Bheja chahiye toh string banao (`toJSON` ya replacer function).
- `BigInt(1.5)` `RangeError` (fraction allowed nahi) aur `BigInt('12px')` `SyntaxError` deta hai; `Number('12px')` ki tarah chupchaap `NaN` nahi.
- `0n` falsy hai. `typeof 1n === 'bigint'`.
- Use cases: 64-bit ids, crypto, exact big counters. Performance number se kam hai, toh har jagah nahi.

## `||`, `&&` aur `??`: operand return karte hain, boolean nahi

Java mein `||` aur `&&` sirf `boolean` lete aur dete hain. JS mein ye **operands mein se ek return karte hain**:

| Operator | Return karta hai | Short-circuit |
|---|---|---|
| `a \|\| b` | `a` agar truthy, warna `b` | `a` truthy toh `b` evaluate hi nahi |
| `a && b` | `a` agar falsy, warna `b` | `a` falsy toh `b` evaluate nahi |
| `a ?? b` (ES2020) | `a` agar **null/undefined nahi**, warna `b` | Same |

```js run
console.log(['hi' || 'default', '' || 'default', 0 || 42, null || undefined]);
console.log(['hi' && 'next', '' && 'next', 0 && 'next', 1 && 2 && 3]);

function connect(opts) {
  const retriesOr = opts.retries || 3;        // 0 is falsy -> silently becomes 3
  const retriesNc = opts.retries ?? 3;        // only null/undefined fall back
  const nameNc = opts.name ?? 'anonymous';
  return { retriesOr, retriesNc, nameNc };
}
console.log(connect({ retries: 0, name: '' }));
console.log(connect({}));

try {
  new Function('a', 'b', 'c', 'return a || b ?? c');   // mixing without parentheses
} catch (e) {
  console.log(e.constructor.name + ': ' + e.message);
}
console.log((null || undefined) ?? 'ok');
```

```output
[ 'hi', 'default', 42, undefined ]
[ 'next', '', 0, 3 ]
{ retriesOr: 3, retriesNc: 0, nameNc: '' }
{ retriesOr: 3, retriesNc: 3, nameNc: 'anonymous' }
SyntaxError: Unexpected token '??'
ok
```

- **`||` default values ka bug**: `0`, `''`, `false` valid values hain (0 retries, khaali naam, `false` flag), par `||` unhe bhi default se badal deta hai. Defaults ke liye **`??`** use karo.
- `??` ko `||`/`&&` ke saath bina parentheses mix karna **SyntaxError** hai; spec ne jaan-boojh ke precedence ka confusion block kiya.
- `&&` ka operand return React mein classic bug deta hai: `{items.length && <List />}` khaali array pe `0` render karta hai, kyunki `0 && ...` `0` return karta hai aur React numbers render karta hai. Fix: `{items.length > 0 && <List />}`.
- `?.` (optional chaining) aur logical assignment (`??=`, `||=`) [js-09](#/topic/js-09) mein hain.

## Explicit conversion: best practices

Implicit coercion se bachne ka tareeka: **convert explicitly, at the boundary** (input aate hi), phir andar typed values ke saath kaam karo.

### String → number

| Tareeka | `'42'` | `'42px'` | `''` | `' '` | `'0x1F'` | `'1e3'` | Note |
|---|---|---|---|---|---|---|---|
| `Number(s)` | 42 | NaN | **0** | **0** | 31 | 1000 | Poori string valid honi chahiye |
| `+s` | 42 | NaN | 0 | 0 | 31 | 1000 | `Number(s)` jaisa, chhota |
| `parseInt(s, 10)` | 42 | **42** | NaN | NaN | 0 | 1 | Shuru se jitne digits mile, baaki ignore |
| `parseFloat(s)` | 42 | 42 | NaN | NaN | 0 | 1000 | Decimal + exponent samajhta hai |

```js run
console.log(Number('42px'), parseInt('42px', 10), parseFloat('3.14abc'), parseInt('abc', 10));
console.log(Number(''), parseInt('', 10));                           // the empty-input trap
console.log(parseInt('0x1F'), parseInt('1F', 16), parseInt('101', 2), parseInt('08', 10));
console.log(parseInt(0.0000005), String(0.0000005));                 // parseInt stringifies first
console.log(['1', '2', '3'].map(parseInt));                           // (value, index) -> radix = index
console.log(['1', '2', '3'].map(Number), ['1', '2', '3'].map(s => parseInt(s, 10)));

function parseQty(raw) {                                             // validate at the boundary
  if (raw.trim() === '') return { ok: false, why: 'empty' };
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 0) return { ok: false, why: `not a non-negative integer: ${raw}` };
  return { ok: true, n };
}
console.log(parseQty('3'), parseQty(''), parseQty('2.5'), parseQty('3abc'));
```

```output
NaN 42 3.14 NaN
0 NaN
31 31 5 8
5 5e-7
[ 1, NaN, NaN ]
[ 1, 2, 3 ] [ 1, 2, 3 ]
{ ok: true, n: 3 } { ok: false, why: 'empty' } { ok: false, why: 'not a non-negative integer: 2.5' } { ok: false, why: 'not a non-negative integer: 3abc' }
```

- **`Number('')` 0 hai**: khaali form field "0" ban jaata hai. Empty ko pehle alag check karo.
- **`parseInt` ko hamesha radix do**. ES5 se `'08'` octal nahi hota, par `'0x1F'` hex parse hota hai; radix dene se intent clear rehta hai.
- `parseInt` pehle argument ko **string banata hai**: `0.0000005` → `'5e-7'` → `5`. Numbers ko truncate karne ke liye `Math.trunc`, `parseInt` nahi.
- `['1','2','3'].map(parseInt)`: `map` callback ko `(value, index, array)` deta hai, toh calls hain `parseInt('1', 0)` (radix 0 = default 10 → 1), `parseInt('2', 1)` (radix 1 invalid → NaN), `parseInt('3', 2)` (binary mein '3' digit nahi → NaN).
- Java ka `Integer.parseInt("42px")` `NumberFormatException` phenkta hai; JS chupchaap `NaN` ya partial number deta hai. Isliye validation khud karo (`Number.isInteger`, `Number.isFinite`).

### Value → string aur boolean

```js run
const values = [42, null, undefined, true, [1, 2]];
console.log(values.map(v => String(v)));
console.log(values.map(v => `${v}`));
for (const v of [null, undefined]) {
  try { v.toString(); } catch (e) { console.log(e.constructor.name + ': ' + e.message); }
}
console.log((255).toString(16), (255).toString(2), (0.5).toString(2));

console.log(Boolean('false'), !!'false', !!0, !!'0', JSON.parse('false'));
```

```output
[ '42', 'null', 'undefined', 'true', '1,2' ]
[ '42', 'null', 'undefined', 'true', '1,2' ]
TypeError: Cannot read properties of null (reading 'toString')
TypeError: Cannot read properties of undefined (reading 'toString')
ff 11111111 0.1
true true false true false
```

- **`String(x)`** sabse safe: `null`/`undefined` pe bhi chalta hai aur Symbol bhi explicit convert karta hai. `x.toString()` `null`/`undefined` pe crash karta hai, par radix deta hai (`(255).toString(16)`). Template literal Symbol pe phenkta hai.
- **`Boolean(x)` aur `!!x`** same hain. `'false'` string truthy hai; string se boolean chahiye toh `s === 'true'` ya `JSON.parse(s)`.

## Object keys vs `Map` keys

Plain object ki property keys sirf **string ya symbol** hoti hain. Koi aur cheez key banao toh ToPropertyKey usse **string** bana deta hai:

```js run
const cache = {};
const userA = { id: 1 };
const userB = { id: 2 };
cache[userA] = 'data for A';
cache[userB] = 'data for B';                         // same key '[object Object]': overwrites A
console.log(cache[userA], Object.keys(cache));

const nums = {};
nums[1] = 'one';
nums['1'] = 'string one';                            // same key '1'
nums[true] = 'yes';
nums[null] = 'nothing';
console.log(nums, Object.keys(nums));

const m = new Map();
m.set(userA, 'data for A').set(userB, 'data for B').set(1, 'number 1').set('1', 'string 1');
console.log(m.get(userA), m.get({ id: 1 }), m.get(1), m.get('1'), m.size);

const id = Symbol('id');
const withSym = { [id]: 7, name: 'x' };
console.log(Object.keys(withSym), withSym[id]);
```

```output
data for B [ '[object Object]' ]
{ '1': 'string one', true: 'yes', null: 'nothing' } [ '1', 'true', 'null' ]
data for A undefined number 1 string 1 4
[ 'name' ] 7
```

- `cache[userA]` aur `cache[userB]` dono `'[object Object]'` key pe gaye, toh B ne A ko overwrite kiya. Objects ko key banana hai toh **`Map`** (ya garbage collection-friendly cache ke liye `WeakMap`, [js-09](#/topic/js-09)).
- `obj[1]` aur `obj['1']` same key hain; arrays ke indexes bhi asal mein string keys hain (`Object.keys([10, 20])` → `['0', '1']`).
- `Map` keys SameValueZero se compare hoti hain: `1` aur `'1'` alag, aur objects **reference** se. `m.get({ id: 1 })` `undefined` hai kyunki woh naya object hai. Java ke `HashMap` jaisa `equals/hashCode` override ka koi tareeka nahi ([java-07](#/topic/java-07)); content-based key chahiye toh khud string key banao (`` `${user.id}` ``).

## Classic puzzles: ek saath

Ab saare rules ek saath. Har line pe pehle khud socho, phir output dekho. `eval` yahan sirf isliye hai taaki label aur code bilkul same rahein.

```js run
const fmt = v => typeof v === 'string' ? `'${v}'` : Object.is(v, -0) ? '-0'
  : Array.isArray(v) ? `[${v.join(', ')}]` : String(v);
const show = (...exprs) => exprs.forEach(e => console.log(e.padEnd(26), '->', fmt((0, eval)(e))));

show('[] + {}', '[] + []', '{} + []', '({} + [])', '{} + {}', '({}) + ({})');
show("'5' - 3", "'5' + 3", "'5' - - '2'", "'b' + 'a' + +'a' + 'a'");
show('true + true', 'true + false', 'true == 1', 'true === 1');
show('[] == false', "'' == 0", "'0' == ''", "0 == '0'");
show('null + 1', 'undefined + 1', "null + ''", '[] + null + 1');
show('[1, 2, 3] + [4, 5]', '[,] + [,,]', '[] - 1', '[5] * [2]');
show('Math.max()', 'Math.min()', 'Math.max() < Math.min()');
show('typeof NaN', 'typeof typeof 1', '0.1 + 0.2 === 0.3', '9007199254740992 + 1');
```

```output
[] + {}                    -> '[object Object]'
[] + []                    -> ''
{} + []                    -> 0
({} + [])                  -> '[object Object]'
{} + {}                    -> NaN
({}) + ({})                -> '[object Object][object Object]'
'5' - 3                    -> 2
'5' + 3                    -> '53'
'5' - - '2'                -> 7
'b' + 'a' + +'a' + 'a'     -> 'baNaNa'
true + true                -> 2
true + false               -> 1
true == 1                  -> true
true === 1                 -> false
[] == false                -> true
'' == 0                    -> true
'0' == ''                  -> false
0 == '0'                   -> true
null + 1                   -> 1
undefined + 1              -> NaN
null + ''                  -> 'null'
[] + null + 1              -> 'null1'
[1, 2, 3] + [4, 5]         -> '1,2,34,5'
[,] + [,,]                 -> ','
[] - 1                     -> -1
[5] * [2]                  -> 10
Math.max()                 -> -Infinity
Math.min()                 -> Infinity
Math.max() < Math.min()    -> true
typeof NaN                 -> 'number'
typeof typeof 1            -> 'string'
0.1 + 0.2 === 0.3          -> false
9007199254740992 + 1       -> 9007199254740992
```

Jo explain karna mushkil lage:

| Expression | Kyun |
|---|---|
| `{} + []` → `0` | Statement ke **shuru** mein `{}` empty **block** hai, object nahi. Bacha `+[]` → `+''` → `0`. Parentheses mein (`({} + [])`) woh object literal hai → `'[object Object]'` |
| `{} + {}` → `NaN` | Pehla `{}` block, bacha `+{}` → `+'[object Object]'` → NaN. Browser consoles aksar input ko expression maan ke wrap karte hain, toh wahan `'[object Object][object Object]'` dikh sakta hai |
| `'5' - - '2'` → `7` | Unary minus: `-'2'` → `-2`, phir `'5' - (-2)` → `5 + 2` |
| `'b' + 'a' + +'a' + 'a'` → `'baNaNa'` | `+'a'` unary plus → `NaN`, string mein `'NaN'` |
| `'0' == ''` → false, par `0 == '0'` aur `0 == ''` true | `==` transitive nahi hai: dono strings hain toh seedha string compare |
| `[] + null + 1` → `'null1'` | `[] + null` → `'' + 'null'` (ek side string) → `'null'`, phir `'null' + 1` |
| `[,] + [,,]` → `','` | `[,]` ek hole wala array (length 1) → `''`; `[,,]` length 2 → `','` |
| `Math.max()` → `-Infinity` | Khaali `max` ka identity value `-Infinity` hai (koi bhi number usse bada), `min` ka `Infinity` |
| `9007199254740992 + 1` → `9007199254740992` | 2^53 + 1 representable nahi, round hokar wapas 2^53 |

## Production mein coercion kahan kaatta hai

| Jagah | Bug | Fix |
|---|---|---|
| Form input, query string, `URLSearchParams`, `dataset` | `qty + 1` → `'21'` | Boundary pe `Number()` + validation |
| `localStorage` / cookies | `'false'` truthy | `=== 'true'` ya `JSON.parse` |
| Default values | `limit \|\| 20` ne `0` kha liya | `??` |
| Sorting | `[10, 9, 1].sort()` → `[1, 10, 9]` | Comparator `(a, b) => a - b` |
| Java `long` ids JSON mein | 2^53 ke upar precision loss | Ids string mein bhejo |
| Money | `0.1 + 0.2`, `toFixed` rounding | Paise integers + `Intl.NumberFormat` |
| Object as cache key | Saari keys `'[object Object]'` | `Map` / `WeakMap` |
| React `{count && ...}` | `0` render hota hai | `count > 0 && ...` |
| Equality | `x == true` | `===`, ya sirf `x == null` idiom |

## Interview traps: "kya hoga?"

Pehle khud socho, phir answer padho.

### Trap 1: `if` aur `==` ek doosre ke against

```js run
const values = [[], '0', 'false', ' '];
for (const v of values) {
  const label = JSON.stringify(v).padEnd(8);
  console.log(label, 'if(v):', v ? 'yes' : 'no ', ' v == false:', v == false);
}
```

**Answer:**

```output
[]       if(v): yes  v == false: true
"0"      if(v): yes  v == false: true
"false"  if(v): yes  v == false: false
" "      if(v): yes  v == false: true
```

`[]` aur `'0'` truthy bhi hain aur `== false` bhi. `if` ToBoolean use karta hai (falsy list mein nahi → truthy), jabki `== false` boolean ko `0` banata hai aur doosri side ko number: `[]` → `''` → 0, `'0'` → 0. `'false'` → NaN aur `' '` → 0 (whitespace trim hokar `''`). Isliye `' ' == false` bhi true hai. Moral: `x == false` aur `!x` alag questions hain.

### Trap 2: numbers ka sort

```js run
const scores = [100, 25, 3, 1000, 7];
const sorted = scores.sort();
console.log(sorted, sorted === scores);
```

**Answer:**

```output
[ 100, 1000, 25, 3, 7 ] true
```

Default comparator elements ko **string** bana ke compare karta hai: `'1000' < '25'` kyunki `'1' < '2'`. Aur `sort` **in-place** hai: same array return karta hai, original badal gaya. Fix: `scores.toSorted((a, b) => a - b)` (ES2023, copy deta hai) ya `[...scores].sort((a, b) => a - b)`.

### Trap 3: `parseInt` aur `map`

```js run
console.log(['10', '10', '10', '10'].map(parseInt));
```

**Answer:**

```output
[ 10, NaN, 2, 3 ]
```

Calls: `parseInt('10', 0)` → radix 0 matlab default 10 → `10`; `parseInt('10', 1)` → radix 1 invalid → `NaN`; `parseInt('10', 2)` → binary `10` → `2`; `parseInt('10', 3)` → base 3 → `3`. `map` index ko radix bana deta hai. Fix: `.map(Number)` ya `.map(s => parseInt(s, 10))`.

### Trap 4: default value aur `0`

```js run
function paginate(page, size) {
  page = page || 1;
  size = size ?? 20;
  return `page=${page} size=${size}`;
}
console.log(paginate(0, 0));
console.log(paginate(undefined, null));
console.log(paginate('', ''));
```

**Answer:**

```output
page=1 size=0
page=1 size=20
page=1 size=
```

`page || 1` ne valid `0` ko `1` bana diya; `size ?? 20` ne `0` rakha. Teesri line: `'' || 1` → `1`, par `'' ?? 20` → `''` (empty string null/undefined nahi hai), toh `size=` khaali. Agar `''` bhi reject karna hai toh woh validation ka kaam hai, `??` ka nahi.

### Trap 5: string concatenation ka order

```js run
const qty = '2';          // came from an <input>
const price = 50;
console.log('Total: ' + qty * price + 10);
console.log('Total: ' + (qty * price + 10));
console.log(qty * price + 10 + ' total');
console.log(qty + price + 10);
```

**Answer:**

```output
Total: 10010
Total: 110
110 total
25010
```

Pehli line: `*` pehle (`2 * 50 = 100`), phir left to right `'Total: ' + 100` → string, phir `+ 10` concatenate: `'Total: 10010'`. Parentheses se maths pehle. Teesri line mein string end mein hai, toh `110` pehle bana. Chauthi: `'2' + 50` → `'250'`, phir `'25010'`.

### Trap 6: Java backend ki id

```js run
const body = '{"orderId": 1234567890123456789, "amount": 0.1}';
const order = JSON.parse(body);
console.log(order.orderId, order.orderId === 1234567890123456789);
console.log(String(order.orderId) === '1234567890123456789');
console.log(order.amount * 3);
```

**Answer:**

```output
1234567890123456800 true
false
0.30000000000000004
```

`1234567890123456789` 2^53 se bada hai, toh `JSON.parse` use nearest double `1234567890123456800` bana deta hai (console aisi value ko shortest round-trip digits ke saath dikhata hai). Dilchasp: `order.orderId === 1234567890123456789` **true** hai, kyunki code wala literal bhi wahi rounding se guzra. Bug tab dikhta hai jab ye id wapas server ko bhejo ya string se compare karo: server ko galat order milega. Fix: backend id string mein bheje.

### Trap 7: `Object.is` vs `===` vs `includes`

```js run
const xs = [NaN, -0];
console.log(xs.indexOf(NaN), xs.includes(NaN), xs.findIndex(x => Object.is(x, NaN)));
console.log(xs.indexOf(0), xs.includes(0), xs.findIndex(x => Object.is(x, 0)));
console.log(new Set(xs).has(0), Object.is(-0 + 0, 0));
```

**Answer:**

```output
-1 true 0
1 true -1
true true
```

`indexOf` `===` use karta hai: NaN kabhi nahi milta (`-1`), par `-0` ko `0` maan leta hai (`1`). `includes` SameValueZero: NaN milta hai aur `-0`/`0` same. `Object.is` (SameValue) sabse strict: `-0` aur `0` alag, toh last `findIndex` `-1`. `Set` bhi SameValueZero hai. Aur `-0 + 0` `+0` deta hai.

### Trap 8: object keys ki takkar

```js run
const a = { name: 'a' };
const b = { name: 'b' };
const visits = {};
visits[a] = 1;
visits[b] = 2;
console.log(visits[a], Object.keys(visits).length);

const arr = [];
arr['2'] = 'x';
console.log(arr.length, arr);
```

**Answer:**

```output
2 1
3 [ <2 empty items>, 'x' ]
```

`a` aur `b` dono `'[object Object]'` key bane, toh `visits[a]` `2` deta hai aur sirf ek key hai. Doosra part: `'2'` ek valid array index hai (key string hi hoti hai), toh `arr['2'] = 'x'` `arr[2]` set karta hai aur length `3` ho jaati hai, pehle do slots khaali ("empty items"). Objects ko key banana ho toh `Map`.

::: card
@q JS mein kitne types hain? `typeof null` `'object'` kyun hai?
@a 8 types: 7 primitives (`undefined`, `null`, `boolean`, `number`, `bigint`, `string`, `symbol`) aur `object`. `typeof null === 'object'` pehli implementation ka bug hai (object ka type tag 0 tha aur null ka pointer bhi 0), jo web compatibility ki wajah se kabhi fix nahi hua. Null check `x === null` se, array check `Array.isArray` se.
:::

::: card
@q Undeclared variable pe `typeof` kya deta hai, aur TDZ wale `let` pe?
@a Undeclared pe `'undefined'`, koi error nahi (isi se `typeof window !== 'undefined'` check chalta hai). Par `let`/`const` jo declare hai aur abhi TDZ mein hai, us pe `typeof` bhi `ReferenceError` phenkta hai. Functions ke liye `'function'`, classes bhi `'function'`.
:::

::: card
@q Primitive pe method kaise chalta hai (`'abc'.length`)? `new Number(5)` kyun avoid karte hain?
@a Autoboxing: property access pe engine temporary wrapper object banata hai, method chalata hai, wrapper phenk deta hai. Isliye primitive pe property set karna (sloppy mode mein) chupchaap kho jaata hai, strict mode mein `TypeError`. `new Number(5)` object hai: `typeof` `'object'`, `===` 5 se false, aur `new Boolean(false)` truthy. Conversion ke liye bina `new` ke `Number(x)`.
:::

::: card
@q ToPrimitive kya hai aur hints kaun se hain?
@a Object ko primitive banane wala abstract operation. Teen hints: `number` (maths, `<`, `Number()`) → pehle `valueOf` phir `toString`; `string` (template literal, `String()`, property key) → pehle `toString`; `default` (binary `+`, `==`) → number jaisa, sivaye `Date` ke (string jaisa). Jo pehla primitive de woh answer; dono object dein toh `TypeError`. `Symbol.toPrimitive` method ho toh woh sab override karta hai aur hint seedha leta hai.
:::

::: card
@q `[]`, `[5]`, `[1,2]`, `{}`, `null`, `undefined`, `''` ka ToNumber kya hai?
@a `[]` → `''` → 0; `[5]` → `'5'` → 5; `[1,2]` → `'1,2'` → NaN; `{}` → `'[object Object]'` → NaN; `null` → 0; `undefined` → NaN; `''` aur whitespace-only → 0. `'12px'` → NaN (poori string valid number honi chahiye).
:::

::: card
@q Falsy values kaun si hain?
@a Sirf 8: `false`, `0`, `-0`, `0n`, `''`, `null`, `undefined`, `NaN` (plus browser ka legacy `document.all`). Baaki sab truthy: `'0'`, `'false'`, `' '`, `[]`, `{}`, `new Boolean(false)`, functions. Isliye array empty check `arr.length === 0` se.
:::

::: card
@q Binary `+` kaise decide karta hai ki add karna hai ya concatenate?
@a Pehle dono operands pe ToPrimitive (default hint). Phir agar koi bhi string hai toh dono ko string bana ke concatenate, warna ToNumeric karke add. Evaluation left to right: `1 + 2 + '3'` = `'33'`, `'1' + 2 + 3` = `'123'`. `- * / %` hamesha numeric hain, isliye `'5' - 3` = 2.
:::

::: card
@q `==` ka algorithm short mein batao.
@a Same type → `===`. `null`/`undefined` sirf ek-doosre ke barabar. Number vs string → string ko number. Boolean ho toh boolean ko number (doosri side ko boolean nahi). Object vs primitive → object pe ToPrimitive. BigInt vs number → mathematically. Baaki false. Do objects hamesha reference se.
:::

::: card
@q `[] == ![]` true kyun hai?
@a `![]` → `[]` truthy → `false`. `[] == false` → boolean ko number: `[] == 0`. Object vs number → ToPrimitive(`[]`) = `''`: `'' == 0`. String vs number → `0 == 0` → true. `!` ToBoolean use karta hai aur `==` ToNumber/ToPrimitive, isliye contradiction jaisa lagta hai.
:::

::: card
@q `==` kabhi use karna chahiye?
@a Ek accepted idiom: `x == null`, jo `null` aur `undefined` dono pakadta hai aur `0`/`''`/`false` nahi. ESLint `eqeqeq` ka `smart` option isi ko allow karta hai. Baaki har jagah `===`. `x == true` kabhi nahi: `2 == true` false hai aur `'true' == true` bhi false.
:::

::: card
@q JS ke 4 equality algorithms aur unke use?
@a IsLooselyEqual (`==`, coercion). IsStrictlyEqual (`===`, `indexOf`, `switch`): NaN ≠ NaN, +0 = -0. SameValue (`Object.is`, React state/deps): NaN = NaN, +0 ≠ -0. SameValueZero (`includes`, `Map`/`Set` keys): NaN = NaN, +0 = -0. Isliye `[NaN].includes(NaN)` true par `indexOf` -1.
:::

::: card
@q `null >= 0` true hai par `null == 0` false. Kyun?
@a Relational operators ToNumber use karte hain: `null` → 0, toh `0 >= 0` true (aur `>=` spec mein `!(a < b)` hai). `==` ka special rule hai ki `null` sirf `null`/`undefined` ke barabar hai, toh `null == 0` false. `null > 0` bhi false. `undefined` → NaN, toh har comparison false.
:::

::: card
@q `'10' < '9'` true kyun hai, aur `[10, 9, 1].sort()` kya deta hai?
@a Dono strings hon toh comparison lexicographic hai (UTF-16 code units): `'1'` < `'9'`. Ek side number ho toh numeric. `sort()` bina comparator ke elements ko string bana ke compare karta hai: `[1, 10, 9]`, aur in-place sort karta hai. Numbers ke liye `(a, b) => a - b`, text ke liye `localeCompare`.
:::

::: card
@q `isNaN` aur `Number.isNaN` mein farak?
@a Global `isNaN(x)` pehle ToNumber karta hai: `isNaN('abc')` true, `isNaN('')` false (`''` → 0). `Number.isNaN(x)` coercion nahi karta, sirf asli `NaN` value pe true. Hamesha `Number.isNaN`; ya `Object.is(x, NaN)`, ya `x !== x`. `includes` NaN dhoondh leta hai, `indexOf` nahi.
:::

::: card
@q `0.1 + 0.2 !== 0.3` kyun hai, aur safe integer kya hai?
@a JS number IEEE 754 double hai (Java ka `double`); 0.1 binary mein exact nahi, toh `0.30000000000000004`. Compare tolerance se (`Number.EPSILON` relative). 2^53 − 1 (`Number.MAX_SAFE_INTEGER`) tak integers exact hain; upar gaps, `2**53 === 2**53 + 1` true. Java `long` ids JSON number mein aayein toh precision loss: unhe string mein bhejo.
:::

::: card
@q BigInt ke rules kya hain?
@a `typeof` `'bigint'`, literal `10n`. Number ke saath arithmetic mix `TypeError` (`1n + 1`), explicit convert karo. Comparison mix chalta hai (`1n == 1` true, `===` false). `/` truncate karta hai, `Math.*` aur unary `+` support nahi, `JSON.stringify` `TypeError`. `0n` falsy. Use: 64-bit ids, exact big integers.
:::

::: card
@q `||` aur `??` mein farak? `&&` kya return karta hai?
@a `||` aur `&&` boolean nahi, operand return karte hain: `a || b` pehla truthy (ya last), `a && b` pehla falsy (ya last). `a ?? b` sirf `null`/`undefined` pe `b` deta hai, toh `0`, `''`, `false` valid rehte hain; defaults ke liye `??`. `??` ko `||`/`&&` ke saath bina parentheses mix karna SyntaxError. React mein `{count && <X/>}` `0` render karta hai.
:::

::: card
@q `Number(s)` vs `parseInt(s)` vs unary `+`?
@a `Number`/`+` poori string ko number maante hain: `'42px'` → NaN, par `''` → 0 (trap). `parseInt(s, 10)` shuru se digits padhta hai: `'42px'` → 42, `''` → NaN, aur pehle argument ko string banata hai (`parseInt(0.0000005)` = 5). Radix hamesha do. `['1','2','3'].map(parseInt)` = `[1, NaN, NaN]` kyunki index radix ban jaata hai.
:::

::: card
@q Object ko plain object ki key banao toh kya hota hai?
@a Object keys sirf string/symbol hain, toh object ToPropertyKey se `'[object Object]'` ban jaata hai: saare objects ek hi key pe collide. `obj[1]` aur `obj['1']` bhi same key. Objects ko key banana ho toh `Map` (reference identity, SameValueZero) ya `WeakMap`. Java jaisa `equals/hashCode` override JS `Map` mein nahi hota.
:::

::: quiz
@q `[] == ![]` ka result aur pehla step kya hai?
@options
- `false`, kyunki array khud ke negation ke barabar nahi ho sakta
- `true`; pehle `![]` evaluate hota hai jo `false` deta hai
- `true`; pehle `[]` boolean `true` banta hai
- `TypeError`
@answer 2
@explain `![]` → `false` (array truthy hai). Phir `[] == false` → `[] == 0` → `'' == 0` → `0 == 0` → true. `==` boolean ko number banata hai, array ko boolean nahi.
:::

::: quiz
@q `const o = { valueOf() { return 42; }, toString() { return 'obj'; } };` `` `${o}` `` aur `o + ''` kya denge?
@options
- `'obj'` aur `'obj'`
- `'42'` aur `'42'`
- `'obj'` aur `'42'`
- `'42'` aur `'obj'`
@answer 3
@explain Template literal hint `string` bhejta hai → `toString` pehle → `'obj'`. Binary `+` hint `default` bhejta hai → `valueOf` pehle → 42, phir string concat → `'42'`.
:::

::: quiz
@q Inme se kaunsa falsy hai?
@options
- `'0'`
- `[]`
- `0n`
- `new Boolean(false)`
@answer 3
@explain Falsy list: `false`, `0`, `-0`, `0n`, `''`, `null`, `undefined`, `NaN`. `'0'` non-empty string hai, `[]` aur `new Boolean(false)` objects hain, teeno truthy.
:::

::: quiz
@q `null >= 0`, `null > 0`, `null == 0` ke results kya hain?
@options
- true, false, false
- true, false, true
- false, false, false
- true, true, false
@answer 1
@explain Relational operators `null` ko 0 banate hain: `0 >= 0` true, `0 > 0` false. `==` ka rule: `null` sirf `null`/`undefined` ke barabar, toh false.
:::

::: quiz
@q `[NaN].indexOf(NaN)` aur `[NaN].includes(NaN)`?
@options
- `0` aur `true`
- `-1` aur `false`
- `-1` aur `true`
- `0` aur `false`
@answer 3
@explain `indexOf` IsStrictlyEqual (`===`) use karta hai jisme NaN khud ke barabar nahi. `includes` SameValueZero use karta hai jisme NaN, NaN ke barabar hai.
:::

::: quiz
@q `function f(n) { return n || 10; }` aur `function g(n) { return n ?? 10; }`. `f(0)` aur `g(0)`?
@options
- 0 aur 0
- 10 aur 10
- 10 aur 0
- 0 aur 10
@answer 3
@explain `||` har falsy value pe fallback leta hai, aur 0 falsy hai. `??` sirf `null`/`undefined` pe, toh 0 rehta hai.
:::

::: quiz
@q `['1', '2', '3'].map(parseInt)` kya deta hai?
@options
- `[1, 2, 3]`
- `[1, NaN, NaN]`
- `[NaN, NaN, NaN]`
- `[1, 2, NaN]`
@answer 2
@explain `map` `(value, index)` pass karta hai: `parseInt('1', 0)` = 1 (radix 0 = default), `parseInt('2', 1)` = NaN (invalid radix), `parseInt('3', 2)` = NaN ('3' binary digit nahi).
:::

::: quiz
@q `1n + 1` kya karega?
@options
- `2n`
- `2`
- `'1n1'`
- `TypeError`, kyunki BigInt aur Number arithmetic mein mix nahi hote
@answer 4
@explain Spec ne implicit BigInt/Number mixing band ki hai kyunki dono taraf precision ja sakti hai. `1n + BigInt(1)` ya `Number(1n) + 1` likho. Comparison (`1n == 1`) mix ho sakta hai.
:::

::: quiz
@q `const c = {}; c[{ id: 1 }] = 'a'; c[{ id: 2 }] = 'b';` Ab `Object.keys(c)`?
@options
- `['[object Object]']`
- `['{ id: 1 }', '{ id: 2 }']`
- `['1', '2']`
- `[]`, kyunki object key nahi ban sakta
@answer 1
@explain Plain object ki keys string/symbol hoti hain; object key ToString se `'[object Object]'` banti hai, toh doosra assignment pehle ko overwrite karta hai. Object keys ke liye `Map`.
:::

::: quiz
@q `'5' + 3` aur `'5' - 3`?
@options
- `8` aur `2`
- `'53'` aur `2`
- `'53'` aur `'2'`
- `8` aur `'2'`
@answer 2
@explain Binary `+` mein koi operand string ho toh concatenation: `'53'`. `-` sirf numeric hai, toh `'5'` → 5 aur result number `2`.
:::
