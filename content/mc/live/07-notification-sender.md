# Live feature: Notification Sender

"User ko notification bhejo" sunne mein ek line ka kaam hai: email bhejo, SMS bhejo, ho gaya. Par asli product mein har level pe ek naya sawaal khada hota hai: user ne SMS band kar rakha hai toh? Ek ghante mein das marketing messages chale gaye toh user app uninstall kar dega. SMS gateway down hai aur OTP abhi chahiye. Provider ne timeout diya, dobara bhejein ya nahi? Raat ke 2 baje sale ka push? Aur upstream ne same event do baar bhej diya toh user ko do baar "order shipped" mila. Isi wajah se ye problem live feature rounds mein baar baar aata hai: chhota dikhta hai, par rate limiting, fallback, retry, time zones aur idempotency, sab ek hi feature mein. Round kaise chalta hai wo [mc-03](#/topic/mc-03) mein hai; `Clock`, `MutableClock`, enums, exceptions aur repositories [mc-02](#/topic/mc-02) mein. Yahan ek in-process, single-service version banayenge jo Level 1 se Level 4 tak badhta hai. Distributed version (queues, workers, providers ka scale) [Design: Notification System](#/topic/hld-d07) mein hai; yahan wo repeat nahi karenge.

## Problem

::: interview
"Hamare app ko users ko notifications bhejne hain: email, SMS aur push. Ek `send(userId, message, channel)` bana do. User ki contact details aur preferences ek user directory se aati hain. Abhi providers fake rakh lo, bas dikhna chahiye ki kya bheja gaya."
:::

Bas itna. Jaan-boojh ke vague hai: user na mile toh kya? User ka phone number hi nahi hai toh? User ne SMS se opt-out kiya hai toh exception ya result? Message template hai ya ready text? Ye sab poochna tumhara kaam hai. Interviewer chahta hai ki Level 1 15 minute mein chal jaaye, kyunki asli maza Level 2 se shuru hota hai.

Ek 60 minute ke round ka rough budget:

| Minute | Kya karna hai |
|---|---|
| 0–5 | Clarifying questions, assumptions bol ke likh do |
| 5–17 | Level 1: `ChannelSender` interface, fake senders, user directory, validation, demo `main` |
| 17–30 | Level 2: per-user rate limit (sliding window), CRITICAL bypass, thread safety |
| 30–43 | Level 3: per-type fallback order, attempts ka record |
| 43–57 | Level 4: retries with backoff, quiet hours, idempotency key |
| 57–60 | Kya bacha, scale pe kya badlega (queues, Redis, outbox) |

45 minute ho toh Level 3 tak chalta hua code achha result hai; Level 4 ke teeno hisse (retry, quiet hours, idempotency) design ke roop mein bol do.

## Clarifying questions

Pehle 3–5 minute sawaal. Jahan interviewer bole "tum decide karo", wahan assumption bol ke `main` ke upar comment mein likh do.

| Sawaal | Hum kya assume kar rahe hain |
|---|---|
| Message template hai ya ready text? | Caller rendered text deta hai (`Message(type, body)`). Template rendering alag concern hai; `type` sirf routing aur priority ke liye. |
| User na mile, address na ho, opt-out ho: exception ya result? | **Result** (`REJECTED` + reason). Ye normal business outcomes hain, caller (event consumer) crash nahi hona chahiye. Null/blank input caller ka bug hai: `ValidationException`. |
| Opt-out kis level pe? | Per user, per channel (`Set<Channel> optedOut`). Opt-out sab types pe lagta hai; CRITICAL bhi opted-out channel pe nahi jaata, wo doosre channel se jaayega (Level 3). |
| Bhejna synchronous ya async? | Level 1 mein synchronous: `send()` provider call karke result deta hai. Async retry Level 4 mein aayega, `processDue()` ke saath. |
| Kitne users, kitni concurrency? | In-memory, ek process. Ek hi user ke liye parallel `send()` ho sakte hain, isliye per-user state thread-safe hoga. Scale ki baat end mein. |
| Ek request ko ID milegi? | Haan, har `send()` ko `N-1`, `N-2`, chahe reject ho. Support ko "N-7 kyun nahi gaya" trace karna hota hai. |
| Time kahan se? | Injected `Clock`. Abhi sirf fake senders log mein time likhte hain; Level 2 mein rate limiter, Level 4 mein retries aur quiet hours isi clock pe chalenge. |

::: tip
Doosra sawaal ("exception ya result?") is problem ka pehla design decision hai, aur interviewer isi pe sunta hai. Rule bol do: **caller ki galti = exception, duniya ki haalat = result.** "User ne SMS band kiya hai" koi bug nahi, ek jawab hai.
:::

## Level 1: send on one channel, validate the user

::: interview
"`send(userId, message, channel)`. Channels EMAIL, SMS, PUSH. Har channel ka apna sender hoga. User ka address directory se lo, aur agar user nahi mila, address nahi hai ya usne opt-out kiya hai, toh mat bhejo."
:::

### Design

- `ChannelSender` ek **interface** hai: `channel()` aur `send(address, message)`. Har channel ki ek implementation. Real wali provider (SMTP, SMS gateway, push service) call karegi; demo mein `FakeSender` jo bas ek shared `SentLog` mein likhta hai ki kya "bheja". Yahi pehli seam hai: Level 3 mein fake sender fail karna seekhega, service ko pata bhi nahi chalega.
- `UserDirectory` bhi interface hai (`Optional<User> find(id)`), `InMemoryUserDirectory` uski implementation. Production mein ye user-service ka client hoga.
- `User` record: id, `Map<Channel, String> addresses`, `Set<Channel> optedOut`. `check(channel)` batata hai ki is channel pe kyun nahi bhej sakte: `OPTED_OUT`, `NO_ADDRESS`, ya `NONE`. Opt-out pehle check hota hai: address ho ya na ho, user ne mana kiya hai toh wahi asli wajah hai.
- `Message(type, body)` record compact constructor mein validate hota hai. `NotificationType` (OTP, ORDER_UPDATE, MARKETING) abhi sirf label hai; Level 2 aur 3 mein yahi priority aur routing tay karega.
- `NotificationService` senders ko `EnumMap<Channel, ChannelSender>` mein rakhta hai. Constructor do galtiyan pakadta hai: ek channel ke do senders, aur kisi channel ka sender hi na hona. Config ki galti startup pe fail ho, pehle message pe nahi.
- `SendResult(id, status, reason, channel)`: status `SENT` / `REJECTED`, reason enum. String nahi, kyunki Level 2 mein caller `reason == RATE_LIMITED` pe branch karega.

Service ko abhi `Clock` nahi chahiye, kyunki uske kisi decision mein time nahi aata. Clock sirf fake senders ko mila hai (log mein time ke liye). Level 2 mein rate limiter ko milega. "Clock wahan inject karo jahan time ka decision hai."

```java run
import java.time.*;
import java.time.format.DateTimeFormatter;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicLong;

public class Main {

    enum Channel { EMAIL, SMS, PUSH }

    enum NotificationType { OTP, ORDER_UPDATE, MARKETING }

    enum Status { SENT, REJECTED }

    enum Reason { NONE, UNKNOWN_USER, OPTED_OUT, NO_ADDRESS }

    static final class ValidationException extends RuntimeException {
        ValidationException(String message) { super(message); }
    }

    record Message(NotificationType type, String body) {
        Message {
            if (type == null) throw new ValidationException("Message type is required");
            if (body == null || body.isBlank()) throw new ValidationException("Message body is required");
        }
    }

    record User(String id, Map<Channel, String> addresses, Set<Channel> optedOut) {
        User {
            addresses = Map.copyOf(addresses);
            optedOut = Set.copyOf(optedOut);
        }

        /** Why this user cannot get messages on this channel, or NONE if they can. */
        Reason check(Channel c) {
            if (optedOut.contains(c)) return Reason.OPTED_OUT;
            return addresses.containsKey(c) ? Reason.NONE : Reason.NO_ADDRESS;
        }
    }

    interface UserDirectory { Optional<User> find(String userId); }

    static final class InMemoryUserDirectory implements UserDirectory {
        private final Map<String, User> users = new ConcurrentHashMap<>();
        void add(User u) { users.put(u.id(), u); }
        @Override public Optional<User> find(String userId) { return Optional.ofNullable(users.get(userId)); }
    }

    /** One implementation per channel. Real ones call an email/SMS/push provider. */
    interface ChannelSender {
        Channel channel();
        void send(String address, Message message);
    }

    /** Shared, ordered record of what the fake providers "delivered". */
    static final class SentLog {
        private final List<String> lines = new ArrayList<>();
        synchronized void add(String line) { lines.add(line); }
        synchronized List<String> drain() { List<String> out = List.copyOf(lines); lines.clear(); return out; }
    }

    static final class FakeSender implements ChannelSender {
        private final Channel channel;
        private final Clock clock;
        private final SentLog log;

        FakeSender(Channel channel, Clock clock, SentLog log) { this.channel = channel; this.clock = clock; this.log = log; }

        @Override public Channel channel() { return channel; }

        @Override public void send(String address, Message m) {
            log.add(String.format("%s %-5s %-18s %s", show(clock.instant()), channel, address, m.body()));
        }
    }

    record SendResult(String id, Status status, Reason reason, Channel channel) {}

    static final class NotificationService {
        private final UserDirectory users;
        private final Map<Channel, ChannelSender> senders = new EnumMap<>(Channel.class);
        private final AtomicLong seq = new AtomicLong();

        NotificationService(UserDirectory users, List<ChannelSender> senders) {
            this.users = Objects.requireNonNull(users, "users");
            for (ChannelSender s : senders)
                if (this.senders.put(s.channel(), s) != null) throw new ValidationException("Two senders for " + s.channel());
            if (this.senders.size() != Channel.values().length) throw new ValidationException("Every channel needs a sender");
        }

        SendResult send(String userId, Message m, Channel channel) {
            // Bad input is a caller bug: throw. A user we cannot reach is a normal outcome: return it.
            if (userId == null || userId.isBlank()) throw new ValidationException("userId is required");
            if (m == null) throw new ValidationException("Message is required");
            if (channel == null) throw new ValidationException("Channel is required");
            String id = "N-" + seq.incrementAndGet();
            Optional<User> found = users.find(userId);
            if (found.isEmpty()) return new SendResult(id, Status.REJECTED, Reason.UNKNOWN_USER, channel);
            User user = found.get();
            Reason why = user.check(channel);
            if (why != Reason.NONE) return new SendResult(id, Status.REJECTED, why, channel);
            senders.get(channel).send(user.addresses().get(channel), m);
            return new SendResult(id, Status.SENT, Reason.NONE, channel);
        }
    }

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
    static final DateTimeFormatter FMT = DateTimeFormatter.ofPattern("EEE HH:mm", Locale.ENGLISH);

    static Instant at(String localDateTime) { return LocalDateTime.parse(localDateTime).atZone(IST).toInstant(); }
    static String show(Instant t) { return FMT.format(t.atZone(IST)); }

    static void print(SendResult r) {
        System.out.printf("  %-4s %-5s %s%s%n", r.id(), r.channel(), r.status(), r.reason() == Reason.NONE ? "" : " " + r.reason());
    }

    static void printSent(SentLog log) { for (String line : log.drain()) System.out.println("    > " + line); }

    static void expectError(String name, Runnable action) {
        try {
            action.run();
            System.out.println(name + ": no error (unexpected)");
        } catch (RuntimeException e) {
            System.out.println(name + ": " + e.getClass().getSimpleName() + " - " + e.getMessage());
        }
    }

    static Message msg(NotificationType type, String body) { return new Message(type, body); }

    public static void main(String[] args) {
        MutableClock clock = new MutableClock(at("2026-12-14T10:00"), IST);
        InMemoryUserDirectory users = new InMemoryUserDirectory();
        users.add(new User("u-1", Map.of(Channel.EMAIL, "alice@example.com", Channel.SMS, "+91-90000-00001", Channel.PUSH, "dev-alice"), Set.of()));
        users.add(new User("u-2", Map.of(Channel.EMAIL, "bob@example.com"), Set.of()));
        users.add(new User("u-3", Map.of(Channel.EMAIL, "carol@example.com", Channel.SMS, "+44-7700-900003", Channel.PUSH, "dev-carol"),
                Set.of(Channel.SMS)));

        SentLog log = new SentLog();
        List<ChannelSender> senders = List.of(new FakeSender(Channel.EMAIL, clock, log),
                new FakeSender(Channel.SMS, clock, log), new FakeSender(Channel.PUSH, clock, log));
        NotificationService svc = new NotificationService(users, senders);

        System.out.println("== Sends (Mon 14 Dec, IST) ==");
        print(svc.send("u-1", msg(NotificationType.OTP, "Your OTP is 4821"), Channel.SMS));
        clock.set(at("2026-12-14T10:05"));
        print(svc.send("u-1", msg(NotificationType.ORDER_UPDATE, "Order #42 shipped"), Channel.EMAIL));
        print(svc.send("u-2", msg(NotificationType.MARKETING, "Winter sale"), Channel.PUSH));
        print(svc.send("u-3", msg(NotificationType.MARKETING, "Winter sale"), Channel.SMS));
        print(svc.send("u-3", msg(NotificationType.MARKETING, "Winter sale"), Channel.PUSH));
        print(svc.send("u-404", msg(NotificationType.OTP, "Your OTP is 1111"), Channel.SMS));
        System.out.println("== What the providers got ==");
        printSent(log);

        System.out.println("== Invalid input ==");
        expectError("blank body", () -> msg(NotificationType.OTP, "  "));
        expectError("no type", () -> msg(null, "hello"));
        expectError("blank user", () -> svc.send(" ", msg(NotificationType.OTP, "Your OTP is 1111"), Channel.SMS));
        expectError("no channel", () -> svc.send("u-1", msg(NotificationType.OTP, "Your OTP is 1111"), null));
        expectError("two SMS senders", () -> new NotificationService(users, List.of(new FakeSender(Channel.SMS, clock, log),
                new FakeSender(Channel.SMS, clock, log))));
        expectError("missing sender", () -> new NotificationService(users, List.of(new FakeSender(Channel.SMS, clock, log))));
    }
}
```

```output
== Sends (Mon 14 Dec, IST) ==
  N-1  SMS   SENT
  N-2  EMAIL SENT
  N-3  PUSH  REJECTED NO_ADDRESS
  N-4  SMS   REJECTED OPTED_OUT
  N-5  PUSH  SENT
  N-6  SMS   REJECTED UNKNOWN_USER
== What the providers got ==
    > Mon 10:00 SMS   +91-90000-00001    Your OTP is 4821
    > Mon 10:05 EMAIL alice@example.com  Order #42 shipped
    > Mon 10:05 PUSH  dev-carol          Winter sale
== Invalid input ==
blank body: ValidationException - Message body is required
no type: ValidationException - Message type is required
blank user: ValidationException - userId is required
no channel: ValidationException - Channel is required
two SMS senders: ValidationException - Two senders for SMS
missing sender: ValidationException - Every channel needs a sender
```

### Walkthrough

- N-1 aur N-2 alice ke hain, uske paas teeno addresses hain. Log mein har delivery ka time, channel aur address dikhta hai.
- N-3: bob ke paas sirf email hai, push pe `REJECTED NO_ADDRESS`. Exception nahi, ek result.
- N-4: carol ne SMS se opt-out kiya hai. Uska SMS number directory mein hai, phir bhi `OPTED_OUT`, kyunki opt-out pehle check hota hai. N-5 wahi message push pe chala gaya.
- N-6: unknown user ko bhi ek id mili. Support ticket mein "N-6 kyun nahi gaya" ka jawab result mein hai.
- Invalid input section: null/blank cheezein `ValidationException` hain, aur galat sender config constructor pe hi fail.

::: warn
Classic bug: validation `if (user == null) return;` se karna. Caller ko pata hi nahi chalta ki message gaya ya nahi, aur Level 2–4 mein "kyun nahi gaya" (rate limit, fallback, quiet hours) batane ki koi jagah nahi bachti. Pehle din se ek result object lautao jisme status aur reason ho.
:::

## Level 2: per-user rate limit, CRITICAL bypasses it

::: interview
"Users complain kar rahe hain ki bahut notifications aate hain. Ek user ko ek ghante mein 3 se zyada non-critical notifications nahi jaane chahiye. Par OTP aur fraud alert kabhi nahi rukne chahiye. Aur haan, hamara service multi-threaded hai."
:::

### Kya badla aur kyun

- `NotificationType` ko ek `Priority` mila: OTP aur naya FRAUD_ALERT `CRITICAL`, ORDER_UPDATE aur MARKETING `NORMAL`. Priority type ke saath enum mein hai, kisi `if (type == OTP || type == FRAUD_ALERT)` mein nahi.
- Naya `RateLimiter` interface (`tryAcquire(userId)`) aur uski implementation `SlidingWindowLog`. Service ko constructor mein limiter milta hai. Interface isliye ki follow-up mein token bucket isi jagah plug hoga.
- `send()` mein ek line ka badlav: validation ke **baad**, aur sirf non-critical ke liye, `limiter.tryAcquire(userId)`. False aaye toh `REJECTED RATE_LIMITED`.
- `User`, `UserDirectory`, `ChannelSender`, `FakeSender`, `SentLog`, `Message` aur `SendResult` bilkul nahi badle. `Reason` enum mein bas `RATE_LIMITED` juda.

Teen rules jo bol ke tay kiye:

1. **Validation pehle, limit baad mein.** Jis user ka address hi nahi, uske liye quota kharch karna galat hai.
2. **CRITICAL na rukta hai, na ginta hai.** OTP ne alice ka quota nahi khaya; warna login karte hi uske 3 marketing slots khatam.
3. **Rolling hour ka boundary**: 10:00 ka entry 11:00 pe expire hota hai (`entry <= now - 1h` hata do). Isliye 11:00 pe naya slot khulta hai.

### Fixed window vs sliding window

"3 per hour" ke do common implementations:

| | Fixed window counter | Sliding window log |
|---|---|---|
| State per user | Ek counter + window start | Last `limit` timestamps ka `Deque<Instant>` |
| Rule | Is clock-hour (10:00–10:59) mein count < 3 | Pichhle 60 minute mein count < 3 |
| Memory | O(1) | O(limit) |
| Boundary burst | 10:59 pe 3 aur 11:00 pe 3: **2 minute mein 6** | Nahi hota: 11:00 pe pichhle 60 minute mein 3 already hain |

Boundary burst hi wajah hai ki yahan sliding log liya: limit chhota hai (3), toh har user ke 3 `Instant` ka memory kuch nahi, aur rule exactly wahi hai jo product ne bola, "kisi bhi 60 minute mein 3". Follow-up section mein teeno (fixed, sliding, token bucket) ko ek hi timeline pe chala ke dikhaya hai.

### Reject karo, queue nahi: kyun

Interviewer zaroor poochega: "limit cross hua toh baad mein bhej do na?" Hamara jawab: **reject**, reason ke saath.

- Rate limit user ko spam se bachane ke liye hai. Queue karke ek ghante baad bhejo toh user ko wahi spam milta hai, bas der se. "Flash sale ends in 10 min" ek ghante baad bekaar hai.
- Queue chupke se bharti rehti hai (unbounded memory), aur producer ko kabhi pata nahi chalta ki wo zyada bhej raha hai. `RATE_LIMITED` result ek saaf back-pressure signal hai: caller khud tay kare ki digest banana hai, drop karna hai, ya baad mein try karna hai.
- Jo sach mein zaroori hai (OTP, fraud) wo CRITICAL hai aur limit se bahar hai. Toh reject sirf "nice to have" messages pe lagta hai.

### Thread safety: check aur record ek saath

Rate limit ka classic race: do threads ek saath `log.size()` padhte hain, dono ko 2 dikhta hai, dono add karte hain, aur user ko 4 chale jaate hain. Check aur add **ek atomic step** hona chahiye. Hum per-user lock lete hain: `computeIfAbsent` se us user ka deque, phir `synchronized (log)`. Alag users ek doosre ko block nahi karte; ek hi user ke requests line mein lagte hain. Demo 10 threads ko `CountDownLatch` se ek saath chhodta hai aur sirf aggregate print karta hai (kaunsa thread jeeta, wo har run mein alag hoga).

```java run
import java.time.*;
import java.time.format.DateTimeFormatter;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicLong;

public class Main {

    enum Channel { EMAIL, SMS, PUSH }

    enum Priority { CRITICAL, NORMAL }

    /** Level 2: every type carries a priority. CRITICAL skips the rate limit. */
    enum NotificationType {
        OTP(Priority.CRITICAL), FRAUD_ALERT(Priority.CRITICAL), ORDER_UPDATE(Priority.NORMAL), MARKETING(Priority.NORMAL);

        final Priority priority;
        NotificationType(Priority priority) { this.priority = priority; }
        boolean critical() { return priority == Priority.CRITICAL; }
    }

    enum Status { SENT, REJECTED }

    enum Reason { NONE, UNKNOWN_USER, OPTED_OUT, NO_ADDRESS, RATE_LIMITED }

    static final class ValidationException extends RuntimeException {
        ValidationException(String message) { super(message); }
    }

    record Message(NotificationType type, String body) {
        Message {
            if (type == null) throw new ValidationException("Message type is required");
            if (body == null || body.isBlank()) throw new ValidationException("Message body is required");
        }
    }

    record User(String id, Map<Channel, String> addresses, Set<Channel> optedOut) {
        User {
            addresses = Map.copyOf(addresses);
            optedOut = Set.copyOf(optedOut);
        }

        /** Why this user cannot get messages on this channel, or NONE if they can. */
        Reason check(Channel c) {
            if (optedOut.contains(c)) return Reason.OPTED_OUT;
            return addresses.containsKey(c) ? Reason.NONE : Reason.NO_ADDRESS;
        }
    }

    interface UserDirectory { Optional<User> find(String userId); }

    static final class InMemoryUserDirectory implements UserDirectory {
        private final Map<String, User> users = new ConcurrentHashMap<>();
        void add(User u) { users.put(u.id(), u); }
        @Override public Optional<User> find(String userId) { return Optional.ofNullable(users.get(userId)); }
    }

    /** One implementation per channel. Real ones call an email/SMS/push provider. */
    interface ChannelSender {
        Channel channel();
        void send(String address, Message message);
    }

    /** Shared, ordered record of what the fake providers "delivered". */
    static final class SentLog {
        private final List<String> lines = new ArrayList<>();
        synchronized void add(String line) { lines.add(line); }
        synchronized List<String> drain() { List<String> out = List.copyOf(lines); lines.clear(); return out; }
    }

    static final class FakeSender implements ChannelSender {
        private final Channel channel;
        private final Clock clock;
        private final SentLog log;

        FakeSender(Channel channel, Clock clock, SentLog log) { this.channel = channel; this.clock = clock; this.log = log; }

        @Override public Channel channel() { return channel; }

        @Override public void send(String address, Message m) {
            log.add(String.format("%s %-5s %-18s %s", show(clock.instant()), channel, address, m.body()));
        }
    }

    interface RateLimiter { boolean tryAcquire(String userId); }

    /** At most `limit` acquisitions per user in any rolling `window`. Check-and-record is atomic per user. */
    static final class SlidingWindowLog implements RateLimiter {
        private final int limit;
        private final Duration window;
        private final Clock clock;
        private final Map<String, Deque<Instant>> logs = new ConcurrentHashMap<>();

        SlidingWindowLog(int limit, Duration window, Clock clock) {
            if (limit < 1) throw new ValidationException("Limit must be at least 1");
            this.limit = limit; this.window = window; this.clock = clock;
        }

        @Override public boolean tryAcquire(String userId) {
            Deque<Instant> log = logs.computeIfAbsent(userId, k -> new ArrayDeque<>());
            synchronized (log) {                                  // one user's check and record happen together
                Instant now = clock.instant();
                Instant cutoff = now.minus(window);
                while (!log.isEmpty() && !log.peekFirst().isAfter(cutoff)) log.pollFirst();   // 10:00 expires at 11:00
                if (log.size() >= limit) return false;
                log.addLast(now);
                return true;
            }
        }
    }

    record SendResult(String id, Status status, Reason reason, Channel channel) {}

    static final class NotificationService {
        private final UserDirectory users;
        private final Map<Channel, ChannelSender> senders = new EnumMap<>(Channel.class);
        private final RateLimiter limiter;
        private final AtomicLong seq = new AtomicLong();

        NotificationService(UserDirectory users, List<ChannelSender> senders, RateLimiter limiter) {
            this.users = Objects.requireNonNull(users, "users");
            this.limiter = Objects.requireNonNull(limiter, "limiter");
            for (ChannelSender s : senders)
                if (this.senders.put(s.channel(), s) != null) throw new ValidationException("Two senders for " + s.channel());
            if (this.senders.size() != Channel.values().length) throw new ValidationException("Every channel needs a sender");
        }

        SendResult send(String userId, Message m, Channel channel) {
            // Bad input is a caller bug: throw. A user we cannot reach is a normal outcome: return it.
            if (userId == null || userId.isBlank()) throw new ValidationException("userId is required");
            if (m == null) throw new ValidationException("Message is required");
            if (channel == null) throw new ValidationException("Channel is required");
            String id = "N-" + seq.incrementAndGet();
            Optional<User> found = users.find(userId);
            if (found.isEmpty()) return new SendResult(id, Status.REJECTED, Reason.UNKNOWN_USER, channel);
            User user = found.get();
            Reason why = user.check(channel);
            if (why != Reason.NONE) return new SendResult(id, Status.REJECTED, why, channel);
            // Validation first, so an unreachable user does not burn quota. CRITICAL is never limited or counted.
            if (!m.type().critical() && !limiter.tryAcquire(userId))
                return new SendResult(id, Status.REJECTED, Reason.RATE_LIMITED, channel);
            senders.get(channel).send(user.addresses().get(channel), m);
            return new SendResult(id, Status.SENT, Reason.NONE, channel);
        }
    }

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
    static final DateTimeFormatter FMT = DateTimeFormatter.ofPattern("EEE HH:mm", Locale.ENGLISH);

    static Instant at(String localDateTime) { return LocalDateTime.parse(localDateTime).atZone(IST).toInstant(); }
    static String show(Instant t) { return FMT.format(t.atZone(IST)); }

    static void print(SendResult r) {
        System.out.printf("  %-4s %-5s %s%s%n", r.id(), r.channel(), r.status(), r.reason() == Reason.NONE ? "" : " " + r.reason());
    }

    static void printSent(SentLog log) { for (String line : log.drain()) System.out.println("    > " + line); }

    static void expectError(String name, Runnable action) {
        try {
            action.run();
            System.out.println(name + ": no error (unexpected)");
        } catch (RuntimeException e) {
            System.out.println(name + ": " + e.getClass().getSimpleName() + " - " + e.getMessage());
        }
    }

    static Message msg(NotificationType type, String body) { return new Message(type, body); }

    public static void main(String[] args) throws Exception {
        MutableClock clock = new MutableClock(at("2026-12-14T10:00"), IST);
        InMemoryUserDirectory users = new InMemoryUserDirectory();
        users.add(new User("u-1", Map.of(Channel.EMAIL, "alice@example.com", Channel.SMS, "+91-90000-00001", Channel.PUSH, "dev-alice"), Set.of()));
        users.add(new User("u-2", Map.of(Channel.EMAIL, "bob@example.com"), Set.of()));
        users.add(new User("u-3", Map.of(Channel.EMAIL, "carol@example.com", Channel.SMS, "+44-7700-900003", Channel.PUSH, "dev-carol"),
                Set.of(Channel.SMS)));
        users.add(new User("u-9", Map.of(Channel.PUSH, "dev-load"), Set.of()));

        SentLog log = new SentLog();
        List<ChannelSender> senders = List.of(new FakeSender(Channel.EMAIL, clock, log),
                new FakeSender(Channel.SMS, clock, log), new FakeSender(Channel.PUSH, clock, log));
        NotificationService svc = new NotificationService(users, senders, new SlidingWindowLog(3, Duration.ofHours(1), clock));

        System.out.println("== Level 1 still holds ==");
        print(svc.send("u-2", msg(NotificationType.MARKETING, "Winter sale"), Channel.PUSH));
        print(svc.send("u-3", msg(NotificationType.MARKETING, "Winter sale"), Channel.SMS));
        print(svc.send("u-404", msg(NotificationType.OTP, "Your OTP is 1111"), Channel.SMS));
        expectError("blank body", () -> msg(NotificationType.OTP, "  "));
        expectError("zero limit", () -> new SlidingWindowLog(0, Duration.ofHours(1), clock));

        System.out.println("== Max 3 non-critical per user per rolling hour ==");
        String[][] plan = {   // time, user, type, channel
                {"10:00", "u-1", "MARKETING", "PUSH"}, {"10:20", "u-1", "ORDER_UPDATE", "SMS"},
                {"10:40", "u-1", "MARKETING", "EMAIL"}, {"10:50", "u-1", "MARKETING", "PUSH"},
                {"10:50", "u-1", "OTP", "SMS"}, {"10:55", "u-1", "FRAUD_ALERT", "SMS"},
                {"10:55", "u-2", "MARKETING", "EMAIL"}, {"11:00", "u-1", "MARKETING", "PUSH"},
                {"11:05", "u-1", "MARKETING", "PUSH"}, {"11:20", "u-1", "ORDER_UPDATE", "EMAIL"}};
        for (String[] p : plan) {
            clock.set(at("2026-12-14T" + p[0]));
            NotificationType type = NotificationType.valueOf(p[2]);
            SendResult r = svc.send(p[1], msg(type, type + " at " + p[0]), Channel.valueOf(p[3]));
            System.out.printf("  %s %s %-12s", p[0], p[1], type);
            print(r);
        }
        System.out.println("== What the providers got ==");
        printSent(log);

        System.out.println("== Concurrency: 10 sends for one user at once ==");
        ExecutorService pool = Executors.newFixedThreadPool(10);
        CountDownLatch go = new CountDownLatch(1);
        List<Future<SendResult>> futures = new ArrayList<>();
        for (int i = 0; i < 10; i++) {
            int k = i;
            futures.add(pool.submit(() -> {
                go.await();                                       // all threads start together
                return svc.send("u-9", msg(NotificationType.MARKETING, "Flash sale " + k), Channel.PUSH);
            }));
        }
        go.countDown();
        int sent = 0, limited = 0;
        for (Future<SendResult> f : futures) {
            SendResult r = f.get();
            if (r.status() == Status.SENT) sent++;
            else if (r.reason() == Reason.RATE_LIMITED) limited++;
        }
        pool.shutdown();
        System.out.println("  " + sent + " sent, " + limited + " rate limited, deliveries logged: " + log.drain().size());
    }
}
```

```output
== Level 1 still holds ==
  N-1  PUSH  REJECTED NO_ADDRESS
  N-2  SMS   REJECTED OPTED_OUT
  N-3  SMS   REJECTED UNKNOWN_USER
blank body: ValidationException - Message body is required
zero limit: ValidationException - Limit must be at least 1
== Max 3 non-critical per user per rolling hour ==
  10:00 u-1 MARKETING     N-4  PUSH  SENT
  10:20 u-1 ORDER_UPDATE  N-5  SMS   SENT
  10:40 u-1 MARKETING     N-6  EMAIL SENT
  10:50 u-1 MARKETING     N-7  PUSH  REJECTED RATE_LIMITED
  10:50 u-1 OTP           N-8  SMS   SENT
  10:55 u-1 FRAUD_ALERT   N-9  SMS   SENT
  10:55 u-2 MARKETING     N-10 EMAIL SENT
  11:00 u-1 MARKETING     N-11 PUSH  SENT
  11:05 u-1 MARKETING     N-12 PUSH  REJECTED RATE_LIMITED
  11:20 u-1 ORDER_UPDATE  N-13 EMAIL SENT
== What the providers got ==
    > Mon 10:00 PUSH  dev-alice          MARKETING at 10:00
    > Mon 10:20 SMS   +91-90000-00001    ORDER_UPDATE at 10:20
    > Mon 10:40 EMAIL alice@example.com  MARKETING at 10:40
    > Mon 10:50 SMS   +91-90000-00001    OTP at 10:50
    > Mon 10:55 SMS   +91-90000-00001    FRAUD_ALERT at 10:55
    > Mon 10:55 EMAIL bob@example.com    MARKETING at 10:55
    > Mon 11:00 PUSH  dev-alice          MARKETING at 11:00
    > Mon 11:20 EMAIL alice@example.com  ORDER_UPDATE at 11:20
== Concurrency: 10 sends for one user at once ==
  3 sent, 7 rate limited, deliveries logged: 3
```

### Walkthrough

- Alice: 10:00, 10:20, 10:40 ke teen non-critical SENT. 10:50 ka MARKETING `RATE_LIMITED`.
- 10:50 OTP aur 10:55 FRAUD_ALERT phir bhi gaye (CRITICAL), aur quota mein gine bhi nahi gaye.
- 10:55 bob ka message SENT: limit per user hai, global nahi.
- 11:00: 10:00 wala entry exactly ek ghante purana hai, expire. Naya MARKETING SENT. 11:05 pe window mein 10:20, 10:40, 11:00 hain, toh phir `RATE_LIMITED`.
- 11:20 pe 10:20 bhi nikal gaya, window mein 2 bache, ORDER_UPDATE SENT.
- Rejected sends ka koi log entry nahi: provider tak gaye hi nahi.
- Concurrency: 10 parallel sends, exactly 3 SENT aur 7 `RATE_LIMITED`, aur provider log mein exactly 3. Lock na ho toh ye number kabhi 4–5 bhi aa sakta hai.

::: tip
"User ko kab tak wait karna hai?" pe bonus: deque ka sabse purana entry + window = agla free slot (alice ke liye 10:50 pe 11:00). Use result mein `retryAfter` ki tarah lauta sakte ho, HTTP ke `Retry-After` jaisa.
:::

## Level 3: channel fallback by notification type

::: interview
"Kabhi kabhi SMS gateway fail ho jaata hai aur user ko OTP nahi milta. Agar ek channel fail ho, toh agla try karo. OTP ke liye pehle SMS phir email; marketing ke liye pehle push phir email. Aur mujhe dikhna chahiye ki har notification ke liye kya kya try hua."
:::

### Kya badla aur kyun

1. **Fallback order data hai.** `RoutingPolicy` ek `EnumMap<NotificationType, List<Channel>>` hai: OTP: SMS → EMAIL, FRAUD_ALERT: SMS → PUSH → EMAIL, ORDER_UPDATE: PUSH → SMS → EMAIL, MARKETING: PUSH → EMAIL. Constructor check karta hai ki har type ka route ho aur koi channel repeat na ho. Naya type aaye toh config badlega, service ka code nahi.
2. **Naya API, purana API zinda.** `send(userId, message)` type ka route leta hai. Level 1 ka `send(userId, message, channel)` waise hi hai: wo ek channel ka route hai, `List.of(channel)`, bina fallback. Dono ek hi private `deliver(userId, message, route)` pe chalte hain.
3. **Result mein har attempt.** `SendResult` ka `channel` field `List<Attempt>` ban gaya, `Attempt(channel, outcome, detail)` jahan outcome `DELIVERED`, `FAILED` ya `SKIPPED` hai. Ye record ki shape ka badlav hai, aur ye theek hai: interviewer ne khud "kya kya try hua" maanga.
4. **Skip vs fail.** Route ke jo channels user ke liye usable nahi (opt-out, no address) wo pehle hi `SKIPPED` likh diye jaate hain, provider ko call kiye bina. Isliye attempt list mein SKIPPED entries pehle dikhti hain. Kuch bhi usable na ho toh `REJECTED NO_CHANNEL`; ek explicit channel wale send pe Level 1 ka exact reason (`NO_ADDRESS` / `OPTED_OUT`) hi aata hai.
5. **Failure ka signal exception hai.** `ChannelSender.send` fail hone pe `DeliveryException` phenkta hai. `FakeSender.failNext(address, times, error)` se demo kisi address ke agle N sends fail karwata hai, deterministic.
6. **Rate limit ka rule: ek notification = ek token.** Token ek baar liya jaata hai, channels try karne se pehle. Push fail hua aur SMS se gaya, ye ek hi notification hai: user ko ek hi message mila. Agar saare channels fail ho jaayein (`FAILED ALL_CHANNELS_FAILED`) tab bhi token wapas nahi milta. Simple rule hai, aur ek kharab provider ke saath retry storm se bachata hai; refund chahiye toh bolo aur `release()` jodo.

`User`, `UserDirectory`, `ChannelSender` interface, `SentLog`, `SlidingWindowLog` aur `NotificationType` nahi badle.

```java run
import java.time.*;
import java.time.format.DateTimeFormatter;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicLong;

public class Main {

    enum Channel { EMAIL, SMS, PUSH }

    enum Priority { CRITICAL, NORMAL }

    /** Level 2: every type carries a priority. CRITICAL skips the rate limit. */
    enum NotificationType {
        OTP(Priority.CRITICAL), FRAUD_ALERT(Priority.CRITICAL), ORDER_UPDATE(Priority.NORMAL), MARKETING(Priority.NORMAL);

        final Priority priority;
        NotificationType(Priority priority) { this.priority = priority; }
        boolean critical() { return priority == Priority.CRITICAL; }
    }

    enum Status { SENT, REJECTED, FAILED }

    enum Reason { NONE, UNKNOWN_USER, OPTED_OUT, NO_ADDRESS, NO_CHANNEL, RATE_LIMITED, ALL_CHANNELS_FAILED }

    enum Outcome { DELIVERED, FAILED, SKIPPED }

    static final class ValidationException extends RuntimeException {
        ValidationException(String message) { super(message); }
    }

    /** Thrown by a channel sender when the provider refuses or times out. */
    static final class DeliveryException extends RuntimeException {
        DeliveryException(String message) { super(message); }
    }

    record Message(NotificationType type, String body) {
        Message {
            if (type == null) throw new ValidationException("Message type is required");
            if (body == null || body.isBlank()) throw new ValidationException("Message body is required");
        }
    }

    record User(String id, Map<Channel, String> addresses, Set<Channel> optedOut) {
        User {
            addresses = Map.copyOf(addresses);
            optedOut = Set.copyOf(optedOut);
        }

        /** Why this user cannot get messages on this channel, or NONE if they can. */
        Reason check(Channel c) {
            if (optedOut.contains(c)) return Reason.OPTED_OUT;
            return addresses.containsKey(c) ? Reason.NONE : Reason.NO_ADDRESS;
        }
    }

    interface UserDirectory { Optional<User> find(String userId); }

    static final class InMemoryUserDirectory implements UserDirectory {
        private final Map<String, User> users = new ConcurrentHashMap<>();
        void add(User u) { users.put(u.id(), u); }
        @Override public Optional<User> find(String userId) { return Optional.ofNullable(users.get(userId)); }
    }

    /** One implementation per channel. Real ones call an email/SMS/push provider. */
    interface ChannelSender {
        Channel channel();
        void send(String address, Message message);   // throws DeliveryException on failure
    }

    /** Shared, ordered record of what the fake providers "delivered". */
    static final class SentLog {
        private final List<String> lines = new ArrayList<>();
        synchronized void add(String line) { lines.add(line); }
        synchronized List<String> drain() { List<String> out = List.copyOf(lines); lines.clear(); return out; }
    }

    static final class FakeSender implements ChannelSender {
        private final Channel channel;
        private final Clock clock;
        private final SentLog log;
        private final Map<String, Deque<String>> scripted = new HashMap<>();

        FakeSender(Channel channel, Clock clock, SentLog log) { this.channel = channel; this.clock = clock; this.log = log; }

        @Override public Channel channel() { return channel; }

        /** The next `times` sends to this address fail with this error. */
        synchronized void failNext(String address, int times, String error) {
            Deque<String> q = scripted.computeIfAbsent(address, a -> new ArrayDeque<>());
            for (int i = 0; i < times; i++) q.add(error);
        }

        @Override public synchronized void send(String address, Message m) {
            String error = scripted.getOrDefault(address, new ArrayDeque<>()).poll();
            if (error != null) throw new DeliveryException(error);
            log.add(String.format("%s %-5s %-18s %s", show(clock.instant()), channel, address, m.body()));
        }
    }

    interface RateLimiter { boolean tryAcquire(String userId); }

    /** At most `limit` acquisitions per user in any rolling `window`. Check-and-record is atomic per user. */
    static final class SlidingWindowLog implements RateLimiter {
        private final int limit;
        private final Duration window;
        private final Clock clock;
        private final Map<String, Deque<Instant>> logs = new ConcurrentHashMap<>();

        SlidingWindowLog(int limit, Duration window, Clock clock) {
            if (limit < 1) throw new ValidationException("Limit must be at least 1");
            this.limit = limit; this.window = window; this.clock = clock;
        }

        @Override public boolean tryAcquire(String userId) {
            Deque<Instant> log = logs.computeIfAbsent(userId, k -> new ArrayDeque<>());
            synchronized (log) {                                  // one user's check and record happen together
                Instant now = clock.instant();
                Instant cutoff = now.minus(window);
                while (!log.isEmpty() && !log.peekFirst().isAfter(cutoff)) log.pollFirst();   // 10:00 expires at 11:00
                if (log.size() >= limit) return false;
                log.addLast(now);
                return true;
            }
        }
    }

    /** Per-type fallback order. Data, not if-else. */
    static final class RoutingPolicy {
        private final Map<NotificationType, List<Channel>> routes = new EnumMap<>(NotificationType.class);

        RoutingPolicy(Map<NotificationType, List<Channel>> routes) {
            for (NotificationType t : NotificationType.values()) {
                List<Channel> r = routes.get(t);
                if (r == null || r.isEmpty()) throw new ValidationException("No route for " + t);
                if (new HashSet<>(r).size() != r.size()) throw new ValidationException("Duplicate channel in route for " + t);
                this.routes.put(t, List.copyOf(r));
            }
        }

        List<Channel> routeFor(NotificationType t) { return routes.get(t); }
    }

    record Attempt(Channel channel, Outcome outcome, String detail) {}

    /** Level 3: one result records every channel we skipped, tried and delivered on. */
    record SendResult(String id, Status status, Reason reason, List<Attempt> attempts) {}

    static final class NotificationService {
        private final UserDirectory users;
        private final Map<Channel, ChannelSender> senders = new EnumMap<>(Channel.class);
        private final RateLimiter limiter;
        private final RoutingPolicy routing;
        private final AtomicLong seq = new AtomicLong();

        NotificationService(UserDirectory users, List<ChannelSender> senders, RateLimiter limiter, RoutingPolicy routing) {
            this.users = Objects.requireNonNull(users, "users");
            this.limiter = Objects.requireNonNull(limiter, "limiter");
            this.routing = Objects.requireNonNull(routing, "routing");
            for (ChannelSender s : senders)
                if (this.senders.put(s.channel(), s) != null) throw new ValidationException("Two senders for " + s.channel());
            if (this.senders.size() != Channel.values().length) throw new ValidationException("Every channel needs a sender");
        }

        /** Level 1 API: exactly this channel, no fallback. */
        SendResult send(String userId, Message m, Channel channel) {
            if (channel == null) throw new ValidationException("Channel is required");
            return deliver(userId, m, List.of(channel));
        }

        /** Level 3 API: route by type, fall back to the next channel on failure. */
        SendResult send(String userId, Message m) {
            if (m == null) throw new ValidationException("Message is required");
            return deliver(userId, m, routing.routeFor(m.type()));
        }

        private SendResult deliver(String userId, Message m, List<Channel> route) {
            if (userId == null || userId.isBlank()) throw new ValidationException("userId is required");
            if (m == null) throw new ValidationException("Message is required");
            String id = "N-" + seq.incrementAndGet();
            List<Attempt> attempts = new ArrayList<>();
            Optional<User> found = users.find(userId);
            if (found.isEmpty()) return new SendResult(id, Status.REJECTED, Reason.UNKNOWN_USER, attempts);
            User user = found.get();
            List<Channel> usable = new ArrayList<>();
            Reason firstSkip = Reason.NONE;
            for (Channel c : route) {
                Reason why = user.check(c);
                if (why == Reason.NONE) { usable.add(c); continue; }
                attempts.add(new Attempt(c, Outcome.SKIPPED, why.name()));
                if (firstSkip == Reason.NONE) firstSkip = why;
            }
            // One explicit channel keeps the Level 1 reason; a route with nothing usable is NO_CHANNEL.
            if (usable.isEmpty()) return new SendResult(id, Status.REJECTED, route.size() == 1 ? firstSkip : Reason.NO_CHANNEL, attempts);
            // One token per notification, taken once: a fallback is not a second notification.
            if (!m.type().critical() && !limiter.tryAcquire(userId))
                return new SendResult(id, Status.REJECTED, Reason.RATE_LIMITED, attempts);
            for (Channel c : usable) {
                try {
                    senders.get(c).send(user.addresses().get(c), m);
                    attempts.add(new Attempt(c, Outcome.DELIVERED, ""));
                    return new SendResult(id, Status.SENT, Reason.NONE, attempts);
                } catch (DeliveryException e) {
                    attempts.add(new Attempt(c, Outcome.FAILED, e.getMessage()));
                }
            }
            return new SendResult(id, Status.FAILED, Reason.ALL_CHANNELS_FAILED, attempts);
        }
    }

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
    static final DateTimeFormatter FMT = DateTimeFormatter.ofPattern("EEE HH:mm", Locale.ENGLISH);

    static Instant at(String localDateTime) { return LocalDateTime.parse(localDateTime).atZone(IST).toInstant(); }
    static String show(Instant t) { return FMT.format(t.atZone(IST)); }

    static void print(SendResult r) {
        StringJoiner j = new StringJoiner(", ", "[", "]");
        for (Attempt a : r.attempts()) j.add(a.channel() + " " + a.outcome() + (a.detail().isEmpty() ? "" : "(" + a.detail() + ")"));
        System.out.printf("  %-4s %s%s  %s%n", r.id(), r.status(), r.reason() == Reason.NONE ? "" : " " + r.reason(), j);
    }

    static void printSent(SentLog log) { for (String line : log.drain()) System.out.println("    > " + line); }

    static void expectError(String name, Runnable action) {
        try {
            action.run();
            System.out.println(name + ": no error (unexpected)");
        } catch (RuntimeException e) {
            System.out.println(name + ": " + e.getClass().getSimpleName() + " - " + e.getMessage());
        }
    }

    static Message msg(NotificationType type, String body) { return new Message(type, body); }

    public static void main(String[] args) throws Exception {
        MutableClock clock = new MutableClock(at("2026-12-14T10:00"), IST);
        InMemoryUserDirectory users = new InMemoryUserDirectory();
        users.add(new User("u-1", Map.of(Channel.EMAIL, "alice@example.com", Channel.SMS, "+91-90000-00001", Channel.PUSH, "dev-alice"), Set.of()));
        users.add(new User("u-2", Map.of(Channel.EMAIL, "bob@example.com"), Set.of()));
        users.add(new User("u-3", Map.of(Channel.EMAIL, "carol@example.com", Channel.SMS, "+44-7700-900003", Channel.PUSH, "dev-carol"),
                Set.of(Channel.SMS)));
        users.add(new User("u-4", Map.of(Channel.SMS, "+91-90000-00004", Channel.PUSH, "dev-dave"), Set.of()));
        users.add(new User("u-5", Map.of(Channel.SMS, "+91-90000-00005"), Set.of()));
        users.add(new User("u-9", Map.of(Channel.PUSH, "dev-load"), Set.of()));

        SentLog log = new SentLog();
        FakeSender email = new FakeSender(Channel.EMAIL, clock, log);
        FakeSender sms = new FakeSender(Channel.SMS, clock, log);
        FakeSender push = new FakeSender(Channel.PUSH, clock, log);
        RoutingPolicy routing = new RoutingPolicy(Map.of(
                NotificationType.OTP, List.of(Channel.SMS, Channel.EMAIL),
                NotificationType.FRAUD_ALERT, List.of(Channel.SMS, Channel.PUSH, Channel.EMAIL),
                NotificationType.ORDER_UPDATE, List.of(Channel.PUSH, Channel.SMS, Channel.EMAIL),
                NotificationType.MARKETING, List.of(Channel.PUSH, Channel.EMAIL)));
        NotificationService svc = new NotificationService(users, List.of(email, sms, push),
                new SlidingWindowLog(3, Duration.ofHours(1), clock), routing);

        System.out.println("== Fallback by type (Mon 14 Dec 10:00, IST) ==");
        sms.failNext("+91-90000-00001", 1, "gateway timeout");
        push.failNext("dev-carol", 1, "400 bad payload");
        push.failNext("dev-dave", 1, "push timeout");
        print(svc.send("u-1", msg(NotificationType.OTP, "Your OTP is 4821")));
        print(svc.send("u-2", msg(NotificationType.OTP, "Your OTP is 5932")));
        print(svc.send("u-3", msg(NotificationType.FRAUD_ALERT, "Card used abroad?")));
        print(svc.send("u-4", msg(NotificationType.MARKETING, "Winter sale")));
        print(svc.send("u-5", msg(NotificationType.MARKETING, "Winter sale")));
        print(svc.send("u-2", msg(NotificationType.OTP, "Your OTP is 5932"), Channel.SMS));
        printSent(log);

        System.out.println("== A fallback is still one notification for the rate limit ==");
        clock.set(at("2026-12-14T10:10"));
        push.failNext("dev-alice", 1, "push timeout");
        print(svc.send("u-1", msg(NotificationType.ORDER_UPDATE, "Order #42 shipped")));
        print(svc.send("u-1", msg(NotificationType.MARKETING, "Winter sale")));
        print(svc.send("u-1", msg(NotificationType.MARKETING, "New arrivals")));
        print(svc.send("u-1", msg(NotificationType.MARKETING, "Last chance")));
        print(svc.send("u-1", msg(NotificationType.OTP, "Your OTP is 7310")));
        printSent(log);

        System.out.println("== Earlier levels and config checks ==");
        print(svc.send("u-404", msg(NotificationType.OTP, "Your OTP is 1111")));
        expectError("blank body", () -> svc.send("u-1", msg(NotificationType.OTP, " ")));
        expectError("route missing", () -> new RoutingPolicy(Map.of(NotificationType.OTP, List.of(Channel.SMS))));
        expectError("route repeats", () -> new RoutingPolicy(Map.of(NotificationType.OTP, List.of(Channel.SMS, Channel.SMS),
                NotificationType.FRAUD_ALERT, List.of(Channel.SMS), NotificationType.ORDER_UPDATE, List.of(Channel.PUSH),
                NotificationType.MARKETING, List.of(Channel.PUSH))));

        System.out.println("== Concurrency: 10 sends for one user at once ==");
        ExecutorService pool = Executors.newFixedThreadPool(10);
        CountDownLatch go = new CountDownLatch(1);
        List<Future<SendResult>> futures = new ArrayList<>();
        for (int i = 0; i < 10; i++) {
            int k = i;
            futures.add(pool.submit(() -> {
                go.await();
                return svc.send("u-9", msg(NotificationType.MARKETING, "Flash sale " + k));
            }));
        }
        go.countDown();
        int sent = 0, limited = 0;
        for (Future<SendResult> f : futures) {
            SendResult r = f.get();
            if (r.status() == Status.SENT) sent++;
            else if (r.reason() == Reason.RATE_LIMITED) limited++;
        }
        pool.shutdown();
        System.out.println("  " + sent + " sent, " + limited + " rate limited, deliveries logged: " + log.drain().size());
    }
}
```

```output
== Fallback by type (Mon 14 Dec 10:00, IST) ==
  N-1  SENT  [SMS FAILED(gateway timeout), EMAIL DELIVERED]
  N-2  SENT  [SMS SKIPPED(NO_ADDRESS), EMAIL DELIVERED]
  N-3  SENT  [SMS SKIPPED(OPTED_OUT), PUSH FAILED(400 bad payload), EMAIL DELIVERED]
  N-4  FAILED ALL_CHANNELS_FAILED  [EMAIL SKIPPED(NO_ADDRESS), PUSH FAILED(push timeout)]
  N-5  REJECTED NO_CHANNEL  [PUSH SKIPPED(NO_ADDRESS), EMAIL SKIPPED(NO_ADDRESS)]
  N-6  REJECTED NO_ADDRESS  [SMS SKIPPED(NO_ADDRESS)]
    > Mon 10:00 EMAIL alice@example.com  Your OTP is 4821
    > Mon 10:00 EMAIL bob@example.com    Your OTP is 5932
    > Mon 10:00 EMAIL carol@example.com  Card used abroad?
== A fallback is still one notification for the rate limit ==
  N-7  SENT  [PUSH FAILED(push timeout), SMS DELIVERED]
  N-8  SENT  [PUSH DELIVERED]
  N-9  SENT  [PUSH DELIVERED]
  N-10 REJECTED RATE_LIMITED  []
  N-11 SENT  [SMS DELIVERED]
    > Mon 10:10 SMS   +91-90000-00001    Order #42 shipped
    > Mon 10:10 PUSH  dev-alice          Winter sale
    > Mon 10:10 PUSH  dev-alice          New arrivals
    > Mon 10:10 SMS   +91-90000-00001    Your OTP is 7310
== Earlier levels and config checks ==
  N-12 REJECTED UNKNOWN_USER  []
blank body: ValidationException - Message body is required
route missing: ValidationException - No route for FRAUD_ALERT
route repeats: ValidationException - Duplicate channel in route for OTP
== Concurrency: 10 sends for one user at once ==
  3 sent, 7 rate limited, deliveries logged: 3
```

### Walkthrough

- N-1 alice OTP: SMS pe "gateway timeout", turant EMAIL pe gaya. Status SENT, aur history mein dono attempts.
- N-2 bob OTP: SMS address nahi, toh SMS `SKIPPED`, EMAIL DELIVERED. Level 1 mein yahi `REJECTED NO_ADDRESS` hota; fallback ne ise bacha liya.
- N-3 carol FRAUD_ALERT: SMS opted out (skip), PUSH fail, EMAIL delivered. Teen-step route ka poora safar ek line mein.
- N-4 dave MARKETING: EMAIL hai hi nahi (skip), PUSH fail. Koi channel nahi bacha: `FAILED ALL_CHANNELS_FAILED`. Ye REJECTED nahi hai, kyunki humne try kiya tha.
- N-5 erin ke paas sirf SMS hai, aur MARKETING ka route PUSH → EMAIL. Kuch usable nahi: `REJECTED NO_CHANNEL`, aur provider ko call hi nahi gayi.
- N-6 bob explicit SMS: Level 1 wala API, wahi `NO_ADDRESS`.
- Rate limit section: N-7 ne push fail hone pe SMS se deliver kiya, phir bhi ek hi token liya. Isliye N-8 aur N-9 gaye, aur chautha (N-10) `RATE_LIMITED`. Agar fallback ne doosra token liya hota toh N-9 hi reject ho jaata.
- N-11 OTP phir bhi gaya: CRITICAL.

::: warn
Fallback ko `try { sms } catch { try { email } catch { ... } }` ki nested chain mein hard-code karna sabse common galti hai. Teesra channel ya naya type aate hi code tootta hai. Route ek list hai, aur ek loop use chalata hai.
:::

## Level 4: retries with backoff, quiet hours, idempotency

::: interview
"Teen cheezein. Ek: provider kabhi timeout deta hai, toh retry karo, par backoff ke saath: 1 minute, 2 minute, 4 minute, phir chhod do. Galat number jaisi permanent failure pe retry mat karo. Do: raat 10 se subah 7 baje tak user ko non-critical notification mat bhejo, uske apne time zone mein; subah 7 baje bhejo. Teen: upstream kabhi same event do baar bhej deta hai. User ko do baar nahi milna chahiye."
:::

### Kya badla aur kyun

1. **Notification ab ek entity hai.** Retry aur deferral ka matlab hai ki notification ek `send()` call se zyada jeeta hai. Isliye naya `Notification` class: id, user, route, attempts, `dead` channels, status, retries, `nextAttemptAt`, aur uska apna lock. `SendResult` record rehta hai, ab wo notification ka ek **snapshot** hai (`statusOf(id)` se kabhi bhi naya snapshot); usme `nextAttemptAt` aur `replayed` jude. Status mein `RETRY_SCHEDULED` aur `DEFERRED` jude; `Attempt` mein `at` (time), kyunki attempts ab alag minutes pe hote hain.
2. **Transient vs permanent.** `DeliveryException` mein `retryable` flag. Ek pass route pe chalta hai: permanent failure pe wo channel `dead` set mein (dobara kabhi try nahi), transient pe agla channel. Pehli delivery jeetti hai. **Fallback pehle, retry baad mein**: SMS timeout hua aur email chal gaya toh retry ki zaroorat hi nahi (OTP ko 1 minute wait nahi karwana).
3. **Retry tab, jab pure pass mein kuch deliver nahi hua aur kam se kam ek failure transient tha.** Backoff `1 min × 2^retries`: 1, 2, 4. `MAX_RETRIES = 3`, yaani pehla try + 3 retries = zyada se zyada 4 tries (10:00, 10:01, 10:03, 10:07). Uske baad `FAILED RETRIES_EXHAUSTED`. Sirf permanent failures hon toh turant `FAILED ALL_CHANNELS_FAILED`.
4. **Retry queue + `processDue()`, koi `sleep` nahi.** Due notifications ek `PriorityQueue<Due>` mein, `(time, seq)` se sorted. Service ko ab constructor mein `Clock` milta hai (pehli baar service ke decisions mein time aaya). `processDue()` clock ka time padhta hai, jo due hai use nikalta hai aur pass chalata hai. Demo mein `clock.set(10:03)` aur `processDue()`: deterministic, aur production mein yahi method ek scheduler har few seconds pe call karega.
5. **Quiet hours user ke zone mein.** `User` ko `ZoneId zone` mila. `QuietHours(22:00, 07:00).deferUntil(now, zone)`: local time `[22:00, 07:00)` mein ho toh agla 07:00 (usi zone mein) lautata hai, warna empty. 22:00 exact quiet hai, 07:00 exact nahi. Non-critical ko `DEFERRED` karke usi due queue mein daal do. Koi retry quiet hours mein due ho jaaye toh wo bhi 07:00 tak ruk jaata hai, retry count kharch kiye bina.
6. **Rate limit token accept ke time.** Deferred notification ne token raat ko hi le liya tha; subah 7 baje deliver hone pe dobara nahi lega. Rule: limit "kitne notifications accept hue" pe hai, aur ek notification ek hi baar ginta hai, chahe fallback ho, retry ho ya deferral.
7. **Idempotency key.** Naya overload `send(userId, message, idempotencyKey)`. `byKey.computeIfAbsent(userId + "|" + key, ...)` atomically pehla notification banata hai. Same key dobara aaye toh kuch nahi bhejte, pehle notification ka snapshot `replayed = true` ke saath lautate hain (wahi id, wahi status). Key user ke scope mein hai: "order-42-delivered" event buyer aur seller dono ko ja sakta hai.

Lock order ek hi direction mein: notification ka lock, phir (andar) limiter/sender/queue ke lock. `processDue()` queue ka lock chhod ke hi notification ka lock leta hai. Isliye deadlock nahi.

`UserDirectory`, `ChannelSender` interface, `SentLog`, `SlidingWindowLog`, `RoutingPolicy` aur Level 1/3 ke `send` overloads bilkul wahi hain. `FakeSender` ko bas failure ke saath `retryable` flag chahiye tha.

| Failure | Example | Kya karte hain |
|---|---|---|
| Transient | timeout, 503, provider throttling | Agla channel try; pass mein kuch deliver nahi hua toh backoff ke saath retry |
| Permanent | 400 bad payload, 550 rejected, invalid number | Channel `dead`, agla channel; retry nahi |
| Sab channels permanent | | `FAILED ALL_CHANNELS_FAILED`, turant |
| 3 retries ke baad bhi transient | | `FAILED RETRIES_EXHAUSTED` |

```java run
import java.time.*;
import java.time.format.DateTimeFormatter;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicLong;

public class Main {

    enum Channel { EMAIL, SMS, PUSH }

    enum Priority { CRITICAL, NORMAL }

    enum NotificationType {
        OTP(Priority.CRITICAL), FRAUD_ALERT(Priority.CRITICAL), ORDER_UPDATE(Priority.NORMAL), MARKETING(Priority.NORMAL);

        final Priority priority;
        NotificationType(Priority priority) { this.priority = priority; }
        boolean critical() { return priority == Priority.CRITICAL; }
    }

    enum Status { PENDING, SENT, REJECTED, FAILED, RETRY_SCHEDULED, DEFERRED }

    enum Reason { NONE, UNKNOWN_USER, OPTED_OUT, NO_ADDRESS, NO_CHANNEL, RATE_LIMITED, ALL_CHANNELS_FAILED, RETRIES_EXHAUSTED, QUIET_HOURS }

    enum Outcome { DELIVERED, FAILED, SKIPPED }

    static final class ValidationException extends RuntimeException {
        ValidationException(String message) { super(message); }
    }

    /** Thrown by a channel sender. Retryable = transient (timeout, 5xx); otherwise permanent (bad payload). */
    static final class DeliveryException extends RuntimeException {
        final boolean retryable;
        DeliveryException(String message, boolean retryable) { super(message); this.retryable = retryable; }
    }

    record Message(NotificationType type, String body) {
        Message {
            if (type == null) throw new ValidationException("Message type is required");
            if (body == null || body.isBlank()) throw new ValidationException("Message body is required");
        }
    }

    /** Level 4 adds the user's zone (for quiet hours). */
    record User(String id, Map<Channel, String> addresses, Set<Channel> optedOut, ZoneId zone) {
        User {
            addresses = Map.copyOf(addresses);
            optedOut = Set.copyOf(optedOut);
            Objects.requireNonNull(zone, "zone");
        }

        Reason check(Channel c) {
            if (optedOut.contains(c)) return Reason.OPTED_OUT;
            return addresses.containsKey(c) ? Reason.NONE : Reason.NO_ADDRESS;
        }
    }

    interface UserDirectory { Optional<User> find(String userId); }

    static final class InMemoryUserDirectory implements UserDirectory {
        private final Map<String, User> users = new ConcurrentHashMap<>();
        void add(User u) { users.put(u.id(), u); }
        @Override public Optional<User> find(String userId) { return Optional.ofNullable(users.get(userId)); }
    }

    interface ChannelSender {
        Channel channel();
        void send(String address, Message message);   // throws DeliveryException on failure
    }

    /** Shared, ordered record of what the fake providers "delivered". */
    static final class SentLog {
        private final List<String> lines = new ArrayList<>();
        synchronized void add(String line) { lines.add(line); }
        synchronized List<String> drain() { List<String> out = List.copyOf(lines); lines.clear(); return out; }
    }

    record Failure(String error, boolean retryable) {}

    static final class FakeSender implements ChannelSender {
        private final Channel channel;
        private final Clock clock;
        private final SentLog log;
        private final Map<String, Deque<Failure>> scripted = new HashMap<>();

        FakeSender(Channel channel, Clock clock, SentLog log) { this.channel = channel; this.clock = clock; this.log = log; }

        @Override public Channel channel() { return channel; }

        /** The next `times` sends to this address fail with this error. */
        synchronized void failNext(String address, int times, String error, boolean retryable) {
            Deque<Failure> q = scripted.computeIfAbsent(address, a -> new ArrayDeque<>());
            for (int i = 0; i < times; i++) q.add(new Failure(error, retryable));
        }

        @Override public synchronized void send(String address, Message m) {
            Failure f = scripted.getOrDefault(address, new ArrayDeque<>()).poll();
            if (f != null) throw new DeliveryException(f.error(), f.retryable());
            log.add(String.format("%s %-5s %-18s %s", show(clock.instant()), channel, address, m.body()));
        }
    }

    interface RateLimiter { boolean tryAcquire(String userId); }

    /** At most `limit` acquisitions per user in any rolling `window`. Check-and-record is atomic per user. */
    static final class SlidingWindowLog implements RateLimiter {
        private final int limit;
        private final Duration window;
        private final Clock clock;
        private final Map<String, Deque<Instant>> logs = new ConcurrentHashMap<>();

        SlidingWindowLog(int limit, Duration window, Clock clock) {
            if (limit < 1) throw new ValidationException("Limit must be at least 1");
            this.limit = limit; this.window = window; this.clock = clock;
        }

        @Override public boolean tryAcquire(String userId) {
            Deque<Instant> log = logs.computeIfAbsent(userId, k -> new ArrayDeque<>());
            synchronized (log) {
                Instant now = clock.instant();
                Instant cutoff = now.minus(window);
                while (!log.isEmpty() && !log.peekFirst().isAfter(cutoff)) log.pollFirst();
                if (log.size() >= limit) return false;
                log.addLast(now);
                return true;
            }
        }
    }

    /** Per-type fallback order. Data, not if-else. */
    static final class RoutingPolicy {
        private final Map<NotificationType, List<Channel>> routes = new EnumMap<>(NotificationType.class);

        RoutingPolicy(Map<NotificationType, List<Channel>> routes) {
            for (NotificationType t : NotificationType.values()) {
                List<Channel> r = routes.get(t);
                if (r == null || r.isEmpty()) throw new ValidationException("No route for " + t);
                if (new HashSet<>(r).size() != r.size()) throw new ValidationException("Duplicate channel in route for " + t);
                this.routes.put(t, List.copyOf(r));
            }
        }

        List<Channel> routeFor(NotificationType t) { return routes.get(t); }
    }

    /** Quiet if the user's local time is in [start, end); the window may cross midnight. */
    record QuietHours(LocalTime start, LocalTime end) {
        Optional<Instant> deferUntil(Instant now, ZoneId zone) {
            ZonedDateTime local = now.atZone(zone);
            LocalTime t = local.toLocalTime();
            boolean quiet = start.isAfter(end)
                    ? !t.isBefore(start) || t.isBefore(end)
                    : !t.isBefore(start) && t.isBefore(end);
            if (!quiet) return Optional.empty();
            LocalDate day = t.isBefore(end) ? local.toLocalDate() : local.toLocalDate().plusDays(1);
            return Optional.of(day.atTime(end).atZone(zone).toInstant());
        }
    }

    record Attempt(Instant at, Channel channel, Outcome outcome, String detail) {}

    record SendResult(String id, Status status, Reason reason, List<Attempt> attempts, Instant nextAttemptAt, boolean replayed) {}

    /** Level 4: a notification outlives one send() call, so it is a mutable entity guarded by its own lock. */
    static final class Notification {
        final long seq;
        final String id, userId;
        final Message message;
        private User user;
        private List<Channel> route = List.of();
        private final List<Attempt> attempts = new ArrayList<>();
        private final Set<Channel> dead = EnumSet.noneOf(Channel.class);
        private Status status = Status.PENDING;
        private Reason reason = Reason.NONE;
        private int retries;
        private Instant nextAttemptAt;

        Notification(long seq, String userId, Message message) {
            this.seq = seq; this.id = "N-" + seq; this.userId = userId; this.message = message;
        }

        synchronized SendResult snapshot(boolean replayed) {
            return new SendResult(id, status, reason, List.copyOf(attempts), nextAttemptAt, replayed);
        }
    }

    record Due(Instant at, long seq, Notification n) {}

    static final class NotificationService {
        static final int MAX_RETRIES = 3;                              // so at most 4 passes in total
        static final Duration BASE_BACKOFF = Duration.ofMinutes(1);

        private final Clock clock;
        private final UserDirectory users;
        private final Map<Channel, ChannelSender> senders = new EnumMap<>(Channel.class);
        private final RateLimiter limiter;
        private final RoutingPolicy routing;
        private final QuietHours quiet;
        private final AtomicLong seq = new AtomicLong();
        private final Map<String, Notification> byId = new ConcurrentHashMap<>();
        private final Map<String, Notification> byKey = new ConcurrentHashMap<>();
        private final PriorityQueue<Due> due = new PriorityQueue<>(Comparator.comparing(Due::at).thenComparingLong(Due::seq));

        NotificationService(Clock clock, UserDirectory users, List<ChannelSender> senders,
                            RateLimiter limiter, RoutingPolicy routing, QuietHours quiet) {
            this.clock = clock; this.users = users; this.limiter = limiter; this.routing = routing; this.quiet = quiet;
            for (ChannelSender s : senders)
                if (this.senders.put(s.channel(), s) != null) throw new ValidationException("Two senders for " + s.channel());
            if (this.senders.size() != Channel.values().length) throw new ValidationException("Every channel needs a sender");
        }

        /** Level 1 API: exactly this channel, no fallback. */
        SendResult send(String userId, Message m, Channel channel) {
            if (channel == null) throw new ValidationException("Channel is required");
            return accept(userId, m, List.of(channel), null);
        }

        /** Level 3 API: route by type, fall back on failure. */
        SendResult send(String userId, Message m) { return send(userId, m, (String) null); }

        /** Level 4 API: the same (user, key) is accepted once; later calls replay the first result. */
        SendResult send(String userId, Message m, String idempotencyKey) {
            if (m == null) throw new ValidationException("Message is required");
            return accept(userId, m, routing.routeFor(m.type()), idempotencyKey);
        }

        SendResult statusOf(String id) {
            Notification n = byId.get(id);
            if (n == null) throw new NoSuchElementException("No notification " + id);
            return n.snapshot(false);
        }

        private SendResult accept(String userId, Message m, List<Channel> route, String key) {
            if (userId == null || userId.isBlank()) throw new ValidationException("userId is required");
            if (m == null) throw new ValidationException("Message is required");
            if (key == null) return admit(create(userId, m), route);
            Notification[] mine = new Notification[1];
            Notification n = byKey.computeIfAbsent(userId + "|" + key, k -> mine[0] = create(userId, m));
            if (n != mine[0]) return n.snapshot(true);                  // duplicate: nothing is sent again
            return admit(n, route);
        }

        private Notification create(String userId, Message m) {
            Notification n = new Notification(seq.incrementAndGet(), userId, m);
            byId.put(n.id, n);
            return n;
        }

        private SendResult admit(Notification n, List<Channel> route) {
            synchronized (n) {
                Optional<User> found = users.find(n.userId);
                if (found.isEmpty()) return reject(n, Reason.UNKNOWN_USER);
                n.user = found.get();
                Instant now = clock.instant();
                List<Channel> usable = new ArrayList<>();
                Reason firstSkip = Reason.NONE;
                for (Channel c : route) {
                    Reason why = n.user.check(c);
                    if (why == Reason.NONE) { usable.add(c); continue; }
                    n.attempts.add(new Attempt(now, c, Outcome.SKIPPED, why.name()));
                    if (firstSkip == Reason.NONE) firstSkip = why;
                }
                // One explicit channel keeps the Level 1 reason; a route with nothing usable is NO_CHANNEL.
                if (usable.isEmpty()) return reject(n, route.size() == 1 ? firstSkip : Reason.NO_CHANNEL);
                n.route = List.copyOf(usable);
                boolean critical = n.message.type().critical();
                // One token per notification, taken once: fallbacks and retries never take another.
                if (!critical && !limiter.tryAcquire(n.user.id())) return reject(n, Reason.RATE_LIMITED);
                Optional<Instant> until = critical ? Optional.empty() : quiet.deferUntil(now, n.user.zone());
                if (until.isPresent()) defer(n, until.get());
                else runPass(n, now);
                return n.snapshot(false);
            }
        }

        /** Runs every due retry or deferred notification, oldest first. No sleeping: the clock decides. */
        List<String> processDue() {
            Instant now = clock.instant();
            List<Notification> ready = new ArrayList<>();
            synchronized (due) {
                while (!due.isEmpty() && !due.peek().at().isAfter(now)) ready.add(due.poll().n());
            }
            List<String> ids = new ArrayList<>();
            for (Notification n : ready) {
                synchronized (n) {
                    Optional<Instant> until = n.message.type().critical() ? Optional.empty() : quiet.deferUntil(now, n.user.zone());
                    if (until.isPresent()) defer(n, until.get());   // a retry that lands in quiet hours waits, no retry used
                    else runPass(n, now);
                }
                ids.add(n.id);
            }
            return ids;
        }

        /** One pass over the route: first delivery wins. Caller holds n's lock. */
        private void runPass(Notification n, Instant now) {
            boolean transientSeen = false;
            for (Channel c : n.route) {
                if (n.dead.contains(c)) continue;
                try {
                    senders.get(c).send(n.user.addresses().get(c), n.message);
                    n.attempts.add(new Attempt(now, c, Outcome.DELIVERED, ""));
                    n.status = Status.SENT; n.reason = Reason.NONE; n.nextAttemptAt = null;
                    return;
                } catch (DeliveryException e) {
                    n.attempts.add(new Attempt(now, c, Outcome.FAILED, e.getMessage()));
                    if (e.retryable) transientSeen = true;
                    else n.dead.add(c);                                 // permanent: never try this channel again
                }
            }
            if (transientSeen && n.retries < MAX_RETRIES) {
                Duration wait = BASE_BACKOFF.multipliedBy(1L << n.retries);   // 1, 2, 4 minutes
                n.retries++;
                n.status = Status.RETRY_SCHEDULED; n.reason = Reason.NONE;
                schedule(n, now.plus(wait));
            } else {
                n.status = Status.FAILED; n.nextAttemptAt = null;
                n.reason = transientSeen ? Reason.RETRIES_EXHAUSTED : Reason.ALL_CHANNELS_FAILED;
            }
        }

        private void defer(Notification n, Instant until) {
            n.status = Status.DEFERRED; n.reason = Reason.QUIET_HOURS;
            schedule(n, until);
        }

        private void schedule(Notification n, Instant at) {
            n.nextAttemptAt = at;
            synchronized (due) { due.add(new Due(at, n.seq, n)); }
        }

        private SendResult reject(Notification n, Reason r) {
            n.status = Status.REJECTED; n.reason = r;
            return n.snapshot(false);
        }
    }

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
    static final DateTimeFormatter FMT = DateTimeFormatter.ofPattern("EEE HH:mm", Locale.ENGLISH);
    static final DateTimeFormatter HM = DateTimeFormatter.ofPattern("HH:mm", Locale.ENGLISH);

    static Instant at(String localDateTime) { return LocalDateTime.parse(localDateTime).atZone(IST).toInstant(); }
    static String show(Instant t) { return FMT.format(t.atZone(IST)); }

    static String describe(SendResult r) {
        return r.id() + " " + r.status() + (r.reason() == Reason.NONE ? "" : " " + r.reason())
                + (r.nextAttemptAt() == null ? "" : " next " + show(r.nextAttemptAt())) + (r.replayed() ? " (replayed)" : "");
    }

    static void print(SendResult r) {
        StringJoiner j = new StringJoiner(", ", "[", "]");
        for (Attempt a : r.attempts())
            j.add(HM.format(a.at().atZone(IST)) + " " + a.channel() + " " + a.outcome() + (a.detail().isEmpty() ? "" : "(" + a.detail() + ")"));
        System.out.println("  " + describe(r) + "  " + j);
    }

    static void printSent(SentLog log) { for (String line : log.drain()) System.out.println("    > " + line); }

    static void tick(MutableClock clock, String time, NotificationService svc) {
        clock.set(at(time));
        StringJoiner j = new StringJoiner(", ");
        for (String id : svc.processDue()) j.add(describe(svc.statusOf(id)));
        System.out.println("-- " + show(clock.instant()) + " processDue: " + (j.length() == 0 ? "nothing due" : j));
    }

    static void expectError(String name, Runnable action) {
        try {
            action.run();
            System.out.println(name + ": no error (unexpected)");
        } catch (RuntimeException e) {
            System.out.println(name + ": " + e.getClass().getSimpleName() + " - " + e.getMessage());
        }
    }

    static Message msg(NotificationType type, String body) { return new Message(type, body); }

    public static void main(String[] args) throws Exception {
        MutableClock clock = new MutableClock(at("2026-12-14T10:00"), IST);
        InMemoryUserDirectory users = new InMemoryUserDirectory();
        users.add(new User("u-1", Map.of(Channel.EMAIL, "alice@example.com", Channel.SMS, "+91-90000-00001", Channel.PUSH, "dev-alice"), Set.of(), IST));
        users.add(new User("u-2", Map.of(Channel.EMAIL, "bob@example.com"), Set.of(), IST));
        users.add(new User("u-3", Map.of(Channel.EMAIL, "carol@example.com", Channel.SMS, "+44-7700-900003", Channel.PUSH, "dev-carol"),
                Set.of(Channel.SMS), ZoneId.of("Europe/London")));
        users.add(new User("u-4", Map.of(Channel.SMS, "+91-90000-00004", Channel.PUSH, "dev-dave"), Set.of(), IST));
        users.add(new User("u-5", Map.of(Channel.SMS, "+91-90000-00005"), Set.of(), IST));
        users.add(new User("u-9", Map.of(Channel.PUSH, "dev-load"), Set.of(), IST));

        SentLog log = new SentLog();
        FakeSender email = new FakeSender(Channel.EMAIL, clock, log);
        FakeSender sms = new FakeSender(Channel.SMS, clock, log);
        FakeSender push = new FakeSender(Channel.PUSH, clock, log);
        RoutingPolicy routing = new RoutingPolicy(Map.of(
                NotificationType.OTP, List.of(Channel.SMS, Channel.EMAIL),
                NotificationType.FRAUD_ALERT, List.of(Channel.SMS, Channel.PUSH, Channel.EMAIL),
                NotificationType.ORDER_UPDATE, List.of(Channel.PUSH, Channel.SMS, Channel.EMAIL),
                NotificationType.MARKETING, List.of(Channel.PUSH, Channel.EMAIL)));
        NotificationService svc = new NotificationService(clock, users, List.of(email, sms, push),
                new SlidingWindowLog(3, Duration.ofHours(1), clock), routing,
                new QuietHours(LocalTime.of(22, 0), LocalTime.of(7, 0)));

        System.out.println("== Retries with backoff (Mon 14 Dec, IST) ==");
        email.failNext("bob@example.com", 2, "smtp 503", true);
        push.failNext("dev-dave", 4, "push timeout", true);
        sms.failNext("+91-90000-00001", 1, "gateway timeout", true);
        push.failNext("dev-carol", 1, "400 bad payload", false);
        email.failNext("carol@example.com", 1, "550 rejected", false);
        print(svc.send("u-2", msg(NotificationType.ORDER_UPDATE, "Order #42 shipped")));
        print(svc.send("u-4", msg(NotificationType.MARKETING, "Winter sale")));
        print(svc.send("u-1", msg(NotificationType.OTP, "Your OTP is 4821")));
        print(svc.send("u-3", msg(NotificationType.FRAUD_ALERT, "Card used abroad?")));
        printSent(log);
        tick(clock, "2026-12-14T10:01", svc);
        tick(clock, "2026-12-14T10:02", svc);
        tick(clock, "2026-12-14T10:03", svc);
        printSent(log);
        tick(clock, "2026-12-14T10:07", svc);
        print(svc.statusOf("N-2"));

        System.out.println("== Quiet hours 22:00-07:00 in the user's zone ==");
        QuietHours qh = new QuietHours(LocalTime.of(22, 0), LocalTime.of(7, 0));
        for (String t : List.of("2026-12-14T21:59", "2026-12-14T22:00", "2026-12-15T06:59", "2026-12-15T07:00"))
            System.out.println("  IST " + t.substring(11) + " quiet? " + qh.deferUntil(at(t), IST).isPresent());
        clock.set(at("2026-12-14T23:30"));
        print(svc.send("u-1", msg(NotificationType.MARKETING, "Weekend deals")));
        print(svc.send("u-3", msg(NotificationType.MARKETING, "Weekend deals")));
        print(svc.send("u-1", msg(NotificationType.OTP, "Your OTP is 7310")));
        printSent(log);
        clock.set(at("2026-12-15T04:00"));
        print(svc.send("u-3", msg(NotificationType.ORDER_UPDATE, "Order #77 packed")));
        tick(clock, "2026-12-15T06:59", svc);
        tick(clock, "2026-12-15T07:00", svc);
        tick(clock, "2026-12-15T12:30", svc);
        printSent(log);

        System.out.println("== Idempotency key ==");
        clock.set(at("2026-12-15T13:00"));
        print(svc.send("u-1", msg(NotificationType.ORDER_UPDATE, "Order #42 delivered"), "order-42-delivered"));
        print(svc.send("u-1", msg(NotificationType.ORDER_UPDATE, "Order #42 delivered"), "order-42-delivered"));
        print(svc.send("u-2", msg(NotificationType.ORDER_UPDATE, "Order #42 delivered"), "order-42-delivered"));
        printSent(log);

        System.out.println("== Earlier levels still hold ==");
        print(svc.send("u-2", msg(NotificationType.MARKETING, "Winter sale"), Channel.PUSH));
        print(svc.send("u-5", msg(NotificationType.MARKETING, "Winter sale")));
        print(svc.send("u-404", msg(NotificationType.OTP, "Your OTP is 1111")));
        expectError("blank body", () -> svc.send("u-1", msg(NotificationType.OTP, " ")));
        expectError("unknown id", () -> svc.statusOf("N-99"));

        System.out.println("== Concurrency: 10 sends for one user at once ==");
        ExecutorService pool = Executors.newFixedThreadPool(10);
        CountDownLatch go = new CountDownLatch(1);
        List<Future<SendResult>> futures = new ArrayList<>();
        for (int i = 0; i < 10; i++) {
            int k = i;
            futures.add(pool.submit(() -> {
                go.await();
                return svc.send("u-9", msg(NotificationType.MARKETING, "Flash sale " + k));
            }));
        }
        go.countDown();
        int sent = 0, limited = 0;
        for (Future<SendResult> f : futures) {
            SendResult r = f.get();
            if (r.status() == Status.SENT) sent++;
            else if (r.reason() == Reason.RATE_LIMITED) limited++;
        }
        pool.shutdown();
        System.out.println("  " + sent + " sent, " + limited + " rate limited, deliveries logged: " + log.drain().size());
    }
}
```

```output
== Retries with backoff (Mon 14 Dec, IST) ==
  N-1 RETRY_SCHEDULED next Mon 10:01  [10:00 PUSH SKIPPED(NO_ADDRESS), 10:00 SMS SKIPPED(NO_ADDRESS), 10:00 EMAIL FAILED(smtp 503)]
  N-2 RETRY_SCHEDULED next Mon 10:01  [10:00 EMAIL SKIPPED(NO_ADDRESS), 10:00 PUSH FAILED(push timeout)]
  N-3 SENT  [10:00 SMS FAILED(gateway timeout), 10:00 EMAIL DELIVERED]
  N-4 FAILED ALL_CHANNELS_FAILED  [10:00 SMS SKIPPED(OPTED_OUT), 10:00 PUSH FAILED(400 bad payload), 10:00 EMAIL FAILED(550 rejected)]
    > Mon 10:00 EMAIL alice@example.com  Your OTP is 4821
-- Mon 10:01 processDue: N-1 RETRY_SCHEDULED next Mon 10:03, N-2 RETRY_SCHEDULED next Mon 10:03
-- Mon 10:02 processDue: nothing due
-- Mon 10:03 processDue: N-1 SENT, N-2 RETRY_SCHEDULED next Mon 10:07
    > Mon 10:03 EMAIL bob@example.com    Order #42 shipped
-- Mon 10:07 processDue: N-2 FAILED RETRIES_EXHAUSTED
  N-2 FAILED RETRIES_EXHAUSTED  [10:00 EMAIL SKIPPED(NO_ADDRESS), 10:00 PUSH FAILED(push timeout), 10:01 PUSH FAILED(push timeout), 10:03 PUSH FAILED(push timeout), 10:07 PUSH FAILED(push timeout)]
== Quiet hours 22:00-07:00 in the user's zone ==
  IST 21:59 quiet? false
  IST 22:00 quiet? true
  IST 06:59 quiet? true
  IST 07:00 quiet? false
  N-5 DEFERRED QUIET_HOURS next Tue 07:00  []
  N-6 SENT  [23:30 PUSH DELIVERED]
  N-7 SENT  [23:30 SMS DELIVERED]
    > Mon 23:30 PUSH  dev-carol          Weekend deals
    > Mon 23:30 SMS   +91-90000-00001    Your OTP is 7310
  N-8 DEFERRED QUIET_HOURS next Tue 12:30  [04:00 SMS SKIPPED(OPTED_OUT)]
-- Tue 06:59 processDue: nothing due
-- Tue 07:00 processDue: N-5 SENT
-- Tue 12:30 processDue: N-8 SENT
    > Tue 07:00 PUSH  dev-alice          Weekend deals
    > Tue 12:30 PUSH  dev-carol          Order #77 packed
== Idempotency key ==
  N-9 SENT  [13:00 PUSH DELIVERED]
  N-9 SENT (replayed)  [13:00 PUSH DELIVERED]
  N-10 SENT  [13:00 PUSH SKIPPED(NO_ADDRESS), 13:00 SMS SKIPPED(NO_ADDRESS), 13:00 EMAIL DELIVERED]
    > Tue 13:00 PUSH  dev-alice          Order #42 delivered
    > Tue 13:00 EMAIL bob@example.com    Order #42 delivered
== Earlier levels still hold ==
  N-11 REJECTED NO_ADDRESS  [13:00 PUSH SKIPPED(NO_ADDRESS)]
  N-12 REJECTED NO_CHANNEL  [13:00 PUSH SKIPPED(NO_ADDRESS), 13:00 EMAIL SKIPPED(NO_ADDRESS)]
  N-13 REJECTED UNKNOWN_USER  []
blank body: ValidationException - Message body is required
unknown id: NoSuchElementException - No notification N-99
== Concurrency: 10 sends for one user at once ==
  3 sent, 7 rate limited, deliveries logged: 3
```

### Walkthrough

- N-1 bob ORDER_UPDATE: PUSH aur SMS skip (address nahi), EMAIL pe 503. Pass mein kuch deliver nahi hua, failure transient: `RETRY_SCHEDULED next 10:01`. 10:01 pe phir 503, agla 10:03 (2 minute). 10:03 pe chal gaya.
- N-2 dave MARKETING: har baar push timeout. Tries 10:00, 10:01 (+1), 10:03 (+2), 10:07 (+4). Chautha try bhi fail, 3 retries khatam: `FAILED RETRIES_EXHAUSTED`. Final history mein paanch entries: ek skip aur chaar fails.
- N-3 alice OTP: SMS timeout (transient), par EMAIL turant chal gaya. Koi retry schedule nahi hua: fallback pehle.
- N-4 carol FRAUD_ALERT: PUSH aur EMAIL dono permanent fail, toh turant `FAILED ALL_CHANNELS_FAILED`, koi retry nahi. Dhyan do: carol London mein hai aur 10:00 IST wahan 04:30 hai, quiet hours. FRAUD_ALERT CRITICAL hai, isliye quiet hours bhi bypass.
- 10:02 pe `processDue()` ne kuch nahi kiya: koi bhi notification time se pehle nahi chalta.
- Quiet hours ke chaar boundary checks: 21:59 nahi, 22:00 haan, 06:59 haan, 07:00 nahi.
- Mon 23:30 IST: alice (IST) ka MARKETING `DEFERRED next Tue 07:00`. Carol ke liye wahi moment London mein 18:00 hai, toh uska push turant gaya. Alice ka OTP CRITICAL hai, turant gaya.
- Tue 04:00 IST = Mon 22:30 London: carol ka ORDER_UPDATE deferred, London ke 07:00 tak, jo IST mein **12:30** hai. 07:00 IST pe alice ka message gaya, 12:30 pe carol ka.
- Idempotency: N-9 bheja, same key dobara aaya toh `N-9 SENT (replayed)` aur provider log mein sirf ek delivery. Bob ke liye same key ek naya notification (N-10) hai, kyunki key user ke scope mein hai.
- Earlier levels ke checks aur 10 threads wala demo waise hi chal rahe hain.

::: warn
Retry ko `Thread.sleep(backoff)` ke saath `send()` ke andar loop mein likhna: caller ka thread 7 minute block, demo non-deterministic, aur process restart pe saare pending retries gayab. Retry ek **scheduled kaam** hai: due time store karo, aur ek alag `processDue()` use uthaye.
:::

::: note
Is demo mein idempotency key ka store hamesha ke liye hai. Production mein dedupe entries ko TTL chahiye (jaise 24 ghante), warna memory/DB bas badhti rahegi. Scale section dekho.
:::

## Follow-up: Token bucket instead?

::: interview
"Tumne har user ke liye timestamps ka deque rakha. Agar limit 3 nahi, 1000 per hour ho, aur 5 crore users hon? Aur token bucket kyun nahi?"
:::

Sliding window log **exact** hai ("kisi bhi 60 minute mein 3"), par uska memory `limit` ke saath badhta hai: 1000/hour ki limit pe ek active user ke 1000 `Instant`. Token bucket har user ke liye sirf do cheezein rakhta hai: kitne tokens bache, aur last refill kab hua. Capacity = burst kitna allowed, refill rate = lambe time ka average.

| | Sliding window log | Token bucket |
|---|---|---|
| Memory per user | O(limit) timestamps | O(1): tokens + last refill |
| Rule | Kisi bhi rolling window mein max N, exact | Burst max = capacity, phir average rate |
| Burst ke baad | Poori window ka wait, phir dobara burst | Har refill interval pe ek, smooth |
| Kab chuno | Chhoti limit, strict product rule ("3 per hour, kabhi 4 nahi") | Badi limit, provider/API quotas, smooth traffic chahiye |

Kyunki service sirf `RateLimiter` interface jaanti hai, token bucket ek naya class hai aur constructor mein pass hota hai; `NotificationService` ki ek line nahi badalti. Neeche teeno limiters ek hi timeline pe (har limiter ka apna state, har scenario ka apna user):

```java run
import java.time.*;
import java.time.temporal.ChronoUnit;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;

public class Main {

    interface RateLimiter { boolean tryAcquire(String userId); }

    /** Counter per clock hour. Cheap, but 3 at 10:59 + 3 at 11:00 all pass. */
    static final class FixedWindowCounter implements RateLimiter {
        private final int limit;
        private final Clock clock;
        private final Map<String, Map.Entry<Instant, Integer>> counters = new ConcurrentHashMap<>();

        FixedWindowCounter(int limit, Clock clock) { this.limit = limit; this.clock = clock; }

        @Override public boolean tryAcquire(String userId) {
            Instant window = clock.instant().atZone(clock.getZone()).truncatedTo(ChronoUnit.HOURS).toInstant();
            boolean[] ok = new boolean[1];
            counters.compute(userId, (k, e) -> {
                int used = (e == null || !e.getKey().equals(window)) ? 0 : e.getValue();
                ok[0] = used < limit;
                return Map.entry(window, ok[0] ? used + 1 : used);
            });
            return ok[0];
        }
    }

    /** Same class as Level 2: up to `limit` timestamps per user. */
    static final class SlidingWindowLog implements RateLimiter {
        private final int limit;
        private final Duration window;
        private final Clock clock;
        private final Map<String, Deque<Instant>> logs = new ConcurrentHashMap<>();

        SlidingWindowLog(int limit, Duration window, Clock clock) { this.limit = limit; this.window = window; this.clock = clock; }

        @Override public boolean tryAcquire(String userId) {
            Deque<Instant> log = logs.computeIfAbsent(userId, k -> new ArrayDeque<>());
            synchronized (log) {
                Instant now = clock.instant();
                Instant cutoff = now.minus(window);
                while (!log.isEmpty() && !log.peekFirst().isAfter(cutoff)) log.pollFirst();
                if (log.size() >= limit) return false;
                log.addLast(now);
                return true;
            }
        }
    }

    /** Two numbers per user: tokens left and when we last refilled. Burst = capacity, then 1 per `refillEvery`. */
    static final class TokenBucket implements RateLimiter {
        private static final class Bucket {
            int tokens;
            Instant lastRefill;
            Bucket(int tokens, Instant lastRefill) { this.tokens = tokens; this.lastRefill = lastRefill; }
        }

        private final int capacity;
        private final Duration refillEvery;
        private final Clock clock;
        private final Map<String, Bucket> buckets = new ConcurrentHashMap<>();

        TokenBucket(int capacity, Duration refillEvery, Clock clock) {
            this.capacity = capacity; this.refillEvery = refillEvery; this.clock = clock;
        }

        @Override public boolean tryAcquire(String userId) {
            Bucket b = buckets.computeIfAbsent(userId, k -> new Bucket(capacity, clock.instant()));
            synchronized (b) {
                Instant now = clock.instant();
                long earned = Duration.between(b.lastRefill, now).dividedBy(refillEvery);   // whole tokens only
                if (earned > 0) {
                    b.tokens = (int) Math.min(capacity, b.tokens + earned);
                    b.lastRefill = b.lastRefill.plus(refillEvery.multipliedBy(earned));
                }
                if (b.tokens == 0) return false;
                b.tokens--;
                return true;
            }
        }
    }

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

    static void run(String title, String user, List<String> times, MutableClock clock, Map<String, RateLimiter> limiters) {
        System.out.println(title);
        System.out.printf("  %-13s %s%n", "request at", String.join(" ", times));
        for (Map.Entry<String, RateLimiter> e : limiters.entrySet()) {
            StringBuilder marks = new StringBuilder();
            int allowed = 0;
            for (String t : times) {
                clock.set(LocalDateTime.parse("2026-12-14T" + t).atZone(IST).toInstant());
                boolean ok = e.getValue().tryAcquire(user);
                marks.append(ok ? "  Y   " : "  -   ");
                if (ok) allowed++;
            }
            System.out.printf("  %-13s %s = %d allowed%n", e.getKey(), marks, allowed);
        }
    }

    public static void main(String[] args) {
        MutableClock clock = new MutableClock(Instant.EPOCH, IST);
        Map<String, RateLimiter> limiters = new LinkedHashMap<>();
        limiters.put("fixed window", new FixedWindowCounter(3, clock));
        limiters.put("sliding log", new SlidingWindowLog(3, Duration.ofHours(1), clock));
        limiters.put("token bucket", new TokenBucket(3, Duration.ofMinutes(20), clock));

        run("Boundary burst", "u-1", List.of("10:59", "10:59", "10:59", "11:00", "11:00", "11:00"), clock, limiters);
        run("Steady after a burst", "u-2", List.of("10:00", "10:00", "10:00", "10:00", "10:20", "10:30", "10:40", "11:00", "11:00"), clock, limiters);
    }
}
```

```output
Boundary burst
  request at    10:59 10:59 10:59 11:00 11:00 11:00
  fixed window    Y     Y     Y     Y     Y     Y    = 6 allowed
  sliding log     Y     Y     Y     -     -     -    = 3 allowed
  token bucket    Y     Y     Y     -     -     -    = 3 allowed
Steady after a burst
  request at    10:00 10:00 10:00 10:00 10:20 10:30 10:40 11:00 11:00
  fixed window    Y     Y     Y     -     -     -     -     Y     Y    = 5 allowed
  sliding log     Y     Y     Y     -     -     -     -     Y     Y    = 5 allowed
  token bucket    Y     Y     Y     -     Y     -     Y     Y     -    = 6 allowed
```

- Boundary burst: fixed window ne 2 minute mein 6 jaane diye, kyunki 11:00 pe naya counter shuru hua. Sliding log aur token bucket ne 3.
- Steady traffic: token bucket (capacity 3, ek token har 20 minute) ne burst ke baad 10:20 aur 10:40 pe ek-ek jaane diya, smooth. Sliding log ne poore ghante rok ke 11:00 pe phir do diye.
- Dhyan do: token bucket ne 10:00 se 11:00 ke beech **6** jaane diye (3 burst + 10:20, 10:40, 11:00). Wo "average 3 per hour" deta hai, "kisi bhi ghante mein max 3" nahi. Product ka rule strict hai toh sliding log; agar "burst 3, phir dheere dheere" chalega toh bucket. Interview mein ye farak khud bolo, yahi signal hai.

Beech ka raasta bhi hai: **sliding window counter** (pichhli aur abhi ki fixed window ke counts ka weighted sum). O(1) memory aur boundary burst lagbhag khatam, par approximate. Details [Rate limiting](#/topic/hld-20) mein.

## What the interviewer grades

| Kya dekhte hain | Strong signal | Weak signal |
|---|---|---|
| Clarifying | Exception vs result, opt-out ka scope, critical types, "per hour" rolling ya fixed, pooche | Seedha code, "user nahi mila" pe `NullPointerException` |
| Seams | `ChannelSender`, `UserDirectory`, `RateLimiter` interfaces, routes as data, injected `Clock` | `switch (channel)` ke andar provider calls, `Instant.now()` andar |
| Absorbing change | Level 3 mein Level 1 ka `send` zinda, Level 4 mein `SendResult` snapshot ban gaya | Har level pe service ka rewrite, nested try-catch fallback |
| Rate limit correctness | Sliding window, boundary bola, CRITICAL bypass, fallback ek token | Fixed window bina boundary burst ke zikr ke, fallback pe double count |
| Concurrency | Per-user lock mein check + record, threaded demo sirf aggregates print kare | `size()` check aur `add()` alag, ya poori service pe ek global lock |
| Failure handling | Transient vs permanent, backoff, max retries, `processDue` bina sleep | Har failure pe retry, `Thread.sleep` loop, infinite retry |
| Time zones | Quiet hours user ke `ZoneId` mein, 07:00/22:00 boundary tested | Server ke zone mein quiet hours, ek hi zone ka demo |
| Idempotency | Atomic `computeIfAbsent`, key user ke scope mein, replay pe same result | `containsKey` phir `put` (race), ya dedupe hi nahi |

## Common mistakes

- Opt-out, missing address aur unknown user pe exception phenkna, ya chupchaap `return`. Ye normal outcomes hain: result mein status + reason.
- Rate limit validation se pehle lagana: jis user ko bhej hi nahi sakte, uska quota kha jaana.
- OTP / fraud alert ko bhi rate limit mein daalna, ya unhe ginna: login karte hi user ka marketing quota khatam.
- Fixed window counter use karna aur boundary burst ka zikr na karna (10:59 pe 3 + 11:00 pe 3).
- Check-then-act race: `if (log.size() < 3)` aur `log.add(now)` alag steps, bina lock ke. Ek global `synchronized` service bhi galat: ek user doosre ko block karega.
- Fallback ko doosra notification maan ke doosra token lena, ya har retry pe naya token.
- Fallback order code mein hard-code: `if (type == OTP) { sms; catch { email } }`.
- Permanent failures (invalid number, bad payload) ko bhi retry karna, ya retry ki koi maximum na rakhna.
- `Thread.sleep` se backoff: thread block, test slow, restart pe retries gayab.
- Quiet hours server ke time zone mein check karna. London ka user IST ke 23:30 pe 18:00 pe hai, use rokna galat; aur IST ke 04:00 pe uske 22:30 hain, use bhejna galat.
- Idempotency `containsKey` + `put` se: do parallel calls dono "naya" dekh ke dono bhej dete hain.

## Scale follow-up: crores of notifications a day

::: interview
"Ab 5 crore users hain, ek sale pe ek ghante mein 2 crore notifications nikalte hain, aur service 20 instances pe chalti hai. Kya badlega?"
:::

1. **`send()` sirf accept kare, bheje nahi.** Request validate karo, notification row likho, aur event ek queue pe daal do: **har channel ki alag queue** (email, SMS, push) aur har queue ke apne workers. Ek slow SMS gateway push ko nahi rokta. Workers ki sankhya provider ki limit ke hisaab se. Queues aur consumer groups [Message queues, Kafka & pub-sub](#/topic/hld-18) mein; poora pipeline [Design: Notification System](#/topic/hld-d07) mein.
2. **Provider ke rate limits bhi hain.** SMS gateway 500/second deta hai toh workers ke saamne ek global token bucket (per provider) chahiye, aur 429 ko transient failure maan ke backoff. Ye user wale limit se alag limit hai: ek user ko bachata hai, doosra provider ko.
3. **Per-user rate limit distributed.** 20 instances pe in-memory deque kaam nahi karta: limit Redis mein, atomic tareeke se. Sliding log = sorted set (`ZREMRANGEBYSCORE` + `ZCARD` + `ZADD` ek Lua script mein), ya memory bachani ho toh token bucket / sliding window counter ek hash mein. Key pe TTL = window, taaki inactive users ka data khud saaf ho. Details [Rate limiting](#/topic/hld-20) aur [Design: Rate Limiter](#/topic/hld-d02) mein.
4. **Exactly-once-ish delivery: outbox + dedupe.** Notification row aur "bhejna hai" event ek hi DB transaction mein likho (outbox), phir relay queue pe daalta hai, taaki "DB mein likha par event gaya hi nahi" na ho ([CQRS, event sourcing & the outbox pattern](#/topic/hld-19)). Queue at-least-once deliver karti hai, toh worker bhejne se pehle dedupe store (Redis `SET key NX EX 86400`) check kare, aur provider ko bhi notification id idempotency key ki tarah bheje. Isse "exactly once" nahi, par user ko duplicate practically nahi milte. Idempotency keys aur unka TTL [Idempotency & unique ID generation](#/topic/hld-17) mein.
5. **Retries ek delay queue / scheduled table se.** `processDue()` ka distributed roop: `next_attempt_at` indexed column ya delay queue, workers `SKIP LOCKED` / lease se claim karein. Backoff ke saath **jitter** jodo, warna provider wapas aate hi saare retries ek hi second pe toot padenge. Max attempts ke baad dead-letter queue. Circuit breaker se provider down ho toh turant fallback channel pe jao ([Resilience: timeouts, retries, circuit breaker](#/topic/hld-21)).
6. **Quiet hours ka thundering herd.** Lakhon deferred notifications ek saath 07:00 pe due hote hain. Unhe 07:00–07:30 mein spread karo (user id ke hash se offset), aur per-zone batches chalao.

## Quick recap

- Pehle poocho: exception ya result, opt-out ka scope, critical types kaun, "per hour" rolling hai ya clock-hour.
- Level 1: `ChannelSender` aur `UserDirectory` interfaces, fake senders jo log likhte hain, `SendResult(status, reason)`. Caller ki galti = exception, user ki haalat = result.
- Level 2: per-user `SlidingWindowLog` (`Deque<Instant>`), check + record ek per-user lock mein. Validation pehle, CRITICAL na rukta na ginta. Limit pe reject, queue nahi.
- Fixed window ka boundary burst: 10:59 pe 3 + 11:00 pe 3. Sliding log mein nahi hota.
- Level 3: route per type ek data list, ek loop chalata hai. Attempts ka record (DELIVERED/FAILED/SKIPPED). Ek notification = ek token, fallback ho ya na ho.
- Level 4: transient vs permanent; fallback pehle, retry baad mein; backoff 1/2/4 minute, max 3 retries; `processDue()` clock pe, koi sleep nahi.
- Quiet hours `[22:00, 07:00)` user ke `ZoneId` mein, non-critical defer to 07:00; idempotency key `computeIfAbsent` se atomic, replay pe same result.
- Token bucket: O(1) memory, smooth refill, par "average rate", exact rolling limit nahi.
- Scale: per-channel queues + workers, Redis rate limit, outbox + dedupe with TTL, delay queue retries with jitter.

::: card
@q Opt-out, missing address ya unknown user pe exception kyun nahi, result kyun?
@a Kyunki ye caller ki galti nahi, duniya ki haalat hai. Event consumer ko crash nahi hona chahiye, aur support ko "N-7 kyun nahi gaya" ka jawab chahiye. Isliye `REJECTED` + reason enum. Null ya blank input caller ka bug hai, wahan `ValidationException`.
:::

::: card
@q Fixed window counter ka boundary burst problem kya hai?
@a "3 per hour" clock-hour counter pe user 10:59 pe 3 aur 11:00 pe 3 le sakta hai, yaani 2 minute mein 6, kyunki 11:00 pe counter reset ho gaya. Sliding window log pichhle 60 minute ke timestamps dekhta hai, toh 11:00 pe already 3 dikhte hain aur reject.
:::

::: card
@q Sliding window log kaise implement kiya, ek line mein?
@a Per user `Deque<Instant>`; har request pe `now - window` se purane (ya barabar) entries aage se hatao, size < limit ho toh `now` add karke allow, warna reject. Ye sab ek per-user lock mein.
:::

::: card
@q Rate limit pe concurrency bug kya hai aur fix?
@a Check-then-act: do threads ek saath size 2 dekhte hain, dono add karte hain, 4 chale jaate hain. Fix: check aur record ek atomic step, per-user lock (`synchronized` on that user's deque). Global lock nahi, warna ek user doosre ko block karega.
:::

::: card
@q Limit cross hone pe queue kyun nahi kiya, reject kyun?
@a Limit user ko spam se bachane ke liye hai; queue karke baad mein bhejna wahi spam der se hai, aur time-sensitive message (flash sale) baasi ho jaata hai. Queue chupke se badhti hai aur producer ko signal nahi milta. `RATE_LIMITED` saaf back-pressure hai; zaroori cheezein CRITICAL hain aur limit se bahar.
:::

::: card
@q Fallback order code mein kaise rakha?
@a `RoutingPolicy`: `EnumMap<NotificationType, List<Channel>>`, jaise OTP: SMS → EMAIL, MARKETING: PUSH → EMAIL. Constructor har type ka route aur no-duplicates check karta hai. Ek loop route pe chalta hai; pehli delivery jeetti hai. Naya type = config change.
:::

::: card
@q Fallback rate limit mein ek gina jaata hai ya do?
@a Ek. Token notification accept karte waqt ek baar liya jaata hai, channels try karne se pehle. User ko ek hi message mila, toh ek hi gina. Retries aur quiet-hours deferral bhi naya token nahi lete.
:::

::: card
@q Transient aur permanent failure mein kya farak karte ho?
@a Transient (timeout, 503, 429): agla channel try karo, aur pass mein kuch deliver na ho toh backoff ke saath retry. Permanent (invalid number, 400, 550): wo channel `dead`, dobara kabhi nahi; saare permanent hon toh turant FAILED.
:::

::: card
@q Retry bina `Thread.sleep` ke kaise chalaya?
@a Failure pe `nextAttemptAt = now + 1min × 2^retries` set karke notification ek due queue (`PriorityQueue` by time, seq) mein daala. `processDue()` clock padhta hai aur jo due hai uska pass chalata hai. Demo mein `clock.set` + `processDue`, production mein scheduler ise har few seconds pe bulata hai.
:::

::: card
@q Quiet hours kis time zone mein, aur boundary kya hai?
@a User ke `ZoneId` mein, server ke nahi. Window `[22:00, 07:00)`: 22:00 exact quiet, 07:00 exact nahi. Non-critical ko agle 07:00 (user ke zone mein) tak defer karo; London user ka 07:00 IST mein 12:30 hai.
:::

::: card
@q Idempotency key ko thread-safe kaise banaya?
@a `byKey.computeIfAbsent(userId + "|" + key, k -> create(...))`: pehla call atomically notification banata hai, baaki sab wahi object paate hain aur kuch nahi bhejte, bas uska snapshot `replayed = true` ke saath. `containsKey` + `put` race hai. Production mein dedupe entries pe TTL.
:::

::: quiz
@q Limit 3 per rolling hour (sliding log). Alice ke non-critical sends 10:00, 10:20, 10:40 pe SENT hue. 11:00:00 pe naya MARKETING aaya. Result?
@options
- RATE_LIMITED, kyunki window mein abhi bhi 3 hain
- SENT, kyunki 10:00 wala entry 11:00 pe expire ho jaata hai
- SENT, kyunki naya clock-hour shuru hua
- DEFERRED
@answer 2
@explain Entry `<= now - 1h` hata diya jaata hai: 10:00 <= 10:00, toh window mein sirf 10:20 aur 10:40 bache. Teesra option sahi jawab galat wajah se deta hai: wo fixed window ki soch hai.
:::

::: quiz
@q Fixed window counter (3 per clock hour). Ek user 10:59 pe 3 aur 11:00 pe 3 requests bhejta hai. Kitne allow honge?
@options
- 3
- 4
- 5
- 6
@answer 4
@explain 11:00 pe naya window shuru hota hai aur counter 0 se. Isliye 2 minute mein 6. Yahi boundary burst hai jo sliding window log mein nahi hota.
:::

::: quiz
@q Alice ka ORDER_UPDATE: PUSH fail hua, SMS se deliver hua. Limit 3/hour. Uske baad usi ghante mein kitne aur non-critical notifications ja sakte hain?
@options
- 1
- 2
- 3
- 0
@answer 2
@explain Fallback ek hi notification hai, ek hi token. 3 mein se 1 use hua, 2 bache. Agar fallback ne doosra token liya hota toh sirf 1 bachta, jo galat hai.
:::

::: quiz
@q Backoff 1, 2, 4 minute, MAX_RETRIES = 3. Pehla try 10:00 pe, har try transient fail. Aakhri try kab hoga aur final status?
@options
- 10:04, FAILED RETRIES_EXHAUSTED
- 10:07, RETRY_SCHEDULED
- 10:07, FAILED RETRIES_EXHAUSTED
- 10:15, FAILED RETRIES_EXHAUSTED
@answer 3
@explain Tries: 10:00, 10:01 (+1), 10:03 (+2), 10:07 (+4). Teen retries ho gaye, chautha try bhi fail, toh FAILED RETRIES_EXHAUSTED. 10:15 tab aata jab ek aur retry (+8) hota.
:::

::: quiz
@q Quiet hours 22:00–07:00 user ke zone mein. London user (December, UTC+0) ko MARKETING Tue 04:00 IST (UTC+5:30) pe bheja. Kya hoga?
@options
- Turant SENT, kyunki IST mein 04:00 hai par London ka zone check nahi hota
- DEFERRED, Tue 07:00 IST tak
- REJECTED QUIET_HOURS
- DEFERRED, Tue 12:30 IST tak (London 07:00)
@answer 4
@explain Tue 04:00 IST = Mon 22:30 London, jo quiet hours mein hai. Agla 07:00 London ka Tuesday 07:00 hai, jo IST mein 12:30 hai. Quiet hours reject nahi, defer karte hain.
:::

::: quiz
@q OTP ka route SMS → EMAIL. SMS ne timeout (transient) diya, EMAIL deliver ho gaya. Kya hona chahiye?
@options
- SENT; koi retry schedule nahi
- SMS ka retry 1 minute baad, kyunki failure transient tha
- FAILED, kyunki pehla channel fail hua
- SENT, aur SMS ka retry bhi, taaki dono mil jaayein
@answer 1
@explain Retry tab hota hai jab poore pass mein kuch deliver nahi hua. Email se user ko OTP mil gaya; SMS retry karna duplicate OTP bhejna hai. Fallback pehle, retry baad mein.
:::

::: quiz
@q Do threads ek saath `send(u-1, msg, "order-42-delivered")` call karte hain. Kaunsa implementation guarantee deta hai ki user ko ek hi delivery jaaye?
@options
- `if (!seen.containsKey(key)) { seen.put(key, n); deliver(n); }`
- `seen.computeIfAbsent(key, k -> create(...))` aur sirf wahi thread deliver kare jisne object banaya
- Har call deliver kare, provider duplicate khud hata dega
- Key ko `HashSet` mein daal do, bina lock
@answer 2
@explain `computeIfAbsent` ConcurrentHashMap pe atomic hai: ek hi thread object banata hai, doosra wahi object paata hai aur replay lautata hai. `containsKey` + `put` mein dono threads "naya" dekh sakte hain.
:::
