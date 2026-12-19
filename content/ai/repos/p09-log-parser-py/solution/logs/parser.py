"""Parses application log lines of the form

    2026-12-11 14:05:09.120 ERROR payments latency=230ms msg="card declined"

A line that does not match is counted as malformed and skipped; it never stops the batch. Blank lines are ignored.
Lines that start with a space or a tab continue the previous entry (stack traces, wrapped messages).
"""

from __future__ import annotations

import re
from collections.abc import Iterable
from dataclasses import dataclass, replace
from datetime import datetime

from logs.model import Level, LogEntry

_LINE = re.compile(
    r'(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\.\d{3}) (\w+) ([a-z][a-z0-9-]*) latency=(\d+)ms msg="(.*)"'
)
_TIMESTAMP_FORMAT = "%Y-%m-%d %H:%M:%S.%f"


@dataclass(frozen=True)
class ParseResult:
    """What one batch of lines produced: the entries in input order and how many lines could not be parsed."""

    entries: tuple[LogEntry, ...]
    malformed: int


def is_continuation(line: str) -> bool:
    """A continuation line starts with a space or a tab."""
    return line.startswith((" ", "\t"))


class LogParser:
    def parse(self, lines: Iterable[str]) -> ParseResult:
        entries: list[LogEntry] = []
        malformed = 0
        current: LogEntry | None = None  # the entry that continuation lines attach to
        detail: list[str] = []
        for line in lines:
            if not line.strip():
                continue
            if is_continuation(line):
                if current is None:
                    malformed += 1  # nothing to attach to: first line, or right after a malformed line
                else:
                    detail.append(line.strip())
                continue
            if current is not None:
                entries.append(_with_detail(current, detail))
            detail = []
            current = self._parse_line(line)
            if current is None:
                malformed += 1
        if current is not None:
            entries.append(_with_detail(current, detail))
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


def _with_detail(entry: LogEntry, detail: list[str]) -> LogEntry:
    return replace(entry, detail=tuple(detail)) if detail else entry
