package cache;

import cache.lru.LruCache;
import cache.support.Metrics;
import cache.support.MutableClock;

import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Objects;
import java.util.Optional;
import java.util.concurrent.atomic.AtomicInteger;

/** Plain-JDK test runner: prints PASS/FAIL per test and a summary. No JUnit needed. */
public final class TestMain {
    private static int passed;
    private static int failed;

    public static void main(String[] args) {
        // Basics
        test("get_returns_value_after_put", TestMain::getReturnsValueAfterPut);
        test("missing_key_counts_as_miss", TestMain::missingKeyCountsAsMiss);
        test("full_cache_evicts_oldest_put", TestMain::fullCacheEvictsOldestPut);
        test("invalidate_removes_and_notifies", TestMain::invalidateRemovesAndNotifies);
        test("capacity_must_be_positive", TestMain::capacityMustBePositive);
        test("loading_cache_loads_once_per_key", TestMain::loadingCacheLoadsOncePerKey);
        test("concurrent_gets_load_each_key_once", TestMain::concurrentGetsLoadEachKeyOnce);
        // Part 1: bugs
        test("get_refreshes_recency", TestMain::getRefreshesRecency);
        test("hot_key_stays_cached", TestMain::hotKeyStaysCached);
        test("update_existing_key_does_not_evict", TestMain::updateExistingKeyDoesNotEvict);
        // Part 2: per-entry TTL
        test("ttl_entry_expires_at_deadline", TestMain::ttlEntryExpiresAtDeadline);
        test("expired_entry_counts_as_miss_and_is_removed", TestMain::expiredEntryCountsAsMissAndIsRemoved);
        test("plain_put_clears_old_ttl", TestMain::plainPutClearsOldTtl);
        // Part 3: performance
        test("eviction_examines_constant_entries", TestMain::evictionExaminesConstantEntries);
        test("lru_order_survives_mixed_operations", TestMain::lruOrderSurvivesMixedOperations);

        System.out.println(passed + " passed, " + failed + " failed");
        if (failed > 0) System.exit(1);
    }

    // ---- fixture ----

    /** removals records every listener call as "key CAUSE", in order. */
    private record Fixture(MutableClock clock, Metrics metrics, List<String> removals, LruCache<String, String> cache) {}

    private static Fixture fixture(int capacity) {
        MutableClock clock = new MutableClock(Instant.parse("2026-12-11T10:00:00Z"), ZoneOffset.UTC);
        Metrics metrics = new Metrics();
        List<String> removals = Collections.synchronizedList(new ArrayList<>());
        RemovalListener<String, String> listener = (key, value, cause) -> removals.add(key + " " + cause);
        return new Fixture(clock, metrics, removals, new LruCache<>(capacity, clock, metrics, listener));
    }

    // ---- basics ----

    private static void getReturnsValueAfterPut() {
        Cache<String, String> c = fixture(3).cache();
        c.put("a", "apple");
        c.put("b", "banana");
        assertEquals(Optional.of("apple"), c.get("a"), "get(a)");
        assertEquals(Optional.of("banana"), c.get("b"), "get(b)");
        assertEquals(2, c.size(), "size");
        assertEquals(new CacheStats(2, 0, 0), c.stats(), "stats");
    }

    private static void missingKeyCountsAsMiss() {
        Cache<String, String> c = fixture(3).cache();
        c.put("a", "apple");
        assertEquals(Optional.empty(), c.get("zzz"), "get(zzz)");
        c.get("a");
        assertEquals(new CacheStats(1, 1, 0), c.stats(), "stats");
    }

    private static void fullCacheEvictsOldestPut() {
        Fixture f = fixture(2);
        Cache<String, String> c = f.cache();
        c.put("a", "1");
        c.put("b", "2");
        c.put("c", "3");                               // full: a is the least recently used
        assertEquals(List.of("a SIZE"), f.removals(), "removals");
        assertEquals(2, c.size(), "size");
        assertEquals(1L, c.stats().evictions(), "evictions");
        assertEquals(Optional.of("2"), c.get("b"), "get(b)");
        assertEquals(Optional.of("3"), c.get("c"), "get(c)");
    }

    private static void invalidateRemovesAndNotifies() {
        Fixture f = fixture(3);
        Cache<String, String> c = f.cache();
        c.put("a", "1");
        c.put("b", "2");
        assertEquals(true, c.invalidate("a"), "invalidate(a)");
        assertEquals(false, c.invalidate("a"), "second invalidate(a)");
        assertEquals(List.of("a EXPLICIT"), f.removals(), "removals");
        assertEquals(1, c.size(), "size");
        assertEquals(0L, c.stats().evictions(), "an explicit removal is not an eviction");
    }

    private static void capacityMustBePositive() {
        assertThrows(IllegalArgumentException.class, () -> new LruCache<String, String>(0));
        assertThrows(IllegalArgumentException.class, () -> new LruCache<String, String>(-5));
    }

    private static void loadingCacheLoadsOncePerKey() {
        AtomicInteger loads = new AtomicInteger();
        LoadingCache<String, String> lc = new LoadingCache<>(fixture(3).cache(), k -> {
            loads.incrementAndGet();
            return k.toUpperCase();
        });
        assertEquals("USER-1", lc.get("user-1"), "first get");
        assertEquals("USER-1", lc.get("user-1"), "second get");
        assertEquals(1, loads.get(), "loader calls");
        assertEquals(new CacheStats(1, 1, 0), lc.stats(), "stats");
    }

    private static void concurrentGetsLoadEachKeyOnce() throws InterruptedException {
        AtomicInteger loads = new AtomicInteger();
        LoadingCache<String, String> lc = new LoadingCache<>(fixture(100).cache(), k -> {
            loads.incrementAndGet();
            return "v:" + k;
        });
        Thread[] threads = new Thread[8];
        for (int t = 0; t < threads.length; t++) {
            threads[t] = new Thread(() -> {
                for (int i = 0; i < 1_000; i++) lc.get("k" + (i % 10));
            });
            threads[t].start();
        }
        for (Thread t : threads) t.join();
        assertEquals(10, loads.get(), "loader calls");
        assertEquals(new CacheStats(7_990, 10, 0), lc.stats(), "stats");
    }

    // ---- Part 1 ----

    private static void getRefreshesRecency() {
        Fixture f = fixture(2);
        Cache<String, String> c = f.cache();
        c.put("a", "1");
        c.put("b", "2");
        c.get("a");                                    // a is now more recent than b
        c.put("c", "3");
        assertEquals(List.of("b SIZE"), f.removals(), "removals");
        assertEquals(Optional.of("1"), c.get("a"), "get(a)");
    }

    private static void hotKeyStaysCached() {
        AtomicInteger homeLoads = new AtomicInteger();
        LoadingCache<String, String> pages = new LoadingCache<>(fixture(2).cache(), k -> {
            if (k.equals("/home")) homeLoads.incrementAndGet();
            return "<html>" + k + "</html>";
        });
        // Every other request is the home page; the rest are one-off pages.
        for (int i = 0; i < 10; i++) {
            pages.get("/home");
            pages.get("/item/" + i);
        }
        assertEquals(1, homeLoads.get(), "loads of /home");
        assertEquals(new CacheStats(9, 11, 9), pages.stats(), "stats");
    }

    private static void updateExistingKeyDoesNotEvict() {
        Fixture f = fixture(3);
        Cache<String, String> c = f.cache();
        c.put("a", "1");
        c.put("b", "2");
        c.put("c", "3");
        c.put("c", "3-new");                           // full, but c is already here: a replace, not an insert
        assertEquals(List.of(), f.removals(), "removals");
        assertEquals(3, c.size(), "size");
        assertEquals(Optional.of("1"), c.get("a"), "get(a)");
        assertEquals(Optional.of("3-new"), c.get("c"), "get(c)");
    }

    // ---- Part 2 ----

    private static void ttlEntryExpiresAtDeadline() {
        Fixture f = fixture(3);
        Cache<String, String> c = f.cache();
        c.put("otp", "4711", Duration.ofMinutes(10));
        f.clock().advance(Duration.ofMinutes(10).minusSeconds(1));
        assertEquals(Optional.of("4711"), c.get("otp"), "one second before the deadline");
        f.clock().advance(Duration.ofSeconds(1));      // exactly t + ttl: expired
        assertEquals(Optional.empty(), c.get("otp"), "at the deadline");
        assertThrows(IllegalArgumentException.class, () -> c.put("x", "1", Duration.ZERO));
        assertThrows(IllegalArgumentException.class, () -> c.put("x", "1", Duration.ofSeconds(-1)));
    }

    private static void expiredEntryCountsAsMissAndIsRemoved() {
        Fixture f = fixture(3);
        Cache<String, String> c = f.cache();
        c.put("session", "s-1", Duration.ofMinutes(1));
        c.put("config", "v2");
        f.clock().advance(Duration.ofMinutes(5));
        assertEquals(Optional.empty(), c.get("session"), "get(session)");
        assertEquals(Optional.of("v2"), c.get("config"), "entries without a ttl never expire");
        assertEquals(List.of("session EXPIRED"), f.removals(), "removals");
        assertEquals(1, c.size(), "size");
        assertEquals(new CacheStats(1, 1, 0), c.stats(), "stats (an expiry is a miss, not an eviction)");
    }

    private static void plainPutClearsOldTtl() {
        Fixture f = fixture(3);
        Cache<String, String> c = f.cache();
        c.put("rate", "1.00", Duration.ofMinutes(5));
        c.put("rate", "1.05");                         // replaced without a ttl: never expires
        f.clock().advance(Duration.ofHours(1));
        assertEquals(Optional.of("1.05"), c.get("rate"), "get(rate)");
        c.put("rate", "1.10", Duration.ofMinutes(5));  // and a ttl can be added back
        f.clock().advance(Duration.ofMinutes(5));
        assertEquals(Optional.empty(), c.get("rate"), "get(rate) after the new ttl");
    }

    // ---- Part 3 ----

    private static void evictionExaminesConstantEntries() {
        Fixture f = fixture(1_000);
        Cache<String, String> c = f.cache();
        for (int i = 0; i < 1_000; i++) c.put("k" + i, "v" + i);
        f.metrics().reset();
        for (int i = 1_000; i < 2_000; i++) c.put("k" + i, "v" + i);   // every put evicts one entry
        long examined = f.metrics().examined();
        if (examined > 2_000) {
            throw new AssertionError("1000 evictions examined " + examined + " entries; expected at most 2000");
        }
        assertEquals(1_000L, c.stats().evictions(), "evictions");
        assertEquals(Optional.empty(), c.get("k999"), "get(k999)");
        assertEquals(Optional.of("v1000"), c.get("k1000"), "get(k1000)");
    }

    private static void lruOrderSurvivesMixedOperations() {
        Fixture f = fixture(3);
        Cache<String, String> c = f.cache();
        c.put("a", "1");
        c.put("b", "2");
        c.put("c", "3");                               // recency, newest first: c b a
        c.get("a");                                    // a c b
        c.put("b", "2b");                              // b a c
        c.invalidate("c");                             // b a
        c.put("d", "4", Duration.ofMinutes(5));        // d b a
        c.put("e", "5");                               // evicts a -> e d b
        f.clock().advance(Duration.ofMinutes(5));
        c.get("d");                                    // expired -> e b
        c.put("f", "6");                               // f e b
        c.put("g", "7");                               // evicts b -> g f e
        c.put("h", "8");                               // evicts e -> h g f
        assertEquals(List.of("c EXPLICIT", "a SIZE", "d EXPIRED", "b SIZE", "e SIZE"), f.removals(), "removals");
        assertEquals(new CacheStats(1, 1, 3), c.stats(), "stats");
        assertEquals(3, c.size(), "size");
        assertEquals(Optional.of("6"), c.get("f"), "get(f)");
        assertEquals(Optional.of("7"), c.get("g"), "get(g)");
        assertEquals(Optional.of("8"), c.get("h"), "get(h)");
    }

    // ---- tiny harness ----

    @FunctionalInterface
    private interface Body {
        void run() throws Exception;
    }

    private static void test(String name, Body body) {
        try {
            body.run();
            passed++;
            System.out.println("PASS " + name);
        } catch (Throwable t) {
            failed++;
            System.out.println("FAIL " + name + ": " + t);
        }
    }

    private static void assertEquals(Object expected, Object actual, String what) {
        if (!Objects.equals(expected, actual)) throw new AssertionError(what + ": expected " + expected + " but was " + actual);
    }

    private static void assertThrows(Class<? extends Throwable> type, Body body) {
        try {
            body.run();
        } catch (Throwable t) {
            if (type.isInstance(t)) return;
            throw new AssertionError("expected " + type.getSimpleName() + " but got " + t);
        }
        throw new AssertionError("expected " + type.getSimpleName() + " but nothing was thrown");
    }
}
