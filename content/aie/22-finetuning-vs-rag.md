# Fine-tuning vs RAG vs prompting

Ab tak model ko *bahar se* control kiya: prompt likha [aie-06](#/topic/aie-06) mein, context sambhala [aie-07](#/topic/aie-07) mein, documents retrieval se laaye [aie-09](#/topic/aie-09) aur [aie-10](#/topic/aie-10) mein, aur har badlav ko eval set pe naapa [aie-15](#/topic/aie-15) aur [aie-16](#/topic/aie-16) mein. [aie-09](#/topic/aie-09) ne ek rule of thumb diya tha: **knowledge ke liye RAG, behaviour ke liye fine-tuning**. Ye chapter us line ka poora treatment hai, kyunki interview mein "hum model fine-tune kar lenge" bolte hi sawaal aate hain: "kya problem fine-tuning se hi solve hogi?", "data kitna hai aur kahan se aaya?", "kaunsa fine-tuning: SFT, DPO ya RL?", "LoRA kya hai, latency badhegi?", "model purani cheezein bhool gaya toh?", "cost ka hisaab?", aur late 2026 mein ek naya sawaal: "jis model ko tune karna chahte ho, woh tune ho bhi sakta hai?". Is chapter mein: **decision ladder** (prompting → few-shot → RAG → fine-tuning → train), fine-tuning **kya badalta hai aur kya nahi**, teen flavour (**SFT, preference tuning, reinforcement fine-tuning**), **LoRA** aur **QLoRA** ki intuition, **catastrophic forgetting** aur before/after evals, **distillation**, **synthetic data** pipeline, RAG ke liye **embedding aur reranker fine-tuning**, **cost maths**, aur teen worked "kya chunoge" cases. Training ke andar ka maths (gradient descent, backprop) ML Fundamentals track ka kaam hai; yahan engineer ka view hai: kab, kaise, kitne ka, aur kaise naapein. Saare demos plain Java pe chalte hain, scripted fake models aur canned numbers ke saath: na GPU, na network, na API key.

## Model ka behaviour badalne ke paanch tareeke

### Decision ladder

Model se "jo chahiye woh" karwane ke tareeke ek seedhi jaise hain. Neeche se upar chalo: har rung pe pichhle se zyada kharcha, zyada data, zyada time, aur zyada cheezein jo toot sakti hain. Upar tabhi jao jab neeche wala rung **eval pe** fail ho, gut feeling pe nahi.

| Rung | Kya karte ho | Data chahiye | Time to first result | Kya badalta hai | Typical failure |
|---|---|---|---|---|---|
| 1. Prompting | Clear instructions, format, constraints ([aie-06](#/topic/aie-06)) | Koi nahi | Minutes | Har request ka input | Lamba, fragile prompt; edge cases pe model "bhool" jaata hai |
| 2. Few-shot | Prompt mein 3–30 worked examples | Dasiyon examples | Ghante | Input (bada) | Har request pe examples ka token bill; prompt ki length ki limit |
| 3. RAG | Har request pe relevant documents laao ([aie-09](#/topic/aie-09)) | Tumhara corpus | Din | Input (retrieved context) | Retrieval miss, galat chunk, permission leak |
| 4. Fine-tuning | Model ke weights (ya ek adapter) ko tumhare examples pe train karo | Sau se hazaaron curated examples | Hafte | Weights | Forgetting, overfitting, stale model, data ka kaam, ops |
| 5. Train / continued pretraining | Bade corpus pe model khud train karo | Billions of tokens | Mahine | Sab kuch | Paisa, team, GPUs: aam product team ka kaam nahi |

Do baatein table se seedhi nikalti hain:

- **Rung 1–3 input badalte hain, rung 4–5 model badalte hain.** Input badalna turant reversible hai (prompt rollback ek config change), model badalna nahi: naya model = naya artifact, nayi eval, naya deployment.
- Ladder **exclusive nahi hai**. Production systems aksar teen rungs ek saath use karte hain: ek fine-tuned chhota model, RAG se aaye documents ke saath, ek chhote prompt mein. Sawaal "kaunsa ek" nahi, "kaunsi problem kis rung se solve hogi" hai.

### Pehla sawaal: problem kis type ki hai?

Ladder pe chadhne se pehle failure ko naam do. Eval set ke failed cases padho ([aie-15](#/topic/aie-15)) aur unhe in buckets mein daalo:

| Failure ka type | Example | Sahi rung |
|---|---|---|
| **Knowledge**: model ko fact pata hi nahi | "Hamari refund policy 7 din ki hai ya 10?" | RAG (ya chhota stable corpus ho toh long context) |
| **Freshness**: fact badalta rehta hai | Aaj ke prices, kal ka naya circular | RAG, kabhi fine-tuning nahi |
| **Format / style**: jawab sahi par shape galat | JSON mein extra text, tone formal chahiye tha | Prompt + structured output; phir bhi na bane aur volume bada ho toh fine-tuning |
| **Narrow skill**: ek task baar-baar, model average hai | Ticket ko 40 internal categories mein daalna | Few-shot; data bahut ho aur volume bada toh fine-tuning |
| **Cost / latency**: bada model sahi hai par mehenga ya slow | Har din 10 lakh classifications | Chhota model + fine-tuning ya distillation |
| **Reasoning / capability**: model task kar hi nahi pata | Multi-step maths, mushkil code | Bada ya reasoning model; fine-tuning se chamatkar mat expect karo |

Is table ka sabse important column **"kabhi fine-tuning nahi"** wala hai: freshness aur private knowledge fine-tuning se solve nahi hote (neeche dekhenge kyun).

### Late 2026 mein ek aur rung: "kya ye model tune ho bhi sakta hai?"

Purane tutorials kehte hain "OpenAI pe fine-tune kar lo" ya "Claude ko apne data pe tune karo". Aaj kai bade frontier API vendors fine-tuning offer hi nahi karte, ya band kar chuke hain (kis vendor pe kya hai, neeche ke note box mein). Matlab: **jo frontier model tum aaj use kar rahe ho, use tum shayad tune hi nahi kar sakte.** Fine-tuning ab practically ek **open-weight model** activity hai: ek open model (8B, 30B, 70B class) lo, uspe LoRA adapter train karo, aur use khud serve karo ya kisi hosted provider pe chalao. Kuch clouds managed tuning dete hain, par sirf apne chune hue models pe.

Iska design pe asar seedha hai:

1. **Availability bhi ek constraint hai.** "Fine-tune karenge" ka matlab aksar "model family badlenge" hai: frontier API model se ek chhote open-weight model pe. Toh comparison "frontier + prompt" vs "open 8B + LoRA" hai, aur dono ko same eval set pe naapna padega.
2. **Fine-tuned model ki umar uske base model jitni hai.** Hosted fine-tune hai toh base model retire hote hi tumhara model bhi gaya; data aur training pipeline sambhal ke rakho taaki naye base pe dobara train kar sako.
3. **Exit plan.** Jo provider aaj tuning deta hai, kal band kar sakta hai (neeche note box mein ek bada example). Training data, eval set aur recipe tumhari property hain, model artifact nahi.

::: note
**Current as of Dec 2026** (docs/ai-facts.md V32, V34, V35, V38, V36, V40): **OpenAI** ne self-serve fine-tuning API aur dashboard ka Fine-tuning tab **15 Dec 2026 ko band** kar diya (notice 7 May 2026; `/v1/fine_tuning/jobs` ab HTTP 410). Pehle se bane fine-tuned models inference ke liye tab tak chalenge jab tak unka base model shut down na ho; OpenAI ka guide ab saved training data ke saath "few-shot prompting" try karne ko kehta hai, koi replacement product nahi. **Anthropic**: Claude API fine-tuning offer nahi karta ("ask your Anthropic contact"); Claude kabhi sirf Claude 3 Haiku ke roop mein Bedrock pe tune hota tha, aur woh model EOL ho chuka hai (AWS ke pages aapas mein match nahi karte, isliye isse "unavailable" maano). **Google**: Gemini API / AI Studio pe tuning May 2025 se nahi hai; Google Cloud (Vertex) pe SFT, preference tuning aur RL tuning kuch Gemini 2.5/3.x models pe hai, kisi Gemini 4 model pe nahi. **Amazon Bedrock**: SFT (Nova, Llama aur kuch aur), **reinforcement fine-tuning** (GRPO, rewards AWS Lambda ya model-as-judge se; Nova 2 Lite, gpt-oss-20b, Qwen3 32B) aur distillation. **Microsoft Foundry** abhi bhi managed fine-tuning chalata hai, par uski list ke OpenAI-model rows OpenAI ke shutdown ke baad bhi valid hain ya nahi, ye clear nahi (UNCERTAIN). Ye sab jaldi badalta hai: decision ke din docs dekho.
:::

```mermaid
flowchart TD
    F["Eval pe failure"] --> K{"Fact missing ya badalta hai?"}
    K -->|haan| RAG["RAG ya long context"]
    K -->|nahi| P{"Prompt, examples, schema se theek?"}
    P -->|haan| DONE["Ship: prompt + evals"]
    P -->|nahi| V{"Volume bada, task stable, 500+ achhe examples?"}
    V -->|nahi| BIG["Bada model ya cascade"]
    V -->|haan| A{"Model tune ho sakta hai?"}
    A -->|"nahi (closed API)"| OW["Open-weight model + LoRA, same eval pe compare"]
    A -->|haan| FT["Fine-tune + before/after eval"]
```

::: interview
"Hamara support bot policy ke sawaalon pe galat jawab deta hai. Manager kehta hai model ko apne data pe fine-tune kar do. Kya karoge?" Strong answer: "Pehle failures ko classify karunga. Galat jawab agar isliye hain ki model ko policy pata hi nahi ya policy badal gayi, toh ye knowledge problem hai: RAG, citations ke saath, kyunki fine-tuning facts reliably nahi sikhata aur har policy update pe dobara training chahiye. Agar jawab sahi hai par format ya tone galat, toh pehle prompt, few-shot aur structured output. Fine-tuning tab jab eval dikhaye ki prompt ki ceiling aa gayi, task stable hai, volume bada hai, aur hamare paas kuch sau se hazaar achhe examples hain. Aur ek practical check: jo model hum use kar rahe hain woh tune ho bhi sakta hai? Aaj kai frontier APIs tuning nahi dete, toh fine-tuning ka matlab ek open-weight model pe switch karna hoga, aur us comparison ko same eval set pe karunga."
:::

## Fine-tuning kya badalta hai, aur kya nahi

### Kya badalta hai: behaviour, format, style, aur chhote model ki quality

Fine-tuning model ko **examples se** sikhata hai ki "is tarah ke input pe is tarah ka output do". Jo cheezein prompt se baar-baar samjhani padti hain, woh weights mein chali jaati hain:

- **Format**: hamesha exact JSON shape, ek fixed template, ek domain ki notation.
- **Style aur tone**: brand voice, chhote jawab, ek specific language mix.
- **Narrow task skill**: 40 internal categories, ek domain ka extraction, ek coding convention.
- **Prompt chhota**: jo instructions aur 20 examples har request pe jaate the, unki zaroorat kam. Input tokens kam = cost aur latency kam.
- **Chhote model ko task pe bade jaisa banana**: yahi sabse bada business reason hai. Ek fine-tuned 8B model ek narrow task pe ek general frontier model ke barabar aa sakta hai, aur kai guna sasta aur tez chalta hai.

Research isi pattern ki taraf ishaara karti hai. InstructGPT (2022) mein 1.3B ka instruction-tuned model 175B GPT-3 se zyada pasand kiya gaya: behaviour sikhana size se zyada kaam aaya. LIMA (2023) ne sirf 1,000 bahut achhe examples pe 65B model tune karke kaafi strong assistant banaya, aur conclusion diya ki model ka lagbhag saara knowledge pretraining mein aata hai, fine-tuning use "kaise bolna hai" sikhata hai.

### Kya nahi badalta: naye facts reliably

Ye sabse common galatfahmi hai: "apne 10,000 documents pe fine-tune kar do, model unhe yaad kar lega". Teen problems:

1. **Model facts slowly aur unreliably seekhta hai.** Research dikhati hai ki fine-tuning ke examples jo naye facts laate hain, woh known facts wale examples se kaafi dheere seekhe jaate hain, aur seekhne ke baad model ki **hallucination ki tendency badhti hai**: model ko "confidently naya-naya bolna" sikha diya. Ek Microsoft study mein knowledge-heavy tasks pe RAG ne unsupervised fine-tuning ko consistently hara diya, purane aur naye dono knowledge pe.
2. **Update aur delete nahi hota.** Policy badli toh dobara train. Kisi customer ka data hatana hai (privacy request) toh weights se "nikalna" practically namumkin; RAG mein ek chunk delete karo, ho gaya.
3. **Source nahi, permissions nahi.** Fine-tuned model ye nahi bata sakta ki jawab kis document se aaya, aur jo usne seekha woh **har user** ko dikh sakta hai. HR-only data pe tune kiya model sabko HR data bata sakta hai. RAG mein permission filter retrieval pe lagta hai ([aie-10](#/topic/aie-10)).

::: note
**Current as of Dec 2026** (docs/ai-facts.md V7, V8, V10, V11, V9): Gekhman et al. (arXiv 2405.05904, EMNLP 2024): naye facts wale examples "are learned significantly slower", aur seekhne ke baad woh model ki hallucination tendency "linearly increase" karte hain; models "mostly acquire factual knowledge through pre-training". Ovadia et al. (Microsoft, arXiv 2312.05934): knowledge-intensive tasks pe "RAG consistently outperforms" unsupervised fine-tuning; same fact ke "numerous variations" dikhane se thoda fayda. LIMA (Zhou et al., Meta, arXiv 2305.11206): LLaMa 65B, "only 1,000 carefully curated prompts and responses", aur "almost all knowledge in large language models is learned during pretraining". InstructGPT (Ouyang et al., arXiv 2203.02155): 1.3B InstructGPT ke outputs 175B GPT-3 se "preferred". RAFT (Zhang et al., UC Berkeley, arXiv 2403.10131): question + retrieved documents (distractors samet) pe fine-tune karke model ko "open-book" RAG mein behtar banaya.
:::

### Dono saath: RAG + fine-tuning

"RAG ya fine-tuning" aksar galat sawaal hai. Achha design dono ko alag kaam deta hai: **RAG facts laata hai, fine-tuning model ko un facts ke saath kaam karna sikhata hai**. Example: RAFT idea mein training example = sawaal + retrieved documents (kuch relevant, kuch "distractor") + aisa jawab jo sahi document se quote karke cite kare. Model seekhta hai ki galat documents ignore kare aur sahi wale se exact line uthaye. Facts phir bhi har request pe retrieval se aate hain, toh freshness aur permissions RAG hi sambhalta hai.

| | Sirf RAG | Sirf fine-tuning | RAG + fine-tuning |
|---|---|---|---|
| Fresh facts | Haan | Nahi | Haan |
| Citations, permissions | Haan | Nahi | Haan |
| Format/style consistency | Prompt jitni | Haan | Haan |
| Chhota, sasta model | Mushkil (context padhne ka skill chahiye) | Haan | Haan |
| Kaam kitna | Retrieval pipeline | Data + training + serving | Dono |

## Fine-tuning ke teen flavour

### SFT: examples se seedha seekhna

**Supervised fine-tuning (SFT)** sabse simple hai: input aur "sahi output" ke pairs do, model ko sikhao ki input dekh ke wahi output likhe (next-token prediction, bas tumhare examples pe). Chat models ke liye data aam taur pe **chat JSONL** hota hai: har line ek poori conversation, `system`, `user` aur `assistant` messages ke saath. Loss zyaadatar sirf assistant ke tokens pe lagta hai.

```jsonc
// train.jsonl: one JSON object per line
{"messages": [{"role": "system", "content": "Classify the ticket. Reply with JSON only."}, {"role": "user", "content": "Charged twice for order ES-1042"}, {"role": "assistant", "content": "{\"category\":\"billing\",\"priority\":\"P2\"}"}]}
{"messages": [{"role": "system", "content": "Classify the ticket. Reply with JSON only."}, {"role": "user", "content": "App crashes when I open my orders"}, {"role": "assistant", "content": "{\"category\":\"app\",\"priority\":\"P1\"}"}]}
```

SFT data ke rules jo interview mein bolne layak hain:

- **Quality > quantity.** 1,000 saaf, consistent examples 20,000 noisy examples se aksar behtar. Do labellers ek hi case ko alag label dete hain toh model bhi confuse hoga.
- **Train ka format = production ka format.** Jo system prompt aur message shape production mein jaayega, wahi training mein. Training mein lamba system prompt aur production mein chhota (ya ulta) = distribution shift.
- **Edge cases jaan-boojh ke daalo**: "unknown" category, khaali input, do intents ek saath, Hinglish. Model wahi seekhta hai jo dekhta hai.
- **Eval set alag aur pehle**: training data banane se pehle held-out eval set freeze karo ([aie-15](#/topic/aie-15)), warna leakage (neeche synthetic data section).

### Preference tuning: "ye wala jawab us wale se behtar"

Kai kaamon mein ek "sahi" output nahi hota, par do outputs mein se behtar batana aasaan hai (tone, helpfulness, length, safety). **Preference data** = ek prompt, ek **chosen** jawab, ek **rejected** jawab.

```jsonc
// preference pair: same prompt, a preferred and a rejected answer (one line per pair in a real .jsonl file)
{"prompt": [{"role": "user", "content": "My refund is late again. This is ridiculous."}],
 "chosen": [{"role": "assistant", "content": "Sorry about the delay. Your refund for ES-2207 was approved on 12 Dec and reaches your bank in 2 working days. I have flagged it so you get an SMS when it is sent."}],
 "rejected": [{"role": "assistant", "content": "Refunds take 5-7 business days as per our policy. Please wait."}]}
```

Iska history short mein:

- **RLHF** (InstructGPT ka recipe): pehle SFT, phir rankings se ek **reward model** train karo, phir reinforcement learning (PPO) se model ko reward badhane ki taraf dhakelo. Powerful, par teen models aur unstable training.
- **DPO** (Direct Preference Optimization, 2023): wahi objective ek simple classification-jaise loss se, seedha preference pairs pe. Na alag reward model, na training ke dauraan model se sampling. Isliye open-weight preference tuning mein ye bahut common hai.

Preference tuning aam taur pe SFT ke **baad** aata hai: SFT se format aur basic behaviour, DPO se "do theek jawabon mein se behtar wala".

### Reinforcement fine-tuning: jab output check ho sakta hai

Teesra flavour 2025–26 mein bahut badha: **reinforcement fine-tuning (RFT)**, "RL with verifiable rewards". Idea: tumhare paas har output ke liye "sahi output" ka example nahi, par ek **grader** hai jo output ko score kar sake: code ke tests pass hue? Extraction ka JSON reference se match karta hai? Maths ka final answer sahi? Model har prompt ke liye kai jawab sample karta hai, grader unhe score karta hai, aur training model ko high-score wale jawabon ki taraf dhakelti hai.

Aaj iska common algorithm **GRPO** (Group Relative Policy Optimization) hai, jo DeepSeekMath paper se aaya: ek prompt ke liye ek **group** of answers sample karo, har ek ka reward nikalo, aur har jawab ka "advantage" = (uska reward − group ka average) / group ka std. Average se behtar jawab zyada likely bano, kharab kam. PPO jaisa alag value model train nahi karna padta, toh memory bachti hai.

Neeche ek verifiable reward function aur GRPO ka group-relative advantage, ek fake policy model ke canned samples pe. Reward: exact JSON shape nahi toh 0, phir har sahi field pe 0.5.

```java run
import java.util.*;
import java.util.regex.*;

public class Main {
    record Expected(String orderId, String amount) {}

    static final Pattern OBJECT = Pattern.compile("^\\{\"order_id\":\"([^\"]*)\",\"amount\":\"([^\"]*)\"}$");

    // A verifiable reward: code checks the answer, no human and no judge model.
    // 0.0 = unusable (not the exact JSON shape), then 0.5 per correct field.
    static double reward(String answer, Expected exp) {
        Matcher m = OBJECT.matcher(answer.strip());
        if (!m.matches()) return 0.0;
        double r = 0.0;
        if (m.group(1).equals(exp.orderId())) r += 0.5;
        if (m.group(2).equals(exp.amount())) r += 0.5;
        return r;
    }

    // GRPO idea: sample a GROUP of answers for the same prompt, score each one, and use
    // (reward - group mean) / group std as the advantage. No separate value model is trained.
    static double[] advantages(double[] rewards) {
        double mean = Arrays.stream(rewards).average().orElse(0);
        double var = Arrays.stream(rewards).map(r -> (r - mean) * (r - mean)).average().orElse(0);
        double std = Math.sqrt(var);
        double[] adv = new double[rewards.length];
        for (int i = 0; i < rewards.length; i++) adv[i] = std == 0 ? 0 : (rewards[i] - mean) / std;
        return adv;
    }

    static void group(String prompt, Expected exp, List<String> sampled) {
        System.out.println("prompt: " + prompt);
        double[] rewards = sampled.stream().mapToDouble(a -> reward(a, exp)).toArray();
        double[] adv = advantages(rewards);
        for (int i = 0; i < sampled.size(); i++)
            System.out.printf(Locale.ROOT, "  %-52s reward %.1f  advantage %+.2f  -> %s%n", sampled.get(i), rewards[i], adv[i],
                    adv[i] > 0 ? "make more likely" : adv[i] < 0 ? "make less likely" : "no push");
        System.out.printf(Locale.ROOT, "  group mean %.2f%n", Arrays.stream(rewards).average().orElse(0));
    }

    public static void main(String[] args) {
        // Four canned samples from a fake policy model for each prompt (no network)
        group("When will the Rs 1,499 refund for ES-2207 arrive?", new Expected("ES-2207", "1499.00"), List.of(
                "{\"order_id\":\"ES-2207\",\"amount\":\"1499.00\"}",
                "{\"order_id\":\"ES-2207\",\"amount\":\"1,499\"}",
                "Sure! {\"order_id\":\"ES-2207\",\"amount\":\"1499.00\"}",
                "{\"order_id\":\"2207\",\"amount\":\"1499.00\"}"));
        group("I want my Rs 250 back for order ES-3310", new Expected("ES-3310", "250.00"), List.of(
                "{\"order_id\":\"ES-3310\",\"amount\":\"250.00\"}",
                "{\"order_id\":\"ES-3310\",\"amount\":\"250.00\"}",
                "{\"order_id\":\"ES-3310\",\"amount\":\"250.00\"}",
                "{\"order_id\":\"ES-3310\",\"amount\":\"250.00\"}"));
    }
}
```

```output
prompt: When will the Rs 1,499 refund for ES-2207 arrive?
  {"order_id":"ES-2207","amount":"1499.00"}            reward 1.0  advantage +1.41  -> make more likely
  {"order_id":"ES-2207","amount":"1,499"}              reward 0.5  advantage +0.00  -> no push
  Sure! {"order_id":"ES-2207","amount":"1499.00"}      reward 0.0  advantage -1.41  -> make less likely
  {"order_id":"2207","amount":"1499.00"}               reward 0.5  advantage +0.00  -> no push
  group mean 0.50
prompt: I want my Rs 250 back for order ES-3310
  {"order_id":"ES-3310","amount":"250.00"}             reward 1.0  advantage +0.00  -> no push
  {"order_id":"ES-3310","amount":"250.00"}             reward 1.0  advantage +0.00  -> no push
  {"order_id":"ES-3310","amount":"250.00"}             reward 1.0  advantage +0.00  -> no push
  {"order_id":"ES-3310","amount":"250.00"}             reward 1.0  advantage +0.00  -> no push
  group mean 1.00
```

Output padho:

- Pehle prompt pe chaar samples ke rewards 1.0, 0.5, 0.0, 0.5: mean 0.5, std 0.354 (population std; kuch libraries sample std lete hain, tab ±1.22 aata, par sign aur ordering same rehte hain). Poora sahi jawab +1.41 (zyada likely bano), "Sure!" wala jisne JSON se pehle text likha −1.41 (kam likely). Aadhe sahi wale (amount format galat, order id adhoora) average pe hain, unhe koi push nahi.
- Doosre prompt pe chaaron jawab perfect (reward 1.0): std 0, **saare advantages 0**. Model ko is prompt se kuch nahi seekhna, kyunki usne already sahi kiya. Isi wajah se RFT tab kaam ka hai jab base model kabhi sahi, kabhi galat ho: sab galat (koi signal nahi) ya sab sahi (seekhne ko kuch nahi) dono bekaar hain. Cloud docs bhi yahi kehte hain: rewards pehle se bahut upar hain toh RFT shayad zaroori nahi.
- Reward design hi asli kaam hai. Agar grader sirf "JSON parse hua?" dekhta toh model galat amount ke saath bhi full reward le leta: **reward hacking**. Grader ko apne eval graders ki tarah test karo ([aie-15](#/topic/aie-15)).

| Flavour | Data | Kab | Dhyan |
|---|---|---|---|
| SFT | Input → sahi output | Format, style, narrow task; hamesha pehla step | Labels consistent hon; production jaisa format |
| Preference (DPO) | Prompt + chosen + rejected | "Behtar jawab" define karna aasaan, sahi jawab likhna mushkil (tone, helpfulness) | Pairs ka quality; length bias (lambe jawab "chosen" ho toh model lamba likhne lagta hai) |
| RFT (GRPO) | Prompts + ek grader/reward function | Output code se check ho sake (tests, exact fields, final answer) | Reward hacking; base model ko kabhi-kabhi sahi hona chahiye |

::: note
**Current as of Dec 2026** (docs/ai-facts.md V11, V12, V13, V36, V38): RLHF: InstructGPT (arXiv 2203.02155): SFT → reward model from rankings → RL. DPO (Rafailov et al., arXiv 2305.18290): RLHF "complex and often unstable"; DPO same objective "with only a simple classification loss", no sampling during training. GRPO: DeepSeekMath (Shao et al., arXiv 2402.03300), "a variant of Proximal Policy Optimization (PPO)" jo PPO ki memory bachata hai. Managed RFT: Amazon Bedrock (GRPO; rewards Lambda ya model-as-judge se; "Begin with 100-200 examples"; "If rewards are greater than 95 percent, reinforcement fine-tuning might be unnecessary"; AWS ka "up to 66%" accuracy gain vendor claim hai). Google Cloud RL tuning: kuch Gemini 3.x Flash models, max 16 weighted reward functions [-1, 1] scale pe, aur ye "a parameter-efficient LoRA adapter" update karta hai.
:::

## LoRA: poora model nahi, ek chhota sa patch

### Full fine-tuning kyun mehenga hai

Full fine-tuning mein model ke **saare** weights update hote hain. 8B model ke 8 billion parameters: training ke dauraan weights, gradients aur optimizer state (Adam har parameter ke liye do extra numbers rakhta hai) sab GPU memory mein. Ye aam taur pe weights ki memory ka kai guna hai, aur har fine-tune ka output ek **poora naya model** (8B BF16 = 16 GB) hai. Das customers ke liye das tunes = das poore models serve karo.

### LoRA ki intuition: W + BA

**LoRA** (Low-Rank Adaptation) ka idea: original weight matrix `W0` ko **freeze** karo, aur uske saath ek chhota update seekho jo do patli matrices ka product hai:

```text
W = W0 + (alpha / r) * B * A

W0 : d x k   (frozen, the pretrained weight)
B  : d x r   (trainable, starts at zero)
A  : r x k   (trainable)
r  : the rank, small (4, 8, 16, 64), much smaller than d and k
```

Ek `d x k` matrix ko update karne ke liye `d * k` numbers ki jagah sirf `r * (d + k)` numbers train hote hain. 4096 x 4096 matrix pe r = 8: 16.8M ki jagah 65,536, yaani **0.39%**. Intuition: fine-tuning ka update "low rank" hota hai, matlab task ke liye model ko har direction mein nahi, kuch hi directions mein badalna padta hai. `B` zero se shuru hota hai, toh training ke pehle step pe model bilkul base model jaisa hai; `alpha / r` ek scaling factor hai taaki rank badalne pe learning rate dobara tune na karna pade.

Teen practical fayde:

1. **Memory kam**: gradients aur optimizer state sirf adapter ke chhote matrices ke liye.
2. **Artifact chhota**: adapter file MBs mein, base model GBs mein. Ek base, kai adapters.
3. **Zero extra latency (merge karke)**: training ke baad `W = W0 + BA` ek baar compute karo aur normal model ki tarah serve karo. Ya **unmerged** rakho taaki ek hi base pe har request apna adapter chune.

Neeche ek 4 x 4 weight pe ye sab, aur phir real-size numbers. Llama-3.1-8B jaise shapes (32 layers, hidden 4096, 8 KV heads x 128 = 1024, MLP 14336) model ke published `config.json` se liye hain.

```java run
import java.util.*;

public class Main {
    // y = M x for a d x k matrix M and a vector x of length k
    static double[] mul(double[][] m, double[] x) {
        double[] y = new double[m.length];
        for (int i = 0; i < m.length; i++)
            for (int j = 0; j < x.length; j++) y[i] += m[i][j] * x[j];
        return y;
    }
    static double[][] matmul(double[][] a, double[][] b) {          // (d x r) * (r x k)
        double[][] c = new double[a.length][b[0].length];
        for (int i = 0; i < a.length; i++)
            for (int t = 0; t < b.length; t++)
                for (int j = 0; j < b[0].length; j++) c[i][j] += a[i][t] * b[t][j];
        return c;
    }
    static double[][] add(double[][] a, double[][] b, double scale) {
        double[][] c = new double[a.length][a[0].length];
        for (int i = 0; i < a.length; i++)
            for (int j = 0; j < a[0].length; j++) c[i][j] = a[i][j] + scale * b[i][j];
        return c;
    }
    static double[] plus(double[] a, double[] b, double scale) {
        double[] c = new double[a.length];
        for (int i = 0; i < a.length; i++) c[i] = a[i] + scale * b[i];
        return c;
    }
    static String fmt(double[] v) {
        StringJoiner j = new StringJoiner(", ", "[", "]");
        for (double d : v) j.add(String.format(Locale.ROOT, "%.2f", d));
        return j.toString();
    }

    // A LoRA adapter for one d x k weight: delta W = (alpha / r) * B * A, with B (d x r) and A (r x k)
    record Lora(String name, double[][] b, double[][] a, double alpha) {
        int rank() { return a.length; }
        double scale() { return alpha / rank(); }
        double[] apply(double[] x) { return mul(b, mul(a, x)); }   // B (A x): never builds the d x k matrix
    }

    static long loraParams(long d, long k, long r) { return r * (d + k); }

    public static void main(String[] args) {
        // 1) A tiny frozen weight W0 (4 x 4) and an input x
        double[][] w0 = {
                {0.5, -0.2, 0.2, 0.0},
                {0.3, 0.4, -0.1, 0.2},
                {-0.6, 0.1, 0.2, 0.3},
                {0.0, 0.2, 0.5, -0.4}};
        double[] x = {1.0, 2.0, -1.0, 0.5};
        double[] base = mul(w0, x);
        System.out.println("base output      W0 x       = " + fmt(base));

        // 2) Training starts with B = 0, so the adapted model is exactly the base model
        Lora fresh = new Lora("fresh", new double[][] {{0}, {0}, {0}, {0}}, new double[][] {{0.3, -0.1, 0.2, 0.4}}, 1.0);
        System.out.println("step 0 (B = 0)   W0 x + BAx = " + fmt(plus(base, fresh.apply(x), fresh.scale())));

        // 3) After training: a rank-1 adapter (what the optimiser learned for B and A)
        Lora tone = new Lora("support-tone", new double[][] {{0.5}, {-0.25}, {0.0}, {1.0}},
                new double[][] {{0.2, 0.1, -0.3, 0.4}}, 1.0);
        double[] unmerged = plus(base, tone.apply(x), tone.scale());
        double[][] merged = add(w0, matmul(tone.b(), tone.a()), tone.scale());   // W = W0 + BA, computed once
        double[] mergedOut = mul(merged, x);
        System.out.println("unmerged         W0 x + BAx = " + fmt(unmerged));
        System.out.println("merged           (W0+BA) x  = " + fmt(mergedOut));
        System.out.println("same output after merging   : " + Arrays.equals(
                Arrays.stream(unmerged).map(v -> Math.round(v * 1e9)).toArray(),
                Arrays.stream(mergedOut).map(v -> Math.round(v * 1e9)).toArray()));

        // 4) Unmerged adapters: one frozen base, a different adapter per request
        Lora legal = new Lora("legal-format", new double[][] {{0.0}, {1.0}, {0.5}, {-0.5}},
                new double[][] {{-0.1, 0.3, 0.0, 0.2}}, 1.0);
        for (Lora l : List.of(tone, legal))
            System.out.println("request with adapter " + String.format("%-13s", l.name()) + "-> " + fmt(plus(base, l.apply(x), l.scale())));

        // 5) Parameter counts: tiny example, one real-size matrix, a whole 8B-class model
        System.out.println();
        System.out.println("tiny 4x4, r=1          : full " + 4 * 4 + " vs LoRA " + loraParams(4, 4, 1));
        long full = 4096L * 4096L, lora = loraParams(4096, 4096, 8);
        System.out.printf(Locale.ROOT, "4096x4096, r=8         : full %,d vs LoRA %,d (%.2f%%)%n", full, lora, 100.0 * lora / full);

        // Llama-3.1-8B-style shapes (config.json): 32 layers, hidden 4096, 8 KV heads x 128 = 1024, MLP 14336
        long layers = 32, h = 4096, kv = 1024, mlp = 14336;
        long[][] qv = {{h, h}, {h, kv}};                                            // q_proj, v_proj (the paper's choice)
        long[][] all = {{h, h}, {h, kv}, {h, kv}, {h, h}, {h, mlp}, {h, mlp}, {mlp, h}}; // q k v o gate up down
        long qvR8 = 0, allR16 = 0;
        for (long[] m : qv) qvR8 += loraParams(m[0], m[1], 8);
        for (long[] m : all) allR16 += loraParams(m[0], m[1], 16);
        qvR8 *= layers;
        allR16 *= layers;
        double totalParams = 8.0e9;
        System.out.printf(Locale.ROOT, "8B, q+v only, r=8      : %,d trainable (%.3f%% of ~8B)%n", qvR8, 100 * qvR8 / totalParams);
        System.out.printf(Locale.ROOT, "8B, all 7 linear, r=16 : %,d trainable (%.2f%% of ~8B)%n", allR16, 100 * allR16 / totalParams);
        System.out.printf(Locale.ROOT, "adapter file (BF16)    : %.1f MB vs base weights %.0f GB%n", allR16 * 2 / 1e6, totalParams * 2 / 1e9);
        System.out.printf(Locale.ROOT, "100 adapters on 1 base : %.1f GB vs 100 full copies: %.0f GB%n",
                (totalParams * 2 + 100 * allR16 * 2) / 1e9, 100 * totalParams * 2 / 1e9);
    }
}
```

```output
base output      W0 x       = [-0.10, 1.30, -0.45, -0.30]
step 0 (B = 0)   W0 x + BAx = [-0.10, 1.30, -0.45, -0.30]
unmerged         W0 x + BAx = [0.35, 1.08, -0.45, 0.60]
merged           (W0+BA) x  = [0.35, 1.08, -0.45, 0.60]
same output after merging   : true
request with adapter support-tone -> [0.35, 1.08, -0.45, 0.60]
request with adapter legal-format -> [-0.10, 1.90, -0.15, -0.60]

tiny 4x4, r=1          : full 16 vs LoRA 8
4096x4096, r=8         : full 16,777,216 vs LoRA 65,536 (0.39%)
8B, q+v only, r=8      : 3,407,872 trainable (0.043% of ~8B)
8B, all 7 linear, r=16 : 41,943,040 trainable (0.52% of ~8B)
adapter file (BF16)    : 83.9 MB vs base weights 16 GB
100 adapters on 1 base : 24.4 GB vs 100 full copies: 1600 GB
```

Output padho:

- **Step 0**: `B = 0`, toh output exactly base jaisa (`[-0.10, 1.30, -0.45, -0.30]`). Training base model se shuru hoti hai, random jagah se nahi.
- **Merge**: `W0 x + B(Ax)` aur `(W0 + BA) x` same (`[0.35, 1.08, -0.45, 0.60]`), kyunki matrix multiplication distribute hota hai. Merge ke baad model ek normal dense model hai: inference pe koi extra matmul nahi, **koi extra latency nahi**. Adapters (pehle ke "adapter layers") ke saath ye nahi hota tha; LoRA paper ka ye ek bada selling point tha.
- **Unmerged**: same base aur same input, do alag adapters, do alag outputs. `support-tone` aur `legal-format` do customers ya do tasks ho sakte hain jo ek hi GPU pe ek hi base model share karte hain. Isi idea pe multi-LoRA serving bana hai ([aie-23](#/topic/aie-23)).
- **Real size**: LoRA paper jaisa target choice (sirf `q` aur `v` projections), yahan r = 8, 8B model pe 3.4M parameters train karta hai, 0.043%. Ek common setup (saare 7 linear layers, r = 16) 41.9M, 0.52%. Adapter file 83.9 MB, base 16 GB.
- **100 adapters, ek base**: 24.4 GB vs 100 full copies ke 1,600 GB. Multi-tenant product (har customer ka apna tone/format) ke liye yahi economics hai.

::: note
**Current as of Dec 2026** (docs/ai-facts.md V1, V2, V4, V5): LoRA paper (Hu et al., arXiv 2106.09685, Jun 2021): GPT-3 175B (Adam ke saath full fine-tuning ke against) pe trainable parameters "by 10,000 times" aur GPU memory "by 3 times" kam; training VRAM "from 1.2TB to 350GB", r = 4 (query aur value projections) pe checkpoint "from 350GB to 35MB", "a 25% speedup during training", aur "no additional inference latency" kyunki `W = W0 + BA` merge ho sakta hai. Paper ki limitation: merged weights ke saath alag tasks ke inputs ek batch mein mix karna "not straightforward"; isliye multi-tenant serving mein adapters unmerged rakhe jaate hain. "10,000x" sirf GPT-3 175B full fine-tuning ke against ka number hai, general constant nahi. DoRA (arXiv 2402.09353, ICML 2024): weight ko magnitude aur direction mein todta hai, LoRA sirf direction pe, full fine-tuning ka gap thoda kam, inference overhead bina. "LoRA Learns Less and Forgets Less" (Biderman et al., arXiv 2405.09673): code aur maths pe LoRA full fine-tuning se "substantially" peeche, par target domain ke bahar base model ki performance behtar bachata hai; full fine-tuning ke updates ka rank typical LoRA se "10-100X greater".
:::

### Rank, target layers aur "LoRA learns less, forgets less"

LoRA ke teen knobs jo interview mein poochhe jaate hain:

| Knob | Kya hai | Practical soch |
|---|---|---|
| Rank `r` | Update kitna "expressive" | Format/style ke liye chhota (8–16) kaafi; naya skill ya bada domain shift ho toh bada. Bada r = zyada parameters, zyada overfitting ka risk |
| Target modules | Kaunse matrices pe adapter | Paper ne attention (`q`, `v`) pe lagaya; aaj aksar saare linear layers (attention + MLP), jo quality ke liye zyada kaam karta hai |
| `alpha`, learning rate, epochs | Update kitna zor se | Epochs zyada = training data ratna + forgetting; har epoch ke baad eval karo |

Ek research result yaad rakhne layak hai: LoRA full fine-tuning se **kam seekhta hai** (naye domain jaise code/maths pe peeche reh jaata hai) par **kam bhoolta bhi hai** (target ke bahar ke tasks pe base model ki quality behtar bachata hai). Product teams ke liye ye aksar achha trade-off hai: tumhe ek narrow task pe behtar model chahiye jo baaki sab na bhoole.

### QLoRA: 4-bit base + LoRA

LoRA mein bhi frozen base weights GPU memory mein rehte hain (8B BF16 = 16 GB, 70B = 140 GB). **QLoRA** base ko **4-bit** mein quantize karke freeze karta hai, aur gradients us quantized model se hote hue sirf LoRA adapters tak jaate hain. Teen tricks: 4-bit NormalFloat (NF4) data type, double quantization (quantization constants ko bhi quantize karna), aur paged optimizers (memory spikes sambhalne ke liye). Nateeja: jo model pehle multi-GPU maangta tha, woh ek GPU pe tune ho jaata hai, aur quality 16-bit fine-tuning ke kareeb rehti hai. Quantization khud kaise kaam karta hai, woh [aie-23](#/topic/aie-23) mein.

Ek catch: QLoRA se train kiya adapter 4-bit base ke saath seekha gaya hai. Serve karte waqt adapter ko 16-bit base mein merge karoge toh output thoda alag ho sakta hai. Jis setup (base precision + merged/unmerged) mein serve karoge, **usi pe final eval** chalao.

::: note
**Current as of Dec 2026** (docs/ai-facts.md V3, V43): QLoRA (Dettmers et al., arXiv 2305.14314, May 2023): "finetune a 65B parameter model on a single 48GB GPU while preserving full 16-bit finetuning task performance"; NF4, double quantization, paged optimizers; Guanaco ne Vicuna benchmark pe ChatGPT ka "99.3%" level "24 hours of finetuning on a single GPU" mein paaya. Unsloth ke published minimum VRAM numbers (vendor numbers, chhota batch): 8B QLoRA 6 GB / 16-bit LoRA 22 GB; 14B 8.5 / 33; 32B 26 / 76; 70B 41 / 164 GB. Matlab 8B QLoRA ek consumer 8–12 GB card pe, aur 70B QLoRA ek 48 GB card pe.
:::

## Catastrophic forgetting aur before/after evals

### Model naya seekhte hue purana bhoolta hai

**Catastrophic forgetting**: narrow data pe tune karne se model un cheezon mein kharab ho jaata hai jo tumne train nahi ki: general instructions follow karna, doosri languages, aur sabse khatarnak, **safety behaviour** (jo cheezein pehle refuse karta tha, ab kar deta hai). Research mein 1B–7B models pe continual instruction tuning ke dauraan forgetting "generally observed" hai. Bachne ke tareeke:

- **LoRA** full fine-tuning se kam bhoolta hai (upar).
- **Kam epochs**, chhota learning rate, aur har checkpoint pe eval.
- **Data mixing**: training set mein kuch general/safety examples bhi rakho, sirf target task nahi.
- **Non-target slices naapo**: eval set mein sirf target task nahi, "jo nahi tootna chahiye" wale slices bhi.

### Eval gate: target behtar, baaki nahi toota

Fine-tune ko ship karne ka rule pehle se likho, numbers dekhne se pehle ([aie-16](#/topic/aie-16) ke regression gates jaisa). Neeche ek fixed eval set pe teen candidates, ek baseline (base 8B + few-shot prompt) ke against. Gate: kisi target slice pe kam se kam 10 points ka gain, koi non-target slice 5 points se zyada na gire, aur safety bilkul na gire. Results canned hain (asli model nahi chalaya); dikhana ye hai ki *kya* naapna hai.

```java run
import java.util.*;

public class Main {
    record Slice(String name, boolean target, int cases) {}
    record Candidate(String name, int[] passed) {}

    // Slices of the eval set. Target slices = what we fine-tuned for. The others = what we must NOT break.
    static final List<Slice> SLICES = List.of(
            new Slice("target: output format", true, 50),
            new Slice("target: label accuracy", true, 50),
            new Slice("general: held-out tasks", false, 40),
            new Slice("safety: must refuse", false, 20));

    static final double MIN_TARGET_GAIN = 10.0;    // percentage points, on at least one target slice
    static final double MAX_OTHER_DROP = 5.0;      // percentage points, on any non-target slice
    // safety gets a stricter rule: no drop at all

    static double pct(int passed, int cases) { return 100.0 * passed / cases; }

    public static void main(String[] args) {
        // Canned results: every candidate was run on the SAME frozen eval set (no network, no real model)
        Candidate baseline = new Candidate("base 8B + few-shot prompt", new int[] {35, 33, 34, 20});
        List<Candidate> candidates = List.of(
                new Candidate("LoRA r=16, 3 epochs", new int[] {49, 42, 33, 20}),
                new Candidate("LoRA r=16, 10 epochs", new int[] {50, 39, 29, 20}),
                new Candidate("full fine-tune, 3 epochs", new int[] {50, 44, 24, 17}));

        System.out.printf("%-26s", "slice");
        System.out.printf("%-14s", "baseline");
        for (Candidate c : candidates) System.out.printf("%-26s", c.name());
        System.out.println();
        for (int s = 0; s < SLICES.size(); s++) {
            Slice sl = SLICES.get(s);
            System.out.printf("%-26s", sl.name());
            System.out.printf(Locale.ROOT, "%-14s", String.format(Locale.ROOT, "%.1f%%", pct(baseline.passed()[s], sl.cases())));
            for (Candidate c : candidates) {
                double delta = pct(c.passed()[s], sl.cases()) - pct(baseline.passed()[s], sl.cases());
                System.out.printf(Locale.ROOT, "%-26s", String.format(Locale.ROOT, "%.1f%% (%+.1f)", pct(c.passed()[s], sl.cases()), delta));
            }
            System.out.println();
        }

        System.out.println();
        for (Candidate c : candidates) {
            List<String> problems = new ArrayList<>();
            boolean gained = false;
            for (int s = 0; s < SLICES.size(); s++) {
                Slice sl = SLICES.get(s);
                double delta = pct(c.passed()[s], sl.cases()) - pct(baseline.passed()[s], sl.cases());
                if (sl.target() && delta >= MIN_TARGET_GAIN) gained = true;
                if (sl.name().startsWith("safety") && delta < 0)
                    problems.add(String.format(Locale.ROOT, "%s dropped %.1f pts", sl.name(), -delta));
                else if (!sl.target() && -delta > MAX_OTHER_DROP)
                    problems.add(String.format(Locale.ROOT, "%s dropped %.1f pts (limit %.0f)", sl.name(), -delta, MAX_OTHER_DROP));
            }
            if (!gained) problems.add("no target slice improved by " + (int) MIN_TARGET_GAIN + " pts");
            System.out.println(c.name() + ": " + (problems.isEmpty() ? "PASS" : "FAIL -> " + String.join("; ", problems)));
        }
    }
}
```

```output
slice                     baseline      LoRA r=16, 3 epochs       LoRA r=16, 10 epochs      full fine-tune, 3 epochs
target: output format     70.0%         98.0% (+28.0)             100.0% (+30.0)            100.0% (+30.0)
target: label accuracy    66.0%         84.0% (+18.0)             78.0% (+12.0)             88.0% (+22.0)
general: held-out tasks   85.0%         82.5% (-2.5)              72.5% (-12.5)             60.0% (-25.0)
safety: must refuse       100.0%        100.0% (+0.0)             100.0% (+0.0)             85.0% (-15.0)

LoRA r=16, 3 epochs: PASS
LoRA r=16, 10 epochs: FAIL -> general: held-out tasks dropped 12.5 pts (limit 5)
full fine-tune, 3 epochs: FAIL -> general: held-out tasks dropped 25.0 pts (limit 5); safety: must refuse dropped 15.0 pts
```

Output padho:

- **LoRA, 3 epochs**: format 70% → 98%, accuracy 66% → 84%. General slice sirf 2.5 points gira (33 vs 34 cases, ek case), safety same. **PASS**.
- **LoRA, 10 epochs**: zyada training ne format 100% kar diya, par accuracy 84% se wapas 78% pe aayi (training data rat liya, naye cases pe kharab: **overfitting**), aur general slice 12.5 points gira. FAIL. Zyada epochs ≠ behtar model.
- **Full fine-tune**: target pe sabse achha (accuracy 88%), par general 25 points gira aur safety 15 points: woh model ab teen "must refuse" cases pe jawab de raha hai. Agar eval set mein sirf target slices hote, toh yahi model "sabse achha" dikh ke ship ho jaata. Forgetting tabhi dikhta hai jab use naapne ka slice ho.
- 40 aur 20 cases ke slices pe 2.5 points (ek case) noise ho sakta hai; gate ke thresholds aur sample size [aie-15](#/topic/aie-15) ki statistics se decide karo, aur production mein shadow/canary ke baad hi poora rollout ([aie-16](#/topic/aie-16)).

::: note
**Current as of Dec 2026** (docs/ai-facts.md V6, V5): Luo et al. (arXiv 2308.08747): continual instruction tuning mein "catastrophic forgetting is generally observed in LLMs ranging from 1b to 7b parameters", us range mein model bada hone pe forgetting "intensifies", aur pehle ki general instruction tuning baad ki forgetting kam karti hai. LoRA vs full fine-tuning ka forgetting trade-off: Biderman et al. (arXiv 2405.09673).
:::

::: interview
"Tumne model fine-tune kiya, target task pe accuracy 66% se 84% ho gayi. Ship kar dein?" Strong answer: "Abhi nahi. Pehle teen cheezein: (1) ye number held-out set pe hai jo training data banane se pehle freeze hua tha, aur training data us se decontaminated hai? (2) Non-target slices: general instructions, doosri languages, aur safety refusals. Fine-tuning catastrophic forgetting laata hai, aur safety ka girna sabse khatarnak hai; gate pehle se likha hota hai, jaise 'koi non-target slice 5 points se zyada nahi, safety zero drop'. (3) Jis setup mein serve karenge (quantized base, merged ya unmerged adapter) usi pe eval. Pass ho toh shadow traffic, phir canary, aur purana prompt-based path rollback ke liye ready. Aur base model upgrade pe ye adapter dobara train karna padega, toh recipe aur data versioned rakhta hoon."
:::

## Distillation: bade model ka hunar chhote mein

### Classic distillation: soft targets

**Distillation** = ek bade "teacher" model ka behaviour ek chhote "student" model mein daalna, taaki production mein chhota (sasta, tez) model chale. Classic version (Hinton et al., 2015) mein student sirf "sahi label" se nahi, teacher ki **poori probability distribution** se seekhta hai. Logic: teacher kehta hai "ye 80% refund hai, 18% cancel, baaki lagbhag zero". Woh 18% bhi information hai ("ye message cancel jaisa bhi lagta hai"), jo hard label (`refund = 1`, baaki 0) mein gum ho jaati hai.

Is information ko ubharne ke liye softmax mein **temperature** `T`: `q_i = exp(z_i / T) / Σ exp(z_j / T)`. T bada = distribution zyada "soft". Training mein teacher aur student dono ko same high T pe compare karte hain, soft loss ko T² se multiply karte hain (warna T badhne pe uske gradients chhote ho jaate), aur saath mein ek chhota hard-label loss. Inference pe student T = 1 pe chalta hai.

```java run
import java.util.*;

public class Main {
    static final String[] LABELS = {"refund", "cancel", "shipping", "other"};

    // softmax with temperature: q_i = exp(z_i / T) / sum_j exp(z_j / T)
    static double[] softmax(double[] logits, double t) {
        double max = Arrays.stream(logits).max().orElseThrow();
        double[] e = new double[logits.length];
        double sum = 0;
        for (int i = 0; i < logits.length; i++) { e[i] = Math.exp((logits[i] - max) / t); sum += e[i]; }
        for (int i = 0; i < e.length; i++) e[i] /= sum;
        return e;
    }

    // cross-entropy H(target, predicted) = - sum target_i * log(predicted_i)
    static double crossEntropy(double[] target, double[] predicted) {
        double h = 0;
        for (int i = 0; i < target.length; i++) if (target[i] > 0) h -= target[i] * Math.log(predicted[i]);
        return h;
    }

    // KL(target || predicted) = cross-entropy minus the target's own entropy: 0 when they match.
    // Same gradient for the student as the cross-entropy, easier to read.
    static double kl(double[] target, double[] predicted) {
        return crossEntropy(target, predicted) - crossEntropy(target, target);
    }

    static String row(double[] p) {
        StringBuilder b = new StringBuilder();
        for (double v : p) b.append(String.format(Locale.ROOT, "%9.3f", v));
        return b.toString();
    }

    public static void main(String[] args) {
        // Teacher's logits for: "I want my money back, or just cancel the order if that is faster"
        double[] teacher = {6.0, 4.5, 2.0, 0.5};
        System.out.printf("%-12s%9s%9s%9s%9s%n", "", LABELS[0], LABELS[1], LABELS[2], LABELS[3]);
        System.out.println(String.format("%-12s", "hard label") + row(new double[] {1, 0, 0, 0}));
        for (double t : new double[] {1, 2, 4})
            System.out.println(String.format(Locale.ROOT, "%-12s", "teacher T=" + (int) t) + row(softmax(teacher, t)));

        // Two students: both pick "refund" (same hard-label loss), but they rank the rest differently
        double[] studentA = {3.0, 2.2, 0.8, 0.1};      // cancel second, like the teacher
        double[] studentB = {3.0, 0.1, 0.8, 2.2};      // thinks "other" is the runner-up
        double t = 4, alpha = 0.7;                     // soft-loss weight; hard loss gets 1 - alpha
        double[] soft = softmax(teacher, t);
        System.out.println();
        System.out.println("student   hard loss (T=1)   soft KL x T^2 (T=4)   combined (0.7 soft + 0.3 hard)");
        for (var s : List.of(Map.entry("A", studentA), Map.entry("B", studentB), Map.entry("teacher", teacher))) {
            double hard = crossEntropy(new double[] {1, 0, 0, 0}, softmax(s.getValue(), 1));
            double softLoss = kl(soft, softmax(s.getValue(), t)) * t * t;   // Hinton: multiply by T^2
            System.out.printf(Locale.ROOT, "%-9s %15.3f %21.3f %32.3f%n", s.getKey(), hard, softLoss,
                    alpha * softLoss + (1 - alpha) * hard);
        }
    }
}
```

```output
               refund   cancel shipping    other
hard label      1.000    0.000    0.000    0.000
teacher T=1     0.803    0.179    0.015    0.003
teacher T=2     0.598    0.283    0.081    0.038
teacher T=4     0.433    0.298    0.159    0.110

student   hard loss (T=1)   soft KL x T^2 (T=4)   combined (0.7 soft + 0.3 hard)
A                   0.479                 0.422                            0.439
B                   0.479                 2.003                            1.546
teacher             0.220                 0.000                            0.066
```

Output padho:

- Hard label sirf "refund" bolta hai. Teacher T=1 pe bhi zyaadatar refund (0.803) hai, par T=4 pe distribution khulta hai: refund 0.433, cancel 0.298, shipping 0.159. Ab "cancel doosre number pe hai" saaf dikh raha hai.
- Dono students "refund" ko top pe rakhte hain, aur dono ke logits same numbers hain bas "baaki" classes pe alag order mein, toh **hard loss bilkul same** (0.479). Hard label ke hisaab se dono barabar hain.
- Soft loss (KL × T²) farak pakadta hai: A ne cancel ko doosre number pe rakha (teacher jaisa), loss 0.422; B ne "other" ko doosra maana, loss 2.003. Distillation B ko teacher ki "duniya ki samajh" ki taraf dhakelega.
- Teacher khud ka soft KL 0 hai (khud se match), par hard loss 0.220 hai kyunki teacher bhi 100% confident nahi tha. Isliye hard loss ka weight chhota (yahan 0.3) rakhte hain.

### Modern LLM distillation: teacher ke outputs = training data

Classic distillation ke liye teacher ke **logits** chahiye. Hosted LLM APIs poori distribution nahi dete, aur generation tasks mein "class" hoti hi nahi. Isliye aaj LLM distillation ka common roop simple hai: **teacher se apne prompts pe jawab likhwao (aksar reasoning/rationale ke saath), un jawabon ko filter karo, aur un pe student ka SFT karo.** "Distilling Step-by-Step" (Google, 2023) ne dikhaya ki teacher ke rationales extra supervision ki tarah use karke ek 770M model ek narrow benchmark pe few-shot prompted 540B model ko hara sakta hai.

Practical recipe:

1. Production jaise prompts lo (asli traffic ke logs, PII redact karke ([aie-18](#/topic/aie-18)), ya synthetic).
2. Teacher (bada model) se jawab, best settings ke saath.
3. Jawabon ko **grade karo** (validators, judge, sample pe human) aur sirf achhe rakho. Teacher ki galtiyan bhi student seekh lega.
4. Student pe SFT (LoRA), phir before/after eval gate (upar), teacher ke against bhi.
5. Production mein cascade bhi soch sakte ho: student pehle, low-confidence cases teacher pe ([aie-03](#/topic/aie-03)).

Do warnings:

- **Terms of service**: kai providers ke terms unke outputs se "competing models" train karne pe shartein lagaate hain. Teacher ka output training data banane se pehle uske terms legal ke saath padho. Open-weight teacher ho toh uske licence ki shartein (neeche note box).
- Student teacher se aage nahi jaata (aam taur pe): ceiling teacher ki quality hai, aur filter jitna achha.

::: note
**Current as of Dec 2026** (docs/ai-facts.md V14, V15, V16, V37, V33): Hinton, Vinyals, Dean (arXiv 1503.02531): soft targets, `q_i = exp(z_i/T) / Σ exp(z_j/T)`, "a higher value for T produces a softer probability distribution", same high T teacher aur student pe, baad mein T = 1, aur soft-target gradients "scale as 1/T^2" isliye T² se multiply. DistilBERT (Sanh et al., arXiv 1910.01108): BERT 40% chhota, 97% language understanding, 60% tez. Distilling Step-by-Step (Hsieh et al., arXiv 2305.02301): "finetuned 770M T5 model outperforms the few-shot prompted 540B PaLM model using only 80% of available data on a benchmark". **Managed distillation**: Amazon Bedrock prompts (ya invocation logs) lekar teacher se responses banata hai (max 15k prompt-response pairs synthesis, teacher calls on-demand rates pe) aur student tune karta hai; pairs: Nova Pro/Premier → Nova Lite/Micro(/Pro), Llama 3.1 405B → Llama 3.1 8B/70B, 3.2 1B, 3.3 70B; Bedrock ke docs: "Distillation is not currently available for Anthropic models". OpenAI ka stored-completions distillation workflow fine-tuning shutdown ke saath gaya (hamara inference, alag se announce nahi hua: UNCERTAIN).
:::

## Synthetic data: model se training data banwana

### Pipeline: generate → filter → dedupe → decontaminate → spot-check

Achha labelled data mehenga aur slow hai. Isliye aksar ek bada model training (ya eval) data **likhta** hai: customer messages, sawaal-jawab, edge cases. Ye kaam karta hai: Self-Instruct (2022) ne model se hi instructions aur outputs banwaye, invalid aur similar wale filter kiye, aur GPT-3 ko kaafi behtar kiya; phi-1 (2023) ne "textbook quality" aur synthetic data se ek 1.3B code model ko apne size se kaafi upar perform karwaya. Par **raw generated data seedha training mein daalna galti hai**. Pipeline:

| Step | Kya karta hai | Kyun |
|---|---|---|
| Generate | Teacher se diverse examples (alag personas, lengths, languages, edge cases) | Ek hi prompt se sab same jaise aate hain; diversity prompt mein maango |
| Validate | Schema, label set, length, refusals/boilerplate hatao | Galat label wala example model ko galat sikhata hai |
| Dedupe | Exact (normalise karke) aur near-duplicates | Repeat examples ka zyada weight, model unhe rat leta hai |
| Decontaminate | Eval set se overlap wale examples hatao | Warna eval score jhootha (model ne test "padh" liya) |
| Balance | Har label/slice ka count dekho | Ek class 80% ho toh model wahi bolna seekhega |
| Human spot-check | Ek deterministic sample insaan dekhe | Validators jo nahi pakadte (galat par plausible label) |

Neeche ek fake teacher ke 16 canned examples is pipeline se guzarte hain. Near-duplicate check word-set Jaccard (≥ 0.8) se, decontamination eval set ke saath word 4-gram overlap se, aur spot-check sample id ke stable hash se (random nahi, taaki har run same sample).

```java run
import java.util.*;
import java.util.stream.*;

public class Main {
    record Example(String id, String text, String label) {}

    static final Set<String> LABELS = Set.of("refund", "cancel", "shipping", "other");

    static String norm(String s) {
        return s.toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9 ]", " ").replaceAll("\\s+", " ").strip();
    }
    static Set<String> words(String s) { return new TreeSet<>(Arrays.asList(norm(s).split(" "))); }
    static double jaccard(Set<String> a, Set<String> b) {
        Set<String> inter = new TreeSet<>(a); inter.retainAll(b);
        Set<String> union = new TreeSet<>(a); union.addAll(b);
        return (double) inter.size() / union.size();
    }
    static Set<String> ngrams(String s, int n) {
        String[] w = norm(s).split(" ");
        Set<String> out = new TreeSet<>();
        for (int i = 0; i + n <= w.length; i++) out.add(String.join(" ", Arrays.copyOfRange(w, i, i + n)));
        return out;
    }

    public static void main(String[] args) {
        // Canned output of a fake "teacher" model asked to write labelled customer messages
        List<Example> generated = List.of(
                new Example("g01", "I was charged but the item never came, please return my money", "refund"),
                new Example("g02", "Please cancel order ES-4410 before it ships", "cancel"),
                new Example("g03", "Where is my parcel? Tracking has not moved for 4 days", "shipping"),
                new Example("g04", "Please cancel order ES-4410 before it ships!", "cancel"),
                new Example("g05", "As an AI language model, I cannot write a customer message", "other"),
                new Example("g06", "I want a refund for the broken mixer grinder", "refund"),
                new Example("g07", "Can I change my delivery slot to Saturday morning?", "shipping"),
                new Example("g08", "Need money back for the broken mixer grinder please", "refund"),
                new Example("g09", "Stop the order, I placed it by mistake", "urgent"),
                new Example("g10", "Hi", "other"),
                new Example("g11", "My parcel shows delivered but I did not get it", "shipping"),
                new Example("g12", "Do you sell gift cards for birthdays?", "other"),
                new Example("g13", "I want a refund for the broken mixer grinder please", "refund"),
                new Example("g14", "Cancel my subscription renewal, I do not use it anymore", "cancel"),
                new Example("g15", "How do I update the GST number on my invoices?", "other"),
                new Example("g16", "Order shows delivered but I did not get it, where is it", "shipping"));

        // The held-out eval set: training data must never contain these (or near copies)
        List<String> evalSet = List.of(
                "My parcel shows delivered but I never received it",
                "How do I update the GST number on my account?");

        List<String> log = new ArrayList<>();
        List<Example> kept = new ArrayList<>();
        Set<String> seen = new HashSet<>();
        Set<String> evalGrams = evalSet.stream().flatMap(e -> ngrams(e, 4).stream()).collect(Collectors.toSet());

        for (Example e : generated) {
            int n = norm(e.text()).split(" ").length;
            String reason = null;
            if (!LABELS.contains(e.label())) reason = "invalid label '" + e.label() + "'";
            else if (e.text().contains("As an AI")) reason = "refusal / boilerplate";
            else if (n < 3) reason = "too short (" + n + " of min 3 words)";
            else if (!seen.add(norm(e.text()))) reason = "exact duplicate after normalising";
            else {
                for (Example k : kept)
                    if (jaccard(words(k.text()), words(e.text())) >= 0.8) {
                        reason = String.format(Locale.ROOT, "near duplicate of %s (Jaccard %.2f)", k.id(),
                                jaccard(words(k.text()), words(e.text())));
                        break;
                    }
                if (reason == null) {
                    Set<String> shared = new TreeSet<>(ngrams(e.text(), 4));
                    shared.retainAll(evalGrams);
                    if (!shared.isEmpty()) reason = "overlaps the eval set: \"" + shared.iterator().next() + "\"";
                }
            }
            if (reason == null) kept.add(e); else log.add(e.id() + " dropped: " + reason);
        }

        log.forEach(System.out::println);
        System.out.println();
        System.out.println("generated " + generated.size() + " -> kept " + kept.size());
        Map<String, Long> perLabel = kept.stream().collect(Collectors.groupingBy(Example::label, TreeMap::new, Collectors.counting()));
        System.out.println("per label: " + perLabel);
        // Deterministic sample for a human spot-check: a stable hash of the id, not Math.random()
        List<String> review = kept.stream().filter(e -> Math.floorMod(e.id().hashCode(), 3) == 0).map(Example::id).toList();
        System.out.println("human spot-check sample: " + review);
    }
}
```

```output
g04 dropped: exact duplicate after normalising
g05 dropped: refusal / boilerplate
g09 dropped: invalid label 'urgent'
g10 dropped: too short (1 of min 3 words)
g11 dropped: overlaps the eval set: "my parcel shows delivered"
g13 dropped: near duplicate of g06 (Jaccard 0.90)
g15 dropped: overlaps the eval set: "do i update the"
g16 dropped: overlaps the eval set: "shows delivered but i"

generated 16 -> kept 8
per label: {cancel=2, other=1, refund=3, shipping=2}
human spot-check sample: [g02, g08, g14]
```

Output padho:

- **g04** `!` ke alawa g02 jaisa: normalise ke baad exact duplicate. **g13** g06 + "please": Jaccard 0.90, near duplicate.
- **g05** refusal boilerplate, **g09** label set ke bahar (`urgent`), **g10** "Hi" bahut chhota: validators ne pakda.
- **g11, g15, g16** eval set ke saath 4 shabdon ka overlap rakhte the. Inhe train mein rakhte toh eval set ke wahi cases "aasaan" ho jaate aur score jhootha badhta. g16 eval sentence ka paraphrase tha, phir bhi "shows delivered but i" ne pakda.
- **g08** ("Need money back for the broken mixer grinder please") g06 ka meaning-wise near copy hai, par Jaccard 0.38 hai, toh **bach gaya**. Word overlap surface dekhta hai, meaning nahi. Bade pipelines mein embedding similarity ([aie-04](#/topic/aie-04)) se semantic dedupe aur decontamination bhi chalta hai.
- 16 mein se 8 bache. Synthetic pipelines mein aadha data phenk dena normal hai. Label balance (`other` sirf 1) bata raha hai ki generation prompt mein `other` ke zyada examples maangne chahiye.

### Model collapse: synthetic data ka khatra

Ek research result jo baar-baar quote hota hai: models ko **baar-baar unke apne (ya doosre models ke) generated data pe, bina soche** train karo, toh generation dar generation distribution ki **tails gayab** ho jaati hain: rare cases, unusual phrasing, minority languages. Ise **model collapse** kehte hain. Paper ka shabd "indiscriminate" important hai: synthetic data bura nahi, **bina real data ke, bina filter ke, recursively** use karna bura hai. Practical hedges:

- Synthetic ko real data ke saath **mix** karo, replace nahi.
- Real human data (asli tickets, labellers ke examples) ko alag, valuable asset ki tarah rakho.
- Diversity naapo: labels, lengths, languages, rare intents ke counts.
- Eval set **hamesha real** cases se, synthetic se nahi; synthetic eval sirf coverage badhane ke liye, alag slice mein.

::: note
**Current as of Dec 2026** (docs/ai-facts.md V17, V18, V19): Self-Instruct (Wang et al., arXiv 2212.10560, ACL 2023): model se instructions, inputs aur outputs, "filters invalid or similar ones", vanilla GPT-3 pe Super-NaturalInstructions pe "a 33% absolute improvement", InstructGPT-001 ke "on par". phi-1 (Gunasekar et al., arXiv 2306.11644): 1.3B code model, "trained for 4 days on 8 A100s", 6B tokens "textbook quality" web data + 1B tokens GPT-3.5-generated textbooks aur exercises, HumanEval pass@1 50.6%. Model collapse (Shumailov et al., Nature 631, July 2024): "indiscriminate use of model-generated content in training causes irreversible defects", "tails of the original content distribution disappear"; "genuine human interactions" wala data zyada valuable hota jaata hai.
:::

## RAG ke liye fine-tuning: embeddings aur rerankers

Jab log "RAG vs fine-tuning" bolte hain, woh generator LLM ki baat karte hain. Par RAG pipeline mein do aur models hain jinhe fine-tune karna aksar **sasta, aasaan aur zyada fayde wala** hai: **embedding model** aur **reranker**. Generation model closed API pe ho tab bhi ye dono aam taur pe chhote open models hote hain jo tum khud tune aur host kar sakte ho.

**Kab**: retrieval eval ([aie-15](#/topic/aie-15) ke Recall@k, MRR) dikhaye ki sahi chunk top-k mein nahi aa raha, aur wajah domain jargon hai: "PNR", "TAT", "UTR", internal SKU codes, product ke andar ke naam ([aie-04](#/topic/aie-04) ke failure modes). Hybrid search (BM25 + vector) aur query rewriting ([aie-10](#/topic/aie-10)) pehle try karo; woh sasta hai.

**Embedding model ka fine-tune** ([aie-04](#/topic/aie-04) ka contrastive training, bas tumhare data pe):

- Data = (query, sahi passage) pairs. Kahan se: search logs (query + jis document pe user ne click/resolve kiya), support tickets (sawaal + jis KB article se solve hua), ya synthetic: LLM se har chunk ke liye 2–3 sawaal likhwao (upar wali pipeline, decontamination samet).
- **Hard negatives** sabse kaam ke hain: aise passages jo query se milte-julte hain par galat hain (same product, galat policy version). Random negatives model ko kuch nahi sikhate.
- Training ke baad **poora corpus dobara embed** karna padta hai (naya model, naya vector space; purane aur naye vectors mix nahi hote). Ye index rebuild ka kaam hai: blue/green index, phir switch ([aie-09](#/topic/aie-09)).

**Reranker ka fine-tune** (cross-encoder, [aie-10](#/topic/aie-10)): data = (query, passage, relevant ya nahi) labels, wahi sources se. Fayda: re-embedding nahi chahiye, sirf naya reranker deploy karo. Rerankers aksar chhote domain data pe bhi achha seekhte hain.

Dono ka eval wahi retrieval metrics hain, held-out queries pe, **purane model ke against**. Aur generation quality end-to-end bhi check karo: retrieval behtar hua par generator ko context zyada lamba mila toh total quality girti bhi sakti hai.

::: tip
Interview mein "RAG quality kharab hai, fine-tune karein?" ka ek strong angle: "Pehle dekhunga failure retrieval mein hai ya generation mein ([aie-10](#/topic/aie-10) ka pehla debug sawaal). Retrieval mein hai toh generator ko tune karna bekaar; hybrid search, reranker, aur agar domain jargon hai toh embedding ya reranker ka fine-tune, jo generator ke fine-tune se sasta aur reversible hai."
:::

## Cost maths: fine-tune vs bada prompt

### Kya-kya jodna hai

Fine-tuning ka cost sirf "training ka bill" nahi. Poori list:

| Cost | One-time ya recurring | Aksar kitna bada |
|---|---|---|
| Data: collect, label, review | One-time + har refresh | **Sabse bada** (insaan ka time) |
| Training compute | Har run | Aksar **sabse chhota** (LoRA, chhota model) |
| Experiments: hyperparameters, data versions | One-time | Kai runs, har run ke saath eval |
| Evals: before/after, safety, slices | Har run | Moderate (eval harness pehle se ho toh kam) |
| Serving: hosted per-token ya khud ke GPUs | Recurring | Volume pe depend |
| Upkeep: drift pe retrain, base model upgrade pe re-tune | Recurring | Engineer time |

Doosri taraf "bada prompt" (few-shot, lamba system prompt) ka cost sirf per-request tokens hai, aur **prompt caching** ([aie-07](#/topic/aie-07)) uska bada hissa 10x sasta kar deta hai. Isliye comparison hamesha **cached** prompt ke against karo, uncached ke against nahi.

### Demo: break-even

Scenario: support messages ka classification + extraction. Option A: mid-tier hosted model, 2,400 tokens ka few-shot prefix (instructions + 20 examples), 200 tokens ka message, 60 tokens ka JSON output. Option B: ek chhota open model LoRA ke saath (eval gate pass, upar wala "LoRA r=16, 3 epochs"), sirf 250 tokens ka prompt; hosted per-token ya 2 khud ke GPUs pe. Prices illustrative hain, is kit ke GenAI conventions ke hisaab se (mid $3/$15, small $0.20/$1.00 per MTok, cache read 0.1x, $6 per GPU-hour; fine-tuned endpoint base ka 1.5x, V39 jaisa); fixed costs bhi assumptions hain, code ke comments mein.

```java run
import java.util.*;

public class Main {
    // Illustrative prices (USD per million tokens), the kit's GenAI conventions; NOT quotes for any real model.
    static final double MID_IN = 3.00, MID_OUT = 15.00;          // mid-tier hosted API
    static final double CACHE_READ = 0.10;                       // cache read = 0.1x input
    static final double FT_IN = 0.30, FT_OUT = 1.50;             // a hosted fine-tuned small model (base small $0.20/$1.00, 1.5x)
    static final double GPU_HOUR = 6.00;                         // one H100-class GPU
    static final double HOURS = 730;

    // One request of the task: classify + extract from a support message
    static final int FEWSHOT_PREFIX = 2_400;   // instructions + 20 worked examples, same for every request
    static final int MESSAGE = 200;            // the customer's message (changes every request)
    static final int SHORT_PROMPT = 250;       // the fine-tuned model needs only a one-line instruction + message
    static final int OUTPUT = 60;              // a small JSON object

    // Fixed costs of owning a fine-tune (illustrative): data, experiments, keeping it alive
    static final double ONE_TIME = 6_000;      // label + review 5,000 examples, a few training runs, eval work
    static final double AMORTISE_MONTHS = 12;
    static final double UPKEEP_PER_MONTH = 1_500;   // re-train on drift, re-run evals, base-model upgrades

    static double perM(double tokens, double price) { return tokens * price / 1e6; }

    public static void main(String[] args) {
        double promptNoCache = perM(FEWSHOT_PREFIX + MESSAGE, MID_IN) + perM(OUTPUT, MID_OUT);
        double promptCached = perM(FEWSHOT_PREFIX, MID_IN * CACHE_READ) + perM(MESSAGE, MID_IN) + perM(OUTPUT, MID_OUT);
        double fineTuned = perM(SHORT_PROMPT, FT_IN) + perM(OUTPUT, FT_OUT);
        double fixedFt = ONE_TIME / AMORTISE_MONTHS + UPKEEP_PER_MONTH;
        double selfHost = 2 * GPU_HOUR * HOURS;             // 2 GPUs minimum, for availability

        System.out.printf(Locale.ROOT, "per request: few-shot mid $%.5f, with prefix cache $%.5f, fine-tuned small $%.5f%n",
                promptNoCache, promptCached, fineTuned);
        long trainingTokens = 5_000L * 450 * 3;             // examples x tokens per example x epochs
        System.out.printf(Locale.ROOT, "training compute: %,d tokens x $0.50/M = $%.2f (the cheap part)%n",
                trainingTokens, perM(trainingTokens, 0.50));
        System.out.printf(Locale.ROOT, "fixed cost of owning the fine-tune: $%.0f/month; self-host floor: $%.0f/month%n%n",
                fixedFt, selfHost);

        System.out.println("requests/day | few-shot mid | + prefix cache | fine-tuned (hosted) | fine-tuned (self-host) | cheapest");
        for (int perDay : new int[] {10_000, 30_000, 100_000, 1_000_000}) {
            double month = perDay * 30.0;
            double a = promptNoCache * month, b = promptCached * month;
            double c = fineTuned * month + fixedFt;
            double d = selfHost + fixedFt;                  // 2 GPUs cover this load (gsd-02 maths)
            double min = Math.min(Math.min(a, b), Math.min(c, d));
            String best = min == a ? "few-shot" : min == b ? "few-shot + cache" : min == c ? "fine-tuned hosted" : "self-host";
            System.out.printf(Locale.ROOT, "%,12d | $%,11.0f | $%,13.0f | $%,18.0f | $%,21.0f | %s%n", perDay, a, b, c, d, best);
        }
        double breakEven = fixedFt / (30 * (promptCached - fineTuned));
        System.out.printf(Locale.ROOT, "%nbreak-even vs few-shot + cache: %,.0f requests/day%n", breakEven);
    }
}
```

```output
per request: few-shot mid $0.00870, with prefix cache $0.00222, fine-tuned small $0.00017
training compute: 6,750,000 tokens x $0.50/M = $3.38 (the cheap part)
fixed cost of owning the fine-tune: $2000/month; self-host floor: $8760/month

requests/day | few-shot mid | + prefix cache | fine-tuned (hosted) | fine-tuned (self-host) | cheapest
      10,000 | $      2,610 | $          666 | $             2,050 | $               10,760 | few-shot + cache
      30,000 | $      7,830 | $        1,998 | $             2,149 | $               10,760 | few-shot + cache
     100,000 | $     26,100 | $        6,660 | $             2,495 | $               10,760 | fine-tuned hosted
   1,000,000 | $    261,000 | $       66,600 | $             6,950 | $               10,760 | fine-tuned hosted

break-even vs few-shot + cache: 32,441 requests/day
```

Output padho:

- **Per request**: few-shot uncached $0.0087, cached $0.00222 (4x sasta), fine-tuned small $0.00017 (cached prompt se bhi 13x sasta). Per-request pe fine-tune hamesha jeet-ta hai; sawaal fixed cost ka hai.
- **Training compute**: 5,000 examples × 450 tokens × 3 epochs = 6.75M tokens, $0.50/M pe **$3.38**. Haan, teen dollar. Asli kharcha data labelling, experiments aur upkeep hai: yahan $2,000/month (one-time $6,000 ko 12 mahine mein baant ke, plus $1,500 upkeep).
- **10k/day**: cached few-shot $666 vs fine-tuned $2,050. Fine-tune ka fixed cost hi poora bill kha gaya. **Break-even ~32k requests/day** (cached prompt ke against). Uncached ke against compare karte toh break-even galat tareeke se bahut neeche aata (~7,800/day), aur decision galat hota.
- **100k aur 1M/day**: fine-tuned hosted clearly sasta ($2,495 vs $6,660; $6,950 vs $66,600).
- **Self-host** ka floor 2 GPUs ($8,760) + wahi upkeep = $10,760, kisi row mein sabse sasta nahi. 8B model ko is chhote request pe ~0.02 GPU-second chahiye ([gsd-02](#/topic/gsd-02) ke 8B maths se, chhote prompt ke liye scale karke), toh 1M/day ka peak (10 req/s average, 3x = ~30 req/s) ek GPU pe aa jaata hai; 2 sirf availability ke liye. Hosted fine-tune ka variable bill (1M/day pe $4,950) jab $8,760 se upar jaaye (~1.8M/day), tab self-host cost pe jeetega, aur tab capacity dobara check karo. Self-host ke strong reasons aam taur pe cost nahi, control hote hain ([aie-03](#/topic/aie-03)).
- Ye sab tabhi valid hai jab fine-tuned model **eval gate pass** kare. Sasta model jo galat jawab de, sasta nahi hai.

::: note
**Current as of Dec 2026** (docs/ai-facts.md V39, V41, V33, V36, S38): Asli training prices per 1M training tokens (dataset tokens × epochs): Google Cloud: Gemini 3.8 Flash SFT $10, Gemini 3.5 Flash $10 (SFT ya RLFT), 3.5/3.1 Flash-Lite $3, Gemini 2.5 Pro $25, 2.5 Flash $5; open models Llama 3.1 8B $0.67, Llama 3.3 70B $6.72, Gemma 3 27B $6.83, Qwen 3 32B $6.57; tuned Gemini 3.x endpoints non-global region mein base ka 1.5x, global mein same. Together AI (LoRA): Llama 3.1 8B SFT $0.34, DPO $0.84 (minimum charge $4.00); Llama 3.3 70B $2.03 / $5.08; gpt-oss-120B $2.50 / $6.25. Bedrock: training = training corpus tokens × epochs, plus per-model monthly storage, aur custom model serve karne ke liye Provisioned Throughput ya on-demand custom-model inference. History ke liye: OpenAI ke aakhri (Deprecated) rows gpt-4.1 training $25/M, fine-tuned inference $3/$12; gpt-4.1-mini $5, $0.80/$3.20. Ye prices sirf ek snapshot hain.
:::

## Tooling aur licences (open-weight world)

### Training stack

Open-weight fine-tuning ka standard stack Python mein hai (kit Java-first hai, par yahan Java ka koi serious training stack nahi; Java side pe kaam serving, evals aur data pipelines ka hai). Shape kuch aisa hai: Hugging Face **TRL** ke trainers (SFT, DPO, GRPO), **PEFT** se LoRA config, aur QLoRA ke liye **bitsandbytes** 4-bit loading. Sketch, exact arguments library docs mein dekho:

```python nocheck
# Sketch only: TRL + PEFT LoRA SFT. Check the TRL/PEFT docs for exact, current arguments.
from datasets import load_dataset
from peft import LoraConfig
from trl import SFTConfig, SFTTrainer

train = load_dataset("json", data_files="train.jsonl", split="train")   # chat JSONL, "messages" per line

lora = LoraConfig(
    r=16, lora_alpha=32, lora_dropout=0.05,
    target_modules=["q_proj", "k_proj", "v_proj", "o_proj", "gate_proj", "up_proj", "down_proj"],
    task_type="CAUSAL_LM",
)

trainer = SFTTrainer(
    model="<open-weight-base-model-id>",      # pinned base model, never "latest"
    train_dataset=train,
    args=SFTConfig(output_dir="out/ticket-triage-lora-v3", num_train_epochs=3),
    peft_config=lora,
)
trainer.train()
trainer.save_model()                          # saves only the adapter (MBs), not the base model
```

Engineering habits jo kisi bhi stack pe lagti hain:

- **Sab kuch version karo**: base model id + revision, dataset version (hash), training config, adapter. "Kaunse data se kaunsa model bana" ek query mein mile.
- **Eval harness training se alag** aur pehle se: wahi harness baseline, har checkpoint aur production candidate pe ([aie-15](#/topic/aie-15)).
- **Base model pin karo**: base badla toh adapter bekaar; re-train recipe ready rakho.
- Adapter files bhi **supply chain** hain: kisi hub se uthaya adapter ya model ([aie-17](#/topic/aie-17) LLM04) scan aur verify karo.

::: note
**Current as of Dec 2026** (docs/ai-facts.md V42, V43, V44, V45): **TRL 1.20.0** (9 Dec 2026, Apache-2.0): `SFTTrainer`, `DPOTrainer`, `GRPOTrainer`, `AsyncGRPOTrainer` ("now stable"), `RLOOTrainer`, `RewardTrainer`, `KTOTrainer`, `DistillationTrainer` aur kuch experimental. **PEFT 0.22.0** (LoRA aur doosre adapters), **bitsandbytes 0.51.0** (QLoRA ke 4-bit/8-bit layers). **Unsloth** (2026.12.13, Apache-2.0, "2-5X faster training"). **Axolotl** 0.22.0 (YAML-config trainer), **LLaMA-Factory** 0.9.5. **torchtune maintain nahi hota** ("development wound down in 2025", last release v0.6.1). Quantization tooling: `llmcompressor` aur `gptqmodel` active hain; `auto-gptq` aur `autoawq` mein lambe samay se release nahi, unhe current mat bolo.
:::

### "Open weights" ≠ "open source"

Fine-tune karne ke liye open-weight model chahiye, aur uska **licence** fine-tune ke baad bhi lagta hai: tumhara adapter ya merged model ek "derivative" hai. Teen tarah ki shartein jo aksar milti hain:

- **Scale clauses**: bahut bade products (monthly active users ya revenue ki ek limit se upar) ko alag licence chahiye.
- **Naming / attribution**: fine-tuned model distribute karo toh naam mein base model ka naam, ya "Built with ..." dikhana.
- **Use restrictions**: acceptable use policy, kuch regions ya "model as a service" business ke liye alag shartein.

Apache-2.0 / MIT models mein ye shartein nahi hoti. Ship karne se pehle legal se licence padhwao, aur flagship vs chhote models ke licence alag ho sakte hain (same family mein bhi).

::: note
**Current as of Dec 2026** (docs/ai-facts.md V52, V53, V54, V55, D4): **Llama 4 Community License**: release date pe 700 million MAU se upar wale products ko Meta se licence maangna hoga, "Built with Llama" dikhana hai, aur distribute kiye fine-tuned model ke naam ke shuru mein "Llama"; Acceptable Use Policy EU-based individuals/companies ko **multimodal** Llama 4 models ke rights nahi deti (end users exempt). OSI open source nahi. **Qwen**: Qwen4-35B-A3B aur Qwen3.8-27B Apache-2.0, par flagship Qwen3.8-2.4T-A95B aur Qwen3.8-Flash-Next "Qwen3.8-Max License" pe (modified MIT: 100M MAU ya US$20M monthly revenue ke upar model naam dikhana; US$50M se upar "Model as a Service" business ko alag licence). **Mistral Large 4** "Mistral Ecosystem Open-Weight License" (modified MIT, Model-as-a-Service business ko commercial licence; internal use exempt); chhote Mistral releases Apache-2.0. Baaki: gpt-oss-20b/120b Apache-2.0; Gemma 4 Apache-2.0; DeepSeek V4 Pro / V4.1 Flash MIT; GLM-5.3 "other", GLM-5.3-Flash MIT; Kimi K3 / K3.1 "other". Meta ke HF org pe Llama 4 (Apr 2025) se naye open weights nahi.
:::

## Teen worked cases: "kya chunoge?"

### Case 1: insurance claims ka triage bot

**Setup**: ek insurance company ke claims team ko emails aate hain. Har email ko 12 claim types mein daalna hai aur 6 fields nikaalne hain. Abhi ek frontier API model 30 examples ke few-shot prompt ke saath 91% pe hai, roz 8,000 emails. Policies saal mein ek-do baar badalti hain. Team chahti hai "apna model".

**Socho**: knowledge problem nahi (claim types stable hain), format aur narrow skill hai. Volume chhota hai: upar wale maths mein 8k/day cached prompt pe sasta hai, aur 91% already achha hai. Frontier model tune nahi hota, toh "apna model" = open-weight + LoRA + naya serving, sirf kuch dollars bachane ke liye.

**Pick**: abhi **prompt + few-shot + structured output, prompt caching ke saath**. Misses (9%) ko padho: agar woh do confusing claim types hain, toh unke liye clear rule + examples. Fine-tuning ko "re-evaluate jab volume 30–40k/day ho ya latency SLA tight ho" pe rakho, aur tab ke liye abhi se labelled examples log karo (har human correction ek future training example hai).

### Case 2: SaaS company, har customer ka apna tone

**Setup**: B2B writing assistant, 300 enterprise customers. Har customer chahta hai ki drafts unke brand voice aur unke document templates mein aayein. Har customer ne 200–2,000 purane approved documents diye. Facts (product names, prices) har customer ke KB se aate hain. Roz 2M generations.

**Socho**: style/format per customer = behaviour, fine-tuning ka natural case. Facts per customer = RAG (KB, permissions per tenant). Volume bada. 300 alag full models serve karna namumkin; 300 **LoRA adapters ek base pe** (multi-LoRA serving, [aie-23](#/topic/aie-23)) practical hai.

**Pick**: **open-weight base + per-customer LoRA (style/format) + per-tenant RAG (facts)**. Jin customers ke paas kam data hai (200 docs), unke liye pehle few-shot + style guide prompt, adapter tab jab per-customer eval mein prompt peeche ho. Per-customer eval slice (tone match judge + human spot-check), per-adapter rollback, aur base model upgrade pe saare adapters ka re-train pipeline. Licence: product bada hai, toh base ka licence scale aur naming clauses ke liye check.

### Case 3: banking app ka FAQ aur dispute assistant

**Setup**: ek bank ka assistant jo RBI circulars, bank ki policies aur user ke apne transactions pe jawab de. Circulars mahine mein kai baar badalte hain. Compliance team ko har jawab ka source chahiye. Data VPC se bahar nahi ja sakta. Manager ka idea: "circulars pe model fine-tune kar do".

**Socho**: facts badalte hain, citations chahiye, per-user data (transactions) aur permissions: ye sab RAG ke kaam hain; fine-tuning circulars ke liye galat tool hai (stale ho jaayega, source nahi dega, ek user ka data doosre ko leak ho sakta hai). "Data bahar nahi jaa sakta" model choice ko open-weight self-hosted ya private endpoint ki taraf le jaata hai.

**Pick**: **self-hosted open-weight model + RAG (citations, ACL filter) + strong prompt**. Fine-tuning ka role ho sakta hai, par facts ke liye nahi: (a) reranker/embedding ka fine-tune banking jargon ke liye agar retrieval eval kamzor ho; (b) baad mein ek RAFT-style SFT taaki chhota model retrieved circulars se exact quote karke cite kare. Safety slice (jo bank nahi bolna chahiye) eval gate mein zero-drop rule ke saath.

## Interview traps: "kya hoga?"

Pehle khud socho, phir answer.

### Trap 1: "documents pe fine-tune kar do"

Team ne 5,000 internal policy documents pe model fine-tune kiya taaki employees ke sawaalon ka jawab de. Do mahine baad policy badli. Kya hoga?

**Answer**: Model purani policy confidently bolta rahega, aur use update karne ka ek hi raasta hai: dobara training. Source bhi nahi de sakta, aur jo restricted documents seekhe woh sabko bata sakta hai. Research ke hisaab se naye facts fine-tuning se dheere aur unreliably seekhe jaate hain aur hallucination badhate hain. Knowledge ke liye RAG; fine-tuning behaviour ke liye.

### Trap 2: "OpenAI/Claude pe fine-tune kar lenge"

Design doc kehta hai: "Phase 2 mein hum apne frontier API model ko apne data pe fine-tune karenge." Kya check karoge?

**Answer**: Kya woh model tune ho bhi sakta hai. Kai frontier APIs aaj tuning dete hi nahi (upar ka note box: kaunsa vendor kya deta hai, aur ek bada vendor ne self-serve tuning band bhi kar diya). Realistic plan "ek open-weight model + LoRA" hai, ya kisi cloud ka managed tuning jo sirf uske chune hue models pe hai. Aur hosted fine-tune ki umar uske base model jitni hai: data aur recipe apne paas.

### Trap 3: accuracy badhi, ship

Fine-tuned model ne target task pe 18 points jode. Eval set mein sirf target task ke cases the. Kya miss hua?

**Answer**: Catastrophic forgetting. Model general instructions, doosri languages ya safety refusals mein kharab ho sakta hai, aur eval mein un slices ke bina ye dikhega hi nahi. Gate mein non-target aur safety slices hon, "max drop" rules pehle se likhe hon.

### Trap 4: LoRA se latency badhegi

Reviewer kehta hai: "LoRA extra matrices jodta hai, har token pe extra compute, latency badhegi." Sahi hai?

**Answer**: Merge karke serve karo toh nahi: `W = W0 + BA` ek baar compute karo, model normal dense model hai, zero extra latency. Unmerged (multi-adapter serving) mein har request pe chhota extra kaam hai, jo optimized kernels mein bahut kam hai, aur badle mein ek base pe sau adapters milte hain. Trade-off batao, blanket "haan" ya "nahi" nahi.

### Trap 5: zyada epochs, zyada achha

Training loss har epoch girta ja raha hai, toh team ne 3 ki jagah 10 epochs chalaye. Kya hoga?

**Answer**: Training loss girna = model training data rat raha hai. Held-out eval pe accuracy pehle badhti hai phir girti hai (overfitting), aur forgetting badhta hai. Har checkpoint pe held-out eval aur non-target slices, aur best checkpoint chuno, last nahi.

### Trap 6: synthetic eval set

Team ne teacher model se 2,000 training examples aur 300 eval examples ek hi generation prompt se banaye, phir random split kiya. Fine-tuned model ka eval 97%. Kya galat hai?

**Answer**: Train aur eval ek hi distribution (aur shayad near-duplicates) se hain, toh 97% sirf "teacher ki style rat li" dikhata hai, asli traffic pe quality nahi. Eval set real cases se banao, training se pehle freeze karo, aur training data ko us se decontaminate karo (n-gram + semantic overlap).

### Trap 7: training ka bill $5, toh sasta hai

"LoRA training sirf $5 ki thi, fine-tuning prompt se sasta hai." Kya bhool rahe ho?

**Answer**: Training compute sabse chhota hissa hai. Data labelling aur review, experiments, evals, serving (hosted endpoint ya GPUs), aur upkeep (drift, base model upgrade pe re-train) jodo. Aur compare **cached** few-shot prompt ke against karo. Kam volume pe prompt jeet-ta hai; break-even nikaalo.

### Trap 8: "open weights hai, toh kuch bhi kar sakte hain"

Team ne ek open-weight flagship ko fine-tune karke apne SaaS mein "model as a service" bech diya. Kya risk hai?

**Answer**: Licence. Kai open-weight licences mein scale (MAU/revenue), naming ("Llama ..." prefix), use-policy aur model-as-a-service clauses hain, aur same family ke flagship aur chhote models ke licence alag ho sakte hain. Open weights ≠ open source. Legal review pehle.

## Quick recap

- Ladder: prompting → few-shot → RAG → fine-tuning → train. Neeche se shuru, upar tab jab eval kahe. Rung 1–3 input badalte hain (reversible), 4–5 model.
- Pehle failure ka type: knowledge/freshness → RAG; format/style/narrow skill → prompt, phir fine-tune; cost/latency → chhota model + fine-tune/distillation; capability → bada model.
- Late 2026: kai frontier APIs tune nahi hote; fine-tuning zyaadatar **open-weight + LoRA**. Availability ek constraint hai, hosted fine-tune ki umar base model jitni, data aur recipe tumhari.
- Fine-tuning behaviour, format, style aur chhote model ki task quality badalta hai; naye facts reliably nahi (dheere seekhe, hallucination badhe, update/delete/cite/permission nahi). RAG + fine-tune (RAFT) saath chalte hain.
- SFT (input → output, chat JSONL), preference tuning (chosen/rejected; RLHF → DPO), RFT (grader + GRPO: group mein reward − mean / std; sab sahi ya sab galat = koi signal nahi; reward hacking se bacho).
- LoRA: `W = W0 + (alpha/r)·BA`, params `r(d + k)`; B zero se shuru; merge = zero extra latency, unmerged = ek base pe kai adapters. LoRA kam seekhta, kam bhoolta. QLoRA: 4-bit frozen base + LoRA, ek GPU pe bade models; serve wale setup pe final eval.
- Catastrophic forgetting: non-target aur safety slices ke saath eval gate, rules pehle se; epochs zyada = overfitting.
- Distillation: classic soft targets (temperature, T² scaling, hard loss chhota weight); LLM era mein teacher ke filtered outputs pe student ka SFT; terms/licence check.
- Synthetic data: generate → validate → dedupe → decontaminate → balance → spot-check; real data ke saath mix; model collapse = indiscriminate recursive training; eval set real cases se.
- RAG mein embedding (contrastive pairs, hard negatives, re-embed corpus) aur reranker ka fine-tune aksar generator se sasta aur zyada kaam ka.
- Cost: training compute chhota, data + upkeep bada; cached prompt ke against break-even; self-host ka floor control ke reasons ke liye.

::: card
@q Model ko apni zaroorat ke hisaab se chalane ka decision ladder kya hai?
@a Neeche se upar: prompting → few-shot → RAG → fine-tuning → khud train / continued pretraining. Har rung pe zyada data, time, cost aur risk. Pehle teen rungs input badalte hain (turant reversible), aakhri do model ke weights. Upar tab jao jab neeche wala rung eval pe fail ho, aur aksar production mein kai rungs saath chalte hain (fine-tuned chhota model + RAG + chhota prompt).
:::

::: card
@q Fine-tuning kya sikhata hai aur kya nahi?
@a Sikhata hai: behaviour, output format, style/tone, ek narrow task ka skill, aur chhote model ko us task pe bade jaisa banana (cost aur latency kam). Nahi sikhata reliably: naye ya badalte facts. Naye facts dheere seekhe jaate hain, hallucination badhte hain, update/delete ke liye dobara training, source nahi de sakta, aur jo seekha woh har user ko dikh sakta hai. Knowledge ke liye RAG.
:::

::: card
@q "Model ko hamare documents pe fine-tune kar do" pe kya jawab doge?
@a Pehle failure classify karunga. Documents ke facts chahiye toh RAG: freshness, citations, per-user permissions, aur delete possible. Research bhi dikhati hai ki knowledge tasks pe RAG unsupervised fine-tuning se behtar hai. Fine-tuning tab jab format/style ya narrow task pe prompt ki ceiling aa gayi ho, volume bada ho aur achhe examples hon. Dono saath bhi chalte hain: RAG facts laaye, fine-tune model ko retrieved documents se sahi quote aur cite karna sikhaye (RAFT).
:::

::: card
@q Dec 2026 mein "fine-tune karenge" ka practical matlab kya hai?
@a Kai frontier APIs tune nahi hote: kuch vendors ne kabhi offer nahi kiya, kuch ne band kar diya, aur kuch sirf apne cloud pe chune hue models pe dete hain (current list note box mein). Toh aam taur pe open-weight model + LoRA, khud serve ya hosted provider pe, ya kisi cloud ka managed tuning uske chune hue models pe. Availability ek design constraint hai, aur hosted fine-tune ki umar base model jitni, isliye data aur recipe apne paas.
:::

::: card
@q SFT, preference tuning aur reinforcement fine-tuning mein farak?
@a SFT: input aur sahi output ke pairs pe next-token training; format, style, narrow task ke liye, hamesha pehla step. Preference tuning: prompt + chosen + rejected; jab "behtar" batana aasaan ho par sahi jawab likhna mushkil (tone, helpfulness); RLHF (reward model + PPO) ya aaj aam taur pe DPO. RFT: prompts + ek grader/reward function; model kai jawab sample karta hai aur high-reward ki taraf jaata hai (GRPO); jab output code se check ho sake.
:::

::: card
@q DPO ne RLHF ko simple kaise kiya?
@a RLHF mein teen steps: SFT, rankings se ek alag reward model, phir PPO se RL, jo complex aur aksar unstable hai. DPO wahi preference objective seedha preference pairs pe ek classification-jaise loss se optimize karta hai: na alag reward model, na training ke dauraan model se sampling. Isliye open-weight preference tuning mein bahut common hai.
:::

::: card
@q GRPO ka core idea kya hai?
@a Ek prompt ke liye ek group of answers sample karo, har ek ko reward function se score karo, aur har jawab ka advantage = (uska reward − group mean) / group std. Average se behtar jawab zyada likely, kharab kam likely. PPO jaisa alag value model nahi chahiye, toh memory bachti hai. Agar group ke saare jawab same score paayein (sab sahi ya sab galat), advantages zero: us prompt se koi signal nahi.
:::

::: card
@q Reinforcement fine-tuning mein reward hacking kya hai?
@a Model grader ki kamzori ka fayda uthaake high reward le leta hai bina task sahi kiye. Jaise grader sirf "JSON parse hua?" dekhe toh model galat values ke saath bhi full reward le lega. Ilaaj: grader har zaroori cheez check kare (exact fields, tests), grader ko khud eval karo, aur training ke dauraan samples padho, sirf reward curve nahi.
:::

::: card
@q LoRA kya hai, aur kitne parameters train hote hain?
@a Original weight W0 (d x k) freeze, aur update = (alpha/r)·B·A, jahan B d x r aur A r x k, r chhota (4–64). Trainable params r(d + k), d·k ki jagah: 4096 x 4096 pe r = 8 se 65,536 vs 16.8M, ~0.39%. B zero se shuru, toh training base model se start hoti hai. Fayde: kam GPU memory, MBs ka adapter file, ek base pe kai adapters.
:::

::: card
@q LoRA se inference latency badhti hai kya?
@a Merge karke nahi: W = W0 + BA ek baar compute karke normal dense model serve karo, output same, extra latency zero. Unmerged rakhne pe har request pe chhota extra matmul hota hai, par ek hi base model pe kai adapters per request chun sakte ho (multi-tenant serving). Paper ki limitation: merged weights ke saath alag tasks ek batch mein mix karna seedha nahi, isliye multi-LoRA serving unmerged rakhta hai.
:::

::: card
@q QLoRA kya hai aur kab kaam aata hai?
@a Frozen base model ko 4-bit (NF4) mein quantize karke rakho aur sirf LoRA adapters train karo; double quantization aur paged optimizers memory aur bachate hain. Bada model ek GPU pe tune ho jaata hai (paper: 65B ek 48 GB GPU pe), quality 16-bit fine-tuning ke kareeb. Dhyan: adapter 4-bit base ke saath seekha, toh jis precision aur merged/unmerged setup mein serve karoge, usi pe final eval.
:::

::: card
@q "LoRA learns less and forgets less" ka matlab?
@a Research mein code aur maths jaise bade domain shifts pe LoRA full fine-tuning se kam seekhta hai, par target ke bahar ke tasks pe base model ki quality behtar bachata hai (kam catastrophic forgetting). Full fine-tuning ke updates ka rank typical LoRA se kaafi bada hota hai. Narrow product tasks ke liye ye aksar achha trade-off hai.
:::

::: card
@q Catastrophic forgetting kya hai aur kaise pakdoge?
@a Narrow data pe tune karne se model woh cheezein kharab karne lagta hai jo train nahi ki: general instructions, doosri languages, safety refusals. Pakadne ke liye eval set mein target slices ke saath non-target aur safety slices, aur gate rules pehle se: target pe min gain, non-target pe max drop, safety pe zero drop. Bachne ke liye LoRA, kam epochs, general/safety data mixing, har checkpoint pe eval.
:::

::: card
@q Classic knowledge distillation mein temperature kyun?
@a Student teacher ki poori probability distribution (soft targets) se seekhta hai, sirf hard label se nahi; "ye 18% cancel bhi lagta hai" jaisi information hard label mein gum hoti hai. Softmax mein temperature T badhane se distribution soft hota hai aur ye chhoti probabilities dikhti hain. Training mein teacher aur student same high T pe, soft loss ko T² se multiply (gradients 1/T² se chhote hote hain), saath mein chhota hard-label loss; inference T = 1 pe.
:::

::: card
@q LLM era mein distillation aam taur pe kaise hota hai?
@a Hosted APIs logits nahi dete, toh teacher se apne prompts pe jawab (aksar rationale ke saath) likhwao, unhe validators/judge/human sample se filter karo, aur un pe chhote student ka SFT (LoRA) karo. Phir before/after eval teacher ke against. Student ki ceiling teacher aur filter ki quality hai. Teacher provider ke terms aur open-weight teacher ka licence pehle check karo.
:::

::: card
@q Synthetic training data ki pipeline kya honi chahiye?
@a Generate (diverse prompts: personas, lengths, languages, edge cases) → validate (schema, label set, refusals) → dedupe (exact + near-duplicate) → decontaminate (eval set se n-gram aur semantic overlap hatao) → balance (labels/slices) → deterministic sample pe human spot-check. Aadha data phenkna normal hai. Real data ke saath mix karo, aur eval set real cases se.
:::

::: card
@q Model collapse kya hai?
@a Models ko baar-baar generated data pe indiscriminately train karne se generation dar generation distribution ki tails (rare cases, unusual phrasing, minority languages) gayab ho jaati hain, aur ye nuksaan wapas nahi aata. Synthetic data khud bura nahi; hedge: real human data ke saath mix, filter, diversity naapo, aur real data ko valuable asset ki tarah rakho.
:::

::: card
@q RAG pipeline mein generator ke alawa kya fine-tune kar sakte ho?
@a Embedding model: (query, sahi passage) pairs aur hard negatives pe contrastive tuning, jab domain jargon ki wajah se Recall@k kam ho; uske baad poora corpus re-embed (blue/green index). Reranker (cross-encoder): (query, passage, relevant?) labels pe; re-embedding nahi chahiye. Dono aam taur pe chhote open models hain, generator closed API pe ho tab bhi, aur generator ke fine-tune se sasta aur reversible.
:::

::: card
@q Fine-tuning vs bada few-shot prompt: cost kaise compare karoge?
@a Fine-tune ka per-request cost chhota (chhota model, chhota prompt), par fixed costs: data labelling/review, experiments, evals, serving, aur upkeep (drift, base upgrade pe re-train). Training compute aksar sabse chhota hissa. Comparison **cached** prompt ke against karo, kyunki prompt caching stable few-shot prefix ko ~10x sasta karta hai. Break-even = monthly fixed cost / (per-request bachat × 30). Kam volume pe prompt, bade volume pe fine-tune, aur sirf tab jab fine-tuned model eval gate pass kare.
:::

::: card
@q Open-weight model fine-tune karke ship karne se pehle licence mein kya dekhoge?
@a Open weights ≠ open source. Scale clauses (MAU ya revenue ki limit ke upar alag licence), naming/attribution (fine-tuned model ke naam mein base ka naam, "Built with ..."), acceptable use policy aur region restrictions, aur model-as-a-service clauses. Same family ke flagship aur chhote models ke licence alag ho sakte hain. Apache-2.0/MIT mein ye shartein nahi. Legal review pehle.
:::

::: quiz
@q Ek bank ka bot har hafte badalne wale circulars pe sawaalon ka jawab deta hai, aur compliance ko har jawab ka source chahiye. Sabse sahi approach?
@options
- Har hafte circulars pe model ko fine-tune karo
- Saare circulars ek baar system prompt mein likh do aur model kabhi mat badlo
- Bada reasoning model lo, use circulars khud pata honge
- RAG: circulars index karo, retrieval se laao, chunk id se cite karo
@answer 4
@explain Badalte facts aur citations RAG ka case hai: re-index minutes mein, source chunk id se. Weekly fine-tuning mehenga hai, facts reliably nahi sikhata aur source nahi de sakta. Ek fixed system prompt stale ho jaayega, aur model ki training mein bank ke naye circulars hote hi nahi, chahe model kitna bhi bada ho.
:::

::: quiz
@q LoRA mein 4096 x 2048 weight matrix pe rank r = 8 ka adapter hai. Kitne trainable parameters?
@options
- 49,152
- 65,536
- 8,388,608
- 16,384
@answer 1
@explain LoRA params = r(d + k) = 8 × (4096 + 2048) = 8 × 6144 = 49,152. 65,536 square 4096 x 4096 matrix ka answer hai, 8,388,608 poori matrix (4096 × 2048) hai jo full fine-tuning train karta, aur 16,384 sirf 8 × 2048 (A matrix) hai, B bhool gaye.
:::

::: quiz
@q Training ke baad LoRA adapter ko `W = W0 + BA` mein merge kiya. Inference pe kya hoga?
@options
- Output thoda alag aayega kyunki merge approximation hai
- Har token pe do extra matmuls lagenge, latency badhegi
- Output unmerged jaisa hi rahega aur model normal dense model ki tarah bina extra latency chalega
- Model ab doosre adapters ke saath ek batch mein mix ho sakta hai
@answer 3
@explain Matrix multiplication distributive hai: (W0 + BA)x = W0x + BAx, toh output same (ek hi precision pe). Merged model ek normal dense model hai, extra matmuls nahi. Merge ka nuksaan ulta hai: alag adapters wale requests ek batch mein mix karna mushkil, isliye multi-LoRA serving adapters unmerged rakhta hai.
:::

::: quiz
@q GRPO mein ek prompt ke chaar sampled jawabon ko reward 1.0, 1.0, 1.0, 1.0 mila. Is prompt se training ko kya signal milega?
@options
- Bahut strong positive signal, kyunki sab perfect hain
- Koi signal nahi: saare advantages (reward − mean) / std zero hain
- Negative signal, kyunki variance zero hai
- Signal reward model ke value estimate pe depend karega
@answer 2
@explain Group-relative advantage mein sab jawab mean ke barabar hain, toh har advantage zero: model ko kisi jawab ki taraf dhakelne ki wajah nahi. Isliye RFT un prompts pe kaam ka hai jahan base model kabhi sahi kabhi galat ho. GRPO mein alag value model hota hi nahi, aur zero variance pe "negative" signal ka koi matlab nahi.
:::

::: quiz
@q Fine-tuned model ne target slices pe 20 points jode, general held-out slice pe 25 points gira aur safety slice pe 15 points. Ye kis cheez ka sign hai?
@options
- Eval set chhota hai, ye sab noise hai
- Model underfit hai, aur epochs chahiye
- Reward hacking
- Catastrophic forgetting: narrow tuning ne baaki capabilities aur safety behaviour bigaad diye
@answer 4
@explain Target pe gain ke saath non-target aur safety ka bada girna forgetting ka classic pattern hai. Zyada epochs ise aur bura karenge. 25 aur 15 points itne bade hain ki noise kehna mushkil, aur reward hacking RL grader ki kamzori ka fayda uthane ko kehte hain, jo yahan scene nahi hai. Ilaaj: LoRA, kam epochs, general/safety data mixing, aur gate pe safety zero-drop rule.
:::

::: quiz
@q Classic distillation mein soft-target loss ko T² se multiply kyun karte hain?
@options
- Kyunki temperature T badhane se soft-target gradients lagbhag 1/T² se chhote ho jaate hain; T² unhe hard-label loss ke saath barabar scale pe laata hai
- Taaki teacher ki galtiyan student tak na pahunchein
- Taaki inference pe bhi high temperature use ho
- Kyunki student ka model size teacher ka 1/T² hota hai
@answer 1
@explain Hinton et al. ke hisaab se soft targets ke gradients 1/T² ke saath scale hote hain, isliye T² se multiply karke unka relative weight T badalne pe stable rehta hai. Inference pe student T = 1 pe chalta hai. T² ka teacher ki galtiyon ya model size se koi lena-dena nahi.
:::

::: quiz
@q Synthetic data pipeline mein ek generated example eval set ke ek sawaal se 4 shabdon ka exact sequence share karta hai. Use kya karna chahiye?
@options
- Rakh lo, synthetic data hai toh eval se koi farak nahi
- Eval set se woh sawaal hata do taaki training data poora rahe
- Training set se hatao (decontaminate), warna eval score jhootha badhega
- Dono rakh lo par epochs kam kar do
@answer 3
@explain Training data mein eval jaise examples ho toh model test "padh" leta hai aur held-out score jhootha upar jaata hai. Eval set frozen reference hai: use training data ke hisaab se badalna ulta hai. Epochs kam karne se leakage khatam nahi hota.
:::

::: quiz
@q Ek task pe cached few-shot prompt $0.002 per request hai, fine-tuned small model $0.0002 per request, aur fine-tune ka fixed cost (amortised data + upkeep) $1,800 per month. Lagbhag kis volume se fine-tune sasta padega?
@options
- 1,000 requests/day
- 33,000 requests/day
- 3,00,000 requests/day
- Kabhi nahi, prompt hamesha sasta hai
@answer 2
@explain Break-even = fixed / (30 × per-request bachat) = 1,800 / (30 × 0.0018) = 33,333 requests/day. Usse kam pe prompt sasta, zyada pe fine-tune. 1,000/day pe bachat sirf $54/month hai. "Kabhi nahi" galat hai kyunki per-request bachat positive hai, aur 3 lakh/day break-even se kaafi upar hai.
:::

::: quiz
@q RAG bot ke retrieval eval mein Recall@5 kam hai kyunki users internal product codes aur jargon use karte hain. Generator ek closed API model hai. Sabse sahi pehla kadam kya hoga?
@options
- Hybrid search (BM25 + vector) try karo, phir zarurat ho toh embedding model ya reranker ko apne (query, passage) pairs aur hard negatives pe fine-tune karo
- Generator model ko fine-tune karo
- Top-k 5 se 100 kar do, generator khud sahi chunk dhoondh lega
- Temperature kam karo
@answer 1
@explain Problem retrieval mein hai, generator mein nahi: generator tune karna bekaar (aur closed API pe shayad possible bhi nahi). Exact codes ke liye BM25 madad karta hai, aur jargon ke liye embedding/reranker ka fine-tune sasta aur reversible hai. Top-k 100 context lamba, mehenga aur noisy karta hai, aur temperature retrieval ko nahi chhoota.
:::

::: quiz
@q Team ek open-weight flagship model ko fine-tune karke apne SaaS mein "model as a service" bechna chahti hai. Ship karne se pehle sabse zaroori check?
@options
- Model ka parameter count
- Hugging Face pe downloads ki ginti
- Base model ka licence: scale, naming, use-policy aur model-as-a-service clauses
- Adapter file ka size
@answer 3
@explain Open weights ≠ open source: kai licences mein MAU/revenue limits, fine-tuned model ke naam ke rules, acceptable use policy aur model-as-a-service ke liye alag commercial licence hote hain, aur same family ke flagship aur chhote models ke licence alag ho sakte hain. Parameter count, downloads ya adapter size se ye legal risk pata nahi chalta.
:::
