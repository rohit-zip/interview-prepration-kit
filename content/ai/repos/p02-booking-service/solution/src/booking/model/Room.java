package booking.model;

import java.util.Objects;

/** A bookable meeting room. capacity: how many people it seats. */
public record Room(String id, String name, int capacity) {
    public Room {
        Objects.requireNonNull(id, "id");
        Objects.requireNonNull(name, "name");
        if (id.isBlank()) throw new IllegalArgumentException("id must not be blank");
        if (capacity <= 0) throw new IllegalArgumentException("capacity must be positive");
    }
}
