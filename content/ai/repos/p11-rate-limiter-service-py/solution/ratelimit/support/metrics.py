"""Counts how many logged request timestamps the quota check had to look at. Tests use it to check its cost."""

from __future__ import annotations

import threading


class Metrics:
    def __init__(self) -> None:
        self._examined = 0
        self._lock = threading.Lock()   # shared by every client: += on an attribute is not atomic

    def record_examined(self, n: int = 1) -> None:
        with self._lock:
            self._examined += n

    @property
    def examined(self) -> int:
        with self._lock:
            return self._examined

    def reset(self) -> None:
        with self._lock:
            self._examined = 0
