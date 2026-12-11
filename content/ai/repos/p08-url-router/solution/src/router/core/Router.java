package router.core;

import router.model.HttpMethod;
import router.model.MatchResult;
import router.model.Route;
import router.path.PathNormalizer;
import router.path.RoutePattern;
import router.support.Metrics;

import java.util.ArrayList;
import java.util.EnumMap;
import java.util.EnumSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Maps (method, path) to a handler name. Patterns: static text, {param} (one segment), *wildcard (the rest, last
 * segment only). Priority: a static segment beats a {param}, which beats a *wildcard, compared from left to right.
 * Paths are normalised first ("/users//42/" is "/users/42"). Registration usually happens at startup; every
 * public method is synchronized so a late add() can't race with match().
 */
public final class Router {
    private final Metrics metrics;
    private final Map<HttpMethod, RouteTrie> tries = new EnumMap<>(HttpMethod.class);
    private final List<Route> routes = new ArrayList<>();

    public Router(Metrics metrics) {
        this.metrics = metrics;
    }

    /** Registers a route. Throws IllegalArgumentException for a bad pattern or a route that clashes with an existing one. */
    public synchronized void add(HttpMethod method, String pattern, String handler) {
        Route route = new Route(method, RoutePattern.parse(pattern), handler);
        tries.computeIfAbsent(method, m -> new RouteTrie(metrics)).insert(route);
        routes.add(route);
    }

    /**
     * @return FOUND with the handler and params, NOT_FOUND (404) if no route has this path,
     *         or METHOD_NOT_ALLOWED (405) with the methods that do have it
     */
    public synchronized MatchResult match(HttpMethod method, String rawPath) {
        List<String> segments = PathNormalizer.segments(rawPath);
        RouteTrie trie = tries.get(method);
        RouteTrie.Hit hit = trie == null ? null : trie.find(segments);
        if (hit != null) return MatchResult.found(hit.route().handler(), params(hit));
        Set<HttpMethod> allowed = allowedMethods(segments);
        return allowed.isEmpty() ? MatchResult.notFound() : MatchResult.methodNotAllowed(allowed);
    }

    /** Every method that has a route for this path (used for 405 responses and OPTIONS). */
    public synchronized Set<HttpMethod> allowedMethods(String rawPath) {
        return allowedMethods(PathNormalizer.segments(rawPath));
    }

    /** Registered routes, in registration order. */
    public synchronized List<Route> routes() {
        return List.copyOf(routes);
    }

    private Set<HttpMethod> allowedMethods(List<String> segments) {
        Set<HttpMethod> allowed = EnumSet.noneOf(HttpMethod.class);
        for (Map.Entry<HttpMethod, RouteTrie> e : tries.entrySet()) {
            if (e.getValue().find(segments) != null) allowed.add(e.getKey());
        }
        return allowed;
    }

    private static Map<String, String> params(RouteTrie.Hit hit) {
        List<String> names = hit.route().pattern().paramNames();
        Map<String, String> params = new LinkedHashMap<>();
        for (int i = 0; i < names.size(); i++) params.put(names.get(i), hit.values().get(i));
        return params;
    }
}
