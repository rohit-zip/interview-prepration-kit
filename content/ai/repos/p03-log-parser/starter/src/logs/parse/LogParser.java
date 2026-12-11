package logs.parse;

import logs.model.Level;
import logs.model.LogEntry;

import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeFormatterBuilder;
import java.time.format.DateTimeParseException;
import java.time.temporal.ChronoField;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Parses application log lines of the form
 * <pre>2026-12-11 14:05:09.120 ERROR payments latency=230ms msg="card declined"</pre>
 * A line that does not match is counted as malformed and skipped; it never stops the batch. Blank lines are ignored.
 */
public final class LogParser {
    private static final Pattern LINE = Pattern.compile(
            "(\\d{4}-\\d{2}-\\d{2} \\d{2}:\\d{2}:\\d{2}\\.\\d{3}) (\\w+) ([a-z][a-z0-9-]*) latency=(\\d+)ms msg=\"(.*)\"");
    private static final DateTimeFormatter TIMESTAMP = new DateTimeFormatterBuilder()
            .appendPattern("yyyy-MM-dd hh:mm:ss.SSS")
            .parseDefaulting(ChronoField.AMPM_OF_DAY, 0)
            .toFormatter();

    public ParseResult parse(List<String> lines) {
        List<LogEntry> entries = new ArrayList<>();
        int malformed = 0;
        for (String line : lines) {
            if (line.isBlank()) continue;
            Optional<LogEntry> entry = parseLine(line);
            if (entry.isPresent()) entries.add(entry.get());
            else malformed++;
        }
        return new ParseResult(entries, malformed);
    }

    /** A continuation line starts with a space or a tab. */
    public static boolean isContinuation(String line) {
        throw new UnsupportedOperationException("TODO (Part 2): recognise continuation lines and attach them to the previous entry");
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
