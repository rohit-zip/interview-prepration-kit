package search.index;

import search.model.Document;

import java.util.Collections;
import java.util.HashSet;
import java.util.List;
import java.util.NavigableMap;
import java.util.SortedMap;
import java.util.TreeMap;

/**
 * term -> postings, where a posting list maps docId -> term frequency (how many times the term occurs in that
 * document's title and body). The term dictionary and every posting list are sorted.
 * Not thread-safe on its own: the engine locks around it.
 */
public final class InvertedIndex {
    private final NavigableMap<String, NavigableMap<Integer, Integer>> postings = new TreeMap<>();
    private final Tokenizer tokenizer;

    public InvertedIndex(Tokenizer tokenizer) {
        this.tokenizer = tokenizer;
    }

    public void add(Document doc) {
        for (String term : terms(doc)) {
            postings.computeIfAbsent(term, k -> new TreeMap<>()).merge(doc.id(), 1, Integer::sum);
        }
    }

    /** Removes the postings that this exact version of doc added. */
    public void remove(Document doc) {
        for (String term : new HashSet<>(terms(doc))) {
            NavigableMap<Integer, Integer> list = postings.get(term);
            if (list == null) continue;
            list.remove(doc.id());
            if (list.isEmpty()) postings.remove(term);
        }
    }

    /** How many times term occurs in document docId; 0 if it does not. */
    public int termFrequency(String term, int docId) {
        NavigableMap<Integer, Integer> list = postings.get(term);
        return list == null ? 0 : list.getOrDefault(docId, 0);
    }

    /** The posting list of term (docId -> term frequency, sorted by docId), read-only; empty if the term is unknown. */
    public SortedMap<Integer, Integer> postings(String term) {
        NavigableMap<Integer, Integer> list = postings.get(term);
        return list == null ? Collections.emptySortedMap() : Collections.unmodifiableSortedMap(list);
    }

    /** Every indexed term that starts with prefix, in sorted order. */
    public List<String> termsWithPrefix(String prefix) {
        // All strings that start with prefix sort between prefix itself and prefix + the largest char.
        return List.copyOf(postings.subMap(prefix, true, prefix + Character.MAX_VALUE, false).keySet());
    }

    /** Number of distinct terms in the index. */
    public int termCount() {
        return postings.size();
    }

    private List<String> terms(Document doc) {
        return tokenizer.tokenize(doc.title() + " " + doc.body());
    }
}
