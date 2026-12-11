package cache.lru;

/** One cached value and the logical time (a tick of LruCache's counter) it was last used. */
record Entry<V>(V value, long lastUsed) {

    Entry<V> touched(long tick) {
        return new Entry<>(value, tick);
    }
}
