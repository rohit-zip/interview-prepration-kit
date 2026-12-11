# LRU Cache Library (starter)

A small, reusable in-memory cache library. `Cache<K, V>` is the API; `LruCache` holds at most `capacity` entries and,
when full, drops the **least recently used** one ("used" = stored, replaced, or read with a hit). It keeps hit, miss and
eviction counters and tells a `RemovalListener` why each entry left (`SIZE`, `EXPIRED`, `EXPLICIT`). `LoadingCache`
wraps any `Cache` and calls a loader function on a miss.

## Layout

```
src/cache/
  Cache.java              the public API (get, put, put with ttl, invalidate, size, stats)
  CacheStats.java         hits, misses, evictions (record)
  RemovalCause.java       SIZE, EXPIRED, EXPLICIT
  RemovalListener.java    callback for every entry that leaves the cache
  LoadingCache.java       read-through wrapper: loads on a miss
  lru/                    LruCache (the implementation) and Entry (one stored value)
  support/                MutableClock (time for tests), Metrics (counts entries eviction looks at)
  TestMain.java           plain-JDK test runner: PASS/FAIL per test, then a summary
```

## Run the tests

```
javac -d out $(find src -name "*.java") && java -cp out cache.TestMain
```

Or open this folder in IntelliJ IDEA, mark `src` as Sources Root and run `TestMain`.
Right now 7 tests pass and 8 fail.

## Your task

1. **Part 1, bugs.** `get_refreshes_recency`, `hot_key_stays_cached` and `update_existing_key_does_not_evict` fail.
   Find the causes and fix them.
2. **Part 2, feature.** Per-entry time-to-live: `put(key, value, ttl)` stores an entry that expires at
   `now + ttl` (now from the injected `Clock`). An expired entry reads as a miss, is removed when it is read, and the
   listener hears `EXPIRED`. A plain `put` stores an entry that never expires. Tests:
   `ttl_entry_expires_at_deadline`, `expired_entry_counts_as_miss_and_is_removed`, `plain_put_clears_old_ttl`.
3. **Part 3, performance.** A `put` into a full cache gets slower as the cache grows. Make eviction look at a constant
   number of entries (`eviction_examines_constant_entries`) without breaking any other test, including
   `lru_order_survives_mixed_operations`.

Keep the public API (`Cache`, `LruCache`'s constructors, `LoadingCache`) the same. Use the AI assistant, but read and
run everything it suggests.
