package cache;

/** Why an entry left the cache. */
public enum RemovalCause {
    /** The cache was full and this was the least recently used entry. */
    SIZE,
    /** Its time-to-live ran out. */
    EXPIRED,
    /** Someone called invalidate(key). */
    EXPLICIT
}
