package ratelimit.limiter;

import ratelimit.support.Metrics;

import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;

/**
 * Quota limiter: remembers the time of every allowed request in the last window. A request made at t counts while
 * now < t + window; at exactly t + window it has left the window.
 * Timestamps are recorded in time order (the clock never goes back).
 * Not thread-safe: RateLimiterService calls it while holding the client's lock.
 */
public final class SlidingWindowLog {
    private final Duration window;
    private final Metrics metrics;
    private final List<Instant> log = new ArrayList<>();

    public SlidingWindowLog(Duration window, Metrics metrics) {
        this.window = window;
        this.metrics = metrics;
    }

    /** Drops expired timestamps and returns how many requests are still inside the window. */
    public int count(Instant now) {
        Instant cutoff = now.minus(window);
        log.removeIf(ts -> {
            metrics.recordExamined();
            return ts.isBefore(cutoff);
        });
        return log.size();
    }

    public void record(Instant now) {
        log.add(now);
    }

    /**
     * How long until fewer than quota requests remain in the window. Call count(now) first.
     * With n requests inside, the (n - quota + 1)-th oldest has to leave.
     */
    public Duration timeUntilBelow(int quota, Instant now) {
        int mustLeave = log.size() - quota + 1;
        if (mustLeave <= 0) return Duration.ZERO;
        metrics.recordExamined();
        return Duration.between(now, log.get(mustLeave - 1).plus(window));
    }
}
