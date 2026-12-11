# Rate Limiter Service (solution)

All 17 tests pass:

```
javac -d out $(find src -name "*.java") && java -cp out ratelimit.TestMain
```

## What changed from the starter

1. **Part 1.**
   - `TokenBucket.refill` divided the elapsed milliseconds by the refill interval and then set `lastRefill = now`,
     so the remainder (time that had not yet earned a whole token) was thrown away on every call. A client that
     retried every 900 ms never earned a token at all. `lastRefill` now moves forward only by the whole intervals
     that were paid out (`lastRefill.plusMillis(earned * interval)`), so the remainder carries over. When the bucket
     is full, `lastRefill = now`, because a full bucket earns nothing (`full_bucket_does_not_bank_idle_time`).
   - `SlidingWindowLog.count` kept a timestamp `t` while `t >= now - window` (`isBefore(cutoff)` removed only older
     ones), so a request made exactly one window ago still counted, and a client that obeyed `Retry-After` was
     denied again. The spec says `t` counts while `now < t + window`, i.e. evict when `!t.isAfter(cutoff)`.
2. **Part 2.** `changePlan` refills the bucket at the old rate, computes `used = old capacity - tokens`, and replaces
   the bucket with one of the new plan's size holding `max(0, new burst - used)` tokens. The window log is kept, and
   `allow` reads the quota from the client's current plan, so earlier requests count against the new quota. All of
   it happens under the client's lock.
3. **Part 3.** `SlidingWindowLog` keeps an `ArrayDeque` instead of an `ArrayList` scanned with `removeIf`. Timestamps
   arrive in time order, so expired ones are always at the head: `count` polls from the head and stops at the first
   timestamp still inside the window. Each timestamp is added once and removed once, so the cost is amortised O(1)
   per request (about 15,000 timestamps examined for 10,000 requests instead of 37.5 million).
