package matching.support;

import java.util.concurrent.atomic.AtomicLong;

/** Counts how many price levels the order book had to look at. Tests use it to check the cost of matching. */
public final class Metrics {
    private final AtomicLong visits = new AtomicLong();

    public void recordVisit() {
        visits.incrementAndGet();
    }

    public long visits() {
        return visits.get();
    }

    public void reset() {
        visits.set(0);
    }
}
