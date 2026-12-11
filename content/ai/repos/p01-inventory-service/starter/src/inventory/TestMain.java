package inventory;

import inventory.repo.InMemoryInventoryRepository;
import inventory.service.InsufficientStockException;
import inventory.service.InventoryService;
import inventory.support.Metrics;
import inventory.support.MutableClock;

import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Objects;
import java.util.concurrent.atomic.AtomicInteger;

/** Plain-JDK test runner: prints PASS/FAIL per test and a summary. No JUnit needed. */
public final class TestMain {
    private static int passed;
    private static int failed;

    public static void main(String[] args) {
        // Basics
        test("receive_increases_available", TestMain::receiveIncreasesAvailable);
        test("reserve_reduces_available", TestMain::reserveReducesAvailable);
        test("reserve_rejects_when_insufficient", TestMain::reserveRejectsWhenInsufficient);
        test("reserve_rejects_non_positive_qty", TestMain::reserveRejectsNonPositiveQty);
        test("low_stock_is_sorted_by_sku", TestMain::lowStockIsSortedBySku);
        test("concurrent_reserves_never_oversell", TestMain::concurrentReservesNeverOversell);
        // Part 1: bugs
        test("confirm_ships_reserved_stock", TestMain::confirmShipsReservedStock);
        test("release_returns_every_line", TestMain::releaseReturnsEveryLine);
        test("low_stock_includes_items_at_threshold", TestMain::lowStockIncludesItemsAtThreshold);
        // Part 2: reservation expiry
        test("expire_releases_stale_reservations", TestMain::expireReleasesStaleReservations);
        test("expire_keeps_fresh_reservations", TestMain::expireKeepsFreshReservations);
        test("reserve_ignores_stale_holds", TestMain::reserveIgnoresStaleHolds);
        // Part 3: performance
        test("available_reads_constant_records", TestMain::availableReadsConstantRecords);
        test("reserved_totals_stay_correct_on_every_path", TestMain::reservedTotalsStayCorrect);

        System.out.println(passed + " passed, " + failed + " failed");
        if (failed > 0) System.exit(1);
    }

    // ---- fixture ----

    private record Fixture(MutableClock clock, Metrics metrics, InventoryService inventory) {}

    private static Fixture fixture() {
        MutableClock clock = new MutableClock(Instant.parse("2026-12-11T10:00:00Z"), ZoneOffset.UTC);
        Metrics metrics = new Metrics();
        InventoryService inventory = new InventoryService(clock, new InMemoryInventoryRepository(metrics), Duration.ofMinutes(15));
        inventory.addProduct("KB-01", "Keyboard", 2);
        inventory.addProduct("MS-01", "Mouse", 5);
        inventory.addProduct("HD-01", "Headset", 1);
        return new Fixture(clock, metrics, inventory);
    }

    // ---- basics ----

    private static void receiveIncreasesAvailable() {
        InventoryService inv = fixture().inventory();
        inv.receive("KB-01", 10);
        inv.receive("KB-01", 5);
        assertEquals(15, inv.available("KB-01"), "available after two deliveries");
    }

    private static void reserveReducesAvailable() {
        InventoryService inv = fixture().inventory();
        inv.receive("KB-01", 10);
        inv.reserve("order-1", "KB-01", 3);
        assertEquals(7, inv.available("KB-01"), "available after reserving 3");
    }

    private static void reserveRejectsWhenInsufficient() {
        InventoryService inv = fixture().inventory();
        inv.receive("KB-01", 2);
        assertThrows(InsufficientStockException.class, () -> inv.reserve("order-1", "KB-01", 3));
        assertEquals(2, inv.available("KB-01"), "a failed reserve must not change stock");
    }

    private static void reserveRejectsNonPositiveQty() {
        InventoryService inv = fixture().inventory();
        inv.receive("KB-01", 2);
        assertThrows(IllegalArgumentException.class, () -> inv.reserve("order-1", "KB-01", 0));
        assertThrows(IllegalArgumentException.class, () -> inv.reserve("order-1", "KB-01", -1));
    }

    private static void confirmShipsReservedStock() {
        InventoryService inv = fixture().inventory();
        inv.receive("KB-01", 10);
        inv.reserve("order-1", "KB-01", 4);
        inv.confirm("order-1");
        assertEquals(6, inv.available("KB-01"), "available after shipping 4");
        assertThrows(java.util.NoSuchElementException.class, () -> inv.confirm("order-1"));
    }

    private static void lowStockIsSortedBySku() {
        InventoryService inv = fixture().inventory();
        inv.receive("KB-01", 100);
        // MS-01 and HD-01 have no stock at all.
        assertEquals(List.of("HD-01", "MS-01"), inv.lowStock(), "low stock");
    }

    private static void concurrentReservesNeverOversell() throws InterruptedException {
        InventoryService inv = fixture().inventory();
        inv.receive("HD-01", 5);
        AtomicInteger ok = new AtomicInteger();
        AtomicInteger rejected = new AtomicInteger();
        Thread[] threads = new Thread[8];
        for (int i = 0; i < threads.length; i++) {
            String order = "order-" + i;
            threads[i] = new Thread(() -> {
                try {
                    inv.reserve(order, "HD-01", 1);
                    ok.incrementAndGet();
                } catch (InsufficientStockException e) {
                    rejected.incrementAndGet();
                }
            });
            threads[i].start();
        }
        for (Thread t : threads) t.join();
        assertEquals(5, ok.get(), "successful reserves");
        assertEquals(3, rejected.get(), "rejected reserves");
        assertEquals(0, inv.available("HD-01"), "available after the race");
    }

    // ---- Part 1 ----

    private static void releaseReturnsEveryLine() {
        InventoryService inv = fixture().inventory();
        inv.receive("KB-01", 10);
        inv.receive("MS-01", 10);
        inv.reserve("order-1", "KB-01", 2);
        inv.reserve("order-1", "MS-01", 3);
        inv.release("order-1");
        assertEquals(10, inv.available("KB-01"), "keyboards after release");
        assertEquals(10, inv.available("MS-01"), "mice after release");
    }

    private static void lowStockIncludesItemsAtThreshold() {
        InventoryService inv = fixture().inventory();
        inv.receive("KB-01", 2);   // threshold 2: exactly at the threshold counts as low
        inv.receive("MS-01", 6);   // threshold 5: above it
        inv.receive("HD-01", 9);   // threshold 1: above it
        assertEquals(List.of("KB-01"), inv.lowStock(), "low stock");
    }

    // ---- Part 2 ----

    private static void expireReleasesStaleReservations() {
        Fixture f = fixture();
        InventoryService inv = f.inventory();
        inv.receive("KB-01", 10);
        inv.reserve("order-1", "KB-01", 4);
        f.clock().advance(Duration.ofMinutes(15));   // exactly the TTL: the hold has expired
        assertEquals(1, inv.expireStale(), "released holds");
        assertEquals(10, inv.available("KB-01"), "available after expiry");
    }

    private static void expireKeepsFreshReservations() {
        Fixture f = fixture();
        InventoryService inv = f.inventory();
        inv.receive("KB-01", 10);
        inv.reserve("order-1", "KB-01", 4);
        f.clock().advance(Duration.ofMinutes(10));
        inv.reserve("order-2", "KB-01", 1);
        f.clock().advance(Duration.ofMinutes(5));    // order-1 is 15 min old, order-2 only 5
        assertEquals(1, inv.expireStale(), "released holds");
        assertEquals(9, inv.available("KB-01"), "order-2 still holds 1");
    }

    private static void reserveIgnoresStaleHolds() {
        Fixture f = fixture();
        InventoryService inv = f.inventory();
        inv.receive("HD-01", 3);
        inv.reserve("order-1", "HD-01", 3);
        f.clock().advance(Duration.ofMinutes(20));
        inv.reserve("order-2", "HD-01", 2);          // must not fail because of order-1's stale hold
        assertEquals(1, inv.available("HD-01"), "available after the new reserve");
    }

    // ---- Part 3 ----

    private static void availableReadsConstantRecords() {
        Fixture f = fixture();
        InventoryService inv = f.inventory();
        inv.receive("MS-01", 100_000);
        for (int i = 0; i < 5_000; i++) inv.reserve("bulk-" + i, "MS-01", 1);
        inv.receive("KB-01", 10);
        f.metrics().reset();
        for (int i = 0; i < 100; i++) inv.available("KB-01");
        long reads = f.metrics().reads();
        if (reads > 100) throw new AssertionError("100 calls to available() read " + reads + " reservation records; expected at most 100");
    }

    private static void reservedTotalsStayCorrect() {
        Fixture f = fixture();
        InventoryService inv = f.inventory();
        inv.receive("KB-01", 20);
        inv.reserve("a", "KB-01", 2);
        inv.reserve("b", "KB-01", 3);
        inv.reserve("c", "KB-01", 4);
        inv.release("a");
        inv.confirm("b");
        assertEquals(13, inv.available("KB-01"), "after release and confirm");
        f.clock().advance(Duration.ofMinutes(15));
        inv.expireStale();
        assertEquals(17, inv.available("KB-01"), "after c expired");
        inv.reserve("d", "KB-01", 17);
        assertEquals(0, inv.available("KB-01"), "after reserving everything");
    }

    // ---- tiny harness ----

    @FunctionalInterface
    private interface Body {
        void run() throws Exception;
    }

    private static void test(String name, Body body) {
        try {
            body.run();
            passed++;
            System.out.println("PASS " + name);
        } catch (Throwable t) {
            failed++;
            System.out.println("FAIL " + name + ": " + t);
        }
    }

    private static void assertEquals(Object expected, Object actual, String what) {
        if (!Objects.equals(expected, actual)) throw new AssertionError(what + ": expected " + expected + " but was " + actual);
    }

    private static void assertThrows(Class<? extends Throwable> type, Body body) {
        try {
            body.run();
        } catch (Throwable t) {
            if (type.isInstance(t)) return;
            throw new AssertionError("expected " + type.getSimpleName() + " but got " + t);
        }
        throw new AssertionError("expected " + type.getSimpleName() + " but nothing was thrown");
    }
}
