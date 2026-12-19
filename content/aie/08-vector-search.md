# Vector search: brute force, HNSW, IVF, PQ

[aie-04](#/topic/aie-04) mein text ko vectors mein badalna seekha. Ab asli engineering sawaal: **10 crore vectors mein se query ke sabse paas wale 10, 20 milliseconds mein kaise nikalein?** Ye sawaal RAG ([aie-09](#/topic/aie-09), [aie-10](#/topic/aie-10)), semantic search, recommendations aur dedupe sab ke neeche baitha hai, aur interview mein design round ka favourite follow-up hai: "vector DB andar se kaise kaam karta hai?", "HNSW ka `ef_search` badhaya toh kya hoga?", "tenant filter lagaya toh results kam kyun aaye?", "pgvector kaafi hai ya Pinecone/Qdrant chahiye?". Is chapter mein: problem ki definition, brute force (heap ke saath) aur woh kab kaafi hai, exact vs approximate aur recall@k, teen bade ANN families ke toy implementations (HNSW graph, IVF clusters, PQ compression), tuning table, metadata filtering ka trap, pgvector SQL aur vector databases, scale ki maths, aur updates/deletes. Saare `java run` programs plain JDK 25 pe, seeded random data pe chalte hain, toh output fixed hai; har ek second se kaafi kam leta hai. Real systems inke optimised versions hain (SIMD, flat memory, multi-threading), par mechanism wahi hai.

## Problem: k nearest neighbours

Setup:

- **N** vectors, har ek **d** dimensions ka (N = 10 lakh, d = 768 jaisa).
- Ek **query** vector q.
- Ek **metric**: cosine similarity, dot product, ya L2 distance ([aie-04](#/topic/aie-04): normalised vectors pe teeno same ranking dete hain).
- Chahiye: q ke **k** sabse paas wale vectors (k = 5, 10, 50), similarity ke order mein.

Isko **k-nearest-neighbour (kNN) search** kehte hain. Agar answer bilkul exact chahiye toh ise exact kNN kehte hain; agar "lagbhag sahi" chalega (kuch sahi neighbours chhoot sakte hain) toh **ANN** (approximate nearest neighbour). Vector databases ka 90% kaam ANN hai.

### Brute force: har vector se compare karo

Sabse seedha tareeka: query ko har vector se compare karo, aur ab tak ke best k ek **size-k min-heap** mein rakho. Heap ka root = rakhe hue k mein sabse kharab. Naya vector root se behtar hai toh root nikalo, naya daalo. Poora sort (N log N) karne ki zaroorat nahi: heap se O(N log k) hai, aur k chhota hai toh ye lagbhag O(N) hi hai. Asli kharcha distance computation ka hai: **O(N · d)** per query.

```java run
import java.util.*;

public class Main {
    record Hit(int id, double score) {}

    static long distanceComputations = 0;

    static double dot(float[] a, float[] b) {
        distanceComputations++;
        double s = 0;
        for (int i = 0; i < a.length; i++) s += a[i] * b[i];
        return s;
    }

    // Exact top-k by inner product (vectors are unit length, so this is cosine).
    // A min-heap of size k keeps the k best seen so far; its root is the worst of them.
    static List<Hit> bruteForceTopK(float[] q, float[][] data, int k) {
        PriorityQueue<Hit> heap = new PriorityQueue<>(Comparator.comparingDouble(Hit::score));
        for (int id = 0; id < data.length; id++) {
            double s = dot(q, data[id]);
            if (heap.size() < k) heap.add(new Hit(id, s));
            else if (s > heap.peek().score()) { heap.poll(); heap.add(new Hit(id, s)); }
        }
        List<Hit> out = new ArrayList<>(heap);
        out.sort(Comparator.comparingDouble(Hit::score).reversed());
        return out;
    }

    static float[] randomUnit(Random rnd, int d) {
        float[] v = new float[d];
        double n = 0;
        for (int i = 0; i < d; i++) { v[i] = (float) rnd.nextGaussian(); n += v[i] * v[i]; }
        for (int i = 0; i < d; i++) v[i] /= (float) Math.sqrt(n);
        return v;
    }

    public static void main(String[] args) {
        int n = 10_000, d = 64, k = 5;
        Random rnd = new Random(42);
        float[][] data = new float[n][];
        for (int i = 0; i < n; i++) data[i] = randomUnit(rnd, d);
        float[] q = randomUnit(rnd, d);

        List<Hit> top = bruteForceTopK(q, data, k);
        System.out.println("top-" + k + " of " + n + " vectors (" + d + " dims):");
        for (Hit h : top) System.out.printf(Locale.ROOT, "  id %5d  cosine %.4f%n", h.id(), h.score());
        System.out.println("distance computations: " + distanceComputations + " (one per vector, every query)");

        // Cross-check against a full sort: same answer, more work (N log N instead of N log k)
        Integer[] ids = new Integer[n];
        for (int i = 0; i < n; i++) ids[i] = i;
        double[] s = new double[n];
        for (int i = 0; i < n; i++) s[i] = dot(q, data[i]);
        Arrays.sort(ids, (a, b) -> Double.compare(s[b], s[a]));
        System.out.println("full sort agrees: " + top.stream().map(Hit::id).toList().equals(Arrays.asList(ids).subList(0, k)));

        // Back-of-envelope: brute force reads every vector once per query
        System.out.println();
        System.out.println("brute force per query, 768-d float32 (illustrative 20 GB/s memory bandwidth, 1 core)");
        System.out.printf("%10s  %15s  %11s  %13s%n", "N", "multiply-adds", "bytes read", "time");
        double bandwidth = 20e9;                                 // illustrative, bytes per second
        for (long vectors : new long[] {10_000, 100_000, 1_000_000, 10_000_000, 50_000_000}) {
            long madds = vectors * 768;
            long bytes = madds * 4;
            System.out.printf(Locale.ROOT, "%,10d  %,15d  %8.2f GB  %10.1f ms%n", vectors, madds, bytes / 1e9, bytes / bandwidth * 1000);
        }
    }
}
```

```output
top-5 of 10000 vectors (64 dims):
  id  8461  cosine 0.4625
  id  7518  cosine 0.4328
  id  3442  cosine 0.4054
  id  9325  cosine 0.4010
  id  5161  cosine 0.3932
distance computations: 10000 (one per vector, every query)
full sort agrees: true

brute force per query, 768-d float32 (illustrative 20 GB/s memory bandwidth, 1 core)
         N    multiply-adds   bytes read           time
    10,000        7,680,000      0.03 GB         1.5 ms
   100,000       76,800,000      0.31 GB        15.4 ms
 1,000,000      768,000,000      3.07 GB       153.6 ms
10,000,000    7,680,000,000     30.72 GB      1536.0 ms
50,000,000   38,400,000,000    153.60 GB      7680.0 ms
```

- 10,000 vectors, 10,000 distance computations: brute force har query pe **har** vector padhta hai. Result exact hai (full sort se match).
- Neeche ki table back-of-envelope hai ([hld-07](#/topic/hld-07) style): brute force basically memory se saare vectors padhne ka kaam hai, toh time ≈ bytes ÷ memory bandwidth. 20 GB/s ek **illustrative** single-core number hai; asli machine pe SIMD, kai cores aur cache ke hisaab se ye upar-neeche hoga.
- 100,000 × 768-d ≈ 0.31 GB padhna, ~15 ms. Kam QPS wale internal tool ke liye ye bilkul theek hai. 10 lakh pe ~150 ms ek core pe (8 cores pe ~20 ms), aur 1 crore pe seconds. Plus QPS: 100 queries per second × 150 ms = 15 cores sirf search pe.

Toh brute force kab kaafi hai?

| Situation | Brute force theek? |
|---|---|
| Kuch hazaar se ~1 lakh vectors, kam QPS | Haan, aksar sabse simple aur exact |
| Har tenant ke apne chhote vectors (per-tenant 10k) | Haan: pehle tenant filter (normal index), phir brute force |
| Strict filters jo 1% rows chhodte hain | Haan, filtered subset pe |
| Batch jobs (offline dedupe), GPU available | Haan, matrix multiply se bahut tez |
| Crores of vectors, low latency, high QPS | Nahi: ANN index chahiye |

Brute force ke fayde bhi yaad rakho: **100% recall**, koi index build nahi, inserts/deletes free (bas array mein jodo/hatao), filters trivially sahi, koi tuning nahi. Isliye ANN index tabhi lagao jab numbers bolein.

::: interview
"Hamare paas 50,000 support articles hain, har ek ke 4 chunks. Vector database chahiye?" Strong answer: "Pehle maths: 2 lakh chunks × 768 dims × 4 bytes ≈ 600 MB. Brute force per query ~600 MB padhna hai, ek core pe kuch tens of milliseconds, multi-core pe kam. Agar QPS kam hai toh exact brute force ya Postgres ke andar pgvector ka sequential scan bhi chal jaayega, aur recall 100%. Main pehle wahi karunga, saath mein latency naapunga. Jab corpus kai million ho jaaye, ya p95 latency ya QPS target toote, tab HNSW jaisa ANN index, aur tab bhi pgvector se shuru karunga agar data pehle se Postgres mein hai. Dedicated vector DB tab, jab scale, filtering ya multi-tenancy ki zaroorat Postgres se aage nikle."
:::

## Exact vs approximate: recall@k aur baaki metrics

ANN index thoda accuracy dekar bahut speed khareedta hai. Kitni accuracy gayi, use naapte hain **recall@k** se:

```text
recall@k = |ANN ke top-k  ∩  exact (brute force) top-k| / k
```

Example: exact top-10 mein ids {3, 8, 15, ...}, ANN ne 10 diye jinmein 9 exact wale hain: recall@10 = 0.9. Isko naapne ka tareeka: ek sample query set (asli queries, kuch sau) lo, brute force se exact answer nikaalo (offline, ek baar), aur har index configuration ka recall naapo.

Saath mein ye bhi dekhte hain:

| Metric | Kyun |
|---|---|
| Latency p50 / p95 / p99 | User ko tail latency dikhti hai, average nahi |
| QPS per node | Kitne nodes lagenge |
| Memory per vector | Index RAM mein rehta hai: sabse bada cost |
| Build time | Re-index, model upgrade ([aie-04](#/topic/aie-04)), disaster recovery |
| Insert / delete cost | Fresh data kitni jaldi searchable |

::: warn
**ANN recall aur retrieval quality do alag cheezein hain.** ANN recall poochta hai "kya index ne wahi diya jo brute force deta?". Retrieval quality poochti hai "kya jo mila woh user ke sawaal ke liye sahi document hai?" (human labels se, [aie-15](#/topic/aie-15)). Recall 0.99 wala index bhi bekaar results dega agar embedding model ya chunking kharab hai. Aur ANN recall 0.95 se 0.99 karne ka fayda aksar user ko dikhta bhi nahi, kyunki baad mein reranker ([aie-10](#/topic/aie-10)) aata hai. Pehle end-to-end quality naapo, phir decide karo ki index tuning pe kitna kharcha karna hai.
:::

ANN ke teen bade families hain, aur real systems inhe mix karte hain:

| Family | Idea | Examples |
|---|---|---|
| **Graph** | Har vector apne paas wale vectors se juda; query graph pe "chal ke" paas pahunchti hai | HNSW, DiskANN (Vamana) |
| **Partition / cluster** | Vectors ko clusters mein baanto, query sirf kuch clusters dekhti hai | IVF (inverted file) |
| **Compression / quantisation** | Vectors chhote karo taaki memory kam aur compare tez | PQ, scalar (int8), binary |

Combination: IVF-PQ (clusters + compressed codes), HNSW + int8, DiskANN (graph on SSD + PQ codes in RAM).

## HNSW: layered graph pe greedy search

### Intuition: small world aur skip list

**Navigable small world** graph ka idea "six degrees of separation" jaisa hai: har node apne kuch paas ke nodes se juda hai, aur kuch links door tak bhi jaate hain. Query aaye toh kisi bhi node se shuru karo, aur har step pe us neighbour pe jao jo query ke sabse paas hai (**greedy search**). Jab koi neighbour current se paas na ho, ruk jao: tum query ke local neighbourhood mein ho.

Problem: ek flat graph pe door se shuru karoge toh bahut steps lagenge. **Hierarchical** NSW iska jawab skip list jaisa deta hai (DSA ka skip list yaad karo: upar ki levels pe kam nodes aur lambi chhalang, neeche sab nodes):

- **Layer 0** pe saare vectors hain, har ek ke 2M tak neighbours (upar ki layers pe M tak).
- Har vector ek random level paata hai (exponentially kam probability se upar): upar ki layers pe bahut kam nodes, toh wahan ke links "lambi doori" wale hain.
- Search **top layer** ke entry point se shuru hoti hai, greedy chal ke us layer ka sabse paas node nikalti hai, phir ek layer neeche utarti hai aur wahan se continue karti hai. Layer 0 pe pahunch ke ek bada candidate list (**ef**) rakh ke achhi tarah dhoondhti hai.

```mermaid
flowchart TB
    subgraph L2["layer 2 (very few nodes, long jumps)"]
        A2["entry point"] --> B2["node"]
    end
    subgraph L1["layer 1 (more nodes)"]
        B1["node"] --> C1["node"] --> D1["node"]
    end
    subgraph L0["layer 0 (all vectors, short links)"]
        D0["node"] --> E0["node"] --> F0["nearest to query"]
    end
    B2 -.->|"go down a layer"| B1
    D1 -.->|"go down a layer"| D0
```

### Build aur search, step by step

**Insert** (ek naya vector v):

1. Random level `l` chuno: `floor(-ln(U) × mL)`, jahan `mL = 1/ln(M)`. Zyaadatar vectors level 0 pe hi rehte hain, ~1/M level 1 tak, ~1/M² level 2 tak.
2. Top layer se level `l+1` tak greedy descent (sirf 1 best candidate).
3. Level `l` se 0 tak, har layer pe **efConstruction** size ki candidate list ke saath search, aur unmein se **M** neighbours chuno (heuristic se, neeche), dono taraf link jodo.
4. Kisi neighbour ke links limit (layer 0 pe 2M, upar M) se zyada ho gaye toh uske links dobara chuno (prune).

**Neighbour selection heuristic**: sirf "sabse paas ke M" lene ki jagah, candidates ko paas-se-door order mein dekho aur ek candidate tabhi lo jab woh pehle se chune gaye kisi neighbour ke us se zyada paas na ho jitna base node ke. Isse links alag-alag directions mein jaate hain, aur clusters ke beech "bridges" bante hain. Bina iske, clustered data pe ek cluster ke saare links usi cluster mein reh jaate hain, aur doosre cluster ki query wahan atak sakti hai.

**Search** (query q, k results):

1. Top layer se layer 1 tak greedy descent.
2. Layer 0 pe best-first search, candidate list size **efSearch** (≥ k). Jab sabse paas ka unexplored candidate bhi list ke sabse door wale se door ho, ruk jao.
3. List ke top k return karo.

Toy HNSW, 3,000 clustered vectors (32-d), M = 8, efConstruction = 64, aur 4 efSearch values. Simplifications: deletes nahi, locking nahi (single thread), squared L2, aur Java lists (asli libraries flat memory arrays rakhti hain). Heuristic aur layers paper jaise hain:

```java run
import java.util.*;

public class Main {
    // A small, readable HNSW. Simplifications vs the paper / hnswlib: no deletes, no locking (single-threaded),
    // squared L2 distance, plain Java lists instead of a flat memory layout.
    static class Hnsw {
        final int m, mMax0, efConstruction;
        final double levelMult;
        final Random rnd;
        final List<float[]> vectors = new ArrayList<>();
        final List<List<List<Integer>>> links = new ArrayList<>();  // node -> level -> neighbour ids
        int entryPoint = -1, maxLevel = -1;
        long distanceCalls = 0;

        Hnsw(int m, int efConstruction, long seed) {
            this.m = m;
            this.mMax0 = 2 * m;                                     // layer 0 gets twice as many links
            this.efConstruction = efConstruction;
            this.levelMult = 1 / Math.log(m);
            this.rnd = new Random(seed);
        }

        double dist(float[] a, float[] b) {
            distanceCalls++;
            double s = 0;
            for (int i = 0; i < a.length; i++) { double t = a[i] - b[i]; s += t * t; }
            return s;
        }

        record Cand(int id, double d) {}

        // Best-first search on one layer, keeping the ef closest nodes found so far
        List<Cand> searchLayer(float[] q, List<Integer> entries, int ef, int level) {
            Set<Integer> visited = new HashSet<>(entries);
            PriorityQueue<Cand> toVisit = new PriorityQueue<>(Comparator.comparingDouble(Cand::d));
            PriorityQueue<Cand> best = new PriorityQueue<>(Comparator.comparingDouble(Cand::d).reversed());
            for (int e : entries) {
                Cand c = new Cand(e, dist(q, vectors.get(e)));
                toVisit.add(c);
                best.add(c);
            }
            while (!toVisit.isEmpty()) {
                Cand c = toVisit.poll();
                if (c.d() > best.peek().d() && best.size() >= ef) break;   // nothing closer is reachable
                for (int nb : links.get(c.id()).get(level)) {
                    if (!visited.add(nb)) continue;
                    double d = dist(q, vectors.get(nb));
                    if (best.size() < ef || d < best.peek().d()) {
                        toVisit.add(new Cand(nb, d));
                        best.add(new Cand(nb, d));
                        if (best.size() > ef) best.poll();
                    }
                }
            }
            List<Cand> out = new ArrayList<>(best);
            out.sort(Comparator.comparingDouble(Cand::d).thenComparingInt(Cand::id));
            return out;
        }

        // Neighbour selection heuristic from the paper: take candidates closest-first, but skip one that is
        // closer to an already chosen neighbour than to the base point. This keeps links pointing in
        // different directions (and between clusters) instead of M links into the same tight clump.
        List<Integer> selectNeighbours(float[] base, List<Cand> sortedCands, int max) {
            List<Integer> chosen = new ArrayList<>();
            for (Cand c : sortedCands) {
                if (chosen.size() == max) break;
                boolean diverse = true;
                for (int s : chosen) {
                    if (dist(vectors.get(c.id()), vectors.get(s)) < c.d()) { diverse = false; break; }
                }
                if (diverse) chosen.add(c.id());
            }
            return chosen;
        }

        void insert(float[] v) {
            int id = vectors.size();
            vectors.add(v);
            int level = (int) Math.floor(-Math.log(1 - rnd.nextDouble()) * levelMult);
            List<List<Integer>> mine = new ArrayList<>();
            for (int l = 0; l <= level; l++) mine.add(new ArrayList<>());
            links.add(mine);
            if (entryPoint < 0) { entryPoint = id; maxLevel = level; return; }

            List<Integer> ep = List.of(entryPoint);
            for (int l = maxLevel; l > level; l--) ep = List.of(searchLayer(v, ep, 1, l).get(0).id());  // greedy descent
            for (int l = Math.min(level, maxLevel); l >= 0; l--) {
                List<Cand> cands = searchLayer(v, ep, efConstruction, l);
                int cap = l == 0 ? mMax0 : m;
                for (int nb : selectNeighbours(v, cands, m)) {
                    mine.get(l).add(nb);
                    List<Integer> theirs = links.get(nb).get(l);
                    theirs.add(id);
                    if (theirs.size() > cap) {                                   // too many links: re-select
                        float[] base = vectors.get(nb);
                        List<Cand> cs = new ArrayList<>();
                        for (int x : theirs) cs.add(new Cand(x, dist(base, vectors.get(x))));
                        cs.sort(Comparator.comparingDouble(Cand::d).thenComparingInt(Cand::id));
                        List<Integer> kept = selectNeighbours(base, cs, cap);
                        theirs.clear();
                        theirs.addAll(kept);
                    }
                }
                ep = cands.stream().map(Cand::id).toList();
            }
            if (level > maxLevel) { maxLevel = level; entryPoint = id; }
        }

        List<Integer> search(float[] q, int k, int efSearch) {
            List<Integer> ep = List.of(entryPoint);
            for (int l = maxLevel; l > 0; l--) ep = List.of(searchLayer(q, ep, 1, l).get(0).id());
            return searchLayer(q, ep, Math.max(efSearch, k), 0).stream().limit(k).map(Cand::id).toList();
        }
    }

    public static void main(String[] args) {
        int n = 3000, d = 32, k = 10, queries = 100;
        Random rnd = new Random(1);
        float[][] centres = new float[30][d];
        for (float[] c : centres) for (int i = 0; i < d; i++) c[i] = (float) (rnd.nextGaussian() * 0.7);
        float[][] data = new float[n][d];
        for (int p = 0; p < n; p++) for (int i = 0; i < d; i++) data[p][i] = centres[p % 30][i] + (float) rnd.nextGaussian();
        float[][] qs = new float[queries][d];
        for (int q = 0; q < queries; q++) for (int i = 0; i < d; i++) qs[q][i] = centres[q % 30][i] + (float) rnd.nextGaussian();

        Hnsw index = new Hnsw(8, 64, 7);
        for (float[] v : data) index.insert(v);
        int[] perLevel = new int[index.maxLevel + 1];
        for (List<List<Integer>> node : index.links) for (int l = 0; l < node.size(); l++) perLevel[l]++;
        System.out.println("built HNSW: " + n + " vectors, M=8, efConstruction=64, levels 0.." + index.maxLevel
                + ", nodes per level " + Arrays.toString(perLevel));
        System.out.printf(Locale.ROOT, "build cost: %,d distance computations (%.0f per insert)%n", index.distanceCalls, index.distanceCalls / (double) n);

        // Ground truth by brute force
        List<Set<Integer>> truth = new ArrayList<>();
        for (float[] q : qs) {
            Integer[] ids = new Integer[n];
            for (int i = 0; i < n; i++) ids[i] = i;
            double[] dd = new double[n];
            for (int i = 0; i < n; i++) { double s = 0; for (int j = 0; j < d; j++) { double t = q[j] - data[i][j]; s += t * t; } dd[i] = s; }
            Arrays.sort(ids, Comparator.comparingDouble(i -> dd[i]));
            truth.add(new HashSet<>(Arrays.asList(ids).subList(0, k)));
        }

        System.out.println();
        System.out.println("efSearch  recall@10  distance computations per query (brute force: " + n + ")");
        for (int ef : new int[] {10, 20, 50, 100}) {
            index.distanceCalls = 0;
            double recall = 0;
            for (int q = 0; q < queries; q++) {
                List<Integer> found = index.search(qs[q], k, ef);
                Set<Integer> t = truth.get(q);
                recall += found.stream().filter(t::contains).count() / (double) k;
            }
            System.out.printf(Locale.ROOT, "%8d  %9.3f  %8.0f%n", ef, recall / queries, index.distanceCalls / (double) queries);
        }
    }
}
```

```output
built HNSW: 3000 vectors, M=8, efConstruction=64, levels 0..4, nodes per level [3000, 397, 50, 6, 1]
build cost: 2,131,457 distance computations (710 per insert)

efSearch  recall@10  distance computations per query (brute force: 3000)
      10      0.700       173
      20      0.839       255
      50      0.956       468
     100      0.990       772
```

Output padho:

- **Levels**: 3,000 nodes layer 0 pe, 397 layer 1 pe, 50 layer 2, 6 layer 3, 1 layer 4. Har layer pichhli ka lagbhag 1/8 (M = 8): yahi exponential level distribution hai, skip list jaisa.
- **Build** mehenga hai: har insert ~710 distance computations. Brute force search ek query ke liye 3,000 karta; HNSW build har vector ke liye ek chhoti search karta hai. Isliye bade indexes ka build ghanton le sakta hai.
- **efSearch = 10**: sirf ~173 distance computations (brute force ka ~6%), recall 0.700. **efSearch = 50**: ~468, recall 0.956. **efSearch = 100**: ~772 (brute force ka ~26%), recall 0.990. Yahi HNSW ka main knob hai: ef badhao, recall aur latency dono badhte hain.
- Toy chhota hai (3,000 vectors) toh savings kam dikh rahi hai. HNSW ka search cost N ke saath bahut dheere (paper ke hisaab se lagbhag logarithmically) badhta hai, jabki brute force ka cost N ke saath seedha badhta hai. Toh crores of vectors pe farak kai orders of magnitude ka ho jaata hai.

Ek experiment khud karo: `selectNeighbours` ki jagah seedha "closest M" lo. Clustered data pe recall wahi efSearch pe kam aayega, kyunki clusters ke beech links kam bante hain.

::: note
**Current as of Dec 2026** (docs/ai-facts.md H1, H2): HNSW paper: Malkov and Yashunin, arXiv 1603.09320 (2016), baad mein IEEE TPAMI mein. hnswlib ke parameter notes: `M` = har node ke bi-directional links (sensible range 2–100; memory lagbhag M × 8–10 bytes per element; high-dimensional data ke liye ~48–64); `ef_construction` = build time candidate list (index quality vs build time); `ef` = query time candidate list (k se bada ya barabar; recall vs latency).
:::

### HNSW ke trade-offs

- **Memory**: vectors + graph. M = 16 pe graph ~130 bytes per vector (scale section mein hisaab). Graph random access karta hai, toh RAM mein hona chahiye; disk pe rakhoge toh har hop ek random read.
- **Build**: slow aur CPU-heavy, parallel ho sakta hai par locking chahiye.
- **Inserts**: incremental, koi retraining nahi (IVF se fayda). Isliye HNSW "always-on" systems mein popular hai.
- **Deletes**: mushkil. Node hatao toh graph mein chhed. Zyaadatar systems **tombstone** lagate hain (updates section).
- **Recall** high (0.95+) achha latency pe, isliye ye aaj ka default ANN index hai.

::: interview
"HNSW kaise kaam karta hai? Aur `ef_search` badhane ka kya asar hai?" Strong answer: "HNSW ek multi-layer proximity graph hai, skip list jaisa. Har vector ka random level hota hai, upar ki layers pe exponentially kam nodes aur lambe links. Search top layer ke entry point se greedy chalti hai: har step pe query ke sabse paas neighbour pe jao, local minimum pe ek layer neeche. Layer 0 pe ef size ki candidate list ke saath best-first search hota hai aur top k return hote hain. Build mein har naya vector isi tarah search karke M neighbours chunta hai, ek diversity heuristic ke saath taaki links alag directions mein jaayein. Knobs: M (links per node: recall aur memory), efConstruction (build quality vs build time), aur efSearch (query time recall vs latency). ef_search badhaoge toh zyada nodes explore honge: recall badhega, latency bhi; ise k se chhota nahi rakh sakte. Main recall@10 vs p95 latency ka curve naap ke sweet spot chunta hoon."
:::

## IVF: clusters mein baanto, kuch hi clusters dekho

**IVF (inverted file index)** ka idea search engine ke inverted index ([hld-25](#/topic/hld-25)) jaisa hai, bas "word → documents" ki jagah "cluster → vectors":

1. **Train**: saare (ya sample) vectors pe k-means chala ke **nlist** centroids nikaalo.
2. **Assign**: har vector ko uske sabse paas wale centroid ki list mein daalo.
3. **Search**: query ko saare centroids se compare karo (sirf nlist comparisons), sabse paas ke **nprobe** centroids chuno, aur sirf unki lists ke vectors scan karo.

Problem: query kisi cell ke kinare pe ho toh uske asli nearest neighbours **padosi cell** mein ho sakte hain. nprobe = 1 pe woh chhoot jaayenge. nprobe badhao toh recall badhta hai, aur scan bhi.

```java run
import java.util.*;

public class Main {
    static double dist(float[] a, float[] b) {
        double s = 0;
        for (int i = 0; i < a.length; i++) { double t = a[i] - b[i]; s += t * t; }
        return s;
    }

    static int nearest(float[] v, float[][] centroids) {
        int best = 0;
        for (int c = 1; c < centroids.length; c++) if (dist(v, centroids[c]) < dist(v, centroids[best])) best = c;
        return best;
    }

    // Plain k-means (Lloyd's algorithm): start from random points, then assign / re-average a few times
    static float[][] kmeans(float[][] data, int k, int iterations, Random rnd) {
        int d = data[0].length;
        float[][] centroids = new float[k][];
        List<Integer> ids = new ArrayList<>();
        for (int i = 0; i < data.length; i++) ids.add(i);
        Collections.shuffle(ids, rnd);
        for (int c = 0; c < k; c++) centroids[c] = data[ids.get(c)].clone();
        for (int it = 0; it < iterations; it++) {
            double[][] sum = new double[k][d];
            int[] count = new int[k];
            for (float[] v : data) {
                int c = nearest(v, centroids);
                count[c]++;
                for (int i = 0; i < d; i++) sum[c][i] += v[i];
            }
            for (int c = 0; c < k; c++) {
                if (count[c] == 0) continue;                       // keep an empty centroid where it was
                for (int i = 0; i < d; i++) centroids[c][i] = (float) (sum[c][i] / count[c]);
            }
        }
        return centroids;
    }

    static List<Integer> allIds(int n) {
        List<Integer> ids = new ArrayList<>();
        for (int i = 0; i < n; i++) ids.add(i);
        return ids;
    }

    // The k candidates with the smallest precomputed distance
    static List<Integer> topK(double[] distances, List<Integer> candidates, int k) {
        List<Integer> sorted = new ArrayList<>(candidates);
        sorted.sort(Comparator.comparingDouble(i -> distances[i]));
        return sorted.subList(0, Math.min(k, sorted.size()));
    }

    public static void main(String[] args) {
        int n = 4000, d = 32, k = 10, queries = 100, nlist = 50;
        Random rnd = new Random(3);
        float[][] centres = new float[30][d];
        for (float[] c : centres) for (int i = 0; i < d; i++) c[i] = (float) (rnd.nextGaussian() * 0.7);
        float[][] data = new float[n][d];
        for (int p = 0; p < n; p++) for (int i = 0; i < d; i++) data[p][i] = centres[p % 30][i] + (float) rnd.nextGaussian();
        float[][] qs = new float[queries][d];
        for (int q = 0; q < queries; q++) for (int i = 0; i < d; i++) qs[q][i] = centres[q % 30][i] + (float) rnd.nextGaussian();

        // Build: train centroids, then put every vector in the list of its nearest centroid
        float[][] centroids = kmeans(data, nlist, 10, rnd);
        List<List<Integer>> lists = new ArrayList<>();
        for (int c = 0; c < nlist; c++) lists.add(new ArrayList<>());
        for (int p = 0; p < n; p++) lists.get(nearest(data[p], centroids)).add(p);
        IntSummaryStatistics sizes = lists.stream().mapToInt(List::size).summaryStatistics();
        System.out.println("IVF: " + n + " vectors, nlist=" + nlist + ", list sizes min " + sizes.getMin()
                + " / avg " + (int) sizes.getAverage() + " / max " + sizes.getMax());

        // Ground truth once per query: exact distances to every vector
        double[][] qd = new double[queries][n];
        List<Set<Integer>> truth = new ArrayList<>();
        for (int q = 0; q < queries; q++) {
            for (int i = 0; i < n; i++) qd[q][i] = dist(qs[q], data[i]);
            truth.add(new HashSet<>(topK(qd[q], allIds(n), k)));
        }

        System.out.println();
        System.out.println("nprobe  recall@10  vectors scanned per query (+" + nlist + " centroid checks)");
        for (int nprobe : new int[] {1, 2, 4, 8, 16, 50}) {
            double recall = 0;
            long scanned = 0;
            for (int q = 0; q < queries; q++) {
                // IVF: rank the centroids, scan only the vectors in the nprobe closest lists
                final float[] query = qs[q];
                Integer[] order = new Integer[nlist];
                for (int c = 0; c < nlist; c++) order[c] = c;
                Arrays.sort(order, Comparator.comparingDouble(c -> dist(query, centroids[c])));
                List<Integer> cands = new ArrayList<>();
                for (int p = 0; p < nprobe; p++) cands.addAll(lists.get(order[p]));
                scanned += cands.size();
                Set<Integer> t = truth.get(q);
                recall += topK(qd[q], cands, k).stream().filter(t::contains).count() / (double) k;
            }
            System.out.printf(Locale.ROOT, "%6d  %9.3f  %6d%n", nprobe, recall / queries, scanned / queries);
        }
    }
}
```

```output
IVF: 4000 vectors, nlist=50, list sizes min 16 / avg 80 / max 136

nprobe  recall@10  vectors scanned per query (+50 centroid checks)
     1      0.535      94
     2      0.686     163
     4      0.813     307
     8      0.914     618
    16      0.969    1273
    50      1.000    4000
```

- **nprobe = 1**: sirf ~94 vectors scan (4,000 ka 2.4%), par recall 0.535: aadhe neighbours padosi cells mein the.
- **nprobe = 8**: ~618 scan (15%), recall 0.914. **nprobe = 16**: ~1,273 (32%), recall 0.969. **nprobe = 50** (saari lists) = brute force, recall 1.000.
- nprobe = 1 pe 94 scan hue, average list size 80 se zyada. Kyun? Queries data jaisi distribution se aati hain, toh woh zyaadatar **bhari hui** (dense) lists mein girti hain. List sizes ka imbalance (16 se 136) seedha latency variance banta hai.
- HNSW ke saath compare karo: HNSW ne ~468 computations pe 0.956 diya (3,000 vectors pe), IVF ko ~0.95 ke liye 4,000 mein se ~1,000 scan karne pade. Ye typical hai: same recall pe HNSW kam kaam karta hai; IVF ka fayda kam memory (graph nahi) aur tez build hai.

IVF ki practical baatein:

- **Training data chahiye**: centroids data se seekhe jaate hain. Khaali ya bahut chhoti table pe IVF index banaoge toh centroids bekaar honge. Pehle data load karo, phir index.
- **Drift**: naye vectors purane centroids mein assign hote rehte hain. Data ki distribution badli (naya product category, naya embedding model) toh lists unbalanced, recall girta hai: periodically retrain/rebuild.
- **nlist kitna?** Zyada lists = har list chhoti (tez scan) par sahi recall ke liye zyada nprobe. Ek common starting point √N ke order ka hai, phir apne recall/latency curve pe tune karo.
- IVF akela kam use hota hai; uski asli taakat **PQ ke saath** (IVF-PQ) aati hai: lists mein full vectors ki jagah compressed codes.

## Product quantization: vector ko kuch bytes mein

Memory sabse bada kharcha hai: 768-d float32 vector = 3,072 bytes. **Product quantization (PQ)** ise ~50–100 bytes tak le aata hai:

1. Vector ko **m** barabar sub-vectors mein todo (768 dims, m = 96 → har sub-vector 8 dims ka).
2. Har sub-space mein alag k-means chalao, **256 centroids** (ek "codebook" per sub-space). 256 isliye ki ek centroid ka number 1 byte mein aa jaaye.
3. Har vector ko store karo **m bytes** ke roop mein: har sub-vector ka nearest centroid id. 3,072 bytes → 96 bytes, 32x chhota.

Search mein **asymmetric distance (ADC)**: query compressed nahi hoti. Query aate hi har sub-space ke liye ek table banao: "query ke is sub-vector se us sub-space ke har 256 centroids ki distance" (m × 256 numbers). Ab kisi bhi stored vector ki approximate distance = uske m codes se m table lookups ka sum. Multiply-add ki jagah lookups, aur memory se sirf m bytes padhne.

"Product" naam isliye: m sub-spaces ke 256-256 centroids ka cartesian product 256^m possible "reconstructed vectors" deta hai, bina unhe store kiye. Codebooks khud chhote hain (m × 256 × sub-dim floats).

```java run
import java.util.*;

public class Main {
    static final int N = 4000, D = 32, M = 8, SUB = D / M, KSUB = 256, K = 10, QUERIES = 100;

    static double dist(float[] a, int aOff, float[] b, int bOff, int len) {
        double s = 0;
        for (int i = 0; i < len; i++) { double t = a[aOff + i] - b[bOff + i]; s += t * t; }
        return s;
    }

    // k-means on one sub-space (dimensions [off, off + SUB) of every vector) -> KSUB centroids of SUB dims
    static float[][] trainCodebook(float[][] data, int off, Random rnd) {
        float[][] cents = new float[KSUB][];
        for (int c = 0; c < KSUB; c++) cents[c] = Arrays.copyOfRange(data[rnd.nextInt(N)], off, off + SUB);
        for (int it = 0; it < 8; it++) {
            double[][] sum = new double[KSUB][SUB];
            int[] cnt = new int[KSUB];
            for (float[] v : data) {
                int c = nearest(v, off, cents);
                cnt[c]++;
                for (int i = 0; i < SUB; i++) sum[c][i] += v[off + i];
            }
            for (int c = 0; c < KSUB; c++) if (cnt[c] > 0) for (int i = 0; i < SUB; i++) cents[c][i] = (float) (sum[c][i] / cnt[c]);
        }
        return cents;
    }

    static int nearest(float[] v, int off, float[][] cents) {
        int best = 0;
        double bd = Double.MAX_VALUE;
        for (int c = 0; c < cents.length; c++) {
            double d = dist(v, off, cents[c], 0, SUB);
            if (d < bd) { bd = d; best = c; }
        }
        return best;
    }

    static List<Integer> topK(double[] score, List<Integer> ids, int k) {
        List<Integer> s = new ArrayList<>(ids);
        s.sort(Comparator.comparingDouble(i -> score[i]));
        return s.subList(0, k);
    }

    public static void main(String[] args) {
        Random rnd = new Random(5);
        float[][] centres = new float[30][D];
        for (float[] c : centres) for (int i = 0; i < D; i++) c[i] = (float) (rnd.nextGaussian() * 0.7);
        float[][] data = new float[N][D];
        for (int p = 0; p < N; p++) for (int i = 0; i < D; i++) data[p][i] = centres[p % 30][i] + (float) rnd.nextGaussian();
        float[][] qs = new float[QUERIES][D];
        for (int q = 0; q < QUERIES; q++) for (int i = 0; i < D; i++) qs[q][i] = centres[q % 30][i] + (float) rnd.nextGaussian();

        // Train one codebook per sub-space, then store each vector as M one-byte codes
        float[][][] books = new float[M][][];
        for (int m = 0; m < M; m++) books[m] = trainCodebook(data, m * SUB, rnd);
        byte[][] codes = new byte[N][M];
        for (int p = 0; p < N; p++) for (int m = 0; m < M; m++) codes[p][m] = (byte) nearest(data[p], m * SUB, books[m]);

        int rawBytes = D * 4, codeBytes = M;
        System.out.printf("per vector: float32 %d bytes, PQ %d bytes (%dx smaller); codebooks once: %d KB%n",
                rawBytes, codeBytes, rawBytes / codeBytes, M * KSUB * SUB * 4 / 1024);

        List<Integer> all = new ArrayList<>();
        for (int i = 0; i < N; i++) all.add(i);
        double recallPq = 0, recallRerank = 0;
        for (int q = 0; q < QUERIES; q++) {
            float[] query = qs[q];
            double[] exact = new double[N];
            for (int p = 0; p < N; p++) exact[p] = dist(query, 0, data[p], 0, D);
            Set<Integer> truth = new HashSet<>(topK(exact, all, K));

            // Asymmetric distance: the query stays exact. One table of M x KSUB partial distances per query,
            // then each stored vector costs only M table lookups and additions.
            double[][] table = new double[M][KSUB];
            for (int m = 0; m < M; m++) for (int c = 0; c < KSUB; c++) table[m][c] = dist(query, m * SUB, books[m][c], 0, SUB);
            double[] approx = new double[N];
            for (int p = 0; p < N; p++) {
                double s = 0;
                for (int m = 0; m < M; m++) s += table[m][codes[p][m] & 0xff];
                approx[p] = s;
            }
            List<Integer> pqTop = topK(approx, all, K);
            recallPq += pqTop.stream().filter(truth::contains).count() / (double) K;
            List<Integer> shortlist = topK(approx, all, 50);                // PQ shortlist, exact re-rank
            recallRerank += topK(exact, shortlist, K).stream().filter(truth::contains).count() / (double) K;

            if (q == 0) {
                System.out.println();
                System.out.println("query 0, top-5   exact ids: " + topK(exact, all, 5));
                System.out.println("query 0, top-5      PQ ids: " + topK(approx, all, 5));
                for (int id : topK(exact, all, 3))
                    System.out.printf(Locale.ROOT, "  id %4d  exact dist %.2f  PQ estimate %.2f%n", id, exact[id], approx[id]);
            }
        }
        System.out.println();
        System.out.printf(Locale.ROOT, "recall@10, PQ distances only        : %.3f%n", recallPq / QUERIES);
        System.out.printf(Locale.ROOT, "recall@10, PQ top-50 + exact re-rank: %.3f%n", recallRerank / QUERIES);
    }
}
```

```output
per vector: float32 128 bytes, PQ 8 bytes (16x smaller); codebooks once: 32 KB

query 0, top-5   exact ids: [3870, 1410, 966, 773, 1440]
query 0, top-5      PQ ids: [966, 773, 1410, 1650, 1950]
  id 3870  exact dist 37.66  PQ estimate 41.81
  id 1410  exact dist 38.84  PQ estimate 41.65
  id  966  exact dist 39.55  PQ estimate 39.29

recall@10, PQ distances only        : 0.627
recall@10, PQ top-50 + exact re-rank: 0.977
```

- **Memory**: 128 bytes (32-d float32) → 8 bytes, 16x. Codebooks sirf ek baar, 32 KB, chahe 4,000 vectors hon ya 4 crore.
- **Ranking error**: query 0 ka exact top-1 (id 3870) PQ ke top-5 mein hi nahi hai. Kyun? Uski exact distance 37.66 hai par PQ ka estimate 41.81 (quantisation ne use door dikhaya), jabki id 966 ka estimate (39.29) asli (39.55) ke kareeb hai, toh woh upar aa gaya. PQ distance ek **estimate** hai, aur paas-paas ke candidates ka order isse bigadta hai.
- **PQ akela**: recall@10 0.627. **PQ se top-50 shortlist + full vectors se exact re-rank**: 0.977. Yahi [aie-04](#/topic/aie-04) ka "coarse se candidates, fine se rescore" pattern hai. Full vectors RAM mein na hon toh SSD/disk pe rakh sakte ho: sirf 50 padhne hain.

IVF-PQ (IVFADC) dono ko jodta hai: IVF se kuch lists chuno, un lists mein PQ codes scan karo, top candidates ko re-rank karo. Billion-scale search ka classic recipe yahi hai.

**DiskANN** ek aur raasta hai: graph (Vamana, HNSW jaisa par flat) aur full vectors **SSD pe**, aur sirf PQ codes RAM mein. Search graph pe chalta hai, PQ codes se agla hop chunta hai, aur SSD se kam reads leta hai. Isse ek machine pe bahut bade indexes (RAM se bade) ban jaate hain.

::: note
**Current as of Dec 2026** (docs/ai-facts.md H3, H4, H8): Product quantization: Jégou, Douze, Schmid, IEEE TPAMI (2011); paper IVF ke saath combine karke non-exhaustive search (IVFADC) dikhata hai. DiskANN: Subramanya et al., NeurIPS 2019, "Fast Accurate Billion-point Nearest Neighbor Search on a Single Node", SSD-resident graph index (Vamana); Microsoft ka implementation MIT-licensed hai. OpenSearch ke vector search mein Lucene aur Faiss engines hain, Faiss product quantization ke saath; Elasticsearch 9.0 float vectors ko default se `int8_hnsw` index karta hai.
:::

## Tuning table

| Parameter | Badhao toh recall | Latency | Memory | Build time |
|---|---|---|---|---|
| HNSW `M` | Upar | Thoda upar | Upar (graph ~M × 8 bytes/vector) | Upar |
| HNSW `efConstruction` | Upar (behtar graph) | Koi asar nahi (query pe) | Koi asar nahi | Upar |
| HNSW `efSearch` | Upar | Upar | Koi asar nahi | Koi asar nahi |
| IVF `nlist` | Same nprobe pe neeche | Same nprobe pe neeche (lists chhoti) | Thoda (centroids) | Upar (k-means) |
| IVF `nprobe` | Upar | Upar | Koi asar nahi | Koi asar nahi |
| PQ `m` (sub-vectors) | Upar (kam compression) | Thoda upar | Upar (m bytes/vector) | Upar |
| Re-rank depth (shortlist size) | Upar | Upar (full vectors padhne) | Full vectors kahin chahiye | Koi asar nahi |
| Quantisation (float32 → int8 → binary) | Neeche | Neeche (kam bytes) | Bahut neeche | Thoda |

Tuning ka tareeka: ek fixed query set, brute force ground truth, aur har configuration ka (recall@10, p95 latency, memory) naapo. Ek curve banta hai; product requirement se point chuno ("recall ≥ 0.95, p95 ≤ 30 ms"). Query-time knobs (`efSearch`, `nprobe`, re-rank depth) runtime pe badal sakte ho, build-time knobs (`M`, `efConstruction`, `nlist`, PQ `m`) ke liye rebuild chahiye. Isliye build-time pe thoda generous raho.

## Filtering: ANN aur WHERE clause ki ladai

Asli queries mein lagbhag hamesha filter hota hai: `tenant_id = 42`, `language = 'hi'`, `created_at > last month`, `user ke permission wale documents`. Teen tareeke:

- **Post-filter**: ANN se top-ef candidates lo, phir filter lagao. Simple, par agar filter **selective** hai (sirf 2% rows pass karti hain), toh 40 candidates mein se ~1 hi bachega. User ko 10 ki jagah 1 result, ya zero.
- **Pre-filter**: pehle filter (normal B-tree index se), phir bache hue rows pe exact search. Selective filter pe bahut achha (rows kam), par broad filter (50% rows) pe ye brute force ban jaata hai.
- **Filter during search / iterative scan**: ANN traversal ke dauran filter check karo, aur jab tak k matching results na milein, aur candidates explore karte raho (ef badhate raho). Engines isko alag-alag tareeke se karte hain.

```java run
import java.util.*;

public class Main {
    static final int N = 5000, D = 32, K = 10, QUERIES = 100;

    static double dist(float[] a, float[] b) {
        double s = 0;
        for (int i = 0; i < a.length; i++) { double t = a[i] - b[i]; s += t * t; }
        return s;
    }

    static final String[] TENANT = new String[N];      // acme is small (about 2%), globex is about half
    static String tenantOf(int id) { return TENANT[id]; }

    // Stand-in for an ANN index: returns the `ef` nearest ids. A real index returns roughly these
    // (a bit worse), which only makes the post-filter problem below worse.
    static List<Integer> ann(double[] distances, int ef) {
        Integer[] ids = new Integer[N];
        for (int i = 0; i < N; i++) ids[i] = i;
        Arrays.sort(ids, Comparator.comparingDouble(i -> distances[i]));
        return Arrays.asList(ids).subList(0, Math.min(ef, N));
    }

    record Result(double returned, double recall, double examined) {}

    public static void main(String[] args) {
        Random rnd = new Random(9);
        Random tenants = new Random(10);
        for (int i = 0; i < N; i++) {
            double u = tenants.nextDouble();
            TENANT[i] = u < 0.02 ? "acme" : u < 0.52 ? "globex" : "initech";
        }
        float[][] centres = new float[30][D];
        for (float[] c : centres) for (int i = 0; i < D; i++) c[i] = (float) (rnd.nextGaussian() * 0.7);
        float[][] data = new float[N][D];
        for (int p = 0; p < N; p++) for (int i = 0; i < D; i++) data[p][i] = centres[p % 30][i] + (float) rnd.nextGaussian();
        float[][] qs = new float[QUERIES][D];
        for (int q = 0; q < QUERIES; q++) for (int i = 0; i < D; i++) qs[q][i] = centres[q % 30][i] + (float) rnd.nextGaussian();

        System.out.println("rows per tenant: " + Arrays.stream(TENANT).collect(java.util.stream.Collectors.groupingBy(t -> t, TreeMap::new, java.util.stream.Collectors.counting())));
        System.out.println("k=10, ANN candidate list ef=40, 100 queries; numbers are averages per query");
        System.out.println("tenant   strategy                         returned  recall  rows examined");
        for (String tenant : List.of("globex", "acme")) {
            Map<String, double[]> acc = new LinkedHashMap<>();
            for (String s : List.of("post-filter (ANN, then WHERE)", "iterative scan (grow ef)", "pre-filter (exact on tenant)"))
                acc.put(s, new double[3]);
            for (float[] q : qs) {
                double[] dd = new double[N];
                for (int i = 0; i < N; i++) dd[i] = dist(q, data[i]);
                List<Integer> tenantRows = new ArrayList<>();
                for (int i = 0; i < N; i++) if (tenantOf(i).equals(tenant)) tenantRows.add(i);
                tenantRows.sort(Comparator.comparingDouble(i -> dd[i]));
                Set<Integer> truth = new HashSet<>(tenantRows.subList(0, K));

                // 1. Post-filter: take the ANN's 40 candidates, then drop other tenants
                List<Integer> post = ann(dd, 40).stream().filter(i -> tenantOf(i).equals(tenant)).limit(K).toList();
                add(acc.get("post-filter (ANN, then WHERE)"), post, truth, 40);

                // 2. Iterative scan: keep doubling ef until K rows pass the filter (capped, like max_scan_tuples)
                int ef = 40;
                List<Integer> iter = List.of();
                while (true) {
                    iter = ann(dd, ef).stream().filter(i -> tenantOf(i).equals(tenant)).limit(K).toList();
                    if (iter.size() >= K || ef >= 2000) break;
                    ef *= 2;
                }
                add(acc.get("iterative scan (grow ef)"), iter, truth, ef);

                // 3. Pre-filter: use an ordinary index on tenant_id, then exact distance on those rows only
                add(acc.get("pre-filter (exact on tenant)"), tenantRows.subList(0, K), truth, tenantRows.size());
            }
            for (var e : acc.entrySet()) {
                double[] a = e.getValue();
                System.out.printf(Locale.ROOT, "%-8s %-32s %8.1f  %6.2f  %13.0f%n", tenant, e.getKey(), a[0] / QUERIES, a[1] / QUERIES, a[2] / QUERIES);
            }
        }
    }

    static void add(double[] acc, List<Integer> found, Set<Integer> truth, int examined) {
        acc[0] += found.size();
        acc[1] += found.stream().filter(truth::contains).count() / (double) K;
        acc[2] += examined;
    }
}
```

```output
rows per tenant: {acme=93, globex=2470, initech=2437}
k=10, ANN candidate list ef=40, 100 queries; numbers are averages per query
tenant   strategy                         returned  recall  rows examined
globex   post-filter (ANN, then WHERE)        10.0    1.00             40
globex   iterative scan (grow ef)             10.0    1.00             40
globex   pre-filter (exact on tenant)         10.0    1.00           2470
acme     post-filter (ANN, then WHERE)         0.7    0.07             40
acme     iterative scan (grow ef)             10.0    1.00            922
acme     pre-filter (exact on tenant)         10.0    1.00             93
```

- **globex** (49% rows): post-filter bhi theek hai (40 candidates mein ~20 globex), aur pre-filter faltu mehenga (2,470 rows exact scan).
- **acme** (93 rows, ~2%): post-filter **0.7 results** deta hai, recall 0.07. Ye wahi bug hai jo production mein "naye/chhote customers ko search mein kuch nahi milta" ke roop mein aata hai. Iterative scan ne 10 results diye par average ~922 rows examine kiye (ef 40 se double karte-karte jab tak 10 acme rows na milein); pre-filter ne sirf 93 rows exact scan ki aur perfect answer diya.
- Seekh: **filter ki selectivity** strategy decide karti hai. Chhota subset → pre-filter + exact (ya per-tenant partition/index). Bada subset → ANN + post-filter ya iterative scan. Achhe engines query planner mein ye decision khud lete hain; tumhe phir bhi apne data pe check karna chahiye.

Multi-tenant systems ke liye structural options:

| Option | Kab |
|---|---|
| Ek shared index + tenant filter | Bahut tenants, sab chhote-medium, engine filtered search achha karta hai |
| Har bade tenant ka alag partition / index | Kuch bade tenants, isolation chahiye (unka data doosron ka recall na bigaade) |
| Chhote tenants ke liye brute force (pre-filter) | Per-tenant vectors kuch hazaar |
| Alag namespace / collection per tenant | Managed vector DBs mein common; strict isolation, deletes aasaan |

Permission filtering (user sirf woh documents dekhe jinka access hai) security ka sawaal hai, sirf relevance ka nahi: filter retrieval pe hi lagna chahiye, LLM ke baad nahi ([aie-10](#/topic/aie-10), [aie-17](#/topic/aie-17)).

::: interview
"Multi-tenant RAG hai. Ek chhote tenant ki queries pe aksar 1-2 hi results aate hain, bade tenants theek hain. Kya ho raha hai?" Strong answer: "Ye post-filtering ka classic symptom lagta hai. ANN index poore data pe top-ef candidates deta hai, aur tenant filter baad mein lagta hai. Chhota tenant data ka 1-2% hai, toh 40 candidates mein se ek-do hi uske hote hain. Fix options: engine ka filtered ya iterative search on karo, jo k matches milne tak explore karta hai; chhote tenants ke liye pre-filter karke exact search (unke paas kuch hazaar vectors hi hain); ya bade tenants ko alag partition/index. Main per-tenant recall naapunga, overall average nahi, kyunki average bade tenants ki wajah se achha dikhega. Aur tenant filter security bhi hai, toh woh hamesha retrieval ke andar lagega."
:::

## pgvector: Postgres ke andar vector search

Agar tumhara data pehle se Postgres mein hai, toh **pgvector** extension aksar sabse simple shuruaat hai: vectors normal table ke column, joins, transactions, backups, permissions sab wahi.

```sql
CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE doc_chunk (
    id          BIGSERIAL PRIMARY KEY,
    tenant_id   BIGINT       NOT NULL,
    doc_id      BIGINT       NOT NULL,
    content     TEXT         NOT NULL,
    embedding   vector(768)  NOT NULL      -- dims must match the embedding model
);

-- Nearest 10 chunks by cosine distance (<=> is cosine DISTANCE: 0 = same direction)
SELECT id, doc_id, 1 - (embedding <=> $1) AS cosine_similarity
FROM doc_chunk
ORDER BY embedding <=> $1
LIMIT 10;
```

Distance operators (har ek "chhota = paas" hai, kyunki index ascending order mein chalta hai):

| Operator | Distance |
|---|---|
| `<->` | L2 (Euclidean) |
| `<#>` | **Negative** inner product (isliye `ORDER BY` ascending kaam karta hai; similarity chahiye toh `* -1`) |
| `<=>` | Cosine distance (`1 - cosine`) |
| `<+>` | L1 |
| `<~>` / `<%>` | Hamming / Jaccard (`bit` vectors) |

Bina index ke ye query exact scan hai (brute force, recall 100%). Index:

```sql
-- HNSW index; the operator class must match the operator in ORDER BY (cosine here)
CREATE INDEX doc_chunk_embedding_hnsw
    ON doc_chunk USING hnsw (embedding vector_cosine_ops)
    WITH (m = 16, ef_construction = 64);

-- Query-time recall vs latency knob, for this transaction only
BEGIN;
SET LOCAL hnsw.ef_search = 100;
SELECT id FROM doc_chunk ORDER BY embedding <=> $1 LIMIT 10;
COMMIT;

-- IVFFlat alternative: build AFTER loading data, the lists are trained on it
CREATE INDEX doc_chunk_embedding_ivf
    ON doc_chunk USING ivfflat (embedding vector_cosine_ops) WITH (lists = 1000);
SET ivfflat.probes = 32;
```

Galti jo sab karte hain: index `vector_l2_ops` se banaya aur query `<=>` (cosine) se ki. Operator aur operator class match na hon toh Postgres index use hi nahi karega, aur har query chupchaap sequential scan ban jaayegi. `EXPLAIN` se check karo.

Filters ke saath:

```sql
-- A normal B-tree index on the filter column: for selective filters the planner can
-- pick these rows first and compute exact distances on them (pre-filter)
CREATE INDEX ON doc_chunk (tenant_id);

SELECT id FROM doc_chunk
WHERE tenant_id = 42
ORDER BY embedding <=> $1
LIMIT 10;

-- A few big, fixed filter values: a partial HNSW index per value
CREATE INDEX ON doc_chunk USING hnsw (embedding vector_cosine_ops) WHERE (tenant_id = 7);

-- Strong isolation per tenant: list partitioning (each partition gets its own index)
CREATE TABLE doc_chunk_p (tenant_id BIGINT NOT NULL, embedding vector(768)) PARTITION BY LIST (tenant_id);

-- Iterative index scans: keep scanning the index until enough rows pass the WHERE clause
SET hnsw.iterative_scan = strict_order;
```

Distance threshold ke saath query ("sirf woh jo itne paas hon") ke liye pgvector docs materialised CTE suggest karte hain, filter CTE ke bahar:

```sql
WITH nearest AS MATERIALIZED (
    SELECT id, embedding <=> $1 AS distance
    FROM doc_chunk
    ORDER BY distance
    LIMIT 20
)
SELECT id, distance FROM nearest WHERE distance < 0.3 ORDER BY distance;
```

Memory bachane ke liye float16 (`halfvec`) mein index, aur binary quantisation + re-rank:

```sql
-- Index a half-precision copy (expression index), query with the same cast
CREATE INDEX ON doc_chunk USING hnsw ((embedding::halfvec(768)) halfvec_cosine_ops);
SELECT id FROM doc_chunk ORDER BY embedding::halfvec(768) <=> $1::halfvec(768) LIMIT 10;

-- Binary quantisation for a fast shortlist, then exact re-rank on the full vectors
CREATE INDEX ON doc_chunk USING hnsw ((binary_quantize(embedding)::bit(768)) bit_hamming_ops);
SELECT id FROM (
    SELECT id, embedding FROM doc_chunk
    ORDER BY binary_quantize(embedding)::bit(768) <~> binary_quantize($1::vector(768))
    LIMIT 100
) shortlist
ORDER BY embedding <=> $1
LIMIT 10;
```

::: note
**Current as of Dec 2026** (docs/ai-facts.md H5, H6): pgvector **1.0.0** 2026-12-08 ko release hua: HNSW ke liye iterative index scans ab **default on**, async I/O, aur Postgres 13/14 support hata. HNSW 0.5.0 (Aug 2023) mein aaya, `halfvec`/`sparsevec`/`bit` indexing 0.7.0 (Apr 2024), iterative scans 0.8.0 (Oct 2024). Index limits: `vector` 2,000 dims, `halfvec` 4,000, `bit` 64,000; storage limits: `vector`/`halfvec` 16,000 dims, `sparsevec` 16,000 non-zeros. Matlab 3072-d embedding `vector` column mein store ho jaayega par uspe HNSW index nahi banega: `halfvec` expression index ya Matryoshka truncation ([aie-04](#/topic/aie-04)) chahiye. 1.0 ka upgrade note: distance filter wali queries (`WHERE embedding <-> q < 5 ORDER BY ... LIMIT`) slow ho sakti hain; fix upar wala materialised CTE. Ye "upgrade notes padho" ka achha example hai.
:::

### Postgres kaafi hai, ya vector database?

| Postgres + pgvector kaafi hai jab | Dedicated vector DB / search engine tab |
|---|---|
| Vectors kuch million se kuch crore tak, ek bade node mein fit | Kai crore se arab, sharding/replication khud nahi karna |
| Data aur metadata pehle se Postgres mein; joins, transactions chahiye | Write-heavy ingestion jo OLTP database pe load daale |
| Filters SQL se, team SQL jaanti hai | Heavy filtered search, bahut tenants, per-tenant isolation built-in chahiye |
| Ek kam system chalana (backups, auth, monitoring wahi) | Hybrid search (BM25 + vector), quantisation, disk-based indexes out of the box |
| QPS moderate | Bahut high QPS, alag se scale karna hai |

Sabse common galti dono taraf: ek million vectors ke liye naya distributed system khada karna, ya 50 crore vectors ko ek Postgres pe thoosna. Numbers se decide karo (scale section), aur shuruaat simple se karo.

Vector stores, ek-ek line (Dec 2026 tak; features aur licences badalte rehte hain, choose karne se pehle current docs padho):

::: note
**Current as of Dec 2026** (docs/ai-facts.md H7, H8): **Pinecone**: managed service (serverless indexes; pod-based legacy). **Qdrant**: Apache-2.0, Rust. **Weaviate**: BSD-3-Clause / Weaviate License, Go. **Milvus**: Apache-2.0, Go. **Chroma**: Apache-2.0, Rust. **Faiss**: MIT library, database nahi (index algorithms; persistence, replication, filtering ka system tumhe banana hai). **Elasticsearch**: `dense_vector` kNN HNSW pe, 9.0 mein float vectors default `int8_hnsw`. **OpenSearch**: Lucene aur Faiss engines, Faiss PQ ke saath.
:::

## Scale ki maths

50 million vectors, 768 dims: alag encodings mein memory, aur HNSW graph ka overhead (M = 16). Sab **illustrative** back-of-envelope hai: asli systems mein ids, metadata, fragmentation aur headroom upar se.

```java run
import java.util.*;

public class Main {
    static final long N = 50_000_000L;
    static final int DIMS = 768;

    static String gb(double bytes) { return String.format(Locale.ROOT, "%7.1f GB", bytes / 1e9); }

    public static void main(String[] args) {
        // HNSW graph: layer 0 stores up to 2*M neighbour ids per node (4-byte ints). About 1/M of the nodes
        // also live on layer 1, 1/M^2 on layer 2, ..., each with up to M links: a small extra on top.
        int m = 16;
        double upperLayers = 0;
        for (int level = 1; level < 10; level++) upperLayers += Math.pow(1.0 / m, level) * m * 4;
        double graphPerVector = 2 * m * 4 + upperLayers;
        System.out.printf(Locale.ROOT, "HNSW M=%d graph: %.1f bytes per vector (layer 0: %d, upper layers: %.1f)%n",
                m, graphPerVector, 2 * m * 4, upperLayers);
        System.out.println();

        Map<String, Double> perVector = new LinkedHashMap<>();
        perVector.put("float32", DIMS * 4.0);
        perVector.put("float16", DIMS * 2.0);
        perVector.put("int8", DIMS * 1.0);
        perVector.put("binary (1 bit/dim)", DIMS / 8.0);
        perVector.put("PQ, 96 sub-vectors x 1 byte", 96.0);
        perVector.put("PQ, 48 sub-vectors x 1 byte", 48.0);

        System.out.println(N / 1_000_000 + "M vectors x " + DIMS + " dims");
        System.out.printf("%-30s %9s %12s %15s%n", "encoding", "bytes/vec", "vectors", "+ HNSW graph");
        for (var e : perVector.entrySet()) {
            double b = e.getValue();
            System.out.printf(Locale.ROOT, "%-30s %9.0f %12s %15s%n", e.getKey(), b, gb(N * b), gb(N * (b + graphPerVector)));
        }

        System.out.println();
        System.out.println("DiskANN-style layout (graph + full vectors on SSD, compressed codes in RAM):");
        System.out.println("  RAM: PQ codes (96 B)      " + gb(N * 96.0));
        System.out.println("  SSD: float32 + graph      " + gb(N * (DIMS * 4.0 + graphPerVector)));

        System.out.println();
        int machineRamGb = 64;                                       // illustrative node size
        double needed = N * (DIMS * 4.0 + graphPerVector) / 1e9;
        System.out.printf(Locale.ROOT, "float32 + HNSW in RAM needs ~%.0f GB: about %d nodes of %d GB (before replicas and headroom)%n",
                needed, (int) Math.ceil(needed / machineRamGb), machineRamGb);
    }
}
```

```output
HNSW M=16 graph: 132.3 bytes per vector (layer 0: 128, upper layers: 4.3)

50M vectors x 768 dims
encoding                       bytes/vec      vectors    + HNSW graph
float32                             3072     153.6 GB        160.2 GB
float16                             1536      76.8 GB         83.4 GB
int8                                 768      38.4 GB         45.0 GB
binary (1 bit/dim)                    96       4.8 GB         11.4 GB
PQ, 96 sub-vectors x 1 byte           96       4.8 GB         11.4 GB
PQ, 48 sub-vectors x 1 byte           48       2.4 GB          9.0 GB

DiskANN-style layout (graph + full vectors on SSD, compressed codes in RAM):
  RAM: PQ codes (96 B)          4.8 GB
  SSD: float32 + graph        160.2 GB

float32 + HNSW in RAM needs ~160 GB: about 3 nodes of 64 GB (before replicas and headroom)
```

Kaise padhein:

- **Graph overhead**: layer 0 pe 2M = 32 neighbour ids × 4 bytes = 128 bytes, upar ki layers ~4 bytes aur. ~132 bytes per vector, hnswlib ke "M × 8–10 bytes" (128–160) rule ke andar.
- **float32 + HNSW**: ~160 GB RAM. Ek 64 GB node pe nahi aayega: 3 nodes (sharding) chahiye, replicas aur headroom alag.
- **int8 + HNSW**: ~45 GB, ek bade node pe fit. Recall pe asar aksar chhota ([aie-04](#/topic/aie-04) toy mein 0.98).
- **PQ 96 bytes**: vectors sirf 4.8 GB. Ab graph (6.6 GB) vectors se bada ho gaya! Compression ke baad index structure ka overhead dominate karta hai, isliye IVF-PQ (graph nahi, sirf inverted lists) billion-scale pe popular hai.
- **DiskANN-style**: RAM mein sirf PQ codes (~4.8 GB), baaki ~160 GB SSD pe. RAM sasta nahi hota, SSD hota hai.

### Sharding aur replication

Jab index ek node mein na aaye:

- **Shard** karo (by hash of id, ya by tenant). Query har shard pe jaati hai (scatter), har shard apna top-k deta hai, aur coordinator unhe ek heap se merge karta hai (gather): global top-k = shards ke top-k ka top-k. Tenant se shard karo toh tenant ki query ek hi shard pe jaati hai (sasta), par bade tenant se hot shard. [hld-11](#/topic/hld-11) ki sharding baatein yahan bhi lagti hain.
- **Replicate** karo QPS aur availability ke liye: har replica ke paas poora shard index.
- Latency = sabse slow shard: scatter-gather mein tail latency badhti hai ([hld-22](#/topic/hld-22) ke p99 ki tarah dekho).

```mermaid
flowchart LR
    Q["query vector"] --> C["coordinator"]
    C --> S1["shard 1: top-k"]
    C --> S2["shard 2: top-k"]
    C --> S3["shard 3: top-k"]
    S1 --> M["merge with a heap: global top-k"]
    S2 --> M
    S3 --> M
```

## Updates aur deletes

Vector index static nahi hota: documents aate hain, badalte hain, delete hote hain (aur "delete karo" GDPR ya customer request se bhi aa sakta hai).

- **Insert**: HNSW mein incremental (naya node, links jodo). IVF mein nearest list mein daal do, par centroids purane rehte hain (drift). PQ mein naye vector ko existing codebooks se encode karo.
- **Update** = delete + insert (text badla toh naya embedding, [aie-04](#/topic/aie-04) ka `content_sha256`).
- **Delete**: HNSW graph se node seedha hataoge toh uske through jaane wale raaste toot jaate hain. Isliye zyaadatar systems **tombstone** lagate hain: node "deleted" mark, search mein result se skip, par navigation ke liye graph mein rehta hai. Tombstones badhe toh search ko zyada over-fetch karna padta hai (filter jaisa hi problem) aur memory waste. Isliye periodic **compaction / rebuild**: deleted nodes hata ke graph dobara banao, ya background mein naya index bana ke swap.
- **Postgres/pgvector** mein delete aur update normal MVCC rows hain; index entries `VACUUM` se saaf hoti hain. Bade deletes ke baad vacuum aur index health dekho.
- **Freshness**: write path pe embedding + index insert synchronous karoge toh writes slow; async (queue + worker) karoge toh naya document kuch seconds baad searchable. Product decide karta hai kitni der chalegi. Aur "delete" ke liye ye bhi socho ki deleted document kahin cache ya LLM context mein toh nahi pada ([hld-13](#/topic/hld-13)).

::: warn
Hard deletes (legal / privacy) ke liye tombstone kaafi nahi hai: vector abhi bhi storage mein hai. Policy chahiye ki compaction kitne time mein hoga, backups aur replicas se bhi kab hatega, aur embeddings ko bhi personal data ki tarah treat karo ([aie-04](#/topic/aie-04) security).
:::

## Hybrid search ka preview

Vector search akela kaafi nahi hai: exact ids, rare names, codes aur negation pe woh kamzor hai ([aie-04](#/topic/aie-04) failure modes). Production retrieval aksar **hybrid** hota hai: BM25 (inverted index, [hld-25](#/topic/hld-25)) se ek list, vector ANN se doosri, dono ko rank fusion (jaise RRF) se jodo, phir reranker. Ye poora [aie-10](#/topic/aie-10) mein, aur RAG app ka system design [hld-d30](#/topic/hld-d30) mein.

## Interview traps: "kya hoga?"

Pehle khud socho, phir answer.

### Trap 1: "vector search hai toh vector DB chahiye"

2 lakh chunks, 20 QPS ka internal tool. Teammate Pinecone/Milvus cluster lagana chahta hai.

**Answer**: Maths pehle: 2 lakh × 768 × 4 ≈ 600 MB, brute force ek query pe kuch tens of ms ek core pe. Exact search (ya pgvector bina index / HNSW index ke saath, agar data Postgres mein hai) recall 100% ke saath kaafi hai. Naya distributed system = naya ops, backups, auth, sync. Jab scale (crores), QPS ya filtering ki zaroorat ho, tab dedicated system.

### Trap 2: `ef_search` k se chhota

`LIMIT 50` wali query, `hnsw.ef_search` 40 pe. Kya hoga?

**Answer**: HNSW ka candidate list ef size ka hai; usse zyada results woh ek scan mein de hi nahi sakta (hnswlib bhi `ef ≥ k` maangta hai). Ya toh kam results aayenge ya engine andar se ef badhayega/iterative scan karega (engine pe depend). Rule: ef_search ≥ k, aur recall ke liye usually k se kaafi bada.

### Trap 3: tenant filter aur khaali results

Shared HNSW index, `WHERE tenant_id = 42 ORDER BY embedding <=> q LIMIT 10`. Tenant 42 ke sirf 0.5% rows hain. Kya hoga?

**Answer**: Post-filter mode mein index poore data ke top-ef candidates deta hai, unmein tenant 42 ke shayad ek bhi na hon: 0–2 results (toy mein 2% tenant pe 0.7 average). Fix: iterative/filtered scan (pgvector mein `hnsw.iterative_scan`; kis version se aaya aur kab default bana, upar ka note box dekho), selective filter pe B-tree index + exact search, ya bade tenants ke liye partition/partial index. Per-tenant recall monitor karo.

### Trap 4: index ka operator class galat

Index `vector_l2_ops` se bana, queries `ORDER BY embedding <=> $1` (cosine) se. Vectors normalised hain. Index use hoga?

**Answer**: Nahi. Postgres ko operator aur operator class match chahiye; `<=>` ke liye `vector_cosine_ops` index chahiye. Ranking normalised vectors pe same hoti, par planner ko ye nahi pata, toh har query sequential scan: chhote data pe pata nahi chalega, bade pe latency phat jaayegi. Ya index cosine ops se banao, ya query `<->` se karo. `EXPLAIN` se verify.

### Trap 5: IVF index khaali table pe

Naye project mein migration ne pehle `CREATE INDEX ... USING ivfflat` chalaya, phir 50 lakh rows load hui. Recall kharab kyun hai?

**Answer**: IVF ke centroids index build ke waqt maujood data se seekhe jaate hain. Khaali ya bahut chhoti table pe bane centroids asli distribution ko represent nahi karte: lists bahut unbalanced, recall gira. Fix: data load ke baad index banao (ya rebuild karo), aur bade data drift ke baad dobara. HNSW ko training nahi chahiye, isliye ye problem usmein nahi.

### Trap 6: PQ distances ko final score maan lena

IVF-PQ index se top-10 seedha user ko, aur unke PQ scores se "relevance cutoff" lagaya. Kya galat hai?

**Answer**: PQ distance ek estimate hai: paas-paas ke candidates ka order bigadta hai (toy mein exact top-1 PQ top-5 mein bhi nahi tha, recall@10 0.627). Fix: PQ se bada shortlist (50–100), phir full-precision vectors se re-rank (0.977), aur cutoff exact scores pe lagao.

### Trap 7: "deleted" document phir bhi search mein

Customer ne document delete kiya, par woh kabhi-kabhi RAG answers mein dikh raha hai. Kahan dekhoge?

**Answer**: Pipeline ke har hisse mein: kya delete event vector index tak pahuncha (async queue atka?), kya index tombstone ke saath result filter karta hai, kya koi replica/shard purana hai, kya retrieval results ya LLM answers cache mein hain. Fix: delete ko idempotent event bana ke har store (DB, vector index, cache) pe apply karo, aur deletion ka end-to-end test likho. Legal delete ke liye compaction aur backups ki policy bhi.

## Quick recap

- Problem: N vectors (d dims) mein se query ke k nearest, ek metric ke saath. Exact = kNN, approximate = ANN.
- Brute force: size-k heap, O(N·d) per query, 100% recall, koi index nahi. ~1 lakh vectors tak (kam QPS) aksar kaafi; selective filter ke baad bhi.
- ANN ko recall@k (vs brute force) + p95 latency + memory + build time se naapo. ANN recall ≠ retrieval relevance.
- HNSW: layered graph (skip list jaisa), greedy descent, layer 0 pe ef-size best-first search. M (links, memory), efConstruction (build quality), efSearch (recall vs latency, ≥ k). Inserts aasaan, deletes = tombstones. Memory ~M × 8 bytes per vector graph.
- IVF: k-means se nlist lists, nprobe lists scan. Training data chahiye, drift pe rebuild, kinare ki queries ke liye nprobe badhao.
- PQ: m sub-vectors, 256 centroids each, m bytes per vector; ADC tables se tez estimate; shortlist + exact re-rank. IVF-PQ billion-scale; DiskANN = graph + vectors SSD pe, PQ codes RAM mein.
- Filtering: post-filter selective filters pe results kha jaata hai; pre-filter chhote subsets pe; iterative/filtered scan beech ka. Per-tenant recall naapo; permission filter retrieval pe.
- pgvector: `vector(n)`, `<=>` cosine distance, `<->` L2, `<#>` negative inner product; HNSW `vector_cosine_ops` (operator match zaroori), `SET LOCAL hnsw.ef_search`; IVFFlat data load ke baad; halfvec, binary_quantize + re-rank; iterative scans filtered queries ke liye (current default note box mein).
- Scale: 50M × 768 float32 ≈ 154 GB + graph ~6.6 GB; int8 ~45 GB with graph; PQ pe graph overhead dominate. Shard (scatter-gather heap merge) + replicate.
- Hybrid (BM25 + vector + rerank) next: [aie-10](#/topic/aie-10).

::: card
@q Vector search ka problem precisely kya hai, aur kNN vs ANN mein kya farak hai?
@a N vectors (d dimensions) mein se query vector ke k sabse paas wale vectors nikaalna, ek metric (cosine, dot, L2) ke hisaab se. kNN exact answer deta hai (brute force ya exact index). ANN approximate hai: kuch sahi neighbours chhoot sakte hain, par query bahut tez hoti hai. Kitna chhoota, use recall@k se naapte hain.
:::

::: card
@q Brute force top-k kaise karoge, aur kab woh kaafi hai?
@a Har vector se distance nikaalo aur ek size-k min-heap rakho jiska root rakhe hue k mein sabse kharab ho; naya behtar ho toh root replace. Cost O(N·d) per query, heap ka O(N log k) chhota. Kuch hazaar se ~1 lakh vectors aur moderate QPS pe ye aksar kaafi hai, recall 100%, index aur tuning nahi, filters aur deletes trivial. Selective filter ke baad bache subset pe bhi brute force best hai.
:::

::: card
@q recall@k kya hai aur ise kaise naapte hain?
@a recall@k = ANN ke top-k aur exact top-k ka intersection / k. Asli queries ka sample lo, brute force se offline exact answer nikaalo, aur har index configuration ka recall naapo, saath mein p95 latency aur memory. Yaad rakho ye ANN ki accuracy hai, retrieval relevance nahi: relevance human-labelled eval set se naapte hain.
:::

::: card
@q HNSW ko simple words mein explain karo.
@a Multi-layer proximity graph, skip list jaisa. Har vector ka random level, upar ki layers pe exponentially kam nodes aur lambe links. Search top layer ke entry point se greedy chalti hai (har step query ke sabse paas neighbour pe), local minimum pe ek layer neeche; layer 0 pe ef size ki candidate list ke saath best-first search aur top k return. Build mein har naya vector isi tarah search karke M diverse neighbours se judta hai.
:::

::: card
@q HNSW ke M, efConstruction aur efSearch kya control karte hain?
@a M = har node ke links: zyada M = behtar recall, zyada memory (~M × 8–10 bytes per vector) aur slow build. efConstruction = build time candidate list: zyada = behtar graph, slow build. efSearch = query time candidate list (≥ k): zyada = behtar recall, zyada latency. efSearch runtime pe badal sakte ho; M aur efConstruction ke liye rebuild chahiye.
:::

::: card
@q HNSW mein neighbour selection heuristic kyun chahiye?
@a Sirf closest M lene se clustered data pe ek cluster ke saare links usi cluster mein reh jaate hain, aur doosre clusters tak raasta kam hota hai, toh greedy search atak jaati hai aur recall girta hai. Heuristic ek candidate tabhi leta hai jab woh pehle chune gaye neighbours se zyada base node ke paas ho, isse links alag directions mein jaate hain aur clusters ke beech bridges bante hain.
:::

::: card
@q IVF index kaise kaam karta hai aur nprobe ka kya role hai?
@a k-means se nlist centroids train karo, har vector ko nearest centroid ki list mein daalo. Query saare centroids se compare hoti hai, sabse paas ke nprobe centroids chune jaate hain, aur sirf unki lists scan hoti hain. Query cell ke kinare pe ho toh neighbours padosi cell mein ho sakte hain, isliye nprobe badhane se recall badhta hai, aur scan (latency) bhi. nprobe = nlist matlab brute force.
:::

::: card
@q IVF ki practical problems kya hain?
@a Centroids data se train hote hain, toh khaali ya chhoti table pe index banaoge toh bekaar centroids aur kharab recall: data load ke baad banao. Data drift (naye categories, naya embedding model) pe lists unbalanced hoti hain: retrain/rebuild. List sizes ka imbalance latency variance banata hai. Same recall pe HNSW se zyada vectors scan karne padte hain, par memory kam aur build tez.
:::

::: card
@q Product quantization kya hai?
@a Vector ko m sub-vectors mein todo, har sub-space mein 256 centroids ka codebook (k-means), aur har vector ko m bytes ke codes ke roop mein store karo. 768-d float32 (3,072 bytes) m = 96 pe 96 bytes ban jaata hai, 32x chhota. Search mein query exact rehti hai: har sub-space ke liye query-to-centroid distance table, aur har stored vector ki distance = m table lookups ka sum (asymmetric distance).
:::

::: card
@q PQ ke saath re-ranking kyun zaroori hai?
@a PQ distance ek estimate hai, quantisation error se paas-paas ke candidates ka order bigadta hai: sahi top-1 shortlist ke neeche ja sakta hai. Toh PQ se bada shortlist (50–100) lo aur un candidates ko full-precision vectors se exact score karo. Toy mein PQ akela recall@10 0.627 tha, top-50 + re-rank ke baad 0.977. Full vectors SSD pe bhi reh sakte hain, sirf shortlist padhna hai.
:::

::: card
@q DiskANN ka idea kya hai?
@a Index RAM se bada ho toh graph (Vamana, HNSW jaisa) aur full vectors SSD pe rakho, aur sirf compressed PQ codes RAM mein. Search graph pe chalta hai, PQ codes se agla hop chunta hai, aur SSD reads kam rakhta hai; final re-rank full vectors se. Isse ek machine pe bahut bade (billion-scale) indexes ban jaate hain, kyunki SSD RAM se kaafi sasta hai.
:::

::: card
@q Vector search mein post-filtering ka problem kya hai?
@a ANN pehle poore data ka top-ef deta hai, phir filter lagta hai. Selective filter (jaise ek chhota tenant, 2% rows) pe un candidates mein se ek-do hi pass hote hain, toh user ko 10 ki jagah 1 ya 0 results. Fix: filtered/iterative search jo k matches tak explore kare, selective filter pe pre-filter + exact search, ya bade tenants ke liye alag partition/index. Per-tenant recall monitor karo.
:::

::: card
@q Pre-filter aur post-filter mein kab kya chunoge?
@a Filter ki selectivity dekh ke. Filter bahut kam rows chhodta hai (chhota tenant, rare category) toh pre-filter: normal index se rows lo aur unpe exact distance, sasta aur perfect. Filter broad hai (aadhi rows) toh ANN + post-filter ya iterative scan, kyunki pre-filter wahan brute force ban jaata hai. Achhe engines planner mein ye khud chunte hain, par apne data pe naapo.
:::

::: card
@q pgvector mein cosine search ka index aur query kaise likhoge?
@a Column `vector(768)`, index `CREATE INDEX ... USING hnsw (embedding vector_cosine_ops) WITH (m = 16, ef_construction = 64)`, query `ORDER BY embedding <=> $1 LIMIT 10`. `<=>` cosine distance hai (1 − cosine), `<->` L2, `<#>` negative inner product. Operator aur operator class match hone chahiye, warna index use nahi hoga. Recall ke liye `SET LOCAL hnsw.ef_search = 100` transaction ke andar, aur `EXPLAIN` se check.
:::

::: card
@q Postgres + pgvector kab kaafi hai aur dedicated vector DB kab?
@a pgvector: data pehle se Postgres mein, kuch million se kuch crore vectors ek node mein fit, joins/transactions chahiye, moderate QPS, ek kam system chalana. Dedicated (Qdrant, Milvus, Weaviate, Pinecone, Elasticsearch/OpenSearch): crores-arabs vectors aur sharding, bahut high QPS, heavy filtering aur multi-tenancy built-in, hybrid search aur quantisation out of the box. Decision numbers se: memory, QPS, latency target.
:::

::: card
@q 50 million 768-d vectors ke liye memory ka estimate do.
@a float32 vectors: 50M × 768 × 4 ≈ 154 GB. HNSW graph M = 16 pe ~130 bytes per vector ≈ 6.6 GB, total ~160 GB: ek 64 GB node pe nahi, sharding chahiye. int8 pe ~38 GB + graph ≈ 45 GB, ek bade node pe fit. PQ 96 bytes pe vectors sirf 4.8 GB, ab graph overhead dominate karta hai, isliye IVF-PQ ya DiskANN-style layout. Replicas aur headroom alag.
:::

::: card
@q Sharded vector index pe top-k query kaise chalti hai?
@a Scatter-gather: coordinator query har shard ko bhejta hai, har shard apna local top-k deta hai, coordinator unhe ek heap se merge karke global top-k nikalta hai (global top-k shards ke top-k mein hi hai). Latency sabse slow shard pe depend karti hai, toh tail latency dekho. Tenant se shard karo toh query ek shard pe jaati hai, par bade tenant se hot shard; replicas QPS aur availability ke liye.
:::

::: card
@q HNSW index mein deletes kaise handle hote hain?
@a Node seedha hataoge toh graph ke raaste toot jaate hain, isliye zyaadatar systems tombstone lagate hain: node deleted mark, results se skip, navigation mein use. Tombstones badhne pe over-fetch aur memory waste, toh periodic compaction/rebuild (ya background mein naya index aur swap). Update = delete + insert. Legal/privacy delete ke liye compaction aur backups se hatne ki policy bhi chahiye.
:::

::: quiz
@q Brute force top-k search (N vectors, d dimensions, size-k heap) ka per-query cost kya hai?
@options
- O(log N)
- O(N · d), heap ka extra O(N log k)
- O(N² · d)
- O(k · d)
@answer 2
@explain Har vector se ek distance (d multiply-adds) nikaalni padti hai, aur heap har vector pe log k ka kaam karta hai. O(log N) ANN index jaisa sounds karta hai, aur O(N²) sab pairs compare karne ka (jaise dedupe) cost hai, ek query ka nahi.
:::

::: quiz
@q ANN index ka recall@10 = 0.9 ka matlab kya hai?
@options
- 90% queries ka jawab sahi tha
- Index ne 90% vectors scan kiye
- Retrieved documents mein se 90% user ke liye relevant the
- ANN ke top-10 mein, brute force ke exact top-10 mein se average 9 the
@answer 4
@explain recall@k ANN ke result ko exact kNN se compare karta hai, human relevance se nahi. Relevance alag eval set se naapte hain, aur scan fraction latency ka metric hai.
:::

::: quiz
@q HNSW mein `efSearch` 20 se 100 karne ka sabse likely asar kya hoga?
@options
- Recall badhega aur query latency bhi badhegi
- Recall badhega aur index ki memory badhegi
- Index rebuild karna padega
- Recall girega kyunki zyada candidates confuse karte hain
@answer 1
@explain efSearch query time candidate list ka size hai: zyada nodes explore hote hain, toh recall aur latency dono badhte hain. Memory M se tay hoti hai, aur efSearch runtime knob hai, rebuild nahi chahiye.
:::

::: quiz
@q HNSW mein upar ki layers pe kam nodes kyun hote hain?
@options
- Upar ki layers pe sirf popular vectors rakhe jaate hain
- Upar ki layers compressed vectors rakhti hain
- Har vector ka level random hai aur upar ke levels ki probability exponentially kam hai, skip list jaisa
- Har layer pichhli layer ke clusters ke centroids hain
@answer 3
@explain Level = floor(-ln(U) × mL), toh ~1/M nodes level 1 tak, ~1/M² level 2 tak. Isse upar lambi chhalang aur neeche detail milti hai. Centroids IVF ka idea hai, compression PQ ka.
:::

::: quiz
@q IVF index mein nprobe = 1 pe recall kam kyun aata hai?
@options
- Kyunki centroids galat compute hote hain
- Kyunki query cell ke kinare pe ho toh uske asli nearest neighbours padosi cells mein ho sakte hain, jo scan hi nahi hote
- Kyunki IVF sirf L2 distance support karta hai
- Kyunki ek list mein sirf ek vector hota hai
@answer 2
@explain IVF sirf nprobe lists scan karta hai; cell boundary ke paas wale neighbours doosri lists mein hote hain. nprobe badhao toh recall badhta hai, scan bhi. Baaki options IVF ke design se match nahi karte.
:::

::: quiz
@q Product quantization (m = 96 sub-vectors, har ek ke 256 centroids) ek 768-d float32 vector ko kitne bytes mein store karta hai?
@options
- 768 bytes
- 3,072 bytes
- 256 bytes
- 96 bytes
@answer 4
@explain Har sub-vector ka code ek centroid id hai (0–255, 1 byte), aur 96 sub-vectors hain: 96 bytes. 3,072 bytes original float32 size hai, aur 768 bytes int8 scalar quantisation ka size hota.
:::

::: quiz
@q Shared ANN index pe ek chhote tenant (2% rows) ki filtered query mein aksar 10 ki jagah 0–2 results aate hain. Sabse likely wajah?
@options
- Embedding model chhote tenants pe kharab hai
- ANN candidates filter se pehle nikale gaye (post-filter), aur unmein us tenant ke rows bahut kam the
- HNSW ka M bahut bada hai
- Tenant ke vectors normalised nahi hain
@answer 2
@explain Post-filter mein top-ef candidates poore data se aate hain; 2% tenant ke unmein ~1 hi hote hain. Fix: iterative/filtered scan, pre-filter + exact search, ya per-tenant partition. Baaki options results ki ginti kam nahi karte.
:::

::: quiz
@q pgvector mein index `USING hnsw (embedding vector_l2_ops)` se bana hai aur query `ORDER BY embedding <=> $1 LIMIT 10` hai. Kya hoga?
@options
- Index use hoga, kyunki normalised vectors pe L2 aur cosine same ranking dete hain
- Query error degi
- Index use nahi hoga (operator class match nahi karta), aur query sequential scan ban jaayegi
- Postgres automatically cosine index bana dega
@answer 3
@explain Postgres operator aur index ki operator class match hone pe hi index use karta hai; `<=>` ke liye `vector_cosine_ops` chahiye. Ranking maths se same ho sakti hai, par planner ye nahi jaanta. Query chalegi, bas slow; `EXPLAIN` se pakdo.
:::

::: quiz
@q 50 million vectors, 768 dims, float32. Sirf vectors (index ke bina) ki raw memory lagbhag kitni hai?
@options
- 15 GB
- 38 GB
- 154 GB
- 1.5 TB
@answer 3
@explain 50,000,000 × 768 × 4 bytes = 153.6 × 10⁹ bytes ≈ 154 GB. int8 mein ~38 GB hota, aur HNSW graph (M = 16) ~6.6 GB alag se.
:::

::: quiz
@q HNSW index mein deleted vectors ko aksar tombstone kyun karte hain, seedha graph se kyun nahi hataate?
@options
- Tombstone se delete tez hota hai aur graph ke navigation raaste nahi toot-te; baad mein compaction/rebuild se saaf hota hai
- Kyunki HNSW mein delete karna legally allowed nahi
- Kyunki tombstone vectors search results mein bhi dikhne chahiye
- Kyunki graph mein nodes ki ginti kabhi kam nahi ho sakti
@answer 1
@explain Node hataane se uske through jaane wale paths toot jaate hain aur recall girta hai. Tombstone wala node results se skip hota hai par navigation mein kaam aata hai; tombstones badhne pe compaction ya rebuild. Tombstoned vectors results mein nahi dikhte.
:::
