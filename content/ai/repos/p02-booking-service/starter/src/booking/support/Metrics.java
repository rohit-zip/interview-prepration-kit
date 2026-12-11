package booking.support;

import java.util.concurrent.atomic.AtomicLong;

/** Counts how many booking records a conflict check had to look at. Tests use it to check the cost of a query. */
public final class Metrics {
    private final AtomicLong examined = new AtomicLong();

    public void recordExamined() {
        examined.incrementAndGet();
    }

    public long examined() {
        return examined.get();
    }

    public void reset() {
        examined.set(0);
    }
}
