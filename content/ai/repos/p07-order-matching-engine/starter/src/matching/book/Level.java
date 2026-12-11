package matching.book;

import java.math.BigDecimal;

/** A read-only view of one price level for depth queries: total remaining quantity and number of orders. */
public record Level(BigDecimal price, int quantity, int orders) {}
