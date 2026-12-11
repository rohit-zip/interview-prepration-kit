package logs.support;

import java.util.concurrent.atomic.AtomicLong;

/** Counts sort work: how many sorts ran and how many latency values they sorted in total. Tests use it to check cost. */
public final class Metrics {
    private final AtomicLong sorts = new AtomicLong();
    private final AtomicLong sortedValues = new AtomicLong();

    public void recordSort(int values) {
        sorts.incrementAndGet();
        sortedValues.addAndGet(values);
    }

    public long sorts() {
        return sorts.get();
    }

    public long sortedValues() {
        return sortedValues.get();
    }

    public void reset() {
        sorts.set(0);
        sortedValues.set(0);
    }
}
