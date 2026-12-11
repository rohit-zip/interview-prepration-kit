# Live feature: Expense Approvals

Expense approval har company ke andar chalta hai, isliye interviewer ko ye problem samjhana nahi padta: "employee claim daalta hai, manager approve karta hai". Shuru mein ye CRUD jaisa dikhta hai, par har level ek asli trap kholta hai: paisa `BigDecimal` mein aur validation ke saath, approval chain jo amount pe depend karti hai aur jise **submission pe hi freeze** karna hai, delegation jisme koi apna hi expense approve na kar paaye, aur ek scheduled sweep jo do baar chale toh bhi do baar escalate na kare. Round kaise chalta hai, wo [mc-03](#/topic/mc-03) mein hai; `Clock`, `BigDecimal`, enums aur custom exceptions ki basics [mc-02](#/topic/mc-02) mein. Business-day ka hisaab [SLA Breach Tracker](#/topic/mc-f01) se aata hai, yahan hum usi idea ko reuse karenge.

## Problem

::: interview
"Hamare paas ek expense app hai. Employee expense submit karta hai: amount, category, description. Uska manager usko approve ya reject karta hai. Org chart, yaani kaun kisko report karta hai, tumhe data ki tarah milega. Ek `ExpenseService` bana do."
:::

Bas itna. Jaan-boojh ke vague hai: amount mein kitne decimals, jiska manager hi nahi (CEO) uska kya, reject karne pe reason chahiye ya nahi, ek baar approve hua expense dobara reject ho sakta hai ya nahi, galat banda approve kare toh kya. Ye sab poochna tumhara kaam hai. Interviewer ka plan: Level 1 15 minute mein chalta hua dikhao, phir chain, delegation aur escalation aayenge.

Ek 60 minute ke round ka rough budget:

| Minute | Kya karna hai |
|---|---|
| 0–5 | Clarifying questions, assumptions bol ke likh do |
| 5–18 | Level 1: `Expense`, `OrgChart`, `ExpenseService`, validation, demo `main` |
| 18–32 | Level 2: `ApprovalPolicy` as data, chain resolve at submission, per-expense lock |
| 32–46 | Level 3: delegation with date range, "on behalf of" audit, self-approval guard |
| 46–57 | Level 4 ka jitna ho sake: `escalateOverdue()` sweep, idempotency |
| 57–60 | Kya bacha, kya next karte, scale pe kya badlega |

45 minute ho toh Level 3 tak pahunchna achha result hai; Level 4 ka design (business-day timer, idempotent sweep) baat-cheet mein cover karo.

## Clarifying questions

Pehle 3–5 minute sawaal. Jahan interviewer bole "tum decide karo", wahan assumption bol ke code ke upar comment mein likh do.

| Sawaal | Hum kya assume kar rahe hain |
|---|---|
| Amount kis format mein? Currency? | INR, `BigDecimal`, scale 2. 2 se zyada decimals aaye toh **reject**, chupke se round nahi. Amount > 0. |
| Approver kaun hai? | Org chart mein employee ka manager. Chart data hai, constructor mein aata hai; service mein koi naam hard-coded nahi. |
| Jiska manager hi nahi (top pe baitha)? | Level 1 mein `ValidationException`. Real system mein board ya finance; ye policy ka sawaal hai, code ka nahi. |
| Reject pe reason? | Zaroori. Blank reason pe `ValidationException`. |
| Approve/reject ke baad dobara action? | Nahi. APPROVED aur REJECTED final hain; dobara action pe `InvalidStateException`. Resubmit = naya expense, nayi id. |
| Galat banda approve kare? | `NotAuthorizedException`, message mein likho ki kiska wait hai. |
| Do log ek saath click karein? | Ek expense pe ek lock. Pehla click jeetega, doosre ko saaf error. |
| Notifications, attachments, multi-currency? | Abhi nahi. Har action ka audit history zaroor rakhenge. |

::: tip
"Top pe baithe insaan ka expense kaun approve karega?" chhota sawaal lagta hai, par interviewer ko dikhata hai ki tum org chart ke edge (root node) ke baare mein soch rahe ho. Jo bhi decide karo, demo mein wo case print karo.
:::

## Level 1: submit, approve, reject

::: interview
"Employee expense submit karta hai, status SUBMITTED. Manager approve kare toh APPROVED, reject kare toh REJECTED. Galat input ya galat action pe kya hoga, wo bhi dikhana."
:::

### Design

- `Status` enum: SUBMITTED, APPROVED, REJECTED, aur `isClosed()` behaviour enum ke andar. Service mein `status == APPROVED || status == REJECTED` jaisi conditions bikhri nahi hongi.
- `Expense` ek **class** hai, record nahi, kyunki uska status badalta hai. Amount, employee, category, `submittedAt` final hain; sirf status aur history badalte hain.
- `OrgChart` ek object hai jo `Map<employee, manager>` se banta hai. Top wala insaan (ceo) sirf value mein aata hai, key mein nahi, isliye `exists()` dono dekhta hai. Khud ko report karna constructor hi reject karta hai.
- `ExpenseService` ko `Clock` aur `OrgChart` inject hote hain. Approver **submit ke time** resolve hokar expense pe likh diya jaata hai (`approver` field). Ye Level 2 ki sabse important decision ka beej hai.
- Teen exceptions, teen alag matlab: `ValidationException` (input galat), `NotAuthorizedException` (banda galat), `InvalidStateException` (expense already closed). Caller (API layer) inhe 400 / 403 / 409 pe map kar sakta hai.
- Har action ek `AuditEntry` (time, action, actor, note) history mein jodta hai. Level 3 ka "on behalf of" isi mein judega.
- `approve` / `reject` expense object pe `synchronized` hain. Level 1 mein ek hi step hai, par "check karo, phir badlo" ek lock ke andar hona chahiye; Level 2 mein ye kyun zaroori hai, demo dikhayega.

### Money validation

`toMoney()` teen kaam karta hai: null aur non-positive reject, `stripTrailingZeros().scale() > 2` reject, aur phir `setScale(2, RoundingMode.UNNECESSARY)`. Isse `899` ban jaata hai `899.00` aur `10.50000` ban jaata hai `10.50`, par `10.005` **error** hai. Kisi ke claim ko chupke se round karna (10.005 → 10.01) audit mein paisa banana hai; employee ko batao ki input galat hai. `UNNECESSARY` ka matlab hi ye hai: "rounding ki zaroorat padi toh exception do".

Checks ka order bhi soch ke rakha: pehle "expense hai?", phir "closed toh nahi?", phir "tum approver ho?". Isse manager ka double-click "E-1 is already APPROVED" dekhta hai, jo use samajh aata hai.

```java run
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.*;
import java.time.format.DateTimeFormatter;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicLong;

public class Main {

    enum Status {
        SUBMITTED, APPROVED, REJECTED;

        boolean isClosed() { return this != SUBMITTED; }
    }

    enum Category { TRAVEL, MEALS, EQUIPMENT, TRAINING }

    static final class ValidationException extends RuntimeException { ValidationException(String m) { super(m); } }
    static final class NotAuthorizedException extends RuntimeException { NotAuthorizedException(String m) { super(m); } }
    static final class InvalidStateException extends RuntimeException { InvalidStateException(String m) { super(m); } }

    /** Who reports to whom. Data passed in: the service never hard-codes a person. */
    static final class OrgChart {
        private final Map<String, String> managerOf;
        private final Set<String> people = new HashSet<>();

        OrgChart(Map<String, String> managerOf) {
            managerOf.forEach((p, m) -> {
                if (p.equals(m)) throw new ValidationException(p + " cannot report to themselves");
            });
            this.managerOf = Map.copyOf(managerOf);
            people.addAll(managerOf.keySet());
            people.addAll(managerOf.values());   // the person at the top only appears as a manager
        }

        boolean exists(String person) { return person != null && people.contains(person); }

        Optional<String> managerOf(String person) { return Optional.ofNullable(managerOf.get(person)); }
    }

    record AuditEntry(Instant at, String action, String actor, String note) {}

    static final class Expense {
        final String id;
        final String employee;
        final BigDecimal amount;
        final Category category;
        final String description;
        final Instant submittedAt;
        final String approver;                 // resolved once, at submission
        Status status = Status.SUBMITTED;
        final List<AuditEntry> history = new ArrayList<>();

        Expense(String id, String employee, BigDecimal amount, Category category, String description,
                Instant submittedAt, String approver) {
            this.id = id; this.employee = employee; this.amount = amount; this.category = category;
            this.description = description; this.submittedAt = submittedAt; this.approver = approver;
        }
    }

    static final class ExpenseService {
        private final Clock clock;
        private final OrgChart org;
        private final Map<String, Expense> expenses = new ConcurrentHashMap<>();
        private final AtomicLong seq = new AtomicLong();

        ExpenseService(Clock clock, OrgChart org) {
            this.clock = Objects.requireNonNull(clock, "clock");
            this.org = Objects.requireNonNull(org, "org");
        }

        Expense submit(String employee, BigDecimal amount, Category category, String description) {
            if (!org.exists(employee)) throw new ValidationException("Unknown employee " + employee);
            BigDecimal money = toMoney(amount);
            Objects.requireNonNull(category, "category");
            if (description == null || description.isBlank()) throw new ValidationException("Description is required");
            String approver = org.managerOf(employee)
                    .orElseThrow(() -> new ValidationException(employee + " has no manager to approve"));
            Instant now = clock.instant();
            Expense e = new Expense("E-" + seq.incrementAndGet(), employee, money, category, description, now, approver);
            e.history.add(new AuditEntry(now, "SUBMITTED", employee, money.toPlainString()));
            expenses.put(e.id, e);
            return e;
        }

        void approve(String id, String actor) {
            Expense e = get(id);
            synchronized (e) {                     // one lock per expense: two clicks cannot both decide
                checkCanDecide(e, actor);
                e.status = Status.APPROVED;
                e.history.add(new AuditEntry(clock.instant(), "APPROVED", actor, ""));
            }
        }

        void reject(String id, String actor, String reason) {
            if (reason == null || reason.isBlank()) throw new ValidationException("A reason is required to reject");
            Expense e = get(id);
            synchronized (e) {
                checkCanDecide(e, actor);
                e.status = Status.REJECTED;
                e.history.add(new AuditEntry(clock.instant(), "REJECTED", actor, reason));
            }
        }

        Expense get(String id) {
            Expense e = expenses.get(id);
            if (e == null) throw new NoSuchElementException("No expense " + id);
            return e;
        }

        private void checkCanDecide(Expense e, String actor) {
            if (e.status.isClosed()) throw new InvalidStateException(e.id + " is already " + e.status);
            if (!e.approver.equals(actor))
                throw new NotAuthorizedException(actor + " cannot decide " + e.id + ", waiting for " + e.approver);
        }

        /** Money is BigDecimal at scale 2. We reject extra decimals instead of rounding someone's claim. */
        static BigDecimal toMoney(BigDecimal amount) {
            if (amount == null) throw new ValidationException("Amount is required");
            if (amount.signum() <= 0) throw new ValidationException("Amount must be positive, got " + amount.toPlainString());
            if (amount.stripTrailingZeros().scale() > 2)
                throw new ValidationException("Amount has more than 2 decimals: " + amount.toPlainString());
            return amount.setScale(2, RoundingMode.UNNECESSARY);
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

    static final ZoneId IST = ZoneId.of("Asia/Kolkata");
    static final DateTimeFormatter FMT = DateTimeFormatter.ofPattern("EEE dd MMM HH:mm", Locale.ENGLISH);

    static Instant at(String localDateTime) { return LocalDateTime.parse(localDateTime).atZone(IST).toInstant(); }
    static String show(Instant t) { return FMT.format(t.atZone(IST)); }

    static OrgChart demoOrg() {
        Map<String, String> m = new LinkedHashMap<>();
        m.put("head-eng", "ceo");
        m.put("cfo", "ceo");
        m.put("dir-eng", "head-eng");
        m.put("mgr-1", "dir-eng");
        m.put("mgr-2", "dir-eng");
        m.put("emp-1", "mgr-1");
        m.put("emp-2", "mgr-1");
        m.put("emp-3", "mgr-2");
        m.put("emp-4", "head-eng");
        m.put("fin-1", "cfo");
        return new OrgChart(m);
    }

    static void print(Expense e) {
        System.out.printf("%s %-6s %-9s %9s  %-9s approver %s%n", e.id, e.employee, e.category,
                e.amount.toPlainString(), e.status, e.approver);
        for (AuditEntry a : e.history) {
            System.out.printf("     %s %-9s by %s%s%n", show(a.at()), a.action(), a.actor(),
                    a.note().isEmpty() ? "" : " (" + a.note() + ")");
        }
    }

    static void expectError(String name, Runnable action) {
        try {
            action.run();
            System.out.println(name + ": no error (unexpected)");
        } catch (RuntimeException ex) {
            System.out.println(name + ": " + ex.getClass().getSimpleName() + " - " + ex.getMessage());
        }
    }

    public static void main(String[] args) {
        MutableClock clock = new MutableClock(at("2026-12-11T10:00"), IST);
        ExpenseService service = new ExpenseService(clock, demoOrg());

        Expense cab = service.submit("emp-1", new BigDecimal("1200.50"), Category.TRAVEL, "Cab to client office");
        Expense lunch = service.submit("emp-2", new BigDecimal("899"), Category.MEALS, "Team lunch");
        Expense laptop = service.submit("emp-3", new BigDecimal("45000.00"), Category.EQUIPMENT, "Laptop for new joiner");

        clock.set(at("2026-12-11T11:30"));
        service.approve(cab.id, "mgr-1");
        clock.set(at("2026-12-11T12:05"));
        service.reject(lunch.id, "mgr-1", "Team lunches go through the events budget");

        System.out.println("== Expenses ==");
        for (Expense e : List.of(cab, lunch, laptop)) print(e);

        System.out.println("== Validation ==");
        expectError("unknown employee", () -> service.submit("emp-99", new BigDecimal("100.00"), Category.MEALS, "Snacks"));
        expectError("zero amount", () -> service.submit("emp-1", new BigDecimal("0.00"), Category.MEALS, "Snacks"));
        expectError("negative amount", () -> service.submit("emp-1", new BigDecimal("-10.00"), Category.MEALS, "Snacks"));
        expectError("3 decimals", () -> service.submit("emp-1", new BigDecimal("10.005"), Category.MEALS, "Snacks"));
        expectError("no manager", () -> service.submit("ceo", new BigDecimal("500.00"), Category.TRAVEL, "Flight"));
        expectError("wrong approver", () -> service.approve(laptop.id, "mgr-1"));
        expectError("approve twice", () -> service.approve(cab.id, "mgr-1"));
        expectError("reject approved", () -> service.reject(cab.id, "mgr-1", "Changed my mind"));
        expectError("blank reason", () -> service.reject(laptop.id, "mgr-2", " "));
        expectError("unknown expense", () -> service.approve("E-42", "mgr-1"));
        expectError("self manager", () -> new OrgChart(Map.of("emp-7", "emp-7")));
        System.out.println(laptop.id + " still " + laptop.status + ", waiting for " + laptop.approver);
    }
}
```

```output
== Expenses ==
E-1 emp-1  TRAVEL      1200.50  APPROVED  approver mgr-1
     Fri 11 Dec 10:00 SUBMITTED by emp-1 (1200.50)
     Fri 11 Dec 11:30 APPROVED  by mgr-1
E-2 emp-2  MEALS        899.00  REJECTED  approver mgr-1
     Fri 11 Dec 10:00 SUBMITTED by emp-2 (899.00)
     Fri 11 Dec 12:05 REJECTED  by mgr-1 (Team lunches go through the events budget)
E-3 emp-3  EQUIPMENT  45000.00  SUBMITTED approver mgr-2
     Fri 11 Dec 10:00 SUBMITTED by emp-3 (45000.00)
== Validation ==
unknown employee: ValidationException - Unknown employee emp-99
zero amount: ValidationException - Amount must be positive, got 0.00
negative amount: ValidationException - Amount must be positive, got -10.00
3 decimals: ValidationException - Amount has more than 2 decimals: 10.005
no manager: ValidationException - ceo has no manager to approve
wrong approver: NotAuthorizedException - mgr-1 cannot decide E-3, waiting for mgr-2
approve twice: InvalidStateException - E-1 is already APPROVED
reject approved: InvalidStateException - E-1 is already APPROVED
blank reason: ValidationException - A reason is required to reject
unknown expense: NoSuchElementException - No expense E-42
self manager: ValidationException - emp-7 cannot report to themselves
E-3 still SUBMITTED, waiting for mgr-2
```

### Walkthrough

- E-2 `new BigDecimal("899")` se aaya aur `899.00` ban gaya: scale normalise hua, value nahi badli.
- `10.005` pe error, round nahi. `0.00` aur `-10.00` dono "must be positive".
- ceo ke upar koi nahi, isliye submit hi fail. Ye humne clarifying mein tay kiya tha.
- E-3 pe mgr-1 ka approve `NotAuthorizedException` hai, aur message batata hai ki wait kiska hai (mgr-2). Error message debugging ka pehla tool hai.
- E-1 approve ho chuka hai: dobara approve aur reject dono `InvalidStateException`. Closed check authorization se pehle hai.

::: warn
Amounts ko `equals` se compare mat karo: `new BigDecimal("5000.0").equals(new BigDecimal("5000.00"))` false hai, kyunki scale bhi compare hota hai. Thresholds ke liye hamesha `compareTo`. Aur `new BigDecimal(0.1)` (double se) kabhi nahi; string se banao ([mc-02](#/topic/mc-02)).
:::

## Level 2: approval chain by amount

::: interview
"Ab amount ke hisaab se chain chahiye. 5,000 tak sirf manager. 50,000 tak pehle manager, phir department head. Usse upar manager, department head, aur phir finance. Ye limits finance wale har kuch mahine badalte rehte hain."
:::

### Kya badla aur kyun

1. **Policy data hai, if-else nahi.** `ApprovalRule(upTo, roles)` aur `ApprovalPolicy(List<ApprovalRule>)`: ordered rules, pehla rule jo amount ko cover kare, wahi lagta hai. Limit **inclusive** hai (`amount <= upTo`), toh 5,000.00 sirf manager, 5,000.01 manager + head. Policy constructor mein hi validate hoti hai: limits badhte order mein, sirf aakhri rule open-ended (`above()`), aur har rule mein kam se kam ek role. Galat config deploy ke time fail ho, kisi ke expense pe nahi.

   | Amount | Chain |
   |---|---|
   | ≤ 5,000.00 | MANAGER |
   | 5,000.01 – 50,000.00 | MANAGER → DEPARTMENT_HEAD |
   | > 50,000.00 | MANAGER → DEPARTMENT_HEAD → FINANCE |

2. **`Role` enum with behaviour.** Har role khud jaanta hai ki org chart mein apna banda kaise dhoondhe: `MANAGER.resolve(org, emp)` = manager, `DEPARTMENT_HEAD` = employee ke department ka head, `FINANCE` = finance approver. Naya role (jaise `TRAVEL_DESK`) = ek enum constant, service ka code nahi badalta. `OrgChart` mein departments aur finance approver ka data juda; ye bhi data hai.

3. **Chain submission pe resolve hoti hai, aur freeze ho jaati hai.** Rule: *expense ke submit hote hi poori chain (role + asli insaan) tay ho jaati hai, aur uske baad org chart ya policy badalne se wo chain nahi badalti.* Kyun:
   - Org mid-flight badalta hai: manager team badalta hai, company chhodta hai, re-org hota hai. Agar har approve pe chain dobara nikaalein, toh step 1 kisi aur ne approve kiya aur step 2 ab kisi aur ka nikla, ya chain ki length hi badal gayi (policy change). Expense beech mein "kis ka wait hai" bata hi nahi paayega.
   - Audit: "is expense ko kisne approve karna tha" ka ek fixed jawab chahiye, jo baad mein reproduce ho sake.
   - Employee ko submit ke time dikh jaata hai ki kaun-kaun approve karega.

   Agar approver chala gaya, toh wo step escalation (Level 4) ya admin ka explicit reassign sambhaalega, chupke se re-resolve nahi. Demo mein `replaceOrgChart()` se emp-1 ka manager badalte hain: purana E-2 mgr-1 pe hi rehta hai, naya E-7 mgr-2 ke paas jaata hai.

4. **Duplicate aur self rules**, dono resolution ke time, dono audit mein `CHAIN` note ke saath:
   - *Ek insaan chain mein ek hi baar.* emp-4 seedha head-eng ko report karta hai, toh MANAGER bhi head-eng aur DEPARTMENT_HEAD bhi head-eng. Doosra step skip: ek hi insaan ka do baar approve karna koi naya check nahi hai.
   - *Koi apna approver nahi.* head-eng khud submit kare, toh DEPARTMENT_HEAD = head-eng khud. Us step ko ek level upar (uske manager) bhejo; wo pehle se chain mein ho toh upar wala duplicate rule skip kar deta hai.

5. **`Expense` mein `approver` ki jagah `chain` + `current`.** Approve pe `current++`; aakhri step ke baad APPROVED. Reject kisi bhi step pe ho, expense REJECTED aur khatam. `Status` enum **nahi badla**: SUBMITTED ka matlab ab "chain mein kahin pending" hai, aur kaunsa step, wo `current` batata hai.

`Status`, `Category`, teeno exceptions, `toMoney()`, `MutableClock`, `AuditEntry` aur lock pattern Level 1 jaise hi hain. `checkCanDecide` ab `approver` ki jagah `currentStep().approver()` dekhta hai, bas.

### Lock ab kyun zaroori hai

Bina lock ke manager ka double-click (ya do tabs) dono `checkCanDecide` paar kar sakte hain, kyunki dono ne step 1 pe mgr-1 dekha. Phir dono `current++` karte hain: step 1 aur step 2 dono "approve" ho gaye, aur **department head ko kabhi pata hi nahi chala**. 50,000 ka expense ek insaan ne paas kar diya. Isliye check aur advance ek hi `synchronized (expense)` ke andar hain: pehla click step aage badhata hai, baaki clicks naya current step dekhte hain (head-eng) aur `NotAuthorizedException` paate hain. Lock per expense hai, global nahi: alag expenses parallel chalte rehte hain.

```java run
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.*;
import java.time.format.DateTimeFormatter;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;

public class Main {

    enum Status {
        SUBMITTED, APPROVED, REJECTED;

        boolean isClosed() { return this != SUBMITTED; }
    }

    enum Category { TRAVEL, MEALS, EQUIPMENT, TRAINING }

    static final class ValidationException extends RuntimeException { ValidationException(String m) { super(m); } }
    static final class NotAuthorizedException extends RuntimeException { NotAuthorizedException(String m) { super(m); } }
    static final class InvalidStateException extends RuntimeException { InvalidStateException(String m) { super(m); } }

    /** Level 2: the chart also knows departments, their heads and the finance approver. Still just data. */
    static final class OrgChart {
        private final Map<String, String> managerOf;
        private final Map<String, String> departmentOf;
        private final Map<String, String> headOf;
        private final String financeApprover;
        private final Set<String> people = new HashSet<>();

        OrgChart(Map<String, String> managerOf, Map<String, String> departmentOf, Map<String, String> headOf,
                 String financeApprover) {
            managerOf.forEach((p, m) -> {
                if (p.equals(m)) throw new ValidationException(p + " cannot report to themselves");
            });
            this.managerOf = Map.copyOf(managerOf);
            this.departmentOf = Map.copyOf(departmentOf);
            this.headOf = Map.copyOf(headOf);
            this.financeApprover = Objects.requireNonNull(financeApprover, "financeApprover");
            people.addAll(managerOf.keySet());
            people.addAll(managerOf.values());
        }

        boolean exists(String person) { return person != null && people.contains(person); }

        Optional<String> managerOf(String person) { return Optional.ofNullable(managerOf.get(person)); }

        Optional<String> departmentHeadOf(String person) {
            return Optional.ofNullable(departmentOf.get(person)).map(headOf::get);
        }

        String financeApprover() { return financeApprover; }
    }

    /** Each role knows how to find its person in the org chart. */
    enum Role {
        MANAGER { Optional<String> resolve(OrgChart org, String employee) { return org.managerOf(employee); } },
        DEPARTMENT_HEAD { Optional<String> resolve(OrgChart org, String employee) { return org.departmentHeadOf(employee); } },
        FINANCE { Optional<String> resolve(OrgChart org, String employee) { return Optional.of(org.financeApprover()); } };

        abstract Optional<String> resolve(OrgChart org, String employee);
    }

    /** Amounts up to upTo (inclusive) need these roles, in order. upTo == null means "everything above". */
    record ApprovalRule(BigDecimal upTo, List<Role> roles) {
        ApprovalRule {
            roles = List.copyOf(roles);
            if (roles.isEmpty()) throw new ValidationException("A rule needs at least one role");
        }

        static ApprovalRule upTo(String amount, Role... roles) { return new ApprovalRule(new BigDecimal(amount), List.of(roles)); }
        static ApprovalRule above(Role... roles) { return new ApprovalRule(null, List.of(roles)); }

        boolean covers(BigDecimal amount) { return upTo == null || amount.compareTo(upTo) <= 0; }
    }

    /** Ordered rules, checked once when the policy is built. The service never sees a threshold. */
    record ApprovalPolicy(List<ApprovalRule> rules) {
        ApprovalPolicy {
            rules = List.copyOf(rules);
            if (rules.isEmpty()) throw new ValidationException("Policy needs at least one rule");
            for (int i = 0; i < rules.size(); i++) {
                ApprovalRule r = rules.get(i);
                boolean last = i == rules.size() - 1;
                if (last && r.upTo() != null) throw new ValidationException("The last rule must cover every amount, use above()");
                if (!last && r.upTo() == null) throw new ValidationException("Only the last rule can be open-ended");
                if (i > 0 && !last && r.upTo().compareTo(rules.get(i - 1).upTo()) <= 0)
                    throw new ValidationException("Limits must increase: " + r.upTo() + " after " + rules.get(i - 1).upTo());
            }
        }

        List<Role> rolesFor(BigDecimal amount) {
            for (ApprovalRule r : rules) if (r.covers(amount)) return r.roles();
            throw new IllegalStateException("unreachable: the last rule covers everything");
        }
    }

    record Step(Role role, String approver) {
        @Override public String toString() { return role + " " + approver; }
    }

    record AuditEntry(Instant at, String action, String actor, String note) {}

    static final class Expense {
        final String id;
        final String employee;
        final BigDecimal amount;
        final Category category;
        final String description;
        final Instant submittedAt;
        final List<Step> chain;                // resolved once, at submission
        int current;                           // index of the step waiting for a decision
        Status status = Status.SUBMITTED;
        final List<AuditEntry> history = new ArrayList<>();

        Expense(String id, String employee, BigDecimal amount, Category category, String description,
                Instant submittedAt, List<Step> chain) {
            this.id = id; this.employee = employee; this.amount = amount; this.category = category;
            this.description = description; this.submittedAt = submittedAt; this.chain = List.copyOf(chain);
        }

        Step currentStep() { return chain.get(current); }
    }

    static final class ExpenseService {
        private final Clock clock;
        private final ApprovalPolicy policy;
        private volatile OrgChart org;         // HR sync may replace it at any time
        private final Map<String, Expense> expenses = new ConcurrentHashMap<>();
        private final AtomicLong seq = new AtomicLong();

        ExpenseService(Clock clock, OrgChart org, ApprovalPolicy policy) {
            this.clock = Objects.requireNonNull(clock, "clock");
            this.org = Objects.requireNonNull(org, "org");
            this.policy = Objects.requireNonNull(policy, "policy");
        }

        void replaceOrgChart(OrgChart newOrg) { this.org = Objects.requireNonNull(newOrg, "org"); }

        Expense submit(String employee, BigDecimal amount, Category category, String description) {
            OrgChart chart = org;                  // one snapshot for the whole submission
            if (!chart.exists(employee)) throw new ValidationException("Unknown employee " + employee);
            BigDecimal money = toMoney(amount);
            Objects.requireNonNull(category, "category");
            if (description == null || description.isBlank()) throw new ValidationException("Description is required");

            List<Step> chain = new ArrayList<>();
            List<String> notes = new ArrayList<>();
            for (Role role : policy.rolesFor(money)) {
                String who = role.resolve(chart, employee)
                        .orElseThrow(() -> new ValidationException("No " + role + " for " + employee));
                if (who.equals(employee)) {        // rule: never your own approver, go one level up
                    who = chart.managerOf(who).orElseThrow(() -> new ValidationException(employee + " has no one above"));
                    notes.add(role + " is the submitter, moved up to " + who);
                }
                String person = who;
                if (chain.stream().anyMatch(s -> s.approver().equals(person))) {
                    notes.add(role + " skipped, " + person + " is already in the chain");   // rule: one person, one step
                    continue;
                }
                chain.add(new Step(role, who));
            }

            Instant now = clock.instant();
            Expense e = new Expense("E-" + seq.incrementAndGet(), employee, money, category, description, now, chain);
            e.history.add(new AuditEntry(now, "SUBMITTED", employee, money.toPlainString()));
            for (String s : notes) e.history.add(new AuditEntry(now, "CHAIN", "system", s));
            expenses.put(e.id, e);
            return e;
        }

        void approve(String id, String actor) {
            Expense e = get(id);
            synchronized (e) {                     // check + advance under one lock: a step moves exactly once
                checkCanDecide(e, actor);
                e.history.add(new AuditEntry(clock.instant(), "APPROVED", actor, stepLabel(e)));
                e.current++;
                if (e.current == e.chain.size()) e.status = Status.APPROVED;
            }
        }

        void reject(String id, String actor, String reason) {
            if (reason == null || reason.isBlank()) throw new ValidationException("A reason is required to reject");
            Expense e = get(id);
            synchronized (e) {
                checkCanDecide(e, actor);
                e.history.add(new AuditEntry(clock.instant(), "REJECTED", actor, stepLabel(e) + ": " + reason));
                e.status = Status.REJECTED;        // a rejection at any step ends the expense
            }
        }

        Expense get(String id) {
            Expense e = expenses.get(id);
            if (e == null) throw new NoSuchElementException("No expense " + id);
            return e;
        }

        private Step checkCanDecide(Expense e, String actor) {
            if (e.status.isClosed()) throw new InvalidStateException(e.id + " is already " + e.status);
            Step step = e.currentStep();
            if (!step.approver().equals(actor))
                throw new NotAuthorizedException(actor + " cannot decide " + e.id + ", waiting for " + step);
            return step;
        }

        private static String stepLabel(Expense e) {
            return "step " + (e.current + 1) + "/" + e.chain.size() + " " + e.currentStep().role();
        }

        static BigDecimal toMoney(BigDecimal amount) {
            if (amount == null) throw new ValidationException("Amount is required");
            if (amount.signum() <= 0) throw new ValidationException("Amount must be positive, got " + amount.toPlainString());
            if (amount.stripTrailingZeros().scale() > 2)
                throw new ValidationException("Amount has more than 2 decimals: " + amount.toPlainString());
            return amount.setScale(2, RoundingMode.UNNECESSARY);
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

    static OrgChart demoOrg(String emp1Manager) {
        Map<String, String> m = new LinkedHashMap<>();
        m.put("head-eng", "ceo");
        m.put("cfo", "ceo");
        m.put("dir-eng", "head-eng");
        m.put("mgr-1", "dir-eng");
        m.put("mgr-2", "dir-eng");
        m.put("emp-1", emp1Manager);
        m.put("emp-2", "mgr-1");
        m.put("emp-3", "mgr-2");
        m.put("emp-4", "head-eng");
        m.put("fin-1", "cfo");
        Map<String, String> dept = new HashMap<>();
        for (String p : List.of("head-eng", "dir-eng", "mgr-1", "mgr-2", "emp-1", "emp-2", "emp-3", "emp-4")) dept.put(p, "eng");
        dept.put("cfo", "finance");
        dept.put("fin-1", "finance");
        return new OrgChart(m, dept, Map.of("eng", "head-eng", "finance", "cfo"), "fin-1");
    }

    static void print(Expense e) {
        String waiting = e.status.isClosed() ? "" : "  waiting: step " + (e.current + 1) + " " + e.currentStep();
        System.out.printf("%s %-8s %9s  %-9s chain %s%s%n", e.id, e.employee, e.amount.toPlainString(), e.status, e.chain, waiting);
    }

    static void printHistory(Expense e) {
        for (AuditEntry a : e.history) {
            System.out.printf("     %s %-9s by %-8s %s%n", show(a.at()), a.action(), a.actor(), a.note());
        }
    }

    static void expectError(String name, Runnable action) {
        try {
            action.run();
            System.out.println(name + ": no error (unexpected)");
        } catch (RuntimeException ex) {
            System.out.println(name + ": " + ex.getClass().getSimpleName() + " - " + ex.getMessage());
        }
    }

    public static void main(String[] args) throws InterruptedException {
        MutableClock clock = new MutableClock(at("2026-12-11T10:00"), IST);
        ApprovalPolicy policy = new ApprovalPolicy(List.of(
                ApprovalRule.upTo("5000.00", Role.MANAGER),
                ApprovalRule.upTo("50000.00", Role.MANAGER, Role.DEPARTMENT_HEAD),
                ApprovalRule.above(Role.MANAGER, Role.DEPARTMENT_HEAD, Role.FINANCE)));
        ExpenseService service = new ExpenseService(clock, demoOrg("mgr-1"), policy);

        System.out.println("== Chains at the thresholds ==");
        Expense e1 = service.submit("emp-1", new BigDecimal("5000.00"), Category.TRAVEL, "Flight to Pune");
        Expense e2 = service.submit("emp-1", new BigDecimal("5000.01"), Category.TRAVEL, "Flight + hotel");
        Expense e3 = service.submit("emp-3", new BigDecimal("50000.00"), Category.TRAINING, "Conference pass");
        Expense e4 = service.submit("emp-3", new BigDecimal("72000.00"), Category.EQUIPMENT, "GPU workstation");
        Expense e5 = service.submit("emp-4", new BigDecimal("30000.00"), Category.EQUIPMENT, "Monitor + dock");
        Expense e6 = service.submit("head-eng", new BigDecimal("8000.00"), Category.TRAVEL, "Offsite travel");
        for (Expense e : List.of(e1, e2, e3, e4, e5, e6)) print(e);

        System.out.println("== Walking the chains ==");
        clock.set(at("2026-12-11T11:00"));
        service.approve(e4.id, "mgr-2");
        clock.set(at("2026-12-11T14:00"));
        service.approve(e4.id, "head-eng");
        expectError("finance before head", () -> service.approve(e3.id, "fin-1"));
        clock.set(at("2026-12-11T16:30"));
        service.approve(e4.id, "fin-1");
        service.approve(e3.id, "mgr-2");
        clock.set(at("2026-12-11T17:00"));
        service.reject(e3.id, "head-eng", "Pick the online pass");
        print(e4);
        printHistory(e4);
        print(e3);
        printHistory(e3);
        for (Expense e : List.of(e5, e6)) {
            print(e);
            printHistory(e);
        }
        expectError("head out of turn", () -> service.approve(e2.id, "head-eng"));
        expectError("act on rejected", () -> service.approve(e3.id, "head-eng"));

        System.out.println("== Org changes mid-flight ==");
        service.replaceOrgChart(demoOrg("mgr-2"));   // emp-1 moves to mgr-2's team
        Expense e7 = service.submit("emp-1", new BigDecimal("1500.00"), Category.MEALS, "Client dinner");
        print(e2);
        print(e7);

        System.out.println("== Policy validation ==");
        expectError("limits not increasing", () -> new ApprovalPolicy(List.of(
                ApprovalRule.upTo("50000.00", Role.MANAGER), ApprovalRule.upTo("5000.00", Role.MANAGER),
                ApprovalRule.above(Role.FINANCE))));
        expectError("no catch-all rule", () -> new ApprovalPolicy(List.of(ApprovalRule.upTo("5000.00", Role.MANAGER))));
        expectError("rule without roles", () -> ApprovalRule.above());

        System.out.println("== 8 parallel clicks on one step ==");
        Expense e8 = service.submit("emp-2", new BigDecimal("20000.00"), Category.EQUIPMENT, "Standing desk");
        AtomicInteger ok = new AtomicInteger(), notAuthorized = new AtomicInteger();
        CountDownLatch go = new CountDownLatch(1);
        List<Thread> threads = new ArrayList<>();
        for (int i = 0; i < 8; i++) {
            Thread t = new Thread(() -> {
                try {
                    go.await();
                    service.approve(e8.id, "mgr-1");
                    ok.incrementAndGet();
                } catch (NotAuthorizedException ex) {
                    notAuthorized.incrementAndGet();
                } catch (InterruptedException ex) {
                    Thread.currentThread().interrupt();
                }
            });
            threads.add(t);
            t.start();
        }
        go.countDown();
        for (Thread t : threads) t.join();
        System.out.println("approved " + ok.get() + ", NotAuthorized " + notAuthorized.get());
        print(e8);
    }
}
```

```output
== Chains at the thresholds ==
E-1 emp-1      5000.00  SUBMITTED chain [MANAGER mgr-1]  waiting: step 1 MANAGER mgr-1
E-2 emp-1      5000.01  SUBMITTED chain [MANAGER mgr-1, DEPARTMENT_HEAD head-eng]  waiting: step 1 MANAGER mgr-1
E-3 emp-3     50000.00  SUBMITTED chain [MANAGER mgr-2, DEPARTMENT_HEAD head-eng]  waiting: step 1 MANAGER mgr-2
E-4 emp-3     72000.00  SUBMITTED chain [MANAGER mgr-2, DEPARTMENT_HEAD head-eng, FINANCE fin-1]  waiting: step 1 MANAGER mgr-2
E-5 emp-4     30000.00  SUBMITTED chain [MANAGER head-eng]  waiting: step 1 MANAGER head-eng
E-6 head-eng   8000.00  SUBMITTED chain [MANAGER ceo]  waiting: step 1 MANAGER ceo
== Walking the chains ==
finance before head: NotAuthorizedException - fin-1 cannot decide E-3, waiting for MANAGER mgr-2
E-4 emp-3     72000.00  APPROVED  chain [MANAGER mgr-2, DEPARTMENT_HEAD head-eng, FINANCE fin-1]
     Fri 11 Dec 10:00 SUBMITTED by emp-3    72000.00
     Fri 11 Dec 11:00 APPROVED  by mgr-2    step 1/3 MANAGER
     Fri 11 Dec 14:00 APPROVED  by head-eng step 2/3 DEPARTMENT_HEAD
     Fri 11 Dec 16:30 APPROVED  by fin-1    step 3/3 FINANCE
E-3 emp-3     50000.00  REJECTED  chain [MANAGER mgr-2, DEPARTMENT_HEAD head-eng]
     Fri 11 Dec 10:00 SUBMITTED by emp-3    50000.00
     Fri 11 Dec 16:30 APPROVED  by mgr-2    step 1/2 MANAGER
     Fri 11 Dec 17:00 REJECTED  by head-eng step 2/2 DEPARTMENT_HEAD: Pick the online pass
E-5 emp-4     30000.00  SUBMITTED chain [MANAGER head-eng]  waiting: step 1 MANAGER head-eng
     Fri 11 Dec 10:00 SUBMITTED by emp-4    30000.00
     Fri 11 Dec 10:00 CHAIN     by system   DEPARTMENT_HEAD skipped, head-eng is already in the chain
E-6 head-eng   8000.00  SUBMITTED chain [MANAGER ceo]  waiting: step 1 MANAGER ceo
     Fri 11 Dec 10:00 SUBMITTED by head-eng 8000.00
     Fri 11 Dec 10:00 CHAIN     by system   DEPARTMENT_HEAD is the submitter, moved up to ceo
     Fri 11 Dec 10:00 CHAIN     by system   DEPARTMENT_HEAD skipped, ceo is already in the chain
head out of turn: NotAuthorizedException - head-eng cannot decide E-2, waiting for MANAGER mgr-1
act on rejected: InvalidStateException - E-3 is already REJECTED
== Org changes mid-flight ==
E-2 emp-1      5000.01  SUBMITTED chain [MANAGER mgr-1, DEPARTMENT_HEAD head-eng]  waiting: step 1 MANAGER mgr-1
E-7 emp-1      1500.00  SUBMITTED chain [MANAGER mgr-2]  waiting: step 1 MANAGER mgr-2
== Policy validation ==
limits not increasing: ValidationException - Limits must increase: 5000.00 after 50000.00
no catch-all rule: ValidationException - The last rule must cover every amount, use above()
rule without roles: ValidationException - A rule needs at least one role
== 8 parallel clicks on one step ==
approved 1, NotAuthorized 7
E-8 emp-2     20000.00  SUBMITTED chain [MANAGER mgr-1, DEPARTMENT_HEAD head-eng]  waiting: step 2 DEPARTMENT_HEAD head-eng
```

### Walkthrough

- Boundaries: 5000.00 → sirf MANAGER, 5000.01 → MANAGER + DEPARTMENT_HEAD, 50000.00 → do step, 72000.00 → teen step. Inclusive limit humne bola tha, demo exactly limit pe check karta hai.
- E-5 (emp-4, manager = head-eng): DEPARTMENT_HEAD skip, chain mein sirf head-eng. Audit mein `CHAIN` note kyun ka jawab deta hai.
- E-6 (head-eng khud submit): MANAGER = ceo; DEPARTMENT_HEAD = head-eng khud, toh ceo pe gaya, jo pehle se chain mein hai, toh skip. Chain `[MANAGER ceo]`.
- E-4 teen step mein APPROVED; har step ka label audit mein. E-3 step 2 pe reject hua, toh REJECTED, aur uske baad koi action `InvalidStateException`.
- fin-1 aur head-eng ka out-of-turn approve `NotAuthorizedException`: order chain ka hai, jo pehle aaye wo nahi.
- Org chart badla: E-2 ab bhi mgr-1 ka wait kar raha hai (snapshot), E-7 naye manager mgr-2 ke paas.
- 8 threads ek saath mgr-1 bankar E-8 approve karte hain: exactly 1 successful, 7 `NotAuthorized`, aur expense step 2 pe head-eng ka wait kar raha hai. Ye aggregate har run mein same hai; kaunsa thread jeeta, wo nahi, isliye wo print nahi kiya.

::: warn
`if (amount <= 5000) ... else if (amount <= 50000) ...` service ke andar likhna is level ka sabse common weak signal hai. Doosra: chain ko approve ke time `org` se dobara nikaalna. Dono demo mein chal jaate hain, aur interviewer ke agle sawaal ("finance ne limit 10,000 kar di", "manager ne team badli") pe toot jaate hain.
:::

## Level 3: delegation, on behalf of, no self-approval

::: interview
"Managers chhutti pe jaate hain. Wo kisi aur ko ek date range ke liye apni approvals delegate kar sakein. Delegate unki jagah approve kare, aur audit mein dikhe ki X ne Y ki taraf se approve kiya. Aur haan, koi bhi apna khud ka expense approve na kar paaye, delegation se bhi nahi."
:::

### Kya badla aur kyun

1. **`Delegation(from, to, start, end)`** record: `from` us range mein bahar hai, `to` uski jagah act kar sakta hai. Dates inclusive, company zone (IST) mein. "Aaj" hamesha injected `Clock` se: `LocalDate.ofInstant(clock.instant(), zone)`. Record khud validate karta hai: khud ko delegate nahi, end start se pehle nahi.

2. **`DelegationBook`**, ek alag object jo service ko inject hota hai. Do kaam:
   - `add()`: ek insaan ki do overlapping delegations reject (kis ki chalegi, ambiguous). Aur **cycle reject**: range ke har din, `to` se delegation chain follow karo; wapas `from` pe pahunche toh cycle. Isse invariant banta hai: *kisi bhi din chain mein cycle nahi*, toh chain walk hamesha khatam hota hai.
   - `hops(assigned, actor, at)`: assigned approver se actor tak kitne delegation hops hain (0 = khud), ya -1.

3. **Decision: chain follow karo, par max 2 hops.** mgr-1 → mgr-2 → mgr-3 chalega (mgr-1 chhutti pe, mgr-2 bhi chhutti pe), teesra hop nahi. Kyun limit: har hop ke saath "ye insaan is expense ko kyun approve kar raha hai" ka jawab dhundhla hota jaata hai, aur accountability toot jaati hai. Kyun one-hop se zyada: "mera delegate bhi chhutti pe hai" real case hai, aur na follow karo toh expense bas Level 4 ke escalation ka wait karega. Dono jawab theek hain; jo chuno, **bolo aur constant bana ke rakho** (`MAX_HOPS`). Cycle-check aur hop-limit alag cheezein hain: cycle add pe hi rokte hain, limit act ke time lagta hai.

4. **Original approver ki authority nahi jaati.** Delegation additive hai: mgr-1 chhutti pe bhi approve kar sakta hai. Rule bol ke rakho; ulta rule (delegate karte hi khud lock) bhi valid hai par rare hai.

5. **`checkCanDecide` ka order**, jo is level ka dil hai:

   | # | Check | Kyun is jagah |
   |---|---|---|
   | 1 | Expense closed? | Double-click ko saaf message |
   | 2 | Actor = submitter? | **Sabse pehle**, taaki koi delegation path isko bypass na kar sake |
   | 3 | Actor assigned approver hai ya uska delegate (hops ≥ 0)? | Warna "waiting for X" |
   | 4 | Hops ≤ `MAX_HOPS`? | Limit ka alag, samajhne layak error |
   | 5 | Actor ne is expense ka koi step pehle approve kiya? | Ek insaan, ek approval (four-eyes) |
   | 6 | Delegate khud chain ke kisi aur step ka approver hai? | Warna wo step 1 kisi ki taraf se aur step 2 khud approve karega |

   Check 5 aur 6 Level 2 ke "ek insaan chain mein ek baar" rule ko delegation ke baad bhi sach rakhte hain. Iske liye `Expense` mein `approvedBy` set juda.

6. **Audit.** `AuditEntry` mein `onBehalfOf` field aaya (direct action pe null). Record ye hota hai ki *kis ka step tha* (mgr-1), na ki beech ke hops. "mgr-3 on behalf of mgr-1" padh ke auditor ko seedha pata chalta hai ki authority kahan se aayi.

`OrgChart`, `Role`, `ApprovalRule`, `ApprovalPolicy`, chain resolution, `toMoney()` aur `Status` **bilkul nahi badle**. Service ke constructor mein `DelegationBook` juda aur `checkCanDecide` ab `onBehalfOf` return karta hai.

```java run
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.*;
import java.time.format.DateTimeFormatter;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicLong;

public class Main {

    enum Status {
        SUBMITTED, APPROVED, REJECTED;

        boolean isClosed() { return this != SUBMITTED; }
    }

    enum Category { TRAVEL, MEALS, EQUIPMENT, TRAINING }

    static final class ValidationException extends RuntimeException { ValidationException(String m) { super(m); } }
    static final class NotAuthorizedException extends RuntimeException { NotAuthorizedException(String m) { super(m); } }
    static final class InvalidStateException extends RuntimeException { InvalidStateException(String m) { super(m); } }

    /** Level 2: the chart also knows departments, their heads and the finance approver. Still just data. */
    static final class OrgChart {
        private final Map<String, String> managerOf;
        private final Map<String, String> departmentOf;
        private final Map<String, String> headOf;
        private final String financeApprover;
        private final Set<String> people = new HashSet<>();

        OrgChart(Map<String, String> managerOf, Map<String, String> departmentOf, Map<String, String> headOf,
                 String financeApprover) {
            managerOf.forEach((p, m) -> {
                if (p.equals(m)) throw new ValidationException(p + " cannot report to themselves");
            });
            this.managerOf = Map.copyOf(managerOf);
            this.departmentOf = Map.copyOf(departmentOf);
            this.headOf = Map.copyOf(headOf);
            this.financeApprover = Objects.requireNonNull(financeApprover, "financeApprover");
            people.addAll(managerOf.keySet());
            people.addAll(managerOf.values());
        }

        boolean exists(String person) { return person != null && people.contains(person); }

        Optional<String> managerOf(String person) { return Optional.ofNullable(managerOf.get(person)); }

        Optional<String> departmentHeadOf(String person) {
            return Optional.ofNullable(departmentOf.get(person)).map(headOf::get);
        }

        String financeApprover() { return financeApprover; }
    }

    /** Each role knows how to find its person in the org chart. */
    enum Role {
        MANAGER { Optional<String> resolve(OrgChart org, String employee) { return org.managerOf(employee); } },
        DEPARTMENT_HEAD { Optional<String> resolve(OrgChart org, String employee) { return org.departmentHeadOf(employee); } },
        FINANCE { Optional<String> resolve(OrgChart org, String employee) { return Optional.of(org.financeApprover()); } };

        abstract Optional<String> resolve(OrgChart org, String employee);
    }

    /** Amounts up to upTo (inclusive) need these roles, in order. upTo == null means "everything above". */
    record ApprovalRule(BigDecimal upTo, List<Role> roles) {
        ApprovalRule {
            roles = List.copyOf(roles);
            if (roles.isEmpty()) throw new ValidationException("A rule needs at least one role");
        }

        static ApprovalRule upTo(String amount, Role... roles) { return new ApprovalRule(new BigDecimal(amount), List.of(roles)); }
        static ApprovalRule above(Role... roles) { return new ApprovalRule(null, List.of(roles)); }

        boolean covers(BigDecimal amount) { return upTo == null || amount.compareTo(upTo) <= 0; }
    }

    /** Ordered rules, checked once when the policy is built. The service never sees a threshold. */
    record ApprovalPolicy(List<ApprovalRule> rules) {
        ApprovalPolicy {
            rules = List.copyOf(rules);
            if (rules.isEmpty()) throw new ValidationException("Policy needs at least one rule");
            for (int i = 0; i < rules.size(); i++) {
                ApprovalRule r = rules.get(i);
                boolean last = i == rules.size() - 1;
                if (last && r.upTo() != null) throw new ValidationException("The last rule must cover every amount, use above()");
                if (!last && r.upTo() == null) throw new ValidationException("Only the last rule can be open-ended");
                if (i > 0 && !last && r.upTo().compareTo(rules.get(i - 1).upTo()) <= 0)
                    throw new ValidationException("Limits must increase: " + r.upTo() + " after " + rules.get(i - 1).upTo());
            }
        }

        List<Role> rolesFor(BigDecimal amount) {
            for (ApprovalRule r : rules) if (r.covers(amount)) return r.roles();
            throw new IllegalStateException("unreachable: the last rule covers everything");
        }
    }

    record Step(Role role, String approver) {
        @Override public String toString() { return role + " " + approver; }
    }

    /** onBehalfOf is null when the actor is the assigned approver. */
    record AuditEntry(Instant at, String action, String actor, String onBehalfOf, String note) {
        String who() { return onBehalfOf == null ? actor : actor + " on behalf of " + onBehalfOf; }
    }

    /** "from" is out of office on [start, end] (inclusive dates in the company zone); "to" may act for them. */
    record Delegation(String from, String to, LocalDate start, LocalDate end) {
        Delegation {
            Objects.requireNonNull(from, "from");
            Objects.requireNonNull(to, "to");
            Objects.requireNonNull(start, "start");
            Objects.requireNonNull(end, "end");
            if (from.equals(to)) throw new ValidationException(from + " cannot delegate to themselves");
            if (end.isBefore(start)) throw new ValidationException("Delegation ends before it starts: " + start + " > " + end);
        }

        boolean activeOn(LocalDate day) { return !day.isBefore(start) && !day.isAfter(end); }

        boolean overlaps(Delegation o) { return !o.end.isBefore(start) && !o.start.isAfter(end); }
    }

    /** All delegations. Invariant: no cycles on any day, so walking a chain always ends. */
    static final class DelegationBook {
        static final int MAX_HOPS = 2;          // A -> B -> C is fine, a third hop is not followed

        private final ZoneId zone;
        private final Map<String, List<Delegation>> byFrom = new HashMap<>();

        DelegationBook(ZoneId zone) { this.zone = Objects.requireNonNull(zone, "zone"); }

        synchronized void add(Delegation d) {
            for (Delegation old : byFrom.getOrDefault(d.from(), List.of()))
                if (old.overlaps(d)) throw new ValidationException(d.from() + " already delegates to " + old.to()
                        + " from " + old.start() + " to " + old.end());
            for (LocalDate day = d.start(); !day.isAfter(d.end()); day = day.plusDays(1)) {
                for (String cur = d.to(); cur != null; cur = delegateOn(cur, day))
                    if (cur.equals(d.from()))
                        throw new ValidationException(d.from() + " -> " + d.to() + " would create a cycle on " + day);
            }
            byFrom.computeIfAbsent(d.from(), k -> new ArrayList<>()).add(d);
        }

        /** How many delegation hops lead from the assigned approver to the actor at this moment; -1 if none. */
        synchronized int hops(String assigned, String actor, Instant at) {
            LocalDate day = LocalDate.ofInstant(at, zone);
            int hop = 0;
            for (String cur = assigned; cur != null; cur = delegateOn(cur, day), hop++)
                if (cur.equals(actor)) return hop;
            return -1;
        }

        private String delegateOn(String person, LocalDate day) {
            for (Delegation d : byFrom.getOrDefault(person, List.of())) if (d.activeOn(day)) return d.to();
            return null;
        }
    }

    static final class Expense {
        final String id;
        final String employee;
        final BigDecimal amount;
        final Category category;
        final String description;
        final Instant submittedAt;
        final List<Step> chain;                // resolved once, at submission
        int current;                           // index of the step waiting for a decision
        Status status = Status.SUBMITTED;
        final Set<String> approvedBy = new HashSet<>();   // people who already approved a step
        final List<AuditEntry> history = new ArrayList<>();

        Expense(String id, String employee, BigDecimal amount, Category category, String description,
                Instant submittedAt, List<Step> chain) {
            this.id = id; this.employee = employee; this.amount = amount; this.category = category;
            this.description = description; this.submittedAt = submittedAt; this.chain = List.copyOf(chain);
        }

        Step currentStep() { return chain.get(current); }
    }

    static final class ExpenseService {
        private final Clock clock;
        private final ApprovalPolicy policy;
        private final DelegationBook delegations;
        private volatile OrgChart org;         // HR sync may replace it at any time
        private final Map<String, Expense> expenses = new ConcurrentHashMap<>();
        private final AtomicLong seq = new AtomicLong();

        ExpenseService(Clock clock, OrgChart org, ApprovalPolicy policy, DelegationBook delegations) {
            this.clock = Objects.requireNonNull(clock, "clock");
            this.org = Objects.requireNonNull(org, "org");
            this.policy = Objects.requireNonNull(policy, "policy");
            this.delegations = Objects.requireNonNull(delegations, "delegations");
        }

        void replaceOrgChart(OrgChart newOrg) { this.org = Objects.requireNonNull(newOrg, "org"); }

        Expense submit(String employee, BigDecimal amount, Category category, String description) {
            OrgChart chart = org;                  // one snapshot for the whole submission
            if (!chart.exists(employee)) throw new ValidationException("Unknown employee " + employee);
            BigDecimal money = toMoney(amount);
            Objects.requireNonNull(category, "category");
            if (description == null || description.isBlank()) throw new ValidationException("Description is required");

            List<Step> chain = new ArrayList<>();
            List<String> notes = new ArrayList<>();
            for (Role role : policy.rolesFor(money)) {
                String who = role.resolve(chart, employee)
                        .orElseThrow(() -> new ValidationException("No " + role + " for " + employee));
                if (who.equals(employee)) {        // rule: never your own approver, go one level up
                    who = chart.managerOf(who).orElseThrow(() -> new ValidationException(employee + " has no one above"));
                    notes.add(role + " is the submitter, moved up to " + who);
                }
                String person = who;
                if (chain.stream().anyMatch(s -> s.approver().equals(person))) {
                    notes.add(role + " skipped, " + person + " is already in the chain");   // rule: one person, one step
                    continue;
                }
                chain.add(new Step(role, who));
            }

            Instant now = clock.instant();
            Expense e = new Expense("E-" + seq.incrementAndGet(), employee, money, category, description, now, chain);
            e.history.add(new AuditEntry(now, "SUBMITTED", employee, null, money.toPlainString()));
            for (String s : notes) e.history.add(new AuditEntry(now, "CHAIN", "system", null, s));
            expenses.put(e.id, e);
            return e;
        }

        void approve(String id, String actor) {
            Expense e = get(id);
            synchronized (e) {                     // check + advance under one lock: a step moves exactly once
                String onBehalfOf = checkCanDecide(e, actor);
                e.history.add(new AuditEntry(clock.instant(), "APPROVED", actor, onBehalfOf, stepLabel(e)));
                e.approvedBy.add(actor);
                e.current++;
                if (e.current == e.chain.size()) e.status = Status.APPROVED;
            }
        }

        void reject(String id, String actor, String reason) {
            if (reason == null || reason.isBlank()) throw new ValidationException("A reason is required to reject");
            Expense e = get(id);
            synchronized (e) {
                String onBehalfOf = checkCanDecide(e, actor);
                e.history.add(new AuditEntry(clock.instant(), "REJECTED", actor, onBehalfOf, stepLabel(e) + ": " + reason));
                e.status = Status.REJECTED;        // a rejection at any step ends the expense
            }
        }

        Expense get(String id) {
            Expense e = expenses.get(id);
            if (e == null) throw new NoSuchElementException("No expense " + id);
            return e;
        }

        /** Returns null if the actor is the assigned approver, else the person they act for. */
        private String checkCanDecide(Expense e, String actor) {
            if (e.status.isClosed()) throw new InvalidStateException(e.id + " is already " + e.status);
            if (actor.equals(e.employee))       // checked first, so no delegation can get around it
                throw new NotAuthorizedException(actor + " cannot decide their own expense " + e.id);
            Step step = e.currentStep();
            int hops = delegations.hops(step.approver(), actor, clock.instant());
            if (hops < 0)
                throw new NotAuthorizedException(actor + " cannot decide " + e.id + ", waiting for " + step);
            if (hops > DelegationBook.MAX_HOPS)
                throw new NotAuthorizedException(actor + " is " + hops + " delegation hops from " + step.approver()
                        + ", the limit is " + DelegationBook.MAX_HOPS);
            if (e.approvedBy.contains(actor))   // one person, one approval per expense
                throw new NotAuthorizedException(actor + " already approved a step of " + e.id);
            if (hops > 0 && e.chain.stream().anyMatch(s -> s.approver().equals(actor)))
                throw new NotAuthorizedException(actor + " holds another step of " + e.id + ", cannot act for " + step.approver());
            return hops == 0 ? null : step.approver();
        }

        private static String stepLabel(Expense e) {
            return "step " + (e.current + 1) + "/" + e.chain.size() + " " + e.currentStep().role();
        }

        static BigDecimal toMoney(BigDecimal amount) {
            if (amount == null) throw new ValidationException("Amount is required");
            if (amount.signum() <= 0) throw new ValidationException("Amount must be positive, got " + amount.toPlainString());
            if (amount.stripTrailingZeros().scale() > 2)
                throw new ValidationException("Amount has more than 2 decimals: " + amount.toPlainString());
            return amount.setScale(2, RoundingMode.UNNECESSARY);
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

    static OrgChart demoOrg() {
        Map<String, String> m = new LinkedHashMap<>();
        m.put("head-eng", "ceo");
        m.put("cfo", "ceo");
        m.put("dir-eng", "head-eng");
        for (String mgr : List.of("mgr-1", "mgr-2", "mgr-3", "mgr-4")) m.put(mgr, "dir-eng");
        m.put("emp-1", "mgr-1");
        m.put("emp-2", "mgr-1");
        m.put("emp-3", "mgr-2");
        m.put("emp-4", "head-eng");
        m.put("fin-1", "cfo");
        Map<String, String> dept = new HashMap<>();
        for (String p : m.keySet()) dept.put(p, "eng");
        dept.put("cfo", "finance");
        dept.put("fin-1", "finance");
        return new OrgChart(m, dept, Map.of("eng", "head-eng", "finance", "cfo"), "fin-1");
    }

    static void print(Expense e) {
        String waiting = e.status.isClosed() ? "" : "  waiting: step " + (e.current + 1) + " " + e.currentStep();
        System.out.printf("%s %-6s %8s  %-9s chain %s%s%n", e.id, e.employee, e.amount.toPlainString(), e.status, e.chain, waiting);
        for (AuditEntry a : e.history) {
            System.out.printf("     %s %-9s by %s  %s%n", show(a.at()), a.action(), a.who(), a.note());
        }
    }

    static void expectError(String name, Runnable action) {
        try {
            action.run();
            System.out.println(name + ": no error (unexpected)");
        } catch (RuntimeException ex) {
            System.out.println(name + ": " + ex.getClass().getSimpleName() + " - " + ex.getMessage());
        }
    }

    static Delegation away(String from, String to, String start, String end) {
        return new Delegation(from, to, LocalDate.parse(start), LocalDate.parse(end));
    }

    public static void main(String[] args) {
        MutableClock clock = new MutableClock(at("2026-12-11T10:00"), IST);
        ApprovalPolicy policy = new ApprovalPolicy(List.of(
                ApprovalRule.upTo("5000.00", Role.MANAGER),
                ApprovalRule.upTo("50000.00", Role.MANAGER, Role.DEPARTMENT_HEAD),
                ApprovalRule.above(Role.MANAGER, Role.DEPARTMENT_HEAD, Role.FINANCE)));
        DelegationBook book = new DelegationBook(IST);
        ExpenseService service = new ExpenseService(clock, demoOrg(), policy, book);

        System.out.println("== Delegations ==");
        book.add(away("mgr-1", "mgr-2", "2026-12-14", "2026-12-18"));
        book.add(away("mgr-2", "mgr-3", "2026-12-16", "2026-12-18"));
        book.add(away("mgr-3", "mgr-4", "2026-12-17", "2026-12-18"));
        book.add(away("head-eng", "mgr-2", "2026-12-14", "2026-12-15"));
        book.add(away("mgr-2", "head-eng", "2026-12-21", "2026-12-23"));
        book.add(away("mgr-1", "emp-2", "2026-12-28", "2026-12-31"));
        expectError("to themselves", () -> book.add(away("mgr-1", "mgr-1", "2026-12-21", "2026-12-22")));
        expectError("ends before start", () -> book.add(away("mgr-4", "mgr-1", "2026-12-22", "2026-12-21")));
        expectError("overlap", () -> book.add(away("mgr-1", "mgr-3", "2026-12-15", "2026-12-16")));
        expectError("cycle", () -> book.add(away("mgr-4", "mgr-1", "2026-12-17", "2026-12-20")));

        System.out.println("== Acting on behalf ==");
        Expense e1 = service.submit("emp-1", new BigDecimal("20000.00"), Category.TRAVEL, "Client visit, 3 nights");
        expectError("Fri 11, not active yet", () -> service.approve(e1.id, "mgr-2"));
        clock.set(at("2026-12-14T11:00"));
        service.approve(e1.id, "mgr-2");
        expectError("Mon 14, step 2 for head-eng", () -> service.approve(e1.id, "mgr-2"));
        clock.set(at("2026-12-14T12:00"));
        service.approve(e1.id, "head-eng");      // still allowed to act while delegating
        Expense e2 = service.submit("emp-2", new BigDecimal("3000.00"), Category.MEALS, "Team dinner");
        clock.set(at("2026-12-16T10:00"));
        service.approve(e2.id, "mgr-3");          // mgr-1 -> mgr-2 -> mgr-3: two hops
        Expense e3 = service.submit("emp-1", new BigDecimal("2500.00"), Category.TRAINING, "Online course");
        clock.set(at("2026-12-17T10:00"));
        expectError("Thu 17, three hops", () -> service.approve(e3.id, "mgr-4"));
        service.approve(e3.id, "mgr-3");
        Expense e4 = service.submit("emp-3", new BigDecimal("12000.00"), Category.EQUIPMENT, "Ergonomic chair");
        clock.set(at("2026-12-21T10:00"));
        expectError("Mon 21, holds another step", () -> service.approve(e4.id, "head-eng"));
        service.approve(e4.id, "mgr-2");
        clock.set(at("2026-12-28T10:00"));
        Expense e5 = service.submit("emp-2", new BigDecimal("1800.00"), Category.TRAVEL, "Airport cab");
        Expense e6 = service.submit("emp-1", new BigDecimal("900.00"), Category.MEALS, "Working lunch");
        expectError("Mon 28, own expense", () -> service.approve(e5.id, "emp-2"));
        expectError("Mon 28, own expense, reject", () -> service.reject(e5.id, "emp-2", "Not needed"));
        service.approve(e6.id, "emp-2");

        System.out.println("== Audit ==");
        for (Expense e : List.of(e1, e2, e3, e4, e5, e6)) print(e);
    }
}
```

```output
== Delegations ==
to themselves: ValidationException - mgr-1 cannot delegate to themselves
ends before start: ValidationException - Delegation ends before it starts: 2026-12-22 > 2026-12-21
overlap: ValidationException - mgr-1 already delegates to mgr-2 from 2026-12-14 to 2026-12-18
cycle: ValidationException - mgr-4 -> mgr-1 would create a cycle on 2026-12-17
== Acting on behalf ==
Fri 11, not active yet: NotAuthorizedException - mgr-2 cannot decide E-1, waiting for MANAGER mgr-1
Mon 14, step 2 for head-eng: NotAuthorizedException - mgr-2 already approved a step of E-1
Thu 17, three hops: NotAuthorizedException - mgr-4 is 3 delegation hops from mgr-1, the limit is 2
Mon 21, holds another step: NotAuthorizedException - head-eng holds another step of E-4, cannot act for mgr-2
Mon 28, own expense: NotAuthorizedException - emp-2 cannot decide their own expense E-5
Mon 28, own expense, reject: NotAuthorizedException - emp-2 cannot decide their own expense E-5
== Audit ==
E-1 emp-1  20000.00  APPROVED  chain [MANAGER mgr-1, DEPARTMENT_HEAD head-eng]
     Fri 11 Dec 10:00 SUBMITTED by emp-1  20000.00
     Mon 14 Dec 11:00 APPROVED  by mgr-2 on behalf of mgr-1  step 1/2 MANAGER
     Mon 14 Dec 12:00 APPROVED  by head-eng  step 2/2 DEPARTMENT_HEAD
E-2 emp-2   3000.00  APPROVED  chain [MANAGER mgr-1]
     Mon 14 Dec 12:00 SUBMITTED by emp-2  3000.00
     Wed 16 Dec 10:00 APPROVED  by mgr-3 on behalf of mgr-1  step 1/1 MANAGER
E-3 emp-1   2500.00  APPROVED  chain [MANAGER mgr-1]
     Wed 16 Dec 10:00 SUBMITTED by emp-1  2500.00
     Thu 17 Dec 10:00 APPROVED  by mgr-3 on behalf of mgr-1  step 1/1 MANAGER
E-4 emp-3  12000.00  SUBMITTED chain [MANAGER mgr-2, DEPARTMENT_HEAD head-eng]  waiting: step 2 DEPARTMENT_HEAD head-eng
     Thu 17 Dec 10:00 SUBMITTED by emp-3  12000.00
     Mon 21 Dec 10:00 APPROVED  by mgr-2  step 1/2 MANAGER
E-5 emp-2   1800.00  SUBMITTED chain [MANAGER mgr-1]  waiting: step 1 MANAGER mgr-1
     Mon 28 Dec 10:00 SUBMITTED by emp-2  1800.00
E-6 emp-1    900.00  APPROVED  chain [MANAGER mgr-1]
     Mon 28 Dec 10:00 SUBMITTED by emp-1  900.00
     Mon 28 Dec 10:00 APPROVED  by emp-2 on behalf of mgr-1  step 1/1 MANAGER
```

### Walkthrough

- Cycle: 17 Dec ko mgr-1 → mgr-2 → mgr-3 → mgr-4 chain hai; mgr-4 → mgr-1 jodna loop band kar deta. Range ka pehla din (17) hi pakda gaya. Overlap: mgr-1 ki 14–18 wali delegation pehle se hai.
- E-1, Fri 11 Dec: mgr-2 ki delegation 14 se shuru hoti hai, isliye abhi authority nahi. Date range injected clock se check hui.
- Mon 14: mgr-2 step 1 mgr-1 ki taraf se approve karta hai. Step 2 ka approver head-eng hai, aur head-eng ne bhi 14–15 ke liye mgr-2 ko delegate kiya hai. Par mgr-2 is expense ka ek step approve kar chuka, toh blocked. head-eng khud approve karta hai: delegation ke baad bhi uski authority hai.
- E-2, Wed 16: mgr-1 → mgr-2 → mgr-3, do hops, allowed. Audit mein "on behalf of mgr-1", beech wala mgr-2 nahi.
- E-3, Thu 17: mgr-4 teen hops door, limit 2, refused; mgr-3 (2 hops) approve karta hai.
- E-4, Mon 21: mgr-2 ne head-eng ko delegate kiya hai, par head-eng step 2 ka approver hai. Wo step 1 bhi le leta toh ek insaan do step. Blocked; mgr-2 khud approve karta hai.
- Mon 28: mgr-1 ne apne team ke emp-2 ko delegate kiya. emp-2 ka apna E-5: approve aur reject dono blocked (check #2). Wahi emp-2 emp-1 ka E-6 mgr-1 ki taraf se approve kar sakta hai.

::: tip
Lock order soch ke rakho: `approve` pehle expense ka lock leta hai, phir andar `DelegationBook` ka (`synchronized hops`). Book kabhi expense ko call nahi karta, isliye order hamesha expense → book, deadlock ka chance nahi. Interviewer "do locks hain, deadlock?" pooche toh yahi jawab hai.
:::

## Level 4: escalation on timeout

::: interview
"Expenses atak jaate hain kyunki approver dekhta hi nahi. Agar koi expense kisi step pe 2 din se zyada ruka rahe, toh use approver ke manager ke paas bhej do, aur history mein ESCALATED dikhe. Ek scheduler har kuch minute `escalateOverdue()` call karega."
:::

### Kya badla aur kyun

1. **Choice: 2 business days, wall-clock 48 ghante nahi.** Friday shaam 18:00 ka expense 48 ghante ke rule se Sunday 18:00 ko escalate ho jaata, jab koi kaam pe hi nahi. Isliye SLA tracker ([mc-f01](#/topic/mc-f01)) wala `BusinessCalendar` laaye, sirf days wala hissa: Sat–Sun weekend, holidays ka set, aur wahi rule ki weekend pe shuru hua wait agle business day ke 00:00 se ginta hai. "2 din" ka matlab: agle 2 business days baad, same time. Rule bol do; 48h wall-clock bhi valid answer hai agar interviewer simple chahe.

2. **`Step` record se class bana.** Escalation pe step ka approver badalta hai, aur step ke paas ab timer hai (`waitingSince`, `escalateAfter`) aur ek `stuck` flag. Badalti cheez = class. `role` final hai: escalate hone pe bhi step DEPARTMENT_HEAD ka hi rehta hai, bas usko ab koi aur sign karega.

3. **Timer har us jagah shuru hota hai jahan step "wait karna" shuru karta hai**: submit pe (step 1), har approve ke baad (agla step), aur escalation ke baad (naye approver ke liye fresh 2 din). Ek hi helper `startWaiting(step, now)`.

4. **Sweep ka algorithm.** Open expenses id order mein (deterministic). Har expense ka lock lo, **lock ke andar dobara check karo** (shayad abhi-abhi approve hua), current step ka `now.isAfter(escalateAfter)` dekho. Overdue hai toh approver = uska manager, history mein ESCALATED, aur timer restart.

5. **Idempotency, bina kisi extra table ke.** Sweep ka decision state se nikalta hai, "pichhli baar kya kiya" se nahi. Escalation timer ko `now + 2 business days` kar deta hai, toh usi minute doosra run us step ko overdue paata hi nahi. Jahan state nahi badalti (upar koi manager hi nahi), wahan `stuck` flag: STUCK event ek hi baar likha jaata hai. Deadline ke exact moment pe escalation nahi (`isAfter`), ek minute baad hai; boundary SLA tracker jaisi.

6. **Escalation target.** Approver ka manager, **aaj ke org chart se**: escalation ek naya decision hai jo abhi ho raha hai, toh abhi ka data sahi hai (chain resolve submission ke snapshot se hua tha, wo nahi badla). Par manager ko skip karo agar wo submitter hai, chain mein pehle se hai, ya is expense ka koi step approve kar chuka hai, aur ek level upar jao. Ye Level 2–3 wala "ek insaan, ek step" rule hai. Upar koi bacha hi nahi (ceo) toh STUCK.

7. **Purane approver ki authority jaati hai.** Escalation step ko reassign karta hai: mgr-1 ab `NotAuthorizedException` paata hai. Alternative: escalation sirf naye insaan ko *jodta* hai aur dono mein se koi bhi kar sake. Dono valid; hum reassign le rahe hain kyunki "abhi kiska wait hai" ka jawab ek naam rehta hai.

`OrgChart`, `Role`, `ApprovalPolicy`, `DelegationBook`, `checkCanDecide` ka logic aur chain resolution **nahi badle** (bas record accessor `approver()` ab field `approver` hai, aur chain-membership check ek chhote `inChain()` helper mein gaya, kyunki escalation bhi isko use karti hai). Delegation escalation ke baad bhi chalti hai, kyunki authority `currentStep().approver` se nikalti hai, jo ab naya approver hai.

**Thread safety.** Sweep aur approve dono expense ka lock lete hain. Race ke dono outcome sahi hain: approve pehle mila toh step aage gaya aur naye step ka timer fresh hai, sweep kuch nahi karta; sweep pehle mila toh approver badal gaya aur purane approver ka click `NotAuthorized` paata hai ("waiting for dir-eng"). Sweep poori map pe ek global lock nahi leta; ek expense ek baar mein, taaki approvals ruke nahi.

| Kab | Step ka timer |
|---|---|
| Submit | Step 1: `escalateAfter = now + 2 business days` |
| Approve, chain baaki hai | Agla step: fresh timer |
| Escalation | Wahi step, naya approver, fresh timer |
| Overdue aur upar koi nahi | `stuck = true`, STUCK ek baar |

```java run
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.*;
import java.time.format.DateTimeFormatter;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicLong;

public class Main {

    enum Status {
        SUBMITTED, APPROVED, REJECTED;

        boolean isClosed() { return this != SUBMITTED; }
    }

    enum Category { TRAVEL, MEALS, EQUIPMENT, TRAINING }

    static final class ValidationException extends RuntimeException { ValidationException(String m) { super(m); } }
    static final class NotAuthorizedException extends RuntimeException { NotAuthorizedException(String m) { super(m); } }
    static final class InvalidStateException extends RuntimeException { InvalidStateException(String m) { super(m); } }

    /** Level 2: the chart also knows departments, their heads and the finance approver. Still just data. */
    static final class OrgChart {
        private final Map<String, String> managerOf;
        private final Map<String, String> departmentOf;
        private final Map<String, String> headOf;
        private final String financeApprover;
        private final Set<String> people = new HashSet<>();

        OrgChart(Map<String, String> managerOf, Map<String, String> departmentOf, Map<String, String> headOf,
                 String financeApprover) {
            managerOf.forEach((p, m) -> {
                if (p.equals(m)) throw new ValidationException(p + " cannot report to themselves");
            });
            this.managerOf = Map.copyOf(managerOf);
            this.departmentOf = Map.copyOf(departmentOf);
            this.headOf = Map.copyOf(headOf);
            this.financeApprover = Objects.requireNonNull(financeApprover, "financeApprover");
            people.addAll(managerOf.keySet());
            people.addAll(managerOf.values());
        }

        boolean exists(String person) { return person != null && people.contains(person); }

        Optional<String> managerOf(String person) { return Optional.ofNullable(managerOf.get(person)); }

        Optional<String> departmentHeadOf(String person) {
            return Optional.ofNullable(departmentOf.get(person)).map(headOf::get);
        }

        String financeApprover() { return financeApprover; }
    }

    /** Each role knows how to find its person in the org chart. */
    enum Role {
        MANAGER { Optional<String> resolve(OrgChart org, String employee) { return org.managerOf(employee); } },
        DEPARTMENT_HEAD { Optional<String> resolve(OrgChart org, String employee) { return org.departmentHeadOf(employee); } },
        FINANCE { Optional<String> resolve(OrgChart org, String employee) { return Optional.of(org.financeApprover()); } };

        abstract Optional<String> resolve(OrgChart org, String employee);
    }

    /** Amounts up to upTo (inclusive) need these roles, in order. upTo == null means "everything above". */
    record ApprovalRule(BigDecimal upTo, List<Role> roles) {
        ApprovalRule {
            roles = List.copyOf(roles);
            if (roles.isEmpty()) throw new ValidationException("A rule needs at least one role");
        }

        static ApprovalRule upTo(String amount, Role... roles) { return new ApprovalRule(new BigDecimal(amount), List.of(roles)); }
        static ApprovalRule above(Role... roles) { return new ApprovalRule(null, List.of(roles)); }

        boolean covers(BigDecimal amount) { return upTo == null || amount.compareTo(upTo) <= 0; }
    }

    /** Ordered rules, checked once when the policy is built. The service never sees a threshold. */
    record ApprovalPolicy(List<ApprovalRule> rules) {
        ApprovalPolicy {
            rules = List.copyOf(rules);
            if (rules.isEmpty()) throw new ValidationException("Policy needs at least one rule");
            for (int i = 0; i < rules.size(); i++) {
                ApprovalRule r = rules.get(i);
                boolean last = i == rules.size() - 1;
                if (last && r.upTo() != null) throw new ValidationException("The last rule must cover every amount, use above()");
                if (!last && r.upTo() == null) throw new ValidationException("Only the last rule can be open-ended");
                if (i > 0 && !last && r.upTo().compareTo(rules.get(i - 1).upTo()) <= 0)
                    throw new ValidationException("Limits must increase: " + r.upTo() + " after " + rules.get(i - 1).upTo());
            }
        }

        List<Role> rolesFor(BigDecimal amount) {
            for (ApprovalRule r : rules) if (r.covers(amount)) return r.roles();
            throw new IllegalStateException("unreachable: the last rule covers everything");
        }
    }

    /** Level 4: a step's approver can change (escalation) and it has timers, so it is a class now. */
    static final class Step {
        final Role role;
        String approver;
        Instant waitingSince;
        Instant escalateAfter;                  // 2 business days after waitingSince
        boolean stuck;                          // overdue, nobody above to escalate to (flag: report it once)

        Step(Role role, String approver) { this.role = role; this.approver = approver; }

        @Override public String toString() { return role + " " + approver; }
    }

    /** Sat-Sun weekend plus holidays, in one zone. Same idea as the SLA tracker (mc-f01), days only. */
    static final class BusinessCalendar {
        private final ZoneId zone;
        private final Set<LocalDate> holidays;

        BusinessCalendar(ZoneId zone, Set<LocalDate> holidays) {
            this.zone = Objects.requireNonNull(zone, "zone");
            this.holidays = Set.copyOf(holidays);
        }

        boolean isBusinessDay(LocalDate d) {
            DayOfWeek w = d.getDayOfWeek();
            return w != DayOfWeek.SATURDAY && w != DayOfWeek.SUNDAY && !holidays.contains(d);
        }

        /** A start on a non-business day counts from 00:00 of the next business day; then same time, n days on. */
        Instant addBusinessDays(Instant start, int days) {
            LocalDateTime from = LocalDateTime.ofInstant(start, zone);
            if (!isBusinessDay(from.toLocalDate())) {
                LocalDate d = from.toLocalDate();
                do { d = d.plusDays(1); } while (!isBusinessDay(d));
                from = d.atStartOfDay();
            }
            LocalDate d = from.toLocalDate();
            for (int left = days; left > 0; ) {
                d = d.plusDays(1);
                if (isBusinessDay(d)) left--;
            }
            return d.atTime(from.toLocalTime()).atZone(zone).toInstant();
        }
    }

    /** onBehalfOf is null when the actor is the assigned approver. */
    record AuditEntry(Instant at, String action, String actor, String onBehalfOf, String note) {
        String who() { return onBehalfOf == null ? actor : actor + " on behalf of " + onBehalfOf; }
    }

    /** "from" is out of office on [start, end] (inclusive dates in the company zone); "to" may act for them. */
    record Delegation(String from, String to, LocalDate start, LocalDate end) {
        Delegation {
            Objects.requireNonNull(from, "from");
            Objects.requireNonNull(to, "to");
            Objects.requireNonNull(start, "start");
            Objects.requireNonNull(end, "end");
            if (from.equals(to)) throw new ValidationException(from + " cannot delegate to themselves");
            if (end.isBefore(start)) throw new ValidationException("Delegation ends before it starts: " + start + " > " + end);
        }

        boolean activeOn(LocalDate day) { return !day.isBefore(start) && !day.isAfter(end); }

        boolean overlaps(Delegation o) { return !o.end.isBefore(start) && !o.start.isAfter(end); }
    }

    /** All delegations. Invariant: no cycles on any day, so walking a chain always ends. */
    static final class DelegationBook {
        static final int MAX_HOPS = 2;          // A -> B -> C is fine, a third hop is not followed

        private final ZoneId zone;
        private final Map<String, List<Delegation>> byFrom = new HashMap<>();

        DelegationBook(ZoneId zone) { this.zone = Objects.requireNonNull(zone, "zone"); }

        synchronized void add(Delegation d) {
            for (Delegation old : byFrom.getOrDefault(d.from(), List.of()))
                if (old.overlaps(d)) throw new ValidationException(d.from() + " already delegates to " + old.to()
                        + " from " + old.start() + " to " + old.end());
            for (LocalDate day = d.start(); !day.isAfter(d.end()); day = day.plusDays(1)) {
                for (String cur = d.to(); cur != null; cur = delegateOn(cur, day))
                    if (cur.equals(d.from()))
                        throw new ValidationException(d.from() + " -> " + d.to() + " would create a cycle on " + day);
            }
            byFrom.computeIfAbsent(d.from(), k -> new ArrayList<>()).add(d);
        }

        /** How many delegation hops lead from the assigned approver to the actor at this moment; -1 if none. */
        synchronized int hops(String assigned, String actor, Instant at) {
            LocalDate day = LocalDate.ofInstant(at, zone);
            int hop = 0;
            for (String cur = assigned; cur != null; cur = delegateOn(cur, day), hop++)
                if (cur.equals(actor)) return hop;
            return -1;
        }

        private String delegateOn(String person, LocalDate day) {
            for (Delegation d : byFrom.getOrDefault(person, List.of())) if (d.activeOn(day)) return d.to();
            return null;
        }
    }

    static final class Expense {
        final String id;
        final String employee;
        final BigDecimal amount;
        final Category category;
        final String description;
        final Instant submittedAt;
        final List<Step> chain;                // resolved once, at submission
        int current;                           // index of the step waiting for a decision
        Status status = Status.SUBMITTED;
        final Set<String> approvedBy = new HashSet<>();   // people who already approved a step
        final List<AuditEntry> history = new ArrayList<>();

        Expense(String id, String employee, BigDecimal amount, Category category, String description,
                Instant submittedAt, List<Step> chain) {
            this.id = id; this.employee = employee; this.amount = amount; this.category = category;
            this.description = description; this.submittedAt = submittedAt; this.chain = List.copyOf(chain);
        }

        Step currentStep() { return chain.get(current); }
    }

    static final class ExpenseService {
        private final Clock clock;
        private final ApprovalPolicy policy;
        private final DelegationBook delegations;
        private final BusinessCalendar calendar;
        private volatile OrgChart org;         // HR sync may replace it at any time
        private final Map<String, Expense> expenses = new ConcurrentHashMap<>();
        private final AtomicLong seq = new AtomicLong();

        static final int ESCALATE_AFTER_DAYS = 2;

        ExpenseService(Clock clock, OrgChart org, ApprovalPolicy policy, DelegationBook delegations,
                       BusinessCalendar calendar) {
            this.clock = Objects.requireNonNull(clock, "clock");
            this.org = Objects.requireNonNull(org, "org");
            this.policy = Objects.requireNonNull(policy, "policy");
            this.delegations = Objects.requireNonNull(delegations, "delegations");
            this.calendar = Objects.requireNonNull(calendar, "calendar");
        }

        void replaceOrgChart(OrgChart newOrg) { this.org = Objects.requireNonNull(newOrg, "org"); }

        Expense submit(String employee, BigDecimal amount, Category category, String description) {
            OrgChart chart = org;                  // one snapshot for the whole submission
            if (!chart.exists(employee)) throw new ValidationException("Unknown employee " + employee);
            BigDecimal money = toMoney(amount);
            Objects.requireNonNull(category, "category");
            if (description == null || description.isBlank()) throw new ValidationException("Description is required");

            List<Step> chain = new ArrayList<>();
            List<String> notes = new ArrayList<>();
            for (Role role : policy.rolesFor(money)) {
                String who = role.resolve(chart, employee)
                        .orElseThrow(() -> new ValidationException("No " + role + " for " + employee));
                if (who.equals(employee)) {        // rule: never your own approver, go one level up
                    who = chart.managerOf(who).orElseThrow(() -> new ValidationException(employee + " has no one above"));
                    notes.add(role + " is the submitter, moved up to " + who);
                }
                String person = who;
                if (chain.stream().anyMatch(s -> s.approver.equals(person))) {
                    notes.add(role + " skipped, " + person + " is already in the chain");   // rule: one person, one step
                    continue;
                }
                chain.add(new Step(role, who));
            }

            Instant now = clock.instant();
            Expense e = new Expense("E-" + seq.incrementAndGet(), employee, money, category, description, now, chain);
            startWaiting(e.currentStep(), now);
            e.history.add(new AuditEntry(now, "SUBMITTED", employee, null, money.toPlainString()));
            for (String s : notes) e.history.add(new AuditEntry(now, "CHAIN", "system", null, s));
            expenses.put(e.id, e);
            return e;
        }

        void approve(String id, String actor) {
            Expense e = get(id);
            synchronized (e) {                     // check + advance under one lock: a step moves exactly once
                String onBehalfOf = checkCanDecide(e, actor);
                e.history.add(new AuditEntry(clock.instant(), "APPROVED", actor, onBehalfOf, stepLabel(e)));
                e.approvedBy.add(actor);
                e.current++;
                if (e.current == e.chain.size()) e.status = Status.APPROVED;
                else startWaiting(e.currentStep(), clock.instant());
            }
        }

        void reject(String id, String actor, String reason) {
            if (reason == null || reason.isBlank()) throw new ValidationException("A reason is required to reject");
            Expense e = get(id);
            synchronized (e) {
                String onBehalfOf = checkCanDecide(e, actor);
                e.history.add(new AuditEntry(clock.instant(), "REJECTED", actor, onBehalfOf, stepLabel(e) + ": " + reason));
                e.status = Status.REJECTED;        // a rejection at any step ends the expense
            }
        }

        /**
         * Called by a scheduler. An overdue step moves to the approver's manager. The check is repeated under the
         * expense lock, and escalation restarts the step's timer, so a second run at the same moment changes nothing.
         */
        List<String> escalateOverdue() {
            Instant now = clock.instant();
            OrgChart chart = org;               // escalation is a new decision: use today's org chart
            List<String> events = new ArrayList<>();
            List<Expense> open = expenses.values().stream()
                    .filter(e -> !e.status.isClosed())
                    .sorted(Comparator.comparingLong(e -> Long.parseLong(e.id.substring(2))))
                    .toList();
            for (Expense e : open) {
                synchronized (e) {
                    if (e.status.isClosed()) continue;          // decided after we listed it
                    Step s = e.currentStep();
                    String label = e.id + " step " + (e.current + 1);
                    if (!now.isAfter(s.escalateAfter) || s.stuck) continue;
                    String target = escalationTarget(chart, e, s.approver);
                    if (target == null) {
                        s.stuck = true;
                        e.history.add(new AuditEntry(now, "STUCK", "system", null, s.approver + " has no one above"));
                        events.add("STUCK " + label + " at " + s.approver);
                        continue;
                    }
                    String from = s.approver;
                    s.approver = target;
                    startWaiting(s, now);
                    e.history.add(new AuditEntry(now, "ESCALATED", "system", null, "step " + (e.current + 1) + " " + from + " -> " + target));
                    events.add("ESCALATED " + label + " " + from + " -> " + target);
                }
            }
            return events;
        }

        /** The approver's manager, skipping the submitter and anyone already in the chain or already approved. */
        private static String escalationTarget(OrgChart chart, Expense e, String approver) {
            String m = chart.managerOf(approver).orElse(null);
            while (m != null && (m.equals(e.employee) || inChain(e, m) || e.approvedBy.contains(m)))
                m = chart.managerOf(m).orElse(null);
            return m;
        }

        private void startWaiting(Step s, Instant now) {
            s.waitingSince = now;
            s.escalateAfter = calendar.addBusinessDays(now, ESCALATE_AFTER_DAYS);
            s.stuck = false;
        }

        private static boolean inChain(Expense e, String person) {
            return e.chain.stream().anyMatch(s -> s.approver.equals(person));
        }

        Expense get(String id) {
            Expense e = expenses.get(id);
            if (e == null) throw new NoSuchElementException("No expense " + id);
            return e;
        }

        /** Returns null if the actor is the assigned approver, else the person they act for. */
        private String checkCanDecide(Expense e, String actor) {
            if (e.status.isClosed()) throw new InvalidStateException(e.id + " is already " + e.status);
            if (actor.equals(e.employee))       // checked first, so no delegation can get around it
                throw new NotAuthorizedException(actor + " cannot decide their own expense " + e.id);
            Step step = e.currentStep();
            int hops = delegations.hops(step.approver, actor, clock.instant());
            if (hops < 0)
                throw new NotAuthorizedException(actor + " cannot decide " + e.id + ", waiting for " + step);
            if (hops > DelegationBook.MAX_HOPS)
                throw new NotAuthorizedException(actor + " is " + hops + " delegation hops from " + step.approver
                        + ", the limit is " + DelegationBook.MAX_HOPS);
            if (e.approvedBy.contains(actor))   // one person, one approval per expense
                throw new NotAuthorizedException(actor + " already approved a step of " + e.id);
            if (hops > 0 && inChain(e, actor))
                throw new NotAuthorizedException(actor + " holds another step of " + e.id + ", cannot act for " + step.approver);
            return hops == 0 ? null : step.approver;
        }

        private static String stepLabel(Expense e) {
            return "step " + (e.current + 1) + "/" + e.chain.size() + " " + e.currentStep().role;
        }

        static BigDecimal toMoney(BigDecimal amount) {
            if (amount == null) throw new ValidationException("Amount is required");
            if (amount.signum() <= 0) throw new ValidationException("Amount must be positive, got " + amount.toPlainString());
            if (amount.stripTrailingZeros().scale() > 2)
                throw new ValidationException("Amount has more than 2 decimals: " + amount.toPlainString());
            return amount.setScale(2, RoundingMode.UNNECESSARY);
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

    static OrgChart demoOrg() {
        Map<String, String> m = new LinkedHashMap<>();
        m.put("head-eng", "ceo");
        m.put("cfo", "ceo");
        m.put("dir-eng", "head-eng");
        for (String mgr : List.of("mgr-1", "mgr-2", "mgr-3", "mgr-4")) m.put(mgr, "dir-eng");
        m.put("emp-1", "mgr-1");
        m.put("emp-2", "mgr-1");
        m.put("emp-3", "mgr-2");
        m.put("emp-4", "head-eng");
        m.put("fin-1", "cfo");
        Map<String, String> dept = new HashMap<>();
        for (String p : m.keySet()) dept.put(p, "eng");
        dept.put("cfo", "finance");
        dept.put("fin-1", "finance");
        return new OrgChart(m, dept, Map.of("eng", "head-eng", "finance", "cfo"), "fin-1");
    }

    static void print(Expense e) {
        String waiting = e.status.isClosed() ? "" : "  waiting: step " + (e.current + 1) + " " + e.currentStep();
        System.out.printf("%s %-6s %8s  %-9s chain %s%s%n", e.id, e.employee, e.amount.toPlainString(), e.status, e.chain, waiting);
        for (AuditEntry a : e.history) {
            System.out.printf("     %s %-9s by %s  %s%n", show(a.at()), a.action(), a.who(), a.note());
        }
    }

    static void expectError(String name, Runnable action) {
        try {
            action.run();
            System.out.println(name + ": no error (unexpected)");
        } catch (RuntimeException ex) {
            System.out.println(name + ": " + ex.getClass().getSimpleName() + " - " + ex.getMessage());
        }
    }

    static Delegation away(String from, String to, String start, String end) {
        return new Delegation(from, to, LocalDate.parse(start), LocalDate.parse(end));
    }

    static void timers(Expense e) {
        Step s = e.currentStep();
        System.out.printf("%s %-6s step %d %-20s waiting since %s  escalate after %s%n", e.id, e.employee,
                e.current + 1, s, show(s.waitingSince), show(s.escalateAfter));
    }

    static void sweep(MutableClock clock, ExpenseService service, String when) {
        clock.set(at(when));
        System.out.println("sweep " + show(clock.instant()) + " -> " + service.escalateOverdue());
    }

    public static void main(String[] args) {
        MutableClock clock = new MutableClock(at("2026-12-10T15:00"), IST);
        ApprovalPolicy policy = new ApprovalPolicy(List.of(
                ApprovalRule.upTo("5000.00", Role.MANAGER),
                ApprovalRule.upTo("50000.00", Role.MANAGER, Role.DEPARTMENT_HEAD),
                ApprovalRule.above(Role.MANAGER, Role.DEPARTMENT_HEAD, Role.FINANCE)));
        DelegationBook book = new DelegationBook(IST);
        BusinessCalendar calendar = new BusinessCalendar(IST, Set.of(LocalDate.of(2026, 12, 25)));
        ExpenseService service = new ExpenseService(clock, demoOrg(), policy, book, calendar);

        System.out.println("== Timers ==");
        Expense e1 = service.submit("emp-1", new BigDecimal("20000.00"), Category.TRAVEL, "Client visit, 3 nights");
        clock.set(at("2026-12-11T10:00"));
        Expense e2 = service.submit("emp-3", new BigDecimal("3000.00"), Category.MEALS, "Team dinner");
        clock.set(at("2026-12-12T11:00"));
        Expense e3 = service.submit("emp-4", new BigDecimal("4000.00"), Category.TRAINING, "Workshop seat");
        for (Expense e : List.of(e1, e2, e3)) timers(e);

        System.out.println("== Sweeps ==");
        clock.set(at("2026-12-14T12:00"));
        service.approve(e2.id, "mgr-2");
        sweep(clock, service, "2026-12-14T15:00");
        sweep(clock, service, "2026-12-14T15:01");
        sweep(clock, service, "2026-12-14T15:01");
        clock.set(at("2026-12-14T15:30"));
        expectError("old approver after escalation", () -> service.approve(e1.id, "mgr-1"));
        clock.set(at("2026-12-16T10:00"));
        service.approve(e1.id, "dir-eng");
        sweep(clock, service, "2026-12-16T10:00");
        sweep(clock, service, "2026-12-18T10:01");
        sweep(clock, service, "2026-12-18T10:01");
        clock.set(at("2026-12-21T09:30"));
        service.approve(e3.id, "ceo");
        service.approve(e1.id, "ceo");

        System.out.println("== Escalation skips the chain, holiday on 25 Dec ==");
        clock.set(at("2026-12-23T10:00"));
        Expense e4 = service.submit("mgr-3", new BigDecimal("20000.00"), Category.EQUIPMENT, "Team laptops repair");
        timers(e4);
        sweep(clock, service, "2026-12-28T10:00");
        sweep(clock, service, "2026-12-28T10:01");

        System.out.println("== Audit ==");
        for (Expense e : List.of(e1, e3, e4)) print(e);

    }
}
```

```output
== Timers ==
E-1 emp-1  step 1 MANAGER mgr-1        waiting since Thu 10 Dec 15:00  escalate after Mon 14 Dec 15:00
E-2 emp-3  step 1 MANAGER mgr-2        waiting since Fri 11 Dec 10:00  escalate after Tue 15 Dec 10:00
E-3 emp-4  step 1 MANAGER head-eng     waiting since Sat 12 Dec 11:00  escalate after Wed 16 Dec 00:00
== Sweeps ==
sweep Mon 14 Dec 15:00 -> []
sweep Mon 14 Dec 15:01 -> [ESCALATED E-1 step 1 mgr-1 -> dir-eng]
sweep Mon 14 Dec 15:01 -> []
old approver after escalation: NotAuthorizedException - mgr-1 cannot decide E-1, waiting for MANAGER dir-eng
sweep Wed 16 Dec 10:00 -> [ESCALATED E-3 step 1 head-eng -> ceo]
sweep Fri 18 Dec 10:01 -> [ESCALATED E-1 step 2 head-eng -> ceo, STUCK E-3 step 1 at ceo]
sweep Fri 18 Dec 10:01 -> []
== Escalation skips the chain, holiday on 25 Dec ==
E-4 mgr-3  step 1 MANAGER dir-eng      waiting since Wed 23 Dec 10:00  escalate after Mon 28 Dec 10:00
sweep Mon 28 Dec 10:00 -> []
sweep Mon 28 Dec 10:01 -> [ESCALATED E-4 step 1 dir-eng -> ceo]
== Audit ==
E-1 emp-1  20000.00  APPROVED  chain [MANAGER dir-eng, DEPARTMENT_HEAD ceo]
     Thu 10 Dec 15:00 SUBMITTED by emp-1  20000.00
     Mon 14 Dec 15:01 ESCALATED by system  step 1 mgr-1 -> dir-eng
     Wed 16 Dec 10:00 APPROVED  by dir-eng  step 1/2 MANAGER
     Fri 18 Dec 10:01 ESCALATED by system  step 2 head-eng -> ceo
     Mon 21 Dec 09:30 APPROVED  by ceo  step 2/2 DEPARTMENT_HEAD
E-3 emp-4   4000.00  APPROVED  chain [MANAGER ceo]
     Sat 12 Dec 11:00 SUBMITTED by emp-4  4000.00
     Wed 16 Dec 10:00 ESCALATED by system  step 1 head-eng -> ceo
     Fri 18 Dec 10:01 STUCK     by system  ceo has no one above
     Mon 21 Dec 09:30 APPROVED  by ceo  step 1/1 MANAGER
E-4 mgr-3  20000.00  SUBMITTED chain [MANAGER ceo, DEPARTMENT_HEAD head-eng]  waiting: step 1 MANAGER ceo
     Wed 23 Dec 10:00 SUBMITTED by mgr-3  20000.00
     Mon 28 Dec 10:01 ESCALATED by system  step 1 dir-eng -> ceo
```

### Walkthrough

- Timers: E-1 Thursday 15:00 + 2 = Friday, Monday → Mon 14 Dec 15:00. E-2 Friday 10:00 → Tue 15 Dec 10:00. E-3 Saturday ko submit: Monday 00:00 se gina, +2 = Wed 16 Dec 00:00.
- Mon 15:00 pe E-1 exactly deadline pe hai, toh kuch nahi; 15:01 pe mgr-1 → dir-eng. Usi minute doosra sweep `[]`: escalation ne timer Wed 16 15:01 kar diya tha. E-2 Monday 12:00 pe approve ho gaya, toh sweep ki list mein aata hi nahi.
- Escalation ke baad mgr-1 ka click reject: step ab dir-eng ka hai.
- Wed 16 10:00: dir-eng step 1 approve karta hai, step 2 (head-eng) ka timer abhi se, Fri 18 10:00 tak. Usi sweep mein E-3 (deadline Wed 00:00) head-eng → ceo.
- Fri 18 10:01: E-1 ka step 2 head-eng → ceo. E-3 ab ceo pe overdue hai, upar koi nahi: STUCK, aur doosre sweep mein dobara nahi.
- E-4: mgr-3 ka 20,000 ka claim, chain [dir-eng, head-eng]. Wed 23 + 2 business days: Thu 24, (25 Dec holiday, weekend) Mon 28 → Mon 28 10:00. dir-eng ka manager head-eng hai, par wo step 2 pe pehle se hai, toh skip karke ceo.
- Audit mein chain ab current approvers dikhati hai (dir-eng, ceo); asli kahani ESCALATED lines batati hain: kaun tha, kisko gaya, kab.

::: warn
Sabse common non-idempotent sweep: overdue ko `submittedAt + 2 days` se nikaalna aur escalation pe kuch reset na karna. Har run use dobara overdue paata hai aur har 5 minute mein ek level upar bhejta hai: 20 minute mein expense CEO ke paas. Overdue hamesha "is step pe is approver ka wait kab shuru hua" se gino, aur escalation pe wahi restart karo.
:::

::: note
24 ghante pe reminder optional tha. Pattern wahi hai: step pe `remindAt` (1 business day) aur `reminded` flag; sweep mein overdue nahi hai par `!now.isBefore(remindAt) && !reminded` ho toh REMINDER likho aur flag set karo; `startWaiting` flag reset kare. Flag hi idempotency hai.
:::

## Rules engine or code?

::: interview
"Finance kehta hai limits har quarter badalti hain, aur ab category bhi matter karegi: TRAVEL 20,000 se upar ho toh travel desk bhi approve kare. Kya tum rules engine lagaoge?"
:::

Seedha "haan, Drools" ya "nahi, code" mat bolo. Ek ladder hai, aur tum batao ki abhi kaunsi seedhi pe ho:

1. **Constants code mein.** `if (amount <= 5000)`. Sirf tab theek jab rule kabhi nahi badalta. Yahan pehle din se galat, kyunki interviewer ne bola tha "limits badalti hain".
2. **Policy as data** (jo humne banaya). `ApprovalPolicy` ek list of rules hai jo config file, DB table ya admin screen se load ho sakti hai. Limits aur roles badalna = data change, deploy nahi. Code chhota, type-safe, aur policy constructor mein validate hoti hai.
3. **Strategy.** Jab logic ka *shape* badalta hai, sirf numbers nahi: category-wise chain, country-wise rules, "project budget se upar ho toh PMO". `interface ApprovalPolicy { List<Role> rolesFor(Expense e); }` aur alag implementations (`AmountPolicy`, `CategoryAwarePolicy`), ya ek composite jo dono ke roles jodta hai. Har nayi shape = naya code + unit tests. Service phir bhi nahi badalti, kyunki wo bas `rolesFor` poochti hai.
4. **Config/DSL ya rules engine.** Decision table (JSON/YAML), ek chhota expression DSL, ya engine (Drools, DMN). Tab, jab:

| Signal | Code / Strategy hi rakho | Config / DSL pe jao |
|---|---|---|
| Kaun badalta hai | Engineers, sprint mein | Finance/ops, bina deploy ke, hafte mein kai baar |
| Kitne dimensions | 1–2 (amount, category) | Bahut saare (amount × category × country × grade × project) |
| Rules ki ginti | Dus ke andar | Sau mein, alag teams ke |
| Testing | Unit tests kaafi | "Is rule change ka asar kin pending expenses pe?" simulation chahiye |
| Audit | Git history kaafi | Har rule version ka record, kis expense pe kaunsa version laga |

Do baatein jo dono raaston pe zaroori hain. **Versioning**: expense pe `policyVersion` store karo, jaise chain freeze hoti hai; badli hui policy sirf naye expenses pe lage. **Validation**: config se aayi policy bhi wahi checks paas kare jo hamara constructor karta hai (limits badhte hue, catch-all rule, roles non-empty), warna ek typo saare bade expenses ko sirf manager se paas karwa dega.

Data-driven policy config mein kuch aisi dikhti hai:

```json
{
  "version": 7,
  "rules": [
    { "upTo": "5000.00",  "roles": ["MANAGER"] },
    { "upTo": "50000.00", "roles": ["MANAGER", "DEPARTMENT_HEAD"] },
    { "upTo": null,       "roles": ["MANAGER", "DEPARTMENT_HEAD", "FINANCE"] }
  ]
}
```

Interview mein achha jawab: "Abhi Strategy + data-driven rules, kyunki 3 rules hain aur engineers hi badalte hain. Jab finance khud rules badalne lage aur dimensions badh jaayein, tab decision table, version ke saath. Engine ka cost (seekhna, debug karna, testing) tabhi justify hota hai."

## What the interviewer grades

| Kya dekhte hain | Strong signal | Weak signal |
|---|---|---|
| Clarifying | Decimals, top-of-chart, reject reason, closed expense pe action poocha | Seedha code; "CEO ka expense?" pe atak gaye |
| Money | `BigDecimal` scale 2, extra decimals reject, `compareTo` | `double`, `equals`, chupke se rounding |
| Policy | Rules as data, constructor mein validate, inclusive boundary bola | Service mein `if/else` thresholds |
| Snapshot | Chain submission pe freeze, reason bola, org change demo | Har approve pe chain dobara resolve |
| Authorization | Self-approval check sabse pehle, four-eyes, delegation hop limit + cycle | Delegate ko approver bana diya, khud ka expense approve ho gaya |
| Concurrency | Per-expense lock, check + advance ek saath, threaded demo aggregates | Koi lock nahi, ya poori service pe ek global lock |
| Scheduler | Idempotent sweep, business-day timer, re-check under lock | Har run escalate, `submittedAt` se overdue |
| Absorbing change | Har level pe kaunsi classes nahi badli, wo bola | Har level pe service ka rewrite |

## Common mistakes

- Amount `double` mein, ya `BigDecimal` ko `equals` se compare karna (5000.0 vs 5000.00 alag).
- 10.005 ko chupke se round kar dena, reject karne ki jagah.
- Thresholds service ke `if/else` mein; limit badli toh code deploy.
- Limit inclusive hai ya exclusive, ye na bolna aur demo mein boundary (5,000.00 vs 5,000.01) na dikhana.
- Chain ko har approve pe org chart se dobara nikaalna; org badla toh expense ka step ya chain ki length beech mein badal jaati hai.
- Manager = department head wale case mein ek insaan se do baar approve karwana.
- Check aur `current++` ke beech lock na hona: double-click se do steps aage, department head skip.
- Self-approval ka check sirf direct path pe; delegation se employee apna hi expense paas kar leta hai.
- Delegation chain bina cycle check ke follow karna: A → B → A pe infinite loop.
- Escalation sweep jo idempotent nahi: har run ek level upar, ya ek hi expense ke liye har 5 minute mein ESCALATED event.

## Scale follow-up: millions of expenses

::: interview
"Company 2 lakh logon ki hai, mahine mein 30 lakh expenses aate hain, aur app ke 6 instances chal rahe hain. Kya badlega?"
:::

1. **State DB mein, step rows ke saath.** Tables: `expense` (status, current_step, version), `approval_step` (expense_id, step_no, role, approver_id, status, waiting_since, escalate_after), aur append-only `expense_event` (audit). In-memory `synchronized` ki jagah **conditional update**: `UPDATE approval_step SET status = 'APPROVED' WHERE expense_id = ? AND step_no = ? AND status = 'PENDING'`; 1 row update hui toh tum jeete, 0 toh kisi aur ne pehle kar diya. Ye optimistic locking hai; transaction aur isolation ke liye [sql-14](#/topic/sql-14), locks ke liye [sql-15](#/topic/sql-15).
2. **Workflow engine ya apni state machine?** Temporal/Camunda jaisa engine timers, retries aur history free deta hai, par ek naya system chalana padta hai. Approval chain chhoti aur linear hai, toh step rows + sweep kaafi hain. Jab parallel approvals, branching aur hafton lambe flows aayein, tab engine socho. Ye trade-off khud bolo.
3. **Sweep ek distributed scheduled job.** `(status, escalate_after)` pe index ([sql-12](#/topic/sql-12)), toh query sirf overdue rows uthati hai. 6 instances ek saath sweep na karein, isliye batch claim: `SELECT ... FOR UPDATE SKIP LOCKED LIMIT 500` ya lease row. Update phir bhi conditional (`WHERE escalate_after = :old`), taaki do workers ek step ko do baar escalate na karein. Ye [Distributed Job Scheduler](#/topic/hld-d17) wala design hai.
4. **Notifications queue se, outbox ke saath.** Approve/escalate wali transaction mein hi ek outbox row likho; relay use queue pe daalta hai aur consumer email/Slack bhejta hai ([CQRS, event sourcing & outbox](#/topic/hld-19), [queues](#/topic/hld-18), [Notification System](#/topic/hld-d07)). Retries ke saath duplicate na jaaye, isliye event id idempotency key hai ([hld-17](#/topic/hld-17)).
5. **"Meri pending approvals" inbox.** Index `(approver_id, status)` pe. Delegation ke saath query "mera + jinhone mujhe aaj delegate kiya, unka" ban jaati hai; delegation table pe `(to_id, start_date, end_date)` index, ya inbox ko ek read model mein denormalise karo jo delegation change pe update ho.
6. **Org chart aur policy ka source.** HR system se sync, cache ke saath; policy version expense pe store. Kisi ke jaane pe uske pending steps ka bulk reassign ek admin job hai, chupke se re-resolve nahi, ye Level 2 wala snapshot rule hi hai.

## Quick recap

- Pehle poocho: decimals, top-of-chart ka approver, reject reason, closed expense pe action, concurrent clicks.
- Paisa `BigDecimal` scale 2; extra decimals reject, round nahi; compare `compareTo` se.
- Teen exceptions: Validation (input), NotAuthorized (banda), InvalidState (closed).
- Approval policy data hai: ordered rules, inclusive limits, constructor mein validate. `Role` enum khud org chart se apna banda dhoondhta hai.
- Chain submission pe freeze: org ya policy beech mein badle toh bhi expense ki chain wahi. Ek insaan chain mein ek baar; koi apna approver nahi.
- Per-expense lock mein check + advance; bina lock double-click department head ko skip kar deta hai.
- Delegation: date range clock se, max 2 hops, cycle add pe reject, original approver ki authority bani rehti hai, audit "X on behalf of Y". Self-approval check sabse pehle.
- Escalation: 2 business days (mc-f01 ka calendar), timer har wait ke start pe, sweep lock ke andar re-check karta hai, escalation timer restart karti hai, isliye idempotent. Target chain aur submitter ko skip karta hai; upar koi nahi toh STUCK ek baar.
- Scale: step rows + conditional updates, indexed sweep with `SKIP LOCKED` claims, outbox + queue se notifications.

::: card
@q Approval chain submission pe resolve karke freeze kyun karte ho?
@a Org mid-flight badalta hai (manager team badle, company chhode) aur policy bhi. Har approve pe dobara resolve karo toh beech mein step ka approver ya chain ki length badal jaati hai, aur "is expense ko kisne approve karna tha" ka fixed jawab nahi rehta. Isliye submit pe snapshot; approver chala jaaye toh escalation ya explicit admin reassign.
:::

::: card
@q Approval thresholds `if/else` mein kyun nahi?
@a Limits aur roles business badalta rehta hai. `ApprovalPolicy` = ordered list of `ApprovalRule(upTo, roles)`, constructor mein validate (limits badhte hue, aakhri rule catch-all). Limit badli toh data change, service ka code nahi; config ya DB se load ho sakti hai.
:::

::: card
@q 5,000 limit inclusive hai ya exclusive, aur kaise dikhaoge?
@a Clarify karke ek choose karo; humne inclusive liya (`amount.compareTo(upTo) <= 0`). Demo mein exactly boundary: 5000.00 → sirf MANAGER, 5000.01 → MANAGER + DEPARTMENT_HEAD.
:::

::: card
@q Employee ka manager hi uska department head hai. Chain?
@a Rule: ek insaan chain mein ek hi baar. MANAGER = head-eng, DEPARTMENT_HEAD = head-eng, toh doosra step skip aur audit mein CHAIN note. Aur agar resolve hua approver khud submitter ho, toh us step ko ek level upar bhejo.
:::

::: card
@q Expense pe per-expense lock kyun? Bina lock kya bug hai?
@a Approve "check current approver, phir `current++`" hai. Do clicks dono check paas kar lein toh dono `current++` karte hain: step 1 aur 2 dono aage, department head skip, bada expense ek insaan ne paas kar diya. `synchronized (expense)` mein check + advance; lock per expense taaki baaki expenses parallel chalein.
:::

::: card
@q Delegation chain A → B → C kaise handle ki?
@a Max 2 hops follow karte hain (A chhutti pe, B bhi chhutti pe, toh C). Teesra hop nahi, taaki accountability saaf rahe. Cycle `add()` pe hi reject: range ke har din `to` se chain follow karo, `from` mile toh cycle. Isliye walk hamesha khatam hota hai.
:::

::: card
@q Self-approval delegation se bhi kaise roka?
@a `checkCanDecide` mein "actor == submitter" sabse pehla check hai, hops dekhne se bhi pehle. Toh mgr-1 ne apne reportee ko delegate kiya ho tab bhi wo apna expense approve ya reject nahi kar sakta, par baaki team ke expenses kar sakta hai.
:::

::: card
@q Delegate approve kare toh audit mein kya store karte ho?
@a Actor (asli insaan jisne click kiya) aur `onBehalfOf` (kis ka step tha), time, step label. "mgr-3 on behalf of mgr-1": beech ke hops nahi, authority ka source. Direct action pe `onBehalfOf` null.
:::

::: card
@q Escalation 48 ghante pe ya 2 business days pe?
@a 2 business days liye: Friday shaam ka expense 48h rule se Sunday ko escalate hota, jab koi kaam pe nahi. Business calendar (weekend, holidays, weekend start agle business day 00:00 se) SLA tracker se reuse. 48h wall-clock bhi valid agar simple chahiye, bas bolo.
:::

::: card
@q `escalateOverdue()` idempotent kaise hai?
@a Decision state se: `now.isAfter(step.escalateAfter)`. Escalation step ka approver badalta hai aur timer `now + 2 business days` kar deta hai, toh usi waqt doosra run use overdue paata hi nahi. Jahan escalate nahi ho sakta (upar koi nahi) wahan `stuck` flag, STUCK event ek baar. Har expense lock ke andar dobara check hota hai.
:::

::: card
@q Approval policy kab rules engine / DSL mein le jaoge?
@a Jab non-engineers (finance) bina deploy ke baar-baar rules badlein, dimensions bahut ho jaayein (amount × category × country × grade), rules sau mein hon, aur simulation/versioned audit chahiye. Tab tak data-driven policy + Strategy kaafi hai. Dono mein policy version expense pe store karo.
:::

::: quiz
@q Policy: ≤ 5,000 manager; ≤ 50,000 manager + department head; usse upar + finance. Limits inclusive. Amount 50,000.00 ki chain?
@options
- Sirf MANAGER
- MANAGER → DEPARTMENT_HEAD
- MANAGER → DEPARTMENT_HEAD → FINANCE
- DEPARTMENT_HEAD → FINANCE
@answer 2
@explain 50,000.00 doosre rule ki limit ke barabar hai aur limit inclusive hai (`compareTo(upTo) <= 0`), isliye finance nahi. 50,000.01 pe teen step hote.
:::

::: quiz
@q emp-4 seedha head-eng ko report karta hai, aur head-eng hi department head hai. emp-4 ka 30,000 ka expense: chain?
@options
- MANAGER head-eng → DEPARTMENT_HEAD head-eng
- MANAGER head-eng → DEPARTMENT_HEAD ceo
- Submit fail, kyunki duplicate approver
- Sirf MANAGER head-eng, DEPARTMENT_HEAD step skip
@answer 4
@explain Rule: ek insaan chain mein ek hi baar. DEPARTMENT_HEAD bhi head-eng nikla, toh skip, aur audit mein CHAIN note. Ek insaan se do approval lene ka koi fayda nahi.
:::

::: quiz
@q Delegations active hain: mgr-1 → mgr-2 → mgr-3 → mgr-4, `MAX_HOPS = 2`. mgr-1 ke step pe kaun-kaun act kar sakta hai?
@options
- mgr-1, mgr-2, mgr-3
- Sirf mgr-1 aur mgr-2
- Sirf mgr-4, kyunki baaki sab chhutti pe hain
- Chaaron
@answer 1
@explain mgr-1 khud (0 hops, delegation authority nahi chheenti), mgr-2 (1 hop), mgr-3 (2 hops). mgr-4 teen hops door hai, limit 2, toh refused.
:::

::: quiz
@q Sat–Sun weekend, 25 Dec (Friday) holiday. Step Wed 23 Dec 10:00 se wait kar raha hai, escalation "2 business days se zyada" pe. Sweep kab pehli baar escalate karega?
@options
- Fri 25 Dec 10:01
- Mon 28 Dec 10:00
- Mon 28 Dec 10:01
- Tue 29 Dec 10:01
@answer 3
@explain Thu 24 pehla business day, 25 holiday aur weekend skip, Mon 28 doosra: deadline Mon 28 10:00. Exact moment pe overdue nahi (`isAfter`), 10:01 wale sweep pe escalate.
:::

::: quiz
@q Sweep ne 15:01 pe E-1 ko mgr-1 se dir-eng pe escalate kiya. Scheduler galti se 15:01 pe dobara sweep chala deta hai. Kya hoga?
@options
- E-1 dir-eng se head-eng pe chala jaata hai
- Kuch nahi, kyunki escalation ne step ka timer `now + 2 business days` kar diya tha
- Doosra ESCALATED event likha jaata hai, approver wahi rehta hai
- `InvalidStateException`
@answer 2
@explain Overdue ka decision step ke timer se hai, aur escalation timer restart karti hai. Isliye doosra run us step ko overdue paata hi nahi. Isi ko idempotent sweep kehte hain.
:::

::: quiz
@q Approve method mein lock nahi hai. 2-step chain (manager, department head) pe manager ka double-click ek saath pahunchta hai. Worst case?
@options
- Dono clicks step 1 paas karke `current` do baar badhate hain, department head skip aur expense APPROVED
- Ek click `NotAuthorizedException` paata hai, sab theek
- Expense REJECTED ho jaata hai
- Deadlock
@answer 1
@explain Dono threads ne check ke time step 1 pe manager dekha, dono ne advance kiya. Isliye check + advance ek `synchronized (expense)` mein: doosra click naya step dekhta hai aur NotAuthorized paata hai.
:::

::: quiz
@q Inme se kaunsa signal kehta hai ki approval policy ko config/DSL ya rules engine mein le jaana chahiye?
@options
- Policy mein 3 rules hain aur sirf amount pe depend karte hain
- Engineers har quarter ek baar limit badalte hain
- Team ko Strategy pattern pasand nahi
- Finance khud hafte mein kai baar rules badalta hai, rules amount, category, country aur grade pe depend karte hain, aur change ka asar pehle simulate karna hai
@answer 4
@explain Non-engineer editors, bahut saare dimensions aur simulation/versioned audit ki zaroorat, ye engine ka cost justify karte hain. Baaki cases mein data-driven policy + Strategy saaf aur testable hai.
:::
