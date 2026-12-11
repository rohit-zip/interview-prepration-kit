package cache;

import java.util.Objects;
import java.util.Optional;
import java.util.function.Function;

/** Read-through wrapper: on a miss it calls the loader, stores the result and returns it. */
public final class LoadingCache<K, V> {
    private final Cache<K, V> cache;
    private final Function<? super K, ? extends V> loader;

    public LoadingCache(Cache<K, V> cache, Function<? super K, ? extends V> loader) {
        this.cache = Objects.requireNonNull(cache, "cache");
        this.loader = Objects.requireNonNull(loader, "loader");
    }

    /**
     * The cached value, or a freshly loaded one. Synchronized so that concurrent callers load a key at most once.
     * If the loader throws, nothing is cached and the exception reaches the caller.
     */
    public synchronized V get(K key) {
        Optional<V> cached = cache.get(key);
        if (cached.isPresent()) return cached.get();
        V loaded = Objects.requireNonNull(loader.apply(key), () -> "loader returned null for " + key);
        cache.put(key, loaded);
        return loaded;
    }

    public CacheStats stats() {
        return cache.stats();
    }
}
