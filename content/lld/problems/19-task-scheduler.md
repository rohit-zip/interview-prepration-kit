# Machine coding: Task Scheduler

"Ek task scheduler banao" sunke lagta hai `ScheduledExecutorService` ka wrapper likhna hai. Interviewer exactly wahi nahi chahta. Wo dekhna chahta hai ki tum **andar** kya hota hai samajhte ho: next-run times ki priority queue, fixed-rate aur fixed-delay ka farak, cancel kaise kaam karta hai, worker pool kaise feed hota hai, aur sabse important: "sahi time pe jaagna" bina busy-wait ke kaise hota hai.

Is chapter mein hum [lld-04](#/topic/lld-04) ka process follow karenge. Ek twist: machine-coding demo deterministic hona chahiye, isliye time ek **manual clock** se chalega aur scheduler `advanceTo(t)` loop se due tasks chalayega. Real-time version (condition variable / `DelayQueue`) alag section mein hai. Executors ki depth [mt-06](#/topic/mt-06) mein, aur distributed job scheduler (leases, sharding, exactly-once ka myth) [hld-d17](#/topic/hld-d17) mein.

## Problem statement

> Ek in-process task scheduler banao, `ScheduledExecutorService` / cron jaisa.
>
> Client tasks submit karta hai: ek baar kisi delay ke baad, ya baar baar. Scheduler sahi time pe unhe ek worker pool pe chalata hai. Tasks cancel ho sakte hain. Ek hi time pe kai tasks due hon toh zyada priority wala pehle.

### Must-haves

1. **One-off** task: `delay` ke baad ek baar.
2. **Fixed-rate** task: har `period` pe, start times planned schedule se anchored (0, 1000, 2000...).
3. **Fixed-delay** task: pichhla run **khatam** hone ke `delay` baad agla.
4. **Priority**: same due time pe high priority pehle dispatch. Same priority pe FIFO.
5. **Cancel**: task id se. Scheduled task kabhi nahi chalega; chal raha ho toh current run pura hoga par agla nahi.
6. **Worker pool**: N workers; scheduler thread khud task ka kaam nahi karta.
7. Failing task worker ko na maare; one-off fail → `FAILED`, recurring → agla run phir bhi.
8. **Concurrency**: kai threads ek saath schedule/cancel karein toh koi task kho na jaaye, duplicate id na bane, ek task do baar cancel "successful" na ho.

### Good-to-haves

- Cron expressions (`0 9 * * MON-FRI`).
- Retry with backoff for failed runs.
- Max concurrent runs per task type.
- Task status query / history.
- Graceful shutdown (running tasks complete, pending drop ya persist).

### Interface

```text
scheduleOnce(name, priority, delayMs, job)                         -> taskId
scheduleAtFixedRate(name, priority, initialDelayMs, periodMs, job) -> taskId
scheduleWithFixedDelay(name, priority, initialDelayMs, delayMs, job) -> taskId
cancel(taskId)                                                      -> boolean
runDueTasks() / advanceTo(t)                                        (driver / tests)
```

## Clarifying questions

- **Time ka source?** Injected `TimeSource`. Demo aur tests mein `ManualTime`, production mein `System.nanoTime`-based.
- **Time unit?** Milliseconds, `long`.
- **Fixed-rate run period se lamba chale toh?** JDK jaisa: agla run late shuru hoga, **overlap nahi**. `next = max(scheduledAt + period, finishedAt)`.
- **Missed runs (clock jump)?** Catch-up nahi karte, ek run, phir schedule aage. (Cron ka "misfire policy" extension hai.)
- **Priority kab maayne rakhti hai?** Sirf jab kai tasks same time pe due hon (ya workers kam hon). Late low-priority task ko high-priority future task nahi rokta: order pehle time, phir priority.
- **Failure?** Exception pakdo, `failures` count karo. One-off → `FAILED`. Recurring → schedule continue. (Dhyan do: JDK ka `scheduleAtFixedRate` ek exception ke baad **aage ke saare runs suppress** kar deta hai. Hum jaan-boojh ke alag behaviour chun rahe hain, aur ye bolna chahiye.)
- **Cancel running task?** Interrupt nahi karte; current run pura, reschedule nahi.
- **Persistence?** Nahi, in-memory. Restart pe tasks gaye.
- **Out of scope**: cron parsing, distributed execution, task dependencies (DAG).

::: tip
Fixed-rate vs fixed-delay ka farak ek line mein bolo: "Fixed-rate wall-clock grid pe chalta hai (heartbeat, metrics flush), fixed-delay har run ke baad aaram deta hai (polling, sync jahan overlap ya pile-up nahi chahiye)." Interviewer ye almost hamesha poochta hai.
:::

## Entities and relationships

| Class | Bucket | Zimmedari |
|---|---|---|
| `Task` | Entity | id, name, priority, schedule, job, status (atomic), run/failure counters, `nextRunAt` |
| `Schedule` (+ `OneOff`, `FixedRate`, `FixedDelay`) | Strategy (sealed interface + records) | "Agla run kab?" |
| `Job` | Functional interface | User ka kaam |
| `JobContext` | Value-ish object | Run number, task id; demo mein simulated work |
| `RunOutcome` | Value object (record) | Run kab khatam hua, fail hua ya nahi |
| `TaskStatus` | Enum | `SCHEDULED`, `RUNNING`, `COMPLETED`, `FAILED`, `CANCELLED` |
| `TaskScheduler` | Service | Priority queue, worker pool, dispatch, reschedule, cancel |
| `Entry` (private record) | Queue item | `(task, runAt, seq)` |
| `TimeSource` / `ManualTime` | Clock | Abhi kitna baja |

```mermaid
classDiagram
    class TaskScheduler
    class Task
    class Schedule
    <<interface>> Schedule
    class Job
    <<interface>> Job
    class TimeSource
    <<interface>> TimeSource
    TaskScheduler --> TimeSource
    TaskScheduler "1" o-- "0..*" Task
    TaskScheduler ..> Entry : PriorityQueue
    Entry --> Task
    Task --> Schedule
    Task --> Job
    Schedule <|.. OneOff
    Schedule <|.. FixedRate
    Schedule <|.. FixedDelay
    TimeSource <|.. ManualTime
```

## Design decisions and patterns

### 1. Priority queue of next-run times

Dil ye hai: `PriorityQueue<Entry>` jiska order:

1. `runAt` (sabse pehle due wala upar),
2. phir `priority` (zyada wala pehle),
3. phir `seq` (submission order, FIFO tie-break).

`seq` kyun? `PriorityQueue` stable nahi hai. Bina tie-breaker ke same time + same priority wale tasks ka order random-sa hoga, aur demo/test flaky. `AtomicLong seq` se total order deterministic.

Peek O(1), poll/add O(log n). Ek task ki queue mein ek hi entry hoti hai: run ke baad hi nayi entry (agle time ke saath) daalte hain.

### 2. Schedule as Strategy (sealed)

`Schedule.nextRun(scheduledAt, finishedAt) → OptionalLong`. Teen records:

| Schedule | Next run | Use case |
|---|---|---|
| `OneOff` | empty (khatam) | Welcome email 5 min baad |
| `FixedRate(p)` | `max(scheduledAt + p, finishedAt)` | Heartbeat, metrics flush |
| `FixedDelay(d)` | `finishedAt + d` | Polling, inventory sync |

`sealed` isliye ki compiler ko pata ho saare types kaunse hain (pattern matching switch exhaustive). Cron chahiye toh `permits` mein `CronSchedule` jodo aur ek class likho; scheduler ka loop untouched (OCP). Sealed vs open interface ka trade-off: plugin wale bahar ke schedules allow karne hain toh `sealed` hata do.

### 3. Cancel: atomic status + lazy deletion

`PriorityQueue.remove(entry)` O(n) hai. Isliye cancel sirf `Task.status` ko CAS se `CANCELLED` karta hai, queue ko nahi chhoota. Dispatch ke waqt `tryStart()` (CAS `SCHEDULED → RUNNING`) fail hota hai, toh entry drop. `nextDueTime()` bhi head pe cancelled entries saaf karta hai, taaki `advanceTo` cancelled task ke time pe ruke hi nahi. JDK ka `ScheduledThreadPoolExecutor` bhi default mein cancelled tasks queue mein chhodta hai (aur `setRemoveOnCancelPolicy(true)` se turant hataata hai). Bahut cancels hon toh memory ke liye periodic purge.

Status machine:

```mermaid
stateDiagram-v2
    [*] --> SCHEDULED
    SCHEDULED --> RUNNING : dispatched
    RUNNING --> SCHEDULED : recurring, next run queued
    RUNNING --> COMPLETED : one-off ok
    RUNNING --> FAILED : one-off threw
    SCHEDULED --> CANCELLED : cancel
    RUNNING --> CANCELLED : cancel, current run finishes
```

Har transition `AtomicReference.compareAndSet`. Isse "cancel aur dispatch race" ka faisla ek CAS karta hai: jo pehle jeeta, wahi sach.

### 4. Worker pool alag, scheduler thread patla

Scheduler ka kaam: due entries nikaalna, priority order mein pool ko dena, reschedule. Asli `job.run` worker threads pe (`Executors.newFixedThreadPool(n)`, [mt-06](#/topic/mt-06)). Agar scheduler thread khud job chalata, toh ek slow job baaki sab ko late kar deta.

Demo version `invokeAll` se ek "batch" (ek time pe due saare tasks) chalata hai aur wait karta hai. Ye determinism ke liye hai: batch ke baad hi reschedule hota hai. Real-time version mein scheduler wait nahi karta; worker run ke end pe khud reschedule karta hai.

### 5. Manual clock + simulated work

Fixed-delay ka matlab dikhane ke liye "run kitna lamba chala" chahiye. Asli time use karte toh output har run alag. Isliye job `ctx.simulateWork(300)` bolta hai aur `finishedAt = startedAt + 300`. Real version mein `finishedAt = clock.now()` run ke baad. Ye ek line ka farak hai, design same.

### Jo deliberately nahi kiya

- `ScheduledExecutorService` ko hi wrap karna: interviewer internals dekhna chahta hai. Production code mein zaroor wahi use karo.
- `Thread.sleep` based demo: slow aur flaky.
- Har task ke liye alag thread: 10,000 tasks = 10,000 threads. Pool + queue.

## Java code

Ek file, seedha run hone wali. Round mein `model/` (Task, Schedule, Job), `scheduler/`, `time/` packages.

```java run
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;
import java.util.concurrent.atomic.AtomicReference;
import java.util.concurrent.locks.ReentrantLock;

// ========== time ==========
interface TimeSource { long now(); }

final class ManualTime implements TimeSource {                       // demo/tests: time moves only on demand
    private long now;
    @Override public synchronized long now() { return now; }
    synchronized void set(long t) {
        if (t < now) throw new IllegalArgumentException("time cannot go back: " + t + " < " + now);
        now = t;
    }
}

// ========== schedule strategies: when is the next run? ==========
sealed interface Schedule permits OneOff, FixedRate, FixedDelay {
    OptionalLong nextRun(long scheduledAt, long finishedAt);          // empty = no more runs
}

record OneOff() implements Schedule {
    @Override public OptionalLong nextRun(long scheduledAt, long finishedAt) { return OptionalLong.empty(); }
}

// Like scheduleAtFixedRate: anchored to the planned start; a slow run delays the next one, runs never overlap.
record FixedRate(long periodMs) implements Schedule {
    FixedRate { if (periodMs <= 0) throw new IllegalArgumentException("period must be > 0"); }
    @Override public OptionalLong nextRun(long scheduledAt, long finishedAt) {
        return OptionalLong.of(Math.max(scheduledAt + periodMs, finishedAt));
    }
}

// Like scheduleWithFixedDelay: the gap is measured from the end of the previous run.
record FixedDelay(long delayMs) implements Schedule {
    FixedDelay { if (delayMs <= 0) throw new IllegalArgumentException("delay must be > 0"); }
    @Override public OptionalLong nextRun(long scheduledAt, long finishedAt) { return OptionalLong.of(finishedAt + delayMs); }
}

// ========== task model ==========
record RunOutcome(long finishedAt, boolean failed) {}

enum TaskStatus { SCHEDULED, RUNNING, COMPLETED, FAILED, CANCELLED }

final class JobContext {
    private final String taskId;
    private final int runNumber;
    private long simulatedMs;                                         // demo stand-in for real elapsed time
    JobContext(String taskId, int runNumber) { this.taskId = taskId; this.runNumber = runNumber; }
    void simulateWork(long ms) { simulatedMs += ms; }
    long simulatedMs() { return simulatedMs; }
    String taskId() { return taskId; }
    int runNumber() { return runNumber; }
}

interface Job { void run(JobContext ctx) throws Exception; }

final class Task {
    private final String id, name;
    private final int priority;                                       // higher runs first among equal times
    private final Schedule schedule;
    private final Job job;
    private final AtomicReference<TaskStatus> status = new AtomicReference<>(TaskStatus.SCHEDULED);
    private final AtomicInteger runs = new AtomicInteger(), failures = new AtomicInteger();
    private volatile long nextRunAt;

    Task(String id, String name, int priority, Schedule schedule, Job job, long firstRunAt) {
        this.id = id; this.name = name; this.priority = priority; this.schedule = schedule; this.job = job;
        this.nextRunAt = firstRunAt;
    }

    boolean tryStart() { return status.compareAndSet(TaskStatus.SCHEDULED, TaskStatus.RUNNING); }

    // Cancel wins from SCHEDULED or RUNNING; a running execution finishes but is never rescheduled.
    boolean cancel() {
        while (true) {
            TaskStatus s = status.get();
            if (s != TaskStatus.SCHEDULED && s != TaskStatus.RUNNING) return false;
            if (status.compareAndSet(s, TaskStatus.CANCELLED)) return true;
        }
    }

    // Runs on a worker thread. Real time: finishedAt = clock after the run; here: start + simulated work.
    RunOutcome execute(long startedAt) {
        JobContext ctx = new JobContext(id, runs.incrementAndGet());
        boolean failed = false;
        try {
            job.run(ctx);
        } catch (Exception e) {
            failures.incrementAndGet();                               // a failing run must not kill the worker
            failed = true;
        }
        return new RunOutcome(startedAt + ctx.simulatedMs(), failed);
    }

    // Called by the scheduler after a run; returns true if the task must go back into the queue.
    boolean finishRun(long scheduledAt, long finishedAt, boolean lastRunFailed) {
        OptionalLong next = schedule.nextRun(scheduledAt, finishedAt);
        if (next.isPresent()) {
            nextRunAt = next.getAsLong();
            return status.compareAndSet(TaskStatus.RUNNING, TaskStatus.SCHEDULED);   // false if cancelled meanwhile
        }
        status.compareAndSet(TaskStatus.RUNNING, lastRunFailed ? TaskStatus.FAILED : TaskStatus.COMPLETED);
        return false;
    }

    String id() { return id; }
    String name() { return name; }
    int priority() { return priority; }
    long nextRunAt() { return nextRunAt; }
    TaskStatus status() { return status.get(); }
    int runs() { return runs.get(); }
    int failures() { return failures.get(); }

    @Override public String toString() {
        TaskStatus s = status();
        return id + " " + name + " " + s + " runs=" + runs() + " failures=" + failures()
                + (s == TaskStatus.SCHEDULED ? " next=" + nextRunAt : "");
    }
}

// ========== scheduler ==========
final class TaskScheduler implements AutoCloseable {
    private record Entry(Task task, long runAt, long seq) {}

    private static final Comparator<Entry> ORDER = Comparator.comparingLong(Entry::runAt)
            .thenComparing(e -> -e.task().priority())
            .thenComparingLong(Entry::seq);                           // FIFO among equal time + priority

    private final ReentrantLock lock = new ReentrantLock();
    private final PriorityQueue<Entry> queue = new PriorityQueue<>(ORDER);    // guarded by lock
    private final Map<String, Task> tasks = new ConcurrentHashMap<>();
    private final AtomicLong ids = new AtomicLong(), seq = new AtomicLong();
    private final ManualTime time;
    private final ExecutorService workers;

    TaskScheduler(ManualTime time, int workerCount) {
        this.time = time;
        this.workers = Executors.newFixedThreadPool(workerCount);
    }

    String scheduleOnce(String name, int priority, long delayMs, Job job) {
        return submit(name, priority, delayMs, new OneOff(), job);
    }

    String scheduleAtFixedRate(String name, int priority, long initialDelayMs, long periodMs, Job job) {
        return submit(name, priority, initialDelayMs, new FixedRate(periodMs), job);
    }

    String scheduleWithFixedDelay(String name, int priority, long initialDelayMs, long delayMs, Job job) {
        return submit(name, priority, initialDelayMs, new FixedDelay(delayMs), job);
    }

    private String submit(String name, int priority, long delayMs, Schedule schedule, Job job) {
        if (delayMs < 0) throw new IllegalArgumentException("delay must be >= 0, got " + delayMs);
        Objects.requireNonNull(job, "job");
        Task t = new Task("T" + ids.incrementAndGet(), name, priority, schedule, job, time.now() + delayMs);
        tasks.put(t.id(), t);
        enqueue(t);
        return t.id();
    }

    private void enqueue(Task t) {
        lock.lock();
        try {
            queue.add(new Entry(t, t.nextRunAt(), seq.incrementAndGet()));
        } finally {
            lock.unlock();
        }
    }

    boolean cancel(String taskId) {                                   // lazy delete: the queue entry is skipped later
        Task t = tasks.get(taskId);
        return t != null && t.cancel();
    }

    // Runs every task due at the current time, highest priority first, on the worker pool. Returns what was dispatched.
    List<String> runDueTasks() throws InterruptedException {
        long now = time.now();
        List<Entry> due = new ArrayList<>();
        lock.lock();
        try {
            while (!queue.isEmpty() && queue.peek().runAt() <= now) {
                Entry e = queue.poll();
                if (e.task().tryStart()) due.add(e);                 // cancelled tasks are dropped here
            }
        } finally {
            lock.unlock();
        }
        List<Callable<RunOutcome>> runs = new ArrayList<>();
        for (Entry e : due) runs.add(() -> e.task().execute(now));
        List<Future<RunOutcome>> finished = workers.invokeAll(runs); // waits for the whole batch
        List<String> dispatched = new ArrayList<>();
        for (int i = 0; i < due.size(); i++) {
            Task t = due.get(i).task();
            RunOutcome out = get(finished.get(i));
            if (t.finishRun(due.get(i).runAt(), out.finishedAt(), out.failed())) enqueue(t);
            dispatched.add(t.name());
        }
        return dispatched;
    }

    // Moves the manual clock forward, stopping at every due time so each task runs exactly when planned.
    List<String> advanceTo(long target) throws InterruptedException {
        List<String> log = new ArrayList<>();
        while (true) {
            OptionalLong next = nextDueTime();
            if (next.isEmpty() || next.getAsLong() > target) break;
            time.set(Math.max(time.now(), next.getAsLong()));
            List<String> ran = runDueTasks();
            if (!ran.isEmpty()) log.add("t=" + time.now() + " " + ran);
        }
        time.set(target);
        return log;
    }

    private OptionalLong nextDueTime() {
        lock.lock();
        try {
            while (!queue.isEmpty() && queue.peek().task().status() == TaskStatus.CANCELLED) queue.poll();
            return queue.isEmpty() ? OptionalLong.empty() : OptionalLong.of(queue.peek().runAt());
        } finally {
            lock.unlock();
        }
    }

    int pending() {
        lock.lock();
        try {
            return (int) queue.stream().filter(e -> e.task().status() == TaskStatus.SCHEDULED).count();
        } finally {
            lock.unlock();
        }
    }

    List<Task> tasks() {
        return tasks.values().stream().sorted(Comparator.comparingLong(t -> Long.parseLong(t.id().substring(1)))).toList();
    }

    private static RunOutcome get(Future<RunOutcome> f) throws InterruptedException {
        try {
            return f.get();
        } catch (ExecutionException e) {
            throw new IllegalStateException("worker crashed", e.getCause());
        }
    }

    @Override public void close() { workers.close(); }
}

// ========== driver ==========
public class Main {
    public static void main(String[] args) throws Exception {
        ManualTime time = new ManualTime();
        try (TaskScheduler scheduler = new TaskScheduler(time, 2)) {
            System.out.println("-- one-off, fixed-rate, fixed-delay, priority, failure, cancel");
            scheduler.scheduleOnce("welcome-email", 5, 500, ctx -> {});
            String heartbeat = scheduler.scheduleAtFixedRate("heartbeat", 1, 1000, 1000, ctx -> ctx.simulateWork(300));
            String sync = scheduler.scheduleWithFixedDelay("sync-inventory", 1, 1000, 1000, ctx -> ctx.simulateWork(300));
            scheduler.scheduleOnce("flaky-report", 9, 1000, ctx -> { throw new IllegalStateException("db down"); });
            String cleanup = scheduler.scheduleOnce("nightly-cleanup", 3, 2500, ctx -> {});
            System.out.println("cancel nightly-cleanup: " + scheduler.cancel(cleanup));
            scheduler.advanceTo(4000).forEach(System.out::println);
            scheduler.tasks().forEach(System.out::println);

            System.out.println("-- a fixed-rate job slower than its period never overlaps itself");
            System.out.println("cancel heartbeat: " + scheduler.cancel(heartbeat) + ", sync: " + scheduler.cancel(sync));
            scheduler.scheduleAtFixedRate("slow-backup", 2, 1000, 500, ctx -> ctx.simulateWork(800));
            scheduler.advanceTo(7000).forEach(System.out::println);

            System.out.println("-- edge cases");
            attempt(() -> scheduler.scheduleOnce("bad", 1, -5, ctx -> {}));
            attempt(() -> scheduler.scheduleAtFixedRate("bad", 1, 0, 0, ctx -> {}));
            System.out.println("cancel unknown: " + scheduler.cancel("T999") + ", cancel completed: " + scheduler.cancel("T1"));
        }

        System.out.println("-- concurrency: 8 threads schedule 100 tasks each, 6 threads cancel one victim");
        ManualTime time2 = new ManualTime();
        try (TaskScheduler scheduler = new TaskScheduler(time2, 4)) {
            AtomicInteger executed = new AtomicInteger();
            AtomicInteger victimRuns = new AtomicInteger();
            String victim = scheduler.scheduleOnce("victim", 1, 50, ctx -> victimRuns.incrementAndGet());
            AtomicInteger cancelWinners = new AtomicInteger();
            CountDownLatch go = new CountDownLatch(1);
            List<Thread> threads = new ArrayList<>();
            for (int t = 0; t < 8; t++) {
                int base = t;
                threads.add(new Thread(() -> {
                    await(go);
                    for (int i = 0; i < 100; i++) {
                        scheduler.scheduleOnce("job", i % 3, (base * 100 + i) * 7 % 1000, ctx -> executed.incrementAndGet());
                    }
                }));
            }
            for (int t = 0; t < 6; t++) {
                threads.add(new Thread(() -> { await(go); if (scheduler.cancel(victim)) cancelWinners.incrementAndGet(); }));
            }
            threads.forEach(Thread::start);
            go.countDown();
            for (Thread t : threads) t.join();
            scheduler.advanceTo(1000);
            System.out.println("tasks registered: " + scheduler.tasks().size() + ", unique ids: "
                    + scheduler.tasks().stream().map(Task::id).distinct().count());
            System.out.println("cancel winners: " + cancelWinners.get() + ", victim runs: " + victimRuns.get());
            System.out.println("executed: " + executed.get() + ", pending: " + scheduler.pending());
        }
    }

    static void await(CountDownLatch latch) {
        try {
            latch.await();
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    }

    static void attempt(Runnable action) {
        try {
            action.run();
            System.out.println("ok");
        } catch (IllegalArgumentException e) {
            System.out.println("rejected: " + e.getMessage());
        }
    }
}
```

```output
-- one-off, fixed-rate, fixed-delay, priority, failure, cancel
cancel nightly-cleanup: true
t=500 [welcome-email]
t=1000 [flaky-report, heartbeat, sync-inventory]
t=2000 [heartbeat]
t=2300 [sync-inventory]
t=3000 [heartbeat]
t=3600 [sync-inventory]
t=4000 [heartbeat]
T1 welcome-email COMPLETED runs=1 failures=0
T2 heartbeat SCHEDULED runs=4 failures=0 next=5000
T3 sync-inventory SCHEDULED runs=3 failures=0 next=4900
T4 flaky-report FAILED runs=1 failures=1
T5 nightly-cleanup CANCELLED runs=0 failures=0
-- a fixed-rate job slower than its period never overlaps itself
cancel heartbeat: true, sync: true
t=5000 [slow-backup]
t=5800 [slow-backup]
t=6600 [slow-backup]
-- edge cases
rejected: delay must be >= 0, got -5
rejected: period must be > 0
cancel unknown: false, cancel completed: false
-- concurrency: 8 threads schedule 100 tasks each, 6 threads cancel one victim
tasks registered: 801, unique ids: 801
cancel winners: 1, victim runs: 0
executed: 800, pending: 0
```

## Walkthrough

### Submit

`scheduleAtFixedRate("heartbeat", 1, 1000, 1000, job)` → `submit` validates (delay ≥ 0; `FixedRate` record ka compact constructor period > 0 check karta hai) → `Task("T2", ..., firstRunAt = now + 1000)` → `tasks` map mein → `enqueue` lock ke andar `PriorityQueue.add(new Entry(task, 1000, seq))`.

### `advanceTo(4000)` ka trace

| Clock | Due batch (dispatch order) | Kyun ye order | Reschedule |
|---|---|---|---|
| 500 | welcome-email | akela | one-off → `COMPLETED` |
| 1000 | flaky-report, heartbeat, sync-inventory | priority 9 pehle; heartbeat aur sync dono priority 1, heartbeat ka `seq` chhota | flaky → `FAILED`; heartbeat `max(1000+1000, 1300)` = 2000; sync `1300 + 1000` = 2300 |
| 2000 | heartbeat | | 3000 |
| 2300 | sync-inventory | | 2600 + 1000 = 3600 |
| 2500 | (nightly-cleanup cancelled, `nextDueTime` ne entry hata di) | | |
| 3000 | heartbeat | | 4000 |
| 3600 | sync-inventory | | 4900 |
| 4000 | heartbeat | | 5000 |

Heartbeat ka grid 1000, 2000, 3000 pe tika rehta hai (fixed-rate), jabki sync har baar 300 ms ka kaam + 1000 ms gap leta hai aur drift karta hai (fixed-delay). Yahi dono ka farak hai, numbers mein.

### Slow fixed-rate task

`slow-backup` period 500 par kaam 800. Runs: 5000 (khatam 5800), next = `max(5500, 5800)` = 5800, phir 6600. Koi overlap nahi, bas late. JDK ka `scheduleAtFixedRate` bhi yahi guarantee deta hai: "subsequent executions may start late, but will not concurrently execute".

### Cancel

`cancel(id)` sirf CAS. `T1` (completed) ka cancel `false`, kyunki status `SCHEDULED`/`RUNNING` nahi. Unknown id pe bhi `false`. Cancel "best effort" boolean hai, exception nahi, jaise `Future.cancel`.

### Kaun si class kyun

- `Entry` alag record kyunki queue ko `runAt` snapshot chahiye; `Task.nextRunAt` badalta rehta hai, aur `PriorityQueue` ke andar rakhe object ki ordering key badalna heap ko tod deta hai.
- `RunOutcome` taaki worker se "kab khatam hua, fail hua?" saaf wapas aaye, counters se andaza na lagana pade.
- `JobContext` future-proof: kal `ctx.isCancelled()` ya `ctx.attempt()` dena ho toh `Job` ka signature nahi badlega.

::: warn
Heap ke andar padi entry ki ordering key (`runAt`) ko kabhi mutate mat karo. `PriorityQueue` sirf add/poll pe re-heapify karta hai; andar ki value badli toh order chupke se galat. Isliye reschedule = purani entry nikli, nayi entry daali.
:::

## Concurrency

### Race 1: parallel schedule

8 threads × 100 `scheduleOnce`. Shared state: `PriorityQueue` (thread-safe nahi), id counter, tasks map.

- Queue har access pe `ReentrantLock` ke andar.
- Ids `AtomicLong.incrementAndGet` se, `seq` bhi. `count++` duplicate ids deta.
- `tasks` `ConcurrentHashMap`.

Demo: `tasks registered: 801, unique ids: 801`, aur `advanceTo(1000)` ke baad `executed: 800`.

### Race 2: parallel cancel (aur cancel vs dispatch)

6 threads same victim cancel karte hain. `Task.cancel` CAS loop: sirf ek `SCHEDULED → CANCELLED` jeetta hai. Demo: `cancel winners: 1, victim runs: 0`. Agar dispatch aur cancel same instant pe hon, toh dono CAS same `status` pe ladte hain: dispatch jeeta toh run hoga (aur reschedule nahi, kyunki `finishRun` ka CAS `RUNNING → SCHEDULED` fail hoga); cancel jeeta toh run hi nahi.

### Race 3: worker vs scheduler state

Workers sirf `Task` ke atomics (`runs`, `failures`) aur `RunOutcome` touch karte hain. Queue sirf scheduler thread (aur submitters, lock ke andar) chhoote hain. `nextRunAt` `volatile` hai kyunki scheduler likhta hai aur doosre threads (status print) padhte hain.

### Real-time version: condition variable ke saath jaagna

Production scheduler thread ko pata hona chahiye "kitna sona hai". Busy-wait (`while (true) { if (due) run; }`) CPU jalata hai, aur fixed `sleep(100)` late bhi chalata hai aur bekaar jaagta bhi hai. Sahi tareeka: head ka `runAt - now` tak `awaitNanos`, aur jab koi naya task **head ban jaaye** toh `signal`:

```java
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.locks.*;

class RealTimeScheduler implements AutoCloseable {
    private record Item(long runAtNanos, long seq, Runnable job) {}

    private final ReentrantLock lock = new ReentrantLock();
    private final Condition headChanged = lock.newCondition();
    private final PriorityQueue<Item> queue = new PriorityQueue<>(
            Comparator.comparingLong(Item::runAtNanos).thenComparingLong(Item::seq));
    private final ExecutorService workers = Executors.newFixedThreadPool(4);
    private final Thread loop = new Thread(this::runLoop, "scheduler");
    private long seq;
    private volatile boolean running = true;

    RealTimeScheduler() { loop.start(); }

    void schedule(Runnable job, long delayMs) {
        lock.lock();
        try {
            Item item = new Item(System.nanoTime() + TimeUnit.MILLISECONDS.toNanos(delayMs), seq++, job);
            queue.add(item);
            if (queue.peek() == item) headChanged.signal();      // new earliest task: wake the loop early
        } finally {
            lock.unlock();
        }
    }

    private void runLoop() {
        while (running) {
            Runnable job;
            lock.lock();
            try {
                Item head = queue.peek();
                if (head == null) { headChanged.await(); continue; }          // nothing to do: sleep until signalled
                long waitNanos = head.runAtNanos() - System.nanoTime();
                if (waitNanos > 0) { headChanged.awaitNanos(waitNanos); continue; }   // re-check after waking
                job = queue.poll().job();
            } catch (InterruptedException e) {
                return;                                                       // close() interrupts the loop
            } finally {
                lock.unlock();
            }
            workers.execute(job);                                             // never run the job on this thread
        }
    }

    @Override public void close() {
        running = false;
        loop.interrupt();
        workers.shutdown();
    }
}
```

Teen baatein: (1) `await` ke baad hamesha `continue` aur dobara check, kyunki spurious wakeup aur naya head dono possible hain ([mt-02](#/topic/mt-02)). (2) Signal sirf tab jab naya item head bane; baaki inserts loop ka sona disturb nahi karte. (3) `System.nanoTime` monotonic hai; `currentTimeMillis` NTP adjust pe peeche jaa sakta hai.

JDK ka ready-made version: **`DelayQueue<E extends Delayed>`**. Element `getDelay()` batata hai, aur `take()` tab tak block karta hai jab tak head ka delay ≤ 0 na ho jaaye. Andar se yahi lock + condition + priority queue hai ([mt-09](#/topic/mt-09)). `ScheduledThreadPoolExecutor` ka `DelayedWorkQueue` bhi isi idea ka specialised heap hai.

### Alternatives

| Approach | Kab |
|---|---|
| Lock + `PriorityQueue` (humara) | Simple, saaf; lakhon tasks tak theek |
| `DelayQueue` + worker threads `take()` | Kam code; priority tie-break `compareTo` mein |
| Hashed timing wheel (Netty `HashedWheelTimer`, Kafka purgatory) | Bahut saare short timeouts; O(1) insert/cancel, thodi precision loss |
| DB-backed (Quartz JDBC store, `SELECT ... FOR UPDATE SKIP LOCKED`) | Multi-instance, restart-safe ([hld-d17](#/topic/hld-d17)) |

::: interview
"Ye scheduler 3 servers pe chalega toh har task 3 baar chalega?" Jawab: "Haan, agar har instance apni in-memory queue chalaye. Distributed mein tasks DB/queue mein, aur har due task ko ek instance **claim** karta hai: `UPDATE jobs SET owner = ?, lease_until = now + 30s WHERE id = ? AND (owner IS NULL OR lease_until < now)`, ya `FOR UPDATE SKIP LOCKED`. Worker mar jaaye toh lease expire hokar doosra utha leta hai, isliye job idempotent hona chahiye: at-least-once execution realistic guarantee hai."
:::

## Extensions the interviewer will ask for

### 1. "Cron expression support"

`Schedule` mein naya `CronSchedule(String expr)` (sealed `permits` mein add), jo `nextRun` mein agla matching minute nikaale. Parsing alag class (`CronExpression.parse`). Scheduler, Task, queue: untouched. Timezone aur DST (2 baje wala job jab clock 2 se 3 kood jaaye) ke rules poochho.

### 2. "Failed runs ko backoff ke saath retry karo"

`RetryPolicy { OptionalLong retryAfter(int attempt, long now); }` Task pe. `finishRun` mein failure pe: retry mile toh `nextRunAt = retryAt` (status `SCHEDULED`), warna `FAILED`. Exponential backoff + jitter + max attempts. Classes: `Task`, nayi `RetryPolicy`.

### 3. "Ek task ki max 1 concurrent run" (ya type-wise limit)

Fixed-rate/delay mein already no-overlap hai (next run tabhi queue hota jab pichhla khatam). Type-level limit ke liye per-type `Semaphore` ([mt-10](#/topic/mt-10)): dispatch se pehle `tryAcquire`, na mile toh entry ko thoda aage reschedule; run ke end pe `release`.

### 4. "Task dependencies: B tab chale jab A khatam"

Ye DAG scheduler hai: har task ki `remainingDeps` count, A complete pe dependents ka count `decrementAndGet`, zero hua toh queue mein. Kahn's algorithm wala topological order. Cycle detection submit pe.

### 5. "Graceful shutdown"

`shutdown()`: naye submits reject, `running = false`, pending ko drop (ya return list, jaise `shutdownNow`), workers ko `shutdown()` + `awaitTermination(timeout)`. Recurring tasks reschedule na hon, isliye `finishRun` ke pehle `running` check.

### 6. "Restart pe tasks na khoyein"

`TaskStore` interface (in-memory / JDBC). Submit pe persist, har run ke baad `nextRunAt` update. Startup pe store se load karke queue bharo; missed runs ke liye misfire policy (ek baar chalao / skip). `Job` ko serializable nahi kar sakte, toh store mein job **type + params** jaata hai aur ek registry type → handler map karti hai.

## Common mistakes

- **Busy-wait ya `sleep(100)` polling loop**: CPU waste ya late execution. Condition `awaitNanos` ya `DelayQueue`.
- **Scheduler thread pe hi job chalana**: ek slow job sab ko late karta hai.
- **Heap ke andar ki entry ka `runAt` mutate karna**: `PriorityQueue` ka order toot jaata hai. Nayi entry daalo.
- **Tie-breaker nahi**: same time + priority wale tasks ka order random; tests flaky.
- **Exception ko worker thread tak jaane dena**: pool thread replace hota hai, par recurring task ka reschedule code kabhi chalta hi nahi aur task chupchaap mar jaata hai. Job ko try/catch mein wrap karo aur failure record karo.
- **Fixed-rate ko `finishedAt + period` likhna**: wo fixed-delay ban gaya. Anchor `scheduledAt` pe.
- **Cancel pe `queue.remove()` bina lock ke**, ya O(n) remove har cancel pe at scale. CAS status + lazy deletion.
- **`System.currentTimeMillis` se delays**: wall clock peeche jaa sakta hai. Monotonic `nanoTime`.
- **Har task ke liye `new Thread`**: thread explosion. Pool.

## Quick recap

- Core: `PriorityQueue<Entry>` ordered by `(runAt, -priority, seq)`; ek task ki ek entry; reschedule = nayi entry.
- `Schedule` strategy: one-off (empty), fixed-rate `max(scheduled + p, finished)`, fixed-delay `finished + d`.
- Status `AtomicReference` + CAS: dispatch (`SCHEDULED → RUNNING`) aur cancel race ka faisla ek CAS se; cancelled entries lazily drop.
- Scheduler sirf dispatch karta hai; jobs worker pool pe; job exceptions pakde aur count kiye.
- Deterministic demo: manual clock + `advanceTo(t)` jo har due time pe rukta hai.
- Real-time: lock + condition, head tak `awaitNanos`, naya head aaye toh `signal`; ya `DelayQueue`.
- Multi-instance: DB claim with lease / `SKIP LOCKED`, idempotent jobs, at-least-once.

::: card
@q Task scheduler ka core data structure kya hai aur ordering kya?
@a Next-run time ki min-heap (`PriorityQueue`). Order: pehle `runAt`, phir priority (high first), phir submission `seq` (FIFO tie-break, kyunki heap stable nahi). Head hamesha agla due task; peek O(1), add/poll O(log n). Ek task ki ek entry, run ke baad nayi entry naye time ke saath.
:::

::: card
@q Fixed-rate aur fixed-delay mein kya farak hai?
@a Fixed-rate: start times planned grid pe (`scheduledAt + period`); run period se lamba chale toh agla late shuru, overlap nahi. Fixed-delay: agla run pichhle ke **khatam** hone ke `delay` baad, toh drift hota hai. Heartbeat/metrics ke liye rate, polling/sync ke liye delay.
:::

::: card
@q Scheduled task ko cancel kaise karoge efficiently?
@a Task ka status `AtomicReference`; cancel = CAS `SCHEDULED/RUNNING → CANCELLED`. Queue se turant remove nahi (O(n)); dispatch pe `tryStart` CAS fail hoga aur entry drop (lazy deletion). Running task interrupt nahi hota, bas reschedule nahi hota. Bahut cancels hon toh periodic purge.
:::

::: card
@q Scheduler thread ko kab jaagna hai, ye kaise decide karega bina busy-wait ke?
@a Lock + condition: queue khaali ho toh `await()`; head future mein ho toh `awaitNanos(head.runAt - now)`. Naya task head bane toh `signal()`. Har wake-up ke baad loop dobara check karta hai (spurious wakeups). JDK mein `DelayQueue.take()` yahi karta hai.
:::

::: card
@q `DelayQueue` kya hai aur scheduler mein kaise use hoga?
@a `BlockingQueue` jiske elements `Delayed` implement karte hain (`getDelay`). `take()` tab tak block karta hai jab tak head ka delay khatam na ho. Andar priority queue + lock + condition. Workers `take()` karke job chalayein; recurring job run ke baad naye delay ke saath re-insert. Priority tie-break `compareTo` mein.
:::

::: card
@q Recurring task exception phenke toh kya hona chahiye? JDK kya karta hai?
@a Humare design mein exception pakad ke `failures` count, aur recurring task schedule continue (ya retry policy). JDK `ScheduledExecutorService.scheduleAtFixedRate` mein ek exception ke baad aage ke saare runs suppress ho jaate hain aur ye chupchaap hota hai. Isliye production mein job body ko try/catch + logging mein wrap karte hain.
:::

::: card
@q Machine-coding demo mein scheduler ko deterministic kaise banaoge?
@a Time inject karo (`ManualTime`). `advanceTo(t)` loop: head ka `runAt` ≤ t ho toh clock wahan set karo, us time ke saare due tasks priority order mein dispatch, batch ka wait, reschedule; repeat. Run duration simulated (`ctx.simulateWork`). Output mein sirf scheduler thread ka dispatch log aur join ke baad aggregates.
:::

::: card
@q Cancel aur dispatch same instant pe race karein toh?
@a Dono same `status` pe CAS karte hain. Dispatch jeeta (`SCHEDULED → RUNNING`) toh current run hoga, aur end pe `RUNNING → SCHEDULED` CAS fail hoga (status `CANCELLED`) toh reschedule nahi. Cancel jeeta toh `tryStart` fail aur run hi nahi. Ek atomic variable pe faisla, koi lock juggling nahi.
:::

::: card
@q Heap mein padi entry ka run time badalna ho (reschedule) toh kya karoge?
@a Entry mutate nahi karte; `PriorityQueue` sirf add/poll pe order maintain karta hai, andar ki key badli toh heap corrupt. Purani entry ko invalid (status/version se) chhodo aur nayi entry naye time ke saath daalo; purani poll pe skip.
:::

::: card
@q Scheduler multiple servers pe chale toh duplicate execution kaise rokoge?
@a Tasks DB mein; har due task ko ek instance lease ke saath claim kare: conditional `UPDATE ... SET owner, lease_until WHERE owner IS NULL OR lease_until < now`, ya `SELECT ... FOR UPDATE SKIP LOCKED`. Worker crash pe lease expire, doosra uthaye. Guarantee at-least-once, isliye jobs idempotent.
:::

::: card
@q Bahut saare short timeouts (lakhon) ke liye priority queue ki jagah kya?
@a Hashed timing wheel: circular array of buckets, har tick ek bucket; insert/cancel O(1), thodi precision loss (tick size). Netty ka `HashedWheelTimer` aur Kafka ka request purgatory iska use karte hain. Priority queue O(log n) hai par exact.
:::

::: quiz
@q Fixed-rate task, period 1000 ms, pehla run t=1000 pe, har run 300 ms leta hai. Teesra run kab?
@options
- 2600
- 3000
- 3300
- 2300
@answer 2
@explain Fixed-rate planned start se anchored hai: 1000, 2000, 3000. Run ka 300 ms next time pe asar nahi daalta (jab tak wo period se chhota hai). Fixed-delay hota toh runs 1000, 2300, 3600 pe hote.
:::

::: quiz
@q Fixed-delay task, delay 1000, pehla run t=1000, har run 300 ms. Doosra run kab?
@options
- 2000
- 2300
- 1300
- 2600
@answer 2
@explain Fixed-delay pichhle run ke khatam hone se ginta hai: 1000 + 300 = 1300 pe khatam, + 1000 = 2300. Isliye fixed-delay ka schedule har run ke saath drift karta hai.
:::

::: quiz
@q Do tasks same `runAt` aur same priority ke hain. Unka order deterministic kaise rakhoge?
@options
- `PriorityQueue` stable hai, kuch nahi karna
- Comparator mein teesra key: submission sequence number (`AtomicLong`)
- `HashMap` mein store karo
- Random order theek hai
@answer 2
@explain Binary heap stable nahi; equal keys ka order guaranteed nahi. Monotonic `seq` se FIFO tie-break milta hai, aur tests/demo deterministic rehte hain.
:::

::: quiz
@q Scheduler loop ka sabse sahi wait strategy?
@options
- `while (true) { if (headDue()) run(); }`
- Har 100 ms `Thread.sleep(100)` aur check
- Lock + condition: head tak `awaitNanos(head.runAt - now)`, naya head aaye toh `signal()`, jaagne ke baad dobara check
- Har task ke liye `new Thread` jo `sleep(delay)` kare
@answer 3
@explain Busy-wait CPU jalata hai, fixed sleep late chalata hai aur bekaar jaagta hai, aur thread-per-task scale nahi karta. Condition-based wait exact time pe jaagta hai aur naye earlier task pe turant re-evaluate karta hai.
:::

::: quiz
@q Cancel ko `queue.remove(entry)` ki jagah status CAS + lazy deletion se karne ka main fayda?
@options
- Cancelled task phir bhi ek baar chalta hai
- `PriorityQueue.remove` O(n) hai aur lock pakad ke chalta; CAS O(1) hai aur dispatch ke saath race ka faisla bhi wahi karta hai
- Memory kam lagti hai
- Isse task priority badh jaati hai
@answer 2
@explain CAS ek step mein cancel aur dispatch ke beech winner tay karta hai, aur queue scan nahi chahiye. Trade-off: cancelled entries thodi der memory mein rehti hain; zaroorat ho toh periodic purge.
:::

::: quiz
@q JDK ke `scheduleAtFixedRate` mein task ne ek baar exception phenka. Kya hota hai?
@options
- Agla run normal hota hai
- Task ke aage ke saare runs suppress ho jaate hain
- Executor shutdown ho jaata hai
- Exception main thread pe print hota hai aur task continue
@answer 2
@explain Javadoc ke mutabik periodic task ka koi execution exception phenke toh subsequent executions suppress ho jaati hain, aur `Future.get()` pe hi exception dikhta hai. Isliye job body try/catch mein wrap karo.
:::

::: quiz
@q Teen app instances same in-memory scheduler chala rahe hain aur sabke paas same tasks hain. Kya hoga, aur fix?
@options
- Har task ek hi baar chalega, JVM coordinate karta hai
- Har task teen baar; fix: DB mein tasks aur lease-based claim (`SKIP LOCKED` / conditional update), jobs idempotent
- Fix: `synchronized` lagao
- Fix: `volatile` lagao
@answer 2
@explain JVM locks process ke bahar kaam nahi karte. Distributed scheduling mein ek shared store se claim + lease chahiye, aur crash/retry ki wajah se at-least-once hi realistic hai, isliye idempotent jobs.
:::
