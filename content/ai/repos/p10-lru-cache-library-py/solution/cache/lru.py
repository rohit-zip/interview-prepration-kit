"""LruCache: a bounded cache that drops the least recently used entry when it is full."""

from __future__ import annotations

import threading
from collections import OrderedDict
from datetime import timedelta

from .api import Cache, CacheStats, K, RemovalCause, RemovalListener, V, no_listener
from .entry import Entry
from .support.clock import Clock, SystemClock
from .support.metrics import Metrics


class LruCache(Cache[K, V]):
    """Holds at most ``capacity`` entries; when full, drops the least recently used one.

    "Used" means stored, replaced or read with a hit. Thread-safe: every public method takes the same
    lock. threading.Lock is not reentrant, so public methods never call each other while holding it.

    Layout: an OrderedDict in recency order, least recent first. A hit or a replace moves the key to
    the end with move_to_end; eviction pops the first item. Every operation is O(1).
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
        self._entries: OrderedDict[K, Entry[V]] = OrderedDict()   # least recent first
        self._lock = threading.Lock()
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
            if e.is_expired(self._clock.now()):     # lazy expiry: removed when someone reads it
                del self._entries[key]
                self._misses += 1
                self._listener(key, e.value, RemovalCause.EXPIRED)
                return None
            self._hits += 1
            self._entries.move_to_end(key)          # the end is the most recent
            return e.value

    def put(self, key: K, value: V, ttl: timedelta | None = None) -> None:
        _require_not_none(key, "key")
        _require_not_none(value, "value")
        if ttl is not None and ttl <= timedelta(0):
            raise ValueError(f"ttl must be positive, was {ttl}")
        with self._lock:
            expires_at = None if ttl is None else self._clock.now() + ttl
            if key in self._entries:                # a replace: no eviction, the old deadline goes away
                self._entries[key] = Entry(value, expires_at)
                self._entries.move_to_end(key)      # assigning an existing key keeps its old position
                return
            if len(self._entries) >= self._capacity:
                self._evict_least_recently_used()
            self._entries[key] = Entry(value, expires_at)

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

    def _evict_least_recently_used(self) -> None:
        # Caller holds the lock. O(1): the least recent key is the first one.
        self._metrics.record_examined()
        key, victim = self._entries.popitem(last=False)
        self._evictions += 1
        self._listener(key, victim.value, RemovalCause.SIZE)


def _require_not_none(x: object, what: str) -> None:
    if x is None:
        raise ValueError(f"{what} must not be None")
