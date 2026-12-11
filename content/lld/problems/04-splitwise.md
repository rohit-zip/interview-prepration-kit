# Machine coding: Splitwise

Splitwise machine-coding rounds ka favourite hai, khaas kar Indian product companies mein. Problem simple dikhta hai: log kharcha karte hain, aapas mein baant-te hain, aur app batata hai kaun kisko kitna dega. Par isme teen jagah log fisalte hain:

1. **Paisa**: ₹1000 teen logon mein baanto toh 333.33 × 3 = 999.99. Ek paisa kahan gaya? `double` use kiya toh aur bhi bura.
2. **Split types ka validation**: exact amounts total se match karein, percent 100 ho, participants group mein hon.
3. **Simplify debts**: 4 log, 6 pairwise debts. Kam se kam transactions mein sab kaise settle ho?

Upar se concurrency: ek group ke 4 log ek saath expenses daal rahe hain, balances kabhi galat nahi hone chahiye. Ye chapter [lld-04](#/topic/lld-04) wale process se poora solution banata hai.

## Problem statement

> Ek expense-sharing app ka backend banao. Users groups bana sakte hain. Koi bhi member ek expense add kar sakta hai: kisne pay kiya, kitna, aur kaise baantna hai. App har user ka balance dikhaye (kisko kitna milna hai, kisko kitna dena hai), "who owes whom" list dikhaye, aur settle up record kar sake.

### Must-haves

1. **Users aur groups**: unique ids, group ke members fixed set.
2. **Add expense**: payer, amount, description, aur split type:
   - **Equal**: participants mein barabar.
   - **Exact**: har participant ka exact amount; sum = total.
   - **Percent**: har participant ka percent; sum = 100%.
3. **Validation**: amount positive, max 2 decimal places, payer aur participants group ke members, koi duplicate participant nahi, split rules sahi.
4. **Rounding**: total ka ek-ek paisa kisi na kisi share mein jaaye. Shares ka sum hamesha exactly total.
5. **Balances**: har user ka net balance (+ milna hai, − dena hai). Group ke saare balances ka sum hamesha 0.
6. **Who owes whom**: pairwise list (A pays B x).
7. **Simplify debts**: min cash flow: kam transactions mein sabka settlement.
8. **Settle up**: A ne B ko x diya, record karo.
9. **Concurrency**: ek group pe kai threads se expenses aayein toh bhi balances consistent.

### Good-to-haves

- Shares split (ratio 2:1:1), itemised bills, expense edit/delete.
- Multi-currency.
- Activity feed / notifications.
- User ka total balance saare groups mein.

### Input format

Method calls: `addExpense(groupId, paidBy, "999.99", "drinks", new EqualSplit(...))`, `settleUp(...)`, `balances(groupId)`, `debts(groupId)`, `setSimplifyDebts(groupId, true)`. Command format bhi aata hai, jaise:

```text
EXPENSE goa asha 1000 EQUAL asha ravi meera
EXPENSE goa ravi 1500 EXACT asha 500 meera 300 kabir 700
EXPENSE goa meera 2000 PERCENT asha 40 ravi 30 kabir 30
SHOW goa
```

Parser alag class mein, jo `EQUAL/EXACT/PERCENT` se sahi `SplitStrategy` banaye (chhota Factory, [lld-05](#/topic/lld-05)).

## Clarifying questions

- **Amount kis type mein?** Input string ("999.99"), andar **long paise**. `BigDecimal` sirf parsing ke liye (2 se zyada decimal places reject). Saara math integer mein: tez, exact, aur `equals` ke saath koi scale ka jhanjhat nahi.
- **Equal split ka bacha paisa kisko?** Participants list ke order mein pehle `remainder` logon ko ek-ek paisa zyada. ₹1000 / 3 = 333.34, 333.33, 333.33. Deterministic, aur sum exact.
- **Percent mein rounding?** Har share floor karo, phir bache paise **largest remainder** wale participants ko (tie pe list order). Percent input "33.33" jaisa, andar basis points (1% = 100).
- **Payer khud participant ho sakta hai?** Haan (dinner mein asha ne pay kiya aur khaaya bhi). Payer participant na ho, ye bhi allowed (asha ne cab book ki par khud nahi gayi).
- **Balance ka sign?** `+` = group se milna hai, `−` = dena hai. Har expense ke baad sum 0.
- **"Who owes whom" ka default?** Pairwise, har pair ke beech net (A ko B ko 100 dena tha, B ko A ko 30, toh sirf "A pays B 70"). Simplify ON ho toh net balances se min cash flow.
- **Settle up ki limit?** Positive amount, khud ko nahi. Zyada pay kar diya toh ulta debt ban jaata hai (Splitwise jaisa).
- **Expense edit/delete?** Out of scope, extension mein.
- **Concurrency?** Haan. Ek group ke expenses ek doosre ke saath consistent hon. Alag groups independent.

::: warn
`double` ya `float` money ke liye kabhi nahi. `0.1 + 0.2` = `0.30000000000000004`. Split mein ye errors jud ke sum ≠ total, aur "₹0.00 owed" jaisi entries jo kabhi zero nahi hoti. Interviewer ye ek line dekh ke hi verdict de deta hai.
:::

## Entities and relationships

| Class | Bucket | Zimmedari |
|---|---|---|
| `Money` | Utility | String ↔ paise / basis points (BigDecimal se), formatting |
| `User` | Value object (record) | Id + naam |
| `Expense` | Value object (record) | Id, group, description, payer, amount, final shares (immutable) |
| `Transfer` | Value object (record) | "from pays to x": debts aur settlement plan |
| `SplitStrategy` + `EqualSplit`, `ExactSplit`, `PercentSplit` | Strategy (records) | Participants aur shares; validation + rounding |
| `Group` | Entity (aggregate) | Members, expenses, net balances, pairwise ledger, simplify setting, **lock** |
| `DebtSimplifier` | Domain service | Net balances → min transfers (do heaps) |
| `SplitwiseService` | Service | Users/groups store, input validation, expense banana, group ko dena |
| `SplitwiseException` | Exception | Domain errors with context |

```mermaid
classDiagram
    class SplitStrategy
    <<interface>> SplitStrategy
    SplitwiseService "1" *-- "0..*" Group
    SplitwiseService "1" *-- "0..*" User
    SplitwiseService ..> SplitStrategy : uses
    SplitStrategy <|.. EqualSplit
    SplitStrategy <|.. ExactSplit
    SplitStrategy <|.. PercentSplit
    Group "1" *-- "0..*" Expense
    Group ..> DebtSimplifier : simplify mode
    DebtSimplifier ..> Transfer : creates
    Group ..> Transfer : debts view
```

`Group` aggregate root hai: uske expenses, balances aur ledger ek saath badalte hain, aur ek hi lock unhe guard karta hai. Bahar se koi `net` map ko seedha nahi chhoota.

## Design decisions and patterns

### Strategy: split types

Teen split types (aur kal "shares 2:1:1", "itemised") ek interface ke peeche: `participants()` aur `shares(amount)` ([Strategy](#/topic/lld-09)). Har strategy apna validation aur rounding khud jaanti hai:

- `EqualSplit`: `amount / n`, aur `amount % n` paise pehle logon ko.
- `ExactSplit`: sum == amount check, negative share reject.
- `PercentSplit`: basis points ka sum 10000, floor + largest remainder.

Contract: **returned shares ka sum hamesha exactly `amount`**. Service ye maan ke chalti hai. Naya split type = nayi record class, service untouched. Records isliye ki strategy objects immutable data hain (participants, amounts), aur `equals`/`toString` free.

### Money: long paise, BigDecimal sirf boundary pe

`Money.paise("999.99")` = `new BigDecimal(s).movePointRight(2).longValueExact()`. `longValueExact` teesra decimal ("10.005") ya overflow pe exception deta hai, jo hum `SplitwiseException` mein badalte hain. Andar sab `long`: addition exact hai, `Map<String, Long>` mein `equals` seedha kaam karta hai. Poore `BigDecimal` pe chalna bhi valid hai, par tab `scale` ka dhyan rakhna padta hai (`new BigDecimal("1.0").equals(new BigDecimal("1.00"))` false hai) aur division pe `RoundingMode` har jagah dena padta hai.

### Do views: net balances aur pairwise ledger

- **Net balance** (`Map<user, Long>`): source of truth. Expense pe payer `+amount`, har participant `−share`. Sum hamesha 0 (ye invariant demo mein check hota hai).
- **Pairwise ledger** (`debtor → creditor → paise`): "who owes whom" dikhane ke liye. Har share `user owes payer`. `addDebt` pehle ulti direction ka debt cancel karta hai, isliye har pair mein ek hi direction bachti hai.
- **Simplify ON**: pairwise ledger ko net balances se rebuild karo (`DebtSimplifier`), har expense/payment ke baad. Isse dono views hamesha consistent rehte hain.

### Min cash flow: greedy with heaps

Net balances se: creditors ka max-heap, debtors ka max-heap (jitna dena hai). Har step pe sabse bada creditor aur sabse bada debtor nikaalo, `min(credit, debt)` transfer karo, jo bacha wo wapas heap mein. Har step mein kam se kam ek insaan zero ho jaata hai, toh **at most n − 1 transfers**, aur `O(n log n)`.

::: note
Ye greedy n−1 ka upper bound deta hai, par har case mein **absolute minimum** transfers nahi. Exact minimum nikalna NP-hard hai (ye subset-sum jaise problem ban jaata hai: aise groups dhoondho jinka net sum zero ho, har aise group ko alag settle karo). Interview mein ye bolna strong signal hai: "Greedy heaps se n−1 guarantee hai; exact minimum chahiye aur n chhota hai (≤ 12-15) toh bitmask DP over subsets."
:::

### Aggregate lock

`Group` ke andar ek `ReentrantLock`. `record(expense)` lock ke andar: expense list, net balances, ledger, sab ek saath. Readers (`netBalances`, `pairwiseDebts`) bhi wahi lock lete hain aur copy lautate hain, toh kabhi aadha expense nahi dikhta. Alag groups ke alag locks, toh "Goa trip" aur "Flatmates" parallel chalte hain.

### Jo humne jaan-boojh ke nahi kiya

- **`Expense` ki subclasses** (`EqualExpense`, `ExactExpense`): split ka behaviour strategy mein hai, expense sirf final shares rakhta hai. Subclass hierarchy se har naye split type pe expense ki nayi class + uske saare consumers.
- **Pairwise ledger ko source of truth banana**: net balances aur pairwise do jagah truth ho toh drift hoga. Net = truth, ledger = view.
- **Global `synchronized` service**: correct, par saare groups ek line mein.
- **Singleton service**: `Main` mein ek instance aur inject.

### SOLID notes

- **SRP**: rounding/validation strategies mein, balance math `Group` mein, simplification `DebtSimplifier` mein, parsing `Money` mein, orchestration service mein.
- **OCP**: naya split type = nayi `SplitStrategy`.
- **LSP**: har strategy ka contract same: sum == amount, ya exception. Koi strategy "approximately" sum nahi deti.
- **DIP**: service `SplitStrategy` interface jaanti hai, concrete type caller (parser/`Main`) chunta hai.

## Java code

Poora solution ek file mein. Amounts strings mein aate hain (jaise user type karta), andar paise.

```java run
import java.math.BigDecimal;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;
import java.util.concurrent.locks.*;

// ========== money: always long paise; BigDecimal only at the edges (parsing user input) ==========
final class Money {
    private Money() {}

    static long paise(String rupees) {                      // "999.99" -> 99999; "10.005" is rejected
        try {
            return new BigDecimal(rupees).movePointRight(2).longValueExact();
        } catch (ArithmeticException | NumberFormatException e) {
            throw new SplitwiseException("invalid amount: " + rupees);
        }
    }

    static int basisPoints(String percent) {                // "33.33" -> 3333
        try {
            return new BigDecimal(percent).movePointRight(2).intValueExact();
        } catch (ArithmeticException | NumberFormatException e) {
            throw new SplitwiseException("invalid percent: " + percent);
        }
    }

    static String fmt(long paise) {
        String sign = paise < 0 ? "-" : "";
        long abs = Math.abs(paise);
        return sign + (abs / 100) + "." + String.format("%02d", abs % 100);
    }
}

class SplitwiseException extends RuntimeException {
    SplitwiseException(String message) { super(message); }
}

// ========== value objects ==========
record User(String id, String name) {}

record Transfer(String from, String to, long paise) {
    @Override public String toString() { return from + " pays " + to + " " + Money.fmt(paise); }
}

record Expense(long id, String groupId, String description, String paidBy, long amount, Map<String, Long> shares) {}

// ========== Strategy: how an amount is divided ==========
interface SplitStrategy {
    List<String> participants();
    Map<String, Long> shares(long amount);                  // must add up to exactly `amount`
}

record EqualSplit(List<String> participants) implements SplitStrategy {
    public Map<String, Long> shares(long amount) {
        int n = participants.size();
        long base = amount / n, extra = amount % n;          // the first `extra` people pay one paisa more
        Map<String, Long> out = new LinkedHashMap<>();
        for (int i = 0; i < n; i++) out.put(participants.get(i), base + (i < extra ? 1 : 0));
        return out;
    }
}

record ExactSplit(Map<String, Long> amounts) implements SplitStrategy {
    public List<String> participants() { return List.copyOf(amounts.keySet()); }

    public Map<String, Long> shares(long amount) {
        long sum = amounts.values().stream().mapToLong(Long::longValue).sum();
        if (sum != amount)
            throw new SplitwiseException("exact shares add up to " + Money.fmt(sum) + ", expense is " + Money.fmt(amount));
        if (amounts.values().stream().anyMatch(v -> v < 0)) throw new SplitwiseException("negative share");
        return new LinkedHashMap<>(amounts);
    }
}

record PercentSplit(Map<String, Integer> basisPoints) implements SplitStrategy {   // 100% = 10000
    public List<String> participants() { return List.copyOf(basisPoints.keySet()); }

    public Map<String, Long> shares(long amount) {
        int total = basisPoints.values().stream().mapToInt(Integer::intValue).sum();
        if (basisPoints.values().stream().anyMatch(v -> v < 0)) throw new SplitwiseException("negative percent");
        if (total != 10_000) throw new SplitwiseException("percentages add up to " + Money.fmt(total) + "%, need 100.00%");
        // Largest remainder: floor every share, then hand out the leftover paise to the biggest fractions.
        Map<String, Long> out = new LinkedHashMap<>();
        Map<String, Long> remainder = new LinkedHashMap<>();
        long given = 0;
        for (var e : basisPoints.entrySet()) {
            long raw = amount * e.getValue();
            out.put(e.getKey(), raw / 10_000);
            remainder.put(e.getKey(), raw % 10_000);
            given += raw / 10_000;
        }
        List<String> order = new ArrayList<>(out.keySet());
        order.sort(Comparator.comparing((String u) -> remainder.get(u)).reversed());   // stable: ties keep input order
        for (int i = 0; i < amount - given; i++) out.merge(order.get(i), 1L, Long::sum);
        return out;
    }
}

// ========== entity: a group owns its ledger; one lock per group ==========
final class Group {
    final String id, name;
    private final Set<String> members;
    private final ReentrantLock lock = new ReentrantLock();
    private final List<Expense> expenses = new ArrayList<>();                    // guarded by lock
    private final Map<String, Long> net = new TreeMap<>();                       // + gets back, - owes
    private final Map<String, Map<String, Long>> owes = new TreeMap<>();         // debtor -> creditor -> paise
    private boolean simplify;                                                    // "simplify group debts" setting

    Group(String id, String name, Set<String> members) {
        this.id = id; this.name = name; this.members = Set.copyOf(members);
        for (String m : members) net.put(m, 0L);
    }

    boolean isMember(String userId) { return members.contains(userId); }

    void record(Expense e) {
        lock.lock();
        try {
            expenses.add(e);
            net.merge(e.paidBy(), e.amount(), Long::sum);
            e.shares().forEach((user, share) -> {
                net.merge(user, -share, Long::sum);
                if (!user.equals(e.paidBy())) addDebt(user, e.paidBy(), share);
            });
            if (simplify) rebuildFromNet();
        } finally {
            lock.unlock();
        }
    }

    void recordPayment(String from, String to, long paise) {                     // settle up = reverse debt
        lock.lock();
        try {
            net.merge(from, paise, Long::sum);
            net.merge(to, -paise, Long::sum);
            addDebt(to, from, paise);
            if (simplify) rebuildFromNet();
        } finally {
            lock.unlock();
        }
    }

    void setSimplify(boolean on) {
        lock.lock();
        try {
            simplify = on;
            if (on) rebuildFromNet();
        } finally {
            lock.unlock();
        }
    }

    // Simplified mode: the pairwise ledger is re-derived from net balances (fewest transfers).
    private void rebuildFromNet() {
        owes.clear();
        for (Transfer t : DebtSimplifier.simplify(net)) adjust(t.from(), t.to(), t.paise());
    }

    // Keeps at most one direction per pair: if B already owes A, a new A->B debt first cancels that.
    private void addDebt(String debtor, String creditor, long paise) {
        long reverse = owes.getOrDefault(creditor, Map.of()).getOrDefault(debtor, 0L);
        long cancel = Math.min(reverse, paise);
        if (cancel > 0) adjust(creditor, debtor, -cancel);
        if (paise - cancel > 0) adjust(debtor, creditor, paise - cancel);
    }

    private void adjust(String debtor, String creditor, long delta) {
        Map<String, Long> row = owes.computeIfAbsent(debtor, k -> new TreeMap<>());
        long v = row.getOrDefault(creditor, 0L) + delta;
        if (v == 0) row.remove(creditor); else row.put(creditor, v);
        if (row.isEmpty()) owes.remove(debtor);
    }

    // Consistent snapshots: readers take the same lock, so they never see half an expense.
    Map<String, Long> netBalances() { lock.lock(); try { return new TreeMap<>(net); } finally { lock.unlock(); } }
    int expenseCount() { lock.lock(); try { return expenses.size(); } finally { lock.unlock(); } }
    List<Expense> expenses() { lock.lock(); try { return List.copyOf(expenses); } finally { lock.unlock(); } }

    List<Transfer> pairwiseDebts() {
        lock.lock();
        try {
            List<Transfer> out = new ArrayList<>();
            owes.forEach((debtor, row) -> row.forEach((creditor, p) -> out.add(new Transfer(debtor, creditor, p))));
            return out;
        } finally {
            lock.unlock();
        }
    }
}

// ========== min cash flow: greedy with two heaps ==========
final class DebtSimplifier {
    private DebtSimplifier() {}

    static List<Transfer> simplify(Map<String, Long> net) {
        Comparator<Map.Entry<String, Long>> biggestFirst =
                Comparator.comparing((Map.Entry<String, Long> e) -> e.getValue()).reversed().thenComparing(Map.Entry::getKey);
        PriorityQueue<Map.Entry<String, Long>> creditors = new PriorityQueue<>(biggestFirst);
        PriorityQueue<Map.Entry<String, Long>> debtors = new PriorityQueue<>(biggestFirst);   // stores what they owe
        net.forEach((user, bal) -> {
            if (bal > 0) creditors.add(Map.entry(user, bal));
            else if (bal < 0) debtors.add(Map.entry(user, -bal));
        });
        List<Transfer> plan = new ArrayList<>();
        while (!creditors.isEmpty() && !debtors.isEmpty()) {
            var c = creditors.poll();
            var d = debtors.poll();
            long amt = Math.min(c.getValue(), d.getValue());
            plan.add(new Transfer(d.getKey(), c.getKey(), amt));
            if (c.getValue() > amt) creditors.add(Map.entry(c.getKey(), c.getValue() - amt));
            if (d.getValue() > amt) debtors.add(Map.entry(d.getKey(), d.getValue() - amt));
        }
        return plan;
    }
}

// ========== service ==========
final class SplitwiseService {
    private final Map<String, User> users = new ConcurrentHashMap<>();
    private final Map<String, Group> groups = new ConcurrentHashMap<>();
    private final AtomicLong expenseSeq = new AtomicLong();

    User addUser(String id, String name) {
        User u = new User(id, name);
        if (users.putIfAbsent(id, u) != null) throw new SplitwiseException("user exists: " + id);
        return u;
    }

    Group createGroup(String id, String name, Set<String> memberIds) {
        for (String m : memberIds) if (!users.containsKey(m)) throw new SplitwiseException("unknown user: " + m);
        Group g = new Group(id, name, memberIds);
        if (groups.putIfAbsent(id, g) != null) throw new SplitwiseException("group exists: " + id);
        return g;
    }

    Expense addExpense(String groupId, String paidBy, String amountRupees, String description, SplitStrategy split) {
        Group g = group(groupId);
        long amount = Money.paise(amountRupees);
        if (amount <= 0) throw new SplitwiseException("amount must be positive");
        requireMember(g, paidBy);
        List<String> people = split.participants();
        if (people.isEmpty()) throw new SplitwiseException("no participants");
        if (new HashSet<>(people).size() != people.size()) throw new SplitwiseException("duplicate participant");
        for (String p : people) requireMember(g, p);
        Map<String, Long> shares = split.shares(amount);                     // validates and rounds
        Expense e = new Expense(expenseSeq.incrementAndGet(), groupId, description, paidBy, amount,
                Collections.unmodifiableMap(shares));
        g.record(e);                                                          // atomic per group
        return e;
    }

    void settleUp(String groupId, String from, String to, String amountRupees) {
        Group g = group(groupId);
        long amount = Money.paise(amountRupees);
        if (amount <= 0) throw new SplitwiseException("amount must be positive");
        if (from.equals(to)) throw new SplitwiseException("cannot pay yourself");
        requireMember(g, from);
        requireMember(g, to);
        g.recordPayment(from, to, amount);
    }

    Map<String, Long> balances(String groupId) { return group(groupId).netBalances(); }
    List<Transfer> debts(String groupId) { return group(groupId).pairwiseDebts(); }
    void setSimplifyDebts(String groupId, boolean on) { group(groupId).setSimplify(on); }

    long totalBalance(String userId) {                                        // across all groups
        return groups.values().stream().mapToLong(g -> g.netBalances().getOrDefault(userId, 0L)).sum();
    }

    Group group(String id) {
        Group g = groups.get(id);
        if (g == null) throw new SplitwiseException("unknown group: " + id);
        return g;
    }

    private static void requireMember(Group g, String userId) {
        if (!g.isMember(userId)) throw new SplitwiseException(userId + " is not in group " + g.id);
    }
}

// ========== driver ==========
class Main {
    public static void main(String[] args) throws Exception {
        SplitwiseService sw = new SplitwiseService();
        for (String u : List.of("asha", "ravi", "meera", "kabir")) sw.addUser(u, u.toUpperCase());
        sw.createGroup("goa", "Goa trip", Set.of("asha", "ravi", "meera", "kabir"));

        System.out.println("-- expenses with three split strategies");
        print(sw.addExpense("goa", "asha", "1000.00", "dinner", new EqualSplit(List.of("asha", "ravi", "meera"))));
        print(sw.addExpense("goa", "ravi", "1500.00", "cab", new ExactSplit(linked(
                "asha", Money.paise("500"), "meera", Money.paise("300"), "kabir", Money.paise("700")))));
        print(sw.addExpense("goa", "meera", "2000.00", "hotel", new PercentSplit(linked(
                "asha", Money.basisPoints("40"), "ravi", Money.basisPoints("30"), "kabir", Money.basisPoints("30")))));
        print(sw.addExpense("goa", "kabir", "999.99", "drinks", new EqualSplit(List.of("asha", "ravi", "meera", "kabir"))));
        print(sw.addExpense("goa", "asha", "50.00", "snacks", new PercentSplit(linked(
                "ravi", Money.basisPoints("33.33"), "meera", Money.basisPoints("33.33"), "kabir", Money.basisPoints("33.34")))));

        System.out.println("-- net balances (+ gets back, - owes)");
        sw.balances("goa").forEach((u, b) -> System.out.println("  " + u + " " + Money.fmt(b)));
        System.out.println("  sum = " + sw.balances("goa").values().stream().mapToLong(Long::longValue).sum());

        System.out.println("-- who owes whom (simplify OFF: pairwise, netted per pair)");
        sw.debts("goa").forEach(t -> System.out.println("  " + t));
        sw.settleUp("goa", "ravi", "meera", "300.00");
        System.out.println("  after ravi settles 300.00 with meera: " + sw.debts("goa").size() + " debts");

        System.out.println("-- simplify ON: min cash flow from net balances");
        sw.setSimplifyDebts("goa", true);
        List<Transfer> plan = sw.debts("goa");
        plan.forEach(t -> System.out.println("  " + t));

        System.out.println("-- settle up the simplified plan");
        for (Transfer t : plan) sw.settleUp("goa", t.from(), t.to(), Money.fmt(t.paise()));
        System.out.println("  balances " + format(sw.balances("goa")) + ", debts left " + sw.debts("goa").size());

        System.out.println("-- edge cases");
        attempt(() -> sw.addExpense("goa", "asha", "100", "x", new ExactSplit(linked("ravi", 4000L, "meera", 5000L))));
        attempt(() -> sw.addExpense("goa", "asha", "100", "x", new PercentSplit(linked("ravi", 5000, "meera", 4900))));
        attempt(() -> sw.addExpense("goa", "asha", "10.005", "x", new EqualSplit(List.of("ravi"))));
        attempt(() -> sw.addExpense("goa", "asha", "0", "x", new EqualSplit(List.of("ravi"))));
        attempt(() -> sw.addExpense("goa", "asha", "50", "x", new EqualSplit(List.of("ravi", "ravi"))));
        sw.addUser("zoya", "ZOYA");
        attempt(() -> sw.addExpense("goa", "asha", "50", "x", new EqualSplit(List.of("ravi", "zoya"))));
        attempt(() -> sw.settleUp("goa", "ravi", "ravi", "10"));
        attempt(() -> sw.settleUp("trek", "ravi", "asha", "10"));

        System.out.println("-- concurrency: 8 threads add 2000 expenses to one group");
        concurrencyDemo(sw);
    }

    static void concurrencyDemo(SplitwiseService sw) throws Exception {
        List<String> people = List.of("p1", "p2", "p3", "p4");
        for (String p : people) sw.addUser(p, p);
        sw.createGroup("flat", "Flatmates", new HashSet<>(people));
        CountDownLatch start = new CountDownLatch(1);
        try (ExecutorService pool = Executors.newFixedThreadPool(8)) {
            for (int t = 0; t < 8; t++) {
                int from = t * 250;
                pool.submit(() -> {
                    start.await();
                    for (int i = from; i < from + 250; i++) {
                        String payer = people.get(i % 4);
                        String amount = (i % 4 + 1) + "00.01";               // 100.01, 200.01, 300.01, 400.01
                        sw.addExpense("flat", payer, amount, "groceries", new EqualSplit(people));
                    }
                    return null;
                });
            }
            start.countDown();
        }
        Map<String, Long> live = sw.balances("flat");
        System.out.println("expenses recorded: " + sw.group("flat").expenseCount());
        System.out.println("balances: " + format(live) + ", sum = " + live.values().stream().mapToLong(Long::longValue).sum());

        // Replay the stored expenses on one thread: the concurrent result must be identical.
        Map<String, Long> replay = new TreeMap<>();
        for (Expense e : sw.group("flat").expenses()) {
            replay.merge(e.paidBy(), e.amount(), Long::sum);
            e.shares().forEach((u, s) -> replay.merge(u, -s, Long::sum));
        }
        System.out.println("matches single-threaded replay: " + replay.equals(live));
        sw.setSimplifyDebts("flat", true);
        System.out.println("simplified plan: " + sw.debts("flat"));
    }

    static void print(Expense e) {
        Map<String, String> s = new LinkedHashMap<>();
        e.shares().forEach((u, p) -> s.put(u, Money.fmt(p)));
        System.out.println("#" + e.id() + " " + e.description() + " " + Money.fmt(e.amount()) + " paid by " + e.paidBy() + " -> " + s);
    }

    static String format(Map<String, Long> m) {
        StringJoiner j = new StringJoiner(", ", "{", "}");
        m.forEach((u, b) -> j.add(u + "=" + Money.fmt(b)));
        return j.toString();
    }

    @SuppressWarnings("unchecked")
    static <V> Map<String, V> linked(Object... kv) {                       // insertion-ordered map for the demo
        Map<String, V> m = new LinkedHashMap<>();
        for (int i = 0; i < kv.length; i += 2) m.put((String) kv[i], (V) kv[i + 1]);
        return m;
    }

    static void attempt(Runnable action) {
        try {
            action.run();
            System.out.println("ok");
        } catch (SplitwiseException e) {
            System.out.println("rejected: " + e.getMessage());
        }
    }
}
```

```output
-- expenses with three split strategies
#1 dinner 1000.00 paid by asha -> {asha=333.34, ravi=333.33, meera=333.33}
#2 cab 1500.00 paid by ravi -> {asha=500.00, meera=300.00, kabir=700.00}
#3 hotel 2000.00 paid by meera -> {asha=800.00, ravi=600.00, kabir=600.00}
#4 drinks 999.99 paid by kabir -> {asha=250.00, ravi=250.00, meera=250.00, kabir=249.99}
#5 snacks 50.00 paid by asha -> {ravi=16.67, meera=16.66, kabir=16.67}
-- net balances (+ gets back, - owes)
  asha -833.34
  kabir -566.67
  meera 1100.01
  ravi 300.00
  sum = 0
-- who owes whom (simplify OFF: pairwise, netted per pair)
  asha pays kabir 233.33
  asha pays meera 450.01
  asha pays ravi 150.00
  kabir pays meera 350.00
  kabir pays ravi 450.00
  ravi pays meera 300.00
  after ravi settles 300.00 with meera: 5 debts
-- simplify ON: min cash flow from net balances
  asha pays meera 800.01
  asha pays ravi 33.33
  kabir pays ravi 566.67
-- settle up the simplified plan
  balances {asha=0.00, kabir=0.00, meera=0.00, ravi=0.00}, debts left 0
-- edge cases
rejected: exact shares add up to 90.00, expense is 100.00
rejected: percentages add up to 99.00%, need 100.00%
rejected: invalid amount: 10.005
rejected: amount must be positive
rejected: duplicate participant
rejected: zoya is not in group goa
rejected: cannot pay yourself
rejected: unknown group: trek
-- concurrency: 8 threads add 2000 expenses to one group
expenses recorded: 2000
balances: {p1=-75015.00, p2=-24995.00, p3=25005.00, p4=75005.00}, sum = 0
matches single-threaded replay: true
simplified plan: [p1 pays p3 10.00, p1 pays p4 75005.00, p2 pays p3 24995.00]
```

Output check karo:

- **Equal rounding**: ₹1000 / 3 → asha 333.34 (pehli participant ko bacha paisa), ravi 333.33, meera 333.33. ₹999.99 / 4 = 99999 paise / 4 = 24999 r3 → pehle teen ko 250.00, kabir 249.99.
- **Percent rounding**: ₹50 ka 33.33 / 33.33 / 33.34%: raw shares 1666.5, 1666.5, 1667.0 paise. Floor: 1666, 1666, 1667 = 4999, ek paisa bacha. Largest remainder (0.5) ravi aur meera dono ka, tie pe list order → ravi. Result 16.67, 16.66, 16.67. Sum exact 50.00.
- **Net balances**: sum = 0. Meera ko sabse zyada milna hai (hotel), asha ko sabse zyada dena.
- **Pairwise**: 6 debts (4 log, har pair). Asha aur kabir ka: asha ko kabir ke 250 dene the (drinks), kabir ko asha ke 16.67 (snacks), net 233.33. Ravi ne meera ko 300 settle kiye → 5 debts.
- **Simplify ON**: 3 transfers (n − 1). Greedy: sabse bade creditor (meera 800.01) ko sabse bada debtor (asha 833.34) pay kare; asha ke bache 33.33; agla sabse bada debtor kabir (566.67) ravi (600.00) ko; ravi ke bache 33.33 asha se.
- **Settle up**: plan ke 3 payments ke baad sab balances 0, koi debt nahi.
- **Edge cases**: exact sum galat, percent 99, teen decimal places, zero amount, duplicate participant, non-member, khud ko pay, unknown group.
- **Concurrency**: 8 threads, 2000 expenses, sab record hue, sum 0, aur stored expenses ko ek thread pe replay karke bilkul wahi balances. Kaunsa expense kis order mein laga ye har run alag hai, par addition commutative hai, toh final balances same.

## Walkthrough

### `addExpense` ka flow

```mermaid
sequenceDiagram
    participant C as Caller
    participant S as SplitwiseService
    participant P as PercentSplit
    participant G as Group
    C->>S: addExpense(goa, meera, 2000.00, hotel, split)
    S->>S: Money.paise, amount positive, payer is member
    S->>S: participants unique and members
    S->>P: shares(200000)
    P-->>S: asha 80000, ravi 60000, kabir 60000
    S->>G: record(expense) under the group lock
    G->>G: expenses.add, net +payer -shares, addDebt per share
    S-->>C: Expense #3
```

1. **Service validation**: group exist kare, amount parse ho (max 2 decimals) aur positive ho, payer member ho, participants unique aur members hon. Ye sab **lock ke bahar**, kyunki ye sirf input check hai, group ka state nahi padhta (members immutable set hai).
2. **Strategy**: `split.shares(amount)` apna validation (exact sum, percent sum) aur rounding karti hai aur `LinkedHashMap` lautati hai (order deterministic).
3. **Expense**: `AtomicLong` se id, shares `unmodifiableMap` mein. Expense immutable hai, threads ke beech safe.
4. **`Group.record`** lock ke andar: list mein add, net balances update, har non-payer share ke liye `addDebt(user, payer, share)`. Simplify ON ho toh ledger rebuild.
5. Return `Expense`. Printing driver karta hai.

### `addDebt` ka netting

Asha ko kabir ko 250 dena hai (`owes[asha][kabir] = 250`). Ab snacks mein kabir ko asha ko 16.67 dena hai. `addDebt(kabir, asha, 1667)`:

1. Ulti direction ka debt: `owes[asha][kabir]` = 25000. Cancel = min(25000, 1667) = 1667.
2. `owes[asha][kabir]` −1667 → 23333.
3. Bacha (1667 − 1667 = 0): kuch nahi.

Result "asha pays kabir 233.33". Agar naya debt purane se bada hota, toh purana zero ho ke hat jaata aur baaki ulti direction mein ban jaata. Zero entries map se hata dete hain taaki "pays 0.00" kabhi na dikhe.

### `settleUp`

Settle up ek ulta expense hai: `from` ne `to` ko diya, toh `from` ka net `+amount`, `to` ka `−amount`, aur ledger mein `addDebt(to, from, amount)`, jo `from → to` ka debt cancel karta hai. Overpay hua toh ulta debt ban jaata hai, bilkul real app jaisa.

### Simplify kaise chalta hai

`setSimplifyDebts(groupId, true)` lock ke andar ledger ko `DebtSimplifier.simplify(net)` se rebuild karta hai. Uske baad har expense/payment ke baad bhi rebuild. Heaps ka comparator amount (bada pehle) phir user id, toh plan deterministic hai.

### Har class kyun hai

- `Money` ek jagah parsing/formatting: koi aur class `BigDecimal` ya `"%.2f"` nahi chhooti.
- Strategies records hain: data + chhota behaviour, immutable.
- `Group` aggregate root: invariants (sum 0, ledger consistent) ek jagah enforce, ek lock.
- `DebtSimplifier` pure function: net map in, transfers out. Unit test aasaan, aur kal "exact minimum via DP" ek alag implementation ban sakta hai.
- `SplitwiseService` patli: validate, build, delegate.

## Concurrency

### Kya bigad sakta hai

Ek expense kai cheezein badalta hai: payer ka balance, har participant ka balance, ledger ki kai entries, expense list. Bina locking ke:

1. **Lost update**: do threads `net.put(u, net.get(u) + x)` ek saath, ek update kho gaya. Balance galat, sum ≠ 0.
2. **Corrupt map**: plain `TreeMap`/`HashMap` pe concurrent writes structure tod sakte hain.
3. **Torn read**: reader ne payer ka `+1000` dekh liya par participants ke `−333` abhi nahi. Us pal sum ≠ 0, aur agar simplify usi snapshot pe chala toh galat plan.
4. **Ledger netting race**: `addDebt` ulti direction padh ke cancel karta hai: read-compute-write. Do threads ek pair pe ek saath, ek ka cancel doosre ka overwrite.

### Humara fix: lock per group (aggregate)

| Concern | Mechanism |
|---|---|
| Expense ke saare updates atomic | `Group.record` poora `lock` ke andar |
| Readers consistent snapshot | `netBalances`, `pairwiseDebts`, `expenses` bhi lock lete hain aur copy dete hain |
| Alag groups parallel | Har `Group` ka apna lock |
| Users/groups registry | `ConcurrentHashMap.putIfAbsent` (duplicate id atomic reject) |
| Expense ids | `AtomicLong` |
| Validation | Lock ke bahar (sirf immutable data padhta hai) |

Demo isko prove karta hai: 8 threads × 250 expenses ke baad count 2000, sum 0, aur stored expenses ka single-threaded replay exactly wahi balances deta hai. Agar `record` se lock hata do toh ye checks (khaas kar replay match) toot jaate hain.

### `ConcurrentHashMap.merge` kaafi kyun nahi?

`net.merge(user, delta, Long::sum)` ek key ke liye atomic hai, toh lost update (1) theek ho jaata hai. Par expense **kai keys** badalta hai. Readers beech mein adha expense dekh sakte hain (3), aur ledger ka netting (4) do keys (`owes[a][b]` aur `owes[b][a]`) pe read-modify-write hai. Invariant "sum = 0" multi-key hai, toh lock bhi us scope ka chahiye jitna invariant ka: poora group ([lld-04](#/topic/lld-04) ka lock-scope rule).

### User ka total balance (cross-group)

`totalBalance(user)` har group ka snapshot alag lock se leta hai. Ye har group ke liye consistent hai, par saare groups ka **ek hi pal** ka snapshot nahi. Display ke liye theek hai. Agar cross-group transaction chahiye (ek payment do groups ke debts settle kare), toh dono groups ke locks **fixed order** mein (group id se sort karke) lo, warna deadlock ([mt-11](#/topic/mt-11)).

### Alternatives

| Approach | Pros | Cons |
|---|---|---|
| Lock per group (humara) | Simple, invariants pakke, groups parallel | Bahut bade group (company-wide) pe contention |
| Append-only expense log + derived balances | Writes sirf ek concurrent list mein; balances on read ya background | Read pe compute ya eventual consistency |
| Single writer per group (queue) | Koi lock nahi, ordering clear | Extra thread/queue per group, async API |
| Multi-instance: DB transaction | Expense + balance rows ek transaction mein, `SELECT ... FOR UPDATE` ya optimistic version | DB pe depend ([sql-14](#/topic/sql-14), [sql-15](#/topic/sql-15)) |

::: interview
"Isko production mein kaise scale karoge?" Expenses source of truth (append-only table), balances ek derived table jo same DB transaction mein update ho (ya event se). Idempotency key per expense taaki mobile retry pe double entry na bane ([hld-17](#/topic/hld-17)). Settle up asli paise ka movement ho (UPI) toh payment system wala design ([hld-d14](#/topic/hld-d14)).
:::

## Extensions the interviewer will ask for

### 1. "Shares split add karo (ratio 2:1:1)"

Nayi `SplitStrategy`. Percent wale largest-remainder logic ko reuse kar sakte ho: weight / totalWeight.

```java
import java.util.*;

public class ShareSplitDemo {
    interface SplitStrategy { Map<String, Long> shares(long amount); }

    // Weights like 2:1:1. Floor every share, give leftover paise to the largest remainders.
    record ShareSplit(Map<String, Integer> weights) implements SplitStrategy {
        public Map<String, Long> shares(long amount) {
            int total = weights.values().stream().mapToInt(Integer::intValue).sum();
            if (total <= 0 || weights.values().stream().anyMatch(w -> w < 0)) throw new IllegalArgumentException("bad weights");
            Map<String, Long> out = new LinkedHashMap<>();
            Map<String, Long> rem = new LinkedHashMap<>();
            long given = 0;
            for (var e : weights.entrySet()) {
                long raw = amount * e.getValue();
                out.put(e.getKey(), raw / total);
                rem.put(e.getKey(), raw % total);
                given += raw / total;
            }
            List<String> order = new ArrayList<>(out.keySet());
            order.sort(Comparator.comparing((String u) -> rem.get(u)).reversed());
            for (int i = 0; i < amount - given; i++) out.merge(order.get(i), 1L, Long::sum);
            return out;
        }
    }

    public static void main(String[] args) {
        Map<String, Integer> w = new LinkedHashMap<>();
        w.put("asha", 2); w.put("ravi", 1); w.put("meera", 1);
        System.out.println(new ShareSplit(w).shares(100_001));   // {asha=50001, ravi=25000, meera=25000}
    }
}
```

Command parser mein `SHARE` type ka ek case. Service, `Group`, simplifier: zero change.

### 2. "Expense edit / delete"

- Delete = **reversal entry**: ek naya expense jo purane ke exact ulte effects lagaye (payer `−amount`, participants `+share`), aur original pe `deleted` flag. Expenses append-only rehte hain, audit trail bachta hai, aur concurrency same lock se.
- Edit = reversal + naya expense, ek hi lock ke andar (atomic).
- Pairwise ledger simplify OFF mode mein reversal se sahi update hota hai kyunki `addDebt` netting karta hai.

### 3. "Multi-currency"

`Money` ko `record Money(long minorUnits, Currency currency)` banao. Ek group ki base currency, expense ke waqt rate se convert (rate ek `ExchangeRateProvider` interface se, injected). Rate expense pe store karo taaki baad mein balances badle nahi. Alag currencies ke balances ko kabhi bina conversion ke mat jodo. JPY jaisi currencies ke 0 decimal places hote hain, toh "2 decimals" hardcode mat karo (`Currency.getDefaultFractionDigits()`).

### 4. "Notifications: expense add hone pe members ko batao"

Observer ([lld-09](#/topic/lld-09)): `ExpenseListener.onExpenseAdded(expense)`. `Group.record` ke andar nahi, service mein lock ke **baad** fire karo (slow push notification group lock ko na roke). Listeners ek executor pe async.

### 5. "Exact minimum transfers chahiye"

Chhote group (n ≤ ~15) ke liye bitmask DP: non-zero balances ke subsets jinka sum 0 ho, unhe "zero-sum groups" mein todo; answer = (non-zero log) − (max zero-sum groups). `DebtSimplifier` ko interface banao (`GreedySimplifier`, `OptimalSimplifier`), group size pe choose. Ye DSA track ka bitmask DP pattern hai.

### 6. "Persist karo / audit"

`GroupRepository` interface, expenses append-only table, balances derived. Restart pe expenses replay se balances rebuild (wahi jo demo ka replay check karta hai). Ye event sourcing ka chhota roop hai ([hld-19](#/topic/hld-19)).

## Common mistakes

- **`double` money**: rounding drift, sum ≠ total. `long` paise (ya consistently `BigDecimal` with scale 2).
- **Equal split mein bacha paisa gayab**: `amount / n` sabko, remainder bhool gaye. 1000/3 se 999.99 hi baante.
- **Percent rounding har share pe `Math.round`**: kabhi sum ek paisa zyada, kabhi kam. Floor + largest remainder.
- **Validation sirf happy path**: exact sum, percent 100, duplicate participant, non-member, 3 decimal places, zero amount: interviewer inhi se test karta hai.
- **Pairwise debts bina netting**: "A owes B 100" aur "B owes A 30" dono dikhte hain. Har pair mein ek direction.
- **Simplify ko "exact minimum" bolna**: greedy n−1 ka bound deta hai, minimum NP-hard hai.
- **Balances update ke liye `ConcurrentHashMap` ko kaafi maanna**: multi-key invariant (sum = 0) ke liye aggregate lock.
- **Readers bina lock ke**: torn reads, simplify galat snapshot pe.
- **Expense ki subclass hierarchy**: split behaviour strategy mein, expense sirf data.
- **Service mein `println`**: return values, printing driver mein.

## Quick recap

- Money `long` paise mein; `BigDecimal` sirf input parsing pe (`movePointRight(2).longValueExact()` se 3rd decimal reject).
- `SplitStrategy`: `EqualSplit`, `ExactSplit`, `PercentSplit`. Contract: shares ka sum exactly amount.
- Equal: `amount / n`, remainder paise pehle logon ko. Percent: basis points, floor + largest remainder.
- Net balances source of truth (sum hamesha 0); pairwise ledger view hai, har pair mein ek direction (netting).
- Simplify: creditors aur debtors ke max-heaps, `min(credit, debt)` transfer, at most n − 1 transfers; exact minimum NP-hard.
- Settle up = ulta expense; overpay pe ulta debt.
- `Group` aggregate root, ek lock: expense ke saare updates atomic, readers bhi lock ke saath copy lete hain.
- Alag groups alag locks; cross-group kaam ho toh fixed lock order.

::: card
@q Splitwise mein money ka type kya rakhoge aur kyun?
@a `long` paise. Saara math integer mein: exact, tez, `equals` simple. `BigDecimal` sirf input parse karne ke liye (`movePointRight(2).longValueExact()`, jo 3rd decimal pe exception deta hai). `double` kabhi nahi: 0.1 + 0.2 ≠ 0.3, aur split mein sum ≠ total ho jaata hai.
:::

::: card
@q ₹1000 ko teen logon mein equal split kaise karoge?
@a 100000 paise / 3 = 33333, remainder 1. Pehle `remainder` participants (list order mein) ko ek paisa zyada: 333.34, 333.33, 333.33. Sum exactly 1000.00. Rule deterministic hona chahiye taaki same input pe same shares aayein.
:::

::: card
@q Percent split mein rounding kaise handle karte ho?
@a Percent ko basis points mein lo (33.33% = 3333), sum 10000 check. Har share `amount × bp / 10000` floor karo, phir jitne paise bache wo largest remainder (fractional part) wale participants ko ek-ek, tie pe list order. Har share pe `Math.round` se sum ek paisa idhar-udhar ho sakta hai.
:::

::: card
@q Split types ke liye kaunsa pattern aur contract?
@a Strategy: `SplitStrategy` with `participants()` aur `shares(amount)`. `EqualSplit`, `ExactSplit`, `PercentSplit` apna validation aur rounding khud karte hain. Contract: returned shares ka sum exactly `amount`, warna exception. Naya type (shares 2:1:1) = nayi class, service untouched.
:::

::: card
@q Net balance aur pairwise "who owes whom" mein kya farak hai?
@a Net balance per user: group se kitna milna/dena hai, sum hamesha 0; ye source of truth. Pairwise ledger dikhata hai kaun kisko kitna de, har pair mein netted (ek direction). Simplify ON ho toh pairwise ledger net balances se min-transfer plan se rebuild hota hai, taaki dono views consistent rahein.
:::

::: card
@q Simplify debts ka algorithm kya hai?
@a Net balances se creditors aur debtors ke do max-heaps. Har step: sabse bada creditor aur sabse bada debtor, `min` amount transfer, bacha hua wapas heap mein. Har step mein ek insaan zero hota hai, toh at most n − 1 transfers, O(n log n). Ye exact minimum ki guarantee nahi deta; wo NP-hard hai (chhote n ke liye bitmask DP).
:::

::: card
@q Pairwise ledger mein netting kaise hoti hai?
@a Naya debt `A owes B x` aane pe pehle dekho `B owes A` kitna hai. `min(reverse, x)` cancel karo, aur bacha hua A → B mein jodo. Zero entries hata do. Isse har pair mein ek hi direction rehti hai aur "pays 0.00" kabhi nahi dikhta. Settle up bhi isi se: payment = ulta debt.
:::

::: card
@q Concurrent expense additions mein balances consistent kaise rakhe?
@a `Group` aggregate root hai aur uska ek `ReentrantLock`. `record(expense)` lock ke andar expense list, net balances aur ledger sab update karta hai, toh expense all-or-nothing dikhta hai. Readers bhi wahi lock leke copy dete hain (no torn reads). Alag groups ke alag locks, toh parallel. Validation lock ke bahar.
:::

::: card
@q `ConcurrentHashMap.merge` se balances update karna kaafi kyun nahi?
@a `merge` ek key pe atomic hai, par ek expense kai users ke balances aur ledger ki kai entries badalta hai. Invariant "sum = 0" multi-key hai; reader beech mein adha expense dekh sakta hai, aur ledger netting do keys pe read-modify-write hai. Lock ka scope invariant jitna: poora group.
:::

::: card
@q Concurrency test kaise likha jo deterministic ho?
@a 8 threads ek fixed set of 2000 expenses daalte hain. Order har run alag, par addition commutative hai, toh final balances fixed. Check: count 2000, sum 0, aur stored expenses ka single-threaded replay exactly live balances ke barabar. Sirf ye aggregates print hote hain, threads ke andar se kuch nahi.
:::

::: card
@q Expense delete kaise implement karoge?
@a Hard delete nahi: ek reversal entry jo original ke ulte effects lagaye (payer −amount, participants +share), aur original pe deleted flag. Expenses append-only rehte hain, audit trail bachta hai, ledger netting se apne aap theek hota hai. Edit = reversal + naya expense, dono ek hi group lock ke andar.
:::

::: quiz
@q ₹999.99 ko 4 logon mein `EqualSplit` (remainder pehle participants ko) se baanta. Shares?
@options
- 250.00, 250.00, 250.00, 250.00
- 250.00, 250.00, 250.00, 249.99
- 249.99, 249.99, 249.99, 250.02
- 249.9975 sabko
@answer 2
@explain 99999 paise / 4 = 24999, remainder 3. Pehle teen ko 25000, chauthe ko 24999. Sum exactly 99999.
:::

::: quiz
@q ₹50 ko 33.33% / 33.33% / 33.34% mein baantna hai (floor + largest remainder, tie pe list order). Shares?
@options
- 16.66, 16.66, 16.67 (ek paisa gayab)
- 16.67, 16.66, 16.67
- 16.67, 16.67, 16.66
- 16.665, 16.665, 16.67
@answer 2
@explain Raw paise: 1666.5, 1666.5, 1667.0. Floor: 1666, 1666, 1667 = 4999. Ek paisa bacha; remainders 0.5, 0.5, 0: tie mein pehla (ravi) jeeta. Sum 5000.
:::

::: quiz
@q Net balances: A −500, B −300, C +600, D +200. Heaps wala greedy simplify kitne transfers dega?
@options
- 2
- 3
- 4
- 6
@answer 2
@explain Pehla step: sabse bada creditor C (600), sabse bada debtor A (500), A pays C 500; C ke bache 100. Agla: sabse bada creditor D (200), sabse bada debtor B (300), B pays D 200; B ke bache 100. Phir B pays C 100. Total 3 transfers = n − 1. Yahan ye optimal bhi hai (koi do logon ka zero-sum group nahi bana).
:::

::: quiz
@q Greedy simplify ke baare mein kaunsa statement sahi hai?
@options
- Ye hamesha absolute minimum transactions deta hai
- Ye at most n − 1 transactions deta hai; absolute minimum nikalna NP-hard hai
- Ye O(n²) se tez nahi ho sakta
- Ye sirf tab kaam karta hai jab sab balances barabar hon
@answer 2
@explain Har step ek insaan ko zero karta hai, isliye n − 1 bound. Minimum ke liye zero-sum subsets dhoondhne padte hain, jo subset-sum jaisa hard problem hai.
:::

::: quiz
@q `Money.paise("10.005")` humare code mein kya karta hai?
@options
- 1000 return karta hai (truncate)
- 1001 return karta hai (round)
- `SplitwiseException("invalid amount")`, kyunki `longValueExact` fractional part pe exception deta hai
- 1000.5 return karta hai
@answer 3
@explain `movePointRight(2)` se 1000.5 bana, jo integer nahi hai, toh `longValueExact` `ArithmeticException` deta hai, jise humne domain error mein badla. Input boundary pe hi galat data rok diya.
:::

::: quiz
@q Expense add karte waqt balances `ConcurrentHashMap<String, Long>` mein `merge` se update ho rahe hain, koi lock nahi. Kya galat ho sakta hai?
@options
- Kuch nahi, `merge` atomic hai
- Har key atomic hai, par ek expense kai keys badalta hai; reader adha expense dekh sakta hai (sum ≠ 0) aur ledger netting race kar sakti hai. Group-level lock chahiye
- `ConcurrentHashMap` mein `Long` values allowed nahi
- Deadlock pakka hai
@answer 2
@explain Atomicity ka scope invariant ke scope jitna hona chahiye. "Sum = 0" aur pairwise netting multi-key hain, toh poora expense ek lock ke andar.
:::

::: quiz
@q Asha ko kabir ko 250 dena hai. Ab ek naya expense: kabir ko asha ko 16.67 dena hai. Pairwise ledger (netting ke saath) kya dikhayega?
@options
- "asha pays kabir 250.00" aur "kabir pays asha 16.67"
- "asha pays kabir 233.33"
- "kabir pays asha 233.33"
- "asha pays kabir 266.67"
@answer 2
@explain `addDebt(kabir, asha, 16.67)` pehle ulti direction (asha → kabir 250) mein se 16.67 cancel karta hai. Ek pair mein ek hi direction bachti hai: asha pays kabir 233.33.
:::
