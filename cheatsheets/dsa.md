# DSA: Big-O + pattern recognition cheat sheet

> Interview se pehle 10 minute ka revision: pehle constraints dekho (n kitna bada hai), phir keywords pakdo, phir template likho. Constraints + keywords = pattern.

## 1. Input size → target complexity

Thumb rule: Java mein ~10^8 simple operations ≈ 1 second. `n` dekhte hi pata chal jaata hai kaunsa approach chalega.

| Max n | Target | Usually means |
|---|---|---|
| ≤ 10–12 | O(n!) or O(n · n!) | permutations, brute-force backtracking |
| ≤ 20–25 | O(2^n · n) | subsets, bitmask DP, meet-in-the-middle (n ≤ 40) |
| ≤ 100 | O(n^4) | 4 nested loops, small DP |
| ≤ 500 | O(n^3) | Floyd-Warshall, interval DP |
| ≤ 10^4 | O(n^2) | 2D DP, all pairs, nested loops |
| ≤ 10^5 – 10^6 | O(n log n) | sorting, heap, binary search, TreeMap, segment tree |
| ≤ 10^7 – 10^8 | O(n) | two pointers, sliding window, prefix sum, hashing |
| ≤ 10^12 | O(√n) | divisors, primality check |
| ≤ 10^18 | O(log n) or O(1) | binary search on value, fast power, math formula |

## 2. Data structures (Java)

| Structure | Access / peek | Search | Insert | Delete | Remember |
|---|---|---|---|---|---|
| `int[]` array | O(1) | O(n), O(log n) if sorted | O(n) | O(n) | fixed size |
| `ArrayList` | get(i) O(1) | contains O(n) | add at end O(1) amortized, add(i, x) O(n) | remove(i) O(n), last O(1) | grows 1.5x |
| `LinkedList` | get(i) O(n) | O(n) | addFirst/addLast O(1) | removeFirst/Last O(1) | use ArrayDeque instead |
| `ArrayDeque` (stack/queue) | peekFirst/Last O(1) | O(n) | offerFirst/Last O(1) amortized | pollFirst/Last O(1) | no nulls |
| `HashMap` / `HashSet` | — | O(1) avg | O(1) avg | O(1) avg | worst O(n); Java 8+ treeifies big bins → O(log n) for Comparable keys |
| `LinkedHashMap` | — | O(1) | O(1) | O(1) | insertion/access order → LRU |
| `TreeMap` / `TreeSet` | first/last O(log n) | O(log n) | O(log n) | O(log n) | floor/ceiling/higher/lower O(log n) |
| `PriorityQueue` (binary heap) | peek O(1) | contains O(n) | offer O(log n) | poll O(log n), remove(x) O(n) | build from collection O(n) |
| Trie | — | O(L) | O(L) | O(L) | L = word length |
| Union-Find | — | find ≈ O(α(n)) | union ≈ O(α(n)) | — | α(n) ≤ 4 in practice |
| Segment tree / Fenwick | — | range query O(log n) | point update O(log n) | — | build O(n) |

## 3. Algorithms

| Algorithm | Time | Extra space | Note |
|---|---|---|---|
| Bubble / Selection / Insertion sort | O(n^2) | O(1) | insertion is O(n) on nearly sorted data; insertion & bubble are stable |
| Merge sort | O(n log n) | O(n) | stable, good for linked lists |
| Quick sort | O(n log n) avg, O(n^2) worst | O(log n) stack | not stable, random pivot |
| Heap sort | O(n log n) | O(1) | not stable |
| Counting / Radix sort | O(n + k) / O(d · (n + b)) | O(n + k) | small integer range |
| `Arrays.sort(int[])` | O(n log n) | — | Dual-Pivot Quicksort, not stable |
| `Arrays.sort(Object[])`, `Collections.sort` | O(n log n) | O(n) | TimSort, stable |
| Quickselect (k-th element) | O(n) avg, O(n^2) worst | O(1) | |
| Binary search | O(log n) | O(1) | |
| BFS / DFS | O(V + E) | O(V) | grid: O(R · C) |
| Topological sort (Kahn / DFS) | O(V + E) | O(V) | DAG only |
| Dijkstra (binary heap) | O((V + E) log V) | O(V + E) | no negative edges |
| Bellman-Ford | O(V · E) | O(V) | negative edges, detects negative cycle |
| Floyd-Warshall | O(V^3) | O(V^2) | all pairs |
| Union-Find (path compression + rank) | O(α(n)) amortized per op | O(n) | practically O(1) |
| Kruskal / Prim (heap) | O(E log E) / O(E log V) | O(V + E) | MST |
| KMP | O(n + m) | O(m) | LPS (failure) array |
| Rabin-Karp | O(n + m) avg, O(n · m) worst | O(1) | rolling hash |
| Subsets / Permutations | O(n · 2^n) / O(n · n!) | O(n) stack | |

::: tip
Recursion ka space bhi count hota hai: DFS/backtracking ka stack O(depth). Tree ke liye O(h), skewed tree mein O(n).
:::

## 4. If you see X → think Y

Question padhte waqt in signals pe dhyan do. Ek signal mila toh pattern almost fix.

| If you see... | Think | Example / note |
|---|---|---|
| Sorted array + pair / triplet with target sum | Two pointers (left, right) | 3Sum: sort, fix one, two-pointer the rest |
| Unsorted array + pair with given sum / complement | HashMap value → index | Two Sum |
| Contiguous subarray / substring + longest / shortest / max | Sliding window (variable) | sum-type works only with non-negative numbers |
| Window of fixed size k | Fixed sliding window | add right, remove left |
| Subarray sum = k, negatives allowed | Prefix sum + HashMap (prefix → count) | sliding window fails with negatives |
| Many range-sum queries, no updates | Prefix sum array | O(1) per query |
| Range queries + point updates | Fenwick / Segment tree | O(log n) each |
| Many range increments, read at the end | Difference array | +x at l, −x at r+1 |
| Sorted data, "find position", O(log n) asked | Binary search | lower / upper bound |
| Rotated sorted array | Binary search, pick the sorted half | |
| "Minimum of maximum" / "minimum speed/capacity/days so that..." | Binary search on answer + greedy check | Koko, ship packages, split array |
| k-th largest / smallest, top k | Heap of size k | top k largest → min-heap; or quickselect |
| Top k most similar vectors (embeddings) | Normalise once (cosine = dot product) + min-heap of size k, tie → smaller id | O(n·d + n log k); DSA 14 classic |
| Merge k sorted lists / arrays | Min-heap of heads | O(N log k) |
| Median of a stream | Two heaps (max-heap low, min-heap high) | |
| Next greater / smaller, stock span, histogram | Monotonic stack | each index pushed/popped once |
| Sliding window max / min | Monotonic deque | O(n) |
| Brackets, nesting, undo, evaluate expression | Stack | |
| Linked list cycle / middle / k-th from end | Fast & slow pointers | Floyd |
| Reverse a list (or part) in place | prev / cur / next pointers | |
| Values in range 1..n, missing / duplicate, O(1) space | Cyclic sort or index marking | or Floyd on index graph |
| Overlapping intervals, merge, insert | Sort by start, then sweep | |
| Min rooms / platforms / max overlap | Sort + min-heap of end times, or sweep line (+1/−1) | |
| Tree height / diameter / path sum | DFS post-order, return info from children | |
| Level order, right view, min depth | BFS with queue, process level size | |
| BST: k-th smallest, validate, sorted output | Inorder traversal; (min, max) bounds | |
| Lowest common ancestor | Recursive DFS; in BST compare values | |
| Grid islands / regions / flood fill | DFS or BFS, mark visited | |
| Shortest path, unweighted graph or grid | BFS | |
| Shortest path, edge weights 0 or 1 | 0-1 BFS with deque | |
| Shortest path, non-negative weights | Dijkstra | |
| Negative weights / at most k edges | Bellman-Ford (k rounds) | Cheapest Flights Within K Stops |
| Spread from many sources at once | Multi-source BFS | rotting oranges, 01 matrix |
| Prerequisites, build order, cycle in directed graph | Topological sort (Kahn) | |
| "Are they connected?", components, redundant edge | Union-Find | |
| Connect all points with min cost | MST: Kruskal + DSU, or Prim | |
| All subsets / permutations / combinations / "generate all" | Backtracking (choose → explore → un-choose) | |
| n ≤ 20 + choose a subset | Bitmask (brute force or DP) | |
| Count ways / min cost / max profit + choices + repeat states | DP | memo first, then table |
| Two strings: LCS, edit distance, interleaving | 2D DP on prefixes `dp[i][j]` | |
| Pick items under capacity / target sum | 0/1 knapsack (unbounded: coin change) | |
| Longest increasing subsequence | DP O(n^2) or binary search O(n log n) | |
| Answer depends on where you split a range | Interval DP `dp[l][r]` | burst balloons |
| Stock buy/sell with cooldown / fee / k transactions | State-machine DP | |
| Local best choice provably works | Greedy (sort first; exchange argument) | jump game, activity selection |
| Prefix search, autocomplete, word dictionary | Trie | |
| "Appears once, others twice", XOR, subsets as bits | Bit manipulation (`a ^ a = 0`) | |
| Find pattern in text fast | KMP or Rabin-Karp | |
| Anagram / frequency match | `int[26]` count or HashMap | |
| Near-duplicate documents among many | Shingles → MinHash signatures → LSH bands → verify exact Jaccard | avoids O(n^2) pairs; DSA 02 classic |
| Palindromic substrings | Expand around center | O(n^2), O(1) space |
| Repeatedly merge the most frequent adjacent pair (BPE) | Pair counts kept across rounds + pair → words index + lazy max-heap | tokenizer training; DSA 06 classic |
| O(1) get + put with eviction order | HashMap + doubly linked list | LRU cache |
| Rate limit by cost (tokens), not by count | Token bucket with lazy refill; reserve estimate, then refund (capped) or charge | LLM quotas; DSA 27 classic |
| "Return answer modulo 10^9 + 7" | Counting DP / combinatorics, mod at every step | use `long` |
| Matrix sorted by rows and columns | Staircase search from top-right | O(m + n) |

## 5. Java templates

### Binary search: lower bound

```java
// first index i with a[i] >= target (returns a.length if none)
int lowerBound(int[] a, int target) {
    int lo = 0, hi = a.length;              // search space [lo, hi)
    while (lo < hi) {
        int mid = lo + (hi - lo) / 2;       // no int overflow
        if (a[mid] < target) lo = mid + 1;
        else hi = mid;
    }
    return lo;                              // upper bound: use a[mid] <= target
}
```

### Binary search on answer

```java
// smallest x in [lo, hi] with ok(x) true; ok must be monotonic: false...false true...true
int minFeasible(int lo, int hi, IntPredicate ok) {
    while (lo < hi) {
        int mid = lo + (hi - lo) / 2;
        if (ok.test(mid)) hi = mid;         // feasible, try smaller
        else lo = mid + 1;
    }
    return lo;
}
// Koko: minFeasible(1, maxPile, k -> hoursAt(k) <= h)
```

### Sliding window (variable size)

```java
// longest substring without repeating characters
int longestUnique(String s) {
    Map<Character, Integer> count = new HashMap<>();
    int best = 0;
    for (int l = 0, r = 0; r < s.length(); r++) {
        char c = s.charAt(r);
        count.merge(c, 1, Integer::sum);                 // 1. expand with s[r]
        while (count.get(c) > 1) {                       // 2. shrink while invalid
            count.merge(s.charAt(l), -1, Integer::sum);
            l++;
        }
        best = Math.max(best, r - l + 1);                // 3. window valid: update
    }
    return best;
}
```

### Monotonic stack

```java
// next greater element to the right, -1 if none
int[] nextGreater(int[] a) {
    int[] res = new int[a.length];
    Arrays.fill(res, -1);
    Deque<Integer> st = new ArrayDeque<>();              // indices; values decreasing
    for (int i = 0; i < a.length; i++) {
        while (!st.isEmpty() && a[st.peek()] < a[i]) res[st.pop()] = a[i];
        st.push(i);
    }
    return res;
}
```

### BFS on a grid

```java
// steps from (sr, sc) to every cell; '#' is a wall; -1 means unreachable
int[][] bfs(char[][] g, int sr, int sc) {
    int m = g.length, n = g[0].length;
    int[][] dist = new int[m][n];
    for (int[] row : dist) Arrays.fill(row, -1);
    int[][] dirs = {{1, 0}, {-1, 0}, {0, 1}, {0, -1}};
    Deque<int[]> q = new ArrayDeque<>();
    q.offer(new int[]{sr, sc});
    dist[sr][sc] = 0;                                    // mark visited when ENQUEUED
    while (!q.isEmpty()) {
        int[] cur = q.poll();
        for (int[] d : dirs) {
            int r = cur[0] + d[0], c = cur[1] + d[1];
            if (r < 0 || c < 0 || r >= m || c >= n || g[r][c] == '#' || dist[r][c] != -1) continue;
            dist[r][c] = dist[cur[0]][cur[1]] + 1;
            q.offer(new int[]{r, c});
        }
    }
    return dist;
}
```

### DFS (graph, connected components)

```java
int countComponents(int n, List<List<Integer>> adj) {
    boolean[] seen = new boolean[n];
    int comps = 0;
    for (int i = 0; i < n; i++) if (!seen[i]) { comps++; dfs(i, adj, seen); }
    return comps;
}
void dfs(int u, List<List<Integer>> adj, boolean[] seen) {
    seen[u] = true;
    for (int v : adj.get(u)) if (!seen[v]) dfs(v, adj, seen);
}
```

### Union-Find (path compression + union by rank)

```java
class DSU {
    int[] parent, rank;
    int components;
    DSU(int n) {
        parent = new int[n]; rank = new int[n]; components = n;
        for (int i = 0; i < n; i++) parent[i] = i;
    }
    int find(int x) {
        if (parent[x] != x) parent[x] = find(parent[x]);    // path compression
        return parent[x];
    }
    boolean union(int a, int b) {                           // false if already connected
        int ra = find(a), rb = find(b);
        if (ra == rb) return false;
        if (rank[ra] < rank[rb]) { int t = ra; ra = rb; rb = t; }
        parent[rb] = ra;                                    // attach shorter tree under taller
        if (rank[ra] == rank[rb]) rank[ra]++;
        components--;
        return true;
    }
}
```

### Topological sort (Kahn's BFS)

```java
// edges[i] = {from, to}; returns an order, or an empty array if there is a cycle
int[] topoSort(int n, int[][] edges) {
    List<List<Integer>> adj = new ArrayList<>();
    for (int i = 0; i < n; i++) adj.add(new ArrayList<>());
    int[] indeg = new int[n];
    for (int[] e : edges) { adj.get(e[0]).add(e[1]); indeg[e[1]]++; }
    Deque<Integer> q = new ArrayDeque<>();
    for (int i = 0; i < n; i++) if (indeg[i] == 0) q.offer(i);
    int[] order = new int[n];
    int k = 0;
    while (!q.isEmpty()) {
        int u = q.poll();
        order[k++] = u;
        for (int v : adj.get(u)) if (--indeg[v] == 0) q.offer(v);
    }
    return k == n ? order : new int[0];                  // k < n means a cycle
}
```

### Dijkstra

```java
// adj.get(u) = list of {v, weight}; Long.MAX_VALUE = unreachable
long[] dijkstra(int n, List<List<int[]>> adj, int src) {
    long[] dist = new long[n];
    Arrays.fill(dist, Long.MAX_VALUE);
    dist[src] = 0;
    PriorityQueue<long[]> pq = new PriorityQueue<>(Comparator.comparingLong(x -> x[0]));
    pq.offer(new long[]{0, src});
    while (!pq.isEmpty()) {
        long[] top = pq.poll();
        int u = (int) top[1];
        if (top[0] > dist[u]) continue;                  // stale entry, skip
        for (int[] e : adj.get(u)) {
            long nd = dist[u] + e[1];
            if (nd < dist[e[0]]) { dist[e[0]] = nd; pq.offer(new long[]{nd, e[0]}); }
        }
    }
    return dist;
}
```

### Backtracking (subsets; same skeleton for combinations / permutations)

```java
List<List<Integer>> subsets(int[] nums) {
    List<List<Integer>> res = new ArrayList<>();
    backtrack(nums, 0, new ArrayList<>(), res);
    return res;
}
void backtrack(int[] nums, int start, List<Integer> path, List<List<Integer>> res) {
    res.add(new ArrayList<>(path));                      // copy! path keeps changing
    for (int i = start; i < nums.length; i++) {
        path.add(nums[i]);                               // choose
        backtrack(nums, i + 1, path, res);               // explore
        path.remove(path.size() - 1);                    // un-choose
    }
}
```

### DP: 1D memo (+ bottom-up)

```java
// House Robber: best(i) = max(skip i, take i + best(i - 2))
Integer[] memo;
int rob(int[] a) {
    memo = new Integer[a.length];
    return best(a, a.length - 1);
}
int best(int[] a, int i) {
    if (i < 0) return 0;
    if (memo[i] != null) return memo[i];
    return memo[i] = Math.max(best(a, i - 1), a[i] + best(a, i - 2));
}
int robBottomUp(int[] a) {                               // same recurrence, O(1) space
    int prev2 = 0, prev1 = 0;
    for (int x : a) { int cur = Math.max(prev1, prev2 + x); prev2 = prev1; prev1 = cur; }
    return prev1;
}
```

### DP: 2D memo (strings)

```java
// LCS: go(i, j) = answer for suffixes s[i..] and t[j..]
int[][] memo2;
int lcs(String s, String t) {
    memo2 = new int[s.length()][t.length()];
    for (int[] row : memo2) Arrays.fill(row, -1);        // -1 = not computed
    return go(s, t, 0, 0);
}
int go(String s, String t, int i, int j) {
    if (i == s.length() || j == t.length()) return 0;
    if (memo2[i][j] != -1) return memo2[i][j];
    int res = s.charAt(i) == t.charAt(j)
            ? 1 + go(s, t, i + 1, j + 1)
            : Math.max(go(s, t, i + 1, j), go(s, t, i, j + 1));
    return memo2[i][j] = res;
}
```

DP recipe (har baar yahi 5 steps): **state** (dp[i] ka matlab kya hai) → **recurrence** (choices) → **base case** → **order** (kis direction mein fill karna hai) → **answer** kahan hai.

## 6. Java gotchas in DSA rounds

- `mid = lo + (hi - lo) / 2` likho, `(lo + hi) / 2` overflow kar sakta hai.
- Comparator mein `(a, b) -> a - b` overflow karta hai bade/negative numbers pe → `Integer.compare(a, b)`.
- `Integer` objects ko `==` se compare mat karo (sirf −128..127 cached hain) → `.equals()` ya unbox karo.
- `List<Integer>` pe `list.remove(1)` index hata deta hai; value hatani ho toh `list.remove(Integer.valueOf(1))`.
- Sum/product bada ho sakta hai → `long`; modulo questions mein har step pe `% MOD`.
- Deep recursion (10^5 levels) pe StackOverflowError aa sakta hai → iterative BFS/DFS ya explicit stack.
- Strings: loop mein `+=` O(n^2) ho jaata hai → `StringBuilder`.
- `Stack` class legacy hai → `Deque<Integer> st = new ArrayDeque<>()` use karo.
