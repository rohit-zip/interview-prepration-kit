package logs.store;

import logs.model.LogEntry;
import logs.support.Metrics;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;

/** Parsed entries, plus per-service counters and latencies for the report. Thread-safe: every method locks the store. */
public final class LogStore {
    private final List<LogEntry> entries = new ArrayList<>();
    private final Map<String, ServiceLog> byService = new TreeMap<>();
    private final Metrics metrics;

    public LogStore(Metrics metrics) {
        this.metrics = metrics;
    }

    public synchronized void addAll(List<LogEntry> batch) {
        for (LogEntry e : batch) {
            entries.add(e);
            byService.computeIfAbsent(e.service(), k -> new ServiceLog()).add(e);
        }
    }

    /** Every entry in the order it was added. */
    public synchronized List<LogEntry> entries() {
        return List.copyOf(entries);
    }

    /** Service names, sorted. */
    public synchronized List<String> services() {
        return List.copyOf(byService.keySet());
    }

    public synchronized int requests(String service) {
        return log(service).requests;
    }

    public synchronized int errors(String service) {
        return log(service).errors;
    }

    /** The service's latencies in ascending order (read-only). */
    public synchronized List<Integer> sortedLatencies(String service) {
        ServiceLog log = log(service);
        if (log.sorted == null) {                    // sort only when new latencies arrived since the last sort
            List<Integer> copy = new ArrayList<>(log.latencies);
            Collections.sort(copy);
            metrics.recordSort(copy.size());
            log.sorted = Collections.unmodifiableList(copy);
        }
        return log.sorted;
    }

    private ServiceLog log(String service) {
        ServiceLog log = byService.get(service);
        if (log == null) throw new IllegalArgumentException("Unknown service " + service);
        return log;
    }

    private static final class ServiceLog {
        int requests;
        int errors;
        final List<Integer> latencies = new ArrayList<>();   // arrival order
        List<Integer> sorted;                                // cached ascending copy; null when stale

        void add(LogEntry e) {
            requests++;
            if (e.isError()) errors++;
            latencies.add(e.latencyMs());
            sorted = null;
        }
    }
}
