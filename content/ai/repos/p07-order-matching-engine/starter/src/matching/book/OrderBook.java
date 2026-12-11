package matching.book;

import matching.model.Order;
import matching.model.Side;
import matching.support.Metrics;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.NoSuchElementException;
import java.util.Optional;

/**
 * The resting orders of one instrument, grouped into price levels (one level per distinct price on each side).
 * The best level is the highest bid or the lowest ask. Not thread-safe on its own: the engine locks around it.
 */
public final class OrderBook {
    private final List<PriceLevel> bids = new ArrayList<>();
    private final List<PriceLevel> asks = new ArrayList<>();
    private final Metrics metrics;

    public OrderBook(Metrics metrics) {
        this.metrics = metrics;
    }

    /** Puts an order at the back of its price level. */
    public void add(Order order) {
        List<PriceLevel> levels = levels(order.side());
        PriceLevel level = null;
        for (PriceLevel l : levels) {
            metrics.recordVisit();
            if (l.price().compareTo(order.price()) == 0) {
                level = l;
                break;
            }
        }
        if (level == null) {
            level = new PriceLevel(order.price());
            levels.add(level);
        }
        level.add(order);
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
        best.removeFirst();
        if (best.isEmpty()) levels(side).remove(best);
    }

    public Optional<BigDecimal> bestPrice(Side side) {
        PriceLevel best = bestLevel(side);
        return best == null ? Optional.empty() : Optional.of(best.price());
    }

    /** Up to maxLevels levels of one side, best first. */
    public List<Level> depth(Side side, int maxLevels) {
        List<PriceLevel> sorted = new ArrayList<>(levels(side));
        Comparator<BigDecimal> order = side.priceOrder();
        sorted.sort((a, b) -> order.compare(a.price(), b.price()));
        List<Level> out = new ArrayList<>();
        for (PriceLevel level : sorted) {
            if (out.size() == maxLevels) break;
            out.add(level.snapshot());
        }
        return out;
    }

    private PriceLevel bestLevel(Side side) {
        Comparator<BigDecimal> order = side.priceOrder();
        PriceLevel best = null;
        for (PriceLevel level : levels(side)) {
            metrics.recordVisit();
            if (best == null || order.compare(level.price(), best.price()) < 0) best = level;
        }
        return best;
    }

    private List<PriceLevel> levels(Side side) {
        return side == Side.BUY ? bids : asks;
    }
}
