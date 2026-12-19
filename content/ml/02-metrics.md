# Metrics: confusion matrix, ROC-AUC, calibration, ranking

[ml-01](#/topic/ml-01) mein baar-baar ek line aayi: "validation pe naapo". Ye chapter batata hai **kya** naapo. Metric galat chuna toh model galat chuna jaayega, threshold galat lagega, aur dashboard pe sab green dikhega jabki business ka nuksaan ho raha hai. Interview mein metrics do tarah se aate hain: breadth sawaal ("precision aur recall mein farak?", "ROC-AUC ka matlab kya hai?", "imbalanced data pe kaunsa metric?") aur ML coding ("AUC from scratch likho"). Is chapter mein: **confusion matrix**, accuracy kyun jhooth bolti hai, **precision, recall, F1, F-beta**, business cost se **threshold** chunna, **ROC curve aur AUC** (do tareeke se, from scratch, ties samet), **PR curve aur average precision**, **log loss**, **calibration** (reliability table, ECE, aur kyun achhe AUC wala model bhi galat probabilities de sakta hai), regression metrics (**MAE, MSE, RMSE, R², MAPE** aur unke jaal), ranking metrics ka recap (**precision@k, recall@k, MAP, MRR, nDCG**), multi-class mein **macro vs micro**, aur aakhir mein offline metric vs business metric. Saare demos plain JDK `java run` hain, chhote datasets pe.

## Confusion matrix: chaar dibbe

Binary classifier (fraud / not fraud, spam / not spam) aksar ek **score** deta hai (0 se 1), aur ek **threshold** se decision banta hai: score ≥ threshold toh "positive" (flag). Har example chaar dibbon mein se ek mein girta hai:

| | Predicted positive | Predicted negative |
|---|---|---|
| **Actually positive** | **TP** (true positive): fraud pakda | **FN** (false negative): fraud chhoot gaya |
| **Actually negative** | **FP** (false positive): genuine ko fraud bola | **TN** (true negative): genuine ko genuine bola |

"Positive" ka matlab "achha" nahi, matlab "woh class jise hum dhoondh rahe hain" (fraud, disease, spam). Saare metrics in chaar numbers ke ratios hain. Ek fraud model ke 20 scored transactions (6 fraud, 14 genuine) lete hain; yahi data agle teen sections mein chalega:

```java run
import java.util.*;

public class Main {
    // 20 transactions scored by a fraud model. label 1 = fraud (6 of them), 0 = genuine (14).
    static final double[] SCORE = {0.95, 0.90, 0.85, 0.80, 0.70, 0.70, 0.60, 0.55, 0.50, 0.45,
                                   0.40, 0.35, 0.30, 0.30, 0.25, 0.20, 0.15, 0.10, 0.08, 0.05};
    static final int[] LABEL    = {1,    0,    1,    1,    1,    0,    0,    1,    0,    0,
                                   0,    0,    1,    0,    0,    0,    0,    0,    0,    0};

    static String f(double x) { return String.format(Locale.ROOT, "%.4f", x); }

    public static void main(String[] args) {
        double threshold = 0.5;
        int tp = 0, fp = 0, fn = 0, tn = 0;
        for (int i = 0; i < SCORE.length; i++) {
            boolean predicted = SCORE[i] >= threshold;            // flag as fraud
            if (predicted && LABEL[i] == 1) tp++;
            else if (predicted) fp++;
            else if (LABEL[i] == 1) fn++;
            else tn++;
        }
        System.out.println("threshold 0.5        predicted fraud  predicted genuine");
        System.out.printf("actual fraud   (6)   TP = %-12d  FN = %d%n", tp, fn);
        System.out.printf("actual genuine (14)  FP = %-12d  TN = %d%n", fp, tn);
        System.out.println();

        double accuracy = (double) (tp + tn) / SCORE.length;
        double precision = (double) tp / (tp + fp);
        double recall = (double) tp / (tp + fn);                  // also: sensitivity, true positive rate
        double specificity = (double) tn / (tn + fp);             // true negative rate
        double fpr = (double) fp / (fp + tn);                     // false positive rate = 1 - specificity
        double f1 = 2 * precision * recall / (precision + recall);
        System.out.println("accuracy    (TP+TN)/all   = " + f(accuracy));
        System.out.println("precision   TP/(TP+FP)    = " + f(precision));
        System.out.println("recall      TP/(TP+FN)    = " + f(recall));
        System.out.println("specificity TN/(TN+FP)    = " + f(specificity));
        System.out.println("FPR         FP/(FP+TN)    = " + f(fpr));
        System.out.println("F1          harmonic mean = " + f(f1));
        for (double beta : new double[] {0.5, 2}) {
            double b2 = beta * beta;
            double fb = (1 + b2) * precision * recall / (b2 * precision + recall);
            System.out.printf(Locale.ROOT, "F%-4s       beta = %-4s   = %s%n", beta == 2 ? "2" : "0.5", beta == 2 ? "2" : "0.5", f(fb));
        }
        System.out.println();
        System.out.println("baseline 'never fraud': accuracy " + f(14 / 20.0) + ", recall 0.0000, precision undefined (0/0)");
    }
}
```

```output
threshold 0.5        predicted fraud  predicted genuine
actual fraud   (6)   TP = 5             FN = 1
actual genuine (14)  FP = 4             TN = 10

accuracy    (TP+TN)/all   = 0.7500
precision   TP/(TP+FP)    = 0.5556
recall      TP/(TP+FN)    = 0.8333
specificity TN/(TN+FP)    = 0.7143
FPR         FP/(FP+TN)    = 0.2857
F1          harmonic mean = 0.6667
F0.5        beta = 0.5    = 0.5952
F2          beta = 2      = 0.7576

baseline 'never fraud': accuracy 0.7000, recall 0.0000, precision undefined (0/0)
```

Formulas aur unka matlab:

| Metric | Formula | Sawaal jiska jawab deta hai | Is data pe |
|---|---|---|---|
| **Accuracy** | (TP + TN) / sab | Kitne decisions sahi? | 0.7500 |
| **Precision** | TP / (TP + FP) | Jinhe flag kiya, unmein kitne sach mein fraud? | 5/9 = 0.5556 |
| **Recall** (sensitivity, TPR) | TP / (TP + FN) | Saare frauds mein se kitne pakde? | 5/6 = 0.8333 |
| **Specificity** (TNR) | TN / (TN + FP) | Saare genuine mein se kitne sahi chhode? | 10/14 = 0.7143 |
| **FPR** | FP / (FP + TN) = 1 − specificity | Genuine mein se kitno ko pareshaan kiya? | 4/14 = 0.2857 |
| **F1** | 2PR / (P + R) | Precision aur recall ka balance | 0.6667 |

Yaad rakhne ka tareeka: **precision ka denominator "predicted positive" hai** (model ne kya bola), **recall ka denominator "actual positive" hai** (sach kya tha). Precision = "jab model fraud bolta hai, kitna bharosa karein?", recall = "kitne fraud bach nikle?"

### Accuracy kyun jhooth bolti hai

Is data pe "kabhi fraud mat bolo" wala baseline **70% accurate** hai (14/20) aur recall zero. Asli duniya mein fraud 0.1–1% hota hai, toh yahi baseline 99%+ accurate hoga. Accuracy dono galtiyon (FP aur FN) ko barabar ginti hai aur majority class se bhar jaati hai. Jab classes imbalanced hon, ya do galtiyon ki keemat alag ho (lagbhag hamesha), accuracy akeli kuch nahi batati. [ml-01](#/topic/ml-01) ke baseline section mein 97% wala "always no" yahi tha.

### F1 aur F-beta

**F1** precision aur recall ka **harmonic mean** hai, simple average nahi. Harmonic mean chhote number ki taraf jhukta hai: P = 1.0 aur R = 0.01 ka simple average 0.505 hoga (achha dikhta hai), F1 = 0.0198 (sach). Toh F1 tabhi high hota hai jab **dono** high hon.

Par F1 maanta hai ki precision aur recall barabar important hain. Aksar aisa nahi hota. **F-beta**: `Fβ = (1 + β²)·P·R / (β²·P + R)`. β > 1 recall ko zyada weight deta hai (F2: cancer screening, fraud, jahan miss mehenga hai), β < 1 precision ko (F0.5: spam filter, jahan genuine mail ko spam bolna mehenga hai). Upar data pe recall (0.83) precision (0.56) se zyada hai, toh F2 = 0.7576 > F1 = 0.6667 > F0.5 = 0.5952.

| Kab kya prioritise | Kyun | Example |
|---|---|---|
| **Recall** | Miss bahut mehenga, false alarm sasta | Fraud screening ka pehla stage, disease screening, security alerts |
| **Precision** | False alarm mehenga, miss chal jaata hai | Spam filter (genuine mail kho jaana), auto-ban, auto-refund |
| **Dono, cost se** | Asli duniya | Har FP aur FN ka rupee/time cost lagao (agla section) |

::: interview
"Precision aur recall mein farak, aur kab kaunsa?" Strong answer: "Precision = jinko positive bola unmein kitne sach mein positive, TP / (TP + FP); recall = saare asli positives mein se kitne pakde, TP / (TP + FN). Threshold neeche karne se recall badhta hai aur precision aksar girta hai. Kaunsa important hai ye galtiyon ki keemat pe depend karta hai: fraud ya cancer screening mein miss mehenga hai toh recall, spam filter ya auto-ban mein false positive mehenga hai toh precision. Practically main dono ko ek cost function mein daal ke threshold chunta hoon, aur F-beta tab use karta hoon jab ek single number chahiye."
:::

## Threshold chunna: business cost se

Model score deta hai; **threshold product decision hai**, model ka hissa nahi. 0.5 koi jaadui number nahi hai. Har threshold ek alag confusion matrix deta hai. Maan lo ek chhoota hua fraud ₹2,000 ka nuksaan hai (customer ko refund) aur ek false alarm ₹150 ka (manual review call). Har possible threshold pe cost nikaalo aur sabse sasta chuno:

```java run
import java.util.*;

public class Main {
    static final double[] SCORE = {0.95, 0.90, 0.85, 0.80, 0.70, 0.70, 0.60, 0.55, 0.50, 0.45,
                                   0.40, 0.35, 0.30, 0.30, 0.25, 0.20, 0.15, 0.10, 0.08, 0.05};
    static final int[] LABEL    = {1,    0,    1,    1,    1,    0,    0,    1,    0,    0,
                                   0,    0,    1,    0,    0,    0,    0,    0,    0,    0};
    static final int COST_FN = 2000;   // a missed fraud: we refund the customer (rupees)
    static final int COST_FP = 150;    // a false alarm: a manual review call (rupees)

    public static void main(String[] args) {
        // Every distinct score is a candidate threshold ("flag if score >= t"); also one above the max
        TreeSet<Double> cuts = new TreeSet<>(Comparator.reverseOrder());
        for (double s : SCORE) cuts.add(s);
        List<Double> thresholds = new ArrayList<>();
        thresholds.add(1.0);
        thresholds.addAll(cuts);

        System.out.println("thresh  TP FP FN TN  precision  recall    F1    cost (Rs)");
        double bestCost = Double.MAX_VALUE, bestCostT = 0, bestF1 = -1, bestF1T = 0;
        for (double t : thresholds) {
            int tp = 0, fp = 0, fn = 0, tn = 0;
            for (int i = 0; i < SCORE.length; i++) {
                boolean flag = SCORE[i] >= t;
                if (flag && LABEL[i] == 1) tp++; else if (flag) fp++; else if (LABEL[i] == 1) fn++; else tn++;
            }
            double p = tp + fp == 0 ? Double.NaN : (double) tp / (tp + fp);
            double r = (double) tp / (tp + fn);
            double f1 = tp == 0 ? 0 : 2 * p * r / (p + r);
            int cost = fn * COST_FN + fp * COST_FP;
            System.out.printf(Locale.ROOT, "%6.2f  %2d %2d %2d %2d  %9s  %6.4f  %6.4f  %7d%n", t, tp, fp, fn, tn,
                    Double.isNaN(p) ? "-" : String.format(Locale.ROOT, "%.4f", p), r, f1, cost);
            if (cost < bestCost) { bestCost = cost; bestCostT = t; }
            if (f1 > bestF1) { bestF1 = f1; bestF1T = t; }
        }
        System.out.printf(Locale.ROOT, "best F1 %.4f at threshold %.2f; lowest cost Rs %.0f at threshold %.2f%n",
                bestF1, bestF1T, bestCost, bestCostT);
        System.out.printf(Locale.ROOT, "if scores were calibrated probabilities: flag when p >= C_FP / (C_FP + C_FN) = %.4f%n",
                (double) COST_FP / (COST_FP + COST_FN));
    }
}
```

```output
thresh  TP FP FN TN  precision  recall    F1    cost (Rs)
  1.00   0  0  6 14          -  0.0000  0.0000    12000
  0.95   1  0  5 14     1.0000  0.1667  0.2857    10000
  0.90   1  1  5 13     0.5000  0.1667  0.2500    10150
  0.85   2  1  4 13     0.6667  0.3333  0.4444     8150
  0.80   3  1  3 13     0.7500  0.5000  0.6000     6150
  0.70   4  2  2 12     0.6667  0.6667  0.6667     4300
  0.60   4  3  2 11     0.5714  0.6667  0.6154     4450
  0.55   5  3  1 11     0.6250  0.8333  0.7143     2450
  0.50   5  4  1 10     0.5556  0.8333  0.6667     2600
  0.45   5  5  1  9     0.5000  0.8333  0.6250     2750
  0.40   5  6  1  8     0.4545  0.8333  0.5882     2900
  0.35   5  7  1  7     0.4167  0.8333  0.5556     3050
  0.30   6  8  0  6     0.4286  1.0000  0.6000     1200
  0.25   6  9  0  5     0.4000  1.0000  0.5714     1350
  0.20   6 10  0  4     0.3750  1.0000  0.5455     1500
  0.15   6 11  0  3     0.3529  1.0000  0.5217     1650
  0.10   6 12  0  2     0.3333  1.0000  0.5000     1800
  0.08   6 13  0  1     0.3158  1.0000  0.4800     1950
  0.05   6 14  0  0     0.3000  1.0000  0.4615     2100
best F1 0.7143 at threshold 0.55; lowest cost Rs 1200 at threshold 0.30
if scores were calibrated probabilities: flag when p >= C_FP / (C_FP + C_FN) = 0.0698
```

- Threshold 1.00 (kuch flag mat karo): cost ₹12,000 (6 frauds × 2,000). Threshold 0.05 (sab flag karo): ₹2,100 (14 reviews × 150).
- **Best F1** threshold 0.55 pe hai (F1 0.7143), cost ₹2,450. **Sabse kam cost** threshold 0.30 pe hai: ₹1,200, saare 6 fraud pakde, 8 false alarms. F1 wahan sirf 0.6000 hai. Matlab: **F1 maximise karna aur business cost minimise karna alag thresholds dete hain**. F1 ko nahi pata ki ek miss 13 false alarms jitna mehenga hai.
- Neeche wali line theory hai: agar score sach mein **calibrated probability** ho (agle sections), toh expected cost tab minimum hai jab `p ≥ C_FP / (C_FP + C_FN)` = 150 / 2150 = 0.0698 pe flag karo. Yaani "7% chance bhi fraud ka ho toh review karwa lo, kyunki review sasta hai." Is demo ke scores calibrated nahi hain, isliye data pe sweep ne 0.30 diya; calibrated scores aur kaafi data pe formula aur sweep lagbhag ek jagah aate.

Practical rules:

- Threshold **validation set** pe chuno, test pe confirm karo (test pe chuna toh [ml-01](#/topic/ml-01) wala leakage).
- Aksar constraint ke saath chunte hain: "precision kam se kam 90% rakho, usmein max recall" (auto-action ke liye), ya "review team din ke 500 cases hi dekh sakti hai" (capacity ke hisaab se top-500 scores).
- Prevalence badli (festive season mein fraud 3x) toh wahi threshold alag precision dega. Threshold ko monitor karo ([ml-08](#/topic/ml-08)).

## ROC curve aur AUC

Har threshold ek point deta hai: **(FPR, TPR)**. Threshold ko upar se neeche le jaate hue saare points jodo toh **ROC curve** banta hai: (0, 0) se shuru (kuch flag nahi) aur (1, 1) pe khatam (sab flag). Achha model curve ko upar-baayein kone ki taraf kheenchta hai: kam FPR pe zyada TPR. Random model diagonal pe chalta hai. Curve ke neeche ka area **AUC** (ROC-AUC) hai: 1.0 perfect, 0.5 random, 0.5 se kam matlab model ulta hai (scores flip karo).

AUC ka sabse useful matlab, jo interview mein bolna hai: **AUC = probability ki ek random positive ka score ek random negative ke score se zyada hai** (tie ho toh aadha). Ye "area" aur "pair jeetna" ek hi number hai. Dono tareeke se from scratch, same 20 transactions pe:

```java run
import java.util.*;

public class Main {
    static final double[] SCORE = {0.95, 0.90, 0.85, 0.80, 0.70, 0.70, 0.60, 0.55, 0.50, 0.45,
                                   0.40, 0.35, 0.30, 0.30, 0.25, 0.20, 0.15, 0.10, 0.08, 0.05};
    static final int[] LABEL    = {1,    0,    1,    1,    1,    0,    0,    1,    0,    0,
                                   0,    0,    1,    0,    0,    0,    0,    0,    0,    0};

    // Way 1: walk the thresholds from high to low; tied scores move together (a diagonal step).
    static double aucTrapezoid(double[] s, int[] y, boolean print) {
        int pos = 0, neg = 0;
        for (int l : y) { if (l == 1) pos++; else neg++; }
        Integer[] order = new Integer[s.length];
        for (int i = 0; i < s.length; i++) order[i] = i;
        Arrays.sort(order, (a, b) -> Double.compare(s[b], s[a]));
        double auc = 0, prevTpr = 0, prevFpr = 0;
        int tp = 0, fp = 0;
        if (print) System.out.println("  thresh   FPR     TPR");
        if (print) System.out.println("    -    0.0000  0.0000");
        for (int i = 0; i < order.length; ) {
            double t = s[order[i]];
            while (i < order.length && s[order[i]] == t) {        // take every row with this exact score
                if (y[order[i]] == 1) tp++; else fp++;
                i++;
            }
            double tpr = (double) tp / pos, fpr = (double) fp / neg;
            auc += (fpr - prevFpr) * (tpr + prevTpr) / 2;          // trapezoid under this segment
            if (print) System.out.printf(Locale.ROOT, "  %5.2f   %.4f  %.4f%n", t, fpr, tpr);
            prevTpr = tpr; prevFpr = fpr;
        }
        return auc;
    }

    // Way 2: AUC = P(random positive scores above random negative); a tie counts as half a win.
    static double aucPairs(double[] s, int[] y) {
        double wins = 0;
        int pairs = 0;
        for (int i = 0; i < s.length; i++) {
            if (y[i] != 1) continue;
            for (int j = 0; j < s.length; j++) {
                if (y[j] != 0) continue;
                pairs++;
                if (s[i] > s[j]) wins += 1;
                else if (s[i] == s[j]) wins += 0.5;
            }
        }
        System.out.printf(Locale.ROOT, "pairs: %d positive x negative, wins (ties = 0.5): %.1f%n", pairs, wins);
        return wins / pairs;
    }

    public static void main(String[] args) {
        System.out.println("ROC points (flag if score >= thresh):");
        double t = aucTrapezoid(SCORE, LABEL, true);
        System.out.printf(Locale.ROOT, "AUC by trapezoids     = %.4f%n", t);
        double p = aucPairs(SCORE, LABEL);
        System.out.printf(Locale.ROOT, "AUC by pair counting  = %.4f%n", p);

        // AUC only depends on the ORDER of scores: squash them and nothing changes
        double[] squashed = new double[SCORE.length];
        for (int i = 0; i < SCORE.length; i++) squashed[i] = SCORE[i] * SCORE[i] * SCORE[i] / 10;
        System.out.printf(Locale.ROOT, "AUC of score^3 / 10   = %.4f%n", aucTrapezoid(squashed, LABEL, false));
    }
}
```

```output
ROC points (flag if score >= thresh):
  thresh   FPR     TPR
    -    0.0000  0.0000
   0.95   0.0000  0.1667
   0.90   0.0714  0.1667
   0.85   0.0714  0.3333
   0.80   0.0714  0.5000
   0.70   0.1429  0.6667
   0.60   0.2143  0.6667
   0.55   0.2143  0.8333
   0.50   0.2857  0.8333
   0.45   0.3571  0.8333
   0.40   0.4286  0.8333
   0.35   0.5000  0.8333
   0.30   0.5714  1.0000
   0.25   0.6429  1.0000
   0.20   0.7143  1.0000
   0.15   0.7857  1.0000
   0.10   0.8571  1.0000
   0.08   0.9286  1.0000
   0.05   1.0000  1.0000
AUC by trapezoids     = 0.8333
pairs: 84 positive x negative, wins (ties = 0.5): 70.0
AUC by pair counting  = 0.8333
AUC of score^3 / 10   = 0.8333
```

Kaise padhein:

- **Trapezoid tareeka**: scores ko high se low sort karo, har distinct score pe threshold lagao, (FPR, TPR) nikaalo, aur har do lagaataar points ke beech trapezoid ka area jodo. Tied scores **ek saath** move hote hain: 0.70 pe ek fraud aur ek genuine dono hain, toh curve (0.0714, 0.5000) se seedha (0.1429, 0.6667) pe **tircha** (diagonal) jaata hai, pehle upar ya pehle daayein nahi. Ye diagonal step hi tie ko "aadha" ginta hai.
- **Pair counting**: 6 × 14 = 84 (positive, negative) pairs. Har pair mein positive ka score zyada = 1 jeet, barabar = 0.5, kam = 0. Kul 70.0 jeet, AUC = 70/84 = **0.8333**. Haath se: 0.95 wala fraud saare 14 genuine se upar (14), 0.85 aur 0.80 wale 13-13 (0.90 wale genuine se neeche), 0.70 wala 12 se upar aur ek tie (12.5), 0.55 wala 11, 0.30 wala 6 se upar aur ek tie (6.5): 14 + 13 + 13 + 12.5 + 11 + 6.5 = 70.
- Dono tareeke **0.8333**: wahi number. Agar tum trapezoid mein ties ko ek-ek karke (pehle positive, phir negative) process karte, toh AUC tie ke order pe depend karta, galat.
- Aakhri line: scores ko `score³ / 10` kar diya, AUC phir bhi 0.8333. **AUC sirf order (ranking) dekhta hai, values nahi.** Ye uski taakat bhi hai (threshold-free, scale-free) aur kamzori bhi (probabilities sahi hain ya nahi, woh nahi batata; calibration section).

Complexity: pair counting O(P × N) hai, bade data pe bahut slow. Production wala tareeka: sort karo (O(n log n)), har row ka rank nikaalo (ties ko average rank), phir **AUC = (positives ke ranks ka sum − P(P+1)/2) / (P × N)**. Ye Mann-Whitney U statistic hi hai. Calibration demo mein yahi rank-based version use hua hai.

::: interview
"ROC-AUC 0.83 ka matlab kya hai?" Strong answer: "Agar main ek random fraud aur ek random genuine transaction uthaun, toh 83% chance hai ki model fraud ko zyada score dega; ties aadhe gine jaate hain. Ye ROC curve ka area hai, jo har threshold pe TPR vs FPR plot karta hai. AUC threshold-independent hai aur sirf ranking dekhta hai, isliye scores ka koi bhi monotonic transform use nahi badalta. Do limits: ye probabilities ki calibration nahi batata, aur bahut imbalanced data pe ye optimistic dikh sakta hai kyunki FPR ka denominator bahut saare negatives hain; wahan main PR-AUC bhi dekhta hoon."
:::

## PR curve aur average precision: imbalanced data ka sahi chashma

ROC curve ka x-axis FPR hai: FP / (saare negatives). Jab negatives bahut zyada hon (1% fraud), toh 50 false alarms bhi FPR mein sirf 1% dikhte hain, aur curve shandaar lagta hai. Par jo team un alerts ko review kar rahi hai, use 50 false alarms aur 1 asli fraud dikhega. **Precision** wahi number hai jo unhe dikhta hai.

**PR curve**: har threshold pe (recall, precision). **Average precision (AP)**, jo PR-AUC ka standard estimate hai: scores ko high se low sort karo, har asli positive pe us point tak ki precision note karo, aur average lo (saare positives se divide). Neeche same model (positives ke scores ~N(2, 1), negatives ke ~N(0, 1)) do datasets pe: ek mein 50% positive, doosre mein 1%:

```java run
import java.util.*;

public class Main {
    record Scored(double score, int label) {}

    static double rocAuc(List<Scored> d) {                    // pair counting, ties = 0.5
        double wins = 0; long pairs = 0;
        for (Scored p : d) if (p.label() == 1)
            for (Scored n : d) if (n.label() == 0) {
                pairs++;
                wins += p.score() > n.score() ? 1 : p.score() == n.score() ? 0.5 : 0;
            }
        return wins / pairs;
    }

    // Average precision = sum over positives (in score order) of precision at that point, / #positives.
    // Same as sum (R_k - R_{k-1}) * P_k; scores here are continuous, so there are no ties.
    static double averagePrecision(List<Scored> d) {
        List<Scored> s = new ArrayList<>(d);
        s.sort(Comparator.comparingDouble(Scored::score).reversed());
        int pos = (int) s.stream().filter(x -> x.label() == 1).count();
        int tp = 0; double sum = 0;
        for (int k = 0; k < s.size(); k++) {
            if (s.get(k).label() == 1) { tp++; sum += (double) tp / (k + 1); }
        }
        return sum / pos;
    }

    static double precisionAtRecall(List<Scored> d, double target) {   // precision when we first reach `target` recall
        List<Scored> s = new ArrayList<>(d);
        s.sort(Comparator.comparingDouble(Scored::score).reversed());
        int pos = (int) s.stream().filter(x -> x.label() == 1).count();
        int tp = 0;
        for (int k = 0; k < s.size(); k++) {
            if (s.get(k).label() == 1) tp++;
            if ((double) tp / pos >= target) return (double) tp / (k + 1);
        }
        return 0;
    }

    static List<Scored> make(Random rnd, int positives, int negatives) {
        List<Scored> d = new ArrayList<>();
        for (int i = 0; i < positives; i++) d.add(new Scored(2.0 + rnd.nextGaussian(), 1));   // positives score higher
        for (int i = 0; i < negatives; i++) d.add(new Scored(rnd.nextGaussian(), 0));         // on average
        return d;
    }

    public static void main(String[] args) {
        Random rnd = new Random(42);
        List<Scored> balanced = make(rnd, 50, 50);
        List<Scored> rare = make(rnd, 50, 4950);              // same model, positives are 1% of traffic

        System.out.println("same score distributions, different share of positives");
        System.out.println("dataset          positives  ROC-AUC  avg precision  precision at 80% recall");
        for (var e : List.of(Map.entry("balanced 50/50", balanced), Map.entry("rare 1%", rare))) {
            List<Scored> d = e.getValue();
            long pos = d.stream().filter(x -> x.label() == 1).count();
            System.out.printf(Locale.ROOT, "%-15s  %5d/%-4d  %7.4f  %13.4f  %23.4f%n", e.getKey(), pos, d.size(),
                    rocAuc(d), averagePrecision(d), precisionAtRecall(d, 0.8));
        }
        System.out.println("random-guess baselines: ROC-AUC 0.5 always; average precision = share of positives");
    }
}
```

```output
same score distributions, different share of positives
dataset          positives  ROC-AUC  avg precision  precision at 80% recall
balanced 50/50      50/100    0.9024         0.9145                   0.8333
rare 1%             50/5000   0.9363         0.4032                   0.0937
random-guess baselines: ROC-AUC 0.5 always; average precision = share of positives
```

- **ROC-AUC lagbhag same** (0.9024 vs 0.9363; farak sampling noise hai, kyunki dono ka asli AUC same hai). ROC-AUC prevalence pe depend nahi karta: woh positive aur negative ko alag-alag normalize karta hai.
- **Average precision gir gaya**: 0.9145 se **0.4032**. Aur 80% recall pe precision 0.8333 se **0.0937**: 1% wale data mein 80% frauds pakadne ke liye har 10 alerts mein se ~9 galat honge. Yahi asli operational picture hai, jo ROC-AUC chhupa raha tha.
- Baselines yaad rakho: random model ka ROC-AUC hamesha 0.5, par random model ka AP = **positives ka share** (yahan 0.01). Toh rare data pe AP 0.40 bura nahi hai (random se 40x), bas ROC-AUC 0.94 jaisa "shandaar" nahi dikhta. AP compare karo toh same prevalence wale datasets pe hi.

| | ROC-AUC | PR-AUC / average precision |
|---|---|---|
| Axes | FPR vs TPR (recall) | Recall vs precision |
| Random baseline | 0.5 hamesha | Positive class ka share |
| Prevalence badli toh | Lagbhag same | Badalta hai |
| Kab | Balanced-ish data; ranking quality overall; alag datasets compare | Rare positives (fraud, defects, search relevance); top predictions ki quality |
| Interview line | "Ranking ki probability" | "Alert queue mein kitna kachra" |

::: warn
"PR-AUC" ke do common calculation hain: average precision (step-wise sum, upar wala) aur PR points pe trapezoid. Trapezoid PR curve pe optimistic ho sakta hai (precision recall ke saath linearly interpolate nahi hoti). Numbers compare karne se pehle dekho kaunsa use hua; scikit-learn ka `average_precision_score` step-wise wala hai.
:::

## Log loss: confidence ki keemat

Accuracy, precision, recall threshold ke baad ke decisions dekhte hain; AUC ranking dekhta hai. **Log loss** (binary cross-entropy) seedha **probability** ko judge karta hai:

`log loss = −(1/n) Σ [ yᵢ·ln(pᵢ) + (1 − yᵢ)·ln(1 − pᵢ) ]`

Har example pe: label 1 hai toh `−ln(p)`, label 0 hai toh `−ln(1 − p)`. Ye wahi loss hai jo logistic regression aur neural classifiers train karte waqt minimise karte hain ([ml-03](#/topic/ml-03), [ml-04](#/topic/ml-04)).

```java run
import java.util.*;

public class Main {
    static final double EPS = 1e-15;                          // clip so that log(0) never happens

    static double logLoss(int[] y, double[] p) {
        double s = 0;
        for (int i = 0; i < y.length; i++) {
            double q = Math.min(1 - EPS, Math.max(EPS, p[i]));
            s += y[i] == 1 ? -StrictMath.log(q) : -StrictMath.log(1 - q);
        }
        return s / y.length;
    }

    static double auc(int[] y, double[] p) {                 // pair counting, ties = 0.5
        double w = 0; int n = 0;
        for (int i = 0; i < y.length; i++) for (int j = 0; j < y.length; j++)
            if (y[i] == 1 && y[j] == 0) { n++; w += p[i] > p[j] ? 1 : p[i] == p[j] ? 0.5 : 0; }
        return w / n;
    }

    static double accuracy(int[] y, double[] p) {
        int c = 0;
        for (int i = 0; i < y.length; i++) if ((p[i] >= 0.5 ? 1 : 0) == y[i]) c++;
        return (double) c / y.length;
    }

    public static void main(String[] args) {
        System.out.println("loss for ONE example whose true label is 1:");
        for (String p : new String[] {"0.99", "0.9", "0.7", "0.5", "0.3", "0.1", "0.01", "0.0001"}) {
            System.out.printf(Locale.ROOT, "  predicted p = %-7s  -ln(p) = %.4f%n", p, -StrictMath.log(Double.parseDouble(p)));
        }

        int[] y =          {1,    1,    1,    0,    0,    0,    0,    1};
        double[] modest =  {0.80, 0.70, 0.65, 0.30, 0.20, 0.35, 0.10, 0.40};
        double[] bold =    {0.99, 0.98, 0.97, 0.02, 0.01, 0.03, 0.01, 0.04};
        System.out.println();
        System.out.println("model     accuracy  ROC-AUC  log loss");
        System.out.printf(Locale.ROOT, "modest    %8.4f  %7.4f  %8.4f%n", accuracy(y, modest), auc(y, modest), logLoss(y, modest));
        System.out.printf(Locale.ROOT, "bold      %8.4f  %7.4f  %8.4f%n", accuracy(y, bold), auc(y, bold), logLoss(y, bold));
        System.out.printf(Locale.ROOT, "bold's last row alone contributes %.4f of the %.4f average%n",
                -StrictMath.log(0.04) / y.length, logLoss(y, bold));
        System.out.printf(Locale.ROOT, "constant p = 0.5 for everyone: %.4f (= ln 2)%n", logLoss(y, new double[] {.5, .5, .5, .5, .5, .5, .5, .5}));
    }
}
```

```output
loss for ONE example whose true label is 1:
  predicted p = 0.99     -ln(p) = 0.0101
  predicted p = 0.9      -ln(p) = 0.1054
  predicted p = 0.7      -ln(p) = 0.3567
  predicted p = 0.5      -ln(p) = 0.6931
  predicted p = 0.3      -ln(p) = 1.2040
  predicted p = 0.1      -ln(p) = 2.3026
  predicted p = 0.01     -ln(p) = 4.6052
  predicted p = 0.0001   -ln(p) = 9.2103

model     accuracy  ROC-AUC  log loss
modest      0.8750   1.0000    0.3804
bold        0.8750   1.0000    0.4188
bold's last row alone contributes 0.4024 of the 0.4188 average
constant p = 0.5 for everyone: 0.6931 (= ln 2)
```

- Sahi class ko 0.99 diya: loss 0.0101. 0.5 diya (pata nahi): 0.6931. Galat side pe 0.01 diya: 4.6052. 0.0001: 9.2103. **Confident galti bahut mehengi** hai, aur p = 0 pe loss infinite; isliye implementations p ko `[ε, 1 − ε]` mein clip karti hain.
- Do models, **same accuracy (0.8750), same ROC-AUC (1.0000)**, par log loss alag: modest 0.3804, bold 0.4188. Bold model 7 rows pe lagbhag perfect hai, par ek asli positive ko 0.04 diya, aur us ek row ne 0.4024 jod diya, poore average ka zyaadatar hissa.
- Har kisi ko 0.5 bolne wale model ka log loss ln 2 = 0.6931 hai. Balanced binary data pe isse upar ka log loss = model "pata nahi" bolne se bhi bura.
- Kab use karo: jab probabilities khud product mein use hoti hain (ad bidding mein expected value = p(click) × bid, risk pricing, expected cost threshold). Ranking sirf chahiye toh AUC; probability chahiye toh log loss aur calibration.

**Brier score** = mean of `(p − y)²`, probability ka squared error. Log loss se kam harsh (confident galti pe max 1, infinite nahi), interpret karna aasaan. Dono "proper scoring rules" hain: inhe minimise karne ka best tareeka sach-sach probability batana hai.

## Calibration: kya 0.8 ka matlab sach mein 80% hai?

Ek model **calibrated** hai agar jin examples ko woh 0.8 deta hai, unmein lagbhag 80% sach mein positive hon. AUC ye check nahi karta (sirf order dekhta hai). Kab zaroori hai:

- Probability ko kisi aur number se multiply karna ho: expected revenue = p(click) × bid, expected loss = p(default) × amount.
- Threshold ko cost se nikaalna ho (`C_FP / (C_FP + C_FN)` sirf calibrated p pe kaam karta hai).
- Alag models ya alag segments ke scores ek saath compare/combine karne hon.
- Users ko probability dikhani ho ("70% chance of rain").

**Reliability table** (diagram): predictions ko bins mein baanto (0–0.1, 0.1–0.2, ...), har bin mein average predicted p aur asli positive rate compare karo. Perfect calibration = diagonal. **ECE** (expected calibration error) = har bin ka `|avg predicted − observed rate|`, bin ke size se weighted average.

Neeche 4,000 examples, jinka asli probability `p` hai. Model A seedha `p` bolta hai. Model B `p³` bolta hai: **same order**, toh **same AUC**, par numbers bahut chhote:

```java run
import java.util.*;

public class Main {
    static final int BINS = 10;

    static double auc(double[] s, int[] y) {                  // rank-based AUC: sort once, count, ties = 0.5
        Integer[] o = new Integer[s.length];
        for (int i = 0; i < o.length; i++) o[i] = i;
        Arrays.sort(o, Comparator.comparingDouble(i -> s[i]));
        double rankSumPos = 0; int pos = 0;
        for (int i = 0; i < o.length; ) {
            int j = i;
            while (j < o.length && s[o[j]] == s[o[i]]) j++;
            double avgRank = (i + 1 + j) / 2.0;               // tied scores share the average rank
            for (int k = i; k < j; k++) if (y[o[k]] == 1) { rankSumPos += avgRank; pos++; }
            i = j;
        }
        int neg = s.length - pos;
        return (rankSumPos - pos * (pos + 1) / 2.0) / ((double) pos * neg);
    }

    // Reliability table + expected calibration error: weighted mean of |avg predicted - observed rate| per bin
    static double ece(double[] p, int[] y, boolean print) {
        int[] n = new int[BINS]; double[] sumP = new double[BINS]; int[] pos = new int[BINS];
        for (int i = 0; i < p.length; i++) {
            int b = Math.min(BINS - 1, (int) (p[i] * BINS));
            n[b]++; sumP[b] += p[i]; pos[b] += y[i];
        }
        if (print) System.out.println("  bin        rows  avg predicted  observed rate");
        double e = 0;
        for (int b = 0; b < BINS; b++) {
            if (n[b] == 0) continue;
            double avgP = sumP[b] / n[b], rate = (double) pos[b] / n[b];
            e += (double) n[b] / p.length * Math.abs(avgP - rate);
            if (print) System.out.printf(Locale.ROOT, "  %.1f-%.1f  %5d  %13.4f  %13.4f%n", b / 10.0, (b + 1) / 10.0, n[b], avgP, rate);
        }
        return e;
    }

    public static void main(String[] args) {
        Random rnd = new Random(42);
        int n = 4000;
        double[] trueP = new double[n]; int[] y = new int[n];
        for (int i = 0; i < n; i++) { trueP[i] = rnd.nextDouble(); y[i] = rnd.nextDouble() < trueP[i] ? 1 : 0; }

        // Model A outputs the true probability. Model B outputs trueP^3: same ORDER, so the same AUC,
        // but it says "0.13" when the real chance is 0.5: it ranks well and is badly calibrated.
        double[] a = trueP.clone(), b = new double[n];
        for (int i = 0; i < n; i++) b[i] = trueP[i] * trueP[i] * trueP[i];

        System.out.printf(Locale.ROOT, "AUC  A = %.4f   B = %.4f%n", auc(a, y), auc(b, y));
        System.out.println("model B reliability table:");
        double eceB = ece(b, y, true);
        System.out.printf(Locale.ROOT, "ECE  A = %.4f   B = %.4f%n", ece(a, y, false), eceB);

        // Fix B with histogram binning, learned on the first half (calibration set), checked on the second half
        int half = n / 2;
        int[] cnt = new int[BINS], hit = new int[BINS];
        for (int i = 0; i < half; i++) { int k = Math.min(BINS - 1, (int) (b[i] * BINS)); cnt[k]++; hit[k] += y[i]; }
        double[] fixedP = new double[n - half]; int[] yTest = new int[n - half]; double[] bTest = new double[n - half];
        for (int i = half; i < n; i++) {
            int k = Math.min(BINS - 1, (int) (b[i] * BINS));
            fixedP[i - half] = (double) hit[k] / cnt[k];          // the observed fraud rate of that score bin
            yTest[i - half] = y[i]; bTest[i - half] = b[i];
        }
        System.out.printf(Locale.ROOT, "after histogram binning (fit on 2000 rows, checked on the other 2000):%n");
        System.out.printf(Locale.ROOT, "  ECE  B = %.4f -> %.4f   AUC  B = %.4f -> %.4f%n",
                ece(bTest, yTest, false), ece(fixedP, yTest, false), auc(bTest, yTest), auc(fixedP, yTest));
    }
}
```

```output
AUC  A = 0.8385   B = 0.8385
model B reliability table:
  bin        rows  avg predicted  observed rate
  0.0-0.1   1876         0.0257         0.2308
  0.1-0.2    472         0.1461         0.5233
  0.2-0.3    362         0.2475         0.6215
  0.3-0.4    267         0.3488         0.6742
  0.4-0.5    225         0.4489         0.7511
  0.5-0.6    178         0.5493         0.8483
  0.6-0.7    175         0.6482         0.8686
  0.7-0.8    159         0.7487         0.9308
  0.8-0.9    156         0.8524         0.9487
  0.9-1.0    130         0.9499         0.9846
ECE  A = 0.0136   B = 0.2484
after histogram binning (fit on 2000 rows, checked on the other 2000):
  ECE  B = 0.2545 -> 0.0165   AUC  B = 0.8457 -> 0.8006
```

- **AUC A = B = 0.8385**: ranking bilkul same, kyunki `p³` monotonic hai.
- Model B ki reliability table: 0.1–0.2 bin mein B average 0.1461 bolta hai, par asli rate 0.5233 hai. 0.0–0.1 bin mein 1,876 rows (lagbhag aadha data, 47%) jinhe B "2.6%" bolta hai, par 23% positive hain. **ECE B = 0.2484**, A ka 0.0136. B se agar ad bidding karte toh har jagah underbid; cost threshold lagaate toh har jagah galat.
- **Fix: recalibration**, ek alag **calibration set** pe. Yahan sabse simple, **histogram binning**: har score bin ka observed rate hi naya probability. Aadhe data pe seekha, baaki aadhe pe check kiya: ECE 0.2545 → **0.0165**.
- Par AUC 0.8457 → 0.8006 gir gaya. Kyun? 10 bins ka matlab sirf 10 alag output values: bin ke andar ka order mit gaya (ties). Ye binning ki keemat hai. **Platt scaling** (score pe ek chhota logistic regression) monotonic hai, toh order (aur AUC) bilkul nahi badalta; **isotonic regression** monotonic piecewise-constant fit hai, flexible, par chhote data pe overfit kar sakta hai aur steps pe ties bana sakta hai.

Kab models miscalibrated hote hain (interview mein naam lo):

- **Class weights ya resampling** se train kiya (negatives downsample kiye): model ne training mein zyada positives dekhe, toh probabilities upar khisak jaati hain. Fix: known sampling rate se correction, ya recalibration.
- Bahut confident models (bade neural nets) aksar **overconfident** hote hain; boosted trees aur max-margin methods bhi raw scores mein calibrated nahi hote.
- Production mein base rate badla (prevalence shift): kal calibrated, aaj nahi. Calibration ko monitor karo ([ml-08](#/topic/ml-08)).

::: interview
"Model ka AUC achha hai, phir bhi uski probabilities galat kaise ho sakti hain?" Strong answer: "AUC sirf ranking dekhta hai: kisi bhi monotonic transform se AUC same rehta hai, chahe 0.8 bolne wale examples asal mein 30% positive hon. Calibration alag property hai, jo reliability diagram ya ECE se naapte hain, aur log loss ya Brier score probability quality ko directly judge karte hain. Miscalibration ke common reasons: negative downsampling ya class weights, overconfident deep models, prevalence shift. Fix: held-out calibration set pe Platt scaling ya isotonic regression, aur production mein calibration monitor karna. Jab probability seedha business maths mein jaati hai, jaise bidding ya expected-cost threshold, tab calibration AUC jitna hi important hai."
:::

## Regression metrics: MAE, MSE, RMSE, R², MAPE

Label number hai (orders, delivery time, price). Error = prediction − actual.

| Metric | Formula | Unit | Kya pasand karta hai |
|---|---|---|---|
| **MAE** | mean \|e\| | Label ki unit | Median-type prediction; outliers ka asar linear |
| **MSE** | mean e² | Unit² | Mean-type prediction; bade errors ki bhaari sazaa |
| **RMSE** | √MSE | Label ki unit | MSE jaisa, par padhne layak unit mein |
| **R²** | 1 − SSE / SST | Unitless | "Mean predict karne" wale baseline se kitna behtar; 1 perfect, 0 = baseline, negative = baseline se bhi bura |
| **MAPE** | mean \|e\| / \|y\| | % | Relative error; small actuals pe phat jaata hai |
| **WAPE** | Σ\|e\| / Σ\|y\| | % | MAPE ka stable roop: total error / total volume |

8 dark stores ki daily orders ka forecast:

```java run
import java.util.*;

public class Main {
    static void report(String name, double[] y, double[] p) {
        int n = y.length;
        double mean = Arrays.stream(y).average().getAsDouble();
        double abs = 0, sq = 0, tot = 0, pct = 0, sumY = 0;
        for (int i = 0; i < n; i++) {
            double e = p[i] - y[i];
            abs += Math.abs(e);
            sq += e * e;
            tot += (y[i] - mean) * (y[i] - mean);
            pct += Math.abs(e) / Math.abs(y[i]);
            sumY += Math.abs(y[i]);
        }
        System.out.printf(Locale.ROOT, "%-22s MAE %6.2f  MSE %8.2f  RMSE %6.2f  R2 %7.4f  MAPE %7.1f%%  WAPE %5.1f%%%n",
                name, abs / n, sq / n, StrictMath.sqrt(sq / n), 1 - sq / tot, 100 * pct / n, 100 * abs / sumY);
    }

    public static void main(String[] args) {
        // Daily orders at 8 dark stores: actual vs forecast
        double[] actual   = {120, 95, 140, 80, 110, 100, 130, 90};
        double[] forecast = {112, 101, 131, 86, 118, 94, 122, 97};
        report("forecast", actual, forecast);

        double[] spike = forecast.clone();
        spike[2] = 70;                                        // one big miss of 70 orders on one store
        report("same, one big miss", actual, spike);

        double[] meanOnly = new double[actual.length];
        Arrays.fill(meanOnly, Arrays.stream(actual).average().getAsDouble());
        report("predict the mean", actual, meanOnly);

        // MAPE's trap: a tiny actual value. A new store sold 2 orders, we forecast 10.
        double[] a2 = {120, 95, 140, 80, 110, 100, 130, 2};
        double[] f2 = {112, 101, 131, 86, 118, 94, 122, 10};
        report("new store sold 2", a2, f2);

        // MAPE is asymmetric: the same 50-order miss costs differently on each side
        System.out.printf(Locale.ROOT, "%nactual 100, forecast 150: APE %.0f%%;  actual 150, forecast 100: APE %.1f%%%n",
                100.0 * 50 / 100, 100.0 * 50 / 150);
    }
}
```

```output
forecast               MAE   7.25  MSE    53.75  RMSE   7.33  R2  0.8565  MAPE     6.8%  WAPE   6.7%
same, one big miss     MAE  14.88  MSE   656.13  RMSE  25.61  R2 -0.7515  MAPE    12.2%  WAPE  13.8%
predict the mean       MAE  16.88  MSE   374.61  RMSE  19.35  R2  0.0000  MAPE    16.1%  WAPE  15.6%
new store sold 2       MAE   7.38  MSE    55.63  RMSE   7.46  R2  0.9657  MAPE    55.8%  WAPE   7.6%

actual 100, forecast 150: APE 50%;  actual 150, forecast 100: APE 33.3%
```

- **Normal forecast**: MAE 7.25 orders, RMSE 7.33, R² 0.8565, MAPE 6.8%. Errors barabar size ke hain toh MAE aur RMSE paas-paas.
- **Ek bada miss** (ek store pe 70 orders ka): MAE 7.25 → 14.88 (dugna), RMSE 7.33 → **25.61** (3.5 guna). RMSE square karta hai, toh ek bada error sab pe haavi. Aur **R² = −0.7515**: ye forecast ab "sab stores ke liye mean bol do" (R² = 0.0000) se bhi bura hai. R² negative ho sakta hai; "R² 0 se 1 ke beech hota hai" sirf training data pe linear regression with intercept ke liye sach hai.
- **MAE vs RMSE kaise chunein**: agar ek 70 ka miss das 7 ke miss jitna hi bura hai, MAE. Agar bada miss disproportionately bura hai (stock-out, SLA breach), RMSE. MAE minimise karne wala model median ki taraf jaata hai, MSE wala mean ki taraf.
- **MAPE ka jaal 1**: naya store jisne 2 orders bechi aur forecast 10 tha: ek row ka APE 400%, poora MAPE 6.8% se **55.8%**. WAPE sirf 7.6% (8 orders ki galti total volume ke saamne chhoti hai). Zero actual pe MAPE undefined hai. Low-volume items (long tail SKUs) wale data pe MAPE mat use karo; WAPE ya MAE lo.
- **MAPE ka jaal 2**: asymmetric. Actual 100, forecast 150: 50%. Actual 150, forecast 100: 33.3%. Same 50 orders ki galti, alag sazaa. MAPE ko minimise karne wala model **under-forecast** ki taraf jhukta hai.
- **R² ka jaal**: "new store sold 2" row mein R² 0.8565 se **0.9657** badh gaya, jabki MAE badha (7.25 → 7.38). Kyun? Ek 2 wali row ne actuals ka spread (SST) bada diya, aur R² spread ke relative hai. R² alag datasets ke beech compare mat karo.

## Ranking metrics: ek recap

Search, recommendations, RAG retrieval: output ek **ordered list** hai, aur upar wale results zyada maayne rakhte hain. Definitions [aie-15](#/topic/aie-15) jaisi hi hain (wahan RAG retrieval ke liye, yahan recommendations ke liye), aur recsys ka poora context [ml-06](#/topic/ml-06) mein:

| Metric | Definition | Kya batata hai |
|---|---|---|
| **Precision@k** | Top-k mein relevant / k | Top-k mein kitna kaam ka |
| **Recall@k** | Top-k mein relevant / saare relevant | Kitna relevant pakda |
| **AP@k** | Har relevant result ki rank `i` pe precision@i ka sum / saare relevant | Relevant items kitne upar, ek list ke liye |
| **MAP@k** | Users/queries pe AP@k ka mean | Poore system ke liye |
| **MRR** | Mean of 1 / (pehle relevant ki rank) | Pehla kaam ka result kitna upar |
| **nDCG@k** | DCG@k / ideal DCG@k, DCG = Σ relᵢ / log₂(i + 1) | Graded relevance aur position dono |

```java run
import java.util.*;

public class Main {
    // One user's top-5 recommendations and what they actually engaged with.
    // grade: 3 = bought, 1 = clicked, missing = ignored. "Relevant" = grade > 0.
    record User(String id, List<String> ranked, Map<String, Integer> grades) {}

    static int grade(User u, String item) { return u.grades().getOrDefault(item, 0); }

    static double precisionAt(User u, int k) {
        return u.ranked().subList(0, k).stream().filter(i -> grade(u, i) > 0).count() / (double) k;
    }

    static double recallAt(User u, int k) {
        return u.ranked().subList(0, k).stream().filter(i -> grade(u, i) > 0).count() / (double) u.grades().size();
    }

    static double reciprocalRank(User u) {
        for (int r = 0; r < u.ranked().size(); r++) if (grade(u, u.ranked().get(r)) > 0) return 1.0 / (r + 1);
        return 0;
    }

    // AP@k: average of precision@i at each rank i that holds a relevant item, divided by ALL relevant items
    static double averagePrecisionAt(User u, int k) {
        double sum = 0; int hits = 0;
        for (int r = 0; r < k; r++) {
            if (grade(u, u.ranked().get(r)) > 0) { hits++; sum += hits / (double) (r + 1); }
        }
        return sum / u.grades().size();
    }

    static double dcg(List<Integer> gains, int k) {
        double s = 0;
        for (int i = 0; i < Math.min(k, gains.size()); i++) s += gains.get(i) / (StrictMath.log(i + 2) / StrictMath.log(2));
        return s;
    }

    static double ndcgAt(User u, int k) {
        List<Integer> actual = u.ranked().stream().map(i -> grade(u, i)).toList();
        List<Integer> ideal = u.grades().values().stream().sorted(Comparator.reverseOrder()).toList();
        return dcg(actual, k) / dcg(ideal, k);
    }

    public static void main(String[] args) {
        List<User> users = List.of(
                new User("U1", List.of("i4", "i9", "i2", "i7", "i1"), Map.of("i4", 1, "i2", 3)),
                new User("U2", List.of("i5", "i3", "i8", "i6", "i2"), Map.of("i6", 3, "i8", 1, "i0", 1)),
                new User("U3", List.of("i7", "i1", "i3", "i9", "i4"), Map.of("i5", 3)));

        int k = 5;
        System.out.println("user  P@5    R@5    AP@5   RR     nDCG@5");
        double p = 0, r = 0, ap = 0, rr = 0, nd = 0;
        for (User u : users) {
            System.out.printf(Locale.ROOT, "%-4s  %.3f  %.3f  %.3f  %.3f  %.3f%n", u.id(),
                    precisionAt(u, k), recallAt(u, k), averagePrecisionAt(u, k), reciprocalRank(u), ndcgAt(u, k));
            p += precisionAt(u, k); r += recallAt(u, k); ap += averagePrecisionAt(u, k); rr += reciprocalRank(u); nd += ndcgAt(u, k);
        }
        int m = users.size();
        System.out.printf(Locale.ROOT, "mean  %.3f  %.3f  %.3f  %.3f  %.3f   (MAP@5 = %.3f, MRR = %.3f)%n",
                p / m, r / m, ap / m, rr / m, nd / m, ap / m, rr / m);
    }
}
```

```output
user  P@5    R@5    AP@5   RR     nDCG@5
U1    0.400  1.000  0.833  1.000  0.689
U2    0.400  0.667  0.278  0.333  0.434
U3    0.000  0.000  0.000  0.000  0.000
mean  0.267  0.556  0.370  0.444  0.374   (MAP@5 = 0.370, MRR = 0.444)
```

Ek user haath se check karo, U2: list `i5, i3, i8, i6, i2`; relevant: i6 (bought, grade 3), i8 (clicked, 1), i0 (clicked, 1, par list mein hai hi nahi).

- P@5 = 2/5 = 0.400. R@5 = 2/3 = 0.667 (i0 miss).
- AP@5: rank 3 pe pehla hit (precision 1/3), rank 4 pe doosra (2/4). Sum = 0.8333, divide by **3** (saare relevant, miss wala bhi) = 0.278. Kuch definitions `min(relevant, k)` se divide karti hain; compare karne se pehle check karo.
- RR = 1/3 (pehla hit rank 3 pe).
- DCG = 1/log₂4 + 3/log₂5 = 0.5 + 1.292 = 1.792. Ideal order (3, 1, 1): 3 + 0.631 + 0.5 = 4.131. nDCG = 0.434. Bought item rank 4 pe tha, rank 1 pe hota toh nDCG kaafi zyada hota.
- U3 ka relevant item list mein hai hi nahi: sab metrics 0. Ek user ka 0 mean ko bahut kheenchta hai (MAP@5 0.370). Har metric ke saath **"kitne users ka koi bhi hit nahi"** bhi report karo.

Kaunsa kab: graded feedback (bought > clicked > viewed) ho toh nDCG; sirf pehla result maayne rakhta ho (navigational search, "I'm feeling lucky", top answer) toh MRR; binary relevance aur poori list toh MAP; RAG retrieval mein recall@k sabse pehle ([aie-15](#/topic/aie-15)). Offline ranking metrics aur online clicks hamesha match nahi karte (position bias, feedback loops), isliye recsys mein online A/B ([ml-07](#/topic/ml-07)) aakhri faisla hai.

::: note
**Current as of Dec 2026** (docs/ai-facts.md O1): ye definitions standard IR wali hain: DCG@k = Σ relᵢ / log₂(i + 1) (scikit-learn ka `dcg_score` default `log_base = 2`), nDCG = DCG / ideal DCG, range [0, 1]; nDCG Järvelin aur Kekäläinen (ACM TOIS, 2002) se aaya. Kuch libraries gain ko `2^rel − 1` leti hain (exponential gain): numbers compare karne se pehle variant check karo.
:::

## Multi-class: macro vs micro averaging

Teen ya zyada classes ho toh har class ka apna precision/recall/F1 hai (us class ko "positive", baaki sab ko "negative" maan ke: one-vs-rest). Phir ek number chahiye toh average kaise karein? 100 support tickets, imbalanced (80 billing, 15 delivery, 5 account):

```java run
import java.util.*;

public class Main {
    public static void main(String[] args) {
        String[] cls = {"billing", "delivery", "account"};
        // Confusion matrix for 100 support tickets: rows = true class, columns = predicted class
        int[][] cm = {
            {76, 3, 1},    // 80 billing tickets
            {4, 10, 1},    // 15 delivery tickets
            {3, 1, 1}};    //  5 account tickets
        int k = cls.length, total = 0;
        for (int[] row : cm) for (int v : row) total += v;

        double macroF = 0, weightedF = 0;
        int sumTp = 0, sumFp = 0, sumFn = 0;
        System.out.println("class      support  precision  recall    F1");
        for (int c = 0; c < k; c++) {
            int tp = cm[c][c], fp = 0, fn = 0, support = 0;
            for (int o = 0; o < k; o++) {
                support += cm[c][o];
                if (o != c) { fp += cm[o][c]; fn += cm[c][o]; }
            }
            double p = (double) tp / (tp + fp), r = (double) tp / (tp + fn), f = 2 * p * r / (p + r);
            System.out.printf(Locale.ROOT, "%-9s  %7d  %9.4f  %6.4f  %6.4f%n", cls[c], support, p, r, f);
            macroF += f / k;
            weightedF += f * support / total;
            sumTp += tp; sumFp += fp; sumFn += fn;
        }
        double microP = (double) sumTp / (sumTp + sumFp), microR = (double) sumTp / (sumTp + sumFn);
        double microF = 2 * microP * microR / (microP + microR);
        System.out.printf(Locale.ROOT, "macro F1    (plain mean over classes)       = %.4f%n", macroF);
        System.out.printf(Locale.ROOT, "weighted F1 (mean weighted by support)      = %.4f%n", weightedF);
        System.out.printf(Locale.ROOT, "micro F1    (pool all TP/FP/FN, then F1)    = %.4f%n", microF);
        System.out.printf(Locale.ROOT, "accuracy                                    = %.4f%n", (double) sumTp / total);
    }
}
```

```output
class      support  precision  recall    F1
billing         80     0.9157  0.9500  0.9325
delivery        15     0.7143  0.6667  0.6897
account          5     0.3333  0.2000  0.2500
macro F1    (plain mean over classes)       = 0.6241
weighted F1 (mean weighted by support)      = 0.8620
micro F1    (pool all TP/FP/FN, then F1)    = 0.8700
accuracy                                    = 0.8700
```

- **Macro** = har class ka F1 nikaalo, phir simple mean: 0.6241. Har class ka **barabar vote**, chahe 5 tickets ho ya 80. Account class (F1 0.25) poore number ko neeche kheench rahi hai. Rare classes important hon toh macro dekho.
- **Weighted** = class size (support) se weighted mean: 0.8620. Badi class haavi.
- **Micro** = saare classes ke TP, FP, FN jodo, phir ek F1: **0.8700 = accuracy**. Single-label multi-class mein har galti ek class ka FP aur doosri ka FN hai, toh micro precision = micro recall = micro F1 = accuracy. Matlab micro F1 bhi majority class se bhar jaata hai.
- Interview line: "billing pe 93% F1 aur account pe 25%: micro (87%) ye chhupa deta hai, macro (62%) dikha deta hai. Main per-class numbers report karta hoon, saath mein macro F1."

Multi-**label** (ek ticket ke kai labels ho sakte hain) mein micro aur accuracy alag hote hain, aur "exact match ratio" (saare labels sahi) ek aur strict metric hai.

## Offline metric vs business metric

Model ka AUC 0.83 se 0.85 hua. Kya business ko fayda hua? Zaroori nahi. Ek seedhi chain hai: **offline metric → online/product metric → business metric**, aur har kadam pe cheezein toot sakti hain.

| Level | Example (fraud) | Example (recommendations) |
|---|---|---|
| Offline model metric | AUC, recall at 1% FPR, log loss | nDCG@10, recall@50 |
| Online / product metric | Fraud loss per 1000 txns, false-decline rate, review queue size | CTR, add-to-cart rate, watch time |
| Business metric | Net fraud loss, customer churn from false declines | Revenue, retention, GMV |
| Guardrail | Checkout latency, customer complaints | Diversity, creator fairness, latency |

Kyun alag ho jaate hain:

- **Galat slice**: AUC poore data pe badha, par high-value transactions (jahan paisa hai) pe gira. Hamesha important slices pe metrics dekho.
- **Threshold region**: AUC poori curve ka area hai, par business sirf ek point pe chalta hai (jaise FPR 1% pe). Curve kahin aur sudhri toh business ko kuch nahi mila. Isliye "recall at fixed FPR" ya "precision at top-500" jaise operating-point metrics.
- **Offline data purana / biased**: recsys mein offline data purane model ne dikhaya tha (position bias, feedback loops); naya model jo cheezein recommend karega unka label offline data mein hai hi nahi.
- **Proxy galat hai**: clicks badhe par purchases nahi (clickbait). Watch time badha par satisfaction gira.
- **System effects**: naya model 50 ms slow hai aur latency ne conversion gira di.

Isliye offline metric = **filter** (kharab models ko online jaane se roko), aur faisla online experiment karta hai, guardrails ke saath ([ml-07](#/topic/ml-07)). Interview mein ML design ka "metrics" step hamesha teen layers mein bolo: offline metric, online metric, business metric + guardrails ([ml-08](#/topic/ml-08)).

## Library mein ye sab

Interview ke ML coding round mein tum aksar Python/NumPy mein likhoge, aur breadth round mein scikit-learn ke naam aayenge. Padhne ke liye (yahan run nahi kiya gaya):

```python nocheck
from sklearn.metrics import (confusion_matrix, precision_score, recall_score, f1_score, fbeta_score,
                             roc_auc_score, average_precision_score, precision_recall_curve,
                             log_loss, brier_score_loss, mean_absolute_error, mean_squared_error,
                             r2_score, ndcg_score)
from sklearn.calibration import calibration_curve, CalibratedClassifierCV

y_pred = (scores >= 0.30).astype(int)                          # the threshold is your decision
print(confusion_matrix(y_true, y_pred))                        # [[TN, FP], [FN, TP]] for labels [0, 1]
print(roc_auc_score(y_true, scores), average_precision_score(y_true, scores))
print(f1_score(y_true_mc, y_pred_mc, average="macro"), f1_score(y_true_mc, y_pred_mc, average="micro"))
prob_true, prob_pred = calibration_curve(y_true, scores, n_bins=10)   # the reliability table
```

Do jaal: scikit-learn ka `confusion_matrix` rows = true, columns = predicted, aur order labels ka sorted order hai, toh binary mein **pehli row TN, FP** hai (positive class neeche). Aur `roc_auc_score` / `average_precision_score` ko **scores/probabilities** do, 0/1 predictions nahi; 0/1 doge toh ROC curve ka sirf ek point banega aur AUC kuch aur hi nikalega.

::: note
**Current as of Dec 2026** (docs/ai-facts.md W15): scikit-learn ka latest PyPI release 1.10.0 (9 Dec 2026). Upar wale metric functions lambe samay se stable hain; exact arguments apne installed version ke docs se check karo.
:::

## Interview traps: "kya hoga?"

Pehle khud socho, phir answer padho.

### Trap 1: "99.5% accuracy wala fraud model"

**Answer**: Pehla sawaal: fraud rate kya hai? 0.5% hai toh "kabhi fraud mat bolo" bhi 99.5% hai. Accuracy imbalanced data pe bekaar hai. Recall, precision (ya precision at a recall target), PR-AUC, aur business cost se baat karo, aur majority baseline saath mein dikhaao.

### Trap 2: AUC ke liye 0/1 predictions

Ek junior ne `roc_auc_score(y_true, y_pred)` mein threshold ke baad wale 0/1 labels daal diye, AUC 0.71 aaya, jabki scores pe 0.88 tha. Kyun?

**Answer**: 0/1 predictions se ROC curve mein sirf ek beech ka point banta hai (aur dono kone), toh "AUC" ek threshold ka balanced accuracy jaisa number ban jaata hai. AUC ko ranking chahiye: hamesha continuous scores ya probabilities do.

### Trap 3: score ka monotonic transform

"Humne model ke scores ko sigmoid se pass kiya, AUC badh jaayega?"

**Answer**: Nahi. AUC sirf order dekhta hai; koi bhi strictly increasing transform (sigmoid, log, cube) order nahi badalta, toh AUC bilkul same (demo: `score³ / 10` pe bhi 0.8333). Calibration aur log loss zaroor badal sakte hain.

### Trap 4: best F1 threshold ship kar diya

**Answer**: F1 maanta hai FP aur FN barabar mehenge hain. Demo mein best F1 threshold 0.55 (cost ₹2,450) tha, jabki cost-optimal 0.30 (₹1,200). Threshold business cost ya constraint (precision floor, review capacity) se chuno, validation set pe, aur prevalence badalne pe dobara dekho.

### Trap 5: downsampled training, raw probabilities production mein

CTR model ko negatives 10x downsample karke train kiya. Ab predicted CTR bid formula mein ja raha hai. Kya hoga?

**Answer**: Model ne training mein asli se 10x zyada positive rate dekha, toh probabilities upar khiski hui hain: har bid zyada lagegi, paisa doobega. AUC is se nahi badla, isliye offline review mein pakda nahi gaya. Fix: known sampling rate se correction (odds ko sampling rate se scale karo), ya held-out asli-distribution data pe recalibration, aur calibration (predicted vs observed CTR) ka dashboard.

### Trap 6: MAPE pe forecasting model chuna

**Answer**: MAPE low-volume items pe phat jaata hai (2 actual, 10 forecast = 400%), zero actual pe undefined hai, aur asymmetric hai (under-forecast ko kam sazaa), toh MAPE optimise karne wala model systematically kam forecast karega. WAPE (Σ|e| / Σ|y|) ya MAE lo, aur stock-out vs overstock ki asli costs pe socho.

### Trap 7: "R² 0.97, model shandaar"

**Answer**: R² actuals ke spread ke relative hai: dataset mein ek-do extreme values ho toh R² bina model sudhre badh jaata hai (demo: ek 2-order wali row se 0.8565 → 0.9657 jabki MAE badha). R² alag datasets ke beech compare mat karo, MAE/RMSE unit mein bhi dekho, aur test set pe R² negative bhi ho sakta hai.

### Trap 8: micro F1 se "sab classes achhi hain"

**Answer**: Single-label multi-class mein micro F1 = accuracy, aur badi class se bhar jaata hai. Demo mein micro 0.87 tha jabki account class ka F1 0.25. Per-class report aur macro F1 dekho, khaaskar jab chhoti class business-critical ho.

## Quick recap

- Confusion matrix: TP, FP, FN, TN. Precision = TP / (TP + FP) (flag kiye unmein sahi), recall = TP / (TP + FN) (asli positives mein pakde), FPR = FP / (FP + TN).
- Accuracy imbalanced data pe jhooth bolti hai: "never fraud" 70% (demo), real duniya mein 99%+.
- F1 = harmonic mean (dono high hon tabhi high); F-beta: β > 1 recall ko, β < 1 precision ko weight.
- Threshold product decision hai: cost se chuno (demo: best F1 0.55 pe ₹2,450, cost-optimal 0.30 pe ₹1,200). Calibrated p pe flag if p ≥ C_FP / (C_FP + C_FN).
- ROC = TPR vs FPR har threshold pe. AUC = P(random positive > random negative), ties 0.5; trapezoid (ties diagonal step) aur pair counting same (0.8333). Sirf ranking dekhta hai; production mein rank-sum formula, O(n log n).
- PR curve / average precision rare positives ke liye: same model, 1% prevalence pe ROC-AUC ~same, AP 0.91 → 0.40. Random AP = prevalence.
- Log loss probability ko judge karta hai; confident galti bahut mehengi (−ln 0.01 = 4.6). Brier = (p − y)² ka mean.
- Calibration: reliability bins, ECE. Same AUC, ECE 0.0136 vs 0.2484. Fix: calibration set pe Platt (order safe), isotonic, binning (ties, AUC gir sakta hai). Downsampling, overconfidence, prevalence shift se bigadta hai.
- Regression: MAE (robust), RMSE (bade errors haavi), R² (mean baseline ke saamne, negative ho sakta hai), MAPE (small actuals pe phat jaata, asymmetric), WAPE behtar.
- Ranking: P@k, R@k, AP/MAP, MRR, nDCG (log₂(i + 1) discount, ideal se normalize). Zero-hit users alag report karo.
- Multi-class: macro (classes barabar), weighted, micro (= accuracy single-label). Per-class dekho.
- Offline metric filter hai, faisla online metric + business metric + guardrails karte hain.

::: card
@q Confusion matrix ke chaar dibbe kya hain?
@a TP: positive tha aur positive bola. FN: positive tha par negative bola (miss). FP: negative tha par positive bola (false alarm). TN: negative tha aur negative bola. "Positive" = jis class ko dhoondh rahe ho (fraud, spam), "achha" nahi. Saare classification metrics inhi chaar ke ratios hain.
:::

::: card
@q Precision aur recall ki definitions aur intuition?
@a Precision = TP / (TP + FP): jinko positive bola, unmein kitne sach mein positive; "model ke flag pe kitna bharosa". Recall = TP / (TP + FN): saare asli positives mein se kitne pakde; "kitne bach nikle". Denominator yaad rakho: precision ka predicted positive, recall ka actual positive.
:::

::: card
@q Imbalanced data pe accuracy kyun misleading hai?
@a Accuracy majority class se bhar jaati hai aur FP/FN ko barabar ginti hai. 1% fraud pe "kabhi fraud mat bolo" 99% accurate hai aur ek bhi fraud nahi pakadta. Recall, precision, PR-AUC aur business cost dekho, aur majority baseline saath mein report karo.
:::

::: card
@q F1 harmonic mean kyun hai, aur F-beta kab use karte ho?
@a Harmonic mean chhote value ki taraf jhukta hai, toh F1 tabhi high hai jab precision aur recall dono high hon (P 1.0, R 0.01 pe F1 0.02, simple average 0.5 hota). F-beta weight badalta hai: β > 1 (F2) recall ko zyada, jaise fraud ya cancer screening; β < 1 (F0.5) precision ko, jaise spam filter.
:::

::: card
@q Classification threshold kaise chunoge?
@a Validation set pe har threshold ka confusion matrix nikaal ke business cost (FN cost × FN + FP cost × FP) minimise karo, ya constraint ke saath (precision floor, review capacity). Calibrated probabilities ho toh theory: flag if p ≥ C_FP / (C_FP + C_FN). Best-F1 threshold aksar cost-optimal nahi hota. Prevalence badle toh threshold dobara dekho.
:::

::: card
@q ROC curve kya plot karta hai?
@a Har threshold pe ek point: x = FPR (FP / saare negatives), y = TPR (recall). Threshold upar se neeche: (0, 0) se (1, 1). Upar-baayein kone ke paas = achha; diagonal = random. Curve threshold-independent picture deta hai ki model positives ko negatives se kitna achha alag karta hai.
:::

::: card
@q ROC-AUC ka probabilistic matlab kya hai?
@a AUC = probability ki ek random positive ka score ek random negative ke score se zyada hai; tie ko 0.5. Isliye pair counting (wins / (P × N)) aur ROC ke neeche ka trapezoid area same number dete hain, bashart ties ek saath (diagonal step) process hon. 0.5 = random, 1.0 = perfect ranking.
:::

::: card
@q AUC ko efficiently kaise compute karoge?
@a Pair counting O(P × N) hai. Behtar: scores sort karo (O(n log n)), har row ka rank do (ties ko average rank), phir AUC = (positives ke ranks ka sum − P(P+1)/2) / (P × N). Ye Mann-Whitney U statistic hai. Ya sorted order pe ROC points banake trapezoids jodo, tied scores ek saath.
:::

::: card
@q ROC-AUC vs PR-AUC: imbalanced data pe kaunsa?
@a ROC-AUC prevalence se lagbhag independent hai (FPR ka denominator saare negatives), toh rare positives pe bhi high dikhta hai jabki alerts mein zyaadatar false alarms hon. PR curve precision dikhata hai, jo prevalence ke saath girta hai; random AP = positives ka share. Rare positives (fraud, defects) aur top-results ki quality ke liye PR-AUC/average precision; alag datasets ke beech ranking compare karne ke liye ROC-AUC.
:::

::: card
@q Average precision kaise compute hota hai?
@a Scores high se low sort karo; har asli positive pe us rank tak ki precision note karo; un sabka sum saare positives ki ginti se divide. Equivalent: Σ (R_k − R_{k−1}) × P_k. Ye PR curve ke neeche ka step-wise area hai. Trapezoid interpolation PR curve pe optimistic ho sakta hai, isliye standard step-wise hai.
:::

::: card
@q Log loss kya hai aur kab use karte ho?
@a Log loss (binary cross-entropy) = −mean[y ln p + (1 − y) ln(1 − p)]. Ye probability ko directly judge karta hai: confident galti bahut mehengi (−ln 0.01 = 4.6, p = 0 pe infinite, isliye clipping). Classifiers isi ko train mein minimise karte hain. Jab probability khud business maths mein jaaye (bidding, expected cost), tab log loss aur calibration dekho; sirf ranking chahiye toh AUC.
:::

::: card
@q Calibration kya hai aur kaise naapte ho?
@a Calibrated model ke 0.8 wale predictions mein lagbhag 80% positive hote hain. Naapne ke liye reliability table/diagram: predictions ko bins mein, har bin mein avg predicted vs observed rate. ECE = bins pe |avg predicted − observed| ka size-weighted average. Brier score aur log loss bhi probability quality pakadte hain.
:::

::: card
@q Achha AUC, phir bhi probabilities galat: kaise, aur fix kya?
@a AUC sirf order dekhta hai; koi bhi monotonic transform (jaise p³) AUC same rakhta hai par probabilities bigaad deta hai (demo: same AUC 0.8385, ECE 0.0136 vs 0.2484). Reasons: negative downsampling ya class weights, overconfident deep models, prevalence shift. Fix: alag calibration set pe Platt scaling (monotonic, AUC same), isotonic regression, ya histogram binning (ties se AUC gir sakta hai); production mein calibration monitor.
:::

::: card
@q MAE, MSE aur RMSE mein kaise chunoge?
@a MAE: har unit galti barabar, outliers ka asar linear, median ki taraf. MSE/RMSE: errors square, bade misses haavi, mean ki taraf; RMSE label ki unit mein. Demo mein ek 70 ka miss: MAE 2x, RMSE 3.5x. Agar bada miss disproportionately bura hai (stock-out, SLA) toh RMSE, warna MAE.
:::

::: card
@q R² kya hai aur iske jaal kya hain?
@a R² = 1 − SSE/SST: model ka error "sabke liye mean bolo" baseline ke saamne. 1 perfect, 0 = baseline jitna, negative = baseline se bhi bura (test data pe ho sakta hai). Jaal: R² actuals ke spread pe depend karta hai, toh extreme values R² badha deti hain bina model sudhre; alag datasets ke beech compare mat karo, MAE/RMSE bhi dekho.
:::

::: card
@q MAPE kyun khatarnaak hai, aur alternative?
@a Small actuals pe phat jaata hai (2 actual, 10 forecast = 400%), zero pe undefined, aur asymmetric hai (over-forecast ko zyada sazaa), toh MAPE optimise karne wala model under-forecast karta hai. Alternative: WAPE = Σ|e| / Σ|y| (total error / total volume), ya MAE, ya asli business costs.
:::

::: card
@q MRR, MAP aur nDCG mein farak?
@a MRR: sirf pehle relevant result ki rank (1/rank ka mean); jab pehla result hi maayne rakhe. MAP: har relevant result ki position pe precision ka average, phir queries pe mean; binary relevance, poori list. nDCG: graded relevance (bought > clicked) aur log₂(i + 1) position discount, ideal order se normalize, 0 se 1. Recsys/search mein graded feedback ho toh nDCG.
:::

::: card
@q Multi-class mein macro, micro aur weighted averaging mein farak?
@a Macro: har class ka metric, phir simple mean; har class barabar, rare classes dikhti hain. Weighted: class size se weighted mean. Micro: saare TP/FP/FN pool karke ek metric; single-label multi-class mein micro F1 = accuracy, badi class haavi. Demo: micro 0.87, macro 0.62, kyunki account class ka F1 0.25 tha.
:::

::: card
@q Offline metric badha par business metric nahi: kyun ho sakta hai?
@a Improvement galat slice pe hua (high-value cases pe gira); AUC curve ke us hisse mein sudhra jahan operating point nahi hai; offline data purane model ke bias wala hai (position bias, feedback loops); proxy galat hai (clicks badhe, purchases nahi); ya system effect (latency) ne conversion gira di. Isliye offline metric filter hai, faisla online A/B with guardrails.
:::

::: quiz
@q 20 transactions mein 6 fraud hain. Threshold 0.5 pe model ne 9 flag kiye, jinmein 5 fraud the. Precision aur recall kya hain?
@options
- Precision 5/6, recall 5/9
- Precision 5/9, recall 5/6
- Precision 5/20, recall 5/9
- Precision 9/20, recall 5/6
@answer 2
@explain Precision ka denominator predicted positive (9 flagged): 5/9 = 0.556. Recall ka denominator actual positive (6 frauds): 5/6 = 0.833.
:::

::: quiz
@q Ek model ke saare scores ko `score³` se replace kar diya. ROC-AUC ka kya hoga?
@options
- Badh jaayega kyunki scores zyada spread hain
- Ghat jaayega kyunki scores chhote ho gaye
- Bilkul same rahega, kyunki AUC sirf scores ka order dekhta hai
- 0.5 ho jaayega
@answer 3
@explain Cube strictly increasing hai, toh har positive-negative pair ka order same rehta hai, aur AUC = pair jeetne ki probability. Calibration aur log loss zaroor badal sakte hain.
:::

::: quiz
@q AUC pair counting se nikaal rahe ho. Ek positive aur ek negative ka score barabar (0.70) hai. Us pair ko kaise ginoge?
@options
- 0.5 jeet
- 1 jeet
- 0 jeet
- Pair ko gino hi mat
@answer 1
@explain Tie ko aadha ginte hain. Isse pair counting ROC trapezoid ke barabar aata hai, jahan tied scores ek saath move karke diagonal step banate hain. Tie ko 1 ginoge toh AUC upar khisak jaayega aur 0 ginoge toh neeche, jaise trapezoid mein tied rows ko ek-ek karke (positive pehle ya negative pehle) process karne pe hota.
:::

::: quiz
@q Same model ko 50% positive data aur 1% positive data pe evaluate kiya. Kya expect karoge?
@options
- ROC-AUC aur average precision dono bahut girenge
- Dono lagbhag same rahenge
- ROC-AUC bahut girega, average precision same rahega
- ROC-AUC lagbhag same, average precision kaafi girega
@answer 4
@explain ROC-AUC positives aur negatives ko alag normalize karta hai, toh prevalence se lagbhag independent hai (demo: 0.90 vs 0.94, noise). Precision prevalence ke saath girti hai: AP 0.91 se 0.40, aur random AP = positive share.
:::

::: quiz
@q Missed fraud ka cost ₹2,000 aur false alarm ka ₹150 hai. Model calibrated probabilities deta hai. Kis probability ke upar flag karna expected cost minimise karta hai?
@options
- 0.5
- Lagbhag 0.07
- Lagbhag 0.93
- 0.15
@answer 2
@explain Flag karna tab sasta hai jab p × C_FN > (1 − p) × C_FP, yaani p > C_FP / (C_FP + C_FN) = 150 / 2150 ≈ 0.0698. Review sasta hai, toh thoda bhi fraud chance ho toh review karwao.
:::

::: quiz
@q Do models ki accuracy aur ROC-AUC same hain. Ek model ne ek asli positive ko 0.0001 probability di, doosre ne kahin bhi itni extreme galti nahi ki. Kaunsa metric farak pakdega?
@options
- Log loss
- Precision
- Recall at threshold 0.5
- ROC-AUC
@answer 1
@explain Log loss confident galti ko bhaari sazaa deta hai: −ln(0.0001) = 9.21. Agar ranking aur threshold decisions same hain toh accuracy, AUC, precision, recall farak nahi dikhaayenge.
:::

::: quiz
@q CTR model ko negatives 10x downsample karke train kiya, aur raw predicted probabilities seedha ad bidding mein use ho rahi hain. Sabse badi problem kya hai?
@options
- AUC kam ho gaya hoga
- Model ki ranking ulti ho gayi hogi
- Predicted CTR systematically zyada hogi (miscalibration), toh bids zyada lagengi
- Koi problem nahi, downsampling se sirf training tez hoti hai
@answer 3
@explain Training mein positive rate asli se ~10x tha, toh probabilities upar khiski hain. Ranking (AUC) lagbhag same rehti hai, isliye offline AUC check se pakda nahi jaata. Fix: sampling-rate correction ya recalibration, aur predicted vs observed CTR monitor.
:::

::: quiz
@q Forecast ke ek row mein actual 2 tha aur forecast 10. Baaki 7 rows pe chhoti galtiyan hain. Kaunsa metric is ek row se sabse zyada bigdega?
@options
- MAE
- RMSE
- WAPE
- MAPE
@answer 4
@explain Us row ka absolute percentage error |10 − 2| / 2 = 400% hai, toh MAPE 6.8% se 55.8% pe pahunch gaya. MAE aur RMSE mein 8 orders ki galti chhoti hai, aur WAPE total volume se divide karta hai (7.6%).
:::

::: quiz
@q 3-class ticket classifier: billing (80 tickets) F1 0.93, delivery (15) F1 0.69, account (5) F1 0.25. Single-label setting mein micro F1 kiske barabar hoga?
@options
- Macro F1
- Accuracy
- Account class ka F1
- Weighted F1
@answer 2
@explain Single-label multi-class mein har galti ek class ka FP aur doosri ka FN hai, toh pooled precision = pooled recall = accuracy (demo: 0.87). Macro (0.62) chhoti class ki kamzori dikhata hai, micro use chhupa deta hai.
:::

::: quiz
@q Recommendations ke liye user ka feedback graded hai (bought > clicked > ignored), aur upar ki positions zyada maayne rakhti hain. Kaunsa offline metric sabse fit hai?
@options
- Accuracy
- Recall@k
- nDCG@k
- MRR
@answer 3
@explain nDCG graded relevance aur log₂(i + 1) position discount dono leta hai, aur ideal order se normalize hota hai. Recall@k position aur grade ignore karta hai; MRR sirf pehla relevant item dekhta hai.
:::
