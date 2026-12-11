# Rate Limiter Service (starter)

The rate limiter behind an API gateway. Every client is registered with a plan (FREE or PRO), and every request goes
through `allow(clientId)`, which returns a `Decision`: allowed or denied, how many requests are left right now
(`X-RateLimit-Remaining`) and how many whole seconds to wait before retrying (`Retry-After`).

A request is allowed only if both limits of the client's plan allow it:

- **Burst** (token bucket): up to `burst` requests at once, one more token every `refillEvery`.
- **Quota** (sliding window log): at most `quota` allowed requests in any rolling `quotaWindow`. A request made at
  `t` counts while `now < t + window`.

Default limits (`LimitConfig.defaults()`): FREE burst 5, one token per second, 20 per minute; PRO burst 10, one token
per 200 ms, 100 per minute. Time comes from an injected `Clock`.

## Layout

```
src/ratelimit/
  model/      Plan (enum), Decision (record)
  config/     PlanLimits, LimitConfig (limits per plan + the quota window)
  limiter/    TokenBucket (burst), SlidingWindowLog (quota)
  service/    RateLimiterService: register, allow, changePlan; one lock per client
  support/    MutableClock (time for tests), Metrics (counts logged timestamps the quota check looks at)
  TestMain.java   plain-JDK test runner: PASS/FAIL per test, then a summary
```

## Run the tests

```
javac -d out $(find src -name "*.java") && java -cp out ratelimit.TestMain
```

Or open this folder in IntelliJ IDEA, mark `src` as Sources Root and run `TestMain`.
Right now 9 tests pass and 8 fail.

## Your task

1. **Part 1, bugs.** `partial_refill_is_kept`, `steady_retry_client_is_not_starved` and
   `quota_frees_up_exactly_at_window_end` fail. Find the causes and fix them.
2. **Part 2, feature.** Implement `RateLimiterService.changePlan(clientId, newPlan)`. The change takes effect
   immediately, and it must not hand out a free reset: tokens earned so far are settled at the old rate, burst that
   was already used stays used (new tokens = new burst - used, never below 0), and requests already in the window
   still count against the new quota. Tests: `upgrade_takes_effect_immediately`, `downgrade_keeps_used_burst`,
   `downgrade_keeps_used_quota`, `plan_change_settles_old_rate_first`.
3. **Part 3, performance.** The quota check looks at every logged timestamp on every request. Make it amortised O(1)
   per request (`quota_check_is_amortised_constant`) without breaking any other test, including
   `window_log_stays_correct_after_evictions`.

Keep the public API of `RateLimiterService` the same. Use the AI assistant, but read and run everything it suggests.
