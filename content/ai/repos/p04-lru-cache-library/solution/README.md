# LRU Cache Library (solution)

All 15 tests pass:

```
javac -d out $(find src -name "*.java") && java -cp out cache.TestMain
```

## What changed from the starter

1. **Part 1.**
   - `get` called `e.touched(++tick)` and threw the result away. `Entry` is a record, so `touched` returns a **new**
     entry; the stored one kept its old tick and a key that was just read could still be evicted first. Both
     `get_refreshes_recency` and `hot_key_stays_cached` (the same bug, seen through `LoadingCache`) come from this.
     The fix stores the touched entry back (in the final version, `get` moves the node to the front of the list).
   - `put` checked `size >= capacity` before looking at whether the key was already there, so replacing a value in a
     full cache evicted some other entry. A replace now never evicts.
2. **Part 2.** Entries carry an optional `expiresAt` (null = never). `put(key, value, ttl)` rejects a zero or negative
   ttl and sets `expiresAt = clock.instant() + ttl`; a plain `put` sets it to null. `get` treats
   `now >= expiresAt` as expired: it removes the entry, counts a miss (not a hit, not an eviction) and notifies the
   listener with `EXPIRED`.
3. **Part 3.** Eviction used to scan every entry for the smallest tick (O(n) per put into a full cache). `LruCache` is
   now a `HashMap` from key to node plus a doubly linked list in recency order with head/tail sentinels: a hit or a
   replace moves the node to the front, eviction takes the node before the tail, and every removal path (eviction,
   `invalidate`, expiry) goes through one `remove` helper that unlinks the node and drops it from the map. Every
   operation is O(1). A `LinkedHashMap` built with `accessOrder = true` would work too.
