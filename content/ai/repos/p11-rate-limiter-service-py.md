# Practice repo: Rate Limiter Service (Python)

Ye [ai-p05](#/topic/ai-p05) wale Java rate limiter ka **Python port** hai: wahi API gateway, wahi do limits, wahi teen parts. Har client ek plan (`Plan.FREE` ya `Plan.PRO`) pe registered hai, aur har request `allow(client_id)` se guzarti hai, jo ek `Decision` lautata hai: allowed ya denied, abhi kitni requests bachi hain (`X-RateLimit-Remaining`), aur kitne second baad retry karna hai (`Retry-After`). Request tabhi allowed hai jab **dono** limits haan bolein: ek token bucket (burst) aur ek sliding window log (per-minute quota). Repo mein `ratelimit/` package ki 9 `.py` files hain (stdlib only, Python 3.10+) aur ek hand-rolled `test_main.py`. Abhi 9 tests pass aur 8 fail ho rahe hain.

Agar Java version kar chuke ho, toh bhi ye repo karo: bugs ka *family* wahi hai, par Python mein unke aas-paas ke traps alag hain. Time `datetime` + `timedelta` mein hai (`timedelta // timedelta` ek `int` deta hai, `%` remainder `timedelta`), clock **timezone-aware** hai (naive aur aware `datetime` compare karo toh `TypeError`), locking `threading.Lock` se hai (GIL check-then-act ko atomic nahi banata), aur Part 3 ka jawab `collections.deque` hai, jahan AI `bisect` aur `list.pop(0)` jaise "almost right" shortcuts suggest karta hai. Python round mein interviewer yahi dekhta hai ki tum language ke defaults (float time, naive datetime, shared default) ko pehchaante ho ya nahi.

Upar se **starter** download karo, IntelliJ (Python plugin) ya PyCharm mein AI assistant ke saath kholo, aur 60 minute ka timer lagao. Round ka format [ai-01](#/topic/ai-01) mein, naya code padhna [ai-02](#/topic/ai-02) mein, AI se kaam lena [ai-03](#/topic/ai-03) mein, debugging method [ai-04](#/topic/ai-04) mein. Token bucket aur sliding window ki theory [hld-20](#/topic/hld-20) mein hai, aur poora distributed design [hld-d02](#/topic/hld-d02) mein.

| Minute | Kya karna hai |
|---|---|
| 0–8 | Tests chalao, repo ka map banao, dono limits ka contract bolo |
| 8–28 | Part 1: refill ka bug aur window boundary ka bug |
| 28–43 | Part 2: `change_plan` bina free reset ke |
| 43–55 | Part 3: quota check ko amortised O(1) |
| 55–60 | Kya kiya, kya risk hai, aage kya karte |

## Setup aur pehle 8 minute

1. Zip kholo aur folder IDE mein kholo. Koi `pip install` nahi, koi virtualenv nahi: sirf standard library. Variant folder se tests chalao (`-v` har failure ka traceback bhi dikhata hai):

   ```text
   python3 test_main.py
   ```

2. Output padho, code nahi. Teen tarah ke failures dikhenge: `AssertionError` jisme "expected True but was False" ya "expected 9 but was 0" (logic galat), `NotImplementedError` (feature hai hi nahi), aur ek `AssertionError` jisme "3000 requests examined 3375749 logged timestamps" (correct hai par dheema). Har type alag part hai.
3. Repo ka map, ek-ek line mein, zor se bolo:
   - `ratelimit/model.py`: `Plan` (`Enum`), `Decision` (frozen dataclass: `allowed`, `remaining`, `retry_after_seconds`, aur `Decision.allow(...)` / `Decision.deny(...)` classmethods), do custom exceptions.
   - `ratelimit/config.py`: `PlanLimits` (burst, `refill_every`, quota) aur `LimitConfig` (har plan ki limits + `quota_window`). Defaults: FREE 5 burst, 1 token/second, 20/minute; PRO 10 burst, 1 token/200 ms, 100/minute.
   - `ratelimit/token_bucket.py`: burst limit. `refill(now)` kamaaye hue tokens jodta hai, `take()` ek nikaalta hai; `tokens` aur `capacity` read-only properties hain.
   - `ratelimit/window_log.py`: quota. Har allowed request ka timestamp yaad rakhta hai; `count(now)` purane hata ke ginta hai.
   - `ratelimit/service.py`: `register`, `allow`, `change_plan`. Har client ka apna `threading.Lock` (`_ClientState.lock`), aur `register` ke check-then-insert ke liye ek alag `_registry_lock`.
   - `ratelimit/support/`: `ManualClock` (test ka time, naive `datetime` mana karta hai), `Metrics` (quota check ne kitne timestamps dekhe).
4. Contract dhoondo aur bolo, kyunki dono bugs isi contract se bhatke hue hain:
   - Bucket: **har `refill_every` pe ek token**, chahe tum kitni baar bhi `allow` bulao. Baar-baar poochne se token na jaldi aana chahiye, na late.
   - Window: **request `t` pe hui toh wo `now < t + window` tak count hoti hai**. Ye line `SlidingWindowLog` ki docstring mein likhi hai. Code usse match karta hai ya nahi, wahi Part 1 hai.

::: tip
Python mein time ko `float` seconds (`time.time()`) mein rakhna sabse aam aadat hai, aur rate limiter mein wahi sabse mehngi padti hai: `0.1 + 0.2` `0.30000000000000004` hai, toh "exactly window ke end pe" wala test kabhi pass, kabhi fail. Ye repo `timedelta` use karta hai, jo andar se integer microseconds hai: `timedelta(milliseconds=1800) // timedelta(seconds=1)` exactly `1` hai aur `%` exactly `0:00:00.800000`. AI kabhi "simpler" bolke floats pe le jaaye toh mana karo.
:::

::: warn
`_ClientState` ek dataclass hai jisme `lock: threading.Lock = field(default_factory=threading.Lock)` likha hai. Agar koi (ya AI) isse "saaf" karke `lock: threading.Lock = threading.Lock()` likh de, toh dataclass koi error nahi deta (Lock hashable hai, isliye mutable-default check nahi lagta), par **saare clients ek hi lock share karenge**. Tests phir bhi pass honge, bas har client doosre ka wait karega. Ye mutable default argument wala hi family hai: default ek baar banta hai, har instance ko wahi object milta hai.
:::

## Part 1: failing tests pass karao

::: interview
"Support pe complaint aayi hai: kuch FREE clients bolte hain ki wo har second se kam pe retry karte hain aur unhe kabhi allow nahi milta. Ek aur client bolta hai ki usne `Retry-After` ke hisaab se exactly utna wait kiya aur phir bhi 429 mila. Teen tests fail ho rahe hain: `partial_refill_is_kept`, `steady_retry_client_is_not_starved`, `quota_frees_up_exactly_at_window_end`. Theek karo, public API mat badalna."
:::

Do alag symptoms, do alag files. `steady_retry_client_is_not_starved` kehta hai "expected 9 but was 0": bucket khaali karke client har 900 ms pe retry karta hai aur 10 mein se ek bhi baar allow nahi hota, jabki 9 seconds mein 9 token aane chahiye the. `partial_refill_is_kept` usi ka chhota version hai (1.5 s pe ek token mila, 2.0 s pe doosra nahi). `quota_frees_up_exactly_at_window_end` alag kahani hai: denial pe `Retry-After: 44` aaya, client ne exactly 44 second wait kiya, aur phir bhi denied.

<details class="disclosure"><summary>Hint</summary>

Pehle bug ke liye `TokenBucket.refill` ki timeline likho: bucket khaali at 10:00:00, phir calls at 0.9 s, 1.8 s, 2.7 s. Har call pe `now - self._last_refill`, `earned` aur `_last_refill` kya hain? `timedelta // timedelta` floor division hai: jo 900 ms ek call mein "kamaaye par poore token tak nahi pahunche", wo agle call tak kahan jaate hain?

Doosre ke liye: 10:01:00 pe `cutoff = now - window = 10:00:00`. Jo request exactly 10:00:00 pe hui thi, spec ke hisaab se wo andar hai ya bahar? `if ts >= cutoff: kept.append(ts)` us timestamp ke liye kya karta hai?

</details>

### Good prompts to try

```text
Here is TokenBucket.refill (Python, datetime/timedelta) and a failing test:
  FAIL steady_retry_client_is_not_starved: AssertionError: ... expected 9 but was 0
The bucket (capacity 5, one token per 1 s) is empty at t=0; the client then calls allow() every 900 ms, 10 times.
Make a table: call time, elapsed, earned, tokens, _last_refill after the call.
Then say in one sentence why no token is ever earned. Do not write a fix yet.
```

```text
SlidingWindowLog's docstring says: a request made at t counts while now < t + window.
Here is count(now). For window = 60 s, a timestamp t = 10:00:00 and now = 10:01:00,
does the code keep or drop t? Does that match the docstring? Answer only with the reasoning.
```

### Where the AI tends to be almost right

- **`_last_refill = now` sirf tab jab token mila.** AI aksar `if earned: self._tokens = ...; self._last_refill = now` deta hai. Starvation aadhi theek hoti hai (900 ms wala client ab 10 mein se 5 baar allow hota hai), par remainder abhi bhi phenka ja raha hai: 1.8 s pe token mila aur `_last_refill` 1.8 pe chala gaya, jabki token 1.0 pe pura hua tha. Dono tests fail hi rehte hain. Sahi fix: `_last_refill` ko sirf utna aage badhao jitne intervals ka paisa diya, `self._last_refill += earned * self._refill_every`.
- **`now - elapsed % refill_every` bina full-bucket rule ke.** Python mein `timedelta % timedelta` chalta hai, toh AI ye ek-line version deta hai. Ye upar wale fix ke barabar hai, *agar* saath mein ye line bhi ho: bucket full ho toh `_last_refill = now`. Iske bina 10.5 s idle client ke paas 0.5 s ka "advance" hota hai aur bucket khaali hote hi 0.5 s mein naya token mil jaata hai: `full_bucket_does_not_bank_idle_time` (jo starter mein pass hota hai) toot jaata hai. Part 1 ke baad saare tests chalao, sirf teen target tests nahi.
- **Float time pe switch.** "Fractional tokens rakh lo" ya "seconds ko `float` mein convert karo" (`elapsed.total_seconds()`) suggestion chalta hua dikhta hai, par `take()` ka check, `tokens` ka type aur floating-point drift sab badal jaate hain, aur exact-boundary tests flaky ho jaate hain. Integer tokens + carried `timedelta` remainder chhota, exact diff hai.
- **Window bug pe `Retry-After` mein +1 kar dena.** AI kehta hai "Retry-After ek second zyada bhejo, problem khatam". Client khush, par contract (`now < t + window`) ab bhi galat hai, aur `quota_caps_requests_per_window` (jo `Retry-After: 44` expect karta hai) toot jaata hai. Symptom nahi, eviction ka condition theek karo.

<details class="disclosure"><summary>Solution walkthrough</summary>

**Cause 1: remainder phenka ja raha tha.** Starter ka `refill`:

```python nocheck
earned = (now - self._last_refill) // self._refill_every   # timedelta // timedelta -> int
self._tokens = min(self._capacity, self._tokens + earned)
self._last_refill = now                                    # the part of elapsed that did not make a whole token is lost
```

Floor division khud galat nahi hai; galat ye hai ki `_last_refill = now` us remainder ko mita deta hai. 900 ms wale client ki timeline: 0.9 s pe earned 0, `_last_refill` 0.9 pe; 1.8 s pe phir sirf 900 ms elapsed, earned 0, `_last_refill` 1.8 pe... hamesha 0. Jo client jitna zyada poll kare, utna kam paaye: ye "starvation" hai. Fix:

```python nocheck
def refill(self, now: datetime) -> None:
    elapsed = now - self._last_refill
    if elapsed <= timedelta(0):
        return
    earned = elapsed // self._refill_every
    if earned:
        self._tokens = min(self._capacity, self._tokens + earned)
        self._last_refill += earned * self._refill_every   # pay out whole intervals, keep the rest
    if self._tokens == self._capacity:
        self._last_refill = now   # a full bucket earns nothing: don't bank time while full
```

**Cause 2: inclusive boundary.** `count(now)` mein `if ts >= cutoff: kept.append(ts)` tha, yaani `ts == cutoff` wala timestamp bacha rehta tha. Spec "`now < t + window`" ko ulta karo: `t` bahar hai jab `t <= now - window`, toh rakhna sirf `ts > cutoff` ko hai:

```python nocheck
for ts in self._log:
    self._metrics.record_examined()
    if ts > cutoff:            # t has left the window once now >= t + window
        kept.append(ts)
```

`Retry-After` ka calculation (`time_until_below`) pehle se `t + window - now` tha, toh wo spec ke hisaab se sahi tha; window ka count spec se alag tha. Isliye client ne bilkul sahi wait kiya aur phir bhi deny hua: do jagah ek hi rule do tarah se likha gaya tha.

Saare tests chalao: ab 12 pass, 5 fail (Part 2 ke 4, Part 3 ka 1). Zor se bolo: "Bucket bug: refill har call pe adhoore interval ka time phenk raha tha, isliye tez retry karne wala client bhookha reh gaya. Window bug: boundary inclusive thi, jabki `Retry-After` exclusive maan ke calculate ho raha tha. Dono ka fix wahi hai jahan rule likha hai, service mein patch nahi."

</details>

## Part 2: plan change mid-window

::: interview
"Customer FREE se PRO pe upgrade karta hai aur chahta hai ki naya limit turant lage. `change_plan` implement karo. Ek shart: plan badalna free reset nahi hona chahiye. Jo burst use ho chuka wo use hua hi maana jaayega (naye tokens = naya burst minus used, zero se kam nahi), ab tak kamaaye tokens purane rate pe hisaab hon, aur window mein jo requests ho chuki hain wo naye quota mein bhi count hongi. Warna log downgrade-upgrade karke limit reset kar lenge."
:::

Tests: `upgrade_takes_effect_immediately` (FREE ke 5 use, upgrade, PRO ke 10 mein se sirf 5 aur), `downgrade_keeps_used_burst` (PRO ke 7 use, FREE ka burst 5, toh 0 tokens), `downgrade_keeps_used_quota` (PRO pe ek minute mein 25 requests, FREE quota 20, toh denied with `Retry-After: 55`), `plan_change_settles_old_rate_first` (FREE bucket khaali, 3 s baad upgrade: 8 milne chahiye).

<details class="disclosure"><summary>Hint</summary>

Teen cheezein, isi order mein, `with s.lock:` ke andar: (1) purane bucket ko `refill(now)` karo taaki ab tak ka time purane rate pe settle ho jaaye; (2) `used = capacity - tokens`; (3) naya `TokenBucket` naye plan ke size ka, `max(0, new_burst - used)` tokens ke saath. Window log ko chhuna hi nahi hai: `allow()` quota har baar `self._config.limits(s.plan)` se padhta hai.

</details>

### Good prompts to try

```text
Implement RateLimiterService.change_plan(client_id, new_plan) in Python. Context:
- _ClientState is a dataclass with plan, bucket (TokenBucket), window (SlidingWindowLog) and lock (threading.Lock).
- TokenBucket has refill(now), read-only properties tokens and capacity,
  and a constructor TokenBucket(capacity, refill_every, tokens, now).
- allow() reads the quota from self._config.limits(s.plan) on every call.
Rules: settle the old bucket at the old rate first; used = old capacity - tokens; new tokens = max(0, new burst - used);
keep the window log as it is; do everything inside `with s.lock:`. Return only the method, no new fields.
```

```text
Here is my change_plan and the test plan_change_settles_old_rate_first. Walk through it with the clock:
FREE bucket emptied at 10:00:00, change_plan(PRO) at 10:00:03, then 12 calls to allow() at 10:00:03.
How many are allowed with my code, and why? Do not change the code.
```

### Where the AI tends to be almost right

- **`TokenBucket.full(...)` for the new plan.** Sabse aam suggestion: "naye plan ka naya bucket bana do". Ye wahi free reset hai jo interviewer ne mana kiya; upgrade test 10 dega (5 chahiye) aur downgrade test allow kar dega.
- **`min(s.bucket.tokens, new_burst)`.** Upgrade pe client ko kuch nahi milta (0 tokens hi rehte hain, test 5 maangta hai) aur downgrade pe 3 bache tokens rakh leta hai, jabki 7 use ho chuke the. Rule "used carries over" hai, "tokens carry over" nahi.
- **Settle bhool jaana.** Bina `refill(now)` ke `used` stale `tokens` se nikalta hai: 3 s mein kamaaye 3 FREE tokens gayab, aur upgrade ke baad 8 ki jagah 5 milte hain.
- **Naya `SlidingWindowLog` banana** "kyunki plan naya hai". Downgrade ke baad 25 purani requests bhool jaata hai aur FREE client ko us minute mein phir se 20 de deta hai; `downgrade_keeps_used_quota` fail.
- **"GIL hai, lock ki zaroorat nahi".** Python mein ye AI ka favourite shortcut hai. GIL ek bytecode ko atomic rakhta hai, poore method ko nahi: `refill`, `used` nikalna, bucket replace karna aur `plan` set karna kai steps hain, aur beech mein doosra thread `allow` chala ke purane bucket se token le sakta hai. Koi test ye race deterministic tareeke se nahi pakadta, isliye ye tumhe zor se bolna hai: "do fields ek saath badal rahe hain, `allow` jo lock leta hai wahi lock yahan bhi chahiye."

<details class="disclosure"><summary>Solution walkthrough</summary>

```python nocheck
def change_plan(self, client_id: str, new_plan: Plan) -> None:
    """Moves a client to another plan, effective immediately.

    Nothing is reset: tokens earned so far are settled at the old rate, burst already used stays used
    (tokens = new burst - used, at least 0), and requests already in the window still count against the
    new quota (allow() reads the quota of the current plan on every call).
    """
    to = self._config.limits(new_plan)
    s = self._state(client_id)
    with s.lock:
        now = self._clock.now()
        s.bucket.refill(now)                     # settle at the old rate first
        used = s.bucket.capacity - s.bucket.tokens
        s.bucket = TokenBucket(to.burst, to.refill_every, max(0, to.burst - used), now)
        s.plan = new_plan
```

Window ko haath nahi lagaya: `allow()` har call pe `self._config.limits(s.plan).quota` padhta hai, toh plan badalte hi naya quota purane timestamps pe lagta hai. `downgrade_keeps_used_quota` mein 25 timestamps hain aur FREE quota 20, toh 25 - 20 + 1 = 6 purane timestamps nikalne honge; chhatha sabse purana 10:00:00 ka hai, isliye `Retry-After` = 10:01:00 - 10:00:05 = 55.

`self._config.limits(new_plan)` lock ke bahar hai, jaan-boojh ke: config immutable hai (`MappingProxyType` ke peeche frozen copy), aur galat plan value pe `KeyError` client ki state chhuye bina hi aa jaata hai.

Ek trade-off zor se bolo: naya bucket `_last_refill = now` se shuru hota hai, toh plan change ke waqt agle token ki taraf ka adhoora interval (max ek purane interval) chhoot jaata hai. Ye ek baar ka, ek token se kam ka nuksaan hai; Part 1 wala bug yahi har call pe karta tha. Agar interviewer exact chahe, toh remainder ko naye rate mein convert karna padega (`remainder * new_interval / old_interval`), aur wo bolne layak follow-up hai, likhne layak nahi.

</details>

## Part 3: quota check ko amortised O(1)

::: interview
"PRO clients ka quota hum 10,000 per minute kar rahe hain aur gateway ka CPU badh gaya hai. Profiler (`cProfile`) kehta hai `SlidingWindowLog.count` mein time ja raha hai. Har request pe constant (amortised) kaam hona chahiye. Koi aur test nahi tootna chahiye."
:::

Test `quota_check_is_amortised_constant` 3,000 requests bhejta hai, har ek 40 ms baad, toh kisi bhi minute mein lagbhag 1,500 timestamps window mein hote hain. (Java version 10,000 requests bhejta hai; Python mein starter ka quadratic loop utne pe kai second leta, isliye load chhota hai, par shape wahi hai.) `Metrics` gin raha hai ki quota check ne kitne timestamps dekhe: abhi 3,375,749, target 9,000 ya kam (3 per request). `window_log_stays_correct_after_evictions` abhi **pass** ho raha hai, aur ye rewrite ke baad bhi pass hona chahiye: ye regression guard hai, target nahi.

<details class="disclosure"><summary>Hint</summary>

Starter ka `count` har call pe poori list padhta hai aur ek nayi list banata hai, chahe sirf ek timestamp expire hua ho. Timestamps kis order mein aate hain? Agar time order mein hain, toh expired wale hamesha kahan honge, aur pehla non-expired dikhte hi kya kar sakte ho? Python mein kaunsa container left se O(1) mein nikaalta hai?

</details>

### Good prompts to try

```text
SlidingWindowLog keeps timestamps in a Python list, appended in time order, and count(now) rebuilds the whole list
on every request. Rewrite it with collections.deque so count(now) pops from the left and stops at the first
timestamp still inside the window. Keep the eviction rule exactly: drop t when t <= now - window.
Call self._metrics.record_examined() once per timestamp you look at. Keep time_until_below working.
```

```text
Here is my new count(now). Over 3,000 calls where each call appends one timestamp, how many timestamps can it
examine in total in the worst case, and why? Is there any input where one call examines many? Is that a problem?
```

### Where the AI tends to be almost right

- **Boundary ulta karna.** Rewrite mein AI likhta hai `if self._log[0] >= cutoff: break`, yaani Part 1 wala bug wapas. `quota_frees_up_exactly_at_window_end` aur `downgrade_keeps_used_quota` phir fail. Prompt mein rule likh ke do, aur diff mein sabse pehle ye line padho.
- **`bisect` + `del self._log[:i]`.** Python-specific shortcut: list sorted hai toh `bisect` se cutoff dhoondo aur slice delete karo. Do jaal hain. `bisect_left(log, cutoff)` exactly-cutoff wale timestamp ko rakhta hai (boundary bug wapas, wahi do tests fail); sahi `bisect_right` hai. Aur `del log[:i]` poori list ko left shift karta hai, O(n), bas `Metrics` ko dikhta nahi. Counter pass, asli cost wahi.
- **`self._log.pop(0)` loop mein.** Counter pass ho jaayega (sirf head dekha), par `list.pop(0)` har baar baaki saare elements khiskata hai: O(n) per removal. Counter ek proxy hai; asli cost samjho aur `deque.popleft()` lo.
- **`set` ya `dict.fromkeys`.** "Unique timestamps rakho" sundar lagta hai, par same instant pe 5 burst requests ek ban jaati hain. `quota_caps_requests_per_window` samet chaar tests toot jaate hain. Same-instant requests normal hain (fixed clock pe burst).
- **Counter-based "sliding window counter"** (current + previous minute ka weighted count) suggest karna. O(1) memory ke saath accha approximation hai, par exact nahi; `window_log_stays_correct_after_evictions` aur `Retry-After` ka exact maan toot jaate hain. Interview mein trade-off ke roop mein bolo, chupke se swap mat karo.

<details class="disclosure"><summary>Solution walkthrough</summary>

```python nocheck
from collections import deque

self._log: deque[datetime] = deque()

def count(self, now: datetime) -> int:
    """Drops expired timestamps and returns how many requests are still inside the window. Amortised O(1)."""
    cutoff = now - self._window
    while self._log:
        self._metrics.record_examined()
        if self._log[0] > cutoff:   # the oldest is still inside: so is everything after it
            break
        self._log.popleft()          # t has left the window once now >= t + window
    return len(self._log)

def record(self, now: datetime) -> None:
    self._log.append(now)

def time_until_below(self, quota: int, now: datetime) -> timedelta:
    must_leave = len(self._log) - quota + 1
    if must_leave <= 0:
        return timedelta(0)
    self._metrics.record_examined(must_leave)   # deque indexing walks from the nearer end
    return self._log[must_leave - 1] + self._window - now
```

Har timestamp ek baar `append` hota hai aur zyada se zyada ek baar `popleft`, aur har call ek extra "ruk jao" wala check karta hai. Toh N requests pe total kaam ≤ 2N: amortised O(1). Test mein 4,499 examined aaye (3,375,749 se). Ek call bahut saare evict kar sakta hai (client ek ghante baad lauta), par wo kaam pehle ki requests ne "prepay" kiya hai.

`deque[i]` beech ke index pe O(n) hai (`deque` blocks ki linked list hai), isliye `time_until_below` utne hi examined record karta hai jitne wo chalta hai. Ye sirf denial pe chalta hai aur normally `must_leave` 1 hota hai; downgrade ke baad (25 in window, quota 20) wo 6 tak jaata hai. Ye quota se bounded hai, isliye theek hai. Zor se bolo: "Timestamps time order mein aate hain, toh expired hamesha head pe hote hain. Deque left se pop karta hai aur pehle zinda timestamp pe ruk jaata hai. Boundary rule wahi rakha jo Part 1 mein theek kiya. Memory abhi bhi O(quota) per client hai; bahut bade quota pe sliding window counter ya fixed buckets (per second count) memory bachaate hain, exactness ki keemat pe."

</details>

## What the interviewer grades here

| Kya dekhte hain | Strong signal | Weak signal |
|---|---|---|
| Orientation | Tests chalaye, failure types alag kiye, dono limits ka contract bola | Seedha AI se "fix the rate limiter" |
| Time reasoning | Failing test ki timeline (time, tokens, `_last_refill`) likhi; `timedelta` pe hi rahe | `time.sleep` ya float seconds se "try" kiya |
| Root cause | Remainder carry kiya, boundary ko spec se match kiya | `Retry-After + 1`, ya `_last_refill = now` sirf jab token mila |
| Spec discipline | Plan change ke rules (settle, used carries over, window kept) bole aur test kiye | Naya full bucket ya naya window log |
| Python judgement | Lock ka reason bola (GIL ≠ atomic method), `deque` chuna, `bisect_left`/`pop(0)` ka trap pakda | "GIL hai toh safe hai", `list.pop(0)` loop |
| AI use | Narrow prompts, rule prompt mein likha, diff mein boundary line pehle padhi | Rewrite bina padhe accept, boundary ulti |
| Verification | Har part ke baad saare 17 tests, regression guards pe dhyaan | Sirf target test |
| Communication | Har fix ka cause aur trade-off (deque memory, plan-change remainder) ek line mein | Chup-chaap typing |

## Quick recap

- Pehle tests chalao aur failure ka **type** padho: wrong value, `NotImplementedError`, ya "correct par dheema".
- Rate limiter ke bugs time pe dikhte hain: failing test ki timeline likho (time, tokens, `_last_refill`, window count).
- Time `timedelta` mein rakho (integer microseconds, exact), aware `datetime` ke saath; float seconds boundary tests ko flaky banate hain.
- Bucket: floor division theek hai, remainder phenkna bug hai. `_last_refill += earned * refill_every`; full bucket pe `_last_refill = now`.
- Window: spec "`now < t + window`" → drop jab `t <= now - window`. `Retry-After` aur eviction ek hi rule follow karein.
- Plan change: purane rate pe settle, `used` carry over, window same; sab `with s.lock:` ke andar. GIL method ko atomic nahi banata.
- Part 3: sorted arrivals → `collections.deque`, left se `popleft`, pehle zinda timestamp pe break. `bisect_left`, `list.pop(0)` aur `set` teeno almost right hain.

::: card
@q Token bucket ke `refill` mein har call pe `self._last_refill = now` karne se kya galat hota hai?
@a `(now - last) // refill_every` ka remainder (jo time ek poora token nahi bana paaya) har call pe mit jaata hai. Jo client refill interval se tez poll karta hai (har 900 ms, interval 1 s), use kabhi token nahi milta. Fix: `self._last_refill += earned * self._refill_every`, taaki remainder agle call tak chale.
:::

::: card
@q Full bucket pe `_last_refill = now` kyun zaroori hai?
@a Full bucket kuch kama nahi sakta. Agar time bank hota raha toh lamba idle client burst khatam karte hi turant (poore interval se pehle) naya token paa lega. Isliye capacity pe pahunchte hi clock reset. `now - elapsed % refill_every` wala one-liner bhi tabhi sahi hai jab ye rule saath ho.
:::

::: card
@q Rate limiter mein time `float` seconds ki jagah `timedelta` mein kyun?
@a `timedelta` andar se integer microseconds hai, toh `//`, `%`, compare sab exact hain. Float mein `0.1 + 0.2 != 0.3`, aur "exactly window ke end pe" jaise boundary checks kabhi pass, kabhi fail hote hain. Saath mein aware `datetime` rakho: naive aur aware compare karne pe `TypeError` aata hai.
:::

::: card
@q Sliding window ka spec hai "request `t` tab tak count hoti hai jab tak `now < t + window`". Python mein eviction condition kya hogi?
@a `t` bahar hai jab `now >= t + window`, yaani `t <= now - window`. Deque mein: `if self._log[0] > cutoff: break` warna `popleft()`. `bisect` use karo toh `bisect_right(log, cutoff)`; `bisect_left` exactly-cutoff wala timestamp rakh leta hai.
:::

::: card
@q Python mein GIL hai, phir bhi `allow` aur `change_plan` ko `threading.Lock` kyun chahiye?
@a GIL ek bytecode instruction ko atomic rakhta hai, poore method ko nahi. Refill, token check, take, window record (ya plan change ke kai steps) ke beech thread switch ho sakta hai, toh do threads ek hi token le sakte hain ya purane bucket pe kaam kar sakte hain. Check-then-act ko ek client ke lock ke andar rakho.
:::

::: card
@q Dataclass mein `lock: threading.Lock = threading.Lock()` likhne mein kya galat hai?
@a Default ek hi baar banta hai, toh har instance ko wahi Lock milta hai: saare clients ek lock share karte hain. Dataclass error nahi deta kyunki Lock hashable hai. Sahi: `field(default_factory=threading.Lock)`. Ye mutable default argument wala hi family hai.
:::

::: card
@q Plan change pe "free reset" se kaise bachte ho?
@a Teen rule: purane bucket ko `refill(now)` karke purane rate pe settle karo; `used = old_capacity - tokens` carry karo (naye tokens = `max(0, new_burst - used)`); window log wahi rakho taaki purani requests naye quota mein count hon. Sab `with s.lock:` ke andar.
:::

::: card
@q Sliding window log ko Python mein amortised O(1) kaise banaoge, aur `list.pop(0)` kyun nahi?
@a Timestamps time order mein aate hain, toh expired hamesha head pe. `collections.deque` lo, `popleft()` karo jab tak timestamp bahar hai, pehle zinda pe ruk jao: har timestamp ek baar add, ek baar remove, N requests pe ≤ 2N kaam. `list.pop(0)` aur `del log[:i]` har baar baaki list ko shift karte hain (O(n)), bas counter ko dikhta nahi.
:::

::: quiz
@q Bucket capacity 5, ek token per second. Bucket 10:00:00 pe khaali hua. Starter ka `refill` har call pe `self._last_refill = now` karta hai. Client har 900 ms pe `allow` bulata hai. 9 second mein kitne allow honge?
@options
- 0
- 9
- 5
- 4
@answer 1
@explain Har call pe elapsed sirf 900 ms hai, `timedelta(milliseconds=900) // timedelta(seconds=1)` 0 hai, aur `_last_refill = now` us 900 ms ko mita deta hai. Token kabhi poora nahi banta. Sahi code mein 1.8, 2.7, ... 9.0 s pe 9 allow hote.
:::

::: quiz
@q AI ne Part 3 ke liye ye diya: `i = bisect.bisect_left(self._log, now - self._window); del self._log[:i]`. Kya hoga?
@options
- Sab tests pass, aur kaam sach mein O(1) amortised hai
- Sirf performance test fail hoga
- `TypeError`, kyunki `bisect` `datetime` compare nahi kar sakta
- Exactly-cutoff wala timestamp bacha rahega (boundary bug wapas), aur `del` slice list ko shift karta hai, toh asli cost O(n) hai
@answer 4
@explain `bisect_left` cutoff ke barabar wale element se pehle ka index deta hai, toh `t == cutoff` wala timestamp rakha jaata hai: spec ke hisaab se wo bahar hona chahiye tha. `bisect_right` boundary theek karta hai, par `del log[:i]` baaki list ko move karta hai, jo `Metrics` counter nahi dekhta.
:::

::: quiz
@q FREE (burst 5, 1 token/s) client ka bucket 10:00:00 pe khaali. 10:00:03 pe PRO (burst 10) pe upgrade. Rule: purane rate pe settle, used carry over. Usi instant pe kitni requests allow hongi?
@options
- 10
- 8
- 5
- 3
@answer 2
@explain Settle: 3 s mein 3 FREE tokens, toh used = 5 - 3 = 2. PRO tokens = 10 - 2 = 8. Bina settle ke 5, full reset pe 10, aur `min(tokens, new_burst)` pe 3.
:::

::: quiz
@q Ek teammate kehta hai "Python mein GIL hai, toh `change_plan` mein `with s.lock:` hata do, simple rahega". Sabse sahi jawab kaunsa hai?
@options
- Theek hai, GIL ki wajah se ek waqt pe ek hi thread chalta hai, toh race ho hi nahi sakti
- Theek hai, bas `s.plan` aur `s.bucket` ko ek tuple mein assign kar do
- Nahi: GIL sirf ek bytecode ko atomic rakhta hai; refill, used, naya bucket aur plan set kai steps hain, aur beech mein `allow` purane bucket se token le sakta hai
- Nahi, kyunki bina lock ke `change_plan` `RuntimeError` raise karega
@answer 3
@explain Thread switch kisi bhi do bytecodes ke beech ho sakta hai. `allow` jo lock leta hai wahi lock yahan chahiye, warna check-then-act atomic nahi rehta. Koi exception nahi aata, bas galat state chupke se ban jaati hai, isliye koi test ise deterministic tareeke se nahi pakadta.
:::

::: quiz
@q Part 3 rewrite ke baad 3,000 requests pe quota check ne 4,499 timestamps dekhe. Ye "amortised O(1)" kyun kehlata hai, jabki ek call kabhi hazaaron timestamps pop kar sakta hai?
@options
- Kyunki `deque` ke saare operations O(1) hain, indexing bhi
- Kyunki `Metrics` sirf head ginta hai
- Kyunki window chhoti hai
- Kyunki har timestamp ek hi baar append aur ek hi baar pop hota hai, toh N calls ka total kaam ≤ 2N
@answer 4
@explain Kabhi-kabhi ek call mehenga hota hai, par wo kaam pehle ki requests ne add karte waqt "prepay" kiya. Total bounded hai, average per call constant. `deque` ka beech ka index O(1) nahi hai, isliye wo reason galat hai.
:::

::: quiz
@q Downgrade ke baad window mein 25 timestamps hain aur naya quota 20. `Retry-After` nikaalne ke liye kaunsa timestamp dekhoge?
@options
- 6th sabse purana (25 - 20 + 1)
- Sabse purana
- Sabse naya
- 20th sabse purana
@answer 1
@explain Count quota se neeche (19) tab aayega jab 6 timestamps nikal jaayein, toh 6th sabse purana jab bahar jaayega tab pehli request allow hogi. Sirf sabse purana dekha toh client jaldi aake phir deny hoga.
:::
