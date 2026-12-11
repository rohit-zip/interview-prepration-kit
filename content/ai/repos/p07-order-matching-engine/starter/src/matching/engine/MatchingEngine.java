package matching.engine;

import matching.book.Level;
import matching.book.OrderBook;
import matching.model.Order;
import matching.model.Side;
import matching.model.Trade;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;

/**
 * Price-time priority matching for one instrument. An incoming limit order trades against the best opposite price
 * first and, within a price, against the oldest order. Every trade happens at the resting order's price. Whatever is
 * left of the incoming order rests on the book. All public methods are synchronized: one lock for the whole book.
 */
public final class MatchingEngine {
    private final OrderBook book;
    private long nextId = 1;

    public MatchingEngine(OrderBook book) {
        this.book = book;
    }

    public synchronized SubmitResult submit(Side side, BigDecimal price, int quantity) {
        Order incoming = new Order(nextId, side, price, quantity);
        nextId++;
        Side opposite = side.opposite();
        List<Trade> trades = new ArrayList<>();
        while (!incoming.isFilled()) {
            Order resting = book.peekBest(opposite);
            if (resting == null || !side.crosses(incoming.price(), resting.price())) break;
            int qty = Math.min(incoming.remaining(), resting.remaining());
            trades.add(trade(incoming, resting, qty));
            incoming.fill(qty);
            if (qty == resting.remaining()) {
                book.removeBest(opposite);       // the resting order is used up
            }
            // otherwise the resting order stays at the front of its level for the next incoming order
        }
        if (!incoming.isFilled()) book.add(incoming);
        return new SubmitResult(incoming.id(), List.copyOf(trades), incoming.remaining());
    }

    /** Takes a resting order (or what is left of it) off the book. False if it is filled, cancelled or unknown. */
    public synchronized boolean cancel(long orderId) {
        throw new UnsupportedOperationException("TODO (Part 2): take a resting order off the book by id");
    }

    public synchronized Optional<BigDecimal> bestBid() {
        return book.bestPrice(Side.BUY);
    }

    public synchronized Optional<BigDecimal> bestAsk() {
        return book.bestPrice(Side.SELL);
    }

    /** Up to maxLevels price levels of one side, best first. */
    public synchronized List<Level> depth(Side side, int maxLevels) {
        return book.depth(side, maxLevels);
    }

    private static Trade trade(Order incoming, Order resting, int qty) {
        boolean incomingBuys = incoming.side() == Side.BUY;
        long buyId = incomingBuys ? incoming.id() : resting.id();
        long sellId = incomingBuys ? resting.id() : incoming.id();
        return new Trade(buyId, sellId, resting.price(), qty);
    }
}
