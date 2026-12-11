# Inventory Service (solution)

All 14 tests pass:

```
javac -d out $(find src -name "*.java") && java -cp out inventory.TestMain
```

## What changed from the starter

1. **Part 1.**
   - `InMemoryInventoryRepository.reservationsForOrder` returned the repository's live list. `release()` and
     `confirm()` loop over that list while `removeReservation` removes from it: one line throws
     `ConcurrentModificationException`, two lines silently skip the second. It now returns a copy (`List.copyOf`).
   - `lowStock()` used `<`; "at or below the threshold" is `<=`.
2. **Part 2.** `expireStale()` removes every hold with `now >= createdAt + reservationTtl`, and `reserve()` calls it
   before checking availability.
3. **Part 3.** The repository keeps a running `reservedBySku` total, updated in `addReservation` and
   `removeReservation` (the only two places a reservation appears or disappears), so `reservedQty` is O(1).
   Because confirm, release and expiry all go through `removeReservation`, the total stays right on every path.
