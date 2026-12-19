"""Entry: one stored value and when it was last used."""

from __future__ import annotations

from dataclasses import dataclass, replace
from typing import Generic

from .api import V


@dataclass(frozen=True, slots=True)
class Entry(Generic[V]):
    """One cached value and the logical time (a tick of LruCache's counter) it was last used. Immutable."""

    value: V
    last_used: int

    def touched(self, tick: int) -> Entry[V]:
        return replace(self, last_used=tick)
