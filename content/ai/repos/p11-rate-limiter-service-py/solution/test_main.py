"""Hand-rolled test runner: prints PASS/FAIL per test and a summary. No pytest needed.

Run from this folder: python3 test_main.py
"""

from __future__ import annotations

import sys
import threading
import traceback
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import Callable

from ratelimit import (
    Decision,
    DuplicateClientError,
    LimitConfig,
    Plan,
    PlanLimits,
    RateLimiterService,
    UnknownClientError,
)
from ratelimit.support import ManualClock, Metrics

TESTS: list[Callable[[], None]] = []


def test(fn: Callable[[], None]) -> Callable[[], None]:
    """Registers a test; tests run in the order they are defined."""
    TESTS.append(fn)
    return fn


# ---- fixture ----

START = datetime(2026, 12, 11, 10, 0, 0, tzinfo=timezone.utc)


def ms(n: int) -> timedelta:
    return timedelta(milliseconds=n)


def sec(n: int) -> timedelta:
    return timedelta(seconds=n)


@dataclass
class Fixture:
    clock: ManualClock
    metrics: Metrics
    limiter: RateLimiterService


def fixture(config: LimitConfig | None = None) -> Fixture:
    clock = ManualClock(START)
    metrics = Metrics()
    return Fixture(clock, metrics, RateLimiterService(clock, config or LimitConfig.defaults(), metrics))


def allowed_out_of(limiter: RateLimiterService, client_id: str, requests: int) -> int:
    """Default limits: FREE burst 5, +1 token/s, 20 per minute. PRO burst 10, +1 token/200 ms, 100 per minute."""
    return sum(1 for _ in range(requests) if limiter.allow(client_id).allowed)


def use_whole_free_quota(f: Fixture, client_id: str) -> None:
    """A FREE client spends its whole 20-per-minute quota: 5 at 10:00:00, then one per second until 10:00:15."""
    assert_equal(5, allowed_out_of(f.limiter, client_id, 5), "burst at 10:00:00")
    for i in range(1, 16):
        f.clock.advance(sec(1))
        assert_equal(True, f.limiter.allow(client_id).allowed, f"paced request {i}")


# ---- basics ----

@test
def new_client_gets_full_burst() -> None:
    rl = fixture().limiter
    rl.register("client-a", Plan.FREE)
    for expected_remaining in range(4, -1, -1):
        assert_equal(Decision.allow(expected_remaining), rl.allow("client-a"), "request within the burst")
    sixth = rl.allow("client-a")
    assert_equal(False, sixth.allowed, "sixth request allowed")
    assert_equal(0, sixth.remaining, "remaining when denied")


@test
def bucket_refills_over_time() -> None:
    f = fixture()
    f.limiter.register("client-a", Plan.FREE)
    allowed_out_of(f.limiter, "client-a", 5)
    f.clock.advance(sec(3))
    assert_equal(3, allowed_out_of(f.limiter, "client-a", 10), "allowed after 3 seconds")


@test
def denied_decision_has_retry_after() -> None:
    f = fixture()
    f.limiter.register("client-a", Plan.FREE)
    allowed_out_of(f.limiter, "client-a", 5)
    assert_equal(Decision.deny(1), f.limiter.allow("client-a"), "decision with an empty bucket")
    f.limiter.register("client-p", Plan.PRO)
    allowed_out_of(f.limiter, "client-p", 10)
    assert_equal(Decision.deny(1), f.limiter.allow("client-p"), "PRO waits 200 ms, rounded up to 1 s")


@test
def full_bucket_does_not_bank_idle_time() -> None:
    f = fixture()
    f.limiter.register("client-a", Plan.FREE)
    f.clock.advance(ms(10_500))                      # idle with a full bucket: nothing more to earn
    assert_equal(5, allowed_out_of(f.limiter, "client-a", 6), "burst after idling")
    f.clock.advance(ms(500))
    assert_equal(False, f.limiter.allow("client-a").allowed, "allowed 0.5 s after emptying the bucket")


@test
def clients_are_limited_independently() -> None:
    rl = fixture().limiter
    rl.register("client-a", Plan.FREE)
    rl.register("client-b", Plan.FREE)
    rl.register("client-p", Plan.PRO)
    assert_equal(5, allowed_out_of(rl, "client-a", 8), "client-a")
    assert_equal(5, allowed_out_of(rl, "client-b", 8), "client-b after client-a used its burst")
    assert_equal(10, allowed_out_of(rl, "client-p", 12), "PRO client")


@test
def unknown_client_is_rejected() -> None:
    rl = fixture().limiter
    rl.register("client-a", Plan.FREE)
    assert_raises(UnknownClientError, lambda: rl.allow("client-x"))
    assert_raises(DuplicateClientError, lambda: rl.register("client-a", Plan.PRO))


@test
def quota_caps_requests_per_window() -> None:
    f = fixture()
    f.limiter.register("client-a", Plan.FREE)
    use_whole_free_quota(f, "client-a")
    f.clock.advance(sec(1))                          # 10:00:16: a token is ready, the quota is not
    assert_equal(Decision.deny(44), f.limiter.allow("client-a"), "21st request in the minute")


@test
def concurrent_requests_never_exceed_burst() -> None:
    rl = fixture().limiter
    rl.register("client-p", Plan.PRO)
    results: list[bool] = []
    results_lock = threading.Lock()
    start = threading.Barrier(8)

    def worker() -> None:
        start.wait()                                 # all threads begin together
        for _ in range(20):
            ok = rl.allow("client-p").allowed
            with results_lock:
                results.append(ok)

    threads = [threading.Thread(target=worker) for _ in range(8)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    assert_equal(10, results.count(True), "allowed requests (clock does not move)")
    assert_equal(150, results.count(False), "denied requests")


# ---- Part 1 ----

@test
def partial_refill_is_kept() -> None:
    f = fixture()
    f.limiter.register("client-a", Plan.FREE)
    allowed_out_of(f.limiter, "client-a", 5)
    f.clock.advance(ms(1500))
    assert_equal(True, f.limiter.allow("client-a").allowed, "allowed at 1.5 s")
    f.clock.advance(ms(500))
    assert_equal(True, f.limiter.allow("client-a").allowed, "allowed at 2.0 s (second token earned)")


@test
def steady_retry_client_is_not_starved() -> None:
    f = fixture()
    f.limiter.register("client-a", Plan.FREE)
    allowed_out_of(f.limiter, "client-a", 5)
    ok = 0
    for _ in range(10):
        f.clock.advance(ms(900))
        if f.limiter.allow("client-a").allowed:
            ok += 1
    assert_equal(9, ok, "allowed out of 10 retries, one every 900 ms")


@test
def quota_frees_up_exactly_at_window_end() -> None:
    f = fixture()
    f.limiter.register("client-a", Plan.FREE)
    use_whole_free_quota(f, "client-a")
    f.clock.advance(sec(1))
    denied = f.limiter.allow("client-a")
    assert_equal(44, denied.retry_after_seconds, "Retry-After")
    f.clock.advance(sec(denied.retry_after_seconds))  # 10:01:00, the client obeys Retry-After
    retry = f.limiter.allow("client-a")
    assert_equal(True, retry.allowed, "retry exactly when Retry-After said")
    assert_equal(4, retry.remaining, "remaining after the 10:00:00 requests left the window")


# ---- Part 2 ----

@test
def upgrade_takes_effect_immediately() -> None:
    rl = fixture().limiter
    rl.register("client-a", Plan.FREE)
    assert_equal(5, allowed_out_of(rl, "client-a", 6), "FREE burst")
    rl.change_plan("client-a", Plan.PRO)
    assert_equal(Plan.PRO, rl.plan("client-a"), "plan after upgrade")
    assert_equal(5, allowed_out_of(rl, "client-a", 10), "PRO burst 10 minus the 5 already used")
    assert_equal(Decision.deny(1), rl.allow("client-a"), "next request on PRO")


@test
def downgrade_keeps_used_burst() -> None:
    f = fixture()
    rl = f.limiter
    rl.register("client-p", Plan.PRO)
    allowed_out_of(rl, "client-p", 7)
    rl.change_plan("client-p", Plan.FREE)
    assert_equal(Decision.deny(1), rl.allow("client-p"), "used 7, FREE burst is 5: no tokens left")
    f.clock.advance(sec(1))
    assert_equal(Decision.allow(0), rl.allow("client-p"), "one FREE token after a second")


@test
def downgrade_keeps_used_quota() -> None:
    f = fixture()
    rl = f.limiter
    rl.register("client-p", Plan.PRO)
    assert_equal(10, allowed_out_of(rl, "client-p", 10), "PRO burst")
    for i in range(15):
        f.clock.advance(ms(200))
        assert_equal(True, rl.allow("client-p").allowed, f"paced PRO request {i}")
    rl.change_plan("client-p", Plan.FREE)            # 10:00:03, 25 requests in the window
    f.clock.advance(sec(2))                          # 10:00:05, FREE tokens are back
    assert_equal(Decision.deny(55), rl.allow("client-p"), "25 in the window, FREE quota is 20")
    f.clock.advance(sec(55))                         # 10:01:00, the ten 10:00:00 requests leave
    assert_equal(True, rl.allow("client-p").allowed, "after the old requests left the window")


@test
def plan_change_settles_old_rate_first() -> None:
    f = fixture()
    rl = f.limiter
    rl.register("client-a", Plan.FREE)
    allowed_out_of(rl, "client-a", 5)
    f.clock.advance(sec(3))                          # 3 tokens earned at the FREE rate
    rl.change_plan("client-a", Plan.PRO)
    assert_equal(8, allowed_out_of(rl, "client-a", 12), "PRO burst 10 minus 2 used")


# ---- Part 3 ----

@test
def quota_check_is_amortised_constant() -> None:
    big = PlanLimits(burst=100_000, refill_every=ms(1), quota=10_000)
    f = fixture(LimitConfig(quota_window=timedelta(minutes=1), plans={Plan.FREE: big, Plan.PRO: big}))
    f.limiter.register("client-load", Plan.PRO)
    requests = 3_000
    for i in range(requests):
        f.clock.advance(ms(40))                      # ~1,500 requests inside any one minute
        if not f.limiter.allow("client-load").allowed:
            raise AssertionError(f"request {i} was denied")
    examined = f.metrics.examined
    if examined > 3 * requests:
        raise AssertionError(
            f"{requests} requests examined {examined} logged timestamps; expected at most {3 * requests}"
        )


@test
def window_log_stays_correct_after_evictions() -> None:
    small = PlanLimits(burst=1_000, refill_every=ms(1), quota=3)
    f = fixture(LimitConfig(quota_window=sec(10), plans={Plan.FREE: small, Plan.PRO: small}))
    rl = f.limiter
    rl.register("client-a", Plan.FREE)
    assert_equal(Decision.allow(2), rl.allow("client-a"), "t=0")
    f.clock.advance(sec(1))
    assert_equal(Decision.allow(1), rl.allow("client-a"), "t=1")
    f.clock.advance(sec(1))
    assert_equal(Decision.allow(0), rl.allow("client-a"), "t=2")
    f.clock.advance(sec(1))
    assert_equal(Decision.deny(7), rl.allow("client-a"), "t=3, window full")
    f.clock.advance(ms(6500))
    assert_equal(Decision.deny(1), rl.allow("client-a"), "t=9.5, 0.5 s left, rounded up")
    f.clock.advance(sec(1))
    assert_equal(Decision.allow(0), rl.allow("client-a"), "t=10.5, the t=0 request left")
    f.clock.advance(sec(2))
    assert_equal(Decision.allow(1), rl.allow("client-a"), "t=12.5, t=1 and t=2 left")
    assert_equal(Decision.allow(0), rl.allow("client-a"), "t=12.5, second request")
    assert_equal(Decision.deny(8), rl.allow("client-a"), "t=12.5, window full again until t=20.5")


# ---- tiny harness ----

def assert_equal(expected: object, actual: object, what: str) -> None:
    if expected != actual:
        raise AssertionError(f"{what}: expected {expected!r} but was {actual!r}")


def assert_raises(error: type[BaseException], body: Callable[[], object]) -> None:
    try:
        body()
    except error:
        return
    except BaseException as e:   # noqa: BLE001 - report whatever came out
        raise AssertionError(f"expected {error.__name__} but got {type(e).__name__}: {e}") from None
    raise AssertionError(f"expected {error.__name__} but nothing was raised")


def main() -> int:
    passed = failed = 0
    for fn in TESTS:
        try:
            fn()
        except Exception as e:   # noqa: BLE001 - a test runner reports every failure
            failed += 1
            print(f"FAIL {fn.__name__}: {type(e).__name__}: {e}")
            if "-v" in sys.argv:
                traceback.print_exc()
        else:
            passed += 1
            print(f"PASS {fn.__name__}")
    print(f"{passed} passed, {failed} failed")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
