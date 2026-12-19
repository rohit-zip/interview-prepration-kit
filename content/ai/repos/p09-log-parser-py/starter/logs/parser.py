"""Parses application log lines of the form

    2026-12-11 14:05:09.120 ERROR payments latency=230ms msg="card declined"

A line that does not match is counted as malformed and skipped; it never stops the batch. Blank lines are ignored.
"""

from __future__ import annotations

import re
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import datetime

from logs.model import Level, LogEntry

_LINE = re.compile(
    r'(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\.\d{3}) (\w+) ([a-z][a-z0-9-]*) latency=(\d+)ms msg="(.*)"'
)
_TIMESTAMP_FORMAT = "%Y-%m-%d %I:%M:%S.%f"


@dataclass(frozen=True)
class ParseResult:
    """What one batch of lines produced: the entries in input order and how many lines could not be parsed."""

    entries: tuple[LogEntry, ...]
    malformed: int


def is_continuation(line: str) -> bool:
    """A continuation line starts with a space or a tab."""
    raise NotImplementedError("TODO (Part 2): recognise continuation lines and attach them to the previous entry")


class LogParser:
    def parse(self, lines: Iterable[str]) -> ParseResult:
        entries: list[LogEntry] = []
        malformed = 0
        for line in lines:
            if not line.strip():
                continue
            entry = self._parse_line(line)
            if entry is not None:
                entries.append(entry)
            else:
                malformed += 1
        return ParseResult(tuple(entries), malformed)

    @staticmethod
    def _parse_line(line: str) -> LogEntry | None:
        m = _LINE.fullmatch(line)
        if m is None:
            return None
        stamp, level, service, latency, message = m.groups()
        try:
            return LogEntry(
                timestamp=datetime.strptime(stamp, _TIMESTAMP_FORMAT),
                level=Level[level],
                service=service,
                latency_ms=int(latency),
                message=message,
            )
        except (ValueError, KeyError):  # bad date, unknown level
            return None
