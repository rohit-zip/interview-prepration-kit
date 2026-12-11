package inventory.support;

import java.util.concurrent.atomic.AtomicLong;

/** Counts how many reservation records a query had to look at. Tests use it to check the cost of a query. */
public final class Metrics {
    private final AtomicLong reads = new AtomicLong();

    public void recordRead() {
        reads.incrementAndGet();
    }

    public long reads() {
        return reads.get();
    }

    public void reset() {
        reads.set(0);
    }
}
