package search.engine;

import search.index.InvertedIndex;
import search.index.Tokenizer;
import search.model.Document;
import search.model.SearchHit;
import search.store.DocumentStore;
import search.support.Metrics;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;

/**
 * Full-text search over documents. A query is a list of words; a document matches when it contains every word
 * (AND). Score = sum over the query words of how often each occurs in the document.
 * Results: highest score first, ties by smaller doc id. All public methods are synchronized.
 */
public final class SearchEngine {
    private static final Comparator<SearchHit> RANKING =
            Comparator.comparingInt(SearchHit::score).reversed().thenComparingInt(SearchHit::docId);

    private final Tokenizer tokenizer;
    private final Metrics metrics;
    private final DocumentStore store = new DocumentStore();
    private final InvertedIndex index;

    public SearchEngine(Tokenizer tokenizer, Metrics metrics) {
        this.tokenizer = tokenizer;
        this.metrics = metrics;
        this.index = new InvertedIndex(tokenizer);
    }

    /** Adds a document, or replaces the stored version if the id already exists. */
    public synchronized void index(Document doc) {
        Objects.requireNonNull(doc, "doc");
        store.put(doc);
        index.add(doc);
    }

    /** Removes a document. Returns false if there was no document with that id. */
    public synchronized boolean delete(int id) {
        Optional<Document> removed = store.remove(id);
        removed.ifPresent(index::remove);
        return removed.isPresent();
    }

    public synchronized Optional<Document> get(int id) {
        return store.get(id);
    }

    public synchronized int size() {
        return store.size();
    }

    public synchronized List<SearchHit> search(String query) {
        Set<String> words = new LinkedHashSet<>(tokenizer.tokenize(query));
        if (words.isEmpty()) return List.of();
        List<SearchHit> hits = new ArrayList<>();
        for (Document doc : store.all()) {
            metrics.recordExamined();
            int score = 0;
            boolean inAll = true;
            for (String word : words) {
                int tf = index.termFrequency(word, doc.id());
                if (tf == 0) {
                    inAll = false;
                    break;
                }
                score += tf;
            }
            if (inAll) hits.add(new SearchHit(doc.id(), score));
        }
        hits.sort(RANKING);
        return hits;
    }
}
