# GenAI system design cheat sheet

> GenAI design round mein teen cheezein tumhe pass karaati hain: **classic HLD framework pakka** (requirements se wrap-up tak, ~80% design normal hai), **paanch sawaal khud uthana** (Quality, Cost, Latency, Safety, Fallbacks, interviewer pooche ya na pooche), aur **numbers tokens mein** (QPS chhota hota hai, tokens bade). Baaki sab inke baad.

Details: framework [gsd-01](#/topic/gsd-01), token aur GPU estimation [gsd-02](#/topic/gsd-02), classic framework [hld-26](#/topic/hld-26), estimation basics [hld-07](#/topic/hld-07), RAG reference design [hld-d30](#/topic/hld-d30). Saare prices aur GPU numbers **illustrative** hain (poore track mein yahi); asli daam sirf neeche ke dated note box mein.

## 1. Classic HLD se kya alag hai

| Dimension | Classic HLD | GenAI design |
|---|---|---|
| Output | Same input, same output | Distribution; temperature 0 bhi guarantee nahi |
| "Sahi hai" kaise pata | Tests assert karte hain | **Evals measure karte hain**: golden set, judge, online signals |
| Per-request cost | Servers ka hissa, paise se kam | **Tokens**: ek request ke cents; per user per month vs revenue |
| Latency | Milliseconds | **Seconds**: TTFT + decode; streaming design ka hissa |
| Naye failure modes | Crash, timeout, data loss | Hallucination, prompt injection, model version badla toh silent regression |
| Dependency | Apne servers | Provider: rate limits, outages, deprecations, price changes |

## 2. Framework: hld-26 ke 7 steps + paanch sawaal

| # | Sawaal | Kya jodta hai |
|---|---|---|
| 1 | **Quality**: "achha jawab" kya, kaise napoge? | Measurable target, sliced golden set, calibrated LLM-as-judge, release gate, online signals |
| 2 | **Cost**: ek request kitne ki? | Tokens → $/request → **per user per month vs revenue**; routing, caching, batch |
| 3 | **Latency**: user kitna wait karega? | TTFT vs end-to-end, per-stage p95 budget, streaming, async jahan koi wait nahi kar raha |
| 4 | **Safety**: kya galat ho sakta hai, kiska nuksaan? | Direct + indirect injection, permissions, excessive agency, harmful content, PII, compliance |
| 5 | **Fallbacks**: model slow, down ya galat ho toh? | Degradation ladder (section 4) |

| Step | GenAI addition |
|---|---|
| 1. Requirements | **LLM chahiye bhi?** (DB lookup, classifier, search box kaafi?) · **risk tier** low / medium / high · **human** in the loop / on the loop / handoff. NFR table mein hamesha: quality target, latency (p95 TTFT / e2e), cost budget, safety/compliance, provider ke saath availability |
| 2. Estimates | Requests → tokens (in/out alag) → cost/day → per user per month; peak TPM vs limits; Little's law; GPUs agar self-host; storage (history, vectors, traces) |
| 3. API | Live user → **SSE streaming** + `done` event mein usage; lamba kaam → **async** (`202` + status/webhook); feedback endpoint; idempotency key har act karne wali request pe; cancel |
| 4. Data model | Har generated record pe **model + version + prompt version + route**, tokens, cost; traces (redacted, sampled); versioned eval datasets; vectors pe `embed_model` |
| 5. High-level design | Reference architecture (section 3) ko problem ke hisaab se kaato; ek request ka walkthrough |
| 6. Deep dives | Design ka crux + **hamesha ek quality/evals + ek safety**; tokens haavi hon toh cost/latency bhi |
| 7. Wrap-up | Provider outage/429, model regression, hallucination, injection, runaway cost, eval drift; is design ka ladder; monitoring (online quality, cost per feature, TTFT p95, fallback rate, guardrail block rate) |

| Risk tier | Examples | Design pe asar |
|---|---|---|
| Low | Tag suggestions, editable drafts, autocomplete | Halke evals, small models, fail open theek |
| Medium | Support answers, meeting summaries, search answers | Grounding + citations, sliced golden set, "don't know" path |
| High | Refunds, KYC, takedowns, medical triage | Model proposes, code ya human decides; approvals, audit, strict gate, **fail closed** |

## 3. Reference architecture: har model call LLM gateway se

```mermaid
flowchart LR
    C["Client"] --> AG["API gateway: auth, token quotas"]
    AG --> IG["Input guardrails"]
    IG --> OR["Orchestrator: workflow or agent"]
    OR --> RET["Retrieval, permission-filtered"]
    OR --> TL["Tools behind a policy engine"]
    OR --> MEM["Memory and history"]
    OR --> LG["LLM gateway"]
    LG --> HM["Hosted model APIs"]
    LG --> SM["Self-hosted models"]
    OR --> OG["Output guardrails"]
    OG --> C
    OR -.-> TR[("Traces")]
```

| Box | Ek line | Detail |
|---|---|---|
| API gateway | Auth, identity token se (body se kabhi nahi), rate limits **tokens mein** | [hld-20](#/topic/hld-20) |
| Input / output guardrails | Moderation, PII redaction, injection flags; schema check, grounding/citation check, link sanitising | [aie-18](#/topic/aie-18) |
| Orchestrator | **Workflow by default** (steps code mein); agent sirf open-ended kaam pe, step + token budget ke saath | [aie-12](#/topic/aie-12) |
| Tools | "Model proposes, policy engine decides": validation, limits, approvals, idempotency, audit | [gsd-d03](#/topic/gsd-d03) |
| LLM gateway | **Har** model call ka ek darwaza: aliases → pinned versions, routing, retries/fallbacks/breakers, quotas, caching, keys, cost attribution | [gsd-d05](#/topic/gsd-d05), [mc-f11](#/topic/mc-f11) |
| Traces → evals | Traces + feedback → eval datasets → offline evals → **release gate** → canary → traces | [aie-16](#/topic/aie-16), [gsd-d08](#/topic/gsd-d08) |

Gateway kyun: 10 features apne-apne tareeke se provider call karein toh 10 retry logics, 10 jagah keys, aur koi nahi bata sakta bill kisne badhaya. Keemat: critical path pe hai, toh stateless, multi-instance, overhead p99 ~10–20 ms.

## 4. Degradation ladder

```text
1. Retry same model  ->  2. Fallback model/provider  ->  3. Cached or partial answer  ->  4. Non-LLM path  ->  5. Human
```

| Rung | Shart |
|---|---|
| 1. Retry | Sirf retryable (429 `retry-after` maano, 529, 5xx, timeout); backoff + jitter, 2–3 attempts, deadline ke andar; actions pe same idempotency key |
| 2. Fallback | **Usi prompt pe evaluated**; data terms aur region allowed |
| 3. Cached / partial | Sirf generic, non-personal; **banner ke saath** |
| 4. Non-LLM | Search results, form, purana rule flow; aksar sabse reliable |
| 5. Human | Context packet ke saath handoff; slow aur mehenga, sabse safe |

| Product | Allowed rungs |
|---|---|
| Consumer chat | 1 → 2 → 3 (generic FAQs) → 4 (help search) |
| Refund agent | 1 (idempotent) → 4 (purana self-serve flow) → 5; stale cache aur un-evaluated fallback nahi |
| Pre-publish moderation | 1 (tight budget) → 4 (rules) → 5 (hold); fail **closed** for risky content |
| Product search | LLM primary path mein hai hi nahi; outage = thode purane rewrites |
| Document extraction | 1 → 2 → queue mein wait → 5 (manual entry); galat field kabhi auto-post nahi |

Teen rules: **kabhi chupchaap galat nahi** (degraded = label), fallback ka bhi eval har prompt change pe, har rung ka time budget. Breakers gateway pe (provider ki health), retry budget, kill switch.

## 5. Estimation conventions (gsd-02)

| Convention | Value |
|---|---|
| Per second | **per day / 10^5** (1 din ≈ 1 lakh seconds) |
| Peak | **3x average** (jab tak product kuch aur na kahe) |
| Frontier / mid / small | **$6 / $30**, **$3 / $15**, **$0.20 / $1.00** per million input / output tokens |
| Cache read / write | **0.1x** / 1.25x input price (shared warm prefix pe sirf reads gino) |
| Batch | **0.5x** |
| Embeddings | **$0.10** per million tokens |
| GPU | "80 GB, 3.35 TB/s, ~1,000 dense BF16 TFLOPS (~2,000 FP8)" H100-class, **$6 per GPU-hour**, ~90% memory usable, 50% efficiency, 730 hours/month |
| English tokens | 1 token ≈ 4 chars ≈ 0.75 words; Hinglish pe ~1.5x buffer, apne tokenizer se gino |

## 6. Formulas

| Kya | Formula |
|---|---|
| Cost per call | uncached_in × p_in + cache_read × 0.1 p_in + cache_write × 1.25 p_in + (visible_out + **reasoning_out**) × p_out |
| Cost per month / user | per call × **calls** per day × 30; per call × calls per user per active day × active days (messages nahi, calls) |
| Chat history (quadratic) | total input over N turns = N × (S + u) + t × N(N − 1)/2; 40 turns = 363,200 tokens (S 2,000, u 60, t 360). **Trim in chunks**, har turn sliding window nahi (cache tootta hai) |
| Rate limits (peak) | RPM = peak req/s × 60; input TPM = RPM × input tokens (aksar sirf uncached); output TPM = RPM × output |
| **Little's law** | in flight = arrival rate × time each; 150 req/s × 10 s stream = **1,500 open streams**; 2 tasks/s × 90 s = 180 agent runs |
| **Latency** | **TTFT + output tokens × TPOT**; TPOT 25 ms = 40 tok/s, 100 ms = 10 tok/s. RAG: 1,150 ms + 300 × 16.7 ms = ~6.15 s |
| Weights | params × bytes (BF16 2, FP8 1, FP4 ~0.5): 8B = 16 GB, 70B = 140 GB BF16 |
| **KV cache per token** | 2 × layers × KV heads × head_dim × bytes: Llama 3.1 8B = **128 KiB**, 70B = **320 KiB** (32k context = 10 GiB per sequence); GQA ne 70B ka cache MHA se 8x chhota kiya (64 query / 8 KV heads) |
| Concurrency from memory | KV space = GPUs × HBM × 0.9 − weights; max sequences = KV space / (KV per token × tokens per sequence) |
| **Decode bound** | per-user tok/s ≤ bandwidth / bytes read per token; 8B BF16 batch 1: 16 GB / 3.35 TB/s = 4.8 ms → **≤ ~209 tok/s**. Bandwidth-bound hi rehta hai |
| **Prefill (FLOPs)** | **FLOPs per token ≈ 2 × active params**; time ≈ 2 × active params × prompt tokens / (GPUs × FLOPS × eff): 8B, 2k prompt = 0.064 s. 32k prompts pe 1.3–1.5x round up (attention term) |
| GPUs | GPU-s per request = GPUs per replica × (prefill + output / decode tok/s at the SLO batch); GPUs = peak req/s × GPU-s × 1.3, whole replicas, ≥ 2 (HA); $/month = GPUs × $6 × 730 |
| Self-host $/request | GPU-s per request × ($6 / 3,600) / **utilisation** (peak sizing pe average ≤ ~33%) |
| Vectors | dims × bytes: 1,024 float32 = 4 KB per vector, + HNSW graph (~M × 8–10 bytes) + text |

Batching: aggregate tok/s badhta hai, per-user speed ghat-ti hai; batch ki limit **memory ya TPOT SLO**, jo pehle aaye. MoE: memory total params ki, compute active ki (117B / 5.1B active ≈ 10 GFLOPs per token). Reasoning: mid pe 2,000 in + 300 out = $0.0105; +2,000 thinking tokens = $0.0405 (**3.9x**), pehla visible token ~22 s der se.

### Worked mini example: fintech assistant (ExamplePay, 50 lakh DAU)

Assume: 10% adoption, 4 messages/user/day, 1.5 LLM calls per message, 4,000 in (2,500 cached prefix + 1,500 variable) + 200 out per call, 60% calls small, 40% mid.

| Step | Calculation | Result |
|---|---|---|
| Calls | 50L × 10% × 4 × 1.5 | 30 lakh/day → **30/s avg, 90/s peak** |
| Tokens | 3M × 4,000 / 3M × 200 | 12B input + 0.6B output per day |
| Mid, no cache | 4,000 × 3 + 200 × 15 = 15,000 per M | $0.015/call → $1.35M/month |
| Mid, cached prefix | 2,500 × 0.3 + 1,500 × 3 + 200 × 15 = 8,250 per M | $0.00825 → $742,500/month |
| Small, cached | 2,500 × 0.02 + 1,500 × 0.2 + 200 × 1 = 550 per M | $0.00055 |
| Routed 60/40 | 0.6 × 0.00055 + 0.4 × 0.00825 | **$0.00363/call → $10,890/day → ~$327K/month** |
| Per active user | 0.00363 × 6 calls × 30 days | ~$0.65/month (ARPU se compare) |
| Peak limits | 5,400 RPM: small 3,240 × 1,500 / mid 2,160 × 1,500 | ~4.9M + ~3.2M uncached input TPM → limits pehle badhwao |
| Streams | 60 messages/s × ~3.5 s | **~210 open SSE streams** (bottleneck nahi) |
| Self-host 70B FP8 x2 | 17 busy replicas × 1.3 → 23 replicas | 46 GPUs × $6 × 730 = ~$201K/month, ~25% utilisation, GPU cost only |

**Bolne wali line:** "QPS chhota, tokens bade. API + cached prefix + routing ~$0.33M/month; self-host paper pe sasta dikhta hai par sirf GPU cost hai, aur pehle open 70B ko hamare Hinglish finance evals pe pass karna hoga."

## 7. Bill ke levers (bade se chhote)

| Lever | Typical asar |
|---|---|
| Model tier: small jahan eval pass kare | Frontier vs small ~30x per call |
| Routing / cascade | Worked example mein ~2.3x |
| Output length (`max_tokens`, chhota JSON) | Output 5x mehenga; latency ka sabse bada term bhi |
| Context size (kam chunks, history trim) | Input aadha = input bill aadha, TTFT bhi kam |
| Prompt caching (stable prefix pehle) | Prefix 0.1x pe; mid cached ne bill 45% kam kiya |
| Batch (jo real-time nahi) | 0.5x |
| Reasoning effort | Hot path pe low |
| Quotas per user/plan, tokens mein | Free tier aur agent loops ko baandhna |

## 8. 12 designs, ek line each

| # | Design | Key deep dive | Trap / yaad rakhne wali baat |
|---|---|---|---|
| [d01](#/topic/gsd-d01) | ChatGPT-style chat | Resumable streams: worker → per-message buffer → stateless edges, `Last-Event-ID` | ~90,000 open streams peak; chalti stream kabhi mat kaato, mid-stream error pe silent retry nahi; free user ~$0.25/month |
| [d02](#/topic/gsd-d02) | Enterprise knowledge assistant | Connectors + permission sync, hybrid early/late binding | Leaks retrieval ke bahar (caches, history, titles, traces); link sharing ≠ org-wide; existence bhi leak hai |
| [d03](#/topic/gsd-d03) | Customer support agent | Router + fixed flows (~70%) + long-tail agent; policy engine | Idempotency key business-level args se (conversation id nahi); containment ko target mat banao |
| [d04](#/topic/gsd-d04) | Code review bot + completion | Context within budget, comment precision filter | Bot sirf COMMENT, approve/merge kabhi nahi; PR content untrusted; completion ka alag ~500 ms regime |
| [d05](#/topic/gsd-d05) | LLM gateway | Routing, error classification, quotas (reserve → settle → release), caching | 529 pe same target retry nahi; sirf evaluated fallbacks; ~5.2 crore TPM peak asli constraint, 300/s nahi |
| [d06](#/topic/gsd-d06) | Semantic product search | Hybrid BM25 + vectors (filters dono mein), RRF, LTR | Bada LLM hot path pe nahi (~$2.7M/month, budget se bada); LLM offline enrichment mein |
| [d07](#/topic/gsd-d07) | Recommendations with embeddings | Funnel: ~1,000 candidates → rankers → MMR → 20; two-tower + logQ | LLM per request ~$49M/month; point-in-time joins warna training/serving skew |
| [d08](#/topic/gsd-d08) | Eval and experimentation platform | Paired diffs, clustered SE, CI gates, SRM, CUPED | SRM pehle, warna fake wins; power n ≈ 7.84σ_d²/Δ² paired, 16σ²/Δ² per arm |
| [d09](#/topic/gsd-d09) | Content moderation | Cascade: hash → classifiers → LLM (~5% band) → humans | Cost ka 70–90% insaan; thresholds per category x market, errors ki keemat se |
| [d10](#/topic/gsd-d10) | Document extraction | Strict schema → **code validation** → STP vs field review | Model padhta hai, code jaanchta hai (sums, tax in `BigDecimal`); confidence calibrated, self-reported nahi |
| [d11](#/topic/gsd-d11) | Real-time voice agent | Voice-to-voice budget (p95 ≤ ~1.5 s), barge-in, telephony | End-of-turn sabse bada stage; total ka p95 naapo; history mein sirf suna hua text |
| [d12](#/topic/gsd-d12) | Multi-agent research | Orchestrator-worker, budgets, citation verifier | Budget **call se pehle** check; sub-agents findings `{claim, quote, url}` lautayein, raw pages nahi; lead ~45% bill |

Time kam ho toh order: d01, d05, d02, d03, d08.

## 9. Eval checklist

- **Measurable target**: "golden set pe ≥ 90% sahi aur grounded; refund slice pe 0 policy violations", "field precision ≥ 98%".
- **Golden set**: 100–300 cases pehle din, har critical slice mein ≥ 20–30; slices: intent, language/Hinglish, adversarial, high-risk; versioned, production traces se badhta hai.
- **Graders**: code checks pehle (JSON, enums, numbers), phir rubric LLM-as-judge **human labels pe calibrated** (Cohen's kappa), humans calibration pe.
- **Release gate** paanchon sawaal pe: quality (overall + per slice), critical slices **zero new failures**, cost budget, latency SLO, **fallback model ka eval current prompt pe**. Pass → 5% canary, ship nahi.
- **Online**: thumbs, regenerate rate, edits, escalations, true vs false resolution, complaint rate; sampled human review.
- **Consistency** for agents: pass^k (0.75 per trial → 3 trials sab pass = 0.75³ ≈ 42%).
- Pinned model versions; "latest" alias = chupchaap behaviour change.

## 10. Safety checklist

| Risk | Design jawab |
|---|---|
| Direct injection / jailbreak | Instructions aur data alag, output checks, model ke paas kam power |
| **Indirect** injection (docs, emails, PR, order notes, web) | Untrusted content = data, delimit; tool calls policy se; exfil raaste band (no send tools, link allowlist) |
| Data leakage | **Permission code mein** (retrieval filter, ACL-scoped caches); prompt instruction security boundary nahi |
| Excessive agency | Least privilege, policy engine, approvals, idempotency keys, audit |
| Harmful content | Moderation in + out, thresholds per category |
| PII | Redaction, retention, vendor data terms, trace access control |
| Hallucination | Grounding + citations + "don't know"; high risk pe human |
| Cost abuse | Token quotas, max output, step budgets |
| Compliance | Consent, residency, AI disclosure, DPDP; pehle din se |

**Lethal trifecta test**: ek session mein (1) private data + (2) untrusted content + (3) bahar communicate / state change? Teeno haan → ek leg kaato ya human approval.

## 11. Common follow-ups

| Interviewer | Jawab ki direction |
|---|---|
| "Provider 30 minute down hai." | Ladder: breaker → evaluated fallback → saved answer with banner → non-LLM → human; money flows pe stale nahi |
| "Bill achanak 3x ho gaya." | Per-feature dashboard: input/output split, cache hit rate, retries, routing mix, agent steps; quotas, spend anomaly alert |
| "Naya model aaya, sasta hai." | Release gate (fallback samet), canary, pinned versions, rollback = ek config change |
| "Ise agent kyun nahi banaya?" | Steps fixed hain toh workflow: cost, latency, audit predictable; agent eval se prove karo |
| "Hallucination zero kar do." | Zero nahi hoti: kam karo (grounding), pakdo (checks, judge), contain karo (human on high risk) |
| "Traffic 10x." | Pehle TPM aur provider limits / GPUs, app servers baad mein; caching, routing, batch, extra provider/region |
| "150 req/s chhota load hai, 2 pods kaafi." | 150 × 5,000 = 45M input TPM; 1,500 open streams: bottleneck tokens aur connections |
| "Har failure pe 3 retries." | 400 pe nahi, overload pe retry storm (jitter + budget), actions bina idempotency key = double refund |
| "Semantic cache se bill aadha." | "EU refund" vs "US refund" paas hain, jawab alag; personal jawab leak; sirf generic low-risk content, strict threshold |
| "Self-host kyun nahi?" | Cost ya control? Break-even utilisation pe; small API ke against bada self-hosted model aam taur pe nahi jeetta; ops + HA alag |
| "RAG ya fine-tune?" | Facts badalte, citations, permissions → RAG; style/format, stable task → fine-tune; chhota stable corpus → long context + caching |

## 12. 45-minute plan

| Minute | Kya |
|---|---|
| 0–5 | Scope: users, 3 core features, **LLM kahan chahiye**, risk tier, human kahan; NFR mein quality target + cost budget |
| 5–9 | Estimates: tokens/request → cost/day aur per user per month; peak TPM vs limits (ya GPUs); concurrency. Har number ke baad "isliye" |
| 9–13 | API (streaming ya async, feedback, usage, idempotency) + data model (model/prompt versions, traces, eval sets) |
| 13–20 | High-level design + ek request ka walkthrough; checkpoint |
| 20–34 | Deep dives: crux (1–2) + **quality/evals** + **safety** |
| 34–39 | Cost/latency optimisation, trade-offs (workflow vs agent, RAG vs fine-tune, hosted vs self-hosted) |
| 39–44 | Failures, degradation ladder, monitoring, model upgrade process |
| 44–45 | Recap: paanch sawaal ek-ek line mein |

L5 signal: "LLM chahiye bhi?", per user per month vs revenue, peak TPM vs limits, Little's law, routing numbers ke saath, calibrated judge + sliced gate, injection ke dono raaste, ladder risk tier se, model upgrade = eval + canary + pinned versions.

::: note
**Current as of Dec 2026** (docs/ai-facts.md D1, G1, S9, S31, S36, I8): asli list prices, jaise `claude-sonnet-5-5` $2 / $10 aur `claude-haiku-5-5` $0.10 / $0.50 per MTok; Anthropic cache reads default 0.1x (Opus 5.5 / Sonnet 5.5 pe 0.05x), 5-minute cache writes 1.25x. AWS on-demand H100 ~$6.88 per GPU-hour (US East). MLPerf ke p99 latency bounds achhe default SLOs hain (jaise Llama3.1-8B: TTFT 2,000 ms / TPOT 100 ms conversational, 500 / 30 ms interactive). Anthropic fast mode output tok/s "up to 2.5x" karta hai, TTFT nahi. OWASP LLM Top 10 2026: #1 Prompt Injection, #3 Excessive Agency.
:::
