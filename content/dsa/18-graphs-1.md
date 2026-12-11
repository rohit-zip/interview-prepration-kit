# Graphs I: BFS/DFS & Grids

Ab tak ke structures mein raasta fixed tha: array mein left se right, linked list mein `next`, tree mein parent se bachche. Graph mein ye sab chhoot jaata hai. Koi bhi node kisi bhi node se juda ho sakta hai, ek jagah pahunchne ke kai raaste ho sakte hain, aur raaste ghoom ke wapas wahin aa sakte hain (cycle). Isliye graph ka pehla rule hai: **har node yaad rakho ki woh dekha ja chuka hai (visited), warna gol gol ghoomte rahoge.**

Achhi khabar: tum graph traversal pehle hi kar chuke ho. [Binary Trees](#/topic/dsa-12) ka level order ek BFS tha, preorder ek DFS tha, aur "parent map + BFS + visited" wala section seedha graph BFS hi tha. [Backtracking](#/topic/dsa-17) ka Word Search grid DFS tha. Is topic mein wahi do traversals, BFS aur DFS, poore graphs pe lagenge. 35 questions asal mein in shapes mein aate hain:

1. **Connected components / flood fill**: "kitne islands", "is pixel se jude saare pixels rang do".
2. **Shortest path (unweighted)**: "minimum steps / moves" → BFS levels.
3. **Multi-source BFS**: kai jagah se ek saath failna (sade hue santre, har cell se nearest 0).
4. **Border-first / reverse search**: "kaunse cells border tak pahunch sakte hain" → border se ulta chalo.
5. **State-space BFS**: nodes cells nahi, "states" hain (lock ke combinations, words).
6. **Graph properties**: cycle hai ya nahi, do groups mein baant sakte ho ya nahi (bipartite), deep copy (clone).

Question padhte hi khud se poochho: **"Nodes kya hain, edges kya hain, aur mujhse kya maanga hai: minimum steps (BFS), ya bas kaun kahan tak pahunchta hai (DFS ya BFS)?"** Graph kabhi seedha `edges` array mein milta hai, kabhi grid mein chhupa hota hai, aur kabhi sirf ek rule mein ("ek letter badlo").

## Graph kya hai: vertices, edges aur thodi vocabulary

Graph = **vertices** (nodes) + **edges** (do nodes ke beech connection). Inki ginti ko V aur E bolte hain.

```text
  0 ----- 1          4          6
  |       |          |
  3 ----- 2          5
```

V = 7, E = 5. Isi ek picture se saari vocabulary:

- **Undirected vs directed.** Upar ke edges dono taraf chalte hain (dosti: A, B ka dost hai toh B bhi A ka). Directed edge `u → v` sirf ek taraf chalta hai (Instagram follow, course prerequisite).
- **Weighted vs unweighted.** Edge pe cost ho (km, minutes) toh weighted. Is topic mein har edge = 1 step; weights [Graphs II](#/topic/dsa-19) mein aayenge.
- **Degree.** Node pe kitne edges hain. Directed mein do alag: **in-degree** (andar aane wale) aur **out-degree** (bahar jaane wale).
- **Path aur cycle.** 0 → 1 → 2 → 3 → 0 ek cycle hai: jahan se shuru, wahin khatam.
- **Connected component.** Nodes ka sabse bada group jismein har node har doosre tak pahunch sake. Upar teen components hain: `{0,1,2,3}`, `{4,5}`, `{6}`. Akela node bhi ek component hai.
- **Sparse vs dense.** Undirected graph mein max V(V−1)/2 edges ho sakte hain. Real graphs (roads, social network) mein E aam taur pe V ke order ka hota hai: **sparse**. E ≈ V² ho toh **dense**.

**Tree bhi graph hai**: connected, koi cycle nahi, exactly V − 1 edges. Tree mein har node tak exactly ek raasta hota hai, isliye wahan `visited` ki zaroorat nahi padi (bas `left`/`right` pe chalte the, parent pe wapas kabhi nahi). Graph mein ek node tak kai raaste hain aur cycles hain, toh `visited` ke bina wahi node baar baar process hoga, ya loop kabhi khatam hi nahi hoga.

## Graph ko memory mein kaise rakhein

Teen tareeke hain, aur interview mein almost hamesha pehla:

| | Adjacency list | Adjacency matrix | Edge list |
|---|---|---|---|
| Kya hai | `adj[u]` = u ke padosiyon ki list | `m[u][v] = 1` agar edge hai | `{u, v}` pairs ki list |
| Space | O(V + E) | O(V²) | O(E) |
| "u–v edge hai?" | O(deg u) | O(1) | O(E) |
| u ke saare padosi | O(deg u) | O(V), poori row scan | O(E) |
| Kab | Default | Chhota ya dense graph, ya input hi matrix ho | Input ka format; Kruskal / Bellman-Ford ([Graphs II](#/topic/dsa-19)) |

Matrix ka nuksaan sparse graph pe dikhta hai: V = 10^5 pe 10^10 cells, jo memory mein aayenge hi nahi, chahe edges sirf 2 × 10^5 hon. Aur traversal mein har node ki poori row scan hoti hai, toh BFS O(V²) ban jaata hai.

### LeetCode ke input se adjacency list banana

LeetCode aam taur pe `n` (nodes `0..n-1`) aur `int[][] edges` deta hai. Pehla kaam: list banao.

```java
class GraphBuilder {
    // n nodes labelled 0..n-1, edges[i] = {u, v}, undirected.
    List<List<Integer>> build(int n, int[][] edges) {
        List<List<Integer>> adj = new ArrayList<>();
        for (int i = 0; i < n; i++) adj.add(new ArrayList<>());   // every node gets a list, even isolated ones
        for (int[] e : edges) {
            adj.get(e[0]).add(e[1]);
            adj.get(e[1]).add(e[0]);                           // undirected: store both directions
        }
        return adj;
    }

    // Labels are strings (or huge / sparse ids): use a map instead of indices.
    Map<String, List<String>> build(List<List<String>> pairs) {
        Map<String, List<String>> adj = new HashMap<>();
        for (List<String> p : pairs) {
            adj.computeIfAbsent(p.get(0), k -> new ArrayList<>()).add(p.get(1));
            adj.computeIfAbsent(p.get(1), k -> new ArrayList<>()).add(p.get(0));
        }
        return adj;
    }
}
```

Teen variations yaad rakho:

- **Directed** edge `u → v`: sirf `adj.get(u).add(v)`. Ulta bhi daal diya toh graph hi badal gaya.
- **Weighted**: `List<List<int[]>>`, har entry `{v, w}`. Dijkstra ke saath [Graphs II](#/topic/dsa-19) mein.
- **Input pehle se adjacency hai**: kabhi `int[][] graph` milta hai jahan `graph[i]` hi i ke padosi hain, kabhi `List<List<Integer>> rooms`, kabhi `int[][] isConnected` matrix. Dobara banane ki zaroorat nahi, bas format dhyaan se padho: list hai ya matrix, 0-indexed hai ya 1-indexed.

::: warn
`List<Integer>[] adj = new ArrayList[n];` bhi chalta hai (unchecked warning ke saath). Lekin har index pe `new ArrayList<>()` daalna mat bhoolna, warna `adj[u].add(v)` pe `NullPointerException`. `List<List<Integer>>` saaf hai, interview mein wahi likho.
:::

## Grid = chhupa hua graph

Bahut saare graph questions mein koi `edges` array nahi hota, ek 2D grid hota hai. Har **cell ek node** hai, aur uske upar/neeche/left/right wale cells uske **padosi** (edges). Graph banane ki zaroorat nahi: padosi formula se nikal lo.

```java
class GridBasics {
    static final int[][] DIRS = {{1, 0}, {-1, 0}, {0, 1}, {0, -1}};          // down, up, right, left
    static final int[][] DIRS8 = {{1, 0}, {-1, 0}, {0, 1}, {0, -1},
                                  {1, 1}, {1, -1}, {-1, 1}, {-1, -1}};        // plus the 4 diagonals

    int countOpenNeighbours(int[][] grid, int r, int c) {
        int rows = grid.length, cols = grid[0].length, count = 0;
        for (int[] d : DIRS) {
            int nr = r + d[0], nc = c + d[1];
            if (nr < 0 || nr >= rows || nc < 0 || nc >= cols) continue;   // bounds FIRST, then read the cell
            if (grid[nr][nc] == 0) count++;
        }
        return count;
    }
}
```

Chaar baatein:

1. **Direction array** se chaar alag `if` likhne ki jagah ek loop. Question "8 directions" ya "diagonal bhi" bole toh `DIRS8`.
2. **Bounds check pehle, cell padhna baad mein.** `grid[nr][nc]` pehle padha toh kinaare pe `ArrayIndexOutOfBoundsException`. `||` short-circuit karta hai, toh ek hi condition mein likhna safe hai, bas bounds wale checks pehle hon.
3. **Cell ko ek number mein encode karo**: `id = r * cols + c`, aur wapas `r = id / cols`, `c = id % cols`. Har row mein `cols` cells hain, toh r poori rows ke baad c aur. Fayda: queue mein `int[]` objects ki jagah ek `Integer`, visited ek `boolean[rows * cols]`, aur [Union-Find](#/topic/dsa-19) ke liye ek index. `"r,c"` jaisi string keys mat banao: har baar string banana aur hash karna, dono slow.
4. **Size:** V = R·C, aur har cell ke max 4 padosi, toh E ≤ 4·R·C. Grid pe har BFS/DFS **O(R·C)** hai.

::: warn
`r * rows + c` likhna classic bug hai. 2 × 3 grid (2 rows, 3 cols) mein `(0, 2)` → `0 * 2 + 2 = 2` aur `(1, 0)` → `1 * 2 + 0 = 2`: do alag cells ka ek hi id. Square grid pe bug chhup jaata hai, rectangle pe pakda jaata hai. Hamesha **`cols`** se multiply karo.
:::

## BFS: queue, layers aur shortest path

BFS ko talaab mein pathar phenkne jaisa socho: lehrein gol daayron mein failti hain. Pehle source, phir uske saare padosi (distance 1), phir unke naye padosi (distance 2). Queue (FIFO) ye order apne aap deti hai: jo pehle discover hua, woh pehle process.

```java
class BfsTemplate {
    // Number of edges from src to every node; -1 means unreachable.
    int[] distances(List<List<Integer>> adj, int src) {
        int[] dist = new int[adj.size()];
        Arrays.fill(dist, -1);                    // -1 doubles as "not discovered yet"
        Deque<Integer> q = new ArrayDeque<>();
        dist[src] = 0;                            // mark when ENQUEUING
        q.offer(src);
        while (!q.isEmpty()) {
            int u = q.poll();
            for (int v : adj.get(u)) {
                if (dist[v] != -1) continue;      // already discovered: in the queue or finished
                dist[v] = dist[u] + 1;            // first discovery is the shortest distance
                q.offer(v);
            }
        }
        return dist;
    }
}
```

**BFS shortest path kyun deta hai?** Invariant: queue mein nodes distance ke order mein hain, aur kisi bhi waqt sirf do lagataar distances (d aur d + 1) hi queue mein hote hain. Distance d wale saare nodes, d + 1 wale kisi bhi node se pehle nikalte hain. Toh agar v pehli baar distance-d wale node se mila, aur uska koi chhota raasta hota, toh woh kisi distance < d wale node ke process hone pe pehle hi mil chuka hota. **Pehli discovery = shortest distance**, baad mein kabhi update ki zaroorat nahi.

Ye sirf tab sach hai jab **har edge ka cost barabar** ho. Weights alag hon toh ek lamba edge teen chhote edges se mehnga ho sakta hai, aur "kam edges" ka matlab "kam cost" nahi rehta. Wahan Dijkstra chahiye, aur weights sirf 0/1 hon toh deque wala 0-1 BFS: dono [Graphs II](#/topic/dsa-19) mein.

### Visited kab mark karein: enqueue pe, dequeue pe nahi

Ye BFS ka sabse common bug hai. `visited` ka matlab hai **"discover ho chuka (queue mein aa gaya)"**, "process ho chuka" nahi. Mark tab karo jab queue mein **daal** rahe ho.

Agar poll karte waqt mark kiya, toh ek node jab tak queue mein intezaar kar raha hai, uske doosre padosi bhi use "unvisited" dekhte hain aur dobara daal dete hain. Grid pe cell `(r, c)` ko upar wala aur left wala, dono daalenge. Phir jo copies bani, woh bhi process hoke apne padosiyon ki copies daalti hain. Nateeja: ek cell ki copies = us tak ke **shortest paths ki ginti**, jo exponential hai. Khule grid pe corner se BFS chala ke gina gaya asli hisaab:

| Grid | Cells | Mark on enqueue | Mark on dequeue, koi skip nahi | Mark on dequeue + `if (seen) continue` |
|---|---|---|---|---|
| 10 × 10 | 100 | 100 pops | 1,84,755 pops | 181 pops |
| 14 × 14 | 196 | 196 pops | ~4 crore pops | 365 pops |

Beech wala column seedha TLE (aur MLE) hai. Teesra column sahi answer deta hai, kyunki duplicate poll hote hi `continue` ho jaata hai, lekin queue mein phir bhi O(E) entries jaati hain, O(V) nahi; dense graph pe ye V² tak pahunchta hai. Sabse saaf: **enqueue karte hi mark**, har node queue mein exactly ek baar.

::: note
Dijkstra ([Graphs II](#/topic/dsa-19)) is rule ka exception lagta hai: wahan node pop hone pe "final" hota hai, kyunki weighted graph mein pehli discovery zaroori nahi ki sabse sasti ho. Plain BFS mein pehli discovery hi final hai, isliye wahan enqueue pe mark.
:::

### Level by level: "minimum steps" ka jawab

Distance do tareekon se track hota hai: upar jaisa `dist[]` array, ya [Binary Trees](#/topic/dsa-12) wala **`levelSize` loop**, jo ek poora level ek saath nikaalta hai aur level khatam hone pe `steps++` karta hai. Jab sirf "target tak minimum steps" chahiye, levelSize loop seedha hai:

```java nocheck
int steps = 0;
while (!q.isEmpty()) {
    for (int size = q.size(); size > 0; size--) {     // exactly the nodes at distance 'steps'
        int cur = q.poll();
        if (cur == target) return steps;              // first time we pop the target = fewest steps
        for (int next : neighbours(cur)) {
            if (seen.add(next)) q.offer(next);        // Set.add returns false if already seen
        }
    }
    steps++;
}
return -1;                                            // target never reached
```

Target ko enqueue karte waqt bhi pakad sakte ho (`return steps + 1`): ek level ka kaam bachta hai, bas off-by-one dhyaan se. Raasta bhi chahiye toh discover karte waqt `parent[v] = u` rakho, aur end mein target se parent ke through peeche chalo.

## Multi-source BFS: sab jagah se ek saath

"Har cell ki **sabse nazdeek** 0 se distance" ya "saare sade hue santre ek saath failte hain, kitne minute lagenge?" Ek tareeka: har source se alag BFS, phir minimum. K sources pe O(K · R · C), aur grid bhara ho toh O((R·C)²).

Behtar: **saare sources ko shuru mein hi queue mein daal do, distance 0 ke saath**, aur ek hi BFS chalao. Socho ek nakli "super source" hai jo har asli source se juda hai: BFS mein uska level 1 = saare sources. Lehrein har source se ek saath failti hain, aur jis cell tak jo lehar pehle pahunchi, woh usi ka nearest source hai. Har cell ek baar: **O(R·C)**.

Pattern pehchaanne ka trick hai **ulta sochna**. "Har 1 se nearest 0" ka matlab hai "saare 0s se bahar ki taraf ek BFS". "Zameen se sabse door paani wala cell" ka matlab hai "saari zameen se BFS, aakhri level". Rotting Oranges is chapter ka tutorial hai; 01 Matrix aur As Far from Land as Possible practice mein isi idea pe khade hain.

## State-space BFS: jab node ek "state" ho

Kabhi node koi cell ya number nahi, ek **halat** hota hai: lock ke chaar wheels ka combination `"0000"`, ya ek word. Edge = ek allowed move (ek wheel ghumao, ek letter badlo). Graph kabhi banta nahi; har state ke padosi **on the fly** generate hote hain. Visited ek `HashSet<String>` hai, ya state ko int mein encode kar sako toh `boolean[]` (`"0000".."9999"` → 0..9999).

"Minimum moves / minimum transformations" bole toh yahi BFS hai. Do baatein farak daalti hain.

### Padosi sasta banao

Word Ladder mein N words hain, har ek length L ka. Padosi dhoondhne ke do tareeke:

- **Har word se compare karo**: ek node ke liye O(N · L), poore BFS mein O(N² · L). N = 5000, L = 10 pe ~2.5 × 10^8.
- **Har position pe har letter try karo**, aur `HashSet` mein dekho: ek node ke 25 · L candidates, har ek ko banana aur hash karna O(L), toh O(26 · L²) per node aur poora O(N · 26 · L²) ≈ 1.3 × 10^7.

Rule: **jab state ke possible padosi gine-chune hon (26 · L, ya lock ke 8), unhe generate karke set mein dekho; poori list scan mat karo.**

### Bidirectional BFS

Branching factor b ho (har state ke ~b padosi) aur answer d steps door ho, toh ek taraf ka BFS ~b^d states chhoota hai. Agar target bhi pata hai, toh **dono taraf se BFS** chalao aur jahan dono frontiers milein wahin ruk jao: har taraf sirf ~d/2 steps, total ~2 · b^(d/2). b = 10, d = 6 pe 10^6 vs 2 × 10^3. Do rules: har round mein **chhoti frontier ko expand karo**, aur meeting ka check doosri taraf ki current frontier se karo. Ye tabhi chalta hai jab target state explicit ho aur moves ulte bhi chal sakein (lock, word ladder: dono mein haan). Code Word Ladder tutorial mein hai.

## DFS: recursion ya apna stack

DFS ek raaste pe jitna gehra ja sakta hai jaata hai, phir lautke agla raasta leta hai. Recursion se ye teen line ka kaam hai: node mark karo, har unvisited padosi pe recurse.

```java
class Components {
    // Number of connected components in an undirected graph.
    int count(List<List<Integer>> adj) {
        boolean[] seen = new boolean[adj.size()];
        int count = 0;
        for (int s = 0; s < adj.size(); s++) {
            if (seen[s]) continue;
            count++;                              // s is the first node of a new component
            dfs(adj, s, seen);                    // marks the whole component
        }
        return count;
    }

    private void dfs(List<List<Integer>> adj, int u, boolean[] seen) {
        seen[u] = true;                           // mark on entry
        for (int v : adj.get(u)) {
            if (!seen[v]) dfs(adj, v, seen);
        }
    }

    // Same reachability with an explicit stack: no recursion depth limit.
    void dfsIterative(List<List<Integer>> adj, int s, boolean[] seen) {
        Deque<Integer> stack = new ArrayDeque<>();
        seen[s] = true;
        stack.push(s);
        while (!stack.isEmpty()) {
            int u = stack.pop();
            for (int v : adj.get(u)) {
                if (!seen[v]) {
                    seen[v] = true;               // mark on push, same reason BFS marks on enqueue
                    stack.push(v);
                }
            }
        }
    }
}
```

Iterative version ko BFS template se milao: farak sirf `poll` (queue) vs `pop` (stack) ka hai. Dono **wahi nodes** visit karte hain, bas order alag. Reachability, components, flood fill ke liye order matter nahi karta, toh dono sahi. Jahan exact DFS order chahiye (directed cycle ke colours, topological sort ka finish order, [Graphs II](#/topic/dsa-19) mein), wahan iterative version zyada dhyaan se likhna padta hai.

Outer loop pe dhyaan do: **graph disconnected ho sakta hai**, toh sirf node 0 se DFS kaafi nahi. Har unvisited node se nayi DFS = naya component. Number of Islands (tutorial) yahi loop grid pe hai, aur Number of Provinces (practice) matrix input pe.

### Recursion depth: bade grid pe khatra

Grid DFS ki depth cells ki ginti tak ja sakti hai: poora grid zameen ho toh DFS saanp ki tarah har cell se guzarta hai, aur har cell ek stack frame. [Recursion](#/topic/dsa-08) wale numbers yaad karo: 10^4 safe, 10^5 risky. Ek simple test mein default JVM settings ke saath 150 × 150 poori zameen wala grid recursive DFS se chal gaya, lekin **200 × 200 (depth ~40,000) pe `StackOverflowError`** aaya.

Interview aur LeetCode dono pe recursive DFS hi sabse common answer hai, kyunki code chhota aur saaf hai. Lekin interview mein ek line zaroor bolo: *"Grid bahut bada ho toh main BFS ya explicit stack use karunga."* Dono O(R·C) hain, bas recursion ki jagah heap pe queue/stack. Surrounded Regions tutorial mein explicit stack wala version hai.

### Border-first trick: bahar se andar chalo

Kuch questions poochte hain "**kaunse cells border tak pahunch sakte hain**" (ya nahi pahunch sakte). Seedha tareeka: har cell se DFS chalao aur dekho border mila ya nahi. Har DFS O(R·C), toh total O((R·C)²).

Ulta socho: **border ke cells se DFS chalao** aur jo bhi pahunch mein aaye use mark karo. Ek hi pass mein saare "border se jude" cells mil gaye; jo mark nahi hue, woh band hain. O(R·C).

- **Surrounded Regions**: border ke har `'O'` se DFS, uska region "safe" mark karo. Baaki saare `'O'` ghire hue hain: `'X'` bana do.
- **Number of Enclaves / Closed Islands**: pehle border se judi zameen hata do, phir jo bacha use gino.
- **Pacific Atlantic**: paani ooncha se neecha (ya barabar) behta hai. Har cell ke liye "kya yahan se paani ocean tak jaayega?" poochne ki jagah, **ocean se ulta chadho**: padosi ki height ≥ current ho tabhi aage jao. Dono oceans ke liye alag visited, answer = jo dono mein hain.

Ye multi-source BFS wala hi idea hai: jab target set fixed ho (border, ocean, saare 0s), toh **target se ulta ek search**, har cell se alag search nahi.

### In-place marking vs visited array

Grid pe visited ke do tareeke:

| | In-place (`grid[r][c] = '0'` ya `'#'`) | `boolean[][] seen` |
|---|---|---|
| Extra memory | Nahi (recursion stack chhod ke) | O(R·C) |
| Input | Badal jaata hai | Safe |
| Kab theek | Interviewer allow kare, ya question khud grid badalne bole (Flood Fill, Surrounded Regions) | Input read-only ho, original values aage chahiye (Pacific Atlantic ki heights), ya ek se zyada passes hon |

Interview mein poochh lo: *"Kya main input modify kar sakta hoon?"* Caller ko grid original chahiye toh kaam ke end mein markers wapas badal do (`'#'` → `'1'`). Ye [Backtracking](#/topic/dsa-17) wale restore se alag hai: wahan har **path** ke baad undo hota tha kyunki sawaal "kaunse paths" tha. Yahan sawaal "kaunse cells" hai, toh har cell sirf ek baar chahiye, aur undo (agar zaroori ho) ek hi baar, end mein.

## Undirected graph mein cycle: parent check

DFS karte hue tum node u pe ho aur padosi v pehle se visited mila. Kya ye cycle hai? Undirected graph mein ek cheez hamesha hogi: tum u tak **v se hi aaye ho** (edge u–v dono lists mein hai), toh v visited dikhega. Ye cycle nahi, wahi edge ulti taraf se dikh raha hai. Isliye DFS ke saath **parent** bhejo: `v == parent` skip, aur koi aur visited padosi mila toh **cycle**.

```java
class UndirectedCycle {
    boolean hasCycle(List<List<Integer>> adj) {
        boolean[] seen = new boolean[adj.size()];
        for (int s = 0; s < adj.size(); s++) {            // check every component
            if (!seen[s] && dfs(adj, s, -1, seen)) return true;
        }
        return false;
    }

    private boolean dfs(List<List<Integer>> adj, int u, int parent, boolean[] seen) {
        seen[u] = true;
        for (int v : adj.get(u)) {
            if (v == parent) continue;                     // the edge we arrived on, not a cycle
            if (seen[v]) return true;                      // reached v a second way: cycle
            if (dfs(adj, v, u, seen)) return true;
        }
        return false;
    }
}
```

BFS mein bhi yahi chalta hai: har node ke saath uska parent bhi queue mein rakho. Ek related fact: graph **tree** hai agar aur sirf agar woh connected hai aur E = V − 1. Union-Find se cycle pakadna [Graphs II](#/topic/dsa-19) mein aayega.

::: warn
**Directed graph pe ye check galat hai.** Edges `0 → 1`, `0 → 2`, `2 → 1` lo. DFS 0 se 1 pe gaya, lauta, phir 2 pe gaya, aur 2 se 1 visited mila jo parent nahi hai. Parent check bolega "cycle", jabki koi directed cycle hai hi nahi (1 se kahin wapas nahi ja sakte). Directed graph mein sawaal "visited hai?" nahi, "**abhi current DFS path pe hai?**" hota hai: teen colours (white/gray/black) wala tareeka, [Graphs II](#/topic/dsa-19) mein.
:::

## Bipartite: do rangon mein rang do

Graph **bipartite** hai agar nodes ko do groups (do rang) mein aise baant sako ki har edge alag rang ke nodes ko jode, yaani ek group ke andar koi edge na ho. Kab namumkin hai? Jab graph mein **odd length ki cycle** ho. Triangle lo: A laal, B neela, ab C ko A se alag (neela) bhi hona hai aur B se alag (laal) bhi: namumkin. Square (4-cycle) mein laal-neela-laal-neela aaraam se chal jaata hai.

Algorithm hai **2-colouring**: kisi uncoloured node ko rang 1 do, aur BFS (ya DFS) mein har padosi ko ulta rang. Padosi pehle se **same** rang ka mila toh bipartite nahi.

```java nocheck
int[] color = new int[n];                              // 0 = uncoloured, 1 and -1 = the two sides
for (int s = 0; s < n; s++) {
    if (color[s] != 0) continue;                       // each component gets its own start
    color[s] = 1;
    Deque<Integer> q = new ArrayDeque<>();
    q.offer(s);
    while (!q.isEmpty()) {
        int u = q.poll();
        for (int v : adj.get(u)) {
            if (color[v] == 0) { color[v] = -color[u]; q.offer(v); }
            else if (color[v] == color[u]) return false;   // an edge inside one side
        }
    }
}
return true;
```

Ye greedy kyun sahi hai? Ek baar s ka rang fix kiya, toh uske component ke har node ka rang **majboori** se tay ho gaya (s se distance even → same rang, odd → ulta). Koi choice thi hi nahi, toh conflict aaya matlab koi bhi colouring kaam nahi karti. Aur outer loop zaroori hai: har component ka rang alag se shuru hota hai. Is Graph Bipartite aur Possible Bipartition practice mein yahi idea hai.

## Graph clone: HashMap old → new

Deep copy ka matlab: naye `Node` objects, bilkul wahi structure, aur copy ka koi bhi pointer original mein nahi. Mushkil cycles se aati hai: 1 ka padosi 2, 2 ka padosi 1. Naive recursion "har padosi ki copy banao" 1 → 2 → 1 → 2 ... mein kabhi nahi rukti.

Ilaaj: **`HashMap<Node, Node>` original → copy**. Ye map do kaam ek saath karta hai: visited bhi hai ("is node ki copy ban chuki"), aur lookup bhi ("woh copy kaunsi hai"). Ek rule: **copy banate hi map mein daalo, padosiyon pe jaane se pehle.** Cycle ghoom ke wapas aaye toh copy taiyaar milegi. Yahi map [Linked List](#/topic/dsa-09) ke "Copy List with Random Pointer" mein tha, aur kisi bhi object graph ki deep copy mein lagta hai.

## Complexity: O(V + E) kyun

Adjacency list pe BFS/DFS:

- Har node ek hi baar queue/stack mein jaata hai aur ek baar process hota hai: **O(V)**.
- Process hote waqt uski padosi list ek baar padhi jaati hai. Saari lists ki total length directed mein E, undirected mein 2E: **O(E)**.

Total **O(V + E)** time, aur O(V) extra space (visited + queue, ya recursion depth). Baaki cases:

| Representation | Time | Kyun |
|---|---|---|
| Adjacency list | O(V + E) | Har node ek baar, har edge ek (ya do) baar |
| Adjacency matrix | O(V²) | Har node ki poori row scan, edges kam hon tab bhi |
| Grid R × C | O(R·C) | V = R·C, E ≤ 4·R·C |
| State space | O(states × padosi banane ka kharcha) | Word Ladder: O(N · 26 · L²) |

**Outer loop wala confusion**: components gin'ne mein `for s in 0..n-1` ke andar DFS hai, toh kya ye O(V · (V + E)) hai? Nahi. `seen` poore loop mein share hota hai, toh har node **saari DFS calls milake** ek hi baar visit hota hai. Total ab bhi O(V + E). Interview mein ye line bolo, interviewer aksar yahi check karta hai.

## BFS ya DFS?

| Zaroorat | BFS | DFS | Note |
|---|---|---|---|
| Minimum steps / shortest path (unweighted) | ✓ | ✗ | DFS jo pehla raasta deta hai, woh chhota ho zaroori nahi |
| Nearest X, bahut saare sources | ✓ multi-source | ✗ | Ek BFS, saare sources level 0 pe |
| Reachability, components, flood fill | ✓ | ✓ | DFS ka code chhota; BFS deep grid pe safe |
| Saare paths list karna | ✗ | ✓ | DFS + backtracking ([Backtracking](#/topic/dsa-17)) |
| Undirected cycle, bipartite | ✓ | ✓ | Dono chalte hain |
| Directed cycle, topological order | Kahn's (BFS) | ✓ colours | [Graphs II](#/topic/dsa-19) |
| Bahut lamba / gehra graph | ✓ | Sirf iterative | Recursion depth ka khatra |
| Memory | O(sabse chaudi frontier) | O(sabse gehra path) | |

Shortcut: **"minimum / nearest / fewest" dikhe toh BFS. Baaki mein jo likhne mein aasaan lage.**

## Agar question mein X dikhe → Y socho

| Question mein ye dikhe | Ye socho |
|---|---|
| 0/1 grid (ya `'1'`/`'0'`), "kitne islands / groups" | Har unvisited land cell se DFS/BFS, `count++` |
| "Is cell se jude saare cells badlo" | Flood fill DFS; nayi value == purani ho toh kuch mat karo |
| "Minimum steps / moves / shortest path", har move barabar | BFS, levels gino |
| Grid mein "diagonal bhi allowed" | 8-direction array |
| Kai starting points ek saath (sade santre, saare 0s, saari zameen) | Multi-source BFS: saare sources level 0 pe |
| "Har cell ki nearest X se distance" | Ulta: saare X se ek multi-source BFS |
| "Kaunse cells border / ocean tak pahunchte hain (ya nahi)" | Border cells se ulta DFS/BFS, phir baaki dekho |
| Paani ooncha se neecha behta hai, do targets | Har target se ulta chadho (≥), do visited, intersection |
| Lock combination, word transformation, state pe "minimum operations" | State-space BFS, padosi on the fly, `HashSet` visited |
| Start aur target dono pata, branching badi | Bidirectional BFS, chhoti frontier expand karo |
| `n` nodes + `edges` list | Adjacency list banao; undirected mein dono taraf |
| "Kitne groups / provinces / connected sets" | Components: outer loop + DFS (ya Union-Find, [Graphs II](#/topic/dsa-19)) |
| Undirected graph, "cycle hai?" / "valid tree?" | DFS + parent check; tree = connected + E = V − 1 |
| "Do groups mein baanto, dushman ek group mein na hon" | Bipartite 2-colouring |
| "Deep copy graph" | `HashMap` old → new, copy banate hi map mein |
| In-degree / out-degree wali baat ("sab usse trust karte hain") | Degree gino, traversal ki zaroorat nahi |
| Weighted edges, minimum cost | BFS nahi: Dijkstra ([Graphs II](#/topic/dsa-19)) |

## Pitfalls jo graphs mein fail karwaate hain

1. **Dequeue pe visited mark karna.** Same node queue mein baar baar, grid pe exponential copies. Enqueue karte hi mark.
2. **Visited bhool jaana.** Undirected graph mein u → v → u → v ... kabhi khatam nahi hota. Grid DFS mein do padosi land cells ek doosre ko call karte rehte hain: `StackOverflowError`.
3. **Bounds check baad mein.** `grid[nr][nc]` padhne se pehle `nr`/`nc` range mein hon. Aur `char` grid mein `'1'` se compare karo, `1` se nahi: `grid[r][c] == 1` hamesha false hai.
4. **Undirected edge ek hi taraf daalna.** `adj.get(u).add(v)` likha, `adj.get(v).add(u)` bhool gaye: aadhe raaste gayab.
5. **Sirf node 0 se traversal.** Graph disconnected ho sakta hai. Components, bipartite, cycle: sab mein har unvisited node se shuru karo.
6. **Level count mein off-by-one.** Aakhri level ke baad bhi `steps++` ho jaata hai jismein kuch naya nahi hua. Dry run karo, aur dekho answer "edges" mein chahiye ya "nodes" mein (Word Ladder words ginta hai).
7. **Deep recursion.** 10^5 ke aas paas cells pe recursive DFS crash kar sakta hai. BFS ya explicit stack lo.
8. **Galat encoding.** `r * rows + c` nahi, `r * cols + c`.
9. **Input chupke se badal dena.** In-place marking se pehle poochho, ya end mein restore karo.
10. **Weighted graph pe BFS.** Kam edges ≠ kam cost.

::: interview
Graph question pe clean opening: (1) "Nodes kya hain, edges kya hain?" Grid ho, words hon ya lock states, ek line mein bolo. (2) Directed ya undirected, weighted ya nahi. (3) Kya chahiye: minimum steps (BFS), reachability/count (DFS ya BFS), saare paths (DFS + backtracking). (4) Visited kahan aur kaise: enqueue pe; in-place ya alag array (input badalne ki permission poochho). (5) Complexity question ke terms mein: "R·C cells, har cell ek baar, O(R·C)" ya "10^4 lock states, har state ke 8 padosi". Ye paanch lines bolke code shuru karo; interviewer ko dikhta hai ki tumne graph pehchaana, ratta nahi maara.
:::

::: tutorial number-of-islands
#### Problem (apne words mein)
Ek m × n grid hai jismein `'1'` zameen hai aur `'0'` paani (characters, numbers nahi). Island = zameen ke cells ka group jo upar/neeche/left/right se jude hon (diagonal se nahi). Grid ke bahar sab paani maano. Kitne islands hain?

Example:

```text
1 1 0 0 0
1 1 0 0 0
0 0 1 0 0
0 0 0 1 1
```

→ 3 (upar-left ka 2 × 2 block, beech ka akela cell, aur neeche-right ke do cells).

#### Brute force
Har zameen cell ko ek alag label do. Phir baar baar poore grid pe pass chalao: har zameen cell ka label = apna aur padosiyon ka minimum. Jab kisi pass mein kuch na badle, distinct labels gin lo. Sahi hai, lekin saanp jaisa ghoomta island ho toh label ek pass mein kabhi kabhi sirf ek cell aage badhta hai: O(R·C) passes × O(R·C) har pass = O((R·C)²). 300 × 300 pe ~8 × 10^9.

#### Optimal intuition
Pattern: **connected components on a grid (flood fill)**. Grid ko row by row scan karo. Jahan bhi ek `'1'` mile jo abhi tak dekha nahi gaya, woh ek **naye island ki pehli cell** hai: `count++`. Phir us cell se DFS chalao aur poore island ko "dubo do" (`'0'` kar do), taaki uska koi bhi cell dobara count na ho. Scan aage badhta hai, aur dooba hua island use dobara nahi dikhta.

Har cell max ek baar doobta hai, aur doobte waqt 4 padosi check hote hain: O(R·C). In-place dubone se visited array nahi chahiye. Input badalna allowed na ho toh `boolean[][] seen` lo, logic wahi.

#### Dry run
Upar wala grid, scan row-major, DFS directions: neeche, upar, right, left.

| Scan pe cell | Value | Kya hua | count |
|---|---|---|---|
| (0,0) | 1 | Naya island. DFS: (0,0) → (1,0) → (1,1) → (0,1), chaaron `'0'` ho gaye | 1 |
| (0,1) ... (2,1) | 0 | Paani ya dooba hua, skip | 1 |
| (2,2) | 1 | Naya island. DFS sirf (2,2): chaaron padosi paani | 2 |
| (2,3) ... (3,2) | 0 | Skip | 2 |
| (3,3) | 1 | Naya island. DFS: (3,3) → (3,4) | 3 |
| (3,4) | 0 | Abhi abhi dooba, skip | 3 |

Answer 3. Dhyaan do: (0,1) scan pe `'1'` hota toh woh dobara count hota, lekin pehle island ki DFS use pehle hi dubo chuki thi.

#### Java code
Recursive DFS, in-place sinking:

```java
class Solution {
    public int numIslands(char[][] grid) {
        int count = 0;
        for (int r = 0; r < grid.length; r++) {
            for (int c = 0; c < grid[0].length; c++) {
                if (grid[r][c] == '1') {
                    count++;                 // first cell of an island we have not seen
                    sink(grid, r, c);        // remove the whole island so it is counted once
                }
            }
        }
        return count;
    }

    private void sink(char[][] grid, int r, int c) {
        if (r < 0 || c < 0 || r >= grid.length || c >= grid[0].length) return;   // off the grid
        if (grid[r][c] != '1') return;                                           // water or already sunk
        grid[r][c] = '0';                                                        // mark before recursing
        sink(grid, r + 1, c);
        sink(grid, r - 1, c);
        sink(grid, r, c + 1);
        sink(grid, r, c - 1);
    }
}
```

BFS version (koi recursion nahi, `r * cols + c` encoding):

```java
class Solution {
    private static final int[][] DIRS = {{1, 0}, {-1, 0}, {0, 1}, {0, -1}};

    public int numIslands(char[][] grid) {
        int rows = grid.length, cols = grid[0].length, count = 0;
        Deque<Integer> q = new ArrayDeque<>();
        for (int r = 0; r < rows; r++) {
            for (int c = 0; c < cols; c++) {
                if (grid[r][c] != '1') continue;
                count++;
                grid[r][c] = '0';                          // mark on enqueue
                q.offer(r * cols + c);
                while (!q.isEmpty()) {
                    int id = q.poll(), cr = id / cols, cc = id % cols;
                    for (int[] d : DIRS) {
                        int nr = cr + d[0], nc = cc + d[1];
                        if (nr < 0 || nr >= rows || nc < 0 || nc >= cols || grid[nr][nc] != '1') continue;
                        grid[nr][nc] = '0';
                        q.offer(nr * cols + nc);
                    }
                }
            }
        }
        return count;
    }
}
```

#### Complexity
Time: O(R·C) — har cell scan mein ek baar aata hai aur max ek baar doobta hai (4 padosi check). Space: O(R·C) worst case — recursive version mein recursion depth (poora grid zameen ho toh), BFS version mein queue. Alag visited array nahi, grid khud mark hota hai.

#### Common mistakes
- `grid[r][c] == 1` likhna: grid `char[][]` hai, `'1'` se compare karo. Int 1 se compare pe answer hamesha 0.
- Mark karne se pehle recurse karna, ya mark hi na karna: (0,0) aur (0,1) ek doosre ko call karte rehte hain, `StackOverflowError`.
- Diagonal bhi jod dena: question sirf 4 directions bolta hai; 8 lagaye toh alag islands jud jaate hain.
- `count++` DFS ke andar rakhna: tab cells gine jaate hain, islands nahi.
:::

::: tutorial flood-fill
#### Problem (apne words mein)
Ek image `int[][]` hai jahan har number ek pixel ka colour hai. Ek starting pixel `(sr, sc)` aur naya `color` diya hai. Starting pixel ko, aur us se 4 directions mein jude un saare pixels ko jinka colour starting pixel ke **original colour** jaisa hai (aur unse jude, aur aage bhi), naye colour se rang do. Badli hui image return karo. Paint app ka bucket tool samjho.

Example: start (1,1), color 2.

```text
1 1 1        2 2 2
1 1 0   →    2 2 0
1 0 1        2 0 1
```

Neeche-right wala 1 nahi badla: woh 0s se ghira hai, start se juda nahi.

#### Brute force
Ek `boolean[][] painted` lo, start pe true. Phir baar baar poori image scan karo: jo pixel original colour ka ho aur jiska koi padosi painted ho, use bhi painted karo. Jab kisi pass mein kuch na badle, ruk jao aur painted pixels rang do. Saanp jaisi shape pe ek pass mein kabhi kabhi sirf ek pixel aage badhta hai: O(R·C) passes × O(R·C) = O((R·C)²).

#### Optimal intuition
Pattern: **flood fill = ek component ki DFS**. Start se DFS chalao, aur sirf un pixels pe jao jinka colour `old` (start ka original colour) hai. Pixel pe pahunchte hi use naya colour do. Yahi painting **visited mark** ka kaam karti hai: rang chuka pixel ab `old` nahi raha, toh dobara entry nahi hogi.

Ek edge case is trick ko tod deta hai: agar `color == old`, toh painting se kuch nahi badalta, mark kabhi lagta hi nahi, aur do padosi pixels ek doosre ko call karte rehte hain. Isliye shuru mein hi: `old == color` → image jaisi hai waisi return. (Waise bhi kuch badalna nahi tha.)

#### Dry run
Upar wali image, start (1,1), old = 1, color = 2. DFS directions: neeche, upar, right, left.

| Step | Pixel | Kahan se aaye | Kya hua |
|---|---|---|---|
| 1 | (1,1) | start | 1 → 2. Neeche (2,1) = 0, skip; upar chalo |
| 2 | (0,1) | (1,1) ka upar | 1 → 2. Neeche ab 2 hai, upar bahar; right chalo |
| 3 | (0,2) | (0,1) ka right | 1 → 2. Padosi 0, 2, ya bahar: lauto |
| 4 | (0,0) | (0,1) ka left | 1 → 2. Neeche chalo |
| 5 | (1,0) | (0,0) ka neeche | 1 → 2. Neeche chalo |
| 6 | (2,0) | (1,0) ka neeche | 1 → 2. Right (2,1) = 0, baaki 2 ya bahar: lauto |
| 7 | – | (1,1) pe wapas | Right (1,2) = 0, left (1,0) = 2: khatam |
| – | (2,2) | – | Kabhi nahi pahunche: (1,2) aur (2,1) dono 0 hain |

6 pixels rang gaye, aur har pixel ek hi baar, kyunki rangne ke baad woh `old` nahi raha.

#### Java code
```java
class Solution {
    public int[][] floodFill(int[][] image, int sr, int sc, int color) {
        int old = image[sr][sc];
        if (old == color) return image;          // nothing changes; also avoids infinite recursion
        fill(image, sr, sc, old, color);
        return image;
    }

    private void fill(int[][] img, int r, int c, int old, int color) {
        if (r < 0 || c < 0 || r >= img.length || c >= img[0].length) return;
        if (img[r][c] != old) return;            // different colour, or already painted
        img[r][c] = color;                       // painting doubles as the visited mark
        fill(img, r + 1, c, old, color);
        fill(img, r - 1, c, old, color);
        fill(img, r, c + 1, old, color);
        fill(img, r, c - 1, old, color);
    }
}
```

#### Complexity
Time: O(R·C) — har pixel max ek baar rangta hai, aur har rang pe 4 calls. Space: O(R·C) — worst case recursion depth (poori image ek hi colour). Is question ke constraints chhote hain (50 × 50), toh recursion safe hai.

#### Common mistakes
- `old == color` check bhoolna: painting se kuch nahi badalta aur `StackOverflowError` aata hai.
- `old` ko rangne ke baad padhna (`img[sr][sc]` ab naya colour hai): shuru mein ek baar capture karo aur parameter mein bhejo.
- Poori image ke saare `old` colour wale pixels rang dena: sirf **jude hue** badalne hain (example ka neeche-right 1 waisa hi rehta hai).
- 8 directions use karna: diagonal padosi count nahi hote.
:::

::: tutorial clone-graph
#### Problem (apne words mein)
Ek connected undirected graph ke ek node ka reference diya hai. Har node mein `val` aur `neighbors` list hai. Poore graph ki **deep copy** return karo: har node ka naya object, wahi `val`, wahi connections, aur copy ka koi bhi node ya pointer original graph mein nahi hona chahiye. Graph khaali ho (`null`) toh `null`.

Example: 4 nodes ka square, edges 1–2, 2–3, 3–4, 4–1. Input node 1 → output ek naya node 1, jiske padosi naye 2 aur naye 4 hain, aur aage bhi sab naye objects, structure bilkul same.

#### Brute force
Seedhi recursion: `clone(node)` naya node banaye aur har padosi ke liye `clone(padosi)` call kare. Cycle wale graph pe 1 → 2 → 1 → 2 ... **kabhi nahi rukta** (`StackOverflowError`). Bina cycle ke bhi, koi node do raaston se pahunch mein ho toh uski do alag copies ban jaati hain (aur raaston ki ginti exponential ho sakti hai): structure hi galat.

Ek chalne wala tareeka do pass ka hai: pehle BFS se saare nodes ikattha karo aur `val` se index karke har ek ki copy rakho (values 1..n unique hain), phir doosre pass mein padosi jodo. Ye O(V + E) hai, lekin `val` unique hone pe tika hai. Map wala tareeka ek hi pass mein, kisi bhi object graph pe chalta hai.

#### Optimal intuition
Pattern: **DFS + `HashMap<Node, Node>` original → copy**. `clone(node)`:

1. Map mein hai? Copy pehle ban chuki hai, wahi return karo. Cycle yahin tootti hai.
2. Nahi hai: naya node banao aur **turant map mein daalo**.
3. Har original padosi ke liye `clone(padosi)`, aur jo copy aaye use naye node ki `neighbors` mein jodo.

Step 2 ka order hi poora khel hai. Agar map mein padosiyon ke baad daala, toh 1 → 2 → (2 ka padosi 1) pe map mein 1 abhi hai hi nahi, naya 1 banta hai, phir se 2, ... infinite. Map ki key node ka **reference** hai (`Node` `equals` override nahi karta), toh do nodes ki `val` same hoti tab bhi ye chalta.

#### Dry run
Square: 1–2, 2–3, 3–4, 4–1. Padosi lists: 1: [2,4], 2: [1,3], 3: [2,4], 4: [1,3]. `1'` = 1 ki copy.

| Call | Map mein? | Kya hua | Map ki keys |
|---|---|---|---|
| clone(1) | nahi | 1' banao, map mein daalo | {1} |
| → clone(2) | nahi | 2' banao, map mein | {1,2} |
| → → clone(1) | haan | 1' wapas; 2'.neighbors = [1'] | |
| → → clone(3) | nahi | 3' banao, map mein | {1,2,3} |
| → → → clone(2) | haan | 3'.neighbors = [2'] | |
| → → → clone(4) | nahi | 4' banao, map mein | {1,2,3,4} |
| → → → → clone(1) | haan | 4'.neighbors = [1'] | |
| → → → → clone(3) | haan | 4'.neighbors = [1', 3']; 4' return | |
| → → → | | 3'.neighbors = [2', 4']; 3' return | |
| → → | | 2'.neighbors = [1', 3']; 2' return | |
| → clone(4) | haan | 1'.neighbors = [2', 4']; 1' return | |

Chaar copies, har ek ki padosi list original jaisi, aur cycle 1 → 2 → 3 → 4 → 1 ek baar bhi infinite nahi hui: har baar map ne rok liya.

#### Java code
DFS:

```java
class Solution {
    public Node cloneGraph(Node node) {
        return clone(node, new HashMap<>());
    }

    private Node clone(Node node, Map<Node, Node> copies) {     // copies: original -> its clone
        if (node == null) return null;
        Node done = copies.get(node);
        if (done != null) return done;                         // already cloned: this is how cycles end
        Node copy = new Node(node.val);
        copies.put(node, copy);                                // register BEFORE visiting neighbours
        for (Node nb : node.neighbors) {
            copy.neighbors.add(clone(nb, copies));             // add the neighbour's clone, never nb itself
        }
        return copy;
    }
}
```

BFS (map yahan bhi visited hai, aur mark enqueue pe hota hai):

```java
class Solution {
    public Node cloneGraph(Node node) {
        if (node == null) return null;
        Map<Node, Node> copies = new HashMap<>();
        copies.put(node, new Node(node.val));
        Deque<Node> q = new ArrayDeque<>();
        q.offer(node);
        while (!q.isEmpty()) {
            Node cur = q.poll();
            for (Node nb : cur.neighbors) {
                if (!copies.containsKey(nb)) {                 // first time we see nb: clone + enqueue
                    copies.put(nb, new Node(nb.val));
                    q.offer(nb);
                }
                copies.get(cur).neighbors.add(copies.get(nb)); // wire the edge between the clones
            }
        }
        return copies.get(node);
    }
}
```

#### Complexity
Time: O(V + E) — har node ek baar clone hota hai, aur har padosi list ek baar padhi jaati hai (undirected edge dono lists mein hai, toh 2E entries). Space: O(V) — map, plus recursion depth ya queue.

#### Common mistakes
- Copy ko map mein padosiyon ke **baad** daalna: pehli cycle pe infinite recursion.
- `copy.neighbors.add(nb)` likhna (original padosi): copy wapas original graph mein point karti hai, deep copy nahi rahi.
- `null` input handle na karna: `node.val` pe `NullPointerException`.
- Map ki jagah sirf `Set<Node> visited` rakhna: pata chal jaata hai ki node dekha hai, lekin uski **copy** kaunsi hai ye nahi, toh edge jod hi nahi sakte.
:::

::: tutorial rotting-oranges
#### Problem (apne words mein)
Grid ke har cell mein 0 (khaali), 1 (taaza santra) ya 2 (sada hua santra) hai. Har minute, har sade santre ke 4-direction padosi taaze santre bhi sad jaate hain. Kitne minute baad ek bhi taaza santra nahi bachega? Agar koi santra kabhi sad hi nahi sakta, toh -1.

Example:

```text
2 1 1
1 1 0      → 4
0 1 1

2 1 1
0 1 1      → -1   (neeche-left santra kisi se juda hi nahi)
1 0 1
```

`[[0,2]]` → 0 (taaza santra hai hi nahi).

#### Brute force
Minute by minute simulate karo. Har minute poora grid scan karo, un taaze santron ki list banao jinka koi padosi sada hai, phir sabko ek saath sada karo (scan karte karte hi sada kiya toh ek hi minute mein chain reaction ho jaayega). Jab kisi minute mein kuch na badle, ruk jao. Har minute O(R·C), aur minutes O(R·C) tak ho sakte hain (saanp jaisa lamba raasta): O((R·C)²).

#### Optimal intuition
Pattern: **multi-source BFS**. Har santra us minute sadta hai jo **sabse nazdeek sade santre** se uski distance hai. Har sade santre se alag BFS karke minimum lena O(K · R · C) hai. Behtar: saare sade santre **shuru mein hi queue mein** (minute 0), aur ek hi BFS. BFS ka **level = minute**.

- Shuru mein taaze santre gin lo (`fresh`).
- Har level pe minute++, aur us level ke har sade santre ke taaze padosi ko turant sada karo (`2` likh do = mark on enqueue), `fresh--`, queue mein daalo.
- `fresh` 0 hote hi ruk jao. BFS khatam aur `fresh > 0` → -1.

Loop condition mein `fresh > 0` rakhne se off-by-one khatam: aakhri santra sadte hi loop rukta hai, ek bekaar "khaali minute" nahi judta.

#### Dry run
Pehla example. Shuru mein `fresh = 6`, queue = [(0,0)].

| Minute | Is level mein queue se nikle | Naye sade | fresh bache |
|---|---|---|---|
| 0 | – | (0,0) pehle se sada | 6 |
| 1 | (0,0) | (1,0), (0,1) | 4 |
| 2 | (1,0), (0,1) | (1,1), (0,2) | 2 |
| 3 | (1,1), (0,2) | (2,1) | 1 |
| 4 | (2,1) | (2,2) | 0 → ruk jao |

Answer 4. Doosre example mein sadna minute 4 tak chalta hai, phir queue khaali ho jaati hai. (2,0) wala santra kabhi queue mein aaya hi nahi (uske dono padosi khaali hain), toh loop `fresh = 1` ke saath rukta hai → -1.

#### Java code
```java
class Solution {
    public int orangesRotting(int[][] grid) {
        int rows = grid.length, cols = grid[0].length, fresh = 0;
        Deque<int[]> q = new ArrayDeque<>();
        for (int r = 0; r < rows; r++) {
            for (int c = 0; c < cols; c++) {
                if (grid[r][c] == 2) q.offer(new int[]{r, c});   // every rotten orange is a source
                else if (grid[r][c] == 1) fresh++;
            }
        }
        int[][] dirs = {{1, 0}, {-1, 0}, {0, 1}, {0, -1}};
        int minutes = 0;
        while (fresh > 0 && !q.isEmpty()) {                       // stop as soon as nothing fresh is left
            minutes++;                                            // this level is the next minute
            for (int size = q.size(); size > 0; size--) {
                int[] cur = q.poll();
                for (int[] d : dirs) {
                    int nr = cur[0] + d[0], nc = cur[1] + d[1];
                    if (nr < 0 || nr >= rows || nc < 0 || nc >= cols || grid[nr][nc] != 1) continue;
                    grid[nr][nc] = 2;                             // rot it now = mark on enqueue
                    fresh--;
                    q.offer(new int[]{nr, nc});
                }
            }
        }
        return fresh == 0 ? minutes : -1;
    }
}
```

#### Complexity
Time: O(R·C) — har cell ek baar scan, aur har santra max ek baar queue mein. Space: O(R·C) — queue worst case (bahut saare sade santre shuru mein hi).

#### Common mistakes
- Har sade santre se alag BFS chalana: O(K · R · C), aur un results ka minimum lena bhool gaye toh answer bhi galat.
- `while (!q.isEmpty())` + har level pe `minutes++`: aakhri level (jismein kuch nahi sada) bhi gina jaata hai, answer 1 zyada. Ya toh `fresh > 0` guard lagao, ya end mein `minutes - 1`.
- -1 wala case bhoolna: BFS ke baad `fresh` check karna zaroori hai.
- Poll pe sada karna (mark on dequeue): ek taaza santra do padosiyon se do baar queue mein aata hai aur `fresh` do baar ghatta hai.
:::

::: tutorial pacific-atlantic-water-flow
#### Problem (apne words mein)
Ek m × n island ki heights ka grid hai. Pacific ocean upar aur left kinaare ko chhoota hai, Atlantic neeche aur right kinaare ko. Baarish ka paani ek cell se uske 4-direction padosi mein ja sakta hai agar padosi ki height **barabar ya kam** ho, aur kinaare wale cell se seedha us taraf ke ocean mein. Woh saare cells return karo jahan se paani **dono** oceans tak pahunch sakta hai.

Example:

```text
1 2 3
8 9 4
7 6 5
```

→ `[[0,2],[1,0],[1,1],[1,2],[2,0],[2,1],[2,2]]`. Sirf (0,0) aur (0,1) bahar hain: unka paani Pacific mein toh jaata hai, lekin dono ke aage ke padosi oonche hain, toh Atlantic tak raasta nahi.

#### Brute force
Har cell se DFS chalao jo sirf neeche (ya barabar) jaaye, aur dekho kya upar/left kinaara (Pacific) aur neeche/right kinaara (Atlantic) dono chhoo paaye. Ek DFS O(R·C), aur R·C cells: O((R·C)²). 200 × 200 pe ~1.6 × 10^9. Bahut slow, aur saare cells baar baar wahi raaste dobara dekhte hain.

#### Optimal intuition
Pattern: **reverse search from the borders**. Paani A se ocean tak tab jaata hai jab A se kinaare tak ek raasta ho jismein height kabhi badhe nahi. Ussi raaste ko ulta padho: kinaare se A tak height kabhi **ghate nahi**. Toh har cell se neeche utarne ki jagah, **ocean ke kinaare se upar chadho**: padosi tabhi lo jab `h[padosi] >= h[current]`.

- Pacific search: upar wali row aur left column ke saare cells se shuru, `pac[][]` mark karo.
- Atlantic search: neeche wali row aur right column se shuru, `atl[][]` mark karo.
- Answer: jahan `pac` aur `atl` dono true.

Do searches, har ek O(R·C). Heights ko badalna nahi hai (dono searches ko chahiye), isliye alag visited arrays. Ye border se shuru hone wala multi-source search hi hai, DFS ya BFS dono se.

#### Dry run
Upar wala grid. Pacific ke starting cells: (0,0)=1, (0,1)=2, (0,2)=3, (1,0)=8, (2,0)=7. Atlantic ke: (2,0)=7, (2,1)=6, (2,2)=5, (0,2)=3, (1,2)=4.

| Search | Chadhai (current → padosi, jab padosi ≥ current) | Kaun nahi pahuncha |
|---|---|---|
| Pacific | Kinaare ke 5 cells; phir (0,2)=3 → (1,2)=4 → (2,2)=5 → (2,1)=6 → (1,1)=9 | Koi nahi: saare 9 cells |
| Atlantic | Kinaare ke 5 cells; phir (2,0)=7 → (1,0)=8 → (1,1)=9 | (0,0)=1 aur (0,1)=2 |

```text
heights     Pacific     Atlantic    Dono
1 2 3       P P P       . . A       . . ✓
8 9 4       P P P       A A A       ✓ ✓ ✓
7 6 5       P P P       A A A       ✓ ✓ ✓
```

Atlantic wali search (0,1)=2 tak kyun nahi chadhi? Uske Atlantic wale padosi (0,2)=3 aur (1,1)=9 dono usse oonche hain: 3 → 2 ya 9 → 2 chadhai nahi, utraai hai. Forward mein padho toh: 2 se paani 3 ya 9 ki taraf ja hi nahi sakta, sirf (0,0)=1 ki taraf, aur 1 ke dono padosi oonche hain. Paani wahin se Pacific mein girta hai, Atlantic tak kabhi nahi.

#### Java code
Recursive DFS:

```java
class Solution {
    private static final int[][] DIRS = {{1, 0}, {-1, 0}, {0, 1}, {0, -1}};

    public List<List<Integer>> pacificAtlantic(int[][] heights) {
        int rows = heights.length, cols = heights[0].length;
        boolean[][] pac = new boolean[rows][cols], atl = new boolean[rows][cols];
        for (int r = 0; r < rows; r++) {
            climb(heights, r, 0, pac);                  // left edge touches the Pacific
            climb(heights, r, cols - 1, atl);           // right edge touches the Atlantic
        }
        for (int c = 0; c < cols; c++) {
            climb(heights, 0, c, pac);                  // top edge: Pacific
            climb(heights, rows - 1, c, atl);           // bottom edge: Atlantic
        }
        List<List<Integer>> res = new ArrayList<>();
        for (int r = 0; r < rows; r++) {
            for (int c = 0; c < cols; c++) {
                if (pac[r][c] && atl[r][c]) res.add(Arrays.asList(r, c));
            }
        }
        return res;
    }

    // Walk uphill from an ocean cell: every cell reached can drain down to that ocean.
    private void climb(int[][] h, int r, int c, boolean[][] seen) {
        if (seen[r][c]) return;
        seen[r][c] = true;
        for (int[] d : DIRS) {
            int nr = r + d[0], nc = c + d[1];
            if (nr < 0 || nr >= h.length || nc < 0 || nc >= h[0].length) continue;
            if (!seen[nr][nc] && h[nr][nc] >= h[r][c]) climb(h, nr, nc, seen);   // reverse of "flows to <="
        }
    }
}
```

Grid 200 × 200 tak ho sakta hai, aur sab heights barabar hon toh recursion depth ~40,000. Recursion se bachna ho toh wahi search multi-source BFS se: saare kinaare ke cells ek saath queue mein.

```java
class Solution {
    private static final int[][] DIRS = {{1, 0}, {-1, 0}, {0, 1}, {0, -1}};

    public List<List<Integer>> pacificAtlantic(int[][] heights) {
        int rows = heights.length, cols = heights[0].length;
        boolean[][] pac = new boolean[rows][cols], atl = new boolean[rows][cols];
        Deque<int[]> pq = new ArrayDeque<>(), aq = new ArrayDeque<>();
        for (int r = 0; r < rows; r++) {
            seed(r, 0, pac, pq);
            seed(r, cols - 1, atl, aq);
        }
        for (int c = 0; c < cols; c++) {
            seed(0, c, pac, pq);
            seed(rows - 1, c, atl, aq);
        }
        climb(heights, pac, pq);
        climb(heights, atl, aq);
        List<List<Integer>> res = new ArrayList<>();
        for (int r = 0; r < rows; r++) {
            for (int c = 0; c < cols; c++) {
                if (pac[r][c] && atl[r][c]) res.add(Arrays.asList(r, c));
            }
        }
        return res;
    }

    private void seed(int r, int c, boolean[][] seen, Deque<int[]> q) {
        if (seen[r][c]) return;                         // corners are on two edges
        seen[r][c] = true;
        q.offer(new int[]{r, c});
    }

    // Multi-source BFS uphill from all border cells of one ocean.
    private void climb(int[][] h, boolean[][] seen, Deque<int[]> q) {
        while (!q.isEmpty()) {
            int[] cur = q.poll();
            for (int[] d : DIRS) {
                int nr = cur[0] + d[0], nc = cur[1] + d[1];
                if (nr < 0 || nr >= h.length || nc < 0 || nc >= h[0].length) continue;
                if (seen[nr][nc] || h[nr][nc] < h[cur[0]][cur[1]]) continue;
                seen[nr][nc] = true;
                q.offer(new int[]{nr, nc});
            }
        }
    }
}
```

#### Complexity
Time: O(R·C) — har ocean ki search mein har cell max ek baar, aur end mein ek scan. Space: O(R·C) — do visited arrays, plus recursion depth ya queue.

#### Common mistakes
- Ulti condition galat: ocean se chadhte waqt `h[nr][nc] >= h[r][c]` chahiye. `<=` likha toh tum neeche utar rahe ho, jo forward direction hai, aur answer galat.
- Strict `>` likhna: barabar height pe bhi paani behta hai, toh samtal (flat) hisse chhoot jaate hain.
- Dono oceans ke liye ek hi visited array: doosri search pehli ke marks pe ruk jaati hai.
- Corners bhoolna: (0, cols − 1) Pacific (upar) aur Atlantic (right) dono ka hai, aur (rows − 1, 0) bhi. Upar ke loops har edge ke saare cells lete hain, toh corners apne aap dono mein aate hain.
:::

::: tutorial surrounded-regions
#### Problem (apne words mein)
m × n board mein `'X'` aur `'O'` hain. `'O'` ka ek region (4 directions se jude `'O'`) agar poori tarah `'X'` se ghira hai, yaani uska koi bhi cell board ke kinaare pe nahi, toh use capture karo: us region ke saare `'O'` ko `'X'` bana do. Board ko in place badlo, kuch return nahi karna.

Example:

```text
X X X X X X        X X X X X X
X O O X O X        X O O X X X
X X O X X X   →    X X O X X X
X X O O O O        X X O O O O
X X X X X X        X X X X X X
```

(1,4) wala akela `'O'` ghira hua tha: capture. Bada region andar tak ghusa hai, lekin (3,5) pe kinaare ko chhoota hai, isliye poora bach gaya, (1,1) bhi.

#### Brute force
Har `'O'` se BFS chalao, uska poora region nikalo, aur dekho koi cell kinaare pe hai ya nahi; nahi hai toh region flip. Agar region ka result yaad nahi rakha, toh k cells wale region ka har cell poora region dobara explore karta hai: k × k kaam, worst case O((R·C)²).

#### Optimal intuition
Pattern: **border-first DFS**. "Ghira hua" ka matlab hai "kinaare se **nahi** juda". Toh ulta socho: kinaare ke har `'O'` se DFS chalao, aur jo bhi `'O'` pahunch mein aaye use `'S'` (safe) mark karo. Ab board pe teen tarah ke cells hain:

- `'X'`: waise hi.
- `'S'`: kinaare se jude, bachne hain.
- `'O'`: jo bache, matlab kinaare tak pahunch nahi, matlab ghire hue.

Ek final scan: `'O'` → `'X'` (capture), `'S'` → `'O'` (restore). Board 200 × 200 tak ho sakta hai aur poora `'O'` ho toh recursion depth ~40,000, isliye yahan **explicit stack** wala iterative DFS hai, cells `r * cols + c` se encoded.

#### Dry run
Upar wala board. Kinaare pe `'O'` sirf (3,5) pe hai. Stack DFS, directions: neeche, upar, right, left.

| Pop | Naye `'S'` (push) | Baaki padosi |
|---|---|---|
| (3,5) | (3,4) | baaki `'X'` ya bahar |
| (3,4) | (3,3) | (3,5) already `'S'` |
| (3,3) | (3,2) | |
| (3,2) | (2,2) | (3,1) `'X'` |
| (2,2) | (1,2) | |
| (1,2) | (1,1) | (1,3) `'X'` |
| (1,1) | – | sab `'X'` ya `'S'` |

Stack khaali. (1,4) kabhi push nahi hua, kyunki uske chaaron padosi `'X'` hain. Final scan: (1,4) `'O'` → `'X'`; saat `'S'` cells → `'O'`.

#### Java code
```java
class Solution {
    private static final int[][] DIRS = {{1, 0}, {-1, 0}, {0, 1}, {0, -1}};

    public void solve(char[][] board) {
        int rows = board.length, cols = board[0].length;
        Deque<Integer> stack = new ArrayDeque<>();
        // 1. Every 'O' on the border starts a "safe" search.
        for (int r = 0; r < rows; r++) {
            for (int c = 0; c < cols; c++) {
                boolean border = r == 0 || c == 0 || r == rows - 1 || c == cols - 1;
                if (border && board[r][c] == 'O') {
                    board[r][c] = 'S';
                    stack.push(r * cols + c);
                }
            }
        }
        // 2. Iterative DFS: every 'O' reachable from a border 'O' is safe.
        while (!stack.isEmpty()) {
            int id = stack.pop(), r = id / cols, c = id % cols;
            for (int[] d : DIRS) {
                int nr = r + d[0], nc = c + d[1];
                if (nr < 0 || nr >= rows || nc < 0 || nc >= cols || board[nr][nc] != 'O') continue;
                board[nr][nc] = 'S';                       // mark on push
                stack.push(nr * cols + nc);
            }
        }
        // 3. Remaining 'O' are surrounded -> 'X'; safe cells go back to 'O'.
        for (int r = 0; r < rows; r++) {
            for (int c = 0; c < cols; c++) {
                if (board[r][c] == 'O') board[r][c] = 'X';
                else if (board[r][c] == 'S') board[r][c] = 'O';
            }
        }
    }
}
```

#### Complexity
Time: O(R·C) — har cell max ek baar `'S'` banta hai (ek baar push), aur do full scans. Space: O(R·C) — stack worst case; board khud visited ka kaam karta hai.

#### Common mistakes
- Final scan ko do alag passes mein ulta likhna (pehle `'S'` → `'O'`, phir `'O'` → `'X'`): safe cells bhi `'X'` ho jaate hain. Ek hi pass mein `if / else if` rakho.
- `'S'` ko wapas `'O'` karna bhool jaana.
- Sirf do edges (ya sirf corners) se search shuru karna: chaaron edges ke saare cells chahiye.
- Har `'O'` se alag search chalana: O((R·C)²), bade board pe TLE.
:::

::: tutorial word-ladder
#### Problem (apne words mein)
Do words `beginWord`, `endWord` aur ek `wordList` diye hain. Ek step mein word ka **exactly ek letter** badal sakte ho, aur naya word `wordList` mein hona chahiye (`beginWord` ka list mein hona zaroori nahi). `beginWord` se `endWord` tak ke sabse chhote sequence mein **kitne words** hain, dono ends milake? Raasta na ho toh 0. Saare words same length ke aur lowercase hain.

Example: `hit` → `cog`, list `[hot, dot, dog, lot, log, cog]` → 5 (hit → hot → dot → dog → cog). Wahi list bina `cog` ke → 0.

#### Brute force
Backtracking: `beginWord` se har valid ek-letter badlaav try karo, DFS mein saare sequences banao aur sabse chhota yaad rakho. Sequences ki ginti exponential hai. Thoda behtar: BFS, lekin padosi dhoondhne ke liye har word ko list ke **har** word se compare karo: O(N · L) per word, total O(N² · L). N = 5000, L = 10 pe ~2.5 × 10^8 character comparisons.

#### Optimal intuition
Pattern: **BFS on an implicit graph (state space)**. Har word ek node hai, ek letter ka farak ek edge. "Sabse chhota sequence" = unweighted shortest path = BFS.

- **Padosi sasta banao**: word ki har position pe 'a'..'z' rakh ke dekho, aur `HashSet` mein check karo. Per word 25 · L candidates, har ek O(L): O(26 · L²).
- **Visited**: set ko hi "abhi tak discover nahi hue words" maano. Enqueue karte hi word set se **hata do**; `remove` true de toh naya word hai, warna skip.
- **Ginti**: answer words mein chahiye, toh `level` 1 se shuru (sirf `beginWord`). Jis level pe `endWord` discover ho, answer `level + 1`.

Follow-up (interviewer aksar poochta hai): start aur end dono pata hain, toh **bidirectional BFS**: dono taraf se frontiers badhao, hamesha chhoti wali, aur jab koi candidate doosri frontier mein mile toh ruk jao. Neeche doosra version wahi hai.

#### Dry run
`hit` → `cog`, list `[hot, dot, dog, lot, log, cog]`.

| Level (ab tak words) | Is level ki queue | Naye discover (set se hate) |
|---|---|---|
| 1 | hit | hot (`h?t` mein sirf `hot` list mein hai) |
| 2 | hot | dot, lot (`?ot`) |
| 3 | dot, lot | dog (dot se, `do?`), log (lot se, `lo?`) |
| 4 | dog, log | cog (dog se, `?og`) = `endWord` → return 4 + 1 = 5 |

Level 4 pe `log` ka `?og` bhi `cog` banata, lekin `dog` pehle process hua aur hum wahin ruk gaye. Agar `log` ki baari aati bhi, toh `cog` set se hat chuka hota: dobara queue mein nahi jaata.

#### Java code
Standard BFS:

```java
class Solution {
    public int ladderLength(String beginWord, String endWord, List<String> wordList) {
        Set<String> unused = new HashSet<>(wordList);              // words not discovered yet
        if (!unused.contains(endWord)) return 0;
        Deque<String> q = new ArrayDeque<>();
        q.offer(beginWord);
        unused.remove(beginWord);
        int level = 1;                                             // words in the sequence so far
        while (!q.isEmpty()) {
            for (int size = q.size(); size > 0; size--) {
                char[] w = q.poll().toCharArray();
                for (int i = 0; i < w.length; i++) {
                    char orig = w[i];
                    for (char ch = 'a'; ch <= 'z'; ch++) {
                        if (ch == orig) continue;
                        w[i] = ch;
                        String next = new String(w);
                        if (!unused.remove(next)) continue;       // not a word, or already discovered
                        if (next.equals(endWord)) return level + 1;
                        q.offer(next);
                    }
                    w[i] = orig;                                   // restore before changing the next position
                }
            }
            level++;
        }
        return 0;
    }
}
```

Bidirectional BFS:

```java
class Solution {
    public int ladderLength(String beginWord, String endWord, List<String> wordList) {
        Set<String> dict = new HashSet<>(wordList);
        if (!dict.contains(endWord)) return 0;                     // needed: the back search starts at endWord
        Set<String> front = new HashSet<>(), back = new HashSet<>(), seen = new HashSet<>();
        front.add(beginWord);
        back.add(endWord);
        seen.add(beginWord);
        seen.add(endWord);
        int level = 1;                                             // a path joining the two frontiers has level + 1 words
        while (!front.isEmpty() && !back.isEmpty()) {
            if (front.size() > back.size()) {                      // always expand the smaller side
                Set<String> t = front; front = back; back = t;
            }
            Set<String> next = new HashSet<>();
            for (String word : front) {
                char[] w = word.toCharArray();
                for (int i = 0; i < w.length; i++) {
                    char orig = w[i];
                    for (char ch = 'a'; ch <= 'z'; ch++) {
                        if (ch == orig) continue;
                        w[i] = ch;
                        String cand = new String(w);
                        if (back.contains(cand)) return level + 1; // the two searches meet
                        if (dict.contains(cand) && seen.add(cand)) next.add(cand);
                    }
                    w[i] = orig;
                }
            }
            front = next;
            level++;
        }
        return 0;
    }
}
```

#### Complexity
Time: O(N · 26 · L²) — har word max ek baar queue mein, har word ke 26 · L candidates, aur har candidate ko banana aur hash karna O(L). Space: O(N · L) — set aur queue mein words. Bidirectional ka worst case bhi yahi hai, lekin asal mein dono taraf se sirf aadhi gehraai tak jaana padta hai, toh states bahut kam chhoote hain.

#### Common mistakes
- `endWord` list mein hai ya nahi, ye check bhoolna. Normal BFS mein bas time barbaad hota hai, lekin bidirectional mein galat answer aata hai: back frontier ek aise word se shuru hoti hai jo list mein hai hi nahi.
- Visited dequeue pe mark karna: same word kai parents se baar baar queue mein jaata hai, TLE.
- Words ki jagah transformations (edges) ginna: example pe 4 aata hai, chahiye 5.
- Har pair compare karke adjacency banana: O(N² · L), bade input pe TLE.
- Agli position pe jaane se pehle `w[i] = orig` restore bhoolna: do letters badle hue words bante hain jo valid padosi nahi.
:::

::: quiz
@q BFS mein node ko `visited` kab mark karna chahiye?
@options
- Jab node queue se nikle (poll), kyunki tabhi woh process hota hai
- Jab node queue mein daala jaaye (offer), taaki har node queue mein ek hi baar aaye
- BFS ke end mein, saare nodes ek saath
- Mark karne ki zaroorat nahi, queue khud duplicates rok leti hai
@answer 2
@explain Visited ka matlab "discover ho chuka" hai. Poll pe mark kiya toh node queue mein intezaar karte hue doosre padosiyon se dobara daal diya jaata hai; grid pe copies shortest paths ki ginti jitni ho jaati hain (10 × 10 khule grid pe 100 cells ke 1,84,755 pops). Enqueue pe mark karne se har node exactly ek baar queue mein jaata hai.
:::

::: quiz
@q Grid mein 4 rows aur 6 columns hain. Cell (2, 5) ko `r * cols + c` se encode kiya. Id kya hoga?
@options
- 17
- 13
- 22
- 11
@answer 1
@explain Do poori rows × 6 = 12, plus 5 = 17. Wapas: 17 / 6 = 2 (row), 17 % 6 = 5 (col). 13 tab aata hai jab galti se `rows` (4) se multiply karo, aur woh collision deta hai: (3, 1) ka bhi 3 · 4 + 1 = 13.
:::

::: quiz
@q Ek graph mein V = 10^5 nodes aur E = 2 × 10^5 edges hain. Kaunsa representation lena chahiye?
@options
- Adjacency matrix, kyunki edge check O(1) hai
- Adjacency list: O(V + E) memory, jabki matrix ko 10^10 cells chahiye
- Edge list, aur har BFS step pe poori list scan
- Kuch bhi, teeno O(V + E) hain
@answer 2
@explain Graph sparse hai (E, V ke order ka). Matrix V² = 10^10 cells maangta hai, jo memory mein aayega hi nahi, aur BFS mein har node ki row scan karne se O(V²) time. Edge list pe har node ke padosi dhoondhna O(E) hai, toh BFS O(V · E). Adjacency list O(V + E) space aur time deti hai.
:::

::: quiz
@q 0/1 grid mein har cell ki **sabse nazdeek 0** se distance chahiye. Sabse achha approach?
@options
- Har 1 se alag BFS, jab tak koi 0 na mile
- Saare 0s ko shuru mein queue mein daal ke ek multi-source BFS
- Har cell se DFS, minimum depth track karte hue
- Grid ko sort karke two pointers
@answer 2
@explain Ulta socho: saare 0s distance 0 pe sources hain. Ek hi BFS mein lehrein har 0 se ek saath failti hain, aur har cell ko pehli baar jo lehar chhooti hai wahi uska nearest 0 hai. O(R·C). Har 1 se alag BFS worst case O((R·C)²) hai, aur DFS shortest distance deta hi nahi.
:::

::: quiz
@q Pacific Atlantic mein ocean ke kinaare se ulta search kar rahe ho. Cell (r, c) se padosi (nr, nc) pe kab jaana chahiye?
@options
- Jab `h[nr][nc] < h[r][c]`
- Jab `h[nr][nc] <= h[r][c]`
- Jab `h[nr][nc] >= h[r][c]`
- Hamesha, height se farak nahi padta
@answer 3
@explain Paani padosi se current cell mein tab aata hai jab padosi ki height ≥ current ho. Ulta chal rahe ho, toh ocean se **upar chadho**: padosi barabar ya ooncha ho tabhi. `<=` forward direction hai (paani ka behna), ulti search ke liye galat.
:::

::: quiz
@q Undirected graph pe DFS mein tum node u pe ho, jahan tum parent p se aaye ho. Padosi v pehle se visited hai. Cycle kab maanoge?
@options
- Hamesha: visited padosi matlab cycle
- Jab `v != p`
- Jab `v == p`
- Kabhi nahi, undirected graph mein cycle nahi hoti
@answer 2
@explain Edge u–v dono lists mein hai, toh u pe pahunchte hi parent p hamesha visited dikhega: woh wahi edge hai jis se aaye, cycle nahi. Parent ke alaawa koi visited padosi mila matlab v tak ek aur raasta hai: cycle. Directed graph pe ye check nahi chalta; wahan teen colours chahiye (Graphs II).
:::

::: quiz
@q Inmein se kaunsa graph bipartite **nahi** hai?
@options
- 4 nodes ki cycle (square)
- Koi bhi tree
- 5 nodes ki cycle
- 6 nodes ki cycle
@answer 3
@explain Graph bipartite hai agar aur sirf agar usmein koi odd length ki cycle nahi. 5-cycle odd hai: rang laal-neela-laal-neela karte hue paanchva node pehle (laal) aur chautha (neela), dono ka padosi hai, toh koi rang nahi bachta. Tree mein cycle hi nahi, aur even cycles alternate rang se ban jaati hain.
:::

::: quiz
@q Components gin'ne ke code mein outer loop har node pe chalta hai, aur har unvisited node se DFS hoti hai (adjacency list, shared `seen` array). Total time kya hai?
@options
- O(V · (V + E))
- O(V + E)
- O(V²)
- O(E log V)
@answer 2
@explain `seen` saari DFS calls mein share hai, toh har node poore program mein ek hi baar visit hota hai, aur har padosi list ek hi baar padhi jaati hai. Outer loop khud O(V) hai. Milake O(V + E). V · (V + E) tab hota jab har DFS ke liye `seen` naya banta.
:::

::: quiz
@q Clone Graph ki DFS mein naye (copy) node ko `HashMap` mein kab daalna chahiye?
@options
- Saare padosiyon ki copies banne ke baad
- Copy banate hi, padosiyon pe recurse karne se pehle
- Sirf un nodes ko jinke koi padosi nahi
- Map ki zaroorat nahi, `val` se kaam chal jaayega
@answer 2
@explain Cycle ghoom ke wapas usi node pe aati hai. Agar tab tak copy map mein nahi hai, toh nayi copy banegi aur recursion kabhi nahi rukegi. Banate hi map mein daalo, taaki wapas aane pe wahi copy mil jaaye. Map visited bhi hai aur "copy kaunsi hai" ka lookup bhi.
:::

::: quiz
@q Weighted graph (edges ki cost alag alag) mein plain BFS se minimum cost path kyun nahi milta?
@options
- BFS weighted graph pe compile hi nahi hota
- BFS sabse kam **edges** wala raasta deta hai, aur kam edges ka matlab kam total cost nahi
- BFS sirf trees pe sahi hai
- BFS mein visited nahi lagta, isliye loop ho jaata hai
@answer 2
@explain BFS ka guarantee "har edge = 1 step" pe tika hai. A → C seedha edge cost 10 ka ho aur A → B → C mein 1 + 1 = 2, toh BFS 1 edge wala (cost 10) raasta pehle pakdega. Weighted ke liye Dijkstra, aur sirf 0/1 weights ke liye 0-1 BFS (dono Graphs II mein).
:::


<!-- ===== Practice set (hint + approach) ===== -->

::: practice max-area-of-island
@hint
Number of Islands wala flood fill hi hai. Bas DFS ab kuch return kare: is cell se shuru karke kitne land cells sink hue?
@approach
Grid DFS jo size return kare.

1. Har cell scan karo; `1` mile toh `dfs(r, c)` chalao aur result se `best` update karo.
2. `dfs`: grid ke bahar gaye ya cell `1` nahi hai → `0` return.
3. Warna cell ko `0` kar do (in-place visited mark) aur `1 + chaaron neighbours ke dfs ka sum` return karo.
4. Sink karne ki wajah se har cell sirf ek baar count hota hai, chahe kitne raston se pahuncho.

Time: O(m · n) — har cell max ek baar sink hota hai. Space: O(m · n) worst case recursion depth (poori grid ek island). Grid 50 × 50 tak hai, toh recursion safe hai.

```java
class Solution {
    public int maxAreaOfIsland(int[][] grid) {
        int best = 0;
        for (int r = 0; r < grid.length; r++) {
            for (int c = 0; c < grid[0].length; c++) {
                if (grid[r][c] == 1) best = Math.max(best, dfs(grid, r, c));
            }
        }
        return best;
    }

    // Sinks the island containing (r, c) and returns its size.
    private int dfs(int[][] grid, int r, int c) {
        if (r < 0 || c < 0 || r >= grid.length || c >= grid[0].length || grid[r][c] != 1) return 0;
        grid[r][c] = 0;                                    // mark visited by sinking
        return 1 + dfs(grid, r + 1, c) + dfs(grid, r - 1, c) + dfs(grid, r, c + 1) + dfs(grid, r, c - 1);
    }
}
```
:::

::: practice number-of-provinces
@hint
Matrix hi adjacency matrix hai: `isConnected[i][j] == 1` matlab edge. Province = connected component. Outer loop se kitni baar naya DFS shuru karna pada?
@approach
Connected components ginna (adjacency matrix pe DFS).

1. `seen[]` array. Har city `i` ke liye: `seen` nahi hai toh `count++` aur `dfs(i)`.
2. `dfs(u)`: `seen[u] = true`; row `u` mein har `v` jahan `isConnected[u][v] == 1` aur `!seen[v]` → `dfs(v)`.
3. Ek DFS poora component kha jaata hai, toh outer loop se jitni baar DFS shuru hua utne provinces.

Matrix mein har node ke neighbours dhoondhne ke liye poori row padhni padti hai. Time: O(n²). Space: O(n). Union-Find se bhi hota hai (har edge pe union, end mein distinct roots gino) — woh [Graphs II](#/topic/dsa-19) mein aayega.

```java
class Solution {
    public int findCircleNum(int[][] isConnected) {
        int n = isConnected.length, count = 0;
        boolean[] seen = new boolean[n];
        for (int i = 0; i < n; i++) {
            if (!seen[i]) {
                count++;                                   // a new component starts here
                dfs(isConnected, i, seen);
            }
        }
        return count;
    }

    private void dfs(int[][] g, int u, boolean[] seen) {
        seen[u] = true;
        for (int v = 0; v < g.length; v++) {
            if (g[u][v] == 1 && !seen[v]) dfs(g, v, seen);
        }
    }
}
```
:::

::: practice 01-matrix
@hint
Har `1` se alag BFS chalaoge toh bahut slow hoga. Ulta socho: saare `0` ek saath source ban jaayein toh?
@approach
Multi-source BFS (Rotting Oranges wala pattern).

1. `dist` grid banao: `0` cells ka dist `0` aur unhe queue mein daal do; `1` cells ka dist `-1` (abhi tak nahi pahunche).
2. BFS: cell poll karo; har neighbour jiska dist `-1` hai uska `dist = dist[cur] + 1` likho aur enqueue karo.
3. BFS level-by-level phailta hai, toh kisi cell pe pehli baar jo dist likha gaya wahi nearest `0` tak ka distance hai. `-1` hi visited check ka kaam karta hai.

Time: O(m · n) — har cell ek baar queue mein. Space: O(m · n). (Alternative: do DP passes — ek top-left se, ek bottom-right se — bina queue ke.)

```java
class Solution {
    public int[][] updateMatrix(int[][] mat) {
        int m = mat.length, n = mat[0].length;
        int[][] dist = new int[m][n];
        ArrayDeque<int[]> q = new ArrayDeque<>();
        for (int r = 0; r < m; r++) {
            for (int c = 0; c < n; c++) {
                if (mat[r][c] == 0) q.offer(new int[]{r, c});   // every 0 is a source
                else dist[r][c] = -1;                           // not reached yet
            }
        }
        int[][] dirs = {{1, 0}, {-1, 0}, {0, 1}, {0, -1}};
        while (!q.isEmpty()) {
            int[] cur = q.poll();
            for (int[] d : dirs) {
                int nr = cur[0] + d[0], nc = cur[1] + d[1];
                if (nr < 0 || nc < 0 || nr >= m || nc >= n || dist[nr][nc] != -1) continue;
                dist[nr][nc] = dist[cur[0]][cur[1]] + 1;
                q.offer(new int[]{nr, nc});
            }
        }
        return dist;
    }
}
```
:::

::: practice find-if-path-exists-in-graph
@hint
Edge list se adjacency list banao (undirected, toh dono taraf). Phir `source` se koi bhi traversal chalao: `destination` mila ya nahi?
@approach
Adjacency list + BFS reachability.

1. `n` khaali lists; har edge `[a, b]` pe `adj[a].add(b)` aur `adj[b].add(a)`.
2. `source` ko queue mein daalo aur usi waqt `seen` mark karo.
3. Poll karo; `destination` mila toh `true`. Warna har unseen neighbour ko mark + enqueue.
4. Queue khaali ho gayi aur destination nahi mila → `false`.

`n` aur edges 2 · 10^5 tak hain: ek lambi chain pe recursive DFS stack overflow kar sakta hai, isliye iterative BFS. Time: O(V + E). Space: O(V + E). Union-Find (`find(source) == find(destination)`) bhi chalega — [Graphs II](#/topic/dsa-19).

```java
class Solution {
    public boolean validPath(int n, int[][] edges, int source, int destination) {
        List<List<Integer>> adj = new ArrayList<>();
        for (int i = 0; i < n; i++) adj.add(new ArrayList<>());
        for (int[] e : edges) {                            // undirected: add both ways
            adj.get(e[0]).add(e[1]);
            adj.get(e[1]).add(e[0]);
        }
        boolean[] seen = new boolean[n];
        ArrayDeque<Integer> q = new ArrayDeque<>();
        q.offer(source);
        seen[source] = true;
        while (!q.isEmpty()) {
            int u = q.poll();
            if (u == destination) return true;
            for (int v : adj.get(u)) {
                if (!seen[v]) {
                    seen[v] = true;                        // mark when enqueuing
                    q.offer(v);
                }
            }
        }
        return false;
    }
}
```
:::

::: practice shortest-path-in-binary-matrix
@hint
Unweighted grid mein shortest path = level-order BFS. Bas neighbours 4 nahi, 8 hain (diagonals bhi). Start ya end cell hi blocked ho toh?
@approach
8-direction level BFS.

1. `grid[0][0]` ya `grid[n-1][n-1]` `1` hai → `-1`.
2. `(0, 0)` enqueue karo aur use `1` karke visited mark karo. `len = 1`, kyunki path ki length cells mein ginni hai aur start cell bhi count hota hai.
3. Level-by-level: har cell ke 8 neighbours (`dr, dc ∈ {-1, 0, 1}`); andar ho aur `0` ho → `1` mark karo, enqueue.
4. Poll karte waqt `(n-1, n-1)` mila → `len` return. Har level ke baad `len++`.
5. Queue khatam → `-1`.

Time: O(n²) — har cell ek baar. Space: O(n²) queue. (Visited ke liye grid hi badal di; interview mein pooch lo ki input modify karna allowed hai, warna alag `boolean[][]` rakho.)

```java
class Solution {
    public int shortestPathBinaryMatrix(int[][] grid) {
        int n = grid.length;
        if (grid[0][0] == 1 || grid[n - 1][n - 1] == 1) return -1;
        ArrayDeque<int[]> q = new ArrayDeque<>();
        q.offer(new int[]{0, 0});
        grid[0][0] = 1;                                    // visited
        int len = 1;                                       // path length counts cells
        while (!q.isEmpty()) {
            for (int size = q.size(); size > 0; size--) {
                int[] cur = q.poll();
                if (cur[0] == n - 1 && cur[1] == n - 1) return len;
                for (int dr = -1; dr <= 1; dr++) {
                    for (int dc = -1; dc <= 1; dc++) {     // 8 directions (0,0 is already visited)
                        int r = cur[0] + dr, c = cur[1] + dc;
                        if (r < 0 || c < 0 || r >= n || c >= n || grid[r][c] != 0) continue;
                        grid[r][c] = 1;
                        q.offer(new int[]{r, c});
                    }
                }
            }
            len++;
        }
        return -1;
    }
}
```
:::

::: practice is-graph-bipartite
@hint
Do rangon se graph rango: har edge ke dono sire alag rang ke hon. Kab fail hoga? Aur ye mat maan lo ki graph connected hai.
@approach
BFS 2-colouring, har component ke liye.

1. `color[]`: `0` = abhi nahi ranga, `1` / `-1` = do groups.
2. Har node `s` jo uncoloured hai: `color[s] = 1` aur BFS shuru (naya component).
3. Poll `u`; har neighbour `v`: uncoloured → `color[v] = -color[u]`, enqueue. Same rang mila → `false` (odd cycle hai).
4. Saare components bina conflict ke rang gaye → `true`.

Time: O(V + E). Space: O(V). Sirf node 0 se BFS chalana common bug hai — disconnected pieces chhoot jaate hain.

```java
class Solution {
    public boolean isBipartite(int[][] graph) {
        int n = graph.length;
        int[] color = new int[n];                          // 0 = uncoloured, 1 / -1 = the two sides
        for (int s = 0; s < n; s++) {
            if (color[s] != 0) continue;
            color[s] = 1;                                  // new component
            ArrayDeque<Integer> q = new ArrayDeque<>();
            q.offer(s);
            while (!q.isEmpty()) {
                int u = q.poll();
                for (int v : graph[u]) {
                    if (color[v] == 0) {
                        color[v] = -color[u];
                        q.offer(v);
                    } else if (color[v] == color[u]) {
                        return false;                      // edge inside one side: odd cycle
                    }
                }
            }
        }
        return true;
    }
}
```
:::

::: practice open-the-lock
@hint
Har lock combination ek node hai, aur ek wheel ko ek click ghumana ek edge. Minimum moves → kaunsa traversal? Dead ends ko graph mein kaise treat karoge?
@approach
BFS on state space (sirf 10^4 states).

1. `seen` set mein pehle hi saare dead ends daal do — woh deewar hain, wahan kabhi nahi jaana. `"0000"` khud dead end hai → `-1`.
2. `"0000"` se level BFS. Poll pe `target` mila → `moves`.
3. Har state ke 8 neighbours: 4 wheels × (+1, −1). Wrap-around (`9 → 0`, `0 → 9`) ke liye `(d + 1) % 10` aur `(d + 9) % 10`.
4. `seen.add(next)` true lautaye tabhi enqueue (add hi visited mark hai).

Time: O(10^4 · 8 · 4) — har state ek baar, 8 neighbours, har string banana O(4). Space: O(10^4). Bidirectional BFS (dono sides se) isse aur tez karta hai, par zaroori nahi.

```java
class Solution {
    public int openLock(String[] deadends, String target) {
        Set<String> seen = new HashSet<>(Arrays.asList(deadends)); // dead ends act as walls
        if (seen.contains("0000")) return -1;
        ArrayDeque<String> q = new ArrayDeque<>();
        q.offer("0000");
        seen.add("0000");
        int moves = 0;
        while (!q.isEmpty()) {
            for (int size = q.size(); size > 0; size--) {
                String cur = q.poll();
                if (cur.equals(target)) return moves;
                char[] s = cur.toCharArray();
                for (int i = 0; i < 4; i++) {
                    char orig = s[i];
                    for (int delta : new int[]{1, 9}) {    // +1 or -1 (mod 10)
                        s[i] = (char) ('0' + (orig - '0' + delta) % 10);
                        String next = new String(s);
                        if (seen.add(next)) q.offer(next);
                    }
                    s[i] = orig;
                }
            }
            moves++;
        }
        return -1;
    }
}
```
:::

::: practice snakes-and-ladders
@hint
Board ko bhool jao: squares 1..n² ek line hain, aur har square se agle 6 squares tak edge (dice). Asli dikkat square number se `(row, col)` nikalna hai, kyunki rows zig-zag chalti hain.
@approach
BFS on squares + coordinate conversion.

1. `jumpOf(s)`: `idx = s − 1`, `rowFromBottom = idx / n`, `col = idx % n`. `rowFromBottom` odd hai toh woh row right-to-left chalti hai → `col = n − 1 − col`. Asli row = `n − 1 − rowFromBottom`.
2. Square 1 se level BFS; level = dice throws.
3. Har `cur` ke liye `next` = `cur + 1 .. min(cur + 6, n²)`. Wahan snake/ladder hai (`-1` nahi) toh jahan woh le jaaye wahin utro — sirf ek jump, chain nahi.
4. Visited us square pe lagao jahan tum actually khade ho (jump ke baad wala).
5. Poll pe `n²` mila → moves. Queue khatam → `-1`.

Time: O(n² · 6). Space: O(n²).

```java
class Solution {
    public int snakesAndLadders(int[][] board) {
        int n = board.length, target = n * n;
        boolean[] seen = new boolean[target + 1];
        ArrayDeque<Integer> q = new ArrayDeque<>();
        q.offer(1);
        seen[1] = true;
        int moves = 0;
        while (!q.isEmpty()) {
            for (int size = q.size(); size > 0; size--) {
                int cur = q.poll();
                if (cur == target) return moves;
                for (int next = cur + 1; next <= Math.min(cur + 6, target); next++) {
                    int jump = jumpOf(board, next);
                    int land = jump == -1 ? next : jump;   // take the snake/ladder once, no chaining
                    if (!seen[land]) {
                        seen[land] = true;
                        q.offer(land);
                    }
                }
            }
            moves++;
        }
        return -1;
    }

    // Square label (1-based, zig-zag from the bottom-left) -> board value.
    private int jumpOf(int[][] board, int square) {
        int n = board.length, idx = square - 1;
        int rowFromBottom = idx / n, col = idx % n;
        if (rowFromBottom % 2 == 1) col = n - 1 - col;     // odd rows run right to left
        return board[n - 1 - rowFromBottom][col];
    }
}
```
:::

::: practice count-sub-islands
@hint
`grid2` ke har island ko flood fill karo aur saath mein ek flag rakho: kya iska har cell `grid1` mein bhi land hai? Flag false hone ke baad bhi fill beech mein mat roko — socho kyun.
@approach
Grid flood fill + validity flag.

1. `grid2` scan karo; `1` mila toh poora island sink karo, aur har cell pe check karo ki `grid1` mein bhi `1` hai. Ek bhi nahi → `sub = false`.
2. Fill khatam aur `sub` true → `count++`.
3. Bura cell milne pe bhi island poora sink karna zaroori hai; warna bacha hua hissa baad mein alag island ban ke count ho sakta hai. Recursive version mein isliye `ok &= dfs(...)` (non-short-circuit) likhte hain — `ok && dfs(...)` pehle false ke baad baaki calls skip kar deta hai.

Grid 500 × 500 tak hai: recursion depth 2.5 lakh tak ja sakti hai, jo normal JVM stack (~1 MB) pe `StackOverflowError` deti hai. Isliye neeche explicit stack wala iterative fill hai. Time: O(m · n). Space: O(m · n).

```java
class Solution {
    private static final int[][] DIRS = {{1, 0}, {-1, 0}, {0, 1}, {0, -1}};

    public int countSubIslands(int[][] grid1, int[][] grid2) {
        int m = grid2.length, n = grid2[0].length, count = 0;
        ArrayDeque<int[]> stack = new ArrayDeque<>();
        for (int r = 0; r < m; r++) {
            for (int c = 0; c < n; c++) {
                if (grid2[r][c] != 1) continue;
                boolean sub = true;                        // every cell so far is land in grid1
                grid2[r][c] = 0;
                stack.push(new int[]{r, c});
                while (!stack.isEmpty()) {                 // sink the whole island, even after a failure
                    int[] cur = stack.pop();
                    if (grid1[cur[0]][cur[1]] == 0) sub = false;
                    for (int[] d : DIRS) {
                        int nr = cur[0] + d[0], nc = cur[1] + d[1];
                        if (nr < 0 || nc < 0 || nr >= m || nc >= n || grid2[nr][nc] != 1) continue;
                        grid2[nr][nc] = 0;
                        stack.push(new int[]{nr, nc});
                    }
                }
                if (sub) count++;
            }
        }
        return count;
    }
}
```
:::

::: practice keys-and-rooms
@hint
Room = node, key = directed edge. Room 0 se kitne rooms tak pahunch sakte ho, bas yahi ginna hai.
@approach
Reachability (iterative DFS with a stack).

1. `seen[0] = true`, stack mein 0.
2. Pop `room`, `visited++`; uski har key `k` ke liye `!seen[k]` → mark + push.
3. End mein `visited == n`?

Time: O(rooms + total keys) = O(V + E). Space: O(V). Recursive DFS bhi utna hi chhota hai; yahan iterative version dikhaya hai taaki dono haath mein rahein.

```java
class Solution {
    public boolean canVisitAllRooms(List<List<Integer>> rooms) {
        boolean[] seen = new boolean[rooms.size()];
        ArrayDeque<Integer> stack = new ArrayDeque<>();
        stack.push(0);
        seen[0] = true;
        int visited = 0;
        while (!stack.isEmpty()) {
            int room = stack.pop();
            visited++;
            for (int key : rooms.get(room)) {
                if (!seen[key]) {
                    seen[key] = true;
                    stack.push(key);
                }
            }
        }
        return visited == rooms.size();
    }
}
```
:::

::: practice number-of-enclaves
@hint
Jo land cell chal ke boundary tak pahunch sakta hai, woh enclave nahi hai. Toh pehle boundary se shuru karke kya mita doge?
@approach
Border-first flood fill (Surrounded Regions wala trick).

1. Chaaron boundaries ke saare land cells ko `0` karke stack mein daalo — ye sab bahar nikal sakte hain.
2. Unse flood fill karke har juda hua land cell bhi `0` kar do (ek saath saare border cells se: multi-source).
3. Ab jo `1` bache, woh kabhi boundary tak nahi pahunch sakte. Unhe gin lo.

Grid 500 × 500 tak hai, toh recursion ki jagah explicit stack (Count Sub Islands wali wajah). Time: O(m · n). Space: O(m · n).

```java
class Solution {
    public int numEnclaves(int[][] grid) {
        int m = grid.length, n = grid[0].length;
        ArrayDeque<int[]> stack = new ArrayDeque<>();
        for (int r = 0; r < m; r++) {
            for (int c = 0; c < n; c++) {
                boolean border = r == 0 || c == 0 || r == m - 1 || c == n - 1;
                if (border && grid[r][c] == 1) {
                    grid[r][c] = 0;                        // can walk off: not an enclave
                    stack.push(new int[]{r, c});
                }
            }
        }
        int[][] dirs = {{1, 0}, {-1, 0}, {0, 1}, {0, -1}};
        while (!stack.isEmpty()) {                         // sink everything reachable from the border
            int[] cur = stack.pop();
            for (int[] d : dirs) {
                int nr = cur[0] + d[0], nc = cur[1] + d[1];
                if (nr < 0 || nc < 0 || nr >= m || nc >= n || grid[nr][nc] != 1) continue;
                grid[nr][nc] = 0;
                stack.push(new int[]{nr, nc});
            }
        }
        int count = 0;
        for (int[] row : grid) {
            for (int v : row) count += v;                  // land left = enclave cells
        }
        return count;
    }
}
```
:::

::: practice nearest-exit-from-entrance-in-maze
@hint
Entrance se level BFS. Exit = boundary pe khaali cell — lekin entrance khud boundary pe ho sakti hai, aur woh exit nahi ginti.
@approach
Level BFS on grid, exit check enqueue ke waqt.

1. Entrance enqueue karo aur use `'+'` karke visited mark karo.
2. Har level pe pehle `steps++`; har cell ke 4 neighbours mein bahar wale ya `'+'` wale skip.
3. Neighbour boundary pe hai → wahi nearest exit, `steps` return. Entrance pehle hi mark ho chuki hai, isliye woh kabhi exit nahi ginegi.
4. Warna mark + enqueue. Queue khatam → `-1`.

Time: O(m · n). Space: O(m · n).

```java
class Solution {
    public int nearestExit(char[][] maze, int[] entrance) {
        int m = maze.length, n = maze[0].length;
        int[][] dirs = {{1, 0}, {-1, 0}, {0, 1}, {0, -1}};
        ArrayDeque<int[]> q = new ArrayDeque<>();
        q.offer(entrance);
        maze[entrance[0]][entrance[1]] = '+';              // visited; also never counts as an exit
        int steps = 0;
        while (!q.isEmpty()) {
            steps++;
            for (int size = q.size(); size > 0; size--) {
                int[] cur = q.poll();
                for (int[] d : dirs) {
                    int r = cur[0] + d[0], c = cur[1] + d[1];
                    if (r < 0 || c < 0 || r >= m || c >= n || maze[r][c] == '+') continue;
                    if (r == 0 || c == 0 || r == m - 1 || c == n - 1) return steps; // empty border cell
                    maze[r][c] = '+';
                    q.offer(new int[]{r, c});
                }
            }
        }
        return -1;
    }
}
```
:::

::: practice island-perimeter
@hint
Traversal ki zaroorat hi nahi. Har land cell 4 sides laata hai; do land cells jab ek doosre ko chhoote hain toh kitni sides gayab hoti hain?
@approach
Counting.

1. `land` = land cells, `shared` = adjacent land pairs. Double counting se bachne ke liye har cell ka sirf neeche wala aur right wala neighbour dekho.
2. Har shared edge dono cells ki ek-ek side chhupa deta hai → answer `4 · land − 2 · shared`.

Time: O(m · n). Space: O(1). (DFS bhi chalega: land cell ki jo side paani ya grid ke bahar khulti hai, woh +1.)

```java
class Solution {
    public int islandPerimeter(int[][] grid) {
        int land = 0, shared = 0;
        for (int r = 0; r < grid.length; r++) {
            for (int c = 0; c < grid[0].length; c++) {
                if (grid[r][c] == 0) continue;
                land++;
                if (r + 1 < grid.length && grid[r + 1][c] == 1) shared++;     // pair with the cell below
                if (c + 1 < grid[0].length && grid[r][c + 1] == 1) shared++;  // pair with the cell right
            }
        }
        return 4 * land - 2 * shared;                      // each shared edge hides two sides
    }
}
```
:::

::: practice number-of-closed-islands
@hint
Dhyaan se padho: yahan `0` land hai aur `1` paani. Closed island boundary ko nahi chhoota. Toh boundary se kya hata doge?
@approach
Border fill, phir normal island count.

1. Chaaron boundaries ke har `0` cell se flood fill karke us region ko `1` (paani) bana do — ye islands closed ho hi nahi sakte.
2. Ab andar ke cells scan karo; har `0` pe `count++` aur flood fill (Number of Islands jaisa).

Time: O(m · n). Space: O(m · n) recursion worst case (grid 100 × 100 tak, toh recursion safe). Ek-pass alternative: DFS se `boolean closed` lautao (boundary chhua toh false), Count Sub Islands jaisa non-short-circuit `&` lagao.

```java
class Solution {
    public int closedIsland(int[][] grid) {
        int m = grid.length, n = grid[0].length;
        for (int r = 0; r < m; r++) {                      // border land can never be closed
            fill(grid, r, 0);
            fill(grid, r, n - 1);
        }
        for (int c = 0; c < n; c++) {
            fill(grid, 0, c);
            fill(grid, m - 1, c);
        }
        int count = 0;
        for (int r = 1; r < m - 1; r++) {
            for (int c = 1; c < n - 1; c++) {
                if (grid[r][c] == 0) {
                    count++;
                    fill(grid, r, c);
                }
            }
        }
        return count;
    }

    // Turns the whole land (0) region at (r, c) into water (1).
    private void fill(int[][] grid, int r, int c) {
        if (r < 0 || c < 0 || r >= grid.length || c >= grid[0].length || grid[r][c] != 0) return;
        grid[r][c] = 1;
        fill(grid, r + 1, c);
        fill(grid, r - 1, c);
        fill(grid, r, c + 1);
        fill(grid, r, c - 1);
    }
}
```
:::

::: practice as-far-from-land-as-possible
@hint
Har paani cell se nearest land dhoondhna matlab bahut saare BFS. Ulta karo: saari land ek saath phailao. Jo paani sabse aakhir mein bhige, wahi answer.
@approach
Multi-source BFS from all land.

1. Saare land cells queue mein (level 0). Queue khaali hai (land nahi) ya poori grid land hai (paani nahi) → `-1`.
2. Level BFS; paani cell pe pahuncho toh use `1` mark karo (visited) aur enqueue.
3. Har level shuru hote hi `dist++`. Aakhri level ka number hi answer.

Grid mein koi obstacle nahi hai, isliye 4-direction BFS distance exactly Manhattan distance hai. Time: O(n²). Space: O(n²).

```java
class Solution {
    public int maxDistance(int[][] grid) {
        int n = grid.length;
        ArrayDeque<int[]> q = new ArrayDeque<>();
        for (int r = 0; r < n; r++) {
            for (int c = 0; c < n; c++) {
                if (grid[r][c] == 1) q.offer(new int[]{r, c});   // all land cells are sources
            }
        }
        if (q.isEmpty() || q.size() == n * n) return -1;        // no land, or no water
        int[][] dirs = {{1, 0}, {-1, 0}, {0, 1}, {0, -1}};
        int dist = -1;
        while (!q.isEmpty()) {
            dist++;                                              // level number of this wave
            for (int size = q.size(); size > 0; size--) {
                int[] cur = q.poll();
                for (int[] d : dirs) {
                    int r = cur[0] + d[0], c = cur[1] + d[1];
                    if (r < 0 || c < 0 || r >= n || c >= n || grid[r][c] != 0) continue;
                    grid[r][c] = 1;                              // reached
                    q.offer(new int[]{r, c});
                }
            }
        }
        return dist;
    }
}
```
:::

::: practice minimum-genetic-mutation
@hint
Word Ladder ka chhota bhai: har gene ek node, ek character badalna ek edge, aur beech ka har gene bank mein hona chahiye.
@approach
BFS on state space.

1. `valid` = bank ka set. `startGene` se level BFS, `seen` set ke saath.
2. Poll pe `endGene` mila → steps.
3. Har position (8) pe baaki 3 letters (`A C G T` mein se) try karo; naya gene `valid` mein hai aur `seen.add` true → enqueue.
4. Queue khatam → `-1` (agar `endGene` bank mein hi nahi hai, toh bhi yahin aaoge).

Time: O(B · 8 · 3 · 8), B = bank size (har state ek baar, 24 neighbours, har string banana O(8)). Space: O(B). Bank chhota hai (≤ 10), toh har pair ka difference gin ke graph banana bhi chalega.

```java
class Solution {
    public int minMutation(String startGene, String endGene, String[] bank) {
        Set<String> valid = new HashSet<>(Arrays.asList(bank));
        char[] letters = {'A', 'C', 'G', 'T'};
        Set<String> seen = new HashSet<>();
        ArrayDeque<String> q = new ArrayDeque<>();
        q.offer(startGene);
        seen.add(startGene);
        int steps = 0;
        while (!q.isEmpty()) {
            for (int size = q.size(); size > 0; size--) {
                String cur = q.poll();
                if (cur.equals(endGene)) return steps;
                char[] s = cur.toCharArray();
                for (int i = 0; i < s.length; i++) {
                    char orig = s[i];
                    for (char ch : letters) {
                        if (ch == orig) continue;
                        s[i] = ch;
                        String next = new String(s);
                        if (valid.contains(next) && seen.add(next)) q.offer(next);
                    }
                    s[i] = orig;
                }
            }
            steps++;
        }
        return -1;
    }
}
```
:::

::: practice all-paths-from-source-to-target
@hint
Graph DAG hai — cycle hai hi nahi, toh visited set chahiye? Saare paths chahiye, toh Backtracking wala path add/remove yaad karo.
@approach
DFS + backtracking on a DAG.

1. `path = [0]`, `dfs(0)`.
2. `u == n − 1` → path ki copy record karo.
3. Har `v` in `graph[u]`: add, `dfs(v)`, remove.
4. Visited nahi lagaya: DAG mein cycle nahi hai, aur ek node alag-alag paths mein dobara aana hi chahiye. (Cycle wale graph mein ye code infinite loop karta.)

Time: O(2^n · n) — paths ki ginti exponential ho sakti hai, har copy O(n). Space: O(n) depth (output alag).

```java
class Solution {
    public List<List<Integer>> allPathsSourceTarget(int[][] graph) {
        List<List<Integer>> res = new ArrayList<>();
        List<Integer> path = new ArrayList<>();
        path.add(0);
        dfs(graph, 0, path, res);
        return res;
    }

    private void dfs(int[][] graph, int u, List<Integer> path, List<List<Integer>> res) {
        if (u == graph.length - 1) {
            res.add(new ArrayList<>(path));                // copy, not the live list
            return;
        }
        for (int v : graph[u]) {                           // DAG: no visited set needed
            path.add(v);
            dfs(graph, v, path, res);
            path.remove(path.size() - 1);
        }
    }
}
```
:::

::: practice find-the-town-judge
@hint
Judge ki in-degree kya hogi aur out-degree kya? Dono ko ek hi number mein jod sakte ho.
@approach
In-degree minus out-degree.

1. `score[]` (1-indexed). Har `[a, b]`: `score[a]--` (a ne kisi pe trust kiya), `score[b]++`.
2. Jiska `score == n − 1`, woh judge; koi nahi → `-1`.

Ye kaafi kyun hai: in-degree max `n − 1` ho sakti hai (khud pe trust nahi, pairs unique), toh `in − out = n − 1` tabhi hoga jab `in = n − 1` aur `out = 0`. Time: O(n + trust.length). Space: O(n).

```java
class Solution {
    public int findJudge(int n, int[][] trust) {
        int[] score = new int[n + 1];                      // in-degree minus out-degree
        for (int[] t : trust) {
            score[t[0]]--;
            score[t[1]]++;
        }
        for (int i = 1; i <= n; i++) {
            if (score[i] == n - 1) return i;               // trusted by all others, trusts nobody
        }
        return -1;
    }
}
```
:::

::: practice find-center-of-star-graph
@hint
Center har edge mein hota hai. Toh kitne edges dekhne ki zaroorat hai?
@approach
Degree observation.

Center har edge ka ek sira hai, aur har leaf sirf ek edge mein aata hai. Toh pehle do edges mein jo node common hai, wahi center. Time: O(1). Space: O(1). (Degree gin ke jiska degree `n − 1` ho use dhoondhna bhi sahi hai, par woh O(n) hai.)

```java
class Solution {
    public int findCenter(int[][] edges) {
        int a = edges[0][0], b = edges[0][1];
        return (a == edges[1][0] || a == edges[1][1]) ? a : b;  // the node shared by two edges
    }
}
```
:::

::: practice reorder-routes-to-make-all-paths-lead-to-the-city-zero
@hint
Roads ko undirected maan ke city 0 se traverse karo, par har edge pe yaad rakho ki asli direction kya thi. 0 se door jaane wali road ko ulta karna padega.
@approach
Traversal from 0 with edge-direction flags.

1. Har road `a → b` ke liye `adj[a]` mein `(b, 1)` daalo: hum a se b ki taraf chalein (0 se door) aur road bhi usi taraf ho → flip lagega. `adj[b]` mein `(a, 0)`: ye road pehle se 0 ki taraf hai.
2. City 0 se traversal (DFS ya BFS, order matter nahi karta). Har naye neighbour pe `flips += cost`.
3. Graph tree hai, toh har road exactly ek baar traverse hoti hai, aur hamesha 0 se bahar ki taraf.

Time: O(n). Space: O(n). n 5 · 10^4 tak hai aur tree ek lambi chain ho sakta hai, isliye code mein explicit stack (iterative DFS).

```java
class Solution {
    public int minReorder(int n, int[][] connections) {
        List<List<int[]>> adj = new ArrayList<>();
        for (int i = 0; i < n; i++) adj.add(new ArrayList<>());
        for (int[] e : connections) {
            adj.get(e[0]).add(new int[]{e[1], 1});         // real road e0 -> e1: walking it outward needs a flip
            adj.get(e[1]).add(new int[]{e[0], 0});         // reverse view: already points toward 0
        }
        boolean[] seen = new boolean[n];
        ArrayDeque<Integer> stack = new ArrayDeque<>();
        stack.push(0);
        seen[0] = true;
        int flips = 0;
        while (!stack.isEmpty()) {
            int u = stack.pop();
            for (int[] e : adj.get(u)) {
                if (seen[e[0]]) continue;
                seen[e[0]] = true;
                flips += e[1];
                stack.push(e[0]);
            }
        }
        return flips;
    }
}
```
:::

::: practice shortest-bridge
@hint
Do phases: pehle ek island ko poora pehchano (DFS), phir uske saare cells se ek saath paani mein phailo jab tak doosra island na chhoo lo.
@approach
DFS mark + multi-source BFS.

1. Pehla `1` dhoondho; DFS se us poore island ko `2` paint karo aur uska har cell queue mein daalo.
2. Level BFS: neighbour `1` hai → doosra island mil gaya, `flips` return. `0` hai → use `2` karo (ye paani ab hamare pul ka hissa) aur enqueue.
3. Har level ke baad `flips++`. Level k ke paani cells woh hain jahan k cells flip karke pahunche.

Time: O(n²). Space: O(n²). (n ≤ 100, toh DFS recursion depth 10^4 tak — safe.)

```java
class Solution {
    private static final int[][] DIRS = {{1, 0}, {-1, 0}, {0, 1}, {0, -1}};

    public int shortestBridge(int[][] grid) {
        int n = grid.length;
        ArrayDeque<int[]> q = new ArrayDeque<>();
        boolean found = false;
        for (int r = 0; r < n && !found; r++) {
            for (int c = 0; c < n && !found; c++) {
                if (grid[r][c] == 1) {
                    mark(grid, r, c, q);                   // phase 1: the first island
                    found = true;
                }
            }
        }
        int flips = 0;
        while (!q.isEmpty()) {                             // phase 2: grow it over water
            for (int size = q.size(); size > 0; size--) {
                int[] cur = q.poll();
                for (int[] d : DIRS) {
                    int r = cur[0] + d[0], c = cur[1] + d[1];
                    if (r < 0 || c < 0 || r >= n || c >= n || grid[r][c] == 2) continue;
                    if (grid[r][c] == 1) return flips;     // touched the second island
                    grid[r][c] = 2;                        // this water joins the bridge side
                    q.offer(new int[]{r, c});
                }
            }
            flips++;
        }
        return -1;                                         // not reached: input has two islands
    }

    // Paints one island with 2 and puts every cell of it in the BFS queue.
    private void mark(int[][] grid, int r, int c, ArrayDeque<int[]> q) {
        if (r < 0 || c < 0 || r >= grid.length || c >= grid.length || grid[r][c] != 1) return;
        grid[r][c] = 2;
        q.offer(new int[]{r, c});
        for (int[] d : DIRS) mark(grid, r + d[0], c + d[1], q);
    }
}
```
:::

::: practice possible-bipartition
@hint
Do log ek doosre ko dislike karte hain = unke beech edge. Do groups mein baantna = graph ko do rangon se rangna.
@approach
Is Graph Bipartite jaisa hi, bas graph khud banana hai.

1. Adjacency list (1-indexed, undirected): har `[a, b]` dono taraf.
2. Har uncoloured person se BFS; neighbour uncoloured → opposite rang, same rang → `false`.
3. Saare components bina conflict ke → `true`.

Time: O(n + dislikes). Space: O(n + dislikes). Union-Find alternative: har person ke saare dushmanon ko aapas mein union karo; agar person khud kisi dushman ke set mein nikla → `false` ([Graphs II](#/topic/dsa-19)).

```java
class Solution {
    public boolean possibleBipartition(int n, int[][] dislikes) {
        List<List<Integer>> adj = new ArrayList<>();
        for (int i = 0; i <= n; i++) adj.add(new ArrayList<>());
        for (int[] d : dislikes) {
            adj.get(d[0]).add(d[1]);
            adj.get(d[1]).add(d[0]);
        }
        int[] color = new int[n + 1];                      // 0 = unassigned, 1 / -1 = the two groups
        for (int s = 1; s <= n; s++) {
            if (color[s] != 0) continue;
            color[s] = 1;
            ArrayDeque<Integer> q = new ArrayDeque<>();
            q.offer(s);
            while (!q.isEmpty()) {
                int u = q.poll();
                for (int v : adj.get(u)) {
                    if (color[v] == 0) {
                        color[v] = -color[u];
                        q.offer(v);
                    } else if (color[v] == color[u]) {
                        return false;                      // two people who dislike each other, same group
                    }
                }
            }
        }
        return true;
    }
}
```
:::

::: practice detonate-the-maximum-bombs
@hint
Bomb A agar B ko phodta hai, toh B bhi A ko phode — zaroori nahi (radius alag hai). Toh graph kis type ka hai? n chhota hai: har bomb se start karke dekh lo.
@approach
Directed graph + DFS from every node.

1. Edge `i → j` tab jab `dx² + dy² ≤ r_i²`. Square root se bacho, aur **long** use karo: coordinates aur radius 10^5 tak hain, square 10^10 — int overflow.
2. Har bomb `s` se fresh `seen` ke saath DFS/BFS chalao aur reach hue bombs gino.
3. Max return.

Union-Find yahan galat hai: woh edges ko undirected maan leta hai, jabki A → B ka matlab B → A nahi. Time: O(n³) worst (n traversals, har ek O(n²) edges). Space: O(n²).

```java
class Solution {
    public int maximumDetonation(int[][] bombs) {
        int n = bombs.length;
        List<List<Integer>> adj = new ArrayList<>();
        for (int i = 0; i < n; i++) {
            adj.add(new ArrayList<>());
            long r = bombs[i][2];
            for (int j = 0; j < n; j++) {
                if (i == j) continue;
                long dx = bombs[i][0] - bombs[j][0], dy = bombs[i][1] - bombs[j][1];
                if (dx * dx + dy * dy <= r * r) adj.get(i).add(j); // i's blast reaches j (one way)
            }
        }
        int best = 0;
        for (int s = 0; s < n; s++) {
            boolean[] seen = new boolean[n];               // fresh for every start
            ArrayDeque<Integer> stack = new ArrayDeque<>();
            stack.push(s);
            seen[s] = true;
            int count = 0;
            while (!stack.isEmpty()) {
                int u = stack.pop();
                count++;
                for (int v : adj.get(u)) {
                    if (!seen[v]) {
                        seen[v] = true;
                        stack.push(v);
                    }
                }
            }
            best = Math.max(best, count);
        }
        return best;
    }
}
```
:::

::: practice jump-game-iii
@hint
Har index ek node hai, aur `i + arr[i]` aur `i − arr[i]` uske do neighbours. Kya `start` se kisi `0` value wale index tak pahunch sakte ho?
@approach
BFS on indices.

1. `start` enqueue + seen.
2. Poll `i`: `arr[i] == 0` → `true`.
3. `i + arr[i]` aur `i − arr[i]` range mein hon aur unseen hon toh mark + enqueue.
4. Queue khatam → `false`.

Visited zaroori hai — bina uske do indices ek doosre pe jump karte hue infinite loop bana dete hain. Time: O(n). Space: O(n).

```java
class Solution {
    public boolean canReach(int[] arr, int start) {
        int n = arr.length;
        boolean[] seen = new boolean[n];
        ArrayDeque<Integer> q = new ArrayDeque<>();
        q.offer(start);
        seen[start] = true;
        while (!q.isEmpty()) {
            int i = q.poll();
            if (arr[i] == 0) return true;
            for (int j : new int[]{i + arr[i], i - arr[i]}) {   // the two jumps
                if (j >= 0 && j < n && !seen[j]) {
                    seen[j] = true;
                    q.offer(j);
                }
            }
        }
        return false;
    }
}
```
:::

::: practice evaluate-division
@hint
`a / b = 2` ko do directed weighted edges samjho: `a → b` weight 2, `b → a` weight 1/2. Ab `c / d` kya hai, c se d tak ke path ke hisaab se?
@approach
Weighted graph + DFS per query.

1. `graph: Map<String, Map<String, Double>>`; har equation pe dono edges daalo.
2. Query `c / d`: koi bhi variable graph mein nahi hai → `-1.0` (unknown `x / x` ke liye bhi yahi).
3. Warna `dfs(c, d, seen)`: `cur == target` → `1.0`. Har unvisited neighbour pe recurse; result `-1` nahi aaya toh `weight × result` return. Path ke weights ka product hi `c / d` hai (`a/b · b/c = a/c`).

Values positive hain, isliye `-1` ko "path nahi mila" ka signal maanna safe hai. Time: O(Q · (V + E)). Space: O(V + E). Weighted Union-Find (har node ka apne root ke saath ratio) bhi classic approach hai.

```java
class Solution {
    public double[] calcEquation(List<List<String>> equations, double[] values, List<List<String>> queries) {
        Map<String, Map<String, Double>> graph = new HashMap<>();
        for (int i = 0; i < values.length; i++) {
            String a = equations.get(i).get(0), b = equations.get(i).get(1);
            graph.computeIfAbsent(a, k -> new HashMap<>()).put(b, values[i]);        // a / b = v
            graph.computeIfAbsent(b, k -> new HashMap<>()).put(a, 1.0 / values[i]);  // b / a = 1 / v
        }
        double[] res = new double[queries.size()];
        for (int i = 0; i < res.length; i++) {
            String c = queries.get(i).get(0), d = queries.get(i).get(1);
            if (!graph.containsKey(c) || !graph.containsKey(d)) res[i] = -1.0;
            else res[i] = dfs(graph, c, d, new HashSet<>());
        }
        return res;
    }

    // Product of weights on a path cur -> target (that is, cur / target), or -1 if no path.
    private double dfs(Map<String, Map<String, Double>> graph, String cur, String target, Set<String> seen) {
        if (cur.equals(target)) return 1.0;
        seen.add(cur);
        for (Map.Entry<String, Double> e : graph.get(cur).entrySet()) {
            if (seen.contains(e.getKey())) continue;
            double rest = dfs(graph, e.getKey(), target, seen);
            if (rest != -1.0) return e.getValue() * rest;
        }
        return -1.0;
    }
}
```
:::

::: practice bus-routes
@hint
Stops pe BFS karoge toh ek bus ke saare stops aapas mein jud jaate hain — edges bahut ho jaate hain. Gin kya rahe ho: stops ya buses? BFS ka ek level usi ko banao.
@approach
BFS where each level = one more bus.

1. `source == target` → `0`.
2. Map banao: stop → us stop se guzarne wali buses.
3. Source ki saari buses queue mein (level 1) aur `busTaken` mark.
4. Level BFS: har bus ke har stop pe — `target` hai toh current bus count return. Stop pehli baar dekha (`stopSeen`) toh us stop ki har untaken bus mark + enqueue.
5. Queue khatam → `-1`.

`stopSeen` zaroori hai: warna ek popular stop har baar apni saari buses dobara scan karta. Is tarah har bus ek baar process hoti hai aur har stop ek baar expand. Time: O(S), S = saare routes ki total length. Space: O(S).

```java
class Solution {
    public int numBusesToDestination(int[][] routes, int source, int target) {
        if (source == target) return 0;
        Map<Integer, List<Integer>> busesAt = new HashMap<>();   // stop -> buses that stop there
        for (int b = 0; b < routes.length; b++) {
            for (int stop : routes[b]) busesAt.computeIfAbsent(stop, k -> new ArrayList<>()).add(b);
        }
        if (!busesAt.containsKey(source) || !busesAt.containsKey(target)) return -1;
        boolean[] busTaken = new boolean[routes.length];
        Set<Integer> stopSeen = new HashSet<>();
        ArrayDeque<Integer> q = new ArrayDeque<>();
        for (int b : busesAt.get(source)) {
            busTaken[b] = true;
            q.offer(b);
        }
        stopSeen.add(source);
        int buses = 1;
        while (!q.isEmpty()) {
            for (int size = q.size(); size > 0; size--) {
                int b = q.poll();
                for (int stop : routes[b]) {
                    if (stop == target) return buses;
                    if (!stopSeen.add(stop)) continue;         // buses at this stop already queued
                    for (int nb : busesAt.get(stop)) {
                        if (!busTaken[nb]) {
                            busTaken[nb] = true;
                            q.offer(nb);
                        }
                    }
                }
            }
            buses++;
        }
        return -1;
    }
}
```
:::

::: practice making-a-large-island
@hint
Har `0` ko flip karke dobara poora flood fill karoge toh O(n⁴). Pehle har island ko ek id aur size de do. Phir ek `0` flip karne se kitna bada island banega, sirf uske 4 neighbours se pata chal jaata hai.
@approach
Label islands, then try each 0.

1. Har island ko flood fill se unique id (2, 3, ...) do aur `size[id]` store karo. Sabse bada island bhi `best` mein rakho (agar flip karne ko koi `0` hi nahi hai).
2. Har `0` cell: 4 neighbours ke **distinct** ids ka set banao. `total = 1 + un ids ke sizes ka sum`.
3. `best = max(best, total)`.

Distinct zaroori hai: ek hi island `0` ko do taraf se chhoo sakta hai, usko do baar mat jodo. n 500 tak hai, toh flood fill explicit stack se (recursion overflow kar sakti hai). Time: O(n²). Space: O(n²).

```java
class Solution {
    private static final int[][] DIRS = {{1, 0}, {-1, 0}, {0, 1}, {0, -1}};

    public int largestIsland(int[][] grid) {
        int n = grid.length, best = 0;
        List<Integer> size = new ArrayList<>(List.of(0, 0));    // size.get(id); ids start at 2
        for (int r = 0; r < n; r++) {
            for (int c = 0; c < n; c++) {
                if (grid[r][c] == 1) {
                    int area = paint(grid, r, c, size.size());
                    size.add(area);
                    best = Math.max(best, area);           // covers a grid with no 0 to flip
                }
            }
        }
        for (int r = 0; r < n; r++) {
            for (int c = 0; c < n; c++) {
                if (grid[r][c] != 0) continue;
                Set<Integer> ids = new HashSet<>();        // distinct neighbouring islands
                for (int[] d : DIRS) {
                    int nr = r + d[0], nc = c + d[1];
                    if (nr >= 0 && nc >= 0 && nr < n && nc < n && grid[nr][nc] > 1) ids.add(grid[nr][nc]);
                }
                int total = 1;                             // the flipped cell itself
                for (int id : ids) total += size.get(id);
                best = Math.max(best, total);
            }
        }
        return best;
    }

    // Iterative flood fill: paints one island with id and returns its area.
    private int paint(int[][] grid, int r, int c, int id) {
        int n = grid.length, area = 0;
        ArrayDeque<int[]> stack = new ArrayDeque<>();
        grid[r][c] = id;
        stack.push(new int[]{r, c});
        while (!stack.isEmpty()) {
            int[] cur = stack.pop();
            area++;
            for (int[] d : DIRS) {
                int nr = cur[0] + d[0], nc = cur[1] + d[1];
                if (nr < 0 || nc < 0 || nr >= n || nc >= n || grid[nr][nc] != 1) continue;
                grid[nr][nc] = id;
                stack.push(new int[]{nr, nc});
            }
        }
        return area;
    }
}
```
:::

::: practice word-ladder-ii
@hint
Pehle Word Ladder wala BFS, lekin sirf length nahi — har word ke "parents" bhi yaad rakho (pichhle level ke words jinse woh bana). Shortest level pe ruk jao. Ab paths kis taraf se banaoge?
@approach
BFS layers se parent DAG, phir end se DFS (backtracking).

1. `dict` = wordList ka set. `endWord` usmein nahi → khaali list.
2. `beginWord` se level BFS: har word ki har position pe `a–z` try karo; naya word `dict` mein ho toh `next` mein daalo aur `parents[nw].add(word)`.
3. Poore level ke **baad** hi `dict` se `next` ke words hatao — ek word ke isi level pe kai parents ho sakte hain; beech mein hata diya toh baaki shortest paths kho jaayenge.
4. `endWord` jis level pe mila, wahin BFS rok do (lambe paths nahi chahiye).
5. `endWord` se parents ke through `beginWord` tak backtrack karo, path ke aage word jodte hue. Ulta chalne se sirf wahi branches banti hain jo sach mein dono sire jodti hain.

Time: BFS O(N · L · 26 · L) (N = words, L = word length), phir paths banana output size ke proportional. Space: O(N · L + parent edges). Bina parent map ke forward DFS se saare paths dhoondhna TLE deta hai.

```java
class Solution {
    public List<List<String>> findLadders(String beginWord, String endWord, List<String> wordList) {
        Set<String> dict = new HashSet<>(wordList);
        List<List<String>> res = new ArrayList<>();
        if (!dict.contains(endWord)) return res;
        Map<String, List<String>> parents = new HashMap<>(); // word -> its words on the previous level
        Set<String> level = new HashSet<>(List.of(beginWord));
        dict.remove(beginWord);
        boolean found = false;
        while (!level.isEmpty() && !found) {
            Set<String> next = new HashSet<>();
            for (String word : level) {
                char[] s = word.toCharArray();
                for (int i = 0; i < s.length; i++) {
                    char orig = s[i];
                    for (char ch = 'a'; ch <= 'z'; ch++) {
                        if (ch == orig) continue;
                        s[i] = ch;
                        String nw = new String(s);
                        if (!dict.contains(nw)) continue;
                        next.add(nw);
                        parents.computeIfAbsent(nw, k -> new ArrayList<>()).add(word);
                        if (nw.equals(endWord)) found = true;
                    }
                    s[i] = orig;
                }
            }
            dict.removeAll(next);                          // only after the whole level: many parents allowed
            level = next;
        }
        if (!found) return res;
        LinkedList<String> path = new LinkedList<>();
        path.add(endWord);
        backtrack(endWord, beginWord, parents, path, res);
        return res;
    }

    // Follows parent links from the end word back to the begin word.
    private void backtrack(String word, String begin, Map<String, List<String>> parents,
                           LinkedList<String> path, List<List<String>> res) {
        if (word.equals(begin)) {
            res.add(new ArrayList<>(path));
            return;
        }
        for (String p : parents.get(word)) {
            path.addFirst(p);
            backtrack(p, begin, parents, path, res);
            path.removeFirst();
        }
    }
}
```
:::

::: drill w-g-adjacency
@problem
Ek graph diya hai: `V` vertices (0 se V-1 tak) aur ek `edges` list, jismein har edge `{u, v}` hai. Ek flag `directed` bhi hai. Graph ko do tarah store karke print karo:

1. **Adjacency list**: har node ke neighbours, usi order mein jismein edges list mein aaye.
2. **Adjacency matrix**: `V x V` grid, `mat[u][v] = 1` agar `u → v` edge hai, warna 0.

Undirected graph mein har edge dono taraf jaati hai (`u → v` aur `v → u`).

| Input | Output (list) |
|---|---|
| V = 4, edges = {0,1}, {0,2}, {1,2}, {2,3}, undirected | 0 → [1, 2], 1 → [0, 2], 2 → [0, 1, 3], 3 → [2] |
| V = 3, edges = {0,1}, {1,2}, {2,0}, directed | 0 → [1], 1 → [2], 2 → [0] |

```text
Example 1:   0 --- 1
              \   /
               \ /
                2 --- 3
```
@hint
`List<List<Integer>>` banao jismein V khaali lists hon. Har edge pe `adj.get(u).add(v)`, aur undirected ho toh `adj.get(v).add(u)` bhi.
@solution
Adjacency list mein sirf woh edges store hoti hain jo exist karti hain, isliye space O(V + E) hai. Interviews mein yahi default hai. Matrix O(V²) space leta hai, lekin "kya u aur v jude hain?" ka jawab O(1) mein deta hai, toh dense graph ya bahut saari edge queries ke liye kaam ka hai. Trap: undirected graph mein reverse edge add karna mat bhoolo, warna BFS/DFS aadha graph hi dekhenge.

```java run
import java.util.*;

public class Main {
    static List<List<Integer>> buildList(int V, int[][] edges, boolean directed) {
        List<List<Integer>> adj = new ArrayList<>();
        for (int i = 0; i < V; i++) adj.add(new ArrayList<>());
        for (int[] e : edges) {
            adj.get(e[0]).add(e[1]);
            if (!directed) adj.get(e[1]).add(e[0]); // undirected: the edge works both ways
        }
        return adj;
    }

    static int[][] buildMatrix(int V, int[][] edges, boolean directed) {
        int[][] mat = new int[V][V];
        for (int[] e : edges) {
            mat[e[0]][e[1]] = 1;
            if (!directed) mat[e[1]][e[0]] = 1;
        }
        return mat;
    }

    static void show(int V, int[][] edges, boolean directed) {
        List<List<Integer>> adj = buildList(V, edges, directed);
        for (int u = 0; u < V; u++) System.out.println(u + " -> " + adj.get(u));
        for (int[] row : buildMatrix(V, edges, directed)) {
            StringBuilder sb = new StringBuilder();
            for (int x : row) sb.append(x).append(' ');
            System.out.println(sb.toString().trim());
        }
    }

    public static void main(String[] args) {
        show(4, new int[][]{{0, 1}, {0, 2}, {1, 2}, {2, 3}}, false);
        System.out.println("---");
        show(3, new int[][]{{0, 1}, {1, 2}, {2, 0}}, true);
    }
}
```

```output
0 -> [1, 2]
1 -> [0, 2]
2 -> [0, 1, 3]
3 -> [2]
0 1 1 0
1 0 1 0
1 1 0 1
0 0 1 0
---
0 -> [1]
1 -> [2]
2 -> [0]
0 1 0
0 0 1
1 0 0
```

Time: O(V + E) list ke liye, O(V² + E) matrix ke liye. Space: O(V + E) list, O(V²) matrix.
:::

::: drill w-g-bfs
@problem
Undirected graph diya hai (`V` vertices, `edges` list) aur ek source node `src`. Source se **BFS** karo aur nodes ko usi order mein return karo jismein woh visit hue. Neighbours usi order mein dekho jismein edges list mein aaye (taaki answer fixed rahe). Jo nodes source se pahunch mein nahi hain, woh answer mein nahi aayenge.

| Input | Output |
|---|---|
| V = 6, edges = {0,1}, {0,2}, {1,3}, {2,4}, {3,5}, {4,5}, src = 0 | [0, 1, 2, 3, 4, 5] |
| V = 5, edges = {0,1}, {2,3}, {3,4}, src = 2 | [2, 3, 4] |

```text
Example 1:   0 --- 1 --- 3
             |           |
             2 --- 4 --- 5
```
@hint
Queue lo. Node ko visited **queue mein daalte waqt** mark karo, nikaalte waqt nahi.
@solution
BFS level by level failta hai: pehle source, phir uske saare neighbours (distance 1), phir unke neighbours (distance 2). Queue FIFO hai, isliye jo pehle discover hua woh pehle process hota hai. Trap: agar visited ko poll karte waqt mark karoge, toh ek hi node queue mein kai baar ghus sakta hai (do neighbours dono usse add kar denge), aur answer mein duplicates aa jaayenge.

```java run
import java.util.*;

public class Main {
    static List<Integer> bfs(int V, int[][] edges, int src) {
        List<List<Integer>> adj = new ArrayList<>();
        for (int i = 0; i < V; i++) adj.add(new ArrayList<>());
        for (int[] e : edges) {
            adj.get(e[0]).add(e[1]);
            adj.get(e[1]).add(e[0]);
        }
        boolean[] visited = new boolean[V];
        List<Integer> order = new ArrayList<>();
        Deque<Integer> queue = new ArrayDeque<>();
        queue.offer(src);
        visited[src] = true; // mark on push, so no node enters the queue twice
        while (!queue.isEmpty()) {
            int u = queue.poll();
            order.add(u);
            for (int v : adj.get(u)) {
                if (!visited[v]) {
                    visited[v] = true;
                    queue.offer(v);
                }
            }
        }
        return order;
    }

    public static void main(String[] args) {
        System.out.println(bfs(6, new int[][]{{0, 1}, {0, 2}, {1, 3}, {2, 4}, {3, 5}, {4, 5}}, 0));
        System.out.println(bfs(5, new int[][]{{0, 1}, {2, 3}, {3, 4}}, 2));
    }
}
```

```output
[0, 1, 2, 3, 4, 5]
[2, 3, 4]
```

Time: O(V + E), har node ek baar queue mein aata hai aur har edge do baar dekhi jaati hai. Space: O(V), visited + queue.
:::

::: drill w-g-dfs
@problem
Undirected graph (`V`, `edges`) aur source `src` diya hai. Source se **DFS** (recursive) karo aur visit order return karo. Neighbours edges ke order mein dekho. Rule: ek neighbour mila toh pehle usi mein jitna gehra ja sako jao, wapas aake hi agla neighbour dekho.

| Input | Output |
|---|---|
| V = 6, edges = {0,1}, {0,2}, {1,3}, {2,4}, {3,5}, {4,5}, src = 0 | [0, 1, 3, 5, 4, 2] |
| V = 5, edges = {0,1}, {0,2}, {0,3}, {2,4}, src = 0 | [0, 1, 2, 4, 3] |

```text
Example 1 (same graph as the BFS drill):
             0 --- 1 --- 3
             |           |
             2 --- 4 --- 5
```
@hint
`dfs(u)`: u ko visited mark karo, order mein daalo, phir har unvisited neighbour pe `dfs(v)` call karo.
@solution
Example 1 ko dekho: 0 se 1, 1 se 3, 3 se 5, 5 se 4, 4 se 2. DFS ek raasta khatam hone tak chalta hai, isliye 2 (jo 0 ka direct neighbour hai) sabse last mein aaya. BFS ne wahi 2 doosre number pe diya tha. Yahi dono ka farak hai. Trap: visited mark karna recursion call se **pehle** hona chahiye, warna cycle wale graph mein infinite recursion ho jaayega.

```java run
import java.util.*;

public class Main {
    static List<Integer> dfsOrder(int V, int[][] edges, int src) {
        List<List<Integer>> adj = new ArrayList<>();
        for (int i = 0; i < V; i++) adj.add(new ArrayList<>());
        for (int[] e : edges) {
            adj.get(e[0]).add(e[1]);
            adj.get(e[1]).add(e[0]);
        }
        List<Integer> order = new ArrayList<>();
        dfs(src, adj, new boolean[V], order);
        return order;
    }

    static void dfs(int u, List<List<Integer>> adj, boolean[] visited, List<Integer> order) {
        visited[u] = true; // mark before going deeper, otherwise a cycle loops forever
        order.add(u);
        for (int v : adj.get(u)) {
            if (!visited[v]) dfs(v, adj, visited, order);
        }
    }

    public static void main(String[] args) {
        System.out.println(dfsOrder(6, new int[][]{{0, 1}, {0, 2}, {1, 3}, {2, 4}, {3, 5}, {4, 5}}, 0));
        System.out.println(dfsOrder(5, new int[][]{{0, 1}, {0, 2}, {0, 3}, {2, 4}}, 0));
    }
}
```

```output
[0, 1, 3, 5, 4, 2]
[0, 1, 2, 4, 3]
```

Time: O(V + E). Space: O(V), visited array + recursion stack (line jaisa graph ho toh depth V tak ja sakti hai).
:::

::: drill w-g-components
@problem
Undirected graph (`V`, `edges`) diya hai jo shayad poora juda hua nahi hai. **Connected components** ginti karo: aise groups jinke andar har node doosre tak pahunch sakta hai, lekin do alag groups ke beech koi raasta nahi. Count ke saath har component ke nodes bhi print karo (har component DFS visit order mein, components chhote starting node ke order mein).

| Input | Output |
|---|---|
| V = 6, edges = {0,1}, {1,2}, {3,4} | 3 [[0, 1, 2], [3, 4], [5]] |
| V = 4, edges = (koi nahi) | 4 [[0], [1], [2], [3]] |
| V = 3, edges = {0,1}, {1,2} | 1 [[0, 1, 2]] |

Akela node (jaise example 1 mein 5) bhi apna ek component hai.
@hint
0 se V-1 tak loop chalao. Jo node abhi tak unvisited hai, wahan se ek naya DFS shuru karo. Jitni baar naya DFS shuru hua, utne components.
@solution
Ek DFS (ya BFS) apne poore component ko visited kar deta hai, aur usse bahar nahi ja sakta. Isliye outer loop mein har "naya DFS start" ek naya component hai. Yahi trick "Number of Provinces" aur "Number of Islands" ki bhi jadd hai. Trap: sirf node 0 se ek DFS karke ruk jaana. Disconnected graph mein baaki components chhoot jaayenge, aur akele nodes (jinki koi edge nahi) bhi gine jaane chahiye.

```java run
import java.util.*;

public class Main {
    static List<List<Integer>> components(int V, int[][] edges) {
        List<List<Integer>> adj = new ArrayList<>();
        for (int i = 0; i < V; i++) adj.add(new ArrayList<>());
        for (int[] e : edges) {
            adj.get(e[0]).add(e[1]);
            adj.get(e[1]).add(e[0]);
        }
        boolean[] visited = new boolean[V];
        List<List<Integer>> comps = new ArrayList<>();
        for (int i = 0; i < V; i++) {
            if (!visited[i]) {               // every fresh start is a new component
                List<Integer> comp = new ArrayList<>();
                dfs(i, adj, visited, comp);
                comps.add(comp);
            }
        }
        return comps;
    }

    static void dfs(int u, List<List<Integer>> adj, boolean[] visited, List<Integer> comp) {
        visited[u] = true;
        comp.add(u);
        for (int v : adj.get(u)) if (!visited[v]) dfs(v, adj, visited, comp);
    }

    static void show(int V, int[][] edges) {
        List<List<Integer>> comps = components(V, edges);
        System.out.println(comps.size() + " " + comps);
    }

    public static void main(String[] args) {
        show(6, new int[][]{{0, 1}, {1, 2}, {3, 4}});
        show(4, new int[][]{});
        show(3, new int[][]{{0, 1}, {1, 2}});
    }
}
```

```output
3 [[0, 1, 2], [3, 4], [5]]
4 [[0], [1], [2], [3]]
1 [[0, 1, 2]]
```

Time: O(V + E), har node aur edge ek hi baar. Space: O(V).
:::

::: drill w-g-unit-shortest-path
@problem
Undirected graph jismein har edge ki length 1 hai (`V`, `edges`) aur source `src` diya hai. Har node ki source se **minimum distance** (kitni edges) nikaalo. Jo node pahunch mein nahi hai uske liye `-1`. Bonus: ek `target` node tak ka ek shortest path bhi print karo.

| Input | Output |
|---|---|
| V = 6, edges = {0,1}, {0,2}, {1,3}, {2,4}, {3,5}, {4,5}, src = 0, target = 5 | dist = [0, 1, 1, 2, 2, 3], path = [0, 1, 3, 5] |
| V = 5, edges = {0,1}, {1,2}, {3,4}, src = 0, target = 2 | dist = [0, 1, 2, -1, -1], path = [0, 1, 2] |
@hint
BFS level by level chalta hai, toh jab kisi node ko **pehli baar** discover karte ho, wahi uski shortest distance hai: `dist[v] = dist[u] + 1`. Path ke liye `parent[v] = u` yaad rakho.
@solution
Unweighted graph mein shortest path = BFS. Pehle distance 0 wale nodes, phir saare distance 1 wale, phir distance 2 wale nikalte hain. Isliye jis level pe koi node pehli baar mila, usse chhota raasta ho hi nahi sakta. `dist` array ko -1 se bharo, toh woh visited ka kaam bhi kar dega. Path ke liye target se `parent` follow karke source tak jao, phir list ulti kar do. Trap: weighted graph pe yeh BFS mat lagana. Wahan Dijkstra chahiye (Graphs II).

```java run
import java.util.*;

public class Main {
    static int[] dist;
    static int[] parent;

    static void bfs(int V, int[][] edges, int src) {
        List<List<Integer>> adj = new ArrayList<>();
        for (int i = 0; i < V; i++) adj.add(new ArrayList<>());
        for (int[] e : edges) {
            adj.get(e[0]).add(e[1]);
            adj.get(e[1]).add(e[0]);
        }
        dist = new int[V];
        parent = new int[V];
        Arrays.fill(dist, -1);   // -1 also means "not visited yet"
        Arrays.fill(parent, -1);
        Deque<Integer> queue = new ArrayDeque<>();
        dist[src] = 0;
        queue.offer(src);
        while (!queue.isEmpty()) {
            int u = queue.poll();
            for (int v : adj.get(u)) {
                if (dist[v] == -1) {           // first discovery = shortest distance
                    dist[v] = dist[u] + 1;
                    parent[v] = u;
                    queue.offer(v);
                }
            }
        }
    }

    static List<Integer> path(int target) {
        List<Integer> p = new ArrayList<>();
        if (dist[target] == -1) return p;      // unreachable: empty path
        for (int v = target; v != -1; v = parent[v]) p.add(v);
        Collections.reverse(p);
        return p;
    }

    public static void main(String[] args) {
        bfs(6, new int[][]{{0, 1}, {0, 2}, {1, 3}, {2, 4}, {3, 5}, {4, 5}}, 0);
        System.out.println("dist = " + Arrays.toString(dist) + ", path = " + path(5));
        bfs(5, new int[][]{{0, 1}, {1, 2}, {3, 4}}, 0);
        System.out.println("dist = " + Arrays.toString(dist) + ", path = " + path(2));
    }
}
```

```output
dist = [0, 1, 1, 2, 2, 3], path = [0, 1, 3, 5]
dist = [0, 1, 2, -1, -1], path = [0, 1, 2]
```

Time: O(V + E). Space: O(V), dist + parent + queue.
:::

::: drill w-g-grid-distance
@problem
Ek grid diya hai jismein `.` khaali cell hai aur `#` deewaar. Top-left cell `(0, 0)` se shuru karke, sirf upar/neeche/left/right chal ke (deewaar ke andar nahi), har cell ki **minimum steps** wali distance nikaalo. Deewaar aur pahunch se bahar cells ke liye `-1`. Start cell khud khaali hai, maan ke chalo.

| Input | Output |
|---|---|
| `...#`, `##.#`, `....` | `0 1 2 -1` / `-1 -1 3 -1` / `6 5 4 5` |
| `.#`, `#.` | `0 -1` / `-1 -1` |

Example 2 mein `(1, 1)` khaali hai, lekin dono raaste deewaar se band hain, isliye -1.
@hint
Grid bhi ek graph hai: har cell ek node, aur uske 4 neighbours edges. Unit weight hai, toh BFS. Direction arrays `dr = {-1, 1, 0, 0}`, `dc = {0, 0, -1, 1}` use karo.
@solution
Graph alag se banane ki zaroorat nahi. Queue mein `{row, col}` daalo aur har baar 4 directions check karo: cell grid ke andar ho, deewaar na ho, aur abhi tak unvisited ho (`dist == -1`). Yahi template Rotting Oranges, 01 Matrix aur Shortest Path in Binary Matrix mein chalta hai. Trap: bounds check (`r >= 0 && r < rows && ...`) ko grid access se **pehle** likho, warna ArrayIndexOutOfBounds aayega.

```java run
import java.util.*;

public class Main {
    static int[][] distances(String[] grid) {
        int rows = grid.length, cols = grid[0].length();
        int[][] dist = new int[rows][cols];
        for (int[] row : dist) Arrays.fill(row, -1);
        int[] dr = {-1, 1, 0, 0};
        int[] dc = {0, 0, -1, 1};
        Deque<int[]> queue = new ArrayDeque<>();
        dist[0][0] = 0;
        queue.offer(new int[]{0, 0});
        while (!queue.isEmpty()) {
            int[] cell = queue.poll();
            for (int d = 0; d < 4; d++) {
                int r = cell[0] + dr[d], c = cell[1] + dc[d];
                // bounds first, then wall, then visited
                if (r < 0 || r >= rows || c < 0 || c >= cols) continue;
                if (grid[r].charAt(c) == '#' || dist[r][c] != -1) continue;
                dist[r][c] = dist[cell[0]][cell[1]] + 1;
                queue.offer(new int[]{r, c});
            }
        }
        return dist;
    }

    static void show(String[] grid) {
        for (int[] row : distances(grid)) {
            StringBuilder sb = new StringBuilder();
            for (int x : row) sb.append(x).append(' ');
            System.out.println(sb.toString().trim());
        }
    }

    public static void main(String[] args) {
        show(new String[]{"...#", "##.#", "...."});
        System.out.println("---");
        show(new String[]{".#", "#."});
    }
}
```

```output
0 1 2 -1
-1 -1 3 -1
6 5 4 5
---
0 -1
-1 -1
```

Time: O(R x C), har cell ek baar queue mein. Space: O(R x C), dist grid + queue.
:::

::: tutorial c-g-cycle-undirected
#### Problem (apne words mein)
Ek undirected graph diya hai (`V` vertices, `edges` list). Graph disconnected bhi ho sakta hai. Batao ki **kahin bhi koi cycle hai ya nahi**: koi aisa raasta jo kisi node se shuru hoke, kisi edge ko dobara use kiye bina, wapas usi node pe aa jaaye. Maan lo self-loop aur duplicate edges nahi hain.

| Input | Output |
|---|---|
| V = 5, edges = {0,1}, {1,2}, {2,0}, {3,4} | true (0-1-2-0) |
| V = 5, edges = {0,1}, {1,2}, {3,4} | false (ye ek forest hai) |
| V = 6, edges = {0,1}, {2,3}, {3,4}, {4,2} | true (cycle doosre component mein hai) |

#### Brute force
Har edge ko ek-ek karke hatao aur check karo ki uske dono end abhi bhi jude hain ya nahi (BFS se). Agar haan, toh woh edge kisi cycle ka hissa thi. E edges × O(V + E) BFS = **O(E·(V + E))**. Ek aur shortcut: connected graph mein `E >= V` ho toh cycle pakka hai, lekin disconnected graph mein ye rule seedha nahi lagta, aur yeh cycle dikhata bhi nahi.

#### Optimal intuition
Pattern: **BFS/DFS with parent**. Traversal karte waqt agar koi neighbour **already visited** mila, toh do possibilities hain:

1. Woh neighbour hamara **parent** hai, yaani jis node se hum aaye. Undirected graph mein har edge dono taraf hoti hai, toh `u - p` edge pe wapas `p` dikhega hi. Ye cycle nahi hai, ise ignore karo.
2. Woh neighbour parent nahi hai, phir bhi visited hai. Matlab us tak pahunchne ka **koi doosra raasta** pehle se hai. Do alag raaste = **cycle**.

BFS mein queue mein `{node, parent}` daalo. DFS mein `dfs(u, parent)` pass karo. Disconnected graph ke liye outer loop chalao aur har unvisited node se naya traversal shuru karo. Cycle kisi bhi component mein ho sakti hai (example 3).

#### Dry run
Example 1, BFS, adjacency: `0: [1, 2]`, `1: [0, 2]`, `2: [1, 0]`, `3: [4]`, `4: [3]`.

| Step | Poll (node, parent) | Neighbour | Visited? | Parent? | Action |
|---|---|---|---|---|---|
| 1 | (0, -1) | 1 | nahi | - | visit, push (1, 0) |
| 2 | (0, -1) | 2 | nahi | - | visit, push (2, 0) |
| 3 | (1, 0) | 0 | haan | haan | ignore |
| 4 | (1, 0) | 2 | haan | **nahi** | **cycle mili → true** |

Node 2 tak do raaste hain: `0 → 2` seedha aur `0 → 1 → 2`. Yahi cycle 0-1-2-0 hai.

#### Java code
```java run
import java.util.*;

public class Main {
    static List<List<Integer>> build(int V, int[][] edges) {
        List<List<Integer>> adj = new ArrayList<>();
        for (int i = 0; i < V; i++) adj.add(new ArrayList<>());
        for (int[] e : edges) {
            adj.get(e[0]).add(e[1]);
            adj.get(e[1]).add(e[0]);
        }
        return adj;
    }

    // ---------- BFS with parent ----------
    static boolean hasCycleBfs(int V, int[][] edges) {
        List<List<Integer>> adj = build(V, edges);
        boolean[] visited = new boolean[V];
        for (int start = 0; start < V; start++) {          // every component
            if (visited[start]) continue;
            Deque<int[]> queue = new ArrayDeque<>();
            queue.offer(new int[]{start, -1});
            visited[start] = true;
            while (!queue.isEmpty()) {
                int[] cur = queue.poll();
                int u = cur[0], parent = cur[1];
                for (int v : adj.get(u)) {
                    if (!visited[v]) {
                        visited[v] = true;
                        queue.offer(new int[]{v, u});
                    } else if (v != parent) {
                        return true;                        // visited by another path
                    }
                }
            }
        }
        return false;
    }

    // ---------- DFS with parent ----------
    static boolean hasCycleDfs(int V, int[][] edges) {
        List<List<Integer>> adj = build(V, edges);
        boolean[] visited = new boolean[V];
        for (int start = 0; start < V; start++) {
            if (!visited[start] && dfs(start, -1, adj, visited)) return true;
        }
        return false;
    }

    static boolean dfs(int u, int parent, List<List<Integer>> adj, boolean[] visited) {
        visited[u] = true;
        for (int v : adj.get(u)) {
            if (!visited[v]) {
                if (dfs(v, u, adj, visited)) return true;
            } else if (v != parent) {
                return true;
            }
        }
        return false;
    }

    public static void main(String[] args) {
        int[][][] tests = {
            {{0, 1}, {1, 2}, {2, 0}, {3, 4}},
            {{0, 1}, {1, 2}, {3, 4}},
            {{0, 1}, {2, 3}, {3, 4}, {4, 2}},
        };
        int[] vs = {5, 5, 6};
        for (int i = 0; i < tests.length; i++) {
            System.out.println(hasCycleBfs(vs[i], tests[i]) + " " + hasCycleDfs(vs[i], tests[i]));
        }
    }
}
```

```output
true true
false false
true true
```

#### Complexity
Time: O(V + E), dono versions mein har node aur har edge ek baar. Space: O(V), visited + queue (BFS) ya recursion stack (DFS).

#### Common mistakes
- Parent check bhool jaana. Tab har undirected edge `u - v` wapas aate waqt "cycle" dikhegi, aur har graph ka answer true aayega.
- Sirf node 0 se traversal karna. Example 3 mein cycle doosre component mein hai, wahan tak pahunchoge hi nahi.
- Yahi logic **directed** graph pe lagana. Directed mein parent trick kaam nahi karti (diamond `0→1, 0→2, 1→3, 2→3` cycle nahi hai, phir bhi 3 do baar milega). Wahan "path-visited" DFS ya Kahn's algorithm chahiye (Graphs II).
- Duplicate edges ya self-loop wale input mein parent check galat ho jaata hai: `u - v` do baar ho toh woh asal mein cycle hai, lekin parent rule use ignore kar dega. Aise input mein parent ki jagah edge id compare karo.
:::

::: tutorial c-g-distinct-islands
#### Problem (apne words mein)
0/1 ka grid diya hai. 1 = zameen, 0 = paani. Upar/neeche/left/right se jude 1s milke ek **island** banate hain. Batao kitne **alag shape** ke islands hain. Do islands same shape ke tab maane jaate hain jab ek ko sirf **khiska ke** (translate karke, bina ghumaaye ya mirror kiye) doosre ke upar exactly fit kar sako.

Example 1 (answer **2**): do khade 2-cell islands same shape ke hain, aur ek akela cell alag shape hai.
```text
1 0 1
1 0 1
0 0 0
0 1 0
```

Example 2 (answer **3**): ek hi L-shape do jagah hai (top-left aur bottom-left), toh woh ek gina jaayega. Baaki do shapes ek doosre ke mirror hain. Mirror allowed nahi hai, isliye woh alag gine jaate hain.
```text
1 1 0 0 1
0 1 0 1 1
0 0 0 0 0
1 1 0 1 0
0 1 0 1 1
```

(Ye LeetCode 694 ka idea hai, jo sirf Premium mein hai, isliye yahan apne examples ke saath poora solve kar rahe hain.)

#### Brute force
Har island ki saari cells ki list nikaalo. Phir har naye island ko pichhle har distinct island se compare karo: dono ko unke top-left cell pe align karo aur cell-by-cell match karo. k islands hon toh O(k²) comparisons, aur har comparison island ke size jitna. Bade grid mein slow hai, aur code bhi lamba hai.

#### Optimal intuition
Pattern: **DFS + shape signature**. Har island ko ek **string signature** mein badlo jo sirf uske shape pe depend kare, position pe nahi. Phir saare signatures ek `HashSet` mein daal do. Set ka size hi answer hai.

Position hataane ka tareeka: island ki **pehli cell** `(r0, c0)` (row-major scan mein jo pehle mili) ko origin maano, aur har cell ko relative coordinates `(r - r0, c - c0)` se likho. Same shape ke do islands ke relative coordinates bilkul same honge, chahe grid mein kahin bhi hon.

Order bhi same rehna chahiye. DFS hamesha same starting point (shape ka top-left-most cell) se aur same direction order (neeche, upar, right, left) mein chalta hai, toh same shape pe DFS cells ko bhi same order mein visit karega. Isliye cells ko visit order mein jod ke string banana safe hai.

#### Dry run
Example 2, row-major scan:

| Island | Start (r0, c0) | Cells (visit order) | Signature (relative) | Naya? |
|---|---|---|---|---|
| A | (0, 0) | (0,0), (0,1), (1,1) | 0,0; 0,1; 1,1 | haan |
| B | (0, 4) | (0,4), (1,4), (1,3) | 0,0; 1,0; 1,-1 | haan |
| C | (3, 0) | (3,0), (3,1), (4,1) | 0,0; 0,1; 1,1 | **nahi** (A jaisa) |
| D | (3, 3) | (3,3), (4,3), (4,4) | 0,0; 1,0; 1,1 | haan |

Set mein 3 signatures → answer 3. B aur D ek doosre ke mirror hain, phir bhi unke signatures alag hain.

#### Java code
```java run
import java.util.*;

public class Main {
    static final int[] DR = {1, -1, 0, 0};
    static final int[] DC = {0, 0, 1, -1};

    static int numDistinctIslands(int[][] grid) {
        int rows = grid.length, cols = grid[0].length;
        boolean[][] seen = new boolean[rows][cols];
        Set<String> shapes = new HashSet<>();
        for (int r = 0; r < rows; r++) {
            for (int c = 0; c < cols; c++) {
                if (grid[r][c] == 1 && !seen[r][c]) {
                    StringBuilder sig = new StringBuilder();
                    dfs(grid, seen, r, c, r, c, sig);
                    shapes.add(sig.toString());
                }
            }
        }
        return shapes.size();
    }

    // (r0, c0) is the island's first cell; every cell is recorded relative to it
    static void dfs(int[][] grid, boolean[][] seen, int r, int c, int r0, int c0, StringBuilder sig) {
        if (r < 0 || r >= grid.length || c < 0 || c >= grid[0].length) return;
        if (grid[r][c] == 0 || seen[r][c]) return;
        seen[r][c] = true;
        sig.append(r - r0).append(',').append(c - c0).append(';');
        for (int d = 0; d < 4; d++) dfs(grid, seen, r + DR[d], c + DC[d], r0, c0, sig);
    }

    public static void main(String[] args) {
        int[][] g1 = {
            {1, 0, 1},
            {1, 0, 1},
            {0, 0, 0},
            {0, 1, 0},
        };
        int[][] g2 = {
            {1, 1, 0, 0, 1},
            {0, 1, 0, 1, 1},
            {0, 0, 0, 0, 0},
            {1, 1, 0, 1, 0},
            {0, 1, 0, 1, 1},
        };
        System.out.println(numDistinctIslands(g1));
        System.out.println(numDistinctIslands(g2));
    }
}
```

```output
2
3
```

#### Complexity
Time: O(R × C), har cell ek baar visit hoti hai, aur signature ki total length bhi cells ke proportional hai. Space: O(R × C), seen grid + signatures + recursion stack.

#### Common mistakes
- Absolute coordinates `(r, c)` signature mein daalna. Tab do same shapes alag dikhenge, kyunki unki positions alag hain.
- Bina separator ke numbers jodna: `"1" + "12"` aur `"11" + "2"` dono `"112"` ban jaate hain. Har number ke baad `,` ya `;` lagao.
- Cells ko unke HashSet/HashMap iteration order mein likhna. Order fixed nahi hota, toh same shape ke alag signatures ban sakte hain. Ya DFS ka fixed order use karo, ya coordinates sort karke string banao.
- Rotation/mirror ko same maan lena. Is question mein sirf translation allowed hai. Rotation wala variant (LeetCode 711) mein har shape ke 8 transforms normalize karne padte hain.
:::
