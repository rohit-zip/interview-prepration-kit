package ratelimit.config;

import ratelimit.model.Plan;

import java.time.Duration;
import java.util.EnumMap;
import java.util.Map;
import java.util.Objects;

/** Gateway-wide limit settings: the rolling quota window and the limits of every plan. */
public record LimitConfig(Duration quotaWindow, Map<Plan, PlanLimits> plans) {
    public LimitConfig {
        Objects.requireNonNull(quotaWindow, "quotaWindow");
        if (quotaWindow.toMillis() <= 0) throw new IllegalArgumentException("quotaWindow must be positive");
        for (Plan p : Plan.values()) {
            if (!plans.containsKey(p)) throw new IllegalArgumentException("no limits for plan " + p);
        }
        plans = Map.copyOf(new EnumMap<>(plans));
    }

    /** FREE: 5 at once, 1 more per second, 20 per minute. PRO: 10 at once, 5 per second, 100 per minute. */
    public static LimitConfig defaults() {
        return new LimitConfig(Duration.ofMinutes(1), Map.of(
                Plan.FREE, new PlanLimits(5, Duration.ofSeconds(1), 20),
                Plan.PRO, new PlanLimits(10, Duration.ofMillis(200), 100)));
    }

    public PlanLimits limits(Plan plan) {
        return plans.get(plan);
    }
}
