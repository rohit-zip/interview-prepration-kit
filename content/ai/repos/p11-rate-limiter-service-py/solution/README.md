# Rate Limiter Service, Python (solution)

All 17 tests pass:

```
python3 test_main.py
```

## What changed from the starter

1. **Part 1.**
   - `TokenBucket.refill` floor-divided the elapsed `timedelta` by the refill interval and then set
     `_last_refill = now`, so the remainder (time that had not yet earned a whole token) was thrown away on every call.
     A client that retried every 900 ms never earned a token at all. `_last_refill` now moves forward only by the
     whole intervals that were paid out (`_last_refill += earned * refill_every`), so the remainder carries over.
     When the bucket is full, `_last_refill = now`, because a full bucket earns nothing
     (`full_bucket_does_not_bank_idle_time`).
   - `SlidingWindowLog.count` kept a timestamp `t` while `t >= now - window`, so a request made exactly one window
     ago still counted, and a client that obeyed `Retry-After` was denied again. The spec says `t` counts while
     `now < t + window`, i.e. evict when `t <= cutoff`.
2. **Part 2.** `change_plan` refills the bucket at the old rate, computes `used = old capacity - tokens`, and replaces
   the bucket with one of the new plan's size holding `max(0, new burst - used)` tokens. The window log is kept, and
   `allow` reads the quota from the client's current plan, so earlier requests count against the new quota. All of
   it happens under the client's `threading.Lock` (the GIL does not make a read-modify-write of several fields atomic).
3. **Part 3.** `SlidingWindowLog` keeps a `collections.deque` instead of a list that was rebuilt on every call.
   Timestamps arrive in time order, so expired ones are always at the head: `count` pops from the left and stops at
   the first timestamp still inside the window. Each timestamp is appended once and popped once, so the cost is
   amortised O(1) per request (4,499 timestamps examined for 3,000 requests instead of 3,375,749).
