package logs.model;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Objects;

/**
 * One parsed log entry. detail holds the entry's continuation lines (for example a stack trace), stripped of their
 * leading whitespace; it is empty for a one-line entry.
 */
public record LogEntry(LocalDateTime timestamp, Level level, String service, int latencyMs, String message,
                       List<String> detail) {
    public LogEntry {
        Objects.requireNonNull(timestamp, "timestamp");
        Objects.requireNonNull(level, "level");
        Objects.requireNonNull(service, "service");
        Objects.requireNonNull(message, "message");
        if (latencyMs < 0) throw new IllegalArgumentException("latencyMs must be >= 0");
        detail = List.copyOf(detail);
    }

    public boolean isError() {
        return level == Level.ERROR;
    }
}
