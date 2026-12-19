"""Entry: one stored value and its optional deadline."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from typing import Generic

from .api import V


@dataclass(frozen=True, slots=True)
class Entry(Generic[V]):
    """One cached value and an optional deadline (None: never expires). Immutable."""

    value: V
    expires_at: datetime | None = None

    def is_expired(self, now: datetime) -> bool:
        """An entry stored at t with ttl d is expired from t + d on (inclusive)."""
        return self.expires_at is not None and now >= self.expires_at
