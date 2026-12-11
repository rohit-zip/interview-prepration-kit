package search.store;

import search.model.Document;

import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.TreeMap;

/** The documents themselves, by id. Not thread-safe on its own: the engine locks around it. */
public final class DocumentStore {
    private final Map<Integer, Document> docs = new TreeMap<>();

    /** Stores doc and returns the version it replaced, if there was one. */
    public Optional<Document> put(Document doc) {
        return Optional.ofNullable(docs.put(doc.id(), doc));
    }

    public Optional<Document> get(int id) {
        return Optional.ofNullable(docs.get(id));
    }

    public Optional<Document> remove(int id) {
        return Optional.ofNullable(docs.remove(id));
    }

    /** Every document, sorted by id. */
    public List<Document> all() {
        return List.copyOf(docs.values());
    }

    public int size() {
        return docs.size();
    }
}
