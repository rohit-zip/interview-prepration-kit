"""Parsed entries, plus per-service counters and latencies for the report."""

from __future__ import annotations

import threading
from collections.abc import Iterable
from dataclasses import dataclass, field

from logs.model import LogEntry
from logs.support.metrics import Metrics


@dataclass
class _ServiceLog:
    requests: int = 0
    errors: int = 0
    latencies: list[int] = field(default_factory=list)  # arrival order
    sorted_cache: tuple[int, ...] | None = None  # ascending copy of latencies; None when stale

    def add(self, entry: LogEntry) -> None:
        self.requests += 1
        if entry.is_error:
            self.errors += 1
        self.latencies.append(entry.latency_ms)
        self.sorted_cache = None


class LogStore:
    """Thread-safe: every public method holds the store's lock."""

    def __init__(self, metrics: Metrics) -> None:
        self._metrics = metrics
        self._lock = threading.Lock()
        self._entries: list[LogEntry] = []
        self._by_service: dict[str, _ServiceLog] = {}

    def add_all(self, batch: Iterable[LogEntry]) -> None:
        with self._lock:
            for entry in batch:
                self._entries.append(entry)
                self._by_service.setdefault(entry.service, _ServiceLog()).add(entry)

    def entries(self) -> tuple[LogEntry, ...]:
        """Every entry in the order it was added."""
        with self._lock:
            return tuple(self._entries)

    def services(self) -> list[str]:
        """Service names, sorted."""
        with self._lock:
            return sorted(self._by_service)

    def requests(self, service: str) -> int:
        with self._lock:
            return self._log(service).requests

    def errors(self, service: str) -> int:
        with self._lock:
            return self._log(service).errors

    def sorted_latencies(self, service: str) -> tuple[int, ...]:
        """The service's latencies in ascending order (a tuple, so callers cannot change it)."""
        with self._lock:
            log = self._log(service)
            if log.sorted_cache is None:  # sort only when new latencies arrived since the last sort
                log.sorted_cache = tuple(sorted(log.latencies))
                self._metrics.record_sort(len(log.sorted_cache))
            return log.sorted_cache

    def _log(self, service: str) -> _ServiceLog:
        try:
            return self._by_service[service]
        except KeyError:
            raise ValueError(f"unknown service {service}") from None
