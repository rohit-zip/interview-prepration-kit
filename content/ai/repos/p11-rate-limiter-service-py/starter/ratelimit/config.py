"""Limit settings: per-plan limits and the gateway-wide quota window."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import timedelta
from types import MappingProxyType
from typing import Mapping

from ratelimit.model import Plan


@dataclass(frozen=True)
class PlanLimits:
    """Limits for one plan.

    burst: token-bucket capacity (how many requests may arrive at once).
    refill_every: one token is earned per this much time.
    quota: at most this many allowed requests inside any rolling quota window (see LimitConfig).
    """

    burst: int
    refill_every: timedelta
    quota: int

    def __post_init__(self) -> None:
        if self.burst <= 0:
            raise ValueError("burst must be positive")
        if self.refill_every < timedelta(milliseconds=1):
            raise ValueError("refill_every must be at least 1 ms")
        if self.quota <= 0:
            raise ValueError("quota must be positive")


@dataclass(frozen=True)
class LimitConfig:
    """The rolling quota window and the limits of every plan."""

    quota_window: timedelta
    plans: Mapping[Plan, PlanLimits]

    def __post_init__(self) -> None:
        if self.quota_window <= timedelta(0):
            raise ValueError("quota_window must be positive")
        missing = [p.name for p in Plan if p not in self.plans]
        if missing:
            raise ValueError(f"no limits for plan(s) {', '.join(missing)}")
        # Freeze a private copy, so a caller changing its dict later cannot change the limits.
        object.__setattr__(self, "plans", MappingProxyType(dict(self.plans)))

    @classmethod
    def defaults(cls) -> LimitConfig:
        """FREE: 5 at once, 1 more per second, 20 per minute. PRO: 10 at once, 5 per second, 100 per minute."""
        return cls(
            quota_window=timedelta(minutes=1),
            plans={
                Plan.FREE: PlanLimits(burst=5, refill_every=timedelta(seconds=1), quota=20),
                Plan.PRO: PlanLimits(burst=10, refill_every=timedelta(milliseconds=200), quota=100),
            },
        )

    def limits(self, plan: Plan) -> PlanLimits:
        return self.plans[plan]
