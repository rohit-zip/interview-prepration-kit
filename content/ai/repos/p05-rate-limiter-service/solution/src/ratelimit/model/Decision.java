package ratelimit.model;

/**
 * The gateway's answer for one request. remaining = how many more requests would be allowed right now
 * (sent as X-RateLimit-Remaining); retryAfterSeconds = whole seconds to wait before a retry can succeed
 * (sent as Retry-After, 0 when allowed).
 */
public record Decision(boolean allowed, int remaining, long retryAfterSeconds) {
    public Decision {
        if (remaining < 0) throw new IllegalArgumentException("remaining must be >= 0");
        if (retryAfterSeconds < 0) throw new IllegalArgumentException("retryAfterSeconds must be >= 0");
    }

    public static Decision allow(int remaining) {
        return new Decision(true, remaining, 0);
    }

    public static Decision deny(long retryAfterSeconds) {
        return new Decision(false, 0, retryAfterSeconds);
    }
}
