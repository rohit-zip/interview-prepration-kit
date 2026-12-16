# How AI-assisted and code-comprehension rounds work

Kuch saal pehle tak coding round ka matlab tha: ek khaali editor, ek problem, aur tum. Ab ek naya round aa raha hai jisme editor khaali nahi hai. Tumhe ek **chhota sa multi-file repo** milta hai jo kisi aur ne likha hai, usme tests hain (kuch fail ho rahe hain), ek multi-part task hai, aur editor ke side mein ek **AI assistant** ka chat pane khula hai. Kaam: code samjho, bug pakdo, feature jodo, kuch slow ho toh fast karo, aur poore time bolte raho ki kya kar rahe ho aur kyun.

Pehli baar sunke lagta hai "ye toh aasaan hai, AI sab kar dega". Asal mein ulta hai. Jab sabke paas same AI hai, toh AI ka output tumhe alag nahi karta. Tumhe alag karta hai ye ki **tum kya poochte ho, AI ke jawab ko kaise jaanchte ho, aur kab usko mana karte ho**. Interviewer ye dekhta hai ki tum ek senior engineer ki tarah AI ko ek tez par kabhi kabhi galat junior ki tarah use karte ho, ya ek magic box ki tarah jisme stack trace daalo aur jo bhi nikle accept kar lo.

Is chapter mein: ye rounds kyun aaye, abhi tak kaunse formats report hue hain (aur kitna pakka pata hai), 60 minute ka round minute by minute kaise chalta hai, rubric (kya strong dikhta hai, kya weak), ek worked example jisme AI ka "fix" symptom chhupa deta hai par bug wahin rehta hai, baaki rounds se farak, candidates kaise fail hote hain, rules of the road, aur is site pe 2 hafte mein kaise prepare karein.

Is track ke baaki chapters isi foundation pe bante hain: [ai-02](#/topic/ai-02) anjaan code tez padhna, [ai-03](#/topic/ai-03) round mein AI ke saath kaam karna, [ai-04](#/topic/ai-04) debugging method, [ai-05](#/topic/ai-05) coding agents ke saath kaam, [ai-06](#/topic/ai-06) "spot the AI bug" drills. Phir practice repos ([ai-p01](#/topic/ai-p01) se aage). Agar LLMs andar se kaise chalte hain (tokens, context window, kyun galat bolte hain) ye samajhna hai, toh [AI Engineering](#/topic/aie-01) track dekho: wahi samajh tumhe batati hai ki assistant kab bharosemand hai aur kab nahi.

## Ye rounds kyun aaye

Seedhi baat: **AI tools ab har IDE mein hain**, aur zyadatar companies ke engineers rozana inhe use karte hain: autocomplete, chat, "explain this file", "write a test for this". Ab agar kaam aise hota hai, toh interview mein khaali editor aur "AI band rakho" thoda nakli lagta hai. Companies ka sawaal badal gaya hai:

- Pehle sawaal tha: "Kya ye banda bina madad ke algorithm likh sakta hai?"
- Ab ek naya sawaal juda hai: "Kya ye banda **AI ke saath** sahi, safe, maintainable kaam kar sakta hai? Ya AI ke galat output ko production tak jaane dega?"

Iske teen practical reasons hain:

1. **Real kaam ka zyada hissa padhna hai, likhna nahi.** Ek naye team mein join karo toh pehle mahine tum lakhon lines ke codebase mein ek bug dhoondte ho, kisi aur ki class mein chhota feature jodte ho. Khaali editor mein LeetCode isko test nahi karta. Multi-file repo karta hai.
2. **AI ne likhna sasta kar diya, jaanchna mehenga.** AI 30 second mein 40 lines de deta hai. Un 40 lines mein ek galat boundary, ek `null` jo kahin aur se aata hai, ya ek race condition ho sakti hai. Jo engineer ye pakad le, wo valuable hai. Jo sab accept kar le, wo risk hai.
3. **Purane rounds mein AI se cheating ka dar.** Online assessments aur remote rounds mein candidates chupke se AI use karte the. Kuch companies ne socha: chupane ki jagah khul ke de do, aur round aisa banao ki AI hone ke baad bhi skill dikhe.

::: note
Ye round "AI kitna achha hai" ka test nahi hai. Ye **tumhari judgment** ka test hai: kya padha, kya poochha, kya accept kiya, kya reject kiya, aur kyun. AI sirf ek tool hai jo kamre mein rakha hai, jaise documentation ya debugger.
:::

## Abhi tak kaunse formats report hue hain

Ye area tezi se badal raha hai, aur ek baat dhyan se samjho: kuch cheezein company ne **khud on the record** kahi hain, aur kuch sirf **candidates ke reports aur prep sites** se aati hain. Dono mein farak hai. Official cheez pe plan bana sakte ho; reported cheez pe sirf andaaza. Details team, level aur location ke hisaab se alag hoti hain, aur kuch mahine mein badal bhi jaati hain, isliye neeche ki table ek dated note box mein hai.

Pattern jo stable hai: **Amazon ne apne assessment mein AI assistant officially jod diya hai, Google pilot kar raha hai, aur Meta ka AI-enabled round widely reported hai.** Saath hi ulti dishaa ka trend bhi hai: kai companies AI se cheating ke darr se kam se kam ek round **in-person** wapas la rahi hain. Matlab dono taraf ki taiyari chahiye: AI ke saath kaam karna, aur bina AI ke fundamentals.

::: note
**Current as of Dec 2026** (docs/ai-facts.md, A1–A13). "Official" = company ka apna post ya on-the-record statement; "reported" = candidates aur prep sites.

| Company | Kya pata hai | Kitna pakka |
|---|---|---|
| **Amazon** | Company ke apne post (22 Jan 2026) ke mutabik software-engineer technical assessment mein ab candidates ek **interactive AI assistant ke saath real coding platform** pe kaam karte hain. Candidates batate hain ki OA mein ek existing repo ko debug karke tests pass karwane ka task hota hai, saath mein ek DSA question; assistant code samjhata hai par reportedly fix khud nahi likhta. Bahar ke AI tools pe ban Amazon ke internal interview guidelines se aata hai (Feb 2025 mein report hua). | AI assistant: **official**. Task ka shape, timing aur "fix nahi likhta": **reported**, country/level ke hisaab se alag. Outside-AI ban: reported. |
| **Google** | Ek **code-comprehension round ka pilot** (H2 2026 se, select junior/mid roles, select US teams): candidate **Gemini** use karke ek existing codebase padhta, debug aur optimize karta hai. Saath mein Googleyness & Leadership round mein past work pe technical design discussion. Sundar Pichai ne June 2025 mein kaha tha ki kam se kam ek round in-person hoga. | Pilot: **official** (internal document report hua, company ne on the record confirm kiya ki process evolve ho raha hai). India mein ye pilot hai ya nahi: pata nahi. Baaki rounds mein AI ban hai, ye likely hai par kahin explicitly nahi likha. |
| **Meta** | Company ne July 2025 mein on the record kaha ki wo AI assistant wala coding interview **test** kar rahi hai. Reports ke mutabik: CoderPad mein ~60 minute, file explorer + editor + AI chat panel (AI khud files edit nahi karta), ek multi-file repo pe multi-part problem, aur ye do onsite coding rounds mein se ek ki jagah leta hai; doosre coding round mein AI nahi. | Testing: **official**. Format: **reported** (prep sites, vendor blog). "AI use karna expected hai" pe reports mein jhagda hai: kuch kehte hain optional hai. Languages ki list confirm nahi. |
| **Canva** | Apne engineering blog (June 2025) pe: backend, ML aur frontend candidates se ek "AI-Assisted Coding" interview mein AI tools (Copilot, Cursor, Claude) use karne ki **ummeed** hai. | **Official**. |
| **Anthropic** | Stage ke hisaab se: application ka pehla draft khud likho phir AI se refine karo; take-home aur live interviews mein AI tab tak nahi jab tak bola na jaaye. | **Official** (candidate guidance page). |
| **Shopify** | AI copilots ke saath pair-programming style interview. | **Reported** (podcast remarks, third-party summaries). |
| Baaki | Kuch companies OA ya take-home mein AI allow karti hain, kuch explicitly mana karti hain, kuch in-person pe wapas gayi hain. | Company se company alag. |
:::

::: warn
**Recruiter se confirm karo.** Loop schedule hote hi poochho: "Is there an AI-assisted round in my loop? What tools are allowed, and which editor will I use?" Recruiter aksar prep material bhi bhejte hain. Kisi blog ya forum ka format pakka maan ke prepare mat karo; ye chapter tumhe **skills** deta hai jo kisi bhi variation mein kaam aayein.
:::

### Teen variations jo dikhti hain

Reports mein teen shapes baar baar aati hain. Tumhara round inme se ek ya mix ho sakta hai:

| Variation | Kya milta hai | Focus |
|---|---|---|
| **AI-enabled coding round** (live, interviewer ke saath) | Multi-file repo, tests, 2–4 parts, AI chat pane | Problem solving + AI ka sahi use + verification + bolna |
| **Code comprehension round** | Anjaan codebase, sawaal jaise "ye function kya karta hai", "bug kahan hai", "feature X kahan jodoge" | Padhna, mental model banana, explain karna; code likhna kam |
| **AI-assisted OA / debug task** (no interviewer) | Timed environment, repo, failing tests, AI allowed | Tests green karna, sahi fix, kabhi written explanation |

OA wale variation mein koi sun nahi raha, par explanation phir bhi matter karti hai: kabhi ek short written note maanga jaata hai ("what was the root cause?"), aur code reviewer ki nazar se check ho sakta hai. Wahan bhi "test green ho gaya" kaafi nahi hai, fix sahi jagah hona chahiye.

## Round ka shape: ek typical 60 minute session

Setup kuch aisa hota hai (reports aur general pattern ke hisaab se):

- **Repo**: 5–15 files, kuch packages. Ek domain jaise inventory, booking, log processing, cache, rate limiter. Code realistic hai: thoda messy, kuch helper classes, kuch tests.
- **Task**: ek README ya prompt mein 2–4 parts, aksar badhti difficulty mein. Typical: Part 1 "ye failing tests pass karao", Part 2 "ye feature jodo", Part 3 "ye slow hai, fast karo" ya "ye edge case handle karo".
- **Tools**: editor, terminal ya "Run tests" button, AI chat pane. Kabhi AI inline completion bhi.
- **Interviewer**: dekh raha hai, sawaal poochta hai, kabhi hint deta hai. Uske notes mein tumhare prompts bhi hote hain.

Ek realistic time plan:

| Minute | Phase | Kya karna hai |
|---|---|---|
| 0–3 | Task padho | README/prompt poora padho. Parts gin lo. Ambiguity ho toh abhi poochho. |
| 3–10 | **Repo mein orient** | File tree dekho, entry point dhoondo, main domain classes aur tests ke naam padho. 2 line ka mental model **bolo**. |
| 10–12 | **Tests chalao** | Baseline dekho: kitne pass, kitne fail, kya error. Abhi koi code mat badlo. |
| 12–25 | **Part 1: bug fix** | Failing test padho → code mein trace karo → hypothesis bolo → narrow fix (khud ya AI se) → tests dobara. |
| 25–45 | **Part 2: feature** | Plan bolo (kaunsi class, kaunsa method), AI se chhote steps mein code, har step pe diff padho aur test chalao. Naye feature ke liye 1–2 test khud jodo. |
| 45–55 | **Part 3: optimize / edge case** | Bottleneck pehchaano (complexity bolo), fix, tests, ek line mein trade-off. |
| 55–60 | **Wrap up** | Kya kiya, kya bacha, aur time hota toh kya karte (aur tests, refactor, concurrency). |

Har company ke parts alag honge, par ye loop har part pe chalta hai:

```mermaid
flowchart LR
    A[Read the code] --> B[Run the tests]
    B --> C["Hypothesis, said aloud"]
    C --> D[Narrow prompt or own edit]
    D --> E[Read the diff]
    E --> F[Run the tests again]
    F -->|still wrong| C
    F -->|green| G[Explain the change]
```

::: tip
Ek simple rule yaad rakho: **har AI output ke baad ek verification step**. Diff padhna, test chalana, ya ek edge case haath se sochna. Agar tumne AI se kuch liya aur uske baad koi verification nahi kiya, toh interviewer ke notes mein wahi line jaayegi: "accepted AI output without checking".
:::

### 45 minute ho toh

Parts kam hote hain (aksar 2) ya chhote. Orient 5 minute, tests 2 minute, Part 1 ~12 minute, Part 2 ~20 minute, wrap up 3–5 minute. Orient ko skip karna sabse badi galti hai: 5 minute padhne se baaki 40 minute tez jaate hain.

### Interviewer ke saath shuruaati 60 second

::: interview
Achha opening kuch aisa sunai deta hai: "Main pehle 5–7 minute repo samjhunga: entry point, main classes, aur tests. Phir tests chala ke baseline dekhunga. AI ko main specific sawaalon ke liye use karunga, jaise kisi method ka behaviour confirm karna ya chhota boilerplate, aur har suggestion ko test se verify karunga. Kya AI ke use pe koi restriction hai, ya kuch specific dekhna chahte hain?"
:::

Isse interviewer ko teen cheezein mil jaati hain: tumhare paas method hai, tum AI ko blindly use nahi karoge, aur tumne rules pooch liye.

## Kya grade hota hai

Exact rubric companies public nahi karti. Par reports, recruiter prep material aur common sense se ye signals baar baar aate hain: **prompt karne se pehle samajhna, narrow prompts, galat ya "almost right" AI output pakadna, tests chalana, aur bolke samjhana**. Neeche ek working rubric hai jo in sabko cover karta hai.

| Criterion | Strong signal | Weak signal |
|---|---|---|
| **Understanding before prompting** | Pehle 5–10 minute file tree, entry point, tests padhe; mental model bola: "request yahan aati hai, ye service ye map update karti hai" | Pehle minute mein poora task AI mein paste kar diya |
| **Problem decomposition** | Task ko chhote steps mein toda: "pehle failing test samjhunga, phir fix, phir feature ka data model" | "Feature bana do" ek hi prompt mein, ek bada diff |
| **Prompt quality** | Specific: kaunsi file, kaunsa method, constraint kya hai, kya *nahi* badalna. Context jitna zaroori, utna hi | Vague: "fix this", "make it better", ya poori files paste |
| **Verification** | Har change ke baad tests chalaye; diff line by line padha; AI ki ek galti pakdi aur boli; edge case khud socha | Diff padhe bina accept; tests nahi chalaye; "AI ne kaha toh sahi hoga" |
| **Code quality of the final change** | Chhota, focused diff; existing style aur abstractions follow kiye; naya test joda | Unrelated files badal di, duplicate logic, try/catch se error chupa diya |
| **Communication** | Sochte hue bola; har AI suggestion pe "main isse accept kar raha hoon kyunki..." ya "ye galat hai kyunki..." | Lambi khamoshi; AI ka code explain nahi kar paaye |
| **Time management** | Parts ke beech time check; atke toh hint maanga ya simpler approach li; Part 1 pe 40 minute nahi lagaye | Ek part pe poora time; end mein kuch bhi working nahi |

### Do baatein jo rubric se dikhti nahi par matter karti hain

- **AI use ka amount kam ya zyada hona khud mein score nahi hai.** Kuch candidates sochte hain "AI kam use karunga toh impress honge". Reports ke mutabik interviewer ye dekhte hain ki tum AI ko *sahi jagah* use karo: boilerplate, API yaad dilana, ek hypothesis confirm karna, test cases sujhana. Bilkul use na karna bhi ek signal hai: shayad tum tool se comfortable nahi ho, ya time waste kar rahe ho.
- **Root cause vs symptom.** Test green karna kaafi nahi. Interviewer poochega "bug kya tha?" Agar tum bolo "NullPointerException aa raha tha, maine `getOrDefault` laga diya", toh wo poochega "null kyun aa raha tha?" Neeche wala worked example exactly isi pe hai.

::: interview
Viva mein aksar aata hai: "Is change mein AI ne kya likha aur tumne kya? Koi suggestion reject kiya?" Ek concrete example ready rakho: "Usne `getOrDefault` sujhaya tha, par usse crash ki jagah galat answer aata, toh maine reject kiya aur key normalisation fix kiya." Ye ek line tumhari poori verification skill dikha deti hai.
:::

## Worked example: AI ka "fix" jo symptom chhupata hai

Ek chhota scenario jo is round ka core skill dikhata hai. Repo mein ek coupon service hai. Part 1: "Customers report karte hain ki valid coupon codes kabhi kabhi fail ho jaate hain. Failing tests ko pass karao."

Tests chalaye, output:

```text
PASS sameCaseLookup
FAIL lowerCaseLookup
  java.lang.NullPointerException: Cannot invoke "java.lang.Integer.intValue()"
  because the return value of "java.util.Map.get(Object)" is null
    at CouponBook.usesLeft(CouponBook.java:14)
FAIL redeemOnce
  java.lang.NullPointerException: ... at CouponBook.usesLeft(CouponBook.java:14)
    at CouponBook.redeem(CouponBook.java:18)
FAIL unknownCode
  java.lang.NullPointerException: ... at CouponBook.usesLeft(CouponBook.java:14)
1/4 passed
```

Code kuch aisa hai:

```java
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;

class CouponBook {
    private final Map<String, Integer> uses = new HashMap<>();

    void add(String code, int count) {
        if (count <= 0) throw new IllegalArgumentException("count must be positive");
        uses.merge(code.trim().toUpperCase(Locale.ROOT), count, Integer::sum);
    }

    int usesLeft(String code) {
        return uses.get(code);
    }

    boolean redeem(String code) {
        int left = usesLeft(code);
        if (left == 0) return false;
        uses.put(code, left - 1);
        return true;
    }
}
```

### Weak candidate ka raasta

Candidate stack trace aur sirf `usesLeft` method copy karke AI se poochta hai:

```text
Fix this NullPointerException:
java.lang.NullPointerException ... at CouponBook.usesLeft(CouponBook.java:14)

int usesLeft(String code) {
    return uses.get(code);
}
```

AI ka jawab bilkul reasonable lagta hai:

```java nocheck
// AI suggestion: avoid the NPE by returning a default when the key is missing.
int usesLeft(String code) {
    return uses.getOrDefault(code, 0);
}
```

Candidate accept karta hai, tests chalata hai: NPE gayab. "Fixed!" Par ab kya hua? `usesLeft("save10")` jab coupon `add("save10", 5)` se joda gaya tha, **0 return karta hai**. Matlab customer ko bola gaya "coupon khatam ho gaya", jabki 5 uses bache hain. Crash tha, ab **silent wrong answer** hai, jo production mein crash se bhi bura hai: koi alert nahi bajega, bas customers chupchap naraaz honge.

AI galat kyun nikla? Kyunki usko **sirf ek method** dikhaya gaya tha. Us method ke andar se dekho toh `null` ka matlab "key nahi hai" hi lagta hai, aur `getOrDefault` textbook fix hai. Bug us method mein tha hi nahi: bug `add` aur `usesLeft` ke **beech ke contract** mein tha.

### Strong candidate ka raasta

1. **Symptom se sawaal banao**: "NPE `uses.get(code)` pe hai, matlab map mein key nahi mili. Par test ne pehle `add("save10", 5)` kiya tha. Toh key gayi kahan?"
2. **Data flow trace karo**: `add` dekho. Key `code.trim().toUpperCase(Locale.ROOT)` se store hoti hai, yaani `"SAVE10"`. `usesLeft` raw `"save10"` se dhoondhta hai. **Write path normalise karta hai, read path nahi.**
3. **Hypothesis bolo**: "Root cause: key normalisation sirf `add` mein hai. `usesLeft` aur `redeem` raw code use karte hain. `redeem` mein toh `put(code, ...)` ek doosri key `"save10"` bhi bana dega. `getOrDefault` crash hata dega par answer galat rahega."
4. **Narrow prompt** (agar AI use karna hai):

```text
In CouponBook, add() stores keys as code.trim().toUpperCase(Locale.ROOT), but usesLeft()
and redeem() look up the raw code. Extract a private static key(String code) helper
that does that normalisation (and rejects null/blank), and use it in all three methods.
Do not change the public method signatures or the behaviour for unknown codes
(usesLeft should return 0, redeem should return false).
```

5. **Diff padho aur tests chalao**, plus ek edge case khud jodo: "unknown code pe 0", "redeem ke baad uppercase lookup".
6. **Bolke close karo**: "Bug ek inconsistent key tha, NPE uska symptom tha. Fix ek jagah normalisation hai, taaki naya method bhi galti na kar sake."

### Demo: teeno versions same tests pe

Neeche ek runnable `Main` hai jisme teen versions hain: repo wala buggy code, AI ka `getOrDefault` patch, aur sahi fix. Chaaron tests har version pe chalte hain.

```java run
import java.util.*;
import java.util.function.Supplier;

public class Main {
    interface Coupons {
        void add(String code, int uses);
        int usesLeft(String code);
        boolean redeem(String code);
    }

    // As found in the repo: add() normalises the code, the readers do not.
    static class BuggyCouponBook implements Coupons {
        private final Map<String, Integer> uses = new HashMap<>();

        public void add(String code, int count) {
            if (count <= 0) throw new IllegalArgumentException("count must be positive");
            uses.merge(code.trim().toUpperCase(Locale.ROOT), count, Integer::sum);
        }

        public int usesLeft(String code) {
            return uses.get(code);
        }

        public boolean redeem(String code) {
            int left = usesLeft(code);
            if (left == 0) return false;
            uses.put(code, left - 1);
            return true;
        }
    }

    // The AI's suggestion: "use getOrDefault to avoid the NullPointerException".
    static class AiPatchedCouponBook implements Coupons {
        private final Map<String, Integer> uses = new HashMap<>();

        public void add(String code, int count) {
            if (count <= 0) throw new IllegalArgumentException("count must be positive");
            uses.merge(code.trim().toUpperCase(Locale.ROOT), count, Integer::sum);
        }

        public int usesLeft(String code) {
            return uses.getOrDefault(code, 0);
        }

        public boolean redeem(String code) {
            int left = usesLeft(code);
            if (left == 0) return false;
            uses.put(code, left - 1);
            return true;
        }
    }

    // The real fix: one key() method, used by every path that touches the map.
    static class FixedCouponBook implements Coupons {
        private final Map<String, Integer> uses = new HashMap<>();

        private static String key(String code) {
            if (code == null || code.isBlank()) throw new IllegalArgumentException("code is required");
            return code.trim().toUpperCase(Locale.ROOT);
        }

        public void add(String code, int count) {
            if (count <= 0) throw new IllegalArgumentException("count must be positive");
            uses.merge(key(code), count, Integer::sum);
        }

        public int usesLeft(String code) {
            return uses.getOrDefault(key(code), 0);
        }

        public boolean redeem(String code) {
            String k = key(code);
            int left = uses.getOrDefault(k, 0);
            if (left == 0) return false;
            uses.put(k, left - 1);
            return true;
        }
    }

    interface Check {
        String run(Coupons c);
    }

    static void runAll(String label, Supplier<Coupons> factory) {
        Map<String, Check> tests = new LinkedHashMap<>();
        tests.put("same case lookup   -> 5", c -> {
            c.add("save10", 5);
            return String.valueOf(c.usesLeft("SAVE10"));
        });
        tests.put("lower case lookup  -> 5", c -> {
            c.add("save10", 5);
            return String.valueOf(c.usesLeft("save10"));
        });
        tests.put("redeem once, left  -> 4", c -> {
            c.add("save10", 5);
            c.redeem("save10");
            return String.valueOf(c.usesLeft("SAVE10"));
        });
        tests.put("unknown code       -> 0", c -> String.valueOf(c.usesLeft("nope")));

        System.out.println("== " + label + " ==");
        int passed = 0;
        for (Map.Entry<String, Check> t : tests.entrySet()) {
            String name = t.getKey();
            String expected = name.substring(name.lastIndexOf(' ') + 1);
            String actual;
            try {
                actual = t.getValue().run(factory.get());
            } catch (RuntimeException e) {
                actual = e.getClass().getSimpleName();
            }
            boolean ok = expected.equals(actual);
            if (ok) passed++;
            System.out.println((ok ? "PASS " : "FAIL ") + name + " | got " + actual);
        }
        System.out.println(passed + "/" + tests.size() + " passed");
    }

    public static void main(String[] args) {
        runAll("buggy", BuggyCouponBook::new);
        runAll("AI patch (getOrDefault)", AiPatchedCouponBook::new);
        runAll("fixed (one key() method)", FixedCouponBook::new);
    }
}
```

```output
== buggy ==
PASS same case lookup   -> 5 | got 5
FAIL lower case lookup  -> 5 | got NullPointerException
FAIL redeem once, left  -> 4 | got NullPointerException
FAIL unknown code       -> 0 | got NullPointerException
1/4 passed
== AI patch (getOrDefault) ==
PASS same case lookup   -> 5 | got 5
FAIL lower case lookup  -> 5 | got 0
FAIL redeem once, left  -> 4 | got 5
PASS unknown code       -> 0 | got 0
2/4 passed
== fixed (one key() method) ==
PASS same case lookup   -> 5 | got 5
PASS lower case lookup  -> 5 | got 5
PASS redeem once, left  -> 4 | got 4
PASS unknown code       -> 0 | got 0
4/4 passed
```

Output padho, ye hi asli lesson hai:

- **Buggy**: sirf wahi test pass hota hai jisme caller ne khud uppercase code diya. Baaki teeno NPE.
- **AI patch**: score 1/4 se 2/4 ho gaya, aur NPE gayab. Yahi trap hai: progress jaisa dikhta hai. Par `lower case lookup` ab `0` deta hai, aur `redeem` ne coupon redeem hi nahi kiya (`got 5`, kyunki `usesLeft("save10")` 0 tha toh `redeem` ne `false` return kiya). Jis test ne pehle crash kiya tha, wo ab **galat value** ke saath fail ho raha hai. Agar candidate ne sirf "NPE gaya?" dekha, toh ye miss ho jaata.
- **Fixed**: ek `key()` helper, teeno paths mein. 4/4. Aur bonus: koi naya method (maan lo `expire(code)`) bhi `key()` use karega toh same bug dobara nahi aayega.

::: warn
"Error message badal gaya" ko "fix ho gaya" mat samjho. Crash → wrong answer ek **downgrade** hai, kyunki crash kam se kam dikhta hai. Har fix ke baad poora test suite chalao aur failing test ka **naya message** padho, sirf pass/fail count nahi.
:::

### Is example se teen rules

1. **Null ka source dhoondo, null ko default mat karo.** `getOrDefault`, `Optional.orElse`, `try/catch` se error chupana tabhi sahi hai jab "missing" sach mein ek valid case ho. Pehle poochho: "ye value missing kyun hai?"
2. **AI ko utna context do jitna bug ko chahiye.** Bug do methods ke beech ke contract mein tha. Sirf ek method dikhaoge toh AI sirf us method ka "fix" dega. Context ka matlab poori file paste karna nahi, sahi 2 methods dikhana hai. Ye skill [ai-03](#/topic/ai-03) mein detail mein hai.
3. **Fix ko ek jagah rakho.** Normalisation teen jagah copy karna bhi tests pass karega, par agle method mein phir bhool jaoge. Ek `key()` helper ek design decision hai jo interviewer notice karta hai.

## Baaki rounds se farak

Is site pe tum kai round types ki prep kar rahe ho. Ye round unse kaise alag hai:

| | DSA round | Classic machine coding ([mc-01](#/topic/mc-01)) | Code review round ([mc-04](#/topic/mc-04)) | AI-assisted / code comprehension |
|---|---|---|---|---|
| Starting point | Khaali editor | Khaali project | Kisi aur ka code (padhna) | Kisi aur ka **multi-file repo** (padhna + badalna) |
| Code kaun likhta hai | Tum | Tum | Zyadatar koi nahi, tum comments + chhote fixes | Tum + AI, tumhari zimmedaari pe |
| Tests | Interviewer ke examples | Tum `main` mein demo | Kabhi kabhi | **Repo mein pehle se**, kuch fail ho rahe |
| Time | 45 min, 1–2 problems | 90–120 min + viva | 45–60 min | ~60 min, 2–4 parts |
| Kya jeetata hai | Sahi pattern + complexity | Poora working app, clean structure | Severity ke saath issues, concrete fixes | Padhna, narrow prompts, verification, bolna |
| Typical failure | Pattern nahi pehchana | Code compile nahi hua, viva mein extend nahi kar paaye | Nits pe atke, blocker miss | Bina padhe prompt, bada diff accept, tests nahi chalaye |

Kuch connections:

- **Code review round** ([mc-04](#/topic/mc-04)) ki skill yahan seedhi kaam aati hai. Wahan tum kisi junior ka code review karte ho; yahan tum **AI ka** code review karte ho, har diff pe. Wo checklist (null, boundary, concurrency, error handling) AI output pe bhi lagao.
- **Machine coding** ki tarah yahan bhi "working code + structure" matter karta hai, par tum zero se nahi likhte. Existing abstractions ke andar fit hona padta hai: naya feature repo ke style mein, naye framework ke saath nahi.
- **DSA** yahan bhi dikhta hai, aksar Part 3 mein: "ye method O(n^2) hai, 1 lakh items pe slow hai" → HashMap index, sort + two pointers, ya cache. Pattern pehchanana tumhara kaam hai, AI sirf implementation mein help karega.

## Candidates kaise fail hote hain

Ye failure modes reports mein bhi aate hain aur practice mein bhi. Har ek ke saath: kaisa dikhta hai, kyun nuksaan karta hai, aur kya karna hai.

### 1. Padhne se pehle prompt karna

**Dikhta hai**: task padha, seedha AI pane mein "Here is the task: ... implement it". Repo ka ek bhi file nahi khola.

**Kyun bura**: AI ko repo ka context nahi pata, toh wo generic code deta hai jo existing classes se match nahi karta. Aur interviewer ke liye ye sabse saaf weak signal hai: "understanding before prompting" zero.

**Karo**: pehle 5–10 minute khud padho. Mental model bolo. Phir AI se *specific* sawaal poochho. [ai-02](#/topic/ai-02) mein ye padhne ka method hai.

### 2. Poori files paste karke bada diff accept karna

**Dikhta hai**: teen files paste, "add feature X", AI 120 lines ka diff deta hai jo 5 files chhoota hai, candidate "Accept all" dabata hai.

**Kyun bura**: tum 120 lines verify nahi kar sakte 60 minute ke round mein. Andar koi galat assumption, koi naming jo repo se alag hai, koi test jo AI ne "fix" karne ke liye badal diya. Aur viva mein "ye line kya karti hai?" ka jawab nahi hoga.

**Karo**: feature ko 3–4 chhote steps mein todo (data model → core method → wiring → test). Har step ek chhota prompt, ek chhota diff, padho, test chalao.

### 3. Tests na chalana (ya sirf ek test chalana)

**Dikhta hai**: AI ka code accept kiya, "ye sahi lag raha hai", agle part pe chale gaye. Ya sirf wahi ek failing test chalaya, baaki suite nahi.

**Kyun bura**: AI ke fix ne ek test pass kiya aur do aur tod diye, ye bahut common hai. Bina suite chalaye tumhe pata hi nahi chalega.

**Karo**: har change ke baad **poora** suite. Ye 10 second ka kaam hai aur sabse sasta insurance.

### 4. AI ka code explain na kar paana

**Dikhta hai**: interviewer poochta hai "yahan `computeIfAbsent` kyun?" ya "is loop ki complexity?" aur jawab hai "AI ne ye diya tha".

**Kyun bura**: is round mein **tum** code ke owner ho. Jo line tum explain nahi kar sakte, wo line tumne review nahi ki. Interviewer ke liye ye wahi hai jaise tumne code copy kiya ho.

**Karo**: rule bana lo: koi line accept nahi jo tum ek sentence mein explain na kar sako. Na samjho toh AI se poochho "explain line X and why it's needed", phir khud verify karo.

### 5. Over-trust: AI ke confident tone pe bharosa

**Dikhta hai**: AI kehta hai "This is thread-safe" ya "This handles all edge cases" aur candidate maan leta hai. Ya AI ek method call sujhata hai jo repo mein hai hi nahi (ya kisi aur signature ke saath hai).

**Kyun bura**: AI ki confidence aur correctness ka koi rishta nahi. "Almost right" code sabse khatarnak hai: compile hota hai, happy path chalta hai, boundary pe tootta hai. Upar wala `getOrDefault` exactly yahi tha.

**Karo**: AI ke har claim ko ek check se jodo: "thread-safe hai" → kaunsa shared state, kaunsa lock? "edge cases handle" → empty, null, boundary, duplicate pe test. Typical "almost right" patterns [ai-03](#/topic/ai-03) mein hain.

### 6. AI use karne se bilkul mana karna

**Dikhta hai**: "Main AI use nahi karunga, khud likhunga." Phir 15 minute ek `DateTimeFormatter` pattern ya stream collector yaad karne mein.

**Kyun bura**: round ka point hi ye dekhna hai ki tum tool ke saath kaise kaam karte ho. Bilkul use na karna us skill ka koi data nahi deta, aur aksar time kam pad jaata hai.

**Karo**: AI ko boring kaam do: boilerplate, API syntax, test scaffolding, "is method ka behaviour samjhao". Sochne wala kaam (root cause, design decision) khud karo aur bolo.

### 7. Root cause ki jagah symptom fix karna

**Dikhta hai**: try/catch laga ke exception nigal liya, `null` check laga diya, ya test ka expected value badal diya taaki pass ho jaaye.

**Kyun bura**: tests green hain par bug wahin hai. Interviewer ke paas aksar extra hidden tests ya follow-up sawaal hote hain jo isse pakad lete hain. **Test badal ke pass karana** toh sabse bura signal hai, jab tak task khud test galat hone ki baat na kare.

**Karo**: har fix ke baad ek sentence bolo: "Root cause tha ___, fix ___ pe hai, isliye ___ case bhi theek ho gaya." Agar ye sentence nahi ban raha, tumne symptom fix kiya hai.

### 8. Khamosh rehna

**Dikhta hai**: 8 minute tak sirf scroll aur typing. Interviewer ko pata hi nahi ki tum kya soch rahe ho.

**Kyun bura**: communication ek criterion hai, aur interviewer tumhari reasoning ko grade nahi kar sakta agar wo sunai na de. Galat direction mein jaa rahe ho toh wo hint bhi nahi de sakta.

**Karo**: chhote sentences mein narrate karo: "Ab main `BookingService.book` trace kar raha hoon kyunki failing test yahi call karta hai." "AI ka ye suggestion main reject kar raha hoon kyunki ye existing `Clock` ko bypass karta hai."

::: tip
In aath mein se sabse common teen: **bina padhe prompt**, **tests na chalana**, **AI ka code explain na kar paana**. Agar sirf teen aadatein banani hain toh ye: pehle padho, har change ke baad suite chalao, har accepted line ko ek sentence mein explain kar sako.
:::

## Rules of the road

### Round mein aam taur pe kya allowed hota hai

Ye har company aur round ke hisaab se alag hai, isliye **shuru mein poochho**. Typical setup mein:

| Cheez | Aam taur pe | Kya poochhna hai |
|---|---|---|
| Diya gaya AI assistant (editor ke andar) | Allowed, usi ke liye round hai | "Kya main ise code generate karne ke liye bhi use kar sakta hoon, ya sirf sawaalon ke liye?" |
| Apna AI tool, browser tab, doosra chatbot | Aksar **allowed nahi** | "Kya bahar ke tools allowed hain?" Mana ho toh bilkul mat kholo |
| Tests chalana, terminal | Allowed | "Tests kaise chalte hain? Koi command ya button?" |
| Official docs (Java API docs) | Kabhi allowed, kabhi nahi | "Kya main Java docs dekh sakta hoon?" |
| Test files badalna | Naye tests jodna aam taur pe theek; existing expected values badalna aam taur pe **nahi** | "Kya main tests jod sakta hoon? Kya koi test galat ho sakta hai?" |

::: warn
Jis round mein AI allowed nahi hai (normal DSA round, kai OAs), wahan chupke se AI use karna **integrity violation** hai, aur companies isko detect karne ki koshish karti hain. AI-assisted round mein bhi sirf wahi tool use karo jo diya gaya hai. Doubt ho toh poochho, guess mat karo.
:::

### Assistant ke baare mein assume mat karo

Round mein jo AI milega, wo kaunsa model hai, kitna capable hai, kitna context leta hai, ye sab round pe depend karta hai. Jo tum rozana use karte ho usse alag ho sakta hai. Isliye:

- Ye maan ke chalo ki wo **galat ho sakta hai**, aur repo ke baare mein sirf wahi jaanta hai jo tum usko dikhate ho (ya jo editor usko automatically deta hai).
- Pehle ek chhota, safe sawaal poochh ke dekho ki wo kaisa behave karta hai: "What does `OrderService.place` do?" Uske jawab ko code se match karo. Ye 1 minute tumhe batata hai ki is tool pe kitna bharosa karna hai.

### Real job mein: confidentiality

Ye interview ke bahar ki baat hai par interviewer kabhi kabhi pooch leta hai ("tum kaam pe AI kaise use karte ho?"; prep sites ise ab common batati hain, aur Amazon ke reported guidelines bhi past AI use ke baare mein baat karna allow karte hain), aur ye professional maturity dikhata hai:

- **Company ka code kabhi public AI tools mein paste mat karo** jab tak company ne us tool ko approve na kiya ho. Code, logs, customer data, API keys, internal URLs: sab confidential hai. Kai companies ke paas approved, enterprise AI tools hote hain jinki data policy alag hoti hai; wahi use karo.
- Logs aur stack traces mein bhi customer data ho sakta hai (emails, phone numbers, tokens). Paste karne se pehle mask karo.
- AI ka generated code bhi tumhari zimmedaari hai: review, tests, aur license / security check waise hi jaise kisi aur ke code ka.

::: interview
"Kaam pe AI kaise use karte ho?" ka achha jawab: "Approved tools hi use karta hoon, company code ya customer data public tools mein kabhi nahi daalta. AI se boilerplate, test cases aur unfamiliar API ke liye help leta hoon, par har diff ko main khud review karta hoon aur tests chalata hoon. Design decisions aur root cause analysis main khud karta hoon, AI se sirf apni hypothesis check karwata hoon."
:::

## Bolke samjhana: ek chhota script

Communication alag criterion hai, aur is round mein bolne ke liye bahut kuch hota hai. Ye sentence templates practice karo jab tak natural na lagein:

| Moment | Kya bolna hai |
|---|---|
| Orient ke baad | "Mera mental model: request `X` mein aati hai, `Y` validate karta hai, `Z` store karta hai. Tests `A` aur `B` fail ho rahe hain, dono `Y` se guzarte hain." |
| Hypothesis | "Mujhe lagta hai bug `Y.validate` mein hai kyunki failing input ek boundary value hai. Main ise confirm karne ke liye ek print / chhota test laga raha hoon." |
| AI ko prompt karte waqt | "Main AI se sirf ye method likhwa raha hoon, signature aur constraints maine de diye hain, baaki wiring main khud karunga." |
| AI output accept karte waqt | "Ye diff do jagah badalta hai; dono maine padh liye, existing `Clock` use ho raha hai, tests chala raha hoon." |
| AI output reject karte waqt | "Ye suggestion exception ko catch karke chupa raha hai, isse root cause theek nahi hota. Main isko reject kar raha hoon." |
| Part khatam | "Part 1 done: root cause tha ___, fix ___, saare tests green. Ab Part 2." |
| Time kam ho | "15 minute bache hain. Part 3 ka poora optimisation nahi ho paayega, toh main approach bata deta hoon aur sabse bada hotspot fix karta hoon." |

## Is site pe kaise prepare karein

Is track ka sequence aise bana hai:

1. **[ai-02](#/topic/ai-02) Reading unfamiliar code fast**: entry points, data flow trace karna, tests ko documentation ki tarah padhna, mental model bolna.
2. **[ai-03](#/topic/ai-03) Working with an AI assistant in the round**: plan pehle, narrow prompts, har suggestion verify karna, "almost right" code pakadna, kab AI use *nahi* karna.
3. **[ai-04](#/topic/ai-04) A debugging method**: reproduce → isolate → hypothesis → fix → regression test.
4. **[ai-05](#/topic/ai-05) Working with coding agents** aur **[ai-06](#/topic/ai-06) Spot the AI bug**: context files, spec → plan → implement → verify, AI ke likhe PR review karna, aur "almost right" AI changes pakadne ki drills.
5. **Practice repos [ai-p01](#/topic/ai-p01) se [ai-p08](#/topic/ai-p08)**: inventory service, booking service, log parser, LRU cache library, rate-limiter service, text search index, order matching engine, URL router. (Python ports bhi aa rahe hain.)

Saath mein do purane chapters dobara dekh lo: [mc-04](#/topic/mc-04) (code review checklist, jo AI diffs pe bhi lagti hai) aur [mc-02](#/topic/mc-02) (`Clock`, `BigDecimal`, custom exceptions: repos mein ye baar baar aayenge).

### Practice repo kaise use karna hai

Har practice repo page pe ek repo viewer hai (file tree + highlighted files) aur ek **"Download as zip"** button. Workflow:

1. Zip download karo, unzip karo, IntelliJ IDEA mein **Open** karo (folder as project). Ye plain JDK project hai, koi Maven/Gradle nahi: Project SDK set karo (JDK 21+), source folder ko Sources Root mark karo agar IntelliJ khud na kare.
2. **`starter/` hi kholo.** `solution/` ko tab tak mat dekho jab tak teeno parts try na kar lo.
3. `TestMain` chalao (ye repo ka hand-rolled test runner hai, JUnit nahi). Baseline note karo: kaunse tests fail.
4. Apna AI assistant on rakho (jo bhi IntelliJ mein use karte ho), par round ke rules follow karo: sirf editor ka AI, koi browser tab nahi.
5. **Timer lagao: 60 minute**, aur bolke karo. Akele ho toh bhi bolo, ya phone pe record karo. Ajeeb lagega, par interview mein ye natural lagna chahiye.
6. Page pe Part 1 → Part 2 → Part 3 karo. Atak jao toh pehle hint, phir "good prompts to try", aur solution walkthrough sabse aakhir mein.
7. End mein **self-grade** karo (neeche wali sheet), aur ek line likho: "AI kahan almost right tha aur maine kaise pakda (ya nahi pakda)".

### Self-grading sheet (har repo ke baad)

| Sawaal | Haan / Nahi |
|---|---|
| Pehla prompt likhne se pehle maine 5+ minute repo padha aur mental model bola? | |
| Code badalne se pehle tests chala ke baseline dekhi? | |
| Har prompt mein file/method, constraint, aur "kya nahi badalna" tha? | |
| Har AI change ke baad diff padha aur poora suite chalaya? | |
| Kam se kam ek AI suggestion reject ya correct kiya, reason ke saath? | |
| Har part ke end mein root cause / design ek sentence mein bol paaya? | |
| Koi test ka expected value badla? (Ideal: nahi) | |
| Teeno parts 60 minute mein? Nahi toh kahan time gaya? | |

### 2 hafte ka plan

~15 hrs/week ke budget mein, DSA maintenance (1 problem/day) ke saath:

| Din | Kaam | Time |
|---|---|---|
| Week 1, Day 1 | Ye chapter (ai-01) + cards | 1.5 hr |
| Day 2 | [ai-02](#/topic/ai-02) reading code; kisi bhi purane LLD problem ka code bina notes ke padh ke mental model bolo | 2 hr |
| Day 3 | [ai-03](#/topic/ai-03) working with AI; apne IntelliJ AI assistant pe narrow-prompt practice | 2 hr |
| Day 4 | [ai-04](#/topic/ai-04) debugging method | 2 hr |
| Day 5 | [mc-04](#/topic/mc-04) checklist revise (AI diffs review karne ke liye) | 1 hr |
| Weekend | [ai-p01](#/topic/ai-p01) aur [ai-p02](#/topic/ai-p02), timed 60 min each, self-grade, solution walkthrough se compare | 5 hr |
| Week 2, Day 1–2 | [ai-p03](#/topic/ai-p03), [ai-p04](#/topic/ai-p04) (ek per din) | 2 hr each |
| Day 3–4 | [ai-p05](#/topic/ai-p05), [ai-p06](#/topic/ai-p06) | 2 hr each |
| Day 5 | Pichhle 6 repos ki "AI almost right tha" lines padho; pattern dhoondo (tum kya baar baar miss karte ho) | 1 hr |
| Weekend | [ai-p07](#/topic/ai-p07), [ai-p08](#/topic/ai-p08) timed; ek repo dost ke saamne bolke (ya recording) | 5 hr |

::: tip
Practice mein **ek hi repo do baar** karna bhi useful hai: pehli baar seekhne ke liye, ek hafte baad 45 minute mein, sirf bolne aur verification pe focus karke. Doosri baar tumhe bug pata hai, toh dhyaan process pe jaata hai, aur process hi grade hota hai.
:::

## Quick recap

- AI tools har IDE mein hain, isliye kuch companies ab ye test karti hain ki tum AI ke **saath** kaise kaam karte ho: padhna, narrow prompts, verification, bolna.
- Dec 2026 tak: Amazon ke assessment mein AI assistant **official** hai, Google ka Gemini code-comprehension round **official pilot** hai (select US teams), Meta ka AI-enabled round (~60 min, multi-file repo, multi-part, AI chat panel, ek coding round ki jagah) **reported** hai, Canva officially AI expect karta hai. Saath mein in-person rounds bhi wapas aa rahe hain. Official vs reported ka farak yaad rakho, aur **recruiter se confirm karo**.
- 60 min ka shape: task padho → repo orient → tests chalao → Part 1 bug fix → Part 2 feature → Part 3 optimize → wrap up. Har AI output ke baad verification.
- Rubric: understanding before prompting, decomposition, prompt quality, verification, final code quality, communication, time management.
- Worked example: `getOrDefault` ne NPE hataya par answer galat kar diya. Root cause key normalisation ka inconsistent contract tha; fix ek `key()` helper hai.
- Fail hone ke tareeke: bina padhe prompt, bada diff accept, tests nahi chalaye, AI ka code explain nahi, over-trust, AI se mana, symptom fix, khamoshi.
- Rules: sirf diya gaya AI use karo, tool policy poochho, test expectations mat badlo; real job mein company code public AI tools mein kabhi nahi.
- Prep: ai-02 → ai-03 → ai-04 → 8 practice repos, IntelliJ + AI assistant, 60 minute timer, bolke, self-grade.

::: card
@q AI-assisted coding round kyun aaya?
@a AI tools ab har IDE mein hain aur engineers rozana use karte hain. Toh companies ab ye bhi dekhna chahti hain ki tum AI ke saath sahi kaam kar sakte ho: code samajhna, narrow prompts, galat output pakadna, tests chalana. Saath hi chupke se AI use hone ka issue bhi kam hota hai jab round mein khul ke diya jaaye.
:::

::: card
@q Meta ke AI-enabled round ke baare mein kya official hai aur kya sirf reported?
@a Official sirf itna: Meta ne July 2025 mein on the record kaha ki wo AI assistant wala coding interview test kar rahi hai. Baaki sab reported hai: CoderPad mein ~60 minute, multi-file repo pe multi-part problem, AI chat panel jo khud files edit nahi karta, aur ye do coding rounds mein se ek ki jagah leta hai. AI use karna expected hai ya optional, is pe bhi reports alag hain, isliye recruiter se confirm karo.
:::

::: card
@q Google aur Amazon ke baare mein kya pakka pata hai?
@a Amazon ne apne post (Jan 2026) mein khud kaha ki technical assessment mein candidates ek interactive AI assistant ke saath real coding platform pe kaam karte hain; task ka shape (repo debug karke tests pass karwana) candidates report karte hain. Google ek code-comprehension round pilot kar raha hai jisme candidate Gemini se existing codebase padhta, debug aur optimize karta hai: H2 2026 se, select junior/mid roles, select US teams. Dono jagah exact format team aur country pe depend karta hai.
:::

::: card
@q 60 minute ke AI-assisted round ka time plan?
@a 0–3 task padho, 3–10 repo orient (entry point, classes, tests, mental model bolo), 10–12 tests chala ke baseline, 12–25 Part 1 bug fix, 25–45 Part 2 feature, 45–55 Part 3 optimize, 55–60 wrap up.
:::

::: card
@q Is round ka rubric kin cheezon pe hota hai?
@a Understanding before prompting, problem decomposition, prompt quality, verification (tests, diff padhna, galat output pakadna), final change ki code quality, communication, aur time management.
:::

::: card
@q "Understanding before prompting" ka strong signal kya hai?
@a Pehle 5–10 minute file tree, entry point aur tests padhna, aur mental model bolna: "request yahan aati hai, ye class ye karti hai". Weak signal: pehle minute mein poora task AI mein paste.
:::

::: card
@q Ek achha prompt kya contain karta hai?
@a Kaunsi file / method, kya karna hai, constraints (existing signature, `Clock`, style), aur kya **nahi** badalna. Context utna hi jitna bug ko chahiye: sahi 2 methods, poori files nahi.
:::

::: card
@q Verification ka matlab kya hai is round mein?
@a Har AI change ke baad diff line by line padhna, **poora** test suite chalana, failing test ka naya message padhna, aur ek edge case (null, empty, boundary) khud sochna ya test jodna.
:::

::: card
@q Worked example mein AI ka `getOrDefault` fix galat kyun tha?
@a Usne NPE hataya par root cause nahi. `add` key ko uppercase karke store karta tha, `usesLeft` raw key se dhoondhta tha. `getOrDefault` ke baad crash ki jagah 0 aaya: silent wrong answer. Sahi fix: ek `key()` helper har path mein.
:::

::: card
@q Crash se wrong answer ho jaana progress kyun nahi hai?
@a Crash kam se kam dikhta hai: alert, log, failing test. Wrong answer chupchap customers tak jaata hai. Error message badalna fix nahi hai; failing test ka naya message padho aur root cause dhoondo.
:::

::: card
@q AI ne galat fix kyun diya worked example mein?
@a Usko sirf ek method dikhaya gaya tha. Us method ke andar se `null` ka matlab "key missing" hi lagta hai. Bug do methods ke contract mein tha (write normalise karta hai, read nahi), jo AI ko dikh hi nahi raha tha.
:::

::: card
@q AI-assisted round DSA round se kaise alag hai?
@a DSA mein khaali editor aur ek precise problem. Yahan existing multi-file repo, pehle se tests, multiple parts, aur AI. Jeetne wali skill: padhna, narrow prompts, verification aur bolna, sirf algorithm nahi.
:::

::: card
@q Code review round (mc-04) aur AI round ka connection?
@a Code review mein tum junior ka code review karte ho; AI round mein tum har AI diff ka review karte ho. Wahi checklist: correctness, null, boundary, error handling, concurrency, naming.
:::

::: card
@q Candidates ke sabse common teen failures?
@a Bina repo padhe prompt karna, AI change ke baad tests na chalana, aur AI ka likha code explain na kar paana. Ulta aadat: pehle padho, har change ke baad suite, har accepted line ek sentence mein explain.
:::

::: card
@q AI use bilkul na karna achha signal kyun nahi hai?
@a Round ka point ye dekhna hai ki tum tool ke saath kaise kaam karte ho. Mana karne se us skill ka data hi nahi milta aur time aksar kam padta hai. Boring kaam AI ko do, sochne wala kaam khud karo.
:::

::: card
@q Test ka expected value badal ke pass karana kab theek hai?
@a Lagbhag kabhi nahi, jab tak task khud na kahe ki test galat hai (ya interviewer confirm kare). Warna ye sabse bura signal hai: bug wahin hai, sirf test chup ho gaya. Naye tests jodna theek hai.
:::

::: card
@q Round shuru hote hi tool policy ke baare mein kya poochhna chahiye?
@a "Diya gaya AI code generate kar sakta hai ya sirf sawaal? Bahar ke tools allowed hain? Java docs dekh sakta hoon? Tests kaise chalte hain? Tests jod sakta hoon?" Doubt mein guess nahi, poochho.
:::

::: card
@q Real job mein AI aur confidentiality?
@a Company code, logs, customer data, keys kabhi public AI tools mein nahi; sirf company-approved tools. Logs paste karne se pehle mask karo. AI ka code bhi tumhari zimmedaari: review, tests, security check.
:::

::: card
@q Practice repos ke saath ek session kaise karein?
@a Zip download → IntelliJ mein open, JDK set → `starter/` mein `TestMain` chala ke baseline → 60 minute timer, AI on, bolke Part 1–3 → hint, phir prompts, solution aakhir mein → self-grade sheet + "AI kahan almost right tha" line.
:::

::: quiz
@q Round shuru hua, tumne task padh liya. Sabse achha agla kadam?
@options
- Poora task AI chat mein paste karke implementation maango
- 5–10 minute file tree, entry point aur tests padho, phir mental model bolo
- Sabse badi file kholo aur refactor shuru karo
- Seedha Part 3 (optimize) karo kyunki wo sabse mushkil hai
@answer 2
@explain "Understanding before prompting" pehla criterion hai. Bina padhe prompt karne se AI generic code deta hai aur interviewer ko weak signal milta hai. Refactor task ka hissa nahi hai, aur parts aksar order mein build hote hain.
:::

::: quiz
@q Failing test `NullPointerException at Map.get(...)` de raha hai. AI `getOrDefault(key, 0)` sujhata hai aur NPE chala jaata hai, par wahi test ab "expected 5, got 0" se fail hota hai. Iska sabse sahi matlab?
@options
- Fix ho gaya, test ka expected value 0 kar do
- Test flaky hai, dobara chalao
- Crash chhup gaya par root cause baaki hai; dekho key map mein kyun nahi mili
- `HashMap` ko `TreeMap` se badal do
@answer 3
@explain "Got 0" batata hai ki value map mein hai par us key se nahi mil rahi (jaise write path key normalise karta hai, read path nahi). Default dena symptom chhupata hai. Test badalna sabse bura option hai, aur map ka type badalne se key mismatch theek nahi hota.
:::

::: quiz
@q Inme se kaunsa prompt is round mein sabse achha hai?
@options
- "Fix the bug in this project."
- "Here are all 8 files. Implement the refund feature."
- "Make OrderService better and faster."
- "In OrderService.cancel, add a check that rejects cancelling a SHIPPED order with IllegalStateException. Keep the method signature and use the existing OrderStatus enum. Don't change other methods."
@answer 4
@explain Achha prompt specific hota hai: kaunsa method, kya behaviour, constraints, aur kya nahi badalna. Baaki teen vague hain ya bahut bada diff paida karenge jo 60 minute mein verify nahi hoga.
:::

::: quiz
@q AI ne ek change diya jo failing test pass kar deta hai. Agla kadam kya hona chahiye?
@options
- Sirf wahi ek test dobara chalao
- Diff padho aur poora test suite chalao
- Agle part pe chale jao, time kam hai
- AI se poochho "is this correct?" aur haan aaye toh aage badho
@answer 2
@explain AI ka fix ek test pass karke doosre tod sakta hai. Diff padhna + poora suite chalana sasta aur zaroori hai. AI se "sahi hai?" poochhna verification nahi hai: wo confident tone mein galat bhi haan bol sakta hai.
:::

::: quiz
@q Interviewer poochta hai "yahan `computeIfAbsent` kyun use kiya?" aur wo line AI ne likhi thi. Sabse kharab jawab kaunsa hai?
@options
- "AI ne ye diya tha, toh maine rakh liya."
- "Key nahi hai toh naya list banata hai aur map mein daalta hai, ek hi call mein; check-then-put alag likhne se bachta hai."
- "Ise missing key pe default value banane ke liye use kiya; ConcurrentHashMap pe ye atomic bhi hai."
- "Main confirm kar leta hoon: ye mapping function sirf tab chalata hai jab key absent ho, haan, isliye yahan theek hai."
@answer 1
@explain Is round mein tum code ke owner ho. Jo line tum explain nahi kar sakte, wo tumne review nahi ki. Baaki teen jawab dikhate hain ki tum samajh ke accept kar rahe ho.
:::

::: quiz
@q Inme se kaunsa usually AI-assisted round mein **nahi** karna chahiye?
@options
- Editor mein diya gaya AI assistant use karna
- Ek alag browser tab mein apna personal chatbot kholna
- Naye feature ke liye apna ek test jodna
- Interviewer se poochhna ki Java docs dekh sakte ho ya nahi
@answer 2
@explain Aam taur pe sirf diya gaya tool allowed hota hai. Bahar ka tool bina poochhe kholna integrity issue hai. Tests jodna aur rules poochhna dono achhe signals hain.
:::

::: quiz
@q Ek candidate ne poore round mein AI use hi nahi kiya, aur Part 2 adhoora reh gaya. Sabse sahi assessment?
@options
- Sabse strong signal, kyunki usne sab khud likha
- Neutral; AI use se grading pe koi farak nahi padta
- Round ka main skill (tool ke saath kaam karna) dikha hi nahi, aur time management bhi kamzor raha
- Auto-reject, kyunki AI use karna mandatory hai
@answer 3
@explain Round dekhta hai ki tum AI ko sahi jagah use karte ho. Bilkul use na karne se us skill ka data nahi milta, aur aksar time kam padta hai. "Auto-reject" jaisa koi rule public nahi hai; ye ek weak signal hai, disqualification nahi.
:::

::: quiz
@q Kaam pe ek production bug hai aur stack trace mein customer emails hain. AI se help leni hai. Sahi tareeka?
@options
- Stack trace jaisa hai waisa kisi bhi public chatbot mein paste karo
- Company-approved AI tool use karo, aur personal data pehle mask karo
- AI kabhi use mat karo, policy kuch bhi ho
- Poora repo zip karke public tool pe upload karo taaki context poora mile
@answer 2
@explain Company code aur customer data sirf approved tools mein, aur PII mask karke. Public tools mein paste karna confidentiality breach hai. AI bilkul na use karna zaroori nahi agar company ne approved tool diya hai.
:::

::: quiz
@q Classic machine coding round aur AI-assisted round mein sabse bada farak kya hai?
@options
- AI round mein tum zero se poora app banate ho
- Machine coding mein tests pehle se repo mein hote hain
- AI round mein tum existing multi-file repo mein kaam karte ho (padhna + badalna), aur tests pehle se hote hain
- Dono same hain, sirf naam alag
@answer 3
@explain Classic machine coding mein tum khaali project se poora app banate ho aur `main` se demo karte ho. AI round mein starting point kisi aur ka repo hai, tests pehle se hain, aur tumhe existing abstractions ke andar fit hona padta hai.
:::

::: quiz
@q 60 minute mein se 40 minute Part 1 pe nikal gaye aur bug abhi bhi nahi mila. Sabse achha move?
@options
- Chup chap lage raho, Part 1 bina koi aage nahi badh sakta
- Tests delete kar do taaki suite green dikhe
- Interviewer ko apni current hypothesis batao, hint maango ya time-box karke aage badho
- AI se poori file rewrite karwa lo
@answer 3
@explain Time management ek criterion hai. Hypothesis bolna interviewer ko hint dene ka mauka deta hai, aur time-box karke aage badhna baaki parts ka score bachata hai. Tests delete karna ya rewrite karwana bahut bure signals hain.
:::
