# URL Router (starter)

The routing table of a small HTTP framework (no real server). Routes such as `GET /users/{id}/orders/{orderId}` are
registered with a handler name; `match(method, path)` returns the handler and the path params, a 404 when no route
has the path, or a 405 with the allowed methods when the path exists only for other methods. Paths are normalised
first, so `/users//42/` is the same as `/users/42`.

Priority rule: a static segment beats a `{param}`, which beats a `*wildcard`, compared from left to right.

## Layout

```
src/router/
  model/      HttpMethod, Route (record), MatchResult (FOUND / NOT_FOUND / METHOD_NOT_ALLOWED)
  path/       PathNormalizer (raw path -> segments), RoutePattern (parsed pattern, its shape and regex)
  core/       Router (register routes, match requests)
  support/    Metrics (counts the routes a match had to examine)
  TestMain.java   plain-JDK test runner: PASS/FAIL per test, then a summary
```

## Run the tests

```
javac -d out $(find src -name "*.java") && java -cp out router.TestMain
```

Or open this folder in IntelliJ IDEA, mark `src` as Sources Root and run `TestMain`.
Right now 7 tests pass and 8 fail.

## Your task

1. **Part 1, bugs.** `static_route_beats_param_route`, `static_priority_is_decided_left_to_right` and
   `wrong_method_returns_405_with_allow_header` fail. Find the causes and fix them.
2. **Part 2, feature.** Support a wildcard tail: `/static/*path` matches one or more remaining segments and puts
   them, joined with `/`, into the `path` param. A wildcard must be the last segment and must have a name, and it has
   the lowest priority. Tests: `wildcard_captures_the_rest`, `wildcard_needs_at_least_one_segment`,
   `static_and_param_beat_wildcard`, `wildcard_must_be_last_and_named`.
3. **Part 3, performance.** With thousands of routes every request gets slower. Make `match()` examine only a few
   routes or nodes per request (`match_examines_few_nodes`) without breaking any other test, including
   `static_dead_end_falls_back_to_param` (it passes now; keep it passing).

Keep the public API of `Router` the same. Use the AI assistant, but read and run everything it suggests.
