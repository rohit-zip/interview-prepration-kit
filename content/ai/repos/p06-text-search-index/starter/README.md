# Text Search Index (starter)

A small in-memory full-text search. Documents (id, title, body) are split into terms by a **tokenizer** and stored in
an **inverted index**: term -> posting list (docId -> term frequency). A query is a list of words with AND semantics;
a document's score is the sum of the term frequencies of the query words, and results are sorted by score (highest
first), ties by doc id. Indexing a document with an existing id replaces it; documents can be deleted.

## Layout

```
src/search/
  model/      Document, SearchHit (records)
  index/      Tokenizer (text -> terms), InvertedIndex (sorted term dictionary -> postings)
  store/      DocumentStore (the documents by id)
  engine/     SearchEngine (index, delete, search; all public methods synchronized)
  support/    Metrics (counts documents/postings a query examines)
  TestMain.java   plain-JDK test runner: PASS/FAIL per test, then a summary
```

## Run the tests

```
javac -d out $(find src -name "*.java") && java -cp out search.TestMain
```

Or open this folder in IntelliJ IDEA, mark `src` as Sources Root and run `TestMain`.
Right now 7 tests pass and 9 fail.

## Your task

1. **Part 1, bugs.** `tokenizer_lowercases_and_splits_on_punctuation`, `search_matches_across_case_and_punctuation`,
   `update_forgets_removed_words` and `update_keeps_scores_exact` fail. Find the causes and fix them.
2. **Part 2, feature.** Support prefix words in a query: `jav*` matches every term that starts with `jav` (java,
   javadoc, javascript), and its score is the sum of the term frequencies of all those terms in the document.
   Implement `InvertedIndex.termsWithPrefix(prefix)` (sorted) and use it in `SearchEngine.search`. Tests:
   `terms_with_prefix_come_from_dictionary`, `prefix_query_matches_every_expansion`, `prefix_query_combines_with_and`.
3. **Part 3, performance.** `search` looks at every stored document, even when a query word appears in only three of
   them. Make it examine only posting lists (`rare_term_query_examines_few_postings`,
   `and_query_starts_from_shortest_list`) without changing any result (`and_query_results_unchanged` and all the
   other tests).

Keep the public API of `SearchEngine` and `InvertedIndex` the same. Use the AI assistant, but read and run everything
it suggests.
