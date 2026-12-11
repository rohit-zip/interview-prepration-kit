# Live feature: SLA Breach Tracker

Ye track ka pehla live feature problem hai, aur sabse zaroori bhi. Business-time ka hisaab (weekends, holidays, working hours, time zones, pause/resume) aisi cheez hai jo real support aur incident tools mein roz lagti hai, aur interview mein bhi isi wajah se aati hai: chhota dikhta hai, par har level pe ek naya trap hai. Round kaise chalta hai, wo [mc-03](#/topic/mc-03) mein hai; `java.time`, `Clock` aur business-day maths ki basics [mc-02](#/topic/mc-02) mein. Yahan hum ek problem ko Level 1 se Level 4 tak le jaayenge, aur har level pe dikhayenge ki pichhla code bina rewrite ke naya requirement kaise absorb karta hai.

## Problem

::: interview
"Hamare paas ek incident-ticket app hai. Har ticket pe ek SLA hota hai, business days mein. Ticket list mein har ticket ke saath dikhana hai ki uska SLA abhi ACTIVE hai ya BREACHED. Weekends count nahi hote. Ek `SlaTracker` bana do jo ye bata sake."
:::

Bas itna. Jaan-boojh ke vague hai: "business day" ka matlab kya hai, Saturday ko khula ticket kab se ginega, deadline ke exact second pe status kya hoga, time zone kaun sa hai, ye sab tumhe poochna hai. Interviewer ka plan ye hai ki tum Level 1 15–20 minute mein chala ke dikhao, phir wo agla requirement dega.

Ek 60 minute ke round ka rough budget:

| Minute | Kya karna hai |
|---|---|
| 0–5 | Clarifying questions, assumptions bol ke likh do |
| 5–20 | Level 1: model + `BusinessCalendar` + demo `main` |
| 20–32 | Level 2: holidays, configurable weekend, validation |
| 32–48 | Level 3: working hours, priorities, time zones |
| 48–58 | Level 4 ka jitna ho sake (hold/resume, MET, AT_RISK) |
| 58–60 | Kya bacha, kya next karte, scale pe kya badlega |

45 minute ho toh Level 3 tak pahunchna achha result hai; Level 4 baat-cheet mein cover karo.

## Clarifying questions

Pehle 3–5 minute sawaal. Jahan interviewer bole "tum decide karo", wahan assumption bol ke code ke upar comment ya `main` ke pehle print mein likh do.

| Sawaal | Hum kya assume kar rahe hain |
|---|---|
| "1 business day" ka matlab? | Agle business day pe **same time**. Friday 15:00 + 1 day = Monday 15:00. |
| Weekend pe khula ticket kab se ginega? | Agle business day ke 00:00 se. Saturday 10:00 ka ticket Monday 00:00 se ginna shuru karega. |
| Deadline ke exact moment pe status? | Deadline tak ACTIVE; deadline ke **baad** BREACHED (`now.isAfter(dueAt)`). |
| Time kis zone mein? | Ek team, ek zone (IST). Timestamps `Instant` mein store, calculation team zone mein. |
| Status store karein ya har baar compute? | Level 1 mein `dueAt` create pe compute karke store; status read pe compute. |
| Kitne tickets? Concurrency? | In-memory, `ConcurrentHashMap`. Scale ki baat end mein. |
| Holidays? Working hours? | Abhi nahi. (Ye agle levels hain, par seam abhi se chhod do: calendar ek alag object hoga.) |

::: tip
Teesra sawaal ("deadline ke exact second pe?") chhota lagta hai par interviewer ko dikhata hai ki tum boundaries sochte ho. Jo bhi decide karo, demo mein exact deadline wala case print karo.
:::

## Level 1: business days, weekends skip

::: interview
"Ticket ka `createdAt` hai aur SLA business days mein. Status ACTIVE ya BREACHED. Saturday aur Sunday count nahi hote."
:::

### Design

- `Ticket` ek `record` hai: id, title, `createdAt`, SLA days, aur create ke time compute hua `dueAt`. Abhi ticket badalta nahi, isliye immutable record sahi hai.
- `BusinessCalendar` ek **object** hai jo tracker ko constructor mein milta hai, static utility nahi. Abhi isme sirf `isBusinessDay` aur `addBusinessDays` hai, par Level 2 aur 3 isi class mein aayenge. Ye pehli seam hai.
- `SlaTracker` ko `Clock` inject hota hai. Kahin bhi `Instant.now()` nahi. Isse demo deterministic hai aur "agle Monday 15:01 pe kya dikhega" ek line mein test ho jaata hai.
- `MutableClock` sirf demo ke liye: ek `Clock` jiska time hum `set()` kar sakte hain.

### Weekend wala trap

Sabse common bug yahi hai. Naive loop: "date ko ek-ek din aage badhao, weekday mile toh count ghatao".

- Friday 10:00 + 1 business day: Saturday skip, Sunday skip, Monday count → **Monday 10:00**. Sahi.
- Saturday 10:00 + 1 business day: Sunday skip, Monday count → **Monday 10:00**. Galat!

Friday wale ticket ko poora ek business day mila (Friday 10:00–24:00 aur Monday 00:00–10:00 = 24 business hours). Saturday wale ko sirf Monday 00:00–10:00, yaani 10 ghante. Weekend pe khula ticket kam time pa raha hai, jabki usne weekend pe wait kiya tha. Fix: **pehle start ko align karo**. Start non-business day pe ho toh agle business day ke 00:00 pe le jao, phir din jodo. Saturday 10:00 → Monday 00:00 → +1 = Tuesday 00:00 (yaani poora Monday).

### Code

```java run
import java.time.*;
import java.time.format.DateTimeFormatter;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicLong;

public class Main {

    enum SlaStatus { ACTIVE, BREACHED }

    record Ticket(String id, String title, Instant createdAt, int slaBusinessDays, Instant dueAt) {}

    /** Decides which days count. Level 1: Saturday and Sunday are off, one team zone. */
    static final class BusinessCalendar {
        private final ZoneId zone;

        BusinessCalendar(ZoneId zone) { this.zone = zone; }

        ZoneId zone() { return zone; }

        boolean isBusinessDay(LocalDate d) {
            DayOfWeek w = d.getDayOfWeek();
            return w != DayOfWeek.SATURDAY && w != DayOfWeek.SUNDAY;
        }

        /** A ticket opened on a non-business day starts counting at 00:00 of the next business day. */
        LocalDateTime alignStart(LocalDateTime t) {
            if (isBusinessDay(t.toLocalDate())) return t;
            LocalDate d = t.toLocalDate();
            do { d = d.plusDays(1); } while (!isBusinessDay(d));
            return d.atStartOfDay();
        }

        Instant addBusinessDays(Instant start, int days) {
            LocalDateTime from = alignStart(LocalDateTime.ofInstant(start, zone));
            LocalDate d = from.toLocalDate();
            int left = days;
            while (left > 0) {
                d = d.plusDays(1);
                if (isBusinessDay(d)) left--;
            }
            return d.atTime(from.toLocalTime()).atZone(zone).toInstant();
        }
    }

    static final class SlaTracker {
        private final Clock clock;
        private final BusinessCalendar calendar;
        private final Map<String, Ticket> tickets = new ConcurrentHashMap<>();
        private final AtomicLong seq = new AtomicLong();

        SlaTracker(Clock clock, BusinessCalendar calendar) {
            this.clock = clock;
            this.calendar = calendar;
        }

        Ticket open(String title, int slaBusinessDays) {
            Instant now = clock.instant();
            String id = "T-" + seq.incrementAndGet();
            Ticket t = new Ticket(id, title, now, slaBusinessDays, calendar.addBusinessDays(now, slaBusinessDays));
            tickets.put(id, t);
            return t;
        }

        SlaStatus statusOf(String id) {
            Ticket t = tickets.get(id);
            if (t == null) throw new NoSuchElementException("No ticket " + id);
            // The deadline itself still counts as on time: breached only after dueAt.
            return clock.instant().isAfter(t.dueAt()) ? SlaStatus.BREACHED : SlaStatus.ACTIVE;
        }
    }

    /** A clock the demo can move. Production code would get Clock.system(zone). */
    static final class MutableClock extends Clock {
        private Instant now;
        private final ZoneId zone;

        MutableClock(Instant start, ZoneId zone) { this.now = start; this.zone = zone; }

        void set(Instant t) { now = t; }

        @Override public ZoneId getZone() { return zone; }
        @Override public Clock withZone(ZoneId z) { return new MutableClock(now, z); }
        @Override public Instant instant() { return now; }
    }

    /** The common bug: add days in a loop without first moving a weekend start to Monday 00:00. */
    static LocalDateTime naiveDeadline(LocalDateTime created, int days) {
        LocalDateTime t = created;
        int left = days;
        while (left > 0) {
            t = t.plusDays(1);
            DayOfWeek w = t.getDayOfWeek();
            if (w != DayOfWeek.SATURDAY && w != DayOfWeek.SUNDAY) left--;
        }
        return t;
    }

    static final ZoneId IST = ZoneId.of("Asia/Kolkata");
    static final DateTimeFormatter FMT = DateTimeFormatter.ofPattern("EEE dd MMM HH:mm", Locale.ENGLISH);

    static Instant at(String localDateTime) { return LocalDateTime.parse(localDateTime).atZone(IST).toInstant(); }
    static String show(Instant t) { return FMT.format(t.atZone(IST)); }

    public static void main(String[] args) {
        MutableClock clock = new MutableClock(at("2026-12-11T15:00"), IST);
        SlaTracker tracker = new SlaTracker(clock, new BusinessCalendar(IST));

        clock.set(at("2026-12-09T11:00"));
        Ticket wed = tracker.open("Refund stuck", 3);
        clock.set(at("2026-12-11T15:00"));
        Ticket fri = tracker.open("Login page down", 1);
        clock.set(at("2026-12-12T10:00"));
        Ticket sat = tracker.open("Invoice PDF blank", 1);
        clock.set(at("2026-12-13T22:00"));
        Ticket sun = tracker.open("Wrong GST on bill", 2);

        System.out.println("== Deadlines ==");
        for (Ticket t : List.of(wed, fri, sat, sun)) {
            System.out.printf("%s %-18s opened %s  sla %dd  due %s%n",
                    t.id(), t.title(), show(t.createdAt()), t.slaBusinessDays(), show(t.dueAt()));
        }

        System.out.println("== The weekend trap ==");
        LocalDateTime naive = naiveDeadline(LocalDateTime.parse("2026-12-12T10:00"), 1);
        System.out.println("naive Saturday + 1 day  = " + FMT.format(naive) + "  (same deadline as a Friday 10:00 ticket)");
        System.out.println("correct Saturday + 1 day = " + show(sat.dueAt()));

        System.out.println("== Status at Mon 14 Dec 15:00 ==");
        clock.set(at("2026-12-14T15:00"));
        for (Ticket t : List.of(wed, fri, sat, sun)) System.out.println(t.id() + " " + tracker.statusOf(t.id()));

        System.out.println("== Status at Mon 14 Dec 15:01 ==");
        clock.set(at("2026-12-14T15:01"));
        for (Ticket t : List.of(wed, fri, sat, sun)) System.out.println(t.id() + " " + tracker.statusOf(t.id()));
    }
}
```

```output
== Deadlines ==
T-1 Refund stuck       opened Wed 09 Dec 11:00  sla 3d  due Mon 14 Dec 11:00
T-2 Login page down    opened Fri 11 Dec 15:00  sla 1d  due Mon 14 Dec 15:00
T-3 Invoice PDF blank  opened Sat 12 Dec 10:00  sla 1d  due Tue 15 Dec 00:00
T-4 Wrong GST on bill  opened Sun 13 Dec 22:00  sla 2d  due Wed 16 Dec 00:00
== The weekend trap ==
naive Saturday + 1 day  = Mon 14 Dec 10:00  (same deadline as a Friday 10:00 ticket)
correct Saturday + 1 day = Tue 15 Dec 00:00
== Status at Mon 14 Dec 15:00 ==
T-1 BREACHED
T-2 ACTIVE
T-3 ACTIVE
T-4 ACTIVE
== Status at Mon 14 Dec 15:01 ==
T-1 BREACHED
T-2 BREACHED
T-3 ACTIVE
T-4 ACTIVE
```

### Walkthrough

- T-1 Wednesday 11:00 + 3 = Thursday, Friday, (weekend skip) Monday → Monday 11:00.
- T-3 Saturday ka hai: align hokar Monday 00:00, +1 = Tuesday 00:00. Naive loop Monday 10:00 deta.
- T-4 Sunday 22:00: align Monday 00:00, +2 = Wednesday 00:00.
- Monday 15:00 pe T-2 ka deadline exactly abhi hai, isliye ACTIVE; 15:01 pe BREACHED. Ye boundary humne clarifying mein tay ki thi.

::: warn
Day loop mein `LocalDateTime` pe `plusDays(1)` karte hue weekday check karna aur start align na karna, yahi bug hai. Doosra common bug: `Duration.ofDays(n)` ko `Instant` mein jod dena. Wo calendar days hai, business days nahi.
:::

## Level 2: holidays, configurable weekend, validation

::: interview
"Hamari ek team ka weekend Friday–Saturday hai. Aur public holidays bhi count nahi hone chahiye. Galat input aaye toh kya hoga?"
:::

### Kya badla aur kyun

Badlav **sirf `BusinessCalendar` ke andar** hai:

- Constructor mein `Set<DayOfWeek> weekend` aur `Set<LocalDate> holidays` aaye. `isBusinessDay` ab `!weekend.contains(day) && !holidays.contains(date)` hai.
- `alignStart` aur `addBusinessDays` ka logic same hai. Wo pehle se `isBusinessDay` pe depend karte the, isliye holiday pe khula ticket bhi apne aap agle business day ke 00:00 se ginta hai.
- `SlaTracker` ka koi method nahi badla. Ek team ke liye ek tracker (Level 3 mein teams aayengi).

Validation boundary pe:

- `open()` pe title blank nahi, SLA kam se kam 1 din. Negative SLA pe `ValidationException`, chupke se 0 maan lena nahi.
- `addBusinessDays(null, …)` pe `Objects.requireNonNull` se turant fail.
- Calendar mein saato din weekend ho toh `addBusinessDays` ka loop kabhi khatam nahi hoga. Isliye constructor hi isko reject karta hai. Ye wo edge case hai jo interviewer ko dikhata hai ki tumne loop ke termination ke baare mein socha.

`EnumSet.copyOf` aur `Set.copyOf` se defensive copy: bahar se pass ki gayi set baad mein badle toh calendar na badle.

```java run
import java.time.*;
import java.time.format.DateTimeFormatter;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicLong;

public class Main {

    enum SlaStatus { ACTIVE, BREACHED }

    record Ticket(String id, String title, Instant createdAt, int slaBusinessDays, Instant dueAt) {}

    static final class ValidationException extends RuntimeException {
        ValidationException(String message) { super(message); }
    }

    /** Level 2: weekend days and holidays are data, passed in. Nothing else in the tracker changed. */
    static final class BusinessCalendar {
        private final ZoneId zone;
        private final Set<DayOfWeek> weekend;
        private final Set<LocalDate> holidays;

        BusinessCalendar(ZoneId zone, Set<DayOfWeek> weekend, Set<LocalDate> holidays) {
            this.zone = Objects.requireNonNull(zone, "zone");
            Objects.requireNonNull(weekend, "weekend");
            Objects.requireNonNull(holidays, "holidays");
            if (weekend.size() >= 7) throw new ValidationException("At least one working day per week is needed");
            this.weekend = weekend.isEmpty() ? EnumSet.noneOf(DayOfWeek.class) : EnumSet.copyOf(weekend);
            this.holidays = Set.copyOf(holidays);
        }

        static BusinessCalendar satSun(ZoneId zone, Set<LocalDate> holidays) {
            return new BusinessCalendar(zone, EnumSet.of(DayOfWeek.SATURDAY, DayOfWeek.SUNDAY), holidays);
        }

        ZoneId zone() { return zone; }

        boolean isBusinessDay(LocalDate d) {
            return !weekend.contains(d.getDayOfWeek()) && !holidays.contains(d);
        }

        LocalDateTime alignStart(LocalDateTime t) {
            if (isBusinessDay(t.toLocalDate())) return t;
            LocalDate d = t.toLocalDate();
            do { d = d.plusDays(1); } while (!isBusinessDay(d));
            return d.atStartOfDay();
        }

        Instant addBusinessDays(Instant start, int days) {
            Objects.requireNonNull(start, "start");
            if (days < 0) throw new ValidationException("Business days cannot be negative: " + days);
            LocalDateTime from = alignStart(LocalDateTime.ofInstant(start, zone));
            LocalDate d = from.toLocalDate();
            int left = days;
            while (left > 0) {
                d = d.plusDays(1);
                if (isBusinessDay(d)) left--;
            }
            return d.atTime(from.toLocalTime()).atZone(zone).toInstant();
        }
    }

    static final class SlaTracker {
        private final Clock clock;
        private final BusinessCalendar calendar;
        private final Map<String, Ticket> tickets = new ConcurrentHashMap<>();
        private final AtomicLong seq = new AtomicLong();

        SlaTracker(Clock clock, BusinessCalendar calendar) {
            this.clock = Objects.requireNonNull(clock, "clock");
            this.calendar = Objects.requireNonNull(calendar, "calendar");
        }

        Ticket open(String title, int slaBusinessDays) {
            if (title == null || title.isBlank()) throw new ValidationException("Title is required");
            if (slaBusinessDays <= 0) throw new ValidationException("SLA must be at least 1 business day, got " + slaBusinessDays);
            Instant now = clock.instant();
            String id = "T-" + seq.incrementAndGet();
            Ticket t = new Ticket(id, title, now, slaBusinessDays, calendar.addBusinessDays(now, slaBusinessDays));
            tickets.put(id, t);
            return t;
        }

        SlaStatus statusOf(String id) {
            Ticket t = tickets.get(id);
            if (t == null) throw new NoSuchElementException("No ticket " + id);
            return clock.instant().isAfter(t.dueAt()) ? SlaStatus.BREACHED : SlaStatus.ACTIVE;
        }
    }

    static final class MutableClock extends Clock {
        private Instant now;
        private final ZoneId zone;

        MutableClock(Instant start, ZoneId zone) { this.now = start; this.zone = zone; }

        void set(Instant t) { now = t; }

        @Override public ZoneId getZone() { return zone; }
        @Override public Clock withZone(ZoneId z) { return new MutableClock(now, z); }
        @Override public Instant instant() { return now; }
    }

    static final ZoneId IST = ZoneId.of("Asia/Kolkata");
    static final DateTimeFormatter FMT = DateTimeFormatter.ofPattern("EEE dd MMM HH:mm", Locale.ENGLISH);

    static Instant at(String localDateTime) { return LocalDateTime.parse(localDateTime).atZone(IST).toInstant(); }
    static String show(Instant t) { return FMT.format(t.atZone(IST)); }

    static void print(Ticket t) {
        System.out.printf("%s %-18s opened %s  sla %dd  due %s%n",
                t.id(), t.title(), show(t.createdAt()), t.slaBusinessDays(), show(t.dueAt()));
    }

    static void expectError(String name, Runnable action) {
        try {
            action.run();
            System.out.println(name + ": no error (unexpected)");
        } catch (RuntimeException e) {
            System.out.println(name + ": " + e.getClass().getSimpleName() + " - " + e.getMessage());
        }
    }

    public static void main(String[] args) {
        MutableClock clock = new MutableClock(at("2026-12-10T10:00"), IST);
        Set<LocalDate> holidays = Set.of(LocalDate.of(2026, 12, 25));

        System.out.println("== Sat-Sun weekend, 25 Dec holiday ==");
        SlaTracker india = new SlaTracker(clock, BusinessCalendar.satSun(IST, holidays));
        clock.set(at("2026-12-11T15:00"));
        print(india.open("Login page down", 1));
        clock.set(at("2026-12-24T10:00"));
        print(india.open("Payout delayed", 1));
        clock.set(at("2026-12-25T14:00"));
        print(india.open("Opened on holiday", 1));
        clock.set(at("2026-12-23T18:30"));
        print(india.open("Card declined", 3));

        System.out.println("== Fri-Sat weekend, no holidays ==");
        BusinessCalendar friSat = new BusinessCalendar(IST, EnumSet.of(DayOfWeek.FRIDAY, DayOfWeek.SATURDAY), Set.of());
        SlaTracker gulf = new SlaTracker(clock, friSat);
        clock.set(at("2026-12-10T10:00"));
        print(gulf.open("Thursday ticket", 1));
        clock.set(at("2026-12-11T15:00"));
        print(gulf.open("Friday ticket", 1));

        System.out.println("== Validation ==");
        expectError("negative SLA", () -> india.open("Bad SLA", -2));
        expectError("zero SLA", () -> india.open("Bad SLA", 0));
        expectError("blank title", () -> india.open("  ", 1));
        expectError("null start", () -> friSat.addBusinessDays(null, 1));
        expectError("no working day", () -> new BusinessCalendar(IST, EnumSet.allOf(DayOfWeek.class), Set.of()));
        expectError("unknown ticket", () -> india.statusOf("T-99"));
    }
}
```

```output
== Sat-Sun weekend, 25 Dec holiday ==
T-1 Login page down    opened Fri 11 Dec 15:00  sla 1d  due Mon 14 Dec 15:00
T-2 Payout delayed     opened Thu 24 Dec 10:00  sla 1d  due Mon 28 Dec 10:00
T-3 Opened on holiday  opened Fri 25 Dec 14:00  sla 1d  due Tue 29 Dec 00:00
T-4 Card declined      opened Wed 23 Dec 18:30  sla 3d  due Tue 29 Dec 18:30
== Fri-Sat weekend, no holidays ==
T-1 Thursday ticket    opened Thu 10 Dec 10:00  sla 1d  due Sun 13 Dec 10:00
T-2 Friday ticket      opened Fri 11 Dec 15:00  sla 1d  due Mon 14 Dec 00:00
== Validation ==
negative SLA: ValidationException - SLA must be at least 1 business day, got -2
zero SLA: ValidationException - SLA must be at least 1 business day, got 0
blank title: ValidationException - Title is required
null start: NullPointerException - start
no working day: ValidationException - At least one working day per week is needed
unknown ticket: NoSuchElementException - No ticket T-99
```

### Walkthrough

- T-2 Thursday 24 Dec + 1: Friday 25 holiday, weekend, → Monday 28 Dec 10:00.
- T-3 holiday (25 Dec) pe khula: align Monday 28 00:00, +1 = Tuesday 29 00:00. Level 1 ka weekend rule holiday pe bhi apne aap laga.
- T-4 Wednesday 23 18:30 + 3: Thursday 24, (holiday + weekend skip) Monday 28, Tuesday 29 → Tuesday 29 18:30.
- Friday–Saturday team: Thursday + 1 = Sunday (Sunday ab working day hai). Friday ka ticket Sunday 00:00 se gina, isliye Monday 00:00.

::: tip
Interviewer bolta hai "holidays har saal badalte hain": jawab hai `HolidayProvider` interface (config file, DB, ya HR system se) jo calendar ko `Set<LocalDate>` ya `isHoliday(date)` deta hai. Abhi `Set` kaafi hai; interface tab nikaalo jab doosra source sach mein aaye.
:::

## Level 3: working hours, priorities, team time zones

::: interview
"SLA ab hours mein bhi ho sakta hai, sirf working hours (9 se 6) mein ginega. P1 ka 4 ghante, P2 ka 8, P3 ka 3 business days, P4 ka 5. Aur hamari ek support team London mein hai, uska 9 se 5 unka local time hai."
:::

### Kya badla aur kyun

Yahan sabse bada idea: **business day ko bhi working time mein badal do**. 09:00–18:00 calendar mein 1 business day = 9 working hours, toh "P3 = 3 days" = 27 working hours. Ab ek hi algorithm sab karta hai: start ko next working moment pe align karo, phir din-ba-din working window se time ghatate jao.

- `WorkingHours(start, length)`: ek business day ki working window. `ALL_DAY` = 00:00 + 24h. Midnight cross karne wali shift reject (wo ek extension hai).
- `Sla(amount, unit)` record: `Sla.hours(4)`, `Sla.days(3)`. `toWorkingTime(hours)` dono ko `Duration` banata hai.
- `SlaPolicy`: `EnumMap<Priority, Sla>`. Har priority ka SLA data hai, code nahi. Koi priority missing ho toh constructor hi fail.
- `Team(name, calendar)`: har team ka apna calendar, aur calendar ke paas apna `ZoneId`, holidays, weekend, working hours. Time zone Level 1 se hi calendar mein tha (`ZoneId zone`), isliye "London team" ka matlab sirf ek aur calendar object hai.
- `addBusinessDays` ki jagah `addWorkingTime(Instant, Duration)` aaya. `align()` ab working window ke andar wala next moment deta hai: window se pehle ho toh opening time, window ke baad ya non-business day ho toh agle business day ki opening.

Kya Level 1 ka rule toota? Nahi: `ALL_DAY` calendar pe `Sla.days(1)` = 24 working hours, aur Saturday 10:00 align hokar Monday 00:00, +24h = Tuesday 00:00. Demo yahi check karta hai. Level 1 ka "Monday 00:00 se gino" rule ab general rule ka special case hai: "next working moment se gino".

### Ek business day ke andar ka loop

```java nocheck
LocalDateTime cur = align(start);
while (true) {
    LocalDateTime close = closing(cur.toLocalDate());   // today 18:00
    Duration available = Duration.between(cur, close);  // working time left today
    if (left.compareTo(available) <= 0) return cur.plus(left);
    left = left.minus(available);
    cur = align(close);                                  // next business day 09:00
}
```

`left == available` pe deadline aaj hi 18:00 hai, kal 09:00 nahi. Dono same "kitna kaam ka time mila" hain, par 18:00 padhne mein saaf hai aur status jaldi sahi dikhata hai.

```java run
import java.time.*;
import java.time.format.DateTimeFormatter;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicLong;

public class Main {

    enum SlaStatus { ACTIVE, BREACHED }

    enum Priority { P1, P2, P3, P4 }

    static final class ValidationException extends RuntimeException {
        ValidationException(String message) { super(message); }
    }

    /** Working window of one business day, e.g. 09:00 + 9h. No overnight shifts. */
    record WorkingHours(LocalTime start, Duration length) {
        static final WorkingHours ALL_DAY = new WorkingHours(LocalTime.MIDNIGHT, Duration.ofHours(24));

        WorkingHours {
            Objects.requireNonNull(start, "start");
            Objects.requireNonNull(length, "length");
            if (length.isZero() || length.isNegative()) throw new ValidationException("Working hours must be positive");
            if (start.toSecondOfDay() + length.toSeconds() > 24 * 3600) throw new ValidationException("Working hours cannot cross midnight");
        }

        static WorkingHours of(String from, String to) {
            LocalTime s = LocalTime.parse(from), e = LocalTime.parse(to);
            if (!e.isAfter(s)) throw new ValidationException("Working hours cannot cross midnight: " + from + "-" + to);
            return new WorkingHours(s, Duration.between(s, e));
        }
    }

    enum SlaUnit { WORKING_HOURS, BUSINESS_DAYS }

    record Sla(long amount, SlaUnit unit) {
        Sla {
            if (amount <= 0) throw new ValidationException("SLA must be positive, got " + amount);
            Objects.requireNonNull(unit, "unit");
        }
        static Sla hours(long h) { return new Sla(h, SlaUnit.WORKING_HOURS); }
        static Sla days(long d) { return new Sla(d, SlaUnit.BUSINESS_DAYS); }

        /** A business day is one full working window: 3 days at 09:00-18:00 = 27 working hours. */
        Duration toWorkingTime(WorkingHours hours) {
            return unit == SlaUnit.WORKING_HOURS ? Duration.ofHours(amount) : hours.length().multipliedBy(amount);
        }

        @Override public String toString() { return amount + (unit == SlaUnit.WORKING_HOURS ? "h" : "d"); }
    }

    /** Which SLA each priority gets. Data, so a new priority or a changed number is config, not code. */
    record SlaPolicy(Map<Priority, Sla> byPriority) {
        SlaPolicy {
            for (Priority p : Priority.values())
                if (!byPriority.containsKey(p)) throw new ValidationException("No SLA for " + p);
            byPriority = Collections.unmodifiableMap(new EnumMap<>(byPriority));
        }
        Sla forPriority(Priority p) { return byPriority.get(p); }
    }

    static final class BusinessCalendar {
        private final ZoneId zone;
        private final Set<DayOfWeek> weekend;
        private final Set<LocalDate> holidays;
        private final WorkingHours hours;

        BusinessCalendar(ZoneId zone, Set<DayOfWeek> weekend, Set<LocalDate> holidays, WorkingHours hours) {
            this.zone = Objects.requireNonNull(zone, "zone");
            Objects.requireNonNull(weekend, "weekend");
            Objects.requireNonNull(holidays, "holidays");
            if (weekend.size() >= 7) throw new ValidationException("At least one working day per week is needed");
            this.weekend = weekend.isEmpty() ? EnumSet.noneOf(DayOfWeek.class) : EnumSet.copyOf(weekend);
            this.holidays = Set.copyOf(holidays);
            this.hours = Objects.requireNonNull(hours, "hours");
        }

        static BusinessCalendar satSun(ZoneId zone, Set<LocalDate> holidays, WorkingHours hours) {
            return new BusinessCalendar(zone, EnumSet.of(DayOfWeek.SATURDAY, DayOfWeek.SUNDAY), holidays, hours);
        }

        ZoneId zone() { return zone; }
        WorkingHours hours() { return hours; }

        boolean isBusinessDay(LocalDate d) {
            return !weekend.contains(d.getDayOfWeek()) && !holidays.contains(d);
        }

        private LocalDateTime opening(LocalDate d) { return d.atTime(hours.start()); }
        private LocalDateTime closing(LocalDate d) { return opening(d).plus(hours.length()); }

        /** Moves t to the next moment that is inside working time (t itself if it already is). */
        LocalDateTime align(LocalDateTime t) {
            LocalDate d = t.toLocalDate();
            while (true) {
                if (isBusinessDay(d)) {
                    if (t.isBefore(opening(d))) return opening(d);
                    if (t.isBefore(closing(d))) return t;
                }
                d = d.plusDays(1);
                t = d.atStartOfDay();
            }
        }

        /** Walks working windows day by day until the working time is used up. */
        Instant addWorkingTime(Instant start, Duration amount) {
            Objects.requireNonNull(start, "start");
            if (amount.isNegative()) throw new ValidationException("Working time cannot be negative");
            LocalDateTime cur = align(LocalDateTime.ofInstant(start, zone));
            Duration left = amount;
            while (true) {
                LocalDateTime close = closing(cur.toLocalDate());
                Duration available = Duration.between(cur, close);
                if (left.compareTo(available) <= 0) return cur.plus(left).atZone(zone).toInstant();
                left = left.minus(available);
                cur = align(close);
            }
        }
    }

    record Team(String name, BusinessCalendar calendar) {}

    record Ticket(String id, String title, Priority priority, Team team, Instant createdAt, Sla sla, Instant dueAt) {}

    static final class SlaTracker {
        private final Clock clock;
        private final SlaPolicy policy;
        private final Map<String, Team> teams = new ConcurrentHashMap<>();
        private final Map<String, Ticket> tickets = new ConcurrentHashMap<>();
        private final AtomicLong seq = new AtomicLong();

        SlaTracker(Clock clock, SlaPolicy policy, List<Team> teams) {
            this.clock = Objects.requireNonNull(clock, "clock");
            this.policy = Objects.requireNonNull(policy, "policy");
            for (Team t : teams) this.teams.put(t.name(), t);
        }

        Ticket open(String title, Priority priority, String teamName) {
            if (title == null || title.isBlank()) throw new ValidationException("Title is required");
            Objects.requireNonNull(priority, "priority");
            Team team = teams.get(teamName);
            if (team == null) throw new ValidationException("Unknown team " + teamName);
            Sla sla = policy.forPriority(priority);
            BusinessCalendar cal = team.calendar();
            Instant now = clock.instant();
            Instant due = cal.addWorkingTime(now, sla.toWorkingTime(cal.hours()));
            Ticket t = new Ticket("T-" + seq.incrementAndGet(), title, priority, team, now, sla, due);
            tickets.put(t.id(), t);
            return t;
        }

        SlaStatus statusOf(String id) {
            Ticket t = tickets.get(id);
            if (t == null) throw new NoSuchElementException("No ticket " + id);
            return clock.instant().isAfter(t.dueAt()) ? SlaStatus.BREACHED : SlaStatus.ACTIVE;
        }
    }

    static final class MutableClock extends Clock {
        private Instant now;
        private final ZoneId zone;

        MutableClock(Instant start, ZoneId zone) { this.now = start; this.zone = zone; }

        void set(Instant t) { now = t; }

        @Override public ZoneId getZone() { return zone; }
        @Override public Clock withZone(ZoneId z) { return new MutableClock(now, z); }
        @Override public Instant instant() { return now; }
    }

    static final ZoneId IST = ZoneId.of("Asia/Kolkata");
    static final ZoneId LONDON = ZoneId.of("Europe/London");
    static final DateTimeFormatter FMT = DateTimeFormatter.ofPattern("EEE dd MMM HH:mm", Locale.ENGLISH);

    static Instant at(String localDateTime, ZoneId zone) { return LocalDateTime.parse(localDateTime).atZone(zone).toInstant(); }
    static String show(Instant t, ZoneId zone) { return FMT.format(t.atZone(zone)); }

    static void print(Ticket t) {
        ZoneId z = t.team().calendar().zone();
        System.out.printf("%s %-10s %s %-3s opened %s  due %s (%s)  = %s IST%n", t.id(), t.team().name(), t.priority(),
                t.sla(), show(t.createdAt(), z), show(t.dueAt(), z), z, show(t.dueAt(), IST));
    }

    public static void main(String[] args) {
        MutableClock clock = new MutableClock(at("2026-12-11T09:00", IST), IST);
        Set<LocalDate> indiaHolidays = Set.of(LocalDate.of(2026, 12, 25));
        Team payments = new Team("payments", BusinessCalendar.satSun(IST, indiaHolidays, WorkingHours.of("09:00", "18:00")));
        Team supportEu = new Team("support-eu", BusinessCalendar.satSun(LONDON, Set.of(), WorkingHours.of("09:00", "17:00")));
        SlaPolicy policy = new SlaPolicy(Map.of(
                Priority.P1, Sla.hours(4), Priority.P2, Sla.hours(8),
                Priority.P3, Sla.days(3), Priority.P4, Sla.days(5)));
        SlaTracker tracker = new SlaTracker(clock, policy, List.of(payments, supportEu));

        System.out.println("== Deadlines ==");
        clock.set(at("2026-12-11T16:00", IST));
        Ticket a = tracker.open("Payout API 500s", Priority.P1, "payments");
        clock.set(at("2026-12-12T11:00", IST));
        Ticket b = tracker.open("Settlement report late", Priority.P2, "payments");
        clock.set(at("2026-12-14T07:30", IST));
        Ticket c = tracker.open("UPI timeout spike", Priority.P1, "payments");
        clock.set(at("2026-12-23T10:00", IST));
        Ticket d = tracker.open("Merchant KYC stuck", Priority.P3, "payments");
        clock.set(at("2026-12-11T16:00", LONDON));
        Ticket e = tracker.open("Chargeback mail bounce", Priority.P1, "support-eu");
        for (Ticket t : List.of(a, b, c, d, e)) print(t);

        System.out.println("== Status at Mon 14 Dec 12:30 IST ==");
        clock.set(at("2026-12-14T12:30", IST));
        for (Ticket t : List.of(a, b, c, e)) System.out.println(t.id() + " " + tracker.statusOf(t.id()));

        System.out.println("== Level 1 rules still hold with an all-day calendar ==");
        BusinessCalendar allDay = BusinessCalendar.satSun(IST, Set.of(), WorkingHours.ALL_DAY);
        Duration oneDay = Sla.days(1).toWorkingTime(WorkingHours.ALL_DAY);
        System.out.println("Fri 15:00 + 1d = " + show(allDay.addWorkingTime(at("2026-12-11T15:00", IST), oneDay), IST));
        System.out.println("Sat 10:00 + 1d = " + show(allDay.addWorkingTime(at("2026-12-12T10:00", IST), oneDay), IST));

        System.out.println("== Validation ==");
        for (Runnable r : List.<Runnable>of(
                () -> Sla.hours(-4),
                () -> WorkingHours.of("20:00", "02:00"),
                () -> new SlaPolicy(Map.of(Priority.P1, Sla.hours(4))),
                () -> tracker.open("No such team", Priority.P1, "infra"))) {
            try { r.run(); } catch (RuntimeException ex) { System.out.println(ex.getClass().getSimpleName() + " - " + ex.getMessage()); }
        }
    }
}
```

```output
== Deadlines ==
T-1 payments   P1 4h  opened Fri 11 Dec 16:00  due Mon 14 Dec 11:00 (Asia/Kolkata)  = Mon 14 Dec 11:00 IST
T-2 payments   P2 8h  opened Sat 12 Dec 11:00  due Mon 14 Dec 17:00 (Asia/Kolkata)  = Mon 14 Dec 17:00 IST
T-3 payments   P1 4h  opened Mon 14 Dec 07:30  due Mon 14 Dec 13:00 (Asia/Kolkata)  = Mon 14 Dec 13:00 IST
T-4 payments   P3 3d  opened Wed 23 Dec 10:00  due Tue 29 Dec 10:00 (Asia/Kolkata)  = Tue 29 Dec 10:00 IST
T-5 support-eu P1 4h  opened Fri 11 Dec 16:00  due Mon 14 Dec 12:00 (Europe/London)  = Mon 14 Dec 17:30 IST
== Status at Mon 14 Dec 12:30 IST ==
T-1 BREACHED
T-2 ACTIVE
T-3 ACTIVE
T-5 ACTIVE
== Level 1 rules still hold with an all-day calendar ==
Fri 15:00 + 1d = Mon 14 Dec 15:00
Sat 10:00 + 1d = Tue 15 Dec 00:00
== Validation ==
ValidationException - SLA must be positive, got -4
ValidationException - Working hours cannot cross midnight: 20:00-02:00
ValidationException - No SLA for P2
ValidationException - Unknown team infra
```

### Walkthrough

- T-1 P1 Friday 16:00: Friday 16–18 (2h), Monday 09–11 (2h) → Monday 11:00.
- T-2 P2 Saturday 11:00: align Monday 09:00, +8h → Monday 17:00.
- T-3 P1 Monday 07:30: window se pehle, align 09:00, +4h → 13:00.
- T-4 P3 = 27h, Wednesday 23 Dec 10:00: Wed 8h, Thu 9h (17), 25 Dec holiday + weekend, Mon 28 9h (26), Tue 29 1h → Tuesday 29 10:00.
- T-5 London ka P1, Friday 16:00 London: Friday 16–17 (1h), Monday 09–12 (3h) → Monday 12:00 London = 17:30 IST (December mein London UTC+0 hai). Deadline `Instant` mein store hai, isliye kisi bhi zone mein dikhao, sahi rahega.

::: warn
Working-hours ka maths `LocalDateTime` (team ki wall clock) mein karo, `Instant` mein nahi, aur end pe team zone se `Instant` banao. DST wale zone mein ek din 23 ya 25 ghante ka hota hai; working window "09:00 se 18:00 local" hai, isliye wall-clock maths hi sahi jawab deta hai. Window ko DST switch (aksar raat 1–3 baje) se door rakho, ya `atZone` ke gap/overlap rules samjho ([mc-02](#/topic/mc-02)).
:::

## Level 4: hold/resume, MET, AT_RISK, breaching soon

::: interview
"Ticket ON_HOLD ho sakta hai (customer ke reply ka wait), us time SLA rukna chahiye. Resolve ho jaaye toh MET ya BREACHED dikhao. 80% SLA use ho jaaye toh AT_RISK. Aur ek list chahiye: agle N ghante mein kaun se tickets breach honge."
:::

### Kya badla aur kyun

1. **Ticket ka lifecycle aaya**, isliye `Ticket` record se class bana (ab uska state badalta hai). Do alag enums rakhe:
   - `TicketState`: OPEN, ON_HOLD, RESOLVED. Ticket kahan hai. Allowed transitions enum ke `canMoveTo()` mein.
   - `SlaStatus`: ACTIVE, AT_RISK, BREACHED, PAUSED, MET. SLA ki nazar se ticket kaisa hai, jo screen pe dikhta hai.

   In dono ko ek enum mein milana common galti hai: "RESOLVED + late" aur "ON_HOLD + already breached" jaise combinations represent hi nahi ho paate.

2. **Pause ka hisaab "used working time" se.** Har run (OPEN se hold/resolve tak) ka working time `usedBeforeRun` mein jud jaata hai. Resume pe `left = budget - used`, aur naya `dueAt = addWorkingTime(now, left)`. Hold ke time `dueAt = null`, kyunki ruke hue ticket ka koi deadline nahi hota.

3. **Breach sticky hai.** Hold ya resolve deadline ke baad hua, toh `breached = true`. Baad mein hold karke SLA "bachaya" nahi ja sakta.

4. **AT_RISK** = used / budget >= 80%. Used nikalne ke liye calendar mein naya method `workingTimeBetween(from, to)`, jo working windows ka overlap jodta hai. Percent integer maths mein (`seconds * 100 / budget`), double nahi.

5. **`breachingWithin(window)`**: OPEN, abhi breach nahi hue, aur `now < dueAt <= now + window`. `dueAt`, phir id se sort, taaki output deterministic rahe. Window wall-clock hai ("agle 2 ghante mein"), kyunki alert insaan ke liye hai.

`BusinessCalendar`, `WorkingHours`, `Sla`, `SlaPolicy` aur `Team` Level 3 jaise hi hain; calendar mein bas `workingTimeBetween` juda. Har mutating method ticket pe `synchronized` hai: do threads ek saath hold aur resolve karein toh state aur `usedBeforeRun` ek saath badlein.

| Abhi ka state | Action | Naya state | SLA pe asar |
|---|---|---|---|
| OPEN | hold | ON_HOLD | run ka working time `used` mein; deadline ke baad hua toh breached |
| ON_HOLD | resume | OPEN | `dueAt = now + (budget - used)` working time |
| OPEN | resolve | RESOLVED | deadline tak hua toh MET, warna BREACHED |
| ON_HOLD | resolve | RESOLVED | breached pehle se nahi hai toh MET |
| RESOLVED | kuch bhi | error | `InvalidTransitionException` |

```java run
import java.time.*;
import java.time.format.DateTimeFormatter;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicLong;

public class Main {

    /** What the dashboard shows for the SLA. */
    enum SlaStatus { ACTIVE, AT_RISK, BREACHED, PAUSED, MET }

    /** The ticket's own lifecycle, separate from its SLA status. */
    enum TicketState {
        OPEN, ON_HOLD, RESOLVED;

        boolean canMoveTo(TicketState next) {
            return switch (this) {
                case OPEN -> next == ON_HOLD || next == RESOLVED;
                case ON_HOLD -> next == OPEN || next == RESOLVED;
                case RESOLVED -> false;
            };
        }
    }

    enum Priority { P1, P2, P3, P4 }

    static final class ValidationException extends RuntimeException {
        ValidationException(String message) { super(message); }
    }

    /** Working window of one business day, e.g. 09:00 + 9h. No overnight shifts. */
    record WorkingHours(LocalTime start, Duration length) {
        static final WorkingHours ALL_DAY = new WorkingHours(LocalTime.MIDNIGHT, Duration.ofHours(24));

        WorkingHours {
            Objects.requireNonNull(start, "start");
            Objects.requireNonNull(length, "length");
            if (length.isZero() || length.isNegative()) throw new ValidationException("Working hours must be positive");
            if (start.toSecondOfDay() + length.toSeconds() > 24 * 3600) throw new ValidationException("Working hours cannot cross midnight");
        }

        static WorkingHours of(String from, String to) {
            LocalTime s = LocalTime.parse(from), e = LocalTime.parse(to);
            if (!e.isAfter(s)) throw new ValidationException("Working hours cannot cross midnight: " + from + "-" + to);
            return new WorkingHours(s, Duration.between(s, e));
        }
    }

    enum SlaUnit { WORKING_HOURS, BUSINESS_DAYS }

    record Sla(long amount, SlaUnit unit) {
        Sla {
            if (amount <= 0) throw new ValidationException("SLA must be positive, got " + amount);
            Objects.requireNonNull(unit, "unit");
        }
        static Sla hours(long h) { return new Sla(h, SlaUnit.WORKING_HOURS); }
        static Sla days(long d) { return new Sla(d, SlaUnit.BUSINESS_DAYS); }

        /** A business day is one full working window: 3 days at 09:00-18:00 = 27 working hours. */
        Duration toWorkingTime(WorkingHours hours) {
            return unit == SlaUnit.WORKING_HOURS ? Duration.ofHours(amount) : hours.length().multipliedBy(amount);
        }

        @Override public String toString() { return amount + (unit == SlaUnit.WORKING_HOURS ? "h" : "d"); }
    }

    /** Which SLA each priority gets. Data, so a new priority or a changed number is config, not code. */
    record SlaPolicy(Map<Priority, Sla> byPriority) {
        SlaPolicy {
            for (Priority p : Priority.values())
                if (!byPriority.containsKey(p)) throw new ValidationException("No SLA for " + p);
            byPriority = Collections.unmodifiableMap(new EnumMap<>(byPriority));
        }
        Sla forPriority(Priority p) { return byPriority.get(p); }
    }

    static final class BusinessCalendar {
        private final ZoneId zone;
        private final Set<DayOfWeek> weekend;
        private final Set<LocalDate> holidays;
        private final WorkingHours hours;

        BusinessCalendar(ZoneId zone, Set<DayOfWeek> weekend, Set<LocalDate> holidays, WorkingHours hours) {
            this.zone = Objects.requireNonNull(zone, "zone");
            Objects.requireNonNull(weekend, "weekend");
            Objects.requireNonNull(holidays, "holidays");
            if (weekend.size() >= 7) throw new ValidationException("At least one working day per week is needed");
            this.weekend = weekend.isEmpty() ? EnumSet.noneOf(DayOfWeek.class) : EnumSet.copyOf(weekend);
            this.holidays = Set.copyOf(holidays);
            this.hours = Objects.requireNonNull(hours, "hours");
        }

        static BusinessCalendar satSun(ZoneId zone, Set<LocalDate> holidays, WorkingHours hours) {
            return new BusinessCalendar(zone, EnumSet.of(DayOfWeek.SATURDAY, DayOfWeek.SUNDAY), holidays, hours);
        }

        ZoneId zone() { return zone; }
        WorkingHours hours() { return hours; }

        boolean isBusinessDay(LocalDate d) {
            return !weekend.contains(d.getDayOfWeek()) && !holidays.contains(d);
        }

        private LocalDateTime opening(LocalDate d) { return d.atTime(hours.start()); }
        private LocalDateTime closing(LocalDate d) { return opening(d).plus(hours.length()); }

        /** Moves t to the next moment that is inside working time (t itself if it already is). */
        LocalDateTime align(LocalDateTime t) {
            LocalDate d = t.toLocalDate();
            while (true) {
                if (isBusinessDay(d)) {
                    if (t.isBefore(opening(d))) return opening(d);
                    if (t.isBefore(closing(d))) return t;
                }
                d = d.plusDays(1);
                t = d.atStartOfDay();
            }
        }

        /** Walks working windows day by day until the working time is used up. */
        Instant addWorkingTime(Instant start, Duration amount) {
            Objects.requireNonNull(start, "start");
            if (amount.isNegative()) throw new ValidationException("Working time cannot be negative");
            LocalDateTime cur = align(LocalDateTime.ofInstant(start, zone));
            Duration left = amount;
            while (true) {
                LocalDateTime close = closing(cur.toLocalDate());
                Duration available = Duration.between(cur, close);
                if (left.compareTo(available) <= 0) return cur.plus(left).atZone(zone).toInstant();
                left = left.minus(available);
                cur = align(close);
            }
        }

        /** Working time inside [from, to): what the SLA clock has "used" between two instants. */
        Duration workingTimeBetween(Instant from, Instant to) {
            LocalDateTime end = LocalDateTime.ofInstant(to, zone);
            LocalDateTime cur = align(LocalDateTime.ofInstant(from, zone));
            Duration total = Duration.ZERO;
            while (cur.isBefore(end)) {
                LocalDateTime close = closing(cur.toLocalDate());
                total = total.plus(Duration.between(cur, close.isBefore(end) ? close : end));
                cur = align(close);
            }
            return total;
        }
    }

    static final class InvalidTransitionException extends RuntimeException {
        InvalidTransitionException(String message) { super(message); }
    }

    record Team(String name, BusinessCalendar calendar) {}

    /** Level 4: the ticket now has state that changes, so it is a class, not a record. */
    static final class Ticket {
        final String id;
        final String title;
        final Priority priority;
        final Team team;
        final Instant createdAt;
        final Sla sla;
        final Duration budget;              // working time the SLA allows
        TicketState state = TicketState.OPEN;
        Duration usedBeforeRun = Duration.ZERO; // working time used in runs that ended with a hold
        Instant runningSince;               // start of the current run; null while on hold or resolved
        Instant dueAt;                      // null while on hold
        boolean breached;                   // sticky: set when a hold or resolve happens after dueAt
        Instant resolvedAt;

        Ticket(String id, String title, Priority priority, Team team, Instant createdAt, Sla sla, Duration budget, Instant dueAt) {
            this.id = id; this.title = title; this.priority = priority; this.team = team;
            this.createdAt = createdAt; this.sla = sla; this.budget = budget;
            this.runningSince = createdAt; this.dueAt = dueAt;
        }
    }

    static final class SlaTracker {
        private static final int AT_RISK_PERCENT = 80;

        private final Clock clock;
        private final SlaPolicy policy;
        private final Map<String, Team> teams = new ConcurrentHashMap<>();
        private final Map<String, Ticket> tickets = new ConcurrentHashMap<>();
        private final AtomicLong seq = new AtomicLong();

        SlaTracker(Clock clock, SlaPolicy policy, List<Team> teams) {
            this.clock = Objects.requireNonNull(clock, "clock");
            this.policy = Objects.requireNonNull(policy, "policy");
            for (Team t : teams) this.teams.put(t.name(), t);
        }

        Ticket open(String title, Priority priority, String teamName) {
            if (title == null || title.isBlank()) throw new ValidationException("Title is required");
            Objects.requireNonNull(priority, "priority");
            Team team = teams.get(teamName);
            if (team == null) throw new ValidationException("Unknown team " + teamName);
            Sla sla = policy.forPriority(priority);
            BusinessCalendar cal = team.calendar();
            Duration budget = sla.toWorkingTime(cal.hours());
            Instant now = clock.instant();
            Ticket t = new Ticket("T-" + seq.incrementAndGet(), title, priority, team, now, sla, budget,
                    cal.addWorkingTime(now, budget));
            tickets.put(t.id, t);
            return t;
        }

        void hold(String id) {
            Ticket t = get(id);
            synchronized (t) {
                Instant now = clock.instant();
                move(t, TicketState.ON_HOLD);
                closeRun(t, now);
                t.dueAt = null;
            }
        }

        void resume(String id) {
            Ticket t = get(id);
            synchronized (t) {
                Instant now = clock.instant();
                move(t, TicketState.OPEN);
                Duration left = t.budget.minus(t.usedBeforeRun);
                if (left.isNegative()) left = Duration.ZERO;
                t.runningSince = now;
                t.dueAt = t.team.calendar().addWorkingTime(now, left);
            }
        }

        void resolve(String id) {
            Ticket t = get(id);
            synchronized (t) {
                Instant now = clock.instant();
                boolean wasRunning = t.state == TicketState.OPEN;
                move(t, TicketState.RESOLVED);
                if (wasRunning) closeRun(t, now);
                t.resolvedAt = now;
            }
        }

        SlaStatus statusOf(String id) {
            Ticket t = get(id);
            synchronized (t) {
                Instant now = clock.instant();
                if (t.breached) return SlaStatus.BREACHED;
                return switch (t.state) {
                    case RESOLVED -> SlaStatus.MET;
                    case ON_HOLD -> SlaStatus.PAUSED;
                    case OPEN -> {
                        if (now.isAfter(t.dueAt)) yield SlaStatus.BREACHED;
                        yield usedPercent(t, now) >= AT_RISK_PERCENT ? SlaStatus.AT_RISK : SlaStatus.ACTIVE;
                    }
                };
            }
        }

        /** Share of the SLA used so far, in whole percent. */
        long usedPercent(String id) {
            Ticket t = get(id);
            synchronized (t) { return usedPercent(t, clock.instant()); }
        }

        /** Open tickets, not yet breached, whose deadline falls within the next window (wall-clock). */
        List<Ticket> breachingWithin(Duration window) {
            Instant now = clock.instant();
            Instant limit = now.plus(window);
            List<Ticket> out = new ArrayList<>();
            for (Ticket t : tickets.values()) {
                synchronized (t) {
                    if (t.state == TicketState.OPEN && !t.breached && t.dueAt.isAfter(now) && !t.dueAt.isAfter(limit)) out.add(t);
                }
            }
            out.sort(Comparator.comparing((Ticket t) -> t.dueAt).thenComparing(t -> t.id));
            return out;
        }

        Ticket get(String id) {
            Ticket t = tickets.get(id);
            if (t == null) throw new NoSuchElementException("No ticket " + id);
            return t;
        }

        private void move(Ticket t, TicketState next) {
            if (!t.state.canMoveTo(next)) throw new InvalidTransitionException(t.id + ": " + t.state + " -> " + next + " is not allowed");
            t.state = next;
        }

        /** Ends the current run: adds its working time and records a breach if the run went past dueAt. */
        private void closeRun(Ticket t, Instant now) {
            if (now.isAfter(t.dueAt)) t.breached = true;
            t.usedBeforeRun = t.usedBeforeRun.plus(t.team.calendar().workingTimeBetween(t.runningSince, now));
            t.runningSince = null;
        }

        private long usedPercent(Ticket t, Instant now) {
            Duration used = t.usedBeforeRun;
            if (t.runningSince != null) used = used.plus(t.team.calendar().workingTimeBetween(t.runningSince, now));
            return used.toSeconds() * 100 / t.budget.toSeconds();
        }
    }

    static final class MutableClock extends Clock {
        private Instant now;
        private final ZoneId zone;

        MutableClock(Instant start, ZoneId zone) { this.now = start; this.zone = zone; }

        void set(Instant t) { now = t; }

        @Override public ZoneId getZone() { return zone; }
        @Override public Clock withZone(ZoneId z) { return new MutableClock(now, z); }
        @Override public Instant instant() { return now; }
    }

    static final ZoneId IST = ZoneId.of("Asia/Kolkata");
    static final DateTimeFormatter FMT = DateTimeFormatter.ofPattern("EEE dd MMM HH:mm", Locale.ENGLISH);

    static MutableClock clock;
    static SlaTracker tracker;

    static Instant at(String localDateTime) { return LocalDateTime.parse(localDateTime).atZone(IST).toInstant(); }
    static String show(Instant t) { return t == null ? "-" : FMT.format(t.atZone(IST)); }

    static void now(String localDateTime) {
        clock.set(at(localDateTime));
        System.out.println("-- " + show(clock.instant()));
    }

    static void status(Ticket t) {
        System.out.printf("   %s %-26s %-8s %-9s used %3d%%  due %s%n", t.id, t.title, t.state,
                tracker.statusOf(t.id), tracker.usedPercent(t.id), show(t.dueAt));
    }

    public static void main(String[] args) {
        clock = new MutableClock(at("2026-12-14T09:00"), IST);
        Team payments = new Team("payments", BusinessCalendar.satSun(IST, Set.of(LocalDate.of(2026, 12, 25)), WorkingHours.of("09:00", "18:00")));
        SlaPolicy policy = new SlaPolicy(Map.of(
                Priority.P1, Sla.hours(4), Priority.P2, Sla.hours(8),
                Priority.P3, Sla.days(3), Priority.P4, Sla.days(5)));
        tracker = new SlaTracker(clock, policy, List.of(payments));

        now("2026-12-14T09:00");
        Ticket refund = tracker.open("Refund failures", Priority.P2, "payments");
        Ticket checkout = tracker.open("Checkout 502s", Priority.P1, "payments");
        status(refund);
        status(checkout);

        now("2026-12-14T10:00");
        tracker.hold(refund.id);              // waiting on the bank: the SLA clock stops
        status(refund);

        now("2026-12-14T12:00");
        status(checkout);
        now("2026-12-14T12:15");
        status(checkout);                     // 3h15m of 4h used: past 80%
        now("2026-12-14T12:30");
        tracker.resolve(checkout.id);
        status(checkout);

        now("2026-12-15T09:00");
        Ticket callback = tracker.open("Bank callback lost", Priority.P1, "payments");
        now("2026-12-15T10:00");
        tracker.resume(refund.id);            // 1h used yesterday, 7h left from now
        Ticket fraud = tracker.open("Fraud rule false positives", Priority.P1, "payments");
        status(refund);
        status(fraud);

        now("2026-12-15T13:30");
        status(callback);
        System.out.println("   breaching within 4h: " + tracker.breachingWithin(Duration.ofHours(4)).stream().map(t -> t.id).toList());
        System.out.println("   breaching within 1h: " + tracker.breachingWithin(Duration.ofHours(1)).stream().map(t -> t.id).toList());

        now("2026-12-15T14:00");
        tracker.hold(callback.id);            // put on hold after the deadline: stays BREACHED
        status(callback);

        now("2026-12-15T15:00");
        tracker.resolve(fraud.id);            // resolved one hour late
        status(fraud);
        status(refund);
        now("2026-12-15T15:30");
        status(refund);
        now("2026-12-15T16:45");
        tracker.resolve(refund.id);
        status(refund);

        System.out.println("== Invalid transitions ==");
        for (Runnable r : List.<Runnable>of(
                () -> tracker.resume(checkout.id),
                () -> tracker.hold(callback.id),
                () -> tracker.resolve("T-42"))) {
            try { r.run(); } catch (RuntimeException ex) { System.out.println(ex.getClass().getSimpleName() + " - " + ex.getMessage()); }
        }
    }
}
```

```output
-- Mon 14 Dec 09:00
   T-1 Refund failures            OPEN     ACTIVE    used   0%  due Mon 14 Dec 17:00
   T-2 Checkout 502s              OPEN     ACTIVE    used   0%  due Mon 14 Dec 13:00
-- Mon 14 Dec 10:00
   T-1 Refund failures            ON_HOLD  PAUSED    used  12%  due -
-- Mon 14 Dec 12:00
   T-2 Checkout 502s              OPEN     ACTIVE    used  75%  due Mon 14 Dec 13:00
-- Mon 14 Dec 12:15
   T-2 Checkout 502s              OPEN     AT_RISK   used  81%  due Mon 14 Dec 13:00
-- Mon 14 Dec 12:30
   T-2 Checkout 502s              RESOLVED MET       used  87%  due Mon 14 Dec 13:00
-- Tue 15 Dec 09:00
-- Tue 15 Dec 10:00
   T-1 Refund failures            OPEN     ACTIVE    used  12%  due Tue 15 Dec 17:00
   T-4 Fraud rule false positives OPEN     ACTIVE    used   0%  due Tue 15 Dec 14:00
-- Tue 15 Dec 13:30
   T-3 Bank callback lost         OPEN     BREACHED  used 112%  due Tue 15 Dec 13:00
   breaching within 4h: [T-4, T-1]
   breaching within 1h: [T-4]
-- Tue 15 Dec 14:00
   T-3 Bank callback lost         ON_HOLD  BREACHED  used 125%  due -
-- Tue 15 Dec 15:00
   T-4 Fraud rule false positives RESOLVED BREACHED  used 125%  due Tue 15 Dec 14:00
   T-1 Refund failures            OPEN     ACTIVE    used  75%  due Tue 15 Dec 17:00
-- Tue 15 Dec 15:30
   T-1 Refund failures            OPEN     AT_RISK   used  81%  due Tue 15 Dec 17:00
-- Tue 15 Dec 16:45
   T-1 Refund failures            RESOLVED MET       used  96%  due Tue 15 Dec 17:00
== Invalid transitions ==
InvalidTransitionException - T-2: RESOLVED -> OPEN is not allowed
InvalidTransitionException - T-3: ON_HOLD -> ON_HOLD is not allowed
NoSuchElementException - No ticket T-42
```

### Walkthrough

- T-1 (P2, 8h) Monday 09:00 khula, 10:00 pe hold: 1h used = 12%. Monday ke baaki 8 ghante SLA mein nahi gine gaye.
- T-2 (P1, 4h): 12:00 pe 3h = 75% ACTIVE, 12:15 pe 3h15m = 81% AT_RISK, 12:30 pe resolve, deadline 13:00 se pehle, MET.
- Tuesday 10:00 T-1 resume: 7h baaki, toh Tuesday 17:00.
- 13:30 pe T-3 (deadline 13:00) BREACHED hai, isliye "breaching soon" list mein nahi aata; list mein T-4 (14:00) aur T-1 (17:00) hain. 1 ghante ki window mein sirf T-4.
- T-3 ko 14:00 pe hold kiya: deadline ke baad, toh BREACHED hi rehta hai.
- T-4 15:00 pe resolve hua, deadline 14:00 thi: resolved par BREACHED.
- T-1 15:30 pe 6.5h/8h = 81% AT_RISK, 16:45 pe resolve: MET.

## Optimisation follow-up: O(1) business days

::: interview
"Tumhara loop din-ba-din chalta hai. SLA 200 business days ka ho, ya ek din mein ek lakh tickets compute hon toh?"
:::

Sat–Sun weekend aur holidays nahi, tab: 5 business days = hamesha 7 calendar days. Toh `n / 5` poore hafte (`× 7`) seedhe jodo. Baaki `n % 5` din mein zyada se zyada ek weekend aata hai: start weekday (Mon = 0 … Fri = 4) + remainder >= 5 ho toh 2 din aur jodo. O(1).

Holidays ke saath: weekday holidays ek sorted `TreeSet` mein rakho. Fast jump ke baad gino ki `(start, end]` mein kitne holidays aaye (`subSet(...).size()`), utne business days aur aage badho, aur naye range mein phir gino, jab tak 0 na ho jaaye. Har round O(log H) + range ka size hai; holidays kam hain, toh practically O(1). Demo isko 18,178 cases pe loop wale jawab se match karta hai. Interview mein bhi yahi karo: fast version ko slow, saaf version ke against check karo.

```java run
import java.time.*;
import java.util.*;

public class Main {

    static boolean isWeekend(LocalDate d) {
        return d.getDayOfWeek() == DayOfWeek.SATURDAY || d.getDayOfWeek() == DayOfWeek.SUNDAY;
    }

    /** Reference answer: one day at a time. O(n + holidays). start must be a business day. */
    static LocalDate addLoop(LocalDate start, int n, Set<LocalDate> holidays) {
        LocalDate d = start;
        while (n > 0) {
            d = d.plusDays(1);
            if (!isWeekend(d) && !holidays.contains(d)) n--;
        }
        return d;
    }

    /** O(1) for a Sat-Sun weekend: full weeks are 7 calendar days, the remainder may cross one weekend. */
    static LocalDate addFast(LocalDate start, int n) {
        int dow = start.getDayOfWeek().getValue() - 1;  // Mon = 0 ... Fri = 4
        int weeks = n / 5, rem = n % 5;
        int weekendJump = dow + rem >= 5 ? 2 : 0;
        return start.plusDays(weeks * 7L + rem + weekendJump);
    }

    /** Holidays on weekdays, kept sorted: count the ones we jumped over and add them again. */
    static LocalDate addFast(LocalDate start, int n, NavigableSet<LocalDate> weekdayHolidays) {
        LocalDate end = addFast(start, n);
        int skipped = weekdayHolidays.subSet(start, false, end, true).size();
        while (skipped > 0) {
            LocalDate next = addFast(end, skipped);
            skipped = weekdayHolidays.subSet(end, false, next, true).size();
            end = next;
        }
        return end;
    }

    public static void main(String[] args) {
        NavigableSet<LocalDate> holidays = new TreeSet<>();
        for (String s : List.of("2026-12-24", "2026-12-25", "2027-01-01", "2027-01-26", "2027-03-22", "2027-08-15", "2027-10-29"))
            if (!isWeekend(LocalDate.parse(s))) holidays.add(LocalDate.parse(s));

        LocalDate wed = LocalDate.of(2026, 12, 23);
        System.out.println("Wed 23 Dec + 1  = " + addFast(wed, 1, holidays) + " " + addFast(wed, 1, holidays).getDayOfWeek());
        System.out.println("Wed 23 Dec + 3  = " + addFast(wed, 3, holidays) + " " + addFast(wed, 3, holidays).getDayOfWeek());
        System.out.println("Fri 11 Dec + 1  = " + addFast(LocalDate.of(2026, 12, 11), 1));
        System.out.println("Fri 11 Dec + 10 = " + addFast(LocalDate.of(2026, 12, 11), 10));

        int cases = 0, mismatches = 0;
        for (LocalDate d = LocalDate.of(2026, 11, 1); d.isBefore(LocalDate.of(2027, 12, 31)); d = d.plusDays(1)) {
            if (isWeekend(d) || holidays.contains(d)) continue;
            for (int n = 0; n <= 60; n++) {
                cases++;
                if (!addLoop(d, n, holidays).equals(addFast(d, n, holidays))) mismatches++;
            }
        }
        System.out.println("checked " + cases + " cases against the loop, mismatches: " + mismatches);
    }
}
```

```output
Wed 23 Dec + 1  = 2026-12-28 MONDAY
Wed 23 Dec + 3  = 2026-12-30 WEDNESDAY
Fri 11 Dec + 1  = 2026-12-14
Fri 11 Dec + 10 = 2026-12-25
checked 18178 cases against the loop, mismatches: 0
```

Working hours ke saath bhi same trick: `left` mein jitne **poore** working days hain (`left / dayLength`), unhe business-day jump se ek baar mein le lo, aur sirf pehle aur aakhri din ka partial hisaab loop se karo.

::: note
`TreeSet.subSet(...).size()` ek view ka size ginta hai, jo range mein elements ki ginti ke barabar time leta hai. Holidays saal mein 10–20 hain, toh koi farak nahi. Lakhon "skip days" hon toh sorted array + binary search (do `lowerBound` ka farak) se O(log H) count lo.
:::

## What the interviewer grades

| Kya dekhte hain | Strong signal | Weak signal |
|---|---|---|
| Clarifying | "1 day" ka matlab, weekend start, deadline boundary, zone pooche | Seedha code, "Saturday ka ticket?" pe atak gaye |
| Correctness | Weekend/holiday start aligned, boundary pe sahi status | Naive loop, `Duration.ofDays` |
| Seams | Calendar object, injected `Clock`, policy as data | Static `DateUtil`, `LocalDateTime.now()` andar |
| Absorbing change | Level 2–3 mein tracker ki API wahi rahi | Har level pe tracker ka rewrite, `if (team == "london")` |
| Modelling | `TicketState` aur `SlaStatus` alag, `Instant` store | Status `String`, ek enum mein sab |
| Edge cases | Negative SLA, all-weekend calendar, hold after breach, resolve from hold | Sirf happy path |
| Demo | Har level ka `main` chalta hai, edge cases print | "Ye likha hai par run nahi kiya" |
| Communication | Har level pe "kya badla, kyun badla" bolte rahe | Chup-chaap 15 minute typing |

## Common mistakes

- Weekend ya holiday pe khula ticket align na karna: Saturday ke ticket ko Friday wale jitna deadline milna.
- Domain code mein `LocalDateTime.now()` / `Instant.now()`: test aur demo deterministic nahi rehte, aur "Monday 15:01 pe kya dikhega" dikha nahi sakte.
- `LocalDateTime` store karna, `Instant` nahi: London aur Bangalore ki teams ke deadlines compare hi nahi ho paate.
- Business days ke liye `plusDays(n)` / `Duration.ofDays(n)`.
- Business-day maths ek `static` utility mein, jisme holidays hard-coded: Level 2 aate hi sab badalna padta hai.
- Saato din weekend wale calendar pe infinite loop.
- Status store karna aur update karna bhool jaana. Read pe compute karo, ya store karo toh ek scheduled job se refresh karo (scale section).
- Hold pe deadline ko "jitna time hold raha, utna aage" karna, wall-clock se. Hold Friday 17:00 se Monday 10:00 tha, toh working time sirf 2 ghante ruka, 65 nahi. `workingTimeBetween` se gino.
- Hold ko breach "reset" karne dena: deadline ke baad hold bhi BREACHED hi rehta hai.
- Percent `double` mein aur `== 0.8` se compare.

## Scale follow-up: millions of tickets

::: interview
"Ab 50 lakh open tickets hain, aur breach hone pe on-call ko alert jaana chahiye. Kya badlega?"
:::

1. **`dueAt` store karo aur index karo.** Create aur resume pe `dueAt` compute karke DB mein likho (hold pe null). Index `(state, due_at)` pe ([sql-12](#/topic/sql-12)). Ab "agle 2 ghante mein breach" ek range query hai: `WHERE state = 'OPEN' AND due_at BETWEEN now AND now + 2h`, poori table scan nahi.
2. **Status read pe compute ya store?** List screen ke liye read pe compute sasta hai: `now > due_at` ek comparison hai, aur hamesha fresh rehta hai. Par "BREACHED tickets ka count" jaisi reporting ya alert ke liye ek stored `breached_at` chahiye. Isliye dono: status read pe, aur breach ek **event** jo ek baar record hota hai.
3. **Scheduled job breach flag karta hai.** Har minute ek job `due_at < now AND breached_at IS NULL` wale tickets uthata hai, `breached_at` set karta hai, aur notification event bhejta hai. Multiple instances ho toh lease/`SKIP LOCKED` se claim, aur update conditional ho (`WHERE breached_at IS NULL`) taaki alert do baar na jaaye. Ye [Distributed Job Scheduler](#/topic/hld-d17) aur [Notification System](#/topic/hld-d07) wale designs hain; idempotency [hld-17](#/topic/hld-17) mein.
4. **AT_RISK ke liye doosra timestamp**: create/resume pe `at_risk_at` (80% wala moment) bhi compute karke store karo; wahi job usse bhi alert bhejta hai. Hold pe dono null.
5. **Calendar config ka source**: holidays aur working hours DB/config mein, team-wise, cache ke saath. Holiday list badle toh open tickets ke `dueAt` recompute karne ka ek backfill job chahiye. Ye trade-off interview mein khud bolo.
6. **Event-driven alternative**: har ticket ke liye `dueAt` pe ek delayed message (delay queue) schedule karo; resume/hold pe purana cancel ya version check. Polling simple hai, delay queue zyada precise. Queues ke liye [hld-18](#/topic/hld-18).

## Quick recap

- Pehle poocho: "1 business day" ka matlab, weekend start rule, deadline boundary, time zone.
- Weekend/holiday start ko next working moment pe align karo, phir jodo. Naive loop Saturday ke ticket ko kam time deta hai.
- `BusinessCalendar` ek object hai (zone, weekend, holidays, working hours) jo inject hota hai; `Clock` bhi inject hota hai.
- Level 3 ka trick: business day = ek working window ka time. Ek hi `addWorkingTime` sab karta hai, aur `ALL_DAY` calendar Level 1 ka behaviour wapas deta hai.
- `Instant` store karo, maths team ke zone ki wall clock mein karo.
- Level 4: `TicketState` aur `SlaStatus` alag. Hold pe used working time jodo, resume pe `dueAt = now + (budget - used)`. Breach sticky hai. AT_RISK = 80% used.
- Optimisation: 5 business days = 7 calendar days; holidays sorted set se gino aur aage badho.
- Scale: `dueAt` store + index, scheduled job breach ko ek baar flag karke alert bhejta hai.

::: card
@q Saturday 10:00 ko khule ticket pe "1 business day" ka SLA. Naive loop kya deta hai aur sahi jawab kya hai?
@a Naive loop Sunday skip karke Monday 10:00 deta hai, yaani Friday 10:00 wale ticket jitna deadline, aur weekend ticket ko sirf 10 business hours milte hain. Sahi: start ko pehle next business day ke 00:00 (Monday 00:00) pe align karo, phir +1 = Tuesday 00:00, yaani poora Monday.
:::

::: card
@q `BusinessCalendar` static utility kyun nahi hona chahiye?
@a Kyunki uske rules data hain: zone, weekend days, holidays, working hours, aur team ke hisaab se badalte hain. Object ko constructor mein inject karo toh Level 2–3 sirf naya calendar object hai, tracker ka code nahi badalta, aur tests mein koi bhi calendar pass kar sakte ho.
:::

::: card
@q Domain code mein `Instant.now()` ki jagah injected `Clock` kyun?
@a Time ek hidden input hai. `Clock` inject karo toh demo aur tests mein fixed ya movable clock pass karke "Monday 15:00 pe ACTIVE, 15:01 pe BREACHED" deterministic dikha sakte ho. `now()` andar ho toh har run alag output deta hai.
:::

::: card
@q Ticket ka time `Instant` mein store karein ya `LocalDateTime` mein?
@a `Instant` mein: wo ek absolute moment hai, alag zones ki teams ke deadlines compare ho sakte hain. Business-time ka maths team ke `ZoneId` mein `LocalDateTime` (wall clock) pe karo aur result wapas `Instant` mein convert karo.
:::

::: card
@q Working hours wale SLA mein "3 business days" ko kaise handle kiya?
@a Business day ko ek working window ke time mein convert kiya: 09:00–18:00 pe 1 day = 9h, toh 3 days = 27 working hours. Phir ek hi `addWorkingTime` algorithm hours aur days dono handle karta hai.
:::

::: card
@q `addWorkingTime` ka algorithm ek line mein?
@a Start ko next working moment pe align karo; har din `available = close - cur`; `left <= available` ho toh `cur + left` return, warna `left -= available` aur agle business day ki opening pe jao.
:::

::: card
@q `TicketState` aur `SlaStatus` alag enums kyun?
@a Ek batata hai ticket workflow mein kahan hai (OPEN/ON_HOLD/RESOLVED), doosra SLA ki nazar se kaisa hai (ACTIVE/AT_RISK/BREACHED/PAUSED/MET). Ek enum mein milao toh "resolved par late" ya "hold par pehle hi breach" jaise combinations represent nahi hote.
:::

::: card
@q Hold aur resume pe SLA ka hisaab kaise rakha?
@a Har run ka working time `usedBeforeRun` mein jodo (hold ya resolve pe). Hold pe `dueAt = null`. Resume pe `left = budget - used` aur `dueAt = addWorkingTime(now, left)`. Wall-clock hold duration se deadline mat badhao.
:::

::: card
@q Deadline ke baad ticket hold kiya. Status?
@a BREACHED, aur sticky. Hold/resolve ke time `now > dueAt` ho toh `breached = true` set hota hai; baad ka koi hold breach ko reset nahi karta.
:::

::: card
@q Business-day addition O(1) kaise?
@a Sat–Sun weekend pe 5 business days = 7 calendar days, toh `n / 5` hafte seedhe jodo. Remainder mein start weekday + remainder >= 5 ho toh 2 din aur. Holidays ke liye sorted set mein `(start, end]` ke holidays gino aur utne din aur badho, jab tak naye range mein 0 na ho.
:::

::: card
@q Millions of tickets pe breach alert kaise bhejoge?
@a Create/resume pe `dueAt` store karo, `(state, due_at)` pe index. Scheduled job har minute `due_at < now AND breached_at IS NULL` uthata hai, conditional update se `breached_at` set karta hai (taaki ek hi baar ho) aur notification event bhejta hai. Status list screen pe read pe compute.
:::

::: quiz
@q Friday 15:00 ka ticket, SLA 1 business day, Sat–Sun weekend, koi working hours nahi. Deadline?
@options
- Saturday 15:00
- Monday 00:00
- Monday 15:00
- Tuesday 00:00
@answer 3
@explain Friday ek business day hai, toh align ki zaroorat nahi. Agla business day Monday hai, same time: Monday 15:00. Tuesday 00:00 Saturday wale ticket ka jawab hai.
:::

::: quiz
@q Deadline Monday 15:00 hai. Monday 15:00:00 pe status kya dikhna chahiye (hamari assumption ke saath)?
@options
- ACTIVE, kyunki breach sirf `now.isAfter(dueAt)` pe hai
- BREACHED, kyunki deadline aa gayi
- AT_RISK
- Undefined, dono theek hain
@answer 1
@explain Clarifying mein humne tay kiya: deadline tak on time, uske baad breach. Code mein `isAfter`, demo mein exact moment ka case. Jo bhi choose karo, bolo aur test karo.
:::

::: quiz
@q Calendar ke saato din weekend set kar diye. Bina validation ke `addBusinessDays` ka kya hoga?
@options
- Exception
- Same date wapas
- Infinite loop, kyunki koi business day milega hi nahi
- 7 din baad ka date
@answer 3
@explain `while (left > 0)` ya align loop kabhi business day nahi paata. Isliye constructor mein `weekend.size() >= 7` reject kiya. Loop termination wale edge cases interviewer zaroor dekhta hai.
:::

::: quiz
@q 09:00–18:00 calendar, P1 = 4 working hours, ticket Friday 16:00 khula. Deadline?
@options
- Friday 20:00
- Monday 09:00
- Monday 11:00
- Monday 13:00
@answer 3
@explain Friday 16–18 = 2h, baaki 2h Monday 09:00 se: Monday 11:00.
:::

::: quiz
@q P2 = 8h ticket Monday 09:00 khula, 10:00 pe hold, Tuesday 10:00 pe resume (09:00–18:00 calendar). Naya deadline?
@options
- Tuesday 17:00
- Tuesday 18:00
- Monday 17:00
- Wednesday 10:00
@answer 1
@explain Hold se pehle 1h use hua, 7h baaki. Resume Tuesday 10:00, +7 working hours = Tuesday 17:00. Monday ka baaki time hold mein tha, isliye gina nahi gaya.
:::

::: quiz
@q Breach alerts ke liye sabse scalable approach?
@options
- Har request pe saare tickets load karke status compute karo
- `dueAt` store + index, aur ek scheduled job jo due tickets ko conditional update se ek baar flag karke alert bhejta hai
- Har ticket ke liye ek `Thread.sleep(dueAt - now)` wala thread
- Status ko har minute har ticket ke liye recompute karke save karo
@answer 2
@explain Index pe range query sirf due tickets uthati hai, aur conditional update (`breached_at IS NULL`) duplicate alerts rokta hai. Thread-per-ticket aur full recompute dono scale nahi karte.
:::

::: quiz
@q Ticket deadline 13:00 thi, 14:00 pe hold kiya, Wednesday ko resolve kiya. Final SLA status?
@options
- MET, kyunki resolve ho gaya
- PAUSED
- BREACHED, kyunki hold deadline ke baad hua aur breach sticky hai
- ACTIVE
@answer 3
@explain Hold ke time `now > dueAt` tha, isliye `breached = true`. Resolve se MET sirf tab milta jab breach pehle se na ho.
:::
