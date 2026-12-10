# Graphs II: Topo Sort, Union-Find, Shortest Paths, MST

[Graphs I](#/topic/dsa-18) mein tumne graph ko adjacency list mein banaya, BFS/DFS chalaya, grid ko graph ki tarah dekha aur unweighted shortest path (BFS levels) nikala. Wahan har edge "barabar" thi aur direction se zyada farak nahi padta tha. Is topic mein graph asli duniya jaisa ho jaata hai, aur chaar nayi families aati hain:

1. **Direction matter karti hai**: "course A se pehle B karo", "task X tabhi jab Y ho jaaye". Sawaal **order** ka hai, aur cycle ka matlab hai "kabhi ho hi nahi sakta". → **Topological sort**.
2. **Groups merge hote rehte hain**: "a aur b dost hain, b aur c dost hain, toh kitne friend circles?" Edges ek ek karke aati hain, aur har baar poora BFS chalana mehenga hai. → **Union-Find (DSU)**.
3. **Edges ka weight hai**: time, cost, distance. Kam edges ka matlab kam cost nahi, toh BFS ab shortest path nahi deta. → **Dijkstra, Bellman-Ford, Floyd-Warshall, 0-1 BFS**.
4. **Sabko sabse saste mein jodna hai**: "saare ghar cable se jodo, total cable minimum". → **Minimum Spanning Tree (Kruskal, Prim)**.

Har family ka ek chhota template hai. Ek baar samajh ke likh lo, phir question sirf ye pehchaanne ka khel hai ki kaunsa template lagega. Dijkstra aur Prim dono [Heap](#/topic/dsa-14) wali `PriorityQueue` aur lazy deletion pe chalte hain, toh woh topic taaza rakhna.

## Directed graphs aur DAG

Directed graph mein edge `u → v` ka matlab sirf u se v jaana hai, ulta nahi. Har node ke do numbers kaam aate hain:

- **in-degree**: kitni edges is node mein aa rahi hain (kitni cheezein iske pehle honi chahiye).
- **out-degree**: kitni edges is node se nikal rahi hain (kitni cheezein iska intezaar kar rahi hain).

**DAG** (Directed Acyclic Graph) = directed graph jismein koi cycle nahi. Har dependency wala system DAG hona chahiye: Maven modules, spreadsheet formulas, course prerequisites, Spring beans (Spring ka "circular dependency" error yaad hai? wahi cycle hai). Cycle hai toh koi valid order exist hi nahi karta: A ko B chahiye, B ko A, dono atke.

Prerequisite questions mein sabse pehli galti **edge ki direction** hoti hai. Course Schedule mein pair `[a, b]` ka matlab hai "a lene ke liye pehle b". Toh edge **b → a**. Rule: **arrow "pehle" se "baad" ki taraf jaata hai.**

Graphs I se ek important farak: undirected graph mein cycle pakadne ke liye "visited node dobara mila (aur woh parent nahi hai)" kaafi tha. Directed graph mein ye galat hai:

```text
A → B → D
A → C → D
```

A se DFS: B, phir D. Wapas aao, C, phir D dobara mila, aur woh "visited" hai. Lekin koi cycle nahi, D bas do raaston se pahunch mein hai. Directed cycle ka matlab hai **current DFS path** pe wapas aana, sirf "pehle kabhi visit hua" nahi. Isi liye directed graphs ke liye do alag techniques chahiye.

## Topological sort #1: Kahn's algorithm (in-degree queue)

**Topological order** = nodes ki aisi line jismein har edge `u → v` ke liye u, v se pehle aaye. Ye sirf DAG ka hota hai, aur ek se zyada valid orders ho sakte hain.

Kahn ka funda bilkul common sense hai: **jis kaam ki koi pending dependency nahi (in-degree 0), woh abhi kar sakte ho.** Use karo, aur uske baad wale kaamon ki ek dependency kam kar do. Jiski in-degree 0 ho gayi, woh ab ready hai.

1. Saari in-degrees gino. In-degree 0 wale saare nodes queue mein.
2. Queue se node u nikalo, order mein likho.
3. Har edge `u → v` pe `indeg[v]--`. 0 ho gaya toh v queue mein.
4. Queue khaali hone tak repeat.

**Cycle detection free mein milta hai**: order mein n se kam nodes aaye, toh baaki nodes ki in-degree kabhi 0 hui hi nahi. Matlab woh kisi cycle pe hain (ya kisi cycle ke peeche atke hain). Cycle ke har node ko apne pichhle node ka intezaar hai, toh pehla kadam koi le hi nahi sakta.

```java
class KahnTopo {
    // Returns a topological order of nodes 0..n-1, or an empty array if the graph has a cycle.
    int[] topoSort(int n, List<List<Integer>> graph) {
        int[] indeg = new int[n];
        for (int u = 0; u < n; u++) for (int v : graph.get(u)) indeg[v]++;
        Deque<Integer> queue = new ArrayDeque<>();
        for (int u = 0; u < n; u++) if (indeg[u] == 0) queue.offer(u);
        int[] order = new int[n];
        int idx = 0;
        while (!queue.isEmpty()) {
            int u = queue.poll();
            order[idx++] = u;
            for (int v : graph.get(u)) {
                if (--indeg[v] == 0) queue.offer(v);    // v's last pending dependency is done
            }
        }
        return idx == n ? order : new int[0];            // fewer than n => some nodes sit on a cycle
    }
}
```

Time O(V + E): har node ek baar queue mein, har edge ek baar decrement. Kahn ke do bonus:

- **Levels**: queue ko level by level process karo (BFS wala `size` loop), toh har level ek "semester" ya ek "parallel round" hai. "Minimum semesters" jaise questions yahi hain.
- **Lexicographically smallest order**: `ArrayDeque` ki jagah `PriorityQueue<Integer>` lo. Har step pe ready nodes mein se sabse chhota nikalega. Time O((V + E) log V).

## Topological sort #2: DFS with three colours

DFS wala tareeka har node ko teen mein se ek rang deta hai:

| Colour | Matlab |
|---|---|
| White (0) | Abhi tak visit nahi hua |
| Grey (1) | Visit shuru hua, abhi **current DFS path pe** hai (recursion stack mein) |
| Black (2) | Poora ho gaya: iske saare descendants explore ho chuke |

Edge `u → v` mili aur v **grey** hai → v current path pe hai, aur tum ghoom ke wapas usi pe aa gaye: **cycle** (back edge). v **black** hai → v ka kaam pehle hi khatam, ye cycle nahi (upar wala A-B-C-D diamond yahi case hai). "Visited" ko do hisson mein baantna hi directed cycle ko sahi pakadta hai.

Order kahan se aata hai? Node **black tab hota hai** jab uske saare descendants black ho chuke hon. Toh har node apne saare "baad wale" nodes ke **baad** finish hota hai. Finish order (post-order) ko **reverse** karo: ab har node apne descendants se pehle hai. Yahi topological order hai.

```java
class DfsTopo {
    private static final int WHITE = 0, GREY = 1, BLACK = 2;

    // Returns a topological order, or an empty list if there is a cycle.
    List<Integer> topoSort(int n, List<List<Integer>> graph) {
        int[] color = new int[n];
        List<Integer> finished = new ArrayList<>();
        for (int u = 0; u < n; u++) {
            if (color[u] == WHITE && hasCycle(u, graph, color, finished)) return new ArrayList<>();
        }
        Collections.reverse(finished);               // reverse post-order = topological order
        return finished;
    }

    private boolean hasCycle(int u, List<List<Integer>> graph, int[] color, List<Integer> finished) {
        color[u] = GREY;                             // u is on the current path
        for (int v : graph.get(u)) {
            if (color[v] == GREY) return true;       // back edge: we came back onto our own path
            if (color[v] == WHITE && hasCycle(v, graph, color, finished)) return true;
        }
        color[u] = BLACK;                            // every descendant is done
        finished.add(u);                             // post-order position
        return false;
    }
}
```

### Kahn ya DFS: kab kaunsa

| | Kahn (BFS) | DFS three colours |
|---|---|---|
| Cycle kaise pakda | processed count < n | grey node pe edge |
| Order | queue se nikalne ka order | post-order ka reverse |
| Recursion | nahi, iterative | haan; 10^5 nodes ki chain pe `StackOverflowError` ka risk |
| Levels / min semesters | natural (BFS levels) | mushkil |
| Lexicographically smallest order | queue ko `PriorityQueue` bana do | mushkil |
| Har node ka answer uske descendants se | reverse graph pe Kahn | natural: post-order mein children pehle done |

Default **Kahn** rakho: iterative hai, cycle check ek line ka hai, aur interview mein samjhaana aasaan hai. DFS tab lo jab har node ka answer uske descendants se banta ho ("is node se koi cycle reachable hai?", "is node ke neeche sabse ameer kaun?"). Woh asal mein DAG pe memoised DFS hai.

::: tip
**DAG pe DP = topological order mein relax.** Nodes topo order mein process karo, aur har edge `u → v` pe `best[v] = max/min(best[v], best[u] + w)`. Jab u process hota hai, uske saare predecessors pehle hi ho chuke, toh `best[u]` final hai. Isse DAG pe shortest **ya longest** path O(V + E) mein milta hai. General graph pe longest simple path NP-hard hai; DAG pe nahi, kyunki cycle hi nahi. "Saare tasks khatam hone mein minimum kitna time" (Parallel Courses III) isi shape ka hai.
:::

## Union-Find (Disjoint Set Union)

Socho 10^5 log hain aur ek ek karke khabar aati hai "a aur b dost hain". Beech beech mein sawaal: "kya x aur y ek hi circle mein hain?" Har sawaal pe BFS chalaya toh har query O(V + E). Union-Find dono kaam lagbhag O(1) mein karta hai.

Idea: har group ek **tree** hai, aur tree ka **root** us group ka representative (leader) hai. Bas ek array chahiye: `parent[x]`.

- **find(x)**: parent, phir uska parent, ... chalte jao jab tak root na mile (`parent[r] == r`). Do elements same group mein hain **iff** `find(a) == find(b)`.
- **union(a, b)**: dono ke root nikalo. Same hain toh kuch nahi (pehle se ek group). Alag hain toh ek root ko doosre ke neeche laga do.

Bina optimization ke tree ek lambi chain ban sakta hai (1 ke neeche 2, uske neeche 3, ...), aur find O(n) ho jaata hai. Do optimizations ise theek karti hain:

1. **Path compression**: find ke raaste mein jo bhi nodes mile, unhe seedha root ke neeche laga do. Agli baar ek hi jump.
2. **Union by size (ya rank)**: hamesha **chhote** tree ko **bade** ke neeche lagao. Koi node jab bhi ek level neeche jaata hai, uska tree kam se kam double hota hai, toh height kabhi O(log n) se zyada nahi hoti.

```java
class DSU {
    private final int[] parent, size;
    private int components;

    DSU(int n) {
        parent = new int[n];
        size = new int[n];
        components = n;                                  // every element starts alone
        for (int i = 0; i < n; i++) {
            parent[i] = i;
            size[i] = 1;
        }
    }

    int find(int x) {
        if (parent[x] != x) parent[x] = find(parent[x]); // path compression: point straight at the root
        return parent[x];
    }

    // Returns false if a and b were already in the same set.
    boolean union(int a, int b) {
        int ra = find(a), rb = find(b);
        if (ra == rb) return false;
        if (size[ra] < size[rb]) { int t = ra; ra = rb; rb = t; }
        parent[rb] = ra;                                 // smaller tree goes under the bigger one
        size[ra] += size[rb];
        components--;
        return true;
    }

    int components() { return components; }

    int sizeOf(int x) { return size[find(x)]; }
}
```

**Complexity**: dono optimizations ke saath har operation amortised **O(α(n))**, jahan α inverse Ackermann function hai. Ye itna dheere badhta hai ki kisi bhi practical n ke liye 4 se upar nahi jaata, toh asal mein constant. Sirf ek optimization ho toh O(log n). Interview mein "near-constant amortised, inverse Ackermann" ek line kaafi hai, proof koi nahi poochta.

(Rank wala version size ki jagah height ka upper bound rakhta hai. Result same; size ka fayda ye ki "component kitna bada hai" free mein mil jaata hai.)

### DSU ke chaar kaam jo baar baar aate hain

1. **Components gino.** `components = n` se shuru, har *successful* union pe `--`. "Network connect karne ke liye kitne operations" = components − 1 (agar cables kaafi hain).
2. **Redundant edge / undirected cycle.** `union(a, b)` ne false lautaya → a aur b pehle se jude the, toh ye edge cycle banati hai. Redundant Connection tutorial yahi hai.
3. **Grouping.** Saare unions ke baad har element ka `find(x)` nikalo aur `Map<Integer, List<...>>` mein root → members bharo. Har root ek group.
4. **Non-integer keys.** Elements strings hain (emails, variable names)? Pehle unhe ids do: `Map<String, Integer> id`, aur `id.putIfAbsent(s, id.size())`. Ab normal int DSU. Grid ke cell (r, c) ka id `r * cols + c`.

::: note
DSU sirf **jodna** jaanta hai, todna nahi. "Edges hatao, phir connectivity batao" jaise sawaal mein ulta socho: saari deletions pehle hi maan lo aur edges ko **reverse order** mein jodte jao (offline processing). Aur DSU raasta nahi batata, sirf "jude hain ya nahi". Raasta chahiye toh BFS/DFS.
:::

**DSU ya BFS/DFS?** Graph poora mila aur ek baar components chahiye → dono O(V + E). Edges dheere dheere aa rahi hain (beech mein queries), ya kisi khaas order mein jodni hain (jaise weight se, Kruskal) → DSU.

## Shortest paths: pehle weights dekho

Weighted graph mein "sabse chhota raasta" = **total weight** minimum, edges ki ginti nahi. BFS kyun fail hota hai: A → B direct 10 ka hai, A → C → B 1 + 1 = 2 ka. BFS B ko pehle level pe pakad ke 10 bol dega.

Algorithm weights decide karte hain:

- Sab weights barabar (ya unweighted) → **BFS**, O(V + E). [Graphs I](#/topic/dsa-18) wala.
- Weights sirf 0 ya 1 → **0-1 BFS**, O(V + E).
- Weights non-negative → **Dijkstra**, O((V + E) log V).
- Negative weights, ya "zyada se zyada k edges" → **Bellman-Ford**, O(V · E).
- Har pair ke beech distance, n chhota → **Floyd-Warshall**, O(n³).

## Dijkstra

Dijkstra BFS ka weighted bhai hai. BFS ki queue "sabse kam edges wala" pehle nikaalti hai; Dijkstra ki **PriorityQueue** "sabse kam distance wala" pehle nikaalti hai.

1. `dist[src] = 0`, baaki infinity. PQ mein `{0, src}`.
2. PQ se sabse chhota `{d, u}` nikalo. **Ye u ka final shortest distance hai.**
3. u ke har padosi v ko **relax** karo: `d + w < dist[v]` hai toh `dist[v] = d + w` aur PQ mein `{dist[v], v}` daalo.

Step 2 sahi kyun hai? Jab u PQ ke top pe d ke saath hai, baaki saare pending nodes ka distance ≥ d hai. u tak koi bhi "doosra raasta" unmein se kisi node se hoke aayega, aur uske aage sirf **non-negative** edges judengi. Toh woh raasta ≥ d hi hoga, aur u final hai. Ye [Greedy](#/topic/dsa-16) wala hi argument hai: aaj ka sabse sasta choice kabhi pachhtaata nahi.

### Lazy deletion: stale entries skip karo

Java ki `PriorityQueue` mein decrease-key nahi hai ([Heap](#/topic/dsa-14) topic yaad karo). Toh jab `dist[v]` 9 se 5 hota hai, purani `{9, v}` entry PQ mein padi rehti hai aur hum nayi `{5, v}` daal dete hain. Pehle 5 wali niklegi. Baad mein 9 wali niklegi: tab `9 > dist[v]`, toh woh **stale** hai, bas phenk do. Ye ek line bahut zaroori hai: iske bina har stale entry pe v ke saare padosi dobara scan hote hain.

```java
class DijkstraTemplate {
    // graph.get(u) holds {v, w} pairs with w >= 0. Returns the shortest distance from src to every node.
    long[] shortest(List<List<int[]>> graph, int src) {
        int n = graph.size();
        long[] dist = new long[n];
        Arrays.fill(dist, Long.MAX_VALUE);
        dist[src] = 0;
        PriorityQueue<long[]> pq = new PriorityQueue<>((a, b) -> Long.compare(a[0], b[0])); // {dist, node}
        pq.offer(new long[]{0, src});
        while (!pq.isEmpty()) {
            long[] top = pq.poll();
            long d = top[0];
            int u = (int) top[1];
            if (d > dist[u]) continue;                  // stale entry: u was already finalised with less
            for (int[] e : graph.get(u)) {
                int v = e[0];
                long nd = d + e[1];
                if (nd < dist[v]) {                     // relax
                    dist[v] = nd;
                    pq.offer(new long[]{nd, v});
                }
            }
        }
        return dist;                                    // Long.MAX_VALUE = unreachable
    }
}
```

**Complexity**: har edge max ek push karti hai, toh PQ mein O(E) entries, aur har push/pop O(log E) = O(log V) (kyunki E ≤ V²). Total **O((V + E) log V)**, space O(V + E).

**Target ek hi node hai?** Jab target PQ se **pehli baar (non-stale)** nikle, wahi answer hai. Turant return karo, baaki graph explore karne ki zaroorat nahi.

### Negative edge pe Dijkstra kyun tootta hai

```text
S → A (2),  A → C (1),  S → B (5),  B → A (−4)
```

S nikla: A = 2, B = 5. A nikla (sabse chhota), "final", C = 3. C nikla, final 3. B nikla, aur ab B → A se 5 − 4 = 1 mila, jo 2 se kam hai. Lekin A aur uske through C pehle hi final ho chuke the. Sahi answer A = 1, C = 2. Upar wala proof "aage sirf non-negative edges judengi" pe tika tha; negative edge ne woh tod diya. Negative weights → **Bellman-Ford**.

::: warn
BFS ki aadat: node ko **queue mein daalte waqt** visited mark karna. Dijkstra mein ye galat hai, kyunki pehli baar push hua distance zaroori nahi ki shortest ho (upar `{9, v}` pehle push hua tha). Node final sirf **PQ se nikalte waqt** hota hai. Ya toh `d > dist[u]` wala stale check rakho, ya `boolean[] done` jo **pop pe** true ho (aur already done node pop ho toh skip). Dono same kaam karte hain.
:::

### Dijkstra ke variants: "distance" ki definition badlo

Dijkstra sirf "sum" ke liye nahi hai. Koi bhi path cost jo raasta lamba karne pe **behtar nahi hoti** (monotonic), uspe chalta hai. Bas relax ka formula badlo:

| Question | Path ka cost | Relax | PQ |
|---|---|---|---|
| Normal shortest path | weights ka sum | `d + w` | min-heap |
| Path With Minimum Effort | raaste ka **max** jump | `max(d, abs(h[v] - h[u]))` | min-heap |
| Swim in Rising Water | raaste ki **max** height | `max(d, grid[v])` | min-heap |
| Path with Maximum Probability | probabilities ka **product** | `d * p` | **max**-heap (p ≤ 1, toh product kabhi badhta nahi) |

Beech wale do **minimax** problems hain: "raaste ki sabse buri edge, kam se kam kitni buri?" Effort wala question tutorial mein hai. Minimax ke do aur tareeke interviewer ko batane layak hain: (a) answer pe **binary search** + BFS ("kya effort ≤ X mein pahunch sakte hain?"); (b) edges ko weight se sort karke DSU mein jodte jao, jis edge pe source aur target jud jaayein wahi answer (Kruskal jaisa).

### Shortest paths gin'na

"Kitne alag shortest paths hain?" Dijkstra ke saath ek `ways[]` array, `ways[src] = 1`:

```java nocheck
long nd = d + w;
if (nd < dist[v]) {                   // strictly better: every old way into v is no longer shortest
    dist[v] = nd;
    ways[v] = ways[u];
    pq.offer(new long[]{nd, v});
} else if (nd == dist[v]) {           // another, equally short way into v
    ways[v] = (ways[v] + ways[u]) % MOD;
}
```

Kyun chalta hai: jab u PQ se nikalta hai, uske saare shortest-path predecessors (jinka distance u se **kam** hai) pehle hi nikal chuke, toh `ways[u]` tab tak final hai. Teen dhyaan ki baatein: (1) strictly better pe ways **replace**, barabar pe **jodo**; (2) distances `long` mein aur ways modulo mein; (3) ye argument **positive** weights pe tika hai. Zero-weight edge ho toh same distance wala predecessor u ke baad bhi nikal sakta hai, aur ginti galat.

## Bellman-Ford

Bellman-Ford sabse seedha shortest path algorithm hai: **saari edges ko V − 1 baar relax karo.** Bas.

```text
repeat V − 1 times:
    for every edge (u, v, w):
        if dist[u] + w < dist[v]:  dist[v] = dist[u] + w
```

**V − 1 kyun?** Negative cycle nahi hai toh har shortest path **simple** hai (koi node repeat nahi), toh usmein max V − 1 edges. Round 1 ke baad har woh node sahi hai jiska shortest path 1 edge ka hai, round 2 ke baad 2 edges wale, aur round i ke baad **kam se kam** woh saare jinka shortest path ≤ i edges ka hai. V − 1 rounds mein sab.

**Negative cycle detection**: V − 1 rounds ke baad ek aur round chalao. Ab bhi koi distance ghata → source se koi negative cycle reachable hai. Us cycle ke chakkar lagate raho, cost ghat'ti rahegi, toh "shortest" defined hi nahi.

```java
class BellmanFord {
    // edges[i] = {u, v, w}, w may be negative. Returns null if a negative cycle is reachable from src.
    long[] shortest(int n, int[][] edges, int src) {
        final long INF = Long.MAX_VALUE / 4;
        long[] dist = new long[n];
        Arrays.fill(dist, INF);
        dist[src] = 0;
        for (int round = 1; round < n; round++) {          // n - 1 rounds
            boolean changed = false;
            for (int[] e : edges) {
                if (dist[e[0]] != INF && dist[e[0]] + e[2] < dist[e[1]]) {
                    dist[e[1]] = dist[e[0]] + e[2];
                    changed = true;
                }
            }
            if (!changed) break;                            // nothing moved: already final
        }
        for (int[] e : edges) {                             // one extra round
            if (dist[e[0]] != INF && dist[e[0]] + e[2] < dist[e[1]]) return null;
        }
        return dist;
    }
}
```

Time **O(V · E)**: Dijkstra se slow, lekin negative edges sambhalta hai aur PQ bhi nahi chahiye. `dist[e[0]] != INF` check zaroori hai: unreachable node se "INF + negative" bhi INF se chhota dikhta hai.

### "At most k stops" variant: pichhle round ki copy

Cheapest Flights Within K Stops jaisa sawaal: k stops = **max k + 1 edges**. Yahan invariant thoda tight chahiye: round i ke baad `dist` mein **sirf** ≤ i edges wale paths. Toh k + 1 rounds chalao.

Pakad ye hai: upar wala code ek hi `dist` array mein update karta hai. Ek round mein `0 → 1` relax hua aur usi round mein aage `1 → 2` ne naya `dist[1]` use kar liya: **ek round mein do edges**. Normal Bellman-Ford mein ye theek hai (bas jaldi converge hota hai), lekin edge-count ki limit ho toh galat. Fix: har round **pichhle round ki copy** se padho aur nayi array mein likho:

```java nocheck
for (int round = 0; round <= k; round++) {   // k + 1 rounds = at most k + 1 edges
    int[] next = dist.clone();
    for (int[] f : flights) {
        if (dist[f[0]] != INF && dist[f[0]] + f[2] < next[f[1]]) next[f[1]] = dist[f[0]] + f[2];
    }
    dist = next;
}
```

Tutorial mein ek chhota example hai jahan copy ke bina answer galat aata hai, aur ye bhi ki plain Dijkstra yahan kyun fail hota hai.

## Floyd-Warshall: har pair ka shortest path

Jab **har** node se **har** node tak distance chahiye aur n chhota hai (≤ 100–400), toh teen loops:

```java
class FloydWarshall {
    // Directed edges {u, v, w}. For an undirected graph, also set d[v][u].
    long[][] allPairs(int n, int[][] edges) {
        final long INF = Long.MAX_VALUE / 4;
        long[][] d = new long[n][n];
        for (long[] row : d) Arrays.fill(row, INF);
        for (int i = 0; i < n; i++) d[i][i] = 0;
        for (int[] e : edges) d[e[0]][e[1]] = Math.min(d[e[0]][e[1]], e[2]);
        for (int k = 0; k < n; k++) {                  // k MUST be the outermost loop
            for (int i = 0; i < n; i++) {
                if (d[i][k] == INF) continue;
                for (int j = 0; j < n; j++) {
                    if (d[k][j] != INF && d[i][k] + d[k][j] < d[i][j]) d[i][j] = d[i][k] + d[k][j];
                }
            }
        }
        return d;                                      // d[i][i] < 0 means i sits on a negative cycle
    }
}
```

Ye asal mein DP hai: round k ke baad `d[i][j]` = i se j ka shortest path jo beech mein sirf nodes `0..k` use kare. Naya node k allow hua: ya toh path k se nahi guzarta (purana value), ya `i → k → j`. Isi liye **k sabse bahar**: andar rakha toh `d[i][k]` aur `d[k][j]` us waqt tak poore bane hi nahi hote.

O(n³): n = 100 pe 10^6, n = 400 pe 6.4 × 10^7, theek hai. Negative edges chalte hain, aur `d[i][i] < 0` → negative cycle. Alternative: har node se Dijkstra, O(V · (V + E) log V), jo sparse graph pe tez hai. Lekin chhote n pe Floyd chhe line ka hai aur galti ka chance kam.

## 0-1 BFS: weights sirf 0 ya 1

Grid questions mein aksar hota hai: "arrow ki direction mein chalna free, direction badalna 1", ya "khaali cell free, obstacle todna 1". Weights sirf 0 aur 1 hain. Dijkstra chalega, lekin ek chhota aur tez trick hai: **deque**.

- 0-weight edge se v mila → v **aage** (`offerFirst`): same distance, abhi process ho.
- 1-weight edge se → v **peeche** (`offerLast`): distance + 1, current layer ke baad.

```java
class ZeroOneBfs {
    // graph.get(u) holds {v, w} with w in {0, 1}.
    int[] shortest(List<List<int[]>> graph, int src) {
        int n = graph.size();
        int[] dist = new int[n];
        Arrays.fill(dist, Integer.MAX_VALUE);
        dist[src] = 0;
        Deque<Integer> dq = new ArrayDeque<>();
        dq.offerFirst(src);
        while (!dq.isEmpty()) {
            int u = dq.pollFirst();
            for (int[] e : graph.get(u)) {
                int v = e[0], w = e[1];
                if (dist[u] + w < dist[v]) {
                    dist[v] = dist[u] + w;
                    if (w == 0) dq.offerFirst(v);       // same distance: process right away
                    else dq.offerLast(v);               // one more: wait behind the current layer
                }
            }
        }
        return dist;
    }
}
```

Kyun sahi hai: deque mein hamesha sirf do distances hote hain, d aur d + 1, sorted order mein (aage d, peeche d + 1). Toh deque ek muft ka priority queue ban jaata hai, bina log factor ke: **O(V + E)**. Ek node do baar deque mein aa sakta hai (pehle 1-edge se, phir 0-edge se behtar); doosri baar nikalne pe kuch relax nahi hota, toh koi nuksaan nahi.

## Minimum Spanning Tree

Undirected, connected, weighted graph. **Spanning tree** = edges ka aisa subset jo saare V nodes ko jode aur cycle na ho, yaani exactly V − 1 edges. **MST** = jiska total weight minimum ho. Real life: saare ghar ya servers ko sabse kam cable mein jodna.

Dono algorithms greedy hain aur ek hi property pe tike hain. **Cut property**: nodes ko kisi bhi tarah do hisson mein baanto; dono hisson ko jodne wali sabse sasti edge kisi na kisi MST mein zaroor hoti hai. (Agar nahi hoti, toh MST mein us cut ko cross karne wali koi mehengi edge hogi; use hata ke sasti wali lagao, tree bana raha aur sasta ho gaya.)

### Kruskal: edges sort karo + DSU

1. Saari edges weight ke hisaab se sort.
2. Sasti se mehengi: edge `(u, v)` ke endpoints alag components mein hain → le lo (`union`). Same component mein hain → skip (cycle banti).
3. V − 1 edges ho gayi toh ruk jao.

```java
class Kruskal {
    // edges[i] = {u, v, w}, undirected. Returns the MST weight, or -1 if the graph is disconnected.
    long mstWeight(int n, int[][] edges) {
        int[][] sorted = edges.clone();
        Arrays.sort(sorted, (a, b) -> Integer.compare(a[2], b[2]));
        int[] parent = new int[n];
        for (int i = 0; i < n; i++) parent[i] = i;
        long total = 0;
        int used = 0;
        for (int[] e : sorted) {
            if (used == n - 1) break;                   // tree complete
            int ra = find(parent, e[0]), rb = find(parent, e[1]);
            if (ra == rb) continue;                     // would close a cycle
            parent[ra] = rb;
            total += e[2];
            used++;
        }
        return used == n - 1 ? total : -1;
    }

    private int find(int[] parent, int x) {
        while (parent[x] != x) {
            parent[x] = parent[parent[x]];              // path halving: a cheap iterative compression
            x = parent[x];
        }
        return x;
    }
}
```

Time O(E log E), sorting ka; DSU wala hissa lagbhag O(E). (Yahan iterative find hai, toh union by size ke bina bhi recursion ka darr nahi.)

### Prim: ek node se tree ugao (PQ)

1. Kisi bhi node se shuru karo, woh tree mein.
2. Tree se bahar jaane wali **sabse sasti** edge lo (PQ se), uska naya node tree mein.
3. Naye node ki edges PQ mein daalo. Stale entries (node pehle hi tree mein) skip, Dijkstra jaisa.

```java
class Prim {
    // Undirected graph: graph.get(u) holds {v, w}. Returns the MST weight, or -1 if disconnected.
    long mstWeight(List<List<int[]>> graph) {
        int n = graph.size();
        boolean[] inTree = new boolean[n];
        PriorityQueue<int[]> pq = new PriorityQueue<>((a, b) -> Integer.compare(a[0], b[0])); // {w, node}
        pq.offer(new int[]{0, 0});
        long total = 0;
        int added = 0;
        while (!pq.isEmpty() && added < n) {
            int[] top = pq.poll();
            int u = top[1];
            if (inTree[u]) continue;                    // stale: u already joined through a cheaper edge
            inTree[u] = true;
            total += top[0];
            added++;
            for (int[] e : graph.get(u)) {
                if (!inTree[e[0]]) pq.offer(new int[]{e[1], e[0]});
            }
        }
        return added == n ? total : -1;
    }
}
```

Dijkstra se farak sirf ek jagah hai: Prim ke PQ mein **edge ka weight** (`w`) jaata hai, Dijkstra mein **source se poora distance** (`d + w`). Ye chhota sa farak interview mein confusion ka bada source hai.

**Kab kaunsa**:

| Situation | Choice | Kyun |
|---|---|---|
| Edge list mili hai, graph sparse | Kruskal | sort + DSU, sabse kam code |
| Dense / complete graph (har point se har point, E ≈ V²) | Prim ka O(V²) array version | edge list banani hi nahi padti; V = 1000 pe ~10^6 kaam |
| Adjacency list, medium density | Prim with PQ | O(E log V) |
| Kuch edges force-include / exclude karke MST dobara | Kruskal | sorted edge list reuse ho jaati hai |

Min Cost to Connect All Points tutorial mein Prim ka O(V²) version aur Kruskal dono hain.

## Advanced (short): bridges aur Eulerian path

### Tarjan: bridges (critical connections)

**Bridge** = woh undirected edge jise hatane se graph toot jaaye (components badh jaayein), jaise network ka "single point of failure". Brute force: har edge hatao aur connectivity check karo, O(E · (V + E)). Tarjan ek hi DFS mein karta hai:

- `disc[u]`: DFS mein u kis time pe pehli baar mila.
- `low[u]`: u ke DFS subtree se, **ek back edge** use karke, sabse purana (sabse chhota `disc`) kaunsa node pahunch mein hai.

Tree edge `u → v` (v child) bridge hai **iff `low[v] > disc[u]`**: v ka poora subtree is edge ke bina u ya usse upar kisi node tak nahi pahunch sakta. Edge hatao, subtree kat gaya.

```java nocheck
void dfs(int u, int parentEdge) {
    disc[u] = low[u] = ++timer;                  // disc[u] == 0 means unvisited
    for (int[] e : graph.get(u)) {               // e = {v, edgeId}
        int v = e[0];
        if (e[1] == parentEdge) continue;        // don't walk back over the same edge
        if (disc[v] == 0) {                      // tree edge
            dfs(v, e[1]);
            low[u] = Math.min(low[u], low[v]);
            if (low[v] > disc[u]) bridges.add(e[1]);
        } else {
            low[u] = Math.min(low[u], disc[v]);  // back edge to an ancestor
        }
    }
}
```

Parent ko **edge id** se skip karo, node se nahi: u aur v ke beech do parallel edges hon toh dono mein se koi bridge nahi, aur node-skip wala code ye miss karta hai. Time O(V + E). Articulation points (cut vertices) isi ka cousin hai: condition `low[v] >= disc[u]`, aur DFS root ke liye alag rule (2+ children).

### Hierholzer: Eulerian path (har edge exactly ek baar)

**Eulerian path** = aisa walk jo har **edge** ko exactly ek baar use kare (nodes repeat ho sakte hain). Directed graph mein ye tab exist karta hai jab saari edges ek connected hisse mein hon, ek node pe `out - in = 1` (start), ek pe `in - out = 1` (end), aur baaki sab pe in = out. Sab pe in = out ho toh circuit hai, kahin se bhi shuru karo.

Hierholzer: start se DFS karo, aur har edge use karte hi **graph se hata do**. Jab node pe koi edge na bache (atak gaye), tab us node ko route ke **aage** jodo (post-order). End mein route hi Eulerian path hai.

```java nocheck
void visit(int u) {
    while (!adj.get(u).isEmpty()) {
        int v = adj.get(u).poll();     // consume the edge u -> v so it is never used again
        visit(v);
    }
    route.addFirst(u);                 // post-order: u goes in front of everything walked after it
}
```

Post-order kyun? Greedy walk kabhi jaldi dead end mein atak jaata hai jabki kuch edges baaki hon. Jo node pehle atakta hai, woh path ka **aakhri** hissa hai, aur baaki chhoote hue loops apne aap beech mein jud jaate hain. Reconstruct Itinerary mein "lexically smallest" ke liye har node ki outgoing edges sorted order mein consume karo. Time O(E log E) sorting ke saath.

## Algorithm choice: ek table mein

| Situation | Algorithm | Time |
|---|---|---|
| Unweighted / sab edges barabar, shortest path | BFS | O(V + E) |
| Weights sirf 0 ya 1 | 0-1 BFS (deque) | O(V + E) |
| Non-negative weights, ek source | Dijkstra (PQ + lazy deletion) | O((V + E) log V) |
| Negative weights, negative cycle check | Bellman-Ford | O(V · E) |
| "At most k edges / stops" | Bellman-Ford, k + 1 rounds with copy | O(k · E) |
| All pairs, n ≤ ~400 | Floyd-Warshall | O(n³) |
| DAG pe shortest / longest path | Topo order + relax | O(V + E) |
| Connectivity, groups merge, edges online aati hain | Union-Find | ~O(α(n)) per op |
| Dependencies ka order, directed cycle | Topo sort (Kahn / DFS colours) | O(V + E) |
| Sabko minimum total cost mein jodo | MST: Kruskal / Prim | O(E log E) / O(V²) dense |
| Kaunsi edge hatane se graph tootega | Tarjan bridges | O(V + E) |
| Har edge exactly ek baar | Hierholzer | O(E), sorting ho toh O(E log E) |

## Agar question mein X dikhe → Y socho

| Question mein ye dikhe | Ye socho |
|---|---|
| "Prerequisites", "dependencies", "X se pehle Y" | Directed graph, edge "pehle → baad", topo sort |
| "Kya saare tasks / courses ho sakte hain?" | Kahn + `processed == n` (cycle check) |
| "Ek valid order do" | Kahn ka queue order; cycle → khaali |
| "Minimum semesters / rounds", "parallel mein kitne steps" | Kahn level by level |
| "Lexicographically smallest valid order" | Kahn with `PriorityQueue` |
| "Safe nodes", "koi bhi raasta cycle mein nahi jaata" | Reverse graph + Kahn, ya DFS colours |
| Har task ka time, sab khatam hone ka minimum time | Topo order + longest path DP |
| "Same group", "friend circles", "a == b equations" | Union-Find |
| "Kaunsi edge hatao ki tree ban jaaye" | DSU: pehli edge jiska `union` false lautaye |
| Strings / emails jo same entity ke hain | String → id map + DSU, phir root → members |
| "Kitne cables / operations chahiye sab jodne ke liye" | DSU components − 1 |
| Weighted graph, non-negative, "minimum time / cost" | Dijkstra |
| Path ka cost = raaste ki max edge / max height | Minimax Dijkstra (ya binary search + BFS) |
| "Maximum probability" path | Dijkstra with max-heap, multiply |
| "Number of shortest paths" | Dijkstra + `ways[]` (better → replace, equal → add) |
| "At most k stops / edges" | Bellman-Ford k + 1 rounds with copy |
| Negative weights, arbitrage, negative cycle | Bellman-Ford |
| Har city se har city, n ≤ 100–400, threshold | Floyd-Warshall |
| Grid: kuch moves free, kuch cost 1 (obstacle, direction change) | 0-1 BFS |
| "Saare points / houses ko minimum cost mein jodo" | MST: complete graph → Prim O(n²), edge list → Kruskal |
| "Critical connection", "single point of failure" | Tarjan bridges (`low[v] > disc[u]`) |
| "Har ticket / edge exactly ek baar use karo" | Hierholzer (Eulerian path) |

## Pitfalls jo Graphs II mein fail karwaate hain

1. **Distances mein int overflow.** Infinity ke liye `Integer.MAX_VALUE` rakha, phir `dist[u] + w` → negative wrap → wahi "sabse chhota" ban gaya. Ya toh relax se pehle `dist[u] != INF` check karo, ya INF = `Long.MAX_VALUE / 4` jaisa safe value lo. Asli sums bhi overflow kar sakte hain (10^5 edges × 10^9 weight): `long` distances.
2. **Dijkstra mein visited vs dist ki gadbad.** Push pe visited mark kiya → galat answers. Stale check bhool gaye → answer sahi, lekin dense graph pe TLE. Node final sirf pop pe hota hai.
3. **Bellman-Ford k-stops mein copy bhoolna.** Ek round mein kai edges chain ho jaati hain aur stops ki limit chupchaap toot jaati hai.
4. **DFS topo pe recursion depth.** 10^5 nodes ki chain pe Java ka default stack khatam: `StackOverflowError`. Bade n pe Kahn (iterative). Recursive `find` bhi tabhi safe hai jab union by size/rank laga ho (height O(log n)).
5. **Edge direction ulti.** `[a, b]` = "a ke liye pehle b" → `b → a`. Ulti direction pe `canFinish` phir bhi sahi aata hai (ulti cycle bhi cycle hai), lekin `findOrder` ulta order deta hai, aur ye chupchaap galat hai.
6. **Undirected graph mein sirf ek direction add karna** (Dijkstra / Prim pe), ya 1-indexed nodes ke liye size `n` ki array (`n + 1` chahiye).
7. **Directed cycle ke liye undirected wala logic.** Plain `visited` diamond pe fake cycle pakadta hai; parent check sirf undirected ke liye hai. Directed → colours ya Kahn.
8. **DSU mein `parent[a] == parent[b]` compare karna.** Parent hamesha root nahi hota; compare hamesha `find(a) == find(b)`.

::: interview
Graph question pe clean opening: (1) "Directed ya undirected? Weighted? Negative weights?" (2) Node aur edge kya hain, khud define karo (grid cell = node, padosi = edge; email = node). (3) Algorithm ek line mein justify karo: "weights non-negative hain, toh Dijkstra, O(E log V)." (4) Edge cases bolo: unreachable node (−1), cycle, disconnected graph, ek hi node. Sabse zyada impress karta hai ye batana ki **doosra algorithm kyun nahi**: "yahan plain Dijkstra nahi chalega, kyunki stops ki limit hai" jaisa ek sentence.
:::

::: tutorial course-schedule
#### Problem (apne words mein)
`numCourses` courses hain (0 se n − 1), aur prerequisite pairs `[a, b]`: course a lene se pehle b complete karna zaroori hai. Kya saare courses kisi bhi order mein complete ho sakte hain?

Example: n = 2, `[[1,0]]` → true (pehle 0, phir 1). n = 2, `[[1,0],[0,1]]` → false (dono ek doosre ka intezaar kar rahe hain).

#### Brute force
Har course se alag DFS karke check karo ki kya wahi course wapas reachable hai (cycle). Har node ke liye naya DFS aur naya visited: O(V · (V + E)). Ya saare orderings try karo: n!. Dono mein same kaam baar baar ho raha hai.

#### Optimal intuition
Pattern: **topological sort (Kahn) cycle check**. Courses = nodes, `[a, b]` = edge `b → a`. Saare courses ho sakte hain **iff graph mein koi directed cycle nahi** (DAG hai).

Kahn: in-degree 0 wale courses (koi prerequisite nahi) queue mein. Ek course complete hua toh uske dependents ki in-degree ghatao; 0 hui toh woh ab ready hai. End mein gino kitne courses complete hue. `taken == numCourses` → true. Kam hain → bache hue courses kisi cycle pe (ya cycle ke peeche) atke hain.

DFS three colours bhi chalega: kisi grey node pe edge mili → cycle → false. Dono code neeche hain.

#### Dry run
n = 4, `[[1,0],[2,0],[3,1],[3,2]]` → edges `0→1, 0→2, 1→3, 2→3`. In-degrees: `[0, 1, 1, 2]`.

| Step | Nikala | In-degree update | Queue (baad) | taken |
|---|---|---|---|---|
| 0 | – | start: sirf 0 ki in-degree 0 | [0] | 0 |
| 1 | 0 | 1: 1 → 0, 2: 1 → 0 | [1, 2] | 1 |
| 2 | 1 | 3: 2 → 1 | [2] | 2 |
| 3 | 2 | 3: 1 → 0 | [3] | 3 |
| 4 | 3 | – | [] | 4 |

taken = 4 = n → **true**.

Cycle wala case: n = 3, `[[1,0],[2,1],[1,2]]` → edges `0→1, 1→2, 2→1`. In-degrees `[0, 2, 1]`. Queue [0] → 0 nikla, `indeg[1]` 2 → 1. Queue khaali. taken = 1 < 3 → **false**. 1 aur 2 ek doosre ka wait kar rahe hain, unki in-degree kabhi 0 nahi hoti.

#### Java code
Kahn (BFS):

```java
class Solution {
    public boolean canFinish(int numCourses, int[][] prerequisites) {
        List<List<Integer>> graph = new ArrayList<>();
        for (int i = 0; i < numCourses; i++) graph.add(new ArrayList<>());
        int[] indeg = new int[numCourses];
        for (int[] p : prerequisites) {               // p = [course, prerequisite]
            graph.get(p[1]).add(p[0]);                // edge: prerequisite -> course
            indeg[p[0]]++;
        }
        Deque<Integer> queue = new ArrayDeque<>();
        for (int i = 0; i < numCourses; i++) if (indeg[i] == 0) queue.offer(i);
        int taken = 0;
        while (!queue.isEmpty()) {
            int u = queue.poll();
            taken++;
            for (int v : graph.get(u)) {
                if (--indeg[v] == 0) queue.offer(v);  // v's last prerequisite is done
            }
        }
        return taken == numCourses;                   // leftovers are stuck on a cycle
    }
}
```

DFS three colours:

```java
class Solution {
    private static final int WHITE = 0, GREY = 1, BLACK = 2;

    public boolean canFinish(int numCourses, int[][] prerequisites) {
        List<List<Integer>> graph = new ArrayList<>();
        for (int i = 0; i < numCourses; i++) graph.add(new ArrayList<>());
        for (int[] p : prerequisites) graph.get(p[1]).add(p[0]);
        int[] color = new int[numCourses];
        for (int i = 0; i < numCourses; i++) {
            if (color[i] == WHITE && hasCycle(i, graph, color)) return false;
        }
        return true;
    }

    private boolean hasCycle(int u, List<List<Integer>> graph, int[] color) {
        color[u] = GREY;                              // on the current DFS path
        for (int v : graph.get(u)) {
            if (color[v] == GREY) return true;        // back edge => cycle
            if (color[v] == WHITE && hasCycle(v, graph, color)) return true;
        }
        color[u] = BLACK;                             // finished: reaching it again is not a cycle
        return false;
    }
}
```

#### Complexity
Time: O(V + E) — graph banana O(E), har node ek baar queue mein, har edge ek baar decrement. Space: O(V + E) — adjacency list, in-degree array, queue (DFS version mein recursion depth O(V)).

#### Common mistakes
- Edge ulti banana (`a → b`): yahan answer phir bhi sahi aata hai (ulti cycle bhi cycle hai), isliye galti pakdi nahi jaati, aur Course Schedule II mein order ulta aa jaata hai.
- DFS mein sirf `boolean visited`: diamond (0→1, 0→2, 1→3, 2→3) pe fake cycle, kyunki 3 do raaston se milta hai.
- DFS mein node ko BLACK karna bhool jaana (GREY hi chhod dena): baad mein koi aur raasta us node tak aaye toh fake cycle.
- Nodes sirf edges se banana: jin courses ka koi prerequisite nahi aur jo kisi ka prerequisite nahi, woh bhi in-degree 0 se queue mein jaane chahiye, warna `taken` kam aata hai.
:::

::: tutorial course-schedule-ii
#### Problem (apne words mein)
Wahi setup: n courses, `[a, b]` = "a se pehle b". Ab saare courses complete karne ka ek **valid order** return karo. Kai valid orders hon toh koi bhi chalega. Namumkin ho (cycle) toh khaali array.

Example: n = 4, `[[1,0],[2,0],[3,1],[3,2]]` → `[0,1,2,3]` ya `[0,2,1,3]`. n = 2, `[[0,1],[1,0]]` → `[]`.

#### Brute force
Saare n! permutations banao, har ek pe check karo ki har pair `[a, b]` mein b pehle aaya. n = 10 pe hi 3.6 × 10^6 permutations. Thoda behtar: baar baar poori list scan karke "koi bhi course jiske saare prerequisites ho chuke" dhoondho; har step O(V + E), total O(V · (V + E)).

#### Optimal intuition
Pattern: **topological sort order (Kahn)**. Course Schedule wala hi code, bas `taken++` ki jagah node ko `order` array mein likho. Queue se nikalne ka order hi topological order hai, kyunki koi node queue mein tabhi aata hai jab uske saare prerequisites pehle nikal chuke hon.

Cycle hai toh order poora nahi bharega (`idx < n`) → khaali array.

DFS se bhi ho sakta hai (post-order ka reverse), lekin Kahn mein order seedha banta hai: na reverse, na recursion.

#### Dry run
n = 6, `[[1,0],[2,0],[3,1],[3,2],[4,3],[4,5]]` → edges `0→1, 0→2, 1→3, 2→3, 3→4, 5→4`. In-degrees: `0:0, 1:1, 2:1, 3:2, 4:2, 5:0`.

| Step | Nikala | In-degree update | Queue (baad) | order |
|---|---|---|---|---|
| 0 | – | start: 0 aur 5 ki in-degree 0 | [0, 5] | [] |
| 1 | 0 | 1: 1 → 0, 2: 1 → 0 | [5, 1, 2] | [0] |
| 2 | 5 | 4: 2 → 1 | [1, 2] | [0, 5] |
| 3 | 1 | 3: 2 → 1 | [2] | [0, 5, 1] |
| 4 | 2 | 3: 1 → 0 | [3] | [0, 5, 1, 2] |
| 5 | 3 | 4: 1 → 0 | [4] | [0, 5, 1, 2, 3] |
| 6 | 4 | – | [] | [0, 5, 1, 2, 3, 4] |

Saare 6 nodes order mein → return `[0, 5, 1, 2, 3, 4]`. Check: har edge ka source apne target se pehle hai (5 pehle, 4 baad; 1 aur 2 dono 3 se pehle).

#### Java code
```java
class Solution {
    public int[] findOrder(int numCourses, int[][] prerequisites) {
        List<List<Integer>> graph = new ArrayList<>();
        for (int i = 0; i < numCourses; i++) graph.add(new ArrayList<>());
        int[] indeg = new int[numCourses];
        for (int[] p : prerequisites) {
            graph.get(p[1]).add(p[0]);                // prerequisite -> course
            indeg[p[0]]++;
        }
        Deque<Integer> queue = new ArrayDeque<>();
        for (int i = 0; i < numCourses; i++) if (indeg[i] == 0) queue.offer(i);
        int[] order = new int[numCourses];
        int idx = 0;
        while (!queue.isEmpty()) {
            int u = queue.poll();
            order[idx++] = u;                         // all of u's prerequisites are already placed
            for (int v : graph.get(u)) {
                if (--indeg[v] == 0) queue.offer(v);
            }
        }
        return idx == numCourses ? order : new int[0];
    }
}
```

#### Complexity
Time: O(V + E) — har node ek baar queue mein, har edge ek baar. Space: O(V + E) — graph, in-degrees, queue aur order.

#### Common mistakes
- Edge ulti (`a → b`): code chalega, cycle bhi sahi pakdega, lekin order **ulta** aayega. Ye chupchaap galat hai, toh hamesha ek chhote example pe check karo ki prerequisite pehle aaya.
- Cycle hone pe adhoora `order` return kar dena (peeche zeros bhare hue): `idx == numCourses` check zaroori hai.
- Cycle pe `null` return karna: khaali array (`new int[0]`) chahiye.
- DFS version mein post-order ko reverse karna bhool jaana: har course apne prerequisites se **pehle** aa jaata hai.
:::

::: tutorial redundant-connection
#### Problem (apne words mein)
Ek undirected graph pehle **tree** tha (n nodes, 1 se n, connected, n − 1 edges). Usmein ek extra edge jod di gayi, toh ab n edges hain aur ek cycle bani hai. Woh edge return karo jise hatane se graph phir tree ban jaaye. Kai options hon toh jo input mein **sabse baad** aati hai.

Example: `[[1,2],[1,3],[2,3]]` → `[2,3]`. `[[1,2],[2,3],[3,4],[1,4],[1,5]]` → `[1,4]`.

#### Brute force
Edges ko peeche se try karo: edge hatao, baaki graph pe DFS chalao aur dekho ki connected hai ya nahi (n − 1 edges + connected = tree). Pehli edge jispe tree bane, wahi answer. O(n) edges × O(n) DFS = O(n²). n ≤ 1000 pe chal jaayega, lekin interviewer yahan DSU sunna chahta hai.

#### Optimal intuition
Pattern: **Union-Find cycle detection**. Edges ko input order mein ek ek karke jodo. Har edge `(u, v)` pe pucho: kya u aur v **pehle se** connected hain (`find(u) == find(v)`)? Haan, toh ye edge cycle band kar rahi hai: yahi answer. Nahi, toh `union`.

"Sabse baad wali" ki shart apne aap poori hoti hai. Graph mein sirf **ek** cycle hai. Uski edges mein se jo input mein sabse aakhir mein hai, sirf wahi pehle se jude endpoints dekhegi, kyunki us waqt tak cycle ki baaki saari edges jud chuki hain. Usse pehle koi union fail nahi hota (tab tak graph forest hai). Aur cycle ki koi bhi edge hatao toh tree banta hai, toh "cycle ki sabse baad wali edge" hi sahi answer hai.

#### Dry run
`[[1,2],[2,3],[3,4],[1,4],[1,5]]`, DSU with union by size. Shuru mein har node apna root.

| Edge | find(u) | find(v) | Same? | Action | Groups |
|---|---|---|---|---|---|
| [1,2] | 1 | 2 | Nahi | union: 2 → 1 ke neeche | {1,2} {3} {4} {5} |
| [2,3] | 1 | 3 | Nahi | union: 3 → 1 | {1,2,3} {4} {5} |
| [3,4] | 1 | 4 | Nahi | union: 4 → 1 | {1,2,3,4} {5} |
| [1,4] | 1 | 1 | **Haan** | return `[1,4]` | – |

`[1,5]` tak pahunche hi nahi. Cycle `1-2-3-4-1` ki edges mein `[1,4]` sabse baad mein aayi.

#### Java code
```java
class Solution {
    private int[] parent, size;

    public int[] findRedundantConnection(int[][] edges) {
        int n = edges.length;                          // n nodes and n edges (a tree plus one)
        parent = new int[n + 1];                       // nodes are 1-indexed
        size = new int[n + 1];
        for (int i = 1; i <= n; i++) {
            parent[i] = i;
            size[i] = 1;
        }
        for (int[] e : edges) {
            if (!union(e[0], e[1])) return e;          // already connected: this edge closes the cycle
        }
        return new int[0];                             // not reached for valid input
    }

    private int find(int x) {
        if (parent[x] != x) parent[x] = find(parent[x]);
        return parent[x];
    }

    private boolean union(int a, int b) {
        int ra = find(a), rb = find(b);
        if (ra == rb) return false;
        if (size[ra] < size[rb]) { int t = ra; ra = rb; rb = t; }
        parent[rb] = ra;
        size[ra] += size[rb];
        return true;
    }
}
```

#### Complexity
Time: O(n · α(n)) ≈ O(n) — n edges, har ek pe do find. Space: O(n) — parent aur size arrays.

#### Common mistakes
- Array size `n` rakhna jabki nodes 1 se n hain: `parent[n]` pe `ArrayIndexOutOfBoundsException`.
- `parent[u] == parent[v]` compare karna `find` ki jagah: parent hamesha root nahi hota, toh jude hue nodes bhi alag dikhte hain.
- Saari edges jodke end mein "cycle kaunsi hai" dhoondhne lagna: bekaar mehnat. Pehli failed union hi answer hai.
- Directed version (Redundant Connection II) pe yahi code lagana: wahan in-degree 2 wala case alag se sambhalna padta hai.
:::

::: tutorial accounts-merge
#### Problem (apne words mein)
Har account ek list hai: pehla element naam, baaki emails. Do accounts **same insaan** ke hain agar unmein koi bhi ek email common hai, aur ye chain mein bhi chalta hai (A-B common, B-C common → A, B, C ek hi insaan). Same naam ka matlab same insaan nahi. Merge karke har insaan ka ek account do: naam, phir uske saare emails **sorted**.

Example:

```text
["Ravi", "r@x", "ravi@y"]
["Ravi", "r@z"]
["Ravi", "ravi@y", "rv@w"]
["Asha", "a@x"]
→ ["Ravi", "r@x", "ravi@y", "rv@w"], ["Ravi", "r@z"], ["Asha", "a@x"]   (accounts in any order)
```

Pehla aur teesra account `ravi@y` share karte hain, toh merge. Doosra Ravi alag insaan hai.

#### Brute force
Har pair of accounts compare karo; common email mila toh dono ko merge kar do. Ek merge ke baad naye overlaps ban sakte hain (merged account ab kisi teesre se match karega), toh jab tak kuch merge hota rahe, saare pairs dobara. Har pass O(N² · L), aur N passes tak lag sakte hain. Bahut slow.

#### Optimal intuition
Pattern: **Union-Find grouping + string keys ko ids**. "Common email → same group, aur ye transitive hai" = connected components. DSU accounts ke **index** (0 se N − 1) pe banao, aur emails ko ek map se accounts tak jodo:

1. `Map<String, Integer> firstOwner`: email pehli baar kis account mein dikha.
2. Account i ka email pehle account j mein dikh chuka → `union(i, j)`. Nahi dikha → `firstOwner.put(email, i)`.
3. Grouping: har email ka `root = find(firstOwner.get(email))`, aur `Map<Integer, List<String>>` mein root → emails.
4. Har group: emails sort karo, aage `accounts.get(root).get(0)` (naam) lagao. Merge hue accounts ka naam same hi hoga (same insaan hai).

Doosra tareeka: DSU emails pe banao (har email ka id `putIfAbsent(email, id.size())`), aur account ke saare emails ko uske pehle email se union. Dono sahi hain; accounts pe DSU chhota padta hai.

#### Dry run
Upar wala example, accounts 0–3.

| Account | Email | Pehle dekha? | Action |
|---|---|---|---|
| 0 | r@x | Nahi | firstOwner[r@x] = 0 |
| 0 | ravi@y | Nahi | firstOwner[ravi@y] = 0 |
| 1 | r@z | Nahi | firstOwner[r@z] = 1 |
| 2 | ravi@y | Haan, account 0 | union(2, 0): sizes barabar, 0 → 2 ke neeche, root 2 |
| 2 | rv@w | Nahi | firstOwner[rv@w] = 2 |
| 3 | a@x | Nahi | firstOwner[a@x] = 3 |

Grouping: r@x → find(0) = 2, ravi@y → find(0) = 2, rv@w → 2, r@z → 1, a@x → 3.

| Root | Emails (sorted) | Naam | Output |
|---|---|---|---|
| 2 | r@x, ravi@y, rv@w | accounts[2][0] = Ravi | `["Ravi","r@x","ravi@y","rv@w"]` |
| 1 | r@z | Ravi | `["Ravi","r@z"]` |
| 3 | a@x | Asha | `["Asha","a@x"]` |

Sort order: `"r@x" < "ravi@y"`, kyunki `'@'` (64) `'a'` (97) se chhota hai. Plain `String.compareTo` yahi deta hai, aur question bhi yahi order chahta hai.

#### Java code
```java
class Solution {
    private int[] parent, size;

    public List<List<String>> accountsMerge(List<List<String>> accounts) {
        int n = accounts.size();
        parent = new int[n];
        size = new int[n];
        for (int i = 0; i < n; i++) {
            parent[i] = i;
            size[i] = 1;
        }
        Map<String, Integer> firstOwner = new HashMap<>();     // email -> first account that had it
        for (int i = 0; i < n; i++) {
            List<String> acc = accounts.get(i);
            for (int k = 1; k < acc.size(); k++) {
                Integer j = firstOwner.putIfAbsent(acc.get(k), i); // old owner, or null if new
                if (j != null) union(i, j);                     // shared email: same person
            }
        }
        Map<Integer, List<String>> groups = new HashMap<>();    // root account -> all its emails
        for (Map.Entry<String, Integer> e : firstOwner.entrySet()) {
            groups.computeIfAbsent(find(e.getValue()), r -> new ArrayList<>()).add(e.getKey());
        }
        List<List<String>> res = new ArrayList<>();
        for (Map.Entry<Integer, List<String>> g : groups.entrySet()) {
            List<String> emails = g.getValue();
            Collections.sort(emails);
            List<String> merged = new ArrayList<>();
            merged.add(accounts.get(g.getKey()).get(0));        // the name
            merged.addAll(emails);
            res.add(merged);
        }
        return res;
    }

    private int find(int x) {
        if (parent[x] != x) parent[x] = find(parent[x]);
        return parent[x];
    }

    private void union(int a, int b) {
        int ra = find(a), rb = find(b);
        if (ra == rb) return;
        if (size[ra] < size[rb]) { int t = ra; ra = rb; rb = t; }
        parent[rb] = ra;
        size[ra] += size[rb];
    }
}
```

#### Complexity
Time: O(S log S) — S = total emails; har group ki sorting dominate karti hai, DSU ka kaam ~O(S · α(N)) aur hashing O(S · L) (L = email ki length). Space: O(S) — map aur groups.

#### Common mistakes
- Naam se merge karna: do alag "Ravi" ek ho jaate hain. Jodna sirf email se.
- Sirf direct overlap dekhna, chain nahi: A-B aur B-C jude lekin A-C ka direct overlap nahi, toh ek ki jagah do accounts. DSU transitivity khud sambhalta hai.
- Grouping mein `parent[x]` use karna `find(x)` ki jagah: path compression har node pe hua nahi hota, toh ek group do mein bant jaata hai.
- Emails sort karna bhool jaana, ya naam ko bhi sort mein daal dena: naam hamesha index 0 pe, phir sorted emails.
:::

::: tutorial network-delay-time
#### Problem (apne words mein)
n nodes (1 se n) ka directed network, har edge `[u, v, t]`: u se v tak signal t time mein pahunchta hai. Node k se signal bheja gaya. Saare nodes tak signal pahunchne mein **minimum kitna time** lagega? Koi node pahunch hi na sake toh −1.

Example: edges `[[1,2,4],[1,3,1],[3,2,2],[2,4,1]]`, n = 4, k = 1 → 4. (2 tak direct 4 lagta, lekin 1→3→2 = 3; phir 4 tak 3 + 1 = 4. Sabse der se node 4 ko signal milta hai.)

#### Brute force
Bellman-Ford: saari edges n − 1 baar relax karo, O(V · E). Yahan n ≤ 100 aur E ≤ 6000 pe chal bhi jaata hai, lekin weights non-negative hain toh behtar tool maujood hai. Ya k se saare simple paths DFS se: exponential.

#### Optimal intuition
Pattern: **Dijkstra**. Signal saare raaston pe ek saath chalta hai, toh har node tak woh apne **shortest path** se pahunchta hai. Sabko pahunchne ka time = sabse door node ka shortest distance = `max(dist[])`. Koi `dist` infinity reh gaya → −1.

Times ≥ 0, toh Dijkstra: PQ se sabse chhota distance wala node nikalo (woh final), padosiyon ko relax karo, stale entries (`d > dist[u]`) skip.

#### Dry run
Edges: `1→2 (4)`, `1→3 (1)`, `3→2 (2)`, `2→4 (1)`. PQ entries `{dist, node}`.

| Step | Pop | Stale? | Relax | dist [1, 2, 3, 4] | PQ baad mein |
|---|---|---|---|---|---|
| 0 | – | – | start | [0, ∞, ∞, ∞] | {0,1} |
| 1 | {0,1} | Nahi | 2: 0 + 4 = 4; 3: 0 + 1 = 1 | [0, 4, 1, ∞] | {1,3}, {4,2} |
| 2 | {1,3} | Nahi | 2: 1 + 2 = 3 < 4 → update | [0, 3, 1, ∞] | {3,2}, {4,2} |
| 3 | {3,2} | Nahi | 4: 3 + 1 = 4 | [0, 3, 1, 4] | {4,2}, {4,4} |
| 4 | {4,2} | **Haan** (4 > dist[2] = 3) | skip | same | {4,4} |
| 5 | {4,4} | Nahi | 4 ki koi outgoing edge nahi | same | – |

`max(0, 3, 1, 4)` = **4**. Step 4 mein purani `{4,2}` entry lazy deletion se phenki gayi. (Step 3 ke baad dono entries 4 ki hain; kaunsi pehle nikle, farak nahi padta.)

#### Java code
```java
class Solution {
    public int networkDelayTime(int[][] times, int n, int k) {
        List<List<int[]>> graph = new ArrayList<>();
        for (int i = 0; i <= n; i++) graph.add(new ArrayList<>());     // nodes are 1..n
        for (int[] t : times) graph.get(t[0]).add(new int[]{t[1], t[2]});

        int[] dist = new int[n + 1];
        Arrays.fill(dist, Integer.MAX_VALUE);
        dist[k] = 0;
        PriorityQueue<int[]> pq = new PriorityQueue<>((a, b) -> Integer.compare(a[0], b[0])); // {dist, node}
        pq.offer(new int[]{0, k});
        while (!pq.isEmpty()) {
            int[] top = pq.poll();
            int d = top[0], u = top[1];
            if (d > dist[u]) continue;                 // stale entry
            for (int[] e : graph.get(u)) {
                int v = e[0], nd = d + e[1];           // d is finite here, so no overflow
                if (nd < dist[v]) {
                    dist[v] = nd;
                    pq.offer(new int[]{nd, v});
                }
            }
        }
        int ans = 0;
        for (int i = 1; i <= n; i++) {
            if (dist[i] == Integer.MAX_VALUE) return -1;   // this node never hears the signal
            ans = Math.max(ans, dist[i]);
        }
        return ans;
    }
}
```

#### Complexity
Time: O((V + E) log V) — har edge max ek push, har push/pop O(log). Space: O(V + E) — graph aur PQ.

#### Common mistakes
- `dist[n]` ya saare distances ka sum return karna: chahiye **max** distance (sabse aakhri node ko kab mila).
- Nodes 1-indexed hain: `dist` ka size n + 1, aur answer wala loop 1 se n (index 0 `MAX_VALUE` hi rehta hai, use gino toh hamesha −1).
- `dist[u] + w` jab `dist[u]` abhi `MAX_VALUE` ho: overflow. Yahan sirf popped (finite) nodes se relax hota hai, isliye safe hai.
- Stale check hata dena: answer sahi, lekin same node ke padosi baar baar scan hote hain.
:::

::: tutorial path-with-minimum-effort
#### Problem (apne words mein)
`heights` ka m × n grid hai. Top-left se bottom-right jaana hai (upar/neeche/left/right). Ek raaste ka **effort** = us raaste pe do padosi cells ke beech ka **sabse bada** height difference. Sabse kam effort wala raasta dhoondho aur uska effort return karo.

Example: `[[1,2,6],[3,8,2],[5,3,5]]` → 2. Raasta 1 → 3 → 5 → 3 → 5 (left column neeche, phir neeche wali row): har jump 2, max 2. Upar wali row (1 → 2 → 6) mein ek hi jump 4 ka hai.

#### Brute force
DFS se saare simple paths, har path ka max jump, phir unka minimum: exponential. Behtar brute: effort X fix karo aur BFS se check karo "sirf ≤ X wale jumps se pahunch sakte hain?" Har X (0 se 10^6) pe ye O(mn) hai. X pe binary search lagao toh O(mn · log 10^6), jo accepted hai. Neeche wala Dijkstra version isse bhi seedha hai.

#### Optimal intuition
Pattern: **Dijkstra on grid (minimax)**. Cell = node, padosi = edge, edge ka weight = `|h[v] - h[u]|`. Path ka cost sum nahi, **max** hai: `effort(path + edge) = max(effort(path), w)`.

Dijkstra kyun chalta hai: raasta lamba karne se max kabhi ghatta nahi (monotonic), bilkul jaise non-negative sum kabhi ghatta nahi. Toh "PQ se sabse kam effort wala cell nikla, woh final" wala argument same rehta hai. Bas relax mein `d + w` ki jagah `max(d, w)`.

Target pehli baar (non-stale) PQ se nikle → wahi answer, turant return.

#### Dry run
`[[1,2,6],[3,8,2],[5,3,5]]`. PQ entries `{effort, r, c}`; neeche sirf woh relax likhe hain jo `effort` table ko chhota karte hain (ya karne ki koshish karte hain).

| Step | Pop | Height | Relax (padosi: naya effort) | Note |
|---|---|---|---|---|
| 1 | {0, 0,0} | 1 | (1,0): max(0, 2) = 2; (0,1): max(0, 1) = 1 | |
| 2 | {1, 0,1} | 2 | (1,1): max(1, 6) = 6; (0,2): max(1, 4) = 4 | upar ka raasta mehenga ho gaya |
| 3 | {2, 1,0} | 3 | (2,0): max(2, 2) = 2; (1,1): max(2, 5) = 5 < 6 | (1,1) update hua |
| 4 | {2, 2,0} | 5 | (2,1): max(2, 2) = 2 | |
| 5 | {2, 2,1} | 3 | (2,2): max(2, 2) = 2; (1,1): max(2, 5) = 5, better nahi | |
| 6 | {2, 2,2} | 5 | target! | return **2** |

PQ mein {4, 0,2}, {5, 1,1}, {6, 1,1} pade reh gaye, unki zaroorat hi nahi padi. Step 2 mein (0,1) sasta (1) dikha tha, lekin uske aage har raasta ≥ 4 tha; PQ ne khud left column wale raaste pe shift kar diya.

#### Java code
```java
class Solution {
    private static final int[][] DIRS = {{1, 0}, {-1, 0}, {0, 1}, {0, -1}};

    public int minimumEffortPath(int[][] heights) {
        int m = heights.length, n = heights[0].length;
        int[][] effort = new int[m][n];
        for (int[] row : effort) Arrays.fill(row, Integer.MAX_VALUE);
        effort[0][0] = 0;
        PriorityQueue<int[]> pq = new PriorityQueue<>((a, b) -> Integer.compare(a[0], b[0])); // {effort, r, c}
        pq.offer(new int[]{0, 0, 0});
        while (!pq.isEmpty()) {
            int[] top = pq.poll();
            int e = top[0], r = top[1], c = top[2];
            if (e > effort[r][c]) continue;                    // stale entry
            if (r == m - 1 && c == n - 1) return e;            // first real pop of the target is final
            for (int[] d : DIRS) {
                int nr = r + d[0], nc = c + d[1];
                if (nr < 0 || nc < 0 || nr >= m || nc >= n) continue;
                int ne = Math.max(e, Math.abs(heights[nr][nc] - heights[r][c]));   // minimax relax
                if (ne < effort[nr][nc]) {
                    effort[nr][nc] = ne;
                    pq.offer(new int[]{ne, nr, nc});
                }
            }
        }
        return 0;                                              // not reached: the target is always reachable
    }
}
```

#### Complexity
Time: O(mn · log(mn)) — mn nodes, ~4mn edges, har push/pop log. Space: O(mn) — effort table aur PQ.

#### Common mistakes
- Relax mein `e + diff` (sum) likhna: woh "total chadhai" hai, jabki question "sabse bada single jump" poochta hai.
- Normal BFS (push pe visited) lagana: pehli baar jo effort mila woh minimum ho, zaroori nahi. Upar (1,1) pehle 6 mila, baad mein 5 bana.
- Sirf right/down moves maan ke DP lagana: best raasta kabhi upar ya left bhi mudta hai, toh DP galat answer deta hai.
- 1 × 1 grid ko alag se na sochna: answer 0. Upar code mein (0,0) hi target hai, pehle pop pe 0 return ho jaata hai.
:::

::: tutorial cheapest-flights-within-k-stops
#### Problem (apne words mein)
n cities aur directed flights `[from, to, price]`. `src` se `dst` jaana hai, **zyada se zyada k stops** (beech ki cities) ke saath. Sabse sasta price kya hai? Possible nahi toh −1.

Example: flights `[[0,1,100],[1,2,100],[0,2,500],[2,3,100],[1,3,600]]`, src 0, dst 3, k = 1 → 600 (0 → 2 → 3). Sabse sasta 0 → 1 → 2 → 3 = 300 hai, lekin usmein 2 stops hain.

#### Brute force
src se DFS karke har woh raasta jo ≤ k + 1 flights ka ho, aur sabka minimum price. Har city pe n tak choices, toh O(n^(k+1)) tak. `(city, flightsLeft)` pe memo lagao toh ye DP ban jaata hai, jo asal mein Bellman-Ford hi hai.

#### Optimal intuition
Pattern: **Bellman-Ford with k + 1 rounds**. k stops = max **k + 1 flights**. Bellman-Ford ka invariant: round i ke baad `dist[v]` = v tak ka sabse sasta price, **≤ i flights** use karke. Toh k + 1 rounds chalao, `dist[dst]` answer hai.

Ek shart: har round mein raasta sirf **ek** flight aage badhna chahiye. Toh har round **pichhle round ki array (`dist`)** se padho aur **nayi copy (`next`)** mein likho. Isi array mein update kiya toh ek round mein kai flights chain ho jaayengi (dry run dekho).

Plain Dijkstra kyun nahi: woh city 2 ko 200 pe "final" kar deta (0 → 1 → 2, 2 flights), jabki k = 1 mein humein city 2 ka 500 wala version (1 flight) chahiye tha. Ek city ka ek "best" hota hi nahi, best flights ki ginti pe depend karta hai.

#### Dry run
Upar wala example, k = 1 → 2 rounds. ∞ = abhi unreachable.

**Copy ke saath (sahi):**

| Round | Padha (`dist`) | Relax (flights list ke order mein) | Likha (`next`) |
|---|---|---|---|
| 0 | [0, ∞, ∞, ∞] | 0→1: 100; 1→2: dist[1] = ∞, skip; 0→2: 500; 2→3: dist[2] = ∞, skip; 1→3: skip | [0, 100, 500, ∞] |
| 1 | [0, 100, 500, ∞] | 0→1: 100, same; 1→2: 100 + 100 = 200 < 500; 0→2: 500, better nahi; 2→3: **500** + 100 = 600; 1→3: 100 + 600 = 700 > 600 | [0, 100, 200, 600] |

`dist[3]` = **600**. Round 1 mein 2→3 ne `dist[2]` = 500 padha (round 0 wala, 1 flight), naya 200 nahi. Isi se "max 2 flights" wali shart bani rahi.

**Copy ke bina (galat):** round 0 mein hi 0→1 ne `dist[1]` = 100 kiya, turant 1→2 ne use padh ke `dist[2]` = 200 kiya, aur 2→3 ne `dist[3]` = 300. Ek round mein 3 flights chain ho gayi. Answer 300 aata, jo 2 stops wala raasta hai: **galat**.

#### Java code
```java
class Solution {
    public int findCheapestPrice(int n, int[][] flights, int src, int dst, int k) {
        final int INF = Integer.MAX_VALUE;
        int[] dist = new int[n];
        Arrays.fill(dist, INF);
        dist[src] = 0;
        for (int round = 0; round <= k; round++) {             // k stops = at most k + 1 flights
            int[] next = dist.clone();                         // write here, read from the last round
            for (int[] f : flights) {
                int u = f[0], v = f[1], price = f[2];
                if (dist[u] != INF && dist[u] + price < next[v]) next[v] = dist[u] + price;
            }
            dist = next;
        }
        return dist[dst] == INF ? -1 : dist[dst];
    }
}
```

#### Complexity
Time: O((k + 1) · E) — har round mein saari flights ek baar. Space: O(n) — do arrays.

#### Common mistakes
- `dist.clone()` bhool jaana: ek round mein kai flights chain hoti hain aur stops ki limit toot jaati hai (upar wala 300).
- k rounds chalana, k + 1 ki jagah: k stops = k + 1 flights. k = 0 pe bhi direct flight ke liye ek round chahiye.
- Relax mein `next[u] + price` padhna: `next` isi round mein badal chuka ho sakta hai, toh wahi bug wapas. Padho `dist` se, likho `next` mein.
- `dist[u] != INF` check hata dena: `INF + price` overflow hoke negative ban jaata hai, aur unreachable city sabse sasti dikhne lagti hai.
:::

::: tutorial min-cost-to-connect-all-points
#### Problem (apne words mein)
2D plane pe n points hain. Do points ko jodne ka cost = unka **Manhattan distance** `|x1 - x2| + |y1 - y2|`. Saare points aise jodo ki har point se har point tak koi raasta ho, aur total cost minimum ho. Woh minimum cost return karo.

Example: `[[0,0],[2,1],[5,0],[1,4]]` → 11 (jodo 0–1 = 3, 1–2 = 4, 1–3 = 4).

#### Brute force
Har pair ke beech ek edge maano (complete graph, n(n − 1)/2 edges). Saare spanning trees try karo: complete graph mein n^(n−2) hote hain (Cayley's formula), n = 10 pe hi 10^8. Namumkin.

#### Optimal intuition
Pattern: **MST (Prim / Kruskal)**. "Sabko jodo, cycle ki zaroorat nahi, total minimum" = complete graph ka Minimum Spanning Tree.

Graph **complete** hai: n = 1000 pe E ≈ 5 × 10^5. Do raaste:

- **Prim ka O(n²) array version** (best fit): `best[v]` = tree se v tak ki sabse sasti edge. Har round mein tree ke bahar sabse chhote `best` wala point uthao (O(n) scan), use tree mein daalo, aur baaki points ka `best` uske distance se update karo (O(n)). n rounds × O(n) = O(n²). Na edge list, na PQ.
- **Kruskal**: saari n²/2 edges banao, sort karo, DSU se jodo. O(n² log n) time aur O(n²) memory. Chalta hai, lekin Prim se bhaari.

Rule: dense graph pe Prim ka array version, sparse pe Kruskal.

#### Dry run
`[[0,0],[2,1],[5,0],[1,4]]`. Distances: d(0,1) = 3, d(0,2) = 5, d(0,3) = 5, d(1,2) = 4, d(1,3) = 4, d(2,3) = 8.

| Round | Pick (bahar wala, min `best`) | Cost | total | `best` update (bahar wale) |
|---|---|---|---|---|
| 1 | 0 (start, best = 0) | 0 | 0 | 1: 3, 2: 5, 3: 5 |
| 2 | 1 (best 3) | 3 | 3 | 2: min(5, 4) = 4, 3: min(5, 4) = 4 |
| 3 | 2 (best 4) | 4 | 7 | 3: min(4, 8) = 4 |
| 4 | 3 (best 4) | 4 | 11 | – |

Total = **11**. Kruskal se check: sorted edges 3 (0–1), 4 (1–2), 4 (1–3), 5, 5, 8. Pehli teen alag components jodti hain → 3 + 4 + 4 = 11, aur 3 edges = n − 1, ruk jao.

#### Java code
Prim, O(n²):

```java
class Solution {
    public int minCostConnectPoints(int[][] points) {
        int n = points.length;
        int[] best = new int[n];                       // cheapest edge from the tree to each point
        Arrays.fill(best, Integer.MAX_VALUE);
        best[0] = 0;                                   // grow the tree from point 0
        boolean[] inTree = new boolean[n];
        int total = 0;
        for (int round = 0; round < n; round++) {
            int u = -1;
            for (int i = 0; i < n; i++) {              // closest point outside the tree
                if (!inTree[i] && (u == -1 || best[i] < best[u])) u = i;
            }
            inTree[u] = true;
            total += best[u];
            for (int v = 0; v < n; v++) {              // u joined: maybe a cheaper edge for v now
                if (inTree[v]) continue;
                int d = Math.abs(points[u][0] - points[v][0]) + Math.abs(points[u][1] - points[v][1]);
                if (d < best[v]) best[v] = d;
            }
        }
        return total;
    }
}
```

Kruskal (sort edges + DSU):

```java
class Solution {
    private int[] parent;

    public int minCostConnectPoints(int[][] points) {
        int n = points.length;
        List<int[]> edges = new ArrayList<>();         // {cost, i, j}
        for (int i = 0; i < n; i++) {
            for (int j = i + 1; j < n; j++) {
                int d = Math.abs(points[i][0] - points[j][0]) + Math.abs(points[i][1] - points[j][1]);
                edges.add(new int[]{d, i, j});
            }
        }
        edges.sort((a, b) -> Integer.compare(a[0], b[0]));
        parent = new int[n];
        for (int i = 0; i < n; i++) parent[i] = i;
        int total = 0, used = 0;
        for (int[] e : edges) {
            if (used == n - 1) break;                  // tree complete
            int ra = find(e[1]), rb = find(e[2]);
            if (ra == rb) continue;                    // would close a cycle
            parent[ra] = rb;
            total += e[0];
            used++;
        }
        return total;
    }

    private int find(int x) {
        while (parent[x] != x) {
            parent[x] = parent[parent[x]];             // path halving
            x = parent[x];
        }
        return x;
    }
}
```

#### Complexity
Prim: Time O(n²) — n rounds, har round do O(n) scans. Space O(n). Kruskal: Time O(n² log n) — n²/2 edges ka sort. Space O(n²) — edge list.

#### Common mistakes
- Prim ko Dijkstra bana dena: `best[v] = best[u] + d` likhna. Prim mein sirf **edge** ka cost (`d`) compare hota hai, start se poora distance nahi.
- Complete graph pe Prim with PQ mein har edge push karna: O(n² log n) aur lakhon objects. Array version chhota aur tez hai.
- Euclidean distance lagana: question Manhattan distance maangta hai.
- Kruskal mein `used == n - 1` pe na rukna: answer sahi aata hai, lekin bachi hui lakhon edges pe bekaar `find`.
:::

::: quiz
@q 6 nodes ke directed graph pe Kahn's algorithm chalaya. Queue khaali ho gayi aur order mein sirf 4 nodes aaye. Iska matlab kya hai?
@options
- Graph disconnected hai
- Graph mein directed cycle hai; bache hue 2 nodes kisi cycle pe (ya uske peeche) atke hain
- Algorithm mein bug hai, Kahn hamesha saare nodes deta hai
- Bache hue 2 nodes ki in-degree shuru se 0 thi
@answer 2
@explain Disconnected DAG pe bhi Kahn saare nodes deta hai, kyunki har hisse ke source nodes ki in-degree 0 hoti hai. Node tabhi atakta hai jab uski in-degree kabhi 0 na ho: cycle ka har node apne pichhle node ka intezaar karta hai, toh koi shuru hi nahi ho paata. Jin nodes ki in-degree shuru se 0 hai woh toh pehle hi queue mein jaate hain.
:::

::: quiz
@q Directed graph pe three-colour DFS chal raha hai. u explore karte hue edge `u → v` mili, aur v **BLACK** hai. Kya karna chahiye?
@options
- Cycle mil gaya, true return karo
- Kuch nahi: v ka kaam pehle hi poora ho chuka, ye cycle nahi (bas do raaston se same node)
- v ko WHITE karke dobara explore karo
- u ko turant BLACK kar do
@answer 2
@explain Cycle tab hai jab v **GREY** ho, yaani current DFS path pe ho (back edge). BLACK ka matlab v aur uske saare descendants pehle hi explore ho chuke, aur un mein koi cycle nahi mila. A→B→D, A→C→D jaisa diamond yahi case hai. Plain `visited` yahan fake cycle bolta, isi liye teen rang chahiye.
:::

::: quiz
@q Union-Find mein path compression **aur** union by size dono lagaye hain. m operations (n elements) ka total time kya hai?
@options
- O(m log n)
- O(m · n)
- O(m · α(n)), α = inverse Ackermann, practically constant
- Har ek operation worst case mein O(1)
@answer 3
@explain Dono optimizations ke saath amortised O(α(n)) per operation, aur α(n) kisi bhi practical n ke liye 4 se zyada nahi. Sirf ek optimization ho toh O(log n). Ye amortised bound hai: koi ek `find` akele O(log n) le sakta hai, isliye "har operation worst case O(1)" galat hai.
:::

::: quiz
@q n = 6 nodes (0–5). Edges is order mein DSU mein jodi: (0,1), (1,2), (3,4), (2,0). Kitne `union` calls ne false lautaya, aur end mein kitne components hain?
@options
- 0 false, 2 components
- 1 false, 3 components
- 1 false, 2 components
- 2 false, 3 components
@answer 2
@explain (0,1), (1,2), (3,4) teeno successful: 6 → 3 components, yaani {0,1,2}, {3,4}, {5}. (2,0) pe 2 aur 0 pehle se jude hain → false (ye edge cycle 0-1-2 band karti hai, Redundant Connection wala case). Node 5 akela hai, lekin woh bhi ek component hai.
:::

::: quiz
@q Dijkstra negative edge weights wale graph pe galat answer kyun de sakta hai?
@options
- PriorityQueue negative numbers sort nahi kar sakta
- Pop hote hi node final maan liya jaata hai, lekin negative edge baad mein usse sasta raasta de sakti hai
- Negative weights pe hamesha int overflow hota hai
- Dijkstra sirf undirected graphs pe chalta hai
@answer 2
@explain Dijkstra ka proof kehta hai: top pe d hai, baaki sab ≥ d, aur aage sirf non-negative edges judengi, toh koi aur raasta d se kam nahi ho sakta. Negative edge ye "aage sirf badhega" wali baat tod deti hai. Jaise S→A (2), S→B (5), B→A (−4): A ko 2 pe final kar diya, jabki sahi answer 1 hai. Negative weights → Bellman-Ford.
:::

::: quiz
@q Dijkstra mein PQ se `{7, u}` nikla, lekin `dist[u]` abhi 5 hai. Sahi action kya hai?
@options
- `dist[u] = 7` kar do
- Entry skip karo: ye stale hai, u pehle hi 5 ke saath process ho chuka
- u ke padosiyon ko 7 se relax karo
- Exception: PQ corrupt ho gaya hai
@answer 2
@explain Java ki PriorityQueue mein decrease-key nahi hai, toh distance ghatne pe hum nayi entry daalte hain aur purani padi rehti hai (lazy deletion). `d > dist[u]` matlab ye purani entry hai, `{5, u}` pehle hi nikal ke kaam kar chuki. Skip na kiya toh answer phir bhi sahi aata hai, lekin u ke padosi bekaar dobara scan hote hain.
:::

::: quiz
@q Cheapest Flights Within K Stops ko Bellman-Ford se solve kar rahe ho, k = 2. Kitne rounds chahiye, aur har round mein kya dhyaan rakhna hai?
@options
- 2 rounds, ek hi array mein update
- 3 rounds, ek hi array mein update
- 3 rounds, har round pichhle round ki copy se padho aur nayi array mein likho
- n − 1 rounds, phir end mein stops gino
@answer 3
@explain k = 2 stops = max 3 flights, toh 3 rounds (round i ke baad ≤ i flights wale paths). Ek hi array mein update kiya toh ek round mein kai flights chain ho jaati hain aur zyada stops wala sasta raasta ghus aata hai. Isliye `next = dist.clone()`, padho `dist` se, likho `next` mein.
:::

::: quiz
@q Grid ke har cell pe ek arrow hai. Arrow ki direction mein jaana free hai, kisi aur direction mein jaane ka cost 1. Top-left se bottom-right tak minimum cost ke liye sabse fit algorithm?
@options
- Plain BFS
- 0-1 BFS (deque: 0-cost edge aage, 1-cost edge peeche)
- Bellman-Ford
- Floyd-Warshall
@answer 2
@explain Weights sirf 0 aur 1 hain, toh 0-1 BFS O(V + E) mein kaam karta hai. Plain BFS moves ki ginti minimize karta hai, cost nahi. Dijkstra bhi sahi answer deta hai, bas log factor extra. Bellman-Ford O(V · E) bahut slow hai, aur Floyd-Warshall saare pairs ke liye O(V³) hai, jabki yahan ek hi source chahiye.
:::

::: quiz
@q Floyd-Warshall ke teen nested loops (i, j, k) mein sabse bahar kaunsa loop hona chahiye?
@options
- i, kyunki source pehle fix hota hai
- j, kyunki destination pehle fix hota hai
- k (intermediate node), kyunki round k mein `d[i][k]` aur `d[k][j]` pichhle rounds se poore ban chuke hone chahiye
- Koi bhi order chalega, answer same aata hai
@answer 3
@explain Floyd ek DP hai: round k ke baad `d[i][j]` = sirf nodes 0..k ko beech mein use karne wala shortest path. Naya node k allow karte waqt `d[i][k]` aur `d[k][j]` (jo 0..k−1 se bane) poore hone chahiye. k andar rakha toh kai pairs ka answer adhoore values se banta hai aur galat aa sakta hai.
:::

::: quiz
@q Prim aur Dijkstra dono PriorityQueue use karte hain. Padosi v ke liye PQ mein kya push hota hai?
@options
- Dono mein source se total distance `d + w`
- Prim mein sirf edge ka weight `w`; Dijkstra mein source se total distance `d + w`
- Prim mein `d + w`; Dijkstra mein sirf `w`
- Dono mein sirf `w`
@answer 2
@explain Prim ka sawaal hai "tree se v tak sabse sasti **edge** kaunsi", toh sirf w. Dijkstra ka sawaal hai "source se v tak sabse sasta **raasta**", toh d + w. Prim mein `d + w` likha toh woh shortest-path tree banega, jo MST nahi hota.
:::


<!-- ===== Practice set (hint + approach) ===== -->

::: practice find-eventual-safe-states
@hint
Terminal nodes (jinka koi outgoing edge nahi) se ulta socho: ek node safe tab hai jab uske *saare* outgoing edges safe nodes pe jaate hain. Cycle mein phasa node yeh condition kabhi poori nahi karega.
@approach
Reverse graph + Kahn on out-degree.

1. `outDeg[u] = graph[u].length`. Har edge `u → v` ko ulta store karo: `rev[v]` mein `u`.
2. Queue mein saare terminal nodes (`outDeg == 0`) daalo — yeh safe hain.
3. Pop `v` → `safe[v] = true`. Har `u` in `rev[v]`: `--outDeg[u] == 0` matlab `u` ke saare raaste ab safe nodes pe khatam hote hain → `u` push.
4. Jo node cycle mein hai (ya cycle tak pahunch sakta hai), uska `outDeg` kabhi 0 nahi hota, toh woh kabhi queue mein nahi aata.
5. `0..n-1` scan karke safe nodes collect karo — output apne aap sorted.

Alternative: concept wala DFS three-colour. Node safe hai agar uski DFS kabhi GRAY (abhi stack pe) node tak nahi pahunchti; result BLACK nodes.

Time: O(V + E). Space: O(V + E) reverse graph.

```java
class Solution {
    public List<Integer> eventualSafeNodes(int[][] graph) {
        int n = graph.length;
        List<List<Integer>> rev = new ArrayList<>();
        for (int i = 0; i < n; i++) rev.add(new ArrayList<>());
        int[] outDeg = new int[n];
        for (int u = 0; u < n; u++) {
            outDeg[u] = graph[u].length;
            for (int v : graph[u]) rev.get(v).add(u);       // reverse edge v -> u
        }
        Deque<Integer> queue = new ArrayDeque<>();
        for (int u = 0; u < n; u++) if (outDeg[u] == 0) queue.offer(u);   // terminal nodes
        boolean[] safe = new boolean[n];
        while (!queue.isEmpty()) {
            int v = queue.poll();
            safe[v] = true;
            for (int u : rev.get(v)) {
                if (--outDeg[u] == 0) queue.offer(u);       // every edge of u now ends at a safe node
            }
        }
        List<Integer> res = new ArrayList<>();
        for (int i = 0; i < n; i++) if (safe[i]) res.add(i);
        return res;
    }
}
```
:::

::: practice number-of-operations-to-make-network-connected
@hint
n computers jodne ke liye kam se kam kitne cables chahiye? Agar utne hain, toh asli sawaal sirf yeh hai ki kitne alag "islands" hain.
@approach
Union-Find components count.

1. `connections.length < n - 1` → `-1`. n nodes ko jodne ke liye minimum n − 1 edges chahiye, chahe jaise lagao.
2. Warna cables kaafi hain: jo cable already-connected do computers ko jodta hai (redundant), use nikaal ke do components ke beech laga sakte ho.
3. Union-Find: `components = n`, har successful union pe `components--`.
4. Answer `components - 1` — har extra island ko ek cable.

Kyun redundant cables hamesha kaafi hote hain: c components ke spanning forest mein n − c edges lagte hain, toh redundant = E − (n − c) ≥ (n − 1) − (n − c) = c − 1.

Time: O(E · α(n)). Space: O(n).

```java
class Solution {
    private int[] parent, rank;

    public int makeConnected(int n, int[][] connections) {
        if (connections.length < n - 1) return -1;          // not enough cables at all
        parent = new int[n];
        rank = new int[n];
        for (int i = 0; i < n; i++) parent[i] = i;
        int components = n;
        for (int[] c : connections) {
            if (union(c[0], c[1])) components--;
        }
        return components - 1;                              // one cable per extra component
    }

    private int find(int x) {
        if (parent[x] != x) parent[x] = find(parent[x]);    // path compression
        return parent[x];
    }

    private boolean union(int a, int b) {
        int ra = find(a), rb = find(b);
        if (ra == rb) return false;                         // redundant cable
        if (rank[ra] < rank[rb]) { int t = ra; ra = rb; rb = t; }
        parent[rb] = ra;                                    // union by rank
        if (rank[ra] == rank[rb]) rank[ra]++;
        return true;
    }
}
```
:::

::: practice minimum-height-trees
@hint
Har node se BFS chalana O(n²) hai. Socho: tree ke saare leaves ek saath, round by round, kaat do (pyaaz ki parton ki tarah). Aakhir mein kya bachta hai?
@approach
Leaf trimming — undirected tree pe Kahn jaisa topo sort.

1. `n == 1` → `[0]`.
2. Adjacency + `degree[]`. Saare degree-1 nodes = pehli layer ke leaves.
3. `remaining = n`. Jab tak `remaining > 2`: current layer hatao (`remaining -= leaves.size()`), har leaf ke neighbour ka degree ghatao; jiska degree 1 ho jaaye woh next layer.
4. Jo 1 ya 2 nodes bache, wahi answer.

Kyun: minimum height wala root = tree ke longest path (diameter) ka center. Har round diameter ke dono ends ek-ek step andar aate hain, toh center last mein bachta hai. Diameter ki length odd/even ke hisaab se center 1 ya 2 nodes ka hota hai — isliye loop `> 2` pe rukta hai.

Time: O(n). Space: O(n).

```java
class Solution {
    public List<Integer> findMinHeightTrees(int n, int[][] edges) {
        if (n == 1) return List.of(0);
        List<List<Integer>> adj = new ArrayList<>();
        for (int i = 0; i < n; i++) adj.add(new ArrayList<>());
        int[] degree = new int[n];
        for (int[] e : edges) {
            adj.get(e[0]).add(e[1]);
            adj.get(e[1]).add(e[0]);
            degree[e[0]]++;
            degree[e[1]]++;
        }
        List<Integer> leaves = new ArrayList<>();
        for (int i = 0; i < n; i++) if (degree[i] == 1) leaves.add(i);
        int remaining = n;
        while (remaining > 2) {
            remaining -= leaves.size();
            List<Integer> next = new ArrayList<>();
            for (int leaf : leaves) {
                for (int nb : adj.get(leaf)) {
                    if (--degree[nb] == 1) next.add(nb);    // nb just became a leaf
                }
            }
            leaves = next;
        }
        return leaves;                                      // the 1 or 2 centres
    }
}
```
:::

::: practice swim-in-rising-water
@hint
Yahan path ki "cost" uske sabse unche cell ki height hai, heights ka sum nahi. Dijkstra ko `+` ki jagah `max` ke saath chalao.
@approach
Minimax Dijkstra (concept wala "path ka bottleneck" variant).

1. `best[r][c]` = `(0,0)` se `(r,c)` tak ke kisi bhi path ka minimum possible "max height". `best[0][0] = grid[0][0]`.
2. Min-heap of `{t, r, c}`. Pop; `t > best[r][c]` → stale, skip (lazy deletion). Target pop hua → `t` return.
3. Har neighbour: `cand = max(t, grid[nr][nc])`; `cand < best[nr][nc]` → update + push.
4. Kyun Dijkstra valid hai: path lamba karne se `max` kabhi ghat-ta nahi (jaise non-negative weights se sum nahi ghat-ta). Isliye jo pehle pop hua, uska value final.

Alternatives: answer T pe binary search + BFS (sirf `≤ T` wale cells), ya cells ko height order mein Union-Find mein jodte jao jab tak corners connect na ho jaayein — pehla time jab connect hue, wahi answer.

Time: O(n² log n). Space: O(n²).

```java
class Solution {
    private static final int[][] DIRS = {{1, 0}, {-1, 0}, {0, 1}, {0, -1}};

    public int swimInWater(int[][] grid) {
        int n = grid.length;
        int[][] best = new int[n][n];
        for (int[] row : best) Arrays.fill(row, Integer.MAX_VALUE);
        best[0][0] = grid[0][0];
        PriorityQueue<int[]> pq = new PriorityQueue<>((a, b) -> Integer.compare(a[0], b[0]));  // {time, r, c}
        pq.offer(new int[]{grid[0][0], 0, 0});
        while (!pq.isEmpty()) {
            int[] cur = pq.poll();
            int t = cur[0], r = cur[1], c = cur[2];
            if (t > best[r][c]) continue;                   // stale entry
            if (r == n - 1 && c == n - 1) return t;
            for (int[] d : DIRS) {
                int nr = r + d[0], nc = c + d[1];
                if (nr < 0 || nc < 0 || nr >= n || nc >= n) continue;
                int cand = Math.max(t, grid[nr][nc]);       // cost of a path = its highest cell
                if (cand < best[nr][nc]) {
                    best[nr][nc] = cand;
                    pq.offer(new int[]{cand, nr, nc});
                }
            }
        }
        return -1;                                          // never happens: the grid is connected
    }
}
```
:::

::: practice most-stones-removed-with-same-row-or-column
@hint
Same row ya same column share karne wale stones ek group bana dete hain (transitively). Ek group ko tum kitna chhota kar sakte ho — kitne stones hamesha bachenge?
@approach
Union-Find: answer = stones − components.

1. Ek connected group mein tum hamesha baahar se andar ki taraf (spanning tree ke leaves pehle) stones hata sakte ho, jab tak sirf 1 na bache. Isliye answer = `n − (number of groups)`.
2. Stone ko us row ke pehle dekhe stone se union karo, aur us column ke pehle dekhe stone se. Do HashMaps: `row → stone index`, `col → stone index` (`putIfAbsent` pehla owner yaad rakhta hai).
3. `n − components` = successful unions ki ginti. Toh seedha merges count return karo.

Alternative trick: rows aur columns ko hi nodes bana do (column ko `y + 10001` pe shift karke) aur har stone ko `union(x, y + 10001)` maano.

Time: O(n · α(n)). Space: O(n).

```java
class Solution {
    private int[] parent, rank;

    public int removeStones(int[][] stones) {
        int n = stones.length;
        parent = new int[n];
        rank = new int[n];
        for (int i = 0; i < n; i++) parent[i] = i;
        Map<Integer, Integer> rowOwner = new HashMap<>(), colOwner = new HashMap<>();
        int merges = 0;
        for (int i = 0; i < n; i++) {
            Integer r = rowOwner.putIfAbsent(stones[i][0], i);    // first stone seen in this row
            if (r != null && union(i, r)) merges++;
            Integer c = colOwner.putIfAbsent(stones[i][1], i);    // first stone seen in this column
            if (c != null && union(i, c)) merges++;
        }
        return merges;                                      // n - components
    }

    private int find(int x) {
        if (parent[x] != x) parent[x] = find(parent[x]);
        return parent[x];
    }

    private boolean union(int a, int b) {
        int ra = find(a), rb = find(b);
        if (ra == rb) return false;
        if (rank[ra] < rank[rb]) { int t = ra; ra = rb; rb = t; }
        parent[rb] = ra;
        if (rank[ra] == rank[rb]) rank[ra]++;
        return true;
    }
}
```
:::

::: practice find-the-city-with-the-smallest-number-of-neighbors-at-a-threshold-distance
@hint
n sirf 100 tak hai aur tumhe har city se har doosri city ki shortest distance chahiye. Kaunsa all-pairs algorithm teen nested loops mein yeh de deta hai?
@approach
Floyd-Warshall.

1. `dist[i][j] = INF`, `dist[i][i] = 0`, har edge dono directions mein `w`.
2. Floyd-Warshall: `k` sabse bahar wala loop (ab tak `0..k` ko beech ke stops ki tarah allow kiya), `dist[i][j] = min(dist[i][j], dist[i][k] + dist[k][j])`.
3. Har city `i` ke liye `j != i` count karo jahan `dist[i][j] <= distanceThreshold`.
4. Tie mein bada index chahiye: `i` ko 0 se upar chalao aur `count <= bestCount` pe update karo.
5. `INF = Integer.MAX_VALUE / 2` rakho taaki `INF + INF` overflow na ho.

Alternative: har city se ek Dijkstra, O(n · E log n) — sparse graph pe behtar, par yahan n chhota hai.

Time: O(n³). Space: O(n²).

```java
class Solution {
    public int findTheCity(int n, int[][] edges, int distanceThreshold) {
        final int INF = Integer.MAX_VALUE / 2;              // INF + INF still fits in int
        int[][] dist = new int[n][n];
        for (int i = 0; i < n; i++) {
            Arrays.fill(dist[i], INF);
            dist[i][i] = 0;
        }
        for (int[] e : edges) {
            dist[e[0]][e[1]] = e[2];
            dist[e[1]][e[0]] = e[2];
        }
        for (int k = 0; k < n; k++) {                       // k must be the outer loop
            for (int i = 0; i < n; i++) {
                for (int j = 0; j < n; j++) {
                    if (dist[i][k] + dist[k][j] < dist[i][j]) dist[i][j] = dist[i][k] + dist[k][j];
                }
            }
        }
        int bestCity = -1, bestCount = Integer.MAX_VALUE;
        for (int i = 0; i < n; i++) {
            int count = 0;
            for (int j = 0; j < n; j++) if (j != i && dist[i][j] <= distanceThreshold) count++;
            if (count <= bestCount) {                       // <= : ties go to the larger index
                bestCount = count;
                bestCity = i;
            }
        }
        return bestCity;
    }
}
```
:::

::: practice number-of-ways-to-arrive-at-destination
@hint
Normal Dijkstra chalao, par har node ke saath "kitne shortest raaste yahan tak aate hain" bhi rakho. Naya chhota raasta mile toh count ka kya hoga? Barabar ka mile toh?
@approach
Dijkstra + path counting.

1. `dist[]` **long** mein (weights 10⁹ tak, sum int overflow karega). `dist[0] = 0`, `ways[0] = 1`.
2. Pop `(d, u)`; `d > dist[u]` → stale, skip.
3. Har `(v, w)`: `nd = d + w`.
   - `nd < dist[v]` → naya best: `dist[v] = nd`, `ways[v] = ways[u]` (purane raaste ab shortest nahi), push.
   - `nd == dist[v]` → ek aur barabar ka raasta: `ways[v] = (ways[v] + ways[u]) % MOD`.
4. Kyun sahi: weights positive hain, toh `u` tak ke saare shortest raaste un nodes se aate hain jo `u` se pehle pop hue. Matlab `u` pop hone tak `ways[u]` final ho chuka hota hai.
5. Answer `ways[n - 1]`.

Time: O(E log V). Space: O(V + E).

```java
class Solution {
    public int countPaths(int n, int[][] roads) {
        final int MOD = 1_000_000_007;
        List<List<int[]>> adj = new ArrayList<>();
        for (int i = 0; i < n; i++) adj.add(new ArrayList<>());
        for (int[] r : roads) {
            adj.get(r[0]).add(new int[]{r[1], r[2]});
            adj.get(r[1]).add(new int[]{r[0], r[2]});
        }
        long[] dist = new long[n];
        Arrays.fill(dist, Long.MAX_VALUE);
        int[] ways = new int[n];
        dist[0] = 0;
        ways[0] = 1;
        PriorityQueue<long[]> pq = new PriorityQueue<>((a, b) -> Long.compare(a[0], b[0]));  // {dist, node}
        pq.offer(new long[]{0, 0});
        while (!pq.isEmpty()) {
            long[] cur = pq.poll();
            long d = cur[0];
            int u = (int) cur[1];
            if (d > dist[u]) continue;                      // stale entry
            for (int[] e : adj.get(u)) {
                int v = e[0];
                long nd = d + e[1];
                if (nd < dist[v]) {                         // strictly shorter: old paths are useless
                    dist[v] = nd;
                    ways[v] = ways[u];
                    pq.offer(new long[]{nd, v});
                } else if (nd == dist[v]) {                 // another shortest path
                    ways[v] = (ways[v] + ways[u]) % MOD;
                }
            }
        }
        return ways[n - 1];
    }
}
```
:::

::: practice critical-connections-in-a-network
@hint
Ek edge `u–v` tab bridge hai jab `v` ka DFS subtree kisi back edge se `u` ya usse upar wale node tak wapas nahi pahunch sakta. Har node ka discovery time aur "lowest time jahan tak pahunch sakta hoon" rakho.
@approach
Tarjan's bridges (low-link).

1. DFS: `disc[u] = low[u] = timer++`.
2. Har neighbour `v` (jis parent se aaye usko chhod ke):
   - Unvisited → `dfs(v, u)`, phir `low[u] = min(low[u], low[v])`. Agar `low[v] > disc[u]` → `v` ka subtree `u` ke upar nahi chadh sakta → `(u, v)` bridge.
   - Visited → back edge: `low[u] = min(low[u], disc[v])`.
3. Problem mein duplicate connections nahi hain, isliye "parent node skip" kaafi hai. Multi-edges hote toh parent *edge id* skip karna padta.
4. Condition `>` hai, `>=` nahi: `low[v] == disc[u]` ka matlab `v` side se `u` tak doosra raasta hai, toh edge hatane pe bhi connected.

Note: lambi chain jaise graph pe recursion depth n (10⁵) tak jaati hai. LeetCode ka judge yeh recursive version accept karta hai, par normal JVM ke default stack pe 10⁵ ki chain `StackOverflowError` de sakti hai. Production mein explicit stack wala iterative DFS likho, ya bade stack wala `Thread` chalao.

Time: O(V + E). Space: O(V + E).

```java
class Solution {
    private List<List<Integer>> adj;
    private int[] disc, low;
    private int timer = 1;                                  // disc == 0 means "not visited"
    private final List<List<Integer>> bridges = new ArrayList<>();

    public List<List<Integer>> criticalConnections(int n, List<List<Integer>> connections) {
        adj = new ArrayList<>();
        for (int i = 0; i < n; i++) adj.add(new ArrayList<>());
        for (List<Integer> c : connections) {
            adj.get(c.get(0)).add(c.get(1));
            adj.get(c.get(1)).add(c.get(0));
        }
        disc = new int[n];
        low = new int[n];
        dfs(0, -1);                                         // the network is connected
        return bridges;
    }

    private void dfs(int u, int parent) {
        disc[u] = low[u] = timer++;
        for (int v : adj.get(u)) {
            if (v == parent) continue;                      // don't walk the tree edge backwards
            if (disc[v] == 0) {
                dfs(v, u);
                low[u] = Math.min(low[u], low[v]);
                if (low[v] > disc[u]) bridges.add(List.of(u, v));   // v's subtree can't reach u or above
            } else {
                low[u] = Math.min(low[u], disc[v]);         // back edge to an ancestor
            }
        }
    }
}
```
:::

::: practice course-schedule-iv
@hint
`numCourses` sirf 100 tak hai, toh har course ke liye "mere saare prerequisites (direct + indirect)" ka poora set rakhna sasta hai. Kis order mein bharoge taaki kisi course ka set use karne se pehle ready ho?
@approach
Kahn's topo order + reachability propagate.

1. Edge `a → b` (a, b ka prerequisite). `isPre[b][a] = true` matlab `a`, `b` ka (indirect bhi chalega) prerequisite hai.
2. Kahn: pop `u`. Har `v` in `adj[u]`: `isPre[v][u] = true`, aur `u` ke saare prerequisites bhi `v` ke: `isPre[u][k]` true → `isPre[v][k] = true`. Phir `--indeg[v] == 0` → push.
3. Topo order ki guarantee: `u` pop hone tak uske saare parents process ho chuke, toh `isPre[u]` complete hai jab hum use aage copy karte hain.
4. Query `(a, b)` → `isPre[b][a]`.

Alternative: Floyd-Warshall jaisa transitive closure (`reach[i][j] |= reach[i][k] && reach[k][j]`), O(n³) = 10⁶ — yeh bhi chalega.

Time: O(n² + E · n + Q). Space: O(n²).

```java
class Solution {
    public List<Boolean> checkIfPrerequisite(int numCourses, int[][] prerequisites, int[][] queries) {
        int n = numCourses;
        List<List<Integer>> adj = new ArrayList<>();
        for (int i = 0; i < n; i++) adj.add(new ArrayList<>());
        int[] indeg = new int[n];
        for (int[] p : prerequisites) {
            adj.get(p[0]).add(p[1]);
            indeg[p[1]]++;
        }
        boolean[][] isPre = new boolean[n][n];              // isPre[b][a]: a must be taken before b
        Deque<Integer> queue = new ArrayDeque<>();
        for (int i = 0; i < n; i++) if (indeg[i] == 0) queue.offer(i);
        while (!queue.isEmpty()) {
            int u = queue.poll();                           // isPre[u] is complete now
            for (int v : adj.get(u)) {
                isPre[v][u] = true;
                for (int k = 0; k < n; k++) if (isPre[u][k]) isPre[v][k] = true;
                if (--indeg[v] == 0) queue.offer(v);
            }
        }
        List<Boolean> res = new ArrayList<>();
        for (int[] q : queries) res.add(isPre[q[1]][q[0]]);
        return res;
    }
}
```
:::

::: practice path-with-maximum-probability
@hint
Probabilities multiply hoti hain aur har edge ki probability ≤ 1 hai, toh raasta lamba karne se probability sirf ghat sakti hai. Yeh wahi property hai jiski Dijkstra ko zaroorat hai — bas heap ulta.
@approach
Max-heap Dijkstra (product instead of sum).

1. `prob[start] = 1`, baaki 0.
2. Max-heap by probability. Pop `(p, u)`; `p < prob[u]` → stale, skip. `u == end` → `p` return.
3. Har `(v, w)`: `np = p * w`; `np > prob[v]` → update + push.
4. Kyun valid: `w ≤ 1` se product non-increasing hai — "non-negative weights" ka mirror. (Chaaho toh `-log(p)` ko distance maano: exactly normal Dijkstra ban jaata hai.)
5. End tak pahunche hi nahi → `0`.

Time: O(E log V). Space: O(V + E).

```java
class Solution {
    public double maxProbability(int n, int[][] edges, double[] succProb, int start_node, int end_node) {
        List<List<double[]>> adj = new ArrayList<>();
        for (int i = 0; i < n; i++) adj.add(new ArrayList<>());
        for (int i = 0; i < edges.length; i++) {
            adj.get(edges[i][0]).add(new double[]{edges[i][1], succProb[i]});
            adj.get(edges[i][1]).add(new double[]{edges[i][0], succProb[i]});
        }
        double[] prob = new double[n];
        prob[start_node] = 1.0;
        PriorityQueue<double[]> pq = new PriorityQueue<>((a, b) -> Double.compare(b[0], a[0]));  // max-heap {prob, node}
        pq.offer(new double[]{1.0, start_node});
        while (!pq.isEmpty()) {
            double[] cur = pq.poll();
            double p = cur[0];
            int u = (int) cur[1];
            if (p < prob[u]) continue;                      // stale entry
            if (u == end_node) return p;
            for (double[] e : adj.get(u)) {
                int v = (int) e[0];
                double np = p * e[1];
                if (np > prob[v]) {
                    prob[v] = np;
                    pq.offer(new double[]{np, v});
                }
            }
        }
        return 0.0;                                         // end is unreachable
    }
}
```
:::

::: practice satisfiability-of-equality-equations
@hint
`==` wale equations variables ko groups mein jodte hain, `!=` wale sirf check karte hain. Kis order mein process karoge?
@approach
Union-Find on 26 letters, do passes.

1. `parent[26]`.
2. Pass 1: har `a==b` → `union(a, b)`.
3. Pass 2: har `a!=b` → `find(a) == find(b)` → `false`. (`a!=a` bhi yahin pakda jaata hai.)
4. Order zaroori hai: agar `!=` ko beech mein hi check kar liya toh baad mein aane wala `==` jo unhe jodta hai, miss ho jaayega.

Time: O(n · α(26)) ≈ O(n). Space: O(1).

```java
class Solution {
    private final int[] parent = new int[26];

    public boolean equationsPossible(String[] equations) {
        for (int i = 0; i < 26; i++) parent[i] = i;
        for (String eq : equations) {                       // pass 1: build the groups
            if (eq.charAt(1) == '=') union(eq.charAt(0) - 'a', eq.charAt(3) - 'a');
        }
        for (String eq : equations) {                       // pass 2: check the "!=" constraints
            if (eq.charAt(1) == '!' && find(eq.charAt(0) - 'a') == find(eq.charAt(3) - 'a')) return false;
        }
        return true;
    }

    private int find(int x) {
        if (parent[x] != x) parent[x] = find(parent[x]);
        return parent[x];
    }

    private void union(int a, int b) {
        parent[find(a)] = find(b);                          // 26 nodes: no rank needed
    }
}
```
:::

::: practice reconstruct-itinerary
@hint
Har ticket exactly ek baar use karna hai = Eulerian path. Seedha "lexically smallest pehle" greedy dead end mein phasa sakta hai. Concept wala Hierholzer ka post-order trick yaad karo.
@approach
Hierholzer with a min-heap per airport.

1. `adj`: airport → `PriorityQueue<String>` of destinations (lexical order).
2. `dfs(u)`: jab tak `adj[u]` khaali nahi — `v = poll()` (ticket use ho gaya), `dfs(v)`. Loop ke baad `u` ko route ke **aage** add karo (post-order, reversed).
3. `dfs("JFK")`, route return.
4. Kyun kaam karta hai: jo airport dead end hai (jahan se aage ticket nahi bacha), woh post-order mein sabse pehle add hota hai, yaani final route mein sabse end mein. Smallest-first jaate hue agar koi chhota cycle chhoot gaya, toh woh recursion mein us point pe "splice" ho jaata hai jahan se nikla tha. Isliye greedy order bhi bana rehta hai aur saare tickets bhi use hote hain.

Time: O(E log E). Space: O(E).

```java
class Solution {
    private final Map<String, PriorityQueue<String>> adj = new HashMap<>();
    private final LinkedList<String> route = new LinkedList<>();

    public List<String> findItinerary(List<List<String>> tickets) {
        for (List<String> t : tickets) {
            adj.computeIfAbsent(t.get(0), k -> new PriorityQueue<>()).offer(t.get(1));
        }
        dfs("JFK");
        return route;
    }

    private void dfs(String u) {
        PriorityQueue<String> next = adj.get(u);
        while (next != null && !next.isEmpty()) {
            dfs(next.poll());                               // each ticket is used exactly once
        }
        route.addFirst(u);                                  // post-order, prepended = reversed
    }
}
```
:::

::: practice parallel-courses-iii
@hint
Course tabhi shuru ho sakta hai jab uske saare prerequisites khatam ho jaayein, aur baaki sab parallel chal sakta hai. Toh har course ka earliest finish time kis cheez pe depend karta hai? Topo order mein bharo.
@approach
Kahn + longest path on DAG (critical path).

1. `finish[v] = time[v] + max(finish[u])` over saare prerequisites `u` (koi nahi toh 0).
2. Kahn: `start[v]` = ab tak dekhe prerequisites ka max finish. Pop `u`: `finish = start[u] + time[u]`, `ans = max(ans, finish)`. Har `v`: `start[v] = max(start[v], finish)`, `--indeg[v] == 0` → push.
3. Topo order ensure karta hai ki `u` pop tab ho jab uske saare prerequisites ka finish `start[u]` mein aa chuka ho.
4. Answer = sab courses ka max finish. Relations 1-indexed hain — `-1` karna mat bhoolna.

Time: O(n + E). Space: O(n + E).

```java
class Solution {
    public int minimumTime(int n, int[][] relations, int[] time) {
        List<List<Integer>> adj = new ArrayList<>();
        for (int i = 0; i < n; i++) adj.add(new ArrayList<>());
        int[] indeg = new int[n];
        for (int[] r : relations) {
            adj.get(r[0] - 1).add(r[1] - 1);                // input is 1-indexed
            indeg[r[1] - 1]++;
        }
        int[] start = new int[n];                           // earliest start = max finish of prerequisites
        Deque<Integer> queue = new ArrayDeque<>();
        for (int i = 0; i < n; i++) if (indeg[i] == 0) queue.offer(i);
        int ans = 0;
        while (!queue.isEmpty()) {
            int u = queue.poll();
            int finish = start[u] + time[u];
            ans = Math.max(ans, finish);
            for (int v : adj.get(u)) {
                start[v] = Math.max(start[v], finish);
                if (--indeg[v] == 0) queue.offer(v);
            }
        }
        return ans;
    }
}
```
:::

::: practice loud-and-rich
@hint
`answer[x]` = x aur usse ameer saare logon mein sabse quiet. "Ameer hona" transitive hai, toh x ka answer uske *direct* ameer logon ke answers se ban jaata hai. Memoize karo.
@approach
DFS + memo on a DAG.

1. `richer = [a, b]` (a, b se ameer) → edge `b → a` store karo: `richerThan[b]` mein `a`.
2. `dfs(x)`: `ans[x]` already set → return. Warna `ans[x] = x`; har `y` in `richerThan[x]`: `cand = dfs(y)`; `quiet[cand] < quiet[ans[x]]` → `ans[x] = cand`.
3. Input consistent hai (koi cycle nahi), toh memo safe hai — har node ka answer ek hi baar banta hai.
4. Saare `x` ke liye `dfs(x)`.

Alternative: edges `a → b` (ameer → gareeb) pe Kahn chalao, aur quietest person ko topo order mein neeche push karo.

Time: O(n + E). Space: O(n + E).

```java
class Solution {
    private List<List<Integer>> richerThan;
    private int[] quiet, ans;

    public int[] loudAndRich(int[][] richer, int[] quiet) {
        int n = quiet.length;
        this.quiet = quiet;
        richerThan = new ArrayList<>();
        for (int i = 0; i < n; i++) richerThan.add(new ArrayList<>());
        for (int[] r : richer) richerThan.get(r[1]).add(r[0]);   // r[0] has more money than r[1]
        ans = new int[n];
        Arrays.fill(ans, -1);
        for (int i = 0; i < n; i++) dfs(i);
        return ans;
    }

    private int dfs(int x) {
        if (ans[x] != -1) return ans[x];                    // memo
        ans[x] = x;                                         // x itself is a candidate
        for (int y : richerThan.get(x)) {
            int cand = dfs(y);                              // quietest among y and everyone richer than y
            if (quiet[cand] < quiet[ans[x]]) ans[x] = cand;
        }
        return ans[x];
    }
}
```
:::

::: practice smallest-string-with-swaps
@hint
Agar (a, b) aur (b, c) swap kar sakte ho, toh a aur c ke chars bhi aapas mein kisi bhi order mein aa sakte hain. Toh har connected group ke andar tumhare paas kitni azaadi hai?
@approach
Union-Find + har component ke andar sort.

1. Saare pairs union karo. Swaps jitni baar chaaho kar sakte ho, toh ek connected component ke indices pe chars ka **koi bhi** permutation ban sakta hai (connected swap graph ke swaps milke har arrangement bana dete hain).
2. Har root ke liye indices ki list banao — `i` ko 0 se chalaoge toh list already ascending.
3. Us component ke chars nikaalo, sort karo, aur sabse chhota char sabse chhote index pe rakho.
4. Har component independently smallest hai, toh poori string lexicographically smallest.

Time: O(n log n + P · α(n)). Space: O(n).

```java
class Solution {
    private int[] parent, rank;

    public String smallestStringWithSwaps(String s, List<List<Integer>> pairs) {
        int n = s.length();
        parent = new int[n];
        rank = new int[n];
        for (int i = 0; i < n; i++) parent[i] = i;
        for (List<Integer> p : pairs) union(p.get(0), p.get(1));
        Map<Integer, List<Integer>> groups = new HashMap<>();
        for (int i = 0; i < n; i++) groups.computeIfAbsent(find(i), k -> new ArrayList<>()).add(i);  // ascending
        char[] res = new char[n];
        for (List<Integer> idx : groups.values()) {
            char[] chars = new char[idx.size()];
            for (int j = 0; j < chars.length; j++) chars[j] = s.charAt(idx.get(j));
            Arrays.sort(chars);
            for (int j = 0; j < chars.length; j++) res[idx.get(j)] = chars[j];   // smallest char -> smallest index
        }
        return new String(res);
    }

    private int find(int x) {
        if (parent[x] != x) parent[x] = find(parent[x]);
        return parent[x];
    }

    private void union(int a, int b) {
        int ra = find(a), rb = find(b);
        if (ra == rb) return;
        if (rank[ra] < rank[rb]) { int t = ra; ra = rb; rb = t; }
        parent[rb] = ra;
        if (rank[ra] == rank[rb]) rank[ra]++;
    }
}
```
:::

::: practice lexicographically-smallest-equivalent-string
@hint
Equivalence reflexive, symmetric, transitive hai = groups = Union-Find on 26 letters. Har group ka representative aisa chuno ki `find()` seedha answer de de.
@approach
Union-Find with the smallest letter as root.

1. `parent[26]`, sab apne root.
2. Har `i`: `ra = find(s1[i])`, `rb = find(s2[i])`. Alag hain toh **bade root ko chhote ke neeche** lagao: `parent[max] = min`.
3. Is rule se har group ka root hamesha us group ka sabse chhota letter rehta hai.
4. `baseStr` ke har char `c` → `'a' + find(c)`.

Sirf 26 nodes hain, toh union by rank ki zaroorat nahi — "smallest root" rule hi kaafi.

Time: O((n + m) · α(26)) ≈ O(n + m). Space: O(1) + output.

```java
class Solution {
    private final int[] parent = new int[26];

    public String smallestEquivalentString(String s1, String s2, String baseStr) {
        for (int i = 0; i < 26; i++) parent[i] = i;
        for (int i = 0; i < s1.length(); i++) {
            int ra = find(s1.charAt(i) - 'a'), rb = find(s2.charAt(i) - 'a');
            if (ra != rb) parent[Math.max(ra, rb)] = Math.min(ra, rb);   // the smaller letter stays root
        }
        StringBuilder sb = new StringBuilder();
        for (char c : baseStr.toCharArray()) sb.append((char) ('a' + find(c - 'a')));
        return sb.toString();
    }

    private int find(int x) {
        if (parent[x] != x) parent[x] = find(parent[x]);
        return parent[x];
    }
}
```
:::

::: practice regions-cut-by-slashes
@hint
Har cell ko diagonals se 4 triangles mein todo (top, right, bottom, left). Cell ka char batata hai andar kaunse triangles jude hain; padosi cells ke touching triangles hamesha jude hote hain. Ab regions ginna = components ginna.
@approach
Union-Find on 4·n² triangles.

1. Cell `(r, c)` ke triangle `k` ka id = `4 · (r · n + c) + k`; `k`: 0 top, 1 right, 2 bottom, 3 left.
2. Cell ke andar:
   - `' '` → 0, 1, 2, 3 sab jodo.
   - `'/'` → top + left (0, 3) aur right + bottom (1, 2).
   - `'\\'` → top + right (0, 1) aur bottom + left (2, 3).
3. Cells ke beech: `(r, c)` ka right (1) ↔ `(r, c + 1)` ka left (3); `(r, c)` ka bottom (2) ↔ `(r + 1, c)` ka top (0).
4. `components = 4n²` se shuru, har successful union pe `--`. Wahi answer.

Java string mein backslash `"\\"` likha jaata hai — input ka ek `\` ek hi char hai.

Alternative: har cell ko 3×3 pixels mein upscale karke grid flood fill (Graphs I wala island count).

Time: O(n² · α(n)). Space: O(n²).

```java
class Solution {
    private int[] parent, rank;
    private int components;

    public int regionsBySlashes(String[] grid) {
        int n = grid.length;
        parent = new int[4 * n * n];
        rank = new int[4 * n * n];
        for (int i = 0; i < parent.length; i++) parent[i] = i;
        components = parent.length;
        for (int r = 0; r < n; r++) {
            for (int c = 0; c < n; c++) {
                int base = 4 * (r * n + c);                 // 0 top, 1 right, 2 bottom, 3 left
                char ch = grid[r].charAt(c);
                if (ch == ' ') {
                    union(base, base + 1);
                    union(base + 1, base + 2);
                    union(base + 2, base + 3);
                } else if (ch == '/') {
                    union(base, base + 3);                  // top-left half
                    union(base + 1, base + 2);              // bottom-right half
                } else {                                    // '\\'
                    union(base, base + 1);                  // top-right half
                    union(base + 2, base + 3);              // bottom-left half
                }
                if (c + 1 < n) union(base + 1, 4 * (r * n + c + 1) + 3);   // my right touches its left
                if (r + 1 < n) union(base + 2, 4 * ((r + 1) * n + c));     // my bottom touches its top
            }
        }
        return components;
    }

    private int find(int x) {
        if (parent[x] != x) parent[x] = find(parent[x]);
        return parent[x];
    }

    private void union(int a, int b) {
        int ra = find(a), rb = find(b);
        if (ra == rb) return;
        if (rank[ra] < rank[rb]) { int t = ra; ra = rb; rb = t; }
        parent[rb] = ra;
        if (rank[ra] == rank[rb]) rank[ra]++;
        components--;
    }
}
```
:::

::: practice count-unreachable-pairs-of-nodes-in-an-undirected-graph
@hint
Do nodes ek doosre tak nahi pahunch sakte jab woh alag components mein hain. Har component ka size nikaal lo — ab pairs ginna sirf ginti ka khel hai.
@approach
Union-Find with sizes + counting.

1. DSU (union by size) se saare edges union karo.
2. Har root ka component size `s` lo. Running `remaining = n`: `ans += s · (remaining − s)`, phir `remaining -= s`. Har pair ek hi baar gina jaata hai (pehle wala component baad walon ke saath).
   (Ya: `ans = Σ s · (n − s) / 2`.)
3. `long` zaroori: n = 10⁵ pe pairs ~5 · 10⁹, int overflow.

Alternative: BFS/DFS se components ke sizes (Graphs I wala tarika).

Time: O(n + E · α(n)). Space: O(n).

```java
class Solution {
    private int[] parent, size;

    public long countPairs(int n, int[][] edges) {
        parent = new int[n];
        size = new int[n];
        for (int i = 0; i < n; i++) {
            parent[i] = i;
            size[i] = 1;
        }
        for (int[] e : edges) union(e[0], e[1]);
        long ans = 0, remaining = n;
        for (int i = 0; i < n; i++) {
            if (find(i) != i) continue;                     // one visit per component (its root)
            ans += size[i] * (remaining - size[i]);         // pairs with components not yet counted
            remaining -= size[i];
        }
        return ans;
    }

    private int find(int x) {
        if (parent[x] != x) parent[x] = find(parent[x]);
        return parent[x];
    }

    private void union(int a, int b) {
        int ra = find(a), rb = find(b);
        if (ra == rb) return;
        if (size[ra] < size[rb]) { int t = ra; ra = rb; rb = t; }
        parent[rb] = ra;                                    // union by size
        size[ra] += size[rb];
    }
}
```
:::

::: practice minimum-score-of-a-path-between-two-cities
@hint
Path mein roads aur cities repeat ho sakte hain. Matlab city 1 ke component ki koi bhi road tum raaste mein "detour" karke shamil kar sakte ho. Ab answer kitna simple ho gaya?
@approach
Component of city 1 ka minimum edge.

1. Revisit allowed hai, toh 1 se n ke raaste mein tum 1 ke component ki **kisi bhi** road tak jaa sakte ho, use cross karke wapas aa sakte ho, phir n pe ja sakte ho.
2. Toh answer = city 1 ke connected component ki saari roads mein minimum distance (n guaranteed usi component mein hai). Shortest path waali soch yahan trap hai.
3. DSU se saari roads union karo. Phir har road jiska `find(a) == find(1)` → `ans = min(ans, d)`.

Alternative: city 1 se BFS/DFS, aur jo bhi road dikhe uska min.

Time: O((n + E) · α(n)). Space: O(n).

```java
class Solution {
    private int[] parent, rank;

    public int minScore(int n, int[][] roads) {
        parent = new int[n + 1];
        rank = new int[n + 1];
        for (int i = 0; i <= n; i++) parent[i] = i;
        for (int[] r : roads) union(r[0], r[1]);
        int root = find(1), ans = Integer.MAX_VALUE;
        for (int[] r : roads) {
            if (find(r[0]) == root) ans = Math.min(ans, r[2]);   // any road in 1's component is usable
        }
        return ans;
    }

    private int find(int x) {
        if (parent[x] != x) parent[x] = find(parent[x]);
        return parent[x];
    }

    private void union(int a, int b) {
        int ra = find(a), rb = find(b);
        if (ra == rb) return;
        if (rank[ra] < rank[rb]) { int t = ra; ra = rb; rb = t; }
        parent[rb] = ra;
        if (rank[ra] == rank[rb]) rank[ra]++;
    }
}
```
:::

::: practice minimum-obstacle-removal-to-reach-corner
@hint
Empty cell mein jaane ka cost 0, obstacle wale cell mein jaane ka cost 1 (use hatana padega). Weights sirf 0 aur 1 hain — Dijkstra ke heap ki jagah kuch sasta chalega.
@approach
0-1 BFS with a deque.

1. `dist[][] = INF`, `dist[0][0] = 0` (start cell hamesha empty).
2. Deque se front pop `(r, c)`. Har neighbour: `w = grid[nr][nc]`. `dist[r][c] + w < dist[nr][nc]` → update; `w == 0` → `addFirst`, `w == 1` → `addLast`.
3. Kyun kaam karta hai: deque mein hamesha sirf do levels (d aur d + 1) hote hain, sorted order mein — yaani yeh heap ki tarah smallest-first deta hai, par O(1) per operation.
4. Answer `dist[m − 1][n − 1]`.

Time: O(m · n). Space: O(m · n).

```java
class Solution {
    private static final int[][] DIRS = {{1, 0}, {-1, 0}, {0, 1}, {0, -1}};

    public int minimumObstacles(int[][] grid) {
        int m = grid.length, n = grid[0].length;
        int[][] dist = new int[m][n];
        for (int[] row : dist) Arrays.fill(row, Integer.MAX_VALUE);
        dist[0][0] = 0;
        Deque<int[]> dq = new ArrayDeque<>();
        dq.offerFirst(new int[]{0, 0});
        while (!dq.isEmpty()) {
            int[] cur = dq.pollFirst();
            int r = cur[0], c = cur[1];
            for (int[] d : DIRS) {
                int nr = r + d[0], nc = c + d[1];
                if (nr < 0 || nc < 0 || nr >= m || nc >= n) continue;
                int w = grid[nr][nc];                       // 1 = this obstacle must be removed
                if (dist[r][c] + w < dist[nr][nc]) {
                    dist[nr][nc] = dist[r][c] + w;
                    if (w == 0) dq.offerFirst(new int[]{nr, nc});   // same distance: front
                    else dq.offerLast(new int[]{nr, nc});           // one more: back
                }
            }
        }
        return dist[m - 1][n - 1];
    }
}
```
:::

::: practice minimum-cost-to-make-at-least-one-valid-path-in-a-grid
@hint
Arrow ki direction mein chalna free hai; kisi aur direction mein jaana = us cell ka sign badalna = cost 1. Ab yeh 0/1 weights wala shortest path hai.
@approach
0-1 BFS on an implicit graph.

1. Sign 1..4 = right, left, down, up. `DIRS` ko isi order mein rakho, toh cell ki arrow ka index `grid[r][c] − 1`.
2. `dist[0][0] = 0`. Front pop `(r, c)`; har direction `k`: `w = (k == grid[r][c] − 1) ? 0 : 1`.
3. Relax: `dist[r][c] + w < dist[nr][nc]` → update; `w == 0` → `addFirst`, warna `addLast`.
4. Model exact kyun hai: shortest path mein koi cell do baar visit nahi hota, toh har cell ka sign max ek baar badalna padta hai — aur woh ek baar ka badlav exactly ek "cost 1" edge hai.
5. Answer `dist[m − 1][n − 1]`.

Time: O(m · n). Space: O(m · n).

```java
class Solution {
    private static final int[][] DIRS = {{0, 1}, {0, -1}, {1, 0}, {-1, 0}};   // signs 1..4: right, left, down, up

    public int minCost(int[][] grid) {
        int m = grid.length, n = grid[0].length;
        int[][] dist = new int[m][n];
        for (int[] row : dist) Arrays.fill(row, Integer.MAX_VALUE);
        dist[0][0] = 0;
        Deque<int[]> dq = new ArrayDeque<>();
        dq.offerFirst(new int[]{0, 0});
        while (!dq.isEmpty()) {
            int[] cur = dq.pollFirst();
            int r = cur[0], c = cur[1];
            for (int k = 0; k < 4; k++) {
                int nr = r + DIRS[k][0], nc = c + DIRS[k][1];
                if (nr < 0 || nc < 0 || nr >= m || nc >= n) continue;
                int w = (k == grid[r][c] - 1) ? 0 : 1;      // following the arrow is free
                if (dist[r][c] + w < dist[nr][nc]) {
                    dist[nr][nc] = dist[r][c] + w;
                    if (w == 0) dq.offerFirst(new int[]{nr, nc});
                    else dq.offerLast(new int[]{nr, nc});
                }
            }
        }
        return dist[m - 1][n - 1];
    }
}
```
:::

::: practice largest-color-value-in-a-directed-graph
@hint
Cycle hai toh −1, warna DAG hai. Har node pe 26 numbers rakho: "is node pe khatam hone wale kisi path mein color c max kitni baar aaya". Kahn ka order inhe bharne ke liye perfect hai.
@approach
Kahn + DP per color (`dp[node][26]`).

1. `dp[u][c]` = u pe khatam hone wale kisi bhi path mein color `c` ka max count.
2. Kahn: indegree 0 nodes queue mein. Pop `u`, `processed++`: pehle `dp[u][color(u)]++` (u khud path mein hai), `ans = max(ans, dp[u][color(u)])`.
3. Har `v` in `adj[u]`: saare 26 colors pe `dp[v][c] = max(dp[v][c], dp[u][c])`. `--indeg[v] == 0` → push.
4. `processed < n` → cycle → `−1`. Warna `ans`.
5. `ans` ke liye sirf apna color check karna kaafi hai: kisi color ka count sirf usi color ke node pe badhta hai, aur wahan check ho jaata hai.

Time: O(26 · (n + E)). Space: O(26 · n + E).

```java
class Solution {
    public int largestPathValue(String colors, int[][] edges) {
        int n = colors.length();
        List<List<Integer>> adj = new ArrayList<>();
        for (int i = 0; i < n; i++) adj.add(new ArrayList<>());
        int[] indeg = new int[n];
        for (int[] e : edges) {
            adj.get(e[0]).add(e[1]);
            indeg[e[1]]++;
        }
        int[][] dp = new int[n][26];                        // dp[u][c]: max count of colour c on a path ending at u
        Deque<Integer> queue = new ArrayDeque<>();
        for (int i = 0; i < n; i++) if (indeg[i] == 0) queue.offer(i);
        int processed = 0, ans = 0;
        while (!queue.isEmpty()) {
            int u = queue.poll();
            processed++;
            int col = colors.charAt(u) - 'a';
            dp[u][col]++;                                   // u itself is on the path
            ans = Math.max(ans, dp[u][col]);
            for (int v : adj.get(u)) {
                for (int c = 0; c < 26; c++) dp[v][c] = Math.max(dp[v][c], dp[u][c]);
                if (--indeg[v] == 0) queue.offer(v);
            }
        }
        return processed < n ? -1 : ans;                    // some node never reached indegree 0: cycle
    }
}
```
:::

::: practice sort-items-by-groups-respecting-dependencies
@hint
Ordering do level pe hai: groups aapas mein, aur har group ke andar items. Bina group wale items ko apna-apna naya group de do — phir do alag topo sorts.
@approach
Two-level topological sort.

1. `group[i] == −1` → naya group id `m++` (akela item apne group mein). Ab har item kisi group mein hai.
2. Har `b` in `beforeItems[i]`: item graph mein `b → i`. Agar `group[b] != group[i]` → group graph mein `group[b] → group[i]`.
3. Dono graphs pe Kahn. Kisi mein bhi cycle (order ka size kam) → empty array.
4. Item topo order ko group-wise buckets mein daalo — order preserve hota hai, toh group ke andar ki dependencies satisfied.
5. Group topo order mein buckets concatenate karo. Group ke beech ki dependencies group order se, andar ki item order se — dono satisfied, aur ek group ke items contiguous.

Duplicate group edges harmless hain: edge aur indegree dono utni hi baar count hote hain.

Time: O(n + m + E). Space: O(n + m + E).

```java
class Solution {
    public int[] sortItems(int n, int m, int[] group, List<List<Integer>> beforeItems) {
        for (int i = 0; i < n; i++) if (group[i] == -1) group[i] = m++;   // a lone item gets its own group
        List<List<Integer>> itemAdj = new ArrayList<>(), groupAdj = new ArrayList<>();
        for (int i = 0; i < n; i++) itemAdj.add(new ArrayList<>());
        for (int g = 0; g < m; g++) groupAdj.add(new ArrayList<>());
        int[] itemIn = new int[n], groupIn = new int[m];
        for (int i = 0; i < n; i++) {
            for (int b : beforeItems.get(i)) {
                itemAdj.get(b).add(i);
                itemIn[i]++;
                if (group[b] != group[i]) {                 // cross-group dependency
                    groupAdj.get(group[b]).add(group[i]);
                    groupIn[group[i]]++;
                }
            }
        }
        List<Integer> itemOrder = topo(itemAdj, itemIn), groupOrder = topo(groupAdj, groupIn);
        if (itemOrder == null || groupOrder == null) return new int[0];   // a cycle somewhere
        List<List<Integer>> buckets = new ArrayList<>();
        for (int g = 0; g < m; g++) buckets.add(new ArrayList<>());
        for (int item : itemOrder) buckets.get(group[item]).add(item);     // keeps item order inside a group
        int[] res = new int[n];
        int k = 0;
        for (int g : groupOrder) {
            for (int item : buckets.get(g)) res[k++] = item;
        }
        return res;
    }

    // Kahn's algorithm; returns null if the graph has a cycle.
    private List<Integer> topo(List<List<Integer>> adj, int[] indeg) {
        Deque<Integer> queue = new ArrayDeque<>();
        for (int i = 0; i < indeg.length; i++) if (indeg[i] == 0) queue.offer(i);
        List<Integer> order = new ArrayList<>();
        while (!queue.isEmpty()) {
            int u = queue.poll();
            order.add(u);
            for (int v : adj.get(u)) if (--indeg[v] == 0) queue.offer(v);
        }
        return order.size() == indeg.length ? order : null;
    }
}
```
:::

::: practice similar-string-groups
@hint
"Similar" khud transitive nahi hai, par groups exactly connected components hain. n aur string length dono chhote hain — har pair check karna afford kar sakte ho.
@approach
Union-Find over string indices, O(n²) pair checks.

1. Saare strings ek doosre ke anagrams hain. Toh do strings similar ⇔ mismatched positions **0 ya exactly 2**. (2 mismatch + same letters → `a[i] = b[j]` aur `a[j] = b[i]`, ek swap fix kar deta hai.)
2. `groups = n`. Har pair `(i, j)`: pehle `find(i) == find(j)` → skip (sasta check pehle). Warna `similar` → `union`, `groups--`.
3. `similar` mein 2 se zyada mismatch hote hi early exit.
4. Answer `groups`.

Time: O(n² · L) (n, L ≤ 300). Space: O(n).

```java
class Solution {
    private int[] parent, rank;

    public int numSimilarGroups(String[] strs) {
        int n = strs.length, groups = n;
        parent = new int[n];
        rank = new int[n];
        for (int i = 0; i < n; i++) parent[i] = i;
        for (int i = 0; i < n; i++) {
            for (int j = i + 1; j < n; j++) {
                if (find(i) != find(j) && similar(strs[i], strs[j])) {   // cheap check first
                    union(i, j);
                    groups--;
                }
            }
        }
        return groups;
    }

    // Anagrams are similar iff they differ in 0 or exactly 2 positions.
    private boolean similar(String a, String b) {
        int diff = 0;
        for (int k = 0; k < a.length(); k++) {
            if (a.charAt(k) != b.charAt(k) && ++diff > 2) return false;
        }
        return diff == 0 || diff == 2;
    }

    private int find(int x) {
        if (parent[x] != x) parent[x] = find(parent[x]);
        return parent[x];
    }

    private void union(int a, int b) {
        int ra = find(a), rb = find(b);
        if (rank[ra] < rank[rb]) { int t = ra; ra = rb; rb = t; }
        parent[rb] = ra;
        if (rank[ra] == rank[rb]) rank[ra]++;
    }
}
```
:::

::: practice remove-max-number-of-edges-to-keep-graph-fully-traversable
@hint
Type 3 edge Alice aur Bob dono ke kaam aata hai, toh greedy socho: use sabse pehle lo. Phir har ek ke liye alag Union-Find. Jo edge kisi ke liye naya union nahi karta, woh hataya ja sakta hai.
@approach
Greedy + two Union-Finds (Kruskal jaisi soch, bina weights ke).

1. Do DSUs: `alice`, `bob` (nodes 1..n).
2. Pehle saare type 3: dono DSUs mein union. Kisi ek mein bhi naya union hua → `used++`.
3. Phir type 1 → sirf `alice`; type 2 → sirf `bob`. Successful union → `used++`.
4. Kisi ka bhi `components != 1` → `−1`. Warna `edges.length − used`.

Kyun type 3 pehle: ek type-3 edge ek saath Alice ka bhi ek component kam karta hai aur Bob ka bhi. Usi kaam ke liye type-specific edges do lagte. Exchange argument se type 3 ko priority dena kabhi nuksaan nahi karta.

Time: O(E · α(n)). Space: O(n).

```java
class Solution {
    public int maxNumEdgesToRemove(int n, int[][] edges) {
        DSU alice = new DSU(n), bob = new DSU(n);
        int used = 0;
        for (int[] e : edges) {
            if (e[0] != 3) continue;                        // shared edges first
            boolean a = alice.union(e[1], e[2]);
            boolean b = bob.union(e[1], e[2]);
            if (a || b) used++;
        }
        for (int[] e : edges) {
            if (e[0] == 1 && alice.union(e[1], e[2])) used++;
            else if (e[0] == 2 && bob.union(e[1], e[2])) used++;
        }
        if (alice.components != 1 || bob.components != 1) return -1;
        return edges.length - used;
    }

    private static class DSU {
        final int[] parent, rank;
        int components;

        DSU(int n) {
            parent = new int[n + 1];                        // nodes are 1..n
            rank = new int[n + 1];
            for (int i = 0; i <= n; i++) parent[i] = i;
            components = n;
        }

        int find(int x) {
            if (parent[x] != x) parent[x] = find(parent[x]);
            return parent[x];
        }

        boolean union(int a, int b) {
            int ra = find(a), rb = find(b);
            if (ra == rb) return false;
            if (rank[ra] < rank[rb]) { int t = ra; ra = rb; rb = t; }
            parent[rb] = ra;
            if (rank[ra] == rank[rb]) rank[ra]++;
            components--;
            return true;
        }
    }
}
```
:::

::: practice find-critical-and-pseudo-critical-edges-in-minimum-spanning-tree
@hint
Pehle normal Kruskal se MST ka weight nikaalo. Ab har edge pe do experiment: (a) is edge ke bina MST banao, (b) is edge ko zabardasti pehle daal ke MST banao. Weights compare karo.
@approach
Kruskal with exclude / include (E ≤ 200, toh har edge pe poora Kruskal affordable).

1. Edges ke indices ko weight se sort karo (original index answer mein chahiye, isliye edges khud sort mat karo).
2. `base = mst(skip = −1, force = −1)`.
3. Har edge `i`:
   - `mst(skip = i) > base` (ya graph disconnect ho gaya → `MAX_VALUE`) → **critical**: iske bina MST mehenga.
   - Warna `mst(force = i) == base` → **pseudo-critical**: kisi MST mein aa sakta hai, par zaroori nahi.
   - Dono nahi → kisi MST mein nahi aa sakta.
4. `mst(skip, force)`: fresh DSU; force edge pehle union + weight; phir sorted order mein Kruskal, `skip` ko chhod ke. `n − 1` edges na jude toh `MAX_VALUE`.

Time: O(E log E + E² · α(n)). Space: O(n + E).

```java
class Solution {
    public List<List<Integer>> findCriticalAndPseudoCriticalEdges(int n, int[][] edges) {
        int m = edges.length;
        Integer[] order = new Integer[m];
        for (int i = 0; i < m; i++) order[i] = i;
        Arrays.sort(order, (a, b) -> Integer.compare(edges[a][2], edges[b][2]));   // sort indices, keep ids
        int base = mst(n, edges, order, -1, -1);
        List<Integer> critical = new ArrayList<>(), pseudo = new ArrayList<>();
        for (int i = 0; i < m; i++) {
            if (mst(n, edges, order, i, -1) > base) critical.add(i);          // MST gets worse without it
            else if (mst(n, edges, order, -1, i) == base) pseudo.add(i);      // some MST can contain it
        }
        return List.of(critical, pseudo);
    }

    // Kruskal that ignores edge `skip` and takes edge `force` first. MAX_VALUE if the graph stays disconnected.
    private int mst(int n, int[][] edges, Integer[] order, int skip, int force) {
        int[] parent = new int[n];
        for (int i = 0; i < n; i++) parent[i] = i;
        int weight = 0, joined = 0;
        if (force != -1) {
            union(parent, edges[force][0], edges[force][1]);
            weight += edges[force][2];
            joined++;
        }
        for (int idx : order) {
            if (idx == skip) continue;
            int[] e = edges[idx];
            if (union(parent, e[0], e[1])) {
                weight += e[2];
                joined++;
            }
        }
        return joined == n - 1 ? weight : Integer.MAX_VALUE;
    }

    private int find(int[] parent, int x) {
        if (parent[x] != x) parent[x] = find(parent, parent[x]);   // n <= 100: compression alone is enough
        return parent[x];
    }

    private boolean union(int[] parent, int a, int b) {
        int ra = find(parent, a), rb = find(parent, b);
        if (ra == rb) return false;
        parent[ra] = rb;
        return true;
    }
}
```
:::

::: practice find-all-people-with-secret
@hint
Meetings ko time ke order mein process karo. Ek hi time ki meetings mein secret chain ki tarah phail sakta hai — par jo log us time pe secret wale group se nahi jud paaye, unke aapas ke links agle time tak nahi bachne chahiye.
@approach
Union-Find by time, with reset.

1. `union(0, firstPerson)`. Meetings ko time se sort karo.
2. Same time ka ek batch lo. Pehle batch ki **saari** meetings union karo — isse same-time chain (A→B→C) apne aap pakdi jaati hai.
3. Batch ke baad har participant `p`: `find(p) != find(0)` → `parent[p] = p` (reset). Is time pe inhe secret nahi mila, toh inke aapas ke links bhool jao — warna baad mein inmein se kisi ek ko secret milte hi baaki galti se secret wale ban jaayenge.
4. Reset safe kyun hai: invariant — har batch se pehle, 0 ke set ke bahar har insaan akela (singleton) hai. Toh batch ke baad jo set 0 se nahi juda, woh sirf isi batch ke participants ka bana hai; un sabko reset karne se singletons wapas.
5. End mein jinka `find(p) == find(0)`, woh answer.

Time: O(M log M + (M + n) · α(n)). Space: O(n).

```java
class Solution {
    private int[] parent, rank;

    public List<Integer> findAllPeople(int n, int[][] meetings, int firstPerson) {
        parent = new int[n];
        rank = new int[n];
        for (int i = 0; i < n; i++) parent[i] = i;
        union(0, firstPerson);
        Arrays.sort(meetings, (a, b) -> Integer.compare(a[2], b[2]));
        int i = 0;
        while (i < meetings.length) {
            int j = i;
            while (j < meetings.length && meetings[j][2] == meetings[i][2]) {   // one time batch
                union(meetings[j][0], meetings[j][1]);
                j++;
            }
            for (int k = i; k < j; k++) {                   // undo links that did not reach the secret
                resetIfNoSecret(meetings[k][0]);
                resetIfNoSecret(meetings[k][1]);
            }
            i = j;
        }
        List<Integer> res = new ArrayList<>();
        for (int p = 0; p < n; p++) if (find(p) == find(0)) res.add(p);
        return res;
    }

    private void resetIfNoSecret(int p) {
        if (find(p) != find(0)) {
            parent[p] = p;
            rank[p] = 0;
        }
    }

    private int find(int x) {
        if (parent[x] != x) parent[x] = find(parent[x]);
        return parent[x];
    }

    private void union(int a, int b) {
        int ra = find(a), rb = find(b);
        if (ra == rb) return;
        if (rank[ra] < rank[rb]) { int t = ra; ra = rb; rb = t; }
        parent[rb] = ra;
        if (rank[ra] == rank[rb]) rank[ra]++;
    }
}
```
:::
