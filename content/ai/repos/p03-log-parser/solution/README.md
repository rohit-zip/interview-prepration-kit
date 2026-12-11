# Log Parser (solution)

All 15 tests pass:

```
javac -d out $(find src -name "*.java") && java -cp out logs.TestMain
```

## What changed from the starter

1. **Part 1.**
   - The timestamp formatter used `hh` (clock hour of AM/PM, 1-12) and defaulted the missing AM/PM field to AM.
     Morning lines parsed, 13:00-23:59 lines failed ("Invalid value for ClockHourOfAmPm") and were counted as
     malformed, and 12:xx lines silently became 00:xx, so time-range searches missed them. It is now
     `DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss.SSS")`, with no AM/PM default.
   - The error rate was `errors / requests * 100` on two `int`s: integer division gives 0 before the multiplication.
     It is now `100.0 * errors / requests`.
2. **Part 2.** `parse` remembers the current entry and collects the continuation lines that follow it (a line
   starting with a space or a tab, stripped). The entry is emitted with its `detail` when the next entry line, a
   malformed line or the end of the batch arrives. A continuation line with no current entry is malformed.
3. **Part 3.** `LogStore` keeps a sorted copy of each service's latencies and clears it when that service gets a new
   entry. `sortedLatencies` sorts only when the copy is missing, so repeated reports sort nothing and new lines
   re-sort only their own service.
