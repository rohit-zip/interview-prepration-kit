package cache;

/**
 * Called once for every entry that leaves the cache. It runs while the cache holds its lock,
 * so it must be quick and must not call back into the cache.
 */
@FunctionalInterface
public interface RemovalListener<K, V> {

    void onRemoval(K key, V value, RemovalCause cause);

    static <K, V> RemovalListener<K, V> none() {
        return (key, value, cause) -> { };
    }
}
