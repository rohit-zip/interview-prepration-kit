"""Per-client rate limiting for the API gateway."""

from __future__ import annotations

import threading
from dataclasses import dataclass, field
from datetime import timedelta

from ratelimit.config import LimitConfig
from ratelimit.model import Decision, DuplicateClientError, Plan, UnknownClientError
from ratelimit.support.clock import Clock
from ratelimit.support.metrics import Metrics
from ratelimit.token_bucket import TokenBucket
from ratelimit.window_log import SlidingWindowLog

_ONE_SECOND = timedelta(seconds=1)


@dataclass(eq=False)
class _ClientState:
    """Limiter state of one client. Every field is guarded by lock."""

    plan: Plan
    bucket: TokenBucket
    window: SlidingWindowLog
    lock: threading.Lock = field(default_factory=threading.Lock)


class RateLimiterService:
    """A request is allowed only if the client's token bucket has a token (burst limit) AND its sliding window
    has room (quota). Each client has its own lock, so busy clients don't block each other, and the
    check-then-take of both limiters is atomic for one client. The GIL does not make check-then-act atomic.
    """

    def __init__(self, clock: Clock, config: LimitConfig, metrics: Metrics) -> None:
        self._clock = clock
        self._config = config
        self._metrics = metrics
        self._clients: dict[str, _ClientState] = {}
        self._registry_lock = threading.Lock()   # guards check-then-insert in register()

    def register(self, client_id: str, plan: Plan) -> None:
        """Adds a client with a full bucket and an empty window."""
        limits = self._config.limits(plan)
        state = _ClientState(
            plan=plan,
            bucket=TokenBucket.full(limits.burst, limits.refill_every, self._clock.now()),
            window=SlidingWindowLog(self._config.quota_window, self._metrics),
        )
        with self._registry_lock:
            if client_id in self._clients:
                raise DuplicateClientError(f"client already registered: {client_id}")
            self._clients[client_id] = state

    def plan(self, client_id: str) -> Plan:
        s = self._state(client_id)
        with s.lock:
            return s.plan

    def allow(self, client_id: str) -> Decision:
        """Decides one request of client_id. An allowed request uses one token and one quota slot."""
        s = self._state(client_id)
        with s.lock:
            now = self._clock.now()
            limits = self._config.limits(s.plan)
            s.bucket.refill(now)
            in_window = s.window.count(now)
            has_token = s.bucket.tokens > 0
            has_quota = in_window < limits.quota
            if has_token and has_quota:
                s.bucket.take()
                s.window.record(now)
                return Decision.allow(min(s.bucket.tokens, limits.quota - in_window - 1))
            wait = timedelta(0)
            if not has_token:
                wait = max(wait, s.bucket.time_until_next_token(now))
            if not has_quota:
                wait = max(wait, s.window.time_until_below(limits.quota, now))
            return Decision.deny(_ceil_seconds(wait))

    def change_plan(self, client_id: str, new_plan: Plan) -> None:
        """Moves a client to another plan, effective immediately.

        Nothing is reset: tokens earned so far are settled at the old rate, burst already used stays used
        (tokens = new burst - used, at least 0), and requests already in the window still count against the
        new quota (allow() reads the quota of the current plan on every call).
        """
        to = self._config.limits(new_plan)
        s = self._state(client_id)
        with s.lock:
            now = self._clock.now()
            s.bucket.refill(now)                     # settle at the old rate first
            used = s.bucket.capacity - s.bucket.tokens
            s.bucket = TokenBucket(to.burst, to.refill_every, max(0, to.burst - used), now)
            s.plan = new_plan

    def _state(self, client_id: str) -> _ClientState:
        try:
            return self._clients[client_id]
        except KeyError:
            raise UnknownClientError(f"unknown client: {client_id}") from None


def _ceil_seconds(d: timedelta) -> int:
    """Whole seconds, rounded up: a client that waits this long is never early."""
    seconds, rest = divmod(d, _ONE_SECOND)
    return seconds + (1 if rest else 0)
