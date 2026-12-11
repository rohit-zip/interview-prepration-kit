# Search: inverted index

Flipkart pe "red running shoes for men" type kiya, aur 40 crore products mein se 30 milliseconds mein sabse relevant 20 aa gaye. Google pe har query arabon pages pe chalti hai. LinkedIn pe "java kafka bangalore" se jobs, Gmail mein purani mail ka ek shabd. Ye sab ek hi data structure pe khade hain: **inverted index**. Ye wahi idea hai jo kisi textbook ke peeche "Index" page mein hota hai: shabd → page numbers.

Is chapter mein: SQL `LIKE '%shoes%'` kyun haarta hai, forward vs inverted index, text analysis (tokenization, normalization, stemming, stop words), postings lists aur unka compression, AND/OR queries ka evaluation (sorted lists ka intersection), phrase queries ke liye positions, ranking (TF-IDF aur BM25 ki intuition), index ko update kaise karte hain (Lucene segments, refresh, merge, near-real-time), aur index ko shard kaise karte hain (by document vs by term). End mein Elasticsearch ke basics aur typeahead vs full-text ka fark. [hld-d20](#/topic/hld-d20) (Twitter search) aur [hld-d12](#/topic/hld-d12) (autocomplete) isi pe based hain.

## `LIKE '%shoes%'` kyun kaam nahi karta

Pehla instinct: products table pe SQL.

```sql
SELECT id, title FROM products
WHERE title LIKE '%running%' AND title LIKE '%shoes%';
```

Teen problems:

1. **Index use nahi hota.** B-tree index sorted strings pe kaam karta hai, toh `LIKE 'running%'` (prefix) index use kar sakta hai, par `LIKE '%running%'` (leading wildcard) nahi: "running" title ke beech mein kahin bhi ho sakta hai. Result: **full table scan**, 40 crore rows har query pe.
2. **Language samajh nahi aati.** "Running" search kiya toh "run" ya "runs" wale products miss. "Shoe" vs "shoes", "T-Shirt" vs "tshirt", "Café" vs "cafe". `LIKE` sirf exact characters dekhta hai.
3. **Ranking nahi.** 50,000 matches mein se kaun pehle? `LIKE` sirf haan/na bolta hai, "kitna relevant" nahi.

Search engine teeno solve karta hai: **inverted index** (fast lookup), **analysis** (language-aware matching), aur **scoring** (relevance).

::: note
Databases mein bhi basic full-text search hai: Postgres ka `tsvector` + **GIN index** (andar se inverted index hi hai), MySQL ka `FULLTEXT` index. Chhote scale (lakhs rows, simple relevance) ke liye ye kaafi hain aur ek system kam chalana padta hai. Bade scale, complex ranking, facets, typo tolerance aur multi-language ke liye Elasticsearch / OpenSearch / Solr.
:::

## Forward index vs inverted index

**Forward index**: document → uske words. Jaise database row ya ek file: "doc 1 mein ye shabd hain".

```text
doc 1 -> [spring, boot, tutorial, java, developer]
doc 2 -> [java, stream, lambda, practical, tutorial]
doc 3 -> [kafka, consumer, group, explained, java, example]
```

"Kaunse docs mein `java` hai?" ke liye har document padhna padega: O(total words).

**Inverted index**: word (term) → us word wale documents ki list (**postings list**). Forward index ko "ulta" kar diya.

```text
java     -> [1, 2, 3, 5]
kafka    -> [3, 4]
spring   -> [1, 4, 5]
tutorial -> [1, 2]
```

Ab "`java` wale docs" = ek dictionary lookup + list padhna. "`java` AND `kafka`" = do sorted lists ka intersection = [3]. Kitne bhi documents hon, query sirf un terms ki lists chhooti hai jo query mein hain.

| | Forward index | Inverted index |
|---|---|---|
| Mapping | doc → terms | term → docs |
| Achha kis liye | Ek doc dikhana, highlighting, doc ke fields | "Kaunse docs mein ye terms?" |
| Query cost | Saare docs scan | Sirf query terms ki postings |
| Example | DB row, Lucene stored fields / doc values | Lucene postings, Postgres GIN |

Real search engines **dono** rakhte hain: inverted index se matching docs dhoondho, forward store (stored fields) se unka title/price/snippet dikhao, aur columnar store (Lucene ke **doc values**) se sort aur aggregations (facets: "brand: Nike (230)").

## Text analysis: text ko terms mein badalna

Index mein "terms" kya honge, ye **analyzer** decide karta hai. Pipeline (Elasticsearch / Lucene ki terminology):

```mermaid
flowchart LR
    T["Raw text: 'The Runners' Shoes, size-10!'"] --> CF["Char filters: strip HTML, map chars"]
    CF --> TK["Tokenizer: split into tokens"]
    TK --> TF["Token filters: lowercase, stop words, stemming, synonyms"]
    TF --> TR["Terms: runner, shoe, size, 10"]
```

| Step | Kya karta hai | Example |
|---|---|---|
| **Tokenization** | Text ko tokens mein todna (spaces, punctuation, language rules) | "size-10!" → `size`, `10` |
| **Lowercasing** | Case ka fark hatao | "Java" → `java` |
| **ASCII folding / normalization** | Accents, Unicode variants ek jaise | "café" → `cafe`, full-width chars → normal |
| **Stop words** | Bahut common, kam meaning wale words hatao | "the", "a", "of", "for" |
| **Stemming** | Rule-based suffix kaatna: word families ek term | "running", "runs" → `run` (Porter / Snowball stemmer) |
| **Lemmatization** | Dictionary se base form | "better" → `good`, "went" → `go` (mehenga, accurate) |
| **Synonyms** | Same meaning ke terms jodna | "tv" ↔ "television", "mobile" ↔ "phone" |

Kuch zaroori baatein:

- **Index time aur query time pe same analyzer.** Index mein "running" → `run` gaya, aur query "Running" ko analyze nahi kiya toh `Running` term dhoondhoge jo index mein hai hi nahi. Zero results. Ye search bugs ka number 1 kaaran hai.
- **Stop words hatana trade-off hai.** Index chhota aur queries fast, par "to be or not to be" ya band ka naam "The Who" khatam. Modern engines aksar stop words rakhte hain (compression achha hai) aur ranking (IDF) unhe khud kam weight de deti hai.
- **Stemming over-aggressive ho sakti hai.** "University" aur "universe" ek hi stem pe aa sakte hain. Isliye aksar do fields: ek stemmed (recall ke liye), ek exact (precision aur exact match boost ke liye).
- **Indian context**: transliterated queries ("paneer" / "panir", "biryani" / "biriyani"), Hinglish, aur Indian scripts. Iske liye fuzzy matching (edit distance; Lucene Levenshtein automata se fast fuzzy query karta hai), phonetic filters, synonyms lists, aur language-specific analyzers. Swiggy / Zomato jaise apps isme bahut mehnat karte hain.
- **Kuch fields analyze mat karo**: SKU, email, order id, status. Unhe `keyword` (exact, as-is) rakho.

## Postings lists

Har term ke liye postings list mein sirf doc ids nahi, aur bhi cheezein ho sakti hain:

```text
term "boot" (df = 3):
  doc 1  tf=1  positions=[1]
  doc 4  tf=1  positions=[4]
  doc 6  tf=2  positions=[0, 5]
```

- **doc id** (sorted, ascending): matching ke liye.
- **tf** (term frequency): doc mein kitni baar, scoring ke liye.
- **positions**: doc mein kis position pe, **phrase queries** ke liye ("spring boot" mein `boot` exactly `spring` ke baad).
- (Optional) offsets: highlighting ke liye character offsets.
- **df** (document frequency) = kitne docs mein term hai = list ki length. IDF ke liye.

Aur ek **term dictionary**: term → us term ki postings list kahan hai. Lucene ise **FST (finite state transducer)** mein rakhta hai, jo ek compressed trie jaisa hai: common prefixes aur suffixes share hote hain, memory mein fit hota hai, aur prefix / fuzzy lookups bhi deta hai.

### Compression: delta + variable byte

Doc ids sorted hain, toh unke beech ka **fark (gap)** chhota hota hai. Bade numbers ki jagah gaps store karo:

```text
doc ids: 1000, 1003, 1010, 1011, 1050
gaps:    1000,    3,    7,    1,   39      <- small numbers
```

Chhote numbers ko kam bytes mein likho: **variable-byte (varint)** encoding (7 bits data + 1 continuation bit per byte: 0–127 ek byte mein), ya blocks mein **frame of reference / bit packing** (128 gaps ke block mein max gap ke liye jitne bits chahiye utne hi har gap ko; jaise sab gaps < 64 hain toh 6 bits each). Lucene aisi block-based packing use karta hai. Common terms ki lists (jinme gaps chhote) sabse achhe compress hote hain. Result: inverted index aksar original text ke size ka ek chhota fraction hota hai.

Lambi lists pe intersection fast karne ke liye **skip lists / skip pointers**: har kuch sau entries pe ek pointer jo aage jump karne deta hai, taaki "doc 50,000 tak skip karo" ek-ek padhe bina ho.

## Boolean queries: sorted lists ka intersection

Query `java AND spring`:

```text
java   -> [1, 2, 3, 5]
spring -> [1, 4, 5]
```

Dono lists **sorted** hain, toh two-pointer merge (merge sort ke merge step jaisa):

| Step | java pointer | spring pointer | Action |
|---|---|---|---|
| 1 | 1 | 1 | Equal → output 1, dono aage |
| 2 | 2 | 4 | 2 < 4 → java aage |
| 3 | 3 | 4 | 3 < 4 → java aage |
| 4 | 5 | 4 | 5 > 4 → spring aage |
| 5 | 5 | 5 | Equal → output 5 |

Result [1, 5]. Cost O(|A| + |B|). Ye wahi DSA wala two pointers pattern hai.

Optimizations jo real engines karte hain:

- **Rarest term pehle.** `the AND kafka AND consumer`: `kafka` (10,000 docs) se shuru karo, `the` (10 crore docs) se nahi. Intermediate result shuru se hi chhota rehta hai. df se pata chalta hai kaunsa rare hai.
- **Skip / galloping**: chhoti list ka har element badi list mein skip pointers ya exponential search se dhoondho: O(|small| × log |big|), jab ek list bahut choti ho.
- **OR** = union (merge, duplicates hata ke). **NOT** = difference (`java NOT spring`: java ki list mein se spring wale hatao).
- **Early termination / WAND, block-max WAND**: top-10 hi chahiye toh har matching doc ka poora score nikaalna zaroori nahi; har block ka max possible score pata ho toh jo blocks top-10 mein aa hi nahi sakte unhe skip. Lucene ye karta hai, isliye common-term queries bhi fast hain.

## Phrase queries: positions

`"spring boot"` (quotes ke saath) ka matlab: `spring` ke **turant baad** `boot`. Sirf AND kaafi nahi, kyunki doc 6 ("Boot camp... boot sizes") mein `boot` hai par `spring` nahi, aur kisi doc mein "boot ... spring" ulta order ho sakta hai.

Algorithm:

1. Pehle AND se candidate docs: dono terms wale.
2. Har candidate doc mein: `spring` ki har position p ke liye check karo ki `boot` ki positions mein **p + 1** hai.

```text
doc 1: spring positions [0], boot positions [1]   -> 0 + 1 = 1 present  -> match
doc 4: spring positions [3], boot positions [4]   -> 3 + 1 = 4 present  -> match
```

**Slop** (proximity) queries: `"spring boot"~2` = do words ke beech 2 tak words aa sakte hain. Positions ke saath ye bhi nikalta hai. Cost: positions index ko kaafi bada karti hain, isliye jin fields pe phrase search nahi chahiye wahan positions band kar sakte ho.

## Ranking: TF-IDF aur BM25

Matching docs mil gaye, ab order. Intuition ke teen sawaal:

1. **Term doc mein kitni baar aaya? (TF)** Zyada baar = shayad zyada relevant. Par 10 baar ka matlab 10 guna relevant nahi.
2. **Term kitna rare hai? (IDF)** "kafka" 40 crore mein se 10,000 docs mein = bahut informative. "the" ya "best" har jagah = kam informative. Rare term ka match zyada weight.
3. **Doc kitna lamba hai?** 5 words ke title mein "kafka" ek baar aur 5,000 words ke article mein ek baar: chhote doc mein woh term zyada "central" hai.

### TF-IDF

```text
score(doc, query) = Σ over query terms t:  tf(t, doc) × idf(t)
idf(t) = log(N / df(t))          N = total docs, df = docs containing t
```

Simple aur intuitive, par do kamzoriyan: tf linear badhta hai (keyword stuffing: "shoes shoes shoes" wala page jeet jaata hai), aur document length ka koi khayal nahi.

### BM25 (Lucene / Elasticsearch ka default)

BM25 ("Best Matching 25") TF-IDF ka refined version hai, aur Lucene 6 / Elasticsearch 5 se default similarity hai:

```text
score = Σ idf(t) × tf × (k1 + 1) / (tf + k1 × (1 − b + b × docLen / avgDocLen))
idf(t) = ln(1 + (N − df + 0.5) / (df + 0.5))
defaults: k1 = 1.2, b = 0.75
```

Formula ratna nahi hai; do knobs ki intuition chahiye:

- **k1 = TF saturation.** tf badhne ke saath score badhta hai par ek ceiling ke paas ruk jaata hai. tf 1 → 2 ka fark bada, 20 → 21 ka almost zero. Keyword stuffing kaam nahi karti.
- **b = length normalization.** b = 1 pe poora length penalty, b = 0 pe koi nahi. 0.75 pe lambe docs ko thoda penalty: chhote title mein match zyada score.

| | TF-IDF | BM25 |
|---|---|---|
| TF ka effect | Linear (stuffing jeet-ti hai) | Saturating (k1) |
| Doc length | Ignore (ya alag normalization) | Built-in (b) |
| Tuning | Kam | k1, b per field |
| Kahan | Classic IR, teaching | Lucene, Elasticsearch, OpenSearch, Solr default |

### BM25 ke aage: real ranking

Product search mein sirf text relevance kaafi nahi:

- **Field boosts**: title mein match description se 3x important.
- **Business signals**: popularity, rating, sales, CTR, stock mein hai ya nahi, freshness (news / tweets ke liye bahut important), personalization.
- **Two-phase ranking**: pehle BM25 se top 1,000 candidates (sasta), phir un pe ek ML model (**learning to rank**) jo dozens of features dekhta hai (mehenga, par sirf 1,000 pe).
- **Semantic / vector search**: query aur docs ke embeddings (dense vectors), aur kNN search (HNSW jaise ANN indexes). "Sasta phone achha camera" jaisi query jahan exact words match nahi hote. Aaj common pattern **hybrid search** hai: BM25 + vector scores mila ke (jaise reciprocal rank fusion). RAG systems ([hld-d30](#/topic/hld-d30)) isi retrieval pe chalte hain. Elasticsearch, OpenSearch, Postgres (pgvector) sab vector search support karte hain.

## Mini inverted index: Java

Neeche ek chhota in-memory search engine: analyzer (lowercase, split, stop words, toy stemmer), postings with positions (`TreeMap`, taaki output deterministic aur sorted ho), AND (rarest term first + two-pointer intersection), phrase query, aur BM25 ranking.

```java run
import java.util.*;

// A tiny in-memory inverted index: term -> (docId -> positions), with AND, phrase and BM25 ranking.
class InvertedIndex {
    private static final Set<String> STOP_WORDS = Set.of("a", "an", "and", "the", "of", "for", "to", "with", "on", "in", "is");
    private final TreeMap<String, TreeMap<Integer, List<Integer>>> postings = new TreeMap<>();
    private final Map<Integer, String> docs = new TreeMap<>();
    private final Map<Integer, Integer> docLength = new TreeMap<>();

    // Analyzer: lowercase -> split on non-alphanumerics -> drop stop words -> crude stemming.
    static List<String> analyze(String text) {
        List<String> out = new ArrayList<>();
        for (String raw : text.toLowerCase().split("[^a-z0-9]+")) {
            if (raw.isEmpty() || STOP_WORDS.contains(raw)) continue;
            out.add(stem(raw));
        }
        return out;
    }

    // Toy stemmer (real engines use Porter / Snowball): "developers" -> "developer", "running" -> "runn".
    static String stem(String w) {
        if (w.length() > 5 && w.endsWith("ing")) return w.substring(0, w.length() - 3);
        if (w.length() > 3 && w.endsWith("s") && !w.endsWith("ss")) return w.substring(0, w.length() - 1);
        return w;
    }

    void add(int docId, String text) {
        docs.put(docId, text);
        List<String> terms = analyze(text);
        docLength.put(docId, terms.size());
        for (int pos = 0; pos < terms.size(); pos++) {
            postings.computeIfAbsent(terms.get(pos), t -> new TreeMap<>())
                    .computeIfAbsent(docId, d -> new ArrayList<>())
                    .add(pos);
        }
    }

    List<Integer> docIds(String term) {
        TreeMap<Integer, List<Integer>> p = postings.get(term);
        return p == null ? List.of() : new ArrayList<>(p.keySet());   // already sorted
    }

    // Two-pointer merge of sorted lists: O(len(a) + len(b)).
    static List<Integer> intersect(List<Integer> a, List<Integer> b) {
        List<Integer> out = new ArrayList<>();
        int i = 0, j = 0;
        while (i < a.size() && j < b.size()) {
            int cmp = Integer.compare(a.get(i), b.get(j));
            if (cmp == 0) { out.add(a.get(i)); i++; j++; }
            else if (cmp < 0) i++;
            else j++;
        }
        return out;
    }

    List<Integer> and(String query) {
        List<String> terms = new ArrayList<>(new LinkedHashSet<>(analyze(query)));
        if (terms.isEmpty()) return List.of();
        terms.sort(Comparator.comparingInt(t -> docIds(t).size()));       // rarest term first
        List<Integer> result = docIds(terms.get(0));
        for (int i = 1; i < terms.size() && !result.isEmpty(); i++) result = intersect(result, docIds(terms.get(i)));
        return result;
    }

    // Phrase = AND, plus positions must be consecutive.
    List<Integer> phrase(String query) {
        List<String> terms = analyze(query);
        List<Integer> out = new ArrayList<>();
        for (int doc : and(query)) {
            for (int start : postings.get(terms.get(0)).get(doc)) {
                boolean ok = true;
                for (int k = 1; k < terms.size() && ok; k++) {
                    ok = postings.get(terms.get(k)).get(doc).contains(start + k);
                }
                if (ok) { out.add(doc); break; }
            }
        }
        return out;
    }

    // BM25 over the docs that match ANY query term (OR), best first.
    List<String> search(String query, int topK) {
        double k1 = 1.2, b = 0.75;
        int n = docs.size();
        double avgLen = docLength.values().stream().mapToInt(Integer::intValue).average().orElse(1);
        Map<Integer, Double> scores = new TreeMap<>();
        for (String term : new LinkedHashSet<>(analyze(query))) {
            TreeMap<Integer, List<Integer>> p = postings.get(term);
            if (p == null) continue;
            double idf = Math.log(1 + (n - p.size() + 0.5) / (p.size() + 0.5));   // rare term = high idf
            for (Map.Entry<Integer, List<Integer>> e : p.entrySet()) {
                int tf = e.getValue().size();
                double norm = tf * (k1 + 1) / (tf + k1 * (1 - b + b * docLength.get(e.getKey()) / avgLen));
                scores.merge(e.getKey(), idf * norm, Double::sum);
            }
        }
        return scores.entrySet().stream()
                .sorted(Map.Entry.<Integer, Double>comparingByValue().reversed().thenComparing(Map.Entry.comparingByKey()))
                .limit(topK)
                .map(e -> String.format("doc %d (%.3f) %s", e.getKey(), e.getValue(), docs.get(e.getKey())))
                .toList();
    }

    String postingsOf(String term) {
        return term + " -> " + postings.getOrDefault(stem(term), new TreeMap<>());
    }
}

class Main {
    public static void main(String[] args) {
        InvertedIndex idx = new InvertedIndex();
        idx.add(1, "Spring Boot tutorial for Java developers");
        idx.add(2, "Java streams and lambdas: a practical tutorial");
        idx.add(3, "Kafka consumer groups explained with Java examples");
        idx.add(4, "Building REST APIs with Spring Boot and Kafka");
        idx.add(5, "Java interview questions on Spring and Hibernate");
        idx.add(6, "Boot camp: running shoes for beginners, boot sizes");

        System.out.println("analyze: " + InvertedIndex.analyze("The Developers Building APIs for Kafka"));
        System.out.println(idx.postingsOf("java"));
        System.out.println(idx.postingsOf("boot"));
        System.out.println("AND  spring boot    -> " + idx.and("spring boot"));
        System.out.println("AND  java spring    -> " + idx.and("java spring"));
        System.out.println("AND  java developer -> " + idx.and("java developer"));
        System.out.println("PHRASE \"boot spring\" -> " + idx.phrase("boot spring"));
        System.out.println("PHRASE \"spring boot\" -> " + idx.phrase("spring boot"));
        System.out.println("BM25 top 3 for: kafka spring boot");
        idx.search("kafka spring boot", 3).forEach(line -> System.out.println("  " + line));
    }
}
```

```output
analyze: [developer, build, api, kafka]
java -> {1=[3], 2=[0], 3=[4], 5=[0]}
boot -> {1=[1], 4=[4], 6=[0, 5]}
AND  spring boot    -> [1, 4]
AND  java spring    -> [1, 5]
AND  java developer -> [1]
PHRASE "boot spring" -> []
PHRASE "spring boot" -> [1, 4]
BM25 top 3 for: kafka spring boot
  doc 4 (2.359) Building REST APIs with Spring Boot and Kafka
  doc 1 (1.456) Spring Boot tutorial for Java developers
  doc 3 (1.005) Kafka consumer groups explained with Java examples
```

Output padho:

- **Analyzer**: "The Developers Building APIs for Kafka" → `[developer, build, api, kafka]`: lowercase, "the" aur "for" stop words hate, "Developers" → `developer`, "Building" → `build`. Toy stemmer hai (asli Porter stemmer zyada smart hai), par idea wahi.
- **Postings with positions**: `boot -> {1=[1], 4=[4], 6=[0, 5]}`: doc 6 mein boot do baar (tf = 2).
- **AND `java developer`** → [1]: query mein "developer" tha, doc 1 mein "developers", stemming ki wajah se match. `LIKE` yahan fail hota.
- **Phrase `"boot spring"`** → [] jabki AND [1, 4] deta: order matter karta hai, positions ki wajah se.
- **BM25 "kafka spring boot"**: doc 4 (teeno terms) top pe. Doc 1 (spring + boot) doosra, doc 3 (sirf kafka) teesra. Doc 6 mein `boot` do baar hai, par woh top 3 mein nahi: ek hi term match, tf saturation, aur `boot` 3 docs mein hai toh uska IDF `kafka` (2 docs) se kam.

## Index build aur update: Lucene segments

Inverted index ko "in place" update karna mehenga hai: ek naya document aaya toh uske har term ki sorted, compressed postings list mein beech mein insert. Lucene (aur isliye Elasticsearch, OpenSearch, Solr) ek alag raasta leta hai, jo [hld-09](#/topic/hld-09) ke LSM tree jaisa hai:

1. Naye documents pehle ek **in-memory buffer** mein jaate hain (aur durability ke liye Elasticsearch ek **translog** mein append karta hai, WAL ki tarah).
2. **Refresh**: buffer se ek naya chhota **segment** banta hai: ek mini, complete, **immutable** inverted index. Ab ye docs **searchable** hain. Elasticsearch default har **1 second** refresh karta hai (jis index pe recently search hua ho). Isliye **near-real-time (NRT)**: index kiya hua document ~1 second baad search mein aata hai, turant nahi.
3. **Flush / commit**: segments ko disk pe fsync, aur translog saaf. (Refresh pe segment pehle OS file cache mein hota hai, fsync baad mein.)
4. **Search** saare segments pe chalta hai aur results merge hote hain.
5. **Merge**: background mein chhote segments ko bade segments mein merge (LSM compaction jaisa), taaki segments ki ginti kam rahe.
6. **Delete** = segment mein "ye doc deleted hai" ka bitmap (tombstone); doc asal mein merge pe hatta hai. **Update** = purane doc ka delete + naya doc add.

```mermaid
flowchart LR
    W["Index request"] --> B["In-memory buffer + translog"]
    B -->|"refresh (~1 s)"| S1["Segment 7 (immutable, searchable)"]
    S1 --> M["Background merge"]
    S0["Segments 1..6"] --> M
    M --> BIG["Bigger merged segment (deletes purged)"]
    Q["Search"] --> S0
    Q --> S1
```

Immutable segments ke fayde: koi locking nahi (readers aur writers takrate nahi), OS file cache mein aaram se reh sakte hain, aur compression aggressive ho sakta hai. Trade-offs jo design mein bolne chahiye:

- **Refresh interval vs indexing throughput**: har second refresh = bahut chhote segments aur merge load. Bulk indexing (raat ka full reindex) mein refresh 30 s ya disabled kar do, end mein ek refresh.
- **Updates mehenge hain**: har update = delete + reindex poora doc. Bahut frequently badalne wale fields (jaise stock count, price har minute) search index mein rakhna soch ke; kai systems unhe query time pe alag store se laate hain.
- **Read-your-write nahi milta by default**: user ne product add kiya aur turant search kiya toh shayad na dikhe (1 s). Zaroori ho toh us request pe `refresh=wait_for`, ya UI mein DB se dikhao.

## Distributed search: sharding

Ek machine pe 40 crore products ka index aur lakhs queries/second nahi chalenge. Index ko shard karna padega. Do tareeke:

### Document-partitioned (local index)

Har shard ke paas **documents ka ek hissa** hai aur unka **poora** inverted index (saare terms). Doc → shard: `hash(doc_id) % shards`.

- **Query**: coordinator query ko **saare shards** pe bhejta hai (scatter), har shard apna local top-K deta hai, coordinator merge karke global top-K (gather).
- **Indexing**: ek doc sirf ek shard ko chhoota hai. Simple.
- **Nuksaan**: har query har shard pe jaati hai; shards badhne pe fan-out badhta hai aur [hld-22](#/topic/hld-22) wala tail latency problem (sabse slow shard poori query ko slow karta hai).

### Term-partitioned (global index)

Har shard ke paas **kuch terms** ki **poori** postings lists (saare docs ke liye). Term → shard.

- **Query**: sirf query terms wale shards (single-term query = ek shard). Par multi-term AND ke liye lambi postings lists network pe ek jagah laani padti hain.
- **Indexing**: ek doc ke 300 terms = 300 shards pe likhna. Bahut mehenga.
- **Hot terms**: popular term ka shard hot ho jaata hai (load skew).

| | Document-partitioned | Term-partitioned |
|---|---|---|
| Query fan-out | Saare shards | Sirf query terms ke shards |
| Indexing ek doc | 1 shard | Bahut shards |
| Multi-term AND | Har shard local intersection | Postings network pe move |
| Load balance | Achha (hash of doc id) | Hot terms se skew |
| Kaun use karta hai | Elasticsearch, Solr, OpenSearch, zyada tar systems | Research / specialized systems |

**Practice mein document-partitioning jeet-ta hai.** Fan-out ka cost **replicas** se sambhalte hain: har shard ki kai copies, query har shard group ki kisi ek replica pe jaati hai, toh throughput replicas se scale hota hai aur latency shards se (har shard pe kam data). [hld-11](#/topic/hld-11) mein "local vs global secondary index" wali bahas bilkul yahi hai.

### Elasticsearch basics

| Concept | Matlab |
|---|---|
| Cluster / node | Machines ka group / ek machine |
| Index | Documents ka logical collection (jaise "products"), DB table jaisa |
| Document | JSON object, ek `_id` ke saath |
| Mapping | Fields ke types aur analyzers (`text` = analyzed, `keyword` = exact) |
| Shard | Index ka hissa; **har shard ek poora Lucene index** hai |
| Replica | Shard ki copy: failover + read throughput |
| Routing | `shard = hash(_routing, default _id) % number_of_primary_shards` |

Kuch practical baatein:

- **Primary shard count baad mein seedha nahi badalta** (routing formula `% primaries` pe hai, wahi [hld-12](#/topic/hld-12) wali `% N` problem). Badalna = reindex, ya split/shrink APIs jo sirf multiples mein kaam karte hain. Isliye shard size plan karo: commonly bataya jaata hai ki ek shard tens of GB (roughly 10–50 GB) ka ho.
- **Query then fetch**: pehle har shard se sirf top-K doc ids + scores (query phase), phir sirf final top-K docs ka content (fetch phase). Network bachta hai.
- **Deep pagination mehengi hai**: page 1,000 (from = 20,000) ke liye har shard ko 20,020 results bhejne padte hain. Isliye `search_after` (cursor) use karo, aur UI mein "page 500" mat do. Elasticsearch default 10,000 results se aage `from + size` allow nahi karta.
- **Time-based indices** logs ke liye (`logs-2026.12.11`): purane din ka index poora delete karna sasta, docs ek ek delete karne se.
- **Elasticsearch primary database nahi hai.** Source of truth DB rakho, search index usse derived. Flow: DB → CDC (Debezium) / outbox → Kafka → indexer service → Elasticsearch ([hld-19](#/topic/hld-19)). Index corrupt ho ya mapping badle toh DB se **reindex** kar sako.

```mermaid
flowchart LR
    App["Product service"] --> DB[("Postgres: source of truth")]
    DB -->|"CDC / outbox"| K["Kafka: product-changes"]
    K --> IX["Indexer: build search doc, enrich"]
    IX --> ES["Elasticsearch (shards + replicas)"]
    U["User search"] --> SS["Search service: query + rank"]
    SS --> ES
    SS -->|"ids -> live price, stock"| App
```

Search result mein price aur stock aksar **live** chahiye (index 1–2 s purana ho sakta hai), toh search service ids nikaal ke product service / cache se latest values le sakti hai.

## Typeahead vs full-text search

Dono "search box" mein hote hain par alag problems hain:

| | Typeahead / autocomplete | Full-text search |
|---|---|---|
| Kab | Har keystroke pe | Enter dabane pe |
| Input | Prefix ("ipho") | Poori query ("iphone 15 case blue") |
| Latency budget | Bahut tight (~50–100 ms end to end, har keystroke) | Thoda zyada (~100–300 ms) |
| Output | Top 5–10 suggestions (queries ya entities) | Ranked documents, facets, pagination |
| Data structure | Trie / FST with precomputed top-K per prefix, ya edge n-grams | Inverted index + BM25 + ranking |
| Ranking | Popularity of queries (kitne log ye search karte hain), personalization | Relevance + business signals |
| Update | Batch (hourly/daily popular queries), trending ke liye near-real-time | NRT indexing |

Typeahead ka core trick: **har prefix node pe top-K suggestions pehle se store** karo, taaki query time pe trie traverse karke seedha list return. Elasticsearch mein `completion` suggester (FST, memory mein) ya `search_as_you_type` field (edge n-grams). Poora design [hld-d12](#/topic/hld-d12) mein hai.

## Interview angle

"Search add karo" sun ke ye points bolo:

1. **Source of truth alag**: DB primary, search index derived; CDC / outbox → Kafka → indexer; reindex possible.
2. **Index design**: kaunse fields `text` (analyzed: title, description) aur kaunse `keyword` (brand, category, SKU), filters aur facets ke liye doc values.
3. **Analysis**: lowercase, folding, stemming, synonyms, same analyzer index + query pe; typo tolerance (fuzzy) aur transliteration.
4. **Ranking**: BM25 + field boosts + business signals; scale pe two-phase (BM25 candidates → learning-to-rank), aur zaroorat ho toh hybrid vector search.
5. **Scale**: document-partitioned shards (tens of GB each), replicas for QPS, scatter-gather, `search_after` for deep pages, NRT ~1 s lag acceptable.
6. **Freshness vs cost**: refresh interval, frequently changing fields (price, stock) query time pe live store se.

::: interview
Ek strong line: "Main search index ko primary store nahi banaunga. Postgres source of truth hai, changes outbox se Kafka aur indexer se Elasticsearch mein. Index ~1 second behind rahega (near-real-time refresh), jo product search ke liye theek hai; checkout pe price aur stock DB se dobara verify honge. Shards document-partitioned honge, har query scatter-gather, aur QPS replicas se scale karega."
:::

## Quick recap

- `LIKE '%x%'` leading wildcard pe B-tree index use nahi karta (full scan), language nahi samajhta, ranking nahi deta.
- **Forward index**: doc → terms. **Inverted index**: term → sorted postings list (doc ids, tf, positions). Engines dono rakhte hain + doc values (sorting, facets).
- **Analyzer**: char filters → tokenizer → token filters (lowercase, folding, stop words, stemming, synonyms). **Index aur query pe same analyzer.** IDs/SKUs `keyword` rakho.
- Postings compression: sorted ids ke **gaps** + varint / block bit-packing; term dictionary FST mein; skip pointers.
- **AND** = sorted lists ka two-pointer intersection, **rarest term pehle**; OR = union, NOT = difference; WAND / block-max WAND top-K ke liye.
- **Phrase** = AND + positions consecutive (p, p+1); slop for proximity.
- **TF-IDF**: tf × log(N/df). **BM25** (default): IDF + saturating TF (k1 = 1.2) + length normalization (b = 0.75). Real ranking: boosts, business signals, learning to rank, hybrid vector search.
- **Lucene segments**: buffer + translog → refresh (~1 s, NRT) → immutable segment → background merge; delete = tombstone, update = delete + add.
- **Sharding**: document-partitioned (scatter-gather, simple indexing; industry default) vs term-partitioned (fewer shards per query, par mehenga indexing aur hot terms). Replicas se QPS.
- Elasticsearch: index → shards (har ek Lucene index) + replicas; primary count fixed (routing `% primaries`); query-then-fetch; deep pagination ke liye `search_after`; ES source of truth nahi.
- **Typeahead** (prefix, har keystroke, trie/FST + precomputed top-K) vs **full-text** (inverted index + BM25 + ranking).

::: card
@q Inverted index kya hai aur forward index se kaise alag hai?
@a Forward index doc → uske terms map karta hai (DB row jaisa); "kaunse docs mein java?" ke liye saare docs scan karne padte hain. Inverted index term → sorted postings list (doc ids, tf, positions) map karta hai; query sirf query terms ki lists padhti hai. Search engines dono rakhte hain: inverted index matching ke liye, stored fields / doc values dikhane, sort aur facets ke liye.
:::

::: card
@q SQL `LIKE '%shoes%'` search ke liye kyun bura hai?
@a Leading wildcard pe B-tree index use nahi hota, toh har query full table scan. Language-aware matching nahi (shoe/shoes, running/run, case, accents). Aur ranking nahi, sirf haan/na. Chhote scale pe Postgres tsvector + GIN ya MySQL FULLTEXT chal jaata hai; bade scale pe Elasticsearch/OpenSearch.
:::

::: card
@q Analyzer kya karta hai? Common steps batao.
@a Text ko index terms mein badalta hai: char filters (HTML strip, char mapping) → tokenizer (text ko tokens mein todna) → token filters: lowercase, ASCII folding (café → cafe), stop words, stemming (running → run) ya lemmatization, synonyms. Sabse zaroori rule: index time aur query time pe same analyzer, warna terms match hi nahi honge.
:::

::: card
@q Stemming aur lemmatization mein fark?
@a Stemming rule-based suffix kaat-ta hai (Porter/Snowball): running, runs → run; fast par kabhi galat (university aur universe ek stem). Lemmatization dictionary aur grammar se asli base form deta hai: better → good, went → go; accurate par mehenga. Search mein aksar stemmed field (recall) aur exact field (precision boost) dono rakhte hain.
:::

::: card
@q Postings list mein kya kya hota hai aur kyun?
@a Sorted doc ids (matching aur intersection ke liye), har doc mein term frequency (scoring), positions (phrase/proximity queries), optional offsets (highlighting). List ki length = document frequency (IDF ke liye). Term dictionary (Lucene mein FST) term se uski postings list tak le jaati hai.
:::

::: card
@q Postings lists ko compress kaise karte hain?
@a Doc ids sorted hain, toh unke gaps (delta) store karo jo chhote numbers hain; phir variable-byte encoding (7 bits data + continuation bit) ya block-wise bit packing / frame of reference (block ke max gap jitne bits har gap ko). Common terms ke gaps sabse chhote, toh sabse achha compression. Lambi lists pe skip pointers taaki intersection mein aage jump kar sakein.
:::

::: card
@q `A AND B` query inverted index pe kaise evaluate hoti hai?
@a Dono postings lists sorted hain, toh two-pointer intersection: dono pointers pe equal toh output aur dono aage, warna chhote wala aage; O(|A| + |B|). Multi-term mein rarest term (sabse kam df) se shuru karo taaki intermediate result chhota rahe. Bahut chhoti vs badi list pe skip pointers / galloping search; top-K ke liye WAND / block-max WAND se low-score docs skip.
:::

::: card
@q Phrase query kaise kaam karti hai?
@a Pehle AND se dono (saare) terms wale docs, phir har doc mein positions check: pehle term ki position p ke liye doosre term ki position p + 1 honi chahiye (aur aage p + 2...). Slop queries (`"spring boot"~2`) beech mein kuch words allow karti hain. Iske liye index mein positions store karni padti hain, jo index ko bada karti hain.
:::

::: card
@q TF-IDF ki intuition kya hai?
@a TF: term doc mein jitni baar, utna relevant. IDF = log(N/df): jo term kam docs mein hai (kafka) woh zyada informative, jo har jagah hai (the) woh kam. Score = Σ tf × idf. Kamzori: tf linear badhta hai toh keyword stuffing jeet-ti hai, aur doc length ka khayal nahi.
:::

::: card
@q BM25 TF-IDF se behtar kyun hai? k1 aur b kya karte hain?
@a BM25 mein TF saturate hota hai (k1, default 1.2): tf 1 → 2 ka fark bada, 20 → 21 ka almost zero, toh keyword stuffing kaam nahi karti. Length normalization (b, default 0.75): lambe docs ko penalty, chhote title mein match zyada score. IDF bhi smoothed. Lucene 6 / Elasticsearch 5 se default similarity BM25 hai.
:::

::: card
@q Lucene / Elasticsearch mein near-real-time search ka matlab kya hai?
@a Naye docs pehle in-memory buffer (aur translog) mein jaate hain; refresh (default ~1 s) pe ek naya immutable segment banta hai aur tab woh searchable hote hain. Isliye index kiya doc ~1 s baad search mein aata hai, turant nahi. Flush/commit segments ko disk pe fsync karta hai aur translog saaf karta hai. Zaroori ho toh `refresh=wait_for`, bulk load mein refresh interval badha do.
:::

::: card
@q Lucene segments immutable kyun hain, aur deletes/updates kaise hote hain?
@a Sorted, compressed postings mein in-place insert mehenga hai, isliye naye docs naye chhote segments mein jaate hain (LSM tree jaisa). Immutability se locking nahi, OS cache friendly, aggressive compression. Delete = segment ke live-docs bitmap mein tombstone; update = delete + naya doc add. Background merge chhote segments ko jodta hai aur deleted docs physically hatata hai.
:::

::: card
@q Document-partitioned aur term-partitioned index sharding mein fark?
@a Document-partitioned: har shard ke paas docs ka hissa aur unke saare terms; query saare shards pe scatter-gather, indexing ek shard pe, load balanced. Term-partitioned: har shard ke paas kuch terms ki poori postings; query kam shards pe, par ek doc indexing bahut shards pe, multi-term AND ke liye postings network pe, aur hot terms se skew. Industry (Elasticsearch, Solr) document-partitioned use karti hai aur QPS replicas se scale karti hai.
:::

::: card
@q Elasticsearch mein primary shards ki ginti baad mein kyun nahi badal sakte?
@a Routing `shard = hash(_routing) % number_of_primary_shards` hai; primaries badle toh almost saare docs ka shard badal jaayega (wahi `% N` problem). Isliye badlaav = reindex, ya split/shrink APIs jo sirf multiples/factors mein kaam karte hain. Pehle se shard size plan karo (roughly tens of GB per shard); replicas kabhi bhi badal sakte ho.
:::

::: card
@q Elasticsearch mein deep pagination problem kya hai?
@a `from = 20000, size = 20` ke liye har shard ko apne top 20,020 results coordinator ko bhejne padte hain, aur coordinator sabko sort karta hai: memory aur CPU dono shards ki ginti ke saath badhte hain. Default `from + size` 10,000 tak limited hai. Fix: `search_after` (pichle page ke last sort values se cursor), aur UI mein bahut gehre pages mat do.
:::

::: card
@q Search system mein Elasticsearch ko DB ke saath kaise sync rakhoge?
@a DB source of truth; changes CDC (Debezium) ya outbox se Kafka mein, indexer service unhe enrich karke Elasticsearch mein index kare. Index derived hai, toh mapping change ya corruption pe DB se reindex. Index ~1–2 s behind hoga; price/stock jaise live fields query time pe product service/cache se lo, aur checkout DB se verify kare. Dual writes (app DB aur ES dono mein likhe) avoid karo, inconsistency aati hai.
:::

::: card
@q Typeahead aur full-text search mein kya fark hai?
@a Typeahead har keystroke pe prefix leta hai, bahut tight latency (~50–100 ms), top 5–10 suggestions deta hai jo query popularity se rank hote hain; data structure trie/FST jisme har prefix pe top-K precomputed, ya edge n-grams. Full-text poori query pe ranked documents deta hai: inverted index + analysis + BM25 + business ranking, facets aur pagination ke saath.
:::

::: card
@q BM25 ke aage production search ranking mein kya hota hai?
@a Field boosts (title > description), business signals (popularity, rating, CTR, stock, freshness, personalization), aur two-phase ranking: BM25 se top ~1,000 candidates, phir learning-to-rank ML model un pe. Semantic matching ke liye dense vector embeddings + ANN (HNSW), aur aaj common pattern hybrid search: BM25 + vector scores ko fuse karna (jaise reciprocal rank fusion).
:::

::: quiz
@q `SELECT * FROM products WHERE title LIKE '%shoes%'` pe title ka B-tree index kyun madad nahi karta?
@options
- B-tree strings index nahi karta
- Leading wildcard ki wajah se match string ke beech kahin bhi ho sakta hai, sorted order kaam nahi aata, full scan
- LIKE operator kabhi index use nahi karta, prefix ke saath bhi nahi
- Index sirf numbers pe kaam karta hai
@answer 2
@explain `LIKE 'shoes%'` (prefix) index range scan kar sakta hai, par `'%shoes%'` nahi. Isliye full-text ke liye inverted index (GIN, Lucene) chahiye.
:::

::: quiz
@q Postings: `java -> [1, 2, 3, 5]`, `spring -> [1, 4, 5]`. `java AND spring` ka result?
@options
- [1, 2, 3, 4, 5]
- [1, 5]
- [2, 3]
- [4]
@answer 2
@explain Sorted lists ka two-pointer intersection: 1 dono mein, 5 dono mein. OR hota toh union [1, 2, 3, 4, 5].
:::

::: quiz
@q Multi-term AND query mein lists ko kis order mein intersect karna chahiye?
@options
- Sabse lambi list pehle
- Sabse chhoti (rarest term, lowest df) list pehle
- Query mein jo order hai wahi
- Alphabetical order
@answer 2
@explain Rarest term se shuru karne pe intermediate result shuru se chhota rehta hai, aur baaki lists mein sirf utne candidates check karne padte hain.
:::

::: quiz
@q Index time pe stemming lagayi par query time pe analyzer nahi lagaya. User ne "Running" search kiya. Kya hoga?
@options
- Sab theek, search engine khud samajh lega
- Query term `Running` index ke `run` se match nahi karega, results miss
- Sirf ranking thodi badlegi
- Index corrupt ho jaayega
@answer 2
@explain Index mein term `run` hai. Query ko bhi same analyzer (lowercase + stem) se guzarna chahiye, warna exact term mismatch.
:::

::: quiz
@q Phrase query `"spring boot"` ke liye postings mein kya extra chahiye?
@options
- Sirf doc ids
- Har doc mein term ki positions, taaki check ho ki boot ki position = spring ki position + 1
- Document length
- Term ka IDF
@answer 2
@explain AND sirf dono terms ka hona check karta hai. Phrase ke liye order aur adjacency chahiye, jo positions se aati hai.
:::

::: quiz
@q BM25 mein parameter k1 kya control karta hai?
@options
- Document length normalization
- Term frequency saturation: tf badhne pe score kitni jaldi ceiling pe pahunchta hai
- Shards ki sankhya
- Stop words ki list
@answer 2
@explain k1 TF saturation hai (default 1.2): keyword stuffing ka asar limited. b (default 0.75) length normalization hai.
:::

::: quiz
@q Elasticsearch mein document index karne ke turant baad search mein kyun nahi dikhta?
@options
- Elasticsearch documents ko 1 ghante baad index karta hai
- Doc pehle in-memory buffer mein jaata hai; refresh (default ~1 s) pe naya segment banne ke baad hi searchable hota hai
- Replicas sync hone mein ek din lagta hai
- Translog search ko block karta hai
@answer 2
@explain Near-real-time: refresh ke baad segment searchable. Zaroori ho toh `refresh=wait_for`, ya UI mein DB se dikhao.
:::

::: quiz
@q Lucene mein ek document update hone pe kya hota hai?
@options
- Postings lists mein in-place edit
- Purana doc tombstone (deleted bitmap) mark hota hai aur naya version naye segment mein add hota hai; merge pe purana physically hatta hai
- Poora index rebuild hota hai
- Update supported hi nahi
@answer 2
@explain Segments immutable hain. Update = delete + add; background merge deleted docs purge karta hai.
:::

::: quiz
@q Document-partitioned sharding mein ek search query ka flow kya hai?
@options
- Query sirf ek shard pe jaati hai jo term own karta hai
- Coordinator query saare shards pe bhejta hai, har shard local top-K deta hai, coordinator merge karke global top-K (scatter-gather)
- Har shard poore documents coordinator ko bhejta hai
- Query randomly ek shard pe jaati hai
@answer 2
@explain Har shard ke paas docs ka hissa hai, toh sab se poochhna padta hai. Query-then-fetch mein pehle sirf ids + scores, phir final top-K ka content.
:::

::: quiz
@q Typeahead (autocomplete) ke liye sabse suitable structure?
@options
- Inverted index + BM25 har keystroke pe poore documents pe
- Trie / FST jisme har prefix node pe top-K popular suggestions precomputed hon
- HyperLogLog
- Sirf SQL LIKE 'prefix%'
@answer 2
@explain Typeahead ka latency budget bahut tight hai aur output popular queries hain. Prefix → precomputed top-K seedha return; full-text ranking Enter dabane pe.
:::
