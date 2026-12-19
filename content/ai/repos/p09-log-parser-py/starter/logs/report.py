"""Entry point: ingest batches of raw log lines, then ask for the per-service report or search entries."""

from __future__ import annotations

import threading
from collections.abc import Iterable, Sequence
from datetime import datetime

from logs.model import Level, LogEntry
from logs.parser import LogParser
from logs.stats import ServiceStats
from logs.store import LogStore


class ReportService:
    """ingest and report share one lock, so a report never sees half of a batch."""

    def __init__(self, parser: LogParser, store: LogStore) -> None:
        self._parser = parser
        self._store = store
        self._lock = threading.Lock()
        self._malformed = 0

    def ingest(self, lines: Iterable[str]) -> int:
        """Parses and stores a batch. Returns how many entries it added; malformed lines are counted, not raised."""
        with self._lock:
            result = self._parser.parse(lines)
            self._store.add_all(result.entries)
            self._malformed += result.malformed
            return len(result.entries)

    @property
    def malformed_lines(self) -> int:
        """Malformed lines seen across every batch so far."""
        with self._lock:
            return self._malformed

    def report(self) -> list[ServiceStats]:
        """One row per service, sorted by service name. Percentiles use the nearest-rank method."""
        with self._lock:
            rows = []
            for service in self._store.services():
                requests = self._store.requests(service)
                errors = self._store.errors(service)
                error_rate = errors * 100 // requests
                ordered = self._store.sorted_latencies(service)
                rows.append(ServiceStats(service, requests, errors, error_rate,
                                         percentile(ordered, 50), percentile(ordered, 95)))
            return rows

    def find(self, start: datetime, end: datetime, min_level: Level) -> list[LogEntry]:
        """Entries with start <= timestamp < end and a level of at least min_level, oldest first."""
        hits = [e for e in self._store.entries()
                if start <= e.timestamp < end and e.level >= min_level]
        return sorted(hits, key=lambda e: e.timestamp)


def percentile(ordered: Sequence[int], p: int) -> int:
    """Nearest rank: the smallest value with at least p% of the values at or below it. ordered must be non-empty."""
    rank = (p * len(ordered) + 99) // 100  # ceil(p / 100 * n) without floating point
    return ordered[max(rank, 1) - 1]
