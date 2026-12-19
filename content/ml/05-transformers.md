# Transformers in depth

[aie-01](#/topic/aie-01) ne engineer ka mental model diya tha: tokens, next-token prediction, attention ka intuition (`q · k / sqrt(d)`, causal mask, softmax, values ka weighted mix), decoder-only stack ka ek diagram, aur KV cache ka memory hisaab. Woh API use karne ke liye kaafi hai. Par "AI/ML Engineer" screen ya ML breadth round mein sawaal ek level neeche jaate hain: "attention ka forward pass whiteboard pe likho", "`sqrt(d_k)` se divide kyun karte hain, na karein toh kya toot-ta hai?", "multi-head kyun, ek bada head kyun nahi?", "RoPE relative position kaise deta hai?", "pre-LN aur post-LN mein kya farak hai?", "8B model ke parameters kahan baithe hain?", "attention O(n²) hai, toh 1M context kaise chalta hai?". Ye chapter wahi maths hai, har formula pehle chhote numbers pe, phir general form mein.

Is chapter mein: shapes aur notation, scaled dot-product attention haath ke numbers pe, `sqrt(d_k)` ka asli reason (softmax saturation ka demo), causal mask (leak ka demo aur KV cache se rishta), multi-head attention (interview-style Java implementation), position ki information (sinusoidal, learned, **RoPE** ka rotation demo), transformer block (FFN aur SwiGLU, residual stream, LayerNorm vs RMSNorm, pre-LN vs post-LN), encoder-only vs decoder-only vs encoder-decoder, training objective (cross-entropy, teacher forcing, perplexity), ek **tiny decoder ka poora forward pass** hand-set weights ke saath, parameter counting (`12 × L × d²` aur asli 8B model kahan alag hai), attention ka O(n²) cost aur uske fixes (MQA/GQA, FlashAttention ka online softmax, sliding window), aur mixture of experts. Gradient descent, backprop aur normalisation ki basics [ml-04](#/topic/ml-04) mein hain; embeddings [aie-04](#/topic/aie-04) mein; fine-tuning aur LoRA [aie-22](#/topic/aie-22) mein; serving (batching, quantization, speculative decoding) [aie-23](#/topic/aie-23) mein; GPU aur FLOP estimation [gsd-02](#/topic/gsd-02) mein. Saare `java run` programs plain JDK pe chalte hain: koi library nahi, randomness sirf fixed seed se.

## Pehle shapes: notation jo poore chapter mein chalegi

Transformer ki 80% confusion shapes ki hoti hai. Ek baar ye table yaad ho gayi toh har formula bas matrix multiplication hai.

| Symbol | Matlab | Chhota example | 8B-class model (illustrative) |
|---|---|---|---|
| `n` | sequence mein tokens (context length) | 4 | 8,192 |
| `d` (d_model) | har token ke vector ki width, "residual stream" ki width | 4 | 4,096 |
| `h` | attention heads | 2 | 32 |
| `d_k` | ek head ki width, `d / h` | 2 | 128 |
| `d_ff` | FFN ki hidden width | 8 | 14,336 |
| `V` | vocabulary size | 6 | ~128K |
| `L` | layers (blocks) | 1 | 32 |

Data ka safar ek line mein: token ids (`n`) → embedding lookup → `X` (`n × d`) → `L` blocks, har block `n × d` lekar `n × d` deta hai → final norm → output head (`d × V`) → logits (`n × V`) → har position pe softmax. Training mein saari `n` positions ke logits use hote hain; generation mein sirf last position ka.

Matrix notation: `X` ki har **row ek token** hai. `X Wq` ka matlab har token ke vector ko same matrix se multiply karna, ek saath. Isi wajah se transformer GPU pe itna achha chalta hai: sab kuch bade matrix multiplications hain.

## Scaled dot-product attention, asli numbers ke saath

### Formula

Ek head ke liye, poori sequence ek saath:

```text
Q = X Wq          (n x d_k)    every token's query
K = X Wk          (n x d_k)    every token's key
V = X Wv          (n x d_v)    every token's value

S = Q K^T / sqrt(d_k) + M      (n x n)  score of token i looking at token j; M = causal mask (0 or -inf)
A = softmax(S), row by row     (n x n)  every row sums to 1
output = A V                   (n x d_v)
```

`Attention(Q, K, V) = softmax(Q K^T / sqrt(d_k) + M) V`. Bas itna. aie-01 mein ye ek token ke liye loop tha; yahan poori matrix hai, kyunki training aur prefill mein saari positions ek saath compute hoti hain.

### Chaar tokens, haath se check karne layak

`d_model = 4`, `d_k = d_v = 2`. Embeddings aur teeno projection matrices haath se rakhe hain taaki har number check ho sake. Program har intermediate matrix print karta hai.

```java run
import java.util.*;

public class Main {
    static double[][] matmul(double[][] a, double[][] b) {
        double[][] c = new double[a.length][b[0].length];
        for (int i = 0; i < a.length; i++)
            for (int j = 0; j < b[0].length; j++)
                for (int t = 0; t < b.length; t++) c[i][j] += a[i][t] * b[t][j];
        return c;
    }

    static double[][] transpose(double[][] a) {
        double[][] t = new double[a[0].length][a.length];
        for (int i = 0; i < a.length; i++) for (int j = 0; j < a[0].length; j++) t[j][i] = a[i][j];
        return t;
    }

    static void print(String name, double[][] m, String[] rows) {
        System.out.println(name);
        for (int i = 0; i < m.length; i++) {
            StringBuilder sb = new StringBuilder(String.format("  %-6s", rows[i]));
            for (double x : m[i]) {
                if (x == Double.NEGATIVE_INFINITY) sb.append(String.format("%8s", "-inf"));
                else sb.append(String.format(Locale.ROOT, "%8.4f", x));
            }
            System.out.println(sb);
        }
    }

    public static void main(String[] args) {
        String[] tokens = {"the", "cache", "was", "cold"};
        // X: one row per token, d_model = 4 (hand-set "embeddings").
        double[][] x = {
            {1, 0, 0, 0},   // the
            {0, 1, 0, 1},   // cache
            {0, 0, 1, 0},   // was
            {0, 1, 1, 0},   // cold
        };
        // Learned projections in a real model; hand-set here. d_k = d_v = 2.
        double[][] wq = {{0, 0}, {1, 0}, {0, 1}, {0, 0}};
        double[][] wk = {{0, 0}, {0, 1}, {0, 0}, {1, 1}};
        double[][] wv = {{1, 0}, {0, 1}, {1, 1}, {0, 2}};
        double[][] q = matmul(x, wq), k = matmul(x, wk), v = matmul(x, wv);
        print("Q = X Wq", q, tokens);
        print("K = X Wk", k, tokens);
        print("V = X Wv", v, tokens);

        int n = tokens.length, dk = wq[0].length;
        double[][] scores = matmul(q, transpose(k));
        for (double[] row : scores) for (int j = 0; j < n; j++) row[j] /= Math.sqrt(dk);
        for (int i = 0; i < n; i++) for (int j = i + 1; j < n; j++) scores[i][j] = Double.NEGATIVE_INFINITY; // causal mask
        print("S = Q K^T / sqrt(d_k), future masked", scores, tokens);

        double[][] w = new double[n][n];
        for (int i = 0; i < n; i++) {
            double max = Double.NEGATIVE_INFINITY, sum = 0;
            for (double s : scores[i]) max = Math.max(max, s);
            for (int j = 0; j < n; j++) { w[i][j] = StrictMath.exp(scores[i][j] - max); sum += w[i][j]; } // exp(-inf) = 0
            for (int j = 0; j < n; j++) w[i][j] /= sum;
        }
        print("A = softmax(S), row by row", w, tokens);
        print("output = A V", matmul(w, v), tokens);
    }
}
```

```output
Q = X Wq
  the     0.0000  0.0000
  cache   1.0000  0.0000
  was     0.0000  1.0000
  cold    1.0000  1.0000
K = X Wk
  the     0.0000  0.0000
  cache   1.0000  2.0000
  was     0.0000  0.0000
  cold    0.0000  1.0000
V = X Wv
  the     1.0000  0.0000
  cache   0.0000  3.0000
  was     1.0000  1.0000
  cold    1.0000  2.0000
S = Q K^T / sqrt(d_k), future masked
  the     0.0000    -inf    -inf    -inf
  cache   0.0000  0.7071    -inf    -inf
  was     0.0000  1.4142  0.0000    -inf
  cold    0.0000  2.1213  0.0000  0.7071
A = softmax(S), row by row
  the     1.0000  0.0000  0.0000  0.0000
  cache   0.3302  0.6698  0.0000  0.0000
  was     0.1636  0.6728  0.1636  0.0000
  cold    0.0808  0.6744  0.0808  0.1640
output = A V
  the     1.0000  0.0000
  cache   0.3302  2.0093
  was     0.3272  2.1821
  cold    0.3256  2.4319
```

Ek row haath se check karo, `was` (position 2):

1. Query `q_was = [0, 1]`. Keys: `the [0, 0]`, `cache [1, 2]`, `was [0, 0]`. Dot products: 0, 2, 0. `sqrt(2) = 1.4142` se divide: **0, 1.4142, 0**. `cold` future mein hai, toh `-inf`.
2. Softmax: `exp(0) = 1`, `exp(1.4142) = 4.1133`, `exp(0) = 1`. Sum 6.1133. Weights **0.1636, 0.6728, 0.1636** (sum 1).
3. Output = `0.1636 × [1, 0] + 0.6728 × [0, 3] + 0.1636 × [1, 1] = [0.3272, 2.1820]`. Print hua `2.1821` (rounding). Match.

Do baatein notice karo. Pehli, `-inf` mask softmax ke baad exact 0 ban jaata hai (`exp(-inf) = 0`), isliye masked tokens ka value output mein zero contribute karta hai. Doosri, `the` ki query `[0, 0]` hai, toh uske saare scores 0 hote (agar future dikhta): zero query = uniform attention. Attention "kuch nahi dhoondhna" ko "sab pe barabar dhyaan" mein badalta hai, "kisi pe nahi" mein nahi. Softmax ke paas "nobody" ka option nahi hota.

::: tip
Interview mein "attention implement karo" aaye toh pehle shapes bolo: "Q, K `n × d_k`, scores `n × n`, mask add, row-wise softmax with max subtraction, phir `A V` se `n × d_v`." Max subtraction (`exp(s - max)`) numerically safe softmax ke liye hai: bina uske bade scores pe `exp` overflow karta hai. Result same rehta hai kyunki numerator aur denominator dono `exp(-max)` se scale hote hain.
:::

## `sqrt(d_k)` se divide kyun: softmax saturation

### Variance ka seedha argument

Maan lo `q` aur `k` ke har component independent hain, mean 0, variance 1 (training ki shuruaat mein, initialisation ke baad, roughly aisa hi hota hai). `q · k = q_1 k_1 + ... + q_dk k_dk`. Har term ka mean 0 aur variance 1 hai, aur independent terms ke variance jud jaate hain. Toh:

```text
Var(q . k) = d_k        std(q . k) = sqrt(d_k)
Var(q . k / sqrt(d_k)) = 1
```

Matlab `d_k = 128` pe raw scores typically ±11 ke range mein hote, aur `d_k = 512` pe ±23. Softmax exponentials leta hai, toh 23 vs 0 ka farak `exp(23) ≈ 10^10` guna ban jaata hai: ek token ko lagbhag poora weight, baaki ko zero.

### Saturation kyun bura hai: gradient

Softmax ka gradient `∂p_i / ∂z_j = p_i (δ_ij − p_j)`. Agar distribution lagbhag one-hot hai (ek `p ≈ 1`, baaki `≈ 0`), toh har term `≈ 0`: `1 × (1 − 1) = 0` aur `0 × (...) = 0`. Scores ko thoda badalne se weights hilte hi nahi, toh `Wq` aur `Wk` ko seekhne ka signal nahi milta. Isliye ye sirf "numbers bade ho gaye" ki problem nahi, **training ki problem** hai: attention shuruaat mein hi kuch random tokens pe lock ho jaata hai aur gradient ke through wahan se nikal nahi paata. (Gradients ka chain rule [ml-04](#/topic/ml-04) mein hai.)

Demo: random Gaussian vectors (seed fixed), pehle spread naapo, phir 1,000 queries pe softmax kitna peaked hai, scaled vs unscaled. `sum p(1−p)` softmax Jacobian ke diagonal ka sum hai: gradient kitna "zinda" hai uska ek rough meter.

```java run
import java.util.*;

public class Main {
    static double[] gaussianVector(Random rnd, int d) {
        double[] v = new double[d];
        for (int i = 0; i < d; i++) v[i] = rnd.nextGaussian();   // mean 0, variance 1 per component
        return v;
    }

    static double dot(double[] a, double[] b) {
        double s = 0;
        for (int i = 0; i < a.length; i++) s += a[i] * b[i];
        return s;
    }

    static double[] softmax(double[] z) {
        double max = Double.NEGATIVE_INFINITY, sum = 0;
        for (double x : z) max = Math.max(max, x);
        double[] p = new double[z.length];
        for (int i = 0; i < z.length; i++) { p[i] = StrictMath.exp(z[i] - max); sum += p[i]; }
        for (int i = 0; i < z.length; i++) p[i] /= sum;
        return p;
    }

    public static void main(String[] args) {
        Random rnd = new Random(42);
        System.out.println("spread of q.k for random q, k (2,000 pairs each)");
        System.out.println("   d_k   std(q.k)   sqrt(d_k)   std(q.k / sqrt(d_k))");
        for (int d : new int[] {4, 64, 512}) {
            double sum = 0, sumSq = 0;
            int pairs = 2_000;
            for (int t = 0; t < pairs; t++) {
                double s = dot(gaussianVector(rnd, d), gaussianVector(rnd, d));
                sum += s;
                sumSq += s * s;
            }
            double mean = sum / pairs, std = Math.sqrt(sumSq / pairs - mean * mean);
            System.out.printf(Locale.ROOT, "  %4d   %8.2f   %9.2f   %20.2f%n", d, std, Math.sqrt(d), std / Math.sqrt(d));
        }

        int n = 8, rows = 1_000;
        System.out.println();
        System.out.println("1,000 queries, 8 keys each: how peaked is softmax?");
        System.out.println("   d_k   mode       avg max weight   rows with max > 0.99   avg sum p(1-p)");
        for (int d : new int[] {64, 512}) {
            for (String mode : new String[] {"unscaled", "scaled"}) {
                Random r = new Random(7);                      // same vectors for both modes
                double sumMax = 0, sumGrad = 0;
                int nearOneHot = 0;
                for (int t = 0; t < rows; t++) {
                    double[] q = gaussianVector(r, d);
                    double[] z = new double[n];
                    for (int j = 0; j < n; j++) {
                        z[j] = dot(q, gaussianVector(r, d));
                        if (mode.equals("scaled")) z[j] /= Math.sqrt(d);
                    }
                    double[] p = softmax(z);
                    double max = 0, grad = 0;
                    for (double x : p) { max = Math.max(max, x); grad += x * (1 - x); }   // p_i (1 - p_i) = d p_i / d z_i
                    sumMax += max;
                    sumGrad += grad;
                    if (max > 0.99) nearOneHot++;
                }
                System.out.printf(Locale.ROOT, "  %4d   %-8s   %14.3f   %20d   %14.3f%n", d, mode, sumMax / rows, nearOneHot, sumGrad / rows);
            }
        }
    }
}
```

```output
spread of q.k for random q, k (2,000 pairs each)
   d_k   std(q.k)   sqrt(d_k)   std(q.k / sqrt(d_k))
     4       2.01        2.00                   1.00
    64       7.98        8.00                   1.00
   512      22.91       22.63                   1.01

1,000 queries, 8 keys each: how peaked is softmax?
   d_k   mode       avg max weight   rows with max > 0.99   avg sum p(1-p)
    64   unscaled            0.880                    384            0.173
    64   scaled              0.361                      0            0.768
   512   unscaled            0.957                    730            0.062
   512   scaled              0.363                      0            0.766
```

Output padho:

- Pehla table variance argument confirm karta hai: `std(q · k)` lagbhag `sqrt(d_k)` (2.01 vs 2.00, 7.98 vs 8.00, 22.91 vs 22.63), aur scale karne ke baad har `d_k` pe ~1.
- `d_k = 512` unscaled pe 1,000 mein se **730 rows mein ek hi token ko 99% se zyada weight** mila, aur gradient meter 0.062. Scaled pe koi row saturated nahi, meter 0.766: lagbhag 12 guna zyada gradient signal.
- Scale karne se problem `d_k` se independent ho gayi: 64 aur 512 dono pe scaled numbers lagbhag same (0.361 / 0.363). Yahi point hai: head ki width badhao, softmax ka "temperature" same rahe.

::: interview
"Attention mein `sqrt(d_k)` se divide kyun karte hain?" Strong jawab: "Agar q aur k ke components roughly unit variance ke hain toh `q · k` ka variance `d_k` hota hai, std `sqrt(d_k)`. Bade `d_k` pe scores bade hote hain, softmax saturate hokar lagbhag one-hot ho jaata hai, aur softmax ka gradient `p_i(δ_ij − p_j)` one-hot pe lagbhag zero hai, toh Wq/Wk seekhte hi nahi. `sqrt(d_k)` se divide karke scores ka variance 1 pe aa jaata hai, head width se independent. Ye ek fixed temperature hai; model chahe toh training se q, k ko bada karke sharp attention seekh sakta hai, par shuruaat soft se hoti hai. `d_k` se divide kyun nahi? Kyunki variance `d_k` hai, standard deviation `sqrt(d_k)`; `d_k` se divide karte toh scores bahut chhote, attention zaroorat se zyada uniform."
:::

## Causal mask: future ko chhupana, aur KV cache ka rishta

### Training mein cheating rokna

Decoder ko "agla token" predict karna seekhna hai. Training mein hum poori sentence ek saath daalte hain aur **har position pe** agle token ka loss lete hain (teacher forcing, neeche training section mein). Position `i` ka label token `i + 1` hai. Agar position `i` attention se token `i + 1` dekh sake, toh model bas use copy karna seekh lega: training loss shandaar, generation bekaar (generation ke time token `i + 1` exist hi nahi karta).

Isliye score matrix ke upper triangle (`j > i`) mein `-inf` daalte hain. Ek forward pass mein `n` training examples mil jaate hain ("pehle 1 token se agla", "pehle 2 se agla", ...), aur koi bhi apna jawab nahi dekh sakta.

### Demo: mask ke bina pichhle tokens badal jaate hain

Upar wala hi setup. Last token `cold` ki jagah `warm` daala. Agar pichhli positions ke outputs badle, toh unhe future dikh raha tha.

```java run
import java.util.*;

public class Main {
    static double[][] matmul(double[][] a, double[][] b) {
        double[][] c = new double[a.length][b[0].length];
        for (int i = 0; i < a.length; i++)
            for (int j = 0; j < b[0].length; j++)
                for (int t = 0; t < b.length; t++) c[i][j] += a[i][t] * b[t][j];
        return c;
    }

    // Single-head attention over the rows of x; causal = true hides every j > i.
    static double[][] attention(double[][] x, double[][] wq, double[][] wk, double[][] wv, boolean causal) {
        double[][] q = matmul(x, wq), k = matmul(x, wk), v = matmul(x, wv);
        int n = x.length, dk = wq[0].length;
        double[][] out = new double[n][v[0].length];
        for (int i = 0; i < n; i++) {
            int last = causal ? i : n - 1;
            double[] w = new double[last + 1];
            double max = Double.NEGATIVE_INFINITY, sum = 0;
            for (int j = 0; j <= last; j++) {
                double s = 0;
                for (int c = 0; c < dk; c++) s += q[i][c] * k[j][c];
                w[j] = s / Math.sqrt(dk);
                max = Math.max(max, w[j]);
            }
            for (int j = 0; j <= last; j++) { w[j] = StrictMath.exp(w[j] - max); sum += w[j]; }
            for (int j = 0; j <= last; j++)
                for (int c = 0; c < v[0].length; c++) out[i][c] += w[j] / sum * v[j][c];
        }
        return out;
    }

    static String row(double[] r) {
        StringJoiner j = new StringJoiner(", ", "[", "]");
        for (double x : r) j.add(String.format(Locale.ROOT, "%.4f", x));
        return j.toString();
    }

    public static void main(String[] args) {
        double[][] wq = {{0, 0}, {1, 0}, {0, 1}, {0, 0}};
        double[][] wk = {{0, 0}, {0, 1}, {0, 0}, {1, 1}};
        double[][] wv = {{1, 0}, {0, 1}, {1, 1}, {0, 2}};
        double[] the = {1, 0, 0, 0}, cache = {0, 1, 0, 1}, was = {0, 0, 1, 0};
        double[] cold = {0, 1, 1, 0}, warm = {0, 0, 0, 3};   // two different last tokens

        String[] names = {"the", "cache", "was"};
        for (boolean causal : new boolean[] {false, true}) {
            double[][] a = attention(new double[][] {the, cache, was, cold}, wq, wk, wv, causal);
            double[][] b = attention(new double[][] {the, cache, was, warm}, wq, wk, wv, causal);
            System.out.println(causal ? "WITH causal mask" : "WITHOUT mask");
            for (int i = 0; i < 3; i++) {
                System.out.printf("  %-6s ...cold: %s   ...warm: %s   %s%n", names[i], row(a[i]), row(b[i]),
                        Arrays.equals(a[i], b[i]) ? "same" : "CHANGED");
            }
        }

        // KV-cache view: with the mask, the outputs for a 3-token prefix are exactly rows 0..2 of the 4-token run.
        double[][] prefix = attention(new double[][] {the, cache, was}, wq, wk, wv, true);
        double[][] full = attention(new double[][] {the, cache, was, cold}, wq, wk, wv, true);
        boolean same = true;
        for (int i = 0; i < 3; i++) same &= Arrays.equals(prefix[i], full[i]);
        System.out.println();
        System.out.println("causal: 3-token run equals first 3 rows of the 4-token run? " + same);
    }
}
```

```output
WITHOUT mask
  the    ...cold: [0.7500, 1.5000]   ...warm: [0.5000, 2.5000]   CHANGED
  cache  ...cold: [0.5966, 1.8067]   ...warm: [0.1617, 4.6189]   CHANGED
  was    ...cold: [0.4948, 2.1367]   ...warm: [0.1384, 4.3854]   CHANGED
WITH causal mask
  the    ...cold: [1.0000, 0.0000]   ...warm: [1.0000, 0.0000]   same
  cache  ...cold: [0.3302, 2.0093]   ...warm: [0.3302, 2.0093]   same
  was    ...cold: [0.3272, 2.1821]   ...warm: [0.3272, 2.1821]   same

causal: 3-token run equals first 3 rows of the 4-token run? true
```

- **Bina mask** ke `the`, `cache`, `was` teeno ke outputs badal gaye jab sirf last token badla. Matlab position 0 ka representation (jisse token 1 predict hona hai) future se bana. Training mein yahi leak hai.
- **Mask ke saath** pehle teen rows bit-for-bit same. Aur last line: 3-token run ke outputs = 4-token run ki pehli 3 rows.

Ye last line hi **KV cache** ki neev hai ([aie-01](#/topic/aie-01)): causal model mein naya token aane se purane tokens ka kuch nahi badalta, har layer pe. Toh purane tokens ke K aur V ek baar compute karke rakh lo; naye token ke liye sirf uski query, key, value compute karo aur cache ke saath attention lagao. Bidirectional model (BERT jaisa) mein ye possible nahi: naya token purane sab tokens ke representations badal deta hai.

::: interview
"Causal mask kyun chahiye? Inference mein toh future tokens hote hi nahi." Strong jawab: "Mask training ke liye hai. Training mein poori sequence ek saath jaati hai aur har position pe agle token ka loss lagta hai, toh bina mask position i token i+1 dekh ke copy kar leta, loss jhootha kam hota. Mask ke saath ek forward pass mein n next-token examples parallel mein train hote hain bina leak ke. Doosra fayda: causal structure ki wajah se purane tokens ke representations naye token se nahi badalte, isliye inference mein unke K aur V cache kiye ja sakte hain. Training aur inference ka computation bhi consistent rehta hai: model wahi dekhta hai jo use generation mein dikhega."
:::

## Multi-head attention

### Ek head kyun kaafi nahi

Ek head ki har row ek **probability distribution** hai: token `i` ka output values ka ek weighted average. Agar `button` ko ek saath do cheezein chahiye, "ye kis noun ki baat hai" aur "kaunsa adjective mujhe describe karta hai", toh ek distribution dono pe weight baant dega aur dono signals average mein dhundhle ho jaayenge. Multi-head mein `h` alag heads, har ek ki apni `Wq`, `Wk`, `Wv` (chhoti, `d × d_k`), apna attention pattern. Phir sab heads ke outputs **concat** karke ek `Wo` (`d × d`) se mix karte hain.

```text
head_h = softmax(Q_h K_h^T / sqrt(d_k) + M) V_h        Q_h = X Wq[:, slice h], same for K and V
MHA(X) = concat(head_1, ..., head_h) Wo                 d_k = d / h
```

Implementation trick: `h` chhoti matmuls ki jagah ek badi `X Wq` (`d × d`) karo aur result ke columns ko `h` slices mein baanto. Neeche wahi hai, interview-style: ek `multiHeadAttention` method, causal, kisi library ke bina.

```java run
import java.util.*;

public class Main {
    static double[][] matmul(double[][] a, double[][] b) {
        double[][] c = new double[a.length][b[0].length];
        for (int i = 0; i < a.length; i++)
            for (int j = 0; j < b[0].length; j++)
                for (int t = 0; t < b.length; t++) c[i][j] += a[i][t] * b[t][j];
        return c;
    }

    /**
     * Causal multi-head self-attention, forward pass only.
     * x: n x dModel. wq, wk, wv, wo: dModel x dModel. Head h owns columns [h*dk, (h+1)*dk).
     * weightsOut[h] receives head h's attention matrix (for printing).
     */
    static double[][] multiHeadAttention(double[][] x, double[][] wq, double[][] wk, double[][] wv, double[][] wo,
                                         int heads, double[][][] weightsOut) {
        int n = x.length, dModel = x[0].length, dk = dModel / heads;
        double[][] q = matmul(x, wq), k = matmul(x, wk), v = matmul(x, wv);   // one big matmul each, then split
        double[][] concat = new double[n][dModel];
        for (int h = 0; h < heads; h++) {
            int off = h * dk;
            weightsOut[h] = new double[n][n];
            for (int i = 0; i < n; i++) {
                double[] s = new double[i + 1];
                double max = Double.NEGATIVE_INFINITY, sum = 0;
                for (int j = 0; j <= i; j++) {                                  // causal: j <= i only
                    for (int c = 0; c < dk; c++) s[j] += q[i][off + c] * k[j][off + c];
                    s[j] /= Math.sqrt(dk);
                    max = Math.max(max, s[j]);
                }
                for (int j = 0; j <= i; j++) { s[j] = StrictMath.exp(s[j] - max); sum += s[j]; }
                for (int j = 0; j <= i; j++) {
                    double w = s[j] / sum;
                    weightsOut[h][i][j] = w;
                    for (int c = 0; c < dk; c++) concat[i][off + c] += w * v[j][off + c];   // head h fills its slice
                }
            }
        }
        return matmul(concat, wo);                                              // mix the heads back together
    }

    public static void main(String[] args) {
        String[] tokens = {"user", "clicked", "red", "button"};
        // Features: 0 = is a noun, 1 = is a verb, 2 = is an adjective, 3 = is a UI thing.
        double[][] x = {
            {1, 0, 0, 0},
            {0, 1, 0, 0},
            {0, 0, 1, 0},
            {1, 0, 0, 1},
        };
        // Head 0 (columns 0-1): "who did it?"  verbs and nouns look for an earlier noun.
        // Head 1 (columns 2-3): "what describes me?"  UI things look for an adjective.
        double[][] wq = {{2, 0, 0, 0}, {2, 0, 0, 0}, {0, 0, 0, 0}, {0, 0, 3, 0}};
        double[][] wk = {{2, 0, 0, 0}, {0, 0, 0, 0}, {0, 0, 2, 0}, {0, 0, 0, 0}};
        double[][] wv = {{1, 0, 0, 0}, {0, 1, 0, 0}, {0, 0, 1, 0}, {0, 0, 0, 1}};
        double[][] wo = {{1, 0, 0, 0}, {0, 1, 0, 0}, {0, 0, 1, 0}, {0, 0, 0, 1}};
        int heads = 2;
        double[][][] w = new double[heads][][];
        double[][] out = multiHeadAttention(x, wq, wk, wv, wo, heads, w);

        for (int h = 0; h < heads; h++) {
            System.out.println("head " + h + " attention weights");
            for (int i = 0; i < tokens.length; i++) {
                StringBuilder sb = new StringBuilder(String.format("  %-8s", tokens[i]));
                for (int j = 0; j < tokens.length; j++)
                    sb.append(j > i ? String.format("%8s", "-") : String.format(Locale.ROOT, "%8.3f", w[h][i][j]));
                System.out.println(sb);
            }
        }
        System.out.println("output (concat of both heads, then W_O)");
        for (int i = 0; i < tokens.length; i++) {
            StringJoiner j = new StringJoiner(", ", "[", "]");
            for (double v : out[i]) j.add(String.format(Locale.ROOT, "%.3f", v));
            System.out.printf("  %-8s%s%n", tokens[i], j);
        }
        int d = x[0].length;
        System.out.println("parameters: 4 x d_model^2 = " + 4 * d * d + " for any number of heads");
    }
}
```

```output
head 0 attention weights
  user       1.000       -       -       -
  clicked    0.944   0.056       -       -
  red        0.333   0.333   0.333       -
  button     0.472   0.028   0.028   0.472
head 1 attention weights
  user       1.000       -       -       -
  clicked    0.500   0.500       -       -
  red        0.333   0.333   0.333       -
  button     0.014   0.014   0.959   0.014
output (concat of both heads, then W_O)
  user    [1.000, 0.000, 0.000, 0.000]
  clicked [0.944, 0.056, 0.000, 0.000]
  red     [0.333, 0.333, 0.333, 0.000]
  button  [0.944, 0.028, 0.959, 0.014]
parameters: 4 x d_model^2 = 64 for any number of heads
```

- **Head 0** ("kisne kiya?"): `clicked` ne 94% dhyaan `user` pe diya. `button` ne `user` aur khud (`button` bhi noun hai) pe 47%-47%.
- **Head 1** ("mujhe kya describe karta hai?"): `button` ne 96% dhyaan `red` pe diya. Baaki tokens ki query is head mein zero thi, toh unka pattern uniform (koi kaam nahi).
- `button` ka final output `[0.944, 0.028, 0.959, 0.014]`: pehle do numbers head 0 se ("noun context"), aakhri do head 1 se ("red"). Ek hi head mein ek distribution dono kaam nahi kar paata.
- **Parameters**: `Wq, Wk, Wv, Wo` chaaron `d × d`, toh `4 d²`, heads kitne bhi hon. Heads badhane se parameters nahi badhte; har head patla (`d_k = d / h`) ho jaata hai. Compute bhi lagbhag same rehta hai.

Real models mein heads haath se design nahi hote; training se patterns ubharte hain (kuch heads pichhle token pe, kuch syntax pe, kuch "copy" jaise patterns pe). Par mechanism yahi hai: **alag subspaces, alag attention patterns, phir mix**.

::: note
**Current as of Dec 2026** (docs/ai-facts.md W16, W43): library mein ye ek call hai, e.g. PyTorch (`torch` 2.16.0 latest on PyPI) mein `torch.nn.functional.scaled_dot_product_attention(q, k, v, is_causal=True)`, jo backend pe FlashAttention jaise fused kernels chun leta hai. Prep sites ke hisaab se ML coding rounds mein "multi-head attention ka forward pass from scratch" commonly reported sawaal hai (aam taur pe Python/NumPy mein); upar ka Java version wahi logic hai.
:::

```python nocheck
import torch.nn.functional as F

# q, k, v: (batch, heads, n, d_k). One call: scale, causal mask, softmax, weighted sum.
out = F.scaled_dot_product_attention(q, k, v, is_causal=True)
```

::: interview
"Multi-head attention kyun? Kya ye zyada parameters ka khel hai?" Strong jawab: "Nahi, MHA ke parameters `4d²` hi hain chahe heads 1 ho ya 32; har head `d/h` width ka hota hai. Fayda representational hai: ek head ki har row ek softmax distribution hai, toh ek token ek hi pattern se values ka average leta hai. h heads alag-alag projected subspaces mein alag patterns pakad sakte hain, jaise ek head coreference, ek nearby tokens, ek syntax, aur concat + Wo unhe jodta hai. Trade-off: har head ki width kam, toh bahut zyada heads pe har head ka q·k kam expressive. Inference mein heads ka asli kharcha KV cache hai, isliye MQA/GQA K/V heads kam karte hain, query heads nahi."
:::

## Position ki information

### Attention ko order nahi dikhta

Attention ek weighted **sum** hai, aur sum ko order se fark nahi padta. Agar tokens ki koi position information na ho, toh "dog bites man" aur "man bites dog" ke liye last token ka output exactly same hoga: usne ek set dekha, sequence nahi. Isliye position kahin na kahin daalni padti hai. Teen bade tareeke:

| Tareeka | Kaise | Kahan dekha |
|---|---|---|
| **Sinusoidal (fixed)** | `PE(pos, 2i) = sin(pos / 10000^(2i/d))`, `PE(pos, 2i+1) = cos(...)`; input embedding mein **add** | Original Transformer (Vaswani et al., 2017) |
| **Learned absolute** | Har position ka ek learned vector (`max_len × d` table), embedding mein add | Purane BERT/GPT-style models; training ki max length se aage kaam nahi karta |
| **RoPE (rotary)** | Har layer mein **q aur k ko rotate** karo, angle position ke proportional; kuch add nahi hota | Aaj ke zyadatar open decoder LLMs |

Sinusoidal mein har dimension pair ek alag frequency ka "ghadi ka kaanta" hai: pehla pair har position pe 1 radian ghoomta hai, aakhri pair bahut dheere. Tez ghoomne wale (high-frequency) pairs paas-paas ki positions ka farak pakadte hain, dheere wale (low-frequency) pairs door ki positions ka (unka angle bahut lambi doori ke baad hi ek chakkar poora karta hai).

### RoPE: rotation se relative position

**RoPE** (Su et al., 2021, "RoFormer"; Neurocomputing 2024) ka idea: q aur k ke components ko jodiyon mein lo, `(x_0, x_1), (x_2, x_3), ...`, aur pair `i` ko angle `pos × θ_i` se rotate karo, `θ_i = 10000^(−2i/d)`:

```text
[x'_2i  ]   [cos(pos θ_i)  -sin(pos θ_i)] [x_2i  ]
[x'_2i+1] = [sin(pos θ_i)   cos(pos θ_i)] [x_2i+1]
```

Jaadu dot product mein hai. Rotation `R_m` (position `m`) aur `R_n` ke liye: `(R_m q) · (R_n k) = q · (R_(n−m) k)`. Do vectors ko alag angles se ghumao, toh unke beech ka angle sirf **angles ke farak** pe depend karta hai. Matlab attention score sirf `q`, `k` aur **gap `m − n`** pe depend karta hai, absolute position pe nahi. Aur rotation vector ki length nahi badalta, toh scores ka scale bhi same rehta hai.

Demo mein teeno cheezein: bina position ke order gayab, sinusoidal add karne se order wapas, aur RoPE ka relative-position property.

```java run
import java.util.*;

public class Main {
    static String fmt(double[] v) {
        StringJoiner j = new StringJoiner(", ", "[", "]");
        for (double x : v) j.add(String.format(Locale.ROOT, "%.4f", x));
        return j.toString();
    }

    static double dot(double[] a, double[] b) {
        double s = 0;
        for (int i = 0; i < a.length; i++) s += a[i] * b[i];
        return s;
    }

    // Causal self-attention output of the LAST position only, with q = k = v = x (no projections, to keep it short).
    static double[] lastOutput(double[][] x) {
        int n = x.length, last = n - 1;
        double[] w = new double[n];
        double max = Double.NEGATIVE_INFINITY, sum = 0;
        for (int j = 0; j < n; j++) { w[j] = dot(x[last], x[j]) / Math.sqrt(x[0].length); max = Math.max(max, w[j]); }
        for (int j = 0; j < n; j++) { w[j] = StrictMath.exp(w[j] - max); sum += w[j]; }
        double[] out = new double[x[0].length];
        for (int j = 0; j < n; j++) for (int c = 0; c < out.length; c++) out[c] += w[j] / sum * x[j][c];
        return out;
    }

    // Sinusoidal encoding: PE(pos, 2i) = sin(pos / 10000^(2i/d)), PE(pos, 2i+1) = cos(same angle).
    static double[] sinusoidal(int pos, int d) {
        double[] pe = new double[d];
        for (int i = 0; i < d / 2; i++) {
            double angle = pos / StrictMath.pow(10000, 2.0 * i / d);
            pe[2 * i] = StrictMath.sin(angle);
            pe[2 * i + 1] = StrictMath.cos(angle);
        }
        return pe;
    }

    static double[][] withPositions(double[][] x) {
        double[][] out = new double[x.length][];
        for (int p = 0; p < x.length; p++) {
            double[] pe = sinusoidal(p, x[p].length);
            out[p] = new double[x[p].length];
            for (int c = 0; c < pe.length; c++) out[p][c] = x[p][c] + pe[c];
        }
        return out;
    }

    // RoPE: rotate each pair (2i, 2i+1) of a query or key vector by angle pos * theta_i, theta_i = 10000^(-2i/d).
    static double[] rope(double[] v, int pos) {
        int d = v.length;
        double[] r = new double[d];
        for (int i = 0; i < d / 2; i++) {
            double a = pos * StrictMath.pow(10000, -2.0 * i / d);
            double c = StrictMath.cos(a), s = StrictMath.sin(a);
            r[2 * i] = v[2 * i] * c - v[2 * i + 1] * s;
            r[2 * i + 1] = v[2 * i] * s + v[2 * i + 1] * c;
        }
        return r;
    }

    public static void main(String[] args) {
        double[] dog = {1, 0, 0, 1}, bites = {0, 1, 0, 0}, man = {0, 0, 1, 1}, query = {1, 1, 1, 0};
        double[][] a = {dog, bites, man, query};   // "dog bites man ?"
        double[][] b = {man, bites, dog, query};   // "man bites dog ?"
        System.out.println("no position info:");
        System.out.println("  dog bites man ? -> " + fmt(lastOutput(a)));
        System.out.println("  man bites dog ? -> " + fmt(lastOutput(b)));
        System.out.println("sinusoidal positions added:");
        System.out.println("  dog bites man ? -> " + fmt(lastOutput(withPositions(a))));
        System.out.println("  man bites dog ? -> " + fmt(lastOutput(withPositions(b))));
        System.out.println("  PE(0) = " + fmt(sinusoidal(0, 4)) + ", PE(1) = " + fmt(sinusoidal(1, 4)));

        double[] q = {1.0, 0.5, -0.3, 0.8}, k = {0.6, -0.2, 0.9, 0.4};
        System.out.println();
        System.out.printf(Locale.ROOT, "RoPE: q.k without rotation = %.4f%n", dot(q, k));
        int[][] pairs = {{2, 0}, {5, 3}, {40, 38}, {7, 7}, {100, 100}, {6, 1}, {9, 4}};
        for (int[] p : pairs) {
            int m = p[0], n = p[1];
            double score = dot(rope(q, m), rope(k, n));
            System.out.printf(Locale.ROOT, "  query at %3d, key at %3d (gap %d): score %.4f%n", m, n, m - n, score);
        }
        System.out.printf(Locale.ROOT, "  |q| = %.4f, |rope(q, 40)| = %.4f%n", Math.sqrt(dot(q, q)), Math.sqrt(dot(rope(q, 40), rope(q, 40))));
    }
}
```

```output
no position info:
  dog bites man ? -> [0.6502, 0.6502, 0.6502, 0.3498]
  man bites dog ? -> [0.6502, 0.6502, 0.6502, 0.3498]
sinusoidal positions added:
  dog bites man ? -> [0.9821, 0.2833, 0.6511, 1.6081]
  man bites dog ? -> [1.1522, 0.2595, 0.4953, 1.6115]
  PE(0) = [0.0000, 1.0000, 0.0000, 1.0000], PE(1) = [0.8415, 0.5403, 0.0100, 1.0000]

RoPE: q.k without rotation = 0.5500
  query at   2, key at   0 (gap 2): score -0.6295
  query at   5, key at   3 (gap 2): score -0.6295
  query at  40, key at  38 (gap 2): score -0.6295
  query at   7, key at   7 (gap 0): score 0.5500
  query at 100, key at 100 (gap 0): score 0.5500
  query at   6, key at   1 (gap 5): score 0.6292
  query at   9, key at   4 (gap 5): score 0.6292
  |q| = 1.4071, |rope(q, 40)| = 1.4071
```

- **No position info**: dono sentences ke liye last token ka output bilkul same. Model ke liye "kaun kisko kaat raha hai" ka koi signal nahi.
- **Sinusoidal add karke**: outputs alag ho gaye. `PE(0) = [0, 1, 0, 1]` (sin 0, cos 0), `PE(1)` mein pehla pair 1 radian ghooma (`sin 1 = 0.8415`, `cos 1 = 0.5403`), doosra pair sirf 0.01 radian (`10000^(−2/4) = 0.01`).
- **RoPE**: query position 2 / key position 0, 5 / 3, aur 40 / 38: teeno ka gap 2, teeno ka score **−0.6295**. Gap 0 pe score original `q · k = 0.55` (same angle se ghoome, toh beech ka angle zero). Gap 5 pe alag score. Aur `|q|` rotation ke baad bhi 1.4071.

RoPE ke practical fayde: (1) relative position "muft" mein, attention ke andar, (2) koi learned position table nahi jo max length pe khatam ho, (3) values (`v`) ko rotate nahi karte, sirf q aur k, toh content mix pe asar nahi. Lambe context ke liye models RoPE ka base (`10000` ki jagah bada number; config mein aksar `rope_theta`) badalte hain ya angles ko scale karte hain, taaki training se lambi positions pe angles bahut ajeeb na hon. Kaise extend karte hain uski detail is chapter ka scope nahi; interview mein itna kaafi hai ki "context extension aam taur pe RoPE angles ko rescale karke aur thoda aage training karke hota hai".

::: tip
RoPE har layer ke **andar** lagta hai (q, k banne ke baad, score se pehle), sinusoidal/learned ki tarah input pe ek baar add nahi hota. Interview mein ye detail poochi jaati hai: "RoPE ko embedding mein add karte hain?" Nahi, rotate karte hain, aur sirf q, k ko.
:::

## Transformer block: attention + FFN, residual aur norm

### Block ka shape

Aaj ka standard decoder block (**pre-LN**):

```text
x = x + Attention(Norm(x))      # tokens talk to each other
x = x + FFN(Norm(x))            # each token thinks on its own
```

`L` aise blocks, phir ek final `Norm`, phir output head. Diagram:

```mermaid
flowchart TB
    X["residual stream x, n by d"] --> N1["RMSNorm"]
    N1 --> A["causal multi-head attention, RoPE on q and k"]
    A --> P1(("+"))
    X --> P1
    P1 --> N2["RMSNorm"]
    N2 --> F["FFN, SwiGLU"]
    F --> P2(("+"))
    P1 --> P2
    P2 --> OUT["to the next block"]
```

### FFN: har token ka apna "sochna"

Attention tokens ke **beech** information move karta hai. FFN (feed-forward network, MLP) har token pe **alag-alag**, same weights ke saath chalta hai: token apni representation ko process karta hai. Original Transformer mein:

```text
FFN(x) = W2 · act(W1 · x + b1) + b2       W1: d x d_ff, W2: d_ff x d, d_ff = 4d, act = ReLU (later GELU)
```

Do matrices, `2 × d × 4d = 8 d²` parameters: attention ke `4 d²` ka **double**. Model ke zyadatar parameters FFN mein hain, aur ek popular interpretation ye hai ki FFN "facts aur patterns ki key-value memory" jaisa kaam karta hai (neeche tiny decoder mein yahi role dikhega: attention subject ko move karta hai, FFN fact "yaad" karta hai).

**SwiGLU** (Shazeer, 2020, "GLU Variants Improve Transformer"): ek gate wala FFN, aaj ke LLMs mein common:

```text
FFN_SwiGLU(x) = W2 · ( Swish(W1 x) ⊙ (W3 x) )        Swish(z) = z · sigmoid(z),  ⊙ = element-wise product
```

Teen matrices hain, toh same parameter budget rakhne ke liye `d_ff` ko `4d` se ghata ke roughly `(2/3) × 4d = 8d/3` karte hain. Paper ke experiments mein GLU variants ne ReLU/GELU FFN se behtar quality di. Kyun behtar hai, iska theoretical jawab clean nahi hai; interview mein "empirically better, gate input-dependent hai, parameter-matched comparison mein jeeta" kaafi hai.

### Residual stream

`x = x + f(x)`: har sub-layer apna output **jodta** hai, purane ko replace nahi karta. Iske do matlab:

1. **Gradient highway**: backprop mein `+` ka gradient seedha guzar jaata hai, toh 80 layers deep model bhi train hota hai (residual connections: He et al., 2016; [ml-04](#/topic/ml-04)).
2. **Shared bus**: `x` ek "residual stream" hai jismein har layer padhti (norm ke through) aur likhti (add karke) hai. Ek layer kisi dimension mein "subject = redis" likh de, toh baad ki layers use padh sakti hain. Tiny decoder demo mein yahi dikhega.

### LayerNorm vs RMSNorm

Dono **ek token ke features** pe normalise karte hain (batch ke across nahi, isliye batch size aur sequence length se independent; BatchNorm vs LayerNorm ki poori baat [ml-04](#/topic/ml-04) mein):

```text
LayerNorm(x) = g ⊙ (x − mean(x)) / sqrt(var(x) + eps) + b
RMSNorm(x)   = g ⊙  x / sqrt(mean(x²) + eps)
```

**RMSNorm** (Zhang & Sennrich, NeurIPS 2019) mean subtract nahi karta aur bias nahi rakhta. Paper ka claim: LayerNorm ka "re-centering" zaroori nahi, sirf re-scaling kaafi hai, aur kaam thoda sasta. Teen vectors pe farak dekho:

```java run
import java.util.*;

public class Main {
    static final double EPS = 1e-5;

    // LayerNorm over the features of ONE token: subtract the mean, divide by the standard deviation.
    static double[] layerNorm(double[] x) {
        double mean = 0, var = 0;
        for (double v : x) mean += v;
        mean /= x.length;
        for (double v : x) var += (v - mean) * (v - mean);
        var /= x.length;
        double[] y = new double[x.length];
        for (int i = 0; i < x.length; i++) y[i] = (x[i] - mean) / Math.sqrt(var + EPS);   // then * gain + bias (learned)
        return y;
    }

    // RMSNorm: no mean subtraction, divide by the root mean square only.
    static double[] rmsNorm(double[] x) {
        double ms = 0;
        for (double v : x) ms += v * v;
        ms /= x.length;
        double[] y = new double[x.length];
        for (int i = 0; i < x.length; i++) y[i] = x[i] / Math.sqrt(ms + EPS);             // then * gain (learned)
        return y;
    }

    static String fmt(double[] v) {
        StringJoiner j = new StringJoiner(", ", "[", "]");
        for (double x : v) j.add(String.format(Locale.ROOT, "%7.4f", x));
        return j.toString();
    }

    public static void main(String[] args) {
        double[][] inputs = {
            {2, 4, 6, 8},
            {20, 40, 60, 80},      // same direction, 10x bigger
            {12, 14, 16, 18},      // same shape, shifted by +10
        };
        System.out.printf("%-18s %-38s %s%n", "token vector", "LayerNorm", "RMSNorm");
        for (double[] x : inputs) {
            String name = Arrays.toString(x).replace(".0", "");
            System.out.printf("%-18s %-38s %s%n", name, fmt(layerNorm(x)), fmt(rmsNorm(x)));
        }
    }
}
```

```output
token vector       LayerNorm                              RMSNorm
[2, 4, 6, 8]       [-1.3416, -0.4472,  0.4472,  1.3416]   [ 0.3651,  0.7303,  1.0954,  1.4606]
[20, 40, 60, 80]   [-1.3416, -0.4472,  0.4472,  1.3416]   [ 0.3651,  0.7303,  1.0954,  1.4606]
[12, 14, 16, 18]   [-1.3416, -0.4472,  0.4472,  1.3416]   [ 0.7913,  0.9231,  1.0550,  1.1869]
```

- `[2, 4, 6, 8]` aur `[20, 40, 60, 80]`: dono norms scale ignore karte hain, output same. Yahi norm ka kaam hai: residual stream kitna bhi bada ho jaaye, sub-layer ko input ek fixed scale pe mile.
- `[12, 14, 16, 18]` (sab +10 shifted): LayerNorm mean subtract karta hai, toh output pehle jaisa. RMSNorm shift ko dekhta hai, output alag. Haath se: `mean(x²) = (144 + 196 + 256 + 324) / 4 = 230`, `sqrt = 15.166`, `12 / 15.166 = 0.7913`. Match.

### Pre-LN vs post-LN

Original Transformer **post-LN** tha: `x = Norm(x + f(x))`, norm residual ke baad. Aaj ke LLMs **pre-LN** hain: `x = x + f(Norm(x))`, norm sub-layer ke andar, residual path saaf. Xiong et al. (ICML 2020) ne dikhaya ki post-LN mein initialisation pe output ke paas ki layers ke gradients bade hote hain, isliye use learning-rate **warm-up** chahiye (warm-up ke bina training bhatak jaati hai); pre-LN bina warm-up ke bhi train ho jaata hai. Practical farak:

| | Post-LN (original) | Pre-LN (aaj ka default) |
|---|---|---|
| Formula | `Norm(x + f(x))` | `x + f(Norm(x))` |
| Residual path | Har layer pe norm se guzarta hai | Seedha, bina norm ke, input se output tak |
| Training | Warm-up zaroori, deep stacks mein nazuk | Stable, deep stacks aasaan |
| Extra | Kuch nahi | Last block ke baad ek **final norm** chahiye (stream normalised nahi hota) |

## Teen families: encoder-only, decoder-only, encoder-decoder

Original Transformer (Vaswani et al., 2017) encoder-decoder tha, translation ke liye. Usse teen families bani:

| Family | Attention | Training objective | Best for | Example family |
|---|---|---|---|---|
| **Encoder-only** | Bidirectional (koi mask nahi): har token left aur right dono dekhta hai | Masked language modelling: kuch tokens chhupao (BERT mein ~15%), unhe predict karo | Classification, NER, embeddings, reranking ([aie-04](#/topic/aie-04)) | BERT (Google, 2018) |
| **Decoder-only** | Causal | Next-token prediction | Generation, chat, code; aaj ke LLMs | GPT (OpenAI, 2018 se) |
| **Encoder-decoder** | Encoder bidirectional; decoder causal + **cross-attention** (decoder ki queries, encoder ke keys/values) | Input text → output text (T5 ka "text-to-text", corrupted spans ko reconstruct karna) | Translation, summarisation, jab input aur output saaf alag hon | T5 (Google, 2019) |

```mermaid
flowchart LR
    I["input tokens"] --> E["encoder: bidirectional self-attention, FFN"]
    E -->|"keys and values"| C["decoder cross-attention"]
    O["output so far"] --> D["decoder: causal self-attention"]
    D --> C
    C --> FF["FFN, then next-token logits"]
```

Decoder-only kyun jeeta? Interview-level jawab: (1) ek hi objective (next token) har tarah ke text pe bina labels ke scale hota hai, (2) har task ko "prompt → continuation" bana sakte ho, toh ek model sab kaam karta hai, (3) inference simple: ek stack, KV cache. Encoder-only models phir bhi zinda hain jahan generation nahi chahiye: embedding models aur cross-encoder rerankers aksar isi type ke hote hain, chhote aur tez.

::: interview
"BERT aur GPT mein architecture ka asli farak kya hai?" Strong jawab: "Dono transformer blocks hain; farak attention mask aur objective ka hai. BERT encoder-only hai: koi causal mask nahi, har token dono taraf dekhta hai, training masked tokens predict karke. Isliye har token ki representation poore context se banti hai, jo classification aur embeddings ke liye achhi hai, par left-to-right generation ke liye natural nahi aur KV cache jaisa incremental decode nahi hota. GPT decoder-only hai: causal mask, next-token objective, toh generation natural hai aur har position ek training example. Encoder-decoder (T5) dono jodta hai cross-attention se, jab input aur output alag sequences hon."
:::

## Training objective: next-token cross-entropy, teacher forcing, perplexity

### Loss

Har position `t` pe model vocabulary pe distribution `p(· | tokens_0..t)` deta hai. Label sach wala agla token `y_(t+1)` hai. Loss = **cross-entropy** = sach wale token ki probability ka negative log, saari positions ka average:

```text
loss = -(1/T) × sum over t of ln p(y_(t+1) | y_0..y_t)
```

Softmax + cross-entropy ka gradient logits pe simple hai: `p − onehot(y)` ([ml-04](#/topic/ml-04)). Ek forward pass mein `T` positions, `T` loss terms, sab causal mask ki wajah se valid.

### Teacher forcing

Training mein position `t` ka input **sach wale** pichhle tokens hain, model ke apne predictions nahi. Isse saari positions parallel mein train hoti hain (model ko apna output generate karne ka intezaar nahi). Code mein ye bas ek shift hai: `inputs = tokens[0 .. T-1]`, `labels = tokens[1 .. T]`.

Side effect ka naam **exposure bias** hai: training mein model ne hamesha sahi history dekhi, par generation mein use apni (kabhi galat) history pe chalna padta hai. Ek galti agle steps ko bhatka sakti hai. Isliye generation quality sirf training loss se nahi naapi jaati.

### Perplexity

`perplexity = exp(mean cross-entropy)` (natural log ke saath). Intuition: model har step pe effectively kitne tokens ke beech "confuse" hai. Uniform guess over `V` tokens ki perplexity exactly `V` hai. Ek scripted fake model ke probabilities ke saath:

```java run
import java.util.*;

public class Main {
    public static void main(String[] args) {
        // Teacher forcing: the input is the true sequence; the label at position t is the true token t + 1.
        String[] seq = {"<s>", "the", "cache", "was", "cold", "</s>"};
        // A scripted fake model: the probability it gave to the CORRECT next token at each position.
        double[] pCorrect = {0.20, 0.50, 0.40, 0.25, 0.80};

        System.out.println("pos  input   label   p(label)   -ln p");
        double total = 0;
        for (int t = 0; t < pCorrect.length; t++) {
            double loss = -StrictMath.log(pCorrect[t]);
            total += loss;
            System.out.printf(Locale.ROOT, "%3d  %-6s  %-6s  %8.2f  %6.4f%n", t, seq[t], seq[t + 1], pCorrect[t], loss);
        }
        double mean = total / pCorrect.length;
        System.out.printf(Locale.ROOT, "mean cross-entropy = %.4f nats, perplexity = exp(%.4f) = %.4f%n", mean, mean, StrictMath.exp(mean));

        // One confidently wrong position: the model gave the true token only 0.001.
        double[] withMiss = pCorrect.clone();
        withMiss[3] = 0.001;
        double t2 = 0;
        for (double p : withMiss) t2 -= StrictMath.log(p);
        System.out.printf(Locale.ROOT, "same, but p = 0.001 at pos 3: loss %.4f, perplexity %.4f%n", t2 / withMiss.length, StrictMath.exp(t2 / withMiss.length));

        int vocab = 50_000;
        double uniform = StrictMath.log(vocab);
        System.out.printf(Locale.ROOT, "uniform guess over %d tokens: loss ln(%d) = %.4f, perplexity %.0f%n", vocab, vocab, uniform, StrictMath.exp(uniform));
    }
}
```

```output
pos  input   label   p(label)   -ln p
  0  <s>     the         0.20  1.6094
  1  the     cache       0.50  0.6931
  2  cache   was         0.40  0.9163
  3  was     cold        0.25  1.3863
  4  cold    </s>        0.80  0.2231
mean cross-entropy = 0.9657 nats, perplexity = exp(0.9657) = 2.6265
same, but p = 0.001 at pos 3: loss 2.0700, perplexity 7.9245
uniform guess over 50000 tokens: loss ln(50000) = 10.8198, perplexity 50000
```

- Table **teacher forcing** dikhata hai: input `<s> the cache was cold`, label ek position aage shifted.
- Mean loss 0.9657 nats, perplexity 2.6265. Ye `1/p` ka **geometric mean** hai: `(5 × 2 × 2.5 × 4 × 1.25)^(1/5) = 125^(0.2) = 2.6265`. Match.
- Sirf ek position pe model confidently galat tha (`p = 0.001`): loss 0.97 se 2.07, perplexity 2.6 se 7.9. Cross-entropy confident galtiyon ko bahut bhaari saza deta hai (`−ln 0.001 = 6.9`).
- Uniform guess 50,000 tokens pe: loss `ln 50000 = 10.82`, perplexity 50,000. Ek untrained model roughly yahin se shuru hota hai.

::: warn
Perplexity **tokenizer pe depend** karta hai: same text ko zyada chhote tokens mein todne wala tokenizer zyada steps aur aasaan steps deta hai. Alag tokenizers wale models ki perplexity seedhe compare mat karo; per-character ya per-byte (bits per byte) jaisa normalised metric use karo, ya downstream evals ([aie-15](#/topic/aie-15)).
:::

## Ek tiny decoder ka poora forward pass

Ab saare pieces ek saath: embedding → pre-norm attention → residual → pre-norm FFN → residual → final norm → unembedding → softmax. Weights haath se set hain taaki har step ka matlab dikhe:

- Vocabulary 6 tokens: `<s> redis kafka is fast durable`. `d_model = 8`: dims 0–5 "main kaunsa token hoon" (one-hot), dims 6–7 khaali "subject slots".
- **Attention** (1 head, `d_k = 1`): `is` ki query "subject kahan hai?" poochti hai, `redis`/`kafka` ki key "main subject hoon" bolti hai. Value batata hai kaunsa subject, aur `Wo` use residual stream ke slot 6 ya 7 mein likhta hai.
- **FFN** (2 hidden units, ReLU, bias −1): unit 0 slot 6 pe fire karta hai aur "fast" ki direction mein likhta hai; unit 1 slot 7 pe, "durable" ki direction mein. Ye stored facts hain: redis → fast, kafka → durable.
- **Unembedding**: dim `t` token `t` ko vote karta hai. Position info nahi daali, kyunki is task ko order nahi chahiye (last token hamesha `is` hai).

```java run
import java.util.*;

public class Main {
    static final String[] VOCAB = {"<s>", "redis", "kafka", "is", "fast", "durable"};
    static final int D = 8;   // dims 0-5: which token I am (one-hot); dim 6: "subject was redis"; dim 7: "subject was kafka"

    static double[][] matmul(double[][] a, double[][] b) {
        double[][] c = new double[a.length][b[0].length];
        for (int i = 0; i < a.length; i++)
            for (int j = 0; j < b[0].length; j++)
                for (int t = 0; t < b.length; t++) c[i][j] += a[i][t] * b[t][j];
        return c;
    }

    static double[][] rmsNorm(double[][] x) {          // per token; learned gain = 1 here
        double[][] y = new double[x.length][];
        for (int i = 0; i < x.length; i++) {
            double ms = 0;
            for (double v : x[i]) ms += v * v;
            double r = Math.sqrt(ms / x[i].length + 1e-5);
            y[i] = new double[x[i].length];
            for (int c = 0; c < x[i].length; c++) y[i][c] = x[i][c] / r;
        }
        return y;
    }

    static double[][] add(double[][] a, double[][] b) {
        double[][] c = new double[a.length][a[0].length];
        for (int i = 0; i < a.length; i++) for (int j = 0; j < a[0].length; j++) c[i][j] = a[i][j] + b[i][j];
        return c;
    }

    static double[][] zeros(int r, int c) { return new double[r][c]; }

    // ---- hand-set weights ----
    static final double[][] WQ = zeros(D, 1), WK = zeros(D, 1), WV = zeros(D, 2), WO = zeros(2, D);
    static final double[][] W1 = zeros(D, 2), W2 = zeros(2, D), WU = zeros(D, VOCAB.length);
    static final double[] B1 = {-1.0, -1.0};
    static {
        WQ[3][0] = 3;                    // "is" asks: where is the subject?
        WK[1][0] = 1; WK[2][0] = 1;      // redis and kafka answer: I am a subject
        WV[1][0] = 1; WV[2][1] = 1;      // value: which subject I am
        WO[0][6] = 1; WO[1][7] = 1;      // write it into the "subject" slots of the residual stream
        W1[6][0] = 1; W1[7][1] = 1;      // FFN unit 0 fires for "subject = redis", unit 1 for "subject = kafka"
        W2[0][4] = 4; W2[1][5] = 4;      // the stored facts: redis -> fast, kafka -> durable
        for (int t = 0; t < VOCAB.length; t++) WU[t][t] = 1;   // unembedding: dim t votes for token t
    }

    static double[] forwardLastPosition(int[] ids, boolean verbose) {
        int n = ids.length;
        double[][] x = new double[n][D];
        for (int i = 0; i < n; i++) x[i][ids[i]] = 1;          // token embedding (no position info needed here)

        // Block, attention half: x = x + Attention(RMSNorm(x))
        double[][] h = rmsNorm(x);
        double[][] q = matmul(h, WQ), k = matmul(h, WK), v = matmul(h, WV);
        double[][] attn = new double[n][2];
        double[] lastWeights = new double[n];
        for (int i = 0; i < n; i++) {
            double[] s = new double[i + 1];
            double max = Double.NEGATIVE_INFINITY, sum = 0;
            for (int j = 0; j <= i; j++) { s[j] = q[i][0] * k[j][0] / Math.sqrt(1); max = Math.max(max, s[j]); }
            for (int j = 0; j <= i; j++) { s[j] = StrictMath.exp(s[j] - max); sum += s[j]; }
            for (int j = 0; j <= i; j++) {
                double w = s[j] / sum;
                if (i == n - 1) lastWeights[j] = w;
                for (int c = 0; c < 2; c++) attn[i][c] += w * v[j][c];
            }
        }
        x = add(x, matmul(attn, WO));

        // Block, FFN half: x = x + W2 ReLU(W1 RMSNorm(x) + b1)
        double[][] hid = matmul(rmsNorm(x), W1);
        for (double[] r : hid) for (int c = 0; c < r.length; c++) r[c] = Math.max(0, r[c] + B1[c]);
        x = add(x, matmul(hid, W2));

        // Final norm, unembedding, softmax for the last position
        double[] logits = matmul(rmsNorm(x), WU)[n - 1];
        if (verbose) {
            StringBuilder sb = new StringBuilder("  attention from last token:");
            for (int j = 0; j < n; j++) sb.append(String.format(Locale.ROOT, " %s=%.3f", VOCAB[ids[j]], lastWeights[j]));
            System.out.println(sb);
            System.out.printf(Locale.ROOT, "  FFN hidden units at last token: [%.3f, %.3f]%n", hid[n - 1][0], hid[n - 1][1]);
        }
        double max = Double.NEGATIVE_INFINITY, sum = 0;
        for (double l : logits) max = Math.max(max, l);
        double[] p = new double[logits.length];
        for (int t = 0; t < p.length; t++) { p[t] = StrictMath.exp(logits[t] - max); sum += p[t]; }
        for (int t = 0; t < p.length; t++) p[t] /= sum;
        return p;
    }

    public static void main(String[] args) {
        int[][] prompts = {{0, 1, 3}, {0, 2, 3}, {0, 3}};
        for (int[] ids : prompts) {
            StringJoiner text = new StringJoiner(" ");
            for (int id : ids) text.add(VOCAB[id]);
            System.out.println("prompt: " + text);
            double[] p = forwardLastPosition(ids, true);
            int best = 0;
            StringBuilder sb = new StringBuilder("  next-token probs:");
            for (int t = 0; t < p.length; t++) {
                sb.append(String.format(Locale.ROOT, " %s=%.3f", VOCAB[t], p[t]));
                if (p[t] > p[best]) best = t;
            }
            System.out.println(sb);
            System.out.println("  greedy next token: " + VOCAB[best]);
        }
    }
}
```

```output
prompt: <s> redis is
  attention from last token: <s>=0.000 redis=1.000 is=0.000
  FFN hidden units at last token: [1.667, 0.000]
  next-token probs: <s>=0.054 redis=0.054 kafka=0.054 is=0.079 fast=0.707 durable=0.054
  greedy next token: fast
prompt: <s> kafka is
  attention from last token: <s>=0.000 kafka=1.000 is=0.000
  FFN hidden units at last token: [0.000, 1.667]
  next-token probs: <s>=0.054 redis=0.054 kafka=0.054 is=0.079 fast=0.054 durable=0.707
  greedy next token: durable
prompt: <s> is
  attention from last token: <s>=0.500 is=0.500
  FFN hidden units at last token: [0.000, 0.000]
  next-token probs: <s>=0.046 redis=0.046 kafka=0.046 is=0.772 fast=0.046 durable=0.046
  greedy next token: is
```

Ek prompt haath se trace karo, `<s> redis is`:

1. `is` ka embedding one-hot `e_3`. RMSNorm one-hot ko `sqrt(8) = 2.828` se scale karta hai. Query `3 × 2.828 = 8.49`, `redis` ki key 2.828, score 24: attention **100% `redis`** pe.
2. Value `[2.828, 0]`, `Wo` se slot 6 mein. Residual stream ab `e_3 + 2.828 × e_6`.
3. FFN: norm ke baad slot 6 = `2.828 / sqrt((1 + 8) / 8) = 2.667`, minus bias 1 = **1.667** (printed). Unit 1 ko slot 7 mein kuch nahi mila, ReLU ne 0 diya.
4. FFN `4 × 1.667 = 6.667` "fast" dim mein jodta hai. Final norm aur softmax: fast **0.707**, `is` 0.079 (residual mein `is` ki apni identity bhi hai), baaki 0.054.

Teesra prompt `<s> is` dekho: subject hai hi nahi, toh attention `<s>` aur `is` mein barabar (dono ki key zero), koi slot nahi bhara, FFN chup, aur model `is` hi bol deta hai (residual mein sirf wahi tha). Real model kuch plausible bolta; yahan bas dikhta hai ki **attention information move karta hai, FFN us information pe "lookup" karta hai, aur residual stream dono ko jodta hai**. Interpretability research mein bhi yahi broad picture use hoti hai, par asli models mein ye roles itne saaf alag nahi hote.

::: tip
Is forward pass mein saari positions ka kaam hua, par logits sirf last position ke use hue. Generation mein KV cache ke saath agle token pe sirf naya token process hota hai; training mein saari positions ke logits loss mein jaate hain. Same code, alag use.
:::

## Parameter counting: 8B kahan baithe hain

### `12 × L × d²` rule

Har block:

- Attention: `Wq, Wk, Wv, Wo`, har ek `d × d` → `4 d²`.
- FFN (classic, `d_ff = 4d`): `W1` aur `W2` → `8 d²`.
- Norms aur biases: `O(d)`, ignore.

Toh `L` blocks ≈ **`12 × L × d²`**. Upar se embeddings: input table `V × d`, aur agar output head alag hai (untied) toh ek aur `V × d`. "Weight tying" mein output head input embedding ka transpose hota hai, parameters bachte hain.

### Asli 8B/70B-class shape pe

Modern decoders do jagah rule se hat-te hain: **GQA** (K/V projections chhoti, `d × (kvHeads × d_k)`) aur **SwiGLU** (teen matrices, `d_ff` jo `8d/3` ki jagah aksar zyada rakhte hain). Neeche published config shapes (Llama 3.1 8B/70B ke `config.json` numbers, wahi jo [gsd-02](#/topic/gsd-02) use karta hai) ke saath count:

```java run
import java.util.*;

public class Main {
    // Shapes as published in the models' config.json files (used here as illustrative inputs).
    record Shape(String name, int layers, long dModel, int heads, int kvHeads, long dFf, long vocab, boolean tiedEmbeddings) {
        long headDim() { return dModel / heads; }
        long attentionPerLayer() {                       // Wq and Wo are d x d; Wk and Wv are d x (kvHeads * headDim) with GQA
            long kv = kvHeads * headDim();
            return dModel * dModel * 2 + dModel * kv * 2;
        }
        long ffnPerLayer() { return 3 * dModel * dFf; }   // SwiGLU: gate, up and down matrices
        long normsTotal() { return 2L * layers * dModel + dModel; }   // two RMSNorm gains per block + final norm
        long blocks() { return layers * (attentionPerLayer() + ffnPerLayer()); }
        long embeddings() { return vocab * dModel * (tiedEmbeddings ? 1 : 2); }   // input table (+ separate output head)
        long total() { return blocks() + embeddings() + normsTotal(); }
    }

    static String b(double x) { return String.format(Locale.ROOT, "%.2fB", x / 1e9); }
    static String m(double x) { return String.format(Locale.ROOT, "%.1fM", x / 1e6); }

    public static void main(String[] args) {
        List<Shape> shapes = List.of(
                new Shape("8B-class (Llama 3.1 8B config)", 32, 4096, 32, 8, 14336, 128256, false),
                new Shape("70B-class (Llama 3.1 70B config)", 80, 8192, 64, 8, 28672, 128256, false));
        for (Shape s : shapes) {
            System.out.println(s.name());
            System.out.println("  attention per layer : " + String.format("%-8s", m(s.attentionPerLayer())) + " (" + String.format(Locale.ROOT, "%.2f", s.attentionPerLayer() / (double) (s.dModel() * s.dModel())) + " x d^2)");
            System.out.println("  FFN per layer       : " + String.format("%-8s", m(s.ffnPerLayer())) + " (" + String.format(Locale.ROOT, "%.2f", s.ffnPerLayer() / (double) (s.dModel() * s.dModel())) + " x d^2)");
            System.out.println("  all blocks          : " + b(s.blocks()));
            System.out.println("  embeddings + head   : " + b(s.embeddings()));
            System.out.println("  norms               : " + m(s.normsTotal()));
            System.out.println("  total               : " + b(s.total()));
            double rule = 12.0 * s.layers() * s.dModel() * s.dModel();
            System.out.println("  12 x L x d^2 rule   : " + b(rule) + " (vs " + b(s.blocks()) + " in the blocks)");
            System.out.printf(Locale.ROOT, "  forward FLOPs/token ~ 2 x params = %.1f GFLOPs; training ~ 6 x params = %.1f GFLOPs%n",
                    2.0 * s.total() / 1e9, 6.0 * s.total() / 1e9);
            StringBuilder sb = new StringBuilder("  attention-term share (L x ctx x d / params):");
            for (int ctx : new int[] {2_048, 8_192, 32_768})
                sb.append(String.format(Locale.ROOT, " %dk %.1f%%", ctx / 1024, 100.0 * s.layers() * ctx * s.dModel() / s.total()));
            System.out.println(sb);
        }
    }
}
```

```output
8B-class (Llama 3.1 8B config)
  attention per layer : 41.9M    (2.50 x d^2)
  FFN per layer       : 176.2M   (10.50 x d^2)
  all blocks          : 6.98B
  embeddings + head   : 1.05B
  norms               : 0.3M
  total               : 8.03B
  12 x L x d^2 rule   : 6.44B (vs 6.98B in the blocks)
  forward FLOPs/token ~ 2 x params = 16.1 GFLOPs; training ~ 6 x params = 48.2 GFLOPs
  attention-term share (L x ctx x d / params): 2k 3.3% 8k 13.4% 32k 53.5%
70B-class (Llama 3.1 70B config)
  attention per layer : 151.0M   (2.25 x d^2)
  FFN per layer       : 704.6M   (10.50 x d^2)
  all blocks          : 68.45B
  embeddings + head   : 2.10B
  norms               : 1.3M
  total               : 70.55B
  12 x L x d^2 rule   : 64.42B (vs 68.45B in the blocks)
  forward FLOPs/token ~ 2 x params = 141.1 GFLOPs; training ~ 6 x params = 423.3 GFLOPs
  attention-term share (L x ctx x d / params): 2k 1.9% 8k 7.6% 32k 30.4%
```

- 8B-class: attention sirf **2.50 d²** per layer (GQA: Wk, Wv `4096 × 1024`), FFN **10.50 d²** (SwiGLU, `d_ff = 14,336 = 3.5d`, teen matrices). Total `13 d²` per layer vs rule ka `12 d²`. Isliye rule 6.44B kehta hai, blocks asal mein 6.98B.
- Embeddings + untied output head **1.05B**: chhote models mein ye bada hissa hai (8B ka ~13%), kyunki vocabulary bada hai (~128K). 70B mein sirf ~3%.
- Total 8.03B aur 70.55B: naam ke "8B" aur "70B" se match. Norms ignore karne layak (0.3M).
- **FLOPs**: forward ≈ `2 × parameters` per token (har parameter ek multiply + ek add): 8B pe ~16 GFLOPs, 70B pe ~141 GFLOPs, wahi numbers jo [gsd-02](#/topic/gsd-02) prefill aur capacity maths mein use karta hai. Training ≈ `6 × parameters` per token (backward ≈ forward ka do guna), Kaplan et al. (2020) ke scaling-laws paper wala rule.
- **Attention term**: Kaplan ka poora forward formula `2N + 2 × L × n_ctx × d` hai. Doosre term ka share `L × n_ctx × d / params`: 8B pe 2k context pe 3.3%, 8k pe 13.4%, 32k pe 53.5% (gsd-02 nominal "8B" se ~54% bolta hai: same picture). Chhote context pe `2N` kaafi, lambe context pe attention ka hissa bada.

::: note
**Current as of Dec 2026** (docs/ai-facts.md S13, B3, S16): Kaplan et al., "Scaling Laws for Neural Language Models" (arXiv 2001.08361): forward ≈ `2N + 2 n_layer n_ctx d_model`, N = non-embedding parameters; training ≈ 6N per token. Llama 3 GQA use karta hai (Meta ka blog). Upar ke shapes model cards ke `config.json` se liye gaye illustrative inputs hain (facts sheet mein sirf GQA aur vocabulary size confirmed hai); `2 × total params` ek estimation simplification hai, Kaplan non-embedding N ginte hain.
:::

::: interview
"Ek decoder-only model ke parameters roughly kaise count karoge?" Strong jawab: "Har block mein attention ke chaar `d × d` matrices, `4d²`, aur FFN ke do `d × 4d`, `8d²`; toh `12 L d²`, plus embeddings `V × d` aur agar untied toh output head ek aur `V × d`. Norms aur biases negligible. Modern models mein GQA attention ko `2–2.5 d²` tak ghata deta hai aur SwiGLU FFN teen matrices ke saath `d_ff` ke hisaab se ~`8–10.5 d²` hota hai, toh rule 10% tak idhar-udhar. 8B-class shape (32 layers, d 4096, d_ff 14336, vocab ~128K) pe ye ~8.0B aata hai. Compute ke liye forward ~2 FLOPs per parameter per token, training ~6."
:::

## Attention ka O(n²) cost aur uske fixes

### Kahan quadratic hai, kahan nahi

Ek layer mein per sequence:

- Projections aur FFN: har token pe fixed kaam, toh **O(n × d²)**: tokens ke saath **linear**.
- `Q K^T` aur `A V`: har token pair, toh **O(n² × d)** compute, aur naive implementation mein `n × n` score matrix **memory** mein.

Chhote context pe linear hissa haavi hai (upar ka 3% wala number). Lambe context pe quadratic. Aur generation mein ek naye token ka attention O(n) hai (ek query, `n` keys), par woh KV cache padhta hai jo context ke saath linearly badhta hai ([aie-01](#/topic/aie-01)).

### Fixes ka map

| Fix | Kya badalta hai | Kya nahi badalta |
|---|---|---|
| **MQA** (Shazeer, 2019): saare query heads ek hi K/V head share karte hain | KV cache aur decode ki memory traffic `h` guna kam | Query heads, attention ke FLOPs |
| **GQA** (Ainslie et al., EMNLP 2023): query heads ke groups ek K/V head share karte hain | KV cache `h / kvHeads` guna kam; quality MHA ke kareeb, speed MQA ke kareeb | Query heads |
| **FlashAttention** (Dao et al., 2022): tiles mein compute, online softmax, `n × n` matrix HBM mein kabhi nahi likhta | Memory O(n) (O(n²) nahi), HBM reads/writes bahut kam, wall-clock tez | **Result exact**; FLOPs lagbhag utne hi |
| **Sliding window**: har token sirf pichhle `w` tokens dekhta hai | Compute O(n × w); KV cache har layer pe sirf pichhle `w` tokens ka (rolling buffer); layers stack karke door ki info phir bhi pahunchti hai (har layer `w` aage) | Window ke andar exact attention |
| **MLA** (DeepSeek-V2): K/V ko ek chhote latent vector mein compress | KV cache bahut chhota | KV formula `2 × L × kvHeads × d_k` yahan lagu nahi |

GQA aur KV cache ka memory hisaab [aie-01](#/topic/aie-01) mein hai, FlashAttention ka serving angle aur kernels [aie-23](#/topic/aie-23) mein. Yahan do cheezein haath se dekhte hain: score matrix kitni badi hoti, aur FlashAttention ka core trick, **online softmax**.

### Online softmax: poori row ke bina exact softmax

Problem: softmax ko poori row ka max aur sum chahiye, toh lagta hai saare `n` scores ek saath chahiye. Trick: keys ko tiles mein padho aur teen running numbers rakho: max `m`, denominator `l`, aur weighted sum `acc`. Naya tile aaye aur max badhe, toh purane `l` aur `acc` ko `exp(m_old − m_new)` se rescale kar do (woh purane max ke against bane the). End mein `acc / l` bilkul wahi jo full softmax deta.

```java run
import java.util.*;

public class Main {
    static String bytes(double b) {
        if (b >= 1L << 30) return String.format(Locale.ROOT, "%.0f GiB", b / (1L << 30));
        return String.format(Locale.ROOT, "%.0f MiB", b / (1L << 20));
    }

    public static void main(String[] args) {
        // Part 1: the n x n score matrix that naive attention materialises (fp16 = 2 bytes per entry).
        int heads = 32, window = 4_096;
        System.out.println("context   scores, 1 head   scores, 32 heads   sliding window 4k, 32 heads");
        for (int n : new int[] {1_024, 8_192, 32_768, 131_072}) {
            double one = 2.0 * n * n;
            double sliding = 2.0 * n * Math.min(n, window) * heads;
            System.out.printf("%7d   %14s   %16s   %27s%n", n, bytes(one), bytes(one * heads), bytes(sliding));
        }

        // Part 2: online softmax. One query, 12 keys, processed in tiles of 4 keys.
        // We never hold all 12 scores at once, yet the result is exact.
        Random rnd = new Random(42);
        int n = 12, tile = 4;
        double[] score = new double[n], value = new double[n];
        for (int j = 0; j < n; j++) {
            score[j] = Math.round(rnd.nextGaussian() * 300) / 100.0;   // scores like q.k / sqrt(d_k)
            value[j] = Math.round(rnd.nextGaussian() * 100) / 100.0;   // a 1-d value per key, to keep it short
        }

        // Reference: ordinary softmax over all 12 scores.
        double max = Double.NEGATIVE_INFINITY, sum = 0, ref = 0;
        for (double s : score) max = Math.max(max, s);
        for (int j = 0; j < n; j++) { double e = StrictMath.exp(score[j] - max); sum += e; ref += e * value[j]; }
        ref /= sum;

        // Online: keep a running max m, running denominator l and running weighted sum acc.
        double m = Double.NEGATIVE_INFINITY, l = 0, acc = 0;
        System.out.println();
        for (int start = 0; start < n; start += tile) {
            double tileMax = Double.NEGATIVE_INFINITY;
            for (int j = start; j < start + tile; j++) tileMax = Math.max(tileMax, score[j]);
            double newM = Math.max(m, tileMax);
            double rescale = StrictMath.exp(m - newM);          // old sums were computed against the old max
            l *= rescale;
            acc *= rescale;
            for (int j = start; j < start + tile; j++) {
                double e = StrictMath.exp(score[j] - newM);
                l += e;
                acc += e * value[j];
            }
            m = newM;
            System.out.printf(Locale.ROOT, "tile %d (keys %2d-%2d): running max %.2f, rescale %.4f, partial output %.4f%n",
                    start / tile + 1, start, start + tile - 1, m, rescale, acc / l);
        }
        System.out.printf(Locale.ROOT, "online result %.6f, full-softmax result %.6f, equal to 1e-12: %b%n",
                acc / l, ref, Math.abs(acc / l - ref) < 1e-12);
    }
}
```

```output
context   scores, 1 head   scores, 32 heads   sliding window 4k, 32 heads
   1024            2 MiB             64 MiB                        64 MiB
   8192          128 MiB              4 GiB                         2 GiB
  32768            2 GiB             64 GiB                         8 GiB
 131072           32 GiB           1024 GiB                        32 GiB

tile 1 (keys  0- 3): running max 3.43, rescale 0.0000, partial output 0.8938
tile 2 (keys  4- 7): running max 4.23, rescale 0.4493, partial output -0.1289
tile 3 (keys  8-11): running max 4.65, rescale 0.6570, partial output 0.1701
online result 0.170081, full-softmax result 0.170081, equal to 1e-12: true
```

- **Part 1**: naive attention ki score matrix fp16 mein: 32k context pe ek head ki 2 GiB, 32 heads ki **64 GiB**, sirf ek layer ke liye. 128k pe 1 TiB. Isliye bina FlashAttention jaise kernels ke lambe context ki training practically possible nahi thi. Sliding window (4k) 32k pe 8 GiB, linear badhta hai.
- **Part 2**: tile 2 mein naya max 4.23 aaya (pehle 3.43), toh purani sums `exp(3.43 − 4.23) = 0.4493` se rescale hui. Tile 1 ka rescale 0 hai kyunki tab tak kuch accumulate hi nahi hua tha (`exp(−inf)`). Final online result 0.170081, full softmax ka bhi 0.170081: **exact**, approximation nahi.

FlashAttention yahi trick GPU pe karta hai: Q, K, V ke tiles chhoti, tez on-chip SRAM mein laata hai, har tile ka kaam wahin karta hai, aur `n × n` matrix kabhi HBM (badi, slow GPU memory) mein nahi likhta. FLOPs kam nahi hue; **memory traffic** kam hua, aur attention memory-bound hai, isliye tez.

::: note
**Current as of Dec 2026** (docs/ai-facts.md W23, S16, V25, W24, V26, S17, S18): MQA: Shazeer, arXiv 1911.02150 (2019). GQA: Ainslie et al., arXiv 2305.13245, EMNLP 2023 (existing checkpoints ko original pre-training compute ke ~5% se uptrain kar sakte hain). FlashAttention: Dao et al., arXiv 2205.14135 (2022), "IO-aware exact attention". FA2: Dao, ICLR 2024. FA3 (2024) H100 ke liye, FP16 mein ~75% utilisation. FA4 (arXiv 2603.05451, Mar 2026) Blackwell (B200) ke liye; uska venue aur speed figures sirf secondary sources mein dekhe gaye. MLA: DeepSeek-V2 (arXiv 2405.04434) ne DeepSeek 67B ke against KV cache 93.3% kam bataya. gpt-oss-120b ke layers sliding window (128 tokens) aur full attention mein alternate karte hain.
:::

::: interview
"Attention O(n²) hai. 128K ya 1M context wale models kaise chalte hain?" Strong jawab: "Pehle ye ki quadratic sirf score part hai; projections aur FFN linear hain, toh chhote context pe woh haavi hain. Lambe context ke liye kai cheezein milti hain: FlashAttention jaisa IO-aware exact kernel jo n×n matrix ko memory mein kabhi poora nahi banata, online softmax se tile-by-tile, toh memory linear aur HBM traffic kam; GQA/MQA ya MLA jisse KV cache chhota; kuch layers mein sliding-window attention jisse compute O(n·w); RoPE ke angles ko rescale karke context extension; aur serving side pe paged KV cache, prefix caching, chunked prefill. Phir bhi lambe context ki cost aur latency real hai, aur quality bhi beech ki information pe girti hai, isliye retrieval aur context engineering chahiye."
:::

## Mixture of experts (MoE)

Dense model mein har token har parameter se guzarta hai. **MoE** mein FFN ki jagah `E` experts (har ek ek FFN) hote hain, aur ek chhota **router** (ek linear layer) har token ke liye har expert ka logit deta hai. Top-`k` experts chuno, unke outputs ko gate weights (top-`k` logits ka softmax, ek common variant) se jodo. Baaki experts us token ke liye chalte hi nahi.

```text
g = softmax(top_k(x W_router))            # weights over the k chosen experts only
MoE(x) = sum over chosen e of g_e × FFN_e(x)
```

Demo: 6 tokens, 4 experts, top-2, scripted router logits.

```java run
import java.util.*;

public class Main {
    public static void main(String[] args) {
        String[] tokens = {"SELECT", "name", "FROM", "users", "kal", "aana"};
        int experts = 4, topK = 2;
        // Router: one linear layer gives a logit per expert for each token. Scripted logits here.
        double[][] logits = {
            {2.1, 0.3, -1.0, 0.5},
            {1.4, 1.2, -0.5, 0.0},
            {2.5, -0.2, -1.2, 0.8},
            {1.1, 1.6, -0.8, 0.2},
            {-0.9, 0.1, 2.2, 1.3},
            {-1.1, 0.4, 1.9, 1.5},
        };
        int[] load = new int[experts];
        System.out.println("token    chosen experts (gate weight)");
        for (int t = 0; t < tokens.length; t++) {
            Integer[] order = {0, 1, 2, 3};
            final int row = t;
            Arrays.sort(order, (a, b) -> Double.compare(logits[row][b], logits[row][a]));   // highest logit first
            double sum = 0;
            double[] e = new double[topK];
            for (int r = 0; r < topK; r++) { e[r] = StrictMath.exp(logits[t][order[r]]); sum += e[r]; }
            StringBuilder sb = new StringBuilder(String.format("%-8s", tokens[t]));
            for (int r = 0; r < topK; r++) {
                sb.append(String.format(Locale.ROOT, " E%d (%.3f)", order[r], e[r] / sum));   // softmax over the top-k only
                load[order[r]]++;
            }
            System.out.println(sb);
        }
        System.out.println("tokens per expert: " + Arrays.toString(load) + " (perfect balance would be 3 each)");

        // Parameter view of one MoE FFN layer: SwiGLU experts of an 8B-class width.
        long d = 4096, dFf = 14336, nExperts = 8, active = 2;
        long perExpert = 3 * d * dFf;
        System.out.printf(Locale.ROOT, "%nper expert %.1fM; %d experts = %.2fB stored per layer; top-%d = %.2fB used per token per layer%n",
                perExpert / 1e6, nExperts, nExperts * perExpert / 1e9, active, active * perExpert / 1e9);
    }
}
```

```output
token    chosen experts (gate weight)
SELECT   E0 (0.832) E3 (0.168)
name     E0 (0.550) E1 (0.450)
FROM     E0 (0.846) E3 (0.154)
users    E1 (0.622) E0 (0.378)
kal      E2 (0.711) E3 (0.289)
aana     E2 (0.599) E3 (0.401)
tokens per expert: [4, 2, 2, 4] (perfect balance would be 3 each)

per expert 176.2M; 8 experts = 1.41B stored per layer; top-2 = 0.35B used per token per layer
```

- SQL tokens zyadatar E0 pe gaye, Hinglish tokens E2 pe: toy mein logits aise likhe the. Real models mein experts ki "specialisation" itni saaf ya insaani topics jaisi zaroori nahi hoti.
- **Load**: E0 aur E3 ko 4-4 tokens, E1 aur E2 ko 2-2. Imbalance real problem hai: overloaded expert bottleneck banta hai (aur expert-parallel serving mein ek GPU garam, baaki thande, [aie-23](#/topic/aie-23)), aur kuch experts seekhte hi nahi kyunki unhe tokens nahi milte. Isliye training mein ek **load-balancing auxiliary loss** daalte hain jo router ko tokens baraabar baantne ki taraf dhakelta hai, aur kai implementations mein har expert ki **capacity** limit hoti hai (zyada tokens aaye toh kuch drop ya reroute).
- **Parameters vs compute**: 8 experts (8B-class width) = 1.41B parameters per layer **stored**, par ek token sirf top-2 = 0.35B use karta hai. Memory total parameters ki, compute active ki.

MoE ka trade-off ek line mein: **dense model jitna compute, kahin bade model jitni capacity, par memory poore model ki aur extra complexity** (routing, load balance, all-to-all communication). [gsd-02](#/topic/gsd-02) mein iska serving hisaab hai: FLOPs `2 × active params`, memory `total params`.

::: note
**Current as of Dec 2026** (docs/ai-facts.md S18): gpt-oss-120b: 117B total, 5.1B active parameters per token, 128 experts mein se 4 per token; MXFP4 MoE weights ke saath ek 80 GB GPU pe fit. Forward compute ≈ `2 × 5.1B ≈ 10` GFLOPs per token, par saare 117B memory mein chahiye.
:::

## Interview traps: "kya hoga?"

Pehle khud socho, phir answer.

### Trap 1: "`sqrt(d_k)` hata do, model toh seekh hi lega"

Ek candidate kehta hai: "Scale factor sirf cosmetic hai, model weights adjust kar lega."

**Answer**: Shuruaat mein hi problem hai. Bade `d_k` pe scores ka std `sqrt(d_k)` hota hai, softmax saturate hokar one-hot, aur uska gradient `p_i(δ_ij − p_j)` lagbhag zero. Wq/Wk ko signal nahi milta, toh model "adjust" karne ke liye zaroori gradient hi nahi paata. Demo mein `d_k = 512` pe 73% rows saturated thi aur gradient meter ~12 guna chhota. Scaling se variance 1 pe aata hai, `d_k` se independent.

### Trap 2: "Heads double karo, model zyada powerful"

`d_model` same rakh ke heads 32 se 64 kar diye. Parameters kitne badhe?

**Answer**: Zero. MHA ke parameters `4d²` hain; heads badhne se har head ki width `d/h` aadhi ho jaati hai. Ho sakta hai quality na badhe ya gire, kyunki bahut patle heads ka `q · k` kam expressive hai. KV cache bhi same rehta hai agar KV heads ka total width same hai; GQA mein KV heads alag knob hain.

### Trap 3: "Causal mask sirf generation ke time lagta hai"

**Answer**: Ulta. Generation mein future tokens exist hi nahi karte; mask ki asli zaroorat **training** mein hai, jahan poori sequence ek saath jaati hai aur har position ka label agla token hai. Mask hatao toh model label copy kar lega: training loss bahut kam, generation bekaar. Bonus: causal structure se hi purane tokens ke K/V cache ho paate hain.

### Trap 4: "Positional encoding hata do, attention toh context dekh hi raha hai"

**Answer**: Attention weighted sum hai, order-blind. Demo mein "dog bites man" aur "man bites dog" ka last-token output bit-for-bit same tha. Position kahin se aani chahiye: sinusoidal/learned add karke, ya RoPE se q/k rotate karke. RoPE ke saath score sirf relative gap pe depend karta hai.

### Trap 5: "Hamare model ki perplexity 8 hai, unke ki 12, hum behtar hain"

**Answer**: Tabhi jab tokenizer aur eval data same hon. Perplexity per-token hai; alag tokenizer alag number of tokens aur alag mushkil ke tokens deta hai. Per-byte metric (bits per byte) ya same benchmark pe downstream evals compare karo. Aur perplexity generation quality, instruction following ya factuality ki guarantee nahi.

### Trap 6: "FlashAttention approximate hai, isliye tez hai"

**Answer**: Galat. FlashAttention **exact** attention hai; online softmax tile-by-tile wahi result deta hai (demo mein 1e-12 tak match). Tez isliye hai ki `n × n` matrix HBM mein likhta-padhta nahi, memory traffic kam karta hai; FLOPs lagbhag utne hi hain. Approximate methods (sparse, low-rank, linear attention) alag category hain.

### Trap 7: "MoE 117B total / 5.1B active hai, toh 5.1B model jitni GPU memory"

**Answer**: Nahi. Har token alag experts chun sakta hai, toh saare experts GPU memory mein chahiye: memory **total** parameters ki. Compute (FLOPs per token) active parameters ka. Bade batch mein lagbhag saare experts padhe bhi jaate hain. MoE = sasta compute, dense-jaisi memory, plus routing aur load-balance ki complexity.

### Trap 8: "Context 2x karo, cost 4x"

**Answer**: Sirf attention ka score part quadratic hai. Projections aur FFN linear hain, aur chhote context pe woh cost ka bada hissa hain (8B-class pe 2k context pe attention term ~3%). Toh 2k se 4k karne pe compute ~2x ke kareeb hota hai; bahut lambe context pe quadratic term haavi hone lagta hai. KV cache memory context ke saath linear badhti hai, aur wahi aksar concurrency ki asli limit hai ([gsd-02](#/topic/gsd-02)).

### Trap 9: "Encoder-only model se chat bot bana lo, BERT bhi transformer hai"

**Answer**: BERT bidirectional aur masked-token objective pe trained hai; left-to-right generation uska natural kaam nahi, aur incremental decoding mein KV cache ka fayda nahi (naya token purane sab representations badal deta hai). Chat/generation ke liye decoder-only. Encoder-only ko embeddings, classification aur reranking ke liye rakho.

## Quick recap

- Shapes: `X` `n × d`; Q, K `n × d_k`; scores `n × n`; output `n × d_v`; `d_k = d / h`.
- Attention = `softmax(Q K^T / sqrt(d_k) + M) V`. Mask `-inf` softmax ke baad exact 0. Zero query = uniform attention.
- `sqrt(d_k)`: `q · k` ka variance `d_k`; bina scaling softmax saturate, gradient `p_i(δ_ij − p_j)` lagbhag zero. Scaling se variance 1, head width se independent.
- Causal mask training mein label leak rokta hai aur ek pass mein `n` examples deta hai; isi se purane tokens ke outputs naye token se nahi badalte, toh KV cache possible.
- Multi-head: `h` patle heads, alag patterns, concat + `Wo`. Parameters `4d²`, heads se independent.
- Attention order-blind hai. Sinusoidal/learned positions add hote hain; RoPE q, k ko `pos × θ_i` se rotate karta hai, score sirf gap pe depend, length same.
- Block (pre-LN): `x = x + Attn(Norm(x))`, `x = x + FFN(Norm(x))`, end mein final norm. FFN parameters ka bada hissa; SwiGLU gated, teen matrices. RMSNorm = bina mean ke LayerNorm. Post-LN ko warm-up chahiye, pre-LN stable.
- Families: encoder-only (bidirectional, masked LM, BERT), decoder-only (causal, next token, GPT), encoder-decoder (cross-attention, T5).
- Loss = next-token cross-entropy, teacher forcing (labels = inputs shifted by one), perplexity = `exp(mean CE)` = `1/p` ka geometric mean; tokenizer-dependent.
- Tiny decoder: attention info move karta hai, FFN lookup karta hai, residual stream dono ko jodta hai.
- Params ≈ `12 L d²` + embeddings; GQA + SwiGLU se modern models ~`13 d²`; 8B-class shape = 8.03B. FLOPs ≈ `2 × params` per token forward, `6 ×` training; attention term `2 L n_ctx d`.
- O(n²) sirf scores ka; fixes: MQA/GQA/MLA (KV memory), FlashAttention (exact, online softmax, IO kam), sliding window (O(n·w)).
- MoE: router top-k experts, gate weights, load-balancing loss; memory total, compute active.

::: card
@q Scaled dot-product attention ka formula aur har matrix ka shape batao.
@a `softmax(Q K^T / sqrt(d_k) + M) V`. `Q = X Wq`, `K = X Wk` dono `n × d_k`, `V = X Wv` `n × d_v`. Scores `n × n` (token i ka token j pe score), M causal mask (allowed pe 0, future pe −inf), row-wise softmax se weights jinka har row ka sum 1, output `n × d_v`. Softmax mein max subtract karte hain numerical safety ke liye.
:::

::: card
@q `sqrt(d_k)` se divide kyun karte hain?
@a Unit-variance components pe `q · k` ka variance `d_k` hota hai. Bina scaling bade `d_k` pe scores bade, softmax one-hot jaisa saturate, aur softmax gradient `p_i(δ_ij − p_j)` lagbhag zero, toh Wq/Wk seekhte nahi. `sqrt(d_k)` (standard deviation) se divide karke variance 1, head width se independent. `d_k` se divide karna over-correction hota.
:::

::: card
@q Causal mask kya karta hai aur uski zaroorat training mein kyun hai?
@a Score matrix ke upper triangle (j > i) mein −inf, toh softmax ke baad future tokens ka weight 0. Training mein poori sequence ek saath jaati hai aur position i ka label token i+1 hai; mask ke bina model label dekh ke copy kar leta. Mask se ek forward pass mein n next-token examples bina leak ke milte hain.
:::

::: card
@q Causal mask aur KV cache ka kya rishta hai?
@a Causal model mein position i ka output sirf tokens 0..i pe depend karta hai, toh naya token aane se purane tokens ke representations (har layer pe) nahi badalte. Isliye unke K aur V ek baar compute karke cache kar sakte hain; naye token ke liye sirf uski q, k, v. Bidirectional model mein naya token sab purane representations badal deta hai, toh ye cache kaam nahi karta.
:::

::: card
@q Multi-head attention kya hai aur ek bada head kyun nahi?
@a h heads, har ek ki apni `d × d_k` projections (`d_k = d/h`), apna attention pattern; outputs concat karke `Wo` se mix. Ek head ki row ek hi softmax distribution hai, toh ek token ek hi pattern se average leta hai; alag heads alag relations (coreference, nearby tokens, syntax) ek saath pakadte hain. Parameters `4d²` hi rehte hain.
:::

::: card
@q Transformer ko positional information ki zaroorat kyun hai?
@a Attention ek weighted sum hai, jo order-blind hai: tokens ka order badlo toh (positions ke bina) wahi set dikhta hai. "dog bites man" aur "man bites dog" alag nahi honge. Isliye sinusoidal ya learned position vectors embedding mein add karte hain, ya RoPE se q, k ko position ke hisaab se rotate karte hain.
:::

::: card
@q RoPE kaise kaam karta hai aur relative position kaise deta hai?
@a q aur k ke components ko pairs mein lo aur pair i ko angle `pos × θ_i` se rotate karo, `θ_i = base^(−2i/d)`. Do rotations ke beech dot product sirf angles ke farak pe depend karta hai: `(R_m q)·(R_n k) = q·(R_(n−m) k)`. Toh score sirf gap m−n pe depend karta hai. Rotation length nahi badalta, values rotate nahi hote, aur ye har layer mein q, k banne ke baad lagta hai.
:::

::: card
@q Transformer block ka (pre-LN) structure kya hai?
@a `x = x + Attention(Norm(x))`, phir `x = x + FFN(Norm(x))`. Attention tokens ke beech information move karta hai, FFN har token pe alag chalta hai. Residual add purana signal rakhta hai aur gradient highway deta hai. L blocks ke baad final norm, phir output head se logits.
:::

::: card
@q FFN kya karta hai aur SwiGLU kya hai?
@a FFN har token pe same weights ke saath chalne wala MLP hai: classic `W2 act(W1 x)` with `d_ff = 4d`, `8d²` parameters, attention ka double; model ke zyadatar parameters yahin. SwiGLU gated version hai: `W2 (Swish(W1 x) ⊙ W3 x)`, teen matrices, isliye same budget ke liye `d_ff` ~`8d/3`. Shazeer (2020) ke experiments mein GLU variants ReLU/GELU FFN se behtar.
:::

::: card
@q LayerNorm aur RMSNorm mein kya farak hai?
@a Dono ek token ke features pe normalise karte hain. LayerNorm mean subtract karke std se divide karta hai, phir gain aur bias. RMSNorm mean subtract nahi karta, sirf root mean square se divide aur gain; bias nahi. Sasta hai, aur paper ka claim hai ki re-centering zaroori nahi. Shift karne pe LayerNorm ka output same, RMSNorm ka alag.
:::

::: card
@q Pre-LN aur post-LN mein kya farak hai, aur aaj pre-LN kyun?
@a Post-LN (original): `Norm(x + f(x))`; pre-LN: `x + f(Norm(x))`. Post-LN mein initialisation pe output ke paas gradients bade hote hain, isliye learning-rate warm-up chahiye aur deep stacks nazuk. Pre-LN mein residual path saaf rehta hai, training stable, warm-up ke bina bhi chalta hai (Xiong et al., 2020). Pre-LN ko last block ke baad ek final norm chahiye.
:::

::: card
@q Encoder-only, decoder-only aur encoder-decoder mein farak batao.
@a Encoder-only (BERT): bidirectional attention, masked-token objective; classification, embeddings, reranking. Decoder-only (GPT): causal attention, next-token objective; generation, aaj ke LLMs. Encoder-decoder (T5): bidirectional encoder + causal decoder jo cross-attention se encoder ke keys/values padhta hai; translation, summarisation jaise input → output tasks.
:::

::: card
@q Teacher forcing kya hai aur exposure bias kya?
@a Training mein har position ka input sach wale pichhle tokens hain, model ke apne predictions nahi; labels inputs ko ek position shift karke. Isse saari positions parallel train hoti hain. Exposure bias: training mein model ne hamesha sahi history dekhi, generation mein use apni (kabhi galat) history pe chalna padta hai, toh ek galti aage phail sakti hai.
:::

::: card
@q Perplexity kya hai aur uski limitation kya?
@a `exp(mean next-token cross-entropy)` (nats mein), yaani sahi token ki probability ke `1/p` ka geometric mean: model effectively kitne options mein confuse hai. Uniform over V ki perplexity V. Limitation: tokenizer pe depend karta hai, toh alag tokenizers ke models compare nahi; aur ye generation quality ya factuality nahi naapta.
:::

::: card
@q Decoder-only transformer ke parameters kaise count karte ho?
@a Per block attention `4d²` (Wq, Wk, Wv, Wo) + FFN `8d²` (d_ff = 4d) = `12d²`; total `12 L d²` + embeddings `V × d` (+ ek aur `V × d` agar output head untied). Norms negligible. GQA attention ko ~`2.5d²` aur SwiGLU (d_ff 3.5d) FFN ko `10.5d²` karta hai; 8B-class shape (32 layers, d 4096, vocab ~128K) pe total ~8.03B.
:::

::: card
@q Ek token ke forward pass aur training ke FLOPs roughly kitne?
@a Forward ≈ 2 FLOPs per parameter per token (multiply + add), toh 8B pe ~16 GFLOPs, 70B pe ~141. Training ≈ 6 × parameters per token (backward forward ka ~2x). Lambe context pe Kaplan ka attention term `2 × L × n_ctx × d` jodo: 8B pe 32k context pe ye 2N ka ~half hai. MoE mein active parameters gino.
:::

::: card
@q FlashAttention kya karta hai? Kya ye FLOPs kam karta hai?
@a Ye IO-aware exact attention hai: Q, K, V ke tiles on-chip SRAM mein laata hai, online softmax (running max, running sum, rescale) se tile-by-tile output banata hai, aur `n × n` score matrix HBM mein kabhi nahi likhta. Memory O(n), HBM traffic bahut kam, isliye tez. Result exact hai aur FLOPs lagbhag utne hi; fayda memory traffic ka hai.
:::

::: card
@q MQA, GQA aur sliding-window attention kya bachate hain?
@a MQA: saare query heads ek K/V head share karte hain; GQA: query heads ke groups ek K/V head share karte hain. Dono KV cache aur decode ki memory traffic `h / kvHeads` guna kam karte hain, query heads aur attention FLOPs same. Sliding window: har token sirf pichhle w tokens dekhta hai, compute O(n·w) aur KV cache sirf pichhle w tokens ka; layers stack karke door ki info phir bhi pahunchti hai.
:::

::: card
@q Mixture of experts kaise kaam karta hai aur trade-off kya hai?
@a FFN ki jagah E experts; router (linear layer) har token ke liye top-k experts chunta hai, unke outputs gate weights se jodte hain. Compute active parameters ka (top-k), memory saare experts ki. Problems: load imbalance (auxiliary load-balancing loss, capacity limits), routing aur all-to-all communication ki complexity. Dense jitna compute, bade model jitni capacity.
:::

::: quiz
@q `d_k = 256` pe `q` aur `k` ke components roughly independent, mean 0, variance 1 hain. Scaling ke bina `q · k` ka standard deviation roughly kitna hoga?
@options
- 16
- 256
- 1
- 128
@answer 1
@explain Variance har term ka 1, `d_k` terms jud ke variance 256, standard deviation `sqrt(256) = 16`. Isi liye `sqrt(d_k)` se divide karte hain: scaled scores ka std 1. 256 variance hai, std nahi; 1 scaling ke baad ka std hai.
:::

::: quiz
@q Ek decoder model ka training loss bahut kam aa raha hai par generation bekaar hai. Code mein pata chala ki causal mask laga hi nahi tha. Sabse sahi explanation kya hai?
@options
- Mask ke bina softmax ka sum 1 nahi hota
- Mask ke bina attention O(n²) se O(n³) ho jaata hai
- Har position agla token (apna label) attention se dekh kar copy kar raha tha, toh loss jhootha kam tha
- Mask ke bina KV cache bada ho jaata hai par output sahi rehta hai
@answer 3
@explain Teacher forcing mein position i ka label token i+1 hai. Mask ke bina woh token attention mein dikh jaata hai aur model copy karna seekh leta hai. Generation mein future token hota hi nahi, toh model fail. Softmax ka sum mask ke bina bhi 1 hai, aur complexity nahi badalti.
:::

::: quiz
@q `d_model = 1024` pe multi-head attention ke heads 8 se 16 kar diye (d_model same). Attention ke projection parameters (Wq, Wk, Wv, Wo) ka kya hua?
@options
- Double ho gaye
- Same rahe: `4 × 1024²`, har head patla ho gaya
- Aadhe ho gaye
- Har head ke liye `4 × 1024²` alag, toh 16 guna
@answer 2
@explain Har head ki width `d/h` hai: 16 heads pe 64. Saare heads milke wahi `d × d` matrices bante hain, toh total `4d²` heads se independent. Heads badhana capacity ka knob nahi, representation ko alag subspaces mein baantne ka knob hai.
:::

::: quiz
@q RoPE ke saath query position 10 aur key position 7 ka score, query position 103 aur key position 100 ke score se kaisa hoga (same q, k content)?
@options
- Alag, kyunki absolute positions alag hain
- Zero, kyunki positions door hain
- Sirf tab same jab positions training ki max length ke andar hon
- Same, kyunki RoPE ke baad score sirf gap (3) pe depend karta hai
@answer 4
@explain `(R_m q)·(R_n k) = q·(R_(n−m) k)`: rotations ke farak ka angle hi bachta hai. Dono cases mein gap 3, toh score same (demo mein gap 2 pe 2/0, 5/3, 40/38 teeno −0.6295). Length bhi rotation se nahi badalti.
:::

::: quiz
@q Ek vector `[1, 2, 3, 4]` ko `[11, 12, 13, 14]` (sab +10) se badla. LayerNorm aur RMSNorm (gain 1, bias 0) ke outputs mein kya hoga?
@options
- LayerNorm ka output same rahega, RMSNorm ka badlega
- Dono same rahenge
- Dono badlenge
- RMSNorm ka output same rahega, LayerNorm ka badlega
@answer 1
@explain LayerNorm pehle mean subtract karta hai, toh constant shift gayab. RMSNorm mean subtract nahi karta, sirf root mean square se divide karta hai, toh shift output badal deta hai (demo mein `[12..18]` ka RMSNorm alag tha). Scaling dono ke liye invariant hai, shift sirf LayerNorm ke liye.
:::

::: quiz
@q Ek language model ka 5 positions pe sahi token ko diya probability: 0.5, 0.5, 0.5, 0.5, 0.5. Perplexity kitni hai?
@options
- 0.5
- 2.5
- 0.69
- 2
@answer 4
@explain Har position ka loss `−ln 0.5 = 0.693`, mean bhi 0.693, perplexity `exp(0.693) = 2`. Ya seedha: `1/p` ka geometric mean = 2. Model effectively har step pe 2 options ke beech confuse hai. 0.69 loss hai, perplexity nahi.
:::

::: quiz
@q Decoder-only model: `L = 24`, `d = 2048`, classic FFN (`d_ff = 4d`), MHA (no GQA), vocabulary 50,000, tied embeddings. Parameters roughly kitne?
@options
- ~0.6B
- ~1.3B
- ~2.4B
- ~12B
@answer 2
@explain Blocks: `12 × 24 × 2048² = 12 × 24 × 4.19M ≈ 1.21B`. Embeddings (tied, ek hi table): `50,000 × 2048 ≈ 0.10B`. Total ~1.31B. Norms negligible. 0.6B sirf aadha block count hai, 12B mein `L d²` ki jagah galat scale.
:::

::: quiz
@q FlashAttention ke baare mein kaunsa statement sahi hai?
@options
- Ye attention ko approximate karta hai, isliye tez hai
- Ye FLOPs ko O(n²) se O(n) kar deta hai
- Ye exact attention deta hai; `n × n` matrix HBM mein nahi likhta, tiles aur online softmax se memory traffic kam karta hai
- Ye sirf inference mein kaam karta hai, training mein nahi
@answer 3
@explain FlashAttention IO-aware exact attention hai: online softmax (running max aur sum, rescale) se result bilkul full softmax jaisa. FLOPs lagbhag same, memory O(n) aur HBM reads/writes bahut kam; attention memory-bound hai isliye tez. Training aur inference dono mein use hota hai.
:::

::: quiz
@q Ek MoE model mein 64 experts hain, top-2 routing, har expert 200M parameters ka (ek layer). Us layer ke liye kya sahi hai?
@options
- Memory mein 400M, compute 12.8B ke hisaab se
- Memory aur compute dono 400M ke hisaab se
- Memory aur compute dono 12.8B ke hisaab se
- Memory mein saare 12.8B chahiye, par ek token ka compute sirf ~400M parameters ka
@answer 4
@explain Har token alag experts chun sakta hai, toh saare 64 × 200M = 12.8B memory mein. Ek token sirf top-2 experts se guzarta hai: 400M parameters ka compute. MoE = memory total ki, compute active ki.
:::

::: quiz
@q 8B-class dense model pe context 2k se 4k tokens kiya. Per-token forward compute roughly kitna badhega?
@options
- Thoda sa: 2k pe attention term sirf ~3% tha, toh per-token compute kuch percent badhega
- 4 guna, kyunki attention quadratic hai
- 2 guna, kyunki context double hua
- Bilkul nahi, kyunki FLOPs sirf parameters pe depend karte hain
@answer 1
@explain Per token forward ≈ `2N + 2 L n_ctx d`. 8B-class pe 2k context pe doosra term ~3.3% tha, 4k pe ~6.7%; toh per-token compute ~3% badhta hai. Poori sequence ka compute ~2x (tokens double) plus ye thoda sa extra. Quadratic term bahut lambe context pe haavi hota hai, 2k–4k pe nahi.
:::
