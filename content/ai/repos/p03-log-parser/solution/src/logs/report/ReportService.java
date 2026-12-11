package logs.report;

import logs.model.Level;
import logs.model.LogEntry;
import logs.parse.LogParser;
import logs.parse.ParseResult;
import logs.store.LogStore;

import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;

/**
 * Entry point: ingest batches of raw log lines, then ask for the per-service report or search entries.
 * ingest and report are synchronized so a report never sees half of a batch.
 */
public final class ReportService {
    private final LogParser parser;
    private final LogStore store;
    private int malformed;

    public ReportService(LogParser parser, LogStore store) {
        this.parser = parser;
        this.store = store;
    }

    /** Parses and stores a batch. Returns how many entries it added; malformed lines are counted, not thrown. */
    public synchronized int ingest(List<String> lines) {
        ParseResult result = parser.parse(lines);
        store.addAll(result.entries());
        malformed += result.malformed();
        return result.entries().size();
    }

    /** Malformed lines seen across every batch so far. */
    public synchronized int malformedLines() {
        return malformed;
    }

    /** One row per service, sorted by service name. Percentiles use the nearest-rank method. */
    public synchronized List<ServiceStats> report() {
        List<ServiceStats> out = new ArrayList<>();
        for (String service : store.services()) {
            int requests = store.requests(service);
            int errors = store.errors(service);
            double errorRate = 100.0 * errors / requests;
            List<Integer> sorted = store.sortedLatencies(service);
            out.add(new ServiceStats(service, requests, errors, errorRate,
                    percentile(sorted, 50), percentile(sorted, 95)));
        }
        return out;
    }

    /** Entries with from <= timestamp < to and a level of at least minLevel, oldest first. */
    public List<LogEntry> find(LocalDateTime from, LocalDateTime to, Level minLevel) {
        List<LogEntry> out = new ArrayList<>();
        for (LogEntry e : store.entries()) {
            if (!e.timestamp().isBefore(from) && e.timestamp().isBefore(to) && e.level().isAtLeast(minLevel)) out.add(e);
        }
        out.sort(Comparator.comparing(LogEntry::timestamp));
        return out;
    }

    /** Nearest rank: the smallest value with at least p% of the values at or below it. sorted must be non-empty. */
    static int percentile(List<Integer> sorted, int p) {
        int rank = (p * sorted.size() + 99) / 100;   // ceil(p/100 * n) without floating point
        return sorted.get(Math.max(rank, 1) - 1);
    }
}
