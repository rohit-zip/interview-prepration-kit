# Concurrency coding classics

Pichhle chapters mein tumne tools seekhe: `synchronized`, `wait`/`notify`, `volatile`, locks, atomics, executors, `BlockingQueue`, synchronizers, deadlock ki theory. Ye chapter un tools ko **coding round** mein lagane ka hai. Uber, Atlassian, Flipkart, PhonePe jaisi companies ke machine-coding ya concurrency rounds mein yahi paanch classics baar-baar aate hain: producer-consumer, odd/even printer, bounded blocking queue, dining philosophers aur thread-safe singleton. Har classic ek mini interview round ki tarah: problem → pehla (naive) attempt aur uska bug → sahi solution(s) → follow-up sawaal. End mein ek bonus (per-key counter aur rate limiter), LeetCode ke 6 concurrency problems, ek checklist aur 7 traps.

Saare examples JDK 25 pe chala ke dekhe gaye hain. Jo demos atakte hain (deadlock, lost wakeup), woh daemon threads aur timeouts ke saath likhe hain, taaki program khud khatam ho.

## Round kaise chalta hai

Interviewer aksar ek line ka problem deta hai ("do threads, ek odd ek even, 1 se 10 order mein print karo") aur phir dekhta hai ki tum:

1. **Invariant bolte ho**: "buffer mein hamesha `0 <= count <= capacity`", "number `n` sirf woh thread print kare jiski baari hai". Invariant clear ho toh primitive chunna aasaan hai.
2. **Sahi primitive chunte ho**: intezaar ke liye `wait`/`Condition`/`BlockingQueue`/`Semaphore`. `Thread.sleep` ya busy loop nahi.
3. **Edge cases sambhalte ho**: interruption, shutdown, timeout, spurious wakeup, aakhri number ke baad exit.
4. **Test karte ho**: ek baar chal gaya matlab correct nahi. Kai iterations, start gate, timeouts.

Concurrency bug aksar hazaar runs mein ek baar dikhta hai, isliye yahan **reasoning bolna** code jitna hi zaroori hai: "ye `while` isliye hai kyunki...".

## Classic 1: Producer–consumer

### Problem

Kuch threads (producers) kaam bana rahe hain: orders, log lines, events. Kuch threads (consumers) unhe process karte hain. Beech mein ek **bounded** buffer. Buffer full ho toh producer ruke, khaali ho toh consumer ruke, aur koi item na khoye, na do baar process ho. Ye pattern har jagah hai: `ThreadPoolExecutor` ki work queue, async loggers, request-processing pipelines.

### Naive attempt: lock pakad ke so jaana

Pehli koshish aksar ye hoti hai: methods `synchronized`, aur full/empty pe thoda `sleep` karke dobara check:

```java
import java.util.*;

public class SleepInsideLock {
    static class NaiveBuffer {
        private final Deque<Integer> items = new ArrayDeque<>();
        private final int capacity = 2;

        synchronized void put(int x) throws InterruptedException {
            while (items.size() == capacity) {
                Thread.sleep(10);                    // BUG: sleeps while still holding the monitor
            }
            items.addLast(x);
        }

        synchronized int take() throws InterruptedException {
            while (items.isEmpty()) {
                Thread.sleep(10);                    // same bug on the consumer side
            }
            return items.removeFirst();
        }
    }

    public static void main(String[] args) throws Exception {
        NaiveBuffer buffer = new NaiveBuffer();
        Thread producer = new Thread(() -> {
            try {
                for (int i = 1; i <= 5; i++) buffer.put(i);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }
        }, "producer");
        Thread consumer = new Thread(() -> {
            try {
                Thread.sleep(100);                   // arrive late: the buffer is already full
                for (int i = 1; i <= 5; i++) System.out.println("took " + buffer.take());
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }
        }, "consumer");
        producer.setDaemon(true);                    // stuck daemons cannot keep the JVM alive
        consumer.setDaemon(true);
        producer.start();
        consumer.start();

        producer.join(1000);
        consumer.join(1000);
        System.out.println("after 1s: producer=" + producer.getState() + ", consumer=" + consumer.getState());
    }
}
```

Output (mere teeno runs mein same):

```text
after 1s: producer=TIMED_WAITING, consumer=BLOCKED
```

Producer ne 1 aur 2 daale, buffer full ho gaya, aur ab woh `synchronized` method ke **andar** so raha hai. `Thread.sleep` lock nahi chhodta ([chapter 1](#/topic/mt-01)), toh consumer `take()` ke darwaze pe BLOCKED khada hai. Producer har 10 ms jaag ke dekhta hai "abhi bhi full", kyunki jo buffer khaali kar sakta hai woh andar aa hi nahi sakta. JVM ka deadlock detector ise nahi pakdega: lock ek hi hai, koi cycle nahi.

Doosri naive koshish: lock hi hata do aur `while (list.isEmpty()) {}` pe spin karo. Ab teen bug ek saath: `ArrayList` pe data race, plain field ki visibility (JIT read ko loop ke bahar hoist kar sakta hai, [chapter 3](#/topic/mt-03)), aur ek core 100% busy. Rule yaad rakho: **intezaar ka matlab hai lock chhod ke sona, aur state badalne pe jagaya jaana.** Java mein iske teen tareeke hain.

### Way 1: `wait` / `notifyAll`

[Chapter 2](#/topic/mt-02) ka `BoundedBuffer` exactly yahi hai; poora code aur run wahan hai. Checklist:

- State (`items`) private, ek hi lock se guarded.
- `while (full) lock.wait();`, kabhi `if` nahi.
- Pehle state badlo, phir `notifyAll()`. Producers aur consumers ek hi monitor pe wait kar rahe hain, toh `notify()` galat kism ka thread jaga sakta hai.
- `InterruptedException` upar phenko, ya flag restore karke bahar niklo.

Kami: har `notifyAll` saare waiters ko jagata hai; jinka kaam nahi bana woh wapas so jaate hain.

### Way 2: `ReentrantLock` + do `Condition`

Ek lock, do alag wait sets: producers `notFull` pe wait karte hain, consumers `notEmpty` pe. Item daalne ke baad `notEmpty.signal()` sirf **ek consumer** ko jagata hai, slot khaali karne ke baad `notFull.signal()` sirf ek producer ko. Har `Condition` pe ek hi kism ke waiters hain, toh galat thread jagne ka sawaal hi nahi. Poora code neeche Classic 3 mein hai, kyunki interview mein "producer-consumer from scratch" aur "bounded blocking queue implement karo" asal mein ek hi sawaal hai. `ReentrantLock` aur `Condition` ki API [chapter 4](#/topic/mt-04) mein hai.

::: warn
Do `Condition` ka fayda tabhi hai jab sach mein **do** hon. Ek hi `Condition` pe producers aur consumers dono ko wait karwa ke `signal()` kiya, toh chapter 2 wala `notify()` hang wapas aa jaata hai (Trap 1).
:::

### Way 3: `BlockingQueue` (production answer)

Real code mein buffer khud mat likho: `ArrayBlockingQueue` ya `LinkedBlockingQueue` lo ([chapter 9](#/topic/mt-09)). `put` full pe block karta hai, `take` empty pe. Interview mein phir asli sawaal **shutdown** ka hota hai: consumers ko kaise pata chalega ki kaam khatam?

```java
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;

public class PoisonPillDemo {
    record Order(int id, int amount) {}

    static final Order POISON = new Order(-1, 0);            // sentinel object meaning "no more work"

    public static void main(String[] args) throws Exception {
        BlockingQueue<Order> queue = new ArrayBlockingQueue<>(10);   // bounded: slow consumers slow down producers
        int producers = 2, consumers = 3, perProducer = 1000;
        AtomicLong total = new AtomicLong();
        ExecutorService pool = Executors.newFixedThreadPool(producers + consumers);

        List<Future<?>> producerDone = new ArrayList<>();
        for (int p = 0; p < producers; p++) {
            int base = p * perProducer;
            producerDone.add(pool.submit(() -> {
                for (int i = 1; i <= perProducer; i++) {
                    queue.put(new Order(base + i, i));           // blocks while the queue is full
                }
                return null;
            }));
        }
        for (int c = 0; c < consumers; c++) {
            pool.submit(() -> {
                while (true) {
                    Order o = queue.take();                      // blocks while the queue is empty
                    if (o == POISON) return null;                // identity check, not equals()
                    total.addAndGet(o.amount());
                }
            });
        }

        for (Future<?> f : producerDone) f.get();                // every real order is in the queue now
        for (int c = 0; c < consumers; c++) queue.put(POISON);   // exactly one pill per consumer
        pool.shutdown();
        System.out.println("terminated: " + pool.awaitTermination(5, TimeUnit.SECONDS));
        System.out.println("total = " + total.get() + " (expected " + producers * perProducer * (perProducer + 1L) / 2 + ")");
    }
}
```

Output (har run mein same):

```text
terminated: true
total = 1001000 (expected 1001000)
```

Do baatein dhyan se:

- **Poison pill** ek special sentinel object hai. Har consumer ko **ek** pill chahiye, aur pills tabhi daalo jab **saare** producers khatam ho chuke hon. Warna kisi producer ka baad wala item pill ke peeche aayega, aur jab tak woh pahunche, consumers ja chuke honge.
- `o == POISON` identity check hai. `equals` record pe values compare karta, toh koi asli `Order(-1, 0)` bhi pill ban jaata.

Doosra tareeka: `executor.shutdownNow()`, jo workers ko interrupt karta hai; `take()` `InterruptedException` phenkta hai aur consumer bahar nikal jaata hai, bashart consumer interrupt ko swallow na kare (Trap 5). Farak: pill queue mein bacha saara kaam process karwa ke rukta hai (graceful), interrupt beech mein rok deta hai.

### Teeno side by side

| | `wait`/`notifyAll` | `Lock` + 2 `Condition` | `BlockingQueue` |
|---|---|---|---|
| Code | Medium | Medium | Sabse kam |
| Kaun jaagta hai | Saare waiters | Sahi kism ka ek thread | Library sambhalti hai |
| Timed wait | `wait(ms)`; bacha time khud gino | `awaitNanos` bacha time lautata hai | `offer`/`poll` with timeout |
| Lock ke liye khada thread interruptible | ✗ | ✓ `lockInterruptibly` | ✓ |
| Kab | "Bina `java.util.concurrent` ke" | "Apni queue likho" | Real code |

::: interview
Producer-consumer pe achha opening: "Production mein main `ArrayBlockingQueue` lunga, bounded taaki slow consumers pe producers ko backpressure mile. Agar aap chahte ho ki main khud likhun, toh ek `ReentrantLock` aur do Conditions, `notFull` aur `notEmpty`, `while` loops ke saath." Phir bina pooche shutdown (poison pill vs interrupt) aur unbounded queue ka OOM risk bolo.
:::

### Follow-ups

- **"Unbounded queue mein kya problem?"** `new LinkedBlockingQueue<>()` ki capacity `Integer.MAX_VALUE` hai. Consumers slow hue toh queue badhti jaayegi aur heap bhar jaayega. `Executors.newFixedThreadPool` andar yahi unbounded queue use karta hai, isliye production mein `ThreadPoolExecutor` khud configure karo ([chapter 6](#/topic/mt-06)).
- **"Batch mein process karna hai?"** Pehle ek `take()` se block karo, phir `queue.drainTo(batch, 99)` se jitne available hain (max 99) ek saath nikaal lo.
- **"Order chahiye?"** Kai consumers ho toh *dequeue* FIFO hai, par *processing* ka order guaranteed nahi. Ek key (user id, order id) ke events order mein chahiye toh key hash karke N single-consumer queues mein baanto: same key hamesha same consumer pe. Kafka partitions bhi isi idea pe hain.
- **"Full pe drop karna chalega?"** `offer(item)` (bina timeout) full pe turant `false` lautata hai: drop karo aur metric badhao. `put` block karta hai, `add` exception phenkta hai (Trap 6).

## Classic 2: Odd/even printer, aur N threads round-robin

### Problem

Do threads: ek odd numbers print kare, ek even, aur output 1, 2, 3, ..., N order mein aaye. Isme parallelism ka koi fayda nahi (kaam hi sequential hai). Interviewer sirf dekh raha hai ki tum threads ke beech **baari (turn) ka handoff** sahi kar paate ho ya nahi.

### Naive attempts

- **`Thread.sleep` se timing**: odd thread 0 ms pe, even 50 ms pe, dono 100 ms ke interval pe. Laptop pe chal jaayega; GC pause ya loaded CI machine pe order toot jaayega. Timing coordination nahi hai.
- **Bina state ke `wait`/`notify`**: "print karo, `notify()`, phir `wait()`". Agar doosra thread abhi `wait()` tak pahuncha hi nahi, toh `notify()` kho jaata hai aur dono hamesha ke liye wait karte hain. Ye [chapter 2](#/topic/mt-02) ka Trap 5 (lost notification) hai. Fix: signal ke saath **state** rakho.
- **`volatile int turn` pe busy spin**: `while (turn != me) {}`. Correct hai (volatile se visibility mil gayi), par jitni der intezaar, utni der ek core 100% jalta hai. Interview mein bolo: "kaam karega, par busy waiting hai; main blocking primitive lunga."

### Fix A: shared turn + `wait`/`notifyAll`

Chapter 2 ka `OddEvenPrinter` yahi hai: shared `next`, aur har thread `while (next <= max && (next % 2 == 1) != odd) lock.wait();` pe wait karta hai. Exit condition `next <= max` wait loop ke andar hai, taaki aakhri number ke baad doosra thread bhi nikal jaaye. `next` ek state hai, toh signal kabhi "khota" nahi: late aane wala thread `while` check se hi samajh jaata hai ki baari kiski hai.

### Fix B: Semaphores, baton passing

Semaphore ko ek **baton** samjho. `oddTurn` mein 1 permit (odd pehle), `evenTurn` mein 0. Har thread apna semaphore acquire karta hai, print karta hai, aur **doosre** ka release:

```java
import java.util.concurrent.*;

public class OddEvenSemaphore {
    public static void main(String[] args) throws Exception {
        int max = 10;
        Semaphore oddTurn = new Semaphore(1);            // odd prints first
        Semaphore evenTurn = new Semaphore(0);

        Thread odd = new Thread(() -> {
            try {
                for (int i = 1; i <= max; i += 2) {
                    oddTurn.acquire();                   // wait for the baton
                    System.out.println("odd:  " + i);
                    evenTurn.release();                  // pass the baton to even
                }
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }
        });
        Thread even = new Thread(() -> {
            try {
                for (int i = 2; i <= max; i += 2) {
                    evenTurn.acquire();
                    System.out.println("even: " + i);
                    oddTurn.release();
                }
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }
        });
        even.start();                                    // start order does not matter
        odd.start();
        odd.join();
        even.join();
    }
}
```

Output (har run mein same, even pehle start hone ke bawajood):

```text
odd:  1
even: 2
odd:  3
even: 4
odd:  5
even: 6
odd:  7
even: 8
odd:  9
even: 10
```

Ye kaam kyun karta hai? Semaphore ke permits ek **count** hain, signal nahi. Odd ne `evenTurn.release()` kar diya aur even abhi `acquire` tak pahuncha hi nahi, toh permit pada rehta hai; even aate hi use le lega. Lost wakeup ka sawaal hi nahi. Doosra, semaphore ki koi **ownership** nahi: Javadoc saaf kehta hai ki release karne wale thread ne acquire kiya ho, ye zaroori nahi. Isiliye ek thread acquire aur doosra release kar sakta hai. `ReentrantLock` ke saath ye nahi chalega: lock sirf owner thread unlock kar sakta hai, warna `IllegalMonitorStateException` (Trap 2).

### Generalise: N threads round-robin

Follow-up pakka aayega: "Ab 3 threads, T0, T1, T2, baari-baari 1 se 10." Har thread ka apna semaphore, aur baton `(me + 1) % N` ko:

```java
import java.util.*;
import java.util.concurrent.*;

public class RoundRobinPrinter {
    public static void main(String[] args) throws Exception {
        int threads = 3, max = 10;
        Semaphore[] turn = new Semaphore[threads];
        for (int k = 0; k < threads; k++) turn[k] = new Semaphore(k == 0 ? 1 : 0);   // T0 starts

        List<Thread> workers = new ArrayList<>();
        for (int k = 0; k < threads; k++) {
            int me = k;
            workers.add(new Thread(() -> {
                try {
                    for (int n = me + 1; n <= max; n += threads) {   // my numbers: me+1, me+1+N, ...
                        turn[me].acquire();
                        System.out.println("T" + me + ": " + n);
                        turn[(me + 1) % threads].release();         // baton to the next thread
                    }
                } catch (InterruptedException e) {
                    Thread.currentThread().interrupt();
                }
            }, "T" + k));
        }
        Collections.reverse(workers);                    // start them in reverse: order still correct
        for (Thread t : workers) t.start();
        for (Thread t : workers) t.join();
    }
}
```

Output (deterministic):

```text
T0: 1
T1: 2
T2: 3
T0: 4
T1: 5
T2: 6
T0: 7
T1: 8
T2: 9
T0: 10
```

Design ke teen points:

- Har thread apne numbers khud jaanta hai (`me + 1`, `me + 1 + N`, ...), toh termination free mein mil gaya. Agar "shared counter + `while (true)`" likhte, toh exit karte waqt bhi baton aage pass karna padta, warna agla thread hamesha `acquire` pe atka rehta.
- Alternative: ek `ReentrantLock` aur **har thread ki apni `Condition`**; print karke `conditions[(me + 1) % N].signal()` sirf agle thread ko jagata hai. Ek monitor + `notifyAll` bhi correct hai, par har handoff pe N−1 threads bekaar jaagte hain.
- Har handoff ek context switch hai, toh ye program single-thread loop se kaafi slow hai. Koi poochhe "fast kaise karein?" toh seedha jawab: sequential kaam ko threads mein baantne se speed nahi milti.

LeetCode pe isi family ke teen problems practice set mein hain: Print FooBar Alternately (2 threads), Print Zero Even Odd (3 threads, `zero` decide karta hai agla kaun), Fizz Buzz Multithreaded (4 threads, har number ka ek owner).

## Classic 3: Bounded blocking queue, from scratch

### Problem

"`ArrayBlockingQueue` jaisi ek `BoundedBlockingQueue<E>` likho: `put` (full pe block), `take` (empty pe block), `offer(e, timeout)`, `poll(timeout)`, `size()`. `java.util.concurrent` ki koi collection use nahi karni." Producer-consumer ka asli "from scratch" version yahi hai, aur ye sawaal bahut common hai.

### Design decisions

- **Storage**: `Object[]` ring buffer, saath mein `putIndex`, `takeIndex`, `count`. Index end pe pahunche toh 0 pe wrap. Fixed memory, koi node allocation nahi.
- **Locking**: ek `ReentrantLock`, do Conditions: `notFull` (producers ke liye), `notEmpty` (consumers ke liye).
- **Wait loops**: `while (count == items.length) notFull.await();`. `await` lock chhodta hai, jaagne pe dobara leta hai, aur `while` condition phir se check karta hai.
- **Signal**: `enqueue` ke end pe `notEmpty.signal()`, `dequeue` ke end pe `notFull.signal()`. Ek naya item ek hi consumer ke kaam ka hai, toh `signalAll` ki zaroorat nahi. JDK ka `ArrayBlockingQueue` bhi andar exactly yahi karta hai: ek lock, `notEmpty`/`notFull`, aur `signal()`.
- **Interruption**: `lockInterruptibly()`, taaki lock ke liye khada thread bhi cancel ho sake; `await()` waise bhi interrupt pe `InterruptedException` phenkta hai.
- **Timeouts**: `awaitNanos(nanos)` bacha hua time lautata hai. Loop mein wahi aage pass karo, warna har wakeup pe timeout reset ho jaayega.
- **`null` mana**: timeout pe `poll` `null` lautata hai; `null` element allowed hota toh dono mein farak nahi kar paate. `BlockingQueue` interface ka contract bhi `null` reject karta hai.
- **GC**: nikale gaye slot ko `null` karo, warna array purane objects ko zinda rakhega.

### Code aur tests

```java
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;
import java.util.concurrent.locks.*;

public class BoundedQueueDemo {
    static class BoundedBlockingQueue<E> {
        private final Object[] items;                            // ring buffer
        private int putIndex, takeIndex, count;                  // all guarded by lock
        private final ReentrantLock lock = new ReentrantLock();
        private final Condition notFull = lock.newCondition();   // producers wait here
        private final Condition notEmpty = lock.newCondition();  // consumers wait here

        BoundedBlockingQueue(int capacity) {
            if (capacity <= 0) throw new IllegalArgumentException("capacity must be > 0");
            items = new Object[capacity];
        }

        void put(E e) throws InterruptedException {
            Objects.requireNonNull(e);                           // null would mean "no element" in poll()
            lock.lockInterruptibly();                            // a blocked put() can be cancelled
            try {
                while (count == items.length) notFull.await();   // while, never if
                enqueue(e);
            } finally {
                lock.unlock();
            }
        }

        E take() throws InterruptedException {
            lock.lockInterruptibly();
            try {
                while (count == 0) notEmpty.await();
                return dequeue();
            } finally {
                lock.unlock();
            }
        }

        boolean offer(E e, long timeout, TimeUnit unit) throws InterruptedException {
            Objects.requireNonNull(e);
            long nanos = unit.toNanos(timeout);
            lock.lockInterruptibly();
            try {
                while (count == items.length) {
                    if (nanos <= 0) return false;                // timed out and still full
                    nanos = notFull.awaitNanos(nanos);           // returns the time that is left
                }
                enqueue(e);
                return true;
            } finally {
                lock.unlock();
            }
        }

        E poll(long timeout, TimeUnit unit) throws InterruptedException {
            long nanos = unit.toNanos(timeout);
            lock.lockInterruptibly();
            try {
                while (count == 0) {
                    if (nanos <= 0) return null;
                    nanos = notEmpty.awaitNanos(nanos);
                }
                return dequeue();
            } finally {
                lock.unlock();
            }
        }

        int size() {
            lock.lock();                                         // even a read needs the lock (visibility)
            try {
                return count;
            } finally {
                lock.unlock();
            }
        }

        private void enqueue(E e) {                              // caller holds the lock
            items[putIndex] = e;
            putIndex = (putIndex + 1) % items.length;            // wrap around
            count++;
            notEmpty.signal();                                   // one new item -> one consumer may proceed
        }

        @SuppressWarnings("unchecked")
        private E dequeue() {                                    // caller holds the lock
            E e = (E) items[takeIndex];
            items[takeIndex] = null;                             // do not keep garbage reachable
            takeIndex = (takeIndex + 1) % items.length;
            count--;
            notFull.signal();                                    // one free slot -> one producer may proceed
            return e;
        }
    }

    public static void main(String[] args) throws Exception {
        // Test 1: FIFO order + offer() times out on a full queue
        BoundedBlockingQueue<String> q = new BoundedBlockingQueue<>(3);
        for (String s : List.of("a", "b", "c")) q.put(s);
        long t0 = System.nanoTime();
        boolean added = q.offer("d", 100, TimeUnit.MILLISECONDS);
        long waitedMs = (System.nanoTime() - t0) / 1_000_000;
        System.out.println("offer on full queue: " + added + " (waited >= 100 ms: " + (waitedMs >= 100) + ")");
        System.out.println("FIFO: " + q.take() + q.take() + q.take() + ", then poll on empty: " + q.poll(50, TimeUnit.MILLISECONDS));

        // Test 2: a thread blocked in take() responds to interrupt
        Thread blocked = new Thread(() -> {
            try {
                q.take();
            } catch (InterruptedException e) {
                System.out.println("blocked take() got InterruptedException");
            }
        });
        blocked.start();
        Thread.sleep(100);
        blocked.interrupt();
        blocked.join(1000);

        // Test 3: stress. 4 producers x 100_000 items, 4 consumers, capacity 16
        int producers = 4, consumers = 4, perProducer = 100_000;
        BoundedBlockingQueue<Integer> shared = new BoundedBlockingQueue<>(16);
        AtomicLong sum = new AtomicLong();
        AtomicInteger received = new AtomicInteger();
        AtomicBoolean orderOk = new AtomicBoolean(true);
        ExecutorService pool = Executors.newFixedThreadPool(producers + consumers);
        List<Future<?>> producing = new ArrayList<>();
        for (int p = 0; p < producers; p++) {
            int id = p;
            producing.add(pool.submit(() -> {
                for (int i = 0; i < perProducer; i++) shared.put(id * 1_000_000 + i);
                return null;
            }));
        }
        List<Future<?>> consuming = new ArrayList<>();
        for (int c = 0; c < consumers; c++) {
            consuming.add(pool.submit(() -> {
                int[] lastSeen = new int[producers];             // per producer, items must arrive in order
                Arrays.fill(lastSeen, -1);
                while (true) {
                    int v = shared.take();
                    if (v < 0) return null;                      // poison pill
                    int from = v / 1_000_000, seq = v % 1_000_000;
                    if (seq <= lastSeen[from]) orderOk.set(false);
                    lastSeen[from] = seq;
                    sum.addAndGet(seq);
                    received.incrementAndGet();
                }
            }));
        }
        for (Future<?> f : producing) f.get(10, TimeUnit.SECONDS);    // a hang fails fast with TimeoutException
        for (int c = 0; c < consumers; c++) shared.put(-1);
        for (Future<?> f : consuming) f.get(10, TimeUnit.SECONDS);
        pool.shutdown();

        long expectedSum = (long) producers * perProducer * (perProducer - 1) / 2;
        System.out.println("stress: received " + received.get() + ", sum ok: " + (sum.get() == expectedSum)
                + ", per-producer order ok: " + orderOk.get() + ", final size: " + shared.size());
    }
}
```

Output (paanch runs mein same):

```text
offer on full queue: false (waited >= 100 ms: true)
FIFO: abc, then poll on empty: null
blocked take() got InterruptedException
stress: received 400000, sum ok: true, per-producer order ok: true, final size: 0
```

Tests kya pakadte hain:

- **Count + sum**: koi item khoya ya do baar aaya toh pakda jaayega.
- **Per-producer order**: queue FIFO hai, toh kisi bhi consumer ko ek producer ke items badhte order mein hi milne chahiye.
- **`f.get(10, SECONDS)`**: lost wakeup ya deadlock hua toh test atakne ki jagah `TimeoutException` se fail hoga.
- `size()` bhi lock leta hai: bina lock ke `count` padhna data race hai ([chapter 3](#/topic/mt-03)).

Experiment: maine dono `while` ko `if` karke yahi test chalaya. Har run fail hua: `take()` ne `null` lautaya (`NullPointerException: Cannot invoke "java.lang.Integer.intValue()" because the return value of "BoundedQueueDemo$BoundedBlockingQueue.take()" is null`), aur program khud exit bhi nahi hua kyunki pool ke threads atak gaye. Wajah spurious wakeup bhi nahi thi: `signal()` ne consumer A ko jagaya, par A ke lock dobara lene se pehle naya aaya consumer B lock le ke (non-fair lock "barging" allow karta hai) item le gaya. A ne `if` ki wajah se dobara check nahi kiya aur khaali queue se `dequeue` kar diya.

### Follow-ups

- **"`signalAll` kyun nahi?"** Har `enqueue` exactly ek consumer ke liye kaam banata hai; kai items aaye toh kai `signal` honge. Aur agar signal hua thread usi waqt interrupt ho jaaye? JDK ka `await()` signal ke **baad** aaye interrupt pe exception nahi phenkta: normal return karta hai aur interrupt flag set rehta hai. Toh signal bekaar nahi jaata, woh thread item le lega.
- **"Throughput badhao."** `LinkedBlockingQueue` do locks use karta hai, `putLock` aur `takeLock`, aur `count` ek `AtomicInteger` hai, toh ek producer aur ek consumer ek saath chal sakte hain. `ArrayBlockingQueue` ek hi lock se dono side guard karta hai. Two-lock design ka code zyada tricky hai (empty → non-empty pe doosre lock ki condition signal karni padti hai).
- **"Fairness?"** `new ReentrantLock(true)` (ya `new ArrayBlockingQueue<>(cap, true)`): sabse purana waiting thread pehle. Starvation kam, throughput kam.
- **"Sach mein thread-safe hai, kaise pata?"** Upar jaise stress tests, kai baar, alag thread counts aur capacity 1 ke saath (sabse zyada handoffs). Serious kaam ke liye OpenJDK ka **jcstress** tool hai, jo khaas concurrency races dhoondne ke liye bana hai.

## Classic 4: Dining philosophers

### Problem

Gol mez pe 5 philosophers, har do ke beech ek fork: total 5 forks. Khaane ke liye philosopher ko **dono** taraf ke forks chahiye. Design aisa karo ki deadlock na ho, aur ideally koi bhookha na rahe. Asli sawaal: **kai shared resources, aur har thread ko unme se do chahiye**. Do accounts ke beech transfer, do rows ka update: sab isi ke roop hain.

### Naive: pehle left, phir right

```java
import java.lang.management.*;
import java.util.concurrent.locks.*;

public class DiningDeadlock {
    public static void main(String[] args) throws Exception {
        int n = 5;
        ReentrantLock[] forks = new ReentrantLock[n];
        for (int i = 0; i < n; i++) forks[i] = new ReentrantLock();

        for (int p = 0; p < n; p++) {
            ReentrantLock left = forks[p], right = forks[(p + 1) % n];
            Thread t = new Thread(() -> {
                while (true) {
                    left.lock();                             // everyone grabs the left fork first...
                    try {
                        pause(50);                           // ...thinks for a moment (widens the window)...
                        right.lock();                        // ...then waits for the right fork
                        try {
                            pause(1);                        // eat
                        } finally {
                            right.unlock();
                        }
                    } finally {
                        left.unlock();
                    }
                }
            }, "philosopher-" + p);
            t.setDaemon(true);                               // deadlocked daemons cannot keep the JVM alive
            t.start();
        }

        Thread.sleep(500);
        ThreadMXBean mx = ManagementFactory.getThreadMXBean();
        long[] ids = mx.findDeadlockedThreads();             // also sees ReentrantLock, not just synchronized
        System.out.println("deadlocked threads: " + (ids == null ? 0 : ids.length));
        if (ids != null) {
            for (ThreadInfo info : mx.getThreadInfo(ids)) {
                System.out.println(info.getThreadName() + " waits for a fork held by " + info.getLockOwnerName());
            }
        }
    }

    static void pause(long ms) {
        try {
            Thread.sleep(ms);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    }
}
```

Sample output (lines ka order run-to-run badal sakta hai):

```text
deadlocked threads: 5
philosopher-0 waits for a fork held by philosopher-1
philosopher-1 waits for a fork held by philosopher-2
philosopher-2 waits for a fork held by philosopher-3
philosopher-3 waits for a fork held by philosopher-4
philosopher-4 waits for a fork held by philosopher-0
```

Paanchon ne apna left fork uthaya, aur ab har koi right wale padosi ka fork maang raha hai: perfect cycle. `findDeadlockedThreads()` `ReentrantLock` jaise "ownable synchronizers" ke deadlocks bhi pakadta hai; purana `findMonitorDeadlockedThreads()` sirf `synchronized` monitors ke. `pause(50)` ne window bada kiya; uske bina bhi deadlock hoga, bas der se aur kabhi-kabhi.

Deadlock ke chaar zaroori conditions (Coffman), detail [chapter 11](#/topic/mt-11) mein:

| Condition | Dining mein | Kaise todein |
|---|---|---|
| Mutual exclusion | Ek fork ek waqt pe ek ke paas | Fork share nahi ho sakta, ye nahi tootti |
| Hold and wait | Left pakad ke right ka intezaar | `tryLock`: right nahi mila toh left bhi chhodo |
| No preemption | Kisi se fork chheena nahi ja sakta | Khud chhodna (`tryLock` + back-off) |
| Circular wait | 0 → 1 → 2 → 3 → 4 → 0 | Global lock order, ya table pe N−1 log |

Chaar mein se **ek** bhi todo, deadlock impossible.

### Teen fixes

```java
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;
import java.util.concurrent.locks.*;

public class DiningFixes {
    static final int N = 5;

    interface Table {
        void dine(int p, Runnable eat) throws InterruptedException;
    }

    // Fix 1: one global order. Always lock the lower-numbered fork first (philosopher 4 becomes "left-handed").
    static class OrderedTable implements Table {
        final ReentrantLock[] forks = newForks();

        public void dine(int p, Runnable eat) {
            int a = p, b = (p + 1) % N;
            ReentrantLock first = forks[Math.min(a, b)], second = forks[Math.max(a, b)];
            first.lock();
            try {
                second.lock();
                try {
                    eat.run();
                } finally {
                    second.unlock();
                }
            } finally {
                first.unlock();
            }
        }
    }

    // Fix 2: a "waiter" seats at most N - 1 philosophers, so at least one of them gets both forks.
    static class WaiterTable implements Table {
        final ReentrantLock[] forks = newForks();
        final Semaphore seats = new Semaphore(N - 1);

        public void dine(int p, Runnable eat) throws InterruptedException {
            seats.acquire();
            try {
                ReentrantLock left = forks[p], right = forks[(p + 1) % N];
                left.lock();
                try {
                    right.lock();
                    try {
                        eat.run();
                    } finally {
                        right.unlock();
                    }
                } finally {
                    left.unlock();
                }
            } finally {
                seats.release();
            }
        }
    }

    // Fix 3: never wait for the second fork while holding the first. Put it down, back off, retry.
    static class TryLockTable implements Table {
        final ReentrantLock[] forks = newForks();

        public void dine(int p, Runnable eat) throws InterruptedException {
            ReentrantLock left = forks[p], right = forks[(p + 1) % N];
            while (true) {
                if (left.tryLock(10, TimeUnit.MILLISECONDS)) {
                    try {
                        if (right.tryLock(10, TimeUnit.MILLISECONDS)) {
                            try {
                                eat.run();
                                return;
                            } finally {
                                right.unlock();
                            }
                        }
                    } finally {
                        left.unlock();
                    }
                }
                Thread.sleep(ThreadLocalRandom.current().nextInt(1, 5));   // random back-off avoids livelock
            }
        }
    }

    static ReentrantLock[] newForks() {
        ReentrantLock[] forks = new ReentrantLock[N];
        for (int i = 0; i < N; i++) forks[i] = new ReentrantLock();
        return forks;
    }

    static void run(String name, Table table) throws Exception {
        int meals = 2000;
        AtomicIntegerArray inUse = new AtomicIntegerArray(N);           // fork -> 1 while someone eats with it
        AtomicInteger eaten = new AtomicInteger(), clashes = new AtomicInteger();
        List<Thread> threads = new ArrayList<>();
        for (int p = 0; p < N; p++) {
            int me = p, a = p, b = (p + 1) % N;
            Thread t = new Thread(() -> {
                try {
                    for (int m = 0; m < meals; m++) {
                        table.dine(me, () -> {
                            if (!inUse.compareAndSet(a, 0, 1)) clashes.incrementAndGet();   // neighbour has it?
                            if (!inUse.compareAndSet(b, 0, 1)) clashes.incrementAndGet();
                            eaten.incrementAndGet();
                            inUse.set(a, 0);
                            inUse.set(b, 0);
                        });
                    }
                } catch (InterruptedException e) {
                    Thread.currentThread().interrupt();
                }
            });
            t.setDaemon(true);
            threads.add(t);
            t.start();
        }
        for (Thread t : threads) t.join(10_000);
        boolean stuck = threads.stream().anyMatch(Thread::isAlive);
        System.out.printf("%-8s meals=%d clashes=%d stuck=%b%n", name, eaten.get(), clashes.get(), stuck);
    }

    public static void main(String[] args) throws Exception {
        run("ordered", new OrderedTable());
        run("waiter", new WaiterTable());
        run("tryLock", new TryLockTable());
    }
}
```

Output (teen runs mein same):

```text
ordered  meals=10000 clashes=0 stuck=false
waiter   meals=10000 clashes=0 stuck=false
tryLock  meals=10000 clashes=0 stuck=false
```

- **Fix 1, global order**: har philosopher pehle **chhote number** wala fork leta hai. Philosopher 0 se 3 ke liye ye left hi hai; sirf philosopher 4 (forks 4 aur 0) pehle right wala fork 0 leta hai, yaani woh "left-handed" ban gaya. Sab locks ek hi global order mein lete hain, toh cycle ban hi nahi sakti. Sabse simple, koi extra cost nahi: interview mein yahi pehle bolo.
- **Fix 2, waiter (`Semaphore(N − 1)`)**: table pe ek waqt mein sirf 4 baith sakte hain. 4 logon ke beech 5 forks: pigeonhole se kam se kam ek ko dono milenge, woh khaa ke forks chhodega, aur chain aage badhegi. Ek extra semaphore lagta hai, par fork lene ka code naive hi reh jaata hai.
- **Fix 3, `tryLock` + back-off**: doosra fork time pe nahi mila toh pehla bhi wapas rakh do (hold-and-wait toota). Back-off **random** hai: agar sab ek saath chhod ke ek saath retry karein toh koi aage nahi badhta, sab busy dikhte hain par kaam zero (livelock). Cost: retries, aur koi unlucky philosopher baar-baar haar sakta hai (starvation).

`clashes=0` har meal pe check karta hai ki us waqt koi padosi same fork use toh nahi kar raha. Deadlock-free hona kaafi nahi, mutual exclusion bhi bachna chahiye.

### Follow-ups

- **"Starvation?"** Teeno fixes deadlock-free hain, starvation-free ki guarantee nahi. Non-fair `ReentrantLock` barging allow karta hai. Fair lock (`new ReentrantLock(true)`) ya fair semaphore waiting order mein service deta hai, throughput ki keemat pe.
- **"Real life mein kahan?"** Do accounts ke beech transfer. `transfer(a, b)` aur `transfer(b, a)` ek saath chalein aur dono "pehle `from` lock karo" karein, toh yahi deadlock. Fix 1 lagao: kisi unique, immutable key (account id) se order:

```java
import java.util.concurrent.locks.*;

class Account {
    final long id;                                       // unique and immutable: defines the lock order
    final ReentrantLock lock = new ReentrantLock();
    long balance;                                        // guarded by lock

    Account(long id, long balance) {
        this.id = id;
        this.balance = balance;
    }

    static void transfer(Account from, Account to, long amount) {
        if (from == to) throw new IllegalArgumentException("same account");
        Account first = from.id < to.id ? from : to;    // always lock the smaller id first
        Account second = first == from ? to : from;
        first.lock.lock();
        try {
            second.lock.lock();
            try {
                if (from.balance < amount) throw new IllegalStateException("insufficient funds");
                from.balance -= amount;
                to.balance += amount;
            } finally {
                second.lock.unlock();
            }
        } finally {
            first.lock.unlock();
        }
    }
}
```

Database mein bhi yahi rule hai: kai rows lock karni hon toh har transaction unhe ek hi order mein (jaise id ke order mein) lock kare.

## Classic 5: Thread-safe singleton

### Problem

"Ek `ConfigService` banao jiska poore app mein ek hi instance ho, lazily bane, aur multi-threaded app mein bhi ek hi rahe." `volatile` aur double-checked locking ki JMM wali theory [chapter 3](#/topic/mt-03) mein ho chuki hai. Yahan coding round ka angle hai.

### Naive: lazy, bina synchronization

```java
import java.util.*;
import java.util.concurrent.*;

public class LazySingletonRace {
    static class LazyConfig {
        private static LazyConfig instance;                  // BUG: no synchronization at all

        private LazyConfig() {
            try {
                Thread.sleep(50);                            // slow init: reading files, building a pool...
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }
        }

        static LazyConfig getInstance() {
            if (instance == null) {                          // check...
                instance = new LazyConfig();                 // ...then act: many threads get here together
            }
            return instance;
        }
    }

    public static void main(String[] args) throws Exception {
        int threads = 8;
        CountDownLatch startGate = new CountDownLatch(1);    // release every thread at the same moment
        ExecutorService pool = Executors.newFixedThreadPool(threads);
        List<Future<LazyConfig>> results = new ArrayList<>();
        for (int i = 0; i < threads; i++) {
            results.add(pool.submit(() -> {
                startGate.await();
                return LazyConfig.getInstance();
            }));
        }
        startGate.countDown();                               // go!
        Set<LazyConfig> distinct = Collections.newSetFromMap(new IdentityHashMap<>());
        for (Future<LazyConfig> f : results) distinct.add(f.get());
        pool.shutdown();
        System.out.println("distinct instances: " + distinct.size());
    }
}
```

Sample output (mere teen runs: 8, 8, 7):

```text
distinct instances: 8
```

Classic check-then-act: aath threads ne ek saath `instance == null` dekha aur sabne apna object bana liya. Slow constructor ne window bada kiya, par real app mein constructor DB pool ya config file padhta hai, toh window sach mein bada hota hai. Is test ka **start gate** (`CountDownLatch(1)`) yaad rakho: saare threads ko ek hi pal mein chhodne ka standard tareeka, jab race dikhani ho.

### Paanch sahi versions

Pehle do ka code yahan; DCL, holder aur enum ka code aur unki JMM wajah chapter 3 mein hai.

```java
class EagerConfig {
    private static final EagerConfig INSTANCE = new EagerConfig();   // built during class initialization

    private EagerConfig() {}

    static EagerConfig getInstance() { return INSTANCE; }
}

class SyncConfig {
    private static SyncConfig instance;                               // guarded by SyncConfig.class

    private SyncConfig() {}

    static synchronized SyncConfig getInstance() {                    // correct, but every call takes the lock
        if (instance == null) instance = new SyncConfig();
        return instance;
    }
}
```

| Version | Lazy? | Thread-safe kyun | Har call ka cost | Kab |
|---|---|---|---|---|
| Eager (`static final`) | Class ke pehle use pe | JVM ka class init lock | Kuch nahi | Object sasta hai, ya hamesha chahiye |
| `synchronized` `getInstance()` | ✓ | Har call lock | Uncontended lock | Simple, kam calls |
| DCL + `volatile` | ✓ | `volatile` + lock (bina `volatile` toota) | Ek volatile read | Jab specifically pucha jaaye |
| Holder class idiom | ✓ | JVM ka class init lock | Kuch nahi | Lazy chahiye: default answer |
| `enum` | Enum ke pehle use pe | JVM, ek hi constant | Kuch nahi | Serialization/reflection safety chahiye |

Eager bhi technically class ke **pehle active use** pe banta hai, program start pe nahi. Agar class mein `getInstance()` ke alawa koi static method/field use nahi hota, toh woh practically lazy hi hai.

::: interview
"Thread-safe singleton likho" ka best flow: (1) "Laziness zaroori nahi toh eager `static final`." (2) "Lazy chahiye toh holder class idiom: JVM class initialization ek hi baar, lock ke andar karta hai, toh na `synchronized` chahiye na `volatile`." (3) "Serialization ya reflection se bachana ho toh enum." (4) DCL tabhi likho jab pucha jaaye, aur `volatile` zaroor bolo. Aakhri line: "Spring app mein main ise singleton-scoped bean bana ke inject karunga; static singleton testing mushkil karta hai."
:::

### Follow-ups

- **"Singleton tod sakte ho?"** Reflection se private constructor (`setAccessible(true)`) call karke naya instance bana sakte ho; bachav: constructor mein "already created" check, ya enum (enum ka constructor reflection se call nahi hota). Serialization: deserialize naya object banata hai, jab tak `readResolve()` `INSTANCE` na lautaye; enum ye khud sambhalta hai. `clone()`: `Cloneable` implement hi mat karo.
- **"Constructor fail hua toh?"** Holder idiom mein pehli call pe `ExceptionInInitializerError` aata hai aur baad ki har call pe `NoClassDefFoundError`: class init dobara try hi nahi hota (Trap 7). Retry chahiye toh explicit lazy init (lock + null check) likho.
- **"Spring singleton aur ye same hai?"** Nahi. Spring ka singleton scope = ek bean definition ka **ek `ApplicationContext` mein** ek instance; do contexts, do instances. Pattern ki baaki detail [LLD: Singleton & Factory](#/topic/lld-05) mein.

## Bonus: per-key counter aur rate limiter

### Per-key counter

"Har API endpoint ke hits gino, kai threads se." Naive answer `ConcurrentHashMap` le leta hai aur sochta hai kaam ho gaya:

```java
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;

public class PerKeyCounter {
    public static void main(String[] args) throws Exception {
        Map<String, Integer> naive = new ConcurrentHashMap<>();
        Map<String, Integer> merged = new ConcurrentHashMap<>();
        Map<String, LongAdder> adders = new ConcurrentHashMap<>();
        String[] keys = {"/login", "/search", "/checkout"};

        ExecutorService pool = Executors.newFixedThreadPool(8);
        for (int t = 0; t < 8; t++) {
            pool.submit(() -> {
                for (int i = 0; i < 90_000; i++) {
                    String k = keys[i % keys.length];
                    naive.put(k, naive.getOrDefault(k, 0) + 1);                 // BUG: read, then write
                    merged.merge(k, 1, Integer::sum);                            // atomic per key
                    adders.computeIfAbsent(k, x -> new LongAdder()).increment(); // atomic, scales under contention
                }
            });
        }
        pool.shutdown();
        pool.awaitTermination(30, TimeUnit.SECONDS);
        System.out.println("naive : " + new TreeMap<>(naive));
        System.out.println("merge : " + new TreeMap<>(merged));
        System.out.println("adder : " + new TreeMap<>(adders));
    }
}
```

Sample output (naive ki values har run mein alag):

```text
naive : {/checkout=186697, /login=192930, /search=186609}
merge : {/checkout=240000, /login=240000, /search=240000}
adder : {/checkout=240000, /login=240000, /search=240000}
```

`ConcurrentHashMap` ka har **single** call thread-safe hai, par `getOrDefault` + `put` do alag calls hain: beech mein doosra thread wahi purani value padh ke likh deta hai. Fix: ek hi atomic call, `merge(k, 1, Integer::sum)` ya `compute`. Bahut garam counters ke liye `computeIfAbsent(k, x -> new LongAdder()).increment()`: `computeIfAbsent` ek key ke liye ek hi `LongAdder` banata hai, aur `LongAdder` contention pe alag cells mein count karta hai taaki saare threads ek hi CAS pe na ladein ([chapter 5](#/topic/mt-05)).

### Token bucket per user

Rate limiter ka in-memory version: har user ki ek bucket, capacity 10 (burst), refill 5 tokens/second.

```java
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;

public class RateLimiterDemo {
    static class TokenBucket {
        private final long capacity;
        private final double tokensPerNano;
        private double tokens;                               // guarded by this
        private long lastRefill;                             // guarded by this

        TokenBucket(long capacity, long tokensPerSecond) {
            this.capacity = capacity;
            this.tokensPerNano = tokensPerSecond / 1_000_000_000.0;
            this.tokens = capacity;                          // start full: allows an initial burst
            this.lastRefill = System.nanoTime();
        }

        synchronized boolean tryAcquire() {                  // refill + check + take must be one atomic step
            long now = System.nanoTime();
            tokens = Math.min(capacity, tokens + (now - lastRefill) * tokensPerNano);   // lazy refill
            lastRefill = now;
            if (tokens >= 1) {
                tokens -= 1;
                return true;
            }
            return false;
        }
    }

    static class PerUserRateLimiter {
        private final ConcurrentHashMap<String, TokenBucket> buckets = new ConcurrentHashMap<>();

        boolean allow(String userId) {
            // computeIfAbsent: exactly one bucket per user, even if two requests race on the first call
            return buckets.computeIfAbsent(userId, id -> new TokenBucket(10, 5)).tryAcquire();   // burst 10, 5/s
        }
    }

    public static void main(String[] args) throws Exception {
        PerUserRateLimiter limiter = new PerUserRateLimiter();
        AtomicInteger alice = new AtomicInteger(), bob = new AtomicInteger();
        ExecutorService pool = Executors.newFixedThreadPool(4);
        for (int t = 0; t < 4; t++) {
            pool.submit(() -> {
                for (int i = 0; i < 25; i++) {               // 4 threads x 25 = 100 requests per user, in a burst
                    if (limiter.allow("alice")) alice.incrementAndGet();
                    if (limiter.allow("bob")) bob.incrementAndGet();
                }
            });
        }
        pool.shutdown();
        pool.awaitTermination(5, TimeUnit.SECONDS);
        System.out.println("alice allowed " + alice.get() + "/100, bob allowed " + bob.get() + "/100");
    }
}
```

Output (teen runs mein same):

```text
alice allowed 10/100, bob allowed 10/100
```

- `computeIfAbsent` pakka karta hai ki ek user ki do buckets na banein.
- Refill + check + decrement ek compound action hai, isliye `tryAcquire` `synchronized` hai. Lock **per bucket** hai, toh alice aur bob ek doosre ko block nahi karte.
- Refill lazy hai, koi background thread nahi: har call pe pichhli call se beeta time × rate. `System.nanoTime()` lo, `currentTimeMillis()` nahi (wall clock aage-peeche adjust ho sakti hai).
- Follow-ups: idle users ki buckets kabhi hat-ti nahi (memory leak), toh expiry wala cache lo (jaise Caffeine ka `expireAfterAccess`). Kai servers hon toh in-memory bucket kaafi nahi, shared store (jaise Redis) chahiye. Poora design [machine coding: Rate Limiter](#/topic/lld-m12) mein.

## LeetCode concurrency set: kaunsa primitive kahan

Practice set ke 6 problems LeetCode ke judge pe Java mein submit karo. Har ek ka core idea:

| Problem | Coordination | Primitive |
|---|---|---|
| Print in Order (1114) | `second` ko `first` ka, `third` ko `second` ka intezaar | 2 × `CountDownLatch(1)` (ya `Semaphore(0)`) |
| Print FooBar Alternately (1115) | 2 threads, strict alternation | 2 Semaphores, baton |
| Print Zero Even Odd (1116) | Har number se pehle 0, phir odd/even | 3 Semaphores; `zero` chunta hai agla kaun |
| Building H2O (1117) | 3-3 ke group: 2 H + 1 O | Semaphores (2, 1) + `CyclicBarrier(3)` |
| Fizz Buzz Multithreaded (1195) | 4 threads, har number ka ek owner | Shared counter + `while`/`notifyAll` |
| The Dining Philosophers (1226) | 5 locks, deadlock se bachna | Lock ordering (ya `Semaphore(4)`) |

## Checklist: concurrency coding round

1. **Clarify**: kitne threads, kitne producers/consumers, blocking ya non-blocking, timeout chahiye ya nahi, shutdown kaise, `java.util.concurrent` allowed hai ya nahi?
2. **Invariant bolo** aur shared state ki list banao. Har shared field pe comment: `// guarded by lock`.
3. **Primitive chuno**: condition ka intezaar → `Condition`/`wait` (state ke saath) ya `BlockingQueue`; baton/permits → `Semaphore`; "ye N kaam ho jaayein tab chalo" → `CountDownLatch`; "sab milke aage badhein" → `CyclicBarrier`; ek counter → atomics/`LongAdder`; per-key state → `ConcurrentHashMap` ke atomic methods.
4. **Har wait `while` mein**, aur state change ke **baad** signal. Ek monitor pe kai conditions hon toh `notifyAll` ya alag `Condition`.
5. **Kai locks** → ek global order. `tryLock` lo toh return value check karo, aur sirf mila hua lock unlock karo.
6. **Interruption**: `InterruptedException` swallow mat karo. Upar phenko, ya `Thread.currentThread().interrupt()` karke bahar niklo. Lock ke liye `lockInterruptibly`.
7. **Busy waiting aur `sleep` se coordination nahi.** `Thread.sleep` lock nahi chhodta.
8. **Shutdown story**: poison pill (ek per consumer), `shutdownNow` + interrupt, ya volatile flag + interrupt.
9. **Test**: start gate (`CountDownLatch`), hazaaron iterations, invariants (count, sum, order), har `join`/`get` pe timeout, aur daemon threads taaki hang poore test ko na atkaaye. Ek baar pass hona proof nahi.
10. **Trade-offs bolo**: fairness vs throughput, `signal` vs `signalAll`, ek lock vs do locks, bounded vs unbounded.

::: tip
Interview mein code likhte waqt har shared field ke saath `// guarded by lock` aur har wait ke saath condition ka naam ("waits for: not full") likh do. Interviewer ko turant dikhta hai ki tumhara invariant kya hai, aur tumhe khud galti pakadna aasaan hota hai.
:::

## Interview traps: "kya hoga?"

Pehle khud socho, phir answer padho. Racy demos ke outputs mere runs ke samples hain.

### Trap 1: ek hi Condition, `signal()`

```java
import java.util.*;
import java.util.concurrent.locks.*;

public class OneConditionSignal {
    static class OneSlot {
        private final ReentrantLock lock = new ReentrantLock();
        private final Condition changed = lock.newCondition();   // ONE condition for "not full" AND "not empty"
        private Integer slot;                                    // guarded by lock

        void put(int v) throws InterruptedException {
            lock.lock();
            try {
                while (slot != null) changed.await();
                slot = v;
                changed.signal();                                // wakes the longest waiter: maybe a producer
            } finally {
                lock.unlock();
            }
        }

        int take() throws InterruptedException {
            lock.lock();
            try {
                while (slot == null) changed.await();
                int v = slot;
                slot = null;
                changed.signal();                                // maybe wakes a consumer
                return v;
            } finally {
                lock.unlock();
            }
        }
    }

    public static void main(String[] args) throws Exception {
        OneSlot buffer = new OneSlot();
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
            t.setDaemon(true);
            t.start();
        }
        for (Thread t : threads) t.join(2000);
        StringBuilder sb = new StringBuilder();
        for (Thread t : threads) sb.append(t.getName()).append('=').append(t.getState()).append(' ');
        System.out.println(sb.toString().trim());
    }
}
```

**Answer: chaaron threads WAITING, program atak gaya.** Mere chhe mein se chhe runs:

```text
producer-1=WAITING consumer-1=WAITING producer-2=WAITING consumer-2=WAITING
```

`Lock` + `Condition` lene se chapter 2 ka `notify()` bug apne aap theek nahi hota. JDK ka `signal()` sabse purane waiter ko jagata hai, par woh waiter producer hai ya consumer, ye usko nahi pata. Consumer ne consumer ko jagaya, signal "kha" gaya, aur aakhir mein sab so gaye. Fix: do Conditions (`notFull`, `notEmpty`), ya `signalAll()`.

### Trap 2: lock ko baton bana diya

```java
import java.util.concurrent.locks.*;

public class LockAsBaton {
    public static void main(String[] args) throws Exception {
        ReentrantLock baton = new ReentrantLock();
        baton.lock();                                    // main takes the "baton"...
        Thread other = new Thread(() -> {
            try {
                baton.unlock();                          // ...and another thread tries to hand it back
                System.out.println("unlocked from another thread");
            } catch (IllegalMonitorStateException e) {
                System.out.println("other thread: " + e);
            }
        });
        other.start();
        other.join();
        System.out.println("main still holds it: " + baton.isHeldByCurrentThread());
    }
}
```

**Answer:**

```text
other thread: java.lang.IllegalMonitorStateException
main still holds it: true
```

`ReentrantLock` ka owner hota hai; sirf owner unlock kar sakta hai. Odd/even jaise "ek thread acquire, doosra release" design ke liye `Semaphore` lo, jiski koi ownership nahi.

### Trap 3: teen consumers, ek pill

```java
import java.util.concurrent.*;

public class OnePill {
    public static void main(String[] args) throws Exception {
        BlockingQueue<String> queue = new LinkedBlockingQueue<>();
        ExecutorService pool = Executors.newFixedThreadPool(3);
        for (int c = 0; c < 3; c++) {
            pool.submit(() -> {
                while (true) {
                    String job = queue.take();
                    if (job.equals("DONE")) return null;
                }
            });
        }
        for (int i = 0; i < 100; i++) queue.put("job-" + i);
        queue.put("DONE");                               // one pill for three consumers
        pool.shutdown();
        System.out.println("terminated within 1s: " + pool.awaitTermination(1, TimeUnit.SECONDS));
        pool.shutdownNow();                              // interrupts the take() calls so the demo can exit
    }
}
```

**Answer: `terminated within 1s: false`.** Pill ek consumer ne kha li, baaki do `take()` pe hamesha ke liye atke. `shutdown()` chal rahe tasks ko nahi rokta. Bina aakhri `shutdownNow()` line ke ye JVM kabhi exit nahi karta. Fix: har consumer ke liye ek pill, ya consumer pill dekh ke use wapas queue mein daal de, taaki agla consumer bhi use dekhe.

### Trap 4: `tryLock()` ka result ignore

```java
import java.util.concurrent.locks.*;

public class TryLockIgnored {
    static final ReentrantLock lock = new ReentrantLock();

    static void update(String who) {
        lock.tryLock();                                  // result ignored!
        try {
            System.out.println(who + " is inside the critical section");
        } finally {
            lock.unlock();
        }
    }

    public static void main(String[] args) throws Exception {
        lock.lock();                                     // main is holding the lock
        Thread worker = new Thread(() -> {
            try {
                update("worker");
            } catch (IllegalMonitorStateException e) {
                System.out.println("worker: " + e);
            }
        });
        worker.start();
        worker.join();
        lock.unlock();
    }
}
```

**Answer:**

```text
worker is inside the critical section
worker: java.lang.IllegalMonitorStateException
```

Do bug ek saath: worker **bina lock ke** critical section mein ghus gaya (mutual exclusion gayi), aur phir `unlock()` ne exception phenka kyunki lock uska tha hi nahi. Sahi pattern: `if (lock.tryLock()) { try { ... } finally { lock.unlock(); } } else { /* fallback */ }`.

### Trap 5: consumer interrupt kha gaya

```java
import java.util.concurrent.*;

public class SwallowedInterrupt {
    public static void main(String[] args) throws Exception {
        BlockingQueue<Integer> queue = new LinkedBlockingQueue<>();
        ExecutorService pool = Executors.newSingleThreadExecutor(Thread.ofPlatform().daemon().factory());
        pool.submit(() -> {
            while (true) {
                try {
                    System.out.println("job " + queue.take());
                } catch (InterruptedException e) {
                    System.out.println("interrupted, ignoring");   // swallows the cancellation request
                }
            }
        });
        queue.put(1);
        Thread.sleep(100);
        pool.shutdownNow();
        System.out.println("terminated: " + pool.awaitTermination(1, TimeUnit.SECONDS));
    }
}
```

**Answer:**

```text
job 1
interrupted, ignoring
terminated: false
```

`shutdownNow()` ne interrupt bheja, `take()` ne `InterruptedException` phenka, aur catch ne use kha liya; loop phir `take()` pe so gaya. Daemon thread factory na hoti toh JVM kabhi exit na karta. Fix: catch mein `Thread.currentThread().interrupt(); return;`, ya `while (!Thread.currentThread().isInterrupted())` loop.

### Trap 6: full queue pe `offer`, `add`, `put`

```java
import java.util.concurrent.*;

public class FullQueueMethods {
    public static void main(String[] args) throws Exception {
        BlockingQueue<Integer> q = new ArrayBlockingQueue<>(2);
        q.put(1);
        q.put(2);
        System.out.println("offer(3): " + q.offer(3));
        System.out.println("offer(3, 100ms): " + q.offer(3, 100, TimeUnit.MILLISECONDS));
        try {
            q.add(3);
        } catch (IllegalStateException e) {
            System.out.println("add(3): " + e);
        }
        System.out.println("queue: " + q);
    }
}
```

**Answer:**

```text
offer(3): false
offer(3, 100ms): false
add(3): java.lang.IllegalStateException: Queue full
queue: [1, 2]
```

Chaar behaviours yaad rakho: `add` exception, `offer` turant `false`, `offer(timeout)` wait karke `false`, `put` hamesha ke liye block. Consumer side pe same family: `remove` (exception), `poll` (`null`), `poll(timeout)`, `take` (block). Production bug: `offer` ka `false` ignore kiya aur items chupchaap drop hote rahe.

### Trap 7: holder idiom, constructor fail

```java
public class HolderFailure {
    static class Config {
        private final String url;

        private Config() {
            url = System.getProperty("config.url");
            if (url == null) throw new IllegalStateException("config.url missing");
        }

        private static class Holder {
            static final Config INSTANCE = new Config();
        }

        static Config getInstance() { return Holder.INSTANCE; }
    }

    public static void main(String[] args) {
        for (int attempt = 1; attempt <= 2; attempt++) {
            try {
                Config.getInstance();
            } catch (Throwable t) {
                System.out.println("attempt " + attempt + ": " + t);
            }
        }
    }
}
```

**Answer (`-Dconfig.url` ke bina):**

```text
attempt 1: java.lang.ExceptionInInitializerError
attempt 2: java.lang.NoClassDefFoundError: Could not initialize class HolderFailure$Config$Holder
```

Static initializer fail hua toh JVM class ko "erroneous" mark kar deta hai aur dobara initialize karne ki koshish nahi karta. Config baad mein aa bhi jaaye, `getInstance()` hamesha fail hoga, jab tak JVM restart na ho. Production mein ye "pehli request pe error, phir har request pe ajeeb `NoClassDefFoundError`" ki shakal mein dikhta hai. Jahan init fail ho sakta hai aur retry chahiye, wahan holder ki jagah lock ke saath explicit lazy init likho.

::: card
@q Producer-consumer problem kya hai, aur interview mein kaise implement karoge?
@a Producers items banate hain, consumers process karte hain, beech mein bounded buffer: full pe producer ruke, empty pe consumer, koi item na khoye na duplicate ho. Production answer: `ArrayBlockingQueue` (bounded, backpressure milta hai). From scratch: ek `ReentrantLock` + do Conditions (`notFull`, `notEmpty`), `while` loops mein `await`, state change ke baad sahi condition pe `signal`. Saath mein shutdown (poison pill ya interrupt) bhi bolo.
:::

::: card
@q Producer-consumer mein full/empty pe `Thread.sleep` loop galat kyun hai?
@a `sleep` lock nahi chhodta. `synchronized put` ke andar so rahe producer ki wajah se consumer `take` mein ghus hi nahi pata (BLOCKED), toh buffer kabhi khaali nahi hota: app atak jaata hai. Lock ke bahar sleep karo toh bhi polling hai: latency aur CPU dono waste. Sahi tareeka: `wait`/`await` (lock chhod ke sota hai) ya `BlockingQueue`.
:::

::: card
@q `wait`/`notifyAll`, `Lock` + do `Condition`, aur `BlockingQueue`: kab kya?
@a `wait`/`notifyAll`: jab `java.util.concurrent` allowed na ho; ek wait set, toh `notifyAll` se sab jaagte hain. `Lock` + `notFull`/`notEmpty`: jab apni queue likhni ho; sirf sahi kism ka ek thread jaagta hai, `awaitNanos` aur `lockInterruptibly` milte hain. `BlockingQueue`: real code mein hamesha; kam code, tested, timeouts built-in.
:::

::: card
@q Poison pill kya hai, aur iske pitfalls kya hain?
@a Ek special sentinel item jo queue mein daal ke consumers ko "kaam khatam" bataya jaata hai. Pitfalls: har consumer ko ek pill chahiye (warna baaki `take()` pe atke rahenge); pills saare producers ke khatam hone ke baad hi daalo; pill identity (`==`) se pehchano taaki koi real item pill na lage. Alternative: `shutdownNow()` + interrupt, par woh bacha kaam process nahi karta.
:::

::: card
@q Unbounded queue (`new LinkedBlockingQueue<>()`) production mein risky kyun hai?
@a Default capacity `Integer.MAX_VALUE` hai. Consumers slow hue toh queue badhti rehti hai, latency badhti hai, aur aakhir mein heap bhar ke OOM. Bounded queue backpressure deti hai: producers block hote hain ya `offer` `false` lautata hai. `Executors.newFixedThreadPool` bhi andar unbounded queue use karta hai, isliye production mein `ThreadPoolExecutor` khud configure karo.
:::

::: card
@q Odd/even printer mein Semaphore kyun achha hai, aur `ReentrantLock` baton kyun nahi ban sakta?
@a Semaphore ke permits ek count hain: release pehle ho jaaye toh bhi permit pada rehta hai, toh lost wakeup nahi hota. Aur semaphore ki ownership nahi: ek thread acquire, doosra release kar sakta hai, jo baton passing ke liye perfect hai. `ReentrantLock` ka owner hota hai; doosra thread `unlock()` kare toh `IllegalMonitorStateException`.
:::

::: card
@q N threads round-robin mein 1 se M kaise print karoge?
@a Har thread ka ek `Semaphore` (T0 ka 1 permit, baaki 0). Thread `k` apne numbers (`k+1`, `k+1+N`, ...) ke liye: apna acquire, print, `(k+1) % N` wala release. Thread apne numbers khud jaanta hai, toh termination aasaan. Alternatives: ek lock + har thread ki apni `Condition` (targeted signal), ya ek monitor + shared counter + `notifyAll` (correct, par har handoff pe N−1 threads bekaar jaagte hain).
:::

::: card
@q Bounded blocking queue from scratch: key design decisions kya hain?
@a Ring buffer (`Object[]`, `putIndex`, `takeIndex`, `count`); ek `ReentrantLock` + `notFull`/`notEmpty`; har wait `while` mein; enqueue ke baad `notEmpty.signal()`, dequeue ke baad `notFull.signal()`; `lockInterruptibly`; timed versions mein `awaitNanos` ka bacha time loop mein use; `null` element reject (warna `poll` ka `null` ambiguous); nikale slot ko `null` (GC); `size()` bhi lock ke andar.
:::

::: card
@q Bounded queue mein `signal()` kaafi hai, ya `signalAll()` chahiye?
@a Do alag Conditions hon toh `signal()` kaafi hai: ek item ek consumer ke kaam ka, ek slot ek producer ke kaam ka. JDK ka `ArrayBlockingQueue` bhi yahi karta hai. Signal ke baad interrupt aaye toh `await` normal return karta hai (flag set rehta hai), toh signal waste nahi hota. Par agar producers aur consumers **ek hi** Condition pe hon, toh `signal()` galat kism ka thread jaga ke sabko atka sakta hai; wahan `signalAll()` ya do Conditions.
:::

::: card
@q `ArrayBlockingQueue` aur `LinkedBlockingQueue` andar se kaise alag hain?
@a `ArrayBlockingQueue`: fixed array (ring buffer), ek `ReentrantLock` dono `put`/`take` ke liye, `notEmpty`/`notFull` Conditions; optional fairness. `LinkedBlockingQueue`: linked nodes, do locks (`putLock`, `takeLock`) aur `AtomicInteger count`, toh producer aur consumer parallel chal sakte hain; default capacity `Integer.MAX_VALUE` (effectively unbounded), har item pe node allocation.
:::

::: card
@q Dining philosophers mein deadlock kyun hota hai?
@a Har philosopher pehle left fork uthata hai, phir right ka intezaar karta hai. Sab ek saath left utha lein toh har koi padosi ka fork maang raha hai: circular wait. Coffman ki chaaron conditions maujood hain: mutual exclusion, hold and wait, no preemption, circular wait. `ThreadMXBean.findDeadlockedThreads()` ise `ReentrantLock` ke saath bhi pakad leta hai.
:::

::: card
@q Dining philosophers ke teen fixes aur unke trade-offs?
@a (1) Global lock order: hamesha chhota-number fork pehle (ek philosopher "left-handed"); circular wait tootta hai, sabse simple aur sasta. (2) Waiter: `Semaphore(N−1)` se table pe max N−1 log; pigeonhole se ek ko dono forks milenge; extra semaphore. (3) `tryLock` + random back-off: doosra nahi mila toh pehla chhodo; hold-and-wait tootta hai; retries ka cost, livelock (agar back-off random na ho) aur starvation ka risk. Teeno starvation-free ki guarantee nahi dete.
:::

::: card
@q Bank transfer mein deadlock kaise avoid karoge?
@a `transfer(a, b)` aur `transfer(b, a)` ek saath chalein aur dono pehle `from` lock karein toh deadlock. Fix: lock ordering kisi unique, immutable key se, jaise account id: hamesha chhoti id wala account pehle lock karo, chahe woh `from` ho ya `to`. Alternative: `tryLock` with timeout + retry. Database mein bhi rows ek hi order mein lock karo.
:::

::: card
@q Thread-safe singleton ke options kya hain, aur interview mein kaunsa bologe?
@a Eager `static final` (simple, class init pe bane), `synchronized getInstance()` (correct par har call pe lock), DCL + `volatile` (lazy, fast path pe ek volatile read; bina `volatile` toota hua), holder class idiom (lazy, JVM class-init lock se thread-safe, koi sync cost nahi), enum (serialization aur reflection-safe). Default: lazy chahiye toh holder, safety chahiye toh enum; DCL sirf maange jaane pe. Spring app mein singleton bean + DI.
:::

::: card
@q Singleton ko kaise toda ja sakta hai, aur bachav kya hai?
@a Reflection: private constructor `setAccessible(true)` se call; bachav: constructor mein "already created" check, ya enum. Serialization: deserialize naya instance banata hai; bachav: `readResolve()` jo `INSTANCE` lautaye, ya enum. Cloning: `Cloneable` implement mat karo. Multiple classloaders: har loader ka apna singleton. Enum pehle do problems khud sambhal leta hai.
:::

::: card
@q `ConcurrentHashMap` mein per-key counter thread-safe kaise banaoge?
@a `map.put(k, map.getOrDefault(k, 0) + 1)` galat hai: do alag calls, beech mein doosra thread purani value padh ke likh deta hai (lost update). Ek hi atomic call lo: `map.merge(k, 1, Integer::sum)` ya `compute`. Bahut contention ho toh `map.computeIfAbsent(k, x -> new LongAdder()).increment()`: ek key ka ek adder, aur `LongAdder` contention ko alag cells mein baant deta hai.
:::

::: card
@q Concurrent code ko test kaise karte ho?
@a Start gate (`CountDownLatch(1)`) se saare threads ek saath chhodo; hazaaron iterations chalao; invariants check karo (count, sum, per-producer order, mutual exclusion); har `join`/`future.get` pe timeout taaki hang test fail kare, atkaaye nahi; stuck threads daemon rakho. Alag thread counts aur extreme config (capacity 1) try karo. Gehri JMM races ke liye OpenJDK ka jcstress. Yaad rakho: pass hona proof nahi, sirf confidence hai.
:::

::: card
@q Coding problems mein `CountDownLatch`, `CyclicBarrier` aur `Semaphore` kab?
@a `CountDownLatch`: one-shot gate, "X ho jaaye tab Y chale" (Print in Order, start gate). `CyclicBarrier`: N threads ek point pe milein aur saath aage badhein, aur reusable (H2O ka 3-atom group). `Semaphore`: permits/baton, ownership nahi, toh ek thread acquire aur doosra release kar sakta hai (odd/even, FooBar, Zero Even Odd, dining ka waiter).
:::

::: quiz
@q Capacity-2 buffer ke `synchronized put` mein full hone pe `while (full) Thread.sleep(10);` likha hai. Buffer full hai aur ek consumer `synchronized take()` call karta hai. Kya hoga?
@options
- Consumer item le lega, kyunki `sleep` ke dauraan lock free hota hai
- Consumer BLOCKED rahega aur producer hamesha sleep-check karta rahega, kyunki `sleep` lock nahi chhodta
- `IllegalMonitorStateException`
- JVM deadlock detect karke ek thread ko rok dega
@answer 2
@explain `Thread.sleep` koi monitor release nahi karta. Producer lock pakde so raha hai, consumer andar nahi aa sakta, toh buffer kabhi khaali nahi hota. Lock ek hi hai, cycle nahi, isliye deadlock detector bhi nahi pakadta. Fix: `wait`/`await` ya `BlockingQueue`.
:::

::: quiz
@q Do Semaphores se odd/even printer (odd pehle). Initial permits kya hone chahiye?
@options
- `oddTurn = 0`, `evenTurn = 0`
- `oddTurn = 1`, `evenTurn = 1`
- `oddTurn = 1`, `evenTurn = 0`
- `oddTurn = 0`, `evenTurn = 1`
@answer 3
@explain Kisi bhi waqt total ek hi permit (baton) hona chahiye, aur pehle odd ke paas. Dono 0 pe koi start nahi karega (hang); dono 1 pe dono ek saath print kar sakte hain; even ke paas baton ho toh 2 pehle chhapega.
:::

::: quiz
@q 2 producers aur 4 consumers ek `BlockingQueue` share karte hain. Poison pill se graceful shutdown ka sahi tareeka?
@options
- Har producer apne end pe ek pill daale (total 2)
- Dono producers khatam hone ke baad 4 pills daalo, ek per consumer
- Ek pill kaafi hai, consumers aapas mein bata denge
- Pill ki jagah `queue.clear()` karo
@answer 2
@explain Har consumer ek pill khaa ke rukta hai, toh 4 consumers ko 4 pills. Aur pills tabhi daalo jab saare producers khatam hon; warna kisi producer ke baad wale items pills ke peeche aa sakte hain jab consumers ja chuke hon.
:::

::: quiz
@q Apni bounded queue mein `if (count == 0) notEmpty.await();` likha (bina `while`), `ReentrantLock` non-fair hai aur 4 consumers hain. Sabse realistic problem?
@options
- Kuch nahi, `signal()` sirf ek thread jagata hai toh `if` kaafi hai
- Jaaga hua consumer lock dobara lene se pehle koi doosra consumer item le ja sakta hai; phir `if` wala khaali queue se `dequeue` karega
- Compile error: `await()` sirf `while` mein allowed hai
- Sirf spurious wakeup pe problem hogi, jo Java mein hota hi nahi
@answer 2
@explain Signal aur lock re-acquire ke beech gap hai. Non-fair lock pe naya consumer barge karke item le sakta hai. `if` dobara check nahi karta, toh `take()` `null` lauta deta hai aur `count` negative ho jaata hai. Spurious wakeups bhi spec mein allowed hain. Isliye hamesha `while`.
:::

::: quiz
@q Dining philosophers mein "hamesha chhote number wala fork pehle uthao" Coffman ki kaunsi condition todta hai?
@options
- Mutual exclusion
- Hold and wait
- No preemption
- Circular wait
@answer 4
@explain Sab locks ek global order mein lete hain, toh koi thread kabhi chhote number wala lock maangte hue bade number wala pakde nahi baitha hota: cycle ban hi nahi sakti. Philosopher abhi bhi ek fork pakad ke doosre ka intezaar karta hai, toh hold-and-wait waisa hi hai.
:::

::: quiz
@q 5 philosophers, 5 forks. `Semaphore(4)` se table pe max 4 log baithte hain aur sab pehle left, phir right fork lete hain. Deadlock kyun nahi hota?
@options
- Kyunki semaphore forks ko automatically order kar deta hai
- 4 logon ke beech 5 forks hain, toh pigeonhole se kam se kam ek ko dono forks mil jaayenge; woh khaa ke forks chhodega
- Kyunki `Semaphore` fair hota hai
- Deadlock hota hai, bas der se
@answer 2
@explain Circular wait ke liye paanchon ko ek-ek fork pakad ke wait karna padta. 4 log, 5 forks: ek fork bachega, aur jiske bagal mein hai use dono mil jaayenge. Woh khaa ke chhodega aur chain aage badhegi.
:::

::: quiz
@q 8 threads ek `ConcurrentHashMap<String,Integer>` pe `map.put(k, map.getOrDefault(k, 0) + 1)` 1-1 lakh baar chalate hain. Final count?
@options
- Hamesha 8 lakh, kyunki `ConcurrentHashMap` thread-safe hai
- Aksar 8 lakh se kam: `getOrDefault` aur `put` alag calls hain, beech mein updates kho jaate hain
- `ConcurrentModificationException`
- Hamesha 1 lakh
@answer 2
@explain Har single method thread-safe hai, par read-then-write compound action atomic nahi. Fix: `merge(k, 1, Integer::sum)`, `compute`, ya `computeIfAbsent(k, x -> new LongAdder()).increment()`.
:::

::: quiz
@q Building H2O (LeetCode 1117) mein sirf `CyclicBarrier(3)` lagaya (koi semaphore nahi). Kya galat ho sakta hai?
@options
- Kuch nahi, barrier 3-3 ke group bana deta hai
- 3 hydrogen threads hi barrier trip kar sakte hain, toh group `HHH` ban sakta hai
- Barrier sirf 2 threads ke liye kaam karta hai
- Deadlock pakka hai
@answer 2
@explain Barrier sirf ginta hai ki 3 aaye, ye nahi ki kaun aaya. `Semaphore(2)` hydrogen aur `Semaphore(1)` oxygen se pakka hota hai ki barrier pe pahunchne wale 3 mein 2 H aur 1 O hon.
:::

::: quiz
@q Holder idiom ke `static final INSTANCE = new Config();` ka constructor pehli baar exception phenkta hai. Doosri baar `getInstance()` call karne pe kya hoga?
@options
- Constructor dobara chalega, shayad is baar pass ho jaaye
- `null` milega
- `NoClassDefFoundError: Could not initialize class ...$Holder`
- Pehle wala half-built instance milega
@answer 3
@explain Static initialization fail hone pe JVM class ko erroneous mark karta hai. Pehli call pe `ExceptionInInitializerError`, baad ki har call pe `NoClassDefFoundError`, aur dobara init kabhi nahi hota. Retry chahiye toh explicit lazy init likho.
:::

::: practice print-in-order
@hint
Teen threads kisi bhi order mein start ho sakte hain. `second` ko ek "gate" chahiye jo `first` ke baad khule, aur `third` ko ek jo `second` ke baad khule.
@approach
**Idea:** do one-shot gates. `CountDownLatch(1)` ka `await()` tab tak block karta hai jab tak koi `countDown()` na kare, aur khulne ke baad gate hamesha khula rehta hai. Toh late aane wala thread turant nikal jaata hai; lost signal ka sawaal nahi.

1. `first`: print, phir `firstDone.countDown()`.
2. `second`: `firstDone.await()`, print, `secondDone.countDown()`.
3. `third`: `secondDone.await()`, print.

`countDown()` se `await()` ke return tak happens-before edge hai, toh order ke saath visibility bhi mil gayi. `Semaphore(0)` ke `release()`/`acquire()` se bhi bilkul aise hi ho jaata hai. `volatile` flag pe busy loop bhi accept ho jaata hai, par CPU jalata hai.

```java
import java.util.concurrent.*;

class Foo {
    private final CountDownLatch firstDone = new CountDownLatch(1);
    private final CountDownLatch secondDone = new CountDownLatch(1);

    public Foo() {}

    public void first(Runnable printFirst) throws InterruptedException {
        printFirst.run();                     // outputs "first"
        firstDone.countDown();                // opens the gate for second()
    }

    public void second(Runnable printSecond) throws InterruptedException {
        firstDone.await();                    // blocks until first() has printed
        printSecond.run();                    // outputs "second"
        secondDone.countDown();               // opens the gate for third()
    }

    public void third(Runnable printThird) throws InterruptedException {
        secondDone.await();
        printThird.run();                     // outputs "third"
    }
}
```

Har call O(1) kaam karta hai (intezaar ke alawa); space O(1).
:::

::: practice print-foobar-alternately
@hint
Do threads, strict alternation, `foo` pehle. Do semaphores socho jinke beech ek hi permit "baton" ki tarah aage-peeche jaaye.
@approach
**Idea:** baton passing (upar Classic 2 ka odd/even). `fooTurn` 1 permit se shuru (foo pehle), `barTurn` 0 se.

1. `foo` ka loop: `fooTurn.acquire()` → print → `barTurn.release()`.
2. `bar` ka loop: `barTurn.acquire()` → print → `fooTurn.release()`.

Dono semaphores mein milake hamesha ek hi permit hai, toh ek waqt pe ek hi thread print kar sakta hai, aur baari har baar badalti hai. Permit kabhi khota nahi: `release` pehle ho jaaye toh bhi baad wala `acquire` turant le leta hai. Alternative: ek lock + `boolean fooTurn` + `while`/`notifyAll`.

```java
import java.util.concurrent.*;

class FooBar {
    private final int n;
    private final Semaphore fooTurn = new Semaphore(1);   // foo goes first
    private final Semaphore barTurn = new Semaphore(0);

    public FooBar(int n) {
        this.n = n;
    }

    public void foo(Runnable printFoo) throws InterruptedException {
        for (int i = 0; i < n; i++) {
            fooTurn.acquire();                // wait for my turn
            printFoo.run();                   // outputs "foo"
            barTurn.release();                // hand the turn to bar
        }
    }

    public void bar(Runnable printBar) throws InterruptedException {
        for (int i = 0; i < n; i++) {
            barTurn.acquire();
            printBar.run();                   // outputs "bar"
            fooTurn.release();                // hand the turn back to foo
        }
    }
}
```

Time O(n) har thread mein, space O(1).
:::

::: practice print-zero-even-odd
@hint
Sirf `zero` jaanta hai ki agla number odd hai ya even. Teen semaphores lo, aur `zero` har baar sahi thread ko baton de.
@approach
**Idea:** teen batons. `zeroTurn` 1 permit se, `oddTurn` aur `evenTurn` 0 se.

1. `zero`: `i = 1..n` ke liye `zeroTurn.acquire()` → 0 print → `i` odd ho toh `oddTurn.release()`, warna `evenTurn.release()`.
2. `odd`: `i = 1, 3, 5, ...` ke liye `oddTurn.acquire()` → `i` print → `zeroTurn.release()`.
3. `even`: `i = 2, 4, ...` ke liye same, `evenTurn` pe.

Har thread pehle se jaanta hai ki use kitne numbers print karne hain, toh termination ke liye kuch extra nahi chahiye (`n = 1` pe `even` ka loop chalta hi nahi aur woh turant return karta hai).

```java
import java.util.concurrent.*;
import java.util.function.IntConsumer;

class ZeroEvenOdd {
    private final int n;
    private final Semaphore zeroTurn = new Semaphore(1);  // zero always goes first
    private final Semaphore oddTurn = new Semaphore(0);
    private final Semaphore evenTurn = new Semaphore(0);

    public ZeroEvenOdd(int n) {
        this.n = n;
    }

    public void zero(IntConsumer printNumber) throws InterruptedException {
        for (int i = 1; i <= n; i++) {
            zeroTurn.acquire();
            printNumber.accept(0);
            if (i % 2 == 1) oddTurn.release();         // the next number is odd: wake odd()
            else evenTurn.release();                    // otherwise wake even()
        }
    }

    public void even(IntConsumer printNumber) throws InterruptedException {
        for (int i = 2; i <= n; i += 2) {
            evenTurn.acquire();
            printNumber.accept(i);
            zeroTurn.release();                         // back to zero()
        }
    }

    public void odd(IntConsumer printNumber) throws InterruptedException {
        for (int i = 1; i <= n; i += 2) {
            oddTurn.acquire();
            printNumber.accept(i);
            zeroTurn.release();
        }
    }
}
```

Time O(n) total, space O(1).
:::

::: practice building-h2o
@hint
Do cheezein enforce karni hain: ek molecule ke andar max 2 H aur 1 O hon, aur teeno ek saath niklein. Pehli ke liye semaphores, doosri ke liye barrier.
@approach
**Idea:** `Semaphore(2)` hydrogen slots, `Semaphore(1)` oxygen slot, aur `CyclicBarrier(3)`.

1. Har thread pehle apne type ka slot acquire kare. Ab "andar" max 2 H + 1 O hain.
2. `barrier.await()`: teesra atom aate hi barrier trip hota hai aur teeno aage badhte hain.
3. Print karo, phir apna slot release karo.

Agla molecule tabhi trip ho sakta hai jab teen naye slots milein, aur slots tabhi wapas aate hain jab purane atoms print kar chuke hon. Isliye har 3 consecutive outputs mein 2 H + 1 O. Akela barrier kaafi nahi (3 H bhi use trip kar denge); akele slot semaphores bhi nahi (grouping nahi hogi).

```java
import java.util.concurrent.*;

class H2O {
    private final Semaphore hydrogenSlots = new Semaphore(2);     // at most 2 H inside a molecule
    private final Semaphore oxygenSlots = new Semaphore(1);       // at most 1 O inside a molecule
    private final CyclicBarrier molecule = new CyclicBarrier(3);  // the 3 atoms are released together

    public H2O() {}

    public void hydrogen(Runnable releaseHydrogen) throws InterruptedException {
        hydrogenSlots.acquire();
        awaitPartners();
        releaseHydrogen.run();                // outputs "H"
        hydrogenSlots.release();              // only now may the next H join a new molecule
    }

    public void oxygen(Runnable releaseOxygen) throws InterruptedException {
        oxygenSlots.acquire();
        awaitPartners();
        releaseOxygen.run();                  // outputs "O"
        oxygenSlots.release();
    }

    private void awaitPartners() throws InterruptedException {
        try {
            molecule.await();                 // trips when 2 H + 1 O have arrived
        } catch (BrokenBarrierException e) {
            throw new IllegalStateException(e);
        }
    }
}
```

Simpler alternative jo bhi pass hota hai: `h = new Semaphore(2)`, `o = new Semaphore(0)`; hydrogen: `h.acquire(); print; o.release();`, oxygen: `o.acquire(2); print; h.release(2);`. Isme output hamesha `HHO HHO ...` pattern mein aata hai. Har thread O(1) kaam karta hai.
:::

::: practice fizz-buzz-multithreaded
@hint
Har number ka exactly ek "owner" thread hai (fizz, buzz, fizzbuzz ya number). Ek shared counter rakho; har thread tab tak wait kare jab tak counter uska number na ho.
@approach
**Idea:** odd/even printer ka generalisation: shared `current` + "turn predicate". Har thread ka predicate batata hai ki kaunse numbers uske hain (`i % 15 == 0` fizzbuzz ka, `i % 3 == 0 && i % 5 != 0` fizz ka, waghera). Predicates mutually exclusive aur exhaustive hain, toh har number ka exactly ek owner hai.

1. Common `synchronized` loop: `while (current <= n && !mine(current)) wait();`
2. `current > n` → return. Exit condition wait loop mein bhi hai, warna aakhri number ke baad baaki threads hamesha wait karte.
3. Print, `current++`, `notifyAll()` (agla owner kaun hai, ye bina check kiye pata nahi, toh sabko jagao; jinka number nahi woh wapas so jaayenge).

```java
import java.util.function.IntConsumer;
import java.util.function.IntPredicate;

class FizzBuzz {
    private final int n;
    private int current = 1;                  // next number to handle, guarded by 'this'

    public FizzBuzz(int n) {
        this.n = n;
    }

    public void fizz(Runnable printFizz) throws InterruptedException {
        loop(i -> i % 3 == 0 && i % 5 != 0, i -> printFizz.run());
    }

    public void buzz(Runnable printBuzz) throws InterruptedException {
        loop(i -> i % 5 == 0 && i % 3 != 0, i -> printBuzz.run());
    }

    public void fizzbuzz(Runnable printFizzBuzz) throws InterruptedException {
        loop(i -> i % 15 == 0, i -> printFizzBuzz.run());
    }

    public void number(IntConsumer printNumber) throws InterruptedException {
        loop(i -> i % 3 != 0 && i % 5 != 0, printNumber);
    }

    // Every thread owns the numbers its predicate accepts and waits until 'current' is one of them.
    private synchronized void loop(IntPredicate mine, IntConsumer action) throws InterruptedException {
        while (true) {
            while (current <= n && !mine.test(current)) {
                wait();                       // not my number (yet): release the monitor and sleep
            }
            if (current > n) return;          // all numbers handled: exit
            action.accept(current);
            current++;
            notifyAll();                      // the owner of the next number must wake up
        }
    }
}
```

Semaphore version bhi ban sakta hai (number thread controller ban ke sahi semaphore release kare), par turn-predicate wala code chhota aur galti-proof hai. Time O(n) handoffs, space O(1).
:::

::: practice the-dining-philosophers
@hint
5 forks = 5 locks, aur har philosopher do locks leta hai. Agar sab ek hi direction mein lenge toh cycle ban sakti hai. Locks lene ka ek global order fix karo.
@approach
**Idea:** lock ordering (upar Classic 4, Fix 1). Philosopher `p` ke forks `p` aur `(p + 1) % 5` hain. Hamesha **chhota index pehle** lock karo; isse philosopher 4 (forks 4 aur 0) ulte order mein leta hai aur circular wait impossible ho jaata hai.

1. `first = forks[min]`, `second = forks[max]`; dono lock karo (nested `try`/`finally`).
2. Dono locks ke andar judge ke runnables chalao: pick left, pick right, eat, put left, put right.
3. Ulte order mein unlock.

```java
import java.util.concurrent.locks.*;

class DiningPhilosophers {
    private final ReentrantLock[] forks = new ReentrantLock[5];

    public DiningPhilosophers() {
        for (int i = 0; i < 5; i++) forks[i] = new ReentrantLock();
    }

    public void wantsToEat(int philosopher,
                           Runnable pickLeftFork,
                           Runnable pickRightFork,
                           Runnable eat,
                           Runnable putLeftFork,
                           Runnable putRightFork) throws InterruptedException {
        int left = philosopher;
        int right = (philosopher + 1) % 5;
        ReentrantLock first = forks[Math.min(left, right)];    // global order: lower-numbered fork first
        ReentrantLock second = forks[Math.max(left, right)];   // philosopher 4 is the "left-handed" one
        first.lock();
        try {
            second.lock();
            try {
                pickLeftFork.run();
                pickRightFork.run();
                eat.run();
                putLeftFork.run();
                putRightFork.run();
            } finally {
                second.unlock();
            }
        } finally {
            first.unlock();
        }
    }
}
```

Alternatives: `Semaphore(4)` "waiter" + naive left-then-right locking (4 philosophers aur 5 forks mein kam se kam ek ko dono milenge). Ek global lock (ek waqt pe ek hi khaaye) bhi pass ho jaata hai, par padosi na hone wale do philosophers bhi ek saath nahi kha paate; interview mein ye trade-off bolo. Har call O(1), space O(1).
:::
