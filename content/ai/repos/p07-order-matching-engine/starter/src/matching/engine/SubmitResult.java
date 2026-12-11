package matching.engine;

import matching.model.Trade;

import java.util.List;

/** What happened to a submitted order: its id, the trades it made, and how much of it now rests on the book. */
public record SubmitResult(long orderId, List<Trade> trades, int restingQty) {}
