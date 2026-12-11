package router.support;

import java.util.concurrent.atomic.AtomicLong;

/** Counts how much matching work was done (routes tried or trie nodes visited). Tests use it to check the cost of match(). */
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
