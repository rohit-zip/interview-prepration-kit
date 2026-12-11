# Working with an AI assistant in the round

AI-enabled round mein editor ke andar ek AI assistant baitha hota hai. Pehli nazar mein lagta hai ki ab kaam aasaan ho gaya: problem paste karo, code le lo, tests chala do. Asal mein ulta hota hai. Interviewer ye nahi dekh raha ki AI kitna code likh sakta hai (wo use pehle se pata hai). Wo dekh raha hai ki **tum AI ko kaise chalate ho**: pehle code samajhte ho ya seedha prompt maarte ho, prompt narrow hai ya "fix everything", AI ka "almost right" jawab pakadte ho ya aankh band karke accept kar lete ho, tests chalate ho ya nahi, aur ye sab bolte hue karte ho ya chup-chaap.

Reports ke mutabik Meta late 2025 se ek AI-enabled coding round chala raha hai (lagbhag 60 minute, multi-file repo, multi-part task, editor mein AI assistant), Google ek code-comprehension round pilot kar raha hai jisme AI assistant available hai, aur candidates bataate hain ki Amazon ke SDE II online assessment mein bhi AI-assisted repo/debug type task aata hai. Round ka format, grading aur company-wise farak [ai-01](#/topic/ai-01) mein hai. Anjaan code jaldi padhna [ai-02](#/topic/ai-02) mein, aur bug ko systematically pakadna [ai-04](#/topic/ai-04) mein. Ye chapter beech ki kadi hai: **AI ke saath kaam karne ka craft**. Format tezi se badal rahe hain, toh apne round ka current format (kaunsa tool, kya allowed hai) recruiter se zaroor confirm karo.

Is chapter mein: plan pehle aur prompt baad mein, narrow prompt ki anatomy (paanch kaam ke liye bad vs good prompts), har suggestion verify karne ka checklist, "almost right" AI output ka Java catalogue (runnable demos ke saath), kab AI use **nahi** karna, iterate kaise karna, aur bolte hue AI kaise use karna.

## AI ka sahi role: tez junior, decision tumhara

Sabse kaam ka mental model: AI ek **bahut tez, bahut confident junior developer** hai jisne repo kabhi dekha nahi. Wo second mein 40 line likh dega, par:

- usse sirf utna pata hai jitna tumne dikhaya (ya jitna tool ne context mein daala);
- wo "plausible" code likhta hai, zaroori nahi "correct";
- wo galat hone par bhi utne hi confidence se bolta hai jitna sahi hone par;
- wo tumhare tests, tumhare constraints aur interviewer ki baat yaad nahi rakhta jab tak tum bolo nahi.

Toh division of labour simple hai: **samajhna, decide karna aur verify karna tumhara kaam. Type karna, boilerplate, aur "ye API ka naam kya tha" AI ka.**

| AI achha hai | AI kamzor hai |
|---|---|
| Boilerplate: getters, records, builder, test scaffolding | Repo ke unwritten rules (naming, error style, kaunsa layer kya karta hai) |
| Ek chhote, clearly bataye method ko likhna | Poore multi-file flow ko samajhna bina dikhaye |
| Ek unfamiliar method ya regex explain karna | Boundary cases (empty, last element, exact limit) khud sochna |
| Test cases ke ideas dena | Ye jaanna ki kaunsa behaviour tests cover nahi karte |
| Ek algorithm ke 2–3 alternatives batana | Apne complexity claims sahi rakhna |
| Syntax yaad dilana (`Collectors.groupingBy`, `java.time`) | Thread-safety, money, time zones jaise "subtle" areas |

::: interview
Interviewer ke liye sawaal ye nahi hota ki code AI ne likha ya tumne; sawaal ye hota hai ki tumne use samjha aur verify kiya ya nahi. Agar tum AI ka code accept karke bhi bata sako ki ye kyun sahi hai, kaunsa edge case check kiya aur kaunsa test chalaya, toh AI ka use plus point hai. Agar tum explain nahi kar paaye, toh wahi code minus point ban jaata hai.
:::

## Plan first, prompt second

Sabse common galti: repo khula, task padha, aur pehla kaam AI chat mein "solve this" likhna. Isse teen nuksaan: AI ko context kam milta hai toh jawab generic aata hai, tumhe khud samajh nahi aata ki kya badla, aur interviewer ke notes mein "jumped to prompting without reading the code" aa jaata hai.

Pehle 5–10 minute AI ke bina: task padho, tests padho, entry point se flow trace karo ([ai-02](#/topic/ai-02) ka method). Phir ek chhota plan likho, preferably ek comment ya scratch file mein, jo interviewer bhi dekh sake.

### Task ko todo

Multi-part task (bug fix → feature → optimize) ko har part mein 3–5 chhote steps mein todo. Har step itna chhota ho ki ek narrow prompt ya 10 line ka khud ka edit ho. Example, ek inventory repo ke liye:

```text
PLAN (written before any prompt)
Part 1  failing test: reserve_rejectsWhenStockInsufficient
  1. Run TestMain, read the exact failure (expected/actual).
  2. Trace InventoryService.reserve -> StockRepository.available. (me)
  3. Hypothesis: comparison uses > instead of >= at the exact limit. (me)
  4. Fix + rerun all tests. Fix is one line, so no AI.
Part 2  feature: reservations expire after 15 minutes
  1. Decide the design: expiresAt on Reservation, injected Clock. (me)
  2. Ask AI for the Reservation changes + one method, as a diff. (AI)
  3. Ask AI for 3 edge-case tests: exactly at expiry, before, after. (AI, I review)
Part 3  optimize: listLowStock is slow
  1. Find the hot loop and say its complexity aloud. (me)
  2. Ask AI for alternatives with trade-offs, pick one. (AI + me)
  3. Rerun tests, add a large-input timing sanity check. (me)
```

Is plan ke do faayde: tumhe pata hai ki har prompt kis step ke liye hai, aur interviewer ko pehle 10 minute mein hi dikh jaata hai ki tum problem samajh chuke ho.

### Kya AI ko doge, kya khud karoge

| Kaam | Kaun | Kyun |
|---|---|---|
| Task aur tests padhna, flow trace karna | Tum | Ye hi grade ho raha hai; AI ka summary galat ho toh poora round galat direction mein |
| Bug ki hypothesis banana | Tum (AI se second opinion le sakte ho) | Hypothesis tumhari reasoning dikhati hai |
| Design decision (kaunsi class, kaunsa field, interface ya nahi) | Tum | AI aksar over-engineer ya under-engineer karta hai |
| Ek clearly specified method likhna | AI | Tez typing, tum review karoge |
| Boilerplate: record, enum, test scaffolding | AI | Kam risk, time bachta hai |
| Edge-case test ideas | AI + tum | AI list deta hai, tum chunte ho aur missing jodte ho |
| One-line fix jo tumhe pata hai | Tum | Prompt likhne mein zyada time lagega |
| Final verify: diff padhna, tests chalana | Tum, hamesha | Ye delegate nahi hota |

### Time budget

60 minute ke 3-part round ka rough budget:

| Minute | Kaam |
|---|---|
| 0–10 | Task + tests + entry point padhna, plan likhna, interviewer se 1–2 clarifying sawaal |
| 10–25 | Part 1: reproduce, hypothesis, fix, saare tests chalao |
| 25–45 | Part 2: design bolo, AI se narrow chunks, har chunk verify, naye tests |
| 45–55 | Part 3: bottleneck pehchano, alternatives, implement, tests |
| 55–60 | Summary: kya kiya, kya verify kiya, kya baaki hai |

Agar kisi part pe 5 minute se zyada atke ho aur AI ke saath loop chal raha hai, toh ruk ke interviewer ko bolo kya try kiya aur kya hypothesis hai. Atakna problem nahi, chup-chaap atakna problem hai.

## Narrow prompt ki anatomy

Narrow prompt ke chaar hisse hote hain. Yaad rakhne ke liye: **Context, Task, Output, Constraints.**

| Hissa | Kya likhna hai | Example |
|---|---|---|
| **Context** | Relevant files/classes (paste ya naam), kya already pata hai, test failure | "`InventoryService.reserve` (below) and `StockRepository` interface. Test X fails with expected 0, actual 5." |
| **Task** | Ek exact kaam, ek verb | "Find why", "write the method", "list 3 test cases" |
| **Output format** | Kis shape mein jawab chahiye | "Only the changed method", "a unified diff", "3 test cases as methods for TestMain", "max 5 bullet points" |
| **Constraints** | Jo cheezein nahi badalni | "Java 17, no new dependencies, keep the public API, don't touch other files, use the injected Clock" |

Template jo almost har jagah chalta hai:

```text
Context: <files/classes involved, pasted or named>. <What I already know: the failure, the flow>.
Task: <one concrete thing>.
Output: <only the changed method | a unified diff | N test cases | an explanation in N bullets>.
Constraints: Java <version>, plain JDK, no new dependencies, keep public signatures,
do not change other files. <Domain rules: BigDecimal for money, injected Clock for time>.
If something is ambiguous, ask me instead of guessing.
```

Last line underrated hai. Bahut se assistants ambiguity pe guess karte hain; explicitly bolne se aksar wo sawaal poochte hain ya assumption likh dete hain, jo verify karna aasaan hai.

::: tip
Output format sabse bada lever hai. "Only the changed method" ya "a unified diff" maangne se jawab chhota aata hai, padhna aasaan hota hai, aur AI ke paas poori class "clean up" karne ka mauka nahi rehta. Lamba jawab = lamba review = zyada chhupe hue changes.
:::

Ab paanch common kaamon ke liye bad vs good prompts.

### 1. Code samjhana

```text
BAD
Explain this codebase.
```

```text
GOOD
Context: I'm reading OrderService.placeOrder (pasted below) and the classes it calls:
PricingEngine and InventoryClient.
Task: Explain the flow of placeOrder step by step, in at most 6 bullets.
For each step name the method and what state it changes.
Also list any place where an exception can leave the order half-created.
Output: bullets only, no code.
```

Bad prompt pe AI poore repo ka generic summary deta hai ("this is a service layer that handles orders..."), jo tum file names se khud bata sakte the. Good prompt ek specific flow pe focus karta hai, aur "half-created order" wala sawaal ek real risk dhoondhne ko bolta hai. Aur dhyan do: AI ka explanation bhi verify karo. Ek bullet ko code mein jaake check karo; agar ek galat nikla toh baaki pe bhi shak karo.

### 2. Failing test se bug dhoondhna

```text
BAD
The tests are failing, fix it.
```

```text
GOOD
Context: TestMain.reserve_rejectsWhenStockInsufficient fails:
  expected: IllegalStateException
  actual:   reservation created, remaining stock = -1
Relevant code: InventoryService.reserve and StockRepository.available (pasted below).
I think the check at the exact limit is wrong, but I'm not sure.
Task: Find the root cause. Explain it in 2-3 sentences before suggesting any fix.
Output: the explanation, then only the changed lines as a unified diff.
Constraints: do not change the test, do not change public method signatures.
```

Teen cheezein farak laati hain: **exact failure** (expected vs actual, copy-paste, paraphrase nahi), **apni hypothesis** (AI ko direction milti hai aur tumhari reasoning interviewer ko dikhti hai), aur **"explain before fix"** (agar explanation galat hai toh fix bhi galat hoga, aur ye tum code padhne se pehle hi pakad loge). "Do not change the test" isliye zaroori hai kyunki AI kabhi-kabhi test ko hi "fix" kar deta hai taaki wo pass ho jaaye.

### 3. Feature likhna

```text
BAD
Add reservation expiry to the app.
```

```text
GOOD
Context: Reservation is a record (pasted). InventoryService holds reservations in a
ConcurrentHashMap<String, Reservation> and already has an injected java.time.Clock.
Task: Reservations expire 15 minutes after creation. Expired reservations must not count
against available stock. Add:
  1. an expiresAt field to Reservation,
  2. a method boolean isExpired(Instant now) on Reservation,
  3. use it inside InventoryService.available(sku).
Output: a unified diff for Reservation.java and InventoryService.java only.
Constraints: Java 17, no new dependencies, keep existing public method signatures,
use the injected Clock (never Instant.now()), expiry is exclusive: at exactly
createdAt + 15 min the reservation is expired.
```

Design decision (field kahan, method kahan, Clock se time) **tumne** liya; AI sirf typing kar raha hai. Boundary rule ("exactly 15 min pe expired") tumne explicitly likha, kyunki ye wahi jagah hai jahan AI `isAfter` aur `!isBefore` mein galti karta hai.

### 4. Tests likhna

```text
BAD
Write tests for this.
```

```text
GOOD
Context: Reservation.isExpired(Instant now) (pasted). Tests live in TestMain and use
the helper check(String name, boolean condition). No JUnit.
Task: Write 3 test methods: one minute before expiry, exactly at expiry, one minute after.
Use a fixed Instant, not the system clock.
Output: only the 3 methods, in the same style as the existing tests in TestMain.
Then list 2 more edge cases you would add, as one line each, no code.
```

"No JUnit" aur "same style" bolna zaroori hai; warna AI `@Test` aur `assertEquals` laayega jo is repo mein compile hi nahi hoga. "List 2 more edge cases, no code" se tumhe ideas milte hain bina review ka bojh badhaye.

### 5. Optimize karna

```text
BAD
Make this faster.
```

```text
GOOD
Context: ReportService.listLowStock (pasted) is called with 200k SKUs and takes seconds.
For each SKU it calls reservations.stream().filter(r -> r.sku().equals(sku)), so I think
it is O(SKUs x reservations).
Task: Suggest 2 alternatives that reduce it to roughly O(SKUs + reservations), with the
trade-off of each (memory, code change, thread-safety).
Output: the 2 options as short bullets first. No code until I pick one.
Constraints: results and ordering must stay exactly the same; keep the public API.
```

Optimize prompt mein **apna complexity analysis** daalo (AI ko sahi bottleneck pe lagata hai), **alternatives pehle, code baad mein** (tum choose karte ho, interviewer ko trade-off discussion milta hai), aur **"results and ordering must stay the same"** (optimization ka sabse common side effect: order badal gaya, `HashMap` aa gaya).

## Har suggestion verify karo

AI ka code PR ki tarah treat karo jo kisi naye junior ne bheja hai. Accept karne se pehle ye checklist, har baar:

| Step | Kya karna hai | Kya pakadta hai |
|---|---|---|
| 1. **Diff line by line padho** | Har badli line ke liye bolo "ye kyun" | Extra changes, renamed methods, deleted checks |
| 2. **Scope check** | Sirf wahi files/methods badle jo maange the? | Over-broad refactor, test ka "fix" |
| 3. **Compile** | Imports, method names, signatures sach mein exist karte hain? Java version? | Hallucinated APIs, galat signature, missing import |
| 4. **Tests chalao** | Poora suite, sirf naya test nahi | Regression doosri jagah |
| 5. **Ek edge-case test jodo** | Empty, single, exact boundary, null, max | Wo case jo visible test cover nahi karta |
| 6. **Claims check karo** | "O(n)", "thread-safe", "handles null" ko code se verify | Confident par galat claims |
| 7. **Explain kar sakte ho?** | Interviewer ko 2 line mein bata sakte ho ye kaise kaam karta hai? | Code jo tum samajhte hi nahi |

Pura loop chhota diagram mein:

```mermaid
flowchart LR
    A["Plan the step"] --> B["Narrow prompt"]
    B --> C["Read the diff"]
    C -->|"looks wrong"| B
    C --> D["Compile and run tests"]
    D -->|fail| E["Feed back the exact failure"]
    E --> B
    D -->|pass| F["Add an edge-case test"]
    F -->|fail| E
    F -->|pass| G["Explain it aloud, next step"]
```

### Demo: visible test pass, edge case fail

Task tha: "page N (1-based) of a list, `size` items per page". Repo mein sirf ek test tha: 10 items, page 2, size 3 → `[4, 5, 6]`. AI ka jawab do line ka tha aur wo test pass ho gaya. Ab checklist ka step 5: last partial page, past-the-end page, empty list. Neeche dono versions same mini test harness pe:

```java run
import java.util.ArrayList;
import java.util.List;
import java.util.function.Supplier;

public class Main {
    // What the AI suggested for "return page N (1-based) of the list, `size` items per page".
    static <T> List<T> pageAi(List<T> items, int page, int size) {
        int from = (page - 1) * size;
        return items.subList(from, from + size);
    }

    // Corrected: validate input, clamp the end, return an empty page past the last one.
    static <T> List<T> pageFixed(List<T> items, int page, int size) {
        if (page < 1 || size < 1) {
            throw new IllegalArgumentException("page and size must be >= 1");
        }
        long from = (long) (page - 1) * size;              // long: page * size can overflow int
        if (from >= items.size()) {
            return List.of();
        }
        int to = (int) Math.min(items.size(), from + size);
        return new ArrayList<>(items.subList((int) from, to)); // copy: subList is a view
    }

    static void check(String name, Supplier<Object> call, String expected) {
        String actual;
        try {
            actual = String.valueOf(call.get());
        } catch (RuntimeException e) {
            actual = e.getClass().getSimpleName();
        }
        String verdict = actual.equals(expected) ? "PASS" : "FAIL";
        System.out.printf("  %-4s %-24s expected=%s actual=%s%n", verdict, name, expected, actual);
    }

    public static void main(String[] args) {
        List<Integer> ten = List.of(1, 2, 3, 4, 5, 6, 7, 8, 9, 10);

        System.out.println("AI version");
        check("visible: page 2", () -> pageAi(ten, 2, 3), "[4, 5, 6]");
        check("edge: last partial page", () -> pageAi(ten, 4, 3), "[10]");
        check("edge: past the end", () -> pageAi(ten, 5, 3), "[]");
        check("edge: empty list", () -> pageAi(List.of(), 1, 3), "[]");

        System.out.println("Fixed version");
        check("visible: page 2", () -> pageFixed(ten, 2, 3), "[4, 5, 6]");
        check("edge: last partial page", () -> pageFixed(ten, 4, 3), "[10]");
        check("edge: past the end", () -> pageFixed(ten, 5, 3), "[]");
        check("edge: empty list", () -> pageFixed(List.of(), 1, 3), "[]");
        check("edge: page 0", () -> pageFixed(ten, 0, 3), "IllegalArgumentException");
    }
}
```

```output
AI version
  PASS visible: page 2          expected=[4, 5, 6] actual=[4, 5, 6]
  FAIL edge: last partial page  expected=[10] actual=IndexOutOfBoundsException
  FAIL edge: past the end       expected=[] actual=IndexOutOfBoundsException
  FAIL edge: empty list         expected=[] actual=IndexOutOfBoundsException
Fixed version
  PASS visible: page 2          expected=[4, 5, 6] actual=[4, 5, 6]
  PASS edge: last partial page  expected=[10] actual=[10]
  PASS edge: past the end       expected=[] actual=[]
  PASS edge: empty list         expected=[] actual=[]
  PASS edge: page 0             expected=IllegalArgumentException actual=IllegalArgumentException
```

Visible test dono pe PASS hai. AI version teen edge cases pe `IndexOutOfBoundsException` deta hai, kyunki `subList(from, from + size)` maan leta hai ki har page poora bhara hai. Fixed version end ko `Math.min` se clamp karta hai, past-the-end pe khaali list deta hai, `page`/`size` validate karta hai, `long` mein multiply karta hai (bade page number pe `int` overflow), aur `subList` ka copy return karta hai (view return karne se caller ka modification original list ko badal deta). Interviewer ko yahi bolo: "Visible test pass hai, par ye happy path hai. Main last partial page ka test jod raha hoon kyunki `subList` ki end bound yahan risky hai."

::: tip
Run karne se pehle prediction bolo: "Page 4 pe `subList(9, 12)` banega aur list mein 10 hi hain, toh mujhe exception expect hai." Prediction sahi nikla toh tumhari understanding dikhi; galat nikla toh tumne kuch naya seekha, aur wo bhi interviewer ke saamne honestly.
:::

### Complexity claims bhi verify karo

AI ka comment "O(n), single pass" bahut baar galat hota hai, kyunki loop ek hai par loop ke andar ka call linear hai:

```java
import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;

class DuplicateFinder {
    // AI: "O(n), single pass over the ids."
    // Wrong: ArrayList.contains is O(n), so the whole method is O(n^2).
    static List<String> duplicatesAi(List<String> ids) {
        List<String> seen = new ArrayList<>();
        List<String> dups = new ArrayList<>();
        for (String id : ids) {
            if (seen.contains(id)) {
                dups.add(id);
            } else {
                seen.add(id);
            }
        }
        return dups;
    }

    // Really O(n) expected: HashSet lookups are O(1) on average.
    // LinkedHashSet keeps first-seen order and reports each duplicate once.
    static List<String> duplicates(List<String> ids) {
        Set<String> seen = new HashSet<>();
        Set<String> dups = new LinkedHashSet<>();
        for (String id : ids) {
            if (!seen.add(id)) {
                dups.add(id);
            }
        }
        return new ArrayList<>(dups);
    }
}
```

Dhyan do, fixed version ne ek aur cheez chupke se badli: AI version ek id teen baar aaye toh use do baar report karta hai, fixed version ek baar. Ye behaviour change hai. Accha ho ya bura, **bolo aur confirm karo**: "Main duplicates ko ek baar report kar raha hoon; agar har repeat chahiye toh `List` hi rakhunga." Optimize karte waqt behaviour chupke se badalna bhi "almost right" ka ek type hai.

Complexity verify karne ke liye loop ke andar ke har call ka cost pucho: `List.contains`, `List.remove(Object)`, `String +=` loop mein, `stream().filter()` loop ke andar, `indexOf`, `sort` loop ke andar. Ye sab linear ya usse zyada hain.

## "Almost right" AI output ka catalogue

AI ka sabse khatarnaak output galat code nahi hai (wo compile nahi hota ya test fail hota hai, toh turant pakda jaata hai). Khatarnaak hai **almost right** code: compile hota hai, visible tests pass karta hai, padhne mein saaf lagta hai, aur ek boundary pe, ek concurrent call pe, ya ek naye input pe toot jaata hai. Ye catalogue yaad rakho; review karte waqt in pe nazar seedhe jaani chahiye.

| # | Pattern | Kaise pakdoge | Fix ki disha |
|---|---|---|---|
| 1 | Boundary pe off-by-one (`<` vs `<=`, `subList` end, last element) | Exact limit, empty, single element ka test | Boundary rule likho, us pe test |
| 2 | `equals` bina `hashCode` (ya ulta) | Object `HashSet`/`HashMap` key mein jaata hai? | `record`, ya dono saath generate |
| 3 | Iterate karte hue collection mutate | for-each ke andar `remove`/`add` | `removeIf`, `Iterator.remove`, nayi list |
| 4 | Paise ke liye `double` | Money field `double`/`float` | `BigDecimal` (String constructor), ya `long` paise |
| 5 | Exception swallow karna | `catch (Exception e)` + default return ya khaali block | Specific exception, rethrow/wrap, ya domain error |
| 6 | Method jo exist nahi karta ya galat signature | Compile karo; Java version dekho | Asli API dhoondo (IDE autocomplete, Javadoc) |
| 7 | Hallucinated library calls | Naye `import` jo repo mein nahi hain | Plain JDK equivalent |
| 8 | Jhoothe thread-safety claims | `get` phir `put`, `containsKey` phir `put` | `merge`, `compute`, `computeIfAbsent`, lock |
| 9 | Behaviour change jo tests cover nahi karte | Old vs new ko extra inputs pe chalao | Pehle behaviour pin karo, phir refactor |
| 10 | Over-broad refactor | Diff maange se bada hai, naye renames | Revert, sirf maanga hua change |

Pattern 1 upar ke pagination demo mein dekh liya. Ab baaki.

### 2, 3, 4: ek chhoti gallery

Ye teen (plus ek bonus) aise hain jo AI bahut confidently likhta hai. Har section mein AI version aur fixed version same input pe:

```java run
import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.ConcurrentModificationException;
import java.util.HashSet;
import java.util.List;
import java.util.Objects;
import java.util.Set;

public class Main {
    // 1. AI: "remove the even numbers" with remove() inside a for-each loop.
    static List<Integer> removeEvensAi(List<Integer> input) {
        List<Integer> list = new ArrayList<>(input);
        for (Integer x : list) {
            if (x % 2 == 0) {
                list.remove(x);
            }
        }
        return list;
    }

    static List<Integer> removeEvensFixed(List<Integer> input) {
        List<Integer> list = new ArrayList<>(input);
        list.removeIf(x -> x % 2 == 0);
        return list;
    }

    // 2. AI added equals() to a key class but "forgot" hashCode().
    static final class SkuAi {
        final String code;
        SkuAi(String code) { this.code = code; }
        @Override public boolean equals(Object o) {
            return o instanceof SkuAi other && code.equals(other.code);
        }
    }

    // Fixed: a record gets equals() and hashCode() from the same fields.
    record Sku(String code) {
        Sku {
            Objects.requireNonNull(code, "code");
        }
    }

    public static void main(String[] args) {
        System.out.println("-- 1. remove while iterating");
        System.out.println("AI    [1, 2, 3]    -> " + removeEvensAi(List.of(1, 2, 3)));
        try {
            System.out.println("AI    [1, 2, 3, 4] -> " + removeEvensAi(List.of(1, 2, 3, 4)));
        } catch (ConcurrentModificationException e) {
            System.out.println("AI    [1, 2, 3, 4] -> ConcurrentModificationException");
        }
        System.out.println("Fixed [1, 2, 3, 4] -> " + removeEvensFixed(List.of(1, 2, 3, 4)));

        System.out.println("-- 2. equals without hashCode");
        Set<SkuAi> seenAi = new HashSet<>();
        seenAi.add(new SkuAi("A-1"));
        System.out.println("AI    equals=" + new SkuAi("A-1").equals(new SkuAi("A-1"))
                + " contains=" + seenAi.contains(new SkuAi("A-1")));
        Set<Sku> seen = new HashSet<>();
        seen.add(new Sku("A-1"));
        System.out.println("Fixed equals=" + new Sku("A-1").equals(new Sku("A-1"))
                + " contains=" + seen.contains(new Sku("A-1")));

        System.out.println("-- 3. double for money");
        double total = 0;
        for (int i = 0; i < 10; i++) {
            total += 0.10;
        }
        System.out.println("AI    10 x 0.10 = " + total + ", equals 1.00? " + (total == 1.00));
        BigDecimal exact = BigDecimal.ZERO;
        for (int i = 0; i < 10; i++) {
            exact = exact.add(new BigDecimal("0.10"));
        }
        System.out.println("Fixed 10 x 0.10 = " + exact + ", equals 1.00? "
                + (exact.compareTo(new BigDecimal("1.00")) == 0));

        System.out.println("-- 4. Arrays.asList on an int[]");
        int[] stock = {3, 1, 2};
        System.out.println("AI    contains 3? " + Arrays.asList(stock).contains(3)
                + " (size " + Arrays.asList(stock).size() + ")");
        System.out.println("Fixed contains 3? " + Arrays.stream(stock).anyMatch(v -> v == 3));
    }
}
```

```output
-- 1. remove while iterating
AI    [1, 2, 3]    -> [1, 3]
AI    [1, 2, 3, 4] -> ConcurrentModificationException
Fixed [1, 2, 3, 4] -> [1, 3]
-- 2. equals without hashCode
AI    equals=true contains=false
Fixed equals=true contains=true
-- 3. double for money
AI    10 x 0.10 = 0.9999999999999999, equals 1.00? false
Fixed 10 x 0.10 = 1.00, equals 1.00? true
-- 4. Arrays.asList on an int[]
AI    contains 3? false (size 1)
Fixed contains 3? true
```

- **Remove while iterating**: sabse sneaky part ye hai ki `[1, 2, 3]` pe AI version **sahi jawab deta hai** aur koi exception nahi aata. Second-last element hatne ke baad iterator ka cursor list ke size ke barabar ho jaata hai, `hasNext()` false deta hai, aur loop chupchaap khatam. Agar visible test sirf yahi input use karta, toh code "pass" tha. `[1, 2, 3, 4]` pe `ConcurrentModificationException`. Fix: `removeIf`.
- **equals bina hashCode**: `equals` true deta hai, par `HashSet.contains` false, kyunki `HashSet` pehle `hashCode` se bucket dhoondhta hai aur default `hashCode` identity-based hai. Ye bug tab dikhta hai jab koi object key ban jaaye, jo aksar baad ke part mein hota hai. Value class ke liye `record` lo; equals aur hashCode dono same fields se milte hain.
- **double for money**: `0.10` binary mein exactly represent nahi hota, toh 10 baar jodne pe `0.9999999999999999`. `BigDecimal` String constructor se exact hai, aur compare `compareTo` se karo (`equals` scale bhi compare karta hai: `1.0` aur `1.00` equal nahi). Detail ke liye [mc-02](#/topic/mc-02).
- **Bonus, `Arrays.asList(int[])`**: compile hota hai, par `List<int[]>` banata hai jisme ek element hai (poora array). `contains(3)` false. AI ye primitive arrays pe aksar likhta hai.

### 5. Exception swallow karna

Failing test ko "fix" karne ka AI ka favourite shortcut: exception pakdo aur default return kar do. Test (jo sirf "crash nahi hona chahiye" check karta hai) pass ho jaata hai, aur asli failure gaayab:

```java
import java.io.IOException;
import java.io.UncheckedIOException;
import java.math.BigDecimal;

class PriceService {
    interface PriceClient {
        BigDecimal fetch(String sku) throws IOException;
    }

    private final PriceClient client;

    PriceService(PriceClient client) {
        this.client = client;
    }

    // AI's fix for "priceFor throws when the price server is down":
    // catches everything and pretends the item is free.
    BigDecimal priceForAi(String sku) {
        try {
            return client.fetch(sku);
        } catch (Exception e) {
            return BigDecimal.ZERO;
        }
    }

    // Better: catch only what you expect, keep the cause, let the caller decide.
    BigDecimal priceFor(String sku) {
        try {
            return client.fetch(sku);
        } catch (IOException e) {
            throw new UncheckedIOException("price lookup failed for " + sku, e);
        }
    }
}
```

`BigDecimal.ZERO` return karne ka matlab: price server down hua aur cart mein item free ho gaya. `catch (Exception e)` `NullPointerException` jaise programming bugs bhi chhupa deta hai. Review mein jab bhi `catch (Exception` ya khaali `catch` dikhe, ruk ke pucho: "is failure pe business kya chahta hai?" Kabhi default value sahi hoti hai (jaise optional recommendation), par wo decision tumhara hai, AI ka nahi, aur usse bolna padta hai.

### 6 aur 7. Jo API exist hi nahi karti

AI kabhi-kabhi aisi methods likhta hai jo **honi chahiye thi** par hain nahi, ya kisi library ki method JDK ke naam se, ya sahi method galat argument order mein. Ye sab neeche compile nahi hote (isliye `nocheck`):

```java nocheck
// None of these compile in a plain-JDK repo.
LocalDate due = created.plusBusinessDays(3);                 // no such method on LocalDate
Map<String, Long> m = words.stream().collect(Collectors.toSortedMap());  // no such collector
String csv = String.join(names, ",");                        // real order: String.join(",", names)
boolean blank = StringUtils.isBlank(name);                   // Apache Commons, not in the JDK
ImmutableList<String> ids = ImmutableList.of("a", "b");      // Guava, not in the JDK
Optional<User> u = repo.findById(id).orElseEmpty();          // invented Optional method
```

Inhe pakadna aasaan hai agar tum **compile karte ho**: IDE turant laal kar deta hai. Do subtle cases bache:

- **Java version**: `list.getLast()` Java 21 (SequencedCollection) mein aaya, `Thread.ofVirtual()` Java 21 mein, `String.isBlank()` Java 11 mein, `Stream.toList()` Java 16 mein. Repo Java 17 pe hai toh `getLast()` compile nahi hoga, chahe AI kitna bhi confident ho. Isliye prompt ke constraints mein Java version likho.
- **Naye imports**: practice repos (aur bahut se real round repos) plain JDK hain, koi Maven/Gradle nahi. AI ka diff agar `import org.apache...` ya `import com.google.common...` laaye, toh wo dependency hai hi nahi. Diff padhte waqt **imports pehle dekho**.

Sahi replacements: `plusBusinessDays` ke liye apna loop ya `BusinessCalendar` ([mc-02](#/topic/mc-02)), sorted map ke liye `Collectors.groupingBy(f, TreeMap::new, Collectors.counting())`, `StringUtils.isBlank(s)` ke liye `s == null || s.isBlank()`, `ImmutableList.of` ke liye `List.of`.

### 8. "Ye thread-safe hai kyunki ConcurrentHashMap hai"

Ye claim AI se bahut sunoge, aur aadha sach hai. `ConcurrentHashMap` ka **har single call** atomic hai. Par do calls milke (`get` phir `put`, ya `containsKey` phir `put`) atomic nahi hain: beech mein doosra thread aa sakta hai. Ye check-then-act race hai. Real threads ka output har run mein alag hoga, isliye neeche bad interleaving ko haath se replay kiya hai (deterministic), aur fixed version real threads ke saath chalaya hai:

```java run
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

public class Main {
    // AI: "This is thread-safe because it uses ConcurrentHashMap."
    // Each call is atomic, but get + put together is a check-then-act race.
    static final class HitCounterAi {
        final Map<String, Integer> hits = new ConcurrentHashMap<>();

        void record(String path) {
            Integer old = hits.get(path);                       // step 1: read
            hits.put(path, old == null ? 1 : old + 1);          // step 2: write
        }
    }

    // Fixed: one atomic read-modify-write per call.
    static final class HitCounter {
        final Map<String, Integer> hits = new ConcurrentHashMap<>();

        void record(String path) {
            hits.merge(path, 1, Integer::sum);
        }
    }

    public static void main(String[] args) throws InterruptedException {
        // Replay the bad interleaving by hand, so the output is deterministic.
        Map<String, Integer> hits = new ConcurrentHashMap<>();
        hits.put("/home", 5);
        Integer readByA = hits.get("/home");                    // thread A reads 5
        Integer readByB = hits.get("/home");                    // thread B reads 5
        hits.put("/home", readByA + 1);                         // A writes 6
        hits.put("/home", readByB + 1);                         // B writes 6, A's hit is lost
        System.out.println("Replayed interleaving: 2 hits on 5 -> " + hits.get("/home") + " (expected 7)");

        // The fixed counter under real threads: the total is always exact.
        HitCounter counter = new HitCounter();
        List<Thread> threads = new ArrayList<>();
        for (int t = 0; t < 8; t++) {
            Thread th = new Thread(() -> {
                for (int i = 0; i < 10_000; i++) {
                    counter.record("/home");
                }
            });
            threads.add(th);
            th.start();
        }
        for (Thread th : threads) {
            th.join();
        }
        System.out.println("merge() with 8 threads x 10000 hits -> " + counter.hits.get("/home"));
    }
}
```

```output
Replayed interleaving: 2 hits on 5 -> 6 (expected 7)
merge() with 8 threads x 10000 hits -> 80000
```

Dono threads ne 5 padha, dono ne 6 likha, ek hit gaayab. `merge(key, 1, Integer::sum)` read-modify-write ko ek atomic operation bana deta hai, toh 8 threads × 10,000 = exactly 80,000. Same family ke aur fixes: `computeIfAbsent` (lazy create), `compute` (complex update), `putIfAbsent` (sirf pehli baar), aur jab ek se zyada fields/maps ek saath badalne hon toh ek lock ya `synchronized` method. Interviewer ko bolo: "Har call atomic hai, par ye do calls ka sequence hai; main isse `merge` mein badal raha hoon." Concurrency ki poori kahani [mt-09](#/topic/mt-09) (concurrent collections) aur [mc-04](#/topic/mc-04) ke review examples mein hai.

### 9. Behaviour change jo tests cover nahi karte

"Clean up this method" ya "simplify this" bolne pe AI behaviour badal deta hai, aur tests pass rehte hain kyunki tests ne wo behaviour pin hi nahi kiya tha. Isko pakadne ka tareeka: **differential check**. Purane aur naye version ko same inputs pe chalao, aur inputs mein wo cases daalo jo tests mein nahi hain:

```java run
import java.util.Arrays;
import java.util.List;
import java.util.Objects;
import java.util.function.Function;

public class Main {
    // Original code in the repo. Tests only cover "5" and "-2".
    static int parseQuantityOld(String raw) {
        if (raw == null || raw.isBlank()) {
            return 0;                                   // empty form field means "none"
        }
        int q = Integer.parseInt(raw.trim());
        return Math.max(q, 0);                          // negative input is clamped to 0
    }

    // AI "cleanup": shorter, and the two visible tests still pass.
    static int parseQuantityAi(String raw) {
        return Math.max(Integer.parseInt(raw.strip()), 0);
    }

    static String outcome(Function<String, Integer> f, String input) {
        try {
            return String.valueOf(f.apply(input));
        } catch (RuntimeException e) {
            return e.getClass().getSimpleName();
        }
    }

    public static void main(String[] args) {
        // Differential check: run old and new on the same inputs, including ones no test covers.
        List<String> inputs = Arrays.asList("5", "-2", " 7 ", "", "   ", null, "abc");
        int diffs = 0;
        for (String in : inputs) {
            String before = outcome(Main::parseQuantityOld, in);
            String after = outcome(Main::parseQuantityAi, in);
            boolean same = Objects.equals(before, after);
            if (!same) {
                diffs++;
            }
            String shown = in == null ? "null" : "\"" + in + "\"";
            System.out.printf("%-6s %-7s old=%-21s new=%s%n", same ? "SAME" : "DIFF", shown, before, after);
        }
        System.out.println(diffs + " behaviour change(s) the tests did not catch");
    }
}
```

```output
SAME   "5"     old=5                     new=5
SAME   "-2"    old=0                     new=0
SAME   " 7 "   old=7                     new=7
DIFF   ""      old=0                     new=NumberFormatException
DIFF   "   "   old=0                     new=NumberFormatException
DIFF   null    old=0                     new=NullPointerException
SAME   "abc"   old=NumberFormatException new=NumberFormatException
3 behaviour change(s) the tests did not catch
```

Dono visible tests (`"5"` aur `"-2"`) SAME hain, toh test suite green rehta. Par blank aur null input pe purana code 0 deta tha (form ka khaali field = "kuch nahi") aur naya crash karta hai. Teen behaviour changes, zero failing tests. Accept karne se pehle ya toh in cases ke tests jodo (behaviour pin karo), ya interviewer se confirm karo ki naya behaviour chahiye. Ye wahi "characterization test" idea hai jo [mc-04](#/topic/mc-04) ke extend section mein hai.

### 10. Over-broad refactor

Tumne ek method ka bug fix maanga, AI ne poori class wapas di: fix ke saath methods rename, loops streams mein badle, ek naya interface, aur formatting change. Diff aisa dikhta hai:

```text
You asked: fix the off-by-one in InventoryService.available(sku).

AI returned (diff summary):
  M InventoryService.java   +84 -61
    - renamed reserve(...) -> createReservation(...)      <- public API change
    - available(): fixed >= (the actual fix, 1 line)
    - replaced 3 for-loops with streams
    - extracted interface StockPolicy + DefaultStockPolicy
    - removed the null check in release(...)              <- behaviour change
  M TestMain.java           +6 -2                          <- you did not ask for this
```

84 lines ka diff, jisme 1 line asli fix hai. Isme rename se baaki files toot sakti hain, ek null check gaayab hai, aur test file badli hai. Sahi response: **reject karo aur narrow karo.**

```text
Please revert everything except the fix in available(). Give me only that method,
with the change marked. Do not rename anything and do not touch TestMain.
```

Ya simply: diff se sirf wo ek line khud apply karo. Interviewer ko bolo: "AI ne bahut kuch badla; main sirf asli fix le raha hoon taaki review chhota rahe aur public API same rahe." Ye sentence ek strong signal hai: tum scope control kar rahe ho.

::: warn
Tests ko kabhi "fix" mat hone do jab tak tum ye decide na karo ki test galat tha. AI aksar expected value badal deta hai ya assertion hata deta hai taaki suite green ho jaaye. Diff mein test file dikhe toh pehle wahi padho.
:::

## Kab AI use NAHI karna

AI round mein AI use karna zaroori nahi, aur har jagah use karna achha signal bhi nahi. Interviewer judgment dekh raha hai: kab tool uthana hai aur kab haath se kar dena hai.

| Situation | AI kyun nahi | Kya karo |
|---|---|---|
| **Chhota edit** (ek `>` ko `>=`, ek rename, ek missing `return`) | Prompt likhna + jawab padhna edit se zyada time leta hai | Khud karo, bolo kya badla, tests chalao |
| **Fix tumhe pehle se pata hai** | AI ka alag fix tumhe confuse karega, review ka kaam badhega | Khud likho; chaho toh AI se sirf "is fix mein koi edge case miss ho raha hai?" poocho |
| **Context paste karne ke liye bahut bada hai** (poora flow 8 files mein) | AI aadha context dekh ke confident galat jawab dega | Pehle khud trace karo, phir sirf 1–2 relevant methods ke saath narrow sawaal |
| **AI loop mein hai** (2 tries ke baad bhi same galti, ya fix A todta hai B) | Teesri try usually wahi cheez phir se | Ruko, khud padho, hypothesis banao; ya naya chat, chhota context |
| **Task ka core reasoning hi grade ho raha hai** (bug ka root cause, design choice) | Agar AI ne socha toh interviewer ko tumhari soch nahi dikhi | Pehle apni hypothesis bolo, AI ko second opinion ke liye use karo |
| **Interviewer ne kaha "ye part bina AI ke karo"** | Seedha instruction hai | Bina behas, khud karo |

::: interview
"Main yahan AI use nahi kar raha kyunki fix ek line ka hai aur mujhe pata hai" ek perfectly achha sentence hai. AI round ka matlab ye nahi ki har line AI se aaye. Agar interviewer pooche "yahan AI kyun nahi use kiya?", toh sahi jawab ek short reason hai, apology nahi.
:::

### "Looping" ko pehchano

Loop ke signs: AI wahi fix thode alag shabdon mein phir de raha hai; ek test theek hota hai toh doosra tootta hai; har jawab "I apologize, here's the corrected version" se shuru hota hai aur code mein phir wahi pattern hai. **Do tries ka rule** rakho: do baar precise feedback dene ke baad bhi galat hai, toh AI band karo aur khud debug karo ([ai-04](#/topic/ai-04) ka reproduce → isolate → hypothesis method). Aksar problem ye hoti hai ki AI ke paas ek zaroori file ya fact hai hi nahi, jo tum khud padh ke 2 minute mein pakad lete ho.

## Iterate karna: feedback loop

Pehla jawab rarely perfect hota hai. Farak isse padta hai ki tum doosra prompt kaisa likhte ho.

### Test failure precisely feed karo

```text
BAD
Still not working.
```

```text
GOOD
Your change compiles, but TestMain now fails 1 of 14:
  reserve_allowsExactlyAvailableQuantity
  expected: reservation created, remaining = 0
  actual:   IllegalStateException("insufficient stock: requested 5, available 5")
So requesting exactly the available amount must succeed. Your condition rejects it.
Fix only that condition. Keep everything else in your previous diff.
```

Good feedback mein: **kaunsa test**, **expected vs actual (exact text)**, **tumhara interpretation** ("exactly available amount must succeed"), aur **scope** ("fix only that condition"). Bina interpretation ke AI kabhi-kabhi doosra test tod ke ye wala theek kar deta hai.

### Alternatives maango

Jab design ya optimization ka decision hai, ek jawab mat lo, options maango:

```text
Give me 2-3 different ways to make listLowStock faster, each in 2 lines:
the idea, the complexity, and what could go wrong. No code yet.
```

Phir interviewer ke saamne choose karo aur wajah bolo: "Option 2 lunga, index map, kyunki memory O(SKUs) theek hai aur code change ek class tak hai. Option 3 (caching) mein invalidation ka risk hai." Ye trade-off discussion AI round ka ek strong signal hai, aur AI ne sirf menu diya, decision tumhara raha.

### AI se uska khud ka code explain karwao

Jab AI ka code samajh na aaye, accept mat karo. Poocho:

```text
Walk me through your version of available() with this input:
stock = 5, reservations = [3 (expired), 2 (active)], now = expiry time of the first one.
Show the value of each variable after each line.
```

Ye do kaam karta hai: tumhe code samajh aata hai, aur aksar AI explain karte-karte apni galti khud pakad leta hai ("...wait, at exactly the expiry time the first reservation should already be excluded"). Phir bhi uska trace khud code se match karo; AI ka trace bhi galat ho sakta hai.

### Context reset karna kab theek hai

Lamba chat hone pe purane galat attempts context mein rehte hain aur AI unhe dohraata hai. Agar tool allow karta hai, naya chat kholo aur ek saaf prompt do: current code, exact failure, constraints. 30 second ka reset 5 minute ka loop bacha sakta hai.

## Bolte hue AI use karna

Ye round "pair programming with an observer" hai. Interviewer tumhara screen dekh raha hai, par tumhara dimaag nahi. Jo tum nahi bologe, wo grade nahi hoga. Har AI interaction ke chaar moment hote hain, aur har ek pe ek chhoti line kaafi hai:

| Moment | Kya bolo | Example |
|---|---|---|
| **Prompt se pehle** | Kya maang rahe ho aur kyun AI se | "Ye boilerplate hai, `Reservation` mein `expiresAt` aur `isExpired` AI se likhwa raha hoon. Boundary rule main prompt mein de raha hoon: exactly 15 minute pe expired." |
| **Jawab aane pe** | Diff padhte hue kya check kar rahe ho | "Imports same hain. `isExpired` `!now.isBefore(expiresAt)` use kar raha hai, toh boundary pe true, sahi. Par ye `release` bhi badal raha hai, wo maine nahi maanga, use hata raha hoon." |
| **Accept / reject** | Decision aur wajah | "Ye `double` mein total le raha hai, reject. `BigDecimal` chahiye, main khud badal deta hoon." |
| **Tests ke baad** | Kya pass hua, kya naya test joda | "14/14 pass. Ek boundary test joda: exactly expiry time pe. Wo bhi pass." |

Interviewer ye sunna chahta hai:

- **Tum AI se aage ho**: prompt se pehle tumhe pata hai jawab ka shape kaisa hona chahiye.
- **Tum shak karte ho, systematically**: "ye claim check karta hoon" sunai deta hai, sirf "looks good" nahi.
- **Tum ownership lete ho**: "AI ne galti ki" nahi, "maine ye pakda aur theek kiya".
- **Tum trade-offs jaante ho**: kab AI use kiya, kab nahi, aur kyun.

Jo nahi sunna chahta: 3 minute khamoshi jisme tum AI ka lamba jawab scroll kar rahe ho; "AI ne bola hai toh sahi hoga"; ya AI ka explanation padh ke sunana jaise wo tumhara ho.

::: tip
AI ka jawab aa raha ho (streaming), us waqt chup mat baitho. Wo time bolne ke liye perfect hai: "Jab tak ye aa raha hai, main batata hoon main kya expect kar raha hoon: ek field, ek method, aur `available` mein ek filter. Agar isse zyada aaya toh main trim karunga."
:::

## Tool etiquette aur confidentiality

AI round ke rules company aur round ke hisaab se alag hain, aur badalte rehte hain. Ye general etiquette hai; exact rules recruiter ya interviewer se confirm karo.

- **Sirf diya gaya tool use karo.** Round ke editor mein jo assistant hai wahi. Doosre tab mein apna chatbot kholna, ya phone pe kuch poochna, usually rules ke against hai, chahe tool same ho. Doubt ho toh shuru mein hi pucho: "Kya main sirf built-in assistant use karoon, ya docs bhi dekh sakta hoon?"
- **Allowed hai toh bhi bata ke use karo.** "Main Javadoc dekh raha hoon `TemporalAdjusters` ke liye" bolna transparent hai.
- **Interviewer ke instruction follow karo.** "Is part mein AI band rakho" ya "pehle apna approach batao" bole toh bina behas.
- **Confidentiality**: interview ka problem aur repo aksar NDA ya candidate agreement ke under hote hain. Round ke baad unhe public mein share na karo, apne repo mein push na karo.
- **Real job wali aadat, interview mein bhi**: kisi bhi AI tool mein secrets (API keys, passwords, tokens), customer data ya company ka proprietary code paste mat karo jab tak policy allow na kare. Interviewer ye pooch sakta hai ("production mein ye kaise use karoge?"), aur "main secrets aur PII redact karta hoon, aur company-approved tool hi use karta hoon" ek mature jawab hai.
- **Credit ka sawaal**: agar interviewer pooche "ye kisne likha, tumne ya AI ne?", sach bolo. "Skeleton AI ka hai, boundary condition aur `BigDecimal` wala change mera" jaisa honest jawab hamesha theek hai.

## Practice kaise karo

Ye skill padhne se nahi, karne se aati hai. Practice repos [ai-p01](#/topic/ai-p01) se [ai-p08](#/topic/ai-p08) tak isi ke liye bane hain: har repo mein ek planted bug, ek missing feature aur ek slow path hai. Repo zip download karo, IntelliJ mein AI assistant ke saath kholo, aur har repo pe ye routine:

1. **Timer 60 minute.** Pehle 10 minute AI band: tests chalao, flow padho, plan likho.
2. **Har prompt ko Context / Task / Output / Constraints mein likho.** Shuru mein ek text file mein likh ke paste karo, aadat ban jayegi.
3. **Har accept se pehle checklist**: diff, scope, compile, tests, ek edge-case test, claims.
4. **Ek "almost right" log rakho**: AI ne kahan almost right diya, kaunse catalogue pattern mein. 3–4 repos ke baad tumhe apne AI ke "favourite mistakes" pata chal jaayenge.
5. **Bol ke practice karo**: screen record ya kisi dost ke saath. Khamoshi ke gaps note karo.
6. **Ek baar bina AI**: same repo ka ek part AI ke bina karo. Agar tum bina AI ke kar sakte ho, toh AI ke saath tum use sahi direction de paoge.

Har practice repo page pe "good prompts to try" aur "where the AI tends to be almost right" sections hain. Pehle apna prompt likho, phir unse compare karo.

## Common mistakes

- **Pehla action prompt**: code aur tests padhe bina "solve this task" likhna. AI generic jawab deta hai, aur interviewer ko tumhari understanding nahi dikhti.
- **Broad prompts**: "fix the tests", "make it faster", "add the feature". Jawab bada, review mushkil, chhupe changes zyada.
- **Output format na bolna**: poori class wapas aati hai, aur tum 80 lines mein 1 line ka fix dhoondhte ho.
- **Constraints na dena**: AI JUnit, Guava, Lombok ya Java 21 APIs le aata hai jo repo mein compile nahi hote.
- **Sirf visible tests pe bharosa**: edge-case test na jodna. "Almost right" code visible tests pass karne ke liye hi bana lagta hai.
- **Claims verify na karna**: "O(n)", "thread-safe", "handles null" ko bina code dekhe maan lena.
- **Test badalne dena**: AI ne assertion ya expected value badli aur tumne notice nahi kiya.
- **Over-broad diff accept karna**: renames, refactors aur unrelated changes jo naye bugs laate hain aur review time khaate hain.
- **Loop mein phansna**: same prompt baar baar, "still not working" ke saath. Do tries ke baad khud debug karo.
- **Khamosh rehna**: AI ka jawab padhte hue minute bhar chup. Interviewer ko pata hi nahi chalta tum kya check kar rahe ho.
- **AI ka explanation apna bana ke sunana**: follow-up sawaal pe pakde jaate ho. Jo samjha wahi bolo.
- **Har cheez AI se karwana**: ek-line fix ke liye bhi prompt. Judgment ka signal kamzor hota hai.

## Quick recap

- AI = tez, confident junior jisne repo nahi dekha. Samajhna, decide karna, verify karna tumhara kaam; typing aur boilerplate AI ka.
- Plan first: pehle 5–10 minute AI ke bina tests, flow aur plan. Har part ko chhote steps mein todo; har step pe decide karo AI ya khud.
- Narrow prompt = Context (relevant code + exact failure) + Task (ek kaam) + Output (only the method / diff / N tests) + Constraints (Java version, no new deps, public API same, domain rules).
- Verify checklist: diff line by line, scope, compile (imports, APIs, Java version), poore tests, ek edge-case test, claims (complexity, thread-safety), explain kar sako.
- "Almost right" catalogue: boundary off-by-one, equals bina hashCode, iterate karte hue mutate, `double` money, swallowed exception, non-existent API, hallucinated library, check-then-act on `ConcurrentHashMap`, untested behaviour change, over-broad refactor.
- AI mat use karo: tiny edit, fix pata hai, context bahut bada, AI loop mein (2 tries rule), core reasoning grade ho raha ho, ya interviewer mana kare.
- Iterate: exact failure + interpretation + scope; alternatives maango, decision tum lo; AI se uska code trace karwao; zarurat ho toh context reset.
- Bolo: prompt se pehle kya aur kyun, diff padhte hue kya check, accept/reject ki wajah, tests ka result.
- Etiquette: sirf allowed tool, instructions follow, problem confidential, secrets/PII kabhi paste nahi, credit pe honest.

::: card
@q AI-assisted round mein interviewer asal mein kya grade karta hai?
@a AI ka output nahi, tumhara process: prompt se pehle code aur tests samajhna, narrow aur specific prompts, AI ke "almost right" output ko pakadna, tests chala ke verify karna, aur poore time bolte hue reasoning dikhana. Kab AI use nahi kiya, ye bhi judgment ka signal hai.
:::

::: card
@q AI ke liye sahi mental model kya hai?
@a Ek bahut tez, bahut confident junior jisne repo kabhi nahi dekha. Usse sirf utna pata hai jitna dikhaya, wo plausible code likhta hai (zaroori nahi correct), aur galat hone pe bhi confident rehta hai. Samajhna, decide karna aur verify karna mera kaam hai.
:::

::: card
@q Round ke pehle 10 minute mein kya karte ho?
@a AI ke bina: task padhna, tests chala ke failure dekhna, entry point se flow trace karna, aur ek chhota plan likhna jisme har part 3–5 steps mein ho aur har step pe likha ho ki AI karega ya main. 1–2 clarifying sawaal bhi isi waqt.
:::

::: card
@q Narrow prompt ke chaar hisse kya hain?
@a Context (relevant classes, exact failure, jo pata hai), Task (ek concrete kaam), Output format (only the changed method, unified diff, N test cases, N bullets), Constraints (Java version, no new dependencies, public API same, dusri files nahi, domain rules jaise BigDecimal aur injected Clock).
:::

::: card
@q Output format specify karna itna zaroori kyun hai?
@a Isse jawab chhota aur reviewable aata hai, aur AI ko poori class "clean up" karne ka mauka nahi milta. Lamba jawab matlab lamba review aur zyada chhupe changes. "Only the changed method" ya "a unified diff" sabse useful formats hain.
:::

::: card
@q Failing test ke liye achha prompt kaisa dikhta hai?
@a Test ka naam, exact expected vs actual (copy-paste), relevant code, meri hypothesis, aur "explain the root cause before suggesting a fix", phir "only the changed lines as a diff, don't change the test, keep public signatures". Explanation galat ho toh fix bhi galat hoga, ye pehle hi pakda jaata hai.
:::

::: card
@q Optimize prompt mein kya alag karte ho?
@a Apna complexity analysis daalta hoon (bottleneck kahan hai), 2–3 alternatives with trade-offs maangta hoon bina code ke, khud choose karta hoon, aur constraint deta hoon ki results aur ordering same rehni chahiye. Decision mera, AI sirf menu deta hai.
:::

::: card
@q AI suggestion accept karne se pehle ka checklist?
@a Diff line by line padhna, scope check (sirf maangi hui files/methods), compile (imports, APIs, Java version), poora test suite, ek edge-case test jodna, claims verify karna (complexity, thread-safety, null), aur check ki main ise 2 line mein explain kar sakta hoon.
:::

::: card
@q "Almost right" code kyun zyada khatarnaak hai galat code se?
@a Galat code compile nahi hota ya test fail karta hai, turant pakda jaata hai. Almost right code compile hota hai, visible tests pass karta hai, saaf dikhta hai, aur sirf boundary, concurrent call ya naye input pe tootta hai. Isliye edge-case test aur claims check zaroori hain.
:::

::: card
@q Pagination ke AI version ka bug kya tha?
@a `subList(from, from + size)` maan leta tha ki har page poora bhara hai. Visible test (page 2 of 10) pass, par last partial page, past-the-end aur empty list pe IndexOutOfBoundsException. Fix: end ko `Math.min(size, from + size)` se clamp, past-the-end pe empty list, input validate.
:::

::: card
@q for-each mein `remove` kabhi kabhi exception kyun nahi deta?
@a Agar second-last element hataya, toh cursor size ke barabar ho jaata hai, `hasNext()` false deta hai aur loop chupchaap khatam, CME check hi nahi hota. Isliye `[1, 2, 3]` pe sahi lagta hai aur `[1, 2, 3, 4]` pe ConcurrentModificationException. Fix: `removeIf` ya `Iterator.remove`.
:::

::: card
@q AI bolta hai "ConcurrentHashMap use kiya hai, toh thread-safe hai". Kya check karoge?
@a Har single call atomic hai, par `get` phir `put` ya `containsKey` phir `put` check-then-act race hai: do threads same purani value padh ke ek update kho dete hain. Fix: `merge`, `compute`, `computeIfAbsent`, ya multi-field update ke liye lock.
:::

::: card
@q Hallucinated API kaise pakadte ho?
@a Compile karke (IDE turant laal karta hai), naye imports pehle dekh ke (Guava, Apache Commons jaise jo plain-JDK repo mein nahi), aur Java version check karke (`getLast()` 21 se, `Stream.toList()` 16 se). Prompt mein Java version aur "no new dependencies" likhna isse rokta hai.
:::

::: card
@q AI ke refactor ne behaviour badla ya nahi, kaise pata karoge jab tests green hain?
@a Differential check: purana aur naya version same inputs pe chalao, aur inputs mein wo cases daalo jo tests mein nahi (null, blank, negative, bada). DIFF wale cases ke liye ya toh test jod ke behaviour pin karo, ya interviewer se confirm karo ki naya behaviour chahiye.
:::

::: card
@q AI ne 80 line ka diff diya jisme 1 line ka fix hai. Kya karoge?
@a Reject aur narrow: "revert everything except the fix, only that method, no renames, don't touch tests". Ya fix ki ek line khud apply karo. Interviewer ko bolo ki review chhota aur public API same rakhne ke liye sirf asli fix le raha hoon.
:::

::: card
@q Kab AI use nahi karte?
@a Tiny edit, jab fix pehle se pata ho, jab context paste karne ke liye bahut bada ho, jab AI do tries ke baad bhi loop mein ho, jab core reasoning hi grade ho rahi ho (pehle apni hypothesis), aur jab interviewer mana kare. Short reason bolo, apology nahi.
:::

::: card
@q AI ko test failure ka feedback kaise dete ho?
@a Test ka naam, exact expected vs actual, mera interpretation ("exactly available quantity must succeed"), aur scope ("fix only that condition, keep the rest"). "Still not working" kabhi nahi; bina interpretation ke AI doosra test tod ke ye wala theek kar deta hai.
:::

::: card
@q AI use karte hue interviewer ko kya sunao?
@a Prompt se pehle: kya maang raha hoon aur kyun AI se. Jawab aane pe: diff mein kya check kar raha hoon. Accept/reject: decision aur wajah. Tests ke baad: kitne pass, kaunsa naya edge-case test joda. Khamosh scrolling aur "AI ne bola toh sahi hoga" kabhi nahi.
:::

::: card
@q AI tools ke saath confidentiality ka kya dhyan rakhte ho?
@a Round mein sirf diya gaya tool, rules pehle confirm. Problem aur repo round ke baad share nahi. Real job mein secrets, customer data ya proprietary code kisi AI tool mein tabhi jab company policy aur approved tool allow kare; warna redact. Credit ke sawaal pe honest jawab.
:::

::: quiz
@q AI-enabled round shuru hua. Repo mein 9 files, ek failing test aur 3-part task hai. Sabse achha pehla kadam?
@options
- AI chat mein poora task paste karke "solve all parts" likhna
- AI se poore repo ka summary maang ke usi pe plan banana
- AI ke bina tests chalana, failure padhna, entry point se flow trace karna aur ek chhota plan likhna
- Seedha Part 3 (optimize) shuru karna kyunki wo sabse mushkil hai
@answer 3
@explain Pehle khud samajhna ye round grade karta hai, aur isi se narrow prompts ban paate hain. Poora task paste karna generic jawab deta hai, AI ka summary galat ho sakta hai aur tumhari understanding nahi dikhata, aur parts ka order usually ek doosre pe depend karta hai.
:::

::: quiz
@q Inme se kaunsa prompt sabse narrow aur useful hai ek failing test ke liye?
@options
- "Tests are failing, please fix the code."
- "TestMain.reserve_rejectsWhenStockInsufficient fails: expected IllegalStateException, actual remaining = -1. Code of reserve and available is below. Explain the root cause first, then give only the changed lines as a diff. Don't change the test."
- "Rewrite InventoryService to be cleaner and fix any bugs you find."
- "What is wrong with my project?"
@answer 2
@explain Isme context (test, exact expected vs actual, code), ek task (root cause), output format (explanation phir diff) aur constraint (test mat badlo) sab hain. Baaki prompts broad hain aur bade, unreviewable changes laate hain.
:::

::: quiz
@q AI ka pagination method `items.subList((page - 1) * size, page * size)` visible test (10 items, page 2, size 3) pass karta hai. Sabse pehle kaunsa extra test jodoge?
@options
- Page 1, size 3
- Page 2, size 2
- 1000 items, page 2, size 3
- Page 4, size 3 (last partial page, sirf 1 item)
@answer 4
@explain Risk `subList` ki end bound mein hai: jab last page poora nahi bhara, `page * size` list ke size se aage chala jaata hai aur IndexOutOfBoundsException aata hai. Baaki options sab poore bhare pages hain, wahi happy path dobara test karte hain.
:::

::: quiz
@q AI ka code `ArrayList<Integer>` pe for-each loop ke andar `list.remove(x)` karta hai. Test `[1, 2, 3]` se even hataata hai aur pass hota hai. Kya conclusion sahi hai?
@options
- Code sahi hai, test pass ho gaya
- Ye input pe CME isliye nahi aaya kyunki second-last element hata aur loop chupchaap khatam hua; `[1, 2, 3, 4]` pe ConcurrentModificationException aayega, `removeIf` lo
- `ArrayList` thread-safe nahi hai isliye `Vector` lo
- Sirf `Integer` ki jagah `int` use karna padega
@answer 2
@explain Second-last element hatne pe cursor size ke barabar ho jaata hai aur `hasNext()` false, toh modCount check hi nahi hota. Doosre inputs pe CME aata hai. Ye threads ka issue nahi, single-threaded structural modification hai; fix `removeIf` ya `Iterator.remove`.
:::

::: quiz
@q AI bolta hai "This hit counter is thread-safe because hits is a ConcurrentHashMap" aur code `hits.put(k, hits.getOrDefault(k, 0) + 1)` hai. Sahi review?
@options
- Sahi claim, ConcurrentHashMap ke saare operations atomic hain
- Galat, ConcurrentHashMap null keys allow karta hai
- Har call atomic hai par read phir write ek atomic unit nahi; do threads same value padh ke ek update kho sakte hain. `merge(k, 1, Integer::sum)` lo
- Sirf `getOrDefault` ko `get` se badalna kaafi hai
@answer 3
@explain Check-then-act / read-modify-write race: `getOrDefault` aur `put` alag calls hain. `merge` ise ek atomic operation bana deta hai. ConcurrentHashMap null keys allow nahi karta, aur `get` se race nahi jaata.
:::

::: quiz
@q Repo plain JDK Java 17 hai, koi Maven/Gradle nahi. AI ke diff mein inme se kya compile hoga?
@options
- `list.getLast()`
- `String.join(",", names)`
- `StringUtils.isBlank(name)`
- `LocalDate.plusBusinessDays(3)`
@answer 2
@explain `String.join(CharSequence, Iterable)` Java 8 se hai. `getLast()` Java 21 ka SequencedCollection API hai, `StringUtils` Apache Commons ka hai (dependency nahi hai), aur `plusBusinessDays` JDK mein exist hi nahi karta.
:::

::: quiz
@q Tumne AI se `parseQuantity` "clean up" karwaya. Saare tests green hain. Behaviour change pakadne ka sabse achha tareeka?
@options
- Purane aur naye version ko same inputs pe chalana, un inputs ke saath jo tests mein nahi hain (null, blank, negative), aur DIFF dekhna
- AI se poochna "did you change behaviour?"
- Tests green hain toh behaviour same hai
- Code ko dobara format karke dekhna
@answer 1
@explain Differential check untested inputs pe farak dikhata hai: yahan blank aur null pe purana 0 deta tha, naya crash karta hai. AI ka "no" verify nahi hai, aur green tests sirf covered behaviour ki guarantee dete hain.
:::

::: quiz
@q Ek one-line fix (`>` ko `>=`) tumhe pata hai. AI round hai. Sabse achha move?
@options
- AI se poora method dobara likhwana taaki "AI use" dikhe
- AI se fix likhwana aur bina padhe accept karna
- Interviewer se poochna ki AI use karna compulsory hai kya, aur jawab ka wait karna
- Khud fix karna, bolna "fix ek line ka hai isliye AI nahi", aur tests chalana
@answer 4
@explain Tiny edit ke liye prompt likhna aur review karna edit se zyada time leta hai; judgment dikhana bhi grade ka hissa hai. AI ka use compulsory dikhane ke liye forced use weak signal hai, aur bina padhe accept karna sabse bura.
:::

::: quiz
@q AI do baar precise feedback ke baad bhi wahi galat condition de raha hai, aur har baar ek naya test tootta hai. Kya karoge?
@options
- Teesri, chauthi baar "still wrong, try again" likhna
- AI band karke khud reproduce → isolate → hypothesis karna, interviewer ko bolna kya try kiya; zarurat ho toh naye chat mein saaf context ke saath ek narrow sawaal
- Failing tests ko comment out kar dena
- Interviewer se solution maangna
@answer 2
@explain Do tries ke baad loop usually missing context ya galat assumption ka sign hai. Khud debug karna aur bolna reasoning dikhata hai; context reset bhi madad karta hai. Tests comment karna ya bina feedback ke retry karna red flags hain.
:::

::: quiz
@q AI ka jawab aa raha hai (streaming) aur 20 second lagenge. Interviewer ke liye sabse achha use?
@options
- Chup-chaap wait karna taaki AI ko disturb na ho
- Doosre tab mein apna personal chatbot khol ke same sawaal poochna
- Bolna ki tum kya expect kar rahe ho (ek field, ek method, ek filter) aur isse zyada aaya toh trim karoge
- Interviewer se baat karke topic change karna
@answer 3
@explain Expectation pehle bolna dikhata hai ki tum AI se aage ho, aur jawab mein extra changes turant pakde jaate hain. Khamoshi kuch grade nahi karti, aur doosra tool kholna usually round ke rules ke against hai.
:::
