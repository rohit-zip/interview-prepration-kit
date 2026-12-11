# Live feature: Meeting Room Booking

Meeting room booking sunne mein "bas ek list mein insert" lagta hai, isliye interviewer isse pasand karta hai: Level 1 pe sab log 15 minute mein kuch chala dete hain, aur phir har level pe pata chalta hai kisne model sahi socha tha. Isme chhupe traps: overlap ki boundary (10:00–11:00 ke baad 11:00–12:00 allowed hai ya nahi), conflict check ko linear se O(log n) banana, recurring series ko aadha book kar dena, free slot dhoondhne mein kai calendars ka merge, aur do log ek hi second pe "Book" dabaayein toh dono ko room mil jaana. Round ka process [mc-03](#/topic/mc-03) mein hai; `Clock`, `java.time`, custom exceptions aur test harness [mc-02](#/topic/mc-02) mein. Interval ka DSA side (My Calendar, Merge Intervals) [dsa-15](#/topic/dsa-15) mein hai; yahan wahi idea ek chalte hue app ke andar dikhega.

## Problem

::: interview
"Office ke meeting rooms ke liye ek booking system chahiye. Har room ki ek capacity hai. Koi bhi room book kar sake ek start aur end time ke liye, aur cancel kar sake. Ek room mein do meetings overlap nahi honi chahiye. Ek `BookingService` bana do."
:::

Bas itna. "Overlap" ka exact matlab kya hai, time kis zone mein hai, past mein booking ho sakti hai ya nahi, cancel kaun kar sakta hai, ye sab tumhe poochna hai. Interviewer ka plan: Level 1 minute 20 tak chalta hua dikhe, phir search, recurring aur suggestion aayenge.

Ek 60 minute ke round ka rough budget:

| Minute | Kya karna hai |
|---|---|
| 0–5 | Clarifying questions, half-open interval aur zone tay karo |
| 5–20 | Level 1: `Room`, `TimeSlot`, `Booking`, `RoomSchedule`, `BookingService` + demo `main` |
| 20–32 | Level 2: `TreeMap` neighbour check, free rooms, day schedule, achha conflict message |
| 32–46 | Level 3: recurring series, all-or-nothing, series cancel |
| 46–57 | Level 4: free-slot suggestion; concurrency (lock per room) |
| 57–60 | Scale pe kya badlega: DB constraint, locking, holds |

45 minute ho toh Level 3 tak pahunchna achha result hai; suggestion ka algorithm aur per-room lock baat-cheet mein samjhao.

## Clarifying questions

Pehle 3–5 minute sawaal. Jahan interviewer bole "tum decide karo", wahan assumption bolo aur code ke upar comment ya `main` ke pehle print mein likh do.

| Sawaal | Hum kya assume kar rahe hain |
|---|---|
| 10:00–11:00 aur 11:00–12:00 same room mein? | Allowed. Slot **half-open** hai, `[start, end)`: end wala minute agli meeting ka hai. |
| Time kis zone mein? | Ek office, ek zone (IST). Store `Instant`, dikhana aur "din" ka hisaab office zone mein. |
| Past mein booking? | Nahi. `start` abhi se pehle ho toh reject. "Abhi" injected `Clock` se aata hai. |
| Cancel kaun kar sakta hai, kab tak? | Auth scope se bahar, koi bhi id se cancel kare. Jo meeting shuru ho chuki, wo cancel nahi hoti. |
| Capacity Level 1 mein check karein? | Room pe capacity store karo; attendees aane pe (Level 4) check karenge. Search mein capacity Level 2 se. |
| Meeting kitni lambi ho sakti hai, midnight cross kare? | Koi limit nahi, `end > start` kaafi. Midnight cross karne wali booking bhi valid hai (ops war-room). |
| Concurrency? Persistence? | In-memory. Level 1 single-threaded demo; check aur insert ek hi method mein, taaki baad mein ek lock se atomic ho jaaye. |
| Zero-length ya ulti booking? | `end <= start` pe `ValidationException`, chupke se fix nahi. |

::: tip
Pehla sawaal (half-open interval) sabse important hai. Usse do cheezein tay hoti hain: back-to-back meetings allowed hain, aur overlap ka test ek line ka ho jaata hai (`a.start < b.end && b.start < a.end`). Isko bolo, aur demo mein back-to-back wala case zaroor print karo.
:::

## Level 1: rooms, book, cancel, no overlap

::: interview
"Rooms add karo capacity ke saath. `book(room, start, end, organizer)` aur `cancel(bookingId)`. Same room mein overlap hua toh booking reject."
:::

### Design

- `Room(id, capacity)` record, compact constructor mein validation (capacity positive).
- `TimeSlot(start, end)` ek **value object** hai: `end > start` uske constructor mein check hota hai, aur `overlaps()` usi ke andar hai. Har jagah `Instant start, Instant end` do alag parameters pass karne se ye behtar hai: galat slot ban hi nahi sakta, aur overlap ka rule ek jagah hai.
- `Booking(id, roomId, organizer, slot)` record. Booking badalti nahi; cancel matlab hata dena.
- `RoomSchedule`: ek room ki saari bookings. Level 1 mein andar ek `ArrayList` aur linear scan. Ye class hi wo seam hai jahan Level 2 ka `TreeMap` aayega, bina `BookingService` ko chhue.
- `BookingService` ko `Clock` inject hota hai ("past mein booking nahi" ke liye). Ids `AtomicLong` se: `B-1`, `B-2`. Id **conflict check ke baad** banti hai, taaki reject hui booking ek number na kha jaaye.

### Overlap ka ek-line test

Half-open slots `[a.start, a.end)` aur `[b.start, b.end)` overlap karte hain jab `a.start < b.end && b.start < a.end`. Saare cases ek hi condition mein aa jaate hain:

| Existing | Naya | Overlap? | Kyun |
|---|---|---|---|
| 10:00–11:00 | 11:00–12:00 | Nahi | `11:00 < 11:00` false: back-to-back |
| 10:00–11:00 | 09:00–10:00 | Nahi | `10:00 < 10:00` false |
| 10:00–11:00 | 10:30–11:30 | Haan | right side se ghusa |
| 10:00–11:00 | 10:15–10:45 | Haan | poora andar |
| 10:00–11:00 | 08:00–13:00 | Haan | poora dhak liya |

Paanchva case log bhool jaate hain jab wo "start andar hai ya end andar hai" check karte hain: 08:00–13:00 ka na start andar hai na end, phir bhi clash hai. Do-condition wala test isko apne aap pakadta hai.

### Code

```java run
import java.time.*;
import java.time.format.DateTimeFormatter;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicLong;

public class Main {

    static final class ValidationException extends RuntimeException {
        ValidationException(String message) { super(message); }
    }

    static final class BookingConflictException extends RuntimeException {
        BookingConflictException(String message) { super(message); }
    }

    record Room(String id, int capacity) {
        Room {
            if (id == null || id.isBlank()) throw new ValidationException("Room id is required");
            if (capacity <= 0) throw new ValidationException("Capacity must be positive, got " + capacity);
        }
    }

    /** Half-open interval [start, end): a meeting ending at 11:00 does not clash with one starting at 11:00. */
    record TimeSlot(Instant start, Instant end) {
        TimeSlot {
            Objects.requireNonNull(start, "start");
            Objects.requireNonNull(end, "end");
            if (!end.isAfter(start)) throw new ValidationException("End must be after start");
        }

        boolean overlaps(TimeSlot other) {
            return start.isBefore(other.end) && other.start.isBefore(end);
        }
    }

    record Booking(String id, String roomId, String organizer, TimeSlot slot) {}

    /** All bookings of one room. Level 1: a plain list and a linear scan. */
    static final class RoomSchedule {
        private final Room room;
        private final List<Booking> bookings = new ArrayList<>();

        RoomSchedule(Room room) { this.room = room; }

        Room room() { return room; }

        boolean isFree(TimeSlot slot) {
            for (Booking b : bookings) if (b.slot().overlaps(slot)) return false;
            return true;
        }

        void add(Booking b) { bookings.add(b); }

        void remove(Booking b) { bookings.remove(b); }

        List<Booking> all() {
            List<Booking> copy = new ArrayList<>(bookings);
            copy.sort(Comparator.comparing(b -> b.slot().start()));
            return copy;
        }
    }

    // Level 1 is single-threaded; check-then-add becomes atomic per room in Level 4.
    static final class BookingService {
        private final Clock clock;
        private final Map<String, RoomSchedule> rooms = new ConcurrentHashMap<>();
        private final Map<String, Booking> bookings = new ConcurrentHashMap<>();
        private final AtomicLong seq = new AtomicLong();

        BookingService(Clock clock) { this.clock = Objects.requireNonNull(clock, "clock"); }

        void addRoom(Room room) {
            if (rooms.putIfAbsent(room.id(), new RoomSchedule(room)) != null)
                throw new ValidationException("Room " + room.id() + " already exists");
        }

        private RoomSchedule schedule(String roomId) {
            RoomSchedule s = rooms.get(roomId);
            if (s == null) throw new NoSuchElementException("No room " + roomId);
            return s;
        }

        Booking book(String roomId, TimeSlot slot, String organizer) {
            if (organizer == null || organizer.isBlank()) throw new ValidationException("Organizer is required");
            Objects.requireNonNull(slot, "slot");
            RoomSchedule schedule = schedule(roomId);
            if (slot.start().isBefore(clock.instant())) throw new ValidationException("Cannot book in the past");
            if (!schedule.isFree(slot)) throw new BookingConflictException(roomId + " is already booked for that slot");
            Booking b = new Booking("B-" + seq.incrementAndGet(), roomId, organizer, slot);
            schedule.add(b);
            bookings.put(b.id(), b);
            return b;
        }

        void cancel(String bookingId) {
            Booking b = bookings.get(bookingId);
            if (b == null) throw new NoSuchElementException("No booking " + bookingId);
            if (!b.slot().start().isAfter(clock.instant()))
                throw new ValidationException("Cannot cancel " + bookingId + ": it has already started");
            bookings.remove(bookingId);
            schedule(b.roomId()).remove(b);
        }

        List<Booking> bookingsOf(String roomId) { return schedule(roomId).all(); }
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
    static final DateTimeFormatter DAY = DateTimeFormatter.ofPattern("EEE dd MMM", Locale.ENGLISH);
    static final DateTimeFormatter HM = DateTimeFormatter.ofPattern("HH:mm", Locale.ENGLISH);

    static Instant at(String date, String time) { return LocalDateTime.parse(date + "T" + time).atZone(IST).toInstant(); }
    static TimeSlot slot(String date, String from, String to) { return new TimeSlot(at(date, from), at(date, to)); }

    static String show(TimeSlot s) {
        ZonedDateTime a = s.start().atZone(IST), b = s.end().atZone(IST);
        return DAY.format(a) + " " + HM.format(a) + "-" + HM.format(b);
    }

    static void print(Booking b) {
        System.out.printf("%s %s %s %s%n", b.id(), b.roomId(), show(b.slot()), b.organizer());
    }

    static void attempt(String label, Runnable action) {
        try {
            action.run();
        } catch (RuntimeException e) {
            System.out.println(label + ": " + e.getClass().getSimpleName() + " - " + e.getMessage());
        }
    }

    public static void main(String[] args) {
        MutableClock clock = new MutableClock(at("2026-12-11", "15:00"), IST);
        BookingService service = new BookingService(clock);
        service.addRoom(new Room("room-A", 4));
        service.addRoom(new Room("room-B", 8));
        String mon = "2026-12-14";

        System.out.println("== Book (now: Fri 11 Dec 15:00) ==");
        print(service.book("room-A", slot(mon, "10:00", "11:00"), "alice"));
        print(service.book("room-A", slot(mon, "11:00", "12:00"), "bob"));
        print(service.book("room-A", slot(mon, "09:00", "10:00"), "carol"));
        attempt("overlap 10:30-11:30", () -> service.book("room-A", slot(mon, "10:30", "11:30"), "dave"));
        attempt("inside 10:15-10:45", () -> service.book("room-A", slot(mon, "10:15", "10:45"), "dave"));
        attempt("covers 08:00-13:00", () -> service.book("room-A", slot(mon, "08:00", "13:00"), "dave"));
        print(service.book("room-B", slot(mon, "10:30", "11:30"), "dave"));

        System.out.println("== Validation ==");
        attempt("end before start", () -> service.book("room-A", slot(mon, "15:00", "14:00"), "erin"));
        attempt("zero length", () -> service.book("room-A", slot(mon, "15:00", "15:00"), "erin"));
        attempt("unknown room", () -> service.book("room-Z", slot(mon, "15:00", "16:00"), "erin"));
        attempt("in the past", () -> service.book("room-A", slot("2026-12-11", "14:00", "14:30"), "erin"));
        attempt("no organizer", () -> service.book("room-A", slot(mon, "15:00", "16:00"), " "));
        attempt("zero capacity", () -> service.addRoom(new Room("room-X", 0)));
        attempt("duplicate room", () -> service.addRoom(new Room("room-A", 6)));

        System.out.println("== Cancel ==");
        service.cancel("B-2");
        System.out.println("cancelled B-2");
        print(service.book("room-A", slot(mon, "11:00", "12:00"), "erin"));
        attempt("cancel twice", () -> service.cancel("B-2"));
        clock.set(at(mon, "10:30"));
        attempt("cancel running", () -> service.cancel("B-1"));

        System.out.println("== room-A on Mon 14 Dec ==");
        service.bookingsOf("room-A").forEach(Main::print);
    }
}
```

```output
== Book (now: Fri 11 Dec 15:00) ==
B-1 room-A Mon 14 Dec 10:00-11:00 alice
B-2 room-A Mon 14 Dec 11:00-12:00 bob
B-3 room-A Mon 14 Dec 09:00-10:00 carol
overlap 10:30-11:30: BookingConflictException - room-A is already booked for that slot
inside 10:15-10:45: BookingConflictException - room-A is already booked for that slot
covers 08:00-13:00: BookingConflictException - room-A is already booked for that slot
B-4 room-B Mon 14 Dec 10:30-11:30 dave
== Validation ==
end before start: ValidationException - End must be after start
zero length: ValidationException - End must be after start
unknown room: NoSuchElementException - No room room-Z
in the past: ValidationException - Cannot book in the past
no organizer: ValidationException - Organizer is required
zero capacity: ValidationException - Capacity must be positive, got 0
duplicate room: ValidationException - Room room-A already exists
== Cancel ==
cancelled B-2
B-5 room-A Mon 14 Dec 11:00-12:00 erin
cancel twice: NoSuchElementException - No booking B-2
cancel running: ValidationException - Cannot cancel B-1: it has already started
== room-A on Mon 14 Dec ==
B-3 room-A Mon 14 Dec 09:00-10:00 carol
B-1 room-A Mon 14 Dec 10:00-11:00 alice
B-5 room-A Mon 14 Dec 11:00-12:00 erin
```

### Walkthrough

- B-2 (11:00–12:00) aur B-3 (09:00–10:00) dono B-1 (10:00–11:00) ke back-to-back hain, dono accept. Half-open ka asar yahi hai.
- Teen rejects teen alag shapes hain: right side overlap, poora andar, poora dhak liya. Ek hi `overlaps()` teeno pakadta hai.
- Room-B mein 10:30–11:30 chal gaya: conflict sirf same room mein hai.
- "end before start" aur "zero length" `TimeSlot` ke constructor mein hi ruk gaye; `BookingService` tak pahunche hi nahi.
- B-2 cancel hua toh 11:00–12:00 phir se khaali hai: erin ko mil gaya, id B-5 (reject hui bookings ne koi id nahi li).
- Clock 10:30 pe le gaye: B-1 (10:00 se) chal rahi hai, toh cancel reject. Ye rule clock ke bina test hi nahi hota.

::: warn
Classic bug: closed interval maan ke `<=` likh dena (`a.start <= b.end && b.start <= a.end`). Tab 10:00–11:00 ke baad 11:00–12:00 reject ho jaata hai, aur poore din mein back-to-back meetings book hi nahi hoti. Ulta bug bhi hota hai: sirf "naye ka start existing ke andar hai?" check karna, jo 08:00–13:00 jaisi badi booking ko jaane deta hai.
:::

## Level 2: free rooms, day schedule, clear conflicts

::: interview
"Mujhe 10 se 11 ke beech kam se kam 5 logon ka room chahiye, kaun se free hain? Ek room ka aaj ka schedule dikhao. Aur conflict pe sirf 'already booked' mat bolo, batao kis booking se clash hua. Haan, ek room mein hazaaron bookings hon toh tumhara check kitna fast hai?"
:::

### Kya badla aur kyun

Badlav ka bada hissa **`RoomSchedule` ke andar** hai:

- `ArrayList` ki jagah `TreeMap<Instant, Booking>`, start time pe sorted. `isFree(slot)` ab `findConflict(slot)` hai jo `Optional<Booking>` deta hai: clash wali booking hi wapas aati hai, toh message mein uska id, time aur organizer aa jaata hai.
- `findConflict` ab O(log n) hai: `floorEntry(start)` (jo booking hamare start pe ya usse pehle shuru hui) aur `higherEntry(start)` (jo hamare start ke baad shuru hui). Sirf ye do check.
- Naya `overlapping(window)`: `lowerEntry` se pichhli booking (agar wo window mein ghus rahi hai) + `subMap(start, end)`. Day schedule isi se banta hai, aur Level 4 ka suggestion bhi isi ko use karega.

`BookingService` mein: `freeRooms(slot, minCapacity)` aur `scheduleFor(roomId, day)` jude. `book()` ka flow wahi hai, sirf conflict message badla. Constructor mein `ZoneId` aaya, kyunki "Monday ka schedule" ek calendar din hai aur din ka matlab zone ke bina nahi hota. `Room`, `TimeSlot`, `Booking` aur `cancel()` Level 1 jaise hi hain.

`freeRooms` ka order: **capacity ascending, phir id**. Do kaaran: 5 logon ki meeting ke liye pehle 6 seat wala room dikhe, 12 seat wala boardroom bacha rahe; aur `ConcurrentHashMap` ka iteration order random hai, sort ke bina output har run pe alag ho sakta hai.

### Neighbour check kyun kaafi hai

Invariant: ek room ki bookings aapas mein kabhi overlap nahi karti (Level 1 ne ye pakka kiya). Isliye start se sorted list end se bhi sorted hai. Ab naya slot `S` lo:

- `floor` = sabse aakhri booking jiska start <= `S.start`. Usse pehle wali har booking `floor.start` tak khatam ho chuki thi (overlap nahi), yaani `S.start` se pehle. Toh left side mein sirf `floor` clash kar sakti hai: check `floor.end > S.start`.
- `higher` = pehli booking jiska start > `S.start`. Agar `higher.start >= S.end`, toh baad wali sab aur bhi baad shuru hoti hain, clash nahi. Toh right side mein sirf `higher`: check `higher.start < S.end`.

Do lookups, har ek O(log n). Ye wahi trick hai jo LeetCode "My Calendar I" mein hai ([dsa-15](#/topic/dsa-15)), bas yahan wo ek service ke andar hai. Optimisation follow-up mein ise linear scan ke against hazaaron cases pe check kiya hai.

```java run
import java.time.*;
import java.time.format.DateTimeFormatter;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicLong;

public class Main {

    static final class ValidationException extends RuntimeException {
        ValidationException(String message) { super(message); }
    }

    static final class BookingConflictException extends RuntimeException {
        BookingConflictException(String message) { super(message); }
    }

    record Room(String id, int capacity) {
        Room {
            if (id == null || id.isBlank()) throw new ValidationException("Room id is required");
            if (capacity <= 0) throw new ValidationException("Capacity must be positive, got " + capacity);
        }
    }

    /** Half-open interval [start, end): a meeting ending at 11:00 does not clash with one starting at 11:00. */
    record TimeSlot(Instant start, Instant end) {
        TimeSlot {
            Objects.requireNonNull(start, "start");
            Objects.requireNonNull(end, "end");
            if (!end.isAfter(start)) throw new ValidationException("End must be after start");
        }

        boolean overlaps(TimeSlot other) {
            return start.isBefore(other.end) && other.start.isBefore(end);
        }
    }

    record Booking(String id, String roomId, String organizer, TimeSlot slot) {}

    /**
     * Level 2: bookings sorted by start. Bookings in one room never overlap, so sorted by start
     * also means sorted by end, and only the two neighbours of a new slot can clash with it.
     */
    static final class RoomSchedule {
        private final Room room;
        private final TreeMap<Instant, Booking> byStart = new TreeMap<>();

        RoomSchedule(Room room) { this.room = room; }

        Room room() { return room; }

        /** O(log n): the booking starting at or before us, then the first one starting after us. */
        Optional<Booking> findConflict(TimeSlot slot) {
            Map.Entry<Instant, Booking> before = byStart.floorEntry(slot.start());
            if (before != null && before.getValue().slot().end().isAfter(slot.start())) return Optional.of(before.getValue());
            Map.Entry<Instant, Booking> after = byStart.higherEntry(slot.start());
            if (after != null && after.getKey().isBefore(slot.end())) return Optional.of(after.getValue());
            return Optional.empty();
        }

        void add(Booking b) { byStart.put(b.slot().start(), b); }

        void remove(Booking b) { byStart.remove(b.slot().start(), b); }

        /** Bookings that overlap the window, in start order (one may have started before it). */
        List<Booking> overlapping(TimeSlot window) {
            List<Booking> out = new ArrayList<>();
            Map.Entry<Instant, Booking> earlier = byStart.lowerEntry(window.start());
            if (earlier != null && earlier.getValue().slot().end().isAfter(window.start())) out.add(earlier.getValue());
            out.addAll(byStart.subMap(window.start(), true, window.end(), false).values());
            return out;
        }
    }

    static final class BookingService {
        private final Clock clock;
        private final ZoneId zone;
        private final Map<String, RoomSchedule> rooms = new ConcurrentHashMap<>();
        private final Map<String, Booking> bookings = new ConcurrentHashMap<>();
        private final AtomicLong seq = new AtomicLong();

        BookingService(Clock clock, ZoneId zone) {
            this.clock = Objects.requireNonNull(clock, "clock");
            this.zone = Objects.requireNonNull(zone, "zone");
        }

        void addRoom(Room room) {
            if (rooms.putIfAbsent(room.id(), new RoomSchedule(room)) != null)
                throw new ValidationException("Room " + room.id() + " already exists");
        }

        private RoomSchedule schedule(String roomId) {
            RoomSchedule s = rooms.get(roomId);
            if (s == null) throw new NoSuchElementException("No room " + roomId);
            return s;
        }

        Booking book(String roomId, TimeSlot slot, String organizer) {
            if (organizer == null || organizer.isBlank()) throw new ValidationException("Organizer is required");
            Objects.requireNonNull(slot, "slot");
            RoomSchedule schedule = schedule(roomId);
            if (slot.start().isBefore(clock.instant())) throw new ValidationException("Cannot book in the past");
            schedule.findConflict(slot).ifPresent(c -> {
                throw new BookingConflictException(roomId + " is taken: " + c.id() + " " + show(c.slot(), zone) + " by " + c.organizer());
            });
            Booking b = new Booking("B-" + seq.incrementAndGet(), roomId, organizer, slot);
            schedule.add(b);
            bookings.put(b.id(), b);
            return b;
        }

        void cancel(String bookingId) {
            Booking b = bookings.get(bookingId);
            if (b == null) throw new NoSuchElementException("No booking " + bookingId);
            if (!b.slot().start().isAfter(clock.instant()))
                throw new ValidationException("Cannot cancel " + bookingId + ": it has already started");
            bookings.remove(bookingId);
            schedule(b.roomId()).remove(b);
        }

        /** Rooms free for the whole slot with enough seats: smallest room first, then by id. */
        List<Room> freeRooms(TimeSlot slot, int minCapacity) {
            if (minCapacity <= 0) throw new ValidationException("Minimum capacity must be positive, got " + minCapacity);
            return rooms.values().stream()
                    .filter(s -> s.room().capacity() >= minCapacity)
                    .filter(s -> s.findConflict(slot).isEmpty())
                    .map(RoomSchedule::room)
                    .sorted(Comparator.comparingInt(Room::capacity).thenComparing(Room::id))
                    .toList();
        }

        /** Everything that touches the given calendar day in the office zone. */
        List<Booking> scheduleFor(String roomId, LocalDate day) {
            TimeSlot window = new TimeSlot(day.atStartOfDay(zone).toInstant(), day.plusDays(1).atStartOfDay(zone).toInstant());
            return schedule(roomId).overlapping(window);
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
    static final DateTimeFormatter DAY = DateTimeFormatter.ofPattern("EEE dd MMM", Locale.ENGLISH);
    static final DateTimeFormatter HM = DateTimeFormatter.ofPattern("HH:mm", Locale.ENGLISH);

    static Instant at(String date, String time) { return LocalDateTime.parse(date + "T" + time).atZone(IST).toInstant(); }
    static TimeSlot slot(String date, String from, String to) { return new TimeSlot(at(date, from), at(date, to)); }

    static String show(TimeSlot s, ZoneId zone) {
        ZonedDateTime a = s.start().atZone(zone), b = s.end().atZone(zone);
        String end = a.toLocalDate().equals(b.toLocalDate()) ? HM.format(b) : DAY.format(b) + " " + HM.format(b);
        return DAY.format(a) + " " + HM.format(a) + "-" + end;
    }

    static void print(Booking b) {
        System.out.printf("%s %s %s %s%n", b.id(), b.roomId(), show(b.slot(), IST), b.organizer());
    }

    static String ids(List<Room> rooms) { return rooms.stream().map(r -> r.id() + "(" + r.capacity() + ")").toList().toString(); }

    static void attempt(String label, Runnable action) {
        try {
            action.run();
        } catch (RuntimeException e) {
            System.out.println(label + ": " + e.getClass().getSimpleName() + " - " + e.getMessage());
        }
    }

    public static void main(String[] args) {
        MutableClock clock = new MutableClock(at("2026-12-11", "15:00"), IST);
        BookingService service = new BookingService(clock, IST);
        service.addRoom(new Room("room-A", 4));
        service.addRoom(new Room("room-B", 8));
        service.addRoom(new Room("room-C", 12));
        service.addRoom(new Room("room-D", 6));
        String mon = "2026-12-14";

        System.out.println("== Bookings ==");
        print(service.book("room-A", slot(mon, "09:00", "10:00"), "carol"));
        print(service.book("room-A", slot(mon, "10:00", "11:00"), "alice"));
        print(service.book("room-A", slot(mon, "11:00", "12:00"), "bob"));
        print(service.book("room-D", slot(mon, "10:30", "11:30"), "dave"));
        print(service.book("room-B", slot(mon, "14:00", "15:00"), "erin"));
        print(service.book("room-C", slot(mon, "09:30", "10:15"), "frank"));
        print(service.book("room-C", new TimeSlot(at("2026-12-13", "23:00"), at(mon, "01:00")), "ops"));

        System.out.println("== Conflicts name the clashing booking ==");
        attempt("room-A 10:30-11:30", () -> service.book("room-A", slot(mon, "10:30", "11:30"), "gita"));
        attempt("room-D 10:00-10:45", () -> service.book("room-D", slot(mon, "10:00", "10:45"), "gita"));
        attempt("room-C 00:30-02:00", () -> service.book("room-C", slot(mon, "00:30", "02:00"), "gita"));
        print(service.book("room-D", slot(mon, "11:30", "12:00"), "gita"));

        System.out.println("== Free rooms ==");
        System.out.println("Mon 10:00-11:00, 5+ seats: " + ids(service.freeRooms(slot(mon, "10:00", "11:00"), 5)));
        System.out.println("Mon 10:15-10:30, 6+ seats: " + ids(service.freeRooms(slot(mon, "10:15", "10:30"), 6)));
        System.out.println("Mon 12:00-13:00, 1+ seats: " + ids(service.freeRooms(slot(mon, "12:00", "13:00"), 1)));
        System.out.println("Mon 10:30-11:00, 9+ seats: " + ids(service.freeRooms(slot(mon, "10:30", "11:00"), 9)));

        System.out.println("== room-C on Mon 14 Dec ==");
        service.scheduleFor("room-C", LocalDate.parse(mon)).forEach(Main::print);
        System.out.println("== room-A on Mon 14 Dec ==");
        service.scheduleFor("room-A", LocalDate.parse(mon)).forEach(Main::print);

        System.out.println("== Validation ==");
        attempt("min capacity 0", () -> service.freeRooms(slot(mon, "12:00", "13:00"), 0));
        attempt("unknown room", () -> service.scheduleFor("room-Z", LocalDate.parse(mon)));
    }
}
```

```output
== Bookings ==
B-1 room-A Mon 14 Dec 09:00-10:00 carol
B-2 room-A Mon 14 Dec 10:00-11:00 alice
B-3 room-A Mon 14 Dec 11:00-12:00 bob
B-4 room-D Mon 14 Dec 10:30-11:30 dave
B-5 room-B Mon 14 Dec 14:00-15:00 erin
B-6 room-C Mon 14 Dec 09:30-10:15 frank
B-7 room-C Sun 13 Dec 23:00-Mon 14 Dec 01:00 ops
== Conflicts name the clashing booking ==
room-A 10:30-11:30: BookingConflictException - room-A is taken: B-2 Mon 14 Dec 10:00-11:00 by alice
room-D 10:00-10:45: BookingConflictException - room-D is taken: B-4 Mon 14 Dec 10:30-11:30 by dave
room-C 00:30-02:00: BookingConflictException - room-C is taken: B-7 Sun 13 Dec 23:00-Mon 14 Dec 01:00 by ops
B-8 room-D Mon 14 Dec 11:30-12:00 gita
== Free rooms ==
Mon 10:00-11:00, 5+ seats: [room-B(8)]
Mon 10:15-10:30, 6+ seats: [room-D(6), room-B(8), room-C(12)]
Mon 12:00-13:00, 1+ seats: [room-A(4), room-D(6), room-B(8), room-C(12)]
Mon 10:30-11:00, 9+ seats: [room-C(12)]
== room-C on Mon 14 Dec ==
B-7 room-C Sun 13 Dec 23:00-Mon 14 Dec 01:00 ops
B-6 room-C Mon 14 Dec 09:30-10:15 frank
== room-A on Mon 14 Dec ==
B-1 room-A Mon 14 Dec 09:00-10:00 carol
B-2 room-A Mon 14 Dec 10:00-11:00 alice
B-3 room-A Mon 14 Dec 11:00-12:00 bob
== Validation ==
min capacity 0: ValidationException - Minimum capacity must be positive, got 0
unknown room: NoSuchElementException - No room room-Z
```

### Walkthrough

- room-A 10:30–11:30 B-2 (10:00–11:00) aur B-3 (11:00–12:00) dono se takrata hai; message pehli clash (`floor` side, B-2) naam se batata hai. Sab clashes chahiye toh `overlapping(slot)` use karo.
- room-D 10:00–10:45: `floor` kuch nahi (room-D ki pehli booking 10:30 pe hai), `higher` = B-4, aur 10:30 < 10:45, toh clash. Right-side check ka case.
- room-C 00:30–02:00: B-7 raat 23:00 (Sunday) se 01:00 (Monday) tak hai. `floor` ne usse pakda, kyunki wo hamare start se pehle shuru hui aur baad mein khatam.
- Free rooms 10:00–11:00, 5+: room-A chhota hai, room-D mein 10:30 se dave, room-C mein 10:15 tak frank. Sirf room-B.
- 10:15–10:30, 6+: room-C ka frank 10:15 pe khatam aur room-D ka dave 10:30 pe shuru, dono boundaries half-open hain, toh teeno free. Order capacity se: D(6), B(8), C(12).
- room-C ka Monday schedule Sunday raat wali B-7 bhi dikhata hai: wo Monday 00:00–01:00 ko gher rahi hai. Sirf `subMap(dayStart, dayEnd)` karte toh ye chhoot jaati; isliye `lowerEntry` wala extra check.

::: tip
Interviewer poochhe "conflict check ka complexity?": Level 1 O(n) tha, Level 2 O(log n) hai, aur bolo *kyun* do neighbours kaafi hain (no-overlap invariant). Sirf "TreeMap use kiya" bolna kaafi nahi; proof hi signal hai.
:::

## Level 3: recurring bookings

::: interview
"Team ka weekly sync hai, har Monday 10 se 10:30, agle 4 hafte. Daily stand-up har weekday, 18 tarikh tak. Agar kisi ek din room pehle se booked ho toh kya karoge? Aur kabhi ek din ki meeting cancel karni hoti hai, kabhi poori series."
:::

### Kya badla aur kyun

Pehle clarify karo, kyunki yahan do sahi jawab hain:

| Option | Kya hota hai | Kab theek |
|---|---|---|
| **All-or-nothing** (hamara default) | Ek bhi occurrence clash kare toh kuch book nahi; error mein **har** clashing occurrence | Series ka matlab "har baar same room"; user ek baar mein sab fix kare |
| Skip-conflicting | Jo free hain wo book, clashing wale report | User ko "zyada se zyada" chahiye, baaki ke liye alag room dhoondhega |

Hum all-or-nothing lete hain, aur skip-conflicting ek flag (`ConflictPolicy`) se baad mein aa sakta hai: check wala loop same rehta hai, bas "throw" ki jagah "skip" hoga.

Naye types:

- `Frequency` enum with behaviour: `DAILY`, `WEEKDAYS`, `WEEKLY`, har ek ka `next(date)` aur `minGapDays`. Naya pattern (e.g. "har doosra Tuesday") ek naya enum constant hai, service ka code nahi.
- `Recurrence(frequency, count, until)`: ya count ya end date (inclusive), dono nahi. Max 52 occurrences, warna "until 2099" hazaaron bookings bana dega. `expand(first, zone)` saare `TimeSlot` banata hai.
- `Booking` mein `seriesId` juda (one-off ke liye `null`). Record ka ek field badha, isliye `store()` helper mein naya argument; baaki code same.
- `SeriesConflictException` mein `conflicts()` list: har clash ek line mein.

`BookingService` mein:

- `bookSeries()`: pehle saare occurrences check (kuch nahi likha), phir agar sab free hain toh saare store. Do alag loops, yahi all-or-nothing hai.
- `cancel(bookingId)` Level 1 wala hi hai: ek occurrence cancel karna bas ek booking cancel karna hai. Koi naya code nahi.
- `cancelSeries(seriesId)`: sirf wo occurrences jo abhi shuru nahi hui. Pichhli meetings history hain, unhe chhedna galat hai.
- Validation ka common hissa `validate()` mein nikala, `book` aur `bookSeries` dono use karte hain.

`Room`, `TimeSlot`, `RoomSchedule` (TreeMap, `findConflict`, `overlapping`), `freeRooms` aur `scheduleFor` Level 2 jaise hi hain.

### Occurrences wall clock mein banao

"Har Monday 10:00" ka matlab hai office ki ghadi mein 10:00. Isliye `expand` `LocalDateTime` pe `plusWeeks(1)` karta hai aur har occurrence ko zone se `Instant` banata hai. `Instant` pe `Duration.ofDays(7)` jodna DST wale zone mein galat hai: March mein switch ke baad meeting 09:00 ya 11:00 pe aa jaayegi. IST mein DST nahi hai, par code zone-agnostic rakho; agla office London mein ho sakta hai.

Ek aur edge: meeting apne repeat interval se lambi na ho. Daily series mein 25 ghante ki meeting apni hi agli occurrence se takrayegi, toh `expand` hi reject karta hai.

```java run
import java.time.*;
import java.time.format.DateTimeFormatter;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicLong;

public class Main {

    static final class ValidationException extends RuntimeException {
        ValidationException(String message) { super(message); }
    }

    static final class BookingConflictException extends RuntimeException {
        BookingConflictException(String message) { super(message); }
    }

    record Room(String id, int capacity) {
        Room {
            if (id == null || id.isBlank()) throw new ValidationException("Room id is required");
            if (capacity <= 0) throw new ValidationException("Capacity must be positive, got " + capacity);
        }
    }

    /** Half-open interval [start, end): a meeting ending at 11:00 does not clash with one starting at 11:00. */
    record TimeSlot(Instant start, Instant end) {
        TimeSlot {
            Objects.requireNonNull(start, "start");
            Objects.requireNonNull(end, "end");
            if (!end.isAfter(start)) throw new ValidationException("End must be after start");
        }

        boolean overlaps(TimeSlot other) {
            return start.isBefore(other.end) && other.start.isBefore(end);
        }
    }

    /** seriesId is null for a one-off booking. */
    record Booking(String id, String roomId, String organizer, TimeSlot slot, String seriesId) {}

    /** Every occurrence that clashed, so the user can fix them all in one go. */
    static final class SeriesConflictException extends RuntimeException {
        private final List<String> conflicts;

        SeriesConflictException(int total, List<String> conflicts) {
            super(conflicts.size() + " of " + total + " occurrences clash, nothing was booked");
            this.conflicts = List.copyOf(conflicts);
        }

        List<String> conflicts() { return conflicts; }
    }

    enum Frequency {
        DAILY(1), WEEKDAYS(1), WEEKLY(7);

        private final int minGapDays;

        Frequency(int minGapDays) { this.minGapDays = minGapDays; }

        int minGapDays() { return minGapDays; }

        LocalDate next(LocalDate d) {
            return switch (this) {
                case DAILY -> d.plusDays(1);
                case WEEKLY -> d.plusWeeks(1);
                case WEEKDAYS -> {
                    LocalDate n = d.plusDays(1);
                    while (isWeekend(n)) n = n.plusDays(1);
                    yield n;
                }
            };
        }

        static boolean isWeekend(LocalDate d) {
            return d.getDayOfWeek() == DayOfWeek.SATURDAY || d.getDayOfWeek() == DayOfWeek.SUNDAY;
        }
    }

    /** Either a count or an inclusive end date, never both. */
    record Recurrence(Frequency frequency, int count, LocalDate until) {
        static final int MAX_OCCURRENCES = 52;

        Recurrence {
            Objects.requireNonNull(frequency, "frequency");
            if (count < 0) throw new ValidationException("Count cannot be negative, got " + count);
            if ((count > 0) == (until != null)) throw new ValidationException("Give either a count or an end date");
            if (count > MAX_OCCURRENCES) throw new ValidationException("At most " + MAX_OCCURRENCES + " occurrences, got " + count);
        }

        static Recurrence times(Frequency f, int count) {
            if (count <= 0) throw new ValidationException("Count must be positive, got " + count);
            return new Recurrence(f, count, null);
        }

        static Recurrence until(Frequency f, LocalDate last) { return new Recurrence(f, 0, Objects.requireNonNull(last, "until")); }

        /** Wall-clock maths in the office zone: "every Monday 10:00" stays 10:00 local. */
        List<TimeSlot> expand(TimeSlot first, ZoneId zone) {
            LocalDateTime start = LocalDateTime.ofInstant(first.start(), zone);
            Duration length = Duration.between(start, LocalDateTime.ofInstant(first.end(), zone));
            if (length.compareTo(Duration.ofDays(frequency.minGapDays())) > 0)
                throw new ValidationException("A " + length.toHours() + "h meeting cannot repeat " + frequency);
            if (frequency == Frequency.WEEKDAYS && Frequency.isWeekend(start.toLocalDate()))
                throw new ValidationException("A weekday series cannot start on " + start.getDayOfWeek());
            if (until != null && until.isBefore(start.toLocalDate()))
                throw new ValidationException("End date " + until + " is before the first meeting");
            List<TimeSlot> out = new ArrayList<>();
            for (LocalDate d = start.toLocalDate(); count > 0 ? out.size() < count : !d.isAfter(until); d = frequency.next(d)) {
                if (out.size() == MAX_OCCURRENCES) throw new ValidationException("Series is longer than " + MAX_OCCURRENCES + " occurrences");
                LocalDateTime s = d.atTime(start.toLocalTime());
                out.add(new TimeSlot(s.atZone(zone).toInstant(), s.plus(length).atZone(zone).toInstant()));
            }
            return out;
        }
    }

    record Series(String id, List<Booking> occurrences) {}

    /**
     * Level 2: bookings sorted by start. Bookings in one room never overlap, so sorted by start
     * also means sorted by end, and only the two neighbours of a new slot can clash with it.
     */
    static final class RoomSchedule {
        private final Room room;
        private final TreeMap<Instant, Booking> byStart = new TreeMap<>();

        RoomSchedule(Room room) { this.room = room; }

        Room room() { return room; }

        /** O(log n): the booking starting at or before us, then the first one starting after us. */
        Optional<Booking> findConflict(TimeSlot slot) {
            Map.Entry<Instant, Booking> before = byStart.floorEntry(slot.start());
            if (before != null && before.getValue().slot().end().isAfter(slot.start())) return Optional.of(before.getValue());
            Map.Entry<Instant, Booking> after = byStart.higherEntry(slot.start());
            if (after != null && after.getKey().isBefore(slot.end())) return Optional.of(after.getValue());
            return Optional.empty();
        }

        void add(Booking b) { byStart.put(b.slot().start(), b); }

        void remove(Booking b) { byStart.remove(b.slot().start(), b); }

        /** Bookings that overlap the window, in start order (one may have started before it). */
        List<Booking> overlapping(TimeSlot window) {
            List<Booking> out = new ArrayList<>();
            Map.Entry<Instant, Booking> earlier = byStart.lowerEntry(window.start());
            if (earlier != null && earlier.getValue().slot().end().isAfter(window.start())) out.add(earlier.getValue());
            out.addAll(byStart.subMap(window.start(), true, window.end(), false).values());
            return out;
        }
    }

    static final class BookingService {
        private final Clock clock;
        private final ZoneId zone;
        private final Map<String, RoomSchedule> rooms = new ConcurrentHashMap<>();
        private final Map<String, Booking> bookings = new ConcurrentHashMap<>();
        private final Map<String, Series> series = new ConcurrentHashMap<>();
        private final AtomicLong seq = new AtomicLong();
        private final AtomicLong seriesSeq = new AtomicLong();

        BookingService(Clock clock, ZoneId zone) {
            this.clock = Objects.requireNonNull(clock, "clock");
            this.zone = Objects.requireNonNull(zone, "zone");
        }

        void addRoom(Room room) {
            if (rooms.putIfAbsent(room.id(), new RoomSchedule(room)) != null)
                throw new ValidationException("Room " + room.id() + " already exists");
        }

        private RoomSchedule schedule(String roomId) {
            RoomSchedule s = rooms.get(roomId);
            if (s == null) throw new NoSuchElementException("No room " + roomId);
            return s;
        }

        private void validate(String organizer, TimeSlot slot) {
            if (organizer == null || organizer.isBlank()) throw new ValidationException("Organizer is required");
            Objects.requireNonNull(slot, "slot");
            if (slot.start().isBefore(clock.instant())) throw new ValidationException("Cannot book in the past");
        }

        private String describe(Booking c) { return c.id() + " " + show(c.slot(), zone) + " by " + c.organizer(); }

        private Booking store(RoomSchedule schedule, String organizer, TimeSlot slot, String seriesId) {
            Booking b = new Booking("B-" + seq.incrementAndGet(), schedule.room().id(), organizer, slot, seriesId);
            schedule.add(b);
            bookings.put(b.id(), b);
            return b;
        }

        Booking book(String roomId, TimeSlot slot, String organizer) {
            validate(organizer, slot);
            RoomSchedule schedule = schedule(roomId);
            schedule.findConflict(slot).ifPresent(c -> {
                throw new BookingConflictException(roomId + " is taken: " + describe(c));
            });
            return store(schedule, organizer, slot, null);
        }

        /** All-or-nothing: check every occurrence first, book only if none clashes. */
        Series bookSeries(String roomId, TimeSlot first, Recurrence recurrence, String organizer) {
            validate(organizer, first);
            Objects.requireNonNull(recurrence, "recurrence");
            RoomSchedule schedule = schedule(roomId);
            List<TimeSlot> slots = recurrence.expand(first, zone);
            List<String> conflicts = new ArrayList<>();
            for (TimeSlot s : slots)
                schedule.findConflict(s).ifPresent(c -> conflicts.add(show(s, zone) + " clashes with " + describe(c)));
            if (!conflicts.isEmpty()) throw new SeriesConflictException(slots.size(), conflicts);
            String id = "S-" + seriesSeq.incrementAndGet();
            List<Booking> made = new ArrayList<>();
            for (TimeSlot s : slots) made.add(store(schedule, organizer, s, id));
            Series created = new Series(id, List.copyOf(made));
            series.put(id, created);
            return created;
        }

        /** Cancels the occurrences that have not started yet; past ones stay as history. */
        int cancelSeries(String seriesId) {
            Series s = series.get(seriesId);
            if (s == null) throw new NoSuchElementException("No series " + seriesId);
            int cancelled = 0;
            for (Booking b : s.occurrences()) {
                if (bookings.containsKey(b.id()) && b.slot().start().isAfter(clock.instant())) {
                    cancel(b.id());
                    cancelled++;
                }
            }
            return cancelled;
        }

        void cancel(String bookingId) {
            Booking b = bookings.get(bookingId);
            if (b == null) throw new NoSuchElementException("No booking " + bookingId);
            if (!b.slot().start().isAfter(clock.instant()))
                throw new ValidationException("Cannot cancel " + bookingId + ": it has already started");
            bookings.remove(bookingId);
            schedule(b.roomId()).remove(b);
        }

        /** Rooms free for the whole slot with enough seats: smallest room first, then by id. */
        List<Room> freeRooms(TimeSlot slot, int minCapacity) {
            if (minCapacity <= 0) throw new ValidationException("Minimum capacity must be positive, got " + minCapacity);
            return rooms.values().stream()
                    .filter(s -> s.room().capacity() >= minCapacity)
                    .filter(s -> s.findConflict(slot).isEmpty())
                    .map(RoomSchedule::room)
                    .sorted(Comparator.comparingInt(Room::capacity).thenComparing(Room::id))
                    .toList();
        }

        /** Everything that touches the given calendar day in the office zone. */
        List<Booking> scheduleFor(String roomId, LocalDate day) {
            TimeSlot window = new TimeSlot(day.atStartOfDay(zone).toInstant(), day.plusDays(1).atStartOfDay(zone).toInstant());
            return schedule(roomId).overlapping(window);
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
    static final DateTimeFormatter DAY = DateTimeFormatter.ofPattern("EEE dd MMM", Locale.ENGLISH);
    static final DateTimeFormatter HM = DateTimeFormatter.ofPattern("HH:mm", Locale.ENGLISH);

    static Instant at(String date, String time) { return LocalDateTime.parse(date + "T" + time).atZone(IST).toInstant(); }
    static TimeSlot slot(String date, String from, String to) { return new TimeSlot(at(date, from), at(date, to)); }

    static String show(TimeSlot s, ZoneId zone) {
        ZonedDateTime a = s.start().atZone(zone), b = s.end().atZone(zone);
        String end = a.toLocalDate().equals(b.toLocalDate()) ? HM.format(b) : DAY.format(b) + " " + HM.format(b);
        return DAY.format(a) + " " + HM.format(a) + "-" + end;
    }

    static void print(Booking b) {
        System.out.printf("%s %s %s %s%s%n", b.id(), b.roomId(), show(b.slot(), IST), b.organizer(),
                b.seriesId() == null ? "" : " [" + b.seriesId() + "]");
    }

    static String ids(List<Room> rooms) { return rooms.stream().map(r -> r.id() + "(" + r.capacity() + ")").toList().toString(); }

    static void attempt(String label, Runnable action) {
        try {
            action.run();
        } catch (RuntimeException e) {
            System.out.println(label + ": " + e.getClass().getSimpleName() + " - " + e.getMessage());
        }
    }

    public static void main(String[] args) {
        MutableClock clock = new MutableClock(at("2026-12-11", "15:00"), IST);
        BookingService service = new BookingService(clock, IST);
        service.addRoom(new Room("room-A", 4));
        service.addRoom(new Room("room-B", 8));
        service.addRoom(new Room("room-C", 12));

        System.out.println("== One-off bookings (Levels 1-2 still work) ==");
        print(service.book("room-B", slot("2026-12-21", "10:00", "11:00"), "erin"));
        print(service.book("room-B", slot("2027-01-04", "09:45", "10:15"), "frank"));
        attempt("room-B overlap", () -> service.book("room-B", slot("2026-12-21", "10:30", "11:30"), "gita"));
        System.out.println("free Mon 21 Dec 10:00-10:30, 6+ seats: " + ids(service.freeRooms(slot("2026-12-21", "10:00", "10:30"), 6)));

        System.out.println("== Weekly sync, Mondays 10:00-10:30 x4, room-B ==");
        try {
            service.bookSeries("room-B", slot("2026-12-14", "10:00", "10:30"), Recurrence.times(Frequency.WEEKLY, 4), "alice");
        } catch (SeriesConflictException e) {
            System.out.println("SeriesConflictException - " + e.getMessage());
            e.conflicts().forEach(c -> System.out.println("  " + c));
        }
        System.out.println("room-B on 14 Dec: " + service.scheduleFor("room-B", LocalDate.parse("2026-12-14")).size()
                + ", on 28 Dec: " + service.scheduleFor("room-B", LocalDate.parse("2026-12-28")).size() + " (nothing half-booked)");

        System.out.println("== Same series in room-C ==");
        Series sync = service.bookSeries("room-C", slot("2026-12-14", "10:00", "10:30"), Recurrence.times(Frequency.WEEKLY, 4), "alice");
        sync.occurrences().forEach(Main::print);

        System.out.println("== Stand-up every weekday 09:30-09:45 until Fri 18 Dec, room-A ==");
        Series standup = service.bookSeries("room-A", slot("2026-12-14", "09:30", "09:45"),
                Recurrence.until(Frequency.WEEKDAYS, LocalDate.parse("2026-12-18")), "bob");
        standup.occurrences().forEach(Main::print);

        System.out.println("== On-call handover daily 18:00-18:15 x3 from Sat 19 Dec, room-A ==");
        service.bookSeries("room-A", slot("2026-12-19", "18:00", "18:15"), Recurrence.times(Frequency.DAILY, 3), "ops")
                .occurrences().forEach(Main::print);

        System.out.println("== Cancel one occurrence ==");
        service.cancel("B-9");
        System.out.println("cancelled B-9 (Wed stand-up)");
        print(service.book("room-A", slot("2026-12-16", "09:30", "10:00"), "gita"));

        System.out.println("== Validation ==");
        attempt("count 0", () -> Recurrence.times(Frequency.WEEKLY, 0));
        attempt("count 60", () -> Recurrence.times(Frequency.WEEKLY, 60));
        attempt("both count and until", () -> new Recurrence(Frequency.DAILY, 3, LocalDate.parse("2026-12-31")));
        attempt("until before start", () -> service.bookSeries("room-A", slot("2026-12-22", "15:00", "16:00"),
                Recurrence.until(Frequency.DAILY, LocalDate.parse("2026-12-20")), "gita"));
        attempt("weekdays from Saturday", () -> service.bookSeries("room-A", slot("2026-12-19", "15:00", "16:00"),
                Recurrence.times(Frequency.WEEKDAYS, 3), "gita"));
        attempt("25h daily meeting", () -> service.bookSeries("room-A",
                new TimeSlot(at("2026-12-22", "10:00"), at("2026-12-23", "11:00")), Recurrence.times(Frequency.DAILY, 2), "gita"));
        attempt("until a year away", () -> service.bookSeries("room-A", slot("2027-01-05", "15:00", "16:00"),
                Recurrence.until(Frequency.WEEKLY, LocalDate.parse("2028-01-05")), "gita"));

        System.out.println("== Cancel the whole sync series on Mon 21 Dec 12:00 ==");
        clock.set(at("2026-12-21", "12:00"));
        System.out.println("S-1 future occurrences cancelled: " + service.cancelSeries("S-1"));
        for (String day : List.of("2026-12-14", "2026-12-21", "2026-12-28", "2027-01-04"))
            System.out.println("room-C " + day + ": " + service.scheduleFor("room-C", LocalDate.parse(day)).size() + " booking(s)");
        attempt("unknown series", () -> service.cancelSeries("S-9"));
    }
}
```

```output
== One-off bookings (Levels 1-2 still work) ==
B-1 room-B Mon 21 Dec 10:00-11:00 erin
B-2 room-B Mon 04 Jan 09:45-10:15 frank
room-B overlap: BookingConflictException - room-B is taken: B-1 Mon 21 Dec 10:00-11:00 by erin
free Mon 21 Dec 10:00-10:30, 6+ seats: [room-C(12)]
== Weekly sync, Mondays 10:00-10:30 x4, room-B ==
SeriesConflictException - 2 of 4 occurrences clash, nothing was booked
  Mon 21 Dec 10:00-10:30 clashes with B-1 Mon 21 Dec 10:00-11:00 by erin
  Mon 04 Jan 10:00-10:30 clashes with B-2 Mon 04 Jan 09:45-10:15 by frank
room-B on 14 Dec: 0, on 28 Dec: 0 (nothing half-booked)
== Same series in room-C ==
B-3 room-C Mon 14 Dec 10:00-10:30 alice [S-1]
B-4 room-C Mon 21 Dec 10:00-10:30 alice [S-1]
B-5 room-C Mon 28 Dec 10:00-10:30 alice [S-1]
B-6 room-C Mon 04 Jan 10:00-10:30 alice [S-1]
== Stand-up every weekday 09:30-09:45 until Fri 18 Dec, room-A ==
B-7 room-A Mon 14 Dec 09:30-09:45 bob [S-2]
B-8 room-A Tue 15 Dec 09:30-09:45 bob [S-2]
B-9 room-A Wed 16 Dec 09:30-09:45 bob [S-2]
B-10 room-A Thu 17 Dec 09:30-09:45 bob [S-2]
B-11 room-A Fri 18 Dec 09:30-09:45 bob [S-2]
== On-call handover daily 18:00-18:15 x3 from Sat 19 Dec, room-A ==
B-12 room-A Sat 19 Dec 18:00-18:15 ops [S-3]
B-13 room-A Sun 20 Dec 18:00-18:15 ops [S-3]
B-14 room-A Mon 21 Dec 18:00-18:15 ops [S-3]
== Cancel one occurrence ==
cancelled B-9 (Wed stand-up)
B-15 room-A Wed 16 Dec 09:30-10:00 gita
== Validation ==
count 0: ValidationException - Count must be positive, got 0
count 60: ValidationException - At most 52 occurrences, got 60
both count and until: ValidationException - Give either a count or an end date
until before start: ValidationException - End date 2026-12-20 is before the first meeting
weekdays from Saturday: ValidationException - A weekday series cannot start on SATURDAY
25h daily meeting: ValidationException - A 25h meeting cannot repeat DAILY
until a year away: ValidationException - Series is longer than 52 occurrences
== Cancel the whole sync series on Mon 21 Dec 12:00 ==
S-1 future occurrences cancelled: 2
room-C 2026-12-14: 1 booking(s)
room-C 2026-12-21: 1 booking(s)
room-C 2026-12-28: 0 booking(s)
room-C 2027-01-04: 0 booking(s)
unknown series: NoSuchElementException - No series S-9
```

### Walkthrough

- room-B mein 21 Dec (erin, 10:00–11:00) aur 4 Jan (frank, 09:45–10:15) pe bookings hain. Weekly series ke 4 mein se 2 occurrences clash karte hain, aur error dono batata hai. 14 aur 28 Dec free the, phir bhi book nahi hue: room-B mein series ki ek bhi booking nahi bani.
- Same series room-C mein: S-1, chaar Mondays (14, 21, 28 Dec, 4 Jan), B-3 se B-6.
- WEEKDAYS until Fri 18 Dec: Monday se Friday, paanch occurrences; `until` inclusive hai.
- DAILY ×3 Saturday se: Sat, Sun, Mon. DAILY weekend skip nahi karta; WEEKDAYS karta hai. Ye farak clarify karne layak hai.
- B-9 (Wednesday stand-up) cancel kiya, aur wahi slot gita ko mil gaya. Series ke baaki din waise hi hain.
- "until a year away": 5 Jan 2027 se 5 Jan 2028 tak har Tuesday = 53 occurrences, cap 52, toh reject.
- Clock Mon 21 Dec 12:00 pe: S-1 ka 14 Dec wala ho chuka, 21 Dec wala 10:00 pe shuru ho chuka; sirf 28 Dec aur 4 Jan cancel hue. Schedule counts 1, 1, 0, 0.

::: warn
Sabse common bug: occurrences ek-ek karke check-aur-book karna. Teesra clash kare toh pehle do book ho chuke hote hain, aur user ke paas aadhi series bachi hai jo usne maangi hi nahi thi. Pehle saare check, phir saare write. Level 4 mein dikhenge ki in dono loops ke beech koi aur thread na ghuse, isliye dono ek hi lock ke andar chahiye.
:::

## Level 4: suggest a free slot, and two people booking at once

::: interview
"Ab ek 'find a time' button chahiye: mujhe Tuesday ko 1 ghante ki meeting chahiye in 5 logon ke saath. Sabse jaldi kaunsa slot aur room milega? Sirf 9 se 6 ke beech, room mein sabke liye jagah ho, aur koi attendee kisi aur meeting mein na ho. Aur ek baat: do log ek hi second pe same room ka same slot book karein toh?"
:::

### Kya badla aur kyun

1. **Attendees aaye.** `Booking` mein `attendees` (sorted list, organizer ke bina). Purana `book(room, slot, organizer)` ab `book(room, slot, organizer, Set.of())` ko call karta hai, toh Level 1–3 ke saare callers bina badle chalte hain. Naya check: organizer + attendees room ki capacity se zyada nahi.
2. **`WorkingHours(open, close)`** record, service ko constructor mein milta hai. Suggester sirf is window mein dhoondhta hai; normal `book()` pe ye rule nahi lagaya (late-night war-room valid hai). Ye clarify karke bolo.
3. **`suggest(day, length, people)`**:
   - window = us din 09:00–18:00; aaj ka din ho toh start `max(09:00, now)` ko agle 15 minute pe round karke (10:05 → 10:15). Din guzar gaya ho toh `Optional.empty()`.
   - **People busy**: har room ke `overlapping(window)` mein se wo bookings jinke organizer ya attendee in logon mein hain. Ek baar nikaala, har room ke liye reuse.
   - Har candidate room (capacity >= log, capacity aur id se sorted) ke liye: people busy + room ki bookings, start se sort, phir `firstGap` sweep.
   - Sabse jaldi start jeetta hai; barabar ho toh pehla room (chhota) rehta hai, kyunki sirf "strictly earlier" pe replace hota hai.
4. **Concurrency: lock per room.** `findConflict` aur `add` ke beech ek window hai (check-then-act). Do threads dono "free" dekhein toh dono add kar denge, aur `TreeMap` same key pe ek ko overwrite bhi kar dega. Fix: `book`, `bookSeries` aur `cancel` apna check-aur-write `synchronized (schedule)` ke andar karte hain. Lock **room ka** hai, poori service ka nahi: room-A aur room-B ki bookings parallel chalti hain. `RoomSchedule` ke methods bhi `synchronized` hain taaki suggester ka read kisi write ke beech mein `TreeMap` na padhe (same monitor, reentrant hai, toh deadlock nahi).

`Room`, `TimeSlot`, `RoomSchedule` ka logic, `Recurrence`, `Frequency`, `freeRooms`, `scheduleFor` Level 3 jaise hi hain. Lock ke liye code mein sirf teen `synchronized (schedule)` blocks aur chaar method modifiers jude.

### Free slot: ek sweep

```java nocheck
Instant cursor = window.start();
for (TimeSlot b : busy) {                              // sorted by start
    if (!cursor.plus(length).isAfter(b.start())) return Optional.of(cursor);  // gap before b fits
    cursor = max(cursor, b.end());                     // b may end before an earlier long one
}
return cursor.plus(length).isAfter(window.end()) ? Optional.empty() : Optional.of(cursor);
```

`max` zaroori hai: busy list mein 09:00–12:00 ke baad 10:00–10:30 aa sakta hai (do alag calendars se). Sirf `cursor = b.end()` likhoge toh cursor 12:00 se peeche 10:30 pe aa jaayega aur galat slot milega.

`suggest` sirf **hint** hai. Suggestion aur booking ke beech koi aur wahi slot le sakta hai; isliye `book()` phir se check karta hai aur wahi sach hai. Interview mein ye line bolo.

```java run
import java.time.*;
import java.time.format.DateTimeFormatter;
import java.time.temporal.ChronoUnit;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;
import java.util.function.IntFunction;

public class Main {

    static final class ValidationException extends RuntimeException {
        ValidationException(String message) { super(message); }
    }

    static final class BookingConflictException extends RuntimeException {
        BookingConflictException(String message) { super(message); }
    }

    record Room(String id, int capacity) {
        Room {
            if (id == null || id.isBlank()) throw new ValidationException("Room id is required");
            if (capacity <= 0) throw new ValidationException("Capacity must be positive, got " + capacity);
        }
    }

    /** Half-open interval [start, end): a meeting ending at 11:00 does not clash with one starting at 11:00. */
    record TimeSlot(Instant start, Instant end) {
        TimeSlot {
            Objects.requireNonNull(start, "start");
            Objects.requireNonNull(end, "end");
            if (!end.isAfter(start)) throw new ValidationException("End must be after start");
        }

        boolean overlaps(TimeSlot other) {
            return start.isBefore(other.end) && other.start.isBefore(end);
        }
    }

    /** seriesId is null for a one-off booking. attendees is sorted and never contains the organizer. */
    record Booking(String id, String roomId, String organizer, TimeSlot slot, String seriesId, List<String> attendees) {
        boolean involvesAny(Set<String> people) {
            return people.contains(organizer) || attendees.stream().anyMatch(people::contains);
        }
    }

    /** The office day the suggester may use, e.g. 09:00-18:00. */
    record WorkingHours(LocalTime open, LocalTime close) {
        WorkingHours {
            Objects.requireNonNull(open, "open");
            Objects.requireNonNull(close, "close");
            if (!close.isAfter(open)) throw new ValidationException("Working hours must end after they start");
        }

        Duration length() { return Duration.between(open, close); }
    }

    record Suggestion(Room room, TimeSlot slot) {}

    /** Every occurrence that clashed, so the user can fix them all in one go. */
    static final class SeriesConflictException extends RuntimeException {
        private final List<String> conflicts;

        SeriesConflictException(int total, List<String> conflicts) {
            super(conflicts.size() + " of " + total + " occurrences clash, nothing was booked");
            this.conflicts = List.copyOf(conflicts);
        }

        List<String> conflicts() { return conflicts; }
    }

    enum Frequency {
        DAILY(1), WEEKDAYS(1), WEEKLY(7);

        private final int minGapDays;

        Frequency(int minGapDays) { this.minGapDays = minGapDays; }

        int minGapDays() { return minGapDays; }

        LocalDate next(LocalDate d) {
            return switch (this) {
                case DAILY -> d.plusDays(1);
                case WEEKLY -> d.plusWeeks(1);
                case WEEKDAYS -> {
                    LocalDate n = d.plusDays(1);
                    while (isWeekend(n)) n = n.plusDays(1);
                    yield n;
                }
            };
        }

        static boolean isWeekend(LocalDate d) {
            return d.getDayOfWeek() == DayOfWeek.SATURDAY || d.getDayOfWeek() == DayOfWeek.SUNDAY;
        }
    }

    /** Either a count or an inclusive end date, never both. */
    record Recurrence(Frequency frequency, int count, LocalDate until) {
        static final int MAX_OCCURRENCES = 52;

        Recurrence {
            Objects.requireNonNull(frequency, "frequency");
            if (count < 0) throw new ValidationException("Count cannot be negative, got " + count);
            if ((count > 0) == (until != null)) throw new ValidationException("Give either a count or an end date");
            if (count > MAX_OCCURRENCES) throw new ValidationException("At most " + MAX_OCCURRENCES + " occurrences, got " + count);
        }

        static Recurrence times(Frequency f, int count) {
            if (count <= 0) throw new ValidationException("Count must be positive, got " + count);
            return new Recurrence(f, count, null);
        }

        static Recurrence until(Frequency f, LocalDate last) { return new Recurrence(f, 0, Objects.requireNonNull(last, "until")); }

        /** Wall-clock maths in the office zone: "every Monday 10:00" stays 10:00 local. */
        List<TimeSlot> expand(TimeSlot first, ZoneId zone) {
            LocalDateTime start = LocalDateTime.ofInstant(first.start(), zone);
            Duration length = Duration.between(start, LocalDateTime.ofInstant(first.end(), zone));
            if (length.compareTo(Duration.ofDays(frequency.minGapDays())) > 0)
                throw new ValidationException("A " + length.toHours() + "h meeting cannot repeat " + frequency);
            if (frequency == Frequency.WEEKDAYS && Frequency.isWeekend(start.toLocalDate()))
                throw new ValidationException("A weekday series cannot start on " + start.getDayOfWeek());
            if (until != null && until.isBefore(start.toLocalDate()))
                throw new ValidationException("End date " + until + " is before the first meeting");
            List<TimeSlot> out = new ArrayList<>();
            for (LocalDate d = start.toLocalDate(); count > 0 ? out.size() < count : !d.isAfter(until); d = frequency.next(d)) {
                if (out.size() == MAX_OCCURRENCES) throw new ValidationException("Series is longer than " + MAX_OCCURRENCES + " occurrences");
                LocalDateTime s = d.atTime(start.toLocalTime());
                out.add(new TimeSlot(s.atZone(zone).toInstant(), s.plus(length).atZone(zone).toInstant()));
            }
            return out;
        }
    }

    record Series(String id, List<Booking> occurrences) {}

    /**
     * Level 2: bookings sorted by start. Bookings in one room never overlap, so sorted by start
     * also means sorted by end, and only the two neighbours of a new slot can clash with it.
     */
    static final class RoomSchedule {
        private final Room room;
        private final TreeMap<Instant, Booking> byStart = new TreeMap<>();

        RoomSchedule(Room room) { this.room = room; }

        Room room() { return room; }

        /** O(log n): the booking starting at or before us, then the first one starting after us. */
        synchronized Optional<Booking> findConflict(TimeSlot slot) {
            Map.Entry<Instant, Booking> before = byStart.floorEntry(slot.start());
            if (before != null && before.getValue().slot().end().isAfter(slot.start())) return Optional.of(before.getValue());
            Map.Entry<Instant, Booking> after = byStart.higherEntry(slot.start());
            if (after != null && after.getKey().isBefore(slot.end())) return Optional.of(after.getValue());
            return Optional.empty();
        }

        synchronized void add(Booking b) { byStart.put(b.slot().start(), b); }

        synchronized void remove(Booking b) { byStart.remove(b.slot().start(), b); }

        /** Bookings that overlap the window, in start order (one may have started before it). */
        synchronized List<Booking> overlapping(TimeSlot window) {
            List<Booking> out = new ArrayList<>();
            Map.Entry<Instant, Booking> earlier = byStart.lowerEntry(window.start());
            if (earlier != null && earlier.getValue().slot().end().isAfter(window.start())) out.add(earlier.getValue());
            out.addAll(byStart.subMap(window.start(), true, window.end(), false).values());
            return out;
        }
    }

    /** Level 4: every check-then-write on a room holds that room's lock (the RoomSchedule monitor). */
    static final class BookingService {
        private final Clock clock;
        private final ZoneId zone;
        private final WorkingHours hours;
        private final Map<String, RoomSchedule> rooms = new ConcurrentHashMap<>();
        private final Map<String, Booking> bookings = new ConcurrentHashMap<>();
        private final Map<String, Series> series = new ConcurrentHashMap<>();
        private final AtomicLong seq = new AtomicLong();
        private final AtomicLong seriesSeq = new AtomicLong();

        BookingService(Clock clock, ZoneId zone, WorkingHours hours) {
            this.clock = Objects.requireNonNull(clock, "clock");
            this.zone = Objects.requireNonNull(zone, "zone");
            this.hours = Objects.requireNonNull(hours, "hours");
        }

        void addRoom(Room room) {
            if (rooms.putIfAbsent(room.id(), new RoomSchedule(room)) != null)
                throw new ValidationException("Room " + room.id() + " already exists");
        }

        private RoomSchedule schedule(String roomId) {
            RoomSchedule s = rooms.get(roomId);
            if (s == null) throw new NoSuchElementException("No room " + roomId);
            return s;
        }

        private void validate(String organizer, TimeSlot slot) {
            if (organizer == null || organizer.isBlank()) throw new ValidationException("Organizer is required");
            Objects.requireNonNull(slot, "slot");
            if (slot.start().isBefore(clock.instant())) throw new ValidationException("Cannot book in the past");
        }

        private String describe(Booking c) { return c.id() + " " + show(c.slot(), zone) + " by " + c.organizer(); }

        private Booking store(RoomSchedule schedule, String organizer, TimeSlot slot, String seriesId, List<String> attendees) {
            Booking b = new Booking("B-" + seq.incrementAndGet(), schedule.room().id(), organizer, slot, seriesId, attendees);
            schedule.add(b);
            bookings.put(b.id(), b);
            return b;
        }

        Booking book(String roomId, TimeSlot slot, String organizer) { return book(roomId, slot, organizer, Set.of()); }

        Booking book(String roomId, TimeSlot slot, String organizer, Set<String> attendees) {
            validate(organizer, slot);
            List<String> guests = new TreeSet<>(attendees).stream().filter(p -> !p.equals(organizer)).toList();
            RoomSchedule schedule = schedule(roomId);
            if (1 + guests.size() > schedule.room().capacity())
                throw new ValidationException(roomId + " fits " + schedule.room().capacity() + ", meeting has " + (1 + guests.size()) + " people");
            synchronized (schedule) {
                schedule.findConflict(slot).ifPresent(c -> {
                    throw new BookingConflictException(roomId + " is taken: " + describe(c));
                });
                return store(schedule, organizer, slot, null, guests);
            }
        }

        /** All-or-nothing: check every occurrence first, book only if none clashes. */
        Series bookSeries(String roomId, TimeSlot first, Recurrence recurrence, String organizer) {
            validate(organizer, first);
            Objects.requireNonNull(recurrence, "recurrence");
            RoomSchedule schedule = schedule(roomId);
            List<TimeSlot> slots = recurrence.expand(first, zone);
            synchronized (schedule) {  // check all + book all under one lock, or a racer could slip in between
                List<String> conflicts = new ArrayList<>();
                for (TimeSlot s : slots)
                    schedule.findConflict(s).ifPresent(c -> conflicts.add(show(s, zone) + " clashes with " + describe(c)));
                if (!conflicts.isEmpty()) throw new SeriesConflictException(slots.size(), conflicts);
                String id = "S-" + seriesSeq.incrementAndGet();
                List<Booking> made = new ArrayList<>();
                for (TimeSlot s : slots) made.add(store(schedule, organizer, s, id, List.of()));
                Series created = new Series(id, List.copyOf(made));
                series.put(id, created);
                return created;
            }
        }

        /** Cancels the occurrences that have not started yet; past ones stay as history. */
        int cancelSeries(String seriesId) {
            Series s = series.get(seriesId);
            if (s == null) throw new NoSuchElementException("No series " + seriesId);
            int cancelled = 0;
            for (Booking b : s.occurrences()) {
                if (bookings.containsKey(b.id()) && b.slot().start().isAfter(clock.instant())) {
                    cancel(b.id());
                    cancelled++;
                }
            }
            return cancelled;
        }

        void cancel(String bookingId) {
            Booking b = bookings.get(bookingId);
            if (b == null) throw new NoSuchElementException("No booking " + bookingId);
            if (!b.slot().start().isAfter(clock.instant()))
                throw new ValidationException("Cannot cancel " + bookingId + ": it has already started");
            RoomSchedule schedule = schedule(b.roomId());
            synchronized (schedule) {
                if (bookings.remove(bookingId) == null) throw new NoSuchElementException("No booking " + bookingId);
                schedule.remove(b);
            }
        }

        /** Rooms free for the whole slot with enough seats: smallest room first, then by id. */
        List<Room> freeRooms(TimeSlot slot, int minCapacity) {
            if (minCapacity <= 0) throw new ValidationException("Minimum capacity must be positive, got " + minCapacity);
            return rooms.values().stream()
                    .filter(s -> s.room().capacity() >= minCapacity)
                    .filter(s -> s.findConflict(slot).isEmpty())
                    .map(RoomSchedule::room)
                    .sorted(Comparator.comparingInt(Room::capacity).thenComparing(Room::id))
                    .toList();
        }

        /**
         * Earliest slot of the given length on that day, inside working hours, in a room that seats everyone,
         * when none of the people is in another meeting. Ties go to the smaller room. A hint only: book() re-checks.
         */
        Optional<Suggestion> suggest(LocalDate day, Duration length, Set<String> people) {
            Objects.requireNonNull(day, "day");
            if (people == null || people.isEmpty()) throw new ValidationException("At least one person is needed");
            if (length == null || length.isZero() || length.isNegative()) throw new ValidationException("Length must be positive");
            if (length.compareTo(hours.length()) > 0)
                throw new ValidationException("A " + length.toMinutes() + " min meeting does not fit in working hours");
            Instant open = day.atTime(hours.open()).atZone(zone).toInstant();
            Instant close = day.atTime(hours.close()).atZone(zone).toInstant();
            Instant earliest = max(open, ceilToQuarter(clock.instant()));
            if (!earliest.isBefore(close)) return Optional.empty();
            TimeSlot window = new TimeSlot(earliest, close);

            // Busy time of the people, from bookings in every room (one pass, reused for each room).
            List<TimeSlot> peopleBusy = new ArrayList<>();
            for (RoomSchedule s : rooms.values())
                for (Booking b : s.overlapping(window)) if (b.involvesAny(people)) peopleBusy.add(b.slot());

            Suggestion best = null;
            List<RoomSchedule> candidates = rooms.values().stream()
                    .filter(s -> s.room().capacity() >= people.size())
                    .sorted(Comparator.comparingInt((RoomSchedule s) -> s.room().capacity()).thenComparing(s -> s.room().id()))
                    .toList();
            for (RoomSchedule s : candidates) {
                List<TimeSlot> busy = new ArrayList<>(peopleBusy);
                for (Booking b : s.overlapping(window)) busy.add(b.slot());
                busy.sort(Comparator.comparing(TimeSlot::start));
                Optional<Instant> start = firstGap(busy, window, length);
                if (start.isPresent() && (best == null || start.get().isBefore(best.slot().start())))
                    best = new Suggestion(s.room(), new TimeSlot(start.get(), start.get().plus(length)));
            }
            return Optional.ofNullable(best);
        }

        /** Sweep busy intervals sorted by start; the first gap of the needed length wins. */
        static Optional<Instant> firstGap(List<TimeSlot> busy, TimeSlot window, Duration length) {
            Instant cursor = window.start();
            for (TimeSlot b : busy) {
                if (!cursor.plus(length).isAfter(b.start())) return Optional.of(cursor);
                cursor = max(cursor, b.end());
            }
            return cursor.plus(length).isAfter(window.end()) ? Optional.empty() : Optional.of(cursor);
        }

        private Instant ceilToQuarter(Instant t) {
            LocalDateTime l = LocalDateTime.ofInstant(t, zone).truncatedTo(ChronoUnit.MINUTES);
            LocalDateTime down = l.truncatedTo(ChronoUnit.HOURS).plusMinutes(l.getMinute() / 15 * 15);
            Instant result = down.atZone(zone).toInstant();
            return result.isBefore(t) ? down.plusMinutes(15).atZone(zone).toInstant() : result;
        }

        private static Instant max(Instant a, Instant b) { return a.isAfter(b) ? a : b; }

        /** Everything that touches the given calendar day in the office zone. */
        List<Booking> scheduleFor(String roomId, LocalDate day) {
            TimeSlot window = new TimeSlot(day.atStartOfDay(zone).toInstant(), day.plusDays(1).atStartOfDay(zone).toInstant());
            return schedule(roomId).overlapping(window);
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
    static final DateTimeFormatter DAY = DateTimeFormatter.ofPattern("EEE dd MMM", Locale.ENGLISH);
    static final DateTimeFormatter HM = DateTimeFormatter.ofPattern("HH:mm", Locale.ENGLISH);

    static Instant at(String date, String time) { return LocalDateTime.parse(date + "T" + time).atZone(IST).toInstant(); }
    static TimeSlot slot(String date, String from, String to) { return new TimeSlot(at(date, from), at(date, to)); }

    static String show(TimeSlot s, ZoneId zone) {
        ZonedDateTime a = s.start().atZone(zone), b = s.end().atZone(zone);
        String end = a.toLocalDate().equals(b.toLocalDate()) ? HM.format(b) : DAY.format(b) + " " + HM.format(b);
        return DAY.format(a) + " " + HM.format(a) + "-" + end;
    }

    static void print(Booking b) {
        System.out.printf("%s %s %s %s%s%s%n", b.id(), b.roomId(), show(b.slot(), IST), b.organizer(),
                b.attendees().isEmpty() ? "" : " +" + b.attendees(), b.seriesId() == null ? "" : " [" + b.seriesId() + "]");
    }

    static String show(Optional<Suggestion> s) {
        return s.map(x -> x.room().id() + "(" + x.room().capacity() + ") " + show(x.slot(), IST)).orElse("no slot");
    }

    /** Starts all tasks at once; only the totals are printed, so the output is the same on every run. */
    static String race(int threads, IntFunction<Runnable> task) throws InterruptedException {
        CountDownLatch go = new CountDownLatch(1);
        AtomicInteger ok = new AtomicInteger(), rejected = new AtomicInteger();
        List<Thread> started = new ArrayList<>();
        for (int i = 0; i < threads; i++) {
            Runnable r = task.apply(i);
            Thread t = new Thread(() -> {
                try {
                    go.await();
                    r.run();
                    ok.incrementAndGet();
                } catch (BookingConflictException e) {
                    rejected.incrementAndGet();
                } catch (InterruptedException e) {
                    Thread.currentThread().interrupt();
                }
            });
            started.add(t);
            t.start();
        }
        go.countDown();
        for (Thread t : started) t.join();
        return ok.get() + " ok, " + rejected.get() + " rejected";
    }

    static String ids(List<Room> rooms) { return rooms.stream().map(r -> r.id() + "(" + r.capacity() + ")").toList().toString(); }

    static void attempt(String label, Runnable action) {
        try {
            action.run();
        } catch (RuntimeException e) {
            System.out.println(label + ": " + e.getClass().getSimpleName() + " - " + e.getMessage());
        }
    }

    public static void main(String[] args) throws InterruptedException {
        MutableClock clock = new MutableClock(at("2026-12-11", "15:00"), IST);
        BookingService service = new BookingService(clock, IST, new WorkingHours(LocalTime.of(9, 0), LocalTime.of(18, 0)));
        service.addRoom(new Room("room-A", 4));
        service.addRoom(new Room("room-B", 8));
        service.addRoom(new Room("room-C", 12));
        service.addRoom(new Room("room-D", 6));
        String tue = "2026-12-15";

        System.out.println("== Levels 1-3 still work ==");
        print(service.book("room-A", slot(tue, "09:00", "10:30"), "alice", Set.of("bob")));
        print(service.book("room-C", slot(tue, "10:30", "11:00"), "carol", Set.of("dave", "carol")));
        print(service.book("room-D", slot(tue, "09:00", "12:00"), "erin"));
        print(service.book("room-B", slot(tue, "11:00", "12:30"), "frank"));
        attempt("overlap", () -> service.book("room-D", slot(tue, "11:30", "12:30"), "gita"));
        print(service.bookSeries("room-C", slot("2026-12-16", "09:00", "17:30"), Recurrence.times(Frequency.WEEKLY, 2), "alice")
                .occurrences().get(0));

        System.out.println("== Suggest a slot on Tue 15 Dec (now: Fri 11 Dec 15:00) ==");
        Set<String> five = Set.of("alice", "carol", "gita", "hari", "ivan");
        System.out.println("60 min, 5 people incl. alice, carol: " + show(service.suggest(LocalDate.parse(tue), Duration.ofMinutes(60), five)));
        System.out.println("30 min, gita + hari:              " + show(service.suggest(LocalDate.parse(tue), Duration.ofMinutes(30), Set.of("gita", "hari"))));
        System.out.println("60 min, alice + bob on Wed 16 Dec: " + show(service.suggest(LocalDate.parse("2026-12-16"), Duration.ofMinutes(60), Set.of("alice", "bob"))));
        System.out.println("30 min, alice + bob on Wed 16 Dec: " + show(service.suggest(LocalDate.parse("2026-12-16"), Duration.ofMinutes(30), Set.of("alice", "bob"))));

        System.out.println("== Same day, now Tue 15 Dec 10:05 ==");
        clock.set(at(tue, "10:05"));
        Optional<Suggestion> s = service.suggest(LocalDate.parse(tue), Duration.ofMinutes(30), Set.of("gita", "hari"));
        System.out.println("30 min, gita + hari: " + show(s));
        print(service.book(s.get().room().id(), s.get().slot(), "gita", Set.of("hari")));
        System.out.println("again:               " + show(service.suggest(LocalDate.parse(tue), Duration.ofMinutes(30), Set.of("gita", "hari"))));
        System.out.println("yesterday:           " + show(service.suggest(LocalDate.parse("2026-12-14"), Duration.ofMinutes(30), Set.of("gita"))));

        System.out.println("== Two people click Book on the same slot ==");
        TimeSlot thu = slot("2026-12-17", "15:00", "16:00");
        System.out.println("8 users, room-C, same slot: " + race(8, i -> () -> service.book("room-C", thu, "user-" + i)));
        System.out.println("room-C on Thu 17 Dec: " + service.scheduleFor("room-C", LocalDate.parse("2026-12-17")).size() + " booking(s)");
        List<String> ids = List.of("room-A", "room-B", "room-C", "room-D");
        TimeSlot fri = slot("2026-12-18", "15:00", "16:00");
        System.out.println("4 users, 4 rooms, same slot: " + race(4, i -> () -> service.book(ids.get(i), fri, "user-" + i)));

        System.out.println("== Validation ==");
        attempt("too many people", () -> service.book("room-A", slot("2026-12-21", "10:00", "11:00"), "alice", Set.of("p1", "p2", "p3", "p4")));
        attempt("zero length", () -> service.suggest(LocalDate.parse(tue), Duration.ZERO, Set.of("gita")));
        attempt("10 hours", () -> service.suggest(LocalDate.parse(tue), Duration.ofHours(10), Set.of("gita")));
        attempt("nobody", () -> service.suggest(LocalDate.parse(tue), Duration.ofMinutes(30), Set.of()));
        attempt("bad hours", () -> new WorkingHours(LocalTime.of(18, 0), LocalTime.of(9, 0)));
    }
}
```

```output
== Levels 1-3 still work ==
B-1 room-A Tue 15 Dec 09:00-10:30 alice +[bob]
B-2 room-C Tue 15 Dec 10:30-11:00 carol +[dave]
B-3 room-D Tue 15 Dec 09:00-12:00 erin
B-4 room-B Tue 15 Dec 11:00-12:30 frank
overlap: BookingConflictException - room-D is taken: B-3 Tue 15 Dec 09:00-12:00 by erin
B-5 room-C Wed 16 Dec 09:00-17:30 alice [S-1]
== Suggest a slot on Tue 15 Dec (now: Fri 11 Dec 15:00) ==
60 min, 5 people incl. alice, carol: room-C(12) Tue 15 Dec 11:00-12:00
30 min, gita + hari:              room-B(8) Tue 15 Dec 09:00-09:30
60 min, alice + bob on Wed 16 Dec: no slot
30 min, alice + bob on Wed 16 Dec: room-A(4) Wed 16 Dec 17:30-18:00
== Same day, now Tue 15 Dec 10:05 ==
30 min, gita + hari: room-B(8) Tue 15 Dec 10:15-10:45
B-7 room-B Tue 15 Dec 10:15-10:45 gita +[hari]
again:               room-A(4) Tue 15 Dec 10:45-11:15
yesterday:           no slot
== Two people click Book on the same slot ==
8 users, room-C, same slot: 1 ok, 7 rejected
room-C on Thu 17 Dec: 1 booking(s)
4 users, 4 rooms, same slot: 4 ok, 0 rejected
== Validation ==
too many people: ValidationException - room-A fits 4, meeting has 5 people
zero length: ValidationException - Length must be positive
10 hours: ValidationException - A 600 min meeting does not fit in working hours
nobody: ValidationException - At least one person is needed
bad hours: ValidationException - Working hours must end after they start
```

### Walkthrough

- 60 min, 5 log (alice, carol + 3): sirf room-D(6), room-B(8), room-C(12) mein jagah hai. alice 09:00–10:30 busy (B-1), carol 10:30–11:00 (B-2).
  - room-D: room khud 09:00–12:00 busy → 12:00.
  - room-B: log 11:00 tak busy, room 11:00–12:30 → 12:30.
  - room-C: room 10:30–11:00 (carol ki hi meeting) + log 11:00 tak → 11:00. Sabse jaldi, toh room-C jeeta, chahe sabse bada ho.
- 30 min, gita + hari (koi busy nahi): room-A 10:30 se free, room-D 12:00, room-B aur room-C dono 09:00. Tie mein room-B, kyunki chhota room pehle aata hai.
- Wednesday: alice ki weekly series (S-1) 09:00–17:30 hai. 60 min ke liye sirf 17:30–18:00 bacha, toh "no slot"; 30 min fit ho jaata hai, room-A mein.
- Tuesday 10:05 pe: start 10:15 se. room-B 10:15–10:45 free hai (frank 11:00 se). Book kiya (B-7), aur dobara poocha toh gita-hari 10:45 tak busy, toh room-A 10:45.
- "yesterday" (Monday) ka window poora past mein hai, toh no slot.
- 8 threads same room, same slot: lock ki wajah se pehla jeeta, baaki 7 ne `findConflict` mein usko dekha. room-C mein ek hi booking. 4 threads 4 alag rooms pe: lock per room hai, toh koi kisi ko nahi rokta, chaaron ok.
- Thread demo sirf totals print karta hai. Kaun jeeta (user-3 ya user-6) har run pe alag hoga, isliye wo print nahi kiya.

::: warn
Do galat fixes jo interview mein dikhte hain: (1) `rooms` ko `ConcurrentHashMap` bana ke maan lena ki sab thread-safe hai. Map thread-safe hai, par room ke andar ka check-then-act nahi. (2) Poori service pe ek global lock. Correct hai, par room-A ki booking room-B ko rok deti hai; 500 rooms wale office mein ye bottleneck hai. Lock ka scope = jo invariant bachana hai uska scope, yahan ek room.
:::

## Optimisation follow-up: neighbour check aur busy intervals ka merge

::: interview
"Tumne bola neighbour check O(log n) hai aur sahi hai. Kaise pata? Aur suggestion mein agar 20 attendees hon, har ek ke din mein 10 meetings, toh busy time efficiently kaise jodoge?"
:::

**Neighbour check ko test karo, sirf proof pe mat chhodo.** Ek din ki bookings banao (back-to-back aur gap wali dono), phir har possible 15-minute-grid slot ko do tareekon se check karo: linear scan (jo obviously sahi hai) aur `floorEntry`/`higherEntry`. Dono ka jawab har case pe same hona chahiye. Interview mein bhi yahi karo: fast version ko slow, saaf version ke against chalao.

**Busy intervals: k sorted lists ka merge.** Har attendee ka calendar (aur room ka) already start se sorted hai (`TreeMap`). Sab ko concat karke sort karna O(N log N) hai; k-way merge ek heap se O(N log k) hai, jahan k = calendars ki ginti. Merge karte waqt overlapping/touching intervals ko jod do (`cur.start <= last.end` → `last.end = max(last.end, cur.end)`), aur jo bacha uske beech ke gaps hi free slots hain. Ye "Merge Intervals" + "Employee Free Time" pattern hai ([dsa-15](#/topic/dsa-15)).

Level 4 ka code simple concat + sort karta hai, kyunki ek din mein kuch dozen bookings hoti hain. Ek aur bachat: people-busy ek hi baar merge karo, phir har room ke liye sirf us room ki chhoti list ko usme merge karo.

```java run
import java.time.LocalTime;
import java.util.*;

public class Main {

    /** Minutes since midnight, half-open [start, end). */
    record Interval(int start, int end) {
        @Override public String toString() { return LocalTime.ofSecondOfDay(start * 60L) + "-" + LocalTime.ofSecondOfDay(end * 60L % 86400); }
    }

    /** O(n): compare with every booking. The obviously-correct reference. */
    static boolean clashLinear(List<Interval> booked, Interval s) {
        for (Interval b : booked) if (b.start() < s.end() && s.start() < b.end()) return true;
        return false;
    }

    /** O(log n): only the two neighbours of s.start() can clash, because booked intervals never overlap. */
    static boolean clashTree(TreeMap<Integer, Interval> byStart, Interval s) {
        Map.Entry<Integer, Interval> before = byStart.floorEntry(s.start());
        if (before != null && before.getValue().end() > s.start()) return true;
        Map.Entry<Integer, Interval> after = byStart.higherEntry(s.start());
        return after != null && after.getKey() < s.end();
    }

    /** k sorted busy lists -> one sorted, merged busy list (k-way merge with a heap). */
    static List<Interval> mergeBusy(List<List<Interval>> calendars) {
        PriorityQueue<int[]> heap = new PriorityQueue<>(Comparator.comparingInt((int[] e) -> calendars.get(e[0]).get(e[1]).start()));
        for (int k = 0; k < calendars.size(); k++) if (!calendars.get(k).isEmpty()) heap.add(new int[] {k, 0});
        List<Interval> merged = new ArrayList<>();
        while (!heap.isEmpty()) {
            int[] e = heap.poll();
            Interval cur = calendars.get(e[0]).get(e[1]);
            if (e[1] + 1 < calendars.get(e[0]).size()) heap.add(new int[] {e[0], e[1] + 1});
            Interval last = merged.isEmpty() ? null : merged.get(merged.size() - 1);
            if (last != null && cur.start() <= last.end()) merged.set(merged.size() - 1, new Interval(last.start(), Math.max(last.end(), cur.end())));
            else merged.add(cur);
        }
        return merged;
    }

    /** Free gaps inside [open, close) of at least the given length. */
    static List<Interval> freeGaps(List<Interval> mergedBusy, int open, int close, int length) {
        List<Interval> gaps = new ArrayList<>();
        int cursor = open;
        for (Interval b : mergedBusy) {
            if (b.start() - cursor >= length) gaps.add(new Interval(cursor, Math.min(b.start(), close)));
            cursor = Math.max(cursor, b.end());
        }
        if (close - cursor >= length) gaps.add(new Interval(cursor, close));
        return gaps;
    }

    static int m(String hhmm) { return LocalTime.parse(hhmm).toSecondOfDay() / 60; }

    static List<Interval> cal(String... ranges) {
        List<Interval> out = new ArrayList<>();
        for (String r : ranges) out.add(new Interval(m(r.substring(0, 5)), m(r.substring(6))));
        return out;
    }

    public static void main(String[] args) {
        // A day of back-to-back and spaced bookings on a 15-minute grid, built from a fixed pattern.
        List<Interval> booked = new ArrayList<>();
        TreeMap<Integer, Interval> byStart = new TreeMap<>();
        int t = 0;
        for (int i = 0; t < 24 * 60; i++) {
            int len = ((i * 7) % 4 + 1) * 15, gap = ((i * 5) % 3) * 15;
            if (t + len > 24 * 60) break;
            Interval b = new Interval(t, t + len);
            booked.add(b);
            byStart.put(b.start(), b);
            t += len + gap;
        }
        int cases = 0, mismatches = 0;
        for (int a = 0; a < 24 * 60; a += 15)
            for (int b = a + 15; b <= 24 * 60; b += 15) {
                cases++;
                Interval s = new Interval(a, b);
                if (clashLinear(booked, s) != clashTree(byStart, s)) mismatches++;
            }
        System.out.println(booked.size() + " bookings, " + cases + " candidate slots, mismatches: " + mismatches);

        List<List<Interval>> calendars = List.of(
                cal("09:00-10:30", "13:00-14:00"),            // alice
                cal("10:00-11:00", "15:30-16:15"),            // bob
                cal("11:00-11:30", "13:30-14:30", "17:00-18:00")); // room-B
        List<Interval> busy = mergeBusy(calendars);
        System.out.println("merged busy: " + busy);
        System.out.println("free >= 30 min: " + freeGaps(busy, m("09:00"), m("18:00"), 30));
        System.out.println("free >= 60 min: " + freeGaps(busy, m("09:00"), m("18:00"), 60));
        System.out.println("free >= 90 min: " + freeGaps(busy, m("09:00"), m("18:00"), 90));
    }
}
```

```output
27 bookings, 4656 candidate slots, mismatches: 0
merged busy: [09:00-11:30, 13:00-14:30, 15:30-16:15, 17:00-18:00]
free >= 30 min: [11:30-13:00, 14:30-15:30, 16:15-17:00]
free >= 60 min: [11:30-13:00, 14:30-15:30]
free >= 90 min: [11:30-13:00]
```

- 27 bookings aur 4,656 slots (96 shuruaat × har possible end), ek bhi mismatch nahi.
- Merged busy: alice 09:00–10:30 aur bob 10:00–11:00 jud ke 09:00–11:00, phir room-B ka 11:00–11:30 touch karta hai (half-open, `<=`), toh 09:00–11:30.
- 60 minute pe 16:15–17:00 (45 min) gap chhoot jaata hai; 90 pe sirf 11:30–13:00.

::: note
Merge mein `<=` (touching bhi jodo) sirf busy-time ke liye hai: 10:00–11:00 aur 11:00–11:30 ke beech 0 minute ka gap hai, jo kisi kaam ka nahi. Booking ke overlap check mein `<` hi rehta hai, warna back-to-back meetings reject hongi.
:::

## What the interviewer grades

| Kya dekhte hain | Strong signal | Weak signal |
|---|---|---|
| Clarifying | Half-open interval, zone, past booking, cancel rule pooche | Seedha code; 11:00–12:00 pe "pata nahi allowed hai ya nahi" |
| Correctness | Ek-line overlap test, back-to-back allowed, badi booking bhi pakdi | `<=` se back-to-back reject; sirf "start andar hai?" check |
| Data structure | `TreeMap` + do neighbours, aur kyun kaafi hain wo bata paaye | Har baar poori list scan; ya TreeMap bina proof ke |
| Absorbing change | `RoomSchedule` ke andar list → TreeMap, service same; purana `book()` overload se zinda | Har level pe service ka rewrite |
| Recurring | All-or-nothing vs skip clarify kiya, sab conflicts report, wall-clock expansion | Aadhi series book; `Duration.ofDays(7)` Instant pe |
| Concurrency | Check-then-act pehchana, lock per room, threaded demo deterministic totals ke saath | "ConcurrentHashMap hai na"; global lock; demo jo kabhi kabhi fail ho |
| Edge cases | Zero-length, past, midnight-crossing, 53 occurrences, capacity, din guzar chuka | Sirf happy path |
| Communication | Har level pe "kya badla, kya nahi badla" bole | Chup-chaap typing |

## Common mistakes

- Closed interval (`<=`) maan lena: back-to-back meetings reject.
- Overlap ko "naya start existing ke andar?" se check karna: 08:00–13:00 jaisi badi booking jo existing ko poora dhak le, chhoot jaati hai.
- `end > start` validate na karna: zero-length ya ulti booking chupke se save ho jaati hai.
- Conflict pe sirf `false` return karna: user ko pata hi nahi kis meeting se clash hua.
- `TreeMap` use kiya par sirf `ceilingEntry` check kiya: pehle shuru hui lambi meeting (`floor` side) miss.
- Day schedule ke liye sirf `subMap(dayStart, dayEnd)`: pichhli raat se chal rahi booking chhoot jaati hai.
- Recurring series occurrence-by-occurrence book karna: teesra clash kare toh aadhi series ban chuki hoti hai.
- Occurrences `Instant.plus(Duration.ofDays(7))` se banana: DST zone mein meeting ka local time khisak jaata hai.
- Series cancel mein past occurrences bhi delete kar dena: history gayab.
- Free-slot sweep mein `cursor = b.end()` (bina `max`): lambi meeting ke baad aayi chhoti meeting cursor ko peeche kheench leti hai.
- `ConcurrentHashMap` ko thread safety ka poora jawab maan lena; check-then-act per room lock maangta hai.

## Scale follow-up: thousands of rooms, many offices

::: interview
"Ab ye 40 offices, 5,000 rooms aur 2 lakh employees ka product hai, multiple app servers ke saath. Double booking kaise rokoge? Aur kya badlega?"
:::

1. **Guarantee DB mein, sirf app ke lock mein nahi.** App servers kai hain, toh JVM ka `synchronized` kaam nahi aata. PostgreSQL mein exclusion constraint seedha "same room, overlapping range" ko mana karta hai, aur `tstzrange(start, end)` default `[)` half-open hai, wahi jo humne Level 1 mein tay kiya:

   ```sql
   CREATE EXTENSION IF NOT EXISTS btree_gist;
   ALTER TABLE booking ADD CONSTRAINT no_overlap
     EXCLUDE USING gist (room_id WITH =, tstzrange(start_at, end_at) WITH &&)
     WHERE (status = 'CONFIRMED');
   ```

   Do concurrent inserts mein se ek constraint violation se fail hota hai; app use "conflict" mein translate karti hai. Jis DB mein exclusion constraint nahi hai, wahan time ko fixed slots (15 min) mein tod ke `UNIQUE(room_id, slot_start)` rows bhi ek tareeka hai. Index ka idea [sql-12](#/topic/sql-12) mein.
2. **Pessimistic vs optimistic.** Pessimistic: `SELECT ... FROM room WHERE id = ? FOR UPDATE`, phir overlap check aur insert, ek transaction mein; ye hamara "lock per room" hi hai, DB level pe ([sql-15](#/topic/sql-15)). Optimistic: room pe `version` column, ya seedha insert karo aur constraint pe fail hone do, phir retry/"slot gaya" dikhao. Contention kam ho (zyadatar rooms pe ek time pe ek hi user) toh optimistic sasta hai; ek popular boardroom pe pessimistic saaf hai. Isolation levels [sql-14](#/topic/sql-14) mein.
3. **Holds with expiry.** "Find a time" ke baad user form bharta hai; us beech slot `HELD` rakho, `expires_at = now + 5 min`, aur constraint mein HELD bhi gino. Expired holds ek job saaf karta hai, ya read pe ignore hote hain. Ye wahi seat-hold pattern hai jo [Ticket Booking](#/topic/hld-d10) aur [Hotel Booking](#/topic/hld-d24) designs mein hai.
4. **Idempotency.** "Book" ka double click ya mobile retry do bookings na banaye: client ek `Idempotency-Key` bheje, server `(key → bookingId)` store kare aur dobara aaye toh wahi jawab de ([hld-17](#/topic/hld-17)).
5. **Partitioning.** Booking hamesha ek room ki hoti hai, aur room ek office ka. `office_id` (ya org) se shard karo ([hld-11](#/topic/hld-11)), toh overlap constraint ek hi shard pe local rehta hai, cross-shard transaction nahi chahiye. "Kisi attendee ka busy time" query alag hai: har user ka free/busy ek read-optimised view mein rakho (events se update, [hld-19](#/topic/hld-19)), cache ke saath ([hld-13](#/topic/hld-13)).
6. **Recurring series ka storage.** Series ko rule (RRULE jaisa: frequency, until, exceptions) ke roop mein store karo, aur occurrences ek rolling window (e.g. agle 6 mahine) tak materialise karo, kyunki constraint aur free/busy ko real rows chahiye. Ek occurrence cancel = exception row. Reminders aur "room cancel hua" mails queue se jaate hain ([hld-18](#/topic/hld-18), [Notification System](#/topic/hld-d07)).

## Quick recap

- Pehle poocho: half-open `[start, end)`, zone, past booking, cancel rule. Back-to-back allowed hai.
- Overlap = `a.start < b.end && b.start < a.end`. `TimeSlot` value object mein, validation constructor mein.
- `RoomSchedule` seam hai: Level 1 list, Level 2 `TreeMap`; service ka code nahi badla.
- O(log n) conflict: `floorEntry(start)` ka end > start, ya `higherEntry(start)` ka start < end. Kaafi hai kyunki ek room ki bookings overlap nahi karti.
- Day schedule = `lowerEntry` se pichhli raat wali + `subMap`. Free rooms capacity aur id se sorted.
- Recurring: wall-clock mein expand, max 52, all-or-nothing (pehle sab check, phir sab write), har conflict report; series cancel sirf future occurrences.
- Suggest: people-busy ek baar, har room ke saath merge, sweep with `cursor = max(cursor, end)`, earliest jeetta, tie pe chhota room. Suggestion hint hai, `book()` sach.
- Concurrency: check-then-act per room lock ke andar; demo sirf totals print kare.
- Scale: DB exclusion constraint (`tstzrange` `[)`), optimistic/pessimistic, holds with expiry, idempotency key, office se shard.

::: card
@q Meeting slots ke liye half-open interval `[start, end)` kyun?
@a Kyunki tab 10:00–11:00 ke baad 11:00–12:00 allowed hai (end wala minute agli meeting ka), aur overlap ka test ek line ka ho jaata hai: `a.start < b.end && b.start < a.end`. Closed interval mein back-to-back meetings reject ho jaati hain.
:::

::: card
@q Overlap ka sabse simple sahi test kya hai, aur common galat version?
@a Sahi: `a.start < b.end && b.start < a.end`. Galat: sirf "naya start existing ke andar hai ya naya end andar hai" check karna; 08:00–13:00 jaisi booking jo 10:00–11:00 ko poora dhak le, uska na start andar hai na end, toh wo chhoot jaati hai.
:::

::: card
@q `TreeMap` mein conflict check sirf do neighbours se kyun ho jaata hai?
@a Ek room ki bookings aapas mein overlap nahi karti, isliye start se sorted list end se bhi sorted hai. `floorEntry(start)` se pehle wali sab hamare start se pehle khatam ho chuki hain, aur `higherEntry(start)` ke baad wali uske bhi baad shuru hoti hain. Toh sirf `floor.end > start` aur `higher.start < end` check karo: O(log n).
:::

::: card
@q Ek room ka "Monday ka schedule" nikaalte waqt kya miss hota hai?
@a Pichhli raat shuru hui booking jo Monday mein ghus rahi hai (e.g. Sunday 23:00–Monday 01:00). `subMap(dayStart, dayEnd)` sirf Monday ko shuru hone wali deta hai; `lowerEntry(dayStart)` check karo ki uska end dayStart ke baad hai.
:::

::: card
@q `freeRooms` ka result kis order mein aur kyun?
@a Capacity ascending, phir id. Chhota fitting room pehle, taaki bade rooms bade groups ke liye bache rahein; aur `ConcurrentHashMap` ka iteration order fixed nahi hai, sort ke bina output har run alag ho sakta hai.
:::

::: card
@q Recurring booking mein ek occurrence clash kare toh?
@a Clarify karo. Default all-or-nothing: pehle saare occurrences check, ek bhi clash ho toh kuch book nahi, aur error mein har clashing occurrence (date + kis booking se). Doosra option skip-conflicting: free wale book, clashing report. Occurrence-by-occurrence book karna galat hai: aadhi series ban jaati hai.
:::

::: card
@q Weekly occurrences `Instant` pe `Duration.ofDays(7)` jod ke kyun nahi banate?
@a "Har Monday 10:00" office ki wall clock ka 10:00 hai. DST wale zone mein switch ke baad 7×24 ghante jodne se meeting 09:00 ya 11:00 pe aa jaati hai. `LocalDateTime.plusWeeks(1)` karo aur zone se `Instant` banao.
:::

::: card
@q Poori series cancel karne ka sahi matlab?
@a Sirf wo occurrences jo abhi shuru nahi hui (clock se check). Ho chuki meetings history hain, unhe delete nahi karte. Ek occurrence cancel karna bas us booking ka normal cancel hai, `seriesId` se poori series milti hai.
:::

::: card
@q Earliest free slot kaise dhoondha?
@a Window = working hours (aaj ho toh now se). Attendees ki busy bookings ek baar nikaalo; har fitting room ke liye unme room ki bookings jodo, start se sort, aur sweep: `cursor + length <= b.start` ho toh cursor jawab, warna `cursor = max(cursor, b.end)`. Rooms mein sabse jaldi start jeetta hai, tie pe chhota room.
:::

::: card
@q Do log same second pe same slot book karein: kya hota hai aur fix?
@a Check-then-act race: dono `findConflict` mein khaali dekhte hain aur dono add karte hain. Fix: us room ke lock (yahan `RoomSchedule` ka monitor) ke andar check + add. Lock per room hai, toh alag rooms parallel book hote hain. Multiple servers pe ye guarantee DB constraint ya `SELECT ... FOR UPDATE` se aati hai.
:::

::: card
@q Multiple app servers pe double booking DB level pe kaise rokoge?
@a PostgreSQL exclusion constraint: `EXCLUDE USING gist (room_id WITH =, tstzrange(start_at, end_at) WITH &&)`. `tstzrange` default `[)` hai, toh back-to-back allowed. Doosra concurrent insert constraint pe fail hota hai aur app use conflict dikhati hai. Saath mein holds with expiry aur idempotency key.
:::

::: quiz
@q Room mein 10:00–11:00 booked hai. Inme se kaunsi nayi booking accept hogi (half-open slots)?
@options
- 10:30–11:30
- 08:00–13:00
- 11:00–12:00
- 10:15–10:45
@answer 3
@explain `11:00 < 11:00` false hai, toh overlap nahi: back-to-back allowed. Baaki teeno right-side overlap, poora dhakna aur poora andar hain.
:::

::: quiz
@q Room ki bookings: 09:00–10:00, 10:30–12:00, 14:00–15:00. Naya slot 11:30–14:30. `floorEntry(11:30)` aur `higherEntry(11:30)` kya dete hain, aur clash?
@options
- floor 09:00–10:00, higher 14:00–15:00; clash nahi
- floor 10:30–12:00, higher 14:00–15:00; clash, floor ka end 12:00 > 11:30
- floor 10:30–12:00, higher none; clash nahi
- floor none, higher 10:30–12:00; clash
@answer 2
@explain 11:30 se pehle ya barabar shuru hone wali aakhri booking 10:30–12:00 hai, aur uska end 12:00 > 11:30, toh clash (higher 14:00 < 14:30 bhi clash hai, par pehla mil gaya). Ek hi booking left side pe check hoti hai, kyunki 09:00–10:00 to 10:30 se pehle khatam ho chuki.
:::

::: quiz
@q Weekly series 4 occurrences ki, aur 2nd aur 4th clash karte hain. All-or-nothing policy pe kya hona chahiye?
@options
- 1st aur 3rd book, error mein 2nd aur 4th
- 1st book, 2nd pe error, baaki try hi nahi
- Kuch book nahi, error mein 2nd aur 4th dono
- Sab book, clashing wale overwrite
@answer 3
@explain Pehle saare occurrences check, phir hi write. Ek bhi clash ho toh kuch nahi banta, aur user ko saare clashes ek saath milte hain taaki ek baar mein fix kare. Option 1 skip-conflicting policy hai, jo alag se maangi jaani chahiye.
:::

::: quiz
@q `Recurrence.until(WEEKDAYS, Fri 18 Dec)`, first slot Mon 14 Dec 09:30–09:45. Kitni occurrences?
@options
- 4
- 5
- 7
- 3
@answer 2
@explain Mon, Tue, Wed, Thu, Fri: 5. `until` inclusive hai, aur WEEKDAYS weekend skip karta hai (DAILY hota toh bhi 18 tak 5 hi hote, kyunki beech mein weekend nahi hai).
:::

::: quiz
@q Working hours 09:00–18:00. Attendees busy: 09:00–12:00 aur 10:00–10:30. Room busy: 12:00–12:30. 30 min ki meeting ka earliest slot?
@options
- 10:30
- 12:00
- 09:00
- 12:30
@answer 4
@explain Sorted busy: 09:00–12:00, 10:00–10:30, 12:00–12:30. Cursor 12:00 tak jaata hai, 10:00–10:30 pe `max` ki wajah se 12:00 hi rehta hai (bina `max` ke galti se 10:30 aata), phir 12:00–12:30 ke baad 12:30.
:::

::: quiz
@q Abhi Tue 10:05 hai aur Tuesday ke liye suggestion maanga. Suggester sabse pehla start kaunsa consider karta hai (15 minute grid)?
@options
- 09:00
- 10:05
- 10:15
- 10:30
@answer 3
@explain Window ka start `max(09:00, now)` hai aur now ko agle 15 minute pe round kiya: 10:15. Past slot suggest karna bekaar hai, aur 10:05 jaisa odd start user ko ajeeb lagta hai.
:::

::: quiz
@q 8 threads ek saath same room ka same slot book karte hain, aur check + add ek per-room lock ke andar hai. Demo mein kya print karna sahi hai?
@options
- Jeetne wale user ka naam
- Har thread ka result order mein
- Sirf "1 ok, 7 rejected" aur room ki booking count
- Kuch nahi, threads ka output deterministic nahi hota
@answer 3
@explain Kaun jeeta ye har run pe alag hai, par totals join ke baad guaranteed hain. Deterministic aggregates print karo, taaki demo (aur validator) har baar same output de.
:::
