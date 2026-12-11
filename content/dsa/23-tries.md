# Tries

Google ke search box mein "how to" likho, turant suggestions aa jaate hain. IntelliJ mein `list.` type karte hi methods ki list khul jaati hai. Phone ki contacts mein "Ra" likho toh Rahul, Rajesh, Ravi. In sab ke peeche ek hi sawaal hai: **"Kaun kaun se words is prefix se shuru hote hain?"** Iska sabse seedha data structure hai **trie**, yaani prefix tree. (Naam "retrieval" se aaya; log "try" bolte hain taaki "tree" se confuse na ho.)

Is topic ke 12 questions asal mein chhe ideas pe chalte hain:

1. **Basic trie**: insert, search, startsWith. Baaki sab isi ke upar banta hai.
2. **Trie + DFS**: wildcard `.` aaye toh saare children try karo.
3. **Trie + grid backtracking**: ek grid mein hazaaron words ek saath dhoondhna (Word Search II).
4. **Node pe extra data**: pass count, values ka sum, top-3 suggestions.
5. **Reversed trie**: jab sawaal suffix ka ho ("kya stream kisi word pe khatam hoti hai?").
6. **Bitwise trie**: numbers ko bits ki string maan ke daalo, maximum XOR ke liye.

Trigger yaad rakho: question mein **prefix** dikhe, ya bahut saare words pe ek saath match karna ho, toh trie socho.

## Trie kya hai, aur HashSet kyun kaafi nahi

Trie ek tree hai jismein har edge ek character hai, aur har node ek **prefix** hai: root se us node tak ka raasta. Root khaali string hai. Jo words common prefix share karte hain, woh shuru mein ek hi raasta share karte hain, aur jahan pehla alag character aaya, wahan se branch.

Words `app, apple, apt, bad, bat` ka trie (`*` = yahan ek word khatam hota hai):

```text
              (root)
             /      \
            a        b
            |        |
            p        a
           / \      / \
         p*   t*   d*  t*
         |
         l
         |
         e*
```

Do cheezein note karo:

- "app" aur "apple" ka raasta same hai. "app" ek word bhi hai aur "apple" ka prefix bhi, isliye `*` ek **beech wale node** pe laga hai. "Word hamesha leaf pe khatam hota hai" maanna galat hai: har node pe ek `isEnd` flag chahiye.
- Kisi node ke neeche jitne `*` hain, woh saare words us node ke prefix se shuru hote hain. "ap" ke neeche: app, apple, apt. Prefix query = ek node tak chalo, phir uska subtree dekho.

Ab HashSet se compare karo. `HashSet<String>` exact lookup O(L) mein kar deta hai (hash + equals, L = word length). Lekin "koi word `ap` se shuru hota hai?" pe HashSet ke paas koi shortcut nahi: saare N words scan karo, O(N · L). Har word ke saare prefixes bhi set mein daal sakte ho, lekin ek word ke L prefixes hain aur har ek O(L) ka: insert O(L²), memory bhi utni.

| Kaam | `HashSet<String>` | Sorted array / `TreeSet` | Trie |
|---|---|---|---|
| Exact word hai? | O(L) average | O(L log N) | O(L) |
| Koi word is prefix se shuru? | O(N · L) scan | O(P log N), lower bound | O(P) |
| Prefix wale saare words | O(N · L) | O(P log N + output) | O(P + subtree) |
| Words sorted order mein | ✗ | ✓ | ✓ (a→z DFS) |
| Wildcard `.`, grid mein bahut words | ✗ | ✗ | ✓ |
| Memory | kam | kam | zyada (har node pe children) |

Sorted structure pe prefix query [Binary Search](#/topic/dsa-07) se bhi ho jaati hai: prefix ka lower bound dhoondho, phir aage jab tak words us prefix se shuru hon. Static list ke liye ye achha alternative hai (Search Suggestions mein kaam aayega). Trie tab jeetta hai jab prefix pe **character by character** chalna ho (ek letter badha, ek step aage, binary search dobara nahi), wildcard ho, ya ek hi traversal mein bahut saare words match karne hon.

## Node design: array ya HashMap

Do standard designs:

```java
class ArrayTrieNode {
    ArrayTrieNode[] next = new ArrayTrieNode[26];   // next[c - 'a'] is the child for letter c
    boolean isEnd;                                  // a word ends exactly here
}

class MapTrieNode {
    Map<Character, MapTrieNode> next = new HashMap<>();   // only the children that exist
    boolean isEnd;

    MapTrieNode child(char c) {                           // get or create, in one line
        return next.computeIfAbsent(c, k -> new MapTrieNode());
    }
}
```

| | `Node[26]` array | `HashMap<Character, Node>` |
|---|---|---|
| Child dhoondhna | `next[c - 'a']`, seedha index | hashing + `Character` boxing |
| Memory per node | 26 references hamesha (~120 bytes), chahe ek hi child ho | sirf jitne children, lekin har entry ka apna overhead |
| Characters | sirf chhota fixed alphabet (a–z) | kuch bhi: uppercase, digits, `/`, Unicode |
| Children ka order | a→z apne aap (DFS = sorted words) | koi order nahi (`TreeMap` lo agar chahiye) |

Rule of thumb: constraints mein "lowercase English letters" likha ho toh array. Character set bada ya anjaana ho (file paths, URLs, mixed case) toh HashMap. Interview mein ye trade-off khud bol do, achha signal jaata hai.

Node pe sirf `isEnd` rakhna zaroori nahi. Sawaal ke hisaab se node ko "decorate" karo:

- `String word`: poora word uske end node pe. Word Search II mein DFS ke saath string banana nahi padta.
- `int pass`: kitne words is node se guzre, yaani kitne words ka ye prefix hai.
- `int count`: kitne words exactly yahan khatam hue (duplicates allowed hon toh).
- `int sum`: is prefix wali keys ki values ka total (Map Sum).
- `List<String> top`: is prefix ke top-3 suggestions.

## Insert, search, startsWith

Teeno operations ek hi kaam karte hain: root se shuru karke word ke har character ke saath ek node neeche chalo.

- **insert(word)**: child nahi hai toh banao, aage badho. Aakhri node pe `isEnd = true`.
- **search(word)**: child nahi mila → false. Poora word chal liya → `return node.isEnd`.
- **startsWith(prefix)**: child nahi mila → false. Poora prefix chal liya → true. Yahan `isEnd` nahi dekhna.

search aur startsWith mein farak sirf aakhri line ka hai. Ek khaali trie pe ye sequence chalao:

| Operation | Kya hota hai | Result |
|---|---|---|
| insert("apple") | a, p, p, l, e: paanch naye nodes, `e` pe `isEnd` | |
| search("app") | a → p → p mil gaye, lekin doosre `p` pe `isEnd = false` | false |
| startsWith("app") | a → p → p mil gaye | true |
| insert("app") | koi naya node nahi, sirf doosre `p` pe `isEnd = true` | |
| search("app") | ab `isEnd = true` | true |
| search("apply") | a → p → p → l, phir `y` ka child null | false |

Har operation O(L): har character pe ek array lookup. Ye N pe depend hi nahi karta, chahe trie mein ek lakh words hon. Poora code pehle tutorial mein hai.

::: warn
Do galtiyan jo sample tests pass karke bhi hidden tests mein pakdi jaati hain. (1) search ke walk mein missing child pe `new Node()` bana dena (insert ka copy-paste): ab har search trie ko badhata hai aur galat true deta hai. (2) `root` ko `static` rakhna: LeetCode ek hi JVM mein saare test cases chalata hai, toh agle test mein pichhle words pehle se pade milte hain.
:::

## Wildcard search: `.` pe saare raaste

Ab search word mein `.` aa sakta hai, jo kisi bhi **ek** letter se match karta hai. Normal letter pe raasta ek hi hai: woh child. `.` pe pata nahi kaunsa letter hai, toh **har existing child try karo**. Ye seedha DFS hai, bilkul [Backtracking](#/topic/dsa-17) jaisa. `dfs(word, i, node)` = "kya `word[i..]` is node se shuru hoke kisi word pe khatam hota hai?"

- `i == word.length()` → `return node.isEnd`.
- Normal letter → us child pe jao (null toh false).
- `.` → har non-null child pe `dfs(i + 1)`; koi ek bhi true de toh true.

Worst case mein `"...."` jaisi query us depth tak ke saare nodes ghoom sakti hai, lekin trie ke total nodes se zyada kabhi nahi. Dots kam hon (constraints mein usually yahi hota hai) toh search lagbhag O(L) hi rehta hai.

## Trie + backtracking: Word Search II

[Backtracking](#/topic/dsa-17) mein Word Search kiya tha: ek word, ek grid, har cell se DFS, mark karo, wapas aake restore. Ab words hazaaron mein hain. Har word pe alag Word Search chalao toh kaam W × (m · n · 3^L) ho jaata hai, aur common prefixes baar baar explore hote hain: "cat", "car", "cart" teeno ke liye "ca" wala raasta teen baar dhoondha.

Ulta socho: **words ka trie banao, aur grid ko ek hi baar ghoomo.** DFS ke saath ek trie node pointer bhi chalta hai:

1. Cell ka letter dekho. Current node ka us letter wala child nahi hai → **turant ruko**. Kisi bhi word ka ye prefix nahi hai, toh aage jaana bekaar. Yahi asli pruning hai.
2. Child pe `word != null` hai → ek word mil gaya. Answer mein daalo aur `word = null` kar do, taaki doosre raaste se dobara na aaye.
3. Cell mark karo, chaaron padosiyon pe child node ke saath DFS, phir restore.

Ek DFS ek saath **saare words** dhoondh raha hai jo is raaste ke prefix se shuru hote hain. Upar se ek bonus pruning: jab kisi node ke neeche ke saare words mil chuke (na koi child bacha, na word), toh use parent se **hata do**. Aage ke DFS us branch mein ghusenge hi nahi. Jaise jaise words milte hain, trie sikudta hai aur search tez hoti jaati hai.

::: tip
Word Search II mein node pe `boolean isEnd` ki jagah `String word` rakho. DFS ke saath StringBuilder mein raasta jodne ki zaroorat nahi padti, aur match milte hi seedha `node.word` answer mein daal do.
:::

## Prefix counts: node pe ginti rakho

"Kitne words `pre` se shuru hote hain?" Har baar subtree ghoom ke gino toh O(subtree). Behtar: insert ke waqt raaste ke **har node** pe `pass++`. Ab answer = prefix ke aakhri node ka `pass`, O(P) mein.

```text
words: "abc", "ab", "bc", "b"      (node:pass, * = word ends here)

            (root)
           /      \
        a:2        b:2*
         |          |
        b:2*       c:1*
         |
        c:1*
```

`a` wale node ka pass 2 hai: "abc" aur "ab" dono "a" se shuru hote hain. Isi ginti se do practice questions bante hain:

- **Sum of Prefix Scores**: ek word ke har prefix ka score = us prefix node ka pass. Word ka answer = raaste ke saare pass ka sum.
- **Map Sum**: ginti ki jagah values ka sum. Same key dobara aaye toh poori value nahi, sirf **difference** (`new − old`) raaste pe jodo.

Isi se **delete** bhi nikalta hai, jo interview ka common follow-up hai: pehle confirm karo ki word hai, phir raaste ke har node pe `pass--`, aur jis child ka pass 0 ho gaya use parent se hata do.

## Word ko trie pe chalana: shortest prefix aur dictionary split

Kuch sawaalon mein dictionary trie mein jaati hai, aur ek lamba string trie pe chalta hai:

- **Shortest root**: word ke characters se trie mein chalo. Jaise hi pehla `isEnd` mile, wahi sabse chhota dictionary prefix hai. Raasta beech mein toot gaya (child null) toh koi root iska prefix nahi. (Replace Words)
- **Word split**: [DP I](#/topic/dsa-20) ka Word Break yaad karo: `dp[i]` = "pehle i characters dictionary words mein toot sakte hain?" Wahan har `(i, j)` pe `substring` bana ke HashSet mein dekhte the. Trie ke saath: jis `i` pe `dp[i]` true hai, wahan se trie pe aage chalo, aur raaste mein har `isEnd` (position j) pe `dp[j + 1] = true`. Na substring ka kharcha, aur raasta jahan toota wahin ruk gaye. (Concatenated Words)

## Autocomplete: search suggestions

User ek ek letter type karta hai, aur har letter ke baad top 3 suggestions chahiye (lexicographically smallest). Do achhe tareeke:

1. **Trie with top-3 per node**: products ko pehle sort karo, phir insert. Har node pe ek list jo sirf pehle 3 guzarne wale words rakhe. Sorted order mein insert kiya, toh jo pehle 3 guzre wahi smallest 3 hain. Query mein har letter pe ek step, aur list taiyaar.
2. **Sort + binary search**: sorted array pe har prefix ka lower bound dhoondho ([Binary Search](#/topic/dsa-07)), aur wahan se aage ke max 3 words lo jo prefix se shuru hon. Code chhota, memory kam.

Interview mein dono bolo aur trade-off batao. Real autocomplete (System Design wala) trie ke har node pe frequency ke hisaab se top-k pehle se cache karta hai, kyunki queries bahut aati hain aur data kam badalta hai.

## Reversed trie: jab sawaal suffix ka ho

Trie prefix ka expert hai. Sawaal suffix ka ho ("kya string kisi word pe **khatam** hoti hai?") toh words ko **ulta karke** daalo. Ab har word ka suffix trie ka prefix ban gaya.

Stream of Characters isi ka example hai: letters ek ek karke aa rahe hain, aur har letter pe batana hai ki stream ka koi suffix dictionary word hai ya nahi. Reversed trie mein naye letter se **peeche ki taraf** chalo: stream ka aakhri character, phir usse pehle wala, aur aise hi. `isEnd` mila → true. Child null → false. Ye walk trie ki depth (sabse lamba word) se aage kabhi nahi jaata, chahe stream kitni bhi lambi ho.

Palindrome Pairs bhi ulte words pe chalta hai: `a + b` palindrome tab hai jab `b` ka ulta `a` ke ek hisse se match kare aur bacha hua hissa khud palindrome ho. Wahan reversed words ka trie bhi chalta hai aur HashMap bhi.

## Bitwise trie: maximum XOR

Ab words nahi, numbers. Har number ko 31 bits ki string maano (MSB pehle), aur aisa trie banao jiske har node ke sirf **do** children hon: 0 aur 1.

Sawaal: array ke do numbers ka maximum XOR. Har pair try karo toh O(n²). Trie ke saath har number ka best partner O(31) mein milta hai:

**Greedy: upar ke bit se shuru karo, aur har level pe ulta bit chuno.** Number ka bit 1 hai toh 0 wale child mein jao (XOR ka woh bit 1 ban gaya). Woh child nahi hai toh majboori mein same bit wala. Greedy sahi kyun hai? Bit k ki value `2^k` hai, aur neeche ke saare bits milke bhi `2^k − 1` hi bante hain. Toh upar ka ek bit jeetna neeche ke saare bits se zyada keemti hai. Isiliye MSB se chalna zaroori hai: LSB se chale toh greedy toot jaata hai.

Chhota example, 3 bits mein: nums = [5, 1, 6] = [101, 001, 110].

```text
bit 2:            root
                0/    \1
bit 1:          o      o
               0|     0/ \1
bit 0:          o     o   o
               1|    1|   |0
               (1)   (5) (6)
```

1 (`001`) ka best partner: bit 2 pe 0 hai, 1 chahiye → mila, XOR mein +4. Bit 1 pe 0 hai, 1 chahiye → us subtree mein mila, +2. Bit 0 pe 1 hai, 0 chahiye → mila, +1. Total 7, partner `110` = 6. 5 (`101`) ke liye: bit 2 pe 0 mila (+4); bit 1 pe 1 chahiye lekin sirf 0 hai; bit 0 pe 0 chahiye lekin sirf 1 hai. Total 4, partner 1. Answer 7.

Agla topic [Bit Manipulation](#/topic/dsa-24) hai; XOR ki properties wahan detail mein aayengi.

## Complexity aur memory

| Operation | Time |
|---|---|
| insert / search / startsWith | O(L) |
| N words se trie banana | O(total characters) |
| Wildcard search | worst case trie ke saare nodes |
| Bitwise trie: insert / query | O(31) per number |

Time ki fikar kam hai; **memory** asli dushman hai. Array wale node pe 26 references (compressed pointers ke saath ~104 bytes) plus object headers. 10^6 characters ka input matlab 10^6 tak nodes, yaani 100+ MB. Memory tight ho toh:

- **HashMap children**: sparse trie mein (zyaadatar nodes ka ek hi child) kaam aata hai.
- **Array-based trie**: objects ki jagah `int[][] next` aur ek node counter; node = row number. Headers aur GC ka kharcha kam.
- Bitwise trie mein sirf utne bits lo jitne sabse bade number mein hain.
- Real systems mein **compressed trie (radix tree)**: single-child chains ek hi edge mein jud jaati hain.

::: interview
"Trie kyun, HashSet kyun nahi?" ka crisp jawab: "Exact lookup dono O(L) mein karte hain. Lekin prefix query pe HashSet ko saare words scan karne padte hain, jabki trie O(P) mein prefix node tak pahunch jaata hai aur saare matches uske subtree mein hain. Keemat memory hai: har node pe children ka array." Follow-up "delete kaise karoge?" pe pass count wala tareeka bolo, aur "memory zyada hai toh?" pe HashMap children ya radix tree.
:::

## Agar question mein X dikhe → Y socho

| Question mein ye dikhe | Ye socho |
|---|---|
| Sirf exact word lookup | HashSet kaafi hai, trie overkill |
| "starts with", prefix query, bahut saare words | Trie: prefix node tak chalo |
| Static list, prefix ke matches chahiye | Sort + binary search (lower bound) bhi chalega |
| Wildcard `.` jo ek letter se match kare | Trie + DFS, `.` pe har child try karo |
| Grid + bahut saare words | Trie + backtracking, prefix na mile toh prune |
| "Kitne words is prefix se shuru", prefix score | Har node pe `pass` count |
| Prefix wali keys ki values ka sum | Node pe `sum`; key override pe sirf difference jodo |
| Word ko sabse chhote root se replace karo | Trie pe chalo, pehle `isEnd` pe ruko |
| Word ko dictionary words mein todna | Word Break DP + trie walk |
| Word ek ek letter badha ke banta hai | DFS sirf `isEnd` wale nodes se |
| Type karte waqt top-k suggestions | Sorted insert, node pe top-k list; ya sort + binary search |
| Suffix match, "ends with", stream | Ulte words ka trie, newest char se peeche chalo |
| Do numbers ka maximum XOR | Bitwise trie, MSB se, ulta bit greedy |
| Character set bada / anjaana | `HashMap<Character, Node>` children |
| Words lexicographic order mein | Array children pe a→z DFS |

## Pitfalls jo trie questions mein fail karwaate hain

1. **`isEnd` bhool jaana.** search sirf "raasta hai?" dekhe toh "apple" daalne ke baad `search("app")` true aa jaata hai.
2. **search aur startsWith mix.** startsWith mein `isEnd` check kiya toh "app" prefix hote hue bhi false aata hai.
3. **`c - 'a'` bina soche.** Uppercase, digit ya Word Search II ka `'#'` marker aaya toh index negative ya 25 se bada: ArrayIndexOutOfBoundsException. Marker ko index karne se **pehle** check karo.
4. **`static` root** (upar wala warn). Root hamesha instance field.
5. **Word Search II mein duplicates.** Word mila lekin `node.word = null` nahi kiya, toh doosre raaste se wahi word dobara answer mein.
6. **Wildcard mein pehle child ka result return.** `.` ke loop ke andar `return dfs(...)` likha toh baaki children try hi nahi hue. Sirf true pe return karo.
7. **Bitwise trie mein bit order.** LSB se insert kiya, ya insert aur query mein alag bit range li. Dono jagah same range, upar se neeche: `for (int i = 30; i >= 0; i--)`, bit = `(num >> i) & 1`.
8. **Search mein nodes bana dena** (upar wala warn). Walk ka ek read-only helper `find` rakho jo kabhi node na banaye.
9. **Memory.** 10^6 nodes × 26 references. MLE aaye toh array-based trie, HashMap children, ya kam bits.

::: tutorial implement-trie-prefix-tree
#### Problem (apne words mein)
Ek `Trie` class banao jismein teen kaam hon: `insert(word)` word ko store kare, `search(word)` bataye ki ye **poora word** pehle insert hua tha ya nahi, aur `startsWith(prefix)` bataye ki koi bhi stored word is prefix se shuru hota hai ya nahi. Sirf lowercase letters.

Example: insert "card", insert "care" → `search("car")` = false, `startsWith("car")` = true. Ab insert "car" → `search("car")` = true.

#### Brute force
Ek `HashSet<String>` rakho. insert aur search O(L) average. startsWith ke liye saare words pe `w.startsWith(prefix)`: O(N · P) per query, aur 3 · 10^4 calls pe ye bahut hai. Doosra raasta: har word ke saare prefixes ek aur HashSet mein daalo. Ab startsWith O(P), lekin har insert L substrings banata hai: O(L²) time aur utni hi memory.

#### Optimal intuition
Pattern: **trie with `Node[26]` children + `isEnd`**. Har node ek prefix hai, aur `next[c - 'a']` us prefix mein letter c jodne pe agla node.

- insert: har letter pe child nahi hai toh banao, aage badho; aakhir mein `isEnd = true`.
- search aur startsWith dono ko ek helper `find(s)` chahiye: s ke letters se chalo, raasta toota toh null, warna aakhri node. Phir search = `node != null && node.isEnd`, startsWith = `node != null`.

`find` alag helper isliye ki dono methods mein walk same hai; farak sirf aakhri check ka hai. Aur `find` kabhi node nahi banata: search ko trie badalna nahi chahiye.

#### Dry run
Operations: insert "card", insert "care", search "car", startsWith "car", insert "car", search "car", search "cart".

```text
after insert "card", "care":      after insert "car":

root                              root
 └─ c                              └─ c
     └─ a                              └─ a
         └─ r                              └─ r*
             ├─ d*                             ├─ d*
             └─ e*                             └─ e*
```

| Operation | Walk | Aakhri node | Result |
|---|---|---|---|
| insert "card" | c, a, r, d: chaaron naye | d, `isEnd = true` | |
| insert "care" | c, a, r mil gaye; e naya | e, `isEnd = true` | |
| search "car" | c → a → r | r, `isEnd = false` | false |
| startsWith "car" | c → a → r | r (non-null) | true |
| insert "car" | c → a → r, koi naya node nahi | r, `isEnd = true` | |
| search "car" | c → a → r | r, `isEnd = true` | true |
| search "cart" | c → a → r, phir `t` ka child null | null | false |

#### Java code
```java
class Trie {
    private static class Node {
        Node[] next = new Node[26];
        boolean isEnd;                       // a complete word ends at this node
    }

    private final Node root = new Node();    // instance field, never static

    public Trie() {
    }

    public void insert(String word) {
        Node cur = root;
        for (int i = 0; i < word.length(); i++) {
            int c = word.charAt(i) - 'a';
            if (cur.next[c] == null) cur.next[c] = new Node();   // create the missing edge
            cur = cur.next[c];
        }
        cur.isEnd = true;
    }

    public boolean search(String word) {
        Node node = find(word);
        return node != null && node.isEnd;   // the path exists AND a word ends here
    }

    public boolean startsWith(String prefix) {
        return find(prefix) != null;         // the path exists, that is enough
    }

    // Node reached by walking s from the root, or null if the path breaks. Never creates nodes.
    private Node find(String s) {
        Node cur = root;
        for (int i = 0; i < s.length(); i++) {
            cur = cur.next[s.charAt(i) - 'a'];
            if (cur == null) return null;
        }
        return cur;
    }
}
```

#### Complexity
Time: O(L) per insert / search / startsWith — har character pe ek array lookup; words ki ginti se koi farak nahi. Space: O(T · 26) worst case, T = saare inserted words ke total characters (har character zyada se zyada ek naya node); search aur startsWith O(1) extra.

#### Common mistakes
- search mein `isEnd` check na karna: "card" ke baad `search("car")` true aa jaata hai.
- startsWith mein `isEnd` check kar dena: prefix hote hue bhi false.
- search ke walk mein missing child pe node bana dena (insert ka copy-paste): search trie ko badal deta hai.
- `root` ko `static` rakhna: LeetCode ke agle test case mein pichhle words pehle se pade milte hain.
:::

::: tutorial design-add-and-search-words-data-structure
#### Problem (apne words mein)
Ek `WordDictionary` banao: `addWord(word)` word store kare, aur `search(word)` bataye ki koi stored word pattern se match karta hai ya nahi. Pattern mein `.` kisi bhi **ek** letter ki jagah aa sakta hai; length exactly match honi chahiye.

Example: add "cat", "cot", "cart" → `search("c.t")` = true, `search("c..t")` = true (cart), `search("c.r")` = false, `search(".a")` = false.

#### Brute force
Saare words ek list mein (ya `HashMap<length, List<String>>` mein) rakho. search pe har same-length word se character by character compare karo, `.` sab se match. O(N · L) per search: hazaaron words pe hazaaron searches matlab 10^8 ke aas paas character comparisons. Doosra raasta: har `.` ko 26 letters se replace karke HashSet mein dekho: 26^d combinations, d = dots ki ginti.

#### Optimal intuition
Pattern: **trie + DFS on wildcard**. addWord normal trie insert hai. search mein `dfs(word, i, node)` = "kya `word[i..]` is node se shuru hoke kisi complete word pe khatam hota hai?"

- `i == word.length()` → `return node.isEnd`. Raasta poora hona kaafi nahi; word yahin khatam hona chahiye.
- Letter → sirf ek raasta: woh child. Null toh false.
- `.` → letter pata nahi, toh **har non-null child** pe `dfs(i + 1)`. Koi ek bhi true de toh true; sab fail toh false. Ye backtracking hai: ek branch fail hui toh agli try karo.

Bina dots ke ye normal trie search hai, O(L). Dots sirf utni branching laate hain jitne children trie mein sach mein hain.

#### Dry run
Words "cat", "cot", "cart":

```text
root
 └─ c
     ├─ a
     │   ├─ r ─ t*      cart
     │   └─ t*          cat
     └─ o ─ t*          cot
```

`search("c.r")`:

| Call | `word[i]` | Node | Kya hua |
|---|---|---|---|
| dfs(0, root) | c | root | child c hai → dfs(1, c) |
| dfs(1, c) | `.` | c | children a, o; pehle a try karo |
| dfs(2, ca) | r | ca | child r hai → dfs(3, car) |
| dfs(3, car) | end | car | `isEnd = false` → false |
| (wapas dfs(1, c)) | `.` | c | a fail hua, ab o try karo |
| dfs(2, co) | r | co | child r null → false |
| (wapas dfs(1, c)) | | | sab children fail → **false** |

`search("c..t")`: dfs(1, c) `.` → a → dfs(2, ca) `.` → pehle r → dfs(3, car) `t` → child t hai → dfs(4, cart) end, `isEnd = true` → **true**. True milte hi baaki branches try nahi hoti.

#### Java code
```java
class WordDictionary {
    private static class Node {
        Node[] next = new Node[26];
        boolean isEnd;
    }

    private final Node root = new Node();

    public WordDictionary() {
    }

    public void addWord(String word) {
        Node cur = root;
        for (int i = 0; i < word.length(); i++) {
            int c = word.charAt(i) - 'a';
            if (cur.next[c] == null) cur.next[c] = new Node();
            cur = cur.next[c];
        }
        cur.isEnd = true;
    }

    public boolean search(String word) {
        return dfs(word, 0, root);
    }

    // Can word[i..] be matched by a path that starts at node and ends on a complete word?
    private boolean dfs(String word, int i, Node node) {
        if (i == word.length()) return node.isEnd;
        char ch = word.charAt(i);
        if (ch != '.') {
            Node child = node.next[ch - 'a'];
            return child != null && dfs(word, i + 1, child);
        }
        for (Node child : node.next) {                       // '.': try every existing letter
            if (child != null && dfs(word, i + 1, child)) return true;
        }
        return false;
    }
}
```

#### Complexity
Time: addWord O(L). search bina dots ke O(L); dots ke saath worst case trie ke depth L tak ke saare nodes, yaani O(min(26^d · L, total nodes)). Space: trie O(T · 26), T = total characters; search mein recursion depth O(L).

#### Common mistakes
- `.` ke loop mein `return dfs(...)` likhna: pehla child fail hua toh baaki try hi nahi hote.
- End pe `return true` likhna, `node.isEnd` nahi: "car" (sirf "cart" ka prefix) match maan liya.
- `.` ko regex wala `.*` (zero ya zyada letters) samajhna: ye exactly ek letter hai, toh `search("c.")` false hai; na "cat" match karta hai, na "cart".
- `ch - 'a'` ko `.` check se pehle likhna: `'.' - 'a'` negative index, ArrayIndexOutOfBoundsException.
:::

::: tutorial word-search-ii
#### Problem (apne words mein)
Letters ka m × n grid aur words ki ek list di hai. Woh saare words return karo jo grid mein ek path ki tarah ban sakte hain: har agla letter pichhle ka upar/neeche/left/right padosi ho, aur ek word ke path mein koi cell dobara use na ho. Har word answer mein ek hi baar, order kuch bhi.

Example: grid `[["c","a","t"],["x","r","s"]]`, words `["cat","car","cars","rat","sat","star"]` → `["car","cars","cat","rat","star"]` (kisi bhi order mein). "sat" nahi banta: `s` ka padosi `a` nahi hai.

#### Brute force
Har word pe alag se [Word Search](#/topic/dsa-17) chalao: har cell se DFS, mark, restore. Ek word ka kaam O(m · n · 3^L), toh total O(W · m · n · 3^L). W = 3 · 10^4 words, 144 cells, L = 10 tak: hopeless. Aur "cat", "car", "cars" teeno ke liye "ca" wala raasta grid mein teen baar alag alag dhoondha jaata hai.

#### Optimal intuition
Pattern: **trie + grid backtracking**. Words ka trie banao (end node pe poora `String word`), aur grid pe ek hi DFS chalao jiske saath trie ka node bhi chalta hai. `dfs(r, c, parent)`:

1. Cell bahar hai ya marked (`'#'`) hai → ruko. (`'#'` ko index karne se pehle ye check.)
2. `node = parent.next[letter]`. Null → **prune**: kisi bhi word ka ye prefix nahi hai.
3. `node.word != null` → word mila. Answer mein daalo, `node.word = null` (duplicate nahi aayega).
4. Cell ko `'#'` se mark karo, chaaron padosiyon pe `dfs(..., node)`, phir letter restore.
5. **Leaf pruning**: wapas aate waqt `node` ke koi children nahi bache (aur word pehle hi le liya), toh use parent se hata do. Aage koi DFS is mari hui branch mein nahi jaayega.

Ek DFS ek hi raaste pe saare words ek saath dhoondh raha hai jo us prefix ko share karte hain, aur trie mein jo prefix hai hi nahi wahan ek step mein ruk jaata hai. Har node pe `children` counter rakho taaki step 5 O(1) mein ho.

#### Dry run
Words ka trie (a→z order):

```text
root
 ├─ c ─ a ─┬─ r* ─ s*      car, cars
 │         └─ t*           cat
 ├─ r ─ a ─ t*             rat
 └─ s ─┬─ a ─ t*           sat
       └─ t ─ a ─ r*       star
```

Grid, aur DFS order neeche, upar, right, left:

```text
     c0  c1  c2
r0   c   a   t
r1   x   r   s
```

| Start | Path (trie node) | Kya hua | Found |
|---|---|---|---|
| (0,0) c | c | neeche x: c ka child x nahi, prune | |
| | c → a (0,1) | neeche r chalo | |
| | ca → r (1,1) | "car" mila, `word = null` | car |
| | car → s (1,2) | "cars" mila; aage kuch nahi; cars ke children 0 → hata do | cars |
| | car | ab car ke children 0 → ca se hata do | |
| | ca → t (0,2) | "cat" mila; cat hataya, phir ca, phir c bhi khaali → root se hataya | cat |
| (0,1) a, (0,2) t, (1,0) x | – | root ka us letter wala child nahi → turant return | |
| (1,1) r | r → a (0,1) → t (0,2) | "rat" mila; rat, ra, r teeno hate | rat |
| (1,2) s | s → t (0,2) → a (0,1) → r (1,1) | "star" mila; star, sta, st hate | star |
| | s | `s` ke left mein r hai, lekin s ka child sirf `a` bacha → prune | |

Answer `[car, cars, cat, rat, star]`. "sat" ka node bacha rehta hai, kyunki grid mein `s` ke baad `a` kabhi mila hi nahi.

#### Java code
```java
class Solution {
    private static class Node {
        Node[] next = new Node[26];
        String word;          // the full word that ends here, null otherwise (or once found)
        int children;         // number of non-null entries in next, for O(1) pruning
    }

    public List<String> findWords(char[][] board, String[] words) {
        Node root = new Node();
        for (String w : words) {
            Node cur = root;
            for (int i = 0; i < w.length(); i++) {
                int c = w.charAt(i) - 'a';
                if (cur.next[c] == null) {
                    cur.next[c] = new Node();
                    cur.children++;
                }
                cur = cur.next[c];
            }
            cur.word = w;
        }
        List<String> found = new ArrayList<>();
        for (int r = 0; r < board.length; r++) {
            for (int c = 0; c < board[0].length; c++) {
                dfs(board, r, c, root, found);
            }
        }
        return found;
    }

    private void dfs(char[][] b, int r, int c, Node parent, List<String> found) {
        if (r < 0 || c < 0 || r >= b.length || c >= b[0].length) return;
        char ch = b[r][c];
        if (ch == '#') return;                        // already on the current path (check before indexing)
        Node node = parent.next[ch - 'a'];
        if (node == null) return;                     // no word has this prefix: prune
        if (node.word != null) {
            found.add(node.word);
            node.word = null;                         // report each word only once
        }
        b[r][c] = '#';                                // mark
        dfs(b, r + 1, c, node, found);
        dfs(b, r - 1, c, node, found);
        dfs(b, r, c + 1, node, found);
        dfs(b, r, c - 1, node, found);
        b[r][c] = ch;                                 // restore for other paths
        if (node.children == 0) {                     // nothing left to find below: cut the branch
            parent.next[ch - 'a'] = null;
            parent.children--;
        }
    }
}
```

#### Complexity
Time: trie banana O(T), T = words ke total characters. Search worst case O(m · n · 4 · 3^(L−1)), L = sabse lamba word (≤ 10): har cell se ek DFS jo L se gehra nahi jaata, kyunki trie khatam hote hi ruk jaata hai. Practice mein prefix pruning aur leaf pruning isse kaafi kam kar dete hain. Space: trie O(T · 26), recursion O(L).

#### Common mistakes
- Word milne pe `node.word = null` na karna: same word do raaston se do baar answer mein.
- DFS ke saath StringBuilder mein raasta jodna aur har step pe `HashSet.contains(sb.toString())`: har step pe O(L) string, aur prefix pruning bhi nahi milti.
- `'#'` cell pe `ch - 'a'` pehle kar dena: negative index.
- Restore bhool jaana: doosre start cell se woh letter "gayab" milta hai aur words chhoot jaate hain.
:::

::: practice replace-words
@hint
Saare roots ek trie mein daal do. Sentence ke har word ko trie pe chalao: kis pal ruk jaana hai taaki sabse **chhota** root mile?
@approach
Trie + shortest prefix walk.

1. Dictionary ke har root ko trie mein insert karo (`isEnd` end pe).
2. Sentence ko spaces pe todo. Har word ke characters se trie pe chalo:
   - child null → koi root iska prefix nahi, word jaisa hai waisa rakho.
   - pehla `isEnd` mila → `word.substring(0, i + 1)` hi sabse chhota root hai, wahin ruko.
3. Words ko space se jod ke return.

Time: O(D + S), D = dictionary ke total characters, S = sentence length. Space: O(D · 26).

```java
class Solution {
    private static class Node {
        Node[] next = new Node[26];
        boolean isEnd;
    }

    public String replaceWords(List<String> dictionary, String sentence) {
        Node root = new Node();
        for (String r : dictionary) {
            Node cur = root;
            for (int i = 0; i < r.length(); i++) {
                int c = r.charAt(i) - 'a';
                if (cur.next[c] == null) cur.next[c] = new Node();
                cur = cur.next[c];
            }
            cur.isEnd = true;
        }
        StringBuilder sb = new StringBuilder();
        for (String w : sentence.split(" ")) {
            if (sb.length() > 0) sb.append(' ');
            sb.append(shortestRoot(root, w));
        }
        return sb.toString();
    }

    private String shortestRoot(Node root, String w) {
        Node cur = root;
        for (int i = 0; i < w.length(); i++) {
            cur = cur.next[w.charAt(i) - 'a'];
            if (cur == null) return w;                      // no root is a prefix of w
            if (cur.isEnd) return w.substring(0, i + 1);    // first root on the path is the shortest
        }
        return w;
    }
}
```
:::

::: practice longest-word-in-dictionary
@hint
Ek word tabhi valid hai jab uske saare prefixes bhi list mein hon. Trie mein iska matlab: root se us word tak ke raaste ka har node kaisa hona chahiye?
@approach
Trie + DFS sirf complete-word nodes se.

1. Saare words trie mein daalo; end node pe `String word`.
2. Root se DFS karo, lekin sirf un children mein jao jinka `word != null` hai. Aise raaste ka har prefix list mein hai, yaani word ek ek letter jod ke bana.
3. Har node pe: `word.length() > best.length()` ho tabhi best update. Children a→z order mein ghoomte hain, toh same length wale words mein lexicographically chhota pehle aata hai, aur strict `>` use bachaye rakhta hai.

Alternative: words sort karo, HashSet mein "built" words rakho; word tab valid jab length 1 ho ya `word` minus aakhri letter set mein ho.

Time: O(T), T = total characters. Space: O(T · 26).

```java
class Solution {
    private static class Node {
        Node[] next = new Node[26];
        String word;                                // set if a word ends here
    }

    private String best;

    public String longestWord(String[] words) {
        Node root = new Node();
        for (String w : words) {
            Node cur = root;
            for (int i = 0; i < w.length(); i++) {
                int c = w.charAt(i) - 'a';
                if (cur.next[c] == null) cur.next[c] = new Node();
                cur = cur.next[c];
            }
            cur.word = w;
        }
        best = "";
        dfs(root);
        return best;
    }

    // Only step into nodes that end a word, so every prefix on the path is itself a word.
    private void dfs(Node node) {
        for (Node child : node.next) {              // a..z order
            if (child != null && child.word != null) {
                if (child.word.length() > best.length()) best = child.word;   // strict: smaller one wins ties
                dfs(child);
            }
        }
    }
}
```
:::

::: practice search-suggestions-system
@hint
Har typed prefix ke liye 3 lexicographically smallest products chahiye. Products ko pehle sort kar do: ab trie ke har node pe kaunse 3 words rakhne hain, ye insert ke waqt hi kaise tay hoga?
@approach
Trie with top-3 per node.

1. Products sort karo.
2. Sorted order mein insert karo. Raaste ke har node pe `top` list mein word daalo, agar list mein 3 se kam hain. Sorted order ki wajah se pehle 3 guzarne wale hi smallest 3 hain.
3. searchWord ke har letter pe trie mein ek step. Raasta toot gaya toh us letter aur aage ke saare letters ke liye khaali list.

Time: O(N log N · L) sort + O(T) insert + O(S) query, T = total characters, S = searchWord length. Space: O(T · 26).

Alternative (kam memory): sorted array pe har prefix ka lower bound binary search se, wahan se max 3 words jo prefix se shuru hon. O(N log N · L + S · (L log N + S)); aakhri S har prefix ka string banane ka hai.

```java
class Solution {
    private static class Node {
        Node[] next = new Node[26];
        List<String> top = new ArrayList<>();      // up to 3 smallest products with this prefix
    }

    public List<List<String>> suggestedProducts(String[] products, String searchWord) {
        Arrays.sort(products);                     // insert in lexicographic order
        Node root = new Node();
        for (String p : products) {
            Node cur = root;
            for (int i = 0; i < p.length(); i++) {
                int c = p.charAt(i) - 'a';
                if (cur.next[c] == null) cur.next[c] = new Node();
                cur = cur.next[c];
                if (cur.top.size() < 3) cur.top.add(p);    // the first 3 to pass are the smallest
            }
        }
        List<List<String>> res = new ArrayList<>();
        Node cur = root;
        for (int i = 0; i < searchWord.length(); i++) {
            cur = (cur == null) ? null : cur.next[searchWord.charAt(i) - 'a'];
            res.add(cur == null ? new ArrayList<>() : new ArrayList<>(cur.top));
        }
        return res;
    }
}
```

Sort + binary search version:

```java
class Solution {
    public List<List<String>> suggestedProducts(String[] products, String searchWord) {
        Arrays.sort(products);
        List<List<String>> res = new ArrayList<>();
        StringBuilder prefix = new StringBuilder();
        for (int k = 0; k < searchWord.length(); k++) {
            prefix.append(searchWord.charAt(k));
            String p = prefix.toString();
            int lo = 0, hi = products.length;      // first index with products[i] >= p
            while (lo < hi) {
                int mid = (lo + hi) >>> 1;
                if (products[mid].compareTo(p) < 0) lo = mid + 1;
                else hi = mid;
            }
            List<String> cur = new ArrayList<>();
            for (int i = lo; i < products.length && i < lo + 3 && products[i].startsWith(p); i++) {
                cur.add(products[i]);
            }
            res.add(cur);
        }
        return res;
    }
}
```
:::

::: practice maximum-xor-of-two-numbers-in-an-array
@hint
XOR mein sabse bada contribution sabse upar wale bit ka hai. Har number ke liye aisa partner dhoondho jo upar se zyada se zyada bits pe ulta ho. Numbers ko bits ki string maan ke kis structure mein daaloge?
@approach
Bitwise trie (har node ke do children: 0 aur 1).

1. Har number ko bit 30 se bit 0 tak (MSB pehle) trie mein insert karo. Numbers non-negative hain, toh bit 30 sabse upar hai.
2. Har number ke liye trie pe chalo: current bit b hai toh `1 − b` wala child dhoondho. Mila toh XOR mein `1 << i` jodo aur wahan jao; nahi mila toh b wale child mein.
3. Greedy sahi hai kyunki bit i ki value `2^i` neeche ke saare bits ke total (`2^i − 1`) se badi hai.
4. Insert aur query ek hi loop mein: pehle insert, phir query, toh trie kabhi khaali nahi hota (number khud se XOR 0 deta hai, jo safe hai).

Time: O(31 · n). Space: O(31 · n) nodes worst case.

```java
class Solution {
    private static class Node {
        Node[] next = new Node[2];
    }

    public int findMaximumXOR(int[] nums) {
        Node root = new Node();
        int best = 0;
        for (int num : nums) {
            insert(root, num);
            best = Math.max(best, maxXorWith(root, num));   // partners: every number inserted so far
        }
        return best;
    }

    private void insert(Node root, int num) {
        Node cur = root;
        for (int i = 30; i >= 0; i--) {                     // most significant bit first
            int b = (num >> i) & 1;
            if (cur.next[b] == null) cur.next[b] = new Node();
            cur = cur.next[b];
        }
    }

    private int maxXorWith(Node root, int num) {
        Node cur = root;
        int xor = 0;
        for (int i = 30; i >= 0; i--) {
            int b = (num >> i) & 1;
            if (cur.next[1 - b] != null) {                  // opposite bit exists: this XOR bit becomes 1
                xor |= 1 << i;
                cur = cur.next[1 - b];
            } else {
                cur = cur.next[b];
            }
        }
        return xor;
    }
}
```
:::

::: practice map-sum-pairs
@hint
`sum(prefix)` pe har baar subtree ghoom ke values mat jodo. Insert ke waqt hi raaste ke har node pe kya update kar sakte ho? Aur same key dobara aaye toh kya jodna hai?
@approach
Trie with prefix sums.

1. Har node pe `sum` = un saari keys ki values ka total jo is node se guzarti hain.
2. Ek `HashMap<String, Integer>` mein har key ki current value.
3. insert(key, val): `delta = val − old` (nayi key pe old = 0). Raaste ke har node pe `sum += delta`. Poori val jod di toh override wali key do baar gin li jaayegi.
4. sum(prefix): prefix pe chalo; raasta toota toh 0, warna aakhri node ka `sum`.

Time: O(L) dono operations. Space: O(T · 26) + HashMap.

```java
class MapSum {
    private static class Node {
        Node[] next = new Node[26];
        int sum;                                   // total value of the keys that pass through here
    }

    private final Node root = new Node();
    private final Map<String, Integer> values = new HashMap<>();

    public MapSum() {
    }

    public void insert(String key, int val) {
        int delta = val - values.getOrDefault(key, 0);   // overriding a key: add only the difference
        values.put(key, val);
        Node cur = root;
        for (int i = 0; i < key.length(); i++) {
            int c = key.charAt(i) - 'a';
            if (cur.next[c] == null) cur.next[c] = new Node();
            cur = cur.next[c];
            cur.sum += delta;
        }
    }

    public int sum(String prefix) {
        Node cur = root;
        for (int i = 0; i < prefix.length(); i++) {
            cur = cur.next[prefix.charAt(i) - 'a'];
            if (cur == null) return 0;
        }
        return cur.sum;
    }
}
```
:::

::: practice sum-of-prefix-scores-of-strings
@hint
Ek prefix ka score = kitne words us prefix wale node se guzarte hain. Ye ginti insert ke waqt hi kahan likh sakte ho?
@approach
Trie with pass counts.

1. Saare words insert karo; raaste ke har node pe `pass++`. Ab kisi node ka `pass` = kitne words ka woh prefix hai = us prefix ka score.
2. Har word ke liye dobara root se chalo aur raaste ke saare `pass` jodo. Word ke har non-empty prefix ka ek node hai, toh ye exactly saare prefix scores ka sum hai.

Time: O(T), T = total characters (do pass). Space: O(T · 26); T 10^6 tak ja sakta hai, toh node chhota rakho (sirf array + ek int).

```java
class Solution {
    private static class Node {
        Node[] next = new Node[26];
        int pass;                                  // how many words go through this node
    }

    public int[] sumPrefixScores(String[] words) {
        Node root = new Node();
        for (String w : words) {
            Node cur = root;
            for (int i = 0; i < w.length(); i++) {
                int c = w.charAt(i) - 'a';
                if (cur.next[c] == null) cur.next[c] = new Node();
                cur = cur.next[c];
                cur.pass++;
            }
        }
        int[] ans = new int[words.length];
        for (int k = 0; k < words.length; k++) {
            Node cur = root;
            int total = 0;
            for (int i = 0; i < words[k].length(); i++) {
                cur = cur.next[words[k].charAt(i) - 'a'];
                total += cur.pass;                 // score of the prefix that ends here
            }
            ans[k] = total;
        }
        return ans;
    }
}
```
:::

::: practice concatenated-words
@hint
Ye Word Break hai, bas dictionary baaki words hain. Words ko length se sort karo aur kisi word ko check karte waqt trie mein sirf usse chhote words rakho: "kam se kam do words" wali shart ab apne aap kaise poori ho gayi?
@approach
Length-sorted trie + Word Break DP.

1. Words ko length se sort karo. Trie shuru mein khaali.
2. Har word w (khaali string skip): `dp[i]` = "w ke pehle i letters trie ke words mein toot sakte hain?" `dp[0] = true`. Har `i` jahan `dp[i]` true hai, trie pe w[i..] se chalo; raaste mein har `isEnd` (index j) pe `dp[j + 1] = true`.
3. `dp[n]` true → w concatenated hai. Trie mein sirf chhote (ya barabar length ke doosre) words hain, aur w khud nahi, toh split mein kam se kam do tukde hain.
4. Concatenated nahi tha toh w ko trie mein daalo. Concatenated words daalne ki zaroorat nahi: unke tukde pehle se trie mein hain.

Time: O(Σ L²) DP + O(N log N) sort. Space: O(T · 26).

```java
class Solution {
    private static class Node {
        Node[] next = new Node[26];
        boolean isEnd;
    }

    public List<String> findAllConcatenatedWordsInADict(String[] words) {
        String[] sorted = words.clone();
        Arrays.sort(sorted, (a, b) -> Integer.compare(a.length(), b.length()));   // shorter words first
        Node root = new Node();
        List<String> res = new ArrayList<>();
        for (String w : sorted) {
            if (w.isEmpty()) continue;
            if (canSplit(root, w)) res.add(w);     // the trie holds only other, shorter words
            else insert(root, w);                  // a concatenated word adds nothing new
        }
        return res;
    }

    private boolean canSplit(Node root, String w) {
        int n = w.length();
        boolean[] dp = new boolean[n + 1];         // dp[i]: w[0..i) splits into trie words
        dp[0] = true;
        for (int i = 0; i < n && !dp[n]; i++) {
            if (!dp[i]) continue;
            Node cur = root;
            for (int j = i; j < n; j++) {          // walk the trie from position i
                cur = cur.next[w.charAt(j) - 'a'];
                if (cur == null) break;
                if (cur.isEnd) dp[j + 1] = true;
            }
        }
        return dp[n];
    }

    private void insert(Node root, String w) {
        Node cur = root;
        for (int i = 0; i < w.length(); i++) {
            int c = w.charAt(i) - 'a';
            if (cur.next[c] == null) cur.next[c] = new Node();
            cur = cur.next[c];
        }
        cur.isEnd = true;
    }
}
```
:::

::: practice stream-of-characters
@hint
Har naye letter pe sawaal hai: "kya stream abhi kisi word pe khatam hui?" Yaani suffix match. Words ko kis direction mein trie mein daaloge taaki newest letter se peeche ki taraf chal sako?
@approach
Reversed-word trie.

1. Har word ko **ulta** karke trie mein daalo.
2. Stream ko ek StringBuilder mein jodte jao.
3. query(letter): append karo, phir stream ke aakhri letter se peeche ki taraf trie pe chalo. `isEnd` mila → true (stream us word pe khatam hai). Child null → false.
4. Walk trie ki depth (sabse lamba word, ≤ 200) se aage nahi jaata, chahe stream kitni bhi lambi ho. Infinite stream ho toh sirf aakhri maxLen letters ka circular buffer rakho.

Time: constructor O(T), har query O(maxLen). Space: O(T · 26 + queries).

```java
class StreamChecker {
    private static class Node {
        Node[] next = new Node[26];
        boolean isEnd;
    }

    private final Node root = new Node();
    private final StringBuilder stream = new StringBuilder();

    public StreamChecker(String[] words) {
        for (String w : words) {
            Node cur = root;
            for (int i = w.length() - 1; i >= 0; i--) {       // insert each word reversed
                int c = w.charAt(i) - 'a';
                if (cur.next[c] == null) cur.next[c] = new Node();
                cur = cur.next[c];
            }
            cur.isEnd = true;
        }
    }

    public boolean query(char letter) {
        stream.append(letter);
        Node cur = root;
        for (int i = stream.length() - 1; i >= 0; i--) {      // newest letter first
            cur = cur.next[stream.charAt(i) - 'a'];
            if (cur == null) return false;                     // no word ends with this suffix
            if (cur.isEnd) return true;                        // some word ends exactly at the newest letter
        }
        return false;
    }
}
```
:::

::: practice palindrome-pairs
@hint
`a + b` palindrome hai toh chhote word ka ulta bade word ke ek kinare se match karega, aur bade word ka bacha hua hissa khud palindrome hoga. Har word ko har jagah se do hisson mein todo: kaunsa hissa palindrome hona chahiye, aur kaunse hisse ka ulta list mein dhoondhna hai?
@approach
Reversed words ka HashMap (ya trie) + split.

1. `map`: har word ka **ulta** → index.
2. Har word w (index i) ko har k = 0..n pe todo: `p = w[0..k)`, `s = w[k..n)`.
   - **Case 1**: p palindrome hai aur `map` mein s hai (yaani koi word j = ulta(s)) → `words[j] + w` = ulta(s) + p + s, palindrome. Pair `(j, i)`.
   - **Case 2**: s palindrome hai aur `map` mein p hai (word j = ulta(p)) → `w + words[j]` = p + s + ulta(p). Pair `(i, j)`. Sirf `k < n` pe, kyunki k = n wala (barabar length) case doosre word ke Case 1 mein k = 0 pe already aa jaata hai.
3. `j != i` check karo (palindrome word ka ulta wahi word hai).
4. Khaali string bhi aa sakti hai: woh har palindrome word ke saath dono order mein jodi banati hai, aur upar wale cases ise apne aap pakadte hain.

Palindrome check `w` pe hi do indices se karo, substring sirf map lookup ke liye. Trie version: ulte words ka trie, aur har node pe un words ki list jinka bacha hissa palindrome hai.

Time: O(n · L²). Space: O(n · L).

```java
class Solution {
    public List<List<Integer>> palindromePairs(String[] words) {
        Map<String, Integer> reversed = new HashMap<>();          // reverse(word) -> index
        for (int i = 0; i < words.length; i++) {
            reversed.put(new StringBuilder(words[i]).reverse().toString(), i);
        }
        List<List<Integer>> res = new ArrayList<>();
        for (int i = 0; i < words.length; i++) {
            String w = words[i];
            int n = w.length();
            for (int k = 0; k <= n; k++) {
                // Case 1: w[0..k) is a palindrome, some word == reverse(w[k..n)) -> that word + w.
                if (isPal(w, 0, k - 1)) {
                    Integer j = reversed.get(w.substring(k));
                    if (j != null && j != i) res.add(List.of(j, i));
                }
                // Case 2: w[k..n) is a palindrome, some word == reverse(w[0..k)) -> w + that word.
                if (k < n && isPal(w, k, n - 1)) {
                    Integer j = reversed.get(w.substring(0, k));
                    if (j != null && j != i) res.add(List.of(i, j));
                }
            }
        }
        return res;
    }

    private boolean isPal(String s, int lo, int hi) {
        while (lo < hi) {
            if (s.charAt(lo++) != s.charAt(hi--)) return false;
        }
        return true;
    }
}
```
:::

::: quiz
@q Trie mein sirf "apple" insert hua hai. `search("app")` aur `startsWith("app")` kya return karenge?
@options
- true, true
- false, true
- true, false
- false, false
@answer 2
@explain Raasta a → p → p maujood hai, toh startsWith true. Lekin "app" pe koi word khatam nahi hota (`isEnd = false`), toh search false. Dono mein farak sirf aakhri `isEnd` check ka hai.
:::

::: quiz
@q Trie mein N = 10^5 words hain. Length P ke prefix pe `startsWith` ka time kya hai?
@options
- O(N)
- O(P)
- O(N · P)
- O(P log N)
@answer 2
@explain Root se P steps, har step ek array lookup. Words kitne bhi hon, prefix node tak ka raasta P lamba hi hai. HashSet mein yahi query O(N · P) scan hai, sorted array pe O(P log N).
:::

::: quiz
@q Words "cat", "car", "cart", "do", "dog" ek trie mein daale. Root ke alaawa kitne nodes bane?
@options
- 8
- 14
- 5
- 10
@answer 1
@explain c, ca, cat, car, cart (5) aur d, do, dog (3). "cat" aur "car" "ca" share karte hain, "cart" "car" ke neeche ek node jodta hai, aur "dog" "do" ke neeche. Total 8; bina sharing ke 3 + 3 + 4 + 2 + 3 = 15 characters hote.
:::

::: quiz
@q Tumhe URLs ka trie banana hai: uppercase, lowercase, digits, `/`, `.`, `?` sab aa sakte hain. Children ke liye kya loge?
@options
- `Node[26]` array, `c - 'a'` index
- `Map<Character, Node>`
- `Node[2]`
- Children ki zaroorat nahi, har node pe poora string
@answer 2
@explain `c - 'a'` sirf a–z ke liye 0..25 deta hai; `'/'` ya `'A'` pe negative index. Character set bada ya anjaana ho toh HashMap: sirf jo children hain unki memory. (Poora 128-size array bhi chalega, lekin har node pe 128 references, aur zyaadatar khaali.)
:::

::: quiz
@q WordDictionary mein "bat" aur "bake" hain. `search("ba.")`, `search("b...")` aur `search("b.")` ka result?
@options
- true, true, false
- true, false, false
- true, true, true
- false, true, false
@answer 1
@explain `.` exactly ek letter hai. "ba." → "bat" match. "b..." → 4 letters, "bake" match. "b." → 2 letter ka koi word nahi; "ba" node pe `isEnd = false`, toh false.
:::

::: quiz
@q Word Search II mein trie wala approach har word pe alag Word Search chalaane se tez kyun hai?
@options
- Trie grid ko sort kar deta hai
- Ek hi DFS saare words dhoondhta hai jo current raaste ka prefix share karte hain, aur jis prefix se koi word shuru nahi hota wahan turant ruk jaata hai
- Trie mein lookup O(1) hai jabki HashSet mein O(L)
- Trie ke saath recursion ki zaroorat nahi padti
@answer 2
@explain Per-word search mein "ca" wala raasta "cat", "car", "cart" ke liye teen baar dhoondha jaata hai. Trie ke saath grid ek hi baar ghoomta hai, common prefixes ek baar explore hote hain, aur mila hua word / khaali branch trie se hata dene pe search aur tez ho jaati hai.
:::

::: quiz
@q Maximum XOR ke bitwise trie mein bits ko MSB se (bit 30 se neeche) kyun process karte hain?
@options
- Kyunki Java mein bits ulte stored hote hain
- Kyunki bit k ki value `2^k` neeche ke saare bits ke total (`2^k − 1`) se badi hai, toh upar ka bit pehle jeetna greedy ko sahi banata hai
- LSB se bhi same answer aata hai, ye sirf convention hai
- Taaki trie mein nodes kam banein
@answer 2
@explain Upar ka ek bit jeetna neeche ke saare bits milake bhi nahi hara sakte, isliye har level pe "ulta bit mile toh lo" wala greedy safe hai. LSB se chaloge toh chhote bit ke liye liya gaya faisla bade bit ka nuksaan kar sakta hai.
:::

::: quiz
@q Stream of Characters mein words ko trie mein ulta karke kyun daalte hain?
@options
- Memory bachane ke liye
- Sawaal suffix ka hai (stream kisi word pe khatam hui?), toh newest letter se peeche chalna hai; ulta daalne se har word ka suffix trie ka prefix ban jaata hai
- Taaki words lexicographic order mein rahein
- Taaki duplicate words apne aap hat jaayein
@answer 2
@explain Har query pe match stream ke **end** pe chahiye. Ulte trie mein newest letter se peeche chalte ho, aur walk sabse lambe word ki length pe ruk jaata hai. Seedhe trie mein har possible start position se alag walk karna padta.
:::

::: quiz
@q Words "abc", "ab", "bc", "b" ke trie mein har node pe pass count hai (kitne words us node se guzre). "abc" ka sum of prefix scores kya hai?
@options
- 3
- 5
- 6
- 4
@answer 2
@explain Prefixes: "a" (pass 2: abc, ab), "ab" (pass 2), "abc" (pass 1). Total 2 + 2 + 1 = 5. "bc" aur "b" doosri branch mein hain, "a" ke subtree mein nahi.
:::

::: quiz
@q MapSum mein `insert("apple", 3)`, `insert("app", 2)`, phir `insert("apple", 5)` kiya. Ab `sum("ap")` kya hai?
@options
- 10
- 7
- 5
- 8
@answer 2
@explain Same key dobara aane pe value override hoti hai: "apple" ab 5 hai, "app" 2. Total 7. Agar override pe raaste mein poori val (5) jod di toh 3 + 2 + 5 = 10 aata. Isiliye sirf difference `5 − 3 = 2` jodte hain.
:::

::: drill w-trie-count-prefix
@problem
Kuch lowercase words ek trie mein insert karo. Phir har query prefix ke liye batao ki **kitne inserted words** us prefix se shuru hote hain. Word khud bhi apna prefix hai, toh "app" query mein "app" word bhi ginega.

Words: `apple, app, apply, bat, bath, ball`

| Query prefix | Output |
|---|---|
| app | 3 |
| ba | 3 |
| bat | 2 |
| cat | 0 |
@hint
Har node pe ek `prefixCount` rakho: insert karte waqt jis node se guzro, uska count `+1`. Query ka jawab = prefix ke aakhri node ka count.
@solution
Har baar poore subtree ke words ginna slow hai (O(subtree size) per query). Isliye insert ke time hi har node pe `prefixCount++` karte jao: ye node jitne words ke raaste mein aaya, utne words is prefix se shuru hote hain. Query mein bas prefix pe chalo; raasta toot gaya toh 0, warna aakhri node ka `prefixCount`. Trap: root ka count mat badhao aur mat padho, warna empty prefix wala case ulta-seedha ho jaata hai; count har **child** node pe update karo.

```java run
public class Main {
    static class Node {
        Node[] next = new Node[26];
        int prefixCount; // how many inserted words pass through this node
    }

    static Node root = new Node();

    static void insert(String word) {
        Node cur = root;
        for (char ch : word.toCharArray()) {
            int i = ch - 'a';
            if (cur.next[i] == null) cur.next[i] = new Node();
            cur = cur.next[i];
            cur.prefixCount++;
        }
    }

    static int countPrefix(String prefix) {
        Node cur = root;
        for (char ch : prefix.toCharArray()) {
            cur = cur.next[ch - 'a'];
            if (cur == null) return 0; // path breaks: no word has this prefix
        }
        return cur.prefixCount;
    }

    public static void main(String[] args) {
        for (String w : new String[]{"apple", "app", "apply", "bat", "bath", "ball"}) insert(w);
        for (String q : new String[]{"app", "ba", "bat", "cat"}) {
            System.out.println(q + " -> " + countPrefix(q));
        }
    }
}
```

```output
app -> 3
ba -> 3
bat -> 2
cat -> 0
```

Time: insert O(L), query O(P), jahan L word ki length aur P prefix ki length. Space: O(total characters) nodes, har node 26 pointers + ek int.
:::

::: drill w-trie-print-sorted
@problem
Kuch lowercase words ek trie mein daalo aur phir saare distinct words **dictionary order** (lexicographic) mein print karo, bina `Collections.sort` ke. Ek line mein ek word.

| Input words | Output (ek line mein ek) |
|---|---|
| dog, cat, car, do, cart | car, cart, cat, do, dog |
| b, a | a, b |
@hint
DFS karo, children ko `a` se `z` order mein visit karo. Kisi node pe `isEnd` true ho toh **pehle** current word print karo, phir children mein jao.
@solution
Trie mein children array index `0..25` already alphabetical hai, toh DFS jo `a` se `z` jaata hai woh words ko apne aap sorted order mein milta hai. Ek `StringBuilder` mein raasta banao: child mein jaate waqt letter append, wapas aate waqt delete (backtracking). Trap: `isEnd` wala word children se **pehle** print karna hai, kyunki "car" dictionary mein "cart" se pehle aata hai. Baad mein print kiya toh order galat ho jaayega.

```java run
public class Main {
    static class Node {
        Node[] next = new Node[26];
        boolean isEnd;
    }

    static void insert(Node root, String word) {
        Node cur = root;
        for (char ch : word.toCharArray()) {
            int i = ch - 'a';
            if (cur.next[i] == null) cur.next[i] = new Node();
            cur = cur.next[i];
        }
        cur.isEnd = true;
    }

    static void printSorted(Node node, StringBuilder path) {
        if (node.isEnd) System.out.println(path); // a word comes before its extensions
        for (int i = 0; i < 26; i++) {
            if (node.next[i] == null) continue;
            path.append((char) ('a' + i));
            printSorted(node.next[i], path);
            path.deleteCharAt(path.length() - 1); // backtrack
        }
    }

    public static void main(String[] args) {
        Node root = new Node();
        for (String w : new String[]{"dog", "cat", "car", "do", "cart"}) insert(root, w);
        printSorted(root, new StringBuilder());

        System.out.println("--");
        Node root2 = new Node();
        for (String w : new String[]{"b", "a"}) insert(root2, w);
        printSorted(root2, new StringBuilder());
    }
}
```

```output
car
cart
cat
do
dog
--
a
b
```

Time: O(total characters) insert + O(nodes) DFS. Space: O(nodes) trie + O(max word length) recursion aur StringBuilder.
:::

::: tutorial c-trie-with-counts
#### Problem (apne words mein)
Ek trie banao jo duplicate words bhi sambhale. Chaar operations chahiye:
- `insert(word)`: word ek aur baar add karo (same word do baar insert ho sakta hai).
- `countWordsEqualTo(word)`: ye exact word kitni baar stored hai.
- `countWordsStartingWith(prefix)`: kitne stored words (duplicates ginke) is prefix se shuru hote hain.
- `erase(word)`: word ki **ek** copy hata do. Maan sakte ho ki erase sirf usi word pe call hoga jo abhi stored hai (phir bhi hum safety check rakhenge).

Example: insert "apple", insert "apple", insert "app" → `countWordsEqualTo("apple")` = 2, `countWordsStartingWith("app")` = 3. Ab erase "apple" → equal = 1, startingWith("app") = 2.

Note: LeetCode pe ye "Implement Trie II" (1804) hai, lekin woh premium-only hai, isliye yahan apna version solve karte hain.

#### Brute force
`HashMap<String, Integer>` mein word → count. `countWordsEqualTo` O(L), insert/erase O(L). Lekin `countWordsStartingWith` ke liye saari keys pe `startsWith` check karna padega: O(N · L) per query. Har prefix ka alag count map rakhoge toh insert O(L²) (har prefix substring banana) aur memory bhi utni.

#### Optimal intuition
Pattern: **trie with two counters per node**.
- `endCount`: kitne words **exactly yahan khatam** hote hain. Ye `countWordsEqualTo` ka jawab hai.
- `prefixCount`: kitne words **is node se guzarte** hain. Ye `countWordsStartingWith` ka jawab hai.

insert: har child node pe `prefixCount++`, aakhri node pe `endCount++`. erase bilkul ulta: har node pe `prefixCount--`, aakhri pe `endCount--`. Isliye `isEnd` boolean ki jagah count chahiye: boolean duplicates nahi gin sakta.

Erase se pehle check karo ki word sach mein stored hai (`countWordsEqualTo(word) > 0`), warna counts negative ho jaayenge aur trie corrupt.

#### Dry run
Operations: insert "apple", insert "apple", insert "app", phir erase "apple".

| Step | Node "a" ... "app" (prefixCount) | Node "app" endCount | Node "apple" prefix / end |
|---|---|---|---|
| insert "apple" | 1 | 0 | 1 / 1 |
| insert "apple" | 2 | 0 | 2 / 2 |
| insert "app" | 3 | 1 | 2 / 2 |
| query equal("apple") | | | **2** |
| query startingWith("app") | **3** | | |
| erase "apple" | 2 | 1 | 1 / 1 |
| query equal("apple") | | | **1** |
| query startingWith("app") | **2** | | |
| erase "app" | 1 | 0 | 1 / 1 |
| query startingWith("ap") | **1** | | |
| query equal("app") | | **0** | |

#### Java code
```java run
public class Main {
    static class Trie {
        private static class Node {
            Node[] next = new Node[26];
            int prefixCount; // words passing through this node
            int endCount;    // words ending exactly at this node
        }

        private final Node root = new Node();

        void insert(String word) {
            Node cur = root;
            for (char ch : word.toCharArray()) {
                int i = ch - 'a';
                if (cur.next[i] == null) cur.next[i] = new Node();
                cur = cur.next[i];
                cur.prefixCount++;
            }
            cur.endCount++;
        }

        int countWordsEqualTo(String word) {
            Node node = find(word);
            return node == null ? 0 : node.endCount;
        }

        int countWordsStartingWith(String prefix) {
            Node node = find(prefix);
            return node == null ? 0 : node.prefixCount;
        }

        void erase(String word) {
            if (countWordsEqualTo(word) == 0) return; // not stored: erasing would make counts negative
            Node cur = root;
            for (char ch : word.toCharArray()) {
                cur = cur.next[ch - 'a'];
                cur.prefixCount--;
            }
            cur.endCount--;
        }

        private Node find(String s) {
            Node cur = root;
            for (char ch : s.toCharArray()) {
                cur = cur.next[ch - 'a'];
                if (cur == null) return null;
            }
            return cur;
        }
    }

    public static void main(String[] args) {
        Trie t = new Trie();
        t.insert("apple");
        t.insert("apple");
        t.insert("app");
        System.out.println(t.countWordsEqualTo("apple"));      // 2
        System.out.println(t.countWordsStartingWith("app"));   // 3
        t.erase("apple");
        System.out.println(t.countWordsEqualTo("apple"));      // 1
        System.out.println(t.countWordsStartingWith("app"));   // 2
        t.erase("app");
        System.out.println(t.countWordsStartingWith("ap"));    // 1
        System.out.println(t.countWordsEqualTo("app"));        // 0
        t.erase("banana");                                     // not stored: ignored
        System.out.println(t.countWordsStartingWith("a"));     // 1
    }
}
```

```output
2
3
1
2
1
0
1
```

#### Complexity
Time: har operation O(L), L = word ya prefix ki length. Space: O(total characters inserted) nodes. Erase ke baad zero-count nodes hum delete nahi karte (simple rakha hai); chaaho toh jis node ka `prefixCount` 0 ho jaaye, parent se uska pointer null kar do.

#### Common mistakes
- `isEnd` boolean rakhna: duplicate "apple" do baar insert hua toh bhi `countWordsEqualTo` 1 dega.
- `prefixCount` root pe bhi badhana aur phir child ki jagah root padhna: off-by-one jaisa galat count.
- Erase bina existence check ke: jo word stored nahi tha uske raaste ke counts negative ho jaate hain, aur baaki queries galat.
- Erase mein raasta null ho sakta hai, ye bhoolna (existence check isi se bachata hai).
:::

::: tutorial c-trie-longest-complete-word
#### Problem (apne words mein)
Words ki ek list hai. Aisa **sabse lamba** word dhoondo jiska **har prefix** bhi list mein maujood ho. Jaise "ninja" tabhi valid hai jab "n", "ni", "nin", "ninj" sab list mein hon. Agar same length ke kai valid words hain toh lexicographically sabse chhota lo. Koi valid word nahi hai toh `"None"` return karo.

| Input | Output |
|---|---|
| n, ni, nin, ninj, ninja, ninga | ninja |
| ab, bc | None |
| a, b, ab, ba | ab |

Pehle example mein "ninga" invalid hai kyunki "ning" list mein nahi hai. Doosre mein "ab" ke liye "a" chahiye, jo nahi hai.

#### Brute force
Saare words ek `HashSet` mein daalo. Har word ke liye uske saare prefixes `substring(0, k)` banake set mein check karo. Har word pe O(L) substrings, har substring banana O(L): total O(N · L²). Chalega, lekin har prefix ki nayi string ban rahi hai.

#### Optimal intuition
Pattern: **trie + end flags on the path**. Saare words trie mein insert karo. Ab kisi word ke saare prefixes list mein hain, iska matlab: trie mein us word ke raaste ka **har node `isEnd = true`** hona chahiye. Toh har word ke liye bas uske raaste pe chalo aur dekho ki har node pe `isEnd` true hai: O(L), koi substring nahi.

Answer choose karna: valid word ki length zyada ho toh le lo; length barabar ho toh `compareTo` se chhota wala.

#### Dry run
Words: n, ni, nin, ninj, ninja, ninga.

| Word | Raaste ke nodes ka isEnd | Valid? | Best ab tak |
|---|---|---|---|
| n | n: T | haan | n |
| ni | n: T, ni: T | haan | ni |
| nin | T, T, T | haan | nin |
| ninj | T, T, T, T | haan | ninj |
| ninja | T, T, T, T, T | haan | ninja |
| ninga | n: T, ni: T, nin: T, ning: **F** | nahi | ninja |

#### Java code
```java run
public class Main {
    static class Node {
        Node[] next = new Node[26];
        boolean isEnd;
    }

    static String longestCompleteWord(String[] words) {
        Node root = new Node();
        for (String w : words) {
            Node cur = root;
            for (char ch : w.toCharArray()) {
                int i = ch - 'a';
                if (cur.next[i] == null) cur.next[i] = new Node();
                cur = cur.next[i];
            }
            cur.isEnd = true;
        }
        String best = "";
        for (String w : words) {
            if (!allPrefixesPresent(root, w)) continue;
            if (w.length() > best.length() || (w.length() == best.length() && w.compareTo(best) < 0)) best = w;
        }
        return best.isEmpty() ? "None" : best;
    }

    // Every node on the word's path must end some word, including the last one.
    static boolean allPrefixesPresent(Node root, String w) {
        Node cur = root;
        for (char ch : w.toCharArray()) {
            cur = cur.next[ch - 'a'];
            if (cur == null || !cur.isEnd) return false;
        }
        return true;
    }

    public static void main(String[] args) {
        System.out.println(longestCompleteWord(new String[]{"n", "ni", "nin", "ninj", "ninja", "ninga"}));
        System.out.println(longestCompleteWord(new String[]{"ab", "bc"}));
        System.out.println(longestCompleteWord(new String[]{"a", "b", "ab", "ba"}));
    }
}
```

```output
ninja
None
ab
```

#### Complexity
Time: O(total characters), insert ek baar aur check ek baar. Space: O(total characters) trie nodes.

#### Common mistakes
- Sirf poore word ka `isEnd` check karna, beech ke prefixes ka nahi: tab "ninga" bhi valid lagega.
- Tie-break bhool jaana: "ab" aur "ba" dono length 2 ke valid hain, answer "ab" hai.
- Empty result pe `""` return kar dena jabki question `"None"` maangta hai.
- Similar LeetCode problem: Longest Word in Dictionary (720), jo isi topic ke practice set mein hai. Wahan bhi yahi idea chalta hai.
:::

::: tutorial c-trie-distinct-substrings
#### Problem (apne words mein)
Ek lowercase string `s` di hai. Uske **distinct substrings** kitne hain? Is classic version mein **empty string bhi ek substring gina jaata hai**, toh answer = (distinct non-empty substrings) + 1.

| Input | Distinct non-empty | Output (empty ke saath) |
|---|---|---|
| abab | a, b, ab, ba, aba, bab, abab = 7 | 8 |
| aaa | a, aa, aaa = 3 | 4 |
| abc | a, b, c, ab, bc, abc = 6 | 7 |

Agar tumhare question mein empty string nahi ginna, toh bas `+ 1` hata do.

#### Brute force
Saare `i, j` pairs ke liye `s.substring(i, j)` banao aur `HashSet` mein daalo. Substrings O(n²) hain aur har ek banana/hash karna O(n): total O(n³) time aur O(n³) tak memory. n = 1000 pe ye bahut bhaari hai.

#### Optimal intuition
Pattern: **har suffix trie mein insert karo**. Har substring kisi na kisi suffix ka prefix hota hai (substring `s[i..j]` = suffix `s[i..]` ka prefix). Aur trie mein har node ek **unique prefix** hai. Toh saare suffixes insert karne ke baad trie ke nodes (root ke alawa) = distinct non-empty substrings.

Alag se nodes ginne ki zaroorat nahi: insert karte waqt jab bhi **naya node banta hai**, counter `+1`. Jo node pehle se tha, woh substring pehle gin chuke. Aakhir mein empty string ke liye `+1`.

#### Dry run
`s = "abab"`, suffixes: abab, bab, ab, b.

| Suffix | Walk | Naye nodes | Count |
|---|---|---|---|
| abab | a, ab, aba, abab sab naye | 4 | 4 |
| bab | b, ba, bab sab naye | 3 | 7 |
| ab | a, ab pehle se hain | 0 | 7 |
| b | b pehle se hai | 0 | 7 |

Non-empty = 7, empty ke saath answer = 8.

#### Java code
```java run
public class Main {
    static class Node {
        Node[] next = new Node[26];
    }

    // Number of distinct substrings of s, counting the empty string too.
    static int countDistinctSubstrings(String s) {
        Node root = new Node();
        int created = 0;
        for (int start = 0; start < s.length(); start++) { // insert suffix s[start..]
            Node cur = root;
            for (int j = start; j < s.length(); j++) {
                int i = s.charAt(j) - 'a';
                if (cur.next[i] == null) {
                    cur.next[i] = new Node();
                    created++; // a brand-new node = a substring we have not seen before
                }
                cur = cur.next[i];
            }
        }
        return created + 1; // + 1 for the empty substring
    }

    public static void main(String[] args) {
        System.out.println(countDistinctSubstrings("abab"));
        System.out.println(countDistinctSubstrings("aaa"));
        System.out.println(countDistinctSubstrings("abc"));
    }
}
```

```output
8
4
7
```

#### Complexity
Time: O(n²), n suffixes aur har suffix O(n) characters. Space: O(n²) nodes worst case (jab saare substrings distinct hon, jaise "abc..."), har node 26 pointers. Bade n ke liye suffix automaton / suffix array O(n) ya O(n log n) mein karte hain, lekin interview mein trie wala answer expected hai.

#### Common mistakes
- Empty string ka `+ 1` bhool jaana, ya ulta: jab question non-empty maange tab bhi `+ 1` kar dena. Question padh ke decide karo.
- Sirf `s` ke prefixes insert karna, suffixes nahi: tab sirf prefixes ginenge, beech ke substrings chhoot jaayenge.
- Nodes ki jagah inserts gin lena: har character pe `+1` karoge toh duplicates bhi gin jaayenge (answer O(n²) hamesha).
- `HashSet<String>` wala brute force n = 1000 pe memory limit maar deta hai.
:::
