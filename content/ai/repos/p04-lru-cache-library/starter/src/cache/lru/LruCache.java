package cache.lru;

import cache.Cache;
import cache.CacheStats;
import cache.RemovalCause;
import cache.RemovalListener;
import cache.support.Metrics;

import java.time.Clock;
import java.time.Duration;
import java.util.HashMap;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;

/**
 * A cache that holds at most capacity entries and, when full, drops the least recently used one.
 * "Used" means stored, replaced or read with a hit. Thread-safe: every public method takes the same lock.
 *
 * <p>Each entry carries the tick at which it was last used; the counter goes up by one on every use,
 * so the smallest tick is the least recently used entry.
 */
public final class LruCache<K, V> implements Cache<K, V> {
    private final int capacity;
    private final Clock clock;
    private final Metrics metrics;
    private final RemovalListener<K, V> listener;
    private final Map<K, Entry<V>> entries = new HashMap<>();
    private long tick;
    private long hits;
    private long misses;
    private long evictions;

    public LruCache(int capacity) {
        this(capacity, Clock.systemUTC(), new Metrics(), RemovalListener.none());
    }

    public LruCache(int capacity, Clock clock, Metrics metrics, RemovalListener<K, V> listener) {
        if (capacity <= 0) throw new IllegalArgumentException("capacity must be positive, was " + capacity);
        this.capacity = capacity;
        this.clock = Objects.requireNonNull(clock, "clock");
        this.metrics = Objects.requireNonNull(metrics, "metrics");
        this.listener = Objects.requireNonNull(listener, "listener");
    }

    @Override
    public synchronized Optional<V> get(K key) {
        Objects.requireNonNull(key, "key");
        Entry<V> e = entries.get(key);
        if (e == null) {
            misses++;
            return Optional.empty();
        }
        hits++;
        e.touched(++tick);
        return Optional.of(e.value());
    }

    @Override
    public synchronized void put(K key, V value) {
        Objects.requireNonNull(key, "key");
        Objects.requireNonNull(value, "value");
        if (entries.size() >= capacity) evictLeastRecentlyUsed();
        entries.put(key, new Entry<>(value, ++tick));
    }

    @Override
    public synchronized void put(K key, V value, Duration ttl) {
        throw new UnsupportedOperationException("TODO (Part 2): store the value with a per-entry time-to-live");
    }

    @Override
    public synchronized boolean invalidate(K key) {
        Objects.requireNonNull(key, "key");
        Entry<V> e = entries.remove(key);
        if (e == null) return false;
        listener.onRemoval(key, e.value(), RemovalCause.EXPLICIT);
        return true;
    }

    @Override
    public synchronized int size() {
        return entries.size();
    }

    @Override
    public synchronized CacheStats stats() {
        return new CacheStats(hits, misses, evictions);
    }

    private void evictLeastRecentlyUsed() {
        K victimKey = null;
        long oldest = Long.MAX_VALUE;
        for (Map.Entry<K, Entry<V>> me : entries.entrySet()) {
            metrics.recordExamined();
            if (me.getValue().lastUsed() < oldest) {
                oldest = me.getValue().lastUsed();
                victimKey = me.getKey();
            }
        }
        Entry<V> victim = entries.remove(victimKey);
        evictions++;
        listener.onRemoval(victimKey, victim.value(), RemovalCause.SIZE);
    }
}
