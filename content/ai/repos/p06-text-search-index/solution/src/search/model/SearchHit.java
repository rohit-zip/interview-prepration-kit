package search.model;

/** One search result: the document id and its score (higher is better). */
public record SearchHit(int docId, int score) {
    @Override
    public String toString() {
        return docId + ":" + score;
    }
}
