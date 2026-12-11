package search.model;

import java.util.Objects;

/** A searchable document. Both the title and the body are indexed. */
public record Document(int id, String title, String body) {
    public Document {
        if (id <= 0) throw new IllegalArgumentException("id must be positive");
        Objects.requireNonNull(title, "title");
        Objects.requireNonNull(body, "body");
    }
}
