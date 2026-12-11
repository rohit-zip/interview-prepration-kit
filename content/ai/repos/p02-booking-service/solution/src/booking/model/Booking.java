package booking.model;

import java.time.Instant;
import java.util.Objects;

/** One room held by a team from start (inclusive) to end (exclusive). Records never change: see withStatus. */
public record Booking(long id, String roomId, String bookedBy, Instant start, Instant end, BookingStatus status) {
    public Booking {
        Objects.requireNonNull(roomId, "roomId");
        Objects.requireNonNull(bookedBy, "bookedBy");
        Objects.requireNonNull(start, "start");
        Objects.requireNonNull(end, "end");
        Objects.requireNonNull(status, "status");
        if (!start.isBefore(end)) throw new IllegalArgumentException("start must be before end");
    }

    /** Only confirmed bookings hold the room. */
    public boolean isActive() {
        return status == BookingStatus.CONFIRMED;
    }

    /**
     * Half-open ranges: [start, end) and [otherStart, otherEnd) overlap when each one starts before the other ends.
     * Touching ranges such as 10:00-11:00 and 11:00-12:00 do not overlap.
     */
    public boolean overlaps(Instant otherStart, Instant otherEnd) {
        return otherStart.isBefore(end) && otherEnd.isAfter(start);
    }

    public Booking withStatus(BookingStatus newStatus) {
        return new Booking(id, roomId, bookedBy, start, end, newStatus);
    }
}
