# Text Search Index (solution)

All 16 tests pass:

```
javac -d out $(find src -name "*.java") && java -cp out search.TestMain
```

## What changed from the starter

1. **Part 1.**
   - `Tokenizer` split only on spaces and kept the case, so `"Java,"` and `"java"` were different terms and a query
     never matched them. It now lower-cases with `Locale.ROOT` and splits on anything that is not a letter or digit
     (`[^\p{L}\p{N}]+`). Index and query both go through the tokenizer, so they stay in step.
   - `SearchEngine.index` ignored the old version of a document on update. `InvertedIndex.add` merges term
     frequencies, so the old postings stayed (a removed word still matched) and words in both versions counted twice.
     `index` now removes the previous version's postings (`store.put(doc).ifPresent(index::remove)`) before adding.
2. **Part 2.** `termsWithPrefix` reads the sorted dictionary with
   `subMap(prefix, true, prefix + Character.MAX_VALUE, false)`. `search` turns `word*` into one posting list: the
   merged postings of every expansion, term frequencies summed.
3. **Part 3.** `search` no longer loops over every document. It builds one posting list per distinct query word,
   sorts them by size, walks the shortest one and only probes the others for those doc ids. The cost is now about
   (shortest list) x (number of words) instead of (all documents).
