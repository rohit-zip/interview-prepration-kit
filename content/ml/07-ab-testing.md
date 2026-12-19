# A/B testing statistics

Ek product team ne checkout button ka naya flow banaya, 10% users ko dikhaya, aur ek hafte baad dashboard pe likha aaya: "conversion +8%, p = 0.03, ship it!". Interview mein yahin se asli sawaal shuru hote hain: "p = 0.03 ka matlab kya hai?", "kitne users chahiye the?", "roz dashboard dekh ke roka toh kya hua?", "20 metrics mein se ek jeeta, toh?", "split 50/50 tha par users 50.6 / 49.4 aaye, kya karoge?". [aie-16](#/topic/aie-16) ne LLM features ke A/B tests ka practical side dikhaya (user-level randomisation, primary metric, guardrails, ek z-test aur 16σ²/Δ² rule) aur [gsd-d08](#/topic/gsd-d08) ne experimentation platform ki plumbing (hash assignment, exposure logging, SRM check, CUPED). Ye chapter unke **neeche ki statistics** sikhata hai, zero se: hypothesis testing ka asli matlab (pehle ek permutation test, phir z-test), Type I/II errors aur power, confidence intervals, two-proportion z-test aur Welch t-test from scratch, **sample size aur MDE**, **peeking** ka problem aur uske fixes (fixed horizon, alpha spending, always-valid p-values), **multiple comparisons** (Bonferroni, Benjamini-Hochberg), **CUPED** ki maths, **SRM** chi-square, **ratio metrics aur delta method**, unit of randomisation vs unit of analysis, novelty aur network effects, guardrails, Simpson's paradox aur Twyman's law. Saare `java run` programs plain JDK pe chalte hain, simulations `new Random(42)` jaise fixed seeds se, toh har output har baar same aata hai. Maths rusty hai toh tension mat lo: har formula pehle chhote numbers pe banega, phir general form.

## A/B test kya hai, aur randomisation itna important kyun

**A/B test (online controlled experiment)** = users ko randomly do (ya zyada) groups mein baanto, ek ko purana version (**control**, A) dikhao, doosre ko naya (**treatment**, B), aur ek pehle se tay metric pe farak naapo. Bas. Par is "randomly" mein poora jaadu hai.

Socho tumne random split nahi kiya: naya checkout sirf Android users ko dikhaya, ya sirf un users ko jinhone khud "try new checkout" pe click kiya. Ab B ka conversion zyada aaya. Kya naye checkout ki wajah se? Ya isliye ki Android users / curious users waise bhi alag behave karte hain? Pata nahi chal sakta. Ye **confounding** hai: koi teesri cheez (device, user ki curiosity) dono ko affect kar rahi hai.

**Random assignment** is problem ko jad se kaat deta hai: coin flip ko user ke device, mood, ya spending se koi matlab nahi. Toh average mein dono groups har cheez mein same hain (jo cheezein tum naap sakte ho aur jo nahi naap sakte, dono mein). Ab agar outcome mein farak hai, toh uski sirf do wajah ho sakti hain:

1. **Treatment** ne sach mein farak dala, ya
2. **Chance**: random split mein thoda sa imbalance hamesha hota hai, toh thoda farak bina kisi effect ke bhi dikhega.

Poori A/B statistics bas ek sawaal ka jawab hai: **"jo farak dikha, kya woh sirf chance se itna bada aa sakta tha?"** Agar haan (aksar), toh hum kuch claim nahi karte. Agar chance se itna bada farak bahut rare hai, toh hum kehte hain effect real hai. Isiliye A/B test correlation nahi, **causation** batata hai: ye uski sabse badi taakat hai.

Kuch vocabulary jo poore chapter mein aayegi:

| Term | Matlab | Example |
|---|---|---|
| Unit of randomisation | Kis cheez pe coin flip hota hai | user id (aksar), session, city, time window |
| Arm / variant | Ek group | control (A), treatment (B) |
| Primary metric / OEC | Woh ek metric jis pe decision hoga, pehle se tay | checkout conversion, orders per user |
| Guardrail metrics | Jo bigadne nahi chahiye | latency p95, crash rate, refunds, cost |
| Effect (Δ, delta) | Treatment − control | +1.0 percentage point |
| Exposure | User ne variant sach mein dekha | checkout page khula |

```mermaid
flowchart LR
    D["design: metric, MDE, sample size, duration"] --> R["randomise users (hash)"]
    R --> E["run for the fixed duration"]
    E --> S{"SRM check passes?"}
    S -- "no" --> BUG["stop: find the bug"]
    S -- "yes" --> P["read primary metric: effect, CI, p-value"]
    P --> G["check guardrails"]
    G --> DEC["decide: ship, iterate or drop"]
```

Assignment ka engineering side (sticky hashing, salts, layers, exposure logging) [gsd-d08](#/topic/gsd-d08) deep dive 6 mein hai. Yahan maan ke chalo ki split sahi hai; SRM section mein dekhenge ki kaise pata chale jab sahi **nahi** hai.

::: interview
"A/B test aur 'launch karke before/after compare karna' mein kya farak hai?" Strong answer: "Before/after mein time bhi badalta hai: season, marketing campaign, ek competitor ka outage, ek bug fix. Jo farak dikha woh in mein se kisi ki wajah se bhi ho sakta hai. A/B test mein dono groups same time pe, same duniya mein chalte hain aur sirf ek coin flip se alag hote hain, toh baaki sab cheezein average mein cancel ho jaati hain aur bacha hua farak treatment ka hai (ya chance ka, jo statistics se naapte hain). Isliye A/B causation deta hai, before/after sirf correlation."
:::

## Hypothesis testing zero se: pehle permutation test

Formulas se pehle idea ko bina kisi formula ke samjho. Ek music app ne "daily mix" ka naya layout 20 users pe test kiya: 10 control, 10 treatment, random. Metric: ek din mein kitne songs chalaye.

- Control: 12, 15, 9, 20, 14, 11, 17, 13, 10, 16 (mean 13.7)
- Treatment: 16, 19, 12, 22, 18, 15, 21, 14, 17, 20 (mean 17.4)

Farak +3.7 songs. Real hai ya chance?

Do hypotheses likho:

- **Null hypothesis H0**: treatment ka koi asar nahi. Har user ne utne hi songs chalaye hote, chahe use kisi bhi group mein daala jaata.
- **Alternative H1**: asar hai (farak zero nahi).

Ab trick: **agar H0 sach hai**, toh "control" aur "treatment" labels bas random stickers hain. Har user ka number fixed hai; sirf coin flip ne decide kiya ki kaunse 10 users "treatment" kehlaaye. Toh hum saare possible coin flips dobara khel sakte hain: 20 users mein se 10 ko treatment chunne ke C(20, 10) = 184,756 tareeke hain. Har tareeke ka farak nikaalo, aur gino kitni baar farak **observed jitna ya usse zyada extreme** aaya. Wahi fraction **p-value** hai. Isko **permutation test** kehte hain: koi normal distribution, koi formula nahi, bas "labels shuffle karo aur dekho".

```java run
import java.util.*;

public class Main {
    static double mean(int[] v) {
        double s = 0;
        for (int x : v) s += x;
        return s / v.length;
    }

    public static void main(String[] args) {
        // Songs played per user on one day. Users were split at random into two arms of 10.
        int[] control   = {12, 15, 9, 20, 14, 11, 17, 13, 10, 16};
        int[] treatment = {16, 19, 12, 22, 18, 15, 21, 14, 17, 20};
        double observed = mean(treatment) - mean(control);
        System.out.printf(Locale.ROOT, "control mean %.1f, treatment mean %.1f, observed diff %+.1f%n",
                mean(control), mean(treatment), observed);

        int[] all = new int[20];
        System.arraycopy(control, 0, all, 0, 10);
        System.arraycopy(treatment, 0, all, 10, 10);
        int total = Arrays.stream(all).sum();

        // Exact permutation test: under H0 the labels do not matter, so every way of choosing
        // which 10 of the 20 users are "treatment" was equally likely. Enumerate all C(20,10) of them.
        long splits = 0, asExtreme = 0;
        for (int mask = 0; mask < (1 << 20); mask++) {
            if (Integer.bitCount(mask) != 10) continue;
            int sumT = 0;
            for (int i = 0; i < 20; i++) if ((mask >> i & 1) == 1) sumT += all[i];
            double diff = sumT / 10.0 - (total - sumT) / 10.0;
            splits++;
            if (Math.abs(diff) >= Math.abs(observed) - 1e-9) asExtreme++;   // two-sided
        }
        System.out.printf(Locale.ROOT, "exact: %d of %d label shuffles give |diff| >= %.1f -> p = %.4f%n",
                asExtreme, splits, Math.abs(observed), (double) asExtreme / splits);

        // Monte Carlo version: for big samples we cannot enumerate, so shuffle at random many times.
        Random rnd = new Random(42);
        int shuffles = 20_000, hits = 0;
        int[] work = all.clone();
        for (int s = 0; s < shuffles; s++) {
            for (int i = work.length - 1; i > 0; i--) {          // Fisher-Yates shuffle
                int j = rnd.nextInt(i + 1), t = work[i];
                work[i] = work[j];
                work[j] = t;
            }
            int sumT = 0;
            for (int i = 10; i < 20; i++) sumT += work[i];
            double diff = sumT / 10.0 - (total - sumT) / 10.0;
            if (Math.abs(diff) >= Math.abs(observed) - 1e-9) hits++;
        }
        System.out.printf(Locale.ROOT, "random: %d of %d shuffles as extreme -> p ~ %.4f%n", hits, shuffles, (double) hits / shuffles);
    }
}
```

```output
control mean 13.7, treatment mean 17.4, observed diff +3.7
exact: 5212 of 184756 label shuffles give |diff| >= 3.7 -> p = 0.0282
random: 579 of 20000 shuffles as extreme -> p ~ 0.0290
```

Output padho:

- 184,756 possible labelings mein se 5,212 mein |farak| ≥ 3.7 aaya: **p = 0.0282**. Matlab: agar layout ka sach mein koi asar nahi hota, toh sirf random split ki wajah se itna (ya zyada) farak lagbhag 2.8% baar dikhta.
- Ye rare hai (5% se kam), toh hum H0 ko **reject** karte hain: "effect real lagta hai".
- Bade data pe saare labelings gin nahi sakte (1 lakh users pe C(n, n/2) astronomical hai), toh random shuffles lete hain: 20,000 shuffles pe p ≈ 0.0290, exact ke paas. Shuffles badhao toh aur paas.
- "Two-sided" ka matlab: hum dono directions ke extreme gin rahe hain (|diff|), kyunki pehle se nahi pata tha ki layout madad karega ya nuksaan.

Ye permutation test har hypothesis test ka **mental model** hai: (1) ek test statistic chuno (yahan means ka farak), (2) H0 ke under uska distribution nikaalo (yahan shuffle karke), (3) dekho observed value us distribution mein kitni extreme hai. Z-test aur t-test bilkul yahi karte hain, bas step 2 mein shuffle ki jagah ek formula (normal ya t distribution) use karte hain, kyunki bade samples pe means ka farak lagbhag normal hota hai (**Central Limit Theorem**).

::: tip
Permutation test interviews mein underrated hai. Jab metric ajeeb ho (median, 95th percentile, koi ratio) aur formula yaad na ho, toh bolo: "Main labels shuffle karke null distribution bana lunga, aur observed statistic ka rank dekh lunga." Assumptions bahut kam hain: bas itna ki assignment random tha.
:::

## p-value: kya hai, aur kya nahi

**Definition**: p-value = **agar H0 sach ho**, toh observed jitna ya usse zyada extreme result aane ki probability.

Isme "agar H0 sach ho" sabse important hissa hai, aur yahin log galti karte hain. p = 0.03 ka matlab:

| Galat interpretation | Kyun galat |
|---|---|
| "3% chance hai ki H0 sach hai" | p-value H0 ki probability nahi; woh H0 ko **maan ke** data ki probability hai. P(data \| H0) ≠ P(H0 \| data). |
| "97% chance hai ki B behtar hai" | Wahi galti ulti taraf se. Iske liye prior chahiye (Bayesian analysis). |
| "Effect bada hai" | p effect ka size nahi batata. 1 crore users pe 0.01% ka farak bhi p = 0.001 de sakta hai. Size ke liye effect aur uska confidence interval dekho. |
| "p = 0.06, toh koi effect nahi" | "Saboot kaafi nahi" ≠ "effect zero hai". Absence of evidence is not evidence of absence. CI dekho: shayad [−0.1, +2.0] ho, yaani bada effect bhi possible hai. |
| "p = 0.049 aur p = 0.051 bilkul alag hain" | 0.05 ek convention hai, kudrat ka niyam nahi. Dono lagbhag same saboot hain. |

**Significance level α** (aksar 0.05) pehle se tay karte hain: agar p < α toh H0 reject. α = 0.05 ka matlab: jab sach mein koi effect nahi, tab bhi 5% experiments mein hum galti se "jeet" bol denge. Ye **false positive rate** hai jo hum jaan-boojh ke accept karte hain.

**Statistical vs practical significance**: "significant" ka matlab sirf "chance se mushkil" hai, "important" nahi. Har decision mein dono sawaal: (1) kya farak real hai? (p, CI), (2) kya itna bada hai ki ship karne, maintain karne aur risk lene layak ho? (business).

## Type I, Type II, significance aur power

Har test do tarah se galat ho sakta hai:

| | Sach: koi effect nahi (H0) | Sach: effect hai (H1) |
|---|---|---|
| Test ne bola "significant" | **Type I error** (false positive), probability α | Sahi (true positive), probability = **power** = 1 − β |
| Test ne bola "not significant" | Sahi | **Type II error** (false negative), probability β |

- **α** (significance level): false positive ki budget. Aksar 0.05.
- **β**: real effect ko miss karne ki probability. Aksar 0.2 rakhte hain.
- **Power = 1 − β**: agar effect sach mein Δ jitna hai, toh test usse pakad le, iski probability. Aksar **80%** (kabhi 90%).

Power teen cheezon pe depend karta hai: **effect kitna bada** (bada effect, aasaan), **noise kitna** (σ, metric ka spread), aur **sample size** (n). Inme se effect aur σ tumhare haath mein zyada nahi (CUPED se σ thoda ghata sakte ho, neeche), toh asli knob **n** hai. Isiliye experiment shuru karne se pehle sample size nikalna zaroori hai: kam users pe chalaoge toh real effects bhi "not significant" aayenge, aur team galat seekhegi ki "idea kaam nahi karta".

::: warn
**Underpowered test ka chupa hua nuksaan**: agar power kam hai aur fir bhi kabhi "significant" aa gaya, toh jo effect dikha woh aksar **asli se bahut bada** hota hai (kyunki chhote samples pe sirf woh runs threshold paar karte hain jinmein noise ne effect ko phula diya). Isko "winner's curse" ya exaggeration bhi kehte hain. Launch ke baad "humne +8% expect kiya tha, mila +2%": ye aksar underpowered experiments ki wajah se hota hai.
:::

## Two-proportion z-test aur confidence interval

Zyaadatar product metrics **proportions** hain: converted ya nahi, clicked ya nahi, retained ya nahi. Har user ek coin flip hai jiska "success" probability p hai. Do arms ke rates compare karne ka standard tool **two-proportion z-test** hai.

Chhote numbers se banao. Control mein 10,000 users, 1,000 ne checkout kiya: p̂_A = 0.100. Treatment mein 10,000 mein 1,100: p̂_B = 0.110. Farak d = +0.010 (1 percentage point; relative +10%).

**Step 1: noise kitna hai?** Ek proportion ka variance p(1 − p) hota hai (Bernoulli). n users ke mean (rate) ka variance p(1 − p)/n. Do independent arms ke farak ka variance = dono variances ka jod.

**Step 2: H0 ke under** dono rates barabar hain, toh unka common estimate **pooled rate** lo: p̂ = (1000 + 1100) / 20000 = 0.105.

```text
SE_pooled = sqrt( p(1 - p) * (1/nA + 1/nB) )
          = sqrt( 0.105 * 0.895 * (1/10000 + 1/10000) )
          = sqrt( 0.093975 * 0.0002 ) = sqrt(0.000018795) = 0.004335
z = d / SE = 0.010 / 0.004335 = 2.307
```

**Step 3: z ko p-value mein badlo.** H0 ke under z lagbhag standard normal hai. Two-sided p = 2 × (1 − Φ(|z|)), jahan Φ standard normal ka CDF hai. Φ(2.307) ≈ 0.9895, toh p ≈ 0.021.

**Confidence interval** ke liye pooled nahi, har arm ka apna variance use karte hain (CI H0 maan ke nahi banta):

```text
SE_ci = sqrt( pA(1 - pA)/nA + pB(1 - pB)/nB )
95% CI = d ± 1.96 * SE_ci
```

Java mein Φ built-in nahi hai, toh ek **erf approximation** chahiye. Hum Abramowitz and Stegun ka formula 7.1.26 use karenge (wahi jo [aie-16](#/topic/aie-16) mein tha): erf ki absolute error 1.5 × 10⁻⁷ se kam, jo p-values ke liye (≈ 10⁻⁶ tak) kaafi hai. Bahut chhote p-values (10⁻¹⁰) ke liye relative accuracy kharab hoti hai, par wahan decision waise bhi same hai.

```java run
import java.util.*;

public class Main {
    // Standard normal CDF from an erf approximation: Abramowitz and Stegun 7.1.26,
    // absolute error of erf below 1.5e-7 (fine for p-values down to about 1e-6).
    static double phi(double z) {
        double x = StrictMath.abs(z) / StrictMath.sqrt(2), t = 1 / (1 + 0.3275911 * x);
        double erf = 1 - t * (0.254829592 + t * (-0.284496736 + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429))))
                * StrictMath.exp(-x * x);
        return z >= 0 ? (1 + erf) / 2 : (1 - erf) / 2;
    }

    // Two-proportion z-test. Pooled SE for the test (H0 says both rates are equal),
    // unpooled SE for the confidence interval of the difference.
    static void compare(String label, int convA, int nA, int convB, int nB) {
        double pA = (double) convA / nA, pB = (double) convB / nB, diff = pB - pA;
        double pooled = (double) (convA + convB) / (nA + nB);
        double sePooled = StrictMath.sqrt(pooled * (1 - pooled) * (1.0 / nA + 1.0 / nB));
        double z = diff / sePooled;
        double p = 2 * (1 - phi(StrictMath.abs(z)));
        double seCi = StrictMath.sqrt(pA * (1 - pA) / nA + pB * (1 - pB) / nB);
        System.out.printf(Locale.ROOT, "%s%n  A %d/%d = %.2f%%  B %d/%d = %.2f%%  diff %+.2f points (%+.1f%% relative)%n",
                label, convA, nA, 100 * pA, convB, nB, 100 * pB, 100 * diff, 100 * diff / pA);
        System.out.printf(Locale.ROOT, "  pooled SE %.5f  z = %.3f  two-sided p = %.4f  95%% CI [%+.2f, %+.2f] points  -> %s%n",
                sePooled, z, p, 100 * (diff - 1.96 * seCi), 100 * (diff + 1.96 * seCi),
                p < 0.05 ? "reject H0" : "cannot reject H0");
    }

    public static void main(String[] args) {
        System.out.printf(Locale.ROOT, "Phi(1.96) = %.4f, Phi(-1.645) = %.4f, Phi(2.5758) = %.4f%n", phi(1.96), phi(-1.645), phi(2.5758));
        compare("checkout, 10,000 users per arm:", 1000, 10_000, 1100, 10_000);
        compare("same rates, 2,000 users per arm:", 200, 2_000, 220, 2_000);
    }
}
```

```output
Phi(1.96) = 0.9750, Phi(-1.645) = 0.0500, Phi(2.5758) = 0.9950
checkout, 10,000 users per arm:
  A 1000/10000 = 10.00%  B 1100/10000 = 11.00%  diff +1.00 points (+10.0% relative)
  pooled SE 0.00434  z = 2.307  two-sided p = 0.0211  95% CI [+0.15, +1.85] points  -> reject H0
same rates, 2,000 users per arm:
  A 200/2000 = 10.00%  B 220/2000 = 11.00%  diff +1.00 points (+10.0% relative)
  pooled SE 0.00969  z = 1.032  two-sided p = 0.3023  95% CI [-0.90, +2.90] points  -> cannot reject H0
```

Output padho:

- Pehli line approximation ka sanity check hai: Φ(1.96) = 0.9750, Φ(−1.645) = 0.0500, Φ(2.5758) = 0.9950. Ye wahi numbers hain jo har stats table mein hain.
- 10,000 per arm: d = +1.00 point, z = 2.307, **p = 0.0211**, 95% CI [+0.15, +1.85] points. CI 0 ko cross nahi karta, p < 0.05: dono ek hi baat keh rahe hain.
- **Wahi rates, 2,000 per arm**: z = 1.032, p = 0.3023, CI [−0.90, +2.90]. Effect same, par data kam, toh noise bada. "Not significant" ka matlab "effect nahi hai" nahi; CI dekho: −0.9 se +2.9 tak kuch bhi ho sakta hai. Ye test bas **underpowered** tha.
- Relative lift (+10%) report karna common hai, par uska CI seedha absolute CI ko p̂_A se divide karke nahi banta (denominator bhi random hai); uske liye delta method chahiye (neeche ratio metrics section).

**CI aur test ka rishta (duality)**: 95% CI = woh saare effect values jo 5% test se reject **nahi** hote. Toh "CI mein 0 nahi" ⇔ "p < 0.05" (lagbhag; pooled vs unpooled SE ki wajah se borderline cases mein thoda farak ho sakta hai). Interview mein p-value ke saath hamesha **effect + CI** bolo: "+1.0 point, 95% CI [+0.15, +1.85]" ek p-value se kahin zyada batata hai.

**95% CI ka sahi matlab**: agar hum yahi experiment baar-baar chalayein aur har baar ek CI banayein, toh unme se ~95% asli effect ko cover karenge. "95% probability hai ki asli effect is interval mein hai" kehna technically Bayesian statement hai; practical baat mein chal jaata hai, par interviewer stats-heavy ho toh pehla wala bolo.

::: tip
One-sided test (sirf "B behtar hai?" pe) ka threshold 1.645 hai, 1.96 nahi, toh ye "aasaani se significant" deta hai. Product experiments mein aksar **two-sided** rakhte hain, kyunki B ka nuksaan bhi utna hi important finding hai. One-sided sirf tab jab pehle se likha ho aur doosri direction ka sach mein koi matlab na ho (jaise non-inferiority test: "naya sasta model purane se X% se zyada bura toh nahi?").
:::

## Welch t-test: revenue jaise continuous metrics

Har metric 0/1 nahi hota. Revenue per user, minutes watched, orders per user: ye **continuous** (ya count) metrics hain. Inke liye means compare karte hain:

```text
t = (mean_B - mean_A) / sqrt( s_A^2/n_A + s_B^2/n_B )
```

jahan s² har arm ka **sample variance** (n − 1 se divide) hai. Ye **Welch's t-test** hai: dono arms ke variances alag maan ke chalta hai. Purana "Student's t-test" (pooled variance) maanta hai ki dono arms ka spread barabar hai; treatment aksar spread bhi badal deta hai (ek feature heavy users ko aur heavy bana de), toh **Welch ko default rakho**. Chhote samples pe t ka distribution normal se thoda "mota" (heavier tails) hota hai, aur kitna mota woh **degrees of freedom** (df) batate hain. Welch ke liye df ka Welch-Satterthwaite formula:

```text
df = (vA/nA + vB/nB)^2 / ( (vA/nA)^2/(nA-1) + (vB/nB)^2/(nB-1) )
```

t ka two-sided p-value nikaalne ke liye t-distribution ka CDF chahiye, jo **regularized incomplete beta function** se aata hai: P(|T| ≥ t) = I_x(df/2, 1/2) with x = df / (df + t²). Neeche woh from scratch hai: log-gamma (Lanczos approximation) aur incomplete beta ka continued fraction (Numerical Recipes wala standard tareeka). Interview mein ye code likhna nahi padta, par ye pata hona chahiye ki "t ka p-value t-distribution se aata hai, aur bade n pe woh normal ban jaata hai".

```java run
import java.util.*;

public class Main {
    static double mean(double[] v) { return Arrays.stream(v).sum() / v.length; }

    static double sampleVar(double[] v) {                 // divides by n - 1
        double m = mean(v), s = 0;
        for (double x : v) s += (x - m) * (x - m);
        return s / (v.length - 1);
    }

    // log Gamma via the Lanczos approximation (g = 7, 9 terms), about 15 correct digits for x > 0.
    static final double[] LANCZOS = {0.99999999999980993, 676.5203681218851, -1259.1392167224028,
            771.32342877765313, -176.61502916214059, 12.507343278686905, -0.13857109526572012,
            9.9843695780195716e-6, 1.5056327351493116e-7};

    static double logGamma(double x) {
        x -= 1;
        double a = LANCZOS[0], t = x + 7.5;
        for (int i = 1; i < 9; i++) a += LANCZOS[i] / (x + i);
        return 0.5 * StrictMath.log(2 * StrictMath.PI) + (x + 0.5) * StrictMath.log(t) - t + StrictMath.log(a);
    }

    // Continued fraction for the regularized incomplete beta function (modified Lentz method).
    static double betaCf(double a, double b, double x) {
        double c = 1, d = 1 - (a + b) * x / (a + 1);
        d = 1 / d;
        double h = d;
        for (int m = 1; m <= 200; m++) {
            int m2 = 2 * m;
            double aa = m * (b - m) * x / ((a + m2 - 1) * (a + m2));
            d = 1 / (1 + aa * d);
            c = 1 + aa / c;
            h *= d * c;
            aa = -(a + m) * (a + b + m) * x / ((a + m2) * (a + m2 + 1));
            d = 1 / (1 + aa * d);
            c = 1 + aa / c;
            double del = d * c;
            h *= del;
            if (StrictMath.abs(del - 1) < 1e-15) break;
        }
        return h;
    }

    static double incompleteBeta(double a, double b, double x) {
        if (x <= 0) return 0;
        if (x >= 1) return 1;
        double front = StrictMath.exp(logGamma(a + b) - logGamma(a) - logGamma(b)
                + a * StrictMath.log(x) + b * StrictMath.log(1 - x));
        return x < (a + 1) / (a + b + 2) ? front * betaCf(a, b, x) / a : 1 - front * betaCf(b, a, 1 - x) / b;
    }

    // Two-sided p-value of Student's t with df degrees of freedom: P(|T| >= |t|).
    static double tTwoSided(double t, double df) { return incompleteBeta(df / 2, 0.5, df / (df + t * t)); }

    static double phi(double z) {                         // A&S 7.1.26, as in the z-test demo
        double x = StrictMath.abs(z) / StrictMath.sqrt(2), k = 1 / (1 + 0.3275911 * x);
        double erf = 1 - k * (0.254829592 + k * (-0.284496736 + k * (1.421413741 + k * (-1.453152027 + k * 1.061405429))))
                * StrictMath.exp(-x * x);
        return z >= 0 ? (1 + erf) / 2 : (1 - erf) / 2;
    }

    public static void main(String[] args) {
        // Revenue per user in rupees over one week: skewed, many zeros, unequal spread.
        double[] a = {120, 0, 340, 80, 0, 150, 610, 90, 0, 220, 130, 60};
        double[] b = {180, 40, 520, 0, 260, 90, 950, 310, 150, 0, 410, 230, 75, 600, 120};
        double ma = mean(a), mb = mean(b), va = sampleVar(a), vb = sampleVar(b);
        double se = StrictMath.sqrt(va / a.length + vb / b.length);
        double t = (mb - ma) / se;
        // Welch-Satterthwaite degrees of freedom
        double df = StrictMath.pow(va / a.length + vb / b.length, 2)
                / (StrictMath.pow(va / a.length, 2) / (a.length - 1) + StrictMath.pow(vb / b.length, 2) / (b.length - 1));
        System.out.printf(Locale.ROOT, "A: n=%d mean %.2f sd %.2f | B: n=%d mean %.2f sd %.2f%n",
                a.length, ma, StrictMath.sqrt(va), b.length, mb, StrictMath.sqrt(vb));
        System.out.printf(Locale.ROOT, "diff %+.2f  SE %.2f  t = %.3f  Welch df = %.2f%n", mb - ma, se, t, df);
        System.out.printf(Locale.ROOT, "p (Welch t)          = %.4f%n", tTwoSided(t, df));
        System.out.printf(Locale.ROOT, "p (normal, as if z)  = %.4f%n", 2 * (1 - phi(StrictMath.abs(t))));
        System.out.printf(Locale.ROOT, "check: p(|T|>=2.0, df=5) = %.4f, p(|T|>=1.96, df=10000) = %.4f%n",
                tTwoSided(2.0, 5), tTwoSided(1.96, 10_000));
    }
}
```

```output
A: n=12 mean 150.00 sd 175.29 | B: n=15 mean 262.33 sd 263.21
diff +112.33  SE 84.73  t = 1.326  Welch df = 24.31
p (Welch t)          = 0.1972
p (normal, as if z)  = 0.1849
check: p(|T|>=2.0, df=5) = 0.1019, p(|T|>=1.96, df=10000) = 0.0500
```

Output padho:

- Revenue per user: A Rs 150.00, B Rs 262.33. B **75% zyada**! Par n = 12 aur 15, aur spread bahut bada (sd 175 aur 263, kayi users ka 0). SE 84.73, t = 1.326, Welch df = 24.31, **p = 0.1972**. Itne noise mein ye farak chance se aasaani se aa sakta hai.
- Normal approximation p = 0.1849 deta: thoda chhota, kyunki normal ki tails t se patli hain. Chhote samples pe z use karoge toh thoda zyada "significant" bologe. Bade n pe farak khatam: last line mein df = 10,000 pe |t| ≥ 1.96 ka p = 0.0500, bilkul normal jaisa.
- Check line: df = 5 pe P(|T| ≥ 2.0) = 0.1019, jo t-tables se match karta hai.

**Revenue jaise skewed metrics pe do practical baatein:**

1. Ek "whale" user (Rs 50,000 ka order) poore arm ka mean hila deta hai aur variance phula deta hai. Common fix: **capping / winsorizing** (har user ka value, maan lo, 99.9th percentile pe cap karo), cap **dono arms pe same** aur pehle se tay. Variance kaafi gir jaata hai, bias thoda aata hai.
2. Real A/B tests mein n hazaaron-lakhon mein hota hai, toh CLT ki wajah se means ka farak normal hota hai, aur Welch t ≈ z. Chhote n pe skewed data ke liye permutation test zyada bharosemand hai.

"Library mein ye ek line hai" (Python, scipy/statsmodels):

```python nocheck
from scipy import stats
from statsmodels.stats.proportion import proportions_ztest
from statsmodels.stats.multitest import multipletests

t, p = stats.ttest_ind(b, a, equal_var=False)                  # Welch t-test
z, p = proportions_ztest(count=[1100, 1000], nobs=[10000, 10000])  # pooled two-proportion z-test
reject, p_adj, _, _ = multipletests(pvals, alpha=0.05, method="fdr_bh")  # Benjamini-Hochberg
```

::: interview
"Revenue per user ke liye t-test chalega? Data toh bahut skewed hai, normal nahi." Strong answer: "t-test ko data normal nahi chahiye, **means ka farak** lagbhag normal chahiye, aur hazaaron users pe CLT ye de deta hai. Problem skew nahi, heavy tail hai: kuch whales variance itna phula dete hain ki power gir jaata hai, aur ek-do users result palat sakte hain. Toh main Welch t-test lunga (variances alag ho sakte hain), revenue ko pehle se tay percentile pe cap karunga (dono arms pe), aur agar n chhota hai toh permutation ya bootstrap se cross-check karunga. Saath mein median ya 'kitne users ne kuch bhi kharida' jaise robust metrics bhi dekhunga."
:::

## Sample size aur MDE: test se pehle ka hisaab

Ab woh sawaal jo har A/B interview mein aata hai: **"kitne users chahiye?"**

Ulta socho. Effect Δ hai, har arm mein n users, metric ka spread σ. Farak ke estimate ka SE = sqrt(2σ²/n). Hum chahte hain do cheezein ek saath:

1. H0 sach ho (Δ = 0) toh false positive sirf α = 5%: threshold = **1.96 × SE**.
2. Effect sach mein Δ ho toh 80% baar threshold paar ho: Δ estimate ke distribution ka 20th percentile threshold pe ho, yaani Δ − 0.84 × SE = 1.96 × SE.

Toh Δ = (1.96 + 0.84) × SE = 2.80 × sqrt(2σ²/n). Dono taraf square karke n nikaalo:

```text
n per arm = 2 * (z_{1-alpha/2} + z_{power})^2 * sigma^2 / delta^2
          = 2 * (1.96 + 0.84)^2 * sigma^2 / delta^2
          = 15.7 * sigma^2 / delta^2   ~   16 * sigma^2 / delta^2
```

Yahi famous **rule of thumb n = 16σ²/Δ² users per arm** hai (95% confidence, 80% power). 90% power chahiye toh 16 ki jagah **21**. Proportions ke liye σ² = p(1 − p) (baseline rate se). Ye wahi formula hai jo [aie-16](#/topic/aie-16) (16 · p(1 − p)/d²) aur [gsd-d08](#/topic/gsd-d08) (16σ²/Δ² per arm) mein hai. Eval ke paired comparison mein do alag groups nahi, same items dono taraf hote hain, toh wahan 2 ka factor nahi aata aur σ ki jagah paired differences ka σ_d: n ≈ 7.84 σ_d²/Δ² (d08 deep dive 4).

Formula se teen intuitions, jo interview mein bolne layak hain:

- **n ∝ 1/Δ²**: chhota effect pakadna bahut mehenga. Effect aadha karo toh users **chaar guna**.
- **n ∝ σ²**: noisy metric (revenue) ko zyada users chahiye; variance ghatao (CUPED, capping) toh users ghatenge.
- Proportions mein σ² = p(1 − p): chhota baseline (0.5% CTR) pe **relative** lift pakadna mushkil, kyunki absolute Δ bahut chhota ho jaata hai.

**MDE (minimum detectable effect)** ulti direction hai: traffic fixed hai (jaise 2 hafte, 20,000 users/day), toh 80% power ke saath sabse chhota effect kaunsa pakad sakte ho? Δ_min = sqrt(16σ²/n). Agar MDE tumhare expected effect se bada hai, toh test chalane ka fayda nahi: ya zyada time/traffic lo, ya variance ghatao, ya badi bet lagao.

Kohavi et al. (2009) ka classic example: 5% conversion, average revenue per user $3.75, revenue ka σ = $30. Neeche program wahi numbers nikaalta hai, phir MDE, aur aakhir mein **simulation se formula ko verify** karta hai: 2,000 nakli experiments, dekho kitni baar test sach mein effect pakadta hai.

```java run
import java.util.*;

public class Main {
    static double phi(double z) {                         // A&S 7.1.26, |error of erf| < 1.5e-7
        double x = StrictMath.abs(z) / StrictMath.sqrt(2), t = 1 / (1 + 0.3275911 * x);
        double erf = 1 - t * (0.254829592 + t * (-0.284496736 + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429))))
                * StrictMath.exp(-x * x);
        return z >= 0 ? (1 + erf) / 2 : (1 - erf) / 2;
    }

    // Inverse normal CDF by bisection on phi: good to about 1e-6, plenty for sample sizes.
    static double zOf(double prob) {
        double lo = -10, hi = 10;
        for (int i = 0; i < 100; i++) {
            double mid = (lo + hi) / 2;
            if (phi(mid) < prob) lo = mid; else hi = mid;
        }
        return (lo + hi) / 2;
    }

    // Users per arm: n = 2 (z_{1-alpha/2} + z_{power})^2 sigma^2 / delta^2
    static double perArm(double variance, double delta, double alpha, double power) {
        double k = zOf(1 - alpha / 2) + zOf(power);
        return 2 * k * k * variance / (delta * delta);
    }

    // One simulated experiment: returns true if the pooled two-proportion z-test rejects at 5%.
    static boolean rejects(Random rnd, int n, double pA, double pB) {
        int a = 0, b = 0;
        for (int i = 0; i < n; i++) {
            if (rnd.nextDouble() < pA) a++;
            if (rnd.nextDouble() < pB) b++;
        }
        double pooled = (a + b) / (2.0 * n);
        double se = StrictMath.sqrt(pooled * (1 - pooled) * 2.0 / n);
        return StrictMath.abs((b - a) / (double) n / se) > 1.96;
    }

    public static void main(String[] args) {
        double k80 = zOf(0.975) + zOf(0.80), k90 = zOf(0.975) + zOf(0.90);
        System.out.printf(Locale.ROOT, "z(0.975) = %.4f, z(0.80) = %.4f, z(0.90) = %.4f%n", zOf(0.975), zOf(0.80), zOf(0.90));
        System.out.printf(Locale.ROOT, "constant 2(z_a + z_b)^2: 80%% power %.2f (~16), 90%% power %.2f (~21)%n",
                2 * k80 * k80, 2 * k90 * k90);

        // Kohavi et al. (2009) example: 5% conversion, $3.75 average revenue per user, sd $30.
        double convVar = 0.05 * 0.95;
        System.out.println("rule of thumb n = 16 sigma^2 / delta^2 per arm:");
        System.out.printf(Locale.ROOT, "  revenue, detect 5%% of $3.75:     %,.0f%n", 16 * 30.0 * 30 / StrictMath.pow(0.05 * 3.75, 2));
        System.out.printf(Locale.ROOT, "  conversion, detect 5%% relative:  %,.0f%n", 16 * convVar / StrictMath.pow(0.05 * 0.05, 2));
        System.out.printf(Locale.ROOT, "  conversion, detect 20%% relative: %,.0f%n", 16 * convVar / StrictMath.pow(0.20 * 0.05, 2));
        System.out.printf(Locale.ROOT, "  exact formula for the 5%% case:   %,.0f (80%% power), %,.0f (90%% power)%n",
                perArm(convVar, 0.0025, 0.05, 0.80), perArm(convVar, 0.0025, 0.05, 0.90));

        // The other direction: traffic is fixed, what is the smallest effect we can detect (MDE)?
        int usersPerDay = 20_000, days = 14;
        double nArm = usersPerDay * days / 2.0;
        double mde = StrictMath.sqrt(16 * convVar / nArm);
        System.out.printf(Locale.ROOT, "MDE with %,d users/day for %d days (%,.0f per arm): %.3f points = %.1f%% relative%n",
                usersPerDay, days, nArm, 100 * mde, 100 * mde / 0.05);

        // Check the formula by simulation: 20% baseline, +4 points, n from the rule of thumb.
        int n = (int) StrictMath.round(16 * 0.20 * 0.80 / (0.04 * 0.04));
        Random rnd = new Random(42);
        int runs = 2_000, hitsEffect = 0, hitsNull = 0;
        for (int r = 0; r < runs; r++) {
            if (rejects(rnd, n, 0.20, 0.24)) hitsEffect++;
            if (rejects(rnd, n, 0.20, 0.20)) hitsNull++;
        }
        System.out.printf(Locale.ROOT, "simulation, n = %,d per arm, %,d experiments each:%n", n, runs);
        System.out.printf(Locale.ROOT, "  true effect +4 points: rejected %.1f%% of the time (power)%n", 100.0 * hitsEffect / runs);
        System.out.printf(Locale.ROOT, "  no effect (A/A):      rejected %.1f%% of the time (false positives)%n", 100.0 * hitsNull / runs);
    }
}
```

```output
z(0.975) = 1.9600, z(0.80) = 0.8416, z(0.90) = 1.2816
constant 2(z_a + z_b)^2: 80% power 15.70 (~16), 90% power 21.01 (~21)
rule of thumb n = 16 sigma^2 / delta^2 per arm:
  revenue, detect 5% of $3.75:     409,600
  conversion, detect 5% relative:  121,600
  conversion, detect 20% relative: 7,600
  exact formula for the 5% case:   119,303 (80% power), 159,713 (90% power)
MDE with 20,000 users/day for 14 days (140,000 per arm): 0.233 points = 4.7% relative
simulation, n = 1,600 per arm, 2,000 experiments each:
  true effect +4 points: rejected 80.2% of the time (power)
  no effect (A/A):      rejected 4.7% of the time (false positives)
```

Output padho:

- z(0.975) = 1.9600, z(0.80) = 0.8416: constant 2 × (1.96 + 0.8416)² = **15.70**, jise round karke 16. 90% power pe **21.01**: isliye "16 ki jagah 21".
- Revenue mein 5% change ($0.1875) ke liye **409,600 users per arm**. Conversion mein 5% relative (5.00% → 5.25%) ke liye **121,600**. Conversion mein 20% relative ke liye sirf **7,600**: effect 4 guna bada, users 16 guna kam. Revenue itna mehenga kyunki uska σ ($30) mean ($3.75) ka 8 guna hai.
- Exact formula (15.70 ke saath) 119,303 deta hai; 90% power pe 159,713. Rule of thumb thoda conservative hai, achhi baat.
- MDE: 20,000 users/day × 14 din = 140,000 per arm pe sabse chhota pakadne layak conversion effect **0.233 points = 4.7% relative**. Product manager "+2% relative" (5.00% → 5.10%) expect kar raha hai? Toh ye test usse pakad hi nahi sakta: (4.7 / 2)² ≈ 5.5x zyada users/time chahiye, ya CUPED, ya expectation sudhaaro.
- Simulation: 20% baseline, +4 points, n = 16 × 0.16 / 0.0016 = 1,600 per arm. 2,000 experiments mein test ne **80.2%** baar effect pakda (power ~80%, jaisa formula ne promise kiya), aur jab effect zero tha (A/A) tab **4.7%** baar galti se "significant" bola (α ~5%). Formula aur reality match.

**Duration ke rules**: n se din nikaalo (n × arms / daily eligible users), phir:

- Kam se kam **ek poora hafta**, behtar do: weekday aur weekend users alag hote hain, aur novelty effect ko settle hone ka time chahiye (neeche).
- Duration **pehle tay** karo aur tab tak chalao. "Significant ho gaya, rok do" = peeking (agla section).
- Sirf **eligible / triggered** users gino: checkout ka experiment hai toh sirf woh users jo checkout tak pahunche. Baaki users sirf noise jodte hain aur effect dilute karte hain.

::: note
**Current as of Dec 2026** (docs/ai-facts.md T34): rule of thumb n = 16σ²/Δ² per variant (95% confidence, 80% power), "Replace the 16 by 21 ... to increase the power to 90%", aur upar wala worked example (5% conversion, $3.75, σ = $30: revenue ke 5% change ke liye "over 409,000 users", conversion ke 5% ke liye "less than 122,000", 20% change ke liye 7,600) Kohavi, Longbotham, Sommerfield, Henne, "Controlled experiments on the web: survey and practical guide", Data Mining and Knowledge Discovery 18:140–181 (2009) se hain.
:::

## Peeking: roz dashboard dekhna kyun khatarnaak hai

Test chal raha hai, dashboard live hai, PM roz subah p-value dekhta hai. Teesre din p = 0.03 aaya: "jeet gaye, rok do, ship karo!" Isme galat kya hai?

Problem: p < 0.05 ka 5% wala promise **ek look** ke liye tha. Har baar jab tum dekhte ho aur "significant pe ruk jaane" ka option rakhte ho, tum chance ko ek aur mauka dete ho. Random noise mein z ek random walk ki tarah upar-neeche ghoomta hai; 20 baar dekhoge toh kabhi na kabhi woh 1.96 paar kar hi lega, chahe koi effect na ho. Final day pe woh wapas 0 ke paas aa jaata, par tum toh pehle hi ruk gaye.

Simulation se dekho. 2,000 **A/A tests** (dono arms same, effect zero; 10% conversion), har test mein 2,000 users per arm, aur har 100 users pe ek "look" (20 looks). Chaar rules compare karo:

1. **Fixed horizon**: sirf end pe ek baar dekho, |z| > 1.96.
2. **Peek and stop**: har look pe dekho, jab bhi |z| > 1.96 ho, ruk jao aur jeet declare karo.
3. **Constant boundary** (Pocock-style group-sequential boundary; isi family ka general roop Lan-DeMets alpha spending hai): har look pe ek **stricter** threshold, aisa chuna ki 20 looks milake false positive 5% rahe. Threshold ko alag A/A runs pe simulation se calibrate kiya hai.
4. **mSPRT (always-valid)**: mixture sequential probability ratio test. Har look pe ek likelihood ratio Λ nikaalo (H1 ke "average" vs H0), aur Λ ≥ 1/α = 20 pe ruko. Iski guarantee: **kitni bhi baar dekho, kabhi bhi ruko**, false positive ≤ α.

Phir wahi chaar rules ek **real effect** (10% → 12.5%) pe: kitni baar pakda, aur average kitne users pe ruke.

```java run
import java.util.*;

public class Main {
    static final int LOOKS = 20, STEP = 100;              // a look after every 100 users per arm, 2,000 per arm at the end
    static final double TAU = 0.02, ALPHA = 0.05;          // mSPRT mixing scale ~ size of effects we care about

    // One experiment observed at each look: z statistic and mSPRT likelihood ratio.
    record Path(double[] z, double[] lambda) {}

    static Path run(Random rnd, double pA, double pB) {
        double[] z = new double[LOOKS], lambda = new double[LOOKS];
        int a = 0, b = 0;
        for (int look = 0; look < LOOKS; look++) {
            for (int i = 0; i < STEP; i++) {
                if (rnd.nextDouble() < pA) a++;
                if (rnd.nextDouble() < pB) b++;
            }
            int n = (look + 1) * STEP;
            double pooled = (a + b) / (2.0 * n), diff = (b - a) / (double) n;
            double v = pooled * (1 - pooled) * 2.0 / n;               // variance of the difference under H0
            z[look] = diff / StrictMath.sqrt(v);
            // Normal-mixture SPRT: average the likelihood ratio over effects theta ~ N(0, TAU^2)
            lambda[look] = StrictMath.sqrt(v / (v + TAU * TAU))
                    * StrictMath.exp(TAU * TAU * diff * diff / (2 * v * (v + TAU * TAU)));
        }
        return new Path(z, lambda);
    }

    static double maxAbs(double[] z) {
        double m = 0;
        for (double x : z) m = StrictMath.max(m, StrictMath.abs(x));
        return m;
    }

    // Returns {rejected?, users per arm when the experiment stopped}
    static int[] decide(Path p, String rule, double threshold) {
        for (int look = 0; look < LOOKS; look++) {
            boolean last = look == LOOKS - 1;
            boolean stop = switch (rule) {
                case "fixed" -> last && StrictMath.abs(p.z()[look]) > 1.96;
                case "peek" -> StrictMath.abs(p.z()[look]) > 1.96;
                case "pocock" -> StrictMath.abs(p.z()[look]) > threshold;
                default -> p.lambda()[look] >= 1 / ALPHA;              // msprt
            };
            if (stop) return new int[] {1, (look + 1) * STEP};
        }
        return new int[] {0, LOOKS * STEP};
    }

    public static void main(String[] args) {
        Random rnd = new Random(42);

        // Calibrate one constant z threshold for 20 looks (a Pocock-style boundary) on separate A/A runs.
        int calib = 20_000;
        double[] maxes = new double[calib];
        for (int r = 0; r < calib; r++) maxes[r] = maxAbs(run(rnd, 0.10, 0.10).z());
        Arrays.sort(maxes);
        double pocock = maxes[(int) (0.95 * calib)];
        System.out.printf(Locale.ROOT, "calibrated constant threshold for %d looks: |z| > %.2f (instead of 1.96)%n", LOOKS, pocock);

        int runs = 2_000;
        List<Path> aa = new ArrayList<>(), ab = new ArrayList<>();
        for (int r = 0; r < runs; r++) aa.add(run(rnd, 0.10, 0.10));
        for (int r = 0; r < runs; r++) ab.add(run(rnd, 0.10, 0.125));

        System.out.println("rule                      A/A false positives   real +2.5 points: power, avg users/arm at stop");
        String[][] rules = {{"fixed", "fixed horizon, one look"}, {"peek", "peek 20x, stop at p<0.05"},
                {"pocock", "constant boundary"}, {"msprt", "mSPRT, always valid"}};
        for (String[] rule : rules) {
            int fp = 0, hits = 0;
            long users = 0;
            for (Path p : aa) fp += decide(p, rule[0], pocock)[0];
            for (Path p : ab) {
                int[] d = decide(p, rule[0], pocock);
                hits += d[0];
                users += d[1];
            }
            System.out.printf(Locale.ROOT, "%-25s %8.1f%%              %5.1f%%   %,6.0f%n", rule[1],
                    100.0 * fp / runs, 100.0 * hits / runs, (double) users / runs);
        }
    }
}
```

```output
calibrated constant threshold for 20 looks: |z| > 2.66 (instead of 1.96)
rule                      A/A false positives   real +2.5 points: power, avg users/arm at stop
fixed horizon, one look        4.8%               72.0%    2,000
peek 20x, stop at p<0.05      24.7%               83.6%      982
constant boundary              4.7%               57.6%    1,463
mSPRT, always valid            0.9%               36.1%    1,774
```

Output padho:

- **Fixed horizon**: A/A mein 4.8% false positives (promise 5%), real effect pe 72.0% power, hamesha 2,000 users.
- **Peek 20x**: A/A mein **24.7%** false positives. Matlab "koi effect nahi" wale har chaar mein se ek test ko tum "winner" bol doge: promise se 5 guna. Real effect pe 83.6% "power" aur 982 users pe ruke: ye fast lagta hai, par ye number bekaar hai kyunki false positive rate ke saath khareeda gaya hai.
- **Constant boundary**: 20 looks ke liye threshold |z| > 2.66 (1.96 nahi). False positives wapas **4.7%**. Keemat: max n same rakhne pe power 57.6% (fixed se kam), par jab effect hota hai toh average 1,463 users pe hi ruk jaata hai.
- **mSPRT**: false positives sirf **0.9%**, power 36.1%. Ye bahut conservative dikh raha hai, kyunki iski guarantee **continuous monitoring** ke liye hai (har user ke baad dekho, aur kabhi bhi ruko, koi max n nahi); hamare sirf 20 looks aur capped n pe woh guarantee "zyada" hai, aur uski keemat power mein di. Badle mein freedom milti hai: dashboard jab marzi dekho, p-value hamesha valid.

### Peeking ke fixes, ek line mein har ek

| Fix | Kaise | Kab |
|---|---|---|
| Fixed horizon | n aur duration pehle tay, beech mein sirf SRM/guardrail/bug ke liye dekho, decision end pe | Default; sabse simple |
| Alpha spending (group sequential) | Kuch planned looks (jaise 5), har look ka threshold pehle se; total α "budget" looks pe baanto. Pocock: har look same strict threshold. O'Brien-Fleming: shuru mein bahut strict (bahut bade effect pe hi ruko), end pe 1.96 ke paas (thoda upar) | Jab early stop chahiye (bade wins jaldi ship, ya harm jaldi pakadna) aur looks gine-chune hain |
| Always-valid p-values / mSPRT | Sequential test jiska p-value har waqt valid hai | Jab platform pe log live dashboard dekhte hi hain aur rokna practical nahi |
| Bayesian | Posterior aur decision rule | Peeking se automatically immune **nahi**: "P(B > A) > 95% pe ruko" bhi A/A mein baar-baar dekhne pe false wins badhata hai. Prior aur stopping rule pehle tay karo |

Guardrails ke liye peeking **theek** hai, balki zaroori hai: agar treatment crash rate 3x kar raha hai, toh end ka intezaar mat karo. Harm ke liye jaldi rokna safe direction hai (galti se ek achha feature rok diya, bas). Problem sirf "jeet" declare karne ke liye peeking mein hai.

::: note
**Current as of Dec 2026** (docs/ai-facts.md W33): always-valid inference aur mSPRT: Johari, Pekelis, Walsh (arXiv 1512.04922, 2015) likhte hain ki ordinary p-values "wholly unreliable" hain jab users "continuously monitoring" karke sample size khud chunte hain; published version "Always Valid Inference: Continuous Monitoring of A/B Tests", Operations Research 70 (2022), pp. 1806–1821. Chhota version: Johari, Koomen, Pekelis, Walsh, "Peeking at A/B Tests", KDD 2017 (Optimizely Stats Engine ka kaam). Demo ka Λ normal-mixture form hai (effect θ ~ N(0, τ²), τ = 0.02 hamara choice); production platforms τ ko purane experiments se tune karte hain.
:::

## Multiple metrics aur multiple comparisons

Ek experiment mein 20 metrics hain: conversion, revenue, sessions, search usage, retention, page load... Kisi ek mein p < 0.05 aa gaya. Jeet? Socho: **agar treatment ne kuch bhi nahi badla**, toh har metric pe 5% chance hai galti se "significant" aane ka. 20 metrics pe kam se kam ek "jeet" ka chance kitna?

```java run
import java.util.*;

public class Main {
    record Metric(String name, double p) {}

    public static void main(String[] args) {
        for (int k : new int[] {1, 5, 10, 20, 50})
            System.out.printf(Locale.ROOT, "%2d independent tests at 0.05, no real effects: P(at least one 'win') = %.0f%%%n",
                    k, 100 * (1 - StrictMath.pow(0.95, k)));

        List<Metric> metrics = List.of(
                new Metric("checkout conversion", 0.0004), new Metric("add to cart", 0.003),
                new Metric("revenue per user", 0.012), new Metric("sessions per user", 0.019),
                new Metric("search usage", 0.034), new Metric("day-7 retention", 0.041),
                new Metric("page load p95", 0.22), new Metric("support tickets", 0.38),
                new Metric("refund rate", 0.61), new Metric("app rating", 0.83));
        int m = metrics.size();
        double q = 0.05;

        // Benjamini-Hochberg: sort p ascending, find the largest rank i with p(i) <= i/m * q, reject ranks 1..i.
        List<Metric> sorted = new ArrayList<>(metrics);
        sorted.sort(Comparator.comparingDouble(Metric::p));
        int cut = 0;
        for (int i = 1; i <= m; i++) if (sorted.get(i - 1).p() <= (double) i / m * q) cut = i;

        System.out.println();
        System.out.println("rank  metric               p        raw<0.05  Bonferroni<0.005  BH bar i/m*q  BH");
        for (int i = 1; i <= m; i++) {
            Metric x = sorted.get(i - 1);
            System.out.printf(Locale.ROOT, "%3d   %-20s %-8.4f %-9s %-17s %-13.3f %s%n", i, x.name(), x.p(),
                    x.p() < q ? "yes" : "-", x.p() < q / m ? "yes" : "-", (double) i / m * q, i <= cut ? "yes" : "-");
        }
        long raw = metrics.stream().filter(x -> x.p() < q).count();
        long bonf = metrics.stream().filter(x -> x.p() < q / m).count();
        System.out.printf(Locale.ROOT, "significant: raw %d, Bonferroni %d, Benjamini-Hochberg %d%n", raw, bonf, cut);
    }
}
```

```output
 1 independent tests at 0.05, no real effects: P(at least one 'win') = 5%
 5 independent tests at 0.05, no real effects: P(at least one 'win') = 23%
10 independent tests at 0.05, no real effects: P(at least one 'win') = 40%
20 independent tests at 0.05, no real effects: P(at least one 'win') = 64%
50 independent tests at 0.05, no real effects: P(at least one 'win') = 92%

rank  metric               p        raw<0.05  Bonferroni<0.005  BH bar i/m*q  BH
  1   checkout conversion  0.0004   yes       yes               0.005         yes
  2   add to cart          0.0030   yes       yes               0.010         yes
  3   revenue per user     0.0120   yes       -                 0.015         yes
  4   sessions per user    0.0190   yes       -                 0.020         yes
  5   search usage         0.0340   yes       -                 0.025         -
  6   day-7 retention      0.0410   yes       -                 0.030         -
  7   page load p95        0.2200   -         -                 0.035         -
  8   support tickets      0.3800   -         -                 0.040         -
  9   refund rate          0.6100   -         -                 0.045         -
 10   app rating           0.8300   -         -                 0.050         -
significant: raw 6, Bonferroni 2, Benjamini-Hochberg 4
```

Output padho:

- Independent tests pe kam se kam ek false "win": 1 test pe 5%, 10 pe **40%**, 20 pe **64%**, 50 pe 92%. Yahi wajah hai ki "har metric dekho, jo green ho uska PR banao" ek machine hai jo random noise ko launches mein badalti hai.
- Table mein 10 metrics ke p-values. Raw 0.05 pe **6** significant.
- **Bonferroni**: har test ko α/m = 0.05/10 = 0.005 pe check karo. Sirf **2** bache (0.0004, 0.0030). Ye **family-wise error rate** (FWER: kam se kam ek false positive ki probability) ≤ 5% rakhta hai. Simple aur safe, par bahut conservative: real effects bhi kaat deta hai.
- **Benjamini-Hochberg (BH)**: p-values ascending sort karo; rank i ka bar (i/m) × q hai (q = 0.05). Sabse bada i dhoondho jiska p ≤ bar, aur rank 1 se i tak sab reject. Yahan rank 4 (0.0190 ≤ 0.020) aakhri pass hai; rank 5 (0.0340 > 0.025) fail. Toh **4** significant. BH **false discovery rate** (FDR: jo "significant" bole unme se galat ka expected fraction) ≤ q rakhta hai (guarantee independent ya positively correlated p-values ke liye; metrics aksar positively correlated hote hain, toh practice mein theek hai). Jab bahut saare metrics ya segments ho aur kuch false discoveries chal sakti hon, BH achha balance hai.
- Dhyan do: BH mein rank 3 (0.0120) apne bar 0.015 se neeche hai, toh woh pass hai; aur agar koi baad wala rank pass hota (maan lo ranks 7–10 ke p-values 0.22–0.83 ki jagah sab 0.045 aur 0.050 ke beech hote, toh rank 10 apne bar 0.050 pe pass hota), toh usse pehle ke saare ranks reject ho jaate, rank 5 (0.034 > 0.025) aur rank 6 (0.041 > 0.030) bhi, jo apne bars se upar hain. Isliye "sabse bada i" wala rule hai.

**Practical rules jo platforms aur achhi teams follow karti hain:**

1. **Ek primary metric** (ya OEC, overall evaluation criterion), pehle se likha hua. Decision usi pe. Ise multiple-comparison correction ki zaroorat nahi, kyunki woh ek hi hai.
2. **Secondary metrics** samajhne ke liye ("kyun jeeta?"), decision ke liye nahi; unpe BH ya stricter α.
3. **Guardrails** pe alag logic: "kya B nuksaan kar raha hai?" (aksar one-sided, aur harm pe jaldi rokna).
4. **Segments** ("Android users ke liye jeeta, iOS pe nahi") = multiple comparisons ka chupa roop. 10 segments × 20 metrics = 200 tests: kuch na kuch toh "significant" aayega. Segment findings ko **naye hypothesis** ki tarah treat karo aur naye test mein confirm karo.
5. **Kai variants** (A/B/C/D): har variant vs control ek alag comparison hai; teen variants = teen tests. Bonferroni (0.05/3) ya Dunnett jaise methods, aur zyada variants = zyada users.

::: interview
"Experiment mein 30 metrics hain aur 3 significant aaye: retention, search usage aur 'time on settings page'. Ship karein?" Strong answer: "Pehle: primary metric kya tha, pehle se tay? Agar woh flat hai, toh ye 3 'wins' 30 mein se expected noise ke andar hain: 30 × 0.05 = 1.5 false positives toh bina kisi effect ke bhi expected hain. Main BH correction lagaunga aur dekhunga kitne bachte hain, aur kya unki kahani ek doosre se consistent hai. Jo bachein unhe naye hypothesis maan ke ek follow-up experiment mein primary metric banake confirm karunga. Aur 'time on settings page' badhna achha hai ya bura (log settings mein khoye hue hain?) ye bhi sochna padega."
:::

## Variance reduction: CUPED ki maths

Power ka formula n = 16σ²/Δ² kehta hai ki agar σ² aadha kar do, toh users bhi aadhe. Users ke beech ka bahut saara variance **pehle se predictable** hai: jo user pichhle mahine 10 orders karta tha, woh is mahine bhi zyada karega, chahe kisi bhi arm mein ho. Ye variance treatment ke baare mein kuch nahi batata, bas shor hai. **CUPED** (Controlled-experiment Using Pre-Experiment Data) is predictable hisse ko nikaal deta hai.

Har user ke liye X = **experiment se pehle** ka value (jaise pichhle 2 hafte ke orders), Y = experiment ke dauraan ka value. Adjusted metric:

```text
theta    = cov(X, Y) / var(X)              (both arms pooled)
Y_cuped  = Y - theta * (X - mean(X))
```

Phir A/B comparison Y ki jagah Y_cuped pe karo (same t-test / z-test).

**Chhote numbers pe** (6 users, ek hi arm, sirf maths dekhne ke liye):

| User | X (pre-period orders) | Y (test period orders) | Y_cuped = Y − 0.7 (X − 7) |
|---|---|---|---|
| 1 | 2 | 5 | 5 + 3.5 = 8.5 |
| 2 | 4 | 3 | 3 + 2.1 = 5.1 |
| 3 | 6 | 9 | 9 + 0.7 = 9.7 |
| 4 | 8 | 6 | 6 − 0.7 = 5.3 |
| 5 | 10 | 12 | 12 − 2.1 = 9.9 |
| 6 | 12 | 10 | 10 − 3.5 = 6.5 |

- mean X = 7, mean Y = 7.5; cov(X, Y) = 9.8, var(X) = 14, toh **θ = 9.8 / 14 = 0.7**.
- var(Y) = 11.5, var(Y_cuped) = **4.64**; mean dono ka 7.5 (adjustment ka mean zero hai, kyunki X − mean(X) ka average 0 hai).
- Correlation ρ = 9.8 / sqrt(14 × 11.5) = 0.772, aur 1 − ρ² = 0.403 = 4.64 / 11.5. Variance **60% kam**.

**Kyun kaam karta hai (do lines ki proof):**

1. **Variance**: Var(Y − θX) = Var(Y) − 2θ Cov(X, Y) + θ² Var(X). θ pe derivative zero karo: θ = Cov(X, Y)/Var(X). Wapas daalo: Var(Y)(1 − ρ²). Toh jitna zyada pre-period aur test-period correlated, utna fayda. ρ = 0.7 pe variance ~half, yaani **aadhe users** mein wahi power.
2. **Unbiased**: treatment effect estimate = (Ȳ_B − Ȳ_A) − θ(X̄_B − X̄_A). X assignment se **pehle** naapa gaya, toh randomisation ki wajah se E[X̄_B − X̄_A] = 0: adjustment average mein effect ko nahi badalta, sirf noise ghataata hai.

Isi doosre point se sabse important rule nikalta hai: **X kabhi bhi aisi cheez na ho jo treatment se badal sakti hai** (jaise experiment ke dauraan ke sessions). Warna X̄_B − X̄_A zero nahi rahega aur tum effect ka hissa hi ghata doge (bias). Naye users jinka pre-period nahi hai: unka X = mean(X) rakho (adjustment zero: na fayda, na nuksaan), ya "X missing hai" ka indicator bhi covariate bana lo.

CUPED asal mein **regression adjustment** (ANCOVA) ka simple form hai: Y ko X pe regress karo aur residual pe compare karo. Iska bada bhai kai covariates use karta hai (ya ek ML model ki prediction as covariate); idea wahi hai. 10,000 users pe poora demo (ρ = 0.71, variance 50% bacha, "not significant" se "significant") [gsd-d08](#/topic/gsd-d08) deep dive 6 mein hai; wahan ka θ aur 1 − ρ² wala formula bilkul yahi hai.

**Variance ghatane ke aur tareeke:**

| Tareeka | Idea | Note |
|---|---|---|
| Capping / winsorizing | Extreme values ko ek cap pe kaato | Revenue jaise heavy-tail metrics pe bada fayda; cap pehle se tay, dono arms pe same |
| Triggering | Sirf un users ko analyse karo jinhe treatment se farak pad sakta tha | Checkout experiment mein sirf checkout pe pahunche users; dono arms pe same trigger rule (counterfactual logging) |
| Stratification / post-stratification | Pre-known groups (country, platform) ke andar compare karo, phir weighted jodo | Groups ke beech ka variance hat jaata hai |
| Behtar metric | Proportion "kya user ne kuch kharida" revenue se kam noisy | Sensitivity vs business meaning ka trade-off |
| Paired / interleaving | Same unit dono variants dekhe | Ranking ke liye interleaving ([gsd-d08](#/topic/gsd-d08)), evals ke liye paired diffs |

::: note
**Current as of Dec 2026** (docs/ai-facts.md T32): CUPED paper: Deng, Xu, Kohavi, Walker, "Improving the Sensitivity of Online Controlled Experiments by Utilizing Pre-Experiment Data", WSDM 2013 (Microsoft). Bing pe pre-experiment value ko covariate banake variance lagbhag 50% kam hua, yaani wahi power "only half of the users, or half the duration" mein.
:::

## SRM: sample ratio mismatch ka chi-square check

Tumne 50/50 split configure kiya. 100,000 users aaye: control 50,600, treatment 49,400. Thoda sa farak hai, chalta hai? **Nahi.** Ye SRM hai, aur jab tak iski wajah na mile, experiment ke metrics padhne layak nahi.

Check: **chi-square goodness of fit**. Expected counts E (configured split se), observed O:

```text
chi2 = sum over arms of (O - E)^2 / E          (df = arms - 1 = 1 for two arms)
```

- Expected 50,000 each. χ² = 600²/50,000 + 600²/50,000 = 7.2 + 7.2 = **14.4**.
- df = 1 pe χ² ka p-value = erfc(sqrt(χ²/2)) = erfc(2.683) ≈ **0.00015**.

Intuition bina chi-square ke: 50/50 coin ko 100,000 baar uchhalo toh "control" count ka SD = sqrt(n × 0.5 × 0.5) = 158. 600 ka farak **3.8 SD** hai (aur 3.79² = 14.4 = χ²: df = 1 pe chi-square bas z² hai). Itna bada imbalance random coin se lagbhag kabhi nahi aata. Iske ulte, 50,200 / 49,800 pe χ² = 1.6, p ≈ 0.21: normal shor.

**Threshold strict rakho** (jaise p < 0.0005), kyunki ye check har experiment pe, har din chalta hai: 0.05 rakhoge toh 5% healthy experiments bhi roz laal honge aur log alarm ignore karna seekh jaayenge. 50,600 / 49,400 (p ≈ 0.00015) is strict threshold pe bhi SRM hai.

**SRM kyun itna serious hai**: kuch users ek arm se **non-randomly** gayab hue (ya jude). Gayab users random nahi hote: aksar slow network wale, bots, crash hone wale, ya ek specific browser wale. Ab dono arms comparable nahi rahe, aur randomisation ki saari guarantee khatam. [gsd-d08](#/topic/gsd-d08) ke demo mein yahi hua: treatment ka exposure log slow-network users ko miss kar raha tha, true effect zero tha, par metric ne "+0.87 points, z = 2.76" ki fake jeet dikhayi. Common causes: exposure ek arm mein alag jagah log hona, bot filter ka ek arm ko zyada kaatna, treatment mein crash/timeout, redirects, caching, assignment hash ka bug.

::: note
**Current as of Dec 2026** (docs/ai-facts.md T33): Microsoft ExP: "every A/B test must first pass this Sample Ratio Mismatch (SRM) test before being analyzed", chi-square test with threshold "p-value < 0.0005"; Microsoft mein "about 6% of A/B tests have an SRM", aur LinkedIn ke triggered tests mein lagbhag 10% "used to suffer". Unka MSN example: B ke sabse engaged users bot samajh ke filter ho gaye, result negative dikha; fix ke baad positive.
:::

## Ratio metrics, delta method, aur unit of analysis

Ab ek subtle par bahut common galti. Metric: **CTR = total clicks / total pageviews**. Randomisation **user** pe hai (sahi baat). Analyst ne SE aise nikaala: "CTR ek proportion hai, toh SE = sqrt(p(1 − p) / total_pageviews)". Galat kyun?

Kyunki pageviews **independent nahi** hain. Ek user ke 20 pageviews ek hi insaan ke hain: agar woh "clicky" user hai toh uske saare pageviews pe clicks zyada. Binomial formula har pageview ko alag coin flip maanta hai, toh woh sochta hai ki tumhare paas 9,000 independent observations hain, jabki asal mein sirf 2,000 independent **users** hain, aur har user ka apna click-rate hai. Result: SE **chhota** dikhta hai, aur false positives badhte hain.

**Rule**: **unit of analysis** (jis pe variance nikaalte ho) = **unit of randomisation** (jis pe coin flip hua), ya analysis us correlation ko handle kare. User randomised hai aur metric per-pageview hai, toh woh ek **ratio of two per-user sums** hai: R = (Σ clicks_u) / (Σ pageviews_u) = Ȳ / X̄, jahan Y = user ke clicks, X = user ke pageviews. Ratio ka variance **delta method** se:

```text
R = mean(Y) / mean(X)
Var(R) ~ ( var(Y) - 2 R cov(X, Y) + R^2 var(X) ) / ( n * mean(X)^2 )
```

(n = users; var/cov per-user values ke sample variance/covariance.) Delta method ka idea: ek smooth function f(X̄, Ȳ) ko unke means ke paas first-order Taylor se linear karo, aur linear cheez ka variance aasaan hai. Relative lift (B/A − 1) ka CI bhi isi tareeke se banta hai.

Neeche 1,000 A/A experiments (2,000 users per arm, har user ke alag pageviews aur alag click-propensity). Har run mein naive aur delta-method SE nikaalo, aur dekho asli spread (A/A reruns ke beech CTR difference ka actual SD) kis se match karta hai:

```java run
import java.util.*;

public class Main {
    // One arm: per-user pageviews (x) and clicks (y). The metric is CTR = sum(y) / sum(x),
    // but the randomization unit is the user, so users (not pageviews) are the independent rows.
    record Arm(double[] x, double[] y) {
        double ctr() { return sum(y) / sum(x); }
    }

    static double sum(double[] v) { double s = 0; for (double a : v) s += a; return s; }
    static double mean(double[] v) { return sum(v) / v.length; }

    static double cov(double[] a, double[] b) {
        double ma = mean(a), mb = mean(b), s = 0;
        for (int i = 0; i < a.length; i++) s += (a[i] - ma) * (b[i] - mb);
        return s / (a.length - 1);
    }

    static Arm simulate(Random rnd, int users) {
        double[] x = new double[users], y = new double[users];
        for (int u = 0; u < users; u++) {
            int views = 1 + (int) (-4 * StrictMath.log(1 - rnd.nextDouble()));   // heavy-ish tail, mean ~4.5
            double r = rnd.nextDouble(), propensity = 0.02 + 0.30 * r * r;      // some users click a lot
            int clicks = 0;
            for (int v = 0; v < views; v++) if (rnd.nextDouble() < propensity) clicks++;
            x[u] = views;
            y[u] = clicks;
        }
        return new Arm(x, y);
    }

    // Naive: pretend every pageview is an independent Bernoulli trial.
    static double naiveVar(Arm a) {
        double p = a.ctr();
        return p * (1 - p) / sum(a.x());
    }

    // Delta method for a ratio of means: Var(ybar/xbar) ~ (s_y^2 - 2R s_xy + R^2 s_x^2) / (n xbar^2)
    static double deltaVar(Arm a) {
        int n = a.x().length;
        double r = a.ctr(), mx = mean(a.x());
        return (cov(a.y(), a.y()) - 2 * r * cov(a.x(), a.y()) + r * r * cov(a.x(), a.x())) / (n * mx * mx);
    }

    public static void main(String[] args) {
        Random rnd = new Random(42);
        int users = 2_000, reps = 1_000;
        double sumDiff = 0, sumDiff2 = 0, sumNaive = 0, sumDelta = 0;
        int fpNaive = 0, fpDelta = 0;
        for (int r = 0; r < reps; r++) {                    // A/A: both arms come from the same population
            Arm c = simulate(rnd, users), t = simulate(rnd, users);
            double d = t.ctr() - c.ctr();
            sumDiff += d;
            sumDiff2 += d * d;
            double seNaive = StrictMath.sqrt(naiveVar(c) + naiveVar(t)), seDelta = StrictMath.sqrt(deltaVar(c) + deltaVar(t));
            sumNaive += seNaive;
            sumDelta += seDelta;
            if (StrictMath.abs(d) > 1.96 * seNaive) fpNaive++;
            if (StrictMath.abs(d) > 1.96 * seDelta) fpDelta++;
            if (r == 0) System.out.printf(Locale.ROOT, "one A/A run: %,d users per arm, %,.0f vs %,.0f pageviews, CTR %.4f vs %.4f%n",
                    users, sum(c.x()), sum(t.x()), c.ctr(), t.ctr());
        }
        double trueSd = StrictMath.sqrt(sumDiff2 / reps - StrictMath.pow(sumDiff / reps, 2));
        System.out.printf(Locale.ROOT, "spread of the CTR difference over %,d A/A reruns (the truth): %.5f%n", reps, trueSd);
        System.out.printf(Locale.ROOT, "average naive SE (pageviews as independent):  %.5f%n", sumNaive / reps);
        System.out.printf(Locale.ROOT, "average delta-method SE (users as units):     %.5f%n", sumDelta / reps);
        System.out.printf(Locale.ROOT, "A/A runs called significant at 5%%: naive %.1f%%, delta method %.1f%%%n",
                100.0 * fpNaive / reps, 100.0 * fpDelta / reps);
    }
}
```

```output
one A/A run: 2,000 users per arm, 9,233 vs 9,247 pageviews, CTR 0.1205 vs 0.1208
spread of the CTR difference over 1,000 A/A reruns (the truth): 0.00613
average naive SE (pageviews as independent):  0.00483
average delta-method SE (users as units):     0.00597
A/A runs called significant at 5%: naive 11.3%, delta method 4.8%
```

Output padho:

- Ek run mein ~9,200 pageviews per arm, CTR ~0.12.
- **Asli** spread (1,000 reruns ke beech CTR difference ka SD): 0.00613.
- Naive SE (pageviews independent maan ke): **0.00483**, asli se 21% chhota. Delta-method SE (users as units): **0.00597**, asli ke paas.
- Nateeja: A/A tests (effect zero) mein naive analysis ne **11.3%** ko significant bola (promise 5%), delta method ne **4.8%**. Galat SE = dugna false positive rate, aur koi error message nahi.

Same baat har jagah jahan randomisation unit aur metric unit alag hain:

| Randomise | Metric | Galti | Sahi |
|---|---|---|---|
| User | CTR per pageview, latency per request, revenue per order | Pageviews/requests/orders ko independent ginna | Delta method, ya user-level bootstrap, ya per-user metric (har user ka CTR, phir mean) |
| City (marketplace) | Orders per user | Users ko independent ginna | Analysis city level pe (cluster SE); sirf ~utne hi independent units jitne cities |
| Conversation (chatbot) | Per-turn rating | Turns ko independent ginna | Clustered SE (jaise [gsd-d08](#/topic/gsd-d08) deep dive 4 mein evals ke liye) |

::: tip
Agar kabhi doubt ho ki SE sahi hai ya nahi, **A/A test** chalao (ya purane data pe nakli A/A split karo, jaise demo mein): agar 5% se kaafi zyada A/A runs "significant" aa rahe hain, toh variance formula galat hai. A/A tests platform ka sabse sasta health check hain.
:::

## Time ke effects: novelty, primacy, weekly cycles

Effect hamesha constant nahi hota. Teen common patterns:

- **Novelty effect**: naya cheez hai, log curiosity mein click karte hain. Pehle hafte +5%, teesre hafte +0.5%. Short test isse "bada win" samjhega. Naye AI features pe khaas taur pe (pehle hafte sab try karte hain).
- **Primacy (change aversion)**: ulta: log purane layout ke aadi hain, naya pehle confuse karta hai, pehle hafte −3%, phir sudharta hai. Short test ek achhe redesign ko maar dega.
- **Weekly cycles**: weekday aur weekend users alag hain. 3 din (Mon–Wed) ka test weekend users ko dekhta hi nahi.

Kaise pakdein:

1. **Effect over time** plot karo (daily effect, ya cumulative): agar effect gir raha hai/badh raha hai, toh abhi stable nahi.
2. **Naye vs purane users** alag dekho: naye users ke liye "naya" kuch nahi hai, toh unka effect novelty-free hai. Agar naye users pe effect zero aur purano pe bada, toh shayad novelty.
3. Kam se kam **1–2 poore hafte**, aur bade launches ke liye **holdout** (ek chhota group jise feature hafton/mahino tak nahi milta) se long-term effect naapo.

## Network effects aur interference

Standard A/B ki ek chupi assumption hai: **ek user ka outcome sirf uske apne arm pe depend karta hai**, doosron ke arm pe nahi (statistics mein SUTVA, "no interference"). Kuch products mein ye toot jaata hai:

- **Social / messaging**: treatment users ko naya "share" button mila, unhone control users ko zyada messages bheje, control ka engagement bhi badh gaya. Farak chhota dikhega (effect leak ho gaya).
- **Two-sided marketplaces** (food delivery, cabs, hotel booking): treatment mein naya dispatch algorithm riders ko tezi se orders deta hai. Riders ka pool **shared** hai, toh treatment ke orders control ke riders "kha" jaate hain. Treatment behtar dikhega, control bura, aur farak inflate. 100% launch pe woh farak gayab, kyunki total riders utne hi hain.
- **Pricing / ads auctions**: ek arm ke bids doosre arm ki prices badalte hain (shared budget, shared inventory).

Fixes, design level pe:

| Design | Kaise | Trade-off |
|---|---|---|
| **Cluster randomisation** | Poore clusters ko ek arm mein: city, region, social graph ke communities | Independent units kam (50 cities, 1 crore users nahi), toh power kam; analysis cluster level pe |
| **Switchback** | Ek region ko time windows mein switch karo: 30 min treatment, 30 min control, randomly | Marketplace mein supply-demand interference khatam; carryover (pichhli window ka asar) ke liye buffer, aur analysis windows pe |
| **Budget / inventory split** | Ads mein har arm ka alag budget aur alag inventory | Engineering mehenga |
| **Ego-network / graph cluster** | User aur uske dost ek arm mein | Graph clustering chahiye |

Interview mein marketplace ya social product aaye aur tum bina pooche "user-level 50/50" bol do, toh ye ek red flag hai. Bolo: "Yahan interference hai, toh main switchback (ya city-level) design karunga, aur power ke liye zyada time chahiye hoga."

## Guardrail metrics aur OEC

**Primary metric / OEC** woh hai jise tum improve karna chahte ho, aur ideally woh **long-term value** se juda ho (sirf short-term clicks nahi: clickbait clicks badhata hai par retention girata hai). **Guardrails** woh metrics hain jo kabhi bigadne nahi chahiye:

- **Business guardrails**: revenue, refunds, unsubscribes, support tickets, cost per request (LLM features mein bahut important).
- **Quality / user guardrails**: latency p95, crash rate, error rate, unsafe content rate.
- **Trust guardrails**: SRM, A/A health, exposure counts (ye metrics nahi, experiment ki validity ke checks hain).

Decision rule pehle likho, jaise: "Ship agar primary significant positive, aur koi guardrail significantly bura nahi, aur cost +20% se kam." Guardrail ke liye "significantly bura nahi" kaafi nahi hota agar guardrail ka power kam hai; behtar hai **non-inferiority**: "latency p95 ka CI ka upper end +100 ms se neeche ho". [aie-16](#/topic/aie-16) ka example yahi dikhata hai: primary jeeta (p = 0.0124), par unsafe replies 2.7x, toh ship nahi.

## Simpson's paradox: har din jeete, total mein haare

Experiment shuru mein dhire ramp kiya: Day 1 pe 1% users treatment mein (safety ke liye), Day 2 pe 50/50. Friday (Day 1) pe conversion naturally zyada hota hai, Saturday (Day 2) pe kam.

| | Control visitors | Control conv. | Treatment visitors | Treatment conv. |
|---|---|---|---|---|
| Day 1 (1% treatment) | 990,000 | 20,000 (2.02%) | 10,000 | 230 (2.30%) |
| Day 2 (50/50) | 500,000 | 5,000 (1.00%) | 500,000 | 6,000 (1.20%) |
| **Total** | 1,490,000 | 25,000 (**1.68%**) | 510,000 | 6,230 (**1.22%**) |

Treatment **dono din** jeeta (2.30% > 2.02%, 1.20% > 1.00%), par total mein **haara** (1.22% < 1.68%). Kaise? Control ka zyaadatar traffic high-conversion Day 1 se aaya, treatment ka zyaadatar low-conversion Day 2 se. Total ek **weighted average** hai, aur dono arms ke weights alag hain. Ye **Simpson's paradox** hai.

Fixes: (1) ramp ke **har stage ko alag** analyse karo, ya sirf us period ko jahan split constant tha; (2) agar milana hai toh **same weights** se (stratified estimate); (3) ramp ke dauraan allocation change ko analysis mein record karo. Same paradox segments ke saath bhi aata hai (har platform pe jeeta, total pe haara jab mix alag ho), aur ye SRM jaisi validity problems ka bhi signal ho sakta hai.

## Twyman's law aur trustworthiness

**Twyman's law**: "Any figure that looks interesting or different is usually wrong." Experiment mein ek button ka rang badla aur revenue +25%? Pehle bug dhoondho, celebration baad mein. Bahut bade ya bahut surprising results ke peeche aksar: SRM, logging bug, bot traffic, ek arm mein caching, galat metric definition, ya ek "whale" user.

Trustworthiness checklist (har result se pehle):

1. **SRM** pass? (p ≥ 0.0005)
2. **A/A** tests is metric pe ~5% false positive dete hain?
3. Effect **plausible** size ka hai? (pichhle experiments ka distribution dekho; zyaadatar ideas chhote ya zero effects dete hain)
4. Effect time ke saath **stable**? (novelty)
5. **Ek-do users** ya ek segment ne poora effect toh nahi banaya? (outliers, capping)
6. Primary metric **pehle se tay** tha? Analysis plan (duration, metric, segments) pehle likha tha?
7. Guardrails theek?

::: note
**Current as of Dec 2026** (docs/ai-facts.md W34, W40): Twyman's law aur "trustworthiness" ki poori soch Kohavi, Tang, Xu, "Trustworthy Online Controlled Experiments: A Practical Guide to A/B Testing" (Cambridge University Press, 2020) mein hai; chapter 3 "Twyman's Law and Experimentation Trustworthiness" hai. Experimentation platforms ke owners 2025 mein badle: OpenAI ne 2 Sep 2025 ko Statsig acquire karne ka announce kiya, Datadog ne Eppo acquire kiya (5 May 2025), GrowthBook independent open-core hai. Tools aur unke owners badalte rehte hain; statistics wahi rehti hai.
:::

::: note
**Current as of Dec 2026** (docs/ai-facts.md W44): A/B testing "ML breadth" rounds ke common topics mein **commonly reported** hai (bias-variance, metrics, boosting, embeddings, transformers ke saath), aur ML system design rounds mein "isse online kaise evaluate karoge?" ka follow-up lagbhag hamesha aata hai. Ye prep-site reports hain, kisi company ki official list nahi.
:::

## Worked interview answer: "Naye ranking model ka A/B test design karo"

Interviewer: "Hamare food delivery app mein restaurant ranking ka naya model hai, offline nDCG +3%. A/B test design karo." Ek strong answer ka structure (5–7 minute):

1. **Hypothesis aur metric**: "Primary: orders per user per week (ya conversion from search to order). Offline nDCG ([ml-02](#/topic/ml-02)) sirf proxy hai, isliye online test. Guardrails: delivery time, cancellation rate, restaurant-side concentration (top restaurants overload na hon), latency p95 of the ranking service."
2. **Unit aur interference**: "Users randomise karunga, hash(user_id) se. Par restaurants ki capacity shared hai: treatment kuch restaurants ko zyada orders bheje toh control ke liye unki delivery slow ho sakti hai. Agar ye risk bada hai toh city-level ya switchback design, warna user-level ke saath restaurant-side guardrails."
3. **Sample size**: "Orders per user ka σ pichhle data se, MDE business se (jaise +1%): n = 16σ²/Δ² per arm. Pre-period orders se CUPED, jo aksar variance ko kaafi ghata deta hai. Duration: n / daily eligible users, kam se kam 2 poore hafte (weekends, aur novelty)."
4. **Validity**: "Exposure tab log jab ranked list dikhi, dono arms mein same jagah. Roz SRM check. Pehle ek A/A ya chhota canary."
5. **Analysis**: "Fixed horizon, effect + 95% CI. Ratio metrics (CTR per impression) pe delta method kyunki unit user hai. Secondary metrics pe BH. Segments (naye users, cities) sirf samajhne ke liye."
6. **Decision**: "Primary positive aur guardrails non-inferior toh ramp 10% → 50% → 100%, saath mein 5% long-term holdout taaki 2 mahine baad bhi effect confirm ho. Ranking changes ke liye **interleaving** bhi chalaunga: woh A/B se kahin zyada sensitive hai, toh jaldi signal milega." ([gsd-d08](#/topic/gsd-d08), recsys side [ml-06](#/topic/ml-06))

## Interview traps: "kya hoga?"

Pehle khud socho, phir answer padho.

### Trap 1: "p = 0.03, toh 97% chance hai ki B behtar hai"

**Answer**: Nahi. p-value = P(itna extreme data | H0 sach). Ye H0 ya H1 ki probability nahi hai. "B behtar hone ki probability" ke liye Bayesian analysis aur ek prior chahiye. Sahi phrasing: "Agar koi effect na hota, toh itna bada farak 3% se kam baar dikhta." Saath mein effect aur CI batao.

### Trap 2: test ko "significant hote hi" rokna

PM ne har din dekha aur Day 4 pe p = 0.04 aate hi test rok diya. Kya hoga?

**Answer**: False positive rate 5% nahi rahega. Simulation mein 20 looks pe peek-and-stop ne A/A tests mein **24.7%** ko winner bola. Fix: duration pehle tay (fixed horizon), ya planned looks ke saath alpha spending (20 looks pe threshold ~2.66), ya always-valid methods (mSPRT). Harm ke liye (guardrails) jaldi rokna theek hai; "jeet" ke liye nahi.

### Trap 3: "not significant, toh feature kaam nahi karta"

**Answer**: Ho sakta hai test underpowered tha. CI dekho: 2,000 users per arm pe +1 point ka CI [−0.90, +2.90] tha: bada positive effect bhi possible hai. Pehle MDE check karo: agar MDE expected effect se bada tha, toh test kuch bata hi nahi sakta tha. "Absence of evidence is not evidence of absence."

### Trap 4: CTR pe binomial SE, randomisation user pe

**Answer**: Pageviews independent nahi (ek user ke saare pageviews correlated), toh binomial SE chhota aata hai. Demo mein naive SE asli se 21% chhota tha aur A/A false positives 11.3% (5% ki jagah). Fix: delta method (ratio of per-user means), ya user-level bootstrap, ya per-user metric.

### Trap 5: SRM aaya par "effect toh bahut achha hai"

Split 50/50 tha, aaya 50.6 / 49.4 on 1 lakh users, aur primary +4%. Ship?

**Answer**: Nahi. χ² = 14.4, p ≈ 0.00015: SRM. Kuch users ek arm se non-randomly gayab hain, toh dono arms ab comparable nahi; "+4%" bhi usi bias se aa sakta hai (d08 demo mein true effect zero pe "z = 2.76" ki fake jeet). Pehle wajah dhoondho (exposure logging, bot filter, crashes, redirects), fix karo, phir dobara chalao.

### Trap 6: CUPED mein during-experiment covariate

"Variance aur ghatane ke liye covariate X = experiment ke dauraan ke sessions le lete hain, correlation bahut high hai."

**Answer**: Galat. Treatment sessions badal sakta hai, toh X̄_B ≠ X̄_A, aur adjustment effect ka hissa hi kha jaayega (bias). CUPED ka unbiased hona isi pe tika hai ki X assignment se **pehle** naapa gaya. Sirf pre-experiment covariates.

### Trap 7: 20 metrics, ek jeeta

**Answer**: Bina kisi effect ke bhi 20 independent metrics pe kam se kam ek "win" ka chance 64% hai. Primary metric pehle se tay ho; baaki pe BH (FDR) ya Bonferroni (FWER); segment findings ko naye test mein confirm karo.

### Trap 8: marketplace mein user-level A/B

Cab app ka naya dispatch algorithm, user-level 50/50, treatment ka wait time 20% kam. 100% launch pe sirf 3%. Kyun?

**Answer**: Interference. Drivers ka pool shared tha: treatment ke riders ne control ke drivers bhi le liye, toh treatment behtar aur control bura dikha, farak inflate hua. 100% pe "doosra group" hai hi nahi. Fix: switchback (region × time windows) ya city-level cluster randomisation.

### Trap 9: ramp-up ke saath poore period ka total

**Answer**: Allocation beech mein badla (1% → 50%) aur traffic mix din ke hisaab se alag tha, toh poore period ka pooled total Simpson's paradox de sakta hai (har din jeeta, total mein haara). Constant-allocation period alag analyse karo ya stratify karo.

## Quick recap

- A/B test = random assignment, isliye causation. Sawaal hamesha: "kya ye farak chance se aa sakta tha?"
- Permutation test = mental model: labels shuffle karo, null distribution banao, observed ka rank dekho (demo: exact p = 0.0282). Z/t-tests yahi karte hain formula se.
- p-value = P(itna extreme data | H0). H0 ki probability nahi, effect ka size nahi. Hamesha effect + 95% CI bolo.
- α = false positive budget (5%), β = miss rate, power = 1 − β (80%). Power ke knobs: effect, σ, n.
- Two-proportion z-test: pooled SE for test, unpooled for CI. Φ via erf approximation (A&S 7.1.26, error < 1.5 × 10⁻⁷). Same +1 point: 10,000/arm p = 0.021, 2,000/arm p = 0.30.
- Welch t-test default for continuous metrics (variances alag); df Welch-Satterthwaite; bade n pe t ≈ z. Heavy tails: capping, permutation/bootstrap.
- **n = 16σ²/Δ² per arm** (95%, 80% power; 90% power → 21). n ∝ 1/Δ². MDE = sqrt(16σ²/n). Simulation ne 80.2% power aur 4.7% false positives confirm kiya. Paired evals: 7.84 σ_d²/Δ².
- Peeking: 20 looks pe peek-and-stop → ~25% false positives. Fixes: fixed horizon, alpha spending (Pocock/O'Brien-Fleming), mSPRT/always-valid. Guardrail harm pe jaldi rokna theek.
- Multiple comparisons: 1 − 0.95^k. Bonferroni (FWER, α/m), BH (FDR, p(i) ≤ i q/m). Ek primary metric pehle se.
- CUPED: θ = cov(X, Y)/var(X), Y − θ(X − X̄), variance × (1 − ρ²); X sirf pre-experiment.
- SRM: chi-square, df = 1, χ² = z²; threshold p < 0.0005; SRM pe metrics mat padho.
- Ratio metrics (CTR per pageview, user randomised): delta method; naive binomial SE chhota → false positives. Unit of analysis = unit of randomisation.
- Novelty/primacy, weekly cycles: 1–2 poore hafte, naye vs purane users, holdouts.
- Interference (social, marketplaces): cluster randomisation, switchback.
- Guardrails + non-inferiority; Simpson's paradox with ramps; Twyman's law: surprising = pehle bug dhoondho; A/A tests sabse sasta health check.

::: card
@q A/B test causation kaise deta hai, jabki before/after comparison sirf correlation?
@a Random assignment ki wajah se. Coin flip ko user ki kisi property se matlab nahi, toh average mein dono groups har cheez mein same hain (naapi hui aur anjaani, dono). Toh outcome ka farak ya treatment se hai ya chance se, aur chance ko statistics se naapte hain. Before/after mein time ke saath sab kuch badalta hai (season, campaigns, bugs), toh effect alag nahi kar sakte.
:::

::: card
@q p-value ki sahi definition kya hai, aur iski common galat interpretations?
@a p-value = agar H0 (koi effect nahi) sach ho, toh observed jitna ya usse zyada extreme result aane ki probability. Ye H0 ke sach hone ki probability nahi, "B ke behtar hone ka 97% chance" nahi, aur effect ka size bhi nahi. p > 0.05 ka matlab "effect nahi" nahi, sirf "saboot kaafi nahi". Isliye p ke saath effect aur confidence interval batao.
:::

::: card
@q Permutation test kaise kaam karta hai?
@a H0 ke under arm labels random stickers hain. Toh labels ko baar-baar shuffle karo (ya saare combinations gino), har baar test statistic (jaise means ka farak) nikaalo: ye null distribution hai. p-value = kitne shuffles mein statistic observed jitna ya zyada extreme aaya. Formula ya normality assumption nahi chahiye, bas random assignment. Median, percentiles, ajeeb metrics pe kaam aata hai.
:::

::: card
@q Type I error, Type II error aur power kya hain?
@a Type I = false positive: effect nahi tha par "significant" bola; probability α (aksar 5%). Type II = false negative: effect tha par miss kiya; probability β (aksar 20%). Power = 1 − β = real effect Δ ko pakadne ki probability (aksar 80%). Power badhta hai bade effect, kam noise (σ) aur zyada users (n) se.
:::

::: card
@q Two-proportion z-test kaise karte ho?
@a Rates p̂_A, p̂_B, farak d. H0 ke under pooled rate p̂ = total successes / total users, SE = sqrt(p̂(1 − p̂)(1/n_A + 1/n_B)), z = d / SE, two-sided p = 2(1 − Φ(|z|)). Confidence interval ke liye unpooled SE = sqrt(p_A(1 − p_A)/n_A + p_B(1 − p_B)/n_B), CI = d ± 1.96 SE. Java mein Φ erf approximation se (jaise Abramowitz-Stegun 7.1.26).
:::

::: card
@q Welch t-test Student t-test se behtar default kyun hai?
@a Student ka pooled t-test maanta hai ki dono arms ka variance barabar hai; treatment aksar spread bhi badalta hai (heavy users aur heavy). Welch har arm ka apna variance use karta hai: t = (mean_B − mean_A) / sqrt(s_A²/n_A + s_B²/n_B), df Welch-Satterthwaite formula se. Variances barabar hon tab bhi Welch lagbhag utna hi achha hai, toh default wahi. Bade n pe t ≈ z.
:::

::: card
@q n = 16σ²/Δ² kahan se aata hai?
@a Per arm n = 2(z_{1−α/2} + z_power)² σ²/Δ². 95% confidence (1.96) aur 80% power (0.84) pe 2 × 2.80² = 15.7 ≈ 16. Matlab effect Δ itna ho ki uska estimate 80% baar 1.96 SE ka threshold paar kare. 90% power pe constant 21. Proportions ke liye σ² = p(1 − p). Kohavi et al. (2009) ka rule of thumb.
:::

::: card
@q MDE kya hai aur traffic fixed ho toh kaise nikaaloge?
@a Minimum detectable effect = sabse chhota effect jo test given α aur power (80%) pe pakad sakta hai. MDE = sqrt(16σ²/n), n = users per arm. Example: 5% conversion, 140,000 per arm → 0.233 points (4.7% relative). Agar expected effect MDE se chhota hai toh test bekaar: zyada time/traffic, CUPED, ya badi bet.
:::

::: card
@q Peeking kya hai aur kitna nuksaan karta hai?
@a Test chalte-chalte baar-baar p-value dekhna aur pehli baar p < 0.05 aate hi jeet declare karke rok dena. Har look chance ko ek aur mauka deta hai. Simulation mein 20 looks pe A/A tests (effect zero) ka ~25% "winner" bana, promise 5% tha. Fix: fixed horizon, alpha spending (planned looks pe stricter thresholds), ya always-valid methods (mSPRT).
:::

::: card
@q Alpha spending aur always-valid p-values mein kya farak hai?
@a Alpha spending (group sequential, Pocock / O'Brien-Fleming): kuch planned looks, har look ka threshold pehle se, total α unpe baant diya; 20 looks ke liye constant threshold ~2.66. Always-valid (mSPRT, Johari et al.): continuous monitoring ke liye bana, kabhi bhi kitni bhi baar dekho, false positive ≤ α; keemat fixed max n pe kam power. Dono peeking ka honest jawab hain.
:::

::: card
@q Bonferroni aur Benjamini-Hochberg mein kya farak hai?
@a Bonferroni har test ko α/m pe check karta hai aur family-wise error rate (kam se kam ek false positive) ≤ α rakhta hai: safe par conservative. Benjamini-Hochberg p-values sort karke rank i ko i·q/m se compare karta hai, sabse bade passing rank tak sab reject; ye false discovery rate (significant mein galat ka expected fraction) ≤ q rakhta hai. Bahut metrics/segments pe BH zyada power deta hai.
:::

::: card
@q CUPED kya hai aur unbiased kyun rehta hai?
@a Har user ka pre-experiment value X (same metric, pichhle hafte) covariate hai: θ = cov(X, Y)/var(X), Y_cuped = Y − θ(X − X̄). Variance (1 − ρ²) guna ho jaata hai; ρ = 0.7 pe ~half, yaani aadhe users mein wahi power. Unbiased kyunki X assignment se pehle naapa gaya, toh randomisation se dono arms mein X̄ barabar (expectation mein), adjustment effect nahi badalta. During-experiment covariate bias deta hai.
:::

::: card
@q SRM kya hai aur kaise check karte ho?
@a Sample ratio mismatch: observed split configured split (jaise 50/50) se significantly alag. Chi-square goodness of fit: χ² = Σ(O − E)²/E, df = 1; strict threshold jaise p < 0.0005. Example: 1 lakh pe 50,600 / 49,400 → χ² = 14.4, p ≈ 0.00015: SRM. Matlab kuch users non-randomly gayab hain (logging, bots, crashes), arms comparable nahi; metrics padhna band, pehle bug dhoondho.
:::

::: card
@q CTR jaise ratio metric ka variance delta method se kyun nikaalte hain?
@a Randomisation user pe hai par CTR pageviews pe; ek user ke pageviews correlated hain, toh binomial SE (pageviews independent maan ke) bahut chhota aata hai. CTR = mean(clicks per user)/mean(pageviews per user), aur delta method ratio ka variance deta hai: (var(Y) − 2R cov(X, Y) + R² var(X)) / (n X̄²). Demo mein naive SE 21% chhota tha aur A/A false positives 11.3% the.
:::

::: card
@q Unit of randomisation aur unit of analysis alag hon toh kya problem hai?
@a Variance ka formula independent units maanta hai. Agar user randomise kiya aur analysis pageview/request/order level pe independent maan ke kiya, toh correlated observations ko alag gin liya, SE chhota, false positives zyada. Rule: analysis randomisation unit pe karo, ya correlation handle karo (delta method, clustered SE, user-level bootstrap).
:::

::: card
@q Novelty aur primacy effect kya hain, aur kaise pakadte ho?
@a Novelty: naya feature curiosity mein zyada use hota hai, effect time ke saath girta hai. Primacy (change aversion): log purane ke aadi, naya pehle bura perform karta hai, phir sudharta hai. Pakadne ke liye effect over time plot karo, naye users (jinke liye kuch "naya" nahi) vs purane users alag dekho, kam se kam 1–2 poore hafte chalao, aur long-term holdout rakho.
:::

::: card
@q Network effects / interference A/B test ko kaise todte hain, aur fix kya hai?
@a Standard A/B maanta hai ki user ka outcome sirf uske arm pe depend karta hai. Social products mein effect control tak leak hota hai (farak chhota dikhta), marketplaces mein shared supply (drivers, restaurants) ki wajah se treatment control ka hissa kha jaata hai (farak inflate). Fix: cluster randomisation (city, graph communities) ya switchback (region × time windows), analysis cluster/window level pe; power kam, toh zyada time.
:::

::: card
@q Simpson's paradox A/B test mein kaise aata hai?
@a Jab arms ka allocation ya traffic mix period/segment ke saath badle, jaise ramp-up: Day 1 pe 1% treatment, Day 2 pe 50%. Treatment har din jeet sakta hai par pooled total mein haar sakta hai, kyunki total weighted average hai aur dono arms ke weights alag hain. Fix: constant allocation wala period alag analyse karo, ya same weights se stratify karo.
:::

::: card
@q Twyman's law kya hai aur ek "too good" result pe kya karoge?
@a "Any figure that looks interesting or different is usually wrong." Bahut bada ya surprising result pe pehle bug dhoondho: SRM, exposure logging, bots, caching, metric definition, whales. Checklist: SRM pass, A/A healthy, effect plausible size, time ke saath stable, outliers ne nahi banaya, primary metric pehle se tay, guardrails theek. Kohavi, Tang, Xu (2020) ki book ka chapter 3 isi pe hai.
:::

::: quiz
@q Ek A/B test ka two-sided p-value 0.03 hai. Inme se kaunsa statement sahi hai?
@options
- 3% chance hai ki null hypothesis sach hai
- 97% chance hai ki treatment behtar hai
- Agar treatment ka koi effect na hota, toh itna ya isse zyada extreme farak lagbhag 3% baar dikhta
- Effect bada hai, kyunki p chhota hai
@answer 3
@explain p-value H0 ko maan ke data ki probability hai, P(data | H0), na ki H0 ya H1 ki probability. Effect ka size p se nahi, effect aur uske confidence interval se pata chalta hai: bahut bade n pe chhota effect bhi chhota p deta hai.
:::

::: quiz
@q Do arms mein conversion 10.0% aur 11.0% hai. 10,000 users per arm pe p ≈ 0.02 aaya, 2,000 users per arm pe p ≈ 0.30. 2,000 wale result ka sahi matlab kya hai?
@options
- Test underpowered tha: CI (lagbhag −0.9 se +2.9 points) mein zero bhi hai aur bada positive effect bhi, toh kuch decide nahi ho sakta
- Effect zero hai, kyunki p 0.05 se bada hai
- Chhote test mein effect ulta hai
- 2,000 users pe z-test valid nahi hai, sirf permutation test chalega
@answer 1
@explain Rates same hain, bas data kam hai, toh SE bada aur CI chauda. "Not significant" ka matlab "saboot kaafi nahi" hai, "effect nahi" nahi. 2,000 users pe bhi normal approximation theek hai; problem power ki hai.
:::

::: quiz
@q Baseline conversion 20% hai aur tum +4 percentage points pakadna chahte ho (95% confidence, 80% power). Rule of thumb n = 16σ²/Δ² se kitne users per arm?
@options
- 400
- 6,400
- 16,000
- 1,600
@answer 4
@explain σ² = p(1 − p) = 0.2 × 0.8 = 0.16, Δ² = 0.04² = 0.0016, n = 16 × 0.16 / 0.0016 = 1,600 per arm. Chapter ke simulation mein is n pe test ne ~80% baar effect pakda.
:::

::: quiz
@q MDE aadha karna hai (chhota effect pakadna hai), baaki sab same. Users per arm pe kya asar?
@options
- Dugne users
- Chaar guna users
- Aadhe users
- Koi farak nahi, sirf duration badhegi
@answer 2
@explain n ∝ 1/Δ²: Δ aadha toh n chaar guna. Isiliye chhote effects pakadna bahut mehenga hai, aur variance reduction (CUPED, capping) itni valuable hai.
:::

::: quiz
@q PM har din p-value dekhta hai aur jaise hi p < 0.05 aaye test rok deta hai. 20 looks ke saath A/A tests (effect zero) mein kya hoga?
@options
- False positive rate 5% hi rahega, kyunki har look pe threshold 0.05 hai
- False positive rate kaafi badh jaayega (simulation mein lagbhag 25%), kyunki har look noise ko threshold paar karne ka ek aur mauka deta hai
- False positive rate ghat jaayega, kyunki jaldi rukne se kam data aata hai
- Sirf power badhegi, false positives pe asar nahi
@answer 2
@explain 5% ka promise ek look ke liye hai. Peek-and-stop ke saath z ka random walk kabhi na kabhi 1.96 paar kar leta hai. Fix: fixed horizon, alpha spending (stricter per-look threshold, 20 looks pe ~2.66), ya always-valid methods.
:::

::: quiz
@q 10 secondary metrics ke p-values: 0.0004, 0.003, 0.012, 0.019, 0.034, 0.041, 0.22, 0.38, 0.61, 0.83. Benjamini-Hochberg (q = 0.05) kitne significant rakhega?
@options
- 6
- 2
- 10
- 4
@answer 4
@explain Rank i ka bar i × 0.05/10 hai: 0.005, 0.010, 0.015, 0.020, 0.025... Pehle chaar (0.0004, 0.003, 0.012, 0.019) apne bars ke neeche hain, paanchwa 0.034 > 0.025 fail, aur baad ka koi bhi rank pass nahi karta. Toh 4. Bonferroni (0.005) sirf 2 rakhta, aur bina correction 6.
:::

::: quiz
@q CUPED ke liye kaunsa covariate X sahi hai?
@options
- Har user ka same metric, experiment shuru hone se pehle ke do hafton ka
- Har user ke sessions, experiment ke dauraan
- Treatment arm ke users ka pre-period value, control ke liye zero
- Experiment ke end pe liya gaya user satisfaction survey
@answer 1
@explain CUPED unbiased tab hai jab X assignment se pehle naapa gaya ho: tab randomisation ki wajah se dono arms mein X ka expected mean same hai aur adjustment effect ko nahi badalta. Experiment ke dauraan ki koi bhi cheez treatment se badal sakti hai, aur sirf ek arm ka X use karna arms ko alag treat karta hai: dono se bias.
:::

::: quiz
@q 50/50 split configure kiya, 100,000 users mein control 50,600 aur treatment 49,400 aaye. Primary metric +4% significant hai. Sahi next step?
@options
- Ship karo, 0.6% ka imbalance chhota hai
- Treatment ke results ko 50,600 pe scale karke compare karo
- Ye SRM hai (χ² = 14.4, p ≈ 0.00015): metrics mat padho, pehle wajah dhoondho aur fix karke dobara chalao
- Sirf p-value ko Bonferroni se adjust karo
@answer 3
@explain 50/50 pe control count ka SD ~158 hai, 600 ka farak ~3.8 SD: random coin se lagbhag namumkin. Matlab users non-randomly gayab hue (logging, bots, crashes), arms comparable nahi, aur +4% bhi usi bias se aa sakta hai. Scaling ya p-value adjustment selection bias ko theek nahi karte.
:::

::: quiz
@q Users randomise kiye, metric CTR = total clicks / total pageviews. Analyst ne SE = sqrt(p(1 − p) / total_pageviews) liya. Kya hoga?
@options
- SE sahi hai, kyunki CTR ek proportion hai
- SE bada aayega, toh test conservative hoga
- Koi asar nahi, kyunki pageviews dono arms mein barabar hain
- SE chhota aayega, kyunki ek user ke pageviews correlated hain, aur A/A tests mein false positives 5% se kaafi zyada honge
@answer 4
@explain Independent units users hain, pageviews nahi. Clicky users ke saare pageviews pe clicks zyada hote hain, toh binomial formula information zyada samajhta hai. Demo mein naive SE asli se 21% chhota tha aur A/A false positives 11.3%. Delta method (ratio of per-user means) sahi SE deta hai.
:::

::: quiz
@q Cab app ne naya dispatch algorithm user-level 50/50 A/B pe test kiya: treatment ka wait time 20% kam. 100% launch ke baad sirf 3% kam hua. Sabse likely wajah?
@options
- Interference: drivers shared the, toh treatment ne control ke drivers bhi le liye aur farak inflate hua; switchback ya city-level design chahiye tha
- Test underpowered tha
- Peeking ki wajah se false positive
- Novelty effect: riders naye app ke aadi ho gaye
@answer 1
@explain Marketplace mein supply shared hoti hai, toh ek arm ka faayda doosre arm ka nuksaan banta hai: treatment behtar aur control bura dikhta hai. 100% pe doosra group hi nahi, toh woh "farak" gayab. Switchback (region × time windows) ya cluster randomisation is interference ko design se hatate hain.
:::
