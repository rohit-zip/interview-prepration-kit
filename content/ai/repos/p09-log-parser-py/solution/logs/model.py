"""Log levels and one parsed log entry."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from enum import IntEnum


class Level(IntEnum):
    """Log levels, least to most severe. IntEnum, so WARN >= INFO is True."""

    DEBUG = 10
    INFO = 20
    WARN = 30
    ERROR = 40


@dataclass(frozen=True)
class LogEntry:
    """One parsed log entry.

    detail holds the entry's continuation lines (for example a stack trace), stripped of their leading
    whitespace; it is empty for a one-line entry. It is always stored as a tuple, so an entry never changes.
    """

    timestamp: datetime
    level: Level
    service: str
    latency_ms: int
    message: str
    detail: tuple[str, ...] = ()

    def __post_init__(self) -> None:
        if self.latency_ms < 0:
            raise ValueError("latency_ms must be >= 0")
        # Copy whatever sequence the caller passed: a list the caller keeps using cannot change this entry.
        object.__setattr__(self, "detail", tuple(self.detail))

    @property
    def is_error(self) -> bool:
        return self.level is Level.ERROR
