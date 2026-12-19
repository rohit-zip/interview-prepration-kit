"""The public API: the Cache interface, its counters and removal notifications."""

from __future__ import annotations

from abc import ABC, abstractmethod
from collections.abc import Callable
from dataclasses import dataclass
from datetime import timedelta
from enum import Enum
from typing import Generic, TypeVar

K = TypeVar("K")
V = TypeVar("V")


class RemovalCause(Enum):
    """Why an entry left the cache."""

    SIZE = "SIZE"          # the cache was full and this was the least recently used entry
    EXPIRED = "EXPIRED"    # its time-to-live ran out
    EXPLICIT = "EXPLICIT"  # someone called invalidate(key)


# Called once for every entry that leaves the cache, as listener(key, value, cause).
# It runs while the cache holds its lock, so it must be quick and must not call back into the cache.
RemovalListener = Callable[[K, V, RemovalCause], None]


def no_listener(key: object, value: object, cause: RemovalCause) -> None:
    """A listener that ignores every removal."""


@dataclass(frozen=True)
class CacheStats:
    """Counters since the cache was created.

    evictions counts only entries dropped because the cache was full (RemovalCause.SIZE),
    not explicit invalidations or expiries.
    """

    hits: int
    misses: int
    evictions: int

    @property
    def requests(self) -> int:
        return self.hits + self.misses

    @property
    def hit_rate(self) -> float:
        """Fraction of reads that were hits; 1.0 when there were no reads yet."""
        return 1.0 if self.requests == 0 else self.hits / self.requests


class Cache(ABC, Generic[K, V]):
    """A bounded in-memory key-value cache. Keys and values must not be None (None means a miss).

    Implementations decide which entry to drop when the cache is full.
    """

    @abstractmethod
    def get(self, key: K) -> V | None:
        """The value for key, or None on a miss. A hit counts as a use of the entry."""

    @abstractmethod
    def put(self, key: K, value: V, ttl: timedelta | None = None) -> None:
        """Stores or replaces the value. Replacing a value is not a removal.

        With ttl=None the entry never expires, also when it replaces an entry that had a ttl.
        With a ttl, an entry stored at t expires at t + ttl: from then on it reads as a miss and is
        removed when it is read. ttl must be positive.
        """

    @abstractmethod
    def invalidate(self, key: K) -> bool:
        """Removes the entry. Returns False if there was nothing to remove."""

    @abstractmethod
    def __len__(self) -> int:
        """Number of stored entries. Expiry is lazy, so this may count an expired entry nobody has read yet."""

    @abstractmethod
    def stats(self) -> CacheStats:
        """A snapshot of the counters."""
