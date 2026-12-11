# Booking Service (starter)

A meeting-room booking service for one office. Teams **book** a room for a time slot `[start, end)`, can **cancel**
it, look at a room's **day view**, and **find free rooms** for a slot. Times are stored as `Instant`s; a "day" means a
day in the office's time zone (`Asia/Kolkata` in the tests), while the server clock runs in UTC.

## Layout

```
src/booking/
  model/      Room, Booking (records), BookingStatus
  repo/       BookingRepository + InMemoryBookingRepository
  service/    BookingService (all business rules), BookingConflictException
  support/    MutableClock (time for tests), Metrics (counts bookings a conflict check examines)
  TestMain.java   plain-JDK test runner: PASS/FAIL per test, then a summary
```

## Run the tests

```
javac -d out $(find src -name "*.java") && java -cp out booking.TestMain
```

Or open this folder in IntelliJ IDEA, mark `src` as Sources Root and run `TestMain`.
Right now 7 tests pass and 8 fail.

## Your task

1. **Part 1, bugs.** `back_to_back_bookings_are_allowed`, `free_rooms_include_room_that_frees_up_at_start` and
   `day_view_uses_office_time_zone` fail. Find the causes and fix them.
2. **Part 2, feature.** Implement `BookingService.cancel(bookingId)`. Cancelling is free (`CANCELLED`) until
   `FREE_CANCELLATION_WINDOW` (2 hours) before the start; after that it is recorded as `LATE_CANCEL`. Either way the
   slot becomes free again and the booking stays on record with its new status. A booking that has already started,
   or is already cancelled, cannot be cancelled. Tests: `cancel_until_two_hours_before_is_free`,
   `cancel_within_two_hours_is_late`, `cancel_frees_the_slot`, `cancel_rejects_started_or_cancelled_booking`.
3. **Part 3, performance.** `findFreeRooms()` gets slower as bookings pile up: every conflict check scans every
   booking of every room. Make each conflict check examine at most a couple of bookings
   (`find_free_rooms_examines_few_bookings`) without breaking any other test, including
   `find_free_rooms_checks_both_neighbours`.

Keep the public API of `BookingService` the same. Use the AI assistant, but read and run everything it suggests.
