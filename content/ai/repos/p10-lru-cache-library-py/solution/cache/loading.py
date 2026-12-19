"""LoadingCache: a read-through wrapper that calls a loader on a miss."""

from __future__ import annotations

import threading
from collections.abc import Callable
from typing import Generic

from .api import Cache, CacheStats, K, V


class LoadingCache(Generic[K, V]):
    """On a miss it calls the loader, stores the result and returns it."""

    def __init__(self, cache: Cache[K, V], loader: Callable[[K], V]) -> None:
        self._cache = cache
        self._loader = loader
        self._lock = threading.Lock()

    def get(self, key: K) -> V:
        """The cached value, or a freshly loaded one.

        One lock around the whole check-then-load, so concurrent callers load a key at most once.
        If the loader raises, nothing is cached and the exception reaches the caller.
        """
        with self._lock:
            cached = self._cache.get(key)
            if cached is not None:
                return cached
            loaded = self._loader(key)
            if loaded is None:
                raise ValueError(f"loader returned None for {key!r}")
            self._cache.put(key, loaded)
            return loaded

    def stats(self) -> CacheStats:
        return self._cache.stats()
