# Practice repo: Text Search Index

Ek chhota in-memory full-text search: documents (id, title, body) ek **tokenizer** se terms mein tootte hain, aur un terms ka ek **inverted index** banta hai (term → posting list, yaani docId → term frequency). Query AND hai: har word document mein hona chahiye. Score = query words ki term frequencies ka sum, ties pe chhota doc id pehle. Repo mein 8 Java files aur ek plain-JDK `TestMain` hai. Abhi 7 tests pass aur 9 fail ho rahe hain. Teen parts hain: do bugs, ek feature (prefix search), ek optimisation.

Upar se **starter** download karo, IntelliJ mein AI assistant ke saath kholo, aur 60 minute ka timer lagao. Inverted index ka concept (postings, term dictionary, ranking) [hld-25](#/topic/hld-25) mein hai; ye repo usi ka chhota, chalne wala version hai. Round ka format [ai-01](#/topic/ai-01) mein, naye code ko padhne ka tareeka [ai-02](#/topic/ai-02) mein, AI se kaam lene ka tareeka [ai-03](#/topic/ai-03) mein, aur debugging method [ai-04](#/topic/ai-04) mein hai.

| Minute | Kya karna hai |
|---|---|
| 0–8 | Tests chalao, repo ka map banao, interviewer ko bolo |
| 8–25 | Part 1: tokenizer aur update wale bugs, sab tests dobara |
| 25–40 | Part 2: prefix search (`jav*`) |
| 40–55 | Part 3: search ko posting lists ke intersection pe le jao |
| 55–60 | Kya kiya, kya risk hai, aage kya karte |

## Setup aur pehle 8 minute

1. Zip kholo, IntelliJ mein **Open** → folder, `src` pe right-click → **Mark Directory as** → **Sources Root**. `TestMain` run karo. Terminal se:

   ```text
   javac -d out $(find src -name "*.java") && java -cp out search.TestMain
   ```

2. Output padho, abhi code nahi. Failures teen shakal mein dikhenge: `AssertionError` jisme hits galat hain (jaise `expected 1:2 but was ` yaani kuch mila hi nahi), `UnsupportedOperationException` (feature hai hi nahi), aur `AssertionError` jisme ek count hai ("examined 50030 postings/documents"), jo performance ki kahani hai. Hits ka format `docId:score` hai, toh `1:2 2:2` ka matlab doc 1 score 2, doc 2 score 2.
3. Repo ka map, ek-ek line mein, zor se bolo:
   - `model/`: do records, `Document` (id, title, body) aur `SearchHit` (docId, score; `toString` deta hai `docId:score`).
   - `index/Tokenizer`: text → terms. **Index aur query dono** isi se guzarte hain.
   - `index/InvertedIndex`: `TreeMap` term dictionary → har term ki posting list `TreeMap<docId, tf>`. `add`, `remove`, `termFrequency`, `postings`, aur ek stub `termsWithPrefix`.
   - `store/DocumentStore`: documents by id; `put` purana version lautata hai (`Optional<Document>`).
   - `engine/SearchEngine`: `index`, `delete`, `search`; har public method `synchronized`.
   - `support/Metrics`: query ne kitne documents/postings dekhe.
4. Ek invariant dhoondo jo sab kuch bandhta hai: **kisi bhi doc id ke postings exactly us document ke current version ke tokens se bane hon**, aur **query ke words usi tokenizer se bane hon jisse index bana**. Pehla invariant `index()` aur `delete()` sambhalte hain, doosra `Tokenizer`. Ek nazar mein dekho: `delete()` purane document ke postings hata raha hai, `index()` kya kar raha hai?

::: tip
`DocumentStore.put` ka return type `Optional<Document>` hai, aur starter mein koi use padh nahi raha. Code padhte waqt aisi "ignored return value" pe ruk jao: aksar wahi bug ka pata hota hai.
:::

## Part 1: failing tests pass karao

::: interview
"Chaar tests fail ho rahe hain: `tokenizer_lowercases_and_splits_on_punctuation`, `search_matches_across_case_and_punctuation`, `update_forgets_removed_words`, `update_keeps_scores_exact`. Inhe theek karo. Public API mat badalna."
:::

Do alag kahaniyan hain. Pehli: tokenizer `"(Draft) Hello, World!"` ko `[(Draft), Hello,, World!]` bana raha hai, aur `java` search karne pe "Java," wala document nahi milta. Doosri: document 1 ko "kafka" se "redis" mein update kiya, phir bhi `kafka` search pe `1:2` aata hai, aur `streams` (jo dono versions mein tha) ka score 1 ki jagah 2 hai.

<details class="disclosure"><summary>Hint</summary>

Tokenizer wale bug ka fix ek hi jagah hona chahiye, kyunki index aur query dono usi class ko bulate hain. Update wale ke liye `InvertedIndex.add` padho: wo term frequency `merge(..., Integer::sum)` se jodta hai. Agar same id ka doosra version aaye aur pehle ke postings hataye na gaye hon, toh kya hoga? `delete()` ye kaam kaise karta hai, aur `DocumentStore.put` kya lautata hai?

</details>

### Good prompts to try

```text
Here are two failing tests and their output:
  FAIL update_forgets_removed_words: hits for kafka after the update: expected  but was 1:2
  FAIL update_keeps_scores_exact: hits for streams after the update: expected 2:2 1:1 but was 1:2 2:2
Both index doc 1, then index a new version of doc 1. Below are SearchEngine.index/delete,
InvertedIndex.add/remove and DocumentStore.put. Is there one cause for both? Rank the likely causes
and say what you would check for each. Do not write a fix yet.
```

```text
Write a Java 21 tokenizer method List<String> tokenize(String text) that lower-cases with Locale.ROOT
and splits on any character that is not a Unicode letter or digit, dropping empty tokens.
It must turn "(Draft) Hello, World!  Java-21 café" into [draft, hello, world, java, 21, café].
Explain why "\\W+" would get "café" wrong in Java.
```

### Where the AI tends to be almost right

- **Sirf query ko lowercase karna.** AI `search()` mein `query.toLowerCase()` jod dega. Index mein abhi bhi `"Java,"` pada hai, toh `java` phir bhi nahi milega. Normalisation ek jagah honi chahiye (`Tokenizer`), jo index aur query dono use karte hain; do jagah alag-alag rules = do spellings.
- **`split("\\W+")`.** Java mein `\W` default se ASCII-only hai, toh `"café"` → `"caf"` aur test fail. `[^\p{L}\p{N}]+` (ya `UNICODE_CHARACTER_CLASS` flag) chahiye. Aur `toLowerCase()` bina `Locale.ROOT` ke: Turkish locale wali machine pe `"TITLE"` → `"tıtle"` (dotless i).
- **Naye document se `remove` karna.** `index.remove(doc); index.add(doc);` dikhne mein sahi hai, par `doc` naya version hai: ye naye words hatata hai, purane words (`kafka`) wahin rehte hain. `update_keeps_scores_exact` pass ho jaata hai, `update_forgets_removed_words` nahi. Purana version chahiye, jo `store.put(doc)` pehle se lauta raha hai.
- **`add` mein `merge` ko `put(docId, 1)` bana dena** "double count rokne ke liye". Ab har term ki frequency 1 ho gayi: `single_term_query_finds_documents` (`3:2` expected) toot jaata hai, aur stale words phir bhi match karte hain.

<details class="disclosure"><summary>Solution walkthrough</summary>

**Cause 1: tokenizer sirf spaces pe toot raha tha aur case nahi badal raha tha.** `"Java,"`, `"Java"` aur `"java"` teen alag terms ban gaye. Index aur query dono `Tokenizer` se guzarte hain, isliye fix wahin karo, aur dono sides apne aap ek jaisi ho jaati hain:

```java nocheck
private static final Pattern SEPARATORS = Pattern.compile("[^\\p{L}\\p{N}]+");

public List<String> tokenize(String text) {
    if (text == null || text.isBlank()) return List.of();
    List<String> terms = new ArrayList<>();
    for (String raw : SEPARATORS.split(text.toLowerCase(Locale.ROOT))) {
        if (!raw.isEmpty()) terms.add(raw);          // "(Draft)" leaves an empty first piece
    }
    return terms;
}
```

**Cause 2: update pe stale postings.** `SearchEngine.index` naya version store karta tha aur `index.add(doc)` bulata tha, par purane version ke postings kabhi hatate nahi the. `add` term frequency `merge(..., Integer::sum)` se jodta hai, isliye ek hi cause ke do symptoms:

- Jo word sirf purane version mein tha (`kafka`), uski posting reh gayi: removed word abhi bhi match.
- Jo word dono mein tha (`streams`), uski frequency 1 + 1 = 2: score phula hua, ranking galat.

`delete()` pehle se sahi tareeka dikha raha tha. Wahi update pe karo, **purane** version ke saath:

```java nocheck
public synchronized void index(Document doc) {
    Objects.requireNonNull(doc, "doc");
    Optional<Document> previous = store.put(doc);
    previous.ifPresent(index::remove);       // drop the old version's postings before adding the new ones
    index.add(doc);
}
```

Saare tests dobara chalao: ab 11 pass, 5 fail (Part 2 aur Part 3 wale). Zor se bolo: "Do bugs the. Tokenizer ka fix ek jagah kiya kyunki index aur query dono wahi use karte hain. Update ek delete + add hai: purane version ke postings hatane zaroori hain, aur purana version `store.put` pehle se lauta raha tha, bas koi padh nahi raha tha."

</details>

## Part 2: prefix search

::: interview
"Users poora word type nahi karte. Query mein `jav*` likha ho toh java, javadoc, javascript, sab match hon. Score mein us prefix ke saare matching terms ki frequency jodo. `termsWithPrefix` implement karo aur search mein lagao. AND baaki words ke saath waise hi chale."
:::

Tests: `terms_with_prefix_come_from_dictionary`, `prefix_query_matches_every_expansion`, `prefix_query_combines_with_and`. Dhyaan do: dictionary pehle se `TreeMap` hai, yaani terms sorted hain.

<details class="disclosure"><summary>Hint</summary>

Sorted map mein jo strings `jav` se shuru hoti hain, wo sab ek **lagaatar range** mein baithti hain: `jav` se shuru, aur us range ke baad pehli string jo `jav` se shuru nahi hoti. `subMap(from, true, to, false)` ka upper bound kya ho? `"jav" + "z"` socho aur phir `"café"` socho (`'é'` > `'z'`). Aur `*` ko tokenizer ke **pehle** pehchano: Part 1 ke baad tokenizer `*` ko separator maan ke hata deta hai.

</details>

### Good prompts to try

```text
InvertedIndex keeps its term dictionary in a TreeMap<String, NavigableMap<Integer, Integer>>.
Implement List<String> termsWithPrefix(String prefix) that returns every term starting with prefix,
in sorted order, in O(log V + k) using subMap. Explain the upper bound you chose and why
prefix + "z" would be wrong for terms like "café".
```

```text
Here is my SearchEngine.search. A query word ending in '*' is a prefix. Walk through the query
"jav* tips" against these documents and list, for each document, which terms match and the score.
Point out where my code tokenizes before it checks for '*'. Do not rewrite the method.
```

### Where the AI tends to be almost right

- **Upper bound `prefix + "z"`.** Zyaadatar words ke liye chalta hai, par `'é'` jaise saare non-ASCII letters `'z'` se bade hain: `"café"` range ke bahar. Test `terms_with_prefix_come_from_dictionary` isi ko pakadta hai. `prefix + Character.MAX_VALUE` lo (ya `tailMap(prefix)` pe chalo aur pehle non-matching term pe `break`).
- **`tailMap(prefix)` bina ruke.** `jav` ke baad `kafka`, `streams`, sab aa jaate hain, aur `jav*` har document match karne lagta hai.
- **Query ko pehle tokenize karna, phir `*` dhoondhna.** Fixed tokenizer `"jav*"` ko `"jav"` bana deta hai; `*` gayab, aur exact term `jav` kahin nahi hai. Raw query piece pe `endsWith("*")` check karo, phir baaki hissa tokenizer se normalise karo (taaki `JAV*` bhi chale).
- **Har term pe `startsWith` ka loop.** Sahi jawab, par O(V) har query pe, jabki dictionary pehle se sorted hai. Tests ise nahi pakadte; interviewer pakadta hai. "Sorted dictionary isi kaam ke liye hai" bolna design sense dikhata hai.

<details class="disclosure"><summary>Solution walkthrough</summary>

Dictionary se range nikalo. Jo bhi string `prefix` se shuru hoti hai wo `prefix` aur `prefix + Character.MAX_VALUE` ke beech sort hoti hai:

```java nocheck
public List<String> termsWithPrefix(String prefix) {
    // All strings that start with prefix sort between prefix itself and prefix + the largest char.
    return List.copyOf(postings.subMap(prefix, true, prefix + Character.MAX_VALUE, false).keySet());
}
```

Search mein har query word ko ek **posting list** bana do. Exact word ki list index se seedhi aati hai; prefix word ki list uske saare expansions ke postings ka merge hai (tf jod ke):

```java nocheck
/** One posting list per distinct query word; a prefix word becomes the merged list of all its expansions. */
private List<SortedMap<Integer, Integer>> postingLists(String query) {
    List<SortedMap<Integer, Integer>> lists = new ArrayList<>();
    if (query == null) return lists;
    Set<String> seen = new HashSet<>();
    for (String piece : query.trim().split("\\s+")) {
        boolean prefix = piece.endsWith("*");                      // check before the tokenizer drops '*'
        List<String> words = tokenizer.tokenize(prefix ? piece.substring(0, piece.length() - 1) : piece);
        for (int i = 0; i < words.size(); i++) {
            boolean isPrefix = prefix && i == words.size() - 1;
            String word = words.get(i);
            if (!seen.add((isPrefix ? "*" : "=") + word)) continue;  // a repeated word counts once
            lists.add(isPrefix ? prefixPostings(word) : index.postings(word));
        }
    }
    return lists;
}

private SortedMap<Integer, Integer> prefixPostings(String prefix) {
    SortedMap<Integer, Integer> merged = new TreeMap<>();
    for (String term : index.termsWithPrefix(prefix)) {
        for (Map.Entry<Integer, Integer> posting : index.postings(term).entrySet()) {
            metrics.recordExamined();
            merged.merge(posting.getKey(), posting.getValue(), Integer::sum);
        }
    }
    return merged;
}
```

Ab search ka loop words ki jagah lists pe chalta hai. Is step pe abhi bhi har document scan ho raha hai (Part 3 usko badlega):

```java nocheck
List<SortedMap<Integer, Integer>> lists = postingLists(query);
if (lists.isEmpty()) return List.of();
for (Document doc : store.all()) {
    metrics.recordExamined();
    int score = 0;
    boolean inAll = true;
    for (SortedMap<Integer, Integer> list : lists) {
        Integer tf = list.get(doc.id());
        if (tf == null) { inAll = false; break; }
        score += tf;
    }
    if (inAll) hits.add(new SearchHit(doc.id(), score));
}
```

Ab 14 pass, 2 fail. Zor se bolo: "Dictionary sorted hai, toh prefix ek range query hai: O(log V + k). Upper bound `Character.MAX_VALUE` liya kyunki `'z'` Unicode mein sabse bada letter nahi hai. Har query word ko posting list bana diya, prefix ka matlab bas kai lists ka merge."

</details>

## Part 3: search ko fast banao

::: interview
"5,000 documents hain aur `kafka` sirf teen mein hai, phir bhi har search 5,000 documents dekh raha hai. Search sirf posting lists pe chale. Koi result nahi badalna chahiye."
:::

Tests: `rare_term_query_examines_few_postings` (10 baar `kafka`, target ≤ 100 examined; abhi 50,030), `and_query_starts_from_shortest_list` (10 baar `log kafka`, `log` sab 5,003 documents mein hai; target ≤ 200), aur `and_query_results_unchanged`, jo abhi bhi pass ho raha hai aur pass hi rehna chahiye (repeated word, missing word, deleted document, ties).

<details class="disclosure"><summary>Hint</summary>

AND ka matlab intersection. Kaunsi list se shuru karoge? Jo doc shortest list mein nahi hai, wo result mein ho hi nahi sakta. Toh shortest list pe chalo, aur baaki lists mein sirf un doc ids ko `get` karo. Query ka **pehla** word sabse chhota ho, ye zaroori nahi (`log kafka`).

</details>

### Good prompts to try

```text
SearchEngine.search loops over every stored document (O(N) per query). I already have one
SortedMap<Integer, Integer> posting list per query word (docId -> tf). Rewrite only the matching
loop to intersect the lists: sort them by size, iterate the shortest, and probe the others with get().
Keep the score (sum of tf) and the ranking unchanged. Call metrics.recordExamined() once per posting
iterated and once per probe.
```

```text
Here is my new search loop and the query "log kafka", where "log" has 5,003 postings and "kafka" 3.
Count how many postings my loop touches. Then do the same for "kafka log". Do not change the code.
```

### Where the AI tends to be almost right

- **Query order mein intersect karna.** Pehle word ki list pe loop, baaki pe probe. `kafka` aur `kafka log` pe tez, par `log kafka` pe phir 5,003 postings: `and_query_starts_from_shortest_list` yahi pakadta hai. Lists ko size se sort karo.
- **`retainAll` se intersection.** `new HashSet<>(a.keySet()).retainAll(b.keySet())` sahi jawab deta hai, par lambi list ki poori copy banata hai, yaani wahi O(N) jo hata rahe the. Aur agar AI copy kiye bina `index.postings(term).keySet().retainAll(...)` likhe, toh woh index ka data hi kaat dega; yahan `postings()` unmodifiable view lautata hai, isliye `UnsupportedOperationException` aata hai. Wo view isi liye hai.
- **Query results ka cache.** `Map<String, List<SearchHit>>` se repeat queries tez lagti hain, par pehli query abhi bhi O(N) hai (test fail), aur har `index`/`delete` pe cache invalidate karna padega, warna updated document purane results dikhayega.
- **`metrics.recordExamined()` hata dena** "kyunki ab scan nahi hai". Test ka contract "at most 100" hai, zero nahi; counter ko jhooth mat bolne do.

<details class="disclosure"><summary>Solution walkthrough</summary>

```java nocheck
public synchronized List<SearchHit> search(String query) {
    List<SortedMap<Integer, Integer>> lists = postingLists(query);
    if (lists.isEmpty()) return List.of();
    // Drive the intersection from the shortest list: every other list is only probed for those doc ids.
    lists.sort(Comparator.comparingInt(Map::size));
    SortedMap<Integer, Integer> shortest = lists.get(0);
    List<SearchHit> hits = new ArrayList<>();
    for (Map.Entry<Integer, Integer> posting : shortest.entrySet()) {
        metrics.recordExamined();
        int docId = posting.getKey();
        int score = posting.getValue();
        boolean inAll = true;
        for (int i = 1; i < lists.size() && inAll; i++) {
            metrics.recordExamined();
            Integer tf = lists.get(i).get(docId);
            if (tf == null) inAll = false;
            else score += tf;
        }
        if (inAll) hits.add(new SearchHit(docId, score));
    }
    hits.sort(RANKING);
    return hits;
}
```

`log kafka`: `kafka` ki list (3) sabse chhoti, toh 3 postings + 3 probes = 6 per query, 60 for 10 queries. Unknown word ki list khaali hai, wo sabse chhoti banti hai, aur loop zero baar chalta hai: "missing word → no results" apne aap. Deleted document ke postings Part 1 jaise `remove` se ja chuke hain, isliye store se cross-check ki zaroorat nahi. Ab saare 16 tests pass.

Zor se bolo: "AND = intersection, aur intersection ki cost shortest list decide karti hai. Main shortest se shuru karta hoon aur baaki lists mein O(log n) `get` karta hoon, toh cost lagbhag (shortest list) × (words) × log n hai, total documents se independent. Ye tabhi sahi hai jab index exact ho, isliye Part 1 ka stale-postings fix yahan zaroori tha: pehle har document store se aata tha, ab sirf index pe bharosa hai."

Agla step jo bol sakte ho: posting lists ko sorted arrays (ya skip lists) mein rakhna aur do-pointer merge ya galloping search karna, aur bade indexes mein top-k ke liye heap, taaki saare hits sort na karne padein. Ye [hld-25](#/topic/hld-25) ke deep dive wale sawaal hain.

</details>

## What the interviewer grades here

| Kya dekhte hain | Strong signal | Weak signal |
|---|---|---|
| Orientation | Tests pehle chalaye, failure types alag kiye, invariant bola | Seedha AI se "fix all tests" |
| Root cause | Normalisation ek jagah (Tokenizer); update = purane version ka remove + add | Sirf query lowercase; naye doc se `remove` |
| AI use | Narrow prompts, ranked causes maange, diff padha | Poori files paste, `split("\\W+")` bina soche accept |
| Verification | Har part ke baad saare tests, `café` jaisi boundaries pe dhyaan | Sirf target test chalaya |
| Design sense | Sorted dictionary se range query; shortest list se intersection | Har term pe `startsWith` loop; query order mein intersect |
| Communication | Har fix ka cause aur cost ek line mein | Chup-chaap typing |

## Quick recap

- Pehle tests chalao aur failure ka **type** padho: galat hits, missing feature, ya examined-count.
- Part 1a: index aur query ko **same** tokenizer chahiye. Fix `Tokenizer` mein: `Locale.ROOT` lowercase, `[^\p{L}\p{N}]+` pe split.
- Part 1b: update = purane version ke postings hatao, phir naye jodo. `store.put` purana version lautata hai; naye doc se `remove` galat hai.
- Part 2: prefix = sorted dictionary pe range query, `subMap(prefix, prefix + Character.MAX_VALUE)`. `'z'` upper bound `café` miss karta hai. `*` ko tokenizer se pehle pehchano.
- Part 3: AND = intersection; shortest list pe chalo, baaki mein probe. Cost shortest list se tay hoti hai, total documents se nahi.
- AI ka "almost right": sirf query lowercase, `\W+`, naye doc se remove, query order mein intersect, `retainAll` copy.

::: card
@q Index mein `"Java,"` hai aur query `java` hai. Fix kahan karoge aur kyun?
@a `Tokenizer` mein, kyunki index aur query dono usi se guzarte hain. Wahan lowercase (`Locale.ROOT`) aur letters/digits ke alawa sab pe split karo. Sirf query ko lowercase karna ek side theek karta hai, index mein `"Java,"` reh jaata hai.
:::

::: card
@q Java mein `split("\\W+")` `"café"` ke saath kya karta hai?
@a `\W` default se ASCII-only hai, toh `é` separator ban jaata hai aur term `"caf"` reh jaata hai. `[^\p{L}\p{N}]+` ya `Pattern.UNICODE_CHARACTER_CLASS` use karo.
:::

::: card
@q Document update ke baad removed word abhi bhi match kyun karta tha, aur common word ka score double kyun tha?
@a `index()` naya version add karta tha par purane ke postings nahi hatata tha. Purane-only words ki postings reh gayi (stale match), aur `add` tf ko `merge(..., Integer::sum)` se jodta hai, toh dono versions mein jo word tha uski frequency do baar gini gayi. Ek cause, do symptoms.
:::

::: card
@q Update fix mein `index.remove(doc)` (naya doc) kyun galat hai?
@a `remove` jo document diya jaaye uske tokens ke postings hatata hai. Naya doc dene se naye words hatte hain, aur sirf purane version mein jo words the wo reh jaate hain. Purana version chahiye, jo `store.put(doc)` lautata hai.
:::

::: card
@q Sorted `TreeMap` dictionary mein `jav` se shuru hone wale terms kaise nikaloge?
@a `subMap(prefix, true, prefix + Character.MAX_VALUE, false)`: saare matching terms ek lagaatar range mein hote hain. Cost O(log V + k). `prefix + "z"` galat hai kyunki `é` jaise characters `'z'` se bade hain.
:::

::: card
@q AND query mein posting lists ka intersection kis list se shuru karoge?
@a Sabse chhoti list se. Jo doc us list mein nahi hai wo result mein ho hi nahi sakta. Us list ke har doc id ko baaki lists mein `get` se probe karo; cost shortest list se tay hoti hai, query ke word order se nahi.
:::

::: card
@q `InvertedIndex.postings()` unmodifiable view kyun lautata hai?
@a Taaki caller (ya AI ka suggested `keySet().retainAll(...)`) index ka andar ka data na badal de. Badalne ki koshish pe `UnsupportedOperationException` aata hai, chupchap corruption nahi.
:::

::: card
@q Part 3 ke baad search store ke documents se cross-check kyun nahi karta, aur ye kab khatarnak hota?
@a Ab result sirf index se aata hai, toh index exact hona chahiye. Part 1 ka stale-postings bug reh jaata toh updated ya deleted document ke purane words seedhe results mein aate. Optimisation se pehle correctness fix isi liye.
:::

::: quiz
@q Doc 1 ka body "kafka streams basics" se "redis streams basics" mein update hua. Starter mein `streams` ka score 1 ki jagah 2 aur `kafka` abhi bhi doc 1 ko match karta hai. Sabse sahi explanation?
@options
- Tokenizer case-sensitive hai
- Update pe purane version ke postings hataye nahi gaye; `add` tf ko merge-sum karta hai, toh purane words reh gaye aur common words double gine gaye
- `TreeMap` duplicate keys allow karta hai
- `synchronized` ki wajah se do threads ne ek saath add kiya
@answer 2
@explain Ek cause, do symptoms. Fix: `store.put(doc)` se purana version lo, uske postings `remove` karo, phir naya `add`.
:::

::: quiz
@q AI ne Part 1 ke liye `search()` mein `query = query.toLowerCase();` joda. `search_matches_across_case_and_punctuation` ka kya hoga?
@options
- Pass, kyunki ab query lowercase hai
- Fail: index mein abhi bhi `"Java,"` jaise terms hain, normalisation sirf ek side hui
- Compile error
- Sirf punctuation wala case fail hoga, case wala pass
@answer 2
@explain Index aur query ko ek hi normalisation chahiye. Wo `Tokenizer` mein hona chahiye, jo dono use karte hain. Lowercase query `java` ko index ka `"Java"` ya `"Java,"` nahi milega.
:::

::: quiz
@q Dictionary mein terms hain: cafe, cafeteria, caffeine, café, cage. `subMap("caf", true, "caf" + "z", false)` kya lautayega?
@options
- cafe, cafeteria, caffeine, café
- cafe, cafeteria, caffeine
- cafe, cafeteria, caffeine, café, cage
- Sirf cafe
@answer 2
@explain `"café"` ka chautha character `é` (U+00E9) hai, jo `'z'` (U+007A) se bada hai, toh `"café"` > `"cafz"` aur range ke bahar. `Character.MAX_VALUE` upper bound sahi hai. `cage` `caf` se shuru hi nahi hota.
:::

::: quiz
@q Query `log kafka`: `log` ki list mein 5,003 postings, `kafka` mein 3. Shortest-first intersection kitne postings/probes dekhega?
@options
- 5,003
- 5,006
- 6
- 3
@answer 3
@explain `kafka` ki list pe chalo (3 postings), har ek ke liye `log` mein ek probe (3). Total 6. Query order mein chalne se 5,003 + probes hote.
:::

::: quiz
@q Part 2 ke baad `JAV*` query ko kis order mein process karna chahiye?
@options
- Pehle tokenizer, phir `*` check
- Raw piece pe `endsWith("*")` check, `*` hata ke baaki ko tokenizer se normalise, phir dictionary range
- `*` ko regex `.*` mein badal ke har term pe `matches`
- Prefix ko lowercase karne ki zaroorat nahi
@answer 2
@explain Fixed tokenizer `*` ko separator maan ke hata deta hai, toh pehle tokenize kiya toh prefix ki jaankari kho jaati hai. Normalise karna zaroori hai taaki `JAV*` aur `jav*` ek jaise chalein. Regex har term pe O(V) hai.
:::

::: quiz
@q Part 3 mein AI ne repeat queries ke liye `Map<String, List<SearchHit>>` cache suggest kiya. Sabse badi problem?
@options
- Cache HashMap thread-safe nahi hai, bas
- Pehli query abhi bhi saare documents scan karti hai, aur har `index`/`delete` pe cache invalidate na kiya toh purane results aayenge
- Cache se results ka order badal jaata hai
- Cache se memory kam lagti hai
@answer 2
@explain Problem cost ki shape mein hai (O(N) per query), repetition mein nahi. Cache symptom chhupata hai aur ek naya stale-data bug laata hai. Shortest-list intersection asli fix hai.
:::
