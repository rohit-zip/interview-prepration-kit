package booking;

import booking.model.Booking;
import booking.model.BookingStatus;
import booking.repo.InMemoryBookingRepository;
import booking.service.BookingConflictException;
import booking.service.BookingService;
import booking.support.Metrics;
import booking.support.MutableClock;

import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import java.util.NoSuchElementException;
import java.util.Objects;
import java.util.concurrent.atomic.AtomicInteger;

/** Plain-JDK test runner: prints PASS/FAIL per test and a summary. No JUnit needed. */
public final class TestMain {
    /** The office is in India; tests write times as office-local wall-clock times. */
    private static final ZoneId OFFICE = ZoneId.of("Asia/Kolkata");

    private static int passed;
    private static int failed;

    public static void main(String[] args) {
        // Basics
        test("book_succeeds_in_free_room", TestMain::bookSucceedsInFreeRoom);
        test("overlapping_booking_is_rejected", TestMain::overlappingBookingIsRejected);
        test("book_rejects_invalid_requests", TestMain::bookRejectsInvalidRequests);
        test("find_free_rooms_filters_by_capacity", TestMain::findFreeRoomsFiltersByCapacity);
        test("day_view_is_sorted_by_start", TestMain::dayViewIsSortedByStart);
        test("concurrent_bookings_of_one_slot_allow_one", TestMain::concurrentBookingsOfOneSlotAllowOne);
        // Part 1: bugs
        test("back_to_back_bookings_are_allowed", TestMain::backToBackBookingsAreAllowed);
        test("free_rooms_include_room_that_frees_up_at_start", TestMain::freeRoomsIncludeRoomThatFreesUpAtStart);
        test("day_view_uses_office_time_zone", TestMain::dayViewUsesOfficeTimeZone);
        // Part 2: cancellation policy
        test("cancel_until_two_hours_before_is_free", TestMain::cancelUntilTwoHoursBeforeIsFree);
        test("cancel_within_two_hours_is_late", TestMain::cancelWithinTwoHoursIsLate);
        test("cancel_frees_the_slot", TestMain::cancelFreesTheSlot);
        test("cancel_rejects_started_or_cancelled_booking", TestMain::cancelRejectsStartedOrCancelledBooking);
        // Part 3: performance
        test("find_free_rooms_examines_few_bookings", TestMain::findFreeRoomsExaminesFewBookings);
        test("find_free_rooms_checks_both_neighbours", TestMain::findFreeRoomsChecksBothNeighbours);

        System.out.println(passed + " passed, " + failed + " failed");
        if (failed > 0) System.exit(1);
    }

    // ---- fixture ----

    private record Fixture(MutableClock clock, Metrics metrics, BookingService service) {}

    /** Clock at Monday 2026-12-14 08:00 office time. The clock itself runs in UTC, like most servers. */
    private static Fixture fixture() {
        MutableClock clock = new MutableClock(at("2026-12-14T08:00"), ZoneOffset.UTC);
        Metrics metrics = new Metrics();
        BookingService service = new BookingService(clock, new InMemoryBookingRepository(metrics), OFFICE);
        service.addRoom("ROOM-A", "Banyan", 4);
        service.addRoom("ROOM-B", "Neem", 8);
        service.addRoom("ROOM-C", "Peepal", 12);
        return new Fixture(clock, metrics, service);
    }

    /** Office-local wall-clock time, e.g. "2026-12-14T10:00". */
    private static Instant at(String localDateTime) {
        return LocalDateTime.parse(localDateTime).atZone(OFFICE).toInstant();
    }

    private static List<String> starts(List<Booking> bookings) {
        List<String> out = new ArrayList<>();
        for (Booking b : bookings) out.add(LocalDateTime.ofInstant(b.start(), OFFICE).toString());
        return out;
    }

    // ---- basics ----

    private static void bookSucceedsInFreeRoom() {
        BookingService s = fixture().service();
        Booking b = s.book("ROOM-A", "team-alpha", at("2026-12-14T10:00"), at("2026-12-14T11:00"));
        assertEquals(BookingStatus.CONFIRMED, b.status(), "status");
        assertEquals(b, s.booking(b.id()), "stored booking");
    }

    private static void overlappingBookingIsRejected() {
        BookingService s = fixture().service();
        s.book("ROOM-A", "team-alpha", at("2026-12-14T10:00"), at("2026-12-14T11:00"));
        assertThrows(BookingConflictException.class,
                () -> s.book("ROOM-A", "team-beta", at("2026-12-14T10:30"), at("2026-12-14T11:30")));
        assertThrows(BookingConflictException.class,
                () -> s.book("ROOM-A", "team-beta", at("2026-12-14T09:00"), at("2026-12-14T12:00")));
        // The same slot in another room is fine.
        s.book("ROOM-B", "team-beta", at("2026-12-14T10:00"), at("2026-12-14T11:00"));
    }

    private static void bookRejectsInvalidRequests() {
        BookingService s = fixture().service();
        assertThrows(IllegalArgumentException.class,
                () -> s.book("ROOM-A", "team-alpha", at("2026-12-14T11:00"), at("2026-12-14T10:00")));
        assertThrows(IllegalArgumentException.class,
                () -> s.book("ROOM-A", "team-alpha", at("2026-12-14T10:00"), at("2026-12-14T10:00")));
        assertThrows(IllegalArgumentException.class,
                () -> s.book("ROOM-A", "team-alpha", at("2026-12-14T07:00"), at("2026-12-14T07:30")));
        assertThrows(NoSuchElementException.class,
                () -> s.book("ROOM-Z", "team-alpha", at("2026-12-14T10:00"), at("2026-12-14T11:00")));
    }

    private static void findFreeRoomsFiltersByCapacity() {
        BookingService s = fixture().service();
        s.book("ROOM-C", "all-hands-prep", at("2026-12-14T10:00"), at("2026-12-14T11:00"));
        assertEquals(List.of("ROOM-B"), s.findFreeRooms(at("2026-12-14T10:00"), at("2026-12-14T11:00"), 6),
                "rooms for 6 people at 10:00");
        assertEquals(List.of("ROOM-A", "ROOM-B", "ROOM-C"),
                s.findFreeRooms(at("2026-12-14T13:00"), at("2026-12-14T14:00"), 1), "rooms at 13:00");
    }

    private static void dayViewIsSortedByStart() {
        BookingService s = fixture().service();
        s.book("ROOM-B", "team-gamma", at("2026-12-14T16:00"), at("2026-12-14T17:00"));
        s.book("ROOM-B", "team-alpha", at("2026-12-14T09:00"), at("2026-12-14T09:30"));
        s.book("ROOM-B", "team-beta", at("2026-12-14T12:00"), at("2026-12-14T12:45"));
        s.book("ROOM-B", "team-beta", at("2026-12-16T12:00"), at("2026-12-16T12:45"));
        assertEquals(List.of("2026-12-14T09:00", "2026-12-14T12:00", "2026-12-14T16:00"),
                starts(s.dayView("ROOM-B", LocalDate.of(2026, 12, 14))), "ROOM-B on Dec 14");
    }

    private static void concurrentBookingsOfOneSlotAllowOne() throws InterruptedException {
        BookingService s = fixture().service();
        AtomicInteger ok = new AtomicInteger();
        AtomicInteger rejected = new AtomicInteger();
        Thread[] threads = new Thread[8];
        for (int i = 0; i < threads.length; i++) {
            String team = "team-" + i;
            threads[i] = new Thread(() -> {
                try {
                    s.book("ROOM-B", team, at("2026-12-14T14:00"), at("2026-12-14T15:00"));
                    ok.incrementAndGet();
                } catch (BookingConflictException e) {
                    rejected.incrementAndGet();
                }
            });
            threads[i].start();
        }
        for (Thread t : threads) t.join();
        assertEquals(1, ok.get(), "successful bookings");
        assertEquals(7, rejected.get(), "rejected bookings");
        assertEquals(1, s.dayView("ROOM-B", LocalDate.of(2026, 12, 14)).size(), "bookings in the room");
    }

    // ---- Part 1 ----

    private static void backToBackBookingsAreAllowed() {
        BookingService s = fixture().service();
        s.book("ROOM-A", "team-alpha", at("2026-12-14T10:00"), at("2026-12-14T11:00"));
        s.book("ROOM-A", "team-beta", at("2026-12-14T11:00"), at("2026-12-14T12:00"));    // starts as the first ends
        s.book("ROOM-A", "team-gamma", at("2026-12-14T09:00"), at("2026-12-14T10:00"));   // ends as the first starts
        assertEquals(3, s.dayView("ROOM-A", LocalDate.of(2026, 12, 14)).size(), "bookings in ROOM-A");
        assertThrows(BookingConflictException.class,
                () -> s.book("ROOM-A", "team-delta", at("2026-12-14T10:59"), at("2026-12-14T11:01")));
    }

    private static void freeRoomsIncludeRoomThatFreesUpAtStart() {
        BookingService s = fixture().service();
        s.book("ROOM-A", "team-alpha", at("2026-12-14T10:00"), at("2026-12-14T11:00"));   // ends at 11:00
        s.book("ROOM-B", "team-beta", at("2026-12-14T11:30"), at("2026-12-14T12:00"));    // starts at 11:30
        assertEquals(List.of("ROOM-A", "ROOM-B", "ROOM-C"),
                s.findFreeRooms(at("2026-12-14T11:00"), at("2026-12-14T11:30"), 1), "free rooms 11:00-11:30");
    }

    private static void dayViewUsesOfficeTimeZone() {
        BookingService s = fixture().service();
        s.book("ROOM-C", "team-alpha", at("2026-12-14T10:00"), at("2026-12-14T11:00"));
        s.book("ROOM-C", "team-alpha", at("2026-12-14T15:00"), at("2026-12-14T16:00"));
        s.book("ROOM-C", "us-sync", at("2026-12-15T05:00"), at("2026-12-15T05:45"));     // early call, office time
        s.book("ROOM-C", "team-beta", at("2026-12-15T10:00"), at("2026-12-15T11:00"));
        assertEquals(List.of("2026-12-14T10:00", "2026-12-14T15:00"),
                starts(s.dayView("ROOM-C", LocalDate.of(2026, 12, 14))), "ROOM-C on Dec 14");
        assertEquals(List.of("2026-12-15T05:00", "2026-12-15T10:00"),
                starts(s.dayView("ROOM-C", LocalDate.of(2026, 12, 15))), "ROOM-C on Dec 15");
    }

    // ---- Part 2 ----

    private static void cancelUntilTwoHoursBeforeIsFree() {
        Fixture f = fixture();
        BookingService s = f.service();
        Booking early = s.book("ROOM-A", "team-alpha", at("2026-12-14T15:00"), at("2026-12-14T16:00"));
        Booking edge = s.book("ROOM-B", "team-beta", at("2026-12-14T12:00"), at("2026-12-14T13:00"));
        assertEquals(BookingStatus.CANCELLED, s.cancel(early.id()).status(), "cancelled 7 hours before");
        f.clock().advance(Duration.ofHours(2));                                            // now 10:00
        assertEquals(BookingStatus.CANCELLED, s.cancel(edge.id()).status(), "cancelled exactly 2 hours before");
        assertEquals(BookingStatus.CANCELLED, s.booking(edge.id()).status(), "stored status");
    }

    private static void cancelWithinTwoHoursIsLate() {
        Fixture f = fixture();
        BookingService s = f.service();
        Booking b = s.book("ROOM-A", "team-alpha", at("2026-12-14T12:00"), at("2026-12-14T13:00"));
        f.clock().advance(Duration.ofMinutes(121));                                        // now 10:01
        assertEquals(BookingStatus.LATE_CANCEL, s.cancel(b.id()).status(), "cancelled 1h59m before");
        assertEquals(BookingStatus.LATE_CANCEL, s.booking(b.id()).status(), "stored status (kept for the record)");
    }

    private static void cancelFreesTheSlot() {
        Fixture f = fixture();
        BookingService s = f.service();
        Booking b = s.book("ROOM-A", "team-alpha", at("2026-12-14T10:30"), at("2026-12-14T11:30"));
        f.clock().advance(Duration.ofHours(1));                                            // now 09:00: a late cancel
        s.cancel(b.id());
        assertEquals(List.of("ROOM-A", "ROOM-B", "ROOM-C"),
                s.findFreeRooms(at("2026-12-14T10:30"), at("2026-12-14T11:30"), 1), "free rooms after cancel");
        assertEquals(List.of(), s.dayView("ROOM-A", LocalDate.of(2026, 12, 14)), "day view after cancel");
        Booking again = s.book("ROOM-A", "team-beta", at("2026-12-14T10:30"), at("2026-12-14T11:30"));
        assertEquals(List.of(again), s.dayView("ROOM-A", LocalDate.of(2026, 12, 14)), "day view after rebooking");
    }

    private static void cancelRejectsStartedOrCancelledBooking() {
        Fixture f = fixture();
        BookingService s = f.service();
        Booking once = s.book("ROOM-A", "team-alpha", at("2026-12-14T12:00"), at("2026-12-14T13:00"));
        Booking started = s.book("ROOM-B", "team-beta", at("2026-12-14T09:00"), at("2026-12-14T10:00"));
        s.cancel(once.id());
        assertThrows(IllegalStateException.class, () -> s.cancel(once.id()));
        assertThrows(NoSuchElementException.class, () -> s.cancel(999));
        f.clock().advance(Duration.ofHours(1));                                            // now 09:00
        assertThrows(IllegalStateException.class, () -> s.cancel(started.id()));
        assertEquals(BookingStatus.CONFIRMED, s.booking(started.id()).status(), "a started booking stays confirmed");
    }

    // ---- Part 3 ----

    private static void findFreeRoomsExaminesFewBookings() {
        Fixture f = fixture();
        BookingService s = f.service();
        int rooms = 20;
        for (int r = 0; r < rooms; r++) s.addRoom(String.format("BULK-%02d", r), "Pod " + r, 6);
        Instant base = at("2026-12-15T00:00");
        for (int r = 0; r < rooms; r++) {
            for (int h = 0; h < 200; h++) {                                                // 30-minute slot every hour
                Instant start = base.plus(Duration.ofHours(h));
                s.book(String.format("BULK-%02d", r), "team-" + h, start, start.plus(Duration.ofMinutes(30)));
            }
        }
        f.metrics().reset();
        int queries = 10;
        Instant from = base.plus(Duration.ofHours(100)).plus(Duration.ofMinutes(35));
        for (int q = 0; q < queries; q++) {
            List<String> free = s.findFreeRooms(from, from.plus(Duration.ofMinutes(20)), 6);
            assertEquals(rooms + 2, free.size(), "free rooms with 6+ seats (the pods, ROOM-B and ROOM-C)");
        }
        long examined = f.metrics().examined();
        long limit = 2L * (rooms + 2) * queries;                                      // 2 per room per query
        if (examined > limit) {
            throw new AssertionError(queries + " calls to findFreeRooms() examined " + examined
                    + " bookings; expected at most " + limit);
        }
    }

    private static void findFreeRoomsChecksBothNeighbours() {
        BookingService s = fixture().service();
        s.addRoom("ROOM-D", "Tulsi", 6);
        s.book("ROOM-A", "team-alpha", at("2026-12-14T09:00"), at("2026-12-14T10:30"));   // ends inside the query
        s.book("ROOM-A", "team-alpha", at("2026-12-14T11:00"), at("2026-12-14T12:00"));   // starts at the query's end
        s.book("ROOM-B", "team-beta", at("2026-12-14T10:15"), at("2026-12-14T10:45"));    // inside the query
        s.book("ROOM-C", "offsite-prep", at("2026-12-14T08:00"), at("2026-12-14T13:00")); // covers the query
        assertEquals(List.of("ROOM-D"),
                s.findFreeRooms(at("2026-12-14T10:00"), at("2026-12-14T11:00"), 1), "free rooms 10:00-11:00");
        assertEquals(List.of("ROOM-A", "ROOM-B", "ROOM-D"),
                s.findFreeRooms(at("2026-12-14T12:30"), at("2026-12-14T13:30"), 1), "free rooms 12:30-13:30");
    }

    // ---- tiny harness ----

    @FunctionalInterface
    private interface Body {
        void run() throws Exception;
    }

    private static void test(String name, Body body) {
        try {
            body.run();
            passed++;
            System.out.println("PASS " + name);
        } catch (Throwable t) {
            failed++;
            System.out.println("FAIL " + name + ": " + t);
        }
    }

    private static void assertEquals(Object expected, Object actual, String what) {
        if (!Objects.equals(expected, actual)) throw new AssertionError(what + ": expected " + expected + " but was " + actual);
    }

    private static void assertThrows(Class<? extends Throwable> type, Body body) {
        try {
            body.run();
        } catch (Throwable t) {
            if (type.isInstance(t)) return;
            throw new AssertionError("expected " + type.getSimpleName() + " but got " + t);
        }
        throw new AssertionError("expected " + type.getSimpleName() + " but nothing was thrown");
    }
}
