package search.index;

import java.util.ArrayList;
import java.util.List;

/** Turns text into terms. The index and the query parser both use it, so a word is spelled the same way on both sides. */
public final class Tokenizer {

    public List<String> tokenize(String text) {
        if (text == null || text.isBlank()) return List.of();
        List<String> terms = new ArrayList<>();
        for (String raw : text.trim().split(" ")) {
            if (!raw.isEmpty()) terms.add(raw);
        }
        return terms;
    }
}
