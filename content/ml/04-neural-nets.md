# Neural nets: gradient descent and backprop

[ml-03](#/topic/ml-03) ke classic models mein ya toh features humne haath se banaye (linear, logistic) ya model ne if-else seekhe (trees). Neural network ek alag raasta hai: **simple units ki layers** jo khud hi useful features seekh leti hain, aur poora system ek hi tareeke se train hota hai: loss ka gradient nikalo (**backprop**) aur weights ko thoda ulti disha mein khiskao (**gradient descent**). LLM se lekar recommendation ke two-tower model tak, sab isi engine pe chalte hain. Interview mein ye chapter teen roop mein aata hai: "backprop samjhao / 2-layer net ka gradient haath se nikalo", "ek chhota MLP scratch se likho", aur "loss NaN ho gaya / training nahi seekh rahi, kyun?" (learning rate, init, vanishing gradients, normalization).

Plan: neuron aur perceptron, non-linearity kyun, activations aur unke gradients, loss functions (softmax + cross-entropy ka `p − y`), gradient descent aur learning rate, batch vs mini-batch vs SGD, **backprop haath se** numbers ke saath, phir scratch se ek MLP jo XOR seekhta hai aur **numerical gradient check** se apna backprop verify karta hai, optimizers (momentum, RMSProp, Adam, AdamW), initialization, vanishing/exploding gradients, residual connections, batch norm vs layer norm, dropout, weight decay, aur training at scale. Transformer ke andar ka maal [ml-05](#/topic/ml-05) mein; fine-tuning aur LoRA [aie-22](#/topic/aie-22) mein. Regularization aur overfitting ka basic [ml-01](#/topic/ml-01) mein hai. Saare demos plain JDK hain, fixed seed aur `StrictMath` ke saath, toh output har machine pe same.

## Neuron aur perceptron

Ek **neuron** wahi karta hai jo logistic regression karta tha ([ml-03](#/topic/ml-03)): inputs ka weighted sum, bias, aur phir ek **activation** function:

```
z = w₁x₁ + w₂x₂ + ... + wₙxₙ + b = w·x + b
a = f(z)
```

Sabse purana roop **perceptron** hai: `f` ek step function (`z > 0` toh 1, warna 0), aur learning rule bahut seedha: galti hui toh `w ← w + lr·(y − out)·x`. Agar data ek seedhi line se alag ho sakta hai (**linearly separable**), toh perceptron guaranteed converge karta hai. Agar nahi, toh kabhi nahi. Classic example XOR hai: `(0,1)` aur `(1,0)` pe 1, `(0,0)` aur `(1,1)` pe 0. Koi ek seedhi line in chaar points ko sahi nahi baant sakti.

```java run
import java.util.*;

public class Main {
    // Rosenblatt perceptron: output = step(w.x + b); on a mistake, w += lr * (y - out) * x
    static void perceptron(String name, int[][] x, int[] y, int maxEpochs) {
        double w1 = 0, w2 = 0, b = 0, lr = 1;
        for (int epoch = 1; epoch <= maxEpochs; epoch++) {
            int mistakes = 0;
            for (int i = 0; i < x.length; i++) {
                int out = w1 * x[i][0] + w2 * x[i][1] + b > 0 ? 1 : 0;
                int err = y[i] - out;
                if (err != 0) {
                    mistakes++;
                    w1 += lr * err * x[i][0];
                    w2 += lr * err * x[i][1];
                    b += lr * err;
                }
            }
            if (mistakes == 0) {
                System.out.printf(Locale.ROOT, "%s: converged in epoch %d, w = [%.0f, %.0f], b = %.0f%n", name, epoch, w1, w2, b);
                return;
            }
            if (epoch == maxEpochs)
                System.out.printf(Locale.ROOT, "%s: still %d mistakes per epoch after %d epochs, w = [%.0f, %.0f], b = %.0f%n",
                        name, mistakes, maxEpochs, w1, w2, b);
        }
    }

    static double[][] matmul(double[][] a, double[][] b) {
        double[][] c = new double[a.length][b[0].length];
        for (int i = 0; i < a.length; i++)
            for (int j = 0; j < b[0].length; j++)
                for (int k = 0; k < b.length; k++) c[i][j] += a[i][k] * b[k][j];
        return c;
    }

    public static void main(String[] args) {
        int[][] x = {{0, 0}, {0, 1}, {1, 0}, {1, 1}};
        perceptron("AND", x, new int[] {0, 0, 0, 1}, 100);
        perceptron("OR ", x, new int[] {0, 1, 1, 1}, 100);
        perceptron("XOR", x, new int[] {0, 1, 1, 0}, 100);

        // Two linear layers without an activation collapse into one linear layer: W2 (W1 x) = (W2 W1) x
        double[][] w1 = {{1, -2}, {3, 0.5}};
        double[][] w2 = {{2, 1}};
        double[][] in = {{1}, {2}};
        System.out.println();
        System.out.println("two layers : " + matmul(w2, matmul(w1, in))[0][0]);
        double[][] merged = matmul(w2, w1);
        System.out.println("one layer W2*W1 = " + Arrays.toString(merged[0]) + " gives " + matmul(merged, in)[0][0]);

        // Put a ReLU between them and the collapse is gone
        double[][] h = matmul(w1, in);
        for (double[] r : h) r[0] = Math.max(0, r[0]);
        System.out.println("with ReLU  : " + matmul(w2, h)[0][0] + " (hidden after ReLU = [" + h[0][0] + ", " + h[1][0] + "])");
    }
}
```

```output
AND: converged in epoch 6, w = [2, 1], b = -2
OR : converged in epoch 4, w = [1, 1], b = 0
XOR: still 4 mistakes per epoch after 100 epochs, w = [-1, 0], b = 1

two layers : -2.0
one layer W2*W1 = [5.0, -3.5] gives -2.0
with ReLU  : 4.0 (hidden after ReLU = [0.0, 4.0])
```

- AND 6 epochs mein seekh gaya (`w = [2, 1], b = −2`: dono 1 hon tabhi `z > 0`), OR 4 mein.
- XOR pe 100 epochs ke baad bhi har epoch mein 4 galtiyan. Weights ghoomte rehte hain, kabhi settle nahi hote. Ye perceptron ka bug nahi, ek linear model ki seema hai.

### Non-linearity kyun zaroori hai

Toh ek ki jagah do layers lagao? Program ka doosra hissa dikhata hai ki **activation ke bina do linear layers ek hi linear layer hain**: `W₂(W₁x) = (W₂W₁)x`. Dono tareekon se −2.0 aaya, aur `W₂W₁ = [5.0, −3.5]` ek single layer hai. Sau layers bhi laga do, bina non-linearity ke sab ek matrix mein collapse ho jaati hain, aur XOR phir bhi nahi seekh paoge.

Beech mein ek ReLU (`max(0, z)`) daalte hi hidden layer `[−3, 4]` se `[0, 4]` ho gayi aur output 4.0 aaya: ab ye ek linear function nahi raha. Non-linear activation hi hai jo layers ko "stack" karne ka matlab deta hai: pehli layer input ko naye features mein mod deti hai, agli layer un features pe kaam karti hai. Isi wajah se ek hidden layer wala network bhi (kaafi units ke saath) koi bhi continuous function approximate kar sakta hai (**universal approximation**); practice mein **deep** (kai layers) networks kam parameters mein zyada seekhte hain.

## MLP: layers ka dher

**Multi-layer perceptron (MLP)** = fully connected layers ek ke baad ek. Shapes yaad rakhna interview mein bahut kaam aata hai:

```
input x:        [d_in]
layer 1:  h = f(W₁ x + b₁)      W₁: [d_hidden × d_in],  b₁: [d_hidden]
layer 2:  ŷ = g(W₂ h + b₂)      W₂: [d_out × d_hidden], b₂: [d_out]
parameters = d_hidden·d_in + d_hidden + d_out·d_hidden + d_out
```

2 inputs, 4 hidden units, 1 output: `4·2 + 4 + 1·4 + 1 = 17` parameters (aage ke XOR demo mein yahi 17 hain). Batch mein ek saath `B` examples ho toh `X` ka shape `[B × d_in]` aur har layer ek matrix multiplication hai: GPUs isi ke liye bane hain.

Aakhri layer ka activation `g` kaam pe depend karta hai: regression mein kuch nahi (identity), binary classification mein sigmoid, multi-class mein softmax. Hidden layers mein aaj kal ReLU ya GELU.

## Activations aur unke gradients

Training mein har activation ka **derivative** bhi chahiye, kyunki backprop har layer pe `f'(z)` se multiply karta hai. Chaar common activations:

| Activation | Formula | Derivative | Range |
|---|---|---|---|
| Sigmoid | `σ(z) = 1/(1 + e^(−z))` | `σ(z)(1 − σ(z))`, max 0.25 | (0, 1) |
| Tanh | `tanh(z)` | `1 − tanh²(z)`, max 1 | (−1, 1) |
| ReLU | `max(0, z)` | 1 agar `z > 0`, warna 0 | [0, ∞) |
| GELU | `z · Φ(z)` (Φ = normal CDF) | smooth, chhote negatives pe thoda negative | lagbhag (−0.17, ∞) |

```java run
import java.util.*;
import java.util.function.DoubleUnaryOperator;

public class Main {
    static double sigmoid(double x) { return 1 / (1 + StrictMath.exp(-x)); }
    static double tanh(double x) { return StrictMath.tanh(x); }
    static double relu(double x) { return Math.max(0, x); }
    // GELU, tanh approximation (the exact form is x * Phi(x), Phi = standard normal CDF)
    static double gelu(double x) {
        return 0.5 * x * (1 + StrictMath.tanh(StrictMath.sqrt(2 / Math.PI) * (x + 0.044715 * x * x * x)));
    }

    // Analytic gradients
    static double dSigmoid(double x) { double s = sigmoid(x); return s * (1 - s); }
    static double dTanh(double x) { double t = tanh(x); return 1 - t * t; }
    static double dRelu(double x) { return x > 0 ? 1 : 0; }            // at exactly 0 we pick 0, a convention
    static double numeric(DoubleUnaryOperator f, double x) {           // central difference
        double h = 1e-5;
        return (f.applyAsDouble(x + h) - f.applyAsDouble(x - h)) / (2 * h);
    }

    public static void main(String[] args) {
        double[] xs = {-4, -2, -1, 0, 1, 2, 4};
        System.out.println("   x | sigmoid  d/dx   |  tanh    d/dx   | relu d/dx |  gelu    d/dx");
        for (double x : xs) {
            System.out.printf(Locale.ROOT, "%4.0f | %.4f  %.4f | %7.4f  %.4f | %4.0f  %2.0f   | %7.4f  %7.4f%n",
                    x, sigmoid(x), dSigmoid(x), tanh(x), dTanh(x), relu(x), dRelu(x), gelu(x), numeric(Main::gelu, x));
        }
        System.out.printf(Locale.ROOT, "%nnumeric check of the sigmoid gradient at x = 1: %.4f%n", numeric(Main::sigmoid, 1));

        // Backprop multiplies one local gradient per layer. Sigmoid's is at most 0.25.
        System.out.println();
        for (int layers : new int[] {5, 10, 20})
            System.out.printf(Locale.ROOT, "best case through %2d sigmoid layers: 0.25^%d = %.3e%n", layers, layers, StrictMath.pow(0.25, layers));
    }
}
```

```output
   x | sigmoid  d/dx   |  tanh    d/dx   | relu d/dx |  gelu    d/dx
  -4 | 0.0180  0.0177 | -0.9993  0.0013 |    0   0   | -0.0001  -0.0003
  -2 | 0.1192  0.1050 | -0.9640  0.0707 |    0   0   | -0.0454  -0.0861
  -1 | 0.2689  0.1966 | -0.7616  0.4200 |    0   0   | -0.1588  -0.0830
   0 | 0.5000  0.2500 |  0.0000  1.0000 |    0   0   |  0.0000   0.5000
   1 | 0.7311  0.1966 |  0.7616  0.4200 |    1   1   |  0.8412   1.0830
   2 | 0.8808  0.1050 |  0.9640  0.0707 |    2   1   |  1.9546   1.0861
   4 | 0.9820  0.0177 |  0.9993  0.0013 |    4   1   |  3.9999   1.0003

numeric check of the sigmoid gradient at x = 1: 0.1966

best case through  5 sigmoid layers: 0.25^5 = 9.766e-04
best case through 10 sigmoid layers: 0.25^10 = 9.537e-07
best case through 20 sigmoid layers: 0.25^20 = 9.095e-13
```

Kya dikha:

- **Sigmoid** ka derivative `z = 0` pe sabse zyada **0.25** hai, aur `|z| = 4` pe 0.0177. Saturation: input bada ho toh gradient lagbhag zero. Tanh zero-centred hai aur uska max gradient 1 hai, isliye hidden layers mein sigmoid se behtar tha, par woh bhi `|z| = 4` pe 0.0013 pe saturate ho jaata hai.
- **Vanishing gradient** ka seedha hisaab: backprop har layer pe ek local derivative se multiply karta hai. Sigmoid ka best case bhi 0.25 hai, toh 10 layers ke baad `0.25¹⁰ ≈ 9.5 × 10⁻⁷`. Shuru ki layers ko lagbhag koi signal nahi pahunchta. Isi wajah se deep networks sigmoid se train nahi hote the.
- **ReLU** positive side pe gradient exactly 1, toh signal bina ghate guzarta hai; sasta bhi hai (ek comparison). Kamzori: negative side pe gradient 0. Agar kisi unit ka `z` har input pe negative ho jaaye (bada learning rate, buri init), toh woh kabhi update nahi hota: **dead ReLU**. Leaky ReLU (`0.01z` negative side pe) iska ek ilaaj hai.
- **GELU** ReLU ka smooth roop hai: bade positive pe lagbhag `z` (4 pe 3.9999), bade negative pe lagbhag 0, aur beech mein smooth curve (−1 pe −0.1588). Transformers (BERT, GPT family) mein standard; aaj ke LLMs aksar SwiGLU jaisa gated variant use karte hain ([ml-05](#/topic/ml-05)). Demo mein GELU ka tanh-approximation hai (exact form mein Φ ke liye `erf` chahiye, jo JDK mein nahi hai); dono teen decimal tak lagbhag same hain.
- Sigmoid ka analytic gradient 1 pe 0.1966 aur central-difference numeric bhi 0.1966. Yahi "numeric vs analytic" trick aage poore network pe lagegi.

## Loss functions

Loss batata hai model kitna galat hai; training ka poora kaam isko kam karna hai.

| Kaam | Output layer | Loss | Gradient wrt output score |
|---|---|---|---|
| Regression | Identity | MSE `(ŷ − y)²` (ya MAE/Huber) | `2(ŷ − y)` |
| Binary classification | Sigmoid | Binary cross-entropy (log loss) | `p − y` |
| Multi-class | Softmax | Cross-entropy `−ln p_true` | `p − y` (y one-hot) |

### Softmax + cross-entropy: wahi `p − y`

Softmax scores (**logits**) ko probabilities mein badalta hai: `pₖ = e^(zₖ) / Σⱼ e^(zⱼ)`. Cross-entropy sirf sahi class ki probability dekhta hai: `L = −ln p_true`. Dono ko saath differentiate karo toh har logit ka gradient bahut saaf nikalta hai: `∂L/∂zₖ = pₖ − yₖ`. Sahi class ke liye `p − 1` (negative, toh uska logit badhao), baaki sab ke liye `p` (positive, toh ghatao).

```java run
import java.util.*;

public class Main {
    static String v(double[] a) {
        StringJoiner j = new StringJoiner(", ", "[", "]");
        for (double x : a) j.add(String.format(Locale.ROOT, "%.4f", x));
        return j.toString();
    }

    static double[] softmaxNaive(double[] z) {
        double[] e = new double[z.length];
        double sum = 0;
        for (int i = 0; i < z.length; i++) { e[i] = StrictMath.exp(z[i]); sum += e[i]; }
        for (int i = 0; i < z.length; i++) e[i] /= sum;
        return e;
    }

    // Stable softmax: subtract the max logit first (the result is mathematically the same)
    static double[] softmax(double[] z) {
        double m = Arrays.stream(z).max().orElseThrow();
        double[] shifted = new double[z.length];
        for (int i = 0; i < z.length; i++) shifted[i] = z[i] - m;
        return softmaxNaive(shifted);
    }

    static double crossEntropy(double[] logits, int target) { return -StrictMath.log(softmax(logits)[target]); }

    public static void main(String[] args) {
        double[] logits = {2.0, 1.0, 0.1};        // scores for classes cat, dog, bird
        int target = 0;                            // the true class is cat
        double[] p = softmax(logits);
        System.out.println("logits      = " + v(logits));
        System.out.println("softmax p   = " + v(p) + "  (sums to 1)");
        System.out.printf(Locale.ROOT, "CE loss     = -ln(p[cat]) = %.4f%n", crossEntropy(logits, target));

        // Gradient of CE wrt logits is simply p - y (y = one-hot of the target)
        double[] analytic = p.clone();
        analytic[target] -= 1;
        double[] numeric = new double[logits.length];
        double h = 1e-5;
        for (int i = 0; i < logits.length; i++) {
            double[] up = logits.clone(), down = logits.clone();
            up[i] += h; down[i] -= h;
            numeric[i] = (crossEntropy(up, target) - crossEntropy(down, target)) / (2 * h);
        }
        System.out.println("p - y       = " + v(analytic));
        System.out.println("numeric     = " + v(numeric));

        // Confident and wrong is punished hard; confident and right costs almost nothing
        System.out.println();
        for (double q : new double[] {0.9, 0.5, 0.1, 0.01})
            System.out.printf(Locale.ROOT, "p(true class) = %.2f -> loss %.4f%n", q, -StrictMath.log(q));

        // Why the max trick matters
        double[] big = {1000, 999, 998};
        System.out.println();
        System.out.println("naive softmax of [1000, 999, 998]  = " + Arrays.toString(softmaxNaive(big)));
        System.out.println("stable softmax of [1000, 999, 998] = " + v(softmax(big)));
    }
}
```

```output
logits      = [2.0000, 1.0000, 0.1000]
softmax p   = [0.6590, 0.2424, 0.0986]  (sums to 1)
CE loss     = -ln(p[cat]) = 0.4170
p - y       = [-0.3410, 0.2424, 0.0986]
numeric     = [-0.3410, 0.2424, 0.0986]

p(true class) = 0.90 -> loss 0.1054
p(true class) = 0.50 -> loss 0.6931
p(true class) = 0.10 -> loss 2.3026
p(true class) = 0.01 -> loss 4.6052

naive softmax of [1000, 999, 998]  = [NaN, NaN, NaN]
stable softmax of [1000, 999, 998] = [0.6652, 0.2447, 0.0900]
```

- Logits `[2.0, 1.0, 0.1]` → probabilities `[0.6590, 0.2424, 0.0986]`. Sahi class "cat" hai, toh loss `−ln 0.6590 = 0.4170`.
- Gradient `p − y = [−0.3410, 0.2424, 0.0986]`, aur numerical gradient (har logit ko `±1e−5` hila ke) bilkul same. Formula sahi hai.
- Loss ka shape: sahi class ko 0.9 diya toh 0.1054, 0.5 pe 0.6931, 0.1 pe 2.3026, 0.01 pe 4.6052. **Confident aur galat** sabse mehenga. Isi wajah se cross-entropy pe train hue models "galat par confident" hone se bachte hain, aur `ln(number of classes)` ek random model ka starting loss hai (binary mein `ln 2 = 0.6931`, jo tumne [ml-03](#/topic/ml-03) mein dekha). Training ke pehle step pe loss isse bahut alag ho toh init ya labels mein kuch gadbad hai.
- **Stability**: `e^1000` double mein overflow (Infinity) hai, toh naive softmax `[NaN, NaN, NaN]` deta hai. Sabse bada logit ghata do (`z − max`): maths same, numbers safe, `[0.6652, 0.2447, 0.0900]`. Libraries isi wajah se softmax aur log ko ek saath (`log_softmax`, "loss with logits") compute karti hain; tum bhi khud likho toh yahi karo.

::: interview
"Softmax ke saath cross-entropy ka gradient kya hai, aur ise kyun pasand karte hain?" Strong answer: "Logits pe gradient seedha `p − y` hai: predicted probability minus one-hot label. Softmax ka Jacobian aur log ka derivative cancel ho jaate hain. Fayde: gradient bounded hai (−1 se 1), saturate nahi hota jab model confidently galat ho (MSE + sigmoid mein ho jaata), aur compute sasta hai. Implementation mein logits pe max subtract karke softmax, ya log-softmax + NLL, warna overflow se NaN."
:::

## Gradient descent aur learning rate

Gradient `∇L` woh direction hai jismein loss sabse tez **badhta** hai. Toh ulta chalo:

```
θ ← θ − lr · ∇L(θ)
```

`lr` (learning rate) sabse important hyperparameter hai. Ek parabola `L(w) = (w − 3)²` pe dekho, jiska minimum `w = 3` pe hai aur gradient `2(w − 3)`:

```java run
import java.util.*;

public class Main {
    static String f(double x) { return String.format(Locale.ROOT, "%.4f", x); }

    public static void main(String[] args) {
        // Part 1: loss(w) = (w - 3)^2, gradient = 2 (w - 3), start at w = 0
        System.out.println("loss(w) = (w - 3)^2, start w = 0");
        System.out.println("   lr  | after 1    after 2    after 3    after 10   after 50");
        for (double lr : new double[] {0.01, 0.1, 0.5, 0.9, 1.1}) {
            double w = 0;
            StringBuilder sb = new StringBuilder();
            for (int step = 1; step <= 50; step++) {
                w -= lr * 2 * (w - 3);
                if (step == 1 || step == 2 || step == 3 || step == 10 || step == 50) sb.append(String.format(Locale.ROOT, " %10.4f", w));
            }
            System.out.printf(Locale.ROOT, "  %.2f |%s%n", lr, sb);
        }

        // Part 2: same model (y ~ w*x + b), same 5 epochs, three batch sizes
        double[] x = {-1.5, -1.2, -0.9, -0.6, -0.3, 0.0, 0.3, 0.6, 0.9, 1.2, 1.5, 1.8};
        double[] y = new double[x.length];
        Random noise = new Random(42);
        for (int i = 0; i < x.length; i++) y[i] = 2 * x[i] + 1 + 0.3 * noise.nextGaussian();   // true w = 2, b = 1

        System.out.println();
        System.out.println("12 rows, 5 epochs, lr 0.1:");
        for (int batch : new int[] {12, 4, 1}) {
            Random rnd = new Random(42);
            double w = 0, b = 0;
            int steps = 0;
            List<Integer> order = new ArrayList<>();
            for (int i = 0; i < x.length; i++) order.add(i);
            for (int epoch = 1; epoch <= 5; epoch++) {
                Collections.shuffle(order, rnd);                         // new order every epoch
                for (int start = 0; start < x.length; start += batch) {
                    double dw = 0, db = 0;
                    int end = Math.min(start + batch, x.length);
                    for (int k = start; k < end; k++) {
                        int i = order.get(k);
                        double err = w * x[i] + b - y[i];
                        dw += 2 * err * x[i] / (end - start);
                        db += 2 * err / (end - start);
                    }
                    w -= 0.1 * dw;
                    b -= 0.1 * db;
                    steps++;
                }
            }
            double mse = 0;
            for (int i = 0; i < x.length; i++) mse += (w * x[i] + b - y[i]) * (w * x[i] + b - y[i]) / x.length;
            String name = batch == x.length ? "full batch" : batch == 1 ? "SGD (batch 1)" : "mini-batch " + batch;
            System.out.printf("  %-14s steps %2d  w = %s  b = %s  MSE = %s%n", name, steps, f(w), f(b), f(mse));
        }
    }
}
```

```output
loss(w) = (w - 3)^2, start w = 0
   lr  | after 1    after 2    after 3    after 10   after 50
  0.01 |     0.0600     0.1188     0.1764     0.5488     1.9075
  0.10 |     0.6000     1.0800     1.4640     2.6779     3.0000
  0.50 |     3.0000     3.0000     3.0000     3.0000     3.0000
  0.90 |     5.4000     1.0800     4.5360     2.6779     3.0000
  1.10 |     6.6000    -1.3200     8.1840   -15.5752 -27298.3145

12 rows, 5 epochs, lr 0.1:
  full batch     steps  5  w = 1.4703  b = 0.7975  MSE = 0.4690
  mini-batch 4   steps 15  w = 1.9438  b = 1.0082  MSE = 0.0811
  SGD (batch 1)  steps 60  w = 1.9323  b = 1.0728  MSE = 0.0842
```

Pehla table:

- **lr 0.01**: 50 steps ke baad bhi `w = 1.9075`. Sahi disha, par rengta hua. Bahut chhota lr = bahut lamba training (ya budget khatam).
- **lr 0.1**: 50 steps mein 3.0000. Achha.
- **lr 0.5**: ek hi step mein 3.0000. Is parabola ka curvature 2 hai, aur `lr = 1/curvature` exactly minimum pe kood jaata hai. Asli networks mein curvature har direction mein alag hai, toh aisa jaadu nahi hota.
- **lr 0.9**: `5.4 → 1.08 → 4.536 → ...`: har step minimum ke **paar** chala jaata hai (oscillation), phir bhi dheere-dheere andar aata hai.
- **lr 1.1**: `6.6 → −1.32 → 8.184 → ... → −27298`: har step pichhle se bada overshoot, **divergence**. Neural net mein ye "loss achanak NaN ho gaya" ki shakal mein dikhta hai.

Rule: quadratic pe `lr < 2/curvature` stable hai. Neural net ka loss bahut saari directions mein alag curvature wala hai; sabse steep direction lr ki upper limit tay karti hai, aur sabse flat direction speed. Isi ki wajah se feature scaling ([ml-03](#/topic/ml-03)) aur adaptive optimizers (aage) madad karte hain.

### Batch vs mini-batch vs SGD

Gradient kitne examples pe nikalte ho:

- **Full batch (batch GD)**: har step pe poora dataset. Gradient exact aur smooth, par ek step mehenga, aur bada data memory mein nahi aata.
- **SGD (batch 1)**: har step ek example. Bahut saste, bahut noisy steps.
- **Mini-batch** (32–4096 jaise): beech ka raasta, aur GPU ki parallelism ka poora fayda. Practice mein "SGD" bolte hain toh aksar mini-batch SGD ka matlab hota hai.

Demo ka doosra table: same 12 rows, same 5 epochs, same lr 0.1. Full batch ne sirf 5 steps liye aur MSE 0.4690 pe tha (abhi aadhe raaste pe); mini-batch 4 ne 15 steps mein 0.0811; batch 1 ne 60 steps mein 0.0842. **Per epoch** chhote batches zyada updates karte hain, isliye jaldi aage badhte hain. Noise ka bhi ek side benefit hai: sharp, buri jagahon se nikalne mein madad. Kharcha: noisy gradient ke liye lr chhota rakhna padta hai, aur batch 1 GPU ko bekaar baithaata hai. Har epoch pe data **shuffle** karo (demo `Collections.shuffle` karta hai), warna har epoch same order mein same bias.

### Epochs, batches, steps: vocabulary

| Shabd | Matlab |
|---|---|
| Batch size `B` | Ek gradient step mein kitne examples |
| Step / iteration | Ek baar weights update (ek mini-batch) |
| Epoch | Poore training data ka ek chakkar |
| Steps per epoch | `ceil(N / B)` |

Example: 10,000 rows, batch 32: `ceil(10000/32) = 313` steps per epoch, 10 epochs = 3,130 steps. **Gradient accumulation**: GPU mein 32 hi aate hain par effective batch 128 chahiye, toh 4 mini-batches ke gradients jodo, phir ek update: `ceil(10000/128) = 79` updates per epoch. LLM pretraining mein "epochs" ki jagah "tokens" aur "steps" bolte hain, kyunki data itna bada hai ki aksar ek epoch bhi poora nahi hota. Learning rate schedules (warmup, decay) bhi steps mein likhe jaate hain.

## Backprop haath se: ek 2-layer net

**Backpropagation** = chain rule, smart order mein. Forward pass mein har intermediate value yaad rakho; backward pass mein loss se shuru karke har layer ka gradient us layer ke **local derivative** aur upar se aaye gradient ke product se nikalo. Har parameter ka gradient ek hi backward pass mein mil jaata hai (cost forward pass ke lagbhag 2 guna), har parameter ke liye alag-alag nahi.

Network: 2 inputs → 2 hidden (sigmoid) → 1 output (sigmoid), binary cross-entropy. Numbers:

```
x  = [1.0, 0.5],  y = 1
W1 = [[0.5, -0.3],      b1 = [0.1, -0.1]      (row j = hidden unit j)
      [0.2,  0.8]]
W2 = [0.7, -0.4],       b2 = 0.05
```

**Forward** (pehle khud pencil se karke dekho):

1. `z1[0] = 0.5·1.0 + (−0.3)·0.5 + 0.1 = 0.45`, `z1[1] = 0.2·1.0 + 0.8·0.5 − 0.1 = 0.50`
2. `h = σ(z1) = [0.6106, 0.6225]`
3. `z2 = 0.7·0.6106 + (−0.4)·0.6225 + 0.05 = 0.2285`, `p = σ(z2) = 0.5569`
4. `L = −ln 0.5569 = 0.5854`

**Backward** (chain rule, upar se neeche):

1. `∂L/∂z2 = p − y = −0.4431` (sigmoid + BCE ka shortcut, softmax wala hi)
2. `∂L/∂W2[j] = ∂L/∂z2 · h[j]` → `[−0.2706, −0.2758]`; `∂L/∂b2 = −0.4431`
3. `∂L/∂h[j] = ∂L/∂z2 · W2[j]` → `[−0.3102, 0.1773]` (gradient hidden layer tak "wapas" aaya, outgoing weight se multiply hoke)
4. `∂L/∂z1[j] = ∂L/∂h[j] · σ'(z1[j]) = ∂L/∂h[j] · h[j](1 − h[j])` → `[−0.0738, 0.0417]`
5. `∂L/∂W1[j][i] = ∂L/∂z1[j] · x[i]` → `[[−0.0738, −0.0369], [0.0417, 0.0208]]`; `∂L/∂b1 = ∂L/∂z1`

Pattern yaad rakho: **weight ka gradient = (aage wale node ka gradient) × (piche wale node ki activation)**, aur **node ka gradient = Σ (aage ke gradients × connecting weights) × apna local derivative**. Har layer yahi do lines hai. Program yahi karta hai aur do weights ko numerically check bhi karta hai:

```java run
import java.util.*;

public class Main {
    static String f(double x) { return String.format(Locale.ROOT, "%.4f", Math.abs(x) < 5e-5 ? 0.0 : x); }
    static double sigmoid(double z) { return 1 / (1 + StrictMath.exp(-z)); }

    // 2 inputs -> 2 hidden (sigmoid) -> 1 output (sigmoid), binary cross-entropy loss
    static double[][] W1 = {{0.5, -0.3}, {0.2, 0.8}};   // W1[j][i]: input i -> hidden j
    static double[] b1 = {0.1, -0.1};
    static double[] W2 = {0.7, -0.4};                    // hidden j -> output
    static double b2 = 0.05;
    static final double[] X = {1.0, 0.5};
    static final double Y = 1.0;

    static double loss() {
        double[] h = new double[2];
        for (int j = 0; j < 2; j++) h[j] = sigmoid(W1[j][0] * X[0] + W1[j][1] * X[1] + b1[j]);
        double p = sigmoid(W2[0] * h[0] + W2[1] * h[1] + b2);
        return -(Y * StrictMath.log(p) + (1 - Y) * StrictMath.log(1 - p));
    }

    public static void main(String[] args) {
        // ---- forward pass, keeping every intermediate value
        double[] z1 = new double[2], h = new double[2];
        for (int j = 0; j < 2; j++) {
            z1[j] = W1[j][0] * X[0] + W1[j][1] * X[1] + b1[j];
            h[j] = sigmoid(z1[j]);
        }
        double z2 = W2[0] * h[0] + W2[1] * h[1] + b2;
        double p = sigmoid(z2);
        double L = -StrictMath.log(p);
        System.out.println("forward:");
        System.out.println("  z1 = [" + f(z1[0]) + ", " + f(z1[1]) + "]   h = sigmoid(z1) = [" + f(h[0]) + ", " + f(h[1]) + "]");
        System.out.println("  z2 = " + f(z2) + "   p = sigmoid(z2) = " + f(p) + "   loss = -ln p = " + f(L));

        // ---- backward pass: chain rule, from the loss back to every weight
        double dz2 = p - Y;                                   // sigmoid + BCE collapse to p - y
        double[] dW2 = {dz2 * h[0], dz2 * h[1]};
        double db2 = dz2;
        double[] dh = {dz2 * W2[0], dz2 * W2[1]};             // how the loss changes with each hidden output
        double[] dz1 = {dh[0] * h[0] * (1 - h[0]), dh[1] * h[1] * (1 - h[1])};   // times sigmoid'(z1)
        double[][] dW1 = {{dz1[0] * X[0], dz1[0] * X[1]}, {dz1[1] * X[0], dz1[1] * X[1]}};
        double[] db1 = {dz1[0], dz1[1]};
        System.out.println("backward:");
        System.out.println("  dL/dz2 = p - y = " + f(dz2));
        System.out.println("  dL/dW2 = dz2 * h = [" + f(dW2[0]) + ", " + f(dW2[1]) + "]   dL/db2 = " + f(db2));
        System.out.println("  dL/dh  = dz2 * W2 = [" + f(dh[0]) + ", " + f(dh[1]) + "]");
        System.out.println("  dL/dz1 = dh * h(1-h) = [" + f(dz1[0]) + ", " + f(dz1[1]) + "]");
        System.out.println("  dL/dW1 = dz1 x input = [[" + f(dW1[0][0]) + ", " + f(dW1[0][1]) + "], [" + f(dW1[1][0]) + ", " + f(dW1[1][1]) + "]]");

        // ---- numerical gradient check for two weights: (L(w+eps) - L(w-eps)) / 2eps
        double eps = 1e-5, keep;
        keep = W1[0][1];
        W1[0][1] = keep + eps; double up = loss();
        W1[0][1] = keep - eps; double down = loss();
        W1[0][1] = keep;
        System.out.println("check dL/dW1[0][1]: backprop " + f(dW1[0][1]) + ", numeric " + f((up - down) / (2 * eps)));
        keep = W2[1];
        W2[1] = keep + eps; up = loss();
        W2[1] = keep - eps; down = loss();
        W2[1] = keep;
        System.out.println("check dL/dW2[1]   : backprop " + f(dW2[1]) + ", numeric " + f((up - down) / (2 * eps)));

        // ---- one gradient-descent step with lr = 0.5
        double lr = 0.5;
        for (int j = 0; j < 2; j++) {
            W2[j] -= lr * dW2[j];
            b1[j] -= lr * db1[j];
            for (int i = 0; i < 2; i++) W1[j][i] -= lr * dW1[j][i];
        }
        b2 -= lr * db2;
        System.out.println("after one step (lr 0.5): loss " + f(L) + " -> " + f(loss()));
    }
}
```

```output
forward:
  z1 = [0.4500, 0.5000]   h = sigmoid(z1) = [0.6106, 0.6225]
  z2 = 0.2285   p = sigmoid(z2) = 0.5569   loss = -ln p = 0.5854
backward:
  dL/dz2 = p - y = -0.4431
  dL/dW2 = dz2 * h = [-0.2706, -0.2758]   dL/db2 = -0.4431
  dL/dh  = dz2 * W2 = [-0.3102, 0.1773]
  dL/dz1 = dh * h(1-h) = [-0.0738, 0.0417]
  dL/dW1 = dz1 x input = [[-0.0738, -0.0369], [0.0417, 0.0208]]
check dL/dW1[0][1]: backprop -0.0369, numeric -0.0369
check dL/dW2[1]   : backprop -0.2758, numeric -0.2758
after one step (lr 0.5): loss 0.5854 -> 0.4243
```

- Har printed number upar ke haath wale hisaab se match karta hai. `W1[0][1]` ka backprop gradient −0.0369 aur numeric bhi −0.0369; `W2[1]` ka −0.2758 dono.
- Signs ka matlab: `∂L/∂W2[1] = −0.2758` negative hai, toh `W2[1]` ko badhana loss ghatata hai (gradient descent minus lagata hai: `−0.4 − 0.5 × (−0.2758)`). Hidden unit 1 ka `∂L/∂z1` positive (0.0417) hai kyunki uska outgoing weight negative (−0.4) hai: woh output ko neeche kheench raha tha.
- Ek step (lr 0.5) ke baad loss 0.5854 → 0.4243. Training yahi step lakhon baar hai.
- Ek observation jo interview mein poocha jaata hai: hidden gradients (`~0.07`) output gradients (`~0.27`) se chhote hain, kyunki beech mein sigmoid ka derivative (`h(1 − h) ≈ 0.24`) multiply hua. Yahi vanishing gradient ka beej hai.

::: interview
"Backprop ko ek minute mein samjhao." Strong answer: "Network ek computational graph hai. Forward pass mein har node ki value compute karke store karte hain. Backward pass loss se shuru hota hai: har node pe upstream gradient ko us node ke local derivative se multiply karte hain (chain rule) aur apne inputs ko bhejte hain; ek node ke kai consumers hon toh unke gradients jodte hain. Ek pass mein saare parameters ke gradients mil jaate hain, forward ke lagbhag 2x cost pe. Isliye training mein activations memory mein rakhni padti hain, aur yahi memory bade models mein bottleneck hai. Verify karne ke liye numerical gradient check: `(L(θ+ε) − L(θ−ε))/2ε` ko backprop se compare."
:::

## Scratch se MLP: XOR seekhna, gradient check ke saath

Ab perceptron wala XOR, ek 2-4-1 MLP se: tanh hidden layer, sigmoid output, BCE loss, full-batch GD, lr 0.5. Init Xavier uniform (aage samjhaayenge), seed 42. Sabse pehle **gradient check**: har parameter ka numeric gradient backprop se compare karo. Bina iske scratch backprop pe kabhi bharosa mat karo; ek bhoola hua derivative bhi network ko "kuch-kuch" seekhne deta hai, bas bura.

```java run
import java.util.*;

public class Main {
    static String f(double x) { return String.format(Locale.ROOT, "%.4f", x); }

    // A 2-H-1 multilayer perceptron: tanh hidden layer, sigmoid output, binary cross-entropy
    static class MLP {
        final int in, hidden;
        final double[][] w1;  // [hidden][in]
        final double[] b1, w2;
        double b2;

        MLP(int in, int hidden, Random rnd) {
            this.in = in; this.hidden = hidden;
            w1 = new double[hidden][in]; b1 = new double[hidden]; w2 = new double[hidden];
            double limit1 = StrictMath.sqrt(6.0 / (in + hidden)), limit2 = StrictMath.sqrt(6.0 / (hidden + 1));  // Xavier uniform
            for (int j = 0; j < hidden; j++) {
                for (int i = 0; i < in; i++) w1[j][i] = (rnd.nextDouble() * 2 - 1) * limit1;
                w2[j] = (rnd.nextDouble() * 2 - 1) * limit2;
            }
        }

        double forward(double[] x, double[] hOut) {
            double z2 = b2;
            for (int j = 0; j < hidden; j++) {
                double z = b1[j];
                for (int i = 0; i < in; i++) z += w1[j][i] * x[i];
                hOut[j] = StrictMath.tanh(z);
                z2 += w2[j] * hOut[j];
            }
            return 1 / (1 + StrictMath.exp(-z2));
        }

        double loss(double[][] X, double[] Y) {
            double s = 0;
            double[] h = new double[hidden];
            for (int n = 0; n < X.length; n++) {
                double p = forward(X[n], h);
                s += -(Y[n] * StrictMath.log(p) + (1 - Y[n]) * StrictMath.log(1 - p));
            }
            return s / X.length;
        }

        // Backprop over the whole batch. Returns gradients in one flat array: w1, b1, w2, b2.
        double[] gradients(double[][] X, double[] Y) {
            double[] g = new double[hidden * in + hidden + hidden + 1];
            double[] h = new double[hidden];
            for (int n = 0; n < X.length; n++) {
                double p = forward(X[n], h);
                double dz2 = (p - Y[n]) / X.length;
                for (int j = 0; j < hidden; j++) {
                    g[hidden * in + hidden + j] += dz2 * h[j];               // dW2
                    double dz1 = dz2 * w2[j] * (1 - h[j] * h[j]);            // tanh'(z) = 1 - tanh^2
                    for (int i = 0; i < in; i++) g[j * in + i] += dz1 * X[n][i];
                    g[hidden * in + j] += dz1;                               // db1
                }
                g[g.length - 1] += dz2;                                      // db2
            }
            return g;
        }

        // Read/write a parameter by its flat index (same order as gradients())
        double get(int k) {
            if (k < hidden * in) return w1[k / in][k % in];
            if (k < hidden * in + hidden) return b1[k - hidden * in];
            if (k < hidden * in + 2 * hidden) return w2[k - hidden * in - hidden];
            return b2;
        }
        void set(int k, double v) {
            if (k < hidden * in) w1[k / in][k % in] = v;
            else if (k < hidden * in + hidden) b1[k - hidden * in] = v;
            else if (k < hidden * in + 2 * hidden) w2[k - hidden * in - hidden] = v;
            else b2 = v;
        }
        int size() { return hidden * in + 2 * hidden + 1; }
    }

    // Compare backprop with (L(theta + eps) - L(theta - eps)) / (2 eps) for every parameter
    static double gradientCheck(MLP m, double[][] X, double[] Y) {
        double[] g = m.gradients(X, Y);
        double eps = 1e-5, worst = 0;
        for (int k = 0; k < m.size(); k++) {
            double keep = m.get(k);
            m.set(k, keep + eps); double up = m.loss(X, Y);
            m.set(k, keep - eps); double down = m.loss(X, Y);
            m.set(k, keep);
            double numeric = (up - down) / (2 * eps);
            double rel = Math.abs(numeric - g[k]) / Math.max(1e-8, Math.abs(numeric) + Math.abs(g[k]));
            worst = Math.max(worst, rel);
        }
        return worst;
    }

    public static void main(String[] args) {
        double[][] X = {{0, 0}, {0, 1}, {1, 0}, {1, 1}};
        double[] Y = {0, 1, 1, 0};                                  // XOR
        MLP m = new MLP(2, 4, new Random(42));

        double worst = gradientCheck(m, X, Y);
        System.out.println("gradient check at init: " + m.size() + " parameters, worst relative error "
                + (worst < 1e-6 ? "< 1e-6 (backprop is right)" : String.format(Locale.ROOT, "%.2e (BUG)", worst)));

        double lr = 0.5;
        System.out.printf("epoch %4d  loss %s%n", 0, f(m.loss(X, Y)));
        for (int epoch = 1; epoch <= 3000; epoch++) {               // full batch: 1 step per epoch
            double[] g = m.gradients(X, Y);
            for (int k = 0; k < m.size(); k++) m.set(k, m.get(k) - lr * g[k]);
            if (epoch == 100 || epoch % 1000 == 0) System.out.printf("epoch %4d  loss %s%n", epoch, f(m.loss(X, Y)));
        }

        double[] h = new double[4];
        for (int n = 0; n < X.length; n++)
            System.out.printf(Locale.ROOT, "xor(%.0f, %.0f) = %.0f   p = %s%n", X[n][0], X[n][1], Y[n], f(m.forward(X[n], h)));

        // Break backprop on purpose (forget the tanh derivative) and the check catches it
        MLP broken = new MLP(2, 4, new Random(42)) {
            @Override double[] gradients(double[][] X, double[] Y) {
                double[] g = new double[size()];
                double[] hh = new double[hidden];
                for (int n = 0; n < X.length; n++) {
                    double p = forward(X[n], hh);
                    double dz2 = (p - Y[n]) / X.length;
                    for (int j = 0; j < hidden; j++) {
                        g[hidden * in + hidden + j] += dz2 * hh[j];
                        double dz1 = dz2 * w2[j];                           // BUG: missing (1 - h^2)
                        for (int i = 0; i < in; i++) g[j * in + i] += dz1 * X[n][i];
                        g[hidden * in + j] += dz1;
                    }
                    g[g.length - 1] += dz2;
                }
                return g;
            }
        };
        System.out.printf(Locale.ROOT, "broken backprop: worst relative error %.4f (BUG)%n", gradientCheck(broken, X, Y));
    }
}
```

```output
gradient check at init: 17 parameters, worst relative error < 1e-6 (backprop is right)
epoch    0  loss 0.7193
epoch  100  loss 0.3593
epoch 1000  loss 0.0057
epoch 2000  loss 0.0026
epoch 3000  loss 0.0017
xor(0, 0) = 0   p = 0.0002
xor(0, 1) = 1   p = 0.9981
xor(1, 0) = 1   p = 0.9981
xor(1, 1) = 0   p = 0.0027
broken backprop: worst relative error 0.4872 (BUG)
```

- Gradient check: 17 parameters, worst relative error `1e−6` se kam. Relative error `|num − backprop| / (|num| + |backprop|)` lete hain, absolute nahi, kyunki gradients ka scale alag-alag hota hai. Rule of thumb (double precision, ε = 1e−5): `1e−7` ke aas-paas badhiya, `1e−4` se upar shak, `1e−2` se upar bug.
- Loss 0.7193 (lagbhag `ln 2`, random guess) se 100 epochs mein 0.3593, 3000 pe 0.0017. Predictions `0.0002, 0.9981, 0.9981, 0.0027`: XOR seekh liya, jo perceptron 100 epochs mein nahi kar paaya. Hidden layer ne naye features banaye jinpe output layer ke liye problem linear ho gayi.
- **Broken version**: tanh ka derivative `(1 − h²)` bhool gaye. Code chalta hai, koi exception nahi, par gradient check 0.4872 relative error deta hai. Ye wahi bug hai jo "model seekh raha hai par ajeeb" jaisa dikhta hai. Gradient check chhote network pe, double precision mein, dropout band karke, aur kuch random parameters pe karo; poore bade model pe ye bahut slow hai (har parameter ke liye 2 forward passes).

::: tip
Interview mein "2-layer MLP backprop likho" aaye toh is demo ka `forward` + `gradients` hi structure hai: forward mein `h` store karo, backward mein `dz2 = p − y`, `dW2 = dz2·h`, `dz1 = dz2·W2·f'(z1)`, `dW1 = dz1·x`. Batch pe average lo (demo `/ X.length` karta hai). Shapes bolte hue likho; interviewer shapes se hi galti pakadta hai.
:::

## Optimizers: momentum, RMSProp, Adam, AdamW

Plain SGD ki problem ek **lambi, sankri ghaati** (valley) hai: ek direction mein steep, doosri mein flat. Steep direction lr ko chhota rakhne pe majboor karti hai, aur flat direction mein us chhote lr pe progress rengti hai. Optimizers isi ka ilaaj hain. Update rules (`g` = gradient, `t` = step number):

```
SGD:       θ ← θ − lr·g

Momentum:  v ← β·v + g                          (β ≈ 0.9: pichhle gradients ka chalta hua total)
           θ ← θ − lr·v

RMSProp:   s ← ρ·s + (1 − ρ)·g²                 (har parameter ka apna "gradient kitna bada rehta hai")
           θ ← θ − lr·g / (√s + ε)

Adam:      m ← β₁·m + (1 − β₁)·g                (momentum, β₁ = 0.9)
           v ← β₂·v + (1 − β₂)·g²               (RMSProp, β₂ = 0.999)
           m̂ = m / (1 − β₁ᵗ),  v̂ = v / (1 − β₂ᵗ)  (bias correction: shuru mein m, v zero se start hue)
           θ ← θ − lr·m̂ / (√v̂ + ε)

AdamW:     Adam jaisa, plus weight decay alag se:  θ ← θ − lr·( m̂/(√v̂ + ε) + λ·θ )
```

Intuition: **momentum** ek bhaari gend hai jo flat direction mein speed pakadti hai aur steep direction ki aage-peeche ki oscillation ko average karke cancel karti hai. **RMSProp** har parameter ke gradient ko uske typical size se divide karta hai, toh steep direction mein chhote kadam, flat mein bade. **Adam** dono ko jodta hai. Ghaati `L = ½(x² + 25y²)` pe, start `(−5, 1)`:

```java run
import java.util.*;

public class Main {
    // A long narrow valley: loss = 0.5 * (x^2 + 25 y^2). Steep in y, flat in x. Minimum at (0, 0).
    static double loss(double[] p) { return 0.5 * (p[0] * p[0] + 25 * p[1] * p[1]); }
    static double[] grad(double[] p) { return new double[] {p[0], 25 * p[1]}; }

    interface Optimizer { void step(double[] p, double[] g, int t); }

    static Optimizer sgd(double lr) {
        return (p, g, t) -> { for (int i = 0; i < 2; i++) p[i] -= lr * g[i]; };
    }

    static Optimizer momentum(double lr, double beta) {
        double[] v = new double[2];
        return (p, g, t) -> {
            for (int i = 0; i < 2; i++) { v[i] = beta * v[i] + g[i]; p[i] -= lr * v[i]; }
        };
    }

    static Optimizer rmsprop(double lr, double rho, double eps) {
        double[] s = new double[2];
        return (p, g, t) -> {
            for (int i = 0; i < 2; i++) {
                s[i] = rho * s[i] + (1 - rho) * g[i] * g[i];
                p[i] -= lr * g[i] / (StrictMath.sqrt(s[i]) + eps);
            }
        };
    }

    static Optimizer adam(double lr, double b1, double b2, double eps) {
        double[] m = new double[2], v = new double[2];
        return (p, g, t) -> {
            for (int i = 0; i < 2; i++) {
                m[i] = b1 * m[i] + (1 - b1) * g[i];
                v[i] = b2 * v[i] + (1 - b2) * g[i] * g[i];
                double mHat = m[i] / (1 - StrictMath.pow(b1, t));      // bias correction: early m, v are pulled to 0
                double vHat = v[i] / (1 - StrictMath.pow(b2, t));
                p[i] -= lr * mHat / (StrictMath.sqrt(vHat) + eps);
            }
        };
    }

    static double clean(double x) { return Math.abs(x) < 5e-5 ? 0.0 : x; }   // no "-0.0000" in the output

    public static void main(String[] args) {
        Map<String, Optimizer> opts = new LinkedHashMap<>();
        opts.put("SGD          lr 0.03", sgd(0.03));
        opts.put("SGD          lr 0.081", sgd(0.081));
        opts.put("Momentum 0.9 lr 0.03", momentum(0.03, 0.9));
        opts.put("RMSProp      lr 0.1", rmsprop(0.1, 0.9, 1e-8));
        opts.put("Adam         lr 0.1", adam(0.1, 0.9, 0.999, 1e-8));

        System.out.println("start (x, y) = (-5, 1), loss 15.0000");
        System.out.println("optimizer              loss@10     loss@50    loss@200   final (x, y)");
        for (var e : opts.entrySet()) {
            double[] p = {-5, 1};
            StringBuilder sb = new StringBuilder();
            for (int t = 1; t <= 200; t++) {
                e.getValue().step(p, grad(p), t);
                if (t == 10 || t == 50 || t == 200) sb.append(String.format(Locale.ROOT, " %11.4f", loss(p)));
            }
            System.out.printf(Locale.ROOT, "%-22s%s   (%.4f, %.4f)%n", e.getKey(), sb, clean(p[0]), clean(p[1]));
        }
    }
}
```

```output
start (x, y) = (-5, 1), loss 15.0000
optimizer              loss@10     loss@50    loss@200   final (x, y)
SGD          lr 0.03        6.7974      0.5944      0.0001   (-0.0113, 0.0000)
SGD          lr 0.081      22.7906    147.6741 243476.0064   (0.0000, 139.5639)
Momentum 0.9 lr 0.03        5.0373      0.0540      0.0000   (0.0001, 0.0000)
RMSProp      lr 0.1         5.7279      0.1233      0.0320   (-0.0435, 0.0498)
Adam         lr 0.1         8.1031      0.4063      0.0000   (0.0001, 0.0000)
```

- **SGD lr 0.03**: 50 steps pe loss 0.5944, `x` direction mein abhi bhi rengta hua (200 pe `x = −0.0113`). Steep `y` direction ka curvature 25 hai, toh stable lr `2/25 = 0.08` se kam chahiye: **lr 0.081 pe divergence** (loss 243476, `y = 139.56`). Matlab plain SGD ka lr sabse steep direction tay karti hai.
- **Momentum** same lr 0.03 pe 50 steps mein 0.0540, SGD se ~11 guna kam: flat direction mein velocity jama hui.
- **RMSProp** lr 0.1 pe 50 steps mein 0.1233, par 200 pe 0.0320 pe atka: har parameter ka step lagbhag `lr` jitna rehta hai (gradient ko uske apne size se divide kiya), toh minimum ke aas-paas jhoolta hai. Isliye learning rate ko time ke saath ghatate hain (decay schedule).
- **Adam** lr 0.1 pe 50 steps mein 0.4063 (is chhote problem pe momentum se dheema), 200 pe ~0. Seekh: Adam "har problem pe sabse tez" nahi hai; uski asli khoobi ye hai ki alag-alag scale ke parameters (embeddings, biases, layer weights) pe bina zyada tuning ke theek chalta hai, isliye deep learning mein default hai.

### Weight decay aur AdamW

**L2 regularization** loss mein `½λ‖θ‖²` jodta hai, toh gradient mein `λθ` judta hai. Plain SGD mein ye exactly **weight decay** hai: `θ ← θ − lr(g + λθ) = (1 − lr·λ)θ − lr·g`, yaani har step weights ko thoda sikodo. Adam mein farak padta hai: agar `λθ` gradient mein jodo, toh woh bhi `√v̂` se divide hota hai, toh jin weights ke gradients bade rehte hain unpe decay kam lagta hai. **AdamW** decay ko adaptive part se alag (decoupled) rakhta hai: har weight pe same `lr·λ·θ`. Isi wajah se transformers aur LLMs ka default optimizer AdamW hai (fine-tuning ke settings [aie-22](#/topic/aie-22) mein).

::: note
Papers (docs/ai-facts.md W27): **Adam**: Kingma & Ba, arXiv 2014, ICLR 2015. **AdamW**: Loshchilov & Hutter, "Decoupled Weight Decay Regularization", ICLR 2019, jinka point tha ki L2 regularization aur weight decay standard SGD ke liye barabar hain par Adam jaise adaptive algorithms ke liye nahi.
:::

### Learning rate schedules

Ek fixed lr shayad hi best ho. Common pattern: **warmup** (pehle kuch sau ya hazaar steps mein lr 0 se peak tak linearly badhao, kyunki shuru mein Adam ke `v` estimates aur random weights dono kachche hain), phir **decay** (cosine ya linear, peak ka ek chhota hissa tak). Transformers mein warmup lagbhag hamesha hota hai ([ml-05](#/topic/ml-05) mein pre-LN vs post-LN wali baat isi se judi hai). Lr dhoondhne ka sasta tareeka: ek chhota "lr range test" (kuch sau steps, lr exponentially badhao, jahan loss sabse tez girta hai uske thoda neeche).

## Initialization, vanishing aur exploding gradients

Weights ko zero se shuru karo toh ek layer ki saari units same gradient paati hain aur hamesha same rehti hain (**symmetry**): 100 units = 1 unit. Isliye random init. Par kitna random? Har layer `z = Σ wᵢxᵢ` karti hai; agar har `w` ka variance `σ²` aur inputs `fan_in` hain, toh `Var(z) ≈ fan_in · σ² · Var(x)`. Layers ke saath variance na badhe na ghate, iske liye `σ² ≈ 1/fan_in`:

- **Xavier / Glorot** (tanh, sigmoid ke liye): `Var(W) = 2/(fan_in + fan_out)` (ya `1/fan_in`).
- **He / Kaiming** (ReLU ke liye): `Var(W) = 2/fan_in`. Factor 2 isliye ki ReLU aadhe inputs ko zero kar deta hai, toh variance aadha hota hai; double karke wapas barabar.

20 layers, width 64, ek random batch, aur har layer ke baad activations ka spread (std):

```java run
import java.util.*;
import java.util.function.DoubleUnaryOperator;

public class Main {
    static final int WIDTH = 64, LAYERS = 20, BATCH = 32;

    static double std(double[][] a) {
        double mean = 0, n = a.length * a[0].length;
        for (double[] r : a) for (double x : r) mean += x / n;
        double var = 0;
        for (double[] r : a) for (double x : r) var += (x - mean) * (x - mean) / n;
        return StrictMath.sqrt(var);
    }

    // Push a random batch through LAYERS layers of (W x) + activation; print the spread of activations
    static void run(String name, double weightStd, DoubleUnaryOperator act, boolean residual) {
        Random rnd = new Random(42);
        double[][] x = new double[BATCH][WIDTH];
        for (double[] r : x) for (int i = 0; i < WIDTH; i++) r[i] = rnd.nextGaussian();
        StringBuilder sb = new StringBuilder();
        for (int layer = 1; layer <= LAYERS; layer++) {
            double[][] w = new double[WIDTH][WIDTH];
            for (double[] r : w) for (int i = 0; i < WIDTH; i++) r[i] = rnd.nextGaussian() * weightStd;
            double[][] next = new double[BATCH][WIDTH];
            for (int b = 0; b < BATCH; b++)
                for (int j = 0; j < WIDTH; j++) {
                    double z = 0;
                    for (int i = 0; i < WIDTH; i++) z += w[j][i] * x[b][i];
                    next[b][j] = (residual ? x[b][j] : 0) + act.applyAsDouble(z);
                }
            x = next;
            if (layer == 1 || layer == 5 || layer == 10 || layer == 20) sb.append(String.format(Locale.ROOT, " %10.3e", std(x)));
        }
        System.out.printf("%-34s%s%n", name, sb);
    }

    public static void main(String[] args) {
        DoubleUnaryOperator tanh = StrictMath::tanh, relu = z -> Math.max(0, z);
        double xavier = StrictMath.sqrt(1.0 / WIDTH);     // Var(W) = 1 / fan_in (the 2 / (fan_in + fan_out) form is equal here)
        double he = StrictMath.sqrt(2.0 / WIDTH);         // Var(W) = 2 / fan_in for ReLU
        System.out.println("std of activations after layer      1          5         10         20");
        run("tanh, std 0.01 (too small)", 0.01, tanh, false);
        run("tanh, Xavier", xavier, tanh, false);
        run("ReLU, Xavier", xavier, relu, false);
        run("ReLU, He", he, relu, false);
        run("ReLU, std 0.3 (too big)", 0.3, relu, false);
        run("ReLU, He, residual x + f(x)", he, relu, true);
        run("residual, branch scaled 1/sqrt(20)", he / StrictMath.sqrt(LAYERS), relu, true);
    }
}
```

```output
std of activations after layer      1          5         10         20
tanh, std 0.01 (too small)          7.865e-02  3.286e-06  1.147e-11  1.339e-22
tanh, Xavier                        6.184e-01  3.226e-01  2.380e-01  1.669e-01
ReLU, Xavier                        5.853e-01  1.571e-01  2.492e-02  5.703e-04
ReLU, He                            8.278e-01  8.887e-01  7.975e-01  5.840e-01
ReLU, std 0.3 (too big)             1.405e+00  1.251e+01  1.580e+02  2.293e+04
ReLU, He, residual x + f(x)         1.308e+00  6.772e+00  9.094e+01  1.560e+04
residual, branch scaled 1/sqrt(20)  1.012e+00  1.096e+00  1.262e+00  2.841e+00
```

- **tanh, std 0.01**: har layer pe signal ~`0.01 × √64 = 0.08` guna, 20 layers mein `1e−22`. Forward signal mar gaya, toh backward gradient bhi mar jaayega (har layer pe weight se multiply hota hai): **vanishing**.
- **tanh + Xavier**: 0.62 se 0.17, dheere-dheere ghatta hai par zinda hai.
- **ReLU + Xavier**: `5.7e−4` tak gira, kyunki ReLU aadha signal kaat deta hai aur Xavier usko compensate nahi karta. **ReLU + He**: 0.83 se 0.58, lagbhag steady. Sahi activation ke saath sahi init.
- **ReLU, std 0.3** (`0.3² × 64 ≈ 5.8`, yaani har layer pe variance ~2.9 guna): 20 layers mein `2.3e+04`. **Exploding**: activations aur gradients phat jaate hain, loss NaN.
- **Residual `x + f(x)`, He init**: `1.6e+04`, ye bhi phat gaya! Har layer pe `x` mein ek poora naya branch jud raha hai (aur ReLU ka output positive mean bhi laata hai), toh spread har layer pe badhta hi jaata hai: yahan std har layer pe ~1.7 guna. **Branch ko chhota** rakho (yahan `1/√20` se scale) toh 1.01 se 2.84: lagbhag stable. Asli networks mein ye kaam normalization layers aur residual branch ki init/scaling karti hain.

### Residual connections

**Residual (skip) connection**: `y = x + f(x)`. Layer ko poora mapping nahi, sirf "kya badalna hai" (residual) seekhna hai. Backprop mein iska jaadu: `∂y/∂x = 1 + f'(x)`. Woh **"1"** ek seedha raasta hai jisse gradient bina ghate shuru ki layers tak pahunchta hai, chahe `f'` chhota ho. Isi ne sau-sau layers wale networks (ResNet) aur aaj ke transformers sambhav banaye: transformer ka har block `x + Attention(Norm(x))` aur `x + FFN(Norm(x))` hai ([ml-05](#/topic/ml-05)). Demo ki seekh bhi yaad rakho: skip connection **gradient flow** theek karta hai, **scale** nahi; scale ke liye normalization aur careful init chahiye.

**Gradient clipping**: exploding gradients ka practical bachav. Agar poore gradient ka norm ek limit (jaise 1.0) se bada ho, toh use scale karke limit pe le aao. LLM training mein standard.

::: note
Papers (docs/ai-facts.md W30): **Xavier/Glorot init**: Glorot & Bengio, AISTATS 2010. **He init**: He et al., "Delving Deep into Rectifiers", ICCV 2015. **ResNet**: He, Zhang, Ren, Sun, "Deep Residual Learning for Image Recognition", CVPR 2016.
:::

## Normalization, dropout aur weight decay

### Batch norm vs layer norm

Training ke dauraan har layer ke inputs ka distribution badalta rehta hai (pichhli layers update ho rahi hain). Normalization har layer ke andar values ko mean 0, variance 1 pe le aata hai, phir ek learned scale `γ` aur shift `β` lagata hai (taaki zaroorat ho toh network normalization "undo" bhi kar sake). Farak sirf ye hai ki **statistics kis axis pe** nikalte hain:

- **Batch norm (BN)**: har **feature** (column) ke liye, batch ke saare examples pe mean/variance.
- **Layer norm (LN)**: har **example** (row) ke liye, uske apne saare features pe mean/variance.

```java run
import java.util.*;

public class Main {
    static String row(double[] r) {
        StringJoiner j = new StringJoiner(" ", "[", "]");
        for (double x : r) j.add(String.format(Locale.ROOT, "%7.3f", Math.abs(x) < 5e-4 ? 0.0 : x));
        return j.toString();
    }

    // Batch norm: per feature (column), statistics over the examples in the batch
    static double[][] batchNorm(double[][] x, double eps) {
        int n = x.length, d = x[0].length;
        double[][] out = new double[n][d];
        for (int j = 0; j < d; j++) {
            double mean = 0, var = 0;
            for (double[] r : x) mean += r[j] / n;
            for (double[] r : x) var += (r[j] - mean) * (r[j] - mean) / n;
            for (int i = 0; i < n; i++) out[i][j] = (x[i][j] - mean) / StrictMath.sqrt(var + eps);
        }
        return out;
    }

    // Layer norm: per example (row), statistics over its own features; no batch needed
    static double[][] layerNorm(double[][] x, double eps) {
        int n = x.length, d = x[0].length;
        double[][] out = new double[n][d];
        for (int i = 0; i < n; i++) {
            double mean = 0, var = 0;
            for (double v : x[i]) mean += v / d;
            for (double v : x[i]) var += (v - mean) * (v - mean) / d;
            for (int j = 0; j < d; j++) out[i][j] = (x[i][j] - mean) / StrictMath.sqrt(var + eps);
        }
        return out;
    }

    public static void main(String[] args) {
        // 4 examples (rows) x 3 features (columns); feature 3 is on a much bigger scale
        double[][] x = {{1, 2, 100}, {2, 4, 300}, {3, 6, 200}, {4, 8, 400}};
        System.out.println("input:");
        for (double[] r : x) System.out.println("  " + row(r));
        System.out.println("batch norm (each column -> mean 0, var 1):");
        for (double[] r : batchNorm(x, 1e-5)) System.out.println("  " + row(r));
        System.out.println("layer norm (each row -> mean 0, var 1):");
        for (double[] r : layerNorm(x, 1e-5)) System.out.println("  " + row(r));
        System.out.println("batch norm with batch size 1: " + row(batchNorm(new double[][] {x[0]}, 1e-5)[0]) + "  <- all signal gone");
        // (The learned scale gamma and shift beta that follow both norms are left out here.)

        // Inverted dropout, p = 0.5: zero half the units and scale the rest by 1 / (1 - p) during training
        Random rnd = new Random(42);
        double p = 0.5;
        double[] h = {1, 1, 1, 1, 1, 1, 1, 1, 1, 1};
        double[] dropped = new double[h.length];
        for (int i = 0; i < h.length; i++) dropped[i] = rnd.nextDouble() < p ? 0 : h[i] / (1 - p);
        System.out.println();
        System.out.println("train, one dropout mask : " + row(dropped));
        double avg = 0;
        int trials = 100_000;
        for (int t = 0; t < trials; t++) avg += (rnd.nextDouble() < p ? 0 : 1 / (1 - p)) / trials;
        System.out.printf(Locale.ROOT, "average kept value over %d masks: %.3f (the expectation stays 1)%n", trials, avg);
        System.out.println("inference               : " + row(h) + "  (dropout off, no scaling needed)");
    }
}
```

```output
input:
  [  1.000   2.000 100.000]
  [  2.000   4.000 300.000]
  [  3.000   6.000 200.000]
  [  4.000   8.000 400.000]
batch norm (each column -> mean 0, var 1):
  [ -1.342  -1.342  -1.342]
  [ -0.447  -0.447   0.447]
  [  0.447   0.447  -0.447]
  [  1.342   1.342   1.342]
layer norm (each row -> mean 0, var 1):
  [ -0.718  -0.696   1.414]
  [ -0.714  -0.700   1.414]
  [ -0.723  -0.691   1.414]
  [ -0.718  -0.696   1.414]
batch norm with batch size 1: [  0.000   0.000   0.000]  <- all signal gone

train, one dropout mask : [  2.000   2.000   0.000   0.000   2.000   2.000   0.000   0.000   0.000   2.000]
average kept value over 100000 masks: 0.999 (the expectation stays 1)
inference               : [  1.000   1.000   1.000   1.000   1.000   1.000   1.000   1.000   1.000   1.000]  (dropout off, no scaling needed)
```

- **BN** ne har column ko alag se normalise kiya: feature 3 (100–400) aur feature 1 (1–4) dono ab same range mein. Har example ka output batch ke baaki examples pe depend karta hai.
- **LN** ne har row ko normalise kiya. Is raw input pe feature 3 itna bada hai ki har row ka pattern lagbhag same (`[−0.72, −0.70, 1.41]`) ho gaya. Matlab LN raw tabular features ke liye nahi hai; woh hidden layers ke andar lagta hai, jahan ek vector ke saare dimensions ek jaise "units" hain (transformer ka hidden state).
- **BN with batch size 1**: mean khud wahi value, variance 0, output `[0, 0, 0]`: saara signal gaya. BN ko achhe statistics ke liye kaafi bada batch chahiye, aur **inference** pe batch nahi hota, isliye BN training ke dauraan **running mean/variance** jama karta hai aur inference pe wahi use karta hai (train aur eval mode alag behave karte hain: classic bug). Sequence models mein har position ki length alag hoti hai, wahan bhi BN ajeeb hai.
- Isliye: **CNNs (images) mein BN, transformers aur RNNs mein LN** (ya uska sasta roop RMSNorm, [ml-05](#/topic/ml-05)). LN ek example ke andar kaam karta hai, toh batch size 1 pe bhi aur train/inference dono mein same.

### Dropout

Training mein har step pe har unit ko probability `p` se zero kar do. Network kisi ek unit pe nirbhar nahi reh sakta, toh redundant, robust features seekhta hai; ek tarah se bahut saare chhote networks ka ensemble. **Inverted dropout**: training mein bache hue units ko `1/(1 − p)` se scale karo, taaki expected value same rahe (demo: ek mask mein kept units 2.0, aur 100,000 masks ka average 0.999), aur inference pe dropout bilkul band, koi scaling nahi. Bhool: inference pe dropout on reh gaya (`model.eval()` bhool gaye) toh predictions har call pe random.

### Weight decay

Upar dekha: har step weights ko `(1 − lr·λ)` se sikodo, chhote weights = smoother function = kam overfit. Bias aur normalization ke `γ/β` pe decay aksar nahi lagate. Regularization ki poori tool-kit (L1/L2, early stopping, data augmentation) [ml-01](#/topic/ml-01) mein.

::: note
Papers (docs/ai-facts.md W28, W29): **Dropout**: Srivastava, Hinton, Krizhevsky, Sutskever, Salakhutdinov, JMLR 2014 (pehli baar Hinton et al., arXiv 2012). **Batch Normalization**: Ioffe & Szegedy, ICML 2015. **Layer Normalization**: Ba, Kiros, Hinton, arXiv 2016 (koi conference venue nahi): ek example ke features pe normalise karta hai, toh kisi bhi batch size aur RNNs ke liye chalta hai.
:::

## Training at scale: kya badalta hai

Chhote demo aur ek LLM ki training mein algorithm wahi hai (mini-batch, backprop, AdamW, warmup + decay, clipping). Badalta hai engineering:

- **GPUs**: training ka 90%+ kaam matrix multiplication hai; GPU hazaron multiply-adds ek saath karta hai. Batch size aur layer width GPU ki parallelism bharne ke liye chune jaate hain.
- **Memory**: per parameter sirf weight nahi, gradient aur Adam ke do moments (`m`, `v`) bhi, plus backward ke liye store ki hui activations. Isliye AdamW ke saath training ki memory inference se kai guna hai. **Activation checkpointing**: kuch activations store mat karo, backward mein dobara compute karo (compute ke badle memory).
- **Data parallel**: model har GPU pe copy, har GPU alag mini-batch, gradients sab GPUs mein average (all-reduce), phir sab same update. Model ek GPU mein na aaye toh model/tensor/pipeline parallelism (layers ya matrices GPUs mein baant do).
- **Mixed precision**: neeche note.
- **Gradient accumulation** (upar): bada effective batch bina zyada memory.
- **Checkpoints**: training din-hafte chalti hai, har kuch ghante weights + optimizer state save, taaki crash ke baad wahi se resume.

Inference serving (batching, quantization, KV cache) [aie-23](#/topic/aie-23) mein, aur GPU/FLOP estimation ka hisaab [gsd-02](#/topic/gsd-02) mein.

::: note
**Mixed precision.** Forward aur backward ke matmuls 16-bit mein (2 bytes, GPU pe kai guna tez aur aadhi memory), par weights ki ek **FP32 master copy** optimizer ke liye, kyunki `lr × gradient` jaise chhote updates 16-bit mein gum ho jaate hain. **FP16** ka exponent range chhota hai (5 bits), toh chhote gradients zero ho jaate hain: isliye **loss scaling** (loss ko bade number se multiply karo, gradients ko wapas divide). **BF16** mein FP32 jitna exponent range (8 bits) hai par precision kam (7 mantissa bits), toh loss scaling aam taur pe nahi chahiye; aaj ki LLM training ka default yahi hai. Hardware numbers (Current as of Dec 2026, docs/ai-facts.md S1): H100 SXM ka dense BF16 ~989 TFLOPS hai (datasheet ka 1,979 "with sparsity" wala number hai).
:::

## Library mein ye sab kuch lines hai

XOR wala poora demo PyTorch mein aisa dikhta hai (padhne ke liye; chalane ke liye `torch` chahiye):

```python nocheck
import torch
from torch import nn

X = torch.tensor([[0., 0.], [0., 1.], [1., 0.], [1., 1.]])
y = torch.tensor([[0.], [1.], [1.], [0.]])

torch.manual_seed(42)
model = nn.Sequential(nn.Linear(2, 4), nn.Tanh(), nn.Linear(4, 1))   # outputs logits
loss_fn = nn.BCEWithLogitsLoss()               # sigmoid + BCE together, numerically stable
opt = torch.optim.AdamW(model.parameters(), lr=1e-2, weight_decay=0.01)

for epoch in range(3000):
    opt.zero_grad()                            # gradients accumulate by default: reset every step
    loss = loss_fn(model(X), y)
    loss.backward()                            # backprop through the recorded graph
    torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0)
    opt.step()
```

`loss.backward()` wahi kaam karta hai jo humne haath se kiya: forward ke dauraan graph record hota hai (autograd), aur backward chain rule lagata hai. `zero_grad()` bhoolna classic bug hai: gradients har step jud-jud ke galat updates.

::: note
**Current as of Dec 2026** (docs/ai-facts.md W16, W20): PyTorch (`torch`) 2.16.0 (Dec 2026), 2026 mein har 6–8 hafte ek release. Java se neural nets chalane hon toh DJL (Deep Java Library) 0.41.0, jo PyTorch/ONNX Runtime engines wrap karta hai; aam pattern hai Python mein train, ONNX export, Java mein serve.
:::

## Interview traps: "kya hoga?"

Pehle khud socho, phir answer padho.

### Trap 1: saare weights zero se init

**Answer**: Ek layer ki saari hidden units ka forward output same, toh backward gradient bhi same, aur update ke baad bhi same. Symmetry kabhi nahi tootti: 100 units ek unit jaisi kaam karti hain. Biases zero chalega, weights random chahiye (Xavier tanh ke liye, He ReLU ke liye).

### Trap 2: loss pehle gira, phir achanak NaN

**Answer**: Sabse common wajah: learning rate zyada (demo mein lr 1.1 pe parabola diverge hua), ya exploding gradients. Doosri: `log(0)` ya `exp` overflow (stable softmax / "loss with logits" use karo), ya data mein NaN/inf. Fix order: data check, lr 3–10x ghatao, gradient clipping, warmup, aur mixed precision mein FP16 ho toh loss scaling ya BF16.

### Trap 3: 20-layer sigmoid network ki pehli layers seekh hi nahi rahi

**Answer**: Vanishing gradients: sigmoid ka derivative max 0.25, 10 layers mein `~1e−6`. Fix: ReLU/GELU, He init, residual connections (`∂y/∂x = 1 + f'`), normalization layers. Diagnose: har layer ke gradient norm log karo.

### Trap 4: training accuracy 100%, validation gir rahi

**Answer**: Overfitting. Dropout, weight decay (AdamW), data augmentation, chhota model, aur early stopping (validation loss pe). Pehle confirm karo ki val set aur train set ka distribution same hai aur koi leakage nahi ([ml-01](#/topic/ml-01)).

### Trap 5: model batch size 1 pe production mein ajeeb predictions deta hai

**Answer**: Batch norm ka train/eval mode bug: inference pe agar training mode on hai toh BN current "batch" (ek example) ke statistics use karega, jo bekaar hain (demo mein output `[0, 0, 0]`). Inference pe eval mode chahiye (running statistics). Saath mein dropout bhi eval mode mein band hona chahiye.

### Trap 6: Adam ke saath L2 regularization loss mein jod diya, "weight decay ho gaya"

**Answer**: Adam mein L2 ka gradient bhi `√v̂` se divide hota hai, toh bade-gradient wale weights pe decay kam lagta hai; ye weight decay ke barabar nahi. AdamW decay ko alag lagata hai (`θ ← θ − lr·λ·θ` har weight pe barabar). Transformers ke liye AdamW.

### Trap 7: "batch size 32 se 1024 kar diya, baaki sab same, results kharab"

**Answer**: Bade batch se per epoch steps 32 guna kam ho gaye, aur gradient noise bhi kam. Same lr pe model kam updates mein utna aage nahi jaata. Aam practice: batch badhao toh lr bhi badhao (linear scaling ek starting heuristic hai), warmup lagao, aur steps (epochs nahi) ke hisaab se compare karo.

### Trap 8: gradient check pass nahi ho raha, par sirf ReLU ke paas

**Answer**: ReLU `z = 0` pe differentiable nahi hai (kink). Agar koi `z` exactly 0 ke paas hai toh `θ ± ε` kink ke dono taraf jaata hai aur numeric gradient galat aata hai. Ye backprop ka bug nahi. Check ko smooth activations (tanh) pe karo, ya kink wale points chhod do, aur double precision use karo.

## Quick recap

- **Neuron** = `f(w·x + b)`. Perceptron sirf linearly separable data seekhta hai (XOR fail). Bina non-linear activation ke layers ek matrix mein collapse.
- **MLP** shapes: `W: [d_out × d_in]`; params = Σ(d_in·d_out + d_out). 2-4-1 = 17.
- **Activations**: sigmoid (max grad 0.25, saturate), tanh (zero-centred, saturate), ReLU (grad 1 ya 0, dead ReLU), GELU (smooth, transformers).
- **Loss**: regression MSE; classification cross-entropy; sigmoid+BCE aur softmax+CE dono ka gradient `p − y`. Stable softmax: max subtract. Random start loss ≈ `ln(classes)`.
- **GD**: `θ ← θ − lr·∇L`. lr chhota = slow, zyada = oscillate/diverge (quadratic pe `lr < 2/curvature`). Mini-batch default; epoch = poora data, step = ek update, steps/epoch = `ceil(N/B)`; gradient accumulation.
- **Backprop**: forward store, backward chain rule; weight grad = node grad × input activation; node grad = Σ(next grads × weights) × local derivative. ~2x forward cost, activations memory mein.
- **Gradient check**: `(L(θ+ε) − L(θ−ε))/2ε`, relative error, chhota network, double precision, dropout off.
- **Optimizers**: momentum (velocity), RMSProp (per-param scaling), Adam (dono + bias correction), AdamW (decoupled weight decay). Warmup + decay schedules, gradient clipping.
- **Init**: zero = symmetry bug. Xavier (tanh), He (`2/fan_in`, ReLU). Chhota init = vanishing, bada = exploding.
- **Residual**: `x + f(x)`, gradient ke liye "1" ka highway; scale ke liye normalization chahiye.
- **BN vs LN**: BN per feature over batch (CNNs; batch-size dependent; running stats at inference). LN per example over features (transformers; batch 1 pe bhi same).
- **Dropout** (inverted, inference pe off), **weight decay** (chhote weights). Scale pe: GPUs, data parallel, mixed precision (BF16 + FP32 master weights), activation checkpointing.

::: card
@q Bina activation function ke kai layers kyun bekaar hain?
@a Linear layers ka composition linear hi hai: W₂(W₁x) = (W₂W₁)x, toh sau layers bhi ek single matrix ke barabar hain aur XOR jaisi non-linear cheez nahi seekh sakti. Non-linear activation (ReLU, tanh, GELU) har layer ko input ko naye features mein modne deta hai, jinpe agli layer kaam karti hai.
:::

::: card
@q Perceptron XOR kyun nahi seekh sakta?
@a Perceptron ek linear boundary (w·x + b = 0) seekhta hai, aur XOR ke chaar points (01, 10 positive; 00, 11 negative) ko koi ek seedhi line alag nahi kar sakti. Perceptron rule sirf linearly separable data pe converge karta hai; XOR pe weights hamesha ghoomte rehte hain. Ek hidden layer wala MLP XOR seekh leta hai.
:::

::: card
@q Sigmoid, tanh, ReLU aur GELU ke gradients ki kya khaasiyat hai?
@a Sigmoid: σ(1−σ), max 0.25, bade |z| pe saturate (vanishing). Tanh: 1 − tanh², max 1, zero-centred par saturate. ReLU: positive pe 1, negative pe 0: signal nahi ghatta, sasta, par dead ReLU ho sakta hai. GELU: z·Φ(z), ReLU ka smooth roop, transformers mein standard.
:::

::: card
@q Softmax + cross-entropy ka gradient kya hai, aur implementation mein kya dhyan rakhoge?
@a Har logit pe ∂L/∂zₖ = pₖ − yₖ (y one-hot): sahi class ka logit badhao, baaki ghatao. Bounded, saturate nahi hota. Implementation: logits se max subtract karke softmax (warna e^1000 = Infinity aur NaN), ya log-softmax + NLL / "loss with logits" ek saath.
:::

::: card
@q Training shuru hote hi loss kitna hona chahiye, aur isse kya pata chalta hai?
@a Random model har class ko barabar probability deta hai, toh cross-entropy ≈ ln(number of classes): binary mein ln 2 ≈ 0.693, 10 classes mein ≈ 2.30. Pehle step ka loss isse bahut alag ho toh init, labels ya loss code mein gadbad hai. Ye sasta sanity check hai.
:::

::: card
@q Learning rate bahut chhota aur bahut bada hone pe kya hota hai?
@a Chhota: sahi disha par bahut dheema, budget mein converge nahi hota. Bada: minimum ke paar kood ke oscillate karta hai, aur aur bada ho toh har step overshoot badhta hai: divergence, loss NaN. Quadratic pe stable tabhi jab lr < 2/curvature, aur sabse steep direction is limit ko tay karti hai.
:::

::: card
@q Batch GD, SGD aur mini-batch mein kya farak hai?
@a Batch GD: har step poora data, exact par mehenga gradient. SGD: ek example, sasta par bahut noisy. Mini-batch (32–4096): beech ka raasta, GPU parallelism ka fayda, aur default. Per epoch chhote batch zyada updates karte hain; noise sharp minima se nikalne mein madad karta hai par lr chhota rakhna padta hai. Har epoch data shuffle.
:::

::: card
@q Epoch, step aur batch size ka rishta kya hai?
@a Batch size B = ek update mein examples; step = ek weight update; epoch = poore data ka ek chakkar; steps per epoch = ceil(N/B). 10,000 rows, B = 32 → 313 steps/epoch. Gradient accumulation: kai mini-batches ke gradients jod ke ek update, toh bada effective batch bina zyada memory.
:::

::: card
@q Backpropagation kya hai?
@a Chain rule ko computational graph pe ulte order mein lagana. Forward pass mein har node ki value store karo; backward mein loss se shuru karke har node pe upstream gradient × local derivative, aur inputs ko bhejo (kai consumers ho toh jodo). Ek backward pass mein saare parameters ke gradients, forward ke ~2x cost pe; activations store karni padti hain, isliye training memory heavy hai.
:::

::: card
@q 2-layer net mein dW2 aur dW1 ke formulas kya hain?
@a Sigmoid/softmax output + cross-entropy ke saath: dz2 = p − y; dW2 = dz2 · hᵀ; db2 = dz2. Hidden: dh = W2ᵀ · dz2; dz1 = dh ⊙ f'(z1) (sigmoid mein h(1−h), tanh mein 1−h²); dW1 = dz1 · xᵀ; db1 = dz1. Batch pe average lo.
:::

::: card
@q Numerical gradient check kaise karte hain?
@a Har parameter θ ke liye (L(θ+ε) − L(θ−ε)) / 2ε (central difference, ε ≈ 1e−5) nikalo aur backprop ke gradient se relative error |a−b|/(|a|+|b|) compare karo. ~1e−7 badhiya, 1e−2 bug. Chhote network pe, double precision mein, dropout off; ReLU ke kink pe false alarm aa sakta hai. Bada model pe bahut slow (har parameter ke liye 2 forward passes).
:::

::: card
@q Momentum aur Adam kaise kaam karte hain?
@a Momentum: v ← βv + g, θ ← θ − lr·v; pichhle gradients jama karta hai, toh flat direction mein speed aur steep direction ki oscillation cancel. Adam: momentum (m) + RMSProp (v = g² ka moving average), bias correction (m/(1−β₁ᵗ), v/(1−β₂ᵗ)), update lr·m̂/(√v̂+ε); har parameter ka apna effective step size. Defaults β₁ 0.9, β₂ 0.999.
:::

::: card
@q Adam + L2 aur AdamW mein kya farak hai?
@a Adam mein L2 ka gradient λθ bhi √v̂ se divide hota hai, toh jin weights ke gradients bade hain unpe decay kam lagta hai. AdamW decay ko adaptive update se alag rakhta hai: θ ← θ − lr(m̂/(√v̂+ε) + λθ), har weight pe barabar decay. SGD mein dono same hain, Adam mein nahi (Loshchilov & Hutter, ICLR 2019). Transformers ka default AdamW.
:::

::: card
@q Weights ko zero se init kyun nahi karte, aur Xavier vs He kya hai?
@a Zero init pe ek layer ki saari units same output aur same gradient paati hain, symmetry kabhi nahi tootti. Random init ka scale aisa ki variance layers ke saath stable rahe: Xavier Var(W) = 2/(fan_in + fan_out) tanh/sigmoid ke liye; He Var(W) = 2/fan_in ReLU ke liye (ReLU aadha signal kaat deta hai, isliye 2). Chhota = vanishing, bada = exploding.
:::

::: card
@q Vanishing aur exploding gradients kya hain aur unke ilaaj?
@a Backprop har layer pe local derivative aur weight se multiply karta hai; ye factors 1 se kam hon toh gradient exponentially ghatta hai (vanishing, jaise sigmoid ka 0.25¹⁰), zyada hon toh phatta hai (exploding, NaN). Ilaaj: ReLU/GELU, sahi init (Xavier/He), residual connections, normalization (BN/LN), gradient clipping, aur lr warmup.
:::

::: card
@q Residual connection gradient flow kaise sudharta hai?
@a y = x + f(x), toh ∂y/∂x = 1 + f'(x). Woh "1" ek seedha raasta hai jisse gradient bina ghate shuru ki layers tak pahunchta hai, chahe f' chhota ho; layer ko sirf residual (kya badalna hai) seekhna hai. Par ye scale control nahi karta: bina normalization ya branch scaling ke variance har block pe badhta hai. ResNet aur har transformer block isi pe hain.
:::

::: card
@q Batch norm aur layer norm mein kya farak hai, aur kahan kaunsa?
@a BN har feature ko batch ke examples pe normalise karta hai: batch size pe depend, training mein running mean/var jama, inference pe wahi use (train/eval mode alag). LN har example ko uske features pe normalise karta hai: batch se independent, train aur inference same. CNNs mein BN, transformers/RNNs mein LN ya RMSNorm. Dono ke baad learned γ, β.
:::

::: card
@q Dropout kaise kaam karta hai, aur inference pe kya hota hai?
@a Training mein har unit ko probability p se zero karo, taaki network kisi ek unit pe nirbhar na rahe (ensemble jaisa asar). Inverted dropout mein bache units ko 1/(1−p) se scale karte hain taaki expected value same rahe, aur inference pe dropout band, koi scaling nahi. Bug: inference pe training mode reh gaya toh predictions random.
:::

::: card
@q Mixed precision training kya hai?
@a Matmuls 16-bit (FP16 ya BF16) mein: tez aur aadhi memory; par optimizer ke liye weights ki FP32 master copy, kyunki chhote updates 16-bit mein gum ho jaate hain. FP16 ka exponent range chhota hai, toh chhote gradients underflow hote hain: loss scaling chahiye. BF16 mein FP32 jitna range hai, toh aam taur pe loss scaling nahi; LLM training ka default.
:::

::: quiz
@q Do linear layers W₁ aur W₂ ke beech koi activation nahi hai. Network kya represent kar sakta hai?
@options
- Koi bhi continuous function, kyunki do layers hain
- Sirf ek linear function, kyunki W₂(W₁x) = (W₂W₁)x
- Sirf XOR jaise problems
- Kuch nahi, gradient zero hoga
@answer 2
@explain Linear maps ka composition linear hai, toh do (ya sau) layers ek single matrix ke barabar hain. Universal approximation ke liye non-linear activation chahiye. Gradient zero nahi hota; model bas linear rehta hai, isliye XOR bhi nahi seekhta.
:::

::: quiz
@q Logits [2.0, 1.0, 0.1], sahi class pehli hai, softmax probabilities [0.659, 0.242, 0.099]. Cross-entropy ka gradient logits ke respect mein kya hai?
@options
- [0.659, 0.242, 0.099]
- [0.341, −0.242, −0.099]
- [−0.341, 0.242, 0.099]
- [−0.417, 0, 0]
@answer 3
@explain ∂L/∂z = p − y, y = [1, 0, 0]. Toh [0.659 − 1, 0.242, 0.099] = [−0.341, 0.242, 0.099]: sahi class ka logit badhao (negative gradient), baaki ghatao. [0.341, −0.242, −0.099] ulta sign hai (woh negative gradient hai), aur [−0.417, 0, 0] loss ki value se bana galat vector hai.
:::

::: quiz
@q Loss (w − 3)² pe gradient descent, start w = 0. Kis learning rate pe training diverge karegi?
@options
- 0.01
- 0.1
- 0.9
- 1.1
@answer 4
@explain Curvature 2 hai, toh stable tabhi jab lr < 2/2 = 1. lr 1.1 pe har step pichhle se bada overshoot (6.6, −1.32, 8.18, ...). lr 0.9 oscillate karta hai par andar aata hai, 0.1 achha, 0.01 bahut dheema par sahi disha.
:::

::: quiz
@q 50,000 training rows, batch size 64, 4 epochs. Kitne optimizer steps honge (bina gradient accumulation)?
@options
- 3,128
- 782
- 200
- 12,500
@answer 1
@explain Steps per epoch = ceil(50000/64) = ceil(781.25) = 782, aur 4 epochs = 3,128. 782 sirf ek epoch hai; 12,500 tab hota jab batch 16 hota; 200 ka koi matlab nahi banta.
:::

::: quiz
@q Ek 20-layer network ki hidden layers mein sigmoid hai aur shuru ki layers ke weights lagbhag nahi badal rahe. Sabse sambhav wajah?
@options
- Learning rate bahut bada hai
- Vanishing gradients: har layer pe sigmoid ka derivative (max 0.25) multiply hokar gradient ko lagbhag zero kar deta hai
- Batch size bahut bada hai
- Cross-entropy loss galat choice hai
@answer 2
@explain Backprop har layer pe local derivative se multiply karta hai; sigmoid ka best case 0.25 hai, toh 10 layers mein ~1e−6. Bada lr divergence/NaN deta, na ki "kuch nahi badalna". Fix: ReLU/GELU, He init, residual connections, normalization.
:::

::: quiz
@q Saare weights 0 se initialize kiye (biases bhi). Ek hidden layer ki 64 units ka kya hoga?
@options
- Saari units hamesha ek jaise values aur gradients paayengi, toh effectively ek hi unit hai
- Training normal chalegi, bas thodi slow
- ReLU ke saath theek chalega, sirf tanh mein problem hai
- Gradient check fail ho jaayega
@answer 1
@explain Same weights → same forward output → same gradient → same update: symmetry kabhi nahi tootti, chahe koi bhi activation ho. Gradient check pass hoga, kyunki backprop sahi hai; problem init ki hai. Isliye random init (Xavier/He).
:::

::: quiz
@q Adam ke saath loss mein L2 penalty ½λ‖θ‖² jodne aur AdamW use karne mein kya farak hai?
@options
- Koi farak nahi, dono exactly same updates dete hain
- AdamW mein weight decay nahi hota
- Adam + L2 mein decay ka hissa bhi √v̂ se divide hota hai (bade-gradient weights pe kam decay); AdamW decay ko alag se har weight pe barabar lagata hai
- L2 sirf SGD ke saath kaam karta hai, Adam ke saath error deta hai
@answer 3
@explain Plain SGD mein L2 aur weight decay same hain, par adaptive optimizers mein L2 ka gradient bhi adaptive scaling se guzarta hai. AdamW (decoupled weight decay) isi ko theek karta hai. Adam + L2 error nahi deta, bas wo weight decay jaisa behave nahi karta.
:::

::: quiz
@q Ek model production mein ek-ek request (batch size 1) pe predict karta hai aur outputs bekaar hain, jabki offline evaluation theek tha. Model mein batch norm hai. Kya check karoge?
@options
- Learning rate
- Ki loss function cross-entropy hai
- Ki weights FP32 mein hain
- Ki model inference pe eval mode mein hai, taaki BN running mean/variance use kare, batch ke statistics nahi
@answer 4
@explain Training mode mein BN current batch ke statistics use karta hai; batch size 1 pe variance 0 aur output lagbhag zero (demo mein [0, 0, 0]). Eval mode running statistics use karta hai. Learning rate aur loss training ki cheezein hain, inference ko nahi chhoote.
:::

::: quiz
@q Residual connection y = x + f(x) ke baare mein kaunsi baat sahi hai?
@options
- Ye activations ka scale apne aap stable rakhta hai, normalization ki zaroorat nahi
- Ye sirf forward pass ke liye hai, backward pe koi asar nahi
- Ye parameters ki sankhya double kar deta hai
- ∂y/∂x = 1 + f'(x), toh gradient ke liye ek seedha raasta banta hai, par scale ke liye normalization ya branch scaling phir bhi chahiye
@answer 4
@explain Identity path ka "1" gradient ko bina ghate shuru ki layers tak le jaata hai, yahi residual ka fayda hai. Demo mein bina scaling ke residual network ka activation std 20 layers mein 1.6e+04 tak gaya, toh scale apne aap stable nahi rehta. Skip connection mein koi naya parameter nahi hota.
:::

::: quiz
@q Inverted dropout (p = 0.5) ke baare mein kya sahi hai?
@options
- Training mein bache units ko 2 se scale karte hain, aur inference pe dropout band, koi scaling nahi
- Inference pe bhi units zero karte hain, aur output ko 2 se multiply karte hain
- Training mein koi scaling nahi, inference pe weights ko 0.5 se multiply
- Dropout sirf input layer pe lagta hai
@answer 1
@explain Inverted dropout training mein hi 1/(1−p) scaling kar deta hai taaki expected activation same rahe (demo mein average 0.999), isliye inference pe kuch nahi karna. "Inference pe weights ko 0.5 se multiply" purana non-inverted tareeka hai, inverted nahi. Inference pe dropout on rehna ek classic bug hai.
:::
