package cache.support;

import java.util.concurrent.atomic.AtomicLong;

/** Counts how many entries eviction had to look at to pick a victim. Tests use it to check the cost of a put. */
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
