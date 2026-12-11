package ratelimit.service;

import ratelimit.config.LimitConfig;
import ratelimit.config.PlanLimits;
import ratelimit.limiter.SlidingWindowLog;
import ratelimit.limiter.TokenBucket;
import ratelimit.model.Decision;
import ratelimit.model.Plan;
import ratelimit.support.Metrics;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Map;
import java.util.NoSuchElementException;
import java.util.Objects;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Per-client rate limiting for the API gateway. A request is allowed only if the client's token bucket has a token
 * (burst limit) AND its sliding window has room (quota). Each client has its own lock, so busy clients don't block
 * each other, and the check-then-take of both limiters is atomic for one client.
 */
public final class RateLimiterService {
    private final Clock clock;
    private final LimitConfig config;
    private final Metrics metrics;
    private final Map<String, ClientState> clients = new ConcurrentHashMap<>();

    /** Limiter state of one client. Guarded by synchronized (this). */
    private static final class ClientState {
        Plan plan;
        TokenBucket bucket;
        final SlidingWindowLog window;

        ClientState(Plan plan, TokenBucket bucket, SlidingWindowLog window) {
            this.plan = plan;
            this.bucket = bucket;
            this.window = window;
        }
    }

    public RateLimiterService(Clock clock, LimitConfig config, Metrics metrics) {
        this.clock = Objects.requireNonNull(clock, "clock");
        this.config = Objects.requireNonNull(config, "config");
        this.metrics = Objects.requireNonNull(metrics, "metrics");
    }

    /** Adds a client with a full bucket and an empty window. */
    public void register(String clientId, Plan plan) {
        Objects.requireNonNull(clientId, "clientId");
        Objects.requireNonNull(plan, "plan");
        PlanLimits limits = config.limits(plan);
        TokenBucket bucket = TokenBucket.full(limits.burst(), limits.refillEvery(), clock.instant());
        ClientState state = new ClientState(plan, bucket, new SlidingWindowLog(config.quotaWindow(), metrics));
        if (clients.putIfAbsent(clientId, state) != null) {
            throw new IllegalStateException("client already registered: " + clientId);
        }
    }

    public Plan plan(String clientId) {
        ClientState s = state(clientId);
        synchronized (s) {
            return s.plan;
        }
    }

    /** Decides one request of clientId. An allowed request uses one token and one quota slot. */
    public Decision allow(String clientId) {
        ClientState s = state(clientId);
        synchronized (s) {
            Instant now = clock.instant();
            PlanLimits limits = config.limits(s.plan);
            s.bucket.refill(now);
            int inWindow = s.window.count(now);
            boolean hasToken = s.bucket.tokens() > 0;
            boolean hasQuota = inWindow < limits.quota();
            if (hasToken && hasQuota) {
                s.bucket.take();
                s.window.record(now);
                return Decision.allow(Math.min(s.bucket.tokens(), limits.quota() - inWindow - 1));
            }
            Duration wait = Duration.ZERO;
            if (!hasToken) wait = max(wait, s.bucket.timeUntilNextToken(now));
            if (!hasQuota) wait = max(wait, s.window.timeUntilBelow(limits.quota(), now));
            return Decision.deny(ceilSeconds(wait));
        }
    }

    /**
     * Moves a client to another plan, effective immediately. Nothing is reset: tokens earned so far are settled at
     * the old rate, burst already used stays used (tokens = new burst - used, at least 0), and requests already in
     * the window still count against the new quota.
     */
    public void changePlan(String clientId, Plan newPlan) {
        Objects.requireNonNull(newPlan, "newPlan");
        ClientState s = state(clientId);
        synchronized (s) {
            Instant now = clock.instant();
            s.bucket.refill(now);                                  // settle at the old rate first
            int used = s.bucket.capacity() - s.bucket.tokens();
            PlanLimits to = config.limits(newPlan);
            int tokens = Math.max(0, to.burst() - used);
            s.bucket = new TokenBucket(to.burst(), to.refillEvery(), tokens, now);
            s.plan = newPlan;
        }
    }

    private ClientState state(String clientId) {
        ClientState s = clients.get(clientId);
        if (s == null) throw new NoSuchElementException("unknown client: " + clientId);
        return s;
    }

    private static Duration max(Duration a, Duration b) {
        return a.compareTo(b) >= 0 ? a : b;
    }

    private static long ceilSeconds(Duration d) {
        long millis = d.toMillis();
        return (millis + 999) / 1000;
    }
}
