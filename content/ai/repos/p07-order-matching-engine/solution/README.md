# Order Matching Engine (solution)

All 15 tests pass:

```
javac -d out $(find src -name "*.java") && java -cp out matching.TestMain
```

## What changed from the starter

1. **Part 1.**
   - `PriceLevel.add` used `ArrayDeque.push`, which adds at the **head**, while `first()` / `removeFirst()` read the
     head too: the level was a stack, so the newest order at a price traded first. It now uses `addLast`, so the
     level is a FIFO queue (time priority).
   - `MatchingEngine.submit` reduced the incoming order but never the resting one. A fully used resting order was
     removed, but a partly filled one stayed on the book with its old quantity. It now calls `resting.fill(qty)` and
     removes the resting order when `resting.isFilled()`. The order is updated in place, so it keeps its place at
     the front of its level.
2. **Part 2.** `OrderBook` keeps an id index (`Map<Long, Order>`), filled in `add` and cleaned in `removeBest`
   (a fully filled order leaves the index too). `cancel` looks the order up, removes it from its level, removes the
   level if it is now empty, and returns `false` when the id is not in the index.
3. **Part 3.** Each side is a `TreeMap<BigDecimal, PriceLevel>` sorted best first (bids with a reverse comparator),
   so the best level is `firstEntry()` and the level for a price is `get`/`computeIfAbsent`: O(log L) instead of a
   scan of every level. `TreeMap` compares keys with `compareTo`, so `100.0` and `100.00` stay one level; a
   `HashMap<BigDecimal, ...>` would split them because `BigDecimal.equals` compares the scale too.
