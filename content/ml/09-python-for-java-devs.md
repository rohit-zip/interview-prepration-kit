# Python for Java developers, NumPy aur pandas

Ye kit Java-first hai, aur rahega. Par ML ki duniya ki "lingua franca" Python hai: notebooks, scikit-learn, PyTorch, NumPy, pandas, sab. Ek AI/ML Engineer screen mein aksar ek round aisa aata hai jahan tumhe Python mein code **padhna** padta hai (kisi ka notebook, ek training script) ya **likhna** padta hai (k-means, logistic regression, ek metric, ek attention forward pass, NumPy mein). Tumhe Python ka expert nahi banna; tumhe itna aana chahiye ki 45 minute mein bina atke saaf, sahi code likh sako, aur woh galtiyan na karo jo har Java developer pehle hafte mein karta hai. Is chapter mein teen hisse hain: (1) **Python vs Java side by side**: typing, collections, comprehensions, slicing, functions aur default-argument trap, classes aur dataclasses, dunder methods, generators, exceptions, context managers, modules, numbers ka behaviour, `is` vs `==`; (2) **NumPy**: arrays, dtype, shape, views vs copies, boolean masks, broadcasting, axis, `@`, seeded random, aur NumPy 2 ke badlaav; (3) **pandas**: DataFrame, `loc`/`iloc`, filter, groupby, merge (SQL joins ka mapping), missing values, pandas 3 ka Copy-on-Write aur `str` dtype. Aakhir mein ek chhota end-to-end example: inline CSV load karo, saaf karo, features banao, aur NumPy mein from-scratch logistic regression train karo. Har `python run` block stdlib wala hai; `python run venv` blocks pinned NumPy/pandas pe chalte hain. Har output asli run se aaya hai.

::: note
**Current as of Dec 2026** (docs/ai-facts.md, W1, W4, W5, W10): Python ki current stable release 3.15 hai (Oct 2026), par is site ka validator **CPython 3.13.1** pe chalta hai, isliye is chapter ka saara runnable code 3.13 pe chalta hai (3.14/3.15 ke features jaise `frozendict` ya lazy imports use nahi kiye). NumPy **2.5.5** aur pandas **3.1.2** pinned hain (`tools/requirements-ml.txt`). NumPy 2.5 ko Python 3.12+ chahiye, pandas 3 ko 3.11+. Interview mein jo bhi version mile, is chapter ke concepts NumPy 2.x / pandas 3.x mein same rehte hain.
:::

::: note
**Current as of Dec 2026** (docs/ai-facts.md, W43, W44): prep sites ke mutabik ML coding rounds mein commonly reported asks hain: k-means, nearest neighbours, linear/logistic regression with gradient descent, multi-head attention ka forward pass, aur metrics (AUC, precision/recall), aksar Python/NumPy mein, timer ke saath. Koi company ye list publish nahi karti; ise "commonly reported" hi samjho.
:::

## Pehla nazara: same program, do languages

Sabse pehle ek chhota sa program dono languages mein: ek sentence ke top-3 words, count ke hisaab se (tie ho toh alphabetical). Java mein:

```java run
import java.util.*;

public class Main {
    public static void main(String[] args) {
        String text = "the cat sat on the mat the end";
        Map<String, Integer> counts = new HashMap<>();
        for (String w : text.split(" ")) {
            counts.merge(w, 1, Integer::sum);
        }
        List<Map.Entry<String, Integer>> entries = new ArrayList<>(counts.entrySet());
        entries.sort(Map.Entry.<String, Integer>comparingByValue().reversed()
                .thenComparing(Map.Entry.comparingByKey()));
        for (Map.Entry<String, Integer> e : entries.subList(0, 3)) {
            System.out.println(e.getKey() + " " + e.getValue());
        }
    }
}
```

```output
the 3
cat 1
end 1
```

Wahi kaam Python mein:

```python run
from collections import Counter

text = "the cat sat on the mat the end"
counts = Counter(text.split())

# sort by count descending, then word ascending; take the first 3
for word, c in sorted(counts.items(), key=lambda kv: (-kv[1], kv[0]))[:3]:
    print(word, c)
```

```output
the 3
cat 1
end 1
```

Is chhote se program mein hi aadhe farak dikh jaate hain:

- **Koi class, koi `main` nahi.** Python file upar se neeche chalti hai. Top-level code seedha execute hota hai.
- **Types nahi likhe.** `counts` ka type runtime pe pata chalta hai (dynamic typing). Par Python **strongly** typed hai: `"1" + 1` TypeError deta hai, Java ki tarah chupchaap `"11"` nahi banata.
- **Indentation hi block hai.** `{}` nahi; colon `:` ke baad indent. 4 spaces convention hai. Tabs aur spaces mix kiye toh `TabError`.
- **Tuple unpacking** (`for word, c in ...`) aur **key function** (`key=lambda kv: (-kv[1], kv[0])`): Java ke `Comparator.comparing(...).thenComparing(...)` ki jagah ek tuple return karo; tuples left-to-right compare hote hain.
- **Slicing** `[:3]` = `subList(0, 3)`, par out-of-range pe exception nahi deta (list chhoti ho toh jitna hai utna).
- `Counter` ek dict subclass hai jo missing key pe 0 deta hai: `counts.merge(w, 1, Integer::sum)` ka shortcut.

| Java | Python | Note |
|---|---|---|
| `int x = 5;` | `x = 5` | Variable sirf ek naam hai jo kisi object ko point karta hai |
| `null` | `None` | `None` check hamesha `x is None` se |
| `true` / `false` | `True` / `False` | `bool` asal mein `int` ka subclass hai: `True + True == 2` |
| `&&`, `\|\|`, `!` | `and`, `or`, `not` | `and`/`or` short-circuit karte hain aur **operand** return karte hain: `0 or 5` → `5` |
| `x == y ? a : b` | `a if x == y else b` | Conditional expression |
| `for (int i = 0; i < n; i++)` | `for i in range(n):` | `range(start, stop, step)`, stop exclusive |
| `list.size()`, `s.length()` | `len(lst)`, `len(s)` | Ek hi built-in function |
| `ArrayList<Integer>` | `list` | Kuch bhi daal sakte ho, mixed types bhi |
| `HashMap` / `LinkedHashMap` | `dict` | **Insertion order** guaranteed (3.7+), `LinkedHashMap` jaisa |
| `HashSet` | `set` | Order guaranteed nahi: print karne se pehle `sorted()` |
| `record Point(int x, int y)` | `tuple` / `@dataclass` | Neeche detail |
| `String.format("%.2f", x)` | `f"{x:.2f}"` | f-strings |
| `throw new IllegalArgumentException()` | `raise ValueError()` | Koi checked exceptions nahi |
| try-with-resources | `with` | Context managers |
| `interface` | duck typing / `typing.Protocol` | "Agar `quack()` hai toh duck hai" |

### "Sab kuch object hai" ka matlab

Java mein `int` primitive hai aur `Integer` object. Python mein **sab** object hai: `5`, `"abc"`, `None`, functions, classes, modules bhi. Variable ek label hai jo object pe chipka hai. Isliye do baatein:

1. **Assignment copy nahi karta.** `b = a` ka matlab hai dono labels ek hi object pe. Agar object mutable hai (list, dict, set, NumPy array) toh `b` badalne se `a` bhi "badal" jaata hai. Java references ka bhi yahi behaviour hai, toh ye Java dev ko surprise nahi karna chahiye; surprise tab hota hai jab ye chhupi jagah hota hai (default arguments, `[[0]*3]*3`, NumPy slices).
2. **Function arguments "pass by object reference"** hain: Java jaisa hi. Function ke andar list mutate karoge toh caller ko dikhega; naya object assign karoge (`lst = [...]`) toh nahi.

## Core collections: list, tuple, dict, set

Charon ka ek-line role:

| Type | Literal | Mutable? | Hashable (dict key ban sakta)? | Java analogy |
|---|---|---|---|---|
| `list` | `[1, 2, 3]` | Haan | Nahi | `ArrayList` |
| `tuple` | `(1, 2)` ya `1, 2` | Nahi | Haan (agar andar ke items bhi hashable) | Ek chhota immutable record |
| `dict` | `{"a": 1}` | Haan | Nahi | `LinkedHashMap` |
| `set` | `{1, 2}` (khaali set = `set()`, kyunki `{}` khaali dict hai) | Haan | Nahi (`frozenset` hai) | `HashSet` |

Neeche ka program aliasing, sabse famous list trap, tuples as keys, aur sets ka order dikhata hai:

```python run
a = [1, 2, 3]
b = a              # same list, two names
b.append(4)
print("a:", a, "| a is b:", a is b)

c = a.copy()       # or list(a) or a[:]  (shallow copy)
c.append(5)
print("a:", a, "| c:", c)

# The famous trap: [[0] * 3] * 3 repeats the SAME inner list three times
grid = [[0] * 3] * 3
grid[0][0] = 9
print("trap grid:", grid)
grid = [[0] * 3 for _ in range(3)]   # a new inner list per row
grid[0][0] = 9
print("good grid:", grid)

# Tuples are immutable and hashable, so they work as dict keys
dist = {("BLR", "DEL"): 1740, ("BLR", "BOM"): 840}
print(dist[("BLR", "BOM")])
try:
    t = (1, 2)
    t[0] = 5
except TypeError as e:
    print("TypeError:", e)

# Dict keeps insertion order; get() with a default avoids KeyError
stock = {"pen": 10, "book": 0}
stock["mug"] = 4
print(list(stock), stock.get("lamp", 0))
try:
    stock["lamp"]
except KeyError as e:
    print("KeyError:", e)

# Set iteration order is not guaranteed: sort before printing
tags = {"ml", "java", "sql", "ml"}
print(len(tags), sorted(tags))
print(sorted({"java", "ml"} & {"ml", "sql"}), sorted({"java"} | {"sql"}))
```

```output
a: [1, 2, 3, 4] | a is b: True
a: [1, 2, 3, 4] | c: [1, 2, 3, 4, 5]
trap grid: [[9, 0, 0], [9, 0, 0], [9, 0, 0]]
good grid: [[9, 0, 0], [0, 0, 0], [0, 0, 0]]
840
TypeError: 'tuple' object does not support item assignment
['pen', 'book', 'mug'] 0
KeyError: 'lamp'
3 ['java', 'ml', 'sql']
['ml'] ['java', 'sql']
```

Do baatein yaad rakho. Pehli: `d[key]` missing key pe `KeyError` deta hai (Java ka `map.get()` `null` deta hai); Java jaisa behaviour chahiye toh `d.get(key)` ya `d.get(key, default)`. Doosri: `collections` module mein kaam ke types hain: `Counter`, `defaultdict(list)` (Java ka `computeIfAbsent(k, x -> new ArrayList<>())`), `deque` (`ArrayDeque`), aur `heapq` (PriorityQueue, par functions ke roop mein, min-heap, ek plain list ke upar).

::: warn
`[[0] * cols] * rows` ek hi inner list ko `rows` baar repeat karta hai, toh ek cell badlo, poora column badal jaata hai. DP table ya grid banana ho toh hamesha `[[0] * cols for _ in range(rows)]`. Interview mein ye bug 2D DP ko chupchaap galat kar deta hai.
:::

## Comprehensions, slicing, unpacking, f-strings

Ye chaar cheezein Python code ko "Pythonic" banati hain, aur interview code mein inhe padhna-likhna aana chahiye.

**Comprehension** = `map` + `filter` ek line mein. `[expr for x in items if cond]` ko Java Streams mein `items.stream().filter(cond).map(expr).toList()` samjho. Dict aur set comprehensions bhi hote hain. Nested loops bhi chalte hain (`for` clauses usi order mein jaise nested loops likhte).

**Slicing** `seq[start:stop:step]`: stop exclusive, negative index end se ginta hai (`-1` = aakhri), `[::-1]` = reverse. List ka slice **naya list** (copy) hota hai. (NumPy mein slice **view** hota hai: ye farak aage bahut kaam aayega.)

**Unpacking**: `a, b = b, a` swap; `first, *rest = items`; `for i, x in enumerate(items)`; `for x, y in zip(xs, ys)`.

**f-strings**: `f"{x:.3f}"` (3 decimals), `f"{n:>5}"` (right-align width 5), `f"{n:,}"` (thousands separator), `f"{x=}"` (naam aur value dono, debugging ke liye).

```python run
nums = [3, 8, 1, 9, 4, 7]

squares_of_evens = [x * x for x in nums if x % 2 == 0]
print(squares_of_evens)
print({x: x % 3 for x in nums[:3]})            # dict comprehension
print(sorted({x % 3 for x in nums}))           # set comprehension, sorted for printing
pairs = [(i, j) for i in range(3) for j in range(i)]   # nested: outer loop first
print(pairs)

print(nums[1:4], nums[-2:], nums[::2], nums[::-1])
print(nums[4:100])          # no IndexError: a slice just stops at the end

part = nums[0:2]            # a list slice is a NEW list
part[0] = 100
print(nums[0], part)

a, b = 1, 2
a, b = b, a                 # swap without a temp
first, *rest = nums
print(a, b, first, rest)
for i, (name, score) in enumerate(zip(["asha", "ravi"], [0.91, 0.875]), start=1):
    print(f"{i}. {name:<5}|{score:.2f}|{score:>8.3f}")

total = 1234567
ratio = 2 / 3
print(f"{total:,} {ratio:.4f} {total=} {ratio:.1%}")
```

```output
[64, 16]
{3: 0, 8: 2, 1: 1}
[0, 1, 2]
[(1, 0), (2, 0), (2, 1)]
[8, 1, 9] [4, 7] [3, 1, 4] [7, 4, 9, 1, 8, 3]
[4, 7]
3 [100, 8]
2 1 3 [8, 1, 9, 4, 7]
1. asha |0.91|   0.910
2. ravi |0.88|   0.875
1,234,567 0.6667 total=1234567 66.7%
```

Dhyan do: `.2f` ke saath `0.875` → `0.88` aaya. Ye isliye ki `0.875` binary mein exactly representable hai aur tie pe Python ka formatting "round half to even" karta hai (7 odd hai, toh 8 pe gaya). Numbers wale section mein `round()` ka yahi behaviour dobara milega.

## Functions: defaults, keyword arguments aur do classic traps

Python functions ke features jo Java mein nahi:

- **Default values**: `def f(x, k=5)`. Java mein iske liye overloads likhte.
- **Keyword arguments**: `f(x=1, k=3)`, order se azaad. Library code (NumPy, pandas, scikit-learn) isi pe chalta hai: `np.sum(a, axis=0)`, `df.sort_values("amount", ascending=False)`.
- `*args` (extra positional args, tuple ki tarah) aur `**kwargs` (extra keyword args, dict ki tarah). Java ka varargs `String... args` ≈ `*args`.
- Functions **first-class objects** hain: variable mein rakho, argument mein bhejo, return karo. `lambda` sirf ek expression wala chhota function hai.
- Multiple return values = ek tuple return karna: `return mean, std` aur `m, s = stats(xs)`.

Ab do traps jo Java dev ko pakadte hain:

**Trap 1: mutable default argument.** Default value **ek hi baar**, function define hote waqt, bana ke rakh li jaati hai, har call pe nayi nahi banti. Toh `def add(item, bucket=[])` mein saari calls ek hi list share karti hain.

**Trap 2: late-binding closures.** Loop mein banaye gaye lambdas loop variable ki **value** nahi, **variable** pakadte hain; jab call karoge tab jo value hai woh milegi (aakhri wali). Java mein ye compile hi nahi hota (lambda mein captured variable effectively final hona chahiye), isliye Java dev ko ye pata hi nahi hota.

```python run
def add_tag(tag, tags=[]):          # BUG: one list shared by every call
    tags.append(tag)
    return tags

print(add_tag("a"))
print(add_tag("b"))                 # surprise: "a" is still there

def add_tag_fixed(tag, tags=None):  # the idiom: None as the default, create inside
    if tags is None:
        tags = []
    tags.append(tag)
    return tags

print(add_tag_fixed("a"), add_tag_fixed("b"))

def describe(name, *scores, sep=", ", **meta):
    line = name + ": " + sep.join(f"{s:.1f}" for s in scores)
    if meta:
        line += " " + str(meta)
    return line

print(describe("model-a", 0.81, 0.79))
print(describe("model-b", 0.9, sep=" | ", seed=42, split="time"))

def mean_std(xs):
    m = sum(xs) / len(xs)
    var = sum((x - m) ** 2 for x in xs) / len(xs)
    return m, var ** 0.5            # a tuple

m, s = mean_std([2, 4, 4, 4, 5, 5, 7, 9])
print(m, s)

# Late binding: every lambda sees the final value of i
fns = [lambda x: x * i for i in range(3)]
print([f(10) for f in fns])
fns = [lambda x, i=i: x * i for i in range(3)]   # bind now via a default value
print([f(10) for f in fns])
```

```output
['a']
['a', 'b']
['a'] ['b']
model-a: 0.8, 0.8
model-b: 0.9 {'seed': 42, 'split': 'time'}
5.0 2.0
[20, 20, 20]
[0, 10, 20]
```

`[20, 20, 20]` wala output dekho: teeno lambdas ne `i` ki aakhri value 2 use ki. Fix ke liye default argument ka hi "ek baar evaluate" wala behaviour kaam aata hai: `i=i` us waqt ki value pakad leta hai. Pehle trap mein jo bug tha, doosre mein wahi fix hai.

::: interview
"Python mein `def f(x, items=[])` likhne mein kya problem hai?" Strong answer: "Default values function definition ke time ek baar evaluate hoti hain, har call pe nahi. Toh mutable default (list, dict, set) saari calls mein shared object hai, aur ek call ka mutation agli call mein dikhta hai. Fix: `items=None` default rakho aur function ke andar `if items is None: items = []`. Yahi 'ek baar evaluate' behaviour late-binding closures ko fix karne mein use hota hai: `lambda x, i=i: ...`."
:::

## Classes, dataclasses aur dunder methods

Python class Java class jaisi hi hai, kuch farak ke saath:

- Constructor `__init__(self, ...)` hai, aur `self` (Java ka `this`) **har method ka pehla parameter explicitly** likhna padta hai.
- Fields declare nahi karte; `__init__` mein `self.x = x` likhte hi field ban jaati hai.
- **Koi `private` nahi.** Convention: `_name` = "internal, mat chhuo". Getter/setter ki jagah `@property`.
- Java ke `toString()`, `equals()`, `hashCode()`, `compareTo()`, `Iterable` ki jagah **dunder methods** ("double underscore"): `__repr__`/`__str__`, `__eq__`, `__hash__`, `__lt__`, `__len__`, `__getitem__`, `__iter__`. Built-ins (`len(x)`, `x[i]`, `for v in x`, `x == y`, `sorted(xs)`) andar se inhi ko call karte hain.
- Java `record` ka sabse kareebi bhai `@dataclass` hai: fields likho, `__init__`, `__repr__`, `__eq__` free milte hain; `frozen=True` se immutable aur hashable; `order=True` se `<` aur sorting.

Pehle Java mein reminder: `equals`/`hashCode` ke bina do "same" objects `HashSet` mein do baar jaate hain, record ke saath ek baar.

```java run
import java.util.*;

public class Main {
    static class PlainUser {               // no equals/hashCode: identity semantics
        final String id;
        PlainUser(String id) { this.id = id; }
    }

    record User(String id, int age) {}     // equals, hashCode, toString generated

    public static void main(String[] args) {
        Set<PlainUser> plain = new HashSet<>(List.of(new PlainUser("u1"), new PlainUser("u1")));
        Set<User> users = new HashSet<>(List.of(new User("u1", 30), new User("u1", 30)));
        System.out.println("plain set size: " + plain.size());
        System.out.println("record set size: " + users.size());
        System.out.println(new User("u1", 30));
    }
}
```

```output
plain set size: 2
record set size: 1
User[id=u1, age=30]
```

Python mein bilkul wahi kahani:

```python run
from dataclasses import dataclass, field

class PlainUser:
    def __init__(self, uid):
        self.uid = uid

print("plain equal:", PlainUser("u1") == PlainUser("u1"),
      "| set size:", len({PlainUser("u1"), PlainUser("u1")}))

@dataclass(frozen=True, order=True)
class User:
    uid: str
    age: int

print("dataclass equal:", User("u1", 30) == User("u1", 30),
      "| set size:", len({User("u1", 30), User("u1", 30)}))
print(User("u1", 30))
print(sorted([User("u2", 25), User("u1", 40), User("u1", 30)]))
try:
    u = User("u1", 30)
    u.age = 31
except Exception as e:
    print(type(e).__name__, "->", e)

@dataclass
class Batch:
    rows: list = field(default_factory=list)   # mutable default done right

    def __len__(self):
        return len(self.rows)

    def __getitem__(self, i):
        return self.rows[i]

    @property
    def empty(self):
        return len(self.rows) == 0

b = Batch()
b.rows.extend([10, 20, 30])
print(len(b), b[0], b[-1], [x * 2 for x in b], b.empty)
```

```output
plain equal: False | set size: 2
dataclass equal: True | set size: 1
User(uid='u1', age=30)
[User(uid='u1', age=30), User(uid='u1', age=40), User(uid='u2', age=25)]
FrozenInstanceError -> cannot assign to field 'age'
3 10 30 [20, 40, 60] False
```

Teen cheezein notice karo:

1. Plain class pe `==` identity compare karta hai (Java ke default `equals` jaisa), aur set mein dono jaate hain.
2. `order=True` wali dataclass fields ke order mein compare hoti hai (pehle `uid`, phir `age`), jaise tuples. Ye Java ke `Comparator.comparing(User::id).thenComparing(User::age)` jaisa hai.
3. `Batch` mein humne `__iter__` nahi likha, phir bhi `for x in b` chala: Python `__getitem__` ko 0, 1, 2... se call karta rehta hai jab tak `IndexError` na aaye. Aur dataclass mein mutable default hamesha `field(default_factory=list)` se, warna wahi shared-default trap (dataclass toh `rows: list = []` pe `ValueError` de ke rok deta hai).

::: tip
`__eq__` override kiya aur `__hash__` nahi, toh Python class ko **unhashable** bana deta hai (`__hash__ = None`), taaki "equal objects, alag hash" wala Java bug ho hi na sake. `@dataclass(frozen=True)` dono sahi bana deta hai. Interview mein dict key ke liye ya toh tuple use karo, ya frozen dataclass.
:::

## Iterators aur generators

Java mein `Iterator<T>` likhna boilerplate hai (`hasNext`, `next`, state ke fields). Python mein **generator function** likho: normal function jismein `return` ki jagah `yield`. Har `yield` pe function ruk jaata hai aur value deta hai; agli baar wahin se chalta hai. Fayda: **lazy**. Ek 10 GB file ko line-by-line ya training data ko batch-by-batch padh sakte ho, poora memory mein laaye bina.

Java Streams ki tarah generator bhi **ek baar** hi chalta hai: khatam ho gaya toh dobara iterate karne pe kuch nahi milega (Java mein exception aata, Python chupchaap khaali deta hai). Ye ek common bug hai.

```python run
import itertools

def batches(rows, size):
    """Yield consecutive slices of `rows`, each of length `size` (the last may be shorter)."""
    for start in range(0, len(rows), size):
        print(f"  (making batch at {start})")
        yield rows[start:start + size]

gen = batches(list(range(7)), 3)
print(type(gen).__name__)          # nothing has run yet
print(next(gen))                   # runs until the first yield
for b in gen:                      # continues from where it stopped
    print(b)
print("second pass:", list(gen))   # exhausted: silently empty

# Generator expression: like a list comprehension but lazy (round brackets)
print(sum(x * x for x in range(1, 4)))

# Infinite generator + islice = take the first n, like Stream.iterate(...).limit(n)
def ids(prefix):
    n = 0
    while True:
        n += 1
        yield f"{prefix}-{n:03d}"

print(list(itertools.islice(ids("ord"), 3)))
```

```output
generator
  (making batch at 0)
[0, 1, 2]
  (making batch at 3)
[3, 4, 5]
  (making batch at 6)
[6]
second pass: []
14
['ord-001', 'ord-002', 'ord-003']
```

Output mein dekho: "making batch at 0" sirf `next(gen)` pe print hua, pehle nahi. Yahi laziness hai. Aur "second pass" khaali aaya. Agar ek data ko do baar iterate karna hai (jaise do epochs), toh ya toh `list(...)` mein rakh lo, ya generator function ko dobara call karo.

## Exceptions aur context managers

Java dev ke liye mapping:

| Java | Python |
|---|---|
| `try { } catch (IOException e) { } finally { }` | `try: ... except OSError as e: ... finally: ...` |
| (koi equivalent nahi) | `else:` block: sirf tab chalta hai jab `try` mein exception **nahi** aaya |
| `throw new X("msg")` | `raise X("msg")` |
| `throw new Y("msg", cause)` | `raise Y("msg") from e` |
| checked exceptions, `throws` | Kuch nahi: saare exceptions unchecked |
| `IllegalArgumentException` | `ValueError` (galat value) / `TypeError` (galat type) |
| `NoSuchElementException` / `IndexOutOfBoundsException` | `KeyError` / `IndexError` / `StopIteration` |
| try-with-resources + `AutoCloseable` | `with` + context manager (`__enter__`/`__exit__`) |

Python ka style **EAFP** hai ("easier to ask forgiveness than permission"): pehle karo, fail ho toh `except` mein sambhalo. Java ka style aksar LBYL ("look before you leap": pehle `containsKey`, phir `get`). Dono chalte hain; parsing jaise kaam mein EAFP saaf rehta hai.

`with` statement Java ke try-with-resources jaisa hai: block se kaise bhi niklo (normal ya exception), cleanup chalega. Khud ka context manager sabse aasaani se `contextlib.contextmanager` se banta hai: `yield` se pehle ka code "enter", baad ka "exit".

```python run
import io
from contextlib import contextmanager

class BadRowError(Exception):
    pass

def parse_amount(text):
    try:
        value = float(text)
    except ValueError as e:
        raise BadRowError(f"not a number: {text!r}") from e
    else:
        if value < 0:
            raise BadRowError(f"negative amount: {value}")
        return value
    finally:
        print(f"  checked {text!r}")

for raw in ["120.5", "abc", "-3"]:
    try:
        print("ok:", parse_amount(raw))
    except BadRowError as e:
        cause = e.__cause__
        print("bad:", e, "| cause:", type(cause).__name__ if cause else None)

@contextmanager
def step(name):
    print(f"enter {name}")
    try:
        yield name.upper()
    except ZeroDivisionError:
        print(f"handled error in {name}")
    finally:
        print(f"exit {name}")

with step("load") as tag:
    print("inside", tag)
with step("scale"):
    print(1 / 0)
print("program continues")

# Files are context managers too. io.StringIO behaves like an open text file.
with io.StringIO("id,amount\n1,10\n2,20\n") as f:
    header = f.readline().strip().split(",")
    rows = [line.strip().split(",") for line in f]
print(header, rows, f.closed)
```

```output
  checked '120.5'
ok: 120.5
  checked 'abc'
bad: not a number: 'abc' | cause: ValueError
  checked '-3'
bad: negative amount: -3.0 | cause: None
enter load
inside LOAD
exit load
enter scale
handled error in scale
exit scale
program continues
['id', 'amount'] [['1', '10'], ['2', '20']] True
```

`finally` har baar chala, "abc" wale case mein bhi jahan exception aage gaya. `raise ... from e` ne original `ValueError` ko `__cause__` mein bacha ke rakha (Java ka "Caused by:"). Aur `step("scale")` ke andar ka `ZeroDivisionError` context manager ne pakad liya, isliye program aage chala. Asli code mein exception ko chupchaap nigalna buri aadat hai; yahan sirf mechanism dikhana tha.

## Modules, `if __name__ == "__main__"` aur type hints

Har `.py` file ek **module** hai, aur folder (aksar `__init__.py` ke saath) ek **package**. `import numpy as np` poora module laata hai aur naam chhota karta hai; `from collections import Counter` sirf ek naam. Java ke `import java.util.*` jaisa `from x import *` mat likho: naam kahan se aaye pata nahi chalta.

Jab Python ek file ko **import** karta hai toh us file ka top-level code chal jaata hai. Isliye scripts ke neeche ye pattern dikhta hai:

```python
def main():
    print("training...")

if __name__ == "__main__":   # true only when this file is run directly, not when imported
    main()
```

`__name__` ki value seedha chalayi gayi file mein `"__main__"` hoti hai aur import hone par module ka naam. Ye Java ke `public static void main` ka kaam karta hai.

**Type hints** (`def f(x: int) -> float`) documentation aur tools (mypy, pyright, IDE) ke liye hain. Runtime pe Python inhe **check nahi karta**. Java dev ke liye ye sabse bada mental shift hai: `List<Integer>` likh diya toh compiler rokega, par `x: int` likh ke string bhejo toh Python chala dega.

```python run
def scale(values: list[float], factor: float = 2.0) -> list[float]:
    return [v * factor for v in values]

print(scale([1.0, 2.5]))
print(scale("ab", 3))                  # hints are not enforced: a str is iterable
print(scale.__annotations__["factor"], scale.__annotations__["return"])

def find(users: dict[str, int], name: str) -> int | None:
    return users.get(name)

print(find({"asha": 31}, "asha"), find({"asha": 31}, "ravi"))
print(__name__)
```

```output
[2.0, 5.0]
['aaa', 'bbb']
<class 'float'> list[float]
31 None
__main__
```

`scale("ab", 3)` ne `['aaa', 'bbb']` diya: koi error nahi, kyunki string iterable hai aur `"a" * 3` valid hai. Hints galti pakadne ke liye `mypy` jaisa checker chalana padta hai. Interview mein hints likhna achha signal hai (padhne wale ko types dikhte hain), bas yaad rakho ki woh guard nahi hain.

## Numbers: division, rounding, floats aur `is` vs `==`

Yahan Java aur Python ke beech sabse zyada chupe hue farak hain. Pehle Java ka behaviour:

```java run
public class Main {
    public static void main(String[] args) {
        System.out.println("-7 / 2 = " + (-7 / 2) + ", -7 % 2 = " + (-7 % 2));
        System.out.println("floorDiv = " + Math.floorDiv(-7, 2) + ", floorMod = " + Math.floorMod(-7, 2));
        System.out.println("7 / 2 = " + (7 / 2) + ", 7 / 2.0 = " + (7 / 2.0));
        System.out.println("MAX + 1 = " + (Integer.MAX_VALUE + 1));
        System.out.println("0.1 + 0.2 = " + (0.1 + 0.2));
        System.out.println("Math.round(2.5) = " + Math.round(2.5) + ", Math.rint(2.5) = " + Math.rint(2.5));
        Integer a = 127, b = 127, c = 1000, d = 1000;
        System.out.println("127 == 127: " + (a == b) + ", 1000 == 1000: " + (c == d) + ", equals: " + c.equals(d));
    }
}
```

```output
-7 / 2 = -3, -7 % 2 = -1
floorDiv = -4, floorMod = 1
7 / 2 = 3, 7 / 2.0 = 3.5
MAX + 1 = -2147483648
0.1 + 0.2 = 0.30000000000000004
Math.round(2.5) = 3, Math.rint(2.5) = 2.0
127 == 127: true, 1000 == 1000: false, equals: true
```

Ab Python:

```python run
import math

print(f"-7 // 2 = {-7 // 2}, -7 % 2 = {-7 % 2}")       # floor division, like Math.floorDiv/floorMod
print(f"7 / 2 = {7 / 2}, 7 // 2 = {7 // 2}")           # / is ALWAYS true division
print(f"int(-2.7) = {int(-2.7)}, floor(-2.7) = {math.floor(-2.7)}")
print(f"2 ** 64 = {2 ** 64}")                          # ints never overflow
print("0.1 + 0.2 =", 0.1 + 0.2, "| == 0.3:", 0.1 + 0.2 == 0.3,
      "| isclose:", math.isclose(0.1 + 0.2, 0.3))
print(f"round(2.5) = {round(2.5)}, round(3.5) = {round(3.5)}, round(0.125, 2) = {round(0.125, 2)}")
print(f"True + True = {True + True}")
nan = float("nan")
print("nan == nan:", nan == nan, "| isnan:", math.isnan(nan))
print([bool(v) for v in [0, 0.0, "", [], {}, None, "0", [0]]])

x = [1, 2]
y = [1, 2]
print("x == y:", x == y, "| x is y:", x is y)
z = None
print("z is None:", z is None)
```

```output
-7 // 2 = -4, -7 % 2 = 1
7 / 2 = 3.5, 7 // 2 = 3
int(-2.7) = -2, floor(-2.7) = -3
2 ** 64 = 18446744073709551616
0.1 + 0.2 = 0.30000000000000004 | == 0.3: False | isclose: True
round(2.5) = 2, round(3.5) = 4, round(0.125, 2) = 0.12
True + True = 2
nan == nan: False | isnan: True
[False, False, False, False, False, False, True, True]
x == y: True | x is y: False
z is None: True
```

Inko ek-ek karke pakdo:

- **`/` hamesha float deta hai** (`7 / 2 = 3.5`), integer division `//` hai. Java code ko seedha port karoge (`mid = (lo + hi) / 2`) toh index float ban jaayega aur `list[3.5]` pe `TypeError`. Binary search mein hamesha `(lo + hi) // 2`.
- **`//` aur `%` floor karte hain**, truncate nahi: `-7 // 2 = -4` (Java `-3`) aur `-7 % 2 = 1` (Java `-1`). Python ka `%` hamesha divisor ka sign leta hai, jo circular index (`(i - 1) % n`) ke liye achha hai. `int(-2.7)` truncate karta hai (`-2`), `math.floor` floor (`-3`).
- **Ints kabhi overflow nahi karte** (arbitrary precision). Java mein `Integer.MAX_VALUE + 1` negative ho jaata hai. Python mein hash ya modular arithmetic likhte waqt `% MOD` khud lagana yaad rakho, warna numbers bas bade hote jaayenge (slow, par galat nahi). **NumPy ints fixed-width hain** (`int64`), wahan overflow wapas aata hai.
- **Floats dono mein same IEEE 754 doubles hain**: `0.1 + 0.2` dono mein `0.30000000000000004`. Floats ko `==` se compare mat karo; `math.isclose` (ya NumPy mein `np.isclose`/`np.allclose`).
- **`round()` banker's rounding karta hai** (half to even): `round(2.5) = 2`, `round(3.5) = 4`. Java ka `Math.round(2.5)` `3` deta hai; `Math.rint` half-even hai. `round(0.125, 2) = 0.12` bhi isi wajah se (0.125 binary mein exact hai, toh asli tie hai).
- **Truthiness**: `0`, `0.0`, `""`, `[]`, `{}`, `None` sab "falsy" hain; `"0"` aur `[0]` truthy. `if count:` likha aur count 0 ho sakta hai toh bug; `None` check ke liye hamesha `if x is None`.
- **`is` vs `==`**: Python ka `==` = Java ka `.equals()` (value), Python ka `is` = Java ka `==` objects pe (identity). Naam ulte hain! `is` sirf `None` (aur `True`/`False` jaise singletons) ke liye use karo. Java ke `Integer` cache jaisa Python mein bhi chhote ints cache hote hain, isliye `a is b` kabhi chance se `True` aata hai: us pe bharosa mat karo.

::: interview
"Python mein `==` aur `is` mein kya farak hai?" Strong answer: "`==` value equality hai, `__eq__` call karta hai, Java ke `.equals()` jaisa. `is` identity hai: dono naam ek hi object pe hain ya nahi, Java ke reference `==` jaisa. `is` sirf singletons ke liye: `x is None`. Integers ya strings pe `is` kabhi `True` deta hai interning/caching ki wajah se, par ye implementation detail hai; Java ke `Integer` cache (-128 se 127) wala hi trap."
:::

## Java developer ke common gotchas (ek jagah)

| Gotcha | Kya hota hai | Sahi tareeka |
|---|---|---|
| `mid = (lo + hi) / 2` | Float milta hai, index fail | `(lo + hi) // 2` |
| `-7 // 2`, `-7 % 2` | `-4`, `1` (Java: `-3`, `-1`) | Jaan-boojh ke `//` aur `%` use karo, ya `int(a / b)` truncate ke liye |
| `def f(x, acc=[])` | Saari calls ek list share karti hain | `acc=None`, andar `acc = []` |
| `[[0] * m] * n` | Saari rows ek hi list | `[[0] * m for _ in range(n)]` |
| `lambda: i` loop mein | Sab lambdas aakhri `i` dekhte hain | `lambda i=i: ...` |
| `if x:` jab `x` 0 ho sakta | 0 falsy hai, branch skip | `if x is not None:` |
| `b = a` (list/dict/array) | Copy nahi, alias | `a.copy()`, `copy.deepcopy(a)`, NumPy `a.copy()` |
| `d[k]` missing key | `KeyError` (Java: `null`) | `d.get(k)`, `defaultdict`, `Counter` |
| Generator do baar iterate | Doosri baar khaali | `list(gen)` ya generator dobara banao |
| Set print karna | Order har run alag ho sakta | `sorted(s)` |
| Type hints | Runtime pe check nahi | mypy/pyright; asli checks `if`/`raise` se |
| `x is 1000` | Kabhi true, kabhi false | `==` values ke liye, `is` sirf `None` ke liye |
| `round(2.5)` | `2` (half-even) | Fixed rounding chahiye toh `decimal` module |
| String concat loop mein | O(n²) ho sakta hai | `"".join(parts)` (Java `StringBuilder` ka kaam) |
| Tab vs spaces | `TabError` / galat block | 4 spaces, editor setting |

## NumPy: array list nahi hai

Python list ek "boxes ki list" hai: har element ek alag Python object, kahin bhi memory mein, aur list sirf unke pointers rakhti hai. Isliye list flexible hai par maths ke liye slow. **NumPy `ndarray`** Java ke `double[]` jaisa hai: ek hi type (`dtype`) ke numbers, memory mein ek continuous block mein. Iske upar NumPy ke operations C mein loop chalate hain, poore array pe ek saath. ML ka har library (pandas, scikit-learn, PyTorch) isi idea pe khada hai.

Teen attributes har array ke saath yaad rakho:

- `dtype`: element ka type (`int64`, `float64`, `bool`, `float32`...). Ek array = ek dtype.
- `shape`: har dimension ki length ka tuple. Vector `(3,)`, matrix `(2, 3)` = 2 rows, 3 columns. `(3,)` aur `(3, 1)` **alag** hain.
- `ndim`: kitni dimensions (`len(shape)`).

```python run venv
import numpy as np

lst = [1, 2, 3]
arr = np.array([1, 2, 3])
print("list * 2 :", lst * 2)          # repeats the list
print("array * 2:", arr * 2)          # multiplies every element
print("list + list  :", lst + lst)    # concatenates
print("array + array:", arr + arr)    # adds element-wise

print(arr.dtype, arr.shape, arr.ndim)
f = np.array([1, 2, 3.5])             # one float makes the whole array float64
print(f, f.dtype)
print(np.array([True, False]).dtype, np.zeros(3), np.ones((2, 2), dtype=np.int32))

m = np.arange(6)                      # like range(6), but an array
print(m, m.shape)
grid = m.reshape(2, 3)                # same data, new shape
print(grid)
print(grid.shape, grid.T.shape, grid.reshape(-1, 2).shape)   # -1 = "work it out"
print(np.linspace(0.0, 1.0, 5))
```

```output
list * 2 : [1, 2, 3, 1, 2, 3]
array * 2: [2 4 6]
list + list  : [1, 2, 3, 1, 2, 3]
array + array: [2 4 6]
int64 (3,) 1
[1.  2.  3.5] float64
bool [0. 0. 0.] [[1 1]
 [1 1]]
[0 1 2 3 4 5] (6,)
[[0 1 2]
 [3 4 5]]
(2, 3) (3, 2) (3, 2)
[0.   0.25 0.5  0.75 1.  ]
```

`reshape(-1, 2)` mein `-1` ka matlab: "ye dimension tum khud calculate karo" (6 elements / 2 = 3). Aur `grid.T` transpose hai: `(2, 3)` → `(3, 2)`.

### Indexing, slicing aur boolean masks: view vs copy

NumPy indexing list jaisa hai, par multi-dimensional: `m[row, col]`, `m[:, 0]` (pehla column), `m[1]` (doosri row). Ab sabse important farak: **basic slice ek view hai, copy nahi**. View ka matlab: naya array object, par data wahi purana memory block. View badloge toh original badlega. Python list ka slice copy tha; yahan ulta. Iske peeche reason performance hai: 1 GB ke array ka slice lena free hona chahiye.

**Boolean mask** NumPy ka sabse kaam ka trick hai: `a > 2` ek `bool` array deta hai, aur `a[mask]` sirf woh elements jahan mask `True` hai. Ye SQL ke `WHERE` jaisa hai. Mask aur **fancy indexing** (`a[[0, 2]]`, indices ki list) hamesha **copy** dete hain. Par mask ke saath **assignment** (`a[a < 0] = 0`) original ko hi badalta hai.

```python run venv
import numpy as np

a = np.array([10, 20, 30, 40, 50])
s = a[1:3]                 # basic slice: a VIEW
s[0] = 99
print("after view write:", a)
c = a[1:3].copy()          # explicit copy
c[0] = -1
print("after copy write:", a)

mask = a > 30
print(mask, a[mask])       # boolean mask selects
picked = a[[0, 4]]         # fancy indexing: a COPY
picked[0] = 0
print(picked, a[0])
print(np.shares_memory(a, s), np.shares_memory(a, picked))

m = np.arange(12).reshape(3, 4)
print(m)
print(m[1, 2], m[1], m[:, 0], m[0:2, 1:3].tolist())
m[m % 5 == 0] = -1         # masked assignment writes into m
print(m)
print(m[(m > 2) & (m < 8)])          # & and |, with brackets around each condition
print(np.where(m < 0, 0, m)[0])      # np.where(cond, if_true, if_false): a vectorized ternary
```

```output
after view write: [10 99 30 40 50]
after copy write: [10 99 30 40 50]
[False  True False  True  True] [99 40 50]
[ 0 50] 10
True False
[[ 0  1  2  3]
 [ 4  5  6  7]
 [ 8  9 10 11]]
6 [4 5 6 7] [0 4 8] [[1, 2], [5, 6]]
[[-1  1  2  3]
 [ 4 -1  6  7]
 [ 8  9 -1 11]]
[3 4 6 7]
[0 1 2 3]
```

Do baatein jo pakadti hain: (1) conditions jodne ke liye `&`, `|`, `~` (element-wise), `and`/`or` nahi; aur har condition bracket mein, kyunki `&` ki precedence `>` se zyada hai. `a > 2 and a < 5` likhoge toh `ValueError: The truth value of an array with more than one element is ambiguous`. (2) Function mein array bheja aur andar slice pe likha, toh caller ka data badal gaya. Shak ho toh `np.shares_memory` se check karo ya `.copy()` karo.

### Broadcasting: alag shapes ka maths

`X - X.mean(axis=0)` jaisa code (har column se uska mean ghatao) shapes `(4, 3)` aur `(3,)` pe chalta hai. Ye **broadcasting** hai: NumPy chhote array ko bina copy kiye "stretch" karke bade ke barabar maan leta hai. Rule:

1. Dono shapes ko **right se** align karo. Jis array ki dimensions kam hain, uske left mein `1` jod do.
2. Har position pe sizes ya toh **barabar** hon, ya unmein se ek **1** ho. 1 wali dimension doosre ke size tak stretch hoti hai.
3. Kisi position pe dono alag aur koi 1 nahi: error.

| A | B | Right se align | Result |
|---|---|---|---|
| `(4, 3)` | `(3,)` | `(4, 3)` vs `(1, 3)` | `(4, 3)`: har row se same vector |
| `(4, 3)` | `(4, 1)` | `(4, 3)` vs `(4, 1)` | `(4, 3)`: har column se same column-vector |
| `(3, 1)` | `(1, 4)` | dono stretch | `(3, 4)`: "outer" operation |
| `(4, 3)` | `(4,)` | `(4, 3)` vs `(1, 4)` | Error: 3 vs 4 |

Aakhri row sabse common bug hai: row-wise mean `(4,)` shape ka hai, use `(4, 3)` se ghatana ho toh `keepdims=True` ya `[:, None]` se `(4, 1)` banao.

```python run venv
import numpy as np

X = np.array([[1.0, 200.0, 0.5],
              [2.0, 180.0, 0.1],
              [3.0, 260.0, 0.9],
              [6.0, 160.0, 0.5]])
col_mean = X.mean(axis=0)                 # shape (3,)
col_std = X.std(axis=0)
Z = (X - col_mean) / col_std              # (4, 3) with (3,): standardise each column
print(col_mean, col_mean.shape)
print(Z.round(3))
print(np.allclose(Z.mean(axis=0), 0.0), np.allclose(Z.std(axis=0), 1.0))

row_mean = X.mean(axis=1)                 # shape (4,)
try:
    X - row_mean
except ValueError as e:
    print("ValueError:", e)
print((X - row_mean[:, None]).shape, (X - X.mean(axis=1, keepdims=True)).shape)

a = np.array([1, 2, 3])[:, None]          # (3, 1)
b = np.array([10, 20, 30, 40])            # (4,) -> treated as (1, 4)
print((a + b).shape)
print(a * b)
```

```output
[  3.  200.    0.5] (3,)
[[-1.069  0.     0.   ]
 [-0.535 -0.535 -1.414]
 [ 0.     1.604  1.414]
 [ 1.604 -1.069  0.   ]]
True True
ValueError: operands could not be broadcast together with shapes (4,3) (4,) 
(4, 3) (4, 3)
(3, 4)
[[ 10  20  30  40]
 [ 20  40  60  80]
 [ 30  60  90 120]]
```

`Z` ke har column ka mean ab 0 aur std 1 hai: yahi **standardization** hai, jo [ml-01](#/topic/ml-01) mein feature scaling ke roop mein aaya. Ek note: `X.std()` default mein population std (`ddof=0`, n se divide) deta hai; pandas ka `.std()` default mein sample std (`ddof=1`, n−1 se). Dono ek hi data pe alag number denge. Interview mein ye farak bolna achha signal hai.

### Axis argument: kis direction mein "collapse"

`axis` ko aise yaad rakho: **jo axis doge, woh gayab ho jaayegi**. `(4, 3)` array pe `sum(axis=0)` rows ko collapse karta hai, result `(3,)`, yaani har column ka sum. `sum(axis=1)` columns ko collapse karta hai, result `(4,)`, har row ka sum. `axis` na do toh sab kuch ek number mein.

```python run venv
import numpy as np

sales = np.array([[5, 0, 3],      # rows = stores, columns = days
                  [2, 7, 1],
                  [4, 4, 4],
                  [0, 1, 9]])
print("total     :", sales.sum())
print("per day   :", sales.sum(axis=0))     # collapse stores -> one value per column
print("per store :", sales.sum(axis=1))     # collapse days   -> one value per row
print("best day per store :", sales.argmax(axis=1))
print("best store per day :", sales.argmax(axis=0))
print("keepdims shape:", sales.sum(axis=1, keepdims=True).shape)
print("share of store total:")
print((sales / sales.sum(axis=1, keepdims=True)).round(2))
```

```output
total     : 40
per day   : [11 12 17]
per store : [ 8 10 12 10]
best day per store : [0 1 0 2]
best store per day : [0 1 3]
keepdims shape: (4, 1)
share of store total:
[[0.62 0.   0.38]
 [0.2  0.7  0.1 ]
 [0.33 0.33 0.33]
 [0.   0.1  0.9 ]]
```

Ye `axis` + `keepdims` combo hi softmax ka core hai (`exp(x) / exp(x).sum(axis=-1, keepdims=True)`), jo [ml-04](#/topic/ml-04) aur [ml-05](#/topic/ml-05) mein har jagah milega. `argmax` mein tie ho toh **pehla** index milta hai (store 2 ka row `[4, 4, 4]` → 0).

### Vectorization: loop mat likho

"Vectorized" ka matlab: Python `for` loop ki jagah poore array pe ek operation. Ye tez kyun hai, bina stopwatch ke samjho: Python loop mein har element pe interpreter ek bytecode dispatch karta hai, ek Python float object banata hai, type check karta hai, aur reference count update karta hai. NumPy wahi kaam ek compiled C loop mein karta hai, raw doubles pe, continuous memory pe, aur kaafi operations mein CPU ke SIMD instructions se ek saath kai numbers pe. Isliye farak aksar 10x se 100x tak ka hota hai, aur data jitna bada, utna zyada. (Is page pe timing print nahi karte, kyunki woh machine pe depend karti hai.)

Interview mein rule: agar NumPy array ke upar `for i in range(len(x))` likh rahe ho, toh ruk ke socho ki kya ye `x * w`, `x @ w`, `np.where`, `x.sum(axis=...)`, ya mask ban sakta hai. Neeche dono versions same answer dete hain:

```python run venv
import numpy as np

x = np.array([0.5, -1.0, 2.0, 0.0])
w = np.array([0.2, 0.4, -0.1, 0.9])

# Loop version: how you would write it in Java
dot = 0.0
for i in range(len(x)):
    dot += x[i] * w[i]
relu_loop = [v if v > 0 else 0.0 for v in x]

# Vectorized version
print(float(dot), float(x @ w), float(np.dot(x, w)), float((x * w).sum()))
print(relu_loop, np.maximum(x, 0.0))

def sigmoid(z):
    return 1.0 / (1.0 + np.exp(-z))          # works on a scalar or a whole array

print(sigmoid(np.array([-2.0, 0.0, 2.0])).round(4))

# Pairwise squared distances without a double loop: (a - b)^2 = a^2 - 2ab + b^2
P = np.array([[0.0, 0.0], [3.0, 4.0], [1.0, 1.0]])
sq = (P ** 2).sum(axis=1)
D2 = sq[:, None] - 2 * P @ P.T + sq[None, :]
print(D2)
```

```output
-0.5 -0.5 -0.5 -0.5
[np.float64(0.5), 0.0, np.float64(2.0), 0.0] [0.5 0.  2.  0. ]
[0.1192 0.5    0.8808]
[[ 0. 25.  2.]
 [25.  0. 13.]
 [ 2. 13.  0.]]
```

Ek chhoti cheez notice karo: loop wali `relu_loop` list mein `np.float64(0.5)` dikha, kyunki `x` ke elements NumPy scalars hain aur list apne elements ka repr print karti hai. Ye NumPy 2 ka badlaav hai (neeche detail). Pairwise distance wala trick k-means aur kNN ke from-scratch interview code mein seedha kaam aata hai ([ml-03](#/topic/ml-03)): `(n, d)` points aur `(k, d)` centroids se `(n, k)` distance matrix ek line mein, phir `argmin(axis=1)`.

### `*` vs `@`: element-wise vs matrix multiply

`*` element-wise hai (broadcasting ke saath), `@` matrix multiplication (`np.matmul`). Java mein matrix multiply ke liye triple loop likhte; yahan `A @ B`. Shapes ka rule: `(n, d) @ (d, k)` → `(n, k)`; andar wali dimensions match honi chahiye. 1-D vector ke saath: `(n, d) @ (d,)` → `(n,)`, aur NumPy 1-D vector ko row/column ka farak nahi karta (`v.T` 1-D pe kuch nahi karta). Linear model ka prediction bas `X @ w + b` hai.

```python run venv
import numpy as np

X = np.array([[1.0, 2.0],
              [3.0, 4.0],
              [5.0, 6.0]])      # (3, 2): 3 rows, 2 features
w = np.array([0.5, -1.0])       # (2,)
b = 0.25
print((X @ w + b), (X @ w + b).shape)

A = np.array([[1, 2], [3, 4]])
B = np.array([[10, 0], [0, 10]])
print(A * B)                    # element-wise
print(A @ B)                    # matrix product
v = np.array([1, 2, 3])
print(v.shape, v.T.shape, v[:, None].shape, v[None, :].shape)
try:
    X @ np.array([1.0, 2.0, 3.0])
except ValueError as e:
    print("ValueError:", str(e).rsplit("(", 1)[1].rstrip(")"))
```

```output
[-1.25 -2.25 -3.25] (3,)
[[10  0]
 [ 0 40]]
[[10 20]
 [30 40]]
(3,) (3,) (3, 1) (1, 3)
ValueError: size 3 is different from 2
```

### Random numbers: seed wala Generator

Experiments reproducible hone chahiye, isliye random numbers hamesha **seed** ke saath. Naya, recommended API `np.random.default_rng(seed)` hai, jo ek `Generator` object deta hai (Java ka `new Random(42)` jaisa). Purana global API (`np.random.seed(42)` + `np.random.rand()`) ek hidden global state pe chalta hai: legacy code mein dikhega, naye code mein mat likho. Har component ko apna `Generator` do, taaki ek jagah random calls badhne se doosri jagah ke numbers na badlein.

```python run venv
import numpy as np

rng = np.random.default_rng(42)
print(rng.integers(0, 10, size=5))          # high is exclusive, like Java nextInt(10)
print(rng.normal(loc=0.0, scale=1.0, size=3).round(4))
print(rng.permutation(6))                   # a shuffled 0..5, handy for train/test splits

rng_a = np.random.default_rng(7)
rng_b = np.random.default_rng(7)
print(np.array_equal(rng_a.random(4), rng_b.random(4)))   # same seed, same stream
```

```output
[0 7 6 4 4]
[ 0.9406 -1.951  -1.3022]
[5 4 0 3 1 2]
True
```

Ye exact numbers pinned NumPy version pe fixed hain; NumPy alag versions mein kuch distributions ka algorithm badalne ka haq rakhta hai, isliye "same seed = same numbers forever" sirf ek hi version pe guarantee samjho.

### NumPy 2 ke badlaav jo purane code ko todte hain

Interview mein aur online snippets mein bahut saara NumPy 1.x code milega. NumPy 2.0 (June 2024) ne kuch cheezein badal di, aur 2.5 ne kuch aur hataayi (docs/ai-facts.md W6–W9):

- **Scalar repr**: NumPy scalar ab `np.float64(2.0)` ki tarah repr hota hai. `print(x)` aur f-string mein `2.0` hi dikhta hai, par list ke andar print karoge toh `[np.float64(2.0)]`. Plain Python number chahiye toh `float(x)`, `x.item()` ya `arr.tolist()`.
- **Type promotion (NEP 50)**: result ka dtype ab sirf dtypes se tay hota hai, values se nahi. Python scalar "weak" hai: `np.uint8(1) + 2` ab `uint8` hi rehta hai. Value fit na ho toh error: `np.array([1], dtype=np.uint8) + 300` ab `OverflowError` deta hai. Aur `np.float32(3) + 3.0` ab `float32` hai (NumPy 1 mein `float64` tha), toh precision kam ho sakti hai.
- **Hataaye gaye aliases**: `np.float_`, `np.NaN`, `np.Inf`, `np.round_` ab nahi hain; `np.float64`, `np.nan`, `np.inf`, `np.round` use karo. NumPy 2.5 mein `np.row_stack` bhi hata (use `np.vstack`).
- **Naya**: `np.sort(a, descending=True)` (2.5).

```python run venv
import numpy as np

a = np.array([1.0, 2.0, 3.0])
m = a.mean()
print(m, f"{m}", [m], [float(m)], a.tolist())
print(repr(np.int64(5)), repr(a.sum() > 5))

print(repr(np.uint8(1) + 2), (np.float32(3) + 3.0).dtype)
try:
    np.array([1], dtype=np.uint8) + 300
except OverflowError as e:
    print("OverflowError:", e)

for old in ["float_", "NaN", "row_stack"]:
    print(old, "exists:", hasattr(np, old))
try:
    np.float_
except AttributeError as e:
    print(e)
print(np.sort(np.array([3, 1, 2]), descending=True))
```

```output
2.0 2.0 [np.float64(2.0)] [2.0] [1.0, 2.0, 3.0]
np.int64(5) np.True_
np.uint8(3) float32
OverflowError: Python integer 300 out of bounds for uint8
float_ exists: False
NaN exists: False
row_stack exists: False
`np.float_` was removed in the NumPy 2.0 release. Use `np.float64` instead.
[3 2 1]
```

::: warn
NumPy ints fixed-width hain, Python ints nahi. `np.int64` mein `2**63` se bada number wrap ho jaata hai (array operations mein bina error ke), aur `uint8` image data pe `a + b` 255 ke upar wrap karta hai. Sum, counts ya hash maths NumPy mein kar rahe ho toh dtype dekho; zaroorat ho toh pehle `astype(np.int64)` ya `float64`.
:::

## pandas: tables ke liye NumPy

NumPy array ek hi dtype ka grid hai, bina naam ke. Asli data (orders, users, events) mein columns ke naam hote hain, har column ka type alag hota hai (id string, amount float, date datetime), aur values missing hoti hain. **pandas** isi ke liye hai. Do types:

- **`Series`**: ek column. Ek 1-D array + ek **index** (row labels). Java mein `Map<Label, Value>` jo order bhi yaad rakhta hai, socho.
- **`DataFrame`**: ek table. Columns ka dict, jahan har column ek Series hai aur sab ek hi index share karte hain. SQL table ya Excel sheet jaisa, par memory mein.

SQL jaanne wale ke liye pandas seekhna asaan hai, kyunki zyaadatar operations ka SQL twin hai. Ye chapter wahi mapping use karega; SQL ki side [SQL track](#/topic/sql-02) (GROUP BY) aur [JOINs](#/topic/sql-03) mein hai.

Neeche ke saare examples do chhote tables pe hain, jo hum **inline CSV string** se `io.StringIO` ke through padhenge (asli kaam mein `pd.read_csv("orders.csv")` ya `read_parquet`; yahan file ya URL nahi, taaki output fixed rahe).

### Data padhna aur dekhna

```python run venv
import io
import pandas as pd

ORDERS = """order_id,customer_id,amount,status,placed_at
O1,C1,1200.0,DELIVERED,2026-03-01 10:15
O2,C1,450.0,DELIVERED,2026-03-03 18:40
O3,C2,,CANCELLED,2026-03-04 09:05
O4,C3,3100.0,DELIVERED,2026-03-04 21:30
O5,C3,800.0,RETURNED,2026-03-06 12:00
O6,C2,650.0,DELIVERED,2026-03-07 08:45
O7,C9,300.0,DELIVERED,2026-03-08 14:20
O8,C4,2200.0,DELIVERED,2026-03-09 19:10
"""

orders = pd.read_csv(io.StringIO(ORDERS), parse_dates=["placed_at"])
print(orders.shape)
print(orders.head(3))
print(orders.dtypes)
print(orders["amount"].describe().round(1))
```

```output
(8, 5)
  order_id customer_id  amount     status           placed_at
0       O1          C1  1200.0  DELIVERED 2026-03-01 10:15:00
1       O2          C1   450.0  DELIVERED 2026-03-03 18:40:00
2       O3          C2     NaN  CANCELLED 2026-03-04 09:05:00
order_id                  str
customer_id               str
amount                float64
status                    str
placed_at      datetime64[us]
dtype: object
count       7.0
mean     1242.9
std      1035.4
min       300.0
25%       550.0
50%       800.0
75%      1700.0
max      3100.0
Name: amount, dtype: float64
```

Output se teen baatein:

1. `amount` ka dtype `float64` hai, kyunki O3 ka amount missing hai aur missing value `NaN` (ek float) hai. **Ek bhi NaN integer column ko float bana deta hai** (purane NumPy-backed dtypes mein). Aur `describe()` ka `count` 7 hai, 8 nahi: pandas ke reductions NaN ko skip karte hain.
2. Text columns ka dtype **`str`** hai. pandas 3 se strings ke liye ek dedicated string dtype default hai; pandas 2 mein yahan `object` dikhta tha. Purana code jo `df[c].dtype == object` se "text column hai?" check karta tha, woh ab `False` dega; sahi check `pd.api.types.is_string_dtype(df[c])` hai (docs/ai-facts.md W11).
3. `placed_at` `datetime64[us]` hai: pandas 3 strings ko microsecond resolution mein parse karta hai (pandas 2 mein `[ns]` tha, W13).

`dtypes` ke aakhri line `dtype: object` confuse karti hai: woh **dtypes wali Series ka apna** dtype hai, kisi column ka nahi.

### Selection: `[]`, `loc` aur `iloc`

| Kaam | pandas | SQL |
|---|---|---|
| Ek column (Series) | `df["amount"]` | `SELECT amount` |
| Kuch columns (DataFrame) | `df[["order_id", "amount"]]` | `SELECT order_id, amount` |
| Rows by **label** | `df.loc[row_labels, col_labels]` | `WHERE id = ...` |
| Rows by **position** | `df.iloc[0:3, 1]` | `LIMIT 3` (order ke saath) |
| Filter | `df[(cond1) & (cond2)]` ya `df.loc[mask, cols]` | `WHERE cond1 AND cond2` |
| Sort | `df.sort_values("amount", ascending=False)` | `ORDER BY amount DESC` |
| Naya column | `df.assign(x=...)` ya `df["x"] = ...` | `SELECT ..., expr AS x` |

`loc` **labels** pe chalta hai aur slice mein **end inclusive** hai (`loc["O2":"O4"]` mein O4 bhi). `iloc` **positions** pe aur Python jaisa end exclusive. Ye do rules yaad rakho; interview mein ye galti common hai.

```python run venv
import io
import pandas as pd

ORDERS = """order_id,customer_id,amount,status
O1,C1,1200.0,DELIVERED
O2,C1,450.0,DELIVERED
O3,C2,,CANCELLED
O4,C3,3100.0,DELIVERED
O5,C3,800.0,RETURNED
O6,C2,650.0,DELIVERED
O7,C9,300.0,DELIVERED
O8,C4,2200.0,DELIVERED
"""
orders = pd.read_csv(io.StringIO(ORDERS)).set_index("order_id")

print(orders.loc["O4", "amount"], orders.iloc[3]["amount"])
print(orders.loc["O2":"O4", ["customer_id", "amount"]])     # label slice: end INCLUDED
print(orders.iloc[1:3].index.tolist())                      # position slice: end excluded

big_delivered = orders[(orders["status"] == "DELIVERED") & (orders["amount"] > 1000)]
print(big_delivered.index.tolist())
print(orders[orders["customer_id"].isin(["C2", "C4"])].index.tolist())
print(orders.sort_values("amount", ascending=False).head(3)["amount"].tolist())

orders = orders.assign(amount_k=orders["amount"] / 1000,
                       status_lc=orders["status"].str.lower())
print(orders.loc[["O1", "O3"], ["amount_k", "status_lc"]])
print(orders["status"].value_counts().to_dict())
```

```output
3100.0 3100.0
         customer_id  amount
order_id                    
O2                C1   450.0
O3                C2     NaN
O4                C3  3100.0
['O2', 'O3']
['O1', 'O4', 'O8']
['O3', 'O6', 'O8']
[3100.0, 2200.0, 1200.0]
          amount_k  status_lc
order_id                     
O1             1.2  delivered
O3             NaN  cancelled
{'DELIVERED': 6, 'CANCELLED': 1, 'RETURNED': 1}
```

Sort mein NaN wali row (O3) default mein **aakhri** jaati hai (`na_position="last"`). Aur `.str` accessor (`.str.lower()`, `.str.contains()`, `.str.split()`) poore column pe string methods vectorized chalata hai.

### `groupby`: SQL ka GROUP BY

pandas ka `groupby` "split → apply → combine" hai: rows ko key se groups mein baanto, har group pe aggregate chalao, results jodo. Wahi query dono mein:

```sql
SELECT customer_id,
       COUNT(*)      AS orders,
       COUNT(amount) AS paid_orders,
       SUM(amount)   AS total,
       AVG(amount)   AS avg_amount
FROM orders
GROUP BY customer_id
HAVING SUM(amount) > 1000
ORDER BY total DESC;
```

```python run venv
import io
import pandas as pd

ORDERS = """order_id,customer_id,amount,status
O1,C1,1200.0,DELIVERED
O2,C1,450.0,DELIVERED
O3,C2,,CANCELLED
O4,C3,3100.0,DELIVERED
O5,C3,800.0,RETURNED
O6,C2,650.0,DELIVERED
O7,C9,300.0,DELIVERED
O8,C4,2200.0,DELIVERED
"""
orders = pd.read_csv(io.StringIO(ORDERS))

per_customer = (orders.groupby("customer_id")
                .agg(orders=("order_id", "size"),        # size counts rows (like COUNT(*))
                     paid_orders=("amount", "count"),     # count skips NaN (like COUNT(col))
                     total=("amount", "sum"),
                     avg_amount=("amount", "mean"))
                .reset_index())
print(per_customer)

having = per_customer[per_customer["total"] > 1000].sort_values("total", ascending=False)
print(having[["customer_id", "total"]].to_string(index=False))

print(orders.groupby("status")["amount"].sum().to_dict())
# transform keeps the original row count: each order's share of its customer's total
orders["share"] = (orders["amount"] / orders.groupby("customer_id")["amount"].transform("sum")).round(3)
print(orders[["order_id", "customer_id", "share"]].head(3).to_string(index=False))
```

```output
  customer_id  orders  paid_orders   total  avg_amount
0          C1       2            2  1650.0       825.0
1          C2       2            1   650.0       650.0
2          C3       2            2  3900.0      1950.0
3          C4       1            1  2200.0      2200.0
4          C9       1            1   300.0       300.0
customer_id  total
         C3 3900.0
         C4 2200.0
         C1 1650.0
{'CANCELLED': 0.0, 'DELIVERED': 7900.0, 'RETURNED': 800.0}
order_id customer_id  share
      O1          C1  0.727
      O2          C1  0.273
      O3          C2    NaN
```

Teen baatein notice karo. C2 ka `total` 650 hai (NaN skip hua), aur `avg_amount` bhi 650, kyunki mean bhi NaN skip karta hai: `AVG()` jaisa hi. Par `CANCELLED` ka sum **0.0** aaya, jabki us group mein sirf ek NaN tha: pandas mein "kuch nahi" ka sum 0 hai, jabki SQL ka `SUM` aise group pe `NULL` deta hai. Report mein "0 revenue" aur "revenue unknown" alag cheezein hain; zaroorat ho toh `sum(min_count=1)` do, tab NaN aayega. Aur `transform` ek "window function" jaisa hai (`SUM(amount) OVER (PARTITION BY customer_id)`): group ka result har row pe wapas chipka deta hai, rows kam nahi hoti. Window functions ka SQL version [sql-08](#/topic/sql-08) mein hai.

### `merge`: SQL joins

`pd.merge(left, right, on=..., how=...)`:

| SQL | pandas |
|---|---|
| `INNER JOIN` | `how="inner"` (default) |
| `LEFT JOIN` | `how="left"` |
| `RIGHT JOIN` | `how="right"` |
| `FULL OUTER JOIN` | `how="outer"` |
| `CROSS JOIN` | `how="cross"` |
| Anti-join (`WHERE r.id IS NULL`) | `how="left", indicator=True`, phir `_merge == "left_only"` |
| Alag naam ki keys | `left_on="customer_id", right_on="id"` |

Do safety features jo SQL mein nahi: `indicator=True` (har row ke saath `_merge` column: `both`, `left_only`, `right_only`) aur `validate="many_to_one"` (agar right table mein key duplicate hai toh error, taaki join chupchaap rows multiply na kare).

```python run venv
import io
import pandas as pd

ORDERS = """order_id,customer_id,amount
O1,C1,1200.0
O2,C1,450.0
O3,C2,
O4,C3,3100.0
O7,C9,300.0
"""
CUSTOMERS = """customer_id,name,city
C1,Asha,Pune
C2,Ravi,Delhi
C3,Meera,Pune
C5,Neha,Delhi
"""
orders = pd.read_csv(io.StringIO(ORDERS))
customers = pd.read_csv(io.StringIO(CUSTOMERS))

inner = orders.merge(customers, on="customer_id", how="inner", validate="many_to_one")
print(inner[["order_id", "name", "city"]].to_string(index=False))

left = orders.merge(customers, on="customer_id", how="left", indicator=True)
print(left[["order_id", "customer_id", "name", "_merge"]].to_string(index=False))

# Anti-join: customers with no orders
both = customers.merge(orders, on="customer_id", how="left", indicator=True)
print(both.loc[both["_merge"] == "left_only", "name"].tolist())

print(inner.groupby("city")["amount"].sum().to_dict())

dup = pd.concat([customers, customers.head(1)])    # C1 twice: a bad dimension table
try:
    orders.merge(dup, on="customer_id", validate="many_to_one")
except pd.errors.MergeError as e:
    print("MergeError:", str(e).splitlines()[0])
```

```output
order_id  name  city
      O1  Asha  Pune
      O2  Asha  Pune
      O3  Ravi Delhi
      O4 Meera  Pune
order_id customer_id  name    _merge
      O1          C1  Asha      both
      O2          C1  Asha      both
      O3          C2  Ravi      both
      O4          C3 Meera      both
      O7          C9   NaN left_only
['Neha']
{'Delhi': 0.0, 'Pune': 4750.0}
MergeError: Merge keys are not unique in right dataset; not a many-to-one merge
```

O7 ka customer C9 customers table mein nahi hai: inner join mein woh gayab, left join mein `name` NaN aur `_merge = left_only`. Neha (C5) ka koi order nahi: anti-join ne pakda. Aur duplicate C1 wali table pe `validate` ne join se pehle hi rok diya. Data pipelines mein ye check bahut saari "revenue double ho gaya" waali galtiyan bachata hai.

### Missing values

pandas mein missing ka matlab aksar `NaN` hota hai (dates mein `NaT`). Kaam ke tools: `isna()` / `notna()`, `fillna(value)`, `dropna(subset=[...])`. Teen rules:

- pandas reductions (`sum`, `mean`, `count`) **NaN skip** karte hain; raw NumPy (`np.mean`) nahi karta aur `nan` deta hai (wahan `np.nanmean`).
- `NaN == NaN` False hai, isliye `df[df["x"] == np.nan]` kabhi kuch nahi dega. Hamesha `isna()`.
- Fill karne ki value (jaise median) **sirf training data se** nikalo, phir wahi value test pe lagao. Poore data ka median = test ki information training mein leak (leakage, [ml-01](#/topic/ml-01)).

```python run venv
import io
import numpy as np
import pandas as pd

CSV = """user_id,age,city,spend
U1,25,Pune,120.0
U2,,Delhi,80.0
U3,31,,
U4,45,Pune,300.0
U5,38,Delhi,
"""
df = pd.read_csv(io.StringIO(CSV))
print(df.isna().sum().to_dict())
print(df["age"].dtype, df["spend"].mean(), np.mean(df["spend"].to_numpy()), np.nanmean(df["spend"].to_numpy()))
print((df["spend"] == np.nan).sum(), df["spend"].isna().sum())

train, test = df.iloc[:3], df.iloc[3:]
age_median = train["age"].median()                 # learned from TRAIN only
filled = df.assign(
    age=df["age"].fillna(age_median),
    city=df["city"].fillna("UNKNOWN"),
    spend_missing=df["spend"].isna().astype(int),  # "was missing" can itself be a useful feature
    spend=df["spend"].fillna(0.0),
)
print(age_median)
print(filled)
print(df.dropna(subset=["spend"])["user_id"].tolist())
```

```output
{'user_id': 0, 'age': 1, 'city': 1, 'spend': 2}
float64 166.66666666666666 nan 166.66666666666666
0 2
28.0
  user_id   age     city  spend  spend_missing
0      U1  25.0     Pune  120.0              0
1      U2  28.0    Delhi   80.0              0
2      U3  31.0  UNKNOWN    0.0              1
3      U4  45.0     Pune  300.0              0
4      U5  38.0    Delhi    0.0              1
['U1', 'U2', 'U4']
```

`age` column float64 hai, sirf ek NaN ki wajah se. `spend_missing` column ek common feature trick hai: missing hona khud signal ho sakta hai (jaise "user ne spend data share nahi kiya").

### `apply` vs vectorized

`df.apply(f, axis=1)` ya `series.apply(f)` har row/value pe ek Python function chalata hai: andar se ek Python loop hi hai. Chhote data pe theek, lakhon rows pe slow. Pehle vectorized option dhoondho: arithmetic, `np.where`, `np.select`, `pd.cut`, `.map(dict)`, `.str` methods. Neeche teeno tareeke same answer dete hain:

```python run venv
import numpy as np
import pandas as pd

amount = pd.Series([120.0, 950.0, 2400.0, 40.0, 5000.0])

def bucket(x):
    if x < 100:
        return "small"
    if x < 1000:
        return "medium"
    return "large"

by_apply = amount.apply(bucket)                                  # a Python call per row
by_select = pd.Series(np.select([amount < 100, amount < 1000],   # first true condition wins
                                ["small", "medium"], default="large"))
by_cut = pd.cut(amount, bins=[-np.inf, 100, 1000, np.inf], right=False,
                labels=["small", "medium", "large"]).astype(str)
print(by_apply.tolist())
print(by_apply.equals(by_select), (by_apply == by_cut).all())

codes = pd.Series(["UPI", "CARD", "UPI", "COD"])
print(codes.map({"UPI": 0, "CARD": 1, "COD": 2}).tolist())
print(codes.map({"UPI": 0, "CARD": 1}).tolist())               # unmapped -> NaN, not an error
```

```output
['medium', 'medium', 'large', 'small', 'large']
True True
[0, 1, 0, 2]
[0.0, 1.0, 0.0, nan]
```

`map(dict)` ka aakhri case dekho: COD dict mein nahi tha toh `NaN` aaya, koi error nahi. Categorical encoding mein test data ki nayi category isi tarah chupchaap NaN ban jaati hai; production mein "unknown" bucket rakho.

### pandas 3: Copy-on-Write, chained assignment aur doosre badlaav

pandas 3.0 (Jan 2026) mein sabse bada badlaav **Copy-on-Write (CoW)** hai, ab hamesha on (docs/ai-facts.md W12). Rule seedha hai: **koi bhi subset ya method ka result hamesha ek alag copy ki tarah behave karta hai.** `s = df["a"]` karke `s` badlo, `df` nahi badlega. (Andar se pandas copy tab tak nahi karta jab tak koi likhe nahi; isliye "copy-on-write".) NumPy ke views ke bilkul ulta, aur ye jaan-boojh ke hai: pandas 2 mein "kabhi view, kabhi copy" ki wajah se `SettingWithCopyWarning` aata tha, jo ab hata diya gaya.

Iska ek seedha nateeja: **chained assignment kabhi kaam nahi karta.** `df["amount"][df["amount"] > 1000] = 0` do steps hai: pehle `df["amount"]` (ek copy jaisa object), phir us pe assignment. `df` nahi badalta, aur pandas ek `ChainedAssignmentError` **warning** deta hai (exception nahi!). Sahi tareeka: ek hi `loc` call mein row aur column dono: `df.loc[mask, "amount"] = 0`.

```python run venv
import warnings
import pandas as pd

df = pd.DataFrame({"order_id": ["O1", "O2", "O3"], "amount": [1200.0, 450.0, 3100.0]})

with warnings.catch_warnings(record=True) as caught:
    warnings.simplefilter("always")
    df["amount"][df["amount"] > 1000] = 0.0          # chained assignment: does nothing
print(df["amount"].tolist(), [w.category.__name__ for w in caught])

df.loc[df["amount"] > 1000, "amount"] = 0.0         # one loc call: works
print(df["amount"].tolist())

col = df["amount"]
col.iloc[1] = -1.0                                  # Copy-on-Write: df is untouched
print(df["amount"].tolist(), col.tolist())

arr = df["amount"].to_numpy()
print("writeable:", arr.flags.writeable)            # a read-only view under CoW

print(df["order_id"].dtype, pd.api.types.is_string_dtype(df["order_id"]), df["order_id"].dtype == object)
try:
    df.loc[0, "order_id"] = 1                       # the str dtype holds only strings
except TypeError as e:
    print("TypeError:", str(e).split(" for dtype")[0])

print(pd.to_datetime(["2026-03-22 11:36"]).dtype)
try:
    pd.date_range("2026-01-31", periods=2, freq="M")
except ValueError as e:
    print("ValueError:", str(e).split(".")[0])
print(pd.date_range("2026-01-31", periods=2, freq="ME").strftime("%Y-%m-%d").tolist())
print(hasattr(pd.DataFrame, "applymap"), hasattr(pd.DataFrame, "map"))
```

```output
[1200.0, 450.0, 3100.0] ['ChainedAssignmentError']
[0.0, 450.0, 0.0]
[0.0, 450.0, 0.0] [0.0, -1.0, 0.0]
writeable: False
str True False
TypeError: Invalid value '1'
datetime64[us]
ValueError: Invalid frequency: M
['2026-01-31', '2026-02-28']
False True
```

pandas 2 se 3 pe aate waqt jo purana code tootta hai, ek jagah (W11–W13):

| Purana (pandas 1.x/2.x) | pandas 3 mein | Kya karo |
|---|---|---|
| `df["a"][mask] = v` | Kuch nahi badalta, `ChainedAssignmentError` warning | `df.loc[mask, "a"] = v` |
| `SettingWithCopyWarning` | Hata diya | CoW samjho: subset hamesha copy jaisa |
| Strings `object` dtype | `str` dtype; non-string assign pe `TypeError` | `pd.api.types.is_string_dtype` |
| Dates `datetime64[ns]` | `datetime64[us]` (strings se parse karne pe) | Resolution pe depend karne wala code check karo |
| `freq="M"`, `"Q"`, `"Y"` | `ValueError` | `"ME"`, `"QE"`, `"YE"` |
| `df.applymap(f)` | Hata diya | `df.map(f)` |
| `inplace=True` | Kai methods (`fillna`, `replace`...) ab `self` return karte hain; `sort_values` mein deprecated | Result assign karo: `df = df.fillna(0)` |

::: note
**Current as of Dec 2026** (docs/ai-facts.md W10, W14, W17): pandas 3.1.2 latest hai; 3.0 mein `pd.col("a")` expressions aaye (`df.assign(c=pd.col("a") + pd.col("b"))`, lambda ki jagah) aur 3.1 mein `DataFrame.select(...)`. Polars 2.x (Oct 2026) ek tez, Rust-based alternative DataFrame library hai jiska API alag hai; interview code mein abhi bhi pandas hi expected samjho jab tak interviewer kuch aur na bole.
:::

## End to end: CSV se logistic regression tak

Ab sab jodte hain, usi tarah jaise ek ML coding round mein hota hai: "ye churn data hai, ek model banao jo bataye kaun customer chhodega." Steps: load → split (pehle!) → clean (train ke statistics se) → features → scale (train ke mean/std se) → from-scratch logistic regression (NumPy) → test pe evaluate, ek dumb baseline ke saath. Logistic regression ki maths [ml-03](#/topic/ml-03) mein hai aur gradient descent [ml-04](#/topic/ml-04) mein; yahan focus NumPy code pe hai. Ek line yaad rakho: logistic regression ka gradient `X.T @ (p - y) / n` hai, jahan `p = sigmoid(X @ w + b)`.

```python run venv
import io
import numpy as np
import pandas as pd

CSV = """customer_id,tenure_months,monthly_spend,tickets,plan,churned
K01,2,499,4,basic,1
K02,30,999,0,pro,0
K03,5,499,3,basic,1
K04,24,799,1,pro,0
K05,1,,5,basic,1
K06,36,1299,0,pro,0
K07,12,599,2,basic,0
K08,3,699,2,basic,1
K09,18,899,1,pro,0
K10,8,499,4,basic,1
K11,40,1199,1,pro,0
K12,6,,3,pro,1
K13,15,549,0,basic,0
K14,4,449,1,basic,1
K15,28,999,2,pro,0
K16,9,599,5,basic,1
K17,22,749,0,basic,0
K18,2,899,3,pro,1
K19,33,1099,1,pro,0
K20,11,649,3,basic,0
"""

# 1. Load
df = pd.read_csv(io.StringIO(CSV))
print("rows:", len(df), "| churn rate:", df["churned"].mean(), "| missing spend:", int(df["monthly_spend"].isna().sum()))

# 2. Split FIRST, with a seeded permutation (70/30)
rng = np.random.default_rng(0)
idx = rng.permutation(len(df))
train, test = df.iloc[idx[:14]], df.iloc[idx[14:]]
print("test ids:", sorted(test["customer_id"].tolist()))

# 3 + 4. Clean and build features using statistics learned from TRAIN only
spend_median = train["monthly_spend"].median()

def features(part):
    return np.column_stack([
        part["tenure_months"].to_numpy(dtype=float),
        part["monthly_spend"].fillna(spend_median).to_numpy(dtype=float),
        part["tickets"].to_numpy(dtype=float),
        (part["plan"] == "pro").to_numpy(dtype=float),     # one-hot with a fixed category
    ])

X_train, X_test = features(train), features(test)
y_train, y_test = train["churned"].to_numpy(dtype=float), test["churned"].to_numpy(dtype=float)
mu, sigma = X_train.mean(axis=0), X_train.std(axis=0)
X_train, X_test = (X_train - mu) / sigma, (X_test - mu) / sigma
print("spend median:", spend_median, "| X_train shape:", X_train.shape)

# 5. Logistic regression with batch gradient descent
def sigmoid(z):
    return 1.0 / (1.0 + np.exp(-z))

def log_loss(y, p, eps=1e-12):
    p = np.clip(p, eps, 1 - eps)
    return float(-np.mean(y * np.log(p) + (1 - y) * np.log(1 - p)))

w, b, lr = np.zeros(X_train.shape[1]), 0.0, 0.5
for epoch in range(301):
    p = sigmoid(X_train @ w + b)
    if epoch % 100 == 0:
        print(f"epoch {epoch:3d}  train loss {log_loss(y_train, p):.4f}")
    grad_w = X_train.T @ (p - y_train) / len(y_train)
    grad_b = float(np.mean(p - y_train))
    w -= lr * grad_w
    b -= lr * grad_b

names = ["tenure", "spend", "tickets", "plan_pro"]
print("weights:", {n: round(float(v), 3) for n, v in zip(names, w)}, "| bias:", round(b, 3))
print("corr(plan_pro, tenure/spend):", np.corrcoef(X_train.T)[3, :2].round(2))

# 6. Evaluate on test, next to a majority-class baseline
p_test = sigmoid(X_test @ w + b)
pred = (p_test >= 0.5).astype(int)
for cid, prob, yhat, y in zip(test["customer_id"], p_test, pred, y_test.astype(int)):
    print(f"  {cid}  p={prob:.3f}  pred={yhat}  actual={y}")
baseline = float(np.mean(y_test == round(y_train.mean())))
print(f"test accuracy {np.mean(pred == y_test):.3f} | baseline {baseline:.3f} | test loss {log_loss(y_test, p_test):.4f}")
```

```output
rows: 20 | churn rate: 0.45 | missing spend: 2
test ids: ['K02', 'K10', 'K15', 'K16', 'K18', 'K19']
spend median: 674.0 | X_train shape: (14, 4)
epoch   0  train loss 0.6931
epoch 100  train loss 0.1399
epoch 200  train loss 0.0869
epoch 300  train loss 0.0626
weights: {'tenure': -5.455, 'spend': -1.46, 'tickets': 0.53, 'plan_pro': 1.37} | bias: -2.503
corr(plan_pro, tenure/spend): [0.65 0.74]
  K19  p=0.000  pred=0  actual=0
  K18  p=0.986  pred=1  actual=1
  K15  p=0.000  pred=0  actual=0
  K10  p=0.808  pred=1  actual=1
  K02  p=0.000  pred=0  actual=0
  K16  p=0.676  pred=1  actual=1
test accuracy 1.000 | baseline 0.500 | test loss 0.1031
```

Is code ke interview-relevant points:

- **Split pehle, statistics baad mein.** Median (missing fill ke liye), mean aur std (scaling ke liye) sab `train` se aaye, aur test pe wahi values lagi. Poore `df` pe `fillna(df.median())` ya scaling karna leakage hai ([ml-01](#/topic/ml-01)).
- **Seeded split** (`default_rng(0)`), taaki result reproduce ho. Time-ordered data mein random split ki jagah time-based split.
- **Vectorized gradient**: koi per-row loop nahi. `X.T @ (p - y) / n` ki shape `(4,)` hai, `w` jaisi. Shapes har step pe zubaani bolo: `(14, 4) @ (4,) → (14,)`, `(4, 14) @ (14,) → (4,)`.
- **`np.clip` log loss mein**: `p` exactly 0 ya 1 hua toh `log(0) = -inf`. Clip se loss finite rehta hai.
- **Weights padho, par sambhal ke.** Scaled features pe `tenure` ka weight sabse bada aur negative (-5.455: purane customer kam chhodte hain), `tickets` ka positive. Par `plan_pro` ka weight **positive** (1.37) aaya, jabki pro customers zyaadatar ruke. Wajah: `plan_pro` ka tenure aur spend ke saath correlation 0.65 aur 0.74 hai. Correlated features mein "pro customer ruke" wala signal zyaadatar tenure ke weight ne le liya, aur bache hue chhote farak pe `plan_pro` ka sign palat gaya. Correlated features pe individual weights unstable hote hain aur unka sign "cause" nahi batata. Aur ye training data lagbhag separable hai: loss 0.0626 tak gira, aur zyada epochs chalao toh weights badhte hi jaayenge; L2 regularization ([ml-01](#/topic/ml-01)) unhe control karta.
- **Baseline ke saath report karo.** Majority-class baseline (train mein zyaada log ruke, toh "koi churn nahi") ne 0.500 diya, model ne 1.000. Par test sirf 6 rows ka hai: ek row badli toh accuracy 0.167 badlegi. Itne chhote test set pe kisi bhi number pe zyada bharosa mat karo (metrics aur unki uncertainty [ml-02](#/topic/ml-02) mein).

::: interview
"NumPy mein logistic regression from scratch likho" aisa ask commonly reported hai. Checklist jo interviewer dekhta hai: (1) sigmoid numerically safe (clip ya `np.exp(-np.logaddexp(0, -z))` jaisa stable form), (2) vectorized forward aur gradient, (3) bias term (alag `b` ya ones column), (4) feature scaling train pe fit, (5) fixed epochs ya loss ke tolerance pe stop, aur loss print karke dikhana ki gir raha hai, (6) threshold 0.5 ek choice hai, business cost se badal sakti hai, (7) complexity: har epoch O(n·d).
:::

Library mein ye sab kuch lines ka hai. Interview mein pehle from-scratch version likhna padta hai, par ye jaanna achha hai ki asli kaam mein kya likhte:

```python nocheck
from sklearn.linear_model import LogisticRegression
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

model = make_pipeline(StandardScaler(), LogisticRegression())
model.fit(X_train_raw, y_train)            # the scaler is fitted on the training data only
probs = model.predict_proba(X_test_raw)[:, 1]
```

`Pipeline` ka fayda: scaler ka `fit` sirf training data pe hota hai, cross-validation ke har fold mein bhi, toh leakage ka ek pura class apne aap band.

::: note
**Current as of Dec 2026** (docs/ai-facts.md W15, W16): scikit-learn 1.10.0 (Python 3.12+) aur PyTorch 2.16.0 latest hain. Java ke ML libraries (Tribuo, DJL, ONNX Runtime, Smile aur unke licences) ki list [ml-03](#/topic/ml-03) ke note box mein hai. Training aksar Python mein, aur serving Java service mein ONNX/DJL ke through: ye ek common split hai.
:::

## Interview traps: kya hoga?

Pehle khud socho, phir answer padho.

### Trap 1: binary search Java se port kiya

```python
def search(nums, target):
    lo, hi = 0, len(nums) - 1
    while lo <= hi:
        mid = (lo + hi) / 2
        if nums[mid] == target:
            return mid
        if nums[mid] < target:
            lo = mid + 1
        else:
            hi = mid - 1
    return -1
```

**Answer**: `nums[mid]` pe `TypeError: list indices must be integers or slices, not float`, kyunki Python ka `/` hamesha float deta hai. Fix: `mid = (lo + hi) // 2`. Overflow ki chinta (`lo + (hi - lo) / 2`) Python ints mein nahi hai, par NumPy `int32`/`int64` mein wapas aa jaati hai.

### Trap 2: "maine slice badla, original kyun badla?"

```python
X = np.arange(10.0)
head = X[:3]
head -= head.mean()
```

**Answer**: NumPy basic slice view hai, toh `head -= ...` ne `X` ke pehle teen elements badal diye. Python list ka slice copy hota, toh wahan original bach jaata. Fix: `head = X[:3].copy()`. Ulta, pandas 3 mein Copy-on-Write hai: `s = df["a"]` badalne se `df` nahi badalta. Teen libraries, teen rules: list slice = copy, NumPy slice = view, pandas subset = copy jaisa.

### Trap 3: shape `(n,)` vs `(n, 1)`

`y` shape `(100,)` hai aur `p = model(X)` shape `(100, 1)`. `loss = ((p - y) ** 2).mean()`. Kya galat hai?

**Answer**: Broadcasting `(100, 1) - (100,)` ko `(100, 100)` bana deta hai: har prediction har label se ghata. Koi error nahi, bas loss galat aur 100x zyada kaam. Fix: `p.ravel()` ya `y[:, None]`, aur shapes pe `assert p.shape == y.shape`. ML code ka ye sabse chupa hua bug hai; interview mein shapes zor se bolna isi liye achha hai.

### Trap 4: chained assignment

```python
df[df["amount"] < 0]["amount"] = 0
```

Ye line negative amounts ko 0 karti hai?

**Answer**: Nahi. Pehle `df[mask]` ek naya DataFrame (CoW ke saath copy jaisa) deta hai, phir us pe assignment hota hai; `df` waisa hi rehta hai. pandas 3 mein sirf ek `ChainedAssignmentError` **warning** aata hai, exception nahi, toh logs na dekho toh pata bhi nahi chalega. Fix: `df.loc[df["amount"] < 0, "amount"] = 0`.

### Trap 5: missing values ka mean

Ek column `[10, NaN, 30]` hai. `df["x"].mean()` aur `np.mean(df["x"].to_numpy())` kya denge? Aur `df[df["x"] == np.nan]`?

**Answer**: pandas `20.0` deta hai (NaN skip), NumPy `nan` (NaN failta hai; `np.nanmean` 20 deta). `== np.nan` hamesha False hai kyunki `NaN != NaN`, toh filter khaali aata hai; `df["x"].isna()` use karo. Aur sum ka edge case: sirf NaN wale group ka pandas sum `0.0` hai, SQL ka `NULL`.

### Trap 6: generator do epochs ke liye

```python
batches = (X[i:i + 32] for i in range(0, len(X), 32))
for epoch in range(5):
    for batch in batches:
        train_step(batch)
```

**Answer**: Sirf pehla epoch train hoga. Generator expression ek baar mein khatam; epoch 2 se 5 tak inner loop kuch nahi karta, aur koi error bhi nahi. Fix: generator ko har epoch mein dobara banao (ek function `make_batches()` jo har baar naya generator de), ya list rakho.

## Quick recap

- Python: dynamic par strong typing, indentation = block, sab kuch object, variable = label. Assignment copy nahi karta; mutable objects (list, dict, set, arrays) aliasing se badalte hain.
- `list` (ArrayList), `tuple` (immutable, hashable, dict key), `dict` (insertion order, `KeyError`, `.get`), `set` (order nahi: `sorted()` ke saath print). `collections`: `Counter`, `defaultdict`, `deque`, aur `heapq` min-heap.
- Comprehensions = filter + map; list slice = copy, end exclusive, `[::-1]` reverse; unpacking; f-strings `{x:.3f}`, `{x=}`.
- Functions: defaults ek baar evaluate (mutable default trap: `None` + andar banao), keyword args, `*args`/`**kwargs`, late-binding closures (`i=i`).
- Classes: `self`, dunder methods (`__repr__`, `__eq__`, `__hash__`, `__lt__`, `__len__`, `__getitem__`), `@property`, `@dataclass(frozen=True, order=True)` ≈ record. `__eq__` bina `__hash__` = unhashable.
- Generators: `yield`, lazy, ek hi baar iterate. Exceptions unchecked, `else`, `raise ... from e`, EAFP. `with` = try-with-resources.
- `if __name__ == "__main__"`; type hints runtime pe check nahi hote.
- Numbers: `/` float, `//` aur `%` floor (`-7 // 2 = -4`), ints overflow nahi karte (NumPy ints karte hain), `round` half-even, `0.1 + 0.2 != 0.3` (`math.isclose`), truthiness, `is` sirf `None` ke liye (`==` = `.equals`).
- NumPy: ek dtype, continuous memory; `shape`, `reshape(-1, k)`, `.T`. Basic slice = view, mask/fancy index = copy, masked assignment original badalta hai; `&`/`|` brackets ke saath.
- Broadcasting: right se align, size barabar ya 1. `(n, d) - (d,)` chalta hai, `(n, d) - (n,)` nahi: `keepdims=True` / `[:, None]`.
- `axis=k` = woh axis collapse. Vectorize: loops ki jagah `@`, `*`, `np.where`, masks, `sum(axis=...)`. `*` element-wise, `@` matmul.
- `np.random.default_rng(seed)`, global `np.random.seed` nahi. NumPy 2: scalar repr `np.float64(2.0)`, NEP 50 promotion, `np.float_`/`np.NaN`/`row_stack` gone.
- pandas: Series + DataFrame; `loc` labels (slice end inclusive), `iloc` positions; filter `df[(a) & (b)]`; `groupby().agg(name=(col, func))`, `size` vs `count`, `transform` = window; `merge(how=..., indicator=True, validate=...)`; NaN skip in reductions, `isna()`, fill values train se.
- pandas 3: Copy-on-Write hamesha; chained assignment kuch nahi karta (sirf warning) → `df.loc[mask, col] = v`; `str` dtype; `datetime64[us]`; `ME`/`QE`/`YE`; `applymap` gone; result assign karo, `inplace` nahi.
- End to end: split pehle, statistics train se, vectorized gradient `X.T @ (p - y) / n`, `np.clip` in log loss, baseline ke saath report.

::: card
@q Python mein dynamic typing aur strong typing dono kaise saath hain?
@a Dynamic: variable ka type runtime pe tay hota hai, declare nahi karte, aur ek naam pe kabhi bhi koi bhi object rakh sakte ho. Strong: alag types ko chupchaap convert nahi karta, `"1" + 1` TypeError deta hai (Java string concat kar deta). Type hints sirf tools ke liye hain, runtime pe check nahi hote.
:::

::: card
@q `list`, `tuple`, `dict` aur `set` kab use karoge?
@a `list`: ordered, mutable sequence (ArrayList). `tuple`: immutable, hashable, chhote fixed records aur dict keys (jaise `(src, dst)`). `dict`: key-value, insertion order yaad rakhta hai, missing key pe `KeyError` (`.get` default deta hai). `set`: unique items, O(1) membership, order guaranteed nahi, isliye print se pehle `sorted()`.
:::

::: card
@q Mutable default argument trap kya hai aur fix kya?
@a Default values function define hote waqt ek baar evaluate hoti hain. `def f(x, acc=[])` mein saari calls ek hi list share karti hain, toh pichli call ka data agli mein dikhta hai. Fix: `acc=None` aur andar `if acc is None: acc = []`. Dataclass mein `field(default_factory=list)`.
:::

::: card
@q Late-binding closure trap kya hai?
@a Loop mein bane lambdas loop variable ko pakadte hain, uski us waqt ki value ko nahi. Call ke time sab aakhri value dekhte hain: `[lambda x: x * i for i in range(3)]` sab `x * 2` karte hain. Fix: `lambda x, i=i: x * i` (default argument ab value ek baar pakad leta hai). Java mein ye compile hi nahi hota, kyunki captured variable effectively final hona chahiye.
:::

::: card
@q Python ka `==` aur `is` Java ke kis cheez se match karte hain?
@a Python `==` = Java `.equals()` (value equality, `__eq__`). Python `is` = Java ka `==` objects pe (identity). Naam ulte hain. `is` sirf singletons ke liye: `x is None`. Small ints aur kuch strings cache/intern hote hain, toh `is` kabhi chance se True deta hai; us pe bharosa mat karo.
:::

::: card
@q `/`, `//` aur `%` Python mein Java se kaise alag hain?
@a `/` hamesha true division (float): `7 / 2 = 3.5`. `//` floor division: `-7 // 2 = -4` (Java `-7 / 2 = -3` truncate karta). `%` divisor ka sign leta hai: `-7 % 2 = 1` (Java `-1`), jo `Math.floorMod` jaisa hai. Index calculation mein hamesha `//`.
:::

::: card
@q `@dataclass` Java ke record se kaise milta hai?
@a Dono mein fields likho, constructor, readable string form aur value equality free mein. `@dataclass(frozen=True)` immutable aur hashable (record jaisa), `order=True` fields ke order mein `<` deta hai (sorting). Mutable default ke liye `field(default_factory=list)`. Bina frozen ke dataclass mutable hai aur `__eq__` hone se unhashable.
:::

::: card
@q Generator kya hai aur kab use karte ho?
@a `yield` wala function jo values lazily ek-ek karke deta hai; har `next()` pe pichhle `yield` se aage chalta hai. Bada data (file lines, training batches, infinite streams) bina poora memory mein laaye process karne ke liye. Trap: ek baar khatam ho gaya toh dobara iterate karne pe chupchaap khaali; har epoch mein naya generator banao.
:::

::: card
@q `with` statement kya karta hai?
@a Context manager use karta hai: block mein ghuste waqt `__enter__`, nikalte waqt `__exit__`, chahe normal nikle ya exception se. Java ke try-with-resources jaisa: files, locks, DB connections, transactions. Khud ka banana ho toh `contextlib.contextmanager` se `yield` ke pehle setup, baad mein cleanup (`finally` mein).
:::

::: card
@q NumPy array Python list se kyun tez hai?
@a Array ek dtype ke raw numbers ek continuous memory block mein rakhta hai, aur operations compiled C loops mein poore array pe chalte hain (aksar SIMD ke saath). List mein har element ek alag Python object hai aur Python loop har element pe interpreter overhead, object creation aur type checks karta hai. Isliye vectorized code typically 10–100x tez.
:::

::: card
@q NumPy mein view aur copy kab milta hai?
@a Basic slicing (`a[1:3]`, `a[:, 0]`) aur `reshape` (jab ho sake) **view** dete hain: same memory, likhne se original badlega. Boolean mask (`a[a > 0]`) aur fancy indexing (`a[[0, 2]]`) **copy** dete hain. Par masked assignment (`a[a < 0] = 0`) original mein likhta hai. Shak ho toh `.copy()` ya `np.shares_memory`.
:::

::: card
@q Broadcasting ke rules kya hain?
@a Shapes ko right se align karo, kam dimensions wale ke left mein 1 jodo. Har position pe sizes barabar hon ya ek 1 ho; 1 wala stretch hota hai (bina copy). Warna error. `(4, 3) - (3,)` chalta hai (har row se vector), `(4, 3) - (4,)` nahi; row-wise ke liye `(4, 1)` banao: `keepdims=True` ya `[:, None]`.
:::

::: card
@q `axis` argument ko kaise yaad rakhte ho?
@a Jo axis do, woh collapse hoti hai. `(n, d)` pe `sum(axis=0)` → `(d,)` (har column ka sum), `sum(axis=1)` → `(n,)` (har row ka). `keepdims=True` collapsed axis ko size 1 pe rakhta hai, taaki result wapas broadcast ho sake, jaise softmax `exp / exp.sum(axis=-1, keepdims=True)`.
:::

::: card
@q NumPy 2 ke kaun se badlaav purane code ya output ko todte hain?
@a Scalars ka repr ab `np.float64(2.0)` hai (lists ke andar print mein dikhta hai; `float(x)` / `.tolist()` se plain number). NEP 50: result dtype values se nahi, dtypes se; `uint8 array + 300` ab OverflowError. Aliases hate: `np.float_`, `np.NaN`, `np.Inf`; 2.5 mein `np.row_stack` bhi. Seeded random ke liye `np.random.default_rng(seed)`.
:::

::: card
@q pandas mein `loc` aur `iloc` mein farak?
@a `loc` labels pe chalta hai (index values aur column names), aur slice ka end **inclusive** hai: `loc["O2":"O4"]` mein O4 bhi. `iloc` integer positions pe, Python jaisa end exclusive. Row aur column ek hi call mein do: `df.loc[mask, "col"]`, khaas kar assignment ke liye.
:::

::: card
@q pandas `groupby` ko SQL se map karo.
@a `df.groupby("k").agg(n=("id", "size"), total=("amt", "sum"))` = `SELECT k, COUNT(*), SUM(amt) ... GROUP BY k`. `size` = `COUNT(*)`, `count` = `COUNT(col)` (NaN skip). HAVING = agg ke result pe boolean filter. `transform` group ka result har row pe wapas deta hai, window function `SUM() OVER (PARTITION BY k)` jaisa.
:::

::: card
@q `merge` mein `indicator` aur `validate` kyun use karte ho?
@a `indicator=True` ek `_merge` column jodta hai (`both`, `left_only`, `right_only`): anti-join ("jinka koi order nahi") aur orphan rows pakadne ke liye. `validate="many_to_one"` check karta hai ki right side ki key unique hai; duplicate dimension rows ki wajah se join chupchaap rows multiply kare (revenue double), usse pehle `MergeError`.
:::

::: card
@q pandas 3 ka Copy-on-Write kya hai aur chained assignment ka kya hua?
@a CoW mein koi bhi subset ya method result hamesha ek alag copy ki tarah behave karta hai (andar se copy tab hoti hai jab koi likhe). Isliye `df["a"][mask] = v` (chained assignment) kabhi `df` nahi badalta; sirf `ChainedAssignmentError` warning aata hai. Sahi: `df.loc[mask, "a"] = v`. `SettingWithCopyWarning` hata diya gaya.
:::

::: card
@q pandas 3 mein string aur datetime columns kaise dikhte hain?
@a Strings default mein naye `str` dtype mein aate hain (pehle `object`), missing value NaN, aur non-string assign karne pe TypeError. `dtype == object` checks ab False dete hain; `pd.api.types.is_string_dtype` use karo. Strings se parse ki gayi dates `datetime64[us]` hoti hain (pehle `[ns]`). Frequency aliases `ME`, `QE`, `YE` (`M`, `Q`, `Y` error dete hain).
:::

::: card
@q NumPy mein logistic regression ka training loop kaisa dikhta hai?
@a `p = sigmoid(X @ w + b)`, `grad_w = X.T @ (p - y) / n`, `grad_b = mean(p - y)`, `w -= lr * grad_w`, `b -= lr * grad_b`, fixed epochs ke liye. Log loss mein `np.clip(p, eps, 1 - eps)`. Pehle split, phir scaling ka mean/std sirf train se, aur result ek majority-class baseline ke saath report karo.
:::

::: quiz
@q Java ka binary search Python mein port kiya: `mid = (lo + hi) / 2`, phir `nums[mid]`. Kya hoga?
@options
- `TypeError`, kyunki `/` float deta hai aur list index int chahiye
- Sahi chalega, Python `/` ints pe integer division karta hai
- Bade inputs pe integer overflow hoga
- `mid` round ho ke nearest integer ban jaayega
@answer 1
@explain Python 3 mein `/` hamesha true division hai, toh `mid` float banta hai aur `nums[3.0]` TypeError deta hai. Integer division `//` hai. Python ints overflow nahi karte, aur koi auto-rounding nahi hoti.
:::

::: quiz
@q `grid = [[0] * 3] * 3` ke baad `grid[0][0] = 9`. `grid` kya hoga?
@options
- `[[9, 0, 0], [0, 0, 0], [0, 0, 0]]`
- `[[9, 9, 9], [0, 0, 0], [0, 0, 0]]`
- `[[9, 0, 0], [9, 0, 0], [9, 0, 0]]`
- TypeError, kyunki list ko multiply nahi kar sakte
@answer 3
@explain `* 3` ek hi inner list ke teen references banata hai, toh ek row mein likhna teeno "rows" mein dikhta hai (pehla column 9). Har row ke liye nayi list chahiye: `[[0] * 3 for _ in range(3)]`.
:::

::: quiz
@q `def add(x, acc=[]): acc.append(x); return acc`. Phir `print(add(1))` aur `print(add(2))`. Kya print hoga?
@options
- `[1]` aur `[2]`
- `[1]` aur `[1, 2]`
- `[1, 2]` aur `[1, 2, 2]`
- Doosri call TypeError degi
@answer 2
@explain Default list function definition ke time ek baar banti hai aur har call mein wahi use hoti hai, isliye doosri call ko pehli call ka 1 bhi dikhta hai. Har call sirf apna ek item jodti hai, toh `[1, 2, 2]` nahi aata. Fix: `acc=None` aur andar nayi list.
:::

::: quiz
@q `X` ki shape `(100, 5)` hai. `X.mean(axis=1)` ki shape kya hogi, aur `X - X.mean(axis=1)` kya karega?
@options
- `(5,)`, aur har column se uska mean ghatega
- `(100,)`, aur har row se uska mean ghatega
- `(100, 1)`, aur har row se uska mean ghatega
- `(100,)`, aur broadcasting error aayega kyunki `(100, 5)` aur `(100,)` right se align nahi hote
@answer 4
@explain `axis=1` columns ko collapse karta hai, result `(100,)`. Right se align karne pe `(100, 5)` vs `(1, 100)`: 5 aur 100 na barabar na 1, toh ValueError. Row-wise centering ke liye `X.mean(axis=1, keepdims=True)` (shape `(100, 1)`) chahiye.
:::

::: quiz
@q `a = np.array([10, 20, 30, 40])`, `b = a[a > 15]`, `b[0] = 0`. Phir `a` kya hai?
@options
- `[10 20 30 40]`, kyunki boolean mask copy deta hai
- `[10 0 30 40]`, kyunki mask view deta hai
- `[0 20 30 40]`
- Error, kyunki masked array read-only hai
@answer 1
@explain Boolean mask aur fancy indexing hamesha naya array (copy) dete hain, toh `b` badalne se `a` nahi badalta. Basic slice (`a[1:3]`) view hota, aur `a[a > 15] = 0` jaisa masked assignment seedha `a` mein likhta.
:::

::: quiz
@q pandas 3 mein `df["amount"][df["amount"] < 0] = 0` chalaya. Kya hota hai?
@options
- Negative amounts 0 ho jaate hain
- `SettingWithCopyWarning` aata hai aur kabhi kaam karta hai, kabhi nahi
- Exception aata hai aur program ruk jaata hai
- `df` nahi badalta, aur sirf ek `ChainedAssignmentError` warning aata hai
@answer 4
@explain pandas 3 mein Copy-on-Write hamesha on hai, toh chained assignment ek intermediate copy pe likhta hai aur `df` waisa hi rehta hai. Ye exception nahi, warning hai. `SettingWithCopyWarning` pandas 3 mein hata diya gaya. Sahi: `df.loc[df["amount"] < 0, "amount"] = 0`.
:::

::: quiz
@q Column `x = [10, NaN, 30]`. `df["x"].mean()`, `np.mean(df["x"].to_numpy())` aur `(df["x"] == np.nan).sum()` kya denge?
@options
- `20.0`, `20.0`, `1`
- `20.0`, `nan`, `0`
- `nan`, `nan`, `1`
- `13.33`, `nan`, `0`
@answer 2
@explain pandas reductions NaN skip karte hain (10 aur 30 ka mean 20). Plain `np.mean` NaN ko failne deta hai (`np.nanmean` 20 deta). `NaN == NaN` False hai, toh `== np.nan` kabhi match nahi karta; missing dhoondhne ke liye `isna()`.
:::

::: quiz
@q Ek DataFrame ka index `O1..O8` hai (string labels). `df.loc["O2":"O4"]` aur `df.iloc[1:4]` mein kitni rows aayengi?
@options
- 2 aur 3
- 3 aur 4
- 3 aur 3
- 2 aur 2
@answer 3
@explain `loc` label slice mein end inclusive hai: O2, O3, O4 = 3 rows. `iloc` positions pe, end exclusive: positions 1, 2, 3 = 3 rows (O2, O3, O4). Dono same rows dete hain yahan, par rule alag hai: `iloc[1:3]` sirf 2 deta.
:::

::: quiz
@q Ek training script `batches = (X[i:i+32] for i in range(0, len(X), 32))` ek baar banata hai aur phir `for epoch in range(5): for batch in batches: ...` chalata hai. Kya hoga?
@options
- Paanchon epochs normal chalenge
- Doosre epoch pe `StopIteration` exception aayega
- Har epoch mein batches random order mein aayenge
- Sirf pehle epoch mein training hogi; baaki epochs chupchaap kuch nahi karenge
@answer 4
@explain Generator expression ek hi baar iterate hota hai. Pehle epoch ke baad woh khatam hai, aur `for` loop khatam generator pe bina error ke zero baar chalta hai (`StopIteration` loop andar hi sambhal leta hai). Har epoch mein naya generator banao ya list use karo.
:::

::: quiz
@q Churn model mein missing `monthly_spend` ko fill karna hai, aur features scale karne hain. Sabse sahi order kya hai?
@options
- Poore data ka median se fill, poore data pe scaling, phir train/test split
- Pehle train/test split; median aur mean/std sirf train se nikal ke train aur test dono pe lagao
- Pehle split; train ko train ke median se aur test ko test ke median se fill karo
- Scaling ki zaroorat nahi, logistic regression scale-invariant hai
@answer 2
@explain Split ke pehle poore data ke statistics lene se test ki information training mein leak hoti hai. Test ke apne statistics use karna bhi galat hai: production mein ek single request ka "median" nahi hota, aur train/test ka transformation alag ho jaata hai. Gradient descent wali logistic regression scale se bahut prabhavit hoti hai (convergence aur regularization dono).
:::
