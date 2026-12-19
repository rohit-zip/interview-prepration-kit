# Recommendation and ranking systems

"Netflix ki home screen", "Amazon ka 'customers who bought this also bought'", "Swiggy pe 'aapke liye'": har bade consumer product ke paise ka bada hissa ek recommender se aata hai. Isliye ML screen mein recommendation ka sawaal bahut common hai, do shaklon mein: **ML side** ("collaborative filtering samjhao", "matrix factorization ka update rule likho", "implicit feedback pe kaunsa loss?", "two-tower mein in-batch negatives ka bias kya hai?", "position bias kaise hatate ho?") aur **system side** ("Design recommendations for an e-commerce home page"). System side ka poora design (funnel, feature store, latency budget, fallbacks, LLM kahan fit hota hai) [gsd-d07](#/topic/gsd-d07) mein ho chuka hai, aur classic feed ka funnel [hld-d06](#/topic/hld-d06) mein. **Ye chapter ML side ka owner hai**: problem types aur feedback ke prakaar, content-based aur collaborative filtering, matrix factorization from scratch, implicit feedback aur negatives, ranking losses (pointwise, pairwise, listwise), two-tower ka maths aur sampling-bias correction, metrics aur evaluation protocol, cold start, aur biases (position, popularity, selection, feedback loops). Embeddings aur cosine ka basic [aie-04](#/topic/aie-04) mein hai, gradient descent aur backprop [ml-04](#/topic/ml-04) mein, metrics ki poori definitions [ml-02](#/topic/ml-02) mein, A/B statistics [ml-07](#/topic/ml-07) mein: link karenge, dobara nahi padhayenge. Saare `java run` demos plain JDK pe, haath se bane chhote datasets aur fixed seeds pe chalte hain.

## Problem kya hai: matrix, feedback aur do tarah ke sawaal

Recommendation ka data ek **user × item matrix** hai. Row = user, column = item, cell = interaction (rating, click, purchase, watch time). Ye matrix bahut **sparse** hai: 10 crore users × 5 crore items mein ek user ne shayad 200 items chhue, matlab 99.9999% cells khaali. Saara khel hai **khaali cells bharna**: "is user ka is item ke saath kya hoga?"

Interviewer do alag sawaal pooch sakta hai, aur pehle yahi clear karo:

| | Rating prediction | Top-k ranking |
|---|---|---|
| Sawaal | "Asha is movie ko kitne star degi?" | "Asha ko kaunse 10 items dikhayein?" |
| Output | Ek number per (user, item) | Ek ordered list per user |
| Loss | MSE / RMSE on known ratings | Ranking losses (pairwise, listwise) ya pointwise CTR |
| Metric | RMSE, MAE ([ml-02](#/topic/ml-02)) | Precision@k, recall@k, nDCG@k, MAP, hit rate |
| Kahan | Netflix Prize jaisa academic setup, review sites | Lagbhag har production recommender |

Production mein sawaal lagbhag hamesha **top-k ranking** hai. RMSE achha hona aur top-10 achha hona alag cheezein hain: RMSE un items pe bhi mehnat karta hai jinhe user kabhi dekhega hi nahi (1-star vs 2-star ka farak), jabki ranking sirf upar ke kuch slots ki parwah karta hai.

### Explicit vs implicit feedback

| | Explicit | Implicit |
|---|---|---|
| Kya | User ne khud bataya: stars, like/dislike, "not interested" | Behaviour se andaaza: click, view, watch time, add-to-cart, purchase, dwell |
| Kitna | Bahut kam (1–2% users rate karte hain) | Bahut zyada, har session mein |
| Negative signal | Haan (1 star = nahi pasand) | **Nahi hota**: na click karna = "nahi dekha", "pasand nahi", ya "abhi zaroorat nahi"; teeno same dikhte hain |
| Noise | Kam, par biased (sirf strong opinion wale rate karte hain) | Zyada: galti se click, clickbait thumbnail, autoplay |
| Strength | Ek number | Confidence: 1 baar dekha vs 10 baar dekha, 5 sec vs 50 min |

Implicit feedback ka sabse bada trap: **missing ≠ negative**. Jo items user ne nahi chhue, unmein se zyaadatar usne kabhi dekhe hi nahi. Isliye implicit data pe "observed = 1, baaki ignore" se model train karoge toh woh sab kuch "1" bolna seekh lega (neeche demo). Negatives khud banane padte hain: sampled negatives, ya "dikhaya gaya (impression) par click nahi hua" wale negatives.

::: interview
"Explicit aur implicit feedback mein kya farak hai, aur implicit pe training mein kya dhyan rakhoge?" Strong answer: "Explicit = user ne khud rating ya like diya: kam data, par negative signal saaf. Implicit = clicks, views, purchases, watch time: bahut data, par negative nahi hota, kyunki na click karna 'nahi dekha' bhi ho sakta hai. Toh main (1) interaction strength ko confidence ki tarah use karunga (purchase > cart > click, watch time), (2) negatives sample karunga: random items ya dikhaye-par-skip hue impressions, aur (3) ranking loss (BPR/softmax) lunga jo 'clicked > not clicked' ka order seekhe, MSE nahi. Saath mein dhyan: implicit labels position bias aur purane model ke exposure se biased hain."
:::

## Baseline pehle: popularity

Har recsys interview answer ka pehla model: **popularity** (sabse zyada interactions wale items, shayad city ya category ke hisaab se, last 7 din ke window pe). Kyun?

- Ye surprisingly strong hai: real data power-law hota hai, kuch items bahut log lete hain. Neeche ke demos mein popularity ka hit rate random se kaafi upar hai.
- Har complex model ko isse **haraana** padta hai; nahi hara paaya toh model mein bug hai ya feature kaam ke nahi ([ml-01](#/topic/ml-01) ka "dumb baseline pehle").
- Cold start aur fallback mein yahi chalta hai ([gsd-d07](#/topic/gsd-d07) ka degradation ladder bestsellers pe khatam hota hai).

Kamzori: sabko same list (koi personalisation nahi), aur feedback loop: jo popular hai woh dikhta hai, isliye aur popular hota hai.

## Content-based filtering

Idea: item ke **features** (category, brand, price band, text, image) se item ka vector, aur user ka profile = jo items usne pasand kiye unke vectors ka (weighted) average. Recommend = profile ke sabse paas wale items (cosine, [aie-04](#/topic/aie-04)).

| Achha | Bura |
|---|---|
| Naya item pehle din se recommend ho sakta hai (features hain, interactions nahi chahiye): **item cold start** ka ilaaj | "Same jaisa" hi deta hai: running shoes dekhe toh aur running shoes. Complements (shoes ke saath socks) nahi pakadta |
| Explain karna aasaan ("kyunki tumne Java courses liye") | Features jitne achhe, utna hi achha; "taste" jaise subtle signals features mein nahi hote |
| Doosre users ka data nahi chahiye | Naye user ka profile khaali (user cold start bacha) |

Modern systems mein content-based alag model kam, **feature** zyada hai: two-tower ke item tower mein content features jaate hain taaki naye items ka vector bhi bane ([gsd-d07](#/topic/gsd-d07) deep dive 4). Text/image features aajkal embedding models se aate hain.

## Collaborative filtering: "tumhare jaise log"

Collaborative filtering (CF) item ke features nahi dekhta, sirf **interaction matrix**. Do flavour:

- **User-user CF**: Asha jaise users dhoondo (jinki ratings Asha se milti hain), aur unhone jo pasand kiya woh Asha ko do.
- **Item-item CF**: Asha ne jo items pasand kiye, unke **jaise items** dhoondo, jahan "jaise" ka matlab hai "same users ne dono ko similar rate kiya". Amazon ka "customers who bought this also bought" isi family ka hai.

Production mein item-item zyada chalta hai: items ki similarity dheere badalti hai (offline precompute kar lo, din mein ek baar), items aksar users se kam hote hain, aur ek user ki nayi activity pe turant asar hota hai (bas uske recent items ke neighbours padho). User-user mein har user ke neighbours baar-baar badalte hain.

### Similarity: adjusted cosine

Item `i` aur `j` ka vector = un users ki ratings ka column. Par users ka "scale" alag hai: koi har cheez ko 4–5 deta hai, koi 1–3. Isliye pehle har rating se **us user ka mean** ghatao (mean-centering), phir cosine sirf un users pe jinhone **dono** items rate kiye. Ise **adjusted cosine** kehte hain:

```text
sim(i, j) = Σ_u (r_ui - mean_u)(r_uj - mean_u) / ( sqrt(Σ_u (r_ui - mean_u)²) * sqrt(Σ_u (r_uj - mean_u)²) )
            (sums over users u who rated both i and j)

predict(u, i) = mean_u + Σ_j sim(i, j) * (r_uj - mean_u) / Σ_j |sim(i, j)|
            (j = the k items most similar to i that u has rated)
```

Prediction ka matlab: "Asha ke average se shuru karo, phir dekho ki `i` jaise items ko usne apne average se kitna upar ya neeche rate kiya".

Demo: ek course platform, 7 users, 8 courses. Do "clusters" hain: backend wale (Java, Spring, Kafka, SysDesign) aur frontend wale (React, Next.js, CSS, TypeScript). Asha ne SysDesign, Next.js aur CSS rate nahi kiye. Ek baat aur dekhenge: jis similarity ke peeche sirf ek-do users hain, woh kitni bharosemand hai (**shrinkage**: `sim × n / (n + λ)`, `n` = co-raters):

```java run
import java.util.*;

public class Main {
    static final String[] ITEMS = {"Java", "Spring", "Kafka", "SysDesign", "React", "Next.js", "CSS", "TypeScript"};
    static final String[] USERS = {"asha", "bilal", "chen", "dev", "esha", "farhan", "gita"};
    // Explicit ratings 1..5, 0 = not rated. Rows = users, columns = ITEMS.
    static final int[][] R = {
        {5, 5, 4, 0, 1, 0, 0, 2},   // asha  (target: has not rated SysDesign, Next.js, CSS)
        {4, 5, 5, 4, 0, 1, 0, 0},   // bilal
        {5, 0, 4, 5, 2, 0, 1, 0},   // chen
        {0, 4, 5, 5, 0, 0, 0, 1},   // dev
        {1, 0, 0, 2, 5, 5, 4, 0},   // esha
        {0, 1, 0, 0, 4, 5, 5, 4},   // farhan
        {2, 0, 1, 0, 5, 4, 0, 5}};  // gita

    static double userMean(int u) {
        double s = 0; int n = 0;
        for (int r : R[u]) if (r > 0) { s += r; n++; }
        return s / n;
    }

    // Adjusted cosine: centre each rating on its user's mean, then cosine over users who rated both items.
    // Shrinkage: multiply by n / (n + SHRINK), n = number of co-raters, so a "similarity" built
    // from one or two users is pulled towards 0.
    static double SHRINK = 0;

    static int coRaters(int i, int j) {
        int n = 0;
        for (int[] row : R) if (row[i] > 0 && row[j] > 0) n++;
        return n;
    }

    static double sim(int i, int j) {
        double dot = 0, ni = 0, nj = 0;
        for (int u = 0; u < R.length; u++) {
            if (R[u][i] == 0 || R[u][j] == 0) continue;
            double m = userMean(u), a = R[u][i] - m, b = R[u][j] - m;
            dot += a * b; ni += a * a; nj += b * b;
        }
        if (ni == 0 || nj == 0) return 0;
        int n = coRaters(i, j);
        return dot / Math.sqrt(ni * nj) * n / (n + SHRINK);
    }

    // Predict r(u, i) from the k most similar items that u has rated (positive similarity only).
    static double predict(int u, int i, int k, List<String> why) {
        List<Integer> rated = new ArrayList<>();
        for (int j = 0; j < ITEMS.length; j++) if (R[u][j] > 0) rated.add(j);
        rated.sort((a, b) -> Double.compare(sim(i, b), sim(i, a)));
        double m = userMean(u), num = 0, den = 0;
        for (int j : rated.subList(0, Math.min(k, rated.size()))) {
            double s = sim(i, j);
            if (s <= 0) continue;
            num += s * (R[u][j] - m);
            den += s;
            why.add(ITEMS[j] + String.format(Locale.ROOT, "(%.2f)", s));
        }
        return den == 0 ? m : m + num / den;
    }

    static String f(double x) { return String.format(Locale.ROOT, "%.2f", x); }

    public static void main(String[] args) {
        System.out.println("item-item adjusted cosine (co-raters = users who rated both):");
        int[][] pairs = {{0, 1}, {0, 3}, {2, 3}, {0, 4}, {4, 5}, {5, 6}, {6, 7}};
        for (int[] p : pairs)
            System.out.printf("  %-10s ~ %-10s %6s  co-raters %d%n", ITEMS[p[0]], ITEMS[p[1]], f(sim(p[0], p[1])), coRaters(p[0], p[1]));
        for (double shrink : new double[] {0, 2}) {
            SHRINK = shrink;
            System.out.println();
            report(shrink);
        }
    }

    static void report(double shrink) {

        int asha = 0;
        System.out.println("shrink " + (int) shrink + ": asha mean " + f(userMean(asha)) + ", predictions for her unrated items (k = 3):");
        Map<String, Double> preds = new LinkedHashMap<>();
        for (int i = 0; i < ITEMS.length; i++) {
            if (R[asha][i] > 0) continue;
            List<String> why = new ArrayList<>();
            double p = predict(asha, i, 3, why);
            preds.put(ITEMS[i], p);
            System.out.printf("  %-10s %s  from %s%n", ITEMS[i], f(p), why);
        }
        String best = Collections.max(preds.entrySet(), Map.Entry.comparingByValue()).getKey();
        System.out.println("recommend to asha: " + best);
    }
}
```

```output
item-item adjusted cosine (co-raters = users who rated both):
  Java       ~ Spring       0.87  co-raters 2
  Java       ~ SysDesign    0.97  co-raters 3
  Kafka      ~ SysDesign    0.74  co-raters 3
  Java       ~ React       -0.95  co-raters 4
  React      ~ Next.js      0.79  co-raters 3
  Next.js    ~ CSS          0.89  co-raters 2
  CSS        ~ TypeScript   1.00  co-raters 1

shrink 0: asha mean 3.40, predictions for her unrated items (k = 3):
  SysDesign  4.64  from [Java(0.97), Kafka(0.74), Spring(0.36)]
  Next.js    1.41  from [React(0.79), TypeScript(0.55)]
  CSS        1.56  from [TypeScript(1.00), React(0.78)]
recommend to asha: SysDesign

shrink 2: asha mean 3.40, predictions for her unrated items (k = 3):
  SysDesign  4.63  from [Java(0.58), Kafka(0.44), Spring(0.18)]
  Next.js    1.37  from [React(0.48), TypeScript(0.28)]
  CSS        1.42  from [React(0.47), TypeScript(0.33)]
recommend to asha: SysDesign
```

Output padho:

- **Java ~ SysDesign 0.97**, **Java ~ React −0.95**: jo log Java ko apne average se upar rate karte hain, woh React ko neeche. Negative similarity bhi information hai ("ye do alag crowd ke items hain").
- Asha ka mean 3.40 hai (ratings 5, 5, 4, 1, 2). SysDesign ke neighbours Java (0.97), Kafka (0.74), Spring (0.36) hain, aur teeno ko Asha ne average se upar rate kiya (+1.6, +0.6, +1.6), toh prediction 3.40 + 1.24 = **4.64**. Haath se: (0.97×1.6 + 0.74×0.6 + 0.36×1.6) / (0.97 + 0.74 + 0.36) = 2.572 / 2.07 = 1.24.
- **CSS ~ TypeScript 1.00, co-raters 1**: sirf Farhan ne dono rate kiye, aur ek user ke saath cosine hamesha ±1 aata hai (ya 0, agar mean-centred rating 0 ho). Ye "perfect similarity" bakwaas hai, par bina shrinkage ke CSS ka sabse bada neighbour yahi bana. **Shrink 2** pe woh 1.00 se 0.33 pe gira aur React (3 co-raters) upar aa gaya. Production mein minimum co-raters ya shrinkage zaroori hai, warna rare items ki "similarity" noise hoti hai.
- Recommendation: SysDesign. Next.js (1.41) aur CSS (1.42) Asha ke average se bahut neeche: frontend crowd ke items.

Kamzoriyan jo interviewer poochhega: **sparsity** (do rare items ke common users bahut kam), **cold start** (naya item kisi ne rate nahi kiya, toh koi similarity nahi), **scale** (item-item similarity naive tarike se O(items² × users); asal mein sirf co-occurring pairs ginte hain, aur top-50 neighbours per item rakhte hain), aur **popularity** (popular items har kisi ke neighbour ban jaate hain).

## Matrix factorization

CF neighbours pe chalta hai; **matrix factorization (MF)** poore matrix ko compress karta hai. Idea: har user ko ek chhota vector `p_u` (k numbers) aur har item ko `q_i` (k numbers) do, aisa ki unka dot product rating ke paas ho. `k` = 2 se 200 "latent factors": model khud seekhta hai ki factor 1 shayad "backend vs frontend" hai, factor 2 "beginner vs advanced", par unke naam nahi hote. Netflix Prize ke time ka standard reference: Koren, Bell, Volinsky, "Matrix Factorization Techniques for Recommender Systems", IEEE Computer, 2009.

Biases ke saath model:

```text
r_hat(u, i) = mu + b_u + b_i + p_u · q_i

mu  = global average rating
b_u = user bias   (Asha har cheez ko +0.4 zyada deti hai)
b_i = item bias   (ye course sabko pasand hai: +0.6)
p_u · q_i = taste match beyond the biases
```

Loss (sirf **known** ratings pe, L2 regularization ke saath, [ml-01](#/topic/ml-01)):

```text
L = Σ_(u,i known) ( r_ui - r_hat(u,i) )²  +  λ ( b_u² + b_i² + |p_u|² + |q_i|² )
```

**SGD update** (ek rating ek baar, `e = r_ui − r_hat`, learning rate `η`; gradient descent ka basic [ml-04](#/topic/ml-04) mein). Gradient nikaalo: `∂(e²)/∂p_u = −2e·q_i`, toh 2 ko learning rate mein samaa ke:

```text
b_u <- b_u + η ( e - λ b_u )
b_i <- b_i + η ( e - λ b_i )
p_u <- p_u + η ( e q_i - λ p_u )        (use the OLD p_u when updating q_i)
q_i <- q_i + η ( e p_u - λ q_i )
```

Interview mein ye chaar lines likhna aksar poocha jaata hai. Ek galti jo log karte hain: `p_u` update karke naya `p_u` `q_i` ke update mein daal dena. Demo mein dono purane values pehle save kiye gaye hain.

Demo: 60 users × 20 items, har user ne ~50% items rate kiye. Ratings ek chhupi "2-factor taste" + biases + noise se bane hain (toh sahi `k` = 2 hai). 20% ratings test ke liye alag. Chaar models: sirf biases (k = 0), k = 2 regularised, k = 10 bina regularization, k = 10 regularised. Har ek 300 epochs, fixed seeds:

```java run
import java.util.*;

public class Main {
    record Rating(int user, int item, double value) {}

    static final int USERS = 60, ITEMS = 20;

    // Matrix factorisation with biases: r_hat(u, i) = mu + bu[u] + bi[i] + P[u] . Q[i]
    static class MF {
        final int k; final double lr, reg;
        double mu; double[] bu = new double[USERS], bi = new double[ITEMS];
        double[][] P, Q;

        MF(int k, double lr, double reg, Random rnd) {
            this.k = k; this.lr = lr; this.reg = reg;
            P = new double[USERS][k]; Q = new double[ITEMS][k];
            for (double[] row : P) for (int f = 0; f < k; f++) row[f] = 0.1 * rnd.nextGaussian();
            for (double[] row : Q) for (int f = 0; f < k; f++) row[f] = 0.1 * rnd.nextGaussian();
        }

        double predict(int u, int i) {
            double s = mu + bu[u] + bi[i];
            for (int f = 0; f < k; f++) s += P[u][f] * Q[i][f];
            return s;
        }

        // One SGD pass: for each rating, e = r - r_hat, then step every parameter along its gradient.
        void epoch(List<Rating> train, Random rnd) {
            List<Rating> order = new ArrayList<>(train);
            Collections.shuffle(order, rnd);
            for (Rating r : order) {
                int u = r.user(), i = r.item();
                double e = r.value() - predict(u, i);
                bu[u] += lr * (e - reg * bu[u]);
                bi[i] += lr * (e - reg * bi[i]);
                for (int f = 0; f < k; f++) {
                    double pu = P[u][f], qi = Q[i][f];
                    P[u][f] += lr * (e * qi - reg * pu);
                    Q[i][f] += lr * (e * pu - reg * qi);
                }
            }
        }

        double rmse(List<Rating> data) {
            double s = 0;
            for (Rating r : data) { double e = r.value() - predict(r.user(), r.item()); s += e * e; }
            return StrictMath.sqrt(s / data.size());
        }
    }

    static String f(double x) { return String.format(Locale.ROOT, "%.3f", x); }

    public static void main(String[] args) {
        Random rnd = new Random(42);
        // Hidden "taste" (2 factors) per user and item; a rating = 3.4 + user bias + item bias + taste match + noise.
        double[][] tu = new double[USERS][2], ti = new double[ITEMS][2];
        double[] ub = new double[USERS], ib = new double[ITEMS];
        for (int u = 0; u < USERS; u++) { tu[u][0] = rnd.nextGaussian(); tu[u][1] = rnd.nextGaussian(); ub[u] = 0.5 * rnd.nextGaussian(); }
        for (int i = 0; i < ITEMS; i++) { ti[i][0] = rnd.nextGaussian(); ti[i][1] = rnd.nextGaussian(); ib[i] = 0.7 * rnd.nextGaussian(); }
        List<Rating> train = new ArrayList<>(), test = new ArrayList<>();
        for (int u = 0; u < USERS; u++)
            for (int i = 0; i < ITEMS; i++) {
                if (rnd.nextDouble() > 0.5) continue;                     // each user rated ~50% of items
                double raw = 3.4 + ub[u] + ib[i] + 0.8 * (tu[u][0] * ti[i][0] + tu[u][1] * ti[i][1]) + 0.3 * rnd.nextGaussian();
                double r = Math.max(1, Math.min(5, Math.round(raw)));
                (rnd.nextDouble() < 0.2 ? test : train).add(new Rating(u, i, r));
            }
        System.out.println("ratings: train " + train.size() + ", test " + test.size() + " (matrix " + USERS + "x" + ITEMS + ")");

        double mu = train.stream().mapToDouble(Rating::value).average().orElseThrow();
        double base = 0;
        for (Rating r : test) base += (r.value() - mu) * (r.value() - mu);
        System.out.println("baseline (predict global mean " + f(mu) + "): test RMSE " + f(StrictMath.sqrt(base / test.size())));

        String[] names = {"biases only (k=0)", "k=2, reg 0.05", "k=10, reg 0", "k=10, reg 0.1"};
        int[] ks = {0, 2, 10, 10};
        double[] regs = {0.05, 0.05, 0.0, 0.1};
        MF chosen = null;
        for (int m = 0; m < ks.length; m++) {
            MF mf = new MF(ks[m], 0.02, regs[m], new Random(42));
            mf.mu = mu;
            Random order = new Random(7);
            StringBuilder line = new StringBuilder();
            for (int ep = 1; ep <= 300; ep++) {
                mf.epoch(train, order);
                if (ep == 1 || ep == 20 || ep == 100 || ep == 300)
                    line.append(String.format(Locale.ROOT, "  ep%-3d %s/%s", ep, f(mf.rmse(train)), f(mf.rmse(test))));
            }
            System.out.printf("%-18s train/test RMSE:%s%n", names[m], line);
            if (m == 1) chosen = mf;
        }

        // Recommend for user 0: highest predicted rating among items not in train or test for that user
        Set<Integer> seen = new TreeSet<>();
        for (Rating r : train) if (r.user() == 0) seen.add(r.item());
        for (Rating r : test) if (r.user() == 0) seen.add(r.item());
        List<Integer> unseen = new ArrayList<>();
        for (int i = 0; i < ITEMS; i++) if (!seen.contains(i)) unseen.add(i);
        final MF model = chosen;
        unseen.sort((a, b) -> Double.compare(model.predict(0, b), model.predict(0, a)));
        StringBuilder sb = new StringBuilder();
        for (int i : unseen) sb.append(String.format(Locale.ROOT, " item%d=%.2f", i, model.predict(0, i)));
        System.out.println("user 0, unseen items by predicted rating (k=2):" + sb);
    }
}
```

```output
ratings: train 485, test 122 (matrix 60x20)
baseline (predict global mean 3.493): test RMSE 1.249
biases only (k=0)  train/test RMSE:  ep1   1.130/1.106  ep20  0.976/1.018  ep100 0.975/1.029  ep300 0.975/1.028
k=2, reg 0.05      train/test RMSE:  ep1   1.129/1.107  ep20  0.845/0.986  ep100 0.353/0.692  ep300 0.342/0.686
k=10, reg 0        train/test RMSE:  ep1   1.125/1.109  ep20  0.416/0.848  ep100 0.076/0.885  ep300 0.014/0.936
k=10, reg 0.1      train/test RMSE:  ep1   1.128/1.111  ep20  0.599/0.870  ep100 0.285/0.733  ep300 0.253/0.755
user 0, unseen items by predicted rating (k=2): item19=4.26 item2=3.88 item11=3.48 item12=3.33 item16=2.71 item7=1.32
```

Kya dikha:

- **Global mean** predict karo toh test RMSE 1.249. **Biases** (user generous hai, item achha hai) se 1.028. Biases sasta aur bada jeet hai: interview mein hamesha pehle biases bolo.
- **k = 2, reg 0.05**: train RMSE 1.129 → 0.342, test 1.107 → **0.686**. Taste factors ne biases se aage bahut kuch pakda, kyunki data sach mein 2-factor tha.
- **k = 10, reg 0**: classic overfitting. Train RMSE **0.014** (lagbhag har training rating yaad kar li), par test ep20 pe 0.848 se ep300 pe 0.936 pe **badhta** gaya. (60 + 20) × 10 factors + 80 biases = 880 parameters vs 485 ratings: model ke paas yaad karne ki jagah hai.
- **k = 10, reg 0.1**: regularization ne bachaya: test 0.755. Phir bhi k = 2 se kharab: zarurat se zyada capacity ki keemat. `k` aur `λ` validation set pe tune hote hain ([ml-01](#/topic/ml-01)).
- User 0 ke unseen items: item19 (4.26) top, item7 (1.32) bottom. Ranking ke liye yahi order kaafi hai. Asli range 1–5 hai; MF ka output clamp nahi hota, toh display ke liye clamp karo.

### ALS: SGD ka alternative

**Alternating Least Squares**: agar saare `q_i` fix kar do, toh har `p_u` ke liye loss ek simple **least squares** problem hai jiska closed-form solution hai (ek chhota k×k linear system). Toh alternate karo: sab users solve (items fixed), phir sab items solve (users fixed), dobara. Fayde: har user/item ka solve **independent** hai, toh bahut parallel (Spark jaise systems mein classic), learning rate tune nahi karna padta, aur implicit feedback ke "weighted" version mein (har cell ka ek confidence weight, khaali cells bhi chhote weight ke saath) saare khaali cells efficiently handle ho jaate hain jo SGD pe mehenga hai. Nuksaan: har step mein matrix solve, aur arbitrary losses (ranking losses) mein woh closed form nahi milta. Interview line: "Explicit ratings pe SGD theek hai; bade implicit matrix pe ALS parallel aur stable hai."

::: interview
"Matrix factorization ko samjhao aur uska training likho." Strong answer: "Har user aur item ko k-dimensional latent vector do; predicted rating = global mean + user bias + item bias + p_u·q_i. Loss sirf observed ratings pe squared error plus L2 regularization. SGD: har rating pe e = r − r_hat, phir b_u += η(e − λb_u), b_i += η(e − λb_i), p_u += η(e·q_i − λp_u), q_i += η(e·p_u − λq_i), purane values se. k aur λ validation pe tune; zyada k bina regularization ke overfit karta hai. Alternative ALS: ek side fix karke doosri ka least squares, parallel aur implicit data pe efficient. Implicit feedback pe main MSE ki jagah BPR ya sampled softmax lunga, kyunki missing ≠ negative."
:::

## Implicit feedback: negatives aur BPR

Stars ki jagah sirf clicks hain. Pehli koshish jo log karte hain: "observed clicks ko label 1 do, MSE se MF train karo." Problem: training data mein **koi 0 hai hi nahi**. Loss ko minimise karne ka sabse aasaan raasta: har dot product ko 1 bana do. Model "haan" bolna seekhta hai, "na" kabhi nahi.

Ilaaj: **negatives banao** aur **order** seekho. **BPR (Bayesian Personalized Ranking)** classic pairwise loss hai: ek triple sample karo `(u, i, j)` jahan `i` user ne click kiya aur `j` nahi kiya (random sampled), aur chahte ho `score(u, i) > score(u, j)`:

```text
x_uij = p_u · q_i - p_u · q_j
loss  = -ln sigmoid(x_uij)            (small when i is well above j)
g     = 1 - sigmoid(x_uij)            (how wrong we still are, between 0 and 1)
p_u  += η ( g (q_i - q_j) - λ p_u )
q_i  += η ( g p_u - λ q_i )
q_j  += η ( -g p_u - λ q_j )
```

BPR ka optimum seedha **AUC** se juda hai: "random positive random negative se upar" ([ml-02](#/topic/ml-02) mein AUC ki yahi probability definition hai).

Demo: 80 users × 40 items, clicks ek chhupe taste + popularity se bane, har user ka ek click **held out** (leave-one-out). Evaluation: user ke saare unseen items rank karo, aur dekho held-out item kahan aaya. **HR@5** (hit rate: held-out item top 5 mein?) aur per-user **AUC** (held-out item kitne unseen items se upar). Teen models: popularity, "positives only" MSE, aur BPR:

```java run
import java.util.*;

public class Main {
    static final int USERS = 80, ITEMS = 40, K = 4;

    static double dot(double[] a, double[] b) {
        double s = 0;
        for (int f = 0; f < a.length; f++) s += a[f] * b[f];
        return s;
    }

    static double[][] init(int n, Random rnd) {
        double[][] m = new double[n][K];
        for (double[] row : m) for (int f = 0; f < K; f++) row[f] = 0.1 * rnd.nextGaussian();
        return m;
    }

    interface Scorer { double score(int u, int i); }

    // Leave-one-out evaluation: rank every item the user has NOT interacted with in training,
    // and check where the held-out item lands. HR@5 = share of users whose held-out item is in the top 5.
    // AUC here = share of (held-out, unseen-negative) pairs where the held-out item scores higher.
    static String evaluate(Scorer s, List<Set<Integer>> train, int[] heldOut) {
        int hits = 0; double aucSum = 0;
        for (int u = 0; u < USERS; u++) {
            double target = s.score(u, heldOut[u]);
            int higher = 0, negatives = 0; double wins = 0;
            for (int i = 0; i < ITEMS; i++) {
                if (i == heldOut[u] || train.get(u).contains(i)) continue;
                double x = s.score(u, i);
                negatives++;
                if (x > target) higher++;
                wins += x < target ? 1 : x == target ? 0.5 : 0;
            }
            if (higher < 5) hits++;
            aucSum += wins / negatives;
        }
        return String.format(Locale.ROOT, "HR@5 %.3f  AUC %.3f", hits / (double) USERS, aucSum / USERS);
    }

    public static void main(String[] args) {
        Random rnd = new Random(42);
        double[][] tasteU = new double[USERS][2], tasteI = new double[ITEMS][2];
        double[] pop = new double[ITEMS];
        for (double[] t : tasteU) { t[0] = rnd.nextGaussian(); t[1] = rnd.nextGaussian(); }
        for (int i = 0; i < ITEMS; i++) { tasteI[i][0] = rnd.nextGaussian(); tasteI[i][1] = rnd.nextGaussian(); pop[i] = -1.5 * i / ITEMS; }
        // Implicit feedback: a user clicks an item with probability sigmoid(-2.5 + popularity + 1.5 * taste match)
        List<Set<Integer>> clicks = new ArrayList<>();
        for (int u = 0; u < USERS; u++) {
            Set<Integer> c = new TreeSet<>();
            for (int i = 0; i < ITEMS; i++) {
                double z = -2.5 + pop[i] + 1.5 * (tasteU[u][0] * tasteI[i][0] + tasteU[u][1] * tasteI[i][1]);
                if (rnd.nextDouble() < 1 / (1 + StrictMath.exp(-z))) c.add(i);
            }
            while (c.size() < 3) c.add(rnd.nextInt(ITEMS));                // every user has a few clicks
            clicks.add(c);
        }
        // Hold out one random click per user for evaluation; the rest is training data
        int[] heldOut = new int[USERS];
        List<Set<Integer>> train = new ArrayList<>();
        int total = 0;
        for (int u = 0; u < USERS; u++) {
            List<Integer> c = new ArrayList<>(clicks.get(u));
            heldOut[u] = c.get(rnd.nextInt(c.size()));
            Set<Integer> t = new TreeSet<>(clicks.get(u));
            t.remove(heldOut[u]);
            train.add(t);
            total += t.size();
        }
        System.out.printf(Locale.ROOT, "implicit clicks: %d train, %d held out; density %.1f%%%n", total, USERS,
                100.0 * (total + USERS) / (USERS * ITEMS));

        int[] count = new int[ITEMS];
        for (Set<Integer> t : train) for (int i : t) count[i]++;
        System.out.println("popularity          " + evaluate((u, i) -> count[i], train, heldOut));

        // (a) Pointwise squared loss on the observed clicks only (every label is 1, no negatives)
        double[][] P = init(USERS, new Random(1)), Q = init(ITEMS, new Random(2));
        for (int ep = 1; ep <= 1000; ep++) {
            for (int u = 0; u < USERS; u++)
                for (int i : train.get(u)) {
                    double e = 1 - dot(P[u], Q[i]);
                    for (int f = 0; f < K; f++) {
                        double pu = P[u][f], qi = Q[i][f];
                        P[u][f] += 0.05 * (e * qi - 0.01 * pu);
                        Q[i][f] += 0.05 * (e * pu - 0.01 * qi);
                    }
                }
            if (ep == 50 || ep == 200 || ep == 1000) {
                double seenSum = 0, unseenSum = 0; int unseenN = 0;
                for (int u = 0; u < USERS; u++)
                    for (int i = 0; i < ITEMS; i++) {
                        if (train.get(u).contains(i)) seenSum += dot(P[u], Q[i]);
                        else { unseenSum += dot(P[u], Q[i]); unseenN++; }
                    }
                double[][] Pf = P, Qf = Q;
                System.out.printf(Locale.ROOT, "positives only %-4d %s  avg score clicked %.3f, never clicked %.3f%n", ep,
                        evaluate((u, i) -> dot(Pf[u], Qf[i]), train, heldOut), seenSum / total, unseenSum / unseenN);
            }
        }

        Random order = new Random(3);
        // (b) BPR: sample (u, clicked i, unclicked j), push score(u,i) above score(u,j).
        // loss = -ln sigmoid(x_uij), x_uij = P[u].(Q[i] - Q[j]); gradient factor g = 1 - sigmoid(x_uij)
        double[][] P2 = init(USERS, new Random(1)), Q2 = init(ITEMS, new Random(2));
        for (int ep = 1; ep <= 60; ep++) {
            double lossSum = 0;
            for (int step = 0; step < total; step++) {
                int u = order.nextInt(USERS);
                List<Integer> pos = new ArrayList<>(train.get(u));
                int i = pos.get(order.nextInt(pos.size()));
                int j;
                do { j = order.nextInt(ITEMS); } while (train.get(u).contains(j));   // a sampled negative
                double x = dot(P2[u], Q2[i]) - dot(P2[u], Q2[j]);
                double sig = 1 / (1 + StrictMath.exp(-x));
                lossSum += -StrictMath.log(sig);
                double g = 1 - sig, lr = 0.05, reg = 0.01;
                for (int f = 0; f < K; f++) {
                    double pu = P2[u][f], qi = Q2[i][f], qj = Q2[j][f];
                    P2[u][f] += lr * (g * (qi - qj) - reg * pu);
                    Q2[i][f] += lr * (g * pu - reg * qi);
                    Q2[j][f] += lr * (-g * pu - reg * qj);
                }
            }
            if (ep == 1 || ep == 10 || ep == 30 || ep == 60)
                System.out.printf(Locale.ROOT, "BPR epoch %-4d      avg loss %.4f  %s%n", ep, lossSum / total,
                        evaluate((u, it) -> dot(P2[u], Q2[it]), train, heldOut));
        }
    }
}
```

```output
implicit clicks: 398 train, 80 held out; density 14.9%
popularity          HR@5 0.250  AUC 0.623
positives only 50   HR@5 0.338  AUC 0.692  avg score clicked 0.986, never clicked 0.584
positives only 200  HR@5 0.350  AUC 0.693  avg score clicked 0.989, never clicked 0.713
positives only 1000 HR@5 0.400  AUC 0.713  avg score clicked 0.990, never clicked 0.892
BPR epoch 1         avg loss 0.6919  HR@5 0.163  AUC 0.494
BPR epoch 10        avg loss 0.6493  HR@5 0.250  AUC 0.561
BPR epoch 30        avg loss 0.2500  HR@5 0.438  AUC 0.721
BPR epoch 60        avg loss 0.1438  HR@5 0.500  AUC 0.744
```

- **Popularity**: HR@5 0.250, AUC 0.623. Random se kaafi upar (random ka AUC 0.5), kyunki data mein popularity sach mein hai.
- **Positives only**: thodi ranking toh aayi (AUC ~0.69–0.71, low-rank structure ki wajah se), par last column dekho: kabhi click na hue items ka average score 0.584 → 0.713 → **0.892**. Model sab kuch "1" ki taraf dhakel raha hai; uski ranking ek side-effect hai, objective nahi. Iske scores ko probability ya threshold ki tarah use karna galat hai.
- **BPR**: loss 0.69 (= ln 2, random start, sigmoid(0) = 0.5) se 0.14 tak gira, aur HR@5 **0.500**, AUC **0.744**: popularity ka double hit rate. Epoch 1 pe AUC 0.494 (abhi random), epoch 30 tak 0.721.
- Sirf 80 users pe HR@5 ka 0.400 vs 0.500 = 8 users ka farak. Chhote eval sets pe aise faraq noise ho sakte hain; confidence intervals aur paired comparisons ke liye [aie-15](#/topic/aie-15) aur [ml-07](#/topic/ml-07).

**Negatives kahan se?**

| Source | Kya | Dhyan |
|---|---|---|
| Uniform random | Catalog se koi bhi item | Sasta; zyaadatar "easy" negatives (cricket fan ko knitting kit), model jaldi seekh jaata hai, phir signal kam |
| Popularity-weighted | Popular items zyada baar negative | Popular items ko "galat" bolne ki zyada practice; bias control karna padta hai (two-tower section) |
| Impressions (dikha, click nahi) | Logged "skip" | Asli negative ke paas, par position bias wala (neeche hi tha toh dekha hi nahi), aur kai baar user ko pasand tha, bas us waqt nahi |
| Hard negatives | Model ke hisaab se high score par galat | Model ko baarik farak sikhate hain; zyada hard = asli positives bhi negatives ban jaate hain (false negatives), training bigadti hai |

## Two-tower models: retrieval at scale

MF mein `p_u` aur `q_i` **ID ke lookup** hain: naya user ya item aaya toh vector nahi. **Two-tower** (dual encoder) MF ko generalise karta hai:

- **User tower**: user ke features (recent items, search queries, city, device, time) → neural network → vector `u`.
- **Item tower**: item ke features (id, category, brand, price band, title embedding, image embedding) → network → vector `v`.
- **Score** = `u · v` (dot product, kabhi cosine).

MF ek special case hai: dono towers sirf ID ki embedding table, koi feature nahi. Towers ka faayda: content features se naye item ka vector turant ([gsd-d07](#/topic/gsd-d07) cold start), aur user tower request time pe recent session se chal sakta hai.

Serving trick ye hai ki dono towers **alag** hain: saare item vectors offline compute karke ANN index mein ([aie-08](#/topic/aie-08)), request pe sirf user tower chalao aur index se top-500 nikalo. Crore items pe milliseconds. Isi wajah se two-tower **candidate generation** ka model hai, final ranking ka nahi: user aur item ke beech "cross" features (is user ne is brand se pehle kya khareeda) tower mein nahi aa sakte, kyunki item vectors user ko jaane bina pehle ban chuke hain.

### Training: softmax over items, aur sampled softmax

Two-tower ko ek **classification** ki tarah train karte hain: "is user state ke baad kaunsa item aaya, saare items mein se?"

```text
P(i | u) = exp(u · v_i) / Σ_(all items j) exp(u · v_j)
loss     = -ln P(i_true | u)
```

Problem: denominator mein crore items. Har training example pe crore dot products namumkin. Toh **sampled softmax**: denominator mein sirf positive + kuch sampled negatives. YouTube ka DNN recommender (Covington, Adams, Sargin, RecSys 2016) isi tarah train hua tha aur candidate generation → ranking wala two-stage design isi paper se standard bana (exact numbers neeche note mein).

**In-batch negatives** sabse sasta tareeka hai: batch mein B (user, item) pairs hain. Har user ke liye **baaki B−1 users ke positive items** hi uske negatives. Ek B×B score matrix banao (`U · Vᵀ`), diagonal = positives, har row pe softmax cross-entropy. Negatives ke vectors already compute ho chuke the, toh muft.

### Sampling bias aur logQ correction

In-batch negatives **random nahi** hain: batch mein item utni baar aata hai jitna woh interactions mein aata hai. Popular item (sabka favourite) har doosre batch mein negative banta hai, aur model ko baar-baar sunna padta hai "ye item is user ke liye galat hai". Nateeja: model popular items ko **zarurat se zyada neeche** dhakelta hai. Yi et al. (RecSys 2019, Google) ne yahi dikhaya ki in-batch loss "is subject to sampling bias", khaas kar power-law data pe, aur fix diya: training mein har item ke logit se uski **sampling probability ka log** ghatao:

```text
corrected logit(u, j) = u · v_j - ln(p_j)       p_j = share of training events that contain item j
```

Numbers se samjho (neeche ke demo ke items): sabse frequent item ka `p = 0.1447`, toh `ln p = −1.93`; sabse rare ka `p = 0.0008`, toh `ln p = −7.13`. Ghatane pe popular item ka logit **+1.93** aur rare item ka **+7.13** badhta hai. Matlab training mein rare negatives ko zyada "awaaz" milti hai aur popular negatives ka over-representation cancel hota hai. Ye correction **sirf training mein** lagta hai; serving pe raw `u · v`.

Demo: 300 users, 60 items, power-law popularity (item ka weight `1/rank` × taste match), 9,000 events (pehle 7,500 train, baaki 1,500 test). User aur item tower yahan sirf embedding tables hain (8 dims), taaki maths saaf dikhe. In-batch softmax (batch 64), 20 epochs, ek baar bina correction, ek baar logQ ke saath. Evaluation: har test event pe saare 60 items rank, **recall@10** (sahi item top 10 mein?), aur top-10 slots ka kitna hissa "head" items (6 sabse frequent) ko mila:

```java run
import java.util.*;

public class Main {
    static final int USERS = 300, ITEMS = 60, D = 8, HEAD = 6, BATCH = 64;
    static final Set<Integer> HEAD_ITEMS = new TreeSet<>();   // the 6 most frequent items in training

    record Event(int user, int item) {}

    static double dot(double[] a, double[] b) {
        double s = 0;
        for (int f = 0; f < a.length; f++) s += a[f] * b[f];
        return s;
    }

    // Train user and item embedding tables with an in-batch softmax: for each user in the batch,
    // its own item is the positive and the other items in the batch are the negatives.
    // With logQ, each column's logit is s - ln(p_item), where p_item = how often the item shows up in batches.
    static double[][][] train(List<Event> data, double[] logQ, boolean correct, int epochs) {
        Random rnd = new Random(42);
        double[][] U = new double[USERS][D], V = new double[ITEMS][D];
        for (double[] r : U) for (int f = 0; f < D; f++) r[f] = 0.1 * rnd.nextGaussian();
        for (double[] r : V) for (int f = 0; f < D; f++) r[f] = 0.1 * rnd.nextGaussian();
        List<Event> order = new ArrayList<>(data);
        double lr = 0.05;
        for (int ep = 0; ep < epochs; ep++) {
            Collections.shuffle(order, rnd);
            for (int start = 0; start + BATCH <= order.size(); start += BATCH) {
                List<Event> b = order.subList(start, start + BATCH);
                double[][] gradU = new double[BATCH][D], gradV = new double[BATCH][D];
                for (int a = 0; a < BATCH; a++) {
                    double[] logits = new double[BATCH];
                    double max = Double.NEGATIVE_INFINITY;
                    for (int c = 0; c < BATCH; c++) {
                        logits[c] = dot(U[b.get(a).user()], V[b.get(c).item()]) - (correct ? logQ[b.get(c).item()] : 0);
                        max = Math.max(max, logits[c]);
                    }
                    double z = 0;
                    for (int c = 0; c < BATCH; c++) { logits[c] = StrictMath.exp(logits[c] - max); z += logits[c]; }
                    for (int c = 0; c < BATCH; c++) {
                        double g = logits[c] / z - (c == a ? 1 : 0);        // d loss / d logit = softmax - one-hot
                        for (int f = 0; f < D; f++) {
                            gradU[a][f] += g * V[b.get(c).item()][f];
                            gradV[c][f] += g * U[b.get(a).user()][f];
                        }
                    }
                }
                for (int a = 0; a < BATCH; a++)
                    for (int f = 0; f < D; f++) {
                        U[b.get(a).user()][f] -= lr * gradU[a][f];
                        V[b.get(a).item()][f] -= lr * gradV[a][f];
                    }
            }
        }
        return new double[][][] {U, V};
    }

    // Serving: rank ALL items by the raw dot product (no correction at serving time).
    static void evaluate(String name, double[][][] m, List<Event> test) {
        double hits = 0, headShare = 0;
        for (Event e : test) {
            double[] u = m[0][e.user()];
            Integer[] ids = new Integer[ITEMS];
            for (int i = 0; i < ITEMS; i++) ids[i] = i;
            Arrays.sort(ids, (x, y) -> Double.compare(dot(u, m[1][y]), dot(u, m[1][x])));
            for (int r = 0; r < 10; r++) {
                if (ids[r] == e.item()) hits++;
                if (HEAD_ITEMS.contains(ids[r])) headShare++;
            }
        }
        System.out.printf(Locale.ROOT, "%-16s recall@10 %.3f   head items in top-10 %.1f%%%n", name, hits / test.size(),
                100 * headShare / (10.0 * test.size()));
    }

    public static void main(String[] args) {
        Random rnd = new Random(7);
        double[][] tu = new double[USERS][3], ti = new double[ITEMS][3];
        for (double[] t : tu) for (int f = 0; f < 3; f++) t[f] = rnd.nextGaussian();
        for (double[] t : ti) for (int f = 0; f < 3; f++) t[f] = rnd.nextGaussian();
        // Power-law popularity: item 0 is the most popular, item 59 the least (weight 1 / (rank + 1))
        List<Event> all = new ArrayList<>();
        for (int n = 0; n < 9000; n++) {
            int u = rnd.nextInt(USERS);
            double[] w = new double[ITEMS];
            double sum = 0;
            for (int i = 0; i < ITEMS; i++) { w[i] = (1.0 / (i + 1)) * StrictMath.exp(1.5 * dot(tu[u], ti[i])); sum += w[i]; }
            double x = rnd.nextDouble() * sum;
            int item = 0;
            while ((x -= w[item]) > 0) item++;
            all.add(new Event(u, item));
        }
        List<Event> train = all.subList(0, 7500), test = all.subList(7500, all.size());
        int[] count = new int[ITEMS];
        for (Event e : train) count[e.item()]++;
        double[] logQ = new double[ITEMS];
        for (int i = 0; i < ITEMS; i++) logQ[i] = StrictMath.log(Math.max(count[i], 1) / (double) train.size());
        Integer[] byCount = new Integer[ITEMS];
        for (int i = 0; i < ITEMS; i++) byCount[i] = i;
        Arrays.sort(byCount, (x, y) -> count[y] != count[x] ? count[y] - count[x] : x - y);
        for (int r = 0; r < HEAD; r++) HEAD_ITEMS.add(byCount[r]);
        int headEvents = 0;
        for (Event e : test) if (HEAD_ITEMS.contains(e.item())) headEvents++;
        System.out.printf(Locale.ROOT, "train %d events, test %d; most frequent item p=%.4f, least frequent p=%.4f%n",
                train.size(), test.size(), count[byCount[0]] / 7500.0, count[byCount[ITEMS - 1]] / 7500.0);
        System.out.printf(Locale.ROOT, "head = top %d items by frequency = %.1f%% of test events%n", HEAD, 100.0 * headEvents / test.size());

        int[] pop = new int[ITEMS];
        for (int i = 0; i < ITEMS; i++) pop[i] = count[i];
        double[][] U0 = new double[USERS][1], V0 = new double[ITEMS][1];
        for (int i = 0; i < ITEMS; i++) V0[i][0] = pop[i];
        for (double[] r : U0) r[0] = 1;
        evaluate("popularity", new double[][][] {U0, V0}, test);
        evaluate("in-batch", train(train, logQ, false, 20), test);
        evaluate("in-batch + logQ", train(train, logQ, true, 20), test);
    }
}
```

```output
train 7500 events, test 1500; most frequent item p=0.1447, least frequent p=0.0008
head = top 6 items by frequency = 51.6% of test events
popularity       recall@10 0.631   head items in top-10 60.0%
in-batch         recall@10 0.699   head items in top-10 10.9%
in-batch + logQ  recall@10 0.852   head items in top-10 25.1%
```

- Data mein **head** (6 items) test events ka **51.6%** hai. Popularity baseline recall@10 0.631.
- **In-batch, bina correction**: recall@10 0.699, par head items ko top-10 slots ka sirf **10.9%** mila. Model ne popular items ko itna saza di ki woh user ke liye sahi hone pe bhi neeche chale gaye.
- **logQ ke saath**: recall@10 **0.852**, head share 25.1%. Same model, same data, same epochs: sirf training logit mein ek `− ln p_j`.
- Asli systems mein `p_j` streaming data se estimate hota hai (item kitni der baad dobara batch mein aaya), aur in-batch ke saath kuch **uniform random** negatives bhi milaate hain, taaki long-tail items bhi kabhi negative banein (in-batch mein woh lagbhag kabhi nahi aate).

::: note
**Current as of Dec 2026** (docs/ai-facts.md T26, T27, W32): Covington, Adams, Sargin, "Deep Neural Networks for YouTube Recommendations", RecSys 2016, pp. 191–198: candidate generation "millions" se "hundreds", ranking ke baad "dozens"; candidate model sampled softmax se (kuch hazaar sampled negatives, full softmax se 100x se zyada tez), ANN se serve; ranking watch time pe, kyunki clicks "clickbait" ko reward karte hain. Yi et al., "Sampling-Bias-Corrected Neural Modeling for Large Corpus Item Recommendations", RecSys 2019: streaming item-frequency estimate se correction, YouTube pe "tens of millions" videos pe deploy.
:::

::: interview
"Two-tower model kaise train karoge, aur in-batch negatives mein kya problem hai?" Strong answer: "User tower user features aur recent events se vector banata hai, item tower item id plus content se; score dot product. Training: next interaction ko softmax over items ki tarah, par full softmax mehenga, toh in-batch negatives: batch ke baaki positives. Problem: woh popularity ke hisaab se sample hote hain, toh popular items ko model zarurat se zyada penalise karta hai. Fix: logQ correction, training logit se log(item ki sampling probability) ghatao, frequency streaming se estimate; plus kuch uniform random negatives long tail ke liye. Serving pe raw dot product, item vectors ANN index mein. Two-tower candidates deta hai; cross features wala ranker baad mein."
:::

## Funnel: candidate generation → ranking → re-ranking

Ek model crore items pe heavy features ke saath score nahi kar sakta. Isliye har production recommender ek funnel hai (system details, latency budget aur fallbacks [gsd-d07](#/topic/gsd-d07) mein):

```mermaid
flowchart LR
    C["Catalog: crores"] --> G["Candidate generation: two-tower ANN, co-visitation, trending"]
    G --> L["Light ranker: about 1,000 to 200"]
    L --> H["Heavy ranker: cross features, multi-task"]
    H --> R["Re-rank: diversity, rules"]
    R --> S["20 shown"]
```

| Stage | ML ka sawaal | Metric |
|---|---|---|
| Candidate generation | Recall: sahi item ~1,000 mein aaya? Kai sources (two-tower, item-item co-visitation, trending), har ek alag "kyun" | Recall@1000, source-wise recall |
| Ranking | Order: in ~200 mein kaun upar? Rich features, cross features, multi-task heads | nDCG@k, AUC, log loss (agar calibrated chahiye) |
| Re-ranking | List-level: diversity, freshness, fairness, business rules | Diversity, coverage, online metrics |

Candidate stage ko precision se mat naapo: order ranker ka kaam hai. Aur ranker ko sirf un candidates pe evaluate karo jo candidate stage deta hai, poore catalog pe nahi.

## Ranking model: features aur losses

### Features

| Group | Examples |
|---|---|
| User | Age of account, city, device, purchase frequency, category affinities (last 30 din) |
| Item | Category, brand, price, rating, age, CTR last 1h/7d, stock |
| **User × item (cross)** | "Is user ne is brand/category mein pehle kya kiya", price vs user ka usual price band, two-tower ka `u · v` score, item-item similarity to user's recent items |
| Context | Time of day, day of week, surface (home vs product page), position (training mein; neeche position bias) |

Cross features hi ranker ko candidate model se behtar banate hain. Categorical features (user id, item id, brand) **embedding tables** se aate hain, jo recommendation models ki memory ka sabse bada hissa hain.

Models: tabular features pe **gradient-boosted trees** (GBDT, [ml-03](#/topic/ml-03)) strong aur sasta default hai. Bade scale pe deep models: **Wide & Deep** (Cheng et al., Google, DLRS 2016: "wide" linear part memorise karta hai cross features, "deep" part generalise karta hai embeddings se), aur **DLRM** (Naumov et al., Facebook, 2019: categorical features ki embedding tables + MLP, embedding tables pe model parallelism). Ranker aksar **multi-task** hota hai: P(click), P(add-to-cart), P(purchase) ek saath, final score unka weighted sum ([gsd-d07](#/topic/gsd-d07) deep dive 1 mein calibration ke saath).

### Teen tarah ke losses

| Loss | Kya seekhta hai | Example | Kab |
|---|---|---|---|
| **Pointwise** | Har item akele: "P(click) kya hai?" | Log loss (logistic regression, GBDT with logloss), MSE on ratings | Jab score ko **probability** ki tarah use karna hai: ads (bid × pCTR), multi-task sum, thresholds |
| **Pairwise** | Do items ka order: "i, j se upar ho" | BPR, RankNet: `−ln σ(s_i − s_j)` | Implicit feedback, jab sirf order matter karta hai |
| **Listwise** | Poori list: "sahi item ki probability poori list pe" | Softmax cross-entropy, LambdaMART (ranking metric seedha target) | Search/recs ranking jahan nDCG jaisa list metric important hai |

LambdaMART: Burges ke MSR tech report (2010) ke mutabiq "the boosted tree version of LambdaRank, which is based on RankNet": GBDT jo pairs ke gradients ko unke **nDCG pe asar** se weight karta hai (upar ke slots ki galti zyada mehengi). Learning-to-rank ka sabse common strong baseline.

Demo: ek user ki list, 4 items, A aur C click hue. Same scores pe teeno losses, phir scores mein ek constant jodo/ghatao, phir order bigaado:

```java run
import java.util.*;

public class Main {
    static double sigmoid(double x) { return 1 / (1 + StrictMath.exp(-x)); }

    // Pointwise: each item alone, log loss against its 0/1 label.
    static double pointwise(double[] s, int[] y) {
        double l = 0;
        for (int i = 0; i < s.length; i++) l += -(y[i] == 1 ? StrictMath.log(sigmoid(s[i])) : StrictMath.log(1 - sigmoid(s[i])));
        return l / s.length;
    }

    // Pairwise (BPR / RankNet style): every (relevant i, non-relevant j) pair, loss -ln sigmoid(s_i - s_j).
    static double pairwise(double[] s, int[] y) {
        double l = 0; int n = 0;
        for (int i = 0; i < s.length; i++)
            for (int j = 0; j < s.length; j++)
                if (y[i] == 1 && y[j] == 0) { l += -StrictMath.log(sigmoid(s[i] - s[j])); n++; }
        return l / n;
    }

    // Listwise (softmax): -ln of the softmax probability of each relevant item over the whole list.
    static double listwise(double[] s, int[] y) {
        double z = 0;
        for (double x : s) z += StrictMath.exp(x);
        double l = 0; int n = 0;
        for (int i = 0; i < s.length; i++) if (y[i] == 1) { l += -StrictMath.log(StrictMath.exp(s[i]) / z); n++; }
        return l / n;
    }

    static double[] add(double[] s, double c) {
        double[] out = s.clone();
        for (int i = 0; i < out.length; i++) out[i] += c;
        return out;
    }

    static void row(String name, double[] s, int[] y) {
        StringJoiner j = new StringJoiner(" ", "[", "]");
        for (double x : s) j.add(String.format(Locale.ROOT, "%4.1f", x));
        System.out.printf(Locale.ROOT, "%-16s %s  pointwise %.4f  pairwise %.4f  listwise %.4f%n", name,
                j, pointwise(s, y), pairwise(s, y), listwise(s, y));
    }

    public static void main(String[] args) {
        int[] y = {1, 0, 1, 0};                 // one user's list: items A and C were clicked
        double[] s = {2.0, 0.5, 1.0, -1.0};      // model scores (logits)
        System.out.println("labels " + Arrays.toString(y));
        row("scores", s, y);
        row("same scores + 3", add(s, 3), y);
        row("same scores - 3", add(s, -3), y);
        row("C and B swapped", new double[] {2.0, 1.0, 0.5, -1.0}, y);
    }
}
```

```output
labels [1, 0, 1, 0]
scores           [ 2.0  0.5  1.0 -1.0]  pointwise 0.4319  pairwise 0.2128  listwise 0.9952
same scores + 3  [ 5.0  3.5  4.0  2.0]  pointwise 1.4204  pairwise 0.2128  listwise 0.9952
same scores - 3  [-1.0 -2.5 -2.0 -4.0]  pointwise 0.8843  pairwise 0.2128  listwise 0.9952
C and B swapped  [ 2.0  1.0  0.5 -1.0]  pointwise 0.5569  pairwise 0.3843  listwise 1.2452
```

- Sab scores **+3** ya **−3**: pairwise (0.2128) aur listwise (0.9952) **bilkul same**, pointwise 0.4319 se 1.4204 / 0.8843. Pairwise aur listwise sirf **differences** dekhte hain: order wahi, loss wahi. Pointwise absolute value dekhta hai, kyunki woh probability maang raha hai.
- Iska matlab: pairwise/listwise model ke scores **calibrated probabilities nahi** hain. Ads mein `bid × pCTR` chahiye toh pointwise (ya ranking loss + alag calibration step). Recs mein sirf order chahiye toh pairwise/listwise.
- **C aur B swap** (clicked item C ab non-clicked B se neeche): teeno losses badhe. Pairwise 0.2128 → 0.3843: ek pair (C, B) ulta ho gaya.

## Metrics aur evaluation protocol

Definitions [ml-02](#/topic/ml-02) (aur RAG framing mein [aie-15](#/topic/aie-15)) mein hain; yahan recsys ka recap aur woh protocol jo log galat karte hain.

| Metric | Formula / matlab | Recsys mein kab |
|---|---|---|
| Precision@k | top-k mein relevant / k | "Dikhaye 10 mein se kitne kaam ke" |
| Recall@k / Hit rate@k | relevant jo top-k mein aaye / saare relevant; leave-one-out mein HR@k = held-out item top-k mein? | Candidate generation (k = 500–1000), next-item prediction |
| MRR | mean of 1 / rank of first relevant | Ek hi sahi jawab |
| MAP | precision ka average har relevant ki position pe, phir users pe mean | Kai relevant items, order matter |
| nDCG@k | DCG = Σ rel_i / log2(i + 1), divided by ideal DCG | Graded relevance (purchase > click), upar ke slots zyada important |
| AUC (per user) | random positive random negative se upar | BPR jaise pairwise models |
| Coverage | kitne % catalog items kabhi recommend hue | Long tail, sellers ke liye fairness |
| Diversity / novelty | list ke andar pair similarity; kitne "naye" (kam popular) items | Filter bubble check |

nDCG ki definition (log base 2, `rel_i / log2(i + 1)`) Järvelin & Kekäläinen (ACM TOIS, 2002) se aati hai; aie-15 aur ml-02 bhi yahi convention use karte hain.

**Protocol: jahan log galti karte hain**

1. **Time-based split**, random nahi. Random split mein model ek user ki "kal" ki activity training mein dekh ke "aaj" predict karta hai: leakage ([ml-01](#/topic/ml-01)). Din 1–28 train, din 29–30 test; ya har user ka **aakhri** interaction held out (leave-last-out). Upar ke BPR demo mein held-out random tha kyunki data mein time nahi tha; asli data pe last.
2. **Seen items hatao**: jo user ne train mein le liye, unhe rank mat karo (warna "already bought" items top pe aake metric fool karte hain), jab tak re-purchase product ka hissa na ho (groceries).
3. **Full ranking vs sampled metrics**: kai papers 100 random negatives ke against hit rate naapte hain (sasta). Ye number full-catalog ranking se alag hota hai, aur do models ka order bhi palat sakta hai. Jahan ho sake, poore catalog (ya poore candidate set) pe rank karo.
4. **Selection bias**: logged data mein labels sirf un items ke hain jo **purane model ne dikhaye**. Naya model kuch alag dikhayega jiska label hi nahi. Isliye offline metric sirf ek gate hai; faisla online A/B ([ml-07](#/topic/ml-07)).
5. **Beyond accuracy**: coverage, diversity, novelty saath mein report karo. Accuracy badhi aur coverage aadhi hui = popularity collapse ki shuruaat.

### Offline vs online

| | Offline | Online |
|---|---|---|
| Kya | Logged data pe replay: recall@k, nDCG, AUC | Asli users pe A/B test: purchases per session, GMV, retention, guardrails |
| Fayda | Sasta, tez, har idea try ho sakta hai | Sach: asli behaviour, asli exposure |
| Dikkat | Selection bias, position bias, purane model ka exposure; offline +2% nDCG online 0 ho sakta hai | Dheema (hafte), traffic limited, novelty effect |

Beech ke do tools:

- **Interleaving**: do rankers A aur B ki lists ko ek list mein mila ke ek hi user ko dikhao (Team-Draft Interleaving: jaise team sports mein bari-bari players chunte hain), aur clicks us ranker ko credit karo jiska item tha. Chapelle, Joachims, Radlinski, Yue (ACM TOIS, 2012) ne commercial search data pe dikhaya ki interleaving A/B ke click metrics se kahin zyada sensitive hai, "over an order of magnitude" kam queries mein faisla. Ranker ki shortlisting ke liye achha; final business metric phir bhi A/B se.
- **Off-policy evaluation**: agar logging policy ne items **probabilities ke saath** chune (exploration), toh naye policy ka expected reward logged data se inverse propensity weighting se estimate ho sakta hai. Iske liye `shown_prob` log karna padta hai ([gsd-d07](#/topic/gsd-d07) deep dive 7).

## Cold start

| Case | Problem | ML jawab |
|---|---|---|
| **Naya item** | Koi interaction nahi, ID embedding untrained, co-visitation zero | Content features (title, category, image embeddings) item tower mein; explore slots (thode impressions guaranteed, bandit-style); jaise hi kuch hazaar impressions, normal sources |
| **Naya user** | History nahi | Context (city, device, install source, time), onboarding picks, popular/trending in segment; session hi history: 2–3 clicks ke baad user tower personalise karta hai |
| **Naya system** | Kisi ka data nahi | Popularity + content-based + rules; logging shuru karo, exploration se data kamao |

Interview mein "cold start" pe ek line ka jawab ("popular items dikha denge") L4 se neeche hai. Achha jawab: item cold start = content features + exploration, user cold start = context + session + segment popularity, aur dono ka metric alag track karo (naye items ka impression share, naye users ka day-1 engagement).

## Biases aur feedback loops

Recommender ka training data **uske apne pichhle decisions** se banta hai. Isliye uske labels biased hain, aur ye bias khud ko badhata hai.

### Position bias

Slot 1 ka item zyada click hota hai kyunki **log use dekhte hain**, zaroori nahi ki woh behtar ho. Simple model (examination hypothesis): `P(click) = P(user ne slot dekha) × P(click | dekha)`. Naive CTR dono ko mila deta hai.

Fix ke teen step: (1) traffic ke chhote hisse pe **order randomise** karo, (2) usse har slot ki examination probability naapo, (3) saare logged clicks ko **1 / examination(slot)** se weight karo (inverse propensity weighting, IPW). Demo: 5 items, purana ranker hamesha A, B, C, D, E order mein dikhata hai; 2% traffic randomised. Asli attractiveness C (0.30) > E (0.20) > B > A > D hai:

```java run
import java.util.*;

public class Main {
    public static void main(String[] args) {
        String[] items = {"A", "B", "C", "D", "E"};
        double[] attract = {0.10, 0.12, 0.30, 0.08, 0.20};   // true P(click | the user looked at it)
        double[] examine = {1.00, 0.60, 0.40, 0.30, 0.20};   // P(user looks at slot 1..5): position bias
        Random rnd = new Random(42);

        // Production: the old ranker always shows the same order A, B, C, D, E.
        // 2% of traffic is a randomised bucket that shuffles the order (cheap exploration).
        int[] imp = new int[5], clk = new int[5];
        int[][] allClk = new int[5][5];                       // clicks per item per slot, all traffic
        int[] rImp = new int[5], rClk = new int[5];
        int[][] slotImp = new int[5][5], slotClk = new int[5][5];
        for (int n = 0; n < 200_000; n++) {
            boolean randomised = rnd.nextDouble() < 0.02;
            List<Integer> order = new ArrayList<>(List.of(0, 1, 2, 3, 4));
            if (randomised) Collections.shuffle(order, rnd);
            for (int pos = 0; pos < 5; pos++) {
                int it = order.get(pos);
                boolean click = rnd.nextDouble() < examine[pos] && rnd.nextDouble() < attract[it];
                imp[it]++;
                if (click) { clk[it]++; allClk[it][pos]++; }
                if (randomised) {
                    rImp[it]++; if (click) rClk[it]++;
                    slotImp[it][pos]++; if (click) slotClk[it][pos]++;
                }
            }
        }
        // Step 1: estimate the examination curve from the randomised bucket alone:
        // in that bucket every item sits in every slot equally often, so slot CTR / slot-1 CTR ~ examine[pos].
        double[] slotCtr = new double[5];
        for (int pos = 0; pos < 5; pos++) {
            int i = 0, c = 0;
            for (int it = 0; it < 5; it++) { i += slotImp[it][pos]; c += slotClk[it][pos]; }
            slotCtr[pos] = c / (double) i;
        }
        System.out.print("estimated examination by slot:");
        for (int pos = 0; pos < 5; pos++) System.out.printf(Locale.ROOT, " %.2f", slotCtr[pos] / slotCtr[0]);
        System.out.println("   (true 1.00 0.60 0.40 0.30 0.20)");

        // Step 2: inverse propensity weighting on ALL traffic: a click in slot p counts 1 / examination(p).
        double[] ipw = new double[5];
        for (int it = 0; it < 5; it++) {
            double w = 0;
            for (int pos = 0; pos < 5; pos++) w += allClk[it][pos] / (slotCtr[pos] / slotCtr[0]);
            ipw[it] = w / imp[it];
        }

        System.out.println("item  true   naive CTR   IPW CTR   randomised-only CTR");
        for (int it = 0; it < 5; it++)
            System.out.printf(Locale.ROOT, "  %s   %.2f   %.3f       %.3f     %.3f (n=%d)%n", items[it], attract[it],
                    clk[it] / (double) imp[it], ipw[it], rClk[it] / (double) rImp[it], rImp[it]);
    }
}
```

```output
estimated examination by slot: 1.00 0.58 0.44 0.31 0.21   (true 1.00 0.60 0.40 0.30 0.20)
item  true   naive CTR   IPW CTR   randomised-only CTR
  A   0.10   0.099       0.100     0.050 (n=3962)
  B   0.12   0.072       0.124     0.060 (n=3962)
  C   0.30   0.119       0.272     0.140 (n=3962)
  D   0.08   0.024       0.078     0.038 (n=3962)
  E   0.20   0.040       0.185     0.098 (n=3962)
```

- **Naive CTR** order: C, A, B, E, D. A (asli 0.10) B (0.12) se upar aur E (asli 0.20, doosra best) chauthe number pe, sirf kyunki E hamesha slot 5 pe tha jahan sirf 20% log dekhte hain. Is data pe train hua model yahi galat order seekhega, aur agle din phir A ko upar rakhega: **loop**.
- **Randomised bucket** se examination curve: 1.00, 0.58, 0.44, 0.31, 0.21 (asli 1.00, 0.60, 0.40, 0.30, 0.20). Ye slot 1 ke relative hai: slot 1 ki absolute examination pata nahi, par ranking ke liye relative kaafi hai.
- **IPW CTR**: C 0.272, E 0.185, B 0.124, A 0.100, D 0.078: sahi order, aur values asli ke paas. Randomised-only CTR bhi sahi order deta hai (har item har slot pe barabar), par woh sirf 2% traffic pe hai (n = 3,962) aur values aadhi (average examination se scaled).
- Training mein doosra common tareeka: **position ko feature** ki tarah daalo, aur serving pe sab candidates ke liye position = 1 set karo ("agar ye slot 1 pe hota toh"). [gsd-d07](#/topic/gsd-d07) deep dive 1.

### Popularity bias, selection bias aur feedback loops

- **Popularity bias**: data mein popular items ke zyada interactions, model unhe aur upar rakhta hai, unhe aur interactions milte hain. Long tail aur naye sellers kabhi data nahi kamaate.
- **Selection bias (missing not at random)**: ratings sirf un items ki hain jo user ne khud chune (log pasand ki movies dekhte aur rate karte hain), aur clicks sirf un items ke jo dikhaye gaye. Khaali cells random khaali nahi hain.
- **Feedback loop**: model dikhata hai → users usi mein se chunte hain → wahi training data → model aur confident. Filter bubble aur popularity collapse yahin se.

Ilaaj (ek saath): training mein sampling-bias correction (logQ), position-bias correction (IPW ya position feature), re-ranking mein diversity, aur **exploration**: chhota traffic ya kuch slots bandit/random choices pe, **propensity log ke saath**, taaki model ko "jo usne kabhi nahi dikhaya" uska bhi data mile. Coverage aur long-tail share ko guardrail metric banao.

::: note
**Current as of Dec 2026** (docs/ai-facts.md T29, T30, T28): frontier pe "generative recommenders" hain: Meta ka HSTU (Zhai et al., ICML 2024) recommendation ko user actions ke sequence pe "sequential transduction" ki tarah formulate karta hai; paper ke mutabiq 1.5 trillion parameter wale HSTU-based models ne online A/B tests mein metrics 12.4% improve kiye. DLRM (Naumov et al., 2019) categorical features ki embedding tables pe model parallelism use karta hai. Pinterest ka PinSage (Ying et al., KDD 2018) graph convolution se item embeddings banata hai, 3 billion nodes aur 18 billion edges wale graph pe. SDE-2 interview mein ye "frontier" ke taur pe ek line; design classic funnel pe karo.
:::

## Interview traps: "kya hoga?"

Pehle khud socho, phir answer.

### Trap 1: RMSE gira, toh recommendations behtar

"Naye MF model ka test RMSE 0.92 se 0.88 hua. Ship karein?"

**Answer**: RMSE saare known ratings pe error hai, chahe woh items list mein kabhi aayein ya nahi; top-10 ka order alag cheez hai. RMSE 1-star vs 2-star ki galti ko bhi utna hi gin raha hai jitna top slot ki galti ko. Product ka sawaal top-k hai: recall@k / nDCG@k time-split pe, seen items hata ke, saath mein coverage. Aur offline se ship nahi: A/B pe purchases per session.

### Trap 2: implicit clicks pe MSE, sirf positives

"Hamare paas ratings nahi, sirf clicks hain. Clicks ko 1 maan ke MF train kar dete hain."

**Answer**: Training mein ek bhi 0 nahi, toh model sab kuch 1 predict karke loss zero kar sakta hai. Demo mein kabhi-na-click-hue items ka average score 0.892 tak chadh gaya. Negatives chahiye (sampled ya impressions) aur ranking loss (BPR/softmax), ya weighted ALS jahan khaali cells chhote confidence ke saath 0 hain.

### Trap 3: "item-item similarity 1.00, perfect match"

**Answer**: Dekho kitne users ke data se bani. Ek co-rater ke saath cosine ±1 (ya 0) hi aa sakta hai. Demo mein CSS ~ TypeScript 1.00 sirf ek user se tha; shrinkage `n / (n + λ)` se 0.33 hua. Minimum support ya shrinkage lagao, warna rare items ke neighbours noise hain.

### Trap 4: in-batch negatives "free lunch"

"In-batch negatives sasta hai, batch size 4,096 kar do, done."

**Answer**: Sasta hai par biased: negatives popularity ke hisaab se aate hain, toh popular items over-penalise hote hain. Demo mein bina correction head items ko top-10 slots ka 10.9% mila jabki woh 51.6% events the, aur recall 0.699 vs logQ ke saath 0.852. Fix: training logit se `ln p_j` ghatao, aur uniform random negatives bhi milao. Bada batch zyada negatives deta hai, bias nahi hatata.

### Trap 5: ranking model ka score = probability

"Ranker LambdaMART/BPR se train hua hai; uska score 0.8 hai toh 80% click chance."

**Answer**: Pairwise aur listwise losses sirf score differences dekhte hain (demo: sab scores +3 karne pe loss same). Score ka absolute level bekaar hai. Probability chahiye (ads bidding, multi-task weighted sum, thresholds) toh pointwise log loss se train karo, ya ranking model ke upar calibration (Platt/isotonic, [ml-02](#/topic/ml-02)).

### Trap 6: naive CTR se "best item"

"Item A ka CTR 9.9% hai aur E ka 4%, toh A behtar hai."

**Answer**: Pehle poochho dono kis slot pe dikhe. Demo mein E hamesha slot 5 pe tha (20% examination); asli attractiveness E ki double thi. Randomised traffic se examination curve naapo, IPW ya position feature se correct karo. Warna model apne purane order ko hi "sach" seekh leta hai.

### Trap 7: random train/test split

**Answer**: Recommendation time-series hai: random split future ko training mein daal deta hai (user ki kal ki purchase se aaj ki predict), metrics jhoothe achhe. Time-based split ya leave-last-out. Aur logged data ke labels purane model ke exposure se biased hain: offline sirf gate, decision A/B.

### Trap 8: two-tower ko final ranker banana

"Two-tower ka dot product hi final ranking ke liye use kar lete hain, ek hi model."

**Answer**: Two-tower mein user aur item alag-alag encode hote hain, toh cross features (is user ne is brand se pehle kya kiya, price vs user ka band, context × item) model mein aa hi nahi sakte. Woh candidate generation ke liye bana hai (ANN pe scale). Final order ek ranker deta hai jo ~200 candidates pe rich features ke saath chalta hai.

## Quick recap

- Data = sparse user × item matrix. Do sawaal: rating prediction (RMSE) vs top-k ranking (recall@k, nDCG@k); production mein top-k.
- Explicit (stars) vs implicit (clicks, views): implicit mein **missing ≠ negative**; negatives sample karo, strength = confidence.
- Popularity baseline pehle; content-based naye items ke liye achha par "same jaisa" hi deta hai.
- Item-item CF: adjusted cosine (mean-centred), prediction = user mean + weighted deviations; shrinkage `n / (n + λ)` rare pairs ke liye (demo: 1.00 → 0.33).
- MF: `mu + b_u + b_i + p_u · q_i`, L2 reg, SGD ke chaar update (purane values se). Demo: mean 1.249 → biases 1.028 → k=2 0.686; k=10 bina reg train 0.014 / test 0.936 (overfit). ALS: alternate least squares, parallel, implicit pe efficient.
- Implicit: positives-only collapse (never-clicked score 0.892 tak); BPR `−ln σ(s_i − s_j)`: HR@5 0.500 vs popularity 0.250.
- Two-tower: user tower + item tower, dot product, item vectors ANN mein; candidate generation ke liye. Sampled/in-batch softmax; logQ correction `u·v − ln p_j` training mein (demo recall@10 0.699 → 0.852), serving raw.
- Funnel: candidates (recall) → ranker (cross features, multi-task, GBDT/Wide & Deep/DLRM) → re-rank (diversity, rules). System side gsd-d07.
- Losses: pointwise (probability chahiye), pairwise (BPR/RankNet), listwise (softmax, LambdaMART); ranking losses shift-invariant, calibrated nahi.
- Protocol: time split, seen items hatao, full ranking, selection bias; offline gate, A/B decision; interleaving zyada sensitive.
- Cold start: items = content + exploration; users = context + session + segment popularity.
- Biases: position (randomise → examination curve → IPW; demo naive order galat, IPW sahi), popularity, selection, feedback loops; exploration with logged propensities.

::: card
@q Rating prediction aur top-k ranking mein kya farak hai?
@a Rating prediction har (user, item) ke liye ek number predict karta hai aur RMSE/MAE se naapa jaata hai, saare known ratings pe. Top-k ranking har user ke liye ordered list deta hai aur precision@k, recall@k, nDCG@k se naapa jaata hai; sirf upar ke slots matter karte hain. Production recommenders lagbhag hamesha top-k hain, aur RMSE achha hone se top-10 achha ho, ye zaroori nahi.
:::

::: card
@q Implicit feedback mein "missing is not negative" ka kya matlab hai?
@a Click/view data mein jo item user ne nahi chhua, woh zyaadatar usne dekha hi nahi; "pasand nahi" aur "nahi dekha" same dikhte hain. Isliye khaali cells ko seedha 0 label nahi maan sakte, aur sirf positives pe train karoge toh model sab kuch 1 bolega. Negatives sample karo (random, impressions), interaction strength ko confidence banao, aur ranking loss (BPR, softmax) lo.
:::

::: card
@q Item-item collaborative filtering kaise kaam karta hai?
@a Do items similar hain agar same users ne unhe similar rate kiya: har item ka column of ratings, user mean ghata ke (adjusted cosine), sirf common users pe cosine. Prediction = user ka mean + (similar items pe user ka deviation) ka similarity-weighted average, top-k neighbours se. Item similarities offline precompute hoti hain aur dheere badalti hain, isliye item-item user-user se zyada production mein chalta hai.
:::

::: card
@q CF mein shrinkage kyun lagate hain?
@a Jis similarity ke peeche sirf ek-do common users hain woh noise hai: ek co-rater ke saath cosine ±1 (ya 0) hi aata hai. Shrinkage similarity ko n / (n + λ) se multiply karta hai (n = co-raters), toh kam support wali similarity 0 ki taraf jaati hai. Demo mein CSS ~ TypeScript 1.00 (1 co-rater) shrink 2 pe 0.33 ho gaya aur better-supported neighbour upar aaya.
:::

::: card
@q Matrix factorization ka model aur SGD update kya hai?
@a r_hat = mu + b_u + b_i + p_u·q_i. Loss = observed ratings pe squared error + λ(biases² + |p_u|² + |q_i|²). Har rating pe e = r − r_hat, phir b_u += η(e − λb_u), b_i += η(e − λb_i), p_u += η(e·q_i − λp_u), q_i += η(e·p_u − λq_i), purane p_u aur q_i se. k aur λ validation pe tune.
:::

::: card
@q MF mein biases kyun zaroori hain?
@a Bahut saara signal sirf "ye user generous hai" aur "ye item sabko pasand hai" mein hota hai. Biases ise sasta pakadte hain, aur latent factors ko asli taste match pe dhyan dene dete hain. Demo mein global mean ka test RMSE 1.249 tha, sirf biases se 1.028, aur biases + 2 factors se 0.686. Interview mein pehle biases bolo.
:::

::: card
@q ALS kya hai aur SGD ki jagah kab use karoge?
@a Alternating Least Squares: item vectors fix karo toh har user vector ek closed-form least squares solve hai; phir users fix karke items solve; alternate. Har solve independent hai toh bahut parallel (Spark jaise), learning rate nahi, aur implicit feedback ke weighted version mein saare khaali cells efficiently handle hote hain. SGD flexible hai (koi bhi loss, BPR), ALS bade implicit matrices pe stable aur parallel.
:::

::: card
@q BPR loss kya hai?
@a Bayesian Personalized Ranking: triples (u, clicked i, sampled unclicked j), loss = −ln σ(score(u,i) − score(u,j)). Ye order seekhta hai, absolute value nahi, aur AUC se seedha juda hai (random positive random negative se upar). Update factor g = 1 − σ(x_uij): jitna galat, utna bada step. Implicit feedback pe MSE-on-positives ki jagah default.
:::

::: card
@q Two-tower model kya hai aur kahan use hota hai?
@a User tower (user features, recent events) aur item tower (id + content) do alag networks, score = dot product. Item vectors offline ANN index mein, request pe sirf user tower chalta hai, toh crore items pe milliseconds mein top-500. MF iska special case hai (sirf ID embeddings). Candidate generation ke liye hai, kyunki user × item cross features towers mein nahi aa sakte; final order ranker deta hai.
:::

::: card
@q In-batch negatives kya hain aur logQ correction kyun chahiye?
@a Batch ke B pairs mein har user ke liye baaki B−1 users ke positive items negatives: muft, kyunki vectors already bane hain. Par woh popularity ke hisaab se aate hain, toh popular items ko model baar-baar "galat" sunta hai aur unhe zarurat se zyada neeche karta hai. logQ: training logit = u·v − ln(p_j), p_j = item ki sampling probability (streaming se estimate). Demo mein recall@10 0.699 se 0.852. Serving pe raw dot product.
:::

::: card
@q Sampled softmax kya hai?
@a Two-tower ko "next item kaunsa" ki softmax classification ki tarah train karte hain, par denominator mein crore items mehenge hain. Sampled softmax denominator mein sirf positive + kuch sampled negatives leta hai (in-batch ya kisi distribution se), aur sampling ka bias correction (logQ) karta hai. YouTube DNN (RecSys 2016) candidate model isi se train hua tha.
:::

::: card
@q Pointwise, pairwise aur listwise ranking losses mein farak?
@a Pointwise har item akele (log loss: P(click)), pairwise do items ka order (BPR, RankNet: −ln σ(s_i − s_j)), listwise poori list (softmax cross-entropy, LambdaMART jo nDCG pe asar se gradients weight karta hai). Pairwise/listwise shift-invariant hain: sab scores +3 karo toh loss same, isliye unke scores calibrated probability nahi. Ads ya multi-task sum ke liye pointwise ya alag calibration.
:::

::: card
@q Ranker ke features kis tarah ke hote hain, aur cross features kyun important hain?
@a User features (affinities, activity), item features (category, price, CTR, age), context (time, surface, position), aur user × item cross features: is user ne is brand se pehle kya kiya, price vs user ka band, two-tower score, recent items se similarity. Cross features hi ranker ko candidate model se behtar banate hain, kyunki two-tower unhe dekh nahi sakta. Categorical features embedding tables se.
:::

::: card
@q Recommender ka offline evaluation protocol kya hona chahiye?
@a Time-based split ya leave-last-out (random split future leak karta hai), train mein dekhe items ranking se hatao, jahan ho sake full catalog pe rank (sampled negatives wale metrics order palat sakte hain), recall@k candidates ke liye aur nDCG@k ranker ke liye, saath mein coverage aur diversity. Logged labels purane model ke exposure se biased hain, isliye offline sirf gate, decision A/B.
:::

::: card
@q Interleaving kya hai?
@a Do rankers A aur B ki lists ko ek list mein mila ke (Team-Draft: bari-bari items chunna) ek hi user ko dikhao, aur har click us ranker ko credit karo jiska item tha. Same user dono ko compare karta hai, toh variance bahut kam: Chapelle et al. (TOIS 2012) mein click metrics wale A/B se order of magnitude kam queries mein faisla. Rankers shortlist karne ke liye; business metric phir A/B se.
:::

::: card
@q Cold start ko ML side se kaise handle karoge?
@a Naya item: content features (title, category, image embeddings) item tower mein, taaki vector pehle din se bane; plus explore slots jo thode impressions guarantee karein, propensity log ke saath. Naya user: context (city, device, install source), onboarding picks, segment popularity, aur session hi history: 2–3 clicks ke baad user tower personalise karta hai. Dono ke liye alag metrics track karo.
:::

::: card
@q Position bias kya hai aur kaise correct karte ho?
@a Upar ke slots zyada clicks paate hain kyunki log unhe dekhte hain: P(click) = P(dekha | slot) × P(click | dekha). Naive CTR pe train hua model apna purana order seekh leta hai. Fix: chhote traffic pe order randomise karke har slot ki examination probability naapo, phir logged clicks ko 1 / examination se weight (IPW); ya position ko training feature banao aur serving pe sabke liye position 1 set karo.
:::

::: card
@q Recommender mein feedback loop kya hai aur kaise todoge?
@a Model jo dikhata hai wahi clicks paata hai, wahi training data banta hai, aur model aur confident hota hai: popular aur popular, long tail aur naye items kabhi data nahi kamaate (filter bubble). Todne ke liye: logQ aur position-bias correction, re-ranking mein diversity, aur exploration (kuch slots ya chhota traffic random/bandit pe, propensity ke saath logged), aur coverage/long-tail share guardrail.
:::

::: card
@q Recommendations ke liye sabse pehle kaunsa baseline banaoge, aur kyun?
@a Popularity (last 7 din, city ya category ke hisaab se). Real data power-law hai, toh ye surprisingly strong hai (demo mein random se kaafi upar), cold start aur fallback mein kaam aata hai, aur har complex model ko isse haraana padega; nahi haraaya toh bug hai. Uski kamzori: koi personalisation nahi aur popularity ka feedback loop.
:::

::: quiz
@q Ek implicit-feedback dataset (sirf clicks) pe kisi ne MF ko MSE se train kiya, label 1 sirf observed clicks pe, koi negative nahi. Sabse likely nateeja?
@options
- Model achhe calibrated click probabilities dega
- Model training mein diverge karega aur NaN dega
- Model negatives khud infer kar lega kyunki khaali cells ka gradient zero hai
- Model lagbhag har (user, item) ko 1 ke paas score karne lagega, kyunki "har cheez 1" se loss minimum hai
@answer 4
@explain Training data mein koi 0 nahi, toh loss ka sabse aasaan minimum har dot product ko 1 banana hai; demo mein kabhi-na-click-hue items ka average score 0.584 se 0.892 tak chadha. Khaali cells loss mein hain hi nahi, toh model ko "na" ka koi signal nahi milta. Fix: sampled negatives + BPR/softmax, ya weighted ALS.
:::

::: quiz
@q Item-item CF mein do items ki adjusted cosine similarity 1.00 aayi, aur sirf ek user ne dono rate kiye hain. Sahi reaction?
@options
- Similarity ko shrink karo (n / (n + λ)) ya minimum co-raters lagao, kyunki ek user ke saath cosine ±1 (ya 0) hi hota hai
- Ye sabse bharosemand neighbour hai, top pe rakho
- Mean-centering hata do, tab similarity sahi aayegi
- Item ko catalog se hata do
@answer 1
@explain Ek co-rater ke saath dono "vectors" ek-ek number ke hain, aur unka cosine ±1 (ya 0, agar ek centred rating 0 ho) hi ho sakta hai: koi information nahi. Shrinkage kam support wali similarities ko 0 ki taraf kheenchta hai (demo: 1.00 → 0.33). Mean-centering hataane se ye problem nahi jaati, aur item hataana zaroori nahi.
:::

::: quiz
@q MF training mein k = 10 latent factors aur regularization 0 pe train RMSE 0.014 aur test RMSE epochs ke saath badhta gaya. Sabse achha agla kadam?
@options
- Epochs aur badhao, test RMSE baad mein girega
- Learning rate 10x karo
- Regularization λ badhao aur/ya k kam karo, validation set pe tune karke
- Biases hata do
@answer 3
@explain Train RMSE lagbhag 0 aur test badhna = overfitting: parameters ratings yaad kar rahe hain. λ aur k capacity control karte hain; demo mein k = 10 reg 0.1 ne test 0.755 aur k = 2 ne 0.686 diya. Zyada epochs ya bada learning rate overfitting badhayega; biases hataana sabse sasta signal phenk dega.
:::

::: quiz
@q Two-tower model in-batch negatives se train hua, bina kisi correction ke. Popular items ke saath kya hota hai?
@options
- Kuch nahi, in-batch negatives uniform random hote hain
- Popular items negatives mein zyada baar aate hain, toh model unhe zarurat se zyada neeche karta hai
- Popular items hamesha top pe aate hain
- Popular items ke vectors zero ho jaate hain
@answer 2
@explain Batch ke items interactions ke hisaab se aate hain, toh popular item baar-baar "galat jawab" banta hai. Demo mein bina correction head items ko top-10 slots ka sirf 10.9% mila jabki woh 51.6% events the. logQ correction (u·v − ln p_j) training mein ye over-penalty hatata hai.
:::

::: quiz
@q logQ correction ke baare mein kaunsa statement sahi hai?
@options
- Ye serving pe har score se ln(p_j) ghatata hai
- Ye sirf rating prediction (RMSE) ke liye hai
- Ye popular items ko training data se hata deta hai
- Ye sirf training logits pe lagta hai (u·v − ln p_j); serving pe raw dot product use hota hai
@answer 4
@explain Correction sampling distribution ka bias training loss mein hatata hai, taaki seekhe hue vectors unbiased hon. Serving pe catalog se seedha top-k chahiye, sampling hai hi nahi, toh raw u·v. Popular items hataana data ka sabse bada hissa phenkna hoga.
:::

::: quiz
@q Ek ranker BPR (pairwise) loss se train hua. Saare scores mein +3 jod diya. Loss ka kya hoga?
@options
- Loss same rahega, kyunki pairwise loss sirf score differences dekhta hai
- Loss teen guna ho jaayega
- Loss zero ho jaayega
- Loss badhega kyunki scores probability se bahar chale gaye
@answer 1
@explain −ln σ(s_i − s_j) mein constant cancel ho jaata hai; demo mein pairwise 0.2128 aur listwise 0.9952 dono shift pe same rahe, pointwise badla. Isliye pairwise/listwise scores calibrated probabilities nahi hote; ads jaise use case mein pointwise ya alag calibration chahiye.
:::

::: quiz
@q Logged data mein item A (hamesha slot 1) ka CTR 9.9% aur item E (hamesha slot 5) ka 4% hai. Kaunsa conclusion sahi hai?
@options
- A, E se behtar hai, CTR ka farak 2x se zyada hai
- E behtar hai kyunki neeche wale items zyada valuable hote hain
- Kuch nahi keh sakte jab tak position ka asar alag na karein: randomised traffic se examination curve naap ke IPW se correct karo
- Dono same hain
@answer 3
@explain Naive CTR = P(dekha | slot) × P(click | dekha). Slot 5 ko sirf ~20% log dekhte hain. Demo mein E ki asli attractiveness 0.20 aur A ki 0.10 thi, par naive CTR ne ulta dikhaya; IPW ne sahi order (C, E, B, A, D) recover kiya.
:::

::: quiz
@q Candidate generation stage ko kis metric se evaluate karna sabse sahi hai?
@options
- Precision@10
- RMSE
- Log loss
- Recall@k (k ~ 500–1000), source-wise bhi: sahi item candidates mein aaya ya nahi
@answer 4
@explain Candidate stage ka kaam sahi item ko chhote set mein laana hai; order ranker deta hai. Isliye recall@large k, aur har source ka alag recall taaki bekaar source pakda jaaye. Precision@10, RMSE aur log loss ranker ya rating model ke metrics hain.
:::

::: quiz
@q Recommender ke offline eval ke liye kaunsa setup sabse sahi hai?
@options
- Saare interactions ka random 80/20 split, aur 100 random negatives ke against hit rate
- Time-based split (ya leave-last-out), train mein dekhe items hata ke full ranking, aur offline result ko sirf gate maan ke A/B se faisla
- Training data pe hi nDCG, kyunki test data kam hai
- Sirf RMSE, kyunki woh standard hai
@answer 2
@explain Random split future leak karta hai, sampled-negative metrics full ranking se alag order de sakte hain, aur training data pe eval overfitting chhupata hai. Logged labels purane model ke exposure se biased hain, isliye offline metric gate hai aur decision online A/B ([ml-07](#/topic/ml-07)).
:::

::: quiz
@q Kal list hua ek product, jiske koi interactions nahi hain. Kaunsa approach use pehle din recommend kar sakta hai?
@options
- Pure ID-based matrix factorization
- Item-item CF on co-ratings
- Two-tower jiska item tower content features (title, category, image embedding) bhi leta hai, plus explore slots
- Popularity ranking last 7 din ki
@answer 3
@explain ID-based MF aur item-item CF dono interactions pe tike hain jo naye item ke paas nahi; 7-din popularity mein bhi woh neeche hoga. Content features se item tower vector turant banata hai, ANN use candidate bana deta hai, aur explore slots use pehle impressions dilate hain.
:::
