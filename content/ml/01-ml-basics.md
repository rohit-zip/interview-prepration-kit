# ML basics: learning, splits, overfitting, leakage

Is track ka maqsad data scientist banana nahi hai. Maqsad itna hai ki "AI/ML Engineer" ya ML-heavy SDE screen mein jab koi poochhe "overfitting kya hai aur kaise pakadoge?", "validation set aur test set mein farak?", "tumhara model 99% accurate hai, problem kya ho sakti hai?", toh tum ek engineer ki tarah, numbers ke saath jawab de sako. Aur system design mein jab ML component aaye (fraud score, ranking, recommendations), toh tum data split, leakage aur baseline jaisi cheezon pe sahi sawaal poochh sako. Ye chapter poore track ki neev hai: "learning" ka matlab kya hai, ML ke types (supervised, unsupervised, self-supervised, reinforcement), features aur labels, **train / validation / test** aur teen kyun, **k-fold cross-validation**, time-based splits, **data leakage** ke paanch roop (do demos ke saath jahan leakage accuracy ko jhootha bada deta hai), **underfitting vs overfitting** polynomial fit ke saath, **bias-variance trade-off**, **regularization** (L2, L1, early stopping), **baselines**, class imbalance ka overview, aur preprocessing (scaling, one-hot, missing values). Metrics ki poori kahani [ml-02](#/topic/ml-02) mein hai, models [ml-03](#/topic/ml-03) mein, aur gradient descent ka andar ka hisaab [ml-04](#/topic/ml-04) mein. Saare `java run` programs plain JDK pe chalte hain, chhote haath se bane ya fixed seed wale datasets pe; koi library nahi.

::: note
**Current as of Dec 2026** (docs/ai-facts.md W43, W44): prep sites ke hisaab se ML breadth rounds mein bias-variance, overfitting aur regularisation, evaluation metrics aur class imbalance, trees vs boosting, embeddings, transformers aur A/B testing commonly reported hain; ML coding rounds mein "k-means / logistic regression / metrics from scratch" jaise asks. Ye prep-site reports hain, kisi company ki official list nahi.
:::

## "Learning" ka matlab: data se ek function fit karna

Normal programming mein tum rules likhte ho: `if (amount > 50000 && hour < 5) flag()`. Machine learning mein ulta hota hai: tum **examples** dete ho (input aur sahi jawab), aur algorithm ek **function** dhoondhta hai jo inputs ko jawabon se jode. Formally: ek unknown function `f` hai jo duniya mein chal raha hai (flat ka area → uska rent), aur tumhare paas uske kuch noisy samples hain. Learning = ek family of functions chuno (jaise "saari seedhi lines `w·x + b`"), phir us family mein se woh member dhoondho jo samples pe sabse kam galti kare. Woh "galti" ek number hai jise **loss** kehte hain (jaise mean squared error), aur "dhoondhna" = loss ko minimise karna.

Teen shabd yahin pakad lo, poore track mein aayenge:

| Shabd | Matlab | Rent example mein |
|---|---|---|
| **Feature** (input, `x`) | Har example ke baare mein ek measurable cheez | area, bedrooms, metro se doori |
| **Label** (target, `y`) | Woh jawab jo predict karna hai | monthly rent |
| **Model** | Function family + uske learned numbers (**parameters** / weights) | `rent = w·area + b`, learned `w`, `b` |
| **Training** | Parameters chunna taaki training data pe loss kam ho | `w`, `b` ka formula ya gradient descent |
| **Inference** (prediction) | Naye input pe trained model chalana | naya flat, uska predicted rent |
| **Hyperparameter** | Woh knob jo training se pehle tum chunte ho, data se seedha nahi seekha jaata | polynomial ka degree, regularization strength |

Dataset ko **matrix** ki tarah socho: `X` ek `n × d` matrix hai (`n` rows = examples, `d` columns = features), aur `y` ek `n` length ka vector (har row ka label). Java developer ke liye: `double[][] X` aur `double[] y`, aur row `i` ka label `y[i]`. Har ML library andar se yahi shape maangti hai.

```java run
import java.util.*;

public class Main {
    public static void main(String[] args) {
        // The dataset as a matrix: one row per flat, one column per feature, plus a label column.
        String[] cols = {"area_sqft", "bedrooms", "km_to_metro"};
        double[][] X = {
            {450, 1, 2.5}, {600, 1, 1.0}, {750, 2, 3.0}, {900, 2, 0.8},
            {1100, 2, 1.5}, {1250, 3, 4.0}, {1400, 3, 2.0}, {1600, 3, 0.5}};
        double[] y = {14, 19, 21, 27, 31, 33, 38, 45};       // label: rent in thousands of rupees a month

        System.out.println("X is " + X.length + " rows x " + cols.length + " features, y has " + y.length + " labels");

        // "Learning" = choose w and b so that rent ~ w * area + b fits the rows we have.
        // Closed form for one feature: w = cov(x, y) / var(x), b = mean(y) - w * mean(x)
        double mx = 0, my = 0;
        for (int i = 0; i < y.length; i++) { mx += X[i][0]; my += y[i]; }
        mx /= y.length; my /= y.length;
        double cov = 0, var = 0;
        for (int i = 0; i < y.length; i++) { cov += (X[i][0] - mx) * (y[i] - my); var += (X[i][0] - mx) * (X[i][0] - mx); }
        double w = cov / var, b = my - w * mx;
        System.out.printf(Locale.ROOT, "learned: rent = %.4f * area + %.4f%n", w, b);

        double sq = 0;
        for (int i = 0; i < y.length; i++) {
            double pred = w * X[i][0] + b;
            sq += (pred - y[i]) * (pred - y[i]);
        }
        System.out.printf(Locale.ROOT, "training MSE = %.4f (average squared miss, in thousands^2)%n", sq / y.length);
        for (double area : new double[] {800, 1300}) {
            System.out.printf(Locale.ROOT, "new flat %.0f sqft -> predicted rent %.2f thousand%n", area, w * area + b);
        }
    }
}
```

```output
X is 8 rows x 3 features, y has 8 labels
learned: rent = 0.0256 * area + 2.7230
training MSE = 1.0392 (average squared miss, in thousands^2)
new flat 800 sqft -> predicted rent 23.22 thousand
new flat 1300 sqft -> predicted rent 36.02 thousand
```

Kya hua:

- `X` 8 rows × 3 features hai, par is model ne sirf `area_sqft` use kiya. Learning ne `w = 0.0256` aur `b = 2.7230` chuna: har extra square foot pe lagbhag 25.6 rupaye mahine ka rent (0.0256 thousand).
- Formula `w = cov(x, y) / var(x)` ek feature wali linear regression ka **closed form** hai; zyada features ya complex models mein closed form nahi milta, tab gradient descent chalta hai ([ml-04](#/topic/ml-04)), aur linear regression ka multi-feature version [ml-03](#/topic/ml-03) mein.
- Training MSE 1.0392 hai: model training rows pe average ~1 thousand ka miss karta hai (MSE ka square root ≈ 1.02). Par asli sawaal ye nahi ki training rows pe kitna achha hai. Asli sawaal: **naye flat** (800 sqft → 23.22 thousand) pe kitna sahi hoga? Is chapter ka baaki hissa isi sawaal ke baare mein hai, aur iska naam hai **generalization**.

::: interview
"Machine learning model 'seekhta' kya hai?" Strong answer: "Ek function family fix hoti hai, jaise linear model ya decision tree ya neural net, jiske kuch parameters hote hain. Training un parameters ko is tarah set karti hai ki training data pe ek loss function, jaise mean squared error ya log loss, minimum ho. Par goal training loss nahi hai, goal hai unseen data pe achha karna, yaani generalization. Isliye hum data ka ek hissa training se bahar rakhte hain aur usi pe model judge karte hain."
:::

## ML ke chaar type

Sawaal ye hai ki training ke waqt **label kahan se aata hai**. Isi se type tay hota hai.

| Type | Label | Typical kaam | Example |
|---|---|---|---|
| **Supervised** | Har example ke saath sahi jawab diya hua | Regression (number predict), classification (category predict) | Rent predict karna; transaction fraud hai ya nahi |
| **Unsupervised** | Koi label nahi | Clustering, dimensionality reduction, anomaly detection | Customers ke 5 segments; 768-d vectors ko 2-d mein plot karna |
| **Self-supervised** | Label data ke andar se khud banta hai | Pretraining: chhupa hua hissa predict karo | LLM pretraining: agla token predict karo |
| **Reinforcement learning** | Sahi jawab nahi, sirf reward (achha/bura) aur woh bhi der se | Actions ka sequence seekhna | Game khelna; RLHF mein model ko pasand kiye gaye jawabon ki taraf dhakelna |

**Supervised** sabse common hai, aur interviews ka zyaadatar hissa yahi hai. Do flavours:

- **Regression**: label ek number hai (rent, delivery time, demand). Loss aksar squared error ya absolute error.
- **Classification**: label ek category hai. **Binary** (fraud / not fraud, spam / not spam) ya **multi-class** (ticket: billing / delivery / account). Model aksar har class ki ek probability deta hai, phir threshold se decision. Threshold kaise chunte hain, woh [ml-02](#/topic/ml-02) ka kaam hai.

**Unsupervised** mein koi "sahi jawab" nahi hota, toh "achha" naapna bhi mushkil hai. **Clustering** (k-means, [ml-03](#/topic/ml-03)) milte-julte points ke groups banata hai. **Dimensionality reduction** (PCA, [ml-03](#/topic/ml-03)) bahut saare features ko kam features mein dabata hai, jitni information bach sake bachate hue: visualization, compression, ya noise hatane ke liye. Practical baat: unsupervised output aksar kisi supervised kaam ka **input** banta hai (cluster id ek feature ban gaya), ya ek insaan uska istemaal karta hai ("is hafte ke tickets in 8 themes pe hain").

**Self-supervised** aaj ki sabse badi kahani hai. Label kisi insaan ne nahi lagaya; data khud label hai. Text ka agla token, image ka chhupaya hua tukda, ek sentence ka "pair" wala sentence. LLM pretraining yahi hai: internet-scale text pe "agla token kya hai" predict karna, aur har position apne aap ek training example hai. Isliye billions of examples bina kisi labelling cost ke mil jaate hain. Detail [aie-01](#/topic/aie-01) mein ("Training ke stages") aur maths [ml-05](#/topic/ml-05) mein. Embedding models ki contrastive training bhi isi parivar ki hai ([aie-04](#/topic/aie-04)).

**Reinforcement learning** (ek paragraph kaafi hai is track ke liye): ek agent environment mein action leta hai, use reward milta hai (kabhi turant, kabhi bahut baad mein), aur woh aisi policy seekhta hai jo total reward badhaye. Mushkil yahan ye hai ki kaunse purane action ne reward dilaya, ye pata lagana (credit assignment), aur explore (naya try karna) vs exploit (jo pata hai wahi karna) ka balance. LLM duniya mein RL ka sabse bada use **RLHF** hai: insaan do jawabon mein se behtar chunte hain, ek reward model banta hai, aur LLM ko us reward ki taraf optimise kiya jaata hai. Detail aur DPO jaise simpler alternatives [aie-22](#/topic/aie-22) mein.

::: tip
Interview mein "ye problem kis type ki hai?" ka jawab label se shuru karo: "Kya mere paas har example ka sahi jawab hai? Agar haan, supervised; number hai toh regression, category hai toh classification. Agar label nahi hai par data se khud ban sakta hai (agla word, agla click), toh self-supervised. Agar sirf baad mein reward milta hai, toh RL, ya practical system mein aksar ise supervised mein badal dete hain (jaise 'click hua ya nahi' ko label bana ke)."
:::

## Train, validation, test: teen hisse kyun

Agar model ko usi data pe judge karoge jis pe woh train hua, toh woh "ratta maarne" wale student jaisa hai: exam mein wahi sawaal aaye jo usne yaad kiye the, toh 100 marks. Isliye data ko teen hisso mein baantte hain:

| Split | Kis kaam aata hai | Kitni baar dekhte ho | Typical size |
|---|---|---|---|
| **Train** | Parameters seekhna (`w`, `b`, tree ke splits) | Har epoch, baar-baar | 60–80% |
| **Validation** (dev) | Hyperparameters aur model choice: degree, lambda, kaunsa model, kab rukna | Bahut baar, har experiment pe | 10–20% |
| **Test** (holdout) | Final, unbiased estimate: "production mein kitna achha hoga" | **Ek baar**, sab decide hone ke baad | 10–20% |

Do split kyun nahi? Kyunki validation set pe tum **decisions** lete ho. 50 hyperparameter combinations try kiye aur validation pe best wala chuna, toh woh best number thoda lucky hai: tumne validation set ke noise ke hisaab se bhi chuna hai. Validation set dheere-dheere "training data" jaisa ban jaata hai (isko kehte hain validation set pe overfit karna). Test set ek alag, ankhua hissa hai jo sirf aakhir mein ek baar khulta hai, taaki reported number imaandaar ho. Agar test number dekh ke tumne phir se model badla, toh test set bhi validation ban gaya, aur ab tumhare paas koi imaandaar number nahi hai.

```mermaid
flowchart LR
    D["full dataset"] --> SPLIT["split once, fixed seed"]
    SPLIT --> TR["train"]
    SPLIT --> VA["validation"]
    SPLIT --> TE["test: locked away"]
    TR --> FIT["fit parameters"]
    FIT --> EVAL["score on validation"]
    VA --> EVAL
    EVAL -->|"change hyperparameters"| FIT
    EVAL -->|"final choice"| FINAL["refit, then score on test once"]
    TE --> FINAL
```

Kuch practical rules:

- **Split pehle, baaki sab baad mein.** Scaling ke mean/sd, missing value ka fill, vocabulary, feature selection: sab sirf train se seekho (neeche leakage section).
- **Fixed seed** se split karo aur split ko save karo (row ids ki list), taaki kal ka experiment aaj ke se compare ho sake.
- Classification mein **stratified split**: har split mein classes ka ratio same rakho. 3% fraud wale data ko random baantoge toh kisi chhote test set mein 1% aur kisi mein 5% fraud aa sakta hai.
- Bahut bade data (crore rows) pe 98/1/1 bhi chalta hai: 1% bhi lakhon rows hain, estimate stable hai. Chhote data pe teen hisse mehenge padte hain, wahan cross-validation (neeche).
- Test set production jaisa hona chahiye: same time period ke baad ka, same users ka mix, same preprocessing. "Saaf" test set pe 95% aur production pe 70% ka sabse aam reason yahi mismatch hai.

## Underfitting vs overfitting: polynomial fit

Ab generalization ko numbers mein dekhte hain. Asli pattern `y = sin(πx)` hai, plus thoda noise (standard deviation 0.2). Humare paas sirf 12 training points hain. Hum polynomial fit karenge: degree 0 (sirf ek constant), 1 (seedhi line), 3, 5, ..., 11. Degree jitna bada, model utna **flexible** (zyada parameters). Har model ka error training points pe aur 30 alag validation points pe naapte hain (RMSE = root mean squared error, label ki hi unit mein):

```java run
import java.util.*;

public class Main {
    static double truth(double x) { return StrictMath.sin(StrictMath.PI * x); }   // the pattern we hope to learn

    static double[] features(double x, int degree) {                              // [1, x, x^2, ..., x^degree]
        double[] f = new double[degree + 1];
        f[0] = 1;
        for (int i = 1; i <= degree; i++) f[i] = f[i - 1] * x;
        return f;
    }

    // Least squares: solve (X^T X) w = X^T y with Gaussian elimination (partial pivoting)
    static double[] fit(double[] xs, double[] ys, int degree) {
        int p = degree + 1;
        double[][] a = new double[p][p + 1];
        for (int r = 0; r < xs.length; r++) {
            double[] f = features(xs[r], degree);
            for (int i = 0; i < p; i++) {
                for (int j = 0; j < p; j++) a[i][j] += f[i] * f[j];
                a[i][p] += f[i] * ys[r];
            }
        }
        for (int c = 0; c < p; c++) {
            int piv = c;
            for (int r = c + 1; r < p; r++) if (Math.abs(a[r][c]) > Math.abs(a[piv][c])) piv = r;
            double[] t = a[c]; a[c] = a[piv]; a[piv] = t;
            for (int r = c + 1; r < p; r++) {
                double m = a[r][c] / a[c][c];
                for (int k = c; k <= p; k++) a[r][k] -= m * a[c][k];
            }
        }
        double[] w = new double[p];
        for (int r = p - 1; r >= 0; r--) {
            double s = a[r][p];
            for (int k = r + 1; k < p; k++) s -= a[r][k] * w[k];
            w[r] = s / a[r][r];
        }
        return w;
    }

    static double rmse(double[] w, double[] xs, double[] ys) {
        double s = 0;
        for (int i = 0; i < xs.length; i++) {
            double[] f = features(xs[i], w.length - 1);
            double pred = 0;
            for (int k = 0; k < w.length; k++) pred += w[k] * f[k];
            s += (pred - ys[i]) * (pred - ys[i]);
        }
        return StrictMath.sqrt(s / xs.length);
    }

    public static void main(String[] args) {
        Random rnd = new Random(3);
        int nTrain = 12, nVal = 30;
        double[] xt = new double[nTrain], yt = new double[nTrain], xv = new double[nVal], yv = new double[nVal];
        for (int i = 0; i < nTrain; i++) { xt[i] = -1 + 2 * rnd.nextDouble(); yt[i] = truth(xt[i]) + 0.2 * rnd.nextGaussian(); }
        double lo = Arrays.stream(xt).min().getAsDouble(), hi = Arrays.stream(xt).max().getAsDouble();
        for (int i = 0; i < nVal; i++) { xv[i] = lo + (hi - lo) * rnd.nextDouble(); yv[i] = truth(xv[i]) + 0.2 * rnd.nextGaussian(); }

        System.out.println("12 training points, 30 validation points, noise sd 0.2");
        System.out.println("degree  params  train RMSE  val RMSE");
        for (int d : new int[] {0, 1, 3, 5, 7, 9, 11}) {
            double[] w = fit(xt, yt, d);
            System.out.printf(Locale.ROOT, "%6d  %6d  %10.4f  %8.4f%n", d, d + 1, rmse(w, xt, yt), rmse(w, xv, yv));
        }
    }
}
```

```output
12 training points, 30 validation points, noise sd 0.2
degree  params  train RMSE  val RMSE
     0       1      0.8234    0.9025
     1       2      0.4084    0.3744
     3       4      0.1696    0.2098
     5       6      0.1641    0.2120
     7       8      0.1544    0.2655
     9      10      0.0770    0.5582
    11      12      0.0000    5.1134
```

Is table ko interview mein draw karna aana chahiye:

- **Train RMSE hamesha girta hai** jab degree badhta hai: 0.8234 → 0.4084 → 0.1696 → ... → 0.0000. Degree 11 ke 12 parameters hain aur 12 hi points: polynomial har point se **exactly** guzar jaata hai, training error zero. Flexible model training data ko jitna chaahe utna fit kar sakta hai, noise samet.
- **Validation RMSE pehle girta hai, phir badhta hai**: 0.9025 → 0.3744 → **0.2098** (degree 3) → 0.2120 → 0.2655 → 0.5582 → 5.1134. Ye "U" shape hi poori kahani hai.
- **Degree 0 aur 1: underfitting.** Train aur validation dono kharab (0.82/0.90, 0.41/0.37). Model itna simple hai ki asli pattern (ek curve) pakad hi nahi sakta. Train error khud high hai, yahi underfitting ka signature hai.
- **Degree 3–5: sweet spot.** Validation 0.21 ke paas, jo noise level (0.2) ke kareeb hai. Isse neeche koi model nahi ja sakta, kyunki noise predict nahi hota.
- **Degree 9–11: overfitting.** Train error bahut kam (0.0770, 0.0000), validation error bahut zyada (0.5582, 5.1134). Model ne noise ko "pattern" samajh ke yaad kar liya, aur points ke beech mein woh pagalon ki tarah upar-neeche jhoolta hai. Signature: **train aur validation ke beech bada gap**.

| | Train error | Validation error | Gap | Kya karo |
|---|---|---|---|---|
| Underfitting (high bias) | High | High | Chhota | Zyada flexible model, behtar features, kam regularization, zyada training |
| Achha fit | Low | Low (noise ke paas) | Chhota | Ship karo (test set pe confirm karke) |
| Overfitting (high variance) | Very low | High | Bada | Zyada data, regularization, simpler model, early stopping, feature kam karo |

### Bias-variance trade-off

Overfitting ko samjhane ka classic framework. Socho tum same process se **bahut saare** alag training sets banate ho (har baar naye 12 noisy points), aur har ek pe model train karte ho. Ek naye point `x` pe expected squared error teen hisso mein tootta hai:

`expected error = bias² + variance + irreducible noise`

- **Bias**: average model (saare training sets ka average prediction) asli function se kitna door hai. Degree 1 line ka bias bada hai: chahe jitne training sets do, seedhi line sine curve nahi ban sakti. Ye **galat assumption** ki galti hai.
- **Variance**: alag-alag training sets pe model kitna badalta hai. Degree 11 ka variance bada hai: har naye 12 points pe bilkul alag jhoolta hua curve. Ye **data ke noise pe zyada react karne** ki galti hai.
- **Irreducible noise**: data ka apna noise (yahan sd 0.2, yaani variance 0.04). Koi model ise kam nahi kar sakta.

Flexibility badhane se bias ghatta hai aur variance badhta hai; ek point pe dono ka sum minimum hota hai. Isliye "sabse powerful model" hamesha best nahi hota, khaaskar chhote data pe.

```mermaid
flowchart LR
    S["simple model: high bias, low variance"] -->|"more flexibility"| M["balanced: lowest total error"]
    M -->|"more flexibility"| C["complex model: low bias, high variance"]
```

Do baatein jo interview mein extra points dilaati hain:

- **Zyada data variance kam karta hai, bias nahi.** Degree 11 ko 12 ki jagah 10,000 points do toh woh noise yaad nahi kar paayega aur sine ke kaafi paas aayega. Degree 1 ko 10 lakh points do, phir bhi seedhi line hi rahegi. Isliye pehle diagnose karo (gap bada hai ya dono errors high), phir decide karo ki data laana hai ya model badalna hai. **Learning curve** (training set size vs train/val error) yahi dikhata hai: dono curves ek high value pe mil gaye = bias problem, data se fayda nahi; bada gap jo size ke saath ghat raha hai = variance problem, data se fayda.
- Bahut bade neural nets mein ek ajeeb cheez dikhti hai: parameters itne zyada ki training data perfectly fit ho jaata hai, phir bhi test error achha rehta hai (ise "double descent" ke naam se padhoge). Classic U-curve ka matlab ye nahi ki woh galat hai; iska matlab hai ki regularization (implicit bhi, jaise SGD aur early stopping) aur architecture bhi capacity ka hissa hain. Interview mein ek line kaafi hai: "classic trade-off chhote/medium models pe seedha dikhta hai; overparameterised deep nets mein implicit regularization ki wajah se picture zyada complex hai."

::: interview
"Bias-variance trade-off samjhao, aur kaise pata chalega ki model kis side pe hai?" Strong answer: "Expected error = bias² + variance + noise. Bias = model family ki galat assumption, jaise curve pe seedhi line; variance = training data ke noise pe sensitivity, jaise 12 points pe degree 11 polynomial. Flexibility badhao toh bias ghatta hai aur variance badhta hai. Diagnose karne ke liye train aur validation error compare karta hoon: dono high aur paas = high bias, underfitting; train bahut low aur validation high, bada gap = high variance, overfitting. High variance ke liye zyada data, regularization, early stopping ya simpler model; high bias ke liye richer model, better features ya kam regularization. Learning curve banake dekh sakte hain ki zyada data se fayda hoga ya nahi."
:::

## Cross-validation: chhote data pe imaandaar estimate

Ek fixed validation split ki do problems hain: chhote data pe woh **mehenga** hai (20% data training se bahar), aur **noisy** hai (validation mein kaunse 4 points aaye, us luck pe number depend karta hai). **k-fold cross-validation** dono ko kam karta hai:

1. Data ko shuffle karke `k` barabar hisso (folds) mein baanto.
2. `k` baar: ek fold validation, baaki `k − 1` folds pe train.
3. `k` validation scores ka mean (aur spread) report karo.

Har row ek baar validation mein aati hai aur `k − 1` baar training mein. Model choose karne ke baad, chosen hyperparameters ke saath **poore** train data pe ek final model refit karte hain, aur test set pe ek baar naapte hain. Neeche 20 rows pe 5-fold CV se polynomial degree chuna gaya:

```java run
import java.util.*;

public class Main {
    static double truth(double x) { return StrictMath.sin(StrictMath.PI * x); }   // the pattern we hope to learn

    static double[] features(double x, int degree) {                              // [1, x, x^2, ..., x^degree]
        double[] f = new double[degree + 1];
        f[0] = 1;
        for (int i = 1; i <= degree; i++) f[i] = f[i - 1] * x;
        return f;
    }

    // Least squares: solve (X^T X) w = X^T y with Gaussian elimination (partial pivoting)
    static double[] fit(double[] xs, double[] ys, int degree) {
        int p = degree + 1;
        double[][] a = new double[p][p + 1];
        for (int r = 0; r < xs.length; r++) {
            double[] f = features(xs[r], degree);
            for (int i = 0; i < p; i++) {
                for (int j = 0; j < p; j++) a[i][j] += f[i] * f[j];
                a[i][p] += f[i] * ys[r];
            }
        }
        for (int c = 0; c < p; c++) {
            int piv = c;
            for (int r = c + 1; r < p; r++) if (Math.abs(a[r][c]) > Math.abs(a[piv][c])) piv = r;
            double[] t = a[c]; a[c] = a[piv]; a[piv] = t;
            for (int r = c + 1; r < p; r++) {
                double m = a[r][c] / a[c][c];
                for (int k = c; k <= p; k++) a[r][k] -= m * a[c][k];
            }
        }
        double[] w = new double[p];
        for (int r = p - 1; r >= 0; r--) {
            double s = a[r][p];
            for (int k = r + 1; k < p; k++) s -= a[r][k] * w[k];
            w[r] = s / a[r][r];
        }
        return w;
    }

    static double rmse(double[] w, double[] xs, double[] ys) {
        double s = 0;
        for (int i = 0; i < xs.length; i++) {
            double[] f = features(xs[i], w.length - 1);
            double pred = 0;
            for (int k = 0; k < w.length; k++) pred += w[k] * f[k];
            s += (pred - ys[i]) * (pred - ys[i]);
        }
        return StrictMath.sqrt(s / xs.length);
    }

    public static void main(String[] args) {
        Random rnd = new Random(3);
        int n = 20, nTest = 30, k = 5;
        double[] x = new double[n], y = new double[n];
        for (int i = 0; i < n; i++) { x[i] = -1 + 2 * rnd.nextDouble(); y[i] = truth(x[i]) + 0.2 * rnd.nextGaussian(); }
        double lo = Arrays.stream(x).min().getAsDouble(), hi = Arrays.stream(x).max().getAsDouble();
        double[] xTest = new double[nTest], yTest = new double[nTest];
        for (int i = 0; i < nTest; i++) { xTest[i] = lo + (hi - lo) * rnd.nextDouble(); yTest[i] = truth(xTest[i]) + 0.2 * rnd.nextGaussian(); }

        // Shuffle row indices once (fixed seed), then cut them into k folds of 4 rows each
        List<Integer> idx = new ArrayList<>();
        for (int i = 0; i < n; i++) idx.add(i);
        Collections.shuffle(idx, new Random(42));

        System.out.println("5-fold CV on 20 rows (each fold: train on 16, validate on 4)");
        System.out.printf("%-6s %-35s  %6s %5s%n", "degree", "  fold 1 ... fold 5 RMSE", "mean", "sd");
        int bestDegree = -1;
        double bestMean = Double.MAX_VALUE;
        for (int d = 0; d <= 9; d++) {
            double[] scores = new double[k];
            for (int f = 0; f < k; f++) {
                List<Integer> valIdx = idx.subList(f * n / k, (f + 1) * n / k);
                List<Double> tx = new ArrayList<>(), ty = new ArrayList<>();
                List<Double> vx = new ArrayList<>(), vy = new ArrayList<>();
                for (int i = 0; i < n; i++) {
                    if (valIdx.contains(i)) { vx.add(x[i]); vy.add(y[i]); } else { tx.add(x[i]); ty.add(y[i]); }
                }
                double[] w = fit(toArray(tx), toArray(ty), d);
                scores[f] = rmse(w, toArray(vx), toArray(vy));
            }
            double mean = Arrays.stream(scores).average().getAsDouble();
            double sd = StrictMath.sqrt(Arrays.stream(scores).map(s -> (s - mean) * (s - mean)).sum() / (k - 1));
            StringBuilder sb = new StringBuilder();
            for (double s : scores) sb.append(String.format(Locale.ROOT, "%7.3f", s));
            System.out.printf(Locale.ROOT, "%6d %s  %6.3f %5.3f%n", d, sb, mean, sd);
            if (mean < bestMean) { bestMean = mean; bestDegree = d; }
        }
        double[] finalW = fit(x, y, bestDegree);          // refit the chosen degree on all 20 rows
        System.out.printf(Locale.ROOT, "chosen degree %d; refit on all 20 rows; test RMSE (30 untouched rows) = %.4f%n",
                bestDegree, rmse(finalW, xTest, yTest));
    }

    static double[] toArray(List<Double> l) { return l.stream().mapToDouble(Double::doubleValue).toArray(); }
}
```

```output
5-fold CV on 20 rows (each fold: train on 16, validate on 4)
degree   fold 1 ... fold 5 RMSE               mean    sd
     0   0.487  1.050  0.969  0.668  0.922   0.819 0.234
     1   0.168  0.466  0.715  0.316  0.505   0.434 0.206
     2   0.254  0.503  1.108  0.408  0.489   0.552 0.326
     3   0.209  0.230  0.339  0.096  0.303   0.235 0.094
     4   0.209  0.254  0.213  0.088  0.312   0.215 0.082
     5   0.214  0.261  0.638  0.110  0.340   0.313 0.200
     6   0.206  0.236  3.220  0.224  0.361   0.849 1.327
     7   0.221  0.233  2.124  0.296  0.357   0.646 0.828
     8   0.237  0.232 46.872  0.793  0.346   9.696 20.783
     9   0.218  0.282 54.950  1.190  0.292  11.386 24.356
chosen degree 4; refit on all 20 rows; test RMSE (30 untouched rows) = 0.2044
```

Padho:

- Degree 4 ka mean CV RMSE 0.215 sabse kam hai (degree 3: 0.235), toh degree 4 chuna. Final model ne 30 alag test rows pe 0.2044 diya, noise level (0.2) ke paas: CV ka estimate sahi direction mein tha.
- **Fold 3** dekho: degree 6 pe 3.220, degree 9 pe 54.950. Us fold ke 4 validation points mein se do (x = 0.78 aur 0.89) baaki 16 training points ki range (sabse bada x = 0.69) ke bahar hain, aur flexible polynomial range ke bahar phat jaata hai (extrapolation). Ek single validation split mein yahi fold aata toh tum kuch aur hi conclusion nikaalte. Isliye CV mein **mean ke saath spread (sd) bhi dekho**: degree 9 ka sd 24.356 chilla ke bata raha hai ki ye model unstable hai.
- Har degree ke liye 5 fits hue, kul 50. CV ki keemat yahi hai: `k` guna training compute. Isliye bade data pe (ya bade neural nets pe) ek fixed validation split hi chalta hai, aur CV chhote/medium tabular data ka tool hai.

CV ke variants jo interview mein naam se poochhe jaate hain:

| Variant | Kab | Kyun |
|---|---|---|
| **k-fold** (k = 5 ya 10) | Default, i.i.d. rows | Bias aur compute ka achha balance |
| **Stratified k-fold** | Classification, khaaskar imbalanced | Har fold mein class ratio same |
| **Group k-fold** | Ek user/patient/device ki kai rows | Ek group ki saari rows ek hi fold mein (neeche leakage demo) |
| **Time series split** (rolling / expanding window) | Time-ordered data | Hamesha past pe train, future pe validate |
| **Leave-one-out** (k = n) | Bahut chhota data | Har row ek baar akeli validation; mehenga aur high variance estimate |
| **Nested CV** | Tuning **aur** imaandaar estimate dono chahiye, chhote data pe | Andar wala loop hyperparameters chunta hai, bahar wala unka score deta hai |

::: warn
CV ke andar **jo bhi data se seekha jaata hai, woh har fold ke andar dobara seekho**: scaling, imputation, feature selection, target encoding, oversampling. Agar ye poore data pe ek baar karke phir CV chalaya, toh har validation fold ne training mein jhaank liya. Neeche leakage demo mein isi galti se pure noise pe 87.5% accuracy aa jaati hai.
:::

## Time-based splits: future se past predict mat karo

Bahut saare asli problems time ke saath chalte hain: demand forecasting, fraud, churn, CTR, delivery time. Yahan random split ek **chhupi hui galti** hai. Random split mein test set ki ek Tuesday ki row ke liye training mein Wednesday aur Thursday ki rows hain: model ne "future" dekh liya. Production mein aisa kabhi nahi hoga; model hamesha past pe train hoke future pe chalega.

Rules:

- **Train = ek cut-off date se pehle, validation/test = uske baad.** Jaise Jan–Sep train, Oct validation, Nov test.
- **Rolling evaluation**: kai cut-offs pe repeat karo (train Jan–Jun → test Jul; train Jan–Jul → test Aug; ...). Isse pata chalta hai ki model time ke saath kitna stable hai.
- **Gap rakho** jab label der se aata hai. Fraud ka chargeback 30–60 din baad aata hai; toh 30 Sep ko train karne wale model ke paas 1 Sep ke baad ke transactions ke pakke labels nahi hain. Training data ka end label-delay jitna pehle rakho, warna haal ke examples "not fraud" dikhenge sirf isliye ki unka chargeback abhi aaya nahi.
- **Features bhi us waqt tak ke hon.** Row 10 March ki hai toh "customer ke last 30 din ke orders" 10 March tak ke hone chahiye, aaj tak ke nahi. Ye **point-in-time correctness** hai; feature stores iske liye bane hain ([ml-08](#/topic/ml-08)).
- Time split ka number random split se **aksar kharab** aata hai. Ye bura nahi, sach hai. Random split ka number optimistic tha.

## Data leakage: jab model ko jawab pehle se pata ho

**Leakage** = training ya evaluation mein model ko aisi information mil gayi jo prediction ke waqt asli duniya mein uske paas nahi hogi. Nateeja: offline metrics shandaar, production mein model fail. Ye ML ka sabse mehenga bug hai, kyunki saare dashboards green dikhte hain. Paanch roop:

| Leakage | Kya hota hai | Example | Bachav |
|---|---|---|---|
| **Target leakage** | Feature mein label ka "baad ka" asar hai | Churn model mein `cancellation_reason` ya `refund_after_cancel`; loan default model mein `collections_calls_count` | Har feature ke liye poochho: "prediction ke waqt ye value maujood hogi?" |
| **Train-test contamination** | Test rows ka koi hissa training mein ghus gaya | Same row dono mein; test set pe tune kiya; LLM ke pretraining data mein benchmark ke sawaal | Split pehle, test locked, hashes se overlap check |
| **Preprocessing poore data pe fit** | Mean/sd, vocabulary, feature selection, imputation ne test rows dekhi | Poore data pe `StandardScaler.fit`; poore data pe top features chune | Pipeline: fit sirf train (ya har CV fold ke train) pe |
| **Duplicates / groups across splits** | Same entity ki near-identical rows dono taraf | Ek customer ki 3 rows; same image ke crops; same document ke chunks | Group split (user id, patient id, document id), dedupe |
| **Future information** | Random split time-ordered data pe; features "aaj" tak ke | Kal ki rows se aaj predict; 30-day aggregate jo row ke baad ka data bhi ginta hai | Time split, point-in-time features, label-delay gap |

### Demo 1: noise pe 87.5% accuracy

40 rows, 500 features, **sab pure random noise**, aur labels bhi random (aadhe 0, aadhe 1). Koi bhi imaandaar model yahan 50% ke aas-paas hi aayega. Ab classic galti: pehle **poore data** pe dekh lo kaunse 10 features labels se sabse zyada "correlated" lagte hain, phir un 10 pe 5-fold CV chalao. Saath mein sahi tareeka: har fold ke andar, sirf us fold ke training rows pe features chuno.

```java run
import java.util.*;

public class Main {
    static final int N = 40, P = 500, TOP = 10, K = 5;

    // Score each feature by |mean(class 1) - mean(class 0)| over the given rows; return the TOP best features
    static int[] selectFeatures(double[][] X, int[] y, List<Integer> rows) {
        Integer[] order = new Integer[P];
        double[] score = new double[P];
        for (int j = 0; j < P; j++) {
            double s1 = 0, s0 = 0; int n1 = 0, n0 = 0;
            for (int r : rows) { if (y[r] == 1) { s1 += X[r][j]; n1++; } else { s0 += X[r][j]; n0++; } }
            score[j] = Math.abs(s1 / n1 - s0 / n0);
            order[j] = j;
        }
        Arrays.sort(order, (a, b) -> Double.compare(score[b], score[a]));
        int[] top = new int[TOP];
        for (int i = 0; i < TOP; i++) top[i] = order[i];
        return top;
    }

    // Nearest-centroid classifier on the chosen features: fit on trainRows, return accuracy on testRows
    static double accuracy(double[][] X, int[] y, int[] feats, List<Integer> trainRows, List<Integer> testRows) {
        double[][] c = new double[2][feats.length];
        int[] cnt = new int[2];
        for (int r : trainRows) { cnt[y[r]]++; for (int i = 0; i < feats.length; i++) c[y[r]][i] += X[r][feats[i]]; }
        for (int k = 0; k < 2; k++) for (int i = 0; i < feats.length; i++) c[k][i] /= cnt[k];
        int correct = 0;
        for (int r : testRows) {
            double d0 = 0, d1 = 0;
            for (int i = 0; i < feats.length; i++) {
                double v = X[r][feats[i]];
                d0 += (v - c[0][i]) * (v - c[0][i]);
                d1 += (v - c[1][i]) * (v - c[1][i]);
            }
            if ((d1 < d0 ? 1 : 0) == y[r]) correct++;
        }
        return (double) correct / testRows.size();
    }

    public static void main(String[] args) {
        Random rnd = new Random(42);
        double[][] X = new double[N][P];
        int[] y = new int[N];
        for (int r = 0; r < N; r++) {
            for (int j = 0; j < P; j++) X[r][j] = rnd.nextGaussian();    // pure noise features
            y[r] = r % 2;                                                  // labels have NOTHING to do with X
        }
        List<Integer> idx = new ArrayList<>();
        for (int i = 0; i < N; i++) idx.add(i);
        Collections.shuffle(idx, new Random(1));

        List<Integer> all = new ArrayList<>(idx);
        int[] leakyFeats = selectFeatures(X, y, all);                     // WRONG: looked at every label first
        double leaky = 0, honest = 0;
        for (int f = 0; f < K; f++) {
            List<Integer> test = idx.subList(f * N / K, (f + 1) * N / K);
            List<Integer> train = new ArrayList<>(idx);
            train.removeAll(test);
            leaky += accuracy(X, y, leakyFeats, train, test);
            int[] foldFeats = selectFeatures(X, y, train);                // RIGHT: select inside the fold
            honest += accuracy(X, y, foldFeats, train, test);
        }
        System.out.println("40 rows, 500 random features, random labels (true accuracy = 50%)");
        System.out.printf(Locale.ROOT, "select top-10 features on ALL rows, then 5-fold CV : %.1f%%%n", 100 * leaky / K);
        System.out.printf(Locale.ROOT, "select top-10 features inside each training fold   : %.1f%%%n", 100 * honest / K);
    }
}
```

```output
40 rows, 500 random features, random labels (true accuracy = 50%)
select top-10 features on ALL rows, then 5-fold CV : 87.5%
select top-10 features inside each training fold   : 52.5%
```

Same data, same model, same CV. Farak sirf itna ki feature selection **kahan** hua:

- Poore data pe selection: **87.5%**. 500 random features mein se kuch sirf luck se in 40 labels ke saath "correlated" dikhenge, test rows ke labels samet. Unhe chun ke CV chalaya toh har validation fold ke labels pehle hi selection mein use ho chuke the. CV ne ek aisa pattern "confirm" kiya jo exist hi nahi karta.
- Fold ke andar selection: **52.5%**, yaani coin flip, jo sach hai.

Ye demo is chapter ka sabse important lesson hai: **CV tabhi imaandaar hai jab poori pipeline (preprocessing + selection + model) har fold ke andar dobara chale.** Bahut saare features aur kam rows (genomics, text, wide tabular data) mein ye galti sabse zyada nuksaan karti hai.

### Demo 2: ek customer ki rows dono taraf

12 customers, har customer ki 3 lagbhag identical rows (jaise teen mahino ke snapshots). Churn label har customer ka hai aur uske features se koi rishta **nahi** hai (jaan-boojh ke, taaki sach 50% ho). Model 1-nearest-neighbour hai: test row ka label = training mein sabse paas wali row ka label.

```java run
import java.util.*;

public class Main {
    static final int CUSTOMERS = 12, ROWS_PER = 3, N = CUSTOMERS * ROWS_PER, F = 4, K = 4;

    // 1-nearest-neighbour: predict the label of the closest training row
    static int predict(double[][] X, int[] y, List<Integer> train, int row) {
        int best = -1; double bestD = Double.MAX_VALUE;
        for (int t : train) {
            double d = 0;
            for (int j = 0; j < F; j++) d += (X[row][j] - X[t][j]) * (X[row][j] - X[t][j]);
            if (d < bestD) { bestD = d; best = t; }
        }
        return y[best];
    }

    static double cv(double[][] X, int[] y, List<List<Integer>> folds) {
        int correct = 0, total = 0;
        for (List<Integer> test : folds) {
            List<Integer> train = new ArrayList<>();
            for (List<Integer> other : folds) if (other != test) train.addAll(other);
            for (int r : test) { if (predict(X, y, train, r) == y[r]) correct++; total++; }
        }
        return 100.0 * correct / total;
    }

    public static void main(String[] args) {
        Random rnd = new Random(42);
        double[][] X = new double[N][F];
        int[] y = new int[N], customer = new int[N];
        for (int c = 0; c < CUSTOMERS; c++) {
            double[] profile = new double[F];
            for (int j = 0; j < F; j++) profile[j] = rnd.nextGaussian();
            int label = c % 2;                                   // churned or not: unrelated to the profile
            for (int k = 0; k < ROWS_PER; k++) {                 // 3 near-identical rows per customer
                int r = c * ROWS_PER + k;
                for (int j = 0; j < F; j++) X[r][j] = profile[j] + 0.05 * rnd.nextGaussian();
                y[r] = label;
                customer[r] = c;
            }
        }

        // Split A: shuffle ROWS into 4 folds (a customer's rows land in different folds)
        List<Integer> rows = new ArrayList<>();
        for (int i = 0; i < N; i++) rows.add(i);
        Collections.shuffle(rows, new Random(7));
        List<List<Integer>> rowFolds = new ArrayList<>();
        for (int f = 0; f < K; f++) rowFolds.add(new ArrayList<>(rows.subList(f * N / K, (f + 1) * N / K)));

        // Split B: shuffle CUSTOMERS into 4 folds (all rows of a customer stay together)
        List<Integer> custs = new ArrayList<>();
        for (int c = 0; c < CUSTOMERS; c++) custs.add(c);
        Collections.shuffle(custs, new Random(7));
        List<List<Integer>> groupFolds = new ArrayList<>();
        for (int f = 0; f < K; f++) {
            List<Integer> fold = new ArrayList<>();
            for (int c : custs.subList(f * CUSTOMERS / K, (f + 1) * CUSTOMERS / K))
                for (int k = 0; k < ROWS_PER; k++) fold.add(c * ROWS_PER + k);
            groupFolds.add(fold);
        }

        int shared = 0;
        for (List<Integer> test : rowFolds)
            for (int r : test) {
                boolean twin = false;
                for (List<Integer> other : rowFolds) if (other != test) for (int t : other) if (customer[t] == customer[r]) twin = true;
                if (twin) shared++;
            }
        System.out.println("12 customers x 3 near-duplicate rows; churn label is random per customer");
        System.out.println("test rows whose customer also has a row in train (row split): " + shared + "/" + N);
        System.out.printf(Locale.ROOT, "1-NN accuracy, random row split   : %.1f%%%n", cv(X, y, rowFolds));
        System.out.printf(Locale.ROOT, "1-NN accuracy, split by customer  : %.1f%%%n", cv(X, y, groupFolds));
    }
}
```

```output
12 customers x 3 near-duplicate rows; churn label is random per customer
test rows whose customer also has a row in train (row split): 33/36
1-NN accuracy, random row split   : 100.0%
1-NN accuracy, split by customer  : 47.2%
```

- Random row split mein 36 mein se 33 test rows ka "judwa" (same customer ki doosri row) training mein hai. 1-NN ko bas woh judwa dhoondhna hai, aur label copy: **100%**. Model ne churn nahi seekha, customer pehchaanna seekha.
- Customer ke hisaab se split (group k-fold): **47.2%**, coin flip ke paas, jo sach hai.
- Production mein model naye customers pe chalega, jinki koi row training mein nahi thi. Toh sahi evaluation woh hai jo "naye customer" ko simulate kare. Rule: **jis unit pe generalize karna hai, us unit pe split karo** (user, patient, device, document, session).

::: interview
"Tumhare model ka offline AUC 0.99 hai par production mein bekaar. Kya check karoge?" Strong answer: "Pehla shak leakage pe. Main har top feature ke liye poochhunga ki prediction ke waqt ye value available thi ya label ke baad bani, target leakage; feature importance mein ek feature baaki sab se bahut aage ho toh woh red flag hai. Phir split: kya same user ya same entity ki rows train aur test dono mein thi; kya time-ordered data random split hua; kya scaling, imputation ya feature selection poore data pe fit hua. Phir training-serving skew: offline features aur online features alag code se ya alag freshness se ban rahe hain kya. Fix: group ya time split, pipeline sirf train pe fit, point-in-time feature joins, aur ek shadow deployment jahan production features pe offline wala score compare ho."
:::

Training-serving skew (offline aur online features ka alag-alag code ya alag data se banna) leakage ka cousin hai: model ko training mein ek duniya dikhi, production mein doosri. Uski detail aur demo [ml-08](#/topic/ml-08) mein.

## Regularization: model ko "simple" rehne pe majboor karna

Overfitting ka ek seedha ilaaj hai: model ko bolo ki **training loss kam karo, par complex hone ki keemat chukao**. Loss mein ek penalty jodo:

`total loss = data loss + λ · penalty(weights)`

`λ` (lambda) ek hyperparameter hai: 0 matlab koi regularization nahi, bahut bada matlab model lagbhag kuch nahi seekhta (sab weights zero ki taraf). Validation (ya CV) se chunte ho.

### L2 (ridge, weight decay)

Penalty = weights ke squares ka sum, `Σ wⱼ²`. Bade weights mehenge hain, toh model chhote, "smooth" weights pasand karta hai. Overfit polynomial ki pehchaan hi ye thi ki uske weights bahut bade the (aur ek-doosre ko cancel karte hue jhoolte the). Linear regression mein L2 ka closed form bhi simple hai: `(XᵀX + λI) w = Xᵀy`. `λI` jodne se matrix behtar conditioned ho jaata hai, isliye ridge numerically bhi zyada stable hai. Wahi degree 9 polynomial, wahi 12 points, alag `λ`:

```java run
import java.util.*;

public class Main {
    static double truth(double x) { return StrictMath.sin(StrictMath.PI * x); }   // the pattern we hope to learn

    static double[] features(double x, int degree) {                              // [1, x, x^2, ..., x^degree]
        double[] f = new double[degree + 1];
        f[0] = 1;
        for (int i = 1; i <= degree; i++) f[i] = f[i - 1] * x;
        return f;
    }

    // Ridge: solve (X^T X + lambda * I) w = X^T y; the bias w[0] is not penalised
    static double[] fit(double[] xs, double[] ys, int degree, double lambda) {
        int p = degree + 1;
        double[][] a = new double[p][p + 1];
        for (int r = 0; r < xs.length; r++) {
            double[] f = features(xs[r], degree);
            for (int i = 0; i < p; i++) {
                for (int j = 0; j < p; j++) a[i][j] += f[i] * f[j];
                a[i][p] += f[i] * ys[r];
            }
        }
        for (int i = 1; i < p; i++) a[i][i] += lambda;
        for (int c = 0; c < p; c++) {
            int piv = c;
            for (int r = c + 1; r < p; r++) if (Math.abs(a[r][c]) > Math.abs(a[piv][c])) piv = r;
            double[] t = a[c]; a[c] = a[piv]; a[piv] = t;
            for (int r = c + 1; r < p; r++) {
                double m = a[r][c] / a[c][c];
                for (int k = c; k <= p; k++) a[r][k] -= m * a[c][k];
            }
        }
        double[] w = new double[p];
        for (int r = p - 1; r >= 0; r--) {
            double s = a[r][p];
            for (int k = r + 1; k < p; k++) s -= a[r][k] * w[k];
            w[r] = s / a[r][r];
        }
        return w;
    }

    static double rmse(double[] w, double[] xs, double[] ys) {
        double s = 0;
        for (int i = 0; i < xs.length; i++) {
            double[] f = features(xs[i], w.length - 1);
            double pred = 0;
            for (int k = 0; k < w.length; k++) pred += w[k] * f[k];
            s += (pred - ys[i]) * (pred - ys[i]);
        }
        return StrictMath.sqrt(s / xs.length);
    }

    public static void main(String[] args) {
        Random rnd = new Random(3);
        int nTrain = 12, nVal = 30;
        double[] xt = new double[nTrain], yt = new double[nTrain], xv = new double[nVal], yv = new double[nVal];
        for (int i = 0; i < nTrain; i++) { xt[i] = -1 + 2 * rnd.nextDouble(); yt[i] = truth(xt[i]) + 0.2 * rnd.nextGaussian(); }
        double lo = Arrays.stream(xt).min().getAsDouble(), hi = Arrays.stream(xt).max().getAsDouble();
        for (int i = 0; i < nVal; i++) { xv[i] = lo + (hi - lo) * rnd.nextDouble(); yv[i] = truth(xv[i]) + 0.2 * rnd.nextGaussian(); }

        System.out.println("degree 9 polynomial, same 12 training points");
        System.out.println("lambda   train RMSE  val RMSE  largest |w|");
        for (double lam : new double[] {0, 0.0001, 0.001, 0.01, 0.1, 1, 10}) {
            double[] w = fit(xt, yt, 9, lam);
            double big = 0;
            for (int k = 1; k < w.length; k++) big = Math.max(big, Math.abs(w[k]));
            System.out.printf(Locale.ROOT, "%-7s  %10.4f  %8.4f  %11.2f%n",
                    java.math.BigDecimal.valueOf(lam).stripTrailingZeros().toPlainString(), rmse(w, xt, yt), rmse(w, xv, yv), big);
        }
    }
}
```

```output
degree 9 polynomial, same 12 training points
lambda   train RMSE  val RMSE  largest |w|
0            0.0770    0.5582       406.43
0.0001       0.1579    0.2212         5.99
0.001        0.1644    0.2112         3.69
0.01         0.1744    0.2144         2.53
0.1          0.2267    0.2673         1.96
1            0.4026    0.4550         1.12
10           0.6694    0.7478         0.32
```

- `λ = 0`: plain degree 9, validation 0.5582, aur sabse bada weight **406.43**. Itne bade weights ka matlab hai ki curve bahut tezi se upar-neeche ho raha hai.
- `λ = 0.001`: validation **0.2112**, lagbhag degree 3 jitna achha (0.2098), jabki model abhi bhi degree 9 hai. Sabse bada weight 3.69. Matlab: **regularization ne flexible model ko simple model jaisa behave karwaya**, bina degree badle.
- `λ = 10`: train 0.6694, validation 0.7478: itna zyada penalty ki model underfit ho gaya. `λ` badhana = bias badhana, variance ghatana. Bias-variance ka wahi knob, alag haath se.
- Ek detail: bias term `w₀` ko penalise nahi karte (code mein `i = 1` se), warna model poore data ka average level bhi nahi pakad paata.

### L1 (lasso) aur exact zeros

Penalty = weights ke absolute values ka sum, `Σ |wⱼ|`. Fark chhota lagta hai par asar bada: **L1 kai weights ko bilkul zero kar deta hai**, yaani apne aap feature selection. L2 sab weights ko thoda-thoda chhota karta hai, par kisi ko exactly zero nahi. Neeche 20 rows, 6 features, jismein sirf `x1` (asli weight 3) aur `x2` (asli weight −2) matter karte hain; `x3..x6` noise hain:

```java run
import java.util.*;

public class Main {
    static final int N = 20, P = 6;

    // Ridge: minimise (1/n)*sum (y - Xw)^2 + lambda*|w|^2  ->  (X^T X / n + lambda*I) w = X^T y / n
    static double[] ridge(double[][] X, double[] y, double lambda) {
        double[][] a = new double[P][P + 1];
        for (int r = 0; r < N; r++)
            for (int i = 0; i < P; i++) {
                for (int j = 0; j < P; j++) a[i][j] += X[r][i] * X[r][j] / N;
                a[i][P] += X[r][i] * y[r] / N;
            }
        for (int i = 0; i < P; i++) a[i][i] += lambda;
        for (int c = 0; c < P; c++)                                   // Gaussian elimination (matrix is SPD)
            for (int r = c + 1; r < P; r++) {
                double m = a[r][c] / a[c][c];
                for (int k = c; k <= P; k++) a[r][k] -= m * a[c][k];
            }
        double[] w = new double[P];
        for (int r = P - 1; r >= 0; r--) {
            double s = a[r][P];
            for (int k = r + 1; k < P; k++) s -= a[r][k] * w[k];
            w[r] = s / a[r][r];
        }
        return w;
    }

    // Lasso: minimise (1/(2n))*sum (y - Xw)^2 + lambda*sum|w_j|, by coordinate descent (fixed 200 sweeps)
    static double[] lasso(double[][] X, double[] y, double lambda) {
        double[] w = new double[P];
        for (int sweep = 0; sweep < 200; sweep++) {
            for (int j = 0; j < P; j++) {
                double rho = 0, z = 0;
                for (int r = 0; r < N; r++) {
                    double partial = y[r];
                    for (int k = 0; k < P; k++) if (k != j) partial -= w[k] * X[r][k];
                    rho += X[r][j] * partial / N;
                    z += X[r][j] * X[r][j] / N;
                }
                w[j] = softThreshold(rho, lambda) / z;                 // this step is what makes exact zeros
            }
        }
        return w;
    }

    static double softThreshold(double rho, double lambda) {
        if (rho > lambda) return rho - lambda;
        if (rho < -lambda) return rho + lambda;
        return 0.0;
    }

    static String row(String name, double[] w) {
        StringBuilder sb = new StringBuilder(String.format("%-14s", name));
        for (double v : w) sb.append(String.format(Locale.ROOT, "%8.3f", v == 0 ? 0.0 : v));   // avoid "-0.000"
        return sb.toString();
    }

    public static void main(String[] args) {
        Random rnd = new Random(7);
        double[][] X = new double[N][P];
        double[] y = new double[N];
        for (int r = 0; r < N; r++) {
            for (int j = 0; j < P; j++) X[r][j] = rnd.nextGaussian();
            y[r] = 3 * X[r][0] - 2 * X[r][1] + 0.5 * rnd.nextGaussian();   // only x1 and x2 matter
        }
        System.out.println("true weights: x1 = 3, x2 = -2, x3..x6 = 0");
        System.out.println("model                x1      x2      x3      x4      x5      x6");
        System.out.println(row("plain LS", ridge(X, y, 0)));
        System.out.println(row("L2 lambda 0.1", ridge(X, y, 0.1)));
        System.out.println(row("L2 lambda 1", ridge(X, y, 1)));
        System.out.println(row("L1 lambda 0.1", lasso(X, y, 0.1)));
        System.out.println(row("L1 lambda 0.5", lasso(X, y, 0.5)));
    }
}
```

```output
true weights: x1 = 3, x2 = -2, x3..x6 = 0
model                x1      x2      x3      x4      x5      x6
plain LS         2.723  -2.048  -0.048   0.056  -0.074   0.042
L2 lambda 0.1    2.403  -1.816   0.033   0.045  -0.002   0.053
L2 lambda 1      1.170  -0.926   0.126   0.057   0.059   0.029
L1 lambda 0.1    2.571  -1.947   0.000   0.000   0.000   0.000
L1 lambda 0.5    2.023  -1.507   0.000   0.000   0.000   0.000
```

- **Plain least squares**: noise features ko bhi chhote non-zero weights mile (−0.048, 0.056, −0.074, 0.042). Model ne 20 rows ke random patterns pakde.
- **L2**: `λ = 1` pe `x1` 2.723 se 1.170 tak sikud gaya, par `x3..x6` mein se koi bhi exactly zero nahi; `x3` toh 0.126 tak badh bhi gaya (features aapas mein thode correlated hain, toh shrinkage weight ko ek se doosre pe khisaka deta hai). L2 "sabko thoda chhota" karta hai, "kuch ko hatao" nahi.
- **L1 `λ = 0.1`**: `x3..x6` **exactly 0.000**, aur `x1 = 2.571`, `x2 = −1.947` asli values ke paas. Model ne khud bata diya ki sirf do features kaam ke hain. `λ = 0.5` pe bhi wahi do bache, bas aur zyada sikude (2.023, −1.507): L1 bhi bade weights ko shrink karta hai, isliye kabhi-kabhi "pehle L1 se features chuno, phir bina penalty refit" karte hain.
- Exact zero kyun? Coordinate descent ka **soft-threshold** step dekho: agar kisi feature ka "pull" `|ρ|` `λ` se chhota hai, toh weight seedha 0. L2 ka gradient `2λw` zero ke paas khud chhota ho jaata hai, toh woh weight ko zero ki taraf dheere-dheere dhakelta hai par kabhi pahunchata nahi. Geometry wala jawab: L1 ka constraint region ek diamond hai jiske kone axes pe hain, aur loss ke contours aksar kone pe hi chhoote hain.
- Dhyan do: dono penalties alag scale pe hain (L2 code mein mean squared error, L1 mein half MSE), toh "L2 λ = 0.1" aur "L1 λ = 0.1" compare karne wale numbers nahi hain. Har ek ka `λ` apne aap CV se chuno.

| | L2 (ridge / weight decay) | L1 (lasso) |
|---|---|---|
| Penalty | `λ Σ w²` | `λ Σ |w|` |
| Weights pe asar | Sab chhote, koi exactly zero nahi | Kai exactly zero (sparse) |
| Kab achha | Bahut saare chhote-chhote useful features; correlated features (weight baant deta hai) | Bahut features, kuch hi useful; interpretability; feature selection |
| Correlated features | Dono ko barabar-sa weight | Aksar ek ko chun ke doosre ko zero (kaunsa, ye unstable) |
| Combo | **Elastic net** = L1 + L2 dono, dono ke fayde |

::: warn
Regularization se pehle **features scale karo**. Penalty saare weights ko ek hi `λ` se daba rahi hai; agar ek feature rupees mein hai (values lakhon mein, weight chhota) aur doosra years mein (weight bada), toh penalty bina wajah years wale feature ko zyada sazaa degi. Standardization ke baad hi "chhota weight = kam important" ka matlab banta hai.
:::

Neural nets mein L2 ka naam aksar **weight decay** hai, aur Adam jaise optimizers ke saath "L2 in the loss" aur "decoupled weight decay" (AdamW) barabar nahi rehte. Ye optimizer wali detail [ml-04](#/topic/ml-04) mein.

### Early stopping

Gradient descent zero weights se shuru hota hai (sabse simple model) aur har step ke saath training data ko zyada fit karta hai. Toh "kitne steps chalaye" khud ek complexity knob hai. **Early stopping**: har epoch ke baad validation error dekho, aur jab woh kuch der (`patience`) tak behtar na ho toh ruk jao, aur **best epoch wale weights** wapas lo. Wahi degree 9 polynomial, ab closed form ki jagah gradient descent se:

```java run
import java.util.*;

public class Main {
    static double truth(double x) { return StrictMath.sin(StrictMath.PI * x); }

    static double[] features(double x, int degree) {
        double[] f = new double[degree + 1];
        f[0] = 1;
        for (int i = 1; i <= degree; i++) f[i] = f[i - 1] * x;
        return f;
    }

    static double rmse(double[] w, double[][] X, double[] y) {
        double s = 0;
        for (int r = 0; r < X.length; r++) {
            double p = 0;
            for (int i = 0; i < w.length; i++) p += w[i] * X[r][i];
            s += (p - y[r]) * (p - y[r]);
        }
        return StrictMath.sqrt(s / X.length);
    }

    public static void main(String[] args) {
        Random rnd = new Random(3);                          // same data as the polynomial demo
        int nTrain = 12, nVal = 30, deg = 9;
        double[] xt = new double[nTrain], yt = new double[nTrain], xv = new double[nVal], yv = new double[nVal];
        for (int i = 0; i < nTrain; i++) { xt[i] = -1 + 2 * rnd.nextDouble(); yt[i] = truth(xt[i]) + 0.2 * rnd.nextGaussian(); }
        double lo = Arrays.stream(xt).min().getAsDouble(), hi = Arrays.stream(xt).max().getAsDouble();
        for (int i = 0; i < nVal; i++) { xv[i] = lo + (hi - lo) * rnd.nextDouble(); yv[i] = truth(xv[i]) + 0.2 * rnd.nextGaussian(); }
        double[][] Xt = new double[nTrain][], Xv = new double[nVal][];
        for (int i = 0; i < nTrain; i++) Xt[i] = features(xt[i], deg);
        for (int i = 0; i < nVal; i++) Xv[i] = features(xv[i], deg);

        double lr = 0.5;
        int patience = 1000;
        double[] w = new double[deg + 1];                    // start from all zeros: a very "simple" model
        double[] bestW = w.clone();
        double bestVal = Double.MAX_VALUE;
        int bestEpoch = 0, stopEpoch = -1;
        Set<Integer> show = Set.of(10, 100, 1000, 2000, 5000, 20000, 100000, 300000);

        System.out.println("full-batch gradient descent, degree 9, lr 0.5");
        System.out.println("  epoch  train RMSE  val RMSE");
        for (int e = 1; e <= 300000; e++) {
            double[] g = new double[w.length];
            for (int r = 0; r < nTrain; r++) {
                double p = 0;
                for (int i = 0; i < w.length; i++) p += w[i] * Xt[r][i];
                for (int i = 0; i < w.length; i++) g[i] += 2 * (p - yt[r]) * Xt[r][i] / nTrain;
            }
            for (int i = 0; i < w.length; i++) w[i] -= lr * g[i];

            double val = rmse(w, Xv, yv);
            if (stopEpoch < 0 && val < bestVal) { bestVal = val; bestEpoch = e; bestW = w.clone(); }   // frozen once stopped
            else if (stopEpoch < 0 && e - bestEpoch >= patience) stopEpoch = e;   // early stopping would stop here
            if (show.contains(e)) System.out.printf(Locale.ROOT, "%7d  %10.4f  %8.4f%n", e, rmse(w, Xt, yt), val);
        }
        System.out.printf(Locale.ROOT, "early stopping (patience %d): stop at epoch %d, keep weights from epoch %d%n",
                patience, stopEpoch, bestEpoch);
        System.out.printf(Locale.ROOT, "kept model: train RMSE %.4f, val RMSE %.4f%n", rmse(bestW, Xt, yt), bestVal);
    }
}
```

```output
full-batch gradient descent, degree 9, lr 0.5
  epoch  train RMSE  val RMSE
     10      0.3714    0.3894
    100      0.2092    0.2391
   1000      0.1719    0.2102
   2000      0.1690    0.2092
   5000      0.1658    0.2104
  20000      0.1621    0.2136
 100000      0.1577    0.2235
 300000      0.1549    0.2342
early stopping (patience 1000): stop at epoch 3016, keep weights from epoch 2016
kept model: train RMSE 0.1690, val RMSE 0.2092
```

- Train RMSE har checkpoint pe girta rehta hai (0.3714 → 0.1549). Validation 2,016th epoch pe **0.2092** ke minimum pe pahunchta hai, phir dheere-dheere badhta hai (300,000 pe 0.2342): model dheere-dheere noise yaad kar raha hai.
- Patience 1000 ke saath training epoch 3016 pe ruk jaati, aur epoch 2016 ke weights rakhti: validation 0.2092, lagbhag degree 3 ke best (0.2098) jitna, aur ridge ke best (0.2112) ke paas. Early stopping ek **implicit L2** jaisa kaam karta hai: kam steps = weights ko zero se zyada door jaane ka mauka nahi mila.
- Trap: early stopping ne validation set pe decision liya. Toh 0.2092 thoda optimistic hai; imaandaar number test set se aayega. Wahi "validation pe tune kiya toh validation number lucky hai" wala rule.

Baaki regularizers jo naam se aate hain: **dropout** (training mein random neurons band, [ml-04](#/topic/ml-04)), **data augmentation** (images ko ghumao/kaato, text ko paraphrase karo: zyada data jaisa asar), tree models mein **max depth / min samples per leaf** ([ml-03](#/topic/ml-03)), aur sabse simple: **kam features, simpler model, zyada data**.

## Baseline: pehle bewakoof model

Koi bhi model banane se pehle ek **dumb baseline** banao, aur har model ka number uske saamne rakho. Bina baseline ke "accuracy 94%" ka koi matlab nahi.

| Problem | Baseline |
|---|---|
| Classification | Majority class ("hamesha 'not fraud'"), ya class ratio se random |
| Regression | Training labels ka mean (ya median) sabke liye |
| Time series | Kal ki value, ya pichhle hafte same din ki value |
| Ranking / recommendations | Sabse popular items; user ke recent items |
| Koi bhi business problem | Aaj jo hand-written rule chal raha hai |

```java run
import java.util.*;

public class Main {
    static void report(String name, int[] y, int[] pred) {
        int tp = 0, fp = 0, fn = 0, correct = 0;
        for (int i = 0; i < y.length; i++) {
            if (pred[i] == y[i]) correct++;
            if (pred[i] == 1 && y[i] == 1) tp++;
            if (pred[i] == 1 && y[i] == 0) fp++;
            if (pred[i] == 0 && y[i] == 1) fn++;
        }
        System.out.printf(Locale.ROOT, "%-26s accuracy %5.1f%%  frauds caught %d/%d  false alarms %d%n",
                name, 100.0 * correct / y.length, tp, tp + fn, fp);
    }

    public static void main(String[] args) {
        // 200 transactions, 6 of them fraud (3%)
        int n = 200;
        int[] y = new int[n];
        for (int i : new int[] {17, 42, 88, 120, 150, 199}) y[i] = 1;

        int[] alwaysNo = new int[n];                       // baseline 1: majority class
        int[] model = new int[n];                          // a model that flags 14 transactions
        for (int i : new int[] {17, 42, 88, 120, 3, 9, 30, 55, 61, 77, 101, 133, 160, 181}) model[i] = 1;
        int[] rule = new int[n];                           // baseline 2: a simple business rule
        for (int i : new int[] {17, 150, 5, 64, 140}) rule[i] = 1;

        report("always 'not fraud'", y, alwaysNo);
        report("rule: amount > 50k at 3am", y, rule);
        report("ML model", y, model);

        // Regression: predict delivery time in hours. Baseline = predict the training mean for everyone.
        double[] train = {30, 26, 41, 35, 28, 52, 33, 39};
        double[] test = {29, 47, 36, 31};
        double[] modelPred = {31.5, 44.0, 34.0, 33.5};
        double mean = Arrays.stream(train).average().getAsDouble();
        double baseErr = 0, modelErr = 0;
        for (int i = 0; i < test.length; i++) { baseErr += Math.abs(mean - test[i]); modelErr += Math.abs(modelPred[i] - test[i]); }
        System.out.printf(Locale.ROOT, "%nmean-of-train baseline predicts %.2f h for everyone: MAE %.2f h%n", mean, baseErr / test.length);
        System.out.printf(Locale.ROOT, "model MAE %.2f h (%.0f%% lower error than the baseline)%n",
                modelErr / test.length, 100 * (1 - modelErr / baseErr));
    }
}
```

```output
always 'not fraud'         accuracy  97.0%  frauds caught 0/6  false alarms 0
rule: amount > 50k at 3am  accuracy  96.5%  frauds caught 2/6  false alarms 3
ML model                   accuracy  94.0%  frauds caught 4/6  false alarms 10

mean-of-train baseline predicts 35.50 h for everyone: MAE 5.75 h
model MAE 2.50 h (57% lower error than the baseline)
```

- "Hamesha not fraud" bolne wala baseline **97.0% accurate** hai aur ek bhi fraud nahi pakadta. ML model ki accuracy usse **kam** hai (94.0%), par woh 6 mein se 4 fraud pakadta hai (10 false alarms ki keemat pe). Imbalanced data pe accuracy jhooth bolti hai; sahi metrics (precision, recall, PR-AUC) aur cost-based threshold [ml-02](#/topic/ml-02) mein.
- Business rule (2/6 pakde, 3 false alarms) bhi ek baseline hai. Model ko rule se behtar hona chahiye, aur aksar shuruaat rule + model ka combo hota hai.
- Regression: sabke liye 35.50 hours bolne wala baseline MAE 5.75; model MAE 2.50, yaani **57% kam error**. Ab "MAE 2.50" ka matlab samajh aata hai. R² bhi yahi idea hai (model ka error baseline "mean predict karo" ke error ke saamne), [ml-02](#/topic/ml-02) mein.

Baseline kyun itna zaroori hai:

1. **Bug pakadta hai.** Model baseline se kharab ya barabar = pipeline mein kuch toota hai (labels shift, features khaali, leakage ka ulta).
2. **Leakage pakadta hai.** Model baseline se **bahut** zyada achha, jaise simple rule 60% aur model 99%: pehle leakage dhoondho, phir celebrate karo.
3. **Decision deta hai.** Agar simple rule 90% kaam karta hai aur model 91%, toh shayad ML ki maintenance cost ke layak nahi.

::: tip
Zinkevich ki Google guide "Rules of Machine Learning" ka Rule #1 hai "Don't be afraid to launch a product without machine learning", aur Rule #4 "Keep the first model simple and get the infrastructure right". Interview mein ML design ka pehla step yahi bolo: "pehle ek heuristic ya simple model, poori pipeline end-to-end, phir complexity."
:::

## Class imbalance: ek overview

Fraud (0.1–3%), churn, defects, rare diseases, ad clicks (1–2% CTR): asli duniya ke interesting labels aksar rare hote hain. Problems:

- **Accuracy bekaar** ho jaati hai (upar 97% wala baseline).
- Model "majority class bolo" seekh leta hai, kyunki loss mein rare class ka hissa chhota hai.
- Chhote validation/test sets mein rare class ke itne kam examples hote hain ki metrics noisy hote hain (6 frauds mein ek ka farak = 17 percentage points recall).

Kya karte hain (detail [ml-02](#/topic/ml-02) aur [ml-03](#/topic/ml-03) mein):

| Tareeka | Kya | Dhyan |
|---|---|---|
| Sahi metric | Precision/recall, PR-AUC, cost-based | Pehla aur sabse zaroori kadam |
| Threshold tuning | 0.5 ki jagah business cost se threshold | Aksar resampling se zyada kaam ka |
| Class weights | Rare class ki galti ko loss mein zyada weight | Probabilities ka calibration bigadta hai |
| Oversampling / undersampling | Rare class duplicate karo / common class kam karo | **Sirf training fold pe**, kabhi validation/test pe nahi |
| Synthetic oversampling (SMOTE jaisa) | Rare class ke naye "beech wale" points | Tabular mein mixed results; leakage ka risk agar split se pehle |
| Stratified splits | Har split mein same ratio | Chhote data pe zaroori |
| Zyada rare examples | Labelling budget rare class pe | Aksar sabse bada fayda |

::: warn
Oversampling split **se pehle** kiya toh ek fraud row ki copies train aur test dono mein chali jaayengi: wahi duplicate leakage jo upar demo 2 mein dekha. Resampling hamesha training data (ya CV ke training fold) ke andar.
:::

## Features taiyaar karna: scaling, one-hot, missing values

Model ko numbers chahiye, aur sahi tarah ke numbers. Teen kaam lagbhag har tabular pipeline mein hote hain.

**1. Feature scaling.** Distance ya gradient pe chalne wale models (kNN, k-means, linear/logistic regression with regularization, SVM, neural nets) features ki **scale** se prabhavit hote hain. Income rupees mein (hazaaron) aur age saalon mein (dahaiyon) ho toh Euclidean distance mein income hi sab kuch tay karegi. Do common tareeke:

- **Standardization** (z-score): `z = (x − mean) / sd`. Result ka mean 0, sd 1. Default choice.
- **Min-max normalization**: `(x − min) / (max − min)`, range [0, 1]. Outliers se bahut prabhavit (ek bada outlier baaki sabko 0 ke paas daba deta hai).
- Bahut skewed features (income, order count, view count) pe pehle `log(1 + x)`, phir standardize.
- **Tree models** (decision tree, random forest, gradient boosting) ko scaling ki zaroorat nahi: woh "x < threshold" pe split karte hain, aur monotonic transform se split ka order nahi badalta.

**2. Categorical features: one-hot encoding.** City = Pune/Delhi/Chennai ko 0/1/2 bana diya toh model sochega "Chennai = 2 × Delhi" aur "Delhi Pune aur Chennai ke beech mein hai", jo bakwaas hai. **One-hot**: har category ka apna 0/1 column. Training mein na dekhi gayi category (naya shehar) ke liye saare zero (ya ek "other" column). Bahut zyada categories (lakhon product ids) ke liye one-hot phat jaata hai; wahan **hashing**, **embeddings** ([aie-04](#/topic/aie-04), [ml-06](#/topic/ml-06)) ya **target encoding** (category ka average label; ise sirf training fold se banana, warna seedha target leakage).

**3. Missing values.** Options: row hatao (data kam hota hai, aur agar missing hona random nahi hai toh bias aata hai), **impute** karo (mean/median/most frequent, ya model se), aur aksar saath mein ek **"was missing" indicator** column, kyunki missing hona khud signal ho sakta hai (income na batana = kuch kehta hai). Gradient boosting libraries missing values ko natively handle karti hain.

Teeno ka golden rule: **statistics (mean, sd, categories ki list, impute value) sirf training data se seekho**, phir wahi numbers validation, test aur production pe lagao. Neeche ek chhota "pipeline" jo yahi karta hai, aur dikhata hai ki scaling se kNN ka jawab kaise badalta hai:

```java run
import java.util.*;

public class Main {
    record Row(String id, double age, Double income, String city, String label) {}   // income may be missing (null)

    // A tiny preprocessing "pipeline": every statistic is learned from the TRAINING rows only
    static class Preprocessor {
        double ageMean, ageSd, incMean, incSd;
        List<String> cities;

        void fit(List<Row> train) {
            ageMean = train.stream().mapToDouble(Row::age).average().getAsDouble();
            ageSd = sd(train.stream().mapToDouble(Row::age).toArray(), ageMean);
            double[] inc = train.stream().filter(r -> r.income() != null).mapToDouble(Row::income).toArray();
            incMean = Arrays.stream(inc).average().getAsDouble();
            incSd = sd(inc, incMean);
            cities = train.stream().map(Row::city).distinct().sorted().toList();
        }

        // [age_z, income_z, income_missing, city one-hot...]; unseen city -> all zeros
        double[] transform(Row r) {
            double[] v = new double[3 + cities.size()];
            v[0] = (r.age() - ageMean) / ageSd;
            boolean missing = r.income() == null;
            v[1] = missing ? 0.0 : (r.income() - incMean) / incSd;       // impute with the train mean (z = 0)
            v[2] = missing ? 1 : 0;                                      // and keep a "was missing" flag
            int c = cities.indexOf(r.city());
            if (c >= 0) v[3 + c] = 1;
            return v;
        }

        static double sd(double[] xs, double mean) {
            double s = 0;
            for (double x : xs) s += (x - mean) * (x - mean);
            return StrictMath.sqrt(s / xs.length);
        }
    }

    static double dist(double[] a, double[] b) {
        double s = 0;
        for (int i = 0; i < a.length; i++) s += (a[i] - b[i]) * (a[i] - b[i]);
        return StrictMath.sqrt(s);
    }

    static String nearest(List<Row> train, Row q, java.util.function.Function<Row, double[]> f) {
        Row best = null; double bd = Double.MAX_VALUE;
        for (Row t : train) { double d = dist(f.apply(t), f.apply(q)); if (d < bd) { bd = d; best = t; } }
        return best.id() + " (" + best.label() + ")";
    }

    static String fmt(double[] v) {
        StringJoiner j = new StringJoiner(", ", "[", "]");
        for (double x : v) j.add(String.format(Locale.ROOT, "%.2f", x));
        return j.toString();
    }

    public static void main(String[] args) {
        List<Row> train = List.of(
                new Row("u1", 22, 41000.0, "Pune", "no"),    new Row("u2", 24, 98000.0, "Delhi", "no"),
                new Row("u3", 51, 46000.0, "Pune", "yes"),   new Row("u4", 47, 92000.0, "Chennai", "yes"),
                new Row("u5", 29, 61000.0, "Delhi", "no"),   new Row("u6", 55, 70000.0, "Chennai", "yes"),
                new Row("u7", 33, null, "Pune", "no"),       new Row("u8", 45, 52000.0, "Delhi", "yes"));
        Row query = new Row("q", 50, 97000.0, "Pune", "?");

        // Raw features: income is in rupees, so it swamps age in the distance
        System.out.println("nearest to q, raw (age, income)   : "
                + nearest(train.stream().filter(r -> r.income() != null).toList(), query,
                          r -> new double[] {r.age(), r.income()}));

        Preprocessor pre = new Preprocessor();
        pre.fit(train);
        System.out.println("nearest to q, standardised (z)    : "
                + nearest(train.stream().filter(r -> r.income() != null).toList(), query,
                          r -> { double[] v = pre.transform(r); return new double[] {v[0], v[1]}; }));

        System.out.printf(Locale.ROOT, "%nlearned on train: age mean %.2f sd %.2f, income mean %.2f sd %.2f, cities %s%n",
                pre.ageMean, pre.ageSd, pre.incMean, pre.incSd, pre.cities);
        System.out.println("columns: [age_z, income_z, income_missing, Chennai, Delhi, Pune]");
        System.out.println("u7 (income missing) -> " + fmt(pre.transform(train.get(6))));
        System.out.println("q                   -> " + fmt(pre.transform(query)));
        System.out.println("new user from Jaipur -> " + fmt(pre.transform(new Row("n", 30, 60000.0, "Jaipur", "?"))));
    }
}
```

```output
nearest to q, raw (age, income)   : u2 (no)
nearest to q, standardised (z)    : u4 (yes)

learned on train: age mean 38.25 sd 11.97, income mean 65714.29 sd 20568.45, cities [Chennai, Delhi, Pune]
columns: [age_z, income_z, income_missing, Chennai, Delhi, Pune]
u7 (income missing) -> [-0.44, 0.00, 1.00, 0.00, 0.00, 1.00]
q                   -> [0.98, 1.52, 0.00, 0.00, 0.00, 1.00]
new user from Jaipur -> [-0.69, -0.28, 0.00, 0.00, 0.00, 0.00]
```

- **Raw features** pe query `q` (age 50, income 97,000) ka nearest neighbour `u2` hai (age 24, income 98,000): sirf 1,000 rupaye ka farak, aur 26 saal ka farak distance mein lagbhag zero hai. Label "no".
- **Standardize** karne ke baad nearest `u4` hai (age 47, income 92,000), label "yes". Ab age ka 26 saal ka farak 2.17 sd hai aur dikhta hai. Kaun sa jawab sahi hai ye data pe depend karta hai, par raw version mein age ko **vote hi nahi mila** tha; yahi bug hai.
- Mean 38.25, sd 11.97, income mean 65,714.29 (7 non-missing values se), cities ki list: sab **training rows se** aaye. `q`, Jaipur wala naya user, aur production ki har row pe yahi numbers lagenge, naye nahi nikalenge.
- `u7` ki income missing thi: `income_z = 0.00` (train mean se impute) aur `income_missing = 1.00`. Jaipur training mein nahi tha, toh teeno city columns 0. Pipeline crash nahi hui, aur model ko "anjaan shehar" ka signal mila.

Ye wahi pattern hai jo scikit-learn ka `Pipeline` + `fit`/`transform` karta hai, aur jo Java mein tum ek `Preprocessor` class mein rakhte. Production mein yahi fitted statistics model ke saath version hote hain; inka training aur serving mein alag hona training-serving skew ka sabse aam reason hai ([ml-08](#/topic/ml-08)).

## Library mein ye sab kaisa dikhta hai

Interview mein tum Java demo nahi, Python/scikit-learn dekhoge. Upar ka sab kuch library mein kuch lines hai (padhne ke liye; inhe yahan run nahi kiya gaya):

```python nocheck
from sklearn.model_selection import train_test_split, cross_val_score, GroupKFold, TimeSeriesSplit
from sklearn.pipeline import make_pipeline
from sklearn.compose import make_column_transformer
from sklearn.preprocessing import StandardScaler, OneHotEncoder
from sklearn.impute import SimpleImputer
from sklearn.linear_model import Ridge, Lasso, LogisticRegression

# stratified split, fixed seed; the test part stays untouched until the end
X_train, X_test, y_train, y_test = train_test_split(X, y, test_size=0.2, stratify=y, random_state=42)

pre = make_column_transformer(
    (make_pipeline(SimpleImputer(strategy="mean", add_indicator=True), StandardScaler()), ["age", "income"]),
    (OneHotEncoder(handle_unknown="ignore"), ["city"]),
)
model = make_pipeline(pre, LogisticRegression(C=1.0))       # C = 1 / regularization strength

# the whole pipeline is refit inside every fold, so no preprocessing leakage
scores = cross_val_score(model, X_train, y_train, cv=5, scoring="roc_auc")
group_scores = cross_val_score(model, X_train, y_train, groups=customer_ids, cv=GroupKFold(n_splits=5))
```

Teen cheezein dhyan se: `stratify=y`, `random_state` fixed, aur preprocessing **pipeline ke andar**, taaki `cross_val_score` har fold mein use dobara fit kare. Time-ordered data ke liye `cv=TimeSeriesSplit(...)`. Ek trap: scikit-learn ke `LogisticRegression` mein `C` regularization strength ka **ulta** hai (bada `C` = kam regularization), jabki `Ridge(alpha=...)` aur `Lasso(alpha=...)` mein bada `alpha` = zyada regularization.

::: note
**Current as of Dec 2026** (docs/ai-facts.md W15): scikit-learn ka latest PyPI release 1.10.0 (9 Dec 2026) hai, saal mein do releases, Python 3.12+ chahiye. Upar ki APIs (`train_test_split`, `cross_val_score`, `GroupKFold`, `Pipeline`, `StandardScaler`, `OneHotEncoder`, `SimpleImputer`) lambe samay se stable hain, par exact arguments apne installed version ke docs se check karo.
:::

## Interview traps: "kya hoga?"

Pehle khud socho, phir answer padho.

### Trap 1: test set pe tuning

"Humne 30 hyperparameter combinations try kiye aur jo test set pe best tha woh ship kiya. Test accuracy 92% report ki." Kya galat hai?

**Answer**: Test set validation ban gaya. 30 combinations mein se best chunne ka matlab test set ke noise pe bhi optimise kiya; 92% optimistic hai aur production mein kam aayega. Sahi: validation set ya CV pe chuno, test set pe sirf final model ek baar. Agar test number dekh ke kuch badla, toh ek naya untouched test set chahiye.

### Trap 2: scaler poore data pe

"Pehle poore dataset pe `StandardScaler` fit kiya, phir train/test split." Badi baat hai?

**Answer**: Ye leakage hai: mean aur sd mein test rows ka hissa hai. Mean/sd jaise simple statistics ke saath asar aksar chhota hota hai, par principle galat hai, aur feature selection, target encoding ya oversampling jaise "label dekhne wale" steps mein yahi galti noise pe 87.5% jaisa jhootha number deti hai. Rule: split pehle, har learned transform sirf train pe fit (CV mein har fold ke andar), pipeline object use karo.

### Trap 3: train 99%, validation 70%

**Answer**: Classic overfitting (high variance): bada gap. Options: zyada data, regularization (L2/L1, dropout), early stopping, simpler model ya kam features, data augmentation. Pehle leakage aur bugs bhi check karo (jaise train aur validation ka preprocessing alag). Agar train bhi 72% hota toh problem underfitting hoti, aur ilaaj ulta.

### Trap 4: "zyada data laao, sab theek ho jaayega"

Train 71%, validation 70%, dono kharab. Manager kehta hai 10x data laao.

**Answer**: Ye high bias (underfitting) hai: gap chhota, dono errors high. Zyada data variance ghatata hai, bias nahi; learning curve flat milega. Pehle richer model, behtar features, kam regularization try karo. Data tab madad karta hai jab gap bada ho.

### Trap 5: random split pe forecasting

"Demand forecasting model ka random 80/20 split pe MAPE 4% hai." Kya poochhoge?

**Answer**: Random split time-ordered data pe future leak karta hai: test ki row ke aage-peeche ke din training mein hain. Time split (cut-off ke pehle train, baad mein test), rolling evaluation, aur features sirf us din tak ke data se. Number kharab aayega, par sach hoga. (MAPE ki apni problems bhi hain, [ml-02](#/topic/ml-02).)

### Trap 6: "is feature ki importance sabse zyada hai"

Churn model mein top feature `days_since_last_login` hai, aur ek feature `account_closed_date_present` bhi top 3 mein hai. Kya hoga production mein?

**Answer**: `account_closed_date_present` target leakage hai: account band hone ke baad hi ye value aati hai, prediction ke waqt (jab churn hona baaki hai) ye hamesha false hogi. Offline mein model ise "jawab" ki tarah use kar raha hai. Har feature pe poochho: "prediction ke time pe iski value kya hoti?" Leaky feature hatao aur model dobara evaluate karo; number girega, aur woh sach hai.

### Trap 7: kNN aur unscaled features

"kNN model mein age aur annual income raw daal diye, accuracy theek-thaak hai." Problem?

**Answer**: Distance mein income (lakhon) age (dahaiyon) ko poori tarah dabaa deti hai; effectively model sirf income pe chal raha hai. Standardize karo (mean/sd train se), ya skewed income pe log phir standardize. Tree models pe ye problem nahi hoti, distance/gradient wale models pe hoti hai.

### Trap 8: L1 se "important features" ka report

"Lasso ne `feature_A` ko zero kar diya, matlab `feature_A` ka outcome se koi rishta nahi." Sahi?

**Answer**: Zaroori nahi. Agar `feature_A` aur `feature_B` correlated hain, toh L1 aksar ek ko chun ke doosre ko zero kar deta hai, aur kaunsa chuna jaayega ye data ke chhote badlav pe badal sakta hai. Zero weight = "is model ko iski zaroorat nahi padi, doosre features ke hote hue", causal "koi rishta nahi" nahi. Stability ke liye bootstrap pe dekho, ya elastic net.

## Quick recap

- Learning = ek function family mein se woh parameters chunna jo training data pe loss kam kare; goal unseen data pe achha karna (generalization). Dataset = `X` (n × d) + `y`.
- Types label se: supervised (regression, classification), unsupervised (clustering, dimensionality reduction), self-supervised (LLM pretraining: agla token), RL (reward; RLHF).
- Train (parameters), validation (hyperparameters, model choice, early stopping), test (ek baar, final). Validation pe tune kiya number optimistic; test pe tune kiya toh test bhi validation ban gaya.
- Overfitting: train error bahut kam, validation zyada, bada gap. Underfitting: dono high. Polynomial demo: degree 3 val 0.2098, degree 11 train 0.0000 / val 5.1134.
- Bias-variance: error = bias² + variance + noise. Flexibility: bias ghata, variance badha. Zyada data variance ka ilaaj, bias ka nahi.
- k-fold CV: har row ek baar validation; mean + spread dekho; chosen config ko poore train pe refit; test pe ek baar. Stratified, group, time-series, nested variants.
- Time-ordered data: time split, point-in-time features, label delay jitna gap.
- Leakage: target leakage, contamination, preprocessing/selection poore data pe (noise pe 87.5% vs 52.5%), groups across splits (100% vs 47.2%), future info. Har learned step har fold ke andar.
- Regularization: L2 weights chhote (degree 9 val 0.5582 → 0.2112), L1 exact zeros (feature selection), elastic net dono. Scale features pehle. Early stopping = best validation epoch ke weights (implicit regularization).
- Baseline pehle: majority class, mean, kal ki value, popularity, current rule. Imbalanced pe accuracy jhooth bolti hai (97% "always no").
- Preprocessing: standardize (distance/gradient models), one-hot (unseen = zeros), impute + missing flag; saari statistics sirf train se, aur model ke saath version.

::: card
@q Machine learning mein "learning" ka matlab kya hai?
@a Ek function family fix hoti hai (linear model, tree, neural net) jiske parameters hote hain. Training un parameters ko aise chunti hai ki training data pe ek loss (jaise MSE ya log loss) minimum ho. Par asli goal training loss nahi, unseen data pe achha karna hai, yaani generalization. Isliye data ka hissa training se bahar rakh ke usi pe judge karte hain.
:::

::: card
@q Supervised, unsupervised, self-supervised aur reinforcement learning mein farak?
@a Farak label ke source ka hai. Supervised: har example ke saath sahi jawab (regression, classification). Unsupervised: koi label nahi (clustering, PCA). Self-supervised: label data se khud banta hai, jaise LLM pretraining mein agla token. RL: sahi jawab nahi, sirf reward, aksar der se; LLMs mein RLHF isi ka use hai.
:::

::: card
@q Parameter aur hyperparameter mein kya farak hai?
@a Parameters training se seekhe jaate hain (linear model ke weights, tree ke split thresholds). Hyperparameters training se pehle tum chunte ho aur data se seedha nahi seekhe jaate: polynomial degree, regularization lambda, learning rate, tree depth, k in kNN. Hyperparameters validation set ya cross-validation se chunte hain, test set se kabhi nahi.
:::

::: card
@q Train, validation aur test teen alag sets kyun chahiye?
@a Train pe parameters seekhte hain. Validation pe hyperparameters aur model choose karte hain; kyunki uspe baar-baar decisions liye, uska best number thoda optimistic hai. Test ek alag, ankhua set hai jo sirf aakhir mein ek baar dekhte hain, taaki production performance ka imaandaar estimate mile. Test dekh ke model badla toh test bhi validation ban gaya.
:::

::: card
@q Overfitting aur underfitting ko kaise pehchanoge?
@a Train aur validation error compare karke. Underfitting: dono high aur paas-paas (model itna simple ki pattern nahi pakadta). Overfitting: train bahut low, validation high, bada gap (model ne noise yaad kar liya). Demo mein degree 1 polynomial 0.41/0.37 (underfit), degree 3 0.17/0.21 (achha), degree 11 0.00/5.11 (overfit).
:::

::: card
@q Bias-variance trade-off kya hai?
@a Expected error = bias² + variance + irreducible noise. Bias: model family ki galat assumption (curve pe seedhi line). Variance: training data badalne pe model kitna badalta hai (chhote data pe bahut flexible model). Flexibility badhane se bias ghatta, variance badhta; beech mein total error minimum. Zyada data variance kam karta hai, bias nahi.
:::

::: card
@q Learning curve kya batata hai?
@a Training set size badhate hue train aur validation error ka plot. Dono ek high value pe mil gaye aur flat hain = high bias; zyada data se fayda nahi, richer model ya behtar features chahiye. Bada gap jo size ke saath ghat raha hai = high variance; zyada data, regularization ya simpler model se fayda.
:::

::: card
@q k-fold cross-validation kaise kaam karta hai aur kab use karte ho?
@a Data ko k folds mein baanto; k baar ek fold validation aur baaki pe train; k scores ka mean aur spread report. Har row ek baar validation mein aati hai. Chhote/medium data pe ek fixed split se kam noisy estimate deta hai. Keemat: k guna training. Config chunne ke baad poore train pe refit, phir test pe ek baar.
:::

::: card
@q Stratified, group aur time-series CV kab chahiye?
@a Stratified: classification, khaaskar imbalanced, taaki har fold mein class ratio same rahe. Group: ek entity (user, patient, document) ki kai rows hon, taaki entity ki saari rows ek fold mein rahein. Time-series: data time-ordered ho, taaki hamesha past pe train aur future pe validate ho.
:::

::: card
@q Data leakage kya hai? Paanch common roop batao.
@a Training ya evaluation mein aisi information jo prediction ke waqt asli duniya mein nahi hogi. Roop: target leakage (feature label ke baad banta hai), train-test contamination, preprocessing ya feature selection poore data pe fit, ek entity ki rows dono splits mein (duplicates/groups), aur future information (time data pe random split, features jo row ke baad ka data ginte hain). Nateeja: offline shandaar, production fail.
:::

::: card
@q Feature selection poore data pe karke cross-validation chalaya. Kya problem hai?
@a Selection ne saare labels dekh liye, validation folds ke bhi. Bahut features aur kam rows mein kuch noise features luck se labels ke saath correlated dikhte hain; unhe chun ke CV unhe "confirm" kar deta hai. Demo: pure noise pe 87.5% accuracy; selection har fold ke andar kiya toh 52.5% (sach). Poori pipeline har fold ke andar fit honi chahiye.
:::

::: card
@q Time-ordered data ko random split kyun nahi karte?
@a Random split mein test row ke baad ke din training mein hote hain, toh model future dekh leta hai, jo production mein kabhi nahi hoga. Sahi: cut-off date se pehle train, baad mein test, rolling evaluation, features sirf us waqt tak ke data se (point-in-time), aur label der se aata ho (chargeback) toh utna gap. Time split ka number kam aata hai, par sach hota hai.
:::

::: card
@q L1 aur L2 regularization mein farak?
@a Dono loss mein weights pe penalty jodte hain, lambda se control. L2 (ridge, weight decay) squares ka sum: sab weights chhote, koi exactly zero nahi, correlated features mein weight baant deta hai. L1 (lasso) absolute values ka sum: kai weights exactly zero, yaani feature selection, par correlated features mein ek ko arbitrarily chunta hai. Elastic net dono ka combo. Lambda CV se chuno, features pehle scale karo.
:::

::: card
@q L1 weights ko exactly zero kyun kar deta hai, L2 kyun nahi?
@a L1 ka coordinate update soft-threshold hai: agar feature ka pull lambda se chhota hai toh weight seedha 0. L2 ki penalty ka gradient 2·lambda·w zero ke paas khud chhota ho jaata hai, toh weight zero ki taraf jaata hai par pahunchta nahi. Geometry mein L1 ka constraint diamond hai jiske kone axes pe hain, aur optimum aksar kone pe padta hai.
:::

::: card
@q Early stopping kya hai aur ise regularization kyun kehte hain?
@a Har epoch ke baad validation error dekho, jab patience tak behtar na ho toh ruko aur best epoch ke weights rakho. Gradient descent simple model (zero weights) se shuru hota hai aur dheere-dheere complex hota hai, toh kam steps = weights zyada door nahi gaye, jo L2 jaisa asar hai. Trap: validation pe decision liya, toh uska number optimistic; test se confirm karo.
:::

::: card
@q Baseline kyun banate hain, aur kaise?
@a Bina baseline ke metric ka matlab nahi. Classification mein majority class, regression mein train ka mean, time series mein kal ki value, recsys mein popular items, ya current business rule. Baseline bugs pakadta hai (model usse kharab), leakage pakadta hai (model usse bahut zyada achha), aur batata hai ki ML ki cost worth hai ya nahi.
:::

::: card
@q Class imbalance mein kya karte ho?
@a Pehle sahi metric (precision/recall, PR-AUC, cost) aur stratified splits, kyunki accuracy jhooth bolti hai (97% "hamesha no"). Phir threshold tuning, class weights, ya training fold pe over/undersampling. Resampling kabhi split se pehle nahi, warna duplicates test mein leak. Rare class ke zyada labels mil sakein toh woh aksar sabse bada fayda.
:::

::: card
@q Feature scaling kab zaroori hai aur kab nahi?
@a Distance ya gradient pe chalne wale models mein zaroori: kNN, k-means, regularized linear/logistic regression, SVM, neural nets; warna badi scale wala feature (income) sab dabaa deta hai. Tree models (decision tree, random forest, gradient boosting) ko nahi chahiye, kyunki threshold splits monotonic transform se nahi badalte. Mean/sd sirf train se.
:::

::: card
@q Categorical features aur missing values ko kaise handle karoge?
@a Categorical: one-hot (har category ka 0/1 column), unseen category pe saare zero; label encoding (0/1/2) linear models mein galat order bana deta hai. Bahut categories ho toh hashing, embeddings ya target encoding (sirf train fold se). Missing: impute (mean/median) plus "was missing" flag, kyunki missing hona khud signal ho sakta hai. Saari statistics train se.
:::

::: quiz
@q Polynomial degree badhate hue training error hamesha girta hai, par validation error pehle girta hai phir badhta hai. Validation error ka badhna kya dikhata hai?
@options
- Model training data ka noise yaad kar raha hai (overfitting, high variance)
- Model underfit kar raha hai (high bias)
- Validation set mein bug hai
- Learning rate bahut kam hai
@answer 1
@explain Train error girna aur validation error badhna, bada gap: ye overfitting ka signature hai. Underfitting mein dono errors high aur paas-paas hote hain. Degree change pe learning rate ka koi role nahi.
:::

::: quiz
@q Ek model ka train error 0.30 aur validation error 0.31 hai, jabki task pe achha model 0.10 tak jaata hai. Sabse kam fayda kis cheez se hoga?
@options
- Zyada flexible model
- Behtar features
- Same model ke liye 10 guna zyada training data
- Regularization kam karna
@answer 3
@explain Chhota gap aur dono errors high = high bias (underfitting). Zyada data variance kam karta hai, bias nahi; learning curve flat rahega. Richer model, behtar features ya kam regularization bias pe kaam karte hain.
:::

::: quiz
@q Team ne 40 hyperparameter settings try ki aur jo setting test set pe best thi use ship kiya, wahi test score report kiya. Is reported score ke baare mein kya sahi hai?
@options
- Ye imaandaar estimate hai kyunki test set training mein use nahi hua
- Ye optimistic hai, kyunki test set pe choice karne se test set ka noise bhi optimise hua
- Ye pessimistic hai, kyunki test set chhota hota hai
- Score sahi hai agar test set 20% ho
@answer 2
@explain Jis set pe model choose kiya, woh validation ban gaya; 40 mein se best chunna us set ke noise pe bhi fit karta hai. Imaandaar number ke liye choice validation/CV pe aur ek alag untouched test set pe ek baar.
:::

::: quiz
@q 40 rows, 500 random features, random labels. Pehle poore data pe top-10 "correlated" features chune, phir 5-fold CV chalaya. Accuracy ~87% aayi. Kyun?
@options
- 500 features mein kuch asli signal tha
- 5-fold CV chhote data pe kaam nahi karta
- Nearest-centroid classifier noise pe hamesha achha karta hai
- Feature selection ne validation folds ke labels bhi dekh liye the, toh CV ne ek luck wala pattern "confirm" kiya
@answer 4
@explain Ye preprocessing/selection leakage hai. Labels random hain, toh koi asli signal nahi; selection fold ke andar karne pe accuracy 52.5% (coin flip) aati hai. CV tabhi imaandaar hai jab poori pipeline har fold ke andar fit ho.
:::

::: quiz
@q Har customer ki 3 near-duplicate rows hain. Rows ko randomly split kiya aur 1-NN ne 100% accuracy di; customers ke hisaab se split kiya toh 47%. Production mein model naye customers pe chalega. Kaunsa number trust karoge?
@options
- 47%, kyunki split us unit (customer) pe hona chahiye jis pe generalize karna hai
- 100%, kyunki zyada data training mein gaya
- Dono ka average, 73.5%
- Koi nahi, 1-NN ka number kabhi trust nahi hota
@answer 1
@explain Random row split mein same customer ki rows dono taraf the, toh model ne customer pehchaanna seekha, churn nahi. Naye customers ko simulate karne ke liye group split. Average ka koi matlab nahi.
:::

::: quiz
@q 6 features mein se sirf 2 useful hain. Aap chahte ho ki model khud baaki 4 ke weights exactly zero kar de. Kya use karoge?
@options
- L2 (ridge) regularization
- Early stopping
- Zyada epochs
- L1 (lasso) regularization
@answer 4
@explain L1 ka soft-threshold step chhote pull wale weights ko exactly 0 kar deta hai, yaani built-in feature selection. L2 sabko chhota karta hai par exactly zero nahi; demo mein L2 ke noise weights non-zero rahe. Early stopping bhi exact zeros nahi deta.
:::

::: quiz
@q Ridge regression mein lambda ko bahut bada (jaise 10) kar diya. Train aur validation error ka kya hoga?
@options
- Dono gir jaayenge
- Dono badh jaayenge, kyunki model underfit karega (bias badhega)
- Train badhega, validation zero ho jaayega
- Kuch nahi badlega, lambda sirf training speed pe asar karta hai
@answer 2
@explain Bada lambda weights ko zero ki taraf dabata hai, model bahut simple ho jaata hai: demo mein lambda 10 pe train 0.6694, validation 0.7478, dono kharab. Lambda bias-variance ka knob hai, speed ka nahi.
:::

::: quiz
@q Demand forecasting data (roz ki sales, 2 saal) ke liye evaluation ka sabse sahi tareeka kya hai?
@options
- Random 80/20 split, fixed seed ke saath
- Stratified k-fold
- Cut-off date se pehle train aur baad mein test, kai cut-offs pe rolling evaluation, features sirf us din tak ke data se
- Leave-one-out CV
@answer 3
@explain Time-ordered data pe random split, stratified ya leave-one-out sab future ko training mein daal dete hain. Production mein model hamesha past pe train hoke future predict karega, toh evaluation bhi wahi simulate kare.
:::

::: quiz
@q 3% fraud wale data pe ek model ki accuracy 94% hai. Iske baare mein sabse pehle kya kahoge?
@options
- Model bahut achha hai, ship karo
- 94% kam hai, model bekaar hai
- Accuracy ka koi bhi number imbalanced data pe theek hai agar 90% se upar ho
- "Hamesha not fraud" bolne wala baseline 97% deta hai, toh accuracy is problem ke liye galat metric hai; precision/recall aur cost dekho
@answer 4
@explain Majority-class baseline 97% accurate hai aur ek bhi fraud nahi pakadta. Demo mein 94% wala model 6 mein se 4 fraud pakadta tha. Imbalanced data pe recall, precision, PR-AUC aur business cost se decide karo.
:::

::: quiz
@q kNN model mein `age` (20–60) aur `annual_income` (2 lakh–50 lakh rupaye) bina scaling ke daale. Kya hoga?
@options
- Distance mein income poori tarah haavi rahegi, age ka asar lagbhag zero
- Age haavi rahegi kyunki uski values chhoti hain
- Kuch nahi, kNN scale-invariant hai
- Model train hi nahi hoga
@answer 1
@explain Euclidean distance mein badi scale wala feature hi farak tay karta hai. Standardize (train ke mean/sd se) karne ke baad dono features barabar "vote" karte hain. Tree models scale-invariant hain, kNN nahi.
:::
