package ratelimit.support;

import java.util.concurrent.atomic.AtomicLong;

/** Counts how many logged request timestamps the quota check had to look at. Tests use it to check its cost. */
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
