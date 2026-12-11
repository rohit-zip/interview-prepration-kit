package inventory.model;

import java.time.Instant;

/** Units of one SKU held for an order until the order is confirmed, released or the hold expires. */
public record Reservation(long id, String orderId, String sku, int qty, Instant createdAt) {
    public Reservation {
        if (qty <= 0) throw new IllegalArgumentException("qty must be positive");
    }
}
