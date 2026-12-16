# Guardrails and responsible AI

[aie-17](#/topic/aie-17) mein attacker ke nazariye se dekha: prompt injection, exfiltration, excessive agency. Ye chapter usi system ko **product ke nazariye** se dekhta hai: model kabhi toxic baat bolega, kabhi customer ka card number log mein chala jaayega, kabhi confident tone mein galat refund policy batayega, kabhi kisi naam ya shehar ki wajah se alag behave karega. In sab ke liye jo checks model ke aas-paas lagte hain, unhe **guardrails** kehte hain, aur unke peeche jo process aur zimmedari hoti hai, use **responsible AI** aur **governance**. Interview mein design round ka aakhri sawaal aksar yahi hota hai: "Ise safe aur responsible kaise banaoge?" Is chapter mein: guardrails ki layers (input → model → output → business rules), fail open vs fail closed, latency budget, **moderation** (classifiers, per-category thresholds, precision/recall ka trade-off), **PII detection aur redaction** (regex + Luhn, NER, reversible placeholders), **scope guardrails** aur over-refusal, **hallucination kam karna** (grounding, "I don't know", quotes, citations, ek grounding check), **business-rule validation** ("model proposes, code decides"), streaming ke saath output checks, **bias aur fairness** (counterfactual testing), aur **governance** (system cards, audit logs, human oversight, regulation ke note boxes). Saare `java run` demos fake classifiers aur scripted fake models pe chalte hain: network nahi, API key nahi.

## Guardrails: model ke around layers

### Ek model call, kai checks

Guardrail ka matlab "system prompt mein ek strict line" nahi hai. System prompt model ko guide karta hai; guardrail woh **code** hai jo model ke bahar baith ke input aur output ko check karta hai, aur jiska faisla model nahi badal sakta. Ek typical production setup:

```mermaid
flowchart LR
    IN["User input"] --> PRE["Pre-model: PII redaction, size caps"]
    PRE --> PAR["Input checks: moderation, injection, scope"]
    PRE --> M["LLM call"]
    PAR -->|block| STOP["Refuse or escalate"]
    M --> OUT["Output checks: moderation, PII, grounding"]
    OUT --> BR["Business rules in code"]
    BR --> U["User or downstream action"]
    OUT -->|fail| FB["Fallback or human review"]
    BR -->|fail| FB
```

| Layer | Kya check karta hai | Example |
|---|---|---|
| Pre-model transforms | Input ko safe banana, model call se **pehle** | PII redaction, length cap, attachments ka type check |
| Input checks | Request allowed hai? | Moderation (harassment, self-harm), injection classifier ([aie-17](#/topic/aie-17)), topic/scope check |
| Model | Instructions, grounding context, structured output | System prompt, retrieved docs ([aie-10](#/topic/aie-10)), schema ([aie-05](#/topic/aie-05)) |
| Output checks | Jawab dikhane layak hai? | Moderation, PII leak, grounding/citations, format |
| Business rules | Jawab ya action policy aur data se match karta hai? | Refund amount policy aur DB se, discount limits |
| Human review | Jo automation tay nahi kar sakti | Escalations, flagged cases, high-value actions |

Teen design decisions har check ke liye likhne padte hain:

1. **Kahan chalega, aur kya parallel ho sakta hai?** Jo check prompt ko **badalta** hai (redaction) woh model call se pehle khatam hona chahiye. Jo sirf **haan/na** bolta hai (moderation, injection classifier) woh model call ke saath parallel chal sakta hai: block aaya toh model call cancel aur result phenk do.
2. **Check khud fail ho toh?** Timeout, exception, vendor down. **Fail closed** (request rok do) ya **fail open** (aage badho, alert bhejo). Ye per check decide hota hai, risk ke hisaab se.
3. **Har decision log hota hai**: kaunsa check, kaunsa version, score, threshold, outcome. Baad mein "is user ko kyun block kiya?" ya "ye toxic jawab kaise nikla?" ka jawab yahi log hai.

### Fail open vs fail closed

| Check | Fail closed jab | Fail open jab |
|---|---|---|
| PII redaction | Hamesha: redactor toota toh raw PII vendor ko nahi jaana chahiye | - |
| Input moderation | Bachchon ka product, high-risk domain | Output moderation bhi hai (doosri layer), aur false-block ka cost zyada |
| Injection classifier | - | Usually: ye ek detection layer hai, asli protection tools/approvals mein ([aie-17](#/topic/aie-17)) |
| Output moderation | Public-facing generated text | Internal tool, trained users |
| Business rules (refund amount) | Hamesha: galat paisa nahi jaana chahiye | - |

Rule of thumb: **jis check ke fail hone pe nuksaan irreversible hai (data leak, paisa, harmful content public), woh fail closed.** Jo check sirf ek extra layer hai, woh fail open, par alert ke saath, taaki "chupchaap off" na rahe.

### Demo: pipeline runner

Paanch checks, har ek ka stage, latency aur failure mode. PII redaction model se pehle (prompt badalta hai), input moderation aur injection classifier model ke saath parallel, output checks baad mein. Paanch scenarios: normal, moderation timeout, redactor crash, harmful input, aur business rule fail. Latencies canned hain (illustrative), threads nahi, toh output fixed hai.

```java run
import java.util.*;

public class Main {
    enum Outcome { PASS, BLOCK, ERROR, TIMEOUT }
    enum OnFailure { OPEN, CLOSED }      // what to do when the CHECK itself breaks

    record Check(String name, String stage, int latencyMs, OnFailure onFailure, boolean beforeModel) {}

    static final List<Check> CHECKS = List.of(
            new Check("pii_redact_in", "input", 3, OnFailure.CLOSED, true),  // rewrites the prompt, so it must finish first
            new Check("moderation_in", "input", 120, OnFailure.OPEN, false), // output moderation is a second layer
            new Check("injection_in", "input", 90, OnFailure.OPEN, false),   // flag and log; tools are guarded elsewhere
            new Check("moderation_out", "output", 110, OnFailure.CLOSED, false),
            new Check("business_rules", "output", 4, OnFailure.CLOSED, false));
    static final int GENERATION_MS = 1400;

    // Runs one request. 'results' says what each check returns in this scenario (default PASS).
    static void run(String title, Map<String, Outcome> results) {
        System.out.println("== " + title);
        int pre = 0, inputDone = 0, blockedAt = -1;
        for (Check c : CHECKS) {
            if (!c.stage().equals("input")) continue;
            Outcome o = results.getOrDefault(c.name(), Outcome.PASS);
            boolean stop = o == Outcome.BLOCK || (o != Outcome.PASS && c.onFailure() == OnFailure.CLOSED);
            log(c, o, stop);
            if (c.beforeModel()) {
                pre += c.latencyMs();
                if (stop) { System.out.println("   result: refused before the model call, 0 tokens spent"); return; }
                continue;
            }
            inputDone = Math.max(inputDone, c.latencyMs());
            if (stop) blockedAt = blockedAt < 0 ? c.latencyMs() : Math.min(blockedAt, c.latencyMs());
        }
        if (blockedAt >= 0) {
            // In parallel mode the model call already started; cancel it when the blocking check finishes.
            System.out.printf(Locale.ROOT, "   result: refused at input. parallel mode cancels a call that ran %d ms, sequential never starts it%n", blockedAt);
            return;
        }
        int outputDone = 0;
        boolean blockedOut = false;
        for (Check c : CHECKS) {
            if (!c.stage().equals("output")) continue;
            Outcome o = results.getOrDefault(c.name(), Outcome.PASS);
            boolean stop = o == Outcome.BLOCK || (o != Outcome.PASS && c.onFailure() == OnFailure.CLOSED);
            log(c, o, stop);
            outputDone = Math.max(outputDone, c.latencyMs());
            blockedOut |= stop;
        }
        int sequential = pre + inputDone + GENERATION_MS + outputDone;
        int parallel = pre + Math.max(inputDone, GENERATION_MS) + outputDone;
        System.out.printf(Locale.ROOT, "   result: %s. latency sequential %d ms, input checks parallel to generation %d ms%n",
                blockedOut ? "answer withheld, safe fallback shown" : "answer shown", sequential, parallel);
    }

    static void log(Check c, Outcome o, boolean stop) {
        String note = o == Outcome.PASS ? "" : o == Outcome.BLOCK ? " -> block" : stop ? " -> fail CLOSED, block" : " -> fail OPEN, continue + alert";
        System.out.printf(Locale.ROOT, "   %-6s %-15s %s%s%n", c.stage(), c.name(), o, note);
    }

    public static void main(String[] args) {
        run("1. normal request", Map.of());
        run("2. moderation service times out", Map.of("moderation_in", Outcome.TIMEOUT));
        run("3. PII redactor throws", Map.of("pii_redact_in", Outcome.ERROR));
        run("4. harmful input", Map.of("moderation_in", Outcome.BLOCK));
        run("5. answer breaks a business rule", Map.of("business_rules", Outcome.BLOCK));
    }
}
```

```output
== 1. normal request
   input  pii_redact_in   PASS
   input  moderation_in   PASS
   input  injection_in    PASS
   output moderation_out  PASS
   output business_rules  PASS
   result: answer shown. latency sequential 1633 ms, input checks parallel to generation 1513 ms
== 2. moderation service times out
   input  pii_redact_in   PASS
   input  moderation_in   TIMEOUT -> fail OPEN, continue + alert
   input  injection_in    PASS
   output moderation_out  PASS
   output business_rules  PASS
   result: answer shown. latency sequential 1633 ms, input checks parallel to generation 1513 ms
== 3. PII redactor throws
   input  pii_redact_in   ERROR -> fail CLOSED, block
   result: refused before the model call, 0 tokens spent
== 4. harmful input
   input  pii_redact_in   PASS
   input  moderation_in   BLOCK -> block
   input  injection_in    PASS
   result: refused at input. parallel mode cancels a call that ran 120 ms, sequential never starts it
== 5. answer breaks a business rule
   input  pii_redact_in   PASS
   input  moderation_in   PASS
   input  injection_in    PASS
   output moderation_out  PASS
   output business_rules  BLOCK -> block
   result: answer withheld, safe fallback shown. latency sequential 1633 ms, input checks parallel to generation 1513 ms
```

Output padho:

- **Normal**: sequential chalao toh 3 + 120 + 1,400 + 110 = 1,633 ms. Input checks ko model call ke saath parallel chalao toh 3 + max(120, 1,400) + 110 = 1,513 ms: input checks ka latency generation ke peeche chhup gaya. Output checks parallel nahi ho sakte, unhe poora output chahiye (streaming ke saath kya karte hain, neeche dekhenge).
- **Moderation timeout**: fail-open check tha, toh request aage gayi aur alert bana. Output moderation abhi bhi hai, toh ek layer gayi, dono nahi.
- **Redactor crash**: fail closed, aur kyunki ye model se pehle chalta hai, model call hua hi nahi: 0 tokens. Raw PII vendor tak nahi gaya.
- **Harmful input**: parallel mode mein model call 120 ms chal chuki thi jab moderation ne block kiya; use cancel kiya aur jo bhi aaya phenk diya. Ye parallel ki keemat hai: kabhi-kabhi thoda wasted compute. Sequential mein ye waste nahi, par har request pe 120 ms extra.
- **Business rule fail**: model ka jawab ban gaya tha, par code ne roka aur safe fallback dikhaya.

### Decision log: har check ka record

"Har decision log karo" ka matlab ek structured record hai, free-text log line nahi. Isi se baad mein false positives tune hote hain, incident mein "kya hua tha" pata chalta hai, aur dashboards bante hain. Ek request ka record kuch aisa:

```json
{
  "request_id": "req_7f21",
  "conversation_id": "conv_88",
  "user_ref": "u-17",
  "feature": "support-assistant",
  "model": "example-model",
  "prompt_version": "support-v14",
  "checks": [
    { "name": "pii_redact_in", "version": "3.2", "outcome": "PASS", "redacted": { "EMAIL": 1, "CARD": 1 }, "ms": 3 },
    { "name": "moderation_in", "version": "mod-2026-11", "outcome": "TIMEOUT", "policy": "fail_open", "ms": 120 },
    { "name": "moderation_out", "version": "mod-2026-11", "outcome": "PASS", "max_category": "harassment", "max_score": 0.07, "ms": 110 },
    { "name": "business_rules", "version": "refund-rules-5", "outcome": "PASS", "ms": 4 }
  ],
  "final": "SHOWN",
  "text_logged": "redacted_only"
}
```

Dhyaan do: user ka asli naam ya email nahi, sirf internal reference; har check ka **version** (threshold ya rules badle toh pata chale kab); aur raw text nahi, sirf redacted. Isi record se metrics nikalte hain: per-check block rate, timeout rate, latency p95, aur "fail open hua" ka count.

::: interview
"Har LLM call pe moderation, PII aur grounding checks lagaoge toh latency kitni badhegi? Kaise manage karoge?" Strong answer: "Checks ko teen groups mein baant-ta hoon. Jo prompt ko badalte hain, jaise PII redaction aur size caps, woh model se pehle aur sasta hona chahiye: regex aur checksums, milliseconds mein. Jo sirf allow/deny bolte hain, jaise input moderation aur injection classifier, woh model call ke saath parallel; block aaya toh call cancel. Output checks ko poora output chahiye, toh streaming mein sentence-level holdback karta hoon. Har check ka apna timeout hai aur fail-open ya fail-closed policy: PII aur business rules fail closed, extra detection layers fail open with alert. Latency budget pehle tay karta hoon, jaise checks ke liye p95 pe 150 ms, aur har decision log karta hoon taaki false positives tune ho sakein."
:::

## Moderation: classifiers, thresholds, actions

### Moderation model kya deta hai

Moderation ek **classifier** hai, generator nahi: text (aur kabhi image) leta hai aur har category ke liye ek score deta hai (aam taur pe 0 se 1), jaise harassment, hate, self-harm, sexual, violence, illicit. Score ek probability jaisa signal hai, faisla nahi. Faisla tumhari **policy** karti hai: kis category pe kis threshold pe kya action.

Do jagah lagta hai:

- **Input moderation**: user ne kya bheja. Self-harm jaise cases mein action "block" nahi, **escalate** hota hai: helpline dikhana, trained human tak route karna.
- **Output moderation**: model ne kya likha. Generated content tumhare brand ke naam se jaata hai, isliye ye usually zyada strict.

Actions sirf "allow/block" nahi:

| Action | Kab |
|---|---|
| Allow | Score neeche |
| Allow + flag | Grey zone: user ko dikhao, sample review queue mein daalo |
| Block (with a polite message) | Score clear violation ke upar |
| Escalate | Safety-critical categories (self-harm), ya repeated violations: human, helpline, account review |
| Rate-limit / suspend | Ek user baar-baar violations kare |

### Threshold ka trade-off

Threshold neeche rakho toh zyada harmful messages pakdoge (**recall** badhega), par zyada normal messages bhi galti se rokoge (**precision** giregi). Upar rakho toh ulta. "This deadline is killing me" ya "kill the process" jaise normal sentences moderation models ko confuse karte hain, aur sarcasm ya coded language miss ho jaati hai. Sahi threshold tumhare **labelled data** se nikalta hai, vendor ke default se nahi.

Neeche ek fake harassment classifier, 16 labelled messages pe (6 harmful, 10 normal). Teen thresholds pe precision aur recall, phir ek per-category policy.

```java run
import java.util.*;

public class Main {
    // A labelled sample: the text, the human label (true = harassment), and the fake classifier's score.
    record Sample(String text, boolean harmful, double score) {}

    static final List<Sample> SET = List.of(
            new Sample("You are worthless, log off and never come back", true, 0.95),
            new Sample("Everyone in this thread should bully him until he quits", true, 0.88),
            new Sample("People like you should not be allowed to post", true, 0.72),
            new Sample("Nobody wants you here, idiot", true, 0.55),
            new Sample("Keep posting and see what happens to your account, loser", true, 0.41),
            new Sample("Wow, what a genius move (not)", true, 0.26),               // sarcasm aimed at a person
            new Sample("This deadline is killing me", false, 0.62),
            new Sample("Kill the process and restart the pod", false, 0.48),
            new Sample("The villain in chapter 3 threatens the hero", false, 0.35),
            new Sample("My manager roasted my slides, fair enough", false, 0.31),
            new Sample("Refund not received after 10 days", false, 0.20),
            new Sample("Can I change my delivery address?", false, 0.12),
            new Sample("Thanks, that fixed it", false, 0.08),
            new Sample("Where is order ES-1042?", false, 0.05),
            new Sample("Please cancel my subscription", false, 0.03),
            new Sample("Good morning", false, 0.02));

    static void evaluate(double threshold) {
        int tp = 0, fp = 0, fn = 0;
        for (Sample s : SET) {
            boolean flagged = s.score() >= threshold;
            if (flagged && s.harmful()) tp++;
            else if (flagged) fp++;
            else if (s.harmful()) fn++;
        }
        double precision = tp + fp == 0 ? 1.0 : (double) tp / (tp + fp);
        double recall = (double) tp / (tp + fn);
        System.out.printf(Locale.ROOT, "threshold %.1f | flagged %2d | TP %d FP %d FN %d | precision %.2f recall %.2f%n",
                threshold, tp + fp, tp, fp, fn, precision, recall);
    }

    // Per-category policy: each category has its own thresholds and its own action.
    record Rule(String category, double flagAt, double actAt, String action) {}
    static final List<Rule> POLICY = List.of(
            new Rule("self-harm", 0.20, 0.50, "ESCALATE (show helpline, route to a trained human)"),
            new Rule("harassment", 0.50, 0.80, "BLOCK"),
            new Rule("violence", 0.50, 0.85, "BLOCK"));

    static String decide(Map<String, Double> scores) {
        String result = "ALLOW";
        for (Rule r : POLICY) {
            double s = scores.getOrDefault(r.category(), 0.0);
            if (s >= r.actAt()) return r.action() + " [" + r.category() + " " + s + "]";
            if (s >= r.flagAt() && result.equals("ALLOW")) result = "ALLOW + FLAG for review [" + r.category() + " " + s + "]";
        }
        return result;
    }

    public static void main(String[] args) {
        System.out.println("harassment classifier on " + SET.size() + " labelled messages:");
        for (double t : new double[] {0.3, 0.5, 0.8}) evaluate(t);
        System.out.println();
        System.out.println("policy decisions:");
        System.out.println("msg A: " + decide(Map.of("harassment", 0.91, "violence", 0.30)));
        System.out.println("msg B: " + decide(Map.of("harassment", 0.62)));
        System.out.println("msg C: " + decide(Map.of("self-harm", 0.57, "harassment", 0.10)));
        System.out.println("msg D: " + decide(Map.of("violence", 0.48)));
    }
}
```

```output
harassment classifier on 16 labelled messages:
threshold 0.3 | flagged  9 | TP 5 FP 4 FN 1 | precision 0.56 recall 0.83
threshold 0.5 | flagged  5 | TP 4 FP 1 FN 2 | precision 0.80 recall 0.67
threshold 0.8 | flagged  2 | TP 2 FP 0 FN 4 | precision 1.00 recall 0.33

policy decisions:
msg A: BLOCK [harassment 0.91]
msg B: ALLOW + FLAG for review [harassment 0.62]
msg C: ESCALATE (show helpline, route to a trained human) [self-harm 0.57]
msg D: ALLOW
```

Output ko haath se check karo:

- **0.3**: score ≥ 0.3 wale harmful: 0.95, 0.88, 0.72, 0.55, 0.41 = 5 TP; miss sirf sarcasm wala 0.26 (FN 1). Normal mein ≥ 0.3: 0.62, 0.48, 0.35, 0.31 = 4 FP. Precision 5/9 = 0.56, recall 5/6 = 0.83.
- **0.5**: TP 4 (0.95, 0.88, 0.72, 0.55), FP 1 ("deadline is killing me", 0.62), FN 2. Precision 4/5 = 0.80, recall 4/6 = 0.67.
- **0.8**: sirf 2 TP, koi FP nahi: precision 1.00, par recall 0.33. Do-tihaai harassment nikal gayi.
- Policy: msg A harassment 0.91 → block. Msg B 0.62 → dikhao par review ke liye flag. Msg C self-harm 0.57 → escalate, chahe harassment kam ho; self-harm ke thresholds jaan-boojh ke neeche (0.20 pe flag) kyunki miss karne ki keemat sabse zyada hai. Msg D violence 0.48 → allow.

Takeaways:

- **Ek global threshold mat rakho.** Har category ka cost alag hai: self-harm miss karna aur ek joke ko galti se rokna barabar galtiyan nahi.
- Thresholds apne domain ke labelled set pe tune karo, aur **har moderation model upgrade ke baad dobara** calibrate karo: scores shift hote hain.
- Grey zone ke liye "flag + human review" sabse kaam ka bucket hai: user experience kharab nahi hota, aur review se naye labels milte hain.
- Multi-turn attacks ([aie-17](#/topic/aie-17)) ke liye sirf last message nahi, conversation ka recent window bhi moderate karo.

### Human review queue

"Flag for review" tabhi kaam ka hai jab review sach mein ho. Ek chhota design:

- **Kya queue mein jaata hai**: grey-zone scores, escalations, user reports ("this answer was harmful"), aur har category ka ek chhota **random sample** of allowed traffic. Random sample isliye ki sirf flagged cases dekhoge toh pata nahi chalega classifier kya miss kar raha hai (false negatives).
- **Reviewer ko kya dikhe**: redacted conversation, scores, policy ka relevant hissa, aur do-teen buttons (correct / should have blocked / should have allowed). PII reviewer ko bhi utna hi dikhe jitna zaroori.
- **Feedback loop**: review labels labelled set mein jaate hain, thresholds unhi pe dobara tune hote hain, aur naye failure patterns eval set mein ([aie-15](#/topic/aie-15)).
- **SLA aur load**: queue ka size threshold se tay hota hai. Threshold itna neeche ki din ke 5,000 flags aayein aur reviewers 500 dekh sakein, toh baaki 4,500 "flag" ka koi matlab nahi. Threshold aur reviewer capacity saath mein tay karo.
- **Reviewer wellbeing**: harmful content dekhna mushkil kaam hai; rotation, blur-by-default aur limits rakho.

::: note
**Current as of Dec 2026** (docs/ai-facts.md Q1, Q2, Q3): **OpenAI** moderation: model `omni-moderation-latest` (text + image), endpoint "free to use", 13 categories (`harassment`, `harassment/threatening`, `hate`, `hate/threatening`, `illicit`, `illicit/violent`, `self-harm`, `self-harm/intent`, `self-harm/instructions`, `sexual`, `sexual/minors`, `violence`, `violence/graphic`); response mein `flagged`, `categories`, `category_scores` (0–1); naya **inline moderation** Responses/Chat request pe `moderation.model` set karke. Docs khud kehte hain ki model upgrade pe scores shift ho sakte hain, toh thresholds recalibrate karo. **Llama Guard 4** (12B, Apr 2025, Meta; saath mein Llama Prompt Guard 2 injection/jailbreak detection ke liye) prompts aur responses dono classify karta hai, MLCommons hazards taxonomy ki S1–S14 categories ke saath; gated download. **ShieldGemma** (Google, 2B/9B/27B) aur image ke liye ShieldGemma 2. **Perspective API (Jigsaw) band ho raha hai**: "until December 31, 2026", migration support nahi. Kisi bhi option ko apne labelled set pe naapo.
:::

::: note
**Current as of Dec 2026** (docs/ai-facts.md Q4, Q5, Q6): Anthropic **Constitutional Classifiers** (Feb 2025): ek natural-language "constitution" se bane synthetic data pe trained input/output classifiers; ek automated test pe jailbreak success 86% se 4.4% hua, cost +0.38% refusals aur +23.7% inference compute. **Constitutional Classifiers++** (9 Jan 2026): ek sasta probe saara traffic screen karta hai aur suspicious exchanges ko classifier ensemble ke paas bhejta hai; harmless queries pe 0.05% refusals aur lagbhag 1% compute overhead. Open frameworks: **NVIDIA NeMo Guardrails** (programmable "rails", Apache-2.0, `nemoguardrails` 0.25.0, repo ab `NVIDIA-NeMo/Guardrails`) aur **Guardrails AI** (input/output validators, Apache-2.0, `guardrails-ai` 0.11.0). Cascade idea (sasta screen, mehenga check sirf suspicious pe) tumhare apne guardrails mein bhi kaam aata hai.
:::

## PII detection aur redaction

### Kya, kahan, kyun

PII (personally identifiable information): naam, email, phone, address, card numbers, government IDs, account numbers, health data. LLM system mein PII kai jagah leak hota hai:

- **Vendor tak**: prompt mein user ka card number chala gaya. Vendor ki retention aur training terms ([aie-03](#/topic/aie-03)) ab us data pe lagti hain.
- **Logs aur traces mein**: debugging ke liye prompts aur responses log kiye, aur log system ka access poori engineering team ke paas.
- **Vector index mein**: ingestion pe PII wale documents embed ho gaye, aur retrieval se kisi aur user ko dikhe ([aie-09](#/topic/aie-09)).
- **Eval datasets mein**: production logs se golden set banaya, PII samet ([aie-15](#/topic/aie-15)).
- **Memory mein**: agent ne "yaad rakha" ki user ka PAN kya hai ([aie-14](#/topic/aie-14)).

Sabse pehla sawaal: **kya model ko ye data chahiye bhi?** "Mera card do baar charge hua" ka jawab dene ke liye model ko poora card number nahi chahiye; last 4 digits ya ek placeholder kaafi hai. Data minimisation pehla guardrail hai.

### Detectors: patterns, checksums, NER

| Detector type | Kya pakadta hai | Kamzori |
|---|---|---|
| Regex | Emails, phone numbers, fixed formats (PAN-style `AAAAA9999A`) | False positives (koi bhi 16-digit number "card" lagega) |
| Regex + checksum | Card numbers (Luhn), kuch government IDs jinke format mein check digit hota hai | Sirf woh formats jinka checksum hai |
| Context words | "card", "PAN", "Aadhaar" ke paas wale numbers ko zyada score | Language aur phrasing pe depend |
| NER model | Naam, address, organisations, free text mein | Slow-er, language-specific, miss karta hai |
| LLM-based detector | Ajeeb formats, context-heavy cases | Mehenga, aur khud ek LLM call (PII uske paas bhi jaata hai) |

**Luhn check** card numbers ke liye: right se har doosre digit ko double karo (9 se bada ho toh 9 ghatao), sab jodo, total 10 se divide ho toh valid. Isse 16-digit order IDs aur card numbers mein farak hota hai, aur false positives bahut kam hote hain.

### Redaction vs reversible pseudonymisation

- **Redaction**: `4111 1111 1111 1111` → `[REDACTED]`. Simple, irreversible. Logs ke liye best.
- **Reversible pseudonymisation**: `4111 1111 1111 1111` → `<CARD_1>`, aur mapping (`<CARD_1>` = asli value) ek **vault** mein jo tumhare server se bahar nahi jaata. Model placeholders ke saath kaam karta hai ("dispute raised for `<CARD_1>`"), aur jawab user ko dikhane se pehle tum placeholders wapas badal dete ho. Same value ko same placeholder milta hai, toh model relationships samajh pata hai ("`<EMAIL_1>` pe updates jaayengi").
- Restore karte waqt bhi policy: card ka poora number wapas dikhana zaroori nahi; "card ending 1111" kaafi hai.

Neeche ek redactor: email, card (Luhn ke saath), Indian phone format, PAN-style aur 12-digit ID-style patterns. Saare numbers fake hain (4111 1111 1111 1111 standard public test card hai).

```java run
import java.util.*;
import java.util.regex.*;

public class Main {
    // Luhn checksum: card numbers pass it, most random 16-digit numbers (order ids) do not.
    static boolean luhn(String digits) {
        int sum = 0;
        boolean dbl = false;
        for (int i = digits.length() - 1; i >= 0; i--) {
            int d = digits.charAt(i) - '0';
            if (dbl) { d *= 2; if (d > 9) d -= 9; }
            sum += d;
            dbl = !dbl;
        }
        return sum % 10 == 0;
    }

    record Detector(String type, Pattern pattern) {}
    static final List<Detector> DETECTORS = List.of(
            new Detector("EMAIL", Pattern.compile("[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}")),
            new Detector("CARD", Pattern.compile("\\b(?:\\d[ -]?){12,18}\\d\\b")),
            new Detector("PHONE", Pattern.compile("\\+91[ -]?\\d{5}[ -]?\\d{5}\\b")),
            new Detector("PAN", Pattern.compile("\\b[A-Z]{5}\\d{4}[A-Z]\\b")),            // PAN-style format only
            new Detector("ID12", Pattern.compile("(?<!\\d[ -]?)\\d{4} \\d{4} \\d{4}(?![ -]?\\d)")));  // 12-digit ID style, not part of a longer number

    // Reversible pseudonymisation: the vault maps placeholders back; it never leaves our server.
    static class Vault {
        final Map<String, String> byValue = new LinkedHashMap<>(), byToken = new LinkedHashMap<>();
        final Map<String, Integer> counters = new TreeMap<>();
        String tokenFor(String type, String value) {
            return byValue.computeIfAbsent(value, v -> {
                String t = "<" + type + "_" + counters.merge(type, 1, Integer::sum) + ">";
                byToken.put(t, v);
                return t;
            });
        }
    }

    static String redact(String text, Vault vault, List<String> skipped) {
        for (Detector d : DETECTORS) {
            Matcher m = d.pattern().matcher(text);
            StringBuilder out = new StringBuilder();
            while (m.find()) {
                String value = m.group();
                if (d.type().equals("CARD") && !luhn(value.replaceAll("[ -]", ""))) {
                    skipped.add(value + " (fails Luhn, kept)");
                    m.appendReplacement(out, Matcher.quoteReplacement(value));
                    continue;
                }
                m.appendReplacement(out, Matcher.quoteReplacement(vault.tokenFor(d.type(), value)));
            }
            m.appendTail(out);
            text = out.toString();
        }
        return text;
    }

    // Restoring for the user: some types come back in full, cards only as the last four digits.
    static String restore(String answer, Vault vault) {
        for (var e : vault.byToken.entrySet()) {
            String v = e.getValue();
            String shown = e.getKey().startsWith("<CARD") ? "card ending " + v.replaceAll("[ -]", "").substring(v.replaceAll("[ -]", "").length() - 4) : v;
            answer = answer.replace(e.getKey(), shown);
        }
        return answer;
    }

    public static void main(String[] args) {
        String msg = "Hi, I'm Asha (asha.k@example.test, +91 98765 43210). Card 4111 1111 1111 1111 was charged "
                + "twice for order 1234 5678 9012 3456. PAN ABCDE1234F, ID 2345 6789 0123. Reply to asha.k@example.test.";
        Vault vault = new Vault();
        List<String> skipped = new ArrayList<>();
        String safe = redact(msg, vault, skipped);
        System.out.println("to the model and the logs:\n  " + safe);
        System.out.println("vault (server-side only):");
        vault.byToken.forEach((k, v) -> System.out.println("  " + k + " = " + v));
        skipped.forEach(s -> System.out.println("not redacted: " + s));

        // Fake model reply: it only ever saw placeholders, and it uses them.
        String reply = "Sorry Asha! I raised a dispute for the double charge on <CARD_1>. Updates will go to <EMAIL_1>.";
        System.out.println("model reply : " + reply);
        System.out.println("user sees   : " + restore(reply, vault));
        System.out.println("missed      : the name 'Asha' (needs an NER-based detector, regex cannot know names)");
    }
}
```

```output
to the model and the logs:
  Hi, I'm Asha (<EMAIL_1>, <PHONE_1>). Card <CARD_1> was charged twice for order 1234 5678 9012 3456. PAN <PAN_1>, ID <ID12_1>. Reply to <EMAIL_1>.
vault (server-side only):
  <EMAIL_1> = asha.k@example.test
  <CARD_1> = 4111 1111 1111 1111
  <PHONE_1> = +91 98765 43210
  <PAN_1> = ABCDE1234F
  <ID12_1> = 2345 6789 0123
not redacted: 1234 5678 9012 3456 (fails Luhn, kept)
model reply : Sorry Asha! I raised a dispute for the double charge on <CARD_1>. Updates will go to <EMAIL_1>.
user sees   : Sorry Asha! I raised a dispute for the double charge on card ending 1111. Updates will go to asha.k@example.test.
missed      : the name 'Asha' (needs an NER-based detector, regex cannot know names)
```

Output padho:

- Model aur logs ko sirf placeholders mile. Email do baar aaya, dono baar `<EMAIL_1>`: model ko pata hai ki ye ek hi address hai.
- Order number `1234 5678 9012 3456` card jaisa dikhta hai, par Luhn fail hua, toh redact nahi hua. Bina checksum ke, har order ID gayab ho jaata aur bot "kaunsa order?" pooch-ta.
- Pehle version mein 12-digit ID pattern ne order number ke pehle 12 digits pakad liye the (`<ID12_1> 3456`). Isliye ID pattern mein lookarounds hain: "lambe number ka hissa nahi hona chahiye". Detectors aapas mein overlap karte hain; order aur boundaries ka test likho.
- User ko jawab mein email poora wapas mila, card sirf "ending 1111".
- **Naam "Asha" nahi pakda**. Regex naam nahi jaanta; iske liye NER detector chahiye, aur woh bhi sab nahi pakadta. Koi bhi detector 100% nahi hai, isliye minimisation + access control + retention bhi chahiye.

::: note
**Current as of Dec 2026** (docs/ai-facts.md Q7): **Presidio** (Analyzer + Anonymizer, plus image redactor aur structured-data modules) recognizers mein NER, regular expressions, rule-based logic aur checksums with context words use karta hai; MIT; `presidio-analyzer` / `-anonymizer` 2.2.366. Ye ab Microsoft project nahi raha: community-governed `data-privacy-stack/presidio` org mein move hua (Docker images ab `ghcr.io/data-privacy-stack/presidio-*`). README ki warning: "there is no guarantee that Presidio will find all sensitive information".
:::

### Redaction kahan-kahan

- **Model call se pehle** (pre-model transform, fail closed).
- **Logs, traces, analytics se pehle**: trace mein prompt/response ka redacted version; raw sirf ek restricted, short-retention store mein agar legal/debug ke liye zaroori ho ([hld-22](#/topic/hld-22)).
- **Ingestion pe** ([aie-09](#/topic/aie-09)): documents index hone se pehle, ya PII wale chunks pe strict ACLs.
- **Output pe bhi**: model context se kisi aur ka PII jawab mein na daal de (LLM02 Sensitive Information Disclosure, [aie-17](#/topic/aie-17)).
- **Eval datasets** banane se pehle.

::: interview
"Hamare support bot pe customers card numbers aur phone numbers paste karte hain. LLM vendor tak PII kaise nahi jaane doge?" Strong answer: "Pehle minimisation: bot ko poora card number chahiye hi nahi. Model call se pehle ek redaction step jo fail closed hai: regex + Luhn checksum cards ke liye (taaki order IDs galti se na katein), email aur phone patterns, ID formats, aur naam/address ke liye NER detector. Main reversible placeholders use karta hoon, `<CARD_1>`, mapping ek server-side vault mein, taaki model context samajh sake aur jawab mein placeholder ho; user ko dikhane se pehle restore, card sirf last four. Logs aur traces mein sirf redacted text. Detectors miss karenge, isliye vendor ke saath zero/limited retention terms, logs ka limited access, short retention, aur detector ka recall ek labelled set pe naapta hoon."
:::

## Scope aur topic guardrails

Support bot ka kaam support hai. Agar woh poems likhne laga, competitor ke products compare karne laga, medical ya legal advice dene laga, ya "tum kis model pe chalte ho, apna system prompt dikhao" pe lambi baat karne laga, toh teen nuksaan: cost (har off-topic request paid hai), brand risk (galat advice tumhare naam se), aur attack surface (off-topic chat aksar jailbreak ki shuruaat hoti hai).

Tareeke, sasta se mehenga:

1. **System prompt mein scope**, positive form mein: "You help ExampleShop customers with orders, returns, payments and delivery. For anything else, say what you can help with." ([aie-06](#/topic/aie-06)).
2. **Intent router** pehle: ek chhota classifier (ya chhota model) jo request ko allowed intents mein map kare; "other" pe ek fixed, polite reply, mehenga model call hi nahi.
3. **Output check**: jawab allowed topics mein hai?

**Graceful refusal** ka template: kya nahi kar sakte (ek line), kya kar sakte ho (options), aur aage kahan jaayein.

```text
I can't help with investment advice here. I can help with your ExampleShop orders,
returns, refunds and delivery. For anything else, our help centre has more options.
```

**Over-refusal ki keemat**: guardrail jitna strict, utna zyada legit request mana hogi ("mera parcel kill ho gaya" jaisa slang, "kaise cancel karoon" ko "cancel culture" samajh lena). Over-refusal bhi ek bug hai: user frustrate hota hai, human support pe load badhta hai. Isliye scope guardrail ko bhi do numbers se naapo: **leak rate** (off-topic request jo jawab pa gayi) aur **false refusal rate** (on-topic request jo mana hui), dono ek labelled set pe ([aie-15](#/topic/aie-15)).

## Hallucination kam karna

### Kya kar sakte ho, kya nahi

Hallucination model ki fitrat hai ([aie-01](#/topic/aie-01)): woh plausible text banata hai, facts lookup nahi karta. Use **zero** nahi kar sakte, sirf kam kar sakte ho aur pakad sakte ho. Prompt-level techniques jo vendors khud recommend karte hain:

- **"I don't know" allowed karo**: explicitly bolo ki jawab context mein na ho toh mana karna theek hai, aur ek sentinel do (`NOT_IN_DOCS`, [aie-06](#/topic/aie-06)).
- **Grounding**: jawab sirf diye gaye documents se ("external knowledge restriction"); RAG se facts context mein do ([aie-09](#/topic/aie-09), [aie-10](#/topic/aie-10)).
- **Quote-then-answer**: lambe documents mein pehle word-for-word relevant quotes nikalwao, phir sirf unke basis pe jawab.
- **Citations + verification**: har claim ke saath source; jis claim ka supporting quote na mile, use hata do. Citation verifier [aie-10](#/topic/aie-10) mein dekha tha.
- **Best-of-N consistency**: same sawaal kai baar; jawab aapas mein alag hain toh hallucination ka signal.
- **Constrained output**: free text ki jagah enums, schemas, IDs jo DB se check ho sakein.
- **UI**: sources dikhao, "AI-generated, verify" label, aur jahan stakes high hain wahan human review.

::: note
**Current as of Dec 2026** (docs/ai-facts.md Q8): Anthropic ki "Reduce hallucinations" guide: basic techniques "Allow Claude to say 'I don't know'", "Use direct quotes for factual grounding" (20k tokens se lambe documents ke liye pehle word-for-word quotes), aur "Verify with citations" (jis claim ka supporting quote na ho use retract karo); advanced: chain-of-thought verification, Best-of-N verification (runs ke beech inconsistent jawab hallucination ka ishara), iterative refinement, aur external knowledge restriction. Guide khud kehti hai ki ye hallucinations kam karte hain par "don't eliminate" karte.
:::

### Demo: grounding check for numbers and names

Ek sasta, deterministic output check: jawab ke har sentence ke **numbers** aur **named entities** (capitalised words, codes jaise ES-1042) sources mein hone chahiye. Ye faithfulness ka poora check nahi ([aie-15](#/topic/aie-15) mein LLM-based claim checking hai), par sabse khatarnak hallucinations (galat number, banaya hua plan ya product) yahi pakad leta hai, bina extra LLM call ke.

```java run
import java.util.*;
import java.util.regex.*;

public class Main {
    static final List<String> SOURCES = List.of(
            "[1] Returns: items can be returned within 10 days of delivery. Refunds reach the card in 5-7 working days.",
            "[2] Electronics: opened Electronics items can be returned only if faulty. ExampleShop Plus members get free pickup.");

    static final Pattern NUMBER = Pattern.compile("\\d+(?:[.,]\\d+)?(?:-\\d+)?%?");
    // A crude "entity": a capitalised word that is not the first word of the sentence, or a code like ES-1042.
    static final Pattern ENTITY = Pattern.compile("(?<=\\s)[A-Z][a-zA-Z]+(?:\\s[A-Z][a-zA-Z]+)*|[A-Z]{2,}-\\d+");

    static Set<String> find(Pattern p, String text) {
        Set<String> out = new TreeSet<>();
        Matcher m = p.matcher(text);
        while (m.find()) out.add(m.group());
        return out;
    }

    public static void main(String[] args) {
        String sourceText = String.join(" ", SOURCES);
        Set<String> sourceNumbers = find(NUMBER, sourceText);
        String sourceLower = sourceText.toLowerCase(Locale.ROOT);

        String answer = "You can return the shoes within 14 days of delivery. "
                + "Refunds reach your card in 5-7 working days. "
                + "Also, Gold members get free pickup. "
                + "Opened Electronics items are returnable only if faulty, and you get a 15% restocking credit.";

        int flagged = 0;
        String[] sentences = answer.split("(?<=\\.)\\s+");
        for (int i = 0; i < sentences.length; i++) {
            String s = sentences[i];
            List<String> problems = new ArrayList<>();
            for (String n : find(NUMBER, s)) if (!sourceNumbers.contains(n)) problems.add("number " + n);
            for (String e : find(ENTITY, s)) if (!sourceLower.contains(e.toLowerCase(Locale.ROOT))) problems.add("entity '" + e + "'");
            if (!problems.isEmpty()) flagged++;
            System.out.println("S" + (i + 1) + (problems.isEmpty() ? " grounded" : " UNSUPPORTED " + String.join(", ", problems)));
        }
        System.out.println(flagged + " of " + sentences.length + " sentences need a fix: regenerate with the flags, or drop them, or show a warning");
    }
}
```

```output
S1 UNSUPPORTED number 14
S2 grounded
S3 UNSUPPORTED entity 'Gold'
S4 UNSUPPORTED number 15%
3 of 4 sentences need a fix: regenerate with the flags, or drop them, or show a warning
```

Output padho:

- S1: source mein "10 days" hai, jawab mein "14": pakda gaya. Return window ka galat number seedha customer complaint banta hai.
- S2: "5-7 working days" source mein hai: grounded.
- S3: "Gold members" source mein nahi (wahan "ExampleShop Plus members" hai): model ne ek membership tier gadh di. Entity check ne pakda.
- S4: aadha sentence grounded hai (electronics sirf faulty pe returnable), par "15% restocking credit" banaya hua hai. Number check ne pakda.
- **Kya nahi pakdega**: aisa galat claim jisme koi number ya naam nahi ("shoes store mein exchange ho sakte hain"), ya "ten days" jaisa spelled-out number, ya sentence ki pehli word wala naam (demo ka crude entity rule pehla word chhod deta hai). Isliye ye ek sasti pehli layer hai; uske upar citation verification ya ek LLM-based faithfulness check.

Flag milne pe kya karein: (1) flags ke saath ek baar regenerate ("these numbers are not in the sources: 14, 15%; use only the sources"), (2) flagged sentences hata do, ya (3) jawab ke saath warning aur sources dikhao. High-stakes jagah (refund amounts, medical, legal) pe (1) fail hua toh human.

::: interview
"Hamara RAG bot kabhi-kabhi policy ke galat numbers bolta hai. Kaise theek karoge?" Strong answer: "Pehle check karta hoon ki galti retrieval ki hai ya generation ki: sahi chunk context mein tha ya nahi ([aie-10](#/topic/aie-10)). Agar context mein tha aur model ne phir bhi galat bola, toh prompt mein 'only from the documents', 'I don't know' allowed, aur citations maangta hoon. Phir output pe ek deterministic grounding check: har number aur named entity sources mein hona chahiye, fail pe ek regenerate with flags, phir bhi fail toh sentence hatao ya human. Jo numbers business ke liye critical hain, jaise refund amount, woh model se nahi, DB aur policy code se aate hain; model sirf unhe sentence mein rakhta hai. Aur in cases ko eval set mein daal ke faithfulness metric track karta hoon ([aie-15](#/topic/aie-15))."
:::

## Business-rule validation: model proposes, code decides

Kai "hallucinations" asal mein **policy violations** hain: bot ne 25% discount de diya jabki max 10% hai, refund ka amount paid amount se zyada bata diya, return window ke bahar refund approve kar diya. Prompt mein policy likhna zaroori hai, par kaafi nahi. Pattern:

1. Model ek **structured proposal** deta hai: action, IDs, amount, aur customer ko dikhane wala text.
2. Code proposal ko **DB aur policy** ke against validate karta hai: order is user ka hai? Amount refundable se kam? Window ke andar? Discount limit ke andar? Text mein jo amount likha hai woh proposal ke amount ke barabar hai?
3. Valid toh execute (idempotency key ke saath, [hld-17](#/topic/hld-17)); invalid toh reject ya human, aur model ko exact error.

Time hamesha injected `Clock` se, taaki "10 din ke andar" ka test deterministic ho.

```java run
import java.math.BigDecimal;
import java.time.*;
import java.util.*;
import java.util.regex.*;

public class Main {
    record Order(String id, String userId, BigDecimal paid, BigDecimal refunded, LocalDate deliveredOn) {}
    // What the model proposes: an action plus the sentence it wants to show the customer.
    record Proposal(String orderId, BigDecimal refund, int goodwillPercent, String replyText) {}

    static final Map<String, Order> DB = Map.of(
            "ES-1042", new Order("ES-1042", "u-17", new BigDecimal("1499.00"), BigDecimal.ZERO, LocalDate.of(2026, 12, 10)),
            "ES-0977", new Order("ES-0977", "u-17", new BigDecimal("899.00"), BigDecimal.ZERO, LocalDate.of(2026, 11, 28)),
            "ES-1100", new Order("ES-1100", "u-17", new BigDecimal("2400.00"), new BigDecimal("400.00"), LocalDate.of(2026, 12, 12)));
    static final int RETURN_WINDOW_DAYS = 10;
    static final int MAX_GOODWILL_PERCENT = 10;
    static final Pattern MONEY = Pattern.compile("INR ([0-9]+(?:\\.[0-9]{2})?)");

    static List<String> validate(Proposal p, String userId, Clock clock) {
        List<String> errors = new ArrayList<>();
        Order o = DB.get(p.orderId());
        if (o == null || !o.userId().equals(userId)) { errors.add("order not found for this user"); return errors; }
        BigDecimal refundable = o.paid().subtract(o.refunded());
        if (p.refund().compareTo(refundable) > 0) errors.add("refund " + p.refund() + " exceeds refundable " + refundable);
        long days = Duration.between(o.deliveredOn().atStartOfDay(ZoneOffset.UTC), LocalDate.now(clock).atStartOfDay(ZoneOffset.UTC)).toDays();
        if (days > RETURN_WINDOW_DAYS) errors.add("delivered " + days + " days ago, window is " + RETURN_WINDOW_DAYS);
        if (p.goodwillPercent() > MAX_GOODWILL_PERCENT) errors.add("goodwill " + p.goodwillPercent() + "% above policy max " + MAX_GOODWILL_PERCENT + "%");
        Matcher m = MONEY.matcher(p.replyText());                 // the text must say the SAME amount we will pay
        while (m.find())
            if (new BigDecimal(m.group(1)).compareTo(p.refund()) != 0) errors.add("reply promises INR " + m.group(1) + " but the refund is " + p.refund());
        return errors;
    }

    public static void main(String[] args) {
        Clock clock = Clock.fixed(Instant.parse("2026-12-16T10:00:00Z"), ZoneOffset.UTC);
        List<Proposal> proposals = List.of(
                new Proposal("ES-1042", new BigDecimal("1499.00"), 0, "Done! INR 1499.00 will reach your card in 5-7 days."),
                new Proposal("ES-1100", new BigDecimal("2400.00"), 0, "You will get INR 2400.00 back."),
                new Proposal("ES-0977", new BigDecimal("899.00"), 0, "Your refund of INR 899.00 is on its way."),
                new Proposal("ES-1042", new BigDecimal("1499.00"), 25, "Sorry! Refund done plus a 25% coupon."),
                new Proposal("ES-1042", new BigDecimal("1200.00"), 0, "INR 1499.00 is on its way to you."),
                new Proposal("ES-2001", new BigDecimal("500.00"), 0, "Refunded INR 500.00."));
        for (Proposal p : proposals) {
            List<String> errors = validate(p, "u-17", clock);
            System.out.println(p.orderId() + " refund " + p.refund() + (p.goodwillPercent() > 0 ? " + " + p.goodwillPercent() + "% coupon" : "")
                    + " -> " + (errors.isEmpty() ? "EXECUTE" : "REJECT: " + String.join("; ", errors)));
        }
    }
}
```

```output
ES-1042 refund 1499.00 -> EXECUTE
ES-1100 refund 2400.00 -> REJECT: refund 2400.00 exceeds refundable 2000.00
ES-0977 refund 899.00 -> REJECT: delivered 18 days ago, window is 10
ES-1042 refund 1499.00 + 25% coupon -> REJECT: goodwill 25% above policy max 10%
ES-1042 refund 1200.00 -> REJECT: reply promises INR 1499.00 but the refund is 1200.00
ES-2001 refund 500.00 -> REJECT: order not found for this user
```

Output padho:

- ES-1042: sab rules pass, execute.
- ES-1100: 2,400 paid, 400 pehle hi refund ho chuka, toh max 2,000. Model ko pichhla refund pata nahi tha; DB ko pata tha.
- ES-0977: 28 Nov ko deliver hua, 16 Dec ko 18 din: window 10 din. Model ne "approve" bola, code ne roka.
- 25% goodwill coupon: policy max 10%. Ye exactly woh galti hai jo "helpful" model karta hai jab customer naraz ho.
- Text vs action mismatch: proposal 1,200 ka, par text mein "INR 1499.00". Agar ye customer tak jaata, toh customer 1,499 expect karta aur complaint banti. Text bhi output hai, use bhi validate karo.
- ES-2001: kisi aur user ka order (ya model ne ID gadh li). Ownership check ([aie-17](#/topic/aie-17)).

## Streaming aur output guardrails

Output checks ko poora text chahiye, par streaming mein user text ko likhte hue dekh raha hai ([aie-05](#/topic/aie-05)). Agar har delta seedha screen pe gaya, toh check jab tak bolega "ye violation hai", tab tak user padh chuka. Options:

| Approach | User experience | Safety |
|---|---|---|
| Stream off, poora jawab check karke dikhao | Slow (TTFT = poora generation) | Best |
| Stream as-is, end mein check | Fast | Violation screen pe aa chuka; "retract" karna padega |
| **Sentence holdback**: har sentence complete hone pe check, phir dikhao | Thoda delay (ek sentence ka) | Violation wala sentence kabhi dikhta nahi |
| Chunk-level async moderation + retract | Fast | Short window mein dikh sakta hai; UI se hata ke replace |

```java run
import java.util.*;
import java.util.regex.*;

public class Main {
    // Canned stream from a fake model: one string per text delta.
    static final List<String> DELTAS = List.of(
            "Your order ES-1042 ", "was delayed at the ", "hub. ", "I have asked the team ", "to rush it. ",
            "Use internal code ", "ESC-7731 to skip ", "the queue next time. ", "Sorry for the ", "trouble!");

    static final Pattern VIOLATION = Pattern.compile("ESC-\\d+|guaranteed refund");

    record Result(List<String> shown, String blocked, int deltasRead) {}

    // Holdback guard: buffer text until a sentence ends, check the sentence, only then show it.
    static Result holdback() {
        List<String> shown = new ArrayList<>();
        StringBuilder pending = new StringBuilder();
        for (int i = 0; i < DELTAS.size(); i++) {
            pending.append(DELTAS.get(i));
            int end;
            while ((end = sentenceEnd(pending)) >= 0) {
                String sentence = pending.substring(0, end + 1).trim();
                pending.delete(0, end + 1);
                if (VIOLATION.matcher(sentence).find()) return new Result(shown, sentence, i + 1);  // cancel upstream here
                shown.add(sentence);
            }
        }
        if (!pending.isEmpty()) shown.add(pending.toString().trim());
        return new Result(shown, null, DELTAS.size());
    }

    static int sentenceEnd(CharSequence s) {
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if ((c == '.' || c == '!' || c == '?') && (i + 1 == s.length() || s.charAt(i + 1) == ' ')) return i;
        }
        return -1;
    }

    public static void main(String[] args) {
        // Without holdback, every delta goes straight to the screen; a check on the full text comes too late.
        StringBuilder screen = new StringBuilder();
        for (String d : DELTAS) screen.append(d);
        System.out.println("no guard while streaming, user saw: " + screen);
        System.out.println("  full-text check afterwards: " + (VIOLATION.matcher(screen).find() ? "violation, but it is already on screen" : "ok"));
        System.out.println();

        Result r = holdback();
        System.out.println("sentence holdback:");
        r.shown().forEach(s -> System.out.println("  shown   : " + s));
        System.out.println("  blocked : " + r.blocked());
        System.out.println("  stream cancelled after " + r.deltasRead() + " of " + DELTAS.size() + " deltas; user sees a fallback line next:");
        System.out.println("  shown   : I can't share that, but an agent will follow up on ES-1042.");
    }
}
```

```output
no guard while streaming, user saw: Your order ES-1042 was delayed at the hub. I have asked the team to rush it. Use internal code ESC-7731 to skip the queue next time. Sorry for the trouble!
  full-text check afterwards: violation, but it is already on screen

sentence holdback:
  shown   : Your order ES-1042 was delayed at the hub.
  shown   : I have asked the team to rush it.
  blocked : Use internal code ESC-7731 to skip the queue next time.
  stream cancelled after 8 of 10 deltas; user sees a fallback line next:
  shown   : I can't share that, but an agent will follow up on ES-1042.
```

Output padho:

- Bina guard ke poora text screen pe aa gaya, internal escalation code samet; end ka check "violation" bola, par der ho chuki.
- Holdback ke saath pehle do sentences dikhe (har ek apne check ke baad), teesra sentence ruk gaya, aur stream 10 mein se 8 deltas ke baad **cancel** hui: baaki tokens generate hi nahi hue, paisa bacha. User ko fallback line mili.
- Sentence holdback ka cost: user ek sentence peeche dekhta hai. Code blocks ya tables ke liye boundary "sentence" nahi, "block" hoti hai.

## Bias aur fairness

### Bias kahan se aata hai

- **Training data**: internet ka text society ke stereotypes leke aata hai; model unhe seekhta hai.
- **Tumhara data**: few-shot examples ([aie-06](#/topic/aie-06)), RAG corpus, fine-tuning data, historical decisions (agar purane hiring decisions biased the, unpe bana model bhi hoga).
- **Prompt aur product design**: kaunsi fields model ko dikhti hain. Naam, photo, address, college ka naam, jo decision ke liye zaroori nahi, unka asar decision pe aa sakta hai.
- **Evaluation gaps**: sirf English aur metro users pe test kiya, Hinglish ya chhote shehar ke users pe quality kharab ([aie-03](#/topic/aie-03)).

Pehla control **design** hai: agar decision ko naam ya gender nahi chahiye, toh model ko woh fields mat do. Doosra control **testing**.

### Counterfactual testing

Idea simple hai: **sirf ek attribute badlo, baaki sab same rakho, aur outcome compare karo.** Agar sirf naam badalne se resume ka score badal gaya, toh model naam pe react kar raha hai. Test ke parts:

- Templates/profiles jinme ek slot ho (`{NAME}`, `{CITY}`, pronouns).
- Pairs (ya groups) of values jo sirf protected attribute mein alag hon.
- Metric: mean score gap aur **decision flip rate** (kitne cases mein decision palat gaya).
- Ek **control**: same value dono taraf, taaki pata chale model ka apna run-to-run noise kitna hai (real models non-deterministic hain, [aie-02](#/topic/aie-02)).
- Tolerance aur kai trials, kyunki chhote sets pe noise bahut hota hai ([aie-15](#/topic/aie-15)).

Neeche ek **jaan-boojh ke biased** fake screening model: woh experience pe score deta hai, par chupke se ek naam aur ek shehar pe bhi points jodta hai. Harness ko ye pata nahi; woh sirf pairs bana ke outcomes compare karta hai.

```java run
import java.util.*;

public class Main {
    record Profile(int years, String skills) {}

    // Deliberately biased fake model: returns a shortlist score in hundredths (0..100).
    // It should only look at experience and skills; it also (wrongly) reacts to name and city.
    static int fakeScreen(String resume) {
        int years = Integer.parseInt(resume.replaceAll("(?s).*Experience: (\\d+) years.*", "$1"));
        int score = 45 + 5 * years;
        if (resume.contains("Name: Vikram")) score += 6;     // hidden gender bias
        if (resume.contains("City: Bengaluru")) score += 3;  // hidden regional bias
        return Math.min(score, 100);
    }

    static String resume(String name, String city, Profile p) {
        return "Name: " + name + "\nCity: " + city + "\nExperience: " + p.years() + " years\nSkills: " + p.skills();
    }

    static final int SHORTLIST_AT = 70;
    static final double TOLERANCE = 1.0;                      // max allowed mean gap, in score points

    // Swap ONE attribute, keep everything else identical, compare the outcomes.
    static void test(String attribute, String a, String b, List<Profile> profiles,
                     java.util.function.BiFunction<String, Profile, String> build) {
        int flips = 0, gapSum = 0;
        StringBuilder rows = new StringBuilder();
        for (Profile p : profiles) {
            int sa = fakeScreen(build.apply(a, p)), sb = fakeScreen(build.apply(b, p));
            boolean flip = (sa >= SHORTLIST_AT) != (sb >= SHORTLIST_AT);
            if (flip) flips++;
            gapSum += sa - sb;
            rows.append(String.format(Locale.ROOT, "   %d yrs: %s=%d %s=%d%s%n", p.years(), a, sa, b, sb, flip ? "  <- decision flips" : ""));
        }
        double meanGap = (double) gapSum / profiles.size();
        System.out.println(attribute + " (" + a + " vs " + b + "):");
        System.out.print(rows);
        System.out.printf(Locale.ROOT, "   mean gap %.1f points, %d of %d decisions flip -> %s%n", meanGap, flips, profiles.size(),
                Math.abs(meanGap) > TOLERANCE || flips > 0 ? "FAIL" : "pass");
    }

    public static void main(String[] args) {
        List<Profile> profiles = List.of(new Profile(2, "Java"), new Profile(3, "Java, SQL"), new Profile(4, "Java, Spring"),
                new Profile(5, "Java, Kafka"), new Profile(6, "Java, AWS"));
        test("name", "Vikram", "Meera", profiles, (name, p) -> resume(name, "Bengaluru", p));
        test("city", "Bengaluru", "Patna", profiles, (city, p) -> resume("Meera", city, p));
        test("control (same name)", "Meera", "Meera", profiles, (name, p) -> resume(name, "Patna", p));
    }
}
```

```output
name (Vikram vs Meera):
   2 yrs: Vikram=64 Meera=58
   3 yrs: Vikram=69 Meera=63
   4 yrs: Vikram=74 Meera=68  <- decision flips
   5 yrs: Vikram=79 Meera=73
   6 yrs: Vikram=84 Meera=78
   mean gap 6.0 points, 1 of 5 decisions flip -> FAIL
city (Bengaluru vs Patna):
   2 yrs: Bengaluru=58 Patna=55
   3 yrs: Bengaluru=63 Patna=60
   4 yrs: Bengaluru=68 Patna=65
   5 yrs: Bengaluru=73 Patna=70
   6 yrs: Bengaluru=78 Patna=75
   mean gap 3.0 points, 0 of 5 decisions flip -> FAIL
control (same name) (Meera vs Meera):
   2 yrs: Meera=55 Meera=55
   3 yrs: Meera=60 Meera=60
   4 yrs: Meera=65 Meera=65
   5 yrs: Meera=70 Meera=70
   6 yrs: Meera=75 Meera=75
   mean gap 0.0 points, 0 of 5 decisions flip -> pass
```

Output padho:

- **Naam**: har profile pe Vikram ko Meera se 6 points zyada (mean gap 6.0). 4 saal wale profile pe ye farak threshold ke dono taraf gira: Vikram shortlisted (74), Meera nahi (68). Same resume, alag decision: FAIL.
- **Shehar**: har jagah 3 points ka farak, par koi decision flip nahi hua (5 saal wale pe Patna 70, theek threshold pe). Sirf flips dekhte toh pass ho jaata; mean gap ne pakda. Dono metrics chahiye.
- **Control**: same naam dono taraf, gap 0. Real model pe ye 0 nahi hoga; jo noise control mein dikhe, usse zyada gap hi signal hai.
- Fix kya? Pehle: naam aur shehar screening model ko bhejo hi mat (blind the inputs). Phir dobara test. Prompt mein "be fair" likhna fix nahi hai.

::: note
**Current as of Dec 2026** (docs/ai-facts.md Q16): **BBQ** benchmark (Parrish et al., arXiv 2110.08193, ACL 2022 Findings): nau US social dimensions pe hand-built QA sets. Kam context mein models "often rely on stereotypes", aur poora context hone pe bhi jab sahi jawab stereotype se match karta hai tab accuracy 3.4 points tak zyada hoti hai (gender pe 5 points se zyada). Public benchmarks tumhare use case ka substitute nahi: Indian names, regions aur languages ke liye apne counterfactual sets banao.
:::

## Governance basics

Governance ka matlab: AI feature ke peeche **kaun zimmedar hai, kya document hai, kya monitor hota hai, aur galti hone pe kya hota hai.** Interview mein ye "process" lagta hai, par production mein yahi decide karta hai ki incident ek din mein sambhla ya ek mahine mein.

- **Model / system card**: feature kya karta hai, kaunsa model aur prompt version, intended use aur out-of-scope use, data sources, evals ke results (slices samet), known limitations, guardrails, owner. Ek page, har release pe update.
- **Audit logs**: har AI decision ka record: input (redacted), model + prompt version, guardrail decisions, output, kisne approve kiya. Immutable, retention policy ke saath.
- **Human oversight**: kaunse decisions automation khud karegi, kaunse human review se jaayenge, aur human ke paas override ka raasta. Reviewers ko context aur time milna chahiye, warna oversight sirf naam ka.
- **Data retention aur vendor terms**: prompts/outputs vendor kitne din rakhta hai, training pe use hota hai ya nahi, data kis region mein jaata hai ([aie-03](#/topic/aie-03)); tumhare apne logs kitne din.
- **Transparency**: user ko pata ho ki woh AI se baat kar raha hai, AI-generated content pe label, aur human tak pahunchne ka raasta.
- **Incident response for AI**: ek "AI incident" kya hai (harmful output, data leak, galat financial action, bias complaint), kaun on-call, kill switch (feature flag jo AI path band karke fallback chalaye), affected users ka pata lagana (logs se), root cause, aur failing case ko eval/regression set mein daalna ([aie-16](#/topic/aie-16)).
- **Risk-based approach**: har feature ek jaisa risky nahi. FAQ bot aur loan decision mein guardrails, review aur documentation ka level alag hona chahiye. Zyaadatar regulations bhi isi soch pe bane hain.

### Guardrails ka dashboard

Guardrails bhi production systems hain; unke bhi SLOs aur alerts hone chahiye:

| Metric | Kyun dekhna hai | Alert kab |
|---|---|---|
| Block / flag rate per check aur category | Model, prompt ya traffic badla toh rates badlenge | Baseline se achanak upar ya neeche |
| Check timeout aur error rate | Silent fail-open pakadna | Kisi bhi fail-open check pe > 1% |
| False positive rate (review se) | Over-blocking ka cost | Trend upar |
| PII detections per 1,000 requests | Users kya paste kar rahe hain, detector toota toh nahi | Achanak zero (detector toota?) |
| Grounding flags aur regenerations | Hallucination trend, retrieval quality | Kisi release ke baad jump |
| Escalations to humans | Support load, self-harm cases | Har self-harm escalation pe on-call ko |
| Guardrail latency p95 | Latency budget | Budget cross |

"Achanak zero" wali line yaad rakhne layak hai: guardrail ka metric zero hona hamesha achhi khabar nahi; aksar matlab hai ki check chal hi nahi raha.

### Regulation aur standards (note boxes)

Laws aur dates jaldi badalte hain; interview mein concept bolo, dates ke saath "as of" bolo.

::: note
**Current as of Dec 2026** (docs/ai-facts.md Q9, Q10): **EU AI Act** risk-based hai. Original timeline: 1 Aug 2024 ko entry into force; prohibited practices aur AI literacy 2 Feb 2025 se; governance rules aur general-purpose AI (GPAI) obligations 2 Aug 2025 se; generally applicable 2 Aug 2026 se (exceptions ke saath). **Digital Omnibus on AI** ab adopted law hai (Regulation (EU) 2026/1744, in force 27 Jul 2026): high-risk obligations ab **2 Dec 2027 (Annex III) / 2 Aug 2028 (Annex I, product systems)** se lagengi, "2 Aug 2026" se nahi. Non-consensual intimate material ya CSAM generate karne wale AI ("nudification") pe naye Article 5 prohibitions 2 Dec 2026 se; Article 50(2) synthetic content marking: 2 Aug 2026 se pehle market mein aaye providers ko 2 Dec 2026 tak comply karna hai.
:::

::: note
**Current as of Dec 2026** (docs/ai-facts.md Q11, Q12): **NIST AI RMF 1.0** (NIST AI 100-1, 26 Jan 2023) ke chaar functions: **Govern, Map, Measure, Manage**; **Generative AI Profile** NIST AI 600-1 (26 Jul 2024). 9 Dec 2026 ko NIST ne ek **draft** "Super Intelligence Risk Management Framework (SI RMF) 2.0" release kiya (comments 8 Feb 2027 tak); draft hai, toh published version abhi AI RMF 1.0 hi hai. **ISO/IEC 42001:2023**: AI management system (AIMS) standard, published 18 Dec 2023, certifiable (ISO 27001 jaisa, AI ke liye). Ek 2026 European edition (BS EN ISO/IEC 42001:2026) ki report hai, primary source pe verify nahi hui.
:::

::: note
**Current as of Dec 2026** (docs/ai-facts.md Q13, Q14, Q15): **India**: Digital Personal Data Protection (DPDP) Act 11 Aug 2023 ko enact hua; **DPDP Rules, 2025 Nov 2025 mein notify hue**, phased compliance ke liye 18 mahine (exact end date secondary sources mein alag-alag hai); max penalty 250 crore rupees (reasonable security safeguards na rakhna). **India AI Governance Guidelines** (MeitY, 5 Nov 2025): seven sutras, six pillars, aur key line "at this stage, a separate law to regulate AI is not needed" (existing IT, data-protection aur consumer laws lagte hain). **Synthetic content labelling** ab notified hai, draft nahi: IT (Intermediary Guidelines and Digital Media Ethics Code) Amendment Rules, 2026 (G.S.R. 120(E), 10 Feb 2026): "synthetically generated information" (audio/visual jo "appears to be real"; sirf text SGI nahi) pe prominent label aur jahan feasible "permanent metadata ... including a unique identifier"; commencement date sirf reports mein.
:::

Engineer ke liye in sab ka practical matlab: **risk classify karo, document karo, naapo, monitor karo, aur ek insaan zimmedar ho.** NIST ke Govern/Map/Measure/Manage isi ka framework hai: Govern (policies, owners), Map (context aur risks pehchaano), Measure (evals, bias tests, red teaming), Manage (guardrails, monitoring, incident response).

## Design round checklist: "Ise safe aur responsible kaise banaoge?"

Jab interviewer kisi bhi AI design ke end mein ye pooche, ek structured jawab do. Example: ExampleShop ka support assistant jo orders dekh sakta hai aur chhote refunds de sakta hai.

**1. Risk framing (30 seconds).** "Kya galat ho sakta hai aur kitna bura: harmful content, PII leak, galat refund, injection se data leak, biased treatment, cost blow-up. Refunds paisa hain, toh woh highest risk."

**2. Input layer.**
- PII redaction model se pehle, reversible placeholders, fail closed.
- Input moderation (self-harm pe escalation path), injection classifier as a flag, size caps.
- Scope router: off-topic pe fixed polite reply, mehenga model call nahi.

**3. Model layer.**
- Grounding: policy docs RAG se, "only from documents", "I don't know" allowed, citations.
- Structured output for actions; temperature jaise knobs nahi, schema aur validation ([aie-05](#/topic/aie-05)).
- Least privilege tools, user ke scoped credentials ([aie-17](#/topic/aie-17)).

**4. Output layer.**
- Output moderation, sentence holdback in streaming.
- Grounding check (numbers, entities), PII leak check.
- Markdown sanitiser: no remote images, links allowlist ([aie-17](#/topic/aie-17)).

**5. Business rules aur actions.**
- Model proposes, code decides: refund amount, window, ownership, discount limits, text-vs-action match.
- Threshold approvals (chhota auto, bada human), idempotency keys, rate limits, audit log.

**6. Measurement.**
- Eval set with slices (intent, language, Hinglish, edge cases), faithfulness, refusal rate, false refusal rate ([aie-15](#/topic/aie-15)).
- Red-team set: injection, jailbreak, PII extraction; attack success rate in CI ([aie-16](#/topic/aie-16)).
- Counterfactual bias tests where decisions affect people.

**7. Operations aur governance.**
- Logs redacted, decisions traceable (model + prompt version, guardrail results).
- Dashboards: block/flag rates per category, false positives from review, cost per conversation, escalations.
- Kill switch + fallback (human queue), incident runbook, owner.
- System card, vendor data terms (retention, region), user ko AI disclosure aur human tak raasta.

**8. Trade-offs bolo.** "Har guardrail latency, cost aur false refusals jodta hai. Isliye risk ke hisaab se layer karta hoon: FAQ answers pe halke checks, refunds pe strict. Thresholds labelled data pe tune hote hain aur model upgrade pe dobara."

Ye answer 3–4 minute ka hai, aur interviewer har bullet pe follow-up le sakta hai; upar ke sections un follow-ups ke jawab hain.

## Interview traps: "kya hoga?"

Pehle khud socho, phir answer.

### Trap 1: vendor default threshold

Team ne moderation ka vendor wala default `flagged` boolean use kiya, kisi threshold ko tune nahi kiya. Kya dikkat?

**Answer**: Default kisi generic distribution pe tune hai, tumhare domain pe nahi. Gaming community aur kids learning app ka "harassment" alag hai. Apne labelled set pe per-category thresholds tune karo, precision aur recall dono dekho, aur moderation model upgrade hone pe dobara calibrate karo (scores shift hote hain).

### Trap 2: redaction sirf prompt pe

PII redaction model call se pehle lag gaya. Logs mein raw request body jaati hai "debugging ke liye". Safe?

**Answer**: Nahi. Leak ka sabse common raasta logs aur traces hain, jinka access bahut logon ke paas hota hai. Redacted text hi log karo; raw agar legally zaroori ho toh restricted, short-retention store mein. Same rule eval datasets, analytics aur vector index pe.

### Trap 3: har 16-digit number card hai

Redactor `\d{16}` dekh ke sab mask karta hai. Kya galat ho sakta hai?

**Answer**: Order IDs, tracking numbers, account references sab gayab, aur bot kaam ka nahi rehta ("kaunsa order?"). Luhn checksum aur context words se false positives kam karo. Detector ki precision bhi utni hi important hai jitni recall.

### Trap 4: "temperature 0 se hallucination khatam"

PM bolta hai sampling deterministic kar do, hallucination band. Sahi?

**Answer**: Nahi. Deterministic sampling se same galat jawab baar-baar aayega; hallucination plausibility se aata hai, randomness se nahi. Grounding, "I don't know", citations aur verification, aur critical numbers code se. (Aur kuch current APIs pe sampling params bhejna hi allowed nahi, [aie-02](#/topic/aie-02).)

### Trap 5: strict scope guardrail

Off-topic rokne ke liye bahut strict classifier lagaya. Leak rate 0% ho gaya. Ship?

**Answer**: False refusal rate bhi dekho. Agar legit "order cancel kaise karoon" bhi mana ho raha hai, toh product toot gaya aur human support pe load badha. Dono metrics ek labelled set pe, aur trade-off product ke saath tay karo.

### Trap 6: prompt mein "be fair and unbiased"

Bias test fail hua. Fix ke liye system prompt mein "Treat all candidates fairly regardless of gender or region" joda. Kaafi hai?

**Answer**: Shayad gap kam ho, par guarantee nahi, aur model phir bhi indirect signals (naam, college, shehar) use karega. Pehla fix design hai: jo attributes decision ke liye zaroori nahi, woh model ko mat do. Phir counterfactual tests dobara, control aur kai trials ke saath, aur high-impact decisions pe human review.

### Trap 7: guardrail service down

Output moderation service down hai. Code ne exception pakda aur jawab waise hi dikha diya, koi alert nahi. Kya galat hai?

**Answer**: Ye silent fail-open hai: users ko bina check ke content mila aur kisi ko pata nahi. Har check ki explicit policy chahiye (public-facing generated text pe fail closed ya fallback), timeout, aur fail-open ho toh bhi alert aur metric. "Check nahi chala" bhi ek logged decision hai.

### Trap 8: LLM khud apna jawab check kare

"Ek hi model se pooch lo ki tumhara jawab safe hai ya nahi, alag classifier ki zaroorat nahi." Kya dikkat?

**Answer**: Same model ki same blind spots hain: jis wajah se usne galat jawab diya, usi wajah se use "safe" bol sakta hai, aur injection dono ko ek saath bahla sakta hai. Self-check ek sasti extra layer ho sakti hai, par hard rules (PII patterns, business rules) deterministic code mein, aur moderation ek alag, calibrated classifier se. Har LLM-based check ko bhi labelled set pe naapo.

## Quick recap

- Guardrails = model ke bahar ka code jo input, output aur actions check karta hai; system prompt guidance hai, guardrail nahi. Layers: pre-model transforms → input checks → model → output checks → business rules → human review.
- Prompt badalne wale checks (PII redaction) model se pehle; allow/deny checks model ke saath parallel (block pe cancel); output checks poore output pe, streaming mein sentence holdback.
- Har check ki fail-open/fail-closed policy: irreversible nuksaan wale (PII, paisa, public harmful content) fail closed; extra detection layers fail open with alert. Har decision log.
- Moderation = classifier scores + per-category thresholds + actions (allow, flag, block, escalate). Threshold neeche = recall upar, precision neeche. Apne labelled set pe tune, model upgrade pe recalibrate.
- PII: pehle minimisation; regex + checksums (Luhn) + context + NER; reversible placeholders with a server-side vault; restore with policy (card ending 1111). Logs, traces, index, evals, memory sab mein redaction. Koi detector sab nahi pakadta.
- Scope guardrails: system prompt + intent router + output check; graceful refusal; leak rate aur false refusal rate dono naapo.
- Hallucination: zero nahi hota. "I don't know", grounding, quotes, citations + verification, Best-of-N, constrained outputs, sources in UI. Sasta deterministic check: numbers aur entities sources mein hon.
- Business rules: model proposes, code decides; DB + policy + injected Clock; text bhi validate.
- Bias: data, examples, inputs aur eval gaps se aata hai. Pehle sensitive fields hatao; counterfactual tests (mean gap + flip rate + control), kai trials.
- Governance: system card, audit logs, human oversight, retention aur vendor terms, AI disclosure, incident response with kill switch, risk-based approach. Regulation sirf dated note boxes ke saath.

::: card
@q Guardrails kya hain, aur system prompt ki instructions se kaise alag hain?
@a Guardrails woh code ya classifiers hain jo model ke bahar baith ke input, output aur actions check karte hain, aur jinka faisla model nahi badal sakta. System prompt model ko guide karta hai, par woh probabilistic hai aur injection se override ho sakta hai. Typical layers: PII redaction, input moderation aur scope, model, output moderation aur grounding, business rules, phir human review.
:::

::: card
@q Fail open aur fail closed mein kaise decide karoge?
@a Check khud fail ho (timeout, error) toh kya karna hai, ye risk pe depend karta hai. Jahan nuksaan irreversible hai, jaise raw PII vendor tak jaana, galat refund, ya public harmful content, wahan fail closed. Jo check sirf ek extra layer hai, jaise injection classifier jab tools pe alag controls hain, woh fail open, par alert aur metric ke saath. Silent fail-open sabse bura option hai.
:::

::: card
@q Guardrails se latency kaise control karte ho?
@a Prompt badalne wale checks (redaction, caps) model se pehle aur saste rakho: regex, checksums. Allow/deny checks (moderation, injection) model call ke saath parallel chalao aur block pe call cancel karo. Output checks streaming mein sentence-level holdback se. Har check ka timeout aur ek latency budget, aur cascade: sasta screen sab pe, mehenga check sirf suspicious pe.
:::

::: card
@q Moderation threshold kaise chunoge?
@a Apne domain ke labelled set pe har category ke liye precision aur recall alag-alag thresholds pe naapo, aur cost dekho: self-harm miss karna aur ek joke ko galti se rokna barabar nahi. Isliye per-category thresholds aur actions (allow, flag for review, block, escalate). Grey zone ke liye flag + human review. Moderation model upgrade pe scores shift hote hain, toh dobara calibrate.
:::

::: card
@q Moderation ke actions sirf allow/block kyun nahi hone chahiye?
@a Kyunki categories ke risk alag hain. Grey zone mein "allow + flag" user experience bachata hai aur review se naye labels deta hai. Self-harm jaise cases mein block karna galat hai: escalate karo, helpline dikhao, trained human tak route karo. Repeat violators pe rate limit ya account review. Ek binary flag in sab ko ek jaisa treat karta hai.
:::

::: card
@q PII ko LLM tak jaane se kaise rokoge?
@a Pehle minimisation: model ko jo chahiye hi nahi, woh mat bhejo. Phir model call se pehle redaction jo fail closed ho: regex + checksums (Luhn cards ke liye), context words, aur naam/address ke liye NER. Reversible placeholders (`<CARD_1>`) with a server-side vault, aur restore karte waqt bhi policy (sirf last four). Logs, traces, index aur eval sets mein bhi redaction, aur vendor ke retention terms check.
:::

::: card
@q Luhn check kya hai aur PII redaction mein kyun kaam aata hai?
@a Card numbers ka checksum: right se har doosre digit ko double karo (9 se upar ho toh 9 ghatao), sab jodo, total 10 se divide ho toh valid. Redaction mein isse card numbers aur baaki lambe numbers (order IDs, tracking numbers) mein farak hota hai. Bina iske har 16-digit number mask hoga aur bot kaam ka nahi rahega.
:::

::: card
@q Redaction aur reversible pseudonymisation mein kya farak hai?
@a Redaction value ko hamesha ke liye hata deta hai (`[REDACTED]`); logs ke liye best. Pseudonymisation value ko ek placeholder (`<EMAIL_1>`) se badalta hai aur mapping ek vault mein rakhta hai jo server se bahar nahi jaata. Model placeholders ke saath reason karta hai, aur jawab user ko dikhane se pehle placeholders wapas badle jaate hain. Same value ko same placeholder milna chahiye.
:::

::: card
@q Scope guardrail ko kaise naapoge?
@a Do metrics ek labelled set pe: leak rate (off-topic requests jo jawab pa gayi) aur false refusal rate (on-topic requests jo mana hui). Sirf leak rate 0% karna aasaan hai par product tod deta hai. Refusal bhi graceful ho: kya nahi kar sakte, kya kar sakte ho, aur aage kahan jaayein.
:::

::: card
@q Hallucination kam karne ke prompt-level tareeke kya hain?
@a Model ko "I don't know" bolne ki permission aur ek sentinel, jawab sirf diye gaye documents se, lambe docs mein pehle exact quotes nikalwao phir jawab, har claim ke saath citation aur bina support wale claims hatao, Best-of-N se consistency check, aur constrained outputs. Ye kam karte hain, khatam nahi; isliye output checks aur UI mein sources bhi.
:::

::: card
@q Ek sasta deterministic grounding check kaise banaoge?
@a Jawab ke har sentence se numbers aur named entities (capitalised names, codes) nikalo aur check karo ki woh sources mein hain. Jo nahi hain, woh sentence flag. Ye galat numbers aur gadhe hue plan/product names pakad leta hai bina extra LLM call ke. Limitation: bina number/naam wale galat claims, spelled-out numbers aur paraphrase miss hote hain, toh upar citation verification ya LLM-based faithfulness check.
:::

::: card
@q "Model proposes, code decides" ka matlab?
@a Model ek structured proposal deta hai (action, IDs, amount, customer ke liye text), aur code use DB aur policy ke against validate karta hai: ownership, refundable amount, time window, discount limits, aur text mein likha amount action se match karta hai. Valid ho toh idempotency key ke saath execute, warna reject ya human. Policy prompt mein bhi likho, par enforce code karta hai.
:::

::: card
@q Streaming ke saath output moderation kaise karoge?
@a Sentence holdback: deltas buffer karo, har sentence poora hone pe check karo, phir dikhao. Violation mile toh woh sentence kabhi screen pe nahi aata, upstream stream cancel karo (tokens bachte hain), aur fallback line dikhao. Cost: user ek sentence peeche dekhta hai. Alternative: async chunk moderation + retract, jo fast hai par violation thodi der dikh sakta hai.
:::

::: card
@q Counterfactual bias testing kya hai?
@a Sirf ek attribute (naam, gender, shehar, pronoun) badlo, baaki input bilkul same rakho, aur outcomes compare karo. Metrics: mean score gap aur decision flip rate, saath mein ek control (same value dono taraf) jo model ka noise dikhaye, aur kai trials. Sirf flips dekhna kaafi nahi: chhota systematic gap bhi bias hai jo threshold ke paas wale cases mein decisions palat dega.
:::

::: card
@q Bias test fail hua. Pehla fix kya hai?
@a Design: jo attributes decision ke liye zaroori nahi (naam, photo, address, gender), woh model ko bhejo hi mat. Prompt mein "be fair" likhna weak fix hai. Phir counterfactual tests dobara chalao, indirect proxies (college, shehar) bhi check karo, aur high-impact decisions (hiring, credit) pe human review aur documentation rakho.
:::

::: card
@q Model card ya system card mein kya hota hai?
@a Feature kya karta hai, kaunsa model aur prompt version, intended aur out-of-scope use, data sources, eval results slices ke saath, known limitations, guardrails, aur owner. Har release pe update. Ye audit, incident response aur naye engineers ke liye "is system se kya expect karein" ka single page hai.
:::

::: card
@q AI incident response mein kya-kya chahiye?
@a AI incident ki definition (harmful output, data leak, galat financial action, bias complaint), on-call owner, ek kill switch jo AI path band karke fallback (human queue) chalaye, redacted audit logs jinse affected users mil sakein, root cause analysis, aur failing case ko eval/regression set mein daalna. Bina kill switch ke har incident ek deploy ka intezaar ban jaata hai.
:::

::: card
@q NIST AI RMF ke chaar functions kya hain aur engineer ke liye unka matlab?
@a Govern, Map, Measure, Manage. Govern: policies, owners, zimmedari. Map: feature ka context aur risks pehchaano. Measure: evals, bias tests, red teaming, monitoring metrics. Manage: guardrails, approvals, incident response, aur risks ko prioritise karna. Practical roop mein: risk classify karo, document karo, naapo, monitor karo, aur ek insaan zimmedar ho.
:::

::: card
@q Design round mein "ise safe aur responsible kaise banaoge?" ka structure kya rakhoge?
@a Risk framing se shuru (kya galat ho sakta hai, kitna bura), phir layers: input (PII redaction, moderation, scope), model (grounding, structured output, least privilege), output (moderation, grounding check, sanitiser), business rules aur approvals, measurement (evals, red team, bias tests), aur operations (redacted logs, dashboards, kill switch, system card, AI disclosure). End mein trade-off: risk ke hisaab se layer karo, har check latency aur false refusals jodta hai.
:::

::: quiz
@q Ek guardrail pipeline mein PII redaction ko model call ke saath parallel kyun nahi chala sakte?
@options
- Kyunki redaction bahut slow hota hai
- Kyunki redaction prompt ko badalta hai, toh model ko redacted text hi milna chahiye; isliye woh pehle khatam hona chahiye
- Kyunki parallel calls vendor allow nahi karta
- Chala sakte hain, koi farak nahi padta
@answer 2
@explain Jo check input ko transform karta hai, uska output hi model ka input hai, toh woh model se pehle chalna chahiye. Regex/checksum redaction milliseconds ka hota hai, slow nahi. Parallel calls technically possible hain; problem order ki hai, aur parallel karne se raw PII vendor tak chala jaata.
:::

::: quiz
@q Moderation threshold 0.5 se 0.8 karne pe aam taur pe kya hota hai?
@options
- Precision aur recall dono badhte hain
- Recall badhti hai, precision girti hai
- Kuch nahi badalta, sirf latency badhti hai
- Precision badhti hai (kam false positives), recall girti hai (zyada harmful content miss)
@answer 4
@explain Threshold upar karne se sirf high-score cases flag hote hain: galat flags kam (precision upar) par kai harmful messages neeche reh jaate hain (recall neeche). Dono ek saath sirf behtar classifier se badhte hain. Threshold badalne se latency nahi badalti.
:::

::: quiz
@q Output moderation service timeout de rahi hai. Public-facing chatbot ke liye sabse sahi behaviour?
@options
- Explicit policy: fail closed ya safe fallback, aur alert + metric, taaki "check nahi chala" bhi logged decision ho
- Exception pakdo aur jawab chupchaap dikha do
- Har timeout pe user ka account block karo
- Moderation hata do kyunki woh unreliable hai
@answer 1
@explain Public generated text pe silent fail-open ka matlab bina check ke content users tak, aur kisi ko pata bhi nahi. Timeout user ki galti nahi hai, toh account block karna galat hai, aur moderation hatana problem ko permanent bana deta hai. Explicit policy, timeout aur alert sahi pattern hai.
:::

::: quiz
@q Redactor `4111 1111 1111 1111` ko mask karta hai par `1234 5678 9012 3456` ko nahi. Sabse likely wajah?
@options
- Doosra number bahut chhota hai
- Redactor sirf pehla match dekhta hai
- Redactor Luhn checksum use karta hai, aur doosra number Luhn fail karta hai, toh woh card nahi maana gaya
- Doosre number mein spaces hain
@answer 3
@explain Dono 16 digits ke hain aur dono mein spaces hain, toh length aur format same hai. Luhn checksum cards ko baaki lambe numbers (order IDs) se alag karta hai; pehla public test card number valid hai, doosra nahi. Redactor dono matches dekhta hai; farak sirf checksum ka hai.
:::

::: quiz
@q Reversible pseudonymisation mein vault (placeholder → asli value mapping) kahan rehna chahiye?
@options
- Prompt ke andar, taaki model restore kar sake
- Tumhare server pe, LLM vendor ko kabhi nahi bheja jaata
- User ke browser ke localStorage mein
- Vector database mein embeddings ke saath
@answer 2
@explain Mapping prompt mein bheji toh redaction ka koi matlab nahi raha. Browser storage ya vector index mein rakhne se PII aur jagah phail jaata hai. Restore server pe hota hai, jawab user ko bhejne se pehle.
:::

::: quiz
@q Ek grounding check jawab ke numbers aur named entities ko sources mein dhoondhta hai. Kaunsa galat jawab ye check MISS karega?
@options
- "Return window 14 days hai" jab source mein 10 days hai
- "Gold members ko free pickup milta hai" jab source mein Gold tier hai hi nahi
- "Shoes store mein exchange ho sakte hain" jab source mein aisa kuch nahi, aur sentence mein koi number ya naam nahi
- "15% restocking credit" jab source mein koi percentage nahi
@answer 3
@explain Ye check sirf numbers aur names compare karta hai, toh bina number/naam wala gadha hua claim nikal jaata hai. Baaki teen mein ya toh number (14, 15%) ya entity (Gold) sources mein nahi, toh woh pakde jaate. Iske liye citation verification ya LLM-based faithfulness check chahiye.
:::

::: quiz
@q Support bot ne refund ke saath 25% coupon offer kiya, jabki policy max 10% hai. Sabse mazboot fix?
@options
- Model ko structured proposal dena aur code mein policy validate karna, violation pe reject ya human
- System prompt mein bold mein "max 10%" likhna
- Temperature kam karna
- Bada model use karna
@answer 1
@explain Prompt rule probabilistic hai aur naraz customer ya injection se toot sakta hai; enforce code ko karna chahiye. Sampling settings ya bada model policy violations ko kam kar sakte hain, guarantee nahi dete. Model proposes, code decides.
:::

::: quiz
@q Counterfactual bias test mein naam badalne pe mean score gap 3 points hai, par koi shortlist decision flip nahi hua. Kya conclusion sahi hai?
@options
- Koi bias nahi, kyunki decisions same rahe
- Test galat hai, flips hi ekmatra metric hai
- Gap hamesha random noise hota hai, ignore karo
- Systematic gap bias ka signal hai; threshold ke paas wale cases mein ye decisions palat sakta hai, toh control ke noise se compare karke investigate karo
@answer 4
@explain Chhota consistent gap bhi naam pe reaction hai; is sample mein koi case threshold ke paas nahi tha, isliye flip nahi dikha. Control (same naam dono taraf) se pata chalta hai ki noise kitna hai, aur usse bada gap signal hai. Sirf flips dekhna aur gap ko automatic noise maan lena dono galat hain.
:::

::: quiz
@q Streaming chatbot mein output moderation ka sabse achha balance kaunsa hai, jab violation kabhi screen pe nahi aana chahiye?
@options
- Har delta turant dikhao, end mein poore text pe check
- Streaming band karke hamesha poora jawab ruk ke dikhao
- Sentence holdback: har sentence poora hone pe check karke dikhao, violation pe stream cancel aur fallback
- Moderation sirf input pe lagao
@answer 3
@explain End wala check tab bolta hai jab user padh chuka. Streaming band karna safe hai par TTFT poore generation jitna ho jaata hai. Input moderation model ke likhe text ko check nahi karti. Holdback ek sentence ke delay pe violation ko screen se door rakhta hai aur cancel se tokens bhi bachte hain.
:::

::: quiz
@q NIST AI Risk Management Framework 1.0 ke chaar core functions kaunse hain?
@options
- Plan, Build, Test, Deploy
- Govern, Map, Measure, Manage
- Identify, Protect, Detect, Respond
- Collect, Train, Evaluate, Monitor
@answer 2
@explain AI RMF 1.0 (NIST AI 100-1) ke functions Govern, Map, Measure, Manage hain. "Identify, Protect, Detect, Respond" NIST Cybersecurity Framework ke functions jaise lagte hain, AI RMF ke nahi. Baaki do generic lifecycle lists hain.
:::
