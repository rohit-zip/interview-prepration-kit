package ratelimit.config;

import java.time.Duration;
import java.util.Objects;

/**
 * Limits for one plan.
 * burst: token-bucket capacity (how many requests may arrive at once);
 * refillEvery: one token is earned per this much time;
 * quota: at most this many allowed requests inside any rolling quota window (see LimitConfig).
 */
public record PlanLimits(int burst, Duration refillEvery, int quota) {
    public PlanLimits {
        Objects.requireNonNull(refillEvery, "refillEvery");
        if (burst <= 0) throw new IllegalArgumentException("burst must be positive");
        if (refillEvery.toMillis() <= 0) throw new IllegalArgumentException("refillEvery must be at least 1 ms");
        if (quota <= 0) throw new IllegalArgumentException("quota must be positive");
    }
}
