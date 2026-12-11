# Machine coding: ATM

ATM machine-coding round ka favourite isliye hai kyunki ek chhote se problem mein teen alag skills ek saath test ho jaate hain. Pehla, **State pattern**: card daale bina PIN, PIN ke bina withdraw, ye sab "galat waqt pe galat button" wale cases hain. Doosra, **Chain of Responsibility**: 3700 rupaye ko 2000/500/200/100 ke notes mein todna. Teesra, **concurrency jahan paisa hai**: joint account ke do card do alag ATMs pe ek saath use hon toh balance negative nahi jaana chahiye.

Is chapter mein poora round shuru se end tak karenge, [lld-04](#/topic/lld-04) ke process pe: requirements, entities, patterns, ek runnable Java file, concurrency, aur review mein aane wale extensions. State aur Chain ka theory [lld-09](#/topic/lld-09) aur [lld-10](#/topic/lld-10) mein hai; CAS ka [mt-05](#/topic/mt-05) mein. Yahan focus hai unhe ek real problem pe sahi jagah lagana.

## Problem statement

Interviewer kuch aisa deta hai:

> Ek ATM ka software design aur implement karo. ATM ek bank se connected hai. Customer card daalta hai, PIN daalta hai, aur phir balance dekh sakta hai, paise nikaal sakta hai ya jama kar sakta hai. ATM ke andar ek cash cassette hai jisme 2000, 500, 200 aur 100 ke notes hain. Code in-memory ho, `main` se demo chale. 90 minute.

### Must-haves

1. **Card + PIN authentication.** Galat PIN pe retry, aur 3 galat attempts ke baad card block. Blocked card dobara kaam na kare, sahi PIN ke saath bhi.
2. **ATM states.** Idle → card inserted → authenticated → (eject) → idle. Galat state mein operation (jaise bina card ke withdraw) clearly reject ho.
3. **Withdraw** with cash dispensing by denominations: amount 100 ka multiple ho, per-transaction limit ho, aur ATM bataye kaunse notes nikle. Agar available notes se exact amount nahi banta, toh reject, aur kuch bhi deduct na ho.
4. **Balance inquiry** aur **deposit** (notes ke saath).
5. **Bank service** ek interface ke peeche: ATM khud balance store nahi karta.
6. **Transaction log**: har withdraw/deposit/balance ka record, success aur failure dono.
7. **Concurrency**: same account do ATMs se ek saath use ho (joint account, do cards) toh kabhi overdraw na ho. Cassette ka update atomic ho: aadha plan deduct aur aadha nahi, aisa kabhi nahi.

### Good-to-haves

- Cassette khaali ho toh ATM khud **out of service** ho jaaye.
- Daily withdrawal limit per card.
- Mini statement (last N transactions).
- PIN change.
- Admin operations: cash refill, service mode.

Input format fixed nahi hai: method calls se demo chalega (`atm.insertCard(...)`, `atm.enterPin(...)`, `atm.withdraw(3700)`).

## Clarifying questions

Code kholne se pehle ye sawaal poocho aur jawab likh lo:

- **Bank ATM ke andar hai ya bahar?** Bahar. ATM ek client hai jo `BankService` se baat karta hai. Hum in-memory bank banayenge, par ATM sirf interface jaanta hai. Real duniya mein ye network call hai (ISO 8583 messages, switch, core banking), jo scope se bahar hai.
- **Ek ATM pe ek waqt mein kitne customers?** Ek. Physical machine hai. Isliye ATM object pe ek lock kaafi hai. Concurrency ka asli sawaal **account** pe hai, jo kai ATMs share karte hain.
- **PIN attempts kahan count honge, ATM pe ya bank pe?** Bank pe, card ke against. Warna customer ATM badal ke phir se 3 attempts le lega. Ye important design decision hai, interviewer isko pakadta hai.
- **3 galat attempts ke baad kya?** Card blocked, ATM card retain karta hai (session khatam). Sahi PIN se bhi unblock nahi hota; unblock bank branch/app ka kaam (out of scope).
- **Correct PIN pe counter reset?** Haan. 2 galat, phir sahi = counter 0.
- **Amount ke rules?** 100 ka multiple, minimum 100, per-transaction limit 20,000 (configurable).
- **Notes kaunse?** 2000, 500, 200, 100. Customer note choose nahi karta; ATM decide karta hai. Default: bade notes pehle, par agar greedy se exact amount na bane toh doosra combination try karo.
- **Withdraw ka order kya ho: pehle bank debit ya pehle cash reserve?** Pehle cash reserve (ATM ke andar, sasta aur local), phir bank debit. Debit fail ho toh notes wapas cassette mein. Isse "paisa kat gaya par note nahi nikle" wala case kam hota hai. (Hardware jam ka case extension mein.)
- **Deposit ke notes dobara dispense honge?** Nahi. Ye recycler ATM nahi hai; deposit alag bin mein jaata hai. Isse cassette ka hisaab simple rehta hai.
- **Money ka type?** `long` rupees, kyunki sab amounts 100 ke multiple hain. Paise wale system mein `long` paise ya `BigDecimal`, `double` kabhi nahi.
- **Ek session mein kai transactions?** Haan, eject tak. (Kai banks har transaction ke baad card nikaal dete hain; ye ek line ka change hai.)

```text
ASSUMPTIONS
1. Single JVM, in-memory bank; the ATM talks to it only through BankService.
2. PIN attempts are counted per card on the bank side; 3 wrong attempts block the card.
3. Withdraw: multiple of 100, 100..20000 per transaction; notes 2000/500/200/100.
4. Withdraw order: reserve notes in the cassette, then debit the account; on debit failure the notes go back.
5. Deposited notes go to a deposit bin and are never dispensed again.
6. One customer per ATM at a time; many ATMs may hit the same account concurrently.
OUT OF SCOPE: real network protocol, card chip/EMV, receipts, hardware faults (discussed as an extension).
```

## Entities and relationships

Noun/verb exercise se ye list nikalti hai:

| Class | Bucket | Zimmedari |
|---|---|---|
| `Card` | Value object (record) | Card number + holder; jo chip ATM ko batata hai |
| `PinCheck` | Value object (record) | PIN verify ka result: `OK` / `WRONG` / `BLOCKED` + attempts left |
| `Transaction` | Value object (record) | Log ki ek immutable entry |
| `TxnType`, `TxnStatus`, `PinStatus` | Enums | Closed sets |
| `Account` | Entity | Balance; debit/credit ke rules (CAS) |
| `CardRecord` | Entity | Bank-side card: PIN, failed attempts, blocked flag |
| `BankService` / `InMemoryBank` | Interface + adapter | ATM ka bank se rishta; accounts aur cards store |
| `CashCassette` | Entity | Notes ki ginti; reserve aur put-back atomically |
| `NoteHandler` | Chain link | Ek denomination; apna hissa le ke baaki next ko |
| `AtmState` + 4 states | State pattern | Har state mein kaunsa operation allowed |
| `Atm` | Context | Current state, session (card, account), cassette, bank, log |
| `TransactionLog` | Shared store | Sab ATMs ke transactions, ids `AtomicLong` se |
| `AtmException` + 4 subclasses | Exceptions | Domain errors with context |

Relationships ki teen baatein dhyan do. **`Atm` bank ko own nahi karta**, sirf jaanta hai (association): bank ek hai, ATMs kai. **`Atm` cassette ko own karta hai** (composition): har ATM ki apni cassette. **`TransactionLog` sab ATMs share karte hain**: bank-side log hai.

```mermaid
classDiagram
    class AtmState
    <<interface>> AtmState
    class BankService
    <<interface>> BankService
    Atm --> AtmState : current
    AtmState <|.. IdleState
    AtmState <|.. CardInsertedState
    AtmState <|.. AuthenticatedState
    AtmState <|.. OutOfServiceState
    Atm --> BankService
    Atm *-- CashCassette
    Atm --> TransactionLog
    CashCassette --> NoteHandler : chain head
    NoteHandler --> NoteHandler : next
    BankService <|.. InMemoryBank
    InMemoryBank o-- Account
    InMemoryBank o-- CardRecord
```

## Design decisions and patterns

### State pattern: ATM ki halat

ATM ka har operation current halat pe depend karta hai. `withdraw` Idle mein galat hai, CardInserted mein galat hai, Authenticated mein sahi hai. Agar `Atm` ke har method mein `if (state == ...)` likha toh 6 methods × 4 states = 24 branches ka jungle banega, aur naya state (jaise `MAINTENANCE`) add karna matlab har method kholna. State pattern ([lld-09](#/topic/lld-09)) mein har state ek class hai, aur `Atm` bas `state.withdraw(this, amount)` call karta hai.

```mermaid
stateDiagram-v2
    [*] --> Idle
    Idle --> CardInserted : insertCard
    CardInserted --> CardInserted : wrong PIN
    CardInserted --> Authenticated : correct PIN
    CardInserted --> Idle : eject or blocked
    Authenticated --> Authenticated : transactions
    Authenticated --> Idle : eject
    Authenticated --> OutOfService : eject and cassette empty
    OutOfService --> [*]
```

Teen chhote faisle:

- **Default methods jo reject karte hain.** `AtmState` interface mein har operation ka `default` implementation `InvalidOperationException` phenkta hai. Har state sirf wahi override karta hai jo usme allowed hai. `OutOfServiceState` kuch bhi override nahi karta, toh wo ek line ki class hai. Ye "not allowed" ko ek jagah rakhta hai.
- **States stateless hain, singleton instances.** Session ka data (card, accountId) `Atm` (context) mein hai, state objects mein nahi. Isliye ek `IdleState.INSTANCE` sab ATMs share kar sakte hain. Agar state apna data rakhta (jaise "is state mein kitne attempts hue"), toh har transition pe naya object banana padta.
- **Transition kaun karta hai?** State khud (`atm.moveTo(...)`). Alternative: context ek transition table rakhe. Chhote machine ke liye state-driven transitions padhne mein aasaan hain; bas `moveTo` package-private rakho taaki bahar ka code state na badal sake.

### Chain of Responsibility: notes ka hisaab

Har denomination ek `NoteHandler` hai: 2000 → 500 → 200 → 100. Har handler apne notes jitne use kar sakta hai leta hai, aur bacha amount next ko deta hai ([lld-10](#/topic/lld-10)). Naya note (jaise 50) = ek naya handler chain mein, baaki code same.

Textbook wala chain **greedy** hota hai: "jitne bade notes ho sake utne lo, aage bhejo". Limited notes ke saath greedy galat jawab deta hai. Example: cassette mein ek 500 aur teen 200 hain, 600 chahiye. Greedy 500 leta hai, 100 bachta hai, 200 se nahi banta, 100 ke notes hain hi nahi: fail. Jabki 3 × 200 = 600 seedha ban jaata. Isliye hamara handler **backtrack** karta hai: pehle max notes try karo, aage ki chain fail ho toh ek note kam lo, phir try karo. Bade notes pehle ki preference bhi bachi rehti hai, aur jab tak koi combination possible hai, mil jaata hai. Sirf 4 denominations hain aur per-transaction limit 20,000 hai, toh search space chhota hai.

::: interview
"Ye toh DP / coin change hai, chain kyun?" Achha sawaal. Fixed 4 notes ke liye chain + backtracking simple aur readable hai, aur har denomination ek alag object hai (alag cassette slot, alag sensor). Agar denominations bahut ho jaayein ya "minimum notes" ka strict goal ho, toh `DispenseStrategy` interface ke peeche bounded coin-change DP laga do. Chain ka faayda structure mein hai, algorithm baad mein badla ja sakta hai.
:::

### Bank ek interface ke peeche

`BankService` interface ka matlab: ATM ko nahi pata bank in-memory hai, REST pe hai ya ISO 8583 switch pe. Demo mein `InMemoryBank`, production mein ek adapter jo network call kare ([lld-07](#/topic/lld-07) ka Adapter). Ye Dependency Inversion ([lld-02](#/topic/lld-02)) ka seedha example hai: high-level `Atm` ek abstraction pe depend karta hai.

Interface ke methods bhi soch ke chune: `verifyPin`, `accountOf`, `balance`, `debit`, `credit`. **Koi `setBalance` nahi.** Agar bank `getBalance` + `setBalance` deta, toh ATM read-modify-write karta aur race ATM ke code mein aa jaati. `debit(amount)` ek **intent** wala method hai: check aur update dono bank ke andar, atomically.

### Kahan kaunsa rule

| Rule | Class | Kyun wahan |
|---|---|---|
| Balance negative na ho | `Account.debit` | Balance usi ke paas hai; CAS loop yahin |
| 3 attempts, phir block | `CardRecord.verify` | Card ka data bank-side, har ATM ke liye same |
| Amount 100 ka multiple, limit | `AuthenticatedState.withdraw` | ATM policy hai, bank ki nahi |
| Exact notes bane ya kuch na ho | `CashCassette.take` | Notes ki ginti uske paas; plan + deduct ek lock mein |
| Kaunsa operation kab allowed | State classes | Har halat ka behaviour apni class mein |

### Jo patterns jaan-boojh ke nahi lagaye

- **Singleton for Atm/Bank**: nahi. `main` mein wiring hai, aur demo mein do ATMs ek bank share karte hain. Singleton tests aur multiple ATMs dono ko mushkil karta ([lld-05](#/topic/lld-05)).
- **Command pattern for transactions**: tempting hai (`WithdrawCommand`, `DepositCommand`), aur undo/retry queue chahiye ho toh sahi bhi. 90 minute mein state ke methods kaafi hain; extension mein bataya hai kab lena.
- **Observer for SMS alerts**: good-to-have. `TransactionLog.record` ke baad listeners ko call karna ek chhota add-on hai.

## Java code

Poora solution ek file mein, taaki `java Main.java` se chal jaaye. Round mein isko [lld-04](#/topic/lld-04) wale package layout mein todna (`model/`, `bank/`, `cash/`, `state/`, `service/`).

```java run
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;

// ========== exceptions ==========
class AtmException extends RuntimeException {
    AtmException(String message) { super(message); }
}

class InvalidOperationException extends AtmException {
    InvalidOperationException(String op, String state) { super(op + " is not allowed in state " + state); }
}

class CardBlockedException extends AtmException {
    CardBlockedException(String card) { super("card " + card + " is blocked"); }
}

class InsufficientFundsException extends AtmException {
    InsufficientFundsException(String account, long balance, long asked) {
        super("insufficient funds in " + account + " (balance " + balance + ", asked " + asked + ")");
    }
}

class CashUnavailableException extends AtmException {
    CashUnavailableException(long amount) { super("ATM cannot dispense " + amount + " with the notes it has"); }
}

// ========== model ==========
enum TxnType { BALANCE, WITHDRAW, DEPOSIT }
enum TxnStatus { SUCCESS, FAILED }
enum PinStatus { OK, WRONG, BLOCKED }

record Card(String number, String holder) {}                       // what the card chip tells the ATM
record PinCheck(PinStatus status, int attemptsLeft) {}
record Transaction(long id, String atmId, String accountId, TxnType type, long amount, TxnStatus status, String detail) {}

final class Account {                                               // entity: balance changes only by CAS
    private final String id;
    private final AtomicLong balance;

    Account(String id, long opening) {
        if (opening < 0) throw new IllegalArgumentException("opening balance must be >= 0");
        this.id = id;
        this.balance = new AtomicLong(opening);
    }

    long balance() { return balance.get(); }

    // Check and write in one atomic step: two ATMs can never both pass the check on the same rupees.
    long debit(long amount) {
        while (true) {
            long current = balance.get();
            if (current < amount) throw new InsufficientFundsException(id, current, amount);
            if (balance.compareAndSet(current, current - amount)) return current - amount;
        }
    }

    long credit(long amount) { return balance.addAndGet(amount); }
}

final class CardRecord {                                            // bank-side view of a card
    private final String accountId;
    private final String pin;                                       // real banks keep only an HSM-protected PIN block
    private final int maxAttempts;
    private int failed;                                             // guarded by this
    private boolean blocked;                                        // guarded by this

    CardRecord(String accountId, String pin, int maxAttempts) {
        this.accountId = accountId;
        this.pin = pin;
        this.maxAttempts = maxAttempts;
    }

    synchronized PinCheck verify(String attempt) {
        if (blocked) return new PinCheck(PinStatus.BLOCKED, 0);
        if (pin.equals(attempt)) {
            failed = 0;                                             // a correct PIN resets the counter
            return new PinCheck(PinStatus.OK, maxAttempts);
        }
        failed++;
        if (failed >= maxAttempts) {
            blocked = true;
            return new PinCheck(PinStatus.BLOCKED, 0);
        }
        return new PinCheck(PinStatus.WRONG, maxAttempts - failed);
    }

    String accountId() { return accountId; }
}

// ========== bank service (the ATM only talks to this interface) ==========
interface BankService {
    PinCheck verifyPin(String cardNumber, String pin);
    String accountOf(String cardNumber);
    long balance(String accountId);
    long debit(String accountId, long amount);
    long credit(String accountId, long amount);
}

final class InMemoryBank implements BankService {
    private final Map<String, Account> accounts = new ConcurrentHashMap<>();
    private final Map<String, CardRecord> cards = new ConcurrentHashMap<>();

    void openAccount(String accountId, long opening) {
        if (accounts.putIfAbsent(accountId, new Account(accountId, opening)) != null)
            throw new IllegalArgumentException("account exists: " + accountId);
    }

    void issueCard(String cardNumber, String accountId, String pin) {
        account(accountId);
        cards.put(cardNumber, new CardRecord(accountId, pin, 3));
    }

    @Override public PinCheck verifyPin(String cardNumber, String pin) { return card(cardNumber).verify(pin); }
    @Override public String accountOf(String cardNumber) { return card(cardNumber).accountId(); }
    @Override public long balance(String accountId) { return account(accountId).balance(); }
    @Override public long debit(String accountId, long amount) { return account(accountId).debit(amount); }
    @Override public long credit(String accountId, long amount) { return account(accountId).credit(amount); }

    private Account account(String id) {
        Account a = accounts.get(id);
        if (a == null) throw new AtmException("unknown account " + id);
        return a;
    }

    private CardRecord card(String number) {
        CardRecord c = cards.get(number);
        if (c == null) throw new AtmException("unknown card " + number);
        return c;
    }
}

// ========== cash dispensing: Chain of Responsibility ==========
final class NoteHandler {
    private final int note;
    private NoteHandler next;

    NoteHandler(int note) { this.note = note; }

    NoteHandler then(NoteHandler next) { this.next = next; return next; }

    // Try the most notes of this value first; if the rest of the chain cannot finish, try one note fewer.
    boolean plan(long remaining, Map<Integer, Integer> available, Map<Integer, Integer> plan) {
        int max = (int) Math.min(remaining / note, available.getOrDefault(note, 0));
        for (int use = max; use >= 0; use--) {
            long left = remaining - (long) use * note;
            boolean done = left == 0 || (next != null && next.plan(left, available, plan));
            if (done) {
                if (use > 0) plan.put(note, use);
                return true;
            }
        }
        return false;
    }
}

final class CashCassette {
    private final Map<Integer, Integer> notes = new TreeMap<>(Comparator.reverseOrder());  // guarded by this
    private final NoteHandler chain;

    CashCassette() {
        chain = new NoteHandler(2000);
        chain.then(new NoteHandler(500)).then(new NoteHandler(200)).then(new NoteHandler(100));
    }

    synchronized void load(int note, int count) {
        if (!List.of(2000, 500, 200, 100).contains(note)) throw new IllegalArgumentException("bad note " + note);
        notes.merge(note, count, Integer::sum);
    }

    // Plan and deduct under one lock: either the full amount is reserved or nothing changes.
    synchronized Map<Integer, Integer> take(long amount) {
        Map<Integer, Integer> plan = new TreeMap<>(Comparator.reverseOrder());
        if (!chain.plan(amount, notes, plan)) throw new CashUnavailableException(amount);
        plan.forEach((note, count) -> notes.merge(note, -count, Integer::sum));
        return plan;
    }

    synchronized void putBack(Map<Integer, Integer> taken) { taken.forEach((n, c) -> notes.merge(n, c, Integer::sum)); }

    synchronized long total() {
        long sum = 0;
        for (var e : notes.entrySet()) sum += (long) e.getKey() * e.getValue();
        return sum;
    }
}

// ========== transaction log (shared by all ATMs) ==========
final class TransactionLog {
    private final AtomicLong seq = new AtomicLong();
    private final Queue<Transaction> entries = new ConcurrentLinkedQueue<>();

    void record(String atmId, String accountId, TxnType type, long amount, TxnStatus status, String detail) {
        entries.add(new Transaction(seq.incrementAndGet(), atmId, accountId, type, amount, status, detail));
    }

    List<Transaction> forAccount(String accountId) {
        return entries.stream().filter(t -> t.accountId().equals(accountId))
                .sorted(Comparator.comparingLong(Transaction::id)).toList();
    }

    long count(String accountId, TxnType type, TxnStatus status) {
        return entries.stream()
                .filter(t -> t.accountId().equals(accountId) && t.type() == type && t.status() == status).count();
    }
}

// ========== ATM states (State pattern) ==========
interface AtmState {
    String name();
    default void insertCard(Atm atm, Card card) { throw new InvalidOperationException("insert card", name()); }
    default PinCheck enterPin(Atm atm, String pin) { throw new InvalidOperationException("enter PIN", name()); }
    default long balance(Atm atm) { throw new InvalidOperationException("balance", name()); }
    default Map<Integer, Integer> withdraw(Atm atm, long amount) { throw new InvalidOperationException("withdraw", name()); }
    default long deposit(Atm atm, Map<Integer, Integer> notes) { throw new InvalidOperationException("deposit", name()); }
    default void ejectCard(Atm atm) { throw new InvalidOperationException("eject card", name()); }
}

final class IdleState implements AtmState {
    static final IdleState INSTANCE = new IdleState();
    public String name() { return "IDLE"; }

    public void insertCard(Atm atm, Card card) {
        atm.startSession(card);
        atm.moveTo(CardInsertedState.INSTANCE);
    }
}

final class CardInsertedState implements AtmState {
    static final CardInsertedState INSTANCE = new CardInsertedState();
    public String name() { return "CARD_INSERTED"; }

    public PinCheck enterPin(Atm atm, String pin) {
        PinCheck check = atm.bank().verifyPin(atm.card().number(), pin);
        switch (check.status()) {
            case OK -> {
                atm.authenticate(atm.bank().accountOf(atm.card().number()));
                atm.moveTo(AuthenticatedState.INSTANCE);
            }
            case BLOCKED -> atm.endSession();                       // card is retained, session over
            case WRONG -> { }                                        // stay here, let the user retry
        }
        return check;
    }

    public void ejectCard(Atm atm) { atm.endSession(); }
}

final class AuthenticatedState implements AtmState {
    static final AuthenticatedState INSTANCE = new AuthenticatedState();
    public String name() { return "AUTHENTICATED"; }

    public long balance(Atm atm) {
        long balance = atm.bank().balance(atm.accountId());
        atm.log(TxnType.BALANCE, 0, TxnStatus.SUCCESS, "balance " + balance);
        return balance;
    }

    public Map<Integer, Integer> withdraw(Atm atm, long amount) {
        if (amount <= 0 || amount % 100 != 0 || amount > atm.perTxnLimit())
            throw new IllegalArgumentException("amount must be a multiple of 100 between 100 and " + atm.perTxnLimit());
        Map<Integer, Integer> notes;
        try {
            notes = atm.cassette().take(amount);                    // 1. reserve notes (atomic on the cassette)
        } catch (CashUnavailableException e) {
            atm.log(TxnType.WITHDRAW, amount, TxnStatus.FAILED, e.getMessage());
            throw e;
        }
        try {
            atm.bank().debit(atm.accountId(), amount);              // 2. debit (CAS on the account)
        } catch (AtmException e) {
            atm.cassette().putBack(notes);                          // compensate step 1
            atm.log(TxnType.WITHDRAW, amount, TxnStatus.FAILED, e.getMessage());
            throw e;
        }
        atm.log(TxnType.WITHDRAW, amount, TxnStatus.SUCCESS, "notes " + notes);
        return notes;                                               // 3. hardware dispenses these notes
    }

    public long deposit(Atm atm, Map<Integer, Integer> notes) {
        long amount = 0;
        for (var e : notes.entrySet()) {
            if (!List.of(2000, 500, 200, 100).contains(e.getKey()) || e.getValue() <= 0)
                throw new IllegalArgumentException("invalid notes " + notes);
            amount += (long) e.getKey() * e.getValue();
        }
        atm.addToDepositBin(amount);                                 // deposited notes are not re-dispensed
        long balance = atm.bank().credit(atm.accountId(), amount);
        atm.log(TxnType.DEPOSIT, amount, TxnStatus.SUCCESS, "balance " + balance);
        return balance;
    }

    public void ejectCard(Atm atm) { atm.endSession(); }
}

final class OutOfServiceState implements AtmState {
    static final OutOfServiceState INSTANCE = new OutOfServiceState();
    public String name() { return "OUT_OF_SERVICE"; }
}

// ========== context: one physical ATM, one customer at a time ==========
final class Atm {
    private final String id;
    private final BankService bank;
    private final CashCassette cassette;
    private final TransactionLog txnLog;
    private final long perTxnLimit;
    private AtmState state = IdleState.INSTANCE;                    // all fields below guarded by this
    private Card card;
    private String accountId;
    private long depositBin;

    Atm(String id, BankService bank, CashCassette cassette, TransactionLog txnLog, long perTxnLimit) {
        this.id = id;
        this.bank = bank;
        this.cassette = cassette;
        this.txnLog = txnLog;
        this.perTxnLimit = perTxnLimit;
    }

    // Public API: every call is delegated to the current state.
    synchronized void insertCard(Card c) { state.insertCard(this, c); }
    synchronized PinCheck enterPin(String pin) { return state.enterPin(this, pin); }
    synchronized long balance() { return state.balance(this); }
    synchronized Map<Integer, Integer> withdraw(long amount) { return state.withdraw(this, amount); }
    synchronized long deposit(Map<Integer, Integer> notes) { return state.deposit(this, notes); }
    synchronized void ejectCard() { state.ejectCard(this); }
    synchronized String stateName() { return state.name(); }

    // Helpers used by the states (package-private, called while holding the ATM lock).
    void moveTo(AtmState next) { state = next; }
    void startSession(Card c) { card = c; }
    void authenticate(String account) { accountId = account; }
    void endSession() {
        card = null;
        accountId = null;
        state = cassette.total() == 0 ? OutOfServiceState.INSTANCE : IdleState.INSTANCE;
    }
    void log(TxnType type, long amount, TxnStatus status, String detail) {
        txnLog.record(id, accountId, type, amount, status, detail);
    }
    void addToDepositBin(long amount) { depositBin += amount; }
    Card card() { return card; }
    String accountId() { return accountId; }
    BankService bank() { return bank; }
    CashCassette cassette() { return cassette; }
    long perTxnLimit() { return perTxnLimit; }
}

// ========== driver ==========
public class Main {
    public static void main(String[] args) throws Exception {
        InMemoryBank bank = new InMemoryBank();
        bank.openAccount("ACC-ASHA", 25_000);
        bank.openAccount("ACC-RAVI", 3_000);
        bank.issueCard("4111", "ACC-ASHA", "1234");
        bank.issueCard("5222", "ACC-RAVI", "4321");
        TransactionLog log = new TransactionLog();

        CashCassette cassette = new CashCassette();
        cassette.load(2000, 5);
        cassette.load(500, 10);
        cassette.load(200, 10);
        cassette.load(100, 10);
        Atm atm = new Atm("ATM-1", bank, cassette, log, 20_000);
        System.out.println("ATM-1 cash: " + cassette.total() + ", state " + atm.stateName());

        System.out.println("-- state guard");
        attempt(() -> atm.withdraw(500));

        System.out.println("-- asha: login, balance, withdraw, deposit");
        atm.insertCard(new Card("4111", "Asha"));
        System.out.println("wrong PIN -> " + atm.enterPin("0000"));
        System.out.println("right PIN -> " + atm.enterPin("1234") + ", state " + atm.stateName());
        System.out.println("balance: " + atm.balance());
        System.out.println("withdraw 3700 -> notes " + atm.withdraw(3700));
        attempt(() -> atm.withdraw(250));
        System.out.println("deposit 2500 -> balance " + atm.deposit(Map.of(500, 4, 100, 5)));
        atm.ejectCard();
        System.out.println("ATM-1 cash: " + cassette.total() + ", state " + atm.stateName());

        System.out.println("-- ravi: insufficient funds, notes go back");
        atm.insertCard(new Card("5222", "Ravi"));
        atm.enterPin("4321");
        attempt(() -> atm.withdraw(5000));
        atm.ejectCard();
        System.out.println("ATM-1 cash: " + cassette.total());

        System.out.println("-- ravi: three wrong PINs");
        atm.insertCard(new Card("5222", "Ravi"));
        for (String pin : List.of("1111", "2222", "3333")) System.out.println("PIN " + pin + " -> " + atm.enterPin(pin));
        System.out.println("state after block: " + atm.stateName());
        atm.insertCard(new Card("5222", "Ravi"));
        System.out.println("even the right PIN -> " + atm.enterPin("4321"));

        System.out.println("-- smart chain: 600 from {500 x1, 200 x3}");
        CashCassette small = new CashCassette();
        small.load(500, 1);
        small.load(200, 3);
        System.out.println("600 -> " + small.take(600) + ", left " + small.total());
        attempt(() -> small.take(100));

        System.out.println("-- last note gone: ATM goes out of service");
        CashCassette tiny = new CashCassette();
        tiny.load(2000, 1);
        Atm atm2 = new Atm("ATM-2", bank, tiny, log, 20_000);
        atm2.insertCard(new Card("4111", "Asha"));
        atm2.enterPin("1234");
        atm2.withdraw(2000);
        atm2.ejectCard();
        System.out.println("ATM-2 state: " + atm2.stateName());
        attempt(() -> atm2.insertCard(new Card("4111", "Asha")));

        System.out.println("-- log for ACC-ASHA");
        for (Transaction t : log.forAccount("ACC-ASHA"))
            System.out.println(t.id() + " " + t.atmId() + " " + t.type() + " " + t.amount() + " " + t.status());

        System.out.println("-- concurrency: joint account, 10 ATMs, 3000 each, balance 20000");
        bank.openAccount("ACC-JOINT", 20_000);
        bank.issueCard("6001", "ACC-JOINT", "1111");
        bank.issueCard("6002", "ACC-JOINT", "2222");
        List<CashCassette> cassettes = new ArrayList<>();
        List<Atm> atms = new ArrayList<>();
        for (int i = 1; i <= 10; i++) {
            CashCassette c = new CashCassette();
            c.load(2000, 2);
            c.load(500, 4);
            cassettes.add(c);
            atms.add(new Atm("ATM-C" + i, bank, c, log, 20_000));
        }
        AtomicInteger ok = new AtomicInteger(), rejected = new AtomicInteger();
        CountDownLatch start = new CountDownLatch(1);
        try (ExecutorService pool = Executors.newFixedThreadPool(10)) {
            for (int i = 0; i < 10; i++) {
                Atm a = atms.get(i);
                boolean first = i % 2 == 0;
                pool.submit(() -> {
                    a.insertCard(new Card(first ? "6001" : "6002", first ? "Meera" : "Karan"));
                    a.enterPin(first ? "1111" : "2222");
                    start.await();                                  // all ten press "withdraw" together
                    try {
                        a.withdraw(3000);
                        ok.incrementAndGet();
                    } catch (InsufficientFundsException e) {
                        rejected.incrementAndGet();
                    } finally {
                        a.ejectCard();
                    }
                    return null;
                });
            }
            start.countDown();
        }
        long cashLeft = cassettes.stream().mapToLong(CashCassette::total).sum();
        System.out.println("withdrawals ok: " + ok.get() + ", rejected: " + rejected.get());
        System.out.println("final balance: " + bank.balance("ACC-JOINT"));
        System.out.println("cash left in 10 ATMs: " + cashLeft + " (loaded 60000)");
        System.out.println("log: " + log.count("ACC-JOINT", TxnType.WITHDRAW, TxnStatus.SUCCESS) + " success, "
                + log.count("ACC-JOINT", TxnType.WITHDRAW, TxnStatus.FAILED) + " failed");
    }

    private static void attempt(Runnable action) {
        try {
            action.run();
            System.out.println("ok");
        } catch (AtmException | IllegalArgumentException e) {
            System.out.println("rejected: " + e.getMessage());
        }
    }
}
```

```output
ATM-1 cash: 18000, state IDLE
-- state guard
rejected: withdraw is not allowed in state IDLE
-- asha: login, balance, withdraw, deposit
wrong PIN -> PinCheck[status=WRONG, attemptsLeft=2]
right PIN -> PinCheck[status=OK, attemptsLeft=3], state AUTHENTICATED
balance: 25000
withdraw 3700 -> notes {2000=1, 500=3, 200=1}
rejected: amount must be a multiple of 100 between 100 and 20000
deposit 2500 -> balance 23800
ATM-1 cash: 14300, state IDLE
-- ravi: insufficient funds, notes go back
rejected: insufficient funds in ACC-RAVI (balance 3000, asked 5000)
ATM-1 cash: 14300
-- ravi: three wrong PINs
PIN 1111 -> PinCheck[status=WRONG, attemptsLeft=2]
PIN 2222 -> PinCheck[status=WRONG, attemptsLeft=1]
PIN 3333 -> PinCheck[status=BLOCKED, attemptsLeft=0]
state after block: IDLE
even the right PIN -> PinCheck[status=BLOCKED, attemptsLeft=0]
-- smart chain: 600 from {500 x1, 200 x3}
600 -> {200=3}, left 500
rejected: ATM cannot dispense 100 with the notes it has
-- last note gone: ATM goes out of service
ATM-2 state: OUT_OF_SERVICE
rejected: insert card is not allowed in state OUT_OF_SERVICE
-- log for ACC-ASHA
1 ATM-1 BALANCE 0 SUCCESS
2 ATM-1 WITHDRAW 3700 SUCCESS
3 ATM-1 DEPOSIT 2500 SUCCESS
5 ATM-2 WITHDRAW 2000 SUCCESS
-- concurrency: joint account, 10 ATMs, 3000 each, balance 20000
withdrawals ok: 6, rejected: 4
final balance: 2000
cash left in 10 ATMs: 42000 (loaded 60000)
log: 6 success, 4 failed
```

## Walkthrough

### Ek withdrawal ka safar

Asha ka `atm.withdraw(3700)` follow karte hain:

1. `Atm.withdraw` `synchronized` hai: is ATM pe ek waqt mein ek hi operation. Wo bas `state.withdraw(this, 3700)` call karta hai.
2. State `AuthenticatedState` hai (PIN sahi tha), toh asli logic chalta hai. Idle hota toh interface ka `default` method `InvalidOperationException` phenkta: demo ki pehli line "withdraw is not allowed in state IDLE" yahi hai.
3. **Validation**: 3700 positive hai, 100 ka multiple hai, 20,000 se kam hai. 250 yahin reject hua.
4. **Cash reserve**: `cassette.take(3700)` cassette ke lock mein chain chalata hai. 2000 handler: 3700/2000 = 1 note. Bacha 1700 → 500 handler: 3 notes (1500), bacha 200 → 200 handler: 1 note, done. Plan `{2000=1, 500=3, 200=1}` aur usi lock mein counts ghatte hain. Cassette 18,000 se 14,300.
5. **Bank debit**: `bank.debit("ACC-ASHA", 3700)` → `Account.debit` ka CAS loop. Balance 25,000 → 21,300.
6. **Log**: `SUCCESS` entry. Plan caller ko return, jo hardware ko "ye notes do" bolega.

Ravi ke case mein step 5 fail hua (balance 3000, maange 5000). `InsufficientFundsException` pakad ke notes `putBack` hue aur `FAILED` log hua. Demo mein cassette total 14,300 hi raha: koi note "gayab" nahi hua.

### PIN aur blocking

`CardInsertedState.enterPin` bank se `verifyPin` karta hai. `CardRecord.verify` `synchronized` hai kyunki do ATMs pe same card ke attempts aa sakte hain (cloned card ya joint account ke shared card ka case) aur `failed++` read-modify-write hai. Teesra galat PIN `BLOCKED` deta hai, state `endSession()` karke `IDLE` pe jaata hai (card retain). Agli baar sahi PIN bhi `BLOCKED` milta hai, kyunki flag bank pe hai, ATM pe nahi.

`PinCheck` record return karna exception phenkne se behtar laga: galat PIN koi "exceptional" cheez nahi, normal flow hai, aur caller ko attempts left dikhane hain. Blocked bhi ek normal result hai. Exceptions un cheezon ke liye bache jo operation ko fail karti hain (insufficient funds, no cash).

### Classes kyun hain

- **`Atm`** context hai: data (state, card, accountId, cassette) aur public API. Isme business rule nahi, sirf delegation aur helpers. Helpers (`moveTo`, `startSession`, `log`) package-private hain: states unhe call karte hain, bahar ka code nahi.
- **`AtmState` + 4 classes**: har halat ka behaviour. Naya state = nayi class.
- **`CashCassette`**: notes ki ginti aur "plan + deduct" ka atomic step. `putBack` compensation ke liye.
- **`NoteHandler`**: chain ki ek kadi. Cassette chain ko banata hai, toh order (2000 → 100) ek jagah fixed hai.
- **`InMemoryBank`, `Account`, `CardRecord`**: bank side. Asli app mein ye ek alag service hoti.
- **`TransactionLog`**: append-only, `ConcurrentLinkedQueue` + `AtomicLong` ids. Read pe id se sort, toh output deterministic.

### `endSession` aur out of service

Eject pe `endSession()` session saaf karta hai aur dekhta hai cassette khaali hai ya nahi. ATM-2 mein sirf ek 2000 ka note tha; withdraw ke baad total 0, toh eject pe state `OUT_OF_SERVICE`. Agla customer card daalta hai toh reject. Ye decision eject pe hai, withdraw ke beech nahi, kyunki customer ka session beech mein todna bura UX hai.

## Concurrency

Is problem mein shared mutable state teen jagah hai. Har ek ka race aur fix:

### 1. Account balance: overdraw race

Joint account `ACC-JOINT` mein 20,000 hain, aur 10 ATMs pe 10 log ek saath 3000 nikaal rahe hain. Naive code:

```java nocheck
if (account.balance >= amount) {        // check
    account.balance -= amount;          // act: someone else may have passed the check too
}
```

Do threads dono 3000 dekh lete hain, dono deduct karte hain, balance negative. Classic check-then-act ([lld-04](#/topic/lld-04)).

**Hamara fix: CAS loop** ([mt-05](#/topic/mt-05)). `Account.debit` current value padhta hai, check karta hai, phir `compareAndSet(current, current - amount)`. Agar beech mein kisi aur ne balance badla, CAS fail hoti hai aur loop nayi value pe dobara check karta hai. Lock nahi, aur check + write ek atomic step ban jaate hain. Demo ka result har run mein same: **6 ok, 4 rejected, final balance 2000**. 20,000 / 3000 = 6 poore withdrawals, 7th ke liye 2000 bache.

Alternatives:

| Approach | Kab theek | Trade-off |
|---|---|---|
| `AtomicLong` CAS loop (hamara) | Ek field ka invariant (balance >= 0) | Lock-free; par do fields ek saath (balance + daily limit) atomic nahi |
| `synchronized` / `ReentrantLock` per account | Kai fields ek saath (balance, daily withdrawn, hold amount) | Simple; ek account pe contention hai toh threads wait karte hain |
| Lock striping (`locks[accountId.hashCode() % 64]`) | Bahut saare accounts, har ek pe lock object nahi chahiye | Alag accounts kabhi kabhi same stripe share karte hain |
| DB: `UPDATE account SET balance = balance - ? WHERE id = ? AND balance >= ?` | Multiple bank servers | Rows affected = 0 matlab reject; source of truth DB |

Last row hi production ka jawab hai. ATM network mein kai servers hote hain, JVM lock wahan kaam nahi karta. Conditional update ya `version` column (optimistic locking) se same guarantee DB deta hai.

::: tip
Daily withdrawal limit add karte hi CAS ka ek field kaafi nahi rehta: "balance >= amount **aur** aaj ka total + amount <= limit" do values pe invariant hai. Tab `Account` mein `ReentrantLock` (ya `synchronized`) pe shift karo, ya dono values ek immutable record mein rakh ke `AtomicReference<AccountState>` pe CAS karo.
:::

### 2. Cash cassette: plan aur deduct

Cassette mein race ye hai: plan banaya (`{2000=1, 500=3}`), aur deduct karne se pehle kisi aur ne wahi notes le liye. Ya aadhe denominations deduct hue aur exception aa gaya. Fix: `take()` `synchronized` hai, aur **plan + deduct ek hi lock mein**. Plan fail ho toh kuch bhi deduct nahi hota (chain sirf `plan` map bharti hai, asli `notes` map ko nahi chhooti). `putBack` bhi usi lock pe.

"Ek ATM pe ek customer hai, toh cassette pe race kaise?" Do jawab: (a) admin refill (`load`) customer session ke saath parallel chal sakta hai, (b) design ko kal recycler ATM ya shared vault pe le jaana ho toh guarantee already hai. Cassette ka lock bahut chhota hai (sirf ginti), toh ye sasta hai.

### 3. Compensation order: reserve, debit, put back

Withdraw do resources chhoota hai: cassette aur account. Ek global lock dono pe lagana galat hai (sab ATMs ek line mein khade ho jaate). Isliye hum ek chhota **saga** chalate hain ([hld-16](#/topic/hld-16) mein detail):

1. Cassette se notes reserve (local, sasta, fail hona common).
2. Account debit (remote, fail ho sakta hai).
3. Step 2 fail ho toh step 1 ka compensation: `putBack`.

Order kyun ye? Agar pehle debit karte aur phir cassette fail hota, toh customer ka paisa kat jaata aur bank ko refund (`credit`) bhejna padta, jo ek aur network call hai jo khud fail ho sakti hai. Local aur zyada fail hone wala kaam pehle karo, remote commit baad mein. Concurrency demo mein 4 failed withdrawals ke notes wapas aaye: 10 ATMs mein 60,000 load the, 18,000 nikle, **42,000 bache**. Hisaab exact.

### 4. ATM ka apna lock aur `TransactionLog`

`Atm` ke public methods `synchronized` hain: ek physical ATM pe do operations ek saath nahi hone chahiye (koi bug ya double-click pe do `withdraw`). Ye lock per-ATM hai, toh alag ATMs ek doosre ko block nahi karte. Bank call is lock ke andar hoti hai, jo yahan theek hai kyunki is ATM ka koi aur user hai hi nahi.

`TransactionLog` sab ATMs share karte hain: `ConcurrentLinkedQueue` (lock-free append) aur `AtomicLong` ids. `count++` wala static counter duplicate ids deta ([lld-04](#/topic/lld-04)).

### Demo mein race kaise "dikhai" deti hai

Concurrency scenario `CountDownLatch` se sab 10 threads ko ek saath chhodta hai ([mt-10](#/topic/mt-10)): sab pehle card daal ke PIN dalte hain, phir latch khulte hi sab `withdraw(3000)`. Threads ke andar kuch print nahi hota; sirf `AtomicInteger` counters. `try (ExecutorService ...)` block ke end pe `close()` sab tasks ka wait karta hai, phir aggregates print hote hain. Isliye output har run mein same hai, chahe threads ka order kuch bhi ho.

## Extensions the interviewer will ask for

### 1. "Daily withdrawal limit per card, 40,000"

Bank-side rule hai (card badla toh limit nahi badalni chahiye). `CardRecord` (ya `Account`) mein `withdrawnToday` aur `day` field; `BankService.debit` ko card number bhi chahiye. Ab invariant do fields pe hai, toh CAS ki jagah lock:

```java
import java.time.LocalDate;

class DailyLimitedAccount {
    private final long dailyLimit;
    private long balance;                 // guarded by this
    private long withdrawnToday;          // guarded by this
    private LocalDate day;                // guarded by this

    DailyLimitedAccount(long balance, long dailyLimit, LocalDate today) {
        this.balance = balance;
        this.dailyLimit = dailyLimit;
        this.day = today;
    }

    // "today" comes from an injected clock so tests can cross midnight
    synchronized long debit(long amount, LocalDate today) {
        if (!today.equals(day)) {         // a new day resets the counter
            day = today;
            withdrawnToday = 0;
        }
        if (withdrawnToday + amount > dailyLimit) throw new IllegalStateException("daily limit reached");
        if (balance < amount) throw new IllegalStateException("insufficient funds");
        balance -= amount;
        withdrawnToday += amount;
        return balance;
    }
}
```

Badlav: `Account` (ya naya wrapper), `BankService.debit` ka signature, aur ek `Clock` injection. `Atm` aur states untouched.

### 2. "Cash dispense ke beech hardware jam ho gaya"

Ye real ATM ka sabse dukhi case hai: account debit ho gaya par notes nahi nikle. Design: ek `CashDispenser` hardware interface (`dispense(plan)` jo fail ho sakta hai). Withdraw flow mein debit ke baad dispense; fail ho toh **reversal**: `bank.credit(account, amount)` ek special `REVERSAL` transaction type ke saath, aur log mein dono entries. Reversal bhi fail ho sakti hai (network gaya), isliye real systems ise ek persistent queue mein daal ke retry karte hain jab tak bank ack na kare, aur reversal ko idempotent rakhte hain (same txn id do baar aaye toh ek hi credit, [hld-17](#/topic/hld-17)). Interviewer ko ye "at-least-once + idempotent" wala jawab chahiye.

### 3. "Naya denomination 50 add karo" ya "2000 ka note band karo"

`CashCassette` ke constructor mein chain banti hai. 50 add karna = ek `new NoteHandler(50)` chain ke end mein, aur valid notes ki list update (abhi do jagah hai, ek `Set<Integer> SUPPORTED` constant mein le aao). 2000 band = chain se handler hatao. Behtar: chain ko config se banao:

```java
import java.util.*;

class ChainBuilder {
    static final class Handler {
        final int note;
        Handler next;
        Handler(int note) { this.note = note; }
    }

    // Build the chain from whatever notes this ATM model supports, largest first
    static Handler build(Collection<Integer> notes) {
        List<Integer> sorted = new ArrayList<>(notes);
        sorted.sort(Comparator.reverseOrder());
        Handler head = null, tail = null;
        for (int n : sorted) {
            Handler h = new Handler(n);
            if (head == null) head = h; else tail.next = h;
            tail = h;
        }
        return head;
    }
}
```

### 4. "Har transaction ke baad SMS bhejo"

Observer ([lld-09](#/topic/lld-09)): `TransactionListener` interface, `TransactionLog` mein listeners ki `CopyOnWriteArrayList`. `record()` ke baad listeners ko call karo, aur dhyan rakho ki **ATM ke lock ke bahar** ya async executor pe, warna SMS gateway slow ho toh ATM atka rahega. Badlav: `TransactionLog` mein do methods, ek nayi `SmsNotifier` class.

### 5. "Multiple ATMs, multiple bank servers: ab kya?"

JVM locks aur `AtomicLong` sirf ek process mein kaam karte hain. Account balance DB mein jaata hai aur debit conditional update se hota hai (`WHERE balance >= ?`), ya `version` column se optimistic locking. PIN attempts bhi DB mein (`UPDATE card SET failed = failed + 1 ...`). ATM aur bank ke beech har request pe ek unique `txnId` jaata hai taaki retry pe double debit na ho. `BankService` interface ke peeche ye sab badalta hai, `Atm` aur states nahi.

### 6. "Transaction undo / retry queue chahiye"

Tab Command pattern ([lld-10](#/topic/lld-10)) ka sahi waqt hai: `WithdrawCommand`, `DepositCommand` objects jo `execute()` aur `compensate()` jaante hain, ek queue mein jaa sakte hain, log ho sakte hain aur retry ho sakte hain. Aaj ke code mein `AuthenticatedState.withdraw` ka "reserve → debit → putBack" hi ek command ka `execute` + `compensate` ban jaayega.

## Common mistakes

- **State ko `String` ya booleans mein rakhna.** `boolean cardInserted, pinVerified` aur har method mein `if`. Teen booleans ke 8 combinations, jinme se kai invalid ("pin verified par card nahi"). Enum ya State classes lo.
- **PIN attempts ATM pe count karna.** Customer ATM badal ke unlimited attempts le leta hai. Counter bank-side, card ke against.
- **`getBalance()` + `setBalance()` wala bank API.** Race ATM ke code mein aa jaati hai, aur do ATMs overdraw kar dete hain. Intent wale methods do: `debit(amount)` jo khud check kare.
- **Pehle debit, phir check ki notes hain ya nahi.** Cassette fail ho toh paisa kat gaya, ab refund ka extra network call. Local reserve pehle, remote debit baad mein.
- **Greedy chain jo limited notes pe fail ho.** 600 = 3 × 200 possible tha, greedy ne 500 le ke fail kiya. Backtrack karo ya DP strategy.
- **Plan aur deduct alag locks/steps mein.** Aadha deduct hua aur exception aaya, cassette ki ginti galat. Ek lock mein "pehle poora plan, phir poora deduct".
- **`double` for money.** 0.1 + 0.2 wali problem. `long` (rupees/paise) ya `BigDecimal`.
- **Global `static synchronized` withdraw.** Correct, par poore desh ke ATMs ek line mein. Lock account pe (ya CAS), ATM pe sirf ATM ka.
- **Failed transactions log na karna.** Disputes mein "customer ne 5000 try kiya tha, insufficient funds" ka record chahiye hota hai. Failure bhi log karo.
- **Service/state mein `System.out`.** Printing sirf `main` mein. States values return karte hain.

## Quick recap

- ATM = **State pattern** (Idle, CardInserted, Authenticated, OutOfService) + **Chain of Responsibility** (2000 → 500 → 200 → 100) + **bank behind an interface**.
- State interface ke `default` methods "not allowed" phenkte hain; har state sirf allowed operations override karta hai. States stateless singletons, session data `Atm` mein.
- PIN attempts **bank-side per card**, sahi PIN pe reset, 3 galat pe block; blocked card sahi PIN se bhi nahi chalta.
- Chain greedy na ho: backtracking se limited notes pe bhi exact combination milta hai (600 = 3 × 200).
- Withdraw order: **cassette reserve (atomic) → bank debit (CAS) → fail ho toh putBack**. Ye ek chhota saga hai.
- Overdraw race: `Account.debit` ka CAS loop; do fields ka invariant (daily limit) aaye toh lock ya `AtomicReference` record.
- Concurrency demo: 10 ATMs, joint account 20,000, har ek 3000 → hamesha 6 ok, 4 rejected, balance 2000, cassettes mein 42,000.
- Production mein JVM locks ki jagah DB conditional update + idempotent txn ids; `BankService` ke peeche badlav, ATM untouched.

::: card
@q ATM machine coding mein State pattern kyun, `if-else` kyun nahi?
@a ATM ka har operation current halat pe depend karta hai: withdraw Idle mein galat, Authenticated mein sahi. `if-else` se har method mein har state ka branch banta hai, aur naya state (Maintenance) add karna matlab har method kholna. State pattern mein har halat ek class, `Atm` bas `state.withdraw(this, amt)` call karta hai. Interface ke default methods "not allowed" phenkte hain, toh har state sirf allowed cheezein override karta hai.
:::

::: card
@q ATM ke state objects stateless kyun rakhe, aur iska faayda kya hai?
@a Session ka data (card, accountId) context yaani `Atm` mein hai, state objects mein nahi. Isliye `IdleState.INSTANCE` jaise ek instance sab ATMs share kar sakte hain, aur transition pe naya object nahi banana padta. Agar state apna mutable data rakhe toh wo per-ATM hona chahiye, warna do ATMs ka data mix ho jaayega.
:::

::: card
@q PIN ke galat attempts kahan count karoge, ATM pe ya bank pe?
@a Bank pe, card ke against. ATM pe count kiya toh customer ATM badal ke phir se 3 attempts le lega. Counter `synchronized` (ya DB update) ho kyunki same card ke attempts do jagah se aa sakte hain. Sahi PIN pe reset, 3 galat pe block, aur blocked card sahi PIN se bhi nahi chalta.
:::

::: card
@q Cash dispensing mein Chain of Responsibility kaise lagta hai?
@a Har denomination ek handler: 2000 → 500 → 200 → 100. Har handler jitne notes le sakta hai leta hai aur bacha amount next ko deta hai. Naya note (50) = ek naya handler, baaki code same. Cassette chain banata hai, toh order ek jagah fixed hai.
:::

::: card
@q Greedy note dispensing kab fail hota hai, aur fix kya hai?
@a Jab notes limited hon. Cassette mein ek 500 aur teen 200, 600 chahiye: greedy 500 leta hai, 100 bachta hai jo ban nahi sakta, fail. Jabki 3 × 200 se ban jaata. Fix: handler backtrack kare (max notes try, aage fail ho toh ek kam), ya `DispenseStrategy` ke peeche bounded coin-change DP.
:::

::: card
@q Withdraw mein pehle cash reserve karoge ya pehle bank debit? Kyun?
@a Pehle cassette se notes reserve (local, sasta, fail hona common), phir bank debit. Debit fail ho toh notes `putBack`. Ulta karte toh cassette fail hone pe paisa kat chuka hota aur refund ka extra network call lagta, jo khud fail ho sakta hai. Ye ek chhota saga hai: local step pehle, remote commit baad mein, aur har step ka compensation.
:::

::: card
@q Joint account pe do ATMs ek saath withdraw karein toh overdraw kaise rokoge?
@a `Account.debit` mein check aur write ek atomic step: `AtomicLong` pe CAS loop (current padho, check karo, `compareAndSet(current, current - amt)`, fail ho toh retry). Ya per-account lock. Bank API mein `setBalance` hona hi nahi chahiye, sirf `debit(amount)`. Multiple servers pe DB conditional update: `UPDATE ... SET balance = balance - ? WHERE id = ? AND balance >= ?`.
:::

::: card
@q CAS loop kab kaafi nahi hai aur lock lena padta hai?
@a Jab invariant ek se zyada fields pe ho, jaise "balance >= amount aur aaj ka total + amount <= daily limit". `AtomicLong` sirf ek value atomic karta hai. Tab per-account `ReentrantLock`/`synchronized`, ya dono values ek immutable record mein rakh ke `AtomicReference` pe CAS.
:::

::: card
@q Cash cassette ka update atomic kaise rakha?
@a `take(amount)` `synchronized` hai aur usme pehle poora plan banta hai (chain sirf ek alag plan map bharti hai), plan na bane toh exception aur kuch deduct nahi hota. Plan bane toh usi lock mein saare denominations deduct. `putBack` bhi usi lock pe. Isse "aadha deduct, aadha nahi" kabhi nahi hota.
:::

::: card
@q Debit ho gaya par hardware ne notes nahi diye. Design kaise handle karega?
@a `CashDispenser` interface fail ho toh `REVERSAL` transaction: bank ko credit with same txn id. Reversal ek persistent queue mein jaata hai aur ack tak retry hota hai, aur bank side idempotent hai (same txn id ka double credit nahi). Log mein debit aur reversal dono entries, disputes ke liye.
:::

::: card
@q `BankService` interface ka design karte waqt kya dhyan rakha?
@a ATM sirf interface jaane (Dependency Inversion): demo mein `InMemoryBank`, prod mein network adapter. Methods intent wale: `verifyPin`, `debit`, `credit`, `balance`. Koi `setBalance` nahi, kyunki read-modify-write ATM ke andar aa jaata aur race wahan hoti. Check aur update bank ke andar atomic.
:::

::: card
@q ATM ka concurrency demo deterministic kaise banaya?
@a `CountDownLatch` se 10 threads ek saath `withdraw(3000)` karte hain, threads ke andar print nahi, sirf `AtomicInteger` counters. Executor `close()` pe sab tasks ka wait, phir aggregates print: 6 ok, 4 rejected, balance 2000, cassettes mein 42,000. Kaun jeeta ye order pe depend karta hai, par ginti hamesha same.
:::

::: quiz
@q ATM ke `AtmState` interface ke default methods `InvalidOperationException` phenkte hain. Isse kya faayda hai?
@options
- Har state ko saare methods override karne padte hain, toh koi bhool nahi hoti
- Har state sirf apne allowed operations override karta hai; "not allowed" ka behaviour ek jagah hai
- Exceptions se ATM fast chalta hai
- Isse states ko `Atm` ka reference nahi chahiye
@answer 2
@explain Default methods reject karte hain, toh `OutOfServiceState` ek line ki class ban jaati hai aur `AuthenticatedState` sirf balance/withdraw/deposit/eject override karta hai. Naya operation add karne pe default reject milta hai, sirf jahan allowed ho wahan override.
:::

::: quiz
@q Cassette mein 2000 × 0, 500 × 1, 200 × 3, 100 × 0 hain. Customer 600 maangta hai. Pure greedy chain kya karegi, aur backtracking chain?
@options
- Dono 500 + 100 denge
- Greedy fail karegi; backtracking 3 × 200 degi
- Greedy 3 × 200 degi; backtracking fail karegi
- Dono fail karengi
@answer 2
@explain Greedy 500 leta hai, 100 bachta hai jo 200 se nahi banta aur 100 ke notes nahi hain. Backtracking 500 ka handler 0 notes try karta hai aur 200 handler 3 notes se 600 bana leta hai.
:::

::: quiz
@q Do ATMs pe joint account ke do cards se ek saath withdraw. Balance 5000, dono 3000 maangte hain. `Account.debit` CAS loop use karta hai. Kya hoga?
@options
- Dono successful, balance -1000
- Ek successful (balance 2000), doosra `InsufficientFundsException`
- Dono fail, kyunki CAS conflict hua
- Deadlock
@answer 2
@explain Dono 5000 padhte hain, par `compareAndSet(5000, 2000)` sirf ek ka pass hota hai. Haara hua thread loop mein nayi value 2000 padhta hai, check fail hota hai, exception. CAS loop retry karta hai, deadlock ka sawaal nahi kyunki koi lock nahi.
:::

::: quiz
@q Withdraw flow mein bank debit fail hua (insufficient funds). Cassette ke saath kya hona chahiye?
@options
- Kuch nahi, notes already nikal chuke
- Reserved notes `putBack` se cassette mein wapas, aur FAILED transaction log
- ATM out of service ho jaaye
- Bank ko credit request bhejo
@answer 2
@explain Notes sirf reserve hue the, hardware ne diye nahi. Compensation step unhe wapas cassette ki ginti mein jodta hai. Failure log mein jaata hai taaki disputes mein record rahe. Bank credit tab chahiye jab debit ho chuka ho aur dispense fail ho.
:::

::: quiz
@q PIN attempts counter kahan hona chahiye?
@options
- `Atm` object mein, current session ke saath
- `CardInsertedState` ke andar ek field
- Bank-side `CardRecord` mein, card ke against
- `Card` record mein
@answer 3
@explain ATM ya state mein count kiya toh ATM badal ke attempts reset ho jaate hain, aur stateless shared state object mein field sab ATMs ka mix kar degi. `Card` record immutable value hai. Bank-side counter har ATM ke liye same truth hai.
:::

::: quiz
@q Interviewer daily limit (40,000 per day) add karwata hai. `Account` abhi `AtomicLong balance` pe CAS karta hai. Sabse sahi badlav?
@options
- Ek aur `AtomicLong withdrawnToday` add karo aur dono pe alag CAS
- Balance aur aaj ka total ek saath guard karo: per-account lock, ya dono ek immutable record mein `AtomicReference` pe CAS
- Limit ATM pe check karo
- `static synchronized` debit
@answer 2
@explain Invariant ab do values pe hai. Do alag CAS ke beech doosra thread ghus sakta hai (balance kata, limit check fail, ab rollback?). Ek lock ya ek atomic reference dono ko ek saath badalta hai. ATM pe check karne se doosre ATM se limit bypass hogi.
:::

::: quiz
@q ATM software ko 50 bank servers pe scale karna hai. Overdraw rokne ka kaunsa approach kaam karega?
@options
- `Account` ka `synchronized` debit, har server pe
- `AtomicLong` CAS, har server pe
- DB conditional update `... WHERE id = ? AND balance >= ?` (ya version column) aur har request pe unique txn id
- Har ATM pe ek global lock
@answer 3
@explain JVM locks aur atomics ek process tak limited hain; 50 servers ke apne-apne copies honge. Source of truth DB hai, aur conditional update ya optimistic locking wahan atomic check deta hai. Unique txn id retries pe double debit rokta hai.
:::
