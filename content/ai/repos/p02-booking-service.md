# Practice repo: Booking Service

Ek office ka meeting-room booking service: teams room **book** karti hain `[start, end)` slot ke liye, booking **cancel** karti hain, kisi room ka **day view** dekhti hain, aur kisi slot ke liye **free rooms** dhoondti hain. Repo mein 10 Java files aur ek plain-JDK `TestMain` hai. Abhi 7 tests pass aur 8 fail ho rahe hain. Teen parts hain, bilkul AI-assisted round jaise: bugs, ek feature, ek optimisation.

Is repo ka asli topic **time** hai: interval ki boundaries, time zones, aur "abhi" kaun decide karta hai. Ye teeno jagah AI bahut confident hokar *almost right* code deta hai.

Upar se **starter** download karo, IntelliJ mein AI assistant ke saath kholo, aur 60 minute ka timer lagao. Round ka format [ai-01](#/topic/ai-01) mein, naye code ko padhne ka tareeka [ai-02](#/topic/ai-02) mein, AI se kaam lene ka tareeka [ai-03](#/topic/ai-03) mein, aur debugging method [ai-04](#/topic/ai-04) mein hai.

| Minute | Kya karna hai |
|---|---|
| 0–8 | Tests chalao, repo ka map banao, interviewer ko bolo |
| 8–25 | Part 1: do alag bugs, do alag causes |
| 25–40 | Part 2: cancellation policy |
| 40–55 | Part 3: `findFreeRooms()` ko per-room `TreeMap` se fast |
| 55–60 | Kya kiya, kya risk hai, aage kya karte |

## Setup aur pehle 8 minute

1. Zip kholo, IntelliJ mein **Open** → folder, `src` pe right-click → **Mark Directory as** → **Sources Root**. `TestMain` run karo. Terminal se:

   ```text
   javac -d out $(find src -name "*.java") && java -cp out booking.TestMain
   ```

2. Output padho, abhi code nahi. Teen tarah ki failures dikhengi: `BookingConflictException` (code ne ek valid booking reject kar di), `AssertionError` (galat list aayi), aur `UnsupportedOperationException` (feature hai hi nahi). Ek aur `AssertionError` hai jisme ek bada number hai (880000): wo performance wala test hai, correctness wala nahi.
3. Repo ka map, ek-ek line mein, zor se bolo:
   - `model/`: `Room` (id, name, capacity), `Booking` (room, team, start, end, status) aur `BookingStatus` (`CONFIRMED`, `CANCELLED`, `LATE_CANCEL`). `Booking` ek record hai, yaani immutable; status badalne ke liye `withStatus` naya object deta hai.
   - `repo/`: interface + in-memory implementation; rooms, bookings, aur `findConflict(room, start, end)`, jis pe `book()` aur `findFreeRooms()` dono tike hain.
   - `service/BookingService`: saare rules; har public method `synchronized`. Constructor mein `Clock` **aur** ek alag `officeZone` aata hai.
   - `support/`: `MutableClock` (test time control karta hai, aur ye UTC mein chalta hai, jaise zyaadatar servers), `Metrics` (conflict check ne kitni bookings dekhi).
   - `TestMain`: tests ke groups ke comments hi task ke parts batate hain. Helper `at("2026-12-14T10:00")` office ka wall-clock time (`Asia/Kolkata`) `Instant` mein badalta hai.
4. Core invariant dhoondo: **ek room ki do active bookings kabhi overlap nahi karti.** Ise kaun enforce karta hai? `book()` lock ke andar `findConflict` karke. Ye line Part 1 aur Part 3 dono mein kaam aayegi.

::: tip
Ek chhota sawaal khud se poochho jo is repo mein sab kuch khol deta hai: "`Booking` ka `end` inclusive hai ya exclusive?" `Booking.java` ka class comment jawab deta hai. Code wahi karta hai ya nahi, ye Part 1 hai.
:::

## Part 1: failing tests pass karao

::: interview
"Teen tests fail ho rahe hain: `back_to_back_bookings_are_allowed`, `free_rooms_include_room_that_frees_up_at_start`, `day_view_uses_office_time_zone`. Inhe theek karo. Public API mat badalna."
:::

Symptoms: pehle test pe `BookingConflictException: Room ROOM-A is already booked by team-alpha from 10:00 to 11:00`, jabki nayi booking 11:00 se shuru ho rahi thi. Doosre pe "expected [ROOM-A, ROOM-B, ROOM-C] but was [ROOM-C]". Teesre pe Dec 14 ke day view mein `2026-12-15T05:00` wali booking dikh rahi hai. Pehle do ka cause ek hai, teesre ka bilkul alag.

<details class="disclosure"><summary>Hint</summary>

Pehle do: `book()` aur `findFreeRooms()` dono ek hi method pe tike hain, `findConflict`, aur wo `Booking.overlaps` pe. 10:00–11:00 aur 11:00–12:00 ke liye `overlaps` haath se evaluate karo. Teesra: 2026-12-15 05:00 office time (IST, UTC+05:30) UTC mein kitne baje aur kis date ko hai? `dayView` date kis zone mein nikaal raha hai, aur test ka clock kis zone mein chal raha hai?

</details>

### Good prompts to try

```text
Booking is a record with Instant start and end. The class comment says start is inclusive and end is exclusive.
Here is Booking.overlaps:
  return otherStart.compareTo(end) <= 0 && otherEnd.compareTo(start) >= 0;
Evaluate it for an existing booking 10:00-11:00 and a new request 11:00-12:00, step by step.
Then give the correct condition for half-open ranges and 4 edge cases I should test. Do not touch other files.
```

```text
FAIL day_view_uses_office_time_zone: ROOM-C on Dec 14: expected [2026-12-14T10:00, 2026-12-14T15:00]
but was [2026-12-14T10:00, 2026-12-14T15:00, 2026-12-15T05:00]
The office zone is Asia/Kolkata, the test clock is a MutableClock in UTC, and BookingService receives both.
Here is dayView. Explain which zone it uses to turn an Instant into a LocalDate and why that gives this output.
```

### Where the AI tends to be almost right

- **Symptom fix in `book()`.** AI aksar `book()` mein likh dega "agar conflict ka `end` naye `start` ke barabar hai toh ignore karo". `back_to_back_bookings_are_allowed` pass ho jaata hai, par `findFreeRooms()` abhi bhi touching rooms ko busy batata hai, aur 09:00–10:00 wala case (naya `end` == purana `start`) bhi chhoot jaata hai. Cause `Booking.overlaps` hai; fix wahin karo, dono callers apne aap theek.
- **Sirf ek taraf ka `<=` hatana.** `otherStart < end && otherEnd >= start` jaisa adha fix 11:00 wala case theek karta hai par 09:00–10:00 wala nahi. Half-open ranges symmetric hain: dono taraf strict.
- **`clock.getZone()` ya `ZoneId.systemDefault()`.** AI kahega "date nikaalne ke liye clock ka zone use karo" (jo starter already kar raha hai), ya `systemDefault()`. Tumhari laptop pe `systemDefault()` IST ho sakta hai aur test pass bhi ho jaayega, par CI ya server pe UTC hai aur bug wapas. Service ke paas `officeZone` field hai; "office ka din" wahi define karta hai.
- **Fixed offset `ZoneOffset.ofHoursMinutes(5, 30)`.** India pe kaam karega, par jis office mein DST hai (London, New York) wahan saal mein do baar galat. Hamesha `ZoneId` region, offset nahi.

<details class="disclosure"><summary>Solution walkthrough</summary>

**Cause 1: closed intervals.** Class comment kehta hai booking `[start, end)` hai, yaani `end` exclusive. Par `overlaps` `<=` aur `>=` use kar raha tha, jo closed ranges `[start, end]` ka formula hai. 10:00–11:00 aur 11:00–12:00 ke liye: `11:00 <= 11:00` true, `12:00 >= 10:00` true → "overlap". Half-open ranges tab overlap karti hain jab dono ek doosre ke khatam hone se **pehle** shuru hon:

```java nocheck
/**
 * Half-open ranges: [start, end) and [otherStart, otherEnd) overlap when each one starts before the other ends.
 * Touching ranges such as 10:00-11:00 and 11:00-12:00 do not overlap.
 */
public boolean overlaps(Instant otherStart, Instant otherEnd) {
    return otherStart.isBefore(end) && otherEnd.isAfter(start);
}
```

Ek method, do callers (`book` aur `findFreeRooms` via `findConflict`), dono tests ek saath green.

**Cause 2: galat zone.** `dayView` date `LocalDate.ofInstant(b.start(), clock.getZone())` se nikaal raha tha. Clock UTC mein hai. 2026-12-15 05:00 IST = 2026-12-14 23:30 UTC, toh UTC date Dec 14 aayi aur booking pichhle din pe dikhi. "Office ka din" office ke zone se nikalta hai:

```java nocheck
if (LocalDate.ofInstant(b.start(), officeZone).equals(day)) out.add(b);
```

Clock ka kaam hai **abhi kya time hai** batana; **kis calendar mein** dekhna hai wo business rule hai, isliye `officeZone` alag inject hota hai. Saare tests dobara chalao: ab 10 pass, 5 fail (Part 2 aur Part 3 wale). Zor se bolo: "Do bugs, do causes. Overlap formula closed ranges ka tha, jabki model half-open hai; fix shared method mein kiya. Day view server ke UTC clock ka zone use kar raha tha, office ka nahi."

</details>

## Part 2: cancellation policy

::: interview
"Teams aakhri minute pe room chhod deti hain aur doosri teams ko pata hi nahi chalta. Naya rule: start se 2 ghante pehle tak cancel free hai. Uske baad cancel ho sakta hai, par wo `LATE_CANCEL` record hoga. Dono case mein slot free ho jaana chahiye. `cancel()` implement karo."
:::

Tests: `cancel_until_two_hours_before_is_free`, `cancel_within_two_hours_is_late`, `cancel_frees_the_slot`, `cancel_rejects_started_or_cancelled_booking`. Pehle tests padho: wo tumhare clarifying questions ke jawab hain. Exactly 2 ghante pehle free hai ya late? Booking record se hatani hai ya rakhni hai? Shuru ho chuki booking cancel ho sakti hai?

<details class="disclosure"><summary>Hint</summary>

`cancel_until_two_hours_before_is_free` mein 12:00 ki booking 10:00 pe cancel hoti hai aur `CANCELLED` expect hai, yaani boundary free hai: `now <= start - 2h`. `Booking` record hai; `withStatus` naya object lautata hai, aur repo mein `save` kiye bina kuch nahi badalta. Slot free kaise hoga? Repo ka `findConflict` sirf `isActive()` bookings dekhta hai.

</details>

### Good prompts to try

```text
Implement BookingService.cancel(long bookingId). Context:
- Booking is an immutable record with status (CONFIRMED, CANCELLED, LATE_CANCEL) and withStatus(newStatus).
- The service has Clock clock and BookingRepository repo; repo.save(booking) replaces the stored booking by id.
- FREE_CANCELLATION_WINDOW = 2 hours.
Rules: unknown id -> NoSuchElementException; not CONFIRMED -> IllegalStateException;
now >= start -> IllegalStateException; now <= start - window -> CANCELLED, otherwise LATE_CANCEL.
Return the updated booking. Java 21, keep it synchronized, use clock.instant(), no new dependencies.
```

```text
Here is my cancel() and the test cancel_until_two_hours_before_is_free.
Walk through the test with the clock values (08:00, then 10:00) and the booking starts (15:00, 12:00)
and tell me which status my code returns each time. Do not change the code.
```

### Where the AI tends to be almost right

- **`isBefore` boundary.** `now.isBefore(start.minus(window))` likhega; exactly 2 ghante pehle wo `LATE_CANCEL` dega aur boundary test fail. "Free until 2 hours before" inclusive hai: `!now.isAfter(start.minus(window))`.
- **`withStatus` ke baad `save` bhool jaana.** Record immutable hai: `b.withStatus(...)` ek naya object hai jo kahin store nahi hua. Method sahi status lautayega, par repo mein booking abhi bhi `CONFIRMED` hai aur slot block. `cancel_frees_the_slot` pakad leta hai.
- **Booking delete kar dena.** "Slot free karna hai" sunke AI `bookings.remove(id)` suggest karta hai. Slot free ho jaata hai, par `LATE_CANCEL` ka record hi gayab; `cancel_within_two_hours_is_late` stored status check karta hai. Late cancel ka poora point hi record rakhna hai.
- **`Instant.now()` ya `LocalDateTime.now()`.** Injected `clock` ko ignore karke. Test ka clock 2026-12-14 08:00 IST pe ruka hua hai; real time se sab galat.

<details class="disclosure"><summary>Solution walkthrough</summary>

```java nocheck
public synchronized Booking cancel(long bookingId) {
    Booking b = booking(bookingId);                                   // NoSuchElementException if unknown
    if (!b.isActive()) throw new IllegalStateException("Booking " + bookingId + " is already " + b.status());
    Instant now = clock.instant();
    if (!now.isBefore(b.start())) throw new IllegalStateException("Booking " + bookingId + " has already started");
    boolean free = !now.isAfter(b.start().minus(FREE_CANCELLATION_WINDOW));   // now <= start - 2h
    Booking cancelled = b.withStatus(free ? BookingStatus.CANCELLED : BookingStatus.LATE_CANCEL);
    repo.save(cancelled);                                             // records are immutable: store the new copy
    return cancelled;
}
```

Slot apne aap free ho jaata hai kyunki `findConflict` aur `activeBookings` sirf `CONFIRMED` bookings dekhte hain. Validation ka order bhi socha hua hai: pehle "already cancelled" check, phir "already started", taaki ek cancelled booking pe dobara cancel ka error message sahi ho. Ab 14 pass, 1 fail.

Zor se bolo: "Boundary maine tests se confirm ki: exactly 2 ghante pehle free hai. Booking delete nahi ki, status badla, kyunki late cancel ka record hi is feature ka maksad hai. Production mein `LATE_CANCEL` count per team ek report ya penalty mein jaayega."

</details>

## Part 3: `findFreeRooms()` ko fast banao

::: interview
"Office mein 50 rooms hain aur har room ki mahino ki bookings. 'Abhi kaunsa room free hai' screen dheemi ho gayi hai. Har room ke conflict check ko ek-do bookings tak le aao. Koi aur test nahi tootna chahiye."
:::

Test `find_free_rooms_examines_few_bookings` 20 extra rooms banata hai, har room mein 200 bookings, aur `findFreeRooms` 10 baar bulata hai. `Metrics` gin raha hai ki conflict checks ne kitni bookings dekhi: abhi 880,000, target 440 (har room har query 2). `find_free_rooms_checks_both_neighbours` abhi **pass** ho raha hai; wo tumhara guard hai: naye code ko bhi wahi jawab dene hain.

<details class="disclosure"><summary>Hint</summary>

`findConflict` har room ke liye **saare rooms ki saari** bookings scan karta hai. Per room ek `TreeMap<Instant, Booking>` rakho, start ke hisaab se sorted. Core invariant yaad karo: ek room ki active bookings overlap nahi karti, toh start ke order mein sorted hain aur end ke order mein bhi. Query `[start, end)` se kaunsi **ek** booking overlap kar sakti hai? Wo jiska start `end` se pehle sabse aakhri hai.

</details>

### Good prompts to try

```text
InMemoryBookingRepository.findConflict(roomId, start, end) scans every booking of every room.
I want a per-room TreeMap<Instant, Booking> of ACTIVE bookings keyed by start.
Active bookings of one room never overlap (book() checks under a lock).
Show: the index field, how save() keeps it right when a booking is inserted AND when its status changes to
CANCELLED/LATE_CANCEL, activeBookings(), and findConflict() using one TreeMap lookup.
Keep metrics.recordExamined() once per booking examined. Explain why one lookup is enough.
```

```text
Here is my findConflict using index.lowerEntry(end). Room A has [09:00,10:30) and [11:00,12:00),
room B has [10:15,10:45). For the query [10:00,11:00), trace what lowerEntry, floorEntry(end) and
floorEntry(start) would return for each room, and which of them give the right answer.
```

### Where the AI tends to be almost right

- **`floorEntry(start)`.** "Jo booking query se pehle shuru hui, wahi check karo": room B ki 10:15 wali booking query ke **andar** shuru hoti hai, `floorEntry(10:00)` use dekhta hi nahi, aur B ko free bata deta hai. `book()` bhi aisi overlapping booking accept kar lega.
- **`floorEntry(end)`.** Lagta sahi hai, par `floorEntry` key `== end` ko bhi lautata hai. Room A mein 11:00 wali booking milti hai, wo touching hai toh "no conflict", aur 09:00–10:30 wali asli conflict chhoot jaati hai. Half-open ke saath `lowerEntry(end)` (strictly less) chahiye. `find_free_rooms_checks_both_neighbours` isi ke liye hai.
- **Cancel pe index se hatana bhool jaana.** AI `save()` mein sirf `put` karta hai. Cancelled booking ka status map mein badal gaya, par `TreeMap` mein purana `CONFIRMED` object baitha hai aur slot block rehta hai. `cancel_frees_the_slot` (Part 2 ka test) laal ho jaata hai: isiliye har part ke baad **saare** tests chalao.
- **`TreeMap<Instant, List<Booking>>` ya `subMap(start, end)` scan.** Chalega, par zaroorat nahi: invariant kehta hai ek room mein ek start pe ek hi active booking. `subMap` lambi bookings (jo query se pehle shuru hoti hain) miss karta hai, jaise room C ki 08:00–13:00.

<details class="disclosure"><summary>Solution walkthrough</summary>

```java nocheck
/** Active bookings per room, keyed by start. Active bookings of one room never overlap, so starts are unique. */
private final Map<String, TreeMap<Instant, Booking>> activeByRoom = new HashMap<>();

@Override
public void save(Booking booking) {
    Booking previous = bookings.put(booking.id(), booking);
    if (previous != null && previous.isActive()) {
        activeByRoom.get(previous.roomId()).remove(previous.start());     // e.g. it was just cancelled
    }
    if (booking.isActive()) {
        activeByRoom.computeIfAbsent(booking.roomId(), k -> new TreeMap<>()).put(booking.start(), booking);
    }
}

@Override
public Optional<Booking> findConflict(String roomId, Instant start, Instant end) {
    TreeMap<Instant, Booking> index = activeByRoom.get(roomId);
    if (index == null) return Optional.empty();
    // Only the booking with the latest start before `end` can overlap: every earlier one also ends earlier.
    Map.Entry<Instant, Booking> candidate = index.lowerEntry(end);
    if (candidate == null) return Optional.empty();
    metrics.recordExamined();
    Booking b = candidate.getValue();
    return b.overlaps(start, end) ? Optional.of(b) : Optional.empty();
}
```

`activeBookings(roomId)` ab `List.copyOf(index.values())` hai: pehle se start ke order mein, sort ki zaroorat nahi. Ek lookup kyun kaafi hai: jo bhi booking `[start, end)` se overlap kare uska start `end` se pehle hoga. Un sab mein `lowerEntry(end)` wali ka start sabse baad mein hai, aur kyunki bookings overlap nahi karti, uska end bhi sabse baad mein. Agar wo `start` se pehle khatam ho gayi, toh baaki sab bhi. Cost O(log n) per room, aur ek record.

Ab saare 15 tests pass. Zor se bolo: "Index sirf `save()` mein update hota hai, jo insert aur status change dono ka raasta hai, isliye cancel apne aap index se hat jaata hai. Ye trick invariant pe tiki hai ki ek room mein active bookings overlap nahi karti; wo invariant `book()` lock ke andar enforce karta hai. Trade-off: ek extra map, aur koi bhi naya write path `save()` ke bina nahi hona chahiye."

Agla step jo bol sakte ho: `findFreeRooms` abhi bhi har room pe loop karta hai, O(R log n). Hazaaron rooms ke liye capacity ke hisaab se rooms ka index, ya scale pe DB mein `(room_id, start_at)` index aur `tstzrange` exclusion constraint.

</details>

## What the interviewer grades here

| Kya dekhte hain | Strong signal | Weak signal |
|---|---|---|
| Orientation | Tests chalaye, `[start, end)` contract padha, clock aur office zone ka farak pakda | Seedha AI se "fix all tests" |
| Root cause | `overlaps` mein fix, `officeZone` use kiya | `book()` mein special case, `systemDefault()` |
| AI use | Narrow prompts, boundary cases haath se trace karwaye | Poori files paste, bada diff bina padhe accept |
| Verification | Har part ke baad saare tests, boundary values (exactly 2h, touching slots) pe dhyaan | Sirf target test chalaya |
| Design sense | Index `save()` mein, invariant bola, `lowerEntry` ka reason samjhaya | Index service mein, cancel path bhool gaye |
| Communication | Har fix ka cause aur trade-off ek line mein | Chup-chaap typing |

## Quick recap

- Pehle contract padho: booking `[start, end)` hai. Half-open overlap = `otherStart < end && otherEnd > start`.
- Fix shared method (`Booking.overlaps`) mein karo, caller mein special case nahi; tab `book` aur `findFreeRooms` dono theek.
- Clock "abhi kab hai" batata hai; "kaunsa din" office ka `ZoneId` batata hai. `clock.getZone()` / `systemDefault()` / fixed offset sab almost right.
- Part 2: boundary tests se confirm karo (exactly 2h = free), `withStatus` ke baad `save`, record delete nahi.
- Part 3: non-overlap invariant ki wajah se per-room `TreeMap` mein sirf `lowerEntry(end)` dekhna kaafi hai; `floorEntry` dono variants galat.
- Index wahan update karo jahan har write guzarta hai (`save()`), taaki cancel jaise status changes bhi cover hon.

::: card
@q Back-to-back bookings (10:00–11:00 aur 11:00–12:00) kyun reject ho rahi thi?
@a `Booking.overlaps` closed-range formula use kar raha tha (`<=`, `>=`), jabki booking `[start, end)` hai. 11:00 <= 11:00 true ho gaya. Half-open ke liye dono taraf strict: `otherStart.isBefore(end) && otherEnd.isAfter(start)`.
:::

::: card
@q Overlap fix `book()` mein special case se kyun nahi karna chahiye?
@a Cause `Booking.overlaps` hai, aur `findFreeRooms` bhi `findConflict` ke through usi pe tika hai. `book()` mein patch se free-rooms screen abhi bhi galat rahegi, aur ulta wala case (naya end == purana start) chhoot sakta hai.
:::

::: card
@q 05:00 IST ki booking pichhle din ke day view mein kyun aayi?
@a `dayView` date `clock.getZone()` se nikaal raha tha, aur server clock UTC mein hai. 05:00 IST = 23:30 UTC pichhle din. Office ka din `LocalDate.ofInstant(start, officeZone)` se nikalta hai.
:::

::: card
@q `ZoneId.of("Asia/Kolkata")` aur `ZoneOffset.ofHoursMinutes(5, 30)` mein kya farak hai, aur office zone ke liye kaunsa?
@a Offset fixed number hai; `ZoneId` region hai jisme DST aur historical rules aate hain. India mein dono same dikhte hain, par DST wale office ke liye offset saal mein do baar galat hoga. Hamesha region `ZoneId`.
:::

::: card
@q "Start se 2 ghante pehle tak free" ko code mein kaise likhoge?
@a `!now.isAfter(start.minus(Duration.ofHours(2)))`, yaani `now <= start - 2h` → `CANCELLED`, warna `LATE_CANCEL`. `isBefore` likha toh exactly 2 ghante pe galat `LATE_CANCEL`.
:::

::: card
@q Immutable `Booking` record ka status badalne mein common bug kya hai?
@a `b.withStatus(...)` naya object deta hai; agar `repo.save(...)` nahi kiya toh stored booking abhi bhi `CONFIRMED` hai aur slot block rehta hai, jabki method sahi status lauta deta hai.
:::

::: card
@q Per-room `TreeMap` mein conflict check ke liye sirf `lowerEntry(end)` kaafi kyun hai?
@a Ek room ki active bookings overlap nahi karti, toh start ke order mein end bhi sorted hain. Overlap karne wali har booking ka start `end` se pehle hoga, aur un mein sabse aakhri start wali ka end sabse bada. Agar wo overlap nahi karti, toh koi nahi karti.
:::

::: card
@q Index ko `save()` mein update karna kyun zaroori hai, `book()` mein nahi?
@a Cancel bhi `save()` se guzarta hai (status change). Index sirf `book()` mein update kiya toh cancelled booking `TreeMap` mein reh jaayegi aur slot block rahega. Jahan har write guzarta hai, wahi index ki jagah hai.
:::

::: quiz
@q Room mein 10:00–11:00 booked hai (`[start, end)`). Kaunsi request **reject** honi chahiye?
@options
- 11:00–12:00
- 09:00–10:00
- 10:59–11:01
- 08:00–09:00
@answer 3
@explain 10:59 < 11:00 aur 11:01 > 10:00, toh overlap. 11:00–12:00 aur 09:00–10:00 sirf touch karti hain, half-open mein wo overlap nahi.
:::

::: quiz
@q Server clock UTC mein hai, office `Asia/Kolkata` mein. Booking 2026-12-15 05:00 IST se shuru hoti hai. `LocalDate.ofInstant(start, ZoneOffset.UTC)` kya dega?
@options
- 2026-12-15
- 2026-12-14
- 2026-12-16
- Exception, kyunki zone alag hain
@answer 2
@explain 05:00 IST = 23:30 UTC, 14 December. Isiliye booking pichhle din ke view mein dikhi.
:::

::: quiz
@q AI ne `dayView` ke liye `ZoneId.systemDefault()` suggest kiya aur tumhari laptop pe test pass ho gaya. Problem?
@options
- Koi problem nahi, test pass hai
- Result machine ke zone pe depend karta hai; UTC server ya CI pe bug wapas aayega. Office ka zone service ka `officeZone` hai
- `systemDefault()` deprecated hai
- Performance kharab hogi
@answer 2
@explain Laptop IST pe hai isliye pass hua. Business rule "office ka din" hai, machine ka din nahi.
:::

::: quiz
@q Booking 12:00 pe shuru hoti hai, free window 2 ghante. 10:00:00 pe cancel hua. Status?
@options
- `LATE_CANCEL`
- `CANCELLED`
- `IllegalStateException`
- Depends on the time zone
@answer 2
@explain `now <= start - 2h` → 10:00 <= 10:00 true → free. Boundary inclusive hai, test isi ko check karta hai.
:::

::: quiz
@q Room A mein `[09:00,10:30)` aur `[11:00,12:00)` hain. Query `[10:00,11:00)` ke liye `floorEntry(end)` kya karega?
@options
- 09:00 wali booking deta hai, conflict sahi pakda
- 11:00 wali booking deta hai, jo sirf touch karti hai, toh "no conflict" aur asli conflict chhoot jaata hai
- `null` deta hai
- Exception
@answer 2
@explain `floorEntry` key `<= end` deta hai, toh 11:00 milti hai. `lowerEntry(end)` (strictly less) 09:00 wali deta jo sach mein overlap karti hai.
:::

::: quiz
@q Part 3 ke baad `cancel_frees_the_slot` (Part 2 ka test) fail ho gaya. Sabse likely cause?
@options
- `cancel()` ka boundary galat hai
- `save()` naye status ke saath purani active entry ko per-room `TreeMap` se nahi hata raha
- `Metrics` reset nahi hua
- `TreeMap` thread-safe nahi hai
@answer 2
@explain Cancelled booking `bookings` map mein update ho gayi par index mein purana `CONFIRMED` object reh gaya, toh `findConflict` use abhi bhi dekh raha hai.
:::
