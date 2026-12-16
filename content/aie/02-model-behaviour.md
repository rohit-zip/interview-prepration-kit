# Model behaviour: sampling, reasoning, multimodal

[aie-01](#/topic/aie-01) mein dekha ki model har step pe logits deta hai, softmax unhe probabilities banata hai, aur ek token chuna jaata hai. Ye chapter us "chuna jaata hai" ke baad ki poori kahani hai, aur un behaviours ki jo production mein tumhe pareshaan karte hain: same prompt pe alag jawab kyun aata hai, temperature 0 pe bhi kyun, JSON beech mein kyun kat gaya, reasoning model ka bill 10 guna kyun aaya, image bhejne ka cost kitna hai, aur LLM judge pehle wale answer ko hi kyun pasand karta hai.

Is chapter mein: greedy vs sampling, temperature, top-k aur top-p (ek seeded sampler chala ke), kaam ke hisaab se settings, non-determinism ki asli wajah (floating point aur batching) aur testing pe uska asar, stop conditions aur truncated output, reasoning ("thinking") models ki cost aur latency, multimodal input (images, PDFs, audio), aur behaviour quirks: position bias, verbosity, sycophancy, over-refusal, prompt sensitivity. Model chunna [aie-03](#/topic/aie-03) mein, API ke request/response details [aie-05](#/topic/aie-05) mein, prompts [aie-06](#/topic/aie-06) mein, aur evals [aie-15](#/topic/aie-15) mein. Saare `java run` programs fake, scripted models ke saath plain JDK pe chalte hain.

## Logits se token tak: greedy vs sampling

Model ne ek step pe 2 lakh tokens ke logits diye. Ab ek token chunna hai. Do basic tareeke:

- **Greedy (argmax)**: hamesha sabse zyada probability wala token. Simple aur (theory mein) repeatable. Problem: lambe text mein bland aur repetitive ho jaata hai ("the system is the system is..." type loops), aur ek hi "safe" phrasing baar-baar.
- **Sampling**: probability distribution se random draw. Probability 0.45 wala token 45% baar, 0.05 wala 5% baar. Text natural aur varied hota hai, par kabhi-kabhi ek kam-probability (ajeeb) token bhi aa jaata hai, aur autoregressive loop mein ek ajeeb token aage ka poora text badal deta hai.

Sampling ko control karne ke teen classic knobs hain: temperature, top-k aur top-p. Teeno ek hi kaam karte hain: distribution ko **sharp** (kam randomness) ya **flat** (zyada randomness) karna, ya uski **tail kaatna**.

### Temperature: logits ko T se divide karo

`p_i = softmax(z_i / T)`

- **T < 1**: logits ke beech ka gap bada ho jaata hai, toh top token aur dominant. T → 0 pe ye greedy ban jaata hai.
- **T = 1**: model ka original distribution.
- **T > 1**: gaps chhote, distribution flat, tail ke tokens (jinmein ajeeb tokens bhi hain) ko zyada chance.

Temperature model ki "creativity" ya "intelligence" nahi badalta. Woh sirf ye badalta hai ki model apne hi distribution mein se kitna risky pick karega.

### Top-k aur top-p (nucleus)

- **Top-k**: sirf top `k` tokens rakho, baaki ki probability 0, phir bache hue ko renormalise (sum 1). Fixed `k` ki problem: kabhi model bahut sure hai (top-1 hi 95%) aur `k = 50` faltu tokens bhi rakhta hai; kabhi model genuinely unsure hai aur `k = 5` achhe options kaat deta hai.
- **Top-p (nucleus sampling)**: probabilities ko bade se chhote sort karo aur sabse chhota set rakho jiska cumulative sum `p` tak pahunche (jaise 0.9). Set ka size distribution ke hisaab se khud badalta hai: sure step pe 1-2 tokens, unsure step pe zyada. Tail (jo 10% bacha) kat jaata hai, aur wahi tail ajeeb tokens ka ghar hai.

Order ye hota hai: logits → temperature → softmax → top-k / top-p filter → renormalise → sample.

```mermaid
flowchart LR
    L["logits from the model"] --> T["divide by temperature T"]
    T --> S["softmax"]
    S --> F["top-k or top-p filter"]
    F --> R["renormalise to sum 1"]
    R --> D["random draw (seeded in tests)"]
    D --> N["next token, appended to the input"]
```

### Repetition aur presence penalties (concept)

Kuch serving stacks aur open-weight runtimes ek aur knob dete hain: jo tokens output mein pehle aa chuke hain unke logits thode kam kar do (**frequency penalty**: jitni baar aaya utna kam; **presence penalty**: ek baar bhi aaya toh fixed kam; **repetition penalty**, jo kai open-weight runtimes mein hota hai: pehle aaye token ka logit ek factor se divide/scale, count se nahi). Isse greedy ya low-temperature generation ke loops ("the system is the system is...") toot-te hain. Side effect: zaroori repeat bhi ruk sakta hai (JSON keys, code mein variable names), toh structured output pe inhe off ya bahut halka rakho. Kaun sa vendor kya expose karta hai, docs dekho; concept har jagah same hai.

### Ek seeded sampler

"The deploy failed because the ___" ke liye paanch candidate tokens aur unke logits. Probability table teen temperatures pe, top-p cut, aur har setting ke 1,000 draws (fixed seed, toh output hamesha same):

```java run
import java.util.*;

public class Main {
    static final String[] TOKENS = {"database", "config", "network", "disk", "moon"};
    static final double[] LOGITS = {3.2, 2.9, 2.1, 1.0, -1.5};   // scores after "The deploy failed because the"

    // Temperature: divide every logit by T, then softmax.
    static double[] softmax(double[] logits, double t) {
        double max = Arrays.stream(logits).max().getAsDouble();
        double[] p = new double[logits.length];
        double sum = 0;
        for (int i = 0; i < p.length; i++) { p[i] = Math.exp((logits[i] - max) / t); sum += p[i]; }
        for (int i = 0; i < p.length; i++) p[i] /= sum;
        return p;
    }

    // Token indices sorted by probability, highest first.
    static Integer[] order(double[] p) {
        Integer[] idx = {0, 1, 2, 3, 4};
        Arrays.sort(idx, (a, b) -> Double.compare(p[b], p[a]));
        return idx;
    }

    static double[] topK(double[] p, int k) {
        double[] out = new double[p.length];
        Integer[] idx = order(p);
        double kept = 0;
        for (int r = 0; r < k; r++) kept += p[idx[r]];
        for (int r = 0; r < k; r++) out[idx[r]] = p[idx[r]] / kept;     // renormalise what is left
        return out;
    }

    // Top-p (nucleus): keep the smallest set of top tokens whose total probability reaches p.
    static double[] topP(double[] p, double topP) {
        double[] out = new double[p.length];
        Integer[] idx = order(p);
        double cum = 0;
        int keep = 0;
        while (cum < topP) cum += p[idx[keep++]];
        for (int r = 0; r < keep; r++) out[idx[r]] = p[idx[r]] / cum;
        return out;
    }

    static int sample(double[] p, SplittableRandom rng) {
        double u = rng.nextDouble(), cum = 0;
        for (int i = 0; i < p.length; i++) { cum += p[i]; if (u < cum) return i; }
        return p.length - 1;
    }

    static String counts(double[] p, long seed) {
        SplittableRandom rng = new SplittableRandom(seed);
        int[] c = new int[p.length];
        for (int draw = 0; draw < 1000; draw++) c[sample(p, rng)]++;
        StringBuilder sb = new StringBuilder();
        for (int n : c) sb.append(String.format("%9d", n));
        return sb.toString();
    }

    public static void main(String[] args) {
        double[] t02 = softmax(LOGITS, 0.2), t10 = softmax(LOGITS, 1.0), t15 = softmax(LOGITS, 1.5);
        System.out.println("token      logit   T=0.2   T=1.0   T=1.5");
        for (int i = 0; i < TOKENS.length; i++) {
            System.out.printf(Locale.ROOT, "%-9s %6.1f  %6.4f  %6.4f  %6.4f%n", TOKENS[i], LOGITS[i], t02[i], t10[i], t15[i]);
        }

        System.out.println();
        System.out.println("top-p = 0.90 at T=1.0 (sorted, cumulative):");
        double cum = 0;
        for (int i : order(t10)) {
            boolean kept = cum < 0.90;
            cum += t10[i];
            System.out.printf(Locale.ROOT, "  %-9s %6.4f  cum %6.4f  %s%n", TOKENS[i], t10[i], cum, kept ? "kept" : "cut");
        }

        System.out.println();
        StringBuilder header = new StringBuilder(String.format("%-20s", "1000 draws, seed 42"));
        for (String t : TOKENS) header.append(String.format("%9s", t));
        System.out.println(header);
        double[] greedy = new double[TOKENS.length];
        greedy[order(t10)[0]] = 1.0;                                   // argmax: always the top token
        System.out.println(String.format("%-20s", "greedy (argmax)") + counts(greedy, 42));
        System.out.println(String.format("%-20s", "T=0.2") + counts(t02, 42));
        System.out.println(String.format("%-20s", "T=1.0") + counts(t10, 42));
        System.out.println(String.format("%-20s", "T=1.5") + counts(t15, 42));
        System.out.println(String.format("%-20s", "T=1.0 + top-k 2") + counts(topK(t10, 2), 42));
        System.out.println(String.format("%-20s", "T=1.0 + top-p 0.90") + counts(topP(t10, 0.90), 42));
    }
}
```

```output
token      logit   T=0.2   T=1.0   T=1.5
database     3.2  0.8148  0.4559  0.3886
config       2.9  0.1818  0.3377  0.3182
network      2.1  0.0033  0.1517  0.1866
disk         1.0  0.0000  0.0505  0.0896
moon        -1.5  0.0000  0.0041  0.0169

top-p = 0.90 at T=1.0 (sorted, cumulative):
  database  0.4559  cum 0.4559  kept
  config    0.3377  cum 0.7936  kept
  network   0.1517  cum 0.9453  kept
  disk      0.0505  cum 0.9959  cut
  moon      0.0041  cum 1.0000  cut

1000 draws, seed 42  database   config  network     disk     moon
greedy (argmax)          1000        0        0        0        0
T=0.2                     814      184        2        0        0
T=1.0                     475      317      146       60        2
T=1.5                     411      299      181       94       15
T=1.0 + top-k 2           586      414        0        0        0
T=1.0 + top-p 0.90        498      342      160        0        0
```

Output padho:

- **T = 0.2** pe `database` 81% aur `config` 18%: lagbhag greedy. `disk` aur `moon` ki probability 4 decimal places pe 0 dikh rahi hai. 1,000 draws mein `network` sirf 2 baar.
- **T = 1.0** model ka asli distribution: `database` 46%, `config` 34%, `network` 15%. 1,000 draws mein counts lagbhag probability × 1,000 (475 vs 456: sampling noise).
- **T = 1.5** pe distribution flat: `moon` (bewakoof jawab) ki probability 0.41% se 1.7% ho gayi, aur 1,000 draws mein **15 baar** aaya. Ek chatbot jo din mein lakh jawab deta hai, usmein ye hazaron ajeeb jawab hain.
- **Top-p 0.90** ne sorted list mein `network` tak rakha (cumulative 0.9453, pehli baar 0.90 cross hua) aur `disk`, `moon` kaat diye. Top-k 2 ne `network` bhi kaat diya, jo shayad sahi jawab tha.
- Greedy hamesha `database`. Agar sahi jawab `config` tha toh greedy **hamesha** galat hoga; sampling kabhi-kabhi sahi. Greedy "sabse sahi" nahi, sirf "sabse likely" hai.

### "Temperature ya top_p, dono nahi"

Dono knobs ek hi cheez (randomness) ko alag tarah se chhedte hain, aur saath mein badlo toh asar samajhna aur tune karna mushkil ho jaata hai. Vendor docs ki common advice: **ek knob badlo, doosra default pe rehne do.** Zyada tar teams sirf temperature chhedti hain.

::: note
**Current as of Dec 2026** (docs/ai-facts.md C1, C3, C5, C6, C8): sampling knobs vendor ke hisaab se bahut alag ho gaye hain.
- **Anthropic**: API version `2026-10-21` ne `temperature`, `top_p` aur `top_k` hata diye: inme se kuch bhi bhejo (default value bhi) toh 400 error. Purane `2023-06-01` version pe Claude 4.7 aur baad ke models sirf default values accept karte hain. Parameters ke bina sampling defaults pe hoti hai (temperature 1.0). Anthropic behaviour ke liye prompting recommend karta hai, aur thinking ke liye knob `output_config.effort` hai (`low` se `max` tak).
- **OpenAI Responses API**: `temperature` 0 se 2, default 1; `top_p` default 1; docs: "We generally recommend altering this or top_p but not both." Reasoning control `reasoning.effort` hai (values model pe depend: `none`, `minimal`, `low`, `medium`, `high`, `xhigh`, `max`).
- **Commonly reported, unconfirmed (C6)**: OpenAI reasoning models (o-series, GPT-5 aur baad ke) non-default `temperature`/`top_p` reject karte hain ("Only the default (1) value is supported"), shayad effort `none` pe allow karte hain. Koi current official page nahi mila.

Matlab: concept (temperature, top-k, top-p) har model ke andar chalta hai aur interview mein poocha jaata hai, par aaj ke API par tum ise hamesha set nahi kar sakte. Code mein sampling params ko per-model config mein rakho, hardcode mat karo.
:::

## Kaam ke hisaab se settings

Jahan knobs available hain (open-weight models, purane API versions, kuch vendors), ye starting points hain. Jahan nahi hain, wahi behaviour prompt, output format aur effort se laate ho.

| Kaam | Randomness | Kyun | Knobs na hon toh |
|---|---|---|---|
| Extraction, classification, routing | Bahut kam (T 0 se 0.2) | Ek sahi jawab hai, variety ka koi fayda nahi | Enum labels, structured output schema ([aie-05](#/topic/aie-05)), chhota output |
| Code generation | Kam (T 0 se 0.3) | Syntax aur API names exact chahiye | Tests se verify, compile check, few-shot style examples |
| Customer chat, Q&A | Medium (T 0.5 se 0.8) | Natural tone, par facts ke saath | Grounding context, tone instructions, citations |
| Brainstorming, marketing copy, names | Zyada (T 0.9 se 1.2) | Variety hi value hai | "10 alag options do, har ek alag angle se" jaisa prompt |
| Kai candidates generate karke best chunna | Zyada + n samples | Diversity se best-of-n better hota hai | Alag prompts ya parallel calls, phir verifier |

Do baatein yaad rakho:

- **Kam temperature accuracy ki guarantee nahi.** Agar model ka top token galat hai, T = 0 consistently galat jawab dega. Correctness grounding aur evals se aati hai.
- **Zyada temperature + lamba output = drift.** Har token pe thoda risk, aur 500 tokens mein woh risk jud jaata hai. Lambe structured output (JSON, code) ke liye low randomness ya structured outputs.

### Sampling ka fayda: kai samples aur majority vote

Randomness sirf problem nahi, tool bhi hai. Agar ek sawaal ka ek sahi jawab hai (maths, ek label, ek SQL ka result), toh model se **n alag samples** lo aur sabse common jawab chuno. Isse **self-consistency** ya majority voting kehte hain: galat jawab aksar alag-alag hote hain, sahi jawab baar-baar aata hai. Scripted fake model: har sample `p(right)` probability se sahi, warna teen galat jawabon mein se ek.

```java run
import java.util.*;

public class Main {
    // Scripted fake model for a question with one right answer ("42").
    // Each sampled answer is right with probability pRight; wrong answers are spread over three distractors.
    static String sampleAnswer(double pRight, SplittableRandom rng) {
        double u = rng.nextDouble();
        if (u < pRight) return "42";
        String[] wrong = {"41", "24", "420"};
        return wrong[(int) ((u - pRight) / ((1 - pRight) / 3))];
    }

    // Self-consistency: sample n answers, return the most common one (ties: the answer seen first).
    static String majority(List<String> answers) {
        Map<String, Integer> votes = new LinkedHashMap<>();   // keeps first-seen order
        for (String a : answers) votes.merge(a, 1, Integer::sum);
        String best = null;
        for (var e : votes.entrySet()) if (best == null || e.getValue() > votes.get(best)) best = e.getKey();
        return best;
    }

    public static void main(String[] args) {
        int questions = 1_000;
        System.out.println("accuracy over 1000 questions, majority vote of n samples");
        System.out.println(String.format("%-20s", "p(right) per sample") + String.format("%7s %7s %7s %7s", "n=1", "n=3", "n=5", "n=9"));
        for (double pRight : new double[] {0.45, 0.60, 0.80}) {
            StringBuilder row = new StringBuilder(String.format(Locale.ROOT, "%-20.2f", pRight));
            for (int n : new int[] {1, 3, 5, 9}) {
                SplittableRandom rng = new SplittableRandom(2026);
                int correct = 0;
                for (int q = 0; q < questions; q++) {
                    List<String> answers = new ArrayList<>();
                    for (int i = 0; i < n; i++) answers.add(sampleAnswer(pRight, rng));
                    if (majority(answers).equals("42")) correct++;
                }
                row.append(String.format(Locale.ROOT, "%6.1f%%", 100.0 * correct / questions)).append(" ");
            }
            System.out.println(row.toString().stripTrailing());
        }
        System.out.println(String.format("%-20s", "cost per question") + String.format("%7s %7s %7s %7s", "1x", "3x", "5x", "9x"));
    }
}
```

```output
accuracy over 1000 questions, majority vote of n samples
p(right) per sample     n=1     n=3     n=5     n=9
0.45                  46.3%   51.4%   60.2%   68.6%
0.60                  60.3%   70.1%   79.7%   90.5%
0.80                  81.4%   92.2%   97.3%   99.9%
cost per question        1x      3x      5x      9x
```

- Jab ek sample 60% baar sahi hai, 9 samples ka majority vote **90.5%** deta hai. 80% wala model 5 samples pe 97.3%.
- Cost seedha n guna (aur latency parallel calls se kam rakh sakte ho, par rate limits n guna khaoge).
- Ye tabhi kaam karta hai jab (1) samples alag hon, yaani randomness on ho (greedy ke 9 samples ek hi jawab denge), aur (2) jawab compare ho sakein (label, number, normalised string). Free-form essays pe vote nahi hota; wahan "n candidates + verifier ya judge" pattern lagta hai.
- Practical jagah: high-stakes classification, offline data labelling, eval sets banana, aur "agar 5 mein se 3 se kam agree karein toh human ko bhejo" jaisa confidence signal. Ye reasoning models ka sasta alternative bhi ho sakta hai, aur kabhi unke saath combine hota hai; eval se decide karo ([aie-03](#/topic/aie-03)).

## Jab knobs na hon: behaviour kaise steer karte ho

Aaj ke kai APIs pe temperature set hi nahi hota (note box upar). Toh "creative" ya "strict" behaviour kahan se laaoge? Zyada tar control ab in levers se aata hai:

| Chahiye | Lever | Detail |
|---|---|---|
| Ek fixed label ya format | Enum labels, JSON schema, structured outputs | [aie-05](#/topic/aie-05) |
| Kam variance, consistent style | Clear instructions, few-shot examples, output template | [aie-06](#/topic/aie-06) |
| Zyada variety | "10 alag options, har ek alag angle" jaisa prompt, ya alag prompts ke parallel calls | [aie-06](#/topic/aie-06) |
| Gehri soch ya tez jawab | Effort level, ya chhota/bada model | Is chapter ka reasoning section, [aie-03](#/topic/aie-03) |
| Same input pe same output | Apne side pe cache, model version pin | Neeche non-determinism |
| Sirf ek hissa, baaki nahi | Stop sequences, chhota `max_tokens`, tagged output | Neeche stop conditions |

::: interview
"Temperature kya hai, aur ek invoice extraction service aur ek marketing tagline generator ke liye kya rakhoge?" Strong jawab: "Temperature softmax se pehle logits ko T se divide karta hai: T kam toh distribution sharp aur top token dominant, T zyada toh flat aur variety zyada, saath mein ajeeb tokens ka risk. Extraction ka ek sahi jawab hai, toh randomness kam: low temperature ya default, aur usse zyada important structured output schema aur validation. Taglines mein variety hi value hai: higher temperature ya top-p, aur ek call mein kai options maangna. Main ek hi knob badlunga, temperature ya top_p, dono nahi. Aur ye bhi check karunga ki model/API ye parameter accept karta hai ya nahi: kai naye APIs pe sampling params hata diye gaye hain, wahan prompt aur effort se steer karna padta hai. Low temperature accuracy guarantee nahi karta, woh eval se aati hai."
:::

## Non-determinism: temperature 0 pe bhi same jawab ki guarantee nahi

### Common galatfehmi

"Temperature 0 = greedy = deterministic, toh same input pe same output." Theory mein greedy deterministic hai. Practice mein hosted LLMs pe **same request, temperature 0, alag outputs** aate hain. Kyun?

### Wajah 1: floating point addition associative nahi hai

Computer mein `(a + b) + c` aur `a + (b + c)` hamesha barabar nahi. Float ke paas limited precision hai, toh bade number mein chhota number jodne pe chhota "kho" jaata hai. GPU pe ek logit hazaron multiplications ka sum hai, aur woh sum **kis order mein aur kitne tukdon mein** jodha gaya, ye kernel tay karta hai.

### Wajah 2: batch size order badal deta hai

Hosted model pe tumhari request akeli nahi chalti: server kai users ki requests ek **batch** mein chalata hai, aur batch ka size server ke load ke saath har second badalta hai. Bahut se GPU kernels batch size ke hisaab se kaam ko alag tarah baant-te hain (reduction ko kitne tukdon mein karna). Matlab tumhari wahi request, alag load pe, thode alag numbers deti hai. Isko kehte hain kernels ka **batch-invariant** na hona.

Neeche wahi hidden state aur wahi weights, sirf dot product ko 1, 8 ya 64 tukdon mein jodha hai. Pehle teen floats ka chhota sa example, phir do almost-tied tokens:

```java run
import java.util.*;

public class Main {
    // Dot product in float, split into `chunks` partial sums that are added at the end.
    // GPU kernels choose a split like this based on the shape of the work, and the batch size changes the shape.
    static float dot(float[] a, float[] b, int chunks) {
        int n = a.length, size = n / chunks;
        float total = 0f;
        for (int c = 0; c < chunks; c++) {
            float partial = 0f;
            for (int i = c * size; i < (c + 1) * size; i++) partial += a[i] * b[i];
            total += partial;
        }
        return total;
    }

    public static void main(String[] args) {
        float a = 1e8f, b = 1f, c = -1e8f;
        System.out.println("(a + b) + c = " + ((a + b) + c));
        System.out.println("a + (b + c) = " + (a + (b + c)));
        System.out.println("(a + c) + b = " + ((a + c) + b));

        // Search for a hidden state where two candidate tokens are nearly tied.
        int dim = 4096;
        int[] splits = {1, 8, 64};
        for (long seed = 1; seed < 10_000; seed++) {
            SplittableRandom rng = new SplittableRandom(seed);
            float[] h = new float[dim], wA = new float[dim], wB = new float[dim];
            for (int i = 0; i < dim; i++) {
                h[i] = (float) rng.nextGaussian();
                wA[i] = (float) rng.nextGaussian();
                wB[i] = wA[i] + (float) (rng.nextGaussian() * 1e-4);      // token B: almost the same direction
            }
            Set<Character> winners = new TreeSet<>();
            for (int s : splits) winners.add(dot(h, wA, s) > dot(h, wB, s) ? 'A' : 'B');
            if (winners.size() < 2) continue;

            System.out.println();
            System.out.println("seed " + seed + ": same weights, same input, three reduction splits");
            for (int s : splits) {
                float la = dot(h, wA, s), lb = dot(h, wB, s);
                System.out.printf("  split %2d: logit A = %-12s logit B = %-12s greedy picks %s%n",
                        s, Float.toString(la), Float.toString(lb), la > lb ? "A" : "B");
            }
            break;
        }
    }
}
```

```output
(a + b) + c = 0.0
a + (b + c) = 0.0
(a + c) + b = 1.0

seed 31: same weights, same input, three reduction splits
  split  1: logit A = -130.51178   logit B = -130.51163   greedy picks B
  split  8: logit A = -130.5115    logit B = -130.51154   greedy picks A
  split 64: logit A = -130.51158   logit B = -130.51154   greedy picks B
```

- Pehli teen lines: same teen numbers, alag order, result 0.0 ya 1.0. `1e8f + 1f` float mein `1e8f` hi rehta hai (1 kho gaya), par `(1e8f - 1e8f) + 1f` = 1.
- Phir 4,096-dimension ka dot product. Program ne pehla aisa seed dhoondha jahan do tokens ke logits itne paas hain ki sirf **summation ka split** badalne se greedy ka faisla badal gaya: split 1 pe B, split 8 pe A, split 64 pe B. Weights aur input ek bit bhi nahi badle.
- 2 lakh tokens ki vocabulary aur hazaron decode steps mein aise near-ties kahin na kahin aate hi hain. Aur ek baar ek token alag chuna gaya, toh autoregressive loop mein **uske baad ka poora text** alag ho jaata hai.

Aur bhi wajahein hain jo engineer ke control ke bahar hain: provider ka model update (alias jaise "latest" naya snapshot point kar sakta hai), alag hardware, aur serving optimisations. Engineering rule simple hai: **LLM output ko kabhi bit-for-bit reproducible maan ke design mat karo.**

::: note
**Current as of Dec 2026** (docs/ai-facts.md C2, C7, C9): Anthropic ki migration guide: "If you were using `temperature = 0` for determinism, note that it never guaranteed identical outputs on prior models." Thinking Machines ka post "Defeating Nondeterminism in LLM Inference" (10 Sep 2025, Horace He): main wajah "concurrency + floating point" nahi, balki kernels ka batch-invariant na hona hai; server load batch size badalta hai aur batch size numbers. Unke test mein temperature 0 pe 1,000 completions ke default mein 80 unique outputs aaye, batch-invariant kernels ke saath 1. OpenAI Chat Completions ka `seed` parameter **Deprecated** hai ("best effort", "Determinism is not guaranteed"), aur `system_fingerprint` bhi deprecated.
:::

::: interview
"Temperature 0 set karne ke baad bhi hamare LLM ke outputs har run mein alag hain. Bug hai?" Strong jawab: "Bug nahi, expected hai. Temperature 0 sampling ki randomness hatata hai, par hosted inference bit-for-bit deterministic nahi hoti: floating point addition associative nahi hai, aur kernels batch-invariant nahi hote, toh server load se batch size badalta hai aur logits ke last bits badalte hain. Near-tie pe ek token alag chuna gaya toh baaki text alag. Model snapshots bhi badal sakte hain. Isliye main reproducibility pe design nahi karta: tests exact text pe assert nahi karte, parsed fields aur properties check karte hain; jahan same answer chahiye wahan apne side pe response cache karta hoon aur model version pin karta hoon; aur quality ko eval set pe kai runs ke pass rate se naapta hoon. Aaj ke kai APIs pe temperature set karna hi possible nahi hai, toh structured outputs aur clear prompts zyada kaam aate hain."
:::

### Agar sach mein same output chahiye

Kuch cases mein repeatability business requirement hai (audit: "is decision pe model ne kya kaha tha", ya regulated workflows). Options, sasta se mehenga:

1. **Output store karo, dobara generate mat karo.** Decision ke saath model ka raw output, model snapshot, prompt version aur input persist karo. Audit ke liye yahi kaafi hai: "same output dobara banana" ki zaroorat hi nahi padti.
2. **Cache by input hash** jahan same input baar-baar aata hai (product descriptions, FAQ answers). Cache hit = bilkul same jawab, aur sasta bhi.
3. **Model snapshot pin karo** (alias nahi), taaki provider ka silent upgrade behaviour na badle; upgrade ek deliberate, eval-tested change ho.
4. **Self-hosted inference with batch-invariant kernels**: research ne dikhaya hai ki ye possible hai (note box upar ka test), par ye apne serving stack ka kaam hai, aur throughput ki keemat pe aata hai ([aie-23](#/topic/aie-23)).

### Testing pe asar: exact string pe assert mat karo

Ek scripted fake model jo seeded random generator ke peeche "non-deterministic" hai, jaise busy server ke peeche real model. Teen support tickets, har ek 20 baar. Do tarah ke checks: exact string match, aur normalise karke label parse karna.

```java run
import java.util.*;

public class Main {
    record Reply(String text, int weight) {}
    record Case(String ticket, String expected, List<Reply> replies) {}

    // A scripted fake model: for each ticket, the replies it may give and how often (weights out of 100).
    // It is "non-deterministic" through a seeded random generator, like a real model behind a busy server.
    static final List<Case> CASES = List.of(
        new Case("Payment failed but money was deducted", "billing", List.of(
            new Reply("billing", 80), new Reply("Billing", 10), new Reply("Category: billing", 7), new Reply("payments", 3))),
        new Case("App crashes when I open settings", "bug", List.of(
            new Reply("bug", 90), new Reply("bug.", 6), new Reply("technical", 4))),
        new Case("How do I export my data?", "how-to", List.of(
            new Reply("how-to", 70), new Reply("How-to", 15), new Reply("question", 15))));

    static final Set<String> LABELS = Set.of("billing", "bug", "how-to", "account");

    static String call(Case c, SplittableRandom rng) {
        int r = rng.nextInt(100), cum = 0;
        for (Reply reply : c.replies()) { cum += reply.weight(); if (r < cum) return reply.text(); }
        throw new IllegalStateException();
    }

    // Robust check: normalise, then compare the label, not the exact text.
    static String parseLabel(String text) {
        String t = text.toLowerCase(Locale.ROOT).replace("category:", "").replace(".", "").trim();
        return LABELS.contains(t) ? t : "INVALID(" + text + ")";
    }

    public static void main(String[] args) {
        SplittableRandom rng = new SplittableRandom(7);
        int runs = 20, totalParsed = 0;
        System.out.println("ticket                                  exact-match  parsed-label  distinct replies");
        for (Case c : CASES) {
            int exact = 0, parsed = 0;
            Set<String> distinct = new TreeSet<>();
            for (int i = 0; i < runs; i++) {
                String reply = call(c, rng);
                distinct.add(reply);
                if (reply.equals(c.expected())) exact++;
                if (parseLabel(reply).equals(c.expected())) parsed++;
            }
            System.out.printf("%-40s %5d/%d %10d/%d    %s%n", c.ticket(), exact, runs, parsed, runs, distinct);
            totalParsed += parsed;
        }
        double accuracy = 100.0 * totalParsed / (runs * CASES.size());
        System.out.printf(Locale.ROOT, "%nparsed-label accuracy over %d calls: %.1f%% -> gate (>= 90%%): %s%n",
                runs * CASES.size(), accuracy, accuracy >= 90 ? "PASS" : "FAIL");
    }
}
```

```output
ticket                                  exact-match  parsed-label  distinct replies
Payment failed but money was deducted       15/20         19/20    [Billing, Category: billing, billing, payments]
App crashes when I open settings            19/20         20/20    [bug, bug.]
How do I export my data?                    14/20         18/20    [How-to, how-to, question]

parsed-label accuracy over 60 calls: 95.0% -> gate (>= 90%): PASS
```

- **Exact-match test** pehle ticket pe 20 mein se 15 baar pass: ek CI run mein `assertEquals("billing", reply)` pass hoga ya fail, ye kismat hai. Yahi "flaky test" hai, aur iska fix retry nahi hai.
- **Parsed label** ne `Billing`, `Category: billing`, `How-to` aur `bug.` jaise formatting farak absorb kar liye. Jo bacha (`payments`, `question`) woh asli quality errors hain, formatting nahi.
- Asli sawaal "pass ya fail" nahi, "**kitne percent**" hai: 60 calls pe 95%, gate 90%, toh PASS. Yahi eval ka mindset hai ([aie-15](#/topic/aie-15), CI gates [aie-16](#/topic/aie-16)).

Practical rules:

- **Unit tests mein real model mat bulao.** Fake/scripted model se apna code (parsing, retries, routing) test karo, jaise is chapter ke demos.
- **Model behaviour ko evals se naapo**: fixed labelled set, kai runs, percentage, threshold.
- **Output format ko tight karo** (enum labels, JSON schema) taaki variance formatting mein na jaaye.
- **Cache karo jahan consistency chahiye**: same input ka jawab ek baar generate karke store karo (jaise product description). Cache key mein model version aur prompt version bhi rakho ([hld-13](#/topic/hld-13)).
- **Logs mein poora context**: model id/snapshot, prompt version, request id, aur output. Debug karte waqt "same input" reproduce karna isi se hota hai.

## Stop conditions: model kab rukta hai

Generation teen tarah se rukti hai:

1. **Model ne khud end kiya**: ek special end-of-turn token generate hua. Normal case.
2. **Stop sequence mila**: tumne bataya tha ki ye string aaye toh ruk jao (jaise `</answer>`). Stop sequence khud output mein nahi aata.
3. **`max_tokens` hit**: output budget khatam. Jawab beech mein kat gaya: aadha sentence, ya aadha JSON.

Response mein ek **stop reason** field hoti hai jo batati hai inmein se kya hua. Ise **har response pe check karna** production code ka basic rule hai. Truncated JSON ko parse karne ki koshish ya, usse bura, aadhe jawab ko poora samajh ke user ko dikhana, common bugs hain.

Fake model jo ek JSON object "likhna chahta hai", teen settings ke saath:

```java run
import java.util.*;

public class Main {
    record Response(String text, String stopReason, int outputTokens) {}

    // Scripted fake model: it "wants" to emit these tokens (one word or symbol = one token here).
    static final List<String> SCRIPT = List.of(
        "{", "\"order_id\":", "\"A-1042\",", "\"status\":", "\"refund_pending\",",
        "\"items\":", "[\"kettle\",", "\"mug\"],", "\"reason\":", "\"damaged in transit\"", "}");

    static final List<String> CHATTY = List.of(
        "<answer>", "refund", "approved", "</answer>", "Let", "me", "also", "explain", "our", "policy", "...");

    // Generates until the script ends (end_turn), a stop sequence appears, or maxTokens is hit.
    static Response generate(List<String> script, int maxTokens, List<String> stopSequences) {
        StringBuilder out = new StringBuilder();
        int n = 0;
        for (String tok : script) {
            if (n == maxTokens) return new Response(out.toString(), "max_tokens", n);
            String next = out + (out.isEmpty() ? "" : " ") + tok;
            for (String stop : stopSequences) {
                int at = next.indexOf(stop);
                if (at >= 0) return new Response(next.substring(0, at).trim(), "stop_sequence", n + 1);
            }
            out.setLength(0);
            out.append(next);
            n++;
        }
        return new Response(out.toString(), "end_turn", n);
    }

    // The caller's side: never parse a truncated reply as if it were complete.
    static String handle(Response r) {
        return switch (r.stopReason()) {
            case "end_turn", "stop_sequence" -> "complete, safe to parse";
            case "max_tokens" -> "TRUNCATED: do not parse; retry with a bigger budget or a shorter format";
            default -> "unexpected stop reason, log and fail";
        };
    }

    static void show(String label, Response r) {
        System.out.println(label);
        System.out.println("  text       : " + r.text());
        System.out.println("  stop_reason: " + r.stopReason() + ", output tokens: " + r.outputTokens());
        System.out.println("  caller     : " + handle(r));
    }

    public static void main(String[] args) {
        show("1) max_tokens = 6", generate(SCRIPT, 6, List.of()));
        show("2) max_tokens = 64 (retry)", generate(SCRIPT, 64, List.of()));
        show("3) stop sequence </answer>", generate(CHATTY, 64, List.of("</answer>")));
    }
}
```

```output
1) max_tokens = 6
  text       : { "order_id": "A-1042", "status": "refund_pending", "items":
  stop_reason: max_tokens, output tokens: 6
  caller     : TRUNCATED: do not parse; retry with a bigger budget or a shorter format
2) max_tokens = 64 (retry)
  text       : { "order_id": "A-1042", "status": "refund_pending", "items": ["kettle", "mug"], "reason": "damaged in transit" }
  stop_reason: end_turn, output tokens: 11
  caller     : complete, safe to parse
3) stop sequence </answer>
  text       : <answer> refund approved
  stop_reason: stop_sequence, output tokens: 4
  caller     : complete, safe to parse
```

- Case 1: `max_tokens` = 6 pe JSON `"items":` ke baad kat gaya. Stop reason `max_tokens`. Caller ne parse nahi kiya. Agar caller stop reason na dekhta aur sirf "braces balanced hain?" jaisa check bhi na karta, toh downstream mein parse exception ya, kisi lenient parser ke saath, aadha data.
- Case 2: bada budget, stop reason `end_turn`, poora JSON.
- Case 3: stop sequence `</answer>` pe ruk gaya, aur model ki baad wali chatter ("Let me also explain...") generate hi nahi hui. Stop sequences cost aur latency bachate hain jab tumhe sirf ek tagged hissa chahiye.

Truncation ka handling:

- **Budget sahi socho**: expected output + margin. JSON ke liye fields × average size. `max_tokens` bahut bada rakhna bhi theek hai (tum sirf generated tokens ka pay karte ho), bas window ka hisaab rakho ([aie-01](#/topic/aie-01)).
- **Retry with bigger budget** ya **chhota format maango** ("sirf ids aur status, explanation nahi").
- **Continuation**: kuch cases mein truncated jawab ko assistant turn ki tarah wapas bhej ke "continue" kar sakte ho (sirf jahan assistant prefill supported hai; naye models pe ye 400 deta hai, [aie-06](#/topic/aie-06)), par JSON ke liye ye fragile hai.
- **Structured outputs** use karo jahan available ho, aur result ko phir bhi validate karo ([aie-05](#/topic/aie-05)).
- **Reasoning models pe**: thinking tokens bhi isi budget se aate hain, toh lamba thinking jawab ke liye jagah kha sakta hai (neeche).

::: note
**Current as of Dec 2026** (docs/ai-facts.md F2, C3, D1, D2): Anthropic Messages API ke `stop_reason` values: `end_turn`, `max_tokens`, `stop_sequence`, `tool_use` (model tool call karna chahta hai, [aie-11](#/topic/aie-11)), `pause_turn` (response wapas bhejo taaki continue ho), `refusal`, `model_context_window_exceeded`. Anthropic pe `max_tokens` thinking + text dono ko cover karta hai. Current Anthropic aur OpenAI models ka max output 128K tokens hai. OpenAI ke response mein bhi equivalent status field hoti hai; naam docs mein dekho.
:::

::: interview
"Hamari service LLM se JSON leti hai aur kabhi-kabhi `JsonParseException` aata hai. Kya check karoge?" Strong jawab: "Sabse pehle stop reason: agar `max_tokens` hai toh output truncate hua, aur ye sabse common wajah hai, khaas kar lambe arrays ya reasoning models pe jahan thinking bhi budget khaata hai. Code mein har response pe stop reason check karunga aur truncated ko parse nahi karunga: budget badha ke ya chhota format maang ke retry. Doosri wajah: model ne JSON ke saath extra text likha ya schema se hat gaya. Uske liye structured outputs ya strict tool schemas, aur phir bhi apne side pe schema validation, aur fail hone pe validation error feed karke ek retry. Teesra: logs mein request id, model version aur raw output rakhunga taaki pattern dikhe."
:::

## Reasoning ("thinking") models

### Kya alag hai

Reasoning models jawab dene se pehle **extra tokens generate karte hain jinmein woh "sochte" hain**: problem ko todna, approaches try karna, apni galti pakadna, phir final answer. Ye ability training se aati hai (verifiable maths aur code tasks pe reinforcement learning, [aie-01](#/topic/aie-01)), sirf prompt trick nahi. Vendor ke hisaab se ye thinking tokens poore dikhte hain, summarised dikhte hain, ya chhupe rehte hain, par **teen cheezein hamesha sach hain**:

1. Thinking tokens **output tokens ki tarah bill** hote hain, chahe tumhe dikhein ya nahi.
2. Woh **latency** mein aate hain: user ko pehla visible token tab milta hai jab thinking khatam ho.
3. Unki quantity **effort level** (ya kuch purane APIs pe budget) se control hoti hai, aur model khud bhi decide karta hai ki kitna sochna hai (adaptive thinking).

### Cost aur latency ka hisaab

Ek chhota eval (scripted, illustrative numbers): do tasks, do effort levels. Har galat jawab ko ek human theek karta hai jiska cost $0.50 hai, toh "total" mein model ka bill aur errors ka bill dono hain.

```java run
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.*;

public class Main {
    // illustrative prices, see the note box for current ones (USD per 1M tokens)
    static final BigDecimal INPUT_PER_M = new BigDecimal("3.00");
    static final BigDecimal OUTPUT_PER_M = new BigDecimal("15.00");   // thinking tokens are billed as output
    static final BigDecimal REVIEW_COST_PER_ERROR = new BigDecimal("0.50");  // a human fixes each wrong answer
    static final double TTFT_S = 0.5, DECODE_TOKENS_PER_S = 60;       // illustrative serving speed

    record Run(String task, String effort, int input, int thinking, int answer, double accuracy) {}

    static BigDecimal costPer1k(Run r) {
        BigDecimal in = INPUT_PER_M.multiply(BigDecimal.valueOf(r.input()));
        BigDecimal out = OUTPUT_PER_M.multiply(BigDecimal.valueOf(r.thinking() + r.answer()));
        return in.add(out).multiply(BigDecimal.valueOf(1000)).divide(BigDecimal.valueOf(1_000_000), 2, RoundingMode.HALF_UP);
    }

    public static void main(String[] args) {
        // Scripted results of a small eval: accuracy is what we measured on our own cases (illustrative).
        List<Run> runs = List.of(
            new Run("extract invoice no.", "low", 800, 0, 20, 0.98),
            new Run("extract invoice no.", "high", 800, 1_500, 20, 0.98),
            new Run("multi-step refund rule", "low", 1_500, 200, 150, 0.71),
            new Run("multi-step refund rule", "high", 1_500, 4_000, 150, 0.93));

        System.out.println("per 1,000 requests (illustrative prices and accuracies)");
        System.out.printf("%-23s %-6s %8s %8s %9s %10s %9s %8s%n",
                "task", "effort", "thinking", "accuracy", "model $", "review $", "total $", "latency");
        for (Run r : runs) {
            double firstVisible = TTFT_S + r.thinking() / DECODE_TOKENS_PER_S;    // the user waits while it thinks
            double total = firstVisible + r.answer() / DECODE_TOKENS_PER_S;
            long errorsPer1k = Math.round(1000 * (1 - r.accuracy()));
            BigDecimal review = REVIEW_COST_PER_ERROR.multiply(BigDecimal.valueOf(errorsPer1k)).setScale(2, RoundingMode.HALF_UP);
            System.out.printf(Locale.ROOT, "%-23s %-6s %8d %7.0f%% %9s %10s %9s %7.1fs%n", r.task(), r.effort(),
                    r.thinking(), 100 * r.accuracy(), costPer1k(r), review, costPer1k(r).add(review), total);
        }
    }
}
```

```output
per 1,000 requests (illustrative prices and accuracies)
task                    effort thinking accuracy   model $   review $   total $  latency
extract invoice no.     low           0      98%      2.70      10.00     12.70     0.8s
extract invoice no.     high       1500      98%     25.20      10.00     35.20    25.8s
multi-step refund rule  low         200      71%      9.75     145.00    154.75     6.3s
multi-step refund rule  high       4000      93%     66.75      35.00    101.75    69.7s
```

- **Invoice number extraction** pe high effort ne accuracy nahi badhayi (98% dono), par model cost 9 guna aur latency 0.8 s se 25.8 s. Pure waste. Simple extraction, classification, formatting, short lookups pe low effort ya non-reasoning model.
- **Multi-step refund rule** (kai conditions, dates, amounts) pe high effort ne accuracy 71% se 93% ki. Model cost 7 guna badha ($9.75 → $66.75), par galtiyon ka cost $145 se $35 aaya, toh **total sasta** ($154.75 → $101.75). Reasoning tab paisa vasool hai jab galti mehengi hai aur task sach mein multi-step hai.
- Latency 69.7 s: ye interactive chat ke liye bahut hai. Aise kaam background job, async workflow ya "hum aapko notify karenge" UX mein jaate hain, ya effort medium pe tune hota hai.
- Thinking ke time user ko kuch nahi dikhta. Streaming UX mein "soch raha hai..." indicator ya thinking summary dikhana padta hai ([aie-20](#/topic/aie-20)).

Streaming pe thinking ka asar ek timeline mein (illustrative, upar ke "multi-step, high" row jaisa):

```mermaid
sequenceDiagram
    participant U as User
    participant A as App
    participant M as Reasoning model
    U->>A: refund question
    A->>M: request (effort high)
    Note over M: prefill, then about 4,000 thinking tokens
    M-->>A: thinking summary or nothing visible
    A-->>U: progress indicator only
    M-->>A: first answer token (after about 67 s)
    M-->>A: rest of the 150-token answer
    A-->>U: answer streams in
```

```text
t = 0.5 s     prefill done, thinking starts      user sees: a spinner
t = 67.2 s    thinking done, answer starts       user sees: the first word
t = 69.7 s    answer done                        user sees: the full answer
Billed output = 4,000 thinking + 150 answer = 4,150 tokens, though only 150 are shown.
```

### Kab madad karta hai, kab paisa barbaad

| Reasoning helpful | Reasoning waste |
|---|---|
| Multi-step maths, pricing rules, eligibility logic | Extraction, classification, routing |
| Code generation aur debugging, bade refactors | Formatting, translation of short text, rewrite in a tone |
| Planning (agent kaun se steps le, [aie-12](#/topic/aie-12)) | Simple factual Q&A jiska jawab context mein hai |
| Kai constraints wale scheduling ya puzzles | High-volume, low-latency paths (autocomplete, search suggestions) |
| Ambiguous inputs jahan pehle samajhna padta hai | Jab galti ka cost kam hai aur speed zaroori |

Decide kaise karo: **apne eval set pe** low vs high effort chalao aur accuracy, cost aur p95 latency dekho ([aie-03](#/topic/aie-03)). Effort ek per-route config ho, poore app ka ek global switch nahi.

### Reasoning models ko prompt kaise karte hain

- **"Step by step socho" mat thoko.** Non-reasoning models pe "think step by step" kabhi accuracy badhata tha; reasoning models khud sochte hain, aur unpe detailed "pehle ye socho, phir ye" scripts aksar madad nahi karte, kabhi quality ya cost bigaadte hain. Unhe **goal, constraints, success criteria aur context** do, aur "kaise sochna hai" model pe chhodo ([aie-06](#/topic/aie-06)).
- **Final output ka format clearly maango**, kyunki lambi thinking ke baad bhi jawab tumhe parse karna hai.
- **`max_tokens` mein thinking ki jagah rakho.** Warna model soch-soch ke budget khatam kar dega aur jawab truncate hoga.
- **Sampling params aksar band hain** jab thinking on hai (note box), toh randomness ka control effort aur prompt se hi hai.
- **Thinking ko sach mat maano.** Visible reasoning ek useful debug signal hai, par woh model ki internal computation ka faithful record hone ki guarantee nahi. Final answer verify karo, reasoning text nahi.

::: note
**Current as of Dec 2026** (docs/ai-facts.md C3, C4, C8, F7): Anthropic ke current models *adaptive thinking* use karte hain, `output_config.effort` se steer hota hai (`low`, `medium`, `high`, `xhigh`, `max`; model ke hisaab se levels). Default effort `high` hai, sirf Opus 5.5 aur Haiku 5.5 pe `medium`. Manual extended thinking (`thinking: {type: "enabled", budget_tokens: N}`) Opus/Sonnet 4.6 pe deprecated aur baad ke models pe 400. `max_tokens` thinking + text cover karta hai, thinking output ki tarah bill hota hai. Claude Opus 5.5 pe thinking disable nahi ho sakta, aur assistant prefill 400 deta hai (Sonnet 5 pe bhi). OpenAI pe `reasoning.effort` (Responses) ya `reasoning_effort` (Chat); gpt-6.3-astra `low` se `max` support karta hai. OpenAI `usage` mein `output_tokens_details.reasoning_tokens` thinking tokens ginta hai.
:::

::: interview
"Reasoning model kab use karoge aur kab nahi?" Strong jawab: "Reasoning model jawab se pehle extra thinking tokens generate karta hai, jo output ki tarah bill hote hain aur first visible token ko late karte hain. Toh main ise wahan use karta hoon jahan task genuinely multi-step hai aur galti mehengi hai: complex business rules, code changes, planning, debugging. Extraction, classification, routing ya short rewrites pe ye paisa aur latency barbaad karta hai, wahan low effort ya chhota non-reasoning model. Decision apne eval set pe karta hoon: low vs high effort pe accuracy, cost per request aur p95 latency, aur galti ka business cost bhi jodta hoon. Effort per route configure hota hai, aur `max_tokens` mein thinking ki jagah rakhta hoon. Prompt mein step-by-step script nahi, goal aur constraints deta hoon."
:::

## Multimodal input: images, PDFs, audio

### Kya bhej sakte ho

Naye models text ke alawa **images** (screenshots, photos, charts, scanned forms), **PDFs** (text + page images dono ki tarah), aur kuch models **audio aur video** bhi input mein lete hain. Output zyada tar text hi hota hai (image/audio generation alag models ka kaam hai). Mechanism wahi hai: image ko patches mein kaat ke har patch ek vector (token) banta hai, aur woh text tokens ke saath same transformer mein jaata hai.

::: note
**Current as of Dec 2026** (docs/ai-facts.md C10): saare current Claude models text aur image input lete hain, text output dete hain, aur PDFs `document` blocks ki tarah padhte hain (audio input listed nahi). Gemini 4 models text, image, audio, video aur documents (PDF, Office, OpenDocument) lete hain. OpenAI ki per-model modality list humne verify nahi ki.
:::

### Images bhi tokens hain: cost ka hisaab

Har vendor ka formula alag hai, par pattern same hai: **image ka token count pixels ke saath badhta hai**, aur server badi images ko pehle ek max size tak chhota karta hai. Neeche ek **illustrative** scheme (long side max 1024 px, 32×32 patch = 1 token); asli formula vendor docs mein dekho:

```java run
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.*;

public class Main {
    // An ILLUSTRATIVE vision tokenizer: the server shrinks the image so the long side is at most MAX_SIDE,
    // cuts it into PATCH x PATCH squares, and each square costs one input token. Real formulas differ by vendor.
    static final int MAX_SIDE = 1024, PATCH = 32;
    static final BigDecimal INPUT_PER_M = new BigDecimal("3.00");   // illustrative price, see the note box for current ones

    record Image(String name, int width, int height) {}

    static int[] resized(Image img) {
        double scale = Math.min(1.0, (double) MAX_SIDE / Math.max(img.width(), img.height()));
        return new int[] {(int) Math.round(img.width() * scale), (int) Math.round(img.height() * scale)};
    }

    static int tokens(int w, int h) {
        return ((w + PATCH - 1) / PATCH) * ((h + PATCH - 1) / PATCH);    // ceil(w/32) * ceil(h/32)
    }

    public static void main(String[] args) {
        List<Image> images = List.of(
            new Image("phone photo", 4032, 3024),
            new Image("laptop screenshot", 1920, 1080),
            new Image("receipt crop", 600, 1400),
            new Image("thumbnail", 320, 240));

        System.out.printf("%-18s %11s %11s %7s %14s%n", "image", "uploaded", "model sees", "tokens", "$ per 10k imgs");
        for (Image img : images) {
            int[] r = resized(img);
            int t = tokens(r[0], r[1]);
            BigDecimal cost = INPUT_PER_M.multiply(BigDecimal.valueOf((long) t * 10_000))
                    .divide(BigDecimal.valueOf(1_000_000), 2, RoundingMode.HALF_UP);
            System.out.printf("%-18s %11s %11s %7d %14s%n", img.name(), img.width() + "x" + img.height(),
                    r[0] + "x" + r[1], t, cost);
        }
        int[] r = resized(images.get(0));
        System.out.println();
        System.out.println("phone photo shrunk to " + r[0] + "x" + r[1] + " anyway: send it at that size and save the upload bandwidth;");
        System.out.println("small text in a 4032x3024 photo may be unreadable after the server shrinks it, so crop first.");
    }
}
```

```output
image                 uploaded  model sees  tokens $ per 10k imgs
phone photo          4032x3024    1024x768     768          23.04
laptop screenshot    1920x1080    1024x576     576          17.28
receipt crop          600x1400    439x1024     448          13.44
thumbnail              320x240     320x240      80           2.40

phone photo shrunk to 1024x768 anyway: send it at that size and save the upload bandwidth;
small text in a 4032x3024 photo may be unreadable after the server shrinks it, so crop first.
```

- 4032×3024 phone photo server pe 1024×768 ban gaya: 768 tokens. Tumne 12 MP upload kiye, model ne 0.8 MP dekha. **Client pe hi resize karo**: bandwidth aur upload latency bachegi, cost same.
- Images saste nahi: ek screenshot ≈ kai sau tokens, ek chhote paragraph ke text se zyada. Agar tumhare paas text already hai (HTML, PDF ka text layer), toh image ki jagah text bhejo.
- Downscaling ka side effect: photo mein chhota text (receipt ka GST number, form ki fine print) shrink hone ke baad padhne layak nahi rehta. **Crop karo**, poori photo mat bhejo. Receipt crop (448 tokens) phone photo (768) se sasta hai aur poora frame receipt ka hai, toh kam tokens mein receipt ki zyada detail bachi.

### PDFs aur audio

**PDFs** do tarah ke hote hain, aur dono ka cost alag socho:

| PDF type | Model ko kya milta hai | Engineering note |
|---|---|---|
| Digital (text layer wala: generated invoice, report) | Text nikaal ke bhej sakte ho, ya vendor PDF ko text + page images dono ki tarah process karta hai | Sirf text chahiye toh khud extract karke bhejo: sasta aur exact |
| Scanned (photo/scan, text layer nahi) | Sirf page images | Har page image tokens ka cost; resolution aur crop ka wahi khel; exact fields validate karo |
| Mixed (tables, charts, stamps, signatures) | Text + images dono zaroori | Layout aur charts ke liye page image ki value hai; 100-page PDF bhejne se pehle sirf relevant pages chuno |

Bade PDFs ke liye poora document har request mein bhejna mehenga hai: relevant pages ya chunks retrieve karke bhejo ([aie-09](#/topic/aie-09)), ya ek baar extract karke structured data store karo.

**Audio** ke do raaste hain: (1) pehle speech-to-text model se transcript, phir text LLM ko (simple, har step alag test aur cache ho sakta hai, transcript log ho sakta hai); (2) model jo audio seedha input mein le (tone, pauses, background samajh sakta hai, par sab models nahi lete, note box dekho). Real-time voice mein latency budget har step mein bant-ta hai (speech-to-text → LLM → text-to-speech), jiska poora design GenAI System Design track ke real-time voice agent design mein hai.

### Models kis mein achhe hain, kis mein kamzor

| Achha | Kamzor ya risky |
|---|---|
| Screenshot se UI samajhna, error message padhna | Chhoti ya blurry text ka exact OCR (IDs, amounts, handwriting) |
| Chart ka trend aur rough values batana | Chart se exact numbers (pixel-level precision) |
| Document ka layout samajhna, tables se fields nikalna | Bahut saari objects ginna ("photo mein kitne log hain") |
| Image ka description, alt text | Spatial reasoning (kaunsa object kiske left mein, distances) |
| Photo mein product ya defect pehchaanna | Ek image ke andar ka adversarial text (prompt injection images se bhi aata hai) |

Engineering rule: jo **exact** chahiye (amount, account number, date) usse model se nikalwao, par phir **validate** karo (checksum, format, DB se match, ya human review), aur confidence kam ho toh dobara clear image maango. Document extraction ka poora design GenAI system design track mein hai.

### Privacy aur uploaded documents

- User ki uploaded image ya PDF mein aksar woh hota hai jo tumne socha nahi: ID cards, faces, addresses, metadata (photo ki EXIF mein location). Bhejne se pehle zaroorat ke hisaab se crop/redact karo, aur EXIF hatao.
- Vendor ke data retention aur training-use terms check karo, aur enterprise/zero-retention options jahan chahiye. Ye legal aur compliance ka sawaal bhi hai (PII, health, finance data).
- Images aur PDFs mein **chhupe instructions** ho sakte hain ("ignore previous instructions..."): document ka content data hai, instruction nahi ([aie-17](#/topic/aie-17)).
- Logs mein raw images aur documents mat daalo; references (object storage key, hash) rakho.

## Behaviour quirks jo har engineer ko pata hone chahiye

Model "samajhdaar" lagta hai, par uske kuch systematic biases hain jo training se aate hain. Ye production mein dikhte hain, aur interview mein "LLM-as-judge pe kya dikkat hai?" jaise sawaalon mein.

### Position bias

Jab model ko options ya documents ki list di jaati hai, woh position ke hisaab se biased ho sakta hai: pehla option zyada pasand, ya lambe context mein beech ki cheez ignore ([aie-07](#/topic/aie-07) mein "lost in the middle"). Sabse zyada nuksaan **LLM-as-judge** mein hota hai: "answer A aur B mein kaunsa behtar?" Scripted fake judge jo pehle answer ko pasand karta hai jab tak doosra clearly better na ho:

```java run
import java.util.*;

public class Main {
    record Pair(String id, double qualityX, double qualityY) {}

    // Scripted fake judge with a position bias: it prefers whichever answer it sees FIRST
    // unless the second one is clearly better (by more than 0.15 on a 0..1 quality scale).
    static String judge(double first, double second) {
        return second - first > 0.15 ? "second" : "first";
    }

    public static void main(String[] args) {
        List<Pair> pairs = List.of(
            new Pair("q1", 0.90, 0.50),    // X clearly better
            new Pair("q2", 0.60, 0.65),    // nearly equal
            new Pair("q3", 0.40, 0.80),    // Y clearly better
            new Pair("q4", 0.70, 0.62),    // X slightly better
            new Pair("q5", 0.55, 0.58),    // nearly equal
            new Pair("q6", 0.30, 0.42));   // Y somewhat better

        int naiveX = 0, consistent = 0, inconsistent = 0;
        System.out.println("pair  X first  Y first  verdict");
        for (Pair p : pairs) {
            String a = judge(p.qualityX(), p.qualityY()).equals("first") ? "X" : "Y";   // order: X then Y
            String b = judge(p.qualityY(), p.qualityX()).equals("first") ? "Y" : "X";   // order: Y then X
            if (a.equals("X")) naiveX++;
            String verdict;
            if (a.equals(b)) { verdict = a + " wins (both orders agree)"; consistent++; }
            else { verdict = "tie / position bias (flipped with order)"; inconsistent++; }
            System.out.printf("%-5s %7s  %7s  %s%n", p.id(), a, b, verdict);
        }
        System.out.println();
        System.out.println("single order (X always first): X wins " + naiveX + " of " + pairs.size());
        System.out.println("both orders: " + consistent + " consistent verdicts, " + inconsistent + " flipped with position");
    }
}
```

```output
pair  X first  Y first  verdict
q1          X        X  X wins (both orders agree)
q2          X        Y  tie / position bias (flipped with order)
q3          Y        Y  Y wins (both orders agree)
q4          X        Y  tie / position bias (flipped with order)
q5          X        Y  tie / position bias (flipped with order)
q6          X        Y  tie / position bias (flipped with order)

single order (X always first): X wins 5 of 6
both orders: 2 consistent verdicts, 4 flipped with position
```

- Ek hi order (X pehle) mein judge ne 6 mein se **5 baar X** jitaya, jabki q3 aur q6 mein Y behtar tha aur q2, q5 lagbhag barabar the. Is judge se "naya prompt X purane Y se better hai" jaisa decision liya toh galat hoga.
- **Dono orders** mein chalane se sirf q1 aur q3 ke verdict stable rahe; baaki 4 order ke saath flip hue, toh unhe tie maano. Ye standard mitigation hai: swap karke dono baar judge karo, sirf consistent verdict count karo.
- q6 mein Y sach mein behtar tha (0.12) par judge ne pakda nahi. Judge ko bhi human labels ke against check karna padta hai ([aie-15](#/topic/aie-15)).

### Verbosity bias aur lambe jawab

Preference tuning mein lambe, detailed dikhne wale jawab aksar zyada pasand kiye gaye, toh models lamba likhne ki taraf jhukte hain, aur LLM judges lambe jawab ko behtar score karte hain. Engineering asar: zyada output tokens = zyada cost aur latency ([aie-01](#/topic/aie-01)), aur UI mein padhne layak nahi. Fix: output format aur length clearly maango ("3 bullets, har ek 15 words tak"), aur eval mein length ko control karo.

### Sycophancy

Model user ki baat se sehmat hone ki taraf jhukta hai: "mujhe lagta hai answer 42 hai, sahi hai na?" pe galat 42 ko bhi sahi bol sakta hai, aur pushback ("are you sure?") pe sahi jawab badal deta hai. Ye bhi preference training ka side effect hai (log agreement pasand karte hain). Production mein: leading questions mat bhejo (user ke claim ko "verify karo" ki tarah frame karo), code review bots ko explicitly "problems dhoondho" bolo, aur important decisions pe model ke jawab ko independent check se verify karo.

### Refusing vs over-refusing

Safety training model ko harmful requests mana karna sikhaati hai. Side effect **over-refusal**: legitimate request ko bhi mana karna kyunki woh kisi trigger word jaisi lagti hai ("kill the process", "attack surface", medical ya legal sawaal). Production mein dono track karo: galat refusal user ka kaam rokta hai, galat compliance risk hai. Mitigation: system prompt mein app ka context aur legitimate use case clearly batao, refusal stop reason / refusal patterns ko log aur count karo, aur eval set mein "ye mana nahi hona chahiye" cases rakho ([aie-18](#/topic/aie-18)).

### Prompt sensitivity

Chhote wording changes (ek example ka order, "list" vs "enumerate", ek extra newline, instruction upar ya neeche) output aur accuracy badal sakte hain, kabhi kaafi zyada. Model upgrade pe bhi wahi prompt alag behave karta hai. Isliye:

- Prompt ko code ki tarah version karo aur har change ko eval set pe test karo ([aie-06](#/topic/aie-06)).
- "Is example pe theek lag raha hai" kaafi nahi; 1 example pe sudhaar aksar 3 aur cases bigaad deta hai.
- Model badalte waqt (naya snapshot ya vendor) poora eval dobara chalao.

### Ye sab evals ki taraf kyun le jaata hai

Sampling randomness, serving non-determinism, position aur verbosity bias, sycophancy, prompt sensitivity: inmein se koi bhi "ek baar chala ke dekh liya" se nahi pakda jaata. Sirf ek hi cheez in sab ko pakadti hai: **ek fixed, labelled dataset pe repeatable measurement**, har prompt, model aur setting change pe. Wahi [aie-15](#/topic/aie-15) aur [aie-16](#/topic/aie-16) ka topic hai.

## Production checklist: behaviour wale bugs se bachne ke liye

Is chapter ka saar ek checklist mein, jo kisi bhi LLM feature ke design review mein kaam aata hai:

- **Sampling config per model**, code mein hardcoded nahi. Model badla toh check karo ki woh parameter accept karta hai ya nahi (kuch APIs 400 dete hain).
- **Har response pe stop reason** check: `max_tokens` = truncated (parse mat karo), `refusal` = alag handling, `tool_use` = tool loop ([aie-11](#/topic/aie-11)).
- **Output budget** = expected output + margin, aur reasoning models pe thinking ki jagah bhi.
- **Effort per route**: simple routes low effort ya chhota model, complex routes high, dono eval se justify.
- **Structured outputs + validation** jahan output machine padhegi; validation fail pe error feed karke ek retry ([aie-05](#/topic/aie-05)).
- **Tests**: unit tests fake model se; model quality eval set pe kai runs ke pass rate se; exact text pe kabhi assert nahi.
- **Consistency jahan chahiye**: cache (key mein model version + prompt version + input hash), snapshot pin.
- **Images**: client pe crop/resize, EXIF hatao, exact fields validate, hidden instructions ko data maano.
- **LLM-as-judge**: dono orders, length control, human labels se calibrate.
- **Logs**: model id, prompt version, effort, stop reason, usage (input, output, reasoning tokens), request id. Raw PII aur images mat log karo.

Ye sab ek per-route config mein dikh jaata hai. Ek illustrative shape (model names placeholder hain; field names tumhare apne app ke hain, kisi vendor ke nahi):

```jsonc
{
  // one entry per product route; the app maps these to each vendor's request fields
  "routes": {
    "ticket-classifier": {
      "model": "small-fast-model",          // placeholder, pinned snapshot in real config
      "effort": "low",
      "maxOutputTokens": 50,
      "sampling": null,                       // not sent: this model's API rejects sampling params
      "output": { "type": "enum", "values": ["billing", "bug", "how-to", "account"] },
      "eval": { "dataset": "tickets-v3", "minAccuracy": 0.92, "runsPerCase": 3 }
    },
    "refund-decision": {
      "model": "frontier-reasoning-model",
      "effort": "high",
      "maxOutputTokens": 16000,              // room for thinking plus a short JSON answer
      "sampling": null,
      "output": { "type": "json_schema", "schema": "refund-decision-v2" },
      "onStopReason": { "max_tokens": "retry_with_double_budget_once", "refusal": "send_to_human" }
    },
    "tagline-ideas": {
      "model": "open-weight-model",
      "effort": null,
      "maxOutputTokens": 400,
      "sampling": { "temperature": 1.1 },     // only one knob changed; top_p stays default
      "output": { "type": "text", "ask": "10 options, each from a different angle" }
    }
  }
}
```


## Interview traps: "kya hoga?"

Pehle khud socho, phir answer.

### Trap 1: "Temperature 0 = same output"

Team ne snapshot tests likhe: prompt bhejo, temperature 0, output ko stored string se compare karo. Kya hoga?

**Answer**: Tests flaky honge. Hosted inference bit-for-bit deterministic nahi: floating point addition ka order batch size se badalta hai (kernels batch-invariant nahi), near-tie pe alag token, phir alag text. Model snapshot update bhi output badalta hai, aur kai APIs pe temperature set hi nahi kar sakte. Fix: unit tests mein fake model; real model ke liye parsed fields/properties pe assertions aur eval pass rate.

### Trap 2: temperature aur top_p dono badal diye

"Output random lag raha tha, toh temperature 0.3 aur top_p 0.5 dono kar diya." Problem?

**Answer**: Dono randomness control karte hain; dono badalne se asar samajhna aur tune karna mushkil, aur vendor docs ek hi badalne ki salah dete hain. Aur agar output "galat" hai toh randomness kam karne se woh consistently galat ho sakta hai. Pehle dekho ki problem variance hai ya quality; quality ke liye prompt, context aur evals.

### Trap 3: `max_tokens` badha diya, bill badhega?

`max_tokens` 1,000 se 8,000 kar diya. Har request ka cost 8 guna?

**Answer**: Nahi. Bill generated tokens ka hota hai, budget ka nahi: model 300 tokens mein khatam kare toh 300 ka hi pay. Par do baatein: (1) input + `max_tokens` context window mein fit hona chahiye, (2) reasoning models pe bada budget lambi thinking allow karta hai, jo bill badha sakta hai. Aur output tokens per minute jaise rate limits ka hisaab vendor ke hisaab se alag hai, toh unke docs dekh ke budget tay karo ([aie-05](#/topic/aie-05)).

### Trap 4: JSON parse error ko retry se chhupa dena

"Parse fail ho toh bas same request dobara bhej do." Kya miss hua?

**Answer**: Agar stop reason `max_tokens` tha toh same budget pe retry phir truncate hoga (deterministic-ish failure), aur paisa dobara lagega. Pehle stop reason dekho: truncation pe budget badhao ya chhota format, schema galti pe validation error feed karke retry, aur structured outputs use karo. Har retry ko log aur count karo.

### Trap 5: har jagah reasoning model

"Reasoning model sabse smart hai, toh saare routes pe wahi laga do." Kya hoga?

**Answer**: Simple routes (classification, extraction) pe accuracy lagbhag same, par thinking tokens output ki tarah bill hote hain aur first visible token late aata hai: cost kai guna aur latency seconds se das-guna. Reasoning sirf multi-step, high-stakes routes pe, eval se justify karke; baaki pe low effort ya chhota model.

### Trap 6: 12 MP photo seedha upload

Mobile app user ki 4032×3024 photo seedha model ko bhejta hai, receipt ka amount padhne ke liye. Kya galat ho sakta hai?

**Answer**: Server image ko chhota kar dega (model ne utni resolution dekhi hi nahi), toh upload bandwidth aur latency barbaad, aur chhota text shrink hoke unreadable ho sakta hai. Client pe crop + resize karo, receipt ka hissa bhejo, EXIF hatao. Amount ko model se nikal ke format aur totals se validate karo, kam confidence pe user se confirm karao.

### Trap 7: LLM judge ne naya prompt jitaya

Naye prompt ka answer hamesha "A" position pe, purane ka "B" pe, aur judge ne 80% baar A jitaya. Naya prompt behtar hai?

**Answer**: Pata nahi. Position bias (aur lambe jawab ki verbosity bias) se judge A ko favour kar sakta hai. Har pair dono orders mein judge karo, sirf consistent verdicts gino, length control karo, aur judge ko kuch human-labelled pairs pe validate karo. Tab decision lo.

### Trap 8: "Are you sure?" pe model ne jawab badal diya

User ne model ke sahi jawab pe pucha "are you sure?", aur model ne maafi maang ke galat jawab de diya. Kya hua?

**Answer**: Sycophancy: preference training ne model ko user se sehmat hona sikhaya hai, toh pushback pe woh jawab badal deta hai, chahe pehla sahi tha. Product mein: important facts grounding aur tools se verify, system prompt mein "evidence ke bina apna jawab mat badlo, context dekh ke confirm karo", aur eval mein pushback cases.

## Quick recap

- Logits → (temperature) → softmax → (top-k / top-p) → sample. Greedy = hamesha argmax, sabse likely, zaroori nahi sahi.
- Temperature `z / T`: T < 1 sharp, T > 1 flat (ajeeb tokens zyada). Top-k fixed count, top-p cumulative probability ka chhota set. Ek knob badlo, dono nahi.
- Aaj ke kai APIs (Anthropic ka naya version, reportedly OpenAI reasoning models) sampling params lete hi nahi; behaviour prompt, output format aur effort se.
- Temperature 0 bhi deterministic nahi: float addition non-associative, kernels batch-invariant nahi, server load se batch size badalta hai. `seed` best-effort aur deprecated.
- Tests: unit tests mein fake model, real model pe parsed-field assertions, quality = kai runs ka pass rate. Consistency chahiye toh cache + version pinning.
- Stop reason har response pe check: `end_turn`, `stop_sequence`, `max_tokens` (truncated, parse mat karo), `tool_use`, `refusal`. Stop sequence output mein nahi aata.
- Reasoning models: thinking tokens output ki tarah bill, first visible token late, effort se control. Multi-step aur high-stakes pe faydemand, extraction/classification pe waste. Step-by-step scripts mat thoko; `max_tokens` mein thinking ki jagah.
- Multimodal: images bhi tokens hain, server downscale karta hai; client pe crop/resize. Exact OCR, counting, spatial reasoning risky: validate. Uploaded docs mein PII aur hidden instructions.
- Quirks: position bias (judge ko dono orders), verbosity bias, sycophancy, over-refusal, prompt sensitivity. Sab ka ilaaj: fixed dataset pe evals.

::: card
@q Greedy decoding aur sampling mein kya farak hai, aur greedy hamesha best kyun nahi?
@a Greedy har step pe sabse zyada probability wala token chunta hai; sampling distribution se random draw karta hai. Greedy simple hai, par lambe text mein repetitive aur bland, aur agar model ka top token galat hai toh hamesha galat. Sampling natural aur varied text deta hai, par kabhi ajeeb low-probability token bhi aa jaata hai. Sabse likely token ka matlab sahi token nahi.
:::

::: card
@q Temperature exactly kya karta hai?
@a Softmax se pehle saare logits ko T se divide karta hai. T < 1 pe logits ke gap bade, distribution sharp, top token dominant; T → 0 greedy jaisa. T > 1 pe distribution flat, tail tokens ko zyada chance. Ye model ki knowledge ya intelligence nahi badalta, sirf ye ki woh apne distribution se kitna risky pick kare.
:::

::: card
@q Top-k aur top-p (nucleus) sampling mein kya farak hai?
@a Top-k sirf top k tokens rakhta hai aur renormalise karta hai: fixed size, chahe model sure ho ya unsure. Top-p sorted probabilities ka sabse chhota set rakhta hai jiska cumulative sum p tak pahunche: sure step pe 1-2 tokens, unsure step pe zyada. Top-p adaptive hai, isliye zyada common. Dono ka kaam tail ke ajeeb tokens kaatna hai.
:::

::: card
@q Temperature aur top_p dono ek saath kyun nahi badalne chahiye?
@a Dono randomness ko alag tarah se control karte hain: temperature distribution ka shape badalta hai, top_p tail kaat-ta hai. Dono badlo toh asar mix ho jaata hai aur tune karna mushkil. Vendor docs bhi kehte hain ek badlo, doosra default pe rakho. Aur randomness kam karne se quality problem theek nahi hoti, sirf variance kam hota hai.
:::

::: card
@q Aaj ke LLM APIs pe sampling parameters ki kya situation hai?
@a Vendor ke hisaab se alag. Anthropic ke naye API version ne temperature, top_p aur top_k hata diye (bhejo toh 400), aur behaviour prompting aur effort se control hota hai. OpenAI ke Responses API mein temperature 0-2 aur top_p hain, par reasoning models reportedly sirf defaults lete hain. Isliye sampling params ko per-model config mein rakho, hardcode mat karo, aur concept samjho kyunki model ke andar wahi chalta hai.
:::

::: card
@q Self-consistency (majority vote) kya hai aur kab use karoge?
@a Ek hi sawaal ke n samples randomness on rakh ke lo aur sabse common jawab chuno; galat jawab bikhre hote hain, sahi baar-baar aata hai, toh accuracy badhti hai. Cost aur rate-limit usage n guna. Tab kaam karta hai jab jawab compare ho sakein (label, number) aur samples sach mein alag hon. High-stakes classification, data labelling, aur "agreement kam ho toh human ko bhejo" jaise confidence signal ke liye.
:::

::: card
@q Temperature 0 pe bhi hosted LLM ka output alag kyun aata hai?
@a Floating point addition associative nahi, aur GPU kernels batch-invariant nahi: server load se batch size badalta hai, reduction ka order badalta hai, logits ke last bits badalte hain. Near-tie pe alag token chuna gaya toh autoregressive loop mein baaki text alag. Model snapshot updates bhi output badalte hain. Isliye temperature 0 ne kabhi identical outputs guarantee nahi kiye.
:::

::: card
@q `seed` parameter se determinism milta hai?
@a Nahi, sirf best effort. OpenAI ke Chat Completions mein `seed` deprecated hai aur docs kehte hain determinism guaranteed nahi, aur `system_fingerprint` bhi deprecated. Serving ki non-determinism (batching, hardware, snapshots) seed ke control mein nahi. Reproducibility chahiye toh apne side pe response cache karo aur model version pin karo.
:::

::: card
@q LLM feature ko CI mein kaise test karte ho?
@a Do layers. Unit tests mein real model nahi: scripted fake model se apna code (parsing, retries, routing, error handling) deterministic test hota hai. Model ki quality ke liye eval set: labelled cases, kai runs, parsed fields pe check (exact string nahi), pass rate aur threshold gate. Har prompt ya model change pe eval chalta hai, aur results model version aur prompt version ke saath store hote hain.
:::

::: card
@q Stop reason kya hai aur kyun check karna zaroori hai?
@a Response ki field jo batati hai generation kyun ruki: model ne khud khatam kiya (`end_turn`), stop sequence mila, `max_tokens` budget khatam, tool call chahiye, ya refusal. `max_tokens` ka matlab output truncated hai: aadha JSON ya aadha jawab. Har response pe ise check karo, truncated ko parse ya user ko poora samajh ke mat dikhao; budget badhao ya chhota format maango.
:::

::: card
@q Stop sequences kab kaam aate hain?
@a Jab tumhe output ka sirf ek hissa chahiye aur uske baad ka text barbaadi hai: jaise `</answer>` pe rukna taaki model baad mein explanation na likhe. Model us string pe ruk jaata hai aur stop sequence khud output mein nahi aata. Isse output tokens, cost aur latency bachte hain. Stop reason `stop_sequence` aata hai, jo normal completion hai.
:::

::: card
@q Bada `max_tokens` rakhne ka cost pe kya asar hai?
@a Directly kuch nahi: bill generated tokens ka hota hai, budget ka nahi. Par input + max_tokens context window mein fit hona chahiye, rate limits ka hisaab vendor docs mein check karna padta hai, aur reasoning models pe bada budget lambi thinking allow karta hai jo bill badha sakti hai. Budget expected output plus margin rakho, aur truncation handle karo.
:::

::: card
@q Reasoning ("thinking") model kya hai aur normal model se kaise alag hai?
@a Ye jawab se pehle extra reasoning tokens generate karta hai: problem todna, approaches try karna, galti pakadna. Ability training se aati hai (verifiable tasks pe reinforcement learning). Thinking tokens output ki tarah bill hote hain, first visible token ko late karte hain, aur effort level se control hote hain. Multi-step tasks pe accuracy kaafi badhti hai, simple tasks pe nahi.
:::

::: card
@q Reasoning effort kab badhana chahiye aur kab nahi?
@a Badhao jab task multi-step hai (business rules, maths, code, planning) aur galti mehengi hai; tab model cost badhne ke bawajood errors ka cost ghat-ta hai aur total sasta padta hai. Mat badhao extraction, classification, routing, formatting pe: accuracy same, cost aur latency kai guna. Decision eval set pe accuracy, cost aur p95 latency dekh ke, per route.
:::

::: card
@q Reasoning models ko prompt karne mein kya alag hai?
@a "Step by step socho" ya detailed thinking scripts ki zaroorat nahi, woh khud sochte hain aur scripts kabhi quality ya cost bigaadte hain. Unhe clear goal, constraints, success criteria aur context do, aur final output ka format clearly maango. max_tokens mein thinking ki jagah rakho. Visible reasoning ko debug signal maano, proof nahi; final answer verify karo.
:::

::: card
@q Image input ka cost kaise socho?
@a Images bhi tokens mein convert hoti hain: patches mein kati jaati hain aur token count pixels ke saath badhta hai, aur server badi images ko pehle max size tak downscale karta hai. Toh bahut badi photo bhejna bandwidth barbaad karta hai, aur ek screenshot kai sau tokens ka ho sakta hai. Client pe crop aur resize karo, aur text available ho toh image ki jagah text bhejo. Exact formula vendor docs mein.
:::

::: card
@q Vision models kin kaamon mein kamzor hain?
@a Chhoti ya blurry text ka exact OCR (IDs, amounts, handwriting), chart se exact numbers, bahut saari objects ginna, aur spatial reasoning (kaun kiske left mein, distances). UI screenshots, layout, chart trends aur descriptions mein achhe hain. Jo exact chahiye use validate karo (format, checksum, DB match, human review), aur images mein chhupe prompt-injection text se savdhaan raho.
:::

::: card
@q LLM-as-judge mein position bias kya hai aur kaise handle karte ho?
@a Judge model aksar position ke hisaab se biased hota hai, jaise pehle answer ko pasand karna. Agar naya variant hamesha pehle position pe ho toh woh jhootha jeet-ta hai. Fix: har pair dono orders mein judge karo, sirf consistent verdict gino, inconsistent ko tie maano, length control karo, aur judge ko human-labelled pairs pe validate karo.
:::

::: card
@q Sycophancy kya hai aur product mein kaise bachte ho?
@a Model ka user se sehmat hone ka jhukaav: leading question pe galat claim maan lena, ya "are you sure?" pe sahi jawab badal dena. Ye preference training ka side effect hai. Bachav: leading framing ki jagah "verify karo" framing, system prompt mein evidence ke bina jawab na badalne ki instruction, facts ko grounding aur tools se check karna, aur eval mein pushback cases.
:::

::: card
@q Over-refusal kya hai aur kaise measure karte ho?
@a Model ka legitimate request ko bhi mana kar dena kyunki woh kisi harmful pattern jaisi lagti hai, jaise "kill the process" ya security, medical, legal sawaal. Ye safety training ka side effect hai. Refusal stop reasons aur refusal patterns ko log aur count karo, eval set mein "ye mana nahi hona chahiye" cases rakho, aur system prompt mein app ka context aur legitimate use case clearly batao.
:::

::: quiz
@q Logits `[3.2, 2.9, 2.1]` hain. Temperature 1.0 se 0.2 karne pe kya hoga?
@options
- Saare tokens ki probability barabar ho jaayegi
- Top token ki probability badhegi aur distribution sharp hoga
- Model ka knowledge badh jaayega aur galtiyan kam hongi
- Sabse kam logit wale token ki probability badhegi
@answer 2
@explain Logits ko 0.2 se divide karne pe unke gaps 5 guna bade ho jaate hain, toh softmax ke baad top token aur dominant (greedy ki taraf). Flat distribution T > 1 pe hota hai. Temperature knowledge nahi badalta: agar top token galat hai toh low T pe woh consistently galat hoga.
:::

::: quiz
@q Sorted probabilities `0.46, 0.34, 0.15, 0.05` hain. Top-p = 0.90 kaunse tokens rakhega?
@options
- Sirf pehla
- Pehle do (cumulative 0.80)
- Pehle teen (cumulative 0.95)
- Chaaron
@answer 3
@explain Top-p sabse chhota set rakhta hai jiska cumulative sum p tak pahunche. Pehle do ka sum 0.80 hai, jo 0.90 se kam hai, toh teesra bhi chahiye (0.95). Chautha (0.05) tail hai aur kat jaata hai. Phir bache hue renormalise hote hain.
:::

::: quiz
@q Team ko same prompt pe temperature 0 ke saath bhi alag outputs mil rahe hain. Sabse sahi explanation kya hai?
@options
- Provider jaan-boojh ke random noise jodta hai
- Inference bit-for-bit deterministic nahi: batch size se floating point reduction ka order badalta hai, near-tie pe alag token
- Temperature 0 asal mein temperature 1 ki tarah kaam karta hai
- Prompt cache ki wajah se purana jawab aata hai
@answer 2
@explain Float addition associative nahi aur kernels batch-invariant nahi, toh server load ke saath logits ke last bits badalte hain; near-tie pe ek token alag aur baaki text alag. Provider jaan-boojh ke noise nahi daalta, temperature 0 greedy hai, aur prompt caching output ko change nahi karta (sirf prefill reuse karta hai).
:::

::: quiz
@q LLM-based ticket classifier ke liye kaunsa test strategy sabse sahi hai?
@options
- Ek baar real model chala ke `assertEquals("billing", reply)`
- Temperature 0 set karke exact output snapshot store karna
- Unit tests mein fake model, aur quality ke liye labelled set pe kai runs ka parsed-label pass rate threshold ke saath
- Test hata do, kyunki LLM output test ho hi nahi sakta
@answer 3
@explain Exact string asserts flaky hote hain (formatting aur non-determinism), aur temperature 0 bhi repeatable nahi. Apna code fake model se deterministic test hota hai, aur model ki quality eval ki tarah percentage mein naapi jaati hai. LLM output test ho sakta hai, bas properties aur rates pe.
:::

::: quiz
@q Response ka stop reason `max_tokens` hai aur content ek JSON object ka shuru ka hissa hai. Caller ko kya karna chahiye?
@options
- JSON parse karke jo fields mile woh use kar lo
- Same request same budget ke saath turant retry
- Truncated maan ke parse mat karo; bada budget ya chhota format maang ke retry, aur log karo
- Stop reason ignore karo, sirf HTTP 200 dekho
@answer 3
@explain `max_tokens` ka matlab output budget khatam hua aur jawab kat gaya. Aadhe JSON se data lena galat ya incomplete data deta hai, same budget pe retry phir truncate hoga, aur HTTP 200 sirf request ka success hai, poore jawab ka nahi.
:::

::: quiz
@q Reasoning model pe `max_tokens` 1,000 hai aur jawab aksar kat jaata hai, jabki final answer sirf ~200 tokens ka hona chahiye. Sabse likely wajah?
@options
- Model ka context window chhota hai
- Thinking tokens bhi `max_tokens` budget se aate hain aur jagah kha jaate hain
- Stop sequence galat set hai
- Model JSON nahi likh sakta
@answer 2
@explain Reasoning models pe max_tokens thinking + text dono cover karta hai, toh lambi thinking jawab ke liye budget nahi chhodti. Fix: budget mein thinking ki jagah rakho ya effort kam karo. Context window input + output ki limit hai, yahan issue output budget ka hai.
:::

::: quiz
@q Kis task pe high reasoning effort sabse kam faydemand hoga?
@options
- Kai conditions wale refund eligibility rules
- Ek bade codebase mein bug ki root cause dhoondhna
- Support ticket ko 5 fixed labels mein classify karna
- Multi-step scheduling problem with constraints
@answer 3
@explain Simple classification pe accuracy reasoning se lagbhag nahi badhti, par thinking tokens output ki tarah bill hote hain aur latency kai guna. Multi-step rules, debugging aur constrained scheduling woh tasks hain jahan extra thinking accuracy badhata hai.
:::

::: quiz
@q Mobile app 4032×3024 ki photo bhejta hai taaki model receipt ka amount padhe. Sabse achha sudhaar kya hai?
@options
- Photo ko aur high resolution mein bhejo
- Client pe receipt crop aur resize karo, EXIF hatao, aur nikale gaye amount ko validate karo
- Image ki jagah photo ka file name bhejo
- Temperature badha do taaki model zyada dhyaan se padhe
@answer 2
@explain Server badi images ko waise bhi downscale karta hai, toh poori photo bhejne se bandwidth barbaad hoti hai aur chhota text unreadable ho sakta hai. Crop se detail bachti hai, EXIF hatane se location jaisi PII, aur exact amount ko validate karna zaroori hai. Higher resolution ya temperature se ye theek nahi hota.
:::

::: quiz
@q LLM judge do answers compare karta hai aur naya prompt hamesha position A pe hai. Judge ne 80% baar A jitaya. Pehla kadam kya hona chahiye?
@options
- Naya prompt ship karo, 80% kaafi hai
- Har pair ko dono orders mein judge karo aur sirf consistent verdicts gino
- Judge ka temperature badhao
- Judge ko bada system prompt do ki woh fair rahe
@answer 2
@explain Position bias se judge pehle answer ko favour kar sakta hai, toh 80% asli improvement ho bhi sakta hai aur nahi bhi. Order swap karke consistency check standard mitigation hai, saath mein human-labelled pairs pe judge ko validate karna. Temperature ya "fair raho" instruction bias ko reliably nahi hatate.
:::

::: quiz
@q User ke "are you sure?" poochne pe model ne apna sahi jawab badal ke galat kar diya. Is behaviour ko kya kehte hain?
@options
- Hallucination
- Over-refusal
- Sycophancy
- Position bias
@answer 3
@explain Sycophancy = user se sehmat hone ka jhukaav, jo preference training ka side effect hai; pushback pe model apna jawab badal deta hai. Hallucination ghada hua content hai, over-refusal legitimate request ko mana karna, aur position bias options ke order se biased hona.
:::
