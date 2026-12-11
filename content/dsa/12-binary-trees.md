# Binary Trees

Ab tak ke saare data structures **linear** the: har element ke baad ek hi "agla" element, toh ek loop kaafi tha. Tree mein ek node ke baad **do** raaste hain, left aur right, aur "agla kaunsa?" ka ek jawab nahi hai. Yahan se recursion tumhara main hathiyaar ban jaata hai.

Interview mein trees sabse zyada poochhe jaane wale topics mein se hain. Ek 10 line ke tree question mein interviewer dekh leta hai ki tumhe recursion pe bharosa hai ya nahi, base case (`null`) sahi pakadte ho ya nahi, aur kya tum saaf bol paate ho ki "is node ko left se kya chahiye, right se kya chahiye, aur ye upar kya bhejega". Achhi khabar: is topic ke 45 questions ke peeche sirf paanch-chhe templates hain. Goal unhe itna pakka karna hai ki naya question padhte hi tum bol sako "ye return-up hai", "ye global answer wala hai" ya "ye BFS level wala hai".

Shuru karne se pehle [Recursion Basics](#/topic/dsa-08) ke do sections dobara dekh lo: "Leap of faith" aur "Answer wapas laane ke teen tareeke". Is topic ka har pattern unhi pe khada hai.

## Vocabulary: root, leaf, depth aur height

Ek node sabse upar hota hai (**root**), aur baaki har node exactly ek **parent** se juda hota hai. Binary tree mein har node ke zyada se zyada do **children** hote hain: `left` aur `right`. Kuch aur shabd:

- **Leaf**: jiska koi child nahi. Baaki sab **internal nodes** hain.
- **Subtree**: koi bhi node aur uske neeche ka sab kuch. Har node apne subtree ka root hai, aur recursion ki chaabi yahi hai.
- **Ancestor / descendant**: root se kisi node tak ke raaste pe pade saare nodes uske ancestors hain.
- **Edges**: n nodes ke tree mein exactly n − 1 edges (har non-root node ka apne parent tak ek), aur koi cycle nahi.

Ab woh do shabd jinhe log sabse zyada mix karte hain:

- **Depth (node ki)**: root se us node tak kitne edges. Upar se neeche naapte hain. Root ki depth 0.
- **Height (node ki)**: us node se uske neeche ki sabse door wali leaf tak kitne edges. Neeche se upar naapte hain. Leaf ki height 0.
- **Tree ki height** = root ki height = sabse gehri leaf ki depth. **Level** aam taur pe depth ka hi doosra naam hai (kuch log level 1 se ginte hain).

```text
            1            depth 0, height 3
          /   \
         2     3         depth 1  (2: height 2, 3: height 0, a leaf)
        / \
       4   5             depth 2  (4: height 0, 5: height 1)
            \
             6           depth 3, height 0
```

Ek farak aage bahut kaam aayega: depth root se neeche jaate hue pata chalti hai, isliye use **parameter** ki tarah neeche bhejte hain. Height bachchon ke jawab se banti hai, isliye use **return value** se upar laate hain.

::: warn
LeetCode har jagah edges nahi ginta. "Maximum Depth of Binary Tree" mein **nodes** gine jaate hain (ek node wale tree ki depth 1), jabki "Diameter of Binary Tree" mein **edges**. Har question mein pehle ye tay karo ki count nodes ka hai ya edges ka. Tree questions ke aadhe off-by-one bugs yahin se aate hain.
:::

### Tree ke shapes

| Naam | Matlab | Kahan milta hai |
|---|---|---|
| Full (strict) | Har node ke 0 ya 2 children, 1 kabhi nahi | Expression trees, Huffman tree |
| Complete | Aakhri level ke alaawa saare levels poore bhare; aakhri level left se bharta hai | Heap (array mein store hota hai, [Heap](#/topic/dsa-14) topic) |
| Perfect | Har internal node ke 2 children aur saari leaves ek hi level pe | Ideal case; height h pe 2^(h+1) − 1 nodes |
| Balanced (height-balanced) | Har node pe left aur right subtree ki height ka farak ≤ 1 | AVL, Red-Black tree (Java ka `TreeMap`) |
| Degenerate / skewed | Har node ka sirf ek child; tree asal mein linked list hai | Sorted data ko seedha BST mein daalo toh yahi banta hai |

Balanced tree mein height lagbhag log₂ n hoti hai (10^6 nodes pe sirf ~20), skewed tree mein n − 1. Isliye tree algorithms ki complexity **height h** ke terms mein boli jaati hai, phir dono extremes batate hain. Aur perfect tree ke aakhri level pe lagbhag **aadhe** nodes hote hain, toh BFS ki queue bhi O(n) tak ja sakti hai.

## LeetCode ka `TreeNode` aur array format

LeetCode har tree question mein ye class deta hai. Tumhe likhni nahi padti, bas use karni hai:

```java
class TreeNode {
    int val;
    TreeNode left;
    TreeNode right;
    TreeNode() {}
    TreeNode(int val) { this.val = val; }
    TreeNode(int val, TreeNode left, TreeNode right) {
        this.val = val;
        this.left = left;
        this.right = right;
    }
}
```

Ismein **parent pointer nahi hai**: tum sirf neeche ja sakte ho. "Upar" jaana pade (distance K wale nodes, ancestor dhoondhna) toh ya recursion ki return value se jawab upar laao, ya pehle parent map banao. Dono aage dekhenge.

### Tree ko text mein draw karna

Interview mein shared doc pe code se pehle tree draw karo. `/` aur `\` kaafi hain:

```text
      3
     / \
    9   20
       /  \
      15   7
```

### LeetCode ka level-order array format

LeetCode input aise deta hai: `[3,9,20,null,null,15,7]`. Ye upar wala tree hai, **level order** mein (upar se neeche, har level left se right), aur jahan child nahi hai wahan `null`. Isse padhne ke rules:

1. Pehla element root hai.
2. Ek queue socho jismein woh nodes hain jinke children abhi assign hone baaki hain. Array ke agle do elements queue ke front wale node ke `left` aur `right` hain.
3. `null` node ke apne children ke slots **nahi hote**. Isliye heap wala formula (index i ke children 2i + 1 aur 2i + 2) yahan kaam nahi karta.
4. End ke faltu `null` kaat diye jaate hain.

Example `[1,null,2,3]`:

```text
1          -> root is 1
null, 2    -> children of 1: left = null, right = 2
3          -> children of 2: left = 3, right = (array ended, so null)

    1
     \
      2
     /
    3
```

Aur `[1,2,3,null,4,null,5]`: 1 ke children 2 aur 3; 2 ke children null aur 4; 3 ke children null aur 5.

```text
      1
     / \
    2   3
     \   \
      4   5
```

IntelliJ mein apne solutions test karne ke liye ye chhota builder rakh lo. Ye exactly upar wale rules follow karta hai:

```java
class TreeBuilder {
    // Builds a tree from LeetCode's level-order format, e.g. new Integer[]{1, null, 2, 3}.
    static TreeNode build(Integer[] a) {
        if (a.length == 0 || a[0] == null) return null;
        TreeNode root = new TreeNode(a[0]);
        Deque<TreeNode> q = new ArrayDeque<>();      // nodes still waiting for their children
        q.offer(root);
        int i = 1;
        while (!q.isEmpty() && i < a.length) {
            TreeNode node = q.poll();
            if (a[i] != null) { node.left = new TreeNode(a[i]); q.offer(node.left); }
            i++;
            if (i < a.length && a[i] != null) { node.right = new TreeNode(a[i]); q.offer(node.right); }
            i++;
        }
        return root;
    }
}
```

## Recursive mental model: left se kya chahiye, upar kya bhejun?

Binary tree ki definition hi recursive hai: **binary tree ya toh khaali (`null`) hai, ya ek node jiske neeche do binary trees hain (left aur right).** Jo cheez khud recursively define hoti hai, uspe recursive function sabse natural fit hai: `null` base case ban jaata hai, aur node recursive case.

Isliye har tree problem ko ek hi sawaal mein badlo:

> **"Main is node pe khada hoon. Mujhe left subtree se kya chahiye, right subtree se kya chahiye, aur main apne parent ko kya wapas bhejun?"**

Recipe, har baar:

1. **Contract** ek line mein: `f(node)` is node ke subtree ke liye exactly kya return karta hai?
2. **Base case**: `f(null)` kya hai? Aksar 0, `true`, `null` ya khaali list.
3. **Trust**: `L = f(node.left)` aur `R = f(node.right)` sahi hain, maan lo. Andar trace mat karo.
4. **Combine**: `L`, `R` aur `node.val` se apna answer banao aur return karo.

Teen chhote examples, teeno ek hi shape ke:

```java
class SubtreeBasics {
    // Contract: number of nodes in the subtree rooted at node.
    int size(TreeNode node) {
        if (node == null) return 0;                      // empty tree has no nodes
        return 1 + size(node.left) + size(node.right);   // me + left part + right part
    }

    // Contract: sum of all values in the subtree (long: many large values can overflow int).
    long sum(TreeNode node) {
        if (node == null) return 0;
        return node.val + sum(node.left) + sum(node.right);
    }

    // Contract: largest value in the subtree; MIN_VALUE for an empty tree, so it never wins a max.
    int maxValue(TreeNode node) {
        if (node == null) return Integer.MIN_VALUE;
        return Math.max(node.val, Math.max(maxValue(node.left), maxValue(node.right)));
    }
}
```

Base case chunne ka ek trick: `f(null)` woh value ho jo combine mein **kuch na badle**. Sum aur count ke liye 0, max ke liye `Integer.MIN_VALUE`, "kya saare nodes condition maante hain?" ke liye `true`. Phir leaf ko alag se handle karne ki zaroorat nahi padti. Leaf bhi wahi formula follow karta hai: dono bachche null, toh size = `1 + 0 + 0`.

::: tip
Function ko sirf **ek node** ka kaam karna hai: apne bachchon ke jawab lo, unhe jodo, upar bhejo. Agar tum `node.left.left` ya `node.right.left.val` jaisa kuch likh rahe ho, toh aksar tum ek node ka nahi, uske grandchildren ka kaam bhi khud karne ki koshish kar rahe ho. Ruk ke contract dobara padho. Jo info chahiye woh ya toh child ki return value mein upar aani chahiye, ya parameter mein neeche.
:::

## DFS traversals: preorder, inorder, postorder

DFS (depth-first search) ek branch mein jitna neeche ja sakta hai jaata hai, phir wapas aake doosri branch pakadta hai; recursion yahi karta hai. Teen standard orders mein farak sirf ye hai ki node ko **kab** "visit" karte ho: bachchon se pehle, beech mein, ya baad mein.

- **Preorder**: node, left, right (N L R)
- **Inorder**: left, node, right (L N R)
- **Postorder**: left, right, node (L R N)

```java
class Traversals {
    List<Integer> pre = new ArrayList<>(), in = new ArrayList<>(), post = new ArrayList<>();

    void dfs(TreeNode node) {
        if (node == null) return;
        pre.add(node.val);      // preorder: before both children
        dfs(node.left);
        in.add(node.val);       // inorder: between the children
        dfs(node.right);
        post.add(node.val);     // postorder: after both children
    }
}
```

Teeno ek hi recursion hain, bas `add` ki line ki jagah badli. Recursion har node ko **teen baar chhoota hai**: neeche jaate waqt, left subtree se wapas aate waqt, aur right subtree se wapas aate waqt. Tum kis moment pe kaam karte ho, wahi traversal hai.

```text
        1
      /   \
     2     3
    / \     \
   4   5     6
```

| Order | Output |
|---|---|
| Preorder (N L R) | 1 2 4 5 3 6 |
| Inorder (L N R) | 4 2 5 1 3 6 |
| Postorder (L R N) | 4 5 2 6 3 1 |
| Level order (BFS) | 1 2 3 4 5 6 |

Kaunsa kab:

| Order | Kab use karo | Examples |
|---|---|---|
| Preorder | Node ka kaam bachchon se **pehle** karna hai; upar se neeche info bhejni hai; tree copy/serialize karna hai (root pehle aata hai, toh rebuild karte waqt sabse pehle root ban jaata hai) | Serialize, path sum, clone, flatten |
| Inorder | BST mein values **sorted order** mein deta hai | Validate BST, k-th smallest ([BST](#/topic/dsa-13) topic) |
| Postorder | Node ko apne bachchon ke **jawab chahiye** (bottom-up) | Height, diameter, balanced, LCA, max path sum, tree delete karna |

::: interview
Tree questions ka bada hissa postorder hai, bas naam nahi liya jaata. Jab bhi solution "pehle left aur right ka jawab lo, phir unse apna banao" ho, interviewer ko bolo: "This is a postorder traversal; each node combines its children's results, so it's O(n)." Ek line mein traversal aur complexity dono justify ho jaate hain.
:::

### Iterative versions: explicit stack

Recursion andar se ek **call stack** hi hai; iterative version mein woh stack tum khud sambhalte ho ([Stack & Queue](#/topic/dsa-10) wala `ArrayDeque`). Fayda: 10^5 depth ke skewed tree pe recursion `StackOverflowError` de sakta hai, jabki tumhara stack heap pe rehta hai. Aur "ab bina recursion ke likho" interviewers ka favourite follow-up hai.

- **Preorder**: sabse aasaan. Stack mein root daalo. Loop: pop karo, visit karo, phir pehle **right** child push karo aur phir **left**. Stack LIFO hai, toh jo baad mein daala (left) woh pehle niklega, aur order N L R banega.
- **Inorder**: "left mein jitna neeche ja sakte ho jao, raaste ke saare nodes push karte jao. Phir pop karo, visit karo, aur uske right subtree pe yahi dohrao." Ye pattern poore detail mein pehle tutorial question mein hai.
- **Postorder**: (a) preorder ko N R L order mein karo (left pehle push, right baad mein) aur end mein result **ulta** kar do, kyunki N R L ka ulta L R N hai; ya (b) ek stack + `lastVisited` pointer: node ko tabhi visit karo jab uska right child null ho ya abhi abhi visit hua ho. (a) aasaan hai, (b) sachcha streaming postorder.

### Morris inorder: O(1) space (short mein)

Stack (ya recursion) O(h) memory isliye leta hai kyunki left subtree khatam karke **parent pe wapas aane** ka raasta yaad rakhna padta hai. Morris ka idea: current node ke left subtree mein sabse right wala node uska **inorder predecessor** hai, aur us predecessor ka `right` hamesha null hota hai. Us khaali pointer ko kuch der ke liye current node ki taraf mod do, ek "thread". Pehli baar pahunche toh thread banao aur left jao; doosri baar thread mila (matlab left side ho chuki) toh thread hatao, node visit karo, right jao.

```java
class MorrisInorder {
    List<Integer> inorder(TreeNode root) {
        List<Integer> res = new ArrayList<>();
        TreeNode cur = root;
        while (cur != null) {
            if (cur.left == null) {                // nothing on the left: visit and go right
                res.add(cur.val);
                cur = cur.right;
            } else {
                TreeNode pred = cur.left;          // inorder predecessor = rightmost node of the left subtree
                while (pred.right != null && pred.right != cur) pred = pred.right;
                if (pred.right == null) {          // first visit: leave a thread back to cur, then go left
                    pred.right = cur;
                    cur = cur.left;
                } else {                           // second visit: left side is done, remove the thread
                    pred.right = null;
                    res.add(cur.val);
                    cur = cur.right;
                }
            }
        }
        return res;
    }
}
```

Time O(n) (predecessor dhoondhne mein har edge constant baar chalta hai), space O(1), aur end tak tree original shape mein wapas aa jaata hai. Interview mein ise follow-up ki tarah bolna kaafi hai, ek caveat ke saath: traversal ke beech tree modify hota hai, toh read-only ya threads mein share hue tree pe ye safe nahi.

## BFS: level order aur `levelSize` loop

**BFS** (breadth-first search) pehle poora level 0 karta hai, phir poora level 1, phir level 2. Iske liye **queue** chahiye: FIFO hone ki wajah se upar wala node pehle process hota hai, aur uske bachche queue ke peeche lag jaate hain. Lekin "ek level kahan khatam hua", ye queue nahi batati. Uske liye **`levelSize` snapshot**:

```java nocheck
Deque<TreeNode> q = new ArrayDeque<>();
if (root != null) q.offer(root);
while (!q.isEmpty()) {
    int levelSize = q.size();              // snapshot: exactly one full level is in the queue now
    for (int i = 0; i < levelSize; i++) {
        TreeNode node = q.poll();
        // process node: i == 0 is the leftmost, i == levelSize - 1 the rightmost of this level
        if (node.left != null) q.offer(node.left);
        if (node.right != null) q.offer(node.right);
    }
    // one level just finished: save it, depth++, etc.
}
```

**Ye levels kyun deta hai?** Ek invariant ki wajah se: *"outer loop ki har iteration ke shuru mein queue mein exactly ek level ke saare nodes hain, aur kuch nahi."* Shuru mein sirf root hai (level 0), toh sach. Ab maan lo level d queue mein hai aur uske `levelSize` nodes hain. Inner loop exactly itne hi nodes nikaalta hai, yaani poora level d aur kuch nahi. Aur un nodes ke bachche, jo milke exactly level d + 1 hain, queue ke peeche judte jaate hain. Loop khatam hone pe queue mein sirf level d + 1 bacha. Induction se har iteration ek poora level hai.

Snapshot isliye zaroori hai kyunki inner loop ke dauraan `q.size()` badalta rehta hai (bachche jud rahe hain). Loop condition mein seedha `q.size()` likha, toh agle level ke nodes bhi isi level mein ghus jaayenge.

Is template pe bahut questions khade hain: right side view (level ka aakhri node), zigzag (har level pe direction palto), level ka average ya max, minimum depth (pehli leaf pe ruk jao), maximum width (position index saath rakho).

DFS ya BFS?

| Zaroorat | Kya lo | Kyun |
|---|---|---|
| Level-wise info (har level ki list, sum, rightmost) | BFS | Levels natural milte hain (DFS + `depth` parameter bhi chalega) |
| "Sabse kareeb" / "pehla" (min depth, nearest leaf, distance K) | BFS | Jo pehle mila woh sabse kareeb hai; wahin ruk sakte ho |
| Subtree ke jawab jodne hain (height, diameter, LCA) | DFS postorder | Bachchon ka jawab parent se pehle chahiye |
| Root se path ke saath kuch (path sum, path list) | DFS preorder + state | Path ek hi branch pe hota hai |

Space bhi alag hai: DFS O(h) leta hai, BFS O(w), jahan w sabse chaude level ki width hai. Perfect tree pe w ≈ n/2 (BFS mehnga), skewed tree pe w = 1 lekin h = n (DFS mehnga).

::: warn
`ArrayDeque` mein `null` daalna allowed nahi: `q.offer(null)` seedha `NullPointerException` deta hai. Isliye children offer karne se pehle null check karo, aur `root == null` ko shuru mein hi handle karo. Jahan queue mein jaan-boojh ke null rakhne hain (null markers ke saath serialization, ya "kya tree complete hai" wala check), wahan `Queue<TreeNode> q = new LinkedList<>()` lo; woh null accept karta hai.
:::

## Do answer patterns: return-up vs global answer

Tree ke DFS questions do families mein bat jaate hain; family pehchaan li toh aadha kaam ho gaya.

### Pattern 1: return-up (answer seedha upar aata hai)

Subtree ka jawab sirf bachchon ke jawab se ban jaata hai: `f(node) = combine(f(left), f(right), node)`, aur poore tree ka answer `f(root)` hai. Height (`1 + max(L, R)`), size, sum, invert, same tree, sab isi family ke hain.

Kabhi parent ko bachche se **do** cheezein chahiye hoti hain. Classic: "kya tree height-balanced hai?" Har node pe left aur right ki height ka farak ≤ 1 chahiye, aur dono subtrees khud bhi balanced hon. Naive tareeka har node pe alag se `height()` call karta hai: skewed tree pe O(n²). Trick: height **return** karo, lekin subtree unbalanced mila toh **−1**. Height kabhi negative nahi hoti, toh −1 ek free signal hai: "neeche kahin fail ho chuka". Child se −1 aaya toh bina kuch compute kiye −1 upar bhej do. Ek pass, O(n).

General lesson: do cheezein upar bhejni hon toh ya toh ek chhota array/object return karo (`int[]{height, ok}`), ya ek cheez ko doosri ki **impossible value** mein encode kar do.

LCA bhi return-up hai, lekin uski return value ka matlab thoda mixed hai ("p mila", "q mila", "LCA mil gaya", ya "kuch nahi"). Tutorial question mein detail se dekhenge.

### Pattern 2: global answer (ek cheez return karo, doosri record karo)

Ab tree ka sabse lamba path (diameter) socho. Woh kisi node pe **mud** sakta hai: left side se upar aaya, node se guzra, right side mein neeche gaya. Aisa mudha hua path parent extend nahi kar sakta, kyunki path kisi node se do baar nahi guzar sakta.

```text
          parent            the parent can extend only ONE arm of node
            |
           node             a path bending here = left arm + node + right arm
          /    \            (recorded as a candidate, never returned)
     left arm  right arm
```

Isliye har node pe **do alag quantities** hoti hain:

- **Return value (parent ke liye)**: node se neeche jaane wala sabse achha **seedha arm**, sirf ek side ka. Diameter mein height, max path sum mein "gain".
- **Candidate answer (record karo)**: is node pe mudne wali best cheez, dono sides use karke. Diameter mein `lh + rh`, max path sum mein `val + leftGain + rightGain`.

Har node pe `best = max(best, candidate)` karo aur arm return karo. Final answer `best` hai, `f(root)` nahi.

`best` kahan rakhein? Ya toh instance field (public method ke shuru mein reset), ya `int[] best = {0}` jo helper ko pass ho (Java `int` by value pass karta hai, array ka reference sab frames share karte hain). **`static` field kabhi nahi**: LeetCode saare test cases ek JVM mein chalata hai, toh static value pichhle test se leak hoti hai.

| | Return-up | Global answer |
|---|---|---|
| Final answer | `f(root)` | Ek field/array, kisi bhi node pe ban sakta hai |
| Return value hi answer hai? | Haan | Nahi: return "arm", record "through this node" |
| Examples | Height, balanced (−1 sentinel), LCA, invert, same tree | Diameter, max path sum, longest univalue path |

## State neeche bhejo vs answer upar laao

Return value info ko **neeche se upar** laati hai. Bahut questions mein info root se neeche chahiye: "ab tak ka path sum", "is path pe ab tak ka max", "meri depth". Ye **parameter** ban ke neeche jaati hai.

Same question (max depth) dono style mein:

```java
class TwoDirections {
    // Answer UP: each subtree tells its parent how deep it is (counted in nodes).
    int depthUp(TreeNode node) {
        if (node == null) return 0;
        return 1 + Math.max(depthUp(node.left), depthUp(node.right));
    }

    // State DOWN: each parent tells its child how deep the child is; a field remembers the deepest.
    private int deepest;

    int depthDown(TreeNode root) {
        deepest = 0;                                   // reset before every run
        visit(root, 1);
        return deepest;
    }

    private void visit(TreeNode node, int depth) {
        if (node == null) return;
        deepest = Math.max(deepest, depth);            // this node's depth is known before its children
        visit(node.left, depth + 1);
        visit(node.right, depth + 1);
    }
}
```

Pehla kehta hai "mere bachche batayenge ki woh kitne gehre hain"; doosra "main bachche ko bataunga ki woh kitna gehra hai". Dono O(n). Return-up zyada clean hai (koi field nahi), lekin kai questions mein state-down hi natural hai:

- **Path sum**: "kya koi root-to-leaf path ka sum target ke barabar hai?" Neeche bhejo `remaining = target − node.val`, aur leaf pe check karo `remaining == 0`.
- **Good nodes**: node "good" hai agar root se us tak ke path pe usse bada koi nahi. Neeche bhejo `maxSoFar`.
- **Root-to-leaf numbers**: path 1 → 2 → 3 ka number 123. Neeche bhejo `num * 10 + node.val`.

Rule of thumb: **is node ka faisla karne ke liye upar ki info chahiye (ancestors, path) → parameter neeche bhejo. Neeche ki info chahiye (subtree) → return value upar laao. Dono chahiye → dono karo.** Primitive parameters (`int depth`) ki har frame ke paas apni copy hoti hai, toh wapas aate waqt kuch "undo" nahi karna padta. Objects (list, map) ke saath kahani alag hai; agla section.

## Root-to-leaf paths: backtracking ke saath

Poora path chahiye toh ek `List<Integer> path` neeche bhejo. Lekin list object hai, saare frames **ek hi list** share karte hain. Isliye har node pe: entry pe `add`, bachchon pe recurse, exit pe `remove`. Yahi [Backtracking](#/topic/dsa-17) ka choose → explore → un-choose hai.

```java
class RootToLeafPaths {
    List<List<Integer>> allPaths(TreeNode root) {
        List<List<Integer>> res = new ArrayList<>();
        walk(root, new ArrayList<>(), res);
        return res;
    }

    private void walk(TreeNode node, List<Integer> path, List<List<Integer>> res) {
        if (node == null) return;
        path.add(node.val);                                 // choose
        if (node.left == null && node.right == null) {
            res.add(new ArrayList<>(path));                 // leaf: save a COPY of the path
        } else {
            walk(node.left, path, res);                     // explore
            walk(node.right, path, res);
        }
        path.remove(path.size() - 1);                       // un-choose, on every way out
    }
}
```

Teen baatein jo bugs bachaati hain:

- **Leaf ki definition**: `node.left == null && node.right == null`. "`node == null` pe path khatam" sochna galat hai: ek-bachche wale node ki khaali side pe bhi `null` milta hai, lekin woh leaf nahi. `[1,2]` mein `[1]` root-to-leaf path nahi hai.
- **Copy save karo**: `res.add(path)` same list ka reference baar baar jodta hai, aur end mein (sab remove ho chuka) saari entries khaali dikhti hain.
- **Remove har exit pe**: `add` ke baad kisi branch mein seedha `return` kiya aur `remove` chhoot gaya, toh path mein kachra reh jaata hai.

Complexity: traversal O(n), lekin har leaf pe path copy (length ≤ h), toh worst case O(n · h). Interview mein ye bolna achha lagta hai.

## Traversals se tree banana

Ek akeli traversal se tree wapas nahi banta: preorder `[1, 2]` mein 2 left child bhi ho sakta hai aur right bhi. Preorder + inorder (values unique hon) se tree **unique** banta hai, kyunki:

1. Preorder ka **pehla** element hamesha root hai (N L R).
2. Inorder mein root ki position dhoondho. Uske **left** wale saare elements left subtree ke hain, **right** wale right subtree ke (L N R). Isse left subtree ka size bhi pata chal gaya.
3. Preorder mein root ke baad pehle left subtree ke exactly utne elements aate hain, phir right subtree ke.
4. Dono hisson pe yahi recursively karo.

```text
preorder = [3, 9, 20, 15, 7]     inorder = [9, 3, 15, 20, 7]

root = 3 (first of preorder)
inorder split:   [9] | 3 | [15, 20, 7]      -> left size 1, right size 3
preorder split:  3 | [9] | [20, 15, 7]
recurse right:   root = 20, inorder [15] | 20 | [7]
```

Seedha implementation har baar linear search aur array copies karta hai: skewed tree pe O(n²). Fix: ek baar `HashMap<value, inorderIndex>` banao aur copies ki jagah index ranges pass karo, O(n). Code tutorial question mein hai.

Variants: **inorder + postorder** mein root postorder ka **aakhri** element hai (practice set). **Preorder + postorder** se tree generally unique nahi banta, kyunki koi nahi batata ki ek akela bachcha left hai ya right; left-right ko alag karne wala traversal inorder hi hai. (Full binary tree mein ye ambiguity nahi hoti.)

## Serialization: tree ko string mein badalna

Tree ko file, network ya cache mein bhejna ho toh string banana padta hai, aur wapas wahi tree. Akela preorder kaafi nahi tha, lekin preorder mein **har missing child ke liye null marker** (`#`) bhi likh do, toh kaafi hai:

```text
      1
     / \
    2   3          preorder with markers:  1,2,#,#,3,4,#,#,5,#,#
       / \
      4   5
```

Markers batate hain ki har subtree **kahan khatam hota hai**. Deserializer wahi recursion chalata hai jo serializer ne chalayi: token padho; `#` hai toh `null`, warna node banao, phir left subtree padho, phir right. Koi ambiguity nahi, duplicates se bhi farak nahi. Fact: n nodes ke binary tree mein exactly **n + 1** null child pointers hote hain (2n slots, n − 1 edges), toh string mein n values aur n + 1 markers.

LeetCode khud BFS wala format use karta hai (jo `TreeBuilder` padhta hai); woh bhi theek hai aur recursion nahi leta. Dono versions tutorial mein hain.

## Parent map: tree ko graph bana do

Kuch questions mein har direction mein chalna padta hai: "target se distance K pe saare nodes" (ancestors aur sibling subtrees bhi), ya "infection har minute padosiyon tak failta hai, poora tree kitne minute mein?" Yahan tree ko **undirected graph** socho: har node ke teen padosi, left, right aur parent.

Step 1: ek traversal mein har node ka parent yaad rakho.

```java
class ParentMap {
    // One pass to remember every node's parent; the root has no entry.
    Map<TreeNode, TreeNode> build(TreeNode root) {
        Map<TreeNode, TreeNode> parent = new HashMap<>();
        Deque<TreeNode> stack = new ArrayDeque<>();
        if (root != null) stack.push(root);
        while (!stack.isEmpty()) {
            TreeNode node = stack.pop();
            if (node.left != null) { parent.put(node.left, node); stack.push(node.left); }
            if (node.right != null) { parent.put(node.right, node); stack.push(node.right); }
        }
        return parent;
    }
}
```

Step 2: target se BFS, padosi = `left`, `right`, `parent.get(node)`. **Visited set** zaroori hai, warna child → parent → child ka chakkar kabhi khatam nahi hoga. BFS ka level number hi distance hai: level K ke nodes "distance K" ka jawab, aur aakhri level ka number "kitne minute" ka.

Map ka key node ka **reference** hai: `TreeNode` `equals`/`hashCode` override nahi karta, toh duplicate values se farak nahi padta. "Tree ko graph banao, phir BFS + visited" [Graphs I](#/topic/dsa-18) ka trailer hai.

## Vertical order: (column, row) coordinates

"Tree ko column-wise padho" type questions (vertical order, top view, bottom view) ka ek hi funda hai: har node ko coordinates do. Root `(row 0, col 0)`; left child `(row + 1, col − 1)`; right child `(row + 1, col + 1)`.

```text
                    1 (r0, c0)
                 /              \
          2 (r1, c-1)        3 (r1, c1)
           /       \          /       \
   4 (r2, c-2)  5 (r2, c0)  6 (r2, c0)  7 (r2, c2)
```

Columns left se right: `-2: [4]`, `-1: [2]`, `0: [1, 5, 6]`, `1: [3]`, `2: [7]`; column ke andar row ke hisaab se. 5 aur 6 ka row aur column dono same hain; aise tie ka rule question batata hai (LeetCode ka "Vertical Order Traversal" value se sort karta hai). Implementation: saare `(col, row, val)` triples collect karo, `col`, phir `row`, phir `val` se sort karo, column-wise group karo. Top view = har column ka sabse upar wala node, bottom view = sabse neeche wala.

## Complexity: O(n) time, O(h) space

- **Time**: har node constant baar visit hota hai, toh O(n). Lekin chhupa hua kaam pakdo: har node pe `height()` dobara call kiya toh O(n²) (skewed tree pe); har leaf pe path copy kiya toh O(n · h); inorder mein root ko linear search kiya toh O(n²).
- **Space (DFS)**: recursion depth = tree ki height h. Balanced tree pe O(log n), skewed pe O(n). Interview mein dono bolo: "O(h) space, which is O(n) in the worst case for a skewed tree."
- **Space (BFS)**: O(w), sabse chaude level ki width; perfect tree pe ~n/2.
- **Java ka stack**: [Recursion](#/topic/dsa-08) wala rule yahan bhi lagta hai. Depth ~10^4 aam taur pe safe, ~10^5 risky. LeetCode ke zyada tar tree questions mein n ≤ 10^4 hai, toh recursion chal jaati hai. Constraints 10^5 ke aas paas hon aur tree skewed ho sakta ho, toh iterative (stack ya BFS) version tayyar rakho.

## Agar question mein X dikhe → Y socho

| Question mein ye dikhe | Ye socho |
|---|---|
| Subtree ki height, size, sum, max | Postorder return-up; `f(null)` = identity value |
| Node ko bachche se do cheezein chahiye (height + balanced?) | −1 sentinel, ya chhota array/object return karo |
| Path jo kisi bhi node pe mud sakta hai (diameter, max path sum) | Global answer: arm return karo, "through this node" record karo |
| Har level ki list / average / max / rightmost / zigzag | BFS + `levelSize` loop |
| Minimum depth, nearest leaf, "sabse pehle" | BFS, pehla match milte hi ruko |
| Root-to-leaf path ka sum / number / condition | DFS, state parameter neeche; leaf = dono children null |
| Saare root-to-leaf paths ek list mein | Backtracking: add, recurse, remove; leaf pe copy |
| Neeche jaata path kahin se bhi shuru ho, sum = k | Path pe prefix sum + HashMap, wapas aate waqt undo |
| Do trees ek saath (same, symmetric, merge, subtree) | Parallel recursion `f(a, b)` |
| LCA, general binary tree | Postorder return-up: p / q / null upar bhejo |
| Traversals se tree banao | Root preorder (ya postorder) se, split inorder se, index HashMap |
| Tree ko string mein aur wapas | Preorder + null markers (ya BFS + nulls) |
| Target se distance K, burning/infection time | Parent map → graph, target se BFS + visited |
| Vertical order, top/bottom view | (col, row) coordinates, phir sort ya `TreeMap` |
| Level ki width, node positions | Index 2i + 1 / 2i + 2, `long` + har level pe normalise |
| Complete tree ke nodes O(n) se kam mein gino | Leftmost vs rightmost height compare |
| O(1) extra space traversal | Morris threading |
| Tree ko in place linked list mein flatten | Reverse preorder, ya Morris jaisa rewiring |

## Pitfalls jo trees mein sabse zyada fail karwaate hain

1. **Depth vs height, nodes vs edges.** Depth upar se, height neeche se; aur har question mein check karo ki nodes gine ja rahe hain ya edges.
2. **Null check bhoolna.** `if (node == null)` sabse pehle; `node.left.val` se pehle `node.left != null`.
3. **Leaf galat pehchaanna.** Leaf = dono children null. `node == null` ko "path khatam" maana toh ek-bachche wale nodes bhi leaf gin liye jaayenge.
4. **Shared list bina copy save karna.** `res.add(new ArrayList<>(path))`, aur jo add kiya woh wapas aate waqt remove.
5. **`static` field.** LeetCode pe test cases ke beech leak hoti hai. Instance field + reset, ya `int[]`.
6. **Overflow.** Values 10^9 tak hon toh path sums `long` mein. Width ke position index (`2i + 1`) har level pe double hote hain; `long` lo aur har level pe pehle index se minus karke normalise karo.
7. **`ArrayDeque` mein null.** `offer(null)` NPE deta hai; null markers ke liye `LinkedList`.
8. **Value compare karna, node nahi.** LCA, parent map, cousins mein node identity (`==`) chahiye; values repeat ho sakti hain.
9. **Chhupa hua O(n²).** Recursion ke andar `height()` ya `contains()` jaisa O(n) helper. Ek pass mein dono cheezein return karo.
10. **Binary tree ko BST maan lena.** "Binary tree" mein koi ordering nahi; BST property sirf tab jab saaf likha ho.

::: interview
Tree question shuru karte hi clarify karo: "Tree khaali ho sakta hai? Values negative ho sakti hain? Duplicates? Ye BST hai ya general binary tree? Nodes kitne tak (recursion depth ke liye)?" Phir ek line ka contract bolo: "Main ek helper `f(node)` likhunga jo is subtree ka ... return karega." Interviewer ko turant dikhta hai ki tum structure mein soch rahe ho, aur aadhe bugs code likhne se pehle hi mar jaate hain.
:::

::: tutorial binary-tree-inorder-traversal
#### Problem (apne words mein)
Binary tree ka root diya hai. Uske saare node values **inorder** (left subtree, phir node, phir right subtree) mein ek list mein return karo. Tree khaali bhi ho sakta hai. Follow-up: recursion ke bina karo.

Example: `[1,null,2,3]` (1 ka right child 2, aur 2 ka left child 3) → `[1, 3, 2]`. `[]` → `[]`.

#### Brute force
Is question mein "slow" brute force jaisa kuch khaas nahi hai: seedha recursive version hi O(n) hai, aur pehla answer wahi hona chahiye (code neeche). Ek cheez jo log galti se likhte hain, woh ye hai ki har call apni nayi list banaye aur bachchon ki lists jode:

```java nocheck
List<Integer> res = inorderTraversal(root.left);   // a fresh list for the left subtree
res.add(root.val);
res.addAll(inorderTraversal(root.right));          // copies the whole right list once more
```

Yahan right subtree ki poori list har level pe dobara copy hoti hai; right-skewed tree pe ye O(n²) ho jaata hai. Ek hi list helper ko pass karo.

Asli challenge follow-up hai: "recursion ke bina". Interviewer dekhna chahta hai ki tum samajhte ho recursion andar kya kar rahi hai.

#### Optimal intuition
Pattern: **DFS traversal, explicit stack se recursion simulate karna**. Recursive inorder mein call stack pe kaun baitha hota hai? Woh nodes jinke left subtree pe abhi kaam chal raha hai, aur jo apni "visit" ki baari ka intezaar kar rahe hain. Bas wahi stack khud banao:

1. `cur` se left mein jitna neeche ja sakte ho jao, raaste ke har node ko push karte jao. Ye sab apne left subtree ke khatam hone ka intezaar karenge.
2. `cur` null ho gaya, matlab left side khatam. Stack se pop karo: ye woh node hai jiska left subtree poora ho chuka. Visit karo.
3. Ab `cur = node.right`, aur right subtree pe step 1 se dohrao.

Loop tab tak chalta hai jab tak ya toh `cur` pe kaam baaki hai ya stack mein koi intezaar kar raha hai: `cur != null || !stack.isEmpty()`.

#### Dry run
```text
        1
       / \
      2   3
     / \
    4   5
```

Expected inorder: 4 2 5 1 3. Stack ka top right side pe dikhaya hai.

| Step | Kya hua | Stack | Output | `cur` ab |
|---|---|---|---|---|
| 1 | 1, 2, 4 push (left, left, left) | [1, 2, 4] | – | null |
| 2 | pop 4, visit, `cur = 4.right` | [1, 2] | 4 | null |
| 3 | `cur` null, toh pop 2, visit, `cur = 2.right` | [1] | 4 2 | 5 |
| 4 | 5 push (uska left null hai) | [1, 5] | 4 2 | null |
| 5 | pop 5, visit | [1] | 4 2 5 | null |
| 6 | pop 1, visit, `cur = 1.right` | [] | 4 2 5 1 | 3 |
| 7 | 3 push | [3] | 4 2 5 1 | null |
| 8 | pop 3, visit | [] | 4 2 5 1 3 | null |

Step 6 ke baad stack khaali hai lekin `cur` = 3 hai. Agar loop condition sirf `!stack.isEmpty()` hoti, toh yahin ruk jaata aur 3 chhoot jaata.

#### Java code
Recursive (pehla answer):

```java
class Solution {
    public List<Integer> inorderTraversal(TreeNode root) {
        List<Integer> res = new ArrayList<>();
        inorder(root, res);
        return res;
    }

    private void inorder(TreeNode node, List<Integer> res) {
        if (node == null) return;
        inorder(node.left, res);    // the whole left subtree first
        res.add(node.val);          // then the node itself
        inorder(node.right, res);   // then the whole right subtree
    }
}
```

Iterative (follow-up):

```java
class Solution {
    public List<Integer> inorderTraversal(TreeNode root) {
        List<Integer> res = new ArrayList<>();
        Deque<TreeNode> stack = new ArrayDeque<>();
        TreeNode cur = root;
        while (cur != null || !stack.isEmpty()) {
            while (cur != null) {          // go left as far as possible, remembering the path
                stack.push(cur);
                cur = cur.left;
            }
            cur = stack.pop();             // its left subtree is fully done
            res.add(cur.val);
            cur = cur.right;               // repeat the same thing for the right subtree
        }
        return res;
    }
}
```

#### Complexity
Time: O(n) — har node exactly ek baar push aur ek baar pop hota hai (recursive mein ek baar call). Space: O(h) — stack (ya call stack) mein ek waqt pe sirf ek root-to-node path ke nodes rehte hain; balanced tree pe O(log n), skewed pe O(n). Output list count nahi ki. O(1) space chahiye toh concept section wala Morris traversal.

#### Common mistakes
- Loop condition mein sirf `!stack.isEmpty()` likhna: shuru mein stack khaali hai, aur root ke right subtree mein jaate waqt bhi khaali ho jaata hai (dry run step 6).
- Pop ke baad `cur = cur.right` bhoolna: `cur` wahi node rehta hai, agli iteration use phir push kar deti hai, aur infinite loop.
- Preorder wala "pop, visit, push right, push left" yahan copy kar dena: woh N L R deta hai, L N R nahi.
- Purani synchronized `Stack` class ki jagah `ArrayDeque` lo, aur usmein `null` push mat karo.
:::

::: tutorial binary-tree-level-order-traversal
#### Problem (apne words mein)
Tree ke values level by level return karo: har level ki ek alag list, upar se neeche, aur har list ke andar left se right.

Example: `[3,9,20,null,null,15,7]` → `[[3], [9, 20], [15, 7]]`. `[]` → `[]`.

#### Brute force
Pehle tree ki height h nikaalo. Phir har level d (0 se h − 1 tak) ke liye ek alag DFS chalao jo sirf depth d wale nodes collect kare. Har DFS ko depth d tak ke saare nodes chhoone padte hain, toh total O(n · h): skewed tree pe O(n²). Har level ke liye poora tree dobara ghoomna faltu mehnat hai.

#### Optimal intuition
Pattern: **BFS level by level**. Queue mein root se shuru karo. Har outer iteration ke shuru mein queue mein exactly ek poora level hota hai (concept section wala invariant), toh `levelSize = q.size()` ka snapshot lo aur exactly itne nodes nikaalo: yahi is level ki list hai. Unke bachche queue ke peeche judte jaate hain aur agle round mein agla level banate hain.

Alternative (ye bhi O(n)): DFS with `depth` parameter. Jab `depth == res.size()` ho, matlab is depth pe pehli baar aaye ho, toh nayi list banao; phir `res.get(depth).add(val)`. Left ko right se pehle visit karo, toh har list mein order left se right hi rahega.

#### Dry run
```text
      3
     / \
    9   20
       /  \
      15   7
```

| Round | Queue (shuru mein) | `levelSize` | Poll → bachche add | Queue (end mein) | Level list |
|---|---|---|---|---|---|
| 1 | [3] | 1 | 3 → 9, 20 | [9, 20] | [3] |
| 2 | [9, 20] | 2 | 9 → –; 20 → 15, 7 | [15, 7] | [9, 20] |
| 3 | [15, 7] | 2 | 15 → –; 7 → – | [] | [15, 7] |

Queue khaali, result `[[3], [9, 20], [15, 7]]`.

#### Java code
BFS (main answer):

```java
class Solution {
    public List<List<Integer>> levelOrder(TreeNode root) {
        List<List<Integer>> res = new ArrayList<>();
        if (root == null) return res;                       // ArrayDeque cannot hold null
        Deque<TreeNode> q = new ArrayDeque<>();
        q.offer(root);
        while (!q.isEmpty()) {
            int levelSize = q.size();                       // exactly one full level is in the queue
            List<Integer> level = new ArrayList<>(levelSize);
            for (int i = 0; i < levelSize; i++) {
                TreeNode node = q.poll();
                level.add(node.val);
                if (node.left != null) q.offer(node.left);  // the next level joins at the back
                if (node.right != null) q.offer(node.right);
            }
            res.add(level);
        }
        return res;
    }
}
```

DFS with depth (alternative):

```java
class Solution {
    public List<List<Integer>> levelOrder(TreeNode root) {
        List<List<Integer>> res = new ArrayList<>();
        dfs(root, 0, res);
        return res;
    }

    private void dfs(TreeNode node, int depth, List<List<Integer>> res) {
        if (node == null) return;
        if (depth == res.size()) res.add(new ArrayList<>());   // first node seen at this depth
        res.get(depth).add(node.val);                          // left is visited before right
        dfs(node.left, depth + 1, res);
        dfs(node.right, depth + 1, res);
    }
}
```

#### Complexity
Time: O(n) — har node ek baar queue mein aata hai aur ek baar nikalta hai. Space: O(w) queue ke liye, w = sabse chauda level (perfect tree pe ~n/2, toh worst case O(n)). DFS version O(h) stack leta hai. Output ka O(n) alag.

#### Common mistakes
- `for (int i = 0; i < q.size(); i++)` likhna: loop ke andar bachche add hote hi `q.size()` badal jaata hai, aur agle level ke nodes isi level mein aa jaate hain. Size pehle variable mein lo.
- `root == null` handle na karna: `ArrayDeque.offer(null)` NPE deta hai.
- Ek hi `level` list loop ke bahar banake har round `clear()` karna: `res` mein same list ka reference baar baar judta hai aur end mein sab entries ek jaisi dikhti hain. Har level ke liye nayi list.
- Queue ki jagah stack use karna: order level-wise nahi rehta.
:::

::: tutorial maximum-depth-of-binary-tree
#### Problem (apne words mein)
Tree ki maximum depth batao: root se sabse door wali leaf tak ke path pe kitne **nodes** hain. Khaali tree ki depth 0 hai.

Example: `[3,9,20,null,null,15,7]` → 3 (path 3 → 20 → 15). `[1,null,2]` → 2.

#### Brute force
Is question ka koi sach mein slow brute force nahi hai; har sensible tareeka O(n) hai. Lekin pehli instinct aksar ye hoti hai: DFS mein `depth` parameter neeche bhejo aur har node pe ek global `max` update karo (concept section ka "state down" version). Ye sahi aur O(n) hai, bas ek field aur helper lagta hai. BFS se levels ginna bhi kaam karta hai. Interviewer ko jo version sabse zyada pasand aata hai woh return-up wala hai, kyunki wahi diameter, balanced aur max path sum ki neenv hai.

#### Optimal intuition
Pattern: **postorder height (return-up)**. Contract: `maxDepth(node)` = node se neeche ke sabse lambe path pe nodes ki ginti. Left subtree ki depth L hai aur right ki R, toh mere subtree ki depth = main khud (1) + dono mein jo zyada gehra hai: `1 + max(L, R)`. Base case: `null` ki depth 0. Leaf ke liye alag case nahi chahiye: `1 + max(0, 0) = 1`.

#### Dry run
Tree: 3 (left 9, right 20), aur 20 (left 15, right 7). Calls postorder mein khatam hoti hain:

| Call | Left se aaya | Right se aaya | Return `1 + max` |
|---|---|---|---|
| `maxDepth(9)` | 0 | 0 | 1 |
| `maxDepth(15)` | 0 | 0 | 1 |
| `maxDepth(7)` | 0 | 0 | 1 |
| `maxDepth(20)` | 1 | 1 | 2 |
| `maxDepth(3)` | 1 | 2 | **3** |

#### Java code
Recursive (return-up):

```java
class Solution {
    // Contract: number of nodes on the longest path from root down to a leaf (0 for an empty tree).
    public int maxDepth(TreeNode root) {
        if (root == null) return 0;
        return 1 + Math.max(maxDepth(root.left), maxDepth(root.right));
    }
}
```

Iterative BFS (bahut gehre ya skewed tree ke liye, recursion ke bina):

```java
class Solution {
    public int maxDepth(TreeNode root) {
        if (root == null) return 0;
        Deque<TreeNode> q = new ArrayDeque<>();
        q.offer(root);
        int depth = 0;
        while (!q.isEmpty()) {
            depth++;                                    // one more level
            for (int i = q.size(); i > 0; i--) {        // q.size() is read once, at the start
                TreeNode node = q.poll();
                if (node.left != null) q.offer(node.left);
                if (node.right != null) q.offer(node.right);
            }
        }
        return depth;
    }
}
```

`for (int i = q.size(); i > 0; i--)` ek chhota idiom hai: `q.size()` sirf ek baar, initialization mein padha jaata hai, toh alag `levelSize` variable ki zaroorat nahi padti.

#### Complexity
Time: O(n) — har node ek baar. Space: recursive O(h) (skewed pe O(n)); BFS O(w).

#### Common mistakes
- Nodes aur edges mix karna: leaf pe 0 return kiya (ya `null` pe −1), toh answer ek kam aayega. Is question mein nodes gine jaate hain.
- Ek hi recursive call do baar likhna, jaise `if (maxDepth(l) > maxDepth(r)) return 1 + maxDepth(l);`. Har node apna left subtree do baar solve karta hai; left-skewed tree pe ye T(n) = 2T(n − 1), yaani O(2^n) ho jaata hai. Result ek variable mein rakho.
- Yahi formula `min` ke saath "Minimum Depth" pe laga dena: jis node ka ek hi child hai, uski khaali side 0 dekar galat minimum de degi (min depth sirf leaf tak naapi jaati hai). Woh question practice set mein hai.
:::

::: tutorial invert-binary-tree
#### Problem (apne words mein)
Tree ko uski mirror image bana do: har node ke left aur right children aapas mein swap. Root return karo.

Example: `[4,2,7,1,3,6,9]` → `[4,7,2,9,6,3,1]`. `[]` → `[]`.

```text
Before:            After:
      4                  4
    /   \              /   \
   2     7            7     2
  / \   / \          / \   / \
 1   3 6   9        9   6 3   1
```

#### Brute force
Ek **naya** mirrored tree banao: `mirror(node) = new TreeNode(node.val, mirror(node.right), mirror(node.left))`. Ye sahi hai aur O(n) hai, lekin n naye nodes banata hai (O(n) extra memory), jabki question original tree ko hi palatna chahta hai. (Agar input badalna mana ho, toh yahi sahi answer hai; interviewer se pooch lo.)

Ek galat "brute force" jo log sochte hain: har level ki values ko ulta likh do. Ye sirf perfect tree pe chalta hai. `[1,2]` (2 left child) ka mirror `[1,null,2]` hai: 2 ko right mein jaana chahiye, aur values ulti karne se structure nahi badalta. Mirror mein **structure** palatta hai, sirf values nahi.

#### Optimal intuition
Pattern: **recursive swap (return-up)**. Contract: `invertTree(node)` is subtree ko in place mirror karta hai aur uska root return karta hai. Mirror ki definition hi recursive hai: mirrored tree ka root wahi, naya left = purane right ka mirror, naya right = purane left ka mirror. Toh dono bachchon ko invert karo (trust), phir swap karo.

Order matter nahi karta: pehle swap phir recurse (preorder) bhi chalega, aur BFS mein har node pe swap bhi. Bas har node pe **exactly ek** swap hona chahiye.

#### Dry run
`[4,2,7,1,3,6,9]` pe postorder version. Har call apne bachchon ke khatam hone ke baad swap karta hai:

| Call khatam | Swap se pehle (left, right) | Swap ke baad (left, right) |
|---|---|---|
| 1, 3 (leaves) | (null, null) | (null, null) |
| 2 | (1, 3) | (3, 1) |
| 6, 9 (leaves) | (null, null) | (null, null) |
| 7 | (6, 9) | (9, 6) |
| 4 | (2, 7) | (7, 2) |

Root 4 ab: left 7 (bachche 9, 6), right 2 (bachche 3, 1), yaani `[4,7,2,9,6,3,1]`.

#### Java code
Recursive:

```java
class Solution {
    public TreeNode invertTree(TreeNode root) {
        if (root == null) return null;
        TreeNode left = invertTree(root.left);     // mirror both subtrees first...
        TreeNode right = invertTree(root.right);
        root.left = right;                         // ...then swap them
        root.right = left;
        return root;
    }
}
```

Iterative BFS (har node pe ek swap):

```java
class Solution {
    public TreeNode invertTree(TreeNode root) {
        Deque<TreeNode> q = new ArrayDeque<>();
        if (root != null) q.offer(root);
        while (!q.isEmpty()) {
            TreeNode node = q.poll();
            TreeNode tmp = node.left;              // swap this node's children
            node.left = node.right;
            node.right = tmp;
            if (node.left != null) q.offer(node.left);
            if (node.right != null) q.offer(node.right);
        }
        return root;
    }
}
```

#### Complexity
Time: O(n) — har node pe ek swap. Space: recursive O(h); BFS O(w).

#### Common mistakes
- Bina temp ke `root.left = invertTree(root.right); root.right = invertTree(root.left);` likhna. Doosri line tak `root.left` overwrite ho chuka hai (ab woh purana right hai), toh purana left subtree kho jaata hai aur ek hi subtree dono taraf lag jaata hai. Pehle dono results variables mein lo.
- Inorder mein swap karna (`invert(left); swap; invert(right)`): swap ke baad `right` mein purana left hai, jo already invert ho chuka tha, toh woh do baar invert hoke wapas original ban jaata hai, aur purana right kabhi invert nahi hota.
- `null` ka base case ya `return root;` bhool jaana.
:::

::: tutorial diameter-of-binary-tree
#### Problem (apne words mein)
Tree ka diameter batao: kinhi bhi do nodes ke beech ka sabse lamba path, **edges** mein. Ye path root se guzre, zaroori nahi.

Example: `[1,2,3,4,5]` → 3 (path 4 → 2 → 1 → 3, ya 5 → 2 → 1 → 3). Ek node wala tree → 0.

#### Brute force
Har node ko path ka "mod" (sabse upar wala point) maan ke dekho: us node pe mudne wala sabse lamba path = `height(left) + height(right)` edges (height nodes mein, `null` = 0). Saare nodes pe iska max lo. Problem: har node pe `height()` apne poore subtree ko phir se ghoomta hai.

```java
class Solution {
    public int diameterOfBinaryTree(TreeNode root) {
        if (root == null) return 0;
        int through = height(root.left) + height(root.right);          // best path bending at root
        int inside = Math.max(diameterOfBinaryTree(root.left), diameterOfBinaryTree(root.right));
        return Math.max(through, inside);
    }

    private int height(TreeNode node) {                                // recomputed again and again
        return node == null ? 0 : 1 + Math.max(height(node.left), height(node.right));
    }
}
```

Balanced tree pe O(n log n), lekin skewed tree pe O(n²): root pe ~n kaam, agle pe ~n − 1, aur aise hi.

#### Optimal intuition
Pattern: **height + global answer**. Brute force mein height baar baar compute ho rahi thi, jabki ek hi postorder pass mein har node ko apne bachchon ki height mil hi jaati hai. Toh usi pass mein do kaam karo:

- **Record**: `lh + rh` = is node pe mudne wala sabse lamba path (edges mein). `best` update karo.
- **Return**: `1 + max(lh, rh)` = height, kyunki parent is node ka sirf ek arm aage badha sakta hai.

Yahi concept section ka "ek cheez return karo, doosri record karo" hai. Height yahan **nodes** mein hai (`null` = 0), isliye `lh + rh` seedha edges ki ginti deta hai: left ki sabse gehri leaf se node tak `lh` edges, aur node se right ki sabse gehri leaf tak `rh` edges.

#### Dry run
Aisa tree jahan diameter root se **nahi** guzarta (LeetCode format `[1,2,null,3,4,5,null,null,6]`):

```text
          1
         /
        2
       / \
      3   4
     /     \
    5       6
```

| Node (postorder) | lh | rh | `lh + rh` | `best` | Return `1 + max(lh, rh)` |
|---|---|---|---|---|---|
| 5 | 0 | 0 | 0 | 0 | 1 |
| 3 | 1 | 0 | 1 | 1 | 2 |
| 6 | 0 | 0 | 0 | 1 | 1 |
| 4 | 0 | 1 | 1 | 1 | 2 |
| 2 | 2 | 2 | 4 | **4** | 3 |
| 1 | 3 | 0 | 3 | 4 | 4 |

Answer 4 (path 5 → 3 → 2 → 4 → 6), jo node 2 pe mudta hai. Root pe mudne wala best sirf 3 hai, isliye "answer = root ka `lh + rh`" galat hota.

#### Java code
```java
class Solution {
    private int best;                                   // longest path (in edges) seen so far

    public int diameterOfBinaryTree(TreeNode root) {
        best = 0;                                       // reset: never trust leftover state
        height(root);
        return best;
    }

    // Contract: number of nodes on the longest downward path from node (0 for null).
    private int height(TreeNode node) {
        if (node == null) return 0;
        int lh = height(node.left);
        int rh = height(node.right);
        best = Math.max(best, lh + rh);                 // the path that bends at node has lh + rh edges
        return 1 + Math.max(lh, rh);                    // the parent can extend only one arm
    }
}
```

#### Complexity
Time: O(n) — ek postorder pass. Space: O(h) recursion.

#### Common mistakes
- Maan lena ki diameter root se guzrega aur sirf `height(root.left) + height(root.right)` return karna. Upar wala tree isi ko todta hai.
- Galti se `lh + rh` return kar dena (height ki jagah): parent ko mudha hua path mil jaata hai, jo extend ho hi nahi sakta.
- Edges ki jagah nodes ginna (`lh + rh + 1`): ek node wale tree ka diameter 0 hai, 1 nahi.
- `best` ko `static` rakhna ya reset na karna: LeetCode pe pichhle test ka answer leak hota hai.
:::

::: tutorial lowest-common-ancestor-of-a-binary-tree
#### Problem (apne words mein)
Ek binary tree aur usmein ke do alag nodes `p` aur `q` diye hain (dono pakka tree mein hain, saari values unique). Unka lowest common ancestor (LCA) return karo: sabse neeche wala aisa node jiske subtree mein dono hon. Ek node ko apna khud ka ancestor bhi maana jaata hai.

Example (tree neeche): p = 5, q = 1 → 3. p = 5, q = 4 → 5 (4, 5 ke neeche hai aur 5 khud apna ancestor hai).

```text
            3
         /     \
        5       1
       / \     / \
      6   2   0   8
         / \
        7   4
```

#### Brute force
Har node ke liye check karo: "kya iske subtree mein p bhi hai aur q bhi?" (`contains()` ek O(n) DFS). Aise nodes mein sabse gehra wala LCA hai. O(n) nodes × O(n) check = O(n²).

Behtar first answer: root se p tak ka path aur root se q tak ka path nikaalo (backtracking wala path DFS), phir dono paths ko shuru se saath chalo; jahan tak same hain, aakhri common node LCA hai. O(n) time, O(h) space, lekin teen passes aur do lists. Interviewer yahan poochega: "ek hi pass mein?"

#### Optimal intuition
Pattern: **postorder return-up**. Contract dhyan se likho, poori trick wahi hai. `lca(node)` return karta hai:

- `null`, agar is subtree mein na p hai na q;
- `p` (ya `q`), agar sirf wahi is subtree mein hai;
- LCA, agar dono is subtree mein hain.

Ab cases:

1. `node == null` → `null`.
2. `node == p` ya `node == q` → `node` hi return kar do, neeche dekhne ki zaroorat nahi. Agar doosra node iske neeche hai, toh LCA yahi hai (node apna ancestor hai). Agar doosra kahin aur hai, toh upar koi ancestor dono sides ke results jod lega.
3. Warna `L = lca(left)`, `R = lca(right)`. **Dono non-null** → p aur q alag alag sides mein mile, toh yahi node unka pehla meeting point hai: `node` return karo. Sirf ek non-null → jo mila woh upar bhej do (ho sakta hai woh already LCA ho). Dono null → `null`.

#### Dry run
p = 6, q = 4 (expected 5). Calls postorder mein khatam hoti hain:

| Call | Kya hua | Return |
|---|---|---|
| `lca(6)` | node == p | 6 |
| `lca(7)` | dono bachche null | null |
| `lca(4)` | node == q | 4 |
| `lca(2)` | L = null, R = 4 | 4 |
| `lca(5)` | L = 6, R = 4: dono non-null | **5** |
| `lca(0)`, `lca(8)` | kuch nahi mila | null, null |
| `lca(1)` | L = null, R = null | null |
| `lca(3)` | L = 5, R = null | 5 |

Answer 5. Dhyan do: `lca(2)` ne 4 return kiya, LCA nahi; uska matlab tha "mere subtree mein sirf q hai". Return value ka matlab context se badalta hai, isliye contract likhna zaroori hai.

#### Java code
```java
class Solution {
    // Contract: null if neither p nor q is in this subtree, p or q if exactly one of them is,
    // and their lowest common ancestor if both are.
    public TreeNode lowestCommonAncestor(TreeNode root, TreeNode p, TreeNode q) {
        if (root == null || root == p || root == q) return root;   // found one of them (or nothing)
        TreeNode left = lowestCommonAncestor(root.left, p, q);
        TreeNode right = lowestCommonAncestor(root.right, p, q);
        if (left != null && right != null) return root;            // p and q are on different sides
        return left != null ? left : right;                        // pass up whatever was found
    }
}
```

#### Complexity
Time: O(n) — har node zyada se zyada ek baar. Space: O(h) recursion. Constraints mein n 10^5 tak hai, toh bahut skewed tree pe Java stack ka risk rehta hai. Iterative alternative: parent map banao, p ke saare ancestors ek set mein daalo, phir q se upar chalo jab tak set ka koi node na mile.

#### Common mistakes
- `node == p` milne ke baad bhi neeche search karte rehna: zaroorat nahi, aur bina saaf contract ke "p ke neeche q" wala case aksar galat ho jaata hai.
- BST wala logic (values compare karke left/right chunna) yahan lagana: ye general binary tree hai, koi ordering nahi. BST ka LCA agle topic mein.
- `node.val == p.val` compare karna: is question mein values unique hain toh chal jaayega, lekin node reference (`==`) compare karna sahi aadat hai.
- Ye code maanta hai ki p aur q dono tree mein hain. Agar ek missing ho sakta hai (aisa variant bhi poocha jaata hai), toh ye galti se p return kar dega; wahan alag se ginna padta hai ki dono mile ya nahi.
:::

::: tutorial binary-tree-right-side-view
#### Problem (apne words mein)
Tree ke right side khade hoke dekho: har level pe sirf sabse right wala node dikhega. Upar se neeche woh values return karo.

Example: `[1,2,3,null,5,null,4]` → `[1, 3, 4]`. `[1,2,3,4]` → `[1, 3, 4]`. `[]` → `[]`.

```text
 [1,2,3,null,5,null,4]          [1,2,3,4]
         1                          1
        / \                        / \
       2   3                      2   3
        \   \                    /
         5   4                  4
```

#### Brute force
Pehle ek galat shortcut: "root se sirf right pointers follow karo." Doosre tree pe ye `[1, 3]` deta hai, jabki 4 bhi dikhta hai: level 2 pe 4 hi sabse right wala node hai, chahe woh left subtree mein ho. Right view **har level ka aakhri node** hai, right subtree ka nahi.

Sahi brute force: poora level order (pichhla tutorial) nikaalo, phir har level list ka aakhri element lo. O(n) time, lekin saare levels ki lists store hoti hain jabki har level se ek hi value chahiye.

#### Optimal intuition
Pattern: **BFS, har level ka aakhri node**. `levelSize` loop mein `i == levelSize - 1` wala node us level ka rightmost hai; sirf use result mein daalo. Koi level lists nahi.

DFS alternative: **right pehle, left baad mein** visit karo, aur `depth` saath le jao. Har depth pe jo node **sabse pehle** pahunchta hai, woh rightmost hai, kyunki right side pehle explore hui. "Is depth pe pehli baar aaye" ka check: `depth == res.size()`.

#### Dry run
BFS, `[1,2,3,4]` pe:

| Level | Queue (shuru mein) | `levelSize` | `i == levelSize - 1` wala node | `res` |
|---|---|---|---|---|
| 0 | [1] | 1 | 1 | [1] |
| 1 | [2, 3] | 2 | 3 | [1, 3] |
| 2 | [4] | 1 | 4 | [1, 3, 4] |

DFS (right pehle), same tree pe:

| Call `(node, depth)` | `res.size()` | Action | `res` |
|---|---|---|---|
| (1, 0) | 0 | 0 == 0, add | [1] |
| (3, 1) | 1 | 1 == 1, add | [1, 3] |
| (2, 1) | 2 | 1 != 2, skip | [1, 3] |
| (4, 2) | 2 | 2 == 2, add | [1, 3, 4] |

#### Java code
BFS:

```java
class Solution {
    public List<Integer> rightSideView(TreeNode root) {
        List<Integer> res = new ArrayList<>();
        if (root == null) return res;
        Deque<TreeNode> q = new ArrayDeque<>();
        q.offer(root);
        while (!q.isEmpty()) {
            int levelSize = q.size();
            for (int i = 0; i < levelSize; i++) {
                TreeNode node = q.poll();
                if (i == levelSize - 1) res.add(node.val);   // rightmost node of this level
                if (node.left != null) q.offer(node.left);
                if (node.right != null) q.offer(node.right);
            }
        }
        return res;
    }
}
```

DFS (right first):

```java
class Solution {
    public List<Integer> rightSideView(TreeNode root) {
        List<Integer> res = new ArrayList<>();
        dfs(root, 0, res);
        return res;
    }

    // Right before left, so the first node reached at each depth is the rightmost one.
    private void dfs(TreeNode node, int depth, List<Integer> res) {
        if (node == null) return;
        if (depth == res.size()) res.add(node.val);   // first visit to this depth
        dfs(node.right, depth + 1, res);
        dfs(node.left, depth + 1, res);
    }
}
```

#### Complexity
Time: O(n) — har node ek baar. Space: BFS O(w), DFS O(h); result list O(h).

#### Common mistakes
- Sirf right pointers follow karna (upar wala `[1,2,3,4]` case).
- `i == 0` check karna: woh **left** side view deta hai.
- DFS mein left pehle visit karke "har depth ka pehla node" lena: woh bhi left view hai. Right-first rakho (ya left-first rakho lekin har baar `res.set(depth, val)` se overwrite karo, taaki aakhri wala jeete).
:::

::: tutorial construct-binary-tree-from-preorder-and-inorder-traversal
#### Problem (apne words mein)
Ek tree ke preorder aur inorder traversal arrays diye hain (saari values unique). Original tree bana ke uska root return karo.

Example: preorder `[3,9,20,15,7]`, inorder `[9,3,15,20,7]` → `[3,9,20,null,null,15,7]`. preorder `[-1]`, inorder `[-1]` → `[-1]`.

#### Brute force
Concept section wala idea seedha likh do: root = `preorder[0]`, inorder mein use linear search karo (index k), aur dono arrays ke hisse copy karke recurse karo.

```java
class Solution {
    public TreeNode buildTree(int[] preorder, int[] inorder) {
        if (preorder.length == 0) return null;
        TreeNode root = new TreeNode(preorder[0]);
        int k = 0;
        while (inorder[k] != preorder[0]) k++;                  // linear search: O(n) per node
        // the left subtree has exactly k nodes: preorder[1..k] and inorder[0..k-1]
        root.left = buildTree(Arrays.copyOfRange(preorder, 1, k + 1), Arrays.copyOfRange(inorder, 0, k));
        root.right = buildTree(Arrays.copyOfRange(preorder, k + 1, preorder.length),
                               Arrays.copyOfRange(inorder, k + 1, inorder.length));
        return root;
    }
}
```

Sahi hai, lekin har call pe linear search O(n) aur `copyOfRange` bhi O(n). Skewed tree pe n levels × O(n) = O(n²) time, aur copies ki memory bhi O(n²) tak.

#### Optimal intuition
Pattern: **divide by root index**. Dono bottlenecks hatao:

1. **Linear search** → shuru mein ek baar `HashMap<value, inorderIndex>` banao; root ka index O(1) mein.
2. **Array copies** → copy mat karo, inorder ki range `[lo, hi]` pass karo. Preorder ke liye ek shared pointer `preIdx` rakho jo hamesha "agle banne wale subtree ka root" pe point kare.

`preIdx` itna simple kyun hai? Preorder N L R hai: root, phir **poora** left subtree, phir **poora** right subtree. Agar tum bhi pehle root banao, phir poora left subtree build karo, phir right, toh tum preorder ko exactly usi order mein consume kar rahe ho jismein woh likha gaya tha. Har `build` call bas `preorder[preIdx++]` uthata hai. Isliye **left pehle build karna zaroori hai**.

Range khaali (`lo > hi`) → `null`. Yahi base case decide karta hai ki kaunsa child null hai.

#### Dry run
`preorder = [3,9,20,15,7]`, `inorder = [9,3,15,20,7]`. Index map: 9→0, 3→1, 15→2, 20→3, 7→4.

| Call `build(lo, hi)` | Inorder range | `preIdx` → root | `mid` | Left call | Right call |
|---|---|---|---|---|---|
| (0, 4) | [9, 3, 15, 20, 7] | 0 → 3 | 1 | (0, 0) | (2, 4) |
| (0, 0) | [9] | 1 → 9 | 0 | (0, −1) null | (1, 0) null |
| (2, 4) | [15, 20, 7] | 2 → 20 | 3 | (2, 2) | (4, 4) |
| (2, 2) | [15] | 3 → 15 | 2 | null | null |
| (4, 4) | [7] | 4 → 7 | 4 | null | null |

Paanchon preorder elements exactly ek baar use hue, aur tree `3 (9, 20 (15, 7))` ban gaya.

#### Java code
```java
class Solution {
    private int[] preorder;
    private Map<Integer, Integer> inIndex;     // value -> its position in inorder
    private int preIdx;                        // preorder[preIdx] = root of the next subtree we build

    public TreeNode buildTree(int[] preorder, int[] inorder) {
        this.preorder = preorder;
        this.inIndex = new HashMap<>();
        for (int i = 0; i < inorder.length; i++) inIndex.put(inorder[i], i);
        this.preIdx = 0;
        return build(0, inorder.length - 1);
    }

    // Builds the subtree whose inorder sequence is inorder[lo..hi] (both inclusive).
    private TreeNode build(int lo, int hi) {
        if (lo > hi) return null;                    // empty range: no subtree here
        int rootVal = preorder[preIdx++];            // preorder: the root comes first
        TreeNode root = new TreeNode(rootVal);
        int mid = inIndex.get(rootVal);              // splits inorder into left | root | right
        root.left = build(lo, mid - 1);              // LEFT first: preorder lists the left subtree first
        root.right = build(mid + 1, hi);
        return root;
    }
}
```

#### Complexity
Time: O(n) — map banana O(n), aur har node ek baar banta hai with O(1) map lookup. Space: O(n) map + O(h) recursion.

#### Common mistakes
- Right subtree pehle build karna: `preIdx` left subtree ke root ki jagah galat element utha lega aur tree galat banega. (Inorder + postorder wale version mein ulta hai: postorder ko peeche se padhte ho, toh wahan **right pehle**.)
- `preIdx` ko `int` parameter ki tarah pass karna: Java value copy karta hai, toh left subtree ne jitne elements consume kiye, woh right call ko pata hi nahi chalta. Field (ya `int[]`) rakho.
- Ranges mein off-by-one: brute force mein left subtree ka preorder `[1, k]` hai (`copyOfRange(preorder, 1, k + 1)`), kyunki left subtree mein exactly k nodes hain.
- Duplicate values: map mein ek value ka ek hi index bachega aur split galat ho jaayega. Question unique values guarantee karta hai; interview mein ye assumption bol ke chalo.
:::

::: tutorial binary-tree-maximum-path-sum
#### Problem (apne words mein)
Path = nodes ka aisa sequence jahan har do lagaataar nodes ke beech edge ho, aur koi node do baar na aaye. Path mein kam se kam ek node hona chahiye, aur root se guzarna zaroori nahi. Values negative bhi ho sakti hain. Sabse bada path sum return karo.

Example: `[1,2,3]` → 6 (2 → 1 → 3). `[-10,9,20,null,null,15,7]` → 42 (15 → 20 → 7). `[-3]` → −3.

#### Brute force
Har node ko path ka "sabse upar wala point" (mod) maano. Us node pe best path = `node.val` + (left mein neeche jaane wala best arm, agar positive ho) + (right ka best arm, agar positive ho). Har node ke arms ek alag helper DFS se nikaalo, jo uska poora subtree ghoomta hai. Har node pe O(subtree size) kaam → skewed tree pe O(n²).

#### Optimal intuition
Pattern: **gain from child + global answer**, bilkul diameter jaisa, bas edges ginne ki jagah values jodni hain. Ek postorder pass mein har node pe:

- `left = max(0, gain(node.left))`, `right = max(0, gain(node.right))`. **0 se clamp kyun?** Negative arm jodne se sum sirf ghatta hai; use chhod dena (0 lena) hamesha behtar hai. "Arm na lena" ka matlab path wahin khatam.
- **Record**: `node.val + left + right`, yaani is node pe mudne wala best path. `best` update karo.
- **Return**: `node.val + max(left, right)`. Parent ko sirf ek arm mil sakta hai, kyunki path fork nahi ho sakta.

`node.val` khud kabhi clamp nahi hota: path mein kam se kam ek node chahiye. Agar saare nodes negative hain, toh answer sabse "kam negative" node hai. Isliye `best` ki shuruaat `Integer.MIN_VALUE` se hoti hai, 0 se nahi.

#### Dry run
```text
      -10
      /  \
     9    20
         /  \
        15   7
```

| Node (postorder) | `left` = max(0, gain) | `right` | Record `val + left + right` | `best` | Return `val + max(left, right)` |
|---|---|---|---|---|---|
| 9 | 0 | 0 | 9 | 9 | 9 |
| 15 | 0 | 0 | 15 | 15 | 15 |
| 7 | 0 | 0 | 7 | 15 | 7 |
| 20 | 15 | 7 | 42 | **42** | 35 |
| −10 | 9 | 35 | 34 | 42 | 25 |

Answer 42. Root pe mudne wala path (9 → −10 → 20 → 15) sirf 34 deta hai.

#### Java code
```java
class Solution {
    private int best;

    public int maxPathSum(TreeNode root) {
        best = Integer.MIN_VALUE;          // not 0: an all-negative tree must return its largest value
        gain(root);
        return best;
    }

    // Contract: best sum of a path that starts at node and goes straight down (node itself included).
    private int gain(TreeNode node) {
        if (node == null) return 0;
        int left = Math.max(0, gain(node.left));        // a negative arm only hurts: drop it
        int right = Math.max(0, gain(node.right));
        best = Math.max(best, node.val + left + right); // the path that bends at node
        return node.val + Math.max(left, right);        // the parent can use only one arm
    }
}
```

#### Complexity
Time: O(n) — ek postorder pass. Space: O(h) recursion. Overflow check: n ≤ 3 × 10^4 aur |val| ≤ 1000, toh koi bhi sum 3 × 10^7 ke andar hai, `int` kaafi hai. Values 10^9 tak hoti toh `long` lena padta.

#### Common mistakes
- `best = 0` se shuru karna: `[-3]` pe 0 return hoga, jabki path khaali nahi ho sakta. `Integer.MIN_VALUE` lo.
- Record wali value (`val + left + right`) return kar dena: parent ko forked path mil jaata hai, jo valid path nahi hai.
- Bachchon ke gain ko 0 se clamp na karna: negative arm zabardasti judta hai aur answer chhota aata hai.
- `best` ki jagah `gain(root)` return kar dena: woh sirf root se neeche jaane wale paths dekhta hai, jabki best path kahin bhi mud sakta hai.
:::

::: tutorial serialize-and-deserialize-binary-tree
#### Problem (apne words mein)
Ek class `Codec` likho jismein do methods hon: `serialize(root)` tree ko ek string mein badle, aur `deserialize(data)` us string se bilkul wahi tree (same shape, same values) wapas banaye. String ka format tumhari marzi hai; check sirf ye hota hai ki round trip ke baad tree same hai. Values negative aur repeat bhi ho sakti hain.

Example: `[1,2,3,null,null,4,5]` → (koi bhi string) → `[1,2,3,null,null,4,5]`. `[]` → `[]`.

#### Brute force
Do tareeke jo pehle dimaag mein aate hain, aur dono kyun fail hote hain:

- **Heap-style array** (index i ke bachche 2i + 1 aur 2i + 2, khaali jagah pe null): perfect tree pe theek hai, lekin skewed tree pe array ka size 2^(h+1) − 1 ho jaata hai. 10^4 nodes ki seedhi line ke liye 2^10000 slots, impossible.
- **Preorder + inorder dono bhejo** (pichhla tutorial): sirf unique values pe chalta hai. `[1,1]` socho: "1 ka left child 1" aur "1 ka right child 1", dono ka preorder `[1,1]` aur inorder `[1,1]` hai. Kaunsa tree tha, pata hi nahi chalega.

#### Optimal intuition
Pattern: **preorder with null markers**. Preorder likho, lekin har `null` child ke liye bhi ek marker `#` likho, aur tokens ke beech comma. Markers batate hain ki har subtree kahan khatam hota hai, isliye inorder ki zaroorat nahi padti aur duplicates se koi farak nahi padta.

Deserialize mein exactly wahi recursion chalao jo serialize ne chalayi: agla token padho. `#` hai toh `null` return. Warna node banao, phir **uska left subtree padho** (recursive call), phir right. Tokens usi order mein consume hote hain jismein likhe gaye the, toh har token apni sahi jagah pahunchta hai.

Alternative: LeetCode ka khud ka format, yaani BFS level order with nulls (concept section ka `TreeBuilder`). Ye recursion use nahi karta, toh bahut gehre tree pe bhi safe hai. Dono codes neeche hain.

#### Dry run
```text
      1
     / \
    2   3
       / \
      4   5
```

Serialize (preorder, null pe `#`): `1,2,#,#,3,4,#,#,5,#,#`. 5 values + 6 markers, kyunki n nodes ke tree mein n + 1 null children hote hain.

Deserialize, token by token:

| # | Token | Kya hota hai |
|---|---|---|
| 1 | 1 | node 1 bana; ab 1 ka left padho |
| 2 | 2 | node 2 = `1.left`; ab 2 ka left padho |
| 3 | # | `2.left = null`; ab 2 ka right |
| 4 | # | `2.right = null`; 2 complete, wapas 1 pe → 1 ka right padho |
| 5 | 3 | node 3 = `1.right`; ab 3 ka left |
| 6 | 4 | node 4 = `3.left`; ab 4 ka left |
| 7 | # | `4.left = null` |
| 8 | # | `4.right = null`; 4 complete → 3 ka right |
| 9 | 5 | node 5 = `3.right` |
| 10 | # | `5.left = null` |
| 11 | # | `5.right = null`; 5, 3 aur 1 complete |

Saare 11 tokens exactly ek baar use hue aur tree wapas ban gaya.

#### Java code
Preorder with null markers (main answer):

```java
public class Codec {
    private static final String SEP = ",", NULL = "#";

    // Encodes a tree to a single string: preorder, with "#" for every missing child.
    public String serialize(TreeNode root) {
        StringBuilder sb = new StringBuilder();
        write(root, sb);
        return sb.toString();
    }

    private void write(TreeNode node, StringBuilder sb) {
        if (sb.length() > 0) sb.append(SEP);
        if (node == null) { sb.append(NULL); return; }
        sb.append(node.val);
        write(node.left, sb);
        write(node.right, sb);
    }

    // Decodes by reading the tokens in exactly the order serialize wrote them.
    public TreeNode deserialize(String data) {
        Deque<String> tokens = new ArrayDeque<>(Arrays.asList(data.split(SEP)));
        return read(tokens);
    }

    private TreeNode read(Deque<String> tokens) {
        String t = tokens.poll();
        if (t.equals(NULL)) return null;
        TreeNode node = new TreeNode(Integer.parseInt(t));
        node.left = read(tokens);       // the left subtree's tokens come first...
        node.right = read(tokens);      // ...then the right subtree's
        return node;
    }
}
```

BFS level order with nulls (recursion nahi, bahut gehre tree ke liye bhi safe):

```java
public class Codec {
    public String serialize(TreeNode root) {
        if (root == null) return "";
        StringBuilder sb = new StringBuilder();
        Queue<TreeNode> q = new LinkedList<>();        // LinkedList accepts null, ArrayDeque does not
        q.offer(root);
        while (!q.isEmpty()) {
            TreeNode node = q.poll();
            if (sb.length() > 0) sb.append(',');
            if (node == null) { sb.append('#'); continue; }
            sb.append(node.val);
            q.offer(node.left);                         // children go in even when null
            q.offer(node.right);
        }
        return sb.toString();
    }

    public TreeNode deserialize(String data) {
        if (data.isEmpty()) return null;
        String[] t = data.split(",");
        TreeNode root = new TreeNode(Integer.parseInt(t[0]));
        Deque<TreeNode> q = new ArrayDeque<>();          // only real nodes wait here for their children
        q.offer(root);
        int i = 1;
        while (!q.isEmpty()) {
            TreeNode node = q.poll();
            if (!t[i].equals("#")) { node.left = new TreeNode(Integer.parseInt(t[i])); q.offer(node.left); }
            i++;
            if (!t[i].equals("#")) { node.right = new TreeNode(Integer.parseInt(t[i])); q.offer(node.right); }
            i++;
        }
        return root;
    }
}
```

BFS version mein har real node apne do child tokens likhta hai (null ho toh `#`), aur deserializer har real node ke liye exactly do tokens padhta hai. Isliye index kabhi array se bahar nahi jaata.

#### Complexity
Time: O(n) dono taraf — har node aur har null marker ek baar likha aur ek baar padha jaata hai (`StringBuilder` ki wajah se append O(1) amortised). Space: O(n) string aur tokens; preorder version mein O(h) recursion bhi, BFS version mein O(w) queue.

#### Common mistakes
- Null markers na likhna: bina markers ke akela preorder ambiguous hai (`[1,2]` left hai ya right?).
- Recursion mein `String s += ...` karna: har concatenation poori string copy karta hai, O(n²). `StringBuilder` lo.
- Tokens ke beech separator na rakhna: "12" ek number hai ya 1 aur 2? Negative values (`-7`) bhi aati hain. Har token ke beech comma.
- Deserialize ka position index ek field mein rakhna aur reset na karna: same `Codec` object pe doosri baar `deserialize` call hua toh purani position se padhna shuru karega. Local deque ya iterator stateless hai.
:::

::: quiz
@q Is tree ka **postorder** traversal kya hai?
```text
      1
     / \
    2   3
   / \
  4   5
```
@options
- 4 5 2 3 1
- 4 2 5 1 3
- 1 2 4 5 3
- 1 2 3 4 5
@answer 1
@explain Postorder = L R N: pehle 2 ka poora subtree (4, 5, phir 2), phir 3, aur sabse aakhir mein root 1. Option 2 inorder hai, option 3 preorder, option 4 level order.
:::

::: quiz
@q Is tree mein node 2 ki **depth** aur **height** (edges mein) kya hai?
```text
        1
       / \
      2   3
     /
    4
   /
  5
```
@options
- depth 1, height 2
- depth 2, height 1
- depth 1, height 3
- depth 2, height 3
@answer 1
@explain Depth root se neeche naapi jaati hai: 1 → 2 ek edge, toh depth 1. Height node se uski sabse door leaf tak: 2 → 4 → 5 do edges, toh height 2. Tree ki height (root ki height) 3 hai.
:::

::: quiz
@q LeetCode format `[1,null,2,3]` kis tree ko represent karta hai?
@options
- 1 ka left null, right 2; aur 2 ka left child 3
- 1 ka left null, right 2; aur 2 ka right child 3
- 1 ka left child 2, right child 3
- 1 → 2 → 3, sab left children
@answer 1
@explain Level order mein padho: 1 root. Agle do slots 1 ke children: `null` (left) aur 2 (right). Null ke koi slots nahi hote, toh agle do slots 2 ke children: 3 (left) aur array khatam, matlab right null.
:::

::: quiz
@q Level order mein ye loop likha. Tree `[1,2,3]` (1 ke bachche 2 aur 3) pe `res` kya banega?
```java nocheck
while (!q.isEmpty()) {
    List<Integer> level = new ArrayList<>();
    for (int i = 0; i < q.size(); i++) {
        TreeNode node = q.poll();
        level.add(node.val);
        if (node.left != null) q.offer(node.left);
        if (node.right != null) q.offer(node.right);
    }
    res.add(level);
}
```
@options
- [[1], [2, 3]]
- [[1, 2], [3]]
- [[1, 2, 3]]
- Infinite loop
@answer 2
@explain i = 0: size 1, 1 nikla aur 2, 3 jud gaye (size 2). i = 1: size ab 2 hai, toh 2 bhi isi level mein nikal gaya (size 1). i = 2: 2 < 1 false. Pehla level [1, 2] ban gaya. `q.size()` loop ke andar badalta hai, isliye `levelSize` ka snapshot pehle lena zaroori hai.
:::

::: quiz
@q "Har node pe left aur right subtree ki heights jodo; sabse bada jod answer hai, aur woh kisi bhi node pe ban sakta hai." Ye kis pattern ka signal hai?
@options
- BFS level order
- Pure return-up: answer seedha f(root) hai
- Global answer: height return karo, lh + rh ek field mein record karo
- Parent map + BFS
@answer 3
@explain Ye diameter hai. Mudha hua path (lh + rh) parent extend nahi kar sakta, isliye use return nahi kar sakte. Return value height hai (parent ke kaam ki), aur "through this node" wali value alag se `best` mein record hoti hai.
:::

::: quiz
@q Ek skewed tree (har node ka sirf left child) mein n = 10^5 nodes hain. Recursive DFS ki space complexity kya hai, aur Java mein kya risk hai?
@options
- O(log n), koi risk nahi
- O(1), kyunki koi extra data structure nahi bana
- O(n), aur `StackOverflowError` ka risk
- O(n log n)
@answer 3
@explain Recursion ka space = maximum depth = height h. Skewed tree mein h = n − 1, toh O(n) frames ek saath stack pe. Java mein ~10^5 depth risky hai; aise mein iterative (explicit stack ya BFS) version likho.
:::

::: quiz
@q Distinct values wale binary tree ko uniquely wapas banane ke liye kaunsi pair of traversals hamesha kaafi hai?
@options
- Preorder + postorder
- Preorder + inorder
- Sirf level order (bina null markers ke)
- Sirf preorder (bina null markers ke)
@answer 2
@explain Preorder root batata hai, inorder use left aur right mein baant deta hai. Preorder + postorder dono "ek bachche wala node: bachcha left mein hai ya right mein?" ka jawab nahi dete, toh `[1,2]` jaise cases ambiguous rehte hain.
:::

::: quiz
@q Max path sum mein `best = 0` se shuru kiya (baaki code sahi hai). Tree `[-3]` (sirf ek node) pe kya return hoga?
@options
- -3
- 0
- Integer.MIN_VALUE
- Exception
@answer 2
@explain Record step `max(0, -3 + 0 + 0)` deta hai, toh `best` 0 hi rehta hai. Lekin path mein kam se kam ek node hona chahiye, sahi jawab −3 hai. Isliye `best = Integer.MIN_VALUE` se shuru karo.
:::

::: quiz
@q Invert mein ye likha. Tree `[1,2,3]` pe result kya hoga?
```java nocheck
public TreeNode invertTree(TreeNode root) {
    if (root == null) return null;
    root.left = invertTree(root.right);
    root.right = invertTree(root.left);
    return root;
}
```
@options
- [1,3,2], sahi mirror
- 1 ke dono taraf node 3, aur node 2 kho gaya
- [1,2,3], kuch nahi badla
- StackOverflowError
@answer 2
@explain Pehli line `root.left` mein 3 daal deti hai. Doosri line `invertTree(root.left)` ab 3 ko hi invert karti hai aur `root.right` mein bhi 3 aa jaata hai. Purana left (2) ka reference kahin nahi bacha. Fix: dono results pehle temp variables mein lo, phir assign karo.
:::

::: quiz
@q "Target node se exactly distance K wale saare nodes do" (upar wale ancestors aur unke doosre subtrees bhi count hote hain). Sabse seedha approach?
@options
- Inorder traversal karke target ke index se ±K
- Sirf target ke subtree mein depth K tak DFS
- Parent map banao (tree → undirected graph), phir target se BFS with visited set, level K
- Root se level order, aur target ke level + K wala level
@answer 3
@explain Distance K wale nodes upar aur sibling subtrees mein bhi hote hain, aur `TreeNode` upar nahi ja sakta. Parent map se har node ke teen padosi (left, right, parent) ban jaate hain. BFS ka level hi distance hai, aur visited set child → parent → child ka chakkar rokta hai.
:::


<!-- ===== Practice set (hint + approach) ===== -->

::: practice binary-tree-preorder-traversal
@hint
Recursive toh teen line ka hai. Iterative mein call stack ki jagah apna `Deque` lo. Node pop karte hi print hota hai, lekin left pehle chahiye, toh children kis order mein push karoge?
@approach
Explicit stack. Root push karo. Loop: pop, value add karo, phir **pehle right, phir left** push karo. Stack LIFO hai, toh left pehle pop hoga aur poora left subtree right se pehle khatam hoga: yahi root, left, right hai.

Follow-up "O(1) extra space": Morris traversal (har node ke left subtree ke rightmost node se temporary thread wapas node tak). Interview mein naam aur idea kaafi hai; Flatten wale practice mein isi idea ka chhota roop hai.

Time: O(n). Space: O(h) stack (skewed tree pe O(n)).

```java
class Solution {
    public List<Integer> preorderTraversal(TreeNode root) {
        List<Integer> res = new ArrayList<>();
        if (root == null) return res;
        Deque<TreeNode> stack = new ArrayDeque<>();
        stack.push(root);
        while (!stack.isEmpty()) {
            TreeNode node = stack.pop();
            res.add(node.val);                                  // visit on pop
            if (node.right != null) stack.push(node.right);     // right first...
            if (node.left != null) stack.push(node.left);       // ...so left is popped first
        }
        return res;
    }
}
```
:::

::: practice same-tree
@hint
Do trees same tabhi hain jab roots ki value same ho **aur** dono left subtrees same hon **aur** dono right subtrees same hon. Base case: dono null, ya sirf ek null.
@approach
Parallel recursion: dono trees ko saath saath chalao. `p` ya `q` mein se koi null hai toh answer `p == q` (dono null → true, sirf ek null → false). Warna value match karo aur left-left, right-right recursively compare karo. `&&` short-circuit karta hai, toh pehla mismatch milte hi baaki tree chhoot jaata hai.

Ye chhota helper aage bahut kaam aayega: Subtree of Another Tree, Symmetric Tree, Merge Two Trees sab isi shape ke hain.

Time: O(min(m, n)). Space: O(h).

```java
class Solution {
    public boolean isSameTree(TreeNode p, TreeNode q) {
        if (p == null || q == null) return p == q;   // both null -> true, only one null -> false
        return p.val == q.val
                && isSameTree(p.left, q.left)
                && isSameTree(p.right, q.right);
    }
}
```
:::

::: practice subtree-of-another-tree
@hint
`subRoot` agar `root` ke andar hai, toh kisi na kisi node se shuru hone wala poora subtree usse exactly match karega. Har node pe Same Tree wala check chala do.
@approach
Do functions. `isSame(a, b)` = Same Tree wala parallel compare. `isSubtree(root, sub)`: root null → false; warna `isSame(root, sub)` ya left mein dhoondo ya right mein dhoondo. Dhyan do: match **poora** hona chahiye, leaves tak. `sub` ke neeche jo nahi hai woh `root` ke us hisse mein bhi nahi hona chahiye; `isSame` ye apne aap check karta hai.

Follow-up "O(m + n)": dono trees ko null markers ke saath serialize karo (har value ke aage separator, jaise `,12` aur `#`, taaki `2` galti se `12` ke andar match na ho), phir KMP se substring dhoondo.

Time: O(m·n) worst case. Space: O(h).

```java
class Solution {
    public boolean isSubtree(TreeNode root, TreeNode subRoot) {
        if (root == null) return false;
        return isSame(root, subRoot)
                || isSubtree(root.left, subRoot)
                || isSubtree(root.right, subRoot);
    }

    private boolean isSame(TreeNode a, TreeNode b) {
        if (a == null || b == null) return a == b;
        return a.val == b.val && isSame(a.left, b.left) && isSame(a.right, b.right);
    }
}
```
:::

::: practice balanced-binary-tree
@hint
Har node pe height nikaal ke compare karoge toh height baar baar calculate hogi. Kya ek hi postorder pass mein height bhi upar bhej sakte ho aur "yahan already unbalanced hai" ka signal bhi?
@approach
Height with sentinel. `height(node)` normal height return karta hai, lekin agar is subtree mein kahin bhi imbalance hai toh `-1` return karta hai. Postorder: left ki height lo (−1 hai toh turant −1), right ki lo (−1 hai toh −1), phir `|lh − rh| > 1` toh −1, warna `1 + max(lh, rh)`. Answer: `height(root) != -1`.

Naive version (har node pe `depth()` call karke compare) O(n²) hai skewed tree pe; ye wala har node ek hi baar dekhta hai. Yahi "children se kya chahiye, upar kya bhejun" wala model hai: ek int mein do cheezein pack kar di.

Time: O(n). Space: O(h).

```java
class Solution {
    public boolean isBalanced(TreeNode root) {
        return height(root) != -1;
    }

    // Height of the subtree, or -1 if any node inside it is unbalanced.
    private int height(TreeNode node) {
        if (node == null) return 0;
        int lh = height(node.left);
        if (lh == -1) return -1;
        int rh = height(node.right);
        if (rh == -1) return -1;
        if (Math.abs(lh - rh) > 1) return -1;
        return 1 + Math.max(lh, rh);
    }
}
```
:::

::: practice symmetric-tree
@hint
Tree symmetric hai matlab left subtree, right subtree ka **mirror** hai. Do subtrees mirror kab hote hain? Same Tree jaisa hi compare, bas pairing ulti.
@approach
Mirror recursion. `isMirror(a, b)`: dono null → true, ek null → false, values alag → false. Warna `a.left` ko `b.right` se aur `a.right` ko `b.left` se compare karo (bahar wale jode aur andar wale jode). Answer `isMirror(root.left, root.right)`.

Follow-up "iteratively bhi karo": queue mein **pairs** daalo (do do node ek saath), har pair pe wahi teen checks, phir `(a.left, b.right)` aur `(a.right, b.left)` push. Queue mein null bhi jaata hai, isliye `ArrayDeque` nahi chalega (woh null reject karta hai); `LinkedList` lo.

Time: O(n). Space: O(h) recursive, O(width) iterative.

```java
class Solution {
    public boolean isSymmetric(TreeNode root) {
        return root == null || isMirror(root.left, root.right);
    }

    private boolean isMirror(TreeNode a, TreeNode b) {
        if (a == null || b == null) return a == b;
        return a.val == b.val
                && isMirror(a.left, b.right)    // outer pair
                && isMirror(a.right, b.left);   // inner pair
    }
}
```

Iterative version:

```java
class Solution {
    public boolean isSymmetric(TreeNode root) {
        if (root == null) return true;
        Queue<TreeNode> q = new LinkedList<>();          // LinkedList allows null, ArrayDeque does not
        q.offer(root.left);
        q.offer(root.right);
        while (!q.isEmpty()) {
            TreeNode a = q.poll(), b = q.poll();         // always taken in pairs
            if (a == null && b == null) continue;
            if (a == null || b == null || a.val != b.val) return false;
            q.offer(a.left);  q.offer(b.right);
            q.offer(a.right); q.offer(b.left);
        }
        return true;
    }
}
```
:::

::: practice path-sum-ii
@hint
Path Sum wala DFS, bas ab poore paths chahiye. Ek hi `List` neeche le jao, node pe add karo, wapas aate waqt hata do. Leaf pe sum match ho toh list ki **copy** save karo.
@approach
Root-to-leaf DFS + backtracking. State neeche jaati hai: `remaining` (target minus ab tak ka sum) aur current `path`. Har node pe: `path.add(val)`, `remaining -= val`. Leaf hai aur `remaining == 0` → `res.add(new ArrayList<>(path))`. Warna dono children pe recurse. Return se pehle `path.remove(path.size() - 1)` (backtrack), chahe leaf ho ya na ho.

Do classic galtiyan: copy ki jagah wahi `path` object add kar dena (end mein sab khaali dikhte hain), aur "sum pehle hi target ho gaya toh ruk jao" wala pruning: values negative bhi ho sakti hain, toh leaf tak jaana hi padega.

Time: O(n·h) (har leaf pe path copy, worst case O(n²)). Space: O(h) path + recursion, output alag.

```java
class Solution {
    public List<List<Integer>> pathSum(TreeNode root, int targetSum) {
        List<List<Integer>> res = new ArrayList<>();
        dfs(root, targetSum, new ArrayList<>(), res);
        return res;
    }

    private void dfs(TreeNode node, int remaining, List<Integer> path, List<List<Integer>> res) {
        if (node == null) return;
        path.add(node.val);
        remaining -= node.val;
        if (node.left == null && node.right == null) {
            if (remaining == 0) res.add(new ArrayList<>(path));   // save a copy, not the live list
        } else {
            dfs(node.left, remaining, path, res);
            dfs(node.right, remaining, path, res);
        }
        path.remove(path.size() - 1);                             // backtrack
    }
}
```
:::

::: practice path-sum-iii
@hint
Path ab kahin se bhi shuru ho sakta hai (bas neeche ki taraf jaaye). Root se current node tak ek "array" hi toh hai. [Prefix Sum](#/topic/dsa-03) mein "Subarray Sum Equals K" kaise kiya tha?
@approach
Prefix sum on tree paths. Root se current node tak ka running sum `sum` rakho. Koi path jo current node pe khatam hota hai aur sum `target` deta hai, woh tab exist karta hai jab upar ke kisi node tak ka prefix `sum − target` ho. Toh current root-to-node path ke prefixes ka `HashMap<prefix, count>` rakho:

1. `count.put(0, 1)` (khaali prefix, taaki root se shuru hone wale paths bhi gine jaayein).
2. Node pe: `sum += val`, `ans += count[sum − target]`, phir `count[sum]++`.
3. Dono children pe recurse.
4. Wapas jaate waqt `count[sum]--` (backtrack): ye prefix sibling branch ke path pe nahi hai.

Values 10^9 tak hain, sum `int` mein overflow karega, isliye `long`. Brute force (har node se neeche DFS) O(n²) hai.

Time: O(n). Space: O(n) map + O(h) recursion.

```java
class Solution {
    public int pathSum(TreeNode root, int targetSum) {
        Map<Long, Integer> count = new HashMap<>();
        count.put(0L, 1);                                    // empty prefix: paths starting at the root
        return dfs(root, 0L, targetSum, count);
    }

    private int dfs(TreeNode node, long sum, int target, Map<Long, Integer> count) {
        if (node == null) return 0;
        sum += node.val;
        int res = count.getOrDefault(sum - target, 0);       // paths ending at this node
        count.merge(sum, 1, Integer::sum);
        res += dfs(node.left, sum, target, count) + dfs(node.right, sum, target, count);
        count.merge(sum, -1, Integer::sum);                  // backtrack: leave this root-to-node path
        return res;
    }
}
```
:::

::: practice binary-tree-zigzag-level-order-traversal
@hint
Normal level order BFS hi hai. Bas har level ke baad direction palat do. Queue ka order mat chhedo; sirf level ki list kis taraf bharti hai, woh badlo.
@approach
BFS with direction flag. `levelSize` wala standard BFS, children hamesha left phir right queue mein. Har level ke liye ek `LinkedList<Integer>`: `leftToRight` true hai toh `addLast`, false hai toh `addFirst`. Level khatam → list result mein, flag flip.

Galti jo log karte hain: queue mein children ka order hi ulta kar dena. Isse agle level ka order bigad jaata hai. Order sirf output list mein badlo. (Alternative: normal level banao aur odd levels pe `Collections.reverse`.)

Time: O(n). Space: O(width).

```java
class Solution {
    public List<List<Integer>> zigzagLevelOrder(TreeNode root) {
        List<List<Integer>> res = new ArrayList<>();
        if (root == null) return res;
        Queue<TreeNode> q = new ArrayDeque<>();
        q.offer(root);
        boolean leftToRight = true;
        while (!q.isEmpty()) {
            int size = q.size();
            LinkedList<Integer> level = new LinkedList<>();
            for (int i = 0; i < size; i++) {
                TreeNode node = q.poll();
                if (leftToRight) level.addLast(node.val);
                else level.addFirst(node.val);               // fill this level from the other end
                if (node.left != null) q.offer(node.left);   // queue order never changes
                if (node.right != null) q.offer(node.right);
            }
            res.add(level);
            leftToRight = !leftToRight;
        }
        return res;
    }
}
```
:::

::: practice flatten-binary-tree-to-linked-list
@hint
Final list preorder order mein hai (root, left, right). Agar tree ko **ulte** preorder (right, left, root) mein visit karo, toh har node ko bas "ab tak bani list" ke aage jodna hai.
@approach
Reverse preorder + `prev`. `prev` = ab tak flatten hui list ka head (shuru mein null). Visit order: right subtree, left subtree, phir node. Node pe: `node.right = prev`, `node.left = null`, `prev = node`. Kyunki right aur left pehle process ho chuke, unke pointers badalne se koi node kho nahi jaata.

Follow-up "O(1) extra space" (Morris idea): `cur = root` se chalo. Agar `cur.left` hai, toh left subtree ka rightmost node `pre` dhoondo; preorder mein `cur.right` theek `pre` ke baad aata hai. Toh `pre.right = cur.right`, `cur.right = cur.left`, `cur.left = null`. Phir `cur = cur.right`. Har edge rightmost-walk mein max ek baar chalti hai, toh total O(n).

Time: O(n). Space: O(h) recursive; Morris version O(1).

```java
class Solution {
    private TreeNode prev;

    public void flatten(TreeNode root) {
        prev = null;
        build(root);
    }

    // Visits right, left, node: reverse preorder. prev is the head of the already-flattened rest.
    private void build(TreeNode node) {
        if (node == null) return;
        build(node.right);
        build(node.left);
        node.right = prev;
        node.left = null;
        prev = node;
    }
}
```

O(1) space version:

```java
class Solution {
    public void flatten(TreeNode root) {
        TreeNode cur = root;
        while (cur != null) {
            if (cur.left != null) {
                TreeNode pre = cur.left;
                while (pre.right != null) pre = pre.right;   // last node of the left subtree in preorder
                pre.right = cur.right;                       // right subtree comes right after it
                cur.right = cur.left;
                cur.left = null;
            }
            cur = cur.right;
        }
    }
}
```
:::

::: practice all-nodes-distance-k-in-binary-tree
@hint
Target se doori `k` wale nodes upar (parent ki taraf) bhi ho sakte hain, lekin tree mein upar jaane ka pointer hi nahi hai. Pehle har node ka parent note kar lo, phir tree ek undirected graph ban jaata hai.
@approach
Parent map + BFS. Step 1: DFS se `parent` map bharo (node → parent). Step 2: `target` se multi-direction BFS: har node ke teen padosi hain, `left`, `right`, `parent.get(node)`. `seen` set zaroori hai, warna parent → child → parent mein ghoomte rahoge. Level by level `k` baar expand karo; jo nodes queue mein bache, wahi answer hain.

`k == 0` → sirf target. Map key `TreeNode` (reference) rakho, value nahi; is problem mein values unique hain, lekin reference wali aadat safe hai.

Time: O(n). Space: O(n).

```java
class Solution {
    public List<Integer> distanceK(TreeNode root, TreeNode target, int k) {
        Map<TreeNode, TreeNode> parent = new HashMap<>();
        fillParents(root, null, parent);

        Queue<TreeNode> q = new ArrayDeque<>();
        Set<TreeNode> seen = new HashSet<>();
        q.offer(target);
        seen.add(target);
        for (int dist = 0; dist < k && !q.isEmpty(); dist++) {
            int size = q.size();
            for (int i = 0; i < size; i++) {
                TreeNode node = q.poll();
                for (TreeNode next : new TreeNode[]{node.left, node.right, parent.get(node)}) {
                    if (next != null && seen.add(next)) q.offer(next);
                }
            }
        }
        List<Integer> res = new ArrayList<>();
        for (TreeNode node : q) res.add(node.val);           // exactly distance k
        return res;
    }

    private void fillParents(TreeNode node, TreeNode par, Map<TreeNode, TreeNode> parent) {
        if (node == null) return;
        parent.put(node, par);
        fillParents(node.left, node, parent);
        fillParents(node.right, node, parent);
    }
}
```
:::

::: practice binary-tree-postorder-traversal
@hint
Postorder = left, right, root. Iska ulta root, right, left hai, jo preorder jaisa hi hai (bas children ka push order badlo). Kya ulta karke ulta kar sakte ho?
@approach
Reverse trick. Preorder wala stack loop chalao lekin **pehle left, phir right** push karo; isse order root, right, left banta hai. Har value list ke **aage** daalo (`addFirst`), toh final list left, right, root ho jaati hai.

Follow-up "reverse kiye bina, ek stack se": `cur` se left left jaate hue sab push karo. Phir `top = peek()`. Agar `top.right` hai aur abhi visit nahi hua (`!= lastVisited`), toh `cur = top.right`; warna `top` ko pop karke visit karo aur `lastVisited = top`. Ye "sach mein" postorder visit karta hai, jo tab kaam aata hai jab visit pe children ka result chahiye.

Time: O(n). Space: O(h).

```java
class Solution {
    public List<Integer> postorderTraversal(TreeNode root) {
        LinkedList<Integer> res = new LinkedList<>();
        if (root == null) return res;
        Deque<TreeNode> stack = new ArrayDeque<>();
        stack.push(root);
        while (!stack.isEmpty()) {
            TreeNode node = stack.pop();
            res.addFirst(node.val);                          // root, right, left reversed = left, right, root
            if (node.left != null) stack.push(node.left);
            if (node.right != null) stack.push(node.right);
        }
        return res;
    }
}
```

One-stack version:

```java
class Solution {
    public List<Integer> postorderTraversal(TreeNode root) {
        List<Integer> res = new ArrayList<>();
        Deque<TreeNode> stack = new ArrayDeque<>();
        TreeNode cur = root, lastVisited = null;
        while (cur != null || !stack.isEmpty()) {
            while (cur != null) {                            // go left as far as possible
                stack.push(cur);
                cur = cur.left;
            }
            TreeNode top = stack.peek();
            if (top.right != null && top.right != lastVisited) {
                cur = top.right;                             // right subtree still pending
            } else {
                res.add(top.val);                            // both subtrees done
                lastVisited = stack.pop();
            }
        }
        return res;
    }
}
```
:::

::: practice path-sum
@hint
Har step pe target mein se node ki value ghata do aur bacha hua target neeche bhejo. Check sirf **leaf** pe hota hai.
@approach
Root-to-leaf DFS, state neeche jaati hai. Null → false (khaali tree mein koi path nahi, target 0 ho tab bhi). Leaf (dono children null) → `targetSum == root.val`. Warna `rest = targetSum − root.val` lekar left ya right mein dhoondo.

Trap: sirf ek child wala node leaf nahi hai. Agar null child pe `targetSum == 0` check kar diya toh `[1, 2]` jaise tree mein target 1 pe galat true milega (root ke null right child ke through).

Time: O(n). Space: O(h).

```java
class Solution {
    public boolean hasPathSum(TreeNode root, int targetSum) {
        if (root == null) return false;
        if (root.left == null && root.right == null) return targetSum == root.val;   // leaf check
        int rest = targetSum - root.val;
        return hasPathSum(root.left, rest) || hasPathSum(root.right, rest);
    }
}
```
:::

::: practice count-good-nodes-in-binary-tree
@hint
Node "good" hai agar root se us tak ke raaste pe usse bada koi nahi. Toh har node ko bas itna chahiye: upar ke raaste ka max kya tha?
@approach
DFS carrying max (state neeche jaati hai). `dfs(node, maxSoFar)`: null → 0. `node.val >= maxSoFar` toh ye good hai (1, warna 0). Children ko `max(maxSoFar, node.val)` bhejo aur unke counts jod do. Shuru `Integer.MIN_VALUE` se (ya `root.val` se), root hamesha good hota hai.

`>=` dhyan se: barabar value wala node bhi good hai.

Time: O(n). Space: O(h).

```java
class Solution {
    public int goodNodes(TreeNode root) {
        return dfs(root, Integer.MIN_VALUE);
    }

    private int dfs(TreeNode node, int maxSoFar) {
        if (node == null) return 0;
        int good = node.val >= maxSoFar ? 1 : 0;
        int newMax = Math.max(maxSoFar, node.val);
        return good + dfs(node.left, newMax) + dfs(node.right, newMax);
    }
}
```
:::

::: practice maximum-width-of-binary-tree
@hint
Width mein beech ke missing (null) positions bhi gine jaate hain. Heap jaisi numbering socho: node `i` ke children `2i` aur `2i + 1`. Gehre skewed tree mein ye numbers kitne bade ho jaayenge?
@approach
BFS with position index. Har node ke saath uski position queue mein rakho. Level ki width = aakhri position − pehli position + 1.

Overflow trap: 3000 depth ke tree mein `2^i` long mein bhi nahi samaata. Fix: har level pe positions ko us level ki pehli position se **re-base** karo (`p − first`). Differences wahi rehte hain, aur numbers width ke andar rehte hain, jo `int` mein fit hone ki guarantee hai. Children `2p`, `2p + 1` ke liye `long` lo taaki doubling bhi safe rahe.

Time: O(n). Space: O(width).

```java
class Solution {
    public int widthOfBinaryTree(TreeNode root) {
        if (root == null) return 0;
        Queue<TreeNode> nodes = new ArrayDeque<>();
        Queue<Long> pos = new ArrayDeque<>();
        nodes.offer(root);
        pos.offer(0L);
        long best = 0;
        while (!nodes.isEmpty()) {
            int size = nodes.size();
            long first = pos.peek(), last = 0;
            for (int i = 0; i < size; i++) {
                TreeNode node = nodes.poll();
                long p = pos.poll() - first;                 // re-base so numbers stay small
                last = p;
                if (node.left != null) { nodes.offer(node.left); pos.offer(2 * p); }
                if (node.right != null) { nodes.offer(node.right); pos.offer(2 * p + 1); }
            }
            best = Math.max(best, last + 1);                 // first is 0 after re-basing
        }
        return (int) best;
    }
}
```
:::

::: practice minimum-depth-of-binary-tree
@hint
Sabse paas wala **leaf** chahiye. BFS level by level chalta hai; pehla leaf jo mile, uska level hi answer hai, aage dekhne ki zaroorat nahi.
@approach
BFS, first leaf. `levelSize` wala BFS, `depth = 1` se. Har node pe check: dono children null → return `depth`. Warna children queue mein. Level khatam → `depth++`. Bada lekin shallow-leaf wala tree ho toh BFS poora tree dekhe bina ruk jaata hai.

Recursive trap: `1 + min(minDepth(left), minDepth(right))` galat hai jab ek child null ho. `[2, null, 3]` ka answer 2 hai, 1 nahi, kyunki root leaf nahi hai. Recursive likhna ho toh: ek child null hai toh doosre wale ki depth + 1.

Time: O(n) worst. Space: O(width).

```java
class Solution {
    public int minDepth(TreeNode root) {
        if (root == null) return 0;
        Queue<TreeNode> q = new ArrayDeque<>();
        q.offer(root);
        int depth = 1;
        while (!q.isEmpty()) {
            int size = q.size();
            for (int i = 0; i < size; i++) {
                TreeNode node = q.poll();
                if (node.left == null && node.right == null) return depth;   // first leaf = shallowest
                if (node.left != null) q.offer(node.left);
                if (node.right != null) q.offer(node.right);
            }
            depth++;
        }
        return depth;   // not reached: a non-empty tree always has a leaf
    }
}
```
:::

::: practice binary-tree-paths
@hint
Path Sum II jaisa hi root-to-leaf DFS, bas list ki jagah string bana rahe ho. Ek `StringBuilder` neeche le jao aur wapas aate waqt usko purani length pe kaat do.
@approach
Root-to-leaf DFS + backtracking. Node pe aate hi `sb` ki length `len` yaad rakho. `len > 0` hai toh `"->"` jodo, phir value. Leaf → `sb.toString()` result mein. Warna dono children. Return se pehle `sb.setLength(len)`: string wapas waisi jaisi parent ne di thi.

Har level pe nayi `String` concat karke bhejna bhi chalta hai (code simple, lekin har call pe copy). Negative values (`-1`) apne aap sahi print hoti hain.

Time: O(n·h) (leaf pe string banana). Space: O(h).

```java
class Solution {
    public List<String> binaryTreePaths(TreeNode root) {
        List<String> res = new ArrayList<>();
        dfs(root, new StringBuilder(), res);
        return res;
    }

    private void dfs(TreeNode node, StringBuilder sb, List<String> res) {
        if (node == null) return;
        int len = sb.length();
        if (len > 0) sb.append("->");
        sb.append(node.val);
        if (node.left == null && node.right == null) {
            res.add(sb.toString());
        } else {
            dfs(node.left, sb, res);
            dfs(node.right, sb, res);
        }
        sb.setLength(len);                                   // backtrack to the parent's string
    }
}
```
:::

::: practice sum-of-left-leaves
@hint
Node khud nahi jaanta ki woh parent ka left child hai ya right. Ye info parent ke paas hai, toh neeche bhej do.
@approach
DFS with is-left flag. `dfs(node, isLeft)`: null → 0. Leaf hai → `isLeft ? val : 0`. Warna `dfs(left, true) + dfs(right, false)`. Root ko `false` ke saath bulao: sirf ek node wala tree ka root left leaf nahi hai, answer 0.

Alternative bina flag ke: parent pe hi check karo, "`node.left` leaf hai kya?" Dono theek hain; flag wala pattern aage bahut kaam aata hai.

Time: O(n). Space: O(h).

```java
class Solution {
    public int sumOfLeftLeaves(TreeNode root) {
        return dfs(root, false);
    }

    private int dfs(TreeNode node, boolean isLeft) {
        if (node == null) return 0;
        if (node.left == null && node.right == null) return isLeft ? node.val : 0;
        return dfs(node.left, true) + dfs(node.right, false);
    }
}
```
:::

::: practice sum-root-to-leaf-numbers
@hint
Number left se right banta hai: `1 → 2 → 3` matlab 123. Har step pe pichhla number `× 10 + digit`. Ye number neeche bhejo.
@approach
DFS carrying number. `dfs(node, num)`: null → 0. `num = num * 10 + node.val`. Leaf → `num` return. Warna `dfs(left, num) + dfs(right, num)`. Null ka 0 return karna safe hai, kyunki sirf ek child wale node ka null branch koi number nahi banata; leaf check hi number ko "pakka" karta hai.

Depth max 10 hai (constraint), isliye `int` mein fit.

Time: O(n). Space: O(h).

```java
class Solution {
    public int sumNumbers(TreeNode root) {
        return dfs(root, 0);
    }

    private int dfs(TreeNode node, int num) {
        if (node == null) return 0;
        num = num * 10 + node.val;
        if (node.left == null && node.right == null) return num;    // a complete number
        return dfs(node.left, num) + dfs(node.right, num);
    }
}
```
:::

::: practice average-of-levels-in-binary-tree
@hint
Level order BFS, `levelSize` ke saath. Har level ka sum aur count chahiye. Sum ka type sochna: values `Integer.MAX_VALUE` tak ho sakti hain.
@approach
BFS level by level. Har level: `size = q.size()`, `size` nodes poll karo, unka sum `long` mein jodo, children queue mein. Level khatam → `(double) sum / size` result mein.

Trap: `int` sum overflow (do `2^31 − 1` jodte hi). Aur `sum / size` dono `long` hain toh integer division ho jaata hai; ek ko `double` cast karo.

Time: O(n). Space: O(width).

```java
class Solution {
    public List<Double> averageOfLevels(TreeNode root) {
        List<Double> res = new ArrayList<>();
        if (root == null) return res;
        Queue<TreeNode> q = new ArrayDeque<>();
        q.offer(root);
        while (!q.isEmpty()) {
            int size = q.size();
            long sum = 0;                                    // int would overflow
            for (int i = 0; i < size; i++) {
                TreeNode node = q.poll();
                sum += node.val;
                if (node.left != null) q.offer(node.left);
                if (node.right != null) q.offer(node.right);
            }
            res.add((double) sum / size);
        }
        return res;
    }
}
```
:::

::: practice binary-tree-level-order-traversal-ii
@hint
Same level order, bas levels neeche se upar chahiye. BFS ka order mat badlo; result mein level kahan daalte ho, woh badlo.
@approach
BFS level by level. Normal `levelSize` BFS se har level ki list banao. Result ko `LinkedList` rakho aur har level `addFirst` karo, ya end mein `Collections.reverse(res)`. Dono O(n). (`ArrayList.add(0, level)` har baar shift karta hai, O(levels²), avoid karo.)

Level ke andar order left se right hi rehta hai; sirf levels ka order ulta hai.

Time: O(n). Space: O(width).

```java
class Solution {
    public List<List<Integer>> levelOrderBottom(TreeNode root) {
        LinkedList<List<Integer>> res = new LinkedList<>();
        if (root == null) return res;
        Queue<TreeNode> q = new ArrayDeque<>();
        q.offer(root);
        while (!q.isEmpty()) {
            int size = q.size();
            List<Integer> level = new ArrayList<>(size);
            for (int i = 0; i < size; i++) {
                TreeNode node = q.poll();
                level.add(node.val);
                if (node.left != null) q.offer(node.left);
                if (node.right != null) q.offer(node.right);
            }
            res.addFirst(level);                             // deeper levels go in front
        }
        return res;
    }
}
```
:::

::: practice populating-next-right-pointers-in-each-node
@hint
BFS se toh seedha ho jaata hai. Follow-up O(1) extra space ka hai: jab level L ke `next` pointers jud chuke hain, toh woh level ek linked list hai. Usko chal ke level L + 1 jod sakte ho?
@approach
Level linking with next pointers. Tree perfect hai, toh har non-leaf ke dono children hain. `leftmost` = current level ka pehla node. Us level ko `next` se chalo (`cur`), aur har `cur` pe do link lagao:

1. `cur.left.next = cur.right` (same parent ke bachche).
2. `cur.next != null` toh `cur.right.next = cur.next.left` (padosi parents ke bachche).

Level khatam → `leftmost = leftmost.left`. Jab `leftmost.left == null`, aakhri (leaf) level aa gaya, ruk jao. Baseline: `levelSize` BFS, har level mein pichhle node ka `next` = current, O(n) space.

Time: O(n). Space: O(1).

```java
class Solution {
    public Node connect(Node root) {
        Node leftmost = root;
        while (leftmost != null && leftmost.left != null) {          // stop at the leaf level
            for (Node cur = leftmost; cur != null; cur = cur.next) {  // walk the linked level
                cur.left.next = cur.right;                            // same parent
                if (cur.next != null) cur.right.next = cur.next.left; // across neighbouring parents
            }
            leftmost = leftmost.left;
        }
        return root;
    }
}
```
:::

::: practice populating-next-right-pointers-in-each-node-ii
@hint
Ab tree perfect nahi hai, toh "right ka next = padosi ka left" wala formula toot gaya (padosi ke bachche hi na hon to?). Agle level ki list ek **dummy node** ke peeche `tail` se banao.
@approach
Level linking with dummy node. Current level (jo pehle se `next` se juda hai) ko `cur` se chalo. Agle level ke liye `dummy` aur `tail = dummy`. Har `cur` ka left hai toh `tail.next = cur.left; tail = tail.next`, phir right ke liye bhi wahi. Level khatam → agla level `dummy.next` se shuru hota hai (null hai toh tree khatam).

Ye bilkul Linked List wala dummy + tail pattern hai: bachche jis order mein milte hain (left se right), usi order mein list ke tail pe judte jaate hain, beech ke missing nodes apne aap skip.

Time: O(n). Space: O(1) (har level ek dummy).

```java
class Solution {
    public Node connect(Node root) {
        Node levelStart = root;
        while (levelStart != null) {
            Node dummy = new Node(0), tail = dummy;                  // collects the next level
            for (Node cur = levelStart; cur != null; cur = cur.next) {
                if (cur.left != null) { tail.next = cur.left; tail = tail.next; }
                if (cur.right != null) { tail.next = cur.right; tail = tail.next; }
            }
            levelStart = dummy.next;
        }
        return root;
    }
}
```
:::

::: practice construct-binary-tree-from-inorder-and-postorder-traversal
@hint
Preorder + inorder wala tutorial yaad karo. Postorder mein root **aakhri** element hai. Agar postorder ko peeche se padho toh order root, right, left banta hai. Toh kaunsa subtree pehle banana padega?
@approach
Divide by root index. Inorder ki value → index ka `HashMap` banao. `postIdx` aakhri index se shuru. `build(lo, hi)` (inorder range): `lo > hi` → null. Root = `postorder[postIdx--]`, inorder mein uska index `mid`. Ab **pehle right** `build(mid + 1, hi)`, **phir left** `build(lo, mid − 1)`: kyunki peeche se padhne pe root ke turant baad right subtree ke nodes aate hain.

Sabse common galti: preorder wale code ki tarah left pehle bana dena. Tree galat banega aur error bhi nahi aayega.

Time: O(n). Space: O(n) map + O(h) recursion.

```java
class Solution {
    private Map<Integer, Integer> inPos;
    private int postIdx;

    public TreeNode buildTree(int[] inorder, int[] postorder) {
        inPos = new HashMap<>();
        for (int i = 0; i < inorder.length; i++) inPos.put(inorder[i], i);
        postIdx = postorder.length - 1;
        return build(postorder, 0, inorder.length - 1);
    }

    // Builds the subtree whose inorder range is [lo, hi]; roots come from the back of postorder.
    private TreeNode build(int[] postorder, int lo, int hi) {
        if (lo > hi) return null;
        TreeNode root = new TreeNode(postorder[postIdx--]);
        int mid = inPos.get(root.val);
        root.right = build(postorder, mid + 1, hi);   // right first: postorder read backwards is root, right, left
        root.left = build(postorder, lo, mid - 1);
        return root;
    }
}
```
:::

::: practice count-complete-tree-nodes
@hint
O(n) DFS toh trivial hai; interview O(n) se kam maangta hai. Complete tree mein agar leftmost path aur rightmost path ki length barabar hai, toh tree **perfect** hai. Perfect tree ke nodes formula se milte hain.
@approach
Left/right height compare. `lh` = root se left left chalte hue height, `rh` = right right chalte hue. `lh == rh` → perfect tree, answer `2^lh − 1` (`(1 << lh) − 1`). Warna `1 + countNodes(left) + countNodes(right)`.

Ye fast kyun hai: complete tree mein root ke do subtrees mein se kam se kam ek hamesha perfect hota hai, jo agli call mein sirf height walk karke formula se lautta hai. Gehrai mein sirf ek branch jaati hai, toh O(log n) levels × O(log n) height walk = **O(log² n)**.

Alternative: last level ko binary search karo (index ke bits se root se path), wo bhi O(log² n).

Time: O(log² n). Space: O(log n).

```java
class Solution {
    public int countNodes(TreeNode root) {
        if (root == null) return 0;
        int lh = 0, rh = 0;
        for (TreeNode n = root; n != null; n = n.left) lh++;
        for (TreeNode n = root; n != null; n = n.right) rh++;
        if (lh == rh) return (1 << lh) - 1;                  // perfect tree: 2^h - 1 nodes
        return 1 + countNodes(root.left) + countNodes(root.right);
    }
}
```
:::

::: practice vertical-order-traversal-of-a-binary-tree
@hint
Har node ko ek `(col, row)` coordinate do: left child `(col − 1, row + 1)`, right `(col + 1, row + 1)`. Ab ye sorting ka sawaal hai: kis key pe, kis order mein? Same jagah pe do nodes hon toh tie kaise todoge?
@approach
DFS with (col, row) sorting. DFS se har node ka `{col, row, val}` ek list mein daalo. Sort: pehle `col`, phir `row`, phir `val` (same `(row, col)` pe chhoti value pehle, yahi is problem ka twist hai). Sorted list mein jab `col` badle, nayi group shuru karo.

Kyun normal vertical order (sirf col, BFS order) yahan fail hota hai: do nodes same row aur same col pe ho sakte hain (alag parents se), aur unka order value se tay hota hai, BFS order se nahi.

Alternative: `TreeMap<col, TreeMap<row, PriorityQueue<val>>>`. Same complexity, zyada boilerplate.

Time: O(n log n). Space: O(n).

```java
class Solution {
    public List<List<Integer>> verticalTraversal(TreeNode root) {
        List<int[]> nodes = new ArrayList<>();                       // {col, row, val}
        dfs(root, 0, 0, nodes);
        nodes.sort((a, b) -> a[0] != b[0] ? Integer.compare(a[0], b[0])
                           : a[1] != b[1] ? Integer.compare(a[1], b[1])
                           : Integer.compare(a[2], b[2]));
        List<List<Integer>> res = new ArrayList<>();
        int prevCol = Integer.MIN_VALUE;
        for (int[] n : nodes) {
            if (n[0] != prevCol) {                                   // a new column starts
                res.add(new ArrayList<>());
                prevCol = n[0];
            }
            res.get(res.size() - 1).add(n[2]);
        }
        return res;
    }

    private void dfs(TreeNode node, int row, int col, List<int[]> nodes) {
        if (node == null) return;
        nodes.add(new int[]{col, row, node.val});
        dfs(node.left, row + 1, col - 1, nodes);
        dfs(node.right, row + 1, col + 1, nodes);
    }
}
```
:::

::: practice cousins-in-binary-tree
@hint
Cousins = same depth, **alag** parent. Toh har node ke baare mein do cheezein chahiye: depth aur parent. BFS mein level apne aap milta hai; parent kaise pakdoge?
@approach
BFS with parent tracking. Level by level BFS. Har level pe `foundX`, `foundY` flags. Parent wala check parent pe hi kar lo: kisi node ke dono children `x` aur `y` hain → siblings hain, `false`. Level khatam hone pe: dono mile → `true`; sirf ek mila → depth alag hai, `false`.

DFS version bhi chalta hai: `x` aur `y` ke liye `(depth, parent)` record karo, end mein `depthX == depthY && parentX != parentY`. Values unique hain, isliye value se dhoondhna safe hai.

Time: O(n). Space: O(width).

```java
class Solution {
    public boolean isCousins(TreeNode root, int x, int y) {
        Queue<TreeNode> q = new ArrayDeque<>();
        q.offer(root);
        while (!q.isEmpty()) {
            int size = q.size();
            boolean foundX = false, foundY = false;
            for (int i = 0; i < size; i++) {
                TreeNode node = q.poll();
                if (node.val == x) foundX = true;
                if (node.val == y) foundY = true;
                if (node.left != null && node.right != null) {
                    int a = node.left.val, b = node.right.val;
                    if ((a == x && b == y) || (a == y && b == x)) return false;   // same parent
                }
                if (node.left != null) q.offer(node.left);
                if (node.right != null) q.offer(node.right);
            }
            if (foundX && foundY) return true;
            if (foundX || foundY) return false;                                  // different depths
        }
        return false;
    }
}
```
:::

::: practice find-largest-value-in-each-tree-row
@hint
Har row = har level. `levelSize` wala BFS, har level ka max.
@approach
BFS level by level. Har level ke shuru mein `max = Integer.MIN_VALUE`, us level ke saare nodes poll karte hue update. Level khatam → `max` result mein. Values negative ho sakti hain, isliye `0` se shuru mat karna.

DFS version: `dfs(node, depth)`, agar `depth == res.size()` toh naya level (`res.add(val)`), warna `res.set(depth, max(...))`.

Time: O(n). Space: O(width).

```java
class Solution {
    public List<Integer> largestValues(TreeNode root) {
        List<Integer> res = new ArrayList<>();
        if (root == null) return res;
        Queue<TreeNode> q = new ArrayDeque<>();
        q.offer(root);
        while (!q.isEmpty()) {
            int size = q.size();
            int max = Integer.MIN_VALUE;                     // values can be negative
            for (int i = 0; i < size; i++) {
                TreeNode node = q.poll();
                max = Math.max(max, node.val);
                if (node.left != null) q.offer(node.left);
                if (node.right != null) q.offer(node.right);
            }
            res.add(max);
        }
        return res;
    }
}
```
:::

::: practice maximum-level-sum-of-a-binary-tree
@hint
Har level ka sum BFS se nikaalo. Levels 1 se gine jaate hain, aur tie pe **sabse chhota** level chahiye.
@approach
BFS level by level. `level` counter 1 se. Har level ka sum nikaalo; `sum > bestSum` (strict `>`, taaki tie pe pehla wala level rahe) toh `bestSum = sum`, `bestLevel = level`. `bestSum` ko `Integer.MIN_VALUE` se shuru karo, kyunki saare levels negative bhi ho sakte hain.

Range check: 10^4 nodes × 10^5 = 10^9, `int` mein fit. (Constraints bade hote toh `long`.)

Time: O(n). Space: O(width).

```java
class Solution {
    public int maxLevelSum(TreeNode root) {
        Queue<TreeNode> q = new ArrayDeque<>();
        q.offer(root);
        int level = 0, bestLevel = 1, bestSum = Integer.MIN_VALUE;
        while (!q.isEmpty()) {
            level++;
            int size = q.size(), sum = 0;
            for (int i = 0; i < size; i++) {
                TreeNode node = q.poll();
                sum += node.val;
                if (node.left != null) q.offer(node.left);
                if (node.right != null) q.offer(node.right);
            }
            if (sum > bestSum) {                             // strict: keep the smallest level on ties
                bestSum = sum;
                bestLevel = level;
            }
        }
        return bestLevel;
    }
}
```
:::

::: practice leaf-similar-trees
@hint
Dono trees ke leaves left se right order mein nikaal lo, phir compare. Socho: leaves ke order ke liye pre, in ya post mein se kaunsa chunte ho, kya farak bhi padta hai?
@approach
DFS collect leaves. Ek helper jo tree ke leaves ek list mein left se right daalta hai: null → return; leaf → add; warna left, phir right. Dono trees ki lists banao aur `equals` se compare. `List<Integer>.equals` element wise `Integer.equals` karta hai, toh sahi hai (`==` wala Integer cache trap yahan nahi lagta).

Follow-up "early exit": dono trees ke liye iterative stack wala leaf iterator banao aur ek ek leaf compare karo; pehle mismatch pe ruk jao. Worst case same complexity, average fast.

Time: O(n1 + n2). Space: O(n1 + n2) lists (iterator version mein O(h1 + h2)).

```java
class Solution {
    public boolean leafSimilar(TreeNode root1, TreeNode root2) {
        List<Integer> a = new ArrayList<>(), b = new ArrayList<>();
        collect(root1, a);
        collect(root2, b);
        return a.equals(b);
    }

    private void collect(TreeNode node, List<Integer> leaves) {
        if (node == null) return;
        if (node.left == null && node.right == null) {
            leaves.add(node.val);
            return;
        }
        collect(node.left, leaves);
        collect(node.right, leaves);
    }
}
```
:::

::: practice merge-two-binary-trees
@hint
Dono trees ko saath saath chalao (Same Tree jaisa). Agar ek taraf null hai, toh doosri taraf ka poora subtree jaisa ka taisa use kar sakte ho.
@approach
Parallel recursion. `merge(a, b)`: `a` null → `b` return (poora subtree as is), `b` null → `a` return. Dono hain → `a.val += b.val`, `a.left = merge(a.left, b.left)`, `a.right = merge(a.right, b.right)`, `a` return.

Ye `root1` ko in-place modify karta hai aur `root2` ke kuch subtrees share karta hai, jo LeetCode pe accepted hai. Interviewer bole "inputs mat badlo" toh har overlap pe `new TreeNode(a.val + b.val)` banao, aur jahan ek hi side hai wahan bhi copy karo.

Time: O(min(n1, n2)) (sirf overlap pe kaam). Space: O(min(h1, h2)).

```java
class Solution {
    public TreeNode mergeTrees(TreeNode root1, TreeNode root2) {
        if (root1 == null) return root2;                     // reuse the other subtree as is
        if (root2 == null) return root1;
        root1.val += root2.val;
        root1.left = mergeTrees(root1.left, root2.left);
        root1.right = mergeTrees(root1.right, root2.right);
        return root1;
    }
}
```
:::

::: practice longest-zigzag-path-in-a-binary-tree
@hint
Zigzag mein har agla step pichhle se ulti direction mein hota hai. Toh har node ko pata hona chahiye ki woh kis direction se aaya aur ab tak zigzag kitna lamba hai. Agar same direction mein gaye toh?
@approach
DFS carrying direction. `dfs(node, wentLeft, len)` = node tak pahunchne ka aakhri step left tha ya right, aur us zigzag mein ab tak `len` edges. Har node pe `best = max(best, len)`. Phir:

1. Ulti direction mein jao → zigzag chalu: `len + 1`.
2. Same direction mein jao → naya zigzag is node se shuru: `len = 1`.

Root se `dfs(root.left, true, 1)` aur `dfs(root.right, false, 1)`. Answer edges mein hai, nodes mein nahi (single node → 0). Har child ko parent sirf ek baar bulata hai, toh har node ek hi baar visit hota hai.

Return-up version: har node `{leftStart, rightStart}` lautaye, jahan `leftStart = 1 + left child ka rightStart`.

Time: O(n). Space: O(h).

```java
class Solution {
    private int best;

    public int longestZigZag(TreeNode root) {
        best = 0;
        dfs(root.left, true, 1);
        dfs(root.right, false, 1);
        return best;
    }

    // wentLeft: the last step into this node was a left step. len: edges in the current zigzag.
    private void dfs(TreeNode node, boolean wentLeft, int len) {
        if (node == null) return;
        best = Math.max(best, len);
        if (wentLeft) {
            dfs(node.right, false, len + 1);                 // turn: the zigzag continues
            dfs(node.left, true, 1);                         // same direction: restart from here
        } else {
            dfs(node.left, true, len + 1);
            dfs(node.right, false, 1);
        }
    }
}
```
:::

::: practice amount-of-time-for-binary-tree-to-be-infected
@hint
Infection har minute padosiyon mein failta hai, aur padosi mein parent bhi aata hai. All Nodes Distance K wala setup: parent map + BFS. Kitne levels chale?
@approach
Parent map + BFS. Step 1: tree ek baar chalo, `parent` map bharo aur `start` value wala node dhoondo. Step 2: us node se BFS, padosi `left`, `right`, `parent`; `infected` set se revisit roko. Har level ek minute. Answer = levels − 1 (start node minute 0 pe infected hai), isliye `minutes` ko −1 se shuru karke har level pe `++`.

Nodes 10^5 tak hain aur tree skewed ho sakta hai, isliye parent map **iterative** stack se bharo; recursion pe stack overflow ka risk hai.

Ek-pass alternative: postorder DFS jo har subtree ki height aur "start yahan hai toh uski doori" lautata hai. Smart hai, lekin interview mein parent map + BFS zyada safe aur samjhane mein aasaan.

Time: O(n). Space: O(n).

```java
class Solution {
    public int amountOfTime(TreeNode root, int start) {
        Map<TreeNode, TreeNode> parent = new HashMap<>();
        TreeNode startNode = null;
        Deque<TreeNode> stack = new ArrayDeque<>();          // iterative: the tree can be 10^5 deep
        stack.push(root);
        parent.put(root, null);
        while (!stack.isEmpty()) {
            TreeNode node = stack.pop();
            if (node.val == start) startNode = node;
            if (node.left != null) { parent.put(node.left, node); stack.push(node.left); }
            if (node.right != null) { parent.put(node.right, node); stack.push(node.right); }
        }

        Queue<TreeNode> q = new ArrayDeque<>();
        Set<TreeNode> infected = new HashSet<>();
        q.offer(startNode);
        infected.add(startNode);
        int minutes = -1;                                    // the start level is minute 0
        while (!q.isEmpty()) {
            int size = q.size();
            for (int i = 0; i < size; i++) {
                TreeNode node = q.poll();
                for (TreeNode next : new TreeNode[]{node.left, node.right, parent.get(node)}) {
                    if (next != null && infected.add(next)) q.offer(next);
                }
            }
            minutes++;
        }
        return minutes;
    }
}
```
:::

::: practice check-completeness-of-a-binary-tree
@hint
Level order mein null children bhi queue mein daalo. Complete tree mein pehla null aane ke baad koi real node nahi aana chahiye.
@approach
BFS null gap check. Queue mein null bhi jaane do (isliye `LinkedList`, `ArrayDeque` null reject karta hai). Poll karo: null mila → `seenNull = true`. Real node mila aur `seenNull` pehle se true → beech mein gap hai, `false`. Warna uske dono children (null ho ya na ho) queue mein. End tak gap nahi mila → `true`.

Kyun kaam karta hai: complete tree ka level order bina gap ke left se bhara hota hai, toh saare real nodes saare nulls se pehle aate hain.

Alternative: har node ko heap index do (root 1, children `2i`, `2i + 1`); complete tabhi jab max index == node count.

Time: O(n). Space: O(width).

```java
class Solution {
    public boolean isCompleteTree(TreeNode root) {
        Queue<TreeNode> q = new LinkedList<>();              // must hold nulls
        q.offer(root);
        boolean seenNull = false;
        while (!q.isEmpty()) {
            TreeNode node = q.poll();
            if (node == null) {
                seenNull = true;
                continue;
            }
            if (seenNull) return false;                      // a real node after a gap
            q.offer(node.left);
            q.offer(node.right);
        }
        return true;
    }
}
```
:::

::: practice distribute-coins-in-binary-tree
@hint
Kisi bhi edge ko dekho jo ek subtree ko baaki tree se jodti hai. Agar us subtree mein nodes se 3 coin zyada hain, toh kam se kam kitne coins us edge se guzarenge? Aur 3 kam hon toh?
@approach
Postorder excess flow. `excess(node)` = subtree mein coins − subtree mein nodes. Positive matlab itne coins upar bhejne padenge, negative matlab itne upar se aane padenge. Dono case mein us edge pe `|excess|` moves lagte hain, aur ye kam se kam bhi hai (har coin ek move mein ek edge cross karta hai).

Postorder: `left = excess(node.left)`, `right = excess(node.right)`, `moves += |left| + |right|`, return `node.val + left + right − 1` (node khud ek coin rakhega). Root ka excess hamesha 0 hota hai (total coins = total nodes).

"Children se kya chahiye, upar kya bhejun" ka perfect example: upar ek int jaata hai, answer global counter mein.

Time: O(n). Space: O(h).

```java
class Solution {
    private int moves;

    public int distributeCoins(TreeNode root) {
        moves = 0;
        excess(root);
        return moves;
    }

    // Coins in this subtree minus nodes in it. Negative means it needs coins from the parent.
    private int excess(TreeNode node) {
        if (node == null) return 0;
        int left = excess(node.left), right = excess(node.right);
        moves += Math.abs(left) + Math.abs(right);           // coins crossing the two child edges
        return node.val + left + right - 1;
    }
}
```
:::

::: practice delete-nodes-and-return-forest
@hint
Node delete hone par uske children naye roots ban jaate hain, aur parent ka pointer null hona chahiye. Agar children pehle process karo (postorder), toh parent ko bas itna chahiye: "mera child ab bhi hai ya delete ho gaya?"
@approach
Postorder with delete set. `to_delete` ko `HashSet` mein daalo. `dfs(node)` node ko lautata hai, ya null agar woh delete hua:

1. `node.left = dfs(node.left)`, `node.right = dfs(node.right)` (parent ka pointer yahin theek ho jaata hai).
2. Node delete hona hai → uske jo children bache hain (non-null), woh forest mein jaate hain; return null.
3. Warna node return.

End mein root delete nahi hua (`dfs(root) != null`) toh root bhi forest mein. Postorder isliye: child ke andar ke deletions pehle ho chuke hote hain, toh forest mein jaane wala har tree already saaf hai.

Time: O(n). Space: O(n) set + O(h).

```java
class Solution {
    public List<TreeNode> delNodes(TreeNode root, int[] to_delete) {
        Set<Integer> del = new HashSet<>();
        for (int v : to_delete) del.add(v);
        List<TreeNode> forest = new ArrayList<>();
        if (dfs(root, del, forest) != null) forest.add(root);
        return forest;
    }

    // Returns the node itself, or null if it was deleted. Children of a deleted node become new roots.
    private TreeNode dfs(TreeNode node, Set<Integer> del, List<TreeNode> forest) {
        if (node == null) return null;
        node.left = dfs(node.left, del, forest);
        node.right = dfs(node.right, del, forest);
        if (del.contains(node.val)) {
            if (node.left != null) forest.add(node.left);
            if (node.right != null) forest.add(node.right);
            return null;
        }
        return node;
    }
}
```
:::

::: drill w-bt-build-level-order
@problem
Tree ko array mein likhne ka standard tareeka hai **level-order with nulls**: upar se neeche, left se right, aur jahan child nahi hai wahan `null`. Aisa ek `Integer[]` diya hai. Isse actual `TreeNode` wala tree banao, phir check karne ke liye uska preorder aur inorder print karo. Array khali ho (ya pehla element `null` ho) toh `empty tree` print karo.

Convention LeetCode wala hai: `null` node ke children array mein **nahi** likhe jaate, sirf real nodes ke children aate hain.

```text
[1, 2, 3, null, 5, 6]        1
                           /   \
                          2     3
                           \   /
                            5 6
```

| Input | Output |
|---|---|
| `[1, 2, 3, null, 5, 6]` | `preorder: [1, 2, 5, 3, 6] \| inorder: [2, 5, 1, 6, 3]` |
| `[4, null, 7, null, 9]` | `preorder: [4, 7, 9] \| inorder: [4, 7, 9]` |
| `[]` | `empty tree` |
@hint
Ek queue mein "parents jinke children abhi assign karne hain" rakho. Array se do-do values uthao: pehli left child, doosri right child.
@solution
Root banao aur queue mein daalo. Phir har baar queue se ek parent nikalo aur array ke agle **do** slots padho: pehla uska left, doosra uska right. Jo slot `null` nahi hai uska node banao aur use bhi queue mein daalo, kyunki aage uske children aayenge. Trap: `null` slot ke liye bhi index aage badhana hai (`i++` dono case mein), warna saari values ek jagah khisak jaati hain. Ye `build` helper aage ke saare tree drills mein copy hoga.

```java run
import java.util.*;

public class Main {
    static class TreeNode {
        int val;
        TreeNode left, right;
        TreeNode(int v) { val = v; }
    }

    // Level-order array -> tree. null means "no child in this slot".
    static TreeNode build(Integer[] a) {
        if (a.length == 0 || a[0] == null) return null;
        TreeNode root = new TreeNode(a[0]);
        Queue<TreeNode> parents = new ArrayDeque<>();
        parents.add(root);
        int i = 1;
        while (!parents.isEmpty() && i < a.length) {
            TreeNode p = parents.poll();
            if (i < a.length && a[i] != null) {
                p.left = new TreeNode(a[i]);
                parents.add(p.left);
            }
            i++; // move on even when the slot was null
            if (i < a.length && a[i] != null) {
                p.right = new TreeNode(a[i]);
                parents.add(p.right);
            }
            i++;
        }
        return root;
    }

    static void preorder(TreeNode node, List<Integer> out) {
        if (node == null) return;
        out.add(node.val);
        preorder(node.left, out);
        preorder(node.right, out);
    }

    static void inorder(TreeNode node, List<Integer> out) {
        if (node == null) return;
        inorder(node.left, out);
        out.add(node.val);
        inorder(node.right, out);
    }

    static void show(Integer[] a) {
        TreeNode root = build(a);
        if (root == null) {
            System.out.println("empty tree");
            return;
        }
        List<Integer> pre = new ArrayList<>(), in = new ArrayList<>();
        preorder(root, pre);
        inorder(root, in);
        System.out.println("preorder: " + pre + " | inorder: " + in);
    }

    public static void main(String[] args) {
        show(new Integer[]{1, 2, 3, null, 5, 6});
        show(new Integer[]{4, null, 7, null, 9});
        show(new Integer[]{});
    }
}
```

```output
preorder: [1, 2, 5, 3, 6] | inorder: [2, 5, 1, 6, 3]
preorder: [4, 7, 9] | inorder: [4, 7, 9]
empty tree
```

Time: O(n), har array slot ek baar padha. Space: O(n), queue mein ek level tak ke nodes.
:::

::: drill w-bt-traversals
@problem
Binary tree diya hai (level-order array ke roop mein). Uske teeno DFS traversals recursion se nikalo aur print karo:
- **Preorder**: root, left, right
- **Inorder**: left, root, right
- **Postorder**: left, right, root

```text
[1, 2, 3, 4, 5, null, 6]        1
                              /   \
                             2     3
                            / \     \
                           4   5     6
```

| Input | Output |
|---|---|
| `[1, 2, 3, 4, 5, null, 6]` | `pre=[1, 2, 4, 5, 3, 6] in=[4, 2, 5, 1, 3, 6] post=[4, 5, 2, 6, 3, 1]` |
| `[10, 20, null, 30]` | `pre=[10, 20, 30] in=[30, 20, 10] post=[30, 20, 10]` |
@hint
Teeno functions same hain, bas `out.add(node.val)` ki line ki jagah badalti hai: do recursive calls se pehle, beech mein, ya baad mein.
@solution
Naam hi bata deta hai ki root kab likhna hai: **pre** = pehle, **in** = beech mein, **post** = end mein. Left hamesha right se pehle jaata hai. Base case: `node == null` pe kuch mat karo. Trap: inorder ko "sorted order" samajhna. Woh sirf BST mein sorted hota hai, normal binary tree mein nahi (dekho example 1: `4 2 5 1 3 6`).

```java run
import java.util.*;

public class Main {
    static class TreeNode {
        int val;
        TreeNode left, right;
        TreeNode(int v) { val = v; }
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

    static void preorder(TreeNode node, List<Integer> out) {
        if (node == null) return;
        out.add(node.val);          // root first
        preorder(node.left, out);
        preorder(node.right, out);
    }

    static void inorder(TreeNode node, List<Integer> out) {
        if (node == null) return;
        inorder(node.left, out);
        out.add(node.val);          // root in the middle
        inorder(node.right, out);
    }

    static void postorder(TreeNode node, List<Integer> out) {
        if (node == null) return;
        postorder(node.left, out);
        postorder(node.right, out);
        out.add(node.val);          // root last
    }

    static void show(Integer[] a) {
        TreeNode root = build(a);
        List<Integer> pre = new ArrayList<>(), in = new ArrayList<>(), post = new ArrayList<>();
        preorder(root, pre);
        inorder(root, in);
        postorder(root, post);
        System.out.println("pre=" + pre + " in=" + in + " post=" + post);
    }

    public static void main(String[] args) {
        show(new Integer[]{1, 2, 3, 4, 5, null, 6});
        show(new Integer[]{10, 20, null, 30});
    }
}
```

```output
pre=[1, 2, 4, 5, 3, 6] in=[4, 2, 5, 1, 3, 6] post=[4, 5, 2, 6, 3, 1]
pre=[10, 20, 30] in=[30, 20, 10] post=[30, 20, 10]
```

Time: O(n) har traversal, har node ek baar. Space: O(h) recursion stack, h = height (skewed tree mein O(n)).
:::

::: drill w-bt-count-height
@problem
Binary tree ke liye teen cheezein nikalo:
1. Total nodes kitne hain
2. Leaves kitni hain (leaf = jiska na left child hai na right)
3. Height: root se sabse door wali leaf tak ke path mein **nodes** kitne hain (khali tree ki height 0, sirf root wale tree ki 1)

```text
[1, 2, null, 3, null, 4]      1
                             /
                            2
                           /
                          3
                         /
                        4
```

| Input | Output |
|---|---|
| `[1, 2, 3, 4, 5, null, 6]` | `nodes=6 leaves=3 height=3` |
| `[1, 2, null, 3, null, 4]` | `nodes=4 leaves=1 height=4` |
| `[]` | `nodes=0 leaves=0 height=0` |
@hint
Teeno ka answer "left subtree ka answer + right subtree ka answer + is node ka hissa" se banta hai. Height mein `+` nahi, `max` lagta hai.
@solution
Ye **postorder thinking** hai: pehle dono subtrees se answer lo, phir apna jodo.
- `count(node) = 1 + count(left) + count(right)`
- `leaves(node) = 1` agar node leaf hai, warna `leaves(left) + leaves(right)`
- `height(node) = 1 + max(height(left), height(right))`

Teeno mein base case `null → 0`. Trap: height ki definition. Kuch jagah height **edges** mein gini jaati hai (tab root-only tree ki height 0 hoti hai). Interview mein pehle pooch lo, aur code mein bas `-1` ka farak hai.

```java run
import java.util.*;

public class Main {
    static class TreeNode {
        int val;
        TreeNode left, right;
        TreeNode(int v) { val = v; }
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

    static int countNodes(TreeNode node) {
        if (node == null) return 0;
        return 1 + countNodes(node.left) + countNodes(node.right);
    }

    static int countLeaves(TreeNode node) {
        if (node == null) return 0;
        if (node.left == null && node.right == null) return 1;
        return countLeaves(node.left) + countLeaves(node.right);
    }

    // Height counted in nodes: empty tree = 0, single node = 1.
    static int height(TreeNode node) {
        if (node == null) return 0;
        return 1 + Math.max(height(node.left), height(node.right));
    }

    public static void main(String[] args) {
        Integer[][] trees = {
            {1, 2, 3, 4, 5, null, 6},
            {1, 2, null, 3, null, 4},
            {}
        };
        for (Integer[] a : trees) {
            TreeNode root = build(a);
            System.out.println("nodes=" + countNodes(root) + " leaves=" + countLeaves(root) + " height=" + height(root));
        }
    }
}
```

```output
nodes=6 leaves=3 height=3
nodes=4 leaves=1 height=4
nodes=0 leaves=0 height=0
```

Time: O(n) har function. Space: O(h) recursion stack.
:::

::: drill w-bt-sum-max
@problem
Binary tree ke saare nodes ka **sum** aur sabse bada value (**max**) nikalo. Values negative bhi ho sakti hain. Khali tree ke liye `sum=0 max=none` print karo.

| Input | Output |
|---|---|
| `[1, 2, 3, 4, 5, null, 6]` | `sum=21 max=6` |
| `[-5, -2, -9]` | `sum=-16 max=-2` |
| `[]` | `sum=0 max=none` |
@hint
Sum mein `null` ka contribution 0 hai. Max mein `null` ka contribution kya hona chahiye taaki woh kabhi jeete nahi?
@solution
Dono same recursion hain: `sum(node) = node.val + sum(left) + sum(right)` aur `max(node) = max(node.val, max(left), max(right))`. Trap: max ke base case mein `0` return karna. Example 2 mein saari values negative hain, toh `0` jeet jaata aur galat answer `0` aata. `null` ke liye `Integer.MIN_VALUE` return karo, jo kisi bhi real value se haar jaata hai.

```java run
import java.util.*;

public class Main {
    static class TreeNode {
        int val;
        TreeNode left, right;
        TreeNode(int v) { val = v; }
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

    static long sum(TreeNode node) {
        if (node == null) return 0;
        return node.val + sum(node.left) + sum(node.right);
    }

    static int max(TreeNode node) {
        if (node == null) return Integer.MIN_VALUE; // loses to every real value
        return Math.max(node.val, Math.max(max(node.left), max(node.right)));
    }

    public static void main(String[] args) {
        Integer[][] trees = {
            {1, 2, 3, 4, 5, null, 6},
            {-5, -2, -9},
            {}
        };
        for (Integer[] a : trees) {
            TreeNode root = build(a);
            String m = root == null ? "none" : String.valueOf(max(root));
            System.out.println("sum=" + sum(root) + " max=" + m);
        }
    }
}
```

```output
sum=21 max=6
sum=-16 max=-2
sum=0 max=none
```

Time: O(n). Space: O(h) recursion stack.
:::

::: drill w-bt-level-by-line
@problem
Tree ko level-by-level print karo: har level ek alag line mein, values space se alag, left se right.

```text
[7, null, 8, 9]      7
                      \
                       8
                      /
                     9
```

| Input | Output |
|---|---|
| `[1, 2, 3, 4, 5, null, 6]` | `1` / `2 3` / `4 5 6` (teen lines) |
| `[7, null, 8, 9]` | `7` / `8` / `9` (teen lines) |
@hint
BFS ke loop mein, kuch bhi nikaalne se pehle `queue.size()` note kar lo. Itne hi nodes is level ke hain.
@solution
Simple BFS mein saare levels ek hi stream mein mil jaate hain. Line todne ke liye har round ki shuruaat mein `int size = q.size()` lo: abhi queue mein jo hai, sirf wahi is level ka hai. Ab exactly `size` nodes nikalo, unke children daalte jao (woh agle round ke hain), aur round ke end mein line print kar do. Trap: loop condition mein seedha `q.size()` likhna (`for (i = 0; i < q.size(); i++)`). Children add hote hi size badal jaata hai aur levels mix ho jaate hain.

```java run
import java.util.*;

public class Main {
    static class TreeNode {
        int val;
        TreeNode left, right;
        TreeNode(int v) { val = v; }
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

    static void printLevels(TreeNode root) {
        if (root == null) return;
        Queue<TreeNode> q = new ArrayDeque<>();
        q.add(root);
        while (!q.isEmpty()) {
            int size = q.size(); // freeze the size: exactly this many nodes are on the current level
            StringBuilder line = new StringBuilder();
            for (int k = 0; k < size; k++) {
                TreeNode node = q.poll();
                if (k > 0) line.append(' ');
                line.append(node.val);
                if (node.left != null) q.add(node.left);
                if (node.right != null) q.add(node.right);
            }
            System.out.println(line);
        }
    }

    public static void main(String[] args) {
        System.out.println("Tree 1:");
        printLevels(build(new Integer[]{1, 2, 3, 4, 5, null, 6}));
        System.out.println("Tree 2:");
        printLevels(build(new Integer[]{7, null, 8, 9}));
    }
}
```

```output
Tree 1:
1
2 3
4 5 6
Tree 2:
7
8
9
```

Time: O(n), har node ek baar queue mein. Space: O(w), w = sabse chauda level (worst case ~n/2).
:::

::: drill w-bt-all-traversals-one-pass
@problem
Preorder, inorder aur postorder teeno **ek hi traversal mein**, bina recursion, ek hi stack se nikalo.

```text
[1, null, 2, 3]      1
                      \
                       2
                      /
                     3
```

| Input | Output |
|---|---|
| `[1, 2, 3, 4, 5, null, 6]` | `pre=[1, 2, 4, 5, 3, 6] in=[4, 2, 5, 1, 3, 6] post=[4, 5, 2, 6, 3, 1]` |
| `[1, null, 2, 3]` | `pre=[1, 2, 3] in=[1, 3, 2] post=[3, 2, 1]` |
@hint
Recursion mein har node teen baar "chhua" jaata hai: aane pe, left se lautne pe, right se lautne pe. Stack mein node ke saath ek counter `state` (1, 2, 3) rakho.
@solution
Stack mein `(node, state)` rakho, shuruaat `(root, 1)` se:
- **state 1**: node ko preorder mein daalo, state 2 karo, left child ho toh `(left, 1)` push karo.
- **state 2**: node ko inorder mein daalo, state 3 karo, right child ho toh `(right, 1)` push karo.
- **state 3**: node ko postorder mein daalo aur pop kar do.

Ye exactly recursion ka simulation hai: state batata hai ki function ke andar hum kis line pe the. Trap: state 1 pe node ko pop kar dena. Node tab tak stack pe rehna chahiye jab tak state 3 na ho jaaye, isliye `peek` karo, `pop` sirf state 3 pe.

```java run
import java.util.*;

public class Main {
    static class TreeNode {
        int val;
        TreeNode left, right;
        TreeNode(int v) { val = v; }
    }

    static class Frame {
        TreeNode node;
        int state = 1; // 1 = just arrived, 2 = left side done, 3 = right side done
        Frame(TreeNode node) { this.node = node; }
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

    static void allThree(TreeNode root) {
        List<Integer> pre = new ArrayList<>(), in = new ArrayList<>(), post = new ArrayList<>();
        Deque<Frame> st = new ArrayDeque<>();
        if (root != null) st.push(new Frame(root));
        while (!st.isEmpty()) {
            Frame f = st.peek(); // peek, not pop: the node stays until state 3
            if (f.state == 1) {
                pre.add(f.node.val);
                f.state = 2;
                if (f.node.left != null) st.push(new Frame(f.node.left));
            } else if (f.state == 2) {
                in.add(f.node.val);
                f.state = 3;
                if (f.node.right != null) st.push(new Frame(f.node.right));
            } else {
                post.add(f.node.val);
                st.pop();
            }
        }
        System.out.println("pre=" + pre + " in=" + in + " post=" + post);
    }

    public static void main(String[] args) {
        allThree(build(new Integer[]{1, 2, 3, 4, 5, null, 6}));
        allThree(build(new Integer[]{1, null, 2, 3}));
    }
}
```

```output
pre=[1, 2, 4, 5, 3, 6] in=[4, 2, 5, 1, 3, 6] post=[4, 5, 2, 6, 3, 1]
pre=[1, 2, 3] in=[1, 3, 2] post=[3, 2, 1]
```

Time: O(n), har node 3 baar stack ke top pe aata hai. Space: O(h) stack.
:::

::: drill w-bt-left-view
@problem
Tree ko **left side** se dekho: har level pe sabse pehla (sabse left wala) node dikhega. Un nodes ki list upar se neeche return karo.

```text
[1, 2, 3, null, 5, 6, null, null, 7]        1
                                          /   \
                                         2     3
                                          \   /
                                           5 6
                                            \
                                             7
```

| Input | Output |
|---|---|
| `[1, 2, 3, 4, 5, null, 6]` | `[1, 2, 4]` |
| `[1, 2, 3, null, 5, 6, null, null, 7]` | `[1, 2, 5, 7]` |
@hint
DFS karo, left ko right se pehle visit karo, aur depth saath le ke chalo. Kisi depth pe pehli baar pahunche ho? Wahi node left view mein hai.
@solution
Preorder DFS with `depth` (pehle left, phir right). Ek list `view` rakho jismein index = depth. Agar `depth == view.size()`, matlab is level pe hum pehli baar aaye hain, aur left-first order ki wajah se ye is level ka sabse left node hai: add kar do. Trap: "left view = bas `left` pointers follow karo" samajhna. Example 2 mein level 2 ka sabse left node `5` hai, jo `2` ka **right** child hai. (BFS se bhi hota hai: har level ka pehla node.)

```java run
import java.util.*;

public class Main {
    static class TreeNode {
        int val;
        TreeNode left, right;
        TreeNode(int v) { val = v; }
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

    static void dfs(TreeNode node, int depth, List<Integer> view) {
        if (node == null) return;
        if (depth == view.size()) view.add(node.val); // first visit to this depth
        dfs(node.left, depth + 1, view);              // left first, so it wins the level
        dfs(node.right, depth + 1, view);
    }

    static List<Integer> leftView(TreeNode root) {
        List<Integer> view = new ArrayList<>();
        dfs(root, 0, view);
        return view;
    }

    public static void main(String[] args) {
        System.out.println(leftView(build(new Integer[]{1, 2, 3, 4, 5, null, 6})));
        System.out.println(leftView(build(new Integer[]{1, 2, 3, null, 5, 6, null, null, 7})));
    }
}
```

```output
[1, 2, 4]
[1, 2, 5, 7]
```

Time: O(n). Space: O(h) recursion stack. Right view ke liye bas right ko left se pehle visit karo.
:::

::: drill w-bt-root-to-node-path
@problem
Binary tree aur ek `target` value di hai (saari values unique hain). Root se `target` tak ka path (values ki list) print karo. Target tree mein nahi hai toh `not found`.

| Input | Output |
|---|---|
| tree `[1, 2, 3, 4, 5, null, 6]`, target `5` | `path to 5: [1, 2, 5]` |
| same tree, target `6` | `path to 6: [1, 3, 6]` |
| same tree, target `9` | `path to 9: not found` |
@hint
Node ko path mein daalo, phir dono taraf dhoondo. Kahin nahi mila toh use path se wapas nikaal do (backtrack).
@solution
Function `boolean find(node, target, path)`: node ko `path` mein add karo. Agar yahi target hai, ya left ya right subtree mein mil gaya, toh `true` (path bana rehne do). Warna is node ko path se **remove** karo aur `false` return karo, kyunki ye galat raste ka hissa tha. Trap: `path.remove(node.val)` likhna. `List<Integer>` pe `remove(int)` index se hatata hai aur `remove(Object)` value se, toh confusion hota hai. Hamesha last element hatao: `path.remove(path.size() - 1)`.

```java run
import java.util.*;

public class Main {
    static class TreeNode {
        int val;
        TreeNode left, right;
        TreeNode(int v) { val = v; }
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

    static boolean find(TreeNode node, int target, List<Integer> path) {
        if (node == null) return false;
        path.add(node.val);
        if (node.val == target) return true;
        if (find(node.left, target, path) || find(node.right, target, path)) return true;
        path.remove(path.size() - 1); // wrong branch: undo the choice
        return false;
    }

    public static void main(String[] args) {
        TreeNode root = build(new Integer[]{1, 2, 3, 4, 5, null, 6});
        for (int target : new int[]{5, 6, 9}) {
            List<Integer> path = new ArrayList<>();
            boolean ok = find(root, target, path);
            System.out.println("path to " + target + ": " + (ok ? path.toString() : "not found"));
        }
    }
}
```

```output
path to 5: [1, 2, 5]
path to 6: [1, 3, 6]
path to 9: not found
```

Time: O(n), worst case poora tree dekhna padta hai. Space: O(h), path aur recursion stack dono height tak.
:::

::: tutorial c-bt-top-view
#### Problem (apne words mein)
Tree ko **upar se** dekho. Har vertical line (column) pe sirf sabse upar wala node dikhega, neeche wale chhup jaayenge. Column = **horizontal distance (hd)**: root ka hd 0, left child ka `hd - 1`, right child ka `hd + 1`. Top view ko sabse left column se sabse right column tak return karo.

```text
[1, 2, 3, null, 4, 5, 6]          1          hd:  2 = -1, 1 = 0, 4 = 0
                                /   \             5 = 0, 3 = +1, 6 = +2
                               2     3
                                \   / \
                                 4 5   6
```

Example: upar wala tree → `[2, 1, 3, 6]`. Column 0 mein `1`, `4`, `5` teeno hain, upar se sirf `1` dikhta hai.

#### Brute force
Har node ka `(hd, depth)` nikaalo (koi bhi traversal), list mein daalo, phir har hd ke liye sabse kam depth wala node chuno. Ek pass DFS + ek sort: O(n log n). Kaam karta hai, lekin depth ka hisaab alag se rakhna padta hai aur same depth pe tie ka rule bhi likhna padta hai.

#### Optimal intuition
Pattern: **BFS with horizontal distance**. BFS level by level chalta hai, toh kisi column mein jo node **sabse pehle** milta hai woh automatically sabse upar wala hai. Bas `TreeMap<hd, value>` mein `putIfAbsent` karo: pehla aaya, wahi rahega. TreeMap ki keys sorted hain, toh end mein `values()` seedha left se right order deta hai.

**DFS kyun nahi?** DFS gehraai mein pehle jaata hai, toh kisi column ka deep node, upar wale node se pehle visit ho sakta hai. Example 2 (`[1, 2, 3, null, 4, null, null, null, 5]`) dekho: `2 → 4 → 5` wala raasta right ki taraf mudta hai aur `5` column +1 mein pahunchta hai (depth 3). Preorder DFS `5` ko `3` (column +1, depth 1) se **pehle** visit karta hai, toh "pehla wala jeete" rule galat answer `[2, 1, 5]` deta. DFS se karna hai toh depth bhi store karke compare karna padega. BFS mein ye free mein milta hai.

#### Dry run
Tree 1. Queue mein `(node, hd)`:

| Pop | hd | Map mein pehle se? | Map ke baad |
|---|---|---|---|
| 1 | 0 | nahi | {0:1} |
| 2 | -1 | nahi | {-1:2, 0:1} |
| 3 | +1 | nahi | {-1:2, 0:1, 1:3} |
| 4 | 0 | haan (1) | same |
| 5 | 0 | haan (1) | same |
| 6 | +2 | nahi | {-1:2, 0:1, 1:3, 2:6} |

TreeMap values left se right: `[2, 1, 3, 6]`.

#### Java code
```java run
import java.util.*;

public class Main {
    static class TreeNode {
        int val;
        TreeNode left, right;
        TreeNode(int v) { val = v; }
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

    static List<Integer> topView(TreeNode root) {
        if (root == null) return new ArrayList<>();
        TreeMap<Integer, Integer> firstAtHd = new TreeMap<>(); // sorted by column
        Queue<TreeNode> nodes = new ArrayDeque<>();
        Queue<Integer> hds = new ArrayDeque<>();
        nodes.add(root);
        hds.add(0);
        while (!nodes.isEmpty()) {
            TreeNode node = nodes.poll();
            int hd = hds.poll();
            firstAtHd.putIfAbsent(hd, node.val); // BFS: the first one seen in a column is the highest
            if (node.left != null) { nodes.add(node.left); hds.add(hd - 1); }
            if (node.right != null) { nodes.add(node.right); hds.add(hd + 1); }
        }
        return new ArrayList<>(firstAtHd.values());
    }

    public static void main(String[] args) {
        System.out.println(topView(build(new Integer[]{1, 2, 3, null, 4, 5, 6})));
        System.out.println(topView(build(new Integer[]{1, 2, 3, null, 4, null, null, null, 5})));
    }
}
```

```output
[2, 1, 3, 6]
[2, 1, 3]
```

#### Complexity
Time: O(n log n), har node ek baar BFS mein aur TreeMap operation O(log w), w = columns ki ginti. HashMap + min/max hd track karke O(n) bhi ho sakta hai. Space: O(n) queue aur map.

#### Common mistakes
- Plain DFS + `putIfAbsent`: deep node pehle aa sakta hai, upar ka example 2 dekho.
- `HashMap` use karke `values()` print karna. Order random hoga; `TreeMap` lo ya min/max hd se loop chalao.
- Node aur hd ko alag queues mein daalke ek mein push bhool jaana. Dono hamesha saath push/pop karo (ya ek `Pair` class banao).
:::

::: tutorial c-bt-bottom-view
#### Problem (apne words mein)
Ab tree ko **neeche se** dekho. Har column (horizontal distance, top view jaisa hi) mein sabse neeche wala node dikhega. Agar ek column mein do nodes **same depth** pe hain, toh jo level-order mein baad mein aata hai (right wala) woh dikhega. Left column se right column tak list return karo.

```text
[1, 2, 3, null, 4, 5, 6]          1
                                /   \
                               2     3
                                \   / \
                                 4 5   6
```

Example: upar wala tree → `[2, 5, 3, 6]`. Column 0 mein `1` (depth 0), `4` aur `5` (dono depth 2) hain; tie mein `5` jeeta kyunki level-order mein woh `4` ke baad aata hai.

#### Brute force
Har node ka `(hd, depth, levelOrderIndex)` nikaalo, sort karo, har hd ka last wala lo. O(n log n) aur bahut saara bookkeeping.

#### Optimal intuition
Pattern: **BFS with horizontal distance**, top view ka ulta. Top view mein "pehla jeetta hai" (`putIfAbsent`), bottom view mein "**aakhri jeetta hai**" (`put`, overwrite). BFS mein nodes depth ke order mein aate hain, aur same depth pe left se right. Toh kisi column mein jo node sabse aakhir mein aata hai woh sabse neeche hai, aur tie mein right wala. Problem ka tie rule BFS order se apne aap satisfy ho jaata hai.

Yahan bhi DFS seedha kaam nahi karta: DFS mein visit order depth ke hisaab se nahi hota, toh "last wins" kisi upar wale node ko bhi jita sakta hai. DFS se karna ho toh har column ke liye depth store karo aur `>=` se compare karo.

#### Dry run
Tree 1, queue mein `(node, hd)`:

| Pop | hd | Map ke baad |
|---|---|---|
| 1 | 0 | {0:1} |
| 2 | -1 | {-1:2, 0:1} |
| 3 | +1 | {-1:2, 0:1, 1:3} |
| 4 | 0 | {-1:2, 0:**4**, 1:3} |
| 5 | 0 | {-1:2, 0:**5**, 1:3} |
| 6 | +2 | {-1:2, 0:5, 1:3, 2:6} |

Answer `[2, 5, 3, 6]`. Example 2 `[1, 2, 3, null, 4, null, null, null, 5]` mein column 0 ka last `4` aur column +1 ka last `5` hai, toh `[2, 4, 5]`.

#### Java code
```java run
import java.util.*;

public class Main {
    static class TreeNode {
        int val;
        TreeNode left, right;
        TreeNode(int v) { val = v; }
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

    static List<Integer> bottomView(TreeNode root) {
        if (root == null) return new ArrayList<>();
        TreeMap<Integer, Integer> lastAtHd = new TreeMap<>();
        Queue<TreeNode> nodes = new ArrayDeque<>();
        Queue<Integer> hds = new ArrayDeque<>();
        nodes.add(root);
        hds.add(0);
        while (!nodes.isEmpty()) {
            TreeNode node = nodes.poll();
            int hd = hds.poll();
            lastAtHd.put(hd, node.val); // overwrite: a later BFS node is lower (or to the right at the same depth)
            if (node.left != null) { nodes.add(node.left); hds.add(hd - 1); }
            if (node.right != null) { nodes.add(node.right); hds.add(hd + 1); }
        }
        return new ArrayList<>(lastAtHd.values());
    }

    public static void main(String[] args) {
        System.out.println(bottomView(build(new Integer[]{1, 2, 3, null, 4, 5, 6})));
        System.out.println(bottomView(build(new Integer[]{1, 2, 3, null, 4, null, null, null, 5})));
    }
}
```

```output
[2, 5, 3, 6]
[2, 4, 5]
```

#### Complexity
Time: O(n log n) TreeMap ki wajah se (min/max hd + HashMap se O(n)). Space: O(n).

#### Common mistakes
- Top view ka code copy karke `putIfAbsent` hi chhod dena. Bottom view mein overwrite chahiye.
- Left child ko right se pehle queue mein na daalna. Tab same depth ke tie mein galat node jeetega.
- DFS + overwrite: upar wala node baad mein visit hoke neeche wale ko overwrite kar sakta hai.
:::

::: tutorial c-bt-boundary
#### Problem (apne words mein)
Tree ki **boundary** ko anticlockwise order mein print karo, bina kisi node ko do baar likhe:
1. Root
2. **Left boundary**: root ke left child se neeche jaate hue left edge ke nodes (leaves chhod ke)
3. **Saari leaves**, left se right
4. **Right boundary**: root ke right child se neeche ka right edge, leaves chhod ke, **ulte order** mein (neeche se upar)

```text
[1, 2, 3, 4, 5, 6, null, null, null, 7, 8, null, 9]

            1
          /   \
         2     3
        / \   /
       4   5 6
          / \  \
         7   8  9
```

Example: upar wala tree → `[1, 2, 4, 7, 8, 9, 6, 3]`. Root 1, left boundary 2, leaves 4 7 8 9, right boundary (3, 6) ulta karke 6 3.

#### Brute force
Teen alag lists (left edge, leaves, right edge) banake end mein jodo, aur duplicates (jaise left edge ki aakhri leaf jo leaves mein bhi hai) ko HashSet se hatao. Ye O(n) hi hai, lekin set se duplicates hatana ek hack hai: same value wale do alag nodes ho toh galat ho jaata hai. Sahi tareeka: har hisse ki definition mein hi leaves ko bahar rakho.

#### Optimal intuition
Pattern: **left edge + leaves + right edge**. Teen chhote, saaf kaam:
- **Left boundary**: `cur = root.left` se shuru. Har step pe agar `cur` leaf nahi hai toh add karo. Aage `cur.left` pe jao; left nahi hai toh `cur.right` pe (edge right mud sakta hai). Leaf pe ruk jao.
- **Leaves**: koi bhi DFS jo left ko right se pehle visit kare, aur sirf leaves add kare.
- **Right boundary**: `cur = root.right` se, mirror image (pehle right, nahi toh left), non-leaf nodes ek stack mein daalo, end mein stack khaali karo, toh order ulta ho jaata hai.

Root ko alag se tabhi add karo jab woh **leaf nahi** hai. Root-only tree mein root leaf hai, toh woh leaves wale step mein ek hi baar aayega. Aur left boundary `root.left` se hi shuru hoti hai: `root.left == null` ho toh left boundary khaali hai. Right-skewed tree mein right edge ko left boundary maan lena sabse common bug hai.

#### Dry run
Upar wala tree:

| Step | Kya kiya | List |
|---|---|---|
| Root | 1 leaf nahi hai, add | [1] |
| Left boundary | cur = 2 (non-leaf, add) → cur = 4 (leaf, stop) | [1, 2] |
| Leaves | DFS: 4, 7, 8, 9 | [1, 2, 4, 7, 8, 9] |
| Right boundary | cur = 3 (push) → right null, cur = 6 (push) → cur = 9 (leaf, stop); stack pop: 6, 3 | [1, 2, 4, 7, 8, 9, 6, 3] |

Edge cases jo code mein chalaye hain: `[1]` → `[1]`; left-skewed `[1, 2, null, 3, null, 4]` → `[1, 2, 3, 4]`; right-skewed `[1, null, 2, null, 3]` → `[1, 3, 2]` (left boundary khaali, leaf 3, phir right boundary 2 neeche se upar).

#### Java code
```java run
import java.util.*;

public class Main {
    static class TreeNode {
        int val;
        TreeNode left, right;
        TreeNode(int v) { val = v; }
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

    static boolean isLeaf(TreeNode n) {
        return n.left == null && n.right == null;
    }

    static List<Integer> boundary(TreeNode root) {
        List<Integer> res = new ArrayList<>();
        if (root == null) return res;
        if (!isLeaf(root)) res.add(root.val); // a lone root is added once, as a leaf
        addLeftBoundary(root, res);
        addLeaves(root, res);
        addRightBoundary(root, res);
        return res;
    }

    static void addLeftBoundary(TreeNode root, List<Integer> res) {
        TreeNode cur = root.left;
        while (cur != null) {
            if (!isLeaf(cur)) res.add(cur.val);
            cur = (cur.left != null) ? cur.left : cur.right;
        }
    }

    static void addLeaves(TreeNode node, List<Integer> res) {
        if (node == null) return;
        if (isLeaf(node)) {
            res.add(node.val);
            return;
        }
        addLeaves(node.left, res);
        addLeaves(node.right, res);
    }

    static void addRightBoundary(TreeNode root, List<Integer> res) {
        Deque<Integer> stack = new ArrayDeque<>();
        TreeNode cur = root.right;
        while (cur != null) {
            if (!isLeaf(cur)) stack.push(cur.val);
            cur = (cur.right != null) ? cur.right : cur.left;
        }
        while (!stack.isEmpty()) res.add(stack.pop()); // bottom-up order
    }

    public static void main(String[] args) {
        System.out.println(boundary(build(new Integer[]{1, 2, 3, 4, 5, 6, null, null, null, 7, 8, null, 9})));
        System.out.println(boundary(build(new Integer[]{1})));
        System.out.println(boundary(build(new Integer[]{1, 2, null, 3, null, 4})));
        System.out.println(boundary(build(new Integer[]{1, null, 2, null, 3})));
    }
}
```

```output
[1, 2, 4, 7, 8, 9, 6, 3]
[1]
[1, 2, 3, 4]
[1, 3, 2]
```

#### Complexity
Time: O(n), leaves wala DFS poora tree dekhta hai, dono edges O(h). Space: O(h) recursion aur stack.

#### Common mistakes
- Root ko hamesha add karna: root-only tree mein `[1, 1]` aa jaayega.
- Left boundary ko `root` se shuru karna (`root.left` se nahi). Right-skewed tree mein poora right edge left boundary ban jaata hai aur nodes double ho jaate hain.
- Boundary walk mein leaves bhi add kar dena, phir leaves step mein dobara. Edge walk sirf non-leaf nodes add karta hai.
- Right boundary ko ulta karna bhool jaana. Anticlockwise mein woh neeche se upar aati hai.
:::

::: tutorial c-bt-children-sum
#### Problem (apne words mein)
Binary tree ki values badlo taaki **har non-leaf node ki value = uske children ki values ka sum** ho jaaye (ek hi child ho toh bas uski value). Rule: kisi bhi node ki value sirf **badhaa** sakte ho, kabhi ghataa nahi sakte, aur ye kitni bhi baar kar sakte ho. Values positive hain. Badla hua tree print karo.

```text
before                      after
          2                           90
       /     \                     /      \
     35       10                 70        20
    /  \     /  \               /  \      /  \
   2    3   5    2            35    35  10    10
```

Example: `[2, 35, 10, 2, 3, 5, 2]` → `[90, 70, 20, 35, 35, 10, 10]` (level order). Check: 70 = 35 + 35, 20 = 10 + 10, 90 = 70 + 20.

#### Brute force
Bottom-up: har node ko uske children ka sum bana do. Lekin agar children ka sum node se **chhota** hai (jaise 35 ke children 2 + 3 = 5), toh node ko 5 karna padega, matlab ghataana, jo allowed nahi. Toh kisi child ko badhaana padega, phir uske neeche ki property toot jaayegi, phir wahan fix, phir upar ka sum badla... Ye baar-baar fix karne wala approach O(n²) tak ja sakta hai aur code messy hota hai.

#### Optimal intuition
Pattern: **push down, fix up**, ek hi DFS mein:
1. **Neeche jaate hue (push down)**: node ke children ka current sum `childSum` dekho.
   - `childSum >= node.val`: node ko `childSum` bana do (badha rahe hain, allowed).
   - `childSum < node.val`: har existing child ko `node.val` bana do. Har child pehle `childSum` se chhota ya barabar tha, jo `node.val` se chhota hai, toh ye bhi badhana hi hai.
2. Dono children pe recurse karo.
3. **Upar aate hue (fix up)**: ab children apne subtrees ke hisaab se final ho chuke hain. Agar node ke children hain toh `node.val = left + right`.

Step 1 ka pura point ye hai ki neeche jaate waqt children ko kam se kam `node.val` jitna bada kar do. Tab upar lautte waqt jo sum aayega woh `node.val` se chhota nahi hoga, toh fix up mein node ko kabhi ghataana nahi padega.

#### Dry run
Tree `[2, 35, 10, 2, 3, 5, 2]`:

| Node | childSum | Push down | Fix up (children ka sum) |
|---|---|---|---|
| 2 (root) | 35 + 10 = 45 | 45 ≥ 2 → root = 45 | baad mein |
| 35 | 2 + 3 = 5 | 5 < 35 → children = 35, 35 | 35 + 35 = **70** |
| 35, 35 (leaves) | 0 | kuch nahi | leaf, skip |
| 10 | 5 + 2 = 7 | 7 < 10 → children = 10, 10 | 10 + 10 = **20** |
| root | | | 70 + 20 = **90** |

Har value sirf badhi hai: 2→90, 35→70, 10→20, 2→35, 3→35, 5→10, 2→10.

#### Java code
```java run
import java.util.*;

public class Main {
    static class TreeNode {
        int val;
        TreeNode left, right;
        TreeNode(int v) { val = v; }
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

    static void changeTree(TreeNode node) {
        if (node == null) return;
        int childSum = 0;
        if (node.left != null) childSum += node.left.val;
        if (node.right != null) childSum += node.right.val;

        // Push down: make sure the children are at least node.val, or lift node to childSum.
        if (childSum >= node.val) {
            node.val = childSum;
        } else {
            if (node.left != null) node.left.val = node.val;
            if (node.right != null) node.right.val = node.val;
        }

        changeTree(node.left);
        changeTree(node.right);

        // Fix up: children are final now, so the node becomes their sum.
        if (node.left != null || node.right != null) {
            int total = 0;
            if (node.left != null) total += node.left.val;
            if (node.right != null) total += node.right.val;
            node.val = total;
        }
    }

    static boolean holds(TreeNode node) {
        if (node == null || (node.left == null && node.right == null)) return true;
        int sum = (node.left == null ? 0 : node.left.val) + (node.right == null ? 0 : node.right.val);
        return node.val == sum && holds(node.left) && holds(node.right);
    }

    static List<Integer> levelOrder(TreeNode root) {
        List<Integer> out = new ArrayList<>();
        Queue<TreeNode> q = new ArrayDeque<>();
        if (root != null) q.add(root);
        while (!q.isEmpty()) {
            TreeNode n = q.poll();
            out.add(n.val);
            if (n.left != null) q.add(n.left);
            if (n.right != null) q.add(n.right);
        }
        return out;
    }

    public static void main(String[] args) {
        Integer[][] trees = {
            {2, 35, 10, 2, 3, 5, 2},
            {50, 7, 2, 3, 5, 1, 30},
            {5, 3}
        };
        for (Integer[] a : trees) {
            TreeNode root = build(a);
            System.out.println("before: " + levelOrder(root));
            changeTree(root);
            System.out.println("after:  " + levelOrder(root) + " valid=" + holds(root));
        }
    }
}
```

```output
before: [2, 35, 10, 2, 3, 5, 2]
after:  [90, 70, 20, 35, 35, 10, 10] valid=true
before: [50, 7, 2, 3, 5, 1, 30]
after:  [200, 100, 100, 50, 50, 50, 50] valid=true
before: [5, 3]
after:  [5, 5] valid=true
```

#### Complexity
Time: O(n), har node pe constant kaam, ek DFS. Space: O(h) recursion stack.

#### Common mistakes
- Push down step skip karke sirf bottom-up sum lena: kisi node ko ghataana padega, jo rule todta hai.
- Leaf ki value fix up mein 0 kar dena. Fix up sirf un nodes pe karo jinka kam se kam ek child hai.
- Ek child wale node ko na sambhalna (null child ki `.val` padhna → NullPointerException).
- Ye maan lena ki answer unique hai. Kai valid trees ban sakte hain. Interview mein property check (`holds`) se verify karna better hai, exact values match karne se nahi.
:::

::: tutorial c-bt-morris-inorder
#### Problem (apne words mein)
Binary tree ka inorder traversal karo **O(1) extra space** mein: na recursion (stack frames), na explicit stack. Tree ko traversal ke beech temporarily badal sakte ho, lekin end mein woh bilkul pehle jaisa hona chahiye.

Example: `[1, 2, 3, 4, 5, null, 6]` → inorder `[4, 2, 5, 1, 3, 6]`, aur traversal ke baad preorder phir se `[1, 2, 4, 5, 3, 6]` (tree restore ho gaya).

#### Brute force
Recursive inorder ya stack wala iterative inorder: dono O(n) time, lekin O(h) space (skewed tree mein O(n)). Stack isliye chahiye kyunki left subtree khatam hone ke baad "wapas parent pe" jaane ka raasta yaad rakhna padta hai.

#### Optimal intuition
Pattern: **threaded binary tree**. Wapas aane ka raasta stack mein yaad rakhne ki jagah, tree ke andar hi likh do. Inorder mein `cur` ke just pehle jo node aata hai (uska **inorder predecessor**) woh `cur.left` subtree ka sabse right node hai, aur uska `right` pointer `null` hota hai. Us khaali pointer ko temporarily `cur` pe point kara do (ek "thread"). Left subtree khatam hote hi wahi thread tumhe `cur` pe wapas le aayega.

`cur` pe teen case:
1. `cur.left == null`: left mein kuch nahi, toh `cur` print karo aur `cur = cur.right` (ye real child bhi ho sakta hai ya thread).
2. Left hai, aur predecessor ka `right == null`: pehli baar aaye ho. Thread banao (`pred.right = cur`) aur left mein jao.
3. Left hai, aur predecessor ka `right == cur`: thread mil gaya, matlab left subtree poora ho chuka. Thread hatao (tree restore), `cur` print karo, right mein jao.

Predecessor dhoondhte waqt loop ki condition `pred.right != null && pred.right != cur` hai. Doosra hissa zaroori hai, warna banaya hua thread follow karke `cur` pe wapas pahunch jaoge aur infinite loop ho jaayega.

#### Dry run
Tree `[1, 2, 3, 4, 5, null, 6]`:

| cur | Case | Action | Output |
|---|---|---|---|
| 1 | left hai, pred = 5, 5.right null | thread 5→1, cur = 2 | |
| 2 | left hai, pred = 4, 4.right null | thread 4→2, cur = 4 | |
| 4 | left null | print, cur = 4.right = 2 (thread) | 4 |
| 2 | pred = 4, 4.right == 2 | thread hatao, print, cur = 5 | 4 2 |
| 5 | left null | print, cur = 5.right = 1 (thread) | 4 2 5 |
| 1 | pred = 5, 5.right == 1 | thread hatao, print, cur = 3 | 4 2 5 1 |
| 3 | left null | print, cur = 6 | 4 2 5 1 3 |
| 6 | left null | print, cur = null | 4 2 5 1 3 6 |

Saare threads hat gaye, tree original hai.

#### Java code
```java run
import java.util.*;

public class Main {
    static class TreeNode {
        int val;
        TreeNode left, right;
        TreeNode(int v) { val = v; }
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

    static List<Integer> morrisInorder(TreeNode root) {
        List<Integer> res = new ArrayList<>();
        TreeNode cur = root;
        while (cur != null) {
            if (cur.left == null) {
                res.add(cur.val);
                cur = cur.right;               // real right child or a thread back up
            } else {
                TreeNode pred = cur.left;      // inorder predecessor = rightmost node of the left subtree
                while (pred.right != null && pred.right != cur) pred = pred.right;
                if (pred.right == null) {
                    pred.right = cur;          // first visit: leave a thread to come back
                    cur = cur.left;
                } else {
                    pred.right = null;         // second visit: left side done, remove the thread
                    res.add(cur.val);
                    cur = cur.right;
                }
            }
        }
        return res;
    }

    static void preorder(TreeNode node, List<Integer> out) {
        if (node == null) return;
        out.add(node.val);
        preorder(node.left, out);
        preorder(node.right, out);
    }

    public static void main(String[] args) {
        for (Integer[] a : new Integer[][]{{1, 2, 3, 4, 5, null, 6}, {1, null, 2, 3}}) {
            TreeNode root = build(a);
            List<Integer> in = morrisInorder(root);
            List<Integer> pre = new ArrayList<>();
            preorder(root, pre); // proves the tree was restored
            System.out.println("inorder: " + in + " | preorder after: " + pre);
        }
    }
}
```

```output
inorder: [4, 2, 5, 1, 3, 6] | preorder after: [1, 2, 4, 5, 3, 6]
inorder: [1, 3, 2] | preorder after: [1, 2, 3]
```

#### Complexity
Time: O(n). Predecessor dhoondhne ke loops milake har edge zyada se zyada do baar chalta hai (thread banate waqt aur hatate waqt). Space: O(1) extra.

#### Common mistakes
- Predecessor loop mein `pred.right != cur` bhool jaana: thread follow karke infinite loop.
- Case 3 mein thread hatana bhool jaana: traversal sahi output de dega lekin tree corrupt reh jaayega (cycles).
- Case 2 mein print kar dena: woh preorder ban jaata hai. Morris preorder mein print case 2 mein hota hai, inorder mein case 3 mein. Ye ek line ka farak yaad rakho.
:::
