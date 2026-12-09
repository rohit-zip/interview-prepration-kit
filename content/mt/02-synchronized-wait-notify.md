# synchronized, intrinsic locks, wait/notify

[Chapter 1](#/topic/mt-01) mein do threads ne ek hi `count++` chalaya aur 2,000,000 ki jagah kuch bhi aaya. Ye chapter us problem ka sabse purana Java jawab hai: `synchronized`. Word tum roz dekhte ho, par interview rules pe sawaal karta hai: "static synchronized kis pe lock leta hai?", "`wait()` `while` loop mein kyun?", "`notify` vs `notifyAll`?". Aage: race conditions, intrinsic locks aur unki guarantees, lock object ka chunaav, contention, `wait`/`notify` (bounded buffer aur odd-even printer ke saath), deadlock preview, `synchronized` ki limits, aur 7 traps.

## Problem: critical section aur race condition

**Race condition** tab hoti hai jab result is baat pe depend kare ki threads ka interleaving kaisa hua. **Critical section** code ka woh hissa hai jo shared mutable state ko padhta-likhta hai aur jise ek waqt pe sirf ek thread chalana chahiye. Race conditions zyada tar do shaklon mein aati hain.

### Shakal 1: read-modify-write

`count++` dekhne mein ek statement hai, par CPU ke liye teen kaam hain: memory se padho, ek jodo, wapas likho. Do threads beech mein ghus gaye toh ek update kha jaata hai:

| Step | Thread A | Thread B | `count` (memory) |
|---|---|---|---|
| 1 | read → 5 | | 5 |
| 2 | | read → 5 | 5 |
| 3 | 5 + 1 = 6 | 5 + 1 = 6 | 5 |
| 4 | write 6 | | 6 |
| 5 | | write 6 | 6 |

Do increments hue, value sirf ek badhi. Isi ko **lost update** kehte hain.

### Shakal 2: check-then-act

Condition check karo, phir us check ke bharose kuch karo. Beech mein koi aur thread state badal de toh check stale ho jaata hai. Ticket booking: 1 seat bachi hai, do log ek saath "Book" dabate hain:

```java
import java.util.*;
import java.util.concurrent.*;

public class CheckThenAct {
    static class Show {
        private int seatsLeft = 1;

        boolean bookUnsafe() throws InterruptedException {
            if (seatsLeft > 0) {          // check
                Thread.sleep(50);         // simulate a slow payment call: widens the race window
                seatsLeft--;              // act (based on a check that may be stale now)
                return true;
            }
            return false;
        }

        synchronized boolean bookSafe() throws InterruptedException {
            if (seatsLeft > 0) {          // check + act are now one atomic step
                Thread.sleep(50);
                seatsLeft--;
                return true;
            }
            return false;
        }
    }

    static void race(String label, Show show, boolean safe) throws Exception {
        List<Boolean> results = Collections.synchronizedList(new ArrayList<>());
        Runnable user = () -> {
            try {
                results.add(safe ? show.bookSafe() : show.bookUnsafe());
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }
        };
        Thread a = new Thread(user);
        Thread b = new Thread(user);
        a.start(); b.start();
        a.join(); b.join();
        long booked = results.stream().filter(r -> r).count();
        System.out.println(label + ": booked = " + booked + ", seatsLeft = " + show.seatsLeft);
    }

    public static void main(String[] args) throws Exception {
        race("unsafe", new Show(), false);
        race("safe  ", new Show(), true);
    }
}
```

Sample output (unsafe wali line run-to-run badal sakti hai):

```text
unsafe: booked = 2, seatsLeft = -1
safe  : booked = 1, seatsLeft = 0
```

Ek seat, do bookings. Ek run mein `seatsLeft = 0` bhi aaya: dono ne `seatsLeft--` saath mein kiya aur ek decrement bhi kho gaya, yaani dono races ek saath. `synchronized` version mein check aur act ek **atomic** unit hain: pehla bahar na nikle toh doosra andar hi nahi aata. Yahi pattern `if (!map.containsKey(k)) map.put(k, v)`, lazy init `if (instance == null) instance = new X()` aur `if (balance >= amount) balance -= amount` mein bhi hai.

### Fix: counter ko `synchronized` karo

Chapter 1 ka lost-update counter, ab fix ke saath:

```java
public class CounterFix {
    static class UnsafeCounter {
        private int count;
        void increment() { count++; }              // read-modify-write: 3 steps, not atomic
        int get() { return count; }
    }

    static class SafeCounter {
        private int count;
        synchronized void increment() { count++; } // only one thread at a time inside
        synchronized int get() { return count; }
    }

    static void runTwoThreads(Runnable work) throws InterruptedException {
        Thread t1 = new Thread(work);
        Thread t2 = new Thread(work);
        t1.start(); t2.start();
        t1.join(); t2.join();
    }

    public static void main(String[] args) throws Exception {
        UnsafeCounter unsafe = new UnsafeCounter();
        SafeCounter safe = new SafeCounter();

        runTwoThreads(() -> { for (int i = 0; i < 1_000_000; i++) unsafe.increment(); });
        runTwoThreads(() -> { for (int i = 0; i < 1_000_000; i++) safe.increment(); });

        System.out.println("unsafe = " + unsafe.get() + " (expected 2000000)");
        System.out.println("safe   = " + safe.get());
    }
}
```

Sample output (JDK 25, mera laptop):

```text
unsafe = 1243581 (expected 2000000)
safe   = 2000000
```

Paanch runs mein unsafe: 1243581, 1011659, 1251001, 1006090, 1009100, har baar alag aur galat. Safe har baar 2000000.

::: tip
Akele counter ke liye production mein `AtomicInteger`/`LongAdder` behtar hai (lock-free, [chapter 5](#/topic/mt-05)). Par jab kai fields saath mein consistent rakhne hon (seats aur bookings list), tab atomics kaafi nahi, lock chahiye.
:::

## Intrinsic lock (monitor): har object ke paas ek

Java mein **har object** ke saath ek lock juda hai: **intrinsic lock** ya **monitor lock**. `synchronized` mein ghuste waqt thread ise **acquire** karta hai, bahar nikalte waqt **release**; lock kisi aur ke paas ho toh intezaar. Monitor mein lock ke saath ek **wait set** bhi hota hai, jo `wait`/`notify` mein kaam aata hai.

### Teen syntax, teen alag lock

| Syntax | Lock kis object pe | Kab use karein |
|---|---|---|
| `synchronized void m()` | `this` (current instance) | Quick, jab class ka poora instance state ek lock se guard ho |
| `static synchronized void m()` | `MyClass.class` (Class object) | Static fields guard karne ke liye |
| `synchronized (obj) { ... }` | Jo `obj` tum do | Fine control: sirf critical section lock karo, private lock object chuno |

`synchronized` method bas shorthand hai: instance method = `synchronized (this) { body }`, static method = `synchronized (MyClass.class) { body }`. `Thread.holdsLock(obj)` se khud dekh lo:

```java
public class WhichLock {
    private final Object lock = new Object();

    synchronized void instanceMethod() {           // same as synchronized (this) { ... }
        System.out.println("instance method -> this: " + Thread.holdsLock(this)
                + ", WhichLock.class: " + Thread.holdsLock(WhichLock.class));
    }

    static synchronized void staticMethod() {      // same as synchronized (WhichLock.class) { ... }
        System.out.println("static method   -> WhichLock.class: " + Thread.holdsLock(WhichLock.class));
    }

    void blockOnPrivateLock() {
        synchronized (lock) {
            System.out.println("block on lock   -> lock: " + Thread.holdsLock(lock)
                    + ", this: " + Thread.holdsLock(this));
        }
    }

    public static void main(String[] args) {
        WhichLock w = new WhichLock();
        w.instanceMethod();
        staticMethod();
        w.blockOnPrivateLock();
        System.out.println("outside         -> this: " + Thread.holdsLock(w));
        // instance method -> this: true, WhichLock.class: false
        // static method   -> WhichLock.class: true
        // block on lock   -> lock: true, this: false
        // outside         -> this: false
    }
}
```

Sabse important line: **instance lock aur class lock do alag locks hain.** Ek thread `synchronized` instance method mein aur doosra `static synchronized` method mein ek saath chal sakte hain (Trap 2 isi se banta hai). Chhote rules:

- Lock **object** pe lagta hai, variable pe nahi. Do instances = do locks. `synchronized (null)` → `NullPointerException`.
- `synchronized` method signature ka hissa nahi: override karne wala method apne aap synchronized nahi hota.
- Bytecode mein method pe `ACC_SYNCHRONIZED` flag, block ke liye `monitorenter`/`monitorexit`, plus ek exception handler jo `monitorexit` chalata hai. Matlab **exception pe bhi lock chhoot jaata hai**; `finally { unlock(); }` nahi likhna padta.

### Guarantee 1: mutual exclusion

Ek monitor ek waqt pe ek hi thread ke paas. Toh **same lock** se guarded saare critical sections ek-ek karke chalte hain. Alag locks = koi exclusion nahi.

### Guarantee 2: visibility

Ye wala log bhool jaate hain. CPU caches aur compiler/JIT reordering ki wajah se ek thread ka write doosre ko **kab** dikhega, iski koi guarantee nahi, jab tak synchronization na ho. Java Memory Model ka rule: **monitor ka unlock, usi monitor ke har baad wale lock se happens-before hai.** Thread A ne lock ke andar likha aur chhoda; B jab wahi lock lega, use A ke saare writes dikhenge.

```java
public class StopFlag {
    private boolean stopped;                              // guarded by 'this'

    synchronized void stop() { stopped = true; }          // unlock publishes the write...
    synchronized boolean isStopped() { return stopped; }  // ...and the next lock of 'this' sees it

    public static void main(String[] args) throws Exception {
        StopFlag flag = new StopFlag();
        Thread worker = new Thread(() -> {
            long spins = 0;
            while (!flag.isStopped()) spins++;
            System.out.println("worker saw the stop signal after " + spins + " spins");
        });
        worker.start();
        Thread.sleep(100);
        flag.stop();
        worker.join();
        System.out.println("done");
        // sample: worker saw the stop signal after 24570372 spins
        //         done
    }
}
```

Yahi loop plain `boolean` field (bina `synchronized`/`volatile`) pe chalaao toh JIT read ko loop ke bahar nikaal sakta hai aur loop kabhi nahi rukta; mere JDK 25 run mein woh thread 1 second baad bhi zinda tha. Poori kahani (`volatile`, happens-before rules) [chapter 3](#/topic/mt-03) mein.

::: warn
**Reads ko bhi synchronize karo.** Sirf setter/increment pe `synchronized` aur getter plain chhoda, toh getter ko visibility nahi milti: woh purani value dekh sakta hai (non-volatile `long`/`double` pe aadha likha value bhi). Rule: guarded field ka **har** access, read ya write, usi lock ke andar.
:::

### Reentrancy: apna hi lock dobara le sakte ho

Intrinsic locks **reentrant** hain: owner thread usi lock ko dobara le sakta hai. JVM owner aur hold count rakhta hai; entry pe count badhta, exit pe ghatta, zero pe lock free. Iske bina synchronized method se same object ka doosra synchronized method, ya `super` ka synchronized method call karte hi thread apne hi lock ka intezaar karta: self-deadlock.

```java
public class Reentrancy {
    static class Account {
        private int balance = 100;

        synchronized void withdraw(int amount) {
            if (canWithdraw(amount)) {             // calls another synchronized method on the same object
                balance -= amount;
            }
            System.out.println("withdraw(" + amount + ") -> balance " + balance);
        }

        synchronized boolean canWithdraw(int amount) {
            return balance >= amount;              // lock on 'this' is already held: re-entered, no deadlock
        }
    }

    static class AuditedAccount extends Account {
        @Override
        synchronized void withdraw(int amount) {
            System.out.println("audit: withdraw " + amount);
            super.withdraw(amount);                // parent method locks the same 'this' again
        }
    }

    public static void main(String[] args) {
        Account acc = new AuditedAccount();
        acc.withdraw(30);
        acc.withdraw(500);
        // audit: withdraw 30
        // withdraw(30) -> balance 70
        // audit: withdraw 500
        // withdraw(500) -> balance 70
    }
}
```

Ek thread ne `this` ka lock teen level tak liya (`AuditedAccount.withdraw` → `Account.withdraw` → `canWithdraw`) aur kuch atka nahi.

::: interview
"`synchronized` kya guarantee karta hai?" pe sirf "ek time pe ek thread" mat bolo: "Mutual exclusion (same monitor pe ek-ek karke), atomicity (compound action baaki threads ko ek unit dikhta hai), aur visibility (unlock agle lock se happens-before hai). Lock reentrant hai, exception pe bhi release hota hai. Instance methods `this` pe lock lete hain, static methods `Class` object pe, toh dono aapas mein exclude nahi karte."
:::

## Lock object kaise chunein

### `this` vs private final lock object

`synchronized` method ya `synchronized (this)` ka lock **public** hai: jiske paas tumhare object ka reference hai, woh bhi us pe lock le sakta hai, aur tumhari class bahar ke code pe depend karne lagti hai:

```java
public class HijackedLock {
    static class PublicLockInventory {
        private int stock = 10;
        synchronized void reserve() { stock--; }           // lock = this, which anyone can grab
    }

    static class PrivateLockInventory {
        private final Object lock = new Object();         // nobody outside can see this object
        private int stock = 10;
        void reserve() { synchronized (lock) { stock--; } }
    }

    static long timeMillis(Runnable r) {
        long start = System.nanoTime();
        r.run();
        return (System.nanoTime() - start) / 1_000_000;
    }

    public static void main(String[] args) throws Exception {
        PublicLockInventory inv1 = new PublicLockInventory();
        PrivateLockInventory inv2 = new PrivateLockInventory();

        // Some unrelated code (a cache, a logger, a careless colleague) locks on our objects
        Thread rogue = new Thread(() -> {
            synchronized (inv1) {
                synchronized (inv2) {
                    try { Thread.sleep(500); } catch (InterruptedException e) { return; }
                }
            }
        });
        rogue.start();
        Thread.sleep(50);                                  // let the rogue thread grab the monitors first

        System.out.println("private lock reserve took ~" + timeMillis(inv2::reserve) + " ms");
        System.out.println("public  lock reserve took ~" + timeMillis(inv1::reserve) + " ms");
        rogue.join();
    }
}
```

Sample output (exact ms machine pe depend karega):

```text
private lock reserve took ~0 ms
public  lock reserve took ~449 ms
```

Rogue code ne dono objects lock kiye, par `PrivateLockInventory` pe asar nahi pada: uska asli lock `private final Object lock` bahar dikhta hi nahi. `final` isliye ki lock kabhi reassign na ho. Library/shared code mein yahi default; app ki choti class mein `synchronized` method bhi chalega, trade-off jaan ke.

### Kabhi mat: String literal, boxed values, `getClass()`

**String literal**: literals intern hote hain, toh poore JVM mein `"LOCK"` ek hi object hai, tumhara bhi aur kisi library ka bhi:

```java
public class StringLock {
    static class PaymentService { static final String LOCK = "LOCK"; }
    static class ReportService  { static final String LOCK = "LOCK"; }   // different class, "different" lock?

    public static void main(String[] args) {
        System.out.println("same object? " + (PaymentService.LOCK == ReportService.LOCK));
        synchronized (PaymentService.LOCK) {
            System.out.println("holding ReportService.LOCK too? " + Thread.holdsLock(ReportService.LOCK));
        }
        Integer a = 100, b = 100;                     // Integer.valueOf caches -128..127
        System.out.println("boxed 100 shared? " + (a == b));
        // same object? true
        // holding ReportService.LOCK too? true
        // boxed 100 shared? true
    }
}
```

**Boxed `Integer`/`Long`/`Boolean`**: (1) -128..127 ke `Integer` aur `Boolean.TRUE` JVM-wide shared hain, toh unrelated code same lock share karta hai. (2) Immutable hain: `count++` naya object bana ke lock hi badal deta hai (Trap 6). javac warning bhi deta hai: `[identity] attempt to synchronize on an instance of a value-based class`.

**Base class mein `getClass()`**: subclass instance pe ye subclass ka `Class` deta hai, toh base ka static state `Sub1` aur `Sub2` alag locks se guard hota hai:

```java
public class GetClassLock {
    static class Base {
        static int created;                       // one counter shared by Base and all subclasses

        Base() {
            synchronized (getClass()) {           // BUG: Sub1 objects lock Sub1.class, Sub2 objects lock Sub2.class
                created++;
            }
        }
    }
    static class Sub1 extends Base { }
    static class Sub2 extends Base { }

    public static void main(String[] args) throws Exception {
        Thread t1 = new Thread(() -> { for (int i = 0; i < 1_000_000; i++) new Sub1(); });
        Thread t2 = new Thread(() -> { for (int i = 0; i < 1_000_000; i++) new Sub2(); });
        t1.start(); t2.start();
        t1.join(); t2.join();
        System.out.println("created = " + Base.created + " (expected 2000000)");
        // sample: created = 1684576 (expected 2000000)
    }
}
```

Fix: `synchronized (Base.class)`, ya behtar `private static final Object LOCK = new Object();`.

### Static aur instance ka mix-up

**Lock aur data ka scope match hona chahiye.** Static field ko instance lock (`this`) se guard kiya toh har instance alag lock lega aur race wahi ki wahi (Trap 2). Static data → static lock, instance data → instance lock. Aur ek field hamesha **ek hi** lock se guard ho; kahin `this` aur kahin `LOCK` = dono jagah race.

### Granularity: coarse vs fine, aur critical section chhota rakho

- **Coarse-grained**: poori class ek lock se. Correct karna aasaan, par alag data chhoone wale operations bhi line mein lagte hain.
- **Fine-grained**: independent state ke alag locks. Zyada parallelism, par zyada complexity aur deadlock risk (do locks saath lene pade toh order ka dhyan).

```java
import java.time.*;
import java.util.*;

// Fine-grained: two independent pieces of state, two locks
class Stats {
    private final Object hitsLock = new Object();
    private final Object errorsLock = new Object();
    private long hits;                                       // guarded by hitsLock
    private final List<String> errors = new ArrayList<>();   // guarded by errorsLock

    void recordHit() { synchronized (hitsLock) { hits++; } }
    void recordError(String msg) { synchronized (errorsLock) { errors.add(msg); } }
}

class ReportSender {
    private final Object lock = new Object();
    private final List<String> orders = new ArrayList<>();   // guarded by lock
    private Instant lastSent;                                // guarded by lock

    void addOrder(String id) { synchronized (lock) { orders.add(id); } }

    // Bad: CPU work and a network call while every other thread waits at the door
    void sendSlow() {
        synchronized (lock) {
            String report = buildReport(orders);
            post(report);
            lastSent = Instant.now();
        }
    }

    // Better: hold the lock only to copy shared state and to update it
    void sendFast() {
        List<String> snapshot;
        synchronized (lock) {
            snapshot = new ArrayList<>(orders);
        }
        post(buildReport(snapshot));                         // no lock held here
        synchronized (lock) {
            lastSent = Instant.now();
        }
    }

    private String buildReport(List<String> list) { return String.join(",", list); }
    private void post(String body) { /* HTTP call, may take seconds */ }
}
```

Lock ke andar I/O, network call, `Thread.sleep` ya unknown callback (listener, overridable method) mat chalao: jitni der lock pakda, utni der baaki threads khade, aur callback kaunse locks lega pata nahi (deadlock ka raasta). Par "chhota" ka matlab atomic unit todna nahi: check-then-act do alag blocks mein toda toh race wapas. Jo **invariant** saath mein sach rehna chahiye, woh poora ek lock ke andar.

::: tip
Har shared field ke paas `// guarded by lock` likho (Java Concurrency in Practice ka convention). Review mein turant dikhta hai ki kaunsa access bina lock ke hai.
:::

## Contention mein kya hota hai

Lock na mile toh thread **BLOCKED** state mein jaata hai; lock free hone pe JVM kisi ek ko andar aane deta hai. `wait()` karne wala thread alag state mein hota hai (**WAITING**):

```java
public class ThreadStates {
    static boolean released = false;                                   // guarded by lock

    public static void main(String[] args) throws Exception {
        Object lock = new Object();

        Thread holder = new Thread(() -> {
            synchronized (lock) {
                try { Thread.sleep(300); } catch (InterruptedException e) { }   // sleeps while holding the lock
            }
        }, "holder");

        Thread blocked = new Thread(() -> {
            synchronized (lock) { }                                            // must wait for the monitor
        }, "blocked");

        Thread waiter = new Thread(() -> {
            synchronized (lock) {
                try {
                    while (!released) lock.wait();                             // gives the lock up and waits
                } catch (InterruptedException e) { }
            }
        }, "waiter");

        waiter.start();
        Thread.sleep(100);              // waiter enters, calls wait(), releases the lock
        holder.start();
        Thread.sleep(100);              // holder now owns the lock and is sleeping
        blocked.start();
        Thread.sleep(100);              // blocked is stuck at the synchronized entry

        for (Thread t : new Thread[] { holder, blocked, waiter }) {
            System.out.println(t.getName() + " -> " + t.getState());
        }

        synchronized (lock) {           // waits until holder is done, then wakes waiter
            released = true;
            lock.notifyAll();
        }
        holder.join(); blocked.join(); waiter.join();
        System.out.println("all done");
        // holder -> TIMED_WAITING
        // blocked -> BLOCKED
        // waiter -> WAITING
        // all done
    }
}
```

`holder` **sleep kar raha hai par lock pakde hue hai**, isliye `blocked` andar nahi ja pa raha. `waiter` ne `wait()` se lock chhod diya tha, isliye `holder` andar aa saka. Interview ke liye teen baatein:

1. **Koi fairness guarantee nahi.** Pehle aane wale ko pehle lock milega, aisa promise nahi; naya thread beech mein ghus sakta hai (barging). Throughput achha, par theory mein starvation possible. Fair ordering chahiye toh `new ReentrantLock(true)` ([chapter 4](#/topic/mt-04)).
2. **BLOCKED thread interrupt se bahar nahi nikalta.** Sirf flag set hota hai; lock milne tak wahi khada rehta hai.
3. **Cost.** Uncontended lock bahut sasta hai (kuch atomic instructions). Keemat **contention** mein hai: spinning, phir OS level parking, context switches, threads ki line. "synchronized slow hai" adhoora sach hai; **contended** lock slow hai.

Purane articles ka "biased locking" JDK 15 mein deprecated aur default off hua, aur **JDK 18 mein remove** ho gaya; Java 25 pe uske flags ki baat outdated hai. JIT **lock elision** (escape analysis se pata chale ki lock object kisi aur thread tak pahunch hi nahi sakta, toh lock hata do) aur **lock coarsening** (paas-paas ke blocks jodna) jaise optimizations karta hai.

## `wait`, `notify`, `notifyAll`: threads ke beech signal

Kabhi thread ko kisi **condition** ka intezaar karna hota hai: "queue mein item aaye", "meri baari aaye". Busy loop (`while (!ready) {}`) CPU jalata hai. Built-in jawab: `Object` ke `wait()`, `notify()`, `notifyAll()`. Ye `Object` pe hain, `Thread` pe nahi, kyunki har object ka monitor hi us condition ka "waiting room" hai.

### Rules

1. Teeno ke liye **usi object ka monitor** pakda hona chahiye: `synchronized (obj) { obj.wait(); }`. Warna `IllegalMonitorStateException`.
2. `obj.wait()`: **obj ka lock chhodta hai**, wait set mein jaata hai (WAITING; `wait(ms)` pe TIMED_WAITING), aur jaagne ke baad **lock dobara lekar hi return karta hai**.
3. `obj.notify()` wait set se **koi ek** arbitrary thread jagata hai; `notifyAll()` sabko.
4. Jaga hua thread turant nahi chalta: notifier ke `synchronized` se bahar nikalne ke baad woh lock ke liye compete karta hai.
5. Koi wait nahi kar raha tha aur `notify()` hua, toh signal **gayab**. Monitor signal yaad nahi rakhta (Trap 5).

```java
public class NotOwner {
    public static void main(String[] args) throws Exception {
        Object lock = new Object();
        try {
            lock.wait(100);                       // no synchronized (lock) around it
        } catch (IllegalMonitorStateException e) {
            System.out.println("wait:   " + e);
        }
        try {
            lock.notify();
        } catch (IllegalMonitorStateException e) {
            System.out.println("notify: " + e);
        }
        Object other = new Object();
        synchronized (other) {
            try {
                lock.notifyAll();                 // holding a lock, but not THIS object's lock
            } catch (IllegalMonitorStateException e) {
                System.out.println("wrong monitor: " + e.getMessage());
            }
        }
        // wait:   java.lang.IllegalMonitorStateException: current thread is not owner
        // notify: java.lang.IllegalMonitorStateException: current thread is not owner
        // wrong monitor: current thread is not owner
    }
}
```

Ye rule kyun? Bina lock ke check karte ("queue khaali hai") aur phir `wait()`, toh beech mein producer item daal ke `notify()` kar deta aur tumhara thread signal miss karke so jaata (lost wakeup). Lock ke andar check aur wait ke beech koi gap nahi, aur `wait()` lock ko atomically chhodta hai. Monitor ka poora safar:

```mermaid
flowchart LR
    E["Entry set: BLOCKED"] -->|lock mila| O["Owner: synchronized ke andar"]
    O -->|"wait(): lock chhoda"| W["Wait set: WAITING"]
    W -->|"notify / notifyAll / timeout / interrupt / spurious"| E
    O -->|"block se bahar: lock release"| X["Done"]
```

Jaga hua thread pehle entry set mein lock ke liye line lagata hai. Interrupt pe bhi `InterruptedException` lock wapas milne ke baad hi aata hai, aur interrupt flag clear ho jaata hai.

### Hamesha `while` loop mein wait karo

`wait` ka sabse bada rule, ye idiom ratt lo:

```java nocheck
synchronized (lock) {
    while (!condition) {      // NOT "if"
        lock.wait();
    }
    // here: we hold the lock AND the condition is true
}
```

`wait()` se return hone ka matlab ye nahi ki condition sach hai:

- **Spurious wakeup**: `Object.wait()` ka Javadoc khud kehta hai ki thread bina notify/interrupt/timeout ke bhi jaag sakta hai, isliye condition loop mein check karo.
- **Condition phir badal gayi**: notify aur lock wapas milne ke beech kisi aur consumer ne item utha liya.
- **`notifyAll` ne sabko jagaya**: ek item, do consumers; ek hi ko milega.
- **Galat condition ka signal**: producers aur consumers same monitor pe; producer ka signal producer ko jaga sakta hai.
- **`wait(ms)` timeout**: pata hi nahi timeout hua ya signal aaya.

`while` sab ek saath handle karta hai: jaago, dobara check karo, condition nahi toh wapas so jao. Trap 4 mein `if` wala version sach mein crash karta hai.

### Guarded block: ek condition ka intezaar

Pattern ke do hisse: waiting side `while (!condition) wait();` aur changing side "state badlo, phir `notifyAll()`", dono same lock ke andar.

```java
public class GuardedBlock {
    static class ConfigHolder {
        private final Object lock = new Object();
        private String config;                       // guarded by lock

        String await() throws InterruptedException {
            synchronized (lock) {
                while (config == null) {             // guard condition, re-checked after every wake-up
                    lock.wait();                     // releases lock while waiting, re-acquires before returning
                }
                return config;
            }
        }

        void publish(String value) {
            synchronized (lock) {
                config = value;                      // 1. change the state
                lock.notifyAll();                    // 2. then signal, while still holding the lock
            }
        }
    }

    public static void main(String[] args) throws Exception {
        ConfigHolder holder = new ConfigHolder();
        Runnable reader = () -> {
            try {
                String name = Thread.currentThread().getName();
                System.out.println(name + " waiting for config");
                System.out.println(name + " got " + holder.await());
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }
        };
        Thread r1 = new Thread(reader, "reader-1");
        Thread r2 = new Thread(reader, "reader-2");
        r1.start(); r2.start();

        Thread.sleep(200);                           // pretend we are loading config from a remote server
        holder.publish("db.url=jdbc:postgresql://db:5432/app");
        r1.join(); r2.join();
    }
}
```

Sample output (reader-1/reader-2 ka order run-to-run badalta hai):

```text
reader-1 waiting for config
reader-2 waiting for config
reader-2 got db.url=jdbc:postgresql://db:5432/app
reader-1 got db.url=jdbc:postgresql://db:5432/app
```

`config` ek **state** hai, sirf signal nahi: jo reader `publish` ke **baad** aaye, woh `while` check se seedha nikal jaata hai. Signal kho jaaye, state nahi khoti. Isliye wait/notify hamesha kisi state variable ke saath.

### `notify` vs `notifyAll`

`notify()` ek thread jagata hai, par **kaunsa**, ye tum nahi chunte. Ek monitor pe alag conditions ke waiters hon toh galat thread jaagta hai, wapas so jaata hai, aur signal bekaar. Capacity-1 buffer, producers P1, P2, consumers C1, C2, sab `notify()` se:

| Step | Kya hua | Wait set |
|---|---|---|
| 1 | C1, C2 aaye, buffer khaali, dono wait | C1, C2 |
| 2 | P1 ne item daala, `notify()` → C1 jaga. P1 dobara put karne aaya, buffer full, wait | C2, P1 |
| 3 | P2 aaya, buffer full, wait | C2, P1, P2 |
| 4 | C1 ne item liya, `notify()` → JVM ne **C2** chuna (producer nahi!). C1 dobara take karne aaya, khaali, wait | P1, P2, C1 |
| 5 | C2 jaga, buffer khaali, wapas wait | P1, P2, C1, C2 |

Chaaron wait set mein, jagane wala koi nahi. Ye classic deadlock bhi nahi: sab WAITING hain, koi BLOCKED nahi, toh JVM ka deadlock detector (jo lock cycles dhoondta hai) ise report nahi karega. Run karke dekho:

```java
import java.util.*;

public class NotifyVsNotifyAll {
    static class OneSlotBuffer {
        private final Object lock = new Object();
        private final boolean wakeAll;
        private Integer slot;                                // capacity 1, guarded by lock

        OneSlotBuffer(boolean wakeAll) { this.wakeAll = wakeAll; }

        private void signal() {
            if (wakeAll) lock.notifyAll(); else lock.notify();
        }

        void put(int v) throws InterruptedException {
            synchronized (lock) {
                while (slot != null) lock.wait();            // producers wait for "empty"
                slot = v;
                signal();
            }
        }

        int take() throws InterruptedException {
            synchronized (lock) {
                while (slot == null) lock.wait();            // consumers wait for "full"
                int v = slot;
                slot = null;
                signal();
                return v;
            }
        }
    }

    static void run(boolean wakeAll) throws InterruptedException {
        OneSlotBuffer buffer = new OneSlotBuffer(wakeAll);
        List<Thread> threads = new ArrayList<>();
        for (int i = 1; i <= 2; i++) {
            threads.add(new Thread(() -> {
                try { for (int k = 0; k < 50_000; k++) buffer.put(k); } catch (InterruptedException e) { }
            }, "producer-" + i));
            threads.add(new Thread(() -> {
                try { for (int k = 0; k < 50_000; k++) buffer.take(); } catch (InterruptedException e) { }
            }, "consumer-" + i));
        }
        for (Thread t : threads) {
            t.setDaemon(true);                               // a stuck daemon thread cannot keep the JVM alive
            t.start();
        }
        long deadline = System.currentTimeMillis() + 2000;
        for (Thread t : threads) t.join(Math.max(1, deadline - System.currentTimeMillis()));

        String label = wakeAll ? "notifyAll()" : "notify()   ";
        if (threads.stream().noneMatch(Thread::isAlive)) {
            System.out.println(label + " -> finished");
        } else {
            StringBuilder sb = new StringBuilder(label + " -> STUCK:");
            for (Thread t : threads) sb.append(' ').append(t.getName()).append('=').append(t.getState());
            System.out.println(sb);
        }
    }

    public static void main(String[] args) throws Exception {
        run(false);
        run(true);
    }
}
```

Meri machine pe chhe mein se chhe runs:

```text
notify()    -> STUCK: producer-1=WAITING consumer-1=WAITING producer-2=WAITING consumer-2=WAITING
notifyAll() -> finished
```

Timing pe depend karta hai, toh kisi machine pe `notify()` wala kabhi poora bhi ho sakta hai: kabhi chalta hai, kabhi production mein raat 3 baje atakta hai.

**`notify()` kab safe hai?** Sirf jab (1) saare waiters **ek hi condition** pe hon aur jaag ke same kaam karein, aur (2) ek signal pe **zyada se zyada ek** thread aage badh sake. Baaki har case mein `notifyAll()`. Keemat: sab jaagte hain, zyada tar wapas so jaate hain (thundering herd), par correctness ke saamne sasta hai. Sirf producers ko jagana ho toh `ReentrantLock` ke alag `Condition` ([chapter 4](#/topic/mt-04)).

### Bounded buffer: producer-consumer

Interview favourite: fixed capacity buffer; `put` full pe wait kare, `take` khaali pe. Do conditions, ek monitor, isliye `notifyAll`:

```java
import java.util.*;

public class BoundedBufferDemo {
    static class BoundedBuffer<T> {
        private final Object lock = new Object();
        private final Deque<T> items = new ArrayDeque<>();    // guarded by lock
        private final int capacity;

        BoundedBuffer(int capacity) { this.capacity = capacity; }

        void put(T item) throws InterruptedException {
            synchronized (lock) {
                while (items.size() == capacity) {             // condition: "not full"
                    System.out.println(Thread.currentThread().getName() + " waits: buffer full");
                    lock.wait();
                }
                items.addLast(item);
                lock.notifyAll();                              // a consumer may be waiting for "not empty"
            }
        }

        T take() throws InterruptedException {
            synchronized (lock) {
                while (items.isEmpty()) {                      // condition: "not empty"
                    System.out.println(Thread.currentThread().getName() + " waits: buffer empty");
                    lock.wait();
                }
                T item = items.removeFirst();
                lock.notifyAll();                              // a producer may be waiting for "not full"
                return item;
            }
        }
    }

    public static void main(String[] args) throws Exception {
        BoundedBuffer<Integer> buffer = new BoundedBuffer<>(2);
        List<Integer> consumed = Collections.synchronizedList(new ArrayList<>());

        Thread p1 = new Thread(() -> produce(buffer, 1), "P1");     // puts 1..5
        Thread p2 = new Thread(() -> produce(buffer, 101), "P2");   // puts 101..105
        Thread c1 = new Thread(() -> consume(buffer, consumed), "C1");
        Thread c2 = new Thread(() -> consume(buffer, consumed), "C2");
        for (Thread t : List.of(c1, c2, p1, p2)) t.start();
        for (Thread t : List.of(c1, c2, p1, p2)) t.join();

        int sum = consumed.stream().mapToInt(Integer::intValue).sum();
        System.out.println("consumed " + consumed.size() + " items, sum = " + sum + " (expected 530)");
    }

    static void produce(BoundedBuffer<Integer> buffer, int start) {
        try {
            for (int i = start; i < start + 5; i++) buffer.put(i);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    }

    static void consume(BoundedBuffer<Integer> buffer, List<Integer> sink) {
        try {
            for (int i = 0; i < 5; i++) {
                sink.add(buffer.take());
                Thread.sleep(20);                                  // slow consumer: lets the buffer fill up
            }
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    }
}
```

Sample output (waits ka order aur ginti har run mein alag, aakhri line hamesha same):

```text
C1 waits: buffer empty
C2 waits: buffer empty
P1 waits: buffer full
P2 waits: buffer full
P1 waits: buffer full
P2 waits: buffer full
P2 waits: buffer full
P2 waits: buffer full
P2 waits: buffer full
P2 waits: buffer full
P2 waits: buffer full
consumed 10 items, sum = 530 (expected 530)
```

`P2 waits` lagatar kai baar aaya: `notifyAll` ne jagaya, `while` ne dobara check kiya, buffer abhi bhi full tha, wapas so gaya. Interviewer ki checklist: state private aur ek lock se guarded, dono methods mein `while`, state change ke **baad** `notifyAll`, `InterruptedException` pe flag restore. Real code mein `ArrayBlockingQueue` use karo ([chapter 9](#/topic/mt-09)); aur variants [chapter 14](#/topic/mt-14) mein.

### Odd-even printer: do threads, baari-baari

Ek thread odd, doosra even, order mein 1 se 10. Shared state `next`; har thread "meri baari nahi" pe wait karta hai:

```java
public class OddEvenPrinter {
    private final Object lock = new Object();
    private final int max;
    private int next = 1;                                        // guarded by lock

    OddEvenPrinter(int max) { this.max = max; }

    void printNumbers(boolean odd) throws InterruptedException {
        synchronized (lock) {
            while (true) {
                while (next <= max && (next % 2 == 1) != odd) {  // not my turn yet
                    lock.wait();
                }
                if (next > max) return;                          // all numbers printed
                System.out.println(Thread.currentThread().getName() + ": " + next);
                next++;
                lock.notifyAll();                                // hand the turn to the other thread
            }
        }
    }

    public static void main(String[] args) throws Exception {
        OddEvenPrinter printer = new OddEvenPrinter(10);
        Thread odd = new Thread(() -> run(printer, true), "odd");
        Thread even = new Thread(() -> run(printer, false), "even");
        even.start();                                            // start order does not matter
        odd.start();
        odd.join();
        even.join();
        // odd: 1, even: 2, odd: 3, ... even: 10 (one per line, same order every run)
    }

    static void run(OddEvenPrinter printer, boolean odd) {
        try {
            printer.printNumbers(odd);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    }
}
```

Output **deterministic** hai, kyunki order `next` control karta hai, scheduler nahi. Common galtiyan: (1) `if` se wait, (2) exit condition bhoolna (aakhri number ke baad doosra thread hamesha wait karta; yahan wait loop mein `next <= max` hai aur aakhri print ke baad bhi `notifyAll` hota hai), (3) `Thread.sleep` se baari-baari karwana, jo timing pe tika hai.

::: interview
"Wait loop mein kyun?": "`wait()` se return sirf hint hai, guarantee nahi. Spurious wakeup, `notifyAll` se kai threads ka jaagna, ya re-acquire se pehle kisi aur ka condition badal dena. `while (!condition) wait();` se return ke baad lock bhi hai aur condition bhi sach." Follow-up "notify kab?": "Jab saare waiters ek condition pe hon aur ek signal pe ek hi aage badh sake; warna `notifyAll`, ya `ReentrantLock` ke alag `Condition`."
:::

## `sleep` vs `wait`

| | `Thread.sleep(ms)` | `obj.wait()` / `obj.wait(ms)` |
|---|---|---|
| Kahan defined | `Thread` ka static method | `Object` ka instance method (har object pe) |
| Lock release? | **Nahi.** Jo bhi locks pakde hain, pakde rehte hain | **Haan, sirf `obj` ka.** Baaki pakde hue monitors nahi chhodta |
| Kahan call kar sakte ho | Kahin bhi | Sirf `synchronized (obj)` ke andar, warna `IllegalMonitorStateException` |
| Kaun jagata hai | Time pura hona, ya interrupt | `obj.notify()`/`notifyAll()`, timeout (`wait(ms)`), interrupt, ya spurious wakeup |
| Thread state | TIMED_WAITING | WAITING (`wait()`), TIMED_WAITING (`wait(ms)`) |
| Jaagne ke baad | Seedha aage | Pehle `obj` ka lock dobara lena padta hai (tab tak BLOCKED), phir return |
| Kis liye | Delay, retry backoff, polling interval | Kisi condition ka intezaar, threads ke beech coordination |

"Baaki monitors nahi chhodta" ek chhupa jaal hai: `synchronized (a) { synchronized (b) { b.wait(); } }` mein `b` chhootta hai par `a` pakda rehta hai. Notifier ko pehle `a` chahiye, toh woh `b.notify()` tak pahunchega hi nahi (nested monitor lockout). Wait karte waqt sirf ek lock pakdo.

## Deadlock preview: do locks, ulta order

Deadlock: threads ek doosre ke pakde lock ka intezaar karte hain aur koi aage nahi badhta. Common shakal: thread 1 pehle A phir B, thread 2 pehle B phir A, jaise ek saath `transfer(a, b)` aur `transfer(b, a)`:

```java
import java.lang.management.*;
import java.util.concurrent.*;

public class DeadlockDemo {
    static final Object ACCOUNT_A = new Object();
    static final Object ACCOUNT_B = new Object();

    static void transfer(String name, Object from, Object to, CountDownLatch bothHoldFirstLock) {
        synchronized (from) {
            System.out.println(name + " locked its first account");
            bothHoldFirstLock.countDown();
            try {
                bothHoldFirstLock.await();                 // make sure the other thread holds its first lock too
            } catch (InterruptedException e) {
                return;
            }
            synchronized (to) {                            // waits forever: the other thread holds 'to'
                System.out.println(name + " locked both, transfer done");
            }
        }
    }

    public static void main(String[] args) throws Exception {
        CountDownLatch latch = new CountDownLatch(2);
        Thread t1 = new Thread(() -> transfer("t1", ACCOUNT_A, ACCOUNT_B, latch), "t1-A-to-B");
        Thread t2 = new Thread(() -> transfer("t2", ACCOUNT_B, ACCOUNT_A, latch), "t2-B-to-A");
        t1.setDaemon(true);                                // stuck daemon threads do not stop the JVM from exiting
        t2.setDaemon(true);
        t1.start();
        t2.start();

        t1.join(1000);                                     // never wait forever in a demo
        System.out.println("t1 = " + t1.getState() + ", t2 = " + t2.getState());

        ThreadMXBean mx = ManagementFactory.getThreadMXBean();
        long[] ids = mx.findDeadlockedThreads();           // asks the JVM which threads are stuck in a lock cycle
        if (ids != null) {
            for (ThreadInfo info : mx.getThreadInfo(ids)) {
                System.out.println(info.getThreadName() + " waits for " + info.getLockName()
                        + " held by " + info.getLockOwnerName());
            }
        }
        if (args.length > 0) Thread.sleep(Long.parseLong(args[0]));   // only used to take a thread dump
        System.out.println("main exits; JVM ends because t1 and t2 are daemon threads");
    }
}
```

`CountDownLatch` sirf pakka karta hai ki dono threads pehla lock le chuke hon, taaki deadlock har run mein dikhe ([chapter 10](#/topic/mt-10)). Sample output (pehli do lines ka order aur hash codes badal sakte hain):

```text
t1 locked its first account
t2 locked its first account
t1 = BLOCKED, t2 = BLOCKED
t1-A-to-B waits for java.lang.Object@15eb5ee5 held by t2-B-to-A
t2-B-to-A waits for java.lang.Object@2145b572 held by t1-A-to-B
main exits; JVM ends because t1 and t2 are daemon threads
```

### Thread dump mein kaise pehchano

App "hang", CPU low, requests timeout: thread dump lo, `jstack <pid>` ya `jcmd <pid> Thread.print`. Demo ko `java DeadlockDemo.java 6000` se chala ke dump liya (addresses chhote kiye, kuch frames hataye):

```text
"t1-A-to-B" #25 ... daemon prio=5 ... waiting for monitor entry
   java.lang.Thread.State: BLOCKED (on object monitor)
	at DeadlockDemo.transfer(DeadlockDemo.java:18)
	- waiting to lock <0x...9168> (a java.lang.Object)
	- locked <0x...9158> (a java.lang.Object)

Found one Java-level deadlock:
=============================
"t1-A-to-B":
  waiting to lock monitor 0x... (object 0x...9168, a java.lang.Object),
  which is held by "t2-B-to-A"

"t2-B-to-A":
  waiting to lock monitor 0x... (object 0x...9158, a java.lang.Object),
  which is held by "t1-A-to-B"
...
Found 1 deadlock.
```

Pehchaan: `BLOCKED (on object monitor)`, `- locked <X>` aur `- waiting to lock <Y>`, doosre thread mein ulta, aur JVM khud `Found one Java-level deadlock` likhta hai. Upar ka `notify()` wala hang yahan nahi dikhega: wahan threads `WAITING (on object monitor)` hain, lock cycle nahi.

### Fix: lock ordering

Sabse common fix: **saare threads locks ek hi global order mein lein**, jaise "chhoti id wala account pehle":

```java
public class LockOrdering {
    static class Account {
        final int id;
        final Object lock = new Object();
        int balance;                                   // guarded by lock

        Account(int id, int balance) { this.id = id; this.balance = balance; }
    }

    static void transfer(Account from, Account to, int amount) {
        // Global rule: always lock the account with the smaller id first
        Account first = from.id < to.id ? from : to;
        Account second = from.id < to.id ? to : from;
        synchronized (first.lock) {
            synchronized (second.lock) {
                from.balance -= amount;
                to.balance += amount;
            }
        }
    }

    public static void main(String[] args) throws Exception {
        Account a = new Account(1, 1000);
        Account b = new Account(2, 1000);
        Thread t1 = new Thread(() -> { for (int i = 0; i < 100_000; i++) transfer(a, b, 1); });
        Thread t2 = new Thread(() -> { for (int i = 0; i < 100_000; i++) transfer(b, a, 1); });
        t1.start(); t2.start();
        t1.join(); t2.join();
        System.out.println("a = " + a.balance + ", b = " + b.balance + ", total = " + (a.balance + b.balance));
        // a = 1000, b = 1000, total = 2000
    }
}
```

Ab dono directions pehle account 1 ka lock lete hain, toh cycle ban hi nahi sakti. Coffman conditions, `tryLock` backoff, livelock aur starvation [chapter 11](#/topic/mt-11) mein.

## `synchronized` ki limits, aur aage kya

`synchronized` simple hai aur release automatic. Par kuch kaam ye kar hi nahi sakta:

| Zaroorat | `synchronized` | `ReentrantLock` |
|---|---|---|
| Lock na mile toh timeout ke baad chhod do | ✗ | ✓ `tryLock(time, unit)` |
| Lock ka intezaar karte hue interrupt ho sako | ✗ (BLOCKED thread interrupt ignore karta hai) | ✓ `lockInterruptibly()` |
| Ek lock pe alag-alag conditions (notFull, notEmpty) | ✗ ek monitor = ek wait set | ✓ `newCondition()` jitne chahiye |
| Fair ordering | ✗ | ✓ `new ReentrantLock(true)` |
| Ek method mein lock, doosre mein unlock | ✗ block-structured | ✓ (par `finally` mein unlock tumhari zimmedari) |
| Exception pe auto release | ✓ | ✗ `finally { unlock(); }` likhna padta hai |

Ek jhalak, jo `synchronized` se possible nahi:

```java
import java.util.concurrent.*;
import java.util.concurrent.locks.*;

public class TryLockPreview {
    public static void main(String[] args) throws Exception {
        ReentrantLock lock = new ReentrantLock();
        Thread holder = new Thread(() -> {
            lock.lock();
            try {
                Thread.sleep(1000);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            } finally {
                lock.unlock();
            }
        });
        holder.start();
        Thread.sleep(100);

        if (lock.tryLock(200, TimeUnit.MILLISECONDS)) {   // synchronized has no way to say "give up after 200 ms"
            try {
                System.out.println("got the lock");
            } finally {
                lock.unlock();
            }
        } else {
            System.out.println("gave up after 200 ms, returning a fallback");
        }
        holder.join();
        // gave up after 200 ms, returning a fallback
    }
}
```

Detail [chapter 4](#/topic/mt-04) mein. Production mein aksar low-level tools chahiye hi nahi: producer-consumer ke liye `BlockingQueue` ([chapter 9](#/topic/mt-09)), counters ke liye atomics ([chapter 5](#/topic/mt-05)). `wait`/`notify` aaj kal mostly interviews aur purane code mein milta hai: samajhna zaroori, likhna kam.

### Virtual threads aur `synchronized` (JEP 491)

Java 21 ke virtual threads mein dikkat thi: `synchronized` ke andar block (I/O, `wait()`) hone pe virtual thread apne carrier (platform) thread ko **pin** kar deta tha. Isliye advice thi "`synchronized` ki jagah `ReentrantLock`". **JEP 491 (Java 24)** ne ye theek kiya: ab monitor pakde hue bhi, `synchronized` entry pe ya `Object.wait()` mein block hote waqt virtual thread carrier se unmount ho jaata hai. Java 25 pe woh advice zaroori nahi. Native code ke andar se block karne jaise kuch cases mein pinning ab bhi hai; JFR ka `jdk.VirtualThreadPinned` event unhe dikhata hai. Detail [chapter 13](#/topic/mt-13) mein.

### Production angle: `synchronized` sirf ek JVM ke andar hai

Teen pods chal rahe hain toh `synchronized` sirf **ek pod** ke threads rokta hai; do pods same seat book karein toh DB locking (`SELECT ... FOR UPDATE`, optimistic `@Version`) ya distributed lock chahiye. Aur Spring beans default singleton hain: `@Service` ke mutable fields sab request threads share karte hain, unhe hatao ya guard karo.

::: warn
`@Transactional` method pe `synchronized` race fix nahi karta. Proxy method ke **bahar** commit karta hai: lock method return pe chhootta hai, commit baad mein. Us gap mein doosra thread lock le ke DB se purana data padh sakta hai. Fix: DB locking, ya lock transaction boundary ke bahar.
:::

## Interview traps: "kya hoga?"

Pehle khud socho, phir answer padho. Racy outputs run-to-run badalte hain, neeche mere runs ke samples hain.

### Trap 1: har call pe naya lock

```java
public class MTrap1 {
    private int count = 0;

    void increment() {
        synchronized (new Object()) {       // a brand-new lock on every call
            count++;
        }
    }

    public static void main(String[] args) throws Exception {
        MTrap1 c = new MTrap1();
        Runnable r = () -> { for (int i = 0; i < 1_000_000; i++) c.increment(); };
        Thread t1 = new Thread(r), t2 = new Thread(r);
        t1.start(); t2.start();
        t1.join(); t2.join();
        System.out.println(c.count);
    }
}
```

**Answer: 2000000 se kam, har run mein alag (mere runs: 1013032, 1257944, 1008443).** Har call apna naya object lock karti hai, toh koi exclusion nahi; JIT aise lock ko poora hata bhi sakta hai (lock elision). Lock tabhi kaam karta hai jab saare threads **same object** pe lock lein.

### Trap 2: static field, instance lock

```java
public class MTrap2 {
    static int totalRequests = 0;

    synchronized void handle() {            // locks 'this'
        totalRequests++;                    // but the field is static: shared by all instances
    }

    public static void main(String[] args) throws Exception {
        MTrap2 h1 = new MTrap2(), h2 = new MTrap2();
        Thread t1 = new Thread(() -> { for (int i = 0; i < 1_000_000; i++) h1.handle(); });
        Thread t2 = new Thread(() -> { for (int i = 0; i < 1_000_000; i++) h2.handle(); });
        t1.start(); t2.start();
        t1.join(); t2.join();
        System.out.println(totalRequests);
    }
}
```

**Answer: aksar 2000000 se kam (mere runs: 1688725, 1566719, 1999721, 1612336).** `t1` `h1` ka lock leta hai, `t2` `h2` ka: do locks, ek shared static field. 1999721 jaisa "almost sahi" result hi is bug ko testing mein chhupa deta hai. Fix: `static synchronized void handle()` ya `private static final Object LOCK`.

### Trap 3: `wait()` bina lock ke

```java
Object lock = new Object();
lock.wait();
```

**Answer: compile ho jaata hai, runtime pe turant `java.lang.IllegalMonitorStateException: current thread is not owner`.** `wait`/`notify`/`notifyAll` ke liye usi object ka monitor chahiye. Kisi **aur** object ka lock pakad ke `lock.notify()` karoge tab bhi yahi exception.

### Trap 4: `if` instead of `while`

```java
import java.util.*;

public class MTrap4 {
    private final Deque<String> jobs = new ArrayDeque<>();

    synchronized String take() throws InterruptedException {
        if (jobs.isEmpty()) {               // 'if' instead of 'while'
            wait();
        }
        return jobs.removeFirst();
    }

    synchronized void add(String job) {
        jobs.addLast(job);
        notifyAll();
    }

    public static void main(String[] args) throws Exception {
        MTrap4 q = new MTrap4();
        Runnable worker = () -> {
            try {
                System.out.println(Thread.currentThread().getName() + " got " + q.take());
            } catch (NoSuchElementException e) {
                System.out.println(Thread.currentThread().getName() + " failed: " + e);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }
        };
        Thread w1 = new Thread(worker, "w1"), w2 = new Thread(worker, "w2");
        w1.start(); w2.start();
        Thread.sleep(100);                  // both workers are now inside wait()
        q.add("job-1");                     // one job, but notifyAll wakes both
        w1.join(); w2.join();
    }
}
```

**Answer: ek worker ko `job-1` milta hai, doosra `java.util.NoSuchElementException` se crash.** Kaunsa worker jeetega ye run pe depend karta hai (sample: `w2 got job-1`, `w1 failed: java.util.NoSuchElementException`). `notifyAll` ne dono jagaye; pehle ne job utha li; doosra `if` ki wajah se condition dobara check kiye bina `removeFirst()` pe pahuncha. `while` hota toh woh wapas wait karta.

### Trap 5: `notify()` pehle, `wait()` baad mein

```java
public class MTrap5 {
    public static void main(String[] args) throws Exception {
        Object lock = new Object();

        Thread notifier = new Thread(() -> {
            synchronized (lock) {
                lock.notify();
                System.out.println("notifier: signal sent");
            }
        });
        notifier.start();
        notifier.join();                    // the signal goes out before anyone is waiting

        Thread waiter = new Thread(() -> {
            synchronized (lock) {
                try {
                    lock.wait();
                    System.out.println("waiter: woke up");
                } catch (InterruptedException e) {
                    System.out.println("waiter: interrupted, never got the signal");
                }
            }
        });
        waiter.start();
        waiter.join(1000);
        System.out.println("waiter after 1s: " + waiter.getState());
        waiter.interrupt();                 // clean up so the program ends
        waiter.join();
    }
}
```

**Answer:**

```text
notifier: signal sent
waiter after 1s: WAITING
waiter: interrupted, never got the signal
```

Wait set khaali tha, toh `notify()` no-op; baad mein aaya waiter hamesha ke liye so gaya (yahan `interrupt()` ne bachaaya). Fix: guarded block. Notifier **state** set kare (`done = true`), waiter `while (!done) wait();` kare; late waiter state dekh ke seedha nikal jaayega.

### Trap 6: badalte hue `Integer` pe lock

```java
public class MTrap6 {
    private Integer count = 0;

    void increment() {
        synchronized (count) {              // locks the object 'count' points to right now
            count++;                        // count = Integer.valueOf(count + 1): a different object
        }
    }

    public static void main(String[] args) throws Exception {
        MTrap6 c = new MTrap6();
        Runnable r = () -> { for (int i = 0; i < 1_000_000; i++) c.increment(); };
        Thread t1 = new Thread(r), t2 = new Thread(r);
        t1.start(); t2.start();
        t1.join(); t2.join();
        System.out.println(c.count);
    }
}
```

**Answer: compile pe warning `[identity] attempt to synchronize on an instance of a value-based class`, aur result 2000000 se kam (mere runs: 1608934, 1599255, 1568880).** `count++` naya `Integer` bana ke field ko us pe point karta hai: ek thread purane object pe lock pakde hai, doosra naye pe. Rule: lock field `private final` ho aur kabhi na badle; data alag field mein.

### Trap 7: kaun sa call block hoga?

```java
public class MTrap7 {
    synchronized void slowSync() throws InterruptedException { Thread.sleep(500); }
    synchronized void otherSync() { }
    void plain() { }
    static synchronized void staticSync() { }

    static long ms(Runnable r) {
        long start = System.nanoTime();
        r.run();
        return (System.nanoTime() - start) / 1_000_000;
    }

    public static void main(String[] args) throws Exception {
        MTrap7 obj = new MTrap7();
        Thread a = new Thread(() -> {
            try { obj.slowSync(); } catch (InterruptedException e) { }
        });
        a.start();
        Thread.sleep(50);                   // thread a now holds obj's monitor for ~500 ms

        System.out.println("plain():      " + ms(obj::plain) + " ms");
        System.out.println("staticSync(): " + ms(MTrap7::staticSync) + " ms");
        System.out.println("otherSync():  " + ms(obj::otherSync) + " ms");
        System.out.println("new MTrap7().otherSync(): " + ms(() -> new MTrap7().otherSync()) + " ms");
        a.join();
    }
}
```

**Answer: sirf `obj.otherSync()` rukta hai (~450 ms), baaki teen turant (0 ms).** `plain()` lock maangta hi nahi, `staticSync()` ko `MTrap7.class` chahiye, `new MTrap7().otherSync()` ko alag object. Sirf `obj.otherSync()` ko wahi monitor chahiye jo thread `a` ke paas hai: **same object** ke saare synchronized methods rukte hain, non-synchronized nahi.

::: card
@q `synchronized` kya-kya guarantee karta hai?
@a Mutual exclusion (same monitor pe ek waqt ek thread), atomicity (block ka compound action baaki threads ko ek unit dikhta hai) aur visibility (monitor ka unlock usi monitor ke agle lock se happens-before hai, toh agla owner pichhle ke saare writes dekhta hai). Lock reentrant hai aur exception pe bhi release hota hai.
:::

::: card
@q `synchronized` instance method aur `static synchronized` method kis object pe lock lete hain?
@a Instance method `this` pe (`synchronized (this)` ke barabar), static method `ClassName.class` pe. Ye do alag locks hain, isliye ek thread instance method mein aur doosra static method mein ek saath chal sakte hain. Static field ko instance lock se guard karna classic bug hai.
:::

::: card
@q Reentrancy kya hai, aur iske bina kya hota?
@a Jo thread kisi monitor ka owner hai woh usi ko dobara le sakta hai; JVM owner aur hold count rakhta hai, count zero hone pe lock free. Iske bina synchronized method se same object ka doosra synchronized method call karna, ya subclass se `super.syncMethod()` call karna, thread ko apne hi lock pe self-deadlock kara deta.
:::

::: card
@q `count++` thread-safe kyun nahi hai, `synchronized` ke bina?
@a Ye teen steps hain: read, add, write. Do threads same value padh ke dono +1 likhein toh ek update kho jaata hai (lost update). Fix: `synchronized` (ya single variable ke liye `AtomicInteger`/`LongAdder`). `volatile` kaafi nahi, woh sirf visibility deta hai, atomicity nahi.
:::

::: card
@q Read-modify-write aur check-then-act race mein kya farak hai?
@a Read-modify-write: value padh ke uske basis pe nayi value likhna (`count++`), beech mein kisi aur ka write kho jaata hai. Check-then-act: condition check karke action lena (`if (seats > 0) seats--`, lazy init, `if (!map.containsKey) put`), beech mein state badal gayi toh check stale. Dono ka fix: poora compound action ek lock ke andar.
:::

::: card
@q `synchronized(this)` ki jagah private final lock object kyun prefer karte hain?
@a `this` public hai: bahar ka koi bhi code us pe synchronize karke tumhare methods ko block kar sakta hai ya deadlock bana sakta hai. `private final Object lock = new Object()` sirf class ke andar dikhta hai, toh locking policy encapsulated rehti hai; `final` se lock kabhi reassign nahi hota.
:::

::: card
@q String literal ya `Integer` pe synchronize kyun nahi karna chahiye?
@a String literals intern hote hain, toh poore JVM mein `"LOCK"` ek hi object: unrelated code (libraries bhi) same lock share kar lete hain. `Integer` -128..127 cached hain, aur boxed values immutable hain, `count++` naya object bana ke lock hi badal deta hai. javac warning deta hai "attempt to synchronize on an instance of a value-based class".
:::

::: card
@q `synchronized` block ke andar exception aaye toh lock ka kya hota hai?
@a Lock release ho jaata hai. Synchronized method pe JVM `ACC_SYNCHRONIZED` flag se, aur block pe compiler ek exception handler banata hai jo `monitorexit` chalata hai. Isliye `ReentrantLock` ki tarah `finally { unlock(); }` nahi likhna padta. Par object ka state aadha-adhoora update reh sakta hai, woh tumhari zimmedari hai.
:::

::: card
@q `wait()` aur `notify()` ko synchronized ke andar hi kyun call karna padta hai?
@a Warna `IllegalMonitorStateException` ("current thread is not owner"). Design reason: condition check aur `wait()` ke beech gap na rahe. Bina lock ke check karke wait karte toh beech mein notify aa ke miss ho sakta tha (lost wakeup). Lock ke andar check hota hai aur `wait()` lock ko atomically chhod ke wait set mein jaata hai.
:::

::: card
@q `wait()` ko hamesha `while` loop mein kyun likhte hain?
@a Return hona condition true hone ki guarantee nahi: spurious wakeups (Javadoc khud warn karta hai), `notifyAll` se kai threads jaagna, notify aur lock re-acquire ke beech kisi aur ka condition badal dena, galat condition wala signal, ya `wait(ms)` ka timeout. `while (!condition) wait();` in sab ko handle karta hai.
:::

::: card
@q `notify()` vs `notifyAll()`: kab kya?
@a `notify()` wait set se ek arbitrary thread jagata hai, `notifyAll()` sabko. Ek monitor pe alag conditions ke waiters hon toh `notify()` galat thread jaga sakta hai aur signal waste, sab threads hamesha ke liye wait karte reh jaate hain. `notify()` sirf tab jab saare waiters ek hi condition pe hon aur ek signal pe ek hi aage badh sake. Default `notifyAll()`; targeted signal chahiye toh `ReentrantLock` + multiple `Condition`.
:::

::: card
@q `sleep()` aur `wait()` mein kya farak hai?
@a `sleep` `Thread` ka static method hai, kahin bhi call hota hai, **koi lock nahi chhodta**, time ya interrupt pe jaagta hai. `wait` `Object` ka method hai, sirf us object ke synchronized ke andar, **us object ka lock chhodta hai** (baaki held locks nahi), notify/notifyAll/timeout/interrupt/spurious pe jaagta hai aur return se pehle lock dobara leta hai.
:::

::: card
@q BLOCKED aur WAITING state mein kya farak hai?
@a BLOCKED: thread `synchronized` mein ghusna chahta hai par monitor kisi aur ke paas hai; interrupt se bhi bahar nahi nikalta. WAITING: thread ne khud `wait()`, `join()` ya `LockSupport.park()` call kiya aur signal ka intezaar kar raha hai; `wait(ms)`/`sleep(ms)` pe TIMED_WAITING. `wait` se jaaga thread lock wapas milne tak BLOCKED rehta hai.
:::

::: card
@q Lost wakeup (missed signal) kya hai aur kaise bachte hain?
@a `notify()` tab hua jab koi wait nahi kar raha tha, toh signal gayab; baad mein aaya thread hamesha ke liye wait karta hai. Monitor signals yaad nahi rakhta. Bachao: signal ko ek state variable ke saath jodo (`done = true` phir `notifyAll`), aur waiter `while (!done) wait();` kare, sab same lock ke andar. Late aane wala waiter state dekh ke seedha nikal jaata hai.
:::

::: card
@q Deadlock kya hai, thread dump mein kaise dikhta hai, aur kaise rokoge?
@a Threads ek doosre ke pakde locks ka intezaar karte hain, jaise T1: A phir B, T2: B phir A. `jstack`/`jcmd Thread.print` mein threads `BLOCKED (on object monitor)` dikhte hain, `- locked <X>` aur `- waiting to lock <Y>`, aur JVM "Found one Java-level deadlock" print karta hai. `ThreadMXBean.findDeadlockedThreads()` se code se bhi detect hota hai. Fix: saare threads ek global lock order follow karein (jaise chhoti id pehle), ya `tryLock` timeout se backoff.
:::

::: card
@q `synchronized` ki limitations kya hain, aur `ReentrantLock` kab lena chahiye?
@a `synchronized` mein timeout/`tryLock` nahi, lock ka intezaar interruptible nahi, ek monitor pe sirf ek wait set (alag conditions nahi), fairness option nahi, aur lock/unlock ek hi block mein hone chahiye. Inme se kuch chahiye toh `ReentrantLock` (`tryLock`, `lockInterruptibly`, `newCondition`, fair mode), bas `finally` mein unlock khud karna hoga. Simple mutual exclusion ke liye `synchronized` hi theek hai.
:::

::: card
@q Biased locking ka kya hua? Uncontended `synchronized` slow hai kya?
@a Biased locking JDK 15 mein deprecated aur default off hua, JDK 18 mein remove. Uncontended lock aaj bhi sasta hai (kuch atomic instructions), aur JIT lock elision/coarsening bhi karta hai. Asli cost contention mein hai: spinning, OS parking, context switches, threads ka line mein lagna. Isliye fix "synchronized hatao" nahi, contention ghatao: chhote critical sections, fine-grained locks, ya lock-free structures.
:::

::: card
@q Virtual threads ke saath `synchronized` use karna ab theek hai?
@a Java 24 ke JEP 491 se haan, zyada tar. Pehle (Java 21-23) `synchronized` ke andar block hone pe virtual thread carrier ko pin kar deta tha, isliye `ReentrantLock` ki advice thi. Ab monitor pakde hue, synchronized entry pe ya `Object.wait()` mein block hone pe bhi virtual thread unmount ho jaata hai. Native code ke andar se block karne jaise kuch cases mein pinning ab bhi hai; JFR ka `jdk.VirtualThreadPinned` event unhe dikhata hai.
:::

::: card
@q Spring Boot app mein `synchronized` se race fix ho jaayegi?
@a Sirf ek JVM ke andar. Multiple pods/instances ke beech `synchronized` kuch nahi karta; wahan DB locking (`SELECT ... FOR UPDATE`, optimistic `@Version`) ya distributed lock chahiye. Aur `@Transactional` method pe `synchronized` lagao toh lock method return pe chhoot jaata hai jabki commit proxy baad mein karta hai, toh us gap mein race bachi rehti hai.
:::

::: quiz
@q Thread A ek object ke `synchronized` instance method ke andar 5 second sleep kar raha hai. Usi waqt thread B usi class ka `static synchronized` method call karta hai. Kya hoga?
@options
- B 5 second tak BLOCKED rahega
- B turant chal jaayega, kyunki static method `Class` object ka lock leta hai
- `IllegalMonitorStateException`
- B tab chalega jab A `wait()` call kare
@answer 2
@explain Instance synchronized method `this` lock karta hai, static synchronized method `ClassName.class`. Do alag locks hain, toh dono ek saath chal sakte hain. A ka `sleep` sirf `this` ka lock pakde rakhta hai.
:::

::: quiz
@q Ye code kya karega?
```java
Object lock = new Object();
lock.notify();
```
@options
- Kuch nahi, koi wait nahi kar raha toh no-op
- Compile error
- `IllegalMonitorStateException: current thread is not owner`
- Current thread WAITING state mein chala jaayega
@answer 3
@explain `notify`/`notifyAll`/`wait` ke liye usi object ka monitor pakda hona chahiye, yaani `synchronized (lock) { ... }` ke andar. Compile ho jaata hai, par runtime pe `IllegalMonitorStateException`.
:::

::: quiz
@q Do threads 10 lakh baar `increment()` call karte hain. Final `count`?
```java
class Counter {
    private int count;

    void increment() {
        synchronized (new Object()) {
            count++;
        }
    }
}
```
@options
- Hamesha 2000000
- Aksar 2000000 se kam, har run mein alag
- Deadlock
- Compile error: synchronized on a new object not allowed
@answer 2
@explain Har call apna naya object lock karti hai, toh threads kabhi same lock pe compete hi nahi karte: koi mutual exclusion nahi, lost updates. Lock tabhi kaam karta hai jab saare threads same object pe lock lein.
:::

::: quiz
@q `obj.wait()` ke baare mein kaunsi baat sahi hai?
@options
- Ye thread ke pakde hue saare locks chhod deta hai
- Ye koi lock nahi chhodta, `sleep` jaisa hai
- Ye sirf `obj` ka lock chhodta hai, aur return hone se pehle use dobara acquire karta hai
- Ye `obj` ka lock chhodta hai aur jaagne ke baad bina lock ke aage chalta hai
@answer 3
@explain `wait()` sirf usi object ka monitor chhodta hai jis pe call hua (baaki held monitors pakde rehte hain, isse nested monitor lockout hota hai). Jaagne ke baad thread pehle lock ke liye compete karta hai, phir hi `wait()` se return hota hai.
:::

::: quiz
@q `if (queue.isEmpty()) wait();` ki jagah `while (queue.isEmpty()) wait();` likhne ki sabse sahi wajah?
@options
- `while` faster hai
- Spurious wakeups ho sakte hain aur notify ke baad bhi koi aur thread condition badal sakta hai, toh return ke baad dobara check zaroori hai
- `if` ke saath `wait()` compile nahi hota
- `while` se `notify()` ki zaroorat khatam ho jaati hai
@answer 2
@explain `wait()` se return hona condition true hone ki guarantee nahi. Spurious wakeup, `notifyAll` se kai threads ka jaagna, ya beech mein kisi aur ka item utha lena: `while` sab handle karta hai.
:::

::: quiz
@q Capacity-1 buffer, 2 producers, 2 consumers, sab ek hi monitor pe wait karte hain aur `notify()` (notifyAll nahi) use karte hain. Sabse bada risk?
@options
- `IllegalMonitorStateException`
- Items duplicate ho jaayenge
- Consumer kisi consumer ko (ya producer kisi producer ko) jaga sakta hai; aakhir mein saare threads WAITING mein atak sakte hain
- Koi risk nahi, `notify` hamesha sahi thread jagata hai
@answer 3
@explain `notify()` arbitrary ek thread jagata hai. Alag conditions ke waiters ek monitor pe hon toh signal galat thread ko ja sakta hai, woh wapas so jaata hai aur signal waste. Isliye `notifyAll()` ya `ReentrantLock` ke alag `Condition`.
:::

::: quiz
@q Ek `synchronized` method same object ke doosre `synchronized` method ko call karta hai. Kya hoga?
@options
- Theek chalega, intrinsic locks reentrant hain
- Self-deadlock, thread apne hi lock ka intezaar karega
- `IllegalMonitorStateException`
- Doosra method bina lock ke chalega
@answer 1
@explain Owner thread usi monitor ko dobara le sakta hai; JVM hold count badhata hai aur har exit pe ghatata hai. Count zero hone pe hi lock free hota hai.
:::

::: quiz
@q Thread 1: `synchronized (a) { synchronized (b) {...} }`. Thread 2: `synchronized (b) { synchronized (a) {...} }`. Deadlock ka sabse seedha fix?
@options
- Dono threads ki priority badha do
- Locks ke beech `Thread.sleep()` daal do
- `a` aur `b` ko `volatile` bana do
- Dono threads locks ko ek hi global order mein lein (pehle `a`, phir `b`)
@answer 4
@explain Deadlock ke liye lock-wait cycle chahiye. Sab threads same order mein locks lein toh cycle ban hi nahi sakti. Sleep sirf chance badalta hai, `volatile` locking pe asar nahi daalta.
:::

::: quiz
@q Thread A `synchronized (lock)` ke andar `Thread.sleep(2000)` kar raha hai. Thread B usi `lock` pe `synchronized` mein ghusne ki koshish karta hai. 1 second baad A aur B ki states?
@options
- A: TIMED_WAITING, B: BLOCKED
- A: WAITING, B: WAITING
- A: RUNNABLE, B: BLOCKED
- A: TIMED_WAITING, B: RUNNABLE (kyunki sleep lock chhod deta hai)
@answer 1
@explain `sleep` thread ko TIMED_WAITING mein daalta hai par lock nahi chhodta. B monitor entry pe atka hai, toh BLOCKED. Lock chhodne wala `wait()` hai, `sleep()` nahi.
:::
