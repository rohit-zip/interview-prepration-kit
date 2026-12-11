# Live feature rounds: clarify, extend level by level, talk while coding

Ek round aisa bhi hota hai jo na LeetCode jaisa hai, na poore 90 minute ka machine coding. Interviewer screen share pe baitha hai, aur ek chhota sa business feature deta hai: "humare app mein har ticket pe dikhao ki uska SLA abhi active hai ya breach ho gaya". Requirement jaan-boojh ke adhoori hoti hai. Tum code likhte ho, chalate ho, aur jaise hi Level 1 chal jaata hai, interviewer bolta hai: "achha, ab weekends count nahi honge." Phir holidays. Phir time zones. Phir pause/resume. Har level pe wo dekhta hai ki tumhara code **naye requirement ko absorb karta hai ya toot jaata hai**.

Is chapter mein is round ka poora playbook hai: kya grade hota hai, clarifying questions ki reusable checklist, wo "seams" jo Level 1 pe hi chhod dene chahiye, 45/60/90 minute ke time plans, coding karte hue bolna kaise hai, aur ek worked example (library late-fee calculator) jo teen levels mein badhta hai, har level pe runnable. Classic 90-minute round ka process [lld-04](#/topic/lld-04) mein hai, round types ka overview [mc-01](#/topic/mc-01) mein, aur `java.time` / `Clock` / `BigDecimal` ka toolkit [mc-02](#/topic/mc-02) mein. Yahan wo repeat nahi karenge.

## Live feature round kya hai

Shape almost hamesha ye hoti hai:

- **45–60 minute**, interviewer live dekh raha hai (screen share, shared editor ya apna IDE).
- **Ek business feature**, ek-do line mein: "late fee calculate karo", "meeting room book karo", "order cancel karne ke rules banao". Koi lambi spec nahi.
- **Level by level requirements**: Level 1 chal gaya toh Level 2 milta hai, phir Level 3, kabhi Level 4. Agla level tabhi aata hai jab pichhla demo ho jaaye. Kuch interviewers saare levels pehle se jaante hain par ek-ek karke kholte hain; kuch tumhare design ko dekh ke on the spot naya twist dete hain.
- **Working code expected** har level pe: `main` se chala ke dikhao. Tests ho toh bonus, par "chal ke dikhao" non-negotiable hai.
- End mein 5–10 minute ka **viva**: complexity, concurrency, persistence, scale, "kya badloge".

### Classic round aur LeetCode se farak

| | LeetCode round | Classic machine coding ([lld-04](#/topic/lld-04)) | Live feature round |
|---|---|---|---|
| Problem | Precise, constraints diye hue | Lambi spec, must-haves + good-to-haves | Ek line, jaan-boojh ke vague |
| Time | 45 min, 1–2 problems | 90–120 min + viva | 45–60 min, levels ke saath |
| Interviewer | Beech beech mein | Aksar akele chhod deta hai | Poore time dekh raha hai, sawaal poochta hai |
| Requirements | Fixed | Shuru mein sab pata | Har level pe badhti hain |
| Kya jeetata hai | Sahi algorithm, complexity | Poora app, structure, demo | Clarify karna, change absorb karna, bolte hue code karna |
| Typical failure | Pattern nahi pehchana | Code compile nahi hua | Level 2 pe poora rewrite, ya Level 1 pe over-engineering |

Sabse bada farak: classic round mein tum ek baar design karke build karte ho. Live round mein design **baar baar test hota hai**, kyunki har naya level ek mini "change request" hai. Ye production ka asli kaam hai: PM ne kal ek rule bola, aaj usme exception aa gaya. Interviewer wahi simulate kar raha hai.

### Kya grade hota hai

| Signal | Achha dikhta hai | Bura dikhta hai |
|---|---|---|
| **Clarifying** | 3–6 targeted sawaal, assumptions bol ke likhe | Seedha code, ya 15 minute ke sawaal |
| **Model jo change absorb kare** | Naya level = 1–2 classes badli, ek naya field ya class | Har level pe method ke andar naye `if`, ya rewrite |
| **Working code har level pe** | Level khatam = `main` chala, output dikhaya | "Abhi run nahi hoga, last mein sab jodunga" |
| **Edge cases** | Boundary (same day, exact deadline), invalid input, null | Sirf happy path |
| **Communication** | Kya kar rahe ho aur kyun, bolte rehte ho; hint lete ho | 10 minute khamoshi, ya hint pe behas |
| **Code quality** | Domain naam, chhote methods, value objects | `Map<String, Object>`, `double` mein paisa, `LocalDate.now()` har jagah |

::: interview
Interviewer ke notes mein aksar ye line hoti hai: "Level 3 tak pahuncha, aur Level 2 ka change sirf ek class mein tha." Ye "Level 4 tak pahuncha par har level pe service class ka 80-line method aur bada hua" se zyada strong signal hai. Kitne levels clear kiye, ye zaroori hai; **kaise** clear kiye, ye usse bhi zyada.
:::

Poora round ek loop hai:

```mermaid
flowchart LR
    A[Clarify] --> B[Model]
    B --> C["Code Level N"]
    C --> D["Run main and demo"]
    D --> E{"Next requirement?"}
    E -->|yes| F["Find the seam"]
    F --> C
    E -->|"no / time up"| G[Viva]
```

## Clarifying questions: reusable checklist

Vague requirement ek trap bhi hai aur ek mauka bhi. Trap: tum assume karke chal pade aur 20 minute baad pata chala galat cheez bana di. Mauka: interviewer dekhna chahta hai ki tum **ambiguity pehchaante ho**. Lekin sawaalon ki baarish bhi mat karo. 3–5 minute, 4–6 sawaal, jo design badalte hain.

Ye checklist har problem pe chalti hai. Sab mat poocho; jo is feature pe lagu ho wo chuno:

| Area | Kya poochna hai | Kyun zaroori hai |
|---|---|---|
| **Inputs / outputs** | Function call hai ya commands? Return kya: ek number, status enum, ya breakdown? | API shape aur `main` demo decide hota hai |
| **Time** | Date-only ya exact instant? Kis time zone mein "aaj"? Boundary inclusive hai ya exclusive? | `LocalDate` vs `Instant`, aur off-by-one bugs |
| **Money / precision** | Currency, decimals, rounding kab (per day ya end mein)? | `BigDecimal` scale aur `RoundingMode` |
| **Scale** | Kitne records? Read heavy ya write heavy? | Usually "in-memory theek hai", par puchhna signal hai |
| **Concurrency** | Ek hi cheez pe do log ek saath action le sakte hain? | Kaunse methods ko atomic hona hai |
| **Persistence** | In-memory chalega? Restart pe data chahiye? | Repository interface banana hai ya nahi |
| **Validation / errors** | Invalid input pe exception, error code, ya ignore? | Exception types aur demo ke edge cases |
| **Done for Level 1** | Level 1 ke liye exactly kya chalna chahiye? | Scope chhota rakhta hai, jaldi demo milta hai |

Last wala sabse underrated hai. "Level 1 ke liye bas itna kaafi hai na: ek loan, due date, flat fee per day?" Ye ek sawaal tumhe Level 1 pe 15 minute bachata hai, kyunki ab tum tiers aur holidays pehle se nahi bana rahe.

### "You decide" pe assumptions bolo aur likho

Aksar jawab aata hai: "jo tumhe theek lage." Iska matlab ye nahi ki sawaal bekaar tha. Interviewer dekh raha hai ki tum **reasonable default chun ke, wajah bol ke, aage badhte ho ya nahi**. Template:

> "Theek hai, main assume kar raha hoon ki fee date-level pe lagegi, time-level pe nahi, kyunki library din ke hisaab se chalti hai. Agar baad mein hour-level chahiye ho toh `LocalDate` ki jagah `Instant` lena padega, wo calculator ke andar hi rahega."

Teen hisse: **assumption**, **wajah**, **badalna pada toh kahan badlega**. Aur turant code ke upar comment mein likh do:

```text
ASSUMPTIONS (Level 1)
1. Fee is per calendar day after the due date; returning on the due date is free.
2. "Today" is the library's local date (Asia/Kolkata), taken from an injected Clock.
3. Money is BigDecimal, 2 decimals. Flat Rs 10 per day for now.
4. Returning the same loan twice is an error. Unknown loan id is an error.
OUT OF SCOPE for now: member tiers, caps, holidays, persistence.
```

Ye list viva mein bhi kaam aati hai. "Aapne cap kyun nahi lagaya?" "Humne Level 1 mein out of scope rakha tha, Level 2 mein aaya toh calculator mein lagaya."

### Example dialogue

Late-fee feature ki shuruaat (yahi example neeche worked example mein code hoga):

> **Interviewer:** Humari library app mein late return pe fine lagana hai. Rs 10 per day. Bana do.
>
> **Candidate:** Theek hai. Teen chhote sawaal. Pehla, fine din ke hisaab se hai ya ghante ke? Matlab due date ke din shaam ko return kiya toh late hai?
>
> **Interviewer:** Din ke hisaab se. Due date tak free.
>
> **Candidate:** Doosra, agar book abhi bhi bahar hai toh kya "ab tak ka fine" dikhana hai, ya sirf return pe calculate hoga?
>
> **Interviewer:** Dono useful hain.
>
> **Candidate:** Teesra, "aaj" kis time zone mein? Server UTC pe ho sakta hai, library IST mein hai.
>
> **Interviewer:** Tum decide karo.
>
> **Candidate:** Toh library ka zone lunga, `Clock` inject karunga taaki test mein date fix kar sakoon. Paisa `BigDecimal` mein. Level 1 ke liye scope: loan add karo, return karo, fee so far dikhao, flat Rs 10 per day. Tiers ya holidays abhi nahi. Theek?
>
> **Interviewer:** Haan, chalo.

Dekho kya nahi poocha: "kitne books hain", "database kaunsa", "UI kaisa". Wo is feature ke design ko abhi nahi badalte. Aur last line mein candidate ne **scope ko summarise karke confirm karwaya**. Ye habit bana lo.

::: tip
Sawaal poochte hue hi do-teen "likely next levels" dimaag mein note kar lo. Late fee mein obvious hain: member type ke hisaab se alag rate, maximum cap, holidays, grace period. Inhe abhi code nahi karna, bas design mein jagah chhodni hai (agla section).
:::

## Change absorb karna, rewrite ke bina

Live round ka core skill yahi hai. Level 2 aaya, aur tumhe ek class mein ek field jodna pada, ya tumhe service ka aadha code phir se likhna pada? Ye farak Level 1 pe liye gaye chhote decisions se aata hai.

### Seams jo shuru mein hi chhod do

Seam matlab code mein wo jagah jahan baad mein behaviour badla ja sake bina baaki code ko chhue. Ye paanch seams almost har live problem mein kaam aate hain, aur Level 1 pe inki keemat lagbhag zero hai:

| Seam | Level 1 pe kharcha | Baad ka kaunsa requirement absorb karta hai |
|---|---|---|
| **Injected `Clock`** (`LocalDate.now(clock)`, kabhi `now()` nahi) | Constructor mein ek parameter | Time zones, "8 ghante baad kya hoga" wale demos, deterministic output, tests |
| **Ek jagah jahan rule compute hota hai** (`LateFeeCalculator`, `SlaEvaluator`) | Ek chhoti class | Har naya rule (tier, cap, grace) usi class mein; service ko pata bhi nahi chalta |
| **Value objects, primitives nahi** (`Money`, `DateRange`, enum status) | 5–10 lines ka record | Rounding, currency, validation, `min/plus` ek jagah; `double` ke bugs nahi |
| **Config/calendar object pass karo**, static utility nahi | Constructor parameter | Holidays, configurable weekends, per-team settings; test mein alag config |
| **Status/result ek method se** (`statusAt(instant)`) | Kuch nahi, bas discipline | Naye statuses (AT_RISK, PAUSED) ek jagah; koi doosri class apna `if` nahi likhti |

Policy/strategy interface bhi ek seam hai, par wo tab banao jab **badlav ka signal mil chuka ho**: interviewer ne "alag members ke alag rules" bola, ya tumne clarifying mein pucha aur jawab "haan, aage aayenge" mila. Tab ek interface aur 1–2 implementations theek hain. Pehle se nahi.

::: warn
`static` utility jaisa `DateUtils.isHoliday(date)` jisme holidays hardcoded hon, live round ka classic jaal hai. Level 3 bolta hai "har team ka alag holiday list", aur ab har call site badalni padti hai. Calendar ko object banao aur constructor se do. Kharcha wahi, flexibility kai guna.
:::

### Ulta failure: Level 1 pe 6 interfaces

Kuch log seams ki baat sun ke Level 1 pe hi poora framework bana dete hain:

```java nocheck
// Level 1 asked for: flat Rs 10 per day late. This candidate wrote, in minute 15:
interface FeePolicy { Money fee(FeeContext ctx); }
interface FeePolicyFactory { FeePolicy create(MemberType type); }
interface DayCounter { long count(LocalDate from, LocalDate to); }
interface HolidayProvider { Set<LocalDate> holidays(); }
interface CapStrategy { Money apply(Money raw); }
interface FeeRepository { void save(FeeRecord r); }
abstract class AbstractFeePolicy implements FeePolicy { /* template method */ }
// ...and at minute 25 nothing runs yet.
```

Problem teen hain. Pehla, 25 minute ho gaye aur `main` mein kuch nahi chala, jo is round ka sabse bada red flag hai. Doosra, tumne future guess kiya, aur Level 2 aksar kuch aur hi maangta hai (jaise "loan pe discount code"), toh aadhe interfaces bekaar. Teesra, interviewer ko ab 8 files padh ke samajhna hai ki flat fee kahan hai.

### "Design for the next level, code for this one"

Ye line yaad rakho. Matlab:

- **Design** mein agla level socho: "tier aaya toh rate kahan se aayega? Calculator mein. Holidays? Calculator ke day-counting mein." Isse decide hota hai ki **class boundaries** kahan hon.
- **Code** sirf is level ka likho: Level 1 ka calculator ek `Money perDay` field aur ek method hai. Koi interface nahi, koi factory nahi.
- Jab naya level aaye, tab **chhota refactor** karo: field ko config object se replace karo, ek private method ka andar ka hissa badlo, ek value object mein ek method jodo.

Teen refactoring moves jo live round mein sabse zyada kaam aate hain:

| Move | Kab | Example |
|---|---|---|
| **Replace field with config object** | Ek constant ab per-type/per-tenant ho gaya | `Money perDay` → `RateCard rates` |
| **Introduce parameter object** | Method ke parameters badhte ja rahe hain | `fee(due, returned, tier, grace)` → `fee(Loan, asOf)` |
| **Extract interface (late)** | Do genuinely alag algorithms aa gaye | Flat fee aur "first week free, phir double" dono chahiye |

::: interview
Interviewer pooch sakta hai: "Level 1 pe hi interface kyun nahi banaya?" Achha jawab: "Level 1 pe sirf ek rule tha, interface sirf ceremony hota. Maine rule ko ek class mein band rakha, toh jab tiers aaye, change wahin hua. Do alag algorithms aayenge toh interface extract karne mein do minute lagenge, kyunki saare callers already usi ek class se baat karte hain."
:::

## Time plans: 45, 60 aur 90 minute

Levels interviewer kholta hai, tum nahi, isliye plan rigid nahi ho sakta. Par apne liye checkpoints rakho, taaki pata rahe kab "abhi aage badho" bolna hai. Interviewer jab baat kar raha ho, tab bhi ghadi chal rahi hai: unke sawaal ka jawab do, par lambi behas mein mat phaso.

### 45 minute (3 levels realistic)

| Phase | Minute | Output |
|---|---|---|
| Clarify + assumptions | 0–5 | 4–5 sawaal, assumption comment, Level 1 scope confirm |
| Model + skeleton | 5–9 | 3–5 class/record names, ek line mein flow bola |
| Level 1 code + demo | 9–20 | `main` mein happy path + 1–2 edge cases chal rahe |
| Level 2 | 20–30 | Change, demo extend, purane scenarios bhi chal rahe |
| Level 3 | 30–40 | Change + demo; time kam ho toh plan bol ke core part code karo |
| Wrap-up / viva | 40–45 | Complexity, concurrency, "kya badalta" |

### 60 minute (3–4 levels)

| Phase | Minute | Output |
|---|---|---|
| Clarify + assumptions | 0–6 | Checklist se chune sawaal, scope confirm |
| Model + skeleton | 6–12 | Classes, value objects, injected `Clock`, `main` skeleton compile |
| Level 1 code + demo | 12–24 | Run + edge cases |
| Level 2 | 24–34 | Run |
| Level 3 | 34–46 | Run |
| Level 4 ya hardening | 46–55 | Agla level, ya validation, concurrency fix, chhote checks |
| Wrap-up / viva | 55–60 | Trade-offs, scale follow-up |

### 90 minute (live variant, 4 levels + depth)

Kuch companies live feature ko 90 minute tak khinchti hain, ya classic round ko level-wise chalaati hain. Tab har level thoda gehra hota hai.

| Phase | Minute | Output |
|---|---|---|
| Clarify + assumptions | 0–8 | Assumptions likhe hue, out of scope list |
| Model + skeleton | 8–15 | Packages ya nested classes, `main` compile |
| Level 1 code + demo | 15–32 | Validation ke saath |
| Level 2 | 32–47 | Run |
| Level 3 | 47–62 | Run |
| Level 4 | 62–77 | Run |
| Tests, concurrency, cleanup | 77–84 | `check(...)` helper, race point pe fix, naming |
| Viva | 84–90 | Optimisation, scale, persistence |

::: tip
Rule of thumb: **Level 1 ka demo minute 20–25 (45–60 min round) se pehle** ho jaana chahiye. Agar minute 20 pe kuch nahi chala, toh tum clarify ya model pe zyada ruke, ya Level 1 pe aage ke levels ka code likh rahe ho. Turant scope kaato.
:::

## Coding karte hue bolna

Live round mein interviewer tumhara dimaag nahi padh sakta. Khamosh 10 minute mein wo sirf ye dekh raha hai ki tum type kar rahe ho. Bolne se do faayde: interviewer tumhari reasoning grade kar paata hai, aur galat direction pe ho toh **jaldi hint de paata hai**.

### Kya narrate karna hai

Har line padh ke mat sunao ("ab main semicolon laga raha hoon"). Ye cheezein bolo:

- **Abhi kya bana rahe ho aur kyun**: "Pehle `Money` record bana raha hoon, kyunki fee aage rate aur cap dono se guzregi, aur `double` mein rounding bigdegi."
- **Decision aur alternative**: "Loan ko record ki jagah class rakha, kyunki return pe state badalti hai."
- **Jo abhi jaan-boojh ke skip kar rahe ho**: "Validation abhi sirf constructor mein hai, service-level checks Level 1 demo ke baad."
- **Run se pehle prediction**: "Ye 3 din late hai, toh Rs 30 aana chahiye." Phir run karo. Match hua toh confidence dikhta hai; nahi hua toh debugging bhi live dikhti hai.

### Kaam ke phrases

- "Main ek minute is boundary pe sochta hoon: due date ke din return free hai, toh count `due` ke *agle* din se shuru hoga."
- "Ye `if` yahan likh sakta hoon, par ye rule aage badlega, toh calculator mein rakhta hoon."
- "Pehle happy path chala leta hoon, phir edge cases."
- "Yahan ek race ho sakti hai: do log same loan return karein. Method `synchronized` kar raha hoon, single object lock kaafi hai."
- "Is naam se khush nahi hoon, `process` ki jagah `returnBook` karta hoon."

### Atak gaye toh zor se socho

Stuck hona fail nahi hai. Chup ho jaana fail ke kareeb hai. Bolo:

1. **Problem ko naam do**: "Mujhe holiday skip karte hue din count karne hain, aur abhi soch raha hoon loop karoon ya formula lagaoon."
2. **Simple version pehle**: "Pehle day-by-day loop likhta hoon jo definitely sahi hai. Late days zyada se zyada kuch hafte honge, aur cap ke baad count ka matlab nahi. O(1) formula baad mein agar time bacha."
3. **Ek chhota example haath se**: "Due Saturday, return Wednesday. Sunday band hai. Toh Mon, Tue, Wed, teen din."

Isse interviewer ko pata chalta hai tum kahan ho, aur aksar wo khud ek nudge de deta hai.

### Hint kaise lein

Hint ek gift hai, ego ka sawaal nahi. Jab interviewer bole "kya ye method aur kahin bhi use ho sakta hai?" ya "agar holidays har branch ke alag hon toh?", toh:

- **Ruko aur suno.** Beech mein mat kaato.
- **Apne words mein dohrao**: "Matlab calendar static nahi, branch ke hisaab se inject hona chahiye. Haan, sahi baat hai."
- **Turant apply karo** aur bolo kya badla. Behas mat karo jab tak tumhare paas solid wajah na ho; ho toh politely bolo: "Main isko yahan rakhna chahunga kyunki X, par aap kehte ho toh Y bhi theek hai."

### "Production mein X karta, yahan Y"

Ye phrase tumhe bina time gawaye depth dikhane deta hai:

- "Production mein ye rates DB ya config service se aate, yahan `Map.of` se `RateCard` bana raha hoon."
- "Production mein ye `ConcurrentHashMap` ek repository interface ke peeche hota jiska JPA implementation hota; yahan in-memory theek hai jaisa humne agree kiya."
- "Real system mein fee audit ke liye store karunga, har return pe ek `FeeCharged` event. Abhi sirf return kar raha hoon."

Ek line, phir aage badho. Lamba lecture mat do, interviewer ko poochna ho toh viva mein poochega.

## Har level pe code runnable rakho

Live round mein interviewer kabhi bhi bol sakta hai "chala ke dikhao". Agar us waqt code 15 minute se compile nahi ho raha, toh tumhara sabse strong signal (working code) gaya.

### `main` ek living demo hai

- `main` ko **scenario-wise** likho: `-- Level 1`, `-- Level 2`, `-- edge cases`. Har naye level pe naya section jodo, purana **delete mat karo**. Purane scenarios regression check ka kaam karte hain: Level 3 ke baad bhi Level 1 ke numbers wahi aane chahiye (ya interviewer ke naye rule ke hisaab se badle hon, aur tum bata sako kyun).
- Fixed `Clock` se output deterministic. "Aaj" ki date demo mein fix hai, toh interviewer ke saamne har run same.
- Edge cases ke liye ek chhota `attempt(() -> ...)` helper jo exception ko pakad ke ek line print kare, taaki ek failure poora demo na roke.
- JUnit na ho toh ek `check(boolean, String)` helper kaafi hai:

```java
public class CheckDemo {
    static int passed = 0;

    static void check(boolean condition, String what) {
        if (!condition) throw new AssertionError("FAILED: " + what);
        passed++;
    }

    public static void main(String[] args) {
        check(Math.max(0, -3) == 0, "early return is never negative");
        check(10 * 3 == 30, "3 days late at Rs 10");
        System.out.println(passed + " checks passed");
    }
}
```

### Kabhi bhi kuch minute se zyada broken mat chhodo

- Bade change ko chhote steps mein karo, har step ke baad compile. Jaise Level 2: pehle `Tier` + `Member` banao aur `Loan` mein jodo, compile + run (fee abhi bhi flat). Phir `RateCard`, compile + run. Phir calculator mein rate lookup.
- Purani signature kuch der zinda rakh sakte ho (ek overloaded constructor jo default use kare) taaki baaki code compile hota rahe, phir saaf karo.
- IntelliJ ki refactorings (Rename, Change Signature, Extract Method) use karo. Haath se 6 call sites badalna slow aur error-prone hai.

### Time khatam aur Level 3 aadha

Ye bahut common hai, aur ise handle karne ka tareeka grade hota hai:

1. **Code compile hone wali state mein laao.** Aadha likha method comment out ya `throw new UnsupportedOperationException("Level 3: grace period, in progress")` karo. Broken code ka demo nahi hota.
2. **Jo chal raha hai wo dikhao**: Level 1 aur 2 ka demo chalao.
3. **Level 3 ka plan bolo**, teen cheezein: kaunsi class badlegi, kaunsa naya type aayega, kaise test karoge. "Grace period `RateCard` mein ek int field. Calculator ke `billableDays` mein `openDays - grace`, minimum zero. Demo: due Monday, return Wednesday, grace 2, fee zero."

Compile hota hua Level 2 + saaf plan, aadhe tute Level 3 se hamesha behtar hai.

## Worked example: library late-fee calculator

Ab poora flow ek neutral feature pe, jo is track ke practice problems mein se nahi hai. [mc-01](#/topic/mc-01) ke "same feature, two submissions" mein isi tarah ke late-fee rule ka sirf Level 1 dekha tha (weak vs strong); yahan wahi feature live round ki tarah badhta hai. Interviewer teen levels kholega. Har level pe dekho **kitni classes chhui gayi**.

### Level 1: flat fee per day

::: interview
"Humari library app mein books late return hone pe fine lagana hai. Rs 10 per day. Return karte waqt fine batao, aur jo book abhi bahar hai uska ab tak ka fine bhi."
:::

Clarifying upar wale dialogue mein ho chuki hai. Assumptions: date-level fee, due date tak free, library ka zone, `BigDecimal`, return twice = error.

**Model**, aur har cheez ki wajah:

| Type | Kind | Kyun |
|---|---|---|
| `Money` | record (value object) | `BigDecimal` + scale 2 + "negative nahi" ek jagah. Aage `min`, `plus` yahin judenge |
| `Loan` | class (entity) | Identity (`id`) aur badalti state (`returnedOn`); `markReturned` invariant check karta hai |
| `LateFeeCalculator` | class | **Fee ka rule sirf yahan.** Level 1 pe bas `Money perDay` |
| `LibraryDesk` | service | Loans store, use cases (`returnBook`, `feeSoFar`), "aaj" injected `Clock` se |

Interface ek bhi nahi. Seams: injected `Clock`, `Money` value object, fee rule ek class mein.

```java run
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.*;
import java.time.temporal.ChronoUnit;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;

public class Main {
    // Value object: money is BigDecimal with 2 decimals, never a double
    record Money(BigDecimal amount) {
        Money {
            Objects.requireNonNull(amount, "amount");
            if (amount.signum() < 0) throw new IllegalArgumentException("money cannot be negative: " + amount);
            amount = amount.setScale(2, RoundingMode.HALF_UP);
        }
        static Money of(String value) { return new Money(new BigDecimal(value)); }
        Money times(long n) { return new Money(amount.multiply(BigDecimal.valueOf(n))); }
        @Override public String toString() { return "Rs " + amount.toPlainString(); }
    }

    // Entity: identity + one piece of changing state (returnedOn)
    static final class Loan {
        private final String id;
        private final LocalDate borrowedOn;
        private final LocalDate dueOn;
        private LocalDate returnedOn;                       // null while the book is still out

        Loan(String id, LocalDate borrowedOn, LocalDate dueOn) {
            this.id = Objects.requireNonNull(id, "id");
            this.borrowedOn = Objects.requireNonNull(borrowedOn, "borrowedOn");
            this.dueOn = Objects.requireNonNull(dueOn, "dueOn");
            if (dueOn.isBefore(borrowedOn)) throw new IllegalArgumentException(id + ": due date is before borrow date");
        }

        synchronized void markReturned(LocalDate on) {
            if (returnedOn != null) throw new IllegalStateException(id + " was already returned on " + returnedOn);
            if (on.isBefore(borrowedOn)) throw new IllegalArgumentException(id + ": returned before it was borrowed");
            returnedOn = on;
        }

        synchronized Optional<LocalDate> returnedOn() { return Optional.ofNullable(returnedOn); }
        String id() { return id; }
        LocalDate dueOn() { return dueOn; }
    }

    // The ONE place where the fee rule lives. Level 2 and 3 change mostly this class.
    static final class LateFeeCalculator {
        private final Money perDay;

        LateFeeCalculator(Money perDay) { this.perDay = Objects.requireNonNull(perDay, "perDay"); }

        Money feeFor(Loan loan, LocalDate asOf) {
            LocalDate end = loan.returnedOn().orElse(asOf);    // still out: fee so far
            return perDay.times(daysLate(loan.dueOn(), end));
        }

        private long daysLate(LocalDate due, LocalDate end) {
            return Math.max(0, ChronoUnit.DAYS.between(due, end));
        }
    }

    // Service: storage + use cases. "Today" comes from the injected clock, never LocalDate.now()
    static final class LibraryDesk {
        private final Map<String, Loan> loans = new ConcurrentHashMap<>();
        private final LateFeeCalculator calculator;
        private final Clock clock;

        LibraryDesk(LateFeeCalculator calculator, Clock clock) {
            this.calculator = calculator;
            this.clock = clock;
        }

        void add(Loan loan) {
            if (loans.putIfAbsent(loan.id(), loan) != null) throw new IllegalArgumentException("duplicate loan " + loan.id());
        }

        Money returnBook(String loanId) {
            Loan loan = find(loanId);
            loan.markReturned(today());
            return calculator.feeFor(loan, today());
        }

        Money feeSoFar(String loanId) { return calculator.feeFor(find(loanId), today()); }

        private LocalDate today() { return LocalDate.now(clock); }

        private Loan find(String id) {
            Loan loan = loans.get(id);
            if (loan == null) throw new NoSuchElementException("no loan with id " + id);
            return loan;
        }
    }

    public static void main(String[] args) {
        ZoneId libraryZone = ZoneId.of("Asia/Kolkata");
        // 2026-03-17T19:30Z is already 18 March, 01:00 in the library's time zone
        Clock clock = Clock.fixed(Instant.parse("2026-03-17T19:30:00Z"), libraryZone);
        LibraryDesk desk = new LibraryDesk(new LateFeeCalculator(Money.of("10")), clock);
        System.out.println("today at the library: " + LocalDate.now(clock) + " (UTC date: "
                + LocalDate.ofInstant(clock.instant(), ZoneOffset.UTC) + ")");

        desk.add(new Loan("L1", LocalDate.parse("2026-03-04"), LocalDate.parse("2026-03-18")));
        desk.add(new Loan("L2", LocalDate.parse("2026-03-01"), LocalDate.parse("2026-03-15")));
        desk.add(new Loan("L3", LocalDate.parse("2026-02-24"), LocalDate.parse("2026-03-10")));
        desk.add(new Loan("L4", LocalDate.parse("2026-03-10"), LocalDate.parse("2026-03-24")));

        System.out.println("-- Level 1: flat Rs 10 per day late");
        System.out.println("L1 returned on the due date -> " + desk.returnBook("L1"));
        System.out.println("L2 returned 3 days late     -> " + desk.returnBook("L2"));
        System.out.println("L3 still out, fee so far    -> " + desk.feeSoFar("L3"));
        System.out.println("L4 returned early           -> " + desk.returnBook("L4"));

        System.out.println("-- edge cases");
        attempt(() -> desk.returnBook("L2"));
        attempt(() -> desk.returnBook("L99"));
        attempt(() -> new Loan("L5", LocalDate.parse("2026-03-10"), LocalDate.parse("2026-03-01")));
        attempt(() -> Money.of("-10"));
    }

    static void attempt(Runnable action) {
        try {
            action.run();
            System.out.println("ok");
        } catch (RuntimeException e) {
            System.out.println(e.getClass().getSimpleName() + ": " + e.getMessage());
        }
    }
}
```

```output
today at the library: 2026-03-18 (UTC date: 2026-03-17)
-- Level 1: flat Rs 10 per day late
L1 returned on the due date -> Rs 0.00
L2 returned 3 days late     -> Rs 30.00
L3 still out, fee so far    -> Rs 80.00
L4 returned early           -> Rs 0.00
-- edge cases
IllegalStateException: L2 was already returned on 2026-03-18
NoSuchElementException: no loan with id L99
IllegalArgumentException: L5: due date is before borrow date
IllegalArgumentException: money cannot be negative: -10
```

Demo mein kya bol rahe ho, wo bhi socho:

- **Pehli line time zone ka point prove karti hai.** UTC mein abhi 17 March hai, library mein 18. `LocalDate.now()` server ke default zone se 17 deta aur L2 ka fine Rs 20 aata. Injected `Clock` mein zone bhi aata hai.
- **L4 early return** pe `ChronoUnit.DAYS.between` negative deta hai (`-6`), isliye `Math.max(0, ...)`. Ye boundary demo mein dikhaana zaroori hai.
- **L3 still out** pe "fee so far" wahi calculator deta hai, bas `returnedOn` ki jagah `asOf`. Ek hi rule, do use cases.

### Level 2: member tiers aur maximum cap

::: interview
"Achha, ab members teen type ke hain: Standard, Premium aur Student. Standard Rs 10 per day, Premium Rs 5, Student Rs 2.50. Aur har tier ka ek maximum fine hai, usse zyada nahi lagega: Standard 150, Premium 60, Student 30."
:::

Pehle 30 second clarify: "Cap per loan hai na, per member total nahi?" (Assume: per loan.) "Rates aage badal sakte hain?" (Haan, ops team badlegi.) Isliye rates **enum mein hardcode nahi**, ek `RateCard` config object mein, jo calculator ko constructor se milta hai.

**Kya badla aur kyun:**

| Change | Kahan | Kyun yahi jagah |
|---|---|---|
| `Tier` enum, `Member` record | Naye types | Closed set (teen tiers), member ki identity |
| `Loan` mein `Member member` | `Loan` constructor | Fee tier pe depend karti hai, tier member ka hai |
| `TierRate(perDay, maxFee)`, `RateCard` | Naye records | Config ek object mein, validation constructor mein (har tier ka rate hona chahiye) |
| `Money.min(other)` | `Money` mein ek method | Cap lagana money ka kaam hai, calculator mein `compareTo` mat bikhero |
| Calculator: `Money perDay` → `RateCard` | `LateFeeCalculator` | Wahi seam: rule ek jagah |
| `LibraryDesk` | **Kuch nahi** | Service ko pata bhi nahi chala ki rule badla |

Calculator ka diff bas itna:

```java nocheck
// Level 1
Money feeFor(Loan loan, LocalDate asOf) {
    LocalDate end = loan.returnedOn().orElse(asOf);
    return perDay.times(daysLate(loan.dueOn(), end));
}

// Level 2
Money feeFor(Loan loan, LocalDate asOf) {
    TierRate rate = rateCard.forTier(loan.member().tier());
    LocalDate end = loan.returnedOn().orElse(asOf);
    return rate.perDay().times(daysLate(loan.dueOn(), end)).min(rate.maxFee());
}
```

Bolte hue: "Maine Strategy interface nahi banaya kyunki formula abhi bhi ek hi hai, `rate × days`, capped. Sirf numbers tier pe badalte hain, toh ye data hai, behaviour nahi. Agar kal Student ke liye 'pehla hafta free' jaisa alag formula aaye, tab `FeePolicy` interface extract karunga."

Ye distinction (data vs behaviour) interviewers ko bahut pasand hai. **Numbers badlein toh config; formula badle toh Strategy.**

::: warn
Level 2 pe common galti: `if (tier == STUDENT) fee = fee.min(30) else if (tier == PREMIUM) ...` seedha `LibraryDesk.returnBook` mein. Chal jaata hai, par ab rule do jagah hai (calculator aur service), aur `feeSoFar` mein cap lagana bhool jaoge. Ek rule, ek jagah.
:::

### Level 3: grace period aur closed days

::: interview
"Members complain kar rahe hain. Library Sunday ko band rehti hai, aur kuch holidays pe bhi, toh un dinon ka fine nahi lagna chahiye. Aur sabko 2 din ka grace period do."
:::

Yahan clarifying bahut important hai, kyunki "grace period" ke do matlab ho sakte hain:

| Sawaal | Option A | Option B | Hum kya assume kar rahe hain |
|---|---|---|---|
| Grace ke andar return kiya toh? | Free | Free | Free (dono same) |
| Grace ke baad return kiya toh grace wale din charge? | Haan, due date se poora | Nahi, sirf grace ke baad wale din | **B**: grace ke din kabhi charge nahi |
| Grace calendar days mein ya open days mein? | Calendar | Open days | **Open days**: band library mein grace ka din bhi bekaar jaata |
| Holidays kis branch ke? | Global | Per branch | Abhi ek calendar; per branch = har branch ka alag `LibraryCalendar` object |

Ye table bol ke interviewer se confirm karo. Option A vs B se fees badal jaati hai, aur "aapne galat samjha" Level 3 pe 10 minute kha sakta hai.

**Kya badla:**

- `RateCard` mein `int graceDays`, ek field. Validation: negative nahi.
- Naya `LibraryCalendar(closedWeekdays, holidays)` record, `isOpen(date)` ke saath, aur ek `alwaysOpen()` factory. Calculator ko constructor se milta hai. **Static utility nahi.**
- Calculator ke `daysLate` ki jagah `openDaysLate` (due ke agle din se end tak, sirf open din) aur `billableDays = max(0, openDays - grace)`.
- `Loan`, `Money`, `LibraryDesk`: **kuch nahi badla.**

Neeche final program saare levels ko cover karta hai. Ek baat dhyan se dekho: Level 1 aur Level 2 ke scenarios **usi Level 3 code** pe chal rahe hain, bas config alag hai (flat rate card, grace 0, `alwaysOpen` calendar). Purana behaviour naye code ka ek special case ban gaya; ye "rewrite ke bina absorb" ka sabse saaf saboot hai. Level 1 regression mein cap itna bada rakha hai ki kabhi na lage. Last mein ek concurrency check bhi hai: 8 threads ek hi loan return karte hain, sirf ek jeetna chahiye.

```java run
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.*;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;

public class Main {
    // ---------- value objects (unchanged since Level 1, except min() added in Level 2) ----------
    record Money(BigDecimal amount) {
        Money {
            Objects.requireNonNull(amount, "amount");
            if (amount.signum() < 0) throw new IllegalArgumentException("money cannot be negative: " + amount);
            amount = amount.setScale(2, RoundingMode.HALF_UP);
        }
        static Money of(String value) { return new Money(new BigDecimal(value)); }
        Money times(long n) { return new Money(amount.multiply(BigDecimal.valueOf(n))); }
        Money min(Money other) { return amount.compareTo(other.amount) <= 0 ? this : other; }   // Level 2
        @Override public String toString() { return "Rs " + amount.toPlainString(); }
    }

    // ---------- Level 2: member tiers and a rate card passed in as config ----------
    enum Tier { STANDARD, PREMIUM, STUDENT }

    record Member(String id, Tier tier) {
        Member {
            Objects.requireNonNull(id, "id");
            Objects.requireNonNull(tier, "tier");
        }
    }

    record TierRate(Money perDay, Money maxFee) {
        TierRate {
            Objects.requireNonNull(perDay, "perDay");
            Objects.requireNonNull(maxFee, "maxFee");
        }
    }

    // graceDays added in Level 3: one more field, no new class
    record RateCard(Map<Tier, TierRate> rates, int graceDays) {
        RateCard {
            rates = Map.copyOf(rates);
            for (Tier t : Tier.values())
                if (!rates.containsKey(t)) throw new IllegalArgumentException("rate card has no rate for " + t);
            if (graceDays < 0) throw new IllegalArgumentException("grace days cannot be negative: " + graceDays);
        }
        TierRate forTier(Tier tier) { return rates.get(tier); }
    }

    // ---------- Level 3: which days count, passed in (not a static utility) ----------
    record LibraryCalendar(Set<DayOfWeek> closedWeekdays, Set<LocalDate> holidays) {
        LibraryCalendar {
            closedWeekdays = Set.copyOf(closedWeekdays);
            holidays = Set.copyOf(holidays);
        }
        static LibraryCalendar alwaysOpen() { return new LibraryCalendar(Set.of(), Set.of()); }
        boolean isOpen(LocalDate date) {
            return !closedWeekdays.contains(date.getDayOfWeek()) && !holidays.contains(date);
        }
    }

    // ---------- entity (Level 2: holds a Member) ----------
    static final class Loan {
        private final String id;
        private final Member member;
        private final LocalDate borrowedOn;
        private final LocalDate dueOn;
        private LocalDate returnedOn;                       // null while the book is still out

        Loan(String id, Member member, LocalDate borrowedOn, LocalDate dueOn) {
            this.id = Objects.requireNonNull(id, "id");
            this.member = Objects.requireNonNull(member, "member");
            this.borrowedOn = Objects.requireNonNull(borrowedOn, "borrowedOn");
            this.dueOn = Objects.requireNonNull(dueOn, "dueOn");
            if (dueOn.isBefore(borrowedOn)) throw new IllegalArgumentException(id + ": due date is before borrow date");
        }

        synchronized void markReturned(LocalDate on) {
            if (returnedOn != null) throw new IllegalStateException(id + " was already returned on " + returnedOn);
            if (on.isBefore(borrowedOn)) throw new IllegalArgumentException(id + ": returned before it was borrowed");
            returnedOn = on;
        }

        synchronized Optional<LocalDate> returnedOn() { return Optional.ofNullable(returnedOn); }
        String id() { return id; }
        Member member() { return member; }
        LocalDate dueOn() { return dueOn; }
    }

    // ---------- still the ONE place where the fee rule lives ----------
    static final class LateFeeCalculator {
        private final RateCard rateCard;                    // Level 2: was a single Money perDay
        private final LibraryCalendar calendar;             // Level 3

        LateFeeCalculator(RateCard rateCard, LibraryCalendar calendar) {
            this.rateCard = Objects.requireNonNull(rateCard, "rateCard");
            this.calendar = Objects.requireNonNull(calendar, "calendar");
        }

        Money feeFor(Loan loan, LocalDate asOf) {
            TierRate rate = rateCard.forTier(loan.member().tier());
            return rate.perDay().times(billableDays(loan, asOf)).min(rate.maxFee());
        }

        long billableDays(Loan loan, LocalDate asOf) {
            LocalDate end = loan.returnedOn().orElse(asOf);
            return Math.max(0, openDaysLate(loan.dueOn(), end) - rateCard.graceDays());
        }

        // Level 3: count open days in (due, end]; Level 1 used ChronoUnit.DAYS.between here
        long openDaysLate(LocalDate due, LocalDate end) {
            long count = 0;
            for (LocalDate d = due.plusDays(1); !d.isAfter(end); d = d.plusDays(1))
                if (calendar.isOpen(d)) count++;
            return count;
        }
    }

    // ---------- service: unchanged since Level 1 ----------
    static final class LibraryDesk {
        private final Map<String, Loan> loans = new ConcurrentHashMap<>();
        private final LateFeeCalculator calculator;
        private final Clock clock;

        LibraryDesk(LateFeeCalculator calculator, Clock clock) {
            this.calculator = calculator;
            this.clock = clock;
        }

        void add(Loan loan) {
            if (loans.putIfAbsent(loan.id(), loan) != null) throw new IllegalArgumentException("duplicate loan " + loan.id());
        }

        Money returnBook(String loanId) {
            Loan loan = find(loanId);
            loan.markReturned(today());
            return calculator.feeFor(loan, today());
        }

        Money feeSoFar(String loanId) { return calculator.feeFor(find(loanId), today()); }

        private LocalDate today() { return LocalDate.now(clock); }

        private Loan find(String id) {
            Loan loan = loans.get(id);
            if (loan == null) throw new NoSuchElementException("no loan with id " + id);
            return loan;
        }
    }

    // ---------- demo ----------
    static final ZoneId ZONE = ZoneId.of("Asia/Kolkata");
    // Wednesday 18 March 2026, 11:00 at the library
    static final Clock CLOCK = Clock.fixed(ZonedDateTime.of(2026, 3, 18, 11, 0, 0, 0, ZONE).toInstant(), ZONE);

    static final Member STD = new Member("M-1", Tier.STANDARD);
    static final Member PRE = new Member("M-2", Tier.PREMIUM);
    static final Member STU = new Member("M-3", Tier.STUDENT);

    static Map<Tier, TierRate> tierRates() {
        return Map.of(
                Tier.STANDARD, new TierRate(Money.of("10"), Money.of("150")),
                Tier.PREMIUM, new TierRate(Money.of("5"), Money.of("60")),
                Tier.STUDENT, new TierRate(Money.of("2.50"), Money.of("30")));
    }

    static LocalDate d(String iso) { return LocalDate.parse(iso); }

    public static void main(String[] args) throws Exception {
        System.out.println("today: " + LocalDate.now(CLOCK) + " " + LocalDate.now(CLOCK).getDayOfWeek());

        // Level 1 behaviour = Level 3 code with a flat card, no grace, always open
        TierRate flat = new TierRate(Money.of("10"), Money.of("100000"));
        RateCard flatCard = new RateCard(Map.of(Tier.STANDARD, flat, Tier.PREMIUM, flat, Tier.STUDENT, flat), 0);
        LibraryDesk level1 = new LibraryDesk(new LateFeeCalculator(flatCard, LibraryCalendar.alwaysOpen()), CLOCK);
        System.out.println("-- Level 1 regression: flat Rs 10/day");
        level1.add(new Loan("A1", STD, d("2026-03-04"), d("2026-03-18")));
        level1.add(new Loan("A2", STD, d("2026-03-01"), d("2026-03-15")));
        level1.add(new Loan("A3", PRE, d("2026-02-24"), d("2026-03-10")));
        System.out.println("A1 on due date        -> " + level1.returnBook("A1"));
        System.out.println("A2 3 days late        -> " + level1.returnBook("A2"));
        System.out.println("A3 still out, so far  -> " + level1.feeSoFar("A3"));

        // Level 2 = tier rates + cap, still no grace and always open
        LibraryDesk level2 = new LibraryDesk(new LateFeeCalculator(new RateCard(tierRates(), 0), LibraryCalendar.alwaysOpen()), CLOCK);
        System.out.println("-- Level 2: tier rates and a max cap (10 days late, then 30 days late)");
        level2.add(new Loan("B1", STD, d("2026-02-22"), d("2026-03-08")));
        level2.add(new Loan("B2", PRE, d("2026-02-22"), d("2026-03-08")));
        level2.add(new Loan("B3", STU, d("2026-02-22"), d("2026-03-08")));
        level2.add(new Loan("B4", STD, d("2026-02-02"), d("2026-02-16")));
        level2.add(new Loan("B5", STU, d("2026-02-02"), d("2026-02-16")));
        for (String id : List.of("B1", "B2", "B3", "B4", "B5"))
            System.out.println(id + " -> " + level2.returnBook(id));

        // Level 3 = 2 grace days + closed on Sundays and on a holiday
        LibraryCalendar calendar = new LibraryCalendar(Set.of(DayOfWeek.SUNDAY), Set.of(d("2026-03-13")));
        LateFeeCalculator calc3 = new LateFeeCalculator(new RateCard(tierRates(), 2), calendar);
        LibraryDesk level3 = new LibraryDesk(calc3, CLOCK);
        System.out.println("-- Level 3: 2 grace days, closed Sundays and 2026-03-13");
        Loan c1 = new Loan("C1", STD, d("2026-03-02"), d("2026-03-16"));   // Mon due, 2 open days late
        Loan c2 = new Loan("C2", STD, d("2026-02-28"), d("2026-03-14"));   // Sat due, Sunday skipped
        Loan c3 = new Loan("C3", STD, d("2026-02-25"), d("2026-03-11"));   // Wed due, Sunday + holiday skipped
        Loan c4 = new Loan("C4", PRE, d("2026-02-25"), d("2026-03-11"));
        Loan c5 = new Loan("C5", STU, d("2026-02-25"), d("2026-03-11"));   // still out
        for (Loan loan : List.of(c1, c2, c3, c4, c5)) level3.add(loan);
        for (Loan loan : List.of(c1, c2, c3, c4)) {
            Money fee = level3.returnBook(loan.id());
            System.out.printf("%s %-8s due %s %s: open days late %d, billable %d -> %s%n",
                    loan.id(), loan.member().tier(), loan.dueOn(), loan.dueOn().getDayOfWeek().toString().substring(0, 3),
                    calc3.openDaysLate(loan.dueOn(), LocalDate.now(CLOCK)), calc3.billableDays(loan, LocalDate.now(CLOCK)), fee);
        }
        System.out.println("C5 STUDENT still out, fee so far -> " + level3.feeSoFar("C5"));

        System.out.println("-- edge cases");
        attempt(() -> level3.returnBook("C1"));
        attempt(() -> level3.feeSoFar("C99"));
        attempt(() -> new RateCard(Map.of(Tier.STANDARD, flat), 2));
        attempt(() -> new RateCard(tierRates(), -1));
        attempt(() -> new Loan("C6", null, d("2026-03-01"), d("2026-03-15")));

        System.out.println("-- concurrency: 8 threads return the same loan");
        level3.add(new Loan("C7", PRE, d("2026-03-01"), d("2026-03-15")));
        AtomicInteger ok = new AtomicInteger(), rejected = new AtomicInteger();
        ExecutorService pool = Executors.newFixedThreadPool(8);
        CountDownLatch start = new CountDownLatch(1);
        List<Future<?>> futures = new ArrayList<>();
        for (int i = 0; i < 8; i++) {
            futures.add(pool.submit(() -> {
                start.await();
                try { level3.returnBook("C7"); ok.incrementAndGet(); }
                catch (IllegalStateException e) { rejected.incrementAndGet(); }
                return null;
            }));
        }
        start.countDown();
        for (Future<?> f : futures) f.get();
        pool.shutdown();
        System.out.println("successful returns: " + ok.get() + ", rejected: " + rejected.get());
    }

    static void attempt(Runnable action) {
        try {
            action.run();
            System.out.println("ok");
        } catch (RuntimeException e) {
            System.out.println(e.getClass().getSimpleName() + ": " + e.getMessage());
        }
    }
}
```

```output
today: 2026-03-18 WEDNESDAY
-- Level 1 regression: flat Rs 10/day
A1 on due date        -> Rs 0.00
A2 3 days late        -> Rs 30.00
A3 still out, so far  -> Rs 80.00
-- Level 2: tier rates and a max cap (10 days late, then 30 days late)
B1 -> Rs 100.00
B2 -> Rs 50.00
B3 -> Rs 25.00
B4 -> Rs 150.00
B5 -> Rs 30.00
-- Level 3: 2 grace days, closed Sundays and 2026-03-13
C1 STANDARD due 2026-03-16 MON: open days late 2, billable 0 -> Rs 0.00
C2 STANDARD due 2026-03-14 SAT: open days late 3, billable 1 -> Rs 10.00
C3 STANDARD due 2026-03-11 WED: open days late 5, billable 3 -> Rs 30.00
C4 PREMIUM  due 2026-03-11 WED: open days late 5, billable 3 -> Rs 15.00
C5 STUDENT still out, fee so far -> Rs 7.50
-- edge cases
IllegalStateException: C1 was already returned on 2026-03-18
NoSuchElementException: no loan with id C99
IllegalArgumentException: rate card has no rate for PREMIUM
IllegalArgumentException: grace days cannot be negative: -1
NullPointerException: member
-- concurrency: 8 threads return the same loan
successful returns: 1, rejected: 7
```

Output ko haath se verify karo (interviewer ke saamne bhi yahi karo):

- **B4**: 16 Feb se 18 March = 30 din, Rs 300, Standard cap 150. **B5**: 30 × 2.50 = 75, Student cap 30.
- **C2**: due Saturday 14. Agle din: 15 (Sunday, band), 16, 17, 18. Open days 3, grace 2, billable 1, Rs 10.
- **C3**: due Wednesday 11. Agle din: 12, 13 (holiday), 14, 15 (Sunday), 16, 17, 18. Open: 12, 14, 16, 17, 18 = 5. Billable 3, Rs 30. Premium wahi 3 din × 5 = Rs 15.
- **C5** abhi bahar hai: "fee so far" bhi usi rule se, 3 × 2.50 = Rs 7.50.
- **Concurrency**: `markReturned` `synchronized` hai aur check-then-act (`returnedOn != null` dekho, phir set karo) ek hi lock ke andar, toh 8 mein se exactly ek jeetta hai.

### Change footprint: kis level pe kya chhua

| Class | Level 1 | Level 2 | Level 3 |
|---|---|---|---|
| `Money` | Bana | `min()` joda | — |
| `Loan` | Bana | `Member` field | — |
| `Tier`, `Member`, `TierRate` | — | Naye | — |
| `RateCard` | — | Naya | `graceDays` field |
| `LibraryCalendar` | — | — | Naya |
| `LateFeeCalculator` | Bana | `perDay` → `RateCard`, cap | Day counting → open days, grace |
| `LibraryDesk` | Bana | — | — |

Service ek baar bhi nahi badla. Har level ka logic calculator mein gaya, aur har naya **concept** (tier, rate, calendar) apne type mein. Interviewer yahi table dekhna chahta hai, aur tum ise viva mein khud bol sakte ho: "Teen levels mein service untouched raha, kyunki fee ka rule shuru se ek class mein tha."

### Agar Level 4 aata

Interviewer aage aise twists de sakta hai. Har ek ka "kahan jaayega" jawab tayyar rakho:

- **"Student ka pehla hafta free, phir double rate"**: ab formula alag hai, sirf numbers nahi. Yahan `FeePolicy` interface extract karo (`TierRate` ki jagah per-tier policy), `FlatCappedPolicy` aaj wala logic, `TieredPolicy` naya. Calculator policy ko day count deta hai.
- **"Har branch ka alag holiday list"**: `Map<BranchId, LibraryCalendar>`, ya calculator per branch. `Loan` ko branch pata hona chahiye.
- **"Fine waive karne ka option, reason ke saath, audit ke liye"**: `Loan` pe `waive(reason, by)`, aur fee ka result ek `FeeQuote(amount, billableDays, waived, reason)` record ban jaata hai.
- **"Lakhon loans ke liye roz raat ko overdue list"**: neeche viva wale scale answer dekho.

## Viva aur follow-up questions

Aakhri 5–10 minute. Chhote, seedhe jawab do, aur jo nahi kiya wo imaandari se bolo.

| Sawaal | Model answer |
|---|---|
| **Complexity kya hai?** | `returnBook` aur `feeSoFar`: map lookup O(1), plus day counting O(d) jahan d = due ke baad ke din. d chhota hai aur cap ke baad count ka faayda nahi, toh loop theek hai. Chahiye toh O(1): poore hafte × open days per week + remainder, minus holidays in range (sorted holidays pe binary search, O(log h)). |
| **Thread safety?** | Loans `ConcurrentHashMap` mein, `add` `putIfAbsent` se atomic. `markReturned` `synchronized` hai, check-then-act ek lock mein, toh double return nahi hota. Calculator, `RateCard`, `LibraryCalendar` immutable hain, share karna safe. |
| **Persistence kaise jodoge?** | `LibraryDesk` ke map ko `LoanRepository` interface ke peeche le jaunga (in-memory + JPA implementation). Double return ke liye DB mein conditional update: `UPDATE loan SET returned_on = ? WHERE id = ? AND returned_on IS NULL`, affected rows 0 matlab already returned. |
| **Scale: lakhon loans, roz overdue list?** | Har baar saare loans scan nahi. `due_on` pe index, aur raat ka scheduled job `WHERE returned_on IS NULL AND due_on < today` padhe, notification bheje ([hld-d17](#/topic/hld-d17) job scheduler, [hld-d07](#/topic/hld-d07) notifications). Fee read pe compute karna sasta hai; store tab karo jab audit ya billing chahiye. |
| **Rates change hue toh purane loans?** | Clarify karo: zyada tar "jo rate loan ke waqt tha" sahi hai. Tab rate card version loan ke saath store hoga, ya loan creation pe `TierRate` snapshot. |
| **Testing kaise?** | Calculator pure hai (loan + date in, money out), toh table-driven tests: same day, early, exact grace boundary, Sunday-only gap, holiday, cap boundary. Desk ke liye fixed `Clock`. |
| **Ek cheez jo badlte?** | "Calculator `Money` return karta hai; main `FeeQuote` record return karta (billable days, cap laga ya nahi), taaki receipt aur support ko breakdown mile. Demo mein maine days alag se print kiye, wo isi ki kami hai." |
| **Time zone kyun?** | "Aaj" ka matlab library ka local date hai. Server UTC pe ho toh raat 12 se 5:30 baje tak date ek din peeche hoti, aur fee ek din kam lagti. `Clock` mein zone aata hai, toh ek jagah fix. |

::: tip
"Ek cheez jo badalte" wala sawaal lagbhag pakka aata hai. Pehle se ek jawab tayyar rakho jo **specific** ho (class ka naam, kya badlega). "Main code thoda aur clean karta" jaisa generic jawab kuch nahi batata.
:::

## Common mistakes

- **Bina clarify kiye code**: 20 minute baad pata chala ki grace ka matlab kuch aur tha.
- **Clarify mein 15 minute**: scale, DB, UI, sab pooch liya, aur Level 1 minute 30 pe chala.
- **Level 1 pe framework**: 6 interfaces, factory, abstract class, aur kuch run nahi hota.
- **Rule bikhar gaya**: fee ka ek hissa service mein, ek calculator mein, ek `main` mein. Agla level teen jagah badlega.
- **`LocalDate.now()` / `Instant.now()` seedha**: output har run pe badalta hai, time zone bug chhup jaata hai, test nahi ho sakta.
- **`double` mein paisa**: `0.1 + 0.2` wala bug, aur rounding ka koi control nahi.
- **Static utility mein config**: `DateUtils.HOLIDAYS` hardcoded, aur "per branch holidays" pe sab toot gaya.
- **Purane scenarios delete karna**: Level 3 ke baad Level 1 ka behaviour toot gaya aur pata hi nahi chala.
- **Code 15 minute broken**: interviewer ne "chala ke dikhao" bola aur compile error.
- **Khamosh coding**: interviewer ko nahi pata tum kya soch rahe ho, toh wo hint bhi nahi de paata.
- **Hint pe behas**: hint lena weakness nahi hai; ignore karna red flag hai.
- **Data aur behaviour mix**: har tier ke liye alag Strategy class, jabki sirf numbers alag the.

## Ab practice

Ye chapter process hai; skill practice se aati hai. Is track ke live feature problems isi format pe hain (vague Level 1, phir levels, har level runnable):

1. **[mc-f01](#/topic/mc-f01) SLA breach tracker**: sabse pehle ye karo. Business days, holidays, working hours, time zones, pause/resume: is chapter ki har seam (injected `Clock`, calendar object, status ek jagah) yahan test hoti hai.
2. Phir [mc-f02](#/topic/mc-f02) meeting room booking se [mc-f10](#/topic/mc-f10) battleship tak, order mein.
3. `java.time`, `Clock`, `BigDecimal`, enums with behaviour, custom exceptions: [mc-02](#/topic/mc-02) Java toolkit.
4. Classic 90-minute round ka process: [lld-04](#/topic/lld-04).

Practice ka tareeka: timer lagao (45 ya 60 minute), Level 1 padho, levels aage mat padho. Har level khatam karke hi agla kholo. Aur zor se bolte hue karo, chahe kamre mein koi na ho. Ajeeb lagega, par interview mein yahi aadat kaam aayegi.

## Quick recap

- Live feature round: 45–60 min, interviewer dekh raha hai, ek vague business feature, requirements level by level badhti hain, har level pe working code.
- Grade hota hai: clarifying, model jo change absorb kare, har level pe runnable code, edge cases, communication.
- Clarifying checklist: inputs/outputs, time aur zone, money/precision, scale, concurrency, persistence, validation, "Level 1 ke liye done kya hai". 4–6 sawaal, 3–5 minute.
- "You decide" pe: assumption + wajah + badla toh kahan badlega; aur comment mein likh do.
- Seams shuru mein: injected `Clock`, rule ek class mein, value objects, config/calendar object passed in, status ek method se.
- **Design for the next level, code for this one.** Level 1 pe interfaces ka framework nahi.
- Numbers badlein toh config (`RateCard`); formula badle toh Strategy interface.
- Time plan: Level 1 demo minute ~20–25 tak; har level ke baad run; last 5 minute viva.
- Bolo: kya bana rahe ho aur kyun, kya skip kiya, run se pehle expected output. Stuck ho toh problem ko naam do aur simple version pehle.
- `main` living demo: scenario sections, purane levels regression ki tarah rakho, `attempt` / `check` helpers.
- Time khatam: compile hone wali state, jo chalta hai wo demo, baaki ka plan (class, change, test).
- Worked example: teen levels mein `LibraryDesk` ek baar bhi nahi badla; har rule calculator mein, har concept apne type mein.

::: card
@q Live feature round classic machine coding round se kaise alag hai?
@a Classic round mein poori spec shuru mein milti hai aur 90–120 minute mein poora app banana hota hai, aksar interviewer ke bina. Live feature round 45–60 minute ka hai, interviewer dekh raha hai, ek vague feature milta hai aur requirements level by level aati hain. Yahan grade hota hai ki tum clarify karte ho, har level pe code chalta hai, aur naya level design ko kitna kam hilata hai.
:::

::: card
@q Live feature round mein interviewer kya kya grade karta hai?
@a Clarifying questions aur assumptions, ek model jo naye requirements bina rewrite absorb kare, har level pe working code jo `main` se demo ho, edge cases, code quality (naming, value objects) aur communication: bolte hue code karna aur hint lena.
:::

::: card
@q Clarifying questions ki reusable checklist kya hai?
@a Inputs/outputs, time (date ya instant, kaunsa zone, boundary inclusive?), money/precision, scale, concurrency, persistence, validation aur error behaviour, aur "Level 1 ke liye done kya hai". Sab nahi poochna, jo design badle wahi 4–6 sawaal.
:::

::: card
@q Interviewer bole "you decide", toh kya karoge?
@a Ek reasonable default chuno aur teen cheezein bolo: assumption, uski wajah, aur agar badalna pada toh code mein kahan badlega. Phir code ke upar ASSUMPTIONS comment mein likh do, taaki viva mein reference de sako.
:::

::: card
@q "Level 1 ke liye done kya hai" poochna kyun zaroori hai?
@a Isse scope chhota aur explicit ho jaata hai. Tum aage ke levels (tiers, holidays) pehle se code nahi karte, Level 1 jaldi demo hota hai, aur interviewer ko dikhta hai ki tum scope control kar sakte ho.
:::

::: card
@q Live round mein kaunse seams Level 1 pe hi chhod dene chahiye?
@a Injected `Clock` (kabhi `now()` nahi), business rule ek hi class mein, primitives ki jagah value objects (`Money`), calendar/config object constructor se (static utility nahi), aur status/result ek hi method se compute. Inka kharcha Level 1 pe lagbhag zero hai.
:::

::: card
@q "Design for the next level, code for this one" ka matlab?
@a Design karte waqt agle level socho taaki class boundaries sahi jagah hon (rule calculator mein, config alag). Par code sirf current level ka likho: koi speculative interface ya factory nahi. Naya level aaye tab chhota refactor karo.
:::

::: card
@q Level 1 pe 6 interfaces banana kyun galat hai?
@a Time jaata hai aur 25 minute tak kuch run nahi hota, jo is round ka sabse bada red flag hai. Future galat guess hota hai, toh aadhe interfaces bekaar. Aur interviewer ko simple rule dhoondhne ke liye 8 files padhni padti hain.
:::

::: card
@q Config object kab, Strategy interface kab?
@a Agar sirf numbers badlte hain (rate, cap, grace days) aur formula same hai, toh config/data object (`RateCard`). Agar formula hi badalta hai (pehla hafta free, phir double), toh Strategy interface. Numbers badlein toh config, behaviour badle toh Strategy.
:::

::: card
@q Static utility (`DateUtils.isHoliday`) live round mein problem kyun hai?
@a Static method mein config hardcode ho jaata hai aur test mein badal nahi sakte. Jab requirement aati hai "har team/branch ki alag holiday list", toh har call site badalni padti hai. Calendar ko object banao aur constructor se inject karo: per branch alag object, test mein alag object.
:::

::: card
@q `LocalDate.now()` ki jagah `LocalDate.now(clock)` kyun?
@a Injected `Clock` se demo aur tests deterministic hote hain, "8 ghante baad kya hoga" jaise scenarios chal sakte hain, aur clock ka zone "aaj" ka sahi matlab deta hai. `now()` server ke default zone pe chalta hai: UTC server pe IST ki date raat 12 se 5:30 tak ek din peeche hoti hai.
:::

::: card
@q 45 minute ke live round ka rough time plan?
@a Clarify 0–5, model + skeleton 5–9, Level 1 code + demo 9–20, Level 2 20–30, Level 3 30–40, wrap-up/viva 40–45. Level 1 ka demo minute ~20 tak ho jaana chahiye, warna scope kaato.
:::

::: card
@q Coding karte hue kya narrate karna chahiye?
@a Har line nahi. Kya bana rahe ho aur kyun, kaunsa decision liya aur alternative kya tha, kya jaan-boojh ke skip kiya, aur run se pehle expected output. Isse interviewer reasoning grade kar paata hai aur galat direction pe jaldi hint de paata hai.
:::

::: card
@q Atak jao toh kya karo?
@a Chup mat ho. Problem ko naam do ("holiday skip karte hue din count karne hain"), simple sahi version pehle likho (day-by-day loop), aur ek chhota example haath se chalao. Isse interviewer ko pata chalta hai tum kahan ho aur wo nudge de sakta hai.
:::

::: card
@q Interviewer hint de toh kaise react karo?
@a Ruko aur poora suno, apne words mein dohrao, turant apply karo aur bolo kya badla. Behas sirf tab jab solid wajah ho, aur tab bhi politely. Hint ignore karna red flag hai, hint lena nahi.
:::

::: card
@q `main` ko "living demo" kaise banate ho?
@a Scenario-wise sections (`-- Level 1`, `-- Level 2`, `-- edge cases`), fixed `Clock` se deterministic output, exceptions ke liye `attempt` helper, aur purane levels ke scenarios kabhi delete nahi karte, taaki wo regression check ka kaam karein.
:::

::: card
@q Time khatam aur Level 3 aadha likha hai, toh?
@a Pehle code ko compile hone wali state mein laao (aadha method comment out ya `UnsupportedOperationException`). Jo levels chal rahe hain unka demo do. Phir Level 3 ka plan bolo: kaunsi class badlegi, kaunsa naya type, kaise test karoge. Compile hota Level 2 + saaf plan, tute Level 3 se behtar hai.
:::

::: card
@q Late-fee example mein double return ka race kaise roka?
@a `Loan.markReturned` `synchronized` hai aur check (`returnedOn != null`) aur act (`returnedOn = on`) ek hi lock ke andar hain. 8 threads ek saath return karein toh exactly ek jeetta hai, baaki ko `IllegalStateException`. DB mein yahi `UPDATE ... WHERE returned_on IS NULL` se hota.
:::

::: card
@q Lakhon loans ho toh overdue fines/alerts kaise scale karoge?
@a Har request pe scan nahi. `due_on` pe index, aur ek scheduled job `returned_on IS NULL AND due_on < today` wale loans uthaye aur notifications bheje. Fee read pe compute karna sasta hai; store tab karo jab audit/billing ke liye snapshot chahiye.
:::

::: quiz
@q Interviewer bolta hai: "Library mein late fee lagao, Rs 10 per day." Sabse pehla achha kadam kya hai?
@options
- Turant `FeePolicy` interface aur `FeePolicyFactory` banana, taaki aage ke rules aa sakein
- 3–4 targeted sawaal (din ya ghanta, "aaj" kis zone mein, book abhi bahar ho toh kya), assumptions bolna aur Level 1 scope confirm karna
- Database schema aur REST API design karna
- Bina kuch pooche `main` mein fee ka formula likh dena
@answer 2
@explain Vague requirement pe chhote, design badalne wale sawaal aur scope confirm karna is round ka pehla grade hai. Interfaces pehle banana over-engineering hai, DB/REST out of scope hai, aur bina clarify code karna galat cheez bana sakta hai.
:::

::: quiz
@q Level 2 mein interviewer bolta hai: "Teen member tiers, har tier ka alag per-day rate aur maximum cap." Formula `rate × days`, capped, sabke liye same hai. Sabse achha design?
@options
- Har tier ki alag `FeeStrategy` class
- `LibraryDesk.returnBook` mein `if (tier == ...)` chain
- `Tier` enum ke andar rates hardcode karna aur `static` method se fee nikalna
- `RateCard` config object (tier → rate, cap) jo calculator ko constructor se mile
@answer 4
@explain Sirf numbers badal rahe hain, behaviour nahi, toh ye data hai: config object sahi hai. Strategy tab jab formula alag ho. Service mein `if` rule ko bikherta hai. Enum mein hardcode karne se ops rates nahi badal sakte aur test mein alag config nahi de sakte.
:::

::: quiz
@q Server UTC pe chalta hai, library IST (UTC+5:30) mein. Instant `2026-03-17T19:30:00Z` pe `LocalDate.now()` (server default zone UTC) kya dega, aur library ke hisaab se sahi date kya hai?
@options
- 2026-03-17, aur sahi date 2026-03-18 hai
- Dono 2026-03-18
- Dono 2026-03-17
- 2026-03-18, aur sahi date 2026-03-17 hai
@answer 1
@explain 19:30 UTC + 5:30 = agle din 01:00 IST, toh library ke liye 18 March hai. UTC default zone 17 deta hai, aur fee ek din kam lagti. Isliye `Clock` mein library ka zone inject karo aur `LocalDate.now(clock)` lo.
:::

::: quiz
@q Grace 2 open days hai, library Sunday ko band. Book due Saturday thi, Wednesday ko return hui (koi holiday nahi). Grace ke din kabhi charge nahi hote. Standard rate Rs 10/day. Fee?
@options
- Rs 40
- Rs 20
- Rs 10
- Rs 0
@answer 3
@explain Due ke agle din: Sunday (band), Monday, Tuesday, Wednesday, toh 3 open days late. Grace 2 ghatao, billable 1, Rs 10.
:::

::: quiz
@q 60 minute ke live round mein minute 22 ho gaye aur abhi tak kuch run nahi hua, kyunki tum Level 1 ke saath tiers aur holidays ka support bhi likh rahe the. Sabse sahi move?
@options
- Sab chhod ke naye sire se shuru karna
- Interviewer ko bolna ki last mein sab ek saath chalaoge
- Scope kaat ke Level 1 ka minimum compile + run karna, extra code abhi hata dena ya comment karna
- Time bachane ke liye bolna band karke tez type karna
@answer 3
@explain Working code har level pe is round ka sabse bada signal hai. Speculative code hatao, Level 1 chalao aur demo do. Rewrite time barbaad karta hai, "last mein chalaunga" risky hai, aur khamosh coding communication ka score girati hai.
:::

::: quiz
@q Teen levels ke baad bhi `LibraryDesk` service ek baar nahi badli. Iski asli wajah kya thi?
@options
- Service mein pehle se saare future rules ke `if` likhe the
- Fee ka rule shuru se ek hi class (`LateFeeCalculator`) mein tha, aur naye concepts apne types (`RateCard`, `LibraryCalendar`) mein aaye
- Service `static` thi
- Har level pe naya service class banaya gaya
@answer 2
@explain "Rule ek jagah" wala seam: service sirf use cases orchestrate karti hai aur fee calculator se maangti hai. Har naya requirement calculator ya naye value/config type mein gaya. Pehle se `if` likhna over-engineering hai, aur static ya naye service se ye benefit nahi milta.
:::

::: quiz
@q Live round ke end mein Level 3 aadha likha hai aur code compile nahi ho raha. 3 minute bache hain. Kya karoge?
@options
- Aadhe code ko comment out ya `UnsupportedOperationException` karke compile karwana, Level 1–2 ka demo chalana, aur Level 3 ka plan bolna
- Compile error theek karne mein bache 3 minute lagana
- Bolna ki code ghar jaake theek karke bhej doge
- Level 1–2 ka code delete karke sirf Level 3 pe focus karna
@answer 1
@explain Compile hota hua kaam + saaf plan (kaunsi class, kya change, kaise test) sabse strong ending hai. Error ke peeche bhaagne mein demo hi nahi hoga, aur purana code delete karna jo chal raha tha wo bhi kho deta hai.
:::

::: quiz
@q Interviewer hint deta hai: "Agar har branch ki holidays alag hon toh?" Tumhara calendar ek static class hai jisme holidays hardcoded hain. Sabse achha response?
@options
- "Abhi ek hi branch hai, toh ye zaroori nahi" bolke aage badhna
- Har call site pe `if (branch == ...)` jodna
- Hint dohrana, `LibraryCalendar` ko object banana jo constructor se inject ho (per branch ek), aur bolna kya badla
- `static` map mein saari branches ki holidays daalna
@answer 3
@explain Hint suno, dohrao, apply karo. Calendar ko object banane se per-branch config aur testing dono aate hain. Hint ko dismiss karna red flag hai; `if` chains aur static map wahi static problem aage badhate hain.
:::

::: quiz
@q Viva mein poocha: "Ek hi loan do counters se ek saath return ho toh?" Tumhare code mein `Loan.markReturned` `synchronized` hai. DB pe le jaane par same guarantee kaise doge?
@options
- Java `synchronized` hi kaafi hai, chahe kitne servers hon
- Pehle `SELECT` karke check, phir alag `UPDATE`
- Har request pe poori table lock
- `UPDATE loan SET returned_on = ? WHERE id = ? AND returned_on IS NULL` aur affected rows check karna
@answer 4
@explain Conditional update check-then-act ko ek atomic statement bana deta hai; 0 rows matlab kisi aur ne pehle return kar diya. `synchronized` sirf ek JVM ke andar kaam karta hai. SELECT phir UPDATE mein wahi race hai, aur table lock bahut mehenga hai.
:::

::: quiz
@q Live round mein run karne se pehle "ye 3 din late hai, toh Rs 30 aana chahiye" bolne ka kya faayda hai?
@options
- Koi faayda nahi, output khud bata dega
- Interviewer ko dikhta hai ki tum logic samajhte ho, aur output match na ho toh bug turant pakda jaata hai
- Isse code tez chalta hai
- Ye sirf tab zaroori hai jab tests na hon
@answer 2
@explain Prediction tumhari understanding dikhata hai aur mismatch ko turant visible karta hai, jo live debugging ka achha signal hai. Iska speed ya tests ke hone se koi lena-dena nahi.
:::
