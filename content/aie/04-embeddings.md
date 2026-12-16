# Embeddings

[aie-01](#/topic/aie-01) mein dekha tha ki LLM ke andar har token ek vector ban jaata hai, aur attention un vectors ko mix karta hai. Embeddings usi idea ka "bahar nikla hua" roop hain: ek poore text (sentence, paragraph, product title, support ticket) ko **ek fixed-length vector** mein badal do, aisa ki milte-julte matlab wale texts paas-paas aayein. Semantic search, RAG, dedupe, clustering, "similar products", ticket routing: sab isi ek trick pe chalte hain. Interview mein ye sawaal seedha aata hai ("cosine aur dot product mein kya farak hai?", "embedding model badla toh kya karna padega?", "10 million chunks ke liye kitni memory?") aur RAG design ke andar chupke se bhi ("exact order id se search kyun fail hua?"). Is chapter mein: embedding kya hai aur encoder + pooling se kaise banta hai, teen similarity metrics aur normalisation ka asli matlab, khud ka hashing embedder (aur uski limit), embedding models aur dimensions, Matryoshka truncation, query vs document embeddings, production ke rules (same model, versioning, re-embedding), storage maths aur quantisation, uses (search, dedupe, clustering, kNN classification, recommendations), aur failure modes. Itne saare vectors mein se nearest kaise dhoondhte hain (HNSW, IVF, PQ, pgvector) woh [aie-08](#/topic/aie-08) ka kaam hai, aur RAG ki poori pipeline [aie-09](#/topic/aie-09) aur [aie-10](#/topic/aie-10) mein. Saare `java run` programs plain JDK 25 pe chalte hain; "learned" embeddings ki jagah haath se likhe chhote vectors ya ek deterministic hashing embedder hai, koi network call nahi.

## Embedding kya hai: text ko ek point banana

Simple definition: **embedding = ek function `f(text) → float[d]`**, jahan `d` fixed hai (kuch sau se kuch hazaar), aur jo is tarah train hua hai ki:

- "Refund kaise milega?" aur "Paise wapas kab aayenge?" ke vectors **paas** hon (matlab same, shabd alag),
- "Refund kaise milega?" aur "Password reset karna hai" ke vectors **door** hon.

Isko map ki tarah socho. Har text ek shehar hai aur embedding uske coordinates. Map pe Pune aur Mumbai paas hain, Pune aur Guwahati door. Fark itna hai ki ye map 2-d nahi, 768-d ya 1536-d hai, aur kisi ek dimension ka koi naam nahi ("dimension 37 = payments" jaisa kuch nahi hota). Is chapter ke toy examples mein hum 3-4 dimensions ko "payment, delivery, account" jaise naam denge, sirf samajhne ke liye. Asli model mein meaning saari dimensions mein bikhra hota hai.

Ek embedding ke saath tum kya kar sakte ho:

| Kaam | Kaise | Example |
|---|---|---|
| Semantic search | Query ka vector banao, sabse paas wale document vectors lo | Help center search, RAG retrieval |
| Near-duplicate detection | Do items ka similarity ek threshold se upar | Same product do sellers ne alag title se daala |
| Clustering | Paas-paas wale vectors ke groups | "Is hafte ke tickets kin 8 topics pe hain?" |
| Classification | Naye item ko sabse paas wale labelled examples ka label | Ticket routing: billing / delivery / account |
| Recommendations | User ya item ke vector ke paas wale items | "Ye dekha toh ye bhi dekho" |
| Anomaly detection | Jo vector kisi cluster ke paas nahi | Ajeeb transaction description, spam |

Dhyan do: embedding khud kuch "jawab" nahi deta. Woh sirf ek **similarity space** deta hai. Jawab banane ka kaam (agar chahiye) LLM karta hai, retrieved text padh ke.

::: interview
"Embedding kya hota hai, aur embedding model chat model se kaise alag hai?" Strong answer: "Embedding ek fixed-length float vector hai jo text ka meaning represent karta hai, is tarah ki similar meaning wale texts ke vectors paas hon, aur closeness cosine ya dot product se naapte hain. Embedding model ek encoder hai: poora text ek baar padhta hai aur ek vector deta hai; woh text generate nahi karta. Chat model autoregressive decoder hai jo token-by-token text likhta hai. Embedding model chhote, saste aur tez hote hain, aur unka output deterministic-ish ek vector hai jise hum store aur index karte hain. Use: semantic search, RAG retrieval, dedupe, clustering, classification."
:::

## Embedding kahan se aata hai: encoder aur pooling

Intuition level pe teen step hain:

1. **Tokenize**: text tokens mein tootta hai ([aie-01](#/topic/aie-01) ka BPE).
2. **Encode**: ek transformer encoder har token ka ek **contextual** vector banata hai. "Contextual" ka matlab: "bank" ka vector "river bank" mein alag aur "bank account" mein alag, kyunki attention ne aas-paas ke tokens mix kiye hain. Encoder mein usually causal mask nahi hota: har token aage aur peeche dono dekh sakta hai, kyunki yahan kuch generate nahi karna, bas samajhna hai.
3. **Pool**: token vectors (ek per token) ko **ek** vector mein badlo. Common tareeke: saare token vectors ka **mean** (mean pooling), ek special token (jaise shuru ka `[CLS]`) ka vector, ya decoder-style models mein aakhri token ka vector. Phir aksar **L2-normalise** karte hain taaki vector ki length 1 ho.

```mermaid
flowchart LR
    T["text"] --> TOK["tokenizer"]
    TOK --> ENC["transformer encoder (bidirectional attention)"]
    ENC --> TV["one vector per token"]
    TV --> POOL["pooling (mean / CLS / last token)"]
    POOL --> NORM["L2 normalise"]
    NORM --> E["embedding: float[d]"]
```

### Model ko "similar" kaise samajh aata hai: contrastive training

Embedding model ko next-token prediction se nahi, zyaadatar **contrastive learning** se tune karte hain. Training data hota hai pairs ka: (query, sahi passage), (question, uska duplicate question), (title, description). Har batch mein loss kehta hai: "sahi pair ke vectors ka similarity badhao, aur batch ke baaki passages (jo galat hain, 'in-batch negatives') se ghatao." Lakhon-karodon pairs ke baad model seekh jaata hai ki "reimbursement" aur "refund" ek hi jagah jaate hain. Do baatein yaad rakho:

- Model ne jo "similar" seekha woh **uske training data ka similar** hai. Agar training pairs zyaadatar web search ke the, toh "similar" = "is query ka jawab ye passage hai". Tumhare domain (medical codes, internal SKU names, legal clauses) mein "similar" ka matlab alag ho sakta hai.
- Isliye embedding model ki quality **tumhare data pe** naapni padti hai, leaderboard pe nahi (neeche, aur [aie-03](#/topic/aie-03) ka "why benchmarks mislead").

| | Embedding model | Chat / generation model |
|---|---|---|
| Architecture (typical) | Encoder (ya decoder ka last-token vector), ek forward pass | Decoder, token-by-token generation |
| Output | Ek float vector, fixed `d` | Text (tokens) |
| Kitna bada | Aksar chhota (kuch sau million se kuch billion parameters) | Bada |
| Cost | Bahut sasta, input tokens pe hi | Input + output tokens, output mehenga |
| Kya store hota hai | Vector, database mein, baar-baar use | Jawab, aksar ek baar |
| Galti kaisi | Galat cheez "paas" aa gayi (retrieval miss) | Galat ya gadha hua jawab (hallucination) |

### Pooling ka side effect: lamba text = "mush"

Mean pooling ka matlab hai average. Average ki ek buri aadat hai: agar ek text teen alag topics ke baare mein hai, toh uska vector teeno ke **beech** mein kahin baithega, aur kisi bhi ek topic ke query ke liye "sabse paas" nahi hoga. Neeche ek toy encoder hai jismein har word ka ek haath se likha 4-d vector hai (asli model mein ye contextual aur 768-d hote, par pooling ka hisaab same hai). Teen chhote chunks aur ek "poora FAQ page" jo teeno chunks ko jod ke bana hai:

```java run
import java.util.*;

public class Main {
    // Hand-made 4-d "token vectors". Axes (for our eyes only): payment, delivery, account, product.
    // A real encoder produces contextual vectors with hundreds of dimensions; the pooling step is the same idea.
    static final Map<String, double[]> TOKEN = new LinkedHashMap<>();
    static {
        TOKEN.put("card",     new double[] {0.8, 0.0, 0.2, 0.0});
        TOKEN.put("charged",  new double[] {0.9, 0.0, 0.0, 0.1});
        TOKEN.put("twice",    new double[] {0.6, 0.0, 0.0, 0.0});
        TOKEN.put("refund",   new double[] {0.9, 0.1, 0.0, 0.3});
        TOKEN.put("parcel",   new double[] {0.0, 0.9, 0.0, 0.3});
        TOKEN.put("courier",  new double[] {0.0, 0.9, 0.0, 0.0});
        TOKEN.put("late",     new double[] {0.1, 0.7, 0.0, 0.0});
        TOKEN.put("password", new double[] {0.0, 0.0, 0.9, 0.0});
        TOKEN.put("otp",      new double[] {0.2, 0.0, 0.8, 0.0});
        TOKEN.put("login",    new double[] {0.0, 0.0, 0.9, 0.1});
        TOKEN.put("double",   new double[] {0.5, 0.0, 0.0, 0.1});
        TOKEN.put("charge",   new double[] {0.9, 0.0, 0.0, 0.1});
        TOKEN.put("where",    new double[] {0.1, 0.5, 0.1, 0.1});
        TOKEN.put("is",       new double[] {0.1, 0.1, 0.1, 0.1});
        TOKEN.put("my",       new double[] {0.1, 0.1, 0.1, 0.1});
    }

    // Mean pooling: average the token vectors, then L2-normalise
    static double[] embed(String text) {
        double[] sum = new double[4];
        int n = 0;
        for (String w : text.split(" ")) {
            double[] t = TOKEN.get(w);
            for (int i = 0; i < 4; i++) sum[i] += t[i];
            n++;
        }
        for (int i = 0; i < 4; i++) sum[i] /= n;
        return normalise(sum);
    }

    static double[] normalise(double[] v) {
        double norm = 0;
        for (double x : v) norm += x * x;
        norm = Math.sqrt(norm);
        double[] out = new double[v.length];
        for (int i = 0; i < v.length; i++) out[i] = v[i] / norm;
        return out;
    }

    static double cos(double[] a, double[] b) {               // both are unit length, so dot = cosine
        double s = 0;
        for (int i = 0; i < a.length; i++) s += a[i] * b[i];
        return s;
    }

    static String fmt(double[] v) {
        StringJoiner j = new StringJoiner(", ", "[", "]");
        for (double x : v) j.add(String.format(Locale.ROOT, "%.3f", x));
        return j.toString();
    }

    public static void main(String[] args) {
        Map<String, String> docs = new LinkedHashMap<>();
        docs.put("chunk-payment",  "card charged twice refund");
        docs.put("chunk-delivery", "parcel courier late");
        docs.put("chunk-account",  "password otp login");
        docs.put("whole-faq-page", "card charged twice refund parcel courier late password otp login");

        for (var e : docs.entrySet()) System.out.printf("%-15s %s%n", e.getKey(), fmt(embed(e.getValue())));
        System.out.println();

        String[] queries = {"double charge refund", "where is my parcel", "otp login"};
        System.out.printf("%-22s %14s %14s %14s %14s%n", "query", "payment", "delivery", "account", "whole-faq");
        for (String q : queries) {
            double[] qv = embed(q);
            System.out.printf("%-22s", q);
            for (String d : docs.values()) System.out.printf(Locale.ROOT, " %14.3f", cos(qv, embed(d)));
            System.out.println();
        }
    }
}
```

```output
chunk-payment   [0.990, 0.031, 0.062, 0.124]
chunk-delivery  [0.040, 0.992, 0.000, 0.119]
chunk-account   [0.077, 0.000, 0.996, 0.038]
whole-faq-page  [0.668, 0.496, 0.534, 0.153]

query                         payment       delivery        account      whole-faq
double charge refund            0.994          0.106          0.083          0.705
where is my parcel              0.249          0.949          0.196          0.707
otp login                       0.184          0.012          0.999          0.616
```

Output padho:

- Har focused chunk ka vector apne "axis" pe hai (payment chunk `[0.990, ...]`). Poore FAQ page ka vector `[0.668, 0.496, 0.534, ...]` hai: teeno ka average, kisi ka nahi.
- "double charge refund" query ka payment chunk se cosine 0.994 hai, aur poore page se sirf 0.705. Page mein jawab **hai**, par uska vector jawab se door hai. Har query ke liye page ~0.6–0.7 pe atka hai: na top result, na bilkul irrelevant.
- Yahi wajah hai ki RAG mein documents ko **chunks** mein todte hain (har chunk ek topic, kuch sau tokens) aur har chunk ka alag embedding banate hain. Chunk size ka poora khel [aie-09](#/topic/aie-09) mein. Rule of thumb: ek chunk ko ek sawaal ka jawab hona chahiye, ek kitaab nahi.

## Similarity: dot product, cosine, Euclidean

Do vectors `a` aur `b` (dono `d` dimensions ke) kitne paas hain, teen common tareeke:

| Metric | Formula | Range | Matlab |
|---|---|---|---|
| Dot product | `a·b = Σ aᵢbᵢ` | koi bhi number | Direction bhi aur length bhi |
| Cosine similarity | `a·b / (|a|·|b|)` | -1 se 1 | Sirf direction (angle ka cosine) |
| Euclidean (L2) distance | `√Σ(aᵢ−bᵢ)²` | 0 se upar | Seedhi doori; **kam** = zyada similar |

Cosine distance bhi sunoge: `1 − cosine`, taaki "kam = paas" ho jaaye (pgvector ka `<=>` yahi deta hai, [aie-08](#/topic/aie-08)).

**Sabse important fact**: agar saare vectors **unit length** hain (`|v| = 1`, yaani L2-normalised), toh:

- cosine = dot product (denominator 1 ho gaya),
- `|a − b|² = |a|² + |b|² − 2a·b = 2 − 2·cos(a, b)`, toh Euclidean distance cosine ka seedha (ulta) function hai, aur ranking **bilkul same** aati hai.

Matlab normalised vectors pe teeno metrics ek hi top-k denge; tab sabse sasta (dot product) use karo. Agar vectors normalised **nahi** hain, toh teeno alag ranking de sakte hain, aur dot product lambe vectors ko favour karta hai. Dekho:

```java run
import java.util.*;

public class Main {
    record Doc(String name, double[] v) {}

    static double dot(double[] a, double[] b) {
        double s = 0;
        for (int i = 0; i < a.length; i++) s += a[i] * b[i];
        return s;
    }
    static double norm(double[] a) { return Math.sqrt(dot(a, a)); }
    static double cosine(double[] a, double[] b) { return dot(a, b) / (norm(a) * norm(b)); }
    static double euclidean(double[] a, double[] b) {
        double s = 0;
        for (int i = 0; i < a.length; i++) s += (a[i] - b[i]) * (a[i] - b[i]);
        return Math.sqrt(s);
    }
    static double[] unit(double[] a) {
        double n = norm(a);
        double[] out = new double[a.length];
        for (int i = 0; i < a.length; i++) out[i] = a[i] / n;
        return out;
    }

    static String f(double x) { return String.format(Locale.ROOT, "%.4f", x); }

    static void table(String title, double[] q, List<Doc> docs) {
        System.out.println(title);
        System.out.println("  doc          |v|     dot     cosine  euclid");
        for (Doc d : docs) {
            System.out.printf("  %-11s %s  %s  %s  %s%n", d.name(), f(norm(d.v())), f(dot(q, d.v())),
                    f(cosine(q, d.v())), f(euclidean(q, d.v())));
        }
        System.out.println("  rank by dot      : " + rank(docs, d -> -dot(q, d.v())));
        System.out.println("  rank by cosine   : " + rank(docs, d -> -cosine(q, d.v())));
        System.out.println("  rank by euclidean: " + rank(docs, d -> euclidean(q, d.v())));
    }

    static List<String> rank(List<Doc> docs, java.util.function.ToDoubleFunction<Doc> key) {
        return docs.stream().sorted(Comparator.comparingDouble(key)).map(Doc::name).toList();
    }

    public static void main(String[] args) {
        // Raw (unnormalised) vectors. Axes for our eyes: payment, delivery, account.
        double[] query = {0.9, 0.1, 0.1};                          // "refund for a double charge"
        List<Doc> raw = List.of(
                new Doc("refund-note", new double[] {0.7, 0.2, 0.0}),   // short, on-topic
                new Doc("big-faq",     new double[] {2.0, 2.2, 1.8}),   // long, about everything, big norm
                new Doc("courier",     new double[] {0.1, 0.9, 0.1}));
        table("Raw vectors:", query, raw);

        System.out.println();
        double[] uq = unit(query);
        List<Doc> normed = raw.stream().map(d -> new Doc(d.name(), unit(d.v()))).toList();
        table("After L2-normalising everything:", uq, normed);

        System.out.println();
        System.out.println("check |a-b|^2 = 2 - 2*cos(a,b) for unit vectors:");
        for (Doc d : normed) {
            double e = euclidean(uq, d.v());
            System.out.printf("  %-11s %s = %s%n", d.name(), f(e * e), f(2 - 2 * cosine(uq, d.v())));
        }
    }
}
```

```output
Raw vectors:
  doc          |v|     dot     cosine  euclid
  refund-note 0.7280  0.6500  0.9800  0.2449
  big-faq     3.4756  2.2000  0.6948  2.9172
  courier     0.9110  0.1900  0.2289  1.1314
  rank by dot      : [big-faq, refund-note, courier]
  rank by cosine   : [refund-note, big-faq, courier]
  rank by euclidean: [refund-note, courier, big-faq]

After L2-normalising everything:
  doc          |v|     dot     cosine  euclid
  refund-note 1.0000  0.9800  0.9800  0.1999
  big-faq     1.0000  0.6948  0.6948  0.7813
  courier     1.0000  0.2289  0.2289  1.2418
  rank by dot      : [refund-note, big-faq, courier]
  rank by cosine   : [refund-note, big-faq, courier]
  rank by euclidean: [refund-note, big-faq, courier]

check |a-b|^2 = 2 - 2*cos(a,b) for unit vectors:
  refund-note 0.0400 = 0.0400
  big-faq     0.6104 = 0.6104
  courier     1.5422 = 1.5422
```

Kya dikha:

- **Raw vectors** pe teen metrics, teen alag rankings. Dot product ne `big-faq` ko top pe rakha (dot 2.2), sirf isliye ki uski length 3.48 hai, jabki uska direction query se utna match nahi karta (cosine 0.69). Euclidean ne `big-faq` ko last pe daala, kyunki woh "door" hai (lamba vector, door point). Cosine ne length ignore ki aur `refund-note` ko top pe rakha (0.98), jo sahi jawab hai.
- **Normalise karne ke baad** teeno rankings same: `[refund-note, big-faq, courier]`, aur dot column cosine column ke barabar.
- Identity check: `|a−b|² = 2 − 2cos` har row pe match karta hai (0.0400 = 0.0400, ...). Isliye normalised vectors pe "L2 index" aur "cosine index" same top-k dete hain.

Toh kaunsa use karein? Rule simple hai: **jis metric pe model train hua hai, wahi**, aur model card mein ye likha hota hai. Zyaadatar text embedding APIs normalised vectors dete hain, toh cosine = dot, aur tum dot product (ya L2) use kar sakte ho. Kuch models jaan-boojh ke length mein information rakhte hain (jaise recommendation models jahan "popular item" ka vector lamba hota hai): wahan dot product hi sahi hai, aur normalise karna woh signal mita dega.

::: note
**Current as of Dec 2026** (docs/ai-facts.md E1, E2, E3, E4): OpenAI ke docs kehte hain unke embeddings unit length hain, toh cosine dot product se nikal sakta hai. Voyage ke docs bhi "normalized to length 1" kehte hain. Google ka `gemini-embedding-2` truncated output khud normalise karta hai, par `gemini-embedding-001` mein 3072 se chhoti size pe normalise tumhe karna hai. Cohere ka embed docs page normalisation pe kuch nahi kehta. Seekh: har model ke liye ye ek baar check karo (`|v|` print karke dekho), assume mat karo.
:::

### Cosine score ka matlab kya hai (aur kya nahi)

- Cosine 0.83 ka matlab "83% similar" **nahi** hai. Ye probability nahi hai. Har model ki apni "scale" hoti hai: kisi model mein unrelated texts ka cosine 0 ke aas-paas aata hai, kisi mein kaafi upar, kyunki kuch models ke saare vectors ek "cone" mein simte hote hain aur unrelated pairs bhi achha-khaasa positive cosine dete hain.
- Isliye "cosine > 0.8 = relevant" jaisa threshold **model-specific** hai. Model badla toh threshold dobara tune karo, labelled pairs pe.
- Ranking ke liye absolute value se zyada **relative order** kaam ka hai. Threshold tabhi lagao jab "kuch bhi relevant nahi mila" detect karna ho (jaise RAG mein "I don't know" bolna), aur use apne data pe calibrate karo.

::: interview
"Cosine similarity use karein ya dot product?" Strong answer: "Dekhna padega ki vectors normalised hain ya nahi. Unit-length vectors pe cosine aur dot product same hain, aur L2 distance bhi same ranking deta hai kyunki `|a−b|² = 2 − 2cos`. Toh normalised embeddings pe main dot product use karunga, sabse sasta hai, aur index bhi inner product ya L2 wala chalega. Agar vectors normalised nahi hain, toh dot product lambe vectors ko favour karega; agar length mein koi meaning nahi hai toh pehle normalise karunga, aur agar model ne length mein signal rakha hai (jaise popularity) toh dot product hi rakhunga. Final rule: model card jo metric bole, wahi."
:::

## Khud ka embedder: feature hashing

Learned embeddings ki value samajhne ka sabse achha tareeka hai pehle ek **bina training** wala embedder banana aur dekhna ki woh kahan fail hota hai. **Feature hashing** (hashing trick) ka idea:

1. Text se features nikalo: har word, aur har word ke **character trigrams** (`#refund#` → `#re`, `ref`, `efu`, `fun`, `und`, `nd#`). Trigrams se "refund" aur "refunds" ke features zyaadatar common rehte hain.
2. Har feature ko hash karo, aur `hash % d` bucket mein `+1` ya `−1` jodo (sign bhi hash se). Sign isliye ki do alag features ek bucket mein takrayein (collision) toh average mein cancel ho jaayein, ek taraf bias na bane.
3. Vector ko L2-normalise karo.

Koi vocabulary nahi, koi training nahi, fixed `d`, aur same text pe hamesha same vector. Neeche 512 dimensions ka hashing embedder, ek chhote stop-word list ke saath (warna "my", "for", "the" jaise words saari similarity kha jaate), aur uske saath haath se likhe "learned" vectors, jo ye dikhate hain ki ek trained model kya karta:

```java run
import java.nio.charset.StandardCharsets;
import java.util.*;

public class Main {
    // Feature hashing: every word and every character trigram is hashed into one of DIM buckets,
    // with a +1/-1 sign from the hash so that collisions cancel out on average. Then L2-normalise.
    static class HashingEmbedder {
        final int dim;
        final int seed;
        static final Set<String> STOP = Set.of("a", "an", "the", "is", "do", "i", "my", "your", "for", "and", "how", "get", "where");

        HashingEmbedder(int dim, int seed) { this.dim = dim; this.seed = seed; }

        static int fnv1a(int seed, String s) {                     // 32-bit FNV-1a, seeded
            int h = 0x811c9dc5 ^ seed;
            for (byte b : s.getBytes(StandardCharsets.UTF_8)) { h ^= (b & 0xff); h *= 0x01000193; }
            return h;
        }

        void add(double[] v, String feature, double weight) {
            int h = fnv1a(seed, feature);
            int bucket = Math.floorMod(h >>> 1, dim);
            v[bucket] += ((h & 1) == 0 ? 1 : -1) * weight;
        }

        double[] embed(String text) {
            double[] v = new double[dim];
            for (String w : text.toLowerCase(Locale.ROOT).split("[^a-z0-9]+")) {
                if (w.isEmpty() || STOP.contains(w)) continue;
                add(v, "w:" + w, 1.0);                                  // whole word
                String padded = "#" + w + "#";
                for (int i = 0; i + 3 <= padded.length(); i++) add(v, "c:" + padded.substring(i, i + 3), 0.5);
            }
            double n = 0;
            for (double x : v) n += x * x;
            n = Math.sqrt(n);
            if (n > 0) for (int i = 0; i < dim; i++) v[i] /= n;
            return v;
        }
    }

    static double dot(double[] a, double[] b) {
        double s = 0;
        for (int i = 0; i < a.length; i++) s += a[i] * b[i];
        return s;
    }

    static double[] unit(double... v) {
        double n = Math.sqrt(dot(v, v));
        return Arrays.stream(v).map(x -> x / n).toArray();
    }

    public static void main(String[] args) {
        String[] docs = {
            "How do I get a refund for my order?",
            "Refund policy: money back within 7 days",
            "My parcel delivery is running late",
            "Reset your account password",
            "Return a product and get your money back"};
        String[] queries = {"refund for my order", "refunds", "reimbursement for a purchase", "my shipment has not arrived"};

        HashingEmbedder he = new HashingEmbedder(512, 42);
        double[][] dv = new double[docs.length][];
        for (int i = 0; i < docs.length; i++) dv[i] = he.embed(docs[i]);

        System.out.println("Hashing embedder (dim 512): cosine of each query with d1..d5");
        for (String q : queries) {
            double[] qv = he.embed(q);
            StringBuilder sb = new StringBuilder();
            int best = 0;
            for (int i = 0; i < docs.length; i++) {
                double c = dot(qv, dv[i]);
                sb.append(String.format(Locale.ROOT, " %6.3f", c));
                if (c > dot(qv, dv[best])) best = i;
            }
            System.out.printf("  %-28s%s  -> top d%d%n", q, sb, best + 1);
        }

        // Hand-written stand-ins for what a trained model would output (axes: money, delivery, account).
        // A real model learned from billions of sentences that "reimbursement" sits near "refund".
        double[][] learnedDocs = {
            unit(0.95, 0.20, 0.05), unit(0.90, 0.05, 0.05), unit(0.05, 0.95, 0.05),
            unit(0.05, 0.00, 0.95), unit(0.80, 0.35, 0.05)};
        double[][] learnedQueries = {
            unit(0.95, 0.15, 0.05), unit(0.92, 0.05, 0.05), unit(0.90, 0.10, 0.05), unit(0.10, 0.95, 0.10)};

        System.out.println();
        System.out.println("\"Learned\" vectors (hand-written stand-ins): cosine with d1..d5");
        for (int qi = 0; qi < queries.length; qi++) {
            StringBuilder sb = new StringBuilder();
            int best = 0;
            for (int i = 0; i < docs.length; i++) {
                double c = dot(learnedQueries[qi], learnedDocs[i]);
                sb.append(String.format(Locale.ROOT, " %6.3f", c));
                if (c > dot(learnedQueries[qi], learnedDocs[best])) best = i;
            }
            System.out.printf("  %-28s%s  -> top d%d%n", queries[qi], sb, best + 1);
        }
    }
}
```

```output
Hashing embedder (dim 512): cosine of each query with d1..d5
  refund for my order           1.000  0.282  0.000  0.081  0.036  -> top d1
  refunds                       0.346  0.186  0.000  0.107  0.048  -> top d1
  reimbursement for a purchase  0.044  0.024  0.029  0.068 -0.030  -> top d4
  my shipment has not arrived   0.000  0.061 -0.049  0.029 -0.026  -> top d2

"Learned" vectors (hand-written stand-ins): cosine with d1..d5
  refund for my order           0.999  0.995  0.210  0.104  0.968  -> top d1
  refunds                       0.988  1.000  0.109  0.107  0.937  -> top d2
  reimbursement for a purchase  0.995  0.998  0.165  0.107  0.955  -> top d2
  my shipment has not arrived   0.311  0.164  0.997  0.109  0.497  -> top d3
```

Line by line:

- **"refund for my order"** → d1 pe 1.000. Stop words hatane ke baad dono "refund order" hi hain. d4 ("Reset your account password") pe 0.081 kyun? `#re` trigram dono mein hai ("refund", "reset"): hashing embedder ko spelling dikhti hai, meaning nahi.
- **"refunds"** → d1 pe 0.346. "refunds" aur "refund" word level pe alag features hain, par trigrams (`#re`, `ref`, `efu`, `fun`, `und`) common hain. Character n-grams typos aur plural/singular ke liye achhe hain.
- **"reimbursement for a purchase"** → saare scores lagbhag 0 (0.068 sabse bada), aur "top" d4 (password reset) hai. Matlab result **pure noise** hai: ek bhi common word ya trigram nahi, toh jo thoda score dikh raha hai woh hash collisions ka hai. Negative values (−0.030) bhi collisions ka asar hain: alag-alag sign wale features ek bucket mein gire.
- **"my shipment has not arrived"** → phir se noise, top d2 (refund policy). "shipment" aur "parcel" ka koi shabd common nahi.
- **"Learned" table** mein (ye stand-in vectors hain, asli model ka output nahi), "reimbursement" refund docs ke paas (0.995, 0.998) aur "shipment" parcel doc ke paas (0.997). Yahi woh cheez hai jo training laati hai: **synonyms, paraphrase, alag phrasing, aur multilingual models mein alag bhasha** bhi ek jagah aa jaati hai.

Hashing embedder bekaar nahi hai: ye **lexical** (shabd-based) matching ka sasta, tez, training-free roop hai, aur near-duplicate / typo detection mein kaafi achha hai (aage dedupe demo). Real systems mein lexical matching ka bada bhai **BM25** (inverted index, [hld-25](#/topic/hld-25)) hai, aur production RAG aksar dono chalata hai: dense embeddings meaning ke liye, BM25 exact words ke liye ("hybrid search", [aie-10](#/topic/aie-10)).

| | Sparse / lexical (BM25, TF-IDF, hashing) | Dense / learned embeddings |
|---|---|---|
| Vector | Bahut lamba, zyaadatar zero (ya hashed) | Chhota, saare numbers non-zero |
| Kya match karta hai | Same words / spellings | Same meaning |
| Synonyms, paraphrase | Fail | Achha |
| Exact IDs, codes, rare names | Achha | Kamzor |
| Training chahiye | Nahi | Haan (pre-trained model) |
| Explain kar sakte ho | Haan ("ye words match hue") | Mushkil |

## Embedding models aur dimensions

Embedding model chunte waqt kya-kya alag hota hai:

- **Dimensions** (`d`): zyada dimensions = zyada detail rakhne ki jagah, par zyada storage aur har similarity computation mehenga. Zyada `d` hamesha behtar quality nahi hai; ek achha 768-d model ek kharab 3072-d model ko hara sakta hai.
- **Max input tokens**: isse lamba text ya toh error deta hai ya chupchaap truncate hota hai (neeche operational rules).
- **Languages**: Hinglish, Hindi, Tamil queries hain toh multilingual model chahiye, aur unpe test karo.
- **Modalities**: kuch models text ke saath image (aur aage audio/video) ko **same space** mein embed karte hain, toh "red sneakers" text query se product photos dhoondh sakte ho.
- **Domain**: code ke liye code-specialised models, legal/medical ke liye domain models.
- **Deployment**: API (har call pe cost, data vendor ke paas jaata hai) vs open-weight (khud host, GPU/CPU tumhara, data ghar mein).
- **Output types**: float, aur kuch APIs seedha int8 / binary bhi deti hain (storage section).

::: note
**Current as of Dec 2026** (docs/ai-facts.md E1–E5, E7). Ye list badalti rehti hai; facts sheet ke hisaab se:

- OpenAI: `text-embedding-3-small` (default 1536 dims) aur `text-embedding-3-large` (3072), 8,192 max input tokens, `dimensions` parameter se chhote vectors (E1).
- Google: `gemini-embedding-2` (multimodal: text, image, video, audio, docs) aur `gemini-embedding-001` (text); dono default 3072, Matryoshka-trained, 768/1536/3072 pe best (E2).
- Cohere: `embed-v5.0-pro` / `embed-v5.0-fast` (256–2048 dims, default 2048), `embed-v4.0` (256–1536); 128K context; text, images, mixed PDF; float/int8/binary outputs (E3).
- Voyage: `voyage-4-large`, `voyage-4`, `voyage-4-lite`, `voyage-code-4` (default 1024; 256/512/2048 bhi), 32K context, plus open-weight `voyage-4-nano` (E4).
- Open models: BGE-M3 (MIT; dense + sparse + multi-vector; 8,192 tokens), Qwen3-Embedding 0.6B/4B/8B (Apache-2.0; 32K context; MRL 32 dims tak), nomic-embed-text-v2-moe (Apache-2.0) (E5).
- Comparison ke liye public reference MTEB leaderboard hai (Hugging Face space `mteb/leaderboard`, E7). Par leaderboard ek benchmark hai: [aie-03](#/topic/aie-03) ke saare "benchmarks mislead" points yahan bhi lagte hain.
:::

### Apne data pe kaise chunein

Leaderboard se 2-3 candidates chuno, phir ek chhota **retrieval eval** banao:

1. Apne asli corpus se 50–200 (query, sahi document) pairs. Queries asli users jaisi likho (typos, Hinglish, chhoti), sirf "saaf" sawaal nahi.
2. Har candidate model se corpus embed karo, har query ka top-10 nikalo.
3. Naapo: **recall@10** (sahi doc top-10 mein aaya?) aur **MRR** (sahi doc kitna upar aaya). Detail [aie-15](#/topic/aie-15) mein.
4. Saath mein cost (tokens × price), latency, dimensions (storage) aur deployment constraints rakho, phir decide karo.

Ye 2-3 ghante ka kaam baad ke hafton ka debugging bachata hai.

### Matryoshka embeddings: vector ko chhota kaatna

Normal embedding mein meaning saari dimensions mein bikhra hota hai; pehli 256 dimensions kaat ke rakhoge toh kaafi kuch kho jaayega. **Matryoshka Representation Learning (MRL)** wale models aise train hote hain ki vector ka **prefix** (pehli 64, 128, 256, ... dimensions) khud ek kaam ka chhota embedding ho: moti baat (topic) shuru ki dimensions mein, baarik detail baad mein. Naam Russian nesting dolls se aaya: bade ke andar chhota, uske andar aur chhota.

Fayda: ek hi model, aur tum storage/latency ke hisaab se size chuno. Jaise: pehle pass mein 256-d vectors se tez search, phir top-100 ko full 3072-d se rescore. Ek zaroori kaam mat bhoolna: **kaatne ke baad dobara L2-normalise karo**, warna vector ki length 1 nahi rahegi aur cosine = dot wali shortcut toot jaayegi.

Toy experiment: 500 documents (25 topics), 64-d. Ek set "MRL-style" hai (topic ki information shuru ki dimensions mein zyada), doosra same data ko random rotation se ghuma ke banaya hai (information saari dimensions mein barabar, jaise ek model jo truncation ke liye train nahi hua). Phir har set ko 32/16/8 dims pe kaat ke dekhte hain ki top-10 kitna bacha:

```java run
import java.util.*;

public class Main {
    static final int DIM = 64, DOCS = 500, QUERIES = 50, K = 10;

    static double dot(double[] a, double[] b, int dims) {
        double s = 0;
        for (int i = 0; i < dims; i++) s += a[i] * b[i];
        return s;
    }

    // Cut to the first `dims` numbers; optionally L2-normalise the prefix again
    static double[] truncate(double[] v, int dims, boolean renormalise) {
        double[] out = Arrays.copyOf(v, dims);
        if (renormalise) {
            double n = Math.sqrt(dot(out, out, dims));
            for (int i = 0; i < dims; i++) out[i] /= n;
        }
        return out;
    }

    static double[] unit(double[] v) { return truncate(v, v.length, true); }

    static List<Integer> topK(double[] q, double[][] docs) {
        Integer[] ids = new Integer[docs.length];
        for (int i = 0; i < ids.length; i++) ids[i] = i;
        Arrays.sort(ids, (x, y) -> Double.compare(dot(q, docs[y], q.length), dot(q, docs[x], q.length)));
        return Arrays.asList(ids).subList(0, K);
    }

    // Average overlap@K between the full-size ranking and a ranking on truncated vectors
    static double overlap(double[][] docs, double[][] queries, int dims, boolean renormalise) {
        double[][] td = new double[docs.length][];
        for (int i = 0; i < docs.length; i++) td[i] = truncate(docs[i], dims, renormalise);
        double total = 0;
        for (double[] q : queries) {
            Set<Integer> full = new HashSet<>(topK(q, docs));
            List<Integer> cut = topK(truncate(q, dims, renormalise), td);
            total += cut.stream().filter(full::contains).count() / (double) K;
        }
        return total / queries.length;
    }

    // Fraction of the top-K that belongs to the query's own topic (what a user would call "relevant")
    static double topicPrecision(double[][] docs, double[][] queries, int[] queryTopic, int dims) {
        double[][] td = new double[docs.length][];
        for (int i = 0; i < docs.length; i++) td[i] = truncate(docs[i], dims, true);
        double total = 0;
        for (int q = 0; q < queries.length; q++) {
            final int t = queryTopic[q];
            total += topK(truncate(queries[q], dims, true), td).stream().filter(id -> id % 25 == t).count() / (double) K;
        }
        return total / queries.length;
    }

    public static void main(String[] args) {
        Random rnd = new Random(7);
        // "Matryoshka-style" vectors: early dimensions carry most of the variance (the coarse meaning),
        // later dimensions add finer detail. 25 topics, each document = topic centre + noise.
        double[] scale = new double[DIM];
        for (int i = 0; i < DIM; i++) scale[i] = 1.0 / Math.sqrt(1 + i);
        double[][] centres = new double[25][DIM];
        for (double[] c : centres) for (int i = 0; i < DIM; i++) c[i] = 1.5 * rnd.nextGaussian() * scale[i];
        double[][] mrl = new double[DOCS][DIM];
        for (int d = 0; d < DOCS; d++) {
            double[] c = centres[d % 25];
            for (int i = 0; i < DIM; i++) mrl[d][i] = c[i] + 0.25 * rnd.nextGaussian();
            mrl[d] = unit(mrl[d]);
        }
        double[][] mrlQ = new double[QUERIES][DIM];
        int[] queryTopic = new int[QUERIES];
        for (int q = 0; q < QUERIES; q++) {
            int src = rnd.nextInt(DOCS);
            queryTopic[q] = src % 25;
            double[] base = mrl[src];
            for (int i = 0; i < DIM; i++) mrlQ[q][i] = base[i] + 0.05 * rnd.nextGaussian();
            mrlQ[q] = unit(mrlQ[q]);
        }

        // Same geometry, but rotated by a random orthonormal matrix: the information is now spread
        // evenly over all dimensions, like a model that was NOT trained for truncation.
        double[][] rot = randomRotation(rnd);
        double[][] flat = rotateAll(rot, mrl), flatQ = rotateAll(rot, mrlQ);

        System.out.println("overlap@10 = share of the full 64-d top-10 that survives; topic@10 = share of top-10 on the right topic");
        System.out.println("dims | MRL-style: overlap  no-renorm  topic | spread-evenly: overlap  topic");
        for (int dims : new int[] {64, 32, 16, 8}) {
            System.out.printf(Locale.ROOT, "%4d |            %5.2f      %5.2f   %4.2f |                %5.2f   %4.2f%n", dims,
                    overlap(mrl, mrlQ, dims, true), overlap(mrl, mrlQ, dims, false), topicPrecision(mrl, mrlQ, queryTopic, dims),
                    overlap(flat, flatQ, dims, true), topicPrecision(flat, flatQ, queryTopic, dims));
        }
        double[] cut = truncate(mrl[0], 16, false);
        System.out.printf(Locale.ROOT, "%nnorm of doc 0 cut to 16 dims without renormalising: %.4f%n", Math.sqrt(dot(cut, cut, 16)));
    }

    static double[][] randomRotation(Random rnd) {               // Gram-Schmidt on random Gaussian rows
        double[][] m = new double[DIM][DIM];
        for (int r = 0; r < DIM; r++) {
            for (int i = 0; i < DIM; i++) m[r][i] = rnd.nextGaussian();
            for (int p = 0; p < r; p++) {
                double proj = dot(m[r], m[p], DIM);
                for (int i = 0; i < DIM; i++) m[r][i] -= proj * m[p][i];
            }
            m[r] = unit(m[r]);
        }
        return m;
    }

    static double[][] rotateAll(double[][] rot, double[][] vs) {
        double[][] out = new double[vs.length][DIM];
        for (int v = 0; v < vs.length; v++) for (int r = 0; r < DIM; r++) out[v][r] = dot(rot[r], vs[v], DIM);
        return out;
    }
}
```

```output
overlap@10 = share of the full 64-d top-10 that survives; topic@10 = share of top-10 on the right topic
dims | MRL-style: overlap  no-renorm  topic | spread-evenly: overlap  topic
  64 |             1.00       1.00   1.00 |                 1.00   1.00
  32 |             0.77       0.75   1.00 |                 0.71   0.96
  16 |             0.68       0.63   0.98 |                 0.60   0.87
   8 |             0.63       0.51   0.97 |                 0.34   0.50

norm of doc 0 cut to 16 dims without renormalising: 0.7549
```

Kaise padhein:

- **overlap** = full 64-d top-10 mein se kitne kaatne ke baad bhi top-10 mein rahe. **topic** = top-10 mein se kitne sahi topic ke hain (user ke liye "relevant" yahi hai).
- MRL-style pe 8 dims (8x chhota) pe bhi **topic@10 0.97**: moti relevance bachi hui hai. Exact order (overlap 0.63) zaroor hila, kyunki baarik detail ki dimensions kat gayi. Yahi typical trade-off hai, aur isliye "chhota vector se candidates, bade se rescore" pattern chalta hai.
- "Spread-evenly" (non-MRL) wale ko 8 dims pe kaato toh topic@10 **0.50** pe gir jaata hai. Matlab truncation sirf un models pe safe hai jo iske liye train hue hain (model card mein MRL ya "flexible dimensions" likha hoga).
- **no-renorm** column har kaati hui size pe renormalised se kharab hai (8 dims pe 0.51 vs 0.63): kaate hue vectors ki length alag-alag hai (doc 0 ki 0.7549), toh dot product phir se "lambe vector ko favour" wali galti karta hai.

::: note
**Current as of Dec 2026** (docs/ai-facts.md E1, E2, E5, E6): MRL ka paper Kusupati et al., arXiv 2205.13147 (2022) hai. OpenAI ka `dimensions` parameter vectors chhote karta hai, aur docs kehte hain ki haath se kaato toh dobara normalise karo. Google ke Gemini embedding models MRL-trained hain (`output_dimensionality`); `gemini-embedding-2` truncated output khud normalise karta hai, `001` mein tumhe karna hai. Qwen3-Embedding MRL 32 dims tak support karta hai.
:::

### Query aur document: asymmetric embeddings

Search mein query aur document ek jaise nahi hote: query chhoti ("refund kab aayega"), document lamba aur formal ("Refunds are processed within 5–7 business days..."). Kai embedding models isliye **asymmetric** hote hain: query embed karte waqt ek mode/prefix, document ke liye doosra. Kuch models text ke aage ek task prefix ya instruction lagwaate hain ("query: ...", "passage: ..." jaisa), kuch API mein ek "input type" jaisa field dete hain. Exact naam har model ka alag hai, toh docs padho. Rules:

- **Ingestion pe document mode, search pe query mode.** Ulta karoge toh model kaam karega par recall chupchaap gir jaayega; koi error nahi aayega.
- Symmetric tasks (dedupe, clustering, "similar tickets") mein dono taraf same mode, kyunki dono taraf same tarah ka text hai.
- Prefix/instruction bhi model ka "version" hai: prefix badla toh purane vectors se compare karna utna hi galat hai jitna model badalna.

## Production rules: same model, versioning, re-embedding

### Rule 1: query aur documents ka model same (aur version bhi)

Har embedding model ka apna space hai. Model A ka vector `[0.12, -0.40, ...]` aur model B ka `[0.12, -0.40, ...]` ka matlab bilkul alag hai, chahe dimensions same hon. Model B se query embed karke model A ke vectors mein dhoondhoge toh koi error nahi aayega, bas results kachra honge. Same model ka naya version bhi naya space hai. Neeche do "models" hain (same hashing algorithm, alag seed, yaani bilkul alag spaces), aur ek store jo apne model id ke saath vectors rakhta hai:

```java run
import java.nio.charset.StandardCharsets;
import java.util.*;

public class Main {
    // Two "embedding models": same algorithm, different seeds. Think of them as model v1 and model v2.
    // Their vector spaces are unrelated, exactly like two real models (or two versions of one model).
    record EmbeddingModel(String id, int seed, int dim) {
        double[] embed(String text) {
            double[] v = new double[dim];
            for (String w : text.toLowerCase(Locale.ROOT).split("[^a-z0-9]+")) {
                if (w.isEmpty()) continue;
                String padded = "#" + w + "#";
                for (int i = 0; i + 3 <= padded.length(); i++) {
                    int h = 0x811c9dc5 ^ seed;
                    for (byte b : padded.substring(i, i + 3).getBytes(StandardCharsets.UTF_8)) { h ^= (b & 0xff); h *= 0x01000193; }
                    v[Math.floorMod(h >>> 1, dim)] += (h & 1) == 0 ? 1 : -1;
                }
            }
            double n = Math.sqrt(Arrays.stream(v).map(x -> x * x).sum());
            for (int i = 0; i < dim; i++) v[i] /= n;
            return v;
        }
    }

    record Hit(String docId, double score) {
        public String toString() { return docId + String.format(Locale.ROOT, "(%.3f)", score); }
    }

    // A store that remembers which model produced its vectors, and refuses to mix them
    static class VectorStore {
        final String modelId;
        final Map<String, double[]> vectors = new TreeMap<>();
        VectorStore(String modelId) { this.modelId = modelId; }

        void put(String docId, String queryModelId, double[] v) {
            if (!modelId.equals(queryModelId)) throw new IllegalArgumentException("store is " + modelId + ", vector is " + queryModelId);
            vectors.put(docId, v);
        }

        List<Hit> search(String queryModelId, double[] q, int k) {
            if (!modelId.equals(queryModelId))
                throw new IllegalStateException("query embedded with " + queryModelId + " but store holds " + modelId + " vectors");
            return rawSearch(q, k);
        }

        List<Hit> rawSearch(double[] q, int k) {                  // what a store WITHOUT the check does
            List<Hit> hits = new ArrayList<>();
            vectors.forEach((id, v) -> {
                double s = 0;
                for (int i = 0; i < q.length; i++) s += q[i] * v[i];
                hits.add(new Hit(id, s));
            });
            hits.sort(Comparator.comparingDouble(Hit::score).reversed());
            return hits.subList(0, k);
        }
    }

    public static void main(String[] args) {
        Map<String, String> docs = new TreeMap<>(Map.of(
                "kb-1", "How to request a refund for an order",
                "kb-2", "Track your parcel delivery status",
                "kb-3", "Reset a forgotten account password",
                "kb-4", "Change the delivery address of an order"));
        EmbeddingModel v1 = new EmbeddingModel("embed-v1", 1, 256);
        EmbeddingModel v2 = new EmbeddingModel("embed-v2", 2, 256);

        VectorStore store = new VectorStore(v1.id());
        docs.forEach((id, text) -> store.put(id, v1.id(), v1.embed(text)));

        String query = "refund my order";
        System.out.println("query with v1 (same model) : " + store.search(v1.id(), v1.embed(query), 2));
        System.out.println("query with v2, no check    : " + store.rawSearch(v2.embed(query), 2));
        try {
            store.search(v2.id(), v2.embed(query), 2);
        } catch (IllegalStateException e) {
            System.out.println("query with v2, with check  : " + e.getMessage());
        }

        // Migration: build the v2 index next to the v1 one (backfill), then switch reads in one step
        VectorStore next = new VectorStore(v2.id());
        int done = 0;
        for (var e : docs.entrySet()) {
            next.put(e.getKey(), v2.id(), v2.embed(e.getValue()));
            done++;
        }
        System.out.println();
        System.out.println("backfill embed-v2: " + done + "/" + docs.size() + " docs re-embedded");
        VectorStore live = next;                                     // flip the read pointer after the backfill
        System.out.println("query with v2 after switch : " + live.search(v2.id(), v2.embed(query), 2));
    }
}
```

```output
query with v1 (same model) : [kb-1(0.598), kb-4(0.228)]
query with v2, no check    : [kb-4(0.046), kb-1(0.000)]
query with v2, with check  : query embedded with embed-v2 but store holds embed-v1 vectors

backfill embed-v2: 4/4 docs re-embedded
query with v2 after switch : [kb-1(0.515), kb-4(0.241)]
```

- Same model (v1) se query: kb-1 (refund doc) top pe, score 0.598.
- v2 se query, v1 store mein, **bina check**: koi exception nahi, top result kb-4 (delivery address) with 0.046, yaani noise. Production mein ye bug kaisa dikhta hai? "Search achanak bekaar ho gaya", dashboards green, koi error log nahi.
- Check wala store turant fail karta hai: "query embedded with embed-v2 but store holds embed-v1 vectors". Fail fast, chupchaap galat results se kahin behtar.
- Migration: v2 ka naya index **v1 ke saath-saath** banao (backfill), poora hone pe reads ek jhatke mein switch karo. Beech mein v1 index live rehta hai, toh downtime nahi. Purana index kuch din rakho taaki rollback ho sake.

### Versioned storage ka design

Har vector ke saath ye metadata rakho: `embedding_model` (naam + version), `dims`, normalised hai ya nahi, prefix/input type, `embedded_at`, aur source text ka hash. Table mein ek design:

```sql
-- One row per chunk; one vector column per embedding model generation
CREATE TABLE chunk_embedding (
    chunk_id        BIGINT       NOT NULL,
    model           TEXT         NOT NULL,   -- e.g. 'embed-v1', 'embed-v2'
    dims            INT          NOT NULL,
    content_sha256  TEXT         NOT NULL,   -- re-embed only when the text changed
    embedding       BYTEA        NOT NULL,   -- or vector(n) with pgvector, see aie-08
    embedded_at     TIMESTAMPTZ  NOT NULL,
    PRIMARY KEY (chunk_id, model)
);
```

`(chunk_id, model)` primary key ka fayda: v1 aur v2 dono saath reh sakte hain, backfill ka progress `count(*) where model = 'embed-v2'` se dikh jaata hai, aur `content_sha256` se pata chalta hai ki text badla ya nahi (badla nahi toh dobara embed mat karo, paisa aur time bachao). Query side pe config mein **ek** active model hota hai, aur search code usi model ki rows padhta hai.

```mermaid
flowchart LR
    subgraph ING["Ingestion"]
        D["chunk text"] --> H{"hash changed?"}
        H -->|yes| EM["embed with active model"]
        EM --> S[("vectors + model id")]
        H -->|no| SKIP["skip"]
    end
    subgraph QRY["Query"]
        Q["user query"] --> EQ["embed with SAME model, query mode"]
        EQ --> SR["search only rows of that model"]
        S --> SR
    end
```

### Re-embedding kitna mehenga hai

Back-of-envelope ([hld-07](#/topic/hld-07) style), **illustrative** numbers: 10 million chunks × ~500 tokens = 5 billion tokens. Maan lo embedding price $0.02 per million tokens (illustrative): 5,000 million × $0.02 = **$100**. Paisa aksar chhota hota hai. Asli kharcha hai **time aur operations**: rate limits (tokens per minute) ke andar 5 billion tokens bhejna, batch jobs, failures pe resume, naya index build karna (ANN index build ghante le sakta hai, [aie-08](#/topic/aie-08)), aur dono indexes ki memory saath rakhna. Isliye:

- Embedding model **soch ke** chuno; har mahine badalne wali cheez nahi hai.
- Backfill job ko idempotent banao (chunk_id + model pe upsert), checkpoint rakho, aur batch APIs use karo jahan milein ([aie-05](#/topic/aie-05)).
- Same text dobara aaye toh embedding cache karo, key = `hash(model + prefix + text)`. Query embeddings ka bhi chhota cache rakho: popular queries baar-baar aati hain.

### Input length limit aur truncation

Har model ka max input tokens hota hai. Usse lamba text bhejoge toh API ya toh error degi ya **chupchaap truncate** karegi (pehle N tokens embed, baaki gayab), model aur provider pe depend karta hai. Truncation sabse khatarnaak hai: document ka aakhri hissa kabhi search mein aayega hi nahi, aur kisi ko pata nahi chalega. Bachne ka tareeka: ingestion pe tokens gino, limit se pehle chunk karo ([aie-09](#/topic/aie-09)), aur jo chunk limit cross kare use log karo. Aur yaad rakho: limit ke andar bhi bahut lamba chunk "mush" ban jaata hai (pooling demo).

::: interview
"Hum embedding model upgrade karna chahte hain. Plan batao." Strong answer: "Pehle naye model ko apne retrieval eval set pe purane ke against naapunga: recall@10, MRR, aur latency/cost. Jeet hui toh migration: naye model ke vectors alag column ya alag index mein, `(chunk_id, model)` key ke saath, ek idempotent backfill job jo checkpoint ke saath batches mein embed kare. Backfill ke dauran reads purane index se. Backfill poora, naya index built, ek shadow ya A/B test chalaya, phir config flag se query path ek saath switch karunga, kyunki query aur documents ka model same hona chahiye, mix nahi kar sakte. Purana index rollback ke liye kuch din rakhunga, phir delete. Thresholds (jaise 'no relevant result' cutoff) naye model pe dobara calibrate karne padenge."
:::

## Storage maths aur quantisation

Vector storage ka formula seedha hai: **N × d × bytes per number**. float32 = 4 bytes, float16 = 2, int8 = 1, binary = 1 bit (1/8 byte). Upar se ids, text, metadata aur ANN index ka overhead alag ([aie-08](#/topic/aie-08) mein graph overhead ka hisaab).

**Quantisation** = numbers ko kam bits mein rakhna:

- **float16 / bfloat16**: aadhi memory, ranking pe asar aksar na ke barabar.
- **int8 (scalar quantisation)**: har number ko ek scale se `[-127, 127]` mein round karo. 4x chhota.
- **binary**: sirf sign rakho (positive = 1, negative = 0), distance = Hamming (kitne bits alag), jo CPU pe `XOR` + `popcount` se bahut tez hai. 32x chhota, par information bahut gayi.
- **Rescoring**: binary (ya int8) se pehle tez shortlist banao (jaise top-50), phir un 50 ko full-precision vectors se dobara score karo. Index chhota aur tez, aur final ranking almost exact. Full vectors disk pe ya sasti storage mein reh sakte hain, kyunki sirf 50 padhne hain.

Neeche pehle 10 million vectors ki memory table, phir ek experiment ki quantisation ranking ko kitna bigaadta hai:

```java run
import java.util.*;

public class Main {
    static final int N = 2000, D = 128, Q = 50, K = 10;

    public static void main(String[] args) {
        // Part 1: raw storage for 10 million chunks (vectors only; ids, text and index come on top)
        long chunks = 10_000_000L;
        System.out.println("10M vectors      float32    float16       int8     binary");
        for (int dims : new int[] {384, 768, 1024, 1536, 3072}) {
            System.out.printf(Locale.ROOT, "%5d dims   %8.2f GB %8.2f GB %8.2f GB %8.2f GB%n", dims,
                    gb(chunks * dims * 4), gb(chunks * dims * 2), gb(chunks * dims), gb(chunks * dims / 8));
        }

        // Part 2: what quantisation costs in ranking quality (clustered unit vectors, fixed seed)
        Random rnd = new Random(11);
        double[][] centres = new double[40][D];
        for (double[] c : centres) for (int i = 0; i < D; i++) c[i] = rnd.nextGaussian();
        float[][] docs = new float[N][];
        for (int n = 0; n < N; n++) {
            double[] v = new double[D];
            for (int i = 0; i < D; i++) v[i] = centres[n % 40][i] + 0.8 * rnd.nextGaussian();
            docs[n] = unit(v);
        }
        float[][] queries = new float[Q][];
        for (int q = 0; q < Q; q++) {
            double[] v = new double[D];
            float[] base = docs[rnd.nextInt(N)];
            for (int i = 0; i < D; i++) v[i] = base[i] + 0.05 * rnd.nextGaussian();
            queries[q] = unit(v);
        }

        // int8: one global scale, x -> round(x * 127 / maxAbs)
        float maxAbs = 0;
        for (float[] v : docs) for (float x : v) maxAbs = Math.max(maxAbs, Math.abs(x));
        float scale = 127f / maxAbs;
        byte[][] i8 = new byte[N][D];
        for (int n = 0; n < N; n++) for (int i = 0; i < D; i++) i8[n][i] = (byte) Math.round(docs[n][i] * scale);
        // binary: keep only the sign of each number, 1 bit per dimension
        long[][] bits = new long[N][];
        for (int n = 0; n < N; n++) bits[n] = signBits(docs[n]);

        double rInt8 = 0, rBin = 0, rBinRescore = 0;
        for (float[] q : queries) {
            Set<Integer> exact = new HashSet<>(top(N, K, n -> dot(q, docs[n])));
            byte[] qi8 = new byte[D];
            for (int i = 0; i < D; i++) qi8[i] = (byte) Math.round(q[i] * scale);
            rInt8 += recall(exact, top(N, K, n -> dotI8(qi8, i8[n])));
            long[] qb = signBits(q);
            rBin += recall(exact, top(N, K, n -> -hamming(qb, bits[n])));
            List<Integer> shortlist = top(N, 50, n -> -hamming(qb, bits[n]));      // binary first pass: 50 candidates
            List<Integer> rescored = new ArrayList<>(shortlist);
            rescored.sort((a, b) -> Double.compare(dot(q, docs[b]), dot(q, docs[a])));  // exact rescore
            rBinRescore += recall(exact, rescored.subList(0, K));
        }
        System.out.println();
        System.out.println("recall@10 vs float32 exact search (" + N + " vectors, " + D + " dims, " + Q + " queries)");
        System.out.printf(Locale.ROOT, "  int8                         : %.3f  (4x smaller)%n", rInt8 / Q);
        System.out.printf(Locale.ROOT, "  binary (Hamming)             : %.3f  (32x smaller)%n", rBin / Q);
        System.out.printf(Locale.ROOT, "  binary top-50 + float rescore: %.3f  (32x smaller index, floats kept for rescoring)%n", rBinRescore / Q);
    }

    static double gb(long bytes) { return bytes / 1e9; }

    static float[] unit(double[] v) {
        double n = 0;
        for (double x : v) n += x * x;
        n = Math.sqrt(n);
        float[] out = new float[v.length];
        for (int i = 0; i < v.length; i++) out[i] = (float) (v[i] / n);
        return out;
    }

    static double dot(float[] a, float[] b) {
        double s = 0;
        for (int i = 0; i < a.length; i++) s += a[i] * b[i];
        return s;
    }

    static double dotI8(byte[] a, byte[] b) {
        long s = 0;
        for (int i = 0; i < a.length; i++) s += a[i] * b[i];
        return s;
    }

    static long[] signBits(float[] v) {
        long[] out = new long[(v.length + 63) / 64];
        for (int i = 0; i < v.length; i++) if (v[i] > 0) out[i / 64] |= 1L << (i % 64);
        return out;
    }

    static int hamming(long[] a, long[] b) {
        int h = 0;
        for (int i = 0; i < a.length; i++) h += Long.bitCount(a[i] ^ b[i]);
        return h;
    }

    // ids of the k best items by score (ties broken by the smaller id, so the result is deterministic)
    static List<Integer> top(int n, int k, java.util.function.IntToDoubleFunction score) {
        Integer[] ids = new Integer[n];
        double[] s = new double[n];
        for (int i = 0; i < n; i++) { ids[i] = i; s[i] = score.applyAsDouble(i); }
        Arrays.sort(ids, (a, b) -> s[a] != s[b] ? Double.compare(s[b], s[a]) : Integer.compare(a, b));
        return Arrays.asList(ids).subList(0, k);
    }

    static double recall(Set<Integer> exact, List<Integer> found) {
        return found.stream().filter(exact::contains).count() / (double) exact.size();
    }
}
```

```output
10M vectors      float32    float16       int8     binary
  384 dims      15.36 GB     7.68 GB     3.84 GB     0.48 GB
  768 dims      30.72 GB    15.36 GB     7.68 GB     0.96 GB
 1024 dims      40.96 GB    20.48 GB    10.24 GB     1.28 GB
 1536 dims      61.44 GB    30.72 GB    15.36 GB     1.92 GB
 3072 dims     122.88 GB    61.44 GB    30.72 GB     3.84 GB

recall@10 vs float32 exact search (2000 vectors, 128 dims, 50 queries)
  int8                         : 0.980  (4x smaller)
  binary (Hamming)             : 0.496  (32x smaller)
  binary top-50 + float rescore: 0.990  (32x smaller index, floats kept for rescoring)
```

Hisaab check: 10M × 1536 × 4 bytes = 61.44 × 10⁹ bytes = 61.44 GB; binary mein 1536 bits = 192 bytes per vector, × 10M = 1.92 GB. Results:

- **int8**: recall@10 0.980, 4x kam memory. Zyaadatar systems ke liye ye "free lunch" ke kaafi paas hai.
- **binary akela**: 0.496, aadhe sahi neighbours gayab. Sirf sign se baarik ranking nahi banti.
- **binary + rescore**: 0.990. Binary ne sahi candidates top-50 mein pakad liye the, bas unka order galat tha; full vectors se rescore ne order theek kar diya. Production ka pattern yahi hai: **coarse se candidates, fine se rescore**. Yahi idea Matryoshka (chhota prefix, phir full) aur [aie-08](#/topic/aie-08) ke PQ mein bhi aayega.

Ek baat: ye numbers is toy data (128-d, clustered, seeded) ke hain. Asli models pe asar model aur data pe depend karta hai, isliye quantisation on karne se pehle apne eval set pe recall naapo.

::: note
**Current as of Dec 2026** (docs/ai-facts.md E3, H8): Cohere ke embed models float ke saath int8 aur binary output bhi dete hain. Elasticsearch 9.0 mein `dense_vector` float vectors default se `int8_hnsw` (quantised) index hote hain. pgvector ke `halfvec` (float16) aur `binary_quantize` [aie-08](#/topic/aie-08) mein.
:::

::: interview
"10 million chunks hain, 1536-dim embeddings. Kitni memory lagegi aur kaise kam karoge?" Strong answer: "Raw float32: 10M × 1536 × 4 = ~61 GB, sirf vectors ke liye; ANN index (jaise HNSW) ka graph aur ids upar se. Kam karne ke options: float16 se ~31 GB, int8 se ~15 GB, jismein recall usually thoda hi girta hai; binary quantisation se ~2 GB, par wo akela kaafi lossy hai, toh binary se top-50/100 shortlist aur phir full vectors se rescore. Agar model Matryoshka-trained hai toh 1536 se 512 ya 768 dims pe kaat ke renormalise kar sakte hain. Jo bhi chunu, apne eval set pe recall@10 naap ke chunuga, guess se nahi."
:::

## Uses: search ke aage bhi

### Semantic search

Sabse common use: documents ke vectors pehle se bana ke store karo; query aaye toh uska vector banao (query mode, same model), aur sabse paas ke k documents lo. Ye "sabse paas ke k" N bade hone pe kaise tez hota hai, woh poora [aie-08](#/topic/aie-08) hai. Aur retrieval quality (hybrid BM25 + vector, reranking, query rewriting) [aie-10](#/topic/aie-10) mein.

### Near-duplicates aur dedupe

Do items ka cosine ek threshold se upar toh "shayad duplicate". Catalog mein same product alag sellers ne alag title se daala, ya same sawaal forum pe do baar. Lexical duplicates (typos, case, punctuation) ke liye character-trigram embedder hi kaafi hai. Par dekho threshold chunna kitna mushkil hai:

```java run
import java.nio.charset.StandardCharsets;
import java.util.*;

public class Main {
    // Character-trigram hashing embedder (no stop words): good at spelling variants, blind to meaning
    static double[] embed(String text) {
        int dim = 1024;
        double[] v = new double[dim];
        for (String w : text.toLowerCase(Locale.ROOT).split("[^a-z0-9]+")) {
            if (w.isEmpty()) continue;
            String padded = "#" + w + "#";
            for (int i = 0; i + 3 <= padded.length(); i++) {
                int h = 0x811c9dc5;
                for (byte b : padded.substring(i, i + 3).getBytes(StandardCharsets.UTF_8)) { h ^= (b & 0xff); h *= 0x01000193; }
                v[Math.floorMod(h >>> 1, dim)] += (h & 1) == 0 ? 1 : -1;
            }
        }
        double n = Math.sqrt(Arrays.stream(v).map(x -> x * x).sum());
        for (int i = 0; i < dim; i++) v[i] /= n;
        return v;
    }

    static double cos(String a, String b) {
        double[] x = embed(a), y = embed(b);
        double s = 0;
        for (int i = 0; i < x.length; i++) s += x[i] * y[i];
        return s;
    }

    record Pair(String a, String b, boolean reallySame, double sim) {}

    public static void main(String[] args) {
        String[][] raw = {
            {"Acme Phone X2 128GB Black", "ACME phone X2 (128GB, black)", "same"},
            {"Acme Phone X2 128GB Black", "Acme Phone X2 128GB Blak", "same"},
            {"Acme Phone X2 128GB Black", "Acme Phone X2 256GB Black", "different"},
            {"Acme Phone X2 128GB Black", "Acme Phone X3 128GB Black", "different"},
            {"Acme Phone X2 128GB Black", "Steel water bottle 1 litre", "different"}};
        List<Pair> pairs = new ArrayList<>();
        for (String[] r : raw) pairs.add(new Pair(r[0], r[1], r[2].equals("same"), cos(r[0], r[1])));
        pairs.sort(Comparator.comparingDouble(Pair::sim).reversed());

        System.out.println("near-duplicate candidates (sorted by cosine):");
        for (Pair p : pairs) System.out.printf(Locale.ROOT, "  %.3f  %-30s truth: %s%n", p.sim(), p.b(), p.reallySame() ? "duplicate" : "different product");

        System.out.println();
        for (double threshold : new double[] {0.75, 0.85, 0.95}) {
            int tp = 0, fp = 0, fn = 0;
            for (Pair p : pairs) {
                boolean flagged = p.sim() >= threshold;
                if (flagged && p.reallySame()) tp++;
                if (flagged && !p.reallySame()) fp++;
                if (!flagged && p.reallySame()) fn++;
            }
            System.out.printf(Locale.ROOT, "threshold %.2f: duplicates caught %d of 2, false alarms %d, missed %d%n", threshold, tp, fp, fn);
        }

    }
}
```

```output
near-duplicate candidates (sorted by cosine):
  1.000  ACME phone X2 (128GB, black)   truth: duplicate
  0.901  Acme Phone X3 128GB Black      truth: different product
  0.878  Acme Phone X2 128GB Blak       truth: duplicate
  0.810  Acme Phone X2 256GB Black      truth: different product
  0.000  Steel water bottle 1 litre     truth: different product

threshold 0.75: duplicates caught 2 of 2, false alarms 2, missed 0
threshold 0.85: duplicates caught 2 of 2, false alarms 1, missed 0
threshold 0.95: duplicates caught 1 of 2, false alarms 0, missed 1
```

- `ACME phone X2 (128GB, black)` pe 1.000: lowercase aur punctuation hatne ke baad words same.
- Typo wala `Blak` 0.878 pe hai, aur **alag product** `X3` 0.901 pe, yaani typo wale se **upar**. `256GB` wala alag product bhi 0.810 pe.
- Koi bhi threshold saaf nahi baantta: 0.85 pe ek false alarm, 0.95 pe ek duplicate chhoot gaya. Kyun? Embedding ke liye "X2" aur "X3" ek character ka farak hai, par business ke liye bilkul alag phone.

Production mein embedding similarity sirf **candidates** deti hai. Final decision structured fields pe (model number, storage, colour, brand ka exact match) ya ek classifier/LLM judge ya human review pe. Bade scale pe har pair compare karna N² hai; wahan nearest-neighbour search ([aie-08](#/topic/aie-08)) ya MinHash/LSH jaise tareeke candidate pairs dete hain.

### Clustering

Vectors ko groups mein baanto (k-means jaise algorithms se): "is hafte ke 40,000 tickets kin topics pe hain?", "kaunse search queries ka koi achha result nahi aata?". Process: embed → cluster (k chuno, ya density-based algorithm jo k khud nikaale) → har cluster ke 5-10 examples padho (ya LLM se cluster ka naam likhwao) → naam do. Trap: clusters wahi dikhayenge jo embedding model "similar" samajhta hai. Agar model tone ya language pe zyada dhyan deta hai toh tumhe "angry tickets" aur "Hinglish tickets" ke clusters milenge, topic ke nahi. k-means ka idea [aie-08](#/topic/aie-08) ke IVF index mein dobara aayega.

### Classification: sabse paas wale labelled example ka label

Har class ke kuch labelled examples embed karo. Naya item aaye toh uske **k nearest** labelled examples dekho aur unka (similarity-weighted) vote lo: **kNN classifier**. Koi training nahi, naya label jodna = kuch examples jodna, aur "kyun ye label?" ka jawab = "ye 3 examples sabse paas the". Ticket routing ka toy, haath se likhe vectors ke saath:

```java run
import java.util.*;

public class Main {
    record Example(String text, String label, double[] v) {}
    record Neighbour(Example ex, double sim) {}

    static double[] unit(double... v) {
        double n = Math.sqrt(Arrays.stream(v).map(x -> x * x).sum());
        return Arrays.stream(v).map(x -> x / n).toArray();
    }

    static double dot(double[] a, double[] b) {
        double s = 0;
        for (int i = 0; i < a.length; i++) s += a[i] * b[i];
        return s;
    }

    // k-nearest-neighbour classifier: the k most similar labelled examples vote, weighted by similarity.
    // If even the best match is weak, do not guess: send the ticket to a human.
    static String classify(double[] q, List<Example> train, int k, double minSim, StringBuilder why) {
        List<Neighbour> ns = new ArrayList<>();
        for (Example e : train) ns.add(new Neighbour(e, dot(q, e.v())));
        ns.sort(Comparator.comparingDouble(Neighbour::sim).reversed());
        List<Neighbour> top = ns.subList(0, k);
        Map<String, Double> votes = new TreeMap<>();
        for (Neighbour n : top) votes.merge(n.ex().label(), n.sim(), Double::sum);
        for (Neighbour n : top) why.append(String.format(Locale.ROOT, "%s %.2f, ", n.ex().label(), n.sim()));
        if (top.get(0).sim() < minSim) return "needs-human (best match only " + String.format(Locale.ROOT, "%.2f", top.get(0).sim()) + ")";
        return Collections.max(votes.entrySet(), Map.Entry.comparingByValue()).getKey();
    }

    public static void main(String[] args) {
        // Hand-written stand-ins for model embeddings. Axes: payment, delivery, account, product.
        List<Example> train = List.of(
                new Example("Charged twice for one order",      "billing",  unit(0.95, 0.05, 0.05, 0.10)),
                new Example("Refund not received yet",          "billing",  unit(0.85, 0.20, 0.00, 0.15)),
                new Example("UPI payment failed but money cut", "billing",  unit(0.90, 0.00, 0.20, 0.00)),
                new Example("Parcel stuck in transit",          "delivery", unit(0.05, 0.95, 0.00, 0.05)),
                new Example("Courier marked delivered, got nothing", "delivery", unit(0.15, 0.90, 0.05, 0.10)),
                new Example("Change delivery address",          "delivery", unit(0.00, 0.80, 0.40, 0.00)),
                new Example("OTP not coming on phone",          "account",  unit(0.05, 0.00, 0.95, 0.00)),
                new Example("Cannot log in after password reset", "account", unit(0.00, 0.05, 0.95, 0.05)),
                new Example("Update email on my profile",       "account",  unit(0.00, 0.10, 0.90, 0.10)));

        Map<String, double[]> incoming = new LinkedHashMap<>();
        incoming.put("Money deducted twice, need refund",    unit(0.92, 0.10, 0.05, 0.10));
        incoming.put("Where is my package?",                 unit(0.05, 0.97, 0.05, 0.00));
        incoming.put("Wrong address on order, OTP issue",    unit(0.05, 0.60, 0.70, 0.00));
        incoming.put("The blender smells of burning plastic", unit(0.10, 0.05, 0.05, 0.98));

        for (var e : incoming.entrySet()) {
            StringBuilder why = new StringBuilder();
            String label = classify(e.getValue(), train, 3, 0.60, why);
            System.out.printf("%-38s -> %s%n", e.getKey(), label);
            System.out.println("    neighbours: " + why.substring(0, why.length() - 2));
        }
    }
}
```

```output
Money deducted twice, need refund      -> billing
    neighbours: billing 1.00, billing 0.99, billing 0.98
Where is my package?                   -> delivery
    neighbours: delivery 1.00, delivery 0.99, delivery 0.92
Wrong address on order, OTP issue      -> account
    neighbours: delivery 0.92, account 0.82, account 0.79
The blender smells of burning plastic  -> needs-human (best match only 0.28)
    neighbours: billing 0.28, billing 0.21, delivery 0.18
```

- Pehle do tickets saaf hain: teeno neighbours same label ke, similarity 0.9+.
- "Wrong address on order, OTP issue" do topics ka mix hai. Sabse paas wala example delivery (0.92) hai, par k=3 vote mein do account examples (0.82 + 0.79 = 1.61) ne delivery (0.92) ko hara diya. k=1 hota toh delivery aata. Asli fix: ye ticket **multi-label** hai (dono teams ko jaana chahiye); single-label kNN isko theek se represent nahi kar sakta. Is tarah ke tickets ko eval set mein rakho.
- Blender wala ticket kisi class ke paas nahi (best 0.28). Classifier **guess nahi karta**, "needs-human" bolta hai. Ye threshold (yahan 0.60) bahut zaroori hai: kNN hamesha koi na koi label de dega, chahe item kisi class jaisa ho hi nahi. Naye categories ("product quality") ka pata bhi isi se chalta hai.

Kab kNN, kab LLM se classification ([aie-06](#/topic/aie-06) ka prompting), kab trained classifier? kNN: sasta, tez, labels baar-baar badalte hain, kuch sau labelled examples hain. LLM: labels ke liye reasoning chahiye, examples kam hain, volume kam hai. Trained classifier (embeddings ke upar logistic regression jaisa): hazaaron labelled examples hain aur best accuracy chahiye.

### Recommendations

Items (products, videos, articles) aur users ko same space mein vectors do: user ka vector uske dekhe/khareede items se banta hai (jaise unka weighted average, ya ek alag trained "user tower"). Recommend = user vector ke paas wale items, minus jo dekh chuka. Text embeddings yahan **cold start** mein kaam aate hain: naye product ka koi click history nahi, par uske title/description ka embedding turant hai, toh "similar products" pehle din se chal jaata hai. Badi recommendation systems ka poora design (candidate generation + ranking) GenAI System Design track mein hai: [gsd-d07](#/topic/gsd-d07) "Design: Recommendations with Embeddings", aur search wala [gsd-d06](#/topic/gsd-d06) "Design: Semantic Product Search".

## Failure modes: embeddings kahan dhokha dete hain

### Negation, numbers aur exact identifiers

Embeddings "aas-paas ka meaning" pakadte hain, **logic** nahi. Pehle hashing embedder se ek extreme example (yahan sirf spelling dikhti hai, toh problem saaf dikhegi), phir fix:

```java run
import java.nio.charset.StandardCharsets;
import java.util.*;

public class Main {
    // Character-trigram hashing embedder (no stop words): good at spelling variants, blind to meaning
    static double[] embed(String text) {
        int dim = 1024;
        double[] v = new double[dim];
        for (String w : text.toLowerCase(Locale.ROOT).split("[^a-z0-9]+")) {
            if (w.isEmpty()) continue;
            String padded = "#" + w + "#";
            for (int i = 0; i + 3 <= padded.length(); i++) {
                int h = 0x811c9dc5;
                for (byte b : padded.substring(i, i + 3).getBytes(StandardCharsets.UTF_8)) { h ^= (b & 0xff); h *= 0x01000193; }
                v[Math.floorMod(h >>> 1, dim)] += (h & 1) == 0 ? 1 : -1;
            }
        }
        double n = Math.sqrt(Arrays.stream(v).map(x -> x * x).sum());
        for (int i = 0; i < dim; i++) v[i] /= n;
        return v;
    }

    static double cos(String a, String b) {
        double[] x = embed(a), y = embed(b);
        double s = 0;
        for (int i = 0; i < x.length; i++) s += x[i] * y[i];
        return s;
    }

    public static void main(String[] args) {
        String[][] traps = {
            {"refund was approved", "refund was not approved"},
            {"order ORD-48213 is delayed", "order ORD-48231 is delayed"},
            {"transfer 500 rupees", "transfer 50000 rupees"},
            {"error code 4031 on checkout", "error code 4013 on checkout"}};
        System.out.println("pairs that look alike but mean different things:");
        for (String[] t : traps) System.out.printf(Locale.ROOT, "  %.3f  \"%s\" vs \"%s\"%n", cos(t[0], t[1]), t[0], t[1]);

        // The fix for exact identifiers: pull them out and match them exactly, next to the vector score
        String query = "status of ORD-48213";
        String[] docs = {"order ORD-48231 is delayed", "order ORD-48213 is delayed"};
        java.util.regex.Pattern id = java.util.regex.Pattern.compile("ORD-\\d+");
        System.out.println();
        System.out.println("query: " + query);
        for (String d : docs) {
            java.util.regex.Matcher qm = id.matcher(query), dm = id.matcher(d);
            boolean exact = qm.find() && dm.find() && qm.group().equals(dm.group());
            System.out.printf(Locale.ROOT, "  vector %.3f  exact-id match %-5s  %s%n", cos(query, d), exact, d);
        }
    }
}
```

```output
pairs that look alike but mean different things:
  0.922  "refund was approved" vs "refund was not approved"
  0.885  "order ORD-48213 is delayed" vs "order ORD-48231 is delayed"
  0.900  "transfer 500 rupees" vs "transfer 50000 rupees"
  0.870  "error code 4031 on checkout" vs "error code 4013 on checkout"

query: status of ORD-48213
  vector 0.343  exact-id match false  order ORD-48231 is delayed
  vector 0.490  exact-id match true   order ORD-48213 is delayed
```

- "approved" vs "not approved": 0.922. "500" vs "50000 rupees": 0.900. Do alag order ids: 0.885. Ye toy embedder hai, par **learned embeddings mein bhi ye kamzori aam hai**: "not" jaisa ek chhota word poore text ke average vector ko thoda hi hilata hai, numbers aur ids tokenizer mein ajeeb tukdon mein tootte hain ([aie-01](#/topic/aie-01)), aur training data mein "ORD-48213" aur "ORD-48231" ka farak sikhane wale pairs hote hi nahi. Learned model pe numbers thode behtar ya bure ho sakte hain; apne eval set mein aise cases zaroor daalo.
- Fix exact cheezon ke liye exact matching: query se ids/codes/numbers regex ya parser se nikaalo aur unhe **filter ya keyword match** se lagao. Demo mein vector scores 0.343 vs 0.490 the (ek trigram ka farak), par exact-id match ne bina confusion sahi doc bataya.
- Isliye production search lagbhag hamesha **hybrid** hota hai: BM25 (exact words, ids, rare names) + vectors (meaning) + metadata filters (tenant, date, status). [aie-10](#/topic/aie-10) aur [hld-25](#/topic/hld-25).

### Aur kya galat hota hai

| Failure | Kya hota hai | Bachav |
|---|---|---|
| Domain jargon | General model "PNR", "TAT", "UTR" ya internal SKU codes ko kuch nahi samajhta | Domain eval set; hybrid search; domain/fine-tuned embedding model ([aie-22](#/topic/aie-22)) |
| Lamba text | Pooling sab average kar deta hai ("mush"), ya limit pe truncate | Chunking ([aie-09](#/topic/aie-09)), token count check |
| Query–doc mismatch | Chhoti query vs lamba formal doc; galat prefix/mode | Asymmetric mode sahi lagao; query rewriting ([aie-10](#/topic/aie-10)) |
| Multilingual | English model Hinglish/Hindi queries pe kamzor | Multilingual model, aur unhi languages ki queries se eval |
| Model mix | Alag model/version ke vectors compare | Model id har vector ke saath, mismatch pe fail |
| Stale vectors | Text badla par vector purana | `content_sha256` se re-embed, deletes propagate karo |
| Threshold copy-paste | Purane model ka 0.8 cutoff naye pe | Har model pe labelled pairs se calibrate |
| Popular-but-generic docs | Ek "sab kuch" wala doc har query ke top-10 mein | Chunking, dedupe, reranking ([aie-10](#/topic/aie-10)) |

### Embeddings bhi data hain: security

Embeddings ko "sirf numbers" samajh ke halke mein mat lo. Embedding inversion naam ke attacks mein vector se original text ka kuch hissa wapas reconstruct kiya ja sakta hai, toh jis data ke text pe access control hai, uske vectors pe bhi wahi control chahiye. Aur multi-tenant system mein vector search ka result **permission filter** ke baad hi user tak jaana chahiye (tenant A ka chunk tenant B ki query mein aa gaya = data leak). OWASP ki LLM Top 10 list mein iske liye alag category hai. Filtering ka mechanism [aie-08](#/topic/aie-08) mein, permission-aware RAG [aie-10](#/topic/aie-10) aur security [aie-17](#/topic/aie-17) mein.

::: note
**Current as of Dec 2026** (docs/ai-facts.md I8): OWASP Top 10 for LLM Applications 2026 (published 3 Aug 2026) mein **LLM09 Vector and Embedding Weaknesses** hai.
:::

## Interview traps: "kya hoga?"

Pehle khud socho, phir answer.

### Trap 1: "cosine 0.82 hai, matlab 82% similar"

Interviewer: "Do texts ka cosine 0.82 aaya. Kitne similar hain?"

**Answer**: Cosine probability ya percentage nahi hai. Uski scale model pe depend karti hai: kisi model mein unrelated texts bhi kaafi positive cosine dete hain, kisi mein 0 ke paas. 0.82 ka matlab sirf tab kuch hai jab usi model pe labelled pairs se calibrate kiya ho. Ranking ke liye relative order dekho; threshold chahiye toh apne data pe tune karo, aur model badle toh dobara.

### Trap 2: normalised vectors pe L2 index

"Hamare embeddings normalised hain, par vector DB mein index L2 distance pe bana hai, cosine pe nahi. Results galat aayenge?"

**Answer**: Nahi, ranking same aayegi. Unit vectors pe `|a−b|² = 2 − 2cos(a,b)`, toh L2 distance chhota = cosine bada, top-k bilkul same. Score ki values alag dikhengi (distance vs similarity), threshold convert karna padega. Problem tab hai jab vectors normalised **nahi** hain: tab L2, cosine aur dot teeno alag ranking de sakte hain.

### Trap 3: naya model, purana index

Team ne embedding model upgrade kiya, sirf query side pe deploy hua (documents ka re-embed "baad mein"). Kya hoga?

**Answer**: Search chupchaap kachra ho jaayega. Koi exception nahi, dimensions same hon toh database bhi khush, par query naye space mein hai aur documents purane mein; scores noise hain (toy mein 0.046). Fix: model id har vector ke saath store karo aur mismatch pe fail karo; migration = naya index backfill, phir query aur documents ek saath switch.

### Trap 4: Matryoshka ke naam pe kisi bhi model ko kaatna

"Storage bachane ke liye 1536-d vectors ki pehli 256 dimensions rakh lete hain." Chalega?

**Answer**: Sirf agar model MRL-style trained hai (model card mein flexible dimensions / Matryoshka likha ho). Normal model mein information saari dimensions mein bikhri hoti hai; toy mein non-MRL vectors ko 8x kaatne pe topic@10 1.00 se 0.50 gira. Aur kaatne ke baad **dobara normalise** karna padega, warna cosine = dot nahi rahega. Kaatne se pehle aur baad recall@10 apne eval set pe naapo.

### Trap 5: "order ORD-48213 kahan hai?" semantic search se

User ne exact order id se search kiya aur galat order ka document aaya. Embedding model kharab hai?

**Answer**: Ye embeddings ki design limit hai, bug nahi. Ids, codes, numbers, negation: embeddings meaning ka "neighbourhood" pakadte hain, exact characters nahi, aur do ids ka ek-digit farak vector ko mushkil se hilata hai. Fix: ids ko parse karke exact filter/keyword match lagao, aur BM25 + vector hybrid search rakho. Model badalne se ye problem nahi jaayegi.

### Trap 6: poora PDF ek embedding

"Har PDF ka ek embedding bana lete hain, simple rahega." Kya hoga?

**Answer**: Do problems. Pehli, input limit se lamba text error dega ya chupchaap truncate hoga, toh PDF ka baaki hissa searchable hi nahi. Doosri, limit ke andar bhi mean pooling poore document ko average kar deta hai: 10 topics wale PDF ka vector kisi bhi ek sawaal ke paas nahi hoga (toy mein focused chunk 0.994 vs poora page 0.705). Fix: chunking, har chunk ka embedding, chunk ke saath document id aur position.

### Trap 7: kNN classifier hamesha confident

Ticket router kNN pe chalta hai. Ek bilkul naye type ka ticket aaya (product quality). Kya hoga?

**Answer**: Bina threshold ke kNN koi na koi label de dega, kyunki "sabse paas" hamesha koi hota hai, chahe 0.28 similarity pe. Fix: minimum similarity threshold, uske neeche "needs-human"; aise tickets ko log karo, kyunki ye naya category hai. Mixed tickets (do topics) ke liye multi-label socho.

## Quick recap

- Embedding = text → fixed-length float vector, similar meaning = paas. Encoder (bidirectional) → token vectors → pooling (mean/CLS/last token) → L2 normalise. Contrastive training se "similar" seekhta hai.
- Embedding model text generate nahi karta; sasta, tez, output store hota hai. Chat model alag cheez hai.
- Dot, cosine, Euclidean. Unit vectors pe cosine = dot, aur `|a−b|² = 2 − 2cos`, toh teeno ki ranking same. Unnormalised pe dot lambe vectors ko favour karta hai. Model card ka metric use karo; normalisation per model check karo.
- Cosine score probability nahi; thresholds model-specific, labelled pairs se calibrate.
- Hashing embedder (words + char trigrams, signed buckets) spelling/typos pakadta hai, synonyms nahi. Learned embeddings meaning pakadte hain, exact ids nahi. Production = hybrid.
- Model chunne ke liye leaderboard se candidates, phir apne 50–200 query–doc pairs pe recall@10 / MRR, saath mein cost, dims, languages.
- Matryoshka (MRL): prefix bhi kaam ka embedding; kaato toh renormalise; sirf MRL-trained models pe. Asymmetric models: query mode vs document mode.
- Same model + version query aur docs dono pe; model id har vector ke saath; upgrade = parallel backfill + ek saath switch; text hash se re-embed; truncation chupchaap hota hai.
- Storage = N × d × bytes: 10M × 1536 float32 ≈ 61 GB. int8 4x chhota (recall thoda), binary 32x (akele lossy, rescore ke saath achha).
- Uses: semantic search, dedupe (candidates, final check structured fields se), clustering, kNN classification (threshold + needs-human), recommendations (cold start).
- Failure modes: negation, numbers, ids, jargon, lamba text, multilingual, stale vectors. Embeddings bhi sensitive data hain (OWASP LLM09).

::: card
@q Embedding kya hai, aur ise kaise use karte hain?
@a Embedding ek fixed-length float vector hai jo text (ya image) ka meaning represent karta hai, is tarah ki similar meaning wale items ke vectors paas hon. Closeness cosine, dot product ya L2 distance se naapte hain. Use: semantic search aur RAG retrieval, near-duplicate detection, clustering, kNN classification, recommendations. Embedding khud jawab nahi deta, sirf similarity space deta hai.
:::

::: card
@q Embedding model aur chat model mein kya farak hai?
@a Embedding model encoder hai: poora text ek forward pass mein padh ke ek vector deta hai, kuch generate nahi karta. Chat model decoder hai jo token-by-token text likhta hai. Embedding models chhote, saste aur tez hain, output database mein store hota hai aur baar-baar use hota hai. Ek ka galti mode "galat cheez paas aa gayi", doosre ka "galat jawab likh diya".
:::

::: card
@q Ek text ka embedding andar se kaise banta hai?
@a Text tokenize hota hai, transformer encoder har token ka contextual vector banata hai (bidirectional attention, toh "bank" ka vector context pe depend karta hai), phir pooling se ek vector: saare token vectors ka mean, ya CLS token, ya last token. Aakhir mein aksar L2-normalise karte hain. Model contrastive training se seekhta hai: sahi pairs paas, in-batch negatives door.
:::

::: card
@q Cosine similarity aur dot product kab same hote hain?
@a Jab dono vectors unit length (L2-normalised) hon: cosine = a·b / (|a||b|), aur denominator 1 hai. Tab L2 distance bhi same ranking deta hai kyunki |a−b|² = 2 − 2cos. Normalised embeddings pe sabse sasta dot product use karo. Unnormalised vectors pe dot product lambe vectors ko favour karta hai aur teeno metrics alag ranking de sakte hain.
:::

::: card
@q Kya cosine 0.85 ka matlab hai ki do texts 85% similar hain?
@a Nahi. Cosine probability nahi hai, aur har model ki scale alag hoti hai: kisi model mein unrelated texts bhi kaafi positive cosine dete hain. Threshold ("0.8 se upar relevant") model-specific hai aur labelled pairs pe calibrate karna padta hai; model badla toh dobara. Ranking ke liye relative order zyada bharosemand hai.
:::

::: card
@q Feature hashing embedder kaise kaam karta hai aur uski limit kya hai?
@a Text se words aur character n-grams nikaalo, har feature ko hash karke d buckets mein se ek mein +1/−1 (sign bhi hash se, taaki collisions cancel hon) jodo, phir L2-normalise. Training nahi, vocabulary nahi, deterministic. Typos aur plural pakad leta hai kyunki trigrams common rehte hain. Limit: sirf spelling match karta hai, meaning nahi: "reimbursement" aur "refund" mein koi overlap nahi, toh synonyms aur paraphrase fail.
:::

::: card
@q Sparse (BM25) aur dense embeddings mein kya farak hai, aur dono kyun chahiye?
@a Sparse/lexical (BM25, TF-IDF) exact words match karte hain: ids, codes, rare names mein achhe, synonyms mein fail, aur explain karna aasaan. Dense embeddings meaning match karte hain: paraphrase, synonyms, multilingual mein achhe, exact ids aur numbers mein kamzor. Production search hybrid hota hai: dono se candidates, phir fusion aur reranking.
:::

::: card
@q Embedding model kaise chunoge?
@a Leaderboard (jaise MTEB) se 2-3 candidates, phir apne corpus se 50–200 asli (query, sahi doc) pairs bana ke har model pe recall@10 aur MRR naapunga. Saath mein dekhunga: languages (Hinglish/Hindi), max input tokens, dimensions (storage), cost, latency, API vs self-host (data residency). Leaderboard sirf shortlist ke liye, decision apne data pe.
:::

::: card
@q Matryoshka (MRL) embeddings kya hain?
@a MRL-trained model ka vector aisa hota hai ki uska prefix (pehli 64, 256, 512 dimensions) khud ek kaam ka chhota embedding ho: moti meaning shuru mein, baarik detail baad mein. Fayda: storage/latency ke hisaab se size chuno, ya chhote prefix se candidates aur full vector se rescore. Kaatne ke baad dobara L2-normalise karna zaroori. Normal (non-MRL) model ko kaatoge toh quality bahut girti hai.
:::

::: card
@q Asymmetric embeddings kya hain, aur galti kahan hoti hai?
@a Search mein query chhoti aur document lamba hota hai, isliye kai models query aur document ke liye alag mode, prefix ya input type maangte hain. Ingestion pe document mode, search pe query mode. Galti: dono taraf same mode, ya galat prefix; koi error nahi aata, bas recall chupchaap girta hai. Dedupe/clustering jaise symmetric kaam mein dono taraf same mode.
:::

::: card
@q Query ek model se aur documents doosre model se embed hue. Kya hoga?
@a Results noise ho jaayenge, aur koi error nahi aayega (dimensions same hon toh database bhi accept kar lega). Har model, aur ek hi model ka har version, apna alag space hai. Isliye har vector ke saath model id store karo, search pe mismatch ho toh fail karo, aur upgrade pe query aur documents dono ek saath switch karo.
:::

::: card
@q Embedding model upgrade ka migration plan kya hoga?
@a Pehle eval set pe naya vs purana (recall@10, MRR, cost). Phir naye vectors alag column/index mein, `(chunk_id, model)` key, idempotent checkpointed backfill (batch APIs, rate limits ke andar). Backfill ke dauran reads purane se. Poora hone pe shadow/A-B test, phir config flag se ek saath switch. Purana index rollback ke liye kuch din. Thresholds naye model pe recalibrate.
:::

::: card
@q 10 million chunks, 1536 dims: memory kitni, aur kam kaise karoge?
@a float32 mein 10M × 1536 × 4 bytes ≈ 61 GB, sirf vectors; index aur metadata upar se. float16 ≈ 31 GB, int8 ≈ 15 GB (recall thoda girta hai), binary ≈ 2 GB (akele lossy, isliye binary se shortlist aur full vectors se rescore). MRL model ho toh dimensions kaat ke renormalise. Jo bhi chuno, eval set pe recall naap ke.
:::

::: card
@q Binary quantisation ke saath rescoring kyun karte hain?
@a Binary sirf har number ka sign rakhta hai: 32x chhota aur Hamming distance (XOR + popcount) bahut tez, par baarik ranking kho jaati hai. Sahi neighbours aksar binary top-50/100 mein hote hain, bas order galat hota hai. Toh binary se shortlist, phir un candidates ko full-precision vectors se dobara score: index chhota aur tez, final ranking almost exact.
:::

::: card
@q Lamba document ek hi embedding mein kyun nahi rakhte?
@a Do wajah. Model ki input limit: lamba text error deta hai ya chupchaap truncate hota hai, toh baaki hissa kabhi search mein nahi aayega. Aur pooling average karta hai: kai topics wale text ka vector kisi ek topic ke query ke paas nahi hota ("mush"). Isliye chunking: har chunk ek topic, uska alag embedding, saath mein document id aur position.
:::

::: card
@q Embeddings se near-duplicates kaise dhoondhoge, aur trap kya hai?
@a Pairs ka cosine ek threshold se upar = candidate duplicate; bade scale pe har pair compare karne ki jagah nearest-neighbour search ya MinHash/LSH se candidate pairs. Trap: similarity "X2 vs X3" ya "128GB vs 256GB" jaisa business-critical farak nahi samajhti, toh koi ek threshold saaf nahi baantta. Embedding se candidates, final decision structured fields ke exact match, classifier ya human review se.
:::

::: card
@q Embeddings se classification kaise karte hain?
@a kNN: har class ke kuch labelled examples embed karo; naye item ke k nearest examples ka similarity-weighted vote. Training nahi, label jodna = examples jodna, aur explanation = "ye examples sabse paas the". Do zaroori cheezein: minimum similarity threshold (neeche "needs-human", warna har cheez ko koi label mil jaata hai) aur mixed items ke liye multi-label soch.
:::

::: card
@q Semantic search exact order id ya negation pe kyun fail hota hai?
@a Embeddings meaning ka neighbourhood pakadte hain, logic aur exact characters nahi. "approved" vs "not approved" ya do order ids ka ek-digit farak vector ko thoda hi hilata hai, aur numbers/ids tokenizer mein ajeeb tukdon mein tootte hain. Fix: ids/numbers parse karke exact filter ya keyword match, aur BM25 + vector hybrid search.
:::

::: card
@q Embeddings ko security ki nazar se kaise treat karoge?
@a Sensitive data ki tarah. Embedding inversion attacks se vector se original text ka kuch hissa reconstruct ho sakta hai, toh vectors pe bhi wahi access control jo source text pe. Multi-tenant search mein permission/tenant filter retrieval pe hi lagao, taaki ek tenant ka chunk doosre ko na dikhe. OWASP LLM Top 10 (2026) mein iske liye LLM09 Vector and Embedding Weaknesses hai.
:::

::: quiz
@q Saare embeddings L2-normalised hain. Top-10 search ke liye cosine similarity, dot product aur Euclidean distance ki ranking ke baare mein kya sahi hai?
@options
- Teeno alag ranking denge
- Cosine aur dot same, Euclidean alag
- Teeno same ranking denge
- Sirf Euclidean sahi ranking deta hai
@answer 3
@explain Unit vectors pe cosine = dot (denominator 1), aur |a−b|² = 2 − 2cos, toh Euclidean distance cosine ka decreasing function hai: ranking same. Alag ranking sirf unnormalised vectors pe aati hai.
:::

::: quiz
@q Vectors normalised NAHI hain. Ek document ka vector bahut lamba (badi magnitude) hai par direction query se thoda hi milta hai. Dot product ranking mein kya hoga?
@options
- Woh document neeche aayega kyunki direction match nahi karta
- Woh document upar aa sakta hai, kyunki dot product length se bhi badhta hai
- Dot product length ignore karta hai, toh koi asar nahi
- Dot product negative ho jaayega
@answer 2
@explain Dot product = |a||b|cosθ, toh lamba vector kam angle-match ke saath bhi bada score le sakta hai. Cosine length ignore karta hai. Isliye "length mein meaning nahi" wale vectors ko pehle normalise karte hain.
:::

::: quiz
@q Ek hashing embedder (words + character trigrams) "reimbursement for a purchase" query pe refund documents kyun nahi dhoondh paata?
@options
- Kyunki dimensions kam hain, 512 se badha do toh chalega
- Kyunki query aur documents mein koi common word ya trigram nahi, aur hashing embedder sirf spelling match karta hai, meaning nahi
- Kyunki trigrams ki jagah 4-grams lene chahiye the
- Kyunki vectors normalise nahi kiye
@answer 2
@explain Feature hashing lexical hai: common features na hon toh score lagbhag 0 aur ranking noise. Dimensions ya n-gram size badalne se synonyms match nahi honge. Synonyms ke liye learned embeddings chahiye, jo training se "reimbursement" ko "refund" ke paas rakhte hain.
:::

::: quiz
@q Team ne naya embedding model sirf query side pe deploy kiya, documents abhi purane model ke vectors hain (dimensions same). Kya hoga?
@options
- Database dimension mismatch ka error dega
- Results thode kam achhe honge, par mostly theek
- Search results chupchaap noise ban jaayenge, bina kisi error ke
- Naya model purane vectors ko automatically convert kar lega
@answer 3
@explain Har model ka apna space hai; same dimensions hone se vectors comparable nahi ho jaate. Koi error nahi aata, isliye ye bug khatarnaak hai. Fix: model id har vector ke saath, mismatch pe fail, aur upgrade pe backfill ke baad dono side ek saath switch.
:::

::: quiz
@q Ek Matryoshka-trained model ke 1536-d vectors ko 256 dims pe kaat ke store karna hai. Sahi tareeka kya hai?
@options
- Pehli 256 dimensions rakho, phir dobara L2-normalise karo
- Koi bhi 256 random dimensions rakho
- Aakhri 256 dimensions rakho, unmein sabse baarik detail hai
- Pehli 256 rakho, normalise ki zaroorat nahi kyunki original normalised tha
@answer 1
@explain MRL mein prefix hi kaam ka chhota embedding hai, toh pehli dimensions. Kaatne ke baad length 1 nahi rehti (prefix ka norm 1 se kam), toh renormalise karna padta hai, warna cosine = dot wali shortcut toot jaati hai. Random ya aakhri dimensions mein moti meaning nahi hoti.
:::

::: quiz
@q 10 million vectors, 768 dimensions, float32. Sirf vectors ki raw memory lagbhag kitni hai?
@options
- 3 GB
- 7.7 GB
- 30.7 GB
- 307 GB
@answer 3
@explain 10,000,000 × 768 × 4 bytes = 30.72 × 10⁹ bytes ≈ 30.7 GB. int8 mein 7.7 GB aur binary mein ~1 GB hota. ANN index ka graph aur metadata iske upar alag.
:::

::: quiz
@q Binary quantisation (sirf sign bits, Hamming distance) ke saath production mein aksar kya karte hain?
@options
- Kuch nahi, binary ranking float jitni hi achhi hai
- Binary se top-50/100 shortlist, phir full-precision vectors se rescore
- Binary vectors ko dobara float mein convert karke store karte hain
- Hamming distance ki jagah cosine lagate hain binary vectors pe
@answer 2
@explain Binary akela kaafi lossy hai (sahi neighbours aate hain par order bigadta hai). Shortlist + exact rescore se index chhota aur tez rehta hai aur final ranking almost exact. Sirf sign bits se float wapas nahi banta.
:::

::: quiz
@q Ek kNN ticket classifier ko bilkul naye type ka ticket mila jo kisi labelled class jaisa nahi hai. Bina kisi extra logic ke kya hoga?
@options
- Classifier error throw karega
- Classifier "unknown" label dega
- Classifier phir bhi koi na koi existing label de dega, chahe similarity bahut kam ho
- Classifier ticket ko sab classes mein daal dega
@answer 3
@explain kNN hamesha "sabse paas wale" examples ka vote leta hai, aur sabse paas hamesha koi hota hai. Isliye minimum similarity threshold lagate hain: uske neeche "needs-human", aur aise tickets naye category ka signal hain.
:::

::: quiz
@q User ne "ORD-48213 ka status" search kiya aur vector search ne ORD-48231 ka document top pe diya. Sabse achha fix kya hai?
@options
- Bade dimensions wala embedding model le lo
- Temperature 0 kar do
- Query se order id parse karke exact filter/keyword match lagao, vector search ke saath (hybrid)
- Cosine ki jagah Euclidean distance use karo
@answer 3
@explain Exact identifiers embeddings ki design limit hain: ek digit ka farak vector ko mushkil se hilata hai. Model ya metric badalne se ye nahi jaata; exact cheezon ke liye exact matching (filter, BM25) chahiye. Temperature embeddings pe lagta hi nahi.
:::

::: quiz
@q 40 pages ka ek PDF, jismein 12 alag topics hain, uska ek hi embedding bana ke search mein daala. Kya problem hogi?
@options
- Koi problem nahi, lamba text zyada information deta hai
- Vector saare topics ka average ban jaayega (ya input limit pe truncate hoga), toh kisi ek topic ki query ke liye woh top pe nahi aayega
- Embedding ke dimensions PDF ki length ke hisaab se badh jaayenge
- Cosine similarity lambe documents pe 1 se zyada ho jaati hai
@answer 2
@explain Pooling average karta hai, toh multi-topic text ka vector beech mein "mush" ho jaata hai, aur limit cross ho toh baaki text chupchaap kat jaata hai. Dimensions fixed hote hain aur cosine hamesha [-1, 1] mein. Fix: chunking.
:::
