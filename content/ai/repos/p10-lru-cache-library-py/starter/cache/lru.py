"""LruCache: a bounded cache that drops the least recently used entry when it is full."""

from __future__ import annotations

import threading
from datetime import timedelta

from .api import Cache, CacheStats, K, RemovalCause, RemovalListener, V, no_listener
from .entry import Entry
from .support.clock import Clock, SystemClock
from .support.metrics import Metrics


class LruCache(Cache[K, V]):
    """Holds at most ``capacity`` entries; when full, drops the least recently used one.

    "Used" means stored, replaced or read with a hit. Thread-safe: every public method takes the same
    lock. threading.Lock is not reentrant, so public methods never call each other while holding it.

    Each entry carries the tick at which it was last used; the counter goes up by one on every use,
    so the smallest tick is the least recently used entry.
    """

    def __init__(
        self,
        capacity: int,
        clock: Clock | None = None,
        metrics: Metrics | None = None,
        listener: RemovalListener[K, V] | None = None,
    ) -> None:
        if capacity <= 0:
            raise ValueError(f"capacity must be positive, was {capacity}")
        self._capacity = capacity
        self._clock = clock if clock is not None else SystemClock()
        self._metrics = metrics if metrics is not None else Metrics()
        self._listener = listener if listener is not None else no_listener
        self._entries: dict[K, Entry[V]] = {}
        self._lock = threading.Lock()
        self._tick = 0
        self._hits = 0
        self._misses = 0
        self._evictions = 0

    def get(self, key: K) -> V | None:
        _require_not_none(key, "key")
        with self._lock:
            e = self._entries.get(key)
            if e is None:
                self._misses += 1
                return None
            self._hits += 1
            e.touched(self._next_tick())
            return e.value

    def put(self, key: K, value: V, ttl: timedelta | None = None) -> None:
        _require_not_none(key, "key")
        _require_not_none(value, "value")
        if ttl is not None:
            raise NotImplementedError("TODO (Part 2): store the value with a per-entry time-to-live")
        with self._lock:
            if len(self._entries) >= self._capacity:
                self._evict_least_recently_used()
            self._entries[key] = Entry(value, self._next_tick())

    def invalidate(self, key: K) -> bool:
        _require_not_none(key, "key")
        with self._lock:
            e = self._entries.pop(key, None)
            if e is None:
                return False
            self._listener(key, e.value, RemovalCause.EXPLICIT)
            return True

    def __len__(self) -> int:
        with self._lock:
            return len(self._entries)

    def stats(self) -> CacheStats:
        with self._lock:
            return CacheStats(self._hits, self._misses, self._evictions)

    def _next_tick(self) -> int:
        # Caller holds the lock.
        self._tick += 1
        return self._tick

    def _evict_least_recently_used(self) -> None:
        # Caller holds the lock. Picks the entry with the smallest tick.
        def last_used(item: tuple[K, Entry[V]]) -> int:
            self._metrics.record_examined()
            return item[1].last_used

        key, victim = min(self._entries.items(), key=last_used)
        del self._entries[key]
        self._evictions += 1
        self._listener(key, victim.value, RemovalCause.SIZE)


def _require_not_none(x: object, what: str) -> None:
    if x is None:
        raise ValueError(f"{what} must not be None")
