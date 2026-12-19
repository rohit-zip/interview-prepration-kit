# Classic models in brief

[ml-01](#/topic/ml-01) mein dekha ki "learning" ka matlab hai data se ek function fit karna, aur [ml-02](#/topic/ml-02) mein ki us function ko naapte kaise hain. Ab sawaal: **function kaunsa?** Is chapter mein woh classic models hain jo har ML screen mein aate hain: linear regression, logistic regression, kNN, Naive Bayes, decision trees, random forests, gradient boosting, k-means, PCA, aur SVM ek paragraph mein. Interview mein teen tarah se poochte hain: "isko explain karo" (intuition + formula), "isko scratch se likho" (k-means, logistic regression, kNN sabse common), aur "kya galat ho sakta hai" (scaling bhool gaye, tree overfit ho gaya, k-means galat local minimum mein atak gaya). Har model ke liye hum yahi teen cheezein karenge: ek chhote numeric example se formula, ek plain-JDK `java run` demo jo tum IntelliJ mein paste karke chala sako, aur traps.

Gradient descent aur backprop ki poori kahani [ml-04](#/topic/ml-04) ki hai; yahan hum GD sirf use karenge (linear aur logistic regression ke liye) aur wahan link karenge. Train/validation/test, leakage, bias-variance aur regularization [ml-01](#/topic/ml-01) mein hain; precision/recall/AUC [ml-02](#/topic/ml-02) mein. Saare programs fixed seed (`new Random(42)`) aur `StrictMath` use karte hain, toh output har machine pe same aayega.

## Pehle ek naksha

| Model | Kaam | Ek line mein idea | Scaling chahiye? |
|---|---|---|---|
| Linear regression | Number predict (regression) | Seedhi line / plane jo squared error kam kare | GD ke liye haan, closed form ke liye nahi |
| Logistic regression | Class predict (probability) | Linear score → sigmoid → probability | Haan (GD aur regularization ke liye) |
| kNN | Dono | Sabse paas wale k examples ka vote / average | **Bilkul haan** |
| Naive Bayes | Classification (text) | Bayes rule + "features independent hain" ka jhooth | Nahi (counts pe chalta hai) |
| Decision tree | Dono | If-else sawaalon ka ped, impurity kam karte hue | Nahi |
| Random forest | Dono | Bahut saare deep trees, alag data + alag features, vote | Nahi |
| Gradient boosting | Dono | Chhote trees ek ke baad ek, har naya pichhli galti theek kare | Nahi |
| k-means | Clustering (unsupervised) | k centres, har point nearest centre ka, centre = mean | **Haan** |
| PCA | Dimensionality reduction | Data jis direction mein sabse zyada phaila hai, wahi axis | **Haan** |

Is table ka "scaling" column interview mein bahut kaam aata hai: jo model **distance** ya **gradient** pe chalta hai usse scaling chahiye, jo model **thresholds** (trees) pe chalta hai usse nahi.

## Linear regression: seedhi line fit karna

Problem: flat ka size (sau sq ft mein) diya hai, price (lakh mein) predict karna hai. Model sabse simple: `ŷ = w·x + b`. Sawaal sirf itna hai ki `w` (slope) aur `b` (intercept) kaun se lein. Jawab: woh jo **mean squared error** sabse kam karein:

```
MSE(w, b) = (1/n) Σ (w·xᵢ + b − yᵢ)²
```

Squared kyun? Do wajah: bada error zyada saza paata hai (10 ka error 1 ke error se 100 guna bura), aur square ka derivative saaf nikalta hai, toh minimum ka formula mil jaata hai.

### Closed form: ek feature wala formula

Ek feature ke liye MSE ko `w` aur `b` dono se differentiate karke zero rakho, toh ye nikalta hai:

```
w = Σ (xᵢ − x̄)(yᵢ − ȳ) / Σ (xᵢ − x̄)²        (covariance / variance)
b = ȳ − w·x̄                                   (line hamesha (x̄, ȳ) se guzarti hai)
```

Chhe flats ka data: `x = 5, 7, 8, 10, 12, 15` aur `y = 31, 40, 46, 55, 63, 80`. Haath se: `x̄ = 57/6 = 9.5`, `ȳ = 315/6 = 52.5`. Numerator 316.5, denominator 65.5, toh `w = 4.8321` (har 100 sq ft pe ~4.83 lakh), aur `b = 52.5 − 4.8321 × 9.5 = 6.5954`.

Kai features ho toh same cheez matrix mein: **normal equation** `w = (XᵀX)⁻¹ Xᵀ y` (X mein ek column 1s ka, bias ke liye). Ye exact jawab deta hai, par `XᵀX` ko invert karna features ki sankhya `d` mein O(d³) hai, aur agar do features lagbhag same hain (multicollinearity) toh `XᵀX` almost singular hota hai aur weights pagal ho jaate hain. Isliye bade problems mein gradient descent, aur collinear features mein Ridge (L2) regularization ([ml-01](#/topic/ml-01)).

### Gradient descent version

Formula ke bina bhi minimum tak pahunch sakte ho: MSE ka gradient nikalo aur ulti disha mein chhota kadam lo.

```
∂MSE/∂w = (2/n) Σ (w·xᵢ + b − yᵢ) · xᵢ
∂MSE/∂b = (2/n) Σ (w·xᵢ + b − yᵢ)
w ← w − lr · ∂MSE/∂w,   b ← b − lr · ∂MSE/∂b
```

Ye update rule kahan se aata hai, learning rate kaise chunein, batch vs mini-batch: sab [ml-04](#/topic/ml-04) mein. Yahan dekho ki closed form aur GD same jawab dete hain, aur ek chhoti si cheez (feature scaling) GD ko kaise todti ya bachaati hai:

```java run
import java.util.*;

public class Main {
    static String f(double x) { return String.format(Locale.ROOT, "%.4f", x); }

    static double mse(double[] x, double[] y, double w, double b) {
        double s = 0;
        for (int i = 0; i < x.length; i++) { double e = w * x[i] + b - y[i]; s += e * e; }
        return s / x.length;
    }

    // Batch gradient descent on MSE for y ~ w*x + b. Returns {w, b}.
    static double[] gradientDescent(double[] x, double[] y, double lr, int epochs, boolean log) {
        int n = x.length;
        double w = 0, b = 0;
        for (int epoch = 1; epoch <= epochs; epoch++) {
            double dw = 0, db = 0;
            for (int i = 0; i < n; i++) {
                double err = w * x[i] + b - y[i];
                dw += 2 * err * x[i] / n;          // d(MSE)/dw
                db += 2 * err / n;                 // d(MSE)/db
            }
            w -= lr * dw;
            b -= lr * db;
            if (log && (epoch == 1 || epoch == 10 || epoch == 50 || epoch == epochs))
                System.out.printf("  epoch %3d: w = %s, b = %s, MSE = %s%n", epoch, f(w), f(b), f(mse(x, y, w, b)));
        }
        return new double[] {w, b};
    }

    public static void main(String[] args) {
        // Flat size (hundreds of sq ft) -> price (lakh rupees). Six hand-made rows.
        double[] x = {5, 7, 8, 10, 12, 15};
        double[] y = {31, 40, 46, 55, 63, 80};
        int n = x.length;

        // 1) Closed form for one feature: w = sum((x-mx)(y-my)) / sum((x-mx)^2), b = my - w*mx
        double mx = 0, my = 0;
        for (int i = 0; i < n; i++) { mx += x[i]; my += y[i]; }
        mx /= n; my /= n;
        double sxy = 0, sxx = 0;
        for (int i = 0; i < n; i++) { sxy += (x[i] - mx) * (y[i] - my); sxx += (x[i] - mx) * (x[i] - mx); }
        double w = sxy / sxx, b = my - w * mx;
        System.out.println("mean x = " + f(mx) + ", mean y = " + f(my));
        System.out.println("sum (x-mx)(y-my) = " + f(sxy) + ", sum (x-mx)^2 = " + f(sxx));
        System.out.println("closed form : w = " + f(w) + ", b = " + f(b) + ", MSE = " + f(mse(x, y, w, b)));
        System.out.println("predict x = 11 -> " + f(w * 11 + b) + " lakh");

        // 2) Gradient descent on the raw feature: lr = 0.01 is already too big
        System.out.println();
        System.out.println("GD on raw x, lr = 0.01:");
        gradientDescent(x, y, 0.01, 50, true);

        // 3) Standardise x first (z = (x - mean) / std), then GD is calm with a much bigger lr
        double sd = StrictMath.sqrt(sxx / n);
        double[] z = new double[n];
        for (int i = 0; i < n; i++) z[i] = (x[i] - mx) / sd;
        System.out.println();
        System.out.println("GD on standardised x (std = " + f(sd) + "), lr = 0.1:");
        double[] wb = gradientDescent(z, y, 0.1, 100, true);
        double wRaw = wb[0] / sd, bRaw = wb[1] - wRaw * mx;   // map back to the raw scale
        System.out.println("mapped back : w = " + f(wRaw) + ", b = " + f(bRaw));
    }
}
```

```output
mean x = 9.5000, mean y = 52.5000
sum (x-mx)(y-my) = 316.5000, sum (x-mx)^2 = 65.5000
closed form : w = 4.8321, b = 6.5954, MSE = 0.6921
predict x = 11 -> 59.7481 lakh

GD on raw x, lr = 0.01:
  epoch   1: w = 11.0300, b = 1.0500, MSE = 3264.6720
  epoch  10: w = -2.6998, b = -0.1237, MSE = 6746.5064
  epoch  50: w = -35.3284, b = -2.6974, MSE = 170346.1388

GD on standardised x (std = 3.3040), lr = 0.1:
  epoch   1: w = 3.1931, b = 10.5000, MSE = 1927.8225
  epoch  10: w = 14.2511, b = 46.8629, MSE = 35.4082
  epoch  50: w = 15.9651, b = 52.4993, MSE = 0.6921
  epoch 100: w = 15.9653, b = 52.5000, MSE = 0.6921
mapped back : w = 4.8321, b = 6.5954
```

Output padho:

- **Closed form** ne seedha `w = 4.8321, b = 6.5954` diya, MSE 0.6921. Ye "best possible line" hai is data pe; isse kam MSE koi line nahi de sakti.
- **Raw x pe GD, lr 0.01**: pehle hi epoch mein `w = 11.03` (overshoot), aur epoch 50 tak MSE 170346. Ye **divergence** hai. Wajah: x ki values 5 se 15 hain, toh `w` wala gradient bada aata hai aur 0.01 ka kadam bhi zyada pad jaata hai. (MSE ka curvature `w` ki disha mein `2·mean(x²) ≈ 202` hai, aur Hessian ka sabse bada eigenvalue ≈ 204; stable rehne ke liye lr `2/204 ≈ 0.0098` se kam chahiye.)
- **Standardised x** (`z = (x − mean)/std`) pe lr 0.1 aaram se chala: epoch 50 tak MSE 0.6921, closed form jitna. Wapas raw scale pe map kiya toh same `w = 4.8321, b = 6.5954`.
- Seekh: GD wale har model (linear, logistic, neural nets) mein features ko scale karo. Bina scaling ke ya toh lr itna chhota rakhna padta hai ki training rengti hai, ya training phat jaati hai.

::: tip
Standardise karte waqt mean aur std **sirf train data** se nikalo, aur wahi numbers validation/test aur production pe lagao. Poore data pe fit kiya toh test ki jaankari train mein ghus gayi: ye [ml-01](#/topic/ml-01) wala preprocessing leakage hai.
:::

### Linear regression kab dhoka deta hai

- **Non-linear rishta**: price size ke saath curve mein badhta hai toh seedhi line systematic galti karegi (underfitting). Fix: features banao (`x²`, `log x`) ya tree model lo.
- **Outliers**: squared loss ek bade outlier ko bahut wazan deta hai; ek galat entry (`55` ki jagah `550`) poori line ghuma degi. Fix: data saaf karo, ya MAE/Huber loss.
- **Collinear features**: "area in sq ft" aur "area in sq m" dono daal diye toh weights unstable (ek +500, doosra −5000). Prediction theek, interpretation bekaar. Fix: ek hatao ya Ridge.
- **Extrapolation**: 5–15 ke data pe 50 ka prediction sirf line ko aage kheenchna hai; data ne us range ke baare mein kuch nahi bataya.

::: interview
"Linear regression mein closed form kab use karoge aur gradient descent kab?" Strong answer: "Features kam hain (kuch sau tak) aur data memory mein aata hai toh normal equation `(XᵀX)⁻¹Xᵀy`, ek shot mein exact, par O(d³) aur collinear features pe numerically unstable, toh practice mein QR/SVD-based solver ya Ridge. Features bahut zyada hain ya data stream mein aata hai toh gradient descent ya mini-batch SGD, aur tab features ko standardise karna zaroori hai, warna learning rate ya toh diverge karega ya training bahut slow hogi."
:::

## Logistic regression: probability wala classifier

Ab output ek number nahi, haan/na hai: candidate round clear karega ya nahi. Linear score `z = w·x + b` koi bhi number ho sakta hai (−∞ se +∞), par probability 0 aur 1 ke beech chahiye. Usko **sigmoid** se dabao:

```
σ(z) = 1 / (1 + e^(−z))         σ(0) = 0.5,  σ(2) ≈ 0.88,  σ(−2) ≈ 0.12
p = P(y = 1 | x) = σ(w·x + b)
```

`p ≥ 0.5` ka matlab `z ≥ 0`, toh **decision boundary** `w·x + b = 0` ek seedhi line (ya plane) hai. Logistic regression non-linear dikhta hai par **linear classifier** hai.

### Loss: log loss, MSE nahi

Har example pe **log loss** (binary cross-entropy):

```
L = −[ y·ln(p) + (1 − y)·ln(1 − p) ]
```

`y = 1` aur `p = 0.9` → `−ln 0.9 = 0.105`, chhota. `y = 1` aur `p = 0.01` → `−ln 0.01 = 4.6`, bahut bada: "confident aur galat" ko bhari saza. MSE kyun nahi? Sigmoid ke saath MSE ka loss surface convex nahi rehta, aur jab model bahut galat ho (p ≈ 0 jabki y = 1) tab MSE ka gradient sigmoid ki saturation ki wajah se almost zero hota hai, toh model seekhna band kar deta hai. Log loss convex hai, aur sabse badi baat, uska gradient bahut saaf hai:

```
∂L/∂z = p − y            (sigmoid ka derivative aur log ka derivative cancel ho jaate hain)
∂L/∂wⱼ = (p − y) · xⱼ,    ∂L/∂b = p − y
```

Matlab har weight ka update = "kitna galat tha" × "ye feature kitna on tha". Poori derivation (chain rule ke saath) [ml-04](#/topic/ml-04) ke backprop section mein hai; wahan yahi `p − y` softmax ke liye bhi nikalta hai.

### Scratch se: interview version

Dus candidates: practice hours per week aur mock interviews; label = round clear hua ya nahi. Data jaan-boojh ke perfectly separable nahi hai (asli data kabhi nahi hota):

```java run
import java.util.*;

public class Main {
    static String f(double x) { return String.format(Locale.ROOT, "%.4f", Math.abs(x) < 5e-5 ? 0.0 : x); }   // avoid printing -0.0000

    static double sigmoid(double z) { return 1.0 / (1.0 + StrictMath.exp(-z)); }

    // Logistic regression trained with batch gradient descent on log loss
    static class LogisticRegression {
        final double[] w;
        double b;
        LogisticRegression(int features) { w = new double[features]; }

        double predictProba(double[] x) {
            double z = b;
            for (int j = 0; j < w.length; j++) z += w[j] * x[j];
            return sigmoid(z);
        }

        double logLoss(double[][] X, int[] y) {
            double s = 0;
            for (int i = 0; i < X.length; i++) {
                double p = predictProba(X[i]);
                s += -(y[i] * StrictMath.log(p) + (1 - y[i]) * StrictMath.log(1 - p));
            }
            return s / X.length;
        }

        void fit(double[][] X, int[] y, double lr, int epochs, int[] logAt) {
            int n = X.length;
            for (int epoch = 1; epoch <= epochs; epoch++) {
                double[] dw = new double[w.length];
                double db = 0;
                for (int i = 0; i < n; i++) {
                    double err = predictProba(X[i]) - y[i];      // the famous (p - y)
                    for (int j = 0; j < w.length; j++) dw[j] += err * X[i][j] / n;
                    db += err / n;
                }
                for (int j = 0; j < w.length; j++) w[j] -= lr * dw[j];
                b -= lr * db;
                if (Arrays.binarySearch(logAt, epoch) >= 0)
                    System.out.printf("epoch %4d: loss = %s, w = [%s, %s], b = %s%n", epoch, f(logLoss(X, y)), f(w[0]), f(w[1]), f(b));
            }
        }
    }

    public static void main(String[] args) {
        // Features: practice hours per week, mock interviews done. Label: cleared the round (1) or not (0).
        double[][] X = {{1, 0}, {2, 1}, {3, 0}, {4, 2}, {5, 1}, {6, 3}, {7, 2}, {8, 4}, {3, 3}, {9, 1}};
        int[] y      = {   0,      0,      0,      0,      1,      1,      1,      1,      1,      0};

        LogisticRegression model = new LogisticRegression(2);
        System.out.println("epoch    0: loss = " + f(model.logLoss(X, y)) + "  (all p = 0.5, loss = ln 2)");
        model.fit(X, y, 0.1, 5000, new int[] {1, 10, 100, 1000, 5000});

        System.out.println();
        int correct = 0;
        for (int i = 0; i < X.length; i++) {
            double p = model.predictProba(X[i]);
            int pred = p >= 0.5 ? 1 : 0;
            if (pred == y[i]) correct++;
            System.out.printf("x = [%.0f, %.0f]  y = %d  p = %s  pred = %d%s%n", X[i][0], X[i][1], y[i], f(p), pred,
                    pred == y[i] ? "" : "  <- wrong");
        }
        System.out.println("train accuracy = " + correct + "/" + X.length);
    }
}
```

```output
epoch    0: loss = 0.6931  (all p = 0.5, loss = ln 2)
epoch    1: loss = 0.6635, w = [0.0500, 0.0450], b = 0.0000
epoch   10: loss = 0.6076, w = [0.0091, 0.2495], b = -0.0823
epoch  100: loss = 0.4617, w = [-0.1102, 1.0278], b = -0.8102
epoch 1000: loss = 0.3658, w = [0.1138, 1.6878], b = -3.2503
epoch 5000: loss = 0.3610, w = [0.1951, 1.9346], b = -4.1559

x = [1, 0]  y = 0  p = 0.0187  pred = 0
x = [2, 1]  y = 0  p = 0.1381  pred = 0
x = [3, 0]  y = 0  p = 0.0274  pred = 0
x = [4, 2]  y = 0  p = 0.6210  pred = 1  <- wrong
x = [5, 1]  y = 1  p = 0.2234  pred = 0  <- wrong
x = [6, 3]  y = 1  p = 0.9437  pred = 1
x = [7, 2]  y = 1  p = 0.7463  pred = 1
x = [8, 4]  y = 1  p = 0.9942  pred = 1
x = [3, 3]  y = 1  p = 0.9032  pred = 1
x = [9, 1]  y = 0  p = 0.3858  pred = 0
train accuracy = 8/10
```

Kya dikha:

- Shuru mein saare weights 0, toh har `p = 0.5` aur loss `ln 2 = 0.6931`. Ye "kuch nahi jaanta" wala baseline hai: koi bhi binary classifier jo 0.6931 se upar hai, coin toss se bhi bura hai.
- Loss 5000 epochs mein 0.3610 tak gira. Mock interviews ka weight (1.9346) hours (0.1951) se kaafi bada hai: is toy data mein mocks zyada "bolte" hain. Weight ka matlab: ek extra mock se **log-odds** `ln(p/(1−p))` 1.93 badhta hai, yaani odds `e^1.93 ≈ 6.9` guna. Ye interpretability logistic regression ki badi khoobi hai (aur ye tabhi saaf hai jab features scaled/comparable hon).
- Train accuracy 8/10. `[4, 2]` (p 0.6210) aur `[5, 1]` (p 0.2234) galat: ek linear boundary is data ko poora nahi baant sakti. Zyada epochs se ye theek nahi hoga.
- Threshold 0.5 ek default hai, law nahi. False negative mehenga hai toh threshold neeche lao; kaise chunte hain woh [ml-02](#/topic/ml-02) mein hai.

::: warn
Agar data **perfectly separable** ho, toh bina regularization ke logistic regression ke weights hamesha badhte rehte hain: loss 0 ki taraf jaata hai par kabhi pahunchta nahi, kyunki `p` ko 1 banane ke liye `z = ∞` chahiye. Probabilities 0.9999 jaisi over-confident ho jaati hain. Isliye libraries default mein L2 regularization lagati hain ([ml-01](#/topic/ml-01)).
:::

### Multi-class aur kuch practical baatein

- **Multi-class**: har class ka apna score `zₖ = wₖ·x + bₖ`, phir sigmoid ki jagah **softmax** `pₖ = e^(zₖ) / Σ e^(zⱼ)`, loss = cross-entropy, aur gradient phir se `p − y` (y one-hot). Ye wahi cheez hai jo neural net ki aakhri layer karti hai ([ml-04](#/topic/ml-04)).
- **Probabilities ka matlab**: logistic regression log loss pe train hota hai, isliye uske probabilities aksar kaafi achhe calibrated hote hain; boosted trees aur neural nets ke kam. Calibration [ml-02](#/topic/ml-02) mein.
- **Baseline ka king**: CTR prediction, fraud, credit scoring jaise kaamon mein ek achhe features wala logistic regression aaj bhi pehla model hota hai: sasta, tez, explainable, aur har complex model ko isse beat karke dikhana padta hai.

## kNN: padosi se poocho

**k-Nearest Neighbours** mein "training" kuch nahi hai: saara data yaad rakho. Prediction ke waqt naye point ke liye sabse paas wale `k` training points dhoondho; classification mein unka majority vote, regression mein unka average. Bas.

Teen decisions:

1. **Distance**: Euclidean (`√Σ(aᵢ − bᵢ)²`) default; Manhattan (`Σ|aᵢ − bᵢ|`) outliers pe narm; text/embeddings pe cosine ([aie-04](#/topic/aie-04)).
2. **k**: `k = 1` har training point ko yaad karta hai, noise bhi (high variance, overfit). Bahut bada `k` sab kuch smooth kar deta hai, chhoti class ki awaaz dab jaati hai (high bias). `k` validation pe chuno ([ml-01](#/topic/ml-01)); binary mein odd `k` rakhne se tie nahi hota.
3. **Scaling**: sabse zaroori, aur sabse zyada bhoola jaata hai. Dekho:

```java run
import java.util.*;

public class Main {
    record Row(String id, double age, double income, String label) {}
    record Neighbour(Row row, double dist) {}

    static double dist(double[] a, double[] b) {
        double s = 0;
        for (int i = 0; i < a.length; i++) s += (a[i] - b[i]) * (a[i] - b[i]);
        return StrictMath.sqrt(s);
    }

    // kNN: sort all training rows by distance, take k, majority vote (ties broken by the nearest neighbour)
    static String knn(List<Row> train, double[] q, int k, double[] mean, double[] sd, List<Neighbour> out) {
        List<Neighbour> all = new ArrayList<>();
        for (Row r : train) all.add(new Neighbour(r, dist(scale(new double[] {r.age(), r.income()}, mean, sd), scale(q, mean, sd))));
        all.sort(Comparator.comparingDouble(Neighbour::dist).thenComparing(nb -> nb.row().id()));
        Map<String, Integer> votes = new TreeMap<>();
        for (int i = 0; i < k; i++) votes.merge(all.get(i).row().label(), 1, Integer::sum);
        out.addAll(all.subList(0, k));
        int best = Collections.max(votes.values());
        for (Neighbour nb : all.subList(0, k)) if (votes.get(nb.row().label()) == best) return nb.row().label();
        throw new IllegalStateException();
    }

    static double[] scale(double[] v, double[] mean, double[] sd) {
        double[] o = new double[v.length];
        for (int i = 0; i < v.length; i++) o[i] = (v[i] - mean[i]) / sd[i];
        return o;
    }

    public static void main(String[] args) {
        // Will a user buy the premium plan? age in years, income in rupees per month
        List<Row> train = List.of(
                new Row("u1", 22, 41000, "no"),  new Row("u2", 24, 52000, "no"),
                new Row("u3", 26, 51500, "no"),  new Row("u4", 23, 50500, "no"),
                new Row("u5", 45, 49000, "yes"), new Row("u6", 50, 43000, "yes"),
                new Row("u7", 48, 58000, "yes"), new Row("u8", 41, 47000, "yes"),
                new Row("u9", 35, 90000, "yes"), new Row("u10", 29, 88000, "no"));
        double[] query = {46, 51000};

        double[] noScaleMean = {0, 0}, noScaleSd = {1, 1};
        double[] mean = new double[2], sd = new double[2];
        for (Row r : train) { mean[0] += r.age() / train.size(); mean[1] += r.income() / train.size(); }
        for (Row r : train) {
            sd[0] += (r.age() - mean[0]) * (r.age() - mean[0]) / train.size();
            sd[1] += (r.income() - mean[1]) * (r.income() - mean[1]) / train.size();
        }
        sd[0] = StrictMath.sqrt(sd[0]); sd[1] = StrictMath.sqrt(sd[1]);
        System.out.printf(Locale.ROOT, "age mean %.1f sd %.2f | income mean %.0f sd %.0f%n", mean[0], sd[0], mean[1], sd[1]);
        System.out.println("query: age 46, income 51000");

        for (int k : new int[] {1, 3, 5}) {
            List<Neighbour> raw = new ArrayList<>(), std = new ArrayList<>();
            String a = knn(train, query, k, noScaleMean, noScaleSd, raw);
            String b = knn(train, query, k, mean, sd, std);
            System.out.printf("k=%d raw      -> %-3s  neighbours %s%n", k, a, ids(raw));
            System.out.printf("k=%d scaled   -> %-3s  neighbours %s%n", k, b, ids(std));
        }
    }

    static String ids(List<Neighbour> nbs) {
        StringJoiner j = new StringJoiner(", ", "[", "]");
        for (Neighbour nb : nbs) j.add(nb.row().id() + String.format(Locale.ROOT, "(%.2f)", nb.dist()));
        return j.toString();
    }
}
```

```output
age mean 34.3 sd 10.37 | income mean 57000 sd 16627
query: age 46, income 51000
k=1 raw      -> no   neighbours [u3(500.40)]
k=1 scaled   -> yes  neighbours [u5(0.15)]
k=3 raw      -> no   neighbours [u3(500.40), u4(500.53), u2(1000.24)]
k=3 scaled   -> yes  neighbours [u5(0.15), u7(0.46), u8(0.54)]
k=5 raw      -> no   neighbours [u3(500.40), u4(500.53), u2(1000.24), u5(2000.00), u8(4000.00)]
k=5 scaled   -> yes  neighbours [u5(0.15), u7(0.46), u8(0.54), u6(0.62), u3(1.93)]
```

Yahan query user ki age 46 hai, income ₹51,000. Data mein saaf pattern hai: 40+ age wale premium lete hain (u5–u8), 20s wale nahi.

- **Raw** distance mein income rupees mein hai (sd ₹16,627) aur age saalon mein (sd 10.37). u4 (age 23) ka 23 saal ka age farak distance ko sirf 500.00 se 500.53 karta hai (`√(23² + 500²)`), jabki income ka ₹500 ka farak akela 500 hai. Toh nearest neighbour u3 (age 26!) aaya, sirf isliye ki uski income ₹51,500 hai. k = 1, 3, 5 teeno pe jawab "no", galat.
- **Scaled** (har feature ko `(x − mean)/sd`) pe dono features barabar bolte hain: neighbours u5, u7, u8 (sab 40+), jawab "yes".
- Ye bug production mein chupchaap hota hai: koi exception nahi, bas model "ajeeb" predict karta hai. kNN, k-means, SVM, PCA, aur regularized linear models, sab pe yahi lagta hai.

### kNN ki keemat aur limits

- **Training O(1), prediction O(n·d)** per query: har query pe poora data scan. Lakhon rows pe ye bahut slow hai, isliye production mein exact kNN ki jagah **approximate nearest neighbour** index (HNSW, IVF) lagta hai; woh poori kahani [aie-08](#/topic/aie-08) mein hai.
- **Curse of dimensionality**: dimensions badhne pe saare points ek doosre se lagbhag barabar door ho jaate hain, toh "nearest" ka matlab kamzor hota hai. Sau-do sau raw features pe kNN aksar bura; pehle PCA ya learned embeddings se dimensions kam karo.
- **Imbalanced data**: badi class har jagah majority mein hoti hai. Distance-weighted vote (`1/d`) thoda madad karta hai.

## Naive Bayes: spam filter ka purana dost

Bayes rule: `P(class | words) ∝ P(class) × P(words | class)`. Problem: `P(words | class)` poore sentence ke liye nikalna namumkin hai (har sentence naya hai). **Naive** assumption: class pata ho toh har word baaki words se independent hai, toh:

```
P(spam | w₁..wₙ) ∝ P(spam) × P(w₁|spam) × P(w₂|spam) × ... × P(wₙ|spam)
P(w | spam) = (spam mein w kitni baar aaya + α) / (spam ke total words + α · vocabulary size)
```

Assumption jhoothi hai ("free" aur "prize" saath aate hain), phir bhi classification ke liye kaafi achha chalta hai, kyunki humein sirf ye chahiye ki sahi class ka score bada ho, probability exact ho ya na ho. `α` (Laplace / add-one smoothing) kyun? Agar ek word kabhi ham mein nahi dikha toh `P(word | ham) = 0`, aur poora product 0 ho jaata hai, chahe baaki 50 words kuch bhi kahein. Dekho:

```java run
import java.util.*;

public class Main {
    // Multinomial Naive Bayes with add-alpha (Laplace) smoothing, scores in log space
    static class NaiveBayes {
        final double alpha;
        final Map<String, Integer> docsPerClass = new TreeMap<>();
        final Map<String, Map<String, Integer>> wordCounts = new TreeMap<>();
        final Map<String, Integer> totalWords = new TreeMap<>();
        final Set<String> vocab = new TreeSet<>();
        int docs;

        NaiveBayes(double alpha) { this.alpha = alpha; }

        void train(String text, String label) {
            docs++;
            docsPerClass.merge(label, 1, Integer::sum);
            for (String w : text.split(" ")) {
                wordCounts.computeIfAbsent(label, k -> new TreeMap<>()).merge(w, 1, Integer::sum);
                totalWords.merge(label, 1, Integer::sum);
                vocab.add(w);
            }
        }

        // log P(class) + sum over words of log P(word | class)
        Map<String, Double> logScores(String text) {
            Map<String, Double> out = new TreeMap<>();
            for (String c : docsPerClass.keySet()) {
                double s = StrictMath.log(docsPerClass.get(c) / (double) docs);
                for (String w : text.split(" ")) {
                    if (!vocab.contains(w)) continue;                       // unseen everywhere: skip
                    int count = wordCounts.get(c).getOrDefault(w, 0);
                    double p = (count + alpha) / (totalWords.get(c) + alpha * vocab.size());
                    s += StrictMath.log(p);                                 // log(0) = -Infinity when alpha = 0
                }
                out.put(c, s);
            }
            return out;
        }

        double spamProbability(String text) {
            Map<String, Double> s = logScores(text);
            double spam = s.get("spam"), ham = s.get("ham");
            double m = Math.max(spam, ham);                                 // log-sum-exp trick
            return StrictMath.exp(spam - m) / (StrictMath.exp(spam - m) + StrictMath.exp(ham - m));
        }
    }

    public static void main(String[] args) {
        String[][] data = {
            {"win cash prize now", "spam"},
            {"free cash offer claim now", "spam"},
            {"claim your free prize", "spam"},
            {"meeting moved to monday", "ham"},
            {"please review the design doc", "ham"},
            {"lunch at noon monday", "ham"}};
        String[] tests = {"free prize monday", "review cash offer doc", "monday design review"};

        for (double alpha : new double[] {1.0, 0.0}) {
            NaiveBayes nb = new NaiveBayes(alpha);
            for (String[] d : data) nb.train(d[0], d[1]);
            System.out.println("alpha = " + alpha + ", vocabulary = " + nb.vocab.size()
                    + ", words in spam = " + nb.totalWords.get("spam") + ", in ham = " + nb.totalWords.get("ham"));
            for (String t : tests) {
                Map<String, Double> s = nb.logScores(t);
                System.out.printf(Locale.ROOT, "  %-25s log spam %8.4f  log ham %8.4f  P(spam) = %.4f%n",
                        "\"" + t + "\"", s.get("spam"), s.get("ham"), nb.spamProbability(t));
            }
        }
    }
}
```

```output
alpha = 1.0, vocabulary = 20, words in spam = 13, in ham = 13
  "free prize monday"       log spam  -8.9854  log ham -10.0841  P(spam) = 0.7500
  "review cash offer doc"   log spam -12.8874  log ham -13.2929  P(spam) = 0.6000
  "monday design review"    log spam -11.1827  log ham  -8.6978  P(spam) = 0.0769
alpha = 0.0, vocabulary = 20, words in spam = 13, in ham = 13
  "free prize monday"       log spam -Infinity  log ham -Infinity  P(spam) = NaN
  "review cash offer doc"   log spam -Infinity  log ham -Infinity  P(spam) = NaN
  "monday design review"    log spam -Infinity  log ham  -7.6948  P(spam) = 0.0000
```

Haath se check karo, "free prize monday", α = 1. Vocabulary 20 words, spam mein 13 words, ham mein 13. Spam mein "free" 2 baar, "prize" 2 baar, "monday" 0 baar, toh `P(words | spam) = (3/33)(3/33)(1/33)`. Ham mein "free" 0, "prize" 0, "monday" 2, toh `(1/33)(1/33)(3/33)`. Priors dono 3/6. Ratio spam:ham = `9 : 3`, toh `P(spam) = 9/12 = 0.75`. Program ne bhi 0.7500 diya.

- **α = 0** pe pehle do messages ke dono scores `-Infinity` aur probability `NaN`: har class mein koi na koi word zero count wala tha. Teesre mein spam −∞ aur ham finite, toh `P(spam) = 0`: ek unseen word ne poora faisla kar diya. Isliye smoothing hamesha.
- Scores **log space** mein jodte hain, multiply nahi: 500 words ki chhoti probabilities ka product `double` ki range se neeche gir ke 0 ho jaata hai (underflow). Last mein probability chahiye toh log-sum-exp trick (max ghata ke `exp`), jo code mein hai.
- Naive Bayes ke probabilities aksar extreme hote hain (0.999 / 0.001), kyunki independence ka assumption same evidence ko kai baar gin leta hai. Ranking ke liye theek, calibrated probability ke liye nahi.

## Decision trees: if-else ka ped

Decision tree data ko baar-baar ek sawaal se do hisson mein todta hai: "tickets_last_30d ≤ 2.5?" Har split aisa chuna jaata hai ki dono hisse zyada "pure" hon (ek hi label zyada ho). Purity naapne ke do common tareeke, jahan `p` = ek node mein positive class ka fraction:

```
Gini     = 1 − Σ pₖ²              binary: 1 − p² − (1−p)²     (0 = pure, 0.5 = 50/50)
Entropy  = −Σ pₖ log₂ pₖ          binary: 0 = pure, 1 = 50/50
Split ka score = weighted average:  (n_left·G_left + n_right·G_right) / n
```

### Ek split haath se

Dus customers, do features (tenure in months, support tickets last 30 days), label churn. Root pe 5 churn, 5 nahi, toh Gini `1 − 0.25 − 0.25 = 0.5`. Candidate split "tickets ≤ 2.5": left mein 6 customers (1 churn), right mein 4 (sab churn).

- Left Gini = `1 − (1/6)² − (5/6)² = 1 − 1/36 − 25/36 = 10/36 = 0.2778`
- Right Gini = 0 (pure)
- Weighted = `(6 × 0.2778 + 4 × 0) / 10 = 0.1667`

Algorithm yahi har feature ki har possible threshold (do consecutive values ke beech ka midpoint) pe karta hai aur sabse kam weighted Gini wala split chunta hai, phir dono bachchon pe recursively wahi. Ye greedy hai: har step pe sabse achha split, poore ped ke liye best ki guarantee nahi.

```java run
import java.util.*;

public class Main {
    static final String[] FEATURES = {"tenure_months", "tickets_last_30d"};

    static String f(double x) { return String.format(Locale.ROOT, "%.4f", x); }

    static double gini(List<int[]> rows) {                 // row = {tenure, tickets, churn}
        if (rows.isEmpty()) return 0;
        double p = rows.stream().filter(r -> r[2] == 1).count() / (double) rows.size();
        return 1 - p * p - (1 - p) * (1 - p);
    }

    static double entropy(List<int[]> rows) {
        double p = rows.stream().filter(r -> r[2] == 1).count() / (double) rows.size();
        double h = 0;
        for (double q : new double[] {p, 1 - p}) if (q > 0) h -= q * StrictMath.log(q) / StrictMath.log(2);
        return h;
    }

    record Split(int feature, double threshold, double weightedGini) {}

    // Try every midpoint between consecutive distinct values of every feature; keep the lowest weighted Gini
    static Split bestSplit(List<int[]> rows, boolean print) {
        Split best = null;
        for (int ft = 0; ft < FEATURES.length; ft++) {
            final int fi = ft;
            int[] values = rows.stream().mapToInt(r -> r[fi]).distinct().sorted().toArray();
            for (int i = 0; i + 1 < values.length; i++) {
                double t = (values[i] + values[i + 1]) / 2.0;
                List<int[]> left = rows.stream().filter(r -> r[fi] <= t).toList();
                List<int[]> right = rows.stream().filter(r -> r[fi] > t).toList();
                double wg = (left.size() * gini(left) + right.size() * gini(right)) / rows.size();
                if (print) System.out.printf(Locale.ROOT, "  %-16s <= %5.1f : left %d (churn %d), right %d (churn %d), weighted gini %s%n",
                        FEATURES[fi], t, left.size(), churn(left), right.size(), churn(right), f(wg));
                if (best == null || wg < best.weightedGini() - 1e-12) best = new Split(fi, t, wg);
            }
        }
        return best;
    }

    static long churn(List<int[]> rows) { return rows.stream().filter(r -> r[2] == 1).count(); }

    // Tiny CART: split while the node is impure, has >= minRows rows and depth < maxDepth
    static void build(List<int[]> rows, int depth, int maxDepth, int minRows, String indent) {
        long c = churn(rows);
        if (c == 0 || c == rows.size() || depth == maxDepth || rows.size() < minRows) {
            System.out.printf("%sleaf: %s (churn %d of %d)%n", indent, c * 2 >= rows.size() ? "CHURN" : "STAY", c, rows.size());
            return;
        }
        Split s = bestSplit(rows, false);
        if (s.weightedGini() >= gini(rows)) {                 // no split helps
            System.out.printf("%sleaf: %s (churn %d of %d)%n", indent, c * 2 >= rows.size() ? "CHURN" : "STAY", c, rows.size());
            return;
        }
        List<int[]> left = rows.stream().filter(r -> r[s.feature()] <= s.threshold()).toList();
        List<int[]> right = rows.stream().filter(r -> r[s.feature()] > s.threshold()).toList();
        System.out.printf(Locale.ROOT, "%sif %s <= %.1f   (gini %s -> %s)%n", indent, FEATURES[s.feature()], s.threshold(), f(gini(rows)), f(s.weightedGini()));
        build(left, depth + 1, maxDepth, minRows, indent + "  ");
        System.out.printf(Locale.ROOT, "%selse%n", indent);
        build(right, depth + 1, maxDepth, minRows, indent + "  ");
    }

    public static void main(String[] args) {
        // {tenure in months, support tickets in the last 30 days, churned? 1/0}
        List<int[]> rows = List.of(
                new int[] {2, 3, 1}, new int[] {3, 0, 1}, new int[] {5, 4, 1}, new int[] {6, 1, 0},
                new int[] {12, 5, 1}, new int[] {14, 0, 0}, new int[] {20, 1, 0}, new int[] {24, 4, 1},
                new int[] {30, 0, 0}, new int[] {36, 2, 0});

        System.out.println("root: " + rows.size() + " rows, churn " + churn(rows) + ", gini " + f(gini(rows)) + ", entropy " + f(entropy(rows)));
        System.out.println("candidate splits:");
        Split best = bestSplit(rows, true);
        System.out.printf(Locale.ROOT, "best: %s <= %.1f, weighted gini %s%n%n", FEATURES[best.feature()], best.threshold(), f(best.weightedGini()));

        System.out.println("tree (max depth 2):");
        build(rows, 0, 2, 2, "  ");
    }
}
```

```output
root: 10 rows, churn 5, gini 0.5000, entropy 1.0000
candidate splits:
  tenure_months    <=   2.5 : left 1 (churn 1), right 9 (churn 4), weighted gini 0.4444
  tenure_months    <=   4.0 : left 2 (churn 2), right 8 (churn 3), weighted gini 0.3750
  tenure_months    <=   5.5 : left 3 (churn 3), right 7 (churn 2), weighted gini 0.2857
  tenure_months    <=   9.0 : left 4 (churn 3), right 6 (churn 2), weighted gini 0.4167
  tenure_months    <=  13.0 : left 5 (churn 4), right 5 (churn 1), weighted gini 0.3200
  tenure_months    <=  17.0 : left 6 (churn 4), right 4 (churn 1), weighted gini 0.4167
  tenure_months    <=  22.0 : left 7 (churn 4), right 3 (churn 1), weighted gini 0.4762
  tenure_months    <=  27.0 : left 8 (churn 5), right 2 (churn 0), weighted gini 0.3750
  tenure_months    <=  33.0 : left 9 (churn 5), right 1 (churn 0), weighted gini 0.4444
  tickets_last_30d <=   0.5 : left 3 (churn 1), right 7 (churn 4), weighted gini 0.4762
  tickets_last_30d <=   1.5 : left 5 (churn 1), right 5 (churn 4), weighted gini 0.3200
  tickets_last_30d <=   2.5 : left 6 (churn 1), right 4 (churn 4), weighted gini 0.1667
  tickets_last_30d <=   3.5 : left 7 (churn 2), right 3 (churn 3), weighted gini 0.2857
  tickets_last_30d <=   4.5 : left 9 (churn 4), right 1 (churn 1), weighted gini 0.4444
best: tickets_last_30d <= 2.5, weighted gini 0.1667

tree (max depth 2):
  if tickets_last_30d <= 2.5   (gini 0.5000 -> 0.1667)
    if tenure_months <= 4.5   (gini 0.2778 -> 0.0000)
      leaf: CHURN (churn 1 of 1)
    else
      leaf: STAY (churn 0 of 5)
  else
    leaf: CHURN (churn 4 of 4)
```

- Candidate list mein "tickets ≤ 2.5" 0.1667 ke saath jeeta; "tenure ≤ 5.5" (0.2857) doosre number pe. Matlab model ka pehla sawaal: "pichhle mahine 3 ya zyada tickets?" Haan toh churn (4 of 4).
- Left side (6 customers, 1 churn) phir se tenure pe tuta: naye customer (≤ 4.5 months) churn, purane stay. Depth 2 pe saare leaves pure.
- Ye ped pura **readable** hai: ek product manager ko dikha sakte ho. Ye trees ki badi khoobi hai.

### Trees kahan girte hain

- **Overfitting**: bina rok-tok ke tree tab tak todta hai jab tak har leaf pure na ho jaaye, chahe har leaf mein ek hi row ho. Train accuracy 100%, test pe bekaar. Rok: `max_depth`, `min_samples_leaf`, ya bada ped banake pruning. Ek akela deep tree **high variance** hai: data thoda badlo, ped bilkul alag.
- **Axis-aligned splits**: har split ek feature pe ek threshold, toh ek tirchhi boundary (`x₁ + x₂ > 10`) ko seedhiyon jaise bahut splits se approximate karna padta hai.
- **Extrapolation nahi**: regression tree ka prediction leaf ka average hai, toh training range ke bahar bhi wahi aakhri value. Time series trend pe tree "flat" ho jaata hai.
- **Scaling ki zaroorat nahi**: split sirf order dekhta hai (`≤ threshold`), toh rupees ho ya lakh, same ped. Missing values aur categorical features bhi kai implementations seedhe sambhaal leti hain.
- Regression tree mein Gini ki jagah split ka score = variance (squared error) kitna kam hua, aur leaf ka prediction = us leaf ke `y` ka mean. Aage boosting yahi use karta hai.

## Random forest: bahut saare ped, ek jungle

Ek deep tree ka problem variance hai. Ilaaj: **bahut saare** deep trees banao jo ek doosre se alag hon, aur unka average/vote lo. Average karne se variance girta hai, bias wahi rehta hai. Do tareekon se trees alag banate hain:

1. **Bagging** (bootstrap aggregating): har tree ko apna **bootstrap sample** do: `n` rows mein se `n` baar **replacement ke saath** uthao. Kuch rows do-teen baar aati hain, kuch ek baar bhi nahi.
2. **Feature subsampling**: har split pe saare features nahi, sirf ek random subset (classification mein aksar `√d`) dekho. Iske bina saare trees pehla split usi ek strong feature pe karte aur ek jaise ho jaate (correlated), aur correlated trees ka average variance kam nahi karta.

Bootstrap sample mein kitni distinct rows aati hain? Har row ke na chune jaane ki probability `(1 − 1/n)ⁿ ≈ 1/e ≈ 0.368`, toh lagbhag 63.2% rows bag mein:

```java run
import java.util.*;

public class Main {
    public static void main(String[] args) {
        Random rnd = new Random(42);
        // A bootstrap sample: n draws WITH replacement from n rows
        for (int n : new int[] {10, 1000, 100_000}) {
            Set<Integer> picked = new HashSet<>();
            for (int i = 0; i < n; i++) picked.add(rnd.nextInt(n));
            System.out.printf(Locale.ROOT, "n = %6d: %6d distinct rows in the bag (%.4f), %6d out-of-bag%n",
                    n, picked.size(), picked.size() / (double) n, n - picked.size());
        }
        System.out.printf(Locale.ROOT, "theory for large n: 1 - (1 - 1/n)^n -> 1 - 1/e = %.4f%n", 1 - StrictMath.exp(-1));
    }
}
```

```output
n =     10:      6 distinct rows in the bag (0.6000),      4 out-of-bag
n =   1000:    621 distinct rows in the bag (0.6210),    379 out-of-bag
n = 100000:  63027 distinct rows in the bag (0.6303),  36973 out-of-bag
theory for large n: 1 - (1 - 1/n)^n -> 1 - 1/e = 0.6321
```

Jo ~36.8% rows kisi tree ke bag mein nahi aayin, woh us tree ke liye **out-of-bag (OOB)** hain: har row ko sirf un trees se predict karo jinhone use nahi dekha, toh bina alag validation set ke ek honest error estimate mil jaata hai (OOB error).

Random forest ke baare mein yaad rakhne layak:

- Bahut kam tuning pe achha chalta hai (trees ki sankhya badhao, overfit nahi karta; bas slow hota hai). Strong baseline.
- Feature importance deta hai (impurity kitni ghati, ya permutation importance), par impurity-based importance high-cardinality features (jaise user id) ko jhoothi ahmiyat deta hai: permutation importance zyada bharosemand hai.
- Trees parallel mein bante hain (ek doosre se independent), toh training aasaani se scale hoti hai.

## Gradient boosting: galti se seekhna

Random forest **parallel** mein independent deep trees banata hai aur variance ghatata hai. Boosting **sequence** mein chhote (shallow) trees banata hai, aur har naya tree pichhle saare trees ki **bachi hui galti** theek karta hai; ye bias ghatata hai.

Regression with squared loss mein algorithm itna simple hai:

```
F₀(x) = mean(y)                                   // round 0: sab ke liye average
for m = 1..M:
    rᵢ = yᵢ − F_{m−1}(xᵢ)                          // residuals: abhi kitni galti hai
    hₘ = ek chhota tree jo x se r predict kare
    Fₘ(x) = F_{m−1}(x) + η · hₘ(x)                 // η = learning rate (shrinkage), jaise 0.1
```

"Gradient" kyun? Squared loss `½(y − F)²` ka `F` ke respect mein negative gradient **exactly residual** `y − F` hai. Doosre loss (log loss classification ke liye, ranking losses) ke liye bhi same recipe: har round mein loss ka negative gradient nikalo aur tree usko fit kare. Ye function space mein gradient descent hai.

Demo: delivery time vs distance (ek curve + noise, noise ka sd 2 minute, yaani variance 4). Even rows train, odd rows validation. Har round ek **stump** (ek split wala tree), learning rate 0.3:

```java run
import java.util.*;

public class Main {
    static String f(double x) { return String.format(Locale.ROOT, "%.4f", x); }

    // A regression stump: one threshold on x, a constant on each side
    record Stump(double threshold, double left, double right) {
        double predict(double x) { return x <= threshold ? left : right; }
    }

    // Fit the stump that minimises squared error against the targets r
    static Stump fitStump(double[] x, double[] r) {
        Stump best = null;
        double bestErr = Double.MAX_VALUE;
        for (int i = 0; i + 1 < x.length; i++) {                  // x is sorted
            double t = (x[i] + x[i + 1]) / 2;
            double sl = 0, sr = 0; int nl = 0, nr = 0;
            for (int j = 0; j < x.length; j++) { if (x[j] <= t) { sl += r[j]; nl++; } else { sr += r[j]; nr++; } }
            double ml = sl / nl, mr = sr / nr, err = 0;
            for (int j = 0; j < x.length; j++) { double p = x[j] <= t ? ml : mr; err += (r[j] - p) * (r[j] - p); }
            if (err < bestErr) { bestErr = err; best = new Stump(t, ml, mr); }
        }
        return best;
    }

    static double mse(double[] y, double[] pred) {
        double s = 0;
        for (int i = 0; i < y.length; i++) s += (y[i] - pred[i]) * (y[i] - pred[i]);
        return s / y.length;
    }

    public static void main(String[] args) {
        Random rnd = new Random(42);

        // Gradient boosting for regression = keep fitting stumps to the residuals
        // delivery time (minutes) vs distance (km): a curve plus noise; even rows train, odd rows validate
        int m = 24;
        double[] xt = new double[m / 2], yt = new double[m / 2], xv = new double[m / 2], yv = new double[m / 2];
        for (int i = 0; i < m; i++) {
            double x = 0.5 + i * 0.5;
            double y = 10 + 8 * StrictMath.sqrt(x) + 2 * rnd.nextGaussian();
            if (i % 2 == 0) { xt[i / 2] = x; yt[i / 2] = y; } else { xv[i / 2] = x; yv[i / 2] = y; }
        }

        double lr = 0.3;
        double base = Arrays.stream(yt).average().orElseThrow();   // round 0: predict the mean
        double[] predT = new double[xt.length], predV = new double[xv.length];
        Arrays.fill(predT, base);
        Arrays.fill(predV, base);
        System.out.println("base prediction (mean of train y) = " + f(base));
        System.out.println("round   train MSE   val MSE");
        System.out.printf("%5d   %9s   %7s%n", 0, f(mse(yt, predT)), f(mse(yv, predV)));
        for (int round = 1; round <= 200; round++) {
            double[] residual = new double[xt.length];
            for (int i = 0; i < xt.length; i++) residual[i] = yt[i] - predT[i];   // negative gradient of squared loss / 2
            Stump s = fitStump(xt, residual);
            for (int i = 0; i < xt.length; i++) predT[i] += lr * s.predict(xt[i]);
            for (int i = 0; i < xv.length; i++) predV[i] += lr * s.predict(xv[i]);
            if (round == 1) System.out.printf(Locale.ROOT, "        (round 1 stump: x <= %.2f -> %s, else %s)%n", s.threshold(), f(s.left()), f(s.right()));
            if (round <= 3 || round == 5 || round == 10 || round == 20 || round == 30 || round == 100 || round == 200)
                System.out.printf("%5d   %9s   %7s%n", round, f(mse(yt, predT)), f(mse(yv, predV)));
        }
    }
}
```

```output
base prediction (mean of train y) = 28.6463
round   train MSE   val MSE
    0     45.0266   46.4289
        (round 1 stump: x <= 5.00 -> -6.8521, else 4.8944)
    1     27.9229   30.7868
    2     18.7579   21.4288
    3     12.9513   16.3758
    5      6.2384    9.8402
   10      1.3733    5.6137
   20      0.6142    5.1193
   30      0.4613    5.3330
  100      0.0849    6.2108
  200      0.0084    6.7970
```

- Round 0 = sirf mean (28.6463 minute), MSE ~45. Round 1 ka stump: "distance ≤ 5 km toh residual −6.85, warna +4.89", aur 0.3 se scale karke joda.
- Round 10 tak val MSE 5.6137, round 20 pe 5.1193. Noise ka variance 4 hai, toh val pe expected MSE ka floor ~4 hai (in 12 val points pe asli curve khud 3.39 deta hai); koi model is noise floor se neeche bharose se nahi ja sakta, aur 5.1 kaafi paas hai.
- Uske baad **overfitting**: train MSE 0.0084 tak gira (har noise ko yaad kar liya), val MSE 6.7970 tak badha. Isliye boosting mein **early stopping** standard hai: validation loss jab N rounds tak na sudhre, ruk jao, aur best round ka model rakho.
- `η` chhota = har tree ka asar kam = zyada rounds chahiye, par generalisation aksar behtar. Real-world defaults: η 0.05–0.1, depth 3–8, hazaron rounds, early stopping ke saath.

| | Random forest (bagging) | Gradient boosting |
|---|---|---|
| Trees kaise | Parallel, independent | Sequential, har ek pichhle ki galti pe |
| Trees kaise hain | Deep (low bias, high variance) | Shallow (high bias, low variance) |
| Kya ghatata hai | Variance | Bias (aur zyada rounds pe overfit) |
| Zyada trees | Overfit nahi, bas slow | Overfit, early stopping chahiye |
| Tuning | Kam | Zyada (η, depth, rounds, regularization) |
| Accuracy tabular data pe | Achhi | Aksar sabse achhi |

::: note
**Current as of Dec 2026** (docs/ai-facts.md W31, W18): industry ke do sabse common boosting libraries: **XGBoost** (Chen & Guestrin, KDD 2016), jo regularized objective aur fast split finding laaya, aur **LightGBM** (Ke et al., NIPS 2017), jo histogram-based splits aur leaf-wise growth se bade data pe tez hai. Latest versions: `xgboost` 3.4.1 (Aug 2026, JVM binding `xgboost4j` 3.4.0 bhi hai) aur `lightgbm` 4.7.0 (Jul 2026).
:::

::: interview
"Random forest aur gradient boosting mein kya farak hai?" Strong answer: "Dono trees ke ensembles hain. Random forest bagging hai: bahut saare deep trees parallel mein, har ek alag bootstrap sample aur har split pe random feature subset ke saath, phir average ya vote; ye variance ghatata hai aur zyada trees se overfit nahi hota. Gradient boosting sequential hai: shallow trees ek ke baad ek, har naya tree current model ke loss ka negative gradient fit karta hai (squared loss mein residuals), learning rate se scale karke; ye bias ghatata hai, aksar zyada accurate hai, par zyada rounds pe overfit karta hai, toh validation pe early stopping lagate hain. Tabular data pe mera pehla strong model boosted trees hoga, aur RF ek robust low-tuning baseline."
:::

## k-means: bina label ke groups

Ab koi label nahi hai. Customers ka data hai (orders per month, average basket) aur marketing ko "segments" chahiye. **k-means** `k` groups dhoondhta hai, aisa ki har point apne group ke centre ke paas ho. Objective (**inertia** / within-cluster sum of squares):

```
J = Σ over points ‖xᵢ − μ_{cluster(i)}‖²
```

**Lloyd's algorithm** do steps ko dohraata hai jab tak assignments badalna band na ho:

1. **Assign**: har point ko sabse paas wale centre ka label do.
2. **Update**: har centre ko uske points ka **mean** bana do.

Dono steps `J` ko kabhi badhate nahi, isliye algorithm hamesha ruk jaata hai, par **local minimum** pe; global minimum ki guarantee nahi. Shuruaati centres (initialisation) bahut matter karte hain. **k-means++** init: pehla centre random point, phir har agla centre aise chuno ki jo point maujooda centres se **door** hai uske chune jaane ki probability `D(x)²` ke proportional ho. Isse centres phail ke shuru hote hain.

```java run
import java.util.*;

public class Main {
    static String f(double x) { return String.format(Locale.ROOT, "%.2f", x); }

    static double d2(double[] a, double[] b) {                 // squared Euclidean distance
        double s = 0;
        for (int i = 0; i < a.length; i++) s += (a[i] - b[i]) * (a[i] - b[i]);
        return s;
    }

    record Result(double[][] centroids, int[] assign, double inertia, int iterations) {}

    // k-means++: first centre uniformly at random, each next one with probability proportional to D(x)^2
    static double[][] kmeansPlusPlus(double[][] pts, int k, Random rnd) {
        double[][] c = new double[k][];
        c[0] = pts[rnd.nextInt(pts.length)].clone();
        for (int j = 1; j < k; j++) {
            double[] dist = new double[pts.length];
            double total = 0;
            for (int i = 0; i < pts.length; i++) {
                double best = Double.MAX_VALUE;
                for (int q = 0; q < j; q++) best = Math.min(best, d2(pts[i], c[q]));
                dist[i] = best;
                total += best;
            }
            double r = rnd.nextDouble() * total, acc = 0;
            int pick = pts.length - 1;
            for (int i = 0; i < pts.length; i++) { acc += dist[i]; if (acc > r) { pick = i; break; } }   // '>' so a point with D = 0 is never picked
            c[j] = pts[pick].clone();
        }
        return c;
    }

    // Plain random init: k distinct points chosen uniformly
    static double[][] randomInit(double[][] pts, int k, Random rnd) {
        List<Integer> idx = new ArrayList<>();
        for (int i = 0; i < pts.length; i++) idx.add(i);
        Collections.shuffle(idx, rnd);
        double[][] c = new double[k][];
        for (int j = 0; j < k; j++) c[j] = pts[idx.get(j)].clone();
        return c;
    }

    // Lloyd's algorithm: assign to nearest centre, move centre to the mean, repeat until nothing changes
    static Result lloyd(double[][] pts, double[][] c, int maxIter) {
        int k = c.length;
        int[] assign = new int[pts.length];
        Arrays.fill(assign, -1);
        int passes = 0;
        while (passes < maxIter) {
            passes++;
            boolean changed = false;
            for (int i = 0; i < pts.length; i++) {
                int best = 0;
                for (int j = 1; j < k; j++) if (d2(pts[i], c[j]) < d2(pts[i], c[best])) best = j;
                if (best != assign[i]) { assign[i] = best; changed = true; }
            }
            if (!changed) break;
            for (int j = 0; j < k; j++) {
                double sx = 0, sy = 0; int cnt = 0;
                for (int i = 0; i < pts.length; i++) if (assign[i] == j) { sx += pts[i][0]; sy += pts[i][1]; cnt++; }
                if (cnt > 0) c[j] = new double[] {sx / cnt, sy / cnt};   // an empty cluster keeps its old centre
            }
        }
        double inertia = 0;
        for (int i = 0; i < pts.length; i++) inertia += d2(pts[i], c[assign[i]]);
        return new Result(c, assign, inertia, passes);
    }

    public static void main(String[] args) {
        // Customers: (orders per month, average basket in hundreds of rupees). Three visible groups.
        double[][] pts = {
            {1, 2}, {1.5, 1.8}, {2, 2.5}, {1.2, 3}, {2.2, 1.6},            // rare, small baskets
            {8, 2}, {8.5, 2.6}, {9, 1.8}, {7.6, 2.4}, {8.8, 3.1},          // frequent, small baskets
            {4, 9}, {4.6, 8.4}, {5, 9.5}, {3.8, 8.8}, {4.4, 10}};          // occasional, big baskets

        Random rnd = new Random(42);
        Result r = lloyd(pts, kmeansPlusPlus(pts, 3, rnd), 100);
        System.out.println("k-means++ k=3: " + r.iterations() + " assignment passes, inertia " + f(r.inertia()));
        for (int j = 0; j < 3; j++) {
            int size = 0;
            for (int a : r.assign()) if (a == j) size++;
            System.out.println("  centre " + j + " = (" + f(r.centroids()[j][0]) + ", " + f(r.centroids()[j][1]) + "), size " + size);
        }

        System.out.println();
        System.out.println("plain random init vs k-means++, 20 seeds each, k=3:");
        int badRandom = 0, badPP = 0;
        double worstRandom = 0;
        for (int seed = 1; seed <= 20; seed++) {
            double a = lloyd(pts, randomInit(pts, 3, new Random(seed)), 100).inertia();
            double b = lloyd(pts, kmeansPlusPlus(pts, 3, new Random(seed)), 100).inertia();
            if (a > r.inertia() + 1e-9) badRandom++;
            if (b > r.inertia() + 1e-9) badPP++;
            worstRandom = Math.max(worstRandom, a);
        }
        System.out.println("  runs stuck in a worse local minimum: random " + badRandom + "/20, k-means++ " + badPP + "/20");
        System.out.println("  worst random-init inertia: " + f(worstRandom));

        System.out.println();
        System.out.println("elbow (best of 5 k-means++ runs per k):");
        for (int k = 1; k <= 6; k++) {
            double best = Double.MAX_VALUE;
            for (int run = 0; run < 5; run++) best = Math.min(best, lloyd(pts, kmeansPlusPlus(pts, k, rnd), 100).inertia());
            System.out.printf("  k=%d inertia %7s%n", k, f(best));
        }
    }
}
```

```output
k-means++ k=3: 2 assignment passes, inertia 7.18
  centre 0 = (8.38, 2.38), size 5
  centre 1 = (1.58, 2.18), size 5
  centre 2 = (4.36, 9.14), size 5

plain random init vs k-means++, 20 seeds each, k=3:
  runs stuck in a worse local minimum: random 2/20, k-means++ 1/20
  worst random-init inertia: 122.88

elbow (best of 5 k-means++ runs per k):
  k=1 inertia  281.02
  k=2 inertia  122.88
  k=3 inertia    7.18
  k=4 inertia    6.07
  k=5 inertia    4.65
  k=6 inertia    3.42
```

- Teen saaf groups hain (rare + chhota basket, frequent + chhota basket, occasional + bada basket), aur k-means++ ne 2 passes mein unhe dhoondh liya: har cluster mein 5, inertia 7.18.
- 20 seeds pe **plain random init** 2 baar galat local minimum mein atka (worst inertia 122.88: do asli groups ko ek mein mila diya, ek ko do mein tod diya). **k-means++ bhi 1/20 baar atka.** k-means++ risk kam karta hai, khatam nahi. Isliye libraries k-means kai baar alag seeds se chalaati hain aur sabse kam inertia wala rakhti hain (`n_init`); demo ke elbow section mein bhi "best of 5" yahi hai.
- **Elbow**: k = 1 se 3 tak inertia 281 → 123 → 7.18 tez gira, phir k = 4, 5, 6 pe sirf 6.07, 4.65, 3.42. Graph mein k = 3 pe "kohni" hai. Inertia k badhne pe hamesha girta hai (k = n pe 0), isliye "sabse kam inertia" se k mat chuno; kohni dekho, ya silhouette score, ya business ka sawaal ("marketing 4 campaigns chala sakti hai").

### k-means ki limits

- **Scaling**: distance pe chalta hai, toh rupees wala feature sab kuch decide karega (kNN wala hi bug). Standardise karo.
- **Shape**: har cluster ko lagbhag gol (spherical) aur same size maanta hai. Lambe, tede ya nested clusters (do concentric circles) pe fail. Wahan DBSCAN (density-based) ya Gaussian mixture.
- **Outliers**: mean outlier ki taraf khinchta hai; ek bahut bada customer apna centre bana lega.
- **k pehle se dena padta hai**, aur result init pe depend karta hai.
- Complexity: har pass O(n·k·d). Bade data pe mini-batch k-means.

::: interview
"k-means scratch se likho." Yahi demo ka `lloyd` + `kmeansPlusPlus` interview version hai. Bolte hue likho: "assign step mein har point ka nearest centre (squared distance, sqrt ki zaroorat nahi), update step mein centre = mean; jab koi assignment na badle toh ruk jao, ya max iterations. Edge cases: empty cluster (main purana centre rakhunga ya sabse door wala point dunga), k > n, duplicate points. Init k-means++ se, aur kai seeds pe chala ke best inertia. Complexity O(iterations · n · k · d)."
:::

## PCA: dimensions kam karna

Phones ke teen features hain (screen inches, battery, weight). Teeno saath-saath badhte hain: bada phone, badi battery, zyada wazan. Asal mein yahan ek hi "chhupa" factor hai, "phone ka size". **PCA (Principal Component Analysis)** aise directions dhoondhta hai:

1. **PC1**: woh direction jismein data **sabse zyada phaila** (maximum variance) hai.
2. **PC2**: PC1 ke perpendicular (orthogonal) directions mein se sabse zyada variance wali. Aur aage aise hi.

Maths mein: data ko center karo (aur aksar standardise), **covariance matrix** banao; uske **eigenvectors** principal components hain aur **eigenvalues** batate hain ki har direction mein kitna variance hai. Eigenvector nikalne ke liye poora eigen-solver nahi chahiye: **power iteration** kaafi hai. Kisi bhi vector ko matrix se baar-baar multiply karo aur normalise karo; woh dheere-dheere sabse bade eigenvalue wale eigenvector ki taraf mud jaata hai. Doosre component ke liye pehle wale ka hissa matrix se ghata do (**deflation**) aur phir wahi.

```java run
import java.util.*;

public class Main {
    static String f(double x) { return String.format(Locale.ROOT, "%.4f", Math.abs(x) < 5e-5 ? 0.0 : x); }
    static String v(double[] a) {
        StringJoiner j = new StringJoiner(", ", "[", "]");
        for (double x : a) j.add(f(x));
        return j.toString();
    }

    static double[] multiply(double[][] m, double[] x) {
        double[] out = new double[x.length];
        for (int i = 0; i < m.length; i++) for (int j = 0; j < x.length; j++) out[i] += m[i][j] * x[j];
        return out;
    }

    static double dot(double[] a, double[] b) { double s = 0; for (int i = 0; i < a.length; i++) s += a[i] * b[i]; return s; }

    // Power iteration: multiply by the matrix again and again and normalise; the vector turns towards the top eigenvector
    static double[] powerIteration(double[][] cov, int steps) {
        double[] x = new double[cov.length];
        Arrays.fill(x, 1.0);
        for (int s = 0; s < steps; s++) {
            double[] y = multiply(cov, x);
            double norm = StrictMath.sqrt(dot(y, y));
            for (int i = 0; i < y.length; i++) x[i] = y[i] / norm;
        }
        return x;
    }

    public static void main(String[] args) {
        // Phones: screen inches, battery (thousand mAh), weight (hundreds of grams). Bigger phones are bigger on all three.
        double[][] data = {
            {6.1, 3.3, 1.7}, {6.7, 4.4, 2.1}, {5.8, 2.8, 1.5}, {6.5, 5.0, 1.9},
            {6.9, 5.1, 2.3}, {6.3, 4.0, 1.8}, {6.0, 3.9, 1.6}, {6.8, 4.6, 2.2}};
        int n = data.length, d = 3;

        // 1) standardise every column (PCA is scale-sensitive, like kNN)
        double[][] z = new double[n][d];
        for (int j = 0; j < d; j++) {
            double mean = 0, var = 0;
            for (double[] r : data) mean += r[j] / n;
            for (double[] r : data) var += (r[j] - mean) * (r[j] - mean) / n;
            double sd = StrictMath.sqrt(var);
            for (int i = 0; i < n; i++) z[i][j] = (data[i][j] - mean) / sd;
        }

        // 2) covariance matrix of the standardised data (= correlation matrix)
        double[][] cov = new double[d][d];
        for (int a = 0; a < d; a++) for (int b = 0; b < d; b++) for (double[] r : z) cov[a][b] += r[a] * r[b] / n;
        System.out.println("covariance (correlation) matrix:");
        for (double[] row : cov) System.out.println("  " + v(row));

        // 3) first principal component by power iteration
        double[] pc1 = powerIteration(cov, 100);
        double lambda1 = dot(pc1, multiply(cov, pc1));
        double total = cov[0][0] + cov[1][1] + cov[2][2];        // trace = total variance = 3 after standardising
        System.out.println("PC1 = " + v(pc1) + ", eigenvalue " + f(lambda1) + ", explains " + f(lambda1 / total));

        // 4) deflate (remove PC1's part) and repeat for PC2
        double[][] deflated = new double[d][d];
        for (int a = 0; a < d; a++) for (int b = 0; b < d; b++) deflated[a][b] = cov[a][b] - lambda1 * pc1[a] * pc1[b];
        double[] pc2 = powerIteration(deflated, 100);
        double lambda2 = dot(pc2, multiply(cov, pc2));
        System.out.println("PC2 = " + v(pc2) + ", eigenvalue " + f(lambda2) + ", explains " + f(lambda2 / total));
        System.out.println("PC1 . PC2 = " + f(dot(pc1, pc2)) + " (orthogonal)");

        // 5) each phone as one number: its projection on PC1 ("overall size")
        System.out.println("phones on PC1:");
        for (int i = 0; i < n; i++) System.out.printf("  phone %d  %s  -> %8s%n", i + 1, Arrays.toString(data[i]), f(dot(z[i], pc1)));
    }
}
```

```output
covariance (correlation) matrix:
  [1.0000, 0.8828, 0.9921]
  [0.8828, 1.0000, 0.8361]
  [0.9921, 0.8361, 1.0000]
PC1 = [0.5915, 0.5578, 0.5822], eigenvalue 2.8089, explains 0.9363
PC2 = [-0.2839, 0.8199, -0.4971], eigenvalue 0.1875, explains 0.0625
PC1 . PC2 = 0.0000 (orthogonal)
phones on PC1:
  phone 1  [6.1, 3.3, 1.7]  ->  -1.4767
  phone 2  [6.7, 4.4, 2.1]  ->   1.1430
  phone 3  [5.8, 2.8, 1.5]  ->  -2.7495
  phone 4  [6.5, 5.0, 1.9]  ->   0.8441
  phone 5  [6.9, 5.1, 2.3]  ->   2.4067
  phone 6  [6.3, 4.0, 1.8]  ->  -0.4276
  phone 7  [6.0, 3.9, 1.6]  ->  -1.4035
  phone 8  [6.8, 4.6, 2.2]  ->   1.6635
```

- Correlations bahut oonche hain (screen–weight 0.9921), matlab teeno features lagbhag ek hi baat bol rahe hain.
- PC1 `[0.5915, 0.5578, 0.5822]`: teeno features pe lagbhag barabar wazan, yaani "overall size". Ye akela **93.63%** variance samjha deta hai. PC2 sirf 6.25%. Toh teen numbers ki jagah ek number (PC1 pe projection) rakh ke bhi lagbhag saari information bachi.
- Phone 3 (`5.8, 2.8, 1.5`) sabse chhota (−2.7495), phone 5 sabse bada (2.4067). Ek number mein ranking.
- PC2 ka sign (`−0.2839, 0.8199, −0.4971`) arbitrary hai: eigenvector `v` aur `−v` dono sahi hain. Do libraries ka PCA alag sign de toh bug nahi hai.

PCA kab kaam aata hai: bahut saare correlated features ko kam karna (kNN, clustering se pehle), 2-D mein data plot karna, noise hatana. Kab nahi: jab important signal **kam variance** wali direction mein ho (PCA label nahi dekhta, sirf variance), ya relationship non-linear ho. Aur PCA ke components naye mixed features hain, toh interpretability jaati hai. Scaling yahan bhi zaroori: bina standardise kiye rupees wala feature PC1 ban jaayega.

::: tip
Embeddings ke saath bhi PCA ka khel hota hai: 768-d vectors ko 2-d mein plot karke clusters dekhna. Par yaad rakho, 2-d plot asli 768-d distances ka ek dhundla saaya hai; usse retrieval quality ka faisla mat karo ([aie-04](#/topic/aie-04)).
:::

## SVM ek paragraph mein

**Support Vector Machine** bhi linear classifier hai, par logistic regression se alag sawaal poochhta hai: "kaunsi line dono classes ke beech **sabse chaudi khaali sadak** (maximum margin) chhodti hai?" Sirf boundary ke sabse paas wale points (**support vectors**) line decide karte hain; baaki points hata do toh kuch nahi badalta. Overlapping data ke liye **soft margin** (`C` parameter: chhota `C` = chaudi sadak, kuch galtiyan maaf; bada `C` = har point sahi, overfit ka risk), jo hinge loss `max(0, 1 − y·z)` ke barabar hai. **Kernel trick** se (RBF, polynomial) bina features explicitly banaye non-linear boundary mil jaati hai, kyunki algorithm sirf points ke dot products use karta hai. Interview mein itna kaafi hai: max margin, support vectors, C, kernels, scaling zaroori, aur kernel SVM ka training `n²` se `n³` tak badhta hai, isliye bade data pe boosted trees ya linear models zyada practical.

## Kaunsa model kab

| Situation | Pehla try | Kyun |
|---|---|---|
| Tabular data (rows + columns, mixed types), accuracy chahiye | **Gradient boosted trees** | Tabular pe strong default; scaling nahi, missing values aur non-linearity khud sambhaalta hai |
| Tabular, baseline ya explainability chahiye | Logistic / linear regression (+ L2) | Sasta, tez, weights padh sakte ho, calibrated-ish probabilities |
| Kam tuning, robust baseline | Random forest | Default settings pe achha, OOB error free |
| Text classification, bahut kam data, tez | Naive Bayes, ya TF-IDF + logistic regression | Seconds mein train; aaj embeddings + linear head bhi strong ([aie-04](#/topic/aie-04)) |
| "Similar items" / kam data, labels badalte rehte hain | kNN (embeddings pe) | Naya label = naye examples, retraining nahi |
| Segments / groups, koi label nahi | k-means (scaled features) | Simple, scalable; shape assumptions yaad rakho |
| Bahut saare correlated features | PCA (phir koi model) | Variance ke hisaab se compress |
| Images, audio, raw text, bahut bada data | Neural nets ([ml-04](#/topic/ml-04), [ml-05](#/topic/ml-05)) | Features khud seekhte hain |
| Ranking / recommendations | Boosted trees (LambdaMART) ya two-tower nets | [ml-06](#/topic/ml-06) |

Do baatein jo interviewer sunna chahta hai: (1) **hamesha ek dumb baseline se shuru** (majority class, mean, ya ek rule), phir logistic regression, phir boosted trees, aur har kadam pe validation pe farak dikhao ([ml-01](#/topic/ml-01)); (2) tabular data pe deep learning ko default mat maano, boosted trees aksar barabar ya behtar hote hain aur bahut saste.

## Library mein ye sab ek line hai

Interview mein scratch se likhna padta hai, kaam pe nahi. Python ke scikit-learn mein yahi models aise dikhte hain (padhne ke liye; chalane ke liye scikit-learn install chahiye):

```python nocheck
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler
from sklearn.linear_model import LogisticRegression
from sklearn.neighbors import KNeighborsClassifier
from sklearn.cluster import KMeans

clf = make_pipeline(StandardScaler(), LogisticRegression(C=1.0))   # scaler fitted on train only, inside the pipeline
clf.fit(X_train, y_train)
proba = clf.predict_proba(X_test)[:, 1]

knn = make_pipeline(StandardScaler(), KNeighborsClassifier(n_neighbors=5)).fit(X_train, y_train)
segments = KMeans(n_clusters=3, init="k-means++", n_init=10, random_state=42).fit_predict(X_scaled)
```

`Pipeline` ka fayda: `fit` ke waqt scaler sirf train data pe fit hota hai aur cross-validation ke har fold mein dobara, toh preprocessing leakage apne aap bachta hai ([ml-01](#/topic/ml-01)).

::: note
**Current as of Dec 2026** (docs/ai-facts.md W15, W18, W19, W20, W21): scikit-learn 1.10.0 (Dec 2026, Python 3.12+), `xgboost` 3.4.1, `lightgbm` 4.7.0. Java side: **Tribuo** (Oracle Labs, Apache-2.0) 4.3.2 (Apr 2025; maintained par releases kam), **DJL** (Deep Java Library, Apache-2.0) 0.41.0 (Dec 2026; PyTorch/ONNX Runtime engines Java se chalata hai, abhi pre-1.0), ONNX Runtime ka Java binding 1.32.0, XGBoost ka `xgboost4j`. **Smile** 7.4.0 (Java 25) ka core **GPLv3** hai (commercial licence alag se paid), toh closed-source product mein use karne se pehle licence padho. Common pattern: model Python mein train, ONNX mein export, Java service mein ONNX Runtime se serve.
:::

## Interview traps: "kya hoga?"

Pehle khud socho, phir answer padho.

### Trap 1: kNN pe 95% train, 60% production

Team ne kNN churn model banaya, features mein `monthly_spend` (rupees) aur `days_since_login`. Offline theek tha, production mein ajeeb results. Sabse pehle kya check karoge?

**Answer**: Scaling. Rupees wala feature distance pe raj karega (demo mein ₹500 ka farak 23 saal ki age se zyada bhaari tha). Doosra check: scaler ke mean/sd train pe fit hue aur production mein **wahi** lage, ya production ne apne data pe dobara fit kar liye (training-serving skew, [ml-08](#/topic/ml-08)). Aur k = 1 toh nahi?

### Trap 2: "accuracy badhane ke liye tree ko full depth tak badhne do"

**Answer**: Full depth pe har leaf pure hoga, train accuracy 100%, par wo noise yaad kar raha hai. Single deep tree high variance hai. `max_depth` / `min_samples_leaf` validation pe tune karo, ya ensemble (random forest variance ghatata hai, boosting shallow trees use karta hai).

### Trap 3: boosting ke rounds 100 se 5000 kar diye

Train loss aur gira, team khush. Kya hoga?

**Answer**: Boosting zyada rounds pe overfit karta hai (demo mein train MSE 0.0084 tak gira jabki val MSE 5.1 se 6.8 tak badha). Rounds validation pe early stopping se decide karo, train loss se nahi. Random forest mein trees badhane se ye problem nahi hoti; boosting mein hoti hai. Dono ko mix mat karo.

### Trap 4: k-means ka "best k" sabse kam inertia se

**Answer**: Inertia k ke saath hamesha girta hai, k = n pe zero. Elbow (jahan girna dheema ho), silhouette score, ya business constraint se k chuno. Aur har k pe kai inits (`n_init`) chalao, kyunki ek run galat local minimum mein atak sakta hai (demo mein k-means++ bhi 20 mein 1 baar atka).

### Trap 5: logistic regression ke weights se "sabse important feature"

Model ka weight `income` pe 0.00003 aur `num_logins` pe 0.8. Toh logins zyada important hain?

**Answer**: Raw scale pe weights compare nahi hote: income lakhon mein hai toh chhota weight bhi bada asar karta hai. Pehle features standardise karo, phir weights compare karo. Aur correlated features mein weights unke beech bat jaate hain (ek bada, ek chhota, ya ulta sign), toh "importance" ka matlab dhundhla hai; permutation importance zyada seedha jawab hai.

### Trap 6: Naive Bayes ka 0.9999 probability

Spam model ne ek mail ko 0.9999 diya aur woh ham tha. Model "itna sure" kaise?

**Answer**: Naive independence assumption correlated words ("free", "offer", "claim") ko alag-alag evidence gin leta hai, toh probabilities extreme ho jaati hain. Naive Bayes ranking ke liye theek hai, calibrated probability ke liye nahi; thresholds validation pe tune karo ya calibration lagao ([ml-02](#/topic/ml-02)).

### Trap 7: PCA test set ke saath fit

"Train + test dono pe PCA fit karke phir split kiya." Kya galat hai?

**Answer**: Test ka variance-structure PCA ke components mein ghus gaya: preprocessing leakage. PCA (aur scaler) sirf train pe fit, phir wahi transform validation/test pe. Pipeline se ye apne aap hota hai.

### Trap 8: tabular data pe seedha deep learning

**Answer**: Tabular data (mixed types, missing values, bahut alag scales) pe gradient boosted trees strong default hain: kam data mein bhi achhe, scaling nahi, tez training, aur feature importance. Neural net tab socho jab data bahut bada ho, ya text/images jaise raw inputs hon, ya embeddings chahiye. Baseline → logistic regression → boosted trees, har kadam validation pe naapo.

## Quick recap

- **Linear regression**: `ŷ = w·x + b`, MSE minimise. Ek feature: `w = cov/var`, `b = ȳ − w·x̄`. Bahut features: normal equation ya GD. GD ke liye features scale karo (demo: raw x pe lr 0.01 diverge, scaled pe lr 0.1 converge). Outliers, collinearity, extrapolation se savdhaan.
- **Logistic regression**: `p = σ(w·x + b)`, linear boundary, log loss, gradient `(p − y)·x`. Weights = log-odds. Separable data pe bina regularization weights badhte rehte hain. Multi-class = softmax.
- **kNN**: training nahi, prediction O(n·d). k chhota = variance, bada = bias. **Scaling zaroori**. Bade data pe ANN index.
- **Naive Bayes**: Bayes rule + independence assumption, log space mein jodo, Laplace smoothing (bina uske ek unseen word poora score 0 kar deta hai). Probabilities extreme.
- **Decision tree**: greedy splits, Gini `1 − Σp²` ya entropy, weighted average se split chuno. Readable, scaling nahi chahiye, par deep tree overfit/high variance; extrapolate nahi karta.
- **Random forest**: bagging (bootstrap ~63.2% rows) + har split pe feature subset; variance ghatata hai; OOB error free; zyada trees se overfit nahi.
- **Gradient boosting**: shallow trees sequence mein, har ek residual (negative gradient) fit kare, learning rate se scale; bias ghatata hai, zyada rounds pe overfit, early stopping. XGBoost, LightGBM. Tabular ka default.
- **k-means**: assign → mean update, local minimum; k-means++ init + kai runs; elbow se k; scaling, spherical clusters, outliers ki limits.
- **PCA**: covariance ke eigenvectors, max variance directions; power iteration + deflation; standardise pehle; label nahi dekhta.
- **SVM**: max margin, support vectors, C, kernels; scaling zaroori; bade data pe mehenga.

::: card
@q Linear regression ka closed form ek feature ke liye kya hai, aur kai features ke liye?
@a Ek feature: w = Σ(xᵢ − x̄)(yᵢ − ȳ) / Σ(xᵢ − x̄)², yaani covariance/variance, aur b = ȳ − w·x̄ (line mean point se guzarti hai). Kai features: normal equation w = (XᵀX)⁻¹Xᵀy. Ye O(d³) hai aur collinear features pe unstable, isliye bade problems mein GD ya Ridge, aur practice mein QR/SVD solvers.
:::

::: card
@q Gradient descent se linear regression train karte waqt feature scaling kyun zaroori hai?
@a Bade scale wale feature ka gradient bada hota hai aur loss surface us disha mein bahut steep hota hai, toh jo learning rate ek feature ke liye theek hai woh doosre pe diverge karta hai ya bahut slow chalta hai. Standardise karne se saari directions ka curvature milta-julta ho jaata hai aur ek hi lr sab pe kaam karta hai. Mean/std sirf train data se.
:::

::: card
@q Logistic regression mein MSE ki jagah log loss kyun?
@a Sigmoid ke saath MSE ka loss non-convex ho jaata hai aur jab model confidently galat ho tab sigmoid saturate hone se gradient almost zero hota hai, toh seekhna ruk jaata hai. Log loss convex hai, confident-galat ko bhaari saza deta hai, aur gradient saaf hai: ∂L/∂z = p − y, toh ∂L/∂wⱼ = (p − y)·xⱼ.
:::

::: card
@q Logistic regression linear model kyun kehlata hai jabki usmein sigmoid hai?
@a Decision boundary p = 0.5 pe hai, yaani w·x + b = 0, jo ek seedhi line/plane hai. Sigmoid sirf linear score ko probability mein badalta hai, boundary ki shape nahi. Non-linear boundary ke liye features banane padenge (x², interactions) ya non-linear model lena padega.
:::

::: card
@q Logistic regression ka ek weight 1.9 hai. Iska matlab kya hai?
@a Us feature ke ek unit badhne pe log-odds ln(p/(1−p)) 1.9 badhta hai, yaani odds e^1.9 ≈ 6.7 guna, baaki features same rehte hue. Weights compare karne hon toh features pehle standardise karo, aur correlated features mein weights unke beech bat jaate hain, toh interpretation savdhaani se.
:::

::: card
@q Perfectly separable data pe bina regularization logistic regression ka kya hota hai?
@a Weights hamesha badhte rehte hain: loss 0 ki taraf jaata hai par p = 1 ke liye z = ∞ chahiye, toh GD rukta nahi aur probabilities over-confident (0.9999) ho jaati hain. Isliye L2 regularization (libraries ka default) lagate hain.
:::

::: card
@q kNN mein k kaise chunoge, aur k = 1 ka problem kya hai?
@a k = 1 har training point (noise bhi) yaad karta hai: low bias, high variance, overfit. Bahut bada k sab kuch smooth karke majority class ki taraf jhukta hai: high bias. k validation/cross-validation pe chuno; binary mein odd k se ties nahi hote; distance-weighted vote bhi option hai.
:::

::: card
@q kNN aur k-means mein scaling kyun itni zaroori hai?
@a Dono Euclidean distance pe chalte hain, aur distance mein bade scale wala feature (rupees) chhote scale wale (age, saal) ko dabaa deta hai. Toy mein ₹500 ka income farak 23 saal ke age farak se bhaari pada aur prediction ulta ho gaya. Standardise karo, scaler sirf train pe fit karke.
:::

::: card
@q Naive Bayes "naive" kyun hai, aur Laplace smoothing kyun chahiye?
@a Naive assumption: class di hui ho toh har feature (word) baaki se independent hai, toh P(words|class) = product of P(word|class). Jhootha assumption, par classification ke liye achha chalta hai. Smoothing (count + α) isliye ki kisi class mein ek baar bhi na dikha word us class ka poora score 0 (log mein −∞) na kar de. Scores log space mein jodte hain taaki underflow na ho.
:::

::: card
@q Gini impurity aur entropy kya hain, aur split kaise chunte hain?
@a Gini = 1 − Σpₖ², entropy = −Σpₖ log₂pₖ; dono pure node pe 0 aur 50/50 binary pe maximum (Gini 0.5, entropy 1). Har feature ki har threshold pe dono bachchon ka weighted impurity (n_left·G_left + n_right·G_right)/n nikalo, sabse kam wala split lo, phir recursively. Greedy hai, globally best tree ki guarantee nahi.
:::

::: card
@q Decision trees ko feature scaling kyun nahi chahiye, aur unki kamzoriyan kya hain?
@a Split sirf "x ≤ threshold" dekhta hai, yaani order, toh monotonic transform (rupees se lakh) se ped nahi badalta. Kamzoriyan: deep tree overfit aur high variance (data thoda badla, ped alag), axis-aligned splits tirchhi boundary ke liye bahut splits lete hain, aur regression tree training range ke bahar extrapolate nahi karta.
:::

::: card
@q Random forest variance kaise ghatata hai?
@a Bahut saare deep (low bias, high variance) trees ka average lekar. Average tabhi variance ghatata hai jab trees ek doosre se kam correlated hon, isliye do randomness: har tree ka bootstrap sample (bagging) aur har split pe features ka random subset (aksar √d). Bias wahi rehta hai, variance girta hai, aur zyada trees se overfit nahi hota.
:::

::: card
@q Bootstrap sample mein kitni rows aati hain, aur OOB error kya hai?
@a n rows mein se n baar replacement ke saath uthao toh har row ke na aane ki probability (1 − 1/n)ⁿ ≈ 1/e ≈ 36.8%, toh ~63.2% distinct rows bag mein. Baaki out-of-bag hain. Har row ko sirf un trees se predict karo jinhone use nahi dekha: ye OOB error hai, ek free validation estimate.
:::

::: card
@q Gradient boosting mein "gradient" kahan hai?
@a Har round mein naya tree current model ke loss ka negative gradient (prediction ke respect mein) fit karta hai. Squared loss ½(y − F)² ka negative gradient exactly residual y − F hai, isliye regression mein "residuals pe fit karna" kehte hain. Phir F ← F + η·tree. Ye function space mein gradient descent hai; log loss ya ranking loss ke liye bhi same recipe.
:::

::: card
@q Boosting mein learning rate aur early stopping kyun?
@a Learning rate (shrinkage) har tree ka asar chhota rakhta hai: zyada rounds lagte hain par generalisation behtar. Boosting rounds badhne pe train loss girta rehta hai par validation loss ek point ke baad badhta hai (overfit), toh validation loss jab kuch rounds tak na sudhre tab ruko aur best round rakho. Random forest mein ye problem nahi hoti.
:::

::: card
@q k-means ka algorithm aur uski guarantee kya hai?
@a Lloyd's: (1) har point ko nearest centre assign karo, (2) har centre ko uske points ka mean banao; jab assignments na badlein tab ruko. Dono steps inertia (within-cluster squared distance) ko badhate nahi, toh converge hota hai, par sirf local minimum tak. Isliye k-means++ init aur kai runs (n_init), sabse kam inertia wala rakho. Har pass O(n·k·d).
:::

::: card
@q k-means++ initialization kya karta hai?
@a Pehla centre random data point; har agla centre aise chuno ki point ke chune jaane ki probability uski nearest maujooda centre se distance ke square (D(x)²) ke proportional ho. Centres phail ke shuru hote hain, toh bura local minimum kam milta hai aur convergence tez. Risk khatam nahi hota, isliye phir bhi kai runs.
:::

::: card
@q k-means mein k kaise chunoge?
@a Inertia k ke saath hamesha girta hai, toh minimum se nahi. Elbow method: k vs inertia plot karo, jahan girna achanak dheema ho (kohni) wahan ruko. Ya silhouette score. Aur business constraint bhi: kitne segments pe kaam ho sakta hai. Har k pe kai inits chalao.
:::

::: card
@q PCA kya karta hai aur kaise nikalte hain?
@a Data ke max-variance directions dhoondhta hai: PC1 sabse zyada variance wali direction, PC2 uske perpendicular mein agli, aadi. Standardise → covariance matrix → eigenvectors (components) aur eigenvalues (har component ka variance); explained variance ratio = eigenvalue / total. Power iteration (matrix se baar-baar multiply + normalise) top eigenvector deta hai, deflation se agla. Label nahi dekhta, sirf variance.
:::

::: card
@q Tabular data pe pehla strong model kaunsa, aur kyun?
@a Ek dumb baseline aur logistic regression ke baad gradient boosted trees (XGBoost/LightGBM): mixed feature types, missing values, alag scales aur non-linear interactions bina extra kaam ke sambhaalte hain, kam data pe bhi achhe, aur feature importance dete hain. Deep learning tab jab data bahut bada ho ya raw text/images hon.
:::

::: quiz
@q Ek feature wale data mein x̄ = 9.5, ȳ = 52.5, Σ(x − x̄)(y − ȳ) = 316.5 aur Σ(x − x̄)² = 65.5 hai. Least-squares line ka intercept b lagbhag kitna hoga?
@options
- 52.5
- 4.83
- 6.60
- 0
@answer 3
@explain w = 316.5 / 65.5 ≈ 4.8321, aur b = ȳ − w·x̄ = 52.5 − 4.8321 × 9.5 ≈ 6.595. 52.5 mean y hai, 4.83 slope hai, aur 0 tab hota jab line origin se guzarti.
:::

::: quiz
@q Raw features (values 5 se 15) pe gradient descent lr 0.01 pe diverge ho raha hai, jabki closed form theek jawab deta hai. Sabse seedha fix kya hai?
@options
- Epochs badha do
- Features standardise karo (train ke mean/std se), phir GD chalao
- Learning rate 0.1 kar do
- MSE ki jagah MAE use karo
@answer 2
@explain Divergence ka matlab har kadam overshoot kar raha hai; epochs badhane se ye aur phatega, aur lr badhana ulta hai. Standardise karne se curvature chhota aur directions mein barabar ho jaata hai, toh normal lr pe GD converge karta hai. Loss badalne se scale ka problem nahi jaata.
:::

::: quiz
@q Logistic regression mein ek example ke liye log loss ka gradient linear score z ke respect mein kya hai (p = σ(z), label y)?
@options
- p(1 − p)
- (p − y)²
- y − p
- p − y
@answer 4
@explain Log loss −[y ln p + (1−y) ln(1−p)] ko z se differentiate karne pe sigmoid ka derivative p(1−p) cancel ho jaata hai aur p − y bachta hai. Isliye ∂L/∂wⱼ = (p − y)·xⱼ. y − p uska ulta sign hai (woh negative gradient hai), aur p(1 − p) sirf sigmoid ka apna derivative hai.
:::

::: quiz
@q kNN model mein features hain age (saal) aur monthly income (rupees), bina scaling ke. Prediction pe kya asar hoga?
@options
- Income lagbhag akela distance decide karega, aur age ka asar na ke barabar hoga
- Koi asar nahi, kNN scale-invariant hai
- Age zyada important ban jaayegi kyunki uski values chhoti hain
- Sirf k = 1 pe asar hoga, bade k pe nahi
@answer 1
@explain Euclidean distance mein har feature ka farak seedha judta hai; income ke hazaron ke farak ke saamne age ke dasiyon ka farak gayab ho jaata hai. Demo mein k = 1, 3, 5 teeno pe jawab galat aaya, toh k badhane se ye theek nahi hota.
:::

::: quiz
@q Naive Bayes spam filter mein smoothing α = 0 hai, aur ek naye mail mein ek word hai jo training ke ham mails mein kabhi nahi aaya. Ham class ke score ka kya hoga?
@options
- Us word ko ignore kar diya jaayega
- Ham ki probability 0 (log mein −∞) ho jaayegi, chahe baaki words kuch bhi kahein
- Ham score thoda sa kam hoga
- Model error throw karega
@answer 2
@explain P(word|ham) = 0/total = 0, aur product mein ek 0 poore product ko 0 kar deta hai. Isliye Laplace smoothing (count + α) lagate hain. Ignore tab hota hai jab word vocabulary mein hi na ho, par yahan woh spam mails mein aaya tha toh vocabulary mein hai.
:::

::: quiz
@q Ek node mein 10 rows hain (5 churn). Split ke baad left mein 6 rows (1 churn) aur right mein 4 rows (4 churn). Split ka weighted Gini kitna hai?
@options
- 0.5000
- 0.2778
- 0.0000
- 0.1667
@answer 4
@explain Left Gini = 1 − (1/6)² − (5/6)² = 10/36 ≈ 0.2778, right pure hai toh 0. Weighted = (6 × 0.2778 + 4 × 0)/10 ≈ 0.1667. 0.5 parent ka Gini hai aur 0.2778 sirf left child ka.
:::

::: quiz
@q Random forest mein har split pe features ka random subset kyun dekhte hain?
@options
- Taaki trees ek doosre se kam correlated hon aur average karne se variance sach mein ghate
- Taaki training kam memory le
- Taaki har tree ki bias kam ho
- Taaki out-of-bag rows ban sakein
@answer 1
@explain Bina feature subsampling ke saare trees pehla split usi ek strong feature pe karte aur lagbhag ek jaise ho jaate; correlated trees ka average variance kam nahi karta. OOB rows bootstrap sampling se aati hain, feature subsampling se nahi, aur ye trick bias nahi, variance ke liye hai.
:::

::: quiz
@q Gradient boosting mein rounds 100 se 5000 kiye. Train loss aur gira, validation loss round 300 ke baad badhne laga. Kya karna chahiye?
@options
- Aur rounds badhao, train loss abhi bhi gir raha hai
- Learning rate badhao taaki jaldi converge ho
- Validation loss pe early stopping lagao aur best round ka model rakho
- Boosting chhod ke ek akela deep tree lo
@answer 3
@explain Boosting zyada rounds pe overfit karta hai: train loss girta rehta hai jabki validation loss badhta hai. Early stopping validation pe best round chunta hai. Learning rate badhane se overfit aur jaldi hoga, aur akela deep tree high variance hai.
:::

::: quiz
@q k-means ko 20 alag seeds se chalaya; ek run ka inertia 122.88 aaya jabki baaki ka 7.18. Iska sabse sahi matlab kya hai?
@options
- Data mein 2 hi clusters hain
- Woh run ek bure local minimum mein atak gaya; kai runs chala ke sabse kam inertia wala rakho
- k-means mein bug hai, kyunki algorithm hamesha global minimum deta hai
- Inertia ka zyada hona behtar clustering hai
@answer 2
@explain Lloyd's algorithm sirf local minimum ki guarantee deta hai, aur result init pe depend karta hai. Isliye k-means++ init aur n_init (kai runs, best inertia). Inertia kam = points apne centres ke zyada paas, toh 7.18 wala behtar hai.
:::

::: quiz
@q PCA ke baare mein kaunsi baat galat hai?
@options
- PCA se pehle features standardise karne chahiye jab unke scales alag hon
- PC1 woh direction hai jismein data ka variance sabse zyada hai
- Principal components ek doosre ke orthogonal hote hain
- PCA labels dekh ke woh directions chunta hai jo classes ko sabse achha alag karein
@answer 4
@explain PCA unsupervised hai: sirf variance dekhta hai, labels nahi. Agar classes ko alag karne wala signal kam-variance direction mein hai toh PCA use kaat bhi sakta hai. Baaki teeno baatein sahi hain: scaling zaroori, PC1 max variance, aur components orthogonal.
:::
