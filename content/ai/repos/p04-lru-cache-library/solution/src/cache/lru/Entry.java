package cache.lru;

import java.time.Instant;

/** A node of the recency list: a key, its value and an optional deadline. Only touched under LruCache's lock. */
final class Entry<K, V> {
    final K key;
    V value;
    Instant expiresAt;          // null: never expires
    Entry<K, V> prev;
    Entry<K, V> next;

    Entry(K key, V value, Instant expiresAt) {
        this.key = key;
        this.value = value;
        this.expiresAt = expiresAt;
    }

    /** An entry stored at t with ttl d is expired from t + d on (inclusive). */
    boolean isExpired(Instant now) {
        return expiresAt != null && !now.isBefore(expiresAt);
    }
}
