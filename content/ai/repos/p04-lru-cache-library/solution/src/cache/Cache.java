package cache;

import java.time.Duration;
import java.util.Optional;

/**
 * A bounded in-memory key-value cache. Keys and values must not be null.
 * Implementations decide which entry to drop when the cache is full.
 */
public interface Cache<K, V> {

    /** The value for key, or empty on a miss. A hit counts as a use of the entry. */
    Optional<V> get(K key);

    /** Stores or replaces the value. The entry never expires. Replacing a value is not a removal. */
    void put(K key, V value);

    /**
     * Stores or replaces the value with a time-to-live: an entry stored at t expires at t + ttl.
     * An expired entry reads as a miss and is removed when it is read. ttl must be positive.
     */
    void put(K key, V value, Duration ttl);

    /** Removes the entry. Returns false if there was nothing to remove. */
    boolean invalidate(K key);

    /** Number of stored entries. Expiry is lazy, so this may include an expired entry nobody has read yet. */
    int size();

    CacheStats stats();
}
