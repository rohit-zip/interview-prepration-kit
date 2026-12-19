# Log Parser, Python (starter)

The Python port of the Java Log Parser practice repo. It reads application log lines like

```
2026-12-11 14:05:09.120 ERROR payments latency=230ms msg="card declined"
```

parses them into entries and answers two questions: a **per-service report** (requests, errors, error rate as a
percentage with 1 decimal, p50/p95 latency by nearest rank) and **find** (entries in a time range `[start, end)` at or
above a level). A line that cannot be parsed is counted as malformed and skipped; it never stops a batch.

Python 3.10+, standard library only. No pytest, no pip install.

## Layout

```
test_main.py        hand-rolled test runner: PASS/FAIL per test, then a summary
logs/
  model.py          Level (IntEnum), LogEntry (frozen dataclass)
  parser.py         LogParser (one batch of raw lines -> ParseResult: entries + malformed count), is_continuation
  store.py          LogStore (all entries, plus per-service counters and latencies)
  report.py         ReportService (ingest, report, find), percentile
  stats.py          ServiceStats (one report row)
  support/
    metrics.py      Metrics (counts sorts and how many values they sorted)
```

## Run the tests

From this folder:

```
python3 test_main.py
```

Or open this folder in IntelliJ IDEA (Python plugin) or PyCharm and run `test_main.py`.
Right now 7 tests pass and 8 fail.

## Your task

1. **Part 1, bugs.** `parses_afternoon_timestamps`, `time_range_finds_lunch_hour_entries` and
   `error_rate_is_a_percentage` fail. Find the causes and fix them.
2. **Part 2, feature.** Multi-line entries: a line that starts with a space or a tab (a stack trace, a wrapped
   message) belongs to the previous entry and goes into its `detail`, stripped of the leading whitespace. A
   continuation line with no entry before it (the first line of a batch, or right after a malformed line) is
   malformed. Implement `is_continuation` in `logs/parser.py` and use it in `LogParser.parse`. Tests:
   `continuation_lines_are_recognised`, `stack_trace_attaches_to_previous_entry`,
   `orphan_continuation_lines_are_malformed`.
3. **Part 3, performance.** Every `report()` re-sorts every service's latencies. Repeated reports must not sort
   again (`repeated_reports_sort_each_service_once`), and new lines must only cost a re-sort of their own service
   (`new_lines_resort_only_their_service`), while `report_sees_lines_added_after_a_report` keeps passing.

Keep the public API of `ReportService` the same. Use the AI assistant, but read and run everything it suggests.
