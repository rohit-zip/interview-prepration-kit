package matching.model;

import java.math.BigDecimal;
import java.util.Objects;

/**
 * A limit order. The id comes from the engine's sequence counter, so a smaller id always means an earlier order.
 * quantity is what was asked for; remaining goes down as the order trades.
 */
public final class Order {
    private final long id;
    private final Side side;
    private final BigDecimal price;
    private final int quantity;
    private int remaining;

    public Order(long id, Side side, BigDecimal price, int quantity) {
        Objects.requireNonNull(side, "side");
        Objects.requireNonNull(price, "price");
        if (price.signum() <= 0) throw new IllegalArgumentException("price must be positive: " + price);
        if (price.stripTrailingZeros().scale() > 2) throw new IllegalArgumentException("price must be a multiple of 0.01: " + price);
        if (quantity <= 0) throw new IllegalArgumentException("quantity must be positive: " + quantity);
        this.id = id;
        this.side = side;
        this.price = price;
        this.quantity = quantity;
        this.remaining = quantity;
    }

    public long id() {
        return id;
    }

    public Side side() {
        return side;
    }

    public BigDecimal price() {
        return price;
    }

    public int quantity() {
        return quantity;
    }

    public int remaining() {
        return remaining;
    }

    public boolean isFilled() {
        return remaining == 0;
    }

    /** Records that qty units of this order traded. */
    public void fill(int qty) {
        if (qty <= 0 || qty > remaining) {
            throw new IllegalArgumentException("cannot fill " + qty + " of order " + id + " with " + remaining + " remaining");
        }
        remaining -= qty;
    }

    @Override
    public String toString() {
        return side + " #" + id + " " + remaining + "/" + quantity + " @ " + price;
    }
}
