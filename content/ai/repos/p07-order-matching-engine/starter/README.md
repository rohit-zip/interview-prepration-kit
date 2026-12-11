# Order Matching Engine (starter)

A limit order book for one instrument. Traders submit **BUY** or **SELL** limit orders with a price (`BigDecimal`,
at most 2 decimals) and a quantity. The engine matches them by **price-time priority**: the best opposite price first
(highest bid, lowest ask) and, within one price, the oldest order first. Every trade happens at the **resting** order's
price. An order can fill partly; whatever is left rests on the book. Order ids come from a sequence counter, so a
smaller id always means an earlier order.

## Layout

```
src/matching/
  model/      Side (enum), Order (remaining quantity goes down as it trades), Trade (record)
  book/       OrderBook (price levels per side), PriceLevel (orders at one price), Level (depth snapshot)
  engine/     MatchingEngine (submit, cancel, best bid/ask, depth), SubmitResult
  support/    Metrics (counts price levels the book looks at)
  TestMain.java   plain-JDK test runner: PASS/FAIL per test, then a summary
```

## Run the tests

```
javac -d out $(find src -name "*.java") && java -cp out matching.TestMain
```

Or open this folder in IntelliJ IDEA, mark `src` as Sources Root and run `TestMain`.
Right now 6 tests pass and 9 fail.

## Your task

1. **Part 1, bugs.** `same_price_fills_oldest_first`, `partial_fill_keeps_remainder_on_book` and
   `partially_filled_order_keeps_its_place` fail. Find the causes and fix them.
2. **Part 2, feature.** Traders must be able to cancel. Implement `MatchingEngine.cancel(orderId)`: it takes a resting
   order (or what is left of a partly filled one) off the book, removes a price level that becomes empty, and returns
   `false` for an order that is filled, already cancelled or unknown. Tests: `cancel_removes_resting_order`,
   `cancel_cleans_up_empty_level`, `cancel_returns_false_for_filled_or_unknown`.
3. **Part 3, performance.** Every match and every new resting order scans all price levels of a side. Make finding the
   best level and the level for a price cheap (`matching_touches_few_levels`, `resting_orders_touch_few_levels`)
   without breaking any other test, including `same_price_different_scale_is_one_level` and
   `book_stays_consistent_after_mixed_activity`.

Keep the public API of `MatchingEngine` the same. Use the AI assistant, but read and run everything it suggests.
