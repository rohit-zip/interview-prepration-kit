package search.index;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.regex.Pattern;

/**
 * Turns text into terms. The index and the query parser both use it, so a word is spelled the same way on both
 * sides: lower case, split on anything that is not a letter or a digit.
 */
public final class Tokenizer {
    private static final Pattern SEPARATORS = Pattern.compile("[^\\p{L}\\p{N}]+");

    public List<String> tokenize(String text) {
        if (text == null || text.isBlank()) return List.of();
        List<String> terms = new ArrayList<>();
        for (String raw : SEPARATORS.split(text.toLowerCase(Locale.ROOT))) {
            if (!raw.isEmpty()) terms.add(raw);
        }
        return terms;
    }
}
