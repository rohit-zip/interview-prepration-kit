# Locks: ReentrantLock, ReadWriteLock, StampedLock

[Chapter 2](#/topic/mt-02) ke end mein ek table tha: `synchronized` timeout nahi de sakta, interrupt nahi sunta, aur ek monitor pe sirf ek waiting room deta hai. Ye chapter `java.util.concurrent.locks` package ka hai, jo Java 5 mein inhi kamiyon ke liye aaya: `Lock` interface, `ReentrantLock` (try/finally idiom, reentrancy, `tryLock`, `lockInterruptibly`, fairness), `Condition` (ek lock, kai waiting rooms), `ReentrantReadWriteLock` (readers ek saath), aur Java 8 ka `StampedLock` (optimistic reads). Phir ek decision table, virtual threads ka note, AQS ki jhalak, aur 8 traps. "synchronized vs ReentrantLock?" SDE-2 interview mein almost pakka aata hai, aur achha jawab sirf "ReentrantLock flexible hai" nahi hota: kab, kyun, aur kis keemat pe.

## `synchronized` kahan kam padta hai

`synchronized` ka sabse bada gun hai ki release automatic hai: block se kaise bhi niklo (return ya exception), monitor chhoot jaata hai. Par kuch kaam ye kar hi nahi sakta, aur production mein inki zaroorat padti hai:

| Zaroorat | Real example | Tool |
|---|---|---|
| Lock na mile toh thodi der baad chhod do | Payment API: account ka lock 200 ms mein na mile toh "retry later" bhejo, request thread mat atkao | `tryLock(timeout)` |
| Wait karte hue cancel ho sako | `shutdownNow()` aur `future.cancel(true)` interrupt bhejte hain; `synchronized` pe BLOCKED thread use ignore karta hai | `lockInterruptibly()` |
| Ek lock, alag waiting rooms | Bounded buffer: producers "not full" ka, consumers "not empty" ka intezaar karein | `Condition` |
| Pehle aao, pehle pao | Koi thread bhookha na rahe | `new ReentrantLock(true)` |
| Lock ek scope mein, unlock doosre mein | Hand-over-hand locking: linked list mein node A lock, B lock, A unlock, C lock... | `Lock` (block-structured nahi) |
| Padhne wale ek saath andar | Config/catalog jahan 1000 reads pe ek write hota hai | `ReentrantReadWriteLock`, `StampedLock` |
| Lock ka haal dekhna | Kaun pakde hai, kitne line mein hain | `isLocked()`, `getQueueLength()` |

Keemat: **unlock tumhari zimmedari hai.** Har naye feature ke saath ek naya bug aata hai jo `synchronized` mein possible hi nahi tha. Isliye default abhi bhi `synchronized` hai; explicit lock tab, jab upar ki list mein se kuch chahiye.

## `Lock` interface

| Method | Kya karta hai | Interrupt / notes |
|---|---|---|
| `lock()` | Lock milne tak ruko | Wait ke dauraan interrupt ignore; lock milne ke baad flag set milta hai |
| `lockInterruptibly()` | Lock milne tak ruko | Interrupt pe `InterruptedException`, wait khatam |
| `tryLock()` | Abhi free hai toh lo aur `true`, warna turant `false` | Wait hi nahi karta |
| `tryLock(time, unit)` | Itni der tak koshish, phir `false` | Interrupt pe `InterruptedException` |
| `unlock()` | Lock chhodo | Owner nahi ho toh `IllegalMonitorStateException` (`ReentrantLock` mein) |
| `newCondition()` | Is lock se bandha ek `Condition` | |

**Memory semantics**: `Lock` ke Javadoc ka "Memory Synchronization" section kehta hai ki har implementation ko built-in monitor jaisa hi memory effect dena hoga: successful `lock()` = monitor enter, successful `unlock()` = monitor exit. Yaani [chapter 3](#/topic/mt-03) ka "unlock → agla lock happens-before" rule yahan bhi lagu hai; guarded fields ko `volatile` banane ki zaroorat nahi. Failed `tryLock()` koi guarantee nahi deta.

Implementations: `ReentrantLock`, `ReentrantReadWriteLock` ke `readLock()`/`writeLock()`, aur `StampedLock` ke views (`asReadLock()`, `asWriteLock()`). Field ko `Lock` type ka rakh sakte ho, par diagnostics methods (`getHoldCount`, `getQueueLength`) sirf `ReentrantLock` class pe hain. Standard idiom, jo Javadoc khud deta hai:

```java
import java.util.concurrent.locks.*;

class Counter {
    private final Lock lock = new ReentrantLock();
    private long value;                       // guarded by lock

    void increment() {
        lock.lock();                          // last statement before try
        try {
            value++;
        } finally {
            lock.unlock();                    // first statement in finally
        }
    }

    long get() {
        lock.lock();                          // readers lock too: visibility needs it
        try {
            return value;
        } finally {
            lock.unlock();
        }
    }
}
```

`Lock` `AutoCloseable` nahi hai, toh try-with-resources nahi chalta; `try`/`finally` hi standard hai.

## `ReentrantLock`

### Idiom: `lock()` try ke theek pehle, `unlock()` finally mein

Dono aadhe zaroori hain:

- **`unlock()` finally mein**: exception aaye ya beech mein `return`, lock chhootna hi chahiye.
- **`lock()` try ke bahar**: agar `lock()` (ya `lockInterruptibly()`) khud fail ho, toh lock tumhare paas hai hi nahi. Try ke andar hota toh finally ka `unlock()` `IllegalMonitorStateException` phenkta aur asli exception chhup jaata (Trap 2). `lock()` aur `try` ke beech koi aur line mat likho.

Finally bhool gaye toh kya hota hai:

```java
import java.util.concurrent.*;
import java.util.concurrent.locks.*;

public class ForgotFinally {
    static final ReentrantLock lock = new ReentrantLock();
    static int balance = 100;                                   // guarded by lock

    static void withdrawBuggy(int amount) {
        lock.lock();
        if (amount > balance) {
            throw new IllegalArgumentException("insufficient balance");   // BUG: leaves with the lock still held
        }
        balance -= amount;
        lock.unlock();                                          // never reached on the exception path
    }

    public static void main(String[] args) throws Exception {
        Thread t1 = new Thread(() -> {
            try {
                withdrawBuggy(500);
            } catch (IllegalArgumentException e) {
                System.out.println("t1 failed: " + e.getMessage());
            }
        }, "t1");
        t1.start();
        t1.join();
        System.out.println("t1 alive: " + t1.isAlive() + ", lock still locked: " + lock.isLocked());

        Thread t2 = new Thread(() -> {
            try {
                if (lock.tryLock(1, TimeUnit.SECONDS)) {        // with plain lock() t2 would wait forever
                    try {
                        balance -= 10;
                    } finally {
                        lock.unlock();
                    }
                    System.out.println("t2 withdrew 10");
                } else {
                    System.out.println("t2 gave up after 1s: the lock belongs to a dead thread");
                }
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }
        }, "t2");
        t2.start();
        t2.join();
    }
}
```

Output (har run mein same):

```text
t1 failed: insufficient balance
t1 alive: false, lock still locked: true
t2 gave up after 1s: the lock belongs to a dead thread
```

`t1` mar chuka hai, phir bhi lock uske naam pe hai. Thread khatam hone pe `ReentrantLock` apne aap release nahi hota (monitor ke ulat, jo exception ke saath block se nikalte hi chhoot jaata hai). `t2` plain `lock()` use karta toh hamesha ke liye WAITING mein atakta, aur uske baad har naya request thread bhi. Production mein ye "saari requests hang" wala incident banta hai, aur thread dump mein culprit dikhta hi nahi, kyunki woh thread kab ka mar chuka hai.

### Reentrancy aur hold count

`ReentrantLock` naam hi bata raha hai: jo thread lock pakde hai, woh dobara `lock()` kare toh atakta nahi, bas **hold count** badhta hai. Lock tabhi free hota hai jab count wapas 0 ho:

```java
import java.util.concurrent.locks.*;

public class HoldCountDemo {
    private final ReentrantLock lock = new ReentrantLock();
    private int stock = 10;                                       // guarded by lock

    boolean reserve(int qty) {
        lock.lock();
        try {
            System.out.println("reserve(): hold count = " + lock.getHoldCount());
            if (available() < qty) return false;                  // re-enters the same lock
            stock -= qty;
            return true;
        } finally {
            lock.unlock();
        }
    }

    int available() {
        lock.lock();                                              // same thread: hold count goes 1 -> 2
        try {
            System.out.println("available(): hold count = " + lock.getHoldCount());
            return stock;
        } finally {
            lock.unlock();                                        // 2 -> 1, lock still held by reserve()
        }
    }

    public static void main(String[] args) {
        HoldCountDemo inventory = new HoldCountDemo();
        System.out.println("reserved: " + inventory.reserve(3));
        System.out.println("after reserve(): hold count = " + inventory.lock.getHoldCount()
                + ", locked = " + inventory.lock.isLocked());
    }
}
```

```text
reserve(): hold count = 1
available(): hold count = 2
reserved: true
after reserve(): hold count = 0, locked = false
```

Rule: **jitne `lock()`, utne `unlock()`**. Har method apna lock/unlock apne try/finally mein kare, toh count apne aap balance rehta hai; ek bhi unlock kam hua toh lock hamesha ke liye pakda reh jaata hai (Trap 4). Non-reentrant lock pe `reserve()` → `available()` call apne aap se deadlock ho jaati; `StampedLock` ke saath bilkul yahi hota hai (Trap 7). `synchronized` bhi reentrant hai ([chapter 2](#/topic/mt-02)).

### `tryLock()`: intezaar mat karo, ya bas thodi der

Deadlock ke liye chaar shartein ek saath chahiye: mutual exclusion, hold-and-wait, no preemption, circular wait (detail [chapter 11](#/topic/mt-11) mein). [Chapter 2](#/topic/mt-02) ka fix lock ordering tha, jo circular wait todta hai. `tryLock` **hold-and-wait** todta hai: doosra lock na mile toh pehla bhi chhod do, thoda ruko, phir koshish karo.

Do threads ulti direction mein paise bhej rahe hain. Nested `synchronized` ke saath ye wahi deadlock hai jo chapter 2 mein dekha tha:

```java
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;
import java.util.concurrent.locks.*;

public class TryLockTransfer {
    static class Account {
        final String id;
        final ReentrantLock lock = new ReentrantLock();
        long balance;                                              // guarded by lock

        Account(String id, long balance) { this.id = id; this.balance = balance; }
    }

    static final AtomicInteger backOffs = new AtomicInteger();

    // Takes both locks or neither. Never waits while holding a lock, so it cannot deadlock.
    static boolean transfer(Account from, Account to, long amount, long timeoutMs) throws InterruptedException {
        long deadline = System.nanoTime() + TimeUnit.MILLISECONDS.toNanos(timeoutMs);
        while (true) {
            if (from.lock.tryLock()) {
                try {
                    if (to.lock.tryLock()) {
                        try {
                            if (from.balance < amount) return false;
                            from.balance -= amount;
                            to.balance += amount;
                            return true;
                        } finally {
                            to.lock.unlock();
                        }
                    }
                } finally {
                    from.lock.unlock();                            // got only one lock? give it back
                }
            }
            if (System.nanoTime() > deadline) return false;        // overall time budget used up
            backOffs.incrementAndGet();
            TimeUnit.MICROSECONDS.sleep(ThreadLocalRandom.current().nextInt(1, 100));   // random back-off
        }
    }

    public static void main(String[] args) throws Exception {
        Account a = new Account("A", 1_000_000), b = new Account("B", 1_000_000);
        Thread t1 = new Thread(() -> move(a, b));
        Thread t2 = new Thread(() -> move(b, a));                  // opposite lock order
        long start = System.nanoTime();
        t1.start(); t2.start();
        t1.join(); t2.join();
        long ms = TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - start);
        System.out.println("A = " + a.balance + ", B = " + b.balance + ", total = " + (a.balance + b.balance));
        System.out.println("finished in " + ms + " ms, back-offs = " + backOffs.get());
    }

    static void move(Account from, Account to) {
        try {
            for (int i = 0; i < 100_000; i++) {
                if (!transfer(from, to, 1, 1000)) System.out.println("transfer failed (timeout or low balance)");
            }
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    }
}
```

Sample output (M3 Pro; time aur back-offs har run mein alag, chaar runs mein 16–18 ms aur 207–256 back-offs):

```text
A = 1000000, B = 1000000, total = 2000000
finished in 16 ms, back-offs = 219
```

2 lakh transfers, koi deadlock nahi, total intact. Teen design points:

- **Kabhi lock pakad ke wait mat karo.** Doosra `tryLock()` fail hua toh `finally` pehla lock bhi chhod deta hai.
- **Random back-off.** Dono threads ek hi rhythm mein chhodein aur pakdein toh dono baar-baar fail ho sakte hain: koi blocked nahi, par kaam bhi nahi ho raha. Ye **livelock** hai. Random delay rhythm todta hai.
- **Overall deadline**, taaki retry loop hamesha na chale aur caller ko jawab mile.

Kab kaunsa: agar locks ka order fix kar sakte ho (account id se sort), toh ordering simple aur sasta hai, pehle wahi socho. `tryLock` tab, jab order pata hi na ho (locks runtime pe input se tay hote hain, ya koi callback lock leta hai), ya jab caller ko fail-fast jawab dena ho: `tryLock(200, TimeUnit.MILLISECONDS)` na mile toh fallback ([chapter 2](#/topic/mt-02) ka preview).

::: warn
Untimed `tryLock()` fairness ignore karta hai: fair lock pe bhi free lock turant le leta hai, chahe queue mein threads khade hon (Javadoc ise "barging" kehta hai). Fair lock pe fairness respect karni ho toh `tryLock(0, TimeUnit.SECONDS)` likho; ye interrupt bhi check karta hai.
:::

### `lockInterruptibly()`: wait ke beech cancel

```java
import java.util.concurrent.locks.*;

public class InterruptibleDemo {
    public static void main(String[] args) throws Exception {
        ReentrantLock lock = new ReentrantLock();

        Thread stubborn = new Thread(() -> {
            lock.lock();                                         // keeps waiting even if interrupted
            try {
                System.out.println("stubborn: got the lock, interrupt flag = "
                        + Thread.currentThread().isInterrupted());
            } finally {
                lock.unlock();
            }
        }, "stubborn");

        Thread polite = new Thread(() -> {
            try {
                lock.lockInterruptibly();                        // an interrupt ends the wait
                try {
                    System.out.println("polite: got the lock");
                } finally {
                    lock.unlock();
                }
            } catch (InterruptedException e) {
                System.out.println("polite: interrupted while waiting, giving up");
            }
        }, "polite");

        lock.lock();                                             // main holds the lock for the whole demo
        try {
            stubborn.start();
            polite.start();
            Thread.sleep(200);                                   // both are now queued for the lock
            stubborn.interrupt();
            polite.interrupt();
            Thread.sleep(200);
            System.out.println("stubborn -> " + stubborn.getState() + ", polite -> " + polite.getState());
        } finally {
            lock.unlock();
        }
        stubborn.join();
        polite.join();
    }
}
```

Output (teeno runs mein same):

```text
polite: interrupted while waiting, giving up
stubborn -> WAITING, polite -> TERMINATED
stubborn: got the lock, interrupt flag = true
```

`stubborn` interrupt ke baad bhi WAITING mein khada raha, lock mila tab andar gaya, aur andar uska flag `true` tha: `lock()` interrupt ko yaad rakhta hai, bas uske liye wait nahi todta. `polite` turant `InterruptedException` ke saath bahar nikal gaya. Ise tab use karo jab wait lamba ho sakta hai aur task cancel-able hona chahiye: executor ka `shutdownNow()` aur `future.cancel(true)` interrupt hi bhejte hain ([chapter 6](#/topic/mt-06)). `InterruptedException` pakdo toh flag restore karo ya aage propagate karo ([chapter 1](#/topic/mt-01)).

### Fairness: fair vs non-fair

**Non-fair (default)**: lock free hote hi jo thread pehle CAS jeet le, use mil jaata hai, chahe queue mein koi pehle se khada ho. Ise **barging** kehte hain. **Fair** (`new ReentrantLock(true)`): lock free ho par queue mein koi wait kar raha ho, toh naya thread line mein lagta hai; sabse purane waiter ko pehle milta hai. JDK 25 ke source mein farak chhota sa hai: `FairSync` CAS se pehle check karta hai ki queue mein koi hai ya nahi, `NonfairSync` seedha CAS karta hai.

Keemat dekho: 4 threads, 1 second, sab lagatar lock le rahe hain:

```java
import java.util.*;
import java.util.concurrent.locks.*;

public class FairnessDemo {
    static volatile boolean stop;

    static void run(boolean fair) throws Exception {
        ReentrantLock lock = new ReentrantLock(fair);
        long[] perThread = new long[4];                          // guarded by lock
        long[] repeats = {0};                                    // same thread got the lock twice in a row
        int[] lastOwner = {-1};
        stop = false;

        Thread[] workers = new Thread[4];
        for (int i = 0; i < 4; i++) {
            int id = i;
            workers[i] = new Thread(() -> {
                while (!stop) {
                    lock.lock();
                    try {
                        perThread[id]++;
                        if (lastOwner[0] == id) repeats[0]++;
                        lastOwner[0] = id;
                    } finally {
                        lock.unlock();
                    }
                }
            });
            workers[i].start();
        }
        Thread.sleep(1000);
        stop = true;
        for (Thread w : workers) w.join();

        long total = Arrays.stream(perThread).sum();
        System.out.printf("%-9s total = %,d  per thread = %s  back-to-back = %.1f%%%n",
                fair ? "fair" : "non-fair", total, Arrays.toString(perThread), 100.0 * repeats[0] / total);
    }

    public static void main(String[] args) throws Exception {
        run(false);
        run(true);
    }
}
```

Sample output (M3 Pro; teen runs mein non-fair 12.6–14.2 crore, fair 2.9–3.2 lakh):

```text
non-fair  total = 135,489,212  per thread = [34083923, 34124055, 36258260, 31022974]  back-to-back = 99.7%
fair      total = 304,515  per thread = [76136, 76180, 76097, 76102]  back-to-back = 0.0%
```

Fair lock ne lagbhag 450 guna kam kaam kiya. Wajah: non-fair mein unlock karne wala thread CPU pe already chal raha hai, aur 99.7% baar wahi turant dobara lock le leta hai. Fair mein har unlock pe lock queue ke agle thread ko jaata hai, jo parked hai: use jagane (unpark, phir OS scheduling) mein microseconds lagte hain, aur us beech lock khaali pada rehta hai. Ye extreme micro-benchmark hai (critical section khaali hai); real kaam ke saath farak kam hoga, par direction yahi rehti hai. Javadoc bhi kehta hai ki fair locks "often much slower" hote hain, badle mein wait time ka variance kam hota hai aur starvation nahi hoti.

Kab fair: kam hi. Jab p99 latency ka variance throughput se zyada matter kare, ya starvation sach mein dikh rahi ho. `ArrayBlockingQueue(capacity, true)` jaisi kuch JDK classes bhi fairness option deti hain. Aur yaad rakho: fair lock thread scheduling ko fair nahi banata; OS kisi thread ko CPU hi na de toh woh lock bhi nahi le paayega. `synchronized` koi fairness option ya guarantee nahi deta.

### Diagnostics: lock ka haal

```java
import java.util.*;
import java.util.concurrent.locks.*;

public class LockDiagnostics {
    public static void main(String[] args) throws Exception {
        ReentrantLock lock = new ReentrantLock();
        List<Thread> waiters = new ArrayList<>();

        lock.lock();
        lock.lock();                                             // reentrant: hold count 2
        try {
            for (int i = 1; i <= 3; i++) {
                Thread t = new Thread(() -> {
                    lock.lock();
                    lock.unlock();
                }, "waiter-" + i);
                t.start();
                waiters.add(t);
            }
            Thread.sleep(200);                                   // let all three queue up

            System.out.println("isLocked              = " + lock.isLocked());
            System.out.println("isHeldByCurrentThread = " + lock.isHeldByCurrentThread());
            System.out.println("getHoldCount          = " + lock.getHoldCount());
            System.out.println("getQueueLength        = " + lock.getQueueLength());
            System.out.println("hasQueuedThread(w1)   = " + lock.hasQueuedThread(waiters.get(0)));
            System.out.println("isFair                = " + lock.isFair());
            System.out.println("waiter-1 state        = " + waiters.get(0).getState());
        } finally {
            lock.unlock();
            lock.unlock();                                       // two locks -> two unlocks
        }
        for (Thread t : waiters) t.join();
        System.out.println("after release: isLocked = " + lock.isLocked() + ", queue = " + lock.getQueueLength());
    }
}
```

```text
isLocked              = true
isHeldByCurrentThread = true
getHoldCount          = 2
getQueueLength        = 3
hasQueuedThread(w1)   = true
isFair                = false
waiter-1 state        = WAITING
after release: isLocked = false, queue = 0
```

Ye methods **monitoring ke liye** hain, control flow ke liye nahi: `getQueueLength()` khud ko "estimate" kehta hai, kyunki padhte-padhte queue badal sakti hai. `if (lock.getQueueLength() == 0) ...` pe logic mat banao. Sabse kaam ka `isHeldByCurrentThread()` hai: "caller ke paas lock hona chahiye" wale private helper mein `assert lock.isHeldByCurrentThread();` likh do. Waiting thread ki state BLOCKED nahi, **WAITING** hai, kyunki j.u.c locks andar se `LockSupport.park()` use karte hain ([chapter 1](#/topic/mt-01)).

Production mein: `jstack -l <pid>` (ya `jcmd <pid> Thread.print -l`). `-l` ke bina dump mein ye nahi dikhta ki kis thread ke paas kaunsa `ReentrantLock` hai; `-l` ke saath har thread ke neeche aata hai:

```text
   Locked ownable synchronizers:
	- <0x0000007012417938> (a java.util.concurrent.locks.ReentrantLock$NonfairSync)
```

aur jstack ka deadlock detector `ReentrantLock` ke cycles bhi pakadta hai. Do threads, do locks, ulta order (JDK 25 ka asli output, trimmed):

```text
Found one Java-level deadlock:
=============================
"t1":
  waiting for ownable synchronizer 0x00000070124179d0, (a java.util.concurrent.locks.ReentrantLock$NonfairSync),
  which is held by "t2"

"t2":
  waiting for ownable synchronizer 0x00000070124179a0, (a java.util.concurrent.locks.ReentrantLock$NonfairSync),
  which is held by "t1"
```

## `Condition`: ek lock, kai waiting rooms

`synchronized` mein har monitor ka **ek** wait set hota hai, isliye [chapter 2](#/topic/mt-02) ke bounded buffer mein producers aur consumers ek hi kamre mein the, aur `notifyAll()` majboori thi. `Condition` ek lock ke saath jitne chaaho utne waiting rooms deta hai: `lock.newCondition()`.

| `synchronized` | `Lock` + `Condition` |
|---|---|
| `synchronized (lock) { ... }` | `lock.lock(); try { ... } finally { lock.unlock(); }` |
| `lock.wait()` | `cond.await()` |
| `lock.wait(ms)` | `cond.await(time, unit)` / `cond.awaitNanos(nanos)` |
| `lock.notify()` | `cond.signal()` |
| `lock.notifyAll()` | `cond.signalAll()` |
| Ek monitor = ek wait set | Ek lock = kitne bhi conditions |
| `notify` kaunsa thread jagayega: arbitrary | `ReentrantLock` ki conditions FIFO order mein signal karti hain |

Rules `wait`/`notify` jaise hi hain:

1. `await`/`signal` ke waqt **lock pakda hona chahiye**, warna `IllegalMonitorStateException`.
2. `await()` atomically lock chhodta hai aur sota hai; return se pehle lock wapas leta hai aur hold count bhi wahi restore karta hai.
3. **Hamesha loop mein await karo.** `Condition` ka Javadoc bhi spurious wakeup allow karta hai, aur signal ke baad lock milne tak koi aur state badal sakta hai.
4. `awaitUninterruptibly()` bhi hai; baaki `await` variants interrupt pe `InterruptedException` dete hain.

### Bounded buffer: `notFull` aur `notEmpty`

Chapter 2 wala hi setup (capacity 2, do producers, do slow consumers), bas ab do conditions aur `signal()`:

```java
import java.util.*;
import java.util.concurrent.locks.*;

public class ConditionBufferDemo {
    static class BoundedBuffer<T> {
        private final ReentrantLock lock = new ReentrantLock();
        private final Condition notFull = lock.newCondition();    // producers wait here
        private final Condition notEmpty = lock.newCondition();   // consumers wait here
        private final Deque<T> items = new ArrayDeque<>();        // guarded by lock
        private final int capacity;

        BoundedBuffer(int capacity) { this.capacity = capacity; }

        void put(T item) throws InterruptedException {
            lock.lock();
            try {
                while (items.size() == capacity) {                // always a loop, never an if
                    System.out.println(Thread.currentThread().getName() + " waits: buffer full");
                    notFull.await();                              // releases the lock while waiting
                }
                items.addLast(item);
                notEmpty.signal();                                // wake exactly one consumer
            } finally {
                lock.unlock();
            }
        }

        T take() throws InterruptedException {
            lock.lock();
            try {
                while (items.isEmpty()) {
                    System.out.println(Thread.currentThread().getName() + " waits: buffer empty");
                    notEmpty.await();
                }
                T item = items.removeFirst();
                notFull.signal();                                 // wake exactly one producer
                return item;
            } finally {
                lock.unlock();
            }
        }
    }

    public static void main(String[] args) throws Exception {
        BoundedBuffer<Integer> buffer = new BoundedBuffer<>(2);
        List<Integer> consumed = Collections.synchronizedList(new ArrayList<>());

        Thread p1 = new Thread(() -> produce(buffer, 1), "P1");       // puts 1..5
        Thread p2 = new Thread(() -> produce(buffer, 101), "P2");     // puts 101..105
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
                Thread.sleep(20);                                     // slow consumer: lets the buffer fill up
            }
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    }
}
```

Sample output (waits ki ginti aur order har run mein alag, aakhri line hamesha same):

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
consumed 10 items, sum = 530 (expected 530)
```

Chapter 2 se farak:

- **`signal()` safe hai, `signalAll()` ki zaroorat nahi.** `notEmpty` pe sirf consumers sote hain aur `notFull` pe sirf producers, toh signal hamesha sahi kism ke thread ko jaata hai. Ek `put` zyada se zyada ek `take` ko aage badha sakta hai, toh ek ko jagana kaafi hai. Chapter 2 mein `notify()` producer ka signal producer ko de sakta tha, isliye `notifyAll()` aur thundering herd.
- **`while` ab bhi zaroori hai.** Output mein `P2 waits` lagatar kai baar aaya, `signal()` ke bawajood. Signal aur lock wapas milne ke beech doosre producer (`P1`) ne khaali slot le liya; `P2` jaaga, dobara check kiya, buffer phir full tha, wapas so gaya. `if` hota toh capacity toot jaati.

Timed wait ka pattern (yahi `ArrayBlockingQueue.poll(timeout)` jaisa kaam hai): `awaitNanos` bacha hua time return karta hai, toh loop mein wahi pass karo:

```java
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.locks.*;

class TimedBuffer<T> {
    private final ReentrantLock lock = new ReentrantLock();
    private final Condition notEmpty = lock.newCondition();
    private final Deque<T> items = new ArrayDeque<>();             // guarded by lock

    // Waits at most 'timeout' for an item; returns null if nothing arrived in time
    T poll(long timeout, TimeUnit unit) throws InterruptedException {
        long nanos = unit.toNanos(timeout);
        lock.lock();
        try {
            while (items.isEmpty()) {
                if (nanos <= 0L) return null;                       // time is up
                nanos = notEmpty.awaitNanos(nanos);                 // returns the time still left
            }
            return items.removeFirst();
        } finally {
            lock.unlock();
        }
    }

    void offer(T item) {
        lock.lock();
        try {
            items.addLast(item);
            notEmpty.signal();
        } finally {
            lock.unlock();
        }
    }
}
```

Real code mein ye khud mat likho: `ArrayBlockingQueue` andar se exactly yahi hai (ek `ReentrantLock` + `notEmpty` + `notFull`), aur `LinkedBlockingQueue` do alag locks (`putLock`, `takeLock`) use karta hai taaki put aur take ek saath chal sakein ([chapter 9](#/topic/mt-09)). `CyclicBarrier` bhi `ReentrantLock` + ek `Condition` pe bana hai. Coding round ke variants [chapter 14](#/topic/mt-14) mein.

::: interview
"`Condition` `wait`/`notify` se behtar kyun?" Crisp jawab: "Ek lock pe kai conditions ban sakti hain, toh producers aur consumers alag queues mein sote hain aur main `signal()` se sirf sahi kism ka ek thread jagata hoon, `notifyAll` ka thundering herd nahi. Saath mein timed, interruptible aur uninterruptible await milte hain, aur `ReentrantLock` ki conditions FIFO order mein signal karti hain. Rules wahi hain: lock pakad ke await/signal karo, aur await hamesha `while` loop mein."
:::

## `ReadWriteLock` / `ReentrantReadWriteLock`

Bahut saara data aisa hai jo baar-baar padha jaata hai aur kabhi-kabhi badalta hai: config, product catalog, feature flags, routing table. Do readers ek doosre ka kuch nahi bigaadte; problem sirf tab hai jab koi likh raha ho. `ReadWriteLock` do locks ka joda deta hai: **read lock** shared hai, **write lock** exclusive.

| Abhi kiske paas hai → / Naya kaun maang raha ↓ | Koi nahi | Readers | Writer |
|---|---|---|---|
| Reader | ✓ | ✓ (ek saath) | ✗ |
| Writer | ✓ | ✗ (sab readers nikalne tak) | ✗ |

Memory guarantee `Lock` jaisi hi hai, aur `ReadWriteLock` ka Javadoc saaf kehta hai: read lock lene wala thread pichhle write lock release tak ke saare updates dekhega.

```java
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.locks.*;

public class ReadWriteDemo {
    static class PriceCatalog {
        private final Map<String, Integer> prices = new HashMap<>();      // guarded by rw
        private final ReentrantReadWriteLock rw = new ReentrantReadWriteLock();
        private final Lock readLock = rw.readLock();
        private final Lock writeLock = rw.writeLock();

        Integer price(String sku) throws InterruptedException {
            readLock.lock();                                   // many readers can be inside together
            try {
                Thread.sleep(200);                             // pretend this read is expensive (big scan, report)
                return prices.get(sku);
            } finally {
                readLock.unlock();
            }
        }

        void reprice(String sku, int price) {
            writeLock.lock();                                  // waits for all readers to leave, then excludes everyone
            try {
                prices.put(sku, price);
            } finally {
                writeLock.unlock();
            }
        }
    }

    public static void main(String[] args) throws Exception {
        PriceCatalog catalog = new PriceCatalog();
        catalog.reprice("iphone-17", 79_900);

        ExecutorService pool = Executors.newFixedThreadPool(5);
        long start = System.nanoTime();
        List<Future<Integer>> reads = new ArrayList<>();
        for (int i = 0; i < 5; i++) reads.add(pool.submit(() -> catalog.price("iphone-17")));
        for (Future<Integer> f : reads) f.get();
        long ms = TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - start);
        pool.shutdown();

        System.out.println("5 reads of 200 ms each took " + ms + " ms with a read lock");
        System.out.println("price = " + reads.get(0).get());
    }
}
```

Sample output (teen runs: 210–214 ms):

```text
5 reads of 200 ms each took 210 ms with a read lock
price = 79900
```

Paanchon reads ek saath chale. Yahi class ek plain `ReentrantLock` ke saath (read aur write dono ek hi lock) chalayi toh 1043 aur 1051 ms laga: reads ek-ek karke line mein.

**Kab faayda hai, kab nahi.** Javadoc khud kehta hai ki `ReentrantReadWriteLock` tab worth hai jab data bada ho, readers writers se kaafi zyada hon, aur read ka kaam itna ho ki locking ka overhead us ke saamne chhota lage. Read lock lena bhi free nahi: har reader ek shared counter pe CAS karta hai, aur reentrancy ke liye per-thread hold count rakhta hai. Chhote reads (ek `HashMap.get`) pe ye plain lock se zyada tez nahi hota, kabhi slow bhi. Aur map ke liye pehla jawab `ConcurrentHashMap` hai ([chapter 9](#/topic/mt-09)); config jaise snapshot ke liye immutable object + `volatile` reference ([chapter 3](#/topic/mt-03)) aksar simplest hai.

### Read-mostly cache: get-or-load

Classic pattern: read lock mein dekho; miss ho toh read lock **chhodo**, write lock lo, **dobara check karo** (beech mein kisi aur ne load kar diya ho sakta hai), phir load karo:

```java
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;
import java.util.concurrent.locks.*;
import java.util.function.*;

public class ReadMostlyCache<K, V> {
    private final Map<K, V> map = new HashMap<>();                 // guarded by rw
    private final ReentrantReadWriteLock rw = new ReentrantReadWriteLock();

    V getOrLoad(K key, Function<K, V> loader) {
        rw.readLock().lock();
        try {
            V v = map.get(key);
            if (v != null) return v;                                // fast path: shared read lock
        } finally {
            rw.readLock().unlock();                                 // must let go before asking for the write lock
        }

        rw.writeLock().lock();
        try {
            V v = map.get(key);                                     // re-check: another thread may have loaded it
            if (v == null) {
                v = loader.apply(key);
                map.put(key, v);
            }
            return v;
        } finally {
            rw.writeLock().unlock();
        }
    }

    void invalidate(K key) {
        rw.writeLock().lock();
        try {
            map.remove(key);
        } finally {
            rw.writeLock().unlock();
        }
    }

    public static void main(String[] args) throws Exception {
        ReadMostlyCache<String, String> cache = new ReadMostlyCache<>();
        AtomicInteger loads = new AtomicInteger();
        Function<String, String> slowDbLookup = id -> {
            loads.incrementAndGet();
            try { Thread.sleep(100); } catch (InterruptedException e) { Thread.currentThread().interrupt(); }
            return "profile-of-" + id;
        };

        ExecutorService pool = Executors.newFixedThreadPool(8);
        List<Future<String>> results = new ArrayList<>();
        for (int i = 0; i < 8; i++) results.add(pool.submit(() -> cache.getOrLoad("user-42", slowDbLookup)));
        for (Future<String> f : results) f.get();
        pool.shutdown();

        System.out.println("value = " + results.get(0).get() + ", loader ran " + loads.get() + " time(s)");
    }
}
```

```text
value = profile-of-user-42, loader ran 1 time(s)
```

8 threads, loader sirf ek baar (teeno runs mein). Re-check hata do toh jo threads write lock ki line mein the, woh bhi ek-ek karke load karenge. Ek kamzori yaad rakho: loader write lock ke andar chalta hai, toh un 100 ms mein **har key** ke readers ruke rehte hain. Production cache ke liye `ConcurrentHashMap.computeIfAbsent` (sirf us key ka bin lock hota hai) ya Caffeine jaisi library behtar hai.

### Downgrading haan, upgrading nahi

```java
import java.util.concurrent.*;
import java.util.concurrent.locks.*;

public class UpgradeDowngrade {
    public static void main(String[] args) throws Exception {
        ReentrantReadWriteLock rw = new ReentrantReadWriteLock();

        // Downgrade: write -> read is allowed
        rw.writeLock().lock();
        try {
            System.out.println("holding write lock, now taking read lock...");
            rw.readLock().lock();                                   // allowed: the writer may also read
        } finally {
            rw.writeLock().unlock();                                // still holding the read lock
        }
        System.out.println("downgraded: writeLocked = " + rw.isWriteLocked()
                + ", my read holds = " + rw.getReadHoldCount());
        rw.readLock().unlock();

        // Upgrade: read -> write is NOT allowed
        rw.readLock().lock();
        try {
            System.out.println("holding read lock, now asking for write lock...");
            boolean upgraded = rw.writeLock().tryLock(1, TimeUnit.SECONDS);   // lock() here would hang forever
            System.out.println("upgraded within 1s? " + upgraded);
        } finally {
            rw.readLock().unlock();
        }
    }
}
```

```text
holding write lock, now taking read lock...
downgraded: writeLocked = false, my read holds = 1
holding read lock, now asking for write lock...
upgraded within 1s? false
```

- **Downgrade (write → read)**: write lock pakde hue read lock lo, phir write chhodo. Use case: data update kiya aur ab usi consistent state ko padhte rehna hai, par doosre readers ko bhi andar aane dena hai, aur beech mein koi writer na ghuse.
- **Upgrade (read → write)**: write lock ke liye zero readers chahiye, aur tum khud ek reader ho. Toh tum apne hi read lock ke chhootne ka intezaar karte ho: self-deadlock. Socho do readers ek saath upgrade karein: dono doosre ke nikalne ka wait karenge, isliye JDK ise allow hi nahi karta. Javadoc: "If a reader tries to acquire the write lock it will never succeed." Fix: read lock chhodo, write lock lo, **state dobara check karo** (upar wala cache pattern), ya `StampedLock.tryConvertToWriteLock`.

::: warn
Upgrade wala hang dhoondhna mushkil hai: thread `WAITING (parking)` pe `ReentrantReadWriteLock$NonfairSync` dikhata hai, par jstack ka deadlock detector chup rehta hai (cycle hi nahi, thread khud ka wait kar raha hai), aur `-l` ke saath bhi "Locked ownable synchronizers: - None" aata hai, kyunki read holds kisi owner ke naam pe track nahi hote. Maine JDK 25 pe dono check kiye.
:::

### Writer starvation aur fairness

Simple read-write lock (jaisa whiteboard pe `wait`/`notify` se banate hain) ka classic bug: readers lagatar overlap karte rahein toh read count kabhi 0 nahi hota aur writer hamesha wait karta hai. **Writer starvation.**

JDK ka `ReentrantReadWriteLock`:

- **Non-fair (default)**: writers barge kar sakte hain. Naye readers ke liye ek heuristic hai: queue ke head pe writer wait kar raha ho toh naya reader block ho jaata hai. Mere test mein 8 threads lagatar read lock le rahe the (har read ~0.2 ms), phir bhi writer ka wait 1 ms se kam raha. Par Javadoc guarantee nahi deta: continuously contended non-fair lock kisi reader ya writer ko "indefinitely postpone" kar sakta hai.
- **Fair** (`new ReentrantReadWriteLock(true)`): lagbhag arrival order. Writer wait kar raha ho toh naya reader uske peeche lagta hai; writer current readers ke nikalte hi andar. Keemat: throughput.
- Untimed `tryLock()` (read ya write) fairness ignore karta hai, `ReentrantLock` jaisa.

Aur kuch details jo interview mein kaam aati hain:

- **Condition** sirf write lock pe: `rw.writeLock().newCondition()` chalta hai, `rw.readLock().newCondition()` `UnsupportedOperationException` deta hai (dono JDK 25 pe chala ke dekhe).
- **Reentrant**: reader dobara read lock le sakta hai, writer dobara write lock aur read lock bhi; reader write lock nahi.
- Diagnostics: `getReadLockCount()`, `getReadHoldCount()`, `isWriteLocked()`, `getWriteHoldCount()`, `getQueueLength()`.
- Purani books "65535 read/write holds max" likhti hain; JDK 25 ke source mein state 64-bit hai aur dono limits `Integer.MAX_VALUE` hain.

## `StampedLock`

Java 8 ka `StampedLock` read-heavy code ke liye ek aur kadam aage jaata hai. Har acquire ek `long` **stamp** return karta hai, aur release usi stamp se hota hai. Teen modes:

| Mode | Method | Matlab |
|---|---|---|
| Write | `writeLock()` → stamp, `unlockWrite(stamp)` | Exclusive, RRWL ke write lock jaisa |
| Read | `readLock()` → stamp, `unlockRead(stamp)` | Shared, RRWL ke read lock jaisa |
| Optimistic read | `tryOptimisticRead()` → stamp, phir `validate(stamp)` | **Koi lock nahi.** Bas ek version number: write lock pakda ho toh 0 milta hai |

Optimistic read ka idea: lock lene ki jagah data padh lo, phir pucho "jab main padh raha tha, kisi ne write lock liya kya?". `validate(stamp)` `true` de toh tumhari copy consistent hai (aur last write unlock ke saare writes tumhe dikhne ki guarantee hai); `false` de toh copy bekaar, real read lock ke saath dobara padho. Reader koi shared state nahi likhta, toh readers ek doosre ke cache lines nahi khinchte. RRWL mein har reader counter pe CAS karta hai; yahan bas ek volatile read.

### Optimistic read pattern

Paanch steps, order mat todna: (1) stamp lo, (2) fields ko **locals mein copy** karo, (3) `validate`, (4) fail hua toh `readLock()` pe fallback, (5) values ka use sirf ab. Demo mein invariant `x == y` hai; writer lagatar dono badal raha hai, aur ek reader validate karta hai, doosra nahi:

```java
import java.util.concurrent.locks.*;

public class OptimisticReadDemo {
    static class Position {                                    // invariant: x == y, always
        private long x, y;                                     // plain fields, guarded by sl
        private final StampedLock sl = new StampedLock();

        void moveTo(long v) {
            long stamp = sl.writeLock();
            try {
                x = v;                                         // between these two writes x != y
                y = v;
            } finally {
                sl.unlockWrite(stamp);
            }
        }

        // Correct pattern: copy fields to locals, validate, fall back to a real read lock
        long[] snapshot(long[] fallbacks) {
            long stamp = sl.tryOptimisticRead();               // no locking, just a version number
            long cx = x, cy = y;                               // may be torn: do not trust yet
            if (!sl.validate(stamp)) {                         // a writer got in: retry under a read lock
                fallbacks[0]++;
                stamp = sl.readLock();
                try {
                    cx = x;
                    cy = y;
                } finally {
                    sl.unlockRead(stamp);
                }
            }
            return new long[] { cx, cy };
        }

        // Broken pattern: same reads, but the stamp is never validated
        long[] snapshotWithoutValidate() {
            sl.tryOptimisticRead();
            return new long[] { x, y };
        }
    }

    static volatile boolean stop;

    public static void main(String[] args) throws Exception {
        Position p = new Position();
        Thread writer = new Thread(() -> {
            long v = 0;
            while (!stop) p.moveTo(++v);
        });
        writer.start();

        long reads = 0, tornValidated = 0, tornUnvalidated = 0;
        long[] fallbacks = {0};
        long end = System.nanoTime() + 1_000_000_000L;         // read for 1 second
        while (System.nanoTime() < end) {
            long[] a = p.snapshot(fallbacks);
            if (a[0] != a[1]) tornValidated++;
            long[] b = p.snapshotWithoutValidate();
            if (b[0] != b[1]) tornUnvalidated++;
            reads++;
        }
        stop = true;
        writer.join();

        System.out.printf("reads = %,d%n", reads);
        System.out.printf("with validate:    torn = %d, fell back to readLock = %,d%n", tornValidated, fallbacks[0]);
        System.out.printf("without validate: torn = %,d%n", tornUnvalidated);
    }
}
```

Sample output (M3 Pro):

```text
reads = 3,217,811
with validate:    torn = 0, fell back to readLock = 276,660
without validate: torn = 151
```

Nau runs mein validate wale reader ko **ek bhi** torn snapshot nahi mila; bina validate wale ko har run mein mile, 55 se 9,152 tak (`x` naya, `y` purana). Fallbacks bahut zyada hain (ek run mein 63%) kyunki yahan writer bina ruke likh raha hai: optimistic read ke liye ye worst case hai. Optimistic read tab jeetta hai jab writes kam hon aur reads chhote.

Kyun locals mein copy, aur validate se pehle kuch "use" kyun nahi: optimistic section mein padhe gaye fields aapas mein **kitne bhi inconsistent** ho sakte hain (Javadoc ke shabd: "wildly inconsistent"). Agar tumne ek reference padha aur validate se pehle us pe method call kiya, toh `null` ya aadha-update hua object mil sakta hai: `NullPointerException`, ya galat index pe `ArrayIndexOutOfBoundsException`. Isliye optimistic section mein sirf primitive/reference fields locals mein copy karo, koi side effect nahi, koi unknown method call nahi.

### Upgrade: `tryConvertToWriteLock`

RRWL mein upgrade deadlock hai; `StampedLock` ek koshish ka raasta deta hai. `tryConvertToWriteLock(stamp)` tab successful hai jab tum akele reader ho (ya optimistic stamp ho aur lock free ho); warna 0, aur tum khud read chhod ke write lock lete ho:

```java
import java.util.concurrent.locks.*;

class Point {
    private double x, y;                                   // guarded by sl
    private final StampedLock sl = new StampedLock();

    void moveIfAtOrigin(double nx, double ny) {
        long stamp = sl.readLock();
        try {
            while (x == 0.0 && y == 0.0) {
                long ws = sl.tryConvertToWriteLock(stamp);  // works only if we are the sole reader
                if (ws != 0L) {
                    stamp = ws;                             // we now hold the write lock
                    x = nx;
                    y = ny;
                    break;
                }
                sl.unlockRead(stamp);                       // could not upgrade: take the slow path
                stamp = sl.writeLock();                     // loop re-checks the condition under the write lock
            }
        } finally {
            sl.unlock(stamp);                               // releases whichever mode the stamp represents
        }
    }
}
```

### Kya nahi milta

- **Reentrant nahi.** Write lock pakde hue thread ne usi lock pe `readLock()` ya `writeLock()` maanga toh woh hamesha ke liye ruk jaata hai (Trap 7). Javadoc ki salah: locked body ke andar aise unknown methods mat bulao jo dobara lock le sakte hain; stamp ko method mein pass kar sakte ho.
- **Conditions nahi.** `asWriteLock().newCondition()` `UnsupportedOperationException` deta hai. Intezaar ka kaam isse nahi hota.
- **Ownership nahi.** `Semaphore` jaisa: ek thread ka liya lock doosra thread stamp se release kar sakta hai. Galat stamp pe `IllegalMonitorStateException`.
- **Default methods interruptible nahi**: `writeLock()`/`readLock()` interrupt nahi sunte; `writeLockInterruptibly()`, `readLockInterruptibly()` aur timed `tryWriteLock`/`tryReadLock` alag se hain.
- `Lock`/`ReadWriteLock` implement nahi karta; zaroorat ho toh views: `asReadLock()`, `asWriteLock()`, `asReadWriteLock()`.

**Kab worth hai**: chhota, hot, read-heavy data (kuch primitive fields: coordinates, price + timestamp, counters ka snapshot), bahut cores pe bahut readers, writes kam, aur profiler/JMH ne dikhaya ho ki RRWL ka reader CAS bottleneck hai. Javadoc khud kehta hai ki `StampedLock` "internal utilities" ke liye hai, jahan tum data ki internals achhe se jaante ho. Baaki jagah complexity aur bugs ka risk faayde se zyada hai; pehle immutable snapshot + `volatile`/`AtomicReference` socho.

## Kab kya: decision table

Features side by side:

| | `synchronized` | `ReentrantLock` | `ReentrantReadWriteLock` | `StampedLock` |
|---|---|---|---|---|
| Reentrant | ✓ | ✓ | ✓ (read → write upgrade ✗) | ✗ |
| Exception pe auto release | ✓ | ✗ | ✗ | ✗ |
| `tryLock` / timeout | ✗ | ✓ | ✓ | ✓ |
| Interruptible acquire | ✗ | ✓ | ✓ | ✓ (`...Interruptibly`) |
| Waiting rooms | Ek (`wait`/`notify`) | Jitne chaaho | Sirf write lock pe | ✗ |
| Fairness option | ✗ | ✓ | ✓ | ✗ |
| Readers ek saath | ✗ | ✗ | ✓ | ✓ |
| Lock-free optimistic read | ✗ | ✗ | ✗ | ✓ |
| Sirf owner unlock kare | ✓ | ✓ | ✓ | ✗ (stamp wala koi bhi) |

Situation se tool:

| Situation | Tool | Kyun |
|---|---|---|
| Simple mutual exclusion, chhota critical section | `synchronized` | Auto release, kam code, kam bugs |
| Timeout, tryLock, cancel-able wait, fairness, ya lock ek method mein le ke doosre mein chhodna | `ReentrantLock` | Ye features sirf yahan |
| Kai conditions ka intezaar (notFull/notEmpty) | `ReentrantLock` + `Condition` | Alag waiting rooms, `signal()` safe |
| Read-heavy, reads mehenge, writes kam | `ReentrantReadWriteLock` | Readers parallel |
| Chhote hot reads, kuch primitive fields, measured bottleneck | `StampedLock` optimistic read | Readers kuch likhte hi nahi |
| Ek variable: counter, flag, CAS update | Atomics / `LongAdder` ([chapter 5](#/topic/mt-05)) | Lock-free, sasta |
| Snapshot replace (config reload) | Immutable object + `volatile` / `AtomicReference` ([chapter 3](#/topic/mt-03)) | Readers bina lock |
| Map / cache | `ConcurrentHashMap` ([chapter 9](#/topic/mt-09)) | Fine-grained locking already andar |
| Producer-consumer | `BlockingQueue` ([chapter 9](#/topic/mt-09)) | Lock + conditions pehle se likhe hue |
| Kai pods/JVMs ke beech | DB lock (`SELECT ... FOR UPDATE`, `@Version`) ya distributed lock | JVM ka koi lock JVM ke bahar kaam nahi karta |

::: interview
"`synchronized` ya `ReentrantLock`?" Crisp jawab: "Default `synchronized`: auto release, kam code, aur JIT ke lock elision/coarsening jaise optimizations. `ReentrantLock` tab, jab koi aisa feature chahiye jo `synchronized` mein nahi: `tryLock` ya timeout se deadlock avoid karna ya fail-fast, `lockInterruptibly` se cancel-able wait, multiple `Condition`, fairness, ya non-block-structured locking. Uncontended performance mein aaj koi khaas farak nahi, aur Java 24 ke JEP 491 ke baad virtual threads bhi zyada tar cases mein `ReentrantLock` chunne ki wajah nahi rahe. Read-heavy data ke liye `ReentrantReadWriteLock`, aur bahut hot short reads ke liye `StampedLock` ka optimistic read, measure karke."
:::

## Virtual threads aur locks

Java 21 mein virtual threads aaye toh ek dikkat thi: `synchronized` ke andar block hone pe (I/O, `wait()`) virtual thread apne carrier platform thread ko **pin** kar deta tha, toh carrier kisi aur virtual thread ko nahi chala sakta tha. Us waqt ki advice thi: "lambe ya I/O wale `synchronized` blocks ko `ReentrantLock` se badlo." `ReentrantLock` hamesha virtual-thread friendly tha, kyunki uska wait `LockSupport.park()` hai, aur park hone pe virtual thread carrier se utar (unmount) jaata hai.

**JEP 491 (Java 24)** ne `synchronized` ko bhi theek kar diya: ab monitor ke liye wait karte hue, monitor pakde hue block hote hue, aur `Object.wait()` mein virtual thread carrier chhod deta hai. Java 25 LTS pe "virtual threads ki wajah se `synchronized` hatao" wali advice zyada tar cases mein outdated hai; lock ka chunaav features ke hisaab se karo, upar ki table se. Kuch edge cases (jaise native code ke andar block hona) mein pinning ab bhi hoti hai, aur JFR ka `jdk.VirtualThreadPinned` event unhe dikhata hai. Detail [chapter 13](#/topic/mt-13) mein.

## AQS: sab ke neeche ek engine

`ReentrantLock`, `ReentrantReadWriteLock`, `Semaphore`, `CountDownLatch`, aur `ThreadPoolExecutor` ka andar ka `Worker`: sab ek hi engine pe chalte hain, **`AbstractQueuedSynchronizer` (AQS)**. AQS ke paas teen cheezein hain: ek `volatile int state`, use badalne ke liye CAS (`compareAndSetState`), aur wait karne wale threads ki FIFO queue (CLH lock queue ka ek variant) jisme threads `LockSupport.park()` se sote aur `unpark()` se jaagte hain. Subclass sirf ye batata hai ki `state` ka matlab kya hai aur acquire/release kab successful hai: exclusive mode ke liye `tryAcquire`/`tryRelease`, shared mode ke liye `tryAcquireShared`/`tryReleaseShared`. Queueing, parking, timeout aur interrupt, sab AQS sambhalta hai. `ReentrantLock` mein `state` = hold count (saath mein owner thread), `Semaphore` mein = bache permits, `CountDownLatch` mein = bacha count ([chapter 10](#/topic/mt-10)); `ReentrantReadWriteLock` state ko read holds aur write holds mein baantta hai (JDK 25 mein 64-bit `AbstractQueuedLongSynchronizer` pe, 32-32 bits). `Condition` AQS ki nested class `ConditionObject` hai. `StampedLock` AQS use nahi karta, uski apni queue hai. Park sab karte hain (`StampedLock` bhi), isliye thread dump mein ye sab `WAITING (parking)` dikhte hain. Interview mein "custom synchronizer kaise banaoge?" ka jawab: "ek private inner `Sync extends AbstractQueuedSynchronizer` class, jisme `tryAcquire`/`tryRelease` likhunga; queue aur parking AQS dega".

## Interview traps: "kya hoga?"

Pehle khud socho, phir answer padho. Saare snippets JDK 25 pe chalaye; outputs mere runs ke hain.

### Trap 1: unlock bina lock ke

```java
import java.util.concurrent.locks.*;

public class Trap1 {
    public static void main(String[] args) {
        ReentrantLock lock = new ReentrantLock();
        try {
            System.out.println("doing work without locking...");
        } finally {
            lock.unlock();                     // never locked
        }
    }
}
```

**Answer: `IllegalMonitorStateException`.**

```text
doing work without locking...
Exception in thread "main" java.lang.IllegalMonitorStateException
	at java.base/java.util.concurrent.locks.ReentrantLock$Sync.tryRelease(ReentrantLock.java:176)
	at java.base/java.util.concurrent.locks.AbstractQueuedSynchronizer.release(AbstractQueuedSynchronizer.java:1099)
	at java.base/java.util.concurrent.locks.ReentrantLock.unlock(ReentrantLock.java:495)
	at Trap1.main(Trap1.java:9)
```

`ReentrantLock` sirf owner thread ko unlock karne deta hai; jo thread owner nahi (ya kisi doosre thread ne lock liya ho), uska `unlock()` yahi exception deta hai. Dhyan do, message khaali hai, `synchronized` ke `wait()` wale "current thread is not owner" jaisa nahi. Isi wajah se `ReentrantLock` ek thread mein le ke doosre mein chhod nahi sakte; woh kaam `Semaphore` ya `StampedLock` karte hain.

### Trap 2: `lock` try ke andar

```java
import java.util.concurrent.locks.*;

public class Trap2 {
    static final ReentrantLock lock = new ReentrantLock();

    static void update() throws InterruptedException {
        try {
            lock.lockInterruptibly();          // inside try: if this throws, finally still runs
            System.out.println("updating");
        } finally {
            lock.unlock();
        }
    }

    public static void main(String[] args) {
        Thread.currentThread().interrupt();    // e.g. the pool is shutting down
        try {
            update();
        } catch (Exception e) {
            System.out.println("caller sees: " + e);
        }
    }
}
```

**Answer: `caller sees: java.lang.IllegalMonitorStateException`.** `lockInterruptibly()` ne `InterruptedException` phenka, lock mila hi nahi, phir bhi `finally` ne `unlock()` chala diya. Naye exception ne asli `InterruptedException` ko nigal liya: logs mein ek confusing IMSE, aur shutdown ka signal gayab. Fix: `lock`/`lockInterruptibly` try ke **theek pehle**, try ke andar nahi.

### Trap 3: `tryLock` ka result ignore

```java
import java.util.concurrent.locks.*;

public class Trap3 {
    static final ReentrantLock lock = new ReentrantLock();
    static int counter;                                  // guarded by lock

    static void increment() {
        lock.tryLock();                                  // return value ignored
        try {
            counter++;
        } finally {
            lock.unlock();
        }
    }

    public static void main(String[] args) throws Exception {
        Thread holder = new Thread(() -> {
            lock.lock();
            try {
                Thread.sleep(500);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            } finally {
                lock.unlock();
            }
        });
        holder.start();
        Thread.sleep(100);                               // holder owns the lock now

        try {
            increment();
        } catch (RuntimeException e) {
            System.out.println("increment() threw " + e + ", counter = " + counter);
        }
        holder.join();
    }
}
```

**Answer: `increment() threw java.lang.IllegalMonitorStateException, counter = 1`.** Do bug ek saath: `tryLock()` `false` laya, phir bhi `counter++` **bina lock** ke chal gaya (data race), aur `finally` ne us lock ko unlock karne ki koshish ki jo tumhare paas tha hi nahi. Fix: `if (lock.tryLock()) { try { ... } finally { lock.unlock(); } } else { /* fallback */ }`.

### Trap 4: do baar lock, ek baar unlock

```java
import java.util.concurrent.*;
import java.util.concurrent.locks.*;

public class Trap4 {
    static final ReentrantLock lock = new ReentrantLock();

    static void audit() {
        lock.lock();
        try {
            System.out.println("audit: hold count = " + lock.getHoldCount());
        } finally {
            lock.unlock();
        }
    }

    static void settle() {
        lock.lock();
        lock.lock();                                     // "just to be safe" (or a helper that locks again)
        try {
            audit();
        } finally {
            lock.unlock();                               // only one unlock
        }
    }

    public static void main(String[] args) throws Exception {
        Thread worker = new Thread(Trap4::settle, "worker");
        worker.start();
        worker.join();

        boolean got = lock.tryLock(1, TimeUnit.SECONDS);
        System.out.println("worker finished; main got the lock within 1s? " + got
                + " (lock still locked: " + lock.isLocked() + ")");
    }
}
```

**Answer:**

```text
audit: hold count = 3
worker finished; main got the lock within 1s? false (lock still locked: true)
```

`worker` khatam ho gaya, par uska hold count 1 pe atka hai, toh lock hamesha ke liye uske naam pe hai. Koi exception nahi, koi log nahi; baaki sab threads chupchaap ruk jaate hain. Rule: har `lock()` ka apna try/finally aur apna `unlock()`.

### Trap 5: har line lock mein, phir bhi overbooking

```java
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.locks.*;

public class Trap5 {
    static final ReentrantLock lock = new ReentrantLock();
    static int seatsLeft = 10;                         // guarded by lock (every access is locked!)

    static boolean book() throws InterruptedException {
        int left;
        lock.lock();
        try {
            left = seatsLeft;                          // check...
        } finally {
            lock.unlock();
        }
        if (left > 0) {
            Thread.sleep(5);                           // slow work outside the lock (pricing call, logging...)
            lock.lock();
            try {
                seatsLeft--;                           // ...then act, in a separate critical section
            } finally {
                lock.unlock();
            }
            return true;
        }
        return false;
    }

    public static void main(String[] args) throws Exception {
        ExecutorService pool = Executors.newFixedThreadPool(50);
        CountDownLatch go = new CountDownLatch(1);
        List<Future<Boolean>> results = new ArrayList<>();
        for (int i = 0; i < 50; i++) {
            results.add(pool.submit(() -> { go.await(); return book(); }));
        }
        go.countDown();                                // 50 users click "Book" together
        int booked = 0;
        for (Future<Boolean> f : results) if (f.get()) booked++;
        pool.shutdown();
        System.out.println("bookings confirmed = " + booked + ", seatsLeft = " + seatsLeft);
    }
}
```

**Answer: `bookings confirmed = 50, seatsLeft = -40`** (mere paanchon runs mein). Har access lock ke andar hai, toh data race nahi, par **check aur act alag critical sections mein** hain: beech mein lock chhoota aur 50 threads ne "10 seats bachi hain" dekh liya. `sleep(5)` hata ke chalaya toh paanchon runs sahi (10 aur 0) aaye: window chhoti hui, bug chhup gaya, gaya nahi. Fix: check aur decrement **ek hi** lock section mein; slow kaam lock ke bahar karna hai toh act ke waqt condition dobara check karo.

### Trap 6: lazy load mein read → write upgrade

```java
import java.util.*;
import java.util.concurrent.locks.*;

class ConfigCache {
    private final ReentrantReadWriteLock rw = new ReentrantReadWriteLock();
    private Map<String, String> config;                    // guarded by rw

    String get(String key) {
        rw.readLock().lock();
        try {
            if (config == null) {                          // first call: load lazily
                rw.writeLock().lock();                     // "upgrade"
                try {
                    config = Map.of("timeout", "30");
                } finally {
                    rw.writeLock().unlock();
                }
            }
            return config.get(key);
        } finally {
            rw.readLock().unlock();
        }
    }
}
```

**Answer: pehli hi `get()` call hamesha ke liye atak jaati hai.** Thread khud read lock pakde hai, aur write lock ko zero readers chahiye. Dump mein `WAITING (parking)`, deadlock detector chup. Fix: read lock chhodo, write lock lo, `config == null` dobara check karo (`ReadMostlyCache` pattern); ya `config` ko holder idiom / `volatile` immutable snapshot se load karo ([chapter 3](#/topic/mt-03)).

### Trap 7: `StampedLock` ke andar helper method

```java
import java.util.concurrent.locks.*;

public class Trap7 {
    static final StampedLock sl = new StampedLock();
    static int balance = 100;                                   // guarded by sl

    static int readBalance() {
        long stamp = sl.readLock();                             // waits for the write lock to be released...
        try {
            return balance;
        } finally {
            sl.unlockRead(stamp);
        }
    }

    static void deposit(int amount) {
        long stamp = sl.writeLock();
        try {
            balance += amount;
            System.out.println("deposited, new balance = " + readBalance());   // ...which this same thread holds
        } finally {
            sl.unlockWrite(stamp);
        }
    }

    public static void main(String[] args) throws Exception {
        Thread t = new Thread(() -> deposit(50), "depositor");
        t.setDaemon(true);                                      // it will never finish; don't keep the JVM alive
        t.start();
        t.join(1000);
        System.out.println("depositor after 1s: " + t.getState() + ", isWriteLocked = " + sl.isWriteLocked());
    }
}
```

**Answer: self-deadlock.**

```text
depositor after 1s: WAITING, isWriteLocked = true
```

"deposited" kabhi print nahi hota. `StampedLock` reentrant nahi aur use pata hi nahi ki write lock kis thread ke paas hai (ownership nahi), toh `readBalance()` ka `readLock()` us write lock ka intezaar karta hai jo usi thread ne pakda hai. Dump mein `parking to wait for <...> (a java.util.concurrent.locks.StampedLock)` dikhta hai, par deadlock detector kuch report nahi karta (JDK 25 pe check kiya). `ReentrantReadWriteLock` ke saath yahi code chal jaata (writer read lock le sakta hai). Fix: locked body mein lock lene wale methods mat bulao; `readBalanceLocked()` jaisa private helper banao jo maan ke chale ki caller ke paas lock hai.

### Trap 8: `Condition` pe `wait()`

```java
import java.util.concurrent.locks.*;

public class Trap8 {
    public static void main(String[] args) throws Exception {
        ReentrantLock lock = new ReentrantLock();
        Condition notEmpty = lock.newCondition();
        lock.lock();
        try {
            notEmpty.wait(100);                          // Object.wait(), not Condition.await()
        } catch (IllegalMonitorStateException e) {
            System.out.println("caught: " + e);
        } finally {
            lock.unlock();
        }
    }
}
```

**Answer: `caught: java.lang.IllegalMonitorStateException: current thread is not owner`.** `Condition` bhi ek normal object hai, toh uspe `Object` ka `wait()` bhi available hai, aur IDE autocomplete khushi se de deta hai. Par `wait()` us object ke **monitor** ki maang karta hai (`synchronized (notEmpty)`), jo tumhare paas nahi; `ReentrantLock` pakda hona kaafi nahi. Sahi method `await()` hai; aur `notify()`/`notifyAll()` ki jagah `signal()`/`signalAll()`. Yahi mix-up ulta bhi hota hai: `Condition` ke `await`/`signal` bina `lock()` ke bhi `IllegalMonitorStateException` dete hain.

::: card
@q `ReentrantLock` `synchronized` ke upar kya deta hai?
@a `tryLock()` aur `tryLock(timeout)` (wait na karna ya limited wait, deadlock avoidance aur fail-fast), `lockInterruptibly()` (lock ke wait ke beech interrupt se cancel), ek lock pe kai `Condition` (alag waiting rooms), fairness option, non-block-structured locking (ek method mein lock, doosre mein unlock, hand-over-hand), aur diagnostics (`isLocked`, `getHoldCount`, `getQueueLength`). Keemat: auto release nahi, `finally { unlock(); }` tumhari zimmedari.
:::

::: card
@q `lock()` try ke bahar aur `unlock()` finally mein kyun?
@a `unlock()` finally mein taaki exception ya early return pe bhi lock chhoote; warna lock hamesha ke liye pakda reh jaata hai, thread mar jaaye tab bhi. `lock()` try ke bahar taaki agar acquire khud fail ho (jaise `lockInterruptibly()` ka `InterruptedException`), toh finally us lock ko unlock na kare jo mila hi nahi; warna `IllegalMonitorStateException` asli exception ko chhupa deta hai.
:::

::: card
@q Reentrant lock ka matlab kya hai? Hold count kya hai?
@a Jo thread lock pakde hai woh dobara `lock()` kare toh atakta nahi, bas hold count badhta hai; har `unlock()` count ek ghatata hai aur 0 pe lock free hota hai. Isse locked method doosre locked method ko bula sakta hai. Jitne `lock()`, utne `unlock()`; ek kam hua toh lock leak. `synchronized`, `ReentrantLock`, `ReentrantReadWriteLock` reentrant hain; `StampedLock` nahi.
:::

::: card
@q `lock()`, `lockInterruptibly()`, `tryLock()` aur `tryLock(timeout)` mein farak?
@a `lock()`: milne tak ruko, interrupt ignore (flag baad mein set milta hai). `lockInterruptibly()`: milne tak ruko, interrupt pe `InterruptedException`. `tryLock()`: turant `true`/`false`, wait nahi, aur fair lock pe bhi barge karta hai. `tryLock(time, unit)`: itni der tak koshish, phir `false`, interrupt pe exception, aur fairness respect karta hai.
:::

::: card
@q `tryLock` se deadlock kaise avoid hota hai? Iska risk kya hai?
@a Deadlock ki ek shart hold-and-wait hai. `tryLock` ke saath doosra lock na mile toh pehla bhi chhod do, random back-off ke baad retry karo, aur overall deadline rakho. Thread kabhi lock pakad ke wait nahi karta, toh cycle ban hi nahi sakta. Risk: livelock, jab threads same rhythm mein chhodte-pakadte rahein; random back-off isse todta hai. Order fix ho sake toh lock ordering simpler hai.
:::

::: card
@q Fair aur non-fair lock mein kya farak hai? Default non-fair kyun hai?
@a Non-fair mein lock free hote hi jo pehle CAS jeete use milta hai, chahe queue mein log hon (barging). Fair mein sabse purana waiter pehle. Non-fair default isliye kyunki tez hai: jo thread CPU pe already chal raha hai woh turant lock le leta hai, jabki parked thread ko jagane mein time lagta hai aur lock us beech khaali rehta hai. Mere micro-benchmark mein fair lock ~450 guna slow tha. Fair: kam variance, no starvation, kam throughput.
:::

::: card
@q `Condition` kya hai aur `wait`/`notify` se behtar kyun?
@a `lock.newCondition()` se bana waiting room: `await()` = `wait()`, `signal()` = `notify()`, `signalAll()` = `notifyAll()`. Ek lock pe kai conditions (notFull, notEmpty), toh producers aur consumers alag sote hain aur `signal()` sahi kism ke ek thread ko jagata hai. Timed (`awaitNanos`), interruptible aur uninterruptible variants, aur `ReentrantLock` ki conditions FIFO signal karti hain. Lock pakad ke hi await/signal, aur await hamesha loop mein.
:::

::: card
@q `Condition.await()` ko `while` loop mein kyun rakhte hain, jab signal sahi condition pe hi hota hai?
@a Teen wajah: (1) spurious wakeup `Condition` ke contract mein allowed hai; (2) signal aur lock wapas milne ke beech koi aur thread state badal sakta hai, jaise doosra producer khaali slot le le; (3) `signalAll` sab ko jagata hai par aage sirf kuch hi badh sakte hain. `while` jaagne ke baad condition dobara check karta hai. Bounded buffer demo mein `signal()` ke baad bhi producer ko buffer full mila.
:::

::: card
@q `ReadWriteLock` kya hai aur kab faayda deta hai?
@a Do locks ka joda: read lock shared (kai readers ek saath), write lock exclusive (koi reader ya writer nahi). Faayda tab, jab reads writes se bahut zyada hon aur har read itna mehenga ho ki locking overhead chhota lage (bada data structure, scan). Chhote reads pe read lock ka CAS overhead plain lock jitna ya zyada pad sakta hai. Map ke liye `ConcurrentHashMap`, snapshot ke liye immutable + volatile aksar behtar.
:::

::: card
@q Lock downgrading aur upgrading kya hai? Kaunsa allowed hai?
@a Downgrade (write → read) allowed: write lock pakde hue read lock lo, phir write chhodo; ab tum aur doosre readers padh sakte ho, writer nahi ghus sakta. Upgrade (read → write) `ReentrantReadWriteLock` mein allowed nahi: write lock ko zero readers chahiye aur tum khud reader ho, toh `writeLock().lock()` hamesha ke liye atakta hai; do readers ek saath upgrade karein toh dono ek doosre ka wait karenge. Fix: read chhodo, write lo, state dobara check karo.
:::

::: card
@q Writer starvation kya hai? `ReentrantReadWriteLock` ise kaise handle karta hai?
@a Readers lagatar overlap karein toh read count kabhi 0 nahi hota aur writer kabhi andar nahi jaata. JDK ka non-fair mode heuristic lagata hai: queue ke head pe writer wait kar raha ho toh naya reader block hota hai, par ye guarantee nahi. Fair mode mein waiting writer ke baad aane wale readers uske peeche lagte hain, toh writer current readers ke nikalte hi andar; keemat throughput.
:::

::: card
@q `StampedLock` ke teen modes kya hain? Optimistic read kaise kaam karta hai?
@a Write (`writeLock`/`unlockWrite`), read (`readLock`/`unlockRead`), aur optimistic read (`tryOptimisticRead`/`validate`). Optimistic read lock leta hi nahi, sirf version stamp leta hai. Pattern: stamp lo, fields locals mein copy karo, `validate(stamp)`; `true` toh copy consistent hai, `false` toh `readLock()` le ke dobara padho. Validate se pehle copied values ka use mat karo, kyunki woh inconsistent ho sakti hain.
:::

::: card
@q `StampedLock` ki limitations kya hain?
@a Reentrant nahi (write lock pakde hue usi lock ka `readLock()` = self-deadlock), Conditions nahi (`newCondition` `UnsupportedOperationException`), ownership nahi (koi bhi thread stamp se unlock kar sakta hai), default `readLock`/`writeLock` interruptible nahi, `Lock` interface implement nahi karta (views se milta hai). Optimistic sections mein sirf fields copy karo, method calls ya side effects nahi.
:::

::: card
@q `StampedLock` kab use karna chahiye?
@a Jab data chhota aur hot ho (kuch primitive fields), reads bahut zyada aur bahut chhote hon, writes kam hon, kai cores pe contention ho, aur measurement ne dikhaya ho ki RRWL ka reader CAS bottleneck hai. Optimistic read mein reader shared state nahi likhta, isliye scale karta hai. Writes zyada hon toh optimistic reads baar-baar fail ho ke fallback karte hain. Baaki cases mein `synchronized`, RRWL, ya immutable snapshot + `volatile` simpler hai.
:::

::: card
@q AQS (AbstractQueuedSynchronizer) kya hai?
@a `java.util.concurrent` ke zyada tar synchronizers ka engine: ek `volatile int state`, CAS se update, aur waiting threads ki FIFO (CLH-variant) queue jisme threads `LockSupport.park/unpark` se sote-jaagte hain. Subclass `tryAcquire`/`tryRelease` (exclusive) ya `tryAcquireShared`/`tryReleaseShared` (shared) likhta hai. `ReentrantLock` (state = hold count), `Semaphore` (permits), `CountDownLatch` (count), `ReentrantReadWriteLock`, TPE ka Worker isi pe bane hain; `StampedLock` nahi.
:::

::: card
@q Virtual threads ke saath `synchronized` ya `ReentrantLock`?
@a Java 21–23 mein `synchronized` ke andar block hone pe virtual thread carrier ko pin karta tha, isliye `ReentrantLock` ki salah thi (uska wait `park()` hai, jo virtual thread ko unmount kar deta hai). JEP 491 (Java 24) ke baad `synchronized` bhi zyada tar cases mein pin nahi karta. Java 25 pe chunaav features ke hisaab se karo; native code jaise edge cases mein pinning ab bhi hai, JFR `jdk.VirtualThreadPinned` se dekho.
:::

::: card
@q `ReentrantLock` pe atka thread dump mein kaisa dikhta hai, aur lock ka owner kaise pata karoge?
@a State `WAITING (parking)`, BLOCKED nahi, saath mein `parking to wait for <addr> (a ...ReentrantLock$NonfairSync)`. Owner dekhne ke liye `jstack -l` ya `jcmd <pid> Thread.print -l`: owner thread ke neeche "Locked ownable synchronizers" mein wahi address. jstack `ReentrantLock` ke deadlock cycles bhi report karta hai. Read locks aur `StampedLock` owner ke naam pe track nahi hote, toh unke hang detector nahi pakadta.
:::

::: card
@q Locks ke saath `IllegalMonitorStateException` kab aata hai?
@a `ReentrantLock.unlock()` jab current thread owner nahi (kabhi lock nahi liya, `tryLock` fail hua par unlock kiya, lock try ke andar fail hua, ya doosre thread ka lock); `Condition.await/signal` bina lock pakde; `Condition` object pe galti se `Object.wait()/notify()` (us object ka monitor nahi pakda); `StampedLock.unlockWrite/unlockRead` galat stamp ke saath.
:::

::: quiz
@q Thread T ne `ReentrantLock` pe do baar `lock()` kiya aur sirf ek baar `unlock()`, phir T khatam ho gaya. Doosra thread `lock.lock()` call karta hai. Kya hoga?
@options
- Lock mil jaayega, kyunki thread khatam hone pe JVM lock release kar deta hai
- Hamesha ke liye wait karega, kyunki hold count 1 pe atka hai aur lock abhi bhi T ke naam pe hai
- `IllegalMonitorStateException`
- Lock mil jaayega, kyunki reentrant lock sirf ek unlock maangta hai
@answer 2
@explain Lock tabhi free hota hai jab hold count 0 ho. Monitor ke ulat, thread ke marne pe `ReentrantLock` release nahi hota. Doosra thread WAITING (parking) mein hamesha ke liye rahega.
:::

::: quiz
@q Lock ke liye wait karte hue thread ko `interrupt()` kiya gaya. Kaunsa call `InterruptedException` ke saath wait chhod deta hai?
@options
- `lock()`
- `synchronized` block ka entry
- `lockInterruptibly()`
- Teeno
@answer 3
@explain `lock()` aur `synchronized` entry interrupt ke bawajood wait karte rehte hain (`lock()` ke case mein lock milne ke baad flag set milta hai). Sirf `lockInterruptibly()` aur timed `tryLock(time, unit)` interrupt pe exception dete hain.
:::

::: quiz
@q Thread `rw.readLock().lock()` ke baad, read lock chhode bina, `rw.writeLock().lock()` call karta hai (`ReentrantReadWriteLock`, koi aur thread nahi). Kya hoga?
@options
- Read lock apne aap write lock mein upgrade ho jaayega
- `IllegalMonitorStateException`
- Thread hamesha ke liye atak jaayega
- `UnsupportedOperationException`
@answer 3
@explain Write lock ko zero readers chahiye, aur thread khud reader hai. Read → write upgrade allowed nahi; `lock()` kabhi return nahi karta, aur jstack ka deadlock detector bhi ise report nahi karta. Ulta (write → read downgrade) allowed hai.
:::

::: quiz
@q Fair `ReentrantLock` (`new ReentrantLock(true)`). Lock abhi free hai par queue mein 3 threads wait kar rahe hain. Naya thread `tryLock()` (bina timeout) call karta hai. Kya hoga?
@options
- `false`, kyunki fair lock queue ka respect karta hai
- `true`: untimed `tryLock()` fairness ignore karke free lock turant le leta hai
- Queue ke end mein lag ke wait karega
- `IllegalStateException`
@answer 2
@explain Javadoc: untimed `tryLock()` fair lock pe bhi barge karta hai. Fairness respect karni ho toh `tryLock(0, TimeUnit.SECONDS)` use karo.
:::

::: quiz
@q Bounded buffer mein `notFull` aur `notEmpty` do alag `Condition` hain. Producer `put` ke baad `notEmpty.signal()` (signalAll nahi) karta hai. Ye safe kyun hai?
@options
- Kyunki `signal()` hamesha saare threads ko jagata hai
- Kyunki `notEmpty` pe sirf consumers wait karte hain aur ek `put` zyada se zyada ek `take` ko aage badha sakta hai
- Kyunki `Condition` mein spurious wakeup nahi hote
- Safe nahi hai, `signalAll()` hi chahiye
@answer 2
@explain Alag conditions ki wajah se signal galat kism ke thread (producer) tak nahi jaata, aur ek item ek hi consumer ke kaam ka hai. Spurious wakeup ab bhi allowed hain, isliye `await` loop mein rehta hai.
:::

::: quiz
@q `StampedLock` ka sahi optimistic read pattern kaunsa hai?
@options
- `tryOptimisticRead()`, fields padh ke turant use karo, phir `validate()`
- `tryOptimisticRead()`, fields locals mein copy, `validate()`; fail ho toh `readLock()` se dobara padho, phir locals use karo
- `readLock()`, `validate()`, `unlockRead()`
- `tryOptimisticRead()`, kaam karo, `unlockRead(stamp)`
@answer 2
@explain Optimistic section mein padhe fields inconsistent ho sakte hain, toh unhe validate se pehle use nahi karte. Optimistic stamp koi lock nahi hai, isliye `unlockRead` nahi hota.
:::

::: quiz
@q Thread ne `StampedLock` ka `writeLock()` liya hai, aur usi critical section se ek helper method `sl.readLock()` call karta hai. Kya hoga?
@options
- Read lock mil jaayega, writer hamesha padh sakta hai
- `IllegalMonitorStateException`
- Thread hamesha ke liye wait karega: `StampedLock` reentrant nahi hai
- Helper ko optimistic stamp mil jaayega
@answer 3
@explain `StampedLock` ko owner pata hi nahi, toh `readLock()` us write lock ke release ka wait karta hai jo usi thread ke paas hai: self-deadlock. `ReentrantReadWriteLock` mein writer read lock le sakta hai.
:::

::: quiz
@q Kya galat hai?
```java nocheck
lock.tryLock();
try {
    balance += amount;
} finally {
    lock.unlock();
}
```
@options
- Kuch nahi, `tryLock()` lock le leta hai
- `tryLock()` `false` laaye toh update bina lock ke chalega, aur `unlock()` `IllegalMonitorStateException` dega
- `tryLock()` hamesha `InterruptedException` deta hai
- `unlock()` finally mein nahi hona chahiye
@answer 2
@explain `tryLock()` ka boolean check karna zaroori hai: `if (lock.tryLock()) { try { ... } finally { lock.unlock(); } } else { fallback }`.
:::

::: quiz
@q Inme se kaun `AbstractQueuedSynchronizer` pe **nahi** bana?
@options
- `ReentrantLock`
- `Semaphore`
- `CountDownLatch`
- `StampedLock`
@answer 4
@explain `ReentrantLock`, `Semaphore`, `CountDownLatch`, `ReentrantReadWriteLock` (64-bit variant `AbstractQueuedLongSynchronizer`) aur `ThreadPoolExecutor` ka Worker AQS pe hain. `StampedLock` ki apni alag implementation aur queue hai.
:::
