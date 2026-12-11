package router.model;

import java.util.Collections;
import java.util.EnumSet;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;

/**
 * What the router decided for one request.
 * FOUND: handler and path params are set. NOT_FOUND (404): no route has this path.
 * METHOD_NOT_ALLOWED (405): the path exists, but not for this method; allowed lists the methods that would work.
 */
public record MatchResult(Status status, String handler, Map<String, String> params, Set<HttpMethod> allowed) {

    public enum Status {
        FOUND(200), NOT_FOUND(404), METHOD_NOT_ALLOWED(405);

        public final int code;

        Status(int code) {
            this.code = code;
        }
    }

    public static MatchResult found(String handler, Map<String, String> params) {
        return new MatchResult(Status.FOUND, handler, Collections.unmodifiableMap(new LinkedHashMap<>(params)), Set.of());
    }

    public static MatchResult notFound() {
        return new MatchResult(Status.NOT_FOUND, null, Map.of(), Set.of());
    }

    public static MatchResult methodNotAllowed(Set<HttpMethod> allowed) {
        if (allowed.isEmpty()) throw new IllegalArgumentException("a 405 needs at least one allowed method");
        return new MatchResult(Status.METHOD_NOT_ALLOWED, null, Map.of(), Collections.unmodifiableSet(EnumSet.copyOf(allowed)));
    }

    /** Value of the Allow header for a 405, e.g. "GET, PUT". Empty for other statuses. */
    public String allowHeader() {
        return allowed.stream().sorted().map(Enum::name).collect(Collectors.joining(", "));
    }
}
