# Machine coding: Vending Machine

Vending machine State pattern ka textbook example hai. Machine ki ek "halat" hoti hai (khaali khadi hai, paise daal diye, item gir raha hai, maintenance chal raha hai), aur ek hi button (jaise "select") har halat mein alag kaam karta hai. Interviewer yahi dekhna chahta hai ki tum `if (state == HAS_MONEY && ...)` ke jungle ki jagah har halat ko ek class banate ho ya nahi.

Par asli farak do aur jagah padta hai. **Change dena**: limited coins ke saath "₹6 wapas karo" kabhi kabhi greedy se nahi hota, aur galat change dena paise ka bug hai. **Ek customer ek waqt**: paise daalna, product chunna, change lena ek multi-step baatcheet hai, aur do customers ki baatcheet mix ho gayi toh ek ka paisa doosre ke product mein chala jaayega. Is chapter mein dono ko theek se karenge, [lld-04](#/topic/lld-04) wale process se.

## Problem statement

> Ek vending machine ka software banao. Machine mein product slots hain (code jaise `A1`, naam, price, quantity). Customer coins/notes daalta hai, product code chunta hai, machine product deti hai aur baaki paise wapas karti hai. Customer beech mein cancel kar sakta hai. Operator (admin) machine ko maintenance mein daal ke products aur change ke coins bhar sakta hai.

### Must-haves

1. **Denominations**: ₹1, 2, 5, 10 coins aur ₹20, 50, 100 notes accept karo.
2. **States**: `IDLE`, `HAS_MONEY`, `DISPENSING`, `OUT_OF_SERVICE`. Har state mein har action ka behaviour defined ho.
3. **Purchase**: balance ≥ price ho toh product do, change wapas karo. Kam ho toh batao kitna aur chahiye.
4. **Change-making**: machine ke **actual** coin counts se exact change banao. Change na ban sake toh sale mat karo, customer ko batao.
5. **Product inventory**: sold out product pe clear error.
6. **Cancel/refund**: customer ko wahi coins/notes wapas jo usne daale the.
7. **Admin**: maintenance mode, restock products, load change coins. Ye sirf `OUT_OF_SERVICE` mein.
8. **Concurrency**: machine ek waqt mein ek customer serve kare. Doosra customer beech mein ghus na sake. Admin bhi current customer ke khatam hone ka wait kare.

### Good-to-haves

- Session timeout (customer paise daal ke chala gaya).
- Card/UPI payment.
- Sales report, low-stock alert.
- Multiple items ek transaction mein.

### Input format

Method calls: `openSession(customer)` → `Session` jispe `insert`, `select`, `cancel`, aur `close`. Admin: `setInService`, `restock`, `loadCash`. Text commands ho toh (`INSERT 20`, `SELECT A1`, `CANCEL`) parser alag class mein.

## Clarifying questions

- **Paise kahan jaate hain jab customer daalta hai?** Escrow mein (alag holding area). Sale complete hone pe hi machine ke cash box mein. Cancel pe **wahi** coins wapas. Real machines bhi yahi karti hain, aur isse "₹10 ka note daala, ₹10 ke coins wapas mile" wala confusion nahi hota.
- **Change ke liye customer ke daale coins use ho sakte hain?** Haan. Sale ke waqt escrow cash box mein jaata hai, phir change nikalta hai.
- **Change na ban sake toh?** Sale reject, machine `HAS_MONEY` mein rehti hai. Customer exact paise daal sakta hai ya cancel.
- **Kam paise mein select?** Reject with "insert X more", state same.
- **Sold out pe?** Reject, state same (doosra product chun sakta hai).
- **Customer bina cancel kiye chala gaya?** Session close pe automatic refund (escrow return). Timeout extension mein.
- **Ek transaction mein kitne items?** Ek. Doosra chahiye toh naya transaction (bacha hua change pehle hi wapas mil jaata hai).
- **Admin kab restock kar sakta hai?** Sirf `OUT_OF_SERVICE` mein. Sale chal rahi ho toh maintenance mein nahi daal sakte.
- **Paise ka type?** Integer rupees (koi paise nahi, kyunki ₹1 sabse chhota coin hai). Floating point kabhi nahi.
- **Concurrency?** Machine ek physical device hai: ek customer ek waqt. Software mein multiple threads (customer panel, admin app, remote monitoring) aa sakte hain, toh customer ki poori baatcheet ek session mein serialize hogi.

::: interview
"Change kaise doge?" ka pehla jawab aksar greedy hota hai: sabse bada coin pehle. Indian denominations ke liye **unlimited** coins ho toh greedy optimal hai. Par machine mein coins **limited** hain: ₹6 dena hai, ek ₹5 aur teen ₹2 hain, ₹1 nahi. Greedy ₹5 leta hai aur ₹1 pe atak jaata hai, jabki 2+2+2 possible tha. Ye counter-example khud bolo, interviewer impress hota hai.
:::

## Entities and relationships

| Class | Bucket | Zimmedari |
|---|---|---|
| `Denomination` | Enum | Coin/note aur uski value |
| `Product` | Value object (record) | Code, naam, price (validated) |
| `Purchase` | Value object (record) | Sale ka result: product, paid, change |
| `Slot` | Entity | Ek product + uski quantity |
| `CashBox` | Entity | Denomination → count; total; **bounded change-making** |
| `MachineState` + `IdleState`, `HasMoneyState`, `DispensingState`, `OutOfServiceState` | State | Har halat mein har action ka behaviour |
| `VendingMachine` | Entity / context | Slots, cash box, escrow, current state, lock, current session |
| `Session` | Handle (`AutoCloseable`) | Ek customer ki baatcheet; close pe refund + lock release |
| `VendingException` | Exception | Domain errors with context |

```mermaid
classDiagram
    class MachineState
    <<interface>> MachineState
    VendingMachine "1" *-- "0..*" Slot
    VendingMachine "1" *-- "1" CashBox
    VendingMachine --> MachineState : current
    MachineState <|.. IdleState
    MachineState <|.. HasMoneyState
    MachineState <|.. DispensingState
    MachineState <|.. OutOfServiceState
    Session --> VendingMachine
    Slot --> Product
    VendingMachine ..> Purchase : creates
```

State machine:

```mermaid
stateDiagram-v2
    [*] --> OutOfService
    OutOfService --> Idle : admin: in service
    Idle --> OutOfService : admin: maintenance
    Idle --> HasMoney : insert
    HasMoney --> HasMoney : insert / select fails
    HasMoney --> Idle : cancel or session close
    HasMoney --> Dispensing : select ok
    Dispensing --> Idle : item dropped, change given
    Dispensing --> HasMoney : change impossible
```

## Design decisions and patterns

### State pattern: har action, har halat

4 states × 5 actions (insert, select, cancel, restock, loadCash) = 20 combinations. `switch` se likho toh har method mein 4 cases, aur naya state (jaise `CARD_PAYMENT_PENDING`) jodne pe 5 methods badlo. [State pattern](#/topic/lld-09) mein:

- `MachineState` interface ke har method ka **default** implementation "is halat mein allowed nahi" exception deta hai (ya cancel ke liye "kuch refund nahi").
- Har state sirf wahi methods override karti hai jo uski halat mein valid hain. `IdleState` sirf `insert` aur ek behtar `select` message. `OutOfServiceState` sirf `restock` aur `loadCash`. `DispensingState` kuch override nahi karti: item gir raha hai, sab reject.
- Transition state khud karti hai: `IdleState.insert` → `m.setState(m.hasMoney)`.

Default methods ka faayda: naya action jodo (jaise `tapCard`) toh interface mein ek default "not allowed", aur sirf relevant states override karein. Baaki states ko chhoona nahi padta.

::: note
States machine ke andar fields hain (`m.idle`, `m.hasMoney`), static singletons nahi. Isse har machine ke states apne hain, aur kal kisi state mein data aaye (jaise `HasMoneyState` mein timeout start time) toh bhi do machines mix nahi hongi. States khud stateless hain, saara data `VendingMachine` mein.
:::

### Escrow aur cash box alag

Customer ke paise sale complete hone tak "uske" hain. `escrow` ek alag `EnumMap` hai. Cancel = escrow wapas, cash box ko chhua hi nahi. Sale = escrow cash box mein, phir change nikalo. Change na bane toh escrow wapas nikaal ke state `HAS_MONEY` (rollback). Isse ek invariant milta hai jo test ho sakta hai: **cash box ka total sirf completed sales ki price se badhta hai**.

### Change-making: bounded coin change DP

`CashBox.makeChange(amount)` ek chhota DP hai: `best[i][a]` = pehli `i` denominations se amount `a` banane ke liye kam se kam pieces, har denomination ka count machine mein jitna hai usse zyada nahi. Reconstruct karke `EnumMap` lautata hai, ya `Optional.empty()` agar banana possible nahi. Amounts chhote hain (₹100 tak ka change, 7 denominations), toh ye kuch hazaar operations hain. Ye DSA ka bounded knapsack hai ([DSA track](#/track/dsa) ke DP topics), interview mein isko "bounded coin change" bolo.

Isse ek Strategy ke peeche rakh sakte the (`ChangeMaker`: greedy, DP, "prefer to keep small coins"). Humne `CashBox` ke andar rakha kyunki abhi ek hi rule hai; extension section mein dikhaya kaise nikaalenge.

### Session: ek customer, ek lock

Customer ki baatcheet multi-step hai: insert, insert, select. Har method ko `synchronized` karna **kaafi nahi**: asha ka `insert(20)`, phir ravi ka `insert(10)`, phir asha ka `select` = asha ke paas ₹30 ka balance jisme ravi ke ₹10 hain. Isliye:

- `openSession(customer)` machine ka `ReentrantLock` leta hai aur `Session` lautata hai. Lock session ke poore time tak held rehta hai.
- `Session` `AutoCloseable` hai: `try (Session s = vm.openSession("asha")) { ... }`. Close pe escrow refund aur lock release, chahe beech mein exception aaye ([java-05](#/topic/java-05) try-with-resources).
- Har operation `requireOwner(session)` check karta hai: lock current thread ke paas ho aur session wahi ho. Purana closed session object reuse karo toh reject.
- Lock **fair** hai (`new ReentrantLock(true)`): wait karte customers queue mein aate hain, koi bar-bar aage nahi kood sakta ([mt-04](#/topic/mt-04)).
- `tryOpenSession` `tryLock()` use karta hai: busy ho toh wait ki jagah "machine busy" (UI ke liye).
- Admin methods bhi same lock lete hain, toh restock current customer ke baad hi hoga.

### Jo humne jaan-boojh ke nahi kiya

- **Singleton `VendingMachine`**: ek building mein 10 machines hoti hain. Instance banao, inject karo.
- **`Coin` aur `Note` class hierarchy**: dono ka behaviour same (value). Enum kaafi.
- **Har slot ka alag lock**: ek physical machine, ek customer. Fine-grained locking yahan sirf complexity hai (concurrency section mein detail).
- **`double` money**: kabhi nahi.

### SOLID notes

- **SRP**: `CashBox` change ka math, `Slot` stock, states behaviour, `VendingMachine` orchestration + locking, `Session` customer ka handle.
- **OCP**: naya state = nayi class + kuch transitions. Naya action = interface mein ek default method.
- **LSP**: har state `MachineState` ka contract nibhati hai: ya kaam karti hai ya `VendingException` deti hai, kabhi silently ignore nahi.

## Java code

Poora solution ek file mein. Machine `OUT_OF_SERVICE` mein shuru hoti hai, admin setup karta hai, phir scenarios.

```java run
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;
import java.util.concurrent.locks.*;

// ========== enums, value objects, exceptions ==========
enum Denomination {
    ONE(1), TWO(2), FIVE(5), TEN(10), TWENTY(20), FIFTY(50), HUNDRED(100);

    final int value;
    Denomination(int value) { this.value = value; }
}

record Product(String code, String name, int price) {
    Product {
        if (price <= 0) throw new IllegalArgumentException("price must be positive");
    }
}

record Purchase(String product, int paid, Map<Denomination, Integer> change) {}

class VendingException extends RuntimeException {
    VendingException(String message) { super(message); }
}

// ========== cash: coin/note counts + bounded change-making ==========
final class CashBox {
    private final EnumMap<Denomination, Integer> counts = new EnumMap<>(Denomination.class);

    void add(Denomination d, int n) { counts.merge(d, n, Integer::sum); }
    void addAll(Map<Denomination, Integer> coins) { coins.forEach(this::add); }
    void removeAll(Map<Denomination, Integer> coins) { coins.forEach((d, n) -> counts.merge(d, -n, Integer::sum)); }
    int total() { return counts.entrySet().stream().mapToInt(e -> e.getKey().value * e.getValue()).sum(); }
    Map<Denomination, Integer> snapshot() { return new EnumMap<>(counts); }

    // Fewest coins/notes that make exactly `amount` with the counts we actually have (bounded coin change, DP).
    // Greedy is not enough once counts are limited: 6 from {5 x1, 2 x3} needs 2+2+2.
    Optional<Map<Denomination, Integer>> makeChange(int amount) {
        Denomination[] ds = Denomination.values();
        int inf = Integer.MAX_VALUE / 2;
        int[][] best = new int[ds.length + 1][amount + 1];          // best[i][a]: min pieces using the first i kinds
        int[][] used = new int[ds.length + 1][amount + 1];          // how many of kind i-1 that answer uses
        Arrays.fill(best[0], inf);
        best[0][0] = 0;
        for (int i = 1; i <= ds.length; i++) {
            int v = ds[i - 1].value, have = counts.getOrDefault(ds[i - 1], 0);
            for (int a = 0; a <= amount; a++) {
                best[i][a] = inf;
                for (int k = 0; k <= have && k * v <= a; k++) {
                    int cand = best[i - 1][a - k * v] + k;
                    if (cand < best[i][a]) { best[i][a] = cand; used[i][a] = k; }
                }
            }
        }
        if (best[ds.length][amount] >= inf) return Optional.empty();
        Map<Denomination, Integer> change = new EnumMap<>(Denomination.class);
        for (int i = ds.length, a = amount; i > 0; i--) {
            int k = used[i][a];
            if (k > 0) change.put(ds[i - 1], k);
            a -= k * ds[i - 1].value;
        }
        return Optional.of(change);
    }
}

final class Slot {
    final Product product;
    int quantity;
    Slot(Product product, int quantity) { this.product = product; this.quantity = quantity; }
}

// ========== State pattern ==========
interface MachineState {
    String name();
    default void insert(VendingMachine m, Denomination d) { throw new VendingException("cannot insert money: " + name()); }
    default Purchase select(VendingMachine m, String code) { throw new VendingException("cannot select: " + name()); }
    default Map<Denomination, Integer> cancel(VendingMachine m) { return Map.of(); }   // nothing to refund
    default void restock(VendingMachine m, Product p, int qty) { throw new VendingException("restock needs OUT_OF_SERVICE, machine is " + name()); }
    default void loadCash(VendingMachine m, Denomination d, int n) { throw new VendingException("loading cash needs OUT_OF_SERVICE, machine is " + name()); }
}

final class IdleState implements MachineState {
    public String name() { return "IDLE"; }
    public void insert(VendingMachine m, Denomination d) { m.escrow(d); m.setState(m.hasMoney); }
    public Purchase select(VendingMachine m, String code) { throw new VendingException("insert money first"); }
}

final class HasMoneyState implements MachineState {
    public String name() { return "HAS_MONEY"; }
    public void insert(VendingMachine m, Denomination d) { m.escrow(d); }

    public Purchase select(VendingMachine m, String code) {
        Slot slot = m.slot(code);
        if (slot.quantity == 0) throw new VendingException(slot.product.name() + " is sold out, pick another or cancel");
        int balance = m.balance();
        if (balance < slot.product.price())
            throw new VendingException("insert " + (slot.product.price() - balance) + " more for " + slot.product.name());
        m.setState(m.dispensing);
        try {
            return m.completeSale(slot);                     // throws if change cannot be made
        } catch (VendingException e) {
            m.setState(this);                                 // stay: customer may add exact money or cancel
            throw e;
        }
    }

    public Map<Denomination, Integer> cancel(VendingMachine m) {
        Map<Denomination, Integer> refund = m.returnEscrow();
        m.setState(m.idle);
        return refund;
    }
}

final class DispensingState implements MachineState {               // the motor is running: reject everything
    public String name() { return "DISPENSING"; }
}

final class OutOfServiceState implements MachineState {
    public String name() { return "OUT_OF_SERVICE"; }
    public void restock(VendingMachine m, Product p, int qty) { m.putStock(p, qty); }
    public void loadCash(VendingMachine m, Denomination d, int n) { m.cash().add(d, n); }
}

// ========== the machine: one lock, one customer session at a time ==========
final class VendingMachine {
    final MachineState idle = new IdleState(), hasMoney = new HasMoneyState(),
            dispensing = new DispensingState(), outOfService = new OutOfServiceState();

    private final ReentrantLock lock = new ReentrantLock(true);       // fair: waiting customers form a queue
    private final Map<String, Slot> slots = new TreeMap<>();          // all fields below guarded by lock
    private final CashBox cash = new CashBox();
    private final EnumMap<Denomination, Integer> escrow = new EnumMap<>(Denomination.class);
    private MachineState state = outOfService;                        // starts empty, admin sets it up
    private Session current;

    // ----- customer side -----
    Session openSession(String customer) {                            // blocks while someone else is buying
        lock.lock();
        return startSession(customer);
    }

    Optional<Session> tryOpenSession(String customer) {               // "machine busy" instead of waiting
        return lock.tryLock() ? Optional.of(startSession(customer)) : Optional.empty();
    }

    private Session startSession(String customer) {
        if (state == outOfService) { lock.unlock(); throw new VendingException("out of service"); }
        current = new Session(this, customer);
        return current;
    }

    void insert(Session s, Denomination d) { requireOwner(s); state.insert(this, d); }
    Purchase select(Session s, String code) { requireOwner(s); return state.select(this, code); }
    Map<Denomination, Integer> cancel(Session s) { requireOwner(s); return state.cancel(this); }

    Map<Denomination, Integer> endSession(Session s) {
        requireOwner(s);
        try {
            return state.cancel(this);                                // walk-away: refund whatever is in escrow
        } finally {
            current = null;
            lock.unlock();
        }
    }

    private void requireOwner(Session s) {
        if (!lock.isHeldByCurrentThread() || current != s) throw new VendingException("session is not active");
    }

    // ----- admin side: waits for the current customer to finish -----
    void setInService(boolean on) {
        withLock(() -> {
            if (state == hasMoney || state == dispensing) throw new VendingException("a sale is in progress");
            state = on ? idle : outOfService;
        });
    }
    void restock(Product p, int qty) { withLock(() -> state.restock(this, p, qty)); }
    void loadCash(Denomination d, int n) { withLock(() -> state.loadCash(this, d, n)); }
    int cashTotal() { lock.lock(); try { return cash.total(); } finally { lock.unlock(); } }
    int stockOf(String code) { lock.lock(); try { return slot(code).quantity; } finally { lock.unlock(); } }
    String stateName() { lock.lock(); try { return state.name(); } finally { lock.unlock(); } }

    private void withLock(Runnable r) { lock.lock(); try { r.run(); } finally { lock.unlock(); } }

    // ----- helpers for the states (always called with the lock held) -----
    void setState(MachineState s) { state = s; }
    CashBox cash() { return cash; }
    void escrow(Denomination d) { escrow.merge(d, 1, Integer::sum); }
    int balance() { return escrow.entrySet().stream().mapToInt(e -> e.getKey().value * e.getValue()).sum(); }

    Map<Denomination, Integer> returnEscrow() {
        Map<Denomination, Integer> back = new EnumMap<>(escrow);      // the very coins the customer inserted
        escrow.clear();
        return back;
    }

    Slot slot(String code) {
        Slot s = slots.get(code);
        if (s == null) throw new VendingException("no product " + code);
        return s;
    }

    void putStock(Product p, int qty) {
        if (qty <= 0) throw new IllegalArgumentException("quantity must be positive");
        slots.computeIfAbsent(p.code(), c -> new Slot(p, 0)).quantity += qty;
    }

    Purchase completeSale(Slot slot) {
        int paid = balance();
        cash.addAll(escrow);                                          // inserted coins can be used as change
        Optional<Map<Denomination, Integer>> change = cash.makeChange(paid - slot.product.price());
        if (change.isEmpty()) {
            cash.removeAll(escrow);                                   // undo: escrow still belongs to the customer
            throw new VendingException("cannot make change of " + (paid - slot.product.price()) + ", use exact money");
        }
        cash.removeAll(change.get());
        escrow.clear();
        slot.quantity--;                                              // the motor drops one item
        state = idle;
        return new Purchase(slot.product.name(), paid, change.get());
    }
}

final class Session implements AutoCloseable {
    private final VendingMachine machine;
    final String customer;
    private Map<Denomination, Integer> refundOnClose = Map.of();
    private boolean closed;

    Session(VendingMachine machine, String customer) { this.machine = machine; this.customer = customer; }

    void insert(Denomination d) { machine.insert(this, d); }
    Purchase select(String code) { return machine.select(this, code); }
    Map<Denomination, Integer> cancel() { return machine.cancel(this); }
    Map<Denomination, Integer> refundOnClose() { return refundOnClose; }

    @Override public void close() {
        if (closed) return;
        closed = true;
        refundOnClose = machine.endSession(this);
    }
}

// ========== driver ==========
class Main {
    public static void main(String[] args) throws Exception {
        VendingMachine vm = new VendingMachine();
        vm.restock(new Product("A1", "Chips", 15), 2);
        vm.restock(new Product("A2", "Cola", 40), 5);
        vm.restock(new Product("B1", "Candy", 14), 3);
        vm.loadCash(Denomination.FIVE, 1);
        vm.loadCash(Denomination.TWO, 3);
        vm.loadCash(Denomination.TEN, 2);
        vm.setInService(true);
        System.out.println("-- setup: state " + vm.stateName() + ", cash " + vm.cashTotal());

        System.out.println("-- limited coins: greedy would fail, DP finds 2+2+2");
        try (Session s = vm.openSession("ravi")) {
            s.insert(Denomination.TWENTY);
            System.out.println(s.select("B1"));                     // change 6: greedy takes FIVE, then needs ONE (none)
        }

        System.out.println("-- happy path with change");
        try (Session s = vm.openSession("asha")) {
            s.insert(Denomination.TWENTY);
            System.out.println(s.select("A1"));                     // 20 - 15 = 5
        }

        System.out.println("-- not enough money, then top-up");
        try (Session s = vm.openSession("meera")) {
            s.insert(Denomination.TWENTY);
            attempt(() -> s.select("A2"));
            s.insert(Denomination.TWENTY);
            System.out.println(s.select("A2"));
        }

        System.out.println("-- cancel returns the same coins");
        try (Session s = vm.openSession("kabir")) {
            s.insert(Denomination.TEN);
            s.insert(Denomination.FIVE);
            System.out.println("refund: " + s.cancel());
            attempt(() -> s.select("A1"));                          // back to IDLE
        }

        System.out.println("-- change impossible, customer walks away (refund on close)");
        Session walkAway;
        try (Session s = vm.openSession("dev")) {
            walkAway = s;
            s.insert(Denomination.HUNDRED);
            attempt(() -> s.select("B1"));                          // 86 change: no way with what is left
        }
        System.out.println("refund on close: " + walkAway.refundOnClose());

        System.out.println("-- edge cases");
        Session zoyaSession;
        try (Session s = vm.openSession("zoya")) {
            zoyaSession = s;
            attempt(() -> s.select("A1"));                          // no money yet
            s.insert(Denomination.TEN);
            s.insert(Denomination.FIVE);
            attempt(() -> s.select("Z9"));
            System.out.println(s.select("A1"));                     // exact money, last packet of chips
            s.insert(Denomination.TEN);
            attempt(() -> s.select("A1"));                          // sold out
            attempt(() -> vm.restock(new Product("A1", "Chips", 15), 5));   // admin needs OUT_OF_SERVICE
        }
        System.out.println("refund on close: " + zoyaSession.refundOnClose());
        attempt(() -> walkAway.insert(Denomination.ONE));             // old session object reused

        System.out.println("-- busy: a second customer cannot jump in mid-session");
        try (Session s = vm.openSession("asha")) {
            s.insert(Denomination.TWENTY);
            AtomicReference<String> seen = new AtomicReference<>();
            Thread other = new Thread(() -> seen.set(vm.tryOpenSession("ravi").isPresent() ? "got in" : "machine busy"));
            other.start();
            other.join();                                          // print only after the other thread is done
            System.out.println("ravi tries while asha is buying: " + seen.get());
            s.insert(Denomination.TWENTY);
            System.out.println(s.select("A2"));
        }

        System.out.println("-- maintenance");
        vm.setInService(false);
        attempt(() -> vm.openSession("late"));
        vm.restock(new Product("A1", "Chips", 15), 12);
        vm.loadCash(Denomination.FIVE, 20);
        vm.setInService(true);
        System.out.println("A1 stock " + vm.stockOf("A1") + ", cash " + vm.cashTotal() + ", state " + vm.stateName());

        System.out.println("-- concurrency: 20 customers, 12 chips, one machine");
        concurrencyDemo(vm);
    }

    static void concurrencyDemo(VendingMachine vm) throws Exception {
        int cashBefore = vm.cashTotal();
        AtomicInteger served = new AtomicInteger(), soldOut = new AtomicInteger();
        AtomicInteger paidIn = new AtomicInteger(), paidBack = new AtomicInteger();
        CountDownLatch start = new CountDownLatch(1);
        try (ExecutorService pool = Executors.newFixedThreadPool(8)) {
            for (int i = 0; i < 20; i++) {
                String name = "c" + i;
                pool.submit(() -> {
                    start.await();
                    try (Session s = vm.openSession(name)) {          // waits in the fair queue
                        s.insert(Denomination.TWENTY);
                        paidIn.addAndGet(20);
                        try {
                            Purchase p = s.select("A1");
                            served.incrementAndGet();
                            paidBack.addAndGet(sum(p.change()));
                        } catch (VendingException e) {
                            soldOut.incrementAndGet();
                            paidBack.addAndGet(sum(s.cancel()));
                        }
                    }
                    return null;
                });
            }
            start.countDown();
        }
        System.out.println("served: " + served + ", sold out + refunded: " + soldOut + ", A1 left: " + vm.stockOf("A1"));
        System.out.println("customers paid " + paidIn + ", got back " + paidBack + ", machine cash grew by "
                + (vm.cashTotal() - cashBefore) + " (= 12 x 15), state " + vm.stateName());
    }

    static int sum(Map<Denomination, Integer> coins) {
        return coins.entrySet().stream().mapToInt(e -> e.getKey().value * e.getValue()).sum();
    }

    static void attempt(Runnable action) {
        try {
            action.run();
            System.out.println("ok");
        } catch (VendingException | IllegalArgumentException e) {
            System.out.println("rejected: " + e.getMessage());
        }
    }
}
```

```output
-- setup: state IDLE, cash 31
-- limited coins: greedy would fail, DP finds 2+2+2
Purchase[product=Candy, paid=20, change={TWO=3}]
-- happy path with change
Purchase[product=Chips, paid=20, change={FIVE=1}]
-- not enough money, then top-up
rejected: insert 20 more for Cola
Purchase[product=Cola, paid=40, change={}]
-- cancel returns the same coins
refund: {FIVE=1, TEN=1}
rejected: insert money first
-- change impossible, customer walks away (refund on close)
rejected: cannot make change of 86, use exact money
refund on close: {HUNDRED=1}
-- edge cases
rejected: insert money first
rejected: no product Z9
Purchase[product=Chips, paid=15, change={}]
rejected: Chips is sold out, pick another or cancel
rejected: restock needs OUT_OF_SERVICE, machine is HAS_MONEY
refund on close: {TEN=1}
rejected: session is not active
-- busy: a second customer cannot jump in mid-session
ravi tries while asha is buying: machine busy
Purchase[product=Cola, paid=40, change={}]
-- maintenance
rejected: out of service
A1 stock 12, cash 255, state IDLE
-- concurrency: 20 customers, 12 chips, one machine
served: 12, sold out + refunded: 8, A1 left: 0
customers paid 400, got back 220, machine cash grew by 180 (= 12 x 15), state IDLE
```

Output check karo:

- **Setup**: cash = 5 + 2×3 + 10×2 = 31.
- **Limited coins**: candy ₹14, ₹20 diya, change ₹6. Cash mein ek ₹5, teen ₹2, ₹1 koi nahi. Greedy ₹5 leke atak jaata; DP ne `{TWO=3}` diya.
- **Happy path**: chips ₹15, ₹20 diya, change `{FIVE=1}` (wahi ek ₹5).
- **Top-up**: ₹20 mein cola (₹40) → "insert 20 more", state `HAS_MONEY` raha, doosra ₹20 daala, sale ho gayi, change `{}`.
- **Cancel**: ₹10 + ₹5 wapas, **wahi** pieces. Phir `select` → "insert money first" (state `IDLE`).
- **Change impossible**: ₹100 mein candy, ₹86 change chahiye; cash mein bas ₹20 notes aur ₹10 coins hain (₹2 aur ₹5 khatam), toh 86 ban hi nahi sakta. Sale reject, customer chala gaya, session close pe ₹100 note wapas.
- **Edge cases**: bina paise select, galat code, exact money sale (chips ka aakhri packet), sold out, sale ke beech restock (same thread se, toh lock reentrant hai, par state `HAS_MONEY` hai: reject), close pe ₹10 refund, closed session ka reuse.
- **Busy**: asha ke session ke beech ravi ke thread ka `tryOpenSession` → "machine busy".
- **Maintenance**: out of service mein session nahi khulta. Restock + ₹5 × 20 load, phir in service.
- **Concurrency**: 20 customers, 12 chips: exactly 12 served, 8 ko sold out + full refund. Paise ka hisaab: customers ne 400 diye, 220 wapas (12 × 5 change + 8 × 20 refund), machine ka cash 180 badha = 12 × 15. Paisa na bana, na gaya.

## Walkthrough

### Ek purchase ka flow

```mermaid
sequenceDiagram
    participant C as Customer
    participant S as Session
    participant M as VendingMachine
    participant H as HasMoneyState
    participant B as CashBox
    C->>M: openSession(asha) takes the lock
    C->>S: insert(TWENTY)
    S->>M: insert, IdleState escrows, state HAS_MONEY
    C->>S: select(A1)
    S->>M: select
    M->>H: select(m, A1)
    H->>H: stock and balance ok, state DISPENSING
    H->>M: completeSale(slot)
    M->>B: addAll(escrow), makeChange(5)
    B-->>M: one FIVE coin
    M-->>C: Purchase with change, state IDLE
    C->>S: close(): nothing in escrow, unlock
```

1. **`openSession`**: lock lo. Machine out of service hai toh lock chhod ke exception. Warna `current = new Session(...)`.
2. **`insert`**: `requireOwner`, phir `state.insert`. Idle mein escrow + `HAS_MONEY`; HasMoney mein sirf escrow badhta hai.
3. **`select`**: `HasMoneyState` teen checks karti hai (product hai? stock hai? balance kaafi?), phir `DISPENSING` set karke `completeSale`.
4. **`completeSale`**: escrow cash box mein, `makeChange(paid - price)`. Na bane toh escrow cash box se wapas nikalo aur exception (state `HAS_MONEY` pe wapas, `HasMoneyState.select` ka catch). Bane toh change cash box se nikalo, escrow clear, `quantity--`, state `IDLE`, `Purchase` return.
5. **`close`**: `state.cancel` (HasMoney mein escrow refund, Idle mein khaali), `current = null`, unlock. `finally` mein, toh unlock kabhi nahi chhootta.

### `DispensingState` ka kya kaam jab sab synchronous hai?

Humare in-memory version mein `DISPENSING` sirf `completeSale` ke andar ek pal ke liye hai, aur lock ki wajah se doosra thread use dekh hi nahi sakta. Phir bhi rakha kyunki:

- Real hardware mein motor ghoomne mein ek-do second lagte hain, aur "item gira" ek sensor callback se aata hai. Tab `select` sirf motor start karega aur state `DISPENSING` rahegi jab tak callback na aaye. Us beech insert/select/cancel sab reject, jo humari state already karti hai.
- Agar `completeSale` ke andar se koi listener (jaise sales report) machine ko re-entrantly call kare, toh state galat action rok degi.
- Interviewer ka "dispensing ke beech cancel dabaya toh?" ka jawab code mein dikh jaata hai.

### Har class kyun hai

- `CashBox` change ka logic aur counts saath rakhta hai (Information Expert). Test bhi akele ho sakta hai: counts daalo, `makeChange` assert karo.
- `Slot` mutable quantity ke saath ek chhota entity hai; `Product` immutable record.
- `Session` customer ko ek handle deta hai jisse wo machine ke "andar" ke methods direct call nahi karta, aur try-with-resources se cleanup guaranteed.
- `VendingMachine` context hai: data + lock + state, aur states ko chhote helpers deta hai (`escrow`, `balance`, `completeSale`).

## Concurrency

### Kyun "ek customer ek waqt" zaroori hai

Machine ka mutable state: `escrow`, `state`, `slots`, `cash`, `current`. Customer ka kaam in sab pe ek **sequence** hai. Teen tarah ka bigaad ho sakta hai:

1. **Balance mix**: do customers ke inserts ek escrow mein. Asha ke paise se ravi ko item.
2. **State mix**: asha `HAS_MONEY` mein hai, ravi `cancel` dabata hai, asha ke paise ravi ke haath.
3. **Lost update**: do threads `slot.quantity--` ek saath, ek decrement kho gaya, machine 1 extra item "bechti" hai jo hai hi nahi.

Per-method `synchronized` sirf 3 ko theek karta hai. 1 aur 2 ke liye **poori baatcheet** ek unit honi chahiye. Isliye session = lock held for the session.

### Humara approach

| Concern | Mechanism |
|---|---|
| Ek waqt ek customer | `ReentrantLock` session ke start pe `lock()`, close pe `unlock()` |
| Queue order | Fair lock: wait karne wale FIFO-ish order mein |
| "Busy" message bina wait | `tryLock()` (`tryOpenSession`) |
| Doosra thread kisi aur ke session pe call kare | `requireOwner`: `lock.isHeldByCurrentThread()` + session identity |
| Exception ke baad bhi unlock | `close()` mein `finally`, try-with-resources |
| Admin vs customer | Admin methods same lock lete hain; state check (`OUT_OF_SERVICE`) alag se |

`ReentrantLock` kyun, `synchronized` kyun nahi? Session ka lock ek method mein leke doosre method (`close`) mein chhodna hai. `synchronized` block ek hi scope mein lock/unlock karta hai, wo kaam nahi karega. Saath mein `tryLock`, fairness aur `isHeldByCurrentThread` bhi sirf `ReentrantLock` deta hai ([mt-04](#/topic/mt-04)).

Lock reentrant hai, isliye session wala thread admin method call kare (demo mein `restock`) toh deadlock nahi hota; state check usse reject kar deta hai.

### Demo ka concurrency scenario

20 threads ek saath `openSession` karte hain. Ek andar, 19 lock pe wait. Har customer apna poora kaam karke close karta hai, agla aata hai. 12 ko chips milti hai, baaki 8 ko "sold out" aur `cancel` se poore ₹20. Counts har run mein same hain kyunki har session serialize hai; sirf **kaunse** 12 customers jeete ye order pe depend karta hai, aur hum wo print nahi karte. Paise ka hisaab (400 in, 220 out, 180 machine mein) conservation invariant hai jo kisi bhi interleaving mein sach rehna chahiye.

### Risk: session lock "insaan ke time" tak held hai

Customer paise daal ke 5 minute sochta rahe toh lock 5 minute held. Physical machine ke liye ye sahi behaviour hai (doosra customer bhi wait hi karega). Par:

- **Timeout zaroori**: customer chala gaya aur close kabhi nahi hua (UI crash) toh machine hamesha ke liye locked. Extension mein injected clock ke saath idle timeout.
- **Lock thread-bound hai**: `ReentrantLock` usi thread se unlock hona chahiye jisne liya. Agar customer ke requests alag-alag threads pe aate hain (jaise web server ka har HTTP request naye thread pe), toh thread-bound lock nahi chalega. Tab session ko lock ki jagah **ownership token** banao: `AtomicReference<String> owner` pe `compareAndSet(null, customerId)` se session shuru, har request mein customer id check, aur operations ke liye ek chhota internal lock. Ye interviewer ko batao; humara demo ek thread per customer maanta hai.

### Alternatives

| Approach | Kab |
|---|---|
| Session lock (humara) | Ek physical machine, ek customer, ek thread per customer |
| Owner token (CAS) + short internal lock | Requests alag threads pe (web/API), timeout aasaan |
| Single-writer command queue | Machine ka ek controller thread, sab actions events (`Insert`, `Select`) queue mein; hardware integration ke liye natural |
| Per-slot locks | Kai customers ek saath alag slots (jaise ek bada kiosk with multiple dispensers); single machine ke liye overkill |

## Extensions the interviewer will ask for

### 1. "Session timeout: customer paise daal ke chala gaya"

- `TimeSource` inject karo, `Session` mein `lastActivity`.
- Har operation pe `lastActivity = now`. Ek scheduled job (ya agle `openSession` ka attempt) dekhe: `now - lastActivity > 60s` toh auto-cancel + refund to "return tray" + session end.
- Thread-bound lock ke saath ye mushkil hai (scheduler thread unlock nahi kar sakta), isliye ye extension owner-token design ki taraf le jaata hai. Ye trade-off bolo.

### 2. "Card / UPI payment"

Nayi state `PaymentPendingState`: `IDLE` se `selectWithCard(code)` → payment gateway ko request (lock ke **bahar**, kyunki network slow hai) → callback pe `DISPENSING` ya `IDLE`. Payment ko ek `PaymentMethod` interface ke peeche rakho (`CashPayment` mein escrow logic, `CardPayment` mein gateway). Interface mein naya default method `paymentResult(...)`, sirf `PaymentPendingState` override kare.

### 3. "Change ka rule badlo: chhote coins bachao"

`CashBox` se change logic ek `ChangeMaker` Strategy ([lld-09](#/topic/lld-09)) mein nikaalo:

```java
import java.util.*;

public class ChangeMakers {
    enum Denomination {
        ONE(1), TWO(2), FIVE(5), TEN(10);
        final int value;
        Denomination(int value) { this.value = value; }
    }

    interface ChangeMaker {
        Optional<Map<Denomination, Integer>> make(int amount, Map<Denomination, Integer> available);
    }

    // Largest first, limited by what is available. Fast, but can fail when a solution exists.
    static final class Greedy implements ChangeMaker {
        public Optional<Map<Denomination, Integer>> make(int amount, Map<Denomination, Integer> available) {
            Map<Denomination, Integer> out = new EnumMap<>(Denomination.class);
            Denomination[] ds = Denomination.values();
            for (int i = ds.length - 1; i >= 0 && amount > 0; i--) {
                int take = Math.min(available.getOrDefault(ds[i], 0), amount / ds[i].value);
                if (take > 0) { out.put(ds[i], take); amount -= take * ds[i].value; }
            }
            return amount == 0 ? Optional.of(out) : Optional.empty();
        }
    }

    public static void main(String[] args) {
        Map<Denomination, Integer> box = Map.of(Denomination.FIVE, 1, Denomination.TWO, 3);
        System.out.println(new Greedy().make(6, box));   // Optional.empty: took 5, then needed a 1
        System.out.println(new Greedy().make(7, box));   // Optional[{TWO=1, FIVE=1}]
    }
}
```

`CashBox` constructor mein `ChangeMaker` inject, `makeChange` usse delegate. DP wala version (humara) default, greedy sirf comparison ke liye, aur "prefer keeping ₹1 coins" jaisa rule ek aur implementation.

### 4. "Low stock / low change alert"

Observer ([lld-09](#/topic/lld-09)): `MachineListener` with `onLowStock(code, qty)` aur `onLowChange(denomination)`. `completeSale` ke baad check, par listener ko **lock ke bahar** call karo (events ek list mein collect karo, unlock ke baad fire). Warna slow alert (SMS) poori machine rok dega.

### 5. "Sales report / audit"

Har `Purchase` aur refund ko ek `Transaction` record bana ke repository mein append karo (id, time, product, paid, change). Admin report `TreeMap<String, Integer>` by product. Persistence chahiye toh repository interface ke peeche file/DB. Cash reconciliation: `cash total = float + sum(sales)` invariant daily check.

### 6. "Ek transaction mein multiple items"

`HasMoneyState` mein `select` ki jagah `addToCart(code)` aur `checkout()`. Cart `Session` mein. Checkout pe saare items ka stock check aur change ek saath (all-or-nothing), phir sab dispense. Partial dispense failure (ek item atak gaya) pe us item ka refund: ye compensation logic interviewer ke saath discuss karo.

## Common mistakes

- **`switch (state)` har method mein**: naya state ya action = har jagah change. State pattern.
- **Change ke liye seedha greedy, bina counts dekhe**: machine "₹6 change" bolke ₹5 de deti hai aur ₹1 bhool jaati hai, ya negative coin count. Bounded change, aur na bane toh sale reject.
- **Change pehle check nahi kiya, item pehle gira diya**: item gaya, change nahi bana. Pehle change compute (aur reserve), phir dispense.
- **Inserted paise seedha cash box mein**: cancel pe "kaunse coins wapas karein?" ka jawab nahi, aur failed sale pe rollback mushkil. Escrow alag rakho.
- **Per-method `synchronized` ko "thread-safe" maan lena**: do customers ke steps interleave ho ke balance mix. Session-level exclusion chahiye.
- **Lock exception pe nahi chhoota**: `unlock` `finally` mein nahi, toh ek failed sale ke baad machine hamesha ke liye locked. Try-with-resources/`finally`.
- **Admin restock bina state check**: customer ke beech stock/price badal gaye. `OUT_OF_SERVICE` mein hi.
- **`double` money**, ya `float` balance.
- **Sold out / insufficient money pe state reset**: customer ke paise gayab ya escrow clear. Error pe state same rakho.

## Quick recap

- States: `IDLE`, `HAS_MONEY`, `DISPENSING`, `OUT_OF_SERVICE`. Interface ke default methods "not allowed", har state sirf valid actions override kare.
- Escrow alag: cancel pe wahi coins wapas, sale pe escrow cash box mein, change na bane toh rollback.
- Change-making: limited coins ke saath greedy fail ho sakta hai (₹6 from {5×1, 2×3}); bounded coin change DP.
- Sale order: stock check → balance check → change compute → dispense. Item tabhi gire jab change pakka ho.
- Ek customer ek waqt: session = machine ka fair `ReentrantLock`, close pe refund + unlock (try-with-resources).
- `tryLock` se "machine busy", `isHeldByCurrentThread` + session identity se galat caller reject.
- Admin same lock + sirf `OUT_OF_SERVICE` mein restock/load cash.
- Money integer mein; conservation invariant: cash box sirf sales ki price se badhta hai.

::: card
@q Vending machine mein State pattern kaise lagaya?
@a `MachineState` interface mein har action (insert, select, cancel, restock, loadCash) ka default implementation "is state mein allowed nahi" hai. `IdleState`, `HasMoneyState`, `DispensingState`, `OutOfServiceState` sirf wahi methods override karte hain jo unki halat mein valid hain, aur transition khud karte hain. Naya state = nayi class; naya action = interface mein ek default method.
:::

::: card
@q Change dene ke liye greedy kab fail hota hai?
@a Jab coins limited hon. ₹6 dena hai, machine mein ek ₹5 aur teen ₹2 hain, ₹1 nahi: greedy ₹5 leke ₹1 pe atak jaata hai, jabki 2+2+2 possible tha. Unlimited coins ke saath Indian denominations pe greedy theek hai, par machine ke real counts ke saath bounded coin change DP chahiye (ya backtracking).
:::

::: card
@q Escrow kya hai aur kyun rakha?
@a Customer ke daale paise sale complete hone tak ek alag holding area (escrow) mein rehte hain, cash box mein nahi. Cancel pe wahi coins wapas. Sale pe escrow cash box mein jaata hai aur change nikalta hai; change na bane toh escrow wapas nikaal ke rollback. Invariant: cash box sirf completed sales ki price se badhta hai.
:::

::: card
@q Sale ka sahi order kya hai?
@a Product exist + stock check, balance ≥ price check, change compute (aur cash box se reserve), tab dispense, tab stock decrement aur state `IDLE`. Item pehle gira diya aur change baad mein fail hua toh machine ka nuksaan. Koi bhi check fail ho toh state `HAS_MONEY` hi rahe, paise customer ke.
:::

::: card
@q Har method `synchronized` kar diya, kya machine thread-safe hai?
@a Individual methods haan, par customer ki baatcheet (insert, insert, select) multi-step hai. Do customers ke steps interleave hue toh ek ka balance doosre ke select mein use ho jaayega. Isliye poora session exclusive chahiye: session open pe lock, close pe unlock.
:::

::: card
@q Session ke liye `ReentrantLock` kyun, `synchronized` kyun nahi?
@a Lock `openSession` mein lena hai aur `close` mein chhodna hai, yaani alag methods mein; `synchronized` ek block ke scope mein hi lock/unlock karta hai. `ReentrantLock` deta hai: alag methods mein lock/unlock, `tryLock` (machine busy), fairness (FIFO queue), aur `isHeldByCurrentThread` (galat caller pakadna).
:::

::: card
@q Session lock exception ke baad bhi release ho, ye kaise ensure kiya?
@a `Session` `AutoCloseable` hai aur customer code `try (Session s = vm.openSession(..))` use karta hai. `close()` escrow refund karta hai aur `finally` mein `current = null` + `unlock()`. Beech mein koi bhi exception aaye, lock chhootega aur paise wapas honge.
:::

::: card
@q Customer paise daal ke chala gaya, close kabhi nahi hua. Kya hoga aur fix kya hai?
@a Thread-bound lock hamesha held rahega aur machine atak jaayegi. Fix: injected clock ke saath idle timeout, jo auto-cancel karke paise return tray mein de. Par timeout doosre thread se unlock nahi kar sakta, isliye production mein lock ki jagah ownership token (`AtomicReference<String> owner` + CAS) aur har operation ke liye chhota internal lock better hai.
:::

::: card
@q `DispensingState` kyun rakha jab sale synchronous hai?
@a Real machine mein motor chalne aur "item gira" sensor callback ke beech time lagta hai; us waqt insert/select/cancel reject hone chahiye. State already ye karti hai, toh hardware async hone pe bas transition callback pe shift hoga. Re-entrant calls (listener se) bhi isse ruk jaate hain.
:::

::: card
@q Admin restock kab aur kaise kar sakta hai?
@a Sirf `OUT_OF_SERVICE` mein: baaki states ka default `restock` reject karta hai. Admin methods machine ka same lock lete hain, toh current customer ke khatam hone ka wait karte hain. Sale chal rahi ho (`HAS_MONEY`/`DISPENSING`) toh maintenance mein daalna bhi reject, warna escrow ke paise kho jaate.
:::

::: card
@q Change-making rule badalna ho (jaise ₹1 coins bachao) toh?
@a Change logic ko `ChangeMaker` Strategy mein nikaalo (DP, greedy, prefer-large-coins), `CashBox` ke constructor mein inject karo aur `makeChange` delegate kare. States aur machine untouched. Ye OCP hai: rule badla, class nayi, baaki code same.
:::

::: quiz
@q Machine mein ₹5 × 1 aur ₹2 × 3 hain, ₹1 koi nahi. ₹6 change dena hai. Greedy (largest first, available counts tak) kya karega?
@options
- 5 + 1 dega
- ₹5 lega, phir ₹1 na hone se fail ho jaayega, jabki 2 + 2 + 2 possible tha
- 2 + 2 + 2 dega
- 5 + 2 dega aur ₹1 extra wapas lega
@answer 2
@explain Greedy pehle sabse bada fit hone wala coin uthata hai aur peeche nahi dekhta. Limited counts ke saath ye solution miss kar deta hai. Bounded coin change DP (ya backtracking) sahi jawab deta hai.
:::

::: quiz
@q `HAS_MONEY` state mein customer ne select kiya, balance kaafi hai par change nahi ban sakta. Sahi behaviour?
@options
- Item de do, change baad mein admin dega
- Sale reject, escrow customer ka hi rahe aur state `HAS_MONEY`; customer exact paise daale ya cancel kare
- State `IDLE` kar do aur paise machine mein rakh lo
- Machine ko `OUT_OF_SERVICE` mein daal do
@answer 2
@explain Change pakka hone se pehle item nahi girta. Failure pe rollback: escrow cash box se wapas, state same. Customer ka paisa kabhi chupchaap gayab nahi hona chahiye.
:::

::: quiz
@q Har method `synchronized` hai. Asha `insert(20)`, ravi (doosre thread se) `insert(10)`, asha `select("A2")` (price 30). Kya hoga?
@options
- Asha ka select fail hoga kyunki uske paas 20 hi hain
- Asha ko item mil jaayega ravi ke ₹10 se; per-method lock poori baatcheet ko protect nahi karta
- Deadlock
- Ravi ka insert automatically reject ho jaayega
@answer 2
@explain Har method atomic hai par sequence nahi. Escrow shared hai, toh balance 30 ho gaya. Session-level exclusion (session ke poore time ka lock ya owner token) chahiye.
:::

::: quiz
@q Session lock ke liye `ReentrantLock` chuna. `synchronized` kyun nahi chalta yahan?
@options
- `synchronized` slow hai
- Lock `openSession` mein lena aur `close` mein chhodna hai (alag methods); `synchronized` block-scoped hai. Saath mein `tryLock`, fairness aur `isHeldByCurrentThread` chahiye
- `synchronized` virtual threads pe kaam nahi karta
- `synchronized` exceptions pe lock nahi chhodta
@answer 2
@explain Intrinsic lock ek block/method ke andar hi acquire-release hota hai. Cross-method lock + busy check + FIFO ke liye explicit `Lock`.
:::

::: quiz
@q Customer ne ₹10 aur ₹5 coins daale, phir cancel. Escrow design mein kya wapas milega?
@options
- Machine ke paas jo bhi ₹15 ke coins hon
- Wahi ₹10 aur ₹5 jo daale the
- ₹20 ka note, ₹5 machine rakh legi
- Kuch nahi, cancel ke baad paise machine ke
@answer 2
@explain Escrow cash box se alag hai, toh cancel pe exact pieces wapas. Cash box ko chhuna hi nahi padta.
:::

::: quiz
@q Customer ne `HAS_MONEY` mein session close kar diya (try block khatam) bina cancel kiye. Humare code mein kya hota hai?
@options
- Paise machine mein reh jaate hain aur state `HAS_MONEY` rehti hai
- `close()` `state.cancel` chala ke escrow refund karta hai, state `IDLE`, aur `finally` mein lock release
- Exception aata hai aur lock held rehta hai
- Agla customer pichhle ka balance use kar sakta hai
@answer 2
@explain Close = walk-away handling. Refund aur unlock dono guaranteed, taaki agla customer saaf machine paaye.
:::

::: quiz
@q 20 customers threads se ek saath chips (stock 12, price 15) ₹20 dekar kharidte hain; sold out pe cancel. Kaunsa result har run mein same hona chahiye?
@options
- Kaunse 12 customers jeete
- Customers ka order
- 12 served, 8 refunded, machine ka cash exactly 180 badha
- Sabse pehle customer ka naam
@answer 3
@explain Sessions serialize hain toh counts aur money conservation deterministic hain. Kaun jeeta ye scheduling pe depend karta hai, isliye demo sirf aggregates print karta hai.
:::
