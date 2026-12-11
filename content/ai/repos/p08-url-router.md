# Practice repo: URL Router

Ek chhote HTTP framework ki routing table (asli server nahi hai): `GET /users/{id}/orders/{orderId}` jaise routes ek handler name ke saath **register** hote hain, aur `match(method, path)` batata hai kaunsa handler chalega aur path params kya hain. Path kisi route ka nahi hai toh **404**, path hai par is method ke liye nahi toh **405** with allowed methods. Repo mein 8 Java files aur ek plain-JDK `TestMain` hai. Abhi 7 tests pass aur 8 fail ho rahe hain. Teen parts: ek bug hunt, ek feature, ek optimisation.

Upar se **starter** download karo, IntelliJ mein AI assistant ke saath kholo, aur 60 minute ka timer lagao. Round ka format [ai-01](#/topic/ai-01) mein, naye code ko padhne ka tareeka [ai-02](#/topic/ai-02) mein, AI se kaam lene ka tareeka [ai-03](#/topic/ai-03) mein, aur debugging method [ai-04](#/topic/ai-04) mein hai.

| Minute | Kya karna hai |
|---|---|
| 0–8 | Tests chalao, repo ka map banao, priority rule zor se bolo |
| 8–25 | Part 1: route priority aur 404 vs 405 |
| 25–40 | Part 2: wildcard tail `/static/*path` |
| 40–55 | Part 3: linear scan → segment trie |
| 55–60 | Kya kiya, kya risk hai, aage kya karte |

## Setup aur pehle 8 minute

1. Zip kholo, IntelliJ mein **Open** → folder, `src` pe right-click → **Mark Directory as** → **Sources Root**. `TestMain` run karo. Terminal se:

   ```text
   javac -d out $(find src -name "*.java") && java -cp out router.TestMain
   ```

2. Output padho, abhi code nahi. Failures teen tarah ke hain: `AssertionError` with "expected currentUser but was userById" (galat route jeeta), "expected METHOD_NOT_ALLOWED but was NOT_FOUND" (galat status), aur `UnsupportedOperationException: TODO (Part 2)` (feature hai hi nahi). Part 3 wala test bhi `AssertionError` hai, par uska message ek **count** hai, value nahi.
3. Repo ka map, ek-ek line mein, zor se bolo:
   - `model/`: `HttpMethod` enum, `Route` record (method, pattern, handler), `MatchResult` (FOUND / NOT_FOUND / METHOD_NOT_ALLOWED, params, allowed methods, `allowHeader()`).
   - `path/`: `PathNormalizer` (raw path → segments; duplicate slash aur trailing slash gaayab), `RoutePattern` (pattern parse karta hai, `shape()` duplicate pakadne ke liye, `toRegex()` matching ke liye).
   - `core/Router`: `add`, `match`, `allowedMethods`, `routes`; har public method `synchronized`.
   - `support/Metrics`: ek match ne kitne routes examine kiye.
   - `TestMain`: tests ke groups ke comments hi task ke parts batate hain.
4. Spec dhoondo jo sab kuch bandhta hai. `Router` ka class comment kehta hai: **static segment `{param}` se jeetta hai, `{param}` `*wildcard` se, aur comparison left se right hota hai.** Ab `match()` ka loop dekho aur khud se poochho: kya ye loop is rule ko jaanta bhi hai?

::: tip
Router jaisa code "obvious" lagta hai, isliye log seedha AI se "fix the router" bol dete hain. Pehle 3 minute mein `match()` ka loop aur ek test ka setup (kis order mein routes register hue) padh lo; aadha Part 1 wahin dikh jaata hai.
:::

## Part 1: failing tests pass karao

::: interview
"Teen tests fail ho rahe hain: `static_route_beats_param_route`, `static_priority_is_decided_left_to_right`, `wrong_method_returns_405_with_allow_header`. Inhe theek karo. `Router` ka public API mat badalna."
:::

Do alag bugs hain. Pehle do tests ka symptom same hai: galat handler jeet raha hai (`/users/me` pe `userById`, `/files/latest/raw` pe `rawFile`). Teesra test status pe fail hota hai: `DELETE /users/42/` pe 405 chahiye tha, 404 mila.

<details class="disclosure"><summary>Hint</summary>

Dono priority tests mein param route **pehle** register hua hai. `match()` pehle matching route pe hi `return` kar deta hai, toh asal mein priority kaun decide kar raha hai? Aur doosre test ko dhyaan se dekho: dono patterns mein do-do static segments hain, toh "jis route mein zyada static segments, wo jeete" se kaam nahi chalega. 405 ke liye: repo mein ek method pehle se hai jo batata hai ki is path ke liye kaunse methods registered hain. `match()` use kab bulata hai?

</details>

### Good prompts to try

```text
Router.match() below returns the first registered route whose regex matches.
Spec: a static segment beats a {param}, which beats a *wildcard, compared segment by segment from the left.
Failing: routes "/files/{id}/raw" then "/files/latest/{format}"; GET /files/latest/raw returns rawFile, expected latestFile.
Write a Comparator<RoutePattern> that implements this spec and show how match() should use it.
Do not change the public API of Router, and do not sort by the number of static segments.
```

```text
Here are Router.match() and Router.allowedMethods(). A request with the wrong method returns 404,
but it must return 405 with the methods that do have this path, and 404 only if no method has it.
Show the smallest change to match(). Which path should allowedMethods get: the raw one or the normalised one, and why?
```

### Where the AI tends to be almost right

- **Static segments ginna.** AI aksar "specificity score = number of static segments" likhega. `/users/me` wala test pass ho jaata hai, par `/files/{id}/raw` aur `/files/latest/{format}` dono ka score 2 hai; tie pe registration order jeet jaata hai aur `static_priority_is_decided_left_to_right` fail. Rule **lexicographic** hai: pehla segment jahan dono alag hain, wahi decide karta hai.
- **`routes` list ko hi sort kar dena.** Matching theek ho jaati hai, par `routes()` ka contract "registration order" hai; ek debug endpoint jo route table dikhata hai, ab galat order dikhayega. Best match loop mein chuno, ya ek alag sorted copy rakho.
- **405 ka over-eager fix.** "Agar is method ka koi route match nahi hua aur router mein doosre methods ke routes hain toh 405" — path check kiye bina. `unknown_path_is_404` (abhi pass ho raha hai) toot jaata hai: `POST /nothing/here` pe 405 aane lagta hai. 405 tabhi jab **isi path** ke liye koi aur method registered ho.
- **405 ke liye naya loop, raw path pe.** AI aksar `match()` ke andar apna loop likh deta hai jo `tryMatch(route, rawPath)` bulata hai, normalise kiye bina. `DELETE /users/42` pe 405 aa jaata hai, par test `DELETE /users/42/` (trailing slash) bhejta hai aur wahan phir 404. Existing `allowedMethods(rawPath)` khud normalise karta hai; naya loop mat likho, wahi bulao.

<details class="disclosure"><summary>Solution walkthrough</summary>

**Bug 1: priority registration order se aa rahi thi.** `match()` routes ko registration order mein try karta tha aur pehle match pe `return`. Isliye jo pehle register hua, wahi jeeta. Spec left-to-right comparison hai, toh `RoutePattern` mein ek comparator banao (`Kind` enum ka order already STATIC, PARAM, WILDCARD hai):

```java nocheck
/** Static before param before wildcard, compared segment by segment from the left. */
public static final Comparator<RoutePattern> MORE_SPECIFIC_FIRST = (a, b) -> {
    int n = Math.min(a.segments.size(), b.segments.size());
    for (int i = 0; i < n; i++) {
        int c = a.segments.get(i).kind().compareTo(b.segments.get(i).kind());
        if (c != 0) return c;
    }
    return 0;
};
```

**Bug 2: 405 kabhi bana hi nahi.** `match()` ka Javadoc 405 ka vaada karta hai, aur `allowedMethods()` maujood hai, par `match()` use bulata hi nahi tha. Dono fixes ek saath:

```java nocheck
public synchronized MatchResult match(HttpMethod method, String rawPath) {
    String path = PathNormalizer.normalize(rawPath);
    Route best = null;
    Map<String, String> bestParams = null;
    for (Route route : routes) {
        if (route.method() != method) continue;
        Map<String, String> params = tryMatch(route, path);
        if (params != null && (best == null
                || RoutePattern.MORE_SPECIFIC_FIRST.compare(route.pattern(), best.pattern()) < 0)) {
            best = route;
            bestParams = params;
        }
    }
    if (best != null) return MatchResult.found(best.handler(), bestParams);
    Set<HttpMethod> allowed = allowedMethods(rawPath);      // normalises the path itself
    return allowed.isEmpty() ? MatchResult.notFound() : MatchResult.methodNotAllowed(allowed);
}
```

Saare tests dobara chalao: ab 10 pass, 5 fail (Part 2 ke chaar aur Part 3 ka ek). `match_examines_few_nodes` ka count 49,600 se 100,000 ho jaayega, kyunki ab har request saare GET routes dekhti hai. Ye expected hai, aur Part 3 ka motivation bhi.

Zor se bolo: "Priority ka koi code tha hi nahi, registration order hi priority ban gaya tha. Maine spec ko ek comparator mein likha, segment by segment, kyunki static count tie pe galat jawab deta hai. 405 ke liye existing `allowedMethods` ko wire kiya, path wahi normalised wala."

</details>

## Part 2: wildcard tail

::: interview
"Hamein static files serve karni hain: `GET /static/*path` register ho, aur `/static/css/app.css` pe `path = css/app.css` mile. Wildcard sirf aakhri segment ho sakta hai, uska naam hona chahiye, aur priority sabse kam hai: koi static ya param route match kare toh wahi jeete."
:::

Tests: `wildcard_captures_the_rest`, `wildcard_needs_at_least_one_segment`, `static_and_param_beat_wildcard`, `wildcard_must_be_last_and_named`. Abhi sab `UnsupportedOperationException` se fail ho rahe hain, jo `RoutePattern.parse` se aata hai.

<details class="disclosure"><summary>Hint</summary>

Teen jagah chhoni padengi, sirf ek nahi: `parse` (wildcard segment banao, aakhri hai ya nahi check karo), `toRegex` (wildcard ka regex param jaisa nahi ho sakta, kyunki usse `/` bhi cross karna hai), aur priority (Part 1 ka comparator agar `Kind` ke order pe chalta hai, toh ye free mein mil jaata hai). `wildcard_needs_at_least_one_segment` padho: `/static` aur `/static/` dono 404 hain.

</details>

### Good prompts to try

```text
Add wildcard support to RoutePattern (Java 21). A segment "*name" captures one or more remaining path segments
joined with "/". Rules: it must be the last segment, the name must match [A-Za-z_][A-Za-z0-9_]*, and the name
must not repeat a {param} name. Show the changes to parse() and toRegex() only. The regex is matched against
the normalised path (no trailing slash, no duplicate slashes).
```

```text
Here are my parse() and toRegex() after adding wildcards, and the test static_and_param_beat_wildcard.
For each request in the test, list which routes' regexes match and which one my match() returns. Do not change the code.
```

### Where the AI tends to be almost right

- **Sirf `parse` badalna.** Starter ka `toRegex()` har non-static segment ko `([^/]+)` bana deta hai. Wildcard parse ho gaya par regex param wala hi raha, toh `/static/css/app.css` match hi nahi hoga (do segments). Wildcard ko `(.+)` chahiye.
- **Wildcard branch mein `continue`.** AI aksar wildcard ke liye alag branch likhta hai jo `segments.add(...)` karke `continue` kar deta hai. Neeche wala name check (NAME regex + duplicate names) skip ho jaata hai, toh `/files/*` aur `/a/{name}/*name` dono accept ho jaate hain aur `wildcard_must_be_last_and_named` fail. Naya kind banao, check ko sab non-static segments pe chalne do.
- **Static segment ko quote na karna.** Agar AI `toRegex()` naya likhe aur `Pattern.quote` hata de, toh `robots.txt` ka `.` kisi bhi character se match karega aur `/static/robotsXtxt` galat route pe jaayega. Test ka aakhri assert yahi pakadta hai.

<details class="disclosure"><summary>Solution walkthrough</summary>

Linear (regex) version mein, Part 3 se pehle:

```java nocheck
// RoutePattern.parse
} else if (part.startsWith("*")) {
    if (i != parts.size() - 1) throw new IllegalArgumentException("a wildcard must be the last segment: " + pattern);
    s = new Segment(Kind.WILDCARD, part.substring(1));
}
// ... the existing name check (NAME regex + no duplicates) now covers PARAM and WILDCARD

// RoutePattern.toRegex
if (s.kind() == Kind.STATIC) sb.append(Pattern.quote(s.text()));
else if (s.kind() == Kind.PARAM) sb.append("([^/]+)");
else sb.append("(.+)");                                  // the rest, at least one character
```

Priority ke liye kuch naya nahi likhna pada: `Kind` enum mein WILDCARD aakhri hai, toh Part 1 ka comparator use apne aap sabse kam priority deta hai. `/static/v2/app.js` pe `{version}/manifest.json` wala route regex level pe match hi nahi karta, toh wildcard jeetta hai. Solution repo mein yahi rule trie (Part 3) mein wildcard child ko sabse aakhir mein try karke lagta hai.

Zor se bolo: "Wildcard ek naya segment kind hai. Teen jagah asar: parse, regex, aur priority. Priority ke liye maine enum order pe bharosa kiya, isliye ek line bhi nahi likhni padi; ye assumption maine comparator ke comment mein likh di."

</details>

## Part 3: `match()` ko fast banao

::: interview
"Production mein 2,000 se zyada routes hain aur har request saare routes ka regex compile karke try karti hai. Har request kuch hi routes ya nodes dekhe, routes kitne bhi hon. Koi aur test nahi tootna chahiye."
:::

Test `match_examines_few_nodes` 1,000 resources ke liye `GET /api/v1/resN/{id}` aur `POST /api/v1/resN` register karta hai, phir 100 GET requests bhejta hai. `Metrics` gin raha hai ki kitne routes (ya trie nodes) examine hue: abhi 49,600, Part 1 fix ke baad 100,000, target 1,000 ya kam. `static_dead_end_falls_back_to_param` **abhi pass ho raha hai**; ye wo test hai jo galat trie ko pakadta hai.

<details class="disclosure"><summary>Hint</summary>

Path ko segments mein todo aur ek segment trie banao: har node pe static children ka `Map`, ek param child, ek wildcard child. Lookup: pehle static child, phir param, phir wildcard. Ab `static_dead_end_falls_back_to_param` padho: `/users/me/orders` mein `me` static child se match hota hai, par us branch mein `orders` hai hi nahi. Greedy walk wahan kya karega? Aur param ka **naam** node pe rakhoge toh `param_values_are_extracted` ke `/users/{id}/...` aur `/users/{userId}/profile` ka kya hoga?

</details>

### Good prompts to try

```text
Replace the linear scan in Router with a segment trie, one per HttpMethod. Node: Map<String, Node> statics,
Node param, Node wildcard, Route route. Lookup order: static child, then param child, then wildcard,
and BACKTRACK when a branch dead-ends (e.g. "/users/me/orders" with routes "/users/me/settings" and "/users/{id}/orders").
Keep param names on the Route, not on the node. Call metrics.recordExamined() once per node visited.
Duplicate routes = two routes ending on the same node. Show the new RouteTrie class and Router.match only.
```

```text
Here is my RouteTrie.find(). Trace it for GET /users/me/orders with routes
GET /users/me, GET /users/{id}/orders, GET /users/me/settings.
List every node visited, the captured values list after each step, and the final result. Do not change the code.
```

### Where the AI tends to be almost right

- **Greedy walk, no backtracking.** AI ka pehla trie aksar `node = statics.containsKey(seg) ? statics.get(seg) : param` karta hai. Static branch dead-end hui toh seedha 404: `static_dead_end_falls_back_to_param` fail. Recursion (ya explicit stack) chahiye jo static fail hone pe param try kare, aur param fail hone pe wildcard.
- **Captured value ka cleanup bhoolna.** Backtracking ke saath param branch fail hui toh jo value list mein daali thi wo nikalni padegi (`values.remove(last)`); warna wildcard ya agla branch galat index pe galat value padhega.
- **Param name node pe.** `Node param` ke saath `String paramName` rakha toh `/users/{id}/orders/{orderId}` aur `/users/{userId}/profile` clash karte hain: ya registration pe exception, ya `profile` pe `{id=42}`. Naam `Route` pe rakho aur match ke baad positions se zip karo.
- **"Regex precompile kar do"** (`Pattern` ko `Route` mein cache). Asli speedup hai, par count abhi bhi O(routes) per request: 100,000 examined, test fail. Problem compile nahi, har route ko dekhna hai. Isi tarah sirf static routes ka `HashMap` bhi yahan kaam nahi karta: test ke saare GET routes param wale hain.

<details class="disclosure"><summary>Solution walkthrough</summary>

Naya `core/RouteTrie` (package-private), ek per method:

```java nocheck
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
```

`Router` ab `EnumMap<HttpMethod, RouteTrie>` rakhta hai. `match()` pehle request method ka trie dekhta hai; miss hone pe `allowedMethods` baaki tries mein wahi segments dhoondta hai, aur 405 ya 404 deta hai. Params: `route.pattern().paramNames()` ko captured values ke saath zip karo. `shape()` aur `toRegex()` ki zaroorat khatam: duplicate wahi hai jo same node pe khatam ho.

Ab saare 15 tests pass, aur test ka count lagbhag 500 hai (har request: root, `api`, `v1`, `resN`, param node). Zor se bolo: "Cost ab routes pe nahi, path ki length pe depend karti hai. Static → param → wildcard ka order aur backtracking hi Part 1 ka priority rule hai, toh comparator ki zaroorat nahi rahi. Worst case: bahut saare dead-end branches pe backtracking exponential ho sakti hai, par har node pe sirf ek param child hai, toh real route tables mein ye chhota rehta hai."

Agla step jo bol sakte ho: registration ke baad trie ko immutable bana do (build once, `volatile` reference swap), taaki `match()` bina lock ke chale; hot path pe `synchronized` sab requests ko ek line mein khada karta hai.

</details>

## What the interviewer grades here

| Kya dekhte hain | Strong signal | Weak signal |
|---|---|---|
| Orientation | Tests chalaye, priority spec Javadoc mein dhoondha, failures ke types alag kiye | Seedha "fix the router" prompt |
| Root cause | "Registration order hi priority ban gaya" pakda; 405 ke liye existing helper wire kiya | Static count wala score, tie pe phir galat |
| AI use | Spec ke saath narrow prompt, AI ke trie ko trace karwaya | AI ka trie bina dead-end case soche accept |
| Verification | Har part ke baad saare tests, pehle se pass wale guard tests bhi | Sirf target test chalaya, `unknown_path_is_404` tootna miss |
| Design sense | Param name `Route` pe, backtracking, duplicate = same node | Name node pe, greedy walk |
| Communication | Har fix ka cause aur trade-off ek line mein, lock-free next step | Chup-chaap typing |

## Quick recap

- Pehle tests chalao, phir spec dhoondo: "static > param > wildcard, left to right".
- Part 1: priority ka code hi nahi tha, registration order jeet raha tha. Rule lexicographic hai, static count nahi.
- 404 vs 405: 405 tabhi jab **isi path** ke liye koi aur method ho; Allow header deterministic order mein.
- Part 2: wildcard teen jagah chhoota hai: parse, regex (`(.+)`, quoted static text), priority (enum order).
- Part 3: segment trie, per-method; lookup static → param → wildcard with backtracking; param names `Route` pe.
- AI ka "almost right": static count score, greedy trie, regex cache jo ab bhi O(routes) hai.

::: card
@q `/users/{id}` pehle register hua, `/users/me` baad mein. Starter `GET /users/me` pe `userById` kyun deta tha?
@a `match()` routes ko registration order mein try karke pehle regex match pe `return` kar deta tha. Priority ka koi code tha hi nahi, toh registration order hi priority ban gaya. `{id}` ka regex `me` ko bhi match karta hai.
:::

::: card
@q Route specificity ke liye "number of static segments" score kyun galat hai?
@a `/files/{id}/raw` aur `/files/latest/{format}` dono mein do static segments hain; tie pe phir registration order jeetta hai. Spec lexicographic hai: pehla segment jahan dono alag hain (yahan segment 2: static `latest` vs `{id}`), wahi decide karta hai.
:::

::: card
@q 404 aur 405 mein farak router kaise decide karta hai?
@a Pehle request method ke routes mein path dhoondo. Na mile toh dekho kya **isi path** ke liye kisi aur method ka route hai: haan toh 405 with Allow header (wo methods), nahi toh 404. "Router mein doosre methods ke routes hain" kaafi nahi, path match hona chahiye.
:::

::: card
@q Wildcard `*path` ke liye starter ka `([^/]+)` regex kyun nahi chalega, aur `(.+)` "at least one segment" kaise pakka karta hai?
@a `([^/]+)` ek hi segment pakadta hai, `css/app.css` do segments hai. `(.+)` `/` bhi cross karta hai. Regex `^/static/(.+)$` hai aur path pehle normalise hota hai (`/static/` → `/static`), toh khaali tail kabhi match nahi hoti.
:::

::: card
@q Segment trie mein `/users/me/orders` ko greedy walk 404 kyun deta hai?
@a `me` static child mein jaata hai, par us branch mein `orders` nahi (sirf `settings` hai). Greedy walk wapas nahi aata. Sahi lookup backtrack karta hai: static fail → param `{id}` try → `/users/{id}/orders` milta hai, `id = me`.
:::

::: card
@q Trie mein param ka naam node pe kyun nahi rakhna chahiye?
@a `/users/{id}/orders/{orderId}` aur `/users/{userId}/profile` same param node share karte hain. Naam node pe hua toh ya registration pe clash, ya galat key. Naam `Route` pe rakho, lookup mein sirf values positions mein collect karo, end pe zip karo.
:::

::: card
@q Regex ko per-route precompile karna Part 3 ka jawab kyun nahi hai?
@a Compile ka cost hatega, par har request abhi bhi har route try karti hai: O(routes). Test ka counter "routes ya nodes examined" ginta hai, wo 100,000 hi rahega. Trie se cost path ki length pe aati hai.
:::

::: card
@q Part 3 ke baad router mein agla improvement kya bologe?
@a Routes startup pe register hote hain, toh trie build karke immutable bana do aur `volatile` reference se publish karo. `match()` bina lock ke chalega; abhi `synchronized` har request ko serialize karta hai.
:::

::: quiz
@q Routes: `GET /files/{id}/raw` (pehle), `GET /files/latest/{format}` (baad mein). Spec: static > param, left to right. `GET /files/latest/raw` ka sahi handler?
@options
- `rawFile`, kyunki wo pehle register hua
- `latestFile`, kyunki segment 2 pe static `latest` param `{id}` se jeetta hai
- Dono ka score barabar hai, toh 404
- `rawFile`, kyunki uska aakhri segment static hai
@answer 2
@explain Comparison left se right: segment 1 dono static, segment 2 pe `latest` (static) vs `{id}` (param). Wahi decide karta hai; aakhri segment tak jaana hi nahi padta.
:::

::: quiz
@q Routes: `GET /users/{id}`, `PUT /users/{id}`, `DELETE /orders/{id}`. Request `POST /orders/7/items`. Sahi response?
@options
- 405, Allow: DELETE
- 405, Allow: GET, PUT, DELETE
- 404
- 200 with `cancelOrder`
@answer 3
@explain `/orders/7/items` kisi bhi method ke kisi route se match nahi karta. 405 tabhi jab isi path ke liye koi aur method registered ho.
:::

::: quiz
@q Starter ka `toRegex()` non-static segment ko `([^/]+)` banata hai. Sirf `parse()` mein wildcard add kiya. `GET /static/css/app.css` (route `/static/*path`) pe kya hoga?
@options
- `path = css/app.css`
- `path = css`
- 404, kyunki regex ek hi segment pakadta hai aur path mein do hain
- `UnsupportedOperationException`
@answer 3
@explain `^/static/([^/]+)$` sirf `/static/x` jaisa path match karta hai. Wildcard ko `(.+)` chahiye, isliye `toRegex()` bhi badalna padta hai.
:::

::: quiz
@q AI ka trie lookup: `node = node.statics.getOrDefault(seg, node.param)`. Routes `GET /users/me/settings`, `GET /users/{id}/orders`. `GET /users/me/orders`?
@options
- `ordersOfUser` with `id = me`
- 404, kyunki static `me` branch mein `orders` nahi aur walk wapas nahi aata
- `mySettings`
- `NullPointerException` hamesha
@answer 2
@explain Greedy walk `me` static child pe chala gaya; wahan `orders` ka child nahi aur param bhi nahi, toh null. Backtracking chahiye: static branch fail hone pe param branch try karo.
:::

::: quiz
@q Part 3 ke liye in mein se kaunsa change `match_examines_few_nodes` pass karayega aur baaki tests bhi?
@options
- Har `Route` mein compiled `Pattern` cache karna
- Static routes ka `HashMap<String, Route>`, baaki linear
- Per-method segment trie, static → param → wildcard with backtracking
- Routes ko specificity se sort karke pehle match pe return
@answer 3
@explain Cache aur sort dono O(routes) per request rehte hain. Static `HashMap` yahan bekaar hai kyunki test ke saare GET routes param wale hain. Trie ka cost path ki length pe hai.
:::

::: quiz
@q Trie lookup mein param branch fail hone ke baad `values.remove(values.size() - 1)` kyun zaroori hai?
@options
- Memory bachane ke liye
- Warna fail hui branch ki value list mein reh jaati hai aur wildcard ya agla match galat position pe galat value padhta hai
- `ArrayList` ko sorted rakhne ke liye
- Thread safety ke liye
@answer 2
@explain Values positions se names ke saath zip hoti hain. Dead-end branch ki leftover value index shift kar deti hai, toh `path` ya koi param galat value le leta.
:::
