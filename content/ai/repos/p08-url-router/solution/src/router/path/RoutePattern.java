package router.path;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.regex.Pattern;

/**
 * A parsed route pattern such as "/users/{id}/orders/{orderId}" or "/static/*path".
 * A segment is either static text, a {param} that matches exactly one path segment,
 * or a *wildcard (last segment only) that matches one or more remaining segments.
 */
public final class RoutePattern {
    public enum Kind { STATIC, PARAM, WILDCARD }

    /** text is the literal for STATIC and the parameter name for PARAM and WILDCARD. */
    public record Segment(Kind kind, String text) {}

    private static final Pattern NAME = Pattern.compile("[A-Za-z_][A-Za-z0-9_]*");

    private final List<Segment> segments;

    private RoutePattern(List<Segment> segments) {
        this.segments = List.copyOf(segments);
    }

    public static RoutePattern parse(String pattern) {
        List<String> parts = PathNormalizer.segments(pattern);
        List<Segment> segments = new ArrayList<>();
        Set<String> names = new HashSet<>();
        for (int i = 0; i < parts.size(); i++) {
            String part = parts.get(i);
            Segment s;
            if (part.startsWith("{") && part.endsWith("}")) {
                s = new Segment(Kind.PARAM, part.substring(1, part.length() - 1));
            } else if (part.startsWith("*")) {
                if (i != parts.size() - 1) throw new IllegalArgumentException("a wildcard must be the last segment: " + pattern);
                s = new Segment(Kind.WILDCARD, part.substring(1));
            } else {
                if (part.contains("{") || part.contains("}") || part.contains("*"))
                    throw new IllegalArgumentException("bad segment '" + part + "' in " + pattern);
                s = new Segment(Kind.STATIC, part);
            }
            if (s.kind() != Kind.STATIC) {
                if (!NAME.matcher(s.text()).matches()) throw new IllegalArgumentException("bad parameter name in " + pattern);
                if (!names.add(s.text())) throw new IllegalArgumentException("duplicate parameter '" + s.text() + "' in " + pattern);
            }
            segments.add(s);
        }
        return new RoutePattern(segments);
    }

    public List<Segment> segments() {
        return segments;
    }

    /** Parameter and wildcard names, left to right. */
    public List<String> paramNames() {
        List<String> out = new ArrayList<>();
        for (Segment s : segments) if (s.kind() != Kind.STATIC) out.add(s.text());
        return out;
    }

    @Override
    public String toString() {
        StringBuilder sb = new StringBuilder();
        for (Segment s : segments) {
            sb.append('/');
            switch (s.kind()) {
                case STATIC -> sb.append(s.text());
                case PARAM -> sb.append('{').append(s.text()).append('}');
                case WILDCARD -> sb.append('*').append(s.text());
            }
        }
        return sb.isEmpty() ? "/" : sb.toString();
    }
}
