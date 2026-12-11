package cache;

/**
 * Counters since the cache was created. evictions counts only entries dropped because the cache was full
 * (RemovalCause.SIZE), not explicit invalidations or expiries.
 */
public record CacheStats(long hits, long misses, long evictions) {

    public long requests() {
        return hits + misses;
    }

    /** Fraction of reads that were hits; 1.0 when there were no reads yet. */
    public double hitRate() {
        return requests() == 0 ? 1.0 : (double) hits / requests();
    }
}
