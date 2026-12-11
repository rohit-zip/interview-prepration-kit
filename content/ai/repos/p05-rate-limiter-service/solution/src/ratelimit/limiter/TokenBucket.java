package ratelimit.limiter;

import java.time.Duration;
import java.time.Instant;

/**
 * Burst limiter: holds up to capacity tokens, earns one token per refillEvery, each allowed request takes one.
 * Not thread-safe: RateLimiterService calls it while holding the client's lock.
 */
public final class TokenBucket {
    private final int capacity;
    private final Duration refillEvery;
    private int tokens;
    private Instant lastRefill;

    public TokenBucket(int capacity, Duration refillEvery, int tokens, Instant now) {
        if (tokens < 0 || tokens > capacity) throw new IllegalArgumentException("tokens must be in [0, capacity]");
        this.capacity = capacity;
        this.refillEvery = refillEvery;
        this.tokens = tokens;
        this.lastRefill = now;
    }

    public static TokenBucket full(int capacity, Duration refillEvery, Instant now) {
        return new TokenBucket(capacity, refillEvery, capacity, now);
    }

    /**
     * Adds the tokens earned since the last refill. lastRefill only moves forward by whole refill intervals, so
     * time that has not yet earned a full token is carried over to the next call instead of being lost.
     */
    public void refill(Instant now) {
        long intervalMillis = refillEvery.toMillis();
        long elapsedMillis = Duration.between(lastRefill, now).toMillis();
        if (elapsedMillis <= 0) return;
        long earned = elapsedMillis / intervalMillis;
        if (earned > 0) {
            tokens = (int) Math.min(capacity, tokens + earned);
            lastRefill = lastRefill.plusMillis(earned * intervalMillis);
        }
        if (tokens == capacity) lastRefill = now;   // a full bucket earns nothing: don't bank time while full
    }

    public int tokens() {
        return tokens;
    }

    public int capacity() {
        return capacity;
    }

    /** Takes one token. Call refill(now) first and check tokens() > 0. */
    public void take() {
        if (tokens == 0) throw new IllegalStateException("bucket is empty");
        tokens--;
    }

    /** How long until the next token arrives (zero if one is available). Call refill(now) first. */
    public Duration timeUntilNextToken(Instant now) {
        if (tokens > 0) return Duration.ZERO;
        Duration wait = refillEvery.minus(Duration.between(lastRefill, now));
        return wait.isNegative() ? Duration.ZERO : wait;
    }
}
