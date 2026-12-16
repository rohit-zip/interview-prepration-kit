# AI facts sheet

Current as of 2026-12-16. Refresh roughly every 6 months; diff against this file.

How to use this sheet: writers treat it as the source of truth over their own memory. Cite facts by id (e.g. "per D2").
**CONFIRMED** = read on a primary/official source (vendor docs, blog, spec, paper, package registry) or an on-the-record
statement in a reputable outlet. **UNCERTAIN** = only secondary sources, forums or prep sites, or conflicting reports.
Rows marked *volatile* (model names, prices, limits, versions) go in a dated "current as of" `note` box, never in the
main text. Every fact below was checked on 2026-12-16 (F12, F13 and the C1/F11/G1 spot-checks by the lead, same day).

## A. Interview formats

| # | Fact | Status | Source | Checked |
|---|---|---|---|---|
| A1 | Amazon's own post (22 Jan 2026) says its reworked software-engineer technical assessment "allows candidates to work with an interactive AI assistant on a real coding platform". The same post says 87% of candidates found the coding questions relevant to the target role. | CONFIRMED | https://www.aboutamazon.com/news/workplace/artificial-intelligence-resume-jobs-hiring-amazon | 2026-12-16 |
| A2 | The 22 Jan 2026 post says nothing about outside AI tools. The ban on outside AI comes from Amazon's internal interview guidelines, which Business Insider reported in Feb 2025: generative AI is banned during interviews, candidates caught using it are disqualified, and talking about how you used AI in past work is allowed. Whether those rules still apply in Dec 2026 is unverified. | UNCERTAIN | https://www.itpro.com/business/careers-and-training/amazon-bans-ai-tools-during-job-interviews | 2026-12-16 |
| A3 | Details of the Amazon OA AI task (debug an existing repo until the tests pass, alongside one DSA question; the assistant explains code but reportedly will not write the fix; proctored, copy-paste blocked) come only from candidate reports and prep sites. The reports disagree on timing, and the format varies by country and level. | UNCERTAIN | https://www.1point3acres.com/interview/post/8279707 | 2026-12-16 |
| A4 | Google is piloting a code-comprehension round in which candidates may use Gemini to read, debug and optimise an existing codebase. The pilot started in H2 2026 for select junior and mid-level roles on select US teams, with expansion planned if it works. Brian Ong, VP of recruiting, on the record: "We're always evolving our interview processes to ensure we're recruiting and hiring the best talent." The story came from an internal document reported by Business Insider in May 2026. | CONFIRMED | https://www.entrepreneur.com/business-news/google-is-testing-a-new-rule-transform-job-interviews | 2026-12-16 |
| A5 | The same report: Google's "Googleyness and Leadership" round adds a technical design conversation about the candidate's past work, and one early-career technical interview becomes an open-ended engineering problem session. | CONFIRMED | https://www.entrepreneur.com/business-news/google-is-testing-a-new-rule-transform-job-interviews | 2026-12-16 |
| A6 | Sundar Pichai said in June 2025 (Lex Fridman podcast) that Google will "introduce at least one round of in-person interviews for people, just to make sure the fundamentals are there". | CONFIRMED | https://www.axios.com/2025/08/12/in-person-job-interview-artificial-intelligence | 2026-12-16 |
| A7 | "AI is still banned in Google's other rounds": no source we read states this explicitly. It is likely but unconfirmed. | UNCERTAIN | (no primary source found) | 2026-12-16 |
| A8 | Meta confirmed on the record (July 2025) that it is testing a coding interview in which candidates have an AI assistant. Spokesperson: "We're obviously focused on using AI to help engineers with their day-to-day work". Reported by 404 Media and TechRadar. | CONFIRMED | https://www.techradar.com/pro/meta-is-going-to-let-candidates-use-ai-in-job-interviews | 2026-12-16 |
| A9 | Meta round details: piloted from Oct 2025; 60 min in CoderPad with a file explorer, an editor and an AI chat panel (the AI cannot edit files directly); one extended multi-part problem in a multi-file repo; replaces one of the two onsite coding rounds; the other coding round has no AI. Sources disagree on the menu of models. All of this comes from prep sites and a CoderPad vendor blog, not from Meta. | UNCERTAIN | https://www.hellointerview.com/blog/meta-ai-enabled-coding | 2026-12-16 |
| A10 | "Candidates are expected to use the assistant" is contested. Some guides quote Meta prep material saying AI use is optional and that candidates can pass without it; others say good AI use is effectively graded. "Java is among the languages" was not found in any source we read. | UNCERTAIN | https://algo.monster/ai-coding-interview/meta | 2026-12-16 |
| A11 | Canva (blog, 11 Jun 2025, Simon Newton): "now expect[s] Backend, Machine Learning and Frontend engineering candidates to use AI tools" (Copilot, Cursor, Claude) in a new "AI-Assisted Coding" interview that replaces the CS Fundamentals screen. | CONFIRMED | https://canva.dev/blog/engineering/yes-you-can-use-ai-in-our-interviews | 2026-12-16 |
| A12 | Shopify allows and encourages AI copilots in coding interviews (pair programming with your own editor and AI tools). The source is Farhan Thawar's podcast remarks (Pragmatic Engineer, 2025) as summarised by third parties, plus candidate reports. We read no Shopify document. | UNCERTAIN | https://newsletter.pragmaticengineer.com/p/how-ai-is-changing-software-engineering | 2026-12-16 |
| A13 | Anthropic's candidate AI guidance depends on the stage. Applications: "create your first draft yourself, then use Claude to refine it". Take-homes: "Complete these without Claude unless we indicate otherwise". Live interviews: "no AI assistance unless we indicate otherwise". | CONFIRMED | https://www.anthropic.com/candidate-ai-guidance | 2026-12-16 |
| A14 | "How do you use AI in your work?" being a common interview question is prep-site lore. Indirect support: Amazon's reported guidelines (A2) explicitly let candidates discuss their past AI use. | UNCERTAIN | https://www.itpro.com/business/careers-and-training/amazon-bans-ai-tools-during-job-interviews | 2026-12-16 |
| A15 | LinkedIn's India country manager (Kumaresh Pattabiraman, 22 Aug 2026) said AI engineering roles in India rose 51% over the past year. Separate coverage of LinkedIn "Jobs on the Rise 2026" names AI Engineer the fastest-growing role in Bengaluru and Hyderabad (city lists only; we did not see the national ranking). | CONFIRMED (51%); UNCERTAIN (rankings) | https://www.businesstoday.in/india-at-100/story/ai-jobs-rise-51-in-india-but-75-of-job-skills-could-change-by-2030-linkedin-india-head-550758-2026-08-22 | 2026-12-16 |

Teach it as: "AI-assisted rounds are now official at Amazon (OA) and in a Google pilot; Meta's round is widely reported."
Put the per-company table in a dated `note` box and phrase A3/A9/A10 details as "candidates report".

## B. How LLMs work

| # | Fact | Status | Source | Checked |
|---|---|---|---|---|
| B1 | tiktoken is OpenAI's BPE tokenizer library. The model map sends gpt-4o, gpt-4.1, gpt-4.5, o1/o3/o4-mini and gpt-5 to `o200k_base`, older GPT-4/3.5 to `cl100k_base`, and gpt-oss to `o200k_harmony`. The GPT-6 family is not in tiktoken's map. | CONFIRMED | https://github.com/openai/tiktoken/blob/main/tiktoken/model.py | 2026-12-16 |
| B2 | Vocabulary sizes from the published `config.json` files (*volatile*): gpt-oss-120b 201,088; Gemma 4 31B 262,144; Qwen4-35B-A3B 248,320. | CONFIRMED | https://huggingface.co/openai/gpt-oss-120b/blob/main/config.json | 2026-12-16 |
| B3 | Llama 3 (18 Apr 2024): "a tokenizer with a vocabulary of 128K tokens", "up to 15% fewer tokens compared to Llama 2"; uses grouped-query attention (GQA). | CONFIRMED | https://ai.meta.com/blog/meta-llama-3/ | 2026-12-16 |
| B4 | Gemma tokenizers are SentencePiece-based (stated for Gemma 3 in its tech report; not re-read for Gemma 4). | UNCERTAIN | https://arxiv.org/abs/2503.19786 | 2026-12-16 |
| B5 | Anthropic publishes no tokenizer library. To count, call `POST /v1/messages/count_tokens`. Docs: on the current tokenizer (introduced with Claude Opus 4.7), 1M tokens is about 555k English words or 2.5M Unicode characters; earlier models fit about 750k words in 1M tokens. | CONFIRMED | https://platform.claude.com/docs/en/about-claude/models/overview | 2026-12-16 |
| B6 | OpenAI's rule of thumb for English: 1 token is about 4 characters, about 3/4 of a word; 100 tokens are about 75 words. Other languages differ. | CONFIRMED | https://help.openai.com/en/articles/4936856-what-are-tokens-and-how-to-count-them | 2026-12-16 |
| B7 | Tokenizers are unfair across languages: the same translated text can differ "up to 15 times" in token length (Petrov et al., NeurIPS 2023). | CONFIRMED | https://arxiv.org/abs/2305.15425 | 2026-12-16 |
| B8 | Our own measurement (illustrative, one sentence, tiktoken 2026-12-16): English 17 words = 19 tokens (o200k) / 19 (cl100k); the same sentence in Devanagari Hindi = 24 / 82; in romanised Hinglish = 29 / 34. Newer vocabularies shrink the Devanagari penalty a lot. Romanised Hindi is not free either: its words are not in the vocabulary, so it splits too. | CONFIRMED (measured) | https://github.com/openai/tiktoken | 2026-12-16 |
| B9 | "Attention Is All You Need" (Vaswani et al., arXiv 1706.03762, 12 Jun 2017, NeurIPS 2017) introduced the Transformer as an encoder-decoder; GPT-style LLMs keep only the decoder stack with causal masking. | CONFIRMED (paper) | https://arxiv.org/abs/1706.03762 | 2026-12-16 |
| B10 | KV cache size: per token = 2 x num_layers x (num_heads x head_dim) x bytes_per_value; total = batch x seq_len x that. Example: Llama 2 7B, 4,096 tokens, FP16, batch 1 = about 2 GB. With GQA, use the number of KV heads, not query heads. | CONFIRMED | https://developer.nvidia.com/blog/mastering-llm-techniques-inference-optimization/ | 2026-12-16 |
| B11 | PagedAttention / vLLM (Kwon et al., arXiv 2309.06180, Sep 2023) manages KV cache in fixed-size blocks, like OS paging. Speculative decoding: Leviathan et al., arXiv 2211.17192. | CONFIRMED | https://arxiv.org/abs/2309.06180 | 2026-12-16 |
| B12 | OpenAI, "Why language models hallucinate" (5 Sep 2025; Kalai, Nachum, Vempala et al., arXiv 2509.04664): "standard training and evaluation procedures reward guessing over acknowledging uncertainty". The fix it proposes: penalise confident errors more than abstentions. | CONFIRMED | https://openai.com/index/why-language-models-hallucinate/ | 2026-12-16 |

Teach it as: concepts are stable (BPE, next-token prediction, KV cache maths). Vocabulary sizes and the Anthropic
words-per-token ratio go in a note box. Use B8 for the Hinglish/Devanagari point; the learner can re-run it with tiktoken.

## C. Model behaviour

| # | Fact | Status | Source | Checked |
|---|---|---|---|---|
| C1 | Anthropic API version `2026-10-21` removes `temperature`, `top_p` and `top_k`: sending any of them returns 400, even at the default. On `2023-06-01`, Claude 4.7 and later models accept only the default values. Without the parameters, sampling uses the defaults (temperature 1.0). Anthropic recommends prompting instead. | CONFIRMED | https://platform.claude.com/docs/en/api/migration-2026-10-21 | 2026-12-16 |
| C2 | Anthropic: "If you were using `temperature = 0` for determinism, note that it never guaranteed identical outputs on prior models." | CONFIRMED | https://platform.claude.com/docs/en/models/opus-5-5/migration-guide | 2026-12-16 |
| C3 | Anthropic thinking: current models use *adaptive* thinking, steered by `output_config.effort` (`low`, `medium`, `high`, `xhigh`, `max`; which levels are offered depends on the model). Default effort is `high`, except Opus 5.5 and Haiku 5.5 (`medium`). Manual extended thinking (`thinking: {type: "enabled", budget_tokens: N}`) is deprecated on Opus/Sonnet 4.6 and returns 400 on later models. `max_tokens` covers thinking plus text, and thinking is billed as output. | CONFIRMED | https://platform.claude.com/docs/en/build-with-claude/effort | 2026-12-16 |
| C4 | On Claude Opus 5.5, thinking cannot be disabled, and assistant prefill returns 400 (as on Sonnet 5). | CONFIRMED | https://platform.claude.com/docs/en/models/opus-5-5/migration-guide | 2026-12-16 |
| C5 | OpenAI Responses API: `temperature` ranges 0–2, default 1; `top_p` defaults to 1. "We generally recommend altering this or top_p but not both." | CONFIRMED | https://developers.openai.com/api/reference/resources/responses/methods/create | 2026-12-16 |
| C6 | OpenAI reasoning models (o-series, GPT-5 and later) reject non-default `temperature`/`top_p` ("Only the default (1) value is supported"), and may allow them when reasoning effort is `none`. Only forum and third-party reports say so; we found no current official page. | UNCERTAIN | https://community.openai.com/t/gpt-5-removed-parameters-logprob-top-p-temperature/1345768 | 2026-12-16 |
| C7 | OpenAI Chat Completions `seed` is marked **Deprecated** ("best effort", "Determinism is not guaranteed"); `system_fingerprint` is deprecated too. | CONFIRMED | https://developers.openai.com/api/reference/resources/chat/subresources/completions/methods/create | 2026-12-16 |
| C8 | OpenAI reasoning control: `reasoning.effort` (Responses) or `reasoning_effort` (Chat). Values depend on the model: `none`, `minimal`, `low`, `medium`, `high`, `xhigh`, `max`. gpt-6.3-astra supports `low`..`max`. | CONFIRMED | https://developers.openai.com/api/docs/guides/reasoning | 2026-12-16 |
| C9 | Thinking Machines, "Defeating Nondeterminism in LLM Inference" (10 Sep 2025, Horace He): the main cause is not "concurrency + floating point" but kernels that are not *batch-invariant*. Server load changes the batch size, and the batch size changes the numbers. In their test, 1,000 completions at temperature 0 gave 80 unique outputs by default and 1 with batch-invariant kernels. | CONFIRMED | https://thinkingmachines.ai/blog/defeating-nondeterminism-in-llm-inference/ | 2026-12-16 |
| C10 | Multimodal input: all current Claude models take text and image input, give text output, and read PDFs as `document` blocks (no audio input listed). Gemini 4 models take text, image, audio, video and documents (PDF, Office, OpenDocument). We did not verify OpenAI's per-model modality list. | CONFIRMED (Claude, Gemini) | https://ai.google.dev/gemini-api/docs/models | 2026-12-16 |

Teach it as: temperature/top-p/top-k as concepts (with the classic defaults), then a dated note: "Anthropic removed
them in API 2026-10-21; OpenAI reasoning models reportedly accept only defaults. Effort is the new knob." Never promise
determinism at temperature 0 (C2, C9).

## D. Choosing a model (volatile: every row goes in a dated note box)

| # | Fact | Status | Source | Checked |
|---|---|---|---|---|
| D1 | Anthropic lineup: `claude-fable-5-2` $8/$40 per MTok (input/output), `claude-opus-5-5` $4/$20, `claude-sonnet-5-5` $2/$10, `claude-haiku-5-5` $0.10/$0.50 (prompts up to 100K tokens; $0.50/$2.50 above). All have a 1M context window and 128K max output. Batch is 50% off. The Mythos models have limited availability. *volatile* | CONFIRMED | https://platform.claude.com/docs/en/about-claude/models/overview | 2026-12-16 |
| D2 | OpenAI lineup: `gpt-6.3-astra` (flagship) $8/$40, `gpt-6.2-sol` $2/$10, `gpt-6.1-terra` $1/$5, `gpt-6-luna` (most efficient) $0.10/$0.50. All: 1.05M context, 128K max output. Above 272K input tokens, "Long" rates apply (about 2x input; for Astra on the whole request). Batch is 50% off. *volatile* | CONFIRMED | https://developers.openai.com/api/docs/pricing | 2026-12-16 |
| D3 | Google lineup: `gemini-4-carbon` $4/$20 (strongest), `gemini-4-neon` $3/$15, `gemini-4-hydrogen` $1.50/$7.50 (has a free tier). 1M context, 64K/1M max output. `gemini-4-argon` is deprecated: from 15 Dec 2026, existing projects are routed to Carbon. Batch is 50% off. *volatile* | CONFIRMED | https://ai.google.dev/gemini-api/docs/pricing | 2026-12-16 |
| D4 | Open-weight families and licences (Hugging Face metadata): gpt-oss-20b/120b, Apache-2.0 (Aug 2025); Qwen4-35B-A3B, Apache-2.0 (3 Dec 2026; Qwen3, Apache-2.0); DeepSeek V4 Pro / V4.1 Flash, MIT; Gemma 4, Apache-2.0 (Mar 2026; Gemma 3 was under the Gemma terms); Mistral Large 4 (about 1T, A52B), licence "other"; Llama 4 (Apr 2025), Llama 4 Community License (HF "other"). No newer Llama weights appear on HF. *volatile* | CONFIRMED | https://huggingface.co/api/models/Qwen/Qwen4-35B-A3B | 2026-12-16 |
| D5 | Meta's 2026 models (e.g. "Muse Spark") and their licence terms appear only in secondary roundups. | UNCERTAIN | https://geotoolbox.ai/blog/best-open-source-llms | 2026-12-16 |
| D6 | "The Leaderboard Illusion" (Singh et al., arXiv 2504.20879, 29 Apr 2025) on Chatbot Arena/LMArena: undisclosed private testing and selective disclosure bias scores (Meta tested 27 private variants before Llama 4); Google and OpenAI got about 19.2% and 20.4% of all Arena data, against 29.7% for 83 open-weight models together. | CONFIRMED | https://arxiv.org/abs/2504.20879 | 2026-12-16 |
| D7 | OpenAI (23 Feb 2026) stopped reporting SWE-bench Verified: "at least 59.4% of the audited problems have flawed test cases that reject functionally correct submissions", and "all frontier models we tested were able to reproduce the original, human-written bug fix" (contamination). It recommends SWE-bench Pro. | CONFIRMED | https://openai.com/index/why-we-no-longer-evaluate-swe-bench-verified/ | 2026-12-16 |

Teach it as: the trade-off triangle (cost/latency/quality) and "evaluate on your own data" are stable. Use D6 and D7 as
the two worked examples of why benchmarks mislead. Prices are only for a worked cost calculation inside a note box.

## E. Embeddings

| # | Fact | Status | Source | Checked |
|---|---|---|---|---|
| E1 | OpenAI `text-embedding-3-small` (default 1536 dims) and `text-embedding-3-large` (3072): 8,192 max input tokens; the `dimensions` parameter shortens vectors (normalise again if you truncate by hand). "OpenAI embeddings have unit length, so you can compute cosine similarity with a dot product." | CONFIRMED | https://developers.openai.com/api/docs/guides/embeddings | 2026-12-16 |
| E2 | Google: `gemini-embedding-2` (first multimodal Gemini embedding: text, image, video, audio, docs) and `gemini-embedding-001` (text). Both default to 3072 dims, are trained with Matryoshka (MRL), and are best at 768/1536/3072 via `output_dimensionality`. embedding-2 normalises truncated outputs itself; with 001 you must normalise non-3072 sizes yourself. | CONFIRMED | https://ai.google.dev/gemini-api/docs/embeddings | 2026-12-16 |
| E3 | Cohere: `embed-v5.0-pro` and `embed-v5.0-fast` (256–2048 dims, default 2048) and `embed-v4.0` (256–1536, default 1536); 128K context; text, images and mixed (PDF) input; float/int8/binary outputs. The docs page does not say whether outputs are normalised. *volatile* | CONFIRMED | https://docs.cohere.com/docs/cohere-embed | 2026-12-16 |
| E4 | Voyage: `voyage-4-large`, `voyage-4`, `voyage-4-lite`, `voyage-code-4` (default 1024; 256/512/2048 also offered; 32K context), plus an open-weight `voyage-4-nano`. "Voyage AI embeddings are normalized to length 1." *volatile* | CONFIRMED | https://docs.voyageai.com/docs/embeddings | 2026-12-16 |
| E5 | Open embedding models: BGE-M3 (MIT; dense + sparse + multi-vector retrieval; inputs up to 8,192 tokens); Qwen3-Embedding 0.6B/4B/8B (Apache-2.0; 32K context; 1024/2560/4096 dims, MRL from 32 dims; 8B was #1 on MTEB multilingual on 5 Jun 2025 with 70.58); nomic-embed-text-v2-moe (Apache-2.0). | CONFIRMED | https://huggingface.co/Qwen/Qwen3-Embedding-8B | 2026-12-16 |
| E6 | Matryoshka Representation Learning (Kusupati et al., arXiv 2205.13147, 2022) is why prefixes of one embedding still work as smaller embeddings. | CONFIRMED | https://arxiv.org/abs/2205.13147 | 2026-12-16 |
| E7 | The usual public reference for comparing embedding models is the MTEB leaderboard (Hugging Face space `mteb/leaderboard`). | CONFIRMED | https://huggingface.co/spaces/mteb/leaderboard | 2026-12-16 |

Teach it as: cosine vs dot product is stable ("if vectors are unit length, they rank the same"). Model names, sizes and
dims go in a note box. Tell learners to check normalisation per model (E1, E2, E4 say yes; E3 is silent).

## F. LLM APIs

| # | Fact | Status | Source | Checked |
|---|---|---|---|---|
| F1 | Anthropic Messages API: `POST /v1/messages`. Required fields: `model`, `max_tokens`, `messages`. `system` is a **top-level** field (a string or text blocks), not a role. Message roles are `user` and `assistant` (plus mid-conversation `system` messages on recent models, F12). Content is a list of typed blocks (`text`, `image`, `document`, `tool_use`, `tool_result`, `thinking`, ...). | CONFIRMED | https://platform.claude.com/docs/en/api/messages/create | 2026-12-16 |
| F2 | `stop_reason` values: `end_turn`, `max_tokens`, `stop_sequence`, `tool_use`, `pause_turn` (send the response back to continue), `refusal`, `model_context_window_exceeded`. | CONFIRMED | https://platform.claude.com/docs/en/api/messages/create | 2026-12-16 |
| F3 | Streaming SSE order: `message_start` (Message with empty content) → for each block: `content_block_start`, any number of `content_block_delta` (`text_delta`, `input_json_delta` with `partial_json`, ...), `content_block_stop` → one or more `message_delta` (top-level changes; `usage` counts are **cumulative**) → `message_stop`. `ping` events can appear anywhere, and `event: error` can arrive mid-stream. | CONFIRMED | https://platform.claude.com/docs/en/build-with-claude/streaming | 2026-12-16 |
| F4 | Anthropic error codes: 400 `invalid_request_error`, 401 `authentication_error`, 402 `billing_error`, 403 `permission_error`, 404 `not_found_error`, 409 `conflict_error`, 413 `request_too_large`, 429 `rate_limit_error`, 500 `api_error`, 504 `timeout_error`, 529 `overloaded_error`. The body is `{type:"error", error:{type, message}, request_id}`. Do not retry a 500 if `x-should-retry: false`. | CONFIRMED | https://platform.claude.com/docs/en/api/errors | 2026-12-16 |
| F5 | Anthropic rate limits: RPM, ITPM and OTPM per model class, enforced with a token bucket (continuous refill). A 429 may carry `retry-after` (seconds), but the spend-cap 429 never does. Headers: `anthropic-ratelimit-{requests,tokens,input-tokens,output-tokens}-{limit,remaining,reset}` (reset in RFC 3339). ITPM counts only uncached input. | CONFIRMED | https://platform.claude.com/docs/en/api/rate-limits | 2026-12-16 |
| F6 | Token counting: `POST /v1/messages/count_tokens` takes the same inputs as a message (system, tools, images, PDFs) and returns `input_tokens`. | CONFIRMED | https://platform.claude.com/docs/en/build-with-claude/token-counting | 2026-12-16 |
| F7 | Anthropic `usage` has `input_tokens`, `output_tokens`, `cache_creation_input_tokens` and `cache_read_input_tokens`. Total input = cache_read + cache_creation + input_tokens (`input_tokens` is only the part after the last breakpoint). OpenAI `usage` has `input_tokens_details.cached_tokens`, `cache_write_tokens` and `output_tokens_details.reasoning_tokens`. | CONFIRMED | https://platform.claude.com/docs/en/build-with-claude/prompt-caching | 2026-12-16 |
| F8 | Structured outputs. Anthropic (stable): `output_config.format = {type: "json_schema", schema}` (a subset of JSON Schema), plus "strict tool use" (`strict: true` on a tool). OpenAI: Structured Outputs via `text.format` (Responses) or `response_format` (Chat) with `type: "json_schema"` and `strict: true`. Older JSON mode guarantees valid JSON but not schema adherence. | CONFIRMED | https://platform.claude.com/docs/en/build-with-claude/structured-outputs | 2026-12-16 |
| F9 | OpenAI: "While Chat Completions remains supported, Responses is recommended for all new projects." The Assistants API was sunset on 26 Aug 2026. Some GPT-6 models support function calling only on Responses. | CONFIRMED | https://developers.openai.com/api/docs/guides/migrate-to-responses | 2026-12-16 |
| F10 | Batch APIs. Anthropic Message Batches: 50% off; up to 100,000 requests or 256 MB per batch; most finish within 1 h; a batch expires at 24 h; results are kept 29 days. OpenAI Batch: 50% off. Gemini Batch: 50% off. | CONFIRMED | https://platform.claude.com/docs/en/build-with-claude/batch-processing | 2026-12-16 |
| F11 | Anthropic API versions: the `anthropic-version` header moves from `2023-06-01` to `2026-10-21` (C1). New SDK majors (Java `anthropic-java` 3.0.0, Python 2.0.0, TS 1.0.0) use it and send the key as `Authorization: Bearer <key>` instead of `X-Api-Key`; the API accepts either header. | CONFIRMED | https://platform.claude.com/docs/en/api/migration-2026-10-21 | 2026-12-16 |
| F12 | Mid-conversation system messages (stable): on recent models (Opus 4.8 and later, the 5.x family) you can append a message with `role: "system"` to `messages` at the point where a new instruction starts to apply, instead of editing the top-level `system` field, so the cached prefix before it stays valid. The top-level `system` field still exists. | CONFIRMED | https://platform.claude.com/docs/en/build-with-claude/mid-conversation-system-messages | 2026-12-16 |
| F13 | Message threads (beta, header `message-threads-2026-08-12`): the first request sends the full conversation with `"thread": {"type": "create"}`; later turns send only the new messages plus `previous_message_id`. The server keeps the thread in memory, best-effort: plan for 5 minutes after the last stored response, at most 1 hour. A missing thread returns 404 `thread_not_found` and you replay the full conversation, so **the application stays the source of truth** and must keep its own copy. Pricing and rate limits are unchanged; prompt caching is still your choice. Not supported in batches or token counting. | CONFIRMED | https://platform.claude.com/docs/en/build-with-claude/message-threads | 2026-12-16 |

Teach it as: the stateless model (each request carries the conversation; the app owns history) is still the right
mental model: F13 threads are a beta latency optimisation with replay, not server-side memory you can rely on.
Request/response shape, SSE event order, retry-on-429/529/5xx with backoff plus `retry-after`, and cost
maths are stable. Put the header names and API version in code, and the prices in a note box.

## G. Prompt and context engineering

| # | Fact | Status | Source | Checked |
|---|---|---|---|---|
| G1 | Anthropic prompt caching: `cache_control: {type: "ephemeral"}` with `ttl` `"5m"` (default) or `"1h"`; or automatic caching with one top-level `cache_control`. Up to 4 breakpoints and a 20-block lookback. Pricing: writes 1.25x base input (5m) or 2x (1h); reads 0.1x by default (0.05x on Opus 5.5/Sonnet 5.5, 0.025x on Fable 5.1/5.2). In one request, 1h entries must come before 5m entries. *multipliers volatile* | CONFIRMED | https://platform.claude.com/docs/en/build-with-claude/prompt-caching | 2026-12-16 |
| G2 | Anthropic minimum cacheable length: 512 tokens (Opus 5.5, Sonnet 5.5, Haiku 5.5, Fable 5.x, Opus 5); 1,024 (Opus 4.8, Sonnet 5, Sonnet 4.6); 2,048 (Opus 4.7); 4,096 (Opus 4.6, Opus 4.5, Haiku 4.5). A shorter prompt is silently not cached (both cache usage fields are 0). *volatile* | CONFIRMED | https://platform.claude.com/docs/en/build-with-claude/prompt-caching | 2026-12-16 |
| G3 | OpenAI prompt caching. GPT-5.6 and later: minimum 1,024 tokens; implicit or explicit breakpoints; lifetime `"30m"` (default) or `"12h"` (Responses only); writes cost 1.25x (30m) or 2.5x (12h); cached input on gpt-6.3-astra is $0.40 against $8 (0.05x). Earlier models: automatic caching with no write charge; `prompt_cache_retention` `in_memory` (about 5–10 min idle, up to 1 h) or `24h`. *volatile* | CONFIRMED | https://developers.openai.com/api/docs/guides/prompt-caching | 2026-12-16 |
| G4 | Gemini caching: implicit caching is on by default for Gemini 2.5 and newer. Gemini 4 supports implicit caching only, with a 4,096-token minimum and a 95% discount (0.05x); explicit caching exists for older models. From 12 Jan 2027, Gemini 4 cache writes cost 1.25x, with a minimum 5-minute TTL. *volatile* | CONFIRMED | https://ai.google.dev/gemini-api/docs/caching | 2026-12-16 |
| G5 | "Lost in the Middle" (Liu et al., arXiv 2307.03172, Jul 2023; TACL 2024): models use information best when it sits at the start or end of a long context, and worst in the middle. | CONFIRMED | https://aclanthology.org/2024.tacl-1.9/ | 2026-12-16 |
| G6 | Chroma, "Context Rot: How Increasing Input Tokens Impacts LLM Performance" (14 Jul 2025; Hong, Troynikov, Huber; 18 LLMs): "models do not use their context uniformly; instead, their performance grows increasingly unreliable as input length grows." | CONFIRMED | https://www.trychroma.com/research/context-rot | 2026-12-16 |
| G7 | "Context engineering" was popularised in June 2025 by Tobi Lütke ("the art of providing all the context for the task to be plausibly solvable by the LLM") and amplified by Andrej Karpathy (Simon Willison's write-up, 27 Jun 2025). Exact tweet dates were not checked. | CONFIRMED (origin); UNCERTAIN (dates) | https://simonwillison.net/2025/Jun/27/context-engineering/ | 2026-12-16 |
| G8 | Anthropic Engineering, "Effective context engineering for AI agents" (29 Sep 2025): context is a finite "attention budget". The post recommends compaction, structured note-taking (e.g. NOTES.md), sub-agent architectures, and just-in-time retrieval via lightweight references. | CONFIRMED | https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents | 2026-12-16 |

Teach it as: "stable prefix first, changing suffix last" and "cache read is cheap, cache write costs extra" are stable
rules. Exact multipliers, TTLs and minimums go in a per-vendor note box. G5 and G6 are why "1M context" does not mean
"put everything in".

## H. Vector search

| # | Fact | Status | Source | Checked |
|---|---|---|---|---|
| H1 | HNSW: Malkov and Yashunin, "Efficient and robust approximate nearest neighbor search using Hierarchical Navigable Small World graphs", arXiv 1603.09320 (30 Mar 2016), later in IEEE TPAMI. | CONFIRMED (arXiv); UNCERTAIN (journal year, see Corrections) | https://arxiv.org/abs/1603.09320 | 2026-12-16 |
| H2 | HNSW parameters (hnswlib): `M` = bi-directional links per node (sensible range 2–100; about M x 8–10 bytes of memory per element; high-dim data wants roughly 48–64); `ef_construction` = candidate list size at build time (index quality against build time); `ef` = candidate list size at query time (must be >= k; recall against latency). | CONFIRMED | https://github.com/nmslib/hnswlib/blob/master/ALGO_PARAMS.md | 2026-12-16 |
| H3 | Product quantization: Jégou, Douze, Schmid, "Product Quantization for Nearest Neighbor Search", IEEE TPAMI (2011). It splits a vector into sub-vectors, quantises each with its own codebook, and combines with an inverted file (IVF) for non-exhaustive search (IVFADC). | CONFIRMED | https://inria.hal.science/inria-00514462 | 2026-12-16 |
| H4 | DiskANN (Subramanya et al., NeurIPS 2019): "Fast Accurate Billion-point Nearest Neighbor Search on a Single Node", an SSD-resident graph index (Vamana). Microsoft's implementation is MIT-licensed. | CONFIRMED | https://papers.nips.cc/paper_files/paper/2019/hash/09853c7fb1d3f8ee67a61b6bf4a7f8e6-Abstract.html | 2026-12-16 |
| H5 | pgvector: **1.0.0 released 2026-12-08** (HNSW iterative index scans on by default, async I/O, drops Postgres 13/14). HNSW arrived in 0.5.0 (2023-08-28); `halfvec`, `sparsevec` and `bit` indexing in 0.7.0 (2024-04-29); iterative index scans in 0.8.0 (2024-10-30). Index limits: `vector` 2,000 dims, `halfvec` 4,000, `bit` 64,000. Storage limits: `vector`/`halfvec` 16,000 dims, `sparsevec` 16,000 non-zeros. *version volatile* | CONFIRMED | https://github.com/pgvector/pgvector/blob/master/CHANGELOG.md | 2026-12-16 |
| H6 | The pgvector 1.0 upgrade note warns that queries with a distance filter (`WHERE embedding <-> q < 5 ORDER BY ... LIMIT`) can get slower. The fix it gives: a materialised CTE, with the filter outside it. | CONFIRMED | https://github.com/pgvector/pgvector#10 | 2026-12-16 |
| H7 | Vector stores, one line each: Pinecone = managed service (serverless indexes; pod-based is legacy). Qdrant = Apache-2.0, Rust. Weaviate = BSD-3-Clause / Weaviate License, Go. Milvus = Apache-2.0, Go. Chroma = Apache-2.0, Rust. Faiss = MIT library (not a database). | CONFIRMED | https://docs.pinecone.io/guides/get-started/overview | 2026-12-16 |
| H8 | Elasticsearch `dense_vector` kNN search uses HNSW; in Elastic Stack 9.0, float vectors are indexed as `int8_hnsw` (quantised) by default. OpenSearch vector search offers Lucene and Faiss engines, including Faiss product quantization. | CONFIRMED | https://www.elastic.co/docs/reference/elasticsearch/mapping-reference/dense-vector | 2026-12-16 |

Teach it as: brute-force top-k, then HNSW/IVF/PQ intuition (stable). pgvector versions and dimension limits go in a note
box. The pgvector 1.0 change is a good "read the upgrade notes" example.

## I. Agents, protocols and security

| # | Fact | Status | Source | Checked |
|---|---|---|---|---|
| I1 | The **current** MCP revision is **2026-07-28**, not 2025-11-25. Versions are date strings that mark the last backwards-incompatible change. | CONFIRMED | https://modelcontextprotocol.io/specification/versioning | 2026-12-16 |
| I2 | MCP 2026-07-28 makes the protocol stateless: no `initialize` handshake (each request carries protocol version and client capabilities in `_meta`); no protocol sessions or `Mcp-Session-Id`; servers must implement `server/discover`; `subscriptions/listen` replaces the GET stream and `resources/subscribe`; Multi Round-Trip Requests (`resultType: "input_required"`) replace server-initiated sampling/elicitation/roots requests; tasks move to an extension; SSE resumability is removed. Deprecated: Roots, Sampling, Logging, HTTP+SSE transport, and Dynamic Client Registration (in favour of Client ID Metadata Documents). | CONFIRMED | https://modelcontextprotocol.io/specification/2026-07-28/changelog | 2026-12-16 |
| I3 | MCP 2025-11-25 had added: experimental tasks, URL-mode elicitation, tool calling inside sampling, icons, Client ID Metadata Documents as the recommended registration, OpenID Connect discovery, incremental scope consent, and JSON Schema 2020-12 as the default dialect. | CONFIRMED | https://modelcontextprotocol.io/specification/2025-11-25/changelog | 2026-12-16 |
| I4 | MCP transports: stdio and Streamable HTTP. HTTP+SSE has been deprecated since 2025-03-26. The MCP primitives tools/resources/prompts remain. | CONFIRMED | https://modelcontextprotocol.io/specification/2026-07-28/changelog | 2026-12-16 |
| I5 | The Linux Foundation formed the Agentic AI Foundation (AAIF) on 9 Dec 2025, with founding projects MCP (Anthropic), goose (Block) and AGENTS.md (OpenAI). | CONFIRMED | https://www.linuxfoundation.org/press/linux-foundation-announces-the-formation-of-the-agentic-ai-foundation | 2026-12-16 |
| I6 | A2A (Agent2Agent): developed by Google (launched Apr 2025), now hosted by the Linux Foundation. v1.0.0 was released 2026-03-12 ("first stable specification"; signed Agent Cards, multi-tenancy) and v1.0.1 on 2026-05-28. The exact donation date (reported as 23 Jun 2025) was not re-read. | CONFIRMED (versions); UNCERTAIN (donation date) | https://github.com/a2aproject/A2A/releases | 2026-12-16 |
| I7 | Agent Skills: Anthropic launched them in Oct 2025, published them as an open standard in Dec 2025 (agentskills.io), and donated them to the AAIF on 22 Oct 2026. | CONFIRMED | https://www.anthropic.com/news/donating-agent-skills-to-the-agentic-ai-foundation | 2026-12-16 |
| I8 | The OWASP Top 10 for LLM Applications 2026 was published on 3 Aug 2026: LLM01 Prompt Injection; LLM02 Sensitive Information Disclosure; LLM03 Excessive Agency; LLM04 Supply Chain; LLM05 Data and Model Poisoning; LLM06 Unbounded Consumption; LLM07 Misinformation; LLM08 Hidden Context Exposure (formerly System Prompt Leakage); LLM09 Vector and Embedding Weaknesses; LLM10 Improper Output Handling. | CONFIRMED | https://genai.owasp.org/top-10-for-llm-applications-2026/ | 2026-12-16 |
| I9 | The 2025 list, for comparison: 01 Prompt Injection, 02 Sensitive Info Disclosure, 03 Supply Chain, 04 Data and Model Poisoning, 05 Improper Output Handling, 06 Excessive Agency, 07 System Prompt Leakage, 08 Vector and Embedding Weaknesses, 09 Misinformation, 10 Unbounded Consumption. So Excessive Agency rose 6 → 3, and Improper Output Handling fell 5 → 10. | CONFIRMED | https://genai.owasp.org/llm-top-10/ | 2026-12-16 |
| I10 | The "lethal trifecta" (Simon Willison, 16 Jun 2025): an agent that has (1) access to private data, (2) exposure to untrusted content and (3) a way to communicate externally can be made to leak data. | CONFIRMED | https://simonwillison.net/2025/Jun/16/the-lethal-trifecta/ | 2026-12-16 |

Teach it as: MCP's roles (host/client/server) and primitives (tools/resources/prompts) are stable. The handshake vs
stateless detail is version-specific, so teach 2026-07-28 as current and mention that SDKs and servers still speak
2025-11-25 (J1). Use the OWASP 2026 numbering everywhere.

## J. Java AI stack

| # | Fact | Status | Source | Checked |
|---|---|---|---|---|
| J1 | Spring AI 2.0.0 went GA on **12 Jun 2026**. It is designed for Spring Boot 4.0/4.1 and Spring Framework 7.0, moves to Jackson 3, and is annotated with JSpecify. It ships MCP Java SDK 2.0.0 (compliant with MCP **2025-11-25**). Provider modules were consolidated onto the official SDKs (OpenAI, Anthropic, Google GenAI). | CONFIRMED | https://spring.io/blog/2026/06/12/spring-ai-2-0-0-GA-available-now/ | 2026-12-16 |
| J2 | Spring AI 2.0 MCP annotations (module merged into Spring AI): `@McpTool`, `@McpResource`, `@McpPrompt`; handlers can take `McpSyncRequestContext` / `McpAsyncRequestContext`. Streamable HTTP is the default server transport, and STDIO is still available. | CONFIRMED | https://spring.io/blog/2026/06/12/spring-ai-2-0-0-GA-available-now/ | 2026-12-16 |
| J3 | Spring AI 2.0 APIs: `ChatClient` is the main user-facing API (`ChatModel` is lower level). The tool loop moved into the advisor chain (`ToolCallingAdvisor`, registered automatically), alongside the new `ToolSearchToolCallingAdvisor` and `StructuredOutputValidationAdvisor`. Options are immutable builders. Vector DBs sit behind `VectorStore` (with a read-only `VectorStoreRetriever`). | CONFIRMED | https://docs.spring.io/spring-ai/reference/2.1/api/vectordbs.html | 2026-12-16 |
| J4 | Spring AI versions on Maven Central (`org.springframework.ai:spring-ai-bom`): latest **2.1.0** (published Nov 2026); the latest 2.0 patch is 2.0.3. 2.1.0-RC1 (23 Oct 2026) added session memory and tool-call confirmation. *volatile* | CONFIRMED | https://repo1.maven.org/maven2/org/springframework/ai/spring-ai-bom/maven-metadata.xml | 2026-12-16 |
| J5 | LangChain4j: `dev.langchain4j:langchain4j` **1.25.0** (released 10 Dec 2026), Apache-2.0. *volatile* | CONFIRMED | https://github.com/langchain4j/langchain4j/releases | 2026-12-16 |
| J6 | Official Anthropic Java SDK: `com.anthropic:anthropic-java` **3.22.0** (14 Dec 2026), Apache-2.0. 3.0.0 was the first major version on API `2026-10-21` (F11). Companion artifacts: `anthropic-java-bedrock`, `-vertex`, `-aws`, `-foundry`, `-google-cloud`, `-mcp`. *volatile* | CONFIRMED | https://repo1.maven.org/maven2/com/anthropic/anthropic-java/maven-metadata.xml | 2026-12-16 |
| J7 | Official OpenAI Java SDK: `com.openai:openai-java` **5.6.0** (16 Dec 2026), Apache-2.0. *volatile* | CONFIRMED | https://repo1.maven.org/maven2/com/openai/openai-java/maven-metadata.xml | 2026-12-16 |
| J8 | MCP Java SDK: `io.modelcontextprotocol.sdk:mcp` latest 2.2.1 (10 Dec 2026). We did not verify whether any Java SDK release supports the 2026-07-28 stateless revision. | CONFIRMED (version); UNCERTAIN (2026-07-28 support) | https://github.com/modelcontextprotocol/java-sdk/releases | 2026-12-16 |

Teach it as: Spring AI code stays `java nocheck`, and the mechanism (advisor chain, tool loop, vector search) is shown as
a plain-JDK `java run`. Artifact versions go in a note box. Say "Spring AI 2.x (2.0 GA June 2026, 2.1 current)", not
"2.0" alone.

## Corrections to the project brief

1. **Amazon (claim 1):** the 22 Jan 2026 post and its wording are confirmed (A1). "Outside AI tools stay banned" is
   **not in that post**: it comes from internal guidelines Business Insider reported in Feb 2025 (A2), so hedge it as
   "reported".
2. **Google (claim 2):** the pilot (Gemini, code comprehension, junior/mid, select US teams, H2 2026) is confirmed, and
   the VP of recruiting (Brian Ong) is quoted on the record (A4). His quote is generic, though: "confirmed the Gemini
   round" rests on the BI-reported internal document plus a spokesperson. "AI still banned in other rounds" is
   **UNCERTAIN** (A7). The in-person round is confirmed (Pichai, June 2025; A6).
3. **Meta (claim 3):** only the fact that Meta is testing AI-assisted interviews is on the record (A8). The format, the
   "expanding" claim and the languages are prep-site reports. "Candidates are expected to use the assistant"
   **conflicts** with reports that Meta's prep material calls AI use optional (A10). "Java among languages" was **not
   found**.
4. **Other companies (claim 4):** Canva is confirmed (A11). Anthropic's stage-dependent policy is confirmed (A13).
   Shopify is UNCERTAIN (podcast remarks via secondary sources; A12). "Many went back to in-person" is supported only
   for Google among the companies we checked. "How do you use AI in your work?" is UNCERTAIN (A14). India AI Engineer
   growth is supported (A15).
5. **OWASP (claim 5):** confirmed. The 2026 edition was published **3 Aug 2026** (some coverage says 4 Aug). Prompt
   injection is #1 and excessive agency is #3. Also note the rename of LLM08 to **Hidden Context Exposure** and that
   Improper Output Handling fell to #10 (I8, I9).
6. **MCP (claim 6): wrong as "latest".** 2025-11-25 is the *previous* revision. The current one is **2026-07-28**, which
   removes the initialize handshake and sessions, adds `server/discover`, moves tasks to an extension, replaces
   server-initiated elicitation/sampling with Multi Round-Trip Requests, and deprecates Sampling, Roots, Logging and
   Dynamic Client Registration (I1–I3). Spring AI 2.0's MCP SDK targets 2025-11-25 (J1), so chapters must say which
   revision a code sample speaks.
7. **Spring AI (claim 7):** GA **12 Jun 2026**, Boot 4.0/4.1, `@McpTool`/`@McpResource`/`@McpPrompt`: confirmed (J1,
   J2). The **current** release is **2.1.0** (2.0.x patch: 2.0.3), so write "Spring AI 2.x". LangChain4j is 1.25.0.
8. **Not in the brief but affects every AI chapter:** the Anthropic API version `2026-10-21` removed
   `temperature`/`top_p`/`top_k` (C1), manual `budget_tokens` thinking is rejected on current Claude models (C3), and the
   SDKs now send `Authorization: Bearer` (F11). Teach sampling parameters as a concept, plus "vendor support varies"
   in a note box.
9. **Prompt caching is no longer "free writes" at OpenAI** for GPT-5.6+ (1.25x or 2.5x writes; G3), and Gemini 4 adds
   1.25x writes from 12 Jan 2027 (G4). A cost chapter that assumes automatic, write-free caching is out of date.
10. **HLD-style citation fix:** cite HNSW as arXiv 2016 plus IEEE TPAMI. The brief's "TPAMI 2018" is the online
    (early-access) year; the printed issue is generally cited as vol. 42, 2020. We did not re-check this, so write
    "IEEE TPAMI (2018 online)" or just cite the arXiv version.
