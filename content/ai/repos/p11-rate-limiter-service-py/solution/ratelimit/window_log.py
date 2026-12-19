"""Quota limiter."""

from __future__ import annotations

from collections import deque
from datetime import datetime, timedelta

from ratelimit.support.metrics import Metrics


class SlidingWindowLog:
    """Remembers the time of every allowed request in the last window.

    A request made at t counts while now < t + window; at exactly t + window it has left the window.
    Timestamps are recorded in time order (the clock never goes back), so expired ones are always at the head.
    Not thread-safe: RateLimiterService calls it while holding the client's lock.
    """

    def __init__(self, window: timedelta, metrics: Metrics) -> None:
        self._window = window
        self._metrics = metrics
        self._log: deque[datetime] = deque()

    def __len__(self) -> int:
        return len(self._log)

    def count(self, now: datetime) -> int:
        """Drops expired timestamps and returns how many requests are still inside the window. Amortised O(1)."""
        cutoff = now - self._window
        while self._log:
            self._metrics.record_examined()
            if self._log[0] > cutoff:   # the oldest is still inside: so is everything after it
                break
            self._log.popleft()          # t has left the window once now >= t + window
        return len(self._log)

    def record(self, now: datetime) -> None:
        self._log.append(now)

    def time_until_below(self, quota: int, now: datetime) -> timedelta:
        """How long until fewer than quota requests remain in the window. Call count(now) first.

        With n requests inside, the (n - quota + 1)-th oldest has to leave.
        """
        must_leave = len(self._log) - quota + 1
        if must_leave <= 0:
            return timedelta(0)
        self._metrics.record_examined(must_leave)   # deque indexing walks from the nearer end
        return self._log[must_leave - 1] + self._window - now
