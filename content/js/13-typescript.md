# TypeScript: generics, utility types, narrowing

Next.js project mein tum roz TypeScript likhte ho: props pe interface, API response pe type, kabhi kabhi `as any` jab compiler zid kare. Interview mein sawaal ek level neeche jaate hain: "`unknown` aur `any` mein kya farak hai?", "`Partial` khud likh ke dikhao", "ye union exhaustive kaise check karoge?", "`satisfies` kyun aaya?", "typed event emitter banao". Java developer ke liye achhi khabar: generics, bounded types, sealed hierarchies sab jaane-pehchaane hain. Buri khabar: TS ka type system **structural** hai aur runtime pe **poora gayab** ho jaata hai, toh Java wala intuition kai jagah galat jawab deta hai. Aage: TS asal mein kya karta hai (aur kya nahi), structural typing aur branded types, `type` vs `interface`, literal/union/intersection types, `any`/`unknown`/`never`/`void`, `as const` vs `satisfies` vs `as`, narrowing ke saare tareeke aur unki limits, generics (constraints, `keyof`, typed event emitter, `const` type parameters, `NoInfer`, variance), utility types aur unhe **khud implement karna** (mapped + conditional types, `infer`, template literal types), functions (overloads, `this`, async), enums vs alternatives, declaration merging, `tsconfig` ke zaroori flags, TypeScript 2026 mein kahan hai, aur 8 traps. Lagbhag har `ts` block is site ka validator `strict` mode mein type-check karta hai, aur jahan compile error dikhana hai wahan `// @ts-expect-error` laga hai, toh error aur uska asli message dono pakke hain. Runtime examples Node pe chalaye gaye hain (types strip karke).

## TypeScript asal mein kya hai: sirf compile time

TypeScript = JavaScript + static types. Compiler (`tsc`, ya TS 7 ka native `tsgo`) do kaam karta hai: **type-check** aur **types hata ke JavaScript emit**. Browser ya Node jo chalata hai usme ek bhi type nahi bachta. Interface, type alias, generic, annotation, `as`: sab gayab.

Java se compare karo. Java mein generics erase hote hain (`List<String>` runtime pe bas `List` hai, [Generics chapter](#/topic/java-10)), par **classes runtime pe zinda hain**: `obj instanceof String` kaam karta hai, galat cast pe `ClassCastException` aata hai, JVM har object ki class jaanti hai. TS mein ye safety net bhi nahi hai. `x as User` koi check nahi karta, bas compiler ko "mujh pe bharosa karo" bolta hai.

```ts run
interface User {
  id: number;
  name: string;
}

// Pretend this string came from fetch(): the server sent id as a string
const body = '{"id": "42", "name": "Asha"}';

const user = JSON.parse(body) as User;   // compiles: JSON.parse returns any, `as` trusts you
const nextId = user.id + 1;              // the type says number...

console.log(typeof user.id);
console.log(nextId);                     // ...the runtime does string concatenation
```

```output
string
421
```

Compiler ne `nextId` ko `number` maana, runtime pe woh `"421"` string nikla. Koi error nahi, koi warning nahi; bug aage jaake kisi total ya comparison mein phatega. Sabak: **types sirf tumhare code ke andar ka contract hain. Jahan data bahar se aata hai (API response, `localStorage`, form input, query params, env vars), wahan runtime validation chahiye.**

Haath se validation `unknown` se shuru hoti hai aur narrowing se type kamati hai:

```ts run
interface User {
  id: number;
  name: string;
}

function parseUser(data: unknown): User {
  if (typeof data !== 'object' || data === null) throw new Error('expected an object');
  if (!('id' in data) || typeof data.id !== 'number') throw new Error('id must be a number');
  if (!('name' in data) || typeof data.name !== 'string') throw new Error('name must be a string');
  return { id: data.id, name: data.name };   // no `as` needed: every field was narrowed
}

for (const body of ['{"id": 42, "name": "Asha"}', '{"id": "42", "name": "Asha"}', 'null']) {
  try {
    console.log('ok:', parseUser(JSON.parse(body)));
  } catch (e) {
    console.log('rejected:', (e as Error).message);
  }
}
```

```output
ok: { id: 42, name: 'Asha' }
rejected: id must be a number
rejected: expected an object
```

Real projects mein ye boilerplate **schema libraries** (zod, valibot, ArkType jaisi) se hota hai: schema ek baar likho, usi se runtime check bhi aur TS type bhi nikalo, taaki dono kabhi alag na hon:

```ts nocheck
import { z } from 'zod';

const UserSchema = z.object({ id: z.number(), name: z.string() });
type User = z.infer<typeof UserSchema>;            // { id: number; name: string }, derived from the schema

const user: User = UserSchema.parse(await res.json());   // throws with a readable error if the shape is wrong
```

Java mein ye kaam Jackson (deserialization ke waqt type mismatch pe exception) + Bean Validation karta hai. TS mein runtime pe kuch automatic nahi hota, toh boundary pe validation tumhari zimmedari hai.

TS code chalta kaise hai:

| Tool | Type-check karta hai? | Kya karta hai |
|---|---|---|
| `tsc` / `tsgo` | Haan | Check + JS emit (ya `noEmit` ke saath sirf check) |
| esbuild, SWC (Next.js, Vite ke andar) | Nahi | Sirf types strip karke JS banata hai, bahut tez |
| Node (`node file.ts`) | Nahi | Type stripping: types ki jagah whitespace, phir chala do |

Isliye Next.js mein dev server type errors ke bawajood chal jaata hai; `next build` alag se type-check karta hai, aur CI mein `tsc --noEmit` chalana achhi aadat hai.

## Structural typing: shape matter karta hai, naam nahi

Java **nominal** hai: `class Vec` tabhi `Point` hai jab woh `implements Point` likhe. TS **structural** hai: jiske paas required properties sahi types ke saath hain, woh assignable hai, naam ya `implements` se fark nahi padta. Compile-time duck typing.

```ts
interface Point {
  x: number;
  y: number;
}

class Vec {                      // never mentions Point
  x: number;
  y: number;
  z = 0;
  constructor(x: number, y: number) {
    this.x = x;
    this.y = y;
  }
}

function length(p: Point): number {
  return Math.hypot(p.x, p.y);
}

length(new Vec(3, 4));          // OK: Vec has x and y; the extra z does not matter
length({ x: 3, y: 4 });         // OK: a plain object literal

const p3 = { x: 1, y: 2, z: 3 };
length(p3);                     // OK: a variable may carry extra properties

// @ts-expect-error: excess property check on a FRESH object literal
length({ x: 1, y: 2, z: 3 });
```

Aakhri line ka error: `Object literal may only specify known properties, and 'z' does not exist in type 'Point'.` Ye **excess property check** hai, jo sirf **fresh object literal** (seedha wahin likha hua object) pe lagta hai. Logic: variable `p3` shayad kahin aur bhi use ho raha hai aur uski extra properties jaayaz hain, par literal seedha `Point` ki jagah likha hai, toh extra property almost hamesha typo hoti hai. Optional properties ke saath ye bada kaam aata hai:

```ts
interface Options {
  retries?: number;
  timeoutMs?: number;
}

function connect(options: Options): void {}

// @ts-expect-error: typo caught because the literal is fresh
connect({ timeoutMS: 500 });

const opts = { timeoutMS: 500 };
// @ts-expect-error: still caught here, by the "weak type" check
connect(opts);
```

Pehli line: `Object literal may only specify known properties, but 'timeoutMS' does not exist in type 'Options'. Did you mean to write 'timeoutMs'?`. Doosri line pe literal fresh nahi hai, phir bhi error aaya: `Type '{ timeoutMS: number; }' has no properties in common with type 'Options'.` Jis type ki **saari** properties optional hon (weak type), usme agar ek bhi property match na kare toh TS pakad leta hai. Par `{ retries: 3, timeoutMS: 500 }` variable se pass karo toh `retries` match ho gaya, typo nikal jaayega.

### Branded types: nominal jaisa behaviour

Structural typing ka side effect: `type UserId = string` aur `type OrderId = string` dono bas `string` hain, toh `loadUser(orderId)` compile ho jaata hai. Java mein `record UserId(String value)` likh ke alag type mil jaata hai (runtime wrapper ke saath). TS mein zero-cost tareeka hai **brand**: ek nakli property jo sirf type mein hai, runtime pe kabhi nahi.

```ts
type UserId = string & { readonly __brand: 'UserId' };
type OrderId = string & { readonly __brand: 'OrderId' };

// The only places where a plain string becomes an id: validate here, then cast once
const toUserId = (raw: string): UserId => raw as UserId;
const toOrderId = (raw: string): OrderId => raw as OrderId;

function loadUser(id: UserId): void {}

const userId = toUserId('u-17');
const orderId = toOrderId('o-90');

loadUser(userId);              // OK
userId.toUpperCase();          // still a string for every string operation

// @ts-expect-error: an OrderId is not a UserId
loadUser(orderId);
// @ts-expect-error: neither is a plain string
loadUser('u-17');
```

Errors: `Argument of type 'OrderId' is not assignable to parameter of type 'UserId'.` (saath mein detail ki `"OrderId"` aur `"UserId"` brands match nahi karte) aur `Argument of type 'string' is not assignable to parameter of type 'UserId'.` Runtime pe `userId` sirf `"u-17"` string hai. Ek aur cheez: TS classes bhi structural hain, **par `private`/`#private` fields wali class nominal jaisi behave karti hai**: do classes jinke private fields same naam ke hon, ek doosre ko assign nahi hoti.

::: interview
"Structural vs nominal typing?" ka jawab: "Java nominal hai: assignability declared relationship se aati hai (`extends`/`implements`). TS structural hai: agar shape match karti hai toh assignable hai, chahe types ka koi rishta na ho. Fayda: plain object literals, mocks, aur libraries ke beech types bina adapter ke kaam karte hain. Nuksaan: `UserId` aur `OrderId` dono `string` hon toh mix ho sakte hain; uske liye branded types (`string & { __brand: 'UserId' }`) use karte hain. Fresh object literals pe excess property check typos pakadta hai."
:::

## `type` vs `interface`

Dono object ki shape bata sakte hain, aur aam taur pe interchangeable hain. Farak kinaron pe hai:

```ts
type Expect<T extends true> = T;
type Equal<A, B> = (<X>() => X extends A ? 1 : 2) extends (<X>() => X extends B ? 1 : 2) ? true : false;

// 1. Declaration merging: two interface declarations with the same name become one
interface Settings {
  theme: string;
}
interface Settings {
  fontSize: number;
}
const s: Settings = { theme: 'dark', fontSize: 14 };   // needs both

// A type alias cannot be reopened
// @ts-expect-error: Duplicate identifier 'Config'.
type Config = { a: string };
// @ts-expect-error: Duplicate identifier 'Config'.
type Config = { b: number };

// 2. `extends` checks for conflicts; `&` silently produces never
interface Base {
  id: string;
}
// @ts-expect-error: Interface 'BadChild' incorrectly extends interface 'Base'.
interface BadChild extends Base {
  id: number;
}
type Mixed = Base & { id: number };          // no error at the declaration...
type _t1 = Expect<Equal<Mixed['id'], never>>; // ...but id is string & number = never

// 3. Unions, tuples, primitives, mapped and conditional types: only `type` can name them
type Status = 'open' | 'closed';
type Pair = [key: string, value: number];
type Nullable<T> = T | null;
```

| | `interface` | `type` |
|---|---|---|
| Object shape | ✓ | ✓ |
| Union, tuple, primitive alias, mapped/conditional type | ✗ | ✓ |
| Declaration merging (dobara khol ke fields jodna) | ✓ | ✗ (`Duplicate identifier`) |
| Extend karna | `extends`: conflict pe turant error | `&`: conflict pe chupchaap `never` |
| Class `implements` kar sakti hai | ✓ | ✓ (agar object type ho) |
| Implicit index signature (`Record<string, unknown>` ko assignable) | ✗ (Trap 5) | ✓ |
| Error messages / compiler performance | Naam se dikhte hain, `extends` relations cache hote hain | Badi intersections expand hokar lambi aur slow ho sakti hain |

Practical rule jo zyada teams follow karti hain: **object shapes aur public API ke liye `interface`** (extendable, achhe errors), **unions, utility compositions aur computed types ke liye `type`**. Ek codebase mein consistent raho; interview mein table wale farak bolna kaafi hai. Declaration merging ka faayda aage library types extend karne mein dikhega.

## Literal types, unions, intersections

### Literal types aur widening

`'GET'` sirf ek string value nahi, ek **type** bhi hai jisme bas ek value hai. TS kab literal type rakhta hai aur kab use `string` tak "widen" karta hai, ye mutability pe depend karta hai:

```ts
type Expect<T extends true> = T;
type Equal<A, B> = (<X>() => X extends A ? 1 : 2) extends (<X>() => X extends B ? 1 : 2) ? true : false;

type Method = 'GET' | 'POST';
function send(method: Method): void {}

let a = 'GET';                     // let can be reassigned, so it widens
const b = 'GET';                   // const never changes, so it stays literal
type _t1 = Expect<Equal<typeof a, string>>;
type _t2 = Expect<Equal<typeof b, 'GET'>>;

send(b);
// @ts-expect-error: Argument of type 'string' is not assignable to parameter of type 'Method'.
send(a);

const req = { method: 'GET' };     // object properties are mutable, so they widen too
type _t3 = Expect<Equal<typeof req.method, string>>;
// @ts-expect-error: same error, req.method is string
send(req.method);

const req2 = { method: 'GET' } as const;   // as const: readonly + literal all the way down
type _t4 = Expect<Equal<typeof req2, { readonly method: 'GET' }>>;
send(req2.method);

const req3: { method: Method } = { method: 'GET' };   // or annotate where it is declared
send(req3.method);
```

Ye React/fetch code mein roz hota hai: `const options = { method: 'POST' }; fetch(url, options)` theek hai kyunki `RequestInit.method` `string` hai, par apne strict `Method` type ke saath wahi object fail hota hai. Fix: `as const`, annotation, ya `satisfies` (aage).

### Union (`|`) aur intersection (`&`)

Union `A | B` = value A **ya** B. Jab tak narrow na karo, sirf woh members use kar sakte ho jo dono mein common hain. Intersection `A & B` = value A **aur** B dono, toh saari properties milti hain.

```ts
type Expect<T extends true> = T;
type Equal<A, B> = (<X>() => X extends A ? 1 : 2) extends (<X>() => X extends B ? 1 : 2) ? true : false;

function format(v: string | number): string {
  v.toString();                  // OK: both string and number have toString
  // @ts-expect-error: toFixed exists only on number
  v.toFixed(2);
  return typeof v === 'number' ? v.toFixed(2) : v.trim();   // narrow first, then use
}

type WithId = { id: string };
type WithTimestamps = { createdAt: Date; updatedAt: Date };
type Entity = WithId & WithTimestamps;          // all three properties
const e: Entity = { id: 'p-1', createdAt: new Date(0), updatedAt: new Date(0) };

type _t1 = Expect<Equal<string & number, never>>;            // no value is both
type _t2 = Expect<Equal<'a' | 'b' | 'a', 'a' | 'b'>>;        // unions are sets
type _t3 = Expect<Equal<('a' | 'b') & ('b' | 'c'), 'b'>>;    // intersection of sets
```

`v.toFixed(2)` ka error: `Property 'toFixed' does not exist on type 'string | number'. Property 'toFixed' does not exist on type 'string'.`

Java mein union types nahi hain. Sabse paas cheez multi-catch (`catch (IOException | SQLException e)`) hai, aur modelling ke liye sealed interface. TS mein union first-class hai, aur aage dekhoge ki narrowing ke saath yahi TS ka sabse powerful tool hai.

## `any`, `unknown`, `never`, `void`

```ts
// any: checking switched OFF, in both directions
let a: any = JSON.parse('{"x": 1}');
a.foo.bar();                      // compiles (and would crash at runtime)
const n: number = a;              // any flows silently into every type

// unknown: "could be anything, prove it first"
let u: unknown = JSON.parse('{"x": 1}');
// @ts-expect-error: 'u' is of type 'unknown'.
u.foo;
// @ts-expect-error: Type 'unknown' is not assignable to type 'number'.
const m: number = u;
if (typeof u === 'number') {
  const ok: number = u;           // narrowed: fine
}

// never: the empty type. Nothing is assignable to it; it is assignable to everything.
function fail(message: string): never {
  throw new Error(message);
}
const s: string = fail('unreachable');   // never fits anywhere

// void: "the return value is not meant to be used"
function log(message: string): void {
  console.log(message);
}
const nums: number[] = [];
[1, 2, 3].forEach(x => nums.push(x));    // push returns number; a void callback may return a value
```

| Type | Matlab | Kisko assign ho sakta hai | Java analogy |
|---|---|---|---|
| `any` | Type checking band | Sab kuch, aur sab kuch isme | Raw types + har jagah unchecked cast |
| `unknown` | Kuch bhi ho sakta hai, pehle check karo | Kuch bhi isme aa sakta hai; ye sirf `unknown`/`any` mein jaata hai | `Object` (use karne se pehle `instanceof`) |
| `never` | Koi value possible nahi | Sab mein jaata hai, isme kuch nahi | Koi type nahi; jaise method jo hamesha throw kare |
| `void` | Return value use mat karo | Functions ka return type | `void` |

Rules: **external data ko `unknown` do, `any` nahi.** `any` contagious hai: `a.foo` bhi `any`, `a.foo.bar()` bhi `any`, aur woh chupchaap typed code mein ghus jaata hai. `strict` mein `catch (e)` ka `e` bhi `unknown` hota hai (`useUnknownInCatchVariables`), isliye `e.message` se pehle `e instanceof Error` check karte hain. `never` teen jagah dikhta hai: function jo kabhi return nahi karta, impossible intersection (`string & number`), aur exhaustive check ke baad bacha hua union (aage).

`void` callback wali baat Trap 8 mein: `() => void` type ka function value return kar sakta hai, bas caller ko woh value use nahi karni chahiye.

## `as const`, `satisfies` aur `as`: kaun kya bhoolta hai

Teen syntax jo milte-julte dikhte hain par bilkul alag kaam karte hain. Ek route config se samjho:

```ts
type Expect<T extends true> = T;
type Equal<A, B> = (<X>() => X extends A ? 1 : 2) extends (<X>() => X extends B ? 1 : 2) ? true : false;

type Route = { path: string; auth: boolean };

// 1. Annotation: checked, but the variable's type IS the annotation; specific keys are forgotten
const routesA: Record<string, Route> = {
  home: { path: '/', auth: false },
  orders: { path: '/orders', auth: true },
};
routesA.ordrs;                                   // typo, no error: every string key is "valid"
type _t1 = Expect<Equal<keyof typeof routesA, string>>;

// 2. satisfies (TS 4.9): checked against Route, but the inferred type is kept
const routesB = {
  home: { path: '/', auth: false },
  orders: { path: '/orders', auth: true },
} satisfies Record<string, Route>;
// @ts-expect-error: Property 'ordrs' does not exist on type '{ home: ...; orders: ...; }'.
routesB.ordrs;
type _t2 = Expect<Equal<keyof typeof routesB, 'home' | 'orders'>>;

const routesBad = {
  // @ts-expect-error: auth is missing, satisfies still checks every entry
  home: { path: '/' },
} satisfies Record<string, Route>;

// 3. as (type assertion): "trust me". Missing properties are NOT reported.
const routeC = { path: '/' } as Route;          // compiles, but routeC.auth is undefined at runtime
// @ts-expect-error: only impossible conversions are rejected
const nope = 'hello' as number;
const forced = 'hello' as unknown as number;     // the escape hatch: compiles, and is a lie

// 4. as const + satisfies: literal, readonly AND checked
const ROLES = ['admin', 'editor', 'viewer'] as const satisfies readonly string[];
type Role = (typeof ROLES)[number];
type _t3 = Expect<Equal<Role, 'admin' | 'editor' | 'viewer'>>;
```

`'hello' as number` ka error: `Conversion of type 'string' to type 'number' may be a mistake because neither type sufficiently overlaps with the other. If this was intentional, convert the expression to 'unknown' first.` Assertion sirf tab allowed hai jab ek type doosre ki taraf assignable ho; `{ path: '/' }` aur `Route` mein overlap hai, isliye missing `auth` chupchaap nikal gaya.

| Syntax | Check hota hai? | Variable ka type | Kab use karo |
|---|---|---|---|
| `const x: T = value` | Haan | `T` (value ki specific info gayi) | Jab tum chahte ho ki baaki code sirf `T` dekhe |
| `value satisfies T` | Haan | Inferred type (specific keys/literals bache) | Config objects, lookup maps: check bhi chahiye aur exact keys bhi |
| `value as T` | Sirf "koi overlap hai?" | `T`, chahe value kuch aur ho | Jab tum compiler se zyada jaante ho (DOM element ka exact type), kam se kam |
| `value as const` | Nahi (bas inference badalta hai) | Deep readonly literal types | Constant tables, tuples, union banane ke liye arrays |
| `value!` | Nahi | `null`/`undefined` hata deta hai | Jab tumhe pakka pata hai ki value hai (DOM root element) |

::: tip
`as` ko code review mein ek chhota sa red flag samjho: har `as` ek jagah hai jahan compiler tumhari baat maan raha hai bina check kiye. `as unknown as X` double assertion toh compiler ko poori tarah band karna hai. Pehle narrowing, `satisfies` ya ek type guard try karo.
:::

## Narrowing: union ko check karke chhota karna

Narrowing TS ka dil hai. Compiler tumhare `if`, `switch`, `return`, `throw` follow karta hai (**control flow analysis**) aur har point pe variable ka type chhota karta jaata hai. Java mein `if (o instanceof String s)` pattern matching yahi karta hai, bas TS mein ye har tarah ke check ke saath hota hai.

### `typeof`

`typeof x === 'string' | 'number' | 'bigint' | 'boolean' | 'symbol' | 'undefined' | 'object' | 'function'` sab narrow karte hain. Classic trap: **`typeof null === 'object'`** (JS ka purana bug, [Coercion chapter](#/topic/js-05)), toh `'object'` check `null` ko nahi hataata:

```ts
function describe(x: string[] | Record<string, number> | null): string {
  if (typeof x === 'object') {
    // @ts-expect-error: 'x' is possibly 'null'.
    return x.toString();
  }
  return 'unreachable';
}

function describeFixed(x: string[] | Record<string, number> | null): string {
  if (x === null) return 'nothing';
  if (Array.isArray(x)) return `list of ${x.length}`;      // Array.isArray narrows to string[]
  return `map with ${Object.keys(x).length} keys`;         // only the Record is left
}
```

### Truthiness: `0` aur `''` ka trap

`if (x)` `null`/`undefined` hataata hai, par JS mein `0`, `''`, `NaN` aur `false` bhi falsy hain. Type system mein `if (count)` ke andar `count` `number` hi rehta hai; TS ye nahi bolta ki tumne `0` wala case bhi gira diya:

```ts run
function label(count?: number): string {
  if (count) return `${count} items`;          // type inside: number
  return 'no count given';                     // reached for undefined AND for 0
}

function labelFixed(count?: number): string {
  if (count !== undefined) return `${count} items`;
  return 'no count given';
}

console.log(label(3));
console.log(label(0));                         // bug: zero items looks like "no count"
console.log(labelFixed(0));

const pageSize = (input: number | undefined) => [input || 20, input ?? 20];
console.log(pageSize(0));                      // || replaces 0, ?? replaces only null/undefined
```

```output
3 items
no count given
0 items
[ 20, 0 ]
```

Rule: optional **number ya string** ke liye `!== undefined` (ya `!= null`) aur `??` use karo; `if (x)` aur `||` sirf objects ke liye safe hain. React mein `{count && <Badge/>}` isi wajah se screen pe `0` render kar deta hai.

### Equality, `in`, `instanceof`

```ts
// Equality: x === y narrows both sides to the common type
function same(a: string | number, b: string | boolean): void {
  if (a === b) {
    a.toUpperCase();                 // both are string here
    b.toUpperCase();
  }
}

// x != null removes BOTH null and undefined (the one good use of loose equality)
function len(s: string | null | undefined): number {
  return s != null ? s.length : 0;
}

// `in`: narrows by property presence
type Fish = { swim(): void };
type Bird = { fly(): void };
function move(animal: Fish | Bird): void {
  if ('swim' in animal) animal.swim();
  else animal.fly();
}

// instanceof: works with classes, because classes exist at runtime
class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}
function toMessage(e: unknown): string {
  if (e instanceof HttpError) return `HTTP ${e.status}: ${e.message}`;
  if (e instanceof Error) return e.message;
  return String(e);
}

interface User {
  id: number;
}
function isUser(x: unknown): boolean {
  // @ts-expect-error: 'User' only refers to a type, but is being used as a value here.
  return x instanceof User;
}
```

Aakhri example Java developers ko chaunkata hai. Java mein interface runtime pe ek `Class` hai, toh `x instanceof Comparable` chalta hai. TS interface runtime pe exist hi nahi karta, toh `instanceof` sirf classes (constructor functions) ke saath kaam karta hai. Interfaces ke liye `in` checks ya type guard functions.

### Discriminated unions aur exhaustive `switch`

Sabse important pattern. Har variant mein ek common literal property (**discriminant**, jaise `kind`, `type`, `status`) rakho, aur `switch` usi pe karo. Har `case` mein TS exact variant jaanta hai. `default` mein bacha type `never` hona chahiye; agar nahi hai, matlab koi case chhoot gaya:

```ts run
type Shape =
  | { kind: 'circle'; radius: number }
  | { kind: 'square'; side: number }
  | { kind: 'rect'; width: number; height: number };

function assertNever(x: never): never {
  throw new Error(`Unhandled variant: ${JSON.stringify(x)}`);
}

function area(s: Shape): number {
  switch (s.kind) {
    case 'circle':
      return Math.PI * s.radius ** 2;     // s: { kind: 'circle'; radius: number }
    case 'square':
      return s.side ** 2;
    case 'rect':
      return s.width * s.height;
    default:
      return assertNever(s);              // s: never, if every case is handled
  }
}

const shapes: Shape[] = [
  { kind: 'circle', radius: 1 },
  { kind: 'square', side: 3 },
  { kind: 'rect', width: 2, height: 5 },
];
for (const s of shapes) console.log(s.kind, area(s).toFixed(2));

// What runtime data can still do, because types are erased:
try {
  area(JSON.parse('{"kind": "triangle", "base": 3}'));
} catch (e) {
  console.log((e as Error).message);
}
```

```output
circle 3.14
square 9.00
rect 10.00
Unhandled variant: {"kind":"triangle","base":3}
```

Ab koi naya variant jode aur `area` update karna bhool jaaye:

```ts
type Shape =
  | { kind: 'circle'; radius: number }
  | { kind: 'square'; side: number }
  | { kind: 'triangle'; base: number; height: number };   // new variant

function assertNever(x: never): never {
  throw new Error(`Unhandled variant: ${JSON.stringify(x)}`);
}

function area(s: Shape): number {
  switch (s.kind) {
    case 'circle':
      return Math.PI * s.radius ** 2;
    case 'square':
      return s.side ** 2;
    default:
      // @ts-expect-error: the triangle case is missing, so s is not never here
      return assertNever(s);
  }
}

// Without a helper function: assign to a never-typed variable
function perimeter(s: Shape): number {
  switch (s.kind) {
    case 'circle':
      return 2 * Math.PI * s.radius;
    case 'square':
      return 4 * s.side;
    case 'triangle':
      return 3 * s.base;                    // pretend it is equilateral
    default: {
      const exhaustive: never = s;          // compile error here the day a variant is added
      return exhaustive;
    }
  }
}
```

Error: `Argument of type '{ kind: "triangle"; base: number; height: number; }' is not assignable to parameter of type 'never'.` Compiler ne bataya **kaunsa** variant chhoota. Ye Java 21 ke sealed interface + pattern matching `switch` ka TS version hai ([Modern Java chapter](#/topic/java-13)):

```java
sealed interface Shape permits Circle, Square {}
record Circle(double radius) implements Shape {}
record Square(double side) implements Shape {}

class Areas {
    static double area(Shape s) {
        return switch (s) {                  // no default: the compiler checks every permitted type
            case Circle c -> Math.PI * c.radius() * c.radius();
            case Square q -> q.side() * q.side();
        };
    }
}
```

| | Java sealed + `switch` | TS discriminated union |
|---|---|---|
| Variants kaise | `permits` list, har variant ek class/record | Union of object types, ek common literal field |
| Branch kaise chunti hai | Runtime type (class) | Discriminant field ki value |
| Exhaustiveness | Compiler, `switch` expression mein built in | `never` check (`assertNever` / `const _: never`), ya lint rule |
| Runtime pe galat data | Possible nahi (type runtime pe hai) | Possible, isliye `assertNever` throw karta hai |

Real use: API/UI state `{ status: 'loading' } | { status: 'success'; data: T } | { status: 'error'; error: string }`, Redux actions, WebSocket messages, `Result` types. Booleans ki jagah discriminant rakhne se "isLoading true aur error bhi set" jaise impossible states type level pe hi ban nahi sakte.

### User-defined type guards: `x is Foo`

Jab check kisi function mein hai, TS ko batana padta hai ki `true` ka matlab kya hai. Return type `x is Foo` = **type predicate**:

```ts
interface User {
  id: number;
  name: string;
}

function isUser(x: unknown): x is User {
  return typeof x === 'object' && x !== null
    && 'id' in x && typeof x.id === 'number'
    && 'name' in x && typeof x.name === 'string';
}

function greet(data: unknown): string {
  if (isUser(data)) return `Hi ${data.name}`;   // data: User
  return 'Hi stranger';                          // data: unknown
}

const mixed: unknown[] = [{ id: 1, name: 'Asha' }, 42, { id: 2 }];
const users = mixed.filter(isUser);             // User[]: filter has an overload for predicates
```

Khatra: TS predicate ki body ko verify **nahi** karta. Galat guard likha toh compiler aankh band karke maanega:

```ts run
function isNumber(x: unknown): x is number {
  return typeof x === 'string';              // bug: the body is not checked against the predicate
}

const v: unknown = 'abc';
try {
  if (isNumber(v)) console.log(v.toFixed(2));   // compiles: v is "number" here
} catch (e) {
  console.log((e as Error).message);
}
```

```output
v.toFixed is not a function
```

Type guard ek chhota `as` hi hai, bas ek jagah pe centralised. Unhe chhota, tested aur boundary pe rakho.

### Assertion functions: `asserts x is Foo`

Type guard `if` ke andar narrow karta hai. **Assertion function** call ke **baad** wale poore code ko narrow karta hai, kyunki fail hone pe woh throw karta hai (Java ka `Objects.requireNonNull` jaisa, par type system ko pata hota hai):

```ts
function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function assertIsDefined<T>(value: T, name: string): asserts value is NonNullable<T> {
  if (value === undefined || value === null) throw new Error(`${name} is missing`);
}

function checkout(cartId: string | undefined, total: number | null): string {
  assertIsDefined(cartId, 'cartId');
  assert(total !== null && total > 0, 'total must be positive');
  return `${cartId.toUpperCase()}: ${total.toFixed(2)}`;   // both narrowed from here on
}

// Gotcha: the function must be called through a name with an EXPLICIT type
const assertArrow = (condition: unknown): asserts condition => {
  if (!condition) throw new Error('failed');
};
function useIt(x: string | null): void {
  // @ts-expect-error: Assertions require every name in the call target to be declared with an explicit type annotation.
  assertArrow(x !== null);
}
```

Fix: `function` declaration use karo, ya `const assertArrow: (c: unknown) => asserts c = ...` explicit type ke saath.

### Inferred type predicates (TS 5.5)

Pehle `.filter(x => x !== undefined)` ka result type nahi badalta tha, aur log `as string[]` likhte the. TS 5.5 se compiler simple arrow functions se predicate khud infer karta hai:

```ts
type Expect<T extends true> = T;
type Equal<A, B> = (<X>() => X extends A ? 1 : 2) extends (<X>() => X extends B ? 1 : 2) ? true : false;

const ids = ['a', undefined, 'b', ''];
type _t0 = Expect<Equal<typeof ids, (string | undefined)[]>>;

const defined = ids.filter(x => x !== undefined);
type _t1 = Expect<Equal<typeof defined, string[]>>;                 // inferred: x is string

const truthy = ids.filter(x => !!x);
type _t2 = Expect<Equal<typeof truthy, (string | undefined)[]>>;    // NOT narrowed

const viaBoolean = ids.filter(Boolean);
type _t3 = Expect<Equal<typeof viaBoolean, (string | undefined)[]>>; // NOT narrowed either

const isDefined = (x: string | undefined) => x !== undefined;       // hover: (x) => x is string
```

`x => !!x` kyun narrow nahi hua? Inferred predicate ka rule do-tarfa hai: `true` ka matlab "x string hai" **aur** `false` ka matlab "x string nahi hai". `!!x` `''` ke liye bhi `false` deta hai, aur `''` string hai, toh doosri shart tooti. Compiler ne sahi kiya: `!!x` sach mein khali strings bhi hataata hai.

### Control flow analysis ki limits

Narrowing ek local, flow-based analysis hai. Do jagah woh bhool jaata hai ya galat bharosa karta hai:

```ts
function lostInCallback(): void {
  let value: string | undefined = Math.random() > 0.5 ? 'x' : undefined;
  if (value !== undefined) {
    setTimeout(() => {
      // @ts-expect-error: 'value' is possibly 'undefined'.
      console.log(value.length);       // the callback may run after the reassignment below
    }, 0);
  }
  value = undefined;
}

function keptInCallback(input: string | undefined): void {
  if (input === undefined) return;
  setTimeout(() => console.log(input.length), 0);   // fine: input is never reassigned (TS 5.4+)
}
```

Pehla case: callback baad mein chalega, aur `let value` baad mein reassign hota hai, toh narrowing callback mein trust nahi hoti. `const` ke saath ye hamesha se theek tha; TS 5.4 se `let` aur parameters ki narrowing bhi closure mein bachi rehti hai, agar narrowing ke baad unhe kahin reassign nahi kiya gaya. Fix: `const v = value;` copy karke callback mein `v` use karo.

Doosri limit ulti hai, **unsound**: function call ke baad TS object properties ki narrowing reset nahi karta, kyunki har call pe reset karna har code ko unusable bana deta:

```ts run
type Session = { user: string | null };
const session: Session = { user: 'asha' };

function logout(): void {
  session.user = null;                 // mutates the object behind the caller's back
}

if (session.user !== null) {
  logout();
  try {
    console.log(session.user.length);  // TS still thinks string here
  } catch (e) {
    console.log((e as Error).message);
  }
}
```

```output
Cannot read properties of null (reading 'length')
```

Ye trade-off jaan-boojh kar hai. Mutable shared state ke saath narrowing pe kam bharosa karo; value ko pehle local `const` mein nikaal lo.

## Generics

### Generic functions aur inference

```ts
type Expect<T extends true> = T;
type Equal<A, B> = (<X>() => X extends A ? 1 : 2) extends (<X>() => X extends B ? 1 : 2) ? true : false;

function first<T>(items: readonly T[]): T | undefined {
  return items[0];
}

const n = first([10, 20]);                 // T inferred as number
const s = first<string>([]);               // or given explicitly
type _t1 = Expect<Equal<typeof n, number | undefined>>;

function pair<A, B>(a: A, b: B): [A, B] {
  return [a, b];
}
const p = pair('qty', 3);
type _t2 = Expect<Equal<typeof p, [string, number]>>;
```

Java ka `static <T> T first(List<T> xs)` jaisa hi hai, aur inference bhi arguments se hoti hai. Ek farak: TS mein type argument `fn<string>(...)` call site pe likhte ho, Java mein `Util.<String>first(...)`.

### Constraints: `T extends ...`

```ts
type Expect<T extends true> = T;
type Equal<A, B> = (<X>() => X extends A ? 1 : 2) extends (<X>() => X extends B ? 1 : 2) ? true : false;

// Without generics: the result forgets everything except id
function indexByIdLossy(items: { id: string }[]): Map<string, { id: string }> {
  return new Map(items.map(i => [i.id, i]));
}

// With a constrained generic: T must HAVE an id, and T is kept whole
function indexById<T extends { id: string }>(items: readonly T[]): Map<string, T> {
  return new Map(items.map(i => [i.id, i]));
}

const products = [{ id: 'p-1', price: 499 }, { id: 'p-2', price: 99 }];
const byId = indexById(products);
type _t1 = Expect<Equal<typeof byId, Map<string, { id: string; price: number }>>>;
byId.get('p-1')?.price;                     // still knows about price

// @ts-expect-error: { name: string } has no id
indexById([{ name: 'x' }]);
```

Java mein `<T extends Comparable<T>>` jaisa bounded type. Farak: TS constraint structural hai, `T` ko kisi interface ko `implements` nahi karna, bas `id: string` hona chahiye. Constraint ka asli point: **parameter ko constraint type do toh specific type kho jaata hai; generic + constraint do toh dono milte hain.**

### `keyof` aur indexed access: `getProp`

`keyof T` = T ki keys ka union. `T[K]` = us key ki value ka type. Inko jodke interview ka classic:

```ts
type Expect<T extends true> = T;
type Equal<A, B> = (<X>() => X extends A ? 1 : 2) extends (<X>() => X extends B ? 1 : 2) ? true : false;

interface User {
  id: number;
  name: string;
  email?: string;
}

type _t1 = Expect<Equal<keyof User, 'id' | 'name' | 'email'>>;
type _t2 = Expect<Equal<User['name'], string>>;
type _t3 = Expect<Equal<User['email'], string | undefined>>;
type _t4 = Expect<Equal<User['id' | 'name'], number | string>>;

function getProp<T, K extends keyof T>(obj: T, key: K): T[K] {
  return obj[key];
}

const u: User = { id: 1, name: 'Asha' };
const id = getProp(u, 'id');               // number, not number | string | undefined
const name = getProp(u, 'name');           // string
type _t5 = Expect<Equal<typeof id, number>>;
// @ts-expect-error: Argument of type '"age"' is not assignable to parameter of type 'keyof User'.
getProp(u, 'age');

function pluck<T, K extends keyof T>(items: readonly T[], key: K): T[K][] {
  return items.map(i => i[key]);
}
const names = pluck([u], 'name');
type _t6 = Expect<Equal<typeof names, string[]>>;

// typeof + [number]: a union type from a constant array
const SIZES = ['S', 'M', 'L'] as const;
type Size = (typeof SIZES)[number];
type _t7 = Expect<Equal<Size, 'S' | 'M' | 'L'>>;
```

`K extends keyof T` likhna zaroori hai. Agar `key: keyof T` likhte aur return `T[keyof T]`, toh `getProp(u, 'id')` `number | string | undefined` deta. Alag type parameter `K` se TS ko exact key (`'id'`) yaad rehti hai.

### Defaults

```ts
interface ApiResponse<TData = unknown, TError = string> {
  data?: TData;
  error?: TError;
  status: number;
}

const r1: ApiResponse = { status: 204 };                                 // data: unknown
const r2: ApiResponse<{ total: number }> = { status: 200, data: { total: 3 } };
```

Java mein type parameters ke defaults nahi hote. TS mein ye library APIs mein common hai (`useState<S = undefined>`, React types).

### Generic class: typed event emitter

Common interview task: "event emitter banao jisme event name galat ho ya payload ka shape galat ho toh compile error aaye". Trick: ek **event map** type (event name → payload) aur har method mein `E extends keyof Events`:

```ts run
type Listener<P> = (payload: P) => void;

class TypedEmitter<Events extends Record<string, unknown>> {
  private listeners: { [E in keyof Events]?: Listener<Events[E]>[] } = {};

  on<E extends keyof Events>(event: E, fn: Listener<Events[E]>): () => void {
    const list = this.listeners[event] ?? [];
    list.push(fn);
    this.listeners[event] = list;
    return () => this.off(event, fn);              // unsubscribe handle
  }

  off<E extends keyof Events>(event: E, fn: Listener<Events[E]>): void {
    this.listeners[event] = this.listeners[event]?.filter(l => l !== fn);
  }

  emit<E extends keyof Events>(event: E, payload: Events[E]): void {
    this.listeners[event]?.forEach(l => l(payload));
  }
}

type ShopEvents = {
  orderPlaced: { orderId: string; amount: number };
  orderCancelled: { orderId: string; reason: string };
};

const bus = new TypedEmitter<ShopEvents>();
const stop = bus.on('orderPlaced', e => console.log(`placed ${e.orderId} for ${e.amount}`));
bus.on('orderCancelled', e => console.log(`cancelled ${e.orderId}: ${e.reason}`));

bus.emit('orderPlaced', { orderId: 'o-1', amount: 499 });
stop();
bus.emit('orderPlaced', { orderId: 'o-2', amount: 99 });     // nobody listens any more
bus.emit('orderCancelled', { orderId: 'o-1', reason: 'changed mind' });

function wrongUsage(): void {                                 // never called: compile-time checks only
  // @ts-expect-error: amount is missing from the payload
  bus.emit('orderPlaced', { orderId: 'o-3' });
  // @ts-expect-error: no such event
  bus.on('orderShipped', () => {});
  // @ts-expect-error: the listener reads a property the payload does not have
  bus.on('orderCancelled', e => e.amount);
}
```

```output
placed o-1 for 499
cancelled o-1: changed mind
```

Listener ke `e` ka type khud aaya: `bus.on('orderPlaced', e => ...)` mein `E` = `'orderPlaced'`, toh `e: { orderId: string; amount: number }`. Interviewer follow-ups: `once()` (wrapper jo khud ko `off` kare), listener ke throw karne pe baaki listeners chalein ya nahi, memory leak se bachne ke liye unsubscribe handle. Ek detail: `ShopEvents` ko `type` se banaya hai. `interface` se banate toh `Record<string, unknown>` constraint fail hota (Trap 5).

### `const` type parameters (TS 5.0)

Generic function ko literal argument pass karo toh TS aam taur pe use widen kar deta hai. `const` modifier bolta hai "jaise caller ne `as const` likha ho waise infer karo":

```ts
type Expect<T extends true> = T;
type Equal<A, B> = (<X>() => X extends A ? 1 : 2) extends (<X>() => X extends B ? 1 : 2) ? true : false;

function routes<T extends readonly string[]>(paths: T): T {
  return paths;
}
function routesConst<const T extends readonly string[]>(paths: T): T {
  return paths;
}

const r1 = routes(['/home', '/cart']);
const r2 = routesConst(['/home', '/cart']);
type _t1 = Expect<Equal<typeof r1, string[]>>;
type _t2 = Expect<Equal<typeof r2, readonly ['/home', '/cart']>>;
```

Caller ko `as const` yaad rakhne ki zaroorat nahi padti; library authors (router, form, state machine APIs) isi se exact literal types nikaalte hain. Constraint ko `readonly` array rakho, kyunki `const` inference readonly tuple banata hai.

### `NoInfer` (TS 5.4)

Kabhi ek parameter se type infer hona chahiye aur doosre ko sirf **check** hona chahiye:

```ts
function createMachine<S extends string>(states: S[], initial: S): void {}
createMachine(['idle', 'loading'], 'done');      // no error! S became 'idle' | 'loading' | 'done'

function createMachineSafe<S extends string>(states: S[], initial: NoInfer<S>): void {}
createMachineSafe(['idle', 'loading'], 'idle');
// @ts-expect-error: Argument of type '"done"' is not assignable to parameter of type '"idle" | "loading"'.
createMachineSafe(['idle', 'loading'], 'done');
```

Pehle version mein `'done'` ne bhi `S` ki inference mein vote diya, toh galti chhup gayi. `NoInfer<S>` us position ko inference se bahar kar deta hai.

### Variance: Java wildcards vs TS

Java mein `List<Dog>` `List<Animal>` nahi hai (invariant), isliye `? extends`/`? super` aur PECS rule ([Generics chapter](#/topic/java-10)). TS mein generics structurally compare hote hain, aur kuch jagah jaan-boojh kar unsound hain:

```ts
interface Animal {
  name: string;
}
interface Dog extends Animal {
  bark(): void;
}

// Arrays are covariant (unsound, like Java arrays, but without ArrayStoreException)
const dogs: Dog[] = [];
const animals: Animal[] = dogs;                // allowed
const readonlyAnimals: readonly Animal[] = dogs;  // the safe version: no push possible

// Function parameters: contravariant under strictFunctionTypes...
type AnimalHandler = (a: Animal) => void;
const dogHandler = (d: Dog) => d.bark();
// @ts-expect-error: a handler that needs a Dog cannot accept every Animal
const h: AnimalHandler = dogHandler;

// ...but METHOD syntax is still bivariant (unsafe), property syntax is checked
interface MethodStyle {
  handle(a: Animal): void;
}
interface PropertyStyle {
  handle: (a: Animal) => void;
}
const m: MethodStyle = { handle: dogHandler };      // compiles
// @ts-expect-error: same assignment, property syntax: error
const p: PropertyStyle = { handle: dogHandler };

// Explicit variance annotations (TS 4.7): out = producer, in = consumer
interface Producer<out T> {
  get(): T;
}
interface ConsumerFn<in T> {
  accept: (value: T) => void;
}
declare const dogProducer: Producer<Dog>;
declare const animalConsumer: ConsumerFn<Animal>;
declare const dogConsumer: ConsumerFn<Dog>;
const pd: Producer<Animal> = dogProducer;          // out: Producer<Dog> is a Producer<Animal>
const cd: ConsumerFn<Dog> = animalConsumer;        // in: whoever accepts any Animal accepts a Dog
// @ts-expect-error: a Dog-only consumer cannot take every Animal
const ca: ConsumerFn<Animal> = dogConsumer;
// @ts-expect-error: the annotation is checked against how T is actually used
interface Wrong<out T> {
  accept: (value: T) => void;
}
```

`const h` ka error: `Type '(d: Dog) => void' is not assignable to type 'AnimalHandler'. Types of parameters 'd' and 'a' are incompatible. Property 'bark' is missing in type 'Animal' but required in type 'Dog'.` Aur `Wrong` pe: `Type 'Wrong<sub-T>' is not assignable to type 'Wrong<super-T>' as implied by variance annotation.` Ek baarik baat: method syntax (`accept(value: T): void`) pe `out T` jaisa galat annotation pakda nahi jaata, kyunki method parameters waise bhi bivariant hain; isliye `ConsumerFn` aur `Wrong` property syntax mein likhe hain.

| Java | TS | Matlab |
|---|---|---|
| `List<? extends Animal>` (Producer Extends) | `out T`, ya `readonly Animal[]` | Sirf padhte ho, toh subtype ka container chalega |
| `Consumer<? super Dog>` (Consumer Super) | `in T`, function parameter | Sirf daalte ho, toh supertype lene wala chalega |
| Invariant `List<Animal>` | `in out T` | Dono |
| Arrays covariant + runtime `ArrayStoreException` | Arrays covariant, runtime check **nahi** | TS ka jaan-boojh kar unsound hissa (Trap 3) |

Method bivariance isliye bachi hai ki DOM aur library types (jaise `Array<T>` ke methods) strict contravariance mein toot jaate. Apne callbacks ke liye property syntax (`handle: (a: Animal) => void`) likhoge toh check milega. `in`/`out` annotations aam taur pe zaroori nahi (TS variance khud nikaal leta hai); ye documentation aur bade types mein compiler speed ke liye hain.

### Erasure: Java vs TS

Dono mein generics erase hote hain, par TS mein toh har type erase hota hai. Java mein `new T()` nahi kar sakte, isliye `Class<T>` token pass karte ho. TS mein bhi same jugaad: constructor pass karo.

```ts
type Expect<T extends true> = T;
type Equal<A, B> = (<X>() => X extends A ? 1 : 2) extends (<X>() => X extends B ? 1 : 2) ? true : false;

class Invoice {
  total = 0;
}

function create<T>(ctor: new () => T): T {    // like passing Class<T> in Java
  return new ctor();
}

const inv = create(Invoice);
type _t1 = Expect<Equal<typeof inv, Invoice>>;
```

| | Java | TypeScript |
|---|---|---|
| Runtime pe kya bachta hai | Classes, interfaces, raw generic types | Sirf JS values aur classes; interfaces/aliases/generics kuch nahi |
| `instanceof` | Class aur interface dono | Sirf class |
| Galat cast | `ClassCastException` (jab use karo) | Kuch nahi, galat value aage chalti rehti hai |
| `new T()` | Nahi; `Class<T>` pass karo | Nahi; `new () => T` pass karo |

## Utility types: use karo, phir khud banao

### Built-in utility types

| Utility | Kya karta hai | Typical use |
|---|---|---|
| `Partial<T>` | Saari properties optional | PATCH body, update function ka argument |
| `Required<T>` | Saari properties required (`?` hatao) | Defaults merge hone ke baad ka config |
| `Readonly<T>` | Saari properties readonly (shallow) | Immutable state, props |
| `Pick<T, K>` | Sirf K keys rakho | Public DTO: `Pick<User, 'id' \| 'name'>` |
| `Omit<T, K>` | K keys hatao | `Omit<User, 'password'>`, create input bina `id` |
| `Record<K, V>` | K keys, sabki value V | Lookup maps: `Record<Status, string>` |
| `Exclude<U, X>` | Union U se X wale members hatao | `Exclude<Status, 'deleted'>` |
| `Extract<U, X>` | Union U se sirf X wale rakho | Discriminated union se ek variant nikalna |
| `NonNullable<T>` | `null`/`undefined` hatao | Filter ke baad |
| `ReturnType<F>` | Function ka return type | Factory ke result ka type bina duplicate likhe |
| `Parameters<F>` | Function ke params ka tuple | Wrapper functions |
| `Awaited<T>` | Promise unwrap (nested bhi) | `Awaited<ReturnType<typeof loadUser>>` |
| `InstanceType<C>` | Class constructor se instance type | Factories, DI containers |

Kuch real use cases ek jagah:

```ts
type Expect<T extends true> = T;
type Equal<A, B> = (<X>() => X extends A ? 1 : 2) extends (<X>() => X extends B ? 1 : 2) ? true : false;

interface User {
  id: string;
  name: string;
  email: string;
  passwordHash: string;
}

type CreateUserInput = Omit<User, 'id' | 'passwordHash'> & { password: string };
type UserPatch = Partial<Omit<User, 'id'>>;
type PublicUser = Pick<User, 'id' | 'name'>;

function updateUser(id: string, patch: UserPatch): void {}
updateUser('u-1', { name: 'New name' });          // any subset is fine

type Event =
  | { type: 'click'; x: number; y: number }
  | { type: 'key'; key: string }
  | { type: 'scroll'; delta: number };
type KeyEvent = Extract<Event, { type: 'key' }>;
type _t1 = Expect<Equal<KeyEvent, { type: 'key'; key: string }>>;
type NotScroll = Exclude<Event['type'], 'scroll'>;
type _t2 = Expect<Equal<NotScroll, 'click' | 'key'>>;

// Derive types from functions instead of writing them twice
async function loadDashboard(userId: string) {
  return { userId, widgets: ['orders', 'revenue'], unread: 3 };
}
type Dashboard = Awaited<ReturnType<typeof loadDashboard>>;
type _t3 = Expect<Equal<Dashboard, { userId: string; widgets: string[]; unread: number }>>;
type LoadArgs = Parameters<typeof loadDashboard>;
type _t4 = Expect<Equal<LoadArgs, [userId: string]>>;
```

`Awaited<ReturnType<typeof fn>>` Next.js server code mein bahut dikhta hai: data-loading function ka return type ek jagah se aata hai, alag interface maintain nahi karna padta.

### Mapped types: `Partial`, `Required`, `Readonly`, `Pick`, `Record`, `Omit` khud likho

Mapped type = keys ke union pe loop: `{ [K in Keys]: ValueType }`. `keyof T` pe loop karo toh modifiers (`?`, `readonly`) bhi copy hote hain (homomorphic mapped type), aur `+`/`-` se unhe jod ya hata sakte ho.

```ts
type Expect<T extends true> = T;
type Equal<A, B> = (<X>() => X extends A ? 1 : 2) extends (<X>() => X extends B ? 1 : 2) ? true : false;

interface User {
  id: number;
  name: string;
  email?: string;
  readonly createdAt: Date;
}

type MyPartial<T> = { [K in keyof T]?: T[K] };
type MyRequired<T> = { [K in keyof T]-?: T[K] };              // -? removes optional
type MyReadonly<T> = { readonly [K in keyof T]: T[K] };
type Mutable<T> = { -readonly [K in keyof T]: T[K] };         // -readonly removes readonly (not built in)
type MyPick<T, K extends keyof T> = { [P in K]: T[P] };
type MyRecord<K extends keyof any, V> = { [P in K]: V };      // keyof any = string | number | symbol
type MyExclude<T, U> = T extends U ? never : T;                // conditional type, explained below
type MyOmit<T, K extends keyof any> = MyPick<T, MyExclude<keyof T, K>>;

type _t1 = Expect<Equal<MyPartial<User>, Partial<User>>>;
type _t2 = Expect<Equal<MyRequired<User>, Required<User>>>;
type _t3 = Expect<Equal<MyReadonly<User>, Readonly<User>>>;
type _t4 = Expect<Equal<MyPick<User, 'id' | 'email'>, Pick<User, 'id' | 'email'>>>;
type _t5 = Expect<Equal<MyRecord<'a' | 'b', number>, Record<'a' | 'b', number>>>;
type _t6 = Expect<Equal<MyOmit<User, 'createdAt'>, Omit<User, 'createdAt'>>>;
type _t7 = Expect<Equal<Mutable<User>, { id: number; name: string; email?: string; createdAt: Date }>>;

// Key remapping with `as` (TS 4.1): rename or filter keys
type Getters<T> = { [K in keyof T as `get${Capitalize<string & K>}`]: () => T[K] };
type _t8 = Expect<Equal<Getters<{ name: string; age: number }>, { getName: () => string; getAge: () => number }>>;

type OnlyOfType<T, V> = { [K in keyof T as T[K] extends V ? K : never]: T[K] };   // never = drop the key
type _t9 = Expect<Equal<OnlyOfType<User, string | undefined>, { name: string; email?: string }>>;
```

Har line ka `Expect<Equal<...>>` compiler se prove karwata hai ki apna version built-in ke barabar hai; galat hota toh `Type 'false' does not satisfy the constraint 'true'.` error aata. `Omit` ka constraint `K extends keyof any` hai, `keyof T` nahi, isliye `Omit<User, 'typo'>` error nahi deta (ye actual lib ka bhi behaviour hai). Strict version chahiye toh `K extends keyof T` likho.

### Conditional types: `Exclude`, `Extract`, `NonNullable`, distributivity

`T extends U ? X : Y` = type level ka ternary. Jab `T` ek **naked type parameter** ho aur use union mile, conditional type **har member pe alag se** chalta hai aur results ka union banata hai (distributive). `Exclude` isi pe tika hai:

```ts
type Expect<T extends true> = T;
type Equal<A, B> = (<X>() => X extends A ? 1 : 2) extends (<X>() => X extends B ? 1 : 2) ? true : false;

type MyExclude<T, U> = T extends U ? never : T;
type MyExtract<T, U> = T extends U ? T : never;
type MyNonNullable<T> = T extends null | undefined ? never : T;   // the lib today uses T & {}

type Status = 'draft' | 'published' | 'deleted';
// MyExclude<Status, 'deleted'>
//   = ('draft' extends 'deleted' ? never : 'draft') | ('published' extends ...) | ('deleted' extends ...)
//   = 'draft' | 'published' | never  =  'draft' | 'published'
type _t1 = Expect<Equal<MyExclude<Status, 'deleted'>, Exclude<Status, 'deleted'>>>;
type _t2 = Expect<Equal<MyExtract<string | number | boolean, string | boolean>, string | boolean>>;
type _t3 = Expect<Equal<MyNonNullable<string | null | undefined>, NonNullable<string | null | undefined>>>;

// Distributive vs not: wrap both sides in [] to switch distribution off
type ToArray<T> = T extends unknown ? T[] : never;
type ToArrayWhole<T> = [T] extends [unknown] ? T[] : never;
type _t4 = Expect<Equal<ToArray<string | number>, string[] | number[]>>;
type _t5 = Expect<Equal<ToArrayWhole<string | number>, (string | number)[]>>;

// never is the empty union: a distributive conditional over it gives never
type IsString<T> = T extends string ? true : false;
type _t6 = Expect<Equal<IsString<never>, never>>;
type IsStringWhole<T> = [T] extends [string] ? true : false;
type _t7 = Expect<Equal<IsStringWhole<never>, true>>;
```

`MyNonNullable` ka built-in version aaj `T & {}` hai: `{}` ka matlab "koi bhi non-null value", toh `(string | null) & {}` = `string`. Dono ka result same hai.

### `infer`: `ReturnType`, `Parameters`, `Awaited`, `InstanceType`

`infer X` conditional type ke andar pattern matching hai: "agar T is shape ka hai, toh is jagah jo type baitha hai use X naam do".

```ts
type Expect<T extends true> = T;
type Equal<A, B> = (<X>() => X extends A ? 1 : 2) extends (<X>() => X extends B ? 1 : 2) ? true : false;

type MyReturnType<F extends (...args: any) => any> = F extends (...args: any) => infer R ? R : never;
type MyParameters<F extends (...args: any) => any> = F extends (...args: infer P) => any ? P : never;
type MyAwaited<T> = T extends PromiseLike<infer V> ? MyAwaited<V> : T;          // recursive
type MyInstanceType<C extends abstract new (...args: any) => any> =
  C extends abstract new (...args: any) => infer I ? I : never;
type ElementOf<T> = T extends readonly (infer E)[] ? E : never;

function makeOrder(id: string, qty: number) {
  return { id, qty, placedAt: new Date(0) };
}
class Cart {
  items: string[] = [];
}

type _t1 = Expect<Equal<MyReturnType<typeof makeOrder>, ReturnType<typeof makeOrder>>>;
type _t2 = Expect<Equal<MyParameters<typeof makeOrder>, Parameters<typeof makeOrder>>>;
type _t3 = Expect<Equal<MyAwaited<Promise<Promise<number>>>, number>>;
type _t4 = Expect<Equal<Awaited<Promise<Promise<number>>>, number>>;
type _t5 = Expect<Equal<MyInstanceType<typeof Cart>, InstanceType<typeof Cart>>>;
type _t6 = Expect<Equal<ElementOf<readonly ['a', 'b']>, 'a' | 'b'>>;
type _t7 = Expect<Equal<MyParameters<typeof makeOrder>[1], number>>;
```

`MyAwaited` recursive hai kyunki `Promise<Promise<number>>` ko `await` karne pe `number` milta hai (JS promises flatten hote hain, [Promises chapter](#/topic/js-07)). Real `Awaited` thoda zyada careful hai (`null`/`undefined` aur ajeeb thenables ke liye), par idea yahi hai. `F extends (...args: any) => any` constraint mein `any` theek hai: ye "koi bhi function" bolne ka standard tareeka hai.

### Template literal types

String literal types ko template strings ki tarah jod sakte ho, aur `Capitalize`/`Uppercase`/`Lowercase`/`Uncapitalize` intrinsic helpers hain:

```ts
type Expect<T extends true> = T;
type Equal<A, B> = (<X>() => X extends A ? 1 : 2) extends (<X>() => X extends B ? 1 : 2) ? true : false;

type DomEvent = 'click' | 'focus' | 'blur';
type HandlerName = `on${Capitalize<DomEvent>}`;
type _t1 = Expect<Equal<HandlerName, 'onClick' | 'onFocus' | 'onBlur'>>;

// Handler props from an event map: onOrderPlaced(payload) etc.
type Handlers<Events> = {
  [K in keyof Events & string as `on${Capitalize<K>}`]?: (payload: Events[K]) => void;
};
type CartEvents = { itemAdded: { sku: string }; cleared: null };
type _t2 = Expect<Equal<Handlers<CartEvents>, {
  onItemAdded?: (payload: { sku: string }) => void;
  onCleared?: (payload: null) => void;
}>>;

// Cross product: every combination
type Size = 'sm' | 'lg';
type Tone = 'primary' | 'danger';
type ButtonClass = `btn-${Size}-${Tone}`;
type _t3 = Expect<Equal<ButtonClass, 'btn-sm-primary' | 'btn-sm-danger' | 'btn-lg-primary' | 'btn-lg-danger'>>;

// infer inside a template: pull route params out of a path
type RouteParams<S extends string> =
  S extends `${string}:${infer P}/${infer Rest}` ? P | RouteParams<`/${Rest}`>
  : S extends `${string}:${infer P}` ? P
  : never;
type _t4 = Expect<Equal<RouteParams<'/users/:userId/orders/:orderId'>, 'userId' | 'orderId'>>;

function buildPath<S extends string>(pattern: S, params: Record<RouteParams<S>, string>): string {
  return pattern.replace(/:(\w+)/g, (_, k: string) => (params as Record<string, string>)[k]);
}
buildPath('/users/:userId', { userId: '7' });
// @ts-expect-error: orderId is missing
buildPath('/users/:userId/orders/:orderId', { userId: '7' });
```

Typed routers (aur Next.js ke typed routes) isi idea pe bane hain. Interview mein `on${Capitalize<K>}` wala mapped type likhna kaafi impressive hai; route parser bonus hai.

### Recursive types: `DeepPartial`, `DeepReadonly`

Built-in `Partial` aur `Readonly` **shallow** hain: nested objects unchanged rehte hain. Recursive version:

```ts
type Expect<T extends true> = T;
type Equal<A, B> = (<X>() => X extends A ? 1 : 2) extends (<X>() => X extends B ? 1 : 2) ? true : false;

type DeepReadonly<T> =
  T extends (...args: any[]) => any ? T                      // leave functions alone
  : T extends object ? { readonly [K in keyof T]: DeepReadonly<T[K]> }
  : T;                                                       // primitives stay as they are

type DeepPartial<T> =
  T extends (...args: any[]) => any ? T
  : T extends object ? { [K in keyof T]?: DeepPartial<T[K]> }
  : T;

interface AppConfig {
  server: { port: number; tls: { enabled: boolean; cert: string } };
  features: string[];
}

const config: DeepReadonly<AppConfig> = {
  server: { port: 8080, tls: { enabled: true, cert: 'c.pem' } },
  features: ['search'],
};
// @ts-expect-error: Cannot assign to 'enabled' because it is a read-only property.
config.server.tls.enabled = false;
// @ts-expect-error: arrays become readonly arrays too
config.features.push('chat');

const shallow: Readonly<AppConfig> = {
  server: { port: 8080, tls: { enabled: true, cert: 'c.pem' } },
  features: [],
};
shallow.server.tls.enabled = false;                           // compiles: Readonly is one level deep
const override: DeepPartial<AppConfig> = { server: { tls: { enabled: false } } };   // any depth
type _t1 = Expect<Equal<DeepReadonly<string[]>, readonly string[]>>;
```

Array pe mapped type lagao toh TS array ko array hi rakhta hai (`readonly string[]`), object nahi banata, isliye `push` pe error aaya: `Property 'push' does not exist on type 'readonly string[]'.` `Date`, `Map` jaise classes ke liye ye simple version unke methods bhi map kar deta hai; production versions unhe alag se handle karte hain. TS ki recursion limit bhi hai: bahut gehre ya infinite types pe `Type instantiation is excessively deep and possibly infinite.`

::: interview
"`Partial` implement karo" ka 30-second jawab: `type MyPartial<T> = { [K in keyof T]?: T[K] }`. Phir khud aage bolo: "Ye homomorphic mapped type hai, toh `readonly` jaise modifiers bache rehte hain. `Required` ke liye `-?`, `Readonly` ke liye `readonly`, `Pick` ke liye `[P in K]` with `K extends keyof T`, aur `Omit` = `Pick<T, Exclude<keyof T, K>>`. `Exclude` distributive conditional type hai: `T extends U ? never : T`. Built-ins shallow hain; deep version recursive conditional type se banta hai." Ye ek jawab poore utility-types topic ka gyaan dikha deta hai.
:::

## Functions: overloads, `this`, async

### Overloads vs union parameters

JS mein ek naam ka ek hi function hota hai. TS overloads = **kai signatures, ek implementation**. Java jaisa nahi jahan har overload ki alag body hoti hai aur compiler ek chunta hai.

```ts
type Expect<T extends true> = T;
type Equal<A, B> = (<X>() => X extends A ? 1 : 2) extends (<X>() => X extends B ? 1 : 2) ? true : false;

function parse(input: string): number;                         // overload 1
function parse(input: string[]): number[];                     // overload 2
function parse(input: string | string[]): number | number[] {  // implementation: not callable directly
  return Array.isArray(input) ? input.map(Number) : Number(input);
}

const one = parse('42');
const many = parse(['1', '2']);
type _t1 = Expect<Equal<typeof one, number>>;
type _t2 = Expect<Equal<typeof many, number[]>>;

declare const either: string | string[];
// @ts-expect-error: No overload matches this call.
parse(either);

// When the return type does not depend on the input, a union parameter is simpler
function lengthOf(x: string | unknown[]): number {
  return x.length;
}
lengthOf(either);                                              // fine
```

`parse(either)` fail hua kyunki har overload alag se try hota hai, aur koi single overload `string | string[]` nahi leta; implementation signature bahar se dikhta hi nahi. TS handbook ki salah: **jahan ho sake union parameters (ya generics) use karo, overloads tab jab return type input pe depend kare.**

### `this` parameter

JS mein `this` call site se decide hota hai ([this chapter](#/topic/js-03)). TS mein pehla parameter `this` naam ka likh ke uska type bata sakte ho; ye nakli parameter hai, emit mein gayab:

```ts
function disableButton(this: HTMLButtonElement, ev: MouseEvent): void {
  this.disabled = true;                 // typed as the button
}
document.querySelector('button')?.addEventListener('click', disableButton);

const counter = {
  count: 0,
  inc(this: { count: number }): void {
    this.count++;
  },
};
counter.inc();                          // OK: called on the object
const inc = counter.inc;
// @ts-expect-error: the detached method has no `this`
inc();
```

Error: `The 'this' context of type 'void' is not assignable to method's 'this' of type '{ count: number; }'.` Yahi bug runtime pe `TypeError` deta (strict mode mein `this` undefined), TS ne compile time pe pakad liya.

### Promise-returning functions

```ts
type Expect<T extends true> = T;
type Equal<A, B> = (<X>() => X extends A ? 1 : 2) extends (<X>() => X extends B ? 1 : 2) ? true : false;

async function getCount(): Promise<number> {      // async always returns a Promise
  return 3;                                        // return a number, TS wraps it
}

// @ts-expect-error: The return type of an async function or method must be the global Promise<T> type.
async function wrong(): number {
  return 3;
}

// A generic fetch helper looks typed but is an unchecked cast in disguise:
async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  return res.json();                               // res.json() is Promise<any>, so this compiles for ANY T
}

// Safer: return unknown and let the caller validate (or take a parser)
async function getJsonChecked<T>(url: string, parse: (data: unknown) => T): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return parse(await res.json());
}

type _t1 = Expect<Equal<Awaited<ReturnType<typeof getCount>>, number>>;
```

`getJson<User>('/api/me')` dekhne mein typed hai, par `T` kabhi check nahi hua; ye `as User` hi hai jo generic ke peeche chhupa hai. Isliye boundary pe `unknown` + parser pattern.

Errors ko type mein laane ka ek aur pattern: **Result type** (Java mein checked exceptions ka kaam, bina exceptions ke):

```ts run
type Result<T, E = string> = { ok: true; value: T } | { ok: false; error: E };

async function fetchPrice(sku: string): Promise<Result<number>> {
  if (sku.startsWith('x')) return { ok: false, error: `unknown sku ${sku}` };
  return { ok: true, value: 499 };
}

async function main(): Promise<void> {
  for (const sku of ['p-1', 'x-9']) {
    const r = await fetchPrice(sku);
    if (r.ok) console.log(sku, 'costs', r.value);   // r.value exists only on the ok branch
    else console.log(sku, 'failed:', r.error);
  }
  try {
    await Promise.reject(new Error('network down'));
  } catch (e) {                                     // e: unknown under strict
    console.log('caught:', e instanceof Error ? e.message : String(e));
  }
}

main();
```

```output
p-1 costs 499
x-9 failed: unknown sku x-9
caught: network down
```

`main()` bina `await` ke call kiya; yahan top level pe theek hai kyunki andar sab catch ho raha hai. Production mein "floating promise" (await bhi nahi, `.catch` bhi nahi) ek common bug hai, aur TS compiler use nahi pakadta; typescript-eslint ka `no-floating-promises` rule pakadta hai. Async errors ki detail [async/await chapter](#/topic/js-08) mein.

## Enums vs string unions vs `as const` objects

```ts run
enum Direction {
  Up,
  Down,
}
enum Status {
  Active = 'ACTIVE',
  Closed = 'CLOSED',
}

console.log(Direction.Up, Direction[0]);         // numeric enums have a reverse mapping
console.log(Object.keys(Direction));
console.log(Status.Active, Object.values(Status));

// The modern alternative: a plain object + a derived union type
const OrderStatus = {
  Placed: 'PLACED',
  Shipped: 'SHIPPED',
  Delivered: 'DELIVERED',
} as const;
type OrderStatus = (typeof OrderStatus)[keyof typeof OrderStatus];   // 'PLACED' | 'SHIPPED' | 'DELIVERED'

function label(s: OrderStatus): string {
  return s.charAt(0) + s.slice(1).toLowerCase();
}
console.log(label('SHIPPED'), label(OrderStatus.Delivered), Object.values(OrderStatus));
```

```output
0 Up
[ '0', '1', 'Up', 'Down' ]
ACTIVE [ 'ACTIVE', 'CLOSED' ]
Shipped Delivered [ 'PLACED', 'SHIPPED', 'DELIVERED' ]
```

`enum` TS ka woh feature hai jo **runtime code** banata hai: `Direction` ek real object ban jaata hai jisme `Up → 0` aur `0 → 'Up'` dono hain (isliye `Object.keys` mein 4 entries). Aur string enums nominal behave karte hain:

```ts
enum Status {
  Active = 'ACTIVE',
  Closed = 'CLOSED',
}
function setStatus(s: Status): void {}
setStatus(Status.Active);
// @ts-expect-error: Argument of type '"ACTIVE"' is not assignable to parameter of type 'Status'.
setStatus('ACTIVE');

type StatusUnion = 'ACTIVE' | 'CLOSED';
function setStatus2(s: StatusUnion): void {}
setStatus2('ACTIVE');                    // plain strings from JSON just work

// Exhaustive metadata per status, Java-enum style, with satisfies
const STATUS_META = {
  ACTIVE: { label: 'Active', final: false },
  CLOSED: { label: 'Closed', final: true },
} satisfies Record<StatusUnion, { label: string; final: boolean }>;
```

| | `enum` | String literal union | `as const` object + union |
|---|---|---|---|
| Runtime code | Haan (object banta hai) | Nahi | Haan, par plain JS object |
| Node type stripping / `erasableSyntaxOnly` | ✗ (transform chahiye) | ✓ | ✓ |
| JSON/API se aayi string assign hoti hai | ✗ (string enum) | ✓ | ✓ |
| Values iterate karna | `Object.values` (numeric mein reverse keys bhi) | ✗ (runtime pe kuch nahi) | `Object.values` |
| Refactor/rename support | Achha | Theek (string literals) | Achha (`OrderStatus.Placed`) |

Kai teams ab enums avoid karti hain: runtime code banta hai, numeric enum ka reverse mapping confusing hai, string enums API strings se seedha match nahi karte, aur sabse bada: **Node ka type stripping aur `erasableSyntaxOnly` enums support nahi karte**. `const enum` aur bhi tricky hai (inline hota hai, `isolatedModules` wale per-file compilers ke saath problem). Java ka enum ek poori class hai (fields, methods, `EnumMap`, singletons); TS enum bas named constants hai. Java jaisa "har status ke saath data" chahiye toh upar wala `satisfies Record<StatusUnion, ...>` pattern: naya status union mein jodo, aur jab tak `STATUS_META` mein entry na ho, compile error.

## Declaration merging aur module augmentation

Interfaces merge hote hain, aur isi se tum **dusron ke types extend** kar sakte ho bina unki files chhuye:

```ts
// Global augmentation: add a field to the browser's Window type
declare global {
  interface Window {
    __APP_VERSION__: string;
  }
  interface Array<T> {
    // Only a declaration: you must still add the method at runtime, or it will not exist
    last(): T | undefined;
  }
}

window.__APP_VERSION__ = '1.4.0';
const lastItem: number | undefined = [1, 2, 3].last();   // type-checks; works only if a polyfill exists
```

Library ke types badalna (module augmentation) common hai. Auth libraries ka session type extend karna typical example hai (ek `.d.ts` file mein):

```ts nocheck
// types/auth.d.ts
import 'next-auth';

declare module 'next-auth' {
  interface Session {
    user: { id: string; role: 'admin' | 'member' };   // merged into the library's Session
  }
}
```

Rules: augmentation file khud ek module honi chahiye (koi `import`/`export`), aur sirf existing declarations mein **naye** members jod sakte ho; existing property ka type badal nahi sakte. Built-in prototypes (`Array.prototype.last`) badalna runtime pe bhi risky hai ([Polyfills chapter](#/topic/js-12)); `Window` jaise globals ke liye ye pattern theek hai.

## `tsconfig` ke zaroori flags

```json
{
  "compilerOptions": {
    "strict": true,
    "noUncheckedIndexedAccess": true,
    "exactOptionalPropertyTypes": true,
    "noImplicitOverride": true,
    "noFallthroughCasesInSwitch": true,
    "target": "ES2023",
    "module": "esnext",
    "moduleResolution": "bundler",
    "verbatimModuleSyntax": true,
    "isolatedModules": true,
    "skipLibCheck": true,
    "noEmit": true
  }
}
```

| Flag | Kya karta hai | Kyun |
|---|---|---|
| `strict` | Family on karta hai: `noImplicitAny`, `strictNullChecks`, `strictFunctionTypes`, `strictBindCallApply`, `strictPropertyInitialization`, `noImplicitThis`, `useUnknownInCatchVariables`, `alwaysStrict`, aur naye releases ke strict checks | Iske bina TS aadha hai. `strictNullChecks` ke bina `null` har type mein fit hota hai (Java jaisa NPE world) |
| `noUncheckedIndexedAccess` | `arr[i]` aur `record[key]` ka type `T \| undefined` | Out-of-range index ka bug pakadta hai (neeche demo). `strict` mein shamil **nahi** |
| `exactOptionalPropertyTypes` | `{ a?: string }` mein `a: undefined` explicitly set karna mana | "Key missing" aur "key = undefined" ka farak (PATCH APIs mein important). `strict` mein nahi |
| `noImplicitOverride` | Parent method override karte waqt `override` keyword zaroori | Java ke `@Override` jaisa |
| `moduleResolution` | `bundler` (Next.js, Vite: extensionless imports ok) ya `nodenext` (Node packages: Node ke ESM rules, extensions zaroori) | Purana `node`/`node10` deprecated hai |
| `verbatimModuleSyntax` | Imports waise hi emit honge jaise likhe; type-only imports ko `import type` likhna padega | Per-file compilers (esbuild/SWC/Node stripping) ko pata ho ki kaunsa import hataana hai |
| `isolatedModules` | Har file akele transpile ho sake, aise code pe error (jaise type ka re-export bina `export type`) | Wahi reason; Next.js ise on rakhta hai |
| `erasableSyntaxOnly` (TS 5.8) | Enums, runtime `namespace`, parameter properties pe error | Code Node type stripping ke saath bina transform chale |
| `skipLibCheck` | `.d.ts` files check nahi hoti | Build fast, aur third-party type conflicts se chhutkara |

`noUncheckedIndexedAccess` kyun chahiye, uska demo (ye validator default settings pe chalta hai, toh compiler chup hai):

```ts run
const scores: number[] = [90, 75];
const third = scores[2];                 // type: number (would be number | undefined with the flag)
console.log(third);
try {
  console.log(third.toFixed(1));
} catch (e) {
  console.log((e as Error).message);
}
```

```output
undefined
Cannot read properties of undefined (reading 'toFixed')
```

Flag on hota toh `third.toFixed` pe `'third' is possibly 'undefined'.` aata. Java mein ye `ArrayIndexOutOfBoundsException` hota; JS mein bas chupchaap `undefined`.

## TypeScript in 2026

- **TypeScript 7 (native compiler)**: compiler Go mein dobara likha gaya (codename "Project Corsa", command `tsgo`), aur ab ye `typescript@latest` hai. Bade codebases pe type-check aur editor (language service) kaafi tez hain, TS team ke benchmarks mein lagbhag 10x tak. Type system wahi hai: tumhara code aur type-level tricks same rehte hain. Jo cheez badal sakti hai woh tooling hai: jo tools purane JS compiler API ko seedha use karte the (custom lint rules, code generators), unki compatibility check karo.
- **TypeScript 6.0**: aakhri JavaScript-based compiler aur ek bridge release. Isne woh purane options deprecate kiye jo TS 7 mein nahi hain (jaise ES5 target aur `node`/`node10` module resolution), taaki teams pehle 6 pe deprecations saaf karein aur phir 7 pe jaayein. Upgrade path: TS 6 pe zero deprecation warnings, phir 7.
- **Node type stripping**: Node `.ts` files seedha chala sakta hai. Woh type annotations ko hata deta hai, **type-check nahi karta**, aur `tsconfig` nahi padhta (path aliases bhi nahi). Sirf **erasable syntax** chalta hai: enums, runtime `namespace` aur constructor parameter properties (`constructor(private x: number)`) ke liye extra transform flag chahiye (is site ka validator `--experimental-transform-types` use karta hai, isliye upar ka enum demo chala). Type-only imports `import type` se likho. TS 5.8 ka `erasableSyntaxOnly` flag ye rules compile time pe enforce karta hai.
- **Kya likhna chahiye**: `strict` + `noUncheckedIndexedAccess`, unions aur `as const` objects (enums nahi), parameter properties ki jagah normal fields, boundaries pe schema validation, aur CI mein alag se type-check (`tsc --noEmit` ya `tsgo --noEmit`), kyunki bundlers aur Node type check nahi karte.

Recent versions ke features jo interview mein naam se aate hain: `satisfies` (4.9), `const` type parameters (5.0), `NoInfer` (5.4), closures mein narrowing preserve hona (5.4), inferred type predicates (5.5), `erasableSyntaxOnly` (5.8). React ke props, `useState`, `useRef`, event handler types React track mein aayenge.

## Interview traps: "kya hoga?"

Pehle khud socho, phir answer padho. Compile-error wale questions ka code bina `@ts-expect-error` ke dikhaya hai; answer mein checked version hai.

### Trap 1: kaunsi line compile nahi hogi?

```ts nocheck
interface Point { x: number; y: number }
function plot(p: Point) {}

const a = { x: 1, y: 2, label: 'A' };
plot(a);                              // line 1
plot({ x: 1, y: 2, label: 'B' });     // line 2
plot({ x: 1, y: 2 } as Point);        // line 3
```

**Answer: sirf line 2.** Excess property check sirf fresh object literal pe lagta hai; `a` variable hai, toh extra `label` structural typing mein jaayaz hai. Line 3 mein bhi koi extra property nahi. Error: `Object literal may only specify known properties, and 'label' does not exist in type 'Point'.`

```ts
interface Point { x: number; y: number }
function plot(p: Point): void {}

const a = { x: 1, y: 2, label: 'A' };
plot(a);
// @ts-expect-error: excess property on a fresh literal
plot({ x: 1, y: 2, label: 'B' });
plot({ x: 1, y: 2 } as Point);
```

### Trap 2: `Object.keys` ka type `string[]` kyun?

```ts nocheck
interface User { id: number; name: string }
function printAll(user: User) {
  for (const k of Object.keys(user)) console.log(k, user[k]);
}
```

**Answer: `user[k]` pe compile error**: `Element implicitly has an 'any' type because expression of type 'string' can't be used to index type 'User'. No index signature with a parameter of type 'string' was found on type 'User'.` `Object.keys` jaan-boojh kar `string[]` deta hai, `(keyof User)[]` nahi, kyunki structural typing mein `User` type ke variable mein **extra keys** ho sakti hain:

```ts run
interface User {
  id: number;
  name: string;
}

const row = { id: 1, name: 'Asha', passwordHash: 'x9f...' };   // e.g. a DB row
const user: User = row;                                          // legal: structural typing

console.log(Object.keys(user));                                  // keys are NOT just keyof User
for (const k of Object.keys(user) as (keyof User)[]) {           // the cast is a small lie
  console.log(k, user[k]);
}
```

```output
[ 'id', 'name', 'passwordHash' ]
id 1
name Asha
passwordHash x9f...
```

Isi wajah se "API response mein sirf `User` ke fields bhejo" ke liye type kaafi nahi; explicit `pick` ya DTO mapping chahiye, warna `passwordHash` leak ho sakta hai.

### Trap 3: array covariance

```ts run
interface Animal {
  name: string;
}
interface Dog extends Animal {
  bark(): string;
}

const dogs: Dog[] = [{ name: 'rex', bark: () => 'woof' }];
const animals: Animal[] = dogs;          // compiles: arrays are covariant
animals.push({ name: 'tom the cat' });   // compiles: it's an Animal[]

for (const d of dogs) {
  try {
    console.log(d.name, d.bark());
  } catch (e) {
    console.log(d.name, '->', (e as Error).message);
  }
}
```

**Answer: sab compile hota hai, aur runtime pe crash**:

```output
rex woof
tom the cat -> d.bark is not a function
```

`animals` aur `dogs` ek hi array hain. Java arrays mein yahi code `ArrayStoreException` deta (runtime check), aur Java generics (`List<Dog>` → `List<Animal>`) compile hi nahi hote. TS na compile time pe rokta hai na runtime pe. Bachao: function parameter `readonly Animal[]` lo jahan sirf padhna hai.

### Trap 4: distributive conditional types

```ts nocheck
type ToArray<T> = T extends unknown ? T[] : never;
type A = ToArray<string | number>;     // ?
type IsString<T> = T extends string ? 'yes' : 'no';
type B = IsString<never>;              // ?
```

**Answer: `A` = `string[] | number[]` (na ki `(string | number)[]`), aur `B` = `never` (na `'yes'`, na `'no'`).** Naked type parameter wala conditional union ke har member pe alag chalta hai; `never` khali union hai, toh zero members pe chala aur result `never`. Distribution band karne ke liye `[T] extends [unknown]`.

```ts
type Expect<T extends true> = T;
type Equal<A, B> = (<X>() => X extends A ? 1 : 2) extends (<X>() => X extends B ? 1 : 2) ? true : false;

type ToArray<T> = T extends unknown ? T[] : never;
type IsString<T> = T extends string ? 'yes' : 'no';
type _a = Expect<Equal<ToArray<string | number>, string[] | number[]>>;
type _b = Expect<Equal<IsString<never>, never>>;
type _c = Expect<Equal<IsString<'x' | 1>, 'yes' | 'no'>>;
```

### Trap 5: `interface` vs `type` aur `Record<string, unknown>`

```ts nocheck
function save(data: Record<string, unknown>) {}

interface UserI { name: string }
type UserT = { name: string };

declare const i: UserI;
declare const t: UserT;
save(t);   // line 1
save(i);   // line 2
```

**Answer: line 1 theek, line 2 error**: `Argument of type 'UserI' is not assignable to parameter of type 'Record<string, unknown>'. Index signature for type 'string' is missing in type 'UserI'.` Type alias wale object type ko implicit index signature milta hai, interface ko nahi, kyunki interface baad mein **merge** ho sakta hai aur TS uske "saare keys" ki guarantee nahi le sakta. Fix: parameter ko `object` ya generic `<T extends object>` banao, ya `type` use karo.

```ts
function save(data: Record<string, unknown>): void {}

interface UserI { name: string }
type UserT = { name: string };

declare const i: UserI;
declare const t: UserT;
save(t);
// @ts-expect-error: interfaces have no implicit index signature
save(i);
```

### Trap 6: `{} as User`

```ts run
interface User {
  name: string;
  roles: string[];
}

const draft = {} as User;               // compiles: {} and User overlap
draft.name = 'Asha';

try {
  console.log(draft.name.toUpperCase());
  console.log(draft.roles.includes('admin'));
} catch (e) {
  console.log((e as Error).message);
}
```

**Answer: pehli line chalti hai, doosri crash:**

```output
ASHA
Cannot read properties of undefined (reading 'includes')
```

`as` ne "ye User hai" maan liya, par `roles` kabhi set nahi hua. Agar `const draft: User = { name: 'Asha' }` likhte toh compiler `Property 'roles' is missing` bolta. Object step by step banana ho toh `Partial<User>` lo aur end mein validate karo, ya saari values pehle jama karke ek literal banao.

### Trap 7: enum ki keys

```ts run
enum Level {
  Low,
  High,
}
enum Color {
  Red = 'RED',
  Blue = 'BLUE',
}
console.log(Object.keys(Level).length, Object.keys(Color).length);
console.log(Object.values(Level));
```

**Answer:** numeric enum mein reverse mapping hai, string enum mein nahi:

```output
4 2
[ 'Low', 'High', 0, 1 ]
```

Numeric enum pe dropdown banate waqt `Object.values` mein names aur numbers dono aate hain; `typeof v === 'number'` se filter karna padta hai. Ek aur reason ki `as const` object simpler hai.

### Trap 8: `void` return type

```ts run
const getNumber = () => 42;
const callback: () => void = getNumber;   // compiles

const r = callback();                     // static type: void
console.log(r);

const out: number[] = [];
[1, 2].forEach(n => out.push(n));         // push returns a number: fine for a void callback
console.log(out);
```

**Answer:** dono compile hote hain aur `r` runtime pe `42` hai:

```output
42
[ 1, 2 ]
```

Function **type** `() => void` ka matlab "return value ignore hogi", "kuch return nahi karega" nahi; isliye `forEach(n => out.push(n))` jaisa code chal jaata hai. Par function **declaration** pe `function f(): void { return 42; }` likhoge toh error aata hai. `r` ka type `void` hai, toh compiler use number ki tarah use nahi karne dega, chahe value 42 ho.

::: card
@q TypeScript types runtime pe kahan jaate hain? Iska practical matlab kya hai?
@a Kahin nahi: compiler type-check karke saare types (interfaces, aliases, generics, annotations, `as`) hata deta hai. Java mein generics erase hote hain par classes runtime pe rehti hain (`instanceof`, `ClassCastException`); TS mein runtime type check bilkul nahi. Matlab: API response, localStorage, form input jaise boundaries pe runtime validation chahiye: `unknown` + type guard, ya zod jaisa schema jisse type bhi derive ho.
:::

::: card
@q Structural vs nominal typing kya hai? TS mein nominal jaisa behaviour kaise laoge?
@a Java nominal hai: assignability `extends`/`implements` se. TS structural: shape match ho toh assignable, naam se farak nahi. Nominal jaisa chahiye (`UserId` vs `OrderId`, dono string) toh branded type: `type UserId = string & { readonly __brand: 'UserId' }`, ek validating function se hi banao. Runtime pe zero cost. `private` fields wali classes bhi nominal jaisi behave karti hain.
:::

::: card
@q Excess property check kab lagta hai?
@a Sirf fresh object literal pe jo seedha kisi typed jagah assign ya pass ho: `plot({ x, y, label })` error deta hai agar `label` type mein nahi. Wahi object pehle variable mein rakho toh extra property allowed hai (structural typing). Saari properties optional wale "weak types" pe ek aur check hai: koi bhi property match na kare toh error.
:::

::: card
@q `type` aur `interface` mein kya farak hai?
@a Dono object shape bata sakte hain. Sirf `type`: unions, tuples, primitive aliases, mapped/conditional types. Sirf `interface`: declaration merging (library types augment karna). `extends` conflict pe error deta hai, `&` chupchaap `never` bana deta hai. Interface ko implicit index signature nahi milta (`Record<string, unknown>` mein fit nahi hota). Interface errors aur performance mein thoda behtar. Rule: object shapes ke liye interface, baaki ke liye type, consistent raho.
:::

::: card
@q `any`, `unknown`, `never` aur `void` mein farak?
@a `any` checking band karta hai, dono taraf assign hota hai aur contagious hai. `unknown` mein kuch bhi aa sakta hai, par use karne se pehle narrow karna padta hai; external data ke liye sahi. `never` khali type: function jo kabhi return na kare, impossible intersection, exhaustive check ke baad bacha union. `void` = return value use mat karo; `() => void` type ka function value return kar sakta hai, caller ignore karega.
:::

::: card
@q `satisfies`, type annotation aur `as` mein kya farak hai?
@a Annotation (`const x: T = v`) check karta hai aur variable ka type `T` bana deta hai, specific info (exact keys, literals) kho jaati hai. `v satisfies T` (4.9) check karta hai par inferred type rakhta hai, toh exact keys aur autocomplete bache. `v as T` check nahi karta, bas overlap dekhta hai; missing properties nikal jaati hain. Config/lookup maps ke liye `satisfies`, aur `as const satisfies T` se readonly literal + checked.
:::

::: card
@q `as const` kya karta hai?
@a Inference ko sabse narrow bana deta hai: strings/numbers literal types, objects ki properties `readonly`, arrays readonly tuples, poori depth tak. `['a', 'b'] as const` ka type `readonly ['a', 'b']`, aur `(typeof X)[number]` se union `'a' | 'b'` nikalta hai. Enums ka modern alternative: `const Status = {...} as const` + `type Status = (typeof Status)[keyof typeof Status]`.
:::

::: card
@q Narrowing ke kaun se tareeke hain?
@a `typeof` (dhyaan: `typeof null === 'object'`), truthiness (`0`/`''` bhi falsy, number/string ke liye `!== undefined` aur `??`), equality (`=== null`, `!= null` dono null/undefined hataata hai), `in` (property presence), `instanceof` (sirf classes, interfaces runtime pe nahi), discriminated unions (`switch` on literal field), user-defined guards (`x is T`), assertion functions (`asserts x is T`), aur `Array.isArray`.
:::

::: card
@q Discriminated union kya hai aur exhaustiveness kaise check karte ho?
@a Union jiske har member mein ek common literal property ho (`kind: 'circle' | 'square'`). `switch (s.kind)` ke har case mein TS exact variant jaanta hai. `default` mein `assertNever(s)` (param type `never`) ya `const _: never = s`: naya variant jodo aur case bhoolo toh compile error, message mein chhoota variant dikhta hai. Java ke sealed interface + pattern matching switch ka equivalent; farak ye ki runtime pe galat data aa sakta hai, isliye assertNever throw bhi karta hai.
:::

::: card
@q Type guard (`x is T`) aur assertion function (`asserts x is T`) mein farak?
@a Type guard boolean return karta hai aur sirf `if (isUser(x))` ke andar narrow karta hai; `.filter(isUser)` bhi narrow karta hai. Assertion function fail hone pe throw karta hai aur call ke baad ke poore scope ko narrow karta hai. Dono ki body compiler verify nahi karta (galat guard = chhupa hua `as`). Assertion function ko explicit type wale naam se call karna padta hai, warna error TS2775.
:::

::: card
@q TS 5.5 ke inferred type predicates kya hain?
@a Compiler simple functions se khud `x is T` infer karta hai, toh `arr.filter(x => x !== undefined)` ab `string[]` deta hai, `as` ki zaroorat nahi. Shart: `true` ka matlab "x T hai" aur `false` ka matlab "x T nahi hai" dono sach hon. Isliye `x => !!x` narrow nahi karta (`''` bhi false hai), aur `filter(Boolean)` bhi nahi.
:::

::: card
@q Narrowing kab kaam nahi karti?
@a (1) Callback mein, agar `let` variable baad mein reassign hota hai: callback baad mein chal sakta hai, toh narrowing drop. TS 5.4 se agar reassignment nahi hai toh closure mein narrowing bachi rehti hai. (2) Ulta, unsound case: function call ke baad object property ki narrowing reset nahi hoti, chahe call ne property badal di ho. Fix: value ko local `const` mein copy karo.
:::

::: card
@q `getProp<T, K extends keyof T>(obj: T, key: K): T[K]` mein `K` alag type parameter kyun?
@a `keyof T` sab keys ka union hai. Agar `key: keyof T` likho toh return `T[keyof T]`, yaani saari values ka union. Alag `K` se TS exact key literal (`'id'`) yaad rakhta hai, toh `T[K]` exact value type (`number`) deta hai. `K extends keyof T` galat key pe compile error bhi deta hai.
:::

::: card
@q Typed event emitter kaise banaoge?
@a Event map type: `{ orderPlaced: { orderId: string }; ... }`. Class `TypedEmitter<Events extends Record<string, unknown>>`, listeners `{ [E in keyof Events]?: ((p: Events[E]) => void)[] }`. Har method generic: `on<E extends keyof Events>(event: E, fn: (p: Events[E]) => void)`, `emit<E extends keyof Events>(event: E, payload: Events[E])`. Galat event name ya payload pe compile error, aur listener ka parameter type infer hota hai. `on` se unsubscribe function return karo. Event map `type` se banao, interface se constraint fail hota hai.
:::

::: card
@q `const` type parameters aur `NoInfer` kya solve karte hain?
@a `const T` (5.0): generic function ko diya literal argument widen nahi hota, jaise caller ne `as const` likha ho: `['/a', '/b']` → `readonly ['/a', '/b']` (constraint `readonly string[]` rakho). `NoInfer<T>` (5.4): us parameter ko inference mein vote nahi karne deta, sirf check hota hai; `createMachine(['idle', 'loading'], 'done')` pe error milta hai, warna `'done'` bhi `S` mein jud jaata.
:::

::: card
@q Java wildcards / PECS ka TS mein kya equivalent hai?
@a TS variance structurally nikaalta hai. `out T` (producer) ≈ `? extends`, `in T` (consumer) ≈ `? super`; `in`/`out` annotations (4.7) optional hain, documentation aur speed ke liye. `readonly T[]` safe covariant hai. Unsound jagahen: mutable arrays covariant (Java arrays jaise, par `ArrayStoreException` nahi), aur method-syntax parameters bivariant; property syntax (`handle: (a: A) => void`) `strictFunctionTypes` se contravariant check hota hai.
:::

::: card
@q `Partial`, `Pick`, `Omit` aur `Exclude` khud implement karo.
@a `Partial<T> = { [K in keyof T]?: T[K] }` (homomorphic mapped type, modifiers bachte hain). `Required` mein `-?`, `Readonly` mein `readonly`, mutable ke liye `-readonly`. `Pick<T, K extends keyof T> = { [P in K]: T[P] }`. `Exclude<T, U> = T extends U ? never : T` (distributive conditional). `Omit<T, K extends keyof any> = Pick<T, Exclude<keyof T, K>>`. Key rename/filter: `[K in keyof T as NewKey]`, `never` se key drop.
:::

::: card
@q Distributive conditional type kya hai?
@a `T extends U ? X : Y` mein jab `T` naked type parameter ho aur union mile, toh condition har member pe alag chalti hai aur results ka union banta hai. `Exclude` isi se kaam karta hai. Side effects: `ToArray<string | number>` = `string[] | number[]`, aur `never` (khali union) pe result `never`. Band karne ke liye dono taraf brackets: `[T] extends [U]`.
:::

::: card
@q `infer` kya hai? `ReturnType` aur `Awaited` likho.
@a Conditional type ke andar pattern matching: matching position ka type ek naam mein pakad lo. `ReturnType<F> = F extends (...args: any) => infer R ? R : never`. `Parameters` = `(...args: infer P)`. `Awaited<T> = T extends PromiseLike<infer V> ? Awaited<V> : T`, recursive kyunki nested promises flatten hote hain. Common combo: `Awaited<ReturnType<typeof loadData>>`.
:::

::: card
@q Enums kyun avoid karte hain aur alternative kya hai?
@a Enum runtime object banata hai (numeric mein reverse mapping bhi), string enum nominal hai toh API se aayi plain string assign nahi hoti, `const enum` per-file compilers ke saath problem deta hai, aur Node type stripping / `erasableSyntaxOnly` enums support nahi karte. Alternative: string literal union, ya `const X = {...} as const` + `type X = (typeof X)[keyof typeof X]`. Har value ke saath data chahiye toh `satisfies Record<X, Meta>` se exhaustive map.
:::

::: quiz
@q `const req = { method: 'GET' };` ke baad `req.method` ka type kya hai?
@options
- `'GET'`
- `string`
- `readonly 'GET'`
- `any`
@answer 2
@explain Object properties mutable hain, toh literal widen hokar `string` ban jaata hai. `'GET'` chahiye toh `as const`, annotation, ya `satisfies` use karo.
:::

::: quiz
@q External API ke response ke liye kaunsa type sabse sahi hai, validation se pehle?
@options
- `unknown`, aur phir type guard ya schema se narrow karo
- `any`, taaki koi error na aaye
- `never`
- Seedha `User`, kyunki API ka contract fix hai
@answer 1
@explain `unknown` kuch bhi accept karta hai par bina narrow kiye use nahi karne deta, toh validation zabardasti hoti hai. `any` checking band karta hai aur contagious hai; seedha `User` likhna ek unchecked `as` hai kyunki types runtime pe exist nahi karte.
:::

::: quiz
@q `const routes = { home: '/', cart: '/cart' } satisfies Record<string, string>;` ke baad `routes.chekout` (typo) pe kya hoga?
@options
- Kuch nahi, `Record<string, string>` har key allow karta hai
- Runtime error
- Compile error, kyunki `satisfies` ke baad bhi inferred type `{ home: string; cart: string }` hai
- Value `''` milegi
@answer 3
@explain `satisfies` sirf check karta hai; variable ka type inferred hi rehta hai, toh sirf `home` aur `cart` keys hain. Annotation `: Record<string, string>` hota toh typo compile ho jaata.
:::

::: quiz
@q `function f(count?: number) { if (count) return 'has'; return 'none'; }` aur `f(0)` kya return karega?
@options
- `'none'`
- `'has'`
- Compile error
- `undefined`
@answer 1
@explain `0` falsy hai, toh truthiness check use `undefined` ki tarah treat karta hai. TS isme warning nahi deta. Fix: `count !== undefined`.
:::

::: quiz
@q Discriminated union ke `switch` ke `default` mein `const x: never = shape;` kyun likhte hain?
@options
- Runtime performance ke liye
- `shape` ko `null` karne ke liye
- TS ko batane ke liye ki switch optional hai
- Taaki naya variant jodne pe, agar uska case nahi likha, toh yahan compile error aaye
@answer 4
@explain Saare cases handle hon toh default mein bacha type `never` hai aur assignment valid hai. Koi variant chhoota toh woh `never` mein assign nahi hota aur compiler error mein chhoota variant dikhata hai.
:::

::: quiz
@q `const ids = ['a', undefined, 'b']; const out = ids.filter(x => !!x);` TS 5.5+ mein `out` ka type?
@options
- `string[]`
- `(string | undefined)[]`
- `boolean[]`
- `never[]`
@answer 2
@explain Inferred predicate tabhi banta hai jab `false` ka matlab bhi pakka ho ki x `string` nahi hai. `!!x` `''` ke liye bhi false deta hai, toh predicate infer nahi hota. `x => x !== undefined` `string[]` deta.
:::

::: quiz
@q `type ToArray<T> = T extends unknown ? T[] : never;` `ToArray<string | number>` kya hai?
@options
- `string[] | number[]`
- `(string | number)[]`
- `unknown[]`
- `never`
@answer 1
@explain Naked type parameter pe conditional type union ke har member pe distribute hota hai. `(string | number)[]` chahiye toh `[T] extends [unknown]` likho.
:::

::: quiz
@q `Omit<T, K>` ko built-in types se kaise likh sakte hain?
@options
- `{ [P in K]: T[P] }`
- `Exclude<T, K>`
- `Pick<T, Exclude<keyof T, K>>`
- `Partial<Pick<T, K>>`
@answer 3
@explain `keyof T` se K wali keys `Exclude` karo, bachi hui keys `Pick` karo. `{ [P in K]: T[P] }` toh `Pick` hi hai, aur `Exclude<T, K>` union members pe kaam karta hai, object keys pe nahi.
:::

::: quiz
@q `interface Point { x: number; y: number }` aur `function plot(p: Point)`. Kaunsa call compile **nahi** hoga?
@options
- `const a = { x: 1, y: 2, z: 3 }; plot(a);`
- `plot({ x: 1, y: 2, z: 3 });`
- `plot(new (class { x = 1; y = 2; z = 3 })());`
- `plot({ x: 1, y: 2 });`
@answer 2
@explain Excess property check sirf fresh object literal pe lagta hai. Variable aur class instance structural typing se pass ho jaate hain, extra `z` ke bawajood.
:::

::: quiz
@q Node ke type stripping (`node app.ts`) ke baare mein kaunsi baat sahi hai?
@options
- Ye type-check karta hai aur errors pe ruk jaata hai
- Ye `tsconfig.json` ke path aliases follow karta hai
- Ye TS 7 compiler ka hissa hai
- Ye sirf types hataata hai, type-check nahi karta, aur enums jaisi non-erasable syntax ke liye extra transform chahiye
@answer 4
@explain Type stripping annotations ko hata ke code chala deta hai; type errors ke liye alag se `tsc`/`tsgo --noEmit` chahiye. Enums, runtime namespaces aur parameter properties erasable nahi, isliye `erasableSyntaxOnly` flag unhe compile time pe pakadta hai.
:::
