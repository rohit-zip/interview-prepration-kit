# Live feature: Leave & Attendance

Har company ke HR tool mein leave aur attendance hota hai, isliye interviewer ko ye problem samjhana nahi padta, aur tumhe domain seekhne mein time nahi lagta. Pehli nazar mein CRUD lagta hai: "employee leave apply karega, manager approve karega". Par har level pe ek trap hai: date range inclusive hai ya nahi, weekend aur holiday gine ya nahi, 1.5 din ko `double` mein rakhna, December se January tak ki leave kis saal ke balance se kategi, do parallel requests ek hi balance kaise kha jaati hain, aur half-day ka overlap. Round kaise chalta hai, wo [mc-03](#/topic/mc-03) mein hai; `java.time`, `Clock`, enums aur exceptions [mc-02](#/topic/mc-02) mein. Working days ka calendar wahi idea hai jo [mc-f01](#/topic/mc-f01) ke `BusinessCalendar` mein tha, isliye yahan dobara nahi padhayenge, seedha use karenge.

## Problem

::: interview
"Hamare HR app mein employees leave apply karte hain. Ek `LeaveService` bana do: employee ek date range ke liye leave apply kare, leave mein sirf working days gine jaayein, aur ek hi employee ki do leaves overlap nahi honi chahiye."
:::

Bas itna. "Date range" mein end date shamil hai ya nahi, "working day" kaun decide karega, overlap ka matlab kya hai (same date? same working day?), aur sirf weekend wali range ka kya karna hai, ye sab tumhe poochna hai. Interviewer ka plan: Level 1 15 minute mein chalta hua dikhao, phir balances, approvals aur attendance ek-ek karke aayenge.

Ek 60 minute ke round ka rough budget:

| Minute | Kya karna hai |
|---|---|
| 0–5 | Clarifying questions, assumptions bol ke likh do |
| 5–17 | Level 1: `WorkCalendar` + `apply` + overlap + demo `main` |
| 17–30 | Level 2: leave types, balances, accrual, `Days` type, saal ke paar wali leave |
| 30–43 | Level 3: approvals, reservation, cancel rule, per-employee lock |
| 43–56 | Level 4: half-days, attendance punches, day-status report |
| 56–60 | Year-end carry forward aur scale pe baat |

45 minute ho toh Level 3 tak chalta hua code achha result hai; Level 4 ke rules (half-day overlap, PRESENT ke liye kitne ghante) baat-cheet mein bol do.

## Clarifying questions

Pehle 3–5 minute sawaal. Jahan interviewer bole "tum decide karo", wahan assumption bolo aur `main` ke upar comment mein likh do.

| Sawaal | Hum kya assume kar rahe hain |
|---|---|
| Date range inclusive hai? | Haan, `from` aur `to` dono shamil. "Mon to Fri" = 5 din. Code mein exclusive end chahiye toh `to.plusDays(1)`. |
| Weekend aur holidays leave mein ginenge? | Nahi. Sirf working days charge honge. Kaun sa din working hai, ye ek injected `WorkCalendar` batata hai. |
| Range mein ek bhi working day na ho (sirf Sat–Sun, ya sirf holiday)? | Reject. 0 din ki leave ka koi matlab nahi, aur aisi entry baad mein reports ganda karti hai. |
| Overlap ka matlab? | Same employee ki do leaves ek **working day** share karein toh clash. Sirf weekend share ho (Wed–Sun ke baad Sat–Tue) toh clash nahi. |
| Backdated leave? | Allowed. Sick leave aksar baad mein apply hoti hai. |
| "Aaj" kaun sa din hai, kis zone mein? | Injected `Clock` se, company zone (IST) mein. Leave ki dates `LocalDate` hain; punches (Level 4) `Instant`. |
| Kitne employees, concurrency? | In-memory, `ConcurrentHashMap`. Ek employee ke operations ek lock ke peeche. Scale ki baat end mein. |
| Half-day leave? | Abhi nahi. Par din ko aage chal ke half-day units mein ginna padega, isliye count ko `int` "days" se jodna mat. |

::: tip
Pehla sawaal ("inclusive hai?") sabse sasta aur sabse zaroori hai. Is problem ke aadhe bugs off-by-one hain: `ChronoUnit.DAYS.between(from, to)` end ko exclude karta hai. Jo bhi decide karo, demo mein ek single-day leave (`from == to`) zaroor chalao: wo 1 din honi chahiye, 0 nahi.
:::

## Level 1: date range, working days, overlap

::: interview
"Employee `from` se `to` tak leave lagata hai. Weekends aur holidays count nahi honge. Agar range mein koi working day hi nahi, ya employee ki pehle se us din leave hai, toh reject karo."
:::

### Design

- **`WorkCalendar`** ek object hai (zone, weekend days, holidays), service ko constructor mein milta hai. Ye [mc-f01](#/topic/mc-f01) ka `BusinessCalendar` hi hai, bas working hours ke bina: leave poore dinon ki hoti hai. `workingDays(from, to)` range ke working days list mein deta hai, dono ends shamil (`datesUntil(to.plusDays(1))`). Static `DateUtil` nahi, kyunki holidays data hain aur Level 2 ke baad company ke hisaab se badlenge.
- **`LeaveRequest`** ek `record` hai: id, employee, range, kitne din, aur `appliedAt` (`Instant`). Din apply ke time gine aur store kiye. Baad mein holiday list badle toh purani leave ka hisaab apne aap nahi badalta (scale section mein iska trade-off).
- **`LeaveService`** ko `Clock` aur calendar inject hote hain. Employee-wise `List` ek `ConcurrentHashMap` mein.
- **Overlap** = dono ranges ka intersection `[max(from), min(to)]` nikalo, aur dekho usme koi working day hai ya nahi. Clash mile toh message mein pehla shared din batao, interviewer ko debug karna aasaan lagta hai.
- **Per-employee lock abhi se.** "Overlap check karo, phir add karo" check-then-act hai. Do threads ek saath same employee ki leave daalein toh dono check pass kar sakte hain. Isliye us employee ki list pe `synchronized`. Doosre employees block nahi hote.

### Counting trap

Fri 18 Dec se Mon 21 Dec ki leave. Teen tarah se gino:

- `ChronoUnit.DAYS.between(from, to)` = 3. End exclude hai, aur Saturday–Sunday gine gaye.
- `between + 1` = 4. Off-by-one theek hua, par weekend abhi bhi gina.
- Calendar ke working days = 2 (Friday, Monday). Yahi sahi hai.

Interview mein pehla jawab bahut log likhte hain, kyunki wo ek line ka hai. Demo mein teeno print karo, interviewer ko dikhta hai ki tumne trap pehchana.

```java run
import java.time.*;
import java.time.format.DateTimeFormatter;
import java.time.temporal.ChronoUnit;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicLong;

public class Main {

    static final class ValidationException extends RuntimeException { ValidationException(String message) { super(message); } }
    static final class OverlapException extends RuntimeException { OverlapException(String message) { super(message); } }

    /** Which dates are working days. Same idea as BusinessCalendar in mc-f01: an object that is passed in. */
    static final class WorkCalendar {
        private final ZoneId zone;
        private final Set<DayOfWeek> weekend;
        private final Set<LocalDate> holidays;

        WorkCalendar(ZoneId zone, Set<DayOfWeek> weekend, Set<LocalDate> holidays) {
            this.zone = Objects.requireNonNull(zone, "zone");
            if (weekend.size() >= 7) throw new ValidationException("At least one working day per week is needed");
            this.weekend = weekend.isEmpty() ? EnumSet.noneOf(DayOfWeek.class) : EnumSet.copyOf(weekend);
            this.holidays = Set.copyOf(holidays);
        }

        ZoneId zone() { return zone; }

        boolean isWorkingDay(LocalDate d) {
            return !weekend.contains(d.getDayOfWeek()) && !holidays.contains(d);
        }

        /** Working days in [from, to]: both ends included. */
        List<LocalDate> workingDays(LocalDate from, LocalDate to) {
            if (to.isBefore(from)) return List.of();
            return from.datesUntil(to.plusDays(1)).filter(this::isWorkingDay).toList();
        }
    }

    record LeaveRequest(String id, String employeeId, LocalDate from, LocalDate to, int days, Instant appliedAt) {}

    static final class LeaveService {
        private final Clock clock;
        private final WorkCalendar calendar;
        private final Map<String, List<LeaveRequest>> byEmployee = new ConcurrentHashMap<>();
        private final AtomicLong seq = new AtomicLong();

        LeaveService(Clock clock, WorkCalendar calendar) {
            this.clock = Objects.requireNonNull(clock, "clock");
            this.calendar = Objects.requireNonNull(calendar, "calendar");
        }

        LeaveRequest apply(String employeeId, LocalDate from, LocalDate to) {
            if (employeeId == null || employeeId.isBlank()) throw new ValidationException("Employee id is required");
            Objects.requireNonNull(from, "from");
            Objects.requireNonNull(to, "to");
            if (to.isBefore(from)) throw new ValidationException("End " + to + " is before start " + from);
            int days = calendar.workingDays(from, to).size();
            if (days == 0) throw new ValidationException("No working days between " + from + " and " + to);

            List<LeaveRequest> mine = byEmployee.computeIfAbsent(employeeId, k -> new ArrayList<>());
            synchronized (mine) {   // per-employee lock: the overlap check and the insert are one step
                for (LeaveRequest r : mine) {
                    LocalDate shared = firstSharedWorkingDay(r, from, to);
                    if (shared != null) throw new OverlapException("Overlaps " + r.id() + " on " + show(shared));
                }
                LeaveRequest r = new LeaveRequest("L-" + seq.incrementAndGet(), employeeId, from, to, days, clock.instant());
                mine.add(r);
                return r;
            }
        }

        /** Two leaves clash only if they share a working day; a shared weekend is not a clash. */
        private LocalDate firstSharedWorkingDay(LeaveRequest r, LocalDate from, LocalDate to) {
            LocalDate start = r.from().isAfter(from) ? r.from() : from;
            LocalDate end = r.to().isBefore(to) ? r.to() : to;
            List<LocalDate> shared = calendar.workingDays(start, end);
            return shared.isEmpty() ? null : shared.get(0);
        }

        List<LeaveRequest> leavesOf(String employeeId) {
            List<LeaveRequest> mine = byEmployee.getOrDefault(employeeId, List.of());
            synchronized (mine) { return List.copyOf(mine); }
        }
    }

    static final class MutableClock extends Clock {
        private volatile Instant now;
        private final ZoneId zone;

        MutableClock(Instant start, ZoneId zone) { this.now = start; this.zone = zone; }

        void set(Instant t) { now = t; }

        @Override public ZoneId getZone() { return zone; }
        @Override public Clock withZone(ZoneId z) { return new MutableClock(now, z); }
        @Override public Instant instant() { return now; }
    }

    static final ZoneId IST = ZoneId.of("Asia/Kolkata");
    static final DateTimeFormatter DAY = DateTimeFormatter.ofPattern("EEE dd MMM", Locale.ENGLISH);
    static final DateTimeFormatter TIME = DateTimeFormatter.ofPattern("EEE dd MMM HH:mm", Locale.ENGLISH);

    static LocalDate d(String iso) { return LocalDate.parse(iso); }
    static String show(LocalDate date) { return DAY.format(date); }

    static void print(LeaveRequest r) {
        System.out.printf("%s %s %s -> %s  %d day(s)  applied %s%n", r.id(), r.employeeId(),
                show(r.from()), show(r.to()), r.days(), TIME.format(r.appliedAt().atZone(IST)));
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
        MutableClock clock = new MutableClock(LocalDateTime.parse("2026-12-11T10:00").atZone(IST).toInstant(), IST);
        WorkCalendar calendar = new WorkCalendar(IST, EnumSet.of(DayOfWeek.SATURDAY, DayOfWeek.SUNDAY),
                Set.of(d("2026-12-25")));
        LeaveService leaves = new LeaveService(clock, calendar);

        System.out.println("== Apply ==");
        print(leaves.apply("emp-1", d("2026-12-16"), d("2026-12-20")));   // Wed to Sun
        print(leaves.apply("emp-1", d("2026-12-19"), d("2026-12-22")));   // shares only Sat/Sun with L-1
        print(leaves.apply("emp-1", d("2026-12-24"), d("2026-12-29")));   // 25 Dec is a holiday
        print(leaves.apply("emp-2", d("2026-12-16"), d("2026-12-18")));   // same dates, other employee

        System.out.println("== The counting trap: Fri 18 Dec -> Mon 21 Dec ==");
        long between = ChronoUnit.DAYS.between(d("2026-12-18"), d("2026-12-21"));
        System.out.println("DAYS.between = " + between + ", between + 1 = " + (between + 1)
                + ", working days = " + calendar.workingDays(d("2026-12-18"), d("2026-12-21")).size());

        System.out.println("== Rejected ==");
        expectError("overlap", () -> leaves.apply("emp-1", d("2026-12-22"), d("2026-12-23")));
        expectError("weekend only", () -> leaves.apply("emp-1", d("2026-12-26"), d("2026-12-27")));
        expectError("holiday only", () -> leaves.apply("emp-3", d("2026-12-25"), d("2026-12-25")));
        expectError("end before start", () -> leaves.apply("emp-3", d("2026-12-18"), d("2026-12-14")));
        expectError("null date", () -> leaves.apply("emp-3", null, d("2026-12-14")));
        expectError("blank employee", () -> leaves.apply(" ", d("2026-12-14"), d("2026-12-14")));

        System.out.println("== emp-1 ==");
        for (LeaveRequest r : leaves.leavesOf("emp-1")) print(r);
        int total = leaves.leavesOf("emp-1").stream().mapToInt(LeaveRequest::days).sum();
        System.out.println("total working days on leave: " + total);
    }
}
```

```output
== Apply ==
L-1 emp-1 Wed 16 Dec -> Sun 20 Dec  3 day(s)  applied Fri 11 Dec 10:00
L-2 emp-1 Sat 19 Dec -> Tue 22 Dec  2 day(s)  applied Fri 11 Dec 10:00
L-3 emp-1 Thu 24 Dec -> Tue 29 Dec  3 day(s)  applied Fri 11 Dec 10:00
L-4 emp-2 Wed 16 Dec -> Fri 18 Dec  3 day(s)  applied Fri 11 Dec 10:00
== The counting trap: Fri 18 Dec -> Mon 21 Dec ==
DAYS.between = 3, between + 1 = 4, working days = 2
== Rejected ==
overlap: OverlapException - Overlaps L-2 on Tue 22 Dec
weekend only: ValidationException - No working days between 2026-12-26 and 2026-12-27
holiday only: ValidationException - No working days between 2026-12-25 and 2026-12-25
end before start: ValidationException - End 2026-12-14 is before start 2026-12-18
null date: NullPointerException - from
blank employee: ValidationException - Employee id is required
== emp-1 ==
L-1 emp-1 Wed 16 Dec -> Sun 20 Dec  3 day(s)  applied Fri 11 Dec 10:00
L-2 emp-1 Sat 19 Dec -> Tue 22 Dec  2 day(s)  applied Fri 11 Dec 10:00
L-3 emp-1 Thu 24 Dec -> Tue 29 Dec  3 day(s)  applied Fri 11 Dec 10:00
total working days on leave: 8
```

### Walkthrough

- L-1 Wed 16 → Sun 20: Wed, Thu, Fri = 3 din. Range Sunday tak hai, par weekend charge nahi hua.
- L-2 Sat 19 → Tue 22 accept hua, jabki dates L-1 se overlap karti hain: shared din sirf Sat–Sun hain, working day koi nahi. Charge sirf Mon, Tue = 2 din.
- L-3 Thu 24 → Tue 29: Thu 24, (Fri 25 holiday, weekend), Mon 28, Tue 29 = 3 din.
- L-4 doosre employee ki same dates: koi clash nahi, overlap sirf ek employee ke andar check hota hai.
- Tue 22 → Wed 23 reject: L-2 ke saath Tue 22 working day share hota hai, message mein wahi din aur L-2 dono.
- Sirf weekend, sirf holiday, ulti range, null aur blank employee: sab apne exception ke saath reject.

::: warn
`from.datesUntil(to)` end ko exclude karta hai, `ChronoUnit.DAYS.between` bhi. Inclusive range ke liye `to.plusDays(1)` yaad rakho. Aur `Period.between(from, to).getDays()` to aur khatarnaak hai: wo sirf "days part" deta hai, 1 Jan se 5 Feb pe 4, 35 nahi.
:::

## Level 2: leave types, balances, accrual

::: interview
"Ab leave types aate hain: CASUAL aur SICK ka saal ka quota hai, 12 aur 10, jo 1 Jan ko credit hota hai. EARNED har poore mahine pe 1.5 din jamti hai. Balance se zyada leave maange toh reject, aur message mein balance aur request dono dikhao. Aur December 30 se January 2 wali leave ka kya karoge?"
:::

### Kya badla aur kyun

1. **`Days` value type, half-day units mein.** 1.5 din aate hi `int` days nahi chalega. `record Days(int halves)`: 1.5 din = `Days(3)`. Plus, minus, compare sab integer maths hai, isliye exact. `double` kyun nahi? 0.5 aur 1.5 binary mein exact hain, toh is policy pe `double` bhi chal jaata. Par policy "22 din saal ke, har mahine 22/12" ho toh 12 mahine baad `21.999999999999996` aata hai, aur `balance >= 22` false. Demo ki last line yahi dikhati hai. `BigDecimal` bhi sahi hai (scale aur `RoundingMode` ke saath, [mc-02](#/topic/mc-02)), par half-day ints mein 0.3 din jaisi value represent hi nahi ho sakti, aur yahi policy hai: leave ki sabse chhoti unit aadha din.
2. **`LeaveType` enum aur `LeavePolicy` record.** Quotas aur accrual rate data hain, code nahi. `entitlement(employee, type, year, today)` ek jagah batata hai ki us saal kitna mila:
   - CASUAL/SICK: poora quota. Saal ka quota pehle se pata hai, isliye December mein January ki leave ke liye agle saal ka quota use ho sakta hai.
   - EARNED: `ChronoUnit.MONTHS.between(start, end)` poore mahine ginta hai. `start` = 1 Jan ya joining date (jo baad mein ho), `end` = aaj ya agla 1 Jan (jo pehle ho). 15 Jun ko join kiya, aaj 11 Dec: 5 poore mahine (15 Dec ko chhatha poora hoga) = 7.5.
3. **Accrual read pe compute hota hai, Clock ke "aaj" se.** Koi monthly job nahi, koi stored counter nahi jo update karna bhool jaao. Clock aage badhao, balance apne aap badhta hai. (Scale pe ye trade-off phir aayega.)
4. **Balance derive hota hai:** `entitlement - us type aur saal ki leaves ka sum`. Alag `balance` field nahi, toh wo requests se kabhi alag nahi ho sakta.
5. **Saal ke paar wali leave: split per year.** `LeaveRequest` mein ab `daysByYear` (`SortedMap<Integer, Days>`) hai. Thu 31 Dec → Mon 4 Jan = 2026 ka 1 din + 2027 ka 1 din, aur **har saal ka hissa us saal ke balance se** check hota hai. Ek saal mein kami ho toh poori request reject (aadhi leave nahi banti).
6. **`Employee` aur `EmployeeAccount` aaye.** Account mein employee aur uski requests hain, aur ab lock ye account hai (Level 1 mein list thi; idea wahi, per-employee).

`WorkCalendar` bilkul nahi badla. Overlap ka logic, validation aur "0 working days → reject" Level 1 jaise hi hain.

Saal ke paar wali leave ke teen rule ho sakte hain. Interviewer ko options do, ek chuno:

| Rule | Fayda | Nuksaan |
|---|---|---|
| Split per year (hamara) | Har saal ka hisaab saaf, year-end carry forward sahi rehta hai | Code mein map, do balance checks |
| Poori leave start wale saal se kaato | Simple | 2026 ka balance 2027 ke din kha gaya; year-end report galat |
| Reject karo, do requests banwao | Sabse simple code | User ke liye pareshani, aur approvals do baar |

```java run
import java.time.*;
import java.time.format.DateTimeFormatter;
import java.time.temporal.ChronoUnit;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicLong;

public class Main {

    static final class ValidationException extends RuntimeException { ValidationException(String message) { super(message); } }
    static final class OverlapException extends RuntimeException { OverlapException(String message) { super(message); } }
    static final class InsufficientBalanceException extends RuntimeException { InsufficientBalanceException(String message) { super(message); } }

    /** Leave days in whole half-days, so 1.5 + 0.5 is always exactly 2.0. */
    record Days(int halves) implements Comparable<Days> {
        static final Days ZERO = new Days(0);
        static Days of(int whole) { return new Days(whole * 2); }
        Days plus(Days o) { return new Days(halves + o.halves); }
        Days minus(Days o) { return new Days(halves - o.halves); }
        Days times(long n) { return new Days(Math.toIntExact(halves * n)); }
        @Override public int compareTo(Days o) { return Integer.compare(halves, o.halves); }
        @Override public String toString() {
            int abs = Math.abs(halves);
            return (halves < 0 ? "-" : "") + abs / 2 + (abs % 2 == 1 ? ".5" : ".0");
        }
    }

    enum LeaveType { CASUAL, SICK, EARNED }

    /** Policy is data: yearly quotas for CASUAL/SICK, a monthly accrual for EARNED. */
    record LeavePolicy(Map<LeaveType, Days> yearlyQuota, Days earnedPerMonth) {
        LeavePolicy {
            if (!yearlyQuota.containsKey(LeaveType.CASUAL) || !yearlyQuota.containsKey(LeaveType.SICK))
                throw new ValidationException("CASUAL and SICK need a yearly quota");
            yearlyQuota = Collections.unmodifiableMap(new EnumMap<>(yearlyQuota));
            Objects.requireNonNull(earnedPerMonth, "earnedPerMonth");
        }

        /** What the employee is entitled to for one leave year, as of 'today'. */
        Days entitlement(Employee e, LeaveType type, int year, LocalDate today) {
            if (year < e.joinedOn().getYear()) return Days.ZERO;
            if (type != LeaveType.EARNED) return yearlyQuota.get(type);    // credited on 1 Jan, known in advance
            LocalDate start = LocalDate.of(year, 1, 1);
            if (e.joinedOn().isAfter(start)) start = e.joinedOn();
            LocalDate end = LocalDate.of(year + 1, 1, 1);
            if (today.isBefore(end)) end = today;
            if (!end.isAfter(start)) return Days.ZERO;
            return earnedPerMonth.times(ChronoUnit.MONTHS.between(start, end));  // completed months only
        }
    }

    static final class WorkCalendar {
        private final ZoneId zone;
        private final Set<DayOfWeek> weekend;
        private final Set<LocalDate> holidays;

        WorkCalendar(ZoneId zone, Set<DayOfWeek> weekend, Set<LocalDate> holidays) {
            this.zone = Objects.requireNonNull(zone, "zone");
            if (weekend.size() >= 7) throw new ValidationException("At least one working day per week is needed");
            this.weekend = weekend.isEmpty() ? EnumSet.noneOf(DayOfWeek.class) : EnumSet.copyOf(weekend);
            this.holidays = Set.copyOf(holidays);
        }

        ZoneId zone() { return zone; }

        boolean isWorkingDay(LocalDate d) {
            return !weekend.contains(d.getDayOfWeek()) && !holidays.contains(d);
        }

        List<LocalDate> workingDays(LocalDate from, LocalDate to) {
            if (to.isBefore(from)) return List.of();
            return from.datesUntil(to.plusDays(1)).filter(this::isWorkingDay).toList();
        }
    }

    record Employee(String id, LocalDate joinedOn) {}

    /** A leave split by leave year: a Dec 31 -> Jan 4 leave spends from two balances. */
    record LeaveRequest(String id, String employeeId, LeaveType type, LocalDate from, LocalDate to,
                        SortedMap<Integer, Days> daysByYear, Instant appliedAt) {
        Days days() { return daysByYear.values().stream().reduce(Days.ZERO, Days::plus); }
    }

    /** Everything about one employee, and the lock for it. */
    static final class EmployeeAccount {
        final Employee employee;
        final List<LeaveRequest> requests = new ArrayList<>();
        EmployeeAccount(Employee employee) { this.employee = employee; }
    }

    static final class LeaveService {
        private final Clock clock;
        private final WorkCalendar calendar;
        private final LeavePolicy policy;
        private final Map<String, EmployeeAccount> accounts = new ConcurrentHashMap<>();
        private final AtomicLong seq = new AtomicLong();

        LeaveService(Clock clock, WorkCalendar calendar, LeavePolicy policy) {
            this.clock = Objects.requireNonNull(clock, "clock");
            this.calendar = Objects.requireNonNull(calendar, "calendar");
            this.policy = Objects.requireNonNull(policy, "policy");
        }

        void addEmployee(Employee e) { accounts.put(e.id(), new EmployeeAccount(e)); }

        LocalDate today() { return LocalDate.ofInstant(clock.instant(), calendar.zone()); }

        LeaveRequest apply(String employeeId, LeaveType type, LocalDate from, LocalDate to) {
            EmployeeAccount acc = account(employeeId);
            Objects.requireNonNull(type, "type");
            Objects.requireNonNull(from, "from");
            Objects.requireNonNull(to, "to");
            if (to.isBefore(from)) throw new ValidationException("End " + to + " is before start " + from);
            SortedMap<Integer, Days> byYear = new TreeMap<>();
            for (LocalDate day : calendar.workingDays(from, to)) byYear.merge(day.getYear(), Days.of(1), Days::plus);
            if (byYear.isEmpty()) throw new ValidationException("No working days between " + from + " and " + to);

            synchronized (acc) {
                for (LeaveRequest r : acc.requests) {
                    LocalDate shared = firstSharedWorkingDay(r, from, to);
                    if (shared != null) throw new OverlapException("Overlaps " + r.id() + " on " + show(shared));
                }
                for (var e : byYear.entrySet()) {      // every year must cover its own part
                    Days available = balance(acc, type, e.getKey());
                    if (e.getValue().compareTo(available) > 0)
                        throw new InsufficientBalanceException("Not enough " + type + " for " + e.getKey()
                                + ": balance " + available + ", requested " + e.getValue());
                }
                LeaveRequest r = new LeaveRequest("L-" + seq.incrementAndGet(), employeeId, type, from, to,
                        Collections.unmodifiableSortedMap(byYear), clock.instant());
                acc.requests.add(r);
                return r;
            }
        }

        Days balance(String employeeId, LeaveType type, int year) {
            EmployeeAccount acc = account(employeeId);
            synchronized (acc) { return balance(acc, type, year); }
        }

        private Days balance(EmployeeAccount acc, LeaveType type, int year) {
            Days used = Days.ZERO;
            for (LeaveRequest r : acc.requests)
                if (r.type() == type) used = used.plus(r.daysByYear().getOrDefault(year, Days.ZERO));
            return policy.entitlement(acc.employee, type, year, today()).minus(used);
        }

        private LocalDate firstSharedWorkingDay(LeaveRequest r, LocalDate from, LocalDate to) {
            LocalDate start = r.from().isAfter(from) ? r.from() : from;
            LocalDate end = r.to().isBefore(to) ? r.to() : to;
            List<LocalDate> shared = calendar.workingDays(start, end);
            return shared.isEmpty() ? null : shared.get(0);
        }

        private EmployeeAccount account(String employeeId) {
            EmployeeAccount acc = employeeId == null ? null : accounts.get(employeeId);
            if (acc == null) throw new NoSuchElementException("No employee " + employeeId);
            return acc;
        }
    }

    static final class MutableClock extends Clock {
        private volatile Instant now;
        private final ZoneId zone;

        MutableClock(Instant start, ZoneId zone) { this.now = start; this.zone = zone; }

        void set(Instant t) { now = t; }

        @Override public ZoneId getZone() { return zone; }
        @Override public Clock withZone(ZoneId z) { return new MutableClock(now, z); }
        @Override public Instant instant() { return now; }
    }

    static final ZoneId IST = ZoneId.of("Asia/Kolkata");
    static final DateTimeFormatter DAY = DateTimeFormatter.ofPattern("EEE dd MMM", Locale.ENGLISH);

    static MutableClock clock;
    static LeaveService leaves;

    static LocalDate d(String iso) { return LocalDate.parse(iso); }
    static String show(LocalDate date) { return DAY.format(date); }

    static void now(String localDateTime) {
        clock.set(LocalDateTime.parse(localDateTime).atZone(IST).toInstant());
        System.out.println("-- today is " + show(leaves.today()));
    }

    static void apply(String emp, LeaveType type, String from, String to) {
        try {
            LeaveRequest r = leaves.apply(emp, type, d(from), d(to));
            System.out.printf("%s %s %-6s %s -> %s  %s days %s%n", r.id(), emp, type,
                    show(r.from()), show(r.to()), r.days(), r.daysByYear());
        } catch (RuntimeException e) {
            System.out.println(emp + " " + type + " " + show(d(from)) + " -> " + show(d(to)) + ": "
                    + e.getClass().getSimpleName() + " - " + e.getMessage());
        }
    }

    static void balances(String emp, int year) {
        StringBuilder sb = new StringBuilder(emp + " " + year + ":");
        for (LeaveType t : LeaveType.values()) sb.append(" ").append(t).append(" ").append(leaves.balance(emp, t, year));
        System.out.println(sb);
    }

    public static void main(String[] args) {
        clock = new MutableClock(Instant.EPOCH, IST);
        WorkCalendar calendar = new WorkCalendar(IST, EnumSet.of(DayOfWeek.SATURDAY, DayOfWeek.SUNDAY),
                Set.of(d("2026-12-25"), d("2027-01-01")));
        LeavePolicy policy = new LeavePolicy(Map.of(LeaveType.CASUAL, Days.of(12), LeaveType.SICK, Days.of(10)),
                new Days(3));   // 1.5 days per completed month
        leaves = new LeaveService(clock, calendar, policy);
        leaves.addEmployee(new Employee("emp-1", d("2024-03-01")));
        leaves.addEmployee(new Employee("emp-2", d("2026-06-15")));

        now("2026-12-11T10:00");
        balances("emp-1", 2026);
        balances("emp-2", 2026);
        apply("emp-1", LeaveType.EARNED, "2026-12-23", "2026-12-29");
        apply("emp-2", LeaveType.EARNED, "2026-12-14", "2026-12-18");
        apply("emp-2", LeaveType.EARNED, "2026-12-21", "2026-12-23");   // only 2.5 left
        balances("emp-2", 2026);

        now("2026-12-15T10:00");          // emp-2 completes a 6th month today
        balances("emp-2", 2026);
        apply("emp-2", LeaveType.EARNED, "2026-12-21", "2026-12-23");   // the same request now fits

        System.out.println("== Across the year end ==");
        apply("emp-2", LeaveType.CASUAL, "2026-12-31", "2027-01-04");
        balances("emp-2", 2027);
        apply("emp-1", LeaveType.EARNED, "2026-12-30", "2027-01-05");   // 2027 has accrued nothing yet

        System.out.println("== Earlier rules still hold ==");
        apply("emp-1", LeaveType.SICK, "2026-12-26", "2026-12-27");
        apply("emp-1", LeaveType.CASUAL, "2026-12-29", "2026-12-30");
        apply("emp-9", LeaveType.CASUAL, "2026-12-29", "2026-12-30");

        System.out.println("== Why not double ==");
        double accrued = 0;
        for (int m = 0; m < 12; m++) accrued += 22.0 / 12;    // "22 days a year, accrued monthly"
        System.out.println("12 x (22.0 / 12) = " + accrued + ", >= 22? " + (accrued >= 22));
    }
}
```

```output
-- today is Fri 11 Dec
emp-1 2026: CASUAL 12.0 SICK 10.0 EARNED 16.5
emp-2 2026: CASUAL 12.0 SICK 10.0 EARNED 7.5
L-1 emp-1 EARNED Wed 23 Dec -> Tue 29 Dec  4.0 days {2026=4.0}
L-2 emp-2 EARNED Mon 14 Dec -> Fri 18 Dec  5.0 days {2026=5.0}
emp-2 EARNED Mon 21 Dec -> Wed 23 Dec: InsufficientBalanceException - Not enough EARNED for 2026: balance 2.5, requested 3.0
emp-2 2026: CASUAL 12.0 SICK 10.0 EARNED 2.5
-- today is Tue 15 Dec
emp-2 2026: CASUAL 12.0 SICK 10.0 EARNED 4.0
L-3 emp-2 EARNED Mon 21 Dec -> Wed 23 Dec  3.0 days {2026=3.0}
== Across the year end ==
L-4 emp-2 CASUAL Thu 31 Dec -> Mon 04 Jan  2.0 days {2026=1.0, 2027=1.0}
emp-2 2027: CASUAL 11.0 SICK 10.0 EARNED 0.0
emp-1 EARNED Wed 30 Dec -> Tue 05 Jan: InsufficientBalanceException - Not enough EARNED for 2027: balance 0.0, requested 2.0
== Earlier rules still hold ==
emp-1 SICK Sat 26 Dec -> Sun 27 Dec: ValidationException - No working days between 2026-12-26 and 2026-12-27
emp-1 CASUAL Tue 29 Dec -> Wed 30 Dec: OverlapException - Overlaps L-1 on Tue 29 Dec
emp-9 CASUAL Tue 29 Dec -> Wed 30 Dec: NoSuchElementException - No employee emp-9
== Why not double ==
12 x (22.0 / 12) = 21.999999999999996, >= 22? false
```

### Walkthrough

- emp-1 2024 se hai: 2026 mein 11 poore mahine (1 Jan se 11 Dec) = 16.5 EARNED. emp-2 ne 15 Jun ko join kiya: 5 mahine = 7.5.
- emp-2 ne 5 din liye, 2.5 bacha. Mon 21 → Wed 23 (3 din) reject, message mein "balance 2.5, requested 3.0".
- Clock Tue 15 Dec pe: emp-2 ka chhatha mahina poora hua, accrual 9.0, used 5.0, balance 4.0. Wahi request ab pass. Koi job nahi chala, balance read pe compute hua.
- L-4 Thu 31 Dec → Mon 4 Jan CASUAL: 1 Jan holiday, 2–3 Jan weekend. `{2026=1.0, 2027=1.0}`, aur 2027 ka CASUAL 11.0 dikhta hai.
- emp-1 ki EARNED Wed 30 Dec → Tue 5 Jan: 2026 ka hissa (2 din) balance 12.5 mein fit hai, par 2027 ka EARNED abhi 0 hai (ek bhi mahina poora nahi hua). Poori request reject, message 2027 batata hai.
- Overlap check type ki parwah nahi karta: CASUAL Tue 29 EARNED wali L-1 se takrayi.

::: warn
Accrual ke liye `Period.between(start, today).getMonths()` mat likho: wo sirf "months part" deta hai, saal ke baad 0 se dobara ginta hai. `ChronoUnit.MONTHS.between` poore mahine total ginta hai, aur "mahina poora hua ya nahi" day-of-month se tay karta hai (15 Jun → 14 Dec = 5, 15 Dec = 6).
:::

## Level 3: approvals, reservation, cancel

::: interview
"Leave ab seedhe nahi lagegi. Employee ka manager approve ya reject karega. Jab tak pending hai, balance block rehna chahiye. Employee approved leave cancel kar sake, par sirf shuru hone se pehle. Aur koi apni leave khud approve na kar paaye."
:::

### Kya badla aur kyun

1. **`LeaveStatus` enum lifecycle ke saath.** PENDING, APPROVED, REJECTED, CANCELLED. Allowed moves enum ke `canMoveTo()` mein, aur `holdsBalance()` batata hai ki kaun se status balance pakad ke rakhte hain (PENDING, APPROVED). Status badalta hai, isliye `LeaveRequest` record se class bana; uske mutable fields uske employee ke account lock ke peeche hain.
2. **Reservation bhi derive hoti hai.** `Balance(entitled, approved, pending)` aur `available = entitled - approved - pending`. Apply pe request PENDING banti hai, toh balance turant "reserve" ho gaya. Reject ya cancel pe sirf status badalta hai, aur balance apne aap wapas. Koi `release()` method nahi jise kisi raaste pe bulana bhool jaao, ya do baar bula do.
3. **Overlap sirf active requests se.** Rejected ya cancelled leave ki dates dobara apply ho sakti hain.
4. **Kaun decide kar sakta hai.** `Employee` mein `managerId` aaya. `decide()` pehle self check karta hai ("apni leave khud nahi"), phir manager check. Jiska koi manager nahi (top of the tree), uski leave apply hi nahi hoti: wo HR ka flow hai, scope se bahar, aur ye clarifying mein bolo.
5. **Cancel rule Clock se.** Sirf wahi employee cancel kare. PENDING kabhi bhi; APPROVED tab tak jab tak `today < from`. Start wale din subah bhi late hai: us din ki attendance aur payroll shuru ho chuke.
6. **Lock wahi, kaam zyada.** `apply` mein overlap check, balance check aur reserve ek `synchronized (account)` block mein hain. `approve`, `reject`, `cancel` request se uska account dhoondte hain aur usi pe lock lete hain. Har operation ek hi lock leta hai, isliye deadlock ka sawaal nahi.

`Days`, `LeavePolicy`, `WorkCalendar`, year split aur balance ka formula Level 2 jaise hain; `balance()` ab ek number ki jagah `Balance` breakdown deta hai.

| Abhi ka status | Action | Kaun | Naya status | Balance pe asar |
|---|---|---|---|---|
| (naya) | apply | employee | PENDING | reserve (pending mein) |
| PENDING | approve | sirf manager | APPROVED | pending se approved mein |
| PENDING | reject | sirf manager | REJECTED | wapas available |
| PENDING | cancel | sirf employee | CANCELLED | wapas available |
| APPROVED | cancel | employee, `today < from` | CANCELLED | wapas available |
| REJECTED / CANCELLED | kuch bhi | koi bhi | error | `InvalidTransitionException` |

### Concurrency: ek balance, do requests

Lock na ho toh: emp-3 ke paas 2 din bache hain. Do threads ek saath 2-2 din ki leave (alag dates) apply karte hain. Dono balance padhte hain: 2 available. Dono pass. Dono add. Ab balance -2. Ye classic lost-update hai, aur interviewer is level pe zaroor poochta hai "do tabs se ek saath apply kiya toh?". Fix: check aur reserve ek hi critical section mein, per employee.

Demo mein 8 threads, har ek 2 din (alag hafte, taaki overlap nahi sirf balance takraye), balance 12. Kaun jeetega ye order pe depend hai, par **kitne** jeetenge ye pakka hai: 12 / 2 = 6. Isliye demo sirf aggregate print karta hai, kaun sa thread jeeta wo nahi.

```java run
import java.time.*;
import java.time.format.DateTimeFormatter;
import java.time.temporal.ChronoUnit;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;

public class Main {

    static final class ValidationException extends RuntimeException { ValidationException(String message) { super(message); } }
    static final class OverlapException extends RuntimeException { OverlapException(String message) { super(message); } }
    static final class InsufficientBalanceException extends RuntimeException { InsufficientBalanceException(String message) { super(message); } }
    static final class NotAllowedException extends RuntimeException { NotAllowedException(String message) { super(message); } }
    static final class InvalidTransitionException extends RuntimeException { InvalidTransitionException(String message) { super(message); } }

    record Days(int halves) implements Comparable<Days> {
        static final Days ZERO = new Days(0);
        static Days of(int whole) { return new Days(whole * 2); }
        Days plus(Days o) { return new Days(halves + o.halves); }
        Days minus(Days o) { return new Days(halves - o.halves); }
        Days times(long n) { return new Days(Math.toIntExact(halves * n)); }
        @Override public int compareTo(Days o) { return Integer.compare(halves, o.halves); }
        @Override public String toString() {
            int abs = Math.abs(halves);
            return (halves < 0 ? "-" : "") + abs / 2 + (abs % 2 == 1 ? ".5" : ".0");
        }
    }

    enum LeaveType { CASUAL, SICK, EARNED }

    /** Level 3: a request has a lifecycle. PENDING and APPROVED hold balance; the end states do not. */
    enum LeaveStatus {
        PENDING, APPROVED, REJECTED, CANCELLED;

        boolean holdsBalance() { return this == PENDING || this == APPROVED; }

        boolean canMoveTo(LeaveStatus next) {
            return switch (this) {
                case PENDING -> next == APPROVED || next == REJECTED || next == CANCELLED;
                case APPROVED -> next == CANCELLED;
                case REJECTED, CANCELLED -> false;
            };
        }
    }

    record LeavePolicy(Map<LeaveType, Days> yearlyQuota, Days earnedPerMonth) {
        LeavePolicy {
            if (!yearlyQuota.containsKey(LeaveType.CASUAL) || !yearlyQuota.containsKey(LeaveType.SICK))
                throw new ValidationException("CASUAL and SICK need a yearly quota");
            yearlyQuota = Collections.unmodifiableMap(new EnumMap<>(yearlyQuota));
            Objects.requireNonNull(earnedPerMonth, "earnedPerMonth");
        }

        Days entitlement(Employee e, LeaveType type, int year, LocalDate today) {
            if (year < e.joinedOn().getYear()) return Days.ZERO;
            if (type != LeaveType.EARNED) return yearlyQuota.get(type);
            LocalDate start = LocalDate.of(year, 1, 1);
            if (e.joinedOn().isAfter(start)) start = e.joinedOn();
            LocalDate end = LocalDate.of(year + 1, 1, 1);
            if (today.isBefore(end)) end = today;
            if (!end.isAfter(start)) return Days.ZERO;
            return earnedPerMonth.times(ChronoUnit.MONTHS.between(start, end));
        }
    }

    static final class WorkCalendar {
        private final ZoneId zone;
        private final Set<DayOfWeek> weekend;
        private final Set<LocalDate> holidays;

        WorkCalendar(ZoneId zone, Set<DayOfWeek> weekend, Set<LocalDate> holidays) {
            this.zone = Objects.requireNonNull(zone, "zone");
            if (weekend.size() >= 7) throw new ValidationException("At least one working day per week is needed");
            this.weekend = weekend.isEmpty() ? EnumSet.noneOf(DayOfWeek.class) : EnumSet.copyOf(weekend);
            this.holidays = Set.copyOf(holidays);
        }

        ZoneId zone() { return zone; }

        boolean isWorkingDay(LocalDate d) {
            return !weekend.contains(d.getDayOfWeek()) && !holidays.contains(d);
        }

        List<LocalDate> workingDays(LocalDate from, LocalDate to) {
            if (to.isBefore(from)) return List.of();
            return from.datesUntil(to.plusDays(1)).filter(this::isWorkingDay).toList();
        }
    }

    record Employee(String id, LocalDate joinedOn, String managerId) {}

    /** Level 3: status changes, so the request is a class now. Guarded by its employee's account lock. */
    static final class LeaveRequest {
        final String id;
        final String employeeId;
        final LeaveType type;
        final LocalDate from, to;
        final SortedMap<Integer, Days> daysByYear;
        final Instant appliedAt;
        LeaveStatus status = LeaveStatus.PENDING;
        String decidedBy;

        LeaveRequest(String id, String employeeId, LeaveType type, LocalDate from, LocalDate to,
                     SortedMap<Integer, Days> daysByYear, Instant appliedAt) {
            this.id = id; this.employeeId = employeeId; this.type = type; this.from = from; this.to = to;
            this.daysByYear = daysByYear; this.appliedAt = appliedAt;
        }

        Days days() { return daysByYear.values().stream().reduce(Days.ZERO, Days::plus); }
    }

    static final class EmployeeAccount {
        final Employee employee;
        final List<LeaveRequest> requests = new ArrayList<>();
        EmployeeAccount(Employee employee) { this.employee = employee; }
    }

    record Balance(Days entitled, Days approved, Days pending) {
        Days available() { return entitled.minus(approved).minus(pending); }
        @Override public String toString() {
            return "entitled " + entitled + ", approved " + approved + ", pending " + pending + ", available " + available();
        }
    }

    static final class LeaveService {
        private final Clock clock;
        private final WorkCalendar calendar;
        private final LeavePolicy policy;
        private final Map<String, EmployeeAccount> accounts = new ConcurrentHashMap<>();
        private final Map<String, LeaveRequest> byId = new ConcurrentHashMap<>();
        private final AtomicLong seq = new AtomicLong();

        LeaveService(Clock clock, WorkCalendar calendar, LeavePolicy policy) {
            this.clock = Objects.requireNonNull(clock, "clock");
            this.calendar = Objects.requireNonNull(calendar, "calendar");
            this.policy = Objects.requireNonNull(policy, "policy");
        }

        void addEmployee(Employee e) { accounts.put(e.id(), new EmployeeAccount(e)); }

        LocalDate today() { return LocalDate.ofInstant(clock.instant(), calendar.zone()); }

        LeaveRequest apply(String employeeId, LeaveType type, LocalDate from, LocalDate to) {
            EmployeeAccount acc = account(employeeId);
            if (acc.employee.managerId() == null) throw new ValidationException(employeeId + " has no manager to approve leave");
            Objects.requireNonNull(type, "type");
            Objects.requireNonNull(from, "from");
            Objects.requireNonNull(to, "to");
            if (to.isBefore(from)) throw new ValidationException("End " + to + " is before start " + from);
            SortedMap<Integer, Days> byYear = new TreeMap<>();
            for (LocalDate day : calendar.workingDays(from, to)) byYear.merge(day.getYear(), Days.of(1), Days::plus);
            if (byYear.isEmpty()) throw new ValidationException("No working days between " + from + " and " + to);

            synchronized (acc) {   // check overlap + balance and reserve, as one step per employee
                for (LeaveRequest r : acc.requests) {
                    if (!r.status.holdsBalance()) continue;    // rejected/cancelled leaves free their dates
                    LocalDate shared = firstSharedWorkingDay(r, from, to);
                    if (shared != null) throw new OverlapException("Overlaps " + r.id + " on " + show(shared));
                }
                for (var e : byYear.entrySet()) {
                    Days available = balance(acc, type, e.getKey()).available();
                    if (e.getValue().compareTo(available) > 0)
                        throw new InsufficientBalanceException("Not enough " + type + " for " + e.getKey()
                                + ": balance " + available + ", requested " + e.getValue());
                }
                LeaveRequest r = new LeaveRequest("L-" + seq.incrementAndGet(), employeeId, type, from, to,
                        Collections.unmodifiableSortedMap(byYear), clock.instant());
                acc.requests.add(r);       // PENDING: the balance is reserved from now on
                byId.put(r.id, r);
                return r;
            }
        }

        void approve(String requestId, String approverId) { decide(requestId, approverId, LeaveStatus.APPROVED); }

        void reject(String requestId, String approverId) { decide(requestId, approverId, LeaveStatus.REJECTED); }

        private void decide(String requestId, String approverId, LeaveStatus outcome) {
            LeaveRequest r = request(requestId);
            EmployeeAccount acc = account(r.employeeId);
            synchronized (acc) {
                if (r.employeeId.equals(approverId)) throw new NotAllowedException(approverId + " cannot decide their own leave");
                if (!Objects.equals(acc.employee.managerId(), approverId))
                    throw new NotAllowedException(approverId + " is not the manager of " + r.employeeId);
                move(r, outcome);
                r.decidedBy = approverId;
            }
        }

        /** The employee cancels: a pending leave any time, an approved one only before its first day. */
        void cancel(String requestId, String byEmployeeId) {
            LeaveRequest r = request(requestId);
            EmployeeAccount acc = account(r.employeeId);
            synchronized (acc) {
                if (!r.employeeId.equals(byEmployeeId)) throw new NotAllowedException("Only " + r.employeeId + " can cancel " + r.id);
                if (r.status == LeaveStatus.APPROVED && !today().isBefore(r.from))
                    throw new InvalidTransitionException(r.id + " started on " + show(r.from) + ", too late to cancel");
                move(r, LeaveStatus.CANCELLED);
            }
        }

        Balance balance(String employeeId, LeaveType type, int year) {
            EmployeeAccount acc = account(employeeId);
            synchronized (acc) { return balance(acc, type, year); }
        }

        /** Derived from the requests every time: nothing to "release" by hand on reject or cancel. */
        private Balance balance(EmployeeAccount acc, LeaveType type, int year) {
            Days approved = Days.ZERO, pending = Days.ZERO;
            for (LeaveRequest r : acc.requests) {
                if (r.type != type) continue;
                Days d = r.daysByYear.getOrDefault(year, Days.ZERO);
                if (r.status == LeaveStatus.APPROVED) approved = approved.plus(d);
                if (r.status == LeaveStatus.PENDING) pending = pending.plus(d);
            }
            return new Balance(policy.entitlement(acc.employee, type, year, today()), approved, pending);
        }

        LeaveStatus statusOf(String requestId) {
            LeaveRequest r = request(requestId);
            synchronized (account(r.employeeId)) { return r.status; }
        }

        private void move(LeaveRequest r, LeaveStatus next) {
            if (!r.status.canMoveTo(next)) throw new InvalidTransitionException(r.id + ": " + r.status + " -> " + next + " is not allowed");
            r.status = next;
        }

        private LocalDate firstSharedWorkingDay(LeaveRequest r, LocalDate from, LocalDate to) {
            LocalDate start = r.from.isAfter(from) ? r.from : from;
            LocalDate end = r.to.isBefore(to) ? r.to : to;
            List<LocalDate> shared = calendar.workingDays(start, end);
            return shared.isEmpty() ? null : shared.get(0);
        }

        private LeaveRequest request(String id) {
            LeaveRequest r = id == null ? null : byId.get(id);
            if (r == null) throw new NoSuchElementException("No leave request " + id);
            return r;
        }

        private EmployeeAccount account(String employeeId) {
            EmployeeAccount acc = employeeId == null ? null : accounts.get(employeeId);
            if (acc == null) throw new NoSuchElementException("No employee " + employeeId);
            return acc;
        }
    }

    static final class MutableClock extends Clock {
        private volatile Instant now;
        private final ZoneId zone;

        MutableClock(Instant start, ZoneId zone) { this.now = start; this.zone = zone; }

        void set(Instant t) { now = t; }

        @Override public ZoneId getZone() { return zone; }
        @Override public Clock withZone(ZoneId z) { return new MutableClock(now, z); }
        @Override public Instant instant() { return now; }
    }

    static final ZoneId IST = ZoneId.of("Asia/Kolkata");
    static final DateTimeFormatter DAY = DateTimeFormatter.ofPattern("EEE dd MMM", Locale.ENGLISH);

    static MutableClock clock;
    static LeaveService leaves;

    static LocalDate d(String iso) { return LocalDate.parse(iso); }
    static String show(LocalDate date) { return DAY.format(date); }

    static void now(String localDateTime) {
        clock.set(LocalDateTime.parse(localDateTime).atZone(IST).toInstant());
        System.out.println("-- today is " + show(leaves.today()));
    }

    static String apply(String emp, LeaveType type, String from, String to) {
        LeaveRequest r = leaves.apply(emp, type, d(from), d(to));
        System.out.printf("   %s %s %s %s -> %s  %s days  %s%n", r.id, emp, type, show(r.from), show(r.to), r.days(), r.status);
        return r.id;
    }

    static void act(String label, Runnable action) {
        try {
            action.run();
            System.out.println("   " + label + ": ok");
        } catch (RuntimeException e) {
            System.out.println("   " + label + ": " + e.getClass().getSimpleName() + " - " + e.getMessage());
        }
    }

    static void balance(String emp, LeaveType type, int year) {
        System.out.println("   " + emp + " " + type + " " + year + ": " + leaves.balance(emp, type, year));
    }

    public static void main(String[] args) throws InterruptedException {
        clock = new MutableClock(Instant.EPOCH, IST);
        WorkCalendar calendar = new WorkCalendar(IST, EnumSet.of(DayOfWeek.SATURDAY, DayOfWeek.SUNDAY),
                Set.of(d("2026-12-25"), d("2027-01-01")));
        LeavePolicy policy = new LeavePolicy(Map.of(LeaveType.CASUAL, Days.of(12), LeaveType.SICK, Days.of(10)), new Days(3));
        leaves = new LeaveService(clock, calendar, policy);
        leaves.addEmployee(new Employee("mgr-1", d("2020-01-06"), null));
        for (String e : List.of("emp-1", "emp-2", "emp-3")) leaves.addEmployee(new Employee(e, d("2024-03-01"), "mgr-1"));

        now("2026-12-11T10:00");
        String l1 = apply("emp-1", LeaveType.CASUAL, "2026-12-14", "2026-12-16");
        String l2 = apply("emp-1", LeaveType.CASUAL, "2026-12-21", "2026-12-22");
        balance("emp-1", LeaveType.CASUAL, 2026);
        act("emp-1 approves " + l1, () -> leaves.approve(l1, "emp-1"));
        act("emp-2 approves " + l1, () -> leaves.approve(l1, "emp-2"));
        act("mgr-1 approves " + l1, () -> leaves.approve(l1, "mgr-1"));
        act("mgr-1 rejects " + l2, () -> leaves.reject(l2, "mgr-1"));
        balance("emp-1", LeaveType.CASUAL, 2026);
        act("mgr-1 approves " + l2, () -> leaves.approve(l2, "mgr-1"));
        String l3 = apply("emp-1", LeaveType.CASUAL, "2026-12-21", "2026-12-22");   // the rejected one no longer blocks
        act("emp-1 cancels pending " + l3, () -> leaves.cancel(l3, "emp-1"));
        String l4 = apply("emp-2", LeaveType.SICK, "2026-12-24", "2026-12-24");
        act("mgr-1 approves " + l4, () -> leaves.approve(l4, "mgr-1"));
        act("mgr-1 applies", () -> leaves.apply("mgr-1", LeaveType.CASUAL, d("2026-12-28"), d("2026-12-28")));

        now("2026-12-14T09:00");
        act("emp-1 cancels approved " + l1, () -> leaves.cancel(l1, "emp-1"));
        act("emp-1 cancels " + l4, () -> leaves.cancel(l4, "emp-1"));
        balance("emp-2", LeaveType.SICK, 2026);
        act("emp-2 cancels approved " + l4, () -> leaves.cancel(l4, "emp-2"));
        balance("emp-2", LeaveType.SICK, 2026);
        balance("emp-1", LeaveType.CASUAL, 2026);
        System.out.println("   statuses: " + List.of(l1, l2, l3, l4).stream().map(id -> id + "=" + leaves.statusOf(id)).toList());

        System.out.println("== Concurrency: 8 threads, 2 days each, emp-3 has 12.0 CASUAL for 2027 ==");
        LocalDate firstMonday = d("2027-01-04");
        AtomicInteger ok = new AtomicInteger(), rejected = new AtomicInteger();
        CountDownLatch start = new CountDownLatch(1);
        List<Thread> threads = new ArrayList<>();
        for (int i = 0; i < 8; i++) {
            LocalDate monday = firstMonday.plusWeeks(i);           // distinct weeks: no overlaps, only balance races
            Thread t = new Thread(() -> {
                try {
                    start.await();
                    leaves.apply("emp-3", LeaveType.CASUAL, monday, monday.plusDays(1));
                    ok.incrementAndGet();
                } catch (InsufficientBalanceException e) {
                    rejected.incrementAndGet();
                } catch (InterruptedException e) {
                    Thread.currentThread().interrupt();
                }
            });
            threads.add(t);
            t.start();
        }
        start.countDown();
        for (Thread t : threads) t.join();
        System.out.println("   " + ok.get() + " ok, " + rejected.get() + " rejected");
        balance("emp-3", LeaveType.CASUAL, 2027);
    }
}
```

```output
-- today is Fri 11 Dec
   L-1 emp-1 CASUAL Mon 14 Dec -> Wed 16 Dec  3.0 days  PENDING
   L-2 emp-1 CASUAL Mon 21 Dec -> Tue 22 Dec  2.0 days  PENDING
   emp-1 CASUAL 2026: entitled 12.0, approved 0.0, pending 5.0, available 7.0
   emp-1 approves L-1: NotAllowedException - emp-1 cannot decide their own leave
   emp-2 approves L-1: NotAllowedException - emp-2 is not the manager of emp-1
   mgr-1 approves L-1: ok
   mgr-1 rejects L-2: ok
   emp-1 CASUAL 2026: entitled 12.0, approved 3.0, pending 0.0, available 9.0
   mgr-1 approves L-2: InvalidTransitionException - L-2: REJECTED -> APPROVED is not allowed
   L-3 emp-1 CASUAL Mon 21 Dec -> Tue 22 Dec  2.0 days  PENDING
   emp-1 cancels pending L-3: ok
   L-4 emp-2 SICK Thu 24 Dec -> Thu 24 Dec  1.0 days  PENDING
   mgr-1 approves L-4: ok
   mgr-1 applies: ValidationException - mgr-1 has no manager to approve leave
-- today is Mon 14 Dec
   emp-1 cancels approved L-1: InvalidTransitionException - L-1 started on Mon 14 Dec, too late to cancel
   emp-1 cancels L-4: NotAllowedException - Only emp-2 can cancel L-4
   emp-2 SICK 2026: entitled 10.0, approved 1.0, pending 0.0, available 9.0
   emp-2 cancels approved L-4: ok
   emp-2 SICK 2026: entitled 10.0, approved 0.0, pending 0.0, available 10.0
   emp-1 CASUAL 2026: entitled 12.0, approved 3.0, pending 0.0, available 9.0
   statuses: [L-1=APPROVED, L-2=REJECTED, L-3=CANCELLED, L-4=CANCELLED]
== Concurrency: 8 threads, 2 days each, emp-3 has 12.0 CASUAL for 2027 ==
   6 ok, 2 rejected
   emp-3 CASUAL 2027: entitled 12.0, approved 0.0, pending 12.0, available 0.0
```

### Walkthrough

- L-1 aur L-2 dono PENDING: entitled 12, pending 5, available 7. Apply pe hi reserve ho gaya.
- emp-1 ki apni leave pe approve: `NotAllowedException`. emp-2 peer hai, manager nahi: wo bhi mana. mgr-1 approve karta hai.
- L-2 reject hua: approved 3, pending 0, available 9. Koi release code nahi chala, status badla aur formula ne baaki kiya.
- Rejected L-2 ko approve karne ki koshish: `REJECTED -> APPROVED is not allowed`.
- L-3 wahi dates (21–22 Dec) dobara: allowed, kyunki rejected leave dates block nahi karti. Pending L-3 cancel hua.
- mgr-1 ka koi manager nahi: apply hi reject.
- Mon 14 Dec 09:00: L-1 aaj se shuru hai, cancel too late. L-4 (Thu 24) abhi aage hai, toh emp-2 cancel kar sakta hai, emp-1 nahi. SICK balance 9.0 se wapas 10.0.
- Concurrency: `6 ok, 2 rejected`, pending 12.0, available 0.0. Lock hata do toh kisi run mein 7 ya 8 "ok" aur negative balance dikh sakta hai.

::: tip
Interviewer poochta hai "manager chhutti pe ho toh?": jawab hai delegation, `ApproverResolver` interface jo `managerId` ki jagah "aaj kaun approve kar sakta hai" batata hai. Abhi seedha `managerId` kaafi hai; interface tab nikaalo jab requirement sach mein aaye ([mc-03](#/topic/mc-03) ka "design for the next level, code for this one").
:::

## Level 4: half-days, overlaps, attendance report

::: interview
"Log half-day leave bhi lete hain, subah ki ya shaam ki. Aur hamare paas attendance punches hain, check-in aur check-out. Ek report chahiye: kisi employee ke har din ka status, ek date range ke liye. Present, leave, half-day leave, absent, holiday, weekend."
:::

### Kya badla aur kyun

1. **`DayPart` enum: FULL, FIRST_HALF, SECOND_HALF**, har ek kitne half-days ka hai (2, 1, 1) aur `overlaps(other)`: FULL sabse takrata hai, do alag halves nahi takrate. Half-day leave sirf ek din ki ho sakti hai (`from == to`), warna `ValidationException`. Level 2 ka `Days(halves)` ab kaam aaya: half-day leave bas `new Days(part.halves)` hai, balance code ko pata bhi nahi chala.
2. **Purani API bachi.** `apply(emp, type, from, to)` wahi hai aur andar `DayPart.FULL` ke saath naya `apply(..., part)` bulata hai. Level 1–3 ke callers ka ek bhi character nahi badla.
3. **Overlap ab do sharton pe:** ek working day share ho **aur** parts takrayein. Subah CASUAL + shaam SICK same din: theek. Do subah (type kuch bhi ho): clash. Half-day sirf ek din ka hai, isliye ye check exact hai.
4. **Attendance usi account mein.** `Session(in, out)` records, time order mein. `punchIn`: future nahi, pichhla session band ho, time order mein. `punchOut`: koi open session ho aur out > in. Session immutable hai; punch-out pe naya `Session` replace hota hai. Sab usi per-employee lock ke peeche.
5. **Report status ko store nahi karta, derive karta hai**, punches aur approved leaves se. Rules ek method (`statusOn`) mein, upar se neeche pehla match jeetta hai:

| Kram | Shart | Status |
|---|---|---|
| 1 | Calendar ka weekend | WEEKEND (us din kaam kiya ho tab bhi; comp-off ek extension hai) |
| 2 | Calendar ka holiday | HOLIDAY |
| 3 | Approved leave dono halves cover kare | ON_LEAVE |
| 4 | Approved half-day leave, aur kaam >= 2h (aadhe din ka aadha rule) | HALF_DAY_LEAVE |
| 5 | Approved half-day leave, kaam < 2h | ABSENT |
| 6 | Koi leave nahi, kaam >= 4h | PRESENT |
| 7 | Baaki sab | ABSENT |

Aur teen chhote rules jo bolke tay karo: sirf APPROVED leave gini jaati hai (pending leave wala din ABSENT hai jab tak approve na ho); bina punch-out wala session 0 ginta hai (regularisation request ek extension hai); raat ki shift punch-in wale din ki hai. Report aaj tak hi ban sakti hai, future ke din "ABSENT" dikhana jhooth hoga.

`Days`, `LeavePolicy`, `WorkCalendar` (bas do chhote methods `isWeekend`/`isHoliday` jude), `LeaveStatus`, `Balance` aur approve/reject/cancel Level 3 jaise hain. Level 3 ka threaded demo yahan dohraya nahi; lock wahi hai.

```java run
import java.time.*;
import java.time.format.DateTimeFormatter;
import java.time.temporal.ChronoUnit;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicLong;

public class Main {

    static final class ValidationException extends RuntimeException { ValidationException(String message) { super(message); } }
    static final class OverlapException extends RuntimeException { OverlapException(String message) { super(message); } }
    static final class InsufficientBalanceException extends RuntimeException { InsufficientBalanceException(String message) { super(message); } }
    static final class NotAllowedException extends RuntimeException { NotAllowedException(String message) { super(message); } }
    static final class InvalidTransitionException extends RuntimeException { InvalidTransitionException(String message) { super(message); } }

    record Days(int halves) implements Comparable<Days> {
        static final Days ZERO = new Days(0);
        static Days of(int whole) { return new Days(whole * 2); }
        Days plus(Days o) { return new Days(halves + o.halves); }
        Days minus(Days o) { return new Days(halves - o.halves); }
        Days times(long n) { return new Days(Math.toIntExact(halves * n)); }
        @Override public int compareTo(Days o) { return Integer.compare(halves, o.halves); }
        @Override public String toString() {
            int abs = Math.abs(halves);
            return (halves < 0 ? "-" : "") + abs / 2 + (abs % 2 == 1 ? ".5" : ".0");
        }
    }

    enum LeaveType { CASUAL, SICK, EARNED }

    /** Level 4: which part of a day a leave covers. Two parts clash unless they are different halves. */
    enum DayPart {
        FULL(2), FIRST_HALF(1), SECOND_HALF(1);

        final int halves;
        DayPart(int halves) { this.halves = halves; }

        boolean overlaps(DayPart other) { return this == FULL || other == FULL || this == other; }
    }

    enum DayStatus { PRESENT, HALF_DAY_LEAVE, ON_LEAVE, ABSENT, HOLIDAY, WEEKEND }

    /** Level 3: a request has a lifecycle. PENDING and APPROVED hold balance; the end states do not. */
    enum LeaveStatus {
        PENDING, APPROVED, REJECTED, CANCELLED;

        boolean holdsBalance() { return this == PENDING || this == APPROVED; }

        boolean canMoveTo(LeaveStatus next) {
            return switch (this) {
                case PENDING -> next == APPROVED || next == REJECTED || next == CANCELLED;
                case APPROVED -> next == CANCELLED;
                case REJECTED, CANCELLED -> false;
            };
        }
    }

    record LeavePolicy(Map<LeaveType, Days> yearlyQuota, Days earnedPerMonth) {
        LeavePolicy {
            if (!yearlyQuota.containsKey(LeaveType.CASUAL) || !yearlyQuota.containsKey(LeaveType.SICK))
                throw new ValidationException("CASUAL and SICK need a yearly quota");
            yearlyQuota = Collections.unmodifiableMap(new EnumMap<>(yearlyQuota));
            Objects.requireNonNull(earnedPerMonth, "earnedPerMonth");
        }

        Days entitlement(Employee e, LeaveType type, int year, LocalDate today) {
            if (year < e.joinedOn().getYear()) return Days.ZERO;
            if (type != LeaveType.EARNED) return yearlyQuota.get(type);
            LocalDate start = LocalDate.of(year, 1, 1);
            if (e.joinedOn().isAfter(start)) start = e.joinedOn();
            LocalDate end = LocalDate.of(year + 1, 1, 1);
            if (today.isBefore(end)) end = today;
            if (!end.isAfter(start)) return Days.ZERO;
            return earnedPerMonth.times(ChronoUnit.MONTHS.between(start, end));
        }
    }

    static final class WorkCalendar {
        private final ZoneId zone;
        private final Set<DayOfWeek> weekend;
        private final Set<LocalDate> holidays;

        WorkCalendar(ZoneId zone, Set<DayOfWeek> weekend, Set<LocalDate> holidays) {
            this.zone = Objects.requireNonNull(zone, "zone");
            if (weekend.size() >= 7) throw new ValidationException("At least one working day per week is needed");
            this.weekend = weekend.isEmpty() ? EnumSet.noneOf(DayOfWeek.class) : EnumSet.copyOf(weekend);
            this.holidays = Set.copyOf(holidays);
        }

        ZoneId zone() { return zone; }

        boolean isWeekend(LocalDate d) { return weekend.contains(d.getDayOfWeek()); }
        boolean isHoliday(LocalDate d) { return holidays.contains(d); }
        boolean isWorkingDay(LocalDate d) { return !isWeekend(d) && !isHoliday(d); }

        List<LocalDate> workingDays(LocalDate from, LocalDate to) {
            if (to.isBefore(from)) return List.of();
            return from.datesUntil(to.plusDays(1)).filter(this::isWorkingDay).toList();
        }
    }

    record Employee(String id, LocalDate joinedOn, String managerId) {}

    /** Level 3: status changes, so the request is a class now. Guarded by its employee's account lock. */
    static final class LeaveRequest {
        final String id;
        final String employeeId;
        final LeaveType type;
        final LocalDate from, to;
        final DayPart part;
        final SortedMap<Integer, Days> daysByYear;
        final Instant appliedAt;
        LeaveStatus status = LeaveStatus.PENDING;
        String decidedBy;

        LeaveRequest(String id, String employeeId, LeaveType type, LocalDate from, LocalDate to, DayPart part,
                     SortedMap<Integer, Days> daysByYear, Instant appliedAt) {
            this.id = id; this.employeeId = employeeId; this.type = type; this.from = from; this.to = to;
            this.part = part; this.daysByYear = daysByYear; this.appliedAt = appliedAt;
        }

        boolean covers(LocalDate d) { return !d.isBefore(from) && !d.isAfter(to); }

        Days days() { return daysByYear.values().stream().reduce(Days.ZERO, Days::plus); }
    }

    /** One check-in/check-out pair; out is null while the employee is still punched in. */
    record Session(Instant in, Instant out) {}

    record DayReport(LocalDate date, DayStatus status, Duration worked) {}

    static final class EmployeeAccount {
        final Employee employee;
        final List<LeaveRequest> requests = new ArrayList<>();
        final List<Session> sessions = new ArrayList<>();      // in time order
        EmployeeAccount(Employee employee) { this.employee = employee; }
    }

    record Balance(Days entitled, Days approved, Days pending) {
        Days available() { return entitled.minus(approved).minus(pending); }
        @Override public String toString() {
            return "entitled " + entitled + ", approved " + approved + ", pending " + pending + ", available " + available();
        }
    }

    static final class LeaveService {
        private final Clock clock;
        private final WorkCalendar calendar;
        private final LeavePolicy policy;
        private final Duration minWorkForPresent;
        private final Map<String, EmployeeAccount> accounts = new ConcurrentHashMap<>();
        private final Map<String, LeaveRequest> byId = new ConcurrentHashMap<>();
        private final AtomicLong seq = new AtomicLong();

        LeaveService(Clock clock, WorkCalendar calendar, LeavePolicy policy, Duration minWorkForPresent) {
            this.clock = Objects.requireNonNull(clock, "clock");
            this.calendar = Objects.requireNonNull(calendar, "calendar");
            this.policy = Objects.requireNonNull(policy, "policy");
            this.minWorkForPresent = Objects.requireNonNull(minWorkForPresent, "minWorkForPresent");
        }

        void addEmployee(Employee e) { accounts.put(e.id(), new EmployeeAccount(e)); }

        LocalDate today() { return LocalDate.ofInstant(clock.instant(), calendar.zone()); }

        LeaveRequest apply(String employeeId, LeaveType type, LocalDate from, LocalDate to) {
            return apply(employeeId, type, from, to, DayPart.FULL);
        }

        LeaveRequest apply(String employeeId, LeaveType type, LocalDate from, LocalDate to, DayPart part) {
            EmployeeAccount acc = account(employeeId);
            if (acc.employee.managerId() == null) throw new ValidationException(employeeId + " has no manager to approve leave");
            Objects.requireNonNull(type, "type");
            Objects.requireNonNull(from, "from");
            Objects.requireNonNull(to, "to");
            Objects.requireNonNull(part, "part");
            if (to.isBefore(from)) throw new ValidationException("End " + to + " is before start " + from);
            if (part != DayPart.FULL && !from.equals(to)) throw new ValidationException("A half-day leave must be a single day");
            SortedMap<Integer, Days> byYear = new TreeMap<>();
            for (LocalDate day : calendar.workingDays(from, to)) byYear.merge(day.getYear(), new Days(part.halves), Days::plus);
            if (byYear.isEmpty()) throw new ValidationException("No working days between " + from + " and " + to);

            synchronized (acc) {   // check overlap + balance and reserve, as one step per employee
                for (LeaveRequest r : acc.requests) {
                    if (!r.status.holdsBalance() || !r.part.overlaps(part)) continue;   // morning + afternoon is fine
                    LocalDate shared = firstSharedWorkingDay(r, from, to);
                    if (shared != null) throw new OverlapException("Overlaps " + r.id + " on " + show(shared));
                }
                for (var e : byYear.entrySet()) {
                    Days available = balance(acc, type, e.getKey()).available();
                    if (e.getValue().compareTo(available) > 0)
                        throw new InsufficientBalanceException("Not enough " + type + " for " + e.getKey()
                                + ": balance " + available + ", requested " + e.getValue());
                }
                LeaveRequest r = new LeaveRequest("L-" + seq.incrementAndGet(), employeeId, type, from, to, part,
                        Collections.unmodifiableSortedMap(byYear), clock.instant());
                acc.requests.add(r);       // PENDING: the balance is reserved from now on
                byId.put(r.id, r);
                return r;
            }
        }

        void approve(String requestId, String approverId) { decide(requestId, approverId, LeaveStatus.APPROVED); }

        void reject(String requestId, String approverId) { decide(requestId, approverId, LeaveStatus.REJECTED); }

        private void decide(String requestId, String approverId, LeaveStatus outcome) {
            LeaveRequest r = request(requestId);
            EmployeeAccount acc = account(r.employeeId);
            synchronized (acc) {
                if (r.employeeId.equals(approverId)) throw new NotAllowedException(approverId + " cannot decide their own leave");
                if (!Objects.equals(acc.employee.managerId(), approverId))
                    throw new NotAllowedException(approverId + " is not the manager of " + r.employeeId);
                move(r, outcome);
                r.decidedBy = approverId;
            }
        }

        /** The employee cancels: a pending leave any time, an approved one only before its first day. */
        void cancel(String requestId, String byEmployeeId) {
            LeaveRequest r = request(requestId);
            EmployeeAccount acc = account(r.employeeId);
            synchronized (acc) {
                if (!r.employeeId.equals(byEmployeeId)) throw new NotAllowedException("Only " + r.employeeId + " can cancel " + r.id);
                if (r.status == LeaveStatus.APPROVED && !today().isBefore(r.from))
                    throw new InvalidTransitionException(r.id + " started on " + show(r.from) + ", too late to cancel");
                move(r, LeaveStatus.CANCELLED);
            }
        }

        Balance balance(String employeeId, LeaveType type, int year) {
            EmployeeAccount acc = account(employeeId);
            synchronized (acc) { return balance(acc, type, year); }
        }

        /** Derived from the requests every time: nothing to "release" by hand on reject or cancel. */
        private Balance balance(EmployeeAccount acc, LeaveType type, int year) {
            Days approved = Days.ZERO, pending = Days.ZERO;
            for (LeaveRequest r : acc.requests) {
                if (r.type != type) continue;
                Days d = r.daysByYear.getOrDefault(year, Days.ZERO);
                if (r.status == LeaveStatus.APPROVED) approved = approved.plus(d);
                if (r.status == LeaveStatus.PENDING) pending = pending.plus(d);
            }
            return new Balance(policy.entitlement(acc.employee, type, year, today()), approved, pending);
        }

        void punchIn(String employeeId, Instant at) {
            EmployeeAccount acc = account(employeeId);
            synchronized (acc) {
                checkNotFuture(at);
                Session last = acc.sessions.isEmpty() ? null : acc.sessions.get(acc.sessions.size() - 1);
                if (last != null && last.out() == null)
                    throw new ValidationException(employeeId + " is already punched in since " + showTime(last.in()));
                if (last != null && at.isBefore(last.out())) throw new ValidationException("Punches must come in time order");
                acc.sessions.add(new Session(at, null));
            }
        }

        void punchOut(String employeeId, Instant at) {
            EmployeeAccount acc = account(employeeId);
            synchronized (acc) {
                checkNotFuture(at);
                int last = acc.sessions.size() - 1;
                if (last < 0 || acc.sessions.get(last).out() != null) throw new ValidationException(employeeId + " is not punched in");
                Session open = acc.sessions.get(last);
                if (!at.isAfter(open.in()))
                    throw new ValidationException("Punch-out " + showTime(at) + " is not after punch-in " + showTime(open.in()));
                acc.sessions.set(last, new Session(open.in(), at));
            }
        }

        /** One line per date. Only APPROVED leave counts; an open session (no punch-out) counts as zero. */
        List<DayReport> report(String employeeId, LocalDate from, LocalDate to) {
            EmployeeAccount acc = account(employeeId);
            if (to.isBefore(from)) throw new ValidationException("End " + to + " is before start " + from);
            if (to.isAfter(today())) throw new ValidationException("Report must end by today (" + show(today()) + ")");
            synchronized (acc) {
                Map<LocalDate, Duration> worked = new HashMap<>();
                for (Session s : acc.sessions) {
                    if (s.out() == null) continue;
                    LocalDate day = LocalDate.ofInstant(s.in(), calendar.zone());   // a shift belongs to its punch-in date
                    worked.merge(day, Duration.between(s.in(), s.out()), Duration::plus);
                }
                List<DayReport> out = new ArrayList<>();
                for (LocalDate day = from; !day.isAfter(to); day = day.plusDays(1)) {
                    Duration w = worked.getOrDefault(day, Duration.ZERO);
                    out.add(new DayReport(day, statusOn(acc, day, w), w));
                }
                return out;
            }
        }

        private DayStatus statusOn(EmployeeAccount acc, LocalDate day, Duration worked) {
            if (calendar.isWeekend(day)) return DayStatus.WEEKEND;
            if (calendar.isHoliday(day)) return DayStatus.HOLIDAY;
            int leaveHalves = 0;
            for (LeaveRequest r : acc.requests)
                if (r.status == LeaveStatus.APPROVED && r.covers(day)) leaveHalves += r.part.halves;
            if (leaveHalves >= 2) return DayStatus.ON_LEAVE;
            if (leaveHalves == 1)    // the other half needs half the usual hours
                return worked.compareTo(minWorkForPresent.dividedBy(2)) >= 0 ? DayStatus.HALF_DAY_LEAVE : DayStatus.ABSENT;
            return worked.compareTo(minWorkForPresent) >= 0 ? DayStatus.PRESENT : DayStatus.ABSENT;
        }

        private void checkNotFuture(Instant at) {
            Objects.requireNonNull(at, "at");
            if (at.isAfter(clock.instant())) throw new ValidationException("Punch " + showTime(at) + " is in the future");
        }

        private void move(LeaveRequest r, LeaveStatus next) {
            if (!r.status.canMoveTo(next)) throw new InvalidTransitionException(r.id + ": " + r.status + " -> " + next + " is not allowed");
            r.status = next;
        }

        private LocalDate firstSharedWorkingDay(LeaveRequest r, LocalDate from, LocalDate to) {
            LocalDate start = r.from.isAfter(from) ? r.from : from;
            LocalDate end = r.to.isBefore(to) ? r.to : to;
            List<LocalDate> shared = calendar.workingDays(start, end);
            return shared.isEmpty() ? null : shared.get(0);
        }

        private LeaveRequest request(String id) {
            LeaveRequest r = id == null ? null : byId.get(id);
            if (r == null) throw new NoSuchElementException("No leave request " + id);
            return r;
        }

        private EmployeeAccount account(String employeeId) {
            EmployeeAccount acc = employeeId == null ? null : accounts.get(employeeId);
            if (acc == null) throw new NoSuchElementException("No employee " + employeeId);
            return acc;
        }
    }

    static final class MutableClock extends Clock {
        private volatile Instant now;
        private final ZoneId zone;

        MutableClock(Instant start, ZoneId zone) { this.now = start; this.zone = zone; }

        void set(Instant t) { now = t; }

        @Override public ZoneId getZone() { return zone; }
        @Override public Clock withZone(ZoneId z) { return new MutableClock(now, z); }
        @Override public Instant instant() { return now; }
    }

    static final ZoneId IST = ZoneId.of("Asia/Kolkata");
    static final DateTimeFormatter DAY = DateTimeFormatter.ofPattern("EEE dd MMM", Locale.ENGLISH);
    static final DateTimeFormatter TIME = DateTimeFormatter.ofPattern("EEE dd MMM HH:mm", Locale.ENGLISH);

    static MutableClock clock;
    static LeaveService leaves;

    static LocalDate d(String iso) { return LocalDate.parse(iso); }
    static Instant at(String localDateTime) { return LocalDateTime.parse(localDateTime).atZone(IST).toInstant(); }
    static String show(LocalDate date) { return DAY.format(date); }
    static String showTime(Instant t) { return TIME.format(t.atZone(IST)); }

    static void now(String localDateTime) {
        clock.set(at(localDateTime));
        System.out.println("-- now " + showTime(clock.instant()));
    }

    static String apply(String emp, LeaveType type, String day, DayPart part) {
        try {
            LeaveRequest r = leaves.apply(emp, type, d(day), d(day), part);
            System.out.printf("   %s %s %-6s %s %-11s %s days%n", r.id, emp, type, show(r.from), part, r.days());
            return r.id;
        } catch (RuntimeException e) {
            System.out.println("   " + emp + " " + type + " " + show(d(day)) + " " + part + ": "
                    + e.getClass().getSimpleName() + " - " + e.getMessage());
            return null;
        }
    }

    static void act(String label, Runnable action) {
        try {
            action.run();
        } catch (RuntimeException e) {
            System.out.println("   " + label + ": " + e.getClass().getSimpleName() + " - " + e.getMessage());
        }
    }

    static void shift(String emp, String day, String in, String out) {
        leaves.punchIn(emp, at(day + "T" + in));
        if (out != null) leaves.punchOut(emp, at(day + "T" + out));
    }

    public static void main(String[] args) {
        clock = new MutableClock(Instant.EPOCH, IST);
        WorkCalendar calendar = new WorkCalendar(IST, EnumSet.of(DayOfWeek.SATURDAY, DayOfWeek.SUNDAY),
                Set.of(d("2026-12-25"), d("2027-01-01")));
        LeavePolicy policy = new LeavePolicy(Map.of(LeaveType.CASUAL, Days.of(12), LeaveType.SICK, Days.of(10)), new Days(3));
        leaves = new LeaveService(clock, calendar, policy, Duration.ofHours(4));
        leaves.addEmployee(new Employee("mgr-1", d("2020-01-06"), null));
        leaves.addEmployee(new Employee("emp-1", d("2024-03-01"), "mgr-1"));

        now("2026-12-11T10:00");
        System.out.println("== Half days ==");
        String l1 = apply("emp-1", LeaveType.CASUAL, "2026-12-15", DayPart.FIRST_HALF);
        apply("emp-1", LeaveType.SICK, "2026-12-15", DayPart.FIRST_HALF);          // two mornings: clash
        String l2 = apply("emp-1", LeaveType.CASUAL, "2026-12-16", DayPart.FULL);
        String l3 = apply("emp-1", LeaveType.SICK, "2026-12-17", DayPart.FIRST_HALF);
        String l4 = apply("emp-1", LeaveType.CASUAL, "2026-12-17", DayPart.SECOND_HALF);  // morning + afternoon: fine
        apply("emp-1", LeaveType.CASUAL, "2026-12-19", DayPart.FIRST_HALF);         // Saturday: 0 days
        apply("emp-1", LeaveType.CASUAL, "2026-12-24", DayPart.FULL);               // stays PENDING
        act("Wed-Thu full", () -> leaves.apply("emp-1", LeaveType.CASUAL, d("2026-12-16"), d("2026-12-17")));
        act("half over 2 days", () -> leaves.apply("emp-1", LeaveType.CASUAL, d("2026-12-21"), d("2026-12-22"), DayPart.FIRST_HALF));
        act("self-approve", () -> leaves.approve(l1, "emp-1"));
        for (String id : List.of(l1, l2, l3, l4)) leaves.approve(id, "mgr-1");
        System.out.println("   CASUAL 2026: " + leaves.balance("emp-1", LeaveType.CASUAL, 2026));
        System.out.println("   SICK   2026: " + leaves.balance("emp-1", LeaveType.SICK, 2026));

        now("2026-12-28T10:00");
        System.out.println("== Punches ==");
        shift("emp-1", "2026-12-14", "09:30", "18:00");
        shift("emp-1", "2026-12-15", "13:30", "18:15");                  // morning was leave
        shift("emp-1", "2026-12-18", "09:00", "11:00");
        shift("emp-1", "2026-12-18", "11:30", "13:30");                  // exactly 4h in total
        shift("emp-1", "2026-12-19", "10:00", "14:00");                  // a Saturday
        leaves.punchIn("emp-1", at("2026-12-21T10:00"));
        act("out before in", () -> leaves.punchOut("emp-1", at("2026-12-21T09:00")));
        leaves.punchOut("emp-1", at("2026-12-21T12:30"));
        act("out twice", () -> leaves.punchOut("emp-1", at("2026-12-21T13:00")));
        shift("emp-1", "2026-12-23", "09:15", null);                     // forgot to punch out
        act("future punch", () -> leaves.punchIn("emp-1", at("2026-12-28T11:00")));
        act("next punch-in", () -> leaves.punchIn("emp-1", at("2026-12-28T09:00")));

        System.out.println("== Report emp-1, Mon 14 Dec -> Fri 25 Dec ==");
        Map<DayStatus, Integer> totals = new EnumMap<>(DayStatus.class);
        for (DayReport r : leaves.report("emp-1", d("2026-12-14"), d("2026-12-25"))) {
            System.out.printf("   %s  %-14s worked %dh%02dm%n", show(r.date()), r.status(),
                    r.worked().toHours(), r.worked().toMinutesPart());
            totals.merge(r.status(), 1, Integer::sum);
        }
        System.out.println("   " + totals);
        act("report into the future", () -> leaves.report("emp-1", d("2026-12-14"), d("2026-12-31")));
    }
}
```

```output
-- now Fri 11 Dec 10:00
== Half days ==
   L-1 emp-1 CASUAL Tue 15 Dec FIRST_HALF  0.5 days
   emp-1 SICK Tue 15 Dec FIRST_HALF: OverlapException - Overlaps L-1 on Tue 15 Dec
   L-2 emp-1 CASUAL Wed 16 Dec FULL        1.0 days
   L-3 emp-1 SICK   Thu 17 Dec FIRST_HALF  0.5 days
   L-4 emp-1 CASUAL Thu 17 Dec SECOND_HALF 0.5 days
   emp-1 CASUAL Sat 19 Dec FIRST_HALF: ValidationException - No working days between 2026-12-19 and 2026-12-19
   L-5 emp-1 CASUAL Thu 24 Dec FULL        1.0 days
   Wed-Thu full: OverlapException - Overlaps L-2 on Wed 16 Dec
   half over 2 days: ValidationException - A half-day leave must be a single day
   self-approve: NotAllowedException - emp-1 cannot decide their own leave
   CASUAL 2026: entitled 12.0, approved 2.0, pending 1.0, available 9.0
   SICK   2026: entitled 10.0, approved 0.5, pending 0.0, available 9.5
-- now Mon 28 Dec 10:00
== Punches ==
   out before in: ValidationException - Punch-out Mon 21 Dec 09:00 is not after punch-in Mon 21 Dec 10:00
   out twice: ValidationException - emp-1 is not punched in
   future punch: ValidationException - Punch Mon 28 Dec 11:00 is in the future
   next punch-in: ValidationException - emp-1 is already punched in since Wed 23 Dec 09:15
== Report emp-1, Mon 14 Dec -> Fri 25 Dec ==
   Mon 14 Dec  PRESENT        worked 8h30m
   Tue 15 Dec  HALF_DAY_LEAVE worked 4h45m
   Wed 16 Dec  ON_LEAVE       worked 0h00m
   Thu 17 Dec  ON_LEAVE       worked 0h00m
   Fri 18 Dec  PRESENT        worked 4h00m
   Sat 19 Dec  WEEKEND        worked 4h00m
   Sun 20 Dec  WEEKEND        worked 0h00m
   Mon 21 Dec  ABSENT         worked 2h30m
   Tue 22 Dec  ABSENT         worked 0h00m
   Wed 23 Dec  ABSENT         worked 0h00m
   Thu 24 Dec  ABSENT         worked 0h00m
   Fri 25 Dec  HOLIDAY        worked 0h00m
   {PRESENT=2, HALF_DAY_LEAVE=1, ON_LEAVE=2, ABSENT=4, HOLIDAY=1, WEEKEND=2}
   report into the future: ValidationException - Report must end by today (Mon 28 Dec)
```

### Walkthrough

- L-1 Tue 15 FIRST_HALF CASUAL, phir SICK FIRST_HALF same din: type alag hai par dono subah, clash.
- Thu 17 pe SICK subah + CASUAL shaam: dono pass. Report mein dono halves approved, isliye ON_LEAVE.
- Wed–Thu full leave L-2 (Wed 16) se takrayi. Saturday ki half-day: 0 working days, Level 1 ka rule. Do din ki half-day: reject.
- Balance: CASUAL approved 0.5 + 1.0 + 0.5 = 2.0, pending L-5 ka 1.0, available 9.0. SICK 0.5.
- Tue 15: subah leave, 13:30–18:15 = 4h45m >= 2h, HALF_DAY_LEAVE.
- Fri 18: 2h + 2h = exactly 4h. Rule `>= 4h` hai, toh PRESENT. Boundary ka case jaan-boojh ke daala.
- Sat 19 ko 4 ghante kaam kiya, phir bhi WEEKEND. Mon 21: 2h30m, ABSENT. Tue 22: koi punch nahi, ABSENT.
- Wed 23: punch-in 09:15, punch-out nahi. Session 0 gina, ABSENT. Aur Mon 28 ka punch-in reject hua kyunki Wed wala session abhi khula hai; ye exactly wo jagah hai jahan regularisation flow chahiye.
- Thu 24 ki leave PENDING hai, isliye ABSENT. Fri 25 HOLIDAY.
- Totals `EnumMap` se, isliye enum ke order mein print hote hain, HashMap ke random order mein nahi.

::: warn
Do classic bugs. Pehla: half-day ko `0.5` `double` mein jodna aur `leaveDays == 1.0` se "full day" check karna. Doosra: overlap sirf dates se check karna, parts se nahi, jisse subah + shaam ki leave galat reject hoti hai (ya ulta, parts check karo aur date bhool jaao). Dono ke liye ek hi jawab: half-day units integer mein, aur overlap = shared working day **AND** parts overlap.
:::

## Follow-up: year-end carry forward

::: interview
"Saal khatam ho raha hai. EARNED leave maximum 30 din aage jaayegi, baaki lapse. CASUAL aur SICK poori lapse. Kaise karoge?"
:::

CASUAL/SICK ke liye kuch karna hi nahi: entitlement har saal ka alag hai (Level 2), toh purane saal ka bacha hua apne aap kisi saal mein nahi gina jaata. EARNED ke liye ek **year-end job**:

- Saal khatam hone ke baad hi chale (`Clock` se check): 31 Dec 23:00 pe chalaya toh reject, kyunki us din ki leave abhi bhi lag sakti hai.
- `carried = min(closing, cap)`, `lapsed = closing - carried`. Closing negative ho (advance mein leave li) toh wo debt ki tarah aage jaata hai, lapse nahi.
- **Idempotent**: result `(employee, year)` key pe store hota hai. Job retry ho ya do baar chale, carry forward do baar credit nahi hota. Ye wahi idea hai jo scale pe "exactly once" ke liye chahiye ([hld-17](#/topic/hld-17)).
- Policy mein ek line badalti hai: `EARNED(year) = carriedInto(year) + accrual(year)`. Baaki balance, reservation aur year split code wahi.

```java run
import java.time.*;
import java.util.*;

public class Main {

    record Days(int halves) implements Comparable<Days> {
        static final Days ZERO = new Days(0);
        static Days of(int whole) { return new Days(whole * 2); }
        Days plus(Days o) { return new Days(halves + o.halves); }
        Days minus(Days o) { return new Days(halves - o.halves); }
        Days times(long n) { return new Days(Math.toIntExact(halves * n)); }
        static Days min(Days a, Days b) { return a.compareTo(b) <= 0 ? a : b; }
        @Override public int compareTo(Days o) { return Integer.compare(halves, o.halves); }
        @Override public String toString() {
            int abs = Math.abs(halves);
            return (halves < 0 ? "-" : "") + abs / 2 + (abs % 2 == 1 ? ".5" : ".0");
        }
    }

    record CarryForward(String employeeId, int year, Days closing, Days carried, Days lapsed) {}

    /** Runs once per (employee, year) after the year ends. A second run returns the stored result. */
    static final class YearEndJob {
        private final Clock clock;
        private final Days cap;
        private final Map<String, CarryForward> done = new TreeMap<>();

        YearEndJob(Clock clock, Days cap) { this.clock = clock; this.cap = cap; }

        synchronized CarryForward close(String employeeId, int year, Days closingEarned) {
            if (!LocalDate.now(clock).isAfter(LocalDate.of(year, 12, 31)))
                throw new IllegalStateException("Year " + year + " is not over yet");
            return done.computeIfAbsent(employeeId + ":" + year, k -> {
                Days carried = Days.min(closingEarned, cap);    // a negative closing carries over as a debt
                return new CarryForward(employeeId, year, closingEarned, carried, closingEarned.minus(carried));
            });
        }

        /** Opening EARNED balance of the next year: what was carried in. */
        Days carriedInto(String employeeId, int year) {
            CarryForward cf = done.get(employeeId + ":" + (year - 1));
            return cf == null ? Days.ZERO : cf.carried();
        }
    }

    public static void main(String[] args) {
        ZoneId ist = ZoneId.of("Asia/Kolkata");
        Clock dec31 = Clock.fixed(LocalDateTime.parse("2026-12-31T23:00").atZone(ist).toInstant(), ist);
        try {
            new YearEndJob(dec31, Days.of(30)).close("emp-1", 2026, Days.of(42));
        } catch (IllegalStateException e) {
            System.out.println("Dec 31 23:00: " + e.getMessage());
        }

        Clock jan1 = Clock.fixed(LocalDateTime.parse("2027-01-01T00:30").atZone(ist).toInstant(), ist);
        YearEndJob job = new YearEndJob(jan1, Days.of(30));
        Map<String, Days> closing = new LinkedHashMap<>();
        closing.put("emp-1", new Days(85));   // 42.5
        closing.put("emp-2", new Days(33));   // 16.5
        closing.put("emp-3", Days.of(30));    // exactly the cap
        closing.put("emp-4", Days.of(-1));    // took one day in advance
        for (var e : closing.entrySet()) {
            CarryForward cf = job.close(e.getKey(), 2026, e.getValue());
            System.out.printf("%s closing %5s  carried %5s  lapsed %5s%n", cf.employeeId(), cf.closing(), cf.carried(), cf.lapsed());
        }
        CarryForward again = job.close("emp-1", 2026, new Days(85));
        System.out.println("emp-1 second run: carried " + again.carried() + " (stored result, not credited twice)");

        // EARNED for 2027 = carried in + 1.5 per completed month. On 15 Mar 2027: 2 completed months.
        Days accrued = new Days(3).times(2);
        System.out.println("emp-1 EARNED 2027 on 15 Mar: " + job.carriedInto("emp-1", 2027) + " carried + "
                + accrued + " accrued = " + job.carriedInto("emp-1", 2027).plus(accrued));
    }
}
```

```output
Dec 31 23:00: Year 2026 is not over yet
emp-1 closing  42.5  carried  30.0  lapsed  12.5
emp-2 closing  16.5  carried  16.5  lapsed   0.0
emp-3 closing  30.0  carried  30.0  lapsed   0.0
emp-4 closing  -1.0  carried  -1.0  lapsed   0.0
emp-1 second run: carried 30.0 (stored result, not credited twice)
emp-1 EARNED 2027 on 15 Mar: 30.0 carried + 3.0 accrued = 33.0
```

- emp-1 ka 42.5 closing: 30 aage, 12.5 lapse. emp-3 exactly cap pe: kuch lapse nahi (`min` boundary sahi).
- emp-4 ne ek din advance mein liya tha: -1.0 aage gaya, 2027 ke accrual se katega.
- Doosri baar chalaya toh stored result wapas aaya: 30.0, 60.0 nahi.
- 15 Mar 2027 ko EARNED = 30 carried + 2 poore mahine × 1.5 = 33.0.

::: note
Kuch companies lapse hone wale din encash karti hain (paise milte hain). Tab `lapsed` ko payroll event banao, aur amount `BigDecimal` mein, salary aur rounding rule ke saath. Leave ke din abhi bhi `Days` mein rahenge; paisa alag type hai.
:::

## What the interviewer grades

| Kya dekhte hain | Strong signal | Weak signal |
|---|---|---|
| Clarifying | Inclusive range, weekend/holiday, overlap ka matlab, 0-day range pooche | Seedha code, `DAYS.between` likh diya |
| Correctness | Working days calendar se, single-day leave = 1, year split sahi | Weekend charge, off-by-one, December ki leave poori 2026 mein |
| Number modelling | Half-day units `int` mein (ya `BigDecimal`), aur kyun bola | `double` balance, `== 0.5` |
| Seams | `WorkCalendar` object, injected `Clock`, policy as data | Static `DateUtil`, `LocalDate.now()` andar, quota hard-coded |
| Absorbing change | Purani `apply` signature bachi, balance formula derive hota raha | Har level pe service ka rewrite, alag balance counters |
| Concurrency | Check + reserve ek lock mein, per employee; guaranteed aggregate demo | "ConcurrentHashMap hai toh safe hai" |
| Edge cases | Self-approval, cancel on start day, two mornings, open punch, boundary 4h | Sirf happy path |
| Communication | Har rule (PRESENT ke ghante, pending leave) bol ke tay kiya | Rules code mein chhupe, poochne pe pata chale |

## Common mistakes

- `ChronoUnit.DAYS.between(from, to)` se leave ginna: end exclude, weekend include. Fri → Mon pe 3, jabki jawab 2 hai.
- Sirf weekend ya holiday wali range accept karna: 0 din ki leave reports aur approvals mein kachra banati hai.
- Overlap sirf `from`/`to` compare karke, sirf ek direction mein (`new.from` existing ke andar hai?) check karna: ek leave doosri ko poora gher le toh chhoot jaata hai. Sahi check: `a.from <= b.to && b.from <= a.to`, phir shared working days.
- Leave days `double` mein: 22/12 ka accrual 12 mahine baad 21.999999999999996.
- `Period.between(...).getMonths()` se accrual: saal ke baad 0 se ginti.
- Balance ek alag counter mein jo apply pe ghatta aur reject pe badhta hai: kisi ek raaste pe update bhoolo toh hamesha ke liye galat. Requests se derive karo.
- Pending leave ka balance reserve na karna: teen pending requests milke quota se zyada ho jaati hain, aur manager teeno approve kar deta hai.
- Manager check karna par self-approval nahi (ya ulta). Dono alag rules hain, dono test karo.
- Cancel rule mein `LocalDate.now()` ya UTC ka "aaj": IST mein raat 2 baje UTC abhi pichhla din hai.
- Attendance status store karna aur leave approve/cancel hone pe update bhool jaana. Report derive karo; scale pe store karna ho toh events se refresh karo.

## Scale follow-up: many companies, lakhs of employees

::: interview
"Ab ye SaaS hai: 2,000 companies, har ek ki alag holidays, weekends aur leave policy, kul 20 lakh employees. Payroll ko leave ka data chahiye. Kya badlega?"
:::

1. **Multi-tenant config.** `WorkCalendar` aur `LeavePolicy` ab `tenantId` (aur location) ke hisaab se DB mein config hain, code nahi. Service har request pe `calendarFor(tenant, location)` leta hai, jo cache se aata hai ([hld-13](#/topic/hld-13)). Data `tenant_id` pe partition ho ([hld-11](#/topic/hld-11)); ek badi company doosri ko slow na kare.
2. **Accrual: read pe compute ya scheduled job?** Read pe compute (hamara tareeka) simple hai aur hamesha fresh, par 20 lakh balances ki report ke liye har baar maths mehenga hai, aur auditors ko "kis din kitna credit hua" ka ledger chahiye. Isliye production mein ek **monthly accrual job** har employee ke liye ledger entry (`+1.5 EARNED, 2026-12`) likhta hai, idempotency key `(employee, type, month)` ke saath, taaki retry pe double credit na ho. Year-end carry forward bhi isi ka hissa hai. Ye [Distributed Job Scheduler](#/topic/hld-d17) wala design hai.
3. **Balance = ledger ka sum.** Har apply, reject, cancel, accrual, carry forward ek append-only ledger row hai; current balance ek cached projection. Apply pe reservation ek conditional update hai (`UPDATE balance SET pending = pending + :d WHERE available >= :d`), ya employee row pe `SELECT ... FOR UPDATE`. Ye hamare per-employee lock ka DB version hai ([sql-14](#/topic/sql-14), [sql-15](#/topic/sql-15)).
4. **Payroll ke liye events, outbox ke saath.** `LeaveApproved`, `LeaveCancelled`, `AttendanceFinalised` events Kafka pe ([hld-18](#/topic/hld-18)). Event aur DB change ek transaction mein likhne ke liye outbox pattern ([hld-19](#/topic/hld-19)), warna leave approve ho gayi aur payroll ko pata hi nahi chala. Payroll consumer event id se dedupe karta hai.
5. **Reporting tables alag.** "Is mahine team ke ABSENT din" jaisi queries OLTP tables pe nahi. Attendance events se ek `daily_attendance(tenant_id, employee_id, date, status, worked_minutes)` table bharo, index `(tenant_id, date)` aur `(employee_id, date)` pe ([sql-12](#/topic/sql-12)). Leave late approve ho toh us din ki row recompute: derive-on-read ka idea, bas materialised.
6. **Holiday list badli toh?** Pehle se apply hui leaves ke stored din galat ho jaate hain. Ek backfill job affected future leaves ke din dobara gine aur balance adjust kare, employee ko notify kare. Ye trade-off khud bolo: "din store kiye kyunki history stable chahiye, isliye config change pe backfill chahiye".

## Quick recap

- Pehle poocho: range inclusive? weekend/holiday gine? overlap ka matlab? 0-day range? "aaj" kis zone mein?
- Leave ke din = `WorkCalendar` ke working days in `[from, to]`. `DAYS.between` do bug ek saath deta hai.
- Overlap = shared working day (aur Level 4 se: parts bhi takrayein). Check aur insert ek per-employee lock mein.
- Din half-day units (`int`) mein. `double` accrual 12 mahine baad drift karta hai.
- EARNED accrual `ChronoUnit.MONTHS.between` se, Clock ke aaj tak, read pe compute. CASUAL/SICK saal ka quota.
- Saal ke paar wali leave per year split, har hissa apne saal ke balance se.
- Balance aur reservation derive karo: `entitled - approved - pending`. Reject/cancel pe sirf status badlo.
- Self-approval aur non-manager dono reject; approved leave sirf `today < from` tak cancel.
- Attendance report rules ek method mein, pehla match jeetta hai; sirf APPROVED leave ginti hai.

::: card
@q Fri 18 Dec se Mon 21 Dec ki leave. `ChronoUnit.DAYS.between` kya deta hai aur sahi jawab kya hai?
@a `DAYS.between` 3 deta hai: end exclude hai aur Sat–Sun gine gaye. `+1` karo toh 4. Sahi jawab 2 (Friday, Monday): inclusive range ke working days, calendar se.
:::

::: card
@q `WorkCalendar` static utility kyun nahi?
@a Weekend days aur holidays data hain, company aur location ke hisaab se badalte hain. Object inject karo toh tests mein koi bhi calendar pass ho sakta hai, aur multi-tenant pe bas ek aur calendar object. Same idea [mc-f01](#/topic/mc-f01) ke `BusinessCalendar` ka.
:::

::: card
@q Do leaves kab overlap karti hain (hamari definition)?
@a Jab dono active (PENDING/APPROVED) hon, ek working day share karein, aur Level 4 se unke day parts bhi takrayein (FULL sabse takrata hai, FIRST_HALF aur SECOND_HALF nahi). Sirf weekend share karna clash nahi.
:::

::: card
@q Leave days `double` mein kyun nahi?
@a Accrual jaise 22/12 per month `double` mein exact nahi: 12 mahine baad 21.999999999999996 aur `>= 22` false. Half-day units `int` mein rakho (1.5 = 3 halves), sab maths exact, aur 0.3 din represent hi nahi hota. `BigDecimal` bhi chalega.
:::

::: card
@q EARNED accrual 1.5 per completed month. 15 Jun ko join, aaj 11 Dec. Kitna?
@a `ChronoUnit.MONTHS.between(15 Jun, 11 Dec)` = 5 poore mahine = 7.5 din. 15 Dec ko chhatha mahina poora hoga, tab 9.0.
:::

::: card
@q Thu 31 Dec se Mon 4 Jan ki leave, 1 Jan holiday. Kaise charge hogi?
@a Split per year: 2026 = 1 din (31 Dec), 2027 = 1 din (4 Jan). Har hissa apne saal ke balance se check hota hai; kisi ek mein kami ho toh poori request reject.
:::

::: card
@q Pending leave ka balance reserve kaise kiya, bina alag counter ke?
@a Balance derive hota hai: `available = entitled - approved - pending`, sab requests ke status se. Apply pe PENDING request ban gayi toh reserve; reject/cancel pe status badla toh release. Koi `release()` call nahi jo bhool jaao.
:::

::: card
@q Do threads ek saath same employee ki leave apply karein toh kya bigad sakta hai, aur fix?
@a Dono balance padhte hain, dono ko kaafi dikhta hai, dono add karte hain: balance negative (lost update). Fix: overlap check, balance check aur insert ek `synchronized (account)` block mein, per employee. DB pe conditional update ya `SELECT ... FOR UPDATE`.
:::

::: card
@q Approved leave kab tak cancel ho sakti hai?
@a Jab tak `today < from`, aur "today" injected Clock se company zone mein. Start wale din bhi nahi, kyunki attendance aur payroll us din se shuru ho chuke. Pending leave kabhi bhi cancel.
:::

::: card
@q Attendance report mein status kaise tay hota hai?
@a Upar se pehla match: WEEKEND, HOLIDAY, approved leave dono halves → ON_LEAVE, half-day leave + >= 2h → HALF_DAY_LEAVE, koi leave nahi + >= 4h → PRESENT, baaki ABSENT. Sirf APPROVED leave, open session 0, shift punch-in ke din ki.
:::

::: card
@q Year-end carry forward job ko idempotent kaise banaya?
@a Result `(employee, year)` key pe store hota hai; dobara chale toh stored result lautata hai, credit dobara nahi. `carried = min(closing, cap)`, baaki lapse; negative closing debt ki tarah aage jaata hai. Job saal khatam hone ke baad hi chalta hai (Clock check).
:::

::: quiz
@q Sat–Sun weekend, koi holiday nahi. Leave Fri 18 Dec se Mon 21 Dec (dono inclusive). Kitne din charge honge?
@options
- 4
- 3
- 2
- 1
@answer 3
@explain Working days sirf Friday aur Monday hain. 3 `DAYS.between` ka jawab hai (end exclude, weekend include), 4 usme +1.
:::

::: quiz
@q 1.5 EARNED per completed month. Employee ne 15 Jun 2026 ko join kiya. Clock 11 Dec 2026 dikhata hai. Usne 5 din EARNED le liye hain. EARNED balance?
@options
- 2.5
- 4.0
- 7.5
- 3.25
@answer 1
@explain 15 Jun se 11 Dec tak 5 poore mahine = 7.5, minus 5 = 2.5. 4.0 tab hota jab clock 15 Dec pe hota (6 mahine = 9.0).
:::

::: quiz
@q CASUAL leave Thu 31 Dec 2026 se Mon 4 Jan 2027, 1 Jan holiday, split-per-year rule. Kya charge hoga?
@options
- 2026: 2 din
- 2027: 2 din
- 2026: 1, 2027: 2
- 2026: 1, 2027: 1
@answer 4
@explain 31 Dec (2026) aur 4 Jan (2027) hi working days hain: 1 Jan holiday, 2–3 Jan weekend. Har saal apne hisse ka balance deta hai.
:::

::: quiz
@q CASUAL: entitled 12, approved 3, pending 2. Manager pending wali 2 din ki leave reject karta hai. Available?
@options
- 7
- 9
- 10
- 12
@answer 2
@explain Reject se pending 0 ho gaya: 12 - 3 - 0 = 9. Balance derive hota hai, isliye kuch "release" nahi karna pada.
:::

::: quiz
@q Approved leave Mon 14 Dec se shuru hai. Employee Mon 14 Dec 09:00 ko cancel karta hai. Kya hoga?
@options
- CANCELLED, balance wapas
- CANCELLED, balance wapas nahi
- Reject: leave shuru ho chuki, `today < from` false hai
- Manager ki approval chahiye
@answer 3
@explain Rule hai approved leave sirf start date se pehle cancel ho. Start wale din `today == from`, isliye `InvalidTransitionException`.
:::

::: quiz
@q Tuesday ko FIRST_HALF leave approved hai. Punches 13:30–15:00. PRESENT ke liye 4h chahiye. Report mein Tuesday?
@options
- HALF_DAY_LEAVE
- ABSENT
- PRESENT
- ON_LEAVE
@answer 2
@explain Half-day leave wale din doosre half ke liye 2h (4h ka aadha) chahiye. 1h30m kam hai, toh ABSENT. 2h ya zyada hota toh HALF_DAY_LEAVE.
:::

::: quiz
@q emp ke paas 12 din available. 8 threads ek saath 2-2 din ki leave (alag hafte) apply karte hain, check + reserve per-employee lock mein. Kitne pass honge?
@options
- Hamesha 6
- 6 se 8, timing pe depend
- Hamesha 8
- Hamesha 1
@answer 1
@explain Lock ke saath har apply poora balance dekh ke reserve karta hai. 12 / 2 = 6 pass, 2 reject; kaun se 6, ye timing pe depend, par ginti pakki. Lock ke bina 6 se zyada pass ho sakte the.
:::
