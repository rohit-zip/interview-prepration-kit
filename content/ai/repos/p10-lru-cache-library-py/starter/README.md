# LRU Cache Library, Python (starter)

A small, reusable in-memory cache library (a Python port of the Java practice repo). `Cache[K, V]` is the API;
`LruCache` holds at most `capacity` entries and, when full, drops the **least recently used** one ("used" = stored,
replaced, or read with a hit). It keeps hit, miss and eviction counters and tells a removal listener why each entry
left (`SIZE`, `EXPIRED`, `EXPLICIT`). `LoadingCache` wraps any `Cache` and calls a loader function on a miss.

Python 3.10+, standard library only.

## Layout

```
cache/
  __init__.py           re-exports the public API
  api.py                Cache (abstract base class), CacheStats, RemovalCause, RemovalListener
  loading.py            LoadingCache: read-through wrapper, loads on a miss
  lru.py                LruCache (the implementation)
  entry.py              Entry: one stored value (a frozen dataclass)
  support/
    clock.py            Clock protocol, SystemClock, ManualClock (time for tests)
    metrics.py          Metrics: counts the entries eviction looks at
test_main.py            hand-rolled test runner: PASS/FAIL per test, then a summary
```

## Run the tests

From this folder:

```
python3 test_main.py
```

Or open the folder in IntelliJ IDEA / PyCharm and run `test_main.py`. Right now 7 tests pass and 8 fail.

## Your task

1. **Part 1, bugs.** `get_refreshes_recency`, `hot_key_stays_cached` and `update_existing_key_does_not_evict` fail.
   Find the causes and fix them.
2. **Part 2, feature.** Per-entry time-to-live: `put(key, value, ttl=timedelta(...))` stores an entry that expires
   at `now + ttl` (now from the injected clock). An expired entry reads as a miss, is removed when it is read, and the
   listener hears `EXPIRED`. A `put` without a ttl stores an entry that never expires. Tests:
   `ttl_entry_expires_at_deadline`, `expired_entry_counts_as_miss_and_is_removed`, `plain_put_clears_old_ttl`.
3. **Part 3, performance.** A `put` into a full cache gets slower as the cache grows. Make eviction look at a constant
   number of entries (`eviction_examines_constant_entries`) without breaking any other test, including
   `lru_order_survives_mixed_operations`.

Keep the public API (`Cache`, `LruCache`'s constructor, `LoadingCache`) the same. Use the AI assistant, but read and
run everything it suggests.
