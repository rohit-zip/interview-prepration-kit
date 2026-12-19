# LRU Cache Library, Python (solution)

All 15 tests pass. From this folder:

```
python3 test_main.py
```

## What changed from the starter

1. **Part 1.**
   - `get` called `e.touched(...)` and threw the result away. `Entry` is a frozen dataclass, so `touched` (built on
     `dataclasses.replace`) returns a **new** entry; the stored one kept its old tick and a key that was just read
     could still be evicted first. Both `get_refreshes_recency` and `hot_key_stays_cached` (the same bug, seen through
     `LoadingCache`) come from this. The fix stores the touched entry back (in the final version, `get` calls
     `move_to_end`).
   - `put` checked `len(entries) >= capacity` before looking at whether the key was already there, so replacing a
     value in a full cache evicted some other entry. A replace now never evicts.
2. **Part 2.** `Entry` carries an optional `expires_at` (None = never). `put(..., ttl=...)` rejects a zero or negative
   ttl and sets `expires_at = clock.now() + ttl`; a `put` without a ttl sets it to None, also on a replace. `get`
   treats `now >= expires_at` as expired: it removes the entry, counts a miss (not a hit, not an eviction) and calls
   the listener with `EXPIRED`. Time always comes from the injected clock (timezone-aware), never `datetime.now()`.
3. **Part 3.** Eviction used to scan every entry for the smallest tick (O(n) per put into a full cache). `LruCache`
   now keeps its entries in a `collections.OrderedDict` in recency order, least recent first: a hit or a replace calls
   `move_to_end(key)`, and eviction calls `popitem(last=False)`. Every operation is O(1). The tick counter is gone.
   A hand-rolled dict + doubly linked list with sentinels works too (see the topic page).
