package matching.model;

import java.math.BigDecimal;

/** One execution between a buy order and a sell order, at the resting order's price. */
public record Trade(long buyOrderId, long sellOrderId, BigDecimal price, int quantity) {}
