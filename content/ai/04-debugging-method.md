# A debugging method: reproduce, isolate, fix, test

AI-assisted aur code-comprehension rounds ka ek hissa lagbhag hamesha debugging hota hai: "ye test fail ho raha hai, kyun?", "production mein kabhi kabhi total galat aata hai, dhoondo". Practice repos ([ai-p01](#/topic/ai-p01) se [ai-p08](#/topic/ai-p08)) ka Part 1 bhi yahi hai: failing tests ko pass karwao. Yahan sabse bada trap hai **guessing**: code pe nazar daali, kuch "suspicious" laga, badal diya, run kiya, nahi chala, kuch aur badal diya. Ab AI assistant saath ho toh ye trap aur gehra ho jaata hai, kyunki "fix this" likhna bahut aasaan hai aur AI hamesha confident jawab deta hai.

Interviewer ye dekhna chahta hai ki tumhare paas ek **method** hai jo unfamiliar code mein bhi kaam kare. Is chapter mein wahi method hai, 5 steps mein:

1. **Reproduce**: bug ko ek failing test ya minimal input mein pakdo, aur deterministic banao.
2. **Isolate**: stack trace padho, input / code path / commits pe binary search karo, print ya debugger se dekho.
3. **Hypothesis**: ek likhit guess, ek prediction, ek change at a time.
4. **Fix the cause**: symptom nahi, wajah theek karo.
5. **Regression test**: jo fix se pehle fail ho aur baad mein pass.

Phir Java ke common bug families ki catalogue (har ek kaise dikhta hai, kaise dhoondo), ek worked example jo runnable hai, AI assistant ko debugging mein kaise use karein, interview mein bolte hue debug kaise karein, aur 5 snippets ka "find the bug" practice set. Unfamiliar code padhne ka tareeka [ai-02](#/topic/ai-02) mein hai, AI ke saath kaam karne ka poora playbook [ai-03](#/topic/ai-03) mein, aur review-style smells ki checklist [mc-04](#/topic/mc-04) mein. Yahan wo repeat nahi karenge.

## Guessing vs method

Guessing (isko "shotgun debugging" bhi bolte hain) chhote bugs pe kabhi kabhi chal jaata hai, isliye aadat ban jaati hai. Par interview mein iske teen nuksaan hain:

- **Time**: har random change ke baad compile + run. 45 minute mein 15 random tries aur bug wahin.
- **Naye bugs**: tumne teen cheezein badli, test pass ho gaya, par pata nahi kaunsi ne kiya, aur baaki do ne kuch aur tod diya.
- **Signal**: interviewer ko dikhta hai ki tum samajh nahi rahe, sirf ummeed kar rahe ho. "Pass ho gaya" ke baad wo poochega "bug kya tha?", aur jawab nahi hoga.

Method ka loop ye hai:

```mermaid
flowchart LR
    A[Reproduce] --> B[Isolate]
    B --> C["Hypothesis + prediction"]
    C --> D{"Prediction held?"}
    D -->|no| B
    D -->|yes| E["Fix the cause"]
    E --> F["Regression test"]
    F --> G["Run full suite"]
```

Dhyaan do: hypothesis galat nikli toh tum **wapas isolate** pe jaate ho, naya random change nahi karte. Har galat hypothesis bhi kuch sikhaati hai: "mapping layer theek hai, toh bug parsing mein hai".

::: interview
Round shuru hote hi ek line bol do: "Main pehle failure ko reproduce karunga aur exact symptom dekhunga, phir jagah narrow karunga, phir ek hypothesis test karunga. Fix tabhi likhunga jab wajah pata ho." Ye 10 second ka sentence interviewer ko bata deta hai ki tum guess nahi karoge.
:::

## Step 1: Reproduce

Jo bug tum reproduce nahi kar sakte, usko tum fix bhi prove nahi kar sakte. Isliye pehla kaam: bug ko ek **command** mein pakdo jo har baar fail ho.

### Failing test ya minimal input

- **Test already fail ho raha hai** (practice repos mein aksar yahi): pehle `TestMain` chala ke exact output padho. Kaunsa test, expected kya, actual kya. Message ko poora padho, aadha nahi.
- **Bug ek description hai** ("10 se zyada items pe total galat aata hai"): pehle ek test likho jo isko dikhaye. Ye test hi tumhara reproduction hai, aur Step 5 mein wahi regression test ban jaayega.
- **Input bada hai** (500-line log file, 10,000 orders): usko chhota karo jab tak bug dikhta rahe. Aadha hatao, bug abhi bhi hai? Aur aadha hatao. 500 lines ki jagah 3 lines mein bug pakda gaya, toh aadha kaam ho gaya. (Isko delta debugging bolte hain, neeche binary search mein aur.)

Minimal reproduction ke saath ek bonus milta hai: aksar chhota karte karte hi bug dikh jaata hai. "Sirf tab fail hota hai jab path mein trailing slash ho" khud ek clue hai.

### Deterministic banao

Flaky bug (kabhi fail, kabhi pass) pe tum kuch prove nahi kar sakte: fix ke baad pass hua toh shayad luck tha. Non-determinism ke usual sources aur unka ilaaj:

| Source | Kaise chupke se aata hai | Deterministic kaise banao |
|---|---|---|
| Time | `LocalDate.now()`, `Instant.now()`, `System.currentTimeMillis()` | `Clock` inject karo, test mein `Clock.fixed(...)` ([mc-02](#/topic/mc-02)) |
| Randomness | `new Random()`, `Math.random()`, `UUID.randomUUID()` | `Random` inject karo, test mein `new Random(42)` (fixed seed) |
| Threads | Race, scheduling order | Pehle single thread pe chalao; phir latch/barrier se interleaving force karo (neeche demo) |
| Iteration order | `HashMap` / `HashSet` ko print ya compare karna | `TreeMap`, `LinkedHashMap`, ya sort karke compare |
| Environment | Default timezone, locale, file encoding | `ZoneId` aur `Locale.ROOT` explicit pass karo |
| Shared state across tests | `static` field, pichhle test ka data | Har test naya object; static mutable state hatao |
| External systems | Network, DB, file system | Interface ke peeche fake/in-memory implementation |

Inject kiya hua `Clock` aur seeded `Random` ka matlab: same input, same output, har run:

```java run
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.Random;

public class Main {
    static class CouponIssuer {
        private final Clock clock;
        private final Random random;

        CouponIssuer(Clock clock, Random random) {
            this.clock = clock;
            this.random = random;
        }

        String issue() {
            return "C-" + clock.instant().getEpochSecond() + "-" + random.nextInt(1000);
        }
    }

    public static void main(String[] args) {
        Clock fixed = Clock.fixed(Instant.parse("2026-12-11T10:15:30Z"), ZoneOffset.UTC);
        for (int run = 1; run <= 2; run++) {
            CouponIssuer issuer = new CouponIssuer(fixed, new Random(42));
            System.out.println("run " + run + ": " + issuer.issue() + " " + issuer.issue());
        }
    }
}
```

```output
run 1: C-1796984130-130 C-1796984130-763
run 2: C-1796984130-130 C-1796984130-763
```

Production mein `Clock.systemUTC()` aur `new Random()` (ya `SecureRandom`) pass hote hain; class ka code wahi rehta hai. Agar starter code mein `now()` andar hardcoded hai aur bug time pe depend karta hai, toh pehla chhota refactor yahi hai: `Clock` constructor se lo. Interviewer ko bolo kyun kar rahe ho.

### "Mere machine pe toh chal raha hai"

Bug sirf CI pe ya sirf production mein dikhta hai? Ye environment diff checklist chalao:

- **Timezone**: laptop IST pe, CI server UTC pe. Raat 00:00 se 05:30 IST ke beech `LocalDate.now()` dono pe alag din deta hai.
- **Locale**: `"TITLE".toLowerCase()` Turkish locale mein `"tıtle"` (dotless i) deta hai. Keys aur ids ke liye `toLowerCase(Locale.ROOT)`.
- **Data**: production mein 128 se bade numbers, unicode naam, empty strings, nulls. Test data "happy" tha.
- **Order**: test akele pass, suite mein fail = koi pichhla test shared state chhod raha hai.
- **Version / config**: JDK version, feature flag, config file, env variable.

## Step 2: Isolate

Reproduce ho gaya. Ab sawaal: **kahan** galat ho raha hai? Goal hai search space ko chhota karna: poore repo se ek file, file se ek method, method se ek line.

### Stack trace padhna: top-down aur bottom-up

Ek realistic trace (packages chhote kiye hain):

```text
Exception in thread "main" java.lang.IllegalStateException: Could not load booking B-42
	at booking.BookingService.load(BookingService.java:58)
	at booking.BookingController.show(BookingController.java:31)
	at TestMain.showsBooking(TestMain.java:44)
	at TestMain.main(TestMain.java:12)
Caused by: java.lang.NumberFormatException: For input string: "4 "
	at java.base/java.lang.NumberFormatException.forInputString(NumberFormatException.java:67)
	at java.base/java.lang.Integer.parseInt(Integer.java:565)
	at java.base/java.lang.Integer.parseInt(Integer.java:662)
	at booking.BookingRepository.parseSeats(BookingRepository.java:87)
	at booking.BookingRepository.findById(BookingRepository.java:40)
	at booking.BookingService.load(BookingService.java:55)
	... 3 more
```

Isko padhne ke do direction hain, aur dono kaam ke hain:

**Top-down (har block ke andar):** pehli line = exception type + message. Message ko seriously lo: `For input string: "4 "` mein trailing space dikh rahi hai, wahi bug hai. Uske neeche pehla frame = jahan exception **throw** hua. Har block ke frames upar se neeche "kisne kisko call kiya" ka ulta order hain: upar wala sabse andar ka call, neeche wala bahar ka.

**Bottom-up (poore trace mein):** `Caused by:` chain mein **sabse neeche wala `Caused by`** asli root cause hota hai. Upar wala `IllegalStateException` sirf wrapper hai jo context jodta hai ("booking B-42 load nahi hua"). Bahut log sirf pehli line padh ke `BookingService.java:58` khol lete hain, jabki wahan sirf `throw new IllegalStateException(..., e)` likha hai.

Teen chhoti baatein:

- **Apna pehla frame dhoondo**: `java.base/...` wale JDK frames skip karo. Root cause block mein pehla frame jo tumhare code ka hai (`BookingRepository.parseSeats:87`), wahi line kholo. JDK ka `parseInt` galat nahi hai; usko galat input diya gaya.
- **`... 3 more`**: ye frames upar wale block ke same frames hain (common tail), JVM unhe repeat nahi karta. Kuch chhupa nahi hai.
- **Wrap karte waqt cause pass karo**: agar code `new IllegalStateException("Could not load")` bina `e` ke likhta, toh `Caused by` hi gayab hota. Aisa code dikhe toh pehla fix wahi hai, taaki agla bug dhoondna aasaan ho.

### Binary search: input pe, code path pe, commits pe

Debugging ka sabse underrated tool binary search hai. Jab bhi "kahin beech mein galat ho raha hai" ho, aadha karke dekho.

**Input pe**: 1,000 orders ke saath total galat hai. Pehle 500 pe? Theek. Baaki 500 pe? Galat. Unke pehle 250 pe? ... 10 steps mein ek order bacha jo bug trigger karta hai. Ab dekho us order mein kya khaas hai (discount 100%? quantity 0? currency alag?).

**Code path pe**: data 6 steps ki pipeline se guzarta hai (parse → validate → enrich → price → discount → total). Step 3 ke baad data print karo (ya breakpoint lagao). Sahi hai? Bug steps 4–6 mein. Step 5 ke baad galat? Bug step 4 ya 5 mein. Har step pe poori pipeline padhne ki zaroorat nahi.

**Commits pe (`git bisect`)**: "last release mein ye test pass hota tha" = ek purana commit good hai, current bad. Git beech wala commit checkout karta hai, tum test chala ke good/bad bolte ho, wo phir aadha karta hai. 1,000 commits ~10 steps mein.

```text
git bisect start
git bisect bad                  # the current commit fails the test
git bisect good v1.4.0          # last commit/tag where it passed
# git checks out a commit in the middle; run the test, then say:
git bisect good                 # or: git bisect bad
# ...repeat until git prints "<sha> is the first bad commit"
git bisect reset                # back to where you started

# Fully automatic: the script's exit code decides.
# 0 = good, 125 = skip (cannot build this commit), other 1..127 = bad
git bisect run ./check.sh
```

Plain-JDK repo ke liye `check.sh` kuch aisa ho sakta hai: `javac -d out $(find src -name '*.java') && java -cp out TestMain`. Shart ye hai ki `TestMain` kisi test ke fail hone pe non-zero exit code de (`System.exit(1)`), warna bisect ko sab "good" lagega. Interview repo mein aksar git history nahi hoti, par "isse pehle ye kaam karta tha" wali situation mein bisect ka naam lena achha signal hai.

### Print/log debugging vs IntelliJ debugger

Dono valid hain. Sawaal ye hai ki kab kya.

| | Print / log debugging | IntelliJ debugger |
|---|---|---|
| Best kab | Loop ke saare iterations ka trend dekhna, multi-threaded code (breakpoint timing badal deta hai), interviewer ko output dikhana | Ek specific moment pe poori state dekhni ho, call stack chahiye, "ye value kahan se aayi" |
| Kharcha | Har naye print ke liye edit + run | Setup ek baar, phir step karte jao |
| Risk | Prints commit mein reh jaate hain; `toString` khud side effect kar sakta hai | Breakpoint pe ruke thread se race chhup sakti hai |
| Interview mein | Shared editor mein kabhi kabhi sirf yahi option hota hai | Apna IntelliJ ho toh bahut fast |

Print debugging ke liye ek tip: **ek line mein sab kuch** print karo jo hypothesis ke liye zaroori hai, label ke saath: `System.out.println("price: id=" + id + " qty=" + qty + " unit=" + unit + " total=" + total);`. Sirf `System.out.println(total)` 4 prints ke baad confusing ho jaata hai. Kaam ho jaaye toh saare prints hatao.

IntelliJ debugger ke features jo debugging round mein sabse kaam aate hain:

- **Line breakpoint**: gutter pe click. Debug mode mein run karo; wahan thread rukega aur Variables pane mein saari local values dikhengi.
- **Conditional breakpoint**: breakpoint pe right-click → Condition, jaise `i == 127` ya `order.id().equals("O-42")`. Loop ke 10,000 iterations mein sirf galat wale pe rukna.
- **Logging breakpoint (logpoint)**: breakpoint properties mein "Suspend" off karo aur "Evaluate and log" mein expression likho. Code edit kiye bina print debugging. Shift+click gutter pe seedha non-suspending breakpoint banata hai.
- **Exception breakpoint**: View Breakpoints dialog → `+` → Java Exception Breakpoints → `NullPointerException` (ya koi bhi). Exception throw hote hi debugger wahin rukta hai, jab state abhi bhi zinda hai; catch hone ke baad nahi.
- **Field watchpoint**: field declaration pe breakpoint lagao. Jab bhi wo field read ya modify ho, debugger rukta hai. "Ye value kisne badli?" ka seedha jawab (neeche worked example mein yahi kaam aata hai).
- **Evaluate expression**: ruke hue frame mein koi bhi Java expression chalao: `map.containsKey(probe)`, `key.hashCode()`, `list.stream().filter(...).count()`.
- **Watches**: Variables pane mein expression add karo jo har step pe dobara evaluate ho.
- **Step over / into / out**: over = agli line (method call ke andar mat jao), into = call ke andar jao, out = current method khatam karke caller pe wapas. Smart step into = ek line mein kai calls hon toh choose karo kis mein jaana hai.
- **Run to cursor**: beech ke breakpoints lagaye bina seedha us line tak.
- **Reset Frame** (purane versions mein "Drop Frame"): current method ko shuru se dobara chalao, bina program restart kiye. Side effects (map mein daala hua data) wapas nahi hote, ye yaad rakho.

Default keymaps ke shortcuts:

| Action | macOS | Windows / Linux |
|---|---|---|
| Debug the current run configuration | Ctrl+D | Shift+F9 |
| Debug the class/test at the caret | Ctrl+Shift+D | Ctrl+Shift+F9 |
| Toggle line breakpoint | Cmd+F8 | Ctrl+F8 |
| View all breakpoints (conditions, exception breakpoints) | Cmd+Shift+F8 | Ctrl+Shift+F8 |
| Step over | F8 | F8 |
| Step into | F7 | F7 |
| Smart step into | Shift+F7 | Shift+F7 |
| Step out | Shift+F8 | Shift+F8 |
| Run to cursor | Option+F9 | Alt+F9 |
| Evaluate expression | Option+F8 | Alt+F8 |
| Resume program | Cmd+Option+R | F9 |
| Stop | Cmd+F2 | Ctrl+F2 |

::: note
Mac pe F-keys kabhi kabhi media keys hoti hain, toh Fn ke saath dabani padti hain (ya System Settings mein "Use F1, F2, etc. keys as standard function keys" on karo). Keymap alag ho (Eclipse, VS Code keymap) toh shortcuts alag honge: Settings → Keymap mein action ka naam search karo. Interview se pehle apne IntelliJ mein ye 6–7 shortcuts ek baar haath se chala lo.
:::

## Step 3: Hypothesis banao aur test karo

Isolate karte karte ek shak banta hai. Usko **likho** (ya bolo) is shape mein:

> "Mera guess hai ki **X** ho raha hai, kyunki **Y** dekha. Agar ye sahi hai, toh **Z** karne pe **W** dikhna chahiye."

Example: "Mera guess hai ki map key insert hone ke baad badal rahi hai, kyunki map ka size 1 hai par lookup 0 deta hai. Agar ye sahi hai, toh insert ke time ka `hashCode` aur abhi ka `hashCode` alag hoga."

Teen rules:

- **Predict before you run**: run karne se pehle bolo kya output expect kar rahe ho. Prediction ke bina har output "haan, kuch toh dikha" lagta hai. Prediction ke saath output ya toh hypothesis confirm karta hai ya clearly kaat deta hai.
- **One change at a time**: ek experiment mein ek hi cheez badlo. Do cheezein badli aur test pass hua toh tumhe nahi pata kaunsi ne kiya.
- **Galat experiment revert karo**: hypothesis galat nikli toh jo change kiya tha wo wapas lo. Warna code mein "shayad kaam aaye" wali lines jama hoti jaati hain, aur bug ke upar naye bug.

| Kamzor hypothesis | Strong hypothesis |
|---|---|
| "Kuch toh HashMap mein gadbad hai" | "Key `normalize()` se insert ke baad mutate ho rahi hai, toh purane bucket mein phansi hai" |
| "Shayad threading issue hai" | "`reserve()` mein read aur write ke beech doosra thread aa sakta hai; single-thread pe chalane se bug gayab hona chahiye" |
| "Date wala code galat lag raha hai" | "Saturday ka ticket Monday same time pe due ho raha hai; Monday 00:00 se count hona chahiye" |
| "AI ne bola ye line galat hai" | "Agar ye line galat hai, toh is input pe intermediate value 0 aani chahiye; print karke dekhta hoon" |

Strong hypothesis **testable** hoti hai: ek sasta experiment usko confirm ya reject kar sakta hai.

## Step 4: Cause fix karo, symptom nahi

Wajah mil gayi. Ab fix. Yahan sabse common galti hai **symptom pe patch**:

| Symptom-patch | Asli fix |
|---|---|
| NPE aaya toh `if (x != null)` laga diya | Poochho x null **kyun** hai: kisne set nahi kiya? Kya null valid state hai? Agar nahi, toh source pe fail fast |
| Exception aaya toh `catch (Exception e) {}` | Exception ki wajah hatao; jo genuinely expected hai, use specific type se handle karo |
| Race thi toh `Thread.sleep(100)` daal diya | Check aur update ek atomic operation mein (lock, `compute`, `AtomicInteger`) |
| Test ka expected value badal diya taaki pass ho | Pehle tay karo: code galat hai ya test? Requirement se check karo |
| Ek call site pe normalize karke lookup kiya | Data hi canonical form mein store karo, taaki koi call site bhool na sake |

Kuch aur aadatein jo fix ko senior-level banati hain:

- **"Why" ek-do baar aur poochho**: `count()` 0 deta hai → kyunki lookup fail → kyunki key ka hash badal gaya → kyunki key mutable hai aur insert ke baad mutate hoti hai. Fix last "kyunki" pe karo (key immutable), pehle pe nahi (`count()` mein loop).
- **Siblings dhoondo**: same pattern repo mein aur kahan hai? `Integer` ko `==` se compare kiya ek jagah toh baaki jagah bhi search karo (`Ctrl+Shift+F` / `Cmd+Shift+F` = Find in Files). Interviewer ko batao: "same bug `OrderStats` mein bhi hai, wahan bhi theek kar raha hoon."
- **Fix chhota rakho**: debugging round mein refactor ka mann karega. Pehle minimal fix + test, phir agar time ho toh bolo "isko aur clean kar sakte hain, karun?"

## Step 5: Regression test

Fix ke saath ek test jo **fix se pehle fail ho aur fix ke baad pass**. Dono half zaroori hain:

- Sirf "baad mein pass" check kiya toh ho sakta hai test bug ko touch hi nahi karta (galat input, galat assertion). Fix revert karke (ya starter version pe) chala ke dekho ki wo fail hota hai. Isko kabhi kabhi "test the test" bolte hain.
- Test ka naam bug ke naam pe rakho: `sameTrafficAtIntegerCacheEdge_128`, `weekendTicketStartsCountingMonday`. 6 mahine baad koi isko delete karne se pehle sochega.
- Boundary pe test likho: bug 128 pe aaya toh 127 aur 128 dono test karo. Off-by-one bug mein limit, limit − 1, limit + 1.
- Last mein **poora suite** chalao, sirf naya test nahi. Fix ne kuch aur toda toh abhi pata chalega, interviewer ke bolne se pehle.

::: tip
Practice repos ka validator bhi yahi check karta hai: starter pe exactly expected tests fail hon, solution pe sab pass. Apne fix ke baad bhi yahi socho: kaunse tests pehle fail the, ab sab pass hain, aur maine jo naya test joda wo starter pe fail hota.
:::

## Worked example: hit counter jo hits bhool jaata hai

Ek chhota component: API gateway har request ka `Route` (HTTP method + path) record karta hai, aur dashboard poochta hai "is route pe kitni hits aayi?" aur "kya do routes pe traffic barabar hai?". Do tests fail ho rahe hain. Code pehli baar dekh rahe ho.

### Reproduce

Starter code aur uska `TestMain` (yahan ek file mein, `Main` ke andar):

```java run
import java.util.HashMap;
import java.util.Map;
import java.util.Objects;

public class Main {
    // A route key: HTTP method + path.
    static class Route {
        private final String method;
        private String path;

        Route(String method, String path) {
            this.method = method;
            this.path = path;
        }

        // Called by the router after recording, to tidy the path for logs.
        void normalize() {
            if (path.length() > 1 && path.endsWith("/")) {
                path = path.substring(0, path.length() - 1);
            }
            path = path.toLowerCase();
        }

        @Override
        public boolean equals(Object o) {
            if (!(o instanceof Route r)) return false;
            return method.equals(r.method) && path.equals(r.path);
        }

        @Override
        public int hashCode() {
            return Objects.hash(method, path);
        }

        @Override
        public String toString() {
            return method + " " + path;
        }
    }

    static class HitCounter {
        private final Map<Route, Integer> hits = new HashMap<>();

        void record(Route route) {
            hits.merge(route, 1, Integer::sum);
        }

        int count(Route route) {
            return hits.getOrDefault(route, 0);
        }

        boolean sameTraffic(Route a, Route b) {
            return hits.get(a) == hits.get(b);
        }
    }

    // Stand-in for the router code that calls the counter.
    static void handle(HitCounter counter, Route route) {
        counter.record(route);
        route.normalize();
    }

    // ---- tiny test harness ----
    static int failed = 0;

    static void check(String name, boolean ok, String detail) {
        System.out.println((ok ? "PASS " : "FAIL ") + name + (ok ? "" : "  -> " + detail));
        if (!ok) failed++;
    }

    public static void main(String[] args) {
        HitCounter c1 = new HitCounter();
        for (int i = 0; i < 3; i++) handle(c1, new Route("GET", "/home"));
        check("countsRepeatedHits", c1.count(new Route("GET", "/home")) == 3,
              "expected 3, got " + c1.count(new Route("GET", "/home")));

        HitCounter c2 = new HitCounter();
        handle(c2, new Route("GET", "/Cart/"));
        check("countsNormalizedPath", c2.count(new Route("GET", "/cart")) == 1,
              "expected 1, got " + c2.count(new Route("GET", "/cart")));

        HitCounter c3 = new HitCounter();
        Route a = new Route("GET", "/a");
        Route b = new Route("GET", "/b");
        for (int i = 0; i < 100; i++) { c3.record(a); c3.record(b); }
        check("sameTrafficSmall", c3.sameTraffic(a, b), "expected true");

        HitCounter c4 = new HitCounter();
        for (int i = 0; i < 200; i++) { c4.record(a); c4.record(b); }
        check("sameTrafficLarge", c4.sameTraffic(a, b), "expected true");

        System.out.println(failed + " of 4 failed");
    }
}
```

```output
PASS countsRepeatedHits
FAIL countsNormalizedPath  -> expected 1, got 0
PASS sameTrafficSmall
FAIL sameTrafficLarge  -> expected true
2 of 4 failed
```

Reproduction deterministic hai (koi time, random ya thread nahi). Ab output ko **pass aur fail ke farak** ki nazar se padho, kyunki wahi sabse bada clue hai:

- `countsRepeatedHits` (`/home`) pass, `countsNormalizedPath` (`/Cart/`) fail. Farak? `/home` pehle se normalized hai; `/Cart/` ko `normalize()` badalta hai.
- `sameTrafficSmall` (100 hits) pass, `sameTrafficLarge` (200 hits) fail. Logic same, sirf number bada. Ek threshold kahin 100 aur 200 ke beech hai.

Ye do alag bugs lagte hain. Ek ek karke chalo.

### Isolate + hypothesis: bug 1

`count()` 0 deta hai. Teen candidate hypotheses, likelihood ke order mein:

1. Key insert ke baad mutate ho rahi hai, toh HashMap mein galat bucket mein phansi hai. (Clue: sirf wahi path fail hota hai jise `normalize()` badalta hai.)
2. `equals`/`hashCode` mein gadbad hai. (Par `/home` wala test pass hai, toh basic contract theek lagta hai.)
3. `record()` call hi nahi ho raha. (Same `handle()` `/home` ke liye kaam karta hai, toh unlikely.)

Hypothesis 1 ke predictions: (a) normalize se pehle same object se lookup kaam karega, (b) normalize ke baad hash badla hoga, (c) stored key probe ke `equals` hogi phir bhi `containsKey` false, aur (d) **same object** se bhi lookup fail hoga. Prediction (d) sabse strong hai: agar bug sirf "probe galat bana" hota toh same object se lookup chal jaata.

Bug 2 ke liye: hits `Integer` mein hain aur `==` se compare ho rahe hain. Prediction: threshold exactly 127/128 pe hoga (Integer cache). Probe:

```java run
import java.util.HashMap;
import java.util.Map;
import java.util.Objects;

public class Main {
    static class Route {
        private final String method;
        private String path;

        Route(String method, String path) {
            this.method = method;
            this.path = path;
        }

        void normalize() {
            if (path.length() > 1 && path.endsWith("/")) {
                path = path.substring(0, path.length() - 1);
            }
            path = path.toLowerCase();
        }

        @Override
        public boolean equals(Object o) {
            if (!(o instanceof Route r)) return false;
            return method.equals(r.method) && path.equals(r.path);
        }

        @Override
        public int hashCode() {
            return Objects.hash(method, path);
        }

        @Override
        public String toString() {
            return method + " " + path;
        }
    }

    public static void main(String[] args) {
        // Probe 1: is the key found right after record, before normalize?
        Map<Route, Integer> hits = new HashMap<>();
        Route key = new Route("GET", "/Cart/");
        hits.merge(key, 1, Integer::sum);
        int hashAtInsert = key.hashCode();
        System.out.println("before normalize: containsKey(same object) = " + hits.containsKey(key));

        // Probe 2: what changes after normalize?
        key.normalize();
        Route probe = new Route("GET", "/cart");
        System.out.println("after normalize:  stored key = " + key + ", size = " + hits.size());
        System.out.println("hash at insert = " + hashAtInsert + ", hash now = " + key.hashCode());
        System.out.println("stored key equals probe      = " + key.equals(probe));
        System.out.println("containsKey(probe)           = " + hits.containsKey(probe));
        System.out.println("containsKey(same object)     = " + hits.containsKey(key));

        // Probe 3: sameTraffic passes at 100 and fails at 200. Where is the edge?
        for (int n : new int[] {126, 127, 128, 129}) {
            Integer x = n;
            Integer y = n;
            System.out.println("n = " + n + ": x == y is " + (x == y) + ", x.equals(y) is " + x.equals(y));
        }
    }
}
```

```output
before normalize: containsKey(same object) = true
after normalize:  stored key = GET /cart, size = 1
hash at insert = 1412633963, hash now = 48636698
stored key equals probe      = true
containsKey(probe)           = false
containsKey(same object)     = false
n = 126: x == y is true, x.equals(y) is true
n = 127: x == y is true, x.equals(y) is true
n = 128: x == y is false, x.equals(y) is true
n = 129: x == y is false, x.equals(y) is true
```

Saare predictions sahi nikle:

- **Bug 1, mutable key**: HashMap entry insert ke time ka hash yaad rakhta hai aur usi bucket mein rehta hai. `normalize()` ne `path` badla, toh `hashCode()` badal gaya. Ab koi bhi lookup (probe ho ya same object) naye hash wale bucket mein dhoondhta hai, jahan kuch nahi hai. Entry map mein hai (`size = 1`) par kabhi nahi milegi. Is pattern se memory leak bhi hota hai: aisi entries `remove()` bhi nahi hoti.
- **Bug 2, Integer cache**: autoboxing `Integer.valueOf()` use karta hai, jo -128 se 127 tak ke objects cache karta hai. 127 tak `==` same object deta hai, 128 se naye objects, toh `==` reference compare karke false. Isliye 100 pe test pass aur 200 pe fail.

IntelliJ mein bug 1 aur jaldi pakda ja sakta tha: `Route.path` field pe **field watchpoint** lagao aur `countsNormalizedPath` debug karo. Debugger `normalize()` ke andar rukta hai, aur call stack mein `handle()` dikhta hai, `record()` ke turant baad. "Key ko insert ke baad kaun badal raha hai" ka jawab ek run mein.

### Fix the cause + regression tests

Symptom-patches jo yahan tempting hain, aur kyun nahi:

- `count()` mein lookup se pehle probe ko normalize karna: stored key phir bhi purane hash ke bucket mein phansi hai; kaam nahi karega, aur agar kisi tarah kare bhi toh mutation ka root cause bacha hai.
- `handle()` mein `normalize()` ko `record()` se pehle move karna: is call site pe chal jaayega, par agla caller jo `Route` ko mutate karega, wo phir se tod dega. Key class khud safe honi chahiye.
- `sameTraffic` ke liye test mein 100 hi rakhna: test ko bug ke hisaab se badalna = bug chhupana.

Asli fix:

- `Route` ko `record` banao (immutable), aur canonical form **constructor mein** compute karo. Ab key kabhi badal hi nahi sakti, aur `/Cart/`, `/cart`, `/CART` sab ek hi key hain. `toLowerCase(Locale.ROOT)` taaki locale se fark na pade.
- `sameTraffic` mein `int` compare karo (`count(a) == count(b)`). Ye unseen route (null) ko bhi 0 maan ke sambhal leta hai.
- Regression tests bugs ke naam pe, boundaries ke saath.

```java run
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;

public class Main {
    // Immutable key: the canonical form is computed once, in the constructor.
    record Route(String method, String path) {
        Route {
            Objects.requireNonNull(method, "method");
            Objects.requireNonNull(path, "path");
            if (path.length() > 1 && path.endsWith("/")) {
                path = path.substring(0, path.length() - 1);
            }
            path = path.toLowerCase(Locale.ROOT);
        }
    }

    static class HitCounter {
        private final Map<Route, Integer> hits = new HashMap<>();

        void record(Route route) {
            hits.merge(route, 1, Integer::sum);
        }

        int count(Route route) {
            return hits.getOrDefault(route, 0);
        }

        boolean sameTraffic(Route a, Route b) {
            return count(a) == count(b);   // int == int compares values
        }
    }

    static void handle(HitCounter counter, Route route) {
        counter.record(route);             // nothing left to mutate afterwards
    }

    static int failed = 0;
    static int total = 0;

    static void check(String name, boolean ok, String detail) {
        total++;
        System.out.println((ok ? "PASS " : "FAIL ") + name + (ok ? "" : "  -> " + detail));
        if (!ok) failed++;
    }

    public static void main(String[] args) {
        HitCounter c1 = new HitCounter();
        for (int i = 0; i < 3; i++) handle(c1, new Route("GET", "/home"));
        check("countsRepeatedHits", c1.count(new Route("GET", "/home")) == 3,
              "expected 3, got " + c1.count(new Route("GET", "/home")));

        HitCounter c2 = new HitCounter();
        handle(c2, new Route("GET", "/Cart/"));
        check("countsNormalizedPath", c2.count(new Route("GET", "/cart")) == 1,
              "expected 1, got " + c2.count(new Route("GET", "/cart")));

        Route a = new Route("GET", "/a");
        Route b = new Route("GET", "/b");
        HitCounter c3 = new HitCounter();
        for (int i = 0; i < 100; i++) { c3.record(a); c3.record(b); }
        check("sameTrafficSmall", c3.sameTraffic(a, b), "expected true");

        HitCounter c4 = new HitCounter();
        for (int i = 0; i < 200; i++) { c4.record(a); c4.record(b); }
        check("sameTrafficLarge", c4.sameTraffic(a, b), "expected true");

        // Regression tests, named after the bugs they pin down.
        HitCounter c5 = new HitCounter();
        handle(c5, new Route("GET", "/Cart/"));
        handle(c5, new Route("GET", "/cart"));
        handle(c5, new Route("GET", "/CART"));
        check("variantsOfOnePathShareOneCounter", c5.count(new Route("GET", "/cart/")) == 3,
              "expected 3, got " + c5.count(new Route("GET", "/cart/")));

        for (int n : new int[] {127, 128}) {
            HitCounter c = new HitCounter();
            for (int i = 0; i < n; i++) { c.record(a); c.record(b); }
            check("sameTrafficAtIntegerCacheEdge_" + n, c.sameTraffic(a, b), "expected true");
        }
        HitCounter c6 = new HitCounter();
        for (int i = 0; i < 300; i++) c6.record(a);
        for (int i = 0; i < 299; i++) c6.record(b);
        check("differentTrafficIsNotSame", !c6.sameTraffic(a, b), "expected false");
        check("unseenRoutesHaveSameTraffic", c6.sameTraffic(new Route("GET", "/x"), new Route("POST", "/y")),
              "expected true");

        System.out.println(failed + " of " + total + " failed");
    }
}
```

```output
PASS countsRepeatedHits
PASS countsNormalizedPath
PASS sameTrafficSmall
PASS sameTrafficLarge
PASS variantsOfOnePathShareOneCounter
PASS sameTrafficAtIntegerCacheEdge_127
PASS sameTrafficAtIntegerCacheEdge_128
PASS differentTrafficIsNotSame
PASS unseenRoutesHaveSameTraffic
0 of 9 failed
```

"Test the test": `variantsOfOnePathShareOneCounter` ko starter code pe chalao toh wo 3 ki jagah **1** deta hai (map mein teen alag entries ban jaati hain, do purane hash ke saath phansi hui), aur `sameTrafficAtIntegerCacheEdge_128` fail hota hai. Dono regression tests fix se pehle fail, fix ke baad pass. `differentTrafficIsNotSame` ye pakka karta hai ki fix ne ulta bug nahi daala (har cheez ko "same" bolna).

Interviewer ko last mein do lines: "Bug 1 mutable HashMap key tha: insert ke baad `normalize()` hash badal deta tha. Key ko immutable record banaya jo constructor mein canonicalize karta hai. Bug 2 `Integer ==` tha jo cache ki wajah se 127 tak chalta hai; `int` compare kiya. Dono ke boundary tests jode."

## Common Java bug families: kaise dikhte hain, kaise dhoondo

Ye woh bugs hain jo planted-bug repos aur real production dono mein baar baar aate hain. Har family ka symptom pehchaan lo, toh isolate step aadha ho jaata hai.

| Family | Typical symptom | Pehla shak / tool |
|---|---|---|
| NullPointerException | Crash, helpful message mein naam | Message padho: kaunsa expression null tha, aur wo kahan se aaya |
| Off-by-one / boundary | Last item missing, `IndexOutOfBounds`, limit + 1 allowed | Boundary pe test: 0, 1, n − 1, n, n + 1 |
| Integer overflow | Achanak negative ya chhota number, bade input pe hi | `int` sum/product, `Math.addExact`, `long` |
| equals/hashCode, mutable keys | Map/Set lookup fail, duplicates, size badhta jaata hai | `equals` bina `hashCode`? Key mutable? |
| ConcurrentModificationException | Loop ke andar remove/add pe crash | Iterator ke beech collection modify |
| Floating point / BigDecimal | Paisa 0.01 off, `equals` false for "same" amount | `double` paisa? `BigDecimal.equals` vs `compareTo`? |
| Time zones / DST | Midnight ke aas paas ya saal mein do din galat | `now()` bina `Clock`, system default zone |
| `==` on String / Integer | Test mein pass, real data pe fail; 127 tak chalta hai | Reference compare on objects |
| Shared state / race | Flaky, load pe hi, totals thode kam | Singleton mein mutable field, check-then-act |
| Resource leak | Ghante baad "Too many open files", pool timeout | Close sirf happy path pe, try-with-resources missing |
| Comparator contract | "Comparison method violates its general contract!", TreeSet mein items gayab | Subtraction comparator, kabhi 0 nahi, inconsistent |
| Stream laziness | Side effect hua hi nahi, ya "stream has already been operated upon" | Terminal operation hai? Stream dobara use? |

### NullPointerException

**Kaise dikhta hai**: crash. JDK 14 se "helpful NPE messages" aaye (JDK 15 se default on): message batata hai **kaunsa expression** null tha. `a.b().c().d()` jaisi chain mein ab guess nahi karna padta.

**Kaise dhoondo**: message padho, null wala expression pehchano, phir peeche jao: ye value kahan se aayi? Constructor ne set nahi kiya? Map mein key nahi thi? Repository ne "not found" pe `null` diya? Auto-unboxing bhi NPE deta hai: `int c = map.get(k);` jab key nahi hai. Uska message: `Cannot invoke "java.lang.Integer.intValue()" because the return value of "java.util.Map.get(Object)" is null`.

**Fix**: null ko source pe roko (`Objects.requireNonNull` constructor mein, `Optional` return, `getOrDefault`), har use site pe `if != null` nahi. Local variable ka naam message mein tabhi aata hai jab class debug info (`-g`) ke saath compile hui ho; IntelliJ default mein karta hai, warna `<local4>` jaisa dikhta hai.

### Off-by-one aur boundary bugs

**Kaise dikhta hai**: last element process nahi hua, last page pe `IndexOutOfBoundsException`, rate limiter limit + 1 requests allow karta hai, expiry ke din coupon band.

**Kaise dhoondo**: inclusive vs exclusive check karo. Java ke zyadatar range APIs **half-open** hain: `subList(from, to)`, `substring(begin, end)`, `IntStream.range(a, b)` mein `to`/`end`/`b` exclusive. Loop condition `<=` vs `<`. Binary search mein `lo <= hi` vs `lo < hi` aur `mid` ka update. Phir boundaries pe chhote tests: empty, ek element, exactly limit, limit + 1.

**Fix**: ek convention chuno (half-open sabse safe) aur naming mein dikhao (`endExclusive`). `(lo + hi) / 2` bade arrays pe overflow karta hai: `lo + (hi - lo) / 2`.

### Integer overflow

**Kaise dikhta hai**: silently galat number, aksar negative. Sirf bade input pe: test data chhota tha.

**Kaise dhoondo**: `int` mein sum, product, milliseconds. Classic: `int ms = days * 24 * 60 * 60 * 1000;` 25 din pe overflow. `Math.abs(Integer.MIN_VALUE)` khud negative hai, toh `Math.abs(hash) % n` negative index de sakta hai: `Math.floorMod(hash, n)` use karo. Comparator mein `a - b` (neeche).

**Fix**: `long`, ya `Math.addExact` / `multiplyExact` jo overflow pe exception dete hain (chupke se galat number se behtar), ya `Duration` time ke liye.

### equals/hashCode aur mutable keys

**Kaise dikhta hai**: `HashSet` mein "duplicate" objects, `map.get(new Key(...))` null deta hai jabki "same" key daali thi, map ka size badhta jaata hai par lookups fail.

**Kaise dhoondo**: `equals` override hai par `hashCode` nahi? (Dono equal objects alag buckets mein.) `hashCode` mein koi field hai jo insert ke baad badalta hai? (Worked example.) `equals` ka parameter `Object` hai ya galti se `Route` (overload, override nahi)? `@Override` lagao, compiler pakad lega.

**Fix**: keys immutable rakho (`record` sabse aasaan), ya kisi stable id pe key karo.

### ConcurrentModificationException

**Kaise dikhta hai**: `for (X x : list)` ke andar `list.remove(x)` ya `add`. Fail-fast iterator agle `next()` pe throw karta hai. Mazedaar trap: second-last element hatao toh loop chupchaap khatam ho jaata hai aur **koi exception nahi** aata, toh bug kabhi kabhi hi dikhta hai.

**Kaise dhoondo**: stack trace mein `ArrayList$Itr.checkForComodification` ya `HashMap$HashIterator.nextNode`. Loop body mein same collection pe structural change dhoondo. Ek hi thread mein bhi hota hai; "concurrent" naam se confuse mat ho.

**Fix**: `removeIf`, explicit `Iterator.remove()`, ya nayi list bana ke collect karo. Multi-threaded case mein concurrent collection.

### Floating point aur BigDecimal scale

**Kaise dikhta hai**: `0.1 + 0.2 != 0.3`, ₹0.30 wala user ₹0.10 ke teen transfer nahi kar paata, `BigDecimal("10.0").equals(BigDecimal("10.00"))` false, `HashSet<BigDecimal>` mein dono alag.

**Kaise dhoondo**: paisa `double` mein? `BigDecimal` pe `equals` ya `hashCode`? `new BigDecimal(0.1)` (double ka exact binary value, `0.1000000000000000055511...`) vs `BigDecimal.valueOf(0.1)` ya `new BigDecimal("0.1")`? `divide` bina rounding: `Non-terminating decimal expansion; no exact representable decimal result.`

**Fix**: paisa `BigDecimal` (String constructor) ya `long` paise; compare `compareTo`; divide pe scale + `RoundingMode`; map keys ke liye `stripTrailingZeros()` ya ek fixed scale. Detail [mc-02](#/topic/mc-02) mein.

### Time zones aur DST

**Kaise dikhta hai**: test laptop pe pass, CI pe fail; sirf raat 12 ke aas paas galat; "due date" ek din aage-peeche; saal mein do din (DST wale) hourly report mein 23 ya 25 ghante.

**Kaise dhoondo**: `LocalDate.now()`, `new Date()`, `ZoneId.systemDefault()`, `Calendar.getInstance()` jaise calls jo chupke se server ka zone lete hain. `LocalDateTime` ko moment ki tarah store karna (usme zone nahi hai). "1 din" ko `Duration.ofHours(24)` maanna: DST wali raat mein ek din 23 ghante ka hota hai. India mein DST nahi hai, par tumhare users/servers kahin aur ho sakte hain.

**Fix**: `Clock` inject, moment `Instant` mein store, calendar maths explicit `ZoneId` mein, "agla din" = `plusDays(1)` (calendar day), "24 ghante baad" = `plus(Duration.ofHours(24))`. Dono alag cheezein hain; requirement se poochho kaunsi chahiye.

### `==` on String aur Integer caching

**Kaise dikhta hai**: unit test mein pass (literals `"GET" == "GET"` interned hain, chhote numbers cached), production mein fail (string parse/concat se bani, number 127 se bada). Ye "works on my test data" ka classic hai.

**Kaise dhoondo**: objects pe `==`: `String`, `Integer`, `Long`, `BigDecimal`, enums ke alawa koi bhi class. `Integer.valueOf` -128..127 cache karta hai (upper limit JVM flag `-XX:AutoBoxCacheMax` se badh sakti hai, toh behaviour JVM settings pe bhi depend kar sakta hai). IntelliJ inspection "Number comparison using '=='" aur "String comparison using '=='" in sabko highlight karta hai: yellow warnings ignore mat karo.

**Fix**: `equals`, null-safe ke liye `Objects.equals(a, b)`, ya primitive mein unbox karke compare. Enums pe `==` theek hai.

### Shared mutable state aur race conditions

**Kaise dikhta hai**: flaky test, load test mein totals thode kam (lost updates), stock negative, kabhi kabhi duplicate. Single-threaded test kabhi fail nahi hota.

**Kaise dhoondo**: singleton service (Spring bean) mein mutable fields (`HashMap`, `ArrayList`, `int count`). **Check-then-act** (`if (!map.containsKey(k)) map.put(k, v)`) aur **read-modify-write** (`count++`, `map.put(k, map.get(k) + 1)`). Deadlock ho toh thread dump: `jstack <pid>` ya IntelliJ debugger mein "Get Thread Dump", jahan "BLOCKED on ... owned by ..." chain dikhti hai.

**Non-deterministic ko deterministic banao**: random stress test ek baar fail, das baar pass, kuch prove nahi karta. Behtar: code mein ek seam (test hook) do jo read aur write ke beech chale, aur test mein `CyclicBarrier` se force karo ki dono threads read kar lein, tab hi koi write kare. Ab race **har run** pe hoti hai:

```java run
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.atomic.AtomicInteger;

public class Main {
    // Buggy: read-modify-write without a lock. The hook is a test seam that
    // runs between the read and the write (a no-op in production).
    static class StockCounter {
        private int reserved = 0;
        private final Runnable betweenReadAndWrite;

        StockCounter(Runnable betweenReadAndWrite) {
            this.betweenReadAndWrite = betweenReadAndWrite;
        }

        void reserveOne() {
            int current = reserved;          // read
            betweenReadAndWrite.run();       // the gap where another thread can sneak in
            reserved = current + 1;          // write
        }

        int reserved() {
            return reserved;
        }
    }

    static class SafeStockCounter {
        private final AtomicInteger reserved = new AtomicInteger();

        void reserveOne() {
            reserved.incrementAndGet();
        }

        int reserved() {
            return reserved.get();
        }
    }

    public static void main(String[] args) throws Exception {
        // 1. Force the bad interleaving: both threads must finish their read
        //    before either one writes. Same result on every run.
        CyclicBarrier bothHaveRead = new CyclicBarrier(2);
        StockCounter buggy = new StockCounter(() -> {
            try {
                bothHaveRead.await();
            } catch (Exception e) {
                throw new IllegalStateException(e);
            }
        });
        Thread t1 = new Thread(buggy::reserveOne);
        Thread t2 = new Thread(buggy::reserveOne);
        t1.start();
        t2.start();
        t1.join();
        t2.join();
        System.out.println("forced interleaving, 2 reservations -> reserved = " + buggy.reserved());

        // 2. The fix, under a stress run: 4 threads x 10_000 reservations.
        SafeStockCounter safe = new SafeStockCounter();
        Thread[] workers = new Thread[4];
        for (int i = 0; i < workers.length; i++) {
            workers[i] = new Thread(() -> {
                for (int k = 0; k < 10_000; k++) safe.reserveOne();
            });
            workers[i].start();
        }
        for (Thread w : workers) w.join();
        System.out.println("atomic counter, 40000 reservations -> reserved = " + safe.reserved());
    }
}
```

```output
forced interleaving, 2 reservations -> reserved = 1
atomic counter, 40000 reservations -> reserved = 40000
```

Do reservations, counter 1: lost update har baar. Fixed version ko stress run se check kiya, aur sirf wo aggregate print kiya jo `join()` ke baad guaranteed hai. Locks aur atomics ka detail [mt-05](#/topic/mt-05) aur [mt-09](#/topic/mt-09) mein.

**Fix**: check aur update ek atomic step mein (`AtomicInteger`, `ConcurrentHashMap.compute/merge`, lock). `Thread.sleep` fix nahi hai; wo sirf race ki probability badalta hai.

### Resource leaks

**Kaise dikhta hai**: kuch ghante/din chalne ke baad: `Too many open files`, connection pool timeout ("Connection is not available, request timed out"), memory dheere dheere badhti hai.

**Kaise dhoondo**: `close()` sirf happy path pe (exception aaya toh skip). `try-with-resources` missing for streams, readers, JDBC connections, `ExecutorService` (shutdown nahi kiya). `ThreadLocal` set kiya par thread pool mein `remove()` nahi. `static` map cache jo kabhi evict nahi hota. Listener register kiya, unregister nahi. Tools: `lsof -p <pid>` (open files), pool metrics, heap dump mein "kaunsa object sabse zyada".

**Fix**: `try (var r = Files.newBufferedReader(path)) { ... }`; cache pe size limit/TTL; `finally` mein `ThreadLocal.remove()`.

### Comparator jo contract todta hai

**Kaise dikhta hai**: `IllegalArgumentException: Comparison method violates its general contract!` (TimSort ise sirf kuch inputs pe detect karta hai, chhote arrays pe aksar nahi, toh "random" lagta hai). Ya galat order bina exception. Ya `TreeSet`/`TreeMap` mein items "gayab".

**Kaise dhoondo**: `(a, b) -> a - b` overflow karta hai bade/negative values pe. Comparator jo kabhi 0 return nahi karta (`a > b ? 1 : -1`) symmetry todta hai. `TreeSet` equality ke liye `equals` nahi, **comparator** use karta hai: sirf naam se compare kiya toh same naam ke do log ek ban jaate hain.

**Fix**: `Integer.compare`, `Comparator.comparing(...).thenComparing(...)`, aur `TreeSet` ke liye tie-breaker (id) zaroor.

### Stream laziness (aur eager arguments)

**Kaise dikhta hai**: `peek`/`map` mein likha side effect (audit, send) chala hi nahi; `IllegalStateException: stream has already been operated upon or closed`; ya ulta, kuch zyada baar chal gaya.

**Kaise dhoondo**: intermediate operations (`filter`, `map`, `peek`) lazy hain: **terminal operation** (`toList`, `forEach`, `count`, `collect`) ke bina kuch nahi chalta. `count()` kabhi kabhi pipeline chhod bhi deta hai jab size pehle se pata ho (JDK 9+), toh `peek` mein side effect pe bharosa mat karo. Stream ek hi baar consume hoti hai. Ulta trap: `optional.orElse(loadFromDb())` mein argument **hamesha** evaluate hota hai, cache hit pe bhi; `orElseGet(() -> loadFromDb())` lazy hai.

**Fix**: side effects `forEach` mein, ya stream ke bahar loop. Jo cheez baar baar chahiye, `List` mein collect karo.

### Ek run mein kai families

Upar ki kai families ek demo mein, taaki symptoms aankhon se dekh lo:

```java run
import java.math.BigDecimal;
import java.time.Duration;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;
import java.util.ConcurrentModificationException;
import java.util.List;
import java.util.stream.Stream;

public class Main {
    record Address(String city) {}
    record User(String name, Address address) {}

    public static void main(String[] args) {
        // 1. Helpful NullPointerException message
        User u = new User("u-17", null);
        try {
            System.out.println(u.address().city().length());
        } catch (NullPointerException e) {
            System.out.println("NPE: " + e.getMessage());
        }

        // 2. Integer overflow: silent wrap-around vs addExact
        int perDayPaise = 1_500_000_000;
        int twoDays = perDayPaise + perDayPaise;
        System.out.println("int sum = " + twoDays);
        try {
            Math.addExact(perDayPaise, perDayPaise);
        } catch (ArithmeticException e) {
            System.out.println("addExact: " + e.getMessage());
        }

        // 3. BigDecimal: equals compares scale too
        BigDecimal a = new BigDecimal("10.0");
        BigDecimal b = new BigDecimal("10.00");
        System.out.println("equals = " + a.equals(b) + ", compareTo = " + a.compareTo(b));

        // 4. ConcurrentModificationException: remove inside for-each
        List<String> tags = new ArrayList<>(List.of("a", "tmp", "b", "c"));
        try {
            for (String t : tags) {
                if (t.equals("tmp")) tags.remove(t);
            }
        } catch (ConcurrentModificationException e) {
            System.out.println("CME while removing in for-each");
        }
        tags.removeIf(t -> t.equals("tmp"));
        System.out.println("removeIf -> " + tags);

        // 5. Comparator by subtraction overflows
        Integer[] xs = {Integer.MIN_VALUE, 5, -3};
        Integer[] bad = xs.clone();
        Arrays.sort(bad, (p, q) -> p - q);
        Integer[] good = xs.clone();
        Arrays.sort(good, Comparator.naturalOrder());
        System.out.println("subtraction comparator: " + Arrays.toString(bad));
        System.out.println("natural order:          " + Arrays.toString(good));

        // 6. Streams are lazy: no terminal operation, nothing runs
        List<String> audit = new ArrayList<>();
        Stream<String> s = Stream.of("x", "y").peek(audit::add).map(String::toUpperCase);
        System.out.println("audit before terminal op = " + audit);
        System.out.println("collected = " + s.toList() + ", audit = " + audit);

        // 7. DST: plusDays(1) vs plus(24 hours) across a spring-forward night
        ZoneId ny = ZoneId.of("America/New_York");
        ZonedDateTime start = ZonedDateTime.of(LocalDateTime.of(2026, 3, 7, 9, 0), ny);
        System.out.println("plusDays(1)     = " + start.plusDays(1));
        System.out.println("plus(24 hours)  = " + start.plus(Duration.ofHours(24)));
    }
}
```

```output
NPE: Cannot invoke "Main$Address.city()" because the return value of "Main$User.address()" is null
int sum = -1294967296
addExact: integer overflow
equals = false, compareTo = 0
CME while removing in for-each
removeIf -> [a, b, c]
subtraction comparator: [-3, 5, -2147483648]
natural order:          [-2147483648, -3, 5]
audit before terminal op = []
collected = [X, Y], audit = [x, y]
plusDays(1)     = 2026-03-08T09:00-04:00[America/New_York]
plus(24 hours)  = 2026-03-08T10:00-04:00[America/New_York]
```

Har line ek lesson:

- NPE message ne seedha bata diya ki `address()` null tha, `city()` nahi.
- Do "1.5 billion" ka `int` sum negative; `addExact` ne chupke se galat number ki jagah exception diya.
- `10.0` aur `10.00`: `equals` false, `compareTo` 0.
- `Integer.MIN_VALUE - 5` overflow karke positive ban gaya, toh sabse chhota number sabse aakhir mein sort hua.
- `peek` terminal operation (`toList`) se pehle chala hi nahi.
- 2026-03-08 ko New York mein clocks 02:00 se 03:00 hue (spring forward). `plusDays(1)` ne wall-clock time 09:00 rakha, 24 ghante ne 10:00 diya, kyunki wo din 23 ghante ka tha.

## AI assistant ke saath debugging

AI debugging mein bahut useful hai, **agar** tum use ek hypothesis generator ki tarah use karo, fix generator ki tarah nahi. Detail playbook [ai-03](#/topic/ai-03) mein hai; yahan debugging-specific baatein.

### Kya do (context)

- **Failing test ka naam aur exact output**: expected vs actual, poora message.
- **Stack trace**, poora, `Caused by` ke saath.
- **1–2 relevant methods**, poora repo nahi. Tumne isolate kiya hai, toh tumhe pata hai kaunse methods. Zyada context = AI distract hota hai aur generic jawab deta hai.
- **Kya already rule out kiya**: "map ka size 1 hai, record call hua". Isse AI wahi suggestions repeat nahi karta.
- **Pass vs fail ka farak**: "`/home` pass, `/Cart/` fail". Ye sabse strong clue hai, AI ko bhi do.

### Kya maango

Fix nahi, **ranked hypotheses aur har ek ka sasta experiment**:

```text
TestMain: countsNormalizedPath fails (expected 1, got 0).
countsRepeatedHits passes; it uses "/home", which normalize() does not change.
Below: HitCounter.record/count, Route.equals/hashCode/normalize, and Router.handle.
Already checked: record() is called once, and the map's size is 1 afterwards.

Give me up to 3 hypotheses for why count() returns 0, ranked by likelihood.
For each one, give one cheap experiment (a print or an assertion) that would
confirm or rule it out. Do not write a fix yet.
```

Jab hypothesis confirm ho jaaye, tab narrow fix maango: "Make `Route` immutable so the key cannot change after insertion; keep the public constructor signature; do not change `HitCounter`'s API." Scope chhota, constraints saaf.

### Verify every suggestion

AI debugging mein "almost right" kaise hota hai, ye patterns pehchano:

| AI ka suggestion | Problem |
|---|---|
| "Add a null check before calling `city()`" | Symptom patch. Null **kyun** hai, ye nahi poochha |
| "Use `ConcurrentHashMap` instead of `HashMap`" | Single-threaded bug pe galat cause; mutable key ka issue wahin rehta hai |
| "Normalize the route inside `count()` too" | Ek call site theek, stored key abhi bhi galat bucket mein |
| "Update the test's expected value to 0" | Test ko bug ke hisaab se badalna |
| Fix jo naye test ke liye kaam kare par purana tod de | Tumne poora suite nahi chalaya |
| Confident explanation jo code se match nahi karta | AI ne method ka naam dekh ke behaviour assume kiya, code nahi padha |

Har suggestion ke saath wahi method: prediction kya hai, experiment kya hai, run karke dekho. AI ka confident tone evidence nahi hai.

::: warn
AI ke diye fix ke baad "tests pass ho gaye" kaafi nahi hai. Interviewer poochega "bug kya tha aur fix kyun kaam karta hai?" Agar tum apne shabdon mein ek line mein nahi bata sakte, toh tumne debug nahi kiya, sirf patch accept kiya. Aur yaad rakho: AI kabhi kabhi test ko hi badal deta hai. Diff dekho, sirf green tick nahi.
:::

### Kab AI mat use karo

- Stack trace mein line number aur message saaf hai: khud kholo, 20 second ka kaam.
- Tumhe abhi tak failing test ka output bhi nahi pata: pehle reproduce, phir prompt.
- Bug 5 line mein hai aur tum padh sakte ho: prompt likhne mein zyada time lagega.
- Teesri baar same type ka galat jawab aaya: AI ka context galat hai ya bug wahan nahi hai jahan tum soch rahe ho. Wapas isolate pe jao.

## Interview mein bolte hue debug karna

Debugging round mein interviewer tumhara dimaag dekhna chahta hai, sirf result nahi. Khamoshi mein 10 minute stack trace ghoorna = interviewer ke paas likhne ko kuch nahi. Har step pe ek line:

| Step | Kya bolo (example) |
|---|---|
| Reproduce | "Pehle tests chala ke dekhta hoon kya fail hota hai... do fail hain. `countsNormalizedPath` expected 1, got 0." |
| Pass/fail diff | "Interesting: `/home` wala pass hai, `/Cart/` wala fail. Farak ye hai ki `/Cart/` normalize se badalta hai." |
| Hypothesis | "Mera shak hai ki key insert ke baad mutate ho rahi hai. Agar sahi hai toh insert ke time ka hash aur abhi ka hash alag hoga." |
| Prediction | "Main expect kar raha hoon ki `containsKey` same object pe bhi false dega." |
| Result | "Haan, false. Hypothesis confirm. Agar true aata toh main `equals` dekhta." |
| Fix | "Symptom pe patch nahi karunga. Key ko immutable record banata hoon jo constructor mein normalize kare." |
| Test | "Regression test jodta hoon teen variants ke saath, aur check karta hoon ki purane code pe ye fail hota." |
| Wrap-up | "Same `Integer ==` pattern aur kahin toh nahi, search kar leta hoon." |

Kuch aur tips:

- **Hypothesis galat nikle toh khushi se bolo**: "Ye rule out ho gaya, achha hai, ab parser bacha hai." Interviewer isko progress ki tarah dekhta hai.
- **Stuck ho toh 10-minute rule**: ek direction mein 10 minute bina naye evidence ke = ruko. Failing test dobara padho, assumptions list karo, interviewer ko batao kya try kiya. Hint maangna weakness nahi hai; chupchaap atke rehna hai.
- **Do bugs ho toh ek ek karke**: "Do failures hain, lagte hain unrelated. Pehle wala lunga kyunki wo crash hai."
- **Fix ke baad suite**: "Saare tests chala raha hoon, sirf naya nahi."

## Practice: find the bug

Har snippet mein ek bug hai. Pehle khud socho: **symptom kya hoga, kaunse input pe dikhega, fix kya hai**. Answers neeche callout mein.

**1.** Orders ko pages mein dikhana (page 0-based):

```java nocheck
List<Order> page(List<Order> all, int page, int size) {
    int from = page * size;
    return all.subList(from, from + size);
}
```

**2.** File ki pehli line padhna:

```java nocheck
String firstLine(Path file) throws IOException {
    BufferedReader reader = Files.newBufferedReader(file);
    String line = reader.readLine();
    reader.close();
    return line;
}
```

**3.** Employees ko naam se sorted rakhna (`record Employee(int id, String name)`):

```java nocheck
Set<Employee> byName = new TreeSet<>(Comparator.comparing(Employee::name));
byName.add(new Employee(1, "Kiran"));
byName.add(new Employee(2, "Kiran"));
System.out.println(byName.size());
```

**4.** Do documents ka owner same hai?

```java nocheck
boolean sameOwner(Map<String, Long> ownerByDoc, String doc1, String doc2) {
    return ownerByDoc.get(doc1) == ownerByDoc.get(doc2);
}
```

**5.** Invoice aaj due hai?

```java nocheck
boolean isDueToday(Invoice invoice) {
    return invoice.dueDate().equals(LocalDate.now());
}
```

::: tip
**Answers**

1. **Off-by-one / boundary.** Last page adhoora ho (25 orders, size 10, page 2) toh `subList(20, 30)` pe `IndexOutOfBoundsException`; page bahut aage ho toh `from` hi size se bada. Fix: `if (from >= all.size()) return List.of();` aur `to = Math.min(from + size, all.size())`. `page`/`size` negative ho toh reject karo; bahut bade page pe `page * size` khud overflow kar sakta hai. Regression test: exactly full last page, partial last page, page beyond the end.
2. **Resource leak.** `readLine()` exception de toh `close()` kabhi nahi chalta. Ek baar mein dikhta nahi; server pe ghanton baad "Too many open files". Fix: `try (BufferedReader reader = Files.newBufferedReader(file)) { return reader.readLine(); }`.
3. **Comparator contract / TreeSet equality.** Prints `1`: `TreeSet` comparator se equality decide karta hai, `equals` se nahi, toh same naam wala doosra employee "duplicate" maan ke chhoda gaya. Koi exception nahi, data chupchaap gayab. Fix: `Comparator.comparing(Employee::name).thenComparingInt(Employee::id)`.
4. **`Long` caching + `==`.** Owner ids 127 tak test mein `true`, production ke bade ids pe same owner ke liye bhi `false`. Fix: `Objects.equals(ownerByDoc.get(doc1), ownerByDoc.get(doc2))` (null-safe). Ye bhi tay karo ki dono docs unknown hon toh "same owner" hai ya nahi: `Objects.equals(null, null)` true deta hai, shayad wo galat hai.
5. **Time zone + testability.** `LocalDate.now()` server ka default zone leta hai: UTC server pe raat 00:00–05:30 IST ke beech "aaj" kal ho jaata hai, aur test sirf usi din pass hota hai jis din likha. Fix: constructor mein `Clock` aur business `ZoneId` lo, `LocalDate.now(clock.withZone(zone))` ya `LocalDate.ofInstant(clock.instant(), zone)`; test mein `Clock.fixed`. Boundary test: 23:59 aur 00:00 business zone mein.
:::

Aur practice chahiye toh practice repos ka Part 1 isi method se karo: [ai-p01](#/topic/ai-p01) (inventory service) se shuru, aur har repo mein pehle bina AI ke reproduce + isolate karo, phir AI se hypotheses maango.

## Quick recap

- Debugging = method, guessing nahi: **reproduce → isolate → hypothesis → fix the cause → regression test**, aur hypothesis galat ho toh wapas isolate.
- **Reproduce**: failing test ya minimal input; `Clock`, seeded `Random`, single thread, sorted output se deterministic. Pass aur fail tests ka **farak** sabse bada clue hai.
- **Isolate**: stack trace mein sabse neeche wala `Caused by` root cause, usme pehla apna frame. Binary search input pe, pipeline pe, commits pe (`git bisect`, script exit code se automatic).
- **Debugger**: conditional breakpoint, logpoint, exception breakpoint, field watchpoint ("kisne badla"), evaluate expression, step over/into/out. Prints multi-threaded aur trends ke liye.
- **Hypothesis**: "X kyunki Y; agar sahi toh Z dikhega". Predict before run, ek change at a time, galat experiment revert.
- **Fix**: symptom-patch (null check, catch-all, sleep, test badalna) nahi; aakhri "kyunki" pe fix; siblings search karo.
- **Regression test**: fix se pehle fail, baad mein pass; bug ke naam pe; boundaries; poora suite.
- **Bug families**: NPE (helpful message), off-by-one (half-open ranges), overflow (`addExact`), mutable keys / equals-hashCode, CME, `BigDecimal` scale, time zone/DST, `==` on objects (Integer cache -128..127), races (barrier se deterministic), leaks, comparator contract, stream laziness.
- **AI**: failing test + stack trace + 1–2 methods + kya rule out kiya; ranked hypotheses + experiments maango, fix nahi; har suggestion verify; diff dekho.
- **Narrate**: har step pe ek line, prediction bolo, galat hypothesis ko progress ki tarah bolo, 10 minute stuck = ruk ke reset.

::: card
@q Debugging ke 5 steps kya hain?
@a Reproduce (failing test ya minimal input, deterministic), isolate (stack trace, binary search, prints/debugger), hypothesis (likhit guess + prediction, ek change at a time), fix the cause (symptom nahi), regression test (fix se pehle fail, baad mein pass), phir poora suite. Hypothesis galat nikle toh wapas isolate.
:::

::: card
@q Bug ko deterministic kaise banate ho?
@a Time ke liye `Clock` inject karke test mein `Clock.fixed`, randomness ke liye seeded `Random`, threads ke liye pehle single-thread run phir barrier/latch se interleaving force, `HashMap` order ki jagah sorted output, timezone aur `Locale` explicit, har test ka apna fresh state.
:::

::: card
@q Minimal reproduction kyun banate ho?
@a Chhota input = tez run, kam code path, aur aksar chhota karte karte hi pattern dikh jaata hai ("sirf trailing slash wale path pe fail"). Wahi minimal case baad mein regression test banta hai.
:::

::: card
@q Stack trace kaise padhte ho?
@a Pehli line: exception type aur message, message poora padho. Phir sabse neeche wala `Caused by`, wo root cause hai; upar wale aksar wrappers hain. Us block mein pehla frame jo mera code hai (JDK frames skip), wahi line kholta hoon. `... N more` sirf repeated common frames hain.
:::

::: card
@q Debugging mein binary search kahan kahan lagate ho?
@a Input pe (aadha input hatao, bug abhi bhi hai?), code path pe (pipeline ke beech data check karo, galat hai toh bug pehle half mein), aur commits pe `git bisect` se (good aur bad commit ke beech ~log2(n) steps). `git bisect run` script ke exit code se automatic: 0 good, 125 skip, baaki bad.
:::

::: card
@q Print debugging kab, debugger kab?
@a Prints: loop ke saare iterations ka trend, multi-threaded code (breakpoint timing badal deta hai), shared editor jahan debugger nahi. Debugger: ek moment pe poori state, call stack, "ye value kahan se aayi", conditional breakpoints. Prints mein label ke saath ek line mein saari relevant values, aur baad mein hata do.
:::

::: card
@q Conditional breakpoint, logpoint aur exception breakpoint kya hain?
@a Conditional: sirf tab ruko jab condition true ho (`i == 127`). Logpoint: suspend off, "Evaluate and log" se expression print, code edit kiye bina. Exception breakpoint: koi exception (jaise NPE) throw hote hi ruko, jab state abhi zinda hai, catch hone se pehle.
:::

::: card
@q Field watchpoint kab use karte ho?
@a Jab sawaal hai "ye field kisne badla?". Field declaration pe breakpoint lagao; har read/modify pe debugger rukta hai aur call stack dikhata hai. Mutable HashMap key jaise bugs ek run mein pakde jaate hain.
:::

::: card
@q IntelliJ mein step over, step into, step out ke shortcuts?
@a Dono platforms pe step over F8, step into F7, step out Shift+F8, smart step into Shift+F7. Evaluate expression: macOS Option+F8, Windows/Linux Alt+F8. Toggle breakpoint: Cmd+F8 / Ctrl+F8. Resume: Cmd+Option+R / F9. Debug: Ctrl+D / Shift+F9.
:::

::: card
@q Achhi hypothesis kaisi hoti hai?
@a Specific aur testable: "Key insert ke baad mutate hoti hai; agar sahi hai toh insert ke time ka hash aur abhi ka alag hoga." Run se pehle prediction bolo, ek experiment mein ek hi change, aur galat nikle toh change revert karo.
:::

::: card
@q Symptom fix aur cause fix mein farak, example ke saath?
@a NPE pe `if (x != null)` symptom fix hai; x null kyun hai (constructor ne set nahi kiya) wo theek karna cause fix. Race pe `Thread.sleep` symptom, atomic check+update cause. Test ka expected badalna symptom. "Kyunki" ki chain mein aakhri wajah pe fix karo, aur same pattern repo mein aur kahan hai, search karo.
:::

::: card
@q Regression test ki shartein kya hain?
@a Fix se pehle fail (fix revert karke ya starter pe chala ke check), fix ke baad pass, naam bug ke naam pe, boundary values ke saath (127 aur 128, limit aur limit + 1), aur uske baad poora suite chalao taaki fix ne kuch aur na toda ho.
:::

::: card
@q Mutable object ko HashMap key banane se kya hota hai?
@a HashMap entry insert ke time ka hash rakhta hai. Key ka field badla toh `hashCode` badla, aur ab har lookup naye bucket mein dhoondhta hai: `get`/`containsKey`/`remove` fail, same object se bhi, aur entry leak hoti hai. Fix: immutable keys (record), canonical form constructor mein.
:::

::: card
@q Integer caching bug kya hai?
@a Autoboxing `Integer.valueOf` use karta hai jo -128 se 127 tak objects cache karta hai. Unke beech `==` same object deta hai toh "kaam karta hai"; 128 se naye objects, `==` reference compare karke false. Test chhote numbers pe pass, production mein fail. Fix: `equals`, `Objects.equals`, ya `int` mein compare.
:::

::: card
@q Helpful NPE messages kya batate hain?
@a JDK 14 mein aaye, 15 se default on: message batata hai kaunsa expression null tha, jaise `because the return value of "User.address()" is null`. Chain mein guess nahi karna padta. Unboxing NPE bhi dikhta hai (`Integer.intValue()` on `Map.get` result). Local variable naam ke liye class debug info ke saath compile honi chahiye.
:::

::: card
@q Race condition ko reproduce kaise karte ho?
@a Pehle single thread pe chalao: bug gayab = concurrency. Phir code mein ek test seam (hook) do jo read aur write ke beech chale, aur `CyclicBarrier`/`CountDownLatch` se force karo ki dono threads read kar lein tab write ho. Ab lost update har run pe. Fix ke baad stress test aur sirf join ke baad wale aggregates assert karo.
:::

::: card
@q Comparator ke common bugs?
@a `a - b` overflow karta hai (MIN_VALUE wale case). Kabhi 0 return na karna symmetry todta hai: TimSort "Comparison method violates its general contract!" de sakta hai, sirf kuch inputs pe. `TreeSet`/`TreeMap` comparator se equality decide karte hain, toh tie-breaker (id) na ho toh items chupchaap gayab. Fix: `Integer.compare`, `comparing().thenComparing()`.
:::

::: card
@q Debugging mein AI se kya maangte ho aur kya dete ho?
@a Dete: failing test ka exact output, poora stack trace, 1–2 relevant methods, pass vs fail ka farak, aur kya rule out ho chuka. Maangte: likelihood ke order mein 2–3 hypotheses aur har ek ka sasta experiment, fix nahi. Confirm hone ke baad narrow fix with constraints, phir diff aur poora suite check.
:::

::: card
@q AI ka debugging mein "almost right" fix kaisa dikhta hai?
@a Null check jo symptom chhupaye, galat cause ka fix (single-thread bug pe `ConcurrentHashMap`), ek call site pe patch jabki data hi galat stored hai, test ka expected value badal dena, ya explanation jo method ke naam se assume kiya gaya, code se nahi. Har suggestion ko prediction + experiment se verify karta hoon.
:::

::: card
@q Interview mein debug karte waqt kya bolte ho?
@a Har step pe ek line: kya fail hua (expected vs actual), pass/fail ka farak, hypothesis aur prediction, result, fix kyun cause pe hai, regression test kya check karta hai. Galat hypothesis ko progress ki tarah bolta hoon ("ye rule out hua"), aur 10 minute bina naye evidence ke atka toh rukta hoon, assumptions list karta hoon, zaroorat ho toh hint leta hoon.
:::

::: quiz
@q Do tests same method use karte hain. `/home` wala pass hai aur `/Cart/` wala fail. Sabse achha agla step?
@options
- AI se poori class rewrite karwao
- Dono inputs ka farak pehchano (sirf `/Cart/` ko `normalize()` badalta hai) aur us farak se hypothesis banao
- `HashMap` ko `TreeMap` se replace karke dekho
- Failing test ka expected value 0 kar do
@answer 2
@explain Pass vs fail ka farak search space ko seedha chhota kar deta hai. Random replacement ek change hai bina hypothesis ke, aur test badalna bug chhupana hai.
:::

::: quiz
@q Is trace mein root cause kahan dhoondoge?
```text
java.lang.IllegalStateException: Could not load booking B-42
	at booking.BookingService.load(BookingService.java:58)
Caused by: java.lang.NumberFormatException: For input string: "4 "
	at java.base/java.lang.Integer.parseInt(Integer.java:662)
	at booking.BookingRepository.parseSeats(BookingRepository.java:87)
```
@options
- `BookingService.java:58`, kyunki wo pehla frame hai
- `Integer.java:662`, kyunki exception wahan throw hua
- `BookingRepository.java:87`, root cause block ka pehla apna frame; input mein trailing space hai
- Trace kaafi nahi hai, poora app debug mode mein chalana padega
@answer 3
@explain Sabse neeche wala `Caused by` asli wajah hai, aur usme JDK frames skip karke pehla apna frame. `BookingService:58` sirf wrapper throw karta hai; `parseInt` sahi kaam kar raha hai, input galat hai.
:::

::: quiz
@q `git bisect run ./check.sh` mein script ka exit code 125 ho toh git kya samajhta hai?
@options
- Ye commit skip karo (test nahi ho sakta, jaise build fail)
- Commit good hai
- Commit bad hai
- Bisect turant band
@answer 1
@explain 0 = good, 125 = skip, 1 se 127 ke baaki codes = bad. Isliye `TestMain` ko failure pe non-zero exit dena chahiye, warna har commit good lagega.
:::

::: quiz
@q `Integer x = n; Integer y = n; x == y` kis `n` pe pehli baar false hota hai (default JVM settings)?
@options
- 100
- 127
- 256
- 128
@answer 4
@explain `Integer.valueOf` -128 se 127 tak cache karta hai. 128 se har autoboxing naya object, toh `==` (reference compare) false. Isliye boundary tests 127 aur 128 dono pe.
:::

::: quiz
@q Ek service kabhi kabhi double booking deti hai, aur stress test 10 mein se 1 baar fail hota hai. Bug ko reliably reproduce karne ka sabse achha tareeka?
@options
- Test ko 1,000 baar loop mein chalao jab tak fail na ho
- `Thread.sleep(100)` daal do taaki race har baar ho
- Read aur write ke beech ek test seam do aur `CyclicBarrier` se force karo ki dono threads check kar lein tab koi likhe
- Debugger mein breakpoint lagao aur dekho
@answer 3
@explain Forced interleaving se race har run pe deterministic ho jaati hai, toh fix ko prove kar sakte ho. Loop aur sleep sirf probability badalte hain; breakpoint timing badal ke race chhupa sakta hai.
:::

::: quiz
@q NPE aaya: `Cannot invoke "Order.total()" because the return value of "Repo.find(String)" is null`. Sabse achha fix approach?
@options
- Pehle poochho `find` null kyun deta hai (id galat? data missing?) aur "not found" ko source pe clearly handle karo (`Optional` ya specific exception)
- Call site pe `if (order != null)` laga do
- `catch (NullPointerException e)` laga ke 0 return karo
- `total()` ko `static` bana do
@answer 1
@explain Null check aur catch symptom chhupate hain; galat id chupchaap 0 total ban jaata hai. Cause pe jao: "not found" ek valid case hai toh API mein dikhao, nahi hai toh fail fast with reason.
:::

::: quiz
@q Tumne fix likha aur naya regression test pass ho gaya. Interview mein kya aur karna chahiye?
@options
- Kuch nahi, test pass hai
- Test ko delete karo taaki suite tez chale
- Sirf naya test do baar chala lo
- Check karo ki naya test fix ke bina fail hota hai, aur poora suite chalao
@answer 4
@explain Jo test fix se pehle bhi pass hota, wo bug ko pin nahi karta. Aur poora suite batata hai ki fix ne kuch aur nahi toda.
:::

::: quiz
@q Debugging mein AI assistant ko sabse achha prompt kaunsa hai?
@options
- "Fix the bug in this repo."
- "Here is the failing test output, the stack trace and the two methods involved; I already checked X. Give 3 hypotheses ranked by likelihood with one cheap experiment each. Don't write a fix yet."
- "Rewrite HitCounter to be thread-safe and correct."
- "Why is Java HashMap broken?"
@answer 2
@explain Narrow context (test output, trace, relevant methods, kya rule out hua) aur hypotheses + experiments maangna tumhe control mein rakhta hai. "Fix the bug" ya rewrite unverified, broad changes laata hai; ek galat assumption pe bana sawaal galat jawab laata hai.
:::

::: quiz
@q `new TreeSet<>(Comparator.comparing(Employee::name))` mein do alag employees (id 1 aur 2) same naam ke saath add kiye. `size()` kya hoga?
@options
- 2
- 1
- `IllegalArgumentException`
- 0
@answer 2
@explain `TreeSet` equality comparator se decide karta hai: compare 0 aaya toh doosra "duplicate" maan ke ignore. Koi exception nahi. Fix: `.thenComparingInt(Employee::id)`.
:::

::: quiz
@q `Stream.of("x", "y").peek(audit::add).map(String::toUpperCase);` ke baad (koi aur line nahi) `audit` mein kya hoga?
@options
- `[x, y]`
- `[X, Y]`
- Khaali list, kyunki koi terminal operation nahi chala
- `IllegalStateException`
@answer 3
@explain Intermediate operations lazy hain. `toList()`, `forEach`, `collect` jaisa terminal operation hi pipeline chalata hai. Side effects `peek` mein rakhna isliye risky hai.
:::
