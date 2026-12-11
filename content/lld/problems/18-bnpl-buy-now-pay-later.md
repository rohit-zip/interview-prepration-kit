# Machine coding: BNPL (Buy Now Pay Later)

BNPL ka matlab: checkout pe "Pay Later" dabao, abhi kuch mat do, aur bill baad mein ek baar mein ya teen hisson mein chukao. India mein Simpl, LazyPay, Amazon Pay Later, Flipkart Pay Later jaise products isi model pe chalte hain. Fintech companies (aur unke saath kaam karne wali e-commerce teams) machine-coding mein ye problem pasand karti hain, kyunki isme teen cheezein ek saath test hoti hain: **paise ka sahi hisaab** (rounding, paise), **time-based rules** (due date, late fee, blacklisting) aur **concurrency** (do parallel checkouts credit limit cross na karein).

Is chapter mein [lld-04](#/topic/lld-04) wala process: requirements → entities → patterns → ek runnable Java file → concurrency → extensions. EMI schedule aur late fee Strategy ([lld-09](#/topic/lld-09)) hain, limit check per-account lock ([mt-02](#/topic/mt-02)) se atomic hai, aur time manual clock se chalta hai. Payments ka distributed side (ledger, idempotency, reconciliation) [hld-d14](#/topic/hld-d14) aur [hld-17](#/topic/hld-17) mein hai.

## Problem statement

> Ek Buy-Now-Pay-Later service banao.
>
> Har user ka ek **credit limit** hai. User kisi merchant pe purchase karta hai aur BNPL se pay karta hai. Purchase ek **repayment plan** banata hai: ya poora amount 15 din baad, ya 3 barabar installments. User baad mein repayments karta hai. Due date nikal jaaye toh late fee lagti hai, aur baar baar miss karne wala user **block** ho jaata hai.

### Must-haves

1. Account kholna: user + credit limit.
2. **Purchase**: user, merchant, amount, plan type. Agar `used + amount > limit` ya user blocked hai, toh reject.
3. **EMI schedule** strategy se: "Pay in 3" (har 30 din pe ek part) aur "Pay later" (15 din baad poora). Amount teen se divide na ho toh paise ka hisaab exact rehna chahiye: ₹1000 = 333.34 + 333.33 + 333.33.
4. **Repayment**: user koi bhi amount pay kare (total due tak), wo **sabse purane due** pe pehle lage. Ek installment ke andar pehle late fee, phir principal. Principal chukane se limit wapas free hoti hai.
5. **Late fee**: due date + grace period ke baad unpaid installment pe ek flat fee (ek installment pe ek hi baar).
6. **Blacklisting**: user ke missed installments ek threshold (jaise 2) tak pahunchein toh account `BLOCKED`. Blocked user naya purchase nahi kar sakta, par repay kar sakta hai.
7. **Statement**: limit, used, available, fees due, har installment ka status (`DUE`, `OVERDUE`, `PAID`).
8. **Concurrency**: ek user ke do parallel checkouts milke limit cross na karein.

### Good-to-haves

- Merchant refund (return) jo outstanding kam kare.
- Convenience fee / interest on EMI plans.
- Autopay (due date pe auto-debit).
- Credit limit badhana / ghatana based on repayment history.
- Reminders (due se 2 din pehle notification).

### Interface

```text
openAccount(userId, limitPaise)
purchase(userId, merchant, amountPaise, EmiScheduleStrategy) -> Purchase
repay(userId, amountPaise)                                   -> List<Allocation>
runDailyLateFeeJob()                                         -> fees applied
statement(userId)                                            -> Statement
```

## Clarifying questions

- **Money kis type mein?** `long` **paise**. `double` mein 0.1 + 0.2 = 0.30000000000000004 wali dikkat, aur division pe paise ghoom jaate hain. `BigDecimal` bhi chalega (scale 2, `RoundingMode` explicit), par `long` paise fast, simple aur exact hai. Display ke waqt `"%d.%02d"`.
- **Split ka remainder?** Extra paise **pehle installments** mein (1 paisa each). Total hamesha exactly purchase amount. Constructor mein assert.
- **Due dates?** Pay-in-3: purchase + 30, + 60, + 90 din. Pay-later: purchase + 15 din. (Real products calendar billing cycles use karte hain, jaise har mahine ki 1 aur 16 tareekh; ye extension hai.)
- **Repayment kis pe lage?** Saare unpaid installments, **due date ke order mein** (oldest first). Same due date pe purchase order. Ek installment mein pehle fee.
- **Overpayment?** Reject. Advance credit (wallet balance) out of scope.
- **Late fee?** Grace 3 din. Uske baad ₹50 flat, ek installment pe ek baar, aur unpaid principal se zyada nahi. Fee credit limit mein count nahi hoti, par total due mein hoti hai.
- **Blacklisting?** Lifetime missed installments ≥ 2 → `BLOCKED`. Auto-unblock out of scope.
- **Time?** Injected manual clock. Late fee ek daily job hai jo demo mein clock aage badhane ke baad call hota hai.
- **Concurrency?** Haan: ek user ke parallel checkouts (do tabs, ya app retry) aur parallel repayments.
- **Out of scope**: KYC, credit scoring, interest, merchant settlement, persistence, notifications.

::: warn
Money ke liye `double` use karna fintech round mein almost instant red flag hai. Pehle hi bol do: "Main amounts `long` paise mein rakhunga; sirf display pe rupees banenge." Isse interviewer ka agla sawaal (rounding) bhi tum khud hi handle kar chuke ho.
:::

## Entities and relationships

| Class | Bucket | Zimmedari |
|---|---|---|
| `CreditAccount` | Entity (aggregate root) | Limit, status, missed count, purchases; saare rules aur **lock** yahin |
| `Purchase` | Entity | Merchant, amount, installments list; schedule ka total verify |
| `Installment` | Entity | Due date, principal, paid principal, late fee, paid fee; fee-first payment |
| `DueSlot` | Value object (record) | Schedule strategy ka output: due date + amount |
| `Allocation` | Value object (record) | Ek repayment ka hissa kis installment pe, kitna fee, kitna principal |
| `Statement` | Value object (record) | Statement ka snapshot + `render()` |
| `AccountStatus` | Enum | `ACTIVE`, `BLOCKED` |
| `EmiScheduleStrategy` (+ `EqualInstallments`, `PayLater`) | Strategy | Amount ko due slots mein todna |
| `LateFeePolicy` (+ `FlatFeeAfterGrace`) | Strategy | Late fee kab aur kitni |
| `AccountRepository` | Repository | userId → account |
| `BnplService` | Service | Ids, clock, lookup; rules account ko delegate |
| `ManualClock` | Clock | "Aaj" |

```mermaid
classDiagram
    class BnplService
    class AccountRepository
    class CreditAccount
    class Purchase
    class Installment
    class EmiScheduleStrategy
    <<interface>> EmiScheduleStrategy
    class LateFeePolicy
    <<interface>> LateFeePolicy
    BnplService --> AccountRepository
    BnplService --> LateFeePolicy
    BnplService --> ManualClock
    AccountRepository o-- CreditAccount
    CreditAccount "1" *-- "0..*" Purchase
    Purchase "1" *-- "1..*" Installment
    CreditAccount ..> EmiScheduleStrategy : uses
    EmiScheduleStrategy <|.. EqualInstallments
    EmiScheduleStrategy <|.. PayLater
    LateFeePolicy <|.. FlatFeeAfterGrace
```

`CreditAccount` **aggregate root** hai: `Purchase` aur `Installment` uske bahar se kabhi directly nahi badalte. Isi wajah se ek hi lock (account ka) saare invariants guard kar leta hai: "used ≤ limit", "fee ek hi baar", "allocation oldest first".

## Design decisions and patterns

### 1. Money: `long` paise + ek `Money` helper

`Money.rupees(1000)` = 100000 paise. `Money.fmt(33334)` = "333.34". Saare calculations integer mein; display sirf driver/statement mein. `Math.multiplyExact` overflow pe exception deta hai, silent wrap nahi.

### 2. EMI schedule: Strategy, exact rounding

`EmiScheduleStrategy.schedule(amount, purchaseDate) → List<DueSlot>`. `EqualInstallments(parts, gapDays)`:

```text
amount = 100000 paise, parts = 3
base = 100000 / 3 = 33333, extra = 100000 % 3 = 1
slot 1 = 33333 + 1 = 33334, slot 2 = 33333, slot 3 = 33333   -> total 100000
```

Remainder pehle slot mein kyun? User ko pehli EMI mein 1 paisa zyada dikhe, ye aakhri EMI mein ajeeb "333.35" se zyada natural hai, aur lender ka paisa jaldi wapas aata hai. Jo bhi choose karo, **bolo aur ek jagah rakho**. `Purchase` constructor verify karta hai ki slots ka sum = amount, taaki koi buggy strategy chupke se paise na kha jaaye.

Naya plan (Pay-in-6, "first part at checkout", calendar billing cycle) = nayi class. `CreditAccount` untouched.

### 3. Repayment allocation: oldest first, fee first

Saare unsettled installments ko due date se sort karo (`sorted` stable hai, toh same date pe purchase order bana rehta hai). Har installment pe `pay(left)`: pehle fee, phir principal. `Allocation` list return hoti hai, jo receipt aur audit dono ka kaam karti hai.

Kyun oldest first? Sabse purana due hi late fee aur default ka sabse bada risk hai, aur regulator/lender ki expectation bhi yahi hoti hai. Agar product "user chune kis purchase pe pay kare" maange, toh `AllocationStrategy` interface bana do; abhi ek hi rule hai, toh interface nahi banaya (YAGNI).

### 4. Late fees aur blacklisting: daily job + policy

`runDailyLateFeeJob()` har account pe `applyLateFees(today, policy, threshold)` chalata hai. `Installment.markMissedIfLate` idempotent hai (`missed` flag): job do baar chale toh bhi fee ek hi baar. Ye production mein important hai, kyunki cron jobs retry hote hain.

`LateFeePolicy` strategy hai: flat fee, % of overdue, ya slab ("₹0–500 pe ₹25, uske upar ₹100"). Threshold service ka config hai. Agar blacklisting ke rules complex ho jaayein (credit bureau, amount-based), toh `BlacklistPolicy` interface.

### 5. Lock kahan: account pe

Ek user ki saari state ek `CreditAccount` mein, aur uske saare mutating methods `synchronized`. Isse:

- Purchase ka "limit check + plan add" atomic.
- Repay ka "total due check + allocation" atomic.
- Late fee job aur repayment ek saath chalein toh installment ki state consistent.

Alag users kabhi ek doosre ka wait nahi karte. Global lock ki zaroorat hi nahi.

### Jo deliberately nahi kiya

- **State pattern** account ke liye: sirf 2 states, ek guard (`BLOCKED` pe purchase reject). Enum kaafi hai.
- **`BigDecimal` everywhere**: chalega, par `long` paise iss problem mein simple aur exact hai.
- **Observer for reminders**: good-to-have hai, extension mein.

## Java code

Ek file, seedha run hone wali. Round mein `money/`, `model/`, `plan/`, `policy/`, `service/` packages mein todna.

```java run
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;

// ========== exceptions ==========
class BnplException extends RuntimeException {
    BnplException(String message) { super(message); }
}

class CreditLimitExceededException extends BnplException {
    CreditLimitExceededException(String user, long amount, long available) {
        super(user + " needs " + Money.fmt(amount) + " but only " + Money.fmt(available) + " is available");
    }
}

class AccountBlockedException extends BnplException {
    AccountBlockedException(String user) { super(user + " is blocked after repeated missed dues"); }
}

class OverpaymentException extends BnplException {
    OverpaymentException(String user, long amount, long due) {
        super(user + " tried to pay " + Money.fmt(amount) + " but owes only " + Money.fmt(due));
    }
}

// ========== money: always long paise, never double ==========
final class Money {
    private Money() {}
    static long rupees(long rs) { return Math.multiplyExact(rs, 100); }
    static String fmt(long paise) { return String.format("%d.%02d", paise / 100, paise % 100); }
}

enum AccountStatus { ACTIVE, BLOCKED }

// ========== clock ==========
final class ManualClock {
    private LocalDate today;
    ManualClock(LocalDate start) { this.today = start; }
    synchronized LocalDate today() { return today; }
    synchronized void advanceDays(int days) { today = today.plusDays(days); }
}

// ========== strategies ==========
record DueSlot(LocalDate dueDate, long amount) {}

interface EmiScheduleStrategy { List<DueSlot> schedule(long amount, LocalDate purchaseDate); }

// Equal parts; leftover paise go to the first parts so the total always matches exactly.
final class EqualInstallments implements EmiScheduleStrategy {
    private final int parts, gapDays;
    EqualInstallments(int parts, int gapDays) {
        if (parts < 1 || gapDays < 1) throw new IllegalArgumentException("parts and gapDays must be >= 1");
        this.parts = parts; this.gapDays = gapDays;
    }
    @Override public List<DueSlot> schedule(long amount, LocalDate purchaseDate) {
        long base = amount / parts, extra = amount % parts;
        List<DueSlot> slots = new ArrayList<>();
        for (int i = 0; i < parts; i++) {
            slots.add(new DueSlot(purchaseDate.plusDays((long) gapDays * (i + 1)), base + (i < extra ? 1 : 0)));
        }
        return slots;
    }
}

final class PayLater implements EmiScheduleStrategy {               // one bullet payment after N days
    private final int days;
    PayLater(int days) { this.days = days; }
    @Override public List<DueSlot> schedule(long amount, LocalDate purchaseDate) {
        return List.of(new DueSlot(purchaseDate.plusDays(days), amount));
    }
}

interface LateFeePolicy { long lateFee(LocalDate dueDate, long unpaidPrincipal, LocalDate today); }

final class FlatFeeAfterGrace implements LateFeePolicy {
    private final int graceDays;
    private final long fee;
    FlatFeeAfterGrace(int graceDays, long fee) { this.graceDays = graceDays; this.fee = fee; }
    @Override public long lateFee(LocalDate dueDate, long unpaidPrincipal, LocalDate today) {
        return ChronoUnit.DAYS.between(dueDate, today) > graceDays ? Math.min(fee, unpaidPrincipal) : 0;
    }
}

// ========== model (all mutable state is guarded by the owning CreditAccount's lock) ==========
record Allocation(String installmentId, long fee, long principal) {
    @Override public String toString() { return installmentId + " fee " + Money.fmt(fee) + " + principal " + Money.fmt(principal); }
}

final class Installment {
    private final String id;
    private final LocalDate dueDate;
    private final long principal;
    private long principalPaid, lateFee, feePaid;
    private boolean missed;

    Installment(String id, LocalDate dueDate, long principal) { this.id = id; this.dueDate = dueDate; this.principal = principal; }

    long unpaidPrincipal() { return principal - principalPaid; }
    long unpaidFee() { return lateFee - feePaid; }
    long totalDue() { return unpaidPrincipal() + unpaidFee(); }
    boolean isSettled() { return totalDue() == 0; }

    boolean markMissedIfLate(LocalDate today, LateFeePolicy policy) {
        if (missed || unpaidPrincipal() == 0) return false;
        long fee = policy.lateFee(dueDate, unpaidPrincipal(), today);
        if (fee == 0) return false;
        lateFee = fee;
        missed = true;
        return true;
    }

    Allocation pay(long amount) {                                   // fee first, then principal
        long toFee = Math.min(amount, unpaidFee());
        feePaid += toFee;
        long toPrincipal = Math.min(amount - toFee, unpaidPrincipal());
        principalPaid += toPrincipal;
        return new Allocation(id, toFee, toPrincipal);
    }

    String status(LocalDate today) {
        if (isSettled()) return "PAID";
        return today.isAfter(dueDate) ? "OVERDUE" : "DUE";
    }

    String id() { return id; }
    LocalDate dueDate() { return dueDate; }
    long principal() { return principal; }
}

final class Purchase {
    private final String id, merchant;
    private final long amount;
    private final List<Installment> installments = new ArrayList<>();

    Purchase(String id, String merchant, long amount, List<DueSlot> slots) {
        this.id = id; this.merchant = merchant; this.amount = amount;
        long sum = slots.stream().mapToLong(DueSlot::amount).sum();
        if (sum != amount) throw new IllegalStateException("schedule adds up to " + sum + ", not " + amount);
        for (int i = 0; i < slots.size(); i++) {
            installments.add(new Installment(id + "#" + (i + 1), slots.get(i).dueDate(), slots.get(i).amount()));
        }
    }

    String id() { return id; }
    String merchant() { return merchant; }
    long amount() { return amount; }
    List<Installment> installments() { return installments; }
}

record Statement(String userId, LocalDate date, AccountStatus status, long limit, long used, long feesDue, List<String> lines) {
    String render() {
        StringBuilder sb = new StringBuilder("Statement " + userId + " on " + date + " [" + status + "] limit " + Money.fmt(limit)
                + ", used " + Money.fmt(used) + ", available " + Money.fmt(limit - used) + ", fees due " + Money.fmt(feesDue));
        for (String line : lines) sb.append("\n  ").append(line);
        return sb.toString();
    }
}

final class CreditAccount {
    private final String userId;
    private final long limit;
    private final List<Purchase> purchases = new ArrayList<>();      // in purchase order
    private AccountStatus status = AccountStatus.ACTIVE;
    private int missedCount;

    CreditAccount(String userId, long limit) {
        if (limit <= 0) throw new IllegalArgumentException("limit must be positive");
        this.userId = userId; this.limit = limit;
    }

    // Check (status + limit) and act (add purchase) under ONE lock: two parallel checkouts cannot both pass.
    synchronized Purchase purchase(String purchaseId, String merchant, long amount, LocalDate today, EmiScheduleStrategy emi) {
        if (amount <= 0) throw new IllegalArgumentException("amount must be positive");
        if (status == AccountStatus.BLOCKED) throw new AccountBlockedException(userId);
        long available = limit - usedPrincipal();
        if (amount > available) throw new CreditLimitExceededException(userId, amount, available);
        Purchase p = new Purchase(purchaseId, merchant, amount, emi.schedule(amount, today));
        purchases.add(p);
        return p;
    }

    // Oldest due date first; inside one installment the late fee is cleared before principal.
    synchronized List<Allocation> repay(long amount) {
        if (amount <= 0) throw new IllegalArgumentException("amount must be positive");
        long due = totalDue();
        if (amount > due) throw new OverpaymentException(userId, amount, due);
        List<Installment> open = purchases.stream().flatMap(p -> p.installments().stream())
                .filter(i -> !i.isSettled())
                .sorted(Comparator.comparing(Installment::dueDate))       // stable: ties keep purchase order
                .toList();
        List<Allocation> out = new ArrayList<>();
        long left = amount;
        for (Installment i : open) {
            if (left == 0) break;
            Allocation a = i.pay(left);
            left -= a.fee() + a.principal();
            out.add(a);
        }
        return out;
    }

    synchronized int applyLateFees(LocalDate today, LateFeePolicy policy, int blockAfterMisses) {
        int newlyMissed = 0;
        for (Purchase p : purchases) {
            for (Installment i : p.installments()) if (i.markMissedIfLate(today, policy)) newlyMissed++;
        }
        missedCount += newlyMissed;
        if (missedCount >= blockAfterMisses) status = AccountStatus.BLOCKED;
        return newlyMissed;
    }

    synchronized Statement statement(LocalDate today) {
        List<String> lines = new ArrayList<>();
        long fees = 0;
        for (Purchase p : purchases) {
            for (Installment i : p.installments()) {
                fees += i.unpaidFee();
                lines.add(i.id() + " " + p.merchant() + " due " + i.dueDate() + " " + Money.fmt(i.principal())
                        + " outstanding " + Money.fmt(i.totalDue()) + " " + i.status(today));
            }
        }
        return new Statement(userId, today, status, limit, usedPrincipal(), fees, lines);
    }

    synchronized long usedPrincipal() {
        return purchases.stream().flatMap(p -> p.installments().stream()).mapToLong(Installment::unpaidPrincipal).sum();
    }

    synchronized long totalDue() {
        return purchases.stream().flatMap(p -> p.installments().stream()).mapToLong(Installment::totalDue).sum();
    }

    synchronized AccountStatus status() { return status; }
    String userId() { return userId; }
}

// ========== repository + service ==========
final class AccountRepository {
    private final Map<String, CreditAccount> byUser = new ConcurrentHashMap<>();
    void add(CreditAccount a) {
        if (byUser.putIfAbsent(a.userId(), a) != null) throw new IllegalArgumentException("account exists: " + a.userId());
    }
    Optional<CreditAccount> find(String userId) { return Optional.ofNullable(byUser.get(userId)); }
    List<CreditAccount> all() {
        return byUser.values().stream().sorted(Comparator.comparing(CreditAccount::userId)).toList();
    }
}

final class BnplService {
    private final AccountRepository accounts;
    private final ManualClock clock;
    private final LateFeePolicy lateFees;
    private final int blockAfterMisses;
    private final AtomicLong purchaseSeq = new AtomicLong();

    BnplService(AccountRepository accounts, ManualClock clock, LateFeePolicy lateFees, int blockAfterMisses) {
        this.accounts = accounts; this.clock = clock; this.lateFees = lateFees; this.blockAfterMisses = blockAfterMisses;
    }

    void openAccount(String userId, long limit) { accounts.add(new CreditAccount(userId, limit)); }

    Purchase purchase(String userId, String merchant, long amount, EmiScheduleStrategy emi) {
        return account(userId).purchase("P" + purchaseSeq.incrementAndGet(), merchant, amount, clock.today(), emi);
    }

    List<Allocation> repay(String userId, long amount) { return account(userId).repay(amount); }

    long totalDue(String userId) { return account(userId).totalDue(); }

    // A daily cron job in production; the demo calls it after moving the clock.
    int runDailyLateFeeJob() {
        LocalDate today = clock.today();
        return accounts.all().stream().mapToInt(a -> a.applyLateFees(today, lateFees, blockAfterMisses)).sum();
    }

    Statement statement(String userId) { return account(userId).statement(clock.today()); }

    private CreditAccount account(String userId) {
        return accounts.find(userId).orElseThrow(() -> new BnplException("no account for " + userId));
    }
}

// ========== driver ==========
public class Main {
    public static void main(String[] args) throws Exception {
        ManualClock clock = new ManualClock(LocalDate.parse("2027-01-01"));
        BnplService bnpl = new BnplService(new AccountRepository(), clock, new FlatFeeAfterGrace(3, Money.rupees(50)), 2);
        EmiScheduleStrategy payIn3 = new EqualInstallments(3, 30);
        EmiScheduleStrategy payIn15Days = new PayLater(15);

        System.out.println("-- purchases on " + clock.today());
        bnpl.openAccount("asha", Money.rupees(3000));
        Purchase myntra = bnpl.purchase("asha", "Myntra", Money.rupees(1000), payIn3);
        System.out.println(myntra.id() + " Myntra " + Money.fmt(myntra.amount()) + " split into "
                + myntra.installments().stream().map(i -> Money.fmt(i.principal())).toList());
        clock.advanceDays(9);
        bnpl.purchase("asha", "Swiggy", Money.rupees(500), payIn15Days);
        attempt(() -> bnpl.purchase("asha", "Croma", Money.rupees(2000), payIn3));
        System.out.println(bnpl.statement("asha").render());

        System.out.println("-- Jan 29: Swiggy due on Jan 25 missed the 3-day grace");
        clock.advanceDays(19);
        System.out.println("late fees applied: " + bnpl.runDailyLateFeeJob());
        System.out.println("repay 600.00 -> " + bnpl.repay("asha", Money.rupees(600)));
        System.out.println(bnpl.statement("asha").render());

        System.out.println("-- asha clears everything early");
        attempt(() -> bnpl.repay("asha", Money.rupees(5000)));
        long due = bnpl.totalDue("asha");
        System.out.println("repay " + Money.fmt(due) + " -> " + bnpl.repay("asha", due).size() + " installments touched, due now "
                + Money.fmt(bnpl.totalDue("asha")));

        System.out.println("-- ravi misses two dues and gets blocked");
        bnpl.openAccount("ravi", Money.rupees(1000));
        bnpl.purchase("ravi", "Nykaa", Money.rupees(900), payIn3);           // dues Feb 28, Mar 30, Apr 29
        clock.advanceDays(35);                                               // Mar 5
        System.out.println(clock.today() + " late fees applied: " + bnpl.runDailyLateFeeJob());
        clock.advanceDays(30);                                               // Apr 4
        System.out.println(clock.today() + " late fees applied: " + bnpl.runDailyLateFeeJob());
        System.out.println(bnpl.statement("ravi").render());
        attempt(() -> bnpl.purchase("ravi", "Zomato", Money.rupees(100), payIn15Days));
        System.out.println("blocked users can still repay: " + bnpl.repay("ravi", Money.rupees(350)));

        System.out.println("-- edge cases");
        attempt(() -> bnpl.purchase("ghost", "Amazon", Money.rupees(10), payIn3));
        attempt(() -> bnpl.purchase("asha", "Amazon", 0, payIn3));
        attempt(() -> bnpl.openAccount("asha", Money.rupees(10)));
        System.out.println("Rs 100.00 in 3 parts: " + new EqualInstallments(3, 30).schedule(Money.rupees(100), clock.today())
                .stream().map(s -> Money.fmt(s.amount())).toList());

        System.out.println("-- concurrency: 10 parallel checkouts of 300.00 on a 1000.00 limit");
        bnpl.openAccount("dev", Money.rupees(1000));
        int[] buys = race(10, i -> bnpl.purchase("dev", "Shop" + i, Money.rupees(300), payIn3));
        System.out.println("approved: " + buys[0] + ", declined: " + buys[1] + ", used: " + Money.fmt(bnpl.totalDue("dev")));

        System.out.println("-- concurrency: 8 parallel repayments of 150.00 on 900.00 due");
        int[] pays = race(8, i -> bnpl.repay("dev", Money.rupees(150)));
        System.out.println("accepted: " + pays[0] + ", rejected: " + pays[1] + ", due now: " + Money.fmt(bnpl.totalDue("dev")));
    }

    interface Action { void run(int i); }

    static int[] race(int n, Action action) throws InterruptedException {
        AtomicInteger ok = new AtomicInteger(), failed = new AtomicInteger();
        CountDownLatch start = new CountDownLatch(1);
        List<Thread> threads = new ArrayList<>();
        for (int i = 0; i < n; i++) {
            int id = i;
            Thread t = new Thread(() -> {
                try {
                    start.await();
                    action.run(id);
                    ok.incrementAndGet();
                } catch (BnplException e) {
                    failed.incrementAndGet();
                } catch (InterruptedException e) {
                    Thread.currentThread().interrupt();
                }
            });
            threads.add(t);
            t.start();
        }
        start.countDown();
        for (Thread t : threads) t.join();
        return new int[] {ok.get(), failed.get()};
    }

    static void attempt(Runnable action) {
        try {
            action.run();
            System.out.println("ok");
        } catch (BnplException | IllegalArgumentException e) {
            System.out.println("rejected: " + e.getMessage());
        }
    }
}
```

```output
-- purchases on 2027-01-01
P1 Myntra 1000.00 split into [333.34, 333.33, 333.33]
rejected: asha needs 2000.00 but only 1500.00 is available
Statement asha on 2027-01-10 [ACTIVE] limit 3000.00, used 1500.00, available 1500.00, fees due 0.00
  P1#1 Myntra due 2027-01-31 333.34 outstanding 333.34 DUE
  P1#2 Myntra due 2027-03-02 333.33 outstanding 333.33 DUE
  P1#3 Myntra due 2027-04-01 333.33 outstanding 333.33 DUE
  P2#1 Swiggy due 2027-01-25 500.00 outstanding 500.00 DUE
-- Jan 29: Swiggy due on Jan 25 missed the 3-day grace
late fees applied: 1
repay 600.00 -> [P2#1 fee 50.00 + principal 500.00, P1#1 fee 0.00 + principal 50.00]
Statement asha on 2027-01-29 [ACTIVE] limit 3000.00, used 950.00, available 2050.00, fees due 0.00
  P1#1 Myntra due 2027-01-31 333.34 outstanding 283.34 DUE
  P1#2 Myntra due 2027-03-02 333.33 outstanding 333.33 DUE
  P1#3 Myntra due 2027-04-01 333.33 outstanding 333.33 DUE
  P2#1 Swiggy due 2027-01-25 500.00 outstanding 0.00 PAID
-- asha clears everything early
rejected: asha tried to pay 5000.00 but owes only 950.00
repay 950.00 -> 3 installments touched, due now 0.00
-- ravi misses two dues and gets blocked
2027-03-05 late fees applied: 1
2027-04-04 late fees applied: 1
Statement ravi on 2027-04-04 [BLOCKED] limit 1000.00, used 900.00, available 100.00, fees due 100.00
  P4#1 Nykaa due 2027-02-28 300.00 outstanding 350.00 OVERDUE
  P4#2 Nykaa due 2027-03-30 300.00 outstanding 350.00 OVERDUE
  P4#3 Nykaa due 2027-04-29 300.00 outstanding 300.00 DUE
rejected: ravi is blocked after repeated missed dues
blocked users can still repay: [P4#1 fee 50.00 + principal 300.00]
-- edge cases
rejected: no account for ghost
rejected: amount must be positive
rejected: account exists: asha
Rs 100.00 in 3 parts: [33.34, 33.33, 33.33]
-- concurrency: 10 parallel checkouts of 300.00 on a 1000.00 limit
approved: 3, declined: 7, used: 900.00
-- concurrency: 8 parallel repayments of 150.00 on 900.00 due
accepted: 6, rejected: 2, due now: 0.00
```

## Walkthrough

### Purchase

`bnpl.purchase("asha", "Myntra", 100000, payIn3)` → service ek id (`P1`) aur `clock.today()` leke `CreditAccount.purchase` call karti hai → account `synchronized` block mein: amount positive? blocked to nahi? `limit - usedPrincipal()` kitna hai? → strategy se slots → `Purchase` (sum verify) → list mein add.

Croma ka ₹2000 reject hua kyunki used 1500 tha aur limit 3000. Dhyan do: reject hone wali purchase ne bhi id `P3` le li thi, isliye ravi ka purchase `P4` hai. Ids gapless nahi hote; isme koi bug nahi.

### Late fee job

Clock Jan 29 pe: Swiggy ka due Jan 25 tha, grace 3 din (Jan 28 tak). `FlatFeeAfterGrace.lateFee` = `daysBetween(Jan 25, Jan 29) = 4 > 3` → ₹50. Installment `missed = true`, account ka `missedCount = 1`. Myntra #1 (due Jan 31) abhi due hi nahi hua.

### Repayment allocation

asha ₹600 deti hai. Unsettled installments due date order mein: P2#1 (Jan 25, fee 50 + 500), P1#1 (Jan 31, 333.34), P1#2, P1#3. Allocation:

| Step | Installment | Fee | Principal | Bacha |
|---|---|---|---|---|
| 1 | P2#1 | 50.00 | 500.00 | 50.00 |
| 2 | P1#1 | 0.00 | 50.00 | 0.00 |

Used 1500 se 950 ho gaya (sirf principal limit free karta hai), aur P2#1 `PAID`. Phir ₹5000 ka overpayment reject, aur exact `totalDue` (950) pe sab settle.

### Blacklisting

ravi Jan 29 ko ₹900 Pay-in-3 karta hai: dues Feb 28, Mar 30, Apr 29. Mar 5 pe job: Feb 28 + 3 grace nikal gaya → fee, missed 1. Apr 4 pe: Mar 30 wala → missed 2 → `BLOCKED`. Statement `[BLOCKED]` aur fees due 100.00 dikhata hai. Zomato purchase reject, par repay ₹350 chal jaata hai aur oldest (P4#1) pe lagta hai: fee 50 + principal 300.

### Kaun si class kyun hai

- `Installment` alag entity kyunki har hisse ki apni due date, fee aur payment state hai; ek `Purchase` mein teen numbers rakhne se allocation logic bikhar jaata.
- `Allocation` record taaki service print na kare; driver receipt dikhata hai, kal yahi audit/ledger entry ban sakti hai.
- `Statement` record + `render()`: data aur format alag, taaki JSON/PDF statement bhi isi se ban sake.

## Concurrency

### Race 1: parallel purchases vs credit limit

Bina lock ke: thread A aur B dono `available = 1000` padhte hain, dono 300 add karte hain, aur aisa 4 threads karein toh 1200 ka kharcha 1000 ki limit pe. Ye classic check-then-act hai. Fix: `CreditAccount.purchase` `synchronized` hai, toh "available padho + purchase add karo" ek step hai. Demo: 10 threads × ₹300 on ₹1000 → `approved: 3, declined: 7, used: 900.00`. Har run mein same, kyunki jo bhi order ho, chauthi purchase ke time available 100 hi bachta hai.

### Race 2: parallel repayments

Do tabs se repay. Bina lock ke dono `totalDue` padh ke dono allocate karte, aur installment ka `principalPaid` lost update se galat hota. `repay` bhi `synchronized`. Demo: 8 threads × ₹150 on ₹900 due → `accepted: 6, rejected: 2, due now: 0.00`. Saatvaan thread due 0 dekhta hai aur overpayment reject hota hai.

### Race 3: late fee job vs repayment

User raat 11:59 pe pay kare aur job 12:00 pe chale. Dono account lock lete hain, toh ya to payment pehle (installment settle, fee nahi lagi), ya job pehle (fee lagi, payment pehle fee pe gaya). Dono consistent hain. Policy decide karti hai ki "payment ka timestamp" maana jaaye ya "processing time"; real systems payment ke timestamp se late fee reverse bhi karte hain.

### Kyun account lock, `AtomicLong used` kyun nahi?

Sirf limit ke liye CAS loop chal jaata:

```java
import java.util.concurrent.atomic.AtomicLong;

class LimitOnlyCas {
    private final long limit;
    private final AtomicLong used = new AtomicLong();

    LimitOnlyCas(long limit) { this.limit = limit; }

    // Lock-free reserve of credit: retry until our compare-and-set wins or the limit is hit.
    boolean tryUse(long amount) {
        while (true) {
            long cur = used.get();
            if (cur + amount > limit) return false;
            if (used.compareAndSet(cur, cur + amount)) return true;
        }
    }
}
```

Par humare account mein invariants **kai fields** pe hain: status, purchases list, installments, missed count. CAS ek variable ko protect karta hai, poore aggregate ko nahi. Isliye per-account `synchronized` simple aur sahi hai, aur contention sirf ek user ke andar hai (jo almost zero hai). CAS tab lo jab hot path sirf ek counter ho ([mt-05](#/topic/mt-05)).

### Multi-instance

JVM lock ek process tak hai. Multiple app servers pe: account row pe `SELECT ... FOR UPDATE`, ya `UPDATE accounts SET used = used + ? WHERE id = ? AND used + ? <= credit_limit AND status = 'ACTIVE'` aur affected rows = 1 check. Retries ke liye **idempotency key** (checkout id) zaroori hai, warna network retry pe double purchase ([hld-17](#/topic/hld-17)). Paise ka record ek append-only **ledger** mein (double-entry), balance usse derive ([hld-d14](#/topic/hld-d14)).

::: interview
"User ne Pay dabaya, timeout aaya, app ne retry kiya. Do purchase ban gayi?" Jawab: "Merchant ka order id ya client-generated idempotency key purchase ke saath aata hai. Account ke andar `Map<idempotencyKey, Purchase>`; same key dobara aaye toh pehla result lautao, nayi purchase nahi. DB mein `(account_id, idempotency_key)` pe unique constraint."
:::

## Extensions the interviewer will ask for

### 1. "Merchant refund (user ne item return kiya)"

`CreditAccount.refund(purchaseId, amount)`: us purchase ke installments pe **latest first** principal kam karo (ya pro-rata), kyunki user ne jo pehle pay kar diya wo wapas jaana chahiye agar refund outstanding se zyada ho. Classes: `Purchase` (refund method), `CreditAccount`. Paid se zyada refund → wallet credit ya bank refund, ye product decision hai, poochho.

### 2. "EMI pe convenience fee / interest"

Schedule strategy ko decorate karo:

```java nocheck
final class WithProcessingFee implements EmiScheduleStrategy {
    private final EmiScheduleStrategy inner;
    private final long feePaise;
    WithProcessingFee(EmiScheduleStrategy inner, long feePaise) { this.inner = inner; this.feePaise = feePaise; }
    @Override public List<DueSlot> schedule(long amount, LocalDate date) {
        List<DueSlot> slots = new ArrayList<>(inner.schedule(amount, date));
        DueSlot first = slots.get(0);
        slots.set(0, new DueSlot(first.dueDate(), first.amount() + feePaise));   // fee added to the first part
        return slots;
    }
}
```

Par dhyan: ab slots ka sum `amount` nahi, `amount + fee` hai. `Purchase` ka assert aur "fee limit mein count hoti hai ya nahi" dono decide karne padenge. Cleaner: `Installment` mein principal aur fee alag fields (jaisa humne late fee ke liye kiya).

### 3. "Autopay"

Ek `AutopayJob`: due date pe har opted-in account ka due nikaalo, `PaymentGateway.debit` (interface, lock ke bahar), success pe `repay`. Fail pe retry schedule ([Task Scheduler](#/topic/lld-m19)). Classes: naya job + gateway interface; `CreditAccount` untouched.

### 4. "Due se 2 din pehle reminder"

Observer: `DueListener { onDueSoon(userId, installmentId, amount); onMissed(...); onBlocked(userId); }`. Daily job account se events collect kare aur **lock ke bahar** listeners ko de. Classes: `BnplService`, naya listener interface.

### 5. "Limit dynamic ho: achhi history pe badhe"

`limit` ko `final` se mutable banao (account lock ke andar), aur `LimitPolicy.review(history) → newLimit` strategy ek monthly job se. Limit ghatne pe existing purchases cancel nahi hoti; sirf nayi purchases pe asar.

### 6. "Calendar billing cycle (1st aur 16th)"

Nayi `EmiScheduleStrategy`: purchase date se agli cycle date nikaalo. `CreditAccount` aur repayment logic same. Yahi Strategy ka fayda hai.

## Common mistakes

- **`double` for money**: `1000.0 / 3 * 3` exact 1000 nahi aata, aur `0.1 + 0.2` ka mazaak interviewer ko yaad hai.
- **Remainder kho dena**: `amount / 3` teen baar → 333.33 × 3 = 999.99. Ek paisa gayab. Remainder explicitly baanto aur sum assert karo.
- **Limit check aur purchase add alag steps** (bina account lock): parallel checkouts limit cross kar dete hain.
- **Repayment random order mein lagana**: purane overdue pe fee badhti rehti hai jabki paisa naye due pe laga.
- **Late fee job idempotent nahi**: job retry hua toh fee do baar. Per-installment `missed` flag.
- **Late fee ko limit mein ginna** (ya na ginna) bina decide kiye: statement aur available limit inconsistent dikhte hain. Assumption likho.
- **Blocked user ko repay se rokna**: ulta hai. Block naye credit pe hai, purana paisa wapas aana chahiye.
- **`LocalDate.now()` code mein**: late fee aur blacklisting test hi nahi ho sakte. Clock inject karo.
- **Overpayment silently accept**: paisa kahan gaya? Reject karo ya explicit wallet credit.

## Quick recap

- Money hamesha `long` paise (ya `BigDecimal` with explicit rounding); display alag.
- EMI split: `base = amount / n`, remainder ke paise pehle installments mein; sum = amount assert.
- `CreditAccount` aggregate root: purchases, installments, status, missed count; ek lock sab guard karta hai.
- Purchase: status + limit check + add, ek `synchronized` step; parallel checkouts limit cross nahi karte.
- Repayment: due date order (oldest first), har installment mein fee pehle; principal se limit free.
- Late fee daily job, idempotent (`missed` flag); missed ≥ threshold → `BLOCKED`; blocked user repay kar sakta hai.
- Schedule aur late fee Strategy; manual clock se deterministic demo.
- Multi-instance: conditional `UPDATE ... WHERE used + ? <= limit`, idempotency key, ledger.

::: card
@q BNPL mein money ko kis type mein rakhoge aur kyun?
@a `long` paise. `double` binary floating point hai: 0.1 exact represent nahi hota, division aur sum pe paise idhar-udhar hote hain. `long` paise exact, fast aur simple hai; display pe `"%d.%02d"`. `BigDecimal` bhi theek hai par scale aur `RoundingMode` har jagah explicit dena padta hai.
:::

::: card
@q ₹1000 ko 3 EMIs mein kaise todoge?
@a Paise mein: 100000 / 3 = 33333, remainder 1. Remainder ke paise pehle installments mein ek-ek: 333.34, 333.33, 333.33. Sum hamesha exact 1000.00. Plan banate waqt assert karo ki slots ka sum = purchase amount, taaki koi strategy paise na kha jaaye.
:::

::: card
@q Repayment ko installments pe kaise allocate karoge?
@a Saare unsettled installments due date ke order mein (oldest first, same date pe purchase order). Har installment pe pehle late fee, phir principal. Har hisse ka `Allocation` record return karo (receipt/audit). Overpayment reject. Sirf principal chukane se credit limit free hoti hai.
:::

::: card
@q Do parallel checkouts credit limit cross na karein, kaise ensure karoge?
@a Limit check aur purchase add ek hi critical section mein: `CreditAccount.purchase` `synchronized`. Lock per account, toh alag users parallel. Multi-instance pe DB conditional update: `UPDATE ... SET used = used + ? WHERE id = ? AND used + ? <= limit`, affected rows check, plus idempotency key retries ke liye.
:::

::: card
@q Per-account lock ki jagah `AtomicLong used` + CAS kyun nahi?
@a CAS ek variable protect karta hai. Account ke invariants kai fields pe hain: status (blocked?), purchases list, installments, missed count. Purchase ko status check + limit check + list update atomic chahiye. Isliye aggregate pe ek lock simple aur sahi hai; ek user ke andar contention na ke barabar hai.
:::

::: card
@q Late fee job ko idempotent kaise banaoge?
@a Har installment pe `missed` flag: fee sirf tab lagti hai jab flag false ho, aur lagte hi true. Job retry ho ya din mein do baar chale, fee ek hi baar. Production mein job run id + per-installment fee record (unique constraint) se bhi.
:::

::: card
@q Blacklisting ka rule kya rakha aur blocked user kya kar sakta hai?
@a Lifetime missed installments ≥ threshold (2) → `BLOCKED`. Blocked user naya purchase nahi kar sakta, par repay zaroor kar sakta hai, kyunki purana paisa wapas aana hi chahiye. Rule `BlacklistPolicy` strategy ban sakta hai agar amount/days based ho.
:::

::: card
@q BNPL mein time-based logic (due, grace, late fee) ko test kaise karoge?
@a Clock inject karo (`ManualClock` / `java.time.Clock`), aur late fee ko ek daily job method banao. Test mein clock ko exact din pe set karo (grace ka aakhri din vs agla din) aur job call karo. `LocalDate.now()` ya `Thread.sleep` se time-based rules kabhi deterministic test nahi hote.
:::

::: card
@q Payment retry pe double purchase kaise rokoge?
@a Idempotency key: merchant order id ya client-generated key purchase ke saath. Account ke andar (ya DB mein unique `(account_id, key)`) check: same key dobara aaye toh pehla result lautao. Network timeout pe client safely retry kar sakta hai.
:::

::: card
@q Merchant refund (return) ko kaise handle karoge?
@a Purchase ke outstanding installments ka principal kam karo, latest first (ya pro-rata, product decision). Jo user already pay kar chuka aur refund outstanding se zyada hai, wo wallet credit ya bank refund. Limit utni free hoti hai jitna principal kam hua. Late fees ka kya karna hai (waive?) wo bhi poochho.
:::

::: card
@q BNPL ka state kahan rakhoge aur kyun?
@a `CreditAccount` aggregate root: limit, status, missed count, purchases → installments. Bahar se koi installment directly nahi badalta; saare rules account ke methods mein, ek lock ke peeche. Service patli: ids, clock, lookup, delegation. Production mein balance ek append-only ledger se derive hota hai.
:::

::: quiz
@q ₹100.00 (10000 paise) ko 3 equal parts mein todna hai, total exact rakhte hue. Sahi split?
@options
- 33.33, 33.33, 33.33
- 33.34, 33.33, 33.33
- 33.33, 33.33, 33.35
- 33.3333 teen baar (double)
@answer 2
@explain 10000 / 3 = 3333, remainder 1. Ek extra paisa pehle part mein: 3334 + 3333 + 3333 = 10000. Pehla option ek paisa kha jaata hai, teesra galat jagah 2 paise daalta hai, aur double exact hi nahi.
:::

::: quiz
@q User ke installments: A (due Jan 25, unpaid 500 + fee 50), B (due Jan 31, 333.34). Wo ₹600 pay karta hai. Allocation?
@options
- B pe 333.34, A pe 266.66
- A pe fee 50 + principal 500, B pe 50
- A pe principal 500, B pe 100, fee baad mein
- Dono pe barabar 300
@answer 2
@explain Oldest due first (A), aur installment ke andar fee pehle: A ko 50 + 500 = 550, bacha 50 B ke principal pe. Isse overdue jaldi saaf hota hai aur fees nahi badhti.
:::

::: quiz
@q Limit 1000, 10 threads ek saath 300 ki purchase karte hain, `purchase` `synchronized` per account hai. Kya result guaranteed hai?
@options
- 10 approved
- Exactly 3 approved, used 900
- 3 ya 4 approved, timing pe depend
- 0 approved, deadlock
@answer 2
@explain Lock ki wajah se check + add serial hote hain. Teen ke baad available 100 bachta hai, toh baaki 7 reject. Order kuch bhi ho, ginti same: deterministic aggregate.
:::

::: quiz
@q Late fee daily job do baar chal gaya (retry). Fee do baar na lage, iske liye?
@options
- Job ko kabhi retry hi mat karo
- Installment pe `missed` flag; fee sirf jab flag false ho, aur lagate hi true
- Fee ko `double` mein rakho
- Job ko global lock mein chalao
@answer 2
@explain Idempotency data mein honi chahiye, scheduling pe bharosa nahi. Flag (ya DB mein unique fee record) se repeat run no-op ban jaata hai. Global lock double run nahi rokta, sirf unhe serial karta hai.
:::

::: quiz
@q Account `BLOCKED` hai. Kya allow hona chahiye?
@options
- Kuch bhi nahi
- Naya purchase haan, repay nahi
- Repay haan, naya purchase nahi
- Dono allow, sirf warning
@answer 3
@explain Block naye credit pe hai. Outstanding wapas aana business ke liye zaroori hai, toh repay hamesha allow. Repay rokna sabse common logical bug hai.
:::

::: quiz
@q Credit limit check ke liye sirf ek `AtomicLong used` + CAS kab kaafi nahi hai?
@options
- Jab amount paise mein ho
- Jab purchase ke saath status check, purchases list aur installments bhi atomically update hone hon
- Jab sirf ek thread ho
- CAS hamesha kaafi hai
@answer 2
@explain CAS ek variable ko atomic banata hai. Multi-field invariant (blocked nahi + limit + list mein add) ke liye aggregate pe lock chahiye, warna CAS pass hone ke baad status badal sakta hai ya list update race kar sakta hai.
:::

::: quiz
@q Multi-instance deployment mein parallel checkouts ke liye best fix?
@options
- `synchronized` method, sab servers pe
- `UPDATE accounts SET used = used + ? WHERE id = ? AND used + ? <= credit_limit`, affected rows check, idempotency key ke saath
- Har server apni limit copy rakhe
- Client side pe button disable
@answer 2
@explain Conditional update DB mein atomic check-and-act hai, saare instances pe kaam karta hai. Idempotency key retries pe double purchase rokti hai. JVM lock ek process tak hai; client side check bypass ho sakta hai.
:::
