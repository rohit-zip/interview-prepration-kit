# Booking Service (solution)

All 15 tests pass:

```
javac -d out $(find src -name "*.java") && java -cp out booking.TestMain
```

## What changed from the starter

1. **Part 1.**
   - `Booking.overlaps` treated ranges as closed (`<=` / `>=`), so a booking that ends at 11:00 "overlapped" one that
     starts at 11:00. Bookings are half-open `[start, end)`: two ranges overlap only when each starts strictly before
     the other ends. One fix in the shared method repairs both `book()` and `findFreeRooms()`.
   - `dayView` turned each start into a date with `clock.getZone()`. The server clock runs in UTC, so a 05:00 office
     time booking (23:30 UTC the evening before) showed up on the previous day. It now uses the office `ZoneId`.
2. **Part 2.** `cancel()` rejects unknown, already-cancelled and already-started bookings, picks `CANCELLED` when
   `now <= start - 2h` and `LATE_CANCEL` otherwise, and saves the booking with its new status (records are
   immutable, so `withStatus` returns a copy that must be saved).
3. **Part 3.** The repository keeps a `TreeMap<Instant, Booking>` of active bookings per room, keyed by start, and
   updates it in `save()` (insert, and removal when a booking stops being active). Active bookings of a room never
   overlap, so `findConflict` only has to examine `lowerEntry(end)`, the booking with the latest start before the
   query's end: O(log n) and one record per room instead of a scan of every booking.
