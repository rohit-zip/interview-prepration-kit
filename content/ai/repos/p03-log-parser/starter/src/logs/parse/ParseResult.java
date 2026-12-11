package logs.parse;

import logs.model.LogEntry;

import java.util.List;

/** What one batch of lines produced: the entries in input order and how many lines could not be parsed. */
public record ParseResult(List<LogEntry> entries, int malformed) {
    public ParseResult {
        entries = List.copyOf(entries);
    }
}
