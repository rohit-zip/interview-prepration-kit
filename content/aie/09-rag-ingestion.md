# RAG I: ingestion and chunking

[aie-04](#/topic/aie-04) mein text ko vector banana seekha, [aie-07](#/topic/aie-07) mein ye ki context window mein kya jaaye, aur [aie-08](#/topic/aie-08) mein crore vectors mein se nearest dhoondhna. Ab in teeno ko jodke woh cheez banti hai jo aaj lagbhag har company ka pehla LLM feature hai: **RAG (Retrieval-Augmented Generation)**, yaani "model ko apne documents se jawab dilwana". Interview mein "humne RAG bot banaya" bolte hi sawaal aate hain: "chunk size kitna rakha aur kyun?", "PDF ke tables ka kya kiya?", "document update ya delete hua toh index kaise fresh rakha?", "fine-tuning kyun nahi kiya?", "5 lakh documents ingest karne mein kitna paisa aur time lagega?". Ye chapter RAG ka **pehla aadha** hai: offline **ingestion pipeline**. Is mein: RAG kyun aur kab (fine-tuning aur long context se comparison), ingestion ke stages, parsing aur cleaning (boilerplate, hyphenation, exact duplicates), chunking ki paanch strategies (fixed, recursive, structure-aware, semantic, parent-child) code ke saath, chunk size kaise chunein, **contextual retrieval** aur uska cost, har chunk ke saath kaunsa metadata (ACL samet), indexing, **updates aur deletes** (incremental indexer), pipeline ko queue + idempotent workers se chalana, back-of-envelope cost, aur failure modes. Query ke waqt kya hota hai (BM25, hybrid search, reranking, query rewriting, permission filtering, citations) woh [aie-10](#/topic/aie-10) mein hai. Saare `java run` demos plain JDK pe chalte hain: hashing embedder, fake clock, illustrative prices; network nahi, API key nahi. Do demos ka Python version bhi hai.

## RAG kya hai aur kyun chahiye

### Problem: model tumhara data nahi jaanta

Ek LLM ne training ke waqt jo padha, wahi uske weights mein hai ([aie-01](#/topic/aie-01)). Teen cheezein usmein kabhi nahi hongi:

1. **Private data**: tumhari company ki refund policy, internal wiki, contracts, tickets.
2. **Fresh data**: kal badla hua price, aaj ka order status, training cut-off ke baad ki har cheez.
3. **Kaun kya dekh sakta hai**: HR ki salary policy sirf HR ke liye. Weights mein ghusa data sabko dikhta hai.

Aur jab model ko jawab nahi pata, woh aksar "confident guess" deta hai (hallucination, [aie-01](#/topic/aie-01)). RAG ka idea seedha hai: **sawaal aane pe pehle apne documents mein se relevant tukde dhoondho (retrieve), unhe prompt mein daalo (augment), aur model se sirf unke basis pe jawab likhwao (generate)**, sources ke saath. Model ka kaam "yaad rakhna" se badal ke "diye hue text ko padh ke jawab banana" ho jaata hai, jo woh kaafi achha karta hai.

::: note
**Current as of Dec 2026** (docs/ai-facts.md K1): naam aur idea Lewis et al., "Retrieval-Augmented Generation for Knowledge-Intensive NLP Tasks" (arXiv 2005.11401, May 2020; NeurIPS 2020) se aaya. Paper ne ek pre-trained seq2seq model ki "parametric memory" ko "non-parametric memory" (Wikipedia ka dense vector index, ek neural retriever se) ke saath joda, aur do variants compare kiye: RAG-Sequence (poore output ke liye same passages) aur RAG-Token (har token ke liye alag passages). Aaj "RAG" ka matlab broader hai: koi bhi retriever + koi bhi LLM.
:::

### RAG vs fine-tuning vs "sab context mein daal do"

Interview ka favourite sawaal. Teen tareeke hain model ko "tumhare data" ke baare mein batane ke:

| | RAG | Fine-tuning | Poora data long context mein |
|---|---|---|---|
| Kya badalta hai | Har request ka context | Model ke weights | Har request ka context |
| Naya ya badla data | Re-index (minutes) | Dobara train (ghante/din, paisa) | Agli request se |
| Citations / source | Haan, chunk id se | Nahi (data weights mein ghul gaya) | Haan, par lambe context mein mushkil |
| Access control | Retrieval pe filter (per user) | Mushkil: jo seekha sabko dikhta hai | Har user ka alag context banao |
| Corpus size | Kitna bhi bada | Training data jitna | Window tak (aur cost) |
| Per-request cost | Chhota context | Chhota prompt, par train/host ka kharcha | Bada input, har baar |
| Kis mein achha | Facts, policies, docs, "kya likha hai" | Style, format, domain ka lehja, ek narrow task | Chhota, stable corpus; ek document poora padhna |

Rule of thumb: **knowledge ke liye RAG, behaviour ke liye fine-tuning.** Fine-tuning model ko "is tarah jawab do" sikhata hai, "ye fact yaad rakho" ke liye bharosemand nahi, aur update ya delete karna (jaise kisi customer ka data hatana) lagbhag namumkin hai. Long context tab theek hai jab corpus chhota aur stable hai; bade aur badalte corpus pe cost, latency aur quality teeno girte hain ([aie-07](#/topic/aie-07): lost in the middle, context rot). Inka poora comparison [aie-22](#/topic/aie-22) ("Fine-tuning vs RAG vs prompting") mein aayega.

::: note
**Current as of Dec 2026** (docs/ai-facts.md K5): Anthropic ki Contextual Retrieval post (19 Sep 2024) ek practical cut-off deti hai: knowledge base 200,000 tokens se chhota hai toh RAG chhodo, poora prompt mein daal do (prompt caching ke saath). Ye ek vendor ki advice hai, model aur window ke hisaab se badalti hai; apne cost aur eval se check karo.
:::

::: interview
"Hamare paas 40,000 internal documents hain aur ek chatbot chahiye jo employees ke sawaalon ka jawab de. RAG karoge ya fine-tuning?" Strong answer: "RAG. Ye knowledge problem hai, behaviour problem nahi. Documents roz badalte hain: RAG mein re-index minutes ka kaam hai, fine-tuning mein har baar training. Har jawab ke saath source chahiye taaki employee verify kar sake; RAG chunk id se cite karta hai, fine-tuned model nahi kar sakta. Access control bhi hai: HR documents sirf HR ko, aur ye retrieval pe ACL filter se hota hai, weights mein ghusa data sabko dikhta. 40,000 documents context window mein bhi nahi aayenge, aur aaye bhi toh har request mehengi. Fine-tuning baad mein soch sakte hain agar jawab ka format ya tone fix karna ho, aur tab bhi knowledge RAG se hi aayegi."
:::

### Do pipelines: offline ingestion, online query

RAG system do alag pipelines hain, alag speed pe chalte hain:

```mermaid
flowchart LR
    subgraph OFF["Offline ingestion (this chapter)"]
        S["Sources: wiki, PDFs, tickets"] --> P["Load and parse"]
        P --> C["Clean and chunk"]
        C --> M["Add metadata and context"]
        M --> E["Embed"]
        E --> VI[("Vector index")]
        M --> KI[("Keyword index")]
    end
    subgraph ON["Online query (aie-10)"]
        Q["User question"] --> R["Retrieve: vector and keyword"]
        R --> RR["Filter and rerank"]
        RR --> G["LLM answers with citations"]
    end
    VI --> R
    KI --> R
```

- **Ingestion** (offline, async): documents ko searchable chunks mein badalna. Throughput aur cost ka khel: lakhon documents, batch jobs, retries. Yahan ki galti (kharab parsing, galat chunks, missing metadata) query time pe theek nahi ho sakti: **garbage in, garbage retrieved**.
- **Query** (online, user ke saamne): milliseconds se seconds. Latency aur relevance ka khel. [aie-10](#/topic/aie-10) mein.

Is chapter ka ek hi sandesh hai: RAG ki quality ka bada hissa ingestion mein tay hota hai. Jab RAG bot galat jawab deta hai, toh aksar model ki galti nahi hoti: sahi chunk index mein tha hi nahi, ya kata hua tha, ya purana tha.

## Ingestion pipeline ke stages

| Stage | Kya karta hai | Kya galat ho sakta hai |
|---|---|---|
| Load | Sources se documents lao (Confluence, Drive, S3, DB, ticket system), source ke permissions ke saath | Permissions na laaye; changes miss (no change detection) |
| Parse | File ko structured text mein (headings, paragraphs, tables, reading order) | PDF columns mix, tables toote, scanned page khaali |
| Clean | Boilerplate hatao, whitespace normalise, exact duplicates hatao | Header/footer har chunk mein; same doc teen baar |
| Chunk | Text ko retrieval-size tukdon mein | Sentence ya table beech se kata; heading ka context gaya |
| Enrich | Har chunk pe metadata: doc id, heading path, ACL, version, language | ACL missing = permission filter namumkin |
| Embed | Har chunk ka vector, batch mein ([aie-04](#/topic/aie-04)) | Limit se lamba chunk chupchaap truncate; model version mix |
| Index | Vector index + keyword index + text store | Stale chunks reh gaye; deletes nahi pahunche |

### Load: sirf content nahi, permissions aur change signals bhi

Loader (connector) teen cheezein laata hai: **content**, **metadata** (title, URL, author, updated_at) aur **permissions** (kaun padh sakta hai). Permissions ingestion ke waqt hi pakadni hain, kyunki query time pe har chunk ke liye source system se "kya Asha ye page dekh sakti hai?" poochhna bahut slow hai ([aie-10](#/topic/aie-10) ka permission filtering isi metadata pe chalta hai). Aur change detection: webhooks, "modified since" cursors, ya periodic full crawl + content hash (neeche incremental indexer).

### Parse: quality ka asli bottleneck

Zyaadatar RAG teams ka anubhav ek hi hai: **parsing sabse zyada quality khaata hai**, aur sabse kam dhyaan paata hai. Kuch classic problems:

- **PDF** text ki file nahi, "is coordinate pe ye glyph" ki file hai. Do-column layout mein naive extractor left aur right column ki lines mila deta hai. Har page ka header ("ExampleShop | Internal"), footer ("Page 3 of 40") aur page number text ke beech ghus jaate hain. Hyphenation se "pro-" aur "cessed" alag lines mein.
- **Tables** sabse bura case: row-by-row text ban jaate hain bina header ke ("Singapore 10 days" ka matlab kya?). Table ko Markdown/HTML table ki tarah nikalna, ya har row ke saath header jodna, retrieval ko kaafi behtar karta hai.
- **Scanned PDFs** mein text layer hi nahi hota: extractor khaali string deta hai aur document chupchaap "0 chunks" ke saath index ho jaata hai. Inhe **OCR** chahiye, aur pipeline mein ek check: "is file se text nikla bhi?"
- **HTML**: nav bar, cookie banner, footer, "related articles" har page pe same. Main content nikalna (readability-style extraction) zaroori hai, warna har chunk mein "Home | Shop | Orders" hoga.
- **Office files** (DOCX, PPTX, XLSX): slides mein text boxes ka order, spreadsheets mein "text" kya hai, comments aur tracked changes.

Achha parser output ek **normalised structure** deta hai: headings ke levels, paragraphs, lists, tables (Markdown jaisa), page numbers metadata mein. Aage ka chunker isi structure pe chalta hai.

::: note
**Current as of Dec 2026** (docs/ai-facts.md K7): parsers, ek line each. **Apache Tika** (Apache-2.0, Java): "over a thousand" file types se text aur metadata nikalta hai (`tika-core` 4.3.0). **Docling** (MIT, Python; IBM Research Zurich se shuru, ab LF AI & Data mein): layout, reading order, table structure, OCR; Markdown/HTML/JSON export (`docling` 2.159.1). **Unstructured** (Apache-2.0 open-source library, `unstructured` 0.27.39). Versions jaldi badalte hain; apne documents ke sample pe 2-3 parsers compare karo, kyunki har parser alag formats pe achha hai.
:::

### Clean: boilerplate, whitespace, exact duplicates

Parsing ke baad bhi text "ganda" hota hai. Cleaning ke teen kaam:

1. **Boilerplate hatao**: jo line kisi source ke zyaadatar pages pe repeat hoti hai (running header, "Page 2 of 3", nav bar, cookie banner), woh content nahi hai. Digits mask karke ginna ("Page # of #") page numbers ko bhi pakad leta hai.
2. **Normalise**: tabs, non-breaking spaces, multiple spaces; hyphenated line breaks jodo; hard-wrapped lines ko paragraphs mein reflow karo.
3. **Exact duplicates**: same policy PDF mein bhi hai aur website pe bhi. Normalised text ka **content hash** (SHA-256) lo; same hash = ek hi baar index karo. Duplicates top-k ke slots kha jaate hain: 5 results mein 3 same paragraph.

Neeche ek PDF (2 pages) aur ek website ke 3 pages hain. Cleaner har source ke andar repeat hone wali lines pakadta hai (60% pages ka rule), unhe hata ke text reflow karta hai, aur hash se duplicate pakadta hai:

```java run
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.*;

public class Main {
    record Page(String source, String docId, String text) {}

    // A line counts as boilerplate if (with digits masked) it shows up on at least 60% of the
    // pages of the same source: running headers, "Page 2 of 3", nav bars, cookie banners.
    static Set<String> boilerplate(List<Page> pages, String source) {
        Map<String, Integer> seenOn = new TreeMap<>();
        List<Page> mine = pages.stream().filter(p -> p.source().equals(source)).toList();
        for (Page p : mine) {
            Set<String> once = new TreeSet<>();
            for (String line : p.text().split("\n")) if (!line.isBlank()) once.add(mask(line));
            for (String l : once) seenOn.merge(l, 1, Integer::sum);
        }
        Set<String> out = new TreeSet<>();
        seenOn.forEach((l, n) -> { if (n >= Math.ceil(0.6 * mine.size())) out.add(l); });
        return out;
    }

    static String mask(String line) { return normalise(line).replaceAll("[0-9]+", "#"); }

    static String normalise(String s) {                     // NBSP, tabs, runs of spaces -> one space
        return s.replace(' ', ' ').replaceAll("[ \\t]+", " ").strip();
    }

    // Remove boilerplate, join "pro-" + "cessed", reflow lines into paragraphs (blank line = break)
    static String clean(List<Page> pagesOfDoc, Set<String> chrome) {
        List<String> lines = new ArrayList<>();
        for (Page p : pagesOfDoc)
            for (String line : p.text().split("\n"))
                if (!chrome.contains(mask(line))) lines.add(normalise(line));
        List<String> paragraphs = new ArrayList<>();
        StringBuilder cur = new StringBuilder();
        for (String line : lines) {
            if (line.isEmpty()) { if (cur.length() > 0) { paragraphs.add(cur.toString()); cur.setLength(0); } continue; }
            if (cur.length() > 0 && cur.charAt(cur.length() - 1) == '-' && Character.isLowerCase(line.charAt(0)))
                cur.setLength(cur.length() - 1);           // hyphenated line break: glue the word back
            else if (cur.length() > 0) cur.append(' ');
            cur.append(line);
        }
        if (cur.length() > 0) paragraphs.add(cur.toString());
        return String.join("\n\n", paragraphs);
    }

    static String sha256(String s) throws Exception {
        byte[] d = MessageDigest.getInstance("SHA-256").digest(s.getBytes(StandardCharsets.UTF_8));
        return HexFormat.of().formatHex(d).substring(0, 12);
    }

    public static void main(String[] args) throws Exception {
        String head = "ExampleShop  |  Returns Policy  |  Internal\n";
        List<Page> pages = List.of(
            new Page("pdf", "returns-policy.pdf", head + "Returns are accepted within 30 days of\ndelivery. Items must be unused.\n\nRefunds are pro-\ncessed within 5 business days\nPage 1 of 2"),
            new Page("pdf", "returns-policy.pdf", head + "after we receive the item.\n\nGift cards cannot be refunded.\nPage 2 of 2"),
            new Page("web", "/returns", "Home | Shop | Orders | Help\nWe use cookies. Accept all?\nReturns are accepted within 30 days of delivery. Items must be unused.\n\nRefunds are processed within 5 business days after we receive the item.\n\nGift cards cannot be refunded.\n(c) 2026 ExampleShop"),
            new Page("web", "/shipping", "Home | Shop | Orders | Help\nWe use cookies. Accept all?\nStandard delivery takes 3-5 days.\t Express takes 1 day.\n(c) 2026 ExampleShop"),
            new Page("web", "/contact", "Home | Shop | Orders | Help\nWe use cookies. Accept all?\nWrite to help@exampleshop.test for anything else.\n(c) 2026 ExampleShop"));

        Map<String, String> seenHash = new LinkedHashMap<>();   // content hash -> first doc with it
        for (String source : List.of("pdf", "web")) {
            Set<String> chrome = boilerplate(pages, source);
            System.out.println("[" + source + "] boilerplate lines: " + chrome);
            Map<String, List<Page>> byDoc = new LinkedHashMap<>();
            for (Page p : pages) if (p.source().equals(source)) byDoc.computeIfAbsent(p.docId(), k -> new ArrayList<>()).add(p);
            for (var e : byDoc.entrySet()) {
                String text = clean(e.getValue(), chrome);
                String h = sha256(text);
                String first = seenHash.putIfAbsent(h, e.getKey());
                System.out.printf("  %-18s sha256=%s %3d chars  %s%n", e.getKey(), h, text.length(),
                        first == null ? "-> index" : "-> SKIP, exact duplicate of " + first);
                if (e.getKey().equals("returns-policy.pdf"))
                    for (String para : text.split("\n\n")) System.out.println("      | " + para);
            }
        }
    }
}
```

```output
[pdf] boilerplate lines: [ExampleShop | Returns Policy | Internal, Page # of #]
  returns-policy.pdf sha256=6aee7807b61f 175 chars  -> index
      | Returns are accepted within 30 days of delivery. Items must be unused.
      | Refunds are processed within 5 business days after we receive the item.
      | Gift cards cannot be refunded.
[web] boilerplate lines: [(c) # ExampleShop, Home | Shop | Orders | Help, We use cookies. Accept all?]
  /returns           sha256=6aee7807b61f 175 chars  -> SKIP, exact duplicate of returns-policy.pdf
  /shipping          sha256=86a39c069ca7  54 chars  -> index
  /contact           sha256=7c50f7b31de9  49 chars  -> index
```

Kya hua:

- PDF ke dono pages pe header aur "Page 1 of 2" / "Page 2 of 2" tha; digits mask hone se dono `Page # of #` bane aur boilerplate pakda gaya. Website ka nav, cookie banner aur footer (saal mask hoke `(c) # ExampleShop`) bhi.
- Header/footer hatne ka ek chhupa fayda: page 1 ka aakhri sentence ("within 5 business days") aur page 2 ka pehla ("after we receive the item.") ab paas-paas hain, toh reflow ne unhe **ek sentence** bana diya. Footer beech mein hota toh chunk mein "...5 business days Page 1 of 2 after we receive..." jaata.
- "pro-" + "cessed" judke "processed" bana, aur non-breaking space normal space.
- `/returns` web page aur PDF ka cleaned text byte-for-byte same nikla (`6aee7807b61f`), toh web copy skip. Bina cleaning ke dono ka hash alag hota (nav bar, footer), aur duplicate pakda hi nahi jaata. **Cleaning ke baad hash lo, pehle nahi.**

Exact hash sirf exact duplicates pakadta hai. "Refund policy v3" aur "v4" jaise **near-duplicates** (ek sentence ka farak) ke liye MinHash ya embedding similarity chahiye ([aie-04](#/topic/aie-04) ka dedupe section); unke liye policy bhi chahiye ki kaunsa rakhein (aksar latest version, purana metadata mein `superseded`).

## Chunking: document ko retrieval ke size mein todna

### Chunk kyun karte hain

Poora document ek vector kyun nahi? Teen wajah:

1. **Embedding "mush"**: lamba text ek vector mein average ho jaata hai, aur kisi specific sawaal se match nahi karta ([aie-04](#/topic/aie-04) pooling demo). Embedding models ki input limit bhi hai; usse lamba text chupchaap truncate ho sakta hai.
2. **Context budget**: retrieve hua text prompt mein jaata hai. 50-page PDF ki jagah 5 relevant paragraphs: sasta, tez, aur model ka dhyaan nahi bhatakta ([aie-07](#/topic/aie-07)).
3. **Precise citations**: "page 12 ka ye paragraph" dikhana user ke liye "ye 50-page PDF" se kaafi behtar hai.

Par chunk bahut chhota bhi nahi hona chahiye: "5 business days" akela chunk ho toh pata hi nahi kis cheez ke 5 din. Chunking ka poora khel is tension ka hai: **itna chhota ki focused ho, itna bada ki apne aap mein samajh aaye.**

### Strategy 1 aur 2: fixed-size windows vs recursive splitting

**Fixed-size**: har N tokens pe kaato, aur do chunks ke beech kuch tokens ka **overlap** rakho, taaki boundary pe kata hua sentence kam se kam ek chunk mein poora aa jaaye. Simple, predictable size, par boundaries ko text ka koi khayal nahi.

**Recursive**: separators ki ek list, mote se baarik: paragraph (`\n\n`) → sentence (`. `) → word (` `). Pehle paragraphs pe todo; jo paragraph limit se bada hai use sentences pe todo; phir chhote tukdon ko greedily jodo jab tak limit na aaye. Natija: chunks natural boundaries pe khatam hote hain.

Same document, dono chunkers (demo mein token = whitespace word; asli code embedding model ke tokenizer se ginega, jo words se zyada tokens deta hai):

```java run
import java.util.*;

public class Main {
    // Demo tokenizer: one token per whitespace-separated word. Real code counts with the
    // embedding model's tokenizer (aie-01), which gives more tokens than words.
    static int tokens(String s) { return s.isBlank() ? 0 : s.strip().split("\\s+").length; }

    // 1. Fixed-size windows of `size` tokens; each window starts `size - overlap` tokens after the last.
    static List<String> fixed(String text, int size, int overlap) {
        String[] w = text.strip().split("\\s+");
        List<String> out = new ArrayList<>();
        for (int start = 0; ; start += size - overlap) {
            int end = Math.min(w.length, start + size);
            out.add(String.join(" ", Arrays.copyOfRange(w, start, end)));
            if (end == w.length) break;
        }
        return out;
    }

    // 2. Recursive: split on the coarsest separator, greedily merge neighbours up to `max` tokens,
    //    and recurse with the next separator on any piece that is still too big.
    static final List<String> SEPARATORS = List.of("\n\n", ". ", " ");

    static List<String> recursive(String text, int max, int level) {
        if (tokens(text) <= max) return List.of(text.strip());
        String sep = SEPARATORS.get(level);
        String[] parts = text.split(java.util.regex.Pattern.quote(sep));
        List<String> pieces = new ArrayList<>();
        for (int i = 0; i < parts.length; i++) {
            String p = parts[i].strip();
            if (p.isEmpty()) continue;
            if (sep.equals(". ") && i < parts.length - 1) p += ".";      // keep the full stop
            if (tokens(p) > max) pieces.addAll(recursive(p, max, level + 1));
            else pieces.add(p);
        }
        List<String> out = new ArrayList<>();
        StringBuilder cur = new StringBuilder();
        String glue = sep.equals("\n\n") ? "\n\n" : " ";
        for (String p : pieces) {
            if (cur.length() > 0 && tokens(cur.toString()) + tokens(p) > max) { out.add(cur.toString()); cur.setLength(0); }
            if (cur.length() > 0) cur.append(glue);
            cur.append(p);
        }
        if (cur.length() > 0) out.add(cur.toString());
        return out;
    }

    static void print(String name, List<String> chunks) {
        System.out.println(name);
        for (int i = 0; i < chunks.size(); i++) {
            String c = chunks.get(i).replace("\n\n", " / ");
            String[] w = c.split(" ");
            String shown = w.length <= 12 ? c
                    : String.join(" ", Arrays.copyOfRange(w, 0, 5)) + " ... " + String.join(" ", Arrays.copyOfRange(w, w.length - 5, w.length));
            System.out.printf("  #%d %2d tok  %s%n", i, tokens(chunks.get(i)), shown);
        }
    }

    public static void main(String[] args) {
        String doc = """
                Returns are accepted within 30 days of delivery. Items must be unused and in the original box.

                Refunds go back to the original payment method. Card refunds are processed within 5 business days after the item reaches our warehouse. UPI refunds usually arrive within 2 business days. Cash on delivery orders are refunded to a bank account that you add in the app.

                Gift cards cannot be refunded.""";
        System.out.println("document: " + tokens(doc) + " tokens, 3 paragraphs");
        print("fixed (size 24, overlap 4):", fixed(doc, 24, 4));
        print("recursive (max 24; paragraph -> sentence -> word):", recursive(doc, 24, 0));
    }
}
```

```output
document: 68 tokens, 3 paragraphs
fixed (size 24, overlap 4):
  #0 24 tok  Returns are accepted within 30 ... back to the original payment
  #1 24 tok  to the original payment method. ... UPI refunds usually arrive within
  #2 24 tok  refunds usually arrive within 2 ... add in the app. Gift
  #3  8 tok  in the app. Gift cards cannot be refunded.
recursive (max 24; paragraph -> sentence -> word):
  #0 17 tok  Returns are accepted within 30 ... and in the original box.
  #1 22 tok  Refunds go back to the ... the item reaches our warehouse.
  #2 24 tok  UPI refunds usually arrive within ... you add in the app.
  #3  5 tok  Gift cards cannot be refunded.
```

Output padho:

- **Fixed** chunk #0 "...back to the original payment" pe khatam hua: sentence beech mein kata, aur do alag paragraphs (returns aur refunds) ek chunk mein mil gaye. Chunk #2 "...Gift" pe khatam aur #3 "in the app. Gift cards cannot be refunded." se shuru: overlap (4 tokens) ki wajah se boundary ka text dono mein hai.
- Sabse khatarnak cut: chunk #2 "refunds usually arrive within 2 business days" se shuru hota hai, kyunki "UPI" #1 ke aakhir mein reh gaya. Akela #2 padho toh lagta hai **saare** refunds 2 din mein aate hain. Overlap ne 4 tokens bachaye, par sentence ka subject 5 tokens peeche tha. Retrieval ne sirf #2 diya toh model confidently galat jawab dega.
- **Recursive** ne pehla paragraph (17 tokens) akela rakha; doosra paragraph 46 tokens ka tha, toh sentences mein toota aur do chunks bane (22 aur 24 tokens), dono poore sentences pe khatam. Har chunk ek complete thought hai.
- Recursive ka side effect: chunk #3 sirf 5 tokens ka ("Gift cards cannot be refunded."). Bahut chhote chunks ka embedding kamzor hota hai aur top-k mein jagah lete hain. Production splitters ek minimum size rakhte hain, ya chhote tukde ko padosi se jodte hain.

Python mein yahi recursive logic:

```python run
SEPARATORS = ["\n\n", ". ", " "]

def tokens(s: str) -> int:          # demo tokenizer: whitespace words
    return len(s.split())

def recursive(text: str, max_tok: int, level: int = 0) -> list[str]:
    if tokens(text) <= max_tok:
        return [text.strip()]
    sep = SEPARATORS[level]
    parts = text.split(sep)
    pieces = []
    for i, p in enumerate(parts):
        p = p.strip()
        if not p:
            continue
        if sep == ". " and i < len(parts) - 1:
            p += "."                                   # keep the full stop
        pieces.extend(recursive(p, max_tok, level + 1) if tokens(p) > max_tok else [p])
    glue = "\n\n" if sep == "\n\n" else " "
    out, cur = [], ""
    for p in pieces:
        if cur and tokens(cur) + tokens(p) > max_tok:
            out.append(cur)
            cur = ""
        cur = cur + glue + p if cur else p
    if cur:
        out.append(cur)
    return out

doc = """Returns are accepted within 30 days of delivery. Items must be unused and in the original box.

Refunds go back to the original payment method. Card refunds are processed within 5 business days after the item reaches our warehouse. UPI refunds usually arrive within 2 business days. Cash on delivery orders are refunded to a bank account that you add in the app.

Gift cards cannot be refunded."""

print("recursive (max 24; paragraph -> sentence -> word):")
for i, c in enumerate(recursive(doc, 24)):
    w = c.replace("\n\n", " / ").split(" ")
    shown = " ".join(w) if len(w) <= 12 else " ".join(w[:5]) + " ... " + " ".join(w[-5:])
    print(f"  #{i} {tokens(c):2d} tok  {shown}")
```

```output
recursive (max 24; paragraph -> sentence -> word):
  #0 17 tok  Returns are accepted within 30 ... and in the original box.
  #1 22 tok  Refunds go back to the ... the item reaches our warehouse.
  #2 24 tok  UPI refunds usually arrive within ... you add in the app.
  #3  5 tok  Gift cards cannot be refunded.
```

::: tip
Overlap fixed-size chunking ka ilaaj hai, recursive/structure-aware ka zyada nahi. Jab chunks sentence ya paragraph pe khatam hote hain toh boundary pe kuch kata hi nahi, aur overlap sirf duplicate text, extra embedding tokens aur top-k mein "do baar same baat" laata hai. Overlap rakho toh chhota (10-15%), aur eval se check karo ki fayda hai.
:::

### Strategy 3: structure-aware chunking (headings aur breadcrumbs)

Achhe documents ka structure khud batata hai ki topic kahan badla: **headings**. Structure-aware chunker headings pe todta hai, har chunk ke saath uska **heading path** (breadcrumb) rakhta hai, tables ko kabhi beech se nahi kaatta, aur bada section ho toh paragraphs pe todta hai (wahi recursive idea). Breadcrumb do jagah kaam aata hai: embedding text mein (chunk "UPI refunds usually arrive within 2 business days" ab "Returns Policy > Refunds > Domestic orders" ke saath embed hota hai), aur citation/UI mein.

Neeche ek Markdown policy, max 30 tokens per chunk. Har chunk ka `parent` bhi record hota hai (level-2 section), jo aage parent-child retrieval mein kaam aayega:

```java run
import java.util.*;

public class Main {
    record Chunk(String id, String parentId, List<String> path, String body) {
        String embedText() { return String.join(" > ", path) + "\n" + body; }   // breadcrumb goes into the embedding too
    }

    static int tokens(String s) { return s.isBlank() ? 0 : s.strip().split("\\s+").length; }

    // Split on headings, keep the heading path, never split a table, and cut long sections at paragraphs.
    static List<Chunk> chunk(String docId, String markdown, int maxTokens) {
        List<Chunk> out = new ArrayList<>();
        String[] path = new String[7];                       // path[1] = "#" title, path[2] = "##" ...
        List<String> blocks = new ArrayList<>();             // paragraphs and tables of the current section
        StringBuilder block = new StringBuilder();
        int[] counter = {0};
        Runnable endBlock = () -> { if (block.length() > 0) { blocks.add(block.toString().strip()); block.setLength(0); } };
        Runnable flush = () -> {
            endBlock.run();
            if (blocks.isEmpty()) return;                     // a heading directly followed by a sub-heading
            List<String> p = new ArrayList<>();
            for (String h : path) if (h != null) p.add(h);
            String parent = docId + "#" + (p.size() > 1 ? p.get(1).toLowerCase(Locale.ROOT).replace(' ', '-') : "top");
            StringBuilder cur = new StringBuilder();
            for (String b : blocks) {
                if (cur.length() > 0 && tokens(cur.toString()) + tokens(b) > maxTokens) {
                    out.add(new Chunk(docId + "/" + counter[0]++, parent, p, cur.toString()));
                    cur.setLength(0);
                }
                if (cur.length() > 0) cur.append("\n\n");
                cur.append(b);                                // a table is one block: kept whole even if big
            }
            out.add(new Chunk(docId + "/" + counter[0]++, parent, p, cur.toString()));
            blocks.clear();
        };
        boolean inTable = false;
        for (String line : markdown.split("\n")) {
            int level = 0;
            while (level < line.length() && line.charAt(level) == '#') level++;
            if (level > 0 && level < line.length() && line.charAt(level) == ' ') {
                flush.run();
                path[level] = line.substring(level + 1).strip();
                for (int l = level + 1; l < path.length; l++) path[l] = null;   // deeper headings end here
                continue;
            }
            boolean tableLine = line.startsWith("|");
            if (line.isBlank() || tableLine != inTable) endBlock.run();     // table start/end = block boundary
            inTable = tableLine;
            if (!line.isBlank()) block.append(line).append('\n');
        }
        flush.run();
        return out;
    }

    public static void main(String[] args) {
        String md = """
                # Returns Policy
                ## Refunds
                ### Domestic orders
                Card refunds take 5 business days after the item reaches our warehouse.

                UPI refunds usually arrive within 2 business days.
                ### International orders
                Refunds are paid in INR. The bank may charge a conversion fee.
                | Country | Refund time |
                |---|---|
                | UAE | 7 days |
                | Singapore | 10 days |
                ## Exchanges
                You can exchange an item once. Size exchanges are free. Colour exchanges cost 49 rupees for pickup. Exchanges are not possible for items bought in a sale.

                Pick a new size in the app under Orders, then Exchange.
                """;
        for (Chunk c : chunk("returns-policy", md, 30)) {
            System.out.printf("%s  parent=%s  %d tok (+%d breadcrumb)%n", c.id(), c.parentId(),
                    tokens(c.body()), tokens(String.join(" > ", c.path())));
            for (String line : c.embedText().split("\n")) if (!line.isBlank()) System.out.println("  " + line);
        }
    }
}
```

```output
returns-policy/0  parent=returns-policy#refunds  20 tok (+7 breadcrumb)
  Returns Policy > Refunds > Domestic orders
  Card refunds take 5 business days after the item reaches our warehouse.
  UPI refunds usually arrive within 2 business days.
returns-policy/1  parent=returns-policy#refunds  12 tok (+7 breadcrumb)
  Returns Policy > Refunds > International orders
  Refunds are paid in INR. The bank may charge a conversion fee.
returns-policy/2  parent=returns-policy#refunds  19 tok (+7 breadcrumb)
  Returns Policy > Refunds > International orders
  | Country | Refund time |
  |---|---|
  | UAE | 7 days |
  | Singapore | 10 days |
returns-policy/3  parent=returns-policy#exchanges  27 tok (+4 breadcrumb)
  Returns Policy > Exchanges
  You can exchange an item once. Size exchanges are free. Colour exchanges cost 49 rupees for pickup. Exchanges are not possible for items bought in a sale.
returns-policy/4  parent=returns-policy#exchanges  11 tok (+4 breadcrumb)
  Returns Policy > Exchanges
  Pick a new size in the app under Orders, then Exchange.
```

- Chunk 0 aur 1 alag sub-sections ("Domestic orders", "International orders") se hain, toh alag chunks, chahe dono chhote the. Topic boundary = chunk boundary.
- Table (19 tokens) ek hi chunk mein poora gaya, header row ke saath, apne breadcrumb ke saath. Fixed-size chunker ise "| UAE | 7 days | | Singapore |" ke beech kaat sakta tha, aur "10 days" bina header ke bekaar hota.
- Ek kamzori bhi dikh rahi hai: table ke upar wala sentence ("Refunds are paid in INR...") chunk 1 mein reh gaya, kyunki dono saath 31 tokens hote. Production chunkers table ke saath uske paas ka caption/intro sentence jodte hain, ya table chunk ke breadcrumb mein section title daalte hain (jo yahan hai).
- "Exchanges" section 38 tokens ka tha, toh paragraph boundary pe do chunks (3 aur 4), dono pe same breadcrumb.
- Breadcrumb ke tokens (+4, +7) bhi embed hote hain aur context mein jaate hain: chhota cost, bada fayda.

Har format ka structure alag hai: Markdown/HTML headings, PDF mein font size se guess kiye headings (parser ka kaam), code mein functions/classes, tickets mein messages. **Format-specific chunking + size cap** zyaadatar teams ka default hai.

### Strategy 4: semantic chunking

Jab structure na ho (transcripts, chat logs, lamba plain text), toh **meaning** se boundary dhoondho: har sentence embed karo, aur jahan agla sentence ab tak ke chunk se kam similar ho, wahan topic badla. Neeche aie-04 ka hashing embedder hai (ye sirf shared words dekhta hai, learned model synonyms bhi pakadta; splitting ka logic same hai). Do signals: pichhle sentence se similarity ("adjacent"), aur ab tak ke chunk ke centroid se ("vs-chunk"). Split vs-chunk pe hota hai, threshold 0.25 (is toy pe tune kiya):

```java run
import java.nio.charset.StandardCharsets;
import java.util.*;

public class Main {
    // The hashing embedder from aie-04 (words + character trigrams, signed buckets, L2-normalised).
    // It only sees spelling, so here "similar" means "shares words"; a learned model would also
    // catch synonyms. The splitting logic is the same either way.
    static final Set<String> STOP = Set.of("a", "an", "the", "is", "are", "to", "of", "in", "on", "for", "and",
            "you", "your", "we", "our", "it", "be", "can", "if", "after", "within", "by", "at", "or", "with");

    static double[] embed(String text) {
        int dim = 512;
        double[] v = new double[dim];
        for (String w : text.toLowerCase(Locale.ROOT).split("[^a-z0-9]+")) {
            if (w.isEmpty() || STOP.contains(w)) continue;
            add(v, "w:" + w, 1.0);
            String p = "#" + w + "#";
            for (int i = 0; i + 3 <= p.length(); i++) add(v, "c:" + p.substring(i, i + 3), 0.5);
        }
        double n = Math.sqrt(dot(v, v));
        if (n > 0) for (int i = 0; i < dim; i++) v[i] /= n;
        return v;
    }
    static void add(double[] v, String f, double weight) {
        int h = 0x811c9dc5 ^ 42;
        for (byte b : f.getBytes(StandardCharsets.UTF_8)) { h ^= (b & 0xff); h *= 0x01000193; }
        v[Math.floorMod(h >>> 1, v.length)] += ((h & 1) == 0 ? 1 : -1) * weight;
    }
    static double dot(double[] a, double[] b) { double s = 0; for (int i = 0; i < a.length; i++) s += a[i] * b[i]; return s; }

    public static void main(String[] args) {
        String[] sentences = {
            "Refunds go to the original payment method.",
            "Card refunds reach the original card in 5 business days.",
            "UPI refunds reach the original UPI app in 2 business days.",
            "Refunds for cash on delivery orders reach your bank account.",
            "Delivery partners attempt delivery twice.",
            "After two failed delivery attempts the parcel returns to the warehouse.",
            "Track the parcel and the delivery partner in the app.",
            "Turn on two-factor login to protect your account.",
            "We never ask for your account password or login OTP."};

        double[][] v = new double[sentences.length][];
        for (int i = 0; i < sentences.length; i++) v[i] = embed(sentences[i]);

        // Compare each sentence with (a) the sentence before it and (b) the centroid of the chunk
        // built so far. Split when (b) drops below the threshold: a topic shift.
        double threshold = 0.25;
        List<List<Integer>> chunks = new ArrayList<>();
        chunks.add(new ArrayList<>(List.of(0)));
        double[] centroid = v[0].clone();
        System.out.println("boundary   adjacent  vs-chunk");
        for (int i = 1; i < sentences.length; i++) {
            double[] c = centroid.clone();
            double n = Math.sqrt(dot(c, c));
            for (int k = 0; k < c.length; k++) c[k] /= n;
            double adjacent = dot(v[i - 1], v[i]), vsChunk = dot(c, v[i]);
            boolean split = vsChunk < threshold;
            System.out.printf(Locale.ROOT, "s%d -> s%d   %7.3f  %8.3f%s%n", i - 1, i, adjacent, vsChunk, split ? "   <- split" : "");
            if (split) { chunks.add(new ArrayList<>()); centroid = new double[v[i].length]; }
            chunks.get(chunks.size() - 1).add(i);
            for (int k = 0; k < centroid.length; k++) centroid[k] += v[i][k];
        }
        System.out.println();
        for (int c = 0; c < chunks.size(); c++) {
            System.out.println("chunk " + c + ":");
            for (int i : chunks.get(c)) System.out.println("  s" + i + " " + sentences[i]);
        }
    }
}
```

```output
boundary   adjacent  vs-chunk
s0 -> s1     0.336     0.336
s1 -> s2     0.588     0.555
s2 -> s3     0.245     0.320
s3 -> s4     0.318     0.086   <- split
s4 -> s5     0.432     0.432
s5 -> s6     0.351     0.472
s6 -> s7    -0.057     0.075   <- split
s7 -> s8     0.383     0.383

chunk 0:
  s0 Refunds go to the original payment method.
  s1 Card refunds reach the original card in 5 business days.
  s2 UPI refunds reach the original UPI app in 2 business days.
  s3 Refunds for cash on delivery orders reach your bank account.
chunk 1:
  s4 Delivery partners attempt delivery twice.
  s5 After two failed delivery attempts the parcel returns to the warehouse.
  s6 Track the parcel and the delivery partner in the app.
chunk 2:
  s7 Turn on two-factor login to protect your account.
  s8 We never ask for your account password or login OTP.
```

- Teen topics (refunds, delivery, account security) ke teen chunks bane: s3 → s4 pe vs-chunk 0.086 aur s6 → s7 pe 0.075, dono threshold se neeche.
- Ek trap dekho: **adjacent** similarity s3 → s4 pe 0.318 hai, s2 → s3 ke 0.245 se bhi zyada! Wajah: s3 mein "cash on **delivery**" hai aur s4 "**Delivery** partners..." se shuru hota hai. Sirf adjacent sentence dekhne wala splitter yahan topic shift miss karta aur s2 → s3 pe galat kaat-ta. Chunk ke centroid se compare karna ek sentence ke shor ko average kar deta hai.
- Threshold corpus pe depend karta hai; real implementations aksar "sabse bade X% drops pe kaato" (percentile) use karte hain. Cost: har sentence ka embedding ingestion pe extra, aur chunk sizes unpredictable (min/max cap phir bhi lagao).

### Strategy 5: parent-child (small-to-big)

Chhote chunks **dhoondhne** mein achhe hain (focused embedding), bade chunks **jawab dene** mein (poora context). Parent-child dono le leta hai: **index chhote child chunks karo, par match hone pe unka parent (poora section) model ko do.** Upar wale demo mein `parent=returns-policy#refunds` yahi link hai: "UPI refunds" wala chhota chunk match hua, toh model ko poora "Refunds" section milta hai (domestic + international + table). Variants: sentence-window retrieval (match hue sentence ke aage-peeche ke N sentences), aur ek hi document ke kai children match hon toh parent ek hi baar bhejo (dedupe).

Trade-off: context bada hota hai (tokens, cost), aur parent bahut bada ho toh wapas "mush" wali problem. Parent ka size bhi cap karo.

::: note
**Current as of Dec 2026** (docs/ai-facts.md K6): ek aur idea, **late chunking** (Günther et al., Jina AI, arXiv 2409.04701, Sep 2024): poore lambe text ke tokens pehle ek long-context embedding model se embed karo, aur chunk boundaries "after the transformer model and just before mean pooling" lagao, taaki har chunk ke vector mein poore document ka context ho; extra training nahi chahiye. Iske liye long-context embedding model aur token-level outputs chahiye, jo har API nahi deta.
:::

### Kaunsi strategy kab

| Strategy | Kab | Kamzori |
|---|---|---|
| Fixed + overlap | Unstructured text, jaldi prototype | Sentences/tables katate hain |
| Recursive | Default for plain text | Bahut chhote tukde ho sakte hain (min size lagao) |
| Structure-aware | Markdown, HTML, wiki, docs with headings; tables | Har format ka parser chahiye |
| Semantic | Transcripts, chats, structure-less lamba text | Ingestion pe extra embeddings; unpredictable sizes |
| Parent-child | Jab jawab ke liye surrounding context zaroori ho | Bada context, dedupe logic |

::: interview
"Tumne chunking kaise decide ki?" Strong answer: "Pehle documents dekhe: zyaadatar wiki aur Markdown the, kuch PDFs. Toh structure-aware chunking: headings pe todna, heading path breadcrumb ki tarah chunk ke saath embed karna, tables kabhi nahi kaatna, aur bada section ho toh paragraph/sentence pe recursive split with a size cap. Overlap chhota rakha kyunki boundaries pe sentences nahi katate. Size guess nahi kiya: 3 settings (jaise 256, 512, 1024 tokens) ko apne 100-150 sawaalon ke eval set pe recall@k aur answer quality se compare kiya, aur jawab ke liye surrounding context chahiye tha toh parent-child retrieval jodi. Chunk size framework ka default nahi hai, data ka decision hai."
:::

## Chunk size aur overlap kaise chunein

| | Chhote chunks (~100-300 tokens) | Bade chunks (~800-1500 tokens) |
|---|---|---|
| Embedding | Focused, ek idea: precise match | Kai ideas ka average: dilute |
| Apne aap mein samajh aata hai? | Aksar nahi ("5 days" kis cheez ke?) | Haan |
| Context window | Kam tokens per chunk, zyada chunks fit | Kam chunks fit, har chunk mein shor |
| Index size | Zyada vectors (memory, cost) | Kam vectors |
| Kis sawaal pe achha | Specific facts ("UPI refund kitne din?") | Explanation, "kaise kaam karta hai" |

Teen practical baatein:

1. **Unit check karo: characters ya tokens?** Kai libraries default mein characters ginti hain. "chunk_size 1000" characters mein lagbhag 250 English tokens hai, tokens mein 1000. Galat unit = 4x galat chunks.
2. **Overlap ki keemat**: 500/50 pe 10% extra embedding tokens (neeche envelope demo), aur top-k mein overlapping chunks. Structure-aware chunking pe aksar zero ya bahut chhota overlap.
3. **Measure karo**: 2-3 sizes chuno, apne eval set (real sawaal + sahi chunk/document labels) pe recall@k aur jawab ki quality napo ([aie-15](#/topic/aie-15)), phir decide karo. Har corpus alag hai; kisi blog ka "best size" tumhare data ka best nahi.

::: note
**Current as of Dec 2026** (docs/ai-facts.md K2, K3, K4): framework defaults, source se padhe hue. LangChain `langchain-text-splitters` 1.2.0: `chunk_size=4000`, `chunk_overlap=200`, `length_function=len`, yaani **characters** mein; `RecursiveCharacterTextSplitter` separators `["\n\n", "\n", " ", ""]`. LlamaIndex `SentenceSplitter`: 1024 **tokens**, overlap 200. Spring AI `TokenTextSplitter` (v2.1.0): 800 tokens, **overlap 0**, `minChunkSizeChars` 350. OpenAI file search: default 800 tokens, overlap 400 (size 100–4096, overlap max aadha). Chroma ki ek technical report (3 Jul 2024, apna synthetic benchmark) ne dikhaya ki chunking strategy recall ko "up to 9%" badal sakti hai, recursive splitter "chunk size 200 and no overlap" achha raha, aur 800/400 default "slightly below-average recall" laaya. Ye ek vendor ka benchmark hai: sabak "apne data pe napo" hai, koi universal size nahi.
:::

## Contextual retrieval: chunk ko uska context do

Structure-aware chunking ke baad bhi kai chunks akele adhoore hain. Ek quarterly report ka chunk: "Revenue grew 3% over the previous quarter." Kis company ka? Kaunsa quarter? Embedding aur BM25 dono ke liye ye sentence lagbhag bekaar hai, kyunki "ExampleShop Q2 2026 revenue" wala sawaal isse match hi nahi karega.

**Contextual retrieval** ka idea: ingestion pe har chunk ke liye ek LLM se **50-100 tokens ka chhota context** likhwao jo bataye ki ye chunk poore document mein kahan fit hota hai, aur ise chunk ke aage jod ke **embed karo aur BM25 index bhi karo**. Prompt kuch aisa (stable hissa pehle, chunk aakhir mein):

```text
<document>
{WHOLE_DOCUMENT}
</document>

Here is one chunk from the document above:
<chunk>
{CHUNK}
</chunk>

Write one or two short sentences that situate this chunk within the whole document,
so that the chunk can be found by search. Answer with only those sentences.
```

Model ka output, jaise "From ExampleShop's Q2 2026 quarterly report, section on revenue; compares Q2 with Q1 2026.", chunk ke aage judta hai. Breadcrumb isi ka sasta roop hai (heading path bina LLM ke); contextual retrieval tab kaam aata hai jab headings kaafi nahi.

::: note
**Current as of Dec 2026** (docs/ai-facts.md K5): Anthropic "Contextual Retrieval" (19 Sep 2024): context "usually 50-100 tokens", embedding se pehle aur BM25 indexing se pehle jodo. Reported top-20 retrieval failure rate: Contextual Embeddings se −35% (5.7% → 3.7%), saath mein Contextual BM25 se −49% (5.7% → 2.9%), aur reranking jodke −67% (5.7% → 1.9%). One-time cost "$1.02 per million document tokens" prompt caching ke saath (800-token chunks, 2024 ke ek chhote model ke prices). Ye unke apne datasets ke numbers hain; apne eval pe confirm karo.
:::

### Cost: har chunk pe poora document, aur caching ka jaadu

Har chunk ke prompt mein **poora document** jaata hai. 10 chunks wala document = 10 calls, har ek mein poora document. Bina caching ke cost document size ke square jaisa badhta hai (zyada chunks × har call mein bada document). Par prompt ka shuru hissa (instruction + document) har call mein **same** hai, sirf chunk badalta hai: ye prompt caching ka perfect case hai ([aie-07](#/topic/aie-07)). Pehli call prefix cache mein likhti hai (thoda mehenga), baaki calls cache se padhti hain (bahut sasta). Illustrative prices (chhota model $1/$5 per million tokens, cache write 1.25x, read 0.10x):

```java run
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.*;

public class Main {
    // illustrative prices for a small, cheap model (USD per million tokens), see the note box
    static final BigDecimal IN = new BigDecimal("1.00"), OUT = new BigDecimal("5.00");
    static final BigDecimal WRITE = new BigDecimal("1.25"), READ = new BigDecimal("0.10");   // illustrative cache multipliers
    static final BigDecimal M = BigDecimal.valueOf(1_000_000);

    static final int INSTRUCTION = 60;     // "Here is a document ... situate the chunk ..." (before the document)
    static final int CHUNK = 800, CHUNK_WRAPPER = 30, CONTEXT_OUT = 70;

    static BigDecimal usd(long tokens, BigDecimal price, BigDecimal mult) {
        return price.multiply(mult).multiply(BigDecimal.valueOf(tokens)).divide(M, 10, RoundingMode.HALF_UP);
    }

    // Cost of writing a context for every chunk of one document. The stable prefix is
    // instruction + whole document; only the chunk at the end changes between calls.
    static BigDecimal[] perDocument(int docTokens) {
        int chunks = docTokens / CHUNK;
        long prefix = INSTRUCTION + docTokens, tail = CHUNK + CHUNK_WRAPPER;
        BigDecimal output = usd((long) chunks * CONTEXT_OUT, OUT, BigDecimal.ONE);
        BigDecimal noCache = usd(chunks * (prefix + tail), IN, BigDecimal.ONE).add(output);
        BigDecimal cached = usd(prefix, IN, WRITE)                               // call 1 writes the prefix
                .add(usd((chunks - 1) * prefix, IN, READ))                       // calls 2..n read it
                .add(usd(chunks * tail, IN, BigDecimal.ONE))                     // the chunk part is never cached
                .add(output);
        return new BigDecimal[] {noCache, cached};
    }

    static String money(BigDecimal d, int scale) { return "$" + d.setScale(scale, RoundingMode.HALF_UP).toPlainString(); }

    public static void main(String[] args) {
        System.out.println("doc tokens  chunks  no cache/doc  cached/doc  saving");
        for (int doc : new int[] {800, 2_400, 8_000, 24_000}) {
            BigDecimal[] c = perDocument(doc);
            BigDecimal saving = BigDecimal.ONE.subtract(c[1].divide(c[0], 6, RoundingMode.HALF_UP)).multiply(BigDecimal.valueOf(100));
            System.out.printf("%10d  %6d  %12s  %10s  %5s%%%n", doc, doc / CHUNK, money(c[0], 5), money(c[1], 5),
                    saving.setScale(1, RoundingMode.HALF_UP).toPlainString());
        }

        int docs = 2_000, docTokens = 8_000;                 // a 16M-token knowledge base
        BigDecimal[] one = perDocument(docTokens);
        BigDecimal perMillionDocTokens = BigDecimal.valueOf(1_000_000L / docTokens);
        System.out.println();
        System.out.println("corpus: " + docs + " docs x " + docTokens + " tokens = " + (long) docs * docTokens / 1_000_000 + "M tokens, "
                + docs * (docTokens / CHUNK) + " chunks, " + docs * (docTokens / CHUNK) + " LLM calls");
        System.out.println("one-time cost without caching: " + money(one[0].multiply(BigDecimal.valueOf(docs)), 2)
                + "  (" + money(one[0].multiply(perMillionDocTokens), 2) + " per million document tokens)");
        System.out.println("one-time cost with caching   : " + money(one[1].multiply(BigDecimal.valueOf(docs)), 2)
                + "  (" + money(one[1].multiply(perMillionDocTokens), 2) + " per million document tokens)");
    }
}
```

```output
doc tokens  chunks  no cache/doc  cached/doc  saving
       800       1      $0.00204    $0.00226  -10.5%
      2400       3      $0.01092    $0.00711   34.9%
      8000      10      $0.09240    $0.02913   68.5%
     24000      30      $0.75720    $0.13525   82.1%

corpus: 2000 docs x 8000 tokens = 16M tokens, 20000 chunks, 20000 LLM calls
one-time cost without caching: $184.80  ($11.55 per million document tokens)
one-time cost with caching   : $58.26  ($3.64 per million document tokens)
```

- 8,000-token document, 10 chunks: bina caching $0.0924, caching ke saath $0.0291 (**68.5% kam**). Calculation: write 8,060 × 1.25 + 9 reads × 8,060 × 0.10 + 10 × 830 uncached chunk tokens = 25,629 "input-equivalent" tokens, vs 88,900 bina cache.
- Saving chunks per document ke saath badhti hai (24,000 tokens, 30 chunks: 82.1%), kyunki zyada calls ek hi cached prefix padhti hain.
- **800-token document (1 chunk) pe caching 10.5% mehenga** hai: likha, par kabhi padha nahi. Caching sirf tab jab prefix reuse ho. Aur bahut chhota prefix kai models pe cache hi nahi hota (minimum length).
- Poora 16M-token corpus: $184.80 vs $58.26, yaani ~$3.64 per million document tokens is illustrative price pe. Ye ek baar ka ingestion cost hai; documents badalne pe sirf badle hue documents dobara.
- Order zaroori hai: document pehle, chunk aakhir mein. Ulta kiya (chunk pehle) toh har call ka prefix alag, cache kabhi hit nahi.

Aur ye offline kaam hai, real-time nahi: batch API ([aie-05](#/topic/aie-05)) pe chalao toh discount alag se.

::: note
**Current as of Dec 2026** (docs/ai-facts.md G1, G2, F10): Anthropic cache write 1.25x (5 minute TTL) ya 2x (1 hour), read default 0.1x (kuch naye models pe aur kam); minimum cacheable length model pe depend (512 se 4,096 tokens), usse chhota prompt chupchaap cache nahi hota. Batch APIs (Anthropic, OpenAI, Gemini) 50% off. Ek document ke saare chunk calls ek saath (cache TTL ke andar) bhejo; batch mein caching kaise milti hai, vendor docs mein dekho.
:::

## Har chunk ke saath kya store karein

Chunk sirf text + vector nahi hai. Metadata hi baad mein filter, freshness, citation, debugging aur deletes possible banata hai:

| Field | Kyun |
|---|---|
| `doc_id`, `chunk_index` | Upsert key; doc delete pe saare chunks; parent/siblings dhoondhna |
| `source_uri`, `title`, `heading_path` | Citation, UI mein link, breadcrumb |
| `parent_id` | Parent-child retrieval |
| `doc_version` / `content_hash` | Incremental re-index; "kaunsa version answer mein gaya" |
| `created_at`, `updated_at`, `ingested_at` | Freshness filter, "latest policy" ranking, stale detection |
| `language` | Language filter, sahi analyzer (BM25), multilingual eval |
| `tenant_id`, `acl_groups` / `acl_users` | **Permission filtering** retrieval pe ([aie-10](#/topic/aie-10)) |
| `embedding_model` + version | Model mix rokna, migration ([aie-04](#/topic/aie-04)) |
| `doc_type`, `product`, `region` | Business filters ("sirf India ki policy") |
| `token_count` | Context budget ([aie-07](#/topic/aie-07)) |

Ek chunk record kuch aisa dikhta hai:

```json
{
  "chunk_id": "returns-policy/1",
  "doc_id": "returns-policy",
  "chunk_index": 1,
  "parent_id": "returns-policy#refunds",
  "source_uri": "https://wiki.exampleshop.test/policies/returns",
  "title": "Returns Policy",
  "heading_path": ["Returns Policy", "Refunds", "International orders"],
  "text": "Refunds are paid in INR. The bank may charge a conversion fee.",
  "context": "From ExampleShop's returns policy, section on refunds for international orders.",
  "content_hash": "sha256:6aee7807b61f",
  "doc_version": 7,
  "updated_at": "2026-11-30T10:15:00Z",
  "language": "en",
  "tenant_id": "exampleshop",
  "acl_groups": ["support-agents", "finance"],
  "embedding_model": "embed-v2",
  "token_count": 12
}
```

**ACL ingestion pe capture karo.** Agar chunk ke saath `acl_groups` nahi hai, toh query time pe filter lag hi nahi sakta, aur "LLM ko bol do ki confidential mat batana" security nahi hai ([aie-10](#/topic/aie-10), [aie-17](#/topic/aie-17)). Permission badalne pe (kisi ka access hata) sirf metadata update hota hai, vector same rehta hai, par ye update **fast lane** se jaana chahiye: revoke urgent hai, naya document nahi ([hld-d30](#/topic/hld-d30)).

## Indexing: vector aur keyword index saath-saath

- **Batch embedding**: ek-ek chunk ki call nahi, batches mein (API ka batch input, ya offline batch API). Rate limits tokens per minute mein hain ([aie-05](#/topic/aie-05)), toh client-side token bucket.
- **Upsert, insert nahi**: key `(doc_id, chunk_index)` (ya `chunk_id`). Retry ya re-ingest pe duplicate vectors nahi bante. Embeddings ka cache `hash(model + text)` pe, taaki same text dobara embed na ho.
- **Do indexes**: vector index (ANN, [aie-08](#/topic/aie-08)) meaning ke liye, aur keyword index (BM25 inverted index, [hld-25](#/topic/hld-25)) exact words, IDs, error codes ke liye. Dono same chunk ids aur same metadata (ACL samet) ke saath. Hybrid search [aie-10](#/topic/aie-10) mein.
- **Text vector ke saath store karo** (ya ek chunk store mein, id se): retrieval ke baad prompt mein text jaata hai, vector nahi. Aur debugging ke liye "kaunsa text retrieve hua" dekhna padta hai.
- **Kaunsa text embed hua** woh bhi record karo: breadcrumb + context + chunk, ya sirf chunk. Query time pe model ko kya dikhana hai (chunk + breadcrumb, context nahi bhi) alag decision hai.

## Updates aur deletes: index ko fresh rakhna

Corpus static nahi hai. Policies badalti hain, pages delete hote hain, naye docs aate hain. Har raat poora corpus dobara embed karna mehenga aur slow hai, aur beech mein index aadha naya aadha purana. **Incremental ingestion** ke rules:

1. **Per-document content hash**: hash same = document unchanged, kuch mat karo.
2. **Badla hua document dobara chunk karo**, par sirf badle hue chunks embed karo: embedding cache content hash pe, toh jo paragraph sirf position badal ke aaya woh dobara embed nahi hota.
3. **Stale chunks delete karo**: document 3 chunks se 2 ka hua toh `doc#2` hatana zaroori hai, warna purana paragraph search mein aata rahega ("Express delivery costs 99 rupees", jabki ab woh line hai hi nahi).
4. **Gayab document = saare chunks delete**, aur ye delete har jagah pahunche: vector index, keyword index, chunk store, aur **caches** (retrieval cache, cached answers jo us document ko cite karte the).

Neeche ek indexer do crawls pe: pehle crawl mein 3 documents, doosre mein ek unchanged, ek edited (shuru mein naya paragraph, beech ka paragraph hata), ek naya, aur ek gayab:

```java run
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.*;

public class Main {
    static String hash(String s) {
        try {
            byte[] d = MessageDigest.getInstance("SHA-256").digest(s.getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(d).substring(0, 8);
        } catch (Exception e) { throw new IllegalStateException(e); }
    }
    static List<String> chunk(String text) { return List.of(text.split("\n\n")); }   // one paragraph = one chunk here

    static final Map<String, String> docHashes = new TreeMap<>();      // doc id -> hash of the whole doc
    static final Map<String, Integer> chunkCounts = new TreeMap<>();   // doc id -> number of chunks indexed
    static final Map<String, String> vectorIndex = new TreeMap<>();    // "doc#i" -> chunk hash (stands for the vector)
    static final Map<String, String> keywordIndex = new TreeMap<>();   // "doc#i" -> chunk hash (stands for BM25 postings)
    static final Set<String> embeddingCache = new TreeSet<>();          // chunk hashes we already have vectors for
    static final Map<String, String> answerCache = new TreeMap<>();    // cached answer -> doc it cited
    static int embedCalls = 0;

    static void sync(Map<String, String> crawl) {
        int before = embedCalls;
        int fullReindex = crawl.values().stream().mapToInt(t -> chunk(t).size()).sum();
        for (String id : new TreeSet<>(docHashes.keySet()))
            if (!crawl.containsKey(id)) { deleteChunks(id, 0); docHashes.remove(id); chunkCounts.remove(id); System.out.println("  deleted   " + id); }
        for (var e : crawl.entrySet()) {
            String id = e.getKey(), h = hash(e.getValue());
            if (h.equals(docHashes.get(id))) { System.out.println("  unchanged " + id); continue; }
            String action = docHashes.containsKey(id) ? "updated  " : "added    ";
            List<String> chunks = chunk(e.getValue());
            StringBuilder ops = new StringBuilder();
            for (int i = 0; i < chunks.size(); i++) {
                String ch = hash(chunks.get(i)), key = id + "#" + i;
                if (ch.equals(vectorIndex.get(key))) { ops.append(" keep#").append(i); continue; }
                boolean known = !embeddingCache.add(ch);                        // embed only text we never saw
                if (!known) embedCalls++;
                vectorIndex.put(key, ch);                                       // upsert keyed by (doc id, chunk index)
                keywordIndex.put(key, ch);
                ops.append(known ? " reuse#" : " embed#").append(i);
            }
            int stale = deleteChunks(id, chunks.size());                        // the doc got shorter
            if (stale > 0) ops.append(" drop-stale x").append(stale);
            docHashes.put(id, h);
            chunkCounts.put(id, chunks.size());
            System.out.println("  " + action + " " + id + ":" + ops);
        }
        System.out.println("  embedding calls: " + (embedCalls - before) + " (a full re-index would make " + fullReindex + ")");
    }

    // Remove chunks fromIndex.. of a doc from BOTH indexes and every cached answer that cited the doc.
    static int deleteChunks(String id, int fromIndex) {
        int n = 0;
        for (int i = fromIndex; i < chunkCounts.getOrDefault(id, 0); i++) {
            vectorIndex.remove(id + "#" + i);
            keywordIndex.remove(id + "#" + i);
            n++;
        }
        if (answerCache.values().removeIf(id::equals)) System.out.println("  purged cached answers citing " + id);
        return n;
    }

    public static void main(String[] args) {
        Map<String, String> crawl1 = new TreeMap<>(Map.of(
            "refund-policy", "Refunds take 5 business days.\n\nGift cards cannot be refunded.",
            "shipping-faq", "Standard delivery takes 3-5 days.\n\nExpress delivery costs 99 rupees.\n\nWe ship to 19,000 pincodes.",
            "monsoon-sale", "The monsoon sale runs from 1 to 7 July."));
        System.out.println("crawl 1:");
        sync(crawl1);
        answerCache.put("how much is express delivery?", "shipping-faq");
        answerCache.put("when is the sale?", "monsoon-sale");

        Map<String, String> crawl2 = new TreeMap<>(Map.of(
            "refund-policy", "Refunds take 5 business days.\n\nGift cards cannot be refunded.",
            "shipping-faq", "Orders placed before 2 pm ship the same day.\n\nStandard delivery takes 3-5 days.",
            "warranty", "Electronics carry a 1-year warranty.\n\nKeep the invoice to claim it."));
        System.out.println("crawl 2:");
        sync(crawl2);
        System.out.println("vector index keys : " + vectorIndex.keySet());
        System.out.println("keyword index keys: " + keywordIndex.keySet());
        System.out.println("cached answers    : " + answerCache.keySet());
    }
}
```

```output
crawl 1:
  added     monsoon-sale: embed#0
  added     refund-policy: embed#0 embed#1
  added     shipping-faq: embed#0 embed#1 embed#2
  embedding calls: 6 (a full re-index would make 6)
crawl 2:
  purged cached answers citing monsoon-sale
  deleted   monsoon-sale
  unchanged refund-policy
  purged cached answers citing shipping-faq
  updated   shipping-faq: embed#0 reuse#1 drop-stale x1
  added     warranty: embed#0 embed#1
  embedding calls: 3 (a full re-index would make 6)
vector index keys : [refund-policy#0, refund-policy#1, shipping-faq#0, shipping-faq#1, warranty#0, warranty#1]
keyword index keys: [refund-policy#0, refund-policy#1, shipping-faq#0, shipping-faq#1, warranty#0, warranty#1]
cached answers    : []
```

- `refund-policy` ka hash same: **0 kaam**. Production mein zyaadatar documents zyaadatar din isi line pe hote hain, aur yahi incremental ingestion ka fayda hai.
- `shipping-faq`: naya paragraph position 0 pe aaya, toh `embed#0`. Purana "Standard delivery takes 3-5 days." ab position 1 pe hai: key `shipping-faq#1` pe upsert hua, par content hash embedding cache mein tha, toh `reuse#1` (koi embedding call nahi). Document 3 se 2 chunks ka hua, toh `drop-stale x1`: purana `shipping-faq#2` dono indexes se gaya.
- `monsoon-sale` gayab: dono indexes se uske chunks gaye, aur cached answer "when is the sale?" bhi purge. `shipping-faq` update hone pe "how much is express delivery?" ka cached jawab bhi purge, kyunki woh purane version pe tha.
- Doosre crawl mein **3 embedding calls**, full re-index mein 6. Bade corpus pe ye farak 1% vs 100% ka hota hai.
- Dhyaan do: dono indexes ke keys hamesha same hain. Agar delete sirf vector index pe hota aur keyword index bhool jaate, toh BM25 purana chunk lauta deta.

Python mein yahi indexer (output same, sirf list printing ka format Python wala):

```python run
import hashlib

def h(s: str) -> str:
    return hashlib.sha256(s.encode("utf-8")).hexdigest()[:8]

def chunk(text: str) -> list[str]:
    return text.split("\n\n")                     # one paragraph = one chunk here

doc_hashes, chunk_counts = {}, {}                 # doc id -> doc hash / number of chunks
vector_index, keyword_index = {}, {}              # "doc#i" -> chunk hash
embedding_cache = set()                           # chunk hashes we already have vectors for
answer_cache = {}                                 # cached answer -> doc it cited
embed_calls = 0

def delete_chunks(doc_id: str, from_index: int) -> int:
    n = 0
    for i in range(from_index, chunk_counts.get(doc_id, 0)):
        vector_index.pop(f"{doc_id}#{i}", None)
        keyword_index.pop(f"{doc_id}#{i}", None)
        n += 1
    stale = [q for q, d in answer_cache.items() if d == doc_id]
    for q in stale:
        del answer_cache[q]
    if stale:
        print(f"  purged cached answers citing {doc_id}")
    return n

def sync(crawl: dict[str, str]) -> None:
    global embed_calls
    before = embed_calls
    full = sum(len(chunk(t)) for t in crawl.values())
    for doc_id in sorted(doc_hashes):
        if doc_id not in crawl:
            delete_chunks(doc_id, 0)
            del doc_hashes[doc_id], chunk_counts[doc_id]
            print(f"  deleted   {doc_id}")
    for doc_id in sorted(crawl):
        text = crawl[doc_id]
        if h(text) == doc_hashes.get(doc_id):
            print(f"  unchanged {doc_id}")
            continue
        action = "updated  " if doc_id in doc_hashes else "added    "
        chunks, ops = chunk(text), []
        for i, c in enumerate(chunks):
            ch, key = h(c), f"{doc_id}#{i}"
            if vector_index.get(key) == ch:
                ops.append(f"keep#{i}")
                continue
            known = ch in embedding_cache
            if not known:
                embedding_cache.add(ch)
                embed_calls += 1
            vector_index[key] = keyword_index[key] = ch
            ops.append(("reuse#" if known else "embed#") + str(i))
        stale = delete_chunks(doc_id, len(chunks))
        if stale:
            ops.append(f"drop-stale x{stale}")
        doc_hashes[doc_id], chunk_counts[doc_id] = h(text), len(chunks)
        print(f"  {action} {doc_id}: " + " ".join(ops))
    print(f"  embedding calls: {embed_calls - before} (a full re-index would make {full})")

print("crawl 1:")
sync({"refund-policy": "Refunds take 5 business days.\n\nGift cards cannot be refunded.",
      "shipping-faq": "Standard delivery takes 3-5 days.\n\nExpress delivery costs 99 rupees.\n\nWe ship to 19,000 pincodes.",
      "monsoon-sale": "The monsoon sale runs from 1 to 7 July."})
answer_cache["how much is express delivery?"] = "shipping-faq"
answer_cache["when is the sale?"] = "monsoon-sale"
print("crawl 2:")
sync({"refund-policy": "Refunds take 5 business days.\n\nGift cards cannot be refunded.",
      "shipping-faq": "Orders placed before 2 pm ship the same day.\n\nStandard delivery takes 3-5 days.",
      "warranty": "Electronics carry a 1-year warranty.\n\nKeep the invoice to claim it."})
print("vector index keys :", sorted(vector_index))
print("keyword index keys:", sorted(keyword_index))
print("cached answers    :", sorted(answer_cache))
```

```output
crawl 1:
  added     monsoon-sale: embed#0
  added     refund-policy: embed#0 embed#1
  added     shipping-faq: embed#0 embed#1 embed#2
  embedding calls: 6 (a full re-index would make 6)
crawl 2:
  purged cached answers citing monsoon-sale
  deleted   monsoon-sale
  unchanged refund-policy
  purged cached answers citing shipping-faq
  updated   shipping-faq: embed#0 reuse#1 drop-stale x1
  added     warranty: embed#0 embed#1
  embedding calls: 3 (a full re-index would make 6)
vector index keys : ['refund-policy#0', 'refund-policy#1', 'shipping-faq#0', 'shipping-faq#1', 'warranty#0', 'warranty#1']
keyword index keys: ['refund-policy#0', 'refund-policy#1', 'shipping-faq#0', 'shipping-faq#1', 'warranty#0', 'warranty#1']
cached answers    : []
```

### Deletes: "right to be forgotten" ka matlab har copy

Jab delete legal ya privacy request se aata hai (user ne apna data hatane ko kaha, customer ne contract khatam kiya), toh "index se hata diya" kaafi nahi. Checklist:

- Vector index (aur tombstones ke baad compaction, [aie-08](#/topic/aie-08)), keyword index, chunk/text store.
- Caches: query embeddings, retrieval results, LLM answers ([hld-13](#/topic/hld-13)).
- Derived data: contextual retrieval ke generated contexts, summaries, GraphRAG ke entity graphs ([aie-10](#/topic/aie-10)), eval datasets mein copy kiye chunks.
- Logs aur traces jinmein retrieved text hai ([aie-18](#/topic/aie-18) redaction).
- Backups aur replicas: kitne din mein unse bhi hatega, ye policy mein likho.

Delete ko ek **event** banao (`doc_deleted`, doc id ke saath) jo har store ka consumer idempotently apply kare, aur ek end-to-end test likho: "delete ke baad ye sawaal ye document cite na kare".

### Embedding model badla: sab kuch re-embed

Naya embedding model = naya vector space ([aie-04](#/topic/aie-04)): purane aur naye vectors compare nahi ho sakte. Toh model upgrade = **poora corpus re-embed**, naye column ya naye index mein, backfill job ke saath, aur jab poora ho jaaye tab query path ek saath switch. Isliye chunk text aur metadata apne store mein rakho (vector DB mein hi nahi): re-embedding ke liye source se dobara crawl aur parse na karna pade. Contextual retrieval ke contexts bhi store karo; woh model badalne pe dobara nahi banane padte (jab tak context likhne wala prompt na badle).

::: interview
"RAG index ko fresh kaise rakhoge? Documents roz update aur delete hote hain." Strong answer: "Incremental ingestion. Har document ka content hash store karta hoon; crawl ya webhook pe hash same toh skip. Badla toh dobara parse aur chunk, par embedding cache content hash pe hai, toh sirf naye ya badle chunks embed hote hain. Upsert `(doc_id, chunk_index)` pe, aur document chhota hua toh bache hue purane chunks explicitly delete. Document gayab ho toh `doc_deleted` event har store pe jaata hai: vector index, BM25 index, chunk store, aur caches jo us document ko cite karte hain. ACL changes fast lane se, kyunki revoke urgent hai. Monitoring: ingestion lag (source update se searchable hone tak ka time), aur ek canary test jo delete ke baad check kare ki document answers mein nahi aata."
:::

## Ingestion ko pipeline ki tarah chalao

Ek script jo for-loop mein documents process kare, pehle bade crash pe toot jaati hai. Production ingestion ek **queue + workers** system hai ([hld-18](#/topic/hld-18)):

```mermaid
flowchart LR
    SRC["Connectors and webhooks"] --> Q[["Ingest queue"]]
    Q --> W["Workers: parse, chunk, embed, upsert"]
    W -->|"transient error"| RQ[["Retry with backoff"]]
    RQ --> W
    W -->|"permanent error or too many tries"| DLQ[["Dead-letter queue"]]
    W --> IDX[("Vector and keyword index")]
    DLQ --> OPS["Alert and manual fix"]
```

Rules jo is design ko sahi banate hain:

- **At-least-once delivery** maan ke chalo: same message do baar aa sakta hai. Worker **idempotent** ho: upsert by key, aur ek `version` check taaki purana event naye ko overwrite na kare ([hld-17](#/topic/hld-17)).
- **Transient vs permanent errors**: 429/529/timeouts retry (backoff ke saath, [aie-05](#/topic/aie-05)); "scanned PDF bina text layer", "corrupt file" jaise errors ko retry karne se kuch nahi badlega: seedha dead letter.
- **Max attempts**, phir dead letter. Dead-letter queue pe alert, aur ek "replay" tool.
- **Backpressure**: embedding API ki rate limit poore pipeline ki speed tay karti hai. Workers badhane se 429 badhenge, throughput nahi.

Neeche ek worker fake clock ke saath (sleep nahi): ek rate-limit error jo retry pe theek ho jaata hai, ek scanned PDF jo permanent fail hai, ek vendor jo overloaded hi rehta hai, ek duplicate delivery aur ek late aaya purana event:

```java run
import java.util.*;

public class Main {
    record Msg(long seq, String docId, int version, int attempt, long notBefore) {}
    static class TransientError extends RuntimeException { TransientError(String m) { super(m); } }
    static class PermanentError extends RuntimeException { PermanentError(String m) { super(m); } }

    static final int MAX_ATTEMPTS = 4;
    static long clock = 0, seq = 0;                       // fake clock in seconds: no sleeping, no real time
    static final PriorityQueue<Msg> queue = new PriorityQueue<>(
            Comparator.comparingLong(Msg::notBefore).thenComparingLong(Msg::seq));
    static final Map<String, Integer> indexedVersion = new TreeMap<>();
    static final List<String> deadLetters = new ArrayList<>();
    static int embedCalls = 0;

    // Fake parse + embed step with scripted failures (no network).
    static int parseAndEmbed(Msg m) {
        if (m.docId().equals("scan-017.pdf")) throw new PermanentError("no text layer, needs OCR");
        if (m.docId().equals("faq") && m.attempt() == 1) throw new TransientError("429 rate_limit_error");
        if (m.docId().equals("big-manual")) throw new TransientError("529 overloaded_error");
        embedCalls++;
        return m.docId().length() % 4 + 2;                // number of chunks, deterministic
    }

    static void publish(String docId, int version) { queue.add(new Msg(seq++, docId, version, 1, clock)); }

    static void handle(Msg m) {
        String tag = String.format("t=%3ds %-13s v%d try %d: ", m.notBefore(), m.docId(), m.version(), m.attempt());
        int have = indexedVersion.getOrDefault(m.docId(), 0);
        if (m.version() <= have) {                         // idempotency: redelivery or an older event
            System.out.println(tag + (m.version() == have ? "already indexed, ack" : "older than v" + have + ", ack"));
            return;
        }
        try {
            int chunks = parseAndEmbed(m);
            indexedVersion.put(m.docId(), m.version());    // upsert chunks keyed by (doc id, chunk index), then record version
            System.out.println(tag + "indexed " + chunks + " chunks");
        } catch (PermanentError e) {
            deadLetters.add(m.docId() + " (" + e.getMessage() + ")");
            System.out.println(tag + "permanent: " + e.getMessage() + " -> dead letter");
        } catch (TransientError e) {
            if (m.attempt() == MAX_ATTEMPTS) {
                deadLetters.add(m.docId() + " (gave up after " + MAX_ATTEMPTS + " tries: " + e.getMessage() + ")");
                System.out.println(tag + e.getMessage() + " -> dead letter");
                return;
            }
            long delay = 1L << m.attempt();               // 2, 4, 8 s; real code adds jitter (aie-05)
            queue.add(new Msg(seq++, m.docId(), m.version(), m.attempt() + 1, clock + delay));
            System.out.println(tag + e.getMessage() + " -> retry in " + delay + "s");
        }
    }

    public static void main(String[] args) {
        publish("refund-policy", 7);
        publish("faq", 3);
        publish("scan-017.pdf", 1);
        publish("refund-policy", 7);                       // at-least-once queue: the same event twice
        publish("big-manual", 2);
        publish("refund-policy", 6);                       // an older event that arrived late
        while (!queue.isEmpty()) {
            Msg m = queue.poll();
            clock = Math.max(clock, m.notBefore());
            handle(m);
        }
        System.out.println("indexed versions: " + indexedVersion);
        System.out.println("embed calls: " + embedCalls + ", dead letters: " + deadLetters);
    }
}
```

```output
t=  0s refund-policy v7 try 1: indexed 3 chunks
t=  0s faq           v3 try 1: 429 rate_limit_error -> retry in 2s
t=  0s scan-017.pdf  v1 try 1: permanent: no text layer, needs OCR -> dead letter
t=  0s refund-policy v7 try 1: already indexed, ack
t=  0s big-manual    v2 try 1: 529 overloaded_error -> retry in 2s
t=  0s refund-policy v6 try 1: older than v7, ack
t=  2s faq           v3 try 2: indexed 5 chunks
t=  2s big-manual    v2 try 2: 529 overloaded_error -> retry in 4s
t=  6s big-manual    v2 try 3: 529 overloaded_error -> retry in 8s
t= 14s big-manual    v2 try 4: 529 overloaded_error -> dead letter
indexed versions: {faq=3, refund-policy=7}
embed calls: 2, dead letters: [scan-017.pdf (no text layer, needs OCR), big-manual (gave up after 4 tries: 529 overloaded_error)]
```

- `faq` pehli try pe 429, 2 s baad dobara, index. `big-manual` 2, 4, 8 s ke backoff ke baad bhi fail, toh 4 tries pe dead letter: ek "atka hua" document poori queue ko block nahi karta.
- `scan-017.pdf` pe retry nahi hua: "needs OCR" ka ilaaj retry nahi, OCR hai. Permanent error ko retry karna sirf paisa aur time khaata hai.
- `refund-policy v7` do baar aaya: doosri baar "already indexed, ack". `v6` baad mein aaya (queue ne order ki guarantee nahi di): "older than v7", ignore. Bina version check ke purana version naye ko overwrite kar deta, aur bot purani policy batata.
- Sirf 2 embed calls hui: duplicate aur stale events ne paisa nahi khaya.
- Asli system mein "version check, phir upsert" ek **atomic conditional write** hona chahiye (`UPDATE ... WHERE version < :new`), warna do workers race kar sakte hain.

### Back-of-envelope: kitna paisa, kitna time

Interview mein "5 lakh documents ingest karne hain, estimate do" aam sawaal hai ([hld-07](#/topic/hld-07) style). Saare inputs illustrative:

```java run
import java.util.*;

public class Main {
    static String f(double x) { return String.format(Locale.ROOT, "%,.2f", x); }

    public static void main(String[] args) {
        // Inputs: all illustrative (see the note box for real prices and limits)
        long docs = 500_000;                 // an internal wiki + PDFs
        int docTokens = 2_000, chunk = 500, overlap = 50;
        double embedPricePerMTok = 0.02;      // embedding model, USD per million tokens
        double embedTokensPerMin = 5_000_000; // rate limit on the embedding API
        int dims = 1024, bytesPerFloat = 4, hnswM = 16;
        double llmIn = 1.00, llmOut = 5.00, write = 1.25, read = 0.10;   // small model for contextual retrieval
        double dailyChurn = 0.01;             // share of docs edited per day

        int stride = chunk - overlap;
        int chunksPerDoc = (int) Math.ceil((double) (docTokens - overlap) / stride);
        long embeddedPerDoc = docTokens + (long) (chunksPerDoc - 1) * overlap;   // overlap is embedded twice
        long chunks = docs * chunksPerDoc;
        double embedTokens = (double) docs * embeddedPerDoc;
        System.out.println("chunks per doc: " + chunksPerDoc + ", total chunks: " + f(chunks).replace(".00", ""));
        System.out.println("tokens embedded: " + f(embedTokens / 1e9) + " B (overlap adds " + f(100.0 * (embeddedPerDoc - docTokens) / docTokens) + "%)");
        System.out.println("embedding cost, full corpus: $" + f(embedTokens / 1e6 * embedPricePerMTok));
        System.out.println("embedding time at the rate limit: " + f(embedTokens / embedTokensPerMin / 60) + " h");

        double prefix = 60 + docTokens, tail = chunk + 30, out = 70;           // one call per chunk, doc cached
        double perDoc = (prefix * write + (chunksPerDoc - 1) * prefix * read + chunksPerDoc * tail) / 1e6 * llmIn
                + chunksPerDoc * out / 1e6 * llmOut;
        System.out.println("contextual retrieval (cached), full corpus: $" + f(perDoc * docs));

        double vectorsGb = chunks * (double) dims * bytesPerFloat / 1e9;
        double graphGb = chunks * hnswM * 8.0 / 1e9;
        double textGb = chunks * chunk * 4.0 / 1e9;                            // ~4 bytes of text per token
        System.out.println("storage: vectors " + f(vectorsGb) + " GB + HNSW links ~" + f(graphGb) + " GB + chunk text ~" + f(textGb) + " GB");

        long changed = Math.round(docs * dailyChurn);
        System.out.println("daily incremental run: " + changed + " docs, embedding $" + f(changed * embeddedPerDoc / 1e6 * embedPricePerMTok)
                + ", contextual $" + f(changed * perDoc));
    }
}
```

```output
chunks per doc: 5, total chunks: 2,500,000
tokens embedded: 1.10 B (overlap adds 10.00%)
embedding cost, full corpus: $22.00
embedding time at the rate limit: 3.67 h
contextual retrieval (cached), full corpus: $3,899.50
storage: vectors 10.24 GB + HNSW links ~0.32 GB + chunk text ~5.00 GB
daily incremental run: 5000 docs, embedding $0.22, contextual $39.00
```

- 5 lakh docs × 2,000 tokens, 500-token chunks with 50 overlap: har doc ke 5 chunks, **25 lakh chunks**. Overlap ki wajah se 1.10 B tokens embed hote hain (10% extra).
- Embedding sirf **$22** aur rate limit pe ~3.7 ghante: embedding sasta hai, time aur rate limit asli constraint hain.
- Contextual retrieval (cached) **$3,899.50**: embedding se ~177 guna. Ingestion ka bada cost LLM step hai. Isliye pehle chhote sample pe eval se dikhao ki fayda hai, phir poore corpus pe chalao.
- Storage: float32 vectors 10.24 GB (25 lakh × 1,024 × 4 bytes), HNSW links ~0.32 GB, chunk text ~5 GB. Ek bade machine ki RAM mein aa jaata hai; int8 quantisation se vectors ~4x chhote ([aie-04](#/topic/aie-04), [aie-08](#/topic/aie-08)).
- Roz 1% docs badalte hain toh daily incremental run: embedding $0.22, contextual $39. Incremental ingestion ka fayda paisa se zyada **freshness** hai: minutes mein update.

## Failure modes: ingestion ki galtiyan jawab mein kaise dikhti hain

| Failure | Jawab mein kaisa dikhta hai | Fix |
|---|---|---|
| Table beech se kata, header gaya | "Singapore ke liye 10" bina unit ke, ya galat column ka number | Tables poore chunk mein, header har row/chunk ke saath |
| Heading ka context gaya | "5 din" sahi, par galat cheez ke (international vs domestic) | Breadcrumb, contextual retrieval |
| Near-duplicates (v3, v4, copies) | Top-5 mein same paragraph 3 baar; doosra zaroori chunk bahar | Dedupe (hash + near-dup), latest version ko prefer |
| Stale version index mein | Purani price ya policy confidently, sahi citation ke saath | Incremental sync, stale chunk delete, `updated_at` ranking |
| Mixed languages | Hindi/Hinglish sawaal pe English docs nahi milte, ya ulta | Multilingual embedding model, language metadata, us language ka eval ([aie-04](#/topic/aie-04)) |
| Boilerplate har chunk mein | Har query pe random chunks match (sab mein "ExampleShop Internal") | Boilerplate removal, main-content extraction |
| Scanned PDF khaali | "Mujhe is baare mein jaankari nahi" jabki document hai | Min-text check, OCR, dead letter + alert |
| Silent truncation | Lambe chunk ka aakhri hissa kabhi match nahi | Token count pe chunk cap, oversize log ([aie-04](#/topic/aie-04)) |
| ACL metadata missing | Ya toh sab ko sab dikhta (leak) ya filter kuch nahi lautaata | ACL ingestion pe, missing ACL = index mat karo (fail closed) |

Debug ka pehla kadam hamesha: **galat jawab ke liye retrieve hue chunks khol ke padho.** Aksar wahin dikh jaata hai ki chunk kata hua, purana ya boilerplate se bhara hai. Ye "retrieval problem hai ya generation problem" wala sawaal [aie-10](#/topic/aie-10) mein detail mein aata hai. Aur ek galat-ingested ya jaan-boojh ke daala gaya document (corpus poisoning) bhi jawab bigaad sakta hai: ingestion ke sources pe trust boundary [aie-17](#/topic/aie-17) mein.

::: interview
"Hamara RAG bot PDFs ke tables se related sawaalon pe galat jawab deta hai, baaki theek. Kahan dekhoge?" Strong answer: "Pehle us sawaal ke retrieve hue chunks padhunga. Shak parsing pe hai: PDF extractors tables ko row-by-row text bana dete hain bina header ke, ya do-column layout mila dete hain, aur fixed-size chunker table ko beech se kaat deta hai. Toh check karunga ki parser table structure (Markdown/HTML table) deta hai ya nahi; zaroorat ho toh layout-aware parser ya OCR. Chunker mein rule: table kabhi split nahi, aur bada table ho toh har chunk mein header row repeat. Table ke saath caption ya section breadcrumb. Phir table-wale sawaalon ka ek eval slice banake before/after recall aur answer accuracy napunga, taaki fix ka asar number mein dikhe."
:::

## Interview traps: "kya hoga?"

Pehle khud socho, phir answer.

### Trap 1: chunk_size 1000, par kis unit mein?

Team ne ek splitter mein `chunk_size=1000` rakha, "1000 tokens ke chunks" samajh ke. Retrieval mein chunks bahut chhote aur adhoore lag rahe hain. Kyun?

**Answer**: Kai libraries default mein **characters** ginti hain (length function = string length). 1000 characters ≈ 250 English tokens. Splitter ka length function check karo, ya token-based splitter use karo jo embedding model ka tokenizer use kare. Aur default kabhi blindly mat lo: size eval se tay karo.

### Trap 2: zyada overlap, zyada safe?

"Context na kate" isliye overlap 50% kar diya. Kya hoga?

**Answer**: Har token lagbhag do baar embed hoga (cost aur index size ~2x), aur top-k mein do overlapping chunks aayenge jo same baat bolte hain, toh asli diversity kam hogi. Overlap fixed-size chunking ki boundary problem ka ilaaj hai; recursive/structure-aware chunking mein boundaries already natural hain. Chhota overlap ya zero, aur eval se check.

### Trap 3: document chhota hua, purana chunk zinda

Shipping FAQ ke 5 chunks the, edit ke baad 3. Indexer ne chunks 0-2 upsert kiye. Bot ab bhi purani express delivery price bata raha hai. Kyun?

**Answer**: Chunks 3 aur 4 index mein reh gaye: upsert sirf naye keys likhta hai, purane hataata nahi. Re-index pe "is document ke saare chunks jo naye set mein nahi hain" delete karo (dono indexes se), aur cached answers jo is document ko cite karte the purge karo.

### Trap 4: header-footer har chunk mein

PDF policies ingest kiye bina cleaning. Har query pe kuch random chunks top-5 mein aate hain. Kya ho raha hai?

**Answer**: Har page ka header/footer ("ExampleShop | Internal", "Page 3 of 40") har chunk mein hai, toh sab chunks ka ek common hissa hai aur embeddings ek doosre ke paas aa gaye; BM25 mein bhi "ExampleShop" har jagah. Page boundaries pe footer sentences ke beech bhi ghusa. Fix: boilerplate removal (lines jo zyaadatar pages pe repeat hon), reflow, aur cleaning ke baad hash/dedupe.

### Trap 5: har raat poora re-index

"Simple rakhne ke liye" har raat saare 20 lakh documents dobara embed hote hain. Problem?

**Answer**: Cost (har raat poora embedding + contextual step), rate limits ki wajah se job ghanton chalti hai, beech mein index aadha naya aadha purana, aur din mein hue updates agle din tak nahi dikhte. Content hash se incremental ingestion: sirf badle hue documents, sirf badle hue chunks; full re-embed sirf embedding model badalne pe, parallel index mein backfill karke.

### Trap 6: scanned PDF "indexed"

Ingestion dashboard green hai, par kuch contracts ke baare mein bot hamesha "pata nahi" bolta hai. Kahan dekhoge?

**Answer**: Shayad ye scanned PDFs hain jinka text layer nahi: parser ne khaali text diya aur document 0 chunks ke saath "successfully" index hua. Pipeline mein check lagao: nikle hue text ki length / chunks count bahut kam ho toh error, OCR route ya dead letter + alert. "Success" ka matlab "searchable content bana" hona chahiye, "exception nahi aaya" nahi.

### Trap 7: ACL baad mein jod denge

"Pehle sab documents ingest kar lo, permissions baad mein jod denge." Kya galat hai?

**Answer**: Permission filter query time pe chunk ke metadata pe lagta hai. Agar ingestion ne ACL capture nahi kiya, toh ya toh har user ko sab dikhega (leak), ya poora corpus dobara ingest karna padega. ACL pehle din se chunk ke saath, aur jis document ka ACL na mile use index hi mat karo (fail closed). Prompt mein "confidential mat batana" security nahi hai.

### Trap 8: contextual retrieval, chunk pehle

Contextual retrieval ke prompt mein chunk pehle rakha, phir poora document, phir instruction. Bill ummeed se 3x aaya. Kyun?

**Answer**: Prompt caching prefix pe kaam karta hai. Chunk pehle hai toh har call ka prefix alag, cache kabhi hit nahi, aur har call poora document full price pe padhti hai. Stable hissa (instruction + document) pehle, badalne wala chunk aakhir mein. Aur ek document ke saare chunks cache TTL ke andar process karo.

## Quick recap

- RAG = retrieve → augment → generate: private, fresh aur permissioned data ke liye, citations ke saath. Knowledge ke liye RAG, behaviour/style ke liye fine-tuning; long context chhote, stable corpus ke liye.
- Do pipelines: offline ingestion (throughput, cost) aur online query (latency, relevance; [aie-10](#/topic/aie-10)). Quality ka bada hissa ingestion mein tay hota hai.
- Stages: load (content + metadata + permissions + change signals) → parse (sabse bada bottleneck: PDFs, tables, scans, HTML boilerplate) → clean (boilerplate, normalise, reflow, hash dedupe) → chunk → enrich → embed → index.
- Chunking: fixed + overlap (simple, boundaries katati hain), recursive (paragraph → sentence → word), structure-aware (headings, breadcrumbs, tables poore), semantic (similarity drop, centroid se compare), parent-child (chhota index karo, parent do).
- Size: chhota = focused par adhoora, bada = context par dilute. Unit check (chars vs tokens), overlap chhota, eval se decide; defaults universal nahi.
- Contextual retrieval: LLM se 50-100 token ka chunk context, embed + BM25 dono se pehle. Cost = har chunk pe poora document: document pehle, chunk aakhir, prompt caching; 1-chunk docs pe caching nuksaan.
- Metadata: doc_id, chunk_index, source, heading path, parent, version/hash, timestamps, language, tenant + ACL, embedding model. ACL ingestion pe, fail closed.
- Indexing: batch embed, upsert by (doc_id, chunk_index), embedding cache by content hash, vector + keyword index same ids, text saath mein.
- Updates/deletes: per-doc hash, sirf badle chunks embed, stale chunks delete, deletes har store aur cache tak (event + idempotent consumers), model change = full re-embed in parallel.
- Pipeline: queue + idempotent workers (version check, atomic), transient retry with backoff, permanent → dead letter, backpressure = rate limit. Embedding sasta, LLM enrichment mehenga.

::: card
@q RAG kya hai, aur ye kaunsi problems solve karta hai?
@a RAG = sawaal aane pe apne documents se relevant chunks retrieve karo, prompt mein daalo, aur model se unhi ke basis pe jawab likhwao, sources ke saath. Ye teen cheezein deta hai jo model ke weights mein nahi: private data, fresh data, aur per-user access control. Hallucination bhi kam hoti hai kyunki model ko "yaad" karne ki jagah diya hua text padhna hai, aur citations se user verify kar sakta hai.
:::

::: card
@q RAG, fine-tuning aur "sab long context mein daal do" mein kab kya chunoge?
@a Knowledge (facts, policies, docs jo badalte hain, citations aur ACL ke saath) ke liye RAG. Behaviour (style, format, ek narrow task ka lehja) ke liye fine-tuning; usse facts reliably yaad nahi hote aur update/delete mushkil hai. Long context tab jab corpus chhota aur stable ho, ya ek document poora padhna ho; bade corpus pe cost, latency aur lost-in-the-middle/context rot.
:::

::: card
@q RAG ingestion pipeline ke stages kya hain?
@a Load (content, metadata, permissions, change signals) → parse (structured text: headings, tables, reading order) → clean (boilerplate, whitespace, reflow, exact-duplicate hash) → chunk → enrich metadata (doc id, heading path, ACL, version) → embed (batch) → index (vector + keyword, text ke saath). Ye offline, async pipeline hai; query pipeline alag hai.
:::

::: card
@q RAG mein parsing ko quality ka bottleneck kyun kehte hain?
@a PDF text nahi, positioned glyphs hai: columns mix hote hain, headers/footers aur page numbers text mein ghuste hain, hyphenation shabd todta hai. Tables header ke bina rows ban jaate hain, scanned pages mein text hi nahi (OCR chahiye), HTML mein nav/footer har page pe. Jo parse galat hua woh chunking, embedding aur retrieval mein theek nahi hota, isliye parser ko apne documents ke sample pe compare karo.
:::

::: card
@q Boilerplate kaise pakdoge aur cleaning ke baad hash kyun?
@a Jo line kisi source ke zyaadatar pages pe repeat ho (digits mask karke, taaki "Page 2 of 3" bhi pakda jaaye) woh header/footer/nav hai, hata do. Phir whitespace normalise, hyphenated breaks jodo, lines reflow karo. Content hash cleaning ke baad lo: same policy PDF aur website dono pe ho toh cleaned text same hoga aur ek hi baar index hoga; raw text ka hash nav bar ki wajah se alag aata.
:::

::: card
@q Chunking kyun karte hain, poora document ek vector kyun nahi?
@a Lamba text ek vector mein average ho jaata hai aur specific sawaal se match nahi karta, aur embedding model ki input limit pe truncate bhi ho sakta hai. Prompt mein poora document daalna mehenga hai aur model ka dhyaan bhatakta hai. Chhote chunks precise citations dete hain. Par chunk itna bada ho ki apne aap mein samajh aaye.
:::

::: card
@q Fixed-size aur recursive chunking mein farak?
@a Fixed-size har N tokens pe kaat-ta hai, overlap ke saath taaki boundary ka text ek chunk mein poora aaye; simple, par sentences aur tables beech se katate hain. Recursive separators ki list (paragraph → sentence → word) use karta hai: bada piece agle separator se todta hai aur chhote pieces ko limit tak jodta hai, toh chunks natural boundaries pe khatam hote hain. Recursive mein bahut chhote chunks ban sakte hain, min size lagao.
:::

::: card
@q Structure-aware chunking aur breadcrumbs kya hain?
@a Document ke structure (Markdown/HTML headings, PDF ke detected headings) pe todna, har chunk ke saath uska heading path ("Returns Policy > Refunds > Domestic orders") rakhna aur use embedding text mein bhi jodna. Tables kabhi beech se nahi kaate jaate, bada section paragraphs pe toot-ta hai. Breadcrumb chhote chunk ko context deta hai aur citation/UI mein kaam aata hai.
:::

::: card
@q Semantic chunking kaise kaam karta hai aur uska trap kya hai?
@a Har sentence embed karo, aur jahan naya sentence ab tak ke chunk se kam similar ho (threshold ya sabse bade drops), wahan topic shift maan ke split karo. Trap: sirf pichhle sentence se compare karoge toh ek shared word (jaise "cash on delivery" aur "Delivery partners") shift chhupa deta hai; chunk ke centroid se compare karna shor average karta hai. Cost: ingestion pe har sentence ka embedding, aur sizes unpredictable, toh min/max cap.
:::

::: card
@q Parent-child (small-to-big) retrieval kya hai?
@a Chhote child chunks index karo kyunki unka embedding focused hai aur match precise, par match hone pe model ko unka parent (poora section) do kyunki jawab ke liye context chahiye. Variant: sentence-window (match ke aage-peeche N sentences). Ek parent ke kai children match hon toh parent ek baar bhejo, aur parent ka size bhi cap karo, warna context bada aur mehenga.
:::

::: card
@q Chunk size aur overlap kaise tay karoge?
@a Trade-off: chhote chunks focused par adhoore, bade chunks context wale par dilute aur kam fit hote hain. Pehle unit check (kai libraries characters ginti hain), phir 2-3 sizes apne eval set pe recall@k aur answer quality se compare. Overlap fixed-size ke liye chhota (10-15%), structure-aware pe aksar zero; zyada overlap cost aur duplicate results laata hai. Framework ka default data ka decision nahi hai.
:::

::: card
@q Contextual retrieval kya hai?
@a Ingestion pe har chunk ke liye LLM se 50-100 tokens ka context likhwana jo bataye chunk poore document mein kahan fit hota hai (kis company, kaunsa section, kaunsa period), aur use chunk ke aage jod ke embed aur BM25 index dono karna. "Revenue grew 3%" jaisa akela chunk tab "ExampleShop Q2 2026 revenue" se match hota hai. Ek reported result mein retrieval failures kaafi kam hue, reranking ke saath aur bhi.
:::

::: card
@q Contextual retrieval mehenga kyun hai aur sasta kaise banate ho?
@a Har chunk ki call mein poora document jaata hai, toh document ke chunks jitni baar document padha jaata hai: cost document size ke saath square jaisa badhta hai. Prompt ka shuru (instruction + document) har call mein same hai, toh prompt caching: pehli call likhti hai, baaki sasta padhti hain. Document pehle, chunk aakhir; ek document ke saare chunks TTL ke andar; offline hai toh batch API. 1-chunk documents pe caching fayda nahi deta.
:::

::: card
@q Har chunk ke saath kaunsa metadata store karoge?
@a doc_id aur chunk_index (upsert key, deletes), source URI, title, heading path, parent id, version/content hash, created/updated/ingested timestamps, language, tenant id aur ACL groups/users, embedding model + version, token count, business fields (product, region). ACL ingestion pe hi chahiye taaki retrieval filter kar sake; missing ACL pe document index mat karo.
:::

::: card
@q RAG ka index vector aur keyword dono kyun rakhta hai?
@a Vector index meaning pakadta hai (paraphrase, synonyms), keyword (BM25) index exact words, IDs, error codes, product names aur rare terms. Dono same chunk ids aur same metadata (ACL samet) ke saath bante hain, taaki query time pe dono ke results fuse aur filter ho sakein. Text bhi saath store hota hai kyunki prompt mein text jaata hai, vector nahi.
:::

::: card
@q Incremental ingestion kaise design karoge?
@a Har document ka content hash; same toh skip. Badla toh dobara chunk, par embedding cache content hash pe, toh sirf naye/badle chunks embed. Upsert `(doc_id, chunk_index)` pe, aur document chhota hua toh bache hue purane chunks delete. Gayab document ke saare chunks dono indexes, chunk store aur caches se hatao. ACL changes fast lane se.
:::

::: card
@q "Right to be forgotten" wala delete RAG system mein kahan-kahan pahunchna chahiye?
@a Vector index (tombstone ke baad compaction), keyword index, chunk/text store, caches (query embeddings, retrieval results, LLM answers), derived data (contextual retrieval contexts, summaries, entity graphs, eval sets), logs/traces jinmein text hai, aur backups/replicas policy ke hisaab se. Delete ko event banao jo har store idempotently apply kare, aur end-to-end test rakho ki document ab cite na ho.
:::

::: card
@q Ingestion workers ko idempotent kaise banaoge aur errors ko kaise handle karoge?
@a Queue at-least-once hai, toh upsert by key aur version check (atomic conditional write) taaki duplicate ya late purana event naye ko overwrite na kare. Transient errors (429, 529, timeouts) backoff ke saath retry, max attempts ke baad dead letter; permanent errors (scanned PDF bina text, corrupt file) seedha dead letter. DLQ pe alert aur replay tool. Throughput embedding API ki rate limit se bandha hai.
:::

::: card
@q 5 lakh documents ke ingestion ka back-of-envelope kaise karoge?
@a Docs × avg tokens = corpus tokens; chunk size aur overlap se chunks per doc aur embedded tokens (overlap extra). Embedding cost = tokens × price, time = tokens / rate limit. Storage = chunks × dims × bytes (+ index links + text). Contextual retrieval ho toh per-chunk LLM calls cached prefix ke saath. Aam nateeja: embedding sasta, rate limit time decide karti hai, aur LLM enrichment ingestion ka sabse bada cost hai.
:::

::: quiz
@q Ek company chahti hai ki uska bot internal policies se jawab de; policies har hafte badalti hain aur har jawab ke saath source chahiye. Sabse sahi approach?
@options
- Policies pe model ko fine-tune karo, har hafte dobara
- Sirf system prompt mein likh do "latest policy follow karo"
- RAG: policies ko chunk aur index karo, query pe relevant chunks retrieve karke citations ke saath jawab
- Model ka bada version le lo, usse sab pata hoga
@answer 3
@explain Badalte facts aur citations RAG ka case hai: re-index minutes mein, chunk id se citation. Fine-tuning har hafte mehenga hai, facts reliably yaad nahi rakhta aur source nahi de sakta. System prompt mein instruction se data nahi aata, aur bade model ko bhi tumhari private policies nahi pata.
:::

::: quiz
@q PDF se nikle har chunk mein "ExampleShop | Internal" aur "Page N of 40" hai. Retrieval pe iska sabse likely asar?
@options
- Chunks ek-doosre jaise dikhne lagte hain aur footer sentences ke beech ghus jaata hai, toh irrelevant chunks top-k mein aate hain
- Sirf storage thoda badhega
- Koi asar nahi, embedding model boilerplate ignore karta hai
- BM25 un lines ko automatically stop words maan leta hai
@answer 1
@explain Repeat hone wala text har chunk ke embedding ko ek common direction mein kheenchta hai, aur page break pe footer sentence tod deta hai; isliye cleaning mein boilerplate removal aur reflow. Model ko pata nahi ki kaunsa text boilerplate hai, BM25 bhi apne aap nahi hataata, aur asar storage se kahin zyada quality pe hai.
:::

::: quiz
@q Fixed-size chunker (overlap ke saath) aur recursive chunker mein recursive ka main fayda kya hai?
@options
- Recursive hamesha same size ke chunks deta hai
- Recursive ko embedding model ki zaroorat nahi
- Recursive chunks kabhi chhote nahi hote
- Recursive paragraph, phir sentence, phir word pe todta hai, toh chunks natural boundaries pe khatam hote hain
@answer 4
@explain Recursive splitter separators ki list mote se baarik use karta hai aur pieces ko limit tak jodta hai, toh sentences beech se nahi katate. Sizes variable hote hain (fixed-size hi uniform hai), bahut chhote chunks ban sakte hain (min size chahiye), aur embedding dono ke baad hi hota hai.
:::

::: quiz
@q Ek splitter mein `chunk_size=1000` set kiya, par length function string length hai. English text pe chunk lagbhag kitne tokens ka hoga?
@options
- Lagbhag 1000 tokens
- Lagbhag 250 tokens
- Lagbhag 4000 tokens
- Exactly 1000 words
@answer 2
@explain String length characters ginti hai, aur English prose mein ek token lagbhag 4 characters, toh 1000 characters ≈ 250 tokens. 4000 tab hota jab ulta (tokens × 4) hota. Words bhi tokens se kam hote hain par characters se kaafi zyada. Isliye splitter ki unit hamesha check karo.
:::

::: quiz
@q Markdown docs ke liye structure-aware chunker table ko kaise treat karna chahiye?
@options
- Table ko fixed 50-token windows mein kaato
- Har row ko alag chunk bana do taaki chunks chhote rahein
- Tables hata do, LLM unhe padh nahi sakta
- Table ko poora ek chunk mein rakho (bada ho toh har tukde mein header row repeat), heading breadcrumb ke saath
@answer 4
@explain Header ke bina row ("Singapore | 10 days") ka matlab adhoora hai, aur beech se kata table galat number deta hai. Tables poore rakho ya header repeat karo, breadcrumb ke saath. LLMs Markdown tables achhe se padhte hain, aur fixed windows ya per-row chunks wahi header-loss problem laate hain.
:::

::: quiz
@q Contextual retrieval ke prompt ka sahi layout kya hai, prompt caching ko dhyaan mein rakh ke?
@options
- Instruction aur poora document pehle (stable prefix), chunk aakhir mein
- Chunk pehle, phir poora document, phir instruction
- Har call mein document ka alag random tukda
- Sirf chunk bhejo, document nahi
@answer 1
@explain Caching prefix pe hit hota hai: instruction + document har chunk ki call mein same hai, toh pehle rakho, aur sirf chunk (jo badalta hai) aakhir mein. Chunk pehle rakhne se har prefix alag aur cache miss. Document na bhejo toh model ko context hi nahi pata, jo is technique ka poora point hai.
:::

::: quiz
@q Ek document edit ke baad 5 chunks se 3 chunks ka ho gaya. Indexer ne chunks 0, 1, 2 upsert kiye. Aur kya karna zaroori hai?
@options
- Kuch nahi, upsert purane chunks bhi hata deta hai
- Poora index rebuild karo
- Chunks 3 aur 4 ko vector aur keyword dono indexes se delete karo, aur us document ko cite karne wale cached answers purge karo
- Sirf vector index se chunks 3 aur 4 hatao
@answer 3
@explain Upsert sirf naye keys likhta hai; purane chunks 3-4 search mein aate rahenge aur purani baat batayenge. Dono indexes se hatana zaroori hai (warna BM25 purana chunk lautayega), aur cached answers bhi stale hain. Poora rebuild bekaar mehenga hai.
:::

::: quiz
@q Ingestion queue at-least-once delivery deta hai. Same document ka v7 event do baar aaya aur v6 baad mein. Worker kaisa hona chahiye?
@options
- Idempotent: upsert by key aur version check, toh duplicate v7 ack ho jaaye aur v6 ignore ho
- Har message process karo, aakhri wala jeetega
- v6 aate hi error throw karo taaki queue retry kare
- Queue ko exactly-once bana do, worker ko kuch nahi karna
@answer 1
@explain Version check ke saath idempotent upsert duplicate aur late purane events dono sambhalta hai. "Aakhri jeetega" mein v6 baad mein aaya toh purani policy wapas aa jaayegi. v6 pe error se woh baar-baar retry hoga aur dead letter bharega. Exactly-once delivery pe bharosa mat karo; idempotency worker ki zimmedari hai.
:::

::: quiz
@q Ingestion mein scanned PDF ka text layer nahi hai, toh parser khaali string deta hai. Sahi handling?
@options
- Permanent error maano: OCR route ya dead letter + alert, kyunki retry se kuch nahi badlega
- Document ko 0 chunks ke saath index kar do, error to nahi aaya
- Retry karte raho jab tak text na aaye
- Document ka filename embed kar do
@answer 1
@explain Text layer na hona transient error nahi: retry se wahi khaali string aayegi. 0 chunks ke saath "success" mark karna woh silent failure hai jo bot ko "pata nahi" bulwata hai. Filename se content searchable nahi hota. OCR ya dead letter + alert sahi raasta hai.
:::

::: quiz
@q 25 lakh chunks, har ek ka 1,024-dim float32 embedding. Sirf vectors ke liye kitni memory?
@options
- Lagbhag 1 GB
- Lagbhag 2.5 GB
- Lagbhag 100 GB
- Lagbhag 10 GB
@answer 4
@explain 2,500,000 × 1,024 × 4 bytes = 10,240,000,000 bytes ≈ 10.24 GB. 2.5 GB tab hota jab har dim 1 byte (int8) hota, 1 GB aur 100 GB order of magnitude se galat hain. Index links aur chunk text iske upar alag se.
:::
