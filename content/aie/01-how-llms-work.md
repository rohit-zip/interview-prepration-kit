# How LLMs work, for engineers

Aaj kal almost har SDE-2 loop mein koi na koi AI sawaal aa jaata hai: "tumhare product mein LLM feature hai, uski cost kaise estimate karoge?", "pehla token aane mein 3 second kyun lag rahe hain?", "model ne galat fact confidently bol diya, kyun?". In sawaalon ka jawab dene ke liye tumhe neural network ki maths nahi chahiye. Chahiye ek **engineer ka mental model**: model ke andar text kaise tokens banta hai, ek-ek token kaise generate hota hai, attention roughly kya karta hai, context window aur KV cache memory aur latency ko kaise decide karte hain, aur model "jhooth" kyun bolta hai. Ye chapter wahi mental model banata hai, softmax aur dot product se aage koi maths nahi.

Is chapter mein: API ki nazar se LLM, tokens aur BPE (ek toy tokenizer khud chalayenge), next-token prediction (ek chhota bigram "model"), attention ka intuition (haath se banaye vectors ke saath), decoder-only transformer ka shape, training ke stages, context window aur stateless API, prefill vs decode aur KV cache (memory ka hisaab), hallucination kyun hota hai, aur in sab ka engineering matlab. Sampling, temperature aur reasoning models agle chapter [aie-02](#/topic/aie-02) mein hain; model chunna aur cost maths [aie-03](#/topic/aie-03) mein; API ke details [aie-05](#/topic/aie-05) mein. Saare `java run` programs plain JDK 25 pe chalte hain, koi network ya API key nahi.

## API ki nazar se LLM: text in, text out, tokens mein hisaab

Ek backend engineer ke liye LLM pehle ek **remote function** hai:

```text
POST /v1/messages
  input : instructions + conversation + documents      (text, images)
  output: generated text                               (plus a stop reason and token usage)
```

Teen baatein shuru mein hi pakad lo, kyunki baaki chapter inhi ko explain karta hai:

1. **Sab kuch tokens mein napa jaata hai.** Price "per million input tokens" aur "per million output tokens" hota hai, limits (context window, max output, rate limits) tokens mein hoti hain, aur speed "tokens per second" mein. Characters ya words nahi.
2. **Output ek-ek token karke banta hai.** Model poora jawab ek saath nahi "sochta"; har step pe agla token chunta hai, use input mein jodta hai, phir agla. Isi se streaming possible hai, aur isi se latency output length ke saath badhti hai.
3. **API stateless hai.** Model ko pichhli request yaad nahi. Jo kuch woh "jaanta" hai tumhari request ke baare mein, woh ya toh training mein seekha tha, ya **isi request ke context** mein hai.

| Engineer ki fikr | LLM mein kis cheez se tay hoti hai |
|---|---|
| Cost | Input tokens × input price + output tokens × output price |
| Latency | Queue + prefill (input padhna) + decode (har output token ka ek step) |
| Limits | Context window (input + output), max output tokens, tokens per minute |
| Correctness | Training data + context mein diya gaya data + sampling; koi guarantee nahi |
| Reproducibility | Sampling aur serving ki non-determinism ([aie-02](#/topic/aie-02)) |

## Tokens: model text ko kaise dekhta hai

### Characters ya words kyun nahi

Model ko text numbers ki list ke roop mein chahiye. Teen options hain:

- **Characters**: vocabulary chhoti (kuch sau), par har sentence bahut lamba ho jaata hai. Lambi sequence = zyada compute aur zyada memory, aur model ko "t-h-e" jaise pattern baar-baar seekhne padte hain.
- **Words**: sequence chhoti, par vocabulary infinite. "tokenizer", "tokenizers", "detokenize", typos, naye naam, code identifiers: har ek naya word, aur jo training mein nahi dikha woh "unknown".
- **Subwords (tokens)**: beech ka raasta. Frequent words ek token ("the", "token"), rare words chhote pieces mein ("detoken" + "ize"), aur kuch bhi unknown nahi rehta kyunki worst case mein single characters ya bytes tak toot jaata hai.

Aaj ke saare LLM subword tokens use karte hain. Sabse common algorithm hai **BPE (Byte Pair Encoding)**.

### BPE ka funda

BPE training ka simple idea: shuruaat single symbols (characters ya bytes) se karo. Corpus mein jo **adjacent pair sabse zyada baar** aata hai, use ek naye symbol mein merge kar do. Phir dobara gino, phir merge. Itni baar karo jitna bada vocabulary chahiye (real tokenizers mein ~1 lakh se ~2.6 lakh tokens, note box dekho). Learned **merges ki ordered list** hi tokenizer hai.

Encoding (naya text tokens mein todna) = text ko symbols mein todo aur merges ko **usi order mein** apply karo jismein seekhe the.

Neeche ek toy BPE hai: chhota corpus, har word ke end pe `_` marker (taaki "low" akela word aur "lower" ke andar ka "low" alag tokens ban sakein; real tokenizers yahi kaam word se pehle ke space ko token mein jod ke karte hain). 16 merges seekhte hain, har merge print karte hain, phir kuch words encode karte hain.

```java run
import java.util.*;

public class Main {
    // A word is a list of symbols; the corpus maps each word (as symbols) to how often it occurs.
    static Map<List<String>, Integer> corpus = new LinkedHashMap<>();
    static List<String[]> merges = new ArrayList<>();   // learned merges, in order (rank = index)

    static void addWords(String text) {
        for (String w : text.split(" ")) {
            List<String> symbols = new ArrayList<>();
            for (char c : w.toCharArray()) symbols.add(String.valueOf(c));
            symbols.add("_");                           // end-of-word marker, so "low_" differs from "low" inside "lower"
            corpus.merge(symbols, 1, Integer::sum);
        }
    }

    // Count every adjacent pair, weighted by word frequency. TreeMap keeps ties deterministic.
    static TreeMap<String, Integer> pairCounts() {
        TreeMap<String, Integer> counts = new TreeMap<>();
        corpus.forEach((symbols, freq) -> {
            for (int i = 0; i + 1 < symbols.size(); i++) counts.merge(symbols.get(i) + " " + symbols.get(i + 1), freq, Integer::sum);
        });
        return counts;
    }

    static List<String> applyMerge(List<String> symbols, String a, String b) {
        List<String> out = new ArrayList<>();
        for (int i = 0; i < symbols.size(); i++) {
            if (i + 1 < symbols.size() && symbols.get(i).equals(a) && symbols.get(i + 1).equals(b)) { out.add(a + b); i++; }
            else out.add(symbols.get(i));
        }
        return out;
    }

    static void learn(int numMerges) {
        for (int m = 1; m <= numMerges; m++) {
            TreeMap<String, Integer> counts = pairCounts();
            String best = null;
            for (var e : counts.entrySet()) if (best == null || e.getValue() > counts.get(best)) best = e.getKey();
            String[] pair = best.split(" ");
            merges.add(pair);
            Map<List<String>, Integer> next = new LinkedHashMap<>();
            corpus.forEach((symbols, freq) -> next.merge(applyMerge(symbols, pair[0], pair[1]), freq, Integer::sum));
            corpus = next;
            System.out.printf("merge %2d: %-5s + %-6s -> %-8s (seen %d times)%n", m, pair[0], pair[1], pair[0] + pair[1], counts.get(best));
        }
    }

    // Encoding = replay the merges in the order they were learned.
    static List<String> encode(String word) {
        List<String> symbols = new ArrayList<>();
        for (char c : word.toCharArray()) symbols.add(String.valueOf(c));
        symbols.add("_");
        for (String[] m : merges) symbols = applyMerge(symbols, m[0], m[1]);
        return symbols;
    }

    public static void main(String[] args) {
        addWords("low low low low low lower lower newest newest newest newest newest newest widest widest widest");
        addWords("token token token tokens tokens spoken spoken lowest");
        int base = 26 + 1;   // every letter a-z plus "_", so no word is ever "unknown" (byte-level BPE uses all 256 bytes)
        learn(16);
        System.out.println("vocabulary = " + base + " base symbols + " + merges.size() + " merges = " + (base + merges.size()) + " tokens");
        System.out.println();
        for (String w : new String[] {"low", "token", "lowest", "tokens", "broken", "newer", "strawberry"}) {
            List<String> t = encode(w);
            System.out.printf("%-10s -> %-32s %2d %s (%d chars)%n", w, t, t.size(), t.size() == 1 ? "token " : "tokens", w.length());
        }
    }
}
```

```output
merge  1: e     + s      -> es       (seen 10 times)
merge  2: es    + t      -> est      (seen 10 times)
merge  3: est   + _      -> est_     (seen 10 times)
merge  4: l     + o      -> lo       (seen 8 times)
merge  5: lo    + w      -> low      (seen 8 times)
merge  6: e     + n      -> en       (seen 7 times)
merge  7: k     + en     -> ken      (seen 7 times)
merge  8: o     + ken    -> oken     (seen 7 times)
merge  9: e     + w      -> ew       (seen 6 times)
merge 10: ew    + est_   -> ewest_   (seen 6 times)
merge 11: n     + ewest_ -> newest_  (seen 6 times)
merge 12: low   + _      -> low_     (seen 5 times)
merge 13: oken  + _      -> oken_    (seen 5 times)
merge 14: d     + est_   -> dest_    (seen 3 times)
merge 15: i     + dest_  -> idest_   (seen 3 times)
merge 16: t     + oken_  -> token_   (seen 3 times)
vocabulary = 27 base symbols + 16 merges = 43 tokens

low        -> [low_]                            1 token  (3 chars)
token      -> [token_]                          1 token  (5 chars)
lowest     -> [low, est_]                       2 tokens (6 chars)
tokens     -> [t, oken, s, _]                   4 tokens (6 chars)
broken     -> [b, r, oken_]                     3 tokens (6 chars)
newer      -> [n, ew, e, r, _]                  5 tokens (5 chars)
strawberry -> [s, t, r, a, w, b, e, r, r, y, _] 11 tokens (10 chars)
```

Output padho:

- Pehle merges sabse frequent pairs ke hain: `e + s`, phir `es + t`, phir `est + _` (newest, widest, lowest teeno mein `est` aata hai: 6 + 3 + 1 = 10 baar). Har merge ek naya vocabulary entry hai: 27 base symbols + 16 merges = 43 tokens.
- `low` aur `token` corpus mein frequent the, toh **ek-ek token** ban gaye. `lowest` = `low` + `est_`: do known pieces jud gaye.
- `broken` corpus mein kabhi nahi tha, phir bhi encode hua: `b`, `r`, `oken_`. Unseen word kabhi "unknown" nahi hota, bas zyada pieces mein toot-ta hai. Yahi subword ka asli fayda hai.
- `strawberry` ka koi merge kaam nahi aaya, toh 11 tokens (10 letters + marker). Real tokenizer ki vocabulary mein ye word ya iske bade pieces hote hain, toh woh kuch hi tokens ban jaata hai.
- `tokens` (4 tokens) aur `token` (1 token) mein dekho: ek letter ka farak, token count 4 guna. Token count text ki length se seedha proportional nahi hai.

Real tokenizers do cheezein aur karte hain: (1) **byte-level** BPE: base vocabulary 256 bytes hai, characters nahi, isliye koi bhi Unicode text, emoji ya binary-jaisa string encode ho jaata hai; (2) pehle text ko regex se pre-split karte hain (words, numbers, punctuation, whitespace alag), phir har piece pe BPE. Kuch model families **SentencePiece** jaise tokenizers use karti hain; idea same hai: data se seekha hua subword vocabulary.

::: note
**Current as of Dec 2026** (docs/ai-facts.md B1, B2, B3, B4): OpenAI ki `tiktoken` library BPE tokenizer hai; naye GPT models `o200k_base` encoding use karte hain, purane GPT-4/3.5 `cl100k_base`. Published configs mein vocabulary sizes: gpt-oss-120b 201,088; Gemma 4 31B 262,144; Qwen4-35B-A3B 248,320. Llama 3 ka tokenizer 128K vocabulary ka hai aur Llama 2 se "up to 15% fewer tokens" deta hai. Gemma tokenizers SentencePiece-based bataye jaate hain (Gemma 3 ke liye stated). Anthropic koi tokenizer library publish nahi karta: count karne ke liye `POST /v1/messages/count_tokens` endpoint hai (B5).
:::

### Tokens ke engineering consequences

**1. Cost aur limits tokens mein hain, aur token count language pe depend karta hai.** English ke liye common rule of thumb: 1 token ≈ 4 characters ≈ 3/4 word. Par ye sirf English ke liye hai. Neeche wahi sentence teen tarah se, aur unke UTF-8 bytes (byte-level BPE bytes se shuru karta hai, toh bytes ek achha hint hain ki raw material kitna hai). Hindi string Java `\u` escapes se bani hai aur sirf counts print hote hain.

```java run
import java.nio.charset.StandardCharsets;
import java.util.*;

public class Main {
    // A toy vocabulary with a few digit chunks, the way real vocabularies contain some frequent numbers.
    static final Set<String> DIGIT_VOCAB = Set.of("0", "1", "2", "3", "4", "5", "6", "7", "8", "9",
            "12", "123", "34", "45", "20", "26", "2026", "99", "999");

    // Greedy longest-match: at each position take the longest vocabulary entry that fits.
    static List<String> splitNumber(String s) {
        List<String> out = new ArrayList<>();
        int i = 0;
        while (i < s.length()) {
            int end = s.length();
            while (!DIGIT_VOCAB.contains(s.substring(i, end))) end--;
            out.add(s.substring(i, end));
            i = end;
        }
        return out;
    }

    public static void main(String[] args) {
        String[][] samples = {
            {"English", "How are you today?"},
            {"Hinglish (roman)", "Aap aaj kaise hain?"},
            {"Hindi (Devanagari)", "\u0906\u092a \u0906\u091c \u0915\u0948\u0938\u0947 \u0939\u0948\u0902?"},
            {"Java code", "for (int i = 0; i < n; i++) {"},
            {"JSON", "{\"id\":42,\"ok\":true}"},
        };
        System.out.println("text                chars  code points  UTF-8 bytes  bytes/char");
        for (String[] s : samples) {
            String text = s[1];
            int chars = text.length();
            long codePoints = text.codePoints().count();
            int bytes = text.getBytes(StandardCharsets.UTF_8).length;
            System.out.printf(Locale.ROOT, "%-18s  %5d  %11d  %11d  %10.2f%n", s[0], chars, codePoints, bytes, (double) bytes / codePoints);
        }
        System.out.println();
        for (String n : new String[] {"2026", "2027", "12345", "2345", "9999", "99999"}) {
            System.out.printf("%-6s -> %s%n", n, splitNumber(n));
        }
    }
}
```

```output
text                chars  code points  UTF-8 bytes  bytes/char
English                18           18           18        1.00
Hinglish (roman)       19           19           19        1.00
Hindi (Devanagari)     15           15           37        2.47
Java code              29           29           29        1.00
JSON                   19           19           19        1.00

2026   -> [2026]
2027   -> [20, 2, 7]
12345  -> [123, 45]
2345   -> [2, 34, 5]
9999   -> [999, 9]
99999  -> [999, 99]
```

- Devanagari Hindi mein 15 code points ke **37 bytes** hain: har Devanagari character UTF-8 mein 3 bytes ka hai. Agar tokenizer ki vocabulary ne us script ke bade chunks kam dekhe hain, toh woh in bytes ko chhote pieces mein todta hai, aur same meaning ke liye kai guna tokens lagte hain.
- Roman Hinglish bytes mein English jaisa hai, par "aaj", "kaise" jaise words English vocabulary mein frequent nahi hain, toh woh bhi pieces mein toot-te hain. Matlab Hinglish bhi free nahi.
- Code bytes mein normal dikhta hai, par symbols, brackets aur indentation alag-alag tokens bante hain, toh code ka "tokens per character" English prose se zyada hota hai. JSON mein quotes aur keys repeat hote hain: structured output bhi token khata hai.

::: note
**Current as of Dec 2026** (docs/ai-facts.md B5, B6, B7, B8): OpenAI ka rule of thumb: English mein 1 token ≈ 4 characters ≈ 3/4 word, 100 tokens ≈ 75 words. Anthropic docs: naye Claude tokenizer (Claude Opus 4.7 ke saath aaya) pe 1M tokens ≈ 555k English words ya 2.5M Unicode characters; purane models pe 1M tokens mein ≈ 750k words aate the. Matlab same English text naye tokenizer pe zyada tokens leta hai (≈ 1.8 tokens per word vs ≈ 1.33), toh model badalne pe cost estimate bhi badalta hai. Research (Petrov et al., NeurIPS 2023): ek hi translated text ki token length languages ke beech "up to 15 times" alag ho sakti hai. Hamara apna ek-sentence measurement (tiktoken, illustrative): English 17 words = 19 tokens (`o200k_base`) / 19 (`cl100k_base`); wahi sentence Devanagari Hindi mein 24 / 82; roman Hinglish mein 29 / 34. Naye vocabularies ne Devanagari ka penalty kaafi kam kiya hai, par khatam nahi.
:::

**2. Numbers ajeeb tarah se toot-te hain.** Model digits ko akele-akele nahi dekhta; vocabulary mein jo digit chunks hain unke hisaab se tukde bante hain. Upar ke output ka doosra hissa ek toy greedy tokenizer hai jiski vocabulary mein kuch digit chunks hain: `2026` ek token hai par `2027` teen (`20`, `2`, `7`); `12345` = `123` + `45` par `2345` = `2`, `34`, `5`. Place value (units, tens) tokens ke boundaries se match nahi karta. Isliye LLM lambi arithmetic, digit counting aur "ye do bade numbers mein kaunsa bada" mein phisalta hai. Engineering rule: **maths code se karao** (tool call, [aie-11](#/topic/aie-11)), model se nahi.

**3. "strawberry mein kitne r hain?" type failures.** Model ko `s-t-r-a-w-b-e-r-r-y` nahi dikhta, use kuch token ids dikhte hain. Letters ginna, string reverse karna, ya "is word ka teesra letter" model ke liye mushkil hai kyunki letters token ke andar chhupe hain. Ye "model bewakoof hai" nahi, ye **representation ki limit** hai. Isi wajah se spelling-level kaam (exact string matching, regex, char counting) normal code se karo.

**4. Token boundaries prompt ko bhi affect karti hain.** "JSON" aur " JSON" (space ke saath) alag tokens ho sakte hain; trailing whitespace, unusual casing ya typos prompt ko zyada tokens mein todte hain. Cost ke liye ye chhoti baat hai; structured output aur stop sequences ke liye kabhi-kabhi badi.

::: interview
"Token kya hota hai, aur LLM ki pricing words ki jagah tokens mein kyun hai?" Strong jawab: "Token model ke vocabulary ka ek unit hai, aksar ek subword: frequent words ek token, rare words kai pieces. Tokenizer BPE jaisa algorithm hai jo data se merges seekhta hai, byte-level hone se koi text unknown nahi hota. Model ka compute aur memory sequence length (tokens) ke saath scale karte hain, isliye price, context window aur rate limits sab tokens mein hain. Practical asar: English mein roughly 4 chars per token, par non-English, code aur JSON zyada tokens lete hain, aur alag model families ke tokenizers alag counts dete hain. Isliye main estimate rule of thumb se karta hoon par budget aur limits vendor ke token counter se verify karta hoon."
:::

## Next-token prediction: ek-ek token karke

### Logits, softmax, pick, append, repeat

Model ka core kaam ek hi hai: **ab tak ke tokens diye hain, agla token kya hoga, uska probability distribution do.** Steps:

1. Input tokens model mein jaate hain. Model har vocabulary token ke liye ek score deta hai: **logits** (vocabulary 2 lakh ki hai toh 2 lakh numbers).
2. **Softmax** logits ko probabilities mein badalta hai: `p_i = exp(z_i) / sum_j exp(z_j)`. Sab positive, sum = 1, bada logit = badi probability.
3. Ek token **chuno**: sabse likely (greedy) ya distribution se sample karke (temperature, top-p: [aie-02](#/topic/aie-02)).
4. Chuna hua token input ke end mein **jodo** aur step 1 dobara. Jab tak stop token, stop sequence ya `max_tokens` na aa jaaye.

Ise **autoregressive** generation kehte hain: har output token pichhle saare tokens pe depend karta hai, jismein model ke apne pichhle output tokens bhi shaamil hain.

```mermaid
flowchart LR
    A["tokens so far"] --> B["model forward pass"]
    B --> C["logits, one per vocabulary token"]
    C --> D["softmax to probabilities"]
    D --> E["pick next token"]
    E -->|append| A
    E --> F{"stop token or max_tokens?"}
    F -->|yes| G["return text"]
```

### Ek toy "model": bigram counts

Asli LLM logits ek bade neural network se nikalta hai jo poora context dekhta hai. Mechanism samajhne ke liye ek bahut chhota "model" kaafi hai: **bigram** model, jo agla token sirf pichhle ek token ke basis pe chunta hai, aur logits training text ki counts se aate hain (`logit = ln(count)`, toh softmax seedha `count / total` deta hai). Chaar sach sentences pe train karte hain, phir greedy generate.

```java run
import java.util.*;

public class Main {
    // Bigram "language model": the next token depends only on the previous token.
    // counts.get("the").get("keys") = how often "keys" followed "the" in the training text.
    static final Map<String, TreeMap<String, Integer>> counts = new TreeMap<>();

    static void train(String text) {
        String[] t = text.split(" ");
        for (int i = 0; i + 1 < t.length; i++) {
            counts.computeIfAbsent(t[i], k -> new TreeMap<>()).merge(t[i + 1], 1, Integer::sum);
        }
    }

    // logit = ln(count); softmax(logits) then gives count / total. A real model computes logits with a network.
    static Map<String, Double> nextTokenProbs(String prev) {
        Map<String, Integer> c = counts.getOrDefault(prev, new TreeMap<>());
        Map<String, Double> logits = new LinkedHashMap<>();
        c.forEach((tok, n) -> logits.put(tok, Math.log(n)));
        double max = Collections.max(logits.values());              // subtract the max for numerical safety
        double sum = 0;
        for (double l : logits.values()) sum += Math.exp(l - max);
        Map<String, Double> probs = new LinkedHashMap<>();
        for (var e : logits.entrySet()) probs.put(e.getKey(), Math.exp(e.getValue() - max) / sum);
        return probs;
    }

    static Map.Entry<String, Double> greedy(String prev) {          // the most likely token (ties: first in order)
        Map.Entry<String, Double> best = null;
        for (var e : nextTokenProbs(prev).entrySet()) if (best == null || e.getValue() > best.getValue()) best = e;
        return best;
    }

    public static void main(String[] args) {
        train("redis stores the keys in memory .");
        train("memcached stores the keys in memory .");
        train("kafka stores the events on disk .");
        train("postgres stores the rows on disk .");

        System.out.println("P(next | \"the\"):");
        nextTokenProbs("the").forEach((tok, p) -> System.out.printf(Locale.ROOT, "  %-7s logit %.4f  prob %.4f%n",
                tok, Math.log(counts.get("the").get(tok)), p));

        for (String start : new String[] {"redis", "kafka"}) {
            List<String> out = new ArrayList<>(List.of(start));
            StringBuilder trace = new StringBuilder();
            double sequenceProb = 1.0;
            while (!out.get(out.size() - 1).equals(".") && out.size() < 10) {   // autoregressive loop: pick, append, repeat
                var next = greedy(out.get(out.size() - 1));
                out.add(next.getKey());
                sequenceProb *= next.getValue();
                trace.append(String.format(Locale.ROOT, " %s(%.2f)", next.getKey(), next.getValue()));
            }
            System.out.println();
            System.out.println("generate from \"" + start + "\": " + String.join(" ", out));
            System.out.printf(Locale.ROOT, "  steps:%s%n  P(whole sentence) = %.2f%n", trace, sequenceProb);
        }
    }
}
```

```output
P(next | "the"):
  events  logit 0.0000  prob 0.2500
  keys    logit 0.6931  prob 0.5000
  rows    logit 0.0000  prob 0.2500

generate from "redis": redis stores the keys in memory .
  steps: stores(1.00) the(1.00) keys(0.50) in(1.00) memory(1.00) .(1.00)
  P(whole sentence) = 0.50

generate from "kafka": kafka stores the keys in memory .
  steps: stores(1.00) the(1.00) keys(0.50) in(1.00) memory(1.00) .(1.00)
  P(whole sentence) = 0.50
```

Kya hua, dhyaan se dekho:

- "the" ke baad `keys` 2 baar aaya tha, `events` aur `rows` ek-ek baar: probabilities 0.50 / 0.25 / 0.25. Logit `ln 2 = 0.6931` vs `ln 1 = 0`; softmax ne unhe probabilities mein badla, jinka sum 1 hai.
- `redis` se shuru kiya toh sahi sentence aaya. `kafka` se shuru kiya toh **"kafka stores the keys in memory ."**: grammar perfect, fact galat (Kafka events disk pe log mein rakhta hai). Training data mein ye sentence kabhi tha hi nahi; model ne sach sentences ke tukde jod ke ek fluent jhooth bana diya.
- Dono sentences ki probability same 0.50 hai. **Model ki "confidence" fluency ki confidence hai, sach ki nahi.**

Asli LLM bigram se kahin zyada samajhdaar hai: woh poora context dekhta hai, toh "kafka" se uska jawab sahi hoga. Par mechanism wahi hai: **plausible agla token**, lookup nahi. Jab context ya training data mein jawab ka strong signal nahi hota, model phir bhi kuch plausible generate karta hai. Hallucination ki jad yahi hai (neeche alag section).

## Attention: har token peeche dekh ke apna matlab banata hai

### Problem: "it" kiska hai?

"The server crashed because it ran out of memory." Yahan "it" ka matlab "server" hai. Bigram model ye nahi kar sakta; use sirf pichhla token dikhta hai. Transformer ka core idea **attention** hai: har position pe model pichhle saare tokens ko dekhta hai aur decide karta hai ki kis pe kitna dhyaan de, phir unki information ka **weighted mix** banata hai.

### Query, key, value

Har token ke liye model teen vectors banata hai (token ke vector ko teen learned matrices se multiply karke):

| Vector | Socho aise | Kaam |
|---|---|---|
| **Query (q)** | "main kya dhoondh raha hoon?" | Doosron ke keys se match hota hai |
| **Key (k)** | "main kya offer karta hoon?" | Queries se match hone ke liye |
| **Value (v)** | "agar tumne mujh pe dhyaan diya toh main ye information doonga" | Weighted sum mein jaata hai |

Ek token ke liye attention:

1. Score har pichhle token se: `score_j = q · k_j / sqrt(d)` (dot product; `d` vector ki dimension; `sqrt(d)` se divide karte hain taaki bade `d` pe scores itne bade na ho jaayein ki softmax ek hi token pe 100% chala jaaye).
2. **Causal mask**: aage ke tokens ke scores hata do. Generation ke time future token exist hi nahi karta, aur training mein bhi model ko "cheat" nahi karne dena.
3. Softmax se weights (sum = 1).
4. Output = `sum_j weight_j × v_j`.

Haath se banaye 3-d vectors ke saath (dimension 0 ≈ "noun hai", 1 ≈ "event hai", 2 ≈ "connector word hai"):

```java run
import java.util.*;

public class Main {
    static double dot(double[] a, double[] b) {
        double s = 0;
        for (int i = 0; i < a.length; i++) s += a[i] * b[i];
        return s;
    }

    static String fmt(double[] v) {
        StringJoiner j = new StringJoiner(", ", "[", "]");
        for (double x : v) j.add(String.format(Locale.ROOT, "%.2f", x));
        return j.toString();
    }

    public static void main(String[] args) {
        String[] tokens = {"server", "crashed", "because", "it"};
        // Hand-made 3-d vectors. In a real model, q = x * Wq, k = x * Wk, v = x * Wv with learned matrices.
        // Dimension 0 ~ "is a thing (noun)", 1 ~ "is an event", 2 ~ "is a connector word".
        double[][] q = {          // query: what am I looking for?
            {0.0, 1.0, 0.0},      // server looks for what happened to it
            {1.0, 0.0, 0.0},      // crashed looks for who crashed
            {0.0, 1.0, 0.0},      // because looks for the event it explains
            {2.0, 0.0, 0.0},      // it looks hard for a noun to refer to
        };
        double[][] k = {          // key: what do I offer?
            {2.0, 0.0, 0.0},      // server: I am a noun
            {0.0, 2.0, 0.0},      // crashed: I am an event
            {0.0, 0.0, 2.0},      // because: I am a connector
            {0.5, 0.0, 0.0},      // it: a weak noun-like signal
        };
        double[][] v = {          // value: what do I pass on if you attend to me?
            {1.0, 0.0, 0.0},
            {0.0, 1.0, 0.0},
            {0.0, 0.0, 1.0},
            {0.3, 0.3, 0.3},
        };
        int n = tokens.length, d = q[0].length;
        double scale = Math.sqrt(d);

        System.out.println("attention weights (row = token doing the looking, '-' = masked future token)");
        System.out.printf("%-8s %8s %8s %8s %8s%n", "", tokens[0], tokens[1], tokens[2], tokens[3]);
        double[][] out = new double[n][];
        for (int i = 0; i < n; i++) {
            double[] w = new double[n];
            double max = Double.NEGATIVE_INFINITY;
            for (int j = 0; j <= i; j++) {                   // causal mask: only positions j <= i
                w[j] = dot(q[i], k[j]) / scale;
                max = Math.max(max, w[j]);
            }
            double sum = 0;
            for (int j = 0; j <= i; j++) { w[j] = Math.exp(w[j] - max); sum += w[j]; }
            StringBuilder row = new StringBuilder(String.format("%-8s", tokens[i]));
            out[i] = new double[d];
            for (int j = 0; j < n; j++) {
                if (j > i) { row.append(String.format("%9s", "-")); continue; }
                w[j] /= sum;                                   // softmax: weights sum to 1
                row.append(String.format(Locale.ROOT, "%9.4f", w[j]));
                for (int c = 0; c < d; c++) out[i][c] += w[j] * v[j][c];   // weighted mix of values
            }
            System.out.println(row);
        }
        System.out.println();
        for (int i = 0; i < n; i++) System.out.println("output for " + String.format("%-8s", tokens[i]) + fmt(out[i]));
    }
}
```

```output
attention weights (row = token doing the looking, '-' = masked future token)
           server  crashed  because       it
server     1.0000        -        -        -
crashed    0.7604   0.2396        -        -
because    0.1933   0.6134   0.1933        -
it         0.7270   0.0722   0.0722   0.1286

output for server  [1.00, 0.00, 0.00]
output for crashed [0.76, 0.24, 0.00]
output for because [0.19, 0.61, 0.19]
output for it      [0.77, 0.11, 0.11]
```

Output padho:

- Upar-right triangle mein `-` = causal mask. `server` (pehla token) sirf khud ko dekh sakta hai, toh weight 1.0.
- `it` ki query "noun dhoondho" thi, aur `server` ki key "main noun hoon" thi: score `2×2 / sqrt(3) = 2.31`, baaki ka 0 ya 0.58. Softmax ke baad **73% dhyaan `server` pe**. `it` ka output vector `[0.77, 0.11, 0.11]` ab zyadatar `server` ki value hai: is layer ke baad "it" ki representation mein "server" ka matlab aa gaya.
- Har row ka sum 1 hai (softmax). Weights kabhi negative nahi hote.

Real model mein ye cheez **multi-head** hoti hai: ek layer mein kai heads parallel chalte hain (ek head grammar dekhta hai, ek coreference, ek nearby tokens, roughly), har head ke apne q/k/v. Aur aisi dasiyon layers ek ke upar ek. Vectors haath se nahi bante; training unhe seekhti hai.

::: tip
Ek aur cheez jo attention se seedhi nikalti hai: har naye token ko **pichhle saare tokens** ke keys aur values chahiye. Isi wajah se generation ke time model pichhle tokens ke k aur v ko cache karta hai: **KV cache**. Neeche iska memory hisaab hai.
:::

### Decoder-only transformer, ek diagram mein

2017 ke "Attention Is All You Need" paper ne Transformer ko encoder-decoder ke roop mein introduce kiya tha (translation ke liye). GPT-style LLMs sirf **decoder stack** rakhte hain, causal masking ke saath.

```mermaid
flowchart TB
    T["input token ids"] --> E["token embeddings plus position info"]
    E --> B1["block 1: causal self-attention, then MLP"]
    B1 --> B2["block 2: same shape, new weights"]
    B2 --> BN["... block N"]
    BN --> H["final layer: one logit per vocabulary token"]
    H --> S["softmax: next-token probabilities"]
```

- **Embedding**: har token id ek learned vector ban jaata hai (jaise 4,096 numbers), plus position ki information (model ko order pata chale).
- **Block** = attention (tokens aapas mein information share karte hain) + **MLP / feed-forward** (har token apni representation pe akela "sochta" hai; model ke zyadatar parameters yahan hote hain) + residual connections aur normalisation (training stable rakhne ke liye).
- **Output head**: last token ki final representation se har vocabulary token ka logit.
- "7B parameters" ka matlab: in saari matrices mein total ~7 billion learned numbers. Bade model = zyada layers, chauda vectors.

::: note
**Current as of Dec 2026** (docs/ai-facts.md B9, B3): Transformer paper: Vaswani et al., "Attention Is All You Need" (arXiv 1706.03762, June 2017, NeurIPS 2017), encoder-decoder; GPT-style LLMs decoder stack + causal masking rakhte hain. Llama 3 grouped-query attention (GQA) use karta hai (neeche KV cache section).
:::

## Training ke stages: model "jaanta" kya hai

Training ki maths is chapter ka scope nahi, par stages ka mental model interview mein kaam aata hai, kyunki isi se samajh aata hai ki model ka knowledge kahan se aata hai aur kahan khatam hota hai.

| Stage | Kya hota hai | Result |
|---|---|---|
| **Pretraining** | Internet-scale text (aur code) pe sirf next-token prediction. Trillions of tokens, mahino ka GPU time | "Base model": text continue karna, facts, grammar, code patterns. Par sawaal ka jawab dene ki jagah sawaal ko aage badha bhi sakta hai |
| **Instruction tuning (SFT)** | Achhe (instruction, response) examples pe aage training | Assistant behaviour: instruction follow karna, format, tone |
| **Preference tuning** | Do jawabon mein kaunsa behtar, ye human (RLHF) ya AI feedback (RLAIF) se; model ko behtar jawab ki taraf optimise karna | Helpful, safer, refusals, style. Side effects bhi: sycophancy, zyada lambe jawab ([aie-02](#/topic/aie-02)) |
| **Reasoning training** (naye models) | Verifiable tasks (maths, code) pe reinforcement learning, lambi "thinking" ke saath | Reasoning models ([aie-02](#/topic/aie-02)) |

Engineer ke liye do practical baatein:

- **Training cut-off**: pretraining data ek date tak ka hota hai. Uske baad ka koi fact (naya library version, kal ki news, tumhari company ka internal data) model ko nahi pata. Vendor docs mein har model ka cut-off likha hota hai. Aur model ko aksar khud pata nahi hota ki use kya nahi pata: puchho toh woh purana ya ghada hua jawab de sakta hai.
- **Weights mein knowledge vs context mein knowledge**: training se aaya knowledge "parametric" hai: dhundhla, purana, aur source nahi bata sakta. Prompt mein diya data (document, DB rows, search results) model **seedha padh** sakta hai, fresh hai, aur cite ho sakta hai. Production systems mein facts ke liye context pe bharosa karo (RAG: [aie-09](#/topic/aie-09)), weights pe nahi. Fine-tuning naye facts reliably sikhaane ka tareeka nahi hai, zyada behaviour aur format ke liye hai ([aie-22](#/topic/aie-22)).

## Context window: model ki poori duniya ek request

### Input aur output ek hi window share karte hain

**Context window** = ek request mein model kitne tokens tak "dekh" sakta hai: system instructions + poori conversation + documents + tool definitions + tool results + **generate hone wala output**. Output bhi isi mein aata hai, kyunki har generated token agla step ka input ban jaata hai. Alag se ek **max output tokens** limit bhi hoti hai (window se chhoti).

Toh rule: `input tokens + max_tokens ≤ context window`, aur `max_tokens ≤ model ka max output`.

### API stateless hai: memory app ki zimmedari

Chat app mein lagta hai model ko conversation yaad hai. Asal mein har turn pe **app poori history dobara bhejti hai**. Model ke liye har request pehli request hai. Iske teen asar:

1. Har turn ka input pichhle turn se bada: cost aur latency turn-by-turn badhte hain ([aie-05](#/topic/aie-05) mein iska poora hisaab aur prompt caching).
2. Kabhi na kabhi window bhar jaati hai, aur app ko decide karna padta hai kya rakhna hai, kya chhodna ya summarise karna hai ([aie-07](#/topic/aie-07)).
3. "Memory" ek app feature hai: history store karna, summarise karna, long-term notes ([aie-14](#/topic/aie-14)).

Ek fake stateless API (window chhoti rakhi hai, 16,000 tokens, taaki 10 turns mein dikh jaaye) aur do policies:

```java run
import java.util.*;

public class Main {
    static final int CONTEXT_WINDOW = 16_000;   // illustrative; real windows are far bigger (see the note box)
    static final int MAX_TOKENS = 2_000;        // room we reserve for the reply
    static final int SYSTEM_TOKENS = 1_000;

    record Msg(String role, int tokens) {}

    // The fake API is stateless: it only sees what this request carries.
    static String call(List<Msg> history) {
        int input = SYSTEM_TOKENS + history.stream().mapToInt(Msg::tokens).sum();
        if (input + MAX_TOKENS > CONTEXT_WINDOW) return "400 input " + input + " + max_tokens " + MAX_TOKENS + " > window " + CONTEXT_WINDOW;
        return "ok  input " + input;
    }

    static void run(String policy, boolean trim) {
        System.out.println(policy);
        List<Msg> history = new ArrayList<>();     // the APP owns the conversation, not the model
        long billedInput = 0;
        int oldestTurnKept = 1;
        for (int turn = 1; turn <= 10; turn++) {
            history.add(new Msg("user", 400));
            int dropped = 0;
            while (trim && SYSTEM_TOKENS + history.stream().mapToInt(Msg::tokens).sum() + MAX_TOKENS > CONTEXT_WINDOW) {
                history.remove(0);                 // drop the oldest user + assistant pair
                history.remove(0);
                dropped++;
                oldestTurnKept++;
            }
            String result = call(history);
            System.out.printf("  turn %2d: %s%s%n", turn, result, dropped > 0 ? "  (history now starts at turn " + oldestTurnKept + ")" : "");
            if (result.startsWith("400")) break;
            billedInput += SYSTEM_TOKENS + history.stream().mapToInt(Msg::tokens).sum();
            history.add(new Msg("assistant", 1_200));   // the reply becomes history for the next turn
        }
        System.out.println("  input tokens billed so far: " + billedInput);
    }

    public static void main(String[] args) {
        run("policy A: resend everything", false);
        System.out.println();
        run("policy B: drop the oldest turns to fit", true);
    }
}
```

```output
policy A: resend everything
  turn  1: ok  input 1400
  turn  2: ok  input 3000
  turn  3: ok  input 4600
  turn  4: ok  input 6200
  turn  5: ok  input 7800
  turn  6: ok  input 9400
  turn  7: ok  input 11000
  turn  8: ok  input 12600
  turn  9: 400 input 14200 + max_tokens 2000 > window 16000
  input tokens billed so far: 56000

policy B: drop the oldest turns to fit
  turn  1: ok  input 1400
  turn  2: ok  input 3000
  turn  3: ok  input 4600
  turn  4: ok  input 6200
  turn  5: ok  input 7800
  turn  6: ok  input 9400
  turn  7: ok  input 11000
  turn  8: ok  input 12600
  turn  9: ok  input 12600  (history now starts at turn 2)
  turn 10: ok  input 12600  (history now starts at turn 3)
  input tokens billed so far: 81200
```

- Policy A mein turn 9 pe request **fail**: input 14,200 + `max_tokens` 2,000 > 16,000. Real API isi tarah 400 error deti hai, ya kuch APIs output ko jaldi kaat deti hain. Dhyaan do: failure input ke saath **reserved output** ki wajah se hai; input akela 14,200 window mein fit tha.
- Policy B oldest turns chhod ke chalti rehti hai, par turn 9 se model ko turn 1 ki baatein (jaise user ne apna naam ya order id bataya tha) **nahi dikhengi**. Model "bhool" nahi raha; app ne woh tokens bheje hi nahi.
- Billed input tokens 10 turns mein 81,200: ek turn ka average ~8,000, jabki har turn ka naya content sirf 400 tokens tha. History resend karna chat apps ki sabse badi chhupi cost hai.

::: note
**Current as of Dec 2026** (docs/ai-facts.md D1, D2, D3): context windows bahut bade ho chuke hain: Anthropic ke current models 1M tokens (128K max output), OpenAI ke current GPT-6 family 1.05M (128K max output; 272K input se upar "long" rates), Google Gemini 4 1M (64K/1M max output). Bada window ka matlab ye nahi ki sab kuch daal do: cost, latency aur quality teeno lambe context ke saath bigadte hain ([aie-07](#/topic/aie-07)).
:::

::: interview
"LLM API stateless hai, toh ChatGPT jaisa app pichhli baatein kaise yaad rakhta hai?" Strong jawab: "App conversation ko apne store mein rakhta hai aur har turn pe system prompt + history + naya message dobara bhejta hai; model ke liye har request independent hai. Isliye har turn ka input badhta hai, cost aur latency bhi. Jab history window ke paas aaye toh app strategy chalata hai: purane turns drop, summarise, ya important facts pin karke rakhna. Long-term memory ek alag store hai jahan se relevant notes retrieve karke context mein daalte hain. Repeated prefix ki cost prompt caching se kam karte hain. Server-side thread jaise features ho bhi toh unhe optimisation maanta hoon; source of truth app ka store hi rehta hai."
:::

## Prefill vs decode, aur KV cache

### Do phases, do alag speeds

Ek request ke andar model ke do bilkul alag kaam hote hain:

- **Prefill**: saare input tokens ek saath process hote hain. Input pehle se pata hai, toh GPU unhe **parallel** mein process kar sakta hai (bade matrix multiplications, GPU ka pasandida kaam). Iske end pe pehle output token ke logits milte hain. Lamba input = lamba prefill.
- **Decode**: ab har output token ke liye ek poora forward pass. Token N+1 tab tak shuru nahi ho sakta jab tak token N chuna na jaaye: **sequential**. Har step mein GPU ko model ke saare weights aur poora KV cache memory se padhna padta hai, aur kaam chhota hota hai, toh decode aksar **memory bandwidth** se bandha hota hai, compute se nahi.

Isse do metrics nikalte hain jo har LLM product mein track hote hain:

- **TTFT (time to first token)** = queue/network + prefill. User ko "kuch hua" kab dikha.
- **Output speed (tokens per second)** = decode rate. Jawab kitni tezi se stream hota hai.
- Total latency ≈ `TTFT + output tokens / tokens per second`.

```mermaid
sequenceDiagram
    participant C as Client
    participant S as Model server
    C->>S: request with 20k input tokens
    Note over S: prefill, all input tokens in parallel
    S-->>C: first token (TTFT)
    loop decode, one forward pass per token
        S-->>C: next token
    end
    S-->>C: stop reason + usage
```

Illustrative numbers ke saath (ek deployment ki maan li gayi speeds; apne numbers khud measure karo):

```java run
import java.util.*;

public class Main {
    // Illustrative serving numbers for one model on one deployment; measure your own.
    static final double OVERHEAD_S = 0.30;            // network + queueing + scheduling before the GPU starts
    static final double PREFILL_TOKENS_PER_S = 8_000;  // prefill: all input tokens processed in parallel
    static final double DECODE_TOKENS_PER_S = 50;      // decode: one forward pass per output token

    record Request(String name, int inputTokens, int outputTokens) {}

    static double ttft(Request r) { return OVERHEAD_S + r.inputTokens() / PREFILL_TOKENS_PER_S; }

    // latency ~ TTFT + output / decode speed (the exact last token is at TTFT + (out - 1) / speed)
    static double total(Request r) { return ttft(r) + r.outputTokens() / DECODE_TOKENS_PER_S; }

    public static void main(String[] args) {
        List<Request> requests = List.of(
            new Request("classify a ticket", 1_500, 5),
            new Request("chat reply", 600, 300),
            new Request("RAG answer, 20 chunks", 20_000, 300),
            new Request("long report", 600, 2_000));

        System.out.printf("%-22s %7s %7s %8s %8s %13s%n", "request", "in", "out", "TTFT s", "total s", "decode share");
        for (Request r : requests) {
            double decode = r.outputTokens() / DECODE_TOKENS_PER_S;
            System.out.printf(Locale.ROOT, "%-22s %7d %7d %8.2f %8.2f %12.0f%%%n", r.name(), r.inputTokens(),
                    r.outputTokens(), ttft(r), total(r), 100 * decode / total(r));
        }

        // Streaming: what the user sees for the chat reply, token by token.
        Request chat = requests.get(1);
        System.out.println();
        System.out.println("streaming timeline for \"" + chat.name() + "\":");
        for (int tok : new int[] {1, 2, 50, 150, 300}) {
            double t = ttft(chat) + (tok - 1) / DECODE_TOKENS_PER_S;
            System.out.printf(Locale.ROOT, "  token %3d visible at %5.2f s%n", tok, t);
        }
    }
}
```

```output
request                     in     out   TTFT s  total s  decode share
classify a ticket         1500       5     0.49     0.59           17%
chat reply                 600     300     0.38     6.38           94%
RAG answer, 20 chunks    20000     300     2.80     8.80           68%
long report                600    2000     0.38    40.38           99%

streaming timeline for "chat reply":
  token   1 visible at  0.38 s
  token   2 visible at  0.40 s
  token  50 visible at  1.36 s
  token 150 visible at  3.36 s
  token 300 visible at  6.36 s
```

Is table se teen design rules nikalte hain:

- **Output tokens latency ka bada hissa hain.** Chat reply mein 94% time decode hai; 2,000 token ki report 40 s leti hai. Latency kam karni hai toh pehle output chhota karo (concise format, sirf zaroori fields, JSON mein chhote keys), phir chhota/tez model.
- **Lamba input TTFT badhata hai.** 20 chunks wala RAG answer pehla token 2.8 s pe deta hai, chat 0.38 s pe. RAG mein "kam par better chunks" sirf quality nahi, latency ka bhi faisla hai ([aie-10](#/topic/aie-10)).
- **Classification jaise kaam (chhota output) sasta aur tez hai**, chahe input bada ho. Isliye "LLM ko label do, explanation nahi" ek common optimisation hai.
- **Streaming perceived latency badalta hai, total nahi.** User 0.38 s pe pehla word dekh leta hai, 6.4 s ka intezaar nahi karta ([aie-20](#/topic/aie-20), SSE ke liye [hld-03](#/topic/hld-03)).

### KV cache: kya store hota hai aur kitna

Decode step N pe naye token ki query ko pichhle **saare** tokens ke keys aur values chahiye (attention section). Har step pe unhe dobara compute karna barbaadi hai, kyunki pichhle tokens ke k aur v badalte nahi. Toh server har layer ke har token ke **K aur V vectors memory mein rakh leta hai**: yahi **KV cache** hai. Prefill isi cache ko bharta hai; decode har naye token ke k, v jodta hai.

Size ka formula seedha attention se aata hai:

```text
bytes per token   = 2 (K and V) x layers x KV heads x head dim x bytes per value
bytes per request = tokens in context x bytes per token
```

**Grouped-query attention (GQA)**: purane models mein har query head ka apna K/V head hota tha (multi-head attention, MHA). GQA mein kai query heads ek K/V head share karte hain (jaise 32 query heads, 8 KV heads), toh KV cache 4 guna chhota, quality pe chhota sa asar. Formula mein isliye **KV heads** aate hain, query heads nahi. Illustrative model shapes ke saath:

```java run
import java.util.*;

public class Main {
    // Illustrative model shapes (not any vendor's real config, except where noted).
    record Config(String name, int layers, int queryHeads, int kvHeads, int headDim, int bytesPerValue) {
        // K and V (the 2), for every layer, for every KV head, headDim numbers each.
        long bytesPerToken() { return 2L * layers * kvHeads * headDim * bytesPerValue; }
    }

    static String human(long bytes) {
        if (bytes >= 1L << 30) return String.format(Locale.ROOT, "%.2f GiB", bytes / (double) (1L << 30));
        if (bytes >= 1L << 20) return String.format(Locale.ROOT, "%.2f MiB", bytes / (double) (1L << 20));
        return String.format(Locale.ROOT, "%.2f KiB", bytes / 1024.0);
    }

    public static void main(String[] args) {
        List<Config> configs = List.of(
            new Config("7B-class, MHA, fp16", 32, 32, 32, 128, 2),    // Llama-2-7B-like shape (NVIDIA's example)
            new Config("8B-class, GQA, fp16", 32, 32, 8, 128, 2),     // same depth, 8 KV heads shared by 32 query heads
            new Config("8B-class, GQA, fp8", 32, 32, 8, 128, 1),      // KV cache quantised to 1 byte per value
            new Config("70B-class, GQA, fp16", 80, 64, 8, 128, 2));

        System.out.printf("%-22s %12s %12s %12s%n", "model", "per token", "4k tokens", "128k tokens");
        for (Config c : configs) {
            System.out.printf("%-22s %12s %12s %12s%n", c.name(), human(c.bytesPerToken()),
                    human(c.bytesPerToken() * 4_096), human(c.bytesPerToken() * 131_072));
        }

        // Serving view: how many concurrent requests fit in the GPU memory left after the weights?
        Config c = configs.get(1);
        long freeForCache = 40L << 30;                     // illustrative: 40 GiB left for KV cache
        System.out.println();
        for (int ctx : new int[] {2_048, 32_768, 131_072}) {
            long perRequest = c.bytesPerToken() * ctx;
            System.out.printf("%s, %6d-token requests: %s each, %4d fit in 40 GiB%n",
                    c.name(), ctx, human(perRequest), freeForCache / perRequest);
        }
    }
}
```

```output
model                     per token    4k tokens  128k tokens
7B-class, MHA, fp16      512.00 KiB     2.00 GiB    64.00 GiB
8B-class, GQA, fp16      128.00 KiB   512.00 MiB    16.00 GiB
8B-class, GQA, fp8        64.00 KiB   256.00 MiB     8.00 GiB
70B-class, GQA, fp16     320.00 KiB     1.25 GiB    40.00 GiB

8B-class, GQA, fp16,   2048-token requests: 256.00 MiB each,  160 fit in 40 GiB
8B-class, GQA, fp16,  32768-token requests: 4.00 GiB each,   10 fit in 40 GiB
8B-class, GQA, fp16, 131072-token requests: 16.00 GiB each,    2 fit in 40 GiB
```

- Pehli row ka shape (32 layers, 32 heads, head dim 128, fp16) ek 7B-class MHA model jaisa hai: **512 KiB per token, 4k tokens pe 2 GiB**, jo NVIDIA ke published example (Llama 2 7B, 4,096 tokens, FP16 ≈ 2 GB) se match karta hai. Formula sahi baitha.
- GQA (8 KV heads) ne wahi depth pe cache 4 guna chhota kiya: 128 KiB per token. fp8 KV cache ne aur aadha.
- 128k-token context pe bhi 8B-class model ka cache 16 GiB hai, aur 70B-class ka 40 GiB: model weights ke alawa. **Lamba context sirf compute nahi, GPU memory khata hai.**
- Serving view: 40 GiB free memory mein 2k-token ki 160 requests ek saath fit hoti hain, 128k-token ki sirf 2. Isi liye providers lambe context ke liye zyada charge karte hain ya alag rates rakhte hain, aur isi liye concurrency (throughput) context length ke saath girti hai.

Is mechanism se teen cheezein samajh aati hain jo aage aayengi:

- **Prompt caching** ([aie-07](#/topic/aie-07)): agar do requests ka shuru ka hissa (prefix) bilkul same hai (system prompt, tool definitions, bada document), toh server us prefix ka KV cache rakh ke dobara prefill bacha sakta hai. Isliye cached input sasta aur TTFT kam hota hai, aur isliye prefix **byte-for-byte same** hona chahiye.
- **Serving tricks** ([aie-23](#/topic/aie-23)): PagedAttention (vLLM) KV cache ko fixed-size blocks mein manage karta hai, OS paging jaisa, taaki memory waste na ho aur zyada requests ek batch mein aayein. Speculative decoding ek chhote model se kai tokens guess karwa ke bada model unhe ek pass mein verify karta hai, decode tez karne ke liye.
- **Throughput vs latency**: zyada requests ek batch mein = GPU ka better use (sasta per token), par har request ka decode thoda slow. Providers ke "batch API" sasta isi liye hai.

::: note
**Current as of Dec 2026** (docs/ai-facts.md B10, B11): KV cache formula aur example NVIDIA ke inference-optimisation blog se: per token = 2 × layers × (heads × head dim) × bytes per value; Llama 2 7B, 4,096 tokens, FP16, batch 1 ≈ 2 GB; GQA ke saath KV heads ginno, query heads nahi. PagedAttention / vLLM: Kwon et al., arXiv 2309.06180 (Sep 2023). Speculative decoding: Leviathan et al., arXiv 2211.17192. Upar ke baaki model shapes illustrative hain.
:::

::: interview
"Hamare LLM feature mein pehla token aane mein 3 second lagte hain, phir text tezi se aata hai. Kyun, aur kya karoge?" Strong jawab: "Ye do phases hain. Pehle prefill: poora input parallel mein process hota hai aur KV cache bharta hai; isi ka time TTFT hai, aur ye input length ke saath badhta hai, saath mein queueing bhi. Phir decode: har token ek forward pass, isliye steady rate pe stream. 3 s TTFT ka matlab zyada tar bada prompt ya queue hai. Main pehle measure karunga: input tokens kitne, queue time kitna. Fixes: prompt chhota karna (kam aur behtar retrieved chunks, history summarise), stable prefix ko prompt caching ke liye aage rakhna, chhota/tez model ya kam reasoning effort jahan quality allow kare, aur streaming taaki perceived latency kam ho. Total latency ke liye output tokens kam karna sabse bada lever hai."
:::

### Weights ki memory, aur ek poori request ka hisaab

KV cache ke saath doosra bada memory consumer model ke **weights** hain: `parameters × bytes per parameter`. Ye ek baar load hote hain aur saari requests share karti hain, jabki KV cache har request ka apna hai.

| Model size (illustrative) | fp16 / bf16 (2 bytes) | int8 / fp8 (1 byte) | 4-bit (0.5 byte) |
|---|---|---|---|
| 8B parameters | 16 GB | 8 GB | 4 GB |
| 70B parameters | 140 GB | 70 GB | 35 GB |

Isliye "70B model ek 80 GB GPU pe" fp16 mein fit nahi hota (weights hi 140 GB), aur self-hosting ke liye quantization ya kai GPUs chahiye ([aie-23](#/topic/aie-23)). Jo memory weights ke baad bachti hai, wahi KV cache ke liye hai, aur wahi decide karti hai ki ek saath kitni requests chal sakti hain.

Ab saare pieces ek worked example mein jodo. Interview mein "ek request ka cost aur latency estimate karo" aaye toh isi tarah bolo (saare numbers illustrative hain, current prices [aie-03](#/topic/aie-03) ke note box mein):

```text
Support bot, one request
  input  : system 1,200 + history 2,000 + 5 retrieved chunks x 400 + question 100 = 5,300 tokens
  output : about 250 tokens
  cost   : maan lo input $3 / 1M, output $15 / 1M
           5,300 x 3 / 1,000,000 + 250 x 15 / 1,000,000 = $0.0159 + $0.00375 = about $0.0197
  latency: TTFT = 0.3 s overhead + 5,300 / 8,000 tokens per s = about 0.96 s
           total = 0.96 + 250 / 50 tokens per s = about 5.96 s (streamed, so the user reads from about 1 s)
  KV cache on an 8B-class GQA fp16 model: 5,550 tokens x 128 KiB = about 694 MiB for this request
  1M requests a month: about $19,700, and output is only 5% of the tokens but 19% of the cost
```

Is hisaab se seedhe design sawaal nikalte hain: history 2,000 tokens kyun? (summarise karo), 5 chunks kaafi hain ya 3? (eval se decide karo), system prompt cache ho sakta hai? (haan, stable prefix), output 250 se 150 ho sakta hai? (latency 2 s kam). Back-of-the-envelope ka general style [hld-07](#/topic/hld-07) mein hai.

## Hallucination: model jhooth kyun bolta hai

### Mechanism se

Hallucination = model ka confident, fluent, par galat ya ghada hua output: ek non-existent library function, galat date, fake citation, kisi document mein jo likha hi nahi tha woh "quote". Upar ke bigram demo ne mechanism dikha diya: model **plausible continuation** generate karta hai. Wahan koi database lookup nahi jo "record not found" bole. Teen wajahein milti hain:

1. **Generation plausibility pe optimise hai, truth pe nahi.** Agar training data mein ek fact kam baar aaya (ek chhoti company ka founder, kisi niche flag ka version), model ke paas uska strong signal nahi, par "is type ke sawaal ka jawab is shape ka hota hai" ka strong signal hai. Result: sahi shape, galat content.
2. **Training aur evaluation guessing ko reward karte hain.** Agar score sirf "kitne sahi" hai, toh "pata nahi" bolna 0 deta hai aur guess karna kabhi-kabhi 1. Model wahi seekhta hai jo reward hota hai.
3. **Context mein jawab nahi tha, ya galat tha.** RAG ne galat document diya, ya document mein jawab tha hi nahi, aur instructions ne "nahi pata" bolne ki ijazat nahi di.

Doosre point ko ek scripted fake model se dekho. Model 10 sawaalon ka jawab deta hai; har sawaal pe uski confidence aur us guess ka sach/jhooth pehle se likha hai. Policy: confidence threshold se kam ho toh "I don't know" bolo. Do scoreboards: sirf accuracy, aur ek jo galat jawab pe -1 deta hai.

```java run
import java.util.*;

public class Main {
    // A scripted fake model: for each question, how sure it is, and whether its best guess is actually right.
    record Answer(String question, double confidence, boolean correct) {}

    static final List<Answer> ANSWERS = List.of(
        new Answer("capital of France", 0.95, true),
        new Answer("HTTP status for Not Found", 0.90, true),
        new Answer("default Kafka retention", 0.85, true),
        new Answer("Java LTS after 21", 0.80, true),
        new Answer("author of an obscure 2019 paper", 0.70, false),
        new Answer("port of PostgreSQL", 0.60, true),
        new Answer("birthday of a minor scientist", 0.55, false),
        new Answer("revenue of a private startup", 0.40, false),
        new Answer("version that added a niche flag", 0.30, true),
        new Answer("phone number of a small shop", 0.20, false));

    public static void main(String[] args) {
        System.out.println("threshold  answered  right  wrong  \"don't know\"  accuracy score  penalised score");
        for (double threshold : new double[] {0.0, 0.5, 0.75}) {
            int right = 0, wrong = 0, abstain = 0;
            for (Answer a : ANSWERS) {
                if (a.confidence() < threshold) abstain++;      // the model says "I don't know"
                else if (a.correct()) right++;
                else wrong++;
            }
            int accuracyScore = right;                           // right = 1, wrong = 0, abstain = 0
            int penalisedScore = right - wrong;                  // right = 1, wrong = -1, abstain = 0
            System.out.printf(Locale.ROOT, "%9.2f  %8d  %5d  %5d  %12d  %14d  %15d%n",
                    threshold, right + wrong, right, wrong, abstain, accuracyScore, penalisedScore);
        }
    }
}
```

```output
threshold  answered  right  wrong  "don't know"  accuracy score  penalised score
     0.00        10      6      4             0               6                2
     0.50         7      5      2             3               5                3
     0.75         4      4      0             6               4                4
```

- **Accuracy scoreboard pe** threshold 0 (hamesha guess karo) jeet-ta hai: 6 points. Zyada "I don't know" = kam score. Jis model ko aisa score karke train aur rank kiya jaaye, woh guess karna seekhega.
- **Penalised scoreboard pe** threshold 0.75 jeet-ta hai: 4 sahi, 0 galat. Galat jawab ka cost hai, toh unsure hone pe abstain karna faydemand.
- Confidence 0.70 wala sawaal galat tha: model ki confidence bhi perfectly calibrated nahi hoti. Isliye "model se confidence score maango aur us pe bharosa karo" weak strategy hai ([aie-06](#/topic/aie-06)).

::: note
**Current as of Dec 2026** (docs/ai-facts.md B12): OpenAI ka paper "Why language models hallucinate" (5 Sep 2025; Kalai, Nachum, Vempala et al., arXiv 2509.04664): "standard training and evaluation procedures reward guessing over acknowledging uncertainty". Proposed fix: confident errors ko abstention se zyada penalise karo, jaisa upar ka penalised scoreboard.
:::

### Engineering mitigations (preview)

Hallucination ko zero nahi kar sakte; risk kam karte hain aur galat output ko pakadte hain:

| Mitigation | Kya karta hai | Kahan detail |
|---|---|---|
| **Grounding / RAG** | Jawab ke liye zaroori facts context mein daalo, "sirf context se jawab do" | [aie-09](#/topic/aie-09), [aie-10](#/topic/aie-10) |
| **"Nahi pata" ki ijazat** | Prompt mein clear instruction: context mein jawab na ho toh yahi bolo | [aie-06](#/topic/aie-06) |
| **Citations** | Har claim ke saath source chunk ka id; app check kare ki quote sach mein source mein hai | [aie-10](#/topic/aie-10) |
| **Structured output + validation** | Schema, enum labels, IDs ko DB se verify karna | [aie-05](#/topic/aie-05) |
| **Tools for facts and maths** | Price, stock, date, calculation code/DB se, model se nahi | [aie-11](#/topic/aie-11) |
| **Evals** | Golden dataset pe faithfulness aur accuracy naapna, har prompt/model change pe | [aie-15](#/topic/aie-15) |
| **Guardrails, human review** | High-stakes outputs pe check ya human approval | [aie-18](#/topic/aie-18) |

::: interview
"LLMs hallucinate kyun karte hain, aur tum ek customer-facing feature mein isse kaise handle karoge?" Strong jawab: "Model next token ka plausible distribution generate karta hai, facts lookup nahi karta; jab training ya context mein strong signal nahi hota tab bhi woh fluent jawab bana deta hai. Training aur benchmarks bhi aksar guessing ko reward karte hain, abstain karne ko nahi. Isliye main model ke weights ko source of truth nahi maanta. Facts context mein deta hoon (RAG ya DB lookup), instruction deta hoon ki context mein na ho toh 'nahi pata' bole, citations maangta hoon aur app mein verify karta hoon, numbers aur IDs code se nikalwata hoon, output ko schema se validate karta hoon, aur ek eval set pe faithfulness track karta hoon taaki prompt ya model change pe regression pakda jaaye. High-risk actions pe human approval."
:::

## Engineer ke liye iska matlab

Saare mechanisms ek jagah, aur unka design pe asar:

- **Cost = tokens.** Input aur output dono, output aksar mehenga per token. Language, code aur JSON token count badalte hain; tokenizer model-family specific hai. Estimate rule of thumb se, verify token counter aur `usage` field se ([aie-03](#/topic/aie-03), [aie-05](#/topic/aie-05)).
- **Latency = TTFT + output / speed.** Input chhota karo TTFT ke liye, output chhota karo total ke liye, stream karo perception ke liye.
- **Limits**: context window (input + output share), max output, tokens per minute rate limits. Har request se pehle budget socho, `max_tokens` cut-off handle karo ([aie-02](#/topic/aie-02)).
- **Memory app ki hai.** API stateless; history, summaries, long-term memory sab tumhara code ([aie-07](#/topic/aie-07), [aie-14](#/topic/aie-14)).
- **Non-determinism**: same input, alag output ho sakta hai, temperature 0 pe bhi ([aie-02](#/topic/aie-02)). Tests exact text pe assert nahi karte.
- **Output untrusted input hai.** Model ka output kabhi seedha SQL mein, shell mein, HTML mein ya `eval` mein mat daalo. Use user input jaisa treat karo: validate, escape, allow-list. Prompt injection se model ka output attacker control kar sakta hai ([aie-17](#/topic/aie-17)).
- **Spelling aur arithmetic code se.** Tokens letters aur digits chhupa dete hain.

::: note
**Current as of Dec 2026** (docs/ai-facts.md I8): OWASP Top 10 for LLM Applications 2026 (3 Aug 2026) mein "Improper Output Handling" LLM10 hai: LLM output ko bina validation ke downstream systems (browser, shell, SQL) mein bhejna. LLM01 Prompt Injection hai.
:::

## Interview traps: "kya hoga?"

Pehle khud socho, phir answer.

### Trap 1: "1M context window hai, toh 1M ka input bhej do"

Model ka context window 1M tokens hai. Tum 999,000 tokens ka input bhejte ho aur `max_tokens` 8,000 rakhte ho. Kya hoga?

**Answer**: Input aur output ek hi window share karte hain: 999,000 + 8,000 > 1,000,000, toh request reject hogi (ya output jaldi kat jaayega, API pe depend). Aur fit ho bhi jaaye toh: prefill bahut lamba (TTFT seconds se minute tak), cost sabse zyada, aur lambe context mein beech ki information model kam use karta hai ([aie-07](#/topic/aie-07)). Window ek upper limit hai, target nahi.

### Trap 2: "Model ko pichhli request yaad hai"

User ne pehle message mein apna order id bataya. Teesre message mein app ne sirf naya message bheja. Model order id bata payega?

**Answer**: Nahi. API stateless hai: model ko sirf woh dikhta hai jo isi request mein hai. Model shayad koi plausible order id **ghad** bhi de (hallucination). App ko history bhejni padti hai, ya pinned facts (order id) har request mein daalne padte hain.

### Trap 3: tokens = words

"Hamara average message 100 words ka hai, toh 100 tokens per message ke hisaab se budget bana lo." Sahi?

**Answer**: Nahi. English mein bhi 100 words ≈ 130+ tokens (rule of thumb 3/4 word per token), naye tokenizers pe aur zyada; Hindi/Hinglish, code aur JSON mein kai guna. Aur model badla toh tokenizer badla, toh count bhi. Budget token counter ya pichhle `usage` data se banao, aur 20-30% margin rakho.

### Trap 4: "Model 'strawberry' ke r nahi gin pata, matlab reasoning kharab hai"

**Answer**: Zyada tar tokenization ki wajah se. Model letters nahi, token ids dekhta hai; word ka spelling token ke andar chhupa hai. Isi tarah lambe numbers digit chunks mein toot-te hain jo place value se align nahi karte. Ye model ke "dimaag" ka test nahi, representation ki limit hai. Product mein aise kaam (counting, string ops, arithmetic) code ya tool se karao.

### Trap 5: "Lamba system prompt sirf cost badhata hai"

5,000 tokens ka system prompt har request pe jaata hai. Sirf bill badhega?

**Answer**: Latency bhi: har request mein woh 5,000 tokens prefill hote hain (TTFT badhta hai), aur KV cache memory lete hain (server pe concurrency kam). Aur bahut saare rules ek saath model ko confuse bhi kar sakte hain. Fix: prompt chhota karo, aur stable prefix ko prompt caching ke liye shuru mein rakho, taaki cached prefill sasta aur tez ho ([aie-07](#/topic/aie-07)).

### Trap 6: GQA ka fayda kahan hai?

"GQA attention ka compute kam karta hai, isliye fast hai." Poora sahi?

**Answer**: Main fayda **KV cache memory** mein hai: kai query heads ek K/V head share karte hain, toh cache utne guna chhota (32 query / 8 KV heads = 4 guna). Kam memory = zyada concurrent requests, lamba context, aur decode mein kam memory padhni padti hai (jo decode ka bottleneck hai). Query heads utne hi rehte hain.

### Trap 7: training cut-off ke baad ka sawaal

Model ka cut-off pichhle saal ka hai. User poochta hai "is library ka latest version kya hai?" Model kya karega?

**Answer**: Woh "mujhe nahi pata" bole, ye guarantee nahi. Zyada chance hai ki woh apne training data ka purana version confidently bata de, ya ek plausible-sounding version ghad de. Fresh facts ke liye search/tool/RAG se context mein data do, aur prompt mein bolo ki context se hi jawab de.

### Trap 8: "Model ka output humara hi system hai, toh trusted hai"

Model SQL query generate karta hai aur app use seedha DB pe chalata hai. Kya dikkat?

**Answer**: Model ka output untrusted input hai. Prompt injection (user ya kisi document ke andar chhupa instruction) se model `DROP TABLE` ya doosre user ka data padhne wali query bana sakta hai, aur hallucination se galat query bhi. Fix: read-only DB user, least privilege, allow-listed queries ya parameterised templates, output validation, aur risky actions pe human approval ([aie-17](#/topic/aie-17)).

## Quick recap

- API view: text in, text out; price, limits aur speed sab **tokens** mein. API stateless; app history bhejta hai.
- Tokens = subwords. **BPE**: sabse frequent adjacent pair ko baar-baar merge karo; encoding = merges usi order mein. Byte-level BPE mein kuch unknown nahi.
- Token count language aur content pe depend: English ≈ 4 chars/token, non-English, code, JSON zyada. Numbers aur spelling tokens mein chhup jaate hain: maths aur string ops code se.
- Generation autoregressive: logits → softmax → token chuno → append → repeat. Model plausible continuation deta hai, lookup nahi.
- Attention: `q · k / sqrt(d)`, causal mask, softmax, values ka weighted sum. Multi-head, kai layers. Decoder-only transformer = embeddings → N × (attention + MLP) → logits.
- Training: pretraining (next token) → instruction tuning → preference tuning (RLHF/RLAIF) → reasoning training. Cut-off ke baad ka kuch nahi pata; facts context se do.
- Context window = input + output. Window bhare toh app drop/summarise karta hai; model "bhoolta" nahi, use bheja hi nahi gaya.
- Prefill parallel (TTFT, input length se), decode sequential (tokens/s). Latency ≈ TTFT + output / speed. Output chhota = sabse bada latency lever.
- KV cache per token = 2 × layers × KV heads × head dim × bytes; GQA usse chhota karta hai. Lamba context GPU memory aur concurrency khata hai. Prompt caching = prefix ka KV cache reuse.
- Hallucination: plausibility pe optimise generation + guessing ko reward karne wala training/eval. Mitigation: grounding, "nahi pata" ki ijazat, citations, validation, tools, evals.
- Output untrusted input hai: validate, escape, least privilege.

::: card
@q LLM API ko ek backend engineer ki nazar se describe karo.
@a Ek stateless remote function: input mein instructions, conversation aur documents (tokens), output mein generated text, ek stop reason aur token usage. Price input aur output tokens pe alag-alag, limits tokens mein (context window, max output, tokens per minute), speed tokens per second mein. Model ko pichhli request yaad nahi; jo chahiye woh har request mein bhejna padta hai.
:::

::: card
@q Token kya hai aur LLMs characters ya words ki jagah tokens kyun use karte hain?
@a Token vocabulary ka ek unit hai, aksar subword: frequent words ek token, rare words kai pieces. Characters se sequence bahut lambi hoti (zyada compute aur memory), words se vocabulary infinite aur unseen words unknown. Subwords beech ka raasta hain: chhoti sequence, fixed vocabulary, aur byte-level hone se kuch bhi unknown nahi.
:::

::: card
@q BPE tokenizer training aur encoding mein kaise kaam karta hai?
@a Training: single bytes/characters se shuru, corpus mein sabse frequent adjacent pair ko naye symbol mein merge karo, counts dobara gino, repeat jab tak vocabulary size na pahunche. Merges ki ordered list hi tokenizer hai. Encoding: text ko base symbols mein todo aur merges usi order mein apply karo. Frequent words ek token bante hain, unseen words known pieces mein toot-te hain.
:::

::: card
@q Same content ke liye Hindi ya code English se zyada tokens kyun leta hai?
@a Tokenizer ki vocabulary training data ke hisaab se bani hai, jismein English sabse zyada hai, toh English ke bade chunks merge ho chuke hain. Devanagari har character UTF-8 mein 3 bytes ka hai, aur kam merges ki wajah se zyada pieces bante hain. Code mein symbols, brackets, indentation alag tokens bante hain. Asar: same kaam ki zyada cost, window jaldi bharna, zyada latency.
:::

::: card
@q LLM "strawberry" mein r ginne ya lambi arithmetic mein galti kyun karta hai?
@a Model letters ya digits nahi, token ids dekhta hai. Word ka spelling token ke andar chhupa hota hai, aur numbers vocabulary ke digit chunks mein toot-te hain jo place value se align nahi karte. Ye representation ki limit hai. Production mein counting, string operations aur maths code ya tool se karate hain.
:::

::: card
@q Next-token prediction step by step samjhao.
@a Model ab tak ke tokens leke har vocabulary token ka ek score (logit) deta hai. Softmax logits ko probabilities banata hai (sab positive, sum 1). Ek token chuna jaata hai, greedy ya sampling se, use input ke end mein joda jaata hai, aur poora step dobara: autoregressive loop. Stop token, stop sequence ya max_tokens pe rukta hai.
:::

::: card
@q Softmax kya karta hai aur iski ek important property batao.
@a Softmax `exp(z_i) / sum exp(z_j)` se logits ko probability distribution mein badalta hai: har value positive, total 1, aur bade logit ko exponentially zyada probability. Shift-invariant hai: saare logits mein same constant jodo toh probabilities same rehti hain, isliye implementation max subtract karke overflow se bachta hai. Temperature isi se pehle logits ko divide karta hai.
:::

::: card
@q Attention mein query, key aur value ka role kya hai?
@a Har token teen vectors banata hai: query ("main kya dhoondh raha hoon"), key ("main kya offer karta hoon") aur value ("dhyaan diya toh main kya information doonga"). Ek token ki query ka dot product pichhle saare tokens ke keys se, `sqrt(d)` se scale, causal mask, softmax se weights, aur output = values ka weighted sum. Isse "it" jaisa token "server" ka matlab utha leta hai.
:::

::: card
@q Causal mask kya hai aur decoder-only model mein kyun zaroori hai?
@a Har position sirf apne aur pichhle tokens pe attend kar sakti hai, aage wale tokens ke scores hata diye jaate hain. Generation mein future token exist hi nahi karta, aur training mein mask ke bina model agla token "dekh" ke cheat karta. Isi se ek hi forward pass mein har position ke liye next-token prediction train hota hai.
:::

::: card
@q Decoder-only transformer ka high-level structure batao.
@a Token ids → embeddings (plus position info) → N blocks, har block mein causal self-attention (tokens aapas mein info share karte hain) aur MLP (har token apni representation update karta hai), residual connections aur normalisation ke saath → final layer har vocabulary token ka logit deta hai → softmax. Zyadatar parameters MLP mein hote hain. GPT-style LLMs original encoder-decoder Transformer ka sirf decoder stack rakhte hain.
:::

::: card
@q LLM training ke stages kya hain aur har stage se kya milta hai?
@a Pretraining: huge text pe next-token prediction, base model jo text continue karta hai aur facts/patterns jaanta hai. Instruction tuning (SFT): achhe instruction-response examples, assistant behaviour. Preference tuning (RLHF ya RLAIF): behtar jawab ki taraf optimise, helpfulness aur safety, side effects jaise sycophancy. Naye models mein verifiable tasks pe reasoning training bhi.
:::

::: card
@q Training cut-off ka engineering matlab kya hai?
@a Model ka parametric knowledge ek date tak ka hai: uske baad ke versions, news ya tumhara private data use nahi pata, aur woh aksar ye nahi bata pata ki use kya nahi pata, toh purana ya ghada hua jawab de sakta hai. Fresh ya private facts ke liye data context mein do (RAG, tools, DB lookup) aur "sirf context se jawab do" instruction do.
:::

::: card
@q Context window kya hai, aur input aur output ka usse kya rishta hai?
@a Ek request mein model jitne tokens dekh sakta hai: system prompt, history, documents, tool definitions, tool results aur generate hone wala output, sab. Output bhi isi mein aata hai kyunki har generated token agle step ka input hai. Rule: input + max_tokens ≤ window, aur max_tokens ≤ model ka max output. Window upper limit hai, target nahi.
:::

::: card
@q Prefill aur decode mein kya farak hai, aur TTFT kis se tay hota hai?
@a Prefill mein saare input tokens parallel process hote hain aur KV cache bharta hai; iska time (plus queue/network) TTFT hai, jo input length ke saath badhta hai. Decode mein har output token ek alag forward pass hai, sequential, aksar memory bandwidth bound; iski speed tokens per second hai. Total latency ≈ TTFT + output tokens / speed.
:::

::: card
@q KV cache kya hai, aur uska size kaise nikalte ho?
@a Decode mein har naye token ko pichhle saare tokens ke keys aur values chahiye, jo badalte nahi, toh server unhe har layer ke liye memory mein rakhta hai. Per token size = 2 × layers × KV heads × head dim × bytes per value; request ka size = context tokens × ye. Jaise 32 layers, 32 heads, head dim 128, fp16 = 512 KiB per token, 4k tokens pe 2 GiB. Lamba context aur zyada concurrent requests GPU memory khaate hain.
:::

::: card
@q Grouped-query attention (GQA) kya hai aur kyun use hota hai?
@a GQA mein kai query heads ek hi key/value head share karte hain, jaise 32 query heads aur 8 KV heads. KV cache KV heads ke hisaab se banta hai, toh cache 4 guna chhota hota hai, quality pe chhota asar. Fayda: zyada concurrent requests, lambe contexts, aur decode mein kam memory read. Isliye KV cache formula mein KV heads ginte hain, query heads nahi.
:::

::: card
@q Prompt caching KV cache se kaise juda hai?
@a Agar kai requests ka shuru ka hissa (system prompt, tools, bada document) byte-for-byte same hai, toh server us prefix ka computed KV cache reuse kar sakta hai aur dobara prefill nahi karna padta. Isliye cached input tokens saste hote hain aur TTFT kam hota hai. Prefix mein ek token bhi badla (timestamp, reordered tools) toh uske baad ka cache bekaar. Isliye stable content aage, badalne wala end mein.
:::

::: card
@q LLM hallucinate kyun karta hai?
@a Model plausible next tokens generate karta hai, facts lookup nahi karta: strong signal na ho tab bhi sahi shape ka fluent jawab ban jaata hai. Training aur evaluation aksar sirf accuracy reward karte hain, toh guess karna "pata nahi" se zyada score deta hai, aur model guess karna seekhta hai. Context mein jawab na ho ya galat ho tab bhi model kuch bana deta hai. Model ki fluency ki confidence sach ki confidence nahi hai.
:::

::: card
@q LLM output ko untrusted input kyun maante hain?
@a Output plausibility se bana hai, hallucinate ho sakta hai, aur prompt injection se attacker use control kar sakta hai (user message ya retrieved document ke andar instruction). Isliye use seedha SQL, shell, HTML ya eval mein nahi daalte: schema validation, escaping, allow-lists, parameterised queries, least-privilege credentials aur risky actions pe human approval. OWASP LLM Top 10 mein ye Improper Output Handling hai.
:::

::: card
@q Ek LLM request ka cost aur latency back-of-the-envelope kaise estimate karoge?
@a Pehle tokens gino: system + history + retrieved context + question = input, aur expected output. Cost = input × input price + output × output price (per million). Latency = overhead + input / prefill speed (TTFT) + output / decode speed. Phir scale karo: requests per day × cost per request. Saath mein dekho kaunsa hissa bada hai (aksar history ya retrieved chunks), wahi pehla optimisation target hai.
:::

::: quiz
@q Ek request ka input 95,000 tokens hai aur `max_tokens` 10,000 hai. Model ka context window 100,000 tokens hai. Kya hoga?
@options
- Request chal jaayegi, kyunki input window se chhota hai
- Request reject hogi ya output jaldi kategi, kyunki input + output window share karte hain
- Model input ke pehle 5,000 tokens apne aap chhod dega aur poora output dega
- `max_tokens` window mein count nahi hota, sirf billing mein
@answer 2
@explain Output tokens bhi context window mein aate hain: 95,000 + 10,000 > 100,000. Input akela fit hona kaafi nahi. Model khud input nahi chhodta (ye app ka kaam hai), aur max_tokens billing ke alawa window ka hissa bhi hai.
:::

::: quiz
@q BPE tokenizer ko kabhi na dekha gaya word "Zorblax" mila. Byte-level BPE kya karega?
@options
- Ek special UNKNOWN token dega
- Error throw karega
- Word ko known chhote pieces (worst case bytes) mein tod dega
- Word ko sabse milte-julte known word se badal dega
@answer 3
@explain Byte-level BPE ki base vocabulary saare 256 bytes hain, toh koi bhi text encode ho jaata hai: unseen word known subword pieces ya bytes mein toot-ta hai, bas zyada tokens lagte hain. UNKNOWN token purane word-level tokenizers ki problem thi, aur tokenizer words ko replace nahi karta.
:::

::: quiz
@q Same sentence ko English aur Devanagari Hindi mein bhejne pe Hindi version aksar zyada tokens kyun leta hai?
@options
- Hindi sentences hamesha zyada words ke hote hain
- Model Hindi ko pehle English mein translate karta hai
- Devanagari UTF-8 mein zyada bytes leta hai aur tokenizer ne us script ke kam merges seekhe hain
- Non-English text pe API double charge karti hai
@answer 3
@explain Devanagari character UTF-8 mein 3 bytes ka hai, aur English-heavy training data se bani vocabulary mein us script ke bade chunks kam hain, toh text zyada pieces mein toot-ta hai. Word count se ya hidden translation se iska lena-dena nahi, aur price per token same hai, bas tokens zyada hain.
:::

::: quiz
@q Logits `[2.0, 1.0, 1.0]` hain. Agar har logit mein 5 jod do (`[7.0, 6.0, 6.0]`), softmax probabilities ka kya hoga?
@options
- Pehle token ki probability badh jaayegi
- Probabilities bilkul same rahengi
- Saari probabilities barabar ho jaayengi
- Sum 1 se zyada ho jaayega
@answer 2
@explain Softmax shift-invariant hai: `exp(z + c) / sum exp(z_j + c)` mein `exp(c)` cancel ho jaata hai. Isi wajah se implementation max subtract karke overflow se bachta hai. Sum hamesha 1 rehta hai; logits ko divide karna (temperature) distribution badalta hai, jodna nahi.
:::

::: quiz
@q Attention mein scores ko `sqrt(d)` se kyun divide karte hain?
@options
- Taaki weights ka sum 1 ho jaaye
- Taaki bade `d` pe dot products itne bade na hon ki softmax ek hi token pe saturate ho jaaye
- Taaki future tokens mask ho jaayein
- Taaki values ka size chhota ho jaaye
@answer 2
@explain Dimension badhne pe dot products ka spread badhta hai; bina scaling ke softmax lagbhag one-hot ho jaata aur training ke gradients kharab hote. Sum 1 softmax karta hai, masking causal mask karta hai, aur values pe scaling nahi lagti.
:::

::: quiz
@q Ek LLM endpoint pe TTFT 3 s hai, phir tokens tezi se aate hain. Sabse likely wajah kya hai?
@options
- Decode phase slow hai
- Bada input prompt (lamba prefill) ya server pe queueing
- Output tokens bahut zyada hain
- Client ka JSON parser slow hai
@answer 2
@explain TTFT = queue/network + prefill, aur prefill input length ke saath badhta hai. Decode speed aur output length total time badhate hain, TTFT nahi, aur yahan tokens aane ke baad tez hain. Client parsing itna bada delay nahi deta.
:::

::: quiz
@q Model ke 32 layers, 32 query heads, 8 KV heads, head dim 128 hain, KV cache fp16 (2 bytes) mein. Ek token ka KV cache kitna hai?
@options
- 512 KiB
- 128 KiB
- 64 KiB
- 32 KiB
@answer 2
@explain 2 (K aur V) × 32 layers × 8 KV heads × 128 × 2 bytes = 131,072 bytes = 128 KiB. 512 KiB tab hota jab 32 KV heads hote (MHA). Formula mein query heads nahi, KV heads ginte hain.
:::

::: quiz
@q Chat app mein har turn pe billed input tokens badhte kyun jaate hain, jabki user ka har message chhota hai?
@options
- Model har turn pe khud apni memory badhata hai
- API stateless hai, toh app har turn pe poori history dobara bhejti hai
- Provider purane messages ka extra storage charge karta hai
- Tokenizer lambi conversation mein words ko zyada pieces mein todta hai
@answer 2
@explain Model ko pichhli request yaad nahi; app system prompt + saari history + naya message har baar bhejti hai, toh input har turn badhta hai. Koi hidden memory ya storage charge nahi hai, aur tokenizer ka behaviour conversation length se nahi badalta. Isi cost ko prompt caching aur history trimming kam karte hain.
:::

::: quiz
@q "Why language models hallucinate" ke argument ke mutabik, sirf accuracy wala benchmark model ko kya sikhata hai?
@options
- Unsure hone pe "I don't know" bolna
- Unsure hone pe bhi guess karna, kyunki abstain karne ka score 0 hai aur guess kabhi-kabhi sahi hota hai
- Chhote jawab dena
- Sirf context se jawab dena
@answer 2
@explain Accuracy-only scoring mein galat guess aur "pata nahi" dono 0 dete hain, toh guess karna expected score badhata hai. Paper ka suggested fix confident errors ko abstention se zyada penalise karna hai. Baaki options scoring ka result nahi hain.
:::

::: quiz
@q App LLM se SQL generate karwa ke seedha production DB pe chalata hai. Sabse sahi design change kya hai?
@options
- Prompt mein likh do "kabhi DROP mat karna"
- Temperature 0 kar do taaki output safe ho
- Output ko untrusted maano: read-only least-privilege user, allow-listed ya parameterised queries, validation, risky actions pe approval
- Bada model use karo, woh galat SQL nahi likhta
@answer 3
@explain LLM output untrusted input hai: hallucination aur prompt injection dono se khatarnak query ban sakti hai. Prompt ki instruction todi ja sakti hai, temperature 0 safety ya determinism nahi deta, aur bada model bhi galti karta hai. Defence system design mein hoti hai: privileges, validation, approvals.
:::
