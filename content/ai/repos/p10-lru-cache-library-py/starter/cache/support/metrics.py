"""A cost counter that tests read to check how much work an operation did."""

from __future__ import annotations


class Metrics:
    """Counts how many entries eviction had to look at to pick a victim.

    Only called while the cache holds its lock, so a plain int is enough.
    """

    def __init__(self) -> None:
        self._examined = 0

    def record_examined(self) -> None:
        self._examined += 1

    @property
    def examined(self) -> int:
        return self._examined

    def reset(self) -> None:
        self._examined = 0
