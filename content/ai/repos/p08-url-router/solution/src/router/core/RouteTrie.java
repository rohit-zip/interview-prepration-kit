package router.core;

import router.model.Route;
import router.path.RoutePattern;
import router.support.Metrics;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * Routes of one HTTP method, stored as a segment trie. Each node has a map of static children, at most one
 * {param} child and at most one *wildcard child. Lookup tries static, then param, then wildcard, and backtracks
 * when a branch dead-ends, so a static segment wins over a param at the same position, left to right.
 * Param names live on the Route, not on the node, so "/users/{id}" and "/users/{userId}/orders" share a node.
 */
final class RouteTrie {
    private static final class Node {
        final Map<String, Node> statics = new HashMap<>();
        Node param;
        Node wildcard;
        Route route;
    }

    /** A route plus the captured values, in pattern order. */
    record Hit(Route route, List<String> values) {}

    private final Node root = new Node();
    private final Metrics metrics;

    RouteTrie(Metrics metrics) {
        this.metrics = metrics;
    }

    void insert(Route route) {
        Node node = root;
        for (RoutePattern.Segment s : route.pattern().segments()) {
            node = switch (s.kind()) {
                case STATIC -> node.statics.computeIfAbsent(s.text(), k -> new Node());
                case PARAM -> node.param != null ? node.param : (node.param = new Node());
                case WILDCARD -> node.wildcard != null ? node.wildcard : (node.wildcard = new Node());
            };
        }
        if (node.route != null)
            throw new IllegalArgumentException("route conflict: " + route + " clashes with " + node.route);
        node.route = route;
    }

    Hit find(List<String> segments) {
        List<String> values = new ArrayList<>();
        Route r = find(root, segments, 0, values);
        return r == null ? null : new Hit(r, values);
    }

    private Route find(Node node, List<String> segs, int i, List<String> values) {
        metrics.recordExamined();
        if (i == segs.size()) return node.route;
        String seg = segs.get(i);
        Node next = node.statics.get(seg);
        if (next != null) {
            Route r = find(next, segs, i + 1, values);
            if (r != null) return r;
        }
        if (node.param != null) {
            values.add(seg);
            Route r = find(node.param, segs, i + 1, values);
            if (r != null) return r;
            values.remove(values.size() - 1);       // this branch dead-ended: forget its value
        }
        if (node.wildcard != null) {
            metrics.recordExamined();
            values.add(String.join("/", segs.subList(i, segs.size())));
            return node.wildcard.route;             // a wildcard node always ends a route
        }
        return null;
    }
}
