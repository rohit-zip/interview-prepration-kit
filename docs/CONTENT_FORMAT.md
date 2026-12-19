# Content format

Every topic is one Markdown file under `content/<track>/`. The shell (`index.html` + `assets/js/app.js`) fetches the
file only when the topic is opened. Adding a topic never needs a change to the shell:

1. Write the file in the format below.
2. In `data/syllabus.json`, set `"ready": true` on the topic (the `file` path is already there).
3. Run `node tools/validate.mjs` (checks ids, Java compiles, SQL runs, JS/TS runs and type-checks) and fix anything it reports.

## 1. Language and tone

- Explanations in **Roman-script Hinglish** (never Devanagari). Easy, conversational, like a senior explaining to a friend.
- Technical terms stay in English: HashMap, sliding window, index, sharding, time complexity, etc.
- **Code and code comments in English.** All DSA and LLD code in **Java**.
- Sample tone:
  > Sliding window ka simple funda: jab question mein "contiguous subarray" ya "substring" ke saath longest/max/min
  > bole, toh do pointers lo. Right pointer window badhata hai, left pointer tab sikodta hai jab condition toot jaaye.
- **Never copy LeetCode problem statements.** Summarise the problem in your own words (2–4 lines) and link out.
- **No decorative emoji** in headings or prose. Plain ✓ / ✗ inside a comparison table is fine when it helps.
- The site's own buttons and labels are in plain English; the explanations inside topic files are Hinglish.

## 2. File layout

```
# Topic title                      <- H1, shown as the page title (optional; the syllabus title is used otherwise)

Normal Markdown = the concept tutorial. Use ## for sections (they become the "On this page" list),
### for sub-sections. Tables, lists, code fences, blockquotes all work.

::: tip
A callout box. Types: tip, note, warn, interview (an "interviewer asks this" box).
:::

::: tutorial two-sum
Full walkthrough of a tutorial question (see template below).
:::

::: practice contains-duplicate-ii
@hint
One or two lines that nudge without giving the answer away.
@approach
The approach in 3–8 lines, plus complexity. A short Java snippet is welcome but optional.
:::

::: quiz
@q Which data structure gives O(1) average lookup?
@options
- ArrayList
- HashMap
- TreeMap
- LinkedList
@answer 2
@explain HashMap hashing use karta hai, average O(1). TreeMap O(log n) hai.
:::

::: card
@q What is the contract between equals() and hashCode()?
@a Agar a.equals(b) true hai toh a.hashCode() == b.hashCode() hona hi chahiye. Ulta zaroori nahi.
:::

::: sql sql-01-04
@schema company
@prompt
Un employees ka `first_name`, `last_name` aur `salary` nikalo jinki salary 90000 se zyada hai.
@hint
WHERE clause + comparison operator.
@solution
SELECT first_name, last_name, salary FROM employees WHERE salary > 90000;
:::
```

### Directive rules

- A directive opens with a line `::: <type> [id]` and closes with a line that is exactly `:::`. No nesting.
- Types: `tip`, `note`, `warn`, `interview` (callouts, rendered in place), `tutorial`, `practice`, `drill`, `quiz`, `card`, `sql`.
- `tutorial`, `practice`, `drill` and `sql` take the **question id from `data/syllabus.json`**. Every id must exist there.
- Inside `practice`, `drill`, `quiz`, `card` and `sql`, fields start with a line `@field` (lowercase, at the start of the line).
  The rest of that line and all following lines up to the next `@field` belong to the field. Field values are Markdown.
- `tutorial` and callout bodies are plain Markdown (no fields).
- Directive order in the file does not matter. The page always shows: concept → warm-up drills → tutorial questions →
  practice set, in the order the syllabus lists the questions.

## 2a. Practice-repo layout: Java packages, class names and folders

The learner keeps one practice repo (`interview-mastery`, repo root = IntelliJ Sources Root) and writes their own code
in it, one file per question. Every topic page shows where its code goes, and every question shows its file
(`dsa/arrays/TwoSum.java`, `sql/s03_joins/sql_03_02.sql`) with a "Copy ... stub" button. All of this comes from
`data/syllabus.json`, not the `.md` files.

```
interview-mastery/
  dsa/  javacore/  mt/  lld/  mc/          Java packages (pkg)
  sql/  hld/notes/  notes/  ai-repos/  web/  folders and note files (dir)
  spring-lab/src/main/java/springlab/...   a separate Gradle/Maven module (track srcRoot)
```

**Java tracks** (dsa, java, mt, lld, mc, spring):

- **`topic.pkg`**: the topic's package, e.g. `"pkg": "dsa.arrays"`. Lowercase segments, letters and digits only, no
  Java keywords, and **never `java.*` or `javax.*`** (the JVM refuses to load those: Java Core uses `javacore.*`).
  One package per topic page; related topics share a parent (`dsa.trees.binary` / `dsa.trees.bst`, `mt.*`,
  `mc.live.*` / `mc.classic.*`). Recap checkpoints have no package.
- **`topic.subs`**: one sub-package per item when a topic covers several patterns or classics
  (`"pkg": "lld.patterns.creational", "subs": ["singleton", "factorymethod"]`). Topics with `subs` may share their
  parent package; the sub-packages must be unique.
- **`topic.app`**: the entry class (with `main`) of a machine-coding problem, PascalCase ending in `App`
  (`mc.live.slabreach` → `SlaBreachApp`). The page tells the learner to split the rest into `model`, `service`,
  `repository` and `exception` sub-packages.
- **`track.srcRoot`**: for a track whose code lives in its own build module (Spring Boot: `spring-lab/src/main/java`);
  file paths are shown under it.
- **Drills** go in `<pkg>.warmup`. A topic that splits its drills into groups (DSA 00) maps every group to its own
  sub-package with **`topic.groupPkg`**: `{"Pattern printing": "dsa.fundamentals.patterns", ...}`.
- **`question.cls`**: the Java class name, PascalCase from the question name (`Two Sum` → `TwoSum`). LeetCode design
  and concurrency problems use LeetCode's own class (`LRUCache`, `MinStack`, `Trie`, `FooBar`, `H2O`). Names that
  start with a digit are spelled out (`3Sum` → `ThreeSum`, `01 Matrix` → `ZeroOneMatrix`); pattern drills are
  zero-padded (`Pattern03NumberTriangle`) so they sort in order. Never `Main`, `Solution`, `ListNode`, `TreeNode`,
  `Node` or a `java.lang` name.
- Once a track has packages, every non-recap topic in it needs `pkg` and every question needs `cls`. A new question
  added to such a topic must come with its `cls`.

**Other tracks** use **`topic.dir`**, a relative path (lowercase letters, digits, `_ . / -`):

- A folder for topics with questions or code: SQL (`sql/s03_joins`, one `.sql` file per exercise named after its id
  with `_` for `-`: `sql_03_02.sql`; LeetCode SQL 50 by slug), AI practice repos (`ai-repos/p01-inventory-service`),
  JS (`web/js/01-scope-hoisting`), React (`web/react-lab/src/r01-...`, Next.js topics `web/next-lab/app/r09-...`).
- A notes file for theory-only topics (`hld/notes/designs/01-url-shortener.md`, `notes/misc/05-redis.md`,
  `sql/theory/s12_indexes.sql`). A topic with questions must have a folder, not a file.
- A topic has either `pkg` or `dir`, never both.

`validate.mjs` checks every name and path, that no package, folder or class (case-insensitive) is used twice, and
the reserved `java.*` / `javax.*` prefixes.

## 3. Tutorial question template (DSA)

Every `::: tutorial <id>` block follows exactly this order, using `####` headings:

~~~~
#### Problem (apne words mein)
2–4 lines in our own words + one small example (input → output).

#### Brute force
Idea + why it is slow + complexity.

#### Optimal intuition
The key insight, in plain Hinglish. Mention the pattern name.

#### Dry run
A table or step-by-step trace on a small input.

#### Java code
```java
class Solution {
    public int[] twoSum(int[] nums, int target) {
        // ...
    }
}
```

#### Complexity
Time: O(n) — reason. Space: O(n) — reason.

#### Common mistakes
- Bullet list of 2–4 real mistakes.
~~~~

## 3a. Warm-up drills (DSA, our own questions)

A drill is a small, basic question that a tutor would give in class before the LeetCode set: count digits, print a
pattern, insert into a linked list, lower bound, build a min-heap. **The question and the solution both live on our
site** (no external link). Syllabus entries have `"kind": "drill"`, no `lc`, and an optional `"group"` (DSA 00 uses
groups to split the list under sub-headings).

~~~~
::: drill w-count-digits
@problem
2–6 lines in Hinglish: what is given, what to return or print. Then 2–3 examples as a Markdown table
(Input | Output), plus constraints if they matter (e.g. n can be 0, n can be negative).
@hint
1–2 lines that nudge without giving the code away.
@solution
Approach in 2–6 lines of Hinglish (the idea, plus the one trap to avoid).

```java run
public class Main {
    static int countDigits(int n) {
        // ...
    }

    public static void main(String[] args) {
        System.out.println(countDigits(12345)); // run the examples from @problem
        System.out.println(countDigits(0));
    }
}
```

```output
5
1
```

Time: O(...) — reason. Space: O(...) — reason.
:::
~~~~

Rules:

- `@problem`, `@hint` and `@solution` are all required.
- The solution's code is a ```` ```java run ```` block: **one self-contained `public class Main`** with
  `public static void main(String[] args)`, so the learner can paste it into IntelliJ and press Run. Put the logic in
  a `static` method and call it from `main` on the examples of `@problem`. Helper types (`Node`, `TreeNode`, a heap
  class...) are declared as `static class` **inside** `Main`.
- Right after it comes an ```` ```output ```` block with the exact stdout. `tools/validate.mjs` compiles the class, runs
  `main` and compares the output (trailing spaces at line ends are ignored, leading spaces are not). A program that
  reads input can have an ```` ```input ```` block between the code and the output: it is fed to `System.in`.
- No `System.exit`, no randomness, no timing, no `HashMap` iteration order in the printed output (use `TreeMap` /
  `LinkedHashMap` or sort first), so the output is deterministic.

## 3b. Classic questions that are not on LeetCode

Some interview classics are not on LeetCode (0/1 Knapsack, Job Sequencing, Rat in a Maze, Kosaraju...). They are
`"kind": "tutorial"` without `lc`, written with the full tutorial template of section 3. The problem statement is our
own (`#### Problem (apne words mein)` with examples), and `#### Java code` must be a ```` ```java run ```` block +
```` ```output ```` block as in drills, with the solution method called from `main` on the examples.

## 3c. Live feature problems (Machine Coding track)

Files `content/mc/live/NN-slug.md`, syllabus topics `mc-fNN` with `"type": "live"` (the page labels them "Live feature
problem"; classic problems keep `"type": "design"`, labelled "Machine coding problem" in the `mc` track). A live problem
mimics a 45–60 minute round where the interviewer adds requirements level by level, so the file shows one design
growing, not four separate solutions. Sections, as `##` headings in this order:

1. **Problem**: Level 1 only, as an `interview` callout worded the way an interviewer says it, short and deliberately
   vague. Then a small time-plan table for a 60-minute round (and what is realistic in 45).
2. **Clarifying questions**: a table of what to ask and the answer we assume.
3. **Level 1 … Level 4**, one `##` section each. Every level has:
   - the new requirement as an `interview` callout;
   - "Kya badla aur kyun": what changes in the design and why, showing that the earlier code absorbs it (name the
     classes that did not change);
   - **one complete `java run` block (`public class Main`) + `output` block covering every level so far**, including
     edge-case scenarios (boundaries, invalid input printed as caught exceptions);
   - a short walkthrough of the interesting output lines.
4. Optional follow-up sections the problem calls for (e.g. "Optimisation follow-up").
5. **What the interviewer grades**: a table of criterion / strong signal / weak signal.
6. **Common mistakes**.
7. **Scale follow-up**: what changes with millions of records; link the HLD chapters (`#/topic/hld-...`).
8. **Quick recap**, then ~10 `card` and ~6 `quiz` blocks.

Rules for the code:

- Time always comes from an injected `java.time.Clock` (a fixed clock, or a small settable `MutableClock` in `main`),
  never `now()` without a clock, so the output is deterministic. Store moments as `Instant`; do calendar maths in the
  team's `ZoneId`.
- Money is `BigDecimal`, ids come from an `AtomicLong` (`T-1`, `T-2`), printed collections are sorted or ordered.
- Write each level's program by extending the previous one; generate the `output` block by running it, then check
  the numbers by hand (dates, weekdays, rounding).

## 3d. Practice repos (AI-Assisted & Code Reading track)

Syllabus topics `ai-pNN` have `"type": "repo"`. The topic page is `content/ai/repos/pNN-slug.md`; the project sits next
to it in `content/ai/repos/pNN-slug/`:

```
pNN-slug/
├── manifest.json     { "title", ["language": "python",] "main": "pkg.TestMain", "starter": [paths], "solution": [paths], "expectedFailing": [test names] }
├── starter/          README.md + src/... : the planted bug(s), a missing feature (a stub that throws), a slow path
└── solution/         README.md + src/... : everything fixed; README lists what changed
```

- GitHub Pages cannot list folders, so `manifest.json` lists every file of each variant (paths relative to
  `starter/` or `solution/`, README first). The validator fails on a listed file that is missing or a file that is not
  listed.
- Plain JDK, no build tool, no JUnit: 5–10 `.java` files in packages under `src/`, compiled with
  `javac -d out $(find src -name "*.java")`. `TestMain` (the manifest's `main`) runs every test and prints
  `PASS name` or `FAIL name: reason` per test, then `N passed, M failed` (it may `System.exit(1)` on failures).
  Tests are deterministic: time from an injected `Clock` (a `MutableClock` in `support/`), no randomness, no sleeps,
  no timing-based performance checks. A performance part is checked with a counter (e.g. `Metrics` counting records
  read), not a stopwatch.
- `starter/` and `solution/` run the same tests. The validator compiles both, runs both, and requires: every solution
  test passes, and the starter fails **exactly** the tests in `expectedFailing`.
- **Python repos** (`ai-p09..p11`, ports of Java repos): the manifest adds `"language": "python"` and `main` is a script
  path relative to the variant folder (e.g. `"test_main.py"`, at the variant root next to the packages). Stdlib only,
  Python 3.10+, packages with `__init__.py`, 5–10 `.py` files, a hand-rolled runner (no pytest/unittest discovery) with
  the same `PASS name` / `FAIL name: reason` / `N passed, M failed` output. The validator parses every `.py` with `ast`,
  then runs `python3 -E -s -S -B <main>` from a temp copy of the variant (cwd = variant root, `PYTHONHASHSEED=0`). Same
  determinism rules: injected clock (a `ManualClock` in `support/`), no sleeps, counters for performance parts, and
  never print a `set` without sorting it. The topic page uses ```` ```python nocheck ```` for the key diffs.
- The app shows a repo section above the page text (Starter / Solution switch, file tree, highlighted file,
  "Download .zip"); the page's Markdown is shown under a "Task" tab.

Topic page layout (`ai-p01` is the model): H1 `# Practice repo: <Name>`, intro + 60-minute plan table →
`## Setup aur pehle 8 minute` (run command, failure types, the repo map, the core invariant) → `## Part 1: ...`,
`## Part 2: ...`, `## Part 3: ...`, each with an `interview` callout (the task as the interviewer says it), a hidden
hint, `### Good prompts to try` (2 prompts in ```text blocks), `### Where the AI tends to be almost right` (3–4
bullets), and a hidden solution walkthrough with the key diffs as ```java nocheck → `## What the interviewer grades
here` (table) → `## Quick recap` → ~8 `card` + ~6 `quiz`.

Hidden blocks are raw HTML in the Markdown; leave a blank line after `<summary>` and before `</details>` so the inside
is parsed as Markdown:

```html
<details class="disclosure"><summary>Hint</summary>

Markdown here, code fences work too.

</details>
```

## 3e. Spot-the-bug items (AI-Assisted & Code Reading track, `ai-06`)

A drill page of short review items: each shows what a developer asked an AI assistant and the change the assistant
made. The change looks fine, compiles and often passes the visible tests, but it is almost right. The learner finds the
bug before opening the answer. No new directive: each item is an `###` heading plus the existing hidden block (raw
`<details class="disclosure">`, section 3d).

~~~~
### 12. Retry the charge call

**Prompt to the AI:**

```text
Payment gateway sometimes times out. Add retries so checkout doesn't fail.
```

One or two lines of context in Hinglish if the code needs it (what the class does, what the caller expects).

```diff
-        return gateway.charge(orderId, amount);
+        for (int attempt = 1; ; attempt++) {
+            try {
+                return gateway.charge(orderId, amount);
+            } catch (TimeoutException e) {
+                if (attempt == 3) throw e;
+            }
+        }
```

<details class="disclosure"><summary>Answer</summary>

**Bug:** what is wrong, in one or two lines. **Kab dikhega:** the input, timing or environment that triggers it.
**Fix:** the corrected code (a `java nocheck` block or a `diff`). **Kaise pakdoge:** the test or review question that
catches it. **Family:** the bug family (the same names as the index table at the end of the page).

</details>
~~~~

- Prompts are in English (the way a developer types them), in a ```` ```text ```` block.
- The change is a ```` ```diff ```` block when the AI edited existing code or a test (unified-diff lines starting with
  `+`, `-` or a space; not checked by the validator, highlighted as a diff), or ```` ```java nocheck ```` for new code.
  A small self-contained example can be a checked ```` ```java run ```` + ```` ```output ```` pair.
- Do not name the bug family in the item heading: the items are mixed so the learner has to recognise the pattern.
  The family appears in the answer and in an index table at the end.
- Every bug must be real: the writer reproduces each one in a scratch harness (compile the AI version with small
  stubs, run the triggering input, run the fix) before writing the answer, and any output or exception quoted in an
  answer is what the harness printed.

## 4. Java code rules

- Solutions use the LeetCode method signature inside `class Solution { ... }` (or the LeetCode design class name,
  e.g. `class LRUCache`). No `package` line. No `public` on the top-level class is needed.
- `java.util.*`, `java.util.function.*` and `java.util.stream.*` are imported automatically by the checker; you may
  write imports yourself too. `ListNode`, `TreeNode` and `Node` stubs (LeetCode definitions) are provided.
- Every ```java block that declares a class/interface/record/enum **must compile** (`tools/validate.mjs` checks it).
  Short statement-only snippets are wrapped in a method and checked too, but only warn.
- To skip the check for a deliberately partial snippet, write the fence as ```` ```java nocheck ````.

## 4a. JavaScript, TypeScript and React code rules (JS/TS and React tracks)

`tools/validate.mjs` checks every fence whose language is `js`/`javascript` or `ts`/`typescript`:

| Fence | What the validator does |
|---|---|
| ```` ```js ```` | Must parse (as a classic script, or as an ES module if it uses `import`/`export`/top-level `await`). Not run. Use it for browser-only code (DOM, `fetch`, `requestAnimationFrame`). |
| ```` ```js run ```` | Runs with Node; stdout must equal the next ```` ```output ```` block (optional ```` ```input ```` before it = stdin). |
| ```` ```js run module ```` | Same, but always runs as an ES module (strict mode, top-level `await`). |
| ```` ```ts ```` | Type-checked with `strict` (lib ES2023 + DOM, plus the Next.js app globals: `process.env`, Node types, `server-only`/`client-only`, CSS modules). Each block is its own module, so names never clash between blocks. |
| ```` ```ts run ```` | Type-checked, then run with Node (types stripped; enums allowed); stdout must equal ```` ```output ````. |
| ```` ```tsx ```` | Type-checked like `ts`, with JSX (`react-jsx`) against the real React and Next.js types (`react`, `react-dom`, `next/*` imports resolve). |
| ```` ```jsx ```` | Must parse (JSX syntax only, no type check). |
| ```` ```tsx run ```` / ```` ```jsx run ```` | Compiled with TypeScript (JSX → `react/jsx-runtime`) to an ES module and run with Node; stdout must equal ```` ```output ````. Good for `renderToString` and plain logic. |
| `... run dom` | Any run block can add `dom`: it runs inside a jsdom window (`document`, `HTMLElement`, DOM events, `requestAnimationFrame`), so React DOM (`createRoot`, `flushSync`) and React Testing Library (`render`, `screen`, `fireEvent`, `userEvent`, `act`) work. |
| `... nocheck` | Skipped. For partial snippets with `...` placeholders, or syntax newer than the local Node. |

- A `js run` block without `import`/`export` runs as a **CommonJS script in sloppy mode**: a plain function call gets
  `this === globalThis`, but top-level `this` is `module.exports` (`{}`) and a top-level `var` does **not** become a
  property of `globalThis` (in a browser classic script it would). When a lesson depends on browser globals, say so and
  show the browser behaviour in prose or a plain `js` block.
- The output is **Node's** `console.log` format (`{ a: 1 }`, `[ 1, 2, 3 ]`, `[Function: f]`, `Promise { <pending> }`).
  Mention it when the browser console would show something different.
- Output must be deterministic: no `Date.now()`/`Math.random()` in what is printed, no `setTimeout(0)` vs
  `setImmediate` race from the main module, and keep each run under a second or two (the limit is 15 s). A run that
  exits with an uncaught error or an unhandled rejection fails, so catch and print errors on purpose.
- To show a deliberate TypeScript compile error, put `// @ts-expect-error` on the line above it: the checker then
  fails if the line does **not** error, so the lesson cannot go stale.
- TypeScript is type-checked only when it is installed in `tools/` (`npm install --prefix tools`, pinned in
  `tools/package.json`; `node_modules` is git-ignored). Without it the validator warns and still runs `ts run` blocks.
- Packages a block may import come from `tools/package.json` (pinned): `react`, `react-dom`, `next` (types only: code
  using `next/headers`, `next/cache`, `next/link`... type-checks but cannot run outside a Next.js app, so keep it as a
  `tsx` block), `@testing-library/react`, `@testing-library/dom`, `@testing-library/user-event`, `jsdom`, `zustand`,
  `@reduxjs/toolkit`, `react-redux`, `@tanstack/react-query`, and for test files (type-checked, not run: there is no
  test runner) `vitest`, `@testing-library/jest-dom`, `msw`. Adding one: pin it there and mention it here.
- In `run dom` blocks, unmount or `cleanup()` at the end is optional (the process exits), but print only deterministic
  things: rendered text, `innerHTML`, render/effect counters, call order. React's warnings go to stderr and are
  not compared. Nothing in `stdout` may depend on timing; await `userEvent` calls / `findBy*` queries, or wrap
  updates in `act`.

## 4b. Config and shell blocks (Misc track: Docker, Kubernetes, AWS, Kafka, Redis)

`tools/config-check.mjs` (called by `validate.mjs`) checks these fences; `nocheck` skips one:

| Fence | What the validator does |
|---|---|
| ```` ```json ```` | Must parse with `JSON.parse` (IAM policies, API payloads). |
| ```` ```jsonc ```` | JSON with `//` comments, trailing commas, and several values one after another (a message stream). |
| ```` ```yaml ```` / ```` ```yml ```` | Every `---` document must parse. A document with `apiVersion` + `kind` is a **Kubernetes manifest**: built-in kinds must use their current apiVersion (`apps/v1` Deployment, `networking.k8s.io/v1` Ingress, `autoscaling/v2` HPA, `batch/v1` CronJob, `policy/v1` PDB, `gateway.networking.k8s.io/v1` Gateway/HTTPRoute...), `metadata.name` is required, workloads need containers with `name` + `image`, integer `containerPort`, probes with a handler, and `spec.selector.matchLabels` that match the pod template labels; a Service needs integer ports (named when more than one), and a Service selector must match a pod template **in the same block** when the block has one; ConfigMap `data` values must be strings. A document with a top-level `services` map is a **Compose file**: no obsolete `version:` key, every service has `image` or `build`, `depends_on` names existing services. |
| ```` ```dockerfile ```` | Known instructions in upper case, first instruction `FROM` (only `ARG` before it), exec form (`CMD ["java", "-jar", "app.jar"]`) is a JSON array of double-quoted strings, `COPY --from=<stage>` names an earlier stage, `COPY`/`ADD` have a source and a destination, heredocs (`RUN <<EOF`) are closed, no `MAINTAINER`. |
| ```` ```bash ```` / ```` ```sh ```` / ```` ```shell ```` | Must pass `bash -n` (syntax only; nothing runs). `<pid>`-style placeholders are allowed. Put terminal transcripts (a `$ ` prompt followed by output) in ```` ```text ````. |

Not checked: `text`, `http`, `properties`, `ini`, `toml`, `hcl`, `nginx`, `xml`, `diff`, `markdown`. Highlighting: `jsonc` is shown as JSON,
`dockerfile` is loaded as an extra highlight.js language.

## 4c. Python blocks (AI Engineering and ML Fundamentals only)

The kit is Java-first. Python appears only in the ML chapter "Python for Java developers" (ml-09) and as a Python
version of the key snippets in the RAG and evals chapters. `validate.mjs` checks these fences (`--no-python` skips them):

| Fence | What the validator does |
|---|---|
| ```` ```python ```` / ```` ```py ```` | Must parse (`ast.parse` with the local `python3`). Write for **Python 3.10+**. |
| ```` ```python run ```` | Runs with `python3 -I -S` (isolated mode, no site-packages, so **stdlib only**); stdout must equal the next ```` ```output ```` block (optional ```` ```input ```` before it = stdin). |
| ```` ```python run venv ```` | Same as `python run`, but with the pinned NumPy/pandas venv (ml-09 only; see below). |
| `... nocheck` | Skipped (partial snippets, or real SDK code such as `anthropic` / `openai` clients that cannot run here). |

- Every `python run` block runs **twice, with two different `PYTHONHASHSEED` values**, and both runs must match. Printing
  a `set`, or anything built by iterating one, therefore fails every time: sort first (`sorted(s)`). Dicts keep insertion
  order and are fine.
- Same determinism rules as Java: no `random` without a fixed `random.Random(seed)`, no `time.time()` / `datetime.now()`
  in printed output, no network. Keep each run under a second or two (the limit is 15 s).
- NumPy / pandas (ml-09 only) run as ```` ```python run venv ````: same rules, but with `tools/.venv/bin/python -I`
  (git-ignored venv with the versions pinned in `tools/requirements-ml.txt`; create it with
  `python3 -m venv tools/.venv && tools/.venv/bin/pip install -r tools/requirements-ml.txt`). Without the venv the
  validator skips these blocks with a warning; a venv that does not match the pins is an error. pyarrow is not
  installed, so never print a pandas `StringDtype` repr (print `df.dtypes`, which shows `str`).

## 4d. AI Engineering, GenAI System Design and ML content rules (Phase 6)

- **No network, no API key, ever.** Every runnable demo uses a scripted fake model: a class that returns canned,
  deterministic replies (and canned token counts) for the prompts the demo sends. Embeddings in demos are tiny
  hand-written vectors or a deterministic hashing embedder. Every `java run` output is therefore fixed.
- **Real SDK code** (Spring AI 2.0, LangChain4j, the Anthropic / OpenAI Java SDKs, Python SDKs) is `java nocheck` /
  `python nocheck`. The mechanism behind it is shown as a plain-JDK `java run` (as in the Spring track).
- **Currency.** Concepts are taught as stable. Model names, prices, context sizes, rate limits and company round formats
  go in a dated note box, never in the main text:

  ```
  ::: note
  **Current as of Dec 2026** (docs/ai-facts.md, D3): ...
  :::
  ```

  `docs/ai-facts.md` is the source of truth (CONFIRMED vs UNCERTAIN, one source per fact). A fact marked UNCERTAIN is
  taught as "commonly reported", never as fact. Refresh the sheet roughly every 6 months and diff the chapters against it.
- AI Engineering topics use Java packages (`aie.*`), like the Multithreading track; GenAI System Design uses `dir`
  under `gsd/notes/` like HLD, and its designs (`gsd-dNN`, `type: "design"`) follow the HLD 11-section template with a
  token/cost estimate in Estimates and evals + safety in Deep dives. ML Fundamentals uses `dir` under `notes/ml/`.
- All other rules still apply: Hinglish prose, English code and comments, no emoji, no real user details.

## 5. SQL questions

- `@schema` is one of the files in `content/sql/schemas/` without `.sql` (`company`, `shop`, `school`, `activity`).
- `@solution` is the reference query (SQLite dialect, which the playground runs). The expected output is produced by
  running it, so it never goes stale.
- Row order is compared only when the outermost query has its own `ORDER BY` (an ORDER BY inside parentheses —
  subqueries or `OVER (...)` — does not count). Column names are not compared, values are (numbers rounded to 2 decimals).
- Optional `@ordered false` / `@ordered true` overrides the automatic decision.

## 6. Quizzes and cards

- A topic's `quiz` blocks become the **warm-up quiz of the next topic** (5 random questions) and the self-check at the end
  of the topic itself. Aim for 6–10 per topic.
- `@answer` is the 1-based index of the correct option. The app does not shuffle options, so **spread the correct
  option over positions 1–4** (the validator warns when more than half of a file's 8+ answers share one position), and
  never refer to options by position in `@explain` ("Option 3"): refer to their content.
- `card` blocks are interview Q&A flashcards for theory tracks. Aim for 10–20 per chapter. Answers in Hinglish, crisp,
  the way you would say them in an interview.

## 7. Diagrams

A fenced block with language `mermaid` is rendered as a diagram (Mermaid is loaded only when a page has one).
Keep diagrams small. For DSA dry runs prefer Markdown tables.
