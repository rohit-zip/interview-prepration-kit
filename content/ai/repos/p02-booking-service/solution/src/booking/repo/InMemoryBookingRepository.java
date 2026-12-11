package booking.repo;

import booking.model.Booking;
import booking.model.Room;
import booking.support.Metrics;

import java.time.Instant;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.TreeMap;

public final class InMemoryBookingRepository implements BookingRepository {
    private final Map<String, Room> rooms = new TreeMap<>();
    private final Map<Long, Booking> bookings = new HashMap<>();
    /** Active bookings per room, keyed by start. Active bookings of one room never overlap, so starts are unique. */
    private final Map<String, TreeMap<Instant, Booking>> activeByRoom = new HashMap<>();
    private final Metrics metrics;

    public InMemoryBookingRepository(Metrics metrics) {
        this.metrics = metrics;
    }

    @Override
    public void saveRoom(Room room) {
        rooms.put(room.id(), room);
    }

    @Override
    public Optional<Room> room(String roomId) {
        return Optional.ofNullable(rooms.get(roomId));
    }

    @Override
    public List<Room> rooms() {
        return List.copyOf(rooms.values());
    }

    @Override
    public void save(Booking booking) {
        Booking previous = bookings.put(booking.id(), booking);
        if (previous != null && previous.isActive()) {
            activeByRoom.get(previous.roomId()).remove(previous.start());
        }
        if (booking.isActive()) {
            activeByRoom.computeIfAbsent(booking.roomId(), k -> new TreeMap<>()).put(booking.start(), booking);
        }
    }

    @Override
    public Optional<Booking> booking(long id) {
        return Optional.ofNullable(bookings.get(id));
    }

    @Override
    public List<Booking> activeBookings(String roomId) {
        TreeMap<Instant, Booking> index = activeByRoom.get(roomId);
        return index == null ? List.of() : List.copyOf(index.values());
    }

    @Override
    public Optional<Booking> findConflict(String roomId, Instant start, Instant end) {
        TreeMap<Instant, Booking> index = activeByRoom.get(roomId);
        if (index == null) return Optional.empty();
        // Only the booking with the latest start before `end` can overlap: every earlier one also ends earlier,
        // because active bookings of a room do not overlap each other.
        Map.Entry<Instant, Booking> candidate = index.lowerEntry(end);
        if (candidate == null) return Optional.empty();
        metrics.recordExamined();
        Booking b = candidate.getValue();
        return b.overlaps(start, end) ? Optional.of(b) : Optional.empty();
    }
}
