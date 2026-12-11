# Practice repo: LRU Cache Library

Ek chhoti reusable cache **library**: `Cache<K, V>` interface, ek `LruCache` jo `capacity` se zyada entries nahi rakhta aur full hone pe **least recently used** entry nikaal deta hai, hit/miss/eviction ke counters, ek `RemovalListener` jo batata hai entry kyun gayi (`SIZE`, `EXPIRED`, `EXPLICIT`), aur ek `LoadingCache` wrapper jo miss pe loader function bulaata hai. Repo mein 10 Java files aur ek plain-JDK `TestMain` hai. Abhi 7 tests pass aur 8 fail ho rahe hain. Teen parts: do bugs, ek feature (per-entry TTL), ek optimisation (O(1) eviction).

Ye machine-coding wala LRU cache nahi hai jo tum khud zero se likhte ho ([lld-m09](#/topic/lld-m09) mein wo hai). Yahan code **kisi aur ne likha hai**, chal raha hai, aur thoda galat hai: kaam hai padhna, sahi jagah fix karna, aur AI ke "almost right" jawab pakadna.

Upar se **starter** download karo, IntelliJ mein AI assistant ke saath kholo, aur 60 minute ka timer lagao. Round ka format [ai-01](#/topic/ai-01) mein, naya code padhne ka tareeka [ai-02](#/topic/ai-02) mein, AI se kaam lene ka tareeka [ai-03](#/topic/ai-03) mein, aur debugging method [ai-04](#/topic/ai-04) mein hai.

| Minute | Kya karna hai |
|---|---|
| 0–8 | Tests chalao, public API aur repo ka map banao, interviewer ko bolo |
| 8–25 | Part 1: do bugs, teen failing tests |
| 25–40 | Part 2: per-entry TTL |
| 40–55 | Part 3: eviction ko O(1) |
| 55–60 | Kya kiya, kya risk hai, aage kya karte |

## Setup aur pehle 8 minute

1. Zip kholo, IntelliJ mein **Open** → folder, `src` pe right-click → **Mark Directory as** → **Sources Root**. `TestMain` run karo. Terminal se:

   ```text
   javac -d out $(find src -name "*.java") && java -cp out cache.TestMain
   ```

2. Output padho, abhi code nahi. Failures ke **types** alag karo:
   - `AssertionError` with wrong removals: `get_refreshes_recency` ("expected [b SIZE] but was [a SIZE]") aur `update_existing_key_does_not_evict` ("expected [] but was [a SIZE]"). Galat entry evict ho rahi hai.
   - `AssertionError` with a count: `hot_key_stays_cached` ("loads of /home: expected 1 but was 5") aur `eviction_examines_constant_entries` ("examined 1000000 entries").
   - `UnsupportedOperationException: TODO (Part 2)`: chaar tests. Dhyaan do, `lru_order_survives_mixed_operations` bhi isi mein hai, kyunki wo TTL use karta hai. Matlab Part 3 ka safety-net test Part 2 ke baad hi chalega.
3. Ye library hai, iska `main` nahi hai. **Public API hi entry point hai** ([ai-02](#/topic/ai-02)): `Cache` interface ke methods padho, wahi contract hai. Phir map, ek-ek line mein, zor se bolo:
   - `cache/`: `Cache` (API), `CacheStats` (record: hits, misses, evictions), `RemovalCause` + `RemovalListener`, `LoadingCache` (miss pe load, ek lock).
   - `cache/lru/`: `LruCache` (asli logic, har public method `synchronized`) aur `Entry` (ek stored value aur uska `lastUsed` tick).
   - `cache/support/`: `MutableClock` (test time), `Metrics` (eviction ne victim chunne ke liye kitni entries dekhi).
   - `TestMain`: test groups ke comments hi task ke parts batate hain.
4. Core invariant dhoondo aur bolo: **har "use" (naya put, replace, ya hit) entry ko sabse recent banata hai; full cache mein sirf naya key kisi ko evict karta hai; size kabhi capacity se upar nahi jaata.** `LruCache` ye recency kaise yaad rakhta hai? Ek `tick` counter: har use pe `++tick`, aur eviction sabse chhota `lastUsed` dhoondhta hai. Ye ek line teeno parts mein kaam aayegi.

::: tip
"`Entry` class hai ya record?" ye sawaal map banate waqt hi poochh lo. Record immutable hota hai: uske "setter jaise" methods naya object lautate hain. Is repo mein ye detail Part 1 ka aadha jawab hai.
:::

## Part 1: failing tests pass karao

::: interview
"Teen tests fail ho rahe hain: `get_refreshes_recency`, `hot_key_stays_cached`, `update_existing_key_does_not_evict`. Users bhi bol rahe hain ki home page jaisi hot keys baar-baar load ho rahi hain. Theek karo. Public API mat badalna."
:::

Teen tests, par causes do hain. `hot_key_stays_cached` `LoadingCache` ke through wahi bimaari dikhata hai jo `get_refreshes_recency` seedhe `LruCache` pe: jo key abhi-abhi padhi gayi, wahi pehle evict ho rahi hai. Update wala test alag cause hai.

<details class="disclosure"><summary>Hint</summary>

`get` mein jo line recency update karti hai, use dhyaan se padho: wo kya **lautati** hai, aur us return value ka kya hota hai? `Entry` record hai. Doosre bug ke liye: `put` mein capacity check aur "key pehle se hai?" wala sawaal, kaun pehle aata hai?

</details>

### Good prompts to try

```text
Failing test and output:
  FAIL get_refreshes_recency: AssertionError: removals: expected [b SIZE] but was [a SIZE]
Capacity 2: put a, put b, get a, put c. Below are LruCache.get, LruCache.put,
LruCache.evictLeastRecentlyUsed and the Entry record.
Trace the lastUsed tick stored in the map for "a" and "b" after each call. Do not propose a fix yet.
```

```text
In LruCache.put, when the cache is full and the key is already present, what happens step by step?
Which entry gets evicted for: capacity 3, put a, put b, put c, put c again?
Answer in 3-4 lines, no code.
```

### Where the AI tends to be almost right

- **Method ke naam pe bharosa.** AI `get` padhke confidently bolega "recency already update ho rahi hai, dekho `e.touched(++tick)`". Par `Entry` record hai; `touched` ek **naya** `Entry` lautata hai aur wo kahin store nahi hota. Map mein purana tick hi pada rehta hai. Ye "ignored return value" family hai: `s.trim();`, `amount.add(fee);`, `date.plusDays(1);`. AI se trace maango (upar wala pehla prompt), verdict nahi.
- **Symptom fix `LoadingCache` mein.** `hot_key_stays_cached` dekh ke AI `LoadingCache.get` mein hit pe `cache.put(key, value)` dobara karwa dega, taaki key "refresh" ho jaaye. Hot-key test pass, par `get_refreshes_recency` abhi bhi fail, aur jo koi `LruCache` seedha use karta hai wo abhi bhi phansa hai. Cause `LruCache.get` mein hai; fix wahin.
- **`>=` ko `>` karna.** Update wale bug pe AI `if (entries.size() > capacity)` suggest kar sakta hai. Update test pass ho jaata hai, par ab cache `capacity + 1` entries tak badhta hai aur `full_cache_evicts_oldest_put` toot jaata hai. Isliye har fix ke baad **saare** tests.
- **Bada refactor.** AI `Entry` ko mutable class with `setLastUsed` banane ko bolega. Chalega, par Part 1 ke liye ek line kaafi hai (`entries.put(key, e.touched(++tick))`); structure Part 3 mein waise bhi badlega. Abhi chhota, review karne layak diff.

<details class="disclosure"><summary>Solution walkthrough</summary>

**Cause 1: discarded return value.** Capacity 2 pe trace:

| Call | `tick` | Map mein `a.lastUsed` | Map mein `b.lastUsed` |
|---|---|---|---|
| `put a` | 1 | 1 | - |
| `put b` | 2 | 1 | 2 |
| `get a` | 3 | **1** (naya Entry tick 3 ke saath bana aur phenk diya gaya) | 2 |
| `put c` | 4 | scan: sabse chhota 1 → `a` evict | 2 |

Fix: touched entry ko map mein wapas rakho.

```java nocheck
hits++;
Entry<V> touched = e.touched(++tick);
entries.put(key, touched);            // Entry is a record: touched() returns a new one, store it
return Optional.of(touched.value());
```

`hot_key_stays_cached` bhi isi se theek: `/home` ka har hit ab use sabse recent banata hai, toh one-off pages evict hote hain, home nahi.

**Cause 2: evict before checking the key.** `put` pehle `size >= capacity` dekh ke evict karta tha, phir `entries.put`. Agar key pehle se hai toh ye replace hai: size badhega hi nahi, kisi ko nikaalne ki zaroorat nahi.

```java nocheck
if (!entries.containsKey(key) && entries.size() >= capacity) evictLeastRecentlyUsed();
entries.put(key, new Entry<>(value, ++tick));
```

Saare tests dobara chalao: ab 10 pass, 5 fail (Part 2 aur Part 3 wale). Zor se bolo: "Do symptoms ka ek cause tha: `Entry` record hai aur `get` `touched()` ka result phenk raha tha. Fix `LruCache.get` mein kiya, `LoadingCache` mein nahi, kyunki recency har `Cache` user ka contract hai. Doosra bug: `put` key check karne se pehle evict kar raha tha, toh replace pe bekaar eviction."

</details>

## Part 2: per-entry TTL

::: interview
"Kuch values thodi der hi valid hoti hain: OTP, session token, exchange rate. `put(key, value, ttl)` implement karo. Expired entry miss ki tarah dikhni chahiye, padhte waqt hata do, aur listener ko `EXPIRED` batao. Background thread nahi chahiye."
:::

Tests: `ttl_entry_expires_at_deadline`, `expired_entry_counts_as_miss_and_is_removed`, `plain_put_clears_old_ttl`. Contract `Cache` interface ke javadoc mein pehle se likha hai: entry `t` pe store hui toh `t + ttl` pe expire. Time `MutableClock` se aata hai; `LruCache` ke paas constructor se `Clock clock` field hai jo abhi kahin use nahi ho raha.

<details class="disclosure"><summary>Hint</summary>

`Entry` ko ek `Instant expiresAt` chahiye, `null` matlab "kabhi expire nahi". Boundary test padho: exactly `t + ttl` pe entry expired maani gayi hai. Stats test padho: expired read ek **miss** hai, hit nahi, aur eviction bhi nahi (evictions sirf `SIZE` ke liye). Aur plain `put` ek purani TTL wali key pe? Deadline hat jaani chahiye.

</details>

### Good prompts to try

```text
Implement per-entry TTL in LruCache (Java 21, no new dependencies). Context:
- Entry is a record (value, lastUsed). LruCache has a Clock clock field: use clock.instant(), never Instant.now().
- put(key, value, ttl): ttl must be positive (IllegalArgumentException otherwise); the entry expires at now + ttl.
  put(key, value) stores an entry that never expires, also when it replaces an entry that had a ttl.
- get: an entry with now >= expiresAt is removed, counted as a miss (not a hit, not an eviction)
  and reported to the listener as RemovalCause.EXPIRED.
Show the new Entry record and the changed LruCache methods only.
```

```text
Here is my get() and the test ttl_entry_expires_at_deadline. The entry is stored at 10:00 with a 10 minute ttl.
Walk through get() with the clock at 10:09:59 and at 10:10:00: which branch runs, and what happens to
hits, misses and the listener? Do not change the code.
```

### Where the AI tends to be almost right

- **`isAfter` boundary.** `now.isAfter(expiresAt)` likhega; exactly 10:10:00 pe entry abhi bhi hit deti hai aur `ttl_entry_expires_at_deadline` fail. Rule "`now >= expiresAt`" hai, yaani `!now.isBefore(expiresAt)`.
- **Stats ka order.** `hits++` expiry check se **pehle** rakh dega (purani line jahan thi wahin), toh expired read hit bhi ginta hai aur miss bhi. Ya expiry pe `evictions++` kar dega. `expired_entry_counts_as_miss_and_is_removed` `CacheStats(1, 1, 0)` maangta hai, dono pakde jaate hain.
- **Replace path pe purana deadline.** `put(key, value)` ke liye AI existing entry copy karke sirf value badlega (`new Entry<>(value, ++tick, old.expiresAt())`). Value nayi, deadline purani: `plain_put_clears_old_ttl` fail. Plain put ka matlab "never expires" hai.
- **`Instant.now()`** ya `System.currentTimeMillis()`. Test ka clock sirf `advance()` se chalta hai; real clock pe "10:09:59" aur "10:10:00" dono same jawab denge, aur test kabhi deterministic nahi rahega.

<details class="disclosure"><summary>Solution walkthrough</summary>

Part 1 ke baad wale structure (tick + scan) pe hi feature jodo; Part 3 ka rewrite alag kadam hai.

```java nocheck
/** One cached value, the tick it was last used, and an optional deadline (null: never expires). */
record Entry<V>(V value, long lastUsed, Instant expiresAt) {
    Entry<V> touched(long tick) {
        return new Entry<>(value, tick, expiresAt);
    }

    boolean isExpired(Instant now) {
        return expiresAt != null && !now.isBefore(expiresAt);     // expired from t + ttl on, inclusive
    }
}
```

```java nocheck
@Override
public synchronized Optional<V> get(K key) {
    Objects.requireNonNull(key, "key");
    Entry<V> e = entries.get(key);
    if (e == null) {
        misses++;
        return Optional.empty();
    }
    if (e.isExpired(clock.instant())) {                 // lazy expiry: removed when someone reads it
        entries.remove(key);
        misses++;
        listener.onRemoval(key, e.value(), RemovalCause.EXPIRED);
        return Optional.empty();
    }
    hits++;
    Entry<V> touched = e.touched(++tick);
    entries.put(key, touched);
    return Optional.of(touched.value());
}

@Override
public synchronized void put(K key, V value) {
    store(key, value, null);                            // plain put: no deadline, also on replace
}

@Override
public synchronized void put(K key, V value, Duration ttl) {
    Objects.requireNonNull(ttl, "ttl");
    if (ttl.isZero() || ttl.isNegative()) throw new IllegalArgumentException("ttl must be positive, was " + ttl);
    store(key, value, clock.instant().plus(ttl));
}

private void store(K key, V value, Instant expiresAt) {
    Objects.requireNonNull(key, "key");
    Objects.requireNonNull(value, "value");
    if (!entries.containsKey(key) && entries.size() >= capacity) evictLeastRecentlyUsed();
    entries.put(key, new Entry<>(value, ++tick, expiresAt));
}
```

Ab 14 pass, sirf `eviction_examines_constant_entries` fail. Zor se bolo trade-off: "Expiry lazy hai, koi background thread nahi. Iska matlab ek expired entry jise kisi ne padha nahi, wo slot gheru rakhti hai aur `size()` mein ginti hai (`Cache.size()` ka javadoc yahi kehta hai), aur full cache mein wo `SIZE` cause ke saath bhi evict ho sakti hai. Production mein writes pe ek chhota cleanup ya timer wheel jodte."

</details>

## Part 3: eviction ko O(1) banao

::: interview
"Production mein capacity 50,000 hai, cache hamesha full rehta hai, aur har `put` dheema hai. Eviction constant kaam kare. Koi aur test nahi tootna chahiye."
:::

Test `eviction_examines_constant_entries` capacity 1,000 ka cache bharta hai, phir 1,000 naye keys daalta hai, yaani 1,000 evictions. `Metrics` gin raha hai ki victim chunne ke liye kitni entries dekhi gayi: abhi 1,000,000, target 2,000 ya kam. `lru_order_survives_mixed_operations` put, get, replace, invalidate, expiry aur eviction ko mila ke chalata hai aur listener ka poora log check karta hai: naye structure ka asli safety net yahi hai.

<details class="disclosure"><summary>Hint</summary>

"Sabse purana kaun hai?" har baar **dhoondhna** nahi, **maintain** karna hai. Ek list jo recency order mein ho, jisme kisi bhi node ko O(1) mein beech se nikaal ke aage laga sako: doubly linked list. Key se node tak O(1) mein: `HashMap<K, Node>`. Ya JDK ka `LinkedHashMap`, par uske constructor ka teesra argument dhyaan se padho.

</details>

### Good prompts to try

```text
LruCache.evictLeastRecentlyUsed scans every entry for the smallest tick: O(n) per put into a full cache.
Replace the tick scheme with a HashMap<K, Node> plus a doubly linked list with head/tail sentinels
(most recent next to head). Keep per-entry expiresAt, the stats, the RemovalListener causes,
and metrics.recordExamined() called once per eviction. Show the Node class and the changed LruCache methods only.
```

```text
List every code path in LruCache that adds, removes or re-orders an entry: put of a new key, put of an existing key,
get hit, get of an expired entry, invalidate, eviction. For each, say what must happen to the map AND to the list.
```

### Where the AI tends to be almost right

- **`new LinkedHashMap<>()` = insertion order.** AI "LinkedHashMap use karo, pehli key evict karo" bolega aur default constructor likhega. Ye **FIFO** cache hai, LRU nahi: `get` order nahi badalta, aur existing key ka re-put bhi order nahi badalta. Metrics test pass, par `get_refreshes_recency` aur `hot_key_stays_cached` phir se fail: Part 1 ka regression. LRU ke liye `new LinkedHashMap<>(16, 0.75f, true)`, teesra argument `accessOrder`.
- **Access-order `LinkedHashMap` ke side effects.** Access order mein `get()` ek structural change hai: `keySet()` pe loop ke andar `get` → `ConcurrentModificationException`. Koi "sirf peek" ke liye `get` karega toh bhi order badlega (`containsKey` nahi badalta). Aur `removeEldestEntry` override karo toh wo nayi key ke insert ke **baad** chalta hai; listener, `evictions` aur `metrics` wahan bhi update karne padenge, warna stats aur log chupchap galat.
- **Ghost nodes.** Hand-rolled list mein AI `invalidate` aur expiry pe sirf `map.remove(key)` karega, list se unlink nahi. Node tail ki taraf pada rehta hai aur agli eviction **usko** "evict" karti hai: listener ko "c SIZE" milta hai us key ke liye jo pehle hi `EXPLICIT` hat chuki thi, aur asli LRU entry bach jaati hai. `lru_order_survives_mixed_operations` exactly yahi pakadta hai. Ek `remove(node)` helper rakho jo map aur list dono se nikaale, aur har path wahi use kare.
- **Replace path.** Existing key pe value badal di par node aage nahi khiskaya (LRU galat), ya naya node bana diya bina purana unlink kiye (list mein duplicate). Aur `metrics.recordExamined()` hata dena "kyunki ab scan hi nahi hai": contract "at most 2 per eviction" hai, zero nahi.

<details class="disclosure"><summary>Solution walkthrough</summary>

`Entry` ab record nahi, list ka mutable node hai:

```java nocheck
/** A node of the recency list: a key, its value and an optional deadline. Only touched under LruCache's lock. */
final class Entry<K, V> {
    final K key;
    V value;
    Instant expiresAt;          // null: never expires
    Entry<K, V> prev;
    Entry<K, V> next;
    // constructor and isExpired(now) as before
}
```

`LruCache` mein map + do sentinels (`head` ke baad sabse recent, `tail` se pehle sabse purana). Har path chaar chhote helpers se guzarta hai:

```java nocheck
private final Map<K, Entry<K, V>> index = new HashMap<>();
private final Entry<K, V> head = new Entry<>(null, null, null);
private final Entry<K, V> tail = new Entry<>(null, null, null);   // constructor: head.next = tail; tail.prev = head;

// get: miss -> misses++; expired -> remove(e), misses++, EXPIRED; hit -> hits++, moveToFront(e)

private void store(K key, V value, Instant expiresAt) {
    Entry<K, V> existing = index.get(key);
    if (existing != null) {                 // replace in place: no eviction, the old deadline goes away
        existing.value = value;
        existing.expiresAt = expiresAt;
        moveToFront(existing);
        return;
    }
    if (index.size() >= capacity) evictLeastRecentlyUsed();
    Entry<K, V> e = new Entry<>(key, value, expiresAt);
    index.put(key, e);
    linkFirst(e);
}

private void evictLeastRecentlyUsed() {
    Entry<K, V> victim = tail.prev;         // O(1): the least recent node sits next to the tail
    metrics.recordExamined();
    remove(victim);
    evictions++;
    listener.onRemoval(victim.key, victim.value, RemovalCause.SIZE);
}

private void remove(Entry<K, V> e) {        // the one way out: eviction, invalidate and expiry all use it
    index.remove(e.key);
    unlink(e);
}

private void moveToFront(Entry<K, V> e) {
    unlink(e);
    linkFirst(e);
}

private void linkFirst(Entry<K, V> e) {
    e.prev = head;
    e.next = head.next;
    head.next.prev = e;
    head.next = e;
}

private void unlink(Entry<K, V> e) {
    e.prev.next = e.next;
    e.next.prev = e.prev;
    e.prev = null;
    e.next = null;
}
```

Sentinels ki wajah se `linkFirst` aur `unlink` mein koi `null` check nahi: khali list mein bhi `head.next` aur `tail.prev` hamesha maujood hain. Ab saare 15 tests pass.

**Chhota raasta (bhi sahi):** tick scheme hatao aur map ko access-order `LinkedHashMap` bana do. `get` aur existing key ka `put` dono entry ko end pe le jaate hain, aur sabse purana hamesha pehla hota hai:

```java nocheck
private final LinkedHashMap<K, Entry<V>> entries = new LinkedHashMap<>(16, 0.75f, true);   // true: access order

private void evictLeastRecentlyUsed() {
    Map.Entry<K, Entry<V>> eldest = entries.entrySet().iterator().next();   // least recently accessed
    metrics.recordExamined();
    Entry<V> victim = entries.remove(eldest.getKey());
    evictions++;
    listener.onRemoval(eldest.getKey(), victim.value(), RemovalCause.SIZE);
}
```

Interview mein dono mein se koi bhi chalega; bas bolo kyun. Zor se bolo: "HashMap se key tak O(1), linked list se order O(1). Map aur list ko sync mein rakhna hi asli risk hai, isliye har path ek hi `remove` aur `moveToFront` se guzarta hai, aur mixed-operations test ye pakadta hai. Trade-off: har entry pe do extra pointers."

Agla step jo bol sakte ho: poora cache ek lock pe hai, aur `LoadingCache` ka ek lock **saare** loads ko line mein khada karta hai: ek slow loader har key ko rok dega. Production caches `ConcurrentHashMap` plus per-key in-flight futures (`computeIfAbsent` with a `CompletableFuture`) use karte hain, aur recency updates ko buffer karke batch mein apply karte hain. Listener bhi abhi lock ke andar chalta hai; use lock ke bahar le jaana agla sudhaar hai.

</details>

## What the interviewer grades here

| Kya dekhte hain | Strong signal | Weak signal |
|---|---|---|
| Orientation | Tests pehle chalaye, failure types alag kiye, public API se map banaya | Seedha AI se "fix all tests" |
| Root cause | `touched()` ka discarded result pakda, fix `LruCache.get` mein | `LoadingCache` mein re-put, direct users abhi bhi broken |
| AI use | Tick trace maanga, verdict nahi; diff line by line padha | AI ka "get already refreshes recency" maan liya |
| Verification | Har part ke baad saare tests; boundary aur stats pe dhyaan | Sirf target test chalaya, `>` wala regression miss |
| Design sense | Ek `remove` helper, sentinels, `accessOrder = true` jaanta hai | Ghost nodes, insertion-order `LinkedHashMap` |
| Communication | Lazy expiry aur single-lock ke trade-offs bole | Chup-chaap typing |

## Quick recap

- Library repo mein `main` nahi hota: public API (`Cache`) hi entry point aur contract hai.
- Part 1: record immutable hai; `e.touched(++tick)` ka result phenka gaya toh recency kabhi update nahi hui. Ek cause, do symptoms (`get_refreshes_recency`, `hot_key_stays_cached`). Fix `LruCache` mein, wrapper mein nahi.
- Replace kabhi evict nahi karta: pehle "key hai?" dekho, phir capacity.
- Part 2: `expiresAt` null = never; expired = `!now.isBefore(expiresAt)`; expired read = miss, eviction nahi; plain put deadline hata deta hai; time injected `Clock` se.
- Part 3: `HashMap` + doubly linked list with sentinels, ya `new LinkedHashMap<>(16, 0.75f, true)`. Default `LinkedHashMap` insertion order hai = FIFO.
- AI ka "almost right": method name pe bharosa, symptom fix in `LoadingCache`, `isAfter` boundary, ghost nodes, insertion-order map.

::: card
@q `get` mein `e.touched(++tick)` likha hai, phir bhi padhi hui key pehle evict kyun ho rahi thi?
@a `Entry` record hai, immutable. `touched()` naya `Entry` lautata hai aur wo kahin store nahi hua; map mein purana tick hi raha. Fix: `entries.put(key, e.touched(++tick))`. Ye ignored-return-value bug family hai, jaise `s.trim();` ya `amount.add(fee);`.
:::

::: card
@q `hot_key_stays_cached` ko `LoadingCache` mein hit pe re-put karke theek kyun nahi karna chahiye?
@a Kyunki cause `LruCache.get` mein hai. Wrapper mein patch se hot-key test pass hoga, par `get_refreshes_recency` fail rahega aur jo bhi `LruCache` seedha use karta hai wo broken rahega. Recency `Cache` ka contract hai, fix wahin.
:::

::: card
@q Full cache mein existing key ka `put` kya karna chahiye?
@a Sirf replace aur entry ko most recent banao; kisi ko evict nahi. Size badhta hi nahi. Isliye pehle `containsKey` dekho, phir capacity check.
:::

::: card
@q Per-entry TTL mein "expired" ki condition kya hai, aur expired read stats mein kaise ginta hai?
@a `expiresAt != null && !now.isBefore(expiresAt)`, yaani `now >= t + ttl`. Expired read ek miss hai: entry hatao, `misses++`, listener ko `EXPIRED`. Na hit, na eviction.
:::

::: card
@q Lazy expiry ka trade-off kya hai?
@a Background thread nahi chahiye aur code simple hai. Par jo expired entry kisi ne padhi nahi, wo slot gheru rakhti hai, `size()` mein ginti hai, aur full cache mein `SIZE` se evict ho sakti hai. Production mein writes pe chhota cleanup ya timer wheel jodte hain.
:::

::: card
@q O(1) LRU ke liye kaunse do structures, aur sentinels kyun?
@a `HashMap<K, Node>` key se node tak O(1), doubly linked list recency order O(1) mein (beech se unlink, head pe link). Head/tail sentinels ki wajah se `linkFirst`/`unlink` mein null checks nahi lagte, khali list mein bhi.
:::

::: card
@q `LinkedHashMap` se LRU banate waqt sabse common galti?
@a Default constructor: wo insertion order hai, yaani FIFO. `get` order nahi badalta. LRU ke liye `new LinkedHashMap<>(16, 0.75f, true)`. Aur yaad rakho access order mein `get` structural change hai: keys pe loop ke andar `get` se CME.
:::

::: card
@q Hand-rolled LRU mein "ghost node" kya hai aur kaise bachoge?
@a `invalidate` ya expiry pe sirf map se hataya, list se unlink nahi kiya. Node list mein pada rehta hai aur agli eviction usko "evict" karti hai: listener ko galat key, asli LRU bach jaata hai. Ek `remove(node)` helper jo map aur list dono se nikaale, aur har path wahi use kare.
:::

::: quiz
@q Starter mein capacity 2: `put a`, `put b`, `get a`, `put c`. Kaun evict hota hai aur kyun?
@options
- `b`, kyunki `a` abhi padha gaya
- `a`, kyunki `get` ne naya `Entry` banaya par map mein store nahi kiya, toh `a` ka tick 1 hi raha
- `c`, kyunki naya entry sabse chhota tick leta hai
- Koi nahi, capacity check `>` hai
@answer 2
@explain `touched()` record ka naya copy lautata hai; result discard hua. Scan ko `a` ka tick 1 dikhta hai jo `b` ke 2 se chhota hai, toh `a` evict. Sahi LRU mein `b` jaana chahiye tha.
:::

::: quiz
@q Update bug ke liye AI ne capacity check `entries.size() >= capacity` ko `entries.size() > capacity` kar diya. Kya hoga?
@options
- Sab tests pass, fix sahi hai
- Update test pass, par cache capacity se ek zyada entry rakhta hai aur `full_cache_evicts_oldest_put` fail hota hai
- Compile error
- Sirf performance test fail hota hai
@answer 2
@explain Check insert se pehle hai, toh `>` ka matlab size capacity tak pahunch ke bhi ek aur insert. Sahi fix: `!entries.containsKey(key) && size >= capacity`.
:::

::: quiz
@q Entry 10:00 pe 10 minute TTL ke saath store hui. 10:10:00 pe `get` hua. Spec ke hisaab se kya hona chahiye?
@options
- Hit, kyunki 10:10:00 deadline ke baad nahi hai
- Miss: entry hatao, `misses++`, listener ko `EXPIRED`
- Miss, aur `evictions++`
- Hit, aur entry ka deadline 10 minute aage badh jaaye
@answer 2
@explain `now >= t + ttl` true hai. Expiry eviction nahi hai (evictions sirf `SIZE` ke liye), aur TTL read pe extend nahi hota.
:::

::: quiz
@q Part 3 mein AI ne `new LinkedHashMap<>()` lagaya aur eviction pe pehli key nikaali. Kaunse tests fail honge?
@options
- Koi nahi
- Sirf `eviction_examines_constant_entries`
- `get_refreshes_recency` aur `hot_key_stays_cached`, kyunki default insertion order hai aur `get` order nahi badalta
- Saare TTL tests
@answer 3
@explain Default `LinkedHashMap` FIFO deta hai. Eviction O(1) ho gayi par LRU semantics gayab: Part 1 ka regression. `accessOrder = true` chahiye.
:::

::: quiz
@q Hand-rolled list mein `invalidate` sirf `index.remove(key)` karta hai. `lru_order_survives_mixed_operations` mein kya dikhega?
@options
- Kuch nahi, map hi source of truth hai
- Listener log mein ek already-invalidated key `SIZE` cause ke saath dobara aati hai, aur asli LRU entry bach jaati hai
- `NullPointerException` hamesha
- Sirf `size()` galat
@answer 2
@explain Ghost node list ke tail ki taraf pada rehta hai; eviction `tail.prev` uthati hai, wahi ghost. Ek `remove(node)` helper jo map aur list dono se nikaale, ye rokta hai.
:::

::: quiz
@q Saare tests pass hone ke baad bhi is library mein sabse bada production risk kaunsa bachta hai?
@options
- `HashMap` ka iteration order
- `LoadingCache` ka ek lock: ek slow loader saare keys ke loads rok deta hai; aur listener lock ke andar chalta hai
- Sentinels memory waste karte hain
- `CacheStats` record immutable hai
@answer 2
@explain Correctness ke liye single lock theek hai, par throughput ke liye nahi. Agla step: `ConcurrentHashMap` plus per-key in-flight futures, aur listener ko lock ke bahar chalana.
:::
