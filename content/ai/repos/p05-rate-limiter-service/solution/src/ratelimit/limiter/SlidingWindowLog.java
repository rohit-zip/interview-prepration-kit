package ratelimit.limiter;

import ratelimit.support.Metrics;

import java.time.Duration;
import java.time.Instant;
import java.util.ArrayDeque;
import java.util.Deque;
import java.util.Iterator;

/**
 * Quota limiter: remembers the time of every allowed request in the last window. A request made at t counts while
 * now < t + window; at exactly t + window it has left the window.
 * Timestamps are recorded in time order (the clock never goes back), so expired ones are always at the head.
 * Not thread-safe: RateLimiterService calls it while holding the client's lock.
 */
public final class SlidingWindowLog {
    private final Duration window;
    private final Metrics metrics;
    private final Deque<Instant> log = new ArrayDeque<>();

    public SlidingWindowLog(Duration window, Metrics metrics) {
        this.window = window;
        this.metrics = metrics;
    }

    /** Drops expired timestamps and returns how many requests are still inside the window. Amortised O(1). */
    public int count(Instant now) {
        Instant cutoff = now.minus(window);
        while (!log.isEmpty()) {
            metrics.recordExamined();
            if (log.peekFirst().isAfter(cutoff)) break;   // the oldest is still inside: so is everything after it
            log.pollFirst();
        }
        return log.size();
    }

    public void record(Instant now) {
        log.addLast(now);
    }

    /**
     * How long until fewer than quota requests remain in the window. Call count(now) first.
     * With n requests inside, the (n - quota + 1)-th oldest has to leave.
     */
    public Duration timeUntilBelow(int quota, Instant now) {
        int mustLeave = log.size() - quota + 1;
        if (mustLeave <= 0) return Duration.ZERO;
        Iterator<Instant> it = log.iterator();
        Instant ts = null;
        for (int i = 0; i < mustLeave; i++) {
            metrics.recordExamined();
            ts = it.next();
        }
        return Duration.between(now, ts.plus(window));
    }
}
