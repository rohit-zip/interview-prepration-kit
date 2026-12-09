# Content format

Every topic is one Markdown file under `content/<track>/`. The shell (`index.html` + `assets/js/app.js`) fetches the
file only when the topic is opened. Adding a topic never needs a change to the shell:

1. Write the file in the format below.
2. In `data/syllabus.json`, set `"ready": true` on the topic (the `file` path is already there).
3. Run `node tools/validate.mjs` (checks ids, Java compiles, SQL runs) and fix anything it reports.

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
- Types: `tip`, `note`, `warn`, `interview` (callouts, rendered in place), `tutorial`, `practice`, `quiz`, `card`, `sql`.
- `tutorial`, `practice` and `sql` take the **question id from `data/syllabus.json`**. Every id must exist there.
- Inside `practice`, `quiz`, `card` and `sql`, fields start with a line `@field` (lowercase, at the start of the line).
  The rest of that line and all following lines up to the next `@field` belong to the field. Field values are Markdown.
- `tutorial` and callout bodies are plain Markdown (no fields).
- Directive order in the file does not matter. The page always shows: concept → tutorial questions → practice set,
  in the order the syllabus lists the questions.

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

## 4. Java code rules

- Solutions use the LeetCode method signature inside `class Solution { ... }` (or the LeetCode design class name,
  e.g. `class LRUCache`). No `package` line. No `public` on the top-level class is needed.
- `java.util.*`, `java.util.function.*` and `java.util.stream.*` are imported automatically by the checker; you may
  write imports yourself too. `ListNode`, `TreeNode` and `Node` stubs (LeetCode definitions) are provided.
- Every ```java block that declares a class/interface/record/enum **must compile** (`tools/validate.mjs` checks it).
  Short statement-only snippets are wrapped in a method and checked too, but only warn.
- To skip the check for a deliberately partial snippet, write the fence as ```` ```java nocheck ````.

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
- `@answer` is the 1-based index of the correct option.
- `card` blocks are interview Q&A flashcards for theory tracks. Aim for 10–20 per chapter. Answers in Hinglish, crisp,
  the way you would say them in an interview.

## 7. Diagrams

A fenced block with language `mermaid` is rendered as a diagram (Mermaid is loaded only when a page has one).
Keep diagrams small. For DSA dry runs prefer Markdown tables.
