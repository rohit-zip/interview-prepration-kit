"""Hand-rolled test runner: prints PASS/FAIL per test and a summary. No pytest needed.

Run from this folder:  python3 test_main.py
"""

from __future__ import annotations

import sys
import threading
from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone

from cache import Cache, CacheStats, LoadingCache, LruCache, RemovalCause
from cache.support import ManualClock, Metrics

TESTS: list[Callable[[], None]] = []


def test(fn: Callable[[], None]) -> Callable[[], None]:
    """Registers a test; tests run in the order they are defined."""
    TESTS.append(fn)
    return fn


# ---- fixture ----

START = datetime(2026, 12, 11, 10, 0, tzinfo=timezone.utc)


@dataclass
class Fixture:
    clock: ManualClock
    metrics: Metrics
    removals: list[str]          # every listener call as "key CAUSE", in order
    cache: LruCache[str, str]


def fixture(capacity: int) -> Fixture:
    clock = ManualClock(START)
    metrics = Metrics()
    removals: list[str] = []

    def listener(key: str, value: str, cause: RemovalCause) -> None:
        removals.append(f"{key} {cause.name}")

    return Fixture(clock, metrics, removals, LruCache(capacity, clock, metrics, listener))


# ---- basics ----

@test
def get_returns_value_after_put() -> None:
    c: Cache[str, str] = fixture(3).cache
    c.put("a", "apple")
    c.put("b", "banana")
    assert_equal("apple", c.get("a"), "get(a)")
    assert_equal("banana", c.get("b"), "get(b)")
    assert_equal(2, len(c), "len")
    assert_equal(CacheStats(2, 0, 0), c.stats(), "stats")


@test
def missing_key_counts_as_miss() -> None:
    c = fixture(3).cache
    c.put("a", "apple")
    assert_equal(None, c.get("zzz"), "get(zzz)")
    c.get("a")
    assert_equal(CacheStats(1, 1, 0), c.stats(), "stats")


@test
def full_cache_evicts_oldest_put() -> None:
    f = fixture(2)
    c = f.cache
    c.put("a", "1")
    c.put("b", "2")
    c.put("c", "3")                                # full: a is the least recently used
    assert_equal(["a SIZE"], f.removals, "removals")
    assert_equal(2, len(c), "len")
    assert_equal(1, c.stats().evictions, "evictions")
    assert_equal("2", c.get("b"), "get(b)")
    assert_equal("3", c.get("c"), "get(c)")


@test
def invalidate_removes_and_notifies() -> None:
    f = fixture(3)
    c = f.cache
    c.put("a", "1")
    c.put("b", "2")
    assert_equal(True, c.invalidate("a"), "invalidate(a)")
    assert_equal(False, c.invalidate("a"), "second invalidate(a)")
    assert_equal(["a EXPLICIT"], f.removals, "removals")
    assert_equal(1, len(c), "len")
    assert_equal(0, c.stats().evictions, "an explicit removal is not an eviction")


@test
def capacity_must_be_positive() -> None:
    assert_raises(ValueError, lambda: LruCache(0))
    assert_raises(ValueError, lambda: LruCache(-5))


@test
def loading_cache_loads_once_per_key() -> None:
    loads = 0

    def loader(key: str) -> str:
        nonlocal loads
        loads += 1
        return key.upper()

    lc = LoadingCache(fixture(3).cache, loader)
    assert_equal("USER-1", lc.get("user-1"), "first get")
    assert_equal("USER-1", lc.get("user-1"), "second get")
    assert_equal(1, loads, "loader calls")
    assert_equal(CacheStats(1, 1, 0), lc.stats(), "stats")


@test
def concurrent_gets_load_each_key_once() -> None:
    loads = 0

    def loader(key: str) -> str:
        nonlocal loads
        loads += 1                                 # only ever runs under LoadingCache's lock
        return "v:" + key

    lc = LoadingCache(fixture(100).cache, loader)

    def worker() -> None:
        for i in range(1_000):
            lc.get(f"k{i % 10}")

    threads = [threading.Thread(target=worker) for _ in range(8)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    assert_equal(10, loads, "loader calls")
    assert_equal(CacheStats(7_990, 10, 0), lc.stats(), "stats")


# ---- Part 1: bugs ----

@test
def get_refreshes_recency() -> None:
    f = fixture(2)
    c = f.cache
    c.put("a", "1")
    c.put("b", "2")
    c.get("a")                                     # a is now more recent than b
    c.put("c", "3")
    assert_equal(["b SIZE"], f.removals, "removals")
    assert_equal("1", c.get("a"), "get(a)")


@test
def hot_key_stays_cached() -> None:
    home_loads = 0

    def loader(path: str) -> str:
        nonlocal home_loads
        if path == "/home":
            home_loads += 1
        return f"<html>{path}</html>"

    pages = LoadingCache(fixture(2).cache, loader)
    # Every other request is the home page; the rest are one-off pages.
    for i in range(10):
        pages.get("/home")
        pages.get(f"/item/{i}")
    assert_equal(1, home_loads, "loads of /home")
    assert_equal(CacheStats(9, 11, 9), pages.stats(), "stats")


@test
def update_existing_key_does_not_evict() -> None:
    f = fixture(3)
    c = f.cache
    c.put("a", "1")
    c.put("b", "2")
    c.put("c", "3")
    c.put("c", "3-new")                            # full, but c is already here: a replace, not an insert
    assert_equal([], f.removals, "removals")
    assert_equal(3, len(c), "len")
    assert_equal("1", c.get("a"), "get(a)")
    assert_equal("3-new", c.get("c"), "get(c)")


# ---- Part 2: per-entry TTL ----

@test
def ttl_entry_expires_at_deadline() -> None:
    f = fixture(3)
    c = f.cache
    c.put("otp", "4711", ttl=timedelta(minutes=10))
    f.clock.advance(timedelta(minutes=10) - timedelta(seconds=1))
    assert_equal("4711", c.get("otp"), "one second before the deadline")
    f.clock.advance(timedelta(seconds=1))          # exactly t + ttl: expired
    assert_equal(None, c.get("otp"), "at the deadline")
    assert_raises(ValueError, lambda: c.put("x", "1", ttl=timedelta(0)))
    assert_raises(ValueError, lambda: c.put("x", "1", ttl=timedelta(seconds=-1)))


@test
def expired_entry_counts_as_miss_and_is_removed() -> None:
    f = fixture(3)
    c = f.cache
    c.put("session", "s-1", ttl=timedelta(minutes=1))
    c.put("config", "v2")
    f.clock.advance(timedelta(minutes=5))
    assert_equal(None, c.get("session"), "get(session)")
    assert_equal("v2", c.get("config"), "entries without a ttl never expire")
    assert_equal(["session EXPIRED"], f.removals, "removals")
    assert_equal(1, len(c), "len")
    assert_equal(CacheStats(1, 1, 0), c.stats(), "stats (an expiry is a miss, not an eviction)")


@test
def plain_put_clears_old_ttl() -> None:
    f = fixture(3)
    c = f.cache
    c.put("rate", "1.00", ttl=timedelta(minutes=5))
    c.put("rate", "1.05")                          # replaced without a ttl: never expires
    f.clock.advance(timedelta(hours=1))
    assert_equal("1.05", c.get("rate"), "get(rate)")
    c.put("rate", "1.10", ttl=timedelta(minutes=5))  # and a ttl can be added back
    f.clock.advance(timedelta(minutes=5))
    assert_equal(None, c.get("rate"), "get(rate) after the new ttl")


# ---- Part 3: performance ----

@test
def eviction_examines_constant_entries() -> None:
    f = fixture(1_000)
    c = f.cache
    for i in range(1_000):
        c.put(f"k{i}", f"v{i}")
    f.metrics.reset()
    for i in range(1_000, 2_000):                  # every put evicts one entry
        c.put(f"k{i}", f"v{i}")
    examined = f.metrics.examined
    if examined > 2_000:
        raise AssertionError(f"1000 evictions examined {examined} entries; expected at most 2000")
    assert_equal(1_000, c.stats().evictions, "evictions")
    assert_equal(None, c.get("k999"), "get(k999)")
    assert_equal("v1000", c.get("k1000"), "get(k1000)")


@test
def lru_order_survives_mixed_operations() -> None:
    f = fixture(3)
    c = f.cache
    c.put("a", "1")
    c.put("b", "2")
    c.put("c", "3")                                # recency, newest first: c b a
    c.get("a")                                     # a c b
    c.put("b", "2b")                               # b a c
    c.invalidate("c")                              # b a
    c.put("d", "4", ttl=timedelta(minutes=5))      # d b a
    c.put("e", "5")                                # evicts a -> e d b
    f.clock.advance(timedelta(minutes=5))
    c.get("d")                                     # expired -> e b
    c.put("f", "6")                                # f e b
    c.put("g", "7")                                # evicts b -> g f e
    c.put("h", "8")                                # evicts e -> h g f
    assert_equal(["c EXPLICIT", "a SIZE", "d EXPIRED", "b SIZE", "e SIZE"], f.removals, "removals")
    assert_equal(CacheStats(1, 1, 3), c.stats(), "stats")
    assert_equal(3, len(c), "len")
    assert_equal("6", c.get("f"), "get(f)")
    assert_equal("7", c.get("g"), "get(g)")
    assert_equal("8", c.get("h"), "get(h)")


# ---- tiny harness ----

def assert_equal(expected: object, actual: object, what: str) -> None:
    if expected != actual:
        raise AssertionError(f"{what}: expected {expected!r} but was {actual!r}")


def assert_raises(error: type[BaseException], body: Callable[[], object]) -> None:
    try:
        body()
    except error:
        return
    except BaseException as e:
        raise AssertionError(f"expected {error.__name__} but got {type(e).__name__}: {e}") from e
    raise AssertionError(f"expected {error.__name__} but nothing was raised")


def main() -> int:
    passed = failed = 0
    for fn in TESTS:
        try:
            fn()
        except Exception as e:
            failed += 1
            print(f"FAIL {fn.__name__}: {type(e).__name__}: {e}")
        else:
            passed += 1
            print(f"PASS {fn.__name__}")
    print(f"{passed} passed, {failed} failed")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
