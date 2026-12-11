# URL Router (solution)

All 15 tests pass:

```
javac -d out $(find src -name "*.java") && java -cp out router.TestMain
```

## What changed from the starter

1. **Part 1.**
   - `match()` returned the first route, in registration order, whose regex matched, so `/users/{id}` registered
     before `/users/me` swallowed `/users/me`. The rule is "static beats param beats wildcard, compared segment by
     segment from the left". Here that order comes from the trie (Part 3), which tries the static child, then the
     param child, then the wildcard, and backtracks. (Before Part 3 the smaller fix is to keep the most specific
     matching route with a left-to-right comparator; the topic page shows it.) Counting static segments is not
     enough: `/files/{id}/raw` and `/files/latest/{format}` both have two.
   - `match()` returned NOT_FOUND whenever the requested method had no matching route. It now asks
     `allowedMethods` for the same normalised path and returns METHOD_NOT_ALLOWED with those methods when the set is
     not empty.
2. **Part 2.** `RoutePattern.parse` accepts `*name` as the last segment (named, not repeated) and the trie has one
   wildcard child per node. It is tried last and captures the remaining segments (at least one) joined with `/`.
3. **Part 3.** The list of routes and the per-request `Pattern.compile` are replaced by one segment trie per method
   (`core/RouteTrie`): a map of static children, one param child, one wildcard child. A lookup visits about one node
   per path segment instead of every route. Param names live on the `Route`, not on the trie node, so
   `/users/{id}/orders` and `/users/{userId}/profile` share a node. Duplicate routes are detected when two routes end
   on the same node, which replaces `RoutePattern.shape()`; `toRegex()` is gone.
