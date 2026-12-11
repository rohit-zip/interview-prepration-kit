package logs.parse;

import logs.model.Level;
import logs.model.LogEntry;

import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Parses application log lines of the form
 * <pre>2026-12-11 14:05:09.120 ERROR payments latency=230ms msg="card declined"</pre>
 * A line that does not match is counted as malformed and skipped; it never stops the batch. Blank lines are ignored.
 * Lines that start with a space or a tab continue the previous entry (stack traces, wrapped messages).
 */
public final class LogParser {
    private static final Pattern LINE = Pattern.compile(
            "(\\d{4}-\\d{2}-\\d{2} \\d{2}:\\d{2}:\\d{2}\\.\\d{3}) (\\w+) ([a-z][a-z0-9-]*) latency=(\\d+)ms msg=\"(.*)\"");
    private static final DateTimeFormatter TIMESTAMP = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss.SSS");

    public ParseResult parse(List<String> lines) {
        List<LogEntry> entries = new ArrayList<>();
        int malformed = 0;
        LogEntry current = null;                     // the entry that continuation lines attach to
        List<String> detail = new ArrayList<>();
        for (String line : lines) {
            if (line.isBlank()) continue;
            if (isContinuation(line)) {
                if (current == null) malformed++;    // nothing to attach to: first line, or after a malformed line
                else detail.add(line.strip());
                continue;
            }
            if (current != null) entries.add(withDetail(current, detail));
            detail.clear();
            current = parseLine(line).orElse(null);
            if (current == null) malformed++;
        }
        if (current != null) entries.add(withDetail(current, detail));
        return new ParseResult(entries, malformed);
    }

    /** A continuation line starts with a space or a tab. */
    public static boolean isContinuation(String line) {
        return !line.isEmpty() && (line.charAt(0) == ' ' || line.charAt(0) == '\t');
    }

    private static LogEntry withDetail(LogEntry e, List<String> detail) {
        if (detail.isEmpty()) return e;
        return new LogEntry(e.timestamp(), e.level(), e.service(), e.latencyMs(), e.message(), detail);
    }

    private static Optional<LogEntry> parseLine(String line) {
        Matcher m = LINE.matcher(line);
        if (!m.matches()) return Optional.empty();
        try {
            LocalDateTime ts = LocalDateTime.parse(m.group(1), TIMESTAMP);
            Level level = Level.valueOf(m.group(2));
            int latency = Integer.parseInt(m.group(4));
            return Optional.of(new LogEntry(ts, level, m.group(3), latency, m.group(5), List.of()));
        } catch (DateTimeParseException | IllegalArgumentException e) {   // bad date, unknown level, huge number
            return Optional.empty();
        }
    }
}
