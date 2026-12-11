# Java toolkit for machine coding: java.time, Clock, BigDecimal, enums

Machine coding ya live feature round mein design ke saath ek aur cheez judge hoti hai jo kam log notice karte hain: **tum Java ki standard library kitne bharose se use karte ho**. "Ticket 3 business days mein breach hoga", "bill 3 logon mein baanto", "order SHIPPED ke baad cancel nahi ho sakta", "booking 10 minute hold rahegi": ye sab requirements date-time, money, enums aur state ke chhote chhote tools pe tikti hain. Inme galti hui toh design kitna bhi achha ho, output galat aayega, aur interviewer ko wahi dikhega.

Ye chapter wo toolkit hai. Process (requirements, time plan, packages, demo) [lld-04](#/topic/lld-04) mein hai, use repeat nahi karenge. Yahan focus hai: **kaunsa class/method, kyun, aur kaunsa trap**. Har section ka ek runnable `Main` hai jise IntelliJ mein paste karke chala sakte ho. Aage ke live feature problems (pehla [mc-f01 SLA breach tracker](#/topic/mc-f01)) isi toolkit ke upar bane hain.

| Zaroorat | Tool | Sabse common trap |
|---|---|---|
| "Kab hua" store karna | `Instant` | `LocalDateTime` store karna, zone kho dena |
| User ko dikhana, din/hafta nikalna | `ZonedDateTime`, `LocalDate` | Server ka default zone maan lena |
| "Abhi" | Injected `Clock` | Domain code mein `Instant.now()` |
| Business days | Day loop, phir O(1) maths | Weekend pe bana ticket kam time paata hai |
| Paisa | `BigDecimal` / `Money` record | `double`, `new BigDecimal(0.1)`, `equals` |
| Fixed set + behaviour | `enum` with fields, `EnumMap`, `EnumSet` | Status `String` mein, `valueOf` raw input pe |
| Value objects | `record` + compact constructor | Mutable list andar le lena |
| Errors | Chhoti exception hierarchy | `return null`, generic `RuntimeException("error")` |
| Storage | Repository interface + `ConcurrentHashMap` | Secondary index update bhoolna |
| IDs | `AtomicLong` + prefix | `static int count++`, demo mein `UUID` |
| Testing | `check` / `expectThrows` in `main` | Koi check hi nahi, sirf print |

## java.time: sahi type chuno

`java.util.Date` aur `Calendar` round mein mat lao: mutable hain, months 0 se shuru hote hain, aur API confusing hai. `java.time` (Java 8+) immutable hai aur har concept ka alag type hai. Asli skill hai **sahi type chunna**.

### Kaunsa type kab

| Type | Kya hai | Kab use karo |
|---|---|---|
| `Instant` | Timeline pe ek point, UTC mein (`2026-12-11T09:30:00Z`) | **Store karo**: `createdAt`, `expiresAt`, `dueAt`. Compare aur sort ke liye best |
| `LocalDate` | Sirf date, koi zone nahi (`2026-12-25`) | Holiday list, birthday, "kis din", business-day maths |
| `LocalTime` | Sirf time (`09:00`) | Working hours: 09:00–18:00 |
| `LocalDateTime` | Date + time, **zone nahi** | Ek zone ke andar calculation (pehle zone fix karo, phir local maths) |
| `ZonedDateTime` | Date + time + `ZoneId` (`Asia/Kolkata`) | **Dikhana**, aur zone ke rules (DST) ke saath calculation |
| `OffsetDateTime` | Date + time + fixed offset (`+05:30`) | APIs/DB jahan sirf offset aata hai; DST rules nahi jaanta |
| `Duration` | Machine time: seconds/nanos (`PT4H`) | SLA 4 ghante, hold 10 minute, TTL |
| `Period` | Calendar time: years/months/days (`P1M15D`) | "1 mahine baad", "14 din ka loan" (calendar days) |

Simple rule: **store `Instant`, calculate in the team's zone, show `ZonedDateTime`**. `LocalDateTime` akela store kiya toh "11 Dec 10:00" ka matlab India mein kuch aur hai, New York mein kuch aur, aur ye information wapas nahi aati.

::: interview
"Tum `createdAt` kis type mein rakhoge?" ka achha jawab: "`Instant`, kyunki wo timezone-independent hai aur seedha compare hota hai. Business rules (weekend, working hours) team ke `ZoneId` mein convert karke chalaunga, aur UI ke liye `ZonedDateTime` format karunga."
:::

### ZoneId aur DST: gap aur overlap

India (`Asia/Kolkata`) mein DST nahi hota, isliye hum aksar ise bhool jaate hain. Par jis zone mein DST hai, wahan saal mein do baar ajeeb cheezein hoti hain:

- **Gap (spring forward)**: New York mein 8 March 2026 ko 02:00 ke baad seedha 03:00 baj jaata hai. 02:30 exist hi nahi karta. `ZonedDateTime.of(...)` use gap ke baad shift kar deta hai: 03:30.
- **Overlap (fall back)**: 1 November 2026 ko 01:00–02:00 do baar aata hai (pehle -04:00, phir -05:00). Java default mein pehla (earlier offset) leta hai; `withLaterOffsetAtOverlap()` doosra deta hai.

Isiliye zone ke liye hamesha region id (`ZoneId.of("America/New_York")`) lo, fixed offset (`-05:00`) nahi, aur zone ko config/constructor se pass karo, `ZoneId.systemDefault()` pe mat chhodo. Interviewer ki laptop ka zone aur tumhara zone alag ho sakta hai.

### Duration vs Period

`Duration.ofDays(1)` matlab exactly 24 ghante. `Period.ofDays(1)` matlab "calendar pe agla din, same wall-clock time". Normal din pe dono same hain; DST wale din farak dikhta hai: New York mein Saturday noon + `Period.ofDays(1)` = Sunday 12:00, par + `Duration.ofDays(1)` = Sunday 13:00 (kyunki us din sirf 23 ghante the). SLA "4 ghante" hai toh `Duration`; loan "14 din" ka hai toh `Period`/`plusDays`.

Ek aur trap: `LocalDate.of(2026, 1, 31).plusMonths(1)` 28 Feb deta hai (month ka last valid din), exception nahi. Billing cycles mein ye yaad rakho.

### DayOfWeek, TemporalAdjusters, ChronoUnit, truncatedTo

- `date.getDayOfWeek()` enum deta hai (`MONDAY`...`SUNDAY`); `getValue()` 1 (Monday) se 7 (Sunday). Weekend check: `== SATURDAY || == SUNDAY`, ya `EnumSet` of weekend days jab weekend configurable ho.
- `TemporalAdjusters`: `next(MONDAY)`, `nextOrSame(FRIDAY)`, `firstDayOfMonth()`, `lastDayOfMonth()`, `firstDayOfNextMonth()`. Loop likhne se pehle dekh lo ki adjuster hai ya nahi.
- `ChronoUnit.DAYS.between(a, b)`: **b exclusive** hota hai, aur result truncate hota hai (28h 17m → `HOURS.between` = 28).
- `instant.truncatedTo(ChronoUnit.HOURS)`: bucket banane ke liye (per-hour stats, "is ghante ke requests").
- Compare: `isBefore`, `isAfter`, `isEqual`/`equals`. `compareTo` bhi chalta hai, par `isBefore` padhne mein saaf hai. Boundary decide karo aur likho: "expired **from** `expiresAt`" matlab `!now.isBefore(expiresAt)`.

### Parsing aur formatting

`DateTimeFormatter.ofPattern("dd/MM/uuuu")` se parse, aur display ke liye explicit `Locale` (`Locale.ENGLISH`), warna month names machine ki language mein aa sakte hain. Galat input pe `DateTimeParseException` aata hai: boundary pe pakdo aur apni `ValidationException` mein badlo. Do pattern traps: `mm` minutes hai aur `MM` month; aur `YYYY` **week-based year** hai, calendar year nahi. Dec ke aakhri dino mein `YYYY` agla saal print kar deta hai. Calendar year ke liye `uuuu` (ya `yyyy`) lo.

Neeche ka demo sab ek saath dikhata hai.

```java run
import java.time.*;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;
import java.time.temporal.ChronoUnit;
import java.time.temporal.TemporalAdjusters;
import java.util.Locale;

public class Main {
    public static void main(String[] args) {
        ZoneId india = ZoneId.of("Asia/Kolkata");
        ZoneId newYork = ZoneId.of("America/New_York");

        System.out.println("-- store Instant, show in a zone");
        Instant createdAt = Instant.parse("2026-12-11T09:30:00Z");      // what the entity stores
        ZonedDateTime inIndia = createdAt.atZone(india);                 // what the UI shows
        System.out.println("stored : " + createdAt);
        System.out.println("India  : " + inIndia);
        System.out.println("NY     : " + createdAt.atZone(newYork));
        System.out.println("offset : " + createdAt.atOffset(ZoneOffset.ofHoursMinutes(5, 30)));
        System.out.println("weekday in India: " + inIndia.getDayOfWeek());

        System.out.println("-- LocalDate + TemporalAdjusters");
        LocalDate today = inIndia.toLocalDate();
        System.out.println("next Monday        : " + today.with(TemporalAdjusters.next(DayOfWeek.MONDAY)));
        System.out.println("next or same Friday: " + today.with(TemporalAdjusters.nextOrSame(DayOfWeek.FRIDAY)));
        System.out.println("first of month     : " + today.with(TemporalAdjusters.firstDayOfMonth()));
        System.out.println("last of month      : " + today.with(TemporalAdjusters.lastDayOfMonth()));
        System.out.println("first of next month: " + today.with(TemporalAdjusters.firstDayOfNextMonth()));
        System.out.println("days to new year   : " + ChronoUnit.DAYS.between(today, LocalDate.of(2027, 1, 1)));

        System.out.println("-- Duration, truncatedTo, comparing");
        Instant resolvedAt = Instant.parse("2026-12-12T13:47:31.250Z");
        Duration open = Duration.between(createdAt, resolvedAt);
        System.out.println("open for : " + open + " = " + open.toHours() + "h " + open.toMinutesPart() + "m");
        System.out.println("hours    : " + ChronoUnit.HOURS.between(createdAt, resolvedAt));
        System.out.println("truncated: " + resolvedAt.truncatedTo(ChronoUnit.HOURS));
        System.out.println("before?  : " + createdAt.isBefore(resolvedAt) + ", after? " + createdAt.isAfter(resolvedAt));

        System.out.println("-- DST gap and overlap (New York)");
        ZonedDateTime gap = ZonedDateTime.of(LocalDateTime.of(2026, 3, 8, 2, 30), newYork);
        System.out.println("02:30 on 8 Mar  -> " + gap);
        ZonedDateTime overlap = ZonedDateTime.of(LocalDateTime.of(2026, 11, 1, 1, 30), newYork);
        System.out.println("01:30 on 1 Nov  -> " + overlap + " (earlier)");
        System.out.println("                -> " + overlap.withLaterOffsetAtOverlap() + " (later)");

        System.out.println("-- Period vs Duration across DST");
        ZonedDateTime noonSaturday = ZonedDateTime.of(LocalDateTime.of(2026, 3, 7, 12, 0), newYork);
        System.out.println("plus Period.ofDays(1)  : " + noonSaturday.plus(Period.ofDays(1)));
        System.out.println("plus Duration.ofDays(1): " + noonSaturday.plus(Duration.ofDays(1)));
        System.out.println("Period 2026-01-31 -> 2026-03-15: " + Period.between(LocalDate.of(2026, 1, 31), LocalDate.of(2026, 3, 15)));
        System.out.println("Jan 31 plus 1 month: " + LocalDate.of(2026, 1, 31).plusMonths(1));

        System.out.println("-- format and parse");
        DateTimeFormatter display = DateTimeFormatter.ofPattern("dd MMM uuuu, hh:mm a", Locale.ENGLISH);
        System.out.println("display: " + inIndia.format(display));
        DateTimeFormatter input = DateTimeFormatter.ofPattern("dd/MM/uuuu");
        System.out.println("parsed : " + LocalDate.parse("25/12/2026", input));
        try {
            LocalDate.parse("2026-12-11", input);
        } catch (DateTimeParseException e) {
            System.out.println("bad input rejected: " + e.getParsedString());
        }
        LocalDate lastWeek = LocalDate.of(2026, 12, 28);
        System.out.println("uuuu: " + lastWeek.format(DateTimeFormatter.ofPattern("uuuu-MM-dd", Locale.US))
                + "   YYYY: " + lastWeek.format(DateTimeFormatter.ofPattern("YYYY-MM-dd", Locale.US)));
    }
}
```

```output
-- store Instant, show in a zone
stored : 2026-12-11T09:30:00Z
India  : 2026-12-11T15:00+05:30[Asia/Kolkata]
NY     : 2026-12-11T04:30-05:00[America/New_York]
offset : 2026-12-11T15:00+05:30
weekday in India: FRIDAY
-- LocalDate + TemporalAdjusters
next Monday        : 2026-12-14
next or same Friday: 2026-12-11
first of month     : 2026-12-01
last of month      : 2026-12-31
first of next month: 2027-01-01
days to new year   : 21
-- Duration, truncatedTo, comparing
open for : PT28H17M31.25S = 28h 17m
hours    : 28
truncated: 2026-12-12T13:00:00Z
before?  : true, after? false
-- DST gap and overlap (New York)
02:30 on 8 Mar  -> 2026-03-08T03:30-04:00[America/New_York]
01:30 on 1 Nov  -> 2026-11-01T01:30-04:00[America/New_York] (earlier)
                -> 2026-11-01T01:30-05:00[America/New_York] (later)
-- Period vs Duration across DST
plus Period.ofDays(1)  : 2026-03-08T12:00-04:00[America/New_York]
plus Duration.ofDays(1): 2026-03-08T13:00-04:00[America/New_York]
Period 2026-01-31 -> 2026-03-15: P1M15D
Jan 31 plus 1 month: 2026-02-28
-- format and parse
display: 11 Dec 2026, 03:00 PM
parsed : 2026-12-25
bad input rejected: 2026-12-11
uuuu: 2026-12-28   YYYY: 2027-12-28
```

::: warn
**Common mistakes**: `LocalDateTime.now()` domain code mein (zone aur clock dono chhupe hue); `ZoneId.systemDefault()` pe depend karna; `Duration` aur `Period` mix karna; `YYYY` pattern; `ChronoUnit.between` ka end exclusive bhoolna; `Date`/`Calendar` use karna.
:::

## Injected Clock: time ko dependency banao

Ye is chapter ka sabse important section hai. Live feature round mein lagbhag har problem time pe chalta hai: SLA breach, hold expiry, TTL, rate limit window, leave balance, escalation after 2 days. Agar tumhara code andar `Instant.now()` call karta hai, toh:

- **Demo deterministic nahi**: har run ka output alag. Interviewer ke saamne "ye 3 din baad breach dikhayega" kaise prove karoge?
- **Test ke liye `Thread.sleep`**: 10 minute ka hold test karne ke liye 10 minute ruko? Nahi.
- **Edge cases unreachable**: "exactly due time pe kya status hai", "weekend pe bana ticket" jaise cases tum chahke bhi create nahi kar sakte.

Fix simple hai: `java.time.Clock` ko baaki dependencies ki tarah **constructor se inject karo**. Har `now` method ka clock wala overload hai: `Instant.now(clock)`, `LocalDate.now(clock)`, `ZonedDateTime.now(clock)`, ya seedha `clock.instant()`. Clock apna `ZoneId` bhi saath laata hai, isliye `LocalDate.now(clock)` sahi zone ka "aaj" deta hai.

| Clock | Kya karta hai | Kahan |
|---|---|---|
| `Clock.systemUTC()` / `Clock.system(zone)` | Asli time | Production wiring |
| `Clock.fixed(instant, zone)` | Hamesha same instant | `main` demo, single-moment tests |
| `Clock.offset(base, duration)` | Base clock + fixed shift | "Kal ke hisaab se chalao" |
| `MutableClock` (khud likho, ~15 lines) | `advance(Duration)` se aage badhta hai | Time guzarna simulate karna |

`Clock` abstract class hai jiske teen abstract methods hain: `instant()`, `getZone()`, `withZone(ZoneId)`. `MutableClock` inhe implement karta hai aur ek `advance` jodta hai. Isme `volatile` field + `synchronized advance` isliye ki demo mein koi background thread clock padhe toh bhi latest value dikhe.

Neeche `SeatHoldService` constructor mein `Clock` aur hold ki `Duration` leta hai. Demo 10 minute ka safar ek-ek line mein karta hai, bina ek bhi `sleep` ke. Dhyan do: ek operation mein clock **ek baar** padha (`Instant now = clock.instant()`), taaki ek hi method ke andar do alag "now" na hon.

```java run
import java.time.*;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;

public class Main {
    // A clock you can move forward by hand: for demos and tests that need time to pass.
    static final class MutableClock extends Clock {
        private volatile Instant now;
        private final ZoneId zone;

        MutableClock(Instant start, ZoneId zone) {
            this.now = Objects.requireNonNull(start);
            this.zone = Objects.requireNonNull(zone);
        }

        synchronized void advance(Duration d) {
            if (d.isNegative()) throw new IllegalArgumentException("time only moves forward: " + d);
            now = now.plus(d);
        }

        @Override public Instant instant() { return now; }
        @Override public ZoneId getZone() { return zone; }
        @Override public Clock withZone(ZoneId z) { return new MutableClock(now, z); }   // a detached copy
    }

    enum HoldStatus { HELD, EXPIRED, CONFIRMED }

    static final class Hold {
        final String seatId;
        final String userId;
        final Instant expiresAt;
        volatile boolean confirmed;

        Hold(String seatId, String userId, Instant expiresAt) {
            this.seatId = seatId;
            this.userId = userId;
            this.expiresAt = expiresAt;
        }

        HoldStatus statusAt(Instant now) {
            if (confirmed) return HoldStatus.CONFIRMED;
            return now.isBefore(expiresAt) ? HoldStatus.HELD : HoldStatus.EXPIRED;   // expired from expiresAt itself
        }
    }

    // Domain service: time comes in through the constructor, never from Instant.now()
    static final class SeatHoldService {
        private final Map<String, Hold> holds = new ConcurrentHashMap<>();
        private final Clock clock;
        private final Duration holdFor;

        SeatHoldService(Clock clock, Duration holdFor) {
            this.clock = Objects.requireNonNull(clock);
            this.holdFor = Objects.requireNonNull(holdFor);
        }

        Hold hold(String seatId, String userId) {
            Instant now = clock.instant();                           // read the clock once per operation
            return holds.compute(seatId, (id, existing) -> {
                if (existing != null && existing.statusAt(now) != HoldStatus.EXPIRED)
                    throw new IllegalStateException(seatId + " is " + existing.statusAt(now) + " by " + existing.userId);
                return new Hold(id, userId, now.plus(holdFor));
            });
        }

        void confirm(String seatId, String userId) {
            Hold h = holds.get(seatId);
            if (h == null || !h.userId.equals(userId)) throw new IllegalStateException("no hold on " + seatId + " for " + userId);
            if (h.statusAt(clock.instant()) == HoldStatus.EXPIRED)
                throw new IllegalStateException("hold on " + seatId + " expired at " + h.expiresAt);
            h.confirmed = true;
        }

        String status(String seatId) {
            Hold h = holds.get(seatId);
            return h == null ? "FREE" : h.statusAt(clock.instant()) + " (" + h.userId + ")";
        }
    }

    static void attempt(String label, Runnable action) {
        try {
            action.run();
            System.out.println(label + ": ok");
        } catch (IllegalStateException e) {
            System.out.println(label + ": " + e.getMessage());
        }
    }

    public static void main(String[] args) {
        ZoneId india = ZoneId.of("Asia/Kolkata");
        Instant start = Instant.parse("2026-12-11T10:00:00Z");

        System.out.println("-- Clock.fixed: time never moves");
        Clock fixed = Clock.fixed(start, india);
        System.out.println("instant  : " + Instant.now(fixed));
        System.out.println("local    : " + LocalDateTime.now(fixed));
        System.out.println("tomorrow : " + LocalDate.now(Clock.offset(fixed, Duration.ofDays(1))));

        System.out.println("-- MutableClock: simulate 10-minute seat holds");
        MutableClock clock = new MutableClock(start, india);
        SeatHoldService service = new SeatHoldService(clock, Duration.ofMinutes(10));
        service.hold("A1", "user-1");
        System.out.println("A1 at +0m : " + service.status("A1"));
        attempt("user-2 holds A1 at +0m", () -> service.hold("A1", "user-2"));

        clock.advance(Duration.ofMinutes(9));
        System.out.println("A1 at +9m : " + service.status("A1"));

        clock.advance(Duration.ofMinutes(1));
        System.out.println("A1 at +10m: " + service.status("A1"));
        attempt("user-1 confirms A1 at +10m", () -> service.confirm("A1", "user-1"));
        attempt("user-2 holds A1 at +10m", () -> service.hold("A1", "user-2"));

        clock.advance(Duration.ofMinutes(4));
        attempt("user-2 confirms A1 at +14m", () -> service.confirm("A1", "user-2"));
        clock.advance(Duration.ofHours(2));
        System.out.println("A1 at +2h14m: " + service.status("A1"));
        System.out.println("clock now : " + ZonedDateTime.now(clock));
    }
}
```

```output
-- Clock.fixed: time never moves
instant  : 2026-12-11T10:00:00Z
local    : 2026-12-11T15:30
tomorrow : 2026-12-12
-- MutableClock: simulate 10-minute seat holds
A1 at +0m : HELD (user-1)
user-2 holds A1 at +0m: A1 is HELD by user-1
A1 at +9m : HELD (user-1)
A1 at +10m: EXPIRED (user-1)
user-1 confirms A1 at +10m: hold on A1 expired at 2026-12-11T10:10:00Z
user-2 holds A1 at +10m: ok
user-2 confirms A1 at +14m: ok
A1 at +2h14m: CONFIRMED (user-2)
clock now : 2026-12-11T17:44+05:30[Asia/Kolkata]
```

Boundary pe dhyan do: `+10m` pe hold `EXPIRED` hai kyunki rule hai "expired from `expiresAt` itself" (`now.isBefore(expiresAt)` false). Ye choice clarifying question mein confirm karo aur code ke comment mein likho. Fixed clock ke bina ye exact-boundary case test hi nahi hota.

::: interview
"Production mein clock kahan se aayega?" Jawab: "`Main`/config mein `Clock.systemUTC()` (ya Spring mein ek `Clock` bean) inject hoga. Domain code ko farak nahi padta ki clock asli hai ya fake; isliye tests aur demo deterministic hain." Bonus: ek service jo `Clock` leti hai, use multiple timezones ke teams ke liye bhi `clock.withZone(teamZone)` se reuse kar sakte ho.
:::

::: warn
Aadha inject karna sabse bura hai: service clock leti hai par ek helper andar `LocalDate.now()` call karta hai. Demo 99% chalta hai aur ek din (ya ek machine pe) toot jaata hai. Round khatam hone se pehle `now()` search karo: har call ke andar `clock` hona chahiye.
:::

## Business-day arithmetic

"SLA 3 business days", "refund 5 working days mein", "approval 2 din mein nahi hua toh escalate": weekend skip karne wala maths live rounds ka favourite hai. Yahan sirf general Sat/Sun weekend wala version hai; holidays, configurable weekends, working hours aur timezone [mc-f01](#/topic/mc-f01) mein level by level aate hain.

### Building block: isBusinessDay + day loop

Pehla version hamesha simple day loop rakho: ek din aage badho, business day ho toh count karo. Ye obviously correct hai aur 5 minute mein likh jaata hai. Optimisation baad mein, aur loop hi uska **reference answer** banega.

### Weekend-start trap

Loop correct dikhta hai par ek bug chhupa hai. Ticket Friday 10:00 ko bana, SLA 1 business day: deadline Monday 10:00. Ticket Saturday 10:00 ko bana: loop Sunday skip karta hai, Monday count karta hai, aur deadline aati hai **Monday 10:00, same time**. Friday wale ticket ko 24 business hours mile (Fri 10:00–24:00 + Mon 00:00–10:00), Saturday wale ko sirf 10. Weekend pe bana ticket **kam** time paata hai, jabki usse kam se kam utna milna chahiye.

Fix: business clock weekend pe chalti hi nahi, toh weekend start ko pehle **next business day 00:00** pe roll karo, phir add karo. Saturday 10:00 → Monday 00:00 → +1 = Tuesday 00:00, poore 24 business hours. Same fix Sunday 22:00 wale ticket ko bhi bachata hai.

### Counting business days

`countBusinessDays(start, end)` ka contract pehle fix karo: half-open `[start, end)`, `ChronoUnit` jaisa. Loop: start se end tak har din check karo. O(n) in days, jo 3-day SLA ke liye bilkul theek hai.

### O(1) version: full weeks + remainder

Follow-up aata hai: "lakhs of tickets, saal bhar ki range. Loop ke bina?" Sat/Sun weekend ke liye har 7 din mein exactly 5 business days hote hain:

- **Count**: `days = DAYS.between(start, end)`; `count = (days / 7) * 5`; bache hue `days % 7` (max 6) din start ke weekday se check karo. Max 6 steps, isliye O(1).
- **Add n business days** (start already business day ho): `n / 5` full weeks jodo (`plusWeeks`), phir `rem = n % 5`. Agar `weekdayIndex + rem >= 5` (Friday cross hua), 2 din extra (weekend) jodo. Max 4 + 4 = 8 < 10, isliye ek hi weekend cross ho sakta hai.

Fast version tabhi likho jab slow version chal raha ho, aur **dono ko compare karke verify karo**. Neeche ka demo 2 saal ki har start date pe 46 hazaar cases chalata hai. Interview mein bhi yahi bolo: "maine O(1) version ko loop ke against 2 saal ki dates pe check kiya". Ye sentence kisi bhi formula se zyada bharosa deta hai.

```java run
import java.time.*;
import java.time.temporal.ChronoUnit;

public class Main {
    static boolean isBusinessDay(LocalDate d) {
        DayOfWeek w = d.getDayOfWeek();
        return w != DayOfWeek.SATURDAY && w != DayOfWeek.SUNDAY;
    }

    // NAIVE: step one day at a time, count only business days. Looks right, has the weekend-start bug.
    static LocalDateTime addBusinessDaysNaive(LocalDateTime start, int n) {
        LocalDateTime t = start;
        int added = 0;
        while (added < n) {
            t = t.plusDays(1);
            if (isBusinessDay(t.toLocalDate())) added++;
        }
        return t;
    }

    // A clock that starts on a weekend only starts ticking at the next business day, 00:00.
    static LocalDateTime rollToBusinessTime(LocalDateTime t) {
        if (isBusinessDay(t.toLocalDate())) return t;
        LocalDate d = t.toLocalDate();
        while (!isBusinessDay(d)) d = d.plusDays(1);
        return d.atStartOfDay();
    }

    static LocalDateTime addBusinessDays(LocalDateTime start, int n) {
        if (n < 0) throw new IllegalArgumentException("n must be >= 0: " + n);
        return addBusinessDaysNaive(rollToBusinessTime(start), n);
    }

    // Business days in [start, end): day-by-day loop, the reference answer.
    static long countBusinessDaysLoop(LocalDate start, LocalDate end) {
        long count = 0;
        for (LocalDate d = start; d.isBefore(end); d = d.plusDays(1)) if (isBusinessDay(d)) count++;
        return count;
    }

    // Same answer in O(1): 5 per full week, then at most 6 leftover days.
    static long countBusinessDaysFast(LocalDate start, LocalDate end) {
        if (end.isBefore(start)) throw new IllegalArgumentException("end " + end + " is before start " + start);
        long days = ChronoUnit.DAYS.between(start, end);
        long count = (days / 7) * 5;
        int dow = start.getDayOfWeek().getValue() - 1;            // 0 = Monday ... 6 = Sunday
        for (int i = 0; i < days % 7; i++) if ((dow + i) % 7 < 5) count++;
        return count;
    }

    // O(1) add for a start that is already a business day: n/5 full weeks, then the remainder,
    // jumping over one weekend if the remainder runs past Friday.
    static LocalDate addBusinessDaysFast(LocalDate start, int n) {
        if (!isBusinessDay(start)) throw new IllegalArgumentException("roll " + start + " to a business day first");
        int dow = start.getDayOfWeek().getValue() - 1;            // 0 = Monday ... 4 = Friday
        int rem = n % 5;
        int extra = (dow + rem >= 5) ? 2 : 0;
        return start.plusWeeks(n / 5).plusDays(rem + extra);
    }

    static LocalDate addBusinessDaysLoop(LocalDate start, int n) {
        return addBusinessDaysNaive(start.atStartOfDay(), n).toLocalDate();
    }

    public static void main(String[] args) {
        LocalDateTime friday = LocalDateTime.of(2026, 12, 11, 10, 0);
        LocalDateTime saturday = LocalDateTime.of(2026, 12, 12, 10, 0);
        LocalDateTime sundayNight = LocalDateTime.of(2026, 12, 13, 22, 0);

        System.out.println("-- 1 business day, naive loop");
        System.out.println("Fri 10:00 -> " + addBusinessDaysNaive(friday, 1));
        System.out.println("Sat 10:00 -> " + addBusinessDaysNaive(saturday, 1) + "  (same deadline as Friday: 10 business hours, not 24)");
        System.out.println("Sun 22:00 -> " + addBusinessDaysNaive(sundayNight, 1) + "  (22 business hours, not 24)");

        System.out.println("-- 1 business day, roll a weekend start to Monday 00:00 first");
        System.out.println("Fri 10:00 -> " + addBusinessDays(friday, 1));
        System.out.println("Sat 10:00 -> " + addBusinessDays(saturday, 1));
        System.out.println("Sun 22:00 -> " + addBusinessDays(sundayNight, 1));
        System.out.println("Fri 10:00 + 0 -> " + addBusinessDays(friday, 0));
        System.out.println("Sat 10:00 + 0 -> " + addBusinessDays(saturday, 0));
        System.out.println("Wed + 3 -> " + addBusinessDays(LocalDateTime.of(2026, 12, 9, 9, 0), 3));

        System.out.println("-- counting business days in [start, end)");
        LocalDate dec1 = LocalDate.of(2026, 12, 1);
        LocalDate jan1 = LocalDate.of(2027, 1, 1);
        System.out.println("December 2026: loop " + countBusinessDaysLoop(dec1, jan1) + ", fast " + countBusinessDaysFast(dec1, jan1));
        System.out.println("Sat -> Mon   : " + countBusinessDaysFast(LocalDate.of(2026, 12, 12), LocalDate.of(2026, 12, 14)));

        System.out.println("-- fast versions vs the loop");
        LocalDate from = LocalDate.of(2026, 1, 1);
        long cases = 0, mismatches = 0;
        for (int s = 0; s < 730; s++) {
            LocalDate start = from.plusDays(s);
            for (int len = 0; len <= 40; len++) {
                cases++;
                if (countBusinessDaysLoop(start, start.plusDays(len)) != countBusinessDaysFast(start, start.plusDays(len))) mismatches++;
            }
            if (!isBusinessDay(start)) continue;
            for (int n = 0; n <= 30; n++) {
                cases++;
                if (!addBusinessDaysLoop(start, n).equals(addBusinessDaysFast(start, n))) mismatches++;
            }
        }
        System.out.println("checked " + cases + " cases, mismatches: " + mismatches);
    }
}
```

```output
-- 1 business day, naive loop
Fri 10:00 -> 2026-12-14T10:00
Sat 10:00 -> 2026-12-14T10:00  (same deadline as Friday: 10 business hours, not 24)
Sun 22:00 -> 2026-12-14T22:00  (22 business hours, not 24)
-- 1 business day, roll a weekend start to Monday 00:00 first
Fri 10:00 -> 2026-12-14T10:00
Sat 10:00 -> 2026-12-15T00:00
Sun 22:00 -> 2026-12-15T00:00
Fri 10:00 + 0 -> 2026-12-11T10:00
Sat 10:00 + 0 -> 2026-12-14T00:00
Wed + 3 -> 2026-12-14T09:00
-- counting business days in [start, end)
December 2026: loop 23, fast 23
Sat -> Mon   : 0
-- fast versions vs the loop
checked 46112 cases, mismatches: 0
```

::: tip
Is section ki methods `LocalDateTime` pe hain kyunki business days ek zone ke andar ka concept hai. Asli flow: `Instant createdAt` → `createdAt.atZone(teamZone).toLocalDateTime()` → business maths → `.atZone(teamZone).toInstant()` → `dueAt` store. Zone handling [mc-f01](#/topic/mc-f01) ke Level 3 mein hai.
:::

::: warn
**Common mistakes**: weekend start roll na karna; `n = 0` aur negative `n` ka behaviour define na karna; count ka end inclusive hai ya exclusive, ye clear na karna; O(1) formula ko bina loop ke against check kiye "probably sahi hai" bolna.
:::

## BigDecimal for money

Paisa = `BigDecimal` (ya `long` paise mein). `double` kabhi nahi, kyunki binary floating point 0.1 ko exactly represent hi nahi kar sakta: `0.1 + 0.2 = 0.30000000000000004`. Splitwise, wallet, cart, BNPL, refunds: har jagah ye galti seedha wrong output deti hai.

Paanch rules jo yaad rakhne hain:

1. **Banao string se ya `valueOf` se**: `new BigDecimal("0.10")` ya `BigDecimal.valueOf(0.1)`. `new BigDecimal(0.1)` double ki poori galti copy kar leta hai (`0.1000000000000000055511...`).
2. **Rounding explicit**: `setScale(2, RoundingMode.HALF_EVEN)`. `HALF_EVEN` (banker's rounding) .5 ko nearest even digit pe le jaata hai, isliye hazaaron transactions mein rounding ek direction mein bias nahi karti. `HALF_UP` school wala rule hai; business ne maanga ho toh wahi lo, par **choice bolke lo**.
3. **`divide` ko scale do**: `10 / 3` bina scale ke `ArithmeticException` deta hai (non-terminating). Hamesha `divide(x, 2, RoundingMode.HALF_EVEN)`.
4. **`equals` vs `compareTo`**: `2.0` aur `2.00` `equals` mein alag hain (scale bhi compare hota hai), `compareTo` mein same. Isliye `HashSet<BigDecimal>` mein dono alag elements hain aur `TreeSet` mein ek. Amount compare karna ho toh `compareTo`, ya pehle scale normalise karo.
5. **Split karte waqt paisa gum na ho**: 100.00 ko 3 mein `divide` karke 33.33 × 3 = 99.99, ek paisa gayab. Sahi tareeka: minor units (paise) mein divide karo, bacha hua remainder pehle kuch parts ko 1-1 paisa do: 33.34, 33.33, 33.33.

Ye sab ek chhote `Money` record mein band karo: amount hamesha currency ke scale pe (INR 2, JPY 0), aur alag currency jodne pe exception. Rounding ek hi jagah hoti hai (`times`), silently kahin nahi.

```java run
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.*;

public class Main {
    // Money value object: amount always at the currency's scale, currency always checked.
    record Money(BigDecimal amount, Currency currency) {
        Money {
            Objects.requireNonNull(amount, "amount");
            Objects.requireNonNull(currency, "currency");
            int scale = currency.getDefaultFractionDigits();
            if (amount.stripTrailingZeros().scale() > scale)
                throw new IllegalArgumentException(amount + " has more than " + scale + " decimals for " + currency);
            amount = amount.setScale(scale, RoundingMode.UNNECESSARY);   // 5 -> 5.00, never rounds silently
        }

        static Money of(String amount, String currency) {
            return new Money(new BigDecimal(amount), Currency.getInstance(currency));
        }

        Money plus(Money other) {
            requireSameCurrency(other);
            return new Money(amount.add(other.amount), currency);
        }

        Money times(BigDecimal factor) {   // rounding happens here, once, explicitly
            return new Money(amount.multiply(factor).setScale(currency.getDefaultFractionDigits(), RoundingMode.HALF_EVEN), currency);
        }

        boolean isGreaterThan(Money other) {
            requireSameCurrency(other);
            return amount.compareTo(other.amount) > 0;
        }

        // Split into n parts that add up exactly: the leftover minor units go to the first parts.
        List<Money> split(int n) {
            if (n <= 0) throw new IllegalArgumentException("parts must be > 0: " + n);
            if (amount.signum() < 0) throw new IllegalArgumentException("cannot split a negative amount: " + this);
            int scale = currency.getDefaultFractionDigits();
            long minor = amount.movePointRight(scale).longValueExact();          // 100.00 INR -> 10000 paise
            long base = minor / n, leftover = minor % n;
            List<Money> parts = new ArrayList<>();
            for (int i = 0; i < n; i++) {
                long share = base + (i < leftover ? 1 : 0);
                parts.add(new Money(BigDecimal.valueOf(share, scale), currency));
            }
            return parts;
        }

        private void requireSameCurrency(Money other) {
            if (!currency.equals(other.currency))
                throw new IllegalArgumentException("currency mismatch: " + currency + " vs " + other.currency);
        }

        @Override public String toString() { return currency.getCurrencyCode() + " " + amount.toPlainString(); }
    }

    public static void main(String[] args) {
        System.out.println("-- why not double");
        System.out.println("0.1 + 0.2 as double  : " + (0.1 + 0.2));
        System.out.println("new BigDecimal(0.1)  : " + new BigDecimal(0.1));
        System.out.println("BigDecimal.valueOf   : " + BigDecimal.valueOf(0.1));
        System.out.println("0.1 + 0.2 BigDecimal : " + new BigDecimal("0.1").add(new BigDecimal("0.2")));

        System.out.println("-- rounding to 2 decimals");
        for (String s : List.of("2.345", "2.355", "2.3449")) {
            BigDecimal v = new BigDecimal(s);
            System.out.println(s + " HALF_UP " + v.setScale(2, RoundingMode.HALF_UP) + "  HALF_EVEN " + v.setScale(2, RoundingMode.HALF_EVEN));
        }
        try {
            new BigDecimal("10").divide(new BigDecimal("3"));
        } catch (ArithmeticException e) {
            System.out.println("10 / 3 without a scale: " + e.getMessage());
        }
        System.out.println("10 / 3 with scale 2  : " + new BigDecimal("10").divide(new BigDecimal("3"), 2, RoundingMode.HALF_EVEN));

        System.out.println("-- equals vs compareTo");
        BigDecimal a = new BigDecimal("2.0"), b = new BigDecimal("2.00");
        System.out.println("equals     : " + a.equals(b));
        System.out.println("compareTo  : " + a.compareTo(b));
        System.out.println("HashSet    : " + new HashSet<>(List.of(a, b)).size() + " elements");
        System.out.println("TreeSet    : " + new TreeSet<>(List.of(a, b)).size() + " element");
        System.out.println("normalised : " + a.setScale(2).equals(b));

        System.out.println("-- Money");
        Money bill = Money.of("100", "INR");
        System.out.println("bill        : " + bill);
        System.out.println("split in 3  : " + bill.split(3));
        System.out.println("sum of parts: " + bill.split(3).stream().reduce(Money::plus).orElseThrow());
        System.out.println("18% GST on 999.99: " + Money.of("999.99", "INR").times(new BigDecimal("0.18")));
        System.out.println("JPY scale   : " + Money.of("500", "JPY"));
        System.out.println("same money? : " + Money.of("10.50", "INR").equals(Money.of("10.5", "INR")));
        System.out.println("bigger?     : " + Money.of("10.50", "INR").isGreaterThan(Money.of("10.5", "INR")));
        try {
            bill.plus(Money.of("5", "USD"));
        } catch (IllegalArgumentException e) {
            System.out.println("plus USD    : " + e.getMessage());
        }
        try {
            Money.of("1.005", "INR");
        } catch (IllegalArgumentException e) {
            System.out.println("1.005 INR   : " + e.getMessage());
        }
    }
}
```

```output
-- why not double
0.1 + 0.2 as double  : 0.30000000000000004
new BigDecimal(0.1)  : 0.1000000000000000055511151231257827021181583404541015625
BigDecimal.valueOf   : 0.1
0.1 + 0.2 BigDecimal : 0.3
-- rounding to 2 decimals
2.345 HALF_UP 2.35  HALF_EVEN 2.34
2.355 HALF_UP 2.36  HALF_EVEN 2.36
2.3449 HALF_UP 2.34  HALF_EVEN 2.34
10 / 3 without a scale: Non-terminating decimal expansion; no exact representable decimal result.
10 / 3 with scale 2  : 3.33
-- equals vs compareTo
equals     : false
compareTo  : 0
HashSet    : 2 elements
TreeSet    : 1 element
normalised : true
-- Money
bill        : INR 100.00
split in 3  : [INR 33.34, INR 33.33, INR 33.33]
sum of parts: INR 100.00
18% GST on 999.99: INR 180.00
JPY scale   : JPY 500
same money? : true
bigger?     : false
plus USD    : currency mismatch: INR vs USD
1.005 INR   : 1.005 has more than 2 decimals for INR
```

`Money` record ka `equals` sahi kaam karta hai (`10.50` aur `10.5` same) kyunki compact constructor scale normalise kar deta hai. Bina normalise kiye record ka auto-generated `equals` `BigDecimal.equals` use karta aur wahi scale wala trap lauta deta.

::: interview
"Bill 3 logon mein split karo" pe interviewer dekhta hai ki tum remainder handle karte ho ya nahi. Bolo: "Main paise (minor units) mein kaam karta hoon; leftover paise pehle N parts ko ek-ek. Sum hamesha original ke barabar rahega, aur ye main ek check se prove karta hoon." Kis user ko extra paisa milega (payer, ya pehla participant), ye bhi clarify karo.
:::

## Enums with behaviour

Status, priority, vehicle type, split type, payment mode: closed set hai toh `enum`, `String` nahi. Typo compile time pe pakda jaata hai, `switch` exhaustive hota hai, aur sabse important: **enum mein data aur behaviour dono rakh sakte ho**.

- **Fields + constructor**: har constant ka apna data. `P1("Critical", Duration.ofHours(4))`. Priority ka SLA ek `Map` ya `switch` mein nahi, constant ke saath rehta hai.
- **Abstract method per constant**: har constant apni body deta hai (`FLAT`, `PERCENT` ka `apply`). Naya discount type = ek naya constant, koi `switch` nahi dhoondhna. Ye mini Strategy hai ([lld-09](#/topic/lld-09)); jab variants ko apna state ya dependencies chahiye, tab poori Strategy classes pe jao.
- **State machine**: allowed transitions ek table mein: `EnumMap<Status, Set<Status>>` with `EnumSet` values. Constructor mein doosre constants refer nahi kar sakte (illegal forward reference), isliye table `static` block mein banti hai. Entity ka `moveTo` table se poochta hai aur invalid move pe exception phenkta hai.
- **`EnumMap` / `EnumSet`**: array-backed, fast, aur iteration **declaration order** mein. Per-priority counts print karo toh output hamesha `P1, P2, P3` order mein: deterministic demo free mein.
- **`valueOf` pitfalls**: `Priority.valueOf("p1")` `IllegalArgumentException` deta hai (case-sensitive, spaces nahi chalte), aur `null` pe `NullPointerException`. User input ke liye ek `parse` method likho: trim, `toUpperCase(Locale.ROOT)`, aur error mein allowed values list karo.

```java run
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Duration;
import java.util.*;

public class Main {
    // 1. Fields + constructor: data that belongs to each constant
    enum Priority {
        P1("Critical", Duration.ofHours(4)),
        P2("High", Duration.ofHours(8)),
        P3("Normal", Duration.ofDays(3));

        private final String label;
        private final Duration sla;

        Priority(String label, Duration sla) {
            this.label = label;
            this.sla = sla;
        }

        String label() { return label; }
        Duration sla() { return sla; }

        // Parse user input once, at the boundary, with a helpful error
        static Priority parse(String raw) {
            if (raw == null || raw.isBlank()) throw new IllegalArgumentException("priority is required");
            String key = raw.trim().toUpperCase(Locale.ROOT);
            for (Priority p : values()) if (p.name().equals(key)) return p;
            throw new IllegalArgumentException("unknown priority '" + raw + "', expected one of " + Arrays.toString(values()));
        }
    }

    // 2. A different method body per constant: behaviour lives with the constant, no switch elsewhere
    enum Discount {
        NONE {
            BigDecimal apply(BigDecimal price, BigDecimal value) { return price; }
        },
        FLAT {
            BigDecimal apply(BigDecimal price, BigDecimal value) { return price.subtract(value).max(BigDecimal.ZERO).setScale(price.scale()); }
        },
        PERCENT {
            BigDecimal apply(BigDecimal price, BigDecimal value) {
                BigDecimal off = price.multiply(value).divide(BigDecimal.valueOf(100), 2, RoundingMode.HALF_EVEN);
                return price.subtract(off);
            }
        };

        abstract BigDecimal apply(BigDecimal price, BigDecimal value);
    }

    // 3. A state machine: the allowed transitions live in one table
    enum OrderStatus {
        CREATED, PAID, SHIPPED, DELIVERED, CANCELLED, REFUNDED;

        private static final Map<OrderStatus, Set<OrderStatus>> NEXT = new EnumMap<>(OrderStatus.class);
        static {
            NEXT.put(CREATED, EnumSet.of(PAID, CANCELLED));
            NEXT.put(PAID, EnumSet.of(SHIPPED, CANCELLED));
            NEXT.put(SHIPPED, EnumSet.of(DELIVERED));
            NEXT.put(DELIVERED, EnumSet.of(REFUNDED));
            NEXT.put(CANCELLED, EnumSet.noneOf(OrderStatus.class));
            NEXT.put(REFUNDED, EnumSet.noneOf(OrderStatus.class));
        }

        boolean canMoveTo(OrderStatus target) { return NEXT.get(this).contains(target); }
        boolean isTerminal() { return NEXT.get(this).isEmpty(); }
    }

    static final class Order {
        private final String id;
        private OrderStatus status = OrderStatus.CREATED;
        private final List<String> history = new ArrayList<>(List.of("CREATED"));

        Order(String id) { this.id = id; }

        synchronized void moveTo(OrderStatus target) {
            if (!status.canMoveTo(target))
                throw new IllegalStateException("order " + id + ": cannot go from " + status + " to " + target);
            status = target;
            history.add(target.name());
        }

        synchronized List<String> history() { return List.copyOf(history); }
    }

    public static void main(String[] args) {
        System.out.println("-- enum with fields");
        for (Priority p : Priority.values()) System.out.println(p + " " + p.label() + " sla=" + p.sla());

        System.out.println("-- parsing user input");
        System.out.println("' p1 ' -> " + Priority.parse(" p1 "));
        try {
            Priority.valueOf("p1");
        } catch (IllegalArgumentException e) {
            System.out.println("valueOf(\"p1\"): " + e.getMessage());
        }
        try {
            Priority.parse("urgent");
        } catch (IllegalArgumentException e) {
            System.out.println("parse(\"urgent\"): " + e.getMessage());
        }

        System.out.println("-- constant-specific behaviour");
        BigDecimal price = new BigDecimal("499.00");
        System.out.println("NONE    -> " + Discount.NONE.apply(price, BigDecimal.ZERO));
        System.out.println("FLAT 50 -> " + Discount.FLAT.apply(price, new BigDecimal("50")));
        System.out.println("FLAT 600-> " + Discount.FLAT.apply(price, new BigDecimal("600")));
        System.out.println("PCT 15  -> " + Discount.PERCENT.apply(price, new BigDecimal("15")));

        System.out.println("-- state machine");
        Order order = new Order("O-1");
        order.moveTo(OrderStatus.PAID);
        order.moveTo(OrderStatus.SHIPPED);
        try {
            order.moveTo(OrderStatus.CANCELLED);
        } catch (IllegalStateException e) {
            System.out.println(e.getMessage());
        }
        order.moveTo(OrderStatus.DELIVERED);
        System.out.println("history: " + order.history());
        System.out.println("terminal: " + EnumSet.copyOf(Arrays.stream(OrderStatus.values()).filter(OrderStatus::isTerminal).toList()));

        System.out.println("-- EnumMap keeps declaration order");
        List<Priority> open = List.of(Priority.P3, Priority.P1, Priority.P3, Priority.P2, Priority.P3);
        Map<Priority, Integer> counts = new EnumMap<>(Priority.class);
        for (Priority p : open) counts.merge(p, 1, Integer::sum);
        System.out.println("open tickets: " + counts);
    }
}
```

```output
-- enum with fields
P1 Critical sla=PT4H
P2 High sla=PT8H
P3 Normal sla=PT72H
-- parsing user input
' p1 ' -> P1
valueOf("p1"): No enum constant Main.Priority.p1
parse("urgent"): unknown priority 'urgent', expected one of [P1, P2, P3]
-- constant-specific behaviour
NONE    -> 499.00
FLAT 50 -> 449.00
FLAT 600-> 0.00
PCT 15  -> 424.15
-- state machine
order O-1: cannot go from SHIPPED to CANCELLED
history: [CREATED, PAID, SHIPPED, DELIVERED]
terminal: [CANCELLED, REFUNDED]
-- EnumMap keeps declaration order
open tickets: {P1=1, P2=1, P3=3}
```

::: warn
Enum ka `ordinal()` kabhi store ya compare mat karo: beech mein naya constant joda toh saare numbers khisak jaate hain. Persist karna ho toh `name()` ya apna explicit `code` field. Aur `Duration.ofDays(3)` exactly 72 ghante hai (output mein `PT72H`); "3 business days" alag cheez hai, use business-day maths se nikalo.
:::

## Records as value objects

Value object woh hai jiski identity uski value hai: `Money`, `DateRange`, `Address`, `SlotTime`. Java 16+ ka `record` iske liye bana hai: final fields, constructor, accessors, `equals`/`hashCode`/`toString` sab free.

- **Compact constructor mein validation**: `DateRange { if (!end.isAfter(start)) throw ...; }`. Invalid object bana hi nahi sakta, toh baaki code ko baar baar check nahi karna padta.
- **Record shallow immutable hai**: field final hai, par field ek mutable `List` ho toh bahar wala use badal sakta hai. Fix: compact constructor mein `items = List.copyOf(items)`. `List.copyOf` copy bhi banata hai, unmodifiable bhi hai, aur `null` elements reject karta hai.
- **"Change" = naya object**: `cart.add(item)` naya `Cart` return kare, purana wahi rahe.
- **View vs copy**: entity se list return karte waqt `Collections.unmodifiableList(list)` read-only **view** hai: caller add nahi kar sakta, par entity ke changes usme dikhte hain. `List.copyOf(list)` frozen **snapshot** hai. Concurrent code mein snapshot safe hai; view iterate karte waqt doosra thread list badle toh `ConcurrentModificationException`.
- Half-open ranges (`[start, end)`) overlap check ko simple rakhti hain: `a.start < b.end && b.start < a.end`. Hotel checkout 27 aur agla check-in 27: overlap nahi. Records ka depth wala discussion [java-13](#/topic/java-13) mein hai.

```java run
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.*;

public class Main {
    // Value object with validation in the compact constructor
    record DateRange(LocalDate start, LocalDate end) {      // [start, end)
        DateRange {
            Objects.requireNonNull(start, "start");
            Objects.requireNonNull(end, "end");
            if (!end.isAfter(start)) throw new IllegalArgumentException("end " + end + " must be after start " + start);
        }

        long nights() { return ChronoUnit.DAYS.between(start, end); }

        boolean overlaps(DateRange other) {                  // half-open ranges: touching is not overlapping
            return start.isBefore(other.end) && other.start.isBefore(end);
        }
    }

    // Leaky record: stores the caller's list as is
    record LeakyCart(String id, List<String> items) {}

    // Safe record: defensive copy in, immutable list out
    record Cart(String id, List<String> items) {
        Cart {
            Objects.requireNonNull(id, "id");
            items = List.copyOf(items);                       // copies, and rejects null elements
        }

        Cart add(String item) {                               // "change" = a new value
            List<String> next = new ArrayList<>(items);
            next.add(item);
            return new Cart(id, next);
        }
    }

    // A mutable entity that hands out views vs copies
    static final class Playlist {
        private final List<String> songs = new ArrayList<>();
        void add(String s) { songs.add(s); }
        List<String> view() { return Collections.unmodifiableList(songs); }   // read-only, but live
        List<String> snapshot() { return List.copyOf(songs); }               // frozen copy
    }

    public static void main(String[] args) {
        System.out.println("-- record validation and equality");
        DateRange stay = new DateRange(LocalDate.of(2026, 12, 24), LocalDate.of(2026, 12, 27));
        DateRange next = new DateRange(LocalDate.of(2026, 12, 27), LocalDate.of(2026, 12, 29));
        System.out.println(stay + " nights=" + stay.nights());
        System.out.println("overlaps next stay? " + stay.overlaps(next));
        System.out.println("overlaps 26-28?    " + stay.overlaps(new DateRange(LocalDate.of(2026, 12, 26), LocalDate.of(2026, 12, 28))));
        System.out.println("equal by value?    " + stay.equals(new DateRange(LocalDate.of(2026, 12, 24), LocalDate.of(2026, 12, 27))));
        try {
            new DateRange(LocalDate.of(2026, 12, 27), LocalDate.of(2026, 12, 24));
        } catch (IllegalArgumentException e) {
            System.out.println("rejected: " + e.getMessage());
        }

        System.out.println("-- defensive copies");
        List<String> input = new ArrayList<>(List.of("pen", "book"));
        LeakyCart leaky = new LeakyCart("C-1", input);
        Cart safe = new Cart("C-2", input);
        input.add("laptop");                                  // the caller keeps mutating its own list
        System.out.println("leaky: " + leaky.items());
        System.out.println("safe : " + safe.items());
        try {
            safe.items().add("phone");
        } catch (UnsupportedOperationException e) {
            System.out.println("safe.items().add -> UnsupportedOperationException");
        }
        Cart bigger = safe.add("phone");
        System.out.println("old: " + safe.items() + "  new: " + bigger.items());
        try {
            new Cart("C-3", Arrays.asList("pen", null));
        } catch (NullPointerException e) {
            System.out.println("null item -> NullPointerException from List.copyOf");
        }

        System.out.println("-- unmodifiable view vs copy");
        Playlist p = new Playlist();
        p.add("intro");
        List<String> view = p.view();
        List<String> snap = p.snapshot();
        p.add("outro");
        System.out.println("view    : " + view);
        System.out.println("snapshot: " + snap);
    }
}
```

```output
-- record validation and equality
DateRange[start=2026-12-24, end=2026-12-27] nights=3
overlaps next stay? false
overlaps 26-28?    true
equal by value?    true
rejected: end 2026-12-24 must be after start 2026-12-27
-- defensive copies
leaky: [pen, book, laptop]
safe : [pen, book]
safe.items().add -> UnsupportedOperationException
old: [pen, book]  new: [pen, book, phone]
null item -> NullPointerException from List.copyOf
-- unmodifiable view vs copy
view    : [intro, outro]
snapshot: [intro]
```

::: tip
Record kab nahi? Jab object ki identity ho aur state badalti ho (`Ticket`, `Booking`, `Order`): wo entity hai, normal class with business methods. Rule of thumb: "do objects jinki saari fields same hain, kya wo ek hi cheez hain?" Haan: record. Nahi (do alag tickets same title ke): class with id.
:::

## Custom exceptions

Round mein errors ka design interviewer ko bataata hai ki tumne edge cases socha ya nahi. Teen-chaar exceptions kaafi hain:

```text
DomainException (extends RuntimeException)
├── ValidationException             bad input: blank title, negative SLA, unknown priority
├── NotFoundException               id does not exist
└── InvalidStateTransitionException resolve before start, cancel after ship
```

- **Unchecked rakho** (`RuntimeException`). Checked exceptions har layer pe `throws` failati hain aur lambdas/streams ke saath ladti hain. Detail [java-05](#/topic/java-05) mein.
- **Base class ka fayda**: driver (`main`, ya kal ka REST controller) ek hi `catch (DomainException e)` se saare business errors pakad leta hai, aur bugs (`NullPointerException`) alag dikhte hain.
- **Message mein context**: `"ticket T-1 cannot move from OPEN to RESOLVED"`, sirf `"invalid state"` nahi. Interviewer output padh ke hi samajh jaaye kya hua.
- **Fields bhi rakho** jab caller ko react karna ho (`from`, `to`): message parse karna padna design smell hai.
- **Validate at the boundary**: service ke public methods aur constructors input check karte hain (`Objects.requireNonNull(x, "name")`, blank/negative/range checks). Andar ka code saaf input maan sakta hai. Programming errors (null jahan kabhi aana hi nahi chahiye) ke liye standard `NullPointerException`/`IllegalArgumentException` theek hain; business rules ke liye apni exceptions.

```java run
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicLong;

public class Main {
    // ---- exception hierarchy: one base, a few specific types ----
    static class DomainException extends RuntimeException {
        DomainException(String message) { super(message); }
    }

    static class ValidationException extends DomainException {
        ValidationException(String message) { super(message); }
    }

    static class NotFoundException extends DomainException {
        NotFoundException(String type, String id) { super(type + " " + id + " not found"); }
    }

    static class InvalidStateTransitionException extends DomainException {
        final Status from, to;
        InvalidStateTransitionException(String id, Status from, Status to) {
            super("ticket " + id + " cannot move from " + from + " to " + to);
            this.from = from;
            this.to = to;
        }
    }

    enum Status { OPEN, IN_PROGRESS, RESOLVED }

    static final class Ticket {
        final String id;
        final String title;
        private Status status = Status.OPEN;

        Ticket(String id, String title) {
            this.id = id;
            this.title = title;
        }

        synchronized void start() { move(Status.OPEN, Status.IN_PROGRESS); }
        synchronized void resolve() { move(Status.IN_PROGRESS, Status.RESOLVED); }
        synchronized Status status() { return status; }

        private void move(Status expected, Status target) {
            if (status != expected) throw new InvalidStateTransitionException(id, status, target);
            status = target;
        }
    }

    static final class TicketService {
        private final Map<String, Ticket> tickets = new ConcurrentHashMap<>();
        private final AtomicLong seq = new AtomicLong();

        // Validate at the boundary; inside, the code can trust its inputs.
        Ticket create(String title) {
            if (title == null || title.isBlank()) throw new ValidationException("title must not be blank");
            if (title.length() > 50) throw new ValidationException("title too long: " + title.length() + " > 50 chars");
            Ticket t = new Ticket("T-" + seq.incrementAndGet(), title.trim());
            tickets.put(t.id, t);
            return t;
        }

        Ticket get(String id) {
            Objects.requireNonNull(id, "id");
            Ticket t = tickets.get(id);
            if (t == null) throw new NotFoundException("ticket", id);
            return t;
        }

        void start(String id) { get(id).start(); }
        void resolve(String id) { get(id).resolve(); }
    }

    // The driver catches the base type once, so one failing scenario does not stop the demo
    static void attempt(String label, Runnable action) {
        try {
            action.run();
            System.out.println("ok    " + label);
        } catch (DomainException e) {
            System.out.println("error " + label + " -> " + e.getClass().getSimpleName() + ": " + e.getMessage());
        }
    }

    public static void main(String[] args) {
        TicketService service = new TicketService();
        Ticket t = service.create("Login page returns 500");
        System.out.println("created " + t.id + " " + t.status());

        attempt("create blank", () -> service.create("   "));
        attempt("create long", () -> service.create("x".repeat(60)));
        attempt("resolve before start", () -> service.resolve("T-1"));
        attempt("start T-1", () -> service.start("T-1"));
        attempt("start T-1 again", () -> service.start("T-1"));
        attempt("resolve T-1", () -> service.resolve("T-1"));
        attempt("start T-9", () -> service.start("T-9"));

        try {
            service.get(null);
        } catch (NullPointerException e) {
            System.out.println("programming error, not a domain error -> " + e.getMessage());
        }

        try {
            service.start("T-1");
        } catch (InvalidStateTransitionException e) {
            System.out.println("caller can read fields: from=" + e.from + " to=" + e.to);
        }
    }
}
```

```output
created T-1 OPEN
error create blank -> ValidationException: title must not be blank
error create long -> ValidationException: title too long: 60 > 50 chars
error resolve before start -> InvalidStateTransitionException: ticket T-1 cannot move from OPEN to RESOLVED
ok    start T-1
error start T-1 again -> InvalidStateTransitionException: ticket T-1 cannot move from IN_PROGRESS to IN_PROGRESS
ok    resolve T-1
error start T-9 -> NotFoundException: ticket T-9 not found
programming error, not a domain error -> id
caller can read fields: from=RESOLVED to=IN_PROGRESS
```

::: warn
**Common mistakes**: `return null` ya `return false` jab operation fail ho (caller check karna bhool jaata hai); `catch (Exception e) {}` jo bug chhupa deta hai; har error ke liye ek nayi exception class (10 classes 90 minute mein waste hain); exception message mein context nahi.
:::

## In-memory repositories and ID generation

Repository sirf storage hai: save, find, list. Business rules service ya entity mein. Shape:

- **Interface + implementation**: service `TicketRepository` interface pe depend kare, `InMemoryTicketRepository` `main` mein wire ho. Interviewer "isko DB pe le jao" bole toh ek nayi class, service untouched.
- **`ConcurrentHashMap`** shuru se lo: kharcha zero, aur concurrency wala sawaal aaye toh basic safety pehle se hai. Par yaad rakho, CHM individual calls atomic karta hai, tumhara check-then-act sequence nahi ([lld-04](#/topic/lld-04) ka concurrency section, internals [java-08](#/topic/java-08)).
- **`Optional` returns** for find: `findById(id).orElseThrow(() -> new NotFoundException(...))` service mein ek line mein.
- **Secondary index** (`assignee → ticket ids`) query fast karta hai: `computeIfAbsent(key, k -> ConcurrentHashMap.newKeySet()).add(id)`. Pitfall: update pe **purane key se hatana** bhool gaye toh ticket do logon ki list mein dikhega. Primary map aur index ek saath badalne chahiye, isliye `save` ko `synchronized` kiya.
- **Unmodifiable returns**: `findAll()` `stream().toList()` (unmodifiable) ya `List.copyOf` return kare, andar ka map/list kabhi nahi.
- **Ordering**: `ConcurrentHashMap`/`HashMap` ka iteration order random-sa hai. Demo output deterministic chahiye toh sort karo. Aur `"T-10"` string sort mein `"T-2"` se pehle aata hai; numeric sequence se sort karo (ya ids zero-pad karo: `T-0002`).

**ID generation**: `AtomicLong.incrementAndGet()` + prefix (`"T-" + n`). Thread-safe, readable (`T-3` bolna `3f2a9c1e-...` se aasaan hai), aur har run mein same, toh demo output aur checks stable rehte hain. `UUID.randomUUID()` production mein theek hai (distributed, no coordination), par demo mein har run alag output deta hai. `static int count; count++` multi-threaded code mein duplicate IDs deta hai kyunki `++` read-modify-write hai, atomic nahi. Distributed ID generation (Snowflake etc.) HLD ka topic hai.

```java run
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicLong;

public class Main {
    // ---- ID generation: thread-safe, readable, deterministic in a demo ----
    static final class IdGenerator {
        private final String prefix;
        private final AtomicLong seq = new AtomicLong();

        IdGenerator(String prefix) { this.prefix = prefix; }

        String next() { return prefix + "-" + seq.incrementAndGet(); }
    }

    static long seqOf(String id) { return Long.parseLong(id.substring(id.indexOf('-') + 1)); }

    record Ticket(String id, String title, String assignee) {
        Ticket withAssignee(String newAssignee) { return new Ticket(id, title, newAssignee); }
    }

    // ---- repository: an interface the service depends on ----
    interface TicketRepository {
        Ticket save(Ticket t);
        Optional<Ticket> findById(String id);
        List<Ticket> findByAssignee(String assignee);
        List<Ticket> findAll();
    }

    static final class InMemoryTicketRepository implements TicketRepository {
        private static final Comparator<Ticket> BY_SEQ = Comparator.comparingLong(t -> seqOf(t.id()));

        private final Map<String, Ticket> byId = new ConcurrentHashMap<>();
        private final Map<String, Set<String>> idsByAssignee = new ConcurrentHashMap<>();   // secondary index

        @Override
        public synchronized Ticket save(Ticket t) {          // primary + index must change together
            Ticket old = byId.put(t.id(), t);
            if (old != null && old.assignee() != null && !old.assignee().equals(t.assignee())) {
                idsByAssignee.get(old.assignee()).remove(t.id());   // the step everyone forgets
            }
            if (t.assignee() != null) {
                idsByAssignee.computeIfAbsent(t.assignee(), k -> ConcurrentHashMap.newKeySet()).add(t.id());
            }
            return t;
        }

        @Override
        public Optional<Ticket> findById(String id) { return Optional.ofNullable(byId.get(id)); }

        @Override
        public List<Ticket> findByAssignee(String assignee) {
            return idsByAssignee.getOrDefault(assignee, Set.of()).stream()
                    .map(byId::get).filter(Objects::nonNull).sorted(BY_SEQ).toList();
        }

        @Override
        public List<Ticket> findAll() { return byId.values().stream().sorted(BY_SEQ).toList(); }
    }

    public static void main(String[] args) throws Exception {
        IdGenerator ids = new IdGenerator("T");
        TicketRepository repo = new InMemoryTicketRepository();
        for (int i = 1; i <= 11; i++) repo.save(new Ticket(ids.next(), "Issue " + i, i % 2 == 0 ? "dev-a" : "dev-b"));

        System.out.println("-- Optional instead of null");
        System.out.println("T-3  : " + repo.findById("T-3").map(Ticket::title).orElse("missing"));
        System.out.println("T-99 : " + repo.findById("T-99").map(Ticket::title).orElse("missing"));

        System.out.println("-- ordering");
        List<String> stringOrder = repo.findAll().stream().map(Ticket::id).sorted().toList();
        System.out.println("sorted as strings : " + stringOrder.subList(0, 4));
        System.out.println("sorted by sequence: " + repo.findAll().stream().map(Ticket::id).toList().subList(0, 4));

        System.out.println("-- secondary index");
        System.out.println("dev-a before: " + repo.findByAssignee("dev-a").stream().map(Ticket::id).toList());
        repo.save(repo.findById("T-2").orElseThrow().withAssignee("dev-b"));
        System.out.println("dev-a after : " + repo.findByAssignee("dev-a").stream().map(Ticket::id).toList());
        System.out.println("dev-b after : " + repo.findByAssignee("dev-b").stream().map(Ticket::id).toList());
        try {
            repo.findAll().add(new Ticket("X-1", "hack", null));
        } catch (UnsupportedOperationException e) {
            System.out.println("findAll() is read-only");
        }

        System.out.println("-- 8 threads x 1000 ids");
        IdGenerator shared = new IdGenerator("ORD");
        Set<String> seen = ConcurrentHashMap.newKeySet();
        try (ExecutorService pool = Executors.newFixedThreadPool(8)) {
            for (int t = 0; t < 8; t++) pool.submit(() -> { for (int i = 0; i < 1000; i++) seen.add(shared.next()); });
        }   // close() waits for every task
        long max = seen.stream().mapToLong(Main::seqOf).max().orElse(0);
        System.out.println("unique ids: " + seen.size() + ", highest: ORD-" + max);
    }
}
```

```output
-- Optional instead of null
T-3  : Issue 3
T-99 : missing
-- ordering
sorted as strings : [T-1, T-10, T-11, T-2]
sorted by sequence: [T-1, T-2, T-3, T-4]
-- secondary index
dev-a before: [T-2, T-4, T-6, T-8, T-10]
dev-a after : [T-4, T-6, T-8, T-10]
dev-b after : [T-1, T-2, T-3, T-5, T-7, T-9, T-11]
findAll() is read-only
-- 8 threads x 1000 ids
unique ids: 8000, highest: ORD-8000
```

8 threads ne 1000-1000 IDs banayi; output sirf aggregates (count aur max) print karta hai, kyunki kaunsa thread kaunsa ID paayega ye har run mein alag hoga. Concurrency demo ka yahi rule hai: **join ke baad sirf deterministic aggregates print karo**.

## A tiny test harness in main

JUnit setup round mein time kha sakta hai (Maven download, IDE config). Teen static methods se kaam chal jaata hai, aur output interviewer ko seedha dikhta hai:

- `check(name, expected, actual)`: `Objects.equals` se compare, PASS/FAIL line.
- `expectThrows(name, Type.class, () -> ...)`: exception aaya, sahi type ka aaya, warna FAIL.
- `summary()`: "7 passed, 1 failed". Demo khatam hone pe ek nazar mein status.

`BigDecimal` ke liye alag `checkAmount` banaya jo `compareTo` use karta hai, kyunki `check` ka `Objects.equals` scale bhi compare karega. Neeche ki aakhri line jaan-boojhkar fail hoti hai taaki FAIL ka format dikhe aur wahi `equals` trap dobara yaad rahe.

```java run
import java.math.BigDecimal;
import java.time.*;
import java.time.temporal.ChronoUnit;
import java.util.*;

public class Main {
    // ---- the code under test: a late fee for a library loan ----
    static final class LateFeeCalculator {
        static final BigDecimal PER_DAY = new BigDecimal("10.00");
        static final BigDecimal CAP = new BigDecimal("100.00");
        private final Clock clock;

        LateFeeCalculator(Clock clock) { this.clock = clock; }

        BigDecimal feeFor(LocalDate dueDate) {
            Objects.requireNonNull(dueDate, "dueDate");
            long daysLate = ChronoUnit.DAYS.between(dueDate, LocalDate.now(clock));
            if (daysLate <= 0) return BigDecimal.ZERO.setScale(2);
            return PER_DAY.multiply(BigDecimal.valueOf(daysLate)).min(CAP);
        }
    }

    // ---- a tiny test harness: no JUnit needed ----
    static int passed, failed;

    static void check(String name, Object expected, Object actual) {
        if (Objects.equals(expected, actual)) {
            passed++;
            System.out.println("PASS " + name);
        } else {
            failed++;
            System.out.println("FAIL " + name + ": expected <" + expected + "> but was <" + actual + ">");
        }
    }

    // BigDecimal-aware: 2.0 and 2.00 are the same amount
    static void checkAmount(String name, String expected, BigDecimal actual) {
        boolean ok = actual != null && new BigDecimal(expected).compareTo(actual) == 0;
        if (ok) { passed++; System.out.println("PASS " + name); }
        else { failed++; System.out.println("FAIL " + name + ": expected <" + expected + "> but was <" + actual + ">"); }
    }

    static <T extends Throwable> void expectThrows(String name, Class<T> type, Runnable action) {
        try {
            action.run();
            failed++;
            System.out.println("FAIL " + name + ": expected " + type.getSimpleName() + " but nothing was thrown");
        } catch (Throwable t) {
            if (type.isInstance(t)) {
                passed++;
                System.out.println("PASS " + name + " (" + t.getClass().getSimpleName() + ": " + t.getMessage() + ")");
            } else {
                failed++;
                System.out.println("FAIL " + name + ": expected " + type.getSimpleName() + " but got " + t);
            }
        }
    }

    static void summary() {
        System.out.println("----");
        System.out.println(passed + " passed, " + failed + " failed" + (failed == 0 ? "" : "  <-- fix before demo"));
    }

    public static void main(String[] args) {
        Clock clock = Clock.fixed(Instant.parse("2026-12-11T06:30:00Z"), ZoneId.of("Asia/Kolkata"));
        LateFeeCalculator calc = new LateFeeCalculator(clock);

        checkAmount("returned early", "0", calc.feeFor(LocalDate.of(2026, 12, 15)));
        checkAmount("due today", "0", calc.feeFor(LocalDate.of(2026, 12, 11)));
        checkAmount("1 day late", "10", calc.feeFor(LocalDate.of(2026, 12, 10)));
        checkAmount("9 days late", "90", calc.feeFor(LocalDate.of(2026, 12, 2)));
        checkAmount("cap at 100", "100", calc.feeFor(LocalDate.of(2026, 11, 1)));
        check("scale is 2", 2, calc.feeFor(LocalDate.of(2026, 12, 15)).scale());
        expectThrows("null due date", NullPointerException.class, () -> calc.feeFor(null));
        check("deliberately wrong: plain equals on BigDecimal", new BigDecimal("10"), calc.feeFor(LocalDate.of(2026, 12, 10)));
        summary();
    }
}
```

```output
PASS returned early
PASS due today
PASS 1 day late
PASS 9 days late
PASS cap at 100
PASS scale is 2
PASS null due date (NullPointerException: dueDate)
FAIL deliberately wrong: plain equals on BigDecimal: expected <10> but was <10.00>
----
7 passed, 1 failed  <-- fix before demo
```

::: tip
Live feature round mein har level ke baad us level ke 3–5 checks jodte jao. Level 3 pe naya requirement aaya aur Level 1 ke checks ab bhi PASS hain, toh tumne bina bole prove kar diya ki purana behaviour nahi toota. Aage ke mc-f problems yahi `check` / `expectThrows` style use karte hain.
:::

## Copy this skeleton

Live feature round ke pehle 5 minute mein ye structure khada kar do, phir Level 1 likho. Asli round mein ek class ek file:

```text
src/com/example/loans/
├── Main.java                     # wiring: clock, repo, service; scenarios + checks
├── model/       Loan.java, LoanStatus.java
├── repository/  LoanRepository.java, InMemoryLoanRepository.java
├── service/     LoanService.java  # takes Clock, repository, IdGenerator, config in the constructor
├── exception/   DomainException.java, ValidationException.java, NotFoundException.java,
│                InvalidStateTransitionException.java
├── time/        MutableClock.java # demo/tests only
└── util/        IdGenerator.java, Checks.java
```

Neeche wahi structure ek file mein (nested classes), ek chhote "library loan" feature ke Level 1 ke saath: 14 din ka loan, ACTIVE / OVERDUE / RETURNED status, aur late fee. Isme is chapter ke saare tools ek saath dikhte hain: injected `MutableClock`, enum status, `BigDecimal` fee, repository interface, `AtomicLong` IDs, exception hierarchy, aur checks.

```java run
import java.math.BigDecimal;
import java.time.*;
import java.time.temporal.ChronoUnit;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicLong;

public class Main {
    // ===== exception =====
    static class DomainException extends RuntimeException {
        DomainException(String m) { super(m); }
    }
    static class ValidationException extends DomainException {
        ValidationException(String m) { super(m); }
    }
    static class NotFoundException extends DomainException {
        NotFoundException(String type, String id) { super(type + " " + id + " not found"); }
    }
    static class InvalidStateTransitionException extends DomainException {
        InvalidStateTransitionException(String id, Object from, Object to) { super(id + ": cannot go from " + from + " to " + to); }
    }

    // ===== time (demo/tests only) =====
    static final class MutableClock extends Clock {
        private volatile Instant now;
        private final ZoneId zone;
        MutableClock(Instant start, ZoneId zone) { this.now = start; this.zone = zone; }
        synchronized void advance(Duration d) { now = now.plus(d); }
        @Override public Instant instant() { return now; }
        @Override public ZoneId getZone() { return zone; }
        @Override public Clock withZone(ZoneId z) { return new MutableClock(now, z); }
    }

    // ===== util =====
    static final class IdGenerator {
        private final String prefix;
        private final AtomicLong seq = new AtomicLong();
        IdGenerator(String prefix) { this.prefix = prefix; }
        String next() { return prefix + "-" + seq.incrementAndGet(); }
    }

    // ===== model =====
    enum LoanStatus { ACTIVE, OVERDUE, RETURNED }

    static final class Loan {
        final String id, memberId, bookId;
        final LocalDate borrowedOn, dueOn;
        private LocalDate returnedOn;                                   // null while not returned
        private BigDecimal fee = BigDecimal.ZERO.setScale(2);

        Loan(String id, String memberId, String bookId, LocalDate borrowedOn, LocalDate dueOn) {
            this.id = id; this.memberId = memberId; this.bookId = bookId;
            this.borrowedOn = borrowedOn; this.dueOn = dueOn;
        }

        // Status is derived from the clock on read, so it can never be stale
        synchronized LoanStatus statusOn(LocalDate today) {
            if (returnedOn != null) return LoanStatus.RETURNED;
            return today.isAfter(dueOn) ? LoanStatus.OVERDUE : LoanStatus.ACTIVE;
        }

        synchronized void markReturned(LocalDate today, BigDecimal perDay) {
            if (returnedOn != null) throw new InvalidStateTransitionException(id, LoanStatus.RETURNED, LoanStatus.RETURNED);
            returnedOn = today;
            long late = Math.max(0, ChronoUnit.DAYS.between(dueOn, today));
            fee = perDay.multiply(BigDecimal.valueOf(late));
        }

        synchronized BigDecimal fee() { return fee; }
    }

    // ===== repository =====
    interface LoanRepository {
        void save(Loan loan);
        Optional<Loan> findById(String id);
        List<Loan> findAll();
    }

    static final class InMemoryLoanRepository implements LoanRepository {
        private final Map<String, Loan> byId = new ConcurrentHashMap<>();
        public void save(Loan loan) { byId.put(loan.id, loan); }
        public Optional<Loan> findById(String id) { return Optional.ofNullable(byId.get(id)); }
        public List<Loan> findAll() {
            return byId.values().stream()
                    .sorted(Comparator.comparingLong(l -> Long.parseLong(l.id.substring(2)))).toList();
        }
    }

    // ===== service =====
    static final class LoanService {
        private final LoanRepository repo;
        private final IdGenerator ids;
        private final Clock clock;
        private final int loanDays;
        private final BigDecimal feePerDay;

        LoanService(LoanRepository repo, IdGenerator ids, Clock clock, int loanDays, BigDecimal feePerDay) {
            if (loanDays <= 0) throw new ValidationException("loanDays must be > 0: " + loanDays);
            this.repo = Objects.requireNonNull(repo);
            this.ids = Objects.requireNonNull(ids);
            this.clock = Objects.requireNonNull(clock);
            this.loanDays = loanDays;
            this.feePerDay = Objects.requireNonNull(feePerDay);
        }

        Loan borrow(String memberId, String bookId) {
            requireText("memberId", memberId);
            requireText("bookId", bookId);
            LocalDate today = LocalDate.now(clock);
            Loan loan = new Loan(ids.next(), memberId, bookId, today, today.plusDays(loanDays));
            repo.save(loan);
            return loan;
        }

        BigDecimal giveBack(String loanId) {
            Loan loan = get(loanId);
            loan.markReturned(LocalDate.now(clock), feePerDay);
            return loan.fee();
        }

        LoanStatus status(String loanId) { return get(loanId).statusOn(LocalDate.now(clock)); }

        List<String> overdue() {
            LocalDate today = LocalDate.now(clock);
            return repo.findAll().stream().filter(l -> l.statusOn(today) == LoanStatus.OVERDUE).map(l -> l.id).toList();
        }

        private Loan get(String id) {
            return repo.findById(id).orElseThrow(() -> new NotFoundException("loan", id));
        }

        private static void requireText(String field, String value) {
            if (value == null || value.isBlank()) throw new ValidationException(field + " must not be blank");
        }
    }

    // ===== checks =====
    static int passed, failed;

    static void check(String name, Object expected, Object actual) {
        boolean ok = Objects.equals(expected, actual);
        if (ok) passed++; else failed++;
        System.out.println((ok ? "PASS " : "FAIL ") + name + (ok ? "" : ": expected <" + expected + "> but was <" + actual + ">"));
    }

    static void expectThrows(String name, Class<? extends Throwable> type, Runnable action) {
        String got = "nothing";
        try { action.run(); } catch (Throwable t) { got = t.getClass().getSimpleName(); if (type.isInstance(t)) got = null; }
        if (got == null) passed++; else failed++;
        System.out.println((got == null ? "PASS " : "FAIL ") + name + (got == null ? "" : ": expected " + type.getSimpleName() + " but got " + got));
    }

    // ===== wiring + scenarios =====
    public static void main(String[] args) {
        MutableClock clock = new MutableClock(Instant.parse("2026-12-11T04:30:00Z"), ZoneId.of("Asia/Kolkata"));
        LoanService service = new LoanService(new InMemoryLoanRepository(), new IdGenerator("L"), clock, 14, new BigDecimal("5.00"));

        System.out.println("== Level 1: borrow, status, return");
        Loan a = service.borrow("member-1", "book-42");
        Loan b = service.borrow("member-2", "book-7");
        System.out.println(a.id + " due " + a.dueOn + " (" + a.dueOn.getDayOfWeek() + ")");
        check("new loan is ACTIVE", LoanStatus.ACTIVE, service.status(a.id));

        clock.advance(Duration.ofDays(14));                            // due date itself: still fine
        check("on due date still ACTIVE", LoanStatus.ACTIVE, service.status(a.id));
        clock.advance(Duration.ofDays(1));
        check("day after due is OVERDUE", LoanStatus.OVERDUE, service.status(a.id));
        check("overdue list", List.of("L-1", "L-2"), service.overdue());

        clock.advance(Duration.ofDays(2));                             // 3 days late now
        check("fee for 3 late days", new BigDecimal("15.00"), service.giveBack(a.id));
        check("returned loan", LoanStatus.RETURNED, service.status(a.id));
        check("overdue list after return", List.of("L-2"), service.overdue());

        System.out.println("== edge cases");
        expectThrows("return twice", InvalidStateTransitionException.class, () -> service.giveBack(a.id));
        expectThrows("unknown loan", NotFoundException.class, () -> service.status("L-99"));
        expectThrows("blank member", ValidationException.class, () -> service.borrow(" ", "book-1"));
        expectThrows("bad config", ValidationException.class,
                () -> new LoanService(new InMemoryLoanRepository(), new IdGenerator("L"), clock, 0, BigDecimal.ONE));
        System.out.println(passed + " passed, " + failed + " failed");
    }
}
```

```output
== Level 1: borrow, status, return
L-1 due 2026-12-25 (FRIDAY)
PASS new loan is ACTIVE
PASS on due date still ACTIVE
PASS day after due is OVERDUE
PASS overdue list
PASS fee for 3 late days
PASS returned loan
PASS overdue list after return
== edge cases
PASS return twice
PASS unknown loan
PASS blank member
PASS bad config
11 passed, 0 failed
```

Is skeleton mein teen choices jo review mein defend karni chahiye:

- **Status read pe derive hota hai** (`statusOn(today)`), store nahi hota. Isliye OVERDUE kabhi stale nahi hota aur koi background job nahi chahiye. Scale pe (lakhs of loans, "aaj ke saare overdue") `dueOn` index karke query karoge ya scheduled job status flag karega: ye trade-off [mc-f01](#/topic/mc-f01) ke scale follow-up mein hai.
- **Config constructor se** (`loanDays`, `feePerDay`): Level 2 mein "members ki category ke hisaab se alag loan period" aaye toh constructor parameter ek policy interface ban jaayega, service ka baaki code wahi.
- **Due date ke din ACTIVE**: boundary ka rule ek check mein locked hai. Interviewer ne ulta maanga toh ek jagah badlega aur check batayega.

## Round-day checklist

- `grep now(`: har call mein `clock` ho. `Date`, `Calendar`, `double` amount, `String` status: koi nahi.
- Har time-based rule ka boundary (exactly due, exactly expired) ek check mein hai.
- Money ka har division/multiplication ek jagah round hota hai, `HALF_EVEN` (ya jo business ne kaha), aur split ka sum check hota hai.
- Enums mein data aur transitions; user input `parse` method se, `valueOf` se nahi.
- Repository list/sort/unmodifiable return karta hai; index update pe purana entry hatata hai.
- Output deterministic: fixed clock, `AtomicLong` IDs, sorted ya `EnumMap` iteration, concurrency demo mein sirf aggregates.

## Quick recap

- **Store `Instant`, calculate in the team's `ZoneId`, show `ZonedDateTime`.** `LocalDateTime` akela zone kho deta hai.
- DST: gap mein time aage shift hota hai, overlap mein earlier offset default. Zone region id se lo, `systemDefault()` se nahi.
- `Duration` = exact seconds (SLA hours, TTL); `Period` = calendar (months, days). DST wale din dono alag answer dete hain.
- `TemporalAdjusters`, `ChronoUnit.between` (end exclusive, truncates), `truncatedTo`, `isBefore`/`isAfter`, `uuuu` not `YYYY`.
- **`Clock` constructor se inject karo.** `Clock.fixed` demo ke liye, `MutableClock.advance` time guzaarne ke liye, `Clock.offset` shift ke liye. Ek operation mein clock ek baar padho.
- Business days: pehle day loop, weekend start ko next business day 00:00 pe roll karo, phir O(1) (5 per week + remainder) aur use loop ke against verify karo.
- Money: `BigDecimal` from string/`valueOf`, explicit `setScale(2, HALF_EVEN)`, `divide` with scale, `compareTo` for equality, split in minor units with remainder distribution, `Money` record with currency check.
- Enums: fields + constructor, per-constant methods, `EnumMap<State, Set<State>>` transitions in a static block, `EnumMap` for deterministic order, `parse` instead of raw `valueOf`, never persist `ordinal()`.
- Records: compact constructor validation, `List.copyOf` defensive copy, change = new object; view vs snapshot.
- Exceptions: `DomainException` base + Validation/NotFound/InvalidStateTransition, unchecked, context-rich messages, validate at the boundary.
- Repository: interface + `ConcurrentHashMap`, `Optional` find, unmodifiable sorted lists, secondary index ko update pe saaf karo. IDs: `AtomicLong` + prefix.
- Harness: `check`, `expectThrows`, `summary`, plus a `compareTo`-based check for amounts. Har level ke baad checks jodo.

::: card
@q Machine coding mein `createdAt` kis type mein store karoge aur kyun?
@a `Instant`. Ye timeline pe ek absolute point hai (UTC), zone-independent hai aur seedha compare/sort hota hai. Business rules ke liye team ke `ZoneId` mein convert karta hoon, aur dikhane ke liye `ZonedDateTime` format karta hoon.
:::

::: card
@q `LocalDateTime` aur `ZonedDateTime` mein kya farak hai?
@a `LocalDateTime` sirf wall-clock date-time hai, koi zone nahi, toh wo timeline pe ek point nahi batata. `ZonedDateTime` mein `ZoneId` hai, toh wo exact instant batata hai aur DST rules bhi jaanta hai.
:::

::: card
@q DST gap aur overlap mein `ZonedDateTime.of` kya karta hai?
@a Gap (jaise New York 8 Mar 2026, 02:30 exist nahi karta) mein time gap ki length se aage shift hota hai: 03:30. Overlap (1 Nov 2026, 01:30 do baar) mein default earlier offset (-04:00) leta hai; `withLaterOffsetAtOverlap()` doosra deta hai.
:::

::: card
@q `Duration` vs `Period`?
@a `Duration` machine time hai: exact seconds/nanos, jaise SLA 4 ghante. `Period` calendar time hai: years/months/days, jaise "1 mahine baad". DST wale din `plus(Duration.ofDays(1))` 24 ghante jodta hai, `plus(Period.ofDays(1))` agle din ka same wall-clock time deta hai.
:::

::: card
@q Domain code mein `Instant.now()` kyun nahi likhna chahiye?
@a Kyunki tab output har run mein alag hota hai, time-based tests ke liye `sleep` karna padta hai, aur boundary cases (exactly expired) create hi nahi ho sakte. `Clock` constructor se inject karo, `Instant.now(clock)` likho; production mein `Clock.systemUTC()`, demo/test mein fixed ya mutable clock.
:::

::: card
@q `MutableClock` kaise banate ho?
@a `Clock` extend karo, ek `volatile Instant now` aur `ZoneId` rakho, `instant()`, `getZone()`, `withZone()` implement karo, aur ek `synchronized advance(Duration)` jodo jo `now` aage badhata hai. Demo mein `clock.advance(Duration.ofMinutes(10))` se time guzarta hai, bina sleep.
:::

::: card
@q `Clock.fixed` aur `Clock.offset` kab use karte ho?
@a `Clock.fixed(instant, zone)` jab poora scenario ek hi moment pe chalna ho (deterministic `main`, single-moment test). `Clock.offset(base, duration)` jab kisi base clock ko fixed amount aage/peeche chalana ho, jaise "kal ke hisaab se".
:::

::: card
@q Business-day loop mein weekend-start bug kya hai aur fix?
@a Saturday 10:00 + 1 business day naive loop se Monday 10:00 aata hai, wahi jo Friday 10:00 wale ticket ka hai, toh weekend ticket ko sirf 10 business hours milte hain. Fix: weekend start ko pehle next business day 00:00 pe roll karo, phir add karo: Tuesday 00:00.
:::

::: card
@q Business days O(1) mein kaise count karoge (Sat/Sun weekend)?
@a `days = DAYS.between(start, end)`, `count = (days / 7) * 5`, phir bache hue `days % 7` (max 6) din start ke weekday se check karo. Loop version ko reference rakh ke bahut saari dates pe compare karke verify karta hoon.
:::

::: card
@q Paisa `double` mein kyun nahi?
@a Binary floating point 0.1 jaise decimals exactly represent nahi kar sakta: `0.1 + 0.2 = 0.30000000000000004`. Money ke liye `BigDecimal` (string ya `valueOf` se banao) ya `long` minor units (paise).
:::

::: card
@q `new BigDecimal(0.1)` mein kya problem hai?
@a Wo double ki exact binary value copy karta hai: `0.1000000000000000055511151231257827021181583404541015625`. `new BigDecimal("0.1")` ya `BigDecimal.valueOf(0.1)` use karo, wo `0.1` dete hain.
:::

::: card
@q `HALF_EVEN` rounding kya hai aur money mein kyun?
@a Exactly .5 pe nearest even digit pe round karta hai: 2.345 → 2.34, 2.355 → 2.36. Bahut saare transactions mein rounding ek direction mein bias nahi karti, isliye banking mein default hai. Business `HALF_UP` maange toh wo, par choice explicit ho.
:::

::: card
@q `BigDecimal` mein `equals` aur `compareTo` ka farak?
@a `equals` value aur scale dono compare karta hai: `2.0` aur `2.00` not equal. `compareTo` sirf value: 0. Isliye `HashSet` mein dono alag, `TreeSet` mein ek. Amounts compare karne ke liye `compareTo`, ya pehle scale normalise karo.
:::

::: card
@q 100.00 ko 3 logon mein kaise split karoge?
@a Paise mein convert: 10000. Base = 10000 / 3 = 3333, remainder 1. Pehle remainder logon ko ek extra paisa: 33.34, 33.33, 33.33. Sum hamesha 100.00, ek check se verify karta hoon.
:::

::: card
@q Enum state machine kaise banate ho?
@a `EnumMap<Status, Set<Status>>` mein allowed transitions, `static` block mein (constructor mein doosre constants forward-reference nahi ho sakte). `canMoveTo(target)` table se check karta hai, aur entity ka `moveTo` invalid move pe context wali exception phenkta hai.
:::

::: card
@q User input ke liye `Enum.valueOf` mein kya pitfalls hain?
@a Case-sensitive hai aur spaces nahi chalte (`"p1"` pe `IllegalArgumentException`), `null` pe `NullPointerException`, aur message user-friendly nahi. Ek `parse` likho: trim, `toUpperCase(Locale.ROOT)`, aur error mein allowed values list karo.
:::

::: card
@q Record ko truly immutable kaise banate ho jab usme `List` ho?
@a Compact constructor mein `items = List.copyOf(items)`. Ye copy banata hai (caller ki list badle toh asar nahi), unmodifiable hai, aur null elements reject karta hai. "Add" ek naya record return kare.
:::

::: card
@q Machine coding ke liye exception hierarchy kaisi rakhoge?
@a Ek `DomainException extends RuntimeException`, uske neeche `ValidationException`, `NotFoundException`, `InvalidStateTransitionException`. Unchecked, message mein context (id, from, to), validation public boundary pe. Driver ek `catch (DomainException)` se saare business errors handle karta hai.
:::

::: card
@q In-memory repository mein secondary index ka pitfall kya hai?
@a Update pe purane key se entry hatana bhool jaana: ticket reassign hua toh wo purane aur naye dono assignees ki list mein dikhta hai. Primary map aur index ek saath update karo (ek lock ke andar), aur find methods sorted, unmodifiable list return karein.
:::

::: card
@q Demo mein IDs `UUID` se kyun nahi, aur `count++` se kyun nahi?
@a `UUID.randomUUID()` har run mein alag output deta hai, toh demo aur checks deterministic nahi rehte. `count++` read-modify-write hai, threads ke saath duplicate IDs deta hai. `AtomicLong.incrementAndGet()` + prefix (`T-1`) thread-safe bhi hai aur readable bhi.
:::

::: quiz
@q Ticket ka `createdAt` store karna hai; team India mein hai par kal US team bhi aa sakti hai. Sabse achha type?
@options
- `LocalDateTime`
- `Instant`
- `LocalDate`
- `String` in ISO format
@answer 2
@explain `Instant` timeline pe absolute point hai, zone-independent. `LocalDateTime` mein zone hi nahi, toh US team ke liye uska matlab badal jaata. Business rules ke liye `Instant` ko team ke zone mein convert karo.
:::

::: quiz
@q New York zone mein `ZonedDateTime.of(LocalDateTime.of(2026, 3, 8, 2, 30), ny)` kya deta hai? (Us din 02:00 pe clock 03:00 ho jaati hai.)
@options
- `DateTimeException`
- 01:30-05:00
- 02:30-05:00
- 03:30-04:00
@answer 4
@explain 02:30 DST gap mein hai, exist nahi karta. Java local time ko gap ki length (1 ghanta) se aage shift karta hai aur naya offset (-04:00) lagata hai.
:::

::: quiz
@q Service mein `LocalDate.now()` ki jagah kya likhna chahiye taaki demo deterministic ho?
@options
- `LocalDate.now(ZoneId.systemDefault())`
- `LocalDate.of(2026, 12, 11)` hardcode
- `LocalDate.now(clock)` jahan `clock` constructor se inject hua
- `new Date()` ko convert karna
@answer 3
@explain Injected `Clock` se production mein asli time aur demo/test mein fixed ya mutable time, bina code badle. Hardcode karna production mein galat, aur `systemDefault` sirf zone fix karta hai, time nahi.
:::

::: quiz
@q Naive day loop se "Saturday 10:00 + 1 business day" kya aata hai, aur kya problem hai?
@options
- Monday 10:00; Friday 10:00 wale ticket jaisa hi deadline, toh weekend ticket ko kam business time milta hai
- Tuesday 10:00; bilkul sahi
- Monday 00:00; ticket ko zyada time milta hai
- Saturday 10:00; loop chalta hi nahi
@answer 1
@explain Loop Sunday skip karke Monday count karta hai aur time 10:00 hi rehta hai. Friday ticket ko 24 business hours mile, Saturday wale ko 10. Fix: pehle Monday 00:00 pe roll, phir add: Tuesday 00:00.
:::

::: quiz
@q `new BigDecimal("2.0").equals(new BigDecimal("2.00"))` aur `compareTo` kya dete hain?
@options
- `true`, 0
- `true`, 1
- `false`, 0
- `false`, -1
@answer 3
@explain `equals` scale bhi compare karta hai (1 vs 2), isliye false. `compareTo` sirf numeric value dekhta hai, isliye 0. Amounts compare karne ke liye `compareTo`.
:::

::: quiz
@q `new BigDecimal("10").divide(new BigDecimal("3"))` kya karega?
@options
- 3.33 return karega
- 3.3333333333 return karega
- 3 return karega
- `ArithmeticException` phenkega
@answer 4
@explain 10/3 non-terminating decimal hai aur bina scale/MathContext ke `divide` exact result maangta hai, jo possible nahi. Hamesha `divide(x, 2, RoundingMode.HALF_EVEN)` jaisa scale + rounding do.
:::

::: quiz
@q INR 100.00 ko 3 parts mein split karna hai, sum exactly 100.00 rehna chahiye. Sahi output?
@options
- 33.33, 33.33, 33.33
- 33.34, 33.33, 33.33
- 33.33, 33.33, 33.34 aur 0.01 alag refund
- 33.333, 33.333, 33.334
@answer 2
@explain Paise mein: 10000 / 3 = 3333, remainder 1. Ek extra paisa pehle part ko. Pehla option 99.99 deta hai (paisa gum), aakhri INR ke scale (2) ko todta hai.
:::

::: quiz
@q Enum ke constructor mein `NEXT.put(CREATED, EnumSet.of(PAID))` likhne ki jagah transitions `static` block mein kyun banate hain?
@options
- Static block zyada fast hai
- Enum mein constructor allowed hi nahi
- Constructor chalte waqt baaki constants (aur static map) abhi initialise nahi hue, toh forward reference illegal/null hota hai
- `EnumSet` sirf static context mein kaam karta hai
@answer 3
@explain Enum constants declaration order mein bante hain aur static fields unke baad initialise hote hain. Constructor mein doosre constants ya static map use karna compile error (illegal forward reference) ya null deta hai. Static block tab chalta hai jab sab ready hain.
:::

::: quiz
@q Record `Cart(String id, List<String> items)` mein caller apni list baad mein badalta hai aur cart ke items bhi badal jaate hain. Fix?
@options
- Field ko `final` bana do
- Accessor ko `synchronized` kar do
- Record ki jagah class bana do, baaki same
- Compact constructor mein `items = List.copyOf(items)`
@answer 4
@explain Record ki fields pehle se final hain; problem ye hai ki reference wahi mutable list ka hai. `List.copyOf` apni unmodifiable copy banata hai, toh bahar ke changes ka asar nahi aur andar se bhi koi modify nahi kar sakta.
:::

::: quiz
@q Ticket repository `ConcurrentHashMap<String, Ticket>` hai aur `findAll()` ids print karta hai: `[T-1, T-10, T-11, T-2, ...]`. Kya hua?
@options
- IDs ko string ki tarah sort kiya; numeric sequence se sort karna (ya zero-pad) chahiye
- `ConcurrentHashMap` sorted map hai
- `AtomicLong` ne duplicate IDs diye
- Ye HashMap ka random order hai, kuch nahi kar sakte
@answer 1
@explain String comparison character by character hota hai, toh "T-10" "T-2" se pehle aata hai. Comparator mein numeric part (`Long.parseLong`) use karo, ya ids `T-0002` jaisa pad karo.
:::
