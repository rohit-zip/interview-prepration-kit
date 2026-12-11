package router.core;

import router.model.HttpMethod;
import router.model.MatchResult;
import router.model.Route;
import router.path.PathNormalizer;
import router.path.RoutePattern;
import router.support.Metrics;

import java.util.ArrayList;
import java.util.EnumSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Maps (method, path) to a handler name. Patterns: static text, {param} (one segment), *wildcard (the rest, last
 * segment only). Priority: a static segment beats a {param}, which beats a *wildcard, compared from left to right.
 * Paths are normalised first ("/users//42/" is "/users/42"). Registration usually happens at startup; every
 * public method is synchronized so a late add() can't race with match().
 */
public final class Router {
    private final Metrics metrics;
    private final List<Route> routes = new ArrayList<>();

    public Router(Metrics metrics) {
        this.metrics = metrics;
    }

    /** Registers a route. Throws IllegalArgumentException for a bad pattern or a route that clashes with an existing one. */
    public synchronized void add(HttpMethod method, String pattern, String handler) {
        Route route = new Route(method, RoutePattern.parse(pattern), handler);
        for (Route existing : routes) {
            if (existing.method() == method && existing.pattern().shape().equals(route.pattern().shape()))
                throw new IllegalArgumentException("route conflict: " + route + " clashes with " + existing);
        }
        routes.add(route);
    }

    /**
     * @return FOUND with the handler and params, NOT_FOUND (404) if no route has this path,
     *         or METHOD_NOT_ALLOWED (405) with the methods that do have it
     */
    public synchronized MatchResult match(HttpMethod method, String rawPath) {
        String path = PathNormalizer.normalize(rawPath);
        for (Route route : routes) {
            if (route.method() != method) continue;
            Map<String, String> params = tryMatch(route, path);
            if (params != null) return MatchResult.found(route.handler(), params);
        }
        return MatchResult.notFound();
    }

    /** Every method that has a route for this path (used for 405 responses and OPTIONS). */
    public synchronized Set<HttpMethod> allowedMethods(String rawPath) {
        String path = PathNormalizer.normalize(rawPath);
        Set<HttpMethod> allowed = EnumSet.noneOf(HttpMethod.class);
        for (Route route : routes) {
            if (tryMatch(route, path) != null) allowed.add(route.method());
        }
        return allowed;
    }

    /** Registered routes, in registration order. */
    public synchronized List<Route> routes() {
        return List.copyOf(routes);
    }

    /** The params if this route matches the normalised path, otherwise null. */
    private Map<String, String> tryMatch(Route route, String path) {
        metrics.recordExamined();
        Matcher m = Pattern.compile(route.pattern().toRegex()).matcher(path);
        if (!m.matches()) return null;
        List<String> names = route.pattern().paramNames();
        Map<String, String> params = new LinkedHashMap<>();
        for (int i = 0; i < names.size(); i++) params.put(names.get(i), m.group(i + 1));
        return params;
    }
}
