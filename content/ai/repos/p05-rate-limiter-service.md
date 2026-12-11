# Practice repo: Rate Limiter Service

API gateway ke peeche baitha ek rate limiter: har client ek plan (FREE ya PRO) pe registered hai, aur har request `allow(clientId)` se guzarti hai, jo ek `Decision` lautata hai: allowed ya denied, abhi kitni requests bachi hain (`X-RateLimit-Remaining`), aur kitne second baad retry karna hai (`Retry-After`). Request tabhi allowed hai jab **dono** limits haan bolein: ek token bucket (burst) aur ek sliding window log (per-minute quota). Repo mein 10 Java files aur ek plain-JDK `TestMain` hai. Abhi 9 tests pass aur 8 fail ho rahe hain. Teen parts: do bugs jo time ke saath dikhte hain, ek feature (plan change), ek optimisation.

Upar se **starter** download karo, IntelliJ mein AI assistant ke saath kholo, aur 60 minute ka timer lagao. Round ka format [ai-01](#/topic/ai-01) mein, naya code padhna [ai-02](#/topic/ai-02) mein, AI se kaam lena [ai-03](#/topic/ai-03) mein, debugging method [ai-04](#/topic/ai-04) mein. Token bucket aur sliding window ki theory [hld-20](#/topic/hld-20) mein hai, aur poora distributed design [hld-d02](#/topic/hld-d02) mein.

| Minute | Kya karna hai |
|---|---|
| 0–8 | Tests chalao, repo ka map banao, dono limits ka contract bolo |
| 8–28 | Part 1: refill ka bug aur window boundary ka bug |
| 28–43 | Part 2: `changePlan` bina free reset ke |
| 43–55 | Part 3: quota check ko amortised O(1) |
| 55–60 | Kya kiya, kya risk hai, aage kya karte |

## Setup aur pehle 8 minute

1. Zip kholo, IntelliJ mein **Open** → folder, `src` pe right-click → **Mark Directory as** → **Sources Root**. `TestMain` run karo. Terminal se:

   ```text
   javac -d out $(find src -name "*.java") && java -cp out ratelimit.TestMain
   ```

2. Output padho, code nahi. Teen tarah ke failures dikhenge: `AssertionError` jisme "expected true but was false" ya "expected 9 but was 0" (logic galat), `UnsupportedOperationException` (feature hai hi nahi), aur ek `AssertionError` jisme "examined 37502499 logged timestamps" (correct hai par dheema). Har type alag part hai.
3. Repo ka map, ek-ek line mein, zor se bolo:
   - `model/`: `Plan` enum aur `Decision` record (allowed, remaining, retryAfterSeconds).
   - `config/`: `PlanLimits` (burst, refillEvery, quota) aur `LimitConfig` (har plan ki limits + quota window). Defaults: FREE 5 burst, 1 token/second, 20/minute; PRO 10 burst, 1 token/200 ms, 100/minute.
   - `limiter/TokenBucket`: burst limit. `refill(now)` kamaaye hue tokens jodta hai, `take()` ek nikaalta hai.
   - `limiter/SlidingWindowLog`: quota. Har allowed request ka timestamp yaad rakhta hai; `count(now)` purane hata ke ginta hai.
   - `service/RateLimiterService`: `register`, `allow`, `changePlan`. Har client ka apna lock (`synchronized (s)`), taaki ek busy client baaki sabko na roke.
   - `support/`: `MutableClock` (test ka time), `Metrics` (quota check ne kitne timestamps dekhe).
4. Contract dhoondo aur bolo, kyunki dono bugs isi contract se bhatke hue hain:
   - Bucket: **har `refillEvery` pe ek token**, chahe tum kitni baar bhi `allow` bulao. Baar-baar poochne se token na jaldi aana chahiye, na late.
   - Window: **request `t` pe hui toh wo `now < t + window` tak count hoti hai**. Ye line `SlidingWindowLog` ke javadoc mein likhi hai. Code usse match karta hai ya nahi, wahi Part 1 hai.

::: tip
Rate limiter ke bugs aksar "time ke saath" dikhte hain: pehli request sahi, burst sahi, sab basic tests green, aur phir kisi khaas rhythm pe (har 900 ms) ya kisi khaas second pe (exactly window ke end pe) galat. Isliye failing test ki **timeline** kaagaz pe likho: kaunsi request kis time pe, bucket mein kitne tokens, window mein kitne timestamps. AI ko bhi yahi timeline do.
:::

## Part 1: failing tests pass karao

::: interview
"Support pe complaint aayi hai: kuch FREE clients bolte hain ki wo har second se kam pe retry karte hain aur unhe kabhi allow nahi milta. Ek aur client bolta hai ki usne `Retry-After` ke hisaab se exactly utna wait kiya aur phir bhi 429 mila. Teen tests fail ho rahe hain: `partial_refill_is_kept`, `steady_retry_client_is_not_starved`, `quota_frees_up_exactly_at_window_end`. Theek karo, public API mat badalna."
:::

Do alag symptoms, do alag files. `steady_retry_client_is_not_starved` kehta hai "expected 9 but was 0": bucket khaali karke client har 900 ms pe retry karta hai aur 10 mein se ek bhi baar allow nahi hota, jabki 9 seconds mein 9 token aane chahiye the. `partial_refill_is_kept` usi ka chhota version hai (1.5 s pe ek token mila, 2.0 s pe doosra nahi). `quota_frees_up_exactly_at_window_end` alag kahani hai: denial pe `Retry-After: 44` aaya, client ne exactly 44 second wait kiya, aur phir bhi denied.

<details class="disclosure"><summary>Hint</summary>

Pehle bug ke liye `TokenBucket.refill` ki timeline likho: bucket khaali at 10:00:00, phir calls at 0.9 s, 1.8 s, 2.7 s. Har call pe `elapsedMillis`, `earned` aur `lastRefill` kya hain? Jo 900 ms ek call mein "kamaaye par poore token tak nahi pahunche", wo agle call tak kahan jaate hain?

Doosre ke liye: 10:01:00 pe `cutoff = now - window = 10:00:00`. Jo request exactly 10:00:00 pe hui thi, spec ke hisaab se wo andar hai ya bahar? `ts.isBefore(cutoff)` us timestamp ke liye kya bolta hai?

</details>

### Good prompts to try

```text
Here is TokenBucket.refill and a failing test:
  FAIL steady_retry_client_is_not_starved: expected 9 but was 0
The bucket (capacity 5, one token per 1000 ms) is empty at t=0; the client then calls allow() every 900 ms, 10 times.
Make a table: call time, elapsedMillis, earned, tokens, lastRefill after the call.
Then say in one sentence why no token is ever earned. Do not write a fix yet.
```

```text
SlidingWindowLog's javadoc says: a request made at t counts while now < t + window.
Here is count(now). For window = 60 s, a timestamp t = 10:00:00 and now = 10:01:00,
does the code keep or evict t? Does that match the javadoc? Answer only with the reasoning.
```

### Where the AI tends to be almost right

- **`lastRefill = now` sirf tab jab token mila.** AI aksar `if (earned > 0) { tokens += earned; lastRefill = now; }` deta hai. Starvation aadhi theek hoti hai (900 ms wala client ab 10 mein se 5 baar allow hota hai), par remainder abhi bhi phenka ja raha hai: 1.8 s pe token mila aur `lastRefill` 1.8 pe chala gaya, jabki token 1.0 pe pura hua tha. Dono tests fail hi rehte hain. Sahi fix: `lastRefill` ko sirf utna aage badhao jitne intervals ka paisa diya, `lastRefill.plusMillis(earned * interval)`.
- **Full bucket pe time "bank" karna.** Remainder carry karne ke baad AI ye line bhool jaata hai: bucket full ho toh `lastRefill = now`. Iske bina 10.5 s idle client ke paas 0.5 s ka "advance" hota hai aur bucket khaali hote hi 0.5 s mein naya token mil jaata hai. Basic test `full_bucket_does_not_bank_idle_time` (jo starter mein pass hota hai) isi ko pakadta hai: Part 1 ke baad saare tests chalao, sirf teen target tests nahi.
- **`double tokens`.** Fractional tokens bhi chalte hain, par `tokens()` ka type, `take()` ka check (`>= 1`) aur floating-point drift (0.1 + 0.2) sab badalte hain. Integer tokens + carried remainder chhota, exact diff hai.
- **Window bug pe `Retry-After` mein +1 kar dena.** AI kehta hai "Retry-After ek second zyada bhejo, problem khatam". Client khush, par contract (`now < t + window`) ab bhi galat hai, aur `quota_caps_requests_per_window` (jo `Retry-After: 44` expect karta hai) toot jaata hai. Symptom nahi, eviction ka condition theek karo.

<details class="disclosure"><summary>Solution walkthrough</summary>

**Cause 1: remainder phenka ja raha tha.** Starter ka `refill`:

```java nocheck
long elapsedMillis = Duration.between(lastRefill, now).toMillis();
long earned = elapsedMillis / refillEvery.toMillis();
tokens = (int) Math.min(capacity, tokens + earned);
lastRefill = now;                       // the part of elapsed that did not make a whole token is lost
```

Integer division khud galat nahi hai; galat ye hai ki `lastRefill = now` us remainder ko mita deta hai. 900 ms wale client ki timeline: 0.9 s pe earned 0, `lastRefill` 0.9 pe; 1.8 s pe phir sirf 900 ms elapsed, earned 0, `lastRefill` 1.8 pe... hamesha 0. Jo client jitna zyada poll kare, utna kam paaye: ye "starvation" hai. Fix:

```java nocheck
public void refill(Instant now) {
    long intervalMillis = refillEvery.toMillis();
    long elapsedMillis = Duration.between(lastRefill, now).toMillis();
    if (elapsedMillis <= 0) return;
    long earned = elapsedMillis / intervalMillis;
    if (earned > 0) {
        tokens = (int) Math.min(capacity, tokens + earned);
        lastRefill = lastRefill.plusMillis(earned * intervalMillis);   // pay out whole intervals, keep the rest
    }
    if (tokens == capacity) lastRefill = now;   // a full bucket earns nothing: don't bank time while full
}
```

**Cause 2: inclusive boundary.** `count(now)` mein `removeIf(ts -> ts.isBefore(cutoff))` tha, yaani `ts == cutoff` wala timestamp bacha rehta tha. Spec "`now < t + window`" ko ulta karo: `t` bahar hai jab `t <= now - window`, yaani `!t.isAfter(cutoff)`:

```java nocheck
log.removeIf(ts -> {
    metrics.recordExamined();
    return !ts.isAfter(cutoff);         // t has left the window once now >= t + window
});
```

`Retry-After` ka calculation (`timeUntilBelow`) pehle se `t + window - now` tha, toh wo spec ke hisaab se sahi tha; window ka count spec se alag tha. Isliye client ne bilkul sahi wait kiya aur phir bhi deny hua: do jagah ek hi rule do tarah se likha gaya tha.

Saare tests chalao: ab 12 pass, 5 fail (Part 2 ke 4, Part 3 ka 1). Zor se bolo: "Bucket bug: refill har call pe adhoore interval ka time phenk raha tha, isliye tez retry karne wala client bhookha reh gaya. Window bug: boundary inclusive thi, jabki `Retry-After` exclusive maan ke calculate ho raha tha. Dono ka fix wahi hai jahan rule likha hai, service mein patch nahi."

</details>

## Part 2: plan change mid-window

::: interview
"Customer FREE se PRO pe upgrade karta hai aur chahta hai ki naya limit turant lage. `changePlan` implement karo. Ek shart: plan badalna free reset nahi hona chahiye. Jo burst use ho chuka wo use hua hi maana jaayega (naye tokens = naya burst minus used, zero se kam nahi), ab tak kamaaye tokens purane rate pe hisaab hon, aur window mein jo requests ho chuki hain wo naye quota mein bhi count hongi. Warna log downgrade-upgrade karke limit reset kar lenge."
:::

Tests: `upgrade_takes_effect_immediately` (FREE ke 5 use, upgrade, PRO ke 10 mein se sirf 5 aur), `downgrade_keeps_used_burst` (PRO ke 7 use, FREE ka burst 5, toh 0 tokens), `downgrade_keeps_used_quota` (PRO pe ek minute mein 25 requests, FREE quota 20, toh denied with `Retry-After: 55`), `plan_change_settles_old_rate_first` (FREE bucket khaali, 3 s baad upgrade: 8 milne chahiye).

<details class="disclosure"><summary>Hint</summary>

Teen cheezein, isi order mein, client ke lock ke andar: (1) purane bucket ko `refill(now)` karo taaki ab tak ka time purane rate pe settle ho jaaye; (2) `used = capacity - tokens`; (3) naya `TokenBucket` naye plan ke size ka, `max(0, newBurst - used)` tokens ke saath. Window log ko chhuna hi nahi hai: `allow()` quota har baar `config.limits(s.plan)` se padhta hai.

</details>

### Good prompts to try

```text
Implement RateLimiterService.changePlan(clientId, newPlan). Context:
- ClientState has Plan plan, TokenBucket bucket, final SlidingWindowLog window; it is guarded by synchronized (s).
- TokenBucket has refill(now), tokens(), capacity(), and a constructor TokenBucket(capacity, refillEvery, tokens, now).
- allow() reads the quota from config.limits(s.plan) on every call.
Rules: settle the old bucket at the old rate first; used = old capacity - tokens; new tokens = max(0, new burst - used);
keep the window log as it is. Return only the method, Java 21, no new fields.
```

```text
Here is my changePlan and the test plan_change_settles_old_rate_first. Walk through it with the clock:
FREE bucket emptied at 10:00:00, changePlan(PRO) at 10:00:03, then 12 calls to allow() at 10:00:03.
How many are allowed with my code, and why? Do not change the code.
```

### Where the AI tends to be almost right

- **`TokenBucket.full(...)` for the new plan.** Sabse aam suggestion: "naye plan ka naya bucket bana do". Ye wahi free reset hai jo interviewer ne mana kiya; upgrade test 10 dega (5 chahiye) aur downgrade test allow kar dega.
- **`min(tokens, newBurst)`.** Upgrade pe client ko kuch nahi milta (0 tokens hi rehte hain, test 5 maangta hai) aur downgrade pe 3 bache tokens rakh leta hai, jabki 7 use ho chuke the. Rule "used carries over" hai, "tokens carry over" nahi.
- **Settle bhool jaana.** Bina `refill(now)` ke `used` stale `tokens` se nikalta hai: 3 s mein kamaaye 3 FREE tokens gayab, aur upgrade ke baad 8 ki jagah 5 milte hain.
- **Naya `SlidingWindowLog` banana** "kyunki plan naya hai". Downgrade ke baad 25 purani requests bhool jaata hai aur FREE client ko us minute mein phir se 20 de deta hai; `downgrade_keeps_used_quota` fail. Aur agar `synchronized (s)` chhoot gaya toh `allow` aur `changePlan` ek saath bucket badal sakte hain.

<details class="disclosure"><summary>Solution walkthrough</summary>

```java nocheck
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
```

Window ko haath nahi lagaya: `allow()` har call pe `config.limits(s.plan).quota()` padhta hai, toh plan badalte hi naya quota purane timestamps pe lagta hai. `downgrade_keeps_used_quota` mein 25 timestamps hain aur FREE quota 20, toh 25 - 20 + 1 = 6 purane timestamps nikalne honge; chhatha sabse purana 10:00:00 ka hai, isliye `Retry-After` = 10:01:00 - 10:00:05 = 55.

Ek trade-off zor se bolo: naya bucket `lastRefill = now` se shuru hota hai, toh plan change ke waqt agle token ki taraf ka adhoora interval (max ek purane interval) chhoot jaata hai. Ye ek baar ka, ek token se kam ka nuksaan hai; Part 1 wala bug yahi har call pe karta tha. Agar interviewer exact chahe, toh remainder ko naye rate mein convert karna padega (`remainderMillis * newInterval / oldInterval`), aur wo bolne layak follow-up hai, likhne layak nahi.

</details>

## Part 3: quota check ko amortised O(1)

::: interview
"PRO clients ka quota hum 10,000 per minute kar rahe hain aur gateway ka CPU badh gaya hai. Profile kehta hai `SlidingWindowLog.count` mein time ja raha hai. Har request pe constant (amortised) kaam hona chahiye. Koi aur test nahi tootna chahiye."
:::

Test `quota_check_is_amortised_constant` 10,000 requests bhejta hai, har ek 12 ms baad, toh kisi bhi minute mein lagbhag 5,000 timestamps window mein hote hain. `Metrics` gin raha hai ki quota check ne kitne timestamps dekhe: abhi 37.5 million, target 30,000 ya kam (3 per request). `window_log_stays_correct_after_evictions` abhi **pass** ho raha hai, aur ye rewrite ke baad bhi pass hona chahiye: ye regression guard hai, target nahi.

<details class="disclosure"><summary>Hint</summary>

`removeIf` har call pe poori list padhta hai, chahe sirf ek timestamp expire hua ho. Timestamps kis order mein aate hain? Agar time order mein hain, toh expired wale hamesha kahan honge, aur pehla non-expired dikhte hi kya kar sakte ho?

</details>

### Good prompts to try

```text
SlidingWindowLog keeps timestamps in an ArrayList, appended in time order, and count(now) calls removeIf over
the whole list on every request. Rewrite it with an ArrayDeque so count(now) evicts from the head and stops at
the first timestamp still inside the window. Keep the eviction rule exactly: evict t when !t.isAfter(now - window).
Call metrics.recordExamined() once per timestamp you look at. Also update timeUntilBelow, which uses log.get(i).
```

```text
Here is my new count(now). Over 10,000 calls where each call adds one timestamp, how many timestamps can it
examine in total in the worst case, and why? Is there any input where one call examines many? Is that a problem?
```

### Where the AI tends to be almost right

- **Boundary ulta karna.** Rewrite mein AI likhta hai `while (log.peekFirst().isBefore(cutoff)) log.pollFirst();`, yaani Part 1 wala bug wapas. `quota_frees_up_exactly_at_window_end` aur `downgrade_keeps_used_quota` phir fail. Prompt mein rule likh ke do, aur diff mein sabse pehle ye line padho.
- **`ArrayList` pe `while (...) log.remove(0)`.** Counter pass ho jaayega (sirf head dekha), par `remove(0)` har baar poora array ek jagah khiskata hai: O(n) per removal, bas `Metrics` ko dikhta nahi. Counter ek proxy hai; asli cost samjho aur `ArrayDeque` lo.
- **`TreeSet<Instant>` aur `headSet(cutoff, true).clear()`.** Sundar lagta hai, par set duplicates nahi rakhta: 10:00:00 pe 5 burst requests ek hi timestamp ban jaati hain, count 5 ki jagah 1. `quota_caps_requests_per_window` pakad leta hai. Same-instant requests normal hain (fixed clock pe burst).
- **Counter-based "sliding window counter"** (current + previous minute ka weighted count) suggest karna. O(1) memory ke saath accha approximation hai, par exact nahi; `window_log_stays_correct_after_evictions` aur `Retry-After` ka exact maan toot jaate hain. Interview mein trade-off ke roop mein bolo, chupke se swap mat karo.

<details class="disclosure"><summary>Solution walkthrough</summary>

```java nocheck
private final Deque<Instant> log = new ArrayDeque<>();

/** Drops expired timestamps and returns how many requests are still inside the window. Amortised O(1). */
public int count(Instant now) {
    Instant cutoff = now.minus(window);
    while (!log.isEmpty()) {
        metrics.recordExamined();
        if (log.peekFirst().isAfter(cutoff)) break;   // the oldest is still inside: so is everything after it
        log.pollFirst();
    }
    return log.size();
}

public void record(Instant now) {
    log.addLast(now);
}

public Duration timeUntilBelow(int quota, Instant now) {
    int mustLeave = log.size() - quota + 1;
    if (mustLeave <= 0) return Duration.ZERO;
    Iterator<Instant> it = log.iterator();
    Instant ts = null;
    for (int i = 0; i < mustLeave; i++) {
        metrics.recordExamined();
        ts = it.next();
    }
    return Duration.between(now, ts.plus(window));
}
```

Har timestamp ek baar `addLast` hota hai aur zyada se zyada ek baar `pollFirst`, aur har call ek extra "ruk jao" wala check karta hai. Toh N requests pe total kaam ≤ 2N: amortised O(1). Test mein ~15,000 examined aaye (37.5 million se). Ek call bahut saare evict kar sakta hai (client ek ghante baad lauta), par wo kaam pehle ki requests ne "prepay" kiya hai.

`timeUntilBelow` sirf denial pe chalta hai aur normally `mustLeave` 1 hota hai; downgrade ke baad (25 in window, quota 20) wo 6 tak jaata hai. Ye quota se bounded hai, isliye theek hai. Zor se bolo: "Timestamps time order mein aate hain, toh expired hamesha head pe hote hain. Deque head se evict karta hai aur pehle zinda timestamp pe ruk jaata hai. Boundary rule wahi rakha jo Part 1 mein theek kiya. Memory abhi bhi O(quota) per client hai; bahut bade quota pe sliding window counter ya fixed buckets (per second count) memory bachaate hain, exactness ki keemat pe."

</details>

## What the interviewer grades here

| Kya dekhte hain | Strong signal | Weak signal |
|---|---|---|
| Orientation | Tests chalaye, failure types alag kiye, dono limits ka contract bola | Seedha AI se "fix the rate limiter" |
| Time reasoning | Failing test ki timeline (time, tokens, lastRefill) likhi | `Thread.sleep` ya random times se "try" kiya |
| Root cause | Remainder carry kiya, boundary ko spec se match kiya | `Retry-After + 1`, ya `lastRefill` sirf earned > 0 pe |
| Spec discipline | Plan change ke rules (settle, used carries over, window kept) bole aur test kiye | Naya full bucket ya naya window log |
| AI use | Narrow prompts, rule prompt mein likha, diff mein boundary line pehle padhi | Rewrite bina padhe accept, boundary ulti |
| Verification | Har part ke baad saare 17 tests, regression guards pe dhyaan | Sirf target test |
| Communication | Har fix ka cause aur trade-off (deque memory, plan-change remainder) ek line mein | Chup-chaap typing |

## Quick recap

- Pehle tests chalao aur failure ka **type** padho: wrong value, missing feature, ya "correct par dheema".
- Rate limiter ke bugs time pe dikhte hain: failing test ki timeline likho (time, tokens, `lastRefill`, window count).
- Bucket: integer division theek hai, remainder phenkna bug hai. `lastRefill` ko sirf paid-out intervals jitna badhao; full bucket pe `lastRefill = now`.
- Window: spec "`now < t + window`" → evict jab `!t.isAfter(now - window)`. `Retry-After` aur eviction ek hi rule follow karein.
- Plan change: purane rate pe settle, `used` carry over, window same; sab client ke lock ke andar.
- Part 3: sorted arrivals → `ArrayDeque`, head se evict, pehle zinda timestamp pe break. Amortised O(1), boundary wahi.
- AI ka "almost right": `Retry-After + 1`, `TokenBucket.full` on plan change, `isBefore` in the deque rewrite, `TreeSet` jo duplicates kha jaata hai.

::: card
@q Token bucket ka refill "har call pe `lastRefill = now`" karne se kya galat hota hai?
@a Jo time ek poora token nahi bana paaya (remainder) wo har call pe mit jaata hai. Jo client refill interval se tez poll karta hai (har 900 ms, interval 1 s), use kabhi token nahi milta: jitna zyada poochho, utna kam milo. Fix: `lastRefill = lastRefill + earned * interval`, taaki remainder agle call tak chale.
:::

::: card
@q Full bucket pe `lastRefill = now` kyun zaroori hai?
@a Full bucket kuch kama nahi sakta. Agar time bank hota raha toh lamba idle client burst khatam karte hi turant (poore interval se pehle) naya token paa lega. Isliye capacity pe pahunchte hi clock reset.
:::

::: card
@q Sliding window ka spec hai "request `t` tab tak count hoti hai jab tak `now < t + window`". Eviction condition kya hogi?
@a `t` bahar hai jab `now >= t + window`, yaani `t <= now - window`, yaani `!t.isAfter(cutoff)`. `t.isBefore(cutoff)` likha toh exactly boundary wala timestamp bacha rahega aur `Retry-After` maanne wala client phir deny hoga.
:::

::: card
@q Allowed decision mein `remaining` kaise nikaalte ho jab do limits hain?
@a Dono mein se jo kam ho: `min(tokens after take, quota - inWindow - 1)`. Client ko wahi number batana hai jo agli request pe sach mein kaam aaye.
:::

::: card
@q Denied decision ka `Retry-After` do limits ke saath kaise nikaalte ho?
@a Jo limit rok rahi hai uska wait lo, dono rok rahi hain toh dono ka **max**: bucket ka "agla token kab", window ka "(n - quota + 1)-th sabse purana timestamp kab bahar jaayega". Seconds mein upar ki taraf round karo (ceil), warna client ek second jaldi aake phir deny hoga.
:::

::: card
@q Plan change pe "free reset" se kaise bachte ho?
@a Teen rule: purane bucket ko `refill(now)` karke purane rate pe settle karo; `used = oldCapacity - tokens` carry karo (naye tokens = `max(0, newBurst - used)`); window log wahi rakho taaki purani requests naye quota mein count hon. Sab client ke lock ke andar.
:::

::: card
@q Sliding window log ko amortised O(1) kaise banaoge?
@a Timestamps time order mein aate hain, toh expired hamesha head pe. `ArrayDeque` lo, head se `pollFirst` karo jab tak timestamp bahar hai, pehle zinda pe ruk jao. Har timestamp ek baar add, ek baar remove: N requests pe ≤ 2N kaam.
:::

::: card
@q Part 3 mein `TreeSet<Instant>` ya `ArrayList.remove(0)` kyun nahi?
@a `TreeSet` duplicates hata deta hai: same instant pe 5 burst requests 1 gini jaayengi. `ArrayList.remove(0)` har removal pe poora array shift karta hai (O(n)); `Metrics` counter pass ho jaata hai par asli cost wahi rehti hai.
:::

::: quiz
@q Bucket capacity 5, ek token per 1000 ms. Bucket 10:00:00 pe khaali hua. Starter ka `refill` har call pe `lastRefill = now` karta hai. Client har 900 ms pe `allow` bulata hai. 9 second mein kitne allow honge?
@options
- 9
- 5
- 0
- 4
@answer 3
@explain Har call pe elapsed sirf 900 ms hai, earned 0, aur `lastRefill = now` us 900 ms ko mita deta hai. Token kabhi poora nahi banta. Sahi code mein 1.8, 2.7, ... 9.0 s pe 9 allow hote.
:::

::: quiz
@q Window 60 s, quota 20. Client ki 5 requests 10:00:00 pe hain. 10:01:00 pe `count(now)` chala, eviction `ts.isBefore(now.minus(window))` hai. Kya hoga?
@options
- 10:00:00 wali requests evict hongi
- 10:00:00 wali requests window mein bachi rahengi, kyunki `isBefore` barabar time pe false deta hai
- `DateTimeException`
- Sirf ek request evict hogi
@answer 2
@explain `cutoff` = 10:00:00 aur `t.isBefore(t)` false hai, toh wo bache rehte hain. Spec (`now < t + window`) ke hisaab se 10:01:00 pe wo bahar hain: `!t.isAfter(cutoff)` chahiye.
:::

::: quiz
@q AI ne refill ke liye ye fix diya: `if (earned > 0) { tokens += earned; lastRefill = now; }`. 900 ms wala client 9 second mein kitne allow paayega?
@options
- 9, bug theek ho gaya
- 5, kyunki remainder ab bhi phenka ja raha hai jab token milta hai
- 0
- 10
@answer 2
@explain 0.9 s pe kuch nahi (aur `lastRefill` 0 pe ruka), 1.8 s pe token aur `lastRefill` 1.8; phir 3.6, 5.4, 7.2, 9.0. Har token pe 0.8 s ka remainder gaya. `lastRefill.plusMillis(earned * interval)` hi sahi hai.
:::

::: quiz
@q FREE (burst 5, 1 token/s) client ka bucket 10:00:00 pe khaali. 10:00:03 pe PRO (burst 10) pe upgrade. Rule: purane rate pe settle, used carry over. Usi instant pe kitni requests allow hongi?
@options
- 10
- 5
- 8
- 3
@answer 3
@explain Settle: 3 s mein 3 FREE tokens, toh used = 5 - 3 = 2. PRO tokens = 10 - 2 = 8. Bina settle ke 5, full reset pe 10.
:::

::: quiz
@q Part 3 rewrite ke baad 10,000 requests pe quota check ne ~15,000 timestamps dekhe. Ye "amortised O(1)" kyun kehlata hai, jabki ek call kabhi hazaaron timestamps evict kar sakta hai?
@options
- Kyunki `ArrayDeque` ke saare operations O(1) hain
- Kyunki har timestamp zindagi mein ek hi baar add aur ek hi baar remove hota hai, toh N calls ka total kaam ≤ 2N
- Kyunki `Metrics` sirf head ginta hai
- Kyunki window chhoti hai
@answer 2
@explain Kabhi-kabhi ek call mehenga hota hai, par wo kaam pehle ki requests ne add karte waqt "prepay" kiya. Total bounded hai, average per call constant.
:::

::: quiz
@q Downgrade ke baad window mein 25 timestamps hain aur naya quota 20. Retry-After nikaalne ke liye kaunsa timestamp dekhoge?
@options
- Sabse purana
- Sabse naya
- 6th sabse purana (25 - 20 + 1)
- 20th sabse purana
@answer 3
@explain Count quota se neeche (19) tab aayega jab 6 timestamps nikal jaayein, toh 6th sabse purana jab bahar jaayega tab pehli request allow hogi. Sirf sabse purana dekha toh client jaldi aake phir deny hoga.
:::
