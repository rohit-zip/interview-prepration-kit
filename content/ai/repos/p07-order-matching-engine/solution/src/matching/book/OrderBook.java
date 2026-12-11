package matching.book;

import matching.model.Order;
import matching.model.Side;
import matching.support.Metrics;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.NavigableMap;
import java.util.NoSuchElementException;
import java.util.Optional;
import java.util.TreeMap;

/**
 * The resting orders of one instrument, grouped into price levels. Each side keeps its levels sorted best first
 * (bids: highest price, asks: lowest price), so the best level is always the first entry. Not thread-safe on its own:
 * the engine locks around it.
 */
public final class OrderBook {
    // TreeMap compares keys with compareTo, so 100.0 and 100.00 are the same level.
    private final NavigableMap<BigDecimal, PriceLevel> bids = new TreeMap<>(Side.BUY.priceOrder());
    private final NavigableMap<BigDecimal, PriceLevel> asks = new TreeMap<>(Side.SELL.priceOrder());
    private final Map<Long, Order> byId = new HashMap<>();
    private final Metrics metrics;

    public OrderBook(Metrics metrics) {
        this.metrics = metrics;
    }

    /** Puts an order at the back of its price level. */
    public void add(Order order) {
        metrics.recordVisit();
        levels(order.side()).computeIfAbsent(order.price(), PriceLevel::new).add(order);
        byId.put(order.id(), order);
    }

    /** The order on this side that trades next (best price, then oldest), or null if the side is empty. */
    public Order peekBest(Side side) {
        PriceLevel best = bestLevel(side);
        return best == null ? null : best.first();
    }

    /** Removes the order peekBest returns, and its level if that level is now empty. */
    public void removeBest(Side side) {
        PriceLevel best = bestLevel(side);
        if (best == null) throw new NoSuchElementException("no " + side + " orders");
        Order gone = best.removeFirst();
        byId.remove(gone.id());
        if (best.isEmpty()) levels(side).remove(best.price());
    }

    /** Removes a resting order (or what is left of it). False if no order with this id is resting. */
    public boolean cancel(long orderId) {
        Order order = byId.remove(orderId);
        if (order == null) return false;
        metrics.recordVisit();
        NavigableMap<BigDecimal, PriceLevel> levels = levels(order.side());
        PriceLevel level = levels.get(order.price());
        level.remove(order);
        if (level.isEmpty()) levels.remove(level.price());
        return true;
    }

    public Optional<BigDecimal> bestPrice(Side side) {
        PriceLevel best = bestLevel(side);
        return best == null ? Optional.empty() : Optional.of(best.price());
    }

    /** Up to maxLevels levels of one side, best first. */
    public List<Level> depth(Side side, int maxLevels) {
        List<Level> out = new ArrayList<>();
        for (PriceLevel level : levels(side).values()) {
            if (out.size() == maxLevels) break;
            out.add(level.snapshot());
        }
        return out;
    }

    private PriceLevel bestLevel(Side side) {
        metrics.recordVisit();
        Map.Entry<BigDecimal, PriceLevel> first = levels(side).firstEntry();
        return first == null ? null : first.getValue();
    }

    private NavigableMap<BigDecimal, PriceLevel> levels(Side side) {
        return side == Side.BUY ? bids : asks;
    }
}
