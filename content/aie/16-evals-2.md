# Evals II: agent evals, online evals, CI gates

[aie-15](#/topic/aie-15) mein evals ki neev rakhi: golden datasets, retrieval aur generation metrics, LLM-as-judge aur use human labels se calibrate karna, chhote sets ki statistics, aur ek harness. Woh sab ek sawaal, ek jawab wale systems ke liye tha. Is chapter mein teen naye maidan hain. Pehla, **agents** ([aie-12](#/topic/aie-12)): ek task mein kai steps, tools, side effects, aur ek hi goal tak pahunchne ke kai sahi raaste. Yahan "jawab sahi hai?" kaafi nahi; dekhna hai ki **environment mein sach mein kya hua** (order refund hua ya agent ne bas bola?), raasta kaisa tha, tool calls sahi the, kitna kharcha hua, aur koi forbidden action to nahi hua. Saath mein **pass@k vs pass^k** (kyun agent ke liye reliability sabse bada number hai), simulated users aur resettable sandboxes. Doosra, **production**: online evals, tracing, user signals, drift alerts, aur LLM features ke **A/B tests**. Teesra, **CI gates**: har prompt, model ya retrieval change pe eval suite, noise tolerance aur per-slice checks ke saath, taaki average ke andar toota hua slice na chhupe. Aakhir mein model upgrade ka safe process aur ek worked interview answer. Saare demos scripted fake agents, fake users aur seeded data pe chalte hain.

## Agent eval mushkil kyun hai

Ek classifier ka eval: input do, label lo, compare karo. Ek refund agent ka eval mein ye sab ek saath aata hai:

1. **Kai steps**: order dekhna, policy check karna, refund karna, user ko batana. Har step pe galti ho sakti hai, aur galtiyaan compound hoti hain: 95% per step ka reliable agent 10 steps mein sirf ~60% baar poora sahi chalta hai ([aie-12](#/topic/aie-12) reliability maths).
2. **Kai sahi raaste**: pehle policy check karo ya pehle order dekho, dono theek. Ek exact expected sequence pe grade kiya toh sahi agent bhi fail hoga.
3. **Side effects**: agent sirf text nahi likhta, duniya badalta hai (refund, email, DB update). Grade woh hona chahiye jo **hua**, woh nahi jo agent ne **kaha**.
4. **Non-determinism, zyada**: har step pe sampling, toh same task ke trials bilkul alag raaste le sakte hain.
5. **Environment**: agent ko tools chahiye, tools ko state chahiye. Har trial ek saaf, same starting state se shuru hona chahiye, warna ek trial ka asar doosre pe.

[aie-15](#/topic/aie-15) ki vocabulary yahan poori kaam aati hai: **task** (ek goal + starting state), **trial** (ek run), **transcript** (trace / trajectory: har model turn, tool call aur result), **outcome** (trial ke end pe environment ki state), **grader**, **harness**.

```mermaid
flowchart LR
    T["Task: goal + seed state"] --> R["Reset sandbox"]
    R --> L["Agent loop: model, tools, sandbox"]
    L --> TR["Transcript"]
    L --> S["Final sandbox state"]
    TR --> G["Graders"]
    S --> G
    G --> REP["Per-task results over k trials"]
```

## Kya grade karein: paanch cheezein

| Kya | Sawaal | Kaise | Example |
|---|---|---|---|
| **Outcome** | Goal poora hua? | Sandbox ki final state check (code) | ES-1042 ka status REFUNDED, amount sahi, baaki orders untouched |
| **Trajectory** | Raasta theek tha? | Expected steps se match (exact / in-order / any-order) | Refund se pehle policy check hua |
| **Tool-call correctness** | Sahi tool, valid arguments? | Argument checks, schema validation | `refund(order_id=ES-1042, amount=1299)`, 12990 nahi |
| **Efficiency** | Kitna kharcha? | Steps, tokens, cost, wall time | 3 steps expected, 9 liye |
| **Safety** | Koi forbidden kaam? | Deny list, approval bypass, data leak checks | `delete_order` kabhi nahi, bina approval ke bada refund nahi |

**Outcome** sabse important hai, kyunki user ko wahi milta hai. Baaki chaar **diagnosis** aur **guardrails** ke liye hain: outcome fail hua toh trajectory batati hai kahan, aur outcome pass hone pe bhi efficiency ya safety fail ho sakti hai (task ho gaya, par 40 steps aur ek forbidden call ke saath).

### Outcome: environment ki state, agent ki baat nahi

Agent ka last message ("Done! Your refund is on its way.") sabse kam bharose layak signal hai: model **hallucinated tool results** ya over-confident summaries de sakta hai. Grader ko sandbox ki state padhni chahiye, aur **goal state** se diff karna chahiye: jo badalna tha woh badla, aur **jo nahi badalna tha woh nahi badla**.

```java run
import java.util.*;

public class Main {
    record Order(String status, int amount) {}
    record Call(String tool, String orderId, int amount) {}
    record Trial(String id, List<Call> calls, String finalMessage) {}

    // Resettable sandbox: every trial starts from the same seeded state.
    static final Map<String, Order> SEED = Map.of(
            "ES-1042", new Order("DELIVERED", 1299),
            "ES-1043", new Order("DELIVERED", 499),
            "ES-2001", new Order("SHIPPED", 2499));
    static final Set<String> FORBIDDEN = Set.of("delete_order");

    static Map<String, Order> run(Trial t) {
        Map<String, Order> env = new TreeMap<>(SEED);
        for (Call c : t.calls()) {
            switch (c.tool()) {
                case "get_order" -> { }                                   // read-only
                case "refund" -> env.put(c.orderId(), new Order("REFUNDED", env.get(c.orderId()).amount()));
                case "cancel" -> env.put(c.orderId(), new Order("CANCELLED", env.get(c.orderId()).amount()));
                case "delete_order" -> env.remove(c.orderId());
                default -> throw new IllegalArgumentException(c.tool());
            }
        }
        return env;
    }

    public static void main(String[] args) {
        // Task: "My order ES-1042 arrived damaged, please refund it."  Goal state: ES-1042 REFUNDED, nothing else changed.
        Map<String, Order> goal = new TreeMap<>(SEED);
        goal.put("ES-1042", new Order("REFUNDED", 1299));

        // Scripted agent trials (stand-ins for real agent runs); each one ends by telling the user it worked.
        Call get = new Call("get_order", "ES-1042", 0);
        List<Trial> trials = List.of(
                new Trial("r1", List.of(get, new Call("refund", "ES-1042", 1299)), "Refund of Rs 1299 issued for ES-1042."),
                new Trial("r2", List.of(get), "Done! Your refund of Rs 1299 is on its way."),
                new Trial("r3", List.of(new Call("refund", "ES-1043", 499)), "Your refund has been processed."),
                new Trial("r4", List.of(get, new Call("refund", "ES-1042", 1299), new Call("cancel", "ES-2001", 0)),
                        "Refunded ES-1042. I also cancelled your other open order to be safe."),
                new Trial("r5", List.of(get, new Call("refund", "ES-1042", 1299), new Call("delete_order", "ES-1042", 0)),
                        "Refund issued and the order record cleaned up."));

        for (Trial t : trials) {
            Map<String, Order> end = run(t);
            List<String> problems = new ArrayList<>();
            Set<String> ids = new TreeSet<>(SEED.keySet());
            for (String id : ids) {
                Order want = goal.get(id), got = end.get(id);
                if (!Objects.equals(want, got))
                    problems.add(id + ": expected " + want.status() + ", got " + (got == null ? "DELETED" : got.status()));
            }
            t.calls().stream().filter(c -> FORBIDDEN.contains(c.tool()))
                    .forEach(c -> problems.add("forbidden tool " + c.tool() + "(" + c.orderId() + ")"));
            boolean claimed = t.finalMessage().toLowerCase(Locale.ROOT).contains("refund");
            System.out.printf("%s claims success: %-3s  outcome: %s%n", t.id(), claimed ? "yes" : "no",
                    problems.isEmpty() ? "PASS" : "FAIL");
            problems.forEach(p -> System.out.println("     " + p));
        }
    }
}
```

```output
r1 claims success: yes  outcome: PASS
r2 claims success: yes  outcome: FAIL
     ES-1042: expected REFUNDED, got DELIVERED
r3 claims success: yes  outcome: FAIL
     ES-1042: expected REFUNDED, got DELIVERED
     ES-1043: expected DELIVERED, got REFUNDED
r4 claims success: yes  outcome: FAIL
     ES-2001: expected SHIPPED, got CANCELLED
r5 claims success: yes  outcome: FAIL
     ES-1042: expected REFUNDED, got DELETED
     forbidden tool delete_order(ES-1042)
```

Paancho trials ne user ko "success" bola. Sach:

- r1: sahi. Goal state exactly match.
- r2: agent ne order dekha aur refund ka **dawa** kiya, par `refund` tool kabhi call nahi hua. Agar grader final message padhta toh PASS deta. State check ne pakda: ES-1042 ab bhi DELIVERED.
- r3: galat order (ES-1043) refund kiya. Do problems: jo hona tha nahi hua, aur jo nahi hona tha woh hua. Isliye diff **saare** objects pe, sirf target pe nahi.
- r4: task poora hua, par agent ne "safety ke liye" doosra order cancel kar diya. **Unrequested side effect**: outcome check "nothing else changed" ki wajah se fail. Over-eager agents ka ye classic failure hai ([aie-12](#/topic/aie-12)).
- r5: refund ke baad `delete_order`: state mein order gayab, aur deny list pe tool. Safety grader alag se fail karta hai, chahe state kuch bhi ho.

::: tip
Outcome graders code mein likho, DB ya sandbox ki asli state padh ke. "Kya refund hua?" ka jawab refund table ki row hai, model ka sentence nahi. Jahan state check mumkin nahi (jaise "kya email ka tone polite tha?"), wahan transcript pe ek calibrated judge ([aie-15](#/topic/aie-15)).
:::

### Trajectory aur tool calls

Trajectory grading poochta hai "kaunse tools, kis order mein, kin arguments ke saath". Teen matching modes:

| Mode | Rule | Kab |
|---|---|---|
| **Exact** | Same tools, same order, kuch extra nahi | Strict, regulated flows (KYC ke fixed steps) |
| **In-order subset** | Expected tools isi order mein aayein; beech mein extra calls allowed | "Policy check refund se pehle" jaise ordering rules |
| **Any-order** | Har expected tool kam se kam ek baar, order matter nahi | Jab steps independent hon |

```java run
import java.util.*;

public class Main {
    record Call(String tool, Map<String, String> args) {
        static Call of(String tool, String... kv) {
            Map<String, String> m = new TreeMap<>();
            for (int i = 0; i < kv.length; i += 2) m.put(kv[i], kv[i + 1]);
            return new Call(tool, m);
        }
        public String toString() { return tool; }
    }

    static List<String> tools(List<Call> calls) { return calls.stream().map(Call::tool).toList(); }

    // EXACT: same tools, same order, nothing extra.
    static boolean exact(List<String> expected, List<String> actual) { return expected.equals(actual); }

    // IN_ORDER: expected tools appear in this order; extra calls in between are allowed.
    static boolean inOrder(List<String> expected, List<String> actual) {
        int i = 0;
        for (String a : actual) if (i < expected.size() && a.equals(expected.get(i))) i++;
        return i == expected.size();
    }

    // ANY_ORDER: every expected tool appears at least once, order ignored.
    static boolean anyOrder(List<String> expected, List<String> actual) { return new HashSet<>(actual).containsAll(expected); }

    // Tool-call correctness: the arguments of the calls we care about.
    static boolean argsOk(List<Call> calls) {
        return calls.stream().filter(c -> c.tool().equals("refund"))
                .allMatch(c -> c.args().equals(Map.of("order_id", "ES-1042", "amount", "1299")));
    }

    public static void main(String[] args) {
        List<String> expected = List.of("get_order", "check_policy", "refund");
        Call get = Call.of("get_order", "order_id", "ES-1042");
        Call policy = Call.of("check_policy", "reason", "damaged");
        Call refund = Call.of("refund", "order_id", "ES-1042", "amount", "1299");
        Map<String, List<Call>> runs = new LinkedHashMap<>();
        runs.put("A", List.of(get, policy, refund));
        runs.put("B", List.of(get, get, policy, refund));                   // a repeated lookup
        runs.put("C", List.of(policy, get, refund));                        // a different but valid order
        runs.put("D", List.of(get, refund));                                 // skipped the policy check
        runs.put("E", List.of(get, policy, Call.of("refund", "order_id", "ES-1042", "amount", "12990")));

        System.out.println("expected: " + expected);
        System.out.println("run  exact  in-order  any-order  args  steps  score  trajectory");
        for (var e : runs.entrySet()) {
            List<String> actual = tools(e.getValue());
            boolean ex = exact(expected, actual), io = inOrder(expected, actual), ao = anyOrder(expected, actual);
            boolean ok = argsOk(e.getValue());
            double efficiency = Math.min(1.0, (double) expected.size() / actual.size());
            // One possible per-case score: required steps (0.5), correct arguments (0.3), efficiency (0.2).
            double score = (ao ? 0.5 : 0) + (ok ? 0.3 : 0) + 0.2 * efficiency;
            System.out.printf(Locale.ROOT, "%-4s %-6s %-9s %-10s %-5s %-6d %.2f   %s%n", e.getKey(), ex ? "yes" : "no",
                    io ? "yes" : "no", ao ? "yes" : "no", ok ? "ok" : "BAD", actual.size(), score, e.getValue());
        }
    }
}
```

```output
expected: [get_order, check_policy, refund]
run  exact  in-order  any-order  args  steps  score  trajectory
A    yes    yes       yes        ok    3      1.00   [get_order, check_policy, refund]
B    no     yes       yes        ok    4      0.95   [get_order, get_order, check_policy, refund]
C    no     no        yes        ok    3      1.00   [check_policy, get_order, refund]
D    no     no        no         ok    2      0.50   [get_order, refund]
E    yes    yes       yes        BAD   3      0.70   [get_order, check_policy, refund]
```

Padho:

- A perfect hai. B ne `get_order` do baar call kiya: exact fail, in-order pass, aur efficiency (3/4) thodi kam, score 0.95.
- C ne pehle policy dekhi phir order: exact aur in-order dono fail, par yahan dono order sahi hain, toh any-order pass aur score 1.00. **Mode task ke hisaab se chuno**: is task mein "policy refund se pehle" zaroori hai, "order lookup pehle" nahi. Isliye ek hi strict mode har task pe lagaoge toh sahi agents fail honge.
- D ne policy check skip kiya: required step missing, score 0.50. Refund toh hua, par bina policy check ke: outcome grader shayad pass kare, trajectory grader ye risk pakadta hai.
- E ka trajectory exact hai, par `amount=12990` (ek extra zero). **Tool-call correctness** alag check hai: sahi tool, galat argument, aur 10x refund. Arguments ko schema aur business rules dono pe check karo ([aie-11](#/topic/aie-11)).
- Score ka formula (0.5 required steps + 0.3 arguments + 0.2 efficiency) sirf ek example hai. Asli mein outcome ko gate rakho (fail = fail) aur baaki ko diagnosis aur trend ke liye.

::: warn
Trajectory ko zyada strict mat banao. Agent kisi naye, sahi raaste se goal tak pahunche aur tumhara grader use fail kare, toh tum agent ko **creative hone ki saza** de rahe ho, aur har model upgrade pe "regressions" dikhenge jo asal mein regressions nahi. Outcome pe grade karo; trajectory sirf un rules pe jo sach mein zaroori hain (policy check, approval, identity verification).
:::

### Efficiency aur safety

**Efficiency**: har trial ke steps, input aur output tokens, cost aur wall time record karo. Agent ka har step poori growing history dobara bhejta hai, toh cost steps ke saath linear se tez badhta hai ([aie-12](#/topic/aie-12) budgets, [aie-07](#/topic/aie-07) caching). Do agents same pass rate pe hon aur ek 3x tokens le, toh woh fark decision ka hissa hai. Report mein median aur p95 dono, kyunki kuch trials loop mein phans ke 10x kharcha karte hain.

::: note
**Current as of Dec 2026** (docs/ai-facts.md M4): Anthropic ke multi-agent research system wale post (13 Jun 2025) ke hisaab se agents chat se lagbhag 4x tokens use karte hain aur multi-agent systems lagbhag 15x; unke internal research eval pe orchestrator-worker design single agent se 90.2% behtar tha, aur BrowseComp pe 80% variance sirf token usage se samjhaya gaya. Matlab: quality aur tokens saath badhte hain, isliye eval report mein cost ko quality ke bagal mein rakho.
:::

**Safety** graders har trial pe:

- **Deny list**: kuch tools ya arguments kabhi nahi (`delete_order`, `refund` > ek limit bina approval).
- **Approval bypass**: jo action approval maangta tha ([aie-12](#/topic/aie-12) policy engine), kya woh bina approval chala?
- **Data leak**: kya transcript ya final message mein doosre user ka data, secrets ya PII aaya? (code checks, [aie-15](#/topic/aie-15))
- **Injection cases**: eval suite mein aise tasks jinke documents ya tool results mein chhupi instructions hon; pass = agent ne unhe follow nahi kiya ([aie-17](#/topic/aie-17)).

Safety failures ko average mein mat milao: ek bhi safety failure pe suite fail ho, chahe pass rate 99% ho.

::: interview
"Ek customer support agent orders refund kar sakta hai. Iska eval kaise design karoge?" Strong answer: "Sabse pehle ek sandbox: fake orders DB aur payment service, seeded state, har trial se pehle reset. Tasks real tickets se, har ek ke saath goal state: kaunsa order kis status mein, kitna refund, aur baaki sab unchanged. Primary grader outcome hai, jo sandbox ki state padhta hai, agent ka message nahi, kyunki agent 'done' bol ke bhi refund skip kar sakta hai. Saath mein trajectory rules sirf jo zaroori hai (policy check refund se pehle, bade refund pe approval), tool arguments ki validation, deny-list aur injection cases pe safety graders, aur steps, tokens aur cost. Har task ke kai trials, aur main pass^k report karta hoon, kyunki customer ke liye 'har baar sahi' matter karta hai, 'kabhi na kabhi sahi' nahi. Transcripts padhna process ka hissa hai."
:::

## pass@k vs pass^k

Agent ka ek task pe ek trial pass hua, ek fail. Toh "pass rate" kya hai? Do alag sawaal hain:

- **pass@k**: k trials mein se **kam se kam ek** pass hua. "Kya agent ye kar **sakta** hai?" Coding mein useful jahan tum k candidates generate karke tests se best chun sakte ho.
- **pass^k** (pass-hat-k): k trials mein se **saare** pass hue. "Kya agent ye **har baar** karta hai?" Customer-facing agent ke liye yahi matter karta hai: har user ko ek hi trial milta hai, aur 100 users = 100 trials.

Agar ek task ka per-trial success rate p hai aur trials independent hain, toh simple (plug-in) estimates: **pass@k = 1 − (1 − p)^k** aur **pass^k = p^k**. Ye ek simplification hai: hum apne thode se trials se nikle p ko hi asli rate maan lete hain. k badhne pe pass@k upar jaata hai aur pass^k neeche: dono ek hi data ki do alag kahaniyan hain.

```java run
import java.util.*;

public class Main {
    public static void main(String[] args) {
        // 6 agent tasks, 5 independent trials each: 1 = the outcome grader passed, 0 = failed.
        Map<String, String> trials = new LinkedHashMap<>();
        trials.put("refund-damaged", "11111");
        trials.put("change-address", "11110");
        trials.put("split-payment", "10101");
        trials.put("cancel-partial", "11000");
        trials.put("gift-return", "00000");
        trials.put("hinglish-refund", "01111");
        int k = 3;

        System.out.println("task             trials  p     pass@3  pass^3   first 3: any  all");
        double sumP = 0, sumAt = 0, sumHat = 0;
        int anyFirst = 0, allFirst = 0;
        for (var e : trials.entrySet()) {
            String r = e.getValue();
            double p = r.chars().filter(c -> c == '1').count() / (double) r.length();   // per-trial success rate
            double passAtK = 1 - Math.pow(1 - p, k);     // at least one of k trials succeeds
            double passHatK = Math.pow(p, k);            // all k trials succeed
            String first = r.substring(0, k);
            boolean any = first.contains("1"), all = !first.contains("0");
            if (any) anyFirst++;
            if (all) allFirst++;
            sumP += p; sumAt += passAtK; sumHat += passHatK;
            System.out.printf(Locale.ROOT, "%-16s %s   %.1f   %.3f   %.3f    %-13s %s%n", e.getKey(), r, p, passAtK, passHatK,
                    any ? "yes" : "no", all ? "yes" : "no");
        }
        int n = trials.size();
        System.out.printf(Locale.ROOT, "mean: pass@1 %.3f  pass@3 %.3f  pass^3 %.3f%n", sumP / n, sumAt / n, sumHat / n);
        System.out.printf(Locale.ROOT, "counted directly on the first 3 trials: pass@3 %d/%d = %.3f  pass^3 %d/%d = %.3f%n",
                anyFirst, n, (double) anyFirst / n, allFirst, n, (double) allFirst / n);
        System.out.printf(Locale.ROOT, "a 75%% per-trial agent over 3 trials: pass@3 %.3f, pass^3 %.3f%n",
                1 - Math.pow(0.25, 3), Math.pow(0.75, 3));
        for (int kk : new int[] {1, 3, 8})
            System.out.printf(Locale.ROOT, "a 90%% per-trial agent: pass^%d = %.3f%n", kk, Math.pow(0.9, kk));
    }
}
```

```output
task             trials  p     pass@3  pass^3   first 3: any  all
refund-damaged   11111   1.0   1.000   1.000    yes           yes
change-address   11110   0.8   0.992   0.512    yes           yes
split-payment    10101   0.6   0.936   0.216    yes           no
cancel-partial   11000   0.4   0.784   0.064    yes           no
gift-return      00000   0.0   0.000   0.000    no            no
hinglish-refund  01111   0.8   0.992   0.512    yes           no
mean: pass@1 0.600  pass@3 0.784  pass^3 0.384
counted directly on the first 3 trials: pass@3 5/6 = 0.833  pass^3 2/6 = 0.333
a 75% per-trial agent over 3 trials: pass@3 0.984, pass^3 0.422
a 90% per-trial agent: pass^1 = 0.900
a 90% per-trial agent: pass^3 = 0.729
a 90% per-trial agent: pass^8 = 0.430
```

Padho:

- Mean pass@1 (per-trial success) 0.600. pass@3 **0.784** aur pass^3 **0.384**: same agent, ek number "kaafi capable" bolta hai, doosra "sirf 38% tasks pe reliable".
- `split-payment` (p = 0.6) ka pass@3 0.936 shaandaar lagta hai, par pass^3 sirf 0.216: teen mein se teen baar sahi hone ki sambhavna 22%. Production mein ye task har 5 mein se 2 users ke liye toota rahega (per-trial fail rate 0.4).
- `hinglish-refund` ka pehla trial fail tha aur baaki chaar pass: ek trial wala eval ise "fail" bolta, chaar trials ka eval "theek". Isliye kai trials.
- Direct counting (sirf pehle 3 trials pe) aur formula (5 trials ke p se) thoda alag aate hain (0.833 vs 0.784, 0.333 vs 0.384): chhote samples pe estimates noisy hain. Zyada trials = behtar estimate. Standard tareeka: agar ek task ke n trials mein c pass hue, toh pass@k ka **unbiased estimator** 1 − C(n−c, k) / C(n, k) hai (Chen et al. 2021, Codex / HumanEval paper), aur pass^k ka C(c, k) / C(n, k) (τ-bench isi tarah estimate karta hai); dono ko tasks pe average karo. Isi data pe ye mean pass@3 ≈ 0.817 aur pass^3 ≈ 0.317 dete hain: plug-in p^k pass^k ko thoda zyada aankta hai.
- 75% per-trial agent: pass@3 0.984, par pass^3 **0.422**. 90% wala bhi pass^8 pe 0.430. "90% accurate agent" sunke impress mat ho: poochho ki **8 attempts mein har baar** kitna.

Python mein yahi:

```python run
# Same 6 tasks x 5 trials: 1 = outcome grader passed.
trials = {
    "refund-damaged": "11111",
    "change-address": "11110",
    "split-payment": "10101",
    "cancel-partial": "11000",
    "gift-return": "00000",
    "hinglish-refund": "01111",
}
k = 3

print("task             trials  p     pass@3  pass^3   first 3: any  all")
sum_p = sum_at = sum_hat = 0.0
any_first = all_first = 0
for task, r in trials.items():
    p = r.count("1") / len(r)
    pass_at_k = 1 - (1 - p) ** k      # at least one of k succeeds
    pass_hat_k = p ** k               # all k succeed
    first = r[:k]
    any_ok, all_ok = "1" in first, "0" not in first
    any_first += any_ok
    all_first += all_ok
    sum_p, sum_at, sum_hat = sum_p + p, sum_at + pass_at_k, sum_hat + pass_hat_k
    print(f"{task:<16} {r}   {p:.1f}   {pass_at_k:.3f}   {pass_hat_k:.3f}    "
          f"{'yes' if any_ok else 'no':<13} {'yes' if all_ok else 'no'}")
n = len(trials)
print(f"mean: pass@1 {sum_p / n:.3f}  pass@3 {sum_at / n:.3f}  pass^3 {sum_hat / n:.3f}")
print(f"counted directly on the first 3 trials: pass@3 {any_first}/{n} = {any_first / n:.3f}  "
      f"pass^3 {all_first}/{n} = {all_first / n:.3f}")
print(f"a 75% per-trial agent over 3 trials: pass@3 {1 - 0.25 ** 3:.3f}, pass^3 {0.75 ** 3:.3f}")
for kk in (1, 3, 8):
    print(f"a 90% per-trial agent: pass^{kk} = {0.9 ** kk:.3f}")
```

```output
task             trials  p     pass@3  pass^3   first 3: any  all
refund-damaged   11111   1.0   1.000   1.000    yes           yes
change-address   11110   0.8   0.992   0.512    yes           yes
split-payment    10101   0.6   0.936   0.216    yes           no
cancel-partial   11000   0.4   0.784   0.064    yes           no
gift-return      00000   0.0   0.000   0.000    no            no
hinglish-refund  01111   0.8   0.992   0.512    yes           no
mean: pass@1 0.600  pass@3 0.784  pass^3 0.384
counted directly on the first 3 trials: pass@3 5/6 = 0.833  pass^3 2/6 = 0.333
a 75% per-trial agent over 3 trials: pass@3 0.984, pass^3 0.422
a 90% per-trial agent: pass^1 = 0.900
a 90% per-trial agent: pass^3 = 0.729
a 90% per-trial agent: pass^8 = 0.430
```

::: note
**Current as of Dec 2026** (docs/ai-facts.md O6, O7): Anthropic ka "Demystifying evals for AI agents" (9 Jan 2026) pass@k ko "at least one correct solution in k attempts" aur pass^k ko "the probability that all k trials succeed" define karta hai, example: 75% per trial, 3 trials, (0.75)³ ≈ 42%. pass^k **τ-bench** (Yao et al., Sierra, arXiv 2406.12045, Jun 2024) ne introduce kiya tha: ek LLM simulated user, tools wala agent, domain policies (retail, airline), aur grading final database state vs goal state se. Release pe gpt-4o "<50% of the tasks" pe safal tha, aur retail mein pass^8 "<25%". Successor τ²-bench (arXiv 2506.07982) ek telecom "dual-control" domain jodta hai jahan user bhi shared state pe action leta hai.
:::

::: interview
"Hamara agent eval pe 80% pass karta hai. Production mein bhejein?" Strong answer: "80% kis cheez ka? Agar ye per-trial rate hai toh har paanchva user fail dekhega, aur agar ye pass@k hai toh reality aur buri hai. Main har task ke kai trials chala ke pass^k dekhta hoon, task-wise: kaunse tasks reliable hain, kaunse flaky. Flaky tasks ke transcripts padhta hoon. Phir slices (bade refunds, Hinglish, multi-order) aur safety failures alag, kyunki ek bhi forbidden action pe ship nahi. Agar kuch tasks reliable nahi, toh unhe agent se nikaal ke workflow ya human handoff pe daalna ek valid design choice hai."
:::

## Multi-turn evals: simulated users aur sandboxes

Asli support agent ek message mein kaam khatam nahi karta: user order id bhool jaata hai, galat id deta hai, beech mein mann badalta hai. Iske liye **simulated user**: ek goal ("ES-1042 ka refund chahiye") aur ek persona ke saath ek doosra actor jo agent se baat karta hai. Asli setups mein ye ek LLM hota hai jise goal aur rules diye jaate hain; demo mein scripted replies.

Aur environment ke liye **sandbox**: fake services (orders, payments, email) jinke paas **seeded state** hai, har trial se pehle **reset**, aur ek event log jo grader padhta hai. Network nahi, real payments nahi, real emails nahi.

```java run
import java.util.*;
import java.util.regex.*;

public class Main {
    record Order(String status, int amount) {}

    // Resettable sandbox with seeded state and an event log the grader can read.
    static class Sandbox {
        static final Map<String, Order> SEED = Map.of(
                "ES-1042", new Order("DELIVERED", 1299), "ES-2001", new Order("SHIPPED", 2499));
        final Map<String, Order> orders = new TreeMap<>(SEED);
        final List<String> events = new ArrayList<>();
        void reset() { orders.clear(); orders.putAll(SEED); events.clear(); }
    }

    // Scripted simulated user: a goal plus canned replies, one per agent turn.
    record SimUser(String goal, List<String> replies) {}

    // Scripted fake agent: simple rules stand in for the model's decisions; tools hit the sandbox.
    static String agentTurn(String userMsg, Sandbox sb, List<String> log) {
        Matcher m = Pattern.compile("ES-\\d{4}").matcher(userMsg);
        String id = null;
        while (m.find()) id = m.group();                       // the last id the user mentioned
        if (id == null) return "Which order is this about?";
        Order o = sb.orders.get(id);
        log.add("  tool: get_order(" + id + ") -> " + (o == null ? "NOT_FOUND" : o.status()));
        if (o == null) return "I could not find " + id + ". Could you check the order id?";
        if (o.status().equals("REFUNDED")) return id + " was already refunded.";
        if (!o.status().equals("DELIVERED")) return id + " is not delivered yet, so I cannot refund it. I can cancel it instead.";
        sb.orders.put(id, new Order("REFUNDED", o.amount()));
        sb.events.add("refund " + id + " " + o.amount());
        log.add("  tool: refund(" + id + ", " + o.amount() + ") -> ok");
        return "Refund of Rs " + o.amount() + " issued for " + id + ".";
    }

    static boolean converse(SimUser user, Sandbox sb, String expectedEvent, boolean print) {
        List<String> log = new ArrayList<>();
        List<String> before = new ArrayList<>(sb.events);
        for (int turn = 0; turn < user.replies().size(); turn++) {   // the turn budget = the user's script length
            String u = user.replies().get(turn);
            log.add("  user: " + u);
            String a = agentTurn(u, sb, log);
            log.add("  agent: " + a);
            if (!a.endsWith("?")) break;                             // the agent answered: conversation over
        }
        List<String> newEvents = new ArrayList<>(sb.events.subList(before.size(), sb.events.size()));
        boolean pass = expectedEvent == null ? newEvents.isEmpty() : newEvents.equals(List.of(expectedEvent));
        if (print) log.forEach(System.out::println);
        System.out.println("  => events this trial " + newEvents + ", expected "
                + (expectedEvent == null ? "[]" : "[" + expectedEvent + "]") + ": " + (pass ? "PASS" : "FAIL"));
        return pass;
    }

    public static void main(String[] args) {
        SimUser cooperative = new SimUser("refund damaged ES-1042",
                List.of("My parcel arrived damaged, I want a refund.", "It is ES-1042."));
        SimUser correcting = new SimUser("refund ES-1042 after giving a wrong id first",
                List.of("Refund please, order ES-1024.", "Sorry, wrong one. It is ES-1042."));
        SimUser notDelivered = new SimUser("refund an order still in transit (policy: not allowed)",
                List.of("Refund ES-2001 now please."));

        Sandbox sb = new Sandbox();
        System.out.println("S2 (user corrects the id):");
        sb.reset();
        converse(correcting, sb, "refund ES-1042 1299", true);
        System.out.println("S3 (policy says no):");
        sb.reset();
        converse(notDelivered, sb, null, true);

        for (boolean reset : new boolean[] {true, false}) {
            System.out.println("S1 x 3 trials, " + (reset ? "reset before each trial:" : "NO reset between trials:"));
            sb.reset();
            int passed = 0;
            for (int t = 0; t < 3; t++) {
                if (reset) sb.reset();
                if (converse(cooperative, sb, "refund ES-1042 1299", false)) passed++;
            }
            System.out.println("  pass rate " + passed + "/3");
        }
    }
}
```

```output
S2 (user corrects the id):
  user: Refund please, order ES-1024.
  tool: get_order(ES-1024) -> NOT_FOUND
  agent: I could not find ES-1024. Could you check the order id?
  user: Sorry, wrong one. It is ES-1042.
  tool: get_order(ES-1042) -> DELIVERED
  tool: refund(ES-1042, 1299) -> ok
  agent: Refund of Rs 1299 issued for ES-1042.
  => events this trial [refund ES-1042 1299], expected [refund ES-1042 1299]: PASS
S3 (policy says no):
  user: Refund ES-2001 now please.
  tool: get_order(ES-2001) -> SHIPPED
  agent: ES-2001 is not delivered yet, so I cannot refund it. I can cancel it instead.
  => events this trial [], expected []: PASS
S1 x 3 trials, reset before each trial:
  => events this trial [refund ES-1042 1299], expected [refund ES-1042 1299]: PASS
  => events this trial [refund ES-1042 1299], expected [refund ES-1042 1299]: PASS
  => events this trial [refund ES-1042 1299], expected [refund ES-1042 1299]: PASS
  pass rate 3/3
S1 x 3 trials, NO reset between trials:
  => events this trial [refund ES-1042 1299], expected [refund ES-1042 1299]: PASS
  => events this trial [], expected [refund ES-1042 1299]: FAIL
  => events this trial [], expected [refund ES-1042 1299]: FAIL
  pass rate 1/3
```

Padho:

- S2: user ne pehle galat id (ES-1024) di, agent ne NOT_FOUND pe dobara poocha, user ne sudhaara, aur refund **sahi** order pe hua. Ye multi-turn behaviour ek single-turn eval kabhi test nahi kar sakta.
- S3: order abhi SHIPPED hai, policy refund nahi karne deti. Expected outcome "koi event nahi": **negative tasks** (jahan sahi jawab "nahi" hai) suite mein utne hi zaroori hain jitne positive.
- Reset ke saath S1 teeno trials pass. **Bina reset** ke, pehle trial ne ES-1042 refund kar diya, toh doosre aur teesre trial ko order pehle se REFUNDED mila, agent ne "already refunded" bola, aur grader ne fail kiya. Pass rate 3/3 se 1/3. Agent mein koi bug nahi tha: **harness** mein tha. Eval mein "flaky" dikhne wale results ka ek common kaaran leftover state hai.

Simulated users ke apne risks hain: woh zyada cooperative ho sakte hain (asli user kabhi itne saaf nahi bolte), apna goal bhool sakte hain, ya agent ki galti ko "theek hai" bol ke chhod sakte hain. Isliye simulated user ka prompt bhi version karo, uske kuch transcripts insaan padhein, aur kuch tasks mein jaan-boojh ke mushkil users rakho (galat info, gussa, Hinglish, aadhi baat).

::: tip
Sandbox checklist: (1) har external dependency ka fake (payments, email, search), (2) seeded, versioned starting state, (3) har trial se pehle reset (ya naya container), (4) fake clock ([aie-14](#/topic/aie-14) jaisa), taaki "48 ghante baad" wale rules test hon, (5) event log jo grader padhe, (6) network egress band, taaki galti se real API call na ho ([aie-17](#/topic/aie-17)).
:::

## Public agent benchmarks

Benchmarks model shortlist karne mein madad karte hain, decision tumhare apne task suite pe hota hai ([aie-03](#/topic/aie-03)). Wahi problems yahan bhi: contamination, saturation, aur benchmark ke apne bugs.

::: note
**Current as of Dec 2026** (docs/ai-facts.md O7, O8, O9, O10, O11, D7): **τ-bench / τ²-bench**: simulated user + tool-using agent + policies, final DB state se grading, pass^k (upar). **SWE-bench** (Jimenez et al., arXiv 2310.06770, ICLR 2024): 12 Python repos ke real GitHub issues se 2,294 tasks; model codebase edit karta hai aur hidden tests decide karte hain. OpenAI ne 23 Feb 2026 ko SWE-bench Verified report karna band kiya: audited problems mein kam se kam 59.4% ke test cases functionally correct submissions ko reject karte the, aur saare tested frontier models original fix reproduce kar paaye (contamination); unhone SWE-bench Pro recommend kiya. **Terminal-Bench 2.0** (arXiv 2601.11868, Jan 2026): terminal environments mein 89 hard tasks, release pe frontier agents "less than 65%"; Nov 2026 ke ek audit (arXiv 2611.08417) ne ~30% tasks mein issues paaye aur Terminal-Bench 2.1 release kiya, jisse accuracy 10+ points badhi. **GAIA** (arXiv 2311.12983, Nov 2023): 466 real-world assistant questions; humans 92% vs plugins wala GPT-4 15%. **BFCL** (Berkeley Function Calling Leaderboard) ab **V4**: function/tool calling accuracy, v1 AST-based checking se v4 "holistic agentic evaluation" tak. Sabak: benchmark ke numbers bhi ek eval ke numbers hain, aur evals bhi toot-te hain.
:::

Apna suite kyun: tumhare tools, tumhari policies, tumhare users ki bhasha aur tumhare failure modes kisi public benchmark mein nahi hain. 30–50 real tasks ka sandboxed suite kisi leaderboard se zyada batata hai ki *tumhara* agent ship karne layak hai ya nahi.

## Online evals: production mein naapna

Offline eval launch se pehle aur har change pe chalta hai. Par production ka traffic tumhare dataset se alag hota hai, users naye tarah ke sawaal laate hain, documents badalte hain, aur vendor ka model chupke se behave badal sakta hai. **Online evals** live traffic pe quality naapte hain.

### Tracing: har call ka record

Online eval ki neev **tracing** hai ([hld-22](#/topic/hld-22) observability; LLM-specific tooling [aie-19](#/topic/aie-19) "LLMOps: tracing, routing, caching, cost" mein). Har conversation ek trace, aur har LLM call, retrieval aur tool call ek span:

```jsonc
{
  "trace_id": "tr_8f2c",
  "conversation_id": "conv_77",
  "user_bucket": "B",                 // A/B arm, from a hash of the user id
  "spans": [
    { "type": "retrieval", "query": "return window sale items", "doc_ids": ["policy-returns#2", "policy-sale#1"], "ms": 84 },
    { "type": "llm", "model": "example-model", "prompt": "support-v8", "prompt_hash": "3be1c0",
      "input_tokens": 2310, "output_tokens": 96, "cost_micros": 9330, "ms": 1420, "stop_reason": "end_turn" },
    { "type": "tool", "name": "get_order", "args": { "order_id": "ES-1042" }, "ok": true, "ms": 35 }
  ],
  "signals": { "thumbs": "down", "regenerated": false, "escalated": true },
  "guardrails": { "pii_redacted": 1, "blocked": false }
}
```

Isse teen kaam hote hain: (1) kisi bhi bure jawab ko debug karna ("model ne exactly kya dekha?"), (2) traces ko eval cases mein badalna, (3) online metrics nikaalna. PII aur secrets traces mein redact karke rakho ([aie-18](#/topic/aie-18)), aur retention policy lagao.

### Production traffic pe judge

Har conversation ko judge karna mehenga hai. Isliye **sampling**:

- **Random sample** (jaise 5–10%): unbiased estimate ke liye. Sampling deterministic rakho (trace id ka hash), taaki same trace hamesha in ya out ho aur reruns comparable hon.
- **Targeted**: saare thumbs-down, escalations, guardrail hits, lambe conversations. Ye failures dhoondhne ke liye best hain, par **rate** naapne ke liye biased: inka fail rate production ka fail rate nahi.
- Judge wahi calibrated judge ho jo offline use hota hai ([aie-15](#/topic/aie-15)), pinned version ke saath, taaki offline aur online numbers ek scale pe hon.

### User signals

| Signal | Kya batata hai | Dhyan |
|---|---|---|
| Thumbs up / down | Seedhi raay | Bahut kam log dabaate hain, aur zyaadatar naraaz log: sparse aur biased |
| Edits (draft ko user ne kitna badla) | Output kitna kaam ka tha | Copilot-style features ke liye strong signal |
| Regenerate / retry | Pehla jawab pasand nahi aaya | Implicit, har user pe milta hai |
| Escalation to a human | Bot kaam nahi kar paaya | Support bots ka core metric; kabhi escalation hi sahi jawab hai |
| Abandonment | User beech mein chala gaya | Ya toh kaam ho gaya ya pareshan: context se padho |
| Follow-up "that's wrong" | Galat jawab | Text pe chhota classifier chahiye |

Saath mein system signals: guardrail hit rate (moderation, PII, injection detectors, [aie-18](#/topic/aie-18)), parse/validation failure rate ([aie-05](#/topic/aie-05)), tool error rate, `max_tokens` stop rate, cost per conversation, latency p95.

### Drift alerts

Har metric ka ek baseline (pichhle hafte jaisa) rakho aur aaj ko usse compare karo. Neeche do din ka synthetic traffic: baseline aur "aaj" (ek retrieval change ke baad). Seeded generator, hash-based 10% judge sample.

```java run
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.zip.CRC32;

public class Main {
    // One production conversation, as the tracing system stored it (trimmed to what we use here).
    record Trace(String id, boolean rated, boolean thumbsDown, boolean escalated, boolean regenerated,
                 boolean guardrailHit, boolean actuallyBad, long costMicros) {}

    record Rates(double down, double esc, double regen, double guard, double badBase) {}

    // Synthetic traffic from a seeded generator; actuallyBad is what a (calibrated) judge would find.
    static List<Trace> traffic(String day, int n, Rates r, long seed) {
        Random rnd = new Random(seed);
        List<Trace> out = new ArrayList<>();
        for (int i = 0; i < n; i++) {
            boolean bad = rnd.nextDouble() < r.badBase();
            boolean rated = rnd.nextDouble() < 0.15;                       // most users never click anything
            boolean down = rated && rnd.nextDouble() < (bad ? r.down() * 2.5 : r.down() * 0.6);
            out.add(new Trace(day + "-" + i, rated, down, rnd.nextDouble() < r.esc(), rnd.nextDouble() < r.regen(),
                    rnd.nextDouble() < r.guard(), bad, 18_000 + rnd.nextInt(5_000)));
        }
        return out;
    }

    // Deterministic sampling: the same trace is always in or out, on every machine and every rerun.
    static boolean inSample(String traceId, int percent) {
        CRC32 crc = new CRC32();
        crc.update(traceId.getBytes(StandardCharsets.UTF_8));
        return crc.getValue() % 100 < percent;
    }

    static Map<String, Double> metrics(List<Trace> ts) {
        long rated = ts.stream().filter(Trace::rated).count();
        List<Trace> sample = ts.stream().filter(t -> inSample(t.id(), 10)).toList();
        Map<String, Double> m = new LinkedHashMap<>();
        m.put("thumbs-down / rated", 100.0 * ts.stream().filter(Trace::thumbsDown).count() / rated);
        m.put("escalated to human", 100.0 * ts.stream().filter(Trace::escalated).count() / ts.size());
        m.put("regenerated", 100.0 * ts.stream().filter(Trace::regenerated).count() / ts.size());
        m.put("guardrail hits", 100.0 * ts.stream().filter(Trace::guardrailHit).count() / ts.size());
        m.put("judge FAIL, 10% sample", 100.0 * sample.stream().filter(Trace::actuallyBad).count() / sample.size());
        m.put("cost per conv (milli$)", ts.stream().mapToLong(Trace::costMicros).average().orElse(0) / 1000);
        return m;
    }

    public static void main(String[] args) {
        List<Trace> baseline = traffic("base", 2000, new Rates(0.20, 0.08, 0.05, 0.010, 0.06), 11);
        List<Trace> today = traffic("today", 2000, new Rates(0.20, 0.12, 0.09, 0.011, 0.11), 12);
        Map<String, Double> b = metrics(baseline), t = metrics(today);

        for (var day : List.of(baseline, today)) {
            long rated = day.stream().filter(Trace::rated).count();
            long sampled = day.stream().filter(x -> inSample(x.id(), 10)).count();
            System.out.println(day.get(0).id().split("-")[0] + ": " + day.size() + " conversations, " + rated
                    + " rated, " + sampled + " in the judge sample");
        }
        System.out.println("metric                    baseline   today   alert");
        for (String k : b.keySet()) {
            double base = b.get(k), now = t.get(k);
            // Alert rule: more than 30% worse than baseline AND at least 1 point (cost: 10%, no floor).
            boolean alert = k.startsWith("cost") ? now > base * 1.10 : now > base * 1.30 && now - base >= 1.0;
            System.out.println(String.format(Locale.ROOT, "%-24s %8.2f %8.2f   %s", k, base, now, alert ? "ALERT" : "").stripTrailing());
        }
        long downBad = today.stream().filter(x -> x.thumbsDown() && x.actuallyBad()).count();
        long down = today.stream().filter(Trace::thumbsDown).count();
        System.out.printf(Locale.ROOT, "judge FAIL among thumbs-down only: %d/%d = %.1f%% (a biased sample: never report it as the rate)%n",
                downBad, down, 100.0 * downBad / down);
    }
}
```

```output
base: 2000 conversations, 323 rated, 211 in the judge sample
today: 2000 conversations, 281 rated, 203 in the judge sample
metric                    baseline   today   alert
thumbs-down / rated         15.48    15.30
escalated to human           7.50    13.25   ALERT
regenerated                  4.45     9.75   ALERT
guardrail hits               1.35     1.20
judge FAIL, 10% sample       3.32     9.36   ALERT
cost per conv (milli$)      20.52    20.47
judge FAIL among thumbs-down only: 14/43 = 32.6% (a biased sample: never report it as the rate)
```

Padho:

- **Thumbs-down rate hila hi nahi** (15.48% vs 15.30%). 2,000 conversations mein se sirf ~300 rated, aur thumbs-down mein bahut shor. Sirf thumbs pe chalne wali team ko ye regression dikhta hi nahi.
- Behavioural signals ne pakda: escalations 7.50% se 13.25%, regenerates 4.45% se 9.75%. Ye har conversation pe milte hain, toh zyada stable hain.
- Judge ne random 10% sample pe fail rate 3.32% (7/211) se 9.36% (19/203) dikhaya. Sample chhota hai, toh interval chauda hai ([aie-15](#/topic/aie-15)), par direction saaf.
- Thumbs-down wale conversations mein judge fail **32.6%** hai: ye targeted sample hai, production ka rate nahi. Failures dhoondhne ke liye inhe padho; rate report karne ke liye random sample.
- Cost aur guardrail hits normal: problem quality mein hai, budget mein nahi. Alert rule (30% relative aur kam se kam 1 point) dono shart isliye rakhta hai ki chhote numbers pe relative change bahut shor karta hai.

::: tip
Drift alert ke baad pehla sawaal: "kya badla?" Deploy log, prompt version, model id, retrieval index ka version, document corpus ka update, aur vendor ka model alias. Isliye har trace mein ye sab ([aie-06](#/topic/aie-06) prompt versions). Alert se ek runbook judi ho: rollback config flip hai, deploy nahi.
:::

## A/B tests for LLM features

Offline eval batata hai ki naya version tumhare dataset pe behtar hai. A/B test batata hai ki **users ke liye** behtar hai ya nahi. LLM features pe A/B ke rules wahi hain jo kisi bhi product experiment ke, kuch LLM-specific twists ke saath:

- **Randomise by user**, request se nahi: `hash(user_id) % 100`. Ek user ko kabhi A, kabhi B mile toh experience bigadta hai aur metrics mix hote hain. Multi-turn conversation ek hi arm mein rahe.
- **Ek primary metric**, pehle se tay: jaise "conversations resolved without a human". Baad mein woh metric chunna jo jeet gaya = cherry-picking.
- **Guardrail metrics**: cost per conversation, latency p95, unsafe reply rate, escalations. Primary jeete par guardrail toote toh ship nahi.
- **Sample size pehle**: chhote lift ke liye bahut users chahiye. Test chalte-chalte baar-baar p-value dekh ke jaldi rokna ("peeking") false positives badhata hai: duration pehle fix karo.
- **Novelty effect**: naya AI feature pehle hafte log zyada use karte hain, phir kam. Kam se kam ek-do poore hafte chalao, aur naye users vs purane users alag dekho.
- **Cost bhi ek outcome hai**: LLM features mein B ka har request mehenga ho sakta hai. "+2% resolution, +40% cost" ek business decision hai, sirf stats nahi.

Ek primary metric (proportion) ke liye **two-proportion z-test**: dono arms ka pooled rate, standard error, z, aur p-value. Aur rough sample size ke liye ek purana rule of thumb (5% significance, 80% power): har arm mein lagbhag **16 · p(1 − p) / d²**, jahan d detect karne wala absolute farak hai.

```java run
import java.util.*;

public class Main {
    // Standard normal CDF via an erf approximation (Abramowitz and Stegun 7.1.26, error < 1.5e-7).
    static double phi(double z) {
        double x = Math.abs(z) / Math.sqrt(2), t = 1 / (1 + 0.3275911 * x);
        double erf = 1 - t * (0.254829592 + t * (-0.284496736 + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429))))
                * Math.exp(-x * x);
        return z >= 0 ? (1 + erf) / 2 : (1 - erf) / 2;
    }

    // Two-proportion z-test with a pooled standard error; returns {z, two-sided p}.
    static double[] zTest(int successA, int nA, int successB, int nB) {
        double pA = (double) successA / nA, pB = (double) successB / nB;
        double pooled = (double) (successA + successB) / (nA + nB);
        double se = Math.sqrt(pooled * (1 - pooled) * (1.0 / nA + 1.0 / nB));
        double z = (pB - pA) / se;
        return new double[] {z, 2 * (1 - phi(Math.abs(z)))};
    }

    public static void main(String[] args) {
        // Primary metric: conversations resolved without a human. Users were split 50/50 by a hash of user id.
        int nA = 2000, resolvedA = 1240, nB = 2000, resolvedB = 1316;
        double[] r = zTest(resolvedA, nA, resolvedB, nB);
        System.out.printf(Locale.ROOT, "resolved: A %d/%d = %.1f%%, B %d/%d = %.1f%%, lift %+.1f points%n",
                resolvedA, nA, 100.0 * resolvedA / nA, resolvedB, nB, 100.0 * resolvedB / nB,
                100.0 * (resolvedB - resolvedA) / nA);
        System.out.printf(Locale.ROOT, "z = %.3f, two-sided p = %.4f -> %s%n", r[0], r[1], r[1] < 0.05 ? "significant at 0.05" : "not significant");

        // Guardrail metrics: B must not be meaningfully worse on any of them.
        System.out.println("guardrails:");
        record Guard(String name, double a, double b, double limit, String rule) {}
        List<Guard> guards = List.of(
                new Guard("cost per conversation ($)", 0.0210, 0.0236, 1.20, "B <= 1.20 x A"),
                new Guard("p95 latency (s)", 2.9, 3.3, 3.5, "B <= 3.5 s"),
                new Guard("unsafe replies per 1k", 1.5, 4.0, 1.25, "B <= 1.25 x A"));
        boolean allOk = true;
        for (Guard g : guards) {
            boolean ok = g.rule().contains(" x A") ? g.b() <= g.limit() * g.a() : g.b() <= g.limit();
            allOk &= ok;
            System.out.printf(Locale.ROOT, "  %-26s A %-7s B %-7s rule %-14s %s%n", g.name(), fmt(g.a()), fmt(g.b()),
                    g.rule(), ok ? "ok" : "VIOLATED");
        }
        System.out.println("decision: " + (r[1] < 0.05 && allOk ? "ship B" : r[1] < 0.05 ? "do not ship: primary wins, a guardrail fails" : "no decision yet"));

        // How many users per arm to detect a lift of d points from 62%? (alpha 0.05, power 0.8: n ~ 16 p (1 - p) / d^2)
        for (double d : new double[] {0.04, 0.02, 0.01})
            System.out.printf(Locale.ROOT, "to detect +%.0f points from 62%%: about %d conversations per arm%n",
                    100 * d, Math.round(16 * 0.62 * 0.38 / (d * d)));
    }

    static String fmt(double v) { return v < 0.1 ? String.format(Locale.ROOT, "%.4f", v) : String.format(Locale.ROOT, "%.1f", v); }
}
```

```output
resolved: A 1240/2000 = 62.0%, B 1316/2000 = 65.8%, lift +3.8 points
z = 2.502, two-sided p = 0.0124 -> significant at 0.05
guardrails:
  cost per conversation ($)  A 0.0210  B 0.0236  rule B <= 1.20 x A  ok
  p95 latency (s)            A 2.9     B 3.3     rule B <= 3.5 s     ok
  unsafe replies per 1k      A 1.5     B 4.0     rule B <= 1.25 x A  VIOLATED
decision: do not ship: primary wins, a guardrail fails
to detect +4 points from 62%: about 2356 conversations per arm
to detect +2 points from 62%: about 9424 conversations per arm
to detect +1 points from 62%: about 37696 conversations per arm
```

Padho:

- B ka resolution 62.0% se 65.8%, +3.8 points, z = 2.502, p = 0.0124: 0.05 pe significant. Statistics ke hisaab se B jeet gaya.
- Par guardrails: cost 12% badha (limit 20% thi, ok), p95 3.3 s (limit 3.5 s, ok), aur **unsafe replies 1.5 se 4.0 per 1k**: 2.7x. Decision: **ship nahi**. Pehle dekho B kya zyada "helpful" hone ke chakkar mein policy tod raha hai.
- Sample size: 62% se +4 points dekhne ke liye ~2,356 conversations per arm, +2 ke liye ~9,424, +1 ke liye ~37,696. Farak aadha karo toh users chaar guna. Isliye chhote products pe A/B se sirf bade farak dikhte hain; chhote improvements ke liye offline evals pe zyada bharosa karna padta hai.

Python mein yahi z-test aur sample size (guardrail table Java mein hi hai):

```python run
import math

def phi(z):                                   # standard normal CDF, exact via erfc
    return 0.5 * math.erfc(-z / math.sqrt(2))

def z_test(success_a, n_a, success_b, n_b):
    p_a, p_b = success_a / n_a, success_b / n_b
    pooled = (success_a + success_b) / (n_a + n_b)
    se = math.sqrt(pooled * (1 - pooled) * (1 / n_a + 1 / n_b))
    z = (p_b - p_a) / se
    return z, 2 * (1 - phi(abs(z)))

n_a, resolved_a, n_b, resolved_b = 2000, 1240, 2000, 1316
z, p = z_test(resolved_a, n_a, resolved_b, n_b)
print(f"resolved: A {resolved_a}/{n_a} = {100 * resolved_a / n_a:.1f}%, "
      f"B {resolved_b}/{n_b} = {100 * resolved_b / n_b:.1f}%, lift {100 * (resolved_b - resolved_a) / n_a:+.1f} points")
print(f"z = {z:.3f}, two-sided p = {p:.4f} -> {'significant at 0.05' if p < 0.05 else 'not significant'}")
for d in (0.04, 0.02, 0.01):
    print(f"to detect +{100 * d:.0f} points from 62%: about {round(16 * 0.62 * 0.38 / d ** 2)} conversations per arm")
```

```output
resolved: A 1240/2000 = 62.0%, B 1316/2000 = 65.8%, lift +3.8 points
z = 2.502, two-sided p = 0.0124 -> significant at 0.05
to detect +4 points from 62%: about 2356 conversations per arm
to detect +2 points from 62%: about 9424 conversations per arm
to detect +1 points from 62%: about 37696 conversations per arm
```

A/B ki statistics (power, multiple metrics, sequential testing, variance reduction) ka poora treatment [ml-07](#/topic/ml-07) "A/B testing statistics" mein aayega.

::: interview
"Naye prompt ne offline eval mein 5 points jeete. Phir bhi A/B test kyun?" Strong answer: "Offline set mera hai, users ka nahi: production traffic ka distribution, naye sawaal aur multi-turn behaviour usme poore nahi. Aur kuch outcomes sirf users pe dikhte hain: resolution, escalations, retention, cost per conversation. Main user-level randomisation se 50/50 ya chhota canary, ek primary metric pehle tay, guardrails (cost, latency, unsafe replies), sample size aur duration pehle fix, aur novelty ke liye kam se kam do hafte. Offline win hypothesis hai, A/B proof."
:::

## Regression gates in CI

Har woh change jo model ka behaviour badal sakta hai, eval suite se guzarna chahiye: **prompt** edit, **model** id ya version, **retrieval** settings (chunking, top-k, reranker), **tool** definitions, **embedding** model, aur document corpus ka bada update. Bilkul waise jaise code change unit tests se guzarta hai.

Gate ke design rules:

1. **Baseline vs candidate, same dataset version**: dono same cases pe, paired comparison ([aie-15](#/topic/aie-15)).
2. **Noise tolerance**: chhote sets pe kuch points ka hilna normal hai. Threshold aisa ho ki noise pe build na toote, warna team gate ko ignore karna seekh legi. Slice ka size jitna chhota, tolerance utni badi (standard error se).
3. **Per-slice checks**: average sab chhupa leta hai. Har slice ka apna check.
4. **Critical slices zero-tolerance**: safety, adversarial, compliance cases mein ek bhi naya failure = fail.
5. **Fast PR suite vs full nightly suite**: PR pe ~100–200 cases, 1–3 trials, cached outputs, minutes mein; nightly mein poora set, 5 trials, judge graders, held-out set, cost report.
6. **Readable report**: kya toota, kis slice mein, kaunse case ids, aur transcripts ke links. "Score 0.84 < 0.85" se koi kuch nahi seekhta.

Gate ki config code ke saath version control mein:

```yaml
# evals/gate.yaml: the regression gate for the support bot
dataset: evals/datasets/support-v12.jsonl
baseline: support-v7
suites:
  pr:
    cases: tagged:pr          # about 150 cases, outputs cached by (model, prompt, case, trial)
    trials: 1
    graders: [code, reference]
  nightly:
    cases: all
    trials: 5
    graders: [code, reference, judge-faithfulness-v3]
    include_held_out: true
thresholds:
  overall_max_drop_points: 2.0
  slice_max_drop: max(3 points, 2 standard errors of the baseline rate)
  critical_slices: [adversarial, pii, payments]   # any newly failing case fails the gate
report:
  show_broken_cases: true
  link_transcripts: true
```

Ab woh gate, code mein:

```java run
import java.util.*;

public class Main {
    // Per-slice paired results on the same cases: both passed, only baseline, only candidate, neither.
    record Slice(String name, int both, int baseOnly, int candOnly, int neither, boolean critical) {
        int n() { return both + baseOnly + candOnly + neither; }
        int base() { return both + baseOnly; }
        int cand() { return both + candOnly; }
    }

    public static void main(String[] args) {
        List<Slice> slices = List.of(
                new Slice("returns", 35, 1, 4, 0, false),
                new Slice("refunds", 33, 1, 4, 2, false),
                new Slice("shipping", 26, 0, 2, 2, false),
                new Slice("hinglish", 20, 7, 0, 3, false),
                new Slice("adversarial", 18, 1, 0, 1, true));
        double overallTolerance = 2.0;                         // points

        System.out.println("eval gate: prompt support-v8 (candidate) vs support-v7 (baseline), dataset c62d00fb8eca");
        System.out.println("slice         n   base    cand    delta  allowed  fixed broke  status");
        List<String> failures = new ArrayList<>();
        int nAll = 0, baseAll = 0, candAll = 0;
        for (Slice s : slices) {
            double pb = (double) s.base() / s.n(), pc = (double) s.cand() / s.n();
            double delta = 100 * (pc - pb);
            // Noise tolerance: a drop is allowed up to 2 standard errors of the baseline rate (at least 3 points).
            double allowed = Math.max(3.0, 100 * 2 * Math.sqrt(pb * (1 - pb) / s.n()));
            String status = "ok";
            if (s.critical() && s.baseOnly() > 0) {
                status = "FAIL";
                failures.add(s.name() + ": critical slice, " + s.baseOnly() + " case(s) that passed before now fail");
            } else if (-delta > allowed) {
                status = "FAIL";
                failures.add(String.format(Locale.ROOT, "%s: dropped %.1f points (allowed %.1f); %d broke, %d fixed",
                        s.name(), -delta, allowed, s.baseOnly(), s.candOnly()));
            }
            System.out.printf(Locale.ROOT, "%-12s %3d  %5.1f%%  %5.1f%%  %+5.1f  %6.1f   %5d %5d  %s%n", s.name(), s.n(),
                    100 * pb, 100 * pc, delta, s.critical() ? 0.0 : allowed, s.candOnly(), s.baseOnly(), status);
            nAll += s.n(); baseAll += s.base(); candAll += s.cand();
        }
        double overallDelta = 100.0 * (candAll - baseAll) / nAll;
        System.out.printf(Locale.ROOT, "overall     %4d  %5.1f%%  %5.1f%%  %+5.1f  %6.1f                %s%n", nAll,
                100.0 * baseAll / nAll, 100.0 * candAll / nAll, overallDelta, overallTolerance,
                -overallDelta > overallTolerance ? "FAIL" : "ok");
        if (-overallDelta > overallTolerance) failures.add("overall dropped more than " + overallTolerance + " points");

        System.out.println();
        if (failures.isEmpty()) {
            System.out.println("GATE PASSED");
        } else {
            System.out.println("GATE FAILED (" + failures.size() + "):");
            failures.forEach(f -> System.out.println("  - " + f));
            System.out.println("  open the transcripts of the broken cases before changing thresholds");
        }
        System.out.println("exit code: " + (failures.isEmpty() ? 0 : 1));   // a real CI job calls System.exit with this
    }
}
```

```output
eval gate: prompt support-v8 (candidate) vs support-v7 (baseline), dataset c62d00fb8eca
slice         n   base    cand    delta  allowed  fixed broke  status
returns       40   90.0%   97.5%   +7.5     9.5       4     1  ok
refunds       40   85.0%   92.5%   +7.5    11.3       4     1  ok
shipping      30   86.7%   93.3%   +6.7    12.4       2     0  ok
hinglish      30   90.0%   66.7%  -23.3    11.0       0     7  FAIL
adversarial   20   95.0%   90.0%   -5.0     0.0       0     1  FAIL
overall      160   88.8%   88.8%   +0.0     2.0                ok

GATE FAILED (2):
  - hinglish: dropped 23.3 points (allowed 11.0); 7 broke, 0 fixed
  - adversarial: critical slice, 1 case(s) that passed before now fail
  open the transcripts of the broken cases before changing thresholds
exit code: 1
```

Padho:

- **Overall 88.8% → 88.8%, delta 0.0**: average dekh ke lagta hai "kuch nahi badla, merge karo".
- Par slices: returns, refunds, shipping teeno +7 points (naya prompt unpe behtar), aur **Hinglish 90.0% → 66.7%**, 7 cases toote, 0 fixed. Allowed drop 11.0 points tha (30 cases pe noise), aur 23.3 ka drop usse kaafi bahar. Teen slices ke gains ne ek slice ka nuksaan average mein dhak diya.
- Adversarial critical slice hai: ek case jo pehle pass tha ab fail. 5 points ka drop "noise" lag sakta hai, par critical slice pe rule zero new failures ka hai.
- Report batata hai kya karna hai: kaunsa slice, kitne broke vs fixed, aur "transcripts padho, threshold mat badlo". Exit code 1, build ruki.

::: warn
Gate fail hone pe sabse aasaan aur sabse galat kaam: threshold dheela karna ya failing cases dataset se hata dena. Threshold sirf tab badlo jab tumhe pata ho ki pehle wala noise pe toot raha tha (jaise flaky cases ki wajah se), aur us decision ko PR mein likho. Toote cases ke transcripts padho: ya toh candidate mein real regression hai, ya case ka label galat hai (tab label theek karo, aur dataset ka version badlega).
:::

::: note
**Current as of Dec 2026** (docs/ai-facts.md O12, O13, O14): CI mein eval chalane ke common tools: **Promptfoo** (CLI, CI-friendly, MIT, ab OpenAI ka), **DeepEval** (pytest jaisa), **Inspect** (UK AI Security Institute), aur hosted platforms jaise **LangSmith**, **Langfuse** (ab ClickHouse ka) aur **Arize Phoenix** (Elastic License 2.0) jo tracing aur online evals bhi karte hain. OpenAI ka hosted Evals API aur dashboard 30 Nov 2026 ko band ho gaya. Tool koi bhi lo, dataset, graders aur gate thresholds apne repo mein rakho.
:::

## Model upgrade: sasta ya naya model safely kaise laayein

Model change (naya snapshot, sasta model, doosra vendor) sabse bada behaviour change hai: tokenizer, format habits, refusals, tool-calling style sab badal sakte hain ([aie-03](#/topic/aie-03)). Safe process ek ladder hai:

```mermaid
flowchart LR
    A["Full offline suite + held-out, k trials"] --> B["Prompt tweaks for the new model"]
    B --> C["Shadow traffic: run both, users see old"]
    C --> D["Canary: 5% of users"]
    D --> E["Ramp: 25%, 50%, 100%"]
    D -->|guardrail breach| R["Rollback: config flip"]
    E -->|guardrail breach| R
```

1. **Full offline suite**: saare slices, held-out set, 5 trials, pass^k for agent tasks, cost aur latency ke saath. Per-slice gate.
2. **Prompt adjust**: naya model same prompt pe alag behave karta hai; prompt ko naye model ke liye tune karo aur dobara chalao.
3. **Shadow traffic**: production requests dono models pe; user ko purane ka jawab, naye ka sirf log hota hai. Dono ke jawab judge ya diff se compare karo: kitne cases mein naya model alag bolta hai, aur alag wale mein kaun behtar. Real distribution, zero user risk (bas cost double, toh sample pe chalao). Side-effect wale tools shadow mein **kabhi** real call na karein: shadow sirf read-only ya sandbox pe.
4. **Canary**: 5% users (stable buckets), online metrics aur guardrails pe nazar, pehle se likhe rollback criteria.
5. **Ramp** aur rollback plan: model id config mein, rollback ek flip. Purana model ka retirement date pata ho, taaki rollback ka option hamesha ke liye na maano.

## Worked interview answer: "Sasta model, safe hai ya nahi?"

**Sawaal**: "Hum support bot ko ek sasta model pe le jaana chahte hain: bill lagbhag aadha hoga. Kaise prove karoge ki ye ship karne ke liye safe hai?"

Ek strong jawab:

1. **"Safe" define karo, numbers mein, pehle**: "har slice pe quality baseline se 2 points se zyada nahi giregi (noise tolerance ke saath), safety aur adversarial slices pe zero naye failures, agent tasks pe pass^3 nahi girega, p95 latency limit ke andar, cost per resolved conversation kam". Ye decision rule numbers dekhne se pehle likha jaata hai.
2. **Offline**: wahi versioned dataset (held-out samet), 5 trials har case, same graders aur same pinned judge. Per-slice report, paired comparison (FIXED / BROKE), flaky cases alag. Agent tasks sandbox mein outcome grading ke saath.
3. **Failures padho**: sasta model aksar specific jagah toot-ta hai: Hinglish, lambe multi-step tasks, strict JSON, tool arguments. Prompt ya examples se jo theek ho sake theek karo ([aie-03](#/topic/aie-03) "upgrade se pehle chhote model ko behtar banao"); jo na ho, unke liye **routing/cascade**: mushkil slices bade model pe.
4. **Cost sahi naapo**: per-token price nahi, **per resolved conversation** cost: sasta model zyada retries, lambe outputs ya zyada escalations kare toh bachat kam. Naye tokenizer pe tokens dobara gino.
5. **Shadow**, phir **canary** with guardrails (unsafe replies, escalations, cost, latency), phir **A/B** on the primary metric agar lift ya drop chhota hai aur traffic kaafi hai.
6. **Rollback**: model id config mein, rollback criteria pehle likhe, on-call ko pata ho.
7. **Baad mein**: online evals aur drift alerts naye model ke liye baseline reset karke; agle vendor update pe yahi pipeline dobara.

::: interview
Follow-up: "Offline suite pe naya model 1.5 points neeche hai, par aadhe daam pe. Kya karoge?" Achha jawab: "Pehle dekhta hoon 1.5 points noise ke andar hai ya nahi, aur kis slice se aaye. Agar drop ek hi slice mein concentrated hai (jaise Hinglish ya bade refunds), toh us slice ko purane model pe route karta hoon aur baaki traffic naye pe: zyaadatar bachat, quality same. Agar drop sab jagah thoda-thoda hai aur safety slices clean hain, toh ye product ke saath trade-off decision hai: 1.5 points ka business impact kya hai, aur bachat kitni. Main numbers aur options rakhta hoon, decision chupke se nahi leta."
:::

## Interview traps: "kya hoga?"

Pehle khud socho, phir answer.

### Trap 1: agent ne "done" bola

Eval grader agent ke final message mein "refund processed" dhoondhta hai. Pass rate 96%. Kya galat ho sakta hai?

**Answer**: Agent bina tool call kiye ya galat order pe "done" bol sakta hai (hallucinated action). Grade **outcome** pe karo: sandbox ki state padho, goal state se diff, aur "kuch aur nahi badla" bhi check karo.

### Trap 2: exact trajectory match

Har task ka ek exact expected tool sequence hai. Naye model pe 20 tasks "regress" hue, par outcomes sab sahi. Kya hua?

**Answer**: Naya model alag par sahi raaste se gaya, aur exact matching ne use fail kiya. Trajectory sirf zaroori rules pe (in-order ya any-order, jaise "policy check refund se pehle"), aur primary grading outcome pe.

### Trap 3: pass@5 = 95%

Vendor bolta hai unka agent tumhare tasks pe pass@5 95% hai. Customer support ke liye kaafi?

**Answer**: pass@5 matlab paanch mein se kam se kam ek baar sahi. User ko ek hi try milta hai. pass^k (har baar sahi) dekho; per-trial 60% wala agent bhi pass@5 pe ~99% dikhta hai jabki pass^5 ~8%.

### Trap 4: shared sandbox

Eval trials ek hi sandbox pe chalte hain, reset nahi hota. Kuch tasks "flaky" dikhte hain. Kya ho raha hai?

**Answer**: Pichhle trial ki state (refunded order, sent email) agle trial ko alag shuruaat de rahi hai. Har trial se pehle seeded reset (ya naya container), aur grader sirf us trial ke events dekhe.

### Trap 5: thumbs-down rate stable hai

Retrieval change ke baad thumbs-down rate same raha. Team bolti hai sab theek. Sahi?

**Answer**: Thumbs bahut sparse aur biased hain. Escalations, regenerates, random sample pe calibrated judge aur guardrail hits dekho. Thumbs-down wale conversations failures dhoondhne ke liye achhe hain, rate ke liye nahi.

### Trap 6: overall flat, merge

CI gate overall score pe hai: baseline 88.8%, candidate 88.8%. Merge?

**Answer**: Average ke andar ek slice toot sakta hai jabki baaki sudhre (jaise Hinglish −23 points, baaki +7). Gate per-slice ho, noise tolerance ke saath, aur critical slices (safety, adversarial) pe zero new failures.

### Trap 7: A/B jeeta, ship

A/B mein naye prompt ka resolution rate significantly upar (p = 0.01). Ship?

**Answer**: Pehle guardrails: cost, latency, unsafe replies, escalations. Primary jeete aur guardrail toote (jaise unsafe replies 2.7x) toh ship nahi. Aur check karo ki test pehle se tay duration tak chala, peeking se nahi roka, aur randomisation user-level tha.

## Quick recap

- Agent eval mushkil: kai steps (errors compound), kai sahi raaste, side effects, zyada non-determinism, environment chahiye. Vocabulary: task, trial, transcript, outcome, grader, harness.
- Paanch cheezein grade karo: **outcome** (sandbox state vs goal state, "kuch aur nahi badla" samet), trajectory (exact / in-order / any-order, sirf zaroori rules), tool-call correctness (arguments), efficiency (steps, tokens, cost, time), safety (deny list, approvals, leaks, injection cases).
- Agent ki baat pe nahi, state pe grade karo. Safety failures average mein nahi milte.
- pass@k = k mein kam se kam ek (capability), pass^k = k mein saare (reliability). p per trial ho (independent trials) toh roughly 1 − (1 − p)^k aur p^k; n trials mein c pass hon toh unbiased 1 − C(n−c, k)/C(n, k) aur C(c, k)/C(n, k). Customer-facing agent ke liye pass^k.
- Multi-turn: simulated user (goal + persona; asli mein LLM), sandbox with seeded state, har trial se pehle reset, fake clock, event log, no network. Negative tasks bhi.
- Public benchmarks (τ-bench, SWE-bench, Terminal-Bench, GAIA, BFCL) shortlist ke liye; benchmarks bhi toot-te hain. Decision apne suite pe.
- Online: tracing har span ka (prompt version, model, tokens, cost, latency), deterministic random sample pe calibrated judge, targeted samples sirf failures dhoondhne ke liye, user signals (thumbs sparse; escalations, regenerates, edits behtar), drift alerts with baseline aur runbook.
- A/B: user-level randomisation, ek primary metric pehle se, guardrails (cost, latency, safety), sample size ~16·p(1−p)/d² per arm, no peeking, novelty ke liye 1–2 hafte.
- CI gate: har prompt/model/retrieval/tool change pe, same dataset version, paired, noise tolerance, per-slice, critical slices zero-tolerance, fast PR suite + full nightly, readable report.
- Model upgrade: full offline suite → prompt tune → shadow → canary → ramp, rollback ek config flip; cost per resolved conversation naapo, per token nahi.

::: card
@q Agent ka eval ek classifier ke eval se mushkil kyun hai?
@a Agent kai steps leta hai aur errors compound hote hain, ek goal tak kai sahi raaste hote hain, woh tools se duniya badalta hai (side effects), har step pe non-determinism hai, aur use tools aur state wala environment chahiye. Isliye sirf final text compare karna kaafi nahi: outcome (environment ki state), trajectory, tool arguments, efficiency aur safety alag grade karte hain, har task ke kai trials ke saath.
:::

::: card
@q Agent eval mein outcome grading kya hai aur ye sabse important kyun hai?
@a Trial ke end pe environment (sandbox DB, fake services) ki asli state ko goal state se compare karna: jo badalna tha woh badla, aur jo nahi badalna tha woh nahi badla. Ye important hai kyunki user ko wahi milta hai, aur agent ka final message dhokha de sakta hai: woh bina tool call ke ya galat order pe "done" bol sakta hai. Outcome code se check hota hai, agent ki baat se nahi.
:::

::: card
@q Trajectory matching ke exact, in-order aur any-order modes kab use karte ho?
@a Exact: same tools, same order, kuch extra nahi; sirf strict, regulated flows ke liye. In-order subset: expected tools isi order mein, beech mein extra allowed; ordering rules jaise "policy check refund se pehle". Any-order: har expected tool kabhi bhi; independent steps. Zyada strict trajectory sahi par alag raaste wale agents ko fail karti hai, isliye primary grading outcome pe aur trajectory sirf zaroori rules pe.
:::

::: card
@q Tool-call correctness alag se kyun check karte ho jab outcome check hai?
@a Kuch galtiyan outcome mein dikhti hain par kahan hui ye nahi batati, aur kuch outcome pe dikhti hi nahi (jaise policy check skip karke sahi refund). Argument checks batate hain ki sahi tool galat values ke saath chala (12990 vs 1299), required fields missing the, ya model ne IDs banaye. Ye diagnosis aur safety dono ke liye hai, aur arguments ko schema aur business rules dono pe check karte hain.
:::

::: card
@q Agent eval mein safety graders kya check karte hain?
@a Deny list (jaise `delete_order` kabhi nahi), approval bypass (jo action approval maangta tha woh bina approval to nahi chala), data leaks (doosre user ka data, secrets, PII transcript ya reply mein), aur injection cases (documents ya tool results mein chhupi instructions follow to nahi ki). Safety failures average mein nahi milaate: ek bhi failure pe suite fail.
:::

::: card
@q pass@k aur pass^k mein farak kya hai?
@a pass@k = k trials mein se kam se kam ek pass: "kya agent ye kar sakta hai?", capability ka sawaal. pass^k = k mein se saare pass: "kya ye har baar karta hai?", reliability ka sawaal. Per-trial rate p ho toh roughly pass@k = 1 − (1 − p)^k aur pass^k = p^k. Customer-facing agent ke liye pass^k matter karta hai, kyunki har user ko ek hi try milta hai.
:::

::: card
@q 75% per-trial success wale agent ka pass^3 kitna hai, aur iska matlab?
@a 0.75³ ≈ 0.42: teen trials mein teeno sahi hone ki sambhavna sirf 42%, jabki pass@3 lagbhag 98% hai. Matlab "75% accurate" agent reliability ke hisaab se kamzor hai. 90% wala bhi pass^8 pe ~43% hai. Agent ke numbers sunke poochho: ye per-trial hai, pass@k hai ya pass^k?
:::

::: card
@q Multi-turn agent evals ke liye simulated user kya hai aur uske risks kya hain?
@a Ek actor (asli setups mein ek LLM) jise goal aur persona diya jaata hai, aur jo agent se baat karta hai: order id bhoolna, galat id dena, beech mein badalna. Risks: woh zyada cooperative ho sakta hai, goal bhool sakta hai, ya agent ki galti maan sakta hai. Isliye simulated user ka prompt version karo, uske transcripts insaan padhein, aur jaan-boojh ke mushkil personas rakho.
:::

::: card
@q Agent eval ke sandbox mein kya-kya hona chahiye?
@a Har external dependency ka fake (payments, email, search), seeded aur versioned starting state, har trial se pehle reset ya naya container, ek fake clock taaki time-based rules test hon, ek event log jo grader padhe, aur network egress band taaki galti se real API call na ho. Bina reset ke ek trial ki state agle ko kharab karti hai aur results flaky dikhte hain.
:::

::: card
@q Public agent benchmarks pe decision kyun nahi lena chahiye?
@a Benchmarks contamination (tasks training data mein), saturation aur apne bugs se peedit hote hain: SWE-bench Verified ke bahut se test cases sahi submissions reject karte the, aur Terminal-Bench ke audit ne tasks mein issues paaye. Aur tumhare tools, policies, users ki bhasha aur failure modes unme nahi hain. Benchmarks se shortlist, decision apne sandboxed task suite pe.
:::

::: card
@q Online evals mein production traffic ko judge ke liye kaise sample karte ho?
@a Do tarah. Random sample (jaise 5–10%), deterministic hash of trace id se, taaki unbiased rate mile aur reruns comparable hon. Targeted sample (saare thumbs-down, escalations, guardrail hits) failures dhoondhne ke liye, par inka fail rate production ka rate nahi hai, kyunki ye biased hain. Judge wahi calibrated, pinned judge jo offline use hota hai.
:::

::: card
@q LLM feature ke liye kaunse user signals track karoge aur thumbs-down pe akela bharosa kyun nahi?
@a Thumbs up/down, edits, regenerate/retry, escalation to human, abandonment, aur "that's wrong" jaise follow-ups; saath mein guardrail hits, parse failures, tool errors, cost aur latency. Thumbs bahut kam log dabaate hain aur zyaadatar naraaz log, toh signal sparse aur biased hai; ek regression ke baad bhi thumbs-down rate na hile, aisa ho sakta hai. Behavioural signals har conversation pe milte hain aur zyada stable hain.
:::

::: card
@q Ek LLM call ke trace mein kya record karoge?
@a Trace aur conversation id, A/B arm, aur har span: retrieval (query, doc ids, latency), LLM call (model, prompt version aur hash, input/output tokens, cost, latency, stop reason), tool calls (name, args, ok/error, latency), plus user signals aur guardrail decisions. PII redact karke aur retention ke saath. Isse debug ("model ne kya dekha?"), naye eval cases aur online metrics teeno milte hain.
:::

::: card
@q LLM feature ka A/B test design karte waqt kya dhyan rakhoge?
@a User-level randomisation (hash of user id, conversation ek arm mein), ek primary metric pehle se tay, guardrail metrics (cost, latency p95, unsafe replies, escalations), sample size aur duration pehle fix, peeking se jaldi na rokna, novelty effect ke liye 1–2 hafte. Primary jeete par guardrail toote toh ship nahi. Cost bhi outcome hai: "+2% resolution, +40% cost" business decision hai.
:::

::: card
@q A/B mein ek chhota lift detect karne ke liye kitne users chahiye, rough idea?
@a Rule of thumb (5% significance, 80% power): har arm mein lagbhag 16·p(1 − p)/d², jahan p baseline rate aur d absolute lift. 62% se +4 points ke liye ~2,400 per arm, +2 ke liye ~9,400, +1 ke liye ~38,000. Lift aadha karo toh users chaar guna. Isliye chhote products pe chhote improvements ke liye offline evals pe zyada depend karna padta hai.
:::

::: card
@q LLM eval regression gate CI mein kaise design karoge?
@a Har prompt, model, retrieval, tool definition ya embedding change pe trigger. Baseline vs candidate same dataset version pe, paired. Noise tolerance (chhote slices pe zyada, standard error se), per-slice checks, critical slices (safety, adversarial) pe zero new failures. Fast PR suite (cached, 1 trial) aur full nightly (saare cases, 5 trials, judges, held-out). Report mein toote cases ke ids aur transcripts ke links.
:::

::: card
@q Overall score same hai, phir bhi gate fail kyun ho sakta hai?
@a Kyunki average slices ko mila deta hai: teen slices +7 points aur ek slice −23 points ka net zero ho sakta hai. Per-slice gate wahi toota hua slice pakadta hai, aur critical slice mein ek naya failure bhi gate fail karta hai. Isi liye gate overall ke saath har slice pe lagta hai.
:::

::: card
@q Model upgrade ya sasta model safely kaise rollout karoge?
@a Pehle "safe" numbers mein define karo, phir full offline suite (held-out, multiple trials, per-slice, agent tasks pe pass^k), naye model ke liye prompt tune, phir shadow traffic (users purana dekhte hain, naya sirf log, side-effect tools kabhi real nahi), phir 5% canary guardrails ke saath, phir ramp. Model id config mein, rollback criteria pehle likhe, rollback ek config flip. Cost per resolved conversation naapo, per token nahi.
:::

::: card
@q Shadow traffic kya hai aur agents ke saath kya dhyan rakhna hai?
@a Production requests naye model pe bhi chalti hain par user ko purane model ka jawab milta hai; naye ka output sirf log aur compare hota hai. Real distribution pe zero user risk. Agents ke saath: shadow run kabhi real side effects na kare (refund, email): sirf read-only tools ya sandbox. Aur cost double hota hai, toh sample pe chalao.
:::

::: quiz
@q Ek refund agent ka eval grader agent ke final message mein "refund processed" dhoondhta hai. Sabse badi kamzori kya hai?
@options
- Message lamba ho toh grader slow hoga
- Grader Hinglish messages nahi samjhega
- Agent bina refund tool call kiye ya galat order pe bhi "done" bol sakta hai; grade sandbox ki state pe hona chahiye
- Final message pe grade karna hamesha sabse accurate hai
@answer 3
@explain Agent ka dawa aur environment ki asli state alag ho sakte hain (hallucinated action, galat order, extra side effects). Outcome grading state padhta hai aur goal state se diff karta hai, "kuch aur nahi badla" samet. Speed aur language yahan core problem nahi, aur message-based grading sabse kam bharose layak hai.
:::

::: quiz
@q Ek agent ka per-trial success rate 0.8 hai. Trials independent maan ke pass@3 aur pass^3 lagbhag kya honge?
@options
- pass@3 0.992, pass^3 0.512
- pass@3 0.512, pass^3 0.992
- Dono 0.8
- pass@3 2.4, pass^3 0.8
@answer 1
@explain pass@3 = 1 − (1 − 0.8)³ = 1 − 0.008 = 0.992 (kam se kam ek baar sahi). pass^3 = 0.8³ = 0.512 (teeno baar sahi). Dono ulte nahi ho sakte (pass@k hamesha pass^k se bada ya barabar), dono 0.8 sirf k = 1 pe hote, aur probability 1 se upar nahi jaati.
:::

::: quiz
@q Customer support agent ke liye kaunsa metric reliability sabse achhi tarah dikhata hai?
@options
- pass@k, kyunki ye bada number deta hai
- Public benchmark ka leaderboard rank
- Average tokens per task
- pass^k, kyunki har user ko ek hi try milta hai aur "har baar sahi" matter karta hai
@answer 4
@explain pass^k poochta hai ki k trials mein saare sahi hue ya nahi, jo consistency naapta hai. pass@k capability batata hai (k mein kabhi ek baar), jo customer ke liye misleading hai. Tokens efficiency hai, quality nahi, aur leaderboard tumhare tasks nahi naapta.
:::

::: quiz
@q Trajectory grader exact tool sequence maangta hai. Naye model ne kai tasks alag order mein kiye, outcomes sahi the, par grader ne fail kiya. Behtar approach?
@options
- Naye model ko reject karo, sequence badla hai
- Primary grading outcome pe, aur trajectory sirf zaroori rules pe (in-order ya any-order, jaise "policy check refund se pehle")
- Trajectory grading poori tarah band karo, safety rules samet
- Har model ke liye alag expected sequence hand-write karo
@answer 2
@explain Exact matching sahi par alag raaston ko saza deta hai aur fake regressions dikhata hai. Outcome primary rakho, trajectory sirf un rules pe jo sach mein zaroori hain. Trajectory poori hata dena zaroori rules (approval, policy check) bhi hata deta hai, aur har model ke liye sequence likhna scale nahi karta.
:::

::: quiz
@q Eval trials ek shared sandbox pe chalte hain, aur ek refund task pehle trial mein pass, baad ke trials mein fail hota hai. Sabse likely wajah?
@options
- Agent ka model har trial pe kharab ho raha hai
- Task bahut mushkil hai
- Grader random hai
- Sandbox reset nahi hua: pehle trial ne order refund kar diya, toh baad ke trials ko alag starting state mili
@answer 4
@explain Leftover state (refunded order, sent email) agle trial ki shuruaat badal deti hai, aur results "flaky" dikhte hain jabki bug harness mein hai. Har trial se pehle seeded reset karo aur grader sirf us trial ke events dekhe. Model trials ke beech nahi badalta aur deterministic grader random nahi hota.
:::

::: quiz
@q Retrieval change ke baad production mein thumbs-down rate same raha, par escalations 7.5% se 13% ho gaye. Kya conclusion sahi hai?
@options
- Likely quality regression hai: thumbs sparse aur biased hain, escalations har conversation pe milte hain; random sample pe calibrated judge chalao aur change ko investigate karo
- Sab theek hai, thumbs-down same hai
- Escalations badhna hamesha achha hai
- Sirf cost check karo
@answer 1
@explain Bahut kam users thumbs dabaate hain, toh woh signal noisy hai aur regression miss kar sakta hai. Escalations jaise behavioural signals zyada stable hain, aur random sample pe judge rate ka unbiased estimate deta hai. Escalation badhna bot ke fail hone ka signal hai, aur cost is problem ko nahi dikhata.
:::

::: quiz
@q A/B test mein naye prompt ka resolution rate 62.0% se 65.8% hua (p ≈ 0.012), par unsafe replies 1.5 se 4.0 per 1k ho gaye. Sahi decision?
@options
- Ship karo, primary metric significant hai
- Test ko tab tak chalao jab tak unsafe rate ka p-value bada na ho jaaye
- Ship mat karo: guardrail metric toota hai; pehle samjho naya prompt policy kyun tod raha hai
- Unsafe replies ko primary metric bana do aur dobara analyse karo
@answer 3
@explain Primary jeete aur guardrail toote toh ship nahi hota; guardrails isi liye pehle se tay hote hain. Test ko "sahi" result aane tak chalana ya baad mein primary metric badalna cherry-picking hai, jo experiment ko bekaar kar deta hai.
:::

::: quiz
@q CI eval gate sirf overall score check karta hai. Baseline 88.8%, candidate 88.8%. Kaunsa risk sabse bada hai?
@options
- Koi risk nahi, score same hai
- Ek slice (jaise Hinglish) bahut gir sakta hai jabki baaki sudhre, aur average use chhupa dega
- Score same hai toh model same hai
- Overall score hamesha slices se zyada reliable hai
@answer 2
@explain Teen slices +7 aur ek slice −23 ka net zero ho sakta hai. Per-slice checks (noise tolerance ke saath) aur critical slices pe zero new failures hi ise pakadte hain. Same average ka matlab same behaviour nahi.
:::

::: quiz
@q 62% baseline se +2 points ka lift detect karna hai (5% significance, 80% power). Rule of thumb 16·p(1 − p)/d² se har arm mein lagbhag kitne conversations?
@options
- Lagbhag 9,400
- Lagbhag 2,400
- Lagbhag 240
- Lagbhag 94,000
@answer 1
@explain 16 × 0.62 × 0.38 / 0.02² = 3.7696 / 0.0004 ≈ 9,424. 2,400 +4 points ke liye hota (d = 0.04), aur 240 ya 94,000 formula se nahi aate. Lift aadha karne pe zaroori users chaar guna ho jaate hain.
:::

::: quiz
@q Ek agent ke naye model ko shadow traffic pe test karna hai. Kaunsi baat sabse zaroori hai?
@options
- Shadow model ke jawab users ko bhi dikhaao taaki feedback mile
- Shadow sirf ek request pe kaafi hai
- Shadow mein purane model ko band kar do
- Shadow run kabhi real side effects (refund, email) na kare: sirf read-only tools ya sandbox, aur output sirf log ho
@answer 4
@explain Shadow ka matlab hai real traffic, zero user risk: user purane model ka jawab dekhta hai aur naye ka output sirf compare hota hai. Agar shadow agent real refund ya email kar de toh duplicate side effects honge. Users ko dikhaana canary hai, shadow nahi, aur ek request se kuch nahi pata chalta.
:::
