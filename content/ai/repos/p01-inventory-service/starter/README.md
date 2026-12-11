# Inventory Service (starter)

A small stock service for an online shop. Units are **received** into the warehouse, **reserved** for an order,
then either **confirmed** (shipped) or **released** (order cancelled). `available = onHand - reserved`.

## Layout

```
src/inventory/
  model/      Product, Reservation (records)
  repo/       InventoryRepository + InMemoryInventoryRepository
  service/    InventoryService (all business rules), InsufficientStockException
  support/    MutableClock (time for tests), Metrics (counts records a query reads)
  TestMain.java   plain-JDK test runner: PASS/FAIL per test, then a summary
```

## Run the tests

```
javac -d out $(find src -name "*.java") && java -cp out inventory.TestMain
```

Or open this folder in IntelliJ IDEA, mark `src` as Sources Root and run `TestMain`.
Right now 6 tests pass and 8 fail.

## Your task

1. **Part 1, bugs.** `confirm_ships_reserved_stock`, `release_returns_every_line` and
   `low_stock_includes_items_at_threshold` fail. Find the causes and fix them.
2. **Part 2, feature.** Reservations should expire: a hold created at time `t` expires at `t + reservationTtl`.
   Implement `InventoryService.expireStale()` (returns how many holds it released) and make sure stale holds never
   block a new `reserve()`. Tests: `expire_releases_stale_reservations`, `expire_keeps_fresh_reservations`,
   `reserve_ignores_stale_holds`.
3. **Part 3, performance.** `available()` gets slower as reservations pile up. Make it read a constant number of
   records per call (`available_reads_constant_records`) without breaking any other test, including
   `reserved_totals_stay_correct_on_every_path`.

Keep the public API of `InventoryService` the same. Use the AI assistant, but read and run everything it suggests.
