"""Burst limiter."""

from __future__ import annotations

from datetime import datetime, timedelta


class TokenBucket:
    """Holds up to capacity tokens, earns one token per refill_every, each allowed request takes one.

    Not thread-safe: RateLimiterService calls it while holding the client's lock.
    """

    def __init__(self, capacity: int, refill_every: timedelta, tokens: int, now: datetime) -> None:
        if not 0 <= tokens <= capacity:
            raise ValueError("tokens must be in [0, capacity]")
        self._capacity = capacity
        self._refill_every = refill_every
        self._tokens = tokens
        self._last_refill = now

    @classmethod
    def full(cls, capacity: int, refill_every: timedelta, now: datetime) -> TokenBucket:
        return cls(capacity, refill_every, capacity, now)

    @property
    def tokens(self) -> int:
        return self._tokens

    @property
    def capacity(self) -> int:
        return self._capacity

    def refill(self, now: datetime) -> None:
        """Adds the tokens earned since the last refill.

        last_refill only moves forward by whole refill intervals, so time that has not yet earned a full token
        is carried over to the next call instead of being lost.
        """
        elapsed = now - self._last_refill
        if elapsed <= timedelta(0):
            return
        earned = elapsed // self._refill_every   # timedelta // timedelta -> int
        if earned:
            self._tokens = min(self._capacity, self._tokens + earned)
            self._last_refill += earned * self._refill_every   # pay out whole intervals, keep the rest
        if self._tokens == self._capacity:
            self._last_refill = now   # a full bucket earns nothing: don't bank time while full

    def take(self) -> None:
        """Takes one token. Call refill(now) first and check tokens > 0."""
        if self._tokens == 0:
            raise RuntimeError("bucket is empty")
        self._tokens -= 1

    def time_until_next_token(self, now: datetime) -> timedelta:
        """How long until the next token arrives (zero if one is available). Call refill(now) first."""
        if self._tokens > 0:
            return timedelta(0)
        return max(timedelta(0), self._refill_every - (now - self._last_refill))
