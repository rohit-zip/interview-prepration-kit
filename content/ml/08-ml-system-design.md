# ML system design: features, skew, drift

"Design a fraud detection system for a payments app." "Design the ranking for a food delivery home feed." "Ads ke liye click-through rate predict karo." **ML system design** round mein model ka naam bolna sabse aasaan hissa hai. Jo cheez candidates ko alag karti hai woh baaki sab hai: problem ko ML problem mein kaise badla, labels kahan se aayenge aur kab aayenge, features training aur serving dono jagah **same** kaise banenge, offline metric business metric se kaise judega, model production mein kaise jaayega, aur do mahine baad jab duniya badal jaaye toh kaise pata chalega. Google ke engineers ka mashhoor paper (Sculley et al., "Hidden Technical Debt in Machine Learning Systems", NIPS 2015) yahi kehta hai ki real-world ML systems mein "massive ongoing maintenance costs" aam hain, aur model ka code poore system ka chhota sa hissa hai.

Is chapter mein: ML design round ka framework (aur woh [hld-26](#/topic/hld-26) aur [gsd-01](#/topic/gsd-01) se kahan alag hai), problem framing aur labels (delayed labels samet), **feature stores** aur **point-in-time joins** (leakage ka demo), **training-serving skew** (demo), batch vs online inference, model registry aur reproducibility, deployment (shadow, canary, A/B), **monitoring**: data drift (**PSI** from scratch), concept drift, prediction drift aur label delay (demo), retraining policies, feedback loops, aur ek poora worked design (fraud detection) interview format mein. Ye chapter **classic ML ops** ka owner hai; LLM apps ka ops (tracing, prompt registry, release process) [aie-19](#/topic/aie-19) mein hai. Metrics [ml-02](#/topic/ml-02) mein, A/B statistics [ml-07](#/topic/ml-07) mein, leakage aur splits ki basics [ml-01](#/topic/ml-01) mein, recommender ka ML side [ml-06](#/topic/ml-06) mein, aur ek poora recommendation system design [gsd-d07](#/topic/gsd-d07) mein. Saare demos plain-JDK `java run`, chhote synthetic data aur fixed seeds pe; tools ke naam sirf dated note boxes mein.

::: note
**Current as of Dec 2026** (docs/ai-facts.md W42, W43, W44): ML Engineer loops ke baare mein jo pata hai woh prep sites ki reports hain, kisi company ka official format nahi. Commonly reported: Meta ke MLE loop mein ek **ML system design** round hota hai jo "most often a recommendation or ranking system" pe hota hai, aur 2026 mein kuch tracks pe sub-domain focused ML design rounds aaye; ML coding rounds mein k-means, logistic regression, attention ka forward pass, AUC jaisi cheezein from scratch; aur breadth rounds mein bias-variance, metrics, class imbalance, trees vs boosting, embeddings, A/B testing. Apne target company ka format recruiter se confirm karo.
:::

## ML design round: framework

Interviewer ka signal wahi hai jo HLD mein ([hld-26](#/topic/hld-26)): vague problem ko scope karna, kaam karne wala design, depth, trade-offs, communication. Bas steps alag hain, kyunki ML system ki zyaadatar mushkilein **data** mein hain:

```mermaid
flowchart LR
    C["1. Clarify and business goal"] --> F["2. Frame as ML problem"]
    F --> D["3. Data and labels"]
    D --> FE["4. Features"]
    FE --> M["5. Model"]
    M --> OE["6. Offline eval"]
    OE --> S["7. Serving"]
    S --> ON["8. Online eval"]
    ON --> MO["9. Monitor and iterate"]
    MO --> D
```

| # | Step | Board pe kya likhna hai | 45-min round mein |
|---|---|---|---|
| 1 | Clarify | Business goal, users, scale, latency, constraints, kya "success" hai | 3–5 min |
| 2 | Frame | Input → output, ML task (classification, ranking, regression), **ML objective vs business metric**, "kya ML chahiye bhi?" | 3–4 min |
| 3 | Data and labels | Label source, label delay, class balance, data volume, privacy | 4–5 min |
| 4 | Features | 10–20 concrete features in groups, freshness tiers, feature store, point-in-time | 5–7 min |
| 5 | Model | Baseline → strong default (GBDT on tabular) → kab deep model; loss | 4–5 min |
| 6 | Offline eval | Split (time-based), metric (ml-02), slices, calibration, baseline se compare | 3–5 min |
| 7 | Serving | Batch vs online, latency budget, feature fetch, fallbacks | 4–6 min |
| 8 | Online eval | Shadow → canary → A/B (ml-07), guardrails | 3–4 min |
| 9 | Monitor and iterate | Data/prediction drift, label delay, retraining, feedback loops | 4–5 min |

### HLD aur GenAI framework se kya alag hai

| | Classic HLD ([hld-26](#/topic/hld-26)) | GenAI design ([gsd-01](#/topic/gsd-01)) | ML system design (yahan) |
|---|---|---|---|
| Dil kahan hai | Components: storage, scale, consistency | Model call ke aas-paas: quality, cost per request, safety, fallbacks | **Data**: labels, features, skew, drift |
| "Sahi" kaise pata | Tests | Evals (golden sets, judges) | Offline metrics on held-out data + A/B; labels aksar der se |
| Model kahan se | Koi model nahi | Aksar provider ka pre-trained LLM | **Tumhara khud ka trained model**, tumhare data pe |
| Badalta kya hai | Traffic | Provider ke model versions | **Duniya**: user behaviour, fraudsters, seasons, prices |
| Estimates | QPS, storage | Tokens, cost per request, GPU | QPS, feature store size, training data size, label rate, review capacity |
| Production ka bada risk | Outage, data loss | Hallucination, injection, cost blow-up | Leakage, skew, silent drift, feedback loops |

Jo **same** hai: requirements pehle, numbers se faisle, simple design pehle phir evolve, trade-offs bolna, aur wrap-up mein failures aur monitoring. Ek ML system ke around poora normal backend bhi hota hai (APIs, queues, caches); interviewer usse zyada model ke aas-paas ke data flow pe dhyan deta hai.

::: interview
"ML system design round ko kaise approach karte ho?" Strong answer: "Pehle business goal aur constraints clear karta hoon: kya optimise karna hai, latency, scale, kya galat hona zyada mehenga hai. Phir use ML problem mein frame karta hoon: input, output, ML objective, aur woh business metric se kaise judega; aur poochta hoon ki rules ya heuristic se kaam chal jaayega kya. Phir data aur labels, kahan se aur kitni der se aate hain. Features groups mein, point-in-time correct, ek feature store se training aur serving dono. Model: baseline, phir tabular pe GBDT, zarurat ho toh deep. Offline eval time split pe slices ke saath, serving ka latency budget, shadow aur canary, A/B se decision, aur monitoring: data drift, prediction drift, label delay, retraining policy, feedback loops."
:::

### ML design mein estimates kya hote hain

HLD jaise QPS aur storage ke saath, ML design mein ye numbers bolo (method [hld-07](#/topic/hld-07): per second = per day / 10^5, peak = 3x):

| Number | Kyun | Example (payments fraud, neeche) |
|---|---|---|
| Predictions/sec, avg aur peak | Serving capacity, latency budget | 5 crore/day → ~500/s, peak ~1,500/s |
| Training rows per window | Ek machine ya distributed training | 90 din × 5 crore = 450 crore rows, downsample ke baad ~5 crore |
| Positive rate | Imbalance, metric choice, downsampling | ~0.1% |
| Label delay | Training window, monitoring lag | Chargebacks: hafte |
| Online feature store size | KV cluster | ~110 GB |
| Human review capacity | Threshold aur queue size | ~5,000 cases/day = 0.01% |

## Step 1–2: clarify aur ML problem mein frame karo

**Business goal → ML objective** ka bridge sabse zyada poocha jaata hai, kyunki yahin sabse bade galat faisle hote hain:

| Business goal | Seedha ML objective (aksar galat) | Behtar framing |
|---|---|---|
| Fraud loss kam karo | Fraud accuracy maximise | P(fraud) per transaction, phir decision = `expected loss = p × amount` vs friction ka cost; metric: fraud loss caught at fixed review capacity / block rate |
| Feed pe engagement | P(click) | P(click), P(long view), P(hide) ka weighted sum; clickbait ka guardrail |
| Ads revenue | Clicks | Calibrated pCTR (bid × pCTR auction mein jaata hai), log loss + calibration |
| Delivery ETA | MAE in minutes | Quantile (p90) bhi, kyunki "late" ka nuksaan "early" se zyada |
| Support ticket routing | Accuracy over all classes | Macro-F1 (chhoti classes bhi), aur "unsure → human" ka option |

**"Kya ML chahiye bhi?"** Pehle rules aur heuristics se shuru karna kamzori nahi, maturity hai. Zinkevich ke "Rules of Machine Learning" (Google) ka Rule #1 hai "Don't be afraid to launch a product without machine learning", aur Rule #4 "Keep the first model simple and get the infrastructure right". Interview mein ek line: "v0 rules + popular baseline, logging pehle din se, taaki ML ke liye labels jama hon; v1 GBDT."

Clarifying questions jo zaroor poochho:

- Decision kya hai aur kaun leta hai: model akela (auto-block), model + human (review queue), ya sirf ranking?
- Galti ka cost: false positive (achhe user ko roka) vs false negative (fraud nikal gaya): kaun zyada mehenga, kitna?
- Latency: request ke andar (online, 50–100 ms) ya baad mein chal sakta hai (batch)?
- Scale: kitne predictions/sec, kitne entities (users, items, merchants)?
- Labels: kahan se, kitni der mein? Feedback kaisa dikhta hai?
- Constraints: privacy (kaunsa data use kar sakte hain), explainability (regulated domain), fairness.

## Step 3: data aur labels

| Label source | Example | Fayda | Dikkat |
|---|---|---|---|
| Natural outcome | Chargeback, purchase, churn, ETA actual | Sasta, bahut, asli | Der se aata hai; biased by the system's own decisions |
| Implicit behaviour | Click, dwell time, skip | Turant, bahut saara | Noisy, position-biased ([ml-06](#/topic/ml-06)) |
| Human annotation | Moderators, analysts, review queue | Saaf definition, edge cases | Mehenga, slow, annotators disagree (agreement naapo) |
| Heuristics / weak labels | Rules, keyword lists | Turant cold start | Model rules ki galti seekh leta hai |
| LLM-as-labeler | Text classification ke liye draft labels | Sasta, tez | Humans se calibrate karo ([aie-15](#/topic/aie-15)) |

**Label definition likh ke, version karke** rakho: "fraud = 90 din ke andar chargeback with fraud reason code, ya analyst-confirmed", "purchase = click ke 72 ghante ke andar order". Definition badli toh model ka matlab badla.

### Delayed labels

Bahut se ML systems mein label prediction ke **kaafi baad** aata hai: fraud ka chargeback hafton baad, loan default mahino baad, churn 30 din baad. Iske teen asar hain jo interview mein poochhe jaate hain:

1. **Training data**: haal ke transactions ke labels abhi "incomplete" hain. Unhe seedha "not fraud" maan ke train karoge toh recent fraud patterns legit label ke saath model mein jaayenge.
2. **Monitoring**: "pichhle hafte fraud rate gira" ya "model ki precision giri" aksar sirf adhoore labels hain.
3. **Feedback speed**: naya fraud pattern aaya toh labels se pata chalne mein hafte. Isliye proxy signals (user ne transaction dispute kiya, analyst review, step-up OTP fail) chahiye.

Demo: 1% transactions fraud hain, **har din same rate**. Chargeback delay: kam se kam 3 din, phir exponential tail (average ~15 din). "Aaj" ke din har age bucket ka observed fraud rate:

```java run
import java.util.*;

public class Main {
    public static void main(String[] args) {
        Random rnd = new Random(42);
        int today = 90, perDay = 10_000;
        double trueRate = 0.010;                       // 1% of transactions are fraud, every day
        // Chargeback delay in days: most arrive in 1-2 weeks, a long tail up to ~60 days
        int[] fraudByWeek = new int[13], knownByWeek = new int[13], txnByWeek = new int[13];
        for (int day = 0; day < today; day++) {
            int week = (today - 1 - day) / 7;          // 0 = the last 7 days
            if (week > 12) continue;
            for (int k = 0; k < perDay; k++) {
                txnByWeek[week]++;
                if (rnd.nextDouble() >= trueRate) continue;
                fraudByWeek[week]++;
                int delay = 3 + (int) (-12 * StrictMath.log(1 - rnd.nextDouble()));   // exponential tail, mean ~15 days
                if (day + delay < today) knownByWeek[week]++;
            }
        }
        System.out.println("txn age      txns    fraud (truth)  chargebacks known today  observed rate  label completeness");
        for (int w : new int[] {0, 1, 2, 3, 4, 8}) {
            System.out.printf(Locale.ROOT, "%2d-%2d days  %6d  %6d          %6d                    %.3f%%        %5.1f%%%n",
                    w * 7, w * 7 + 6, txnByWeek[w], fraudByWeek[w], knownByWeek[w],
                    100.0 * knownByWeek[w] / txnByWeek[w], 100.0 * knownByWeek[w] / fraudByWeek[w]);
        }
    }
}
```

```output
txn age      txns    fraud (truth)  chargebacks known today  observed rate  label completeness
 0- 6 days   70000     695              72                    0.103%         10.4%
 7-13 days   70000     682             316                    0.451%         46.3%
14-20 days   70000     709             512                    0.731%         72.2%
21-27 days   70000     735             619                    0.884%         84.2%
28-34 days   70000     667             601                    0.859%         90.1%
56-62 days   70000     687             681                    0.973%         99.1%
```

- Asli rate har hafte **1%** hai. Par aaj dekho toh pichhle 7 din ka observed rate **0.103%** hai, kyunki sirf 10.4% chargebacks abhi aaye hain. 14–20 din purane transactions mein bhi 72.2%.
- Dashboard pe ye "fraud 10x kam ho gaya" dikhega. Aur agar model ki precision isi data pe naapi toh "precision gir gayi" (jo flagged transactions fraud the, unke labels abhi aaye hi nahi).
- Ilaaj: **maturity window** (sirf woh transactions jinke labels ~95% aa chuke: is delay curve pe ~39 din, yaani 3 + 12 × ln 20, ~6 hafte; 8 hafte purane 56–62 din pe 99.1%), cohort-wise metrics ("har week ka rate, us week ki age ke saath"), aur delay curve se correction (observed ÷ expected completeness). Training mein bhi recent data ko "unlabelled" maano, "negative" nahi, ya label maturity ke hisaab se weight karo.

## Step 4: features aur feature store

Features ko **groups** mein bolo, har group mein 3–5 concrete examples, aur har feature ki **freshness** batao:

| Group | Fraud example | Freshness |
|---|---|---|
| Entity (user/merchant) profile | Account age, KYC level, merchant category, merchant's chargeback rate (as of yesterday) | Daily batch |
| Velocity / aggregates | User ke last 1 h mein transactions ka count aur sum, last 24 h mein naye payees | Streaming (seconds) |
| Request | Amount, time of day, channel, device id, IP, geo | Request ke saath |
| Relationship (cross) | Kya user ne is payee ko pehle pay kiya, amount vs user ka usual band, device kitne users pe | Streaming + lookup |
| Embeddings | Merchant/device graph embeddings | Daily |

### Feature store: offline aur online

Feature store ka kaam: **ek feature definition** se do store bharna, taaki training aur serving same cheez dekhein.

| | Offline store | Online store |
|---|---|---|
| Kya rakhta hai | Har feature ki **history**: `(entity, value, event_time)` | Har entity ki **latest** value |
| Kahan | Warehouse / data lake | Low-latency KV (Redis-type) |
| Kaun padhta hai | Training jobs: **point-in-time joins** | Serving: har request pe batch lookup, milliseconds |
| Kaise bharta hai | Batch + stream jobs, same transform code | Wahi jobs ("materialisation") |

```mermaid
flowchart LR
    EV[["Events: transactions, logins"]] --> ST["Stream jobs"]
    DB[("Source tables")] --> BJ["Batch jobs"]
    ST --> ON[("Online store: latest value")]
    BJ --> ON
    ST --> OFF[("Offline store: value history")]
    BJ --> OFF
    OFF --> TR["Training: point-in-time join"]
    ON --> SV["Serving: lookup by entity id"]
    TR --> MR[("Model registry")]
    MR --> SV
```

### Point-in-time join: leakage ka sabse common source

Training example = "transaction T, day 46 pe, label fraud". Uske saath feature "merchant ka fraud rate" judna hai. **Kaunsi value?** Galat jawab: feature table ki **aaj ki** value (snapshot), sirf merchant id pe join. Usme day 46 ke baad ki saari activity hai, aur **T ka apna label bhi**. Sahi jawab: **as-of join**: T ke time se pehle ki latest value. Serving pe yahi value hogi, kyunki future serving ke paas nahi hota.

Demo: 400 merchants (10% risky), 60 din, 4,800 transactions. Feature = merchant ka smoothed fraud rate. Days 46–60 pe evaluation, ek baar snapshot join se, ek baar point-in-time se:

```java run
import java.util.*;

public class Main {
    record Txn(int day, int merchant, boolean fraud) {}

    // AUC by pair counting: share of (fraud, legit) pairs where the fraud scores higher; ties count 0.5.
    static double auc(List<Double> score, List<Boolean> label) {
        double wins = 0; long pairs = 0;
        for (int i = 0; i < score.size(); i++) {
            if (!label.get(i)) continue;
            for (int j = 0; j < score.size(); j++) {
                if (label.get(j)) continue;
                pairs++;
                wins += score.get(i) > score.get(j) ? 1 : score.get(i).equals(score.get(j)) ? 0.5 : 0;
            }
        }
        return wins / pairs;
    }

    public static void main(String[] args) {
        Random rnd = new Random(42);
        int merchants = 400;
        double[] risk = new double[merchants];
        for (int m = 0; m < merchants; m++) risk[m] = rnd.nextDouble() < 0.1 ? 0.12 : 0.02;   // 10% risky merchants
        List<Txn> txns = new ArrayList<>();
        for (int day = 1; day <= 60; day++)
            for (int k = 0; k < 80; k++) {
                int m = rnd.nextInt(merchants);
                txns.add(new Txn(day, m, rnd.nextDouble() < risk[m]));
            }

        // Feature: merchant fraud rate = frauds / transactions at that merchant (smoothed with 1 / 20 prior).
        // "Snapshot" = the feature table as it looks TODAY (day 60), joined on merchant id only.
        int[] allN = new int[merchants], allF = new int[merchants];
        for (Txn t : txns) { allN[t.merchant()]++; if (t.fraud()) allF[t.merchant()]++; }

        // "As-of" = for a transaction on day d, use only transactions from days before d.
        // (Labels are treated as known the next day to keep the demo short; label delay is covered in its own section.)
        int[] runN = new int[merchants], runF = new int[merchants];
        List<Double> snapshot = new ArrayList<>(), asOf = new ArrayList<>();
        List<Boolean> label = new ArrayList<>();
        List<Integer> days = new ArrayList<>();
        int i = 0;
        for (int day = 1; day <= 60; day++) {
            int start = i;
            for (; i < txns.size() && txns.get(i).day() == day; i++) {
                Txn t = txns.get(i);
                snapshot.add((allF[t.merchant()] + 1.0) / (allN[t.merchant()] + 20.0));
                asOf.add((runF[t.merchant()] + 1.0) / (runN[t.merchant()] + 20.0));
                label.add(t.fraud());
                days.add(day);
            }
            for (int j = start; j < i; j++) { Txn t = txns.get(j); runN[t.merchant()]++; if (t.fraud()) runF[t.merchant()]++; }
        }

        // Offline evaluation on days 46-60 with each join; "online" = what serving can actually compute (as-of).
        List<Double> offSnap = new ArrayList<>(), offAsOf = new ArrayList<>();
        List<Boolean> offLabel = new ArrayList<>();
        for (int k = 0; k < days.size(); k++)
            if (days.get(k) >= 46) { offSnap.add(snapshot.get(k)); offAsOf.add(asOf.get(k)); offLabel.add(label.get(k)); }
        long frauds = offLabel.stream().filter(b -> b).count();
        System.out.printf("%d transactions, %d merchants; evaluation days 46-60: %d txns, %d fraud%n",
                txns.size(), merchants, offLabel.size(), frauds);
        System.out.printf(Locale.ROOT, "offline AUC, snapshot join (feature from day 60): %.3f%n", auc(offSnap, offLabel));
        System.out.printf(Locale.ROOT, "offline AUC, point-in-time join (as of txn day):  %.3f%n", auc(offAsOf, offLabel));
        System.out.printf(Locale.ROOT, "online AUC (serving can only compute as-of):      %.3f%n", auc(offAsOf, offLabel));

        // Why: in the snapshot the transaction's own label (and later ones) is inside its feature.
        int lowN = 0;
        for (int m = 0; m < merchants; m++) if (allN[m] <= 10) lowN++;
        System.out.println("merchants with <= 10 transactions in total: " + lowN + " of " + merchants);
        Txn t = null; int idx = -1;
        for (int k = 0; k < txns.size(); k++)
            if (days.get(k) >= 46 && txns.get(k).fraud() && allN[txns.get(k).merchant()] <= 10) { t = txns.get(k); idx = k; break; }
        System.out.printf(Locale.ROOT, "example: fraud txn on day %d at merchant %d: snapshot feature %.3f, as-of feature %.3f%n",
                t.day(), t.merchant(), snapshot.get(idx), asOf.get(idx));
    }
}
```

```output
4800 transactions, 400 merchants; evaluation days 46-60: 1200 txns, 37 fraud
offline AUC, snapshot join (feature from day 60): 0.924
offline AUC, point-in-time join (as of txn day):  0.618
online AUC (serving can only compute as-of):      0.618
merchants with <= 10 transactions in total: 143 of 400
example: fraud txn on day 46 at merchant 165: snapshot feature 0.069, as-of feature 0.040
```

- Snapshot join ka offline AUC **0.924**. Point-in-time join ka **0.618**. Production mein serving sirf as-of value compute kar sakti hai, toh asli performance 0.618 hai. Snapshot wala model launch hota toh "offline 0.92, online 0.62" wali classic kahani.
- Kyun itna farak? 400 mein se 143 merchants ke total sirf 10 ya kam transactions hain. Aise merchant pe ek fraud uske apne fraud rate ko bahut badha deta hai, toh snapshot feature mein **label khud chhupa hai**. Example: day 46 ka fraud transaction, merchant 165: snapshot feature 0.069 (us fraud ko gin ke), as-of 0.040.
- Ye bug code review mein nahi dikhta: join "sahi" dikhta hai (`ON merchant_id`). Pakadne ke tareeke: feature table mein `event_time` hona, training joins **as-of** (`feature.event_time <= example.event_time`), aur ek sanity check: koi single feature itna achha kyun hai? Too good to be true = leakage ([ml-01](#/topic/ml-01)).

::: interview
"Model offline bahut achha tha, production mein bahut kharab. Kya check karoge?" Strong answer: "Teen suspects order mein. Pehla, leakage: training mein koi feature future ki information le raha tha, jaise snapshot join jo example ke baad ki activity ya label khud include karta hai, ya random split jo future ko train mein daal deta hai. Main joins point-in-time check karunga aur time-based split pe dobara evaluate. Doosra, training-serving skew: served features log se nikaal ke training pipeline ke features se row-wise compare karunga. Teesra, distribution shift: training window aur abhi ka data alag, PSI aur slices se. Aur sanity: offline metric aur online metric same cheez naap rahe the ya nahi."
:::

## Training-serving skew

**Skew** = model ne training mein jo feature dekha, serving pe woh **alag tarike se** compute hua. Model ka code same, weights same, par inputs ka matlab badal gaya. Common causes:

| Cause | Example |
|---|---|
| Do code paths | Training features Python/SQL batch job mein, serving features Java service mein "re-implement" |
| Missing values | Training: missing → training mean; serving: missing → 0 |
| Time zones aur windows | Training "night" IST mein, serving UTC mein; "last 7 days" calendar days vs rolling 168 hours |
| Units aur scaling | Rupees vs paise; scaler naye data pe dobara fit |
| Stale features | Stream job ruka, online store 3 ghante purana; training mein hamesha fresh tha |
| Library/version | Tokenizer ya preprocessing library ka version alag |

Demo: ek fraud model (fixed weights) teen features pe: amount (scaled), amount ÷ user ka 7-day average, aur "raat hai?" (IST 00:00–06:00). Serving team ne features re-implement kiye, teen chhote farak ke saath: naye user (history nahi) ke liye average 0 aur ratio 10 ("divide by zero se bachne ke liye"), aur time zone bhool gaye. Same 2,000 logged requests, dono code paths se:

```java run
import java.util.*;

public class Main {
    // One raw request as logged: amount in rupees, the user's past 7-day amounts (may be empty), event hour in UTC.
    record Request(double amount, double[] past7d, int hourUtc) {}

    // Model trained offline (fixed weights): z = w0 + w1*amountZ + w2*avgRatio + w3*isNight
    static final double W0 = -4.0, W1 = 0.8, W2 = 1.5, W3 = 1.2;
    static final double AMOUNT_MEAN = 1500, AMOUNT_STD = 1200;      // scaler fitted on training data

    // Training pipeline (the batch job the model was trained with)
    static double[] trainingFeatures(Request r) {
        double avg = r.past7d().length == 0 ? 1500 : Arrays.stream(r.past7d()).average().orElseThrow(); // missing -> training mean
        int hourIst = (r.hourUtc() * 60 + 330) / 60 % 24;                                              // IST = UTC + 5:30
        return new double[] {(r.amount() - AMOUNT_MEAN) / AMOUNT_STD, r.amount() / avg, hourIst < 6 ? 1 : 0};
    }

    // Serving code, re-implemented by another team: three small differences
    static double[] servingFeatures(Request r) {
        double avg = r.past7d().length == 0 ? 0 : Arrays.stream(r.past7d()).average().orElseThrow();    // missing -> 0
        double ratio = avg == 0 ? 10.0 : r.amount() / avg;                                              // "avoid divide by zero"
        int hour = r.hourUtc();                                                                         // forgot the time zone
        return new double[] {(r.amount() - AMOUNT_MEAN) / AMOUNT_STD, ratio, hour < 6 ? 1 : 0};
    }

    static double score(double[] f) {
        double z = W0 + W1 * f[0] + W2 * f[1] + W3 * f[2];
        return 1 / (1 + StrictMath.exp(-z));
    }

    public static void main(String[] args) {
        Random rnd = new Random(42);
        List<Request> reqs = new ArrayList<>();
        for (int n = 0; n < 2000; n++) {
            double amount = Math.round(300 + 2500 * rnd.nextDouble());
            int k = rnd.nextDouble() < 0.15 ? 0 : 1 + rnd.nextInt(6);                    // 15% new users: no history
            double[] past = new double[k];
            for (int j = 0; j < k; j++) past[j] = Math.round(300 + 2500 * rnd.nextDouble());
            reqs.add(new Request(amount, past, rnd.nextInt(24)));
        }

        String[] names = {"amountZ", "avgRatio", "isNight"};
        double[][] sumT = new double[2][3];
        int[] rowsDiffer = new int[3];
        int flagged = 0, flagT = 0, flagS = 0;
        for (Request r : reqs) {
            double[] t = trainingFeatures(r), s = servingFeatures(r);
            for (int f = 0; f < 3; f++) { sumT[0][f] += t[f]; sumT[1][f] += s[f]; if (Math.abs(t[f] - s[f]) > 1e-9) rowsDiffer[f]++; }
            boolean bt = score(t) > 0.5, bs = score(s) > 0.5;
            if (bt) flagT++;
            if (bs) flagS++;
            if (bt != bs) flagged++;
        }
        System.out.println("same 2000 logged requests, features computed by both code paths:");
        System.out.println("feature    training-mean  serving-mean  rows that differ");
        for (int f = 0; f < 3; f++)
            System.out.printf(Locale.ROOT, "%-10s %10.3f %13.3f %12.1f%%%n", names[f], sumT[0][f] / reqs.size(), sumT[1][f] / reqs.size(),
                    100.0 * rowsDiffer[f] / reqs.size());
        System.out.printf("blocked at score > 0.5: training pipeline %d, serving %d; decisions that differ: %d%n", flagT, flagS, flagged);

        Request newUser = new Request(1200, new double[0], 20);      // 20:00 UTC = 01:30 IST
        System.out.printf(Locale.ROOT, "new user, Rs 1200 at 20:00 UTC: training features %s -> %.3f, serving %s -> %.3f%n",
                fmt(trainingFeatures(newUser)), score(trainingFeatures(newUser)), fmt(servingFeatures(newUser)), score(servingFeatures(newUser)));
    }

    static String fmt(double[] f) {
        StringJoiner j = new StringJoiner(", ", "[", "]");
        for (double x : f) j.add(String.format(Locale.ROOT, "%.2f", x));
        return j.toString();
    }
}
```

```output
same 2000 logged requests, features computed by both code paths:
feature    training-mean  serving-mean  rows that differ
amountZ         0.035         0.035          0.0%
avgRatio        1.111         2.381         14.2%
isNight         0.267         0.237         41.8%
blocked at score > 0.5: training pipeline 192, serving 447; decisions that differ: 385
new user, Rs 1200 at 20:00 UTC: training features [-0.25, 0.80, 1.00] -> 0.142, serving [-0.25, 10.00, 0.00] -> 1.000
```

- `amountZ` dono taraf same (0.0% rows differ). `avgRatio` **14.2%** rows pe alag: yahi naye users (~15%) hain, aur serving ne unhe ratio 10 diya. `isNight` **41.8%** rows pe alag: training mein raat = UTC 19:00–00:59 (IST 00:30–06:29), serving mein UTC 00:00–05:59; sirf ek ghanta (UTC 00) dono mein common, 10 ghante alag = 10/24 = 41.7%.
- Model ne training pipeline ke features pe 192 transactions block kiye; serving pe **447**. 385 decisions alag. Ek naya user, Rs 1,200, 20:00 UTC (IST 01:30): training features se score 0.142 (allow), serving se 1.000 (block).
- **Mean dekh ke skew miss hota hai**: `isNight` ka mean 0.267 vs 0.237, sirf 0.03 ka farak, kyunki dono "24 mein 6 ghante" hain, bas alag ghante. Row-wise compare (same request, dono code paths) ne 41.8% pakda. Isliye skew check = **served features log karo, unhi requests pe offline pipeline chalao, row-wise diff**.

Ilaaj, strongest se weakest:

1. **Log and train**: serve time pe jo features model ko diye, unhe log karo (`served_features`), aur **unhi** se agla model train karo. Skew structurally khatam (aur point-in-time bhi muft). Kami: naya feature add karo toh uska history nahi, kuch hafte "log and wait".
2. **Ek transform code**: feature definition ek jagah, training aur serving dono same library/code call karein (feature store isi ke liye).
3. **Skew monitoring**: roz served features ka sample offline pipeline se recompute, row-wise mismatch rate per feature, alert.

## Step 5–6: model aur offline evaluation

**Model ladder**, interview mein isi order mein bolo:

1. **Heuristic / rules baseline** (aur popularity, ya "fraud = 0" baseline jiska accuracy 99.9% hota hai: isliye accuracy metric nahi, [ml-02](#/topic/ml-02)).
2. **Logistic regression**: sasta, explainable, calibrated-ish, strong baseline ([ml-03](#/topic/ml-03)).
3. **Gradient-boosted trees** (XGBoost/LightGBM style): tabular data pe strong default. Missing values aur non-linear interactions khud handle, scaling nahi chahiye.
4. **Deep models**: jab bahut saare sparse categorical features (ids → embedding tables), sequences (events ka order), text/image, ya bahut data ho ([ml-04](#/topic/ml-04)). Recsys mein two-tower aur DLRM-style rankers ([ml-06](#/topic/ml-06)).

Offline evaluation ke rules (definitions [ml-01](#/topic/ml-01) aur [ml-02](#/topic/ml-02) mein):

- **Time-based split**: train on Jan–Sep, validate Oct, test Nov. Fraud aur recsys mein random split future leak karta hai.
- **Metric decision se juda ho**: fraud mein "recall at the review capacity" (top 0.01% scores mein, jitne cases review team dekh sakti hai, kitna fraud value pakda), PR-AUC (imbalanced), aur calibration agar threshold expected loss pe hai.
- **Slices**: naye users, bade amounts, har payment channel, har region. Overall metric badha aur ek slice gira = launch blocker ho sakta hai.
- **Baseline se compare**: current production model ke against, same test set pe.
- **Label maturity**: test window ke labels mature hon (upar wala delay demo).

### Model registry aur reproducibility

Har trained model ek **registry entry** hai, sirf ek file nahi:

| Field | Kyun |
|---|---|
| Model version + artifact | Kaunsa model chal raha hai, rollback kis pe |
| Training data snapshot / query + time range | Dobara same data se train ho sake |
| Feature list + feature definition versions | Serving ko pata ho kaunse features, kis version ke |
| Code commit, library versions, random seed, hyperparameters | Reproducibility |
| Offline metrics: overall + slices + calibration | Gate aur comparison |
| Stage: staging / shadow / canary / production / archived; approver | Release process aur audit |

"Ye model kis data pe bana?" ka jawab 6 mahine baad bhi dena pade (regulated domain mein audit, incident debugging). Reproducibility ka matlab: same snapshot + same code + same seed = same model (ya bahut paas).

## Step 7: serving: batch, online, streaming

| Mode | Kaise | Kab | Example |
|---|---|---|---|
| **Batch** | Raat ko sab entities pe predict, result KV/table mein, request pe sirf lookup | Prediction request pe depend nahi karta; entities limited | Daily churn scores, "similar items" lists, email recommendations |
| **Online (request-time)** | Request aaya, features fetch, model chalao, jawab milliseconds mein | Request ka context zaroori (amount, device, session) | Fraud check at payment, search ranking, ads CTR |
| **Streaming / near-real-time** | Events pe model chalta hai, result store mein | Seconds ki freshness, par request ke andar nahi | Account takeover alerts, live feature updates |

Online serving ka latency budget (fraud check, illustrative): feature lookup (online store, batch multi-get) 10 ms, velocity counters 5 ms, model (GBDT, ~500 trees, CPU) 3–5 ms, rules + decision 2 ms, network/overhead 10 ms: **~30–40 ms**, payment flow ka budget ~100 ms. Aur **fallback**: model ya feature store timeout = rules-only decision (ya conservative default), kabhi payment hang nahi. Feature missing ho toh wahi default jo training mein tha (skew!).

## Step 8: deployment: shadow, canary, A/B

```mermaid
flowchart LR
    R["Registry: new model"] --> G{"Offline gate"}
    G -->|fail| X["Stop"]
    G -->|pass| SH["Shadow: score, do not act"]
    SH --> CA["Canary: small traffic acts"]
    CA --> AB["A/B test: decision"]
    AB --> FU["Full rollout"]
    CA -->|guardrail breach| RB["Rollback to previous version"]
```

- **Shadow**: naya model asli traffic pe chalta hai, score log hota hai, **decision purana model leta hai**. User pe asar zero. Kya pakadta hai: latency, crashes, feature missing rates, score distribution (kya naya model 3x zyada block karega?), purane model se disagreement. Kya nahi pakadta: user behaviour pe asar.
- **Canary**: 1–5% traffic pe naya model decide karta hai; guardrails (block rate, latency, complaints, error rate) breach hue toh automatic rollback.
- **A/B test**: statistically decide karo ki naya behtar hai: primary metric (fraud loss per txn, ya conversion), guardrails, pehle se tay sample size ([ml-07](#/topic/ml-07); platform plumbing [gsd-d08](#/topic/gsd-d08)). Rankers ke liye **interleaving** tez shortlist deta hai ([ml-06](#/topic/ml-06)).
- **Rollback** ek config flip ho, deploy nahi: pichhla version registry mein warm.

LLM features ka same release flow (eval gate → shadow → canary → full) [aie-19](#/topic/aie-19) mein hai, prompt aur model versions ke saath.

## Step 9: monitoring aur drift

Chaar layers, upar se neeche zyada der se signal aata hai:

| Layer | Kya dekho | Kab pata chalta hai |
|---|---|---|
| System | Latency p95/p99, errors, timeouts, throughput | Turant |
| Data (inputs) | Missing rate, schema, ranges, **distribution drift (PSI)** per feature, feature freshness | Minutes–hours |
| Predictions | Score distribution, block/positive rate, per-slice rates | Hours |
| Outcomes | Precision/recall, calibration, business KPI (fraud loss, GMV) | **Label delay ke baad**: din se hafte |

### Drift ke prakaar

| | Kya badla | Example | Kaise dikhega |
|---|---|---|---|
| **Data drift** (covariate shift) | `P(x)`: inputs ka distribution | Festive sale: amounts badhe; naya app version; naya city launch | PSI/KS per feature, missing rates |
| **Concept drift** | `P(y \| x)`: same input ka sahi jawab | Fraudsters ne naya pattern seekha; same amount + time ab zyada risky | Sirf labels se (der se); ya proxy signals |
| **Prediction drift** | Model ke output ka distribution | Block rate 0.2% se 0.6% | Turant, par cause nahi batata |
| **Label/prior shift** | `P(y)`: base rate | Fraud wave, ya seasonal churn | Labels se, maturity ke baad |

Data drift ka matlab hamesha "model kharab" nahi: agar model ne aise inputs pehle dekhe the aur rishta same hai, toh theek. Concept drift ka matlab "model kharab", aur woh **inputs dekh ke nahi dikhta**. Isliye input drift aur outcome metrics dono chahiye.

### PSI: Population Stability Index

PSI ek feature (ya model score) ke **reference distribution** (training) aur **current distribution** (is hafte) ka farak ek number mein deta hai:

1. Reference data ko bins mein todo (aam taur pe training ke **deciles**: har bin mein 10% training data).
2. Har bin mein expected share `e_b` (training) aur actual share `a_b` (current).
3. `PSI = Σ_b (a_b − e_b) × ln(a_b / e_b)`. Khaali bin ke liye chhota floor (warna `ln 0`).

Ye do KL divergences ka jod hai: `PSI = KL(a ‖ e) + KL(e ‖ a)`, yaani symmetric KL. **KL divergence** `KL(p ‖ q) = Σ p ln(p / q)` asymmetric hai (`p` ke nazariye se `q` kitna alag), isliye PSI dono taraf jodta hai.

Common rule of thumb (industry convention, koi law nahi): **PSI < 0.1** stable, **0.1–0.25** dhyan do, **> 0.25** investigate. Demo: transaction amounts (log-normal, training 20,000 samples), teen production weeks:

```java run
import java.util.*;

public class Main {
    static final int BINS = 10;

    // Bin edges = deciles of the training (reference) sample, so each bin holds 10% of training data.
    static double[] edges(double[] ref) {
        double[] s = ref.clone();
        Arrays.sort(s);
        double[] e = new double[BINS - 1];
        for (int b = 1; b < BINS; b++) e[b - 1] = s[b * s.length / BINS];
        return e;
    }

    static double[] shares(double[] x, double[] edges) {
        double[] c = new double[BINS];
        for (double v : x) {
            int b = 0;
            while (b < edges.length && v >= edges[b]) b++;
            c[b]++;
        }
        for (int b = 0; b < BINS; b++) c[b] = Math.max(c[b] / x.length, 1e-4);   // floor: an empty bin would give ln(0)
        return c;
    }

    // PSI = sum over bins of (actual - expected) * ln(actual / expected)
    //     = KL(actual || expected) + KL(expected || actual): a symmetric KL divergence.
    static double psi(double[] e, double[] a) {
        double s = 0;
        for (int b = 0; b < BINS; b++) s += (a[b] - e[b]) * StrictMath.log(a[b] / e[b]);
        return s;
    }

    static double kl(double[] p, double[] q) {
        double s = 0;
        for (int b = 0; b < BINS; b++) s += p[b] * StrictMath.log(p[b] / q[b]);
        return s;
    }

    // Transaction amounts in rupees: log-normal; `shift` multiplies every amount, `heavy` adds a share of big orders.
    static double[] sample(Random rnd, int n, double shift, double heavy) {
        double[] x = new double[n];
        for (int i = 0; i < n; i++) {
            double v = StrictMath.exp(7.0 + 0.8 * rnd.nextGaussian()) * shift;
            if (rnd.nextDouble() < heavy) v *= 4;
            x[i] = v;
        }
        return x;
    }

    static String band(double p) { return p < 0.1 ? "stable" : p < 0.25 ? "watch" : "investigate"; }

    public static void main(String[] args) {
        Random rnd = new Random(42);
        double[] train = sample(rnd, 20_000, 1.0, 0.0);
        double[] edges = edges(train);
        double[] expected = shares(train, edges);
        String[] weeks = {"week 1 (same as training)", "week 2 (prices +20%)", "week 3 (sale: +30%, 20% big orders)"};
        double[][] prod = {sample(rnd, 5_000, 1.0, 0.0), sample(rnd, 5_000, 1.20, 0.0), sample(rnd, 5_000, 1.30, 0.20)};
        double[] lastShares = null;
        for (int w = 0; w < 3; w++) {
            double[] a = shares(prod[w], edges);
            double p = psi(expected, a);
            System.out.printf(Locale.ROOT, "%-36s PSI %.4f  (KL a||e %.4f + KL e||a %.4f)  %s%n", weeks[w], p, kl(a, expected), kl(expected, a), band(p));
            lastShares = a;
        }
        System.out.println("week 3 by bin (training deciles): expected vs actual share");
        for (int b = 0; b < BINS; b++) {
            String lo = b == 0 ? "0" : String.format(Locale.ROOT, "%.0f", edges[b - 1]);
            String hi = b == BINS - 1 ? "inf" : String.format(Locale.ROOT, "%.0f", edges[b]);
            System.out.printf(Locale.ROOT, "  [%5s, %5s)  %.3f  %.3f%n", lo, hi, expected[b], lastShares[b]);
        }
    }
}
```

```output
week 1 (same as training)            PSI 0.0014  (KL a||e 0.0007 + KL e||a 0.0007)  stable
week 2 (prices +20%)                 PSI 0.0476  (KL a||e 0.0237 + KL e||a 0.0239)  stable
week 3 (sale: +30%, 20% big orders)  PSI 0.3099  (KL a||e 0.1651 + KL e||a 0.1448)  investigate
week 3 by bin (training deciles): expected vs actual share
  [    0,   386)  0.100  0.042
  [  386,   555)  0.100  0.055
  [  555,   719)  0.100  0.066
  [  719,   889)  0.100  0.066
  [  889,  1092)  0.100  0.080
  [ 1092,  1352)  0.100  0.082
  [ 1352,  1664)  0.100  0.089
  [ 1664,  2136)  0.100  0.109
  [ 2136,  3078)  0.100  0.129
  [ 3078,   inf)  0.100  0.282
```

- **Week 1** (same distribution): PSI 0.0014, sirf sampling noise.
- **Week 2** (har price 20% upar): PSI **0.0476**, rule of thumb ke hisaab se "stable". Par har transaction 20% bada hai! Agar model ka threshold amount pe sensitive hai toh block rate badal jaayega. Seekh: PSI moti shift pakadta hai; thresholds feature-specific tune karo, aur prediction drift saath mein dekho.
- **Week 3** (sale, +30% aur 20% bade orders): PSI **0.3099**, investigate. Bin table: sabse upar wale bin (Rs 3,078+) mein expected 10%, actual **28.2%**; sabse neeche wale bin mein 4.2%. PSI ka sabse bada hissa wahi aakhri bin hai: (0.282 − 0.100) × ln(2.82) = 0.189.
- KL dono direction mein (0.1651 aur 0.1448) alag hain, jod PSI hai.

PSI ki limits: bins pe depend karta hai (deciles standard rakho), sample chhota ho toh noise, ek-dimensional hai (do features ka rishta badla toh nahi dikhega), aur **concept drift nahi pakadta**. Categorical features ke liye bins = categories (naye category ke liye alag bin).

### Retraining policies

| Policy | Kaise | Achha | Dikkat |
|---|---|---|---|
| **Scheduled** | Har din/hafte naye data pe retrain | Simple, predictable | Drift tez ho toh late; bina zarurat compute |
| **Triggered** | Drift/performance alert pe | Zarurat pe | Alert galat ho (pipeline bug) toh kachra data pe retrain |
| **Continual / online** | Har naye batch ke saath incremental update | Tez adapt (ads, recsys) | Stability, bugs turant model mein, debugging mushkil |

Har policy ke saath **guards**: naya model **same offline gate** se guzre (production model ke against, slices ke saath), sirf **mature labels** pe train, aur champion/challenger: naya tabhi jab sach mein behtar. "Drift alert aaya → auto-retrain → auto-deploy" bina gate ke khatarnaak hai: agar drift ka cause upstream bug hai (ek feature sab null aane laga), toh model us bug ko "seekh" lega.

### Feedback loops

Model ke decisions hi agle training data ko banate hain:

- **Fraud**: blocked transactions kabhi complete nahi hue, toh unka chargeback label kabhi nahi aata. Model ko pata hi nahi chalta ki unmein kitne legit the (false positives invisible). Agle model ke training data mein "jo block hua" missing hai.
- **Recsys**: model jo dikhata hai wahi clicks paata hai ([ml-06](#/topic/ml-06)).
- **Credit**: reject hue applicants ka repayment kabhi nahi dikhta.

Ilaaj: blocked/rejected ka ek random **sample human review** se label karo; **step-up** (OTP/verification) ko hard block ki jagah use karo taaki outcome dikhe; recsys mein exploration traffic with propensities; aur jahan possible ek chhota **holdout** jahan model ka faisla act nahi karta (fraud mein sirf low-amount aur limited exposure ke saath, kyunki fraud jaane dena mehenga hai). Interview mein trade-off bolo: label ke liye kitna nuksaan acceptable hai.

## Worked design: payments fraud detection

Interview format mein ek poora walkthrough. Numbers illustrative.

### 1. Clarify (~4 min)

- Product: UPI/card payments app. Model har payment pe **authorization se pehle** chalega.
- Decisions: **allow**, **step-up** (OTP/extra verification), **block**, ya **queue for review** (bade amounts, merchant payouts).
- Scale: 5 crore transactions/day → 5 crore / 10^5 = **~500/s average, ~1,500/s peak** (3x). Latency: risk decision **p99 ≤ 100 ms** (payment ka hissa).
- Base rate: ~0.1% fraud by count, par amount mein zyada (fraudsters bade amounts try karte hain).
- Cost: false negative = fraud loss (pura amount + chargeback fee); false positive = achha user ruka (friction, churn, support ticket).
- Review team: ~5,000 cases/day capacity (5 crore ka 0.01%).
- Labels: chargebacks (der se, demo jaisa), user complaints, analyst decisions.

### 2. Frame (~3 min)

- ML task: binary classification, `p = P(fraud | transaction, context)`, **calibrated** (kyunki decision expected loss pe hai).
- Decision rule (policy layer, model ke bahar): `expected loss = p × amount`. Block agar `p × amount` bahut bada; step-up agar beech mein; allow warna. Thresholds cost se aur review capacity se (cost-based thresholds [ml-02](#/topic/ml-02)). Policy layer alag hone ka fayda: business thresholds badal sakta hai bina model retrain ke.
- Offline metric: **fraud amount caught at a fixed step-up/block rate** (e.g., 0.5% transactions pe friction), PR-AUC, calibration (reliability). Online primary: fraud loss per ₹1 lakh processed; guardrails: step-up rate, payment success rate, complaint rate, latency.
- v0: rules (velocity limits, blocklists, new device + big amount) + logging. v1: GBDT. Rules baad mein bhi rehte hain (hard policies, regulatory).

### 3. Data aur labels (~4 min)

- Label: fraud = 90 din mein chargeback with fraud reason, ya analyst-confirmed, ya user-reported account takeover. Legit = mature window (90 din) bina chargeback.
- Delay: chargebacks hafton mein (demo: 7 din pe sirf ~10%). Training mein last ~90 din "immature", unhe negatives nahi maanna; fast proxies (user ne "ye maine nahi kiya" reported, OTP fail ke baad dispute) se early signal.
- Imbalance: 0.1%: negatives downsample karo training mein (aur calibration mein correct, [gsd-d07](#/topic/gsd-d07) jaisa formula), class weights, ya dono.
- Feedback loop: blocked transactions ka label nahi; random sample review + step-up outcomes.

### 4. Features (~6 min)

Upar wali table: profile (account age, KYC, device age), velocity (1 h / 24 h counts aur sums per user, device, payee, IP), request (amount, time, channel, geo), relationship (naya payee?, amount vs user band, device pe kitne accounts), merchant risk (as-of chargeback rate). Freshness: velocity counters **streaming** (Kafka → stream job → online store, seconds), profile daily batch. Sab point-in-time from the offline store; serving pe online store se ek batch lookup. Served features log hote hain (agle model ki training aur skew checks).

Estimates: online store ~10 crore users × ~1 KB + 1 crore merchants × ~1 KB ≈ **~110 GB** (replicated KV). Training data: 90 din × 5 crore = 450 crore rows; negatives 1% downsample + saare positives ≈ ~4.5 crore + ~45 lakh rows: ek machine pe GBDT train ho jaata hai.

### 5. Model (~4 min)

GBDT (log loss), ~100–300 features, daily retrain on mature labels + weekly full retrain. Calibration: downsampling correction + isotonic on recent mature data. Deep model tab jab sequence features (user ke last 50 events ka order) ya graph signals (device-account graph) important hon; tab bhi GBDT baseline ke against A/B.

#### Imbalance: negative downsampling aur calibration

0.1% fraud pe 450 crore rows mein se zyaadatar legit hain, toh training mein legit (negatives) ka ek chhota hissa rakhte hain (keep rate `w`, jaise 5%), saare frauds rakhte hain. Training sasti ho jaati hai aur ranking (AUC) pe asar nahi padta, par model ki **probabilities** galat ho jaati hain: usne fraud ko ~20x zyada aam dekha. Decision `p × amount` pe hai, toh ye correct karna zaroori hai. Bayes se formula (wahi jo [gsd-d07](#/topic/gsd-d07) ke multi-task heads mein hai):

```text
p = q / (q + (1 - q) / w)        q = model output trained on downsampled data, w = keep rate of negatives
```

Demo: 2 lakh transactions (~0.5% fraud), ek risk feature. Model downsampled data (saare frauds + 5% legit) pe logistic regression (plain GD, [ml-03](#/topic/ml-03)); evaluation **poore** asli data pe, raw score buckets mein:

```java run
import java.util.*;

public class Main {
    // Logistic regression on one feature, plain batch gradient descent (see ml-03 / ml-04)
    static double[] fit(double[] x, int[] y, int epochs, double lr) {
        double w = 0, b = 0;
        for (int ep = 0; ep < epochs; ep++) {
            double gw = 0, gb = 0;
            for (int i = 0; i < x.length; i++) {
                double p = 1 / (1 + StrictMath.exp(-(w * x[i] + b)));
                gw += (p - y[i]) * x[i];
                gb += p - y[i];
            }
            w -= lr * gw / x.length;
            b -= lr * gb / x.length;
        }
        return new double[] {w, b};
    }

    static double predict(double[] m, double x) { return 1 / (1 + StrictMath.exp(-(m[0] * x + m[1]))); }

    // Undo negative downsampling: q = probability from the downsampled model, keep = share of negatives kept
    static double correct(double q, double keep) { return q / (q + (1 - q) / keep); }

    public static void main(String[] args) {
        Random rnd = new Random(42);
        int n = 200_000;
        double[] x = new double[n];
        int[] y = new int[n];
        for (int i = 0; i < n; i++) {
            y[i] = rnd.nextDouble() < 0.005 ? 1 : 0;                       // 0.5% fraud
            x[i] = rnd.nextGaussian() + (y[i] == 1 ? 2.5 : 0);             // one risk feature
        }
        // Training set: every fraud, but only 5% of the legit transactions (keep = 0.05)
        double keep = 0.05;
        List<Integer> idx = new ArrayList<>();
        for (int i = 0; i < n; i++) if (y[i] == 1 || rnd.nextDouble() < keep) idx.add(i);
        double[] xs = new double[idx.size()];
        int[] ys = new int[idx.size()];
        int pos = 0;
        for (int k = 0; k < idx.size(); k++) { xs[k] = x[idx.get(k)]; ys[k] = y[idx.get(k)]; pos += ys[k]; }
        System.out.printf(Locale.ROOT, "full data %d rows (%.2f%% fraud); downsampled training set %d rows (%.1f%% fraud)%n",
                n, 100.0 * Arrays.stream(y).sum() / n, xs.length, 100.0 * pos / xs.length);

        double[] m = fit(xs, ys, 3000, 1.0);
        System.out.printf(Locale.ROOT, "model trained on downsampled data: w=%.3f b=%.3f%n", m[0], m[1]);

        // Evaluate on the FULL (real) distribution, by score bucket
        double[] edges = {0.0, 0.05, 0.2, 0.5, 1.01};
        System.out.println("raw-score bucket   txns   actual fraud   avg raw q   avg corrected p");
        double sumQ = 0, sumP = 0;
        for (int bkt = 0; bkt < edges.length - 1; bkt++) {
            int cnt = 0, fr = 0; double sq = 0, sp = 0;
            for (int i = 0; i < n; i++) {
                double q = predict(m, x[i]);
                if (q < edges[bkt] || q >= edges[bkt + 1]) continue;
                cnt++; fr += y[i]; sq += q; sp += correct(q, keep);
            }
            sumQ += sq; sumP += sp;
            System.out.printf(Locale.ROOT, "[%.2f, %.2f)  %7d      %.4f        %.4f      %.4f%n", edges[bkt], Math.min(edges[bkt + 1], 1.0),
                    cnt, fr / (double) cnt, sq / cnt, sp / cnt);
        }
        System.out.printf(Locale.ROOT, "overall: actual %.4f, avg raw %.4f, avg corrected %.4f%n",
                Arrays.stream(y).sum() / (double) n, sumQ / n, sumP / n);
        System.out.printf(Locale.ROOT, "example: q = 0.50 -> p = 0.50 / (0.50 + 0.50 / %.2f) = %.4f%n", keep, correct(0.5, keep));
    }
}
```

```output
full data 200000 rows (0.48% fraud); downsampled training set 10997 rows (8.7% fraud)
model trained on downsampled data: w=2.497 b=-5.438
raw-score bucket   txns   actual fraud   avg raw q   avg corrected p
[0.00, 0.05)   167602      0.0004        0.0076      0.0004
[0.05, 0.20)    21300      0.0060        0.1008      0.0057
[0.20, 0.50)     7719      0.0251        0.3142      0.0235
[0.50, 1.00)     3379      0.1699        0.7065      0.1711
overall: actual 0.0048, avg raw 0.0412, avg corrected 0.0047
example: q = 0.50 -> p = 0.50 / (0.50 + 0.50 / 0.05) = 0.0476
```

- Training set mein fraud **8.7%** dikha (asli 0.48%). Isliye raw outputs fule hue: overall average raw `q` 0.0412 vs asli rate 0.0048, aur [0.05, 0.20) bucket mein raw 0.1008 jabki asli 0.0060.
- Correction ke baad har bucket asli rate ke paas: 0.0004 vs 0.0004, 0.0057 vs 0.0060, 0.0235 vs 0.0251, 0.1711 vs 0.1699. Overall 0.0047 vs 0.0048.
- Correction monotonic hai, toh **order (AUC) same** rehta hai; sirf scale theek hota hai. Example: `q = 0.50` asal mein `p = 0.0476`.
- Production mein iske baad bhi recent mature data pe ek calibration step (Platt ya isotonic, [ml-02](#/topic/ml-02)) aur reliability monitoring, kyunki drift ke saath calibration bhi bigadta hai.

### 6. Offline eval (~4 min)

Time split (train Jan–Aug, validate Sep, test Oct with mature labels). Metric: fraud amount caught at 0.5% friction rate, PR-AUC, calibration per amount bucket. Slices: new users, high amount, each channel, each region, new merchants. Current production model ke against, same test set.

### 7. Serving (~5 min)

Online: payment service → risk service (gRPC) → online store multi-get + velocity counters → GBDT (CPU, ~5 ms) → policy layer → decision. Budget ~40 ms of 100 ms. Fallback: timeout pe rules-only decision (conservative for big amounts). Model version pinned per request, response mein `modelVersion`, served features log mein.

### 8. Online eval aur rollout (~3 min)

Shadow 1 hafta (score distribution, latency, block rate kya hota). Canary 5% with auto-rollback guardrails. A/B: primary fraud loss rate, par **label delay** ki wajah se faisla hafton baad; tab tak proxies (step-up fail rate, early disputes) aur guardrails pe chalo. Sample size ka hisaab [ml-07](#/topic/ml-07).

### 9. Monitoring aur iteration (~4 min)

PSI per top-30 feature aur model score pe (daily), missing/freshness alerts, block/step-up rate per slice (hourly), precision on mature cohorts (weekly, demo ke cohort tables), analyst review queue ka hit rate (fast proxy for concept drift). Retraining: scheduled daily with gate; emergency retrain + **rules** jab naya fraud pattern dikhe (rules minutes mein ship hote hain, model din mein). Adversarial: fraudsters threshold probe karte hain, isliye rate limits aur thresholds public nahi.

### Privacy, fairness aur explainability (~2 min, agar time ho)

Fraud, credit aur hiring jaise domains mein interviewer ye zaroor chhedta hai:

- **Explainability**: analyst aur blocked user dono ko "kyun" chahiye. Model ke saath **reason codes**: har decision ke top contributing features (tree models pe per-feature contribution methods, ya simple rules ke naam), plain words mein ("naya device + is payee ko pehli baar + amount usual se 8x"). Ye log bhi hote hain, audit ke liye.
- **Fairness**: protected attributes (religion, caste, gender) features mein nahi, par **proxies** (pin code, device price, name patterns) unhe chupke se la sakte hain. Isliye slice metrics sirf region/channel nahi, jahan legal aur possible ho wahan groups pe bhi: false positive rate kisi group pe bahut zyada toh woh product bug hai.
- **Privacy**: features ka purpose limited (fraud ke liye collect kiya data marketing mein nahi), retention limits, aur user ke data delete request pe online store, offline history aur served-feature logs teeno se hatana; training windows age out hote hain.
- **Human review**: bade decisions (account freeze, merchant payout hold) pe human-in-the-loop, aur unke decisions labels ki tarah wapas.

### Wrap-up: kya tootega

| Failure | Impact | Ilaaj |
|---|---|---|
| Stream job ruka, velocity features stale | Model fraud bursts miss karega | Freshness alerts, TTL, fallback rules |
| Feature skew after a serving change | Block rate badla, decisions galat | Served features log, row-wise skew checks, shadow before deploy |
| Naya fraud pattern (concept drift) | Loss badhta hai, labels hafton baad | Analyst feedback, proxies, rules fast path, retrain |
| Festive sale (data drift) | False positives badhe | PSI + prediction drift alert, seasonal features, threshold review |
| Model/feature store down | Payments ruk sakti hain | Timeout + rules-only fallback, never fail open for huge amounts |

### Doosra design: ads CTR prediction mein kya badalta hai

Same framework, par alag jagah pe zor. Interviewer aksar fraud ke baad yahi poochta hai "agar ye ads ke liye hota?":

| Step | Fraud | Ads CTR |
|---|---|---|
| Frame | Calibrated P(fraud) + policy layer (block/step-up) | Calibrated pCTR, kyunki auction mein `bid × pCTR` jaata hai: calibration hi revenue hai |
| Labels | Chargebacks, hafton ki delay | Clicks: minutes mein, par conversions (purchase) din baad; click attribution window |
| Imbalance | ~0.1% | CTR ~1% ya kam; negative downsampling + upar wala correction |
| Features | Velocity, device, relationship | User × ad × context crosses, bahut saare sparse ids (embedding tables), ad creative embeddings |
| Model | GBDT strong default | Bade scale pe deep models (Wide & Deep, DLRM-style, [ml-06](#/topic/ml-06)), log loss |
| Offline metric | Fraud amount at fixed friction, PR-AUC | **Log loss** aur calibration (predicted vs observed CTR per bucket), AUC secondary |
| Serving | Ek prediction per payment | Har request pe sau-hazaar candidate ads score: latency + cost bada mudda |
| Freshness | Daily retrain + rules fast path | Bahut fresh: naye ads roz, continual/online training common |
| Feedback loop | Blocked ka label nahi | Sirf dikhaye gaye ads ke clicks: position bias aur exploration ([ml-06](#/topic/ml-06)) |

### L4 vs L5: kya signal dikhna chahiye

| Area | L4 (SDE-2) | L5 (senior) |
|---|---|---|
| Framing | ML task aur ek metric | Business metric ↔ ML objective ↔ policy layer, "ML chahiye bhi?", galti ka cost |
| Labels | Label source | Definition, delay, maturity, feedback loop, label noise |
| Features | 10–15 sensible features | Groups with freshness tiers, point-in-time, skew prevention (log and train) |
| Eval | Time split + sahi metric | Slices, calibration, baseline compare, offline-online gap ke reasons |
| Production | Online serving + A/B | Shadow → canary → A/B, fallbacks, registry, drift + label-delay aware monitoring, retraining guards |

**Anti-patterns**: seedha "transformer laga denge" bina baseline ke; accuracy on imbalanced data; random split on time-series data; features sirf naam ("user features") bina examples aur freshness ke; monitoring = "dashboards banayenge"; retraining = "roz retrain" bina gate ke.

::: note
**Current as of Dec 2026** (docs/ai-facts.md W37, W38, W39, W41, U8): tools jo is space mein naam se aate hain. **Feast** (open-source feature store, Apache-2.0) PyPI 0.69.0 (Dec 2026), abhi bhi 0.x. **Tecton** ab Databricks ka hissa hai (Aug 2025; tecton.ai databricks.com pe redirect hota hai), toh use independent vendor mat bolo. Google ke docs ab "Feature Store on Gemini Enterprise Agent Platform" (pehle Vertex AI Feature Store) kehte hain: feature data BigQuery mein, online serving online stores se. **MLflow** 3.18.2 (Dec 2026) khud ko "open source AI engineering platform for agents, LLMs, and ML models" kehta hai (tracking, model registry, tracing). **Evidently** (open-source ML/LLM observability, drift metrics) PyPI 0.7.23 (Sep 2026); repo activity late 2026 mein dheemi. Interview mein concept bolo (feature store, registry, drift monitor), tool ek example ki tarah.
:::

## Interview traps: "kya hoga?"

Pehle khud socho, phir answer.

### Trap 1: "Fraud model ki accuracy 99.9% hai"

**Answer**: 0.1% fraud pe "sab legit" bolne wala model bhi 99.9% accurate hai. Accuracy imbalanced data pe bekaar hai. Fraud amount caught at a fixed friction rate, PR-AUC, precision/recall at the operating threshold, aur calibration dekho ([ml-02](#/topic/ml-02)).

### Trap 2: snapshot join "sahi hi toh hai"

"Training ke liye feature table ko merchant id pe join kiya, aaj ki values ke saath. Simple hai."

**Answer**: Aaj ki values mein example ke baad ki activity aur kai baar uska apna label hai. Demo mein offline AUC 0.924 vs asli 0.618. As-of join (`feature.event_time <= example.event_time`), ya served features log karke unse train.

### Trap 3: PSI alert pe auto-retrain

"Drift detect hua, pipeline khud retrain karke deploy kar degi."

**Answer**: Pehle cause dekho. Drift ka cause upstream bug ho sakta hai (feature null aane laga, unit badla): us data pe retrain = bug ko model mein bake karna. Retrain bhi same offline gate se, mature labels pe, champion vs challenger. Auto-retrain theek hai, bina gate auto-deploy nahi.

### Trap 4: "PSI low hai, model theek hai"

**Answer**: PSI sirf input distribution dekhta hai. Concept drift (`P(y | x)` badla: fraudsters ne naya tareeka nikala) inputs mein nahi dikhta. Aur moderate shift bhi miss ho sakta hai: demo mein har price 20% upar gaya aur PSI 0.048 ("stable"). Outcome metrics (mature labels pe), prediction drift aur fast proxies saath mein chahiye.

### Trap 5: "Pichhle hafte fraud 10x kam ho gaya"

**Answer**: Pehle label delay check karo. Demo mein asli rate har hafte 1% tha, par last 7 din ka observed 0.103%, kyunki sirf 10.4% chargebacks aaye the. Cohort-wise maturity curve ke saath compare karo, ya sirf mature windows.

### Trap 6: serving team features dobara likhegi

"Data science ne features Python notebook mein banaye; backend team Java mein production ke liye likh degi."

**Answer**: Ye training-serving skew ka nuskha hai: missing values, time zones, windows mein chhote farak. Demo mein teen chhote farak ne 2,000 mein se 385 decisions badal diye, aur `isNight` ka skew mean mein sirf 0.03 dikha (row-wise 41.8%). Ek transform code / feature store, served features log, row-wise skew checks.

### Trap 7: blocked transactions pe hi agla model

**Answer**: Blocked transactions ka label kabhi nahi aata (feedback loop), toh model ko apne false positives dikhte hi nahi, aur training data model ki pichhli policy se biased hai. Blocked ka random sample review se label karo, step-up outcomes use karo, aur chhota controlled holdout socho (cost ke saath).

### Trap 8: random split on fraud

**Answer**: Fraud patterns time ke saath badalte hain aur ek hi fraud ring ke transactions dino tak chalte hain. Random split same ring ko train aur test dono mein daal deta hai: metric jhootha achha. Time-based split, mature labels ke saath.

### Trap 9: downsampled model ka score seedha probability

"Training mein 5% legit rakhe the. Model 0.5 bolta hai toh 50% fraud chance, block kar do."

**Answer**: Downsampled model ne fraud ko asli se kai guna zyada aam dekha, toh uske raw scores fule hue hain. Demo mein `q = 0.50` asal mein `p = 0.0476` tha, aur overall raw average 0.0412 vs asli 0.0048. `p = q / (q + (1 − q) / w)` se correct karo, phir calibration check. Ranking pe asar nahi, par `p × amount` wale decisions pe bahut.

## Quick recap

- ML design = data ka design. Framework: clarify → frame (ML objective vs business metric, "ML chahiye?") → data/labels → features → model → offline eval → serving → online eval → monitor/iterate. HLD se farak: dil data mein, model tumhara, duniya badalti hai.
- Labels: source, definition (versioned), **delay**. Demo: asli 1%, last 7 din observed 0.103% (10.4% complete). Maturity windows, cohort metrics, immature ≠ negative.
- Features groups mein freshness ke saath. Feature store: offline history (point-in-time joins) + online latest (serving), ek definition.
- **Point-in-time**: snapshot join offline AUC 0.924 vs asli 0.618. As-of joins, served-feature logging.
- **Skew**: do code paths, missing defaults, time zones, units, stale features. Demo: 385/2,000 decisions alag; mean pe skew chhupa, row-wise diff ne pakda. Log and train, ek transform code, skew monitoring.
- Model ladder: rules → logistic → GBDT (tabular default) → deep. Time split, decision-linked metric, slices, baseline compare. Registry: data snapshot, features, code, seed, metrics, stage.
- Imbalance: negatives downsample (keep rate w), phir `p = q / (q + (1 − q) / w)`: demo raw avg 0.0412 → corrected 0.0047 vs asli 0.0048; AUC same.
- Serving: batch vs online vs streaming; latency budget; fallback rules; same missing defaults as training.
- Rollout: offline gate → shadow (no action) → canary (auto-rollback) → A/B (ml-07). LLM release flow aie-19.
- Monitoring: system → data (PSI) → predictions → outcomes (after label delay). Data drift vs concept drift vs prediction drift vs prior shift.
- PSI = Σ (a − e) ln(a / e) on training deciles = KL(a‖e) + KL(e‖a); < 0.1 / 0.1–0.25 / > 0.25 rule of thumb. Demo: 0.0014, 0.0476 (20% price shift "stable"!), 0.3099.
- Retraining: scheduled / triggered / continual, hamesha gate ke saath, mature labels pe. Feedback loops: blocked ka label nahi; review samples, step-up, holdouts.

::: card
@q ML system design round ka framework kya hai?
@a Clarify (business goal, constraints) → frame as ML problem (input/output, ML objective vs business metric, kya ML chahiye) → data aur labels (source, delay) → features (groups, freshness, point-in-time) → model (baseline → GBDT → deep) → offline eval (time split, slices) → serving (batch/online, latency, fallback) → online eval (shadow, canary, A/B) → monitoring aur iteration (drift, label delay, retraining, feedback loops).
:::

::: card
@q ML design round HLD round se kaise alag hai?
@a HLD ka dil components aur scale hai; ML design ka dil data: labels kahan se aur kab, features training aur serving mein same kaise, offline metric business se kaise juda, aur duniya badalne pe kya. Model tumhara khud train kiya hua hai, aur bade risks leakage, skew, silent drift aur feedback loops hain, outage nahi. Normal backend phir bhi chahiye, par focus model ke aas-paas ke data flow pe.
:::

::: card
@q Business goal ko ML objective mein badalte waqt kya galti hoti hai?
@a Proxy ko hi goal maan lena: fraud mein accuracy, feed mein sirf clicks, ads mein clicks bina calibration. Behtar: fraud mein calibrated P(fraud) + policy layer jo expected loss (p × amount) aur friction cost se decide kare; feed mein multi-objective with guardrails; ads mein calibrated pCTR. Aur pehle poochho ki rules se kaam chalega kya (Zinkevich Rule #1).
:::

::: card
@q Delayed labels kya problem karte hain aur kaise handle karoge?
@a Label prediction ke hafton baad aata hai (chargeback, default, churn). Recent data ke labels adhoore hote hain, toh unhe negative maan ke train karna galat; dashboards pe "fraud gira" ya "precision giri" jhootha dikhta hai (demo: asli 1%, last 7 din observed 0.103%). Ilaaj: maturity window, cohort-wise metrics with completeness curve, immature ko unlabelled maanna, aur fast proxy signals (disputes, analyst review).
:::

::: card
@q Feature store kya hai aur kyun chahiye?
@a Ek jagah feature definitions, jinse do store bharte hain: offline store har feature ki history (entity, value, event_time) rakhta hai training ke point-in-time joins ke liye, aur online store latest value rakhta hai serving lookups ke liye (milliseconds). Same transform code dono ko bharta hai, toh training-serving skew kam aur features teams ke beech reuse.
:::

::: card
@q Point-in-time correct join kya hai?
@a Training example ke timestamp tak ki hi feature value join karna (as-of join: feature.event_time <= example.event_time). Aaj ki snapshot value join karoge toh usme example ke baad ki activity aur kai baar uska apna label hota hai: leakage. Demo mein snapshot join ka offline AUC 0.924 tha aur asli (as-of) 0.618.
:::

::: card
@q Training-serving skew kya hai, aur common causes?
@a Model ne training mein jo feature dekha, serving pe woh alag tarike se compute hua. Causes: do code paths (Python batch vs Java service), missing value defaults alag, time zone ya window definitions alag, units/scaling, stale online features, library versions. Demo mein teen chhote farak se 2,000 mein se 385 decisions badle.
:::

::: card
@q Training-serving skew kaise detect aur rokoge?
@a Sabse strong: serve time pe features log karo aur unhi se train karo (log and train). Phir ek transform code / feature store dono jagah. Detection: logged requests pe offline pipeline dobara chalao aur row-wise mismatch rate per feature dekho; sirf means compare karna kaafi nahi (demo mein isNight ka mean 0.267 vs 0.237, par 41.8% rows alag).
:::

::: card
@q Batch, online aur streaming inference mein kab kya?
@a Batch: raat ko sab entities pe predict, request pe lookup; jab prediction request ke context pe depend nahi karta (churn scores, similar items). Online: request ke andar features fetch + model, milliseconds; jab context zaroori (fraud at payment, search ranking). Streaming: events pe model, seconds ki freshness, request ke bahar (account takeover alerts). Online mein latency budget aur fallback zaroori.
:::

::: card
@q Model registry mein kya hona chahiye?
@a Model artifact aur version, training data snapshot ya query + time range, feature list aur feature definition versions, code commit, library versions, seed, hyperparameters, offline metrics (overall, slices, calibration), stage (staging/shadow/canary/production/archived) aur approver. Taaki koi bhi model reproduce, compare, audit aur rollback ho sake.
:::

::: card
@q Shadow, canary aur A/B mein farak?
@a Shadow: naya model asli traffic pe score karta hai par decision purana model leta hai; latency, crashes, feature issues aur score distribution pakadta hai, user pe asar zero. Canary: chhote traffic pe naya model decide karta hai, guardrails breach pe auto-rollback. A/B: pehle se tay sample size aur primary metric ke saath statistically decide karna ki naya behtar hai.
:::

::: card
@q Data drift aur concept drift mein kya farak hai?
@a Data drift = P(x) badla: inputs ka distribution (sale mein amounts badhe, naya city). Concept drift = P(y | x) badla: same input ka sahi jawab badla (fraudsters ne naya pattern seekha). Data drift inputs dekh ke dikhta hai (PSI), concept drift sirf labels ya proxies se, aur usi ka matlab model sach mein purana ho gaya. Prediction drift = model ke outputs ka distribution.
:::

::: card
@q PSI kaise compute karte ho?
@a Reference (training) data ke deciles se 10 bins. Har bin mein expected share e (training) aur actual share a (current). PSI = Σ (a − e) × ln(a / e), khaali bin ke liye chhota floor. Ye KL(a‖e) + KL(e‖a) hai, yaani symmetric KL. Rule of thumb: < 0.1 stable, 0.1–0.25 dekho, > 0.25 investigate.
:::

::: card
@q PSI ki limits kya hain?
@a Bins pe depend karta hai, chhote samples pe noisy, ek-dimensional (features ka aapas ka rishta badla toh nahi dikhta), moderate shifts miss kar sakta hai (demo mein 20% price shift pe PSI 0.048, "stable"), aur concept drift bilkul nahi pakadta kyunki labels nahi dekhta. Isliye prediction drift, outcome metrics on mature labels aur slices saath mein.
:::

::: card
@q Retraining policy kaise chunoge?
@a Scheduled (roz/hafte): simple, predictable. Triggered (drift ya performance alert pe): zarurat pe, par alert ka cause bug ho sakta hai. Continual/online: tez adapt (ads, recsys), par stability aur debugging mushkil. Har case mein naya model same offline gate se, mature labels pe, champion vs challenger; bina gate auto-deploy nahi.
:::

::: card
@q ML systems mein feedback loop ka example aur ilaaj?
@a Fraud: blocked transactions ka chargeback label kabhi nahi aata, toh model apne false positives nahi dekhta aur agla training data uski purani policy se biased hai. Recsys: jo dikhaya wahi click hua. Credit: rejected applicants ka repayment nahi dikhta. Ilaaj: blocked ka random sample human review, hard block ki jagah step-up taaki outcome dikhe, exploration with propensities, aur chhote controlled holdouts.
:::

::: card
@q Fraud detection ke liye offline metric kya rakhoge?
@a Accuracy nahi (0.1% fraud pe "sab legit" 99.9% accurate). Decision se juda metric: fraud amount caught at a fixed friction/block rate ya review capacity, PR-AUC, aur calibration (kyunki decision p × amount pe hai). Time split, mature labels, slices (new users, high amount, channel), current production model ke against.
:::

::: card
@q Online fraud scoring ka latency budget aur fallback kya hoga?
@a Payment flow ka ~100 ms budget: online store multi-get ~10 ms, velocity counters ~5 ms, GBDT ~5 ms CPU, policy ~2 ms, overhead ~10 ms, total ~30–40 ms. Fallback: model ya feature store timeout pe rules-only decision, bade amounts pe conservative; payment kabhi hang nahi. Missing feature pe wahi default jo training mein tha.
:::

::: card
@q "Hidden technical debt in ML systems" ka main point kya hai?
@a Sculley et al. (Google, NIPS 2015): real-world ML systems mein "massive ongoing maintenance costs" aam hain, aur model code poore system ka chhota hissa hai. Data dependencies, glue code, pipelines, configuration, feedback loops aur monitoring mein zyada complexity aur risk hai. Isliye ML design interview mein data, features, skew aur monitoring pe time do, sirf model pe nahi.
:::

::: card
@q Negatives downsample karke train kiya. Probabilities kaise theek karoge?
@a Downsampled model positives ko asli se zyada aam dekhta hai, toh raw q fula hua hota hai (demo: average 0.0412 vs asli 0.0048). Bayes correction p = q / (q + (1 − q) / w), w = negatives ka keep rate. Ye monotonic hai, toh AUC same, sirf scale theek. Uske baad recent mature data pe Platt/isotonic calibration aur reliability monitoring.
:::

::: quiz
@q Training ke liye merchant fraud rate feature ko aaj ki feature table se sirf merchant id pe join kiya. Offline AUC 0.92 aaya, production mein 0.62. Sabse likely cause?
@options
- Production mein model ka version alag hai
- GBDT ki jagah neural net lena chahiye tha
- Snapshot join ne example ke baad ki activity (aur uska apna label) feature mein daal di: point-in-time leakage
- Production traffic zyada hai
@answer 3
@explain Aaj ki value mein example ke baad ki saari activity hai, aur kam transactions wale merchants pe uska apna fraud label bhi; serving pe ye value kabhi milegi hi nahi. Demo mein yahi pattern: snapshot 0.924, as-of 0.618. Fix: as-of joins ya served features se training. Model type ya traffic iska jawab nahi.
:::

::: quiz
@q Ek feature ka mean training aur serving mein lagbhag same hai (0.267 vs 0.237). Kya ye kaafi saboot hai ki skew nahi hai?
@options
- Nahi: same requests pe dono code paths se feature nikaal ke row-wise compare karna chahiye; alag rows same mean de sakti hain
- Haan, mean same hai toh distribution same hai
- Haan, agar PSI bhi 0.1 se kam ho
- Nahi, sirf variance compare karna chahiye
@answer 1
@explain Demo mein isNight training mein IST raat aur serving mein UTC raat tha: dono "24 mein 6 ghante", toh means paas, par 41.8% rows pe value alag thi. Aggregate statistics (mean, PSI, variance) per-row mismatch chhupa sakte hain; logged requests pe row-wise diff pakadta hai.
:::

::: quiz
@q Fraud chargebacks hafton mein aate hain. Dashboard dikhata hai ki last 7 din ka fraud rate pichhle mahine se 10x kam hai. Sabse pehle kya socho?
@options
- Fraud team ne kamaal kar diya, celebrate
- Model ko retrain karo kyunki distribution badla
- Last 7 din ke labels abhi incomplete hain; maturity-adjusted ya mature cohorts se compare karo
- Fraud model band kar do, ab zaroorat nahi
@answer 3
@explain Label delay: demo mein asli rate har hafte 1% tha par last 7 din ka observed sirf 0.103% (10.4% labels aaye the). Cohort-wise completeness curve ke saath compare karo; immature data pe retrain bhi recent fraud ko legit label ke saath seekhega.
:::

::: quiz
@q Training data ke deciles pe bins banaye. Ek bin mein expected share 0.10 aur actual 0.28 hai. PSI mein is bin ka contribution lagbhag kitna hai?
@options
- 0.018
- 0.18 × ln(0.28 / 0.10) ≈ 0.19
- 0.28
- 0.18
@answer 2
@explain PSI term = (a − e) × ln(a / e) = (0.28 − 0.10) × ln(2.8) = 0.18 × 1.03 ≈ 0.185; demo mein 0.282 ke saath 0.189. Sirf (a − e) lena ln wala factor bhool jaata hai, aur 0.28 actual share hai, contribution nahi.
:::

::: quiz
@q Inputs ka PSI saare features pe 0.1 se kam hai, par mature labels pe model ki precision gir rahi hai. Sabse likely kya hua?
@options
- PSI galat compute hua
- Concept drift: P(y | x) badla, jo input distribution mein nahi dikhta
- Data drift
- Label delay se precision upar dikhni chahiye thi
@answer 2
@explain Inputs same dikh rahe hain par same input ka sahi jawab badal gaya (fraudsters ne naya tareeka nikala): concept drift. PSI sirf P(x) dekhta hai. Isliye outcome metrics (mature labels), fast proxies aur analyst feedback alag se monitor karte hain.
:::

::: quiz
@q Drift alert aaya: ek important feature achanak 40% rows pe null aa raha hai. Pipeline auto-retrain aur auto-deploy ke liye set hai. Sabse sahi reaction?
@options
- Auto-retrain chalne do, model naye data ke hisaab se adapt karega
- Threshold badha do taaki alert band ho
- Model ko turant delete kar do
- Pehle upstream cause dekho (pipeline bug?), retrain ko gate pe roko; bug pe retrain karna bug ko model mein bake karega
@answer 4
@explain Achanak nulls aksar upstream bug hota hai (schema change, job failure), asli duniya ka badlav nahi. Us data pe retrain = model ko bug ke hisaab se seekhna. Fix: upstream theek karo, missing-rate alerts, aur retraining hamesha offline gate + champion/challenger ke saath.
:::

::: quiz
@q Naya fraud model deploy se pehle "shadow mode" mein chala. Shadow kya pakad sakta hai jo canary/A/B se pehle pata hona chahiye?
@options
- Latency, crashes, feature missing rates, aur score distribution (naya model kitna block karega), bina user pe asar ke
- Naye model ka asli business impact (fraud loss mein kami)
- Users ka naye decisions pe reaction
- Statistical significance of improvement
@answer 1
@explain Shadow mein naya model score karta hai par act nahi karta, isliye user-facing asar (aur uska business impact ya significance) wahan dikh hi nahi sakta. Woh operational problems aur decision distribution pakadta hai; impact canary aur A/B ([ml-07](#/topic/ml-07)) batate hain.
:::

::: quiz
@q Fraud model sirf un transactions pe retrain hota hai jinke labels aaye, aur blocked transactions kabhi complete nahi hote. Iska long-term asar?
@options
- Koi asar nahi, blocked transactions fraud hi the
- Model har retrain ke saath behtar hota jaayega
- Feedback loop: model apne false positives kabhi nahi dekhta aur training data uski purani policy se biased hota jaata hai
- Sirf training slow hogi
@answer 3
@explain Blocked transactions mein legit users bhi the, par unka label kabhi nahi aata, toh model ko pata hi nahi chalta ki woh kahan galat tha. Ilaaj: blocked ka random sample review se label, step-up taaki outcome dikhe, aur chhota controlled holdout, cost ke saath trade-off.
:::

::: quiz
@q Har transaction ka amount 20% badh gaya (prices badhe). Amount feature ka PSI 0.048 aaya. Sahi interpretation?
@options
- PSI 0.1 se kam hai, toh model pe koi asar nahi ho sakta
- PSI galat hai, 20% shift pe hamesha 0.25 se zyada aata hai
- Amount feature hata do
- Rule of thumb se "stable", par har value 20% badi hai; amount-sensitive thresholds pe asar ho sakta hai, isliye prediction drift aur block rate bhi dekho
@answer 4
@explain Demo mein yahi hua: PSI 0.0476 jabki shift systematic thi. PSI ke thresholds rule of thumb hain, guarantee nahi; aur model ka decision boundary amount pe ho toh chhota shift bhi block rate badal sakta hai. Feature-specific thresholds aur prediction drift saath mein.
:::

::: quiz
@q Fraud model ke offline evaluation ke liye kaunsa setup sabse sahi hai?
@options
- Random 80/20 split, accuracy metric
- Time-based split with mature labels, fraud amount caught at a fixed friction rate aur PR-AUC, slices aur production model ke against comparison
- Training data pe hi AUC, kyunki fraud rare hai
- Sirf last 7 din ke data pe test, kyunki woh sabse fresh hai
@answer 2
@explain Random split same fraud ring ko train aur test dono mein daal deta hai, accuracy imbalance pe bekaar hai, training data pe eval overfitting chhupata hai, aur last 7 din ke labels immature hain. Time split + mature labels + decision-linked metric + slices sahi setup hai.
:::
