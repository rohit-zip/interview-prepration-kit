# Rate Limiter Service, Python (starter)

The rate limiter behind an API gateway. Every client is registered with a plan (`Plan.FREE` or `Plan.PRO`), and every
request goes through `allow(client_id)`, which returns a `Decision`: allowed or denied, how many requests are left right
now (`X-RateLimit-Remaining`) and how many whole seconds to wait before retrying (`Retry-After`).

A request is allowed only if both limits of the client's plan allow it:

- **Burst** (token bucket): up to `burst` requests at once, one more token every `refill_every`.
- **Quota** (sliding window log): at most `quota` allowed requests in any rolling `quota_window`. A request made at
  `t` counts while `now < t + window`.

Default limits (`LimitConfig.defaults()`): FREE burst 5, one token per second, 20 per minute; PRO burst 10, one token
per 200 ms, 100 per minute. Time comes from an injected clock (timezone-aware `datetime`), never `datetime.now()`.

Python 3.10+, standard library only.

## Layout

```
test_main.py              hand-rolled test runner: PASS/FAIL per test, then a summary
ratelimit/
  __init__.py             public API
  model.py                Plan (Enum), Decision (frozen dataclass), UnknownClientError, DuplicateClientError
  config.py               PlanLimits, LimitConfig (limits per plan + the quota window)
  token_bucket.py         TokenBucket (burst)
  window_log.py           SlidingWindowLog (quota)
  service.py              RateLimiterService: register, allow, change_plan; one threading.Lock per client
  support/
    clock.py              Clock protocol, ManualClock (time for tests), SystemClock
    metrics.py            Metrics (counts logged timestamps the quota check looks at)
```

## Run the tests

From this folder:

```
python3 test_main.py
```

Add `-v` to print a traceback for each failure. In IntelliJ IDEA or PyCharm, open this folder and run `test_main.py`.
Right now 9 tests pass and 8 fail.

## Your task

1. **Part 1, bugs.** `partial_refill_is_kept`, `steady_retry_client_is_not_starved` and
   `quota_frees_up_exactly_at_window_end` fail. Find the causes and fix them.
2. **Part 2, feature.** Implement `RateLimiterService.change_plan(client_id, new_plan)`. The change takes effect
   immediately, and it must not hand out a free reset: tokens earned so far are settled at the old rate, burst that
   was already used stays used (new tokens = new burst - used, never below 0), and requests already in the window
   still count against the new quota. Tests: `upgrade_takes_effect_immediately`, `downgrade_keeps_used_burst`,
   `downgrade_keeps_used_quota`, `plan_change_settles_old_rate_first`.
3. **Part 3, performance.** The quota check looks at every logged timestamp on every request. Make it amortised O(1)
   per request (`quota_check_is_amortised_constant`) without breaking any other test, including
   `window_log_stays_correct_after_evictions`.

Keep the public API of `RateLimiterService` the same. Use the AI assistant, but read and run everything it suggests.
