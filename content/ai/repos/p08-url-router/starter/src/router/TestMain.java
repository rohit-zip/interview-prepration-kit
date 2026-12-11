package router;

import router.core.Router;
import router.model.MatchResult;
import router.model.MatchResult.Status;
import router.support.Metrics;

import java.util.Map;
import java.util.Objects;
import java.util.Set;

import static router.model.HttpMethod.DELETE;
import static router.model.HttpMethod.GET;
import static router.model.HttpMethod.PATCH;
import static router.model.HttpMethod.POST;
import static router.model.HttpMethod.PUT;

/** Plain-JDK test runner: prints PASS/FAIL per test and a summary. No JUnit needed. */
public final class TestMain {
    private static int passed;
    private static int failed;

    public static void main(String[] args) {
        // Basics
        test("static_route_matches", TestMain::staticRouteMatches);
        test("param_values_are_extracted", TestMain::paramValuesAreExtracted);
        test("unknown_path_is_404", TestMain::unknownPathIs404);
        test("messy_paths_are_normalised", TestMain::messyPathsAreNormalised);
        test("bad_routes_are_rejected", TestMain::badRoutesAreRejected);
        test("allowed_methods_lists_every_method", TestMain::allowedMethodsListsEveryMethod);
        // Part 1: bugs
        test("static_route_beats_param_route", TestMain::staticRouteBeatsParamRoute);
        test("static_priority_is_decided_left_to_right", TestMain::staticPriorityIsDecidedLeftToRight);
        test("wrong_method_returns_405_with_allow_header", TestMain::wrongMethodReturns405);
        // Part 2: wildcard tail
        test("wildcard_captures_the_rest", TestMain::wildcardCapturesTheRest);
        test("wildcard_needs_at_least_one_segment", TestMain::wildcardNeedsAtLeastOneSegment);
        test("static_and_param_beat_wildcard", TestMain::staticAndParamBeatWildcard);
        test("wildcard_must_be_last_and_named", TestMain::wildcardMustBeLastAndNamed);
        // Part 3: performance
        test("match_examines_few_nodes", TestMain::matchExaminesFewNodes);
        test("static_dead_end_falls_back_to_param", TestMain::staticDeadEndFallsBackToParam);

        System.out.println(passed + " passed, " + failed + " failed");
        if (failed > 0) System.exit(1);
    }

    // ---- fixture ----

    private record Fixture(Metrics metrics, Router router) {}

    private static Fixture fixture() {
        Metrics metrics = new Metrics();
        return new Fixture(metrics, new Router(metrics));
    }

    private static Router router() {
        return fixture().router();
    }

    private static void assertFound(MatchResult r, String handler, Map<String, String> params, String what) {
        assertEquals(Status.FOUND, r.status(), what + " status");
        assertEquals(handler, r.handler(), what + " handler");
        assertEquals(params, r.params(), what + " params");
    }

    // ---- basics ----

    private static void staticRouteMatches() {
        Router router = router();
        router.add(GET, "/health", "health");
        router.add(GET, "/", "home");
        assertFound(router.match(GET, "/health"), "health", Map.of(), "GET /health");
        assertFound(router.match(GET, "/"), "home", Map.of(), "GET /");
        assertEquals(200, router.match(GET, "/health").status().code, "HTTP code");
    }

    private static void paramValuesAreExtracted() {
        Router router = router();
        router.add(GET, "/users/{id}/orders/{orderId}", "userOrder");
        router.add(GET, "/users/{userId}/profile", "profile");   // same position, different param name
        assertFound(router.match(GET, "/users/42/orders/7"), "userOrder", Map.of("id", "42", "orderId", "7"), "GET /users/42/orders/7");
        assertFound(router.match(GET, "/users/42/profile"), "profile", Map.of("userId", "42"), "GET /users/42/profile");
    }

    private static void unknownPathIs404() {
        Router router = router();
        router.add(GET, "/users/{id}", "userById");
        router.add(DELETE, "/orders/{id}", "cancelOrder");
        MatchResult r = router.match(GET, "/orders/7/items");
        assertEquals(Status.NOT_FOUND, r.status(), "GET /orders/7/items");
        assertEquals(404, r.status().code, "HTTP code");
        assertEquals(Status.NOT_FOUND, router.match(POST, "/nothing/here").status(), "POST /nothing/here");
        assertEquals(Status.NOT_FOUND, router.match(GET, "/users").status(), "GET /users (too short)");
    }

    private static void messyPathsAreNormalised() {
        Router router = router();
        router.add(GET, "/users/{id}/", "userById");      // a trailing slash in the pattern is ignored too
        assertFound(router.match(GET, "/users/42/"), "userById", Map.of("id", "42"), "trailing slash");
        assertFound(router.match(GET, "//users///42"), "userById", Map.of("id", "42"), "duplicate slashes");
    }

    private static void badRoutesAreRejected() {
        Router router = router();
        router.add(GET, "/users/{id}", "userById");
        assertThrows(IllegalArgumentException.class, () -> router.add(GET, "/users/{userId}", "other"));   // same shape
        router.add(PUT, "/users/{userId}", "updateUser");                                                  // other method: fine
        assertThrows(IllegalArgumentException.class, () -> router.add(GET, "/a/{}", "h"));
        assertThrows(IllegalArgumentException.class, () -> router.add(GET, "/a/{id}/b/{id}", "h"));
        assertThrows(IllegalArgumentException.class, () -> router.add(GET, "/a/x{id}", "h"));
        assertEquals(2, router.routes().size(), "routes registered");
    }

    private static void allowedMethodsListsEveryMethod() {
        Router router = router();
        router.add(PUT, "/users/{id}", "updateUser");
        router.add(GET, "/users/{id}", "userById");
        router.add(POST, "/users", "createUser");
        assertEquals(Set.of(GET, PUT), router.allowedMethods("/users/42"), "allowed for /users/42");
        assertEquals(Set.of(POST), router.allowedMethods("/users/"), "allowed for /users/");
        assertEquals(Set.of(), router.allowedMethods("/orders"), "allowed for /orders");
    }

    // ---- Part 1 ----

    private static void staticRouteBeatsParamRoute() {
        Router router = router();
        router.add(GET, "/users/{id}", "userById");
        router.add(GET, "/users/me", "currentUser");          // registered later, still wins for /users/me
        assertFound(router.match(GET, "/users/me"), "currentUser", Map.of(), "GET /users/me");
        assertFound(router.match(GET, "/users/42"), "userById", Map.of("id", "42"), "GET /users/42");
    }

    private static void staticPriorityIsDecidedLeftToRight() {
        Router router = router();
        router.add(GET, "/files/{id}/raw", "rawFile");
        router.add(GET, "/files/latest/{format}", "latestFile");
        // Both patterns have two static segments; the one that is static earlier (segment 2) wins.
        assertFound(router.match(GET, "/files/latest/raw"), "latestFile", Map.of("format", "raw"), "GET /files/latest/raw");
        assertFound(router.match(GET, "/files/9/raw"), "rawFile", Map.of("id", "9"), "GET /files/9/raw");
    }

    private static void wrongMethodReturns405() {
        Router router = router();
        router.add(GET, "/users/{id}", "userById");
        router.add(PUT, "/users/{id}", "updateUser");
        router.add(DELETE, "/orders/{id}", "cancelOrder");
        MatchResult r = router.match(DELETE, "/users/42/");
        assertEquals(Status.METHOD_NOT_ALLOWED, r.status(), "DELETE /users/42/");
        assertEquals(405, r.status().code, "HTTP code");
        assertEquals("GET, PUT", r.allowHeader(), "Allow header");
        assertEquals(Status.NOT_FOUND, router.match(PATCH, "/carts/1").status(), "PATCH /carts/1");
    }

    // ---- Part 2 ----

    private static void wildcardCapturesTheRest() {
        Router router = router();
        router.add(GET, "/static/*path", "assets");
        assertFound(router.match(GET, "/static/css/app.css"), "assets", Map.of("path", "css/app.css"), "two segments");
        assertFound(router.match(GET, "/static/logo.png"), "assets", Map.of("path", "logo.png"), "one segment");
        assertFound(router.match(GET, "/static//img///icons/x.svg/"), "assets", Map.of("path", "img/icons/x.svg"), "messy path");
    }

    private static void wildcardNeedsAtLeastOneSegment() {
        Router router = router();
        router.add(GET, "/static/*path", "assets");
        assertEquals(Status.NOT_FOUND, router.match(GET, "/static").status(), "GET /static");
        assertEquals(Status.NOT_FOUND, router.match(GET, "/static/").status(), "GET /static/");
        MatchResult r = router.match(POST, "/static/a/b");
        assertEquals(Status.METHOD_NOT_ALLOWED, r.status(), "POST /static/a/b");
        assertEquals("GET", r.allowHeader(), "Allow header");
    }

    private static void staticAndParamBeatWildcard() {
        Router router = router();
        router.add(GET, "/static/*path", "assets");
        router.add(GET, "/static/robots.txt", "robots");
        router.add(GET, "/static/{version}/manifest.json", "manifest");
        assertFound(router.match(GET, "/static/robots.txt"), "robots", Map.of(), "static");
        assertFound(router.match(GET, "/static/v2/manifest.json"), "manifest", Map.of("version", "v2"), "param");
        assertFound(router.match(GET, "/static/v2/app.js"), "assets", Map.of("path", "v2/app.js"), "param dead end, wildcard");
        assertFound(router.match(GET, "/static/robotsXtxt"), "assets", Map.of("path", "robotsXtxt"), "a dot is not a regex dot");
    }

    private static void wildcardMustBeLastAndNamed() {
        Router router = router();
        assertThrows(IllegalArgumentException.class, () -> router.add(GET, "/static/*path/edit", "h"));
        assertThrows(IllegalArgumentException.class, () -> router.add(GET, "/files/*", "h"));
        assertThrows(IllegalArgumentException.class, () -> router.add(GET, "/a/{name}/*name", "h"));
        router.add(GET, "/files/*rest", "files");
        assertThrows(IllegalArgumentException.class, () -> router.add(GET, "/files/*other", "h"));   // same shape
        assertEquals(1, router.routes().size(), "routes registered");
    }

    // ---- Part 3 ----

    private static void matchExaminesFewNodes() {
        Fixture f = fixture();
        Router router = f.router();
        for (int i = 0; i < 1_000; i++) {
            router.add(GET, "/api/v1/res" + i + "/{id}", "getRes" + i);
            router.add(POST, "/api/v1/res" + i, "createRes" + i);
        }
        f.metrics().reset();
        for (int i = 0; i < 100; i++) {
            int n = i * 10;
            assertFound(router.match(GET, "/api/v1/res" + n + "/" + i), "getRes" + n, Map.of("id", String.valueOf(i)), "res" + n);
        }
        long examined = f.metrics().examined();
        if (examined > 1_000)
            throw new AssertionError("100 matches examined " + examined + " routes or nodes; expected at most 1000");
    }

    private static void staticDeadEndFallsBackToParam() {
        Router router = router();
        router.add(GET, "/users/me", "currentUser");
        router.add(GET, "/users/{id}/orders", "ordersOfUser");
        router.add(GET, "/users/me/settings", "mySettings");
        // "me" matches the static child, but that branch has no "orders": the param branch must still be tried.
        assertFound(router.match(GET, "/users/me/orders"), "ordersOfUser", Map.of("id", "me"), "GET /users/me/orders");
        assertFound(router.match(GET, "/users/me/settings"), "mySettings", Map.of(), "GET /users/me/settings");
        assertEquals(Status.NOT_FOUND, router.match(GET, "/users/me/unknown").status(), "GET /users/me/unknown");
    }

    // ---- tiny harness ----

    @FunctionalInterface
    private interface Body {
        void run() throws Exception;
    }

    private static void test(String name, Body body) {
        try {
            body.run();
            passed++;
            System.out.println("PASS " + name);
        } catch (Throwable t) {
            failed++;
            System.out.println("FAIL " + name + ": " + t);
        }
    }

    private static void assertEquals(Object expected, Object actual, String what) {
        if (!Objects.equals(expected, actual)) throw new AssertionError(what + ": expected " + expected + " but was " + actual);
    }

    private static void assertThrows(Class<? extends Throwable> type, Body body) {
        try {
            body.run();
        } catch (Throwable t) {
            if (type.isInstance(t)) return;
            throw new AssertionError("expected " + type.getSimpleName() + " but got " + t);
        }
        throw new AssertionError("expected " + type.getSimpleName() + " but nothing was thrown");
    }
}
