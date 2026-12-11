package ratelimit;

import ratelimit.config.LimitConfig;
import ratelimit.config.PlanLimits;
import ratelimit.model.Decision;
import ratelimit.model.Plan;
import ratelimit.service.RateLimiterService;
import ratelimit.support.Metrics;
import ratelimit.support.MutableClock;

import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.Map;
import java.util.NoSuchElementException;
import java.util.Objects;
import java.util.concurrent.atomic.AtomicInteger;

/** Plain-JDK test runner: prints PASS/FAIL per test and a summary. No JUnit needed. */
public final class TestMain {
    private static int passed;
    private static int failed;

    public static void main(String[] args) {
        // Basics
        test("new_client_gets_full_burst", TestMain::newClientGetsFullBurst);
        test("bucket_refills_over_time", TestMain::bucketRefillsOverTime);
        test("denied_decision_has_retry_after", TestMain::deniedDecisionHasRetryAfter);
        test("full_bucket_does_not_bank_idle_time", TestMain::fullBucketDoesNotBankIdleTime);
        test("clients_are_limited_independently", TestMain::clientsAreLimitedIndependently);
        test("unknown_client_is_rejected", TestMain::unknownClientIsRejected);
        test("quota_caps_requests_per_window", TestMain::quotaCapsRequestsPerWindow);
        test("concurrent_requests_never_exceed_burst", TestMain::concurrentRequestsNeverExceedBurst);
        // Part 1: bugs
        test("partial_refill_is_kept", TestMain::partialRefillIsKept);
        test("steady_retry_client_is_not_starved", TestMain::steadyRetryClientIsNotStarved);
        test("quota_frees_up_exactly_at_window_end", TestMain::quotaFreesUpExactlyAtWindowEnd);
        // Part 2: plan changes
        test("upgrade_takes_effect_immediately", TestMain::upgradeTakesEffectImmediately);
        test("downgrade_keeps_used_burst", TestMain::downgradeKeepsUsedBurst);
        test("downgrade_keeps_used_quota", TestMain::downgradeKeepsUsedQuota);
        test("plan_change_settles_old_rate_first", TestMain::planChangeSettlesOldRateFirst);
        // Part 3: performance
        test("quota_check_is_amortised_constant", TestMain::quotaCheckIsAmortisedConstant);
        test("window_log_stays_correct_after_evictions", TestMain::windowLogStaysCorrectAfterEvictions);

        System.out.println(passed + " passed, " + failed + " failed");
        if (failed > 0) System.exit(1);
    }

    // ---- fixture ----

    private record Fixture(MutableClock clock, Metrics metrics, RateLimiterService limiter) {}

    private static Fixture fixture() {
        return fixture(LimitConfig.defaults());
    }

    private static Fixture fixture(LimitConfig config) {
        MutableClock clock = new MutableClock(Instant.parse("2026-12-11T10:00:00Z"), ZoneOffset.UTC);
        Metrics metrics = new Metrics();
        return new Fixture(clock, metrics, new RateLimiterService(clock, config, metrics));
    }

    /** Default limits: FREE burst 5, +1 token/s, 20 per minute. PRO burst 10, +1 token/200 ms, 100 per minute. */
    private static int allowedOutOf(RateLimiterService limiter, String clientId, int requests) {
        int ok = 0;
        for (int i = 0; i < requests; i++) if (limiter.allow(clientId).allowed()) ok++;
        return ok;
    }

    /** A FREE client spends its whole 20-per-minute quota: 5 at 10:00:00, then one per second until 10:00:15. */
    private static void useWholeFreeQuota(Fixture f, String clientId) {
        assertEquals(5, allowedOutOf(f.limiter(), clientId, 5), "burst at 10:00:00");
        for (int i = 1; i <= 15; i++) {
            f.clock().advance(Duration.ofSeconds(1));
            assertEquals(true, f.limiter().allow(clientId).allowed(), "paced request " + i);
        }
    }

    // ---- basics ----

    private static void newClientGetsFullBurst() {
        RateLimiterService rl = fixture().limiter();
        rl.register("client-a", Plan.FREE);
        for (int expectedRemaining = 4; expectedRemaining >= 0; expectedRemaining--) {
            assertEquals(Decision.allow(expectedRemaining), rl.allow("client-a"), "request within the burst");
        }
        Decision sixth = rl.allow("client-a");
        assertEquals(false, sixth.allowed(), "sixth request allowed");
        assertEquals(0, sixth.remaining(), "remaining when denied");
    }

    private static void bucketRefillsOverTime() {
        Fixture f = fixture();
        f.limiter().register("client-a", Plan.FREE);
        allowedOutOf(f.limiter(), "client-a", 5);
        f.clock().advance(Duration.ofSeconds(3));
        assertEquals(3, allowedOutOf(f.limiter(), "client-a", 10), "allowed after 3 seconds");
    }

    private static void deniedDecisionHasRetryAfter() {
        Fixture f = fixture();
        f.limiter().register("client-a", Plan.FREE);
        allowedOutOf(f.limiter(), "client-a", 5);
        assertEquals(Decision.deny(1), f.limiter().allow("client-a"), "decision with an empty bucket");
        f.limiter().register("client-p", Plan.PRO);
        allowedOutOf(f.limiter(), "client-p", 10);
        assertEquals(Decision.deny(1), f.limiter().allow("client-p"), "PRO waits 200 ms, rounded up to 1 s");
    }

    private static void fullBucketDoesNotBankIdleTime() {
        Fixture f = fixture();
        f.limiter().register("client-a", Plan.FREE);
        f.clock().advance(Duration.ofMillis(10_500));        // idle with a full bucket: nothing more to earn
        assertEquals(5, allowedOutOf(f.limiter(), "client-a", 6), "burst after idling");
        f.clock().advance(Duration.ofMillis(500));
        assertEquals(false, f.limiter().allow("client-a").allowed(), "allowed 0.5 s after emptying the bucket");
    }

    private static void clientsAreLimitedIndependently() {
        RateLimiterService rl = fixture().limiter();
        rl.register("client-a", Plan.FREE);
        rl.register("client-b", Plan.FREE);
        rl.register("client-p", Plan.PRO);
        assertEquals(5, allowedOutOf(rl, "client-a", 8), "client-a");
        assertEquals(5, allowedOutOf(rl, "client-b", 8), "client-b after client-a used its burst");
        assertEquals(10, allowedOutOf(rl, "client-p", 12), "PRO client");
    }

    private static void unknownClientIsRejected() {
        RateLimiterService rl = fixture().limiter();
        rl.register("client-a", Plan.FREE);
        assertThrows(NoSuchElementException.class, () -> rl.allow("client-x"));
        assertThrows(IllegalStateException.class, () -> rl.register("client-a", Plan.PRO));
    }

    private static void quotaCapsRequestsPerWindow() {
        Fixture f = fixture();
        f.limiter().register("client-a", Plan.FREE);
        useWholeFreeQuota(f, "client-a");
        f.clock().advance(Duration.ofSeconds(1));   // 10:00:16: a token is ready, the quota is not
        assertEquals(Decision.deny(44), f.limiter().allow("client-a"), "21st request in the minute");
    }

    private static void concurrentRequestsNeverExceedBurst() throws InterruptedException {
        RateLimiterService rl = fixture().limiter();
        rl.register("client-p", Plan.PRO);
        AtomicInteger ok = new AtomicInteger();
        AtomicInteger denied = new AtomicInteger();
        Thread[] threads = new Thread[8];
        for (int i = 0; i < threads.length; i++) {
            threads[i] = new Thread(() -> {
                for (int j = 0; j < 20; j++) {
                    if (rl.allow("client-p").allowed()) ok.incrementAndGet();
                    else denied.incrementAndGet();
                }
            });
            threads[i].start();
        }
        for (Thread t : threads) t.join();
        assertEquals(10, ok.get(), "allowed requests (clock does not move)");
        assertEquals(150, denied.get(), "denied requests");
    }

    // ---- Part 1 ----

    private static void partialRefillIsKept() {
        Fixture f = fixture();
        f.limiter().register("client-a", Plan.FREE);
        allowedOutOf(f.limiter(), "client-a", 5);
        f.clock().advance(Duration.ofMillis(1500));
        assertEquals(true, f.limiter().allow("client-a").allowed(), "allowed at 1.5 s");
        f.clock().advance(Duration.ofMillis(500));
        assertEquals(true, f.limiter().allow("client-a").allowed(), "allowed at 2.0 s (second token earned)");
    }

    private static void steadyRetryClientIsNotStarved() {
        Fixture f = fixture();
        f.limiter().register("client-a", Plan.FREE);
        allowedOutOf(f.limiter(), "client-a", 5);
        int ok = 0;
        for (int i = 0; i < 10; i++) {
            f.clock().advance(Duration.ofMillis(900));
            if (f.limiter().allow("client-a").allowed()) ok++;
        }
        assertEquals(9, ok, "allowed out of 10 retries, one every 900 ms");
    }

    private static void quotaFreesUpExactlyAtWindowEnd() {
        Fixture f = fixture();
        f.limiter().register("client-a", Plan.FREE);
        useWholeFreeQuota(f, "client-a");
        f.clock().advance(Duration.ofSeconds(1));
        Decision denied = f.limiter().allow("client-a");
        assertEquals(44L, denied.retryAfterSeconds(), "Retry-After");
        f.clock().advance(Duration.ofSeconds(denied.retryAfterSeconds()));   // 10:01:00, the client obeys Retry-After
        Decision retry = f.limiter().allow("client-a");
        assertEquals(true, retry.allowed(), "retry exactly when Retry-After said");
        assertEquals(4, retry.remaining(), "remaining after the 10:00:00 requests left the window");
    }

    // ---- Part 2 ----

    private static void upgradeTakesEffectImmediately() {
        RateLimiterService rl = fixture().limiter();
        rl.register("client-a", Plan.FREE);
        assertEquals(5, allowedOutOf(rl, "client-a", 6), "FREE burst");
        rl.changePlan("client-a", Plan.PRO);
        assertEquals(Plan.PRO, rl.plan("client-a"), "plan after upgrade");
        assertEquals(5, allowedOutOf(rl, "client-a", 10), "PRO burst 10 minus the 5 already used");
        assertEquals(Decision.deny(1), rl.allow("client-a"), "next request on PRO");
    }

    private static void downgradeKeepsUsedBurst() {
        Fixture f = fixture();
        RateLimiterService rl = f.limiter();
        rl.register("client-p", Plan.PRO);
        allowedOutOf(rl, "client-p", 7);
        rl.changePlan("client-p", Plan.FREE);
        assertEquals(Decision.deny(1), rl.allow("client-p"), "used 7, FREE burst is 5: no tokens left");
        f.clock().advance(Duration.ofSeconds(1));
        assertEquals(Decision.allow(0), rl.allow("client-p"), "one FREE token after a second");
    }

    private static void downgradeKeepsUsedQuota() {
        Fixture f = fixture();
        RateLimiterService rl = f.limiter();
        rl.register("client-p", Plan.PRO);
        assertEquals(10, allowedOutOf(rl, "client-p", 10), "PRO burst");
        for (int i = 0; i < 15; i++) {
            f.clock().advance(Duration.ofMillis(200));
            assertEquals(true, rl.allow("client-p").allowed(), "paced PRO request " + i);
        }
        rl.changePlan("client-p", Plan.FREE);                 // 10:00:03, 25 requests in the window
        f.clock().advance(Duration.ofSeconds(2));             // 10:00:05, FREE tokens are back
        assertEquals(Decision.deny(55), rl.allow("client-p"), "25 in the window, FREE quota is 20");
        f.clock().advance(Duration.ofSeconds(55));            // 10:01:00, the ten 10:00:00 requests leave
        assertEquals(true, rl.allow("client-p").allowed(), "after the old requests left the window");
    }

    private static void planChangeSettlesOldRateFirst() {
        Fixture f = fixture();
        RateLimiterService rl = f.limiter();
        rl.register("client-a", Plan.FREE);
        allowedOutOf(rl, "client-a", 5);
        f.clock().advance(Duration.ofSeconds(3));             // 3 tokens earned at the FREE rate
        rl.changePlan("client-a", Plan.PRO);
        assertEquals(8, allowedOutOf(rl, "client-a", 12), "PRO burst 10 minus 2 used");
    }

    // ---- Part 3 ----

    private static void quotaCheckIsAmortisedConstant() {
        PlanLimits big = new PlanLimits(100_000, Duration.ofMillis(1), 10_000);
        Fixture f = fixture(new LimitConfig(Duration.ofMinutes(1), Map.of(Plan.FREE, big, Plan.PRO, big)));
        f.limiter().register("client-load", Plan.PRO);
        int requests = 10_000;
        for (int i = 0; i < requests; i++) {
            f.clock().advance(Duration.ofMillis(12));         // ~5,000 requests inside any one minute
            if (!f.limiter().allow("client-load").allowed()) throw new AssertionError("request " + i + " was denied");
        }
        long examined = f.metrics().examined();
        if (examined > 3L * requests) {
            throw new AssertionError(requests + " requests examined " + examined + " logged timestamps; expected at most " + 3 * requests);
        }
    }

    private static void windowLogStaysCorrectAfterEvictions() {
        PlanLimits small = new PlanLimits(1_000, Duration.ofMillis(1), 3);
        Fixture f = fixture(new LimitConfig(Duration.ofSeconds(10), Map.of(Plan.FREE, small, Plan.PRO, small)));
        RateLimiterService rl = f.limiter();
        rl.register("client-a", Plan.FREE);
        assertEquals(Decision.allow(2), rl.allow("client-a"), "t=0");
        f.clock().advance(Duration.ofSeconds(1));
        assertEquals(Decision.allow(1), rl.allow("client-a"), "t=1");
        f.clock().advance(Duration.ofSeconds(1));
        assertEquals(Decision.allow(0), rl.allow("client-a"), "t=2");
        f.clock().advance(Duration.ofSeconds(1));
        assertEquals(Decision.deny(7), rl.allow("client-a"), "t=3, window full");
        f.clock().advance(Duration.ofMillis(6500));
        assertEquals(Decision.deny(1), rl.allow("client-a"), "t=9.5, 0.5 s left, rounded up");
        f.clock().advance(Duration.ofSeconds(1));
        assertEquals(Decision.allow(0), rl.allow("client-a"), "t=10.5, the t=0 request left");
        f.clock().advance(Duration.ofSeconds(2));
        assertEquals(Decision.allow(1), rl.allow("client-a"), "t=12.5, t=1 and t=2 left");
        assertEquals(Decision.allow(0), rl.allow("client-a"), "t=12.5, second request");
        assertEquals(Decision.deny(8), rl.allow("client-a"), "t=12.5, window full again until t=20.5");
    }

    // ---- tiny harness ----

    @FunctionalInterface
    private interface Body {
        void run() throws Exception;
    }

    private static void test(String name, Body body) {
        try {
            body.run();
            passed++;
            System.out.println("PASS " + name);
        } catch (Throwable t) {
            failed++;
            System.out.println("FAIL " + name + ": " + t);
        }
    }

    private static void assertEquals(Object expected, Object actual, String what) {
        if (!Objects.equals(expected, actual)) throw new AssertionError(what + ": expected " + expected + " but was " + actual);
    }

    private static void assertThrows(Class<? extends Throwable> type, Body body) {
        try {
            body.run();
        } catch (Throwable t) {
            if (type.isInstance(t)) return;
            throw new AssertionError("expected " + type.getSimpleName() + " but got " + t);
        }
        throw new AssertionError("expected " + type.getSimpleName() + " but nothing was thrown");
    }
}
