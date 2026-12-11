# Prototypes & inheritance

Java mein inheritance ka matlab hai `class Dog extends Animal`: compiler class hierarchy banata hai, aur har object apni class ka blueprint follow karta hai. JavaScript mein `class` keyword hai, `extends` hai, `super` hai, sab Java jaisa dikhta hai, par andar ka engine bilkul alag hai. JS mein **objects doosre objects se seedha link hote hain**, aur jo property object ke paas nahi hoti, woh us link ke through dhoondhi jaati hai. Isi link ko prototype kehte hain. Frontend interviews mein "`__proto__` aur `prototype` mein farak batao", "`new` khud implement karo", "`instanceof` kaise kaam karta hai" jaise sawaal yahin se aate hain. Aage: `[[Prototype]]` vs `.prototype` vs `__proto__`, prototype chain pe read aur write kaise kaam karte hain (shadowing aur uske exceptions), `Object.create` aur `Object.create(null)`, constructor functions aur `new` ke 4 steps (apna `myNew` likhenge), `constructor` property, methods prototype pe kyun, `class` ko desugar karke dekhna, `extends`/`super`, static inheritance, private `#fields`, getters/setters, `instanceof` (apna `myInstanceOf` bhi), `in` vs `hasOwnProperty` vs `Object.hasOwn`, `for...in`, `setPrototypeOf` slow kyun hai, `Array`/`Error` ko extend karna, mixins, prototype pollution, Java se comparison, aur 10 "kya hoga?" traps. Saare runnable examples Node 22 pe chalaye gaye hain.

## Class-based vs prototype-based: ek line mein farak

Java mein class ek **blueprint** hai: `new Dog()` blueprint se ek object banata hai, aur methods class ke saath compile time pe fix hain. JS mein koi alag "class" cheez nahi hai, sirf objects hain. Ek object doosre object ko apna **prototype** bana sakta hai: agar property khud ke paas na mile, toh engine prototype se poochta hai, phir uske prototype se, aur aage. Isse **delegation** kehte hain: property copy nahi hoti, request aage forward hoti hai.

```js run
const animal = {
  eats: true,
  describe() {
    return this.name + ' eats? ' + this.eats;
  },
};

const dog = Object.create(animal);   // dog's prototype is animal
dog.name = 'Tommy';

console.log(dog.describe());                     // describe found on animal, this = dog
console.log(Object.keys(dog));                   // dog's OWN properties only
console.log(Object.getPrototypeOf(dog) === animal);

animal.sleeps = true;                            // add to the prototype later...
console.log(dog.sleeps);                         // ...dog sees it immediately: delegation, not copying
```

```output
Tommy eats? true
[ 'name' ]
true
true
```

Last line important hai: `dog` banne ke **baad** `animal` pe property add ki, aur `dog` ko turant dikh gayi. Copy hota toh nahi dikhti. Aur `describe` `animal` pe mila, par `this` `dog` hai, kyunki call `dog.describe()` thi (implicit binding, [this chapter](#/topic/js-03)).

## `[[Prototype]]`, `.prototype` aur `__proto__`

Ye teen naam sabko confuse karte hain. Ek-ek karke:

| Naam | Kya hai | Kiske paas hota hai | Kaise padho/likho |
|---|---|---|---|
| `[[Prototype]]` | Spec ka **internal slot**: object ka asli prototype link | Har object ke paas (value object ya `null`) | `Object.getPrototypeOf(o)` / `Object.setPrototypeOf(o, p)` |
| `__proto__` | `Object.prototype` pe ek **getter/setter** jo `[[Prototype]]` expose karta hai | Jo objects `Object.prototype` se inherit karte hain | `o.__proto__` (legacy; spec ke Annex B mein, sirf web compatibility ke liye) |
| `.prototype` | Ek **normal property** jo functions pe hoti hai | Normal functions aur classes (arrow aur methods pe nahi) | `Fn.prototype`: yahi object `new Fn()` se bane objects ka `[[Prototype]]` banta hai |

Ek line mein: **`.prototype` function ki property hai jo future instances ka `[[Prototype]]` banegi. `__proto__` kisi bhi object ka current `[[Prototype]]` dikhane ka purana raasta hai.**

```js run
function User(name) {
  this.name = name;
}
User.prototype.hello = function () {
  return 'hi ' + this.name;
};

const u = new User('asha');

console.log(Object.getPrototypeOf(u) === User.prototype);   // instance -> Fn.prototype
console.log(u.__proto__ === User.prototype);                // same link, legacy accessor
console.log('u.prototype:', u.prototype);                   // instances have no .prototype
console.log(Object.getPrototypeOf(User) === Function.prototype); // User itself is a function object
console.log(Object.getPrototypeOf(User.prototype) === Object.prototype);
console.log(Object.getPrototypeOf(Object.prototype));       // end of the chain

const arrow = () => {};
console.log('arrow.prototype:', arrow.prototype);
```

```output
true
true
u.prototype: undefined
true
true
null
arrow.prototype: undefined
```

```mermaid
flowchart LR
    U["u (name: asha)"] -- "[[Prototype]]" --> UP["User.prototype (hello)"]
    UP -- "[[Prototype]]" --> OP["Object.prototype (toString, hasOwnProperty)"]
    OP -- "[[Prototype]]" --> N["null"]
    F["User (function)"] -- ".prototype" --> UP
    UP -- ".constructor" --> F
```

::: warn
Naye code mein `__proto__` accessor mat use karo: `Object.getPrototypeOf`/`Object.setPrototypeOf`/`Object.create` likho. `Object.create(null)` se bane objects pe `__proto__` getter hota hi nahi (woh `Object.prototype` pe rehta hai). Object literal ke andar `{ __proto__: p }` syntax alag cheez hai: woh literal banate waqt hi prototype set karta hai aur sab engines mein supported hai.
:::

## Prototype chain: read, write aur delete

### Read chain pe chalta hai

`obj.x` padhne pe engine pehle `obj` ki **own** properties dekhta hai, na mile toh `[[Prototype]]` pe, phir uske `[[Prototype]]` pe, jab tak `null` na aa jaaye. Kahin na mile toh `undefined` (error nahi).

```js run
const base = { level: 'base', greet() { return 'hello from ' + this.level; } };
const middle = Object.create(base);
middle.level = 'middle';
const leaf = Object.create(middle);

console.log(leaf.level);          // found on middle (first match wins)
console.log(leaf.greet());        // greet on base, this = leaf, this.level from middle
console.log(leaf.toString());     // from Object.prototype
console.log(leaf.missing);        // walked to null: undefined, no error

const chain = [];
for (let p = leaf; p !== null; p = Object.getPrototypeOf(p)) {
  chain.push(p === base ? 'base' : p === middle ? 'middle' : p === leaf ? 'leaf' : p === Object.prototype ? 'Object.prototype' : '?');
}
console.log(chain.join(' -> ') + ' -> null');
```

```output
middle
hello from middle
[object Object]
undefined
leaf -> middle -> base -> Object.prototype -> null
```

Chain jitni lambi, missing property ka lookup utna lamba. Engines (V8) inline caches aur hidden classes se is lookup ko fast karte hain, isliye normal code mein chain ki length ki chinta nahi karni padti.

### Write own property banata hai (shadowing)

Assignment `obj.x = v` chain pe **nahi** chalta. Woh `obj` pe hi own property bana deta hai, aur prototype wali property ko **shadow** (chhupa) deta hai. Prototype untouched rehta hai:

```js run
const defaults = { theme: 'light', fontSize: 14 };
const settings = Object.create(defaults);

settings.theme = 'dark';                       // creates an OWN property on settings

console.log(settings.theme, '| proto still', defaults.theme);
console.log('own keys:', Object.keys(settings));

delete settings.theme;                         // delete only touches own properties
console.log('after delete:', settings.theme);  // the prototype's value shows through again

delete settings.fontSize;                      // not own: nothing happens
console.log('fontSize still', settings.fontSize);
```

```output
dark | proto still light
own keys: [ 'theme' ]
after delete: light
fontSize still 14
```

Ye "defaults" pattern ke liye kaam ka hai: prototype pe defaults, object pe overrides, `delete` karo toh default wapas.

::: warn
Shadowing sirf **assignment** pe hai, mutation pe nahi. Agar prototype pe koi array/object hai aur tum `child.items.push(x)` karte ho, toh `child.items` padhne pe prototype wala array milta hai aur **wahi** mutate hota hai, jo saare children share karte hain. Isliye mutable state (arrays, objects) kabhi prototype pe mat rakho; constructor mein `this.items = []` likho. Trap 3 dekho.
:::

### Exceptions: setter aur read-only property chain pe

Do cases mein assignment own property **nahi** banata:

1. Chain pe us naam ka **setter** hai: setter call hota hai (`this` = jis object pe assign kiya).
2. Chain pe us naam ki **read-only** (`writable: false`) data property hai: assignment fail hota hai. Sloppy mode mein chupchaap, strict mode mein `TypeError`.

```js run
const proto = {
  set email(v) {
    console.log('setter ran, this is child?', this === child);
    this._email = v.toLowerCase();
  },
};
Object.defineProperty(proto, 'id', { value: 1, writable: false });

const child = Object.create(proto);
child.email = 'ASHA@EXAMPLE.COM';                  // runs the inherited setter
console.log('own keys:', Object.keys(child), '| _email =', child._email);

child.id = 99;                                     // sloppy: silently ignored
console.log('child.id =', child.id, '| own id?', Object.hasOwn(child, 'id'));

(function () {
  'use strict';
  try {
    child.id = 99;
  } catch (e) {
    console.log(e.constructor.name + ': ' + e.message);
  }
})();

Object.defineProperty(child, 'id', { value: 99 }); // defineProperty bypasses the check
console.log('after defineProperty:', child.id);
```

```output
setter ran, this is child? true
own keys: [ '_email' ] | _email = asha@example.com
child.id = 1 | own id? false
TypeError: Cannot assign to read only property 'id' of object '#<Object>'
after defineProperty: 99
```

Setter wala case real code mein bahut aata hai: class ke getters/setters prototype pe hote hain, aur `instance.email = x` unhe hi call karta hai. Read-only wala case `Object.freeze(Object.prototype)` jaise hardening mein dikhta hai.

## `Object.create`

`Object.create(proto, descriptors?)` ek naya khaali object banata hai jiska `[[Prototype]]` = `proto`. Bina constructor ke inheritance ka sabse seedha tareeka:

```js run
const vehicle = {
  wheels: 4,
  info() { return this.brand + ' with ' + this.wheels + ' wheels'; },
};

const bike = Object.create(vehicle, {
  brand: { value: 'Hero', enumerable: true },
  wheels: { value: 2, enumerable: true },
});

console.log(bike.info());
console.log(Object.getOwnPropertyDescriptor(bike, 'brand'));
```

```output
Hero with 2 wheels
{
  value: 'Hero',
  writable: false,
  enumerable: true,
  configurable: false
}
```

Doosra argument `Object.defineProperties` jaise descriptors leta hai. Dhyaan do: descriptors mein `writable`, `enumerable`, `configurable` ka default **`false`** hai (normal assignment mein sab `true` hote hain).

### `Object.create(null)`: bina prototype ka dictionary

Normal `{}` `Object.prototype` se inherit karta hai, toh `toString`, `constructor`, `__proto__` jaise naam "pehle se maujood" lagte hain. User input ko keys banaoge toh ye collide kar sakte hain:

```js run
const counts = {};
const words = ['constructor', 'toString', 'apple'];
for (const w of words) {
  counts[w] = (counts[w] || 0) + 1;              // counts['constructor'] is a function!
}
console.log('counts.constructor is a', typeof counts.constructor, '| counts.apple =', counts.apple);

const dict = Object.create(null);                 // no prototype at all
for (const w of words) {
  dict[w] = (dict[w] || 0) + 1;
}
console.log(dict);

const empty = Object.create(null);
console.log("'toString' in {}:", 'toString' in {}, "| in empty dict:", 'toString' in empty);
console.log(Object.getPrototypeOf(empty));
try {
  console.log(String(empty));                     // no toString/valueOf to call
} catch (e) {
  console.log(e.constructor.name + ': ' + e.message);
}
```

```output
counts.constructor is a string | counts.apple = 1
[Object: null prototype] { constructor: 1, toString: 1, apple: 1 }
'toString' in {}: true | in empty dict: false
null
TypeError: Cannot convert object to primitive value
```

`counts['constructor']` shuru mein `Object` function tha, toh `Object + 1` ek string ban gaya (`"function Object() {...}1"`), number nahi. `Object.create(null)` wala dict saaf hai; Node usse `[Object: null prototype]` dikhata hai. Trade-off: uspe `toString`, `hasOwnProperty` jaise methods nahi hain, toh `String(empty)` ya template literal mein daalna error deta hai. Key-value data ke liye aaj **`Map`** aksar better choice hai (koi inherited keys nahi, kisi bhi type ki key, `size`, insertion order).

## Constructor functions aur `new` ke 4 steps

ES2015 se pehle "class" ka matlab tha ek normal function jise `new` ke saath call karo. `new Fn(args)` engine mein ye karta hai:

1. Ek **naya khaali object** banao.
2. Uska `[[Prototype]]` = `Fn.prototype` set karo.
3. `Fn` ko us object ko **`this`** bana ke, args ke saath call karo.
4. Agar `Fn` ne **koi object** (function bhi) return kiya toh wahi result hai; warna (primitive ya kuch nahi) step 1 wala object.

Ise khud likhna ek common interview task hai:

```js run
function myNew(Fn, ...args) {
  if (typeof Fn !== 'function' || !Fn.prototype) {
    throw new TypeError(String(Fn && Fn.name) + ' is not a constructor');
  }
  const obj = Object.create(Fn.prototype);          // steps 1 + 2
  const result = Fn.apply(obj, args);               // step 3
  const isObject = result !== null && (typeof result === 'object' || typeof result === 'function');
  return isObject ? result : obj;                   // step 4
}

function Person(name, age) {
  this.name = name;
  this.age = age;
}
Person.prototype.intro = function () {
  return this.name + ' (' + this.age + ')';
};

const p = myNew(Person, 'Asha', 29);
console.log(p.intro(), p instanceof Person, p.constructor === Person);

// Step 4 in action
function ReturnsObject() { this.a = 1; return { b: 2 }; }
function ReturnsPrimitive() { this.a = 1; return 42; }
console.log(new ReturnsObject(), myNew(ReturnsObject));
console.log(new ReturnsPrimitive(), myNew(ReturnsPrimitive));

const arrowFn = () => {};
try {
  myNew(arrowFn);
} catch (e) {
  console.log(e.constructor.name + ': ' + e.message);
}
```

```output
Asha (29) true true
{ b: 2 } { b: 2 }
ReturnsPrimitive { a: 1 } ReturnsPrimitive { a: 1 }
TypeError: arrowFn is not a constructor
```

- Constructor ne **object** return kiya toh `this` wala object phenk diya gaya (`{ b: 2 }` mila, `a` gayab). Ye kabhi kabhi singleton/caching ke liye use hota hai.
- **Primitive** return ignore hota hai (`42` nahi, `{ a: 1 }` wala object mila; Node class ka naam saath mein `ReturnsPrimitive { a: 1 }` dikhata hai).
- Arrow functions ka `prototype` nahi hota, isliye woh constructor nahi ban sakte. Real `new` yahi `TypeError: ... is not a constructor` deta hai.

::: note
Ye `myNew` interview ke liye kaafi hai, par 100% spec-exact nahi: asli `new` "constructor hai ya nahi" `[[Construct]]` internal method se check karta hai (methods aur bound functions mein farak hai), aur `class` ko `Fn.apply` se call karna error deta hai. Classes ke saath sahi version `Reflect.construct(Fn, args)` hai.
:::

## `constructor` property

Har normal function ke `prototype` object pe ek `constructor` property hoti hai jo wapas function ko point karti hai. Instances use chain se inherit karte hain. Par agar tum poora `prototype` object replace kar do, toh ye link toot jaata hai:

```js run
function Car() {}
console.log(Car.prototype.constructor === Car, new Car().constructor === Car);

function Truck() {}
Truck.prototype = {                               // replaced the whole object
  honk() { return 'poo poo'; },
};
const t = new Truck();
console.log('t.constructor === Truck?', t.constructor === Truck);
console.log('t.constructor is', t.constructor.name);   // found further up: Object.prototype.constructor

Truck.prototype = {
  constructor: Truck,                             // fix: put it back
  honk() { return 'poo poo'; },
};
console.log('fixed?', new Truck().constructor === Truck);
```

```output
true true
t.constructor === Truck? false
t.constructor is Object
fixed? true
```

`constructor` sirf ek normal property hai; `instanceof` isse use nahi karta, aur ise koi bhi overwrite kar sakta hai. Type check ke liye iss pe bharosa mat karo. Ek fix mein dhyaan rakho: is tarah dala gaya `constructor` enumerable hai (original non-enumerable tha); exact chahiye toh `Object.defineProperty` se `enumerable: false` ke saath daalo.

## Methods prototype pe kyun, constructor mein kyun nahi

```js run
function WithInnerMethod(name) {
  this.name = name;
  this.greet = function () { return 'hi ' + this.name; };   // new function per object
}

function WithProtoMethod(name) {
  this.name = name;
}
WithProtoMethod.prototype.greet = function () { return 'hi ' + this.name; };  // one shared function

const a1 = new WithInnerMethod('a'), a2 = new WithInnerMethod('b');
const b1 = new WithProtoMethod('a'), b2 = new WithProtoMethod('b');

console.log('inner method shared?', a1.greet === a2.greet);
console.log('proto method shared?', b1.greet === b2.greet);
console.log('own keys:', Object.keys(a1), Object.keys(b1));
```

```output
inner method shared? false
proto method shared? true
own keys: [ 'name', 'greet' ] [ 'name' ]
```

Constructor ke andar method banane ka matlab hai har instance pe ek **naya function object**: 1 lakh instances, 1 lakh copies. Prototype pe ek hi function hai jo `this` se instance pehchanta hai. Constructor ke andar function ka ek hi fayda hai: woh closure se private variables pakad sakta hai ([closures](#/topic/js-02)), par aaj uske liye `#private` fields hain. Class-field arrow functions bhi per-instance copy hain ([this chapter](#/topic/js-03) mein trade-off).

## `class` syntax: mostly sugar

`class` naya object model nahi laata; andar wahi constructor function + `prototype` hai. Ye do versions almost same objects banate hain:

```js run
class Shape {
  constructor(name) {
    this.name = name;
  }
  area() { return 0; }
  describe() { return this.name + ' area ' + this.area(); }
  static unit() { return 'cm'; }
}

// Roughly what the engine builds for the class above
function ShapeFn(name) {
  this.name = name;
}
Object.defineProperty(ShapeFn.prototype, 'area', {
  value: function () { return 0; }, writable: true, enumerable: false, configurable: true,
});
Object.defineProperty(ShapeFn.prototype, 'describe', {
  value: function () { return this.name + ' area ' + this.area(); }, writable: true, enumerable: false, configurable: true,
});
ShapeFn.unit = function () { return 'cm'; };

console.log(typeof Shape, typeof ShapeFn);
console.log(new Shape('dot').describe(), '|', new ShapeFn('dot').describe());
console.log(Object.getOwnPropertyNames(Shape.prototype), Object.getOwnPropertyNames(ShapeFn.prototype));
console.log('class methods enumerable?', Object.keys(Shape.prototype));
console.log(Shape.unit(), ShapeFn.unit());
```

```output
function function
dot area 0 | dot area 0
[ 'constructor', 'area', 'describe' ] [ 'constructor', 'area', 'describe' ]
class methods enumerable? []
cm cm
```

`typeof Shape` `'function'` hai: class bas ek special function hai. Par "sirf sugar" poora sach nahi; kuch farak asli hain:

| | `class` | Constructor function |
|---|---|---|
| Bina `new` ke call | `TypeError: Class constructor X cannot be invoked without 'new'` | Chal jaata hai (sloppy mein global leak) |
| Mode | Body hamesha strict | Jo file ka mode |
| Hoisting | Declaration hoisted hai par TDZ mein, pehle use karo toh `ReferenceError` ([TDZ](#/topic/js-01)) | Function declaration poora hoisted |
| Methods | Non-enumerable, aur `new` nahi kar sakte | `prototype` pe assign kiye toh enumerable |
| `extends` built-ins (`Array`, `Error`) | Sahi kaam karta hai (exotic objects banenge) | ES5 tareeke se asli Array behaviour nahi milta |
| Extra features | Fields, `#private`, `static` blocks, `super` | Kuch nahi |

## `extends` aur `super`

`class Child extends Parent` do prototype links banata hai:

1. `Child.prototype.[[Prototype]]` = `Parent.prototype` (instance methods inherit).
2. `Child.[[Prototype]]` = `Parent` (static methods inherit).

```js run
class Animal {
  constructor(name) {
    this.name = name;
  }
  speak() { return this.name + ' makes a sound'; }
  static create(name) { return new this(name); }
}

class Dog extends Animal {
  constructor(name, breed) {
    super(name);                                  // runs Animal's constructor on this object
    this.breed = breed;
  }
  speak() {
    return super.speak() + ' (woof, ' + this.breed + ')';   // call the parent's version
  }
}

const d = new Dog('Tommy', 'indie');
console.log(d.speak());
console.log(Object.getPrototypeOf(Dog.prototype) === Animal.prototype);
console.log(Object.getPrototypeOf(Dog) === Animal);
console.log(Dog.create('Moti') instanceof Dog);    // static inherited, `this` = Dog
console.log(d instanceof Dog, d instanceof Animal, d instanceof Object);
```

```output
Tommy makes a sound (woof, indie)
true
true
true
true true true
```

`super.speak()` ka matlab hai "`Animal.prototype.speak` ko **current `this`** ke saath call karo". `super` method ke likhe jaane ki jagah (home object) se resolve hota hai, `this` se nahi, isliye deep hierarchies mein bhi sahi parent milta hai.

### Derived constructor mein `super()` pehle

Derived class mein `this` tab tak exist hi nahi karta jab tak `super()` na chale, kyunki object **parent constructor** banata hai (isi wajah se `Array`/`Error` ko extend karna kaam karta hai). `super()` se pehle `this` chhua toh `ReferenceError`:

```js run
class Base {
  constructor() { this.createdBy = 'Base'; }
}

class Broken extends Base {
  constructor() {
    this.x = 1;                // touching this before super()
    super();
  }
}

class Forgot extends Base {
  constructor() {}             // never calls super()
}

class NoCtor extends Base {}   // default: constructor(...args) { super(...args); }

for (const C of [Broken, Forgot, NoCtor]) {
  try {
    console.log(C.name, '->', new C());
  } catch (e) {
    console.log(C.name, '->', e.constructor.name + ': ' + e.message);
  }
}
```

```output
Broken -> ReferenceError: Must call super constructor in derived class before accessing 'this' or returning from derived constructor
Forgot -> ReferenceError: Must call super constructor in derived class before accessing 'this' or returning from derived constructor
NoCtor -> NoCtor { createdBy: 'Base' }
```

Derived class mein constructor na likho toh default constructor saare args `super` ko pass kar deta hai. Java mein bhi `super(...)` constructor ki pehli line honi chahiye, aur na likho toh compiler `super()` daal deta hai; JS mein rule thoda flexible hai (`super()` se pehle `this` ke bina code chal sakta hai), par `this` access `super()` ke baad hi.

### Purana tareeka: ES5 inheritance

Interview mein kabhi "bina `class` ke inheritance likho" poochha jaata hai. Teen kaam:

```js run
function Employee(name) {
  this.name = name;
}
Employee.prototype.work = function () { return this.name + ' works'; };

function Manager(name, reports) {
  Employee.call(this, name);                               // 1. "super(name)": run parent ctor on this
  this.reports = reports;
}
Manager.prototype = Object.create(Employee.prototype);     // 2. link the prototypes
Manager.prototype.constructor = Manager;                   // 3. repair constructor
Manager.prototype.manage = function () { return this.name + ' manages ' + this.reports; };

const m = new Manager('Ravi', 4);
console.log(m.work(), '|', m.manage());
console.log(m instanceof Manager, m instanceof Employee, m.constructor.name);
```

```output
Ravi works | Ravi manages 4
true true Manager
```

Galti jo log karte hain: `Manager.prototype = Employee.prototype` (same object share ho gaya; `manage` add karo toh saare Employees ko mil jaata hai) ya `Manager.prototype = new Employee()` (parent constructor bina args ke chal jaata hai aur uski instance properties prototype pe aa jaati hain).

## Static members aur static inheritance

`static` members class (constructor function) object pe hote hain, instances pe nahi. `extends` constructor ka bhi prototype link banata hai, isliye static members **inherit** hote hain, aur static method ke andar `this` woh class hai jiske through call hua:

```js run
class Repo {
  static count = 0;                      // static field: on Repo itself
  static #registry = [];                 // private static
  static register(name) {
    this.count++;                        // `this` = the class the call went through
    Repo.#registry.push(name);
    return this.name + ' registered ' + name;
  }
  static all() { return Repo.#registry.join(', '); }
}

class UserRepo extends Repo {}

console.log(Repo.register('orders'));
console.log(UserRepo.register('users'));
console.log('Repo.count =', Repo.count, '| UserRepo.count =', UserRepo.count);
console.log('own count on UserRepo?', Object.hasOwn(UserRepo, 'count'));
console.log(Repo.all());
console.log('instance sees static?', new Repo().count);
```

```output
Repo registered orders
UserRepo registered users
Repo.count = 1 | UserRepo.count = 2
own count on UserRepo? true
orders, users
instance sees static? undefined
```

Yahan ek mazedaar shadowing hai. `UserRepo.register` mein `this.count++` ka matlab hai `this.count = this.count + 1`: read chain se `Repo.count` (1) aaya, aur write ne **`UserRepo` pe own `count`** (2) bana diya. `Repo.count` 1 hi raha. Same shadowing rule jo upar objects pe dekha, kyunki classes bhi objects hain. Shared counter chahiye toh `Repo.count++` likho, `this.count++` nahi.

Java se farak: Java mein static methods inherit toh hote hain par polymorphic nahi hote (hide hote hain, override nahi), aur unke andar `this` hota hi nahi. JS mein static method ke andar `this` = calling class, toh `new this()` jaise factory patterns subclasses ke saath kaam karte hain. `static { ... }` blocks (ES2022) class load hone pe ek baar chalte hain, jaise Java ka static initializer.

## Private `#fields` aur `#methods`

ES2022 se class mein `#name` **sachchi privacy** deta hai: class ke bahar se padhne ka koi tareeka nahi, reflection se bhi nahi. Ye naam convention (`_name`) ya TypeScript ke `private` (sirf compile time, runtime pe normal property) se alag hai.

```js run
class BankAccount {
  #balance = 0;                               // private field
  static #instances = 0;

  constructor(owner) {
    this.owner = owner;
    BankAccount.#instances++;
  }
  #audit(msg) { return '[audit] ' + msg; }    // private method
  deposit(amount) {
    if (amount <= 0) throw new RangeError('amount must be positive');
    this.#balance += amount;
    return this.#audit(this.owner + ' +' + amount + ' -> ' + this.#balance);
  }
  get balance() { return this.#balance; }     // read-only view
  static isAccount(obj) { return #balance in obj; }   // brand check (ES2022)
  static count() { return BankAccount.#instances; }
}

const acc = new BankAccount('asha');
console.log(acc.deposit(500));
console.log('balance getter:', acc.balance);
console.log('bracket access:', acc['#balance']);              // a different, public name
console.log('keys:', Object.keys(acc), '| ownKeys:', Reflect.ownKeys(acc));
console.log(JSON.stringify(acc));

acc.balance = 1_000_000;                                       // no setter: ignored in sloppy mode
console.log('after assignment:', acc.balance);

const fake = { owner: 'mallory', balance: 1_000_000 };
console.log('isAccount(acc):', BankAccount.isAccount(acc), '| isAccount(fake):', BankAccount.isAccount(fake));
try {
  BankAccount.prototype.deposit.call(fake, 10);               // borrowed method on a non-instance
} catch (e) {
  console.log(e.constructor.name + ': ' + e.message);
}
console.log('instances:', BankAccount.count());
```

```output
[audit] asha +500 -> 500
balance getter: 500
bracket access: undefined
keys: [ 'owner' ] | ownKeys: [ 'owner' ]
{"owner":"asha"}
after assignment: 500
isAccount(acc): true | isAccount(fake): false
TypeError: Cannot read private member #balance from an object whose class did not declare it
instances: 1
```

Points jo interview mein kaam aate hain:

- `acc['#balance']` ek **alag public naam** hai (string `"#balance"`), private field nahi. Class ke bahar `acc.#balance` likhna seedha **SyntaxError** hai, runtime tak pahunchta hi nahi.
- Private fields `Object.keys`, `Reflect.ownKeys`, `JSON.stringify`, `for...in`, `Proxy` kisi mein nahi dikhte.
- **Brand check**: `#balance in obj` batata hai ki object is class ke constructor se bana hai ya nahi. `instanceof` ko `setPrototypeOf` se fool kar sakte ho, `#x in obj` ko nahi.
- Doosre object ka private field same class ke andar access ho sakta hai (`other.#balance` in `equals(other)`), jaise Java mein. Par jis object pe woh field nahi hai, us pe access `TypeError` deta hai, jaise `fake` pe hua.
- Private members prototype pe nahi hote, woh har instance pe "stamp" hote hain. Subclass ke methods parent ke `#x` ko seedha nahi dekh sakte (Java ke `private` jaisa; `protected` ka koi equivalent nahi).

## Getters aur setters

Getter/setter **accessor properties** hain: bahar se normal property lagti hain, andar function chalta hai. Class mein woh prototype pe banti hain.

```js run
class Temperature {
  #celsius = 0;
  get fahrenheit() { return this.#celsius * 9 / 5 + 32; }
  set fahrenheit(f) {
    if (typeof f !== 'number' || Number.isNaN(f)) throw new TypeError('not a number: ' + f);
    this.#celsius = (f - 32) * 5 / 9;
  }
  get celsius() { return this.#celsius; }
}

const t = new Temperature();
t.fahrenheit = 212;                                       // setter
console.log(t.celsius, t.fahrenheit);                     // getters
console.log('own keys:', Object.keys(t));                 // accessors are not own properties
console.log(Object.getOwnPropertyDescriptor(Temperature.prototype, 'fahrenheit'));
try {
  t.fahrenheit = 'hot';
} catch (e) {
  console.log(e.constructor.name + ': ' + e.message);
}

// Object literals and defineProperty can do the same
const user = {
  first: 'Asha',
  last: 'Verma',
  get full() { return this.first + ' ' + this.last; },
};
console.log(user.full, JSON.stringify(user));
```

```output
100 212
own keys: []
{
  get: [Function: get fahrenheit],
  set: [Function: set fahrenheit],
  enumerable: false,
  configurable: true
}
TypeError: not a number: hot
Asha Verma {"first":"Asha","last":"Verma","full":"Asha Verma"}
```

Do baatein: `JSON.stringify` object literal ke getter ki value include karta hai (kyunki woh own enumerable property hai), par class ke getters prototype pe hain toh instance ko stringify karne pe nahi aate. Aur sirf getter ho, setter nahi, toh assignment sloppy mode mein ignore aur strict mode (class ke andar) mein `TypeError` deta hai.

## `instanceof` kaise kaam karta hai

`obj instanceof Fn` ka matlab hai: **kya `Fn.prototype` obj ki prototype chain mein kahin hai?** Constructor function se koi seedha rishta check nahi hota. Khud likh ke dekho:

```js run
function myInstanceOf(obj, Fn) {
  if (typeof Fn !== 'function') throw new TypeError("Right-hand side of 'instanceof' is not callable");
  if (obj === null || (typeof obj !== 'object' && typeof obj !== 'function')) return false;
  const target = Fn.prototype;
  let proto = Object.getPrototypeOf(obj);
  while (proto !== null) {
    if (proto === target) return true;
    proto = Object.getPrototypeOf(proto);
  }
  return false;
}

class A {}
class B extends A {}
const b = new B();

console.log(myInstanceOf(b, B), myInstanceOf(b, A), myInstanceOf(b, Object));
console.log(myInstanceOf(5, Number), 5 instanceof Number, myInstanceOf(new Number(5), Number));
console.log(myInstanceOf(Object.create(null), Object), Object.create(null) instanceof Object);

// The chain decides, not the constructor
const imposter = {};
Object.setPrototypeOf(imposter, B.prototype);
console.log('imposter instanceof B:', imposter instanceof B, '| myInstanceOf:', myInstanceOf(imposter, B));
```

```output
true true true
false false true
false false
imposter instanceof B: true | myInstanceOf: true
```

- Primitives (`5`) kisi ke `instanceof` nahi hote, wrapper objects (`new Number(5)`) hote hain.
- `Object.create(null)` wala object `instanceof Object` bhi false hai.
- Kisi plain object ka prototype badal do toh woh `instanceof` pass kar leta hai. Pakki pehchaan chahiye toh `#private in obj` brand check.
- **Cross-realm problem**: iframe ka array doosre `Array.prototype` se bana hai, toh `iframeArr instanceof Array` main window mein `false` deta hai. Isliye `Array.isArray(x)` use karo.

### `Symbol.hasInstance`

`instanceof` asal mein `Fn[Symbol.hasInstance](obj)` call karta hai; default implementation upar wala chain walk hai. Static method se ise customize kar sakte ho (rarely needed, par "duck typing ke saath instanceof" jaise sawaal mein kaam aata hai):

```js run
class Iterable {
  static [Symbol.hasInstance](obj) {
    return obj != null && typeof obj[Symbol.iterator] === 'function';
  }
}

console.log([] instanceof Iterable, 'abc' instanceof Iterable, new Map() instanceof Iterable, {} instanceof Iterable);
```

```output
true true true false
```

Yahan `'abc'` primitive bhi `true` de raha hai, kyunki ab chain walk nahi, humara custom function chal raha hai.

## `in` vs `hasOwnProperty` vs `Object.hasOwn`

| Check | Own properties | Inherited (chain) | Non-enumerable | `Object.create(null)` pe kaam karta hai? |
|---|---|---|---|---|
| `'x' in obj` | Haan | **Haan** | Haan | Haan |
| `obj.hasOwnProperty('x')` | Haan | Nahi | Haan | **Nahi** (method inherit hi nahi hua) |
| `Object.hasOwn(obj, 'x')` (ES2022) | Haan | Nahi | Haan | Haan |
| `obj.x !== undefined` | Haan | Haan | Haan | Haan, par `x: undefined` aur missing mein farak nahi |

```js run
const parent = { inherited: 1 };
const obj = Object.create(parent);
obj.own = 2;
obj.empty = undefined;

console.log('in       :', 'own' in obj, 'inherited' in obj, 'toString' in obj);
console.log('hasOwn   :', Object.hasOwn(obj, 'own'), Object.hasOwn(obj, 'inherited'), Object.hasOwn(obj, 'toString'));
console.log('undefined:', obj.empty !== undefined, '| but hasOwn says', Object.hasOwn(obj, 'empty'));

const dict = Object.create(null);
dict.key = 1;
try {
  dict.hasOwnProperty('key');
} catch (e) {
  console.log(e.constructor.name + ': ' + e.message);
}
console.log('Object.hasOwn on dict:', Object.hasOwn(dict, 'key'));

const tricky = { hasOwnProperty: () => true };    // a key named like the method
console.log('tricky.hasOwnProperty("nope"):', tricky.hasOwnProperty('nope'), '| Object.hasOwn:', Object.hasOwn(tricky, 'nope'));
```

```output
in       : true true true
hasOwn   : true false false
undefined: false | but hasOwn says true
TypeError: dict.hasOwnProperty is not a function
Object.hasOwn on dict: true
tricky.hasOwnProperty("nope"): true | Object.hasOwn: false
```

Isliye ESLint ka `no-prototype-builtins` rule `obj.hasOwnProperty(...)` pe warn karta hai. Purana safe tareeka `Object.prototype.hasOwnProperty.call(obj, key)` tha (method borrowing, [this chapter](#/topic/js-03)); aaj seedha **`Object.hasOwn`** likho.

## `for...in` inherited properties bhi ghumata hai

`for...in` object ki **saari enumerable string keys** deta hai, chain pe inherited bhi. `Object.keys`/`Object.entries` sirf own enumerable deta hai:

```js run
const base = { inheritedKey: 'from proto' };
const item = Object.create(base);
item.id = 7;
item.name = 'pen';
Object.defineProperty(item, 'secret', { value: 'x', enumerable: false });

const viaForIn = [];
for (const k in item) viaForIn.push(k);
console.log('for...in   :', viaForIn);
console.log('Object.keys:', Object.keys(item));

const ownOnly = [];
for (const k in item) {
  if (Object.hasOwn(item, k)) ownOnly.push(k);    // the classic guard
}
console.log('guarded    :', ownOnly);

class Point { constructor() { this.x = 1; } move() {} }
const keys = [];
for (const k in new Point()) keys.push(k);
console.log('class instance for...in:', keys);    // class methods are non-enumerable
```

```output
for...in   : [ 'id', 'name', 'inheritedKey' ]
Object.keys: [ 'id', 'name' ]
guarded    : [ 'id', 'name' ]
class instance for...in: [ 'x' ]
```

Isiliye `Array.prototype.myHelper = function () {...}` jaisa built-in prototype pe enumerable method add karna khatarnaak hai: purane code mein har `for...in` loop achanak `myHelper` bhi dekhne lagta hai. Built-in prototypes ko modify karna ("monkey patching") avoid karo; polyfills ([chapter 12](#/topic/js-12)) bhi `Object.defineProperty` se non-enumerable add karte hain. Arrays pe `for...in` waise bhi mat chalao (keys strings hain, order aur extra keys ki dikkat); `for...of` use karo.

## `getPrototypeOf` / `setPrototypeOf` aur performance

`Object.getPrototypeOf(obj)` padhne ka standard tareeka hai, bilkul sasta. `Object.setPrototypeOf(obj, proto)` (ya `obj.__proto__ = proto`) existing object ka prototype **badal** deta hai, aur ye engines ke liye mehenga hai:

- V8 jaise engines objects ki **shape (hidden class)** aur prototype ke basis pe property lookups ko **inline caches** mein yaad rakhte hain. Prototype badalna un assumptions ko tod deta hai, toh optimized code deoptimize hota hai aur lookups slow path pe jaate hain. Effect sirf us ek line pe nahi, us object ko touch karne wale code pe padta hai.
- MDN pe `setPrototypeOf` ke saath isi wajah se performance warning hai.

Rule: **prototype object banate waqt set karo** (`Object.create(proto)`, `class ... extends`, ya literal mein `{ __proto__: proto }`), baad mein mat badlo. Cycle banane ki koshish engine rok deta hai:

```js run
const x = {};
const y = Object.create(x);
try {
  Object.setPrototypeOf(x, y);       // x -> y -> x would be a cycle
} catch (e) {
  console.log(e.constructor.name + ': ' + e.message);
}

const frozen = Object.preventExtensions({});
try {
  Object.setPrototypeOf(frozen, {});
} catch (e) {
  console.log(e.constructor.name + ': ' + e.message);
}
```

```output
TypeError: Cyclic __proto__ value
TypeError: #<Object> is not extensible
```

## Built-ins ko extend karna: `Array` aur `Error`

`class` ke saath built-ins ko extend karna sahi kaam karta hai, kyunki `super()` built-in ka constructor object banata hai (isliye asli array, magic `length` ke saath):

```js run
class Stack extends Array {
  peek() { return this[this.length - 1]; }
}

const s = Stack.from([1, 2, 3]);
s.push(4);
console.log(s, s.peek(), s.length);
console.log(Array.isArray(s), s instanceof Stack);

const doubled = s.map(x => x * 2);                // map builds the result via Symbol.species
console.log(doubled.constructor.name, doubled.peek());
```

```output
Stack(4) [ 1, 2, 3, 4 ] 4 4
true true
Stack 8
```

`map`/`filter`/`slice` result bhi `Stack` hai (`Symbol.species` ki wajah se), isliye `doubled.peek()` kaam kiya. Custom errors aur bhi common hain:

```js run
class AppError extends Error {
  constructor(message, options) {
    super(message, options);                       // options.cause (ES2022)
    this.name = this.constructor.name;             // otherwise it prints as "Error"
  }
}

class NotFoundError extends AppError {
  constructor(resource, options) {
    super(resource + ' not found', options);
    this.status = 404;
  }
}

try {
  try {
    JSON.parse('{bad json');
  } catch (cause) {
    throw new NotFoundError('user 42', { cause });
  }
} catch (e) {
  console.log(e instanceof NotFoundError, e instanceof AppError, e instanceof Error);
  console.log(e.name + ': ' + e.message, '| status', e.status);
  console.log('cause:', e.cause.constructor.name);
  console.log(String(e));
}
```

```output
true true true
NotFoundError: user 42 not found | status 404
cause: SyntaxError
NotFoundError: user 42 not found
```

`this.name` set na karo toh `String(e)` aur stack trace mein `Error: ...` aata hai, class ka naam nahi. Express/Next.js error handlers mein `instanceof NotFoundError` se status decide karna common pattern hai, aur `cause` se original error chain mein bachi rehti hai (Java ke `new RuntimeException(msg, cause)` jaisa).

## Mixins: `Object.assign` se behaviour jodna

JS mein ek class sirf ek parent extend kar sakti hai (Java jaisa). Kai jagah se behaviour chahiye toh **mixin**: methods ka ek object jo prototype pe copy kar do.

```js run
const Serializable = {
  toJSONString() { return JSON.stringify(this); },
};
const Comparable = {
  compareTo(other) { return this.id - other.id; },
};

class Product {
  constructor(id, name) { this.id = id; this.name = name; }
}
Object.assign(Product.prototype, Serializable, Comparable);   // copy methods onto the prototype

const p1 = new Product(2, 'pen'), p2 = new Product(1, 'ink');
console.log(p1.toJSONString(), p1.compareTo(p2));
console.log([p1, p2].sort((a, b) => a.compareTo(b)).map(p => p.name));

// Pitfall: Object.assign copies getter RESULTS, not the getter itself
const withGetter = { get stamp() { return 'computed for ' + this.name; } };
const target = { name: 'target' };
Object.assign(target, withGetter);
console.log(Object.getOwnPropertyDescriptor(target, 'stamp'));

// Functional "subclass factory" mixin: keeps super and the prototype chain
const Timestamped = Base => class extends Base {
  touch() { this.updatedAt = 'T1'; return this; }
};
class Order extends Timestamped(Product) {}
console.log(new Order(3, 'cart').touch());
console.log('mixin class name:', JSON.stringify(Object.getPrototypeOf(Order.prototype).constructor.name));
```

```output
{"id":2,"name":"pen"} 1
[ 'ink', 'pen' ]
{
  value: 'computed for undefined',
  writable: true,
  enumerable: true,
  configurable: true
}
Order { id: 3, name: 'cart', updatedAt: 'T1' }
mixin class name: ""
```

- `Object.assign` getter ko **call** karke uski value copy karta hai, getter nahi. Us call mein `this` = source object (`withGetter`, jiska `name` nahi hai), isliye value `'computed for undefined'` freeze ho gayi. Accessors copy karne hon toh `Object.defineProperties(target, Object.getOwnPropertyDescriptors(src))`.
- Subclass-factory mixin (`Base => class extends Base {...}`) chain mein ek naya (anonymous) class level daalta hai, toh `super` kaam karta hai. Java ke interfaces with default methods jaisa feel deta hai. Upar mixin class ka naam khaali string (`""`) aaya, kyunki woh anonymous class expression hai.
- Do mixins mein same naam ka method ho toh baad wala chupchaap overwrite karta hai. Isliye mixins kam aur chhote rakho; composition ([LLD composition](#/topic/lld-03)) aksar behtar hai.

## Prototype pollution (security)

Agar attacker kisi object ke zariye **`Object.prototype`** pe property likh de, toh app ke saare objects use inherit kar lete hain. Classic raasta: ek naive recursive "deep merge" jo user-controlled JSON ko config pe merge karta hai.

```js run
function naiveMerge(target, source) {
  for (const key in source) {
    if (source[key] && typeof source[key] === 'object') {
      if (!target[key]) target[key] = {};
      naiveMerge(target[key], source[key]);       // target['__proto__'] is Object.prototype!
    } else {
      target[key] = source[key];
    }
  }
  return target;
}

const payload = JSON.parse('{"theme": "dark", "__proto__": {"isAdmin": true}}');
console.log('own keys of payload:', Object.keys(payload));   // JSON.parse makes "__proto__" an own key

naiveMerge({}, payload);
const someone = {};
console.log('someone.isAdmin =', someone.isAdmin);            // every object is now "admin"

delete Object.prototype.isAdmin;                             // clean up the demo

function safeMerge(target, source) {
  for (const key of Object.keys(source)) {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
    const value = source[key];
    if (value && typeof value === 'object') {
      if (!Object.hasOwn(target, key)) target[key] = {};
      safeMerge(target[key], value);
    } else {
      target[key] = value;
    }
  }
  return target;
}
safeMerge({}, payload);
console.log('after safeMerge, ({}).isAdmin =', ({}).isAdmin);
```

```output
own keys of payload: [ 'theme', '__proto__' ]
someone.isAdmin = true
after safeMerge, ({}).isAdmin = undefined
```

Flow samjho: `JSON.parse` `"__proto__"` ko ek **normal own key** banata hai (prototype set nahi karta), isliye woh `for...in` mein aata hai. Phir merge mein `target['__proto__']` padhne pe getter `Object.prototype` deta hai, aur recursion `Object.prototype.isAdmin = true` likh deta hai. Agar kahin `if (user.isAdmin)` hai, toh ab har object pass. Server-side ye privilege escalation, DoS ya kuch template engines mein code execution tak le gaya hai (lodash, jQuery `extend` jaisi popular libraries mein aise CVEs aaye hain).

Defences:

- Merge/clone/set-by-path functions mein `__proto__`, `constructor`, `prototype` keys skip karo, aur `Object.keys` (own only) use karo.
- Lookup maps ke liye `Map` ya `Object.create(null)`.
- Input ko schema se validate karo (zod, JSON schema) taaki unknown keys aage hi na jaayein.
- Hardening: `Object.freeze(Object.prototype)` (startup pe), aur Node mein `--disable-proto=delete` flag `__proto__` accessor hata deta hai.

## Java vs JavaScript: object model comparison

| | Java | JavaScript |
|---|---|---|
| Model | Class-based: class blueprint hai, objects instances | Prototype-based: objects doosre objects se link hote hain; `class` us pe syntax hai |
| Inheritance | Compile time pe fixed hierarchy | Runtime link; prototype pe baad mein method add karo toh saare objects ko milta hai |
| Method lookup | vtable, compile time pe signature fix | Har access pe chain walk (engine cache karta hai) |
| Property add karna | Fixed fields, runtime pe naya field nahi | Kabhi bhi koi bhi property add/delete |
| Multiple inheritance | Ek class + kai interfaces (default methods) | Ek prototype chain + mixins |
| Privacy | `private`/`protected`/package-private | `#private` (class-level), `protected` nahi; TS `private` sirf compile time |
| Static | Inherit hote hain par hide hote hain, `this` nahi | Inherit hote hain, `this` = calling class |
| `instanceof` | Class hierarchy check | `Fn.prototype` chain mein hai ya nahi; customize ho sakta hai |
| Overloading | Signature se | Nahi; ek naam ek function, args khud check karo |

Interview mein ek line: "**Java copies the blueprint, JS delegates to a live object.** JS mein `class` syntax hai, par runtime pe sab kuch objects aur unke prototype links hain."

::: interview
"`__proto__` aur `prototype` mein kya farak hai?" ka crisp jawab: "`prototype` ek normal property hai jo sirf functions (aur classes) pe hoti hai; `new Fn()` se bane object ka `[[Prototype]]` wahi object banta hai. `__proto__` `Object.prototype` pe ek legacy getter/setter hai jo kisi bhi object ka current `[[Prototype]]` dikhata hai. Toh `new Fn().__proto__ === Fn.prototype`. Naye code mein `Object.getPrototypeOf`/`Object.create` use karte hain."
:::

## Interview traps: "kya hoga?"

Pehle khud socho, phir answer padho. Outputs Node 22 ke hain (Node ke `console.log` format mein).

### Trap 1: prototype baad mein replace kiya

```js run
function Cat() {}
Cat.prototype.sound = 'meow';
const before = new Cat();

Cat.prototype = { sound: 'purr' };     // replace, not modify
const after = new Cat();

console.log(before.sound, after.sound);
console.log(before instanceof Cat, after instanceof Cat);
```

```output
meow purr
false true
```

**Answer:** `meow purr`, phir `false true`. `before` ka `[[Prototype]]` purane object se bana tha aur wahi rehta hai; `Cat.prototype` property ka naye object ko point karna use nahi badalta. Aur `instanceof` **current** `Cat.prototype` ko chain mein dhoondhta hai, jo `before` ki chain mein nahi hai.

### Trap 2: shadowing ke baad delete

```js run
const proto = { color: 'red' };
const obj = Object.create(proto);
obj.color = 'blue';
delete obj.color;
console.log(obj.color);
delete obj.color;
console.log(obj.color);
```

```output
red
red
```

**Answer:** dono baar `red`. Pehla `delete` own `color` (blue) hatata hai, toh prototype wala `red` dikhne lagta hai. Doosra `delete` kuch nahi karta, kyunki ab own property hai hi nahi; `delete` kabhi chain pe nahi jaata.

### Trap 3: shared array prototype pe

```js run
function Team() {}
Team.prototype.members = [];

const a = new Team();
const b = new Team();
a.members.push('asha');
b.members = ['ravi'];

console.log(a.members, b.members, new Team().members);
```

```output
[ 'asha' ] [ 'ravi' ] [ 'asha' ]
```

**Answer:** `[ 'asha' ] [ 'ravi' ] [ 'asha' ]`. `a.members.push` ne prototype wala array **mutate** kiya (read chain se hua, write nahi), toh naye Team ko bhi `asha` dikhti hai. `b.members = [...]` assignment tha, toh `b` pe own property bani aur prototype bacha. Fix: constructor mein `this.members = []`.

### Trap 4: constructor jo object return kare

```js run
function Box(v) {
  this.v = v;
  return { v: 'replaced' };
}
Box.prototype.get = function () { return this.v; };

const box = new Box(1);
console.log(box.v, typeof box.get, box instanceof Box);
```

```output
replaced undefined false
```

**Answer:** `replaced undefined false`. Constructor ne object return kiya, toh `new` ka banaya object (jiska prototype `Box.prototype` tha) phenk diya gaya. Returned plain object ki chain mein `Box.prototype` hai hi nahi, toh na `get` mila, na `instanceof` pass hua.

### Trap 5: `Object.prototype` aur `Function.prototype`

```js run
console.log(typeof Object.prototype, typeof Function.prototype);
console.log(Object instanceof Function, Function instanceof Object, Function instanceof Function);
console.log(Object.getPrototypeOf(Function) === Function.prototype);
```

```output
object function
true true true
true
```

**Answer:** `object function`, phir `true true true`, phir `true`. `Function.prototype` khud ek (callable) function hai. `Object` ek function hai, toh uski chain mein `Function.prototype` hai. Functions bhi objects hain, toh `Function.prototype` ki chain `Object.prototype` pe khatam hoti hai. Aur `Function` khud bhi ek function hai, toh `Function.__proto__ === Function.prototype`: chicken-and-egg wala loop jo engine bootstrap mein banata hai.

### Trap 6: `this.count++` static mein

```js run
class Base {
  static count = 0;
  static inc() { this.count++; }
}
class Child extends Base {}

Base.inc();
Child.inc();
Child.inc();
console.log(Base.count, Child.count);
```

```output
1 3
```

**Answer:** `1 3`. `Base.inc()` ne `Base.count` 1 kiya. `Child.inc()` pehli baar: read chain se `Base.count` (1), write ne `Child` pe own `count = 2` banaya. Doosri baar own wala 2 → 3. `Base.count` 1 hi raha.

### Trap 7: arrow method aur `super`/`this` ka farak

```js run
class Parent {
  hello() { return 'parent hello'; }
  greet = () => 'parent greet';
}
class Kid extends Parent {
  hello() { return 'kid + ' + super.hello(); }
  greet = () => 'kid greet';
}

const k = new Kid();
console.log(k.hello());
console.log(k.greet());
console.log(typeof Parent.prototype.greet, typeof Parent.prototype.hello);
```

```output
kid + parent hello
kid greet
undefined function
```

**Answer:** `kid + parent hello`, `kid greet`, `undefined function`. `hello` prototype pe hai toh `super.hello()` parent ka version paata hai. `greet` class field hai: instance pe own property, aur `Kid` ka field `Parent` wale ko overwrite karta hai (dono instance pe hi set hote hain, Kid ka baad mein). Parent ke field version tak `super.greet()` se nahi pahunch sakte, kyunki woh prototype pe hai hi nahi.

### Trap 8: `hasOwnProperty` vs `in` with class

```js run
class Pt {
  x = 1;
  get double() { return this.x * 2; }
  move() {}
}
const p = new Pt();
console.log(Object.hasOwn(p, 'x'), Object.hasOwn(p, 'double'), Object.hasOwn(p, 'move'));
console.log('double' in p, 'move' in p, Object.keys(p));
```

```output
true false false
true true [ 'x' ]
```

**Answer:** `true false false`, phir `true true [ 'x' ]`. Field `x` instance pe own hai. Getter `double` aur method `move` `Pt.prototype` pe hain: `in` unhe dekhta hai (chain), `hasOwn` aur `Object.keys` nahi.

### Trap 9: `instanceof` with a primitive aur `Object.create`

```js run
const proto = {};
const o = Object.create(proto);
function F() {}
F.prototype = proto;

console.log(o instanceof F);
console.log('hi' instanceof String, typeof new String('hi'));
console.log(Object.create(null) instanceof Object);
```

```output
true
false object
false
```

**Answer:** `true`, `false object`, `false`. `o` kabhi `new F()` se nahi bana, par `F.prototype` uski chain mein hai, toh `instanceof` true. `instanceof` constructor nahi, chain dekhta hai. String primitive kisi ka instance nahi; wrapper object hai. Null-prototype object ki chain mein `Object.prototype` nahi.

### Trap 10: setter chain pe

```js run
const base = {
  _v: 0,
  set v(x) { this._v = x * 10; },
  get v() { return this._v; },
};
const derived = Object.create(base);
derived.v = 5;

console.log(derived.v, base.v);
console.log(Object.keys(derived), Object.hasOwn(derived, 'v'));
```

```output
50 0
[ '_v' ] false
```

**Answer:** `50 0`, phir `[ '_v' ] false`. `derived.v = 5` ne own `v` nahi banaya; inherited setter chala, `this` = `derived`, toh `derived._v = 50` own property bani. `base._v` 0 raha. Getter bhi `this._v` padhta hai, toh `derived.v` 50.

::: card
@q Prototype-based inheritance kya hai, aur Java ke class-based model se kaise alag hai?
@a JS mein object ka ek hidden link `[[Prototype]]` hota hai kisi doosre object se. Property khud pe na mile toh engine us link pe dhoondhta hai, phir aage, `null` tak. Ye delegation hai: kuch copy nahi hota, isliye prototype pe baad mein add kiya method saare objects ko turant milta hai. Java mein class compile-time blueprint hai aur hierarchy fixed. JS ka `class` keyword isi prototype model pe syntax hai.
:::

::: card
@q `[[Prototype]]`, `__proto__` aur `.prototype` mein farak?
@a `[[Prototype]]` har object ka internal link hai (`Object.getPrototypeOf` se padho). `__proto__` `Object.prototype` pe legacy getter/setter hai jo wahi link expose karta hai. `.prototype` sirf functions/classes pe ek normal property hai; `new Fn()` se bane objects ka `[[Prototype]]` wahi object banta hai. Toh `new Fn().__proto__ === Fn.prototype`. Arrow functions aur methods ke paas `.prototype` nahi hota.
:::

::: card
@q Prototype chain pe read aur write kaise kaam karte hain?
@a Read chain walk karta hai: pehle own, phir prototype, phir uska prototype, `null` tak; na mile toh `undefined`. Write (assignment) chain pe nahi jaata: object pe own property bana deta hai aur prototype wali ko shadow karta hai. Do exceptions: chain pe setter ho toh setter chalta hai; chain pe read-only property ho toh assignment fail (strict mein TypeError). `delete` sirf own property hatata hai.
:::

::: card
@q Prototype pe array ya object rakhna kyun khatarnaak hai?
@a `child.items.push(x)` read hai (chain se prototype ka array milta hai) aur phir us array ka mutation, toh saare instances ka shared array badal jaata hai. Sirf assignment (`child.items = [...]`) own property banata hai. Mutable state hamesha constructor mein `this.items = []` se per-instance rakho; prototype pe sirf methods aur constants.
:::

::: card
@q `new` keyword andar kya karta hai? 4 steps.
@a (1) Naya khaali object banao. (2) Uska `[[Prototype]]` = `Fn.prototype`. (3) `Fn` ko us object ko `this` bana ke args ke saath call karo. (4) `Fn` koi object return kare toh wahi result, warna (primitive ya kuch nahi) naya object. `myNew`: `const o = Object.create(Fn.prototype); const r = Fn.apply(o, args); return r is object ? r : o;`. Classes ke liye `Reflect.construct`.
:::

::: card
@q Constructor object return kare toh `new` kya deta hai?
@a Returned object hi result hai; `new` ka banaya object (jiska prototype `Fn.prototype` tha) phenk diya jaata hai, toh result pe prototype methods nahi milte aur `instanceof Fn` false ho sakta hai. Primitive return (`return 42`) ignore hota hai aur normal object milta hai.
:::

::: card
@q `Object.create(null)` kab aur kyun use karte hain?
@a Ye bina prototype ka object banata hai: koi inherited `toString`, `constructor`, `__proto__` nahi. User-controlled keys ke dictionary/lookup table ke liye safe hai (key collision aur prototype pollution se bachav). Downside: `hasOwnProperty`, `toString` methods nahi, `String(obj)` TypeError, `instanceof Object` false. Aaj aksar `Map` better hai.
:::

::: card
@q Methods prototype pe kyun daalte hain, constructor ke andar kyun nahi?
@a Constructor ke andar `this.fn = function(){}` har instance pe naya function object banata hai: N instances = N copies, zyada memory. Prototype pe ek hi function sab share karte hain aur `this` se instance pehchanta hai. Constructor wala tareeka sirf closures se private state ke liye tha; ab `#private` fields hain. Class-field arrows bhi per-instance copies hain.
:::

::: card
@q `class` sirf syntactic sugar hai?
@a Mostly: `typeof Class === 'function'`, methods `Class.prototype` pe, `extends` prototype links banata hai. Par asli farak hain: bina `new` ke call pe TypeError; body hamesha strict; TDZ (declaration se pehle use pe ReferenceError); methods non-enumerable aur non-constructible; built-ins (`Array`, `Error`) ka sahi subclassing; fields, `#private`, `static` blocks, `super`. Toh "sugar plus kuch guarantees" bolo.
:::

::: card
@q `extends` kaunse do prototype links banata hai?
@a `Child.prototype.[[Prototype]] = Parent.prototype` (instance methods inherit) aur `Child.[[Prototype]] = Parent` (static methods inherit). ES5 equivalent: `Parent.call(this, ...)` constructor mein, `Child.prototype = Object.create(Parent.prototype)`, `Child.prototype.constructor = Child`, aur statics ke liye `Object.setPrototypeOf(Child, Parent)`.
:::

::: card
@q Derived class mein `super()` se pehle `this` kyun use nahi kar sakte?
@a Derived class mein object parent ka constructor banata hai (isi se `Array`/`Error` subclass mein asli exotic object milta hai). `super()` chalne tak `this` initialize hi nahi hua, toh access pe `ReferenceError: Must call super constructor in derived class before accessing 'this' or returning from derived constructor`. Constructor hi na likho toh default `constructor(...args) { super(...args) }` lagta hai.
:::

::: card
@q `super.method()` kaise kaam karta hai?
@a Ye parent prototype ka method current `this` ke saath call karta hai. `super` method ke "home object" (jis class/object literal mein method likha) se resolve hota hai, `this` se nahi, isliye multi-level hierarchy mein sahi parent milta hai. Class-field arrows prototype pe nahi hote, toh unke parent version tak `super` se nahi pahunch sakte.
:::

::: card
@q Static members inherit hote hain? Static method mein `this` kya hai?
@a Haan, kyunki `Child.[[Prototype]] = Parent`. Static method mein `this` woh class hai jiske through call hua, toh `static create() { return new this() }` subclass ka instance banata hai. Gotcha: static method mein `this.count++` subclass se call ho toh subclass pe own `count` ban jaata hai (shadowing), parent ka nahi badalta.
:::

::: card
@q `#private` fields, `_underscore` convention aur TypeScript `private` mein farak?
@a `_x` sirf naming convention hai, sab access kar sakte hain. TS `private` compile-time check hai; runtime pe normal property hai (`obj['x']` se mil jaati hai). `#x` runtime privacy hai: class ke bahar syntax error, `Object.keys`/`Reflect.ownKeys`/`JSON.stringify`/Proxy kisi mein nahi dikhta. `#x in obj` se brand check hota hai ki object isi class ka bana hai.
:::

::: card
@q `instanceof` kaise kaam karta hai? `myInstanceOf` likho.
@a `obj instanceof Fn` check karta hai ki `Fn.prototype` obj ki prototype chain mein kahin hai ya nahi (asal mein `Fn[Symbol.hasInstance](obj)`). Implementation: primitive ho toh false; `let p = Object.getPrototypeOf(obj); while (p) { if (p === Fn.prototype) return true; p = Object.getPrototypeOf(p); } return false;`. Limitations: prototype badal ke fool kar sakte ho, aur iframes (alag realm) ke objects fail hote hain, isliye `Array.isArray`.
:::

::: card
@q `in`, `hasOwnProperty` aur `Object.hasOwn` mein farak?
@a `'x' in obj` own aur inherited dono dekhta hai. `obj.hasOwnProperty('x')` sirf own, par `Object.create(null)` objects pe method hi nahi hota aur koi key `hasOwnProperty` naam se method shadow kar sakti hai. `Object.hasOwn(obj, 'x')` (ES2022) sirf own aur dono problems se safe hai; naye code mein yahi use karo.
:::

::: card
@q `for...in` aur `Object.keys` mein kya farak hai?
@a `for...in` saari enumerable string keys deta hai, prototype chain se inherited bhi. `Object.keys` sirf own enumerable. Isliye purane code mein `for...in` ke andar `hasOwnProperty` guard hota tha, aur built-in prototypes pe enumerable methods add karna har `for...in` tod deta hai. Class methods non-enumerable hain, toh `for...in` mein nahi aate. Arrays pe `for...of` use karo.
:::

::: card
@q `Object.setPrototypeOf` slow kyun hai?
@a Engines (V8) object ki shape (hidden class) aur prototype ke basis pe inline caches banate hain. Existing object ka prototype badalne se ye assumptions toot jaate hain, optimized code deoptimize hota hai, aur us object ko touch karne wala code slow path pe chala jaata hai. Prototype creation ke time set karo: `Object.create`, `class extends`, ya literal `{ __proto__: p }`.
:::

::: card
@q Prototype pollution kya hai aur kaise rokte hain?
@a Attacker `Object.prototype` pe property likh deta hai, toh app ke saare objects use inherit karte hain (jaise `isAdmin: true`). Aam raasta: naive deep merge/set-by-path jo user JSON ke `"__proto__"` key ko follow karta hai (`JSON.parse` use own key banata hai, merge `target['__proto__']` se `Object.prototype` tak pahunch jaata hai). Bachav: `__proto__`/`constructor`/`prototype` keys skip karo, own keys pe hi loop, `Map`/`Object.create(null)`, schema validation, `Object.freeze(Object.prototype)`, Node `--disable-proto`.
:::

::: card
@q Custom `Error` subclass sahi tareeke se kaise banate hain?
@a `class NotFoundError extends Error { constructor(msg, options) { super(msg, options); this.name = this.constructor.name; } }`. `super` pehle (object Error banata hai), `name` set karo warna stack/`String(e)` mein "Error" dikhega, aur `options.cause` (ES2022) se original error chain mein rakho. Phir handlers mein `instanceof NotFoundError` se HTTP status decide karo.
:::

::: quiz
@q `function F() {}; const f = new F();` ke baad kaunsa statement **false** hai?
@options
- `Object.getPrototypeOf(f) === F.prototype`
- `f.__proto__ === F.prototype`
- `f.prototype === F.prototype`
- `F.prototype.constructor === F`
@answer 3
@explain `.prototype` property functions pe hoti hai, instances pe nahi, toh `f.prototype` `undefined` hai. Instance ka link `[[Prototype]]` hai jo `getPrototypeOf` ya legacy `__proto__` se dikhta hai.
:::

::: quiz
@q `const p = { n: 1 }; const c = Object.create(p); c.n = 2; delete c.n;` ke baad `c.n` kya hai?
@options
- `2`
- `undefined`
- `1`
- TypeError
@answer 3
@explain `c.n = 2` ne own property banayi jo prototype ke `n` ko shadow kar rahi thi. `delete` ne sirf own wali hatayi, toh read phir chain pe jaake `p.n` (1) paata hai.
:::

::: quiz
@q `new` ke steps mein kya **nahi** hota?
@options
- Naya object banta hai
- Naye object ka `[[Prototype]]` `Fn.prototype` set hota hai
- `Fn` naye object ko `this` bana ke chalta hai
- `Fn.prototype` ki saari properties naye object pe copy hoti hain
@answer 4
@explain Kuch copy nahi hota; naya object sirf `Fn.prototype` se link hota hai aur properties delegation se milti hain. Isi wajah se prototype pe baad mein add kiya method bhi existing instances ko milta hai.
:::

::: quiz
@q Constructor `function A() { this.x = 1; return 5; }` ke saath `new A()` kya deta hai?
@options
- `5`
- `{ x: 1 }` (A ka instance)
- `undefined`
- TypeError
@answer 2
@explain Primitive return ignore hota hai; `new` apna banaya object deta hai. Sirf object (ya function) return karne se result badalta hai.
:::

::: quiz
@q Derived class ke constructor mein `super()` se pehle `this.x = 1` likha. Kya hoga?
@options
- Chal jaayega, `super()` baad mein `x` overwrite nahi karega
- SyntaxError at parse time
- `new` karne pe ReferenceError: Must call super constructor before accessing 'this'
- `this` `undefined` hai, toh TypeError
@answer 3
@explain Derived class mein object parent constructor banata hai; `super()` se pehle `this` uninitialized (TDZ jaisa) hai, toh runtime pe ReferenceError aata hai.
:::

::: quiz
@q `obj instanceof Fn` asal mein kya check karta hai?
@options
- `obj.constructor === Fn`
- `Fn.prototype` obj ki prototype chain mein kahin hai ya nahi
- obj `new Fn()` se bana tha ya nahi
- `Fn` obj ki chain mein hai ya nahi
@answer 2
@explain `instanceof` chain mein `Fn.prototype` dhoondhta hai (default `Symbol.hasInstance`). `constructor` property ya creation history nahi dekhta; isliye `Object.setPrototypeOf` se fool ho sakta hai.
:::

::: quiz
@q `Object.create(null)` se bane `dict` pe `dict.hasOwnProperty('a')` kya karega?
@options
- `false` return karega
- `true` return karega agar `a` hai
- TypeError: `dict.hasOwnProperty` is not a function
- `undefined` return karega
@answer 3
@explain Null-prototype object `Object.prototype` se kuch inherit nahi karta, toh `hasOwnProperty` method hai hi nahi. `Object.hasOwn(dict, 'a')` sahi kaam karta hai.
:::

::: quiz
@q Class mein `#balance` private field hai. Class ke bahar `acc['#balance']` kya dega?
@options
- Private value
- `undefined`, kyunki ye ek alag public property naam (`"#balance"`) hai
- SyntaxError
- TypeError
@answer 2
@explain Bracket mein string `"#balance"` normal public key hai, private field se uska koi rishta nahi. `acc.#balance` class ke bahar likhoge toh SyntaxError aayega.
:::

::: quiz
@q `class Base { static n = 0; static inc() { this.n++; } } class Sub extends Base {}`. `Base.inc(); Sub.inc();` ke baad `Base.n` aur `Sub.n`?
@options
- `2` aur `2`
- `1` aur `2`
- `2` aur `0`
- `1` aur `1`
@answer 2
@explain `Sub.inc()` mein `this` = `Sub`. `this.n++` ne chain se `Base.n` (1) padha aur `Sub` pe own `n = 2` likha (shadowing). `Base.n` 1 hi raha.
:::

::: quiz
@q Naive deep merge mein user JSON `{"__proto__": {"isAdmin": true}}` merge kiya. Uske baad `({}).isAdmin` kya ho sakta hai, aur kyun?
@options
- `undefined`, kyunki `JSON.parse` `__proto__` key hata deta hai
- `true`, kyunki merge `target['__proto__']` (yaani `Object.prototype`) mein likh deta hai
- TypeError, kyunki `__proto__` read-only hai
- `undefined`, kyunki sirf merged object ka prototype badla
@answer 2
@explain `JSON.parse` `"__proto__"` ko own key banata hai. Naive merge `target['__proto__']` padhta hai jo getter se `Object.prototype` deta hai, aur recursion wahan `isAdmin = true` likhta hai. Ab har object inherit karta hai: prototype pollution.
:::
