# Machine coding cheat sheet

> Machine coding mein teen cheezein tumhe pass karaati hain: **code chalta hai** (har level pe demo), **design badlav sehta hai** (naya requirement = nayi class ya config, rewrite nahi), aur **tum bolte rehte ho** (har decision ek line mein). Baaki sab inke baad.

Details: round types [mc-01](#/topic/mc-01), classic process [lld-04](#/topic/lld-04), Java toolkit [mc-02](#/topic/mc-02), live rounds [mc-03](#/topic/mc-03), code review [mc-04](#/topic/mc-04).

## 1. Teen round types

| Round | Time | Kya banate ho | Sabse bada risk | Win condition |
|---|---|---|---|---|
| Classic machine coding | 90–120 min + ~30 min viva | Poora in-memory app, `main` se demo | Time khatam, code nahi chala | Saare must-haves end-to-end chal rahe, saaf packages |
| Live feature | 45–60 min, interviewer dekh raha | Ek feature, Level 1 → 4 | Level 2 pe rewrite | Har level pe chalta demo, change chhota |
| Code review / extend | 45–60 min | Kisi aur ka code: bugs, smells, phir extend | Sirf style nits, asli bug miss | Blockers pehle, severity ke saath, fix + test |

## 2. Time plans

**Live feature round**

| Phase | 45 min | 60 min | 90 min |
|---|---|---|---|
| Clarify + assumptions | 0–5 | 0–6 | 0–8 |
| Model + skeleton (`main` compile) | 5–9 | 6–12 | 8–15 |
| Level 1 + demo | 9–20 | 12–24 | 15–32 |
| Level 2 | 20–30 | 24–34 | 32–47 |
| Level 3 | 30–40 | 34–46 | 47–62 |
| Level 4 / hardening | — | 46–55 | 62–77 (+ tests/concurrency till 84) |
| Wrap-up, viva | 40–45 | 55–60 | 84–90 |

**Classic round (90 min)**

| Minute | Step |
|---|---|
| 0–8 | Requirements, must-have vs good-to-have, assumptions comment |
| 8–20 | Entities, value objects, enums; relationships; service API signatures |
| 20–55 | Vertical slices: model + repository + service + `main` line per use case, run after each |
| 55–67 | Extensibility seams (1–2 interfaces), custom exceptions, validation gaps |
| 67–77 | `main` demo: every must-have + edge cases |
| 77–85 | Thread safety at race points, a few checks |
| 85–90 | Rebuild, run once more, cleanup |

- Level 1 ka demo minute **20–25 se pehle**. Nahi chala, toh scope kaato.
- Har 10–15 minute compile + run. Kabhi 5 minute se zyada broken code mat rakho.
- Time khatam aur level aadha: jo chalta hai wo demo karo, baaki ka design bol do ("yahan `HolidayProvider` aata, aise").

## 3. Clarifying questions checklist

| Area | Poochho | Default assumption (bol ke likho) |
|---|---|---|
| Scope | Level 1 mein exactly kya "done" hai? Input format: method calls ya commands? | Method calls + `main` demo |
| Time | Kaun sa time zone? Deadline/boundary inclusive? Weekend, holiday? | Ek zone, `Instant` store; boundary pe "on time" |
| Money | Currency, decimals, rounding, refunds ki limit? | `BigDecimal`, scale 2, `HALF_EVEN`; zyada decimals reject |
| Identity | IDs kaun banata hai? Duplicate names allowed? | `AtomicLong` se `T-1`, `T-2` |
| Validation | Invalid input pe exception ya result? Kitni strict? | Domain exception with context, fail fast |
| State | Kaun se transitions legal hain? Cancel/undo? | Enum state machine, illegal → exception |
| Concurrency | Ek saath kitne users? Same resource pe race? | Thread-safe service, lock per aggregate |
| Scale/persistence | In-memory theek hai? Kitna data? | In-memory; scale ki baat end mein |

"Tum decide karo" pe: **assumption + reason + kab badlega**, ek line mein, aur code ke upar `// ASSUMPTIONS:` comment.

## 4. Seams jo Level 1 pe hi chhodo

| Seam | Kyun | Kaise |
|---|---|---|
| Injected `Clock` | Time-based rules testable aur deterministic | Constructor mein `Clock`; demo mein fixed / `MutableClock` |
| Rules as data | Thresholds, rates, SLAs badalte hain | `record Policy(...)`, `EnumMap<Priority, Sla>` |
| Policy / strategy interface | Formula badlega (pricing, routing, split) | Ek interface, ek implementation abhi |
| Calendar / config object | Weekend, holidays, working hours, zone | Object inject karo, static util nahi |
| Value objects | Validation ek jagah, primitives ka mix-up nahi | `record Money`, `record TimeSlot`, `record Cell` |
| Ek jagah status compute | Naya status = ek method badla | `statusOf(id)` service mein |
| Repository interface | Storage badal sakta hai | `Map`-based impl, `Optional` return |

Rule: **numbers badlein → config object; formula badle → Strategy.** Level 1 pe 6 interfaces = over-engineering; har interface ka ek asli doosra implementation socho.

## 5. Package and class skeleton

```text
com.example.<feature>/
├── Main.java            wiring + demo scenarios only
├── model/               entities (class), value objects (record), enums with behaviour
├── repository/          interface + InMemory... (ConcurrentHashMap)
├── service/             use cases, rules, locking
├── policy/ (strategy/)  pricing, routing, calendars: what will change
└── exception/           DomainException + specific subclasses
```

```java
import java.time.*;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicLong;

class DomainException extends RuntimeException { DomainException(String m) { super(m); } }
class NotFoundException extends DomainException { NotFoundException(String m) { super(m); } }
class ValidationException extends DomainException { ValidationException(String m) { super(m); } }
class InvalidStateException extends DomainException { InvalidStateException(String m) { super(m); } }

enum Status {
    OPEN, ON_HOLD, CLOSED;
    boolean canMoveTo(Status next) {
        return switch (this) {
            case OPEN -> next == ON_HOLD || next == CLOSED;
            case ON_HOLD -> next == OPEN || next == CLOSED;
            case CLOSED -> false;
        };
    }
}

final class Item {
    final String id;
    final Instant createdAt;
    private Status status = Status.OPEN;            // guarded by this
    Item(String id, Instant createdAt) { this.id = id; this.createdAt = createdAt; }
    synchronized void moveTo(Status next) {
        if (!status.canMoveTo(next)) throw new InvalidStateException(id + ": " + status + " -> " + next);
        status = next;
    }
    synchronized Status status() { return status; }
}

interface ItemRepository {
    void save(Item item);
    Optional<Item> find(String id);
}

final class InMemoryItemRepository implements ItemRepository {
    private final Map<String, Item> items = new ConcurrentHashMap<>();
    public void save(Item item) { items.put(item.id, item); }
    public Optional<Item> find(String id) { return Optional.ofNullable(items.get(id)); }
}

final class ItemService {
    private final Clock clock;
    private final ItemRepository repo;
    private final AtomicLong seq = new AtomicLong();
    ItemService(Clock clock, ItemRepository repo) { this.clock = clock; this.repo = repo; }

    Item create() {
        Item item = new Item("I-" + seq.incrementAndGet(), clock.instant());
        repo.save(item);
        return item;
    }
    void close(String id) { get(id).moveTo(Status.CLOSED); }
    Item get(String id) { return repo.find(id).orElseThrow(() -> new NotFoundException("No item " + id)); }
}
```

**Tiny test harness in `main`** (no JUnit needed):

```java
class Checks {
    static int passed, failed;
    static void check(String name, Object expected, Object actual) {
        boolean ok = Objects.equals(expected, actual);
        if (ok) passed++; else failed++;
        System.out.println((ok ? "PASS " : "FAIL ") + name + (ok ? "" : " expected=" + expected + " actual=" + actual));
    }
    static void expectThrows(String name, Class<? extends Throwable> type, Runnable r) {
        try { r.run(); check(name, type.getSimpleName(), "no exception"); }
        catch (Throwable t) { check(name, type.getSimpleName(), t.getClass().getSimpleName()); }
    }
}
```

## 6. `java.time` quick reference

| Need | Use | Trap |
|---|---|---|
| Store a moment | `Instant` | `LocalDateTime` has no zone; can't compare across teams |
| Show / calendar maths | `ZonedDateTime` / `LocalDateTime` in a `ZoneId` | Maths in UTC when rules are local ("09:00–18:00 local") |
| A date (holiday, leave day) | `LocalDate` | `Date`/`Calendar`: legacy, mutable |
| Machine duration | `Duration.ofHours(4)` | `Duration.ofDays(1)` = 24h, not "1 business day" |
| Calendar amount | `Period.ofMonths(1)` | Adding 1 month to Jan 31 → Feb 28 |
| Testable "now" | `clock.instant()`, `LocalDate.now(clock)` | `Instant.now()` in domain code |
| Fixed / moving time | `Clock.fixed(i, zone)`, own `MutableClock extends Clock` | Thread.sleep in tests |
| Next Monday | `date.with(TemporalAdjusters.next(DayOfWeek.MONDAY))` | `next` vs `nextOrSame` |
| Difference | `ChronoUnit.DAYS.between(a, b)` | End exclusive: Mon→Wed = 2 |
| Weekday check | `d.getDayOfWeek()` in a `Set<DayOfWeek>` | Hard-coded Sat/Sun |
| Format | `DateTimeFormatter.ofPattern("EEE dd MMM HH:mm", Locale.ENGLISH)` | `YYYY` (week year) instead of `yyyy`/`uuuu` |
| DST | `LocalDateTime.atZone(zone)` resolves gaps forward, overlaps to the earlier offset | Assuming every day is 24h |

**Business days**: weekend/holiday start ko pehle next business day ke opening pe align karo, phir jodo (Saturday 10:00 + 1 day = Tuesday 00:00, naive loop Monday 10:00 deta hai). O(1): Sat–Sun weekend pe 5 business days = 7 calendar days; holidays sorted set se gin ke aage badho. Full worked problem: [mc-f01](#/topic/mc-f01).

## 7. Money with `BigDecimal`

| Do | Don't |
|---|---|
| `new BigDecimal("10.10")`, `BigDecimal.valueOf(10.10)` | `new BigDecimal(10.10)` (binary noise) |
| `setScale(2, RoundingMode.HALF_EVEN)` at the boundary | `double` / `float` for money |
| `a.compareTo(b) == 0` | `a.equals(b)` (2.0 vs 2.00 are not equal) |
| Reject > 2 decimals: `setScale(2, RoundingMode.UNNECESSARY)` throws | Silently rounding user input |
| Split: floor each share, give leftover paise one by one | 100 / 3 = 33.33 × 3 = 99.99 and a lost paisa |
| Pro-rate refunds cumulatively so the sum never exceeds what was paid | Rounding each unit independently (6.67 × 3 = 20.01) |

Alternative: `long` paise everywhere, `BigDecimal` only for parsing and display. State the choice.

## 8. Concurrency patterns that come up

| Situation | Fix | Note |
|---|---|---|
| Check-then-act on one aggregate (book slot, spend balance) | Lock per aggregate (`synchronized (room)`) around check + write | Search result is advisory; re-check under the lock |
| Two aggregates (transfer A → B) | Lock both in a global order (by id) | Random order → deadlock |
| Counter / id | `AtomicLong`, `LongAdder` for hot metrics | `count++` on a field is not atomic |
| Map of per-key state | `ConcurrentHashMap.computeIfAbsent` | `get` then `put` is a race |
| Read-mostly snapshot (scoreboard) | Immutable snapshot behind a `volatile` reference, or `ReadWriteLock` | Readers never see half an update |
| Rate limit check + record | One lock per user around both | Check and record separately → over-limit |
| Idempotent retry | Key → first result, `computeIfAbsent` | Same request processed twice on retry |
| Scheduled sweep (escalate, expire) | Re-check state under the item lock; timer reset makes it idempotent | Sweep twice → double action |

Demo rule: threaded demos print **only aggregates guaranteed after `join()`** ("1 ok, 7 rejected", "total conserved: 20000.00").

## 9. Grading rubric

| Line | Strong hire | Hire | No hire |
|---|---|---|---|
| Runs end to end | Every must-have/level demoed, edge cases printed | Most must-haves run, minor gaps | Doesn't compile, or "written but not run" |
| Structure | Model / repository / service / main separated; small methods | Mostly separated, a fat class or two | Logic in `main`, one god class |
| Extensibility | New requirement = new class or config line | Needs small edits in 2–3 places | Rewrite, `if (type == "X")` everywhere |
| Edge cases | Boundaries, invalid input, illegal transitions, empty states | Main ones covered | Happy path only |
| Naming | Domain names (`bookSeats`, `SlotTakenException`) | Mostly clear | `process()`, `data2`, `Manager` everywhere |
| Tests / demo | Scenario-wise demo + `check()`s | Demo only | Nothing to show |
| Communication | Clarified, stated assumptions, narrated decisions, took hints | Clear when asked | Silent typing, defensive on feedback |

## 10. Code review round: what to look for (in this order)

1. **Correctness**: wrong formula, off-by-one at boundaries, integer overflow, `==` on `Integer`/`String`, `BigDecimal.equals`.
2. **Edge cases**: null, empty, zero, negative, duplicate, not found, year/month boundaries, time zones.
3. **Error handling**: swallowed exceptions, `return null`, generic `catch (Exception)`, missing context in messages.
4. **Concurrency**: check-then-act, non-atomic counters, `HashMap` shared across threads, lock around slow I/O, lock order.
5. **Security**: string-concatenated SQL, secrets/PII in logs, user input as file paths, missing authorisation check.
6. **Design**: god class, boolean flag parameters, static mutable state, `now()` inside logic, leaking internal mutable lists.
7. **Readability**: names, magic numbers, long methods. **Nits last.**

Comment format: **severity (blocker / major / minor / nit) → what → why it matters → suggested fix**.

## 11. Viva questions (with one-line answers)

| Question | Answer shape |
|---|---|
| "Naya type/rule add karna ho toh?" | Name the one class or config entry; show the interface |
| "Do users ek saath same resource lein toh?" | Point at the lock; why per-aggregate; what the loser sees |
| "Complexity?" | Per operation: map lookups O(1), TreeMap neighbour check O(log n), scans O(n) and why acceptable |
| "Persist karna ho toh?" | Repository interface → DB impl; unique constraint/transaction for the invariant |
| "Millions of records?" | Store the derived field (e.g. `dueAt`), index it, scheduled job / queue; link the HLD design |
| "Testing kaise karte?" | Injected `Clock` + fakes; unit tests per rule; one concurrency test |
| "Kya alag karte agar time hota?" | 2–3 honest items: validation gaps, a missing level, tests |
| "Ye class itni badi kyun hai?" | Agree, name the split (e.g. extract `PricingPolicy`) |

## 12. Last 5 minutes checklist

- Fresh run from a clean build; output readable, scenario headings printed.
- Every must-have / level appears in `main`; at least 3 edge cases shown as caught exceptions.
- No `System.out` in services, no `now()` in domain code, no `double` money.
- `// ASSUMPTIONS:` comment at the top; out-of-scope list.
- Ready answers: one extension, one race, one scale change.
