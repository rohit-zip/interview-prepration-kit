package matching.book;

import matching.model.Order;

import java.math.BigDecimal;
import java.util.ArrayDeque;

/** The orders resting at one price, in time priority: the order that arrived first is at the head and trades first. */
final class PriceLevel {
    private final BigDecimal price;
    private final ArrayDeque<Order> orders = new ArrayDeque<>();

    PriceLevel(BigDecimal price) {
        this.price = price;
    }

    BigDecimal price() {
        return price;
    }

    void add(Order order) {
        orders.addLast(order);
    }

    /** The order that trades next at this price, or null if the level is empty. */
    Order first() {
        return orders.peekFirst();
    }

    Order removeFirst() {
        return orders.removeFirst();
    }

    boolean remove(Order order) {
        return orders.remove(order);
    }

    boolean isEmpty() {
        return orders.isEmpty();
    }

    Level snapshot() {
        int qty = 0;
        for (Order o : orders) qty += o.remaining();
        return new Level(price, qty, orders.size());
    }
}
