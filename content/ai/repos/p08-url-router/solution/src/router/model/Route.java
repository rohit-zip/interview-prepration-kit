package router.model;

import router.path.RoutePattern;

import java.util.Objects;

/** One registered route: a method, a parsed path pattern and the name of the handler to call. */
public record Route(HttpMethod method, RoutePattern pattern, String handler) {
    public Route {
        Objects.requireNonNull(method, "method");
        Objects.requireNonNull(pattern, "pattern");
        Objects.requireNonNull(handler, "handler");
        if (handler.isBlank()) throw new IllegalArgumentException("handler must not be blank");
    }

    @Override
    public String toString() {
        return method + " " + pattern + " -> " + handler;
    }
}
