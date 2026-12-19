# Log Parser, Python (solution)

All 15 tests pass. From this folder:

```
python3 test_main.py
```

## What changed from the starter

1. **Part 1.**
   - The timestamp format used `%I` (hour on a 12-hour clock, 01-12) with no `%p`. Python's `strptime` then assumes
     AM without any warning: morning lines parsed, 13:00-23:59 lines failed with "does not match format" and were
     counted as malformed, and 12:xx lines silently became 00:xx, so time-range searches missed them. The format is
     now `%Y-%m-%d %H:%M:%S.%f`.
   - The error rate was `errors * 100 // requests`: floor division drops the decimals, so 1 error in 3 requests
     showed 33.0%. It is now `100 * errors / requests` (`/` is always true division in Python 3).
2. **Part 2.** `parse` remembers the current entry and collects the continuation lines that follow it (a line
   starting with a space or a tab, stripped). The entry is emitted with its `detail` when the next entry line, a
   malformed line or the end of the batch arrives. A continuation line with no current entry is malformed.
   `is_continuation` is `line.startswith((" ", "\t"))`, which is False for an empty string.
3. **Part 3.** Each service's `_ServiceLog` keeps a sorted tuple of its latencies (`sorted_cache`) and sets it to
   `None` in `add`, the only place a latency comes in. `sorted_latencies` sorts only when the cache is `None`, so
   repeated reports sort nothing and new lines re-sort only their own service.
