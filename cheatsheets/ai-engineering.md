# AI engineering cheat sheet

> LLM feature banane mein teen cheezein tumhe bachaati hain: **har cheez tokens mein socho** (price, limits, latency, context sab tokens), **model ka output aur jo bhi text model padhta hai, sab untrusted hai** (model propose karta hai, code decide karta hai), aur **har change eval se naapo** (vibes scale nahi karte). Baaki sab inke baad.

Details: foundations [aie-01](#/topic/aie-01)..[aie-04](#/topic/aie-04), building [aie-05](#/topic/aie-05)..[aie-14](#/topic/aie-14), quality aur safety [aie-15](#/topic/aie-15)..[aie-18](#/topic/aie-18), production [aie-19](#/topic/aie-19)..[aie-23](#/topic/aie-23). GenAI design round (framework, estimation conventions, 12 designs, degradation ladder): [GenAI system design cheat sheet](#/cheatsheet/genai-system-design). Saare prices **illustrative** hain (frontier $6 / $30, mid $3 / $15, small $0.20 / $1.00 per million input / output tokens); asli daam sirf neeche ke dated note box mein.

## 1. LLM basics jo har jawab mein kaam aate hain

| Baat | Yaad rakhne wali line | Detail |
|---|---|---|
| Tokens | Subwords (BPE). English ≈ 4 chars/token ≈ 3/4 word; code, JSON, Hindi/Hinglish kaafi zyada. Model badla = tokenizer badla = count badla | [aie-01](#/topic/aie-01) |
| Context window | **Input + output ek hi window**. Window upper limit hai, target nahi; lambe context mein beech ki info kam use hoti hai | [aie-07](#/topic/aie-07) |
| Prefill vs decode | Prefill parallel (TTFT, input length se), decode sequential (tokens/s). Output chhota = sabse bada latency lever | [aie-01](#/topic/aie-01) |
| KV cache per token | 2 × layers × KV heads × head_dim × bytes; GQA chhota karta hai (32 query / 8 KV heads = 4x) | [aie-23](#/topic/aie-23) |
| Stateless API | Model ko sirf is request ka context dikhta hai; history app bhejta hai | [aie-05](#/topic/aie-05) |
| Temperature 0 | Deterministic **nahi** (kernels batch-invariant nahi, server load se batch badalta hai). Tests mein fake model, real model pe parsed-field assertions | [aie-02](#/topic/aie-02) |
| Reasoning models | Thinking tokens **output price** pe bill, first visible token late; multi-step/high-stakes pe, extraction pe waste | [aie-02](#/topic/aie-02) |
| Hallucination | Plausibility pe optimise + guessing ko reward. Ilaaj: grounding, "nahi pata" ki ijazat, citations, validation, tools, evals | [aie-01](#/topic/aie-01) |
| Embeddings | Unit vectors pe cosine = dot, L2 distance² = 2 − 2 × cosine (teeno ki ranking same). Cosine score probability nahi; threshold apne labelled pairs pe. Query aur docs **same model + version** | [aie-04](#/topic/aie-04) |
| Choosing a model | Quality bar + latency SLO tay karo, phir **sabse sasta model jo dono clear kare**. Metric: cost per successful task. Benchmarks sirf shortlist ke liye | [aie-03](#/topic/aie-03) |

## 2. API essentials

**Request / response**: `model`, `max_tokens` (output ki upper limit; bill generated tokens ka, budget ka nahi), top-level `system`, `messages`, optional `stream`, `tools`. Response ke `content` blocks **type se filter** karo (`content[0].text` mat padho: pehla block `thinking` ya `tool_use` ho sakta hai), `stop_reason` har baar check, `usage` har baar log.

| `stop_reason` | Matlab | Kya karo |
|---|---|---|
| `end_turn` | Model ne khud khatam kiya | Normal |
| `max_tokens` | Output **kata hua** | Parse mat karo; badi limit ya chhota format, phir retry |
| `stop_sequence` | Stop string mila (output mein nahi aata) | Normal |
| `tool_use` | Model tool maang raha hai | Tool loop (section 6) |
| `refusal` | Model ne mana kiya | Graceful message, log |

**Streaming (SSE)**: `message_start` (input usage) → `content_block_start` → `content_block_delta` (repeat) → `content_block_stop` → `message_delta` (`stop_reason`, **cumulative** usage) → `message_stop`; `ping` kabhi bhi; `error` HTTP 200 ke **baad** bhi. Parser: buffer rakho, sirf poori lines, blank line pe event dispatch, `:` wali line comment. Tool JSON (`input_json_delta`) `content_block_stop` pe hi parse.

| Status | Retry? |
|---|---|
| 400, 401/403, 402, 404, 413 | **Kabhi nahi** (context too long ka ilaaj input chhota karna) |
| 429 `rate_limit_error` | Haan, **`retry-after` maano** (jitter nahi) |
| 500 `api_error` | Haan, jab tak `x-should-retry: false` na ho |
| 504, 529 `overloaded_error`, network error | Haan, backoff ke saath |

- **Backoff**: exponential (1, 2, 4, 8 s ceilings) + **full jitter** (wait = random(0, ceiling)), `retry-after` pehle, **max attempts** (jaise 5) + **total deadline** (user-facing chhota, jaise 30 s). Agla wait deadline cross kare toh abhi fail karke fallback.
- **Retry sirf ek layer pe**: app + gateway + service, teeno 3 attempts = 3 × 3 × 3 = **27 calls** per user action, overloaded vendor pe. Retry budget (jaise traffic ka max 10%) + circuit breaker ([hld-21](#/topic/hld-21)).
- **Side effects idempotent**: LLM call retry safe hai, tumhara email/refund nahi. Idempotency key ([hld-17](#/topic/hld-17)).
- **Rate limits** RPM **aur** tokens per minute mein (token bucket): client-side token bucket + concurrency limit, headers padh ke khud dheema ho; offline kaam batch API pe.
- **Timeouts chaar**: connect, **first token**, **idle** (events ke beech; `ping` idle timer reset karta hai, text timer nahi), total deadline.
- **Structured output**: schema/strict mode > JSON mode > "reply in JSON". Phir bhi validate (stop reason, business rules), error feed karke bounded retry. Assistant prefill naye models pe 400 de sakta hai.
- API key **kabhi browser mein nahi**: browser → tumhara backend → LLM. Business code apne `LlmClient` port ke peeche.

## 3. Cost maths

| Kya | Formula |
|---|---|
| Per request | input_tokens × input_price + output_tokens × output_price (prices per token) |
| Per month | per request × requests per day × 30 |
| Caching ke saath | uncached_in × p_in + cache_write × **1.25** p_in + cache_read × **0.1** p_in + output × p_out |
| Anthropic `usage` | total input = `cache_read_input_tokens` + `cache_creation_input_tokens` + `input_tokens` (sirf `input_tokens` gino toh caching on hote hi input "gayab") |
| Batch | **0.5x** (jo turant nahi chahiye: nightly reports, backfills) |
| Reasoning | thinking tokens **output** mein: 900 in + 2,400 out mid pe $0.0387, plain chat turn ($0.00885) se 4x se zyada |
| Metric | **cost per successful task** = total spend / sahi hue kaam (retries, validation fails samet) |

**Worked: "order status summarise karo"** (1,500 system + 500 data = 2,000 in, 300 out, 50,000/day = 15 lakh requests/month)

| Variant | Calculation (per million) | Per request | Per month |
|---|---|---|---|
| Frontier | 2,000 × 6 + 300 × 30 = 21,000 | $0.021 | $31,500 |
| Mid | 2,000 × 3 + 300 × 15 = 10,500 | $0.0105 | $15,750 |
| Small | 2,000 × 0.20 + 300 × 1.00 = 700 | $0.0007 | **$1,050** (frontier se 30x sasta) |
| Mid, chatty 900 out | 6,000 + 13,500 = 19,500 | $0.0195 | $29,250 |
| Mid, "be brief" 120 out | 6,000 + 1,800 = 7,800 | $0.0078 | $11,700 (26% kam) |
| Mid, 1,500 prefix cached | 500 × 3 + 1,500 × 0.3 + 300 × 15 = 6,450 | $0.00645 | $9,675 |
| Mid, batch | 10,500 × 0.5 | $0.00525 | $7,875 |

- **Tier sabse bada lever**, phir output length (output 5x mehenga: yahan 300 output tokens bill ka 43%), phir caching aur batch (kaunsa zyada bachata hai, workload pe depend: upar ki table mein batch caching se zyada bachata hai, par batch sirf un jobs pe chalta hai jo ghanton wait kar sakein).
- **Per-token sasta ≠ sasta**: A 20% sasta per token, par tokenizer 25% zyada tokens, 450 vs 250 output, 12% retries, 88% success → $0.0048 vs B ka $0.0035 per correct task (A 37% mehenga). Apne prompts pe tokens, retry rate, success rate naapo.
- **Caching ka break-even**: write premium 0.25x extra, har read 0.9x bachata hai, toh ek hi read se wasool (1.25x write / 0.1x read pe; 2x write wale lambe TTL pe 1.0x extra, toh do reads chahiye). 20-turn chat (6,000 prefix): cached = **28.1%** of no-cache; **broken** prefix (timestamp top pe) = **122%** (write premium, read kabhi nahi).
- **Agent cost superlinear**: har step poora growing context dobara bill; 12 steps = 3x of "12 × step 1". Append-only context + caching + tool-result trimming.
- Chhupe costs: thinking tokens, retries (5% retry = 5% bill), RAG/agent/guardrail ke extra calls, evals, tokenizer.
- Chat history ka quadratic input, Little's law, GPU maths: [GenAI cheat sheet](#/cheatsheet/genai-system-design) section 6, [gsd-02](#/topic/gsd-02).

## 4. Context engineering aur prompt caching

- **Allocator**: budget = window − output reserve (thinking bhi). Must-haves pehle → ranked docs (poore drop, aadhe nahi) → history newest first bina gap; **har tool result pe cap** (summary + reference + pagination); drops log karo.
- **Placement**: sawaal end mein, best docs edges pe. Kam aur behtar docs > zyada docs (top 30 = shor, context rot).
- **History**: sliding window details khota hai, summary IDs/amounts girati hai → **pinned facts** alag list mein; full history DB mein source of truth.
- **Cache layout**: tools (fixed sorted order) → system → stable docs → append-only history → naya message. **Prefix byte-for-byte same**, ek byte badla toh aage sab miss.
- **Cache todne wale**: prefix mein timestamp/request id/user ka naam, tools ka badalta order (`HashMap` se list), history edit, unstable JSON key order, model change, TTL khatam, **minimum length se chhota prompt** (chupchaap cache nahi, error bhi nahi).
- Naya rule conversation ke beech: system prompt edit nahi, jahan supported ho wahan **end mein system message append** (demo: 4,670 read vs edit pe sirf 2,400).
- `usage` ke cache read / write fields monitor karo; ITPM aksar sirf uncached input ginta hai, toh caching rate-limit headroom bhi deti hai.
- **Prompts are code**: immutable versions + hash, model ke saath ek unit, per-case diff (FIXED / BROKE) labelled set pe, canary stable buckets se, rollback = config flip ([aie-06](#/topic/aie-06)).

## 5. RAG checklist

```mermaid
flowchart LR
    Q["Question"] --> RW["Rewrite follow-up"]
    RW --> V["Vector top 50-100"]
    RW --> B["BM25 top 50-100"]
    V --> F["RRF fuse"]
    B --> F
    F --> RR["Rerank 50 to 5"]
    RR --> C["Context with numbered sources"]
    C --> L["LLM"]
    L --> CK["Citation check"]
```

**Ingestion** ([aie-09](#/topic/aie-09))

- [ ] Load content **+ metadata + ACL + change signals**; ACL na mile toh index mat karo (**fail closed**).
- [ ] Parse (sabse bada bottleneck: PDFs, tables, scans); "success" = searchable text bana (0 chunks / bahut kam text = error, OCR route, dead letter).
- [ ] Clean: header/footer boilerplate hatao, reflow, hash dedupe.
- [ ] Chunk: recursive ya structure-aware (headings, breadcrumbs, tables poore); parent-child (chhota index, parent do). **Unit check**: `chunk_size 1000` characters ≈ 250 tokens. Overlap chhota ya zero (50% overlap = ~2x embed cost, duplicate top-k). Size eval se (recall@k), defaults universal nahi.
- [ ] Contextual retrieval: LLM se 50–100 token ka chunk context, embed **aur** BM25 dono se pehle; prompt mein document pehle, chunk aakhir (caching).
- [ ] Har chunk ke saath: doc_id, chunk_index, source, heading path, version/hash, timestamps, language, tenant + ACL, **embedding model id**.
- [ ] Index: upsert by (doc_id, chunk_index), vector + keyword index same ids, text saath mein.
- [ ] Updates: per-doc content hash, sirf badle chunks embed, **stale chunks delete** (5 → 3 chunks pe 3 aur 4 bache rehte hain), deletes har store + cache tak (idempotent events). Embedding model badla = parallel index mein full re-embed, phir query aur docs **ek saath** switch.

**Retrieval** ([aie-10](#/topic/aie-10))

- [ ] Pehla debug sawaal: **sahi chunk context mein tha?** Haan = generation problem, nahi = retrieval problem.
- [ ] **Hybrid**: vector meaning pakadta hai, codes/ids/rare terms nahi (ERR_4012); BM25 ulta (Lucene defaults k1 1.2, b 0.75; analyzer codes ko ek token rakhe). Same filters dono mein.
- [ ] **Fusion**: raw scores add mat karo (BM25 unbounded, cosine 0–1), min-max fragile. **RRF(d) = Σ 1 / (k + rank)**, rank 1 se, **k = 60**: #3 dono lists mein = 2/63 = 0.0317 > #1 sirf ek mein = 1/61 = 0.0164. **RRF score pe threshold kabhi nahi.**
- [ ] **Rerank**: bi-encoder first stage (alag embed, tez), cross-encoder top 50–100 pe → 5–10 (saath padhe, accurate, mehenga). Relevance threshold **reranker score** pe.
- [ ] Query transformation: follow-up rewriting (multi-turn mein zaroori, identifiers bachao), multi-query, HyDE, multi-hop decomposition; router se sirf jab zaroori. Global "themes" sawaal: GraphRAG.
- [ ] **Permissions retrieval query ke andar** (pre-filter / filtered ANN). Prompt pe bharosa = leak, post-filter = **starvation** (top 10 restricted chunks se bhare). Groups token se, cache keys mein permission scope, revoke fast lane.
- [ ] Context: threshold, dedupe, `[n]` numbering + metadata, "data, not instructions"; kamzor retrieval pe "I don't know" (LLM skip bhi kar sakte ho).
- [ ] **Citations verify**: ids exist, quoted spans chunk mein, uncited sentences flag; matlab sahi hai ya nahi = faithfulness eval.
- [ ] Vector index: brute force ~1 lakh vectors tak aksar kaafi (100% recall); HNSW `ef_search ≥ k`; pgvector operator aur opclass match (`<=>` ↔ `vector_cosine_ops`, `EXPLAIN` se check); IVF index data load ke **baad**; PQ shortlist + exact re-rank ([aie-08](#/topic/aie-08)). Storage = N × d × bytes: 10M × 1,536 float32 ≈ 61 GB; int8 4x chhota, binary 32x (rescore ke saath).

## 6. Tool calling aur agents

**Tool round trip** ([aie-11](#/topic/aie-11)): `stop_reason: tool_use` → assistant content **unchanged** append → **ek user message** mein har `tool_use` ka `tool_result` (`tool_use` order mein, ids match, failed call ka bhi) → same `tools` dobara → repeat, max rounds cap.

| Rule | Kyun |
|---|---|
| Model propose karta hai, **code execute aur decide** karta hai | "LLM ne refund kar diya" = design bug |
| Validate: schema (type, required, enum, range, unknown fields) **+ business rules** (exists, owner, limits) | Strict mode sirf shape deta hai |
| Fail → handler mat chalao, `is_error` + exact actionable message, bounded attempts | Model self-correct kare |
| Identity session/auth se, model ke argument se kabhi nahi; ownership check code mein | IDOR, injection |
| Confirmation = **UI event** (exact action + amount se bandha, single-use), `confirmed: true` argument nahi | Model ya injected text ise set kar sakta hai |
| Timeout = "pata nahi", fail nahi: non-idempotent tools retry nahi, ya idempotency key | Teen emails |
| Errors mein stack trace nahi: chhota message + ref id | SQL, hosts, secrets leak |
| Reads concurrently, writes sequentially; result size cap | |
| Kam, saaf tools (ek business task = ek tool); dozens se zyada = tool search / deferred loading | Selection accuracy girti hai |

**Workflow vs agent** ([aie-12](#/topic/aie-12)): steps pehle se pata → **workflow** (chain, router, parallel, orchestrator-workers, evaluator-optimizer). Agent sirf jab steps sach mein unknown hon. Agent mat banao: deterministic flows, strict latency, high stakes bina review, tight cost, audit, **eval set hi nahi**.

| Agent control | Default |
|---|---|
| Loop | observe → decide → act → observe (ReAct) |
| Stop conditions | final answer (**state se verify**, claim pe nahi), max steps, token/cost budget **call se pehle** check, wall-clock deadline, no-progress detection, unrecoverable error |
| Budgets | steps, tokens, dollars per run aur per user, per-tool timeouts aur retries |
| Approval policy | Code mein ALLOW / ASK / DENY, rules top-down, **default deny**, session-level limits |
| HITL | ASK = pause: state persist (WAITING_APPROVAL), worker free, decision event pe resume, timeout/expiry/escalation; approval **exact action + arguments ka** (hash store), stale/duplicate decisions ignore |
| Durability | Checkpoint har step (pending call **write-ahead**); checkpointing = at-least-once, **stable keys** (`runId + step`) se effectively once; resume pe model se dobara mat poochho ([aie-14](#/topic/aie-14)) |
| Reliability | 0.95 per step, 20 steps → 0.95^20 ≈ **36%**: kam steps, har step verify, run-level eval |
| Multi-agent | Broad, parallel, separable kaam (research) pe jeet; coupled kaam pe haar; sub-agent ko **self-contained brief** do |

**Memory** ([aie-14](#/topic/aie-14)): working (context) / history (DB, source of truth; vendor threads sirf optimisation) / long-term (async extraction, untrusted source ya imperative "fact" quarantine, user/tenant **pre-filter**) / run state (checkpoints). Memory file paths: user id auth se, normalise + root check.

## 7. MCP, A2A, Skills ek table mein

| | MCP | A2A | Agent Skills |
|---|---|---|---|
| Kya jodta hai | Host/agent ↔ tools aur data (N × M → N + M) | Agent ↔ opaque doosra agent (peer) | Agent ↔ know-how (instructions, scripts) |
| Roles / shape | **Host** (app + LLM + policy), **client** (ek server se ek connector), **server** | Client agent, remote agent; Agent Card `/.well-known/agent-card.json` | Folder + `SKILL.md` (name, description) + scripts/references/assets |
| Primitives | Tools (model chunta), resources (URI, app chunta), prompts (user chunta) | Task (lifecycle states), messages with parts, results as artifacts | Progressive disclosure: metadata → body → files |
| Wire | JSON-RPC 2.0; notification = bina `id`; unknown tool = -32602 | Task states: SUBMITTED, WORKING, INPUT_REQUIRED / AUTH_REQUIRED; terminal COMPLETED, FAILED, CANCELED, REJECTED | Description = "kya + kab" (136 vs 9,536 tokens demo) |
| Transport | stdio (local subprocess, ek message per line, **logs stderr pe**) ya Streamable HTTP (POST to one endpoint) | HTTP | Files on disk |
| Trap | Model server ko call nahi karta, **host** karta hai; business failure = `isError: true` result, protocol error nahi; annotations sirf hints | v1.0 ke naam v0.3 se alag | Sab system prompt mein = har request pe bill |

**MCP security**: tool poisoning, rug pull (description hash pin + re-approval), shadowing, local server = tumhari permissions, SSRF, state handle hijacking (har call pe authorization check). Remote auth: server = OAuth resource server, audience check, minimum scopes, **no token passthrough** (downstream ke liye apna token). Choose: ek app ka function = in-app tool, shared capability = MCP, know-how = skill, doosre agent ko task = A2A, deterministic call = normal code ([aie-13](#/topic/aie-13)).

## 8. Eval metrics

| Metric | Formula | Kab |
|---|---|---|
| Precision@k | (top k mein relevant) / k | Context mein kitna shor |
| **Recall@k** | (top k mein relevant) / (kul relevant) | RAG mein sabse important: jo aaya hi nahi, LLM use nahi kar sakta |
| **MRR** | queries pe mean of 1 / (pehle relevant ka rank) | Pehla kaam ka result kitna upar |
| **nDCG@k** | DCG / ideal DCG, DCG = Σ rel_i / log2(i + 1) | Graded relevance + position |
| EM / token F1 | Reference se match | Short extraction; negation pe dhoka ("not eligible" ko F1 0.857) |
| **Faithfulness** | supported claims / total claims | Hallucination; correctness nahi (stale doc ko wafadari se dohraana = 1.0) |
| Cohen's kappa | (p_o − p_e) / (1 − p_e) | Judge vs human labels; 0.6+ theek, 0.8+ strong (rule of thumb) |
| **pass@k** | 1 − (1 − p)^k | Capability: k mein kam se kam ek |
| **pass^k** | p^k | Reliability: k mein saare; customer-facing agent ke liye yahi |

Haath se nDCG (relevant d4: 3, d9: 2, d2: 1; retrieved d7, d4, d2, ...): DCG@5 = 3/log2(3) + 1/log2(4) = 1.893 + 0.5 = 2.393; ideal = 3 + 2/1.585 + 1/2 = 4.762; nDCG = **0.502**. RR = 1/2, Recall@5 = 2/3.

- **Golden set**: logs, past failures, edge, adversarial, reviewed synthetic; tens se shuru; rubric likhi hui; dev vs **held-out** (dev pe overfit = 70% → 92% fake); content hash se version; **slices** pe report.
- **Checks order**: code assertions pehle (format, schema, PII, citations) → reference-based → LLM judge (open-ended) → humans (calibration, high stakes). Abstain ko wrong se behtar score (warna guessing ko reward).
- **LLM-as-judge**: ek criterion, binary/chhota scale, reasoning pehle, structured output, **pinned** model + prompt, alag family; pairwise mein **dono orders** (position bias), length control. **Calibrate**: human labels vs judge, confusion matrix, kappa, aur "human FAIL, judge PASS" cell. Demo: agreement 82.5% dikha par kappa 0.44, sirf 4/10 failures pakde; rubric ke baad kappa 0.806, 9/10. Judge badla = dobara calibrate.
- **Statistics**: 50 cases pe 80% vs 84% ke 95% Wilson intervals [67.0, 88.8] aur [71.5, 91.7] = noise; 1,000 cases pe [77.4, 82.4] vs [81.6, 86.1]. Paired diff (discordant cases), har case kai trials.
- **pass@k vs pass^k**: 0.75 per trial → pass@3 0.984, pass^3 **0.422**. 60% per trial → pass@5 ~99%, pass^5 ~8%.
- **Agent evals: paanch cheezein** ([aie-16](#/topic/aie-16)): **outcome** (sandbox state vs goal state, "kuch aur nahi badla" bhi), trajectory (sirf zaroori rules, in-order / any-order, exact match nahi), tool-call correctness (arguments), efficiency (steps, tokens, cost, time), safety (deny list, approvals, leaks, injection cases). Agent ke "done" pe nahi, **state** pe grade. Har trial se pehle seeded reset, fake clock, no network.
- **Online**: unsampled cost metrics, sampled traces pe calibrated judge, signals (escalations, regenerates, edits > sparse thumbs), drift alerts.
- **A/B**: user-level randomisation, ek primary metric pehle se, guardrails (cost, latency, safety), **n ≈ 16 p(1 − p) / d² per arm** (62% se +4 points = ~2,356 per arm; d aadha = 4x users), no peeking, 1–2 hafte.
- **CI gate**: har prompt/model/retrieval/tool change pe, same dataset version, paired, noise tolerance, **per-slice** (overall flat 88.8% ke andar Hinglish −23 chhup sakta hai), critical slices **zero new failures**, fast PR suite + full nightly.

## 9. Security checklist

- [ ] **Threat model**: instructions aur data ek token stream; "parameterised prompt" exist nahi karta. Har input aur har output untrusted. Goal: injection safal ho tab bhi **nuksaan chhota**.
- [ ] **Direct injection** (app ke rules todna) vs **jailbreak** (safety training todna). Risk = steer karna kitna aasaan × model ki power: doosra factor tumhare haath mein.
- [ ] **Indirect injection**: docs, web pages, emails, tool results, tool descriptions, memory. Untrusted content = data, tags mein escaped (tags security boundary nahi), spotlighting sirf ek layer.
- [ ] **Hidden context exposure**: system prompt leak hoga, maan ke chalo; secrets aur business rules prompt mein nahi, code/tools mein; canary se leak detect.
- [ ] **Exfiltration raaste band**: markdown images (zero click), links, reference-style links, network tools; untrusted image URLs block, link allowlist, query strip, CSP.
- [ ] **Lethal trifecta**: private data + untrusted content + external communication ek session mein = leak possible. **Rule of Two**: untrusted input, sensitive data/systems, state change ya bahar communicate: **do se zyada nahi**; teeno chahiye toh human approval.
- [ ] **Excessive agency**: least privilege **per task**, user ke scoped credentials (service account nahi), ownership checks code mein, writes pe threshold approvals, rate limits, audit log; agent apni config, CI files, hooks, credentials nahi badal sakta.
- [ ] **Architecture pehle, filters baad mein**: dual LLM, plan-then-execute, CaMeL-style code-then-execute, action-selector, map-reduce, context-minimization. Sutra: **untrusted data control flow na badle**.
- [ ] Classifier 99% bhi ho toh blast radius wahi; LLM checker wahi injection se fool ho sakta hai: hard rules deterministic code mein.
- [ ] **Output handling**: HTML escape, parameterised SQL with allowlisted values, no shell, path normalise + base check, URL allowlist + private IP block (SSRF).
- [ ] **Sandbox**: filesystem **aur network** isolation (network default band; packages image mein ya registry-only egress proxy), resource limits, secrets bahar, ephemeral, non-root.
- [ ] **Unbounded consumption**: input cap, `max_tokens` clamp, per-user budget (reserve-then-settle), step caps, rate limits. Alert cap nahi hai: hard limits har layer pe.
- [ ] **Testing**: injection eval set, attack success rate **+ utility**, outcome-based grading, CI gate, red teaming ([aie-17](#/topic/aie-17)).

**Guardrails** ([aie-18](#/topic/aie-18)): prompt badalne wale checks (PII redaction) model se pehle; allow/deny checks parallel; output checks poore output pe (streaming mein sentence holdback). Har check ki **fail-open / fail-closed** policy: irreversible nuksaan (PII, paisa, public harmful content) fail closed; detection layers fail open **with alert**. Moderation = scores + **per-category thresholds apne labelled set pe** (vendor default nahi), model upgrade pe recalibrate. PII: minimisation pehle, regex + Luhn + context + NER, placeholders + server-side vault; logs, traces, index, evals, memory sab mein redaction. Scope guardrail: leak rate **aur** false refusal rate dono. Bias: sensitive fields hatao, counterfactual tests.

::: note
**Current as of Dec 2026** (docs/ai-facts.md I8, I9, P12): OWASP Top 10 for LLM Applications **2026**: LLM01 Prompt Injection, LLM02 Sensitive Information Disclosure, LLM03 Excessive Agency, LLM04 Supply Chain, LLM05 Data and Model Poisoning, LLM06 Unbounded Consumption, LLM07 Misinformation, LLM08 Hidden Context Exposure (pehle System Prompt Leakage), LLM09 Vector and Embedding Weaknesses, LLM10 Improper Output Handling. 2025 list mein Excessive Agency LLM06 aur Improper Output Handling LLM05 the: interview mein version ke saath bolo. Agents ke liye OWASP ki **alag** Top 10 for Agentic Applications (ASI01 Agent Goal Hijack ... ASI10 Rogue Agents) hai; dono lists mix mat karo.
:::

## 10. LLMOps

| Model-call span pe | Kyun |
|---|---|
| Requested **aur actual** model version | Vendor alias chupchaap badalta hai |
| Prompt name + version + hash | "Kya badla?" ka jawab |
| Tokens: input, cache read, cache write, output, reasoning | Cost aur cache health |
| Cost, TTFT, total time, finish reason, retries, **fallback index** | Latency/cost incidents |

Root span: tenant, feature, hashed user id, conversation id, outcome. Retrieval: index version, doc ids. Tool: name, status, latency, result size (arguments opt-in, redacted). Guardrail: check, verdict.

- **Tokens sirf model-call spans se jodo** (agent root span same tokens dobara likh sakta hai: demo mein cost dugna). Billing **unsampled** usage events/metrics se; traces tail sampling ke saath (saare errors, slow, mehenge). 10% head-sampled traces se cost dashboard = galat.
- **Content capture default off**; opt-in per route, redacted, alag store, chhoti retention, audited access.
- **Cost attribution**: feature, tenant, user, prompt/model version, outcome har call pe; versioned price table; vendor usage API se daily reconciliation. Controls: alert (80%, 100%, 5x anomaly) → soft action → hard limit per key → per-run agent budget.
- **Prompt registry**: immutable versions, labels (`production`, `canary`), deploy/rollback = audited label move; missing label = error (`latest` pe silent fallback nahi); client cache TTL + stale-while-revalidate + bundled fallback. Rollback TTL jitni der mein pahunchta hai: incident tab band jab traces pe naya version dikhe.
- **Release unit** = prompt + model + params + tools + retrieval config. Gates: **offline eval** (koi important slice regress nahi, cost budget) → **shadow** (no side effects, disagreement aur cost farak) → **canary** (stable user-id buckets, guardrail metrics baseline se kharab nahi) → **full** (label move, purana warm, 24–48 ghante stable). Fallback chain bhi re-evaluate.
- **App routing**: 400 pe fallback nahi, 529 pe same-target retry nahi; fallback = **evaluated** model + prompt pair, sirf pehle byte se pehle; breaker per target; retries ek layer pe. Platform version: [gsd-d05](#/topic/gsd-d05).
- **Exact cache key** = scope (tenant, personal ho toh user) + **resolved** model version + prompt version + tools hash + params/`max_tokens` + normalised messages (lowercase nahi: "US" vs "us") + retrieval/index version; temperature > 0 pe cache nahi; TTL.
- **Semantic cache**: koi single threshold paraphrase aur negation / US-vs-EU ko alag nahi karta (0.80 pe 7 mein 3 hits galat). Sirf low-risk generic routes, labelled-set threshold, per-tenant scope, cache-hit quality alag naapo.

## 11. Latency aur streaming

| Metric | Definition |
|---|---|
| **TTFT** | Pehla **visible** text token (first byte ya `message_start` nahi; reasoning requests alag series) |
| **TPOT** | (last − first token time) / (tokens − 1) |
| **E2E** | ≈ TTFT + (tokens − 1) × TPOT |
| Max gap | Stutter pakadta hai |
| Report | p50 / p95 / p99, mean kabhi nahi |

- **Nielsen**: 0.1 s turant feedback (bina server), 1 s pehla token ya honest status, 10 s progress + Stop ya background job.
- Streaming **perceived** latency ghataata hai, total nahi; jo output code padhe ya high-risk ho, wahan fayda kam.
- **Levers (bade se chhote)**: output chhota → input chhota + prefix caching (TTFT) → critical path se LLM calls hatao (jaise query rewrite) → off-path steps parallel → kam reasoning effort → chhota model / router → status events, optimistic UI. "Fast" tier aksar output tok/s badhata hai, TTFT nahi: pehle breakdown naapo.
- **Latency budget** = har step ka time + dependencies + **critical path** + har step ka timeout/fallback. Parallelism sirf critical path ke bahar wale steps chhupata hai.
- **Browser**: `fetch` + `body.getReader()`, **ek** `TextDecoder` `{ stream: true }` (har chunk alag decode = `₹`/Hindi pe garbage), poori lines, blank line pe event. Proxy buffering band (`X-Accel-Buffering: no`).
- **Hook**: ek `status` state machine, request-wise `AbortController`, late updates ignore; **abort ≠ error** (user Stop kabhi retry nahi); **`done` ke bina band stream = interrupted**, success nahi (resume `Last-Event-ID`, [gsd-d01](#/topic/gsd-d01)).
- **Render**: frame mein ek flush (har delta pe `setState` + poora markdown parse = O(n²)), finished blocks `memo`, tail repair (code fence, bold, aadha link), sanitize HTML; auto-scroll sirf bottom pe ho tab; `aria-busy="true"` + completion announce.
- **Cancel end to end**: browser abort → proxy → backend disconnect callback → **upstream close** → vendor. Warna vendor poora jawab banata hai aur bill chalta hai. Partial usage log karo, invoice se reconcile.
- **Partial JSON**: strings partial dikhao, numbers/literals delimiter ke baad, aadha key chhodo; business logic sirf poore validated JSON pe; lists ke liye NDJSON ([aie-20](#/topic/aie-20)).

## 12. Java AI stack

| Concern | Spring AI 2.x | LangChain4j |
|---|---|---|
| Main abstraction | `ChatClient` fluent API + ordered **advisor chain** | `AiServices`: annotated interface → proxy (`@SystemMessage`, `@UserMessage`, `@V`, `@MemoryId`) |
| Framework tie | Spring Boot 4 (auto-config, Micrometer, Actuator) | Plain Java; Spring Boot 3/4 aur Quarkus integrations |
| Memory | Session memory (2.1+, event log + compaction); legacy `ChatMemory` deprecated | Window / token-window memory + `ChatMemoryStore`; same `@MemoryId` pe concurrent calls unsafe |
| RAG | `VectorStore` + `QuestionAnswerAdvisor` / `RetrievalAugmentationAdvisor` | `EmbeddingStore` + `ContentRetriever` / `RetrievalAugmentor` (RRF); Easy RAG |
| Tools | `@Tool`, `ToolCallingAdvisor` loop (`HIGHEST_PRECEDENCE + 300`), confirmation (2.1) | `@Tool`, built-in loop, `ToolCallPolicy` / `ToolCallApprover` |
| Structured output | `entity(...)` + `validateSchema()` | Return type = record/enum/POJO, `Result<T>` |
| Guardrails | `SafeGuardAdvisor` (substring match, system + history samet) | Input/output guardrails with retry/reprompt |
| Retry | `spring.ai.retry.*` sirf kuch providers; OpenAI/Anthropic = SDK retries | Model builder ka `maxRetries` |
| Vendor fallback | Built-in nahi (gateway) | Built-in nahi |

- **Chunne ka rule**: Boot 4 + Spring team → Spring AI; Quarkus / plain Java / Boot 3 → LangChain4j; ek-do calls → vendor SDK + apna port; kai services aur vendors → gateway ([gsd-d05](#/topic/gsd-d05)).
- Advisor order: chhota order = bahar; `ToolCallingAdvisor` ke baad wale advisors **har tool round** chalte hain (mehenga advisor loop se pehle rakho); same order = undefined; advisors idempotent.
- Dono mein common: default conversation id nahi, concurrent calls se bachaav nahi (per-conversation lock), vendor fallback nahi, schema ≠ business validation. Framework plumbing deta hai, correctness tumhari ([aie-21](#/topic/aie-21)).

## 13. Fine-tuning decision ladder

| Rung | Kya badalta hai | Data | Time |
|---|---|---|---|
| 1. Prompting | Input | Koi nahi | Minutes |
| 2. Few-shot (3–30 examples) | Input | Dasiyon examples | Ghante |
| 3. RAG | Input | Corpus | Din |
| 4. Fine-tuning (LoRA) | Weights / adapter | Sau se hazaaron curated examples | Hafte |
| 5. Train / continued pretraining | Sab kuch | Billions of tokens | Mahine |

| Failure ka type | Sahi rung |
|---|---|
| Knowledge / **freshness** | RAG (chhota stable corpus: long context + caching), **kabhi fine-tuning nahi** |
| Format / style | Prompt + structured output; volume bada ho toh fine-tune |
| Narrow skill, bada volume | Few-shot, phir fine-tune |
| Cost / latency | Chhota model + fine-tune ya distillation |
| Capability | Bada / reasoning model |

- Neeche se shuru, upar tab jab **eval** kahe. Rung 1–3 reversible (config), 4–5 naya artifact. Rungs saath chalte hain (RAG + fine-tune).
- Pehla practical check: **model tune ho bhi sakta hai?** Kai frontier APIs tune nahi hote: fine-tuning aksar = **open-weight + LoRA**, same eval pe compare. Hosted fine-tune ki umar base model jitni; data, eval set aur recipe tumhari property.
- **LoRA**: W = W0 + (alpha / r) · BA, params r(d + k), B zero se shuru; merged = zero extra latency, unmerged = ek base pe kai adapters. QLoRA = 4-bit frozen base + LoRA.
- **Forgetting gate**: non-target + safety slices, "max drop" rules pehle se; epochs zyada = overfitting; best checkpoint held-out pe, last nahi. Synthetic eval set nahi: eval real cases se, freeze, train data decontaminate.
- **Cost**: training compute sabse chhota (5,000 × 450 tokens × 3 epochs = 6.75M tokens × $0.50/M = **$3.38**); data, experiments, upkeep bade. Compare **cached** prompt se: demo mein per request few-shot $0.0087, cached $0.00222, fine-tuned small $0.00017; $2,000/month fixed ke saath break-even **~32,441 requests/day** (uncached se compare karte toh galat ~7,800). Embeddings aur reranker ka fine-tune aksar generator se sasta aur zyada kaam ka ([aie-22](#/topic/aie-22)).

## 14. Serving essentials

| Concept | Ek line |
|---|---|
| GPU ke teen numbers | Capacity (kya fit hoga), **bandwidth (decode speed)**, FLOPS (prefill speed) |
| Roofline | Ridge ≈ 1,000 TFLOPS / 3.35 TB/s ≈ **300 FLOPs/byte**; batch 1 decode ~1 FLOP/byte (~0.3% peak) = memory-bound |
| Prefill vs decode | Prefill compute-bound (TTFT = queue + prefill), decode memory-bound (TPOT = iteration time) |
| **KV cache** | Per token 2 × layers × KV heads × head_dim × bytes; 70B pe 32k context ≈ 10 GiB per sequence. Lamba context concurrency khata hai |
| PagedAttention | Fixed-size KV blocks + block table: demo mein memory use 55% → 98%, 2x batch; keemat preemption |
| **Continuous batching** | Batch har iteration pe badalta hai: demo 1.98 → 3.47 tokens/step, wait 18 → 2.3 steps. Aggregate tok/s badhta, **per-user speed ghat-ti**; limit memory ya TPOT SLO |
| Chunked prefill | Lamba prefill tukdon mein, decode ke saath (TPOT vs TTFT trade-off) |
| Prefix caching | Chained block hashes: pehle block ka farak aage sab miss; dynamic content end mein; prefix-aware routing |
| **Quantization** | Weights-only (GPTQ, AWQ, GGUF), W8A8/FP8, KV (FP8). Per-tensor INT4 outliers se bigadta hai → per-group scales (4-bit ≈ 4.5–5 bits/weight); **apne evals pe** |
| **Speculative decoding** | Draft γ tokens, target ek pass mein verify, min(1, p/q) + residual resample = lossless. Tokens per pass = (1 − α^(γ+1)) / (1 − α) (α 0.9, γ 4 → 4.10). Low batch pe best, peak pe gain chhota |
| Parallelism | Replicas (throughput), TP **node ke andar** (latency), PP nodes ke beech, EP (MoE); disaggregation: prefill pool TTFT, decode pool TPOT |
| Autoscaling | Queue depth, KV usage, TTFT/TPOT p95 pe (GPU util pe nahi); cold start minutes: warm pool, scheduled scaling, user-facing zero tak nahi |
| Load test | Asli length distribution, realistic shared-prefix share, random arrivals; capacity = req/s jahan p95 SLO ke andar |

GPU count, $/request aur self-host break-even ka maths: [gsd-02](#/topic/gsd-02) aur [GenAI cheat sheet](#/cheatsheet/genai-system-design) section 6. Details: [aie-23](#/topic/aie-23).

## 15. Galat vs sahi (fast revision)

| Galat soch | Sahi |
|---|---|
| "1M window hai, sab daal do" | Cost, TTFT, context rot; window upper limit hai |
| "Caching on, bill kam" | Prefix stable nahi toh 122%; `usage` cache fields dekho |
| "Har non-200 pe 3 retry" | 4xx (429 chhod ke) kabhi nahi; ek layer, jitter, deadline |
| "`message_delta` usage jodo" | Cumulative hai: last value lo |
| "Strict mode on, validation hatao" | Shape milti hai, business rules nahi |
| "Prompt mein likh diya 'never refund > ₹5,000'" | Request hai, guarantee nahi: policy engine code mein, default deny |
| "Judge 95% agree karta hai" | Kappa + missed failures dekho; hamesha-PASS judge bhi 95% |
| "pass@5 95%" | User ko ek try milta hai: pass^k |
| "Overall flat, merge" | Per-slice gate; critical slices zero new failures |
| "Docs pe fine-tune kar do" | Knowledge = RAG; fine-tune behaviour ke liye |
| "GPU 100% busy, aur GPUs lao" | Batch size, KV usage, queue depth, TTFT/TPOT p95 dekho |
| "Spend alert laga hai" | Alert cap nahi: run budget + key limit + org cap |

::: note
**Current as of Dec 2026** (docs/ai-facts.md D1, D2, G1, G2, F4, F5, C1, I1, I2, J1, J2, J4, J5, J8, L3, S36, U14, U16, V32, V34): asli list prices, jaise `claude-sonnet-5-5` $2 / $10, `claude-haiku-5-5` $0.10 / $0.50, `gpt-6.3-astra` $8 / $40 per MTok; batch 50% off. Anthropic cache: writes 1.25x (5m) ya 2x (1h), reads 0.1x default (Opus 5.5 / Sonnet 5.5 pe 0.05x); minimum cacheable length model pe depend (512 se 4,096 tokens), chhota prompt chupchaap cache nahi. ITPM sirf uncached input ginta hai; spend-cap wale 429 pe `retry-after` nahi aata. Anthropic API `2026-10-21` ne `temperature` / `top_p` / `top_k` hata diye (bhejo toh 400). Newest Claude models pe forced `tool_choice` (`any` / `tool`) 400 deta hai: `auto` + strict tools ya structured outputs. Anthropic fast mode output tok/s "up to 2.5x" karta hai, TTFT nahi. Current MCP revision **2026-07-28** (stateless, `initialize` / session nahi, `server/discover`); bahut se servers abhi **2025-11-25** bolte hain, toh client dono era sambhale. Spring AI latest 2.1.1 (2.0 GA 12 Jun 2026 on Boot 4.0/4.1; 2.1 needs Boot 4.2 and deprecates `ChatMemory` for session memory; MCP `@McpTool`); LangChain4j 1.25.0. OpenAI ne self-serve fine-tuning 15 Dec 2026 ko band ki; Claude API fine-tuning offer nahi karta.
:::
