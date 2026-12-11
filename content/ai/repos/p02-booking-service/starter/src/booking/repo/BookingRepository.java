package booking.repo;

import booking.model.Booking;
import booking.model.Room;

import java.time.Instant;
import java.util.List;
import java.util.Optional;

/** Storage for rooms and bookings. Not thread-safe on its own: the service locks around it. */
public interface BookingRepository {
    void saveRoom(Room room);

    Optional<Room> room(String roomId);

    /** All rooms, sorted by id. */
    List<Room> rooms();

    /** Inserts a booking, or replaces the stored booking with the same id (for example after a status change). */
    void save(Booking booking);

    Optional<Booking> booking(long id);

    /** Active (confirmed) bookings of one room, sorted by start. */
    List<Booking> activeBookings(String roomId);

    /** Some active booking of the room that overlaps [start, end), if there is one. */
    Optional<Booking> findConflict(String roomId, Instant start, Instant end);
}
