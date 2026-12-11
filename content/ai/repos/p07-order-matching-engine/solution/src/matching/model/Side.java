package matching.model;

import java.math.BigDecimal;
import java.util.Comparator;

public enum Side {
    BUY,
    SELL;

    public Side opposite() {
        return this == BUY ? SELL : BUY;
    }

    /** The order in which this side's prices trade: bids highest first, asks lowest first. */
    public Comparator<BigDecimal> priceOrder() {
        return this == BUY ? Comparator.reverseOrder() : Comparator.naturalOrder();
    }

    /** True if an incoming order on this side, with this limit, may trade against a resting order at restingPrice. */
    public boolean crosses(BigDecimal limit, BigDecimal restingPrice) {
        int cmp = limit.compareTo(restingPrice);
        return this == BUY ? cmp >= 0 : cmp <= 0;
    }
}
