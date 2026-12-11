package matching;

import matching.book.Level;
import matching.book.OrderBook;
import matching.engine.MatchingEngine;
import matching.engine.SubmitResult;
import matching.model.Side;
import matching.model.Trade;
import matching.support.Metrics;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.ArrayList;
import java.util.List;
import java.util.Objects;
import java.util.Optional;
import java.util.concurrent.atomic.AtomicInteger;

import static matching.model.Side.BUY;
import static matching.model.Side.SELL;

/** Plain-JDK test runner: prints PASS/FAIL per test and a summary. No JUnit needed. */
public final class TestMain {
    private static int passed;
    private static int failed;

    public static void main(String[] args) {
        // Basics
        test("non_crossing_orders_rest_on_book", TestMain::nonCrossingOrdersRestOnBook);
        test("buy_sweeps_levels_at_resting_prices", TestMain::buySweepsLevelsAtRestingPrices);
        test("rejects_invalid_orders", TestMain::rejectsInvalidOrders);
        test("depth_lists_best_levels_first", TestMain::depthListsBestLevelsFirst);
        test("concurrent_sells_fill_each_bid_once", TestMain::concurrentSellsFillEachBidOnce);
        // Part 1: bugs
        test("same_price_fills_oldest_first", TestMain::samePriceFillsOldestFirst);
        test("partial_fill_keeps_remainder_on_book", TestMain::partialFillKeepsRemainderOnBook);
        test("partially_filled_order_keeps_its_place", TestMain::partiallyFilledOrderKeepsItsPlace);
        // Part 2: cancel
        test("cancel_removes_resting_order", TestMain::cancelRemovesRestingOrder);
        test("cancel_cleans_up_empty_level", TestMain::cancelCleansUpEmptyLevel);
        test("cancel_returns_false_for_filled_or_unknown", TestMain::cancelReturnsFalseForFilledOrUnknown);
        // Part 3: performance
        test("matching_touches_few_levels", TestMain::matchingTouchesFewLevels);
        test("resting_orders_touch_few_levels", TestMain::restingOrdersTouchFewLevels);
        test("same_price_different_scale_is_one_level", TestMain::samePriceDifferentScaleIsOneLevel);
        test("book_stays_consistent_after_mixed_activity", TestMain::bookStaysConsistentAfterMixedActivity);

        System.out.println(passed + " passed, " + failed + " failed");
        if (failed > 0) System.exit(1);
    }

    // ---- fixture ----

    private record Fixture(Metrics metrics, MatchingEngine engine) {}

    private static Fixture fixture() {
        Metrics metrics = new Metrics();
        return new Fixture(metrics, new MatchingEngine(new OrderBook(metrics)));
    }

    private static BigDecimal p(String price) {
        return new BigDecimal(price);
    }

    // ---- basics ----

    private static void nonCrossingOrdersRestOnBook() {
        MatchingEngine e = fixture().engine();
        SubmitResult buy = e.submit(BUY, p("99.00"), 5);
        SubmitResult sell = e.submit(SELL, p("101.00"), 5);
        assertEquals(List.of(), fmt(buy.trades()), "trades of the buy");
        assertEquals(List.of(), fmt(sell.trades()), "trades of the sell");
        assertEquals(5, sell.restingQty(), "resting qty of the sell");
        assertEquals("99.00", price(e.bestBid()), "best bid");
        assertEquals("101.00", price(e.bestAsk()), "best ask");
    }

    private static void buySweepsLevelsAtRestingPrices() {
        MatchingEngine e = fixture().engine();
        e.submit(SELL, p("100.00"), 3);                       // #1
        e.submit(SELL, p("101.00"), 3);                       // #2
        SubmitResult buy = e.submit(BUY, p("101.00"), 10);    // #3: pays 100.00 for the first 3
        assertEquals(List.of("buy#3 sell#1 3@100.00", "buy#3 sell#2 3@101.00"), fmt(buy.trades()), "trades");
        assertEquals(4, buy.restingQty(), "resting qty of the buy");
        assertEquals("101.00", price(e.bestBid()), "best bid");
        assertEquals("none", price(e.bestAsk()), "best ask");
    }

    private static void rejectsInvalidOrders() {
        MatchingEngine e = fixture().engine();
        assertThrows(IllegalArgumentException.class, () -> e.submit(BUY, p("100.00"), 0));
        assertThrows(IllegalArgumentException.class, () -> e.submit(BUY, p("100.00"), -3));
        assertThrows(IllegalArgumentException.class, () -> e.submit(BUY, p("0.00"), 1));
        assertThrows(IllegalArgumentException.class, () -> e.submit(SELL, p("-1.00"), 1));
        assertThrows(IllegalArgumentException.class, () -> e.submit(SELL, p("100.005"), 1));
        assertThrows(NullPointerException.class, () -> e.submit(null, p("100.00"), 1));
        assertThrows(NullPointerException.class, () -> e.submit(BUY, null, 1));
        assertEquals("none", price(e.bestBid()), "best bid");
        assertEquals("none", price(e.bestAsk()), "best ask");
    }

    private static void depthListsBestLevelsFirst() {
        MatchingEngine e = fixture().engine();
        e.submit(BUY, p("99.00"), 1);
        e.submit(BUY, p("100.00"), 2);
        e.submit(BUY, p("98.00"), 4);
        e.submit(BUY, p("100.00"), 3);
        e.submit(SELL, p("102.00"), 5);
        e.submit(SELL, p("101.00"), 6);
        assertEquals(List.of("100.00x5(2)", "99.00x1(1)", "98.00x4(1)"), depth(e, BUY, 10), "bid depth");
        assertEquals(List.of("100.00x5(2)", "99.00x1(1)"), depth(e, BUY, 2), "bid depth, 2 levels");
        assertEquals(List.of("101.00x6(1)", "102.00x5(1)"), depth(e, SELL, 10), "ask depth");
    }

    private static void concurrentSellsFillEachBidOnce() throws InterruptedException {
        MatchingEngine e = fixture().engine();
        for (int i = 0; i < 5; i++) e.submit(BUY, p("100.00"), 1);
        AtomicInteger traded = new AtomicInteger();
        Thread[] threads = new Thread[8];
        for (int i = 0; i < threads.length; i++) {
            threads[i] = new Thread(() -> {
                for (Trade t : e.submit(SELL, p("100.00"), 1).trades()) traded.addAndGet(t.quantity());
            });
            threads[i].start();
        }
        for (Thread t : threads) t.join();
        assertEquals(5, traded.get(), "units traded");
        assertEquals("none", price(e.bestBid()), "best bid after the race");
        assertEquals(List.of("100.00x3(3)"), depth(e, SELL, 10), "unfilled sells rest on the book");
    }

    // ---- Part 1 ----

    private static void samePriceFillsOldestFirst() {
        MatchingEngine e = fixture().engine();
        e.submit(SELL, p("101.00"), 5);                       // #1
        e.submit(SELL, p("101.00"), 5);                       // #2, same price, arrived later
        SubmitResult buy = e.submit(BUY, p("101.00"), 5);     // #3
        assertEquals(List.of("buy#3 sell#1 5@101.00"), fmt(buy.trades()), "the older sell trades first");
        assertEquals(List.of("101.00x5(1)"), depth(e, SELL, 10), "ask depth");
    }

    private static void partialFillKeepsRemainderOnBook() {
        MatchingEngine e = fixture().engine();
        e.submit(SELL, p("100.00"), 10);                      // #1
        SubmitResult small = e.submit(BUY, p("100.00"), 4);   // #2
        assertEquals(List.of("buy#2 sell#1 4@100.00"), fmt(small.trades()), "first trades");
        assertEquals(List.of("100.00x6(1)"), depth(e, SELL, 10), "asks after a partial fill");
        SubmitResult big = e.submit(BUY, p("100.00"), 8);     // #3: only 6 are left to buy
        assertEquals(List.of("buy#3 sell#1 6@100.00"), fmt(big.trades()), "second trades");
        assertEquals(2, big.restingQty(), "resting qty of the second buy");
        assertEquals("none", price(e.bestAsk()), "best ask");
        assertEquals("100.00", price(e.bestBid()), "best bid");
    }

    private static void partiallyFilledOrderKeepsItsPlace() {
        MatchingEngine e = fixture().engine();
        e.submit(SELL, p("100.00"), 10);                      // #1
        e.submit(SELL, p("100.00"), 5);                       // #2
        e.submit(BUY, p("100.00"), 4);                        // #3: sell#1 now has 6 left
        SubmitResult buy = e.submit(BUY, p("100.00"), 8);     // #4
        assertEquals(List.of("buy#4 sell#1 6@100.00", "buy#4 sell#2 2@100.00"), fmt(buy.trades()),
                "sell#1 stays at the front of its level");
        assertEquals(List.of("100.00x3(1)"), depth(e, SELL, 10), "ask depth");
    }

    // ---- Part 2 ----

    private static void cancelRemovesRestingOrder() {
        MatchingEngine e = fixture().engine();
        long first = e.submit(BUY, p("100.00"), 5).orderId(); // #1
        e.submit(BUY, p("100.00"), 3);                        // #2
        assertEquals(true, e.cancel(first), "cancel of a resting order");
        assertEquals(List.of("100.00x3(1)"), depth(e, BUY, 10), "bid depth after cancel");
        SubmitResult sell = e.submit(SELL, p("100.00"), 5);   // #3
        assertEquals(List.of("buy#2 sell#3 3@100.00"), fmt(sell.trades()), "a cancelled order never trades");
        assertEquals(2, sell.restingQty(), "resting qty of the sell");
    }

    private static void cancelCleansUpEmptyLevel() {
        MatchingEngine e = fixture().engine();
        long top = e.submit(BUY, p("100.00"), 5).orderId();   // #1
        e.submit(BUY, p("99.00"), 5);                         // #2
        assertEquals(true, e.cancel(top), "cancel of the only order at 100.00");
        assertEquals("99.00", price(e.bestBid()), "best bid");
        assertEquals(List.of("99.00x5(1)"), depth(e, BUY, 10), "bid depth");
        SubmitResult sell = e.submit(SELL, p("99.00"), 2);    // #3
        assertEquals(List.of("buy#2 sell#3 2@99.00"), fmt(sell.trades()), "the sell reaches the 99.00 level");
    }

    private static void cancelReturnsFalseForFilledOrUnknown() {
        MatchingEngine e = fixture().engine();
        long filled = e.submit(SELL, p("100.00"), 5).orderId();  // #1
        long taker = e.submit(BUY, p("100.00"), 5).orderId();    // #2: fills #1 completely, never rests
        assertEquals(false, e.cancel(filled), "cancel of a filled order");
        assertEquals(false, e.cancel(taker), "cancel of an order that never rested");
        assertEquals(false, e.cancel(42), "cancel of an unknown id");
        long partly = e.submit(SELL, p("101.00"), 5).orderId();  // #3
        e.submit(BUY, p("101.00"), 2);                           // #4: #3 has 3 left
        assertEquals(true, e.cancel(partly), "cancel of a partly filled order");
        assertEquals(false, e.cancel(partly), "second cancel of the same order");
        assertEquals("none", price(e.bestAsk()), "best ask");
    }

    // ---- Part 3 ----

    private static void matchingTouchesFewLevels() {
        Fixture f = fixture();
        MatchingEngine e = f.engine();
        for (int i = 0; i < 2_000; i++) e.submit(BUY, BigDecimal.valueOf(10_000 + i, 2), 1);   // 100.00 .. 119.99
        f.metrics().reset();
        int trades = 0;
        for (int i = 0; i < 200; i++) trades += e.submit(SELL, p("1.00"), 1).trades().size();
        long visits = f.metrics().visits();
        assertEquals(200, trades, "trades");
        assertEquals("117.99", price(e.bestBid()), "best bid after 200 fills");
        if (visits > 2_000) {
            throw new AssertionError("200 matching sells visited " + visits + " price levels; expected at most 2000");
        }
    }

    private static void restingOrdersTouchFewLevels() {
        Fixture f = fixture();
        MatchingEngine e = f.engine();
        for (int i = 0; i < 2_000; i++) e.submit(BUY, BigDecimal.valueOf(10_000 + i, 2), 1);   // 100.00 .. 119.99
        f.metrics().reset();
        for (int i = 0; i < 2_000; i++) e.submit(SELL, BigDecimal.valueOf(20_000 + i, 2), 1);  // 200.00 .. 219.99
        long visits = f.metrics().visits();
        assertEquals("200.00", price(e.bestAsk()), "best ask");
        assertEquals(List.of("200.00x1(1)", "200.01x1(1)"), depth(e, SELL, 2), "ask depth");
        if (visits > 10_000) {
            throw new AssertionError("2000 resting sells visited " + visits + " price levels; expected at most 10000");
        }
    }

    private static void samePriceDifferentScaleIsOneLevel() {
        MatchingEngine e = fixture().engine();
        e.submit(BUY, p("100.0"), 5);
        e.submit(BUY, p("100.00"), 3);
        e.submit(BUY, p("100"), 2);
        assertEquals(List.of("100.00x10(3)"), depth(e, BUY, 10), "one level for one price");
        SubmitResult sell = e.submit(SELL, p("100.000"), 10);
        int traded = 0;
        for (Trade t : sell.trades()) traded += t.quantity();
        assertEquals(10, traded, "units traded");
        assertEquals("none", price(e.bestBid()), "best bid");
        assertEquals("none", price(e.bestAsk()), "best ask");
    }

    private static void bookStaysConsistentAfterMixedActivity() {
        MatchingEngine e = fixture().engine();
        e.submit(BUY, p("100.00"), 5);                        // #1
        e.submit(BUY, p("99.50"), 5);                         // #2
        e.submit(BUY, p("100.00"), 2);                        // #3
        e.submit(SELL, p("101.00"), 4);                       // #4
        e.submit(SELL, p("100.50"), 3);                       // #5
        assertEquals(true, e.cancel(1), "cancel #1");
        assertEquals(List.of("100.00x2(1)", "99.50x5(1)"), depth(e, BUY, 10), "bids after cancel");
        SubmitResult sell = e.submit(SELL, p("99.50"), 4);    // #6
        assertEquals(List.of("buy#3 sell#6 2@100.00", "buy#2 sell#6 2@99.50"), fmt(sell.trades()), "sell #6 trades");
        assertEquals(true, e.cancel(5), "cancel #5");
        assertEquals("101.00", price(e.bestAsk()), "best ask after cancel");
        SubmitResult buy = e.submit(BUY, p("101.00"), 6);     // #7
        assertEquals(List.of("buy#7 sell#4 4@101.00"), fmt(buy.trades()), "buy #7 trades");
        assertEquals("none", price(e.bestAsk()), "best ask");
        assertEquals(List.of("101.00x2(1)", "99.50x3(1)"), depth(e, BUY, 10), "bids");
        assertEquals(true, e.cancel(2), "cancel #2");
        assertEquals(true, e.cancel(7), "cancel #7");
        assertEquals("none", price(e.bestBid()), "best bid");
    }

    // ---- formatting helpers ----

    private static String price(BigDecimal price) {
        return price.setScale(2, RoundingMode.UNNECESSARY).toPlainString();
    }

    private static String price(Optional<BigDecimal> price) {
        return price.map(TestMain::price).orElse("none");
    }

    private static List<String> fmt(List<Trade> trades) {
        List<String> out = new ArrayList<>();
        for (Trade t : trades) {
            out.add("buy#" + t.buyOrderId() + " sell#" + t.sellOrderId() + " " + t.quantity() + "@" + price(t.price()));
        }
        return out;
    }

    private static List<String> depth(MatchingEngine e, Side side, int maxLevels) {
        List<String> out = new ArrayList<>();
        for (Level l : e.depth(side, maxLevels)) out.add(price(l.price()) + "x" + l.quantity() + "(" + l.orders() + ")");
        return out;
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
