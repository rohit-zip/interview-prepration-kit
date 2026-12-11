package booking.repo;

import booking.model.Booking;
import booking.model.Room;
import booking.support.Metrics;

import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.TreeMap;

public final class InMemoryBookingRepository implements BookingRepository {
    private final Map<String, Room> rooms = new TreeMap<>();
    private final Map<Long, Booking> bookings = new LinkedHashMap<>();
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
        bookings.put(booking.id(), booking);
    }

    @Override
    public Optional<Booking> booking(long id) {
        return Optional.ofNullable(bookings.get(id));
    }

    @Override
    public List<Booking> activeBookings(String roomId) {
        List<Booking> out = new ArrayList<>();
        for (Booking b : bookings.values()) {
            if (b.roomId().equals(roomId) && b.isActive()) out.add(b);
        }
        out.sort(Comparator.comparing(Booking::start));
        return out;
    }

    @Override
    public Optional<Booking> findConflict(String roomId, Instant start, Instant end) {
        for (Booking b : bookings.values()) {
            metrics.recordExamined();
            if (b.roomId().equals(roomId) && b.isActive() && b.overlaps(start, end)) return Optional.of(b);
        }
        return Optional.empty();
    }
}
