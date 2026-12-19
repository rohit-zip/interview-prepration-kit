"""Counts sort work: how many sorts ran and how many latency values they sorted in total."""

import threading


class Metrics:
    """Tests use these counters to check cost instead of timing anything."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._sorts = 0
        self._sorted_values = 0

    def record_sort(self, values: int) -> None:
        with self._lock:
            self._sorts += 1
            self._sorted_values += values

    @property
    def sorts(self) -> int:
        return self._sorts

    @property
    def sorted_values(self) -> int:
        return self._sorted_values

    def reset(self) -> None:
        with self._lock:
            self._sorts = 0
            self._sorted_values = 0
