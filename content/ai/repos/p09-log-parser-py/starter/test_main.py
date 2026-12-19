"""Hand-rolled test runner (no pytest, no unittest): prints PASS/FAIL per test, then a summary.

Run from this folder:  python3 test_main.py
"""

from __future__ import annotations

import sys
from collections.abc import Callable
from datetime import datetime, timedelta

from logs.model import Level, LogEntry
from logs.parser import LogParser, is_continuation
from logs.report import ReportService
from logs.stats import ServiceStats
from logs.store import LogStore
from logs.support.metrics import Metrics

TESTS: list[Callable[[], None]] = []


def test(fn: Callable[[], None]) -> Callable[[], None]:
    """Registers a test; tests run in the order they are defined."""
    TESTS.append(fn)
    return fn


# ---- fixture ----

def fixture() -> tuple[Metrics, ReportService]:
    metrics = Metrics()
    return metrics, ReportService(LogParser(), LogStore(metrics))


def line(time: str, level: str, service: str, latency_ms: int, msg: str) -> str:
    """A well-formed line on 2026-12-11; time is "HH:MM:SS.mmm"."""
    return f'2026-12-11 {time} {level} {service} latency={latency_ms}ms msg="{msg}"'


def at(hour: int, minute: int, second: int, millis: int) -> datetime:
    return datetime(2026, 12, 11, hour, minute, second, millis * 1000)


DAY_START = at(0, 0, 0, 0)
DAY_END = DAY_START + timedelta(days=1)


def all_entries(logs: ReportService) -> list[LogEntry]:
    return logs.find(DAY_START, DAY_END, Level.DEBUG)


def stats(logs: ReportService, service: str) -> ServiceStats:
    for row in logs.report():
        if row.service == service:
            return row
    raise AssertionError(f"no report row for {service}")


def messages(entries: list[LogEntry]) -> list[str]:
    return [e.message for e in entries]


def bulk_lines() -> list[str]:
    """2,000 INFO lines for each of orders, payments and users, from 09:00:00 on, one per second."""
    lines = []
    services = ("orders", "payments", "users")
    for i in range(2_000):
        time = f"{9 + i // 3600:02d}:{i // 60 % 60:02d}:{i % 60:02d}.000"
        for s, service in enumerate(services):
            lines.append(line(time, "INFO", service, (i * 37 + s * 101) % 1000 + 1, "ok"))
    return lines


def assert_equal(expected: object, actual: object, what: str) -> None:
    if expected != actual:
        raise AssertionError(f"{what}: expected {expected!r} but was {actual!r}")


# ---- basics ----

@test
def parses_a_valid_line() -> None:
    _, logs = fixture()
    assert_equal(1, logs.ingest([line("09:15:02.250", "INFO", "orders", 42, "order created")]), "entries added")
    e = all_entries(logs)[0]
    assert_equal(at(9, 15, 2, 250), e.timestamp, "timestamp")
    assert_equal(Level.INFO, e.level, "level")
    assert_equal("orders", e.service, "service")
    assert_equal(42, e.latency_ms, "latency")
    assert_equal("order created", e.message, "message")
    assert_equal((), e.detail, "detail")


@test
def malformed_lines_are_counted_and_skipped() -> None:
    _, logs = fixture()
    added = logs.ingest([
        line("09:00:00.000", "INFO", "orders", 10, "first"),
        "starting worker pool",
        line("09:00:01.000", "FATAL", "orders", 10, "unknown level"),
        '2026-12-11 09:00:02.000 INFO orders latency=fastms msg="bad latency"',
        "2026-12-11 09:00:03.000 INFO orders latency=5ms msg=no quotes",
        line("09:00:04.000", "WARN", "orders", 20, "last"),
    ])
    assert_equal(2, added, "entries added")
    assert_equal(4, logs.malformed_lines, "malformed lines")
    logs.ingest(["garbage"])
    assert_equal(5, logs.malformed_lines, "malformed lines across batches")


@test
def blank_lines_are_ignored() -> None:
    _, logs = fixture()
    assert_equal(1, logs.ingest(["", "   ", line("10:00:00.000", "INFO", "users", 7, "login")]), "entries added")
    assert_equal(0, logs.malformed_lines, "malformed lines")


@test
def report_counts_requests_per_service() -> None:
    _, logs = fixture()
    logs.ingest([
        line("09:00:00.000", "INFO", "users", 30, "a"),
        line("09:00:01.000", "INFO", "orders", 10, "b"),
        line("09:00:02.000", "INFO", "payments", 50, "c"),
        line("09:00:03.000", "INFO", "orders", 20, "d"),
        line("09:00:04.000", "INFO", "payments", 70, "e"),
        line("09:00:05.000", "DEBUG", "orders", 30, "f"),
    ])
    assert_equal([
        "orders requests=3 errors=0 errorRate=0.0% p50=20ms p95=30ms",
        "payments requests=2 errors=0 errorRate=0.0% p50=50ms p95=70ms",
        "users requests=1 errors=0 errorRate=0.0% p50=30ms p95=30ms",
    ], [row.line() for row in logs.report()], "report")


@test
def percentiles_use_nearest_rank() -> None:
    _, logs = fixture()
    lines = []
    for i in range(20):
        value = ((i * 7) % 20 + 1) * 10  # 10..200, shuffled
        lines.append(line(f"10:00:{i:02d}.000", "INFO", "search", value, "q"))
    logs.ingest(lines)
    row = stats(logs, "search")
    assert_equal(100, row.p50_ms, "p50 of 10..200")
    assert_equal(190, row.p95_ms, "p95 of 10..200")


@test
def find_filters_by_level_and_half_open_range() -> None:
    _, logs = fixture()
    logs.ingest([
        line("09:00:00.000", "INFO", "orders", 10, "a"),
        line("10:00:00.000", "ERROR", "orders", 10, "c"),
        line("09:30:00.000", "WARN", "orders", 10, "b"),
        line("10:30:00.000", "ERROR", "orders", 10, "d"),
    ])
    assert_equal(["b", "c"], messages(logs.find(at(9, 30, 0, 0), at(10, 30, 0, 0), Level.WARN)),
                 "WARN+ from 09:30 (inclusive) to 10:30 (exclusive)")
    assert_equal(["c", "d"], messages(logs.find(at(9, 0, 0, 0), at(11, 0, 0, 0), Level.ERROR)), "ERROR only")


# ---- Part 1: bugs ----

@test
def parses_afternoon_timestamps() -> None:
    _, logs = fixture()
    logs.ingest([
        line("14:05:09.120", "ERROR", "payments", 230, "card declined"),
        line("23:59:59.999", "INFO", "payments", 15, "nightly sync"),
    ])
    assert_equal(0, logs.malformed_lines, "malformed lines")
    assert_equal([at(14, 5, 9, 120), at(23, 59, 59, 999)], [e.timestamp for e in all_entries(logs)], "timestamps")


@test
def time_range_finds_lunch_hour_entries() -> None:
    _, logs = fixture()
    logs.ingest([
        line("09:00:00.000", "INFO", "orders", 10, "morning"),
        line("11:58:00.000", "INFO", "orders", 10, "before noon"),
        line("12:00:30.000", "INFO", "orders", 10, "just after noon"),
        line("12:45:10.500", "WARN", "orders", 10, "lunch rush"),
    ])
    assert_equal(["just after noon", "lunch rush"], messages(logs.find(at(12, 0, 0, 0), at(13, 0, 0, 0), Level.INFO)),
                 "entries from 12:00 to 13:00")


@test
def error_rate_is_a_percentage() -> None:
    _, logs = fixture()
    logs.ingest([
        line("09:00:00.000", "INFO", "payments", 100, "ok"),
        line("09:00:01.000", "ERROR", "payments", 300, "card declined"),
        line("09:00:02.000", "INFO", "payments", 200, "ok"),
    ])
    assert_equal("payments requests=3 errors=1 errorRate=33.3% p50=200ms p95=300ms",
                 stats(logs, "payments").line(), "report row")


# ---- Part 2: multi-line entries ----

@test
def continuation_lines_are_recognised() -> None:
    assert_equal(True, is_continuation("\tat shop.pay.GatewayClient.charge(GatewayClient.java:88)"), "tab")
    assert_equal(True, is_continuation("    wrapped message text"), "spaces")
    assert_equal(False, is_continuation(line("09:00:00.000", "INFO", "orders", 10, "x")), "a normal line")
    assert_equal(False, is_continuation(""), "empty line")


@test
def stack_trace_attaches_to_previous_entry() -> None:
    _, logs = fixture()
    added = logs.ingest([
        line("10:00:00.000", "ERROR", "payments", 230, "charge failed"),
        "\tjava.net.SocketTimeoutException: read timed out",
        "\t\tat shop.pay.GatewayClient.charge(GatewayClient.java:88)",
        "\t\tat shop.pay.PaymentService.pay(PaymentService.java:41)",
        line("10:00:01.000", "INFO", "payments", 12, "retry scheduled"),
    ])
    assert_equal(2, added, "entries added")
    assert_equal(0, logs.malformed_lines, "malformed lines")
    entries = all_entries(logs)
    assert_equal((
        "java.net.SocketTimeoutException: read timed out",
        "at shop.pay.GatewayClient.charge(GatewayClient.java:88)",
        "at shop.pay.PaymentService.pay(PaymentService.java:41)",
    ), entries[0].detail, "stack trace of the error")
    assert_equal((), entries[1].detail, "detail of the next entry")
    assert_equal(2, stats(logs, "payments").requests, "requests")


@test
def orphan_continuation_lines_are_malformed() -> None:
    _, logs = fixture()
    added = logs.ingest([
        "\tat orphan.Start.main(Start.java:1)",  # nothing before it
        line("10:00:00.000", "ERROR", "orders", 40, "boom"),
        "\tat ok.Frame.run(Frame.java:2)",
        "this line is garbage",
        "\tat lost.Frame.run(Frame.java:3)",  # follows a malformed line
    ])
    assert_equal(1, added, "entries added")
    assert_equal(3, logs.malformed_lines, "malformed lines")
    assert_equal(("at ok.Frame.run(Frame.java:2)",), all_entries(logs)[0].detail, "detail")


# ---- Part 3: performance ----

@test
def repeated_reports_sort_each_service_once() -> None:
    metrics, logs = fixture()
    logs.ingest(bulk_lines())
    metrics.reset()
    first = logs.report()
    for i in range(49):
        assert_equal(first, logs.report(), f"report {i + 2}")
    if metrics.sorted_values > 6_000:
        raise AssertionError(f"50 reports over 6,000 latencies sorted {metrics.sorted_values} values; "
                             "expected at most 6000")


@test
def new_lines_resort_only_their_service() -> None:
    metrics, logs = fixture()
    logs.ingest(bulk_lines())
    logs.report()
    metrics.reset()
    logs.ingest([line(f"10:00:{i:02d}.000", "INFO", "payments", 5, "fast") for i in range(10)])
    logs.report()
    if metrics.sorted_values > 2_010:
        raise AssertionError(f"10 new payments lines made the next report sort {metrics.sorted_values} values; "
                             "expected at most 2010")


@test
def report_sees_lines_added_after_a_report() -> None:
    _, logs = fixture()
    logs.ingest([line(f"09:00:0{i}.000", "INFO", "payments", i * 100, "ok") for i in range(1, 6)])
    assert_equal(500, stats(logs, "payments").p95_ms, "p95 before")
    logs.ingest([line(f"09:01:0{i}.000", "INFO", "payments", 900, "slow") for i in range(1, 6)])
    after = stats(logs, "payments")
    assert_equal(10, after.requests, "requests after")
    assert_equal(500, after.p50_ms, "p50 after")
    assert_equal(900, after.p95_ms, "p95 after")


# ---- tiny harness ----

def main() -> int:
    passed = failed = 0
    for fn in TESTS:
        try:
            fn()
        except Exception as e:  # an AssertionError, or any exception the code under test raised
            failed += 1
            print(f"FAIL {fn.__name__}: {type(e).__name__}: {e}")
        else:
            passed += 1
            print(f"PASS {fn.__name__}")
    print(f"{passed} passed, {failed} failed")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
