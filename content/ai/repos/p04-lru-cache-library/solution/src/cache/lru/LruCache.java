package cache.lru;

import cache.Cache;
import cache.CacheStats;
import cache.RemovalCause;
import cache.RemovalListener;
import cache.support.Metrics;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.HashMap;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;

/**
 * A cache that holds at most capacity entries and, when full, drops the least recently used one.
 * "Used" means stored, replaced or read with a hit. Thread-safe: every public method takes the same lock.
 *
 * <p>Layout: a HashMap from key to node, plus a doubly linked list of the nodes in recency order
 * (head side = most recent, tail side = least recent). Both are O(1) per operation.
 */
public final class LruCache<K, V> implements Cache<K, V> {
    private final int capacity;
    private final Clock clock;
    private final Metrics metrics;
    private final RemovalListener<K, V> listener;
    private final Map<K, Entry<K, V>> index = new HashMap<>();
    private final Entry<K, V> head = new Entry<>(null, null, null);   // sentinel before the most recent node
    private final Entry<K, V> tail = new Entry<>(null, null, null);   // sentinel after the least recent node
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
        head.next = tail;
        tail.prev = head;
    }

    @Override
    public synchronized Optional<V> get(K key) {
        Objects.requireNonNull(key, "key");
        Entry<K, V> e = index.get(key);
        if (e == null) {
            misses++;
            return Optional.empty();
        }
        if (e.isExpired(clock.instant())) {
            remove(e);
            misses++;
            listener.onRemoval(e.key, e.value, RemovalCause.EXPIRED);
            return Optional.empty();
        }
        hits++;
        moveToFront(e);
        return Optional.of(e.value);
    }

    @Override
    public synchronized void put(K key, V value) {
        store(key, value, null);
    }

    @Override
    public synchronized void put(K key, V value, Duration ttl) {
        Objects.requireNonNull(ttl, "ttl");
        if (ttl.isZero() || ttl.isNegative()) throw new IllegalArgumentException("ttl must be positive, was " + ttl);
        store(key, value, clock.instant().plus(ttl));
    }

    @Override
    public synchronized boolean invalidate(K key) {
        Objects.requireNonNull(key, "key");
        Entry<K, V> e = index.get(key);
        if (e == null) return false;
        remove(e);
        listener.onRemoval(e.key, e.value, RemovalCause.EXPLICIT);
        return true;
    }

    @Override
    public synchronized int size() {
        return index.size();
    }

    @Override
    public synchronized CacheStats stats() {
        return new CacheStats(hits, misses, evictions);
    }

    private void store(K key, V value, Instant expiresAt) {
        Objects.requireNonNull(key, "key");
        Objects.requireNonNull(value, "value");
        Entry<K, V> existing = index.get(key);
        if (existing != null) {                 // replace in place: no eviction, the old deadline goes away
            existing.value = value;
            existing.expiresAt = expiresAt;
            moveToFront(existing);
            return;
        }
        if (index.size() >= capacity) evictLeastRecentlyUsed();
        Entry<K, V> e = new Entry<>(key, value, expiresAt);
        index.put(key, e);
        linkFirst(e);
    }

    private void evictLeastRecentlyUsed() {
        Entry<K, V> victim = tail.prev;         // O(1): the list keeps the least recent node at the tail
        metrics.recordExamined();
        remove(victim);
        evictions++;
        listener.onRemoval(victim.key, victim.value, RemovalCause.SIZE);
    }

    /** Drops a node from both the index and the list. */
    private void remove(Entry<K, V> e) {
        index.remove(e.key);
        unlink(e);
    }

    private void moveToFront(Entry<K, V> e) {
        unlink(e);
        linkFirst(e);
    }

    private void linkFirst(Entry<K, V> e) {
        e.prev = head;
        e.next = head.next;
        head.next.prev = e;
        head.next = e;
    }

    private void unlink(Entry<K, V> e) {
        e.prev.next = e.next;
        e.next.prev = e.prev;
        e.prev = null;
        e.next = null;
    }
}
