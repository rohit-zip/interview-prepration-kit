# MAANG Prep Kit

A self-study website for SDE-2 / L4 interview prep (MAANG, Flipkart, PhonePe, Uber, Atlassian, Microsoft India…):
tutorials, practice questions, an in-browser SQL playground and a progress tracker with spaced repetition.
Explanations are in Roman-script Hinglish; code is Java.

**Plain static site** — vanilla HTML/CSS/JS, no build step, no backend. Progress lives in your browser's
`localStorage` (use **Settings → Export** for backups).

## Tracks

| Track | What's inside |
|---|---|
| 🧩 DSA | 28 topics (starts at **00 Programming Foundations**), **976 questions**: 229 warm-up drills with our own statement + runnable solution, 692 LeetCode questions, 55 non-LeetCode classics (incl. 4 AI-flavoured: top-k cosine, BPE merges, MinHash/LSH, a token-based rate limiter); 216 tutorial walkthroughs, 8 recap checkpoints |
| 🗄️ SQL | SQLite playground (sql.js), 15 chapters, 151 graded queries + LeetCode SQL 50 |
| 🏗️ System Design | 26 concept chapters from zero, then 30 classic designs |
| 📐 LLD & Design Patterns | OOP, SOLID, UML, 18 design patterns |
| ⌨️ Machine Coding | Round types and grading, Java toolkit, live feature rounds, code review round; 14 live feature problems (requirements grow level by level, SLA breach tracker → battleship, plus 4 AI-flavoured ones: LLM client, mini RAG pipeline, agent tool runner, conversation memory, all against a scripted fake model); 25 classic machine-coding problems; cheat sheet |
| 🔍 AI-Assisted & Code Reading | How AI-enabled and code-comprehension rounds work, reading unfamiliar code, working with an AI assistant, a debugging method, working with coding agents, 40 "spot the AI bug" review drills; 11 multi-file practice repos (bug, feature, optimisation; 8 in Java, 3 Python ports) with an in-browser viewer and zip download |
| ✨ AI Engineering | Building with LLMs, 23 chapters: how LLMs work, model behaviour, choosing a model, embeddings, LLM APIs, prompt and context engineering, vector search, RAG ingestion and retrieval, tool calling, agents, MCP/A2A/Agent Skills, agent memory, evals, AI security, guardrails, LLMOps, latency and streaming UX, the Java AI stack (Spring AI vs LangChain4j), fine-tuning vs RAG vs prompting, inference and serving; cheat sheet. Every demo runs against a scripted fake model |
| 🧠 GenAI System Design | The GenAI design framework (five extra questions on top of the HLD steps: quality, cost, latency, safety, fallbacks), token and GPU estimation, and 12 designs: ChatGPT-style chat, enterprise knowledge assistant, support agent, code review bot, LLM gateway, semantic product search, embedding recommendations, eval and experimentation platform, content moderation, document extraction, voice agent, multi-agent research assistant |
| 📈 ML Fundamentals | Enough ML for AI/ML Engineer screens, 9 chapters: ML basics (splits, leakage, overfitting, regularization), metrics (precision/recall, ROC-AUC, calibration, ranking), classic models, neural nets and backprop, transformers in depth, recommendation and ranking, A/B testing statistics, ML system design (feature stores, skew, drift), Python for Java developers with NumPy and pandas; algorithms from scratch in plain Java |
| ☕ Java · 🧵 Multithreading · 🌱 Spring Boot · 🟨 JS/TS · ⚛️ React → Next.js · 🧰 Misc · 🗣️ Behavioral | Theory chapters with interview flashcards and quizzes |

Features: dashboard with today's plan, streak and 36-week roadmap · soft-lock warnings · revision queue
(Easy / Struggled / Couldn't → 21 / 7 / 3 days, gap doubles on each easy review) · recap checkpoints without topic
labels · warm-up quiz before each topic · per-question notes and timer · Ctrl+K search · dark mode ·
45-minute DSA and system-design mocks · practice-repo viewer with zip download · printable cheat sheets · adjustable text size · collapsible sidebar
(per-track, per-group, or folded to an icon rail) · export/import.

## Run locally

The site loads content with `fetch`, so open it through a web server (not `file://`):

```bash
python3 -m http.server 8000
# open http://localhost:8000
```

## Deploy (GitHub Pages)

Settings → Pages → Build and deployment → **Deploy from a branch** → `main` / `(root)` → Save.
The `.nojekyll` file keeps GitHub from converting the Markdown content files to HTML.

## Layout

```
index.html                  shell
assets/css/app.css
assets/js/app.js            router, sidebar, dashboard, tracker, revision queue, search, mocks
assets/js/sql-playground.js sql.js loader, exercise checker, schema browser
data/syllabus.json          every track → topics → questions (ids, names, tiers, links); "ready" marks built topics
content/<track>/NN-*.md     one Markdown file per topic, fetched on demand
content/sql/schemas/*.sql   sample databases: company, shop, school, activity
cheatsheets/*.md            one printable sheet per area
docs/CONTENT_FORMAT.md      how topic files are written (directives for tutorials, practice, quiz, cards, SQL)
tools/validate.mjs          content checker
tools/package.json          dev-only packages for the checker: TypeScript, React, Next.js types, jsdom, RTL (npm install --prefix tools)
tools/dom-env.mjs           jsdom window preloaded for `run dom` code blocks
tools/requirements-ml.txt   pinned NumPy/pandas for `python run venv` blocks (venv in tools/.venv, git-ignored)
```

## Adding content

1. Write `content/<track>/<file>.md` following [`docs/CONTENT_FORMAT.md`](docs/CONTENT_FORMAT.md).
2. Set `"ready": true` for that topic in `data/syllabus.json`.
3. Run the checker (Node 22+, JDK 21+, Python 3.10+; for TypeScript type-checks, once: `npm install --prefix tools`;
   for the NumPy/pandas blocks in ml-09, once: `python3 -m venv tools/.venv && tools/.venv/bin/pip install -r tools/requirements-ml.txt`):

```bash
node tools/validate.mjs            # everything
node tools/validate.mjs <file.md>  # one file
```

It checks question ids against the syllabus, required tutorial sections, hint/approach for every practice question,
that every warm-up drill / non-LeetCode classic has a runnable `class Main` whose stdout matches its ```` ```output ```` block,
quiz/card fields, that every SQL solution runs on its schema, that every Java block compiles (DSA code at
`--release 21`, like LeetCode), that DSA solutions use LeetCode's exact class/method names, LeetCode slugs, and
that no Devanagari slipped in. JavaScript/TypeScript blocks: ```` ```js ```` must parse, ```` ```js run ```` /
```` ```ts run ```` run with Node and must match their ```` ```output ````, and ```` ```ts ```` blocks are type-checked
with `strict`, ```` ```tsx ```` blocks against the real React and Next.js types, and ```` ```tsx run dom ```` blocks render
React inside a jsdom window (see section 4a of the format doc). `node tools/validate.mjs --topic <id>` checks a topic before it is marked ready.

`tools/lc-problems.json` is a slug → title/difficulty index used only for link validation, derived from the
public [doocs/leetcode](https://github.com/doocs/leetcode) dataset (CC BY-SA 4.0). Problem statements are never
copied — every question links out to LeetCode.

## Build status

- **Build 1:** shell + full syllabus; content for DSA 1–2, SQL Basics (+ LeetCode SQL 50 guide), HLD chapter 1,
  Java Core chapter 1, and 7 cheat sheets.
- **Build 2:** DSA 3–5 (Prefix Sum, Two Pointers, Sliding Window — recaps 1–2 now fully usable), Java Core
  chapter 2 (Strings). Validator also checks that every DSA solution uses LeetCode's exact class/method signature.
- **Build 3:** DSA 6–8 (Strings, Binary Search, Recursion), Java Core chapter 3 (equals/hashCode), SQL chapter 2
  (Aggregates, GROUP BY & HAVING). UI redesign: calmer type-led layout (Inter), line icons instead of emoji,
  section tabs on topic pages, list-style question rows, one-question-at-a-time warm-ups, plain-English labels.
- **Build 4:** DSA 9–11 (Linked List, Stack & Queue incl. monotonic, Sorting), Java Core chapter 4 (interfaces vs
  abstract classes), SQL chapter 3 (JOINs, incl. FULL OUTER, anti-join, ON vs WHERE). DSA 1–11 now fully built.
- **Build 5:** DSA 12–13 (Binary Trees, BST — Phase 1's DSA topics 1–12 are complete), Java Core chapters 5–6
  (Exceptions, Collections overview), SQL chapter 4 (Subqueries).
- **Build 6:** start of Phase 2 — DSA 14–15 (Heap / Priority Queue, Intervals & Sweep Line), Multithreading
  chapters 1–2 (threads & lifecycle; synchronized, wait/notify), SQL chapter 5 (CASE, NULL handling, string & date
  functions). SQL grader: row order is checked only for an ORDER BY in the outermost query.
- **Build 7:** DSA 16–17 (Greedy, Backtracking — recap 6 now covers fully built topics), Multithreading chapter 3
  (volatile, JMM & happens-before), LLD chapter 1 (OOP fundamentals — LLD track started), SQL chapter 6
  (set operations).
- **Phase 2 (one build):** DSA 18–27 (Graphs I–II, DP I–III, Tries, Bits, Math, Advanced, Design-style) — the DSA
  track is now complete (27 topics, 691 questions, recaps 1–8); Multithreading chapters 4–14 (track complete, incl.
  6 LeetCode concurrency problems); LLD chapters 2–11 (SOLID, UML, machine-coding approach, all design patterns);
  cheat sheets for Multithreading and SOLID + design patterns.
- **Java Core catch-up (Phase 1 side track):** chapters 7–17 (HashMap / LinkedHashMap / TreeMap / ConcurrentHashMap
  internals, iterators & comparators, generics, lambdas, streams & Optional, modern Java to 25, modern concurrency,
  JVM memory & class loading, JIT & GC, leaks & reference types). Java Core track complete; Phases 1 and 2 complete.
- **Phase 3, build 1:** HLD chapters 2–5 (APIs: REST vs gRPC vs GraphQL; real-time: polling, SSE, WebSockets and
  scaling persistent connections; scaling basics and stateless services; load balancers and API gateway), SQL
  chapter 7 (CTEs incl. recursive: pipelines, calendar series, org charts, category trees, cycles; 12 graded queries).
- **Phase 3, build 2:** HLD chapters 6–9 (CDN & edge caching; back-of-the-envelope estimation with five worked
  examples; SQL vs NoSQL; storage engines: B-tree vs LSM with a toy LSM in Java), SQL chapters 8–9 (window functions:
  ranking, top-N per group, dedupe, NTILE / CUME_DIST; LAG / LEAD, running totals, frames, moving averages, gaps &
  islands, sessionization; 28 graded queries).
- **Phase 3, build 3:** HLD chapters 10–13 (replication: leader/follower, lag anomalies, failover, multi-leader,
  leaderless; sharding: strategies, shard keys, hot spots, cross-shard queries, resharding; consistent hashing with
  vnodes, a compiling ring + jump hash in Java and alternatives; caching: patterns, invalidation races, stampede /
  penetration / avalanche, eviction, Redis vs Memcached), SQL chapter 10 (classic interview problems as a pattern
  library: median, as-of lookup, funnels, rolling distinct users, interval overlap, market basket, Pareto, all / none /
  only, sorting traps; 16 graded queries).
- **DSA foundations build:** new topic **DSA 00 Programming Foundations** (Striver A2Z "Step 1" equivalent: Java
  basics & logic building, 22 patterns, basic maths, basic recursion, basic hashing, easy arrays, basic sorts — 84
  drills + concept tutorial + quizzes), **warm-up drills** at the start of every DSA topic 01–27 (145 more), and **51
  interview classics that are not on LeetCode** as full tutorials (Aggressive Cows, Allocate Books, K-th element of two
  sorted arrays, Tower of Hanoi, Infix→Postfix, Celebrity, Count Inversions, Top/Bottom/Boundary views, Morris,
  Largest BST, Minimum Platforms, N Meetings, Job Sequencing, Fractional Knapsack, Rat in a Maze, M-Coloring,
  Bellman-Ford, Floyd-Warshall, Kosaraju, Articulation Points, Alien Dictionary, 0/1 & Unbounded Knapsack, Subset Sum,
  MCM, Frog Jump, Print LCS, tries with counts, Hit Counter, …) plus Find a Peak Element II. New `drill` directive;
  the validator now **runs** every `java run` block and diffs its stdout (280 programs). Drills skip the revision queue.
- **Phase 3, final build (Phase 3 complete):** HLD concepts 14–26 (CAP/PACELC & consistency models, quorum & Raft,
  2PC vs Saga, idempotency & Snowflake/UUIDv7 IDs, queues & Kafka, CQRS/event sourcing/outbox, rate limiting,
  resilience, observability, Bloom/HyperLogLog/Count-Min, geohash & quadtree, inverted index & BM25, the HLD interview
  framework) and **all 30 HLD designs** (URL shortener → RAG app, each with requirements, estimates, API, data model,
  diagrams, deep dives, trade-offs and a 45-minute plan); **all 20 LLD machine-coding problems** (Parking Lot →
  Inventory), each a complete runnable, thread-safe Java solution with a concurrency demo; **Spring Boot 1–18** (IoC to
  Boot 4 / Framework 7, with plain-JDK demos of DI, proxies, persistence context, propagation, JWT, PKCE, circuit
  breaker); **SQL 11–15** (DML with 6 graded `RETURNING` exercises, indexes & EXPLAIN, normalization, transactions &
  isolation, locks & deadlocks). 86 new chapters, ~1,230 flashcards, ~700 quizzes, 173 diagrams; validator: 2126 Java
  blocks compile, 373 programs match their output.
- **Roadmap re-plan:** Phase 4 is now Machine coding & AI rounds (weeks 21–24); Full-stack (JS/TS, React → Next.js)
  moved to Phase 5. Misc and Behavioral are anytime tracks.
- **Phase 4, build 1:** new **Machine Coding** track (LLD's machine-coding approach chapter and its 20 problems moved
  in, same ids, so progress is kept) and the planned **AI-Assisted & Code Reading** track in the syllabus. Guides
  mc-01–04 (round types and grading, Java toolkit: `java.time`/injected `Clock`/business days/`BigDecimal`/enums,
  live feature rounds, the code review round with 7 snippets to review) and the first live feature problem,
  **SLA breach tracker** (4 levels: business days → holidays and custom weekends → working hours, priorities, time
  zones → hold/resume, MET/AT_RISK, breaching-soon list; plus O(1) business-day maths and a scale follow-up). Live
  feature template in `docs/CONTENT_FORMAT.md`. 88 flashcards, 47 quizzes; validator: 2163 Java blocks compile,
  400 programs match their output.
- **Phase 4, build 2:** the other **9 live feature problems** (mc-f02–f10), each 4 levels with one runnable program
  per level that covers every level so far, plus a follow-up and a scale section: meeting room booking (TreeMap
  conflicts, recurring series, free-slot suggestion), KV store with nested transactions (layered writes, tombstones,
  TTL), order lifecycle (cancellation policy, pro-rated refunds, audit + replay), leave & attendance (half-day units,
  accrual, approvals, attendance report), expense approvals (policy chain, delegation, idempotent escalation),
  notification sender (sliding-window limits, fallback, backoff retries, quiet hours, idempotency), spreadsheet
  (recursive-descent formulas, topological recalculation, cycle detection, autofill with `$` refs), snake (clock-driven
  ticks, tail edge case, turn buffering) and battleship (fleet rules, fog of war, hunt/target AI). ~100 flashcards,
  63 quizzes; validator: 2205 Java blocks compile, 442 programs match their output.
- **Phase 4, build 3 (Machine Coding track complete, 40/40):** 5 new classic problems, each one runnable thread-safe
  program with a concurrency demo: in-memory file system (Composite, path normalisation, mv/cp/rm rules, one
  read-write lock), digital wallet (double-entry ledger, KYC limits as config, idempotency, ordered locks), car rental
  (per-vehicle calendars, pricing rules, late and cancellation fees, "any SEDAN" fallback), cricket scoreboard
  (ball-by-ball rules, extras, maidens, immutable snapshots for readers) and a Q&A forum (votes, reputation as data,
  accept, tag/keyword index). Cheat sheet 10: **machine coding** (time plans, clarifying checklist, seams, skeleton,
  `java.time` and `BigDecimal` tables, concurrency patterns, rubric, review checklist, viva). Validator: 2212 Java
  blocks compile, 447 programs match their output.
- **Phase 4, build 4 (Phase 4 complete):** the **AI-Assisted & Code Reading** track, 12/12. App: a repo viewer on
  practice-repo pages (Starter / Solution, file tree, highlighted files, "Download .zip" via JSZip) and hidden
  hint/solution blocks in topic Markdown. Validator: compiles each repo's `starter/` and `solution/` with `javac`, runs
  their `TestMain`, and requires every solution test to pass and the starter to fail exactly the declared tests.
  Chapters ai-01–04 (how these rounds work and are graded, reading unfamiliar code fast, working with an AI assistant,
  a debugging method) and 8 practice repos (inventory service, booking service, log parser, LRU cache library, rate
  limiter, text search index, order matching engine, URL router), each with a planted bug, a feature stub and a slow
  path checked by a counter. Validator: 8 repos behave as declared, 2229 Java blocks compile, 460 programs match.
  Next: Phase 5 (JS/TS, React → Next.js).
- **DSA practice-repo packages:** every DSA page shows its Java package (`dsa.arrays`, `dsa.trees.bst`,
  `dsa.dp.onedim`...; DSA 00 drill groups get `dsa.fundamentals.logic`, `.patterns`, `.math`...; drills of other topics
  go in `<package>.warmup`), and every question shows its file (`dsa/arrays/TwoSum.java`) with a "Copy class stub"
  button. Data: `pkg` / `groupPkg` on topics and `cls` on all 972 DSA questions in the syllabus; the validator checks
  the names and catches class clashes.
- **Phase 5, build 1 (JavaScript & TypeScript track complete, 13/13):** validator support for JS/TS: ```` ```js ````
  blocks must parse, ```` ```js run ```` / ```` ```ts run ```` blocks run with Node and must match their
  ```` ```output ````, ```` ```ts ```` blocks are type-checked with `strict` (TypeScript pinned in `tools/package.json`;
  deliberate errors are marked `// @ts-expect-error`, so they stay real). Chapters js-01–13: scope, hoisting & TDZ;
  closures (once, memoize, curry, stale closures, memory); `this` and call/apply/bind; prototypes and classes (`myNew`,
  `myInstanceOf`, private fields, prototype pollution); coercion and the `==` algorithm; the event loop (browser and
  Node phases, an 8-level output-order ladder); promises and combinators (promise pool, retry, dedupe); async/await
  (AbortController, async iterators, error patterns); ES2015–ES2025 features (Set methods, Iterator helpers);
  debounce/throttle on a fake clock and event delegation on a small fake DOM; CORS (decision simulator, Spring Boot
  fixes, same-origin proxy) and the rendering pipeline (Core Web Vitals); polyfills (map/reduce/flat, call/apply/bind,
  Promise.all/allSettled/race/any, a `MyPromise`, deep clone vs `structuredClone`, EventEmitter); TypeScript
  (narrowing, generics, utility types re-implemented and proved equal, TS 6/7 and Node type stripping). ~19,400 lines,
  254 flashcards, 130 quizzes; validator: 388 JS + 52 TS blocks checked, 355 JS/TS programs match their output.
  Next: React → Next.js.
- **Phase 5, build 2 (React → Next.js track complete, 13/13; Phase 5 complete):** validator: ```` ```tsx ```` blocks
  type-check against the installed React 19.3 and Next.js 16.5 types (so Next 16 API mistakes such as un-awaited
  `params` or single-argument `revalidateTag` fail), ```` ```tsx run ```` / ```` ```jsx run ```` blocks are compiled and
  run, and `run dom` runs them in a jsdom window with React DOM and React Testing Library (render counts, effect order,
  user events are real output). Chapters react-01–13: reconciliation and keys (with a toy diff), hooks deep dive
  (toy `useState`, effect/cleanup order, `useSyncExternalStore`, `useEffectEvent`), custom hooks (13 interview
  favourites), performance and memoization (React Compiler 1.0 model), Suspense / lazy / error boundaries (real
  streaming SSR chunks), state management (Context, Redux Toolkit, Zustand, TanStack Query with render counts),
  testing with RTL (test files also run in real Vitest while writing), React 19 → 19.3 (Actions, `use()`, Activity,
  `<ViewTransition>`, Fragment refs, `browser()`), App Router, Server vs Client Components (real hydration-mismatch
  demos), SSR/SSG/ISR and Partial Prerendering (`prerender` → `resume`), Server Actions (security model, round-trip
  model) and Next.js 16 → 16.5 (Cache Components, `cacheLife`, `updateTag`, `proxy.ts`, upgrade checklist).
  ~20,250 lines, 252 flashcards, 130 quizzes; validator: 319 TSX + 97 TS + 400 JS blocks checked, 569 JS/TS/React
  programs match their output. Next: Misc, Behavioral.
- **Misc build (Misc track complete, 10/10):** validator: new `tools/config-check.mjs` checks ```` ```json ```` /
  ```` ```jsonc ```` (must parse), ```` ```yaml ```` (must parse; Kubernetes manifests must use current apiVersions,
  matching selectors and labels, containers with name + image, string ConfigMap values; Compose files must have no
  obsolete `version:` key and valid `depends_on`), ```` ```dockerfile ```` (known instructions, FROM first, JSON exec
  form, `COPY --from` stages) and ```` ```bash ```` (`bash -n`). Chapters misc-01–10, current to Dec 2026 (Kafka 4.4,
  Redis 8.12, Kubernetes 1.37, Docker Engine 29, TLS 200-day certificates, PQ key exchange): Kafka I (KRaft, segment
  log + sparse index, murmur2 partitioner matching the real client, assignors, offset commit timing) and II (ordering,
  acks/ISR/ELR, idempotent producer, transactions and LSO, eager vs cooperative vs KIP-848, share groups); AWS I (EC2
  credits, S3 + a SigV4 signature matching the AWS docs example, RDS/Aurora quorum, DynamoDB capacity maths and
  single-table design) and II (SQS visibility/DLQ/FIFO, SNS/EventBridge, Lambda + SnapStart, an IAM policy evaluator
  with SCP/RCP, VPC CIDR maths, SG vs NACL); Redis (RESP parser, skiplist leaderboard, rate limiters, cluster hash
  slots with the real CRC16, locks + fencing tokens); Docker (namespaces/cgroups, layers and digests, a production
  Spring Boot Dockerfile, JVM in containers, real SIGTERM/SIGKILL exit codes, Compose dev stack); Kubernetes
  (reconcile loop, rolling update and HPA maths, a full Spring Boot manifest set, probes, QoS, Gateway API, debugging);
  Networking I (TCP state machine, congestion window, TIME_WAIT, TLS 1.3 handshake, HKDF matching RFC 5869,
  certificates) and II (HTTP/1.1 vs 2 vs 3, HPACK matching RFC 7541, QUIC, DNS wire format, "typing a URL");
  OS (scheduling, Banker's algorithm, paging + TLB, page replacement and Belady's anomaly, epoll/io_uring).
  ~14,000 lines, 193 flashcards, 100 quizzes, 46 runnable Java models.
- **Behavioral build (Behavioral track complete, 6/6; every track is now built):** beh-01–06, all examples from one
  invented persona and a shared 10-story bank: the STAR method (how interviewers take notes and score, time budget,
  six bad → improved rewrites, follow-up ladders, failure/weakness/conflict), Amazon's 16 Leadership Principles (SDE II
  loop, what is official vs candidate lore, every LP with probes and red flags, seven full model answers, LP tensions,
  coverage matrix, traps), Googleyness & general behavioral (G&L signals, the reported 2026 pilot, a framework for
  hypotheticals, Meta/Microsoft/Atlassian/Uber/Indian product companies, a 14-question bank, questions to ask), the
  story bank (mining prompts, card template, ten filled cards, LP and question-family matrices, angle shifting,
  30 s / 2 min / 5 min versions, rehearsal plan), project deep dive ("tell me about yourself", a Kafka + outbox
  project sheet, a 7-level drill-down transcript) and resume, referrals & offers (bullet rewrites, ATS facts, a sample
  resume, referral templates, notice periods, CTC and RSU/ESOP maths with a worked two-offer comparison, negotiation
  scripts, India's new labour codes). Plus a behavioral cheat sheet. ~7,400 lines, 119 flashcards, 60 quizzes.
- **Phase 6, build 1 (AI engineering started):** a dated AI facts sheet (`docs/ai-facts.md`: 98 facts, CONFIRMED vs
  UNCERTAIN, one source each; it corrected several planning assumptions, e.g. the current MCP revision is 2026-07-28,
  Spring AI 2.1 is current, and Anthropic's API version 2026-10-21 removed temperature/top_p/top_k); syllabus entries for
  three new tracks (AI Engineering 23 chapters, GenAI System Design 14, ML Fundamentals 9) plus mc-f11–f14, ai-05/06,
  ai-p09–p11 and beh-07, roadmap Phase 6 (weeks 29–36); validator Python support (```python blocks parse,
  ```python run blocks run stdlib-only under two hash seeds and are diffed against their output); ai-01's company
  table refreshed (official vs reported); and AI Engineering chapters 1–8: how LLMs work (toy BPE, bigram generation,
  attention with a causal mask, KV-cache sizing), model behaviour (sampling, non-determinism, stop reasons, reasoning
  effort, multimodal), choosing a model (cost/latency maths, cascades, self-host break-even, a mini eval harness),
  embeddings (hashing embedder vs learned vectors, Matryoshka truncation, quantisation, kNN), LLM APIs (SSE parser,
  structured output with retries, backoff with jitter, cost from usage, stream watchdog), prompt engineering
  (templates with escaping, a prompt registry with canaries, prompt A/B on a labelled set), context engineering
  (budget allocator, lost in the middle, prompt-cache maths, agent compaction) and vector search (brute force, toy HNSW,
  IVF, PQ, filtering, pgvector 1.0). ~10,500 lines, 59 runnable demos, 154 flashcards, 80 quizzes.
- **Phase 6, build 2 (RAG, tools, agents, evals, security):** the facts sheet grew to 211 facts (new sections K–Q:
  RAG, tool calling, agents and memory, MCP/A2A/Agent Skills in depth, evals, AI security, guardrails and regulation;
  e.g. forced `tool_choice` is rejected on the newest Claude models, A2A v1.0 renamed its methods and states, OpenAI's
  Evals API was shut down, and the EU Digital Omnibus moved the AI Act's high-risk dates), and AI Engineering chapters
  9–18: RAG ingestion (cleaning and dedupe, fixed/recursive/heading-aware/semantic chunkers, contextual-retrieval cost,
  an incremental indexer, an idempotent ingestion worker), RAG retrieval (BM25, RRF vs score fusion, reranking, query
  rewriting and multi-hop decomposition, permission filtering, a citation verifier), tool calling (the loop, argument
  validation with self-correction, parallel calls, tool-definition overhead, a tool-selection eval), agents (workflow
  patterns, a budgeted agent loop, plan-then-execute, approval policies, cost growth per step), MCP/A2A/Agent Skills
  (a toy 2026-07-28 MCP server and client, stdio framing, description pinning against rug pulls, OAuth audience checks,
  an A2A task state machine, a progressive-disclosure skill loader), agent memory (scored long-term memory with
  supersession, checkpoint/crash/resume with exactly-once payments, an outbox, approval waits), evals (Recall@k, MRR,
  nDCG, faithfulness, judge calibration with Cohen's kappa, Wilson intervals; trajectory grading, pass@k vs pass^k,
  A/B z-tests, per-slice CI gates), AI security (indirect injection, exfiltration-safe output sanitising, a tool
  gateway, the dual-LLM pattern, taint tracking, denial-of-wallet guards) and guardrails (fail open vs closed,
  moderation thresholds, reversible PII redaction with Luhn, grounding checks, counterfactual bias tests). RAG and
  evals chapters carry stdlib Python versions of the key demos. Quiz answers are spread across option positions.
  ~13,600 lines, 72 Java + 8 Python runnable demos, 191 flashcards, 100 quizzes.
- **Phase 6, build 3 (AI machine coding, coding agents):** the facts sheet grew to 254 facts (new section R: coding
  agents and AI-assisted development; e.g. Claude Code now reads AGENTS.md when there is no CLAUDE.md, Cursor was
  renamed Grok Build, GitHub's coding agent is now "Copilot cloud agent", METR says its 2025 "19% slower" result no
  longer reflects current tools, curl ended its bug bounty, QEMU relaxed its ban on AI-written code). Four AI live
  feature problems for the Machine Coding track, each four levels against a scripted fake model: **LLM client**
  (typed errors, retries with backoff and `retry-after` under one deadline, a per-user daily token budget with
  reserve/settle/release, fallback model with per-model cost, a response cache with single-flight, a circuit breaker
  follow-up), **mini RAG pipeline** (chunking with overlap, a hashing embedder, cosine top-k, citation validation,
  permission filtering before top-k, copy-on-write snapshots, an RRF follow-up), **agent tool runner** (a schema'd
  tool registry, argument validation with lossless coercion, the agent loop with step budget and repeat detection,
  human approval bound to the typed arguments with expiry, an audit log) and **conversation memory** (ownership
  checks, atomic turns, trimming to a token budget, incremental summaries, per-user long-term notes with expiry,
  forget and delete-all, notes treated as data). AI-Assisted chapters **ai-05 Working with coding agents** (context
  files, spec → plan → implement → verify, reviewing agent PRs, permissions and sandboxes, a fake-agent verifier, a
  PR triage helper, a permission-rule evaluator) and **ai-06 Spot the AI bug** (40 mixed review drills across nine
  bug families, each reproduced in a scratch harness; new format in CONTENT_FORMAT 3e with `diff` fences).
  ~13,500 lines, 24 runnable demos, 78 flashcards, 49 quizzes.
- **Phase 6, build 4 (GenAI System Design):** the facts sheet grew to 368 facts (new sections S, serving and cost
  numbers, and T, domain facts for the designs; e.g. OpenAI renamed Priority processing to Fast mode and is winding
  down Flex, Anthropic no longer sells Priority Tier, Envoy AI Gateway is now Agent Router, NVIDIA headline FLOPS are
  sparse, AWS H100 on-demand is ~$6.88/GPU-hour, OpenAI's deep-research API models were shut down, Claude images cost
  28 px patches, RBI's KYC Directions, 2025 replaced the 2016 Master Direction). The whole GenAI System Design track:
  **gsd-01 framework** (how a GenAI round differs from classic HLD, the five questions, a reference architecture, the
  degradation ladder, a 45-minute plan, a worked meeting-notes design; demos for unit economics, a degradation ladder
  with a provider-level circuit breaker and fail-closed moderation, a five-question release gate) and **gsd-02
  estimation** (token anatomy, quadratic history growth vs trimming and caching, rate limits and open streams, weights
  and KV-cache memory, bandwidth-bound decode, prefill FLOPs, batch vs per-user speed, GPU counts, self-hosted cost
  vs utilisation, a 50-lakh-DAU worked example), then 12 designs in the HLD 11-section template with token/cost
  estimates and quality + safety deep dives: chat service (resumable SSE streams, admission control), knowledge
  assistant (nested-group ACLs with a late re-check, window of exposure), support agent (a policy engine with
  idempotent refunds, handoff packets), code review bot (a unified-diff parser, comment filtering, completion debounce),
  LLM gateway (token quotas with reserve/settle, routing with breakers and retry-after, cache scoping), semantic search
  (Hinglish query parsing, BM25 + vectors + RRF with nDCG), recommendations (multi-source candidates, MMR, ranker
  calibration), eval platform (paired and clustered standard errors, hash assignment with SRM checks, CUPED),
  content moderation (dHash/aHash, cascade economics), document extraction (BigDecimal invoice validation, field-level
  evals, Aadhaar masking), voice agent (a seeded latency Monte Carlo, barge-in on a manual clock) and research
  assistant (budgeted parallel sub-agents, a citation verifier). ~14,700 lines, 35 runnable demos, 176 flashcards,
  116 quizzes.
- **Phase 6, build 5 (AI Engineering complete, AI classics, Python repos):** the facts sheet grew to 471 facts (new
  sections U, LLMOps / streaming UX / the Java AI stack, and V, fine-tuning / distillation / self-hosted inference;
  e.g. OpenAI shut down self-serve fine-tuning on 15 Dec 2026, no Claude model can be fine-tuned, Spring AI 2.1
  deprecated `ChatMemory` for session memory, OTel GenAI renamed its token metrics, Hugging Face TGI is archived, and
  the LangChain4j docs describe an API newer than the 1.25.0 jar). AI Engineering chapters 19–23: **LLMOps** (a span
  tracer with per-span cost, cost rollups and budgets, a prompt registry with labels and rollback, an app-level
  fallback chain with breakers, cache-key design and a semantic cache's false hits), **latency and streaming UX**
  (TTFT/TPOT percentiles, a RAG latency budget, a UTF-8-safe browser SSE reader, partial-markdown and partial-JSON
  repair, a React `useChatStream` hook with stop/retry and upstream cancel, frame-batched renders), **the Java AI
  stack** (advisor chains, an AiServices-style proxy, tool discovery by reflection; Spring AI 2.x vs LangChain4j
  checked against the released jars), **fine-tuning vs RAG vs prompting** (LoRA merge maths, distillation loss, GRPO
  advantages, a synthetic-data pipeline, a forgetting gate, a cost break-even) and **inference and serving**
  (roofline, a paged KV allocator, prefix-cache hash chains, continuous batching, int8/int4 quantisation error,
  speculative decoding checked against the target distribution). Four AI-flavoured DSA classics, **beh-07 AI-era
  questions** (new story S11), three **Python practice repos** (ports of the log parser, LRU cache and rate limiter;
  the validator now runs Python repos), and two cheat sheets: AI engineering and GenAI system design. ~10,400 lines,
  34 runnable demos, 140 flashcards, 78 quizzes.
- **Phase 6, build 6 (ML Fundamentals; Phase 6 complete):** the facts sheet grew to 515 facts (new section W: the
  Python data stack measured on the pinned NumPy 2.5.5 / pandas 3.1.2, Java ML libraries, paper citations, ML tooling
  and ML-engineer interview formats; e.g. pandas 3 prints strings as `str`, Copy-on-Write is always on and chained
  assignment never writes, datetimes parse to `datetime64[us]`, Tecton is part of Databricks). The validator runs
  ```` ```python run venv ```` blocks with a pinned, git-ignored venv (`tools/requirements-ml.txt`). ML Fundamentals
  chapters 1–9: **ML basics** (polynomial fits by degree, k-fold CV, ridge/lasso, early stopping, two leakage demos),
  **metrics** (cost-based thresholds, AUC by trapezoid and by pair counting, AP at 1% prevalence, calibration and ECE,
  regression and ranking metrics), **classic models** (linear and logistic regression, kNN, Naive Bayes, a tree
  builder, bagging, gradient boosting, k-means++, PCA by power iteration), **neural nets** (backprop by hand, an XOR
  MLP with a gradient check, optimizers, init, normalization, dropout), **transformers** (attention with numbers,
  softmax saturation, RoPE, a hand-set tiny decoder, parameter and FLOP counts, online softmax for FlashAttention,
  MoE), **recommendation** (item-item CF with shrinkage, matrix factorization, BPR, two-tower with logQ, ranking
  losses, IPW), **A/B testing statistics** (exact permutation test, z and Welch tests, sample size checked by
  simulation, peeking vs Pocock vs mSPRT, BH, delta method), **ML system design** (label delay, point-in-time joins,
  skew checks, PSI/KL drift, downsampling correction, a fraud design) and **Python for Java developers** (Python vs
  Java side by side, NumPy broadcasting and NumPy 2 changes, pandas 3 with Copy-on-Write, an end-to-end logistic
  regression). ~12,500 lines, 69 Java + 25 Python runnable demos, 174 flashcards, 90 quizzes.
- **Quiz rebalance:** the app does not shuffle options, and older chapters had 53% of correct answers on option 2
  (73–77% in HLD, LLD and Spring). 929 answers in 227 files were moved to other positions (only the option order
  changed), giving 25% per position with no file above 33%; the checker now warns if a file drifts back.
