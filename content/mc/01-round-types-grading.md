# Machine coding round types and how they're graded

Bahut saare SDE-2 loops mein DSA rounds "filter" hote hain, aur **machine coding round decide karta hai**. Flipkart, PhonePe, Razorpay, Uber, Swiggy jaisi product companies, kai banks aur SaaS companies is round ke liye jaani jaati hain. DSA mein tumne 40 minute mein ek function likha; yahan tumhe ek chhota sa **software** banana hai jo chale, padhne mein saaf ho, aur jab interviewer naya requirement de toh toote nahi.

Problem ye hai ki "machine coding" naam ke neeche asal mein **teen alag rounds** chhupe hain, aur teeno ka game alag hai:

1. **Classic machine coding**: 90–120 minute mein poora in-memory app (Parking Lot, Splitwise type), phir viva.
2. **Live feature round**: 45–60 minute, interviewer saamne baitha hai, ek business feature jiski requirements level by level badhti hain.
3. **Code review / extend**: kisi aur ka code padho, bugs aur smells dhoondho, phir use extend karo.

Ye chapter batata hai ki har round minute by minute kaisa dikhta hai, interviewer **asal mein** kya score kar raha hai, "strong hire" aur "no hire" mein farak kya hai, SDE-2 aur senior se expectation kaise badalti hai, aur is track pe teeno ki practice kaise karni hai. Classic round ka step-by-step process (90 minute ka time plan, package layout, concurrency, worked KV-store example) agle chapter [lld-04](#/topic/lld-04) mein hai; yahan wo dobara nahi likha, sirf link kiya hai.

## Teen round types, ek nazar mein

| Round | Time | Kya banate ho | Interviewer ka role | Sabse bada risk |
|---|---|---|---|---|
| Classic machine coding | 90–120 min coding + ~30 min viva | Poora in-memory app, kai entities, `main` se demo | Brief deta hai, beech mein 1–2 check-in, end mein viva | Time khatam, code nahi chala |
| Live feature round | 45–60 min | Ek business feature, Level 1 → 2 → 3 → 4 | Saamne baith ke dekhta hai, naye requirements deta hai | Level 2 pe rewrite karna pada |
| Code review / extend | 45–60 min | Existing code mein bugs dhoondhna, fix, feature jodna | Code deta hai, tumhari reasoning sunta hai | Sirf style comments, asli bug miss |

Teeno ki neev same hai: OOP, SOLID, clean naming, edge cases, aur working code. Farak **time ke pressure ki shape** mein hai:

- Classic round **marathon** hai: lamba time, akele kaam, end mein ek bada demo. Planning aur time-boxing jeetati hai.
- Live round **conversation** hai: chhota time, har 10–15 minute pe naya twist. Design jo bina rewrite ke absorb kare, aur tumhara bolna, jeetata hai.
- Code review **detective work** hai: code tumhara nahi, toh padhne ki speed aur "ye kahan toot sakta hai" wali nazar jeetati hai.

::: note
Recruiter round ka naam kuch bhi bole ("LLD round", "problem solving 2", "hands-on design"), format ke baare mein seedha poochho: kitna time, kya banana hai, interviewer saath rahega ya nahi, code kahan likhna hai. Teeno rounds ke liye taiyari alag hai, aur galat assumption se pehle 10 minute waste hote hain.
:::

## Round 1: Classic machine coding (90–120 min + viva)

### Ye kaisa dikhta hai, minute by minute

Ek typical 2.5 ghante ka slot (exact numbers company ke hisaab se badlenge):

| Minute | Kya hota hai | Tumhara kaam |
|---|---|---|
| 0–10 | Problem doc milta hai: context, must-haves, good-to-haves, kabhi input/output format | Padho, sawaal poochho, assumptions likho |
| 10–100 | Solo coding, apne laptop + IDE pe (aksar screen share on) | Vertical slices, har 10–15 min pe run |
| ~45 | Kahin-kahin ek check-in: "kahan tak pahunche?" | 30 second mein status + agla step |
| 100–110 | "Ruk jao" ya "code bhejo" | Compiling code, demo chalta hua |
| 110–140 | **Viva**: tum demo chalate ho, interviewer code padhta hai, sawaal poochta hai, ek-do extensions live karwata hai | Explain, defend, extend |

Kuch companies coding ghar se karwa ke zip/repo mangwati hain aur viva baad mein alag call pe hota hai. Shape wahi rehta hai.

90 minute ko kaise baantna hai, packages kaise rakhne hain, aur aakhri 10 minute ka checklist: ye sab [lld-04](#/topic/lld-04) mein detail mein hai. Is round ka core idea ek line mein: **minute ~40 tak ek use case end-to-end chal jaaye, aur end mein compile hota code ho, chahe ek good-to-have chhoot jaaye.**

### Viva: asli interview yahin hota hai

Bahut log sochte hain coding khatam, round khatam. Galat. Viva mein interviewer teen cheezein check karta hai:

1. **Kya ye code tumne samajh ke likha hai?** "Ye class kyun hai?", "ye `ConcurrentHashMap` kyun, `HashMap` kyun nahi?", "ye exception yahan kyun throw kiya?"
2. **Design kitna lachila hai?** Ek naya requirement live: "ab ek naya vehicle type", "booking 10 minute mein confirm na ho toh release karo", "split by shares bhi chahiye". Wo dekhta hai tum kitni files chhoote ho.
3. **Tum trade-offs jaante ho?** "Do users same seat ek saath book karein toh?", "ye data restart pe chala jaayega, production mein kya karoge?", "is method ki complexity kya hai, 10 lakh records pe?"

Viva ke typical sawaal, jinke jawab pehle se socho:

| Sawaal | Kya sunna chahta hai |
|---|---|
| "Ek naya type add karo" | Naya class + ek registry entry; existing code untouched |
| "Ye thread-safe hai?" | Race point ka naam (check-then-act), aur minimal fix |
| "Kya test kiya?" | Demo scenarios ki list, edge cases, kya nahi kiya aur kyun |
| "DB pe le jaana ho toh?" | Repository interface ke peeche, service untouched |
| "Kya improve karte agar time hota?" | 2–3 specific cheezein, vague "aur clean karta" nahi |

::: interview
Viva mein "ye nahi kiya" bolna bura nahi hai. Bura hai chhupana. "Good-to-have #2 (waitlist) nahi kiya. Main `SeatHoldService` mein ek `Queue<UserId>` per show rakhta, aur cancel pe pehle waale ko hold de deta. Ek call site badlegi." Ye jawab adha feature likhne se zyada points laata hai.
:::

### Interviewer asal mein kya score karta hai

Rubric neeche detail mein hai, par classic round mein weightage ka order roughly ye hai: **chalta hua code > structure aur modelling > edge cases > extensibility (viva mein test hoti hai) > concurrency awareness > tests**. Logic simple hai: jo code chalta nahi, uski baaki khoobiyan verify hi nahi ho sakti.

## Round 2: Live feature round (45–60 min)

Ye round naya nahi hai par pichhle kuch saalon mein bahut common ho gaya hai, kyunki ye real kaam jaisa lagta hai: product manager ek vague feature bolta hai, tum clarify karte ho, banate ho, phir requirement badal jaati hai.

### Ye kaisa dikhta hai, minute by minute (60 minute ka example)

Socho problem hai: *"Hamare incident-ticket app mein har ticket pe dikhana hai ki uska SLA abhi active hai ya breach ho gaya."* Bas itna. Jaan-boojh ke vague.

| Minute | Interviewer | Tum |
|---|---|---|
| 0–7 | Level 1 bolta hai, 2–3 lines | Clarifying questions: SLA kis unit mein? Weekend count hota hai? Timezone? Assumptions bolke confirm karo |
| 7–20 | Dekhta hai, kabhi-kabhi sawaal | Level 1 likho + `main` mein 3–4 scenarios, run karo, output dikhao |
| 20–22 | **Level 2**: "Holidays bhi skip karne hain, aur kuch teams ka weekend Fri–Sat hai" | Batao design mein kya badlega aur kyun purana code bacha rahega |
| 22–35 | Dekhta hai | Level 2, run, edge cases |
| 35–37 | **Level 3**: "SLA ab hours mein, sirf working hours 09:00–18:00, priority ke hisaab se" | Phir se: kya badlega, kya nahi |
| 37–52 | Dekhta hai | Level 3, run |
| 52–60 | "Lakhon tickets hon toh?" / "time hota toh Level 4 kaise karte?" | Scale aur next steps ki baat |

Yahi problem is track ka pehla live problem hai: [mc-f01](#/topic/mc-f01) SLA breach tracker, chaaron levels ke saath. Isi shape ke aur problems: meeting room booker (book → conflicts → recurring → free slot suggest), "Excel autofill" jaisa spreadsheet LLD (cells → formulas → dependants recalculate → cycle detection), order lifecycle, leave management.

### Kya score hota hai, aur classic se kaise alag hai

Live round mein interviewer ke paas tumhara **process** dekhne ka poora mauka hai. Isliye scoring ka focus badal jaata hai:

- **Clarification**: vague requirement pe tumne sahi sawaal pooche? "Weekend pe ticket khule toh SLA kab shuru?" jaisa sawaal batata hai tum domain ke edge cases sochte ho. Bina pooche code shuru karna yahan sabse bada negative hai.
- **Incremental delivery**: har level ke end pe kuch chalta hua dikhna chahiye. Level 3 aadha likha + Level 1 bhi toota hua = no hire. Level 2 poora + Level 3 ka saaf plan = aksar hire.
- **Design that absorbs change**: Level 2 aaya toh tumne ek `BusinessCalendar` jodha aur purana `SlaTracker` usse use karne laga, ya poori file dobara likhi? Interviewer ye **dekh** raha hai, viva ka intezaar nahi karta.
- **Talking while coding**: tum chup chaap 15 minute type karte rahe toh interviewer ke paas likhne ko kuch nahi. "Main yahan `Clock` inject kar raha hoon taaki test mein time fix kar sakun" jaisi ek line uske notes mein seedha jaati hai.
- **Testing reflex**: har level ke baad `main` mein edge-case scenario khud daalna (weekend ka ticket, exact boundary, invalid input), bina kahe.

Classic round mein extensibility viva mein **poochi** jaati hai; live round mein wo **ho ke dikhti** hai. Isliye live round mein over-engineering bhi utna hi nuksaan karta hai jitna under-engineering: 45 minute mein 6 interfaces banaoge toh Level 1 hi nahi chalega.

Clarifying questions ka template, 45/60/90 minute ke time plans, bolte hue code kaise karein, aur "requirement aa gayi, ab kya" ka process: [mc-03](#/topic/mc-03) mein.

::: tip
Live round mein Level 1 ka code **jitna simple ho sake** likho, par do cheezein shuru se sahi rakho: time `Clock` se aaye (kabhi `now()` nahi), aur rule ek chhoti class/method mein ho jisko baad mein badla ja sake. Ye do decisions Level 2–4 mein sabse zyada time bachaate hain.
:::

## Round 3: Code review / extend (45–60 min)

Isme tumhe 150–400 lines ka existing code milta hai: ek service, kuch models, shayad kuch tests. Code jaan-boojh ke kharab hai: ek-do asli bugs, kuch design smells, ek concurrency issue, aur shayad ek security ya validation gap.

### Ye kaisa dikhta hai, minute by minute

| Minute | Kya hota hai | Tumhara kaam |
|---|---|---|
| 0–5 | Code share hota hai, ek line ka context: "ye coupon service hai, production mein bugs aa rahe hain" | Entry point dhoondho, flow trace karo, bolte raho |
| 5–25 | "Review karo, jo dikhe batao" | Findings **severity order** mein: pehle correctness, phir concurrency/security, phir design, phir naming |
| 25–45 | "Sabse bada bug fix karo aur ek test likho" / "ab ye feature jodo" | Chhota, safe change; pehle failing test ya scenario, phir fix |
| 45–60 | "Isko kaise refactor karte?" | Plan: kya pehle, kya baad mein, kya risky hai |

### Kya score hota hai

- **Prioritisation**: 20 comments mein se pehla comment "variable name `x` hai" ho aur paisa galat calculate karne wala bug 15th pe, toh ye seniority ke khilaaf signal hai. Pehle wo jo production mein nuksaan karega.
- **Reasoning, opinion nahi**: "Ye `HashMap` do threads se likha jaa raha hai, dono `get` ek saath `null` dekhenge aur ek increment kho jaayega" achha comment hai. "Mujhe ye pasand nahi" nahi.
- **Fix ka size**: bug fix karne ke liye poori class dobara likhna red flag hai. Chhota, targeted change + regression test.
- **Tone**: code review ek team activity hai. "Ye kisne likha?" wala tone nahi; "yahan ye case miss ho raha hai, ek option ye hai" wala tone.

Ek chhota taste. Is class mein kya-kya galat hai? Padhne se pehle khud 2 minute socho.

```java
import java.util.*;

class CouponService {
    static Map<String, Integer> coupons = new HashMap<>();   // code -> percent off
    static Map<String, Integer> used = new HashMap<>();

    public double apply(String code, double amount) {
        if (coupons.get(code) == null) return amount;
        int pct = coupons.get(code);
        used.put(code, used.get(code) + 1);
        System.out.println("applied " + code);
        return amount - amount * pct / 100;
    }
}
```

Severity order mein findings:

1. **Correctness**: `used.get(code)` pehli baar `null` deta hai, unboxing pe `NullPointerException`. Har coupon ka pehla use hi crash karega.
2. **Correctness**: unknown coupon chup-chaap poora amount lauta deta hai. Caller ko pata hi nahi chalta coupon galat tha. Exception ya result object chahiye.
3. **Money**: `double` mein paisa, rounding errors. `BigDecimal` ya paise ko `long` mein ([mc-02](#/topic/mc-02)).
4. **Concurrency**: `static HashMap` pe do threads ka read-modify-write, increments khoyenge. `ConcurrentHashMap.merge(code, 1, Integer::sum)`.
5. **Design**: `static` state, toh do `CouponService` instances same data share karte hain aur tests ek doosre ko gande karte hain. Service mein `System.out`. Validation nahi (negative amount, `pct > 100`).
6. **Missing rules**: usage limit ya expiry ka koi concept nahi, jabki naam `used` count kar raha hai.

Review ka poora method, kya dhoondhna hai (correctness, edge cases, naming, coupling, concurrency, security, testability) aur practice snippets: [mc-04](#/topic/mc-04).

## Ek rubric, teen rounds

Har company ki apni sheet hoti hai, par lines lagbhag ye saat hi hoti hain. Farak weightage mein hai:

| Rubric line | Classic | Live feature | Code review |
|---|---|---|---|
| Runs end to end | Bahut high | High (har level pe) | Medium (tumhara fix + test chale) |
| Structure / modelling | High | Medium | High (bad structure pehchaanna) |
| Extensibility | High (viva mein test) | Bahut high (levels khud test hain) | Medium (feature jodna) |
| Edge cases | High | High | Bahut high (bugs = missed edge cases) |
| Naming / readability | Medium | Medium | High (tum khud is pe comment karte ho) |
| Tests / demo | High | Medium | High (bug ke liye regression test) |
| Communication | Medium (viva) | Bahut high | Bahut high |

## Grading rubric: strong hire, hire, no hire

Interviewer round ke baad har line pe ek rating likhta hai aur ek overall verdict. Neeche har line pe teen levels kaise dikhte hain:

| Line | Strong hire | Hire | No hire |
|---|---|---|---|
| **Runs end to end** | Saare must-haves + kuch good-to-haves chalte hain; demo khud chalaya, har scenario ka output samjhaya | Saare must-haves chalte hain, ek good-to-have chhoota par plan bataya | Compile error, ya "ye part likha hai par run nahi kiya", ya must-have aadha |
| **Structure** | model / repository / service / driver saaf; rules us class mein jiske paas data hai; koi god class nahi | Theek separation, ek-do jagah logic galat layer mein | Sab `Main` mein ya ek 400-line `Manager`; status `String` mein, `Map<String, Object>` |
| **Extensibility** | Jo badlega wahi interface ke peeche; viva extension = nayi class + ek line | Extension possible hai par 2–3 jagah `if` jodna padta hai | Har naye requirement pe rewrite; ya ulta, har class ka interface bina wajah |
| **Edge cases** | Bina kahe: duplicate, not found, boundary time, invalid input, limit full; demo mein dikhaaye | Main edge cases handle, ek-do interviewer ne bataye | Sirf happy path; `null` ya `-1` return karke chup |
| **Naming** | Domain ke naam (`breachAt()`, `SeatAlreadyHeldException`); chhote methods | Mostly saaf, kuch `data`, `process` | `calc`, `x`, `temp2`, 150-line method |
| **Tests / demo** | Scenario-wise demo + ek tiny check harness; edge cases bhi demo mein | Happy path demo, kuch edge cases | Demo nahi; interviewer ko khud dhoondhna pade kya chalta hai |
| **Communication** | Assumptions likhe, trade-offs khud bole, "ye nahi kiya, aise karta" | Poochne pe achha explain kiya | Chup, ya defensive; apne code ka "kyun" nahi bata paaye |

### Verdict kaise banta hai

- **Koi bhi line pe "no hire" ka matlab aksar overall no hire hota hai**, khaas kar "runs end to end" aur "communication" pe. Bahut sundar design jo chalta nahi, wo pass nahi hota.
- "Hire" ke liye zyada tar lines pe solid hire chahiye. Ek line kamzor (jaise tests) chal jaati hai agar baaki strong hain.
- "Strong hire" aksar viva / Level 3 pe banta hai: jab extension aaya aur tumne 3 minute mein ek nayi class se kar diya, ya code review mein wo bug pakda jo interviewer ne "bonus" ke liye rakha tha.
- Level decision (SDE-2 vs SDE-3) bhi yahin se aata hai: wahi code, par trade-offs aur extensibility ki depth alag (neeche dekho).

::: warn
"Maine patterns bahut use kiye" strong hire ka signal nahi hai. Interviewer ye dekhta hai ki pattern **kisi requirement ki wajah se** aaya ya nahi. Ek well-placed Strategy jo viva extension ko ek class mein kar de, das unused interfaces se zyada score karti hai.
:::

## Same feature, two submissions

Rubric abstract lagta hai, toh ek chhote requirement pe do submissions dekhte hain. Requirement (jaan-boojh ke chhota):

> Library app: ek book borrow aur return ki date di hai. Pehle 14 din free. Uske baad Rs 10 per din late fee, maximum Rs 500.

Interviewer ka ek example tha: "1 March ko li, 18 March ko lauti, fee Rs 30". Dono submissions ye example pass karte hain. Phir interviewer Level 2 bolta hai: *"Premium members ko 21 free din milte hain aur cap Rs 300 hai."*

**Submission A** 6 minute mein likha gaya: ek static method, string dates, `double`. **Submission B** ko 10 minute lage: rule ek record mein, validation, sahi date maths. Dono ek hi program mein, same scenarios ke saath:

```java run
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.Objects;

public class Main {

    // ===== Submission A (weak): works for the one example in the problem statement =====
    static class Fine {
        static double calc(String b, String r) {
            LocalDate d1 = LocalDate.parse(b);
            LocalDate d2 = LocalDate.parse(r);
            int days = d2.getDayOfYear() - d1.getDayOfYear();
            if (days <= 14) return 0;
            double f = (days - 14) * 10.0;
            if (f > 500) f = 500;
            return f;
        }
    }

    // ===== Submission B (strong): the rule is data, the input is validated, the date maths is right =====
    record FinePolicy(int freeDays, long rupeesPerLateDay, long capRupees) {
        static final FinePolicy STANDARD = new FinePolicy(14, 10, 500);

        FinePolicy {
            if (freeDays < 0 || rupeesPerLateDay < 0 || capRupees < 0) {
                throw new IllegalArgumentException("fine policy values must be >= 0");
            }
        }
    }

    static final class LateFeeCalculator {
        private final FinePolicy policy;

        LateFeeCalculator(FinePolicy policy) {
            this.policy = Objects.requireNonNull(policy, "policy");
        }

        long lateFeeRupees(LocalDate borrowedOn, LocalDate returnedOn) {
            Objects.requireNonNull(borrowedOn, "borrowedOn");
            Objects.requireNonNull(returnedOn, "returnedOn");
            if (returnedOn.isBefore(borrowedOn)) {
                throw new IllegalArgumentException("returned " + returnedOn + " before borrowed " + borrowedOn);
            }
            long daysKept = ChronoUnit.DAYS.between(borrowedOn, returnedOn);
            long lateDays = Math.max(0, daysKept - policy.freeDays());
            return Math.min(lateDays * policy.rupeesPerLateDay(), policy.capRupees());
        }
    }

    // ===== Demo: the same scenarios through both submissions =====
    static String strong(LateFeeCalculator calc, String borrowed, String returned) {
        try {
            return String.valueOf(calc.lateFeeRupees(LocalDate.parse(borrowed), LocalDate.parse(returned)));
        } catch (IllegalArgumentException e) {
            return "rejected: " + e.getMessage();
        }
    }

    static void row(String label, String borrowed, String returned, LateFeeCalculator calc) {
        String weak = String.valueOf(Fine.calc(borrowed, returned));
        System.out.printf("%-22s A=%-6s B=%s%n", label, weak, strong(calc, borrowed, returned));
    }

    public static void main(String[] args) {
        LateFeeCalculator standard = new LateFeeCalculator(FinePolicy.STANDARD);
        System.out.println("-- level 1: 14 free days, Rs 10 per late day, cap Rs 500");
        row("kept 9 days", "2026-03-01", "2026-03-10", standard);
        row("kept exactly 14 days", "2026-03-01", "2026-03-15", standard);
        row("kept 17 days", "2026-03-01", "2026-03-18", standard);
        row("kept 90 days (cap)", "2026-01-05", "2026-04-05", standard);
        row("across new year", "2026-12-20", "2027-01-20", standard);
        row("return before borrow", "2026-03-10", "2026-03-01", standard);

        System.out.println("-- level 2: premium members get 21 free days and a Rs 300 cap");
        LateFeeCalculator premium = new LateFeeCalculator(new FinePolicy(21, 10, 300));
        System.out.println("standard, kept 30 days: " + strong(standard, "2026-03-01", "2026-03-31"));
        System.out.println("premium,  kept 30 days: " + strong(premium, "2026-03-01", "2026-03-31"));
        System.out.println("premium,  kept 90 days: " + strong(premium, "2026-01-05", "2026-04-05"));
    }
}
```

```output
-- level 1: 14 free days, Rs 10 per late day, cap Rs 500
kept 9 days            A=0.0    B=0
kept exactly 14 days   A=0.0    B=0
kept 17 days           A=30.0   B=30
kept 90 days (cap)     A=500.0  B=500
across new year        A=0.0    B=170
return before borrow   A=0.0    B=rejected: returned 2026-03-01 before borrowed 2026-03-10
-- level 2: premium members get 21 free days and a Rs 300 cap
standard, kept 30 days: 160
premium,  kept 30 days: 90
premium,  kept 90 days: 300
```

Dekho kya hua:

- **"across new year"**: A ne `getDayOfYear()` ka difference liya. 20 Dec ko day 354, 20 Jan ko day 20, toh difference -334, aur fee **0**. Asli mein book 31 din rahi, fee Rs 170 honi chahiye. Ye bug interviewer ke example mein kabhi nahi dikhta, isliye A wala candidate confident tha. B ne `ChronoUnit.DAYS.between` liya, jo saal paar karna jaanta hai.
- **"return before borrow"**: A ne galat input pe chup-chaap 0 lauta diya. Production mein ye data bug hafton tak chhupa rahega. B ne context wale message ke saath reject kiya.
- **Level 2**: B mein premium = `new FinePolicy(21, 10, 300)`, **ek line, koi existing code nahi chhua**. A mein `calc` ko teesra parameter `boolean premium` milega, andar `if (premium)` ke do branches, aur 14/500 jaise magic numbers ab do jagah duplicate.

Ab dono ko rubric pe score karte hain:

| Line | Submission A | Submission B |
|---|---|---|
| Runs end to end | Chalta hai, par galat answer deta hai (year boundary) | Chalta hai, sahi |
| Structure | Ek static method, rule aur maths mix | Rule = data (`FinePolicy`), calculation alag class |
| Extensibility | Level 2 = parameter + `if`, magic numbers duplicate | Level 2 = ek naya `FinePolicy` object |
| Edge cases | Invalid input pe silent 0; boundary maths galat | Null, reversed dates, exact 14 din, cap: sab covered |
| Naming | `Fine.calc(b, r)`, `d1`, `f` | `lateFeeRupees(borrowedOn, returnedOn)`: unit naam mein |
| Tests / demo | Ek example | Boundary + cap + invalid + level 2 scenarios |
| Money type | `double` (500.0) | `long` rupees, exact |

Gaur karo: B mein koi fancy pattern nahi hai. Na Strategy, na Factory. Sirf **sahi naam, sahi type, rule ko data banana, aur validation**. Chhote features mein strong hire aksar isi se aata hai. Agar Level 3 aata "premium ka rule hi alag hai, pehle 7 din Rs 5, phir Rs 10", tab ek `FeeRule` interface ka time hota, pehle nahi.

::: interview
Interviewer A se poochta hai: "Ye 31 December ko li gayi book ke liye kaam karega?" A ka candidate tab pehli baar sochta hai. B ka candidate demo mein ye case khud daal chuka hai aur bolta hai: "Haan, maine year boundary ka scenario rakha hai, `ChronoUnit.DAYS.between` saal paar handle karta hai." Wahi ek sawaal, do bilkul alag impressions.
:::

## SDE-2 vs senior (SDE-3 / L5): expectation kaise badalti hai

Same problem, same time. Farak "kitna likha" mein kam, "kaise socha" mein zyada hai:

| Area | SDE-2 / L4 se expectation | SDE-3 / L5 se expectation |
|---|---|---|
| Must-haves | Saare chalein, clean code | Saare chalein + kuch good-to-haves, kam hints mein |
| Clarification | Poochne pe sahi sawaal | Khud ambiguity dhoondhe aur options ke saath assumptions propose kare |
| Design | Saaf layers, 1–2 sahi extension points | Extension points ka **justification**: kya badlega, kya nahi, aur kyun |
| Edge cases | Common edge cases bina kahe | Domain ke subtle cases (timezone, DST, money rounding, idempotency) |
| Concurrency | Race point pehchaane, minimal fix | Lock granularity ka trade-off, contention, kya atomic hona chahiye |
| Trade-offs | Poochne pe 1–2 trade-offs | Khud bole: "store vs compute on read", "consistency vs speed" |
| Scale follow-up | Basic idea (DB, index) | Concrete: kya store, kahan index, background job, failure modes; HLD se link |
| Code review | Asli bugs pakde | Bugs + design + ek realistic refactoring plan, risk ke order mein |
| Communication | Clear explanation | Interviewer ko drive kare: "pehle X, phir Y, Z scope se bahar rakhte hain" |

L4 ke target pe bhi senior wali 1–2 cheezein (jaise khud trade-off bolna aur scale follow-up mein concrete jawab) dikhao. Machine coding woh round hai jahan level "upar" ja sakta hai, kyunki design maturity code mein dikhti hai.

::: note
Scale follow-up ("lakhon tickets hon toh?") ke liye HLD track kaam aata hai: indexing aur sharding, caching, job scheduling. Live problems ke end mein ek "Scale follow-up" section hai jo relevant HLD chapters link karta hai.
:::

## Signals jo candidate ko doobate hain

In mein se koi bhi ek round gira sakta hai. Har ek ke saath uska antidote:

1. **Code kabhi compile hi nahi hua.** 90 minute likha, end mein 14 errors. Antidote: har 10–15 minute run; vertical slices ([lld-04](#/topic/lld-04)).
2. **Bina clarification ke code.** Live round mein ye sabse bhaari negative hai. Antidote: pehle 5–7 minute sawaal, assumptions likh ke confirm.
3. **Level 2 pe rewrite.** Pura class phir se likhna batata hai ki Level 1 ka design kisi badlav ke liye bana hi nahi tha. Antidote: rule ko alag jagah rakho, time inject karo, magic numbers ko config/record banao.
4. **`now()` business logic mein.** Demo non-deterministic, edge cases test nahi ho sakte, aur interviewer ke "agar ticket Friday 17:59 pe aaye toh?" ka jawab dikha nahi sakte. Antidote: `Clock` inject ([mc-02](#/topic/mc-02)).
5. **Silent failures.** `return null`, `return -1`, `catch (Exception e) {}`. Antidote: specific exceptions, context wale messages.
6. **Over-engineering.** Abstract factory provider, generic repository framework, 8 interfaces aur Level 1 adhoora. Antidote: "kya badlega?" ka jawab do, sirf wahi abstract karo.
7. **Chup rehna.** Interviewer ke notes khaali rehte hain, aur khaali notes "no hire" ban jaate hain. Antidote: har bada decision ek line mein bolo.
8. **Defensive viva.** "Ye theek hai, aisa hi hota hai." Antidote: "Achha point, yahan race hai; main `computeIfAbsent` lagaunga" — galti maanna maturity hai.
9. **Code review mein sirf style.** Naming pe 10 comments, NPE wala bug miss. Antidote: severity order: correctness → concurrency/security → design → style.
10. **Framework ka setup.** Round ke din Spring Boot project, Lombok, ya dependency download pe 15 minute. Antidote: plain Java project, setup pehle se tested.

## Round se pehle: setup checklist

### Machine aur IDE

- **IntelliJ mein ek plain Java project pehle se bana ke rakho** (New Project → Java, no build system ya Maven). Ek `Main` chala ke dekho. Round mein project banane mein 2 minute se zyada nahi lagne chahiye.
- **JDK**: 21 ya 25 (dono LTS). Records, switch expressions, pattern matching, `var` sab available. Agar round company ke online editor pe hai toh recruiter se Java version poochho; purana version ho toh records ki jagah normal final classes likhne ki practice rakho.
- **Shortcuts jo time bachate hain**: generate constructor/getters (Mac pe Cmd+N, Windows/Linux pe Alt+Insert), rename (Shift+F6), extract method (Cmd+Alt+M / Ctrl+Alt+M), run (Ctrl+R / Shift+F10), reformat (Cmd+Alt+L / Ctrl+Alt+L). Ek hafta practice mein inhe zabardasti use karo.
- **AI assistant / autocomplete**: allowed hai ya nahi, poochho. Allowed nahi hai toh practice bhi uske bina karo, warna round ke din speed achanak gir jaayegi.
- Screen share test, notifications band, charger laga hua. Boring lagta hai, par 5 minute isi mein jaate hain.

### Ek skeleton jo yaad se type ho jaaye

Har problem ka shape lagbhag same hota hai: enum + entity, ek exception, ek in-memory repository, ek service jisko `Clock` milta hai, aur `main` mein demo + chhota test harness. Ye skeleton 5 minute mein yaad se type karne ki practice karo, phir har problem pe sirf naam badlo:

```java run
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicLong;

public class Main {
    // ---------- model ----------
    enum Status { OPEN, CLOSED }

    static final class Ticket {
        private final String id;
        private final String title;
        private final Instant createdAt;
        private Status status = Status.OPEN;

        Ticket(String id, String title, Instant createdAt) {
            if (title == null || title.isBlank()) throw new IllegalArgumentException("title must not be blank");
            this.id = id;
            this.title = title;
            this.createdAt = createdAt;
        }

        void close() {
            if (status == Status.CLOSED) throw new IllegalStateException(id + " is already closed");
            status = Status.CLOSED;
        }

        String id() { return id; }
        Status status() { return status; }
        Instant createdAt() { return createdAt; }
    }

    // ---------- exceptions ----------
    static class NotFoundException extends RuntimeException {
        NotFoundException(String message) { super(message); }
    }

    // ---------- repository: storage only, no business rules ----------
    static final class TicketRepository {
        private final Map<String, Ticket> byId = new ConcurrentHashMap<>();

        void save(Ticket t) { byId.put(t.id(), t); }
        Optional<Ticket> find(String id) { return Optional.ofNullable(byId.get(id)); }
    }

    // ---------- service: use cases; time comes from the injected Clock ----------
    static final class TicketService {
        private final TicketRepository repo;
        private final Clock clock;
        private final AtomicLong seq = new AtomicLong();

        TicketService(TicketRepository repo, Clock clock) {
            this.repo = repo;
            this.clock = clock;
        }

        Ticket create(String title) {
            Ticket t = new Ticket("T-" + seq.incrementAndGet(), title, clock.instant());
            repo.save(t);
            return t;
        }

        Ticket close(String id) {
            Ticket t = repo.find(id).orElseThrow(() -> new NotFoundException("no ticket " + id));
            t.close();
            return t;
        }
    }

    // ---------- tiny test harness ----------
    static int passed, failed;

    static void check(String name, boolean ok) {
        if (ok) passed++; else failed++;
        System.out.println((ok ? "PASS " : "FAIL ") + name);
    }

    static void expectThrows(String name, Class<? extends RuntimeException> type, Runnable action) {
        try {
            action.run();
            check(name, false);
        } catch (RuntimeException e) {
            check(name + " (" + e.getMessage() + ")", type.isInstance(e));
        }
    }

    public static void main(String[] args) {
        Clock clock = Clock.fixed(Instant.parse("2026-01-05T09:00:00Z"), ZoneOffset.UTC);
        TicketService service = new TicketService(new TicketRepository(), clock);

        Ticket a = service.create("Login page is slow");
        service.create("Export button missing");
        service.close(a.id());

        check("closed ticket has CLOSED status", a.status() == Status.CLOSED);
        check("createdAt comes from the clock", a.createdAt().equals(clock.instant()));
        expectThrows("closing twice fails", IllegalStateException.class, () -> service.close("T-1"));
        expectThrows("unknown id fails", NotFoundException.class, () -> service.close("T-99"));
        expectThrows("blank title fails", IllegalArgumentException.class, () -> service.create(" "));
        System.out.println(passed + " passed, " + failed + " failed");
    }
}
```

```output
PASS closed ticket has CLOSED status
PASS createdAt comes from the clock
PASS closing twice fails (T-1 is already closed)
PASS unknown id fails (no ticket T-99)
PASS blank title fails (title must not be blank)
5 passed, 0 failed
```

Isme jaan-boojh ke koi pattern nahi hai. Ye sirf **jagah** hai: rules entity mein (`close()`), storage repository mein, orchestration service mein, time `Clock` se, aur `main` mein demo + checks. Round mein ye nested classes alag files aur packages mein jaati hain (layout [lld-04](#/topic/lld-04) mein). `java.time`, `Clock`, money aur enums ke detailed tools [mc-02](#/topic/mc-02) mein.

### Recruiter se ye sawaal poochho

| Sawaal | Kyun |
|---|---|
| Round ka format kya hai: poora app, live feature, ya code review? | Teeno ki taiyari alag |
| Kitna time, aur viva / discussion alag se hai? | Time plan uske hisaab se |
| Apna IDE ya online editor? Internet / docs / AI assistant allowed? | Setup aur practice usi mode mein |
| Language free choice hai? Java version? | Records/`var` use kar sakte ho ya nahi |
| Input text commands se aayega ya method calls kaafi hain? | Parser likhna hai ya nahi |
| Unit tests expected hain ya `main` demo kaafi hai? | JUnit setup chahiye ya nahi |
| Code submit karna hai (zip/repo) ya screen share pe hi? | Submission format, README |

Ye sawaal poochna professional lagta hai. Koi recruiter isse negative nahi leta.

## Is track pe har type kaise practise karein

Track ka order soch-samajh ke rakha gaya hai:

1. **Guides** (theory): ye chapter, phir [lld-04](#/topic/lld-04) (classic round ka process), [mc-02](#/topic/mc-02) (Java toolkit: `java.time`, injected `Clock`, business-day maths, `BigDecimal`, enums with behaviour, exceptions, in-memory repos, tiny test harness), [mc-03](#/topic/mc-03) (live feature rounds: clarify, levels, time plans, talking while coding), [mc-04](#/topic/mc-04) (code review round).
2. **Live feature problems** `mc-f01..mc-f10`: har problem Level 1 → 4, har level ka runnable code. Shuru [mc-f01](#/topic/mc-f01) SLA breach tracker se, phir [mc-f02](#/topic/mc-f02) meeting room booking, [mc-f03](#/topic/mc-f03) KV store with transactions, [mc-f04](#/topic/mc-f04) order lifecycle, [mc-f05](#/topic/mc-f05) leave and attendance, [mc-f06](#/topic/mc-f06) expense approvals, [mc-f07](#/topic/mc-f07) notification sender, [mc-f08](#/topic/mc-f08) spreadsheet with formulas, [mc-f09](#/topic/mc-f09) snake game, [mc-f10](#/topic/mc-f10) battleship.
3. **Classic problems**: [lld-m01](#/topic/lld-m01) Parking Lot se [lld-m20](#/topic/lld-m20) Inventory System tak, phir [mc-m21](#/topic/mc-m21) in-memory file system, [mc-m22](#/topic/mc-m22) digital wallet, [mc-m23](#/topic/mc-m23) car rental, [mc-m24](#/topic/mc-m24) cricket scoreboard, [mc-m25](#/topic/mc-m25) Stack Overflow-style Q&A.

### Har type ki practice ka tareeka

**Classic problem practice:**

1. Sirf "Problem statement" aur "Clarifying questions" padho. Solution mat kholo.
2. Timer lagao (90 minute), IntelliJ mein khud banao. Beech mein run karte raho.
3. Time khatam hone pe ruk jao, chahe adhoora ho. Likho: kya chala, kya nahi.
4. Ab site ka solution padho aur apne code ko rubric pe score karo, imaandari se.
5. "Extensions" section ke ek extension ko 10 minute mein apne code mein jodo. Ye tumhara viva practice hai.

**Live feature practice:**

1. Sirf Level 1 padho. 15 minute ka timer. **Bolke** code karo (haan, akele kamre mein bhi; phone pe record karo aur baad mein suno).
2. Level 1 chalne ke baad hi Level 2 kholo. Pehle 1 minute bolo "design mein kya badlega", phir code.
3. Har level ke baad site ke code se compare karo: unhone kya alag absorb kiya, tumne kya rewrite kiya?
4. End mein "Scale follow-up" ka jawab bina padhe 3 minute bolo, phir padho.

**Code review practice:**

1. [mc-04](#/topic/mc-04) ke snippets pe 10 minute: findings likho severity order mein.
2. Phir solution se match karo: kaunsa bug miss hua? Wo kis category ka tha (correctness, concurrency, security)?
3. Apna hi purana classic solution 1 hafte baad kholo aur use review karo jaise kisi aur ka ho. Ye bahut kuch sikhata hai.

::: tip
Har practice ke baad ek line ki "mistake log" rakho (ek notebook ya text file mein, practice repo ke saath): "Level 2 mein `now()` ki wajah se rewrite", "year boundary miss". Teen hafte baad wahi galtiyan dohraate dikhoge, aur wahi tumhara asli syllabus hai.
:::

## 4 hafte ka practice plan

Roadmap ke Phase 4 (weeks 21–24) ke hisaab se, ~15 ghante per hafta. DSA ka 1 problem/day iske saath chalta rahega.

| Week | Weekdays (~2 hr/day) | Weekend (~5–6 hr/day) | Hafte ka goal |
|---|---|---|---|
| 1 | Guides: mc-01, [lld-04](#/topic/lld-04), [mc-02](#/topic/mc-02), [mc-03](#/topic/mc-03); skeleton roz yaad se type karo | [mc-f01](#/topic/mc-f01) SLA tracker (timed, bolke) + ek classic (90 min) | Skeleton 5 min mein; `Clock` aur business-day maths haath mein |
| 2 | Har din ek live problem ka 1–2 level: mc-f02, mc-f03, mc-f04 | Do classics timed (jaise Splitwise, BookMyShow) + unka self-score | Level 2 pe kabhi rewrite nahi |
| 3 | [mc-04](#/topic/mc-04) code review + snippets; live mc-f05, mc-f06, mc-f07 | Do classics timed + ek purane solution ka self-review | Review findings severity order mein |
| 4 | Live mc-f08, mc-f09, mc-f10 | mc-m21..m25 mein se do timed; ek full "mock jaisa" din: 1 classic + 1 live, bina break | Teeno types ek-ek baar real conditions mein |

Kuch practical baatein:

- Classics ke liye weekends rakho, kyunki 90–120 minute ka uninterrupted block weekday pe mushkil hai. Weekdays live problems ke liye perfect hain, kyunki ek level 15–20 minute ka hota hai.
- Classic problems sab 25 is mahine mein nahi hongi, aur zaroorat bhi nahi. Variety pe dhyaan do: ek booking type (BookMyShow, hotel), ek money type (Splitwise, wallet, BNPL), ek game (Snake & Ladder, Tic-Tac-Toe), ek state machine type (vending machine, elevator), ek infra type (rate limiter, pub-sub, LRU). Baaki Phase 5 ke dauraan 1–2 per hafta.
- Har timed attempt ko rubric table pe score karo. Teen attempts ke baad jo line sabse kamzor dikhe, agle hafte ka focus wahi.

## Quick recap

- Machine coding ke **teen round types** hain: classic (90–120 min + viva, poora app), live feature (45–60 min, levels badhte hain, interviewer dekh raha hai), code review/extend (45–60 min, kisi aur ka code).
- Classic round marathon hai: planning, vertical slices, end mein compile hota code. Asli test **viva** mein hota hai: explain, defend, extend. Process: [lld-04](#/topic/lld-04).
- Live round conversation hai: **clarify → Level 1 chalao → har naya level bina rewrite**. Bolte hue code karo. Details: [mc-03](#/topic/mc-03).
- Code review detective work hai: findings **severity order** mein (correctness → concurrency/security → design → style), chhota fix + regression test. Details: [mc-04](#/topic/mc-04).
- Rubric ki saat lines: runs end to end, structure, extensibility, edge cases, naming, tests/demo, communication. "Runs end to end" ya "communication" pe no hire aksar poora round gira deta hai.
- Strong submission ka matlab fancy patterns nahi: sahi naam, sahi types, rule ko data banana, validation, aur demo mein edge cases.
- SDE-3/L5 se khud ambiguity dhoondhna, trade-offs khud bolna aur scale follow-up mein concrete jawab expect hota hai.
- Setup pehle se: plain Java project, JDK 21/25, ek skeleton jo yaad se type ho, aur recruiter se format ke sawaal.
- Practice: guides → live problems (bolke, level by level) → classics (timed, self-scored) → code review; 4 hafte ka plan upar.

::: card
@q Machine coding ke teen round types kaunse hain, aur har ek mein kya banate ho?
@a Classic: 90–120 min mein poora in-memory app (kai entities, `main` se demo) + ~30 min viva. Live feature: 45–60 min, interviewer saamne, ek business feature jiski requirements level by level badhti hain. Code review / extend: 45–60 min, kisi aur ka code padh ke bugs aur smells dhoondho, fix karo, feature jodo.
:::

::: card
@q Classic machine coding round mein viva ka kya role hai?
@a Viva mein interviewer check karta hai ki code tumne samajh ke likha hai, design kitna lachila hai (ek extension live karwata hai aur dekhta hai kitni files chhooti), aur tum trade-offs jaante ho (concurrency, persistence, scale). Strong hire aksar viva mein banta hai.
:::

::: card
@q Classic round mein interviewer ka weightage order roughly kya hota hai?
@a Chalta hua code > structure aur modelling > edge cases > extensibility > concurrency awareness > tests. Jo code chalta nahi, uski baaki khoobiyan verify hi nahi ho sakti, isliye compile hota demo sabse upar.
:::

::: card
@q Live feature round classic round se kaise alag score hota hai?
@a Live round mein process dikhta hai: clarifying questions, har level ke end pe chalta code, naya requirement bina rewrite ke absorb karna, aur bolte hue code karna. Classic mein extensibility viva mein poochi jaati hai; live mein levels khud usko test karte hain.
:::

::: card
@q Live round mein Level 1 likhte waqt kaunse do decisions shuru se sahi rakhne chahiye?
@a Ek, time hamesha injected `Clock` se aaye, kabhi `now()` nahi, taaki demo deterministic ho aur boundary cases dikha sako. Do, business rule ek chhoti class/method/record mein ho jisko baad mein badla ja sake. Ye dono Level 2–4 mein rewrite bachate hain.
:::

::: card
@q Code review round mein findings kis order mein bolni chahiye?
@a Severity order mein: pehle correctness (galat result, crash, paisa galat), phir concurrency aur security, phir design (coupling, static state, testability), aur aakhir mein naming/style. Naming pe pehla comment aur NPE wala bug 15th pe ho, toh ye seniority ke khilaaf signal hai.
:::

::: card
@q Code review mein bug milne pe fix kaisa hona chahiye?
@a Chhota aur targeted: pehle ek failing test ya scenario jo bug dikhaye, phir minimal fix, phir wahi test pass. Poori class dobara likhna red flag hai, kyunki production code mein wo risky hota hai.
:::

::: card
@q Machine coding rubric ki saat lines kaunsi hain?
@a Runs end to end, structure/modelling, extensibility, edge cases, naming/readability, tests/demo, communication. Weightage round type ke hisaab se badalta hai, lines wahi rehti hain.
:::

::: card
@q "Runs end to end" pe strong hire, hire aur no hire kaise dikhte hain?
@a Strong hire: saare must-haves + kuch good-to-haves chalte hain, demo khud chala ke samjhaya. Hire: saare must-haves chalte hain, ek good-to-have chhoota par plan bataya. No hire: compile error, ya must-have aadha, ya "likha hai par run nahi kiya".
:::

::: card
@q Edge cases pe strong hire ka signal kya hai?
@a Bina kahe duplicate, not found, boundary time, invalid input, limit full handle karna, aur unhe demo mein khud dikhana. No hire: sirf happy path, ya galat input pe `null`/`-1`/0 return karke chup rehna.
:::

::: card
@q Late-fee example mein weak submission ka asli bug kya tha?
@a Usne `getDayOfYear()` ka difference liya, jo saal paar hote hi negative ho jaata hai: 20 Dec se 20 Jan tak 31 din ki jagah -334, aur fee 0. Interviewer ka example ek hi mahine ka tha, isliye bug chhupa raha. Fix: `ChronoUnit.DAYS.between`, aur demo mein year-boundary scenario.
:::

::: card
@q Late-fee example mein strong submission ne Level 2 (premium members) kaise absorb kiya?
@a Rule pehle se data tha: `FinePolicy(freeDays, rupeesPerLateDay, capRupees)` record. Premium = `new FinePolicy(21, 10, 300)`, ek line, koi existing code nahi chhua. Weak version mein `boolean premium` parameter, `if` branches aur magic numbers ka duplication aata.
:::

::: card
@q SDE-2 aur SDE-3/L5 ki machine coding expectations mein main farak kya hai?
@a Code dono se chalta hua aur saaf chahiye. Senior se extra: khud ambiguity dhoondh ke options propose karna, extension points ka justification, subtle edge cases (timezone, DST, rounding, idempotency), trade-offs khud bolna, scale follow-up mein concrete jawab, aur interviewer ko drive karna.
:::

::: card
@q Machine coding mein over-engineering kyun nuksaan karta hai?
@a Time limited hai: 8 interfaces aur generic frameworks mein Level 1 ya must-haves adhoore reh jaate hain. Interviewer pattern ka count nahi dekhta, ye dekhta hai ki abstraction kisi requirement ki wajah se aayi. "Kya badlega?" ka jawab do, sirf wahi abstract karo.
:::

::: card
@q Viva mein koi feature nahi kar paaye, toh kaise bolna chahiye?
@a Chhupao mat. Teen cheezein bolo: kaunsa interface/class banta, existing code mein kaunsi ek jagah badalti, aur kaise test karte. Saaf plan + compile hota code, aadhe likhe toote feature se zyada score karta hai.
:::

::: card
@q Machine coding round se pehle recruiter se kya poochna chahiye?
@a Round ka format (classic, live feature, code review), time aur viva, apna IDE ya online editor, internet/AI allowed, language aur Java version, input commands se ya method calls, tests expected ya `main` demo kaafi, aur submission kaise hoga.
:::

::: card
@q Round ke liye IDE setup mein kya pehle se ready hona chahiye?
@a IntelliJ mein plain Java project (no Spring, no Lombok), JDK 21/25 configured aur ek `Main` run karke test, generate/rename/extract/run ke shortcuts haath mein, screen share test, notifications band. Ek skeleton (enum + entity + exception + repository + service with `Clock` + check harness) yaad se 5 minute mein.
:::

::: card
@q Live feature problem ki practice kaise karni chahiye?
@a Sirf Level 1 padho, timer lagao, bolke code karo. Level 1 chalne ke baad hi Level 2 kholo, pehle 1 minute bolo design mein kya badlega. Har level ke baad site ke code se compare karo ki tumne kya rewrite kiya. End mein scale follow-up bina padhe bolo.
:::

::: card
@q Machine coding mein sabse common "doobane wale" signals kaunse hain?
@a Code compile nahi hua, bina clarification ke code, Level 2 pe rewrite, business logic mein `now()`, silent failures (`null`, -1, khaali catch), over-engineering, chup rehna, viva mein defensive hona, code review mein sirf style comments, aur round ke din framework setup mein time.
:::

::: quiz
@q Ek round mein tumhe 45 minute milte hain, interviewer saath baitha hai, aur wo kehta hai "har ticket pe SLA active ya breached dikhana hai". 20 minute baad wo holidays wala requirement jodta hai. Ye kaunsa round type hai?
@options
- Classic machine coding
- Code review / extend
- Live feature round
- Whiteboard HLD
@answer 3
@explain Chhota time, interviewer saamne, vague business feature, aur requirement level by level badhna: ye live feature round ki pehchaan hai. Classic mein 90–120 minute ka poora app hota hai aur interviewer zyada tar end mein aata hai.
:::

::: quiz
@q Classic round mein 85 minute ho gaye. Saare must-haves chalte hain, ek good-to-have aadha likha hai aur compile nahi ho raha. Best move?
@options
- Aakhri 5 minute mein good-to-have khatam karne ki koshish karo
- Aadha code hata do ya comment kar do, compile hota demo rakho, aur viva mein good-to-have ka plan bolo
- Demo chhod ke code review karwa do
- Good-to-have ko compile karwane ke liye must-have ka code simplify kar do
@answer 2
@explain Compile hota code + saaf plan, aadhe likhe toote feature se kahin zyada score karta hai. "Runs end to end" pe no hire aksar poora round gira deta hai.
:::

::: quiz
@q Code review round mein tumhe 5 issues dikhe: ek variable ka naam `x`, ek `static HashMap` jo kai threads se update hota hai, ek NPE jo har coupon ke pehle use pe aayega, ek magic number, aur service mein `System.out`. Pehla comment kis pe hona chahiye?
@options
- Variable naam `x`
- Magic number
- Service mein `System.out`
- Pehle use pe aane wala NPE
@answer 4
@explain Findings severity order mein: correctness pehle. NPE har coupon ke pehle use pe production crash hai. Uske baad concurrency (`static HashMap`), phir design (`System.out`, magic number), aur naming aakhir mein.
:::

::: quiz
@q Late-fee example mein `int days = returned.getDayOfYear() - borrowed.getDayOfYear();` 20 Dec 2026 se 20 Jan 2027 ke liye kya deta hai?
@options
- 31
- -334
- 0
- 365
@answer 2
@explain 20 Jan ka day-of-year 20 hai aur 20 Dec 2026 ka 354, toh 20 - 354 = -334. Fee 0 ban jaati hai jabki book 31 din rahi. `ChronoUnit.DAYS.between` saal paar karna jaanta hai aur 31 deta hai.
:::

::: quiz
@q Live round mein Level 2 aata hai: "kuch teams ka weekend Fri–Sat hai, aur holidays bhi skip karo". Interviewer is moment pe sabse zyada kya dekh raha hai?
@options
- Kya tumne Level 1 ka code poora delete karke naya likha
- Kya tum ek naya concept (jaise `BusinessCalendar`) laake purane code ko bina rewrite ke use karwa paaye, aur ye pehle bola
- Kya tumne Level 2 ke liye ek naya design pattern ka naam liya
- Kya tumne holidays ki list internet se fetch ki
@answer 2
@explain Live round mein extensibility ho ke dikhti hai: naya requirement aaye toh pehle batao design mein kya badlega, phir ek nayi cheez (passed-in `BusinessCalendar`) jodo jo purana code use kare. Rewrite batata hai Level 1 ka design badlav ke liye bana hi nahi tha.
:::

::: quiz
@q Inme se kaunsa signal SDE-3/L5 ki taraf zyada point karta hai, SDE-2 ki taraf kam?
@options
- Saare must-haves chal rahe hain
- Naming saaf hai aur classes chhoti hain
- Bina poochhe "status read pe compute karein ya store karein" ka trade-off aur dono ke failure modes bolna
- Demo mein happy path chalta hai
@answer 3
@explain Chalta code, saaf naming aur demo dono levels se expected hain. Khud trade-off uthana, options compare karna aur failure modes bolna senior signal hai. L4 target pe bhi aisi 1–2 cheezein dikhana level upar le ja sakta hai.
:::

::: quiz
@q Business logic mein `LocalDateTime.now()` use karne ka machine coding mein sabse bada nuksaan kya hai?
@options
- Ye compile nahi hota
- Ye bahut slow hai
- Ye sirf UTC deta hai
- Demo non-deterministic ho jaata hai aur boundary cases (jaise Friday 17:59) dikha ya test nahi kar sakte
@answer 4
@explain `now()` har run pe alag time deta hai, toh output fix nahi rehta aur "agar ticket weekend pe khule toh?" jaisa scenario demo mein bana hi nahi sakte. Injected `Clock` (main mein `Clock.fixed`) se time tum control karte ho.
:::

::: quiz
@q Viva mein interviewer poochta hai "naya vehicle type add karna ho toh?" Kaunsa jawab design ke liye best verdict hai?
@options
- "Ek nayi class aur registry mein ek entry, existing service untouched"
- "Service ke chaar methods mein `if` jodunga"
- "Poora `ParkingService` dobara likhna padega"
- "Ye requirement mein nahi tha, isliye support nahi hai"
@answer 1
@explain Extension ka asli test ye hai ki kitni existing files badalti hain. Nayi class + ek registry entry matlab open/closed principle kaam kar raha hai. Chaar jagah `if` ya rewrite batata hai variation ek jagah band nahi thi.
:::

::: quiz
@q Machine coding round ke din ke liye kaunsa setup sabse safe hai (jab tak kuch aur na bola jaaye)?
@options
- Naya Spring Boot project with Lombok, taaki boilerplate kam ho
- Microservices ke liye Docker compose
- IntelliJ ka plain Java project, pehle se bana aur ek `Main` chala ke test kiya hua
- Sirf ek text editor, taaki IDE pe dependency na ho
@answer 3
@explain Plain Java project mein dependency download ya annotation processing ka koi risk nahi, aur in-memory app ke liye kuch aur chahiye bhi nahi. Spring/Lombok setup atka toh 10–15 minute gaye. IDE ke shortcuts (generate, rename, run) time bachate hain, isliye text editor bhi nahi.
:::

::: quiz
@q Weekdays pe roz ~2 ghante milte hain aur weekend pe 5–6 ghante. Track ki practice ka sabse sensible split kya hai?
@options
- Weekdays pe live feature levels aur guides, weekends pe timed 90–120 min classics
- Weekdays pe classics ka 20-20 minute ka hissa, weekend pe sirf reading
- Sirf classics, kyunki live rounds rare hain
- Pehle saare 25 classics padh lo, phir code karo
@answer 1
@explain Live feature ka ek level 15–20 minute ka hota hai, jo weekday ke 2 ghante mein fit hota hai. Classic ko 90–120 minute ka uninterrupted block chahiye, jo weekend pe milta hai. Classics ko tukdon mein karna real round ka time pressure nahi sikhata, aur sirf padhna code likhne ki jagah nahi le sakta.
:::
