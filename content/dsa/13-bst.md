# Binary Search Trees

[Binary Trees](#/topic/dsa-12) mein tumne dekha ki zyada tar tree questions mein poora tree ghoomna padta hai: har node ek baar, O(n). Wajah simple hai: normal binary tree mein koi order nahi hota. Value 42 kahan baithi hai, ye jaanne ke liye har jagah dekhna padega.

Binary Search Tree (BST) us tree pe ek **promise** jodta hai: har node ke left mein chhoti values, right mein badi. Bas itne se do superpowers milte hain:

1. **Ek hi path pe chalna.** Value dhoondhni ho, daalni ho ya hataani ho, har node pe ek comparison karo aur left ya right chuno; doosri side ko poora ignore karo. Ye [Binary Search](#/topic/dsa-07) hi hai, bas sorted array ki jagah tree pe. Cost O(h), jahan h tree ki height hai.
2. **Inorder = sorted.** BST ka inorder traversal values ko sorted order mein deta hai. Toh "sorted array pe ye kaise karte?" wala har trick (k-th element, adjacent difference, two pointers) tree pe bhi chal jaata hai.

Is topic ke 20 ke 20 questions inhi do superpowers ke use hain. Question padhte hi khud se poochho: **"Ye ek-path wala question hai ya inorder wala?"** Aadha kaam wahin ho jaata hai.

## BST property: exact definition

Definition dhyaan se padho, kyunki interview mein sabse zyada galti yahin hoti hai:

> Har node ke liye: uske **poore left subtree** ki har value us node se chhoti hai, aur **poore right subtree** ki har value us node se badi hai. Aur left aur right subtree khud bhi BST hain.

Zor "poore subtree" pe hai. Sirf `node.left.val < node.val < node.right.val` check karna kaafi nahi. Ye tree dekho:

```text
        5
       / \
      3   8
     / \
    1   6      <- 6 > 3 is fine for its parent, but 6 > 5 and it sits in 5's LEFT subtree
```

Har parent-child pair theek lagta hai (1 < 3, 6 > 3, 3 < 5, 8 > 5), phir bhi ye BST nahi hai: 6 root 5 ke left subtree mein hai, toh use 5 se chhota hona chahiye tha. Ab is tree pe 6 search karo: root 5 se 6 bada hai, toh right jaoge; 8 se chhota hai, toh left jaoge; null. 6 tree mein hai, lekin mila nahi. Property tooti toh "doosri side ignore karo" wala faisla galat ho gaya.

Isi baat ko doosre tareeke se socho, jo aage validate mein kaam aayega: **har position ki ek allowed range hoti hai jo uske saare ancestors milke tay karte hain.** Root kuch bhi ho sakta hai: (−∞, +∞). Root 5 ke left mein gaye toh range (−∞, 5). Phir 3 ke right mein gaye toh (3, 5). Us jagah sirf 4 jaisi value baith sakti hai, 6 nahi. Har baar left jaane pe upper bound tight hota hai, right jaane pe lower bound.

### Duplicates ka kya?

Textbook definition strict hai (`<` aur `>`), yaani duplicates allowed nahi. Lekin questions alag alag conventions lete hain, aur padh ke confirm karna tumhara kaam hai:

| Convention | Kahan dikhta hai |
|---|---|
| Duplicates allowed hi nahi (strict) | Zyada tar LeetCode BST questions (values unique bataate hain); Validate BST mein duplicate = invalid; Java ka `TreeSet` |
| `left ≤ node ≤ right` jaisa loose rule | Find Mode in BST jaise questions, jo duplicates allow karte hain |
| Har value ek hi node, saath mein count | Multiset chahiye toh: `TreeMap<Integer, Integer>` (value → frequency) |

Interview mein poochh lo: "Duplicates ho sakte hain? Hain toh main unhe right side mein rakhunga." Ye chhota sa clarifying question achha signal deta hai.

Ek aur baat: values ka ek hi set kai alag shapes ke BST bana sakta hai ({1, 2, 3} ke paanch; n values ke Catalan(n), jo Unique BSTs II practice question mein generate karoge). Shape insertion order pe depend karti hai, aur wahi decide karti hai ki operations fast honge ya slow.

## Inorder traversal sorted kyun aata hai

[Binary Trees](#/topic/dsa-12) wala inorder yaad karo: left subtree, phir node, phir right subtree. BST pe iska output hamesha **sorted (increasing)** hota hai. Proof chhota sa induction hai:

- `inorder(node) = inorder(node.left) + [node.val] + inorder(node.right)`.
- Maan lo chhote subtrees ke liye claim sach hai: `inorder(node.left)` sorted hai aur uski har value `node.val` se chhoti; `inorder(node.right)` sorted hai aur har value badi.
- Teen sorted tukde, aur pehle tukde ki har value < beech wali value < teesre tukde ki har value. Jodo toh poora sorted.

Ulti direction bhi sach hai: agar kisi binary tree ka inorder **strictly increasing** hai, toh woh valid BST hai. Matlab "BST hai ya nahi" check karne ka ek tareeka hai inorder chala ke dekhna ki har value pichhli se badi hai ya nahi.

Isi wajah se BST ke bahut saare questions asal mein "sorted array ka question, tree ki shakal mein chhupa hua" hote hain:

| Question | Sorted array pe kya karte | Tree pe |
|---|---|---|
| k-th smallest | `arr[k - 1]` | Inorder chalao, k-th visit pe ruk jao |
| Minimum absolute difference | Adjacent pairs ka min difference | Inorder mein `prev` pointer rakho |
| Do values galti se swap ho gayi, theek karo | Sorted array mein 1-2 "dips" dhoondho | Inorder mein `prev.val > cur.val` wale spots |
| Two Sum | Two pointers | Inorder → list → two pointers (ya do iterators) |
| Mode (sabse frequent value) | Barabar values saath baithi hain, runs gino | Inorder mein run counting |
| Har value mein "khud se badi saari values" jodo | Suffix sum | **Reverse** inorder (right → node → left) + running sum |

Reverse inorder descending order deta hai. "Badi values pehle" chahiye toh yahi lo.

Inorder teen tareeke se likh sakte ho:

1. **Recursive + `prev` field**: sabse chhota code. Class mein ek `TreeNode prev` field rakho; visit pe `prev` se compare karo, phir `prev = node`.
2. **Iterative + explicit stack**: jab beech mein **rukna** ho (k-th pe stop) ya traversal ko **pause** karna ho (iterator). Template neeche hai.
3. **Morris traversal**: O(1) extra space, tree ko temporarily modify karke. Kabhi kabhi follow-up mein aata hai; pehle 1 aur 2 pakke karo.

```java
class InorderIterative {
    List<Integer> inorder(TreeNode root) {
        List<Integer> out = new ArrayList<>();
        Deque<TreeNode> stack = new ArrayDeque<>();
        TreeNode cur = root;
        while (cur != null || !stack.isEmpty()) {
            while (cur != null) {          // go as far left as possible, remembering the path
                stack.push(cur);
                cur = cur.left;
            }
            cur = stack.pop();             // smallest node not visited yet
            out.add(cur.val);              // "visit"
            cur = cur.right;               // now repeat the same for its right subtree
        }
        return out;
    }
}
```

Stack mein hamesha woh ancestors hote hain jinka visit abhi baaki hai. Ye picture BST iterator mein wapas aayegi.

## Search, insert, delete: ek path ka safar

### Search

Root se shuru karo. Target chhota hai toh left jao, bada hai toh right, barabar hai toh mil gaya. Null pe pahunche toh value tree mein hai hi nahi. Har step pe ek poora subtree discard hota hai, bilkul binary search ki tarah jahan har step pe aadha array discard hota tha. Ek valid BST mein 7 dhoondho:

```text
        5             at 5: 7 > 5  -> go right (skip 5's whole left subtree)
       / \            at 8: 7 < 8  -> go left  (skip 9)
      3   8           at 7: found
     / \ / \
    1  4 7  9
```

Teen comparisons, aur 1, 3, 4, 9 ko chhua tak nahi. Har step pe sirf ek direction hai, toh recursion ki jagah simple `while` loop kaafi hai: O(1) space.

### Cost: O(h), aur h kitna hai

Search, insert, delete teeno root se ek hi path pe neeche chalte hain, toh cost O(h) hai, jahan h tree ki height hai. Ab asli sawaal: h kitna hota hai?

```text
Insert order 4, 2, 6, 1, 3, 5, 7        Insert order 1, 2, 3, 4, 5, 6, 7

          4                             1
        /   \                            \
       2     6                            2
      / \   / \                            \
     1   3 5   7                            3
                                             \
  3 levels ~ log2(n)                          ... 7      7 levels = n
```

Same saat values. Left wala **balanced** hai: height lagbhag log2 n. Right wala **skewed** hai: asal mein ek linked list, height = n. Sorted data plain BST mein daalo toh hamesha skewed tree banta hai, aur real data aksar sorted hi hota hai (timestamps, auto-increment IDs).

| n | Balanced height (~log2 n) | Skewed height (n) |
|---|---|---|
| 1,000 | ~10 | 1,000 |
| 1,000,000 | ~20 | 1,000,000 |

Isliye BST complexity hamesha **O(h)** bolo, aur saath mein dono cases: "balanced pe O(log n), worst case skewed pe O(n)". Sirf "BST search O(log n) hai" bolna adhoora jawab hai, aur interviewer turant skewed case poochega.

### Insert

Insert hamesha ek **naya leaf** banata hai. Search ki tarah chalo; jahan null mile, wahi jagah hai, kyunki wahan value apne saare ancestors ki range shartein poori karti hai. Koi existing node nahi hilta.

Recursive version mein ek pattern hai jo poore topic mein dikhega: **function subtree ka (naya) root return karta hai, aur parent use assign karta hai**: `root.left = insert(root.left, val)`. Null pe `return new TreeNode(val)`, aur parent ka pointer apne aap naye node pe set ho jaata hai.

### Delete: teen cases

Delete mushkil isliye hai ki hataaya gaya node beech mein bhi ho sakta hai, aur uske neeche wale nodes ko kahin na kahin jodna padega. Pehle node dhoondho (search wala walk), phir dekho uske kitne children hain:

1. **Leaf (0 children)**: bas hata do. Parent ko `null` return karo.
2. **Ek child**: node ko uske child se replace karo, yaani parent seedha child se jud jaata hai. Ye linked list ka "node skip karo" hi hai. Valid kyun hai? Child ka poora subtree pehle se us node ki range mein tha, aur woh range parent ki range ke andar hai.
3. **Do children**: kisi ek child ko upar nahi khiska sakte. Trick: node ki **value** ko aisi value se badlo jo left subtree ki har value se badi aur right subtree ki har value se chhoti ho. Aisi do values hain:
   - **Inorder successor**: right subtree ki sabse chhoti value (right mein ek step, phir left, left, left jab tak ho sake).
   - **Inorder predecessor**: left subtree ki sabse badi value (left mein ek step, phir right, right, right).

   Successor right subtree ka minimum hai (toh right ki baaki values usse badi) aur original node se bada hai (toh left ki sab values usse chhoti). Perfect fit. Value copy karke purane successor ko right subtree se delete karo. Ye doosra delete hamesha aasaan case hai, kyunki successor ka **left child ho hi nahi sakta** (hota toh woh left child aur chhota hota, aur wahi successor kehlaata).

```text
Delete 5 (two children). Successor = min of the right subtree = 6.

        5                                   6
      /   \                               /   \
     3     8        copy 6 up            3     8
    / \   / \       ----------->        / \   / \
   2   4 6   9      delete the old 6   2   4 7   9
          \         (it has one child)
           7
```

Successor lo ya predecessor, dono sahi hain; ek choose karo aur consistently use karo. Cost: node dhoondhna O(h), aur successor usi node ke neeche wale path pe hai, toh total O(h).

::: warn
Insert aur delete ke recursive code mein sabse common bug: `insert(root.left, val);` likh dena, bina `root.left = ` ke. Naya node bana, lekin kisi se juda hi nahi. Rule: **jo function subtree badal sakta hai, woh naya subtree-root return karta hai, aur caller use assign karta hai.** Top level pe bhi yahi: tree khaali tha (root null) ya root khud delete hua, toh caller ko naya root chahiye. Isiliye LeetCode ke ye functions `TreeNode` return karte hain.
:::

### Bonus walk: floor aur ceiling

Search ka ek chhota extension interview mein bahut kaam aata hai: "x se chhoti ya barabar sabse badi value" (floor). Walk wahi hai, bas raste mein best candidate yaad rakhte jao:

```java
class BstFloor {
    // Largest value <= x in the BST, or null if every value is bigger than x.
    Integer floor(TreeNode root, int x) {
        Integer best = null;
        TreeNode cur = root;
        while (cur != null) {
            if (cur.val == x) return x;
            if (cur.val < x) {
                best = cur.val;        // a candidate; a bigger one may still exist on the right
                cur = cur.right;
            } else {
                cur = cur.left;        // too big; the answer can only be on the left
            }
        }
        return best;
    }
}
```

Ceiling (x se badi ya barabar sabse chhoti value) iska mirror image hai. Yahi `floorKey` / `ceilingKey` aage `TreeMap` mein ready-made milenge.

## Validate: range neeche bhejo

BST validate karna sabse famous BST question hai, kyunki definition ki galti yahin pakdi jaati hai. Do sahi tareeke hain.

**Tareeka 1: (low, high) range.** Upar wala "har position ki allowed range" idea, code mein. Root ko (−∞, +∞) do. Left child pe jaate waqt range `(low, node.val)`, right child pe `(node.val, high)`. Har node pe check `low < node.val < high`. Ye [Binary Trees](#/topic/dsa-12) wala top-down pattern hai: ancestors ki info parameters ke through neeche jaati hai.

**Tareeka 2: inorder strictly increasing.** `prev` mein pichhla visited node rakho aur check karo ki har value usse badi hai.

Dono O(n) time aur O(h) stack lete hain. Yahan O(h) wala shortcut nahi hai, kyunki koi bhi ek node galat ho sakta hai.

### −∞ aur +∞ kaise likhein: `Integer.MIN_VALUE` ka jaal

Pehla instinct: `valid(root, Integer.MIN_VALUE, Integer.MAX_VALUE)` aur check `node.val > low && node.val < high`. Problem: Validate BST mein node values poori int range mein ho sakti hain. Tree sirf ek node `[2147483647]` (yaani `Integer.MAX_VALUE`) ka hai, toh check `2147483647 < 2147483647` false deta hai, aur valid tree "invalid" ban jaata hai. Infinity ko ek asli value se represent kiya, aur wahi asli value input mein aa gayi.

Teen fixes:

- **`long` bounds**: `Long.MIN_VALUE` / `Long.MAX_VALUE` pass karo. Koi int value inke barabar ho hi nahi sakti.
- **`null` bounds**: `Integer low = null` ka matlab "koi bound nahi", aur check `(low == null || val > low)`. Sabse saaf, aur kisi bhi type pe chalta hai (long values ho tab bhi).
- **Bound ki jagah node pass karo**: `TreeNode lowNode`, null = no bound. Same idea.

Galat "fix": strict check ko loose kar dena. Single-node tree pass ho jaayega, lekin duplicates bhi pass hone lagenge, jo yahan invalid hain.

## Sorted data se balanced BST banana

Ulta problem: sorted array diya hai, usse **height-balanced** BST banao. Idea ek line ka hai: **middle element ko root banao.** Usse chhoti values (left half) left subtree mein jaayengi, badi (right half) right mein, toh BST property apne aap satisfied. Dono halves pe yahi recursively karo. Har level pe dono sides ke sizes mein zyada se zyada 1 ka farak hota hai, isliye tree balanced banta hai aur height lagbhag log2 n.

```text
[-10, -3, 0, 5, 9]        mid = 0 becomes the root

          0               left half  [-10, -3]: mid -10, then -3 on its right
        /   \             right half [5, 9]:    mid 5,   then 9 on its right
     -10     5
        \     \
        -3     9
```

Even length pe do middles hain; koi bhi lo, dono balanced tree dete hain (isliye LeetCode multiple answers accept karta hai). Har element ek baar node banta hai: O(n).

Iske teen variations practice mein hain:

- **Sorted array → BST**: seedha upar wala idea.
- **Sorted linked list → BST**: list mein middle tak pahunchna O(n) hai. Har level pe slow/fast se middle dhoondho toh total O(n log n). Smart O(n) tareeka: tree ko **inorder order mein banao** aur list ke nodes ek ek karke consume karo, kyunki inorder order = list ka order.
- **Unbalanced BST ko balance karo**: inorder se sorted list nikaalo, phir usse upar wala build. Total O(n).

## BST iterator: inorder ko pause karna

Maan lo caller ko BST ki values ek ek karke chahiye, sorted order mein: `next()`, `next()`, `hasNext()`... Recursion ko beech mein pause karke baad mein resume nahi kar sakte, aur poori inorder list pehle bana lo toh O(n) memory, jabki caller ko shayad sirf pehli teen values chahiye. Upar wale iterative template ke loop ko do hisson mein todo:

- **Setup (constructor)**: root se left, left, left jaate hue saare nodes stack mein daalo. Stack ka top ab sabse chhota node hai.
- **`next()`**: stack se pop karo; yahi answer hai. Return karne se pehle us node ke **right child** se shuru karke uski left spine stack mein daal do, kyunki agla chhota node wahin se aayega.
- **`hasNext()`**: stack khaali nahi hai?

Stack mein kabhi bhi ek root-to-node path se zyada nodes nahi hote, toh memory **O(h)**. Koi ek `next()` call kabhi kabhi poori left spine push karta hai (O(h)), lekin poore traversal mein har node **exactly ek baar push aur ek baar pop** hota hai. Toh n calls ka total kaam O(n), yaani per call **amortised O(1)**. Ye wahi amortised argument hai jo monotonic stack mein tha ([Stack & Queue](#/topic/dsa-10)).

Ye "controlled inorder" kai jagah kaam aata hai: k-th smallest pe jaldi ruk jaana, do BSTs ko merge karna (do iterators, merge sort ki tarah), aur Two Sum on BST O(h) space mein (ek iterator chhoti se badi taraf, ek reverse iterator badi se chhoti taraf, beech mein two pointers).

## LCA in BST: jahan raaste alag hote hain

[Binary Trees](#/topic/dsa-12) mein Lowest Common Ancestor ke liye poora tree DFS karna padta tha: O(n). BST mein values khud bata deti hain ki p aur q kis taraf hain. Root se shuru karo:

- p aur q dono current node se **chhote** → dono left subtree mein hain, toh LCA bhi wahin hai. Left jao.
- Dono **bade** → right jao.
- Warna (ek chhota aur ek bada, ya koi ek current node ke barabar) → **yahi node LCA hai.**

Kyun? Jab tak dono ek hi side hain, current node common ancestor toh hai, lekin "lowest" nahi, kyunki us side ka child bhi dono ka ancestor hai. Jis node pe raaste alag hote hain (**split point**), uske neeche ka koi bhi node sirf ek side cover karta hai, toh usse neeche koi common ancestor nahi. Aur agar current node khud p (ya q) hai, toh woh apna ancestor khud hai, kyunki LCA ki definition mein node ko apna descendant maana jaata hai.

Ek path, O(h) time, aur iterative likho toh O(1) space. Poora trace tutorial question mein hai.

## Self-balancing BSTs aur Java ka `TreeMap`

Plain BST ki kamzori skewed shape hai. **Self-balancing BSTs** har insert/delete ke baad **rotations** (O(1) pointer rearrangements jo inorder order nahi badalte) se height ko O(log n) pe rokte hain. **AVL tree** har node pe left aur right height ka farak zyada se zyada 1 rakhta hai (strict balance, search thoda tez). **Red-Black tree** red/black colors ke rules se guarantee karta hai ki sabse lamba path sabse chhote ka zyada se zyada double ho (height ≤ 2·log2(n + 1)); balance loose hai, lekin insert/delete mein kam rotations. Interview mein inhe implement karna lagbhag kabhi nahi aata; idea aur ye difference kaafi hai.

Asli kaam ki baat: **Java ka `TreeMap` aur `TreeSet` Red-Black trees hain.** Matlab balanced BST tumhe free mein mil raha hai, guaranteed O(log n) ke saath. (Java 8+ ka `HashMap` bhi kisi bucket mein entries zyada ho jaayein toh us bucket ko red-black tree mein badal deta hai; ye [HashMap internals](#/topic/java-07) mein aayega, aur TreeMap ke andar ki detail [TreeMap internals](#/topic/java-08) mein.)

| Method (`TreeMap<K, V>`) | Kya deta hai | Time |
|---|---|---|
| `put`, `get`, `remove`, `containsKey` | Normal map operations | O(log n) |
| `firstKey()`, `lastKey()` | Sabse chhoti / badi key (khaali map pe exception) | O(log n) |
| `floorKey(x)` | Sabse badi key **≤ x**, warna null | O(log n) |
| `ceilingKey(x)` | Sabse chhoti key **≥ x**, warna null | O(log n) |
| `lowerKey(x)` | Sabse badi key **< x** (strict), warna null | O(log n) |
| `higherKey(x)` | Sabse chhoti key **> x** (strict), warna null | O(log n) |
| `pollFirstEntry()`, `pollLastEntry()` | Min / max entry nikaal ke hata do | O(log n) |
| `headMap(x)` / `tailMap(x)` / `subMap(a, b)` | Keys `< x` / `≥ x` / `[a, b)` ka live **view** | View banana O(1); usmein k entries iterate karna O(log n + k) |
| `keySet()`, `entrySet()` pe loop | Sorted order mein | O(n) total |

`TreeSet` ke paas yahi methods hain bina "Key" ke: `first()`, `last()`, `floor(x)`, `ceiling(x)`, `lower(x)`, `higher(x)`, `pollFirst()`, `headSet(x)`, `tailSet(x)`, `subSet(a, b)`. Aur har `...Key` method ka ek `...Entry` version bhi hai (jaise `floorEntry(x)`) jo key ke saath value bhi deta hai.

Interview mein TreeMap/TreeSet kab nikaalna hai:

- **"Sabse paas wali value", jab data badal raha ho**: nearest ≤ x ya ≥ x chahiye, aur elements beech beech mein add/remove ho rahe hain. Sorted array + binary search sirf static data pe chalta hai (insert O(n) hai); TreeSet pe dono O(log n).
- **Intervals / bookings**: naya interval kisi existing se overlap karta hai? Sirf do neighbours check karo: `floorKey(start)` aur `ceilingKey(start)`.
- **Time-based lookup**: "timestamp t pe ya usse pehle ki latest value" = `floorEntry(t)`.
- **Sliding window jismein order chahiye**: window ka min/max/median jab elements bahar bhi nikalte hain. `PriorityQueue` arbitrary element O(n) mein hataati hai, TreeMap O(log n) mein.
- **Multiset**: `TreeSet` duplicates nahi rakhta, toh `TreeMap<Integer, Integer>` (value → count) lo, aur count 0 hone pe key `remove` karo, warna `firstKey()` "ghost" value dega.

Ek chhota example, "har nayi value ke liye ab tak dekhi gayi sabse paas wali value":

```java
class ClosestSoFar {
    // For each incoming value, the closest value seen before it (null for the first one).
    List<Integer> closest(int[] nums) {
        TreeSet<Integer> seen = new TreeSet<>();
        List<Integer> out = new ArrayList<>();
        for (int x : nums) {
            Integer lo = seen.floor(x), hi = seen.ceiling(x);     // null when there is no such value
            Integer best = lo;
            if (hi != null && (best == null || (long) hi - x < (long) x - best)) best = hi;
            out.add(best);
            seen.add(x);                                          // O(log n), keeps the set sorted
        }
        return out;
    }
}
```

Rule of thumb: sirf key se lookup chahiye → `HashMap` (O(1)). Baar baar sirf min ya max chahiye → `PriorityQueue` (agla topic, [Heap](#/topic/dsa-14)). **Order-based queries** chahiye (floor, ceiling, range, sorted iteration) aur data badal raha hai → `TreeMap` / `TreeSet`.

::: warn
`floorKey`, `ceilingKey` vagaira **`Integer` object** return karte hain, aur kuch na mile toh `null`. `int f = map.floorKey(x);` likha aur floor exist hi nahi karta, toh auto-unboxing pe `NullPointerException`. Pehle `Integer` mein lo, null check karo, phir use karo. Doosra jaal: `map.headMap(x).size()` O(log n) nahi, O(k) hai. Java ka TreeMap subtree sizes store nahi karta, isliye "x se chhote kitne elements hain" (rank) wala sawaal isse fast nahi hota; uske liye Fenwick tree ya segment tree ([Advanced](#/topic/dsa-26)) chahiye.
:::

## Agar question mein X dikhe → Y socho

| Question mein ye dikhe | Ye socho |
|---|---|
| BST mein search / insert / floor / ceiling | Root se ek path, har node pe left ya right; O(h), iterative loop |
| BST mein delete | Teen cases; do children → successor (right ka min) copy karo, phir use right se delete |
| "Valid BST hai?" | (low, high) range neeche bhejo, `long`/`null` bounds; ya inorder strictly increasing |
| k-th smallest, ya sorted order mein kuch karna | Inorder (iterative stack, k pe ruk jao) |
| k-th largest, "badi values ka sum" | Reverse inorder (right → node → left) |
| Adjacent values ka min difference, mode, duplicates gino | Inorder + `prev` pointer / run counting |
| Do nodes ki values swap ho gayi, theek karo | Inorder mein `prev.val > cur.val` spots: pehle wale ka `prev`, aakhri wale ka `cur` |
| Two Sum / target pair in BST | Inorder list + two pointers, ya HashSet, ya do iterators (O(h) space) |
| LCA in BST | Split point walk: dono chhote → left, dono bade → right, warna yahi node |
| Range [low, high] ke nodes (sum, trim, count) | Pruned DFS: `val < low` → sirf right, `val > high` → sirf left |
| Sorted array / list → balanced BST | Middle as root, recursively; list ke liye inorder-order build |
| BST ko balance karo | Inorder → sorted list → middle-as-root rebuild |
| Preorder se BST rebuild | Ek shared index + upper bound pass karo, O(n) |
| Values ek ek karke sorted order mein, lazily | BST iterator: stack mein left spine, O(h) memory |
| Binary tree mein "sabse bada / best BST subtree" | Postorder: har node se (isBST, min, max, sum) upar bhejo |
| Online data, nearest ≤ x / ≥ x, interval overlap, time-based lookup | `TreeMap` / `TreeSet` (floor, ceiling, lower, higher) |
| Sliding window jismein sorted order ya arbitrary delete chahiye | `TreeMap<value, count>` |

## Pitfalls jo BST mein sabse zyada fail karwaate hain

1. **Sirf immediate children check karna.** `left.val < node.val < right.val` har node pe sach ho, phir bhi tree invalid ho sakta hai (upar wala 5-3-6 example). Bounds poore path se aate hain.
2. **`Integer.MIN_VALUE` / `MAX_VALUE` ko infinity bana dena.** Input mein wahi value aayi toh valid tree fail. `long` ya `null` bounds lo.
3. **Naya root return/assign na karna.** `root.left = insert(root.left, val)` mein `root.left =` bhool gaye toh change kahin nahi juda. Top level pe bhi naya root return karo (khaali tree mein insert, ya root ka delete).
4. **Two-children delete mein aadha kaam.** Successor ki value copy ki, lekin purana successor node right subtree se hataya nahi: ab woh value tree mein do baar hai.
5. **O(h) ko O(log n) bol dena.** Plain BST skewed ho sakta hai. Sorted input = linked list = har operation O(n).
6. **Skewed tree pe recursion depth.** 10^4 nodes ki seedhi line pe recursion 10^4 stack frames banata hai; Java aam taur pe jhel leta hai, lekin 10^5 ke aas paas `StackOverflowError` aa sakta hai. Ek-path walks (search, insert, floor, LCA) ko **iterative** likho: aasaan bhi, O(1) space bhi.
7. **BST property use hi na karna.** Range sum ya LCA mein poora tree DFS kar diya: answer sahi, lekin BST ka fayda nahi uthaya. Har baar poochho: "kaunsi side skip kar sakta hoon?"
8. **Do `Integer` objects ko `==` se compare karna.** Jaise `floorKey` ke do results ya `Integer prev` aur `Integer best`. −128 se 127 ke bahar `==` object identity compare karta hai, value nahi, aur answer chupchaap galat aata hai. `int` mein unbox karo ya `.equals()` use karo.

::: interview
BST question pe pehle do clarifying questions poochho: "Duplicates ho sakte hain? Hain toh kis side jaayenge?" aur "Tree balanced hai, ya skewed bhi ho sakta hai?" Phir complexity hamesha O(h) mein bolo, dono cases ke saath: "balanced pe O(log n), skewed pe O(n)". Aur agar data online aa raha hai aur guaranteed O(log n) chahiye, toh bolo "production mein main `TreeMap` use karunga, jo Red-Black tree hai". Ye teen lines dikhaati hain ki tum BST ko sirf code nahi, ek data structure ki tarah samajhte ho.
:::

::: tutorial insert-into-a-binary-search-tree
#### Problem (apne words mein)
Ek BST ka root aur ek value di hai jo tree mein pehle se nahi hai. Value ko tree mein aise daalo ki tree BST hi rahe, aur root return karo. Kai valid answers ho sakte hain; koi bhi chalega. Tree khaali bhi ho sakta hai.

Example: root = `[4, 2, 7, 1, 3]`, val = 5 → `[4, 2, 7, 1, 3, 5]` (5 node 7 ka left child ban jaata hai). root = `[]`, val = 5 → `[5]`.

#### Brute force
Inorder se saari values ek sorted list mein nikaalo, `val` ko sahi jagah daalo, aur poori list se naya balanced BST bana do (middle as root). Answer valid hai, lekin O(n) time, O(n) space, aur poora tree naye nodes se dobara bana, jabki sirf ek node judna tha. Tree ki existing structure ka koi fayda nahi uthaya.

#### Optimal intuition
Pattern: **BST walk + leaf pe attach**. Search ki tarah chalo: `val` chhoti hai toh left, badi hai toh right. Jahan null mile, wahi jagah hai. Kyun? Us null tak pahunchte pahunchte har ancestor ne `val` ko sahi side bheja hai, matlab `val` apni saari ancestor-range shartein poori karti hai. Wahan leaf laga do, kisi existing node ko hilana nahi padta.

Do style:

- **Recursive**: contract "`insertIntoBST(node, val)` us subtree mein val daal ke subtree ka root return karta hai". Null mila toh naya node hi naya root hai. Warna sahi child pe recurse karo aur result **assign** karo: `root.left = insertIntoBST(root.left, val)`.
- **Iterative**: `cur` ke saath `parent` bhi track karo, kyunki loop `cur == null` pe rukta hai aur null ko kuch assign karne se tree nahi badalta. End mein `parent.left` ya `parent.right` pe naya node lagao.

#### Dry run
Tree `[4, 2, 7, 1, 3]`, val = 5:

```text
        4
       / \
      2   7
     / \
    1   3
```

| Step | cur | Comparison | Move |
|---|---|---|---|
| 1 | 4 | 5 > 4 | right |
| 2 | 7 | 5 < 7 | left, lekin 7.left = null |
| 3 | null | – | `7.left = new TreeNode(5)` |

```text
        4
       / \
      2   7
     / \  /
    1  3 5
```

Same tree pe val = 0: 4 → left (0 < 4) → 2 → left (0 < 2) → 1 → left (0 < 1) → null, toh `1.left = 0`. Har baar naya node leaf hi banta hai.

#### Java code
Recursive:

```java
class Solution {
    // Contract: inserts val into this subtree and returns the subtree's (possibly new) root.
    public TreeNode insertIntoBST(TreeNode root, int val) {
        if (root == null) return new TreeNode(val);         // empty spot found: the new node is the root here
        if (val < root.val) root.left = insertIntoBST(root.left, val);    // assign the result back
        else root.right = insertIntoBST(root.right, val);
        return root;
    }
}
```

Iterative (O(1) extra space, skewed trees pe bhi safe):

```java
class Solution {
    public TreeNode insertIntoBST(TreeNode root, int val) {
        TreeNode node = new TreeNode(val);
        if (root == null) return node;                      // empty tree: the new node is the whole tree
        TreeNode cur = root;
        while (true) {
            if (val < cur.val) {
                if (cur.left == null) { cur.left = node; break; }
                cur = cur.left;
            } else {
                if (cur.right == null) { cur.right = node; break; }
                cur = cur.right;
            }
        }
        return root;                                        // the root never changes for a non-empty tree
    }
}
```

#### Complexity
Time: O(h) — root se ek leaf tak ek path; balanced pe O(log n), skewed pe O(n). Space: recursive O(h) call stack, iterative O(1).

#### Common mistakes
- `insertIntoBST(root.left, val);` likhna bina `root.left = ` ke: naya node ban ke kho jaata hai.
- Khaali tree (`root == null`) handle na karna: iterative version mein `cur.val` pe NPE.
- Iterative mein loop `while (cur != null)` chala ke end mein `cur = new TreeNode(val)` karna: ye sirf local variable badalta hai, tree se kuch nahi judta. Parent ke pointer pe attach karna padta hai.
- Naye node ko root ya beech mein ghusaane ki koshish: zaroorat nahi. Leaf hamesha ek valid jagah hai aur sabse simple bhi.
:::

::: tutorial delete-node-in-a-bst
#### Problem (apne words mein)
Ek BST ka root aur ek `key` diya hai. Agar `key` wala node tree mein hai toh use hata do, tree BST hi rahe, aur (shayad badla hua) root return karo. `key` na mile toh tree waisa ka waisa. Follow-up: O(h) time mein karo.

Example: root = `[5, 3, 6, 2, 4, null, 7]`, key = 3 → `[5, 4, 6, 2, null, null, 7]` (doosra valid answer `[5, 2, 6, null, 4, null, 7]`). key = 0 → tree same.

#### Brute force
Inorder se sorted list nikaalo, `key` hata do, aur bachi list se naya balanced BST banao. O(n) time aur O(n) space, aur poora tree dobara bana. Ek node hataane ke liye ye bahut zyada kaam hai.

#### Optimal intuition
Pattern: **BST walk + successor replacement**. Do kaam: node dhoondhna, phir use hataana.

Dhoondhna search wala walk hai. Recursive likho toh "subtree ka naya root return karo" pattern apne aap parent ke pointer theek kar deta hai: `root.left = deleteNode(root.left, key)`.

Node mil gaya toh teen cases (concept section mein detail hai):

1. **Left child nahi hai** → right child return karo (woh null bhi ho sakta hai, toh leaf wala case bhi isi mein aa gaya).
2. **Right child nahi hai** → left child return karo.
3. **Dono hain** → inorder successor dhoondho (right mein ek step, phir left, left, left). Uski value is node mein copy karo, phir right subtree se successor ki value delete karo. Successor ka left child nahi hota, toh ye doosra delete case 1 mein hi girta hai.

Values copy karna interview mein theek hai. Agar nodes ke saath bada data juda ho ya bahar kisi ke paas node ke references hon, toh value copy ki jagah successor **node** ko hi pointers badal ke upar laate hain; idea same hai, sirf pointer work zyada hai.

#### Dry run
Tree `[5, 3, 6, 2, 4, null, 7]`, key = 3:

```text
        5
       / \
      3   6
     / \   \
    2   4   7
```

| Call | Kya hua |
|---|---|
| `deleteNode(5, 3)` | 3 < 5 → `5.left = deleteNode(3, 3)` |
| `deleteNode(3, 3)` | Mil gaya. Dono children hain. Successor: 3.right = 4, 4.left null → successor 4 |
| | `3.val = 4` (node ab 4 hai), phir `node.right = deleteNode(4, 4)` |
| `deleteNode(4, 4)` | Mil gaya, left null → return right (null). Purana 4 hat gaya |
| wapas | Node (ab 4) return hua; `5.left` = wahi node |

```text
        5
       / \
      4   6
     /     \
    2       7
```

Root delete (key = 5) pe: successor = 6 (5.right = 6, 6.left null). `5.val = 6`, phir right subtree se 6 delete: 6 ka left null hai, toh uska right (7) upar aa jaata hai. Result `[6, 3, 7, 2, 4]`. Root node wahi object hai, bas value badli.

#### Java code
```java
class Solution {
    // Contract: deletes key from this subtree and returns the subtree's (possibly new) root.
    public TreeNode deleteNode(TreeNode root, int key) {
        if (root == null) return null;                          // key not in the tree
        if (key < root.val) {
            root.left = deleteNode(root.left, key);
        } else if (key > root.val) {
            root.right = deleteNode(root.right, key);
        } else {
            if (root.left == null) return root.right;           // leaf, or only a right child
            if (root.right == null) return root.left;           // only a left child
            TreeNode succ = root.right;                         // two children: inorder successor
            while (succ.left != null) succ = succ.left;         // = minimum of the right subtree
            root.val = succ.val;                                // copy it up
            root.right = deleteNode(root.right, succ.val);      // and remove the old successor
        }
        return root;
    }
}
```

#### Complexity
Time: O(h) — node tak ek path, successor usi node ke neeche, aur successor ka delete phir usi path pe; total lagbhag 2h steps. Space: O(h) recursion stack.

#### Common mistakes
- Successor ki value copy karke purana successor delete na karna: value tree mein do baar.
- `root.right` ko hi successor maan lena: agar `root.right` ka left subtree hai, toh asli successor wahan neeche hai. Left, left, left chalna padta hai.
- Do-children case mein poore left subtree ko right subtree ke minimum ke neeche chipka dena aur right child return karna: BST valid rehta hai, lekin height bekaar mein badh jaati hai. Interviewer poochega "tree ka shape kya hua?"
- `root.left = ` / `root.right = ` assignment bhoolna, ya top level pe naya root return na karna (root khud delete ho sakta hai, jaise single-node tree).
:::

::: tutorial validate-binary-search-tree
#### Problem (apne words mein)
Ek binary tree ka root diya hai. Batao ye valid BST hai ya nahi: har node ke left subtree ki saari values usse strictly chhoti, right subtree ki saari values strictly badi, aur dono subtrees bhi valid BST. Node values poori int range mein ho sakti hain.

Example: `[2, 1, 3]` → true. `[5, 1, 4, null, null, 3, 6]` → false (4 root ke right mein hai lekin 5 se chhota). `[5, 4, 6, null, null, 3, 7]` → false (3 root ke right subtree mein hai, jabki use 5 se bada hona chahiye).

#### Brute force
Har node ke liye alag se uske left subtree ka max aur right subtree ka min nikaalo (har baar ek DFS) aur compare karo. Har node pe apne poore subtree ka scan: skewed tree pe O(n²), balanced pe O(n log n). Ek aur seedha tareeka: inorder ko list mein bharo aur check karo ki list strictly increasing hai. Woh O(n) time hai lekin O(n) extra space leta hai.

#### Optimal intuition
Pattern: **DFS with (low, high) range**. Har position ki ek allowed range hoti hai jo ancestors tay karte hain. Root ko (−∞, +∞) do. Left child mein jaate waqt upper bound `node.val` ho jaata hai, right child mein lower bound. Har node pe bas ek check: `low < node.val < high`. Ek bhi node fail hua toh poora tree invalid.

Ye immediate-children check se zyada strong kyun hai? Kyunki bound ancestors se aata hai: `[5, 4, 6, null, null, 3, 7]` mein node 3 ko range (5, 6) milti hai, sirf parent 6 ka "< 6" nahi.

Infinity ke liye `long` bounds lo (`Long.MIN_VALUE`, `Long.MAX_VALUE`), kyunki `Integer.MIN_VALUE` / `MAX_VALUE` khud valid node values hain.

Alternative: inorder strictly increasing hona chahiye. `prev` node rakho; har visit pe `node.val <= prev.val` mila toh false.

#### Dry run
Tree `[5, 4, 6, null, null, 3, 7]`:

```text
        5
       / \
      4   6
         / \
        3   7
```

| Node | Allowed range (low, high) | Check | Result |
|---|---|---|---|
| 5 | (−∞, +∞) | −∞ < 5 < +∞ | ok |
| 4 | (−∞, 5) | 4 < 5 | ok |
| 6 | (5, +∞) | 6 > 5 | ok |
| 3 | (5, 6) | 3 ≤ 5 | **fail → false** |

Immediate-children check yahan pass ho jaata (3 < 6 < 7), aur galat answer deta. Edge case `[2147483647]`: range (`Long.MIN_VALUE`, `Long.MAX_VALUE`), 2147483647 uske andar hai → true.

#### Java code
Range version:

```java
class Solution {
    public boolean isValidBST(TreeNode root) {
        return valid(root, Long.MIN_VALUE, Long.MAX_VALUE);
    }

    // Every value in this subtree must lie strictly inside (low, high).
    private boolean valid(TreeNode node, long low, long high) {
        if (node == null) return true;
        if (node.val <= low || node.val >= high) return false;
        return valid(node.left, low, node.val)          // left side: tighten the upper bound
            && valid(node.right, node.val, high);       // right side: tighten the lower bound
    }
}
```

Inorder version (`prev` node, toh koi sentinel value hi nahi chahiye):

```java
class Solution {
    private TreeNode prev = null;                        // last node visited in inorder

    public boolean isValidBST(TreeNode root) {
        if (root == null) return true;
        if (!isValidBST(root.left)) return false;
        if (prev != null && root.val <= prev.val) return false;   // must be strictly increasing
        prev = root;
        return isValidBST(root.right);
    }
}
```

#### Complexity
Time: O(n) — har node ek baar (invalid mila toh jaldi bhi ruk sakta hai). Space: O(h) recursion stack; skewed pe O(n).

#### Common mistakes
- Sirf `node.left.val < node.val < node.right.val` check karna. Ancestors ke bounds chhoot jaate hain.
- `int` bounds ke saath `Integer.MIN_VALUE` / `MAX_VALUE` ko infinity banana: `[2147483647]` ya `[-2147483648]` jaise inputs pe galat false. Inorder version mein `int prev = Integer.MIN_VALUE` mein bhi yahi bug hai.
- `<=` ki jagah `<` likhna (ya ulta): duplicates (`[2, 2, 2]`) valid ban jaate hain, jabki yahan strictly chhota/bada chahiye.
- `prev` ko `static` field banana: LeetCode ek hi JVM mein kai test cases chalata hai, aur static value pichhle test se leak ho jaati hai. Instance field rakho.
:::

::: tutorial kth-smallest-element-in-a-bst
#### Problem (apne words mein)
Ek BST aur ek number `k` diya hai (1-indexed). Tree ki k-th sabse chhoti value return karo. `k` hamesha valid hai (1 ≤ k ≤ nodes). Follow-up: agar tree baar baar badalta hai (insert/delete) aur k-th smallest baar baar poocha jaata hai, toh kaise optimise karoge?

Example: `[3, 1, 4, null, 2]`, k = 1 → 1. `[5, 3, 6, 2, 4, null, null, 1]`, k = 3 → 3.

#### Brute force
Saari values ek list mein daalo aur sort karo: O(n log n), aur BST property ka koi use nahi. Thoda better: inorder se list bharo (already sorted) aur `list.get(k - 1)`. O(n) time, O(n) space, lekin agar k = 1 hai toh bhi poora tree chala aur poori list bani.

#### Optimal intuition
Pattern: **inorder = sorted order**, aur iterative inorder ke saath **early stop**. Inorder ka har "visit" agli sabse chhoti value hai. Toh visits gino; k-th visit pe wahi answer hai, aage chalne ki zaroorat hi nahi. Iterative stack wala template isliye, kyunki usmein `return` karke beech mein rukna aasaan hai, aur kaam sirf O(h + k) hota hai: pehle left spine tak pahunchna (h), phir k visits.

Follow-up (baar baar updates + queries): har node mein uske subtree ka **size** store karo (augmented BST / order-statistic tree). Ab node pe khade hokar `leftSize = size(node.left)` dekho:

- `k ≤ leftSize` → answer left subtree mein hai, left jao.
- `k == leftSize + 1` → yahi node answer hai.
- Warna `k -= leftSize + 1` aur right jao.

Har query ek path, O(h). Insert/delete mein raste ke saare nodes ka size ±1 karo. Tree balanced rakho (Red-Black/AVL) toh sab O(log n). Java ka `TreeMap` subtree sizes nahi rakhta, isliye ye khud banana padta hai.

```java
class OrderStatisticTree {
    static class Node {
        int val, size = 1;                       // size = number of nodes in this subtree
        Node left, right;
        Node(int val) { this.val = val; }
    }

    static int size(Node n) { return n == null ? 0 : n.size; }

    // k-th smallest (1-indexed) in O(h), using the stored subtree sizes.
    static int kth(Node root, int k) {
        Node cur = root;
        while (true) {
            int leftSize = size(cur.left);
            if (k <= leftSize) cur = cur.left;
            else if (k == leftSize + 1) return cur.val;
            else { k -= leftSize + 1; cur = cur.right; }
        }
    }
}
```

#### Dry run
Tree `[5, 3, 6, 2, 4, null, null, 1]`, k = 3:

```text
          5
         / \
        3   6
       / \
      2   4
     /
    1
```

| Step | Action | Stack (bottom → top) | k after |
|---|---|---|---|
| 1 | Left spine push: 5, 3, 2, 1 | 5, 3, 2, 1 | 3 |
| 2 | Pop 1 (visit #1); 1.right null | 5, 3, 2 | 2 |
| 3 | Pop 2 (visit #2); 2.right null | 5, 3 | 1 |
| 4 | Pop 3 (visit #3) | 5 | **0 → return 3** |

Node 4, 5, 6 ko visit karne ki zaroorat hi nahi padi.

#### Java code
```java
class Solution {
    public int kthSmallest(TreeNode root, int k) {
        Deque<TreeNode> stack = new ArrayDeque<>();
        TreeNode cur = root;
        while (cur != null || !stack.isEmpty()) {
            while (cur != null) {             // push the left spine
                stack.push(cur);
                cur = cur.left;
            }
            cur = stack.pop();                // next value in sorted order
            if (--k == 0) return cur.val;     // k-th visit: done, stop early
            cur = cur.right;
        }
        return -1;                            // unreachable when 1 <= k <= number of nodes
    }
}
```

#### Complexity
Time: O(h + k) — k pops hote hain, aur har push hua node ya toh pop hota hai (zyada se zyada k) ya end mein stack pe bacha rehta hai (zyada se zyada h). Worst case O(n). Space: O(h) stack.

#### Common mistakes
- k ko 0-indexed maan lena: `--k == 0` ki jagah `k-- == 0` likha toh ek aage wala node milega.
- Recursive inorder mein counter ko method parameter (`int count`) bana dena: Java pass-by-value hai, ek call mein badla count parent tak nahi pahunchta. Instance field ya `int[]` use karo.
- Recursive version mein answer milne ke baad bhi poora tree ghoomte rehna: answer sahi, lekin early stop ka fayda gaya.
- Max-heap of size k (PriorityQueue) wala generic solution dena: O(n log k), BST order ka fayda nahi uthaya.
:::

::: tutorial lowest-common-ancestor-of-a-binary-search-tree
#### Problem (apne words mein)
Ek BST aur usi tree ke do alag nodes `p` aur `q` diye hain (dono pakka tree mein hain). Unka Lowest Common Ancestor return karo: sabse neeche wala aisa node jiske subtree mein p aur q dono hon. Ek node khud ka descendant maana jaata hai, toh p hi q ka ancestor ho sakta hai.

Example: `[6, 2, 8, 0, 4, 7, 9, null, null, 3, 5]`, p = 2, q = 8 → 6. p = 2, q = 4 → 2 (2 khud 4 ka ancestor hai).

#### Brute force
[Binary Trees](#/topic/dsa-12) wala general LCA: har node pe left aur right dono subtrees mein p/q dhoondho, jis node pe dono taraf se kuch mile woh LCA. Ya root se p aur root se q ke paths list mein nikaalo aur aakhri common node lo. Dono O(n) time, O(h) ya O(n) space, aur BST ki ordering ka koi fayda nahi.

#### Optimal intuition
Pattern: **split point walk**. Root se neeche chalo, aur har node pe sirf values compare karo:

- `p.val` aur `q.val` dono `cur.val` se chhote → dono left subtree mein → left jao.
- Dono bade → right jao.
- Warna → yahi LCA hai. Ya toh p aur q alag sides mein hain (raaste yahin alag hote hain), ya inmein se ek `cur` hi hai.

Split point se neeche koi bhi node sirf ek side cover karta hai, toh usse neeche koi common ancestor nahi ho sakta; aur split se upar wale nodes common ancestors hain par "lowest" nahi. Har step pe ek direction, toh recursion ki zaroorat nahi: simple loop, O(1) space. Condition symmetric hai, toh p < q hai ya q < p, farak nahi padta.

#### Dry run
```text
            6
          /   \
         2     8
        / \   / \
       0   4 7   9
          / \
         3   5
```

| (p, q) | Walk | LCA |
|---|---|---|
| (2, 8) | 6: 2 < 6 aur 8 > 6 → split | 6 |
| (2, 4) | 6: dono < 6 → left. 2: p == 2, "dono chhote" ya "dono bade" nahi | 2 |
| (3, 5) | 6: dono < 6 → left. 2: dono > 2 → right. 4: 3 < 4 aur 5 > 4 → split | 4 |
| (7, 9) | 6: dono > 6 → right. 8: 7 < 8 aur 9 > 8 → split | 8 |

#### Java code
```java
class Solution {
    public TreeNode lowestCommonAncestor(TreeNode root, TreeNode p, TreeNode q) {
        TreeNode cur = root;
        while (cur != null) {
            if (p.val < cur.val && q.val < cur.val) cur = cur.left;          // both on the left
            else if (p.val > cur.val && q.val > cur.val) cur = cur.right;    // both on the right
            else return cur;                         // they split here, or cur is p or q itself
        }
        return null;                                 // unreachable: p and q are in the tree
    }
}
```

#### Complexity
Time: O(h) — root se split point tak ek path. Space: O(1) — sirf ek pointer (recursive version O(h) stack leta).

#### Common mistakes
- Conditions mein `<=` / `>=` likhna: p.val == cur.val pe bhi left/right chale jaoge aur asli LCA (cur) peeche chhoot jaayega.
- Sirf `cur == p || cur == q` pe return karna aur split case bhool jaana, ya ulta.
- Ye trick plain binary tree pe lagana: wahan values se side pata nahi chalti, general DFS hi chahiye.
- Maan lena ki p < q hai aur sirf ek direction ke liye condition likhna. Input mein koi order guarantee nahi.
:::

::: practice search-in-a-binary-search-tree
@hint
Har node pe ek comparison se pata chal jaata hai ki target kis side hoga. Kya dono subtrees dekhne ki zaroorat hai?
@approach
BST walk. `cur = root` se shuru karo. Jab tak `cur` null nahi hai aur `cur.val != val`: val chhoti hai toh left, badi hai toh right. Loop ruka toh `cur` ya toh woh node hai (jiska subtree return karna hai) ya null (value tree mein nahi). Har step pe sirf ek direction hai, isliye recursion ki jagah loop: O(1) space, aur skewed tree pe stack overflow ka dar bhi nahi.

Time: O(h). Space: O(1).

```java
class Solution {
    public TreeNode searchBST(TreeNode root, int val) {
        TreeNode cur = root;
        while (cur != null && cur.val != val) {
            cur = (val < cur.val) ? cur.left : cur.right;   // the BST property picks the side
        }
        return cur;                                         // the subtree rooted at val, or null
    }
}
```
:::

::: practice convert-sorted-array-to-binary-search-tree
@hint
Root kaun ho taaki left aur right subtrees mein lagbhag barabar elements jaayein?
@approach
Middle as root. `build(lo, hi)`: `lo > hi` toh null. `mid = lo + (hi - lo) / 2` ko root banao, `[lo, mid - 1]` se left subtree aur `[mid + 1, hi]` se right subtree recursively. Har level pe dono taraf ke sizes mein zyada se zyada 1 ka farak, isliye tree height-balanced. Array sorted hai, toh left half ki saari values root se chhoti aur right half ki badi: BST property free mein. Even length pe koi bhi middle chalega.

Time: O(n) — har element ek baar node banta hai. Space: O(log n) recursion stack (output ke alaawa).

```java
class Solution {
    public TreeNode sortedArrayToBST(int[] nums) {
        return build(nums, 0, nums.length - 1);
    }

    private TreeNode build(int[] nums, int lo, int hi) {
        if (lo > hi) return null;
        int mid = lo + (hi - lo) / 2;                 // the middle element becomes the root
        TreeNode root = new TreeNode(nums[mid]);
        root.left = build(nums, lo, mid - 1);         // smaller half
        root.right = build(nums, mid + 1, hi);        // bigger half
        return root;
    }
}
```
:::

::: practice binary-search-tree-iterator
@hint
Poori inorder list pehle banaoge toh O(n) memory. Iterative inorder ka stack ek "pause button" ki tarah use ho sakta hai: stack mein kya rakhoge?
@approach
Controlled inorder. Helper `pushLeft(node)`: node se left, left, left jaate hue sab stack mein daalo. Constructor mein `pushLeft(root)`. `next()`: top pop karo (yahi sabse chhota bacha hua node hai), phir `pushLeft(node.right)`, kyunki uska successor right subtree ki left spine pe hai; node ki value return karo. `hasNext()`: stack khaali nahi hai.

Stack mein ek path se zyada kabhi nahi hota: memory O(h). Har node poore iteration mein ek baar push aur ek baar pop hota hai, toh n calls ka total O(n), yaani `next()` amortised O(1).

Time: `next()` amortised O(1), `hasNext()` O(1). Space: O(h).

```java
class BSTIterator {
    private final Deque<TreeNode> stack = new ArrayDeque<>();

    public BSTIterator(TreeNode root) {
        pushLeft(root);
    }

    public int next() {
        TreeNode node = stack.pop();         // smallest value not returned yet
        pushLeft(node.right);                // its successor lives on the right subtree's left spine
        return node.val;
    }

    public boolean hasNext() {
        return !stack.isEmpty();
    }

    private void pushLeft(TreeNode node) {
        while (node != null) {
            stack.push(node);
            node = node.left;
        }
    }
}
```
:::

::: practice construct-binary-search-tree-from-preorder-traversal
@hint
Preorder mein root sabse pehle aata hai, phir uska poora left subtree, phir right. Left subtree kab khatam hota hai? Jab pehli baar root se badi value dikhe. Is "bound" ko recursion mein pass karo.
@approach
Preorder + upper bound, ek shared index ke saath. `build(bound)`: agar array khatam ho gaya ya `pre[idx] > bound`, toh ye value is subtree ki nahi hai: null return karo (index aage mat badhao). Warna `pre[idx++]` se root banao; left subtree `build(root.val)` (values root se chhoti), right subtree `build(bound)` (root se badi, lekin parent ke bound tak). Lower bound ki zaroorat nahi, kyunki preorder order hi use sambhal leta hai. Values distinct hain aur chhoti hain (≤ 1000), toh shuru ka bound `Integer.MAX_VALUE` safe hai.

Har element ek baar consume hota hai, aur har null-return O(1) hai: total O(n). Simple alternatives: har value ko ek ek karke BST mein insert karo (O(n·h), skewed pe O(n²)); ya preorder ko sort karke inorder bana lo aur "preorder + inorder se tree" wala build (O(n log n)).

Time: O(n). Space: O(h) recursion.

```java
class Solution {
    private int idx = 0;

    public TreeNode bstFromPreorder(int[] preorder) {
        return build(preorder, Integer.MAX_VALUE);
    }

    // Builds the subtree whose values are all <= bound, consuming preorder from idx.
    private TreeNode build(int[] pre, int bound) {
        if (idx == pre.length || pre[idx] > bound) return null;   // next value belongs to an ancestor's right side
        TreeNode root = new TreeNode(pre[idx++]);
        root.left = build(pre, root.val);       // left subtree: values below root.val
        root.right = build(pre, bound);         // right subtree: values up to the inherited bound
        return root;
    }
}
```
:::

::: practice two-sum-iv-input-is-a-bst
@hint
BST ka inorder sorted array deta hai. Sorted array mein target sum wala pair kaise dhoondhte the?
@approach
Inorder + two pointers. Inorder traversal se values ek list mein bharo (sorted). Phir `i = 0`, `j = last`: sum chhota hai toh `i++`, bada hai toh `j--`, barabar toh true. `i < j` rakho taaki ek hi node do baar use na ho.

Alternatives: (1) DFS + HashSet: har node pe check karo `k - val` set mein hai ya nahi, phir `val` daalo. Ye kisi bhi binary tree pe chalta hai, O(n) time/space. (2) Follow-up "O(h) space": do BST iterators, ek ascending aur ek descending (reverse inorder), aur unhe two pointers ki tarah chalao.

Time: O(n). Space: O(n) list.

```java
class Solution {
    public boolean findTarget(TreeNode root, int k) {
        List<Integer> vals = new ArrayList<>();
        inorder(root, vals);                         // sorted, thanks to the BST property
        int i = 0, j = vals.size() - 1;
        while (i < j) {
            int sum = vals.get(i) + vals.get(j);
            if (sum == k) return true;
            if (sum < k) i++;                        // need a bigger sum
            else j--;                                // need a smaller sum
        }
        return false;
    }

    private void inorder(TreeNode node, List<Integer> vals) {
        if (node == null) return;
        inorder(node.left, vals);
        vals.add(node.val);
        inorder(node.right, vals);
    }
}
```
:::

::: practice range-sum-of-bst
@hint
Agar node ki value `low` se chhoti hai, toh uske left subtree mein kuch kaam ka ho sakta hai kya?
@approach
Pruned DFS. Null pe 0. `root.val < low` → root aur uska poora left subtree range se chhote hain, sirf right subtree ka answer lo. `root.val > high` → sirf left subtree. Warna root range mein hai: `root.val + left ka answer + right ka answer`. Plain DFS bhi sahi answer deta, lekin pruning se range ke bahar wale poore subtrees skip ho jaate hain; interviewer yahi BST-awareness dekhna chahta hai.

Time: O(n) worst case, lekin practically sirf range ke nodes aur unke boundary paths (lagbhag O(h + nodes in range)). Space: O(h).

```java
class Solution {
    public int rangeSumBST(TreeNode root, int low, int high) {
        if (root == null) return 0;
        if (root.val < low) return rangeSumBST(root.right, low, high);    // left side is even smaller: skip it
        if (root.val > high) return rangeSumBST(root.left, low, high);    // right side is even bigger: skip it
        return root.val + rangeSumBST(root.left, low, high) + rangeSumBST(root.right, low, high);
    }
}
```
:::

::: practice minimum-absolute-difference-in-bst
@hint
Sorted array mein minimum difference hamesha kinhi do **adjacent** elements ke beech hota hai. BST mein sorted order kahan milta hai?
@approach
Inorder + `prev` pointer. Inorder mein values increasing order mein aati hain, toh har node ka sabse paas wala candidate uska inorder predecessor hai. Ek `prev` field rakho; har visit pe `node.val - prev.val` se `best` update karo, phir `prev = node`. Difference hamesha non-negative hai (inorder increasing), toh `Math.abs` ki zaroorat nahi. (LeetCode 783, Minimum Distance Between BST Nodes, bilkul yahi question hai.)

Time: O(n). Space: O(h) recursion.

```java
class Solution {
    private TreeNode prev = null;
    private int best = Integer.MAX_VALUE;

    public int getMinimumDifference(TreeNode root) {
        inorder(root);
        return best;
    }

    private void inorder(TreeNode node) {
        if (node == null) return;
        inorder(node.left);
        if (prev != null) best = Math.min(best, node.val - prev.val);   // neighbours in sorted order
        prev = node;
        inorder(node.right);
    }
}
```
:::

::: practice find-mode-in-binary-search-tree
@hint
Is question mein duplicates allowed hain. Inorder mein barabar values kahan milti hain? Ek saath, lagaatar. Toh HashMap ki zaroorat hai?
@approach
Inorder run counting. Inorder non-decreasing sequence deta hai, toh barabar values ek "run" mein aati hain. Teen cheezein track karo: `prev` node, current run ki length, aur ab tak ka `maxRun`. Har visit pe: value `prev` jaisi hai toh `run++`, warna `run = 1`. `run > maxRun` toh naya record: list clear karo aur ye value daalo. `run == maxRun` toh ye value bhi mode hai, list mein jodo. HashMap wala tareeka (har value ki frequency) bhi chalta hai, lekin O(n) extra space leta hai aur BST order ka use nahi karta. Follow-up "O(1) extra space": recursion ki jagah Morris inorder.

Time: O(n). Space: O(h) recursion (output list ke alaawa).

```java
class Solution {
    private TreeNode prev = null;
    private int run = 0, maxRun = 0;
    private final List<Integer> modes = new ArrayList<>();

    public int[] findMode(TreeNode root) {
        inorder(root);
        int[] ans = new int[modes.size()];
        for (int i = 0; i < ans.length; i++) ans[i] = modes.get(i);
        return ans;
    }

    private void inorder(TreeNode node) {
        if (node == null) return;
        inorder(node.left);
        run = (prev != null && prev.val == node.val) ? run + 1 : 1;   // extend the run or start a new one
        prev = node;
        if (run > maxRun) {                 // strictly longer run: the old modes are out
            maxRun = run;
            modes.clear();
            modes.add(node.val);
        } else if (run == maxRun) {         // a tie is a mode too
            modes.add(node.val);
        }
        inorder(node.right);
    }
}
```
:::

::: practice trim-a-binary-search-tree
@hint
Agar root ki value `low` se chhoti hai, toh root aur uske left subtree ka kya hoga? Aur naya root kahan se aayega?
@approach
Pruned recursion + "naya subtree-root return karo". `trim(node)`: null pe null. `node.val < low` → node aur uska poora left subtree bahar; answer `trim(node.right)` hai. `node.val > high` → node aur right subtree bahar; answer `trim(node.left)`. Warna node rehta hai: `node.left = trim(node.left)`, `node.right = trim(node.right)`, return node. Bache hue nodes ka relative order nahi badalta, toh tree BST hi rehta hai.

Time: O(n). Space: O(h) recursion.

```java
class Solution {
    public TreeNode trimBST(TreeNode root, int low, int high) {
        if (root == null) return null;
        if (root.val < low) return trimBST(root.right, low, high);    // root and its left side are all too small
        if (root.val > high) return trimBST(root.left, low, high);    // root and its right side are all too big
        root.left = trimBST(root.left, low, high);                    // root stays: trim both sides
        root.right = trimBST(root.right, low, high);
        return root;
    }
}
```
:::

::: practice convert-bst-to-greater-tree
@hint
Har node mein "khud se badi ya barabar saari values ka sum" chahiye. Agar values ko **badi se chhoti** order mein visit karo toh?
@approach
Reverse inorder + running sum. Order: right → node → left, jo values ko descending order mein deta hai. Ek `running` sum field rakho. Har visit pe `running += node.val`, phir `node.val = running`. Jab kisi node pe pahunchte ho, `running` mein usse badi saari values pehle se judi hoti hain. Ye sorted array pe suffix sum hi hai, tree pe. (LeetCode 1038, Binary Search Tree to Greater Sum Tree, bilkul yahi hai.)

Time: O(n). Space: O(h) recursion.

```java
class Solution {
    private int running = 0;                 // sum of all values visited so far (all >= current)

    public TreeNode convertBST(TreeNode root) {
        if (root == null) return null;
        convertBST(root.right);              // bigger values first
        running += root.val;
        root.val = running;
        convertBST(root.left);
        return root;
    }
}
```
:::

::: practice recover-binary-search-tree
@hint
Sorted array mein do elements swap kar do, jaise `[1, 2, 3, 4, 5]` → `[1, 4, 3, 2, 5]`. Kitni jagah `a[i] > a[i + 1]` milta hai, aur galat elements kaun se hain?
@approach
Inorder mein swapped pair dhoondho. Inorder sorted hona chahiye tha, toh "dips" dekho jahan `prev.val > node.val`. Swapped elements door hain toh do dips milte hain (`1, 4, 3, 2, 5` mein 4 > 3 aur 3 > 2): galat nodes hain **pehle dip ka `prev`** (4) aur **aakhri dip ka `node`** (2). Swapped elements adjacent hain toh sirf ek dip (`1, 3, 2, 4`): wahi `prev` aur `node`. Code dono cases ek saath sambhal leta hai: `first` sirf pehli baar set karo, `second` har dip pe update karo. End mein dono ki values swap kar do. Follow-up "O(1) space": recursion ki jagah Morris inorder, logic same.

Time: O(n). Space: O(h) recursion.

```java
class Solution {
    private TreeNode prev = null, first = null, second = null;

    public void recoverTree(TreeNode root) {
        inorder(root);
        int tmp = first.val;                       // swap the two misplaced values back
        first.val = second.val;
        second.val = tmp;
    }

    private void inorder(TreeNode node) {
        if (node == null) return;
        inorder(node.left);
        if (prev != null && prev.val > node.val) { // a dip in what should be sorted order
            if (first == null) first = prev;       // first dip: the bigger value is out of place
            second = node;                         // last dip: the smaller value is out of place
        }
        prev = node;
        inorder(node.right);
    }
}
```
:::

::: practice balance-a-binary-search-tree
@hint
Sorted array se balanced BST banana aata hai. BST se sorted array kaise nikaaloge?
@approach
Inorder + middle-as-root rebuild. Inorder se saare **nodes** (values nahi) ek list mein daalo: list sorted hai. Phir sorted-array-to-BST wala build: `mid` node root bane, `[lo, mid - 1]` se left aur `[mid + 1, hi]` se right. Purane nodes hi reuse karo aur unke `left`/`right` naye sire se set karo, naye objects banane ki zaroorat nahi. Leaf ke pointers bhi `build` mein null set ho jaate hain, toh purane links ka kachra nahi bachta. Input skewed ho sakta hai (10^4 nodes ki line), toh recursive inorder ki depth 10^4 tak jaayegi; LeetCode pe chal jaata hai, lekin bade inputs ke liye iterative inorder lo.

Time: O(n). Space: O(n) list.

```java
class Solution {
    public TreeNode balanceBST(TreeNode root) {
        List<TreeNode> nodes = new ArrayList<>();
        inorder(root, nodes);                          // nodes in sorted order
        return build(nodes, 0, nodes.size() - 1);
    }

    private void inorder(TreeNode node, List<TreeNode> nodes) {
        if (node == null) return;
        inorder(node.left, nodes);
        nodes.add(node);
        inorder(node.right, nodes);
    }

    private TreeNode build(List<TreeNode> nodes, int lo, int hi) {
        if (lo > hi) return null;
        int mid = lo + (hi - lo) / 2;
        TreeNode root = nodes.get(mid);                // reuse the existing node
        root.left = build(nodes, lo, mid - 1);         // also overwrites the old links
        root.right = build(nodes, mid + 1, hi);
        return root;
    }
}
```
:::

::: practice convert-sorted-list-to-binary-search-tree
@hint
Middle as root wala idea hi hai, lekin list mein middle tak pahunchna O(n) hai. Kya tree ko us order mein bana sakte ho jis order mein list ke nodes aate hain?
@approach
Inorder-order build, O(n). Pehle length `n` gino. `build(lo, hi)` positions `lo..hi` se balanced BST banata hai aur list ke nodes **inorder order** mein consume karta hai: pehle left subtree banao (`build(lo, mid - 1)`, ye pehle `mid - lo` nodes kha jaata hai), ab list ka cursor exactly position `mid` pe hai, toh usse root banao aur cursor aage badhao, phir right subtree `build(mid + 1, hi)`. Positions sirf shape tay karti hain; values list se aati hain.

Simpler alternatives: list ko array mein copy karo aur sorted-array wala build (O(n) time, O(n) space); ya har level pe slow/fast se middle dhoondho (O(n log n) time, O(log n) space).

Time: O(n). Space: O(log n) recursion.

```java
class Solution {
    private ListNode cur;                           // next list node to be placed in the tree

    public TreeNode sortedListToBST(ListNode head) {
        int n = 0;
        for (ListNode p = head; p != null; p = p.next) n++;
        cur = head;
        return build(0, n - 1);
    }

    // Builds a balanced BST over list positions lo..hi, consuming nodes in inorder order.
    private TreeNode build(int lo, int hi) {
        if (lo > hi) return null;
        int mid = lo + (hi - lo) / 2;
        TreeNode left = build(lo, mid - 1);         // uses up the first (mid - lo) list nodes
        TreeNode root = new TreeNode(cur.val);      // the cursor is now exactly at position mid
        cur = cur.next;
        root.left = left;
        root.right = build(mid + 1, hi);
        return root;
    }
}
```
:::

::: practice unique-binary-search-trees-ii
@hint
Values 1..n mein se root `i` choose karo. Left subtree mein kaunsi values jaayengi aur right mein kaunsi? Dono sides ke saare possible trees ko kaise combine karoge?
@approach
Recursion over root choice. `build(lo, hi)` values `lo..hi` se bane saare BSTs ki list deta hai. `lo > hi` → ek hi "khaali tree" hai: `[null]` return karo (khaali list nahi, warna combination ka loop chalega hi nahi). Har `rootVal` from lo to hi: `lefts = build(lo, rootVal - 1)`, `rights = build(rootVal + 1, hi)`, aur har (left, right) pair ke liye `new TreeNode(rootVal, left, right)`. Subtrees alag results ke beech share hote hain; LeetCode isse accept karta hai, lekin agar caller ek tree modify kare toh doosre bhi badlenge, tab deep copy chahiye. Same `(lo, hi)` baar baar compute hota hai, toh memo bhi laga sakte ho (n ≤ 8 pe zaroorat nahi).

Trees ki sankhya Catalan number hai (n = 3 pe 5, n = 8 pe 1430), aur kaam lagbhag output size ke proportional hai.

Time: O(n · Catalan(n)) ke aas paas. Space: output ke barabar.

```java
class Solution {
    public List<TreeNode> generateTrees(int n) {
        return build(1, n);
    }

    // All BSTs whose values are exactly lo..hi.
    private List<TreeNode> build(int lo, int hi) {
        List<TreeNode> res = new ArrayList<>();
        if (lo > hi) {
            res.add(null);                                  // exactly one way to build an empty tree
            return res;
        }
        for (int rootVal = lo; rootVal <= hi; rootVal++) {
            List<TreeNode> lefts = build(lo, rootVal - 1);  // smaller values go left
            List<TreeNode> rights = build(rootVal + 1, hi); // bigger values go right
            for (TreeNode l : lefts) {
                for (TreeNode r : rights) {
                    res.add(new TreeNode(rootVal, l, r));   // subtrees are shared between results
                }
            }
        }
        return res;
    }
}
```
:::

::: practice maximum-sum-bst-in-binary-tree
@hint
Kisi node ka subtree BST hai ya nahi, ye bachchon se kaunsi info mil jaaye toh O(1) mein pata chal sakta hai? Left ka max, right ka min...
@approach
Postorder, har node se `(min, max, sum)` upar bhejo ([Binary Trees](#/topic/dsa-12) wala "return up + global answer" pattern). Null node: `min = +∞`, `max = −∞`, `sum = 0`, taaki koi bhi parent check pass kar sake. Node ka subtree BST hai agar dono children BST hain aur `left.max < node.val < right.min`. Hai toh sum = left.sum + right.sum + val; global `best` update karo; upar `(min(left.min, val), max(right.max, val), sum)` bhejo. Nahi hai toh "not a BST" signal (yahan `null`) bhejo, taaki koi ancestor bhi BST na maana jaaye. Dono children ki call pehle karo, early return nahi, kyunki BST na hone par bhi child ke andar best subtree ho sakta hai. Answer kam se kam 0 hai (khaali BST), isliye `best = 0` se shuru; saari values negative ho toh 0.

Time: O(n). Space: O(h) recursion.

```java
class Solution {
    private int best = 0;                                   // the empty BST has sum 0

    public int maxSumBST(TreeNode root) {
        post(root);
        return best;
    }

    // Returns {min, max, sum} if this subtree is a BST, or null if it is not.
    private int[] post(TreeNode node) {
        if (node == null) return new int[] {Integer.MAX_VALUE, Integer.MIN_VALUE, 0};
        int[] l = post(node.left), r = post(node.right);    // always visit both children
        if (l == null || r == null || l[1] >= node.val || node.val >= r[0]) return null;
        int sum = l[2] + r[2] + node.val;
        best = Math.max(best, sum);
        return new int[] {Math.min(l[0], node.val), Math.max(r[1], node.val), sum};
    }
}
```
:::

::: quiz
@q Level-order mein diye gaye in trees mein se kaunsa valid BST hai (strict, duplicates allowed nahi)?
@options
- [5, 3, 8, 1, 6] (6 node 3 ka right child hai)
- [5, 3, 8, 1, 4, 7, 9]
- [5, 3, 8, 1, 4, 2, 9] (2 node 8 ka left child hai)
- [5, 5, 8]
@answer 2
@explain Pehle mein 6 root 5 ke left subtree mein hai lekin 5 se bada. Teesre mein 2 root ke right subtree mein hai lekin 5 se chhota. Chauthe mein duplicate 5. Sirf doosre mein har node apne saare ancestors ki range mein hai.
:::

::: quiz
@q Ek binary tree ka inorder traversal `[1, 4, 3, 7, 9]` hai. Iske baare mein kya keh sakte ho?
@options
- Ye valid BST hai
- Ye valid BST nahi hai
- Shape dekhe bina kuch nahi keh sakte
- Valid BST hai agar root 4 ho
@answer 2
@explain Binary tree valid BST hai **agar aur sirf agar** uska inorder strictly increasing ho. Yahan 4 > 3 ek dip hai, toh shape kuch bhi ho, ye BST nahi ho sakta.
:::

::: quiz
@q Khaali plain BST (koi balancing nahi) mein 1, 2, 3, ..., n is sorted order mein insert kiye. Tree ki height aur saare inserts ka total time kya hoga?
@options
- Height ~log n, total O(n log n)
- Height n, total O(n²)
- Height n, total O(n)
- Height ~log n, total O(n)
@answer 2
@explain Har nayi value ab tak ki sabse badi hai, toh hamesha right-most leaf ke right mein judti hai: tree ek seedhi line (linked list) ban jaata hai. i-th insert i steps leta hai, total 1 + 2 + ... + n = O(n²). Isiliye self-balancing trees (TreeMap) chahiye.
:::

::: quiz
@q Do children wale node ko delete karte waqt uski value kis value se replace karein taaki BST valid rahe (phir us value ka purana node hata do)?
@options
- Right child ki value
- Right subtree ki sabse chhoti value (inorder successor)
- Right subtree ki sabse badi value
- Left child ki value
@answer 2
@explain Successor left subtree ki har value se bada aur right subtree ki baaki har value se chhota hai, toh us position pe fit hota hai. Right child ki value galat ho sakti hai: agar right child ka left subtree hai, toh usmein right child se chhoti values hain, jo ab right side mein root se chhoti ho jaayengi. (Left subtree ki sabse badi value, yaani predecessor, bhi chalti.)
:::

::: quiz
@q `TreeMap<Integer, String>` mein keys {10, 20, 30} hain. `floorKey(25)`, `higherKey(30)` aur `ceilingKey(10)` kya return karenge?
@options
- 20, null, 10
- 30, null, 20
- 20, 30, 10
- 20, exception, 20
@answer 1
@explain floor = sabse badi key ≤ 25 → 20. higher = sabse chhoti key strictly > 30 → koi nahi, toh null (exception nahi). ceiling = sabse chhoti key ≥ 10 → 10 khud, kyunki ceiling/floor barabar wali key bhi lete hain; strict versions `higherKey` / `lowerKey` hain.
:::

::: quiz
@q Ye validate function `valid(root, Integer.MIN_VALUE, Integer.MAX_VALUE)` se call hota hai. Single-node tree `[2147483647]` pe kya return karega?
```java nocheck
boolean valid(TreeNode node, int low, int high) {
    if (node == null) return true;
    if (node.val <= low || node.val >= high) return false;
    return valid(node.left, low, node.val) && valid(node.right, node.val, high);
}
```
@options
- true
- false
- ArithmeticException (overflow)
- StackOverflowError
@answer 2
@explain 2147483647 = `Integer.MAX_VALUE` = high, aur check `node.val >= high` true ho jaata hai, toh valid tree "invalid" ho gaya. Infinity ko ek asli int value se represent kiya tha. Fix: `long` bounds ya `null` bounds.
:::

::: quiz
@q BST iterator (stack mein left spine wala) ek n nodes aur height h wale tree pe banaya, aur poore tree pe `next()` n baar call kiya. Total time aur extra memory?
@options
- O(n log n) time, O(n) memory
- O(n) total time (amortised O(1) per call), O(h) memory
- O(n·h) time, O(1) memory
- O(n) time, O(n) memory
@answer 2
@explain Ek call kabhi kabhi O(h) nodes push karta hai, lekin har node poore iteration mein exactly ek baar push aur ek baar pop hota hai: total O(n). Stack mein kabhi ek root-to-node path se zyada nodes nahi hote: O(h).
:::

::: quiz
@q BST `[6, 2, 8, 0, 4, 7, 9, null, null, 3, 5]` mein p = 0 aur q = 5 ka LCA kya hai?
@options
- 6
- 2
- 4
- 0
@answer 2
@explain 6 pe: 0 aur 5 dono chhote → left. 2 pe: 0 < 2 aur 5 > 2 → raaste yahin alag hote hain, toh LCA 2. (5 node 4 ke neeche hai, lekin 0 node 4 ke subtree mein nahi.)
:::

::: quiz
@q Sorted array `[1, 2, 3, 4, 5, 6, 7]` se "middle as root" (mid = lo + (hi − lo) / 2) se BST banaya. Root aur root ke dono children kya honge?
@options
- Root 4; children 2 aur 6
- Root 1; right child 2
- Root 4; children 3 aur 5
- Root 3; children 1 aur 5
@answer 1
@explain Poore array ka middle 4. Left half [1, 2, 3] ka middle 2, right half [5, 6, 7] ka middle 6. Tree perfectly balanced banta hai: 3 levels, 7 nodes.
:::

::: quiz
@q Ye code chalne pe kya hoga?
```java nocheck
TreeMap<Integer, String> map = new TreeMap<>();
map.put(10, "a");
map.put(20, "b");
int k = map.floorKey(5);
```
@options
- k = 10
- k = 0
- NullPointerException
- k = 5
@answer 3
@explain 5 se chhoti ya barabar koi key nahi, toh `floorKey(5)` null return karta hai. Null ko `int` mein auto-unbox karne pe NullPointerException. Result ko `Integer` mein lo aur null check karo.
:::

::: drill w-bst-build
@problem
Keys ka ek array diya hai. Khaali BST se shuru karke unhe **diye gaye order mein** ek-ek karke insert karo. Duplicate key aaye toh ignore karo. Phir tree ka inorder, preorder aur height (nodes mein) print karo.

```text
keys [50, 30, 70, 20, 40, 60, 80]          50
                                         /    \
                                       30      70
                                      /  \    /  \
                                     20  40  60   80
```

| Input | Output |
|---|---|
| `[50, 30, 70, 20, 40, 60, 80]` | `inorder=[20, 30, 40, 50, 60, 70, 80] preorder=[50, 30, 20, 40, 70, 60, 80] height=3` |
| `[1, 2, 3, 4]` | `inorder=[1, 2, 3, 4] preorder=[1, 2, 3, 4] height=4` |
| `[8, 3, 8, 10, 3]` | `inorder=[3, 8, 10] preorder=[8, 3, 10] height=2` |
@hint
Root se chalo: key chhoti hai toh left, badi hai toh right. Jahan `null` mile wahi naya node lagao.
@solution
Insert = search jo `null` pe khatam hoti hai. `cur` ko root se chalao: `key < cur.val` toh left, `key > cur.val` toh right, barabar toh duplicate hai, ruk jao. Jis taraf child `null` hai wahan naya node laga do. Inorder hamesha sorted aata hai, ye BST ka sabse useful test hai. Trap: example 2 dekho. Sorted keys insert karne se tree ek line (skewed) ban jaata hai, height 4 = n, aur har operation O(n) ho jaata hai. Isliye real libraries (TreeMap) balanced trees (Red-Black) use karti hain.

```java run
import java.util.*;

public class Main {
    static class TreeNode {
        int val;
        TreeNode left, right;
        TreeNode(int v) { val = v; }
    }

    static TreeNode insert(TreeNode root, int key) {
        TreeNode node = new TreeNode(key);
        if (root == null) return node;
        TreeNode cur = root;
        while (true) {
            if (key < cur.val) {
                if (cur.left == null) { cur.left = node; break; }
                cur = cur.left;
            } else if (key > cur.val) {
                if (cur.right == null) { cur.right = node; break; }
                cur = cur.right;
            } else {
                break; // duplicate: ignore
            }
        }
        return root;
    }

    static void inorder(TreeNode n, List<Integer> out) {
        if (n == null) return;
        inorder(n.left, out);
        out.add(n.val);
        inorder(n.right, out);
    }

    static void preorder(TreeNode n, List<Integer> out) {
        if (n == null) return;
        out.add(n.val);
        preorder(n.left, out);
        preorder(n.right, out);
    }

    static int height(TreeNode n) {
        return n == null ? 0 : 1 + Math.max(height(n.left), height(n.right));
    }

    public static void main(String[] args) {
        int[][] inputs = {{50, 30, 70, 20, 40, 60, 80}, {1, 2, 3, 4}, {8, 3, 8, 10, 3}};
        for (int[] keys : inputs) {
            TreeNode root = null;
            for (int k : keys) root = insert(root, k);
            List<Integer> in = new ArrayList<>(), pre = new ArrayList<>();
            inorder(root, in);
            preorder(root, pre);
            System.out.println("inorder=" + in + " preorder=" + pre + " height=" + height(root));
        }
    }
}
```

```output
inorder=[20, 30, 40, 50, 60, 70, 80] preorder=[50, 30, 20, 40, 70, 60, 80] height=3
inorder=[1, 2, 3, 4] preorder=[1, 2, 3, 4] height=4
inorder=[3, 8, 10] preorder=[8, 3, 10] height=2
```

Time: O(h) ek insert, n inserts mein O(n·h): balanced pe O(n log n), skewed pe O(n²). Space: O(1) insert ke liye (iterative).
:::

::: drill w-bst-min-max
@problem
BST mein sabse chhoti aur sabse badi key nikalo, poora tree dekhe bina. Tree khaali nahi hai.

```text
keys [15, 10, 12, 11]        15
                            /
                          10
                            \
                             12
                            /
                          11
```

| Input (insert order) | Output |
|---|---|
| `[50, 30, 70, 20, 40, 60, 80]` | `min=20 max=80` |
| `[10]` | `min=10 max=10` |
| `[15, 10, 12, 11]` | `min=10 max=15` |
@hint
BST mein chhoti values hamesha left mein hain. Toh minimum kahan milega?
@solution
Minimum = root se left-left-left chalte raho jab tak left `null` na ho jaaye. Maximum = right-right-right. Sirf ek raasta chalna hai, toh O(h). Trap: ye maan lena ki max hamesha koi leaf hogi. Example 3 mein root ka right child hi nahi hai, toh max khud root `15` hai. Isi tarah min wala node leaf ho zaroori nahi (uska right child ho sakta hai, jaise `10` ka hai).

```java run
public class Main {
    static class TreeNode {
        int val;
        TreeNode left, right;
        TreeNode(int v) { val = v; }
    }

    static TreeNode insert(TreeNode root, int key) {
        if (root == null) return new TreeNode(key);
        if (key < root.val) root.left = insert(root.left, key);
        else if (key > root.val) root.right = insert(root.right, key);
        return root;
    }

    static int min(TreeNode root) {
        TreeNode cur = root;
        while (cur.left != null) cur = cur.left;
        return cur.val;
    }

    static int max(TreeNode root) {
        TreeNode cur = root;
        while (cur.right != null) cur = cur.right;
        return cur.val;
    }

    public static void main(String[] args) {
        int[][] inputs = {{50, 30, 70, 20, 40, 60, 80}, {10}, {15, 10, 12, 11}};
        for (int[] keys : inputs) {
            TreeNode root = null;
            for (int k : keys) root = insert(root, k);
            System.out.println("min=" + min(root) + " max=" + max(root));
        }
    }
}
```

```output
min=20 max=80
min=10 max=10
min=10 max=15
```

Time: O(h). Space: O(1).
:::

::: drill w-bst-floor
@problem
BST aur ek number `x` diya hai. **Floor** nikalo: tree ki sabse badi key jo `x` se chhoti ya barabar ho. Aisi koi key nahi hai toh `-1`.

BST keys (insert order): `[50, 30, 70, 20, 40, 60, 80]`

| Input x | Output |
|---|---|
| 45 | `floor(45) = 40` |
| 50 | `floor(50) = 50` |
| 10 | `floor(10) = -1` |
| 100 | `floor(100) = 80` |
@hint
Har node pe socho: ye value `x` se chhoti hai toh ye ek candidate hai, lekin isse behtar (bada) candidate kis taraf milega?
@solution
Root se chalo aur ek `ans = -1` rakho:
- `cur.val == x`: isse behtar kuch nahi, seedha return `x`.
- `cur.val < x`: ye valid candidate hai, `ans = cur.val`. Behtar (bada, phir bhi ≤ x) answer sirf **right** mein mil sakta hai.
- `cur.val > x`: ye bahut bada hai, aur iska poora right subtree bhi. **Left** jao.

Trap: candidate milte hi ruk jaana. `45` ke liye `30` bhi valid hai, lekin right mein `40` behtar hai, toh chalte rehna padta hai jab tak `null` na aa jaaye.

```java run
public class Main {
    static class TreeNode {
        int val;
        TreeNode left, right;
        TreeNode(int v) { val = v; }
    }

    static TreeNode insert(TreeNode root, int key) {
        if (root == null) return new TreeNode(key);
        if (key < root.val) root.left = insert(root.left, key);
        else if (key > root.val) root.right = insert(root.right, key);
        return root;
    }

    static int floor(TreeNode root, int x) {
        int ans = -1;
        TreeNode cur = root;
        while (cur != null) {
            if (cur.val == x) return x;
            if (cur.val < x) {
                ans = cur.val;    // valid candidate; a bigger one can only be on the right
                cur = cur.right;
            } else {
                cur = cur.left;   // too big, so is everything to its right
            }
        }
        return ans;
    }

    public static void main(String[] args) {
        TreeNode root = null;
        for (int k : new int[]{50, 30, 70, 20, 40, 60, 80}) root = insert(root, k);
        for (int x : new int[]{45, 50, 10, 100}) {
            System.out.println("floor(" + x + ") = " + floor(root, x));
        }
    }
}
```

```output
floor(45) = 40
floor(50) = 50
floor(10) = -1
floor(100) = 80
```

Time: O(h), ek hi raasta. Space: O(1).
:::

::: drill w-bst-ceil
@problem
BST aur ek number `x` diya hai. **Ceil** nikalo: tree ki sabse chhoti key jo `x` se badi ya barabar ho. Aisi koi key nahi hai toh `-1`.

BST keys (insert order): `[50, 30, 70, 20, 40, 60, 80]`

| Input x | Output |
|---|---|
| 45 | `ceil(45) = 50` |
| 60 | `ceil(60) = 60` |
| 85 | `ceil(85) = -1` |
| 5 | `ceil(5) = 20` |
@hint
Floor ka mirror image. Ab kaun si values candidate hain, aur unse behtar answer kis taraf hoga?
@solution
Floor ka ulta. `ans = -1` se shuru karo:
- `cur.val == x`: return `x`.
- `cur.val > x`: candidate hai, `ans = cur.val`. Isse chhota (phir bhi ≥ x) answer sirf **left** mein ho sakta hai.
- `cur.val < x`: bahut chhota, **right** jao.

Trap: floor ka code copy karke sirf comparison palatna aur direction palatna bhool jaana. Rule yaad rakho: candidate mila toh us taraf jao jahan **x ke paas** wali values hain.

```java run
public class Main {
    static class TreeNode {
        int val;
        TreeNode left, right;
        TreeNode(int v) { val = v; }
    }

    static TreeNode insert(TreeNode root, int key) {
        if (root == null) return new TreeNode(key);
        if (key < root.val) root.left = insert(root.left, key);
        else if (key > root.val) root.right = insert(root.right, key);
        return root;
    }

    static int ceil(TreeNode root, int x) {
        int ans = -1;
        TreeNode cur = root;
        while (cur != null) {
            if (cur.val == x) return x;
            if (cur.val > x) {
                ans = cur.val;    // valid candidate; a smaller one can only be on the left
                cur = cur.left;
            } else {
                cur = cur.right;  // too small
            }
        }
        return ans;
    }

    public static void main(String[] args) {
        TreeNode root = null;
        for (int k : new int[]{50, 30, 70, 20, 40, 60, 80}) root = insert(root, k);
        for (int x : new int[]{45, 60, 85, 5}) {
            System.out.println("ceil(" + x + ") = " + ceil(root, x));
        }
    }
}
```

```output
ceil(45) = 50
ceil(60) = 60
ceil(85) = -1
ceil(5) = 20
```

Time: O(h). Space: O(1).
:::

::: drill w-bst-succ-pred
@problem
BST aur ek `key` di hai (key tree mein ho bhi sakti hai, nahi bhi). Nikalo:
- **Inorder successor**: tree ki sabse chhoti key jo `key` se **strictly badi** ho
- **Inorder predecessor**: tree ki sabse badi key jo `key` se **strictly chhoti** ho

Na mile toh `-1`.

BST keys (insert order): `[50, 30, 70, 20, 40, 60, 80]`

| Input key | Output |
|---|---|
| 40 | `key=40 pred=30 succ=50` |
| 50 | `key=50 pred=40 succ=60` |
| 20 | `key=20 pred=-1 succ=30` |
| 80 | `key=80 pred=70 succ=-1` |
| 65 (tree mein nahi) | `key=65 pred=60 succ=70` |
@hint
Ye ceil aur floor jaisa hi hai, bas equal ko candidate mat maano. Inorder array banane ki zaroorat nahi.
@solution
Brute force: inorder list banao (sorted) aur key ke just pehle/baad wala lo, O(n). Better: ek walk, O(h).
- **Successor**: `cur.val > key` toh candidate (`succ = cur.val`) aur left jao (chhota candidate dhoondo); warna (`<=`) right jao.
- **Predecessor**: `cur.val < key` toh candidate aur right jao; warna (`>=`) left jao.

Trap: equal ko candidate maan lena. `key=50` pe successor `50` nahi, `60` hai. Isliye comparison strict hai aur equal wale case mein bhi walk aage badhti hai. Ye approach tab bhi chalta hai jab key tree mein nahi hai (example 5).

```java run
public class Main {
    static class TreeNode {
        int val;
        TreeNode left, right;
        TreeNode(int v) { val = v; }
    }

    static TreeNode insert(TreeNode root, int key) {
        if (root == null) return new TreeNode(key);
        if (key < root.val) root.left = insert(root.left, key);
        else if (key > root.val) root.right = insert(root.right, key);
        return root;
    }

    static int successor(TreeNode root, int key) {
        int succ = -1;
        TreeNode cur = root;
        while (cur != null) {
            if (cur.val > key) {
                succ = cur.val;   // strictly bigger: candidate, try smaller ones on the left
                cur = cur.left;
            } else {
                cur = cur.right;  // equal or smaller: the answer is on the right
            }
        }
        return succ;
    }

    static int predecessor(TreeNode root, int key) {
        int pred = -1;
        TreeNode cur = root;
        while (cur != null) {
            if (cur.val < key) {
                pred = cur.val;   // strictly smaller: candidate, try bigger ones on the right
                cur = cur.right;
            } else {
                cur = cur.left;
            }
        }
        return pred;
    }

    public static void main(String[] args) {
        TreeNode root = null;
        for (int k : new int[]{50, 30, 70, 20, 40, 60, 80}) root = insert(root, k);
        for (int key : new int[]{40, 50, 20, 80, 65}) {
            System.out.println("key=" + key + " pred=" + predecessor(root, key) + " succ=" + successor(root, key));
        }
    }
}
```

```output
key=40 pred=30 succ=50
key=50 pred=40 succ=60
key=20 pred=-1 succ=30
key=80 pred=70 succ=-1
key=65 pred=60 succ=70
```

Time: O(h) dono ke liye. Space: O(1).
:::

::: drill w-bst-count-range
@problem
BST aur ek range `[lo, hi]` (dono inclusive) di hai. Kitni keys is range mein hain? Jo subtrees range se poore bahar hain unhe chhuna bhi nahi hai.

BST keys (insert order): `[50, 30, 70, 20, 40, 60, 80]`

| Input range | Output |
|---|---|
| [25, 65] | `[25, 65] -> 4` (30, 40, 50, 60) |
| [10, 20] | `[10, 20] -> 1` |
| [81, 90] | `[81, 90] -> 0` |
| [0, 100] | `[0, 100] -> 7` |
@hint
Agar node ki value `lo` se chhoti hai, toh uske left subtree mein kya range ke andar kuch ho sakta hai?
@solution
Teen case:
- `node.val < lo`: node aur uska **poora left subtree** range se chhote hain. Sirf right mein jao.
- `node.val > hi`: node aur poora right subtree bade hain. Sirf left mein jao.
- Warna node range mein hai: `1 + left ka count + right ka count`.

Ye **pruning** hai: BST order ki wajah se poore subtrees skip ho jaate hain. Trap: har node pe dono taraf recurse karna (normal binary tree jaisa). Answer sahi aayega lekin O(n) lagega, aur interviewer yahi dekhna chahta hai ki tumne BST property use ki ya nahi.

```java run
public class Main {
    static class TreeNode {
        int val;
        TreeNode left, right;
        TreeNode(int v) { val = v; }
    }

    static TreeNode insert(TreeNode root, int key) {
        if (root == null) return new TreeNode(key);
        if (key < root.val) root.left = insert(root.left, key);
        else if (key > root.val) root.right = insert(root.right, key);
        return root;
    }

    static int countInRange(TreeNode node, int lo, int hi) {
        if (node == null) return 0;
        if (node.val < lo) return countInRange(node.right, lo, hi); // left side is even smaller
        if (node.val > hi) return countInRange(node.left, lo, hi);  // right side is even bigger
        return 1 + countInRange(node.left, lo, hi) + countInRange(node.right, lo, hi);
    }

    public static void main(String[] args) {
        TreeNode root = null;
        for (int k : new int[]{50, 30, 70, 20, 40, 60, 80}) root = insert(root, k);
        int[][] ranges = {{25, 65}, {10, 20}, {81, 90}, {0, 100}};
        for (int[] r : ranges) {
            System.out.println("[" + r[0] + ", " + r[1] + "] -> " + countInRange(root, r[0], r[1]));
        }
    }
}
```

```output
[25, 65] -> 4
[10, 20] -> 1
[81, 90] -> 0
[0, 100] -> 7
```

Time: O(h + k), k = range ke andar wali keys. Space: O(h) recursion stack.
:::

::: tutorial c-largest-bst
#### Problem (apne words mein)
Ek normal binary tree diya hai (BST nahi). Uska woh **subtree** dhoondho jo khud ek valid BST ho (strictly: left < node < right, poore subtree ke level pe) aur jismein sabse zyada nodes hon. Us subtree ka size return karo. Subtree = koi node + uske **saare** descendants.

```text
[50, 30, 60, 5, 20, 45, 70, null, null, null, null, null, null, 65, 80]

            50
          /    \
        30      60
       /  \    /  \
      5   20  45   70
                  /  \
                 65   80
```

Example: upar wala tree → `5`. `60` wala subtree (45, 60, 65, 70, 80) valid BST hai. `30` wala nahi (20 right mein hai lekin 30 se chhota), isliye poora tree bhi nahi.

LeetCode 1373 (Maximum Sum BST in Binary Tree) isi ka cousin hai: wahan BST subtree ka **sum** maximize karna hai, yahan **size**. Technique bilkul same hai, bas return mein size ki jagah sum.

#### Brute force
Har node ke liye check karo ki uska subtree BST hai ya nahi (range `(min, max)` pass karke validate), aur hai toh uske nodes gino. Har check O(n), n nodes → **O(n²)**. Problem ye hai ki ek hi subtree baar-baar validate hota hai.

#### Optimal intuition
Pattern: **postorder with (min, max, size)**. Kisi node pe BST decide karne ke liye neeche se bas teen cheezein chahiye:
- left subtree BST hai, aur uski **max** < `node.val`
- right subtree BST hai, aur uski **min** > `node.val`

Toh har subtree upar ek `Info(min, max, size)` bheje. Do chaalaak tricks:
- **null** ke liye `(min = +∞, max = -∞, size = 0)`. Isse `left.max < node.val < right.min` khaali child ke saath hamesha true hota hai, alag se null check nahi chahiye.
- Agar subtree BST **nahi** hai, toh `(min = -∞, max = +∞, size = max(left.size, right.size))` bhejo. Ye range kisi bhi parent ki condition fail kar degi, toh upar koi BST nahi banega. Aur `size` mein ab tak ka best answer upar jaata rehta hai.

Valid case mein: `min = min(node.val, left.min)`, `max = max(node.val, right.max)`, `size = left.size + right.size + 1`. Root ka `size` hi answer hai.

#### Dry run
Upar wala tree, postorder:

| Node | left (min, max, size) | right (min, max, size) | BST? | Return |
|---|---|---|---|---|
| 5 | null | null | haan | (5, 5, 1) |
| 20 | null | null | haan | (20, 20, 1) |
| 30 | (5, 5, 1) | (20, 20, 1) | 5 < 30 haan, 30 < 20 **nahi** | (-∞, +∞, 1) |
| 45 | null | null | haan | (45, 45, 1) |
| 65 | null | null | haan | (65, 65, 1) |
| 80 | null | null | haan | (80, 80, 1) |
| 70 | (65, 65, 1) | (80, 80, 1) | 65 < 70 < 80 | (65, 80, 3) |
| 60 | (45, 45, 1) | (65, 80, 3) | 45 < 60 < 65 | (45, 80, 5) |
| 50 | (-∞, +∞, 1) | (45, 80, 5) | +∞ < 50 nahi | (-∞, +∞, **5**) |

Answer 5.

#### Java code
```java run
import java.util.*;

public class Main {
    static class TreeNode {
        int val;
        TreeNode left, right;
        TreeNode(int v) { val = v; }
    }

    // What a subtree reports to its parent.
    static class Info {
        long min, max;
        int size; // if the subtree is a BST: its size; otherwise: the largest BST size found inside it
        Info(long min, long max, int size) { this.min = min; this.max = max; this.size = size; }
    }

    static TreeNode build(Integer[] a) {
        if (a.length == 0 || a[0] == null) return null;
        TreeNode root = new TreeNode(a[0]);
        Queue<TreeNode> parents = new ArrayDeque<>();
        parents.add(root);
        int i = 1;
        while (!parents.isEmpty() && i < a.length) {
            TreeNode p = parents.poll();
            if (i < a.length && a[i] != null) { p.left = new TreeNode(a[i]); parents.add(p.left); }
            i++;
            if (i < a.length && a[i] != null) { p.right = new TreeNode(a[i]); parents.add(p.right); }
            i++;
        }
        return root;
    }

    static Info solve(TreeNode node) {
        if (node == null) return new Info(Long.MAX_VALUE, Long.MIN_VALUE, 0); // empty: fits under any parent
        Info l = solve(node.left);
        Info r = solve(node.right);
        if (l.max < node.val && node.val < r.min) {
            return new Info(Math.min(node.val, l.min), Math.max(node.val, r.max), l.size + r.size + 1);
        }
        // Not a BST: a range no parent can satisfy, and pass up the best size seen so far.
        return new Info(Long.MIN_VALUE, Long.MAX_VALUE, Math.max(l.size, r.size));
    }

    static int largestBst(TreeNode root) {
        return solve(root).size;
    }

    public static void main(String[] args) {
        Integer[][] trees = {
            {50, 30, 60, 5, 20, 45, 70, null, null, null, null, null, null, 65, 80},
            {5, 2, 4, 1, 3},
            {2, 1, 3},
            {10, 5, 15, null, null, 6, 20}
        };
        for (Integer[] a : trees) System.out.println(largestBst(build(a)));
    }
}
```

```output
5
3
3
3
```

Example 2 `[5, 2, 4, 1, 3]`: `2` ka subtree (1, 2, 3) BST hai, lekin `5` ka right child `4` chhota hai, toh answer 3. Example 4 `[10, 5, 15, null, null, 6, 20]` sabse important hai: har node apne direct children ke saath sahi lagta hai, lekin `6` root `10` ke right subtree mein hai aur `10` se chhota hai. Toh poora tree BST nahi hai, answer `15` wala subtree (6, 15, 20) = 3.

#### Complexity
Time: O(n), har node ek baar, constant kaam. Space: O(h) recursion stack.

#### Common mistakes
- Sirf direct children compare karna (`left.val < node.val < right.val`). Example 4 isi galti ko pakadta hai: poore left subtree ka **max** aur poore right subtree ka **min** compare karna hota hai.
- Invalid subtree ke liye size 0 bhej dena. Andar ka best BST size kho jaata hai, isliye `max(l.size, r.size)` upar bhejo.
- Sentinels ke liye `int` ke `MIN_VALUE`/`MAX_VALUE` lena jab node values bhi wahi ho sakti hain. `long` sentinels safe hain.
- Duplicates ko allowed maan lena (`<=`). Strict BST mein equal key left ya right mein nahi aa sakti; problem ka rule pehle confirm karo.
:::
