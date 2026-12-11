package booking.service;

import booking.model.Booking;
import booking.model.BookingStatus;
import booking.model.Room;
import booking.repo.BookingRepository;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.List;
import java.util.NoSuchElementException;
import java.util.Objects;
import java.util.concurrent.atomic.AtomicLong;

/**
 * Meeting-room bookings for one office. A booking holds a room for [start, end). Times are stored as Instants;
 * "a day" always means a day in the office's time zone. All public methods are synchronized: one lock keeps
 * check-then-act steps (is the room free? then book it) atomic.
 */
public final class BookingService {
    /** A booking can be cancelled for free until this long before it starts. */
    public static final Duration FREE_CANCELLATION_WINDOW = Duration.ofHours(2);

    private final Clock clock;
    private final BookingRepository repo;
    private final ZoneId officeZone;
    private final AtomicLong ids = new AtomicLong();

    public BookingService(Clock clock, BookingRepository repo, ZoneId officeZone) {
        this.clock = clock;
        this.repo = repo;
        this.officeZone = officeZone;
    }

    public synchronized void addRoom(String id, String name, int capacity) {
        repo.saveRoom(new Room(id, name, capacity));
    }

    /** Books the room for [start, end). Throws BookingConflictException if an active booking overlaps. */
    public synchronized Booking book(String roomId, String bookedBy, Instant start, Instant end) {
        requireRoom(roomId);
        Objects.requireNonNull(bookedBy, "bookedBy");
        Objects.requireNonNull(start, "start");
        Objects.requireNonNull(end, "end");
        if (!start.isBefore(end)) throw new IllegalArgumentException("start must be before end");
        if (start.isBefore(clock.instant())) throw new IllegalArgumentException("cannot book a slot in the past");
        Booking conflict = repo.findConflict(roomId, start, end).orElse(null);
        if (conflict != null) throw new BookingConflictException(conflict, officeZone);
        Booking booking = new Booking(ids.incrementAndGet(), roomId, bookedBy, start, end, BookingStatus.CONFIRMED);
        repo.save(booking);
        return booking;
    }

    public synchronized Booking booking(long id) {
        return repo.booking(id).orElseThrow(() -> new NoSuchElementException("Unknown booking " + id));
    }

    /**
     * Cancels a booking and frees its slot. Free (CANCELLED) until FREE_CANCELLATION_WINDOW before the start,
     * LATE_CANCEL after that. A booking that has started, or is already cancelled, cannot be cancelled.
     */
    public synchronized Booking cancel(long bookingId) {
        Booking b = booking(bookingId);
        if (!b.isActive()) throw new IllegalStateException("Booking " + bookingId + " is already " + b.status());
        Instant now = clock.instant();
        if (!now.isBefore(b.start())) throw new IllegalStateException("Booking " + bookingId + " has already started");
        boolean free = !now.isAfter(b.start().minus(FREE_CANCELLATION_WINDOW));
        Booking cancelled = b.withStatus(free ? BookingStatus.CANCELLED : BookingStatus.LATE_CANCEL);
        repo.save(cancelled);
        return cancelled;
    }

    /** Active bookings of a room that start on the given day (office time), sorted by start. */
    public synchronized List<Booking> dayView(String roomId, LocalDate day) {
        requireRoom(roomId);
        List<Booking> out = new ArrayList<>();
        for (Booking b : repo.activeBookings(roomId)) {
            if (LocalDate.ofInstant(b.start(), officeZone).equals(day)) out.add(b);
        }
        return out;
    }

    /** Ids of rooms with at least minCapacity seats and no active booking overlapping [start, end), sorted by id. */
    public synchronized List<String> findFreeRooms(Instant start, Instant end, int minCapacity) {
        if (!start.isBefore(end)) throw new IllegalArgumentException("start must be before end");
        List<String> free = new ArrayList<>();
        for (Room room : repo.rooms()) {
            if (room.capacity() >= minCapacity && repo.findConflict(room.id(), start, end).isEmpty()) {
                free.add(room.id());
            }
        }
        return free;
    }

    private void requireRoom(String roomId) {
        if (repo.room(roomId).isEmpty()) throw new NoSuchElementException("Unknown room " + roomId);
    }
}
