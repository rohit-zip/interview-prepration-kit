package logs;

import logs.model.Level;
import logs.model.LogEntry;
import logs.parse.LogParser;
import logs.report.ReportService;
import logs.report.ServiceStats;
import logs.store.LogStore;
import logs.support.Metrics;

import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Objects;

/** Plain-JDK test runner: prints PASS/FAIL per test and a summary. No JUnit needed. */
public final class TestMain {
    private static int passed;
    private static int failed;

    public static void main(String[] args) {
        // Basics
        test("parses_a_valid_line", TestMain::parsesAValidLine);
        test("malformed_lines_are_counted_and_skipped", TestMain::malformedLinesAreCountedAndSkipped);
        test("blank_lines_are_ignored", TestMain::blankLinesAreIgnored);
        test("report_counts_requests_per_service", TestMain::reportCountsRequestsPerService);
        test("percentiles_use_nearest_rank", TestMain::percentilesUseNearestRank);
        test("find_filters_by_level_and_half_open_range", TestMain::findFiltersByLevelAndRange);
        // Part 1: bugs
        test("parses_afternoon_timestamps", TestMain::parsesAfternoonTimestamps);
        test("time_range_finds_lunch_hour_entries", TestMain::timeRangeFindsLunchHourEntries);
        test("error_rate_is_a_percentage", TestMain::errorRateIsAPercentage);
        // Part 2: multi-line entries
        test("continuation_lines_are_recognised", TestMain::continuationLinesAreRecognised);
        test("stack_trace_attaches_to_previous_entry", TestMain::stackTraceAttachesToPreviousEntry);
        test("orphan_continuation_lines_are_malformed", TestMain::orphanContinuationLinesAreMalformed);
        // Part 3: performance
        test("repeated_reports_sort_each_service_once", TestMain::repeatedReportsSortEachServiceOnce);
        test("new_lines_resort_only_their_service", TestMain::newLinesResortOnlyTheirService);
        test("report_sees_lines_added_after_a_report", TestMain::reportSeesLinesAddedAfterAReport);

        System.out.println(passed + " passed, " + failed + " failed");
        if (failed > 0) System.exit(1);
    }

    // ---- fixture ----

    private record Fixture(Metrics metrics, ReportService logs) {}

    private static Fixture fixture() {
        Metrics metrics = new Metrics();
        return new Fixture(metrics, new ReportService(new LogParser(), new LogStore(metrics)));
    }

    /** A well-formed line on 2026-12-11; time is "HH:mm:ss.SSS". */
    private static String line(String time, String level, String service, int latencyMs, String msg) {
        return "2026-12-11 " + time + " " + level + " " + service + " latency=" + latencyMs + "ms msg=\"" + msg + "\"";
    }

    private static LocalDateTime at(int hour, int minute, int second, int millis) {
        return LocalDateTime.of(2026, 12, 11, hour, minute, second, millis * 1_000_000);
    }

    private static final LocalDateTime DAY_START = at(0, 0, 0, 0);
    private static final LocalDateTime DAY_END = DAY_START.plusDays(1);

    private static List<LogEntry> all(ReportService logs) {
        return logs.find(DAY_START, DAY_END, Level.DEBUG);
    }

    private static ServiceStats stats(ReportService logs, String service) {
        for (ServiceStats s : logs.report()) if (s.service().equals(service)) return s;
        throw new AssertionError("no report row for " + service);
    }

    /** 2,000 INFO lines for each of orders, payments and users, from 09:00:00 on, one per second. */
    private static List<String> bulkLines() {
        List<String> lines = new ArrayList<>();
        String[] services = {"orders", "payments", "users"};
        for (int i = 0; i < 2_000; i++) {
            String time = String.format(Locale.ROOT, "%02d:%02d:%02d.000", 9 + i / 3600, (i / 60) % 60, i % 60);
            for (int s = 0; s < services.length; s++) {
                lines.add(line(time, "INFO", services[s], (i * 37 + s * 101) % 1000 + 1, "ok"));
            }
        }
        return lines;
    }

    // ---- basics ----

    private static void parsesAValidLine() {
        ReportService logs = fixture().logs();
        assertEquals(1, logs.ingest(List.of(line("09:15:02.250", "INFO", "orders", 42, "order created"))), "entries added");
        LogEntry e = all(logs).get(0);
        assertEquals(at(9, 15, 2, 250), e.timestamp(), "timestamp");
        assertEquals(Level.INFO, e.level(), "level");
        assertEquals("orders", e.service(), "service");
        assertEquals(42, e.latencyMs(), "latency");
        assertEquals("order created", e.message(), "message");
        assertEquals(List.of(), e.detail(), "detail");
    }

    private static void malformedLinesAreCountedAndSkipped() {
        ReportService logs = fixture().logs();
        int added = logs.ingest(List.of(
                line("09:00:00.000", "INFO", "orders", 10, "first"),
                "starting worker pool",
                line("09:00:01.000", "FATAL", "orders", 10, "unknown level"),
                "2026-12-11 09:00:02.000 INFO orders latency=fastms msg=\"bad latency\"",
                "2026-12-11 09:00:03.000 INFO orders latency=5ms msg=no quotes",
                line("09:00:04.000", "WARN", "orders", 20, "last")));
        assertEquals(2, added, "entries added");
        assertEquals(4, logs.malformedLines(), "malformed lines");
        logs.ingest(List.of("garbage"));
        assertEquals(5, logs.malformedLines(), "malformed lines across batches");
    }

    private static void blankLinesAreIgnored() {
        ReportService logs = fixture().logs();
        assertEquals(1, logs.ingest(List.of("", "   ", line("10:00:00.000", "INFO", "users", 7, "login"))), "entries added");
        assertEquals(0, logs.malformedLines(), "malformed lines");
    }

    private static void reportCountsRequestsPerService() {
        ReportService logs = fixture().logs();
        logs.ingest(List.of(
                line("09:00:00.000", "INFO", "users", 30, "a"),
                line("09:00:01.000", "INFO", "orders", 10, "b"),
                line("09:00:02.000", "INFO", "payments", 50, "c"),
                line("09:00:03.000", "INFO", "orders", 20, "d"),
                line("09:00:04.000", "INFO", "payments", 70, "e"),
                line("09:00:05.000", "DEBUG", "orders", 30, "f")));
        List<String> rows = new ArrayList<>();
        for (ServiceStats s : logs.report()) rows.add(s.line());
        assertEquals(List.of(
                "orders requests=3 errors=0 errorRate=0.0% p50=20ms p95=30ms",
                "payments requests=2 errors=0 errorRate=0.0% p50=50ms p95=70ms",
                "users requests=1 errors=0 errorRate=0.0% p50=30ms p95=30ms"), rows, "report");
    }

    private static void percentilesUseNearestRank() {
        ReportService logs = fixture().logs();
        List<String> lines = new ArrayList<>();
        for (int i = 0; i < 20; i++) {
            int value = ((i * 7) % 20 + 1) * 10;    // 10..200, shuffled
            lines.add(line(String.format(Locale.ROOT, "10:00:%02d.000", i), "INFO", "search", value, "q"));
        }
        logs.ingest(lines);
        ServiceStats s = stats(logs, "search");
        assertEquals(100, s.p50Ms(), "p50 of 10..200");
        assertEquals(190, s.p95Ms(), "p95 of 10..200");
    }

    private static void findFiltersByLevelAndRange() {
        ReportService logs = fixture().logs();
        logs.ingest(List.of(
                line("09:00:00.000", "INFO", "orders", 10, "a"),
                line("10:00:00.000", "ERROR", "orders", 10, "c"),
                line("09:30:00.000", "WARN", "orders", 10, "b"),
                line("10:30:00.000", "ERROR", "orders", 10, "d")));
        assertEquals(List.of("b", "c"), messages(logs.find(at(9, 30, 0, 0), at(10, 30, 0, 0), Level.WARN)),
                "WARN+ from 09:30 (inclusive) to 10:30 (exclusive)");
        assertEquals(List.of("c", "d"), messages(logs.find(at(9, 0, 0, 0), at(11, 0, 0, 0), Level.ERROR)), "ERROR only");
    }

    // ---- Part 1 ----

    private static void parsesAfternoonTimestamps() {
        ReportService logs = fixture().logs();
        logs.ingest(List.of(
                line("14:05:09.120", "ERROR", "payments", 230, "card declined"),
                line("23:59:59.999", "INFO", "payments", 15, "nightly sync")));
        assertEquals(0, logs.malformedLines(), "malformed lines");
        List<LocalDateTime> times = new ArrayList<>();
        for (LogEntry e : all(logs)) times.add(e.timestamp());
        assertEquals(List.of(at(14, 5, 9, 120), at(23, 59, 59, 999)), times, "timestamps");
    }

    private static void timeRangeFindsLunchHourEntries() {
        ReportService logs = fixture().logs();
        logs.ingest(List.of(
                line("09:00:00.000", "INFO", "orders", 10, "morning"),
                line("11:58:00.000", "INFO", "orders", 10, "before noon"),
                line("12:00:30.000", "INFO", "orders", 10, "just after noon"),
                line("12:45:10.500", "WARN", "orders", 10, "lunch rush")));
        assertEquals(List.of("just after noon", "lunch rush"), messages(logs.find(at(12, 0, 0, 0), at(13, 0, 0, 0), Level.INFO)),
                "entries from 12:00 to 13:00");
    }

    private static void errorRateIsAPercentage() {
        ReportService logs = fixture().logs();
        logs.ingest(List.of(
                line("09:00:00.000", "INFO", "payments", 100, "ok"),
                line("09:00:01.000", "ERROR", "payments", 300, "card declined"),
                line("09:00:02.000", "INFO", "payments", 200, "ok")));
        assertEquals("payments requests=3 errors=1 errorRate=33.3% p50=200ms p95=300ms", stats(logs, "payments").line(), "report row");
    }

    // ---- Part 2 ----

    private static void continuationLinesAreRecognised() {
        assertEquals(true, LogParser.isContinuation("\tat shop.pay.GatewayClient.charge(GatewayClient.java:88)"), "tab");
        assertEquals(true, LogParser.isContinuation("    wrapped message text"), "spaces");
        assertEquals(false, LogParser.isContinuation(line("09:00:00.000", "INFO", "orders", 10, "x")), "a normal line");
        assertEquals(false, LogParser.isContinuation(""), "empty line");
    }

    private static void stackTraceAttachesToPreviousEntry() {
        ReportService logs = fixture().logs();
        int added = logs.ingest(List.of(
                line("10:00:00.000", "ERROR", "payments", 230, "charge failed"),
                "\tjava.net.SocketTimeoutException: read timed out",
                "\t\tat shop.pay.GatewayClient.charge(GatewayClient.java:88)",
                "\t\tat shop.pay.PaymentService.pay(PaymentService.java:41)",
                line("10:00:01.000", "INFO", "payments", 12, "retry scheduled")));
        assertEquals(2, added, "entries added");
        assertEquals(0, logs.malformedLines(), "malformed lines");
        List<LogEntry> entries = all(logs);
        assertEquals(List.of(
                "java.net.SocketTimeoutException: read timed out",
                "at shop.pay.GatewayClient.charge(GatewayClient.java:88)",
                "at shop.pay.PaymentService.pay(PaymentService.java:41)"), entries.get(0).detail(), "stack trace of the error");
        assertEquals(List.of(), entries.get(1).detail(), "detail of the next entry");
        assertEquals(2, stats(logs, "payments").requests(), "requests");
    }

    private static void orphanContinuationLinesAreMalformed() {
        ReportService logs = fixture().logs();
        int added = logs.ingest(List.of(
                "\tat orphan.Start.main(Start.java:1)",                 // nothing before it
                line("10:00:00.000", "ERROR", "orders", 40, "boom"),
                "\tat ok.Frame.run(Frame.java:2)",
                "this line is garbage",
                "\tat lost.Frame.run(Frame.java:3)"));                  // follows a malformed line
        assertEquals(1, added, "entries added");
        assertEquals(3, logs.malformedLines(), "malformed lines");
        assertEquals(List.of("at ok.Frame.run(Frame.java:2)"), all(logs).get(0).detail(), "detail");
    }

    // ---- Part 3 ----

    private static void repeatedReportsSortEachServiceOnce() {
        Fixture f = fixture();
        ReportService logs = f.logs();
        logs.ingest(bulkLines());
        f.metrics().reset();
        List<ServiceStats> first = logs.report();
        for (int i = 0; i < 49; i++) assertEquals(first, logs.report(), "report " + (i + 2));
        long sorted = f.metrics().sortedValues();
        if (sorted > 6_000) {
            throw new AssertionError("50 reports over 6,000 latencies sorted " + sorted + " values; expected at most 6000");
        }
    }

    private static void newLinesResortOnlyTheirService() {
        Fixture f = fixture();
        ReportService logs = f.logs();
        logs.ingest(bulkLines());
        logs.report();
        f.metrics().reset();
        List<String> more = new ArrayList<>();
        for (int i = 0; i < 10; i++) more.add(line(String.format(Locale.ROOT, "10:00:%02d.000", i), "INFO", "payments", 5, "fast"));
        logs.ingest(more);
        logs.report();
        long sorted = f.metrics().sortedValues();
        if (sorted > 2_010) {
            throw new AssertionError("10 new payments lines made the next report sort " + sorted + " values; expected at most 2010");
        }
    }

    private static void reportSeesLinesAddedAfterAReport() {
        ReportService logs = fixture().logs();
        List<String> first = new ArrayList<>();
        for (int i = 1; i <= 5; i++) first.add(line("09:00:0" + i + ".000", "INFO", "payments", i * 100, "ok"));
        logs.ingest(first);
        assertEquals(500, stats(logs, "payments").p95Ms(), "p95 before");
        List<String> slow = new ArrayList<>();
        for (int i = 1; i <= 5; i++) slow.add(line("09:01:0" + i + ".000", "INFO", "payments", 900, "slow"));
        logs.ingest(slow);
        ServiceStats after = stats(logs, "payments");
        assertEquals(10, after.requests(), "requests after");
        assertEquals(500, after.p50Ms(), "p50 after");
        assertEquals(900, after.p95Ms(), "p95 after");
    }

    // ---- tiny harness ----

    private static List<String> messages(List<LogEntry> entries) {
        List<String> out = new ArrayList<>();
        for (LogEntry e : entries) out.add(e.message());
        return out;
    }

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
}
