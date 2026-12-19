# Practice repo: LRU Cache Library (Python)

Ye [ai-p04 LRU Cache Library](#/topic/ai-p04) ka **Python port** hai: wahi domain, wahi teen parts, wahi 15 tests, par code idiomatic Python mein. Ek chhoti reusable cache **library**: `Cache[K, V]` abstract base class, ek `LruCache` jo `capacity` se zyada entries nahi rakhta aur full hone pe **least recently used** entry nikaal deta hai, hit/miss/eviction ke counters, ek removal listener jo batata hai entry kyun gayi (`SIZE`, `EXPIRED`, `EXPLICIT`), aur ek `LoadingCache` wrapper jo miss pe loader function bulaata hai. Repo mein `cache/` package ki 8 `.py` files hain (stdlib only, Python 3.10+) aur ek hand-rolled `test_main.py`. Abhi 7 tests pass aur 8 fail ho rahe hain. Teen parts: do bugs, ek feature (per-entry TTL), ek optimisation (O(1) eviction).

Python round mein kya alag hai? Bugs ki **family** wahi hai, par shakal Python wali:

- Java ka immutable `record` yahan `@dataclass(frozen=True)` hai, aur "naya object lautaya, phenk diya" wala bug `dataclasses.replace` ke saath aata hai.
- O(1) LRU ke liye JDK ka `LinkedHashMap(accessOrder = true)` nahi, `collections.OrderedDict` hai, aur uske apne jaal hain (`popitem()` ka default, existing key pe assignment order nahi badalta).
- `threading.Lock` reentrant nahi hai: lock pakde hue ek public method doosra public method bulaaye toh program chupchaap **hang** ho jaata hai. GIL check-then-act ko atomic nahi banata, isliye lock phir bhi chahiye.
- Time `datetime` hai: naive aur aware `datetime` compare karo toh `TypeError`.
- Miss `None` se dikhta hai (Java ka `Optional` nahi), isliye cache `None` value store nahi karta.

Ye machine-coding wala LRU cache nahi hai jo tum zero se likhte ho ([lld-m09](#/topic/lld-m09) mein wo hai). Yahan code **kisi aur ne likha hai**, chal raha hai, aur thoda galat hai: kaam hai padhna, sahi jagah fix karna, aur AI ke "almost right" jawab pakadna. Round ka format [ai-01](#/topic/ai-01) mein, naya code padhne ka tareeka [ai-02](#/topic/ai-02) mein, AI se kaam lene ka tareeka [ai-03](#/topic/ai-03) mein, aur debugging method [ai-04](#/topic/ai-04) mein hai.

Upar se **starter** download karo, IntelliJ (Python plugin) ya PyCharm mein AI assistant ke saath kholo, aur 60 minute ka timer lagao.

| Minute | Kya karna hai |
|---|---|
| 0–8 | Tests chalao, public API aur repo ka map banao, interviewer ko bolo |
| 8–25 | Part 1: do bugs, teen failing tests |
| 25–40 | Part 2: per-entry TTL |
| 40–55 | Part 3: eviction ko O(1) |
| 55–60 | Kya kiya, kya risk hai, aage kya karte |

## Setup aur pehle 8 minute

1. Zip kholo, folder IDE mein kholo. Koi install nahi, koi virtualenv nahi: sirf standard library. Variant folder ke andar se:

   ```text
   python3 test_main.py
   ```

   `test_main.py` variant ke root pe hai, isliye `cache` package seedha import ho jaata hai. Koi aur folder se chalaoge toh `ModuleNotFoundError: No module named 'cache'` milega: wo bug nahi, working directory ki galti hai.

2. Output padho, abhi code nahi. Failures ke **types** alag karo:
   - `AssertionError` with wrong removals: `get_refreshes_recency` ("expected ['b SIZE'] but was ['a SIZE']") aur `update_existing_key_does_not_evict` ("expected [] but was ['a SIZE']"). Galat entry evict ho rahi hai.
   - `AssertionError` with a count: `hot_key_stays_cached` ("loads of /home: expected 1 but was 5") aur `eviction_examines_constant_entries` ("examined 1000000 entries").
   - `NotImplementedError: TODO (Part 2)`: chaar tests. Dhyaan do, `lru_order_survives_mixed_operations` bhi isi mein hai, kyunki wo `ttl=` use karta hai. Matlab Part 3 ka safety-net test Part 2 ke baad hi chalega.
3. Ye library hai, iska koi app `main` nahi. **Public API hi entry point hai** ([ai-02](#/topic/ai-02)): `cache/__init__.py` dekho ki bahar kya export hota hai, phir `api.py` mein `Cache` ke abstract methods aur unki docstrings padho, wahi contract hai. Phir map, ek-ek line mein, zor se bolo:
   - `cache/api.py`: `Cache` (ABC), `CacheStats` (frozen dataclass: hits, misses, evictions), `RemovalCause` (enum), `RemovalListener` (ek `Callable` type alias).
   - `cache/loading.py`: `LoadingCache` (miss pe load, ek `threading.Lock` poore check-then-load ke around).
   - `cache/lru.py`: `LruCache` (asli logic, har public method `with self._lock:`) aur `cache/entry.py`: `Entry` (ek stored value aur uska `last_used` tick).
   - `cache/support/`: `ManualClock` (test time, timezone-aware), `Metrics` (eviction ne victim chunne ke liye kitni entries dekhi).
   - `test_main.py`: `@test` decorator se register hue functions, definition ke order mein chalte hain; group comments hi task ke parts batate hain.
4. Core invariant dhoondo aur bolo: **har "use" (naya put, replace, ya hit) entry ko sabse recent banata hai; full cache mein sirf naya key kisi ko evict karta hai; size kabhi capacity se upar nahi jaata.** `LruCache` ye recency kaise yaad rakhta hai? Ek `_tick` counter: har use pe `_next_tick()`, aur eviction `min(..., key=last_used)` se sabse chhota tick dhoondhta hai. Ye ek line teeno parts mein kaam aayegi.

::: tip
Map banate waqt `entry.py` ka decorator padh lo: `@dataclass(frozen=True, slots=True)`. Frozen dataclass immutable hai: uske "setter jaise" methods naya object lautate hain, aur field pe assignment `FrozenInstanceError` deta hai. Is repo mein ye detail Part 1 ka aadha jawab hai.
:::

## Part 1: failing tests pass karao

::: interview
"Teen tests fail ho rahe hain: `get_refreshes_recency`, `hot_key_stays_cached`, `update_existing_key_does_not_evict`. Users bhi bol rahe hain ki home page jaisi hot keys baar-baar load ho rahi hain. Theek karo. Public API mat badalna."
:::

Teen tests, par causes do hain. `hot_key_stays_cached` `LoadingCache` ke through wahi bimaari dikhata hai jo `get_refreshes_recency` seedhe `LruCache` pe: jo key abhi-abhi padhi gayi, wahi pehle evict ho rahi hai. Update wala test alag cause hai.

<details class="disclosure"><summary>Hint</summary>

`get` mein jo line recency update karti hai, use dhyaan se padho: `e.touched(...)` kya **lautata** hai, aur us return value ka kya hota hai? `touched` ke andar `dataclasses.replace` hai. Doosre bug ke liye: `put` mein capacity check aur "key pehle se hai?" wala sawaal, kaun pehle aata hai?

</details>

### Good prompts to try

```text
Failing test and output:
  FAIL get_refreshes_recency: AssertionError: removals: expected ['b SIZE'] but was ['a SIZE']
Capacity 2: put a, put b, get a, put c. Below are LruCache.get, LruCache.put,
LruCache._evict_least_recently_used and the Entry dataclass (frozen=True).
Trace the last_used tick stored in self._entries for "a" and "b" after each call. Do not propose a fix yet.
```

```text
In LruCache.put, when the cache is full and the key is already present, what happens step by step?
Which entry gets evicted for: capacity 3, put a, put b, put c, put c again?
Answer in 3-4 lines, no code.
```

### Where the AI tends to be almost right

- **Method ke naam pe bharosa.** AI `get` padhke bolega "recency already update ho rahi hai, dekho `e.touched(self._next_tick())`". Par `Entry` frozen hai; `replace()` ek **naya** `Entry` lautata hai aur wo kahin store nahi hota. Dict mein purana tick hi pada rehta hai. Ye "ignored return value" family hai, Python mein bahut common: `s.strip()` akela line pe, `dt.replace(hour=0)`, namedtuple ka `p._replace(x=1)`. Ulti galti bhi isi family ki hai: `items = items.sort()` (`list.sort()` `None` lautata hai). AI se trace maango (upar wala pehla prompt), verdict nahi.
- **Frozen ko mutate karna.** Doosra common suggestion: `e.last_used = self._next_tick()`. Ye `dataclasses.FrozenInstanceError: cannot assign to field 'last_used'` deta hai, aur sirf ek test nahi: har `get` hit pe crash, toh pehle se pass hone wale tests bhi gir jaate hain (concurrency test mein har worker thread ka traceback alag se print hota hai). Aur `frozen=True` hata dena "fix" nahi, design decision badalna hai: interviewer ko bolke karo.
- **Symptom fix `LoadingCache` mein.** `hot_key_stays_cached` dekh ke AI `LoadingCache.get` mein hit pe `self._cache.put(key, cached)` dobara karwa dega, taaki key "refresh" ho jaaye. Doosra bug abhi baaki hai toh ye ulta padta hai: full cache mein har re-put kisi ko evict karta hai (`evictions` 9 ki jagah 18). Aur doosra bug theek karne ke baad bhi hot-key test toh pass ho jaata hai, par `get_refreshes_recency` fail hi rehta hai, aur jo koi `LruCache` seedha use karta hai wo phansa rehta hai. Cause `LruCache.get` mein hai; fix wahin.
- **`>=` ko `>` karna.** Update wale bug pe AI `if len(self._entries) > self._capacity:` suggest kar sakta hai. Update test pass ho jaata hai, par ab cache `capacity + 1` entries tak badhta hai aur `full_cache_evicts_oldest_put` toot jaata hai (aur `get_refreshes_recency` bhi, kyunki ab wahan koi eviction hoti hi nahi). Isliye har fix ke baad **saare** tests.

<details class="disclosure"><summary>Solution walkthrough</summary>

**Cause 1: discarded return value.** Capacity 2 pe trace:

| Call | `_tick` | Dict mein `a.last_used` | Dict mein `b.last_used` |
|---|---|---|---|
| `put a` | 1 | 1 | - |
| `put b` | 2 | 1 | 2 |
| `get a` | 3 | **1** (naya `Entry` tick 3 ke saath bana aur phenk diya gaya) | 2 |
| `put c` | 4 | scan: sabse chhota 1 → `a` evict | 2 |

Fix: touched entry ko dict mein wapas rakho.

```python nocheck
self._hits += 1
touched = e.touched(self._next_tick())
self._entries[key] = touched       # Entry is frozen: touched() returns a new one, store it
return touched.value
```

`hot_key_stays_cached` bhi isi se theek: `/home` ka har hit ab use sabse recent banata hai, toh one-off pages evict hote hain, home nahi.

**Cause 2: evict before checking the key.** `put` pehle `len >= capacity` dekh ke evict karta tha, phir assignment. Agar key pehle se hai toh ye replace hai: size badhega hi nahi, kisi ko nikaalne ki zaroorat nahi.

```python nocheck
if key not in self._entries and len(self._entries) >= self._capacity:
    self._evict_least_recently_used()
self._entries[key] = Entry(value, self._next_tick())
```

Saare tests dobara chalao: ab 10 pass, 5 fail (Part 2 aur Part 3 wale). Zor se bolo: "Do symptoms ka ek cause tha: `Entry` frozen dataclass hai aur `get` `touched()` ka result phenk raha tha. Fix `LruCache.get` mein kiya, `LoadingCache` mein nahi, kyunki recency har `Cache` user ka contract hai. Doosra bug: `put` key check karne se pehle evict kar raha tha, toh replace pe bekaar eviction."

</details>

## Part 2: per-entry TTL

::: interview
"Kuch values thodi der hi valid hoti hain: OTP, session token, exchange rate. `put` mein `ttl` support karo. Expired entry miss ki tarah dikhni chahiye, padhte waqt hata do, aur listener ko `EXPIRED` batao. Background thread nahi chahiye."
:::

Tests: `ttl_entry_expires_at_deadline`, `expired_entry_counts_as_miss_and_is_removed`, `plain_put_clears_old_ttl`. Contract `Cache.put` ki docstring mein pehle se likha hai: entry `t` pe store hui toh `t + ttl` pe expire, aur `ttl=None` matlab kabhi nahi, replace pe bhi. Time `ManualClock` se aata hai; `LruCache` ke paas constructor se `self._clock` hai jo abhi kahin use nahi ho raha.

<details class="disclosure"><summary>Hint</summary>

`Entry` ko ek `expires_at: datetime | None = None` field chahiye. Boundary test padho: exactly `t + ttl` pe entry expired maani gayi hai. Stats test padho: expired read ek **miss** hai, hit nahi, aur eviction bhi nahi (evictions sirf `SIZE` ke liye). Aur `ttl` ke bina `put` ek purani TTL wali key pe? Deadline hat jaani chahiye.

</details>

### Good prompts to try

```text
Implement per-entry TTL in LruCache (Python 3.10, standard library only). Context:
- Entry is a frozen dataclass (value, last_used). LruCache has self._clock with a now() method that returns a
  timezone-aware datetime: use it, never datetime.now() or time.time().
- put(key, value, ttl=None): a ttl must be a positive timedelta (ValueError otherwise); the entry expires at now + ttl.
  put without a ttl stores an entry that never expires, also when it replaces an entry that had a ttl.
- get: an entry with now >= expires_at is removed, counted as a miss (not a hit, not an eviction)
  and reported to the listener with RemovalCause.EXPIRED.
- self._lock is a threading.Lock (not reentrant): do not call another public method while holding it.
Show the new Entry and the changed LruCache methods only.
```

```text
Here is my get() and the test ttl_entry_expires_at_deadline. The entry is stored at 10:00 with a 10 minute ttl.
Walk through get() with the clock at 10:09:59 and at 10:10:00: which branch runs, and what happens to
hits, misses and the listener? Do not change the code.
```

### Where the AI tends to be almost right

- **`>` boundary.** `now > self.expires_at` likhega; exactly 10:10:00 pe entry abhi bhi hit deti hai aur `ttl_entry_expires_at_deadline` fail. Rule "`now >= expires_at`" hai. (Mixed-operations test bhi pakadta hai: `d` expire hone ki jagah baad mein `SIZE` se evict hota hai.)
- **Lock ke andar `self.invalidate(key)`.** Expired entry hataane ke liye AI "existing method reuse karo" bolke `get` ke andar `self.invalidate(key)` bulaayega. `invalidate` bhi `with self._lock:` leta hai, aur `threading.Lock` reentrant nahi: thread khud ka lock dobara maangta hai aur **hamesha ke liye ruk jaata hai**. Koi error nahi, koi traceback nahi, test runner bas atak jaata hai. Upar se listener ko `EXPLICIT` milta, `EXPIRED` nahi. Fix: lock ke andar private helper ya seedha `del self._entries[key]`. (`threading.RLock` se hang chala jaata hai, par galat cause wahi rehta hai.)
- **Naive `datetime.now()`.** Clock aware `datetime` deta hai (UTC). AI `expires_at = datetime.now() + ttl` likhe toh compare pe `TypeError: can't compare offset-naive and offset-aware datetimes`. Aur agar wo `datetime.now(timezone.utc)` likhe toh error nahi aata, par test ka `ManualClock` ignore ho jaata hai: "10:09:59" aur "10:10:00" dono real time pe same jawab denge. Time hamesha `self._clock.now()` se.
- **Stats aur replace path.** `self._hits += 1` expiry check se pehle reh gaya, ya expiry pe `self._evictions += 1`: `expired_entry_counts_as_miss_and_is_removed` `CacheStats(1, 1, 0)` maangta hai, dono pakde jaate hain. Aur `ttl=None` pe purani entry ka `expires_at` copy kar liya ("value badli, deadline wahi"): `plain_put_clears_old_ttl` fail.

<details class="disclosure"><summary>Solution walkthrough</summary>

Part 1 ke baad wale structure (tick + scan) pe hi feature jodo; Part 3 ka rewrite alag kadam hai.

```python nocheck
@dataclass(frozen=True, slots=True)
class Entry(Generic[V]):
    value: V
    last_used: int
    expires_at: datetime | None = None      # None: never expires

    def touched(self, tick: int) -> Entry[V]:
        return replace(self, last_used=tick)

    def is_expired(self, now: datetime) -> bool:
        return self.expires_at is not None and now >= self.expires_at   # inclusive: t + ttl is expired
```

```python nocheck
def get(self, key: K) -> V | None:
    _require_not_none(key, "key")
    with self._lock:
        e = self._entries.get(key)
        if e is None:
            self._misses += 1
            return None
        if e.is_expired(self._clock.now()):     # lazy expiry: removed when someone reads it
            del self._entries[key]              # not self.invalidate(): the lock is not reentrant
            self._misses += 1
            self._listener(key, e.value, RemovalCause.EXPIRED)
            return None
        self._hits += 1
        touched = e.touched(self._next_tick())
        self._entries[key] = touched
        return touched.value

def put(self, key: K, value: V, ttl: timedelta | None = None) -> None:
    _require_not_none(key, "key")
    _require_not_none(value, "value")
    if ttl is not None and ttl <= timedelta(0):
        raise ValueError(f"ttl must be positive, was {ttl}")
    with self._lock:
        expires_at = None if ttl is None else self._clock.now() + ttl   # no ttl: no deadline, also on replace
        if key not in self._entries and len(self._entries) >= self._capacity:
            self._evict_least_recently_used()
        self._entries[key] = Entry(value, self._next_tick(), expires_at)
```

Ab 14 pass, sirf `eviction_examines_constant_entries` fail. Zor se bolo trade-off: "Expiry lazy hai, koi background thread nahi. Iska matlab ek expired entry jise kisi ne padha nahi, wo slot gheru rakhti hai aur `len()` mein ginti hai (`Cache.__len__` ki docstring yahi kehti hai), aur full cache mein wo `SIZE` cause ke saath bhi evict ho sakti hai. Production mein writes pe ek chhota cleanup ya timer wheel jodte."

</details>

## Part 3: eviction ko O(1) banao

::: interview
"Production mein capacity 50,000 hai, cache hamesha full rehta hai, aur har `put` dheema hai. Eviction constant kaam kare. Koi aur test nahi tootna chahiye."
:::

Test `eviction_examines_constant_entries` capacity 1,000 ka cache bharta hai, phir 1,000 naye keys daalta hai, yaani 1,000 evictions. `Metrics` gin raha hai ki victim chunne ke liye kitni entries dekhi gayi: abhi 1,000,000 (`min()` ka `key` function har entry pe chalta hai), target 2,000 ya kam. `lru_order_survives_mixed_operations` put, get, replace, invalidate, expiry aur eviction ko mila ke chalata hai aur listener ka poora log check karta hai: naye structure ka asli safety net yahi hai.

<details class="disclosure"><summary>Hint</summary>

"Sabse purana kaun hai?" har baar **dhoondhna** nahi, **maintain** karna hai. Python ki standard library mein ek ordered mapping hai jisme kisi bhi key ko O(1) mein end pe khiskaa sakte ho aur pehla item O(1) mein nikaal sakte ho: `collections.OrderedDict`. Uske do methods ki docs padho: `move_to_end(key, last=True)` aur `popitem(last=True)`. Default values pe dhyaan do.

</details>

### Good prompts to try

```text
LruCache._evict_least_recently_used scans every entry for the smallest tick: O(n) per put into a full cache.
Replace the tick scheme with a collections.OrderedDict kept in recency order, least recent first.
Keep per-entry expires_at, the stats, the RemovalCause values passed to the listener, and
self._metrics.record_examined() called once per eviction. Show the changed LruCache methods only.
```

```text
List every code path in LruCache that adds, removes or re-orders an entry: put of a new key, put of an existing key,
get hit, get of an expired entry, invalidate, eviction. For each, say what must happen to the OrderedDict's order.
```

### Where the AI tends to be almost right

- **"Dicts are ordered since 3.7."** AI bolega "plain `dict` hi kaafi hai, pehli key `next(iter(d))` evict karo". Dict **insertion order** yaad rakhta hai, use order nahi: `get` order nahi badalta, aur existing key pe assignment bhi position nahi badalta. Ye **FIFO** cache hai, LRU nahi. Metrics test pass, par `get_refreshes_recency` aur `hot_key_stays_cached` phir se fail: Part 1 ka regression (Java wale `new LinkedHashMap<>()` ka exact jodidaar).
- **`popitem()` ka default.** `OrderedDict.popitem()` bina argument ke `last=True` hai: **sabse naya** item nikalta hai, yaani MRU eviction. Ek saath paanch tests girte hain, `full_cache_evicts_oldest_put` samet. LRU ke liye `popitem(last=False)`.
- **Replace path pe `move_to_end` bhool jaana.** `self._entries[key] = Entry(...)` existing key pe value badal deta hai par **position wahi rehti hai**. `get` mein `move_to_end` laga diya, `put` ke replace path mein nahi: 14 tests pass, sirf `lru_order_survives_mixed_operations` fail (log mein `a SIZE` ki jagah `b SIZE`). Isi liye ye test hai.
- **`@functools.lru_cache` suggest karna.** Wo function ke results cache karta hai, process-wide, bina per-entry TTL, bina removal listener, bina `invalidate(key)` (sirf `cache_clear()`), aur stats sirf `cache_info()` mein. Public API toot jaata hai. Interview mein bolo ki jaante ho, phir bolo kyun yahan fit nahi.
- **`record_examined()` hata dena** "kyunki ab scan hi nahi hai". Contract "at most 2 per eviction" hai, zero nahi; metric ka matlab badalna API badalna hai.

<details class="disclosure"><summary>Solution walkthrough</summary>

Tick ab chahiye hi nahi: `OrderedDict` ka order hi recency hai. `Entry` mein sirf value aur deadline bachti hai:

```python nocheck
@dataclass(frozen=True, slots=True)
class Entry(Generic[V]):
    value: V
    expires_at: datetime | None = None

    def is_expired(self, now: datetime) -> bool:
        return self.expires_at is not None and now >= self.expires_at
```

`LruCache` mein `self._entries: OrderedDict[K, Entry[V]] = OrderedDict()` (least recent first), aur teen jagah order sambhalna hai:

```python nocheck
# get, on a hit (the expired branch is unchanged from Part 2):
self._hits += 1
self._entries.move_to_end(key)          # the end is the most recent
return e.value

# put, inside the lock:
expires_at = None if ttl is None else self._clock.now() + ttl
if key in self._entries:                # a replace: no eviction, the old deadline goes away
    self._entries[key] = Entry(value, expires_at)
    self._entries.move_to_end(key)      # assigning an existing key keeps its old position
    return
if len(self._entries) >= self._capacity:
    self._evict_least_recently_used()
self._entries[key] = Entry(value, expires_at)

def _evict_least_recently_used(self) -> None:
    # Caller holds the lock. O(1): the least recent key is the first one.
    self._metrics.record_examined()
    key, victim = self._entries.popitem(last=False)
    self._evictions += 1
    self._listener(key, victim.value, RemovalCause.SIZE)
```

`invalidate` (`pop(key, None)`) aur expiry (`del`) ko order ki fikar nahi: key hat gayi toh order se bhi hat gayi. Ab saare 15 tests pass.

**Agar interviewer bole "OrderedDict mat use karo":** dict + doubly linked list with sentinels, Java solution jaisa. Chhota version:

```python nocheck
class _Node:
    __slots__ = ("key", "value", "expires_at", "prev", "next")
    ...

# in __init__: self._index = {}; self._head, self._tail = _Node(...), _Node(...)
#              self._head.next = self._tail; self._tail.prev = self._head

def _evict_least_recently_used(self) -> None:
    victim = self._tail.prev                # O(1): the least recent node sits next to the tail
    self._metrics.record_examined()
    self._remove(victim)
    self._evictions += 1
    self._listener(victim.key, victim.value, RemovalCause.SIZE)

def _remove(self, n: _Node) -> None:        # the one way out: eviction, invalidate and expiry all use it
    del self._index[n.key]
    self._unlink(n)

def _move_to_front(self, n: _Node) -> None:
    self._unlink(n)
    self._link_first(n)

def _link_first(self, n: _Node) -> None:
    n.prev = self._head
    n.next = self._head.next
    self._head.next.prev = n
    self._head.next = n

def _unlink(self, n: _Node) -> None:
    n.prev.next = n.next
    n.next.prev = n.prev
    n.prev = n.next = None
```

Yahan bhi "ghost node" ka jaal hai: `invalidate` ne sirf `self._index` se hataya, list se unlink nahi kiya. Python mein `_remove` ka `del self._index[n.key]` us ghost pe `KeyError: 'c'` deta hai: zor se fail, achha hai. Par agar AI ne `self._index.pop(n.key, None)` likha ho ("safe" lagta hai), toh Java jaisa chupchaap galat log milta hai: `['c EXPLICIT', 'c SIZE', ...]`, ek hi key do baar hati, aur asli LRU entry bach gayi. `lru_order_survives_mixed_operations` dono pakadta hai.

Zor se bolo: "`OrderedDict` andar se yahi hai: hash table plus doubly linked list, isliye `move_to_end` aur `popitem` O(1). Asli risk order ko har path pe sync rakhna hai: hit, replace, aur eviction ki direction. Mixed-operations test ye pakadta hai."

Agla step jo bol sakte ho: poora cache ek lock pe hai, aur `LoadingCache` ka ek lock **saare** loads ko line mein khada karta hai: ek slow loader har key ko rok dega. Python mein per-key in-flight `concurrent.futures.Future` (ek dict of futures, chhota lock sirf dict ke liye) se same key ke callers ek load ka wait karte hain, alag keys parallel load hoti hain. Listener bhi abhi lock ke andar chalta hai; use lock ke bahar le jaana agla sudhaar hai. Aur default CPython build mein GIL ki wajah se CPU-bound loaders threads se parallel nahi chalte; I/O-bound loaders (network, DB) ke liye threads theek hain.

</details>

## What the interviewer grades here

| Kya dekhte hain | Strong signal | Weak signal |
|---|---|---|
| Orientation | Tests pehle chalaye, failure types alag kiye, `__init__.py` aur `api.py` se map banaya | Seedha AI se "fix all tests" |
| Root cause | `touched()` ka discarded result pakda, fix `LruCache.get` mein | `LoadingCache` mein re-put, ya `frozen=True` hata diya bina bataye |
| AI use | Tick trace maanga, verdict nahi; diff line by line padha | AI ka "get already refreshes recency" maan liya |
| Verification | Har part ke baad saare tests; boundary, stats aur hang pe dhyaan | Sirf target test chalaya, `>` wala regression miss |
| Python sense | `move_to_end` + `popitem(last=False)`, non-reentrant lock, aware `datetime` | Plain dict FIFO, `popitem()` default, lock ke andar public method |
| Communication | Lazy expiry, single lock aur GIL ke trade-offs bole | Chup-chaap typing |

## Quick recap

- Library repo mein app `main` nahi hota: public API (`cache/__init__.py`, `Cache` ABC) hi entry point aur contract hai.
- Part 1: frozen dataclass immutable hai; `e.touched(...)` (andar `dataclasses.replace`) ka result phenka gaya toh recency kabhi update nahi hui. Ek cause, do symptoms. Fix `LruCache` mein, wrapper mein nahi.
- Replace kabhi evict nahi karta: pehle `key not in self._entries` dekho, phir capacity.
- Part 2: `expires_at` None = never; expired = `now >= expires_at`; expired read = miss, eviction nahi; `ttl` ke bina put deadline hata deta hai; time injected clock se, aware `datetime`. Lock ke andar `self.invalidate()` mat bulao: `threading.Lock` reentrant nahi, hang.
- Part 3: `OrderedDict` with `move_to_end(key)` on hit **and** replace, `popitem(last=False)` for eviction. Plain dict = insertion order = FIFO. `popitem()` default = newest.
- AI ka "almost right": method name pe bharosa, frozen field pe assignment, symptom fix in `LoadingCache`, `>` boundary, re-entrant lock call, naive `datetime`, `popitem()` default, `functools.lru_cache`.

::: card
@q `get` mein `e.touched(self._next_tick())` likha hai, phir bhi padhi hui key pehle evict kyun ho rahi thi?
@a `Entry` `@dataclass(frozen=True)` hai. `touched()` `dataclasses.replace` se naya `Entry` lautata hai aur wo kahin store nahi hua; dict mein purana tick hi raha. Fix: `self._entries[key] = e.touched(...)`. Ye ignored-return-value family hai, jaise akela `s.strip()` ya `dt.replace(hour=0)`.
:::

::: card
@q Frozen dataclass ke field pe seedha assign kyun nahi kar sakte, aur `frozen=True` hata dena theek fix hai?
@a Frozen dataclass ka `__setattr__` `FrozenInstanceError` deta hai. `frozen=True` hatana design decision badalna hai (immutability, hashability), bug fix nahi. Pehle chhota fix (naya object store karo), aur structure badalna ho toh interviewer ko bolke.
:::

::: card
@q Full cache mein existing key ka `put` kya karna chahiye?
@a Sirf replace aur entry ko most recent banao; kisi ko evict nahi. Size badhta hi nahi. Isliye pehle `key not in self._entries` dekho, phir capacity check.
:::

::: card
@q Per-entry TTL mein "expired" ki condition kya hai, aur expired read stats mein kaise ginta hai?
@a `expires_at is not None and now >= expires_at`, yaani `now >= t + ttl`. Expired read ek miss hai: entry hatao, `misses += 1`, listener ko `EXPIRED`. Na hit, na eviction. `now` hamesha injected clock se, aware `datetime`.
:::

::: card
@q `get` ke andar `with self._lock:` pakde hue `self.invalidate(key)` bulaaya toh kya hoga?
@a `threading.Lock` reentrant nahi hai, toh thread apna hi lock dobara maang ke hamesha ke liye ruk jaata hai: deadlock, koi error nahi. Upar se cause `EXPLICIT` jaata, `EXPIRED` nahi. Lock ke andar private helpers ya seedha `del`. `RLock` hang hata deta hai par design smell wahi rehta hai.
:::

::: card
@q Python mein O(1) LRU sabse seedha kaise, aur kaunse do defaults dhoka dete hain?
@a `collections.OrderedDict`: hit aur replace pe `move_to_end(key)`, eviction pe `popitem(last=False)`. Dhoke: `popitem()` ka default `last=True` sabse naya nikalta hai (MRU), aur existing key pe assignment position nahi badalta, isliye replace pe bhi `move_to_end` chahiye.
:::

::: card
@q "Python dicts ordered hain, plain dict se LRU bana lo" mein kya galat hai?
@a Dict insertion order rakhta hai, access order nahi. `get` aur existing key ka re-assign order nahi badalte, toh `next(iter(d))` evict karna FIFO deta hai, LRU nahi. Java ke default `LinkedHashMap` wali hi galti.
:::

::: card
@q `@functools.lru_cache` is library ki jagah kyun nahi chalega?
@a Wo function call results cache karta hai: per-entry TTL nahi, removal listener nahi, `invalidate(key)` nahi (sirf `cache_clear()`), stats sirf `cache_info()`. Hamari public API (`Cache`, `LoadingCache`) toot jaati. Memoization ke liye badhiya, library ke liye nahi.
:::

::: quiz
@q Starter mein capacity 2: `put a`, `put b`, `get a`, `put c`. Kaun evict hota hai aur kyun?
@options
- `b`, kyunki `a` abhi padha gaya
- `c`, kyunki naya entry sabse chhota tick leta hai
- `a`, kyunki `get` ne `replace()` se naya `Entry` banaya par dict mein store nahi kiya, toh `a` ka tick 1 hi raha
- Koi nahi, capacity check `>` hai
@answer 3
@explain Frozen dataclass ka `touched()` naya copy lautata hai; result discard hua. Scan ko `a` ka tick 1 dikhta hai jo `b` ke 2 se chhota hai, toh `a` evict. Sahi LRU mein `b` jaana chahiye tha.
:::

::: quiz
@q Part 1 ke liye AI ne `get` mein `e.last_used = self._next_tick()` likh diya. Tests chalane pe kya dikhega?
@options
- Har `get` hit pe `FrozenInstanceError`, toh pehle se pass hone wale tests bhi fail
- `get_refreshes_recency` pass, baaki sab waise hi
- Kuch nahi badlega, assignment chupchaap ignore hota hai
- Sirf concurrency test fail, race condition ki wajah se
@answer 1
@explain `frozen=True` dataclass pe field assignment `dataclasses.FrozenInstanceError` deta hai. Ye har hit pe hota hai, isliye basics wale tests bhi girte hain; worker threads apne traceback alag print karte hain.
:::

::: quiz
@q Part 2 mein expired entry hataane ke liye `get` ke andar (lock pakde hue) `self.invalidate(key)` bulaaya. `self._lock` ek `threading.Lock` hai. Kya hoga?
@options
- Sab tests pass, kyunki GIL ek hi thread chalaata hai
- `RuntimeError: cannot acquire lock`
- Test pass, sirf listener cause galat
- Program hamesha ke liye atak jaata hai: same thread non-reentrant lock dobara maangta hai
@answer 4
@explain `threading.Lock` reentrant nahi hai aur dobara acquire pe error nahi deta, bas block karta hai. GIL is se nahi bachata. Upar se listener ko `EXPLICIT` milta, `EXPIRED` nahi.
:::

::: quiz
@q Entry 10:00 pe 10 minute TTL ke saath store hui. 10:10:00 pe `get` hua. Spec ke hisaab se kya hona chahiye?
@options
- Hit, kyunki 10:10:00 deadline ke baad nahi hai
- Miss: entry hatao, `misses += 1`, listener ko `EXPIRED`
- Miss, aur `evictions` bhi badhe
- Hit, aur entry ka deadline 10 minute aage badh jaaye
@answer 2
@explain `now >= t + ttl` true hai. Expiry eviction nahi hai (evictions sirf `SIZE` ke liye), aur TTL read pe extend nahi hota.
:::

::: quiz
@q Part 3 mein `OrderedDict` lagaya: `get` mein `move_to_end(key)`, eviction `popitem(last=False)`, par `put` ka replace path sirf `self._entries[key] = Entry(...)` karta hai. Kya hoga?
@options
- 14 pass; `lru_order_survives_mixed_operations` fail, kyunki replace hui key apni purani jagah pe rehti hai aur galat key evict hoti hai
- Saare 15 pass, kyunki assignment key ko end pe le jaata hai
- `KeyError` replace pe
- `eviction_examines_constant_entries` fail
@answer 1
@explain Existing key pe assignment `OrderedDict` mein position nahi badalta. Test mein `b` replace hone ke baad bhi sabse purana rehta hai, toh `a SIZE` ki jagah `b SIZE` log hota hai.
:::

::: quiz
@q Saare tests pass hone ke baad bhi is library mein sabse bada production risk kaunsa bachta hai?
@options
- `OrderedDict` ka iteration order
- `CacheStats` frozen hai
- `LoadingCache` ka ek lock: ek slow loader saare keys ke loads rok deta hai; aur listener lock ke andar chalta hai
- `slots=True` memory waste karta hai
@answer 3
@explain Correctness ke liye single lock theek hai, throughput ke liye nahi. Agla step: per-key in-flight futures (same key ek load ka wait kare, alag keys parallel), aur listener ko lock ke bahar chalana.
:::
