# Machine coding: LRU Cache

DSA wala LRU Cache ([dsa-27](#/topic/dsa-27)) tumne shayad kar liya hai: `get` aur `put` O(1) mein, HashMap + doubly linked list, 40 line ka code, kaam khatam. Machine-coding round mein wahi naam aata hai par sawaal bilkul alag hota hai. Ab interviewer ek **library** maangta hai jo koi aur team use karegi: generic types, pluggable eviction policy, TTL, stats, eviction pe callback, aur sabse important, **kai threads se ek saath safe**.

Yahan judge ye hota hai ki tum "algorithm" ko "component" mein kaise badalte ho. Kahan interface aayega, kaunsa data kiske paas rahega, lock kahan lagega, aur listener ko lock ke andar kyun nahi bulana. Hum [lld-04](#/topic/lld-04) ka process follow karenge: problem, clarifying questions, entities, patterns, ek poora runnable solution, phir concurrency aur extensions.

## Problem statement

> Ek in-process cache library banao jo hamari services apne hot data ke liye use karengi (user profiles, config, product details). Cache ki size limited hai; full hone pe sabse kam recently used entry hategi. Kuch entries ka TTL hoga (jaise OTP 30 second). Teams ko pata hona chahiye cache kitna kaam aa raha hai (hit rate), aur jab koi entry hategi tab unhe callback chahiye (metrics ya cleanup ke liye). Cache multi-threaded web server ke andar chalega.

### Must-haves

1. **Generic API**: `Cache<K, V>` with `get`, `put`, `remove`, `size`. `get` "nahi mila" ko `null` se nahi, `Optional` se bataye.
2. **Bounded capacity**: max entries fixed. Naya key aaye aur cache full ho toh ek entry evict ho.
3. **LRU eviction**: jo entry sabse lambe time se access (read ya write) nahi hui, wo jaaye. O(1) per operation. `LinkedHashMap` ka shortcut nahi, haath se likho.
4. **Eviction policy pluggable**: kal LFU ya FIFO chahiye toh cache class na badle.
5. **TTL per entry**: `put(key, value, ttl)`. Expire hone ke baad `get` miss de.
6. **Stats**: hits, misses, evictions, expirations, hit rate.
7. **Thread safety**: kai request threads ek saath `get`/`put` karenge. Koi corruption nahi, size kabhi capacity se upar nahi.

### Good-to-haves

- **Removal listeners**: entry evict / expire / explicitly remove ho toh callback, cause ke saath.
- Background cleanup jo expired entries hataye jinhe koi padh hi nahi raha.
- Better concurrency than one big lock (segments / striping).
- Read-through loading (`get(key, loader)`), size by weight, write-through.

### API shape

Interviewer method calls se test karega:

```text
cache = new BoundedCache<>(3, new LruPolicy<>(), clock)
cache.put("a", "apple")            -> ok
cache.get("a")                     -> Optional[apple]
cache.put("otp", "4711", 30s)      -> ok, expires 30 s later
cache.stats()                      -> CacheStats[hits=.., misses=.., evictions=.., expirations=..]
```

## Clarifying questions

Ye sawaal poocho aur jawab `Main` ke upar assumptions comment mein likho:

- **Capacity kis cheez mein?** Entries ki count mein. Bytes/weight wala version extension hai.
- **"Recently used" mein kya gina jaata hai?** `get` hit aur `put` (naya ya overwrite) dono. `get` miss kuch nahi badalta. `remove` entry hata deta hai.
- **Overwrite pe kya?** Value aur TTL dono replace, entry most-recent ban jaati hai, eviction nahi hota kyunki size nahi badla.
- **TTL ka boundary?** `now >= expiresAt` pe expired. TTL zero ya negative invalid hai. TTL ke bina `put` = kabhi expire nahi.
- **Expired entry kab hategi?** Lazy: jab koi use chhoye (`get`), plus ek `cleanUp()` method jo sweeper periodically call kar sake. Full cache mein agar LRU victim khud expired nikla, toh use "expired" cause ke saath gina jaayega, "evicted" nahi.
- **Null keys/values allowed?** Nahi. Null value allow karte toh `get` ka "miss" aur "cached null" mein farak nahi rehta. (Guava aur Caffeine bhi null reject karte hain.)
- **Listener kaunse thread pe chalega?** Jis thread ne removal trigger kiya, usi pe, par **lock chhodne ke baad**. Listener exception phenk de toh cache pe asar nahi.
- **Concurrency scale?** Single JVM, request threads (dus se sau tak). Distributed cache (Redis jaisa) out of scope, wo [hld-d04](#/topic/hld-d04) hai.
- **Time?** Clock inject hoga. Demo mein `ManualClock` se "30 second aage" ek line mein.

::: tip
"Null value allowed hai?" wala sawaal chhota lagta hai par interviewer ko dikhata hai ki tum API ke contract ke baare mein soch rahe ho. `Optional<V> get(K)` aur "null rejected" ek doosre ko support karte hain.
:::

## Entities and relationships

| Class | Bucket | Zimmedari |
|---|---|---|
| `Cache<K, V>` | Interface | Public contract jo teams use karengi |
| `BoundedCache<K, V>` | Core class | Storage map, capacity, TTL check, stats, lock, listeners |
| `Entry<V>` | Value object (record, private) | Value + `expiresAt`; "expired hai?" khud bataye |
| `EvictionPolicy<K>` | Strategy interface | Keys ka order track kare, victim bataye |
| `LruPolicy<K>` | Strategy | HashMap + haath ka doubly linked list, sab O(1) |
| `FifoPolicy<K>` | Strategy | Insertion order, reads ignore. Seam ka proof |
| `Clock` / `ManualClock` | Strategy | "Abhi kitna baja" bahar se |
| `CacheStats` | Value object (record) | Immutable snapshot + `hitRate()` |
| `RemovalCause` | Enum | `EVICTED`, `EXPIRED`, `EXPLICIT` |
| `RemovalListener<K, V>` | Observer interface | Removal pe callback |
| `SegmentedCache<K, V>` | Decorator-ish composite | N independent `BoundedCache`, key ke hash se segment |

Relationship ka core idea: **cache data rakhta hai, policy sirf order rakhti hai.** `BoundedCache` ke paas `Map<K, Entry<V>>` hai, aur `LruPolicy` ke paas apna `Map<K, Node<K>>` + linked list. Cache har event pe policy ko batata hai ("ye key aayi", "ye padhi gayi", "ye hati") aur full hone pe poochta hai "kaun jaaye?".

```mermaid
classDiagram
    class Cache
    <<interface>> Cache
    class EvictionPolicy
    <<interface>> EvictionPolicy
    class RemovalListener
    <<interface>> RemovalListener
    class Clock
    <<interface>> Clock
    Cache <|.. BoundedCache
    Cache <|.. SegmentedCache
    SegmentedCache "1" *-- "N" BoundedCache
    BoundedCache --> EvictionPolicy
    BoundedCache --> Clock
    BoundedCache o-- RemovalListener
    BoundedCache ..> CacheStats : creates
    EvictionPolicy <|.. LruPolicy
    EvictionPolicy <|.. FifoPolicy
```

::: note
DSA version mein ek hi `Node` class mein key, value aur prev/next sab hota hai, kyunki wahan sirf LRU chahiye aur do maps ka kharcha bachana hai. Yahan humne jaan-boojh ke data (cache) aur order (policy) alag kiye, taaki LFU ya FIFO laga sako bina cache ko chhue. Kharcha: har key do maps mein. Interviewer pooche toh ye trade-off seedha bolo.
:::

## Design decisions and patterns

### Strategy: eviction policy

Problem mein jo cheez "badlegi" wo saaf dikh rahi hai: **kaun evict ho**. LRU aaj, LFU kal (jab kuch keys bahut popular hon aur ek one-time scan unhe na bhagaaye), FIFO kisi simple use case ke liye. Ye [Strategy](#/topic/lld-09) hai:

```text
interface EvictionPolicy<K> {
    void onInsert(K key);   // new key entered the cache
    void onAccess(K key);   // hit or overwrite
    void onRemove(K key);   // evicted, expired or removed
    K victim();             // who should leave now
}
```

Interface ka shape dhyan se dekho: policy ko **events** milte hain, wo cache ka data nahi chhooti. Isliye `LruPolicy` sirf keys rakhti hai, values nahi. Ek galti jo log karte hain: `victim()` ke andar hi key hata dena. Hum aisa nahi karte; cache `victim()` se naam leta hai, phir khud `removeLocked` chalata hai jo store aur policy dono se hataata hai. **Ek hi raasta removal ka** hai, isliye stats aur listener kabhi miss nahi hote.

### Observer: removal listeners

"Entry hati toh batao" ek classic [Observer](#/topic/lld-09) hai. `RemovalListener<K, V>` key, value aur `RemovalCause` paata hai. Listeners `CopyOnWriteArrayList` mein hain kyunki add kabhi-kabhi hota hai aur iterate har removal pe.

Do rules jo design ka hissa hain:

1. **Listener lock ke bahar chalta hai.** Lock ke andar sirf `Removal` records ek local list mein jama hote hain. Unlock ke baad loop chalta hai. Listener slow ho (metrics push, log write) toh bhi baaki threads ka `get` nahi rukta. Aur listener agar wapas cache ko call kare (`cache.put(...)` re-populate ke liye), toh `ReentrantLock` ke saath bhi wo hamare invariant ke beech mein ghus jaata, jo hum nahi chahte.
2. **Listener ka exception nigla jaata hai** (real code mein log hota). Ek team ka buggy listener poore cache ko nahi gira sakta.

### Value objects aur enums

- `Entry<V>(value, expiresAt)` private record hai, bahar kisi ko nahi dikhta. `expiredAt(now)` rule wahi rakhta hai jiske paas data hai.
- `CacheStats` immutable record. `stats()` ek consistent snapshot deta hai (lock ke andar banaya), aur `plus()` se segments ka total nikalta hai.
- `RemovalCause` enum, string nahi. Listener `switch` kar sakta hai, typo ka chance nahi.

### Clock injection

`System.currentTimeMillis()` seedha andar likhte toh TTL test ke liye 30 second `sleep`. `Clock` interface ke saath demo `clock.advance(30s)` karta hai. Production mein `Clock system = System::currentTimeMillis;`. Ye wahi idea hai jo [lld-04](#/topic/lld-04) ke worked example mein tha.

### Jo humne jaan-boojh ke nahi kiya

- **`LinkedHashMap` with `accessOrder = true` + `removeEldestEntry`**: production mein bilkul valid aur 10 line ka. Par problem ne haath se maanga hai, aur isme eviction policy pluggable nahi hoti, TTL aur stats bhi alag se jodne padte. Interview mein bolo "real code mein main Caffeine use karta, ya ye shortcut", phir haath wala dikhao.
- **Singleton cache**: har team ko alag capacity aur policy chahiye. Instance banao aur inject karo.
- **Generic `Map<String, Object>`**: `Cache<K, V>` type safety deta hai; caller ko cast nahi karna padta.
- **Background thread andar hi start karna**: library ko apne threads chupke se start nahi karne chahiye. `cleanUp()` public hai; caller apne `ScheduledExecutorService` se chalaye (extension dekho).

### SOLID quick notes

- **S**: `BoundedCache` storage + TTL + stats + locking; order ka gyaan `EvictionPolicy` mein; striping `SegmentedCache` mein.
- **O**: naya policy = nayi class. `BoundedCache` untouched.
- **L**: `SegmentedCache` aur `BoundedCache` dono `Cache` ke contract ko poora karte hain, caller ko farak nahi padta (bas LRU global ki jagah per-segment hai, ye documented trade-off hai).
- **I**: `RemovalListener` ek method. `Cache` mein sirf wahi methods jo har implementation de sake.
- **D**: cache `EvictionPolicy` aur `Clock` interfaces pe depend karta hai, concrete classes `Main` mein inject hoti hain.

## Java code

Poora solution ek file mein, taaki seedha run ho jaaye. Real project mein `cache/` (Cache, BoundedCache, SegmentedCache), `policy/` (EvictionPolicy, LruPolicy, FifoPolicy), `event/` (RemovalListener, RemovalCause), `time/` (Clock) packages mein baanto ([lld-04](#/topic/lld-04) ka layout).

```java run
import java.time.Duration;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;
import java.util.concurrent.locks.*;

// ========== time ==========
interface Clock { long nowMillis(); }                                   // prod: System::currentTimeMillis

final class ManualClock implements Clock {                              // demo/tests: time moves on demand
    private final AtomicLong now = new AtomicLong();
    @Override public long nowMillis() { return now.get(); }
    void advance(Duration d) { now.addAndGet(d.toMillis()); }
}

// ========== public API ==========
interface Cache<K, V> {
    Optional<V> get(K key);
    void put(K key, V value);                                           // no expiry
    void put(K key, V value, Duration ttl);
    boolean remove(K key);
    int size();
    CacheStats stats();
}

record CacheStats(long hits, long misses, long evictions, long expirations) {
    double hitRate() { long total = hits + misses; return total == 0 ? 0 : (double) hits / total; }
    CacheStats plus(CacheStats o) {
        return new CacheStats(hits + o.hits, misses + o.misses, evictions + o.evictions, expirations + o.expirations);
    }
}

enum RemovalCause { EVICTED, EXPIRED, EXPLICIT }

interface RemovalListener<K, V> { void onRemoval(K key, V value, RemovalCause cause); }

// ========== strategy: who leaves when the cache is full ==========
interface EvictionPolicy<K> {
    void onInsert(K key);
    void onAccess(K key);
    void onRemove(K key);
    K victim();                                                         // key to evict; cache is never empty here
    List<K> order();                                                    // eviction order, first = next victim (debug)
}

// LRU by hand: HashMap for O(1) lookup + doubly linked list for O(1) reorder.
final class LruPolicy<K> implements EvictionPolicy<K> {
    private static final class Node<K> {
        final K key; Node<K> prev, next;
        Node(K key) { this.key = key; }
    }
    private final Map<K, Node<K>> nodes = new HashMap<>();
    private final Node<K> head = new Node<>(null);                      // sentinel: head.next = most recent
    private final Node<K> tail = new Node<>(null);                      // sentinel: tail.prev = least recent

    LruPolicy() { head.next = tail; tail.prev = head; }

    @Override public void onInsert(K key) {
        Node<K> n = new Node<>(key);
        nodes.put(key, n);
        addFirst(n);
    }
    @Override public void onAccess(K key) {
        Node<K> n = nodes.get(key);
        if (n != null) { unlink(n); addFirst(n); }
    }
    @Override public void onRemove(K key) {
        Node<K> n = nodes.remove(key);
        if (n != null) unlink(n);
    }
    @Override public K victim() { return tail.prev.key; }
    @Override public List<K> order() {
        List<K> out = new ArrayList<>();
        for (Node<K> n = tail.prev; n != head; n = n.prev) out.add(n.key);
        return out;
    }
    private void addFirst(Node<K> n) {
        n.prev = head; n.next = head.next;
        head.next.prev = n; head.next = n;
    }
    private void unlink(Node<K> n) {
        n.prev.next = n.next; n.next.prev = n.prev;
        n.prev = n.next = null;
    }
}

// A second strategy to prove the seam works: FIFO ignores reads.
final class FifoPolicy<K> implements EvictionPolicy<K> {
    private final LinkedHashSet<K> queue = new LinkedHashSet<>();
    @Override public void onInsert(K key) { queue.add(key); }
    @Override public void onAccess(K key) { }
    @Override public void onRemove(K key) { queue.remove(key); }
    @Override public K victim() { return queue.iterator().next(); }
    @Override public List<K> order() { return List.copyOf(queue); }
}

// ========== the cache ==========
final class BoundedCache<K, V> implements Cache<K, V> {
    private record Entry<V>(V value, long expiresAt) {
        static final long NEVER = Long.MAX_VALUE;
        boolean expiredAt(long now) { return now >= expiresAt; }
    }
    private record Removal<K, V>(K key, V value, RemovalCause cause) {}

    private final int capacity;
    private final Map<K, Entry<V>> store = new HashMap<>();            // guarded by lock
    private final EvictionPolicy<K> policy;                             // guarded by lock
    private final Clock clock;
    private final List<RemovalListener<K, V>> listeners = new CopyOnWriteArrayList<>();
    private final ReentrantLock lock = new ReentrantLock();
    private long hits, misses, evictions, expirations;                  // guarded by lock

    BoundedCache(int capacity, EvictionPolicy<K> policy, Clock clock) {
        if (capacity < 1) throw new IllegalArgumentException("capacity must be >= 1, got " + capacity);
        this.capacity = capacity;
        this.policy = Objects.requireNonNull(policy);
        this.clock = Objects.requireNonNull(clock);
    }

    void addListener(RemovalListener<K, V> l) { listeners.add(Objects.requireNonNull(l)); }

    @Override public Optional<V> get(K key) {
        Objects.requireNonNull(key, "key");
        List<Removal<K, V>> removed = new ArrayList<>(1);
        V value;
        lock.lock();
        try {
            Entry<V> e = store.get(key);
            if (e != null && e.expiredAt(clock.nowMillis())) {          // lazy expiry
                removeLocked(key, RemovalCause.EXPIRED, removed);
                e = null;
            }
            if (e == null) { misses++; value = null; }
            else { hits++; policy.onAccess(key); value = e.value(); }   // a read MUTATES the order
        } finally { lock.unlock(); }
        notifyListeners(removed);                                        // never call foreign code under the lock
        return Optional.ofNullable(value);
    }

    @Override public void put(K key, V value) { putEntry(key, value, Entry.NEVER); }

    @Override public void put(K key, V value, Duration ttl) {
        if (ttl == null || ttl.isNegative() || ttl.isZero()) throw new IllegalArgumentException("ttl must be positive");
        putEntry(key, value, Math.addExact(clock.nowMillis(), ttl.toMillis()));
    }

    private void putEntry(K key, V value, long expiresAt) {
        Objects.requireNonNull(key, "key");
        Objects.requireNonNull(value, "value");
        List<Removal<K, V>> removed = new ArrayList<>(1);
        lock.lock();
        try {
            if (store.containsKey(key)) {                                // overwrite: no eviction needed
                store.put(key, new Entry<>(value, expiresAt));
                policy.onAccess(key);
            } else {
                if (store.size() >= capacity) evictOneLocked(removed);
                store.put(key, new Entry<>(value, expiresAt));
                policy.onInsert(key);
            }
        } finally { lock.unlock(); }
        notifyListeners(removed);
    }

    @Override public boolean remove(K key) {
        List<Removal<K, V>> removed = new ArrayList<>(1);
        lock.lock();
        try {
            if (!store.containsKey(key)) return false;
            removeLocked(key, RemovalCause.EXPLICIT, removed);
        } finally { lock.unlock(); }
        notifyListeners(removed);
        return true;
    }

    // A periodic sweeper can call this, so expired keys nobody reads do not sit in memory.
    int cleanUp() {
        List<Removal<K, V>> removed = new ArrayList<>();
        lock.lock();
        try {
            long now = clock.nowMillis();
            List<K> dead = new ArrayList<>();
            store.forEach((k, e) -> { if (e.expiredAt(now)) dead.add(k); });
            for (K k : dead) removeLocked(k, RemovalCause.EXPIRED, removed);
        } finally { lock.unlock(); }
        notifyListeners(removed);
        return removed.size();
    }

    @Override public int size() {
        lock.lock();
        try { return store.size(); } finally { lock.unlock(); }
    }

    @Override public CacheStats stats() {
        lock.lock();
        try { return new CacheStats(hits, misses, evictions, expirations); } finally { lock.unlock(); }
    }

    List<K> evictionOrder() {
        lock.lock();
        try { return policy.order(); } finally { lock.unlock(); }
    }

    boolean invariantsHold() {                                           // store and policy track the same keys
        lock.lock();
        try { return store.size() <= capacity && policy.order().size() == store.size(); }
        finally { lock.unlock(); }
    }

    private void evictOneLocked(List<Removal<K, V>> removed) {
        K victim = policy.victim();
        boolean expired = store.get(victim).expiredAt(clock.nowMillis());
        removeLocked(victim, expired ? RemovalCause.EXPIRED : RemovalCause.EVICTED, removed);
    }

    private void removeLocked(K key, RemovalCause cause, List<Removal<K, V>> removed) {
        Entry<V> e = store.remove(key);
        policy.onRemove(key);
        if (cause == RemovalCause.EVICTED) evictions++;
        if (cause == RemovalCause.EXPIRED) expirations++;
        removed.add(new Removal<>(key, e.value(), cause));
    }

    private void notifyListeners(List<Removal<K, V>> removed) {
        for (Removal<K, V> r : removed)
            for (RemovalListener<K, V> l : listeners) {
                try { l.onRemoval(r.key(), r.value(), r.cause()); }
                catch (RuntimeException ex) { /* a broken listener must not break the cache */ }
            }
    }
}

// ========== lock striping: N independent caches, key decides the segment ==========
final class SegmentedCache<K, V> implements Cache<K, V> {
    private final List<BoundedCache<K, V>> segments = new ArrayList<>();

    SegmentedCache(int segmentCount, int totalCapacity, Clock clock) {
        if (Integer.bitCount(segmentCount) != 1) throw new IllegalArgumentException("segments must be a power of two");
        if (totalCapacity < segmentCount) throw new IllegalArgumentException("capacity must be >= segment count");
        for (int i = 0; i < segmentCount; i++)
            segments.add(new BoundedCache<>(totalCapacity / segmentCount, new LruPolicy<>(), clock));
    }

    private BoundedCache<K, V> segmentFor(K key) {
        int h = key.hashCode();
        h ^= (h >>> 16);                                                 // spread high bits, like HashMap does
        return segments.get(h & (segments.size() - 1));
    }

    void addListener(RemovalListener<K, V> l) { segments.forEach(s -> s.addListener(l)); }
    @Override public Optional<V> get(K key) { return segmentFor(key).get(key); }
    @Override public void put(K key, V value) { segmentFor(key).put(key, value); }
    @Override public void put(K key, V value, Duration ttl) { segmentFor(key).put(key, value, ttl); }
    @Override public boolean remove(K key) { return segmentFor(key).remove(key); }
    @Override public int size() { return segments.stream().mapToInt(BoundedCache::size).sum(); }
    @Override public CacheStats stats() {
        return segments.stream().map(BoundedCache::stats).reduce(new CacheStats(0, 0, 0, 0), CacheStats::plus);
    }
}

// ========== driver ==========
public class Main {
    public static void main(String[] args) throws Exception {
        ManualClock clock = new ManualClock();

        System.out.println("-- LRU basics (capacity 3)");
        BoundedCache<String, String> lru = new BoundedCache<>(3, new LruPolicy<>(), clock);
        List<String> events = new ArrayList<>();                         // single-threaded part: plain list is fine
        lru.addListener((k, v, cause) -> events.add(cause + " " + k + "=" + v));
        lru.put("a", "apple"); lru.put("b", "banana"); lru.put("c", "cherry");
        System.out.println("order (next victim first): " + lru.evictionOrder());
        System.out.println("get a -> " + lru.get("a").orElse("<miss>"));
        System.out.println("order after get a: " + lru.evictionOrder());
        lru.put("d", "date");
        System.out.println("after put d: " + lru.evictionOrder() + ", removed: " + events);
        lru.put("c", "coconut");                                         // overwrite: no eviction, becomes recent
        System.out.println("after overwrite c: " + lru.evictionOrder() + ", c = " + lru.get("c").orElse("<miss>"));

        System.out.println("-- same calls with FIFO policy");
        BoundedCache<String, String> fifo = new BoundedCache<>(3, new FifoPolicy<>(), clock);
        fifo.put("a", "apple"); fifo.put("b", "banana"); fifo.put("c", "cherry");
        fifo.get("a");
        fifo.put("d", "date");
        System.out.println("FIFO keeps " + fifo.evictionOrder() + " (a left even though it was read)");

        System.out.println("-- TTL with a manual clock");
        events.clear();
        lru.put("otp", "4711", Duration.ofSeconds(30));
        clock.advance(Duration.ofSeconds(29));
        System.out.println("t=29s otp -> " + lru.get("otp").orElse("<miss>"));
        clock.advance(Duration.ofSeconds(1));
        System.out.println("t=30s otp -> " + lru.get("otp").orElse("<miss>"));
        System.out.println("removed: " + events);
        lru.put("token", "t-1", Duration.ofSeconds(5));
        clock.advance(Duration.ofSeconds(10));
        System.out.println("sweeper removed " + lru.cleanUp() + " expired entries, size now " + lru.size());

        System.out.println("-- stats");
        CacheStats s = lru.stats();
        System.out.printf("%s, hit rate %.2f%n", s, s.hitRate());

        System.out.println("-- edge cases");
        attempt(() -> new BoundedCache<String, String>(0, new LruPolicy<>(), clock));
        attempt(() -> lru.put("x", "y", Duration.ZERO));
        attempt(() -> lru.put(null, "y"));
        System.out.println("remove missing key: " + lru.remove("nope"));

        System.out.println("-- concurrency: 8 threads x 500 new keys, capacity 100");
        int threads = 8, perThread = 500;
        BoundedCache<Integer, Integer> shared = new BoundedCache<>(100, new LruPolicy<>(), clock);
        SegmentedCache<Integer, Integer> striped = new SegmentedCache<>(4, 100, clock);
        AtomicLong sharedEvicted = new AtomicLong(), stripedEvicted = new AtomicLong();
        shared.addListener((k, v, c) -> sharedEvicted.incrementAndGet());
        striped.addListener((k, v, c) -> stripedEvicted.incrementAndGet());
        hammer(shared, threads, perThread);
        hammer(striped, threads, perThread);
        report("single lock", shared, sharedEvicted.get());
        report("4 segments ", striped, stripedEvicted.get());
        System.out.println("single-lock invariants hold: " + shared.invariantsHold());
    }

    // every thread inserts its own keys and reads each one back once
    static void hammer(Cache<Integer, Integer> cache, int threads, int perThread) throws InterruptedException {
        CountDownLatch start = new CountDownLatch(1);
        List<Thread> workers = new ArrayList<>();
        for (int t = 0; t < threads; t++) {
            int base = t * perThread;
            Thread w = new Thread(() -> {
                try { start.await(); } catch (InterruptedException e) { return; }
                for (int i = 0; i < perThread; i++) {
                    cache.put(base + i, i);
                    cache.get(base + i);
                }
            });
            workers.add(w);
            w.start();
        }
        start.countDown();
        for (Thread w : workers) w.join();
    }

    static void report(String label, Cache<Integer, Integer> c, long listenerCount) {
        CacheStats s = c.stats();
        System.out.println(label + ": size=" + c.size() + ", evictions=" + s.evictions()
                + ", listener saw " + listenerCount + ", gets=" + (s.hits() + s.misses()));
    }

    static void attempt(Runnable r) {
        try { r.run(); System.out.println("ok"); }
        catch (IllegalArgumentException | NullPointerException e) { System.out.println("rejected: " + e.getMessage()); }
    }
}
```

```output
-- LRU basics (capacity 3)
order (next victim first): [a, b, c]
get a -> apple
order after get a: [b, c, a]
after put d: [c, a, d], removed: [EVICTED b=banana]
after overwrite c: [a, d, c], c = coconut
-- same calls with FIFO policy
FIFO keeps [b, c, d] (a left even though it was read)
-- TTL with a manual clock
t=29s otp -> 4711
t=30s otp -> <miss>
removed: [EVICTED a=apple, EXPIRED otp=4711]
sweeper removed 1 expired entries, size now 2
-- stats
CacheStats[hits=3, misses=1, evictions=2, expirations=2], hit rate 0.75
-- edge cases
rejected: capacity must be >= 1, got 0
rejected: ttl must be positive
rejected: key
remove missing key: false
-- concurrency: 8 threads x 500 new keys, capacity 100
single lock: size=100, evictions=3900, listener saw 3900, gets=4000
4 segments : size=100, evictions=3900, listener saw 3900, gets=4000
single-lock invariants hold: true
```

## Walkthrough

### `put("d", "date")` jab cache full hai

1. `putEntry` null checks karta hai, ek local `removed` list banata hai, aur `lock.lock()`.
2. `store.containsKey("d")` false hai, aur `store.size() >= capacity`, toh `evictOneLocked`.
3. `policy.victim()` LRU list ka tail (sentinel ke just pehle wala node) deta hai: `b`. Cache check karta hai victim expired hai ya nahi, aur cause chunta hai (`EVICTED`).
4. `removeLocked("b", EVICTED)` store se hataata hai, `policy.onRemove("b")` list se unlink karta hai, `evictions++`, aur `Removal` record list mein daalta hai.
5. Naya entry store mein, `policy.onInsert("d")` use head pe lagata hai. Unlock.
6. **Lock ke bahar** `notifyListeners` chalta hai: listener ko `EVICTED b=banana` milta hai.

### `get("a")`

Lock ke andar: entry mili, expired nahi, toh `hits++` aur `policy.onAccess("a")` jo node ko unlink karke head pe lagata hai. Yahi wo line hai jiski wajah se `get` ek **write operation** hai; concurrency section isi pe tika hai.

### TTL

`put("otp", "4711", 30s)` `expiresAt = now + 30000` rakhta hai. 29s pe `get` hit. 30s pe `expiredAt(now)` true, toh `removeLocked(EXPIRED)` (lazy expiry), miss count hota hai, aur listener ko `EXPIRED otp=4711` jaata hai. Jo expired key koi nahi padhta, wo `cleanUp()` hataata hai: demo mein `token` 5s ka tha, 10s baad sweeper ne use hataya.

### Kyun har class

- **`BoundedCache`**: ek jagah jo invariants guard karti hai: `store.size() <= capacity`, aur store aur policy hamesha same keys jaante hain (`invariantsHold()` demo mein check karta hai).
- **`LruPolicy`**: sentinels (`head`, `tail`) ki wajah se `addFirst`/`unlink` mein null check nahi. HashMap se node O(1) mein milta hai, list se reorder O(1).
- **`FifoPolicy`**: `LinkedHashSet` insertion order rakhta hai aur `remove` O(1). Demo mein same calls pe FIFO ne `a` hataya kyunki read se order nahi badalta. Ek class jodi, cache nahi badla: Strategy ka seedha saboot.
- **`SegmentedCache`**: same `Cache` interface, andar 4 `BoundedCache`. Key ka hash (high bits spread karke, jaise `HashMap` karta hai) segment chunta hai.
- **`Main`**: wiring + scenario-wise demo. Service print nahi karti; listener events ek list mein jama hote hain aur `Main` print karta hai.

::: interview
"Stats mein hit rate 0.75 kaise aaya?" Output ko trace karke dikhao: `get a` hit, `get c` hit, `otp` 29s pe hit, 30s pe miss. Teen hit, ek miss. Interviewer ko ye dikhta hai ki tumhara demo sirf chalta nahi, tum use **samjha** bhi sakte ho.
:::

## Concurrency

### Race conditions jo is problem mein hain

| Race | Kya ho sakta hai | Code kya karta hai |
|---|---|---|
| Do threads ek saath naya key daalein jab cache full hai | Dono `size >= capacity` dekhein, ek hi victim chunein, dono store karein: size capacity se upar | Check, evict aur insert ek hi lock ke andar |
| `get` list reorder kare jab doosra thread `put` mein unlink kar raha ho | Linked list ke pointers toot jaayein: cycle, lost nodes, `NullPointerException` | Policy pe saare calls lock ke andar |
| Store aur policy alag-alag update hon | Store mein key hai, policy mein nahi: wo kabhi evict nahi hogi (memory leak), ya policy ek gayab key ko victim bataye | `removeLocked` dono ko ek saath badalta hai, lock ke andar |
| Stats counters (`hits++`) | Lost updates | Counters lock ke andar badhte hain; `stats()` bhi lock lekar consistent snapshot deta hai |
| Listener list modify ho jab removal iterate kar raha ho | `ConcurrentModificationException` | `CopyOnWriteArrayList` |
| Listener slow ya re-entrant | Saare threads ka `get` ruk jaaye | Listener lock ke **bahar** |

Demo ka concurrency scenario: 8 threads, har thread 500 apni keys daalta hai aur turant padhta hai, capacity 100. Interleaving har run mein alag hai, par aggregates fix hain: har naya key full cache mein exactly ek eviction karta hai, toh `4000 - 100 = 3900` evictions, aur listener ne bhi 3900 dekhe. `size = 100`, aur `invariantsHold()` true. Agar check-then-act race hoti, toh size 100 se upar ya evictions 3900 se alag aate.

### ReadWriteLock kyun kaam nahi aata

Pehla instinct: "cache read-heavy hai, `ReentrantReadWriteLock` lagao, reads parallel chalenge." Par LRU mein **`get` bhi likhta hai**: hit pe node list ke head pe move hota hai, aur `hits++` bhi hota hai. Do readers ek saath ek hi linked list ke pointers badlein toh list corrupt. Matlab `get` ko bhi write lock chahiye, aur jab har operation write lock le, toh RW lock sirf extra overhead hai (uski bookkeeping plain lock se mehngi hai). [mt-04](#/topic/mt-04) mein RW lock tab useful hai jab reads sach mein read-only hon.

Toh options kya hain?

| Approach | Idea | Trade-off |
|---|---|---|
| **Single lock** (humara `BoundedCache`) | Har operation ek `ReentrantLock` ke andar | Simple, exact LRU, correct. High contention pe throughput limited, par lock ke andar ka kaam chhota (O(1)) hai, toh kaafi aage tak chalta hai |
| **Segments / lock striping** (humara `SegmentedCache`) | N independent LRU caches, key ka hash segment chune | N guna kam contention. LRU ab **per segment** hai, global nahi; ek segment pe hot keys aa jaayein toh wo segment jaldi evict karta hai jabki doosre khaali hain. Capacity bhi N mein bant jaati hai |
| **Approximate recency (CLOCK / second chance)** | `get` sirf ek "referenced" bit set kare (volatile/atomic), list na chhooye. Eviction ek "hand" ghuma ke bit wale ko ek mauka aur de | Reads lock-free ho sakte hain (`ConcurrentHashMap` + bit). Eviction exact LRU nahi, approx. OS page replacement mein classic |
| **Buffered reads** (Caffeine jaisa) | Data `ConcurrentHashMap` mein; reads "ye key padhi" event ek buffer mein daalte hain; ek thread lock lekar batch mein policy update kare | Reads lagbhag lock-free, policy updates batch mein. Buffer full ho toh kuch read events drop kiye jaate hain (recency thodi approx). Implement karna mushkil |
| `Collections.synchronizedMap(new LinkedHashMap<>(cap, 0.75f, true) {...})` | JDK ka access-order map + ek global lock | 10 line, correct, single lock jaisa. Pluggable policy aur TTL nahi |

::: warn
`ConcurrentHashMap` + `ConcurrentLinkedDeque` wala "lock-free LRU" interview mein bahut log likhte hain. Do problems: (1) `deque.remove(key)` O(n) hai, toh LRU ka O(1) gaya. (2) Map aur deque do alag structures hain; dono ko alag-alag atomic update karna combined update ko atomic nahi banata. Do threads ke beech mein key deque mein do baar aa sakti hai ya gayab ho sakti hai. [lld-04](#/topic/lld-04) wala check-then-act yahan bhi lagta hai.
:::

### Interview mein kaise bolna hai

> "Main pehle single `ReentrantLock` se exact LRU banaunga, kyunki `get` bhi list ko mutate karta hai, toh RW lock se kuch nahi milega. Listener lock ke bahar. Agar contention problem bane, toh pehla step lock striping: N segments, har segment ka apna LRU, trade-off ye ki LRU approx ho jaata hai. Usse aage CLOCK ya Caffeine jaisa read buffer."

Yahi order interviewer sunna chahta hai: pehle correct, phir measure, phir optimize. Lock ke details [mt-04](#/topic/mt-04), concurrent maps [mt-09](#/topic/mt-09), aur `LinkedHashMap`/`ConcurrentHashMap` internals [java-08](#/topic/java-08) mein hain.

## Extensions the interviewer will ask for

### 1. "LFU policy add karo"

Sirf ek nayi class: `LfuPolicy<K> implements EvictionPolicy<K>`. `BoundedCache` aur `Main` ki wiring line ke alawa kuch nahi badalta. O(1) LFU ke liye: key → frequency map, frequency → keys ka `LinkedHashSet` (same frequency pe purana pehle jaaye, LRU tie-break), aur `minFreq` pointer.

```java
interface EvictionPolicy<K> {
    void onInsert(K key);
    void onAccess(K key);
    void onRemove(K key);
    K victim();
}

final class LfuPolicy<K> implements EvictionPolicy<K> {
    private final Map<K, Integer> freq = new HashMap<>();
    private final Map<Integer, LinkedHashSet<K>> buckets = new HashMap<>();
    private int minFreq;

    @Override public void onInsert(K key) {
        freq.put(key, 1);
        buckets.computeIfAbsent(1, f -> new LinkedHashSet<>()).add(key);
        minFreq = 1;                                         // a new key always has the lowest count
    }

    @Override public void onAccess(K key) {
        int f = freq.get(key);
        LinkedHashSet<K> old = buckets.get(f);
        old.remove(key);
        if (old.isEmpty()) { buckets.remove(f); if (minFreq == f) minFreq = f + 1; }
        freq.put(key, f + 1);
        buckets.computeIfAbsent(f + 1, x -> new LinkedHashSet<>()).add(key);
    }

    @Override public void onRemove(K key) {
        Integer f = freq.remove(key);
        if (f == null) return;
        LinkedHashSet<K> set = buckets.get(f);
        set.remove(key);
        if (set.isEmpty()) buckets.remove(f);                // minFreq is fixed lazily in victim()
    }

    @Override public K victim() {
        while (!buckets.containsKey(minFreq)) minFreq++;     // after removals the old min may be empty
        return buckets.get(minFreq).iterator().next();       // least frequent, oldest among equals
    }
}
```

LFU ka DSA version (aur uski dry run) [dsa-27](#/topic/dsa-27) mein hai. Interview mein ek line add karo: "Pure LFU purani popular keys ko hamesha rakhta hai; production caches (jaise Caffeine ka W-TinyLFU) frequency ko time ke saath decay karte hain."

### 2. "Read-through: miss pe DB se laao, aur stampede mat hone do"

`V get(K key, Function<K, V> loader)`. Naive version: miss pe `loader.apply(key)`, phir `put`. Problem: hot key expire hui aur 200 threads ek saath miss kare toh DB pe 200 same queries (cache stampede / thundering herd, [hld-13](#/topic/hld-13)). Fix: **ek key ke liye ek hi load in flight**. In-flight loads ka `ConcurrentHashMap<K, CompletableFuture<V>>`; jo pehle aaya wo future banata aur load karta hai, baaki usi future pe wait karte hain.

```java
import java.util.*;
import java.util.concurrent.*;
import java.util.function.Function;

final class LoadingCacheSketch<K, V> {
    private final Map<K, V> cache = new ConcurrentHashMap<>();      // stands in for BoundedCache
    private final ConcurrentHashMap<K, CompletableFuture<V>> inFlight = new ConcurrentHashMap<>();

    V get(K key, Function<K, V> loader) {
        V hit = cache.get(key);
        if (hit != null) return hit;
        CompletableFuture<V> mine = new CompletableFuture<>();
        CompletableFuture<V> existing = inFlight.putIfAbsent(key, mine);
        if (existing != null) return existing.join();                // someone else is loading: wait for it
        try {
            V value = loader.apply(key);                              // only one thread per key gets here
            cache.put(key, value);
            mine.complete(value);
            return value;
        } catch (RuntimeException e) {
            mine.completeExceptionally(e);                            // waiters see the same failure
            throw e;
        } finally {
            inFlight.remove(key, mine);
        }
    }
}
```

Badlav: `Cache` interface mein naya method (ya ek `LoadingCache` decorator jo `Cache` ko wrap kare, [lld-07](#/topic/lld-07)). `BoundedCache` ke andar kuch nahi badalta. Loader ko kabhi lock ke andar mat chalao: DB call 50 ms ki hai, aur us dauraan poora cache ruk jaayega.

### 3. "Capacity entries mein nahi, bytes mein"

`Weigher<K, V>` interface (`int weigh(K, V)`), `maxWeight` aur `totalWeight` field. `putEntry` mein `while (totalWeight + w > maxWeight) evictOneLocked(...)`. Ek entry khud `maxWeight` se badi ho toh reject karo (warna poora cache khaali karke bhi fit nahi hogi). Badlav sirf `BoundedCache` mein; policy same rehti hai kyunki wo sirf order deti hai.

### 4. "Expired entries background mein hatao"

Library khud thread start nahi karti; caller karta hai:

```java nocheck
ScheduledExecutorService sweeper = Executors.newSingleThreadScheduledExecutor(r -> {
    Thread t = new Thread(r, "cache-sweeper");
    t.setDaemon(true);
    return t;
});
sweeper.scheduleWithFixedDelay(cache::cleanUp, 1, 1, TimeUnit.SECONDS);
```

`cleanUp()` abhi O(n) scan hai. Bahut bade cache ke liye expiry order mein ek `PriorityQueue<(expiresAt, key)>` ya timer wheel rakho, taaki sirf expired entries chhooni padein. Redis bhi lazy expiry + periodic sampling ka mix use karta hai.

### 5. "Write-through / write-behind chahiye"

Decorator ([lld-07](#/topic/lld-07)): `WriteThroughCache<K, V> implements Cache<K, V>` jo andar ke cache aur ek `CacheWriter<K, V>` (DB) ko wrap kare. `put` pehle DB mein likhe, success pe cache mein. Write-behind mein `put` cache mein likhe aur ek queue mein event daale; ek worker batch mein DB mein flush kare (crash pe data loss ka risk bolna zaroori). Strategies ki tulna [hld-13](#/topic/hld-13) mein hai.

### 6. "Isko multiple servers pe share karo"

Ab ye LLD nahi, HLD hai: Redis/Memcached cluster, consistent hashing ([hld-12](#/topic/hld-12)) se key → node, replication, invalidation. Poora design [hld-d04](#/topic/hld-d04) mein. Machine-coding mein bas boundary pehchaan ke bolo: "mera lock ek JVM ke andar hai; cross-server consistency cache ka kaam nahi, source of truth DB hai."

## Common mistakes

- **`get` ko read lock mein daalna.** LRU mein `get` list reorder karta hai; RW lock ke read side mein do threads list corrupt kar dete hain.
- **Listener ko lock ke andar call karna.** Slow listener poore cache ko rok deta hai, aur re-entrant listener invariants ke beech ghus jaata hai.
- **Store aur order structure ko alag-alag update karna** (ya alag locks se). Key ek mein hai, doosre mein nahi: memory leak ya galat victim.
- **Overwrite pe evict karna.** Existing key ka `put` size nahi badhaata; capacity check sirf naye key pe.
- **Expired entry ko hit gin-na.** `get` mein pehle expiry check, phir hit/miss.
- **`victim()` ke andar hi hata dena**, phir cache ka removal path skip: stats aur listener miss ho jaate hain. Removal ka ek hi raasta rakho.
- **Null values allow karna** aur `get` se `null` return karna: "miss" aur "cached null" ka farak khatam.
- **Sentinel nodes ke bina linked list**: har jagah `if (head == null)`, aur ek bhi chhoota toh `NullPointerException` sirf edge case pe.
- **TTL ke liye `Thread.sleep` wala demo**: slow aur flaky. Clock inject karo.
- **"Thread-safe hai, `ConcurrentHashMap` use kiya"** jabki eviction ka check-then-act do steps mein hai.

## Quick recap

- Machine-coding LRU = DSA LRU + generic API, pluggable policy, TTL, stats, listeners, thread safety.
- Data (`Map<K, Entry<V>>`) cache mein, order policy mein. Cache events batata hai, policy victim batati hai. Removal ka ek hi raasta.
- LRU by hand: HashMap + doubly linked list with head/tail sentinels, sab O(1).
- TTL: `expiresAt` per entry, lazy expiry on `get`, `cleanUp()` sweeper ke liye, `Clock` injected.
- Listeners (Observer) lock ke bahar, exceptions isolated.
- `get` bhi mutate karta hai, isliye ReadWriteLock bekaar. Single lock → segments → CLOCK / read buffers, isi order mein.
- Concurrency demo aggregates se verify: size = capacity, evictions = inserts − capacity, listener count = evictions.

::: card
@q DSA wale LRU aur machine-coding wale LRU mein kya farak hai?
@a DSA mein sirf `get`/`put` O(1) chahiye, ek class mein. Machine coding mein library banani hai: generic `Cache<K, V>` interface, pluggable eviction policy (Strategy), TTL with injected clock, stats, removal listeners (Observer), aur thread safety. Judge hota hai design aur concurrency, sirf algorithm nahi.
:::

::: card
@q LRU ko O(1) mein kaise implement karte ho?
@a HashMap key se linked-list node tak O(1) lookup deta hai, aur doubly linked list O(1) mein node ko unlink karke head pe lagati hai. Head = most recent, tail = victim. Head/tail sentinel nodes rakhne se null checks khatam ho jaate hain.
:::

::: card
@q Eviction policy ko Strategy kyun banaya, aur interface kaisa hai?
@a Kyunki "kaun evict ho" hi wo cheez hai jo badlegi (LRU, LFU, FIFO). Interface events leta hai: `onInsert`, `onAccess`, `onRemove`, aur `victim()` naam batata hai. Policy sirf keys ka order rakhti hai, data cache ke paas. Naya policy = nayi class, cache untouched (Open/Closed).
:::

::: card
@q Cache mein ReadWriteLock kyun madad nahi karta?
@a LRU mein `get` bhi likhta hai: hit pe node head pe move hota hai aur hit counter badhta hai. Toh `get` ko bhi write lock chahiye. Jab har operation write lock le, RW lock sirf extra overhead hai. Asli options: single lock, lock striping (segments), ya approximate recency (CLOCK, buffered reads).
:::

::: card
@q Segmented (striped) cache kya hai, aur trade-off kya hai?
@a N independent caches, key ka hash segment chunta hai, har segment ka apna lock. Contention N guna kam. Trade-off: LRU ab global nahi, per-segment hai, aur capacity N mein bant jaati hai; hot keys ek segment mein aa jaayein toh wo segment jaldi evict karta hai jabki doosre khaali hain.
:::

::: card
@q Removal listener ko lock ke andar kyun nahi bulate?
@a Listener foreign code hai: slow ho sakta hai (metrics push, logging) ya wapas cache ko call kar sakta hai. Lock ke andar chalaya toh saare threads ruk jaayenge, aur re-entrant call invariants ke beech ghus jaayegi. Lock ke andar removals ek local list mein jama karo, unlock ke baad notify karo, aur listener ka exception isolate karo.
:::

::: card
@q TTL kaise implement kiya, aur expired entries kab hatti hain?
@a Har entry ke saath `expiresAt = now + ttl`, clock injected. Lazy expiry: `get` pe check, expired hai toh hata ke miss gino. Jo keys koi nahi padhta unke liye `cleanUp()` jo sweeper periodically chalaye. Full cache mein LRU victim expired nikle toh use EXPIRED gino, EVICTED nahi.
:::

::: card
@q Cache mein null values kyun reject karte ho?
@a Agar null value allowed ho toh `get` ka null "miss" hai ya "cached null", pata nahi chalta. `Optional<V> get(K)` aur null reject karna contract saaf rakhta hai. Guava aur Caffeine bhi nulls reject karte hain. "Key exist nahi karti" cache karni ho toh ek explicit sentinel value use karo.
:::

::: card
@q `ConcurrentHashMap` + `ConcurrentLinkedDeque` se LRU banana kyun galat hai?
@a `deque.remove(key)` O(n) hai, toh O(1) gaya. Aur do alag thread-safe structures ko alag-alag update karna combined operation ko atomic nahi banata: key deque mein duplicate ho sakti hai ya map mein reh ke deque se gayab ho sakti hai. Do structures ka invariant ek lock ke andar hi bachta hai.
:::

::: card
@q Cache stampede kya hai aur read-through cache mein kaise rokte ho?
@a Hot key expire hui aur sau threads ek saath miss karke DB pe same query maarein. Fix: per key ek hi load in flight. `ConcurrentHashMap<K, CompletableFuture<V>>` mein `putIfAbsent`; jo jeeta wo load kare, baaki usi future pe `join()` karein. Loader kabhi cache ke lock ke andar mat chalao.
:::

::: card
@q Concurrency demo ko deterministic kaise banaya jabki threads ki order har run alag hai?
@a Racing threads se kuch print nahi kiya. Join ke baad sirf aggregates check kiye jo kisi bhi interleaving mein fix hain: capacity 100 aur 4000 unique inserts, toh size 100 aur evictions exactly 3900; listener count bhi 3900; aur store-policy invariant true. Race hoti toh yahi numbers bigadte.
:::

::: quiz
@q LRU cache (capacity 3) mein `put a, put b, put c, get a, put d` chalaya. Kaunsi key evict hogi?
@options
- a
- b
- c
- d
@answer 2
@explain `get a` ne `a` ko most-recent bana diya, toh recency order (purana pehle) `b, c, a` hai. `put d` pe sabse purana `b` jaata hai. FIFO hota toh `a` jaata, kyunki FIFO reads ko ignore karta hai.
:::

::: quiz
@q Ek developer cache pe `ReentrantReadWriteLock` lagata hai: `get` read lock mein, `put` write lock mein. LRU list `get` mein reorder hoti hai. Kya hoga?
@options
- Sab theek, reads parallel aur safe hain
- Do concurrent `get` linked list ke pointers ek saath badal ke list corrupt kar sakte hain
- Deadlock pakka hai
- Sirf hit counter galat hoga, list safe hai
@answer 2
@explain Read lock kai threads ko ek saath andar aane deta hai. LRU `get` node ko unlink karke head pe lagata hai, jo ek write hai. Do readers ek saath pointers badlein toh nodes kho sakte hain ya cycle ban sakti hai. `get` ko bhi exclusive lock chahiye, isliye RW lock yahan faayda nahi deta.
:::

::: quiz
@q Cache full hai (capacity 3, keys a, b, c). Ab `put("c", newValue)` hota hai. Sahi behaviour?
@options
- Sabse purani key evict hogi, phir c update hoga
- c ki value update hogi aur c most-recent banega, koi eviction nahi
- Exception, kyunki cache full hai
- c evict hoke dobara insert hoga aur evictions counter badhega
@answer 2
@explain Existing key ka overwrite size nahi badhaata, toh capacity check sirf naye key pe hona chahiye. Value (aur TTL) replace, aur overwrite bhi "use" hai, toh recency update. Overwrite pe evict karna common bug hai.
:::

::: quiz
@q Removal listener ko kahan call karna chahiye?
@options
- Lock ke andar, taaki listener ko consistent state dikhe
- Ek naye thread mein har event ke liye
- Lock chhodne ke baad, removals ko pehle ek local list mein jama karke
- Listener ki zaroorat nahi, stats kaafi hain
@answer 3
@explain Lock ke andar foreign code chalana (slow ya re-entrant) poore cache ko rok sakta hai. Har event pe naya thread mehnga hai aur order bigadta hai. Sahi pattern: lock ke andar sirf record karo, unlock ke baad notify karo, aur listener ka exception pakdo.
:::

::: quiz
@q Segmented cache (4 segments, total capacity 100, har segment 25) ke baare mein kaunsi baat sahi hai?
@options
- Ye exact global LRU deta hai, bas tez
- Har segment apna LRU chalata hai, toh global recency approx hai, aur ek hot segment doosron ke khaali hote hue bhi evict kar sakta hai
- Segments ko ek global lock bhi chahiye taaki size 100 rahe
- Isme ReadWriteLock zaroori hai
@answer 2
@explain Striping contention kam karta hai par LRU ko per-segment bana deta hai. Total size phir bhi 100 se upar nahi jaata kyunki har segment apni 25 ki limit enforce karta hai, global lock ki zaroorat nahi. Trade-off: skewed keys pe ek segment jaldi bhar ke evict karta hai.
:::

::: quiz
@q Ek hot key expire hoti hai aur 200 threads ek saath miss karte hain. Read-through cache mein sabse achha fix?
@options
- Cache ka poora lock lekar loader chalao
- Har key ka ek in-flight future: pehla thread load kare, baaki usi future pe wait karein
- TTL hata do
- Miss pe exception do
@answer 2
@explain Ye cache stampede hai. Lock ke andar loader chalana DB call ke dauraan poora cache rok deta hai. Per-key future (`ConcurrentHashMap.putIfAbsent`) se DB pe ek hi query jaati hai aur baaki threads uska result share karte hain. TTL hatana stale data deta hai.
:::

::: quiz
@q Capacity 100 ka thread-safe LRU, 8 threads, har thread 500 alag-alag keys daalta hai (total 4000 unique). Sab threads join hone ke baad kya pakka hai?
@options
- size = 100 aur evictions = 3900
- size = 100, par evictions interleaving pe depend karte hain
- size 100 se zyada ho sakti hai
- evictions = 4000
@answer 1
@explain Har naya key full cache mein exactly ek entry nikalta hai. Pehle 100 inserts bina eviction ke, baaki 3900 mein har ek pe ek eviction. Ye kisi bhi order mein sach hai, isliye demo yahi aggregate print karta hai. Race hoti toh size 100 se upar ya count alag aata.
:::
