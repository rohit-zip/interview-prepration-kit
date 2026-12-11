# Machine coding: Digital Wallet

Digital wallet sunne mein sabse aasaan problem lagta hai: ek `balance` field, `add` aur `subtract`, ho gaya. Interviewer isi bharose ka intezaar karta hai. Asli grading paanch jagah hoti hai:

1. **Paisa**: `double` dikha toh baat wahin khatam. `BigDecimal` liya toh bhi `10.005` jaise input ka kya karoge, aur `2.0` vs `2.00` ka `equals`?
2. **Ledger**: sirf `balance` badalne se "ye 250 kahan se aaye?" ka jawab nahi milta. Har movement ek immutable entry honi chahiye, aur ek transfer = ek debit + ek credit jo hamesha net zero ho (double-entry).
3. **Do locks**: P2P transfer do wallets ko ek saath badalta hai. A → B aur B → A ek saath chale aur dono ne apna-apna pehla lock le liya, toh deadlock.
4. **Retries**: mobile app ka network toota, app ne same request dobara bheji. Paisa do baar nahi katna chahiye. Idempotency key.
5. **Bahar ki duniya**: bank se paisa laana (top-up) ya bhejna (withdraw) slow aur fail-prone hai. Ye call lock ke andar nahi hona chahiye, aur fail ho toh compensation chahiye.

Ye chapter [lld-04](#/topic/lld-04) ke 90-minute process se poora solution banata hai. `Clock`, `BigDecimal`, enums aur custom exceptions ki basics [mc-02](#/topic/mc-02) mein hain; yahan unhe seedha use karenge.

## Problem statement

> Ek digital wallet ka in-memory backend banao. Users ka wallet hota hai. User bank/UPI/card se wallet mein paisa daal sakta hai (top-up), wallet se bank mein nikaal sakta hai (withdraw), aur kisi doosre user ke wallet mein bhej sakta hai (P2P transfer). User apna balance aur transaction history (statement) dekh sake. Paisa kabhi gayab ya duplicate nahi hona chahiye.

### Must-haves

1. **Wallet open**: owner + KYC level. Unique id (`W-1`).
2. **Top-up**: ek payment source (fake bank gateway) se paisa wallet mein.
3. **Withdraw**: wallet se bank account mein.
4. **P2P transfer**: ek wallet se doosre mein.
5. **Balance** aur **statement**: time order mein entries, date range aur transaction type ke filter ke saath.
6. **Ledger**: har money movement ek immutable entry. Double-entry: har transaction ka ek DEBIT aur ek CREDIT, same amount, net zero.
7. **Rules**:
   - Balance kabhi negative nahi.
   - Amount > 0, max 2 decimal places (`10.005` reject, round nahi).
   - Self-transfer reject.
   - KYC level ke hisaab se limits: wallet cap, per-transaction limit, daily debit limit. Limits config mein, code mein hardcoded `if` nahi.
8. **Idempotency**: top-up, transfer, withdraw par client ki idempotency key. Same key se retry = pehla result, dobara paisa nahi.
9. **Concurrency**: kai threads ek saath transfers karein toh koi paisa na bane na mite, aur deadlock na ho.

### Good-to-haves

- **Cashback offers** as a Strategy (jaise pehle top-up pe 10%, max 100).
- **Reversal** of a transfer (ops ya dispute ke baad).
- **Freeze** a wallet (fraud investigation).
- KYC upgrade, notifications, merchant payments, reconciliation (Extensions mein).

### Interface

```text
open(owner, kycLevel)                                   -> walletId
topUp(walletId, source, amount, idempotencyKey)         -> TopUpResult(topUp, cashback?)
transfer(fromId, toId, amount, idempotencyKey)          -> Transaction
withdraw(walletId, bankAccount, amount, idempotencyKey) -> Transaction
balance(walletId)                                       -> BigDecimal
statement(walletId, fromDate, toDate, types)            -> List<LedgerEntry>
reverse(transactionId)                                  -> Transaction
freeze(walletId) / unfreeze(walletId)
```

## Clarifying questions

| Question | Our assumption |
|---|---|
| Money ka type? | `BigDecimal`, scale hamesha 2 (INR). Input ka scale 2 se zyada (non-zero digit ke saath) ho toh **reject**, chupke se round nahi. Compare `compareTo` se. |
| Ek currency ya multi? | Sirf INR. Multi-currency extension hai. |
| KYC levels aur limits? | Do levels: `MIN_KYC` aur `FULL_KYC`. Example values (config, real regulation nahi): MIN_KYC cap 10,000, per-txn 5,000, daily debit 5,000, bank withdrawal nahi. FULL_KYC cap 1,00,000, per-txn 50,000, daily debit 50,000, withdrawal allowed. |
| Daily limit kis cheez pe? | Wallet se **bahar** jaane wale paise pe (transfer out + withdraw), wallet ke timezone (IST) ke calendar day pe. Midnight pe reset. Top-up pe per-txn limit aur cap lagte hain. |
| Wallet cap kab check? | Har credit pe jo user ki taraf se aaye (top-up, incoming transfer, cashback). Reversal (ops action) cap check nahi karta: wo user ka hi paisa wapas hai. |
| Idempotency key ka scope? | Per wallet (initiator ka wallet + key). Same key, **alag** request (amount ya receiver alag) = error, silently pehla result nahi. Rejected request yaad nahi rakhte, taaki client cause theek karke same key se retry kar sake. |
| Bank call fail ho toh? | Top-up: charge fail = kuch post nahi hota. Withdraw: wallet se paisa pehle katta hai; payout fail hua toh ek compensating REVERSAL entry se wapas. |
| Cashback ka rounding? | `RoundingMode.DOWN`: promise se ek paisa bhi zyada nahi dena. Cashback wallet cap ke andar hi (headroom tak). |
| Reversal kisi bhi transaction ka? | Sirf P2P transfer ka, ek baar. Receiver ke paas paisa hona chahiye (warna reject; real system mein recovery process). |
| Freeze ka matlab? | Frozen wallet se user-initiated debit aur credit dono band. Ops ki reversal chal sakti hai. |
| Statement ka order? | Time ke hisaab se, same time pe entry sequence se. Filter: date range (inclusive) + types (khaali = sab). |
| Persistence? | In-memory. DB version Extensions mein. |

::: warn
Wallet mein `double` ka ek bhi istemaal interview ka turning point hai: `0.1 + 0.2 = 0.30000000000000004`. Hazaar transfers ke baad total system money ek paisa idhar-udhar, aur "money conserved" wala check kabhi pass nahi hoga. `BigDecimal` (ya `long` paise) aur ek hi jagah validation.
:::

## Entities and relationships

| Class | Bucket | Zimmedari |
|---|---|---|
| `Wallet` | Entity (aggregate) | id, owner, KYC, status, balance, apni ledger entries, aaj ka debit usage, **apna lock** |
| `Transaction` | Value object (record) | id, type, from, to, amount, time, related txn. Immutable |
| `LedgerEntry` | Value object (record) | Ek wallet ki ek line: DEBIT/CREDIT, amount, balance after |
| `KycLevel`, `KycLimits` | Enum + config record | Har level ki limits data mein |
| `TxnType`, `Side`, `Status`, `Kind` | Enums | TOP_UP / CASHBACK / TRANSFER / WITHDRAWAL / REVERSAL; DEBIT / CREDIT; ACTIVE / FROZEN; USER / SYSTEM |
| `CashbackOffer` + `FirstTopUpCashback` | Strategy | "Is top-up pe kitna cashback?" |
| `BankGateway` + `FakeBank` | Interface + fake | Charge, refund, payout: bahar ki duniya |
| `IdempotencyStore` | Infra | key → (fingerprint, result future) |
| `WalletService` | Service | Validation, limits, locks in order, posting, compensation |
| `WalletException` + 7 subtypes | Exceptions | Domain errors with context |

```mermaid
classDiagram
    class WalletService
    class Wallet
    class Transaction
    class LedgerEntry
    class KycLimits
    class IdempotencyStore
    class CashbackOffer
    <<interface>> CashbackOffer
    class BankGateway
    <<interface>> BankGateway
    WalletService "1" *-- "2..*" Wallet : users + SYS accounts
    WalletService --> IdempotencyStore
    WalletService --> CashbackOffer
    WalletService --> BankGateway
    WalletService ..> KycLimits : per KycLevel
    WalletService ..> Transaction : posts
    Wallet "1" *-- "0..*" LedgerEntry
    LedgerEntry --> Transaction : txnId
    CashbackOffer <|.. FirstTopUpCashback
    BankGateway <|.. FakeBank
```

`Wallet` aggregate root hai: balance, entries aur daily usage ek saath badalte hain aur ek hi lock unhe guard karta hai. Do system accounts bhi `Wallet` hi hain (`Kind.SYSTEM`): `SYS-BANK` (bahar ki duniya se aaya/gaya paisa) aur `SYS-CASHBACK` (promotion ka budget). Ye negative ja sakte hain; user wallets nahi.

## Design decisions and patterns

### 1. Double-entry ledger: balance ek cache hai, entries sach

Har money movement ek `Transaction` hai jo **ek** account ko debit aur **ek** ko credit karta hai, same amount se. Top-up bhi: `SYS-BANK` debit, user wallet credit. Withdraw ulta. Cashback: `SYS-CASHBACK` debit. Is wajah se do invariants hamesha sach:

- Har transaction ki entries ka net = 0.
- **Saare accounts (system milake) ke balances ka sum = 0.** User wallets mein jitna paisa hai, utna hi `SYS-BANK` + `SYS-CASHBACK` mein minus mein.

Balance badalne ki **sirf ek jagah** hai: `post(type, from, to, amount)`. Wo ek DEBIT aur ek CREDIT entry likhta hai. Koi method seedha `balance = balance.add(x)` nahi karta, toh double-entry "by construction" hai, discipline se nahi.

`Wallet.balance` entries ka running sum hai, har entry `balanceAfter` bhi rakhti hai (bank statement jaisa). Balance ko har read pe entries se dobara jodna bhi sahi hai, par O(n); cached balance + entries ek hi lock ke andar update hote hain, toh drift nahi hota. Galti sudhaarni ho toh entry edit/delete **kabhi nahi**: naya opposite transaction (`REVERSAL`). Audit trail poora bachta hai.

::: interview
"Balance column kaafi nahi hai?" Jawab: "Balance column batata hai *kitna*, ledger batata hai *kyun*. Dispute, reconciliation aur audit ke liye har movement ki immutable entry chahiye. Double-entry ka fayda ye hai ki ek simple check (sum = 0) poore system ki sehat batata hai."
:::

### 2. Money: BigDecimal, scale 2, ek jagah validation

`validAmount(BigDecimal)` boundary pe: null, `<= 0`, aur `stripTrailingZeros().scale() > 2` reject (`10.50` aur `10.500` theek, `10.005` nahi), phir `setScale(2, UNNECESSARY)`. `UNNECESSARY` ka matlab: rounding ki zaroorat padi toh exception, yaani chupke se kabhi round nahi hoga. Andar har amount scale 2 pe, isliye output bhi `1000.00` jaisa consistent. Comparisons `compareTo` se (`2.0.equals(2.00)` false hota hai). Cashback jaise percentage calculations mein rounding explicit: `divide(HUNDRED, 2, RoundingMode.DOWN)`. Details [mc-02](#/topic/mc-02) ke BigDecimal section mein.

### 3. Limits config mein, KYC level enum

`Map<KycLevel, KycLimits>` constructor se aata hai. `KycLimits(walletCap, perTxn, dailyDebit, bankWithdrawal)`. Service mein `if (kyc == MIN_KYC && amount > 5000)` jaisa kuch nahi; naya level (`BASIC_KYC`) = map mein ek entry. Checks chhote private methods hain, har ek ek rule:

| Check | Kab | Exception |
|---|---|---|
| `checkActive` | Har user-initiated operation, dono wallets | `WalletFrozenException` |
| `checkPerTxn` | Top-up, transfer, withdraw (initiator) | `LimitExceededException` |
| `checkFunds` | Har debit | `InsufficientBalanceException` |
| `checkDaily` | Transfer out, withdraw | `LimitExceededException` |
| `checkCap` | Top-up aur incoming transfer | `LimitExceededException` |

Daily usage wallet ke andar `(usageDay, usedToday)` hai. `LocalDate.now(clock)` badla toh counter reset. Clock injected hai, toh "agle din limit reset" demo mein ek `clock.set(...)` se dikh jaata hai.

### 4. Idempotency: pehla call kaam kare, baaki uska result lein

`IdempotencyStore` ek `ConcurrentHashMap<walletId|key, Slot(fingerprint, CompletableFuture)>` hai:

1. `putIfAbsent` jeeta → ye thread kaam karta hai aur future complete karta hai.
2. Haara (key pehle se hai) → fingerprint match? Haan toh `future.join()`: pehla call abhi chal raha ho toh wait, ho chuka ho toh wahi `Transaction` object. Fingerprint alag (same key, alag amount) → `IdempotencyConflictException`.
3. Kaam fail hua (limit, funds) → slot hata do aur waiters ko wahi exception. Client cause theek karke same key se dobara try kar sakta hai.

Fingerprint `"TRANSFER|W-2|250.75"` jaisa string hai. Key scope per wallet hai, kyunki do alag users ka key `"k1"` same ho sakta hai. `putIfAbsent` hi race ka faisla karta hai: 8 threads same key ke saath aayein toh bhi **ek** hi transaction banta hai (demo mein check).

### 5. Cashback as Strategy

`CashbackOffer.cashbackFor(TopUpContext)` ek number lautata hai. `TopUpContext(walletId, amount, previousTopUps)` ek record hai, toh kal context mein `kycLevel` ya `merchantId` jodna ho toh interface nahi badalta. `FirstTopUpCashback(10%, cap 100)`: pehla top-up nahi toh 0, warna `amount × 10 / 100` rounded DOWN, `min(cap)`. Service usse wallet headroom (`cap − balance`) tak hi deti hai. Cashback alag transaction hai (`SYS-CASHBACK → wallet`, `relatedTo = top-up id`), top-up mein jod ke nahi: statement mein dikhe, aur budget ka hisaab alag rahe. Naya offer = nayi class ([lld-09](#/topic/lld-09)), service untouched.

### 6. Bank call lock ke bahar, failure pe compensation

Bank call slow hai (seconds) aur fail ho sakta hai. Lock ke andar kiya toh us wallet ke saare operations (aur `SYS-BANK` lock ki wajah se poore system ke top-ups) ruk jaayenge. Isliye:

- **Top-up**: lock mein fail-fast checks (active, per-txn, cap) → lock chhodo → `bank.charge` → phir lock lo, **re-check** (beech mein kuch aur credit aa gaya ho toh cap toot sakta hai) aur post. Re-check fail hua toh `bank.refund`.
- **Withdraw**: lock mein checks + **pehle debit post** (`W → SYS-BANK`) → lock chhodo → `bank.payout`. Payout fail hua toh naya `REVERSAL` (`SYS-BANK → W`) aur daily usage wapas.

Withdraw mein paisa pehle kyun katta hai? Agar pehle payout karte aur phir debit, toh beech mein user doosra transfer karke balance khaali kar sakta tha, aur bank paisa bhej chuka hota. Rule: **jo paisa bahar bhejna hai, wo pehle apne ledger mein reserve/debit karo**. Real system mein ye `PENDING` state hoti hai (Extensions).

### 7. Reversal aur freeze

`reverse(txnId)` sirf `TRANSFER` ke liye: naya `REVERSAL` transaction receiver → sender, `relatedTo` original. `reversedBy` map dobara reversal rokta hai; check aur put dono **unhi do wallets ke locks ke andar**, toh do ops agents ek saath reverse karein toh bhi ek hi jeetega. Freeze ek status hai jo wallet ke lock ke andar badalta aur padha jaata hai.

### Jo humne jaan-boojh ke nahi kiya

- **Sirf `balance` field, koi ledger nahi**: statement aur audit impossible, aur double-entry check nahi.
- **Har transaction type ki subclass** (`TopUpTxn`, `TransferTxn`): sab ek hi shape hain (from, to, amount). Ek record + `TxnType` enum kaafi.
- **Ek global `synchronized`**: correct, par saare wallets ek line mein (Concurrency section).
- **`AtomicReference<BigDecimal>` balances par CAS**: do wallets ek saath atomic nahi badalte (Concurrency section).
- **Bank call lock ke andar**: simple dikhta hai, par ek slow bank poora system rok deta hai.
- **Singleton service**: `main` mein ek instance banake inject.

## Java code

Ek file, seedha run hone wali. Round mein packages: `model/` (records, enums), `wallet/` (Wallet, service), `offer/`, `bank/`, `infra/` (idempotency). Amounts `BigDecimal` mein aate hain jaise API layer parse karke deti.

```java run
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.*;
import java.time.format.DateTimeFormatter;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;
import java.util.concurrent.locks.ReentrantLock;
import java.util.function.Supplier;
import java.util.stream.Collectors;

public class Main {

    // ========== errors: one base type, specific subtypes ==========
    static class WalletException extends RuntimeException { WalletException(String m) { super(m); } }
    static class ValidationException extends WalletException { ValidationException(String m) { super(m); } }
    static class NotFoundException extends WalletException { NotFoundException(String m) { super(m); } }
    static class InsufficientBalanceException extends WalletException { InsufficientBalanceException(String m) { super(m); } }
    static class LimitExceededException extends WalletException { LimitExceededException(String m) { super(m); } }
    static class WalletFrozenException extends WalletException { WalletFrozenException(String m) { super(m); } }
    static class IdempotencyConflictException extends WalletException { IdempotencyConflictException(String m) { super(m); } }
    static class BankDeclinedException extends WalletException { BankDeclinedException(String m) { super(m); } }

    // ========== money: BigDecimal, always scale 2, never rounded silently ==========
    static final BigDecimal ZERO = new BigDecimal("0.00");
    static final BigDecimal HUNDRED = new BigDecimal("100");

    static BigDecimal validAmount(BigDecimal v) {
        if (v == null) throw new ValidationException("amount is required");
        if (v.signum() <= 0) throw new ValidationException("amount must be > 0, got " + v.toPlainString());
        if (v.stripTrailingZeros().scale() > 2)
            throw new ValidationException("amount " + v.toPlainString() + " has more than 2 decimals");
        return v.setScale(2, RoundingMode.UNNECESSARY);
    }

    // ========== config: limits per KYC level live in data, not in if-else ==========
    enum KycLevel { MIN_KYC, FULL_KYC }

    record KycLimits(BigDecimal walletCap, BigDecimal perTxn, BigDecimal dailyDebit, boolean bankWithdrawal) {}

    enum TxnType { TOP_UP, CASHBACK, TRANSFER, WITHDRAWAL, REVERSAL }
    enum Side { DEBIT, CREDIT }
    enum Kind { USER, SYSTEM }
    enum Status { ACTIVE, FROZEN }

    // Immutable records: a transaction moves `amount` from one account to another; it is never edited.
    record Transaction(String id, TxnType type, String from, String to, BigDecimal amount, Instant at, String relatedTo) {}

    record LedgerEntry(long seq, String txnId, String walletId, TxnType type, Side side,
                       BigDecimal amount, BigDecimal balanceAfter, Instant at) {}

    record TopUpResult(Transaction topUp, Transaction cashback) {}   // cashback may be null

    // ========== cashback offers: Strategy ==========
    record TopUpContext(String walletId, BigDecimal amount, int previousTopUps) {}

    interface CashbackOffer { BigDecimal cashbackFor(TopUpContext ctx); }

    static final CashbackOffer NO_CASHBACK = ctx -> ZERO;

    // percent% of the first top-up, capped; rounds DOWN so we never pay a paisa more than promised
    record FirstTopUpCashback(BigDecimal percent, BigDecimal cap) implements CashbackOffer {
        public BigDecimal cashbackFor(TopUpContext ctx) {
            if (ctx.previousTopUps() > 0) return ZERO;
            return ctx.amount().multiply(percent).divide(HUNDRED, 2, RoundingMode.DOWN).min(cap);
        }
    }

    // ========== external bank / payment source (fake) ==========
    interface BankGateway {
        void charge(String source, BigDecimal amount);   // pull money in (top-up)
        void refund(String source, BigDecimal amount);   // give a charge back
        void payout(String account, BigDecimal amount);  // push money out (withdrawal)
    }

    static final class FakeBank implements BankGateway {
        final AtomicInteger charges = new AtomicInteger(), refunds = new AtomicInteger(), payouts = new AtomicInteger();
        public void charge(String source, BigDecimal amount) {
            if (source.startsWith("declined")) throw new BankDeclinedException("source " + source + " declined " + amount);
            charges.incrementAndGet();
        }
        public void refund(String source, BigDecimal amount) { refunds.incrementAndGet(); }
        public void payout(String account, BigDecimal amount) {
            if (account.startsWith("closed")) throw new BankDeclinedException("payout to " + account + " failed");
            payouts.incrementAndGet();
        }
    }

    // ========== wallet: balance + own ledger entries, guarded by its own lock ==========
    static final class Wallet {
        final long order;             // global lock order
        final String id, owner;
        final Kind kind;
        final KycLevel kyc;
        final ReentrantLock lock = new ReentrantLock();
        // --- guarded by lock ---
        private BigDecimal balance = ZERO;
        private Status status = Status.ACTIVE;
        private final List<LedgerEntry> entries = new ArrayList<>();
        private LocalDate usageDay;
        private BigDecimal usedToday = ZERO;
        private int topUps;

        Wallet(long order, String id, String owner, Kind kind, KycLevel kyc) {
            this.order = order; this.id = id; this.owner = owner; this.kind = kind; this.kyc = kyc;
        }

        private void requireLocked() {
            if (!lock.isHeldByCurrentThread()) throw new IllegalStateException("lock of " + id + " not held");
        }

        BigDecimal usedOn(LocalDate day) { requireLocked(); return day.equals(usageDay) ? usedToday : ZERO; }

        void addUsage(LocalDate day, BigDecimal amount) {
            requireLocked();
            if (!day.equals(usageDay)) { usageDay = day; usedToday = ZERO; }
            usedToday = usedToday.add(amount);
        }

        void apply(Transaction t, Side side, long seq) {
            requireLocked();
            BigDecimal next = side == Side.DEBIT ? balance.subtract(t.amount()) : balance.add(t.amount());
            if (kind == Kind.USER && next.signum() < 0) throw new IllegalStateException("bug: " + id + " would go negative");
            balance = next;
            entries.add(new LedgerEntry(seq, t.id(), id, t.type(), side, t.amount(), next, t.at()));
        }
    }

    // ========== idempotency: first call does the work, retries get the same result ==========
    static final class IdempotencyStore {
        private record Slot(String fingerprint, CompletableFuture<Object> result) {}
        private final ConcurrentHashMap<String, Slot> slots = new ConcurrentHashMap<>();

        @SuppressWarnings("unchecked")
        <T> T execute(String walletId, String key, String fingerprint, Supplier<T> work) {
            if (key == null || key.isBlank()) throw new ValidationException("idempotency key is required");
            String scoped = walletId + "|" + key;
            Slot mine = new Slot(fingerprint, new CompletableFuture<>());
            Slot first = slots.putIfAbsent(scoped, mine);
            if (first != null) {                                  // a retry, or a concurrent duplicate
                if (!first.fingerprint().equals(fingerprint))
                    throw new IdempotencyConflictException("key '" + key + "' of " + walletId + " was used for a different request");
                try { return (T) first.result().join(); }         // waits if the first call is still running
                catch (CompletionException e) {
                    if (e.getCause() instanceof RuntimeException re) throw re;
                    throw e;
                }
            }
            try {
                T r = work.get();
                mine.result().complete(r);
                return r;
            } catch (RuntimeException e) {                        // a rejected request is not remembered:
                slots.remove(scoped, mine);                       // the client may fix the cause and retry
                mine.result().completeExceptionally(e);
                throw e;
            }
        }
    }

    // ========== service ==========
    static final class WalletService {
        private final Clock clock;
        private final BankGateway bank;
        private final CashbackOffer offer;
        private final Map<KycLevel, KycLimits> limits;
        private final ConcurrentHashMap<String, Wallet> wallets = new ConcurrentHashMap<>();
        private final ConcurrentHashMap<String, Transaction> txns = new ConcurrentHashMap<>();
        private final ConcurrentHashMap<String, String> reversedBy = new ConcurrentHashMap<>();
        private final IdempotencyStore idem = new IdempotencyStore();
        private final AtomicLong order = new AtomicLong(), walletSeq = new AtomicLong(),
                txnSeq = new AtomicLong(), entrySeq = new AtomicLong();
        private final Wallet bankAccount, cashbackPool;   // system accounts: the other side of money in/out

        WalletService(Clock clock, BankGateway bank, CashbackOffer offer, Map<KycLevel, KycLimits> limits) {
            this.clock = clock; this.bank = bank; this.offer = offer; this.limits = new EnumMap<>(limits);
            this.bankAccount = new Wallet(order.incrementAndGet(), "SYS-BANK", "system", Kind.SYSTEM, null);
            this.cashbackPool = new Wallet(order.incrementAndGet(), "SYS-CASHBACK", "system", Kind.SYSTEM, null);
        }

        String open(String owner, KycLevel kyc) {
            if (owner == null || owner.isBlank()) throw new ValidationException("owner is required");
            Objects.requireNonNull(kyc, "kyc");
            Wallet w = new Wallet(order.incrementAndGet(), "W-" + walletSeq.incrementAndGet(), owner, Kind.USER, kyc);
            wallets.put(w.id, w);
            return w.id;
        }

        BigDecimal balance(String walletId) {
            Wallet w = wallet(walletId);
            return locked(() -> w.balance, w);
        }

        TopUpResult topUp(String walletId, String source, BigDecimal amount, String key) {
            BigDecimal amt = validAmount(amount);
            Wallet w = wallet(walletId);
            return idem.execute(w.id, key, "TOPUP|" + source + "|" + amt, () -> {
                locked(() -> { checkActive(w); checkPerTxn(w, amt); checkCap(w, amt); return null; }, w); // fail fast
                bank.charge(source, amt);                                    // slow I/O: outside every lock
                try {
                    return locked(() -> {
                        checkActive(w); checkCap(w, amt);                        // re-check: state may have moved
                        Transaction t = post(TxnType.TOP_UP, bankAccount, w, amt, null);
                        BigDecimal reward = offer.cashbackFor(new TopUpContext(w.id, amt, w.topUps))
                                .min(limitsOf(w).walletCap().subtract(w.balance));   // cashback never breaks the cap
                        Transaction cb = reward.signum() > 0 ? post(TxnType.CASHBACK, cashbackPool, w, reward, t.id()) : null;
                        w.topUps++;
                        return new TopUpResult(t, cb);
                    }, w, bankAccount, cashbackPool);
                } catch (WalletException e) {
                    bank.refund(source, amt);                                    // compensate the charge
                    throw e;
                }
            });
        }

        Transaction transfer(String fromId, String toId, BigDecimal amount, String key) {
            BigDecimal amt = validAmount(amount);
            if (Objects.equals(fromId, toId)) throw new ValidationException("cannot transfer to the same wallet " + fromId);
            Wallet from = wallet(fromId), to = wallet(toId);
            return idem.execute(from.id, key, "TRANSFER|" + to.id + "|" + amt, () -> locked(() -> {
                checkActive(from); checkActive(to);
                checkPerTxn(from, amt); checkFunds(from, amt); checkDaily(from, amt); checkCap(to, amt);
                Transaction t = post(TxnType.TRANSFER, from, to, amt, null);
                from.addUsage(today(), amt);
                return t;
            }, from, to));
        }

        Transaction withdraw(String walletId, String bankAcct, BigDecimal amount, String key) {
            BigDecimal amt = validAmount(amount);
            Wallet w = wallet(walletId);
            return idem.execute(w.id, key, "WITHDRAW|" + bankAcct + "|" + amt, () -> {
                Transaction t = locked(() -> {
                    checkActive(w);
                    if (!limitsOf(w).bankWithdrawal())
                        throw new LimitExceededException(w.kyc + " wallets cannot withdraw to a bank");
                    checkPerTxn(w, amt); checkFunds(w, amt); checkDaily(w, amt);
                    Transaction tx = post(TxnType.WITHDRAWAL, w, bankAccount, amt, null);   // money leaves first
                    w.addUsage(today(), amt);
                    return tx;
                }, w, bankAccount);
                try {
                    bank.payout(bankAcct, amt);                                  // outside the locks
                    return t;
                } catch (BankDeclinedException e) {                              // compensate with a new entry
                    Transaction back = locked(() -> {
                        Transaction r = post(TxnType.REVERSAL, bankAccount, w, amt, t.id());
                        w.addUsage(today(), amt.negate());
                        reversedBy.put(t.id(), r.id());
                        return r;
                    }, w, bankAccount);
                    throw new BankDeclinedException(e.getMessage() + "; " + amt + " returned to " + w.id + " as " + back.id());
                }
            });
        }

        // Ops action: undo a P2P transfer with a new opposite transaction (the original is never edited).
        Transaction reverse(String txnId) {
            Transaction orig = txns.get(txnId);
            if (orig == null) throw new NotFoundException("no transaction " + txnId);
            if (orig.type() != TxnType.TRANSFER)
                throw new ValidationException("only transfers can be reversed, " + txnId + " is " + orig.type());
            Wallet sender = wallet(orig.from()), receiver = wallet(orig.to());
            return locked(() -> {
                String done = reversedBy.get(txnId);
                if (done != null) throw new ValidationException(txnId + " is already reversed by " + done);
                checkFunds(receiver, orig.amount());                             // receiver may have spent it
                Transaction r = post(TxnType.REVERSAL, receiver, sender, orig.amount(), txnId);
                reversedBy.put(txnId, r.id());
                return r;
            }, sender, receiver);
        }

        void freeze(String walletId)   { Wallet w = wallet(walletId); locked(() -> w.status = Status.FROZEN, w); }
        void unfreeze(String walletId) { Wallet w = wallet(walletId); locked(() -> w.status = Status.ACTIVE, w); }

        // Statement: entries of one wallet in [from, to] (dates in the clock's zone), optional type filter.
        List<LedgerEntry> statement(String walletId, LocalDate from, LocalDate to, Set<TxnType> types) {
            if (from == null || to == null || from.isAfter(to)) throw new ValidationException("bad date range " + from + " .. " + to);
            Wallet w = wallet(walletId);
            List<LedgerEntry> copy = locked(() -> new ArrayList<>(w.entries), w);
            ZoneId zone = clock.getZone();
            return copy.stream()
                    .filter(e -> {
                        LocalDate d = e.at().atZone(zone).toLocalDate();
                        return !d.isBefore(from) && !d.isAfter(to) && (types.isEmpty() || types.contains(e.type()));
                    })
                    .sorted(Comparator.comparing(LedgerEntry::at).thenComparingLong(LedgerEntry::seq))
                    .toList();
        }

        // ---- audit helpers (used by the demo after all threads joined) ----
        List<Wallet> allAccounts() {
            List<Wallet> all = new ArrayList<>(wallets.values());
            all.add(bankAccount); all.add(cashbackPool);
            all.sort(Comparator.comparingLong(w -> w.order));
            return all;
        }

        BigDecimal sumOfAllAccounts() {
            return allAccounts().stream().map(w -> locked(() -> w.balance, w)).reduce(ZERO, BigDecimal::add);
        }

        BigDecimal systemBalance(String id) {
            Wallet w = id.equals(bankAccount.id) ? bankAccount : cashbackPool;
            return locked(() -> w.balance, w);
        }

        // Double-entry check: every transaction has exactly one DEBIT and one CREDIT of the same amount.
        boolean everyTransactionNetsToZero() {
            Map<String, List<LedgerEntry>> byTxn = new HashMap<>();
            for (Wallet w : allAccounts())
                for (LedgerEntry e : locked(() -> new ArrayList<>(w.entries), w))
                    byTxn.computeIfAbsent(e.txnId(), k -> new ArrayList<>()).add(e);
            if (byTxn.size() != txns.size()) return false;
            return byTxn.values().stream().allMatch(es -> es.size() == 2
                    && es.stream().map(e -> e.side() == Side.CREDIT ? e.amount() : e.amount().negate())
                              .reduce(ZERO, BigDecimal::add).signum() == 0);
        }

        int transactionCount() { return txns.size(); }

        // ---- internals ----
        private Wallet wallet(String id) {
            Wallet w = id == null ? null : wallets.get(id);
            if (w == null) throw new NotFoundException("no wallet " + id);
            return w;
        }

        private KycLimits limitsOf(Wallet w) { return limits.get(w.kyc); }

        private LocalDate today() { return LocalDate.now(clock); }

        // The only place balances change: one DEBIT + one CREDIT of the same amount (double-entry by construction).
        private Transaction post(TxnType type, Wallet from, Wallet to, BigDecimal amt, String relatedTo) {
            Transaction t = new Transaction("T-" + txnSeq.incrementAndGet(), type, from.id, to.id, amt, clock.instant(), relatedTo);
            from.apply(t, Side.DEBIT, entrySeq.incrementAndGet());
            to.apply(t, Side.CREDIT, entrySeq.incrementAndGet());
            txns.put(t.id(), t);
            return t;
        }

        private void checkActive(Wallet w) {
            if (w.status == Status.FROZEN) throw new WalletFrozenException("wallet " + w.id + " is frozen");
        }

        private void checkPerTxn(Wallet w, BigDecimal amt) {
            BigDecimal max = limitsOf(w).perTxn();
            if (amt.compareTo(max) > 0)
                throw new LimitExceededException(w.kyc + " per-transaction limit is " + max + ", got " + amt);
        }

        private void checkCap(Wallet w, BigDecimal incoming) {
            BigDecimal cap = limitsOf(w).walletCap();
            if (w.balance.add(incoming).compareTo(cap) > 0)
                throw new LimitExceededException(w.id + " balance " + w.balance + " + " + incoming + " would cross the " + w.kyc + " cap " + cap);
        }

        private void checkFunds(Wallet w, BigDecimal amt) {
            if (w.balance.compareTo(amt) < 0)
                throw new InsufficientBalanceException(w.id + " has " + w.balance + ", needs " + amt);
        }

        private void checkDaily(Wallet w, BigDecimal amt) {
            BigDecimal used = w.usedOn(today()), max = limitsOf(w).dailyDebit();
            if (used.add(amt).compareTo(max) > 0)
                throw new LimitExceededException(w.id + " daily limit " + max + ": used " + used + " today, asked " + amt);
        }

        // Take every lock in ONE global order (by wallet.order) so two threads can never wait on each other.
        private static <T> T locked(Supplier<T> body, Wallet... ws) {
            Wallet[] sorted = Arrays.stream(ws).distinct().sorted(Comparator.comparingLong(w -> w.order)).toArray(Wallet[]::new);
            int taken = 0;
            try {
                for (Wallet w : sorted) { w.lock.lock(); taken++; }
                return body.get();
            } finally {
                for (int i = taken - 1; i >= 0; i--) sorted[i].lock.unlock();
            }
        }
    }

    // ========== demo ==========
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
    static final DateTimeFormatter FMT = DateTimeFormatter.ofPattern("EEE dd MMM HH:mm", Locale.ENGLISH);

    static Instant at(String ldt) { return LocalDateTime.parse(ldt).atZone(IST).toInstant(); }
    static BigDecimal rs(String s) { return new BigDecimal(s); }

    static String show(Transaction t) {
        return t.id() + " " + t.type() + " " + t.amount() + " " + t.from() + " -> " + t.to()
                + (t.relatedTo() == null ? "" : " (for " + t.relatedTo() + ")");
    }

    static void attempt(String label, Runnable r) {
        try { r.run(); System.out.println("  " + label + ": ok (unexpected)"); }
        catch (WalletException e) { System.out.println("  " + label + ": " + e.getClass().getSimpleName() + " - " + e.getMessage()); }
    }

    static void printStatement(List<LedgerEntry> rows) {
        for (LedgerEntry e : rows)
            System.out.printf("  %s  %-4s %-10s %-6s %8s  bal %8s%n",
                    FMT.format(e.at().atZone(IST)), e.txnId(), e.type(), e.side(), e.amount(), e.balanceAfter());
    }

    public static void main(String[] args) throws Exception {
        MutableClock clock = new MutableClock(at("2026-12-11T10:00"), IST);   // a Friday
        FakeBank bank = new FakeBank();
        Map<KycLevel, KycLimits> limits = Map.of(
                KycLevel.MIN_KYC, new KycLimits(rs("10000.00"), rs("5000.00"), rs("5000.00"), false),
                KycLevel.FULL_KYC, new KycLimits(rs("100000.00"), rs("50000.00"), rs("50000.00"), true));
        WalletService svc = new WalletService(clock, bank,
                new FirstTopUpCashback(rs("10"), rs("100.00")), limits);

        System.out.println("== Open wallets ==");
        String alice = svc.open("alice", KycLevel.MIN_KYC);
        String bob = svc.open("bob", KycLevel.FULL_KYC);
        String carol = svc.open("carol", KycLevel.FULL_KYC);
        System.out.println("  alice " + alice + " MIN_KYC, bob " + bob + " FULL_KYC, carol " + carol + " FULL_KYC");

        System.out.println("== Top-up (first one earns 10% cashback, max 100) ==");
        for (String[] r : new String[][]{{alice, "upi-alice", "1000", "k1"}, {bob, "card-bob", "5000.50", "k1"},
                                         {carol, "upi-carol", "555.55", "k1"}, {alice, "upi-alice", "5000", "k2"}}) {
            TopUpResult res = svc.topUp(r[0], r[1], rs(r[2]), r[3]);
            System.out.println("  " + show(res.topUp()) + (res.cashback() == null ? ", no cashback" : ", cashback " + show(res.cashback())));
        }
        System.out.println("  balances: alice " + svc.balance(alice) + ", bob " + svc.balance(bob) + ", carol " + svc.balance(carol));
        attempt("alice tops up 6000", () -> svc.topUp(alice, "upi-alice", rs("6000"), "k3"));
        attempt("alice tops up 4000", () -> svc.topUp(alice, "upi-alice", rs("4000"), "k3"));

        System.out.println("== Idempotent retry ==");
        TopUpResult again = svc.topUp(alice, "upi-alice", rs("1000.00"), "k1");
        System.out.println("  retry of alice k1 -> " + again.topUp().id() + ", balance still " + svc.balance(alice)
                + ", bank charges " + bank.charges.get());

        System.out.println("== P2P transfer ==");
        clock.set(at("2026-12-11T11:15"));
        Transaction t1 = svc.transfer(alice, bob, rs("250.75"), "t1");
        System.out.println("  " + show(t1));
        Transaction t1Retry = svc.transfer(alice, bob, rs("250.75"), "t1");
        System.out.println("  retry t1 -> same object: " + (t1Retry == t1) + ", alice " + svc.balance(alice));
        attempt("same key, other amount", () -> svc.transfer(alice, bob, rs("99"), "t1"));
        System.out.println("  " + show(svc.transfer(alice, bob, rs("4000"), "t2")));
        attempt("alice 1000 more today", () -> svc.transfer(alice, carol, rs("1000"), "t3"));

        System.out.println("== Withdraw to bank ==");
        clock.set(at("2026-12-11T12:00"));
        System.out.println("  " + show(svc.withdraw(bob, "acct-bob", rs("1000"), "w1")));
        attempt("alice withdraws", () -> svc.withdraw(alice, "acct-alice", rs("100"), "w1"));
        attempt("bob to closed account", () -> svc.withdraw(bob, "closed-acct", rs("300"), "w2"));
        System.out.println("  bob " + svc.balance(bob) + ", bank payouts " + bank.payouts.get());

        System.out.println("== Next day (Sat): limits reset, freeze, reversal ==");
        clock.set(at("2026-12-12T09:30"));
        System.out.println("  " + show(svc.transfer(alice, carol, rs("1000"), "t3")));
        svc.freeze(carol);
        attempt("carol sends while frozen", () -> svc.transfer(carol, bob, rs("10"), "t4"));
        attempt("bob pays frozen carol", () -> svc.transfer(bob, carol, rs("10"), "t5"));
        svc.unfreeze(carol);
        System.out.println("  " + show(svc.reverse(t1.id())));
        attempt("reverse again", () -> svc.reverse(t1.id()));
        System.out.println("  alice " + svc.balance(alice) + ", bob " + svc.balance(bob) + ", carol " + svc.balance(carol));

        System.out.println("== Edge cases ==");
        attempt("3 decimals", () -> svc.transfer(alice, bob, rs("10.005"), "e1"));
        attempt("zero amount", () -> svc.topUp(alice, "upi-alice", rs("0"), "e2"));
        attempt("self transfer", () -> svc.transfer(bob, bob, rs("5"), "e3"));
        attempt("not enough money", () -> svc.transfer(carol, bob, rs("2000"), "e4"));
        attempt("card declined", () -> svc.topUp(carol, "declined-card", rs("50"), "e7"));
        attempt("missing key", () -> svc.transfer(bob, carol, rs("5"), " "));
        attempt("unknown wallet", () -> svc.transfer(bob, "W-99", rs("5"), "e8"));
        attempt("reverse a top-up", () -> svc.reverse("T-1"));

        System.out.println("== Statement: alice, Fri..Sat, all types ==");
        printStatement(svc.statement(alice, LocalDate.of(2026, 12, 11), LocalDate.of(2026, 12, 12), Set.of()));
        System.out.println("== Statement: bob, Fri only, TRANSFER + WITHDRAWAL ==");
        printStatement(svc.statement(bob, LocalDate.of(2026, 12, 11), LocalDate.of(2026, 12, 11),
                EnumSet.of(TxnType.TRANSFER, TxnType.WITHDRAWAL)));

        System.out.println("== Ledger check ==");
        System.out.println("  transactions " + svc.transactionCount() + ", every one nets to zero: " + svc.everyTransactionNetsToZero());
        System.out.println("  SYS-BANK " + svc.systemBalance("SYS-BANK") + ", SYS-CASHBACK " + svc.systemBalance("SYS-CASHBACK")
                + ", sum of all accounts " + svc.sumOfAllAccounts());

        System.out.println("== Concurrency 1: 8 threads send the same request (key dup) ==");
        BigDecimal carolBefore = svc.balance(carol);
        Set<String> ids = ConcurrentHashMap.newKeySet();
        CountDownLatch go = new CountDownLatch(1);
        List<Thread> dupThreads = new ArrayList<>();
        for (int i = 0; i < 8; i++) {
            Thread th = new Thread(() -> {
                try { go.await(); } catch (InterruptedException e) { Thread.currentThread().interrupt(); return; }
                ids.add(svc.transfer(carol, bob, rs("10"), "dup").id());
            });
            dupThreads.add(th); th.start();
        }
        go.countDown();
        for (Thread th : dupThreads) th.join();
        System.out.println("  distinct transactions: " + ids.size() + ", carol " + carolBefore + " -> " + svc.balance(carol));

        System.out.println("== Concurrency 2: transfers in a ring, both directions ==");
        List<String> ring = new ArrayList<>();
        for (int i = 1; i <= 4; i++) {
            String w = svc.open("ring-" + i, KycLevel.FULL_KYC);
            svc.topUp(w, "upi-ring-" + i, rs("10000"), "seed");
            ring.add(w);
        }
        BigDecimal ringBefore = ring.stream().map(svc::balance).reduce(ZERO, BigDecimal::add);
        AtomicInteger ok = new AtomicInteger(), failed = new AtomicInteger();
        List<Thread> threads = new ArrayList<>();
        for (int i = 0; i < 4; i++) {
            for (int dir : new int[]{1, -1}) {                 // clockwise and anti-clockwise: A->B and B->A race
                String from = ring.get(i), to = ring.get(Math.floorMod(i + dir, 4));
                String tag = from + (dir > 0 ? "-cw-" : "-ccw-");
                Thread th = new Thread(() -> {
                    for (int k = 0; k < 500; k++) {
                        try { svc.transfer(from, to, rs("1.00"), tag + k); ok.incrementAndGet(); }
                        catch (WalletException e) { failed.incrementAndGet(); }
                    }
                });
                threads.add(th); th.start();
            }
        }
        for (Thread th : threads) th.join();
        BigDecimal ringAfter = ring.stream().map(svc::balance).reduce(ZERO, BigDecimal::add);
        System.out.println("  transfers ok " + ok.get() + ", failed " + failed.get());
        System.out.println("  ring balances " + ring.stream().map(w -> w + "=" + svc.balance(w)).collect(Collectors.joining(", ")));
        System.out.println("  ring total " + ringBefore + " -> " + ringAfter);
        System.out.println("  transactions " + svc.transactionCount() + ", every one nets to zero: " + svc.everyTransactionNetsToZero()
                + ", sum of all accounts " + svc.sumOfAllAccounts());
    }
}
```

```output
== Open wallets ==
  alice W-1 MIN_KYC, bob W-2 FULL_KYC, carol W-3 FULL_KYC
== Top-up (first one earns 10% cashback, max 100) ==
  T-1 TOP_UP 1000.00 SYS-BANK -> W-1, cashback T-2 CASHBACK 100.00 SYS-CASHBACK -> W-1 (for T-1)
  T-3 TOP_UP 5000.50 SYS-BANK -> W-2, cashback T-4 CASHBACK 100.00 SYS-CASHBACK -> W-2 (for T-3)
  T-5 TOP_UP 555.55 SYS-BANK -> W-3, cashback T-6 CASHBACK 55.55 SYS-CASHBACK -> W-3 (for T-5)
  T-7 TOP_UP 5000.00 SYS-BANK -> W-1, no cashback
  balances: alice 6100.00, bob 5100.50, carol 611.10
  alice tops up 6000: LimitExceededException - MIN_KYC per-transaction limit is 5000.00, got 6000.00
  alice tops up 4000: LimitExceededException - W-1 balance 6100.00 + 4000.00 would cross the MIN_KYC cap 10000.00
== Idempotent retry ==
  retry of alice k1 -> T-1, balance still 6100.00, bank charges 4
== P2P transfer ==
  T-8 TRANSFER 250.75 W-1 -> W-2
  retry t1 -> same object: true, alice 5849.25
  same key, other amount: IdempotencyConflictException - key 't1' of W-1 was used for a different request
  T-9 TRANSFER 4000.00 W-1 -> W-2
  alice 1000 more today: LimitExceededException - W-1 daily limit 5000.00: used 4250.75 today, asked 1000.00
== Withdraw to bank ==
  T-10 WITHDRAWAL 1000.00 W-2 -> SYS-BANK
  alice withdraws: LimitExceededException - MIN_KYC wallets cannot withdraw to a bank
  bob to closed account: BankDeclinedException - payout to closed-acct failed; 300.00 returned to W-2 as T-12
  bob 8351.25, bank payouts 1
== Next day (Sat): limits reset, freeze, reversal ==
  T-13 TRANSFER 1000.00 W-1 -> W-3
  carol sends while frozen: WalletFrozenException - wallet W-3 is frozen
  bob pays frozen carol: WalletFrozenException - wallet W-3 is frozen
  T-14 REVERSAL 250.75 W-2 -> W-1 (for T-8)
  reverse again: ValidationException - T-8 is already reversed by T-14
  alice 1100.00, bob 8100.50, carol 1611.10
== Edge cases ==
  3 decimals: ValidationException - amount 10.005 has more than 2 decimals
  zero amount: ValidationException - amount must be > 0, got 0
  self transfer: ValidationException - cannot transfer to the same wallet W-2
  not enough money: InsufficientBalanceException - W-3 has 1611.10, needs 2000.00
  card declined: BankDeclinedException - source declined-card declined 50.00
  missing key: ValidationException - idempotency key is required
  unknown wallet: NotFoundException - no wallet W-99
  reverse a top-up: ValidationException - only transfers can be reversed, T-1 is TOP_UP
== Statement: alice, Fri..Sat, all types ==
  Fri 11 Dec 10:00  T-1  TOP_UP     CREDIT  1000.00  bal  1000.00
  Fri 11 Dec 10:00  T-2  CASHBACK   CREDIT   100.00  bal  1100.00
  Fri 11 Dec 10:00  T-7  TOP_UP     CREDIT  5000.00  bal  6100.00
  Fri 11 Dec 11:15  T-8  TRANSFER   DEBIT    250.75  bal  5849.25
  Fri 11 Dec 11:15  T-9  TRANSFER   DEBIT   4000.00  bal  1849.25
  Sat 12 Dec 09:30  T-13 TRANSFER   DEBIT   1000.00  bal   849.25
  Sat 12 Dec 09:30  T-14 REVERSAL   CREDIT   250.75  bal  1100.00
== Statement: bob, Fri only, TRANSFER + WITHDRAWAL ==
  Fri 11 Dec 11:15  T-8  TRANSFER   CREDIT   250.75  bal  5351.25
  Fri 11 Dec 11:15  T-9  TRANSFER   CREDIT  4000.00  bal  9351.25
  Fri 11 Dec 12:00  T-10 WITHDRAWAL DEBIT   1000.00  bal  8351.25
  Fri 11 Dec 12:00  T-11 WITHDRAWAL DEBIT    300.00  bal  8051.25
== Ledger check ==
  transactions 14, every one nets to zero: true
  SYS-BANK -10556.05, SYS-CASHBACK -255.55, sum of all accounts 0.00
== Concurrency 1: 8 threads send the same request (key dup) ==
  distinct transactions: 1, carol 1611.10 -> 1601.10
== Concurrency 2: transfers in a ring, both directions ==
  transfers ok 4000, failed 0
  ring balances W-4=10100.00, W-5=10100.00, W-6=10100.00, W-7=10100.00
  ring total 40400.00 -> 40400.00
  transactions 4023, every one nets to zero: true, sum of all accounts 0.00
```

Output check karo:

- **Cashback**: alice ka 1000 → 10% = 100.00 (cap barabar). Bob ka 5000.50 → 500.05, cap 100 se `min` = 100.00. Carol ka 555.55 → 55.555, DOWN → 55.55. Alice ka doosra top-up (5000) pehla nahi, toh cashback nahi. Balances: alice 1000 + 100 + 5000 = 6100.00, bob 5100.50, carol 611.10.
- **Limits on top-up**: 6000 > MIN_KYC per-txn 5000. 4000 per-txn mein theek, par 6100 + 4000 = 10100 > cap 10000. Dono **bank charge se pehle** reject hue, isliye bank charges sirf 4 (chaar successful top-ups); retry ne bhi charge nahi kiya.
- **Transfer + retry**: alice 6100 − 250.75 = 5849.25. Retry ne wahi object lautaya, balance same. Same key `t1` aur amount 99 → conflict.
- **Daily limit**: alice ne Friday ko 250.75 + 4000 = 4250.75 bheje. 1000 aur = 5250.75 > 5000 → reject. Bob 5100.50 + 250.75 + 4000 = 9351.25.
- **Withdraw**: bob − 1000 = 8351.25 (T-10). MIN_KYC withdraw nahi kar sakta. Closed account: T-11 ne 300 kaate, payout fail, T-12 ne wapas daale, bob phir 8351.25; payouts sirf 1.
- **Saturday**: alice ki daily limit reset, 1000 carol ko (alice 849.25, carol 1611.10). Frozen carol na bhej sakti na le sakti. T-8 reversal: bob → alice 250.75, alice 1100.00, bob 8100.50.
- **Statement**: alice ki entries time order mein; T-3..T-6 aur T-10..T-12 doosron ke hain isliye nahi. Bob ke filter (sirf Friday, TRANSFER + WITHDRAWAL) mein T-11 dikhta hai par uska REVERSAL T-12 nahi, kyunki type filter use hata deta hai: `bal 8051.25` us pal ka balance hai, current nahi.
- **Ledger**: 14 transactions. SYS-BANK = −(1000 + 5000.50 + 555.55 + 5000) + 1000 + 300 − 300 = −10556.05. SYS-CASHBACK = −(100 + 100 + 55.55) = −255.55. Users: 1100.00 + 8100.50 + 1611.10 = 10811.60 = 10556.05 + 255.55. Sum 0.00.
- **Concurrency 1**: 8 threads, same key `dup`: ek hi transaction, carol se sirf ek baar 10 kate.
- **Concurrency 2**: 4 ring wallets, har ek 10000 + 100 cashback = 10100. 8 threads (har wallet se ek clockwise, ek anti-clockwise) × 500 transfers of 1.00. Har wallet 1000 bhejta hai aur 1000 paata hai, toh final 10100.00 har ek. Failures 0 by construction: balance kabhi 9100 se neeche nahi jaata, max 11100 cap se bahut neeche, daily debit 1000 limit ke andar. Transactions: 14 + 1 + 8 (ring top-ups + cashbacks) + 4000 = 4023.

## Walkthrough

### Top-up ka safar

```mermaid
sequenceDiagram
    participant C as Client
    participant S as WalletService
    participant I as IdempotencyStore
    participant B as BankGateway
    participant W as Wallets
    C->>S: topUp W-1 upi 1000 k1
    S->>I: execute with key and fingerprint
    I->>S: first call, run the work
    S->>W: lock W-1, fail-fast checks, unlock
    S->>B: charge upi 1000
    S->>W: lock in order, re-check, post TOP_UP and CASHBACK
    S-->>C: TopUpResult T-1 and T-2
```

1. `validAmount` aur wallet lookup idempotency se **pehle**: galat input ka koi slot nahi banta.
2. Idempotency slot jeeta → fail-fast checks wallet ke lock mein.
3. `bank.charge` kisi lock ke bina.
4. `locked(..., w, bankAccount, cashbackPool)`: teen locks, global order mein. Re-check, `post(TOP_UP)`, cashback strategy se reward, `post(CASHBACK)`, `topUps++`.
5. Step 4 mein `WalletException` aaya (jaise beech mein wallet freeze ho gaya) → `bank.refund`, exception upar, slot hat jaata hai.

### Transfer ka safar

`transfer(from, to, amt, key)`: amount validate, self-transfer reject, dono wallets lookup. Phir idempotency ke andar **ek** locked block: dono wallets ke locks (order se), saare checks (active ×2, per-txn, funds, daily, receiver cap), `post(TRANSFER)`, sender ka daily usage. Saare checks post se pehle hain, toh `post` ke andar `apply` kabhi fail nahi hota; adha transaction (debit hua, credit nahi) possible hi nahi. `apply` ka negative-balance guard sirf bug pakadne ke liye hai.

### Idempotent retry

Alice ka `topUp(..., "k1")` dobara: `putIfAbsent` ko slot mil gaya, fingerprint `"TOPUP|upi-alice|1000.00"` same (amount `1000` aur `1000.00` validation ke baad dono `1000.00`), toh future ka result: wahi `TopUpResult`, bank ko call nahi. Same key `t1` aur amount 99: fingerprint alag → conflict. Ye bug ki taraf ishaara hai (client ne key reuse ki), isliye error dena sahi hai.

### Withdraw failure aur compensation

`withdraw(bob, "closed-acct", 300, "w2")`: locked block mein checks aur T-11 (`W-2 → SYS-BANK`). Lock chhoda, `payout` fail. Naya locked block: T-12 REVERSAL (`SYS-BANK → W-2`, relatedTo T-11), daily usage −300, `reversedBy` mein entry. Phir exception jisme user ko pata chale paisa wapas aa gaya. Ledger mein dono entries rehti hain: audit dikhata hai ki withdraw try hua aur fail hua.

### Statement

Wallet ke lock mein entries ki **copy**, lock ke bahar filter aur sort. Date `e.at()` ko clock ke zone (IST) mein convert karke nikalti hai, warna 00:30 IST wali entry UTC mein pichhle din gin li jaati. Range inclusive. Sort `(at, seq)` se, toh same minute ki entries bhi deterministic.

### Kaun si class kyun

- `Wallet` aggregate: balance, entries, usage, status ek lock ke peeche; bahar koi seedha field nahi chhoota.
- `post` ek hi method jo balances badalta hai: double-entry guarantee yahin se.
- `Transaction` / `LedgerEntry` records: immutable, threads ke beech share karna safe.
- `KycLimits` config: rules data mein.
- `CashbackOffer`, `BankGateway` interfaces: business rule aur bahar ki duniya swap ho sakti hain (tests mein fake bank).
- `IdempotencyStore` alag: service ke methods bas `idem.execute(...)` se wrap hote hain.

## Concurrency

### Kya bigad sakta hai

1. **Lost update**: do threads `balance = balance.add(x)` ek saath, ek update gaya.
2. **Overdraft (check-then-act)**: alice ke paas 100. Do transfers of 80 ne ek saath check kiya "100 ≥ 80", dono ne kaata: −60.
3. **Deadlock**: thread 1 `A → B` (A lock, phir B), thread 2 `B → A` (B lock, phir A). Dono ek doosre ka intezaar karte rahenge. Demo ka clockwise + anti-clockwise ring exactly yahi situation banata hai.
4. **Duplicate execution**: same idempotency key ke do requests ek saath aaye, dono ne "key nahi hai" dekha, dono ne paisa kaata.
5. **Slow I/O under lock**: bank call lock ke andar, ek slow bank sab rok de.

### Humara fix

| Concern | Mechanism |
|---|---|
| Ek wallet ke balance/entries/usage | Har `Wallet` ka `ReentrantLock`; saare checks + post ek locked block mein |
| Transfer = do wallets | Dono locks, **global order** (`wallet.order`, ek `AtomicLong` se) mein; unlock ulte order mein |
| Top-up/withdraw ke system accounts | Wahi `locked(...)` helper, system accounts bhi order mein |
| Same key ke concurrent requests | `ConcurrentHashMap.putIfAbsent` + `CompletableFuture` |
| Ids | `AtomicLong` (txn, entry, wallet, lock order) |
| Bank calls | Locks ke bahar, re-check + compensation |
| Galat lock usage | `Wallet` ke mutators `requireLocked()` check karte hain |

**Lock ordering kyun deadlock rokta hai**: deadlock ke liye ek cycle chahiye (T1 A pakad ke B maange, T2 B pakad ke A maange). Agar har thread locks hamesha chhote `order` se bade ki taraf leta hai, toh `A → B` aur `B → A` dono pehle A lete hain. Jo A le paaya wahi B tak jaayega; doosra A pe hi ruka hai, B nahi pakda. Cycle ban hi nahi sakti ([mt-11](#/topic/mt-11)). Order ke liye `id` string mat sort karo (`"W-10" < "W-2"` string mein, phir bhi consistent hai par confusing); numeric `order` field saaf hai.

Demo ye prove karta hai: 8 threads × 500 transfers dono directions mein, koi hang nahi, 4000 ok, har wallet ka balance aur total exactly expected, aur har transaction net zero.

### Ek global lock: sahi par slow

`synchronized` poori service pe (ya ek `ReentrantLock`) **bilkul correct** hai: ek time pe ek hi money movement, toh na lost update, na overdraft, na deadlock (ek hi lock hai). Problem throughput: W-1 → W-2 aur W-7 → W-9 ka koi lena-dena nahi, phir bhi line mein. Lakhs users pe ek core ka kaam. Interview mein pehle ye bolna theek hai ("simplest correct"), phir per-wallet locks pe aana. Per-wallet locks mein contention sirf tab jab do operations same wallet chhoote hain.

### Do balances pe lock-free CAS kyun nahi chalta

Har wallet ka `AtomicReference<BigDecimal>` aur transfer = `from.CAS(old, old − x)` phir `to.CAS(old, old + x)`. Har CAS akela atomic hai, par **dono milke nahi**:

- Pehle CAS aur doosre ke beech paisa "hawa mein" hai: koi auditor us pal sum kare toh total kam dikhega. Snapshot consistent nahi.
- Pehla CAS ho gaya, doosra fail (receiver frozen, cap cross) → ab rollback CAS karo, par beech mein sender ka naya balance kisi aur thread ne dekh ke use kar liya ho sakta hai. Retry loops aur compensation ka jaal.
- Ledger entries ka append aur balance ka badalna bhi same atomic step mein chahiye. Java mein multi-variable CAS (DCAS) nahi hai.

Workaround: saare balances ek immutable map mein rakho aur ek hi `AtomicReference<Map>` pe CAS. Ye kaam karta hai, par ab har transfer poore map ko contend karta hai: global lock hi hai, bas spin ke saath. Rule: **atomicity ka scope invariant jitna**. Transfer ka invariant do wallets pe hai, toh do locks.

### Hot account

Har top-up `SYS-BANK` ka lock leta hai, toh top-ups aapas mein serialize hote hain. In-memory demo mein theek hai. Scale pe options: system account ko N shards mein todo (`SYS-BANK-0..15`, wallet id ke hash se chuno; total = sum of shards), ya user side turant post karo aur system side ki entries batch mein. Ye "hot row" problem DB mein bhi same aati hai.

### Alternatives

| Approach | Pros | Cons |
|---|---|---|
| Global lock | Sabse simple, obviously correct | Saare wallets serialize |
| Per-wallet locks, global order (humara) | Alag wallets parallel, no deadlock | Order ka discipline har jagah; hot system account |
| `tryLock(timeout)` + backoff retry | Order bhoolne pe bhi hang nahi | Livelock ka risk, retries, complex |
| Single writer per wallet shard (actor/queue) | Koi lock nahi, ordering clear | Transfer do shards mein = do steps (saga), async API |
| DB transaction | Multi-instance, durable | Row locks ka order DB mein bhi; [sql-15](#/topic/sql-15) |

## Extensions the interviewer will ask for

### 1. "Isko DB pe le jao, multiple app servers ke saath"

Tables: `wallets(id, owner, kyc, status, balance, version)`, `transactions(id, type, from_id, to_id, amount, related_to, created_at)`, `ledger_entries(id, txn_id, wallet_id, side, amount, balance_after, created_at)` append-only, aur `idempotency_keys(wallet_id, key, fingerprint, response, created_at)` with `PRIMARY KEY (wallet_id, key)`. Ek transfer **ek DB transaction** mein: idempotency row insert (unique constraint duplicate ko rokta hai, wahi hamara `putIfAbsent`), dono wallet rows `SELECT ... FOR UPDATE` **id order mein** (JVM wala lock-order rule DB mein bhi), checks, do entries insert, dono balances update, commit. Ya conditional update: `UPDATE wallets SET balance = balance - ? WHERE id = ? AND balance >= ? AND status = 'ACTIVE'` aur affected rows = 1 check karo. Idempotency key ka poora design (TTL, response storage, in-flight state) [hld-17](#/topic/hld-17) mein, aur PSP, ledger, reconciliation wala bada picture [hld-d14](#/topic/hld-d14) (payment system design) mein. Isolation levels [sql-14](#/topic/sql-14).

```sql
BEGIN;
INSERT INTO idempotency_keys (wallet_id, idem_key, fingerprint) VALUES ('W-1', 't1', 'TRANSFER|W-2|250.75');
SELECT id, balance, status FROM wallets WHERE id IN ('W-1', 'W-2') ORDER BY id FOR UPDATE;
-- checks in the app, then:
UPDATE wallets SET balance = balance - 250.75 WHERE id = 'W-1';
UPDATE wallets SET balance = balance + 250.75 WHERE id = 'W-2';
INSERT INTO ledger_entries (txn_id, wallet_id, side, amount) VALUES ('T-8', 'W-1', 'DEBIT', 250.75), ('T-8', 'W-2', 'CREDIT', 250.75);
COMMIT;
```

### 2. "Withdraw async hai: bank 10 minute baad batata hai"

Withdraw ek state machine ban jaata hai: `PENDING → SUCCESS | FAILED`. Request pe debit post karo (paisa `SYS-PAYOUT-PENDING` jaise suspense account mein), status `PENDING`, bank ko reference id ke saath request. Bank ka webhook aaye toh: success → suspense se `SYS-BANK`; failure → suspense se wapas wallet (REVERSAL). Webhook bhi duplicate aa sakta hai, toh reference id pe idempotent handling. Roz ek reconciliation job bank statement ko `SYS-BANK` entries se milata hai aur mismatch flag karta hai.

### 3. "KYC upgrade karo"

`kyc` ko final se hata ke wallet ke lock ke andar badalne wala field banao: `upgradeKyc(walletId, FULL_KYC)`. Limits lookup already `limits.get(w.kyc)` hai, toh naye limits turant lag jaate hain, koi aur code nahi badalta. Downgrade (KYC expire) mein balance naye cap se upar ho sakta hai: paisa chheenna nahi, bas naye credits block aur debits allow. Ye rule `checkCap` already karta hai.

### 4. "Naye cashback offers: har 5th transfer pe 1%, festival pe flat 50"

Nayi `CashbackOffer` classes. Kai offers ek saath ho toh ek Composite jo sabse accha (ya pehla applicable) chune. Context record mein field jodo; purani strategies pe asar nahi.

```java nocheck
record BestOf(List<CashbackOffer> offers) implements CashbackOffer {
    public BigDecimal cashbackFor(TopUpContext ctx) {
        return offers.stream().map(o -> o.cashbackFor(ctx)).max(Comparator.naturalOrder()).orElse(ZERO);
    }
}
```

Budget cap ("offer ka total budget 1 lakh") ke liye `SYS-CASHBACK` ko negative jaane se rokna: system account pe bhi ek floor check.

### 5. "Merchant payment aur partial refund"

Merchant bhi ek wallet hai (`Kind.MERCHANT`, apni limits). Payment = transfer. Refund ek ya zyada baar, total original se zyada nahi: `reversedBy` ki jagah `refundedSoFar: Map<txnId, BigDecimal>`, check `refundedSoFar + amount <= original` aur post dono unhi do locks ke andar. Har refund apna `REVERSAL` (ya `REFUND`) transaction with `relatedTo`.

### 6. "Har transaction pe notification / fraud check"

Observer ([lld-09](#/topic/lld-09)): `TransactionListener.onPosted(txn)`, par locks ke **bahar** aur async, taaki slow SMS gateway money path ko na roke. Multi-instance mein "DB commit hua par event nahi gaya" ka gap outbox pattern se band karo: event row same DB transaction mein, ek relay Kafka pe bhejta hai ([hld-19](#/topic/hld-19)). Fraud rules synchronous chahiye (transfer se pehle) toh ek `TransferRule` chain ([lld-10](#/topic/lld-10)) checks ke saath.

## Common mistakes

- **`double` / `float` money**, ya `BigDecimal` ko `equals` se compare (`2.0` ≠ `2.00`).
- **`10.005` ko round kar dena**: user ne galat input diya, reject karo; chupke se round mat karo.
- **Sirf balance, koi ledger nahi**, ya entries edit/delete karna. Ledger append-only; galti ka ilaaj naya opposite transaction.
- **Top-up ko "single entry"** likhna (sirf wallet credit): phir "paisa kahan se aaya" ka hisaab nahi, aur system-wide sum check impossible. System accounts banao.
- **Check aur update alag locks mein** (ya check lock ke bahar): overdraft race.
- **Transfer mein `from` ka lock phir `to` ka**, bina global order: A → B aur B → A pe deadlock.
- **Idempotency `containsKey` phir `put`**: do concurrent requests dono andar. `putIfAbsent` (ya DB unique constraint).
- **Same key, alag request pe pehla result lauta dena**: client bug chhup jaata hai. Fingerprint check.
- **Bank call lock ke andar**, ya withdraw mein payout pehle aur debit baad mein.
- **Daily limit ko `Instant` se din nikalke UTC mein**: IST midnight pe reset nahi hoga. Clock ke zone mein `LocalDate`.
- **Self-transfer allow** (aur do locks same wallet pe: `ReentrantLock` hai toh chal jaayega, par entries do baar aur fake volume).
- **Service mein `println`**: methods values lautate hain, printing `main` karta hai.

## Quick recap

- Money `BigDecimal` scale 2; >2 decimals reject (`UNNECESSARY`), compare `compareTo`, cashback DOWN.
- Double-entry: har transaction ek DEBIT + ek CREDIT; system accounts (`SYS-BANK`, `SYS-CASHBACK`) bahar ki duniya ka doosra side. Saare accounts ka sum hamesha 0.
- `post()` hi ek jagah jahan balance badalta hai; ledger append-only, galti = REVERSAL.
- Limits `Map<KycLevel, KycLimits>` config mein: cap, per-txn, daily debit (clock ke zone ka din), withdrawal allowed.
- Idempotency: `putIfAbsent` + `CompletableFuture`, per-wallet scope, fingerprint check, rejected requests yaad nahi.
- Cashback Strategy with context record; alag CASHBACK transaction.
- Bank calls locks ke bahar; top-up = check, charge, re-check + post (fail → refund); withdraw = debit pehle, payout, fail → REVERSAL.
- Per-wallet `ReentrantLock`, kai locks hamesha global `order` mein: deadlock-free. Global lock sahi par slow; do-balance CAS atomic nahi.

::: card
@q Wallet mein money ke liye kaunsa type aur `10.005` ka kya karoge?
@a `BigDecimal`, hamesha scale 2 (ya `long` paise). Input boundary pe `stripTrailingZeros().scale() > 2` ho toh reject, phir `setScale(2, RoundingMode.UNNECESSARY)` taaki chupke se kabhi round na ho. Compare `compareTo` se, kyunki `equals` scale bhi dekhta hai. `double` kabhi nahi.
:::

::: card
@q Double-entry ledger kya hai aur wallet mein kyun chahiye?
@a Har money movement ek transaction jo ek account ko debit aur ek ko credit kare, same amount se, toh har transaction net zero. Top-up mein doosra side `SYS-BANK` system account hai. Fayda: saare accounts ka sum hamesha 0, ek check se poore system ki sehat; har rupaye ka "kahan se aaya, kahan gaya" milta hai; audit aur reconciliation possible.
:::

::: card
@q Ledger mein galat transaction ho gaya. Delete karoge?
@a Nahi. Ledger append-only hai. Naya opposite transaction (REVERSAL) post karo jiska `relatedTo` original ho. Balance sahi ho jaata hai aur audit trail mein dono dikhte hain: kya hua aur kaise theek hua.
:::

::: card
@q P2P transfer mein deadlock kaise ho sakta hai aur kaise rokoge?
@a T1 `A → B` A ka lock leke B maange, T2 `B → A` B leke A maange: cycle, dono atke. Fix: saare locks ek global order mein lo (wallet ka numeric `order`, chhote se bade), unlock ulta. Dono threads pehle A lenge, toh cycle ban hi nahi sakti.
:::

::: card
@q Ek global lock bhi toh correct hai. Use kyun nahi kiya?
@a Correct hai: ek time pe ek movement, koi race nahi, koi deadlock nahi. Par alag-alag wallets ke unrelated transfers bhi line mein lagte hain, throughput ek thread jitna. Interview mein pehle isse simplest-correct bolo, phir per-wallet locks + lock ordering pe jao jahan contention sirf same wallet pe hoti hai.
:::

::: card
@q Do `AtomicReference<BigDecimal>` balances pe CAS se transfer kyun nahi?
@a Do CAS ek saath atomic nahi. Beech mein paisa hawa mein hai (snapshot mein total kam), aur doosra CAS fail hua (frozen, cap) toh pehle ka rollback karna padta hai jab tak koi aur us balance ko use kar chuka ho. Ledger append bhi atomic step mein nahi aata. Ek `AtomicReference` mein saare balances rakhna global lock hi hai. Invariant do wallets pe hai, toh lock bhi dono pe.
:::

::: card
@q Idempotency key kaise implement ki?
@a `ConcurrentHashMap<walletId|key, Slot(fingerprint, CompletableFuture)>`. `putIfAbsent` jeetne wala kaam karta hai aur future complete karta hai. Baaki: fingerprint same ho toh `join()` karke wahi result (chal raha ho toh wait), alag ho toh conflict error. Kaam fail ho toh slot hata do taaki client theek karke retry kare. DB mein yahi kaam unique constraint karta hai.
:::

::: card
@q Top-up mein bank call kahan karte ho aur fail ho toh?
@a Locks ke bahar. Pehle lock mein fail-fast checks (active, per-txn, cap), phir `bank.charge`, phir lock leke re-check aur post. Charge fail = kuch post nahi. Re-check fail (beech mein freeze ya cap) = `bank.refund` aur error. Lock ke andar bank call ek slow bank pe poore system ko rok deta.
:::

::: card
@q Withdraw mein pehle debit kyun, payout baad mein?
@a Agar pehle payout karo aur phir debit, toh beech mein user doosre transfer se balance khaali kar sakta hai aur bank paisa bhej chuka. Isliye pehle ledger mein debit (reserve), phir payout. Payout fail ho toh compensating REVERSAL aur daily usage wapas. Async bank mein ye PENDING state + webhook + reconciliation banta hai.
:::

::: card
@q KYC limits ko design mein kaise rakha?
@a `Map<KycLevel, KycLimits>` constructor se, `KycLimits(walletCap, perTxn, dailyDebit, bankWithdrawal)`. Har rule ek chhota check method. Naya level ya badli hui limit = config change, code nahi. Daily usage wallet ke andar `(day, used)` jo clock ke zone ke `LocalDate` se reset hota hai.
:::

::: card
@q Cashback ko kaise design kiya?
@a Strategy: `CashbackOffer.cashbackFor(TopUpContext)`. `FirstTopUpCashback(10%, cap 100)` pehle top-up pe `amount × 10 / 100` rounded DOWN, `min(cap)`. Service usse wallet ke headroom tak deti hai aur alag CASHBACK transaction (`SYS-CASHBACK → wallet`) post karti hai. Naya offer = nayi class; kai offers = Composite.
:::

::: card
@q Concurrency demo deterministic kaise banaya?
@a 4 wallets ka ring, 8 threads (clockwise + anti-clockwise) × 500 transfers of 1.00. Har wallet utna bhejta hai jitna paata hai, aur shuru ka balance itna hai ki failure by construction impossible. Toh "4000 ok, 0 failed", har wallet 10100.00, total same aur har transaction net zero: ye sab har run mein same, chahe interleaving kuch bhi ho. Dono directions se deadlock ka scenario bhi cover hota hai.
:::

::: quiz
@q Bob 5000.50 ka pehla top-up karta hai. Offer: pehle top-up pe 10%, max 100, rounding DOWN. Cashback?
@options
- 500.05
- 500.00
- 100.00
- 0.00
@answer 3
@explain 10% = 500.05, phir `min(cap 100)` = 100.00. Cap rounding se pehle bhi lagao ya baad mein, yahan jawab 100.00 hi hai.
:::

::: quiz
@q Carol 555.55 ka pehla top-up karti hai (10%, max 100, `RoundingMode.DOWN`). Cashback?
@options
- 55.56
- 55.55
- 55.555
- 56.00
@answer 2
@explain 555.55 × 10 / 100 = 55.555. DOWN scale 2 pe 55.55. HALF_UP hota toh 55.56; wallet promise se zyada nahi deta, isliye DOWN.
:::

::: quiz
@q Thread 1 `W-2 → W-1` aur thread 2 `W-1 → W-2` ek saath chalte hain. Locks global order (W-1 pehle) mein liye jaate hain. Kya hoga?
@options
- Deadlock, kyunki dono ulte direction mein hain
- Dono pehle W-1 ka lock maangte hain; ek jeetta hai, dono locks leta hai, khatam karta hai; phir doosra. Koi deadlock nahi
- Dono transfers fail
- Ek transfer chupke se drop ho jaata hai
@answer 2
@explain Lock order direction se nahi, wallet ke `order` se tay hota hai. Dono ka pehla lock W-1 hai, isliye cycle nahi ban sakti.
:::

::: quiz
@q Alice (daily debit limit 5000) ne aaj 4250.75 bheje hain. Ab 1000 bhejna chahti hai. Aur kal subah?
@options
- Aaj allow, kyunki per-txn limit 5000 hai
- Aaj reject (4250.75 + 1000 = 5250.75 > 5000); kal subah allow, kyunki clock ke zone ka naya din usage reset karta hai
- Dono din reject
- Aaj allow, kal reject
@answer 2
@explain Daily limit sum pe lagti hai, per-txn alag rule hai. Usage `(day, used)` clock ke zone ke `LocalDate` pe reset hota hai.
:::

::: quiz
@q Idempotency key `t1` se 250.75 ka transfer ho chuka. Client same key `t1` se 99 ka transfer bhejta hai. Sahi behaviour?
@options
- Pehla result (250.75 wala) lauta do
- Naya 99 ka transfer kar do
- `IdempotencyConflictException`: same key alag request ke liye use hui, ye client ka bug hai
- Dono transfers reverse kar do
@answer 3
@explain Key + fingerprint (type, receiver, amount) store hota hai. Fingerprint alag hai toh na purana result sahi hai na naya kaam: error se bug saamne aata hai.
:::

::: quiz
@q Withdraw ka sahi order kya hai?
@options
- Bank payout, phir wallet debit
- Wallet ke lock ke andar debit post, lock chhodo, bank payout; payout fail ho toh REVERSAL post
- Wallet ka lock lo, bank payout, debit, lock chhodo
- Sirf bank payout, ledger baad mein batch mein
@answer 2
@explain Paisa pehle apne ledger mein kat jaaye taaki beech mein koi aur use na kar sake. Bank call lock ke bahar (slow I/O). Failure ka ilaaj naya compensating transaction.
:::

::: quiz
@q Do wallets ke balances `AtomicReference<BigDecimal>` mein hain. Transfer = sender pe CAS, phir receiver pe CAS. Main problem?
@options
- `AtomicReference` `BigDecimal` store nahi kar sakta
- Dono CAS milke atomic nahi: beech mein total galat dikhta hai, aur doosra CAS fail hone pe rollback race-prone hai
- CAS hamesha lock se slow hota hai
- Isse deadlock hota hai
@answer 2
@explain Single-variable CAS ek variable ka invariant bachata hai. Transfer ka invariant (sum same, dono ya koi nahi) do variables pe hai. Java mein multi-variable CAS nahi, toh dono wallets ke locks (order mein).
:::
