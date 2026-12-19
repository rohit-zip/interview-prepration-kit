"""Plans, the decision returned for one request, and the service's errors."""

from __future__ import annotations

from dataclasses import dataclass
from enum import Enum


class Plan(Enum):
    """The subscription plan of an API client. Each plan has its own limits in LimitConfig."""

    FREE = "free"
    PRO = "pro"


@dataclass(frozen=True)
class Decision:
    """The gateway's answer for one request.

    remaining: how many more requests would be allowed right now (sent as X-RateLimit-Remaining).
    retry_after_seconds: whole seconds to wait before a retry can succeed (sent as Retry-After, 0 when allowed).
    """

    allowed: bool
    remaining: int
    retry_after_seconds: int

    def __post_init__(self) -> None:
        if self.remaining < 0:
            raise ValueError("remaining must be >= 0")
        if self.retry_after_seconds < 0:
            raise ValueError("retry_after_seconds must be >= 0")

    @classmethod
    def allow(cls, remaining: int) -> Decision:
        return cls(True, remaining, 0)

    @classmethod
    def deny(cls, retry_after_seconds: int) -> Decision:
        return cls(False, 0, retry_after_seconds)


class UnknownClientError(LookupError):
    """Raised when a client id was never registered."""


class DuplicateClientError(ValueError):
    """Raised when a client id is registered twice."""
