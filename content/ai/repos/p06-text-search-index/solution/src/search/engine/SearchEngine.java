package search.engine;

import search.index.InvertedIndex;
import search.index.Tokenizer;
import search.model.Document;
import search.model.SearchHit;
import search.store.DocumentStore;
import search.support.Metrics;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import java.util.SortedMap;
import java.util.TreeMap;

/**
 * Full-text search over documents. A query is a list of words; a document matches when it contains every word
 * (AND). A word ending in '*' is a prefix: "jav*" matches java, javadoc, javascript, ...
 * Score = sum over the query words of how often each occurs in the document (for a prefix, all its expansions).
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
        Optional<Document> previous = store.put(doc);
        previous.ifPresent(index::remove);       // drop the old version's postings before adding the new ones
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
        List<SortedMap<Integer, Integer>> lists = postingLists(query);
        if (lists.isEmpty()) return List.of();
        // Drive the intersection from the shortest list: every other list is only probed for those doc ids.
        lists.sort(Comparator.comparingInt(Map::size));
        SortedMap<Integer, Integer> shortest = lists.get(0);
        List<SearchHit> hits = new ArrayList<>();
        for (Map.Entry<Integer, Integer> posting : shortest.entrySet()) {
            metrics.recordExamined();
            int docId = posting.getKey();
            int score = posting.getValue();
            boolean inAll = true;
            for (int i = 1; i < lists.size() && inAll; i++) {
                metrics.recordExamined();
                Integer tf = lists.get(i).get(docId);
                if (tf == null) inAll = false;
                else score += tf;
            }
            if (inAll) hits.add(new SearchHit(docId, score));
        }
        hits.sort(RANKING);
        return hits;
    }

    /** One posting list per distinct query word; a prefix word becomes the merged list of all its expansions. */
    private List<SortedMap<Integer, Integer>> postingLists(String query) {
        List<SortedMap<Integer, Integer>> lists = new ArrayList<>();
        if (query == null) return lists;
        Set<String> seen = new HashSet<>();
        for (String piece : query.trim().split("\\s+")) {
            boolean prefix = piece.endsWith("*");
            List<String> words = tokenizer.tokenize(prefix ? piece.substring(0, piece.length() - 1) : piece);
            for (int i = 0; i < words.size(); i++) {
                boolean isPrefix = prefix && i == words.size() - 1;
                String word = words.get(i);
                if (!seen.add((isPrefix ? "*" : "=") + word)) continue;
                lists.add(isPrefix ? prefixPostings(word) : index.postings(word));
            }
        }
        return lists;
    }

    private SortedMap<Integer, Integer> prefixPostings(String prefix) {
        SortedMap<Integer, Integer> merged = new TreeMap<>();
        for (String term : index.termsWithPrefix(prefix)) {
            for (Map.Entry<Integer, Integer> posting : index.postings(term).entrySet()) {
                metrics.recordExamined();
                merged.merge(posting.getKey(), posting.getValue(), Integer::sum);
            }
        }
        return merged;
    }
}
