# How to approach a machine coding round

Machine-coding round mein log aksar design ki wajah se reject nahi hote. Unhe ye cheez maarti hai: 85 minute baad code compile nahi hota, `main` mein ek bhi scenario nahi chalta, aur interviewer ke "isko run karke dikhao" pe jawab hota hai "bas do minute, ek error hai". Achha OOP aur SOLID ([lld-01](#/topic/lld-01), [lld-02](#/topic/lld-02)) zaroori hai, par is round mein unhe ek **ghadi ke against** deliver karna hota hai.

Ye chapter process ke baare mein hai: round kaisa dikhta hai, kya judge hota hai, 90 minute ko kaise baanto, code ko packages mein kaise rakho, concurrency kahan maayne rakhti hai, aur end mein ek poora worked example jo shuru se demo output tak jaata hai. Aage ke 20 machine-coding problems ([Parking Lot](#/topic/lld-m01) se Inventory System tak) isi template pe chalenge.

## Machine-coding round asal mein kaisa dikhta hai

Format company aur team ke hisaab se badalta hai, par typical shape ye hai:

- **Problem statement**: ek doc ya message jisme 1–2 paragraph ka context, phir **must-haves** (core requirements) aur **good-to-haves** (bonus). Kabhi input commands ke form mein hota hai (jaise `PARK KA-01-1234 CAR`) aur expected output format bhi diya hota hai; kabhi sirf "ye operations support karo".
- **Coding time: 60–120 minute.** Apne laptop aur IDE pe, aksar screen share ke saath. Kahin beech mein interviewer check-in karta hai, kahin poora time akele.
- **Expectation: working, runnable code.** Data in-memory (`Map`, `List`). Spring, DB, REST controllers, UI kuch nahi, jab tak explicitly na bola jaaye. Plain Java + `main` driver ya simple tests.
- **Phir review/extension discussion** (15–30 minute): interviewer code padhta hai, run karwata hai, aur poochta hai "naya payment type kaise add karoge?", "do users ek saath same slot book karein toh?", "ye class itni badi kyun hai?". Kahin code submit hota hai (zip ya repo) aur review baad mein hota hai.

Isliye recruiter se pehle confirm kar lo: duration, language, IDE/internet allowed hai ya nahi, tests expected hain ya `main` demo kaafi hai, aur input commands se aayega ya method calls se. Ye sawaal poochna professional lagta hai, kamzori nahi.

::: warn
Round ke din Spring Boot, Lombok ya naya build setup mat lao jab tak bola na jaaye. Dependency download ya annotation processing atka toh 10 minute gaye. Practice mein IntelliJ ka plain Java project (aur JUnit chahiye toh Maven/Gradle) 2 minute mein banana aur run karna haath mein bitha lo.
:::

### Whiteboard LLD discussion se farak

| | Machine-coding round | Whiteboard / discussion LLD |
|---|---|---|
| Output | Compile + run hone wala code, live demo | Class diagram, interfaces, kuch key methods |
| Time | 60–120 min coding + review | 45–60 min baat-cheet |
| Focus | Har must-have end-to-end chale | Breadth: entities, relationships, patterns, trade-offs |
| Kya judge hota hai | Working code, structure, edge cases, extensibility | Modelling clarity, reasoning, communication |
| Typical failure | Design achha, code nahi chala | Seedha code mein kood gaye, trade-offs pe baat hi nahi |

Base dono ki same hai: OOP, SOLID, composition aur UML ([lld-03](#/topic/lld-03)), patterns. Farak ye hai ki machine coding mein tumhara design **compiler aur demo se guzarta hai**. Whiteboard pe "yahan Strategy lagega" bolna kaafi hai; yahan wo Strategy compile hokar sahi output deni chahiye.

## Evaluation rubric: kya dekha jaata hai

[lld-01](#/topic/lld-01) mein paanch cheezein dekhi thin. Machine coding ka poora rubric thoda bada hai:

| Criterion | Achha signal | Red flag |
|---|---|---|
| **Working code** | Compile hota hai, `Main` har must-have chalata hai | Compile error, "ye part likha hai par run nahi kiya" |
| **Modelling** | Entities, value objects, enums sahi; domain wale naam | Sab `Map<String, Object>`, status `String` mein |
| **Separation of concerns** | model / repository / service / driver alag; service print nahi karta | Business logic `Main` mein, repository mein rules |
| **Extensibility** | Jo badlega wo interface ke peeche; naya type = nayi class | Har type pe `switch`, ya ulta: har class ka interface |
| **Readability / naming** | `bookSeats()`, `NamespaceFullException`, chhote methods | `process()`, `data2`, 150 line ka method |
| **Error handling** | Specific exceptions, context wale messages, fail fast | `return null`, `catch (Exception e) {}` |
| **Edge cases** | Duplicate, not found, limit full, zero/negative input, boundary time | Sirf happy path |
| **Concurrency awareness** | Race points pehchaante ho, minimal correct fix | "Single user hai" bolke ignore, ya har method `static synchronized` |
| **Tests / demo** | Scenario-wise demo, kuch tests ya checks | Koi demo nahi; interviewer khud dhoondhe kya chalta hai |

Exact weights har jagah alag hote hain, par practical priority ye rakho: **working code > modelling + separation > edge cases + error handling > extensibility > concurrency > tests**. Kyun? Kyunki bina chale code ki baaki khoobiyan verify hi nahi ho sakti. Do must-haves poore chalte hue, teen aadhe-adhoore se behtar hain.

::: interview
Review mein interviewer aksar ek naya requirement deta hai ("ab har namespace ka alag eviction rule ho") aur dekhta hai ki tum kitni files chhoote ho. Jawab "ek nayi class + ek constructor argument" ho, toh design pass. Jawab "service ke chaar methods mein `if` jodunga" ho, toh wahi design ka verdict hai.
:::

## Time-boxed process: 90 minute ka plan

90 minute ke round ke liye ek realistic budget. 60 minute ho toh design steps (1–4) ko ~10 minute mein samet do; 120 ho toh extra time good-to-haves aur tests ko do.

| # | Step | Minute | Output |
|---|---|---|---|
| 1 | Requirements + scope, assumptions likho | 0–8 | Must-have / good-to-have list, assumptions comment |
| 2 | Entities aur value objects | 8–12 | Class list: entity, value object, enum |
| 3 | Relationships + quick class diagram | 12–16 | 6–10 boxes, arrows |
| 4 | Service APIs / interfaces | 16–20 | Public method signatures |
| 5 | Models | 20–30 | Validated constructors, domain methods |
| 6 | In-memory repositories | 30–35 | Map-based, `Optional` returns |
| 7 | Services with business rules | 35–55 | Use cases end-to-end |
| 8 | Extensibility points | 55–62 | 1–2 interfaces jahan badlav expected hai |
| 9 | Custom exceptions + validation | 62–67 | Exception classes, boundary checks |
| 10 | `Main`/driver demo | 67–77 | Happy path + edge cases, readable output |
| 11 | (time ho toh) thread safety, tests | 77–85 | Race points pe lock/CHM, 3–4 tests |
| | Buffer + checklist | 85–90 | Rebuild, ek aur run, cleanup |

Steps 5–10 waterfall nahi hain. Asli tareeka **vertical slice** hai: ek use case lo (jaise "put + get"), uska model, repository, service method aur `main` ki ek line likho, run karo. Phir agla use case. Minute ~40 tak kam se kam ek use case end-to-end chal jaana chahiye. Exceptions bhi jab pehla validation likho tabhi bana lo; step 9 bas gaps bharne ka pass hai.

::: tip
Har 10–15 minute pe compile aur run karo. Paanch jagah ke compile errors ek saath jama hue toh aakhri 10 minute unhi mein jaayenge.
:::

### 1. Requirements aur scope (0–8 min)

Problem padh ke turant code mat kholo. Ye sawaal poocho:

- **Interface kya hai?** Method calls ya text commands? Output ka format fixed hai?
- **Edge behaviour**: duplicate pe kya? Not found pe? Limit full ho toh reject, wait ya evict?
- **Scale aur environment**: single process, in-memory theek? Concurrent callers expected hain?
- **Priority**: good-to-haves mein se interviewer ko sabse zyada kya chahiye?

Jo jawab mile aur jo tumne khud assume kiya, dono **likh do**: `Main` ke upar comment mein ya ek `README` mein.

```text
ASSUMPTIONS (agreed with the interviewer)
1. Single JVM, everything in memory; data is lost on restart.
2. Values are strings; TTL resolution is 1 ms.
3. Overwriting a key resets its TTL and does not use extra quota.
4. A key is expired from the exact millisecond it reaches expiresAt.
OUT OF SCOPE: persistence, eviction when full (we reject), auth.
```

Ye 2 minute ka kaam review mein bahut bachata hai. Interviewer "full hone pe evict kyun nahi kiya?" pooche, toh tum point 4 dikha ke bolte ho "humne reject pe agree kiya tha; evict karna ho toh ye extension point hai". Bina likhe, wahi baat bahana lagti hai.

### 2. Entities aur value objects (8–12 min)

Noun/verb exercise [lld-01](#/topic/lld-01) mein ho chuki hai. Yahan teen baatein add karo:

- **Teen buckets**: entity (identity + badalti state: `Booking`, `Namespace`), value object (record: `Money`, `Entry`, `DateRange`), enum (closed set: `VehicleType`, `BookingStatus`).
- **IDs**: `AtomicLong` counter se `"BK-" + seq.incrementAndGet()`, ya `UUID`. `count++` wala static int concurrency mein duplicate IDs deta hai.
- **Status lifecycle**: `HELD → CONFIRMED → CANCELLED` jaise transitions entity ke methods mein, ek galat transition pe exception. Bahut states aur har state mein alag behaviour ho toh State pattern ([lld-09](#/topic/lld-09)).

### 3. Relationships + quick class diagram (12–16 min)

Paper pe ya ek comment mein 6–10 boxes: kaun kisko own karta hai (composition), kaun kisko sirf jaanta hai (association), kaunse interfaces hain. Notation aur diagram banane ka tareeka [lld-03](#/topic/lld-03) mein hai. Ye diagram interviewer ko dikhao aur ek line mein flow bolo. 4 minute mein galat direction pakdi jaaye toh 40 minute bachte hain.

### 4. Service APIs (16–20 min)

Code se pehle public methods ke signatures likho, jo driver (ya command parser) call karega:

- Naam use case ke hisaab se: `bookSeats(showId, seatIds, userId)`, `put(ns, key, value, ttl)`.
- **Service print nahi karta**, result ya domain object return karta hai. Printing driver ka kaam hai. Isse service testable rehti hai aur kal command-line ki jagah REST aaye toh service untouched.
- "Not found" query ke liye `Optional`, command fail ho toh exception.

### 5–7. Models, repositories, services (20–55 min)

**Models**: validated constructors, setters ki jagah business methods, invariants object ke andar. Ye sab [lld-01](#/topic/lld-01) ka "rich domain object" hai.

**Repositories**: sirf storage, koi business rule nahi. `Map<Id, Entity>`, `find` pe `Optional`. `ConcurrentHashMap` shuru se lo, uska koi kharcha nahi. Generic `BaseRepository<T, ID>` framework mat banao; teen chhote concrete repositories zyada saaf hain. Interface tab banao jab storage badalne ka sawaal realistic ho ("isko Redis/DB pe le jao" interviewers ka favourite extension hai).

**Services**: orchestration. Input validate karo, repository se entities lao, entity ke domain method ko kaam do, aur zaroorat ho toh notifier/strategy call karo. Dependencies constructor se aati hain, aur wiring `Main` mein haath se hoti hai: `new KvService(repo, clock)`. Spring nahi, `static` singletons nahi.

### 8. Extensibility points (55–62 min)

Poocho "is problem mein kya badlega?" aur sirf wahi interface ke peeche rakho:

- **Strategy** ([lld-09](#/topic/lld-09)): pricing, slot allocation, split type, eviction rule, matching algorithm.
- **Factory** ([lld-05](#/topic/lld-05)): command input ke `"CAR"` se sahi object banana, ek jagah.
- **Observer** ([lld-09](#/topic/lld-09)): booking confirm hone pe notification, expiry pe listener.
- **State, Command, Chain of Responsibility** ([lld-09](#/topic/lld-09), [lld-10](#/topic/lld-10)): jab problem khud states, undo, ya handlers ki chain maange.

Baaki patterns ([lld-05](#/topic/lld-05) se [lld-11](#/topic/lld-11)) apni jagah, par 90 minute mein 1–2 well-placed interfaces kaafi hain. Pattern ka naam lene se pehle requirement mein uski wajah dikhni chahiye.

### 9. Custom exceptions aur validation (62–67 min)

- Ek base `KvException extends RuntimeException`, uske neeche specific: `NamespaceNotFoundException`, `NamespaceFullException`. Domain errors ke liye custom, programming/input errors ke liye standard `IllegalArgumentException`/`IllegalStateException`.
- Unchecked rakho. Checked exceptions har layer pe `throws` failati hain, aur modern Java/Spring code bhi zyada tar unchecked hi use karta hai.
- Message mein context: `"namespace session is full (2 live keys)"`, sirf `"error"` nahi.
- Validation boundary pe (service ka public method, constructor), taaki andar ka code saaf input maan sake.

### 10. `Main`/driver demo (67–77 min)

Demo tumhara presentation hai. Isme ho:

- Scenario-wise headers (`-- TTL`, `-- edge cases`), har must-have ka ek happy path.
- Har important edge case jo exception deta hai, ek chhote `attempt(...)` helper ke andar, taaki ek failure pe demo ruke nahi.
- Deterministic output. Time pe depend karta logic ho toh clock inject karo (worked example dekho), `Thread.sleep` se demo mat chalao.
- Problem ne stdin commands maange hon toh parser alag class mein rakho (`CommandRunner`), jo line ko service call mein badle. Parsing aur business logic mix mat karo.

### 11. Thread safety aur tests (time ho toh)

Pehle race points pehchaano (agla-agla section), minimal fix lagao, aur ek comment likho ki kaunsa lock kya guard karta hai. Tests ke liye JUnit 5 available ho toh 3–4 focused tests (TTL boundary, quota, duplicate); na ho toh `main` mein chhota `check(condition, message)` helper bhi chalega.

## Recommended package layout

```text
src/main/java/com/example/kvstore/
├── Main.java                       # wiring + demo scenarios, nothing else
├── model/        Entry.java, Namespace.java, NamespaceStats.java
├── repository/   NamespaceRepository.java, InMemoryNamespaceRepository.java
├── service/      KvService.java
├── strategy/     TimeSource.java, SystemTime.java   (later: EvictionPolicy...)
└── exception/    KvException.java, NamespaceNotFoundException.java, NamespaceFullException.java
```

- `model` kisi doosre package pe depend nahi karta (sirf `exception` pe). `service` model aur repository dono jaanta hai. `Main` sabko jodta hai. Dependency ek direction mein, cycle nahi.
- Bade problems mein `strategy` ki jagah feature-wise naam bhi theek hai (`pricing/`, `allocation/`). Matlab ye ki interviewer folder dekh ke samajh jaaye extension kahan hoga.
- IntelliJ mein ek plain Java (ya Maven) project, ek class ek file. Is chapter mein worked example ek hi file mein nested classes ke saath hai taaki `java KvStoreApp.java` se seedha chal jaaye; round mein upar wala layout use karo.

## Good-to-haves aur "main isko aise extend karta"

Good-to-haves tab shuru karo jab **saare must-haves demo mein chal rahe hon**. Order: jo interviewer ne priority bataya, phir jo existing extension point mein ek class jodne jitna sasta ho.

Time khatam ho raha ho toh naya feature aadha mat chhodo. Compile hota hua code + ek saaf plan, aadhe likhe feature se behtar hai. Bolne ka template:

> "Eviction good-to-have tha, wo maine nahi kiya. Main aise karta: `EvictionPolicy` interface, jo full namespace mein victim key chunti hai. Abhi ka behaviour `RejectWhenFull` hai. `Namespace.put` mein exception ki jagah policy ko call karunga, bas ek call site. LRU chahiye toh entries ko access-order `LinkedHashMap` mein rakhna padega. Test: quota 2, teen puts, pehli key gayab."

Teen cheezein bolo: **kaunsa interface**, **kaunsi existing class kahan badlegi**, **kaise test karoge**. Agar 5 minute hain toh interface aur ek implementation likh bhi do:

```java
import java.util.*;

public class EvictionSketch {
    record Entry(String value, long expiresAt) {}

    // Extension point for the good-to-have "evict instead of rejecting when full"
    interface EvictionPolicy {
        Optional<String> pickVictim(Map<String, Entry> liveEntries);   // empty = reject the put
    }

    static final class RejectWhenFull implements EvictionPolicy {      // today's behaviour
        @Override public Optional<String> pickVictim(Map<String, Entry> live) { return Optional.empty(); }
    }

    static final class EvictSoonestExpiring implements EvictionPolicy {
        @Override public Optional<String> pickVictim(Map<String, Entry> live) {
            return live.entrySet().stream()
                    .min(Map.Entry.comparingByValue(Comparator.comparingLong(Entry::expiresAt)))
                    .map(Map.Entry::getKey);
        }
    }

    public static void main(String[] args) {
        Map<String, Entry> live = Map.of("a", new Entry("1", 500), "b", new Entry("2", 100));
        System.out.println(new RejectWhenFull().pickVictim(live));         // Optional.empty
        System.out.println(new EvictSoonestExpiring().pickVictim(live));   // Optional[b]
    }
}
```

## Concurrency in machine coding

Bahut problems "multiple users" bolte hain, aur review mein ye sawaal almost pakka aata hai: "do log ek saath kare toh?" Tumhe poora concurrency textbook nahi chahiye, bas **race points pehchaanna aur minimal sahi fix** ([Multithreading track](#/track/mt) mein depth).

Race kahan aati hai:

- **Ek hi resource ki booking**: same seat, same slot, same room, last item in stock.
- **Balance/limit check**: wallet debit, quota, "max 3 books".
- **Counters aur IDs**: `count++`, stats, `nextId++`.
- **Read → compute → write** kisi shared `Map` pe.

Sabki jad ek hi hai: **check-then-act**. "Free hai?" dekha, phir "book kar do". Do threads dono "free" dekh lete hain aur dono book kar dete hain. `ConcurrentHashMap` lene se ye theek nahi hota: map ke individual calls thread-safe hain, tumhara do-step sequence nahi.

```java
import java.util.*;
import java.util.concurrent.*;

public class SeatRace {
    interface Booking { boolean book(String user) throws Exception; }

    static final Map<String, String> seats = new ConcurrentHashMap<>();
    static final ConcurrentHashMap<String, String> safeSeats = new ConcurrentHashMap<>();

    // Check-then-act: two separate steps, even on a ConcurrentHashMap
    static boolean bookUnsafe(String seat, String user) throws InterruptedException {
        if (seats.containsKey(seat)) return false;           // check
        Thread.sleep(1);                                       // demo only: widens the gap between the steps
        seats.put(seat, user);                                 // act: someone may have booked in between
        return true;
    }

    // One atomic step: only one caller can see "absent"
    static boolean bookSafe(String seat, String user) {
        return safeSeats.putIfAbsent(seat, user) == null;
    }

    static int countWinners(Booking booking) throws Exception {
        try (ExecutorService pool = Executors.newFixedThreadPool(8)) {
            CountDownLatch start = new CountDownLatch(1);
            List<Future<Boolean>> results = new ArrayList<>();
            for (int i = 1; i <= 8; i++) {
                String user = "user" + i;
                results.add(pool.submit(() -> {
                    start.await();                             // all 8 threads go together
                    return booking.book(user);
                }));
            }
            start.countDown();
            int winners = 0;
            for (Future<Boolean> f : results) if (f.get()) winners++;
            return winners;
        }
    }

    public static void main(String[] args) throws Exception {
        System.out.println("unsafe: " + countWinners(u -> bookUnsafe("A1", u)) + " users were told they got A1");
        System.out.println("safe:   " + countWinners(u -> bookSafe("A1", u)) + " user was told they got A1");
        System.out.println("A1 finally belongs to " + seats.get("A1") + " / " + safeSeats.get("A1"));
    }
}
```

Sample output (threads ki timing pe depend karta hai, har run alag ho sakta hai):

```text
unsafe: 8 users were told they got A1
safe:   1 user was told they got A1
A1 finally belongs to user4 / user8
```

`sleep(1)` ne window bada kiya, toh mere 13 runs mein unsafe version ne har baar 8 "winners" diye. Bina sleep ke bhi race gayab nahi hoti: mere 8 runs mein se 5 mein 2–3 users ko seat mili. Real system mein wo gap DB call, logging ya GC pause hota hai. Aur dhyan do: unsafe mein seat aakhir mein kisi **ek** ke naam hai, par confirmation 8 logon ko gaya.

Minimal correct fix ki seedhi:

| Situation | Fix |
|---|---|
| Ek key pe check-then-act | `putIfAbsent`, `computeIfAbsent`, `compute`, `merge` (CHM mein per-key atomic) |
| Counter, ID | `AtomicLong.incrementAndGet()`, high contention stats ke liye `LongAdder` |
| Ek aggregate ke andar multi-step rule (ek show ki kai seats, ek account) | Us object pe lock: `synchronized` methods ya `ReentrantLock` field ([mt-02](#/topic/mt-02), [mt-04](#/topic/mt-04)) |
| Do aggregates ek saath (wallet A se B transfer) | Dono lock, hamesha fixed order mein (jaise id se sort karke), warna deadlock ([mt-11](#/topic/mt-11)) |

Ek show ki kai seats all-or-nothing book karni hon, toh `putIfAbsent` kaafi nahi (do seats mili, teesri nahi, ab rollback?). Lock per show lo aur andar "pehle saari check, phir saari book":

```java
import java.util.*;

public class ShowSeats {
    static final class Show {
        private final Set<String> seats;
        private final Map<String, String> holder = new HashMap<>();    // seat -> user, guarded by "this"

        Show(Set<String> seats) { this.seats = Set.copyOf(seats); }

        // All-or-nothing: check every seat, then book every seat, under one lock per show
        synchronized void book(List<String> wanted, String user) {
            for (String s : wanted) {
                if (!seats.contains(s)) throw new IllegalArgumentException("no seat " + s);
                if (holder.containsKey(s)) throw new IllegalStateException(s + " already booked by " + holder.get(s));
            }
            for (String s : wanted) holder.put(s, user);
        }

        synchronized Map<String, String> bookings() { return Map.copyOf(holder); }
    }

    public static void main(String[] args) {
        Show show = new Show(Set.of("A1", "A2", "A3"));
        show.book(List.of("A1", "A2"), "asha");
        try {
            show.book(List.of("A2", "A3"), "ravi");
        } catch (IllegalStateException e) {
            System.out.println(e.getMessage());                         // A2 already booked by asha
        }
        System.out.println(new TreeMap<>(show.bookings()));            // {A1=asha, A2=asha}: A3 untouched
    }
}
```

Lock per show ka matlab: alag shows ki bookings ek doosre ka wait nahi karti. Teen galtiyaan jo interviewer pakadta hai:

- **Global lock**: `static synchronized` har service method pe. Correct hai, par poora system ek line mein khada ho jaata hai. Lock ka scope utna hi rakho jitna invariant ka.
- **Lock ke andar slow kaam**: payment gateway ya notification call lock pakad ke. State badlo, lock chhodo, phir notify karo.
- **Galat object pe lock**: har request pe naya service object aur uska `synchronized` method (Trap 2 dekho). Lock aur jo data wo guard karta hai, dono shared hone chahiye.

::: interview
"Ye app teen instances pe chale toh?" Seedha bolo: "Mere JVM locks ek process ke andar kaam karte hain. Multiple instances pe source of truth DB hoga: seat row pe unique constraint, ya `version` column se optimistic locking, ya conditional update `UPDATE ... WHERE status = 'FREE'`. Ye HLD ka sawaal hai." Is boundary ko pehchaanna hi signal hai ([HLD track](#/track/hld)).
:::

## Worked example: in-memory key-value store with TTL

Ab poora round ek chhote problem pe. Ye course ke 20 problems mein nahi hai, taaki tum process dekho, answer yaad na karo.

### Problem statement (jaise interviewer deta hai)

> In-memory key-value store banao.
>
> **Must-haves**: (1) namespaces: har namespace ka naam unique, aur max live keys ki limit; alag namespaces ki keys independent. (2) `put` (with ya without TTL), `get`, `delete`. (3) TTL ke baad key gayab maani jaaye: `get`, limit aur stats sabke liye. (4) Har namespace ke stats: live keys, hits, misses, expired count.
>
> **Good-to-haves**: full namespace pe eviction, background cleanup, expiry listeners, thread safety.

Clarification ke baad assumptions wahi jo step 1 ke box mein likhe. Thread safety humne must-have jaisa treat kiya, kyunki key-value store pe concurrent clients aana obvious hai aur per-namespace lock sasta hai.

### Classes

| Class | Bucket | Zimmedari |
|---|---|---|
| `Entry` | Value object (record) | Value + `expiresAt`; "expired hai?" khud bataye |
| `NamespaceStats` | Value object (record) | Stats ka immutable snapshot |
| `Namespace` | Entity | Apni keys, quota, counters; lazy expiry; per-namespace lock |
| `NamespaceRepository` / `InMemoryNamespaceRepository` | Repository | Naam se namespace store/find; duplicate naam reject |
| `TimeSource` / `ManualTime` | Strategy | "Abhi kitna baja" bahar se inject; demo/test mein manual |
| `KvService` | Service | Input validate, namespace dhoondhna, clock padhna, kaam `Namespace` ko dena |
| `KvException` + 3 subclasses | Exception | Domain errors, context wale messages |

```mermaid
classDiagram
    class TimeSource
    <<interface>> TimeSource
    class NamespaceRepository
    <<interface>> NamespaceRepository
    KvService --> NamespaceRepository
    KvService --> TimeSource
    NamespaceRepository <|.. InMemoryNamespaceRepository
    TimeSource <|.. ManualTime
    InMemoryNamespaceRepository o-- Namespace
    Namespace "1" *-- "0..*" Entry
    Namespace ..> NamespaceStats : creates
```

Do design decisions pe dhyan do. **Pehla: time inject kiya.** `System.currentTimeMillis()` seedha andar likhte toh TTL test karne ke liye `Thread.sleep` karna padta: slow, flaky, aur demo 30 minute ka. `TimeSource` ke saath demo ek line mein 31 minute aage jaata hai. Production mein `TimeSource system = System::currentTimeMillis;` (ya `java.time.Clock`). **Doosra: rules `Namespace` mein hain, service mein nahi.** Quota, expiry aur counters ka data `Namespace` ke paas hai, toh rule bhi wahin (Information Expert, [lld-01](#/topic/lld-01)). Service patli hai: validate, lookup, delegate.

### Code

```java
import java.time.Duration;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;

public class KvStoreApp {
    // ========== exception ==========
    static class KvException extends RuntimeException {                // base for domain errors
        KvException(String message) { super(message); }
    }

    static final class NamespaceNotFoundException extends KvException {
        NamespaceNotFoundException(String ns) { super("no such namespace: " + ns); }
    }

    static final class DuplicateNamespaceException extends KvException {
        DuplicateNamespaceException(String ns) { super("namespace already exists: " + ns); }
    }

    static final class NamespaceFullException extends KvException {
        NamespaceFullException(String ns, int max) { super("namespace " + ns + " is full (" + max + " live keys)"); }
    }

    // ========== strategy: where "now" comes from ==========
    interface TimeSource { long nowMillis(); }                         // prod: System::currentTimeMillis

    static final class ManualTime implements TimeSource {              // demo/tests: time moves only on demand
        private long now;
        @Override public synchronized long nowMillis() { return now; }
        synchronized void advance(Duration d) { now += d.toMillis(); }
    }

    // ========== model ==========
    record Entry(String value, long expiresAt) {                       // value object
        static final long NEVER = Long.MAX_VALUE;
        boolean isExpiredAt(long now) { return now >= expiresAt; }
    }

    record NamespaceStats(String name, int liveKeys, long hits, long misses, long expired) {}

    static final class Namespace {                                     // entity: owns keys, quota, counters
        private final String name;
        private final int maxKeys;
        private final Map<String, Entry> entries = new HashMap<>();
        private long hits, misses, expired;

        Namespace(String name, int maxKeys) {
            if (name == null || name.isBlank()) throw new IllegalArgumentException("namespace name is required");
            if (maxKeys < 1) throw new IllegalArgumentException("maxKeys must be >= 1, got " + maxKeys);
            this.name = name;
            this.maxKeys = maxKeys;
        }

        // One lock per namespace: clients of different namespaces never wait for each other.
        synchronized void put(String key, Entry entry, long now) {
            boolean newKey = liveEntry(key, now) == null;
            if (newKey && entries.size() >= maxKeys) {
                purgeExpired(now);                                     // expired keys must not eat the quota
                if (entries.size() >= maxKeys) throw new NamespaceFullException(name, maxKeys);
            }
            entries.put(key, entry);
        }

        synchronized Optional<String> get(String key, long now) {
            Entry e = liveEntry(key, now);
            if (e == null) {
                misses++;
                return Optional.empty();
            }
            hits++;
            return Optional.of(e.value());
        }

        synchronized boolean delete(String key, long now) {
            return liveEntry(key, now) != null && entries.remove(key) != null;
        }

        synchronized int purgeExpired(long now) {
            int before = entries.size();
            entries.values().removeIf(e -> e.isExpiredAt(now));       // safe removal while iterating
            int removed = before - entries.size();
            expired += removed;
            return removed;
        }

        synchronized NamespaceStats stats(long now) {
            purgeExpired(now);
            return new NamespaceStats(name, entries.size(), hits, misses, expired);
        }

        private Entry liveEntry(String key, long now) {                // lazy expiry: removed when touched
            Entry e = entries.get(key);
            if (e != null && e.isExpiredAt(now)) {
                entries.remove(key);
                expired++;
                return null;
            }
            return e;
        }

        String name() { return name; }
    }

    // ========== repository ==========
    interface NamespaceRepository {
        void add(Namespace ns);                                        // fails if the name is taken
        Optional<Namespace> find(String name);
        List<Namespace> findAll();
    }

    static final class InMemoryNamespaceRepository implements NamespaceRepository {
        private final Map<String, Namespace> byName = new ConcurrentHashMap<>();

        @Override public void add(Namespace ns) {
            if (byName.putIfAbsent(ns.name(), ns) != null) throw new DuplicateNamespaceException(ns.name());
        }

        @Override public Optional<Namespace> find(String name) { return Optional.ofNullable(byName.get(name)); }

        @Override public List<Namespace> findAll() { return List.copyOf(byName.values()); }
    }

    // ========== service: validate, look up, read the clock; rules stay in Namespace ==========
    static final class KvService {
        private final NamespaceRepository repo;
        private final TimeSource time;

        KvService(NamespaceRepository repo, TimeSource time) {
            this.repo = Objects.requireNonNull(repo);
            this.time = Objects.requireNonNull(time);
        }

        void createNamespace(String name, int maxKeys) { repo.add(new Namespace(name, maxKeys)); }

        void put(String ns, String key, String value) { putEntry(ns, key, value, Entry.NEVER); }

        void put(String ns, String key, String value, Duration ttl) {
            if (ttl == null || ttl.isNegative() || ttl.isZero()) throw new IllegalArgumentException("ttl must be positive");
            putEntry(ns, key, value, Math.addExact(time.nowMillis(), ttl.toMillis()));
        }

        Optional<String> get(String ns, String key) { return namespace(ns).get(requireKey(key), time.nowMillis()); }

        boolean delete(String ns, String key) { return namespace(ns).delete(requireKey(key), time.nowMillis()); }

        NamespaceStats stats(String ns) { return namespace(ns).stats(time.nowMillis()); }

        int purgeExpired() {                                           // a background sweeper can call this
            long now = time.nowMillis();
            return repo.findAll().stream().mapToInt(n -> n.purgeExpired(now)).sum();
        }

        private void putEntry(String ns, String key, String value, long expiresAt) {
            Objects.requireNonNull(value, "value");
            namespace(ns).put(requireKey(key), new Entry(value, expiresAt), time.nowMillis());
        }

        private Namespace namespace(String name) {
            return repo.find(name).orElseThrow(() -> new NamespaceNotFoundException(name));
        }

        private static String requireKey(String key) {
            if (key == null || key.isBlank()) throw new IllegalArgumentException("key must not be blank");
            return key;
        }
    }

    // ========== driver ==========
    public static void main(String[] args) {
        ManualTime clock = new ManualTime();
        KvService kv = new KvService(new InMemoryNamespaceRepository(), clock);
        kv.createNamespace("session", 2);
        kv.createNamespace("config", 10);

        System.out.println("-- happy path, namespaces are isolated");
        kv.put("session", "u1", "token-abc", Duration.ofMinutes(30));
        kv.put("config", "u1", "dark-mode");
        System.out.println("session/u1 = " + kv.get("session", "u1").orElse("<none>"));
        System.out.println("config/u1  = " + kv.get("config", "u1").orElse("<none>"));

        System.out.println("-- TTL");
        clock.advance(Duration.ofMinutes(31));
        System.out.println("session/u1 = " + kv.get("session", "u1").orElse("<none>"));
        System.out.println("config/u1  = " + kv.get("config", "u1").orElse("<none>"));

        System.out.println("-- quota: overwrite is fine, a third live key is not");
        kv.put("session", "u2", "t2", Duration.ofMinutes(5));
        kv.put("session", "u3", "t3", Duration.ofMinutes(5));
        kv.put("session", "u2", "t2-new", Duration.ofMinutes(5));
        attempt(() -> kv.put("session", "u4", "t4", Duration.ofMinutes(5)));

        System.out.println("-- edge cases");
        attempt(() -> kv.get("payments", "x"));
        attempt(() -> kv.createNamespace("config", 5));
        attempt(() -> kv.put("session", " ", "v"));
        attempt(() -> kv.put("session", "u5", "v", Duration.ZERO));
        System.out.println("delete config/u1: " + kv.delete("config", "u1") + ", again: " + kv.delete("config", "u1"));

        System.out.println("-- sweeper + stats");
        clock.advance(Duration.ofMinutes(5));
        System.out.println("purged " + kv.purgeExpired());
        System.out.println(kv.stats("session"));
        System.out.println(kv.stats("config"));
    }

    private static void attempt(Runnable action) {                     // the demo continues after expected errors
        try {
            action.run();
            System.out.println("ok");
        } catch (KvException | IllegalArgumentException e) {
            System.out.println("rejected: " + e.getMessage());
        }
    }
}
```

### Demo output

```text
-- happy path, namespaces are isolated
session/u1 = token-abc
config/u1  = dark-mode
-- TTL
session/u1 = <none>
config/u1  = dark-mode
-- quota: overwrite is fine, a third live key is not
rejected: namespace session is full (2 live keys)
-- edge cases
rejected: no such namespace: payments
rejected: namespace already exists: config
rejected: key must not be blank
rejected: ttl must be positive
delete config/u1: true, again: false
-- sweeper + stats
purged 2
NamespaceStats[name=session, liveKeys=0, hits=1, misses=1, expired=3]
NamespaceStats[name=config, liveKeys=0, hits=2, misses=0, expired=0]
```

Stats check karo: `session` mein `u1` ek baar mila (hit), expiry ke baad ek baar nahi mila (miss, aur lazy expiry se `expired=1`), phir sweeper ne `u2`, `u3` hataye (`expired=3`). Interviewer ko ye output padh ke hi har must-have dikh jaata hai, code kholne se pehle.

Design ke chhote faisle jo review mein poochhe jaate hain:

- **Lazy + periodic expiry.** `get`/`put` pe expired key turant hatti hai (lazy), aur `purgeExpired()` baaki ko saaf karta hai jinhe koi chhoota hi nahi, warna wo memory khaati rahengi. Redis bhi expiry ke liye passive (access pe) aur active (periodic sampling) dono karta hai.
- **Quota check se pehle purge.** Bina iske, expired keys se bhara namespace naye `put` ko galat reject karta.
- **`removeIf` iteration ke beech.** `for (k : map.keySet()) map.remove(k)` `ConcurrentModificationException` deta hai (Trap 3).
- **Lock granularity.** Har `Namespace` ka apna monitor. `session` pe heavy traffic `config` ko slow nahi karta. Repository `ConcurrentHashMap` hai aur duplicate naam `putIfAbsent` se atomically reject hota hai.

Time bacha ho toh ek-do tests. JUnit 5 ho toh (JUnit classpath pe chahiye, isliye ye block yahan compile check nahi hota):

```java nocheck
import static org.junit.jupiter.api.Assertions.*;

import java.time.Duration;
import java.util.Optional;
import org.junit.jupiter.api.Test;

class KvServiceTest {
    private final ManualTime clock = new ManualTime();
    private final KvService kv = new KvService(new InMemoryNamespaceRepository(), clock);

    @Test
    void keyDisappearsExactlyAtItsTtl() {
        kv.createNamespace("s", 10);
        kv.put("s", "k", "v", Duration.ofSeconds(10));
        clock.advance(Duration.ofMillis(9_999));
        assertEquals(Optional.of("v"), kv.get("s", "k"));
        clock.advance(Duration.ofMillis(1));
        assertTrue(kv.get("s", "k").isEmpty());
    }
}
```

### Review mein likely extensions

| Interviewer bole | Tumhara jawab |
|---|---|
| "Background cleanup chahiye" | `ScheduledExecutorService` (daemon thread) har second `kv.purgeExpired()` call kare; service ka code same |
| "Full hone pe evict karo" | `EvictionPolicy` strategy (upar ka sketch), `Namespace` ke constructor mein inject |
| "Expiry pe callback" | Observer: `ExpiryListener`; listener ko **lock ke bahar** call karo, warna slow listener namespace ko rok dega |
| "Values generic ho" | `Entry<V>`, `Namespace<V>`; per-namespace type safety chahiye toh typed handle (`kv.namespace("s", Integer.class)`) |
| "Ek namespace pe bahut contention" | Per-namespace lock hata ke `ConcurrentHashMap<String, Entry>` + `compute`, counters `LongAdder`; par quota check atomic rakhna mushkil, trade-off bolo |
| "Restart pe data na jaaye" | Repository ke peeche snapshot/append-only log; `KvService` untouched |

## Aakhri 10 minute ka checklist

1. **Naya feature shuru mat karo.** Ab sirf polish.
2. **Rebuild + run from clean**: compile warnings/errors zero, demo shuru se end tak chalta hai.
3. **Demo coverage**: har must-have ka ek line, aur 3–4 edge cases (not found, duplicate, limit, invalid input).
4. **Cleanup**: commented-out code, unused imports, debug `println` service se hatao. `// TODO` sirf wahi jo tum "next steps" mein bologe.
5. **Naming pass**: `temp`, `data`, `obj`, `Manager2` jaise naam rename (IntelliJ: Shift+F6).
6. **Assumptions comment update**: jo beech mein badla, wo likha ho.
7. **Teen-line plan ready**: kya nahi kiya, kaise extend karoge, kahan lock hai aur kyun.
8. Submission ho toh code push/zip karo, aur README mein ek line "how to run".

## Common mistakes

1. **Bina scope ke code shuru.** 20 minute baad pata chalta hai "full pe reject nahi, wait karna tha". Fix: 5–8 minute clarification, assumptions likhe hue.
2. **God class.** `KvStoreManager` jisme storage, expiry, stats, parsing, printing sab. Fix: model/repository/service/driver; rule us class mein jiske paas data hai.
3. **Everything static.** `static Map` aur `static` methods: ek hi global state, do instances same data share karte hain (Trap 7), tests ek doosre ko gande karte hain, dependency inject nahi ho sakti. Fix: instances, constructor injection, wiring `Main` mein.
4. **Demo nahi, ya end mein.** Fix: minute 40 tak ek vertical slice chalta hua, har naye use case ke saath demo line.
5. **Edge cases ignore.** Sirf happy path chalta hai. Fix: har public method ke liye socho: null/blank, duplicate, not found, limit, boundary time.
6. **Patterns jo kisi ne maange nahi.** `AbstractFactoryProvider`, har class ka interface, generic repository framework. Fix: "kya badlega?" ka jawab do, 1–2 extension points, baaki concrete.
7. **Service mein `System.out`.** Testable nahi, aur driver badla toh service bhi badlegi. Fix: return values, printing driver mein.
8. **Errors nigal jaana.** `catch (Exception e) {}` ya `return null`, aur demo "success" dikhata hai jabki kaam hua hi nahi. Fix: specific exception, context wala message.
9. **Time hardcode.** `LocalDateTime.now()` business logic mein bikhra hua, TTL/fine/expiry test nahi ho sakte. Fix: `TimeSource`/`Clock` inject karo.

## Interview traps: "kya galat hai / kya print hoga?"

Pehle khud socho, phir answer padho. Concurrent outputs mere runs ke samples hain, guarantee nahi.

### Trap 1: `ConcurrentHashMap` pe hit counter

```java
import java.util.*;
import java.util.concurrent.*;

public class McTrap1 {
    static final Map<String, Integer> hits = new ConcurrentHashMap<>();

    static void recordHit(String ns) {
        hits.put(ns, hits.getOrDefault(ns, 0) + 1);
    }

    public static void main(String[] args) throws Exception {
        try (ExecutorService pool = Executors.newFixedThreadPool(4)) {
            for (int t = 0; t < 4; t++) {
                pool.submit(() -> { for (int i = 0; i < 10_000; i++) recordHit("session"); });
            }
        }                                                       // close() waits for all tasks
        System.out.println(hits.get("session"));
    }
}
```

**Answer: 40000 se kam.** Mere 15 runs mein 11581 se 23403 ke beech, har run alag. `getOrDefault` aur `put` alag-alag atomic hain, par read-modify-write ka pura sequence nahi; do threads same purani value padh ke same nayi value likhte hain, ek update kho jaata hai. Fix: `hits.merge(ns, 1, Integer::sum)` (CHM mein per-key atomic; mere runs mein har baar 40000), ya `computeIfAbsent(ns, k -> new LongAdder()).increment()`.

### Trap 2: `synchronized` laga toh diya

```java
import java.util.*;

public class McTrap2 {
    static final Map<String, String> bookings = new HashMap<>();

    static final class BookingService {
        synchronized boolean book(String slot, String user) {
            if (bookings.containsKey(slot)) return false;
            bookings.put(slot, user);
            return true;
        }
    }

    static int confirmed = 0;                                   // only updated under McTrap2.class

    public static void main(String[] args) throws Exception {
        Runnable client = () -> {
            for (int i = 0; i < 10_000; i++) {
                boolean ok = new BookingService().book("slot-" + i, Thread.currentThread().getName());
                if (ok) synchronized (McTrap2.class) { confirmed++; }
            }
        };
        Thread asha = new Thread(client, "asha"), ravi = new Thread(client, "ravi");
        asha.start(); ravi.start();
        asha.join(); ravi.join();
        System.out.println("slots: 10000, confirmations sent: " + confirmed);
    }
}
```

**Answer: confirmations 10000 se zyada.** Mere 15 runs mein 10357 se 12091. `synchronized` instance method `this` pe lock leta hai, aur har call pe **naya** `BookingService` hai, toh har thread apne alag object ka lock le raha hai: koi mutual exclusion nahi. Upar se shared `HashMap` khud thread-safe nahi. Fix: ek shared service instance (`Main` mein ek baar banao, jaise Spring ka singleton bean), lock shared data pe, ya seedha `ConcurrentHashMap.putIfAbsent`.

### Trap 3: expired keys saaf karna

```java
import java.util.*;

public class McTrap3 {
    public static void main(String[] args) {
        Map<String, Long> expiresAt = new HashMap<>(Map.of("a", 100L, "b", 200L, "c", 900L));
        long now = 500;
        for (String key : expiresAt.keySet()) {
            if (expiresAt.get(key) <= now) expiresAt.remove(key);
        }
        System.out.println(expiresAt);
    }
}
```

**Answer: `java.util.ConcurrentModificationException`.** Single thread mein bhi. For-each loop andar iterator use karta hai; `map.remove` ne map badla, toh iterator ka agla `next()` fail-fast exception deta hai. Fix: `expiresAt.values().removeIf(t -> t <= now)`, ya iterator ka apna `it.remove()`. (Agar hataya gaya element iteration mein aakhri ho toh exception nahi aata, aur isi wajah se ye bug kabhi kabhi test mein chhup jaata hai.)

### Trap 4: booking key ki class

```java
import java.util.*;

public class McTrap4 {
    static final class SlotId {
        private final String room;
        private final int hour;
        SlotId(String room, int hour) { this.room = room; this.hour = hour; }
    }

    public static void main(String[] args) {
        Map<SlotId, String> bookings = new HashMap<>();
        bookings.put(new SlotId("R1", 10), "asha");
        System.out.println(bookings.containsKey(new SlotId("R1", 10)));
        bookings.put(new SlotId("R1", 10), "ravi");
        System.out.println(bookings.size());
    }
}
```

**Answer: `false` aur `2`.** `equals`/`hashCode` override nahi, toh identity pe chalte hain; same room-hour ke do objects alag keys hain, aur R1 10 baje do baar book ho gaya. Fix: `record SlotId(String room, int hour) {}`, values pe equality free. Map keys ke liye value objects hamesha record ya sahi `equals`/`hashCode` ([java-03](#/topic/java-03)).

### Trap 5: `Integer` user ids

```java
import java.util.*;

public class McTrap5 {
    record Order(Integer id, Integer userId) {}

    public static void main(String[] args) {
        List<Order> orders = List.of(new Order(1, 7), new Order(2, 1001));
        Integer asha = 7, ravi = 1001;
        for (Order o : orders) {
            System.out.println(o.id() + " belongs to asha? " + (o.userId() == asha)
                    + ", to ravi? " + (o.userId() == ravi));
        }
    }
}
```

**Answer:**

```text
1 belongs to asha? true, to ravi? false
2 belongs to asha? false, to ravi? false
```

Order 2 ravi ka hai, phir bhi `false`. `==` `Integer` objects ke references compare karta hai. Autoboxing -128 se 127 tak cached objects deta hai (isliye 7 "chal gaya"), 1001 ke do alag objects bante hain. Demo mein chhote ids se bug nahi dikhta, review mein dikh jaata hai. Fix: `.equals()` / `Objects.equals()`, ya ids ke liye `long`/`String`.

### Trap 6: command se enum

```java
public class McTrap6 {
    enum VehicleType { BIKE, CAR, TRUCK }

    public static void main(String[] args) {
        String command = "park car KA-01-1234";              // a line typed by the interviewer
        String[] parts = command.split(" ");
        VehicleType type = VehicleType.valueOf(parts[1]);
        System.out.println("parking a " + type);
    }
}
```

**Answer: `IllegalArgumentException: No enum constant McTrap6.VehicleType.car`.** `valueOf` exact, case-sensitive naam maangta hai. Interviewer review mein jaan-boojh ke lowercase ya galat type deta hai. Fix: parser mein normalise karo (`parts[1].toUpperCase(Locale.ROOT)`) aur unknown pe apna domain error do ("unknown vehicle type: van"), ya ek `fromCode(String)` factory method jo lookup map use kare.

### Trap 7: do parking lots

```java
import java.util.*;

public class McTrap7 {
    static final class ParkingLot {
        private static final Map<String, Integer> slotOf = new HashMap<>();   // plate -> slot
        private final int capacity;

        ParkingLot(int capacity) { this.capacity = capacity; }

        int park(String plate) {
            if (slotOf.size() >= capacity) throw new IllegalStateException("lot full");
            slotOf.put(plate, slotOf.size() + 1);
            return slotOf.get(plate);
        }
    }

    public static void main(String[] args) {
        ParkingLot mall = new ParkingLot(2);
        ParkingLot airport = new ParkingLot(2);
        mall.park("KA-01");
        mall.park("KA-02");
        System.out.println(airport.park("MH-12"));
    }
}
```

**Answer: `IllegalStateException: lot full`**, jabki airport lot khaali hai. `static` field poori class ka ek hi hai, toh dono lots ek hi map share karte hain. "Everything static" ki yahi keemat: multiple instances, tests aur concurrency teeno toot-te hain. Fix: `private final Map<String, Integer> slotOf = new HashMap<>();` (instance field).

::: card
@q Machine-coding round aur whiteboard LLD round mein kya farak hai?
@a Machine coding mein 60–120 minute mein compile hone wala, runnable code chahiye (in-memory, bina framework/DB), phir review aur extension discussion. Whiteboard LLD mein class diagram, interfaces, kuch key methods aur trade-offs pe baat hoti hai. Base same hai (OOP, SOLID, patterns), par machine coding mein design compiler aur demo se guzarta hai, isliye "working code" sabse bada criterion hai.
:::

::: card
@q Machine-coding round ka evaluation rubric kya hota hai?
@a Working code, modelling (entities/value objects/enums), separation of concerns (model, repository, service, driver), extensibility, readability/naming, error handling, edge cases, concurrency awareness, aur tests/demo. Weights alag hote hain, par practical priority: pehle chalta hua code, phir modelling + separation, phir edge cases, extensibility, concurrency, tests.
:::

::: card
@q 90 minute ke round ka time kaise baantoge?
@a ~8 min requirements + assumptions, ~4 entities, ~4 class diagram, ~4 service APIs (total ~20 design). Phir ~35 min models + repositories + services vertical slices mein, ~7 extensibility, ~5 exceptions, ~10 driver demo, ~8 thread safety/tests agar time ho, aur 5 min buffer. Minute 40 tak ek use case end-to-end chalna chahiye.
:::

::: card
@q Pehle 8 minute mein kya karte ho?
@a Problem clarify: interface (method calls ya commands), edge behaviour (duplicate, not found, full pe reject/wait/evict), single process ya concurrent, aur good-to-haves ki priority. Phir assumptions aur out-of-scope list code ke upar comment mein likhta hoon, taaki review mein har decision ka reference ho.
:::

::: card
@q Must-haves aur good-to-haves ko kaise handle karte ho?
@a Good-to-have tab tak touch nahi jab tak saare must-haves demo mein chal na rahe hon. Phir interviewer ki priority, aur jo existing extension point mein ek class jodne jitna sasta ho. Time khatam ho toh aadha feature nahi chhodta; bolta hoon kaunsa interface, kaunsi class kahan badlegi, aur kaise test karunga.
:::

::: card
@q Machine coding ke liye package layout kya rakhoge?
@a `model` (entities, value objects, enums), `repository` (Map-based storage), `service` (use cases), `strategy` ya feature-wise packages (pricing, allocation), `exception`, aur `Main` jo sirf wiring + demo kare. Dependencies ek direction mein: model kisi pe depend nahi karta, service model + repository jaanti hai, Main sabko jodta hai.
:::

::: card
@q Repository mein kya hota hai, aur interface kab banate ho?
@a Sirf storage: `Map<Id, Entity>`, `find` pe `Optional`, save/add, koi business rule nahi. `ConcurrentHashMap` shuru se. Interface tab jab storage badalne ka sawaal realistic ho (DB/Redis pe le jao), kyunki wo boundary hai. Generic base repository framework 90 minute mein over-engineering hai.
:::

::: card
@q Business rules service mein likhte ho ya model mein?
@a Rule us class mein jiske paas uska data hai (Information Expert). Quota, expiry, state transitions entity ke methods mein, jaise `Namespace.put` quota check karta hai. Service orchestrate karti hai: input validate, repository se entity lao, entity ko kaam do, notifier/strategy call karo. Isse rules bypass nahi hote aur service patli rehti hai.
:::

::: card
@q Custom exceptions kaise design karte ho? Checked ya unchecked?
@a Ek base domain exception (`KvException extends RuntimeException`) aur specific subclasses (`NamespaceNotFoundException`, `NamespaceFullException`), messages mein context. Invalid input ke liye standard `IllegalArgumentException`. Unchecked, kyunki checked exceptions har layer mein `throws` failati hain aur caller zyada tar recover nahi karta. Kabhi `catch (Exception e) {}` ya `return null` nahi.
:::

::: card
@q Achhe driver/Main demo mein kya hona chahiye?
@a Scenario-wise headers, har must-have ka happy path, har important edge case (not found, duplicate, limit, invalid input) ek `attempt` helper mein taaki demo ruke nahi, aur deterministic output. Time-based logic ho toh injected clock se time aage badhao, `Thread.sleep` nahi. Service print nahi karti; printing sirf driver mein.
:::

::: card
@q TTL, fine ya expiry jaisa time-dependent logic kaise test karoge?
@a Time ko dependency banao: `TimeSource`/`java.time.Clock` constructor mein inject karo. Production mein system clock, demo/test mein manual clock jise `advance(Duration)` se aage badhao. Isse boundary (exact TTL millisecond) test hota hai, test fast aur deterministic rehta hai. Code mein jagah jagah `System.currentTimeMillis()` ya `LocalDateTime.now()` = untestable.
:::

::: card
@q Check-then-act race kya hai? Booking mein fix kya hai?
@a "Seat free hai?" check aur "book karo" do alag steps hain; do threads dono check pass kar lete hain aur dono ko confirmation milta hai. Ek key ho toh `ConcurrentHashMap.putIfAbsent`/`compute` se ek atomic step. Kai seats all-or-nothing ho toh per-show lock (`synchronized` method ya `ReentrantLock`) ke andar pehle saari check, phir saari book.
:::

::: card
@q `ConcurrentHashMap` use kar liya, ab code thread-safe hai?
@a Zaroori nahi. CHM ke individual operations thread-safe hain, par `containsKey` + `put` ya `get` + `put` jaise compound sequences atomic nahi. Unke liye `putIfAbsent`, `computeIfAbsent`, `compute`, `merge` lo. Aur agar invariant kai keys ya kai objects pe hai (quota, multi-seat booking), toh ek lock chahiye.
:::

::: card
@q Machine coding mein lock ka scope kaise chunte ho?
@a Jitna invariant ka scope, utna lock. Ek show ki seats → lock per show; ek namespace ka quota → lock per namespace. Global `static synchronized` correct par poora system serialize karta hai. Lock ke andar slow kaam (payment, notification) nahi. Do objects lock karne hon toh fixed order (id se), warna deadlock. Aur multiple JVM instances ho toh JVM lock kaafi nahi: DB constraint ya optimistic locking.
:::

::: card
@q Time khatam ho raha hai aur ek feature baaki hai. Kya karoge?
@a Naya code shuru nahi karta. Jo hai wo compile aur demo mein chale, ye ensure karta hoon. Phir teen cheezein bolta hoon: kaunsa interface ya class aayegi (jaise `EvictionPolicy`), existing code mein kaunsi ek jagah badlegi, aur kaise test karunga. 5 minute hon toh interface + ek implementation likh deta hoon.
:::

::: card
@q Machine-coding round mein over-engineering kaisi dikhti hai?
@a Har class ka interface + `Impl`, generic repository framework, `AbstractFactoryProvider`, patterns jinki requirement mein koi wajah nahi. Ye time khaata hai aur code padhna mushkil karta hai. Sahi tareeka: "kya badlega?" poocho, 1–2 extension points (pricing, allocation, notification) interface ke peeche, baaki concrete, aur interviewer ko wajah bolo.
:::

::: card
@q Lazy expiry aur periodic (active) expiry mein farak? Dono kyun?
@a Lazy: key touch (`get`/`put`) hone pe check karo aur expired ho toh hata do; sasta hai, par jo keys koi kabhi nahi chhoota wo memory mein padi rehti hain. Periodic: background sweeper (`ScheduledExecutorService`) har kuch second mein expired keys saaf kare. Dono saath: reads hamesha sahi, memory bhi bounded. Redis bhi passive + active dono karta hai.
:::

::: card
@q Machine coding mein IDs kaise generate karte ho?
@a `AtomicLong` counter (`"BK-" + seq.incrementAndGet()`), readable aur thread-safe; ya `UUID.randomUUID()` jab ordering/readability matter na kare. Plain `static int count++` concurrency mein duplicate IDs deta hai. Ek `IdGenerator` interface rakho toh tests mein predictable IDs de sakte ho.
:::

::: quiz
@q 90 minute ke round mein minute 50 ho gaya. Abhi tak kuch run nahi hua, 2 must-haves aur 1 good-to-have baaki hain. Best move?
@options
- Good-to-have pehle karo, kyunki wo interviewer ko impress karega
- Ruk ke poore code ko packages mein refactor karo
- Ek must-have use case abhi end-to-end chalao + demo line, phir doosra must-have; good-to-have sirf time bache toh
- Pehle har class ke unit tests likho
@answer 3
@explain Bina chale code ki koi khoobi verify nahi hoti. Vertical slice se ek use case turant demo-able hota hai, aur har slice ke saath demo badhta hai. Good-to-have tab tak nahi jab tak must-haves chal na rahe hon.
:::

::: quiz
@q Is code mein kya dikkat hai? (`book` kai threads se call hota hai)
```java
Map<String, String> seats;                  // a ConcurrentHashMap shared by all threads

boolean book(String seat, String user) {
    if (seats.containsKey(seat)) return false;
    seats.put(seat, user);
    return true;
}
```
@options
- Koi dikkat nahi, `ConcurrentHashMap` thread-safe hai
- `ConcurrentModificationException` aayega
- Do users dono ko `true` mil sakta hai: check-then-act atomic nahi
- Deadlock ho jaayega
@answer 3
@explain Har call alag se thread-safe hai, par `containsKey` aur `put` ke beech doosra thread bhi check pass kar sakta hai. Fix: `return seats.putIfAbsent(seat, user) == null;` jo check aur write ek atomic step mein karta hai.
:::

::: quiz
@q TTL wale store ke liye "key exactly 10 second baad gayab ho" kaise test karoge?
@options
- Test mein `Thread.sleep(10_000)`
- TTL 1 ms rakho aur `Thread.sleep(2)`
- `TimeSource` inject karo; test mein manual clock ko `advance()` se 9999 ms, phir 1 ms aage badhao
- Test hi mat likho, demo mein dikha do
@answer 3
@explain Injected clock se test fast, deterministic aur exact boundary pe hota hai. Sleep wale tests slow hain aur CI pe flaky (scheduler delay), aur boundary kabhi precisely test nahi hoti.
:::

::: quiz
@q KV store mein "namespace mein max N live keys" wala rule kis class mein hona chahiye?
@options
- `Main` mein, put se pehle check
- `KvService` mein, namespace ke getter se map size padh ke
- `Namespace.put` mein, kyunki entries aur `maxKeys` dono uske paas hain
- `InMemoryNamespaceRepository` mein
@answer 3
@explain Information Expert: rule wahan jahan data hai. `Namespace` mein rakhne se koi caller rule bypass nahi kar sakta, aur lock bhi wahi object deta hai jiske andar check aur write dono atomic hote hain. Repository sirf storage hai.
:::

::: quiz
@q Har request pe `new BookingService()` banta hai, aur `book()` ek `synchronized` instance method hai jo ek `static` map update karta hai. Kya sach hai?
@options
- Booking safe hai, `synchronized` sab threads ko rok deta hai
- Safe nahi: har thread alag object (`this`) pe lock leta hai, toh mutual exclusion nahi
- Safe hai, kyunki map `static` hai
- Compile error aayega
@answer 2
@explain `synchronized` instance method `this` ka monitor leta hai. Alag objects = alag locks. Lock aur guarded data dono shared hone chahiye: ek service instance, lock shared data pe, ya atomic map operations.
:::

::: quiz
@q 90 minute ke Splitwise-type round mein inme se over-engineering kaunsa hai? (Problem mein equal, exact aur percent split maange gaye hain)
@options
- `SplitStrategy` interface aur teen implementations
- `GenericRepositoryFactoryProvider` aur ek abstract repository hierarchy, teen chhote maps ke liye
- `InvalidSplitException` jab percentages ka total 100 na ho
- Amount ke liye `Money` value object
@answer 2
@explain Split types requirement mein hain, toh Strategy ki wajah hai. Custom exception aur `Money` correctness dete hain. Teen maps ke liye repository framework sirf time khaata hai; plain concrete repositories kaafi hain.
:::

::: quiz
@q Time khatam ho raha hai aur "expiry listeners" good-to-have nahi hua. Interviewer ko sabse achha jawab?
@options
- "Time nahi mila, sorry"
- "Wo trivial hai, koi bhi kar lega"
- "`ExpiryListener` interface (Observer), `Namespace` mein listeners ki list; expiry wali do jagah (lazy + purge) se lock ke bahar call; test: TTL ke baad `get` pe listener ek baar call hua"
- Bacha hua code jaldi jaldi type karna, chahe compile na ho
@answer 3
@explain Teen cheezein: kaunsa interface, existing code mein kahan badlav, aur test kaise. Ye dikhata hai ki design extension ke liye tayyar hai. Compile na hone wala aadha code sabse bura option hai.
:::

::: quiz
@q Service mein ek unknown namespace pe `get` call hua. Sabse sahi behaviour?
@options
- `null` return karo
- `System.out.println("error")` karke empty string return karo
- `NamespaceNotFoundException` (unchecked, domain exception) phenko, message mein namespace ka naam
- `catch (Exception e) {}` se andar hi sambhal lo
@answer 3
@explain Unknown namespace caller ki galti ya config issue hai, aur chupke se null/empty dena bug ko aage dhakel deta hai. Specific exception + context wala message fail-fast hai, aur driver usko pakad ke saaf output de sakta hai. (Key nahi mili toh `Optional.empty()` theek hai, kyunki wo normal result hai.)
:::
