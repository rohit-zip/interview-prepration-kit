# Live feature: In-memory KV Store with Transactions

Key-value store live round ka favourite hai, kyunki Level 1 paanch minute ka lagta hai aur asli test baad mein aata hai. `set/get/delete` sab likh lete hain; farak tab dikhta hai jab interviewer bolta hai "`count(value)` fast chahiye", phir "TTL", phir "transactions", phir "nested transactions". Har level pe ek naya invariant hai jo pichhle code ko todne ki koshish karta hai: count index sync mein rahe, expired key count mein na dikhe, transaction ke andar delete "dikhe" par store ko na chhue, aur inner rollback sirf apna kaam undo kare. TTL wala basic store [lld-04](#/topic/lld-04) ke worked example mein poora bana hai, isliye yahan Level 1–2 compact hain aur depth transactions mein hai. Round kaise chalta hai, wo [mc-03](#/topic/mc-03) mein hai; injected `Clock` aur `MutableClock` [mc-02](#/topic/mc-02) mein.

## Problem

::: interview
"Ek in-memory key-value store bana do. `set`, `get`, `delete`. Aur ek `count(value)`: abhi kitni keys ye value hold kar rahi hain. Input commands aise aayenge: `SET a 10`, `GET a`, `DEL a`, `COUNT 10`."
:::

Bas itna. Missing key pe `GET` kya print kare, `count` kitna fast ho, values ka type kya hai, ye sab tumhe poochna hai. Interviewer jaanta hai ki Level 1 aasaan hai; uska plan hai ki tum 10–12 minute mein chala ke dikhao taaki transactions ke liye time bache. Wahi asli round hai.

Ek 60 minute ke round ka rough budget:

| Minute | Kya karna hai |
|---|---|
| 0–5 | Clarifying questions, assumptions bol ke likh do |
| 5–15 | Level 1: store + count index + command runner, demo `main` |
| 15–25 | Level 2: TTL, lazy expiry, count ke liye sweep |
| 25–42 | Level 3: `BEGIN/COMMIT/ROLLBACK`, tombstones, count inside a transaction |
| 42–55 | Level 4: nested transactions (stack of layers) |
| 55–60 | TTL inside a transaction ka rule, scale pe kya badlega |

45 minute ho toh Level 3 tak chalta hua code achha result hai; Level 4 ka design ("change layers ka stack, reads top-down") bol ke dikhao. Code mein wo sirf ~20 lines ka farak hai, time mile toh likh do.

## Clarifying questions

Pehle 3–5 minute sawaal. Jahan interviewer bole "tum decide karo", wahan assumption bol ke `main` ke upar comment mein likh do.

| Sawaal | Hum kya assume kar rahe hain |
|---|---|
| Missing key pe `GET`? | API `Optional<String>` deti hai; command output mein `NULL` print hota hai. `null` callers tak leak nahi hota, aur koi value `"NULL"` string ho toh bhi API mein confusion nahi. |
| `COUNT` kitni baar aur kitna fast? | Bahut baar, aur keys lakhon mein. Isliye O(n) scan nahi, ek value → count index. |
| Values ka type? | `String`; count exact string equality pe (`"10"` aur `"010"` alag). |
| Missing key pe `DEL`? | Error nahi: `0` (API `false`). Count index ko haath nahi lagta. |
| TTL ki boundary? | `expiresAt` ke moment se hi key gayab (`now >= expiresAt`). Level 2 ka sawaal hai, par jaldi pooch lo. |
| Nested mein `COMMIT` kya karta hai? | Sirf sabse andar wala transaction band karta hai aur parent mein merge. Kuch versions mein `COMMIT` saare open transactions band karta hai: **ye zaroor poochho**. |
| `COMMIT`/`ROLLBACK` bina `BEGIN` ke? | Error (`NoTransactionException`); classic format mein output `NO TRANSACTION`. |
| Concurrency? | Ek client session = ek transaction stack, threads ke beech share nahi hota. Store ek lock ke peeche. Sessions ke beech: no dirty reads, commit atomic. Isse zyada isolation scale section mein. |

::: tip
`COUNT` ka pehla instinct hota hai `data.values().stream().filter(...).count()`. Wo O(n) hai. Pehle hi poochh lo "count kitni baar call hoga?" Jawab "bahut" hai, toh index banao aur bolo ki ab har write pe index sync rakhna tumhari zimmedari hai. Wahi poore round ka theme hai.
:::

## Level 1: set, get, delete, count

::: interview
"`SET key value`, `GET key`, `DEL key`. `COUNT value` batata hai kitni keys abhi us value pe hain. Missing key ka `GET` `NULL` print kare."
:::

### Design

- `KvStore` mein do maps: `data` (key → value) aur `valueCounts` (value → kitni keys). Dono ek hi `synchronized` lock ke peeche, kyunki ek `SET` dono ko badalta hai aur koi reader beech ki state na dekhe. Do alag `ConcurrentHashMap` har map ko alag se safe banate hain, pair ko nahi.
- `get` `Optional<String>` deta hai. `NULL` sirf output format hai, wo `CommandRunner` banata hai.
- `CommandRunner` round ka I/O format hai: line parse karo, store call karo, result string lautao. Parsing aur domain alag hain, toh agle levels mein sirf naye `case` judenge. Galat command ya arguments pe exception message print hota hai, program nahi girta.
- Validation boundary pe: blank key aur `null` value pe `IllegalArgumentException`.

### Count index: teen sync points

| Operation | Naive code | Sahi update |
|---|---|---|
| `SET` nayi key | `inc(new)` | `inc(new)` |
| `SET` same value dobara | `inc(new)`: ek key do baar gini gayi | Kuch nahi |
| `SET` alag value | Sirf `inc(new)`: purani value abhi bhi gini ja rahi | `dec(old)`, `inc(new)` |
| `DEL` existing key | `dec(old)` | `dec(old)` |
| `DEL` missing key | `dec(null)`: NPE, ya kisi value ka count negative | Kuch nahi, `false` lautao |

`dec` pe count 0 ho jaaye toh entry map se hata do (`merge` ka remapping function `null` lautaye toh entry remove hoti hai). Warna index mein lakhon purane values ke zero pade rehte hain.

```java run
import java.util.*;

public class Main {

    /** Level 1: the data and a value -> count index. One lock guards both, so they never disagree. */
    static final class KvStore {
        private final Map<String, String> data = new HashMap<>();
        private final Map<String, Integer> valueCounts = new HashMap<>();

        synchronized void set(String key, String value) {
            requireKey(key);
            requireValue(value);
            String old = data.put(key, value);
            if (value.equals(old)) return;          // same value again: index unchanged
            if (old != null) decrement(old);        // different value: one count moves across
            increment(value);
        }

        synchronized Optional<String> get(String key) {
            requireKey(key);
            return Optional.ofNullable(data.get(key));
        }

        synchronized boolean delete(String key) {
            requireKey(key);
            String old = data.remove(key);
            if (old == null) return false;          // missing key: index untouched
            decrement(old);
            return true;
        }

        synchronized int count(String value) {
            requireValue(value);
            return valueCounts.getOrDefault(value, 0);
        }

        synchronized int size() { return data.size(); }

        private void increment(String value) { valueCounts.merge(value, 1, Integer::sum); }

        private void decrement(String value) {
            // returning null from merge removes the entry, so the index never keeps zeros
            valueCounts.merge(value, -1, (a, b) -> a + b == 0 ? null : a + b);
        }
    }

    static void requireKey(String key) {
        if (key == null || key.isBlank()) throw new IllegalArgumentException("key is required");
    }

    static void requireValue(String value) {
        if (value == null) throw new IllegalArgumentException("value is required");
    }

    /** The round's I/O format: "SET a 10" in, "OK" / "10" / "NULL" out. */
    static final class CommandRunner {
        private final KvStore store;

        CommandRunner(KvStore store) { this.store = store; }

        String exec(String line) {
            String[] p = line.trim().split("\\s+");
            try {
                return switch (p[0]) {
                    case "SET" -> { args(p, 3); store.set(p[1], p[2]); yield "OK"; }
                    case "GET" -> { args(p, 2); yield store.get(p[1]).orElse("NULL"); }
                    case "DEL" -> { args(p, 2); yield store.delete(p[1]) ? "1" : "0"; }
                    case "COUNT" -> { args(p, 2); yield String.valueOf(store.count(p[1])); }
                    default -> throw new IllegalArgumentException("unknown command " + p[0]);
                };
            } catch (RuntimeException e) {
                return e.getClass().getSimpleName() + " - " + e.getMessage();
            }
        }

        private static void args(String[] p, int n) {
            if (p.length != n) throw new IllegalArgumentException(p[0] + " expects " + (n - 1) + " argument(s)");
        }
    }

    static void expectError(String name, Runnable action) {
        try {
            action.run();
            System.out.println(name + ": no error (unexpected)");
        } catch (RuntimeException e) {
            System.out.println(name + ": " + e.getClass().getSimpleName() + " - " + e.getMessage());
        }
    }

    public static void main(String[] args) throws InterruptedException {
        KvStore store = new KvStore();
        CommandRunner cli = new CommandRunner(store);

        System.out.println("== Basic commands ==");
        String[] script = {
            "SET a 10", "SET b 10", "COUNT 10",
            "SET b 10", "COUNT 10",
            "SET b 20", "COUNT 10", "COUNT 20",
            "GET b", "GET c",
            "DEL c", "COUNT 10",
            "DEL a", "DEL a", "GET a", "COUNT 10",
            "COUNT 99", "SET x", "PING"
        };
        for (String line : script) System.out.printf("%-10s -> %s%n", line, cli.exec(line));

        System.out.println("== Validation (API) ==");
        expectError("blank key", () -> store.set(" ", "1"));
        expectError("null value", () -> store.set("k", null));
        expectError("null key on get", () -> store.get(null));

        System.out.println("== 4 threads, own keys, one shared index ==");
        KvStore shared = new KvStore();
        List<Thread> threads = new ArrayList<>();
        for (int t = 0; t < 4; t++) {
            int id = t;
            threads.add(Thread.ofPlatform().start(() -> {
                for (int i = 0; i < 1000; i++) shared.set("t" + id + "-" + i, "x");
                for (int i = 0; i < 1000; i += 2) shared.set("t" + id + "-" + i, "y");
                for (int i = 0; i < 1000; i += 4) shared.delete("t" + id + "-" + i);
            }));
        }
        for (Thread th : threads) th.join();
        System.out.println("keys=" + shared.size() + " count(x)=" + shared.count("x") + " count(y)=" + shared.count("y"));
    }
}
```

```output
== Basic commands ==
SET a 10   -> OK
SET b 10   -> OK
COUNT 10   -> 2
SET b 10   -> OK
COUNT 10   -> 2
SET b 20   -> OK
COUNT 10   -> 1
COUNT 20   -> 1
GET b      -> 20
GET c      -> NULL
DEL c      -> 0
COUNT 10   -> 1
DEL a      -> 1
DEL a      -> 0
GET a      -> NULL
COUNT 10   -> 0
COUNT 99   -> 0
SET x      -> IllegalArgumentException - SET expects 2 argument(s)
PING       -> IllegalArgumentException - unknown command PING
== Validation (API) ==
blank key: IllegalArgumentException - key is required
null value: IllegalArgumentException - value is required
null key on get: IllegalArgumentException - key is required
== 4 threads, own keys, one shared index ==
keys=3000 count(x)=2000 count(y)=1000
```

### Walkthrough

- `SET b 10` dobara: `COUNT 10` 2 hi rehta hai, 3 nahi. Same value ka overwrite index ko nahi chhuta.
- `SET b 20`: ek count 10 se 20 pe shift hua: `COUNT 10` = 1, `COUNT 20` = 1.
- `DEL c` (missing) `0` deta hai aur `COUNT 10` nahi badalta. `DEL a` doosri baar bhi `0`.
- `COUNT 99`: kabhi set hi nahi hua, `0`. Index mein entry nahi hai, `getOrDefault` sambhalta hai.
- Threads: har thread apni 1000 keys `x` pe set karta hai, even keys (500) `y` pe badalta hai, phir `i % 4 == 0` wali 250 keys delete karta hai, jo sab `y` thi. Ek thread: 500 `x`, 250 `y`. Chaar threads: `x` = 2000, `y` = 1000, keys = 3000. Ye aggregate join ke baad hi print hota hai, isliye har run mein same.

::: warn
Lock hata ke dekho toh `HashMap` concurrent writes pe corrupt ho sakta hai, aur do `ConcurrentHashMap` ke saath bhi race hai: thread 1 `data.put(k, "y")` karke `dec("x")` se pehle ruka, aur thread 2 ne `COUNT x` padh liya, toh ek key do jagah gini gayi. Jo do structures ek invariant share karte hain, unhe ek lock guard kare.
:::

## Level 2: TTL

::: interview
"Ab keys pe TTL bhi ho sakta hai: `SET k v EX 30` matlab 30 second baad key gayab. Expired key na `GET` mein dikhe, na `COUNT` mein. Bina `EX` ke `SET` ho toh key hamesha rahe."
:::

### Kya badla aur kyun

TTL ka basic (`expiresAt` wali entry, lazy expiry, injected time) [lld-04](#/topic/lld-04) ke worked example jaisa hai, wahan detail mein dekho. Yahan naya sawaal sirf ek hai: **count index expiry ke saath sahi kaise rahe?**

- Value ab `Entry(value, expiresAt)` record hai; `expiresAt == null` matlab TTL nahi. `KvStore` ko constructor mein `Clock` milta hai.
- **Lazy expiry**: `live(key, now)` expired entry mile toh use hata deta hai aur `decrement(value)` karta hai, bilkul delete jaisa. Ye Level 1 ka chautha sync point hai. `get`, `delete` aur `set` (purani value dekhne ke liye) sab `live()` se guzarte hain, isliye expired key pe `SET` nayi key jaisa behave karta hai.
- **Par lazy expiry `COUNT` ke liye kaafi nahi.** Jo key kisi ne padhi hi nahi, wo expire hokar bhi index mein gini ja rahi hai. Do options: `count` pe poora scan (O(n), wahi jo Level 1 mein avoid kiya), ya **expiry min-heap**: har TTL wali entry `(expiresAt, key, entry)` heap mein. `count` pehle `sweep()` chalata hai jo sirf due entries pop karta hai. Har key ek hi baar hatti hai, toh ye amortised O(log n) per expired key hai.
- **Stale heap entries**: key overwrite ya delete hui toh purani `Expiry` heap mein padi rehti hai. Pop pe check: `data.get(key) == x.entry()`. Same object hai tabhi ye abhi wala version hai; warna ignore. Isliye heap se entries hatane ki zaroorat nahi (`PriorityQueue.remove(obj)` O(n) hai).
- `set(key, value)` bina TTL ke naya `Entry(value, null)` banata hai, toh purana TTL apne aap clear. TTL `null`, zero ya negative pe `IllegalArgumentException`.
- Nahi badla: `increment/decrement`, `requireKey/requireValue`, aur `CommandRunner` ka structure (`EX`, `TTL`, `SWEEP` aur demo ke liye `WAIT` ke cases jude).

```java run
import java.time.*;
import java.time.format.DateTimeFormatter;
import java.util.*;

public class Main {

    /** expiresAt == null means "no TTL". A key is gone from expiresAt itself onwards. */
    record Entry(String value, Instant expiresAt) {
        boolean isExpiredAt(Instant now) { return expiresAt != null && !now.isBefore(expiresAt); }
    }

    /** One scheduled expiry. It can go stale when the key is overwritten or deleted. */
    record Expiry(Instant at, String key, Entry entry) {}

    /** Level 2: values carry an optional expiry; the clock is injected. */
    static final class KvStore {
        private final Clock clock;
        private final Map<String, Entry> data = new HashMap<>();
        private final Map<String, Integer> valueCounts = new HashMap<>();
        private final PriorityQueue<Expiry> expiries = new PriorityQueue<>(Comparator.comparing(Expiry::at));

        KvStore(Clock clock) { this.clock = Objects.requireNonNull(clock, "clock"); }

        synchronized void set(String key, String value) {
            put(key, value, null);                  // no TTL: an old TTL on this key is cleared
        }

        synchronized void set(String key, String value, Duration ttl) {
            if (ttl == null || ttl.isZero() || ttl.isNegative())
                throw new IllegalArgumentException("ttl must be positive, got " + ttl);
            put(key, value, clock.instant().plus(ttl));
        }

        synchronized Optional<String> get(String key) {
            requireKey(key);
            Entry e = live(key, clock.instant());
            return e == null ? Optional.empty() : Optional.of(e.value());
        }

        synchronized boolean delete(String key) {
            requireKey(key);
            Entry e = live(key, clock.instant());
            if (e == null) return false;            // missing or already expired
            data.remove(key);
            decrement(e.value());
            return true;
        }

        synchronized int count(String value) {
            requireValue(value);
            sweep();                                // keys nobody read may have expired
            return valueCounts.getOrDefault(value, 0);
        }

        /** The live entry (value + expiry), for the TTL command. Empty if missing or expired. */
        synchronized Optional<Entry> entry(String key) {
            requireKey(key);
            return Optional.ofNullable(live(key, clock.instant()));
        }

        /** Removes every key whose expiry has come. Cost: O(log n) per expired key, each removed once. */
        synchronized int sweep() {
            Instant now = clock.instant();
            int removed = 0;
            while (!expiries.isEmpty() && !now.isBefore(expiries.peek().at())) {
                Expiry x = expiries.poll();
                if (data.get(x.key()) == x.entry()) {   // same object: still the current version of the key
                    data.remove(x.key());
                    decrement(x.entry().value());
                    removed++;
                }
            }
            return removed;
        }

        private void put(String key, String value, Instant expiresAt) {
            requireKey(key);
            requireValue(value);
            Entry old = live(key, clock.instant());
            Entry e = new Entry(value, expiresAt);
            data.put(key, e);
            if (expiresAt != null) expiries.add(new Expiry(expiresAt, key, e));
            if (old != null && old.value().equals(value)) return;
            if (old != null) decrement(old.value());
            increment(value);
        }

        /** Lazy expiry: an expired key found on read is removed with the same index update as a delete. */
        private Entry live(String key, Instant now) {
            Entry e = data.get(key);
            if (e == null || !e.isExpiredAt(now)) return e;
            data.remove(key);
            decrement(e.value());
            return null;
        }

        private void increment(String value) { valueCounts.merge(value, 1, Integer::sum); }

        private void decrement(String value) {
            valueCounts.merge(value, -1, (a, b) -> a + b == 0 ? null : a + b);
        }
    }

    static void requireKey(String key) {
        if (key == null || key.isBlank()) throw new IllegalArgumentException("key is required");
    }

    static void requireValue(String value) {
        if (value == null) throw new IllegalArgumentException("value is required");
    }

    static final class MutableClock extends Clock {
        private volatile Instant now;
        private final ZoneId zone;

        MutableClock(Instant start, ZoneId zone) { this.now = start; this.zone = zone; }

        synchronized void advance(Duration d) { now = now.plus(d); }

        @Override public ZoneId getZone() { return zone; }
        @Override public Clock withZone(ZoneId z) { return new MutableClock(now, z); }
        @Override public Instant instant() { return now; }
    }

    static final ZoneId IST = ZoneId.of("Asia/Kolkata");
    static final DateTimeFormatter TIME = DateTimeFormatter.ofPattern("HH:mm:ss", Locale.ENGLISH);

    /** "SET k v EX 30" sets a 30-second TTL; "WAIT 30" moves the demo clock. */
    static final class CommandRunner {
        private final KvStore store;
        private final MutableClock clock;

        CommandRunner(KvStore store, MutableClock clock) { this.store = store; this.clock = clock; }

        String exec(String line) {
            String[] p = line.trim().split("\\s+");
            try {
                return switch (p[0]) {
                    case "SET" -> {
                        if (p.length == 5 && p[3].equals("EX")) store.set(p[1], p[2], Duration.ofSeconds(Long.parseLong(p[4])));
                        else { args(p, 3); store.set(p[1], p[2]); }
                        yield "OK";
                    }
                    case "GET" -> { args(p, 2); yield store.get(p[1]).orElse("NULL"); }
                    case "DEL" -> { args(p, 2); yield store.delete(p[1]) ? "1" : "0"; }
                    case "COUNT" -> { args(p, 2); yield String.valueOf(store.count(p[1])); }
                    case "TTL" -> {
                        args(p, 2);
                        yield store.entry(p[1])
                                .map(e -> e.expiresAt() == null ? "none"
                                        : Duration.between(clock.instant(), e.expiresAt()).toSeconds() + "s")
                                .orElse("NULL");
                    }
                    case "SWEEP" -> { args(p, 1); yield "removed " + store.sweep(); }
                    case "WAIT" -> {
                        args(p, 2);
                        clock.advance(Duration.ofSeconds(Long.parseLong(p[1])));
                        yield "now " + TIME.format(clock.instant().atZone(IST));
                    }
                    default -> throw new IllegalArgumentException("unknown command " + p[0]);
                };
            } catch (RuntimeException e) {
                return e.getClass().getSimpleName() + " - " + e.getMessage();
            }
        }

        private static void args(String[] p, int n) {
            if (p.length != n) throw new IllegalArgumentException(p[0] + " expects " + (n - 1) + " argument(s)");
        }
    }

    static void run(CommandRunner cli, String... lines) {
        for (String line : lines) System.out.printf("%-18s -> %s%n", line, cli.exec(line));
    }

    public static void main(String[] args) {
        MutableClock clock = new MutableClock(LocalDateTime.parse("2026-12-11T10:00:00").atZone(IST).toInstant(), IST);
        CommandRunner cli = new CommandRunner(new KvStore(clock), clock);

        System.out.println("== Level 1 still works ==");
        run(cli, "SET a 10", "SET b 10", "SET b 20", "COUNT 10", "DEL c", "GET c");

        System.out.println("== TTL: expiry at the exact second ==");
        run(cli, "SET s1 on EX 30", "SET s2 on EX 60", "SET s3 on", "COUNT on", "TTL s1",
                "WAIT 30", "GET s1", "COUNT on", "TTL s2");

        System.out.println("== SET without TTL clears the old TTL ==");
        run(cli, "SET s2 on", "TTL s2", "WAIT 60", "GET s2", "COUNT on");

        System.out.println("== Nobody reads them, count is still right ==");
        run(cli, "SET t1 tmp EX 5", "SET t2 tmp EX 5", "COUNT tmp", "WAIT 5", "COUNT tmp", "SWEEP");

        System.out.println("== Overwrite resets TTL, old heap entry goes stale ==");
        run(cli, "SET k old EX 5", "SET k new EX 100", "WAIT 5", "GET k", "COUNT old", "COUNT new", "SWEEP");

        System.out.println("== Sweep removes untouched keys ==");
        run(cli, "SET u1 x EX 10", "SET u2 x EX 10", "SET u3 x EX 20", "WAIT 10", "SWEEP", "TTL u3");

        System.out.println("== Edge cases ==");
        run(cli, "SET z 1 EX 0", "SET z 1 EX -5", "DEL s1", "TTL nope");
    }
}
```

```output
== Level 1 still works ==
SET a 10           -> OK
SET b 10           -> OK
SET b 20           -> OK
COUNT 10           -> 1
DEL c              -> 0
GET c              -> NULL
== TTL: expiry at the exact second ==
SET s1 on EX 30    -> OK
SET s2 on EX 60    -> OK
SET s3 on          -> OK
COUNT on           -> 3
TTL s1             -> 30s
WAIT 30            -> now 10:00:30
GET s1             -> NULL
COUNT on           -> 2
TTL s2             -> 30s
== SET without TTL clears the old TTL ==
SET s2 on          -> OK
TTL s2             -> none
WAIT 60            -> now 10:01:30
GET s2             -> on
COUNT on           -> 2
== Nobody reads them, count is still right ==
SET t1 tmp EX 5    -> OK
SET t2 tmp EX 5    -> OK
COUNT tmp          -> 2
WAIT 5             -> now 10:01:35
COUNT tmp          -> 0
SWEEP              -> removed 0
== Overwrite resets TTL, old heap entry goes stale ==
SET k old EX 5     -> OK
SET k new EX 100   -> OK
WAIT 5             -> now 10:01:40
GET k              -> new
COUNT old          -> 0
COUNT new          -> 1
SWEEP              -> removed 0
== Sweep removes untouched keys ==
SET u1 x EX 10     -> OK
SET u2 x EX 10     -> OK
SET u3 x EX 20     -> OK
WAIT 10            -> now 10:01:50
SWEEP              -> removed 2
TTL u3             -> 10s
== Edge cases ==
SET z 1 EX 0       -> IllegalArgumentException - ttl must be positive, got PT0S
SET z 1 EX -5      -> IllegalArgumentException - ttl must be positive, got PT-5S
DEL s1             -> 0
TTL nope           -> NULL
```

### Walkthrough

- `s1` 10:00:00 pe `EX 30`, yaani `expiresAt` 10:00:30. Exactly 10:00:30 pe `GET s1` `NULL`: boundary clarifying mein tay hui thi. `COUNT on` 3 se 2.
- `s2` pe 30s bache the; bina `EX` ke `SET s2 on` ke baad `TTL` `none`, aur 60 second baad bhi `s2` zinda.
- `t1`, `t2` kisi ne padhi nahi, phir bhi 10:01:35 pe `COUNT tmp` = 0: `count` ke andar sweep ne dono hata di. Uske baad `SWEEP` ke paas kuch nahi bacha (`removed 0`).
- `k`: pehle `old EX 5`, phir `new EX 100`. 10:01:40 pe purani `Expiry` due hui, `COUNT old` ke sweep ne use pop kiya, identity check fail hua (map mein ab naya `Entry` hai), toh `k` bachi rahi: `GET k` = `new`.
- `u1`, `u2` ko explicit `SWEEP` ne hataya (`removed 2`), `u3` ke 10s bache hain.
- `DEL s1` `0`: expired key missing key jaisi hai.

::: tip
Production mein sweep `count` ke andar ke saath ek background job (`ScheduledExecutorService`) bhi chalata hai, taaki memory un keys se na bhare jinhe koi chhuta hi nahi. Redis jaise caches lazy expiry + periodic sampling karte hain. Round mein `sweep()` method public rakho aur bolo "ise scheduler har second call karega".
:::

## Level 3: transactions

::: interview
"Ab transactions chahiye: `BEGIN`, `COMMIT`, `ROLLBACK`. Transaction ke andar ke changes commit tak store mein nahi jaane chahiye, par transaction ke andar `GET` aur `COUNT` ko apne changes dikhne chahiye. `ROLLBACK` sab discard kare."
:::

### Kya badla aur kyun

1. **Store aur session alag hue.** `KvStore` ab sirf committed data hai: index sync, lazy expiry aur heap sweep ka logic Level 2 jaisa hi hai. Bas `Clock` wahan se nikal ke `KvSession` mein gaya, aur store ke methods "kis moment pe expiry judge karun" ek `Instant now` parameter mein lete hain. Kyun? Transaction ek client ka hai, store sabka. Aur "is operation ke liye abhi kya time hai" ab session decide karta hai (transaction ke andar time freeze hota hai; rule neeche follow-up mein). Client API (`set` with TTL, validation) bhi session pe hai.
2. **`TxLayer`**: transaction ke uncommitted writes, `Map<String, Entry>`. Delete ke liye **tombstone** (`Entry.TOMBSTONE`): map mein key ka na hona matlab "transaction ne ise chhua nahi, store dekho". Delete ko alag se represent na karo toh `GET` store ki purani value dikha dega.
3. **Read path `visible(key)`**:

   | Transaction mein key | Result |
   |---|---|
   | Entry hai | Wahi value |
   | `TOMBSTONE` hai | Absent (`NULL`) |
   | Nahi hai | Store se committed value |

4. **Count inside a transaction = committed count + delta.** Har write pe `before` = write se pehle `visible()` value, `after` = nayi value (tombstone ho toh absent). `delta[before]--`, `delta[after]++`, aur dono same hon toh kuch nahi. Ye Level 1 ke wahi sync points hain, ek level upar. `COUNT` O(1) raha.
5. **Commit** = `store.applyAll(writes)`, ek hi store lock ke andar. Doosra session aadha transaction kabhi nahi dekhta. **Rollback** = layer phenk do: O(1), store ko kabhi chhua hi nahi tha.
6. Transaction ke andar missing key ka `DEL`: `0`, aur tombstone bhi nahi likhte.
7. Bina transaction ke `COMMIT`/`ROLLBACK` pe `NoTransactionException`. `BEGIN` ke andar `BEGIN` abhi `IllegalStateException` (Level 4 ka kaam).

Nahi badla: `Entry` (sirf `TOMBSTONE` constant juda), `Expiry`, store ka poora andar ka logic, `MutableClock`, aur `CommandRunner` (teen naye `case`, aur ek naam taaki do sessions ka output alag dikhe).

### Design choice: change layer ya undo log?

Doosra common design hai **undo log**: writes seedhe store mein karo aur purani values ek log mein rakho; rollback pe log ulta chala ke restore karo. Interviewer pooch sakta hai "ye kyun nahi?"

| | Change layer (hamara) | Undo log |
|---|---|---|
| Doosre sessions uncommitted data dekhte hain? | Nahi | Haan (dirty read), jab tak key-level locks na lagao |
| `COMMIT` cost | O(writes), store lock ke andar | O(1) |
| `ROLLBACK` cost | O(1) | O(writes) |
| `GET` cost | Layer lookup + store | Seedha store |
| `COUNT` | Store index + delta | Store index seedha (rollback pe wapas) |

Classic single-client version mein undo log bhi theek hai aur thoda chhota hai. Hamne layer chuna kyunki clarifying mein "doosre sessions uncommitted data na dekhein" tay hua tha, aur Level 4 mein layers ka stack bahut natural hai. Ye trade-off zor se bolo, choice se zyada reasoning grade hoti hai.

```java run
import java.time.*;
import java.time.format.DateTimeFormatter;
import java.util.*;

public class Main {

    /** expiresAt == null means "no TTL". TOMBSTONE marks a delete inside a transaction. */
    record Entry(String value, Instant expiresAt) {
        static final Entry TOMBSTONE = new Entry(null, null);

        boolean isTombstone() { return this == TOMBSTONE; }
        boolean isExpiredAt(Instant now) { return expiresAt != null && !now.isBefore(expiresAt); }
    }

    record Expiry(Instant at, String key, Entry entry) {}

    static final class NoTransactionException extends RuntimeException {
        NoTransactionException(String op) { super(op + " without an open transaction"); }
    }

    /**
     * Committed data. Same logic as Level 2 (index sync, lazy expiry, heap sweep); the clock moved to the
     * session, so every method now takes the moment to judge expiry at.
     */
    static final class KvStore {
        private final Map<String, Entry> data = new HashMap<>();
        private final Map<String, Integer> valueCounts = new HashMap<>();
        private final PriorityQueue<Expiry> expiries = new PriorityQueue<>(Comparator.comparing(Expiry::at));

        synchronized Entry read(String key, Instant now) { return live(key, now); }

        synchronized void put(String key, Entry e, Instant now) {
            Entry old = live(key, now);
            data.put(key, e);
            if (e.expiresAt() != null) expiries.add(new Expiry(e.expiresAt(), key, e));
            if (old != null && old.value().equals(e.value())) return;
            if (old != null) decrement(old.value());
            increment(e.value());
        }

        synchronized boolean delete(String key, Instant now) {
            Entry e = live(key, now);
            if (e == null) return false;
            data.remove(key);
            decrement(e.value());
            return true;
        }

        synchronized int count(String value, Instant now) {
            sweep(now);
            return valueCounts.getOrDefault(value, 0);
        }

        synchronized int sweep(Instant now) {
            int removed = 0;
            while (!expiries.isEmpty() && !now.isBefore(expiries.peek().at())) {
                Expiry x = expiries.poll();
                if (data.get(x.key()) == x.entry()) {
                    data.remove(x.key());
                    decrement(x.entry().value());
                    removed++;
                }
            }
            return removed;
        }

        /** New in Level 3: a whole transaction lands under one lock, so no reader sees half of it. */
        synchronized void applyAll(Map<String, Entry> writes, Instant now) {
            writes.forEach((key, e) -> {
                if (e.isTombstone()) delete(key, now);
                else put(key, e, now);
            });
        }

        private Entry live(String key, Instant now) {
            Entry e = data.get(key);
            if (e == null || !e.isExpiredAt(now)) return e;
            data.remove(key);
            decrement(e.value());
            return null;
        }

        private void increment(String value) { valueCounts.merge(value, 1, Integer::sum); }

        private void decrement(String value) {
            valueCounts.merge(value, -1, (a, b) -> a + b == 0 ? null : a + b);
        }
    }

    /** The uncommitted writes of one transaction, plus how they change count(value). */
    static final class TxLayer {
        final Map<String, Entry> writes = new LinkedHashMap<>();
        final Map<String, Integer> countDelta = new HashMap<>();

        /** before = the value visible under this layer before the write (null = absent). */
        void record(String key, Entry after, String before) {
            writes.put(key, after);
            String afterValue = after.isTombstone() ? null : after.value();
            if (Objects.equals(before, afterValue)) return;
            if (before != null) countDelta.merge(before, -1, Main::sumOrNull);
            if (afterValue != null) countDelta.merge(afterValue, 1, Main::sumOrNull);
        }

        int delta(String value) { return countDelta.getOrDefault(value, 0); }
    }

    static Integer sumOrNull(Integer a, Integer b) { return a + b == 0 ? null : a + b; }

    /** One client's view: the client API, its open transaction, and the clock. Not shared between threads. */
    static final class KvSession {
        private final KvStore store;
        private final Clock clock;
        private TxLayer tx;           // Level 3: at most one open transaction
        private Instant txTime;       // expiry is judged at BEGIN time while a transaction is open

        KvSession(KvStore store, Clock clock) {
            this.store = Objects.requireNonNull(store, "store");
            this.clock = Objects.requireNonNull(clock, "clock");
        }

        void begin() {
            if (tx != null) throw new IllegalStateException("a transaction is already open");
            tx = new TxLayer();
            txTime = clock.instant();
        }

        void commit() {
            if (tx == null) throw new NoTransactionException("COMMIT");
            TxLayer done = tx;
            tx = null;
            store.applyAll(done.writes, clock.instant());   // real time again from here on
        }

        void rollback() {
            if (tx == null) throw new NoTransactionException("ROLLBACK");
            tx = null;                                       // the store was never touched
        }

        void set(String key, String value) {
            requireKey(key);
            requireValue(value);
            write(key, new Entry(value, null));
        }

        void set(String key, String value, Duration ttl) {
            requireKey(key);
            requireValue(value);
            if (ttl == null || ttl.isZero() || ttl.isNegative())
                throw new IllegalArgumentException("ttl must be positive, got " + ttl);
            write(key, new Entry(value, clock.instant().plus(ttl)));
        }

        Optional<String> get(String key) {
            requireKey(key);
            Entry e = visible(key);
            return e == null ? Optional.empty() : Optional.of(e.value());
        }

        Optional<Entry> entry(String key) {
            requireKey(key);
            return Optional.ofNullable(visible(key));
        }

        boolean delete(String key) {
            requireKey(key);
            if (tx == null) return store.delete(key, now());
            if (visible(key) == null) return false;          // nothing to delete: no tombstone needed
            write(key, Entry.TOMBSTONE);
            return true;
        }

        int count(String value) {
            requireValue(value);
            int committed = store.count(value, now());
            return tx == null ? committed : committed + tx.delta(value);
        }

        Instant now() { return tx == null ? clock.instant() : txTime; }

        private void write(String key, Entry e) {
            if (tx == null) { store.put(key, e, now()); return; }
            Entry before = visible(key);
            tx.record(key, e, before == null ? null : before.value());
        }

        /** The transaction's own write wins (a tombstone means absent); otherwise the committed value. */
        private Entry visible(String key) {
            if (tx != null && tx.writes.containsKey(key)) {
                Entry e = tx.writes.get(key);
                // written after BEGIN with ttl > 0, so it cannot be expired at BEGIN time
                return e.isTombstone() ? null : e;
            }
            return store.read(key, now());
        }
    }

    static void requireKey(String key) {
        if (key == null || key.isBlank()) throw new IllegalArgumentException("key is required");
    }

    static void requireValue(String value) {
        if (value == null) throw new IllegalArgumentException("value is required");
    }

    static final class MutableClock extends Clock {
        private volatile Instant now;
        private final ZoneId zone;

        MutableClock(Instant start, ZoneId zone) { this.now = start; this.zone = zone; }

        synchronized void advance(Duration d) { now = now.plus(d); }

        @Override public ZoneId getZone() { return zone; }
        @Override public Clock withZone(ZoneId z) { return new MutableClock(now, z); }
        @Override public Instant instant() { return now; }
    }

    static final ZoneId IST = ZoneId.of("Asia/Kolkata");
    static final DateTimeFormatter TIME = DateTimeFormatter.ofPattern("HH:mm:ss", Locale.ENGLISH);

    static final class CommandRunner {
        private final String name;
        private final KvSession session;
        private final MutableClock clock;

        CommandRunner(String name, KvSession session, MutableClock clock) {
            this.name = name;
            this.session = session;
            this.clock = clock;
        }

        void run(String... lines) {
            for (String line : lines) System.out.printf("%s> %-16s -> %s%n", name, line, exec(line));
        }

        String exec(String line) {
            String[] p = line.trim().split("\\s+");
            try {
                return switch (p[0]) {
                    case "SET" -> {
                        if (p.length == 5 && p[3].equals("EX")) session.set(p[1], p[2], Duration.ofSeconds(Long.parseLong(p[4])));
                        else { args(p, 3); session.set(p[1], p[2]); }
                        yield "OK";
                    }
                    case "GET" -> { args(p, 2); yield session.get(p[1]).orElse("NULL"); }
                    case "DEL" -> { args(p, 2); yield session.delete(p[1]) ? "1" : "0"; }
                    case "COUNT" -> { args(p, 2); yield String.valueOf(session.count(p[1])); }
                    case "TTL" -> {
                        args(p, 2);
                        yield session.entry(p[1])
                                .map(e -> e.expiresAt() == null ? "none"
                                        : Duration.between(session.now(), e.expiresAt()).toSeconds() + "s")
                                .orElse("NULL");
                    }
                    case "BEGIN" -> { args(p, 1); session.begin(); yield "OK"; }
                    case "COMMIT" -> { args(p, 1); session.commit(); yield "OK"; }
                    case "ROLLBACK" -> { args(p, 1); session.rollback(); yield "OK"; }
                    case "WAIT" -> {
                        args(p, 2);
                        clock.advance(Duration.ofSeconds(Long.parseLong(p[1])));
                        yield "now " + TIME.format(clock.instant().atZone(IST));
                    }
                    default -> throw new IllegalArgumentException("unknown command " + p[0]);
                };
            } catch (RuntimeException e) {
                return e.getClass().getSimpleName() + " - " + e.getMessage();
            }
        }

        private static void args(String[] p, int n) {
            if (p.length != n) throw new IllegalArgumentException(p[0] + " expects " + (n - 1) + " argument(s)");
        }
    }

    public static void main(String[] args) {
        MutableClock clock = new MutableClock(LocalDateTime.parse("2026-12-11T10:00:00").atZone(IST).toInstant(), IST);
        KvStore store = new KvStore();
        CommandRunner a = new CommandRunner("A", new KvSession(store, clock), clock);
        CommandRunner b = new CommandRunner("B", new KvSession(store, clock), clock);

        System.out.println("== Levels 1-2 outside a transaction ==");
        a.run("SET a 10", "SET b 10", "SET t tmp EX 5", "COUNT 10", "WAIT 5", "COUNT tmp");

        System.out.println("== Own writes, tombstones, count inside a transaction ==");
        a.run("BEGIN", "SET a 20", "GET a", "COUNT 10", "COUNT 20",
                "DEL b", "GET b", "DEL b", "COUNT 10", "SET c 10", "COUNT 10");
        b.run("GET a", "COUNT 10");
        a.run("ROLLBACK", "GET a", "GET b", "GET c", "COUNT 10", "COUNT 20");

        System.out.println("== Commit ==");
        a.run("BEGIN", "DEL a", "SET b 30", "SET b 10", "COUNT 30", "COUNT 10", "SET d 40");
        b.run("GET d");
        a.run("COMMIT", "GET a", "GET d", "COUNT 10");
        b.run("GET d", "COUNT 40");

        System.out.println("== TTL inside a transaction: time is frozen at BEGIN ==");
        a.run("SET s on EX 30", "BEGIN", "SET n new EX 10", "WAIT 40", "GET s", "TTL s", "GET n", "COUNT on",
                "COMMIT", "GET s", "GET n", "COUNT on", "COUNT new");

        System.out.println("== Errors ==");
        a.run("COMMIT", "ROLLBACK", "BEGIN", "BEGIN", "ROLLBACK", "SET k v EX 0");
    }
}
```

```output
== Levels 1-2 outside a transaction ==
A> SET a 10         -> OK
A> SET b 10         -> OK
A> SET t tmp EX 5   -> OK
A> COUNT 10         -> 2
A> WAIT 5           -> now 10:00:05
A> COUNT tmp        -> 0
== Own writes, tombstones, count inside a transaction ==
A> BEGIN            -> OK
A> SET a 20         -> OK
A> GET a            -> 20
A> COUNT 10         -> 1
A> COUNT 20         -> 1
A> DEL b            -> 1
A> GET b            -> NULL
A> DEL b            -> 0
A> COUNT 10         -> 0
A> SET c 10         -> OK
A> COUNT 10         -> 1
B> GET a            -> 10
B> COUNT 10         -> 2
A> ROLLBACK         -> OK
A> GET a            -> 10
A> GET b            -> 10
A> GET c            -> NULL
A> COUNT 10         -> 2
A> COUNT 20         -> 0
== Commit ==
A> BEGIN            -> OK
A> DEL a            -> 1
A> SET b 30         -> OK
A> SET b 10         -> OK
A> COUNT 30         -> 0
A> COUNT 10         -> 1
A> SET d 40         -> OK
B> GET d            -> NULL
A> COMMIT           -> OK
A> GET a            -> NULL
A> GET d            -> 40
A> COUNT 10         -> 1
B> GET d            -> 40
B> COUNT 40         -> 1
== TTL inside a transaction: time is frozen at BEGIN ==
A> SET s on EX 30   -> OK
A> BEGIN            -> OK
A> SET n new EX 10  -> OK
A> WAIT 40          -> now 10:00:45
A> GET s            -> on
A> TTL s            -> 30s
A> GET n            -> new
A> COUNT on         -> 1
A> COMMIT           -> OK
A> GET s            -> NULL
A> GET n            -> NULL
A> COUNT on         -> 0
A> COUNT new        -> 0
== Errors ==
A> COMMIT           -> NoTransactionException - COMMIT without an open transaction
A> ROLLBACK         -> NoTransactionException - ROLLBACK without an open transaction
A> BEGIN            -> OK
A> BEGIN            -> IllegalStateException - a transaction is already open
A> ROLLBACK         -> OK
A> SET k v EX 0     -> IllegalArgumentException - ttl must be positive, got PT0S
```

### Walkthrough

- Transaction mein `SET a 20` ke baad `COUNT 10` = 1 aur `COUNT 20` = 1: committed index mein abhi bhi `a = 10` hai, delta `{10: -1, 20: +1}` use theek karta hai.
- `DEL b` tombstone likhta hai: `GET b` `NULL`, aur doosra `DEL b` `0` (transaction ke view mein `b` already gayab hai). `COUNT 10` ab 0, phir `SET c 10` se 1.
- Session B usi waqt `GET a` = 10 aur `COUNT 10` = 2 dekhta hai: uncommitted kuch nahi dikha.
- `ROLLBACK` ke baad sab Level 2 jaisa: `a` = 10, `b` = 10, `c` nahi.
- Doosre transaction mein `SET b 30` phir `SET b 10`: delta `{10: -1, 30: +1}` phir wapas `{}`, isliye `COUNT 30` = 0 aur `COUNT 10` = 1 (sirf `a` ka delete gina). Commit se pehle B ko `d` nahi dikhta, commit ke baad `40`.
- TTL wala block: transaction 10:00:05 pe khula. 10:00:45 pe bhi transaction ke andar `s` zinda hai aur `TTL s` 30s dikhata hai, kyunki transaction ke andar time `BEGIN` pe ruka hai. `COMMIT` ke baad real time wapas: `s` aur transaction mein likhi `n` (10:00:15 pe expire) dono gayab, counts 0. Ye rule neeche detail mein hai.

::: warn
Do classic bugs. (1) Transaction ke andar delete pe `writes.remove(key)`: ab layer mein key nahi, toh `GET` store ki value dikhata hai, jaise delete hua hi nahi. Tombstone chahiye. (2) Delta bhool jaana: `COUNT` transaction ke andar committed numbers dikhata hai, jo apne hi `SET` ke baad galat hai. Demo mein dono ka case print karo.
:::

## Level 4: nested transactions

::: interview
"Transactions nest ho sakte hain: `BEGIN` ke andar `BEGIN`. `ROLLBACK` sirf sabse andar wale ko undo kare. Andar wala `COMMIT` apne parent mein merge ho; store mein data tabhi jaaye jab sabse bahar wala commit ho."
:::

### Kya badla aur kyun

Ek field ka badlav: `TxLayer tx` → `Deque<TxLayer> stack` (top = sabse andar wala transaction). Baaki sab usi se nikalta hai:

- `begin()` = naya layer push. `rollback()` = top pop. `commit()` = top pop; stack khaali ho gaya toh `store.applyAll(...)`, warna naye top mein `absorb(child)`.
- **Reads top-down**: `visible()` layers ko upar se neeche chalta hai; jis pehle layer ne key chhui wahi decide karta hai (tombstone = absent). Koi nahi toh store.
- **Har layer ka delta apne neeche wale view ke relative hai**, kyunki `before` `visible()` se aata hai jo saare layers dekhta hai. Isliye `COUNT` = committed count + Σ layer deltas.
- **Inner commit ka merge**: `writes.putAll(child.writes)` (child jeeta), aur deltas seedha jud jaate hain. Kyun sahi hai: child ka delta parent ke view ke relative tha, parent ka delta store ke relative; dono ka jod store ke relative hai.
- `txTime` sirf sabse bahar wale `BEGIN` pe set hota hai; andar ke `BEGIN` usi frozen time pe chalte hain.

Nahi badla: `KvStore` (ek line bhi nahi), `Entry`, `Expiry`, `TxLayer.record`, validation, aur `CommandRunner` (bas `BEGIN/COMMIT/ROLLBACK` ab `depth N` print karte hain). Level 3 ka single transaction ab "depth 1 ka stack" hai.

### Cost

| Operation | Cost (d = depth) |
|---|---|
| `GET` | O(d) map lookups + ek store read |
| `SET` / `DEL` | O(d) (`before` ke liye) + O(1) |
| `COUNT` | O(d): har layer ka delta jodo |
| `BEGIN` / `ROLLBACK` | O(1) |
| Inner `COMMIT` | O(child layer ka size) |
| Outermost `COMMIT` | O(writes × log n) store lock ke andar (heap insert) |
| Memory | Har layer sirf apni chhui hui keys |

Depth aam taur pe 2–3 hoti hai, toh O(d) theek hai. Interviewer `COUNT` ko O(1) maange toh session mein ek **running total** delta map rakho: har write pe usme bhi jodo, aur `ROLLBACK` pe popped layer ka delta usme se ghata do. `COUNT` O(1), `ROLLBACK` O(us layer ke distinct values):

```java nocheck
int count(String value) { return store.count(value, now()) + total.getOrDefault(value, 0); }

int rollback() {
    TxLayer gone = stack.pop();
    gone.countDelta.forEach((v, d) -> total.merge(v, -d, Main::sumOrNull));   // undo just this layer
    return stack.size();
}
// inner COMMIT: total does not change, the child's delta simply moves into the parent
```

```java run
import java.time.*;
import java.time.format.DateTimeFormatter;
import java.util.*;

public class Main {

    /** expiresAt == null means "no TTL". TOMBSTONE marks a delete inside a transaction. */
    record Entry(String value, Instant expiresAt) {
        static final Entry TOMBSTONE = new Entry(null, null);

        boolean isTombstone() { return this == TOMBSTONE; }
        boolean isExpiredAt(Instant now) { return expiresAt != null && !now.isBefore(expiresAt); }
    }

    record Expiry(Instant at, String key, Entry entry) {}

    static final class NoTransactionException extends RuntimeException {
        NoTransactionException(String op) { super(op + " without an open transaction"); }
    }

    /**
     * Committed data. Same logic as Level 2 (index sync, lazy expiry, heap sweep); the clock moved to the
     * session, so every method now takes the moment to judge expiry at.
     */
    static final class KvStore {
        private final Map<String, Entry> data = new HashMap<>();
        private final Map<String, Integer> valueCounts = new HashMap<>();
        private final PriorityQueue<Expiry> expiries = new PriorityQueue<>(Comparator.comparing(Expiry::at));

        synchronized Entry read(String key, Instant now) { return live(key, now); }

        synchronized void put(String key, Entry e, Instant now) {
            Entry old = live(key, now);
            data.put(key, e);
            if (e.expiresAt() != null) expiries.add(new Expiry(e.expiresAt(), key, e));
            if (old != null && old.value().equals(e.value())) return;
            if (old != null) decrement(old.value());
            increment(e.value());
        }

        synchronized boolean delete(String key, Instant now) {
            Entry e = live(key, now);
            if (e == null) return false;
            data.remove(key);
            decrement(e.value());
            return true;
        }

        synchronized int count(String value, Instant now) {
            sweep(now);
            return valueCounts.getOrDefault(value, 0);
        }

        synchronized int sweep(Instant now) {
            int removed = 0;
            while (!expiries.isEmpty() && !now.isBefore(expiries.peek().at())) {
                Expiry x = expiries.poll();
                if (data.get(x.key()) == x.entry()) {
                    data.remove(x.key());
                    decrement(x.entry().value());
                    removed++;
                }
            }
            return removed;
        }

        /** New in Level 3: a whole transaction lands under one lock, so no reader sees half of it. */
        synchronized void applyAll(Map<String, Entry> writes, Instant now) {
            writes.forEach((key, e) -> {
                if (e.isTombstone()) delete(key, now);
                else put(key, e, now);
            });
        }

        private Entry live(String key, Instant now) {
            Entry e = data.get(key);
            if (e == null || !e.isExpiredAt(now)) return e;
            data.remove(key);
            decrement(e.value());
            return null;
        }

        private void increment(String value) { valueCounts.merge(value, 1, Integer::sum); }

        private void decrement(String value) {
            valueCounts.merge(value, -1, (a, b) -> a + b == 0 ? null : a + b);
        }
    }

    /** The uncommitted writes of one transaction, plus how they change count(value). */
    static final class TxLayer {
        final Map<String, Entry> writes = new LinkedHashMap<>();
        final Map<String, Integer> countDelta = new HashMap<>();

        /** before = the value visible under this layer before the write (null = absent). */
        void record(String key, Entry after, String before) {
            writes.put(key, after);
            String afterValue = after.isTombstone() ? null : after.value();
            if (Objects.equals(before, afterValue)) return;
            if (before != null) countDelta.merge(before, -1, Main::sumOrNull);
            if (afterValue != null) countDelta.merge(afterValue, 1, Main::sumOrNull);
        }

        int delta(String value) { return countDelta.getOrDefault(value, 0); }

        /** Inner COMMIT: the child's writes win, and its delta was relative to this layer, so deltas add up. */
        void absorb(TxLayer child) {
            writes.putAll(child.writes);
            child.countDelta.forEach((value, d) -> countDelta.merge(value, d, Main::sumOrNull));
        }
    }

    static Integer sumOrNull(Integer a, Integer b) { return a + b == 0 ? null : a + b; }

    /** One client's view: the client API, its transaction stack, and the clock. Not shared between threads. */
    static final class KvSession {
        private final KvStore store;
        private final Clock clock;
        private final Deque<TxLayer> stack = new ArrayDeque<>();   // top = innermost transaction
        private Instant txTime;       // expiry is judged at the outermost BEGIN while any transaction is open

        KvSession(KvStore store, Clock clock) {
            this.store = Objects.requireNonNull(store, "store");
            this.clock = Objects.requireNonNull(clock, "clock");
        }

        int begin() {
            if (stack.isEmpty()) txTime = clock.instant();
            stack.push(new TxLayer());
            return stack.size();
        }

        int commit() {
            if (stack.isEmpty()) throw new NoTransactionException("COMMIT");
            TxLayer done = stack.pop();
            if (stack.isEmpty()) store.applyAll(done.writes, clock.instant());   // only the outermost touches the store
            else stack.peek().absorb(done);                                     // inner: merge into the parent
            return stack.size();
        }

        int rollback() {
            if (stack.isEmpty()) throw new NoTransactionException("ROLLBACK");
            stack.pop();                                     // only the innermost layer is thrown away
            return stack.size();
        }

        int depth() { return stack.size(); }

        void set(String key, String value) {
            requireKey(key);
            requireValue(value);
            write(key, new Entry(value, null));
        }

        void set(String key, String value, Duration ttl) {
            requireKey(key);
            requireValue(value);
            if (ttl == null || ttl.isZero() || ttl.isNegative())
                throw new IllegalArgumentException("ttl must be positive, got " + ttl);
            write(key, new Entry(value, clock.instant().plus(ttl)));
        }

        Optional<String> get(String key) {
            requireKey(key);
            Entry e = visible(key);
            return e == null ? Optional.empty() : Optional.of(e.value());
        }

        Optional<Entry> entry(String key) {
            requireKey(key);
            return Optional.ofNullable(visible(key));
        }

        boolean delete(String key) {
            requireKey(key);
            if (stack.isEmpty()) return store.delete(key, now());
            if (visible(key) == null) return false;          // nothing to delete: no tombstone needed
            write(key, Entry.TOMBSTONE);
            return true;
        }

        int count(String value) {
            requireValue(value);
            int total = store.count(value, now());
            for (TxLayer layer : stack) total += layer.delta(value);    // O(depth)
            return total;
        }

        Instant now() { return stack.isEmpty() ? clock.instant() : txTime; }

        private void write(String key, Entry e) {
            if (stack.isEmpty()) { store.put(key, e, now()); return; }
            Entry before = visible(key);
            stack.peek().record(key, e, before == null ? null : before.value());
        }

        /** Walk the layers top-down: the first one that touched the key decides; else the committed value. */
        private Entry visible(String key) {
            for (TxLayer layer : stack) {
                Entry e = layer.writes.get(key);
                // written after the outermost BEGIN with ttl > 0, so it cannot be expired at BEGIN time
                if (e != null) return e.isTombstone() ? null : e;
            }
            return store.read(key, now());
        }
    }

    static void requireKey(String key) {
        if (key == null || key.isBlank()) throw new IllegalArgumentException("key is required");
    }

    static void requireValue(String value) {
        if (value == null) throw new IllegalArgumentException("value is required");
    }

    static final class MutableClock extends Clock {
        private volatile Instant now;
        private final ZoneId zone;

        MutableClock(Instant start, ZoneId zone) { this.now = start; this.zone = zone; }

        synchronized void advance(Duration d) { now = now.plus(d); }

        @Override public ZoneId getZone() { return zone; }
        @Override public Clock withZone(ZoneId z) { return new MutableClock(now, z); }
        @Override public Instant instant() { return now; }
    }

    static final ZoneId IST = ZoneId.of("Asia/Kolkata");
    static final DateTimeFormatter TIME = DateTimeFormatter.ofPattern("HH:mm:ss", Locale.ENGLISH);

    static final class CommandRunner {
        private final String name;
        private final KvSession session;
        private final MutableClock clock;

        CommandRunner(String name, KvSession session, MutableClock clock) {
            this.name = name;
            this.session = session;
            this.clock = clock;
        }

        void run(String... lines) {
            for (String line : lines) System.out.printf("%s> %-16s -> %s%n", name, line, exec(line));
        }

        String exec(String line) {
            String[] p = line.trim().split("\\s+");
            try {
                return switch (p[0]) {
                    case "SET" -> {
                        if (p.length == 5 && p[3].equals("EX")) session.set(p[1], p[2], Duration.ofSeconds(Long.parseLong(p[4])));
                        else { args(p, 3); session.set(p[1], p[2]); }
                        yield "OK";
                    }
                    case "GET" -> { args(p, 2); yield session.get(p[1]).orElse("NULL"); }
                    case "DEL" -> { args(p, 2); yield session.delete(p[1]) ? "1" : "0"; }
                    case "COUNT" -> { args(p, 2); yield String.valueOf(session.count(p[1])); }
                    case "TTL" -> {
                        args(p, 2);
                        yield session.entry(p[1])
                                .map(e -> e.expiresAt() == null ? "none"
                                        : Duration.between(session.now(), e.expiresAt()).toSeconds() + "s")
                                .orElse("NULL");
                    }
                    case "BEGIN" -> { args(p, 1); yield "depth " + session.begin(); }
                    case "COMMIT" -> { args(p, 1); yield "depth " + session.commit(); }
                    case "ROLLBACK" -> { args(p, 1); yield "depth " + session.rollback(); }
                    case "WAIT" -> {
                        args(p, 2);
                        clock.advance(Duration.ofSeconds(Long.parseLong(p[1])));
                        yield "now " + TIME.format(clock.instant().atZone(IST));
                    }
                    default -> throw new IllegalArgumentException("unknown command " + p[0]);
                };
            } catch (RuntimeException e) {
                return e.getClass().getSimpleName() + " - " + e.getMessage();
            }
        }

        private static void args(String[] p, int n) {
            if (p.length != n) throw new IllegalArgumentException(p[0] + " expects " + (n - 1) + " argument(s)");
        }
    }

    public static void main(String[] args) throws InterruptedException {
        MutableClock clock = new MutableClock(LocalDateTime.parse("2026-12-11T10:00:00").atZone(IST).toInstant(), IST);
        KvStore store = new KvStore();
        CommandRunner a = new CommandRunner("A", new KvSession(store, clock), clock);
        CommandRunner b = new CommandRunner("B", new KvSession(store, clock), clock);

        System.out.println("== Levels 1-3 still work ==");
        a.run("SET a 10", "SET t tmp EX 5", "WAIT 5", "COUNT tmp", "BEGIN", "DEL a", "GET a", "ROLLBACK", "GET a");

        System.out.println("== Rollback undoes only the innermost ==");
        a.run("BEGIN", "SET a 20", "BEGIN", "SET a 30", "GET a", "COUNT 10", "COUNT 20", "COUNT 30",
                "ROLLBACK", "GET a", "COUNT 20", "COUNT 30");

        System.out.println("== Inner commits merge; the outer rollback still discards them ==");
        a.run("BEGIN", "DEL a", "GET a", "COUNT 20", "BEGIN", "SET a 40", "SET e 40", "COUNT 40",
                "COMMIT", "GET a", "COMMIT", "COUNT 40", "COUNT 20");
        b.run("GET a");
        a.run("ROLLBACK", "GET a", "GET e", "COUNT 10", "COUNT 40");

        System.out.println("== Only the outermost commit reaches the store ==");
        a.run("BEGIN", "SET x 1", "BEGIN", "SET y 1", "DEL a", "COUNT 1", "COMMIT");
        b.run("GET y", "GET a");
        a.run("COMMIT");
        b.run("GET y", "GET a", "COUNT 1");

        System.out.println("== TTL inside nested transactions ==");
        a.run("SET s on EX 30", "BEGIN", "WAIT 40", "BEGIN", "GET s", "DEL s", "COUNT on",
                "ROLLBACK", "GET s", "COUNT on", "COMMIT", "GET s", "COUNT on");

        System.out.println("== Errors ==");
        a.run("COMMIT", "ROLLBACK", "SET k v EX -1", "GET");

        System.out.println("== 4 threads, one session each, nested transactions ==");
        KvStore shared = new KvStore();
        List<Thread> threads = new ArrayList<>();
        for (int t = 0; t < 4; t++) {
            int id = t;
            threads.add(Thread.ofPlatform().start(() -> {
                KvSession s = new KvSession(shared, clock);
                s.begin();
                for (int i = 0; i < 500; i++) s.set("t" + id + "-" + i, "x");
                s.begin();
                for (int i = 0; i < 500; i += 2) s.set("t" + id + "-" + i, "y");
                s.commit();                                   // merged into the outer transaction
                s.begin();
                for (int i = 0; i < 500; i += 5) s.delete("t" + id + "-" + i);
                s.rollback();                                 // these deletes never happen
                s.commit();                                   // one atomic applyAll per thread
            }));
        }
        for (Thread th : threads) th.join();
        KvSession check = new KvSession(shared, clock);
        System.out.println("count(x)=" + check.count("x") + " count(y)=" + check.count("y"));
    }
}
```

```output
== Levels 1-3 still work ==
A> SET a 10         -> OK
A> SET t tmp EX 5   -> OK
A> WAIT 5           -> now 10:00:05
A> COUNT tmp        -> 0
A> BEGIN            -> depth 1
A> DEL a            -> 1
A> GET a            -> NULL
A> ROLLBACK         -> depth 0
A> GET a            -> 10
== Rollback undoes only the innermost ==
A> BEGIN            -> depth 1
A> SET a 20         -> OK
A> BEGIN            -> depth 2
A> SET a 30         -> OK
A> GET a            -> 30
A> COUNT 10         -> 0
A> COUNT 20         -> 0
A> COUNT 30         -> 1
A> ROLLBACK         -> depth 1
A> GET a            -> 20
A> COUNT 20         -> 1
A> COUNT 30         -> 0
== Inner commits merge; the outer rollback still discards them ==
A> BEGIN            -> depth 2
A> DEL a            -> 1
A> GET a            -> NULL
A> COUNT 20         -> 0
A> BEGIN            -> depth 3
A> SET a 40         -> OK
A> SET e 40         -> OK
A> COUNT 40         -> 2
A> COMMIT           -> depth 2
A> GET a            -> 40
A> COMMIT           -> depth 1
A> COUNT 40         -> 2
A> COUNT 20         -> 0
B> GET a            -> 10
A> ROLLBACK         -> depth 0
A> GET a            -> 10
A> GET e            -> NULL
A> COUNT 10         -> 1
A> COUNT 40         -> 0
== Only the outermost commit reaches the store ==
A> BEGIN            -> depth 1
A> SET x 1          -> OK
A> BEGIN            -> depth 2
A> SET y 1          -> OK
A> DEL a            -> 1
A> COUNT 1          -> 2
A> COMMIT           -> depth 1
B> GET y            -> NULL
B> GET a            -> 10
A> COMMIT           -> depth 0
B> GET y            -> 1
B> GET a            -> NULL
B> COUNT 1          -> 2
== TTL inside nested transactions ==
A> SET s on EX 30   -> OK
A> BEGIN            -> depth 1
A> WAIT 40          -> now 10:00:45
A> BEGIN            -> depth 2
A> GET s            -> on
A> DEL s            -> 1
A> COUNT on         -> 0
A> ROLLBACK         -> depth 1
A> GET s            -> on
A> COUNT on         -> 1
A> COMMIT           -> depth 0
A> GET s            -> NULL
A> COUNT on         -> 0
== Errors ==
A> COMMIT           -> NoTransactionException - COMMIT without an open transaction
A> ROLLBACK         -> NoTransactionException - ROLLBACK without an open transaction
A> SET k v EX -1    -> IllegalArgumentException - ttl must be positive, got PT-1S
A> GET              -> IllegalArgumentException - GET expects 1 argument(s)
== 4 threads, one session each, nested transactions ==
count(x)=1000 count(y)=1000
```

### Walkthrough

- Depth 2 pe `SET a 30`: `COUNT 10` = 1 - 1 (layer 1) = 0, `COUNT 20` = 0 + 1 - 1 = 0, `COUNT 30` = 1. Inner `ROLLBACK` ke baad layer 1 wapas: `a` = 20.
- Teesre block mein depth 3 ne `a = 40`, `e = 40` likha aur commit kiya: wo depth 2 mein merge hua, tombstone ko `a = 40` ne override kiya. Phir depth 2 commit hua depth 1 mein. Do commits ke baad bhi B ko `a` = 10 dikhta hai, aur outer `ROLLBACK` ne sab phenk diya: `a` = 10, `e` `NULL`, `COUNT 40` = 0. **Inner commit durable nahi hai**; wo sirf parent ka hissa ban jaata hai.
- Chautha block: inner `COMMIT` (depth 1) ke baad bhi B ko `y` `NULL` aur `a` = 10 dikhte hain. Sirf outermost `COMMIT` pe store badla: `y` = 1, `a` delete, `COUNT 1` = 2.
- TTL block: `s` 10:00:35 pe expire hoti hai. Transaction 10:00:05 pe khula, isliye 10:00:45 pe depth 2 mein `GET s` = `on`. Inner `DEL s` + `ROLLBACK` ke baad `s` wapas `on`, `COUNT on` = 1. Outer `COMMIT` ke baad real time: `s` gayab.
- Threads: har thread ki apni session. Har thread 500 keys `x` pe, even 250 ko inner transaction mein `y` (commit, merge), `i % 5 == 0` wale 100 deletes inner transaction mein (rollback, kabhi nahi hue). Ek thread: 250 `x`, 250 `y`; chaar threads: 1000 aur 1000. Har outer commit ek `applyAll` hai, store lock ke andar.

::: tip
Agar clarifying mein pata chala ki `COMMIT` saare transactions band karta hai, toh bas `while (!stack.isEmpty()) commit();`. Design wahi rehta hai; isliye ye sawaal shuru mein poochna sasta hai aur baad mein pata chalna mehenga nahi.
:::

## Follow-up: TTL inside a transaction

::: interview
"Transaction khula hai, aur beech mein ek key ka TTL khatam ho gaya jo transaction ne padhi ya badli thi. Ab transaction ko wo key dikhni chahiye ya nahi? `COUNT` ka kya?"
:::

Do sensible rules hain. Ek chuno, bolo, aur demo mein dikhao.

| Scenario | Rule A: real time har jagah | Rule B: time outermost `BEGIN` pe freeze (hamara) |
|---|---|---|
| Key `BEGIN` pe zinda, transaction ke beech expire | Transaction ke andar bhi gayab | Transaction ke liye zinda; `COMMIT/ROLLBACK` ke baad gayab |
| Transaction ne `SET k v EX 10` kiya, commit 40s baad | Transaction ke andar 10s baad gayab | Transaction ke andar zinda; commit ke baad turant expired |
| Transaction ke andar `COUNT` | Delta stale ho jaata hai (neeche) | Delta sahi rehta hai |
| Lamba transaction | Hamesha fresh data | Purana "snapshot" dikhta hai |

**Rule A mein count kyun toot-ta hai**: store mein `s = on` (TTL), transaction ne `SET s off` kiya, delta `{on: -1, off: +1}`. Ab store wala `s` expire hua, committed `count(on)` 1 se 0. Transaction ka `COUNT on` = 0 - 1 = **-1**. Delta us committed value ke relative tha jo ab badal gayi. Theek karne ke liye ya toh har `COUNT` pe saari touched keys ka contribution dobara gino (O(touched keys)), ya store har expiry pe open transactions ko batata hai (listener). Dono mehenge aur complex hain.

**Hamara rule (B)**: transaction ke andar expiry outermost `BEGIN` ke moment pe judge hoti hai (`KvSession.now()` = `txTime`). Isse:

- Transaction ke touched keys ki committed value uske neeche nahi badalti (ek session ke andar), toh delta sahi rehta hai.
- Transaction mein likhi TTL entry ka `expiresAt` = command ka real time + TTL, jo `txTime` se hamesha baad hai, toh transaction ke andar expire nahi ho sakti. Isliye `visible()` layer entries pe expiry check nahi karta (code mein comment hai).
- `COMMIT` real time pe hota hai (`applyAll(..., clock.instant())`). Jo key transaction ke andar zinda thi par ab expired hai, wo commit ke turant baad gayab: Level 3 demo mein `n`, Level 4 demo mein `s`.

Ye wahi soch hai jo snapshot isolation mein hai: transaction duniya ko apne start ke moment jaisa dekhta hai. Keemat: lamba transaction purana data dekhta hai, isliye production mein transaction pe ek timeout rakho (jaise 30s ke baad auto-rollback).

::: warn
Ek imaandaar caveat bolo: Rule B ek session ke andar poora sahi hai. Agar session B real time pe ek key padh ke (lazy expiry) ya sweep karke use store se hata de, jo A ke open transaction ke liye abhi zinda thi aur A ne use chhua tha, toh A ka delta phir stale ho sakta hai. Hamare demo mein aisa interleaving nahi hai (threads alag keys pe, bina TTL ke). Asli fix MVCC hai: purane versions tab tak rakho jab tak sabse purana open snapshot unhe dekh sakta hai (scale section, point 2).
:::

## What the interviewer grades

| Kya dekhte hain | Strong signal | Weak signal |
|---|---|---|
| Clarifying | `NULL` format, count frequency, nested `COMMIT` ka matlab, TTL boundary pooche | Seedha code, baad mein "commit sab band karta hai?" pe rewrite |
| Count index | Teeno sync points sahi, zero entries hatana, ek lock dono maps pe | O(n) scan, ya same-value overwrite pe double count |
| TTL + count | Lazy expiry pe decrement, untouched keys ke liye heap sweep, stale heap entries handle | Expired keys `COUNT` mein dikhti rahi |
| Transactions | Tombstone, delta se `COUNT`, rollback O(1), commit atomic | Delete pe `remove`, count transaction mein galat, rollback mein store restore karna bhool gaye |
| Nesting | Stack of layers, reads top-down, inner commit merge, deltas add | Har `BEGIN` pe poore store ki copy |
| Absorbing change | Level 4 = ek field `TxLayer` → `Deque<TxLayer>`; store untouched | Har level pe store ka rewrite |
| Edge cases | `COMMIT` bina `BEGIN`, missing key `DEL`, TTL 0/negative, inner commit + outer rollback | Sirf happy path |
| Communication | Layer vs undo log trade-off, TTL-in-transaction rule khud bola | Chup-chaap typing, poochne pe "pata nahi" |

## Common mistakes

- `count(value)` ko har baar scan karna, jabki pehle hi pata tha ki wo baar-baar call hoga.
- Same value ke overwrite pe count badhana, ya alag value pe purani value ka count na ghatana.
- Missing key ke `DEL` pe `dec(null)`: NPE ya negative count.
- `get` se `null` lautana aur caller ko `"NULL"` string se compare karte chhodna. `Optional` lautao, `NULL` sirf printer ka kaam.
- Lazy expiry pe key hata dena par index ka `decrement` bhool jaana; ya sirf lazy expiry rakhna, jisse untouched expired keys `COUNT` mein gini jaati rahein.
- Expiry heap mein overwrite ke baad purani entry ko current maan lena (identity check ke bina naya value delete ho jaata hai).
- Transaction ke andar delete ko `writes.remove(key)` se karna, tombstone ke bina.
- Har `BEGIN` pe poore store ki deep copy: O(n) per transaction, aur nested mein memory phat jaati hai.
- Inner `COMMIT` pe seedha store mein likh dena; outer `ROLLBACK` phir use undo nahi kar pata.
- `COMMIT`/`ROLLBACK` bina open transaction ke silently ignore karna, ya stack khaali hone pe `NoSuchElementException` ko user tak leak karna.

## Scale follow-up: persistence, isolation, replication

::: interview
"Ye store ab production mein hai: process restart pe data nahi jaana chahiye, bahut saare clients ek saath transactions chalayenge, aur data teen machines pe replicate hoga. Kya badlega?"
:::

1. **Persistence: write-ahead log + snapshots.** Har outermost `COMMIT` ek log record hai (us transaction ke saare writes ek saath, ek checksum ke saath), aur store tabhi badle jab record disk pe aa jaaye (`fsync` har commit pe, ya har 1s pe group commit: durability vs throughput). Restart pe snapshot load karo aur uske baad ka log replay. Periodically snapshot lo aur purana log truncate. Change layers yahan bhi jeet-te hain: rollback disk ko kabhi nahi chhuta. TTL log mein absolute `expiresAt` ke roop mein jaata hai, "30s" ke roop mein nahi. LSM tree ka memtable + WAL isi pattern pe hai: [B-tree vs LSM tree](#/topic/hld-09).
2. **Global lock ki jagah MVCC / snapshot isolation.** Har key ke versions `(commitTs, value)` ke saath rakho. Transaction `BEGIN` pe ek snapshot timestamp leta hai aur usse purane latest versions padhta hai; writes hamare layers jaise buffer hote hain. Commit pe check: kisi aur ne snapshot ke baad same key commit ki? Toh abort (first-committer-wins). Purane versions tab GC hote hain jab sabse purana open snapshot unhe dekh nahi sakta, aur yahi TTL-in-transaction wala caveat bhi solve karta hai. Isolation levels aur anomalies: [sql-14](#/topic/sql-14), locks aur deadlocks: [sql-15](#/topic/sql-15).
3. **Sharding.** Keys ko [consistent hashing](#/topic/hld-12) se shards pe baanto ([sharding](#/topic/hld-11)). `COUNT value` ab scatter-gather hai: har shard apna index count deta hai, coordinator jodta hai. Ek transaction kai shards chhue toh atomic commit ke liye 2PC chahiye, ya design aisa rakho ki ek transaction ek shard pe rahe (hash tags): [2PC vs Saga](#/topic/hld-16).
4. **Replication aur expiry.** Leader-follower: followers leader ka log same order mein apply karte hain ([replication](#/topic/hld-10)). Expiry sirf leader karta hai aur `DEL` replicate karta hai; follower apni clock se expired key ko read pe `NULL` dikhata hai par khud delete nahi karta. Warna clock skew ki wajah se replicas alag data dikhayenge. Detail [Distributed Cache](#/topic/hld-d04) design mein.
5. **Eviction aur memory.** In-memory store ki memory limit hoti hai: TTL ke saath LRU/LFU eviction ([caching](#/topic/hld-13), [LRU Cache](#/topic/lld-m09)). Expiry sweep ek baar mein sab nahi, time-boxed batches mein, taaki latency spike na aaye.
6. **Consistency ka choice.** Replicas se reads stale ho sakte hain; transactions wale clients ko leader se padhwao, ya quorum reads. Ye [CAP/PACELC](#/topic/hld-14) aur [quorum](#/topic/hld-15) ka sawaal hai; poora design [Distributed Key-Value Store](#/topic/hld-d03) mein.

## Quick recap

- Pehle poocho: `NULL` format, `COUNT` kitni baar, nested `COMMIT` ka matlab, TTL boundary, concurrency model.
- `COUNT` O(1): value → count index, ek lock ke peeche. Sync points: same-value overwrite (kuch nahi), alag value (`dec old`, `inc new`), missing key delete (kuch nahi), expiry (delete jaisa).
- TTL: lazy expiry `get` ke liye, expiry min-heap + sweep `COUNT` ke liye; stale heap entries identity check se skip.
- Transactions: store committed data hai, session client ka view. Layer mein writes + tombstones; reads layer phir store.
- `COUNT` inside a transaction = committed count + delta, jo har write pe `before → after` se update hota hai.
- Nested: `Deque<TxLayer>`. Reads top-down, rollback = pop, inner commit = merge (writes `putAll`, deltas jodo), sirf outermost commit store mein.
- Layer vs undo log: layer = no dirty reads + O(1) rollback; undo log = O(1) commit + dirty reads.
- TTL inside a transaction: time outermost `BEGIN` pe freeze, taaki deltas sahi rahein; commit ke baad real time.
- Scale: WAL + snapshots, MVCC, sharding + scatter-gather count, leader-only expiry.

::: card
@q `count(value)` O(1) kaise banaya, aur index kin points pe update hota hai?
@a Ek `value → count` map jo `data` ke saath ek hi lock mein update hota hai. Nayi key: `inc(new)`. Same value overwrite: kuch nahi. Alag value: `dec(old)`, `inc(new)`. Existing delete: `dec(old)`. Missing key delete: kuch nahi. Level 2 se expiry bhi delete jaisa `dec` karti hai. Count 0 ho toh entry hata do.
:::

::: card
@q `get` `null` kyun nahi lautata?
@a `null` callers tak leak hota hai aur NPE ya `"NULL"` string se confusion banata hai. API `Optional<String>` deti hai; `NULL` sirf command output ka format hai jo `CommandRunner` print karta hai.
:::

::: card
@q `data` aur `valueCounts` ke liye do `ConcurrentHashMap` kaafi kyun nahi?
@a Har map alag se thread-safe hai, pair nahi. Ek `SET` dono badalta hai; beech mein koi `COUNT` padhe toh ek key do values mein gini ja sakti hai. Jo structures ek invariant share karte hain, unhe ek lock guard kare.
:::

::: card
@q Lazy expiry ke saath `COUNT` sahi kaise rakha?
@a Lazy expiry sirf padhi gayi keys hatati hai, toh untouched expired keys index mein reh jaati hain. Har TTL entry ek min-heap mein `(expiresAt, key, entry)`; `COUNT` pehle `sweep()` chalata hai jo due entries pop karke hatata hai aur `dec` karta hai. Har key ek baar hatti hai: amortised O(log n).
:::

::: card
@q Expiry heap mein stale entries ka kya karte ho?
@a Overwrite ya delete pe heap se kuch nahi hatate (`PriorityQueue.remove` O(n) hai). Pop pe check: `data.get(key) == x.entry()`. Same object ho tabhi wo current version hai, warna ignore.
:::

::: card
@q Transaction ke andar delete ke liye tombstone kyun chahiye?
@a Layer mein key ka na hona matlab "transaction ne chhua nahi, store dekho". Delete ko `remove` se karo toh `GET` store ki purani value dikhata hai. Tombstone bolta hai "is transaction ke liye key gayab hai", aur commit pe wo store delete ban jaata hai.
:::

::: card
@q Transaction ke andar `COUNT` kaise nikaala?
@a Committed count + layer ka delta. Har write pe `before` (write se pehle visible value) aur `after` dekho: `delta[before]--`, `delta[after]++`, same ho toh kuch nahi. O(1), aur rollback pe delta layer ke saath hi phenk diya jaata hai.
:::

::: card
@q Change layer vs undo log?
@a Layer: writes alag map mein, store commit pe badalta hai. Dirty reads nahi, rollback O(1), commit O(writes). Undo log: seedha store mein likho, purani values log mein; commit O(1), rollback O(writes), par doosre sessions uncommitted data dekhte hain jab tak locks na ho.
:::

::: card
@q Nested transactions ka design ek line mein?
@a `Deque<TxLayer>`: `BEGIN` push, `ROLLBACK` pop, inner `COMMIT` = pop + parent mein merge (writes `putAll`, deltas jodo), outermost `COMMIT` = store mein `applyAll`. Reads top-down, pehla layer jisne key chhui wahi jeet-ta hai.
:::

::: card
@q Inner commit pe deltas seedha kyun jud jaate hain?
@a Child ka delta parent ke view ke relative tha, parent ka delta store ke relative. Child ke changes parent ke view pe lagao toh dono ka jod store ke relative delta hai. Isliye merge O(child size) hai.
:::

::: card
@q Transaction ke beech key expire ho jaaye toh? Tumhara rule?
@a Transaction ke andar expiry outermost `BEGIN` ke time pe judge hoti hai, toh `BEGIN` pe zinda key transaction ke liye zinda rehti hai; commit/rollback ke baad real time wapas. Isse delta sahi rehta hai. Real-time rule mein committed value neeche badal jaati hai aur `COUNT` -1 tak ja sakta hai. Lambe transactions ke liye timeout.
:::

::: card
@q Production KV store mein durability aur isolation kaise?
@a Har outermost commit WAL mein ek record, fsync ke baad apply; periodic snapshot + log truncate. Global lock ki jagah MVCC: versions with commit timestamp, snapshot reads, commit pe write-write conflict check, purane versions sabse purane open snapshot ke baad GC.
:::

::: quiz
@q Commands: `SET a 10`, `SET b 10`, `SET b 10`, `SET b 20`, `DEL c`. Ab `COUNT 10`?
@options
- 3
- 2
- 0
- 1
@answer 4
@explain `b` ka doosra `SET 10` same value hai, count nahi badla (2). `SET b 20` ne ek count 10 se 20 pe shift kiya (1). Missing `c` ka `DEL` index ko nahi chhuta.
:::

::: quiz
@q Clock 10:00:00 pe `SET k v EX 30`. 10:00:30 pe `GET k` (hamari boundary ke saath)?
@options
- `NULL`, kyunki `now >= expiresAt` pe key gayab hai
- `v`, kyunki 30 second abhi poore hue hain
- Error
- `v`, jab tak sweep na chale
@answer 1
@explain Clarifying mein tay kiya: `expiresAt` ke moment se key gayab. `get` lazy expiry karta hai, isliye sweep ka wait nahi.
:::

::: quiz
@q Store mein `a = 10`. `BEGIN`, `DEL a`, `GET a`. Agar delete ko `writes.remove("a")` se implement kiya ho (tombstone nahi), toh output?
@options
- `NULL`
- Exception
- `10`, kyunki layer mein key nahi toh read store pe gira
- Empty string
@answer 3
@explain Layer mein key na hona = "chhua nahi". Read store tak jaata hai aur purana `10` milta hai. Tombstone se layer bolta hai "gayab".
:::

::: quiz
@q Store: `a = 10`, `b = 10`. `BEGIN`, `SET a 20`, `BEGIN`, `DEL b`. Ab `COUNT 10`?
@options
- 2
- 1
- 0
- -1
@answer 3
@explain Committed 2. Layer 1 delta `{10: -1, 20: +1}`, layer 2 delta `{10: -1}`. 2 - 1 - 1 = 0.
:::

::: quiz
@q `SET a 1`, `BEGIN`, `SET a 2`, `BEGIN`, `SET a 3`, `COMMIT`, `ROLLBACK`, `GET a`?
@options
- 3
- 1
- 2
- `NULL`
@answer 2
@explain Inner `COMMIT` ne `a = 3` ko outer layer mein merge kiya, store mein nahi. Phir outer `ROLLBACK` ne poora layer phenk diya. Store mein `a = 1` hi hai.
:::

::: quiz
@q Session A: `BEGIN`, `SET x 5`, `BEGIN`, `SET y 5`, `COMMIT` (ab depth 1). Session B `GET y` karta hai. Output?
@options
- `5`, inner commit ho gaya
- `NULL`, kyunki sirf outermost commit store tak jaata hai
- Exception, key locked hai
- `5`, par sirf B ke transaction ke andar
@answer 2
@explain Inner commit sirf parent layer mein merge hai. Store (aur doosre sessions) ko tabhi dikhega jab A depth 0 tak commit kare.
:::

::: quiz
@q 10:00:00 pe `SET s on EX 30`, phir `BEGIN`. 10:00:40 pe transaction ke andar `GET s`, aur phir `COMMIT` ke baad `GET s` (hamara rule)?
@options
- `NULL`, `NULL`
- `on`, `on`
- `NULL`, `on`
- `on`, `NULL`
@answer 4
@explain Transaction ke andar expiry outermost `BEGIN` (10:00:00) pe judge hoti hai, toh `s` zinda. Commit ke baad real time 10:00:40 hai aur `s` 10:00:30 pe expire ho chuki.
:::
