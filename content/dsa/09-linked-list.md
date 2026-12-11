# Linked List

Arrays mein tumhe ek luxury milti thi: `arr[i]` likho aur O(1) mein element haazir. Linked list mein ye luxury chhin jaati hai. Badle mein ek doosri cheez milti hai: agar tumhare paas kisi node ka reference hai, toh uske aage kuch jodna ya hatana O(1) hai, baaki elements ko khiskaaye bina.

Interview mein linked list questions ka asli test algorithm nahi hai. Zyada tar questions ka logic do line ka hota hai. Test ye hai ki tum **pointers ko bina tode, bina khoye rewire** kar sakte ho ya nahi. Ek `next` assignment galat order mein likha, aur aadhi list garbage collector ke paas chali gayi. Isliye is topic mein focus "kya karna hai" se zyada "kis order mein karna hai" pe hai.

Achhi khabar: poore topic mein sirf paanch-chhe moves hain (traverse, insert, delete, reverse, fast/slow, merge), aur 35 ke 35 questions inhi ke combinations hain. [Recursion Basics](#/topic/dsa-08) ka "trust the call" model bhi yahan seedha kaam aayega.

## Node kya hai: memory mein array vs linked list

Array memory ka ek **continuous block** hai. `int[] a = new int[5]` ke paanchon ints ek ke baad ek baithe hain, isliye `a[3]` ka address seedha calculate ho jaata hai: base address + 3 × 4 bytes. Isi formula ki wajah se random access O(1) hai.

Linked list mein har element ek alag object hai, jise **node** kehte hain. Node ke paas do cheezein hoti hain: apni value (`val`) aur agle node ka reference (`next`). Ye nodes heap mein kahin bhi pade ho sakte hain; unhe jodne wali cheez sirf `next` references hain. List ka "handle" bas pehle node ka reference hai, jise **head** kehte hain. Aakhri node ka `next` null hota hai.

```text
Array (contiguous):   [10][20][30][40]      address of a[i] = base + i * 4

Linked list (scattered on the heap):
  head
   |
   v
 [10|*]---->[20|*]---->[30|*]---->[40|null]
 @0x7a10    @0x3f88    @0x9c20    @0x1d40
```

Is ek design choice se saare trade-offs nikalte hain:

| Operation | Array / ArrayList | Singly linked list |
|---|---|---|
| i-th element padhna | O(1) | O(n): head se i hops |
| Value search | O(n) (sorted ho toh binary search, O(log n)) | O(n), binary search kaam nahi karta |
| Shuru mein insert/delete | O(n): sab khiskaana padta hai | O(1) |
| Kisi **diye hue node ke baad** insert/delete | O(n) shift | O(1): do pointer badlo |
| Extra memory | Lagbhag kuch nahi (ArrayList mein kuch khaali slots) | Har node pe ek `next` reference + object header |
| Cache friendliness | Bahut achhi | Kharaab |

Do baatein dhyan se padho.

**Pehli: "O(1) insert/delete" ki ek shart hai.** Woh tabhi O(1) hai jab tumhare haath mein woh node (ya usse pichhla node) pehle se ho. "Value 30 wala node delete karo" mein pehle 30 ko dhoondhna padega, jo O(n) hai. Log interview mein "linked list mein delete O(1) hai" bol dete hain, aur interviewer turant poochta hai: "node milega kaise?"

**Doosri: cache.** CPU memory se ek-ek byte nahi laata, 64 bytes ki **cache line** laata hai. Array pe loop chalao toh ek line mein 16 ints aa jaate hain, aur CPU ka prefetcher agli line pehle se le aata hai. Linked list mein har `cur = cur.next` ek naye, unpredictable address pe jump hai (isko **pointer chasing** kehte hain), aur agla address tab tak pata hi nahi chalta jab tak pichhla node load na ho jaaye. Isliye same Big-O hone ke baad bhi linked list traverse karna array se kai guna slow ho sakta hai. Real systems mein isi wajah se `ArrayList` lagbhag hamesha jeetta hai, beech mein insert wale case mein bhi.

::: interview
"ArrayList vs LinkedList, kab kya?" bahut common sawaal hai. Achha jawab: "Default ArrayList, kyunki random access O(1) hai aur woh cache-friendly hai. LinkedList tab sochta hoon jab node ka reference mere paas pehle se ho aur baar baar beech mein insert/delete karna ho, jaise LRU cache mein. Aur Java mein queue/deque chahiye toh bhi `ArrayDeque` better hai."
:::

## LeetCode ka `ListNode` aur Java ka `LinkedList`

LeetCode har linked list question mein ye class deta hai (tumhe likhni nahi padti, bas use karni hai):

```java
class ListNode {
    int val;
    ListNode next;
    ListNode() {}
    ListNode(int val) { this.val = val; }
    ListNode(int val, ListNode next) { this.val = val; this.next = next; }
}
```

Teesra constructor yaad rakho: `new ListNode(0, head)` ek line mein dummy node bana ke use head se jod deta hai. Ye poore topic mein baar baar dikhega.

Java ka `java.util.LinkedList` ek alag cheez hai. Woh ek **doubly linked list** hai (har node mein `prev` aur `next` dono), `head` aur `tail` dono ke reference rakhti hai, aur `List` aur `Deque` dono interfaces implement karti hai. Lekin uski node class private hai: tum `next` pointer ko chhoo bhi nahi sakte.

| | `java.util.LinkedList` | Apna `ListNode` |
|---|---|---|
| Structure | Doubly linked, head + tail + size | Jo tum banao, usually singly |
| Pointers pe control | Nahi (node class private hai) | Poora |
| `get(i)` | O(n) (paas wale end se chalta hai) | O(n) |
| Dono ends pe add/remove | O(1) | Head pe O(1); tail pe tabhi jab tail ka reference rakho |
| Interview mein kab | Kabhi kabhi queue ke liye (lekin `ArrayDeque` better hai) | Saare LeetCode linked list questions |

::: warn
`java.util.LinkedList` pe `for (int i = 0; i < list.size(); i++) list.get(i)` likhna O(n²) hai, kyunki har `get(i)` beech tak walk karta hai. LinkedList ko hamesha for-each ya `Iterator` se ghumao. Aur `List<Integer>` pe `list.remove(1)` index 1 hataata hai, value 1 nahi; value ke liye `list.remove(Integer.valueOf(1))`.
:::

Interview mein linked list question ko values `ArrayList` mein copy karke solve karna "brute force" maana jaata hai. Interviewer dekhna chahta hai ki tum nodes ko **in place** rewire kar sakte ho.

## Pehle drawing, phir code

Linked list ke 90% bugs "maine galat order mein pointer badal diya" type ke hote hain. Inka ek hi ilaaj hai: **code se pehle diagram banao**, aur har assignment ke baad diagram update karo. Interview mein bhi whiteboard ya shared doc pe text diagram banana bilkul normal hai.

Notation simple rakho:

```text
1 -> 2 -> 3 -> null            a normal list
prev   cur   next              labels written under the nodes they point to
1 -> 2 -> 3 -> 4 -> 2          a cycle (4 points back to 2)
dummy -> 1 -> 2 -> null        a dummy node before the real head
```

Ek operation ka diagram aise banao: "pehle" ki picture, phir har line ke baad nayi picture. Jaise node `p` ke baad naya node `x` daalna:

```text
Start:               p -> 5 -> ...          x -> null
x.next = p.next:     p -> 5 -> ...          x -> 5    (both point to 5 now)
p.next = x:          p -> x -> 5 -> ...               done
```

Ab yahi do lines ulte order mein socho. Pehle `p.next = x` kiya toh 5 ka reference kho gaya (`p.next` ab `x` hai), aur uske baad `x.next = p.next` `x` ko khud pe point karwa dega: self-loop. Diagram pe ye galti 5 second mein dikh jaati hai, code mein 20 minute mein.

Coding se pehle teen sawaal khud se poochho:

1. **Kaunsa reference main overwrite karne wala hoon, aur kya uske bina baaki list tak pahunch paunga?** Nahi, toh pehle use ek variable mein bachao.
2. **Kya head badal sakta hai?** Haan, toh dummy node lo (agla section).
3. **Edge cases**: khaali list (`head == null`), ek node, do node. Teeno ko apne diagram pe chala ke dekho.

::: tip
Do node wali list (`1 -> 2 -> null`) ek jaadui test case hai. Zyada tar off-by-one aur null pointer bugs isi pe pakde jaate hain, kyunki yahan "middle", "last" aur "second last" sab ek doosre se takraate hain.
:::

## Dummy (sentinel) head: edge cases ka ilaaj

Bahut saare operations mein head khud badal sakta hai: pehla node delete ho gaya, ya merge ka pehla node doosri list se aaya, ya kisi ne list ke shuru mein insert maanga. Normal code mein iske liye alag `if` likhna padta hai, kyunki head ka koi "pichhla node" nahi hota.

**Dummy node** (ya sentinel) ek nakli node hai jo real head se pehle laga dete hain: `ListNode dummy = new ListNode(0, head);`. Ab har real node ka ek pichhla node hai, head ka bhi. Saare cases ek hi code se handle ho jaate hain, aur end mein `dummy.next` return karte hain, jo naya head hai (chahe woh badla ho ya nahi).

Example: value `x` wala pehla node delete karo. Bina dummy:

```java
class DeleteFirst {
    ListNode deleteFirst(ListNode head, int x) {
        if (head == null) return null;
        if (head.val == x) return head.next;          // special case: the head itself goes
        ListNode prev = head;
        while (prev.next != null && prev.next.val != x) prev = prev.next;
        if (prev.next != null) prev.next = prev.next.next;
        return head;
    }
}
```

Dummy ke saath:

```java
class DeleteFirstDummy {
    ListNode deleteFirst(ListNode head, int x) {
        ListNode dummy = new ListNode(0, head);       // every real node now has a predecessor
        ListNode prev = dummy;
        while (prev.next != null && prev.next.val != x) prev = prev.next;
        if (prev.next != null) prev.next = prev.next.next;
        return dummy.next;                            // the (possibly new) head
    }
}
```

Do special cases (`head == null` aur "head hi delete hoga") gayab. Dummy kab lena hai, iska rule of thumb:

- **Head delete ho sakta hai**: remove elements, remove nth from end, remove duplicates II.
- **Nayi list ban rahi hai** jismein nodes ek ek karke jud rahe hain: merge, add two numbers, partition. Dummy + `tail` pointer: `tail.next = node; tail = node;`.
- **Head ke saath swap/reverse ho sakta hai**: swap pairs, reverse between, reverse in k groups.

Jab head kabhi nahi badalta (middle dhoondhna, cycle check), tab dummy ki zaroorat nahi.

::: warn
Dummy ke saath sabse common galti: end mein `return dummy;` likh dena. Output ke shuru mein ek extra `0` aa jaayega. Hamesha `return dummy.next;`.
:::

## Core moves: traverse, insert, delete

Saare questions in moves se bante hain. Inhe itna practice karo ki haath apne aap likhe.

```java
class CoreMoves {
    // Traverse: never move `head` itself, walk with a separate pointer.
    int length(ListNode head) {
        int n = 0;
        for (ListNode cur = head; cur != null; cur = cur.next) n++;
        return n;
    }

    // Insert value x right after node p. O(1). Order matters: link the new node first.
    void insertAfter(ListNode p, int x) {
        ListNode node = new ListNode(x);
        node.next = p.next;
        p.next = node;
    }

    // Delete the node right after p. O(1). Java's GC frees the skipped node.
    void deleteAfter(ListNode p) {
        if (p.next != null) p.next = p.next.next;
    }

    // Insert x at position pos (0-based): walk to the node just BEFORE pos. The dummy makes pos = 0 work too.
    ListNode insertAt(ListNode head, int pos, int x) {
        ListNode dummy = new ListNode(0, head);
        ListNode prev = dummy;
        for (int i = 0; i < pos; i++) prev = prev.next;
        insertAfter(prev, x);
        return dummy.next;
    }
}
```

Teen observations:

- **Delete ke liye pichhla node chahiye.** Singly linked list mein node khud ko nahi hata sakta, kyunki pichhle node ka `next` badalna padta hai. Isliye loops aksar `cur` pe nahi, `prev.next` pe condition lagaate hain (`while (prev.next != null && ...)`): tum hamesha ek node peeche khade rehte ho.
- **Loop condition `cur != null` vs `cur.next != null`.** Pehla har node visit karta hai aur end mein `cur` null hota hai. Doosra aakhri node pe ruk jaata hai, jo tab chahiye jab tail ka reference chahiye (list ke end mein kuch jodna, ya ring banana). Doosre wale se pehle `head == null` check karna mat bhoolna.
- **`head` ko move mat karo.** `while (head != null) head = head.next;` ke baad tumhare paas list ka shuru hi nahi bacha. Hamesha `cur` jaisa alag pointer lo.

## Reverse: sabse important move

Reversal is topic ka "Two Sum" hai: khud ek question bhi hai, aur palindrome, reorder list, reverse in k groups, add two numbers II, twin sum, sab ke andar ek building block bhi. Ise dono tareekon se bina soche likhna aana chahiye.

### Iterative: teen pointers

Idea: list pe chalte hue har node ka teer (`next`) ulta kar do. Problem ye hai ki jaise hi `cur.next` ko peeche moda, aage wali list ka rasta kho gaya. Isliye teen pointers: `prev` (ulti ho chuki list ka head), `cur` (abhi wala node), `next` (aage ka bachav). Har step mein chaar kaam, **isi order mein**:

1. `next = cur.next` (aage ka rasta bachao)
2. `cur.next = prev` (teer ulta)
3. `prev = cur` (ulti list ab cur se shuru hoti hai)
4. `cur = next` (aage badho)

`1 -> 2 -> 3 -> null` pe trace:

| Step | `next` saved | `cur.next` set to | `prev` after | `cur` after | Ulti list (prev se) | Baaki list (cur se) |
|---|---|---|---|---|---|---|
| Start | – | – | null | 1 | (khaali) | 1 -> 2 -> 3 -> null |
| 1 | 2 | null | 1 | 2 | 1 -> null | 2 -> 3 -> null |
| 2 | 3 | 1 | 2 | 3 | 2 -> 1 -> null | 3 -> null |
| 3 | null | 2 | 3 | null | 3 -> 2 -> 1 -> null | (khaali) |

`cur` null ho gaya, loop khatam, aur naya head `prev` (3) hai. Har step ke baad ek invariant sach hai: **"`prev` se shuru hone wali list ab tak dekhe gaye nodes ka ulta hai, aur `cur` se shuru hone wali list abhi untouched hai."** Interview mein ye invariant bolo, code ka sahi hona apne aap dikh jaata hai.

### Recursive: "trust the call"

[Recursion Basics](#/topic/dsa-08) ka leap of faith yaad karo. Contract: **`reverse(head)` list ko ulta karta hai aur naye head ko return karta hai.**

Base case: khaali list ya ek node already ulti hai, `head` return karo. Recursive case: `head` ke baad wali poori list ko `reverse(head.next)` ke bharose chhod do. Woh ulti ho gayi aur uska naya head (`newHead`) mil gaya. Ab ek baat notice karo, poori trick yahi hai: **`head.next` abhi bhi purane doosre node ko point kar raha hai, aur woh node ab ulti list ka tail hai.**

```text
Before:                       1 -> 2 -> 3 -> 4 -> null
After reverse(2...) (trust):  1 -> 2 <- 3 <- 4        newHead = 4, 2.next = null
                              (1 still points to 2)
head.next.next = head:        1 <-> 2 <- 3 <- 4       (2 now points back to 1)
head.next = null:             null <- 1 <- 2 <- 3 <- 4    return newHead (4)
```

Bas do lines ka fix-up, `head.next.next = head; head.next = null;`, aur `newHead` ko upar return karte jao (har level pe wahi 4 hai). Poora code tutorial question mein hai. Ek cheez yaad rakho: recursion O(n) stack leti hai. LeetCode 206 mein n ≤ 5000 hai, chal jaata hai; lekin 10^5 nodes pe Java mein `StackOverflowError` ka risk hai (Java tail calls optimise nahi karta). Isliye bade inputs ke liye iterative hi default hai.

## Fast & slow pointers

[Two Pointers](#/topic/dsa-04) mein do pointers array ke do ends se aate the. Linked list mein peeche se aana mumkin nahi, toh trick badal jaati hai: dono pointers **head se** chalte hain, lekin alag speed se (ya alag starting gap ke saath). Teen classic uses hain.

### Middle node: kaunsa middle?

`slow` ek step chalta hai, `fast` do. Jab `fast` end pe pahunchta hai, `slow` ne aadha raasta tay kiya hota hai, yaani woh middle pe hai. Lekin even length mein do middles hote hain, aur kaunsa milega ye **loop condition** decide karti hai:

```java nocheck
// Version A: stops at the SECOND middle for even length (LeetCode 876 wants this)
while (fast != null && fast.next != null) { slow = slow.next; fast = fast.next.next; }

// Version B: stops at the FIRST middle (end of the first half); needs head != null
while (fast.next != null && fast.next.next != null) { slow = slow.next; fast = fast.next.next; }
```

| List | Version A pe slow | Version B pe slow |
|---|---|---|
| 1 -> 2 -> 3 -> 4 -> 5 | 3 | 3 |
| 1 -> 2 -> 3 -> 4 | 3 (second middle) | 2 (first middle) |
| 1 | 1 | 1 |

Kab kya: list ko **do halves mein kaatna** ho (sort list, reorder list) toh Version B, kyunki `slow` pehle half ka aakhri node hai aur `slow.next = null` se list cleanly kat jaati hai. Version A tab, jab "second half ka start" chahiye (palindrome, twin sum) ya question khud second middle maange. Ratna mat; 4 node ki list pe dono version haath se chala lo, yaad ho jaayega.

::: warn
`&&` ka order matter karta hai. `fast != null && fast.next != null` mein pehla check fail hua toh doosra chalta hi nahi (short-circuit). Ulta likha (`fast.next != null && fast != null`) toh `fast` null hone pe `NullPointerException`. Rule: **jis reference ka `.next` access kar rahe ho, uska null check pehle.**
:::

### Cycle detection: Floyd ka tortoise aur hare

Kisi node ka `next` peeche ke kisi node ko point kare toh list mein **cycle** hai, aur `cur != null` wala loop kabhi khatam nahi hoga. Seedha tareeka: visited nodes ka `HashSet<ListNode>`, O(n) space. Floyd ka tareeka O(1) space mein kaam karta hai: slow 1 step, fast 2 step. Cycle nahi hai toh fast null tak pahunch jaayega. Cycle hai toh dono cycle mein phas jaayenge, aur fast slow ko peeche se pakad lega.

**Pakdega kyun, aur jump karke aage kyun nahi nikal jaayega?** Jab dono cycle mein hain, maano fast slow se `d` steps peeche hai. Har step mein slow 1 aage jaata hai aur fast 2, toh gap exactly **1 kam** hota hai: d, d − 1, d − 2, ..., 0. Gap ek ek karke ghat raha hai, toh woh 0 ko skip nahi kar sakta. Isliye meeting pakki hai, aur cycle length `c` se kam steps mein (kyunki d < c).

(Fast 3 step chalta toh gap 2-2 ghatta, aur odd gap pe woh slow ko cross kar sakta tha. Isliye speed 2 hi standard hai.)

### Cycle kahan shuru hoti hai: distance argument

Ye interview ka favourite follow-up hai, aur sirf "phir ek pointer head pe rakh do" ratna kaafi nahi; interviewer **kyun** poochega. Teen lengths define karo:

- `a` = head se cycle ke start node (S) tak ki doori
- `b` = cycle start se meeting point (M) tak ki doori, cycle ke andar
- `c` = cycle ki length

```text
head                 S (cycle start)
 |                   |
 v                   v
 o -> o -> o -> o -> S -> o -> o -> M (meeting point)
                     ^              |
                     |              v
                     o <- o <- o <- o

 a     = steps from head to S
 b     = steps from S forward to M (inside the cycle)
 c - b = steps from M forward, back round to S
```

Milte waqt slow ne `a + b` steps chale. Fast ne double, `2(a + b)`. Fast bhi usi node M pe hai, bas usne cycle ke kuch extra poore chakkar (`k` laps) lagaaye hain:

```text
2(a + b) = a + b + k*c
    a + b = k*c
        a = k*c - b  =  (k - 1)*c + (c - b)
```

Aakhri line padho: **`a` = (c − b) + kuch poore chakkar.** Aur `c − b` exactly woh doori hai jo M se aage chal ke wapas S tak pahunchne mein lagti hai. Matlab:

- Ek pointer **head** se chalao: `a` steps mein woh S pe hoga.
- Doosra pointer **M** se chalao (same speed, 1 step): `a` steps = `c − b` steps (S pe pahuncha) + (k − 1) poore chakkar (phir S pe). Woh bhi S pe hoga.

Dono ek saath S pe pahunchte hain, toh **jahan woh pehli baar milein, wahi cycle start hai.** (Pehle nahi mil sakte: pehle `a` steps tak head wala pointer cycle ke bahar hai aur doosra andar.)

Numbers se check: `1 -> 2 -> 3 -> 4 -> 5 -> 6 -> 7 -> 8 -> (back to 4)`. Yahan a = 3, c = 5.

| Step | slow | fast | Note |
|---|---|---|---|
| 0 | 1 | 1 | start |
| 1 | 2 | 3 | |
| 2 | 3 | 5 | |
| 3 | 4 | 7 | slow cycle mein aaya |
| 4 | 5 | 4 | |
| 5 | 6 | 6 | **meet**: M = 6, b = 2 |

Check: a + b = 5 = 1 × c. Phase 2: `p` head (1) se, `q` M (6) se: (2, 7), (3, 8), (4, 4). Teen steps (= a) mein dono node 4 pe mile, jo sach mein cycle start hai.

::: interview
Floyd ke baad aksar poocha jaata hai: "cycle ki length kaise nikaaloge?" Meeting point pe ek pointer rok do, doosre ko ek ek step chalao jab tak wapas wahi na aa jaaye; steps gino, woh c hai. Aur "fast 2 hi kyun, 3 kyun nahi?" ka jawab upar wala gap argument hai.
:::

### Nth from end: gap wale do pointers

"End se n-th node" ek pass mein chahiye, aur length pata nahi. Trick: do pointers ke beech **fixed gap** banao. Pehle `fast` ko n steps aage bhejo, phir dono ko saath chalao. Jab `fast` null pe pahunchega, `slow` end se exactly n-th node pe hoga, kyunki gap kabhi nahi badla.

```text
n = 2, list 1 -> 2 -> 3 -> 4 -> 5 -> null
fast 2 steps ahead:   slow = 1, fast = 3
move together:        slow = 2, fast = 4
                      slow = 3, fast = 5
                      slow = 4, fast = null    -> slow is 2nd from the end
```

Lekin delete karna ho toh target node nahi, **usse pichhla node** chahiye. Isliye delete wale versions mein dono pointers dummy se shuru hote hain aur gap n + 1 rakhte hain. Ye off-by-one tutorial question mein detail mein hai. Yahi idea "shuru se k-th aur end se k-th node swap karo" jaise questions mein bhi lagta hai.

## Combo moves: split + reverse + merge

Medium/hard linked list questions aksar naye tricks nahi, purane moves ka **combo** hote hain. Sabse famous combo:

1. **Split**: fast/slow se middle dhoondho, aur zaroorat ho toh `slow.next = null` karke list ko do halves mein kaato.
2. **Reverse**: second half ko ulta karo.
3. **Combine**: dono halves ko saath chalao, aur question ke hisaab se compare karo, ya jodo, ya baari baari weave karo.

Kyun? Singly linked list mein peeche nahi ja sakte. Lekin bahut questions mein "pehla element aakhri ke saath, doosra second-last ke saath" chahiye. Second half ko ulta kar do, toh "peeche se chalna" bhi aage chalna ban jaata hai.

| Question | Combine step |
|---|---|
| Palindrome Linked List | Dono halves value-by-value compare |
| Reorder List (L0, Ln, L1, Ln−1, ...) | Baari baari weave |
| Maximum Twin Sum | Pairs ka sum, max lo |

Ye sab O(n) time aur O(1) extra space mein hote hain, jabki seedha tareeka (values array/stack mein daalo) O(n) space leta hai. Interviewer aksar pehle O(n) space wala sunta hai, phir bolta hai "O(1) space mein karo". Wahi is combo ka signal hai.

::: tip
Agar question input list ko modify karne se mana kare, ya caller ko list wapas chahiye (palindrome jaisi read-only query), toh kaam ke baad second half ko **dobara reverse karke** wapas jod do. Interview mein ek line bolna bhi achha impression chhodta hai: "I'll restore the list afterwards."
:::

## Merging: do lists, phir k lists

Do sorted lists merge karna merge sort ka "merge" step hai, bas arrays ki jagah nodes. Dummy + `tail` pattern: dono lists ke current heads compare karo, chhota wala `tail.next` pe lagao, aur us list mein aage badho. Ek list khatam ho jaaye toh doosri ka bacha hua hissa **ek hi assignment** mein jod do (`tail.next = rest`), kyunki woh already sorted aur linked hai; loop chalane ki zaroorat nahi. Naye nodes nahi bante, sirf purane nodes rewire hote hain: O(1) extra space.

Isi merge ke upar do bade questions khade hain:

- **Sort List**: linked list pe merge sort. Middle pe kaato (Version B!), dono halves recursively sort karo, merge karo. O(n log n), aur arrays ki tarah extra array nahi chahiye.
- **Merge k Sorted Lists**: k lists, total N nodes. Ek ek karke merge karna (pehli + doosri, phir result + teesri, ...) O(N·k) hai, kyunki shuru ke nodes baar baar chalte hain. Do behtar tareeke, dono O(N log k): (1) **divide & conquer**: lists ko pairs mein merge karo, jaise merge sort ke levels (log k levels, har level pe N kaam); (2) **min-heap**: har list ka current head ek priority queue mein, har baar sabse chhota nikaalo. Heap ka poora topic aage aayega ([Heap / Priority Queue](#/topic/dsa-14)); divide & conquer wala tareeka abhi ke tools se ho jaata hai.

## Deep copy: random pointer wali list

Ek twist: har node mein `next` ke alaawa ek `random` pointer bhi hai jo list ke kisi bhi node (ya null) ko point kar sakta hai. Poori list ki **deep copy** banani hai: naye nodes, aur naye nodes ke `next`/`random` bhi naye nodes ko hi point karein, purane ko nahi.

Mushkil ye hai: original node X ka `random` node Y hai, toh copy X' ka `random` Y' hona chahiye. Lekin Y' bana bhi hai ya nahi, aur bana hai toh kahan hai, ye pata kaise chale? Do tareeke:

1. **HashMap<old, new>**: pehle pass mein har purane node ki copy banao aur map mein daalo. Doosre pass mein `copy(X).next = copy(X.next)` aur `copy(X).random = copy(X.random)`. Simple, O(n) extra space. Interview mein pehle yahi bolo.
2. **Interleaving (O(1) extra space)**: map ki jagah list ko hi map bana do. Har copy ko uske original ke theek baad ghusa do: `A -> A' -> B -> B' -> C -> C'`. Ab "X ki copy kahan hai?" ka jawab hai `X.next`. Toh `X'.random = X.random.next`. End mein dono lists alag kar do (aur original ko waisa hi wapas karo jaisa mila tha).

"Copy ko original ke paas rakh do taaki map ki zaroorat na pade" wala idea yaad rakhna. Graph clone (Graphs topic) mein HashMap wala version hi wapas aayega.

## Doubly linked list (thoda sa)

Doubly linked list ke har node mein `prev` aur `next` dono hote hain. Fayda: node ka reference haath mein ho toh use **O(1) mein delete** kar sakte ho, kyunki pichhla node `node.prev` se mil jaata hai (singly mein pichhla node dhoondhne mein O(n) lagta). Keemat: har node pe ek extra reference, aur har insert/delete mein chaar pointers update karne padte hain. Ek bhi bhoole toh list ek direction mein sahi aur doosri mein tooti hui, aur aisa bug pakadna mushkil hai.

Yahan bhi sentinel kaam aata hai, is baar dono taraf: ek nakli `head` aur ek nakli `tail`. Asli nodes hamesha in dono ke beech rehte hain, toh kisi asli node ka `prev` ya `next` kabhi null nahi hota aur saare null checks gayab:

```java
class DoublyLinkedList {
    static class DNode {
        int val;
        DNode prev, next;
        DNode(int val) { this.val = val; }
    }

    private final DNode head = new DNode(0), tail = new DNode(0);   // sentinels, never removed

    DoublyLinkedList() {
        head.next = tail;
        tail.prev = head;
    }

    void addFirst(DNode node) {          // O(1)
        node.prev = head;
        node.next = head.next;
        head.next.prev = node;
        head.next = node;
    }

    void remove(DNode node) {            // O(1): no search, no null checks
        node.prev.next = node.next;
        node.next.prev = node.prev;
    }
}
```

Ye exact structure **LRU Cache** ka dil hai: HashMap key se node tak O(1) mein le jaata hai, aur doubly linked list "recently used" order ko O(1) mein maintain karti hai. Poora design [Design-style DSA](#/topic/dsa-27) mein banayenge. Java ka `LinkedHashMap` bhi andar se yahi karta hai.

## Agar question mein X dikhe → Y socho

| Question mein ye dikhe | Ye socho |
|---|---|
| List (ya uska hissa, ya k-k ke groups) ulta karna | 3-pointer reversal; hissa ho toh dummy + hisse se pichhla node pakdo |
| Middle node, ya list ko do halves mein todna | Slow & fast (kaatne ke liye first-middle version) |
| "Cycle hai?" / "cycle kahan shuru hoti hai?" | Floyd; start ke liye phase 2 (ek pointer head se) |
| End se k-th / n-th node, ek pass mein | Do pointers, beech mein fixed gap |
| Head delete ho sakta hai, ya nayi list ban rahi hai | Dummy head (+ `tail` pointer) |
| Pehle ko aakhri se compare/jodo (palindrome, reorder, twin sum), O(1) space | Middle + second half reverse + saath chalo |
| Do sorted lists merge | Dummy + tail, bacha hua hissa ek assignment mein |
| k sorted lists | Divide & conquer merge ya min-heap, O(N log k) |
| Linked list sort karo, O(n log n) | Merge sort: middle pe kaato, merge karo |
| Deep copy, extra pointers (random) ke saath | HashMap old → new, ya interleave copies |
| Do lists kahan milti hain (intersection) | Lengths ka farak, ya "end pe doosri list ke head pe switch" |
| Digits as nodes, numbers add karo | Carry ke saath dummy-tail list; digits ulte order mein na ho toh stack/reverse |
| Nodes ko do groups mein baanto (odd/even position, < x aur ≥ x) | Do alag chains (do dummies), end mein jodo, tail kaato |
| n + 1 values, sab 1..n mein, O(1) space, array badalna mana | Index ko node maano (i → nums[i]), Floyd |
| "Rotate by k" | Length nikaalo, k %= n, ring banao, sahi jagah kaato |
| Node haath mein ho toh O(1) delete, recency order (LRU) | Doubly linked list + sentinels + HashMap |

## Pitfalls jo linked list mein sabse zyada fail karwaate hain

1. **`next` pointer kho dena.** `cur.next` overwrite karne se pehle aage ka rasta (`next = cur.next`) variable mein bachao. Reversal aur weaving ke zyada tar bugs yahi hain.
2. **`fast.next` pe null check bhoolna.** `fast.next.next` likhne se pehle `fast != null && fast.next != null` dono check honi chahiye, isi order mein. Odd aur even dono length pe test karo.
3. **Tail kaatna bhool jaana → output mein cycle.** Jab nodes ko nayi chains mein jodte ho (partition, odd-even, reorder, split, merge sort ke halves), purane nodes ke `next` abhi bhi purani jagah point kar rahe hote hain. Nayi list ke aakhri node pe `tail.next = null` explicitly karo, warna list khud mein ghoomegi. LeetCode pe ye "Found cycle in the ListNode" error ya TLE ki shakal mein dikhta hai.
4. **`dummy` return karna, `dummy.next` nahi.** Output ke aage ek extra 0.
5. **Traverse mein `head` ko hi move kar dena.** Loop ke baad `head` null hai aur list ka shuru gayab. Alag `cur` lo.
6. **Gap mein off-by-one.** End se n-th node delete karne ke liye pichhla node chahiye, toh gap n + 1. Har baar 2-3 node ki list pe gap haath se check karo, khaas kar jab n = length (head hi delete hona hai).
7. **Node identity vs value.** Intersection ya cycle mein `a == b` (same object) chahiye, `a.val == b.val` nahi: do alag nodes ki value same ho sakti hai. `HashSet<ListNode>` identity pe kaam karta hai kyunki `ListNode` `equals`/`hashCode` override nahi karta ([equals/hashCode](#/topic/java-03) wala chapter yaad karo).
8. **Bade input pe recursion.** Recursive reverse/merge sundar hai, lekin O(n) stack leta hai. Constraints 10^5 ke aas paas ho toh iterative likho.

::: interview
Linked list question shuru karte hi bolo: "Main pehle ek chhota diagram banata hoon aur edge cases dekh leta hoon: empty list, single node, aur kya head badal sakta hai." Code ke baad 2-3 node ki list pe pointers trace karke dikhao. Interviewer ko dikhta hai ki tum pointers ke saath careful ho, aur is round ka asli test yahi hai.
:::

::: tutorial reverse-linked-list
#### Problem (apne words mein)
Singly linked list ka head diya hai. Poori list ko ulta karo (nodes ke `next` pointers palat ke, values badal ke nahi) aur naya head return karo. List khaali bhi ho sakti hai.

Example: `1 -> 2 -> 3 -> 4 -> 5` → `5 -> 4 -> 3 -> 2 -> 1`. `[]` → `[]`.

#### Brute force
Saari values ek `ArrayList` (ya stack) mein daalo, phir list pe dobara chalo aur values ulte order mein likh do.

```java
class Solution {
    public ListNode reverseList(ListNode head) {
        List<Integer> vals = new ArrayList<>();
        for (ListNode cur = head; cur != null; cur = cur.next) vals.add(cur.val);
        ListNode cur = head;
        for (int i = vals.size() - 1; i >= 0; i--) {   // write the values back in reverse
            cur.val = vals.get(i);
            cur = cur.next;
        }
        return head;
    }
}
```

Time O(n), space O(n). Answer sahi hai, lekin do problem hain: extra O(n) memory, aur ye nodes ko nahi, sirf values ko ulta karta hai. Real life mein node ke andar ek int nahi, bada object ho sakta hai, aur kisi aur ke paas kisi node ka reference ho sakta hai. Interviewer ise accept nahi karega; woh pointer reversal dekhna chahta hai.

#### Optimal intuition
Pattern: **iterative 3-pointer reversal**. List pe ek baar chalo aur har node ka teer ulta karo. `cur.next = prev` karte hi aage ka rasta kho jaata, isliye pehle use `next` mein bachao. Har step: save → flip → `prev` aage → `cur` aage. Invariant: `prev` se shuru list ab tak ke nodes ka ulta hai, `cur` se shuru list untouched hai. `cur` null ho jaaye toh `prev` naya head hai.

Recursive version contract pe khada hai: `reverseList(head)` = "ulti list ka head". `head.next` se aage wali list pe bharosa karo, phir `head.next` (jo ab ulti list ka tail hai) ko wapas `head` pe point karwao aur `head.next = null` karo.

#### Dry run
Iterative version ka step-by-step table upar "Reverse" section mein `1 -> 2 -> 3` pe hai. Yahan recursive version `1 -> 2 -> 3 -> 4` pe. Winding: `reverseList(1) → reverseList(2) → reverseList(3) → reverseList(4)`; `4.next == null`, base case, 4 return. Unwinding:

| Frame (head) | `newHead` mila | `head.next.next = head` | `head.next = null` | List abhi (newHead se) |
|---|---|---|---|---|
| 4 | – (base case) | – | – | 4 -> null |
| 3 | 4 | 4 -> 3 | 3 -> null | 4 -> 3 -> null |
| 2 | 4 | 3 -> 2 | 2 -> null | 4 -> 3 -> 2 -> null |
| 1 | 4 | 2 -> 1 | 1 -> null | 4 -> 3 -> 2 -> 1 -> null |

Har frame wahi `newHead` (4) upar pass karta hai, aur sirf apne node ka fix-up karta hai.

#### Java code
Iterative (default answer):

```java
class Solution {
    public ListNode reverseList(ListNode head) {
        ListNode prev = null, cur = head;
        while (cur != null) {
            ListNode next = cur.next;   // 1. save the rest of the list
            cur.next = prev;            // 2. flip the arrow
            prev = cur;                 // 3. reversed part now starts at cur
            cur = next;                 // 4. move on
        }
        return prev;                    // cur is null here; prev is the new head
    }
}
```

Recursive:

```java
class Solution {
    // Contract: reverses the list starting at head and returns the new head.
    public ListNode reverseList(ListNode head) {
        if (head == null || head.next == null) return head;   // 0 or 1 node: already reversed
        ListNode newHead = reverseList(head.next);            // trust: everything after head is reversed
        head.next.next = head;                                // old second node (now the tail) points back
        head.next = null;                                     // head becomes the new tail
        return newHead;
    }
}
```

#### Complexity
Iterative: Time O(n) — har node ek baar. Space O(1) — teen pointers. Recursive: Time O(n), Space O(n) — n frames ka call stack.

#### Common mistakes
- `cur.next = prev` pehle aur `next = cur.next` baad mein likhna: `next` mein `prev` aa jaata hai aur aage ki list kho jaati hai.
- `return cur;` likhna: loop ke baad `cur` null hai. Naya head `prev` hai.
- Recursive version mein `head.next = null` bhoolna: purane pehle aur doosre node ke beech `1 <-> 2` cycle reh jaati hai.
- Recursive base case mein sirf `head.next == null` check karna: khaali list pe `head.next` NPE dega. `head == null || head.next == null` dono chahiye.
:::

::: tutorial middle-of-the-linked-list
#### Problem (apne words mein)
Ek non-empty singly linked list ka middle node return karo. Length even ho toh do middle hote hain; unmein se doosra (right wala) return karna hai.

Example: `1 -> 2 -> 3 -> 4 -> 5` → node 3 (`3 -> 4 -> 5`). `1 -> 2 -> 3 -> 4 -> 5 -> 6` → node 4 (`4 -> 5 -> 6`).

#### Brute force
Do pass: pehle length `n` gino, phir head se `n / 2` steps chalo. n = 5 pe 2 steps → node 3; n = 6 pe 3 steps → node 4 (second middle, sahi). Ya saare nodes ek ArrayList mein daal ke `list.get(n / 2)`.

Time O(n), space O(1) (counting wala) ya O(n) (ArrayList wala). Bura nahi hai, lekin interviewer poochega "ek hi pass mein?". Aur yahi trick aage cycle detection aur list kaatne mein chahiye.

#### Optimal intuition
Pattern: **slow & fast pointers**. Dono head se shuru. `slow` 1 step, `fast` 2 step. Jab tak `fast` aur `fast.next` dono non-null hain, chalte raho. Jab `fast` end pe (ya end ke bahar) pahunchta hai, `slow` ne exactly aadhi doori tay ki hai.

Kaunsa middle? `while (fast != null && fast.next != null)` even length pe second middle deta hai, jo yahan chahiye. (First middle chahiye hota toh `fast.next != null && fast.next.next != null`.)

#### Dry run
Odd: `1 -> 2 -> 3 -> 4 -> 5`

| Step | slow | fast | `fast != null && fast.next != null` |
|---|---|---|---|
| 0 | 1 | 1 | true |
| 1 | 2 | 3 | true |
| 2 | 3 | 5 | `fast.next` null → false, stop |

Return 3.

Even: `1 -> 2 -> 3 -> 4 -> 5 -> 6`

| Step | slow | fast | `fast != null && fast.next != null` |
|---|---|---|---|
| 0 | 1 | 1 | true |
| 1 | 2 | 3 | true |
| 2 | 3 | 5 | true |
| 3 | 4 | null | `fast` null → false, stop |

Return 4 (second middle).

#### Java code
```java
class Solution {
    public ListNode middleNode(ListNode head) {
        ListNode slow = head, fast = head;
        while (fast != null && fast.next != null) {
            slow = slow.next;          // 1 step
            fast = fast.next.next;     // 2 steps
        }
        return slow;                   // second middle for even length
    }
}
```

#### Complexity
Time: O(n) — fast list ek baar paar karta hai (~n/2 iterations). Space: O(1).

#### Common mistakes
- Condition mein sirf `fast.next != null` likhna: even length pe `fast` null ho jaata hai aur agli check pe `fast.next` NPE deta hai.
- Ulta order `fast.next != null && fast != null`: wahi NPE.
- First middle wali condition use karna: yahan second middle chahiye, toh even length pe wrong answer. 4 node ki list pe test karo.
:::

::: tutorial linked-list-cycle
#### Problem (apne words mein)
Linked list ka head diya hai. Batao list mein cycle hai ya nahi, yaani koi aisa node hai jahan se `next` follow karte rahoge toh kabhi null nahi milega. (LeetCode ka `pos` sirf test banane ke liye hai; function ko nahi milta.)

Example: `3 -> 2 -> 0 -> -4 -> (wapas 2)` → true. `1 -> 2 -> null` → false.

#### Brute force
Visited nodes ka `HashSet<ListNode>`. Har node pe: set mein pehle se hai toh cycle; nahi toh add karo aur aage badho. Null tak pahunch gaye toh cycle nahi.

```java
class Solution {
    public boolean hasCycle(ListNode head) {
        Set<ListNode> seen = new HashSet<>();
        for (ListNode cur = head; cur != null; cur = cur.next) {
            if (!seen.add(cur)) return true;      // add() returns false if the node is already there
        }
        return false;
    }
}
```

Time O(n), space O(n). Set node **identity** pe kaam karta hai (`ListNode` `equals`/`hashCode` override nahi karta), jo yahan bilkul sahi hai. Follow-up hamesha aata hai: "O(1) memory mein?"

#### Optimal intuition
Pattern: **Floyd cycle detection** (tortoise & hare). Slow 1 step, fast 2 step. Cycle nahi hai toh fast null tak pahunch jaata hai: false. Cycle hai toh dono cycle mein ghoomte rehte hain; fast har step pe slow ke 1 step aur kareeb aata hai (gap 1-1 ghatta hai), toh woh slow ko skip nahi kar sakta, aur kabhi na kabhi dono same node pe honge. Check identity se: `slow == fast`.

#### Dry run
`3 -> 2 -> 0 -> -4 -> (2)` (−4 wapas 2 ko point karta hai):

| Step | slow | fast | slow == fast? |
|---|---|---|---|
| 0 | 3 | 3 | (check nahi, abhi chale hi nahi) |
| 1 | 2 | 0 | no |
| 2 | 0 | 2 (0 → −4 → 2) | no |
| 3 | −4 | −4 (2 → 0 → −4) | **yes** → true |

`1 -> 2 -> null`: step 1 ke baad slow = 2, fast = null. Loop condition fail → false.

#### Java code
```java
class Solution {
    public boolean hasCycle(ListNode head) {
        ListNode slow = head, fast = head;
        while (fast != null && fast.next != null) {
            slow = slow.next;
            fast = fast.next.next;
            if (slow == fast) return true;      // same node object, not just the same value
        }
        return false;                           // fast fell off the end: no cycle
    }
}
```

#### Complexity
Time: O(n) — cycle nahi toh fast ~n/2 iterations mein bahar; cycle hai toh slow cycle mein ghusne ke baad cycle length se kam steps mein pakda jaata hai. Space: O(1).

#### Common mistakes
- Dono head pe hain aur loop ke **shuru** mein `slow == fast` check kiya: pehli hi iteration mein true, har list "cyclic". Pehle move, phir compare.
- `slow.val == fast.val` compare karna: duplicate values wali bina cycle ki list pe galat true.
- `fast.next.next` se pehle `fast.next` ka null check bhoolna.
- Debugging ke liye cycle wali list ko `cur != null` loop se print karna: infinite loop.
:::

::: tutorial merge-two-sorted-lists
#### Problem (apne words mein)
Do sorted (non-decreasing) linked lists ke heads diye hain. Inhe ek sorted list mein jodo, naye nodes banaye bina, sirf existing nodes ko aapas mein link karke. Merged list ka head return karo. Koi bhi list khaali ho sakti hai.

Example: `1 -> 2 -> 4` aur `1 -> 3 -> 4` → `1 -> 1 -> 2 -> 3 -> 4 -> 4`. `[]` aur `[0]` → `[0]`.

#### Brute force
Dono lists ki values ek ArrayList mein daalo, sort karo, aur nayi list bana do. Time O((m + n) log(m + n)), space O(m + n). Lists pehle se sorted hain, us information ka koi use nahi hua, aur naye nodes bhi ban gaye.

#### Optimal intuition
Pattern: **dummy head merge** (merge sort ka merge step). Dono lists ke current heads mein jo chhota hai, use `tail` ke aage lagao aur us list mein ek aage badho. Result ka pehla node kaunsa hoga, ye pehle se pata nahi, isliye **dummy**: `tail` shuru mein dummy pe hai, toh pehla node bhi baaki nodes ki tarah `tail.next = ...` se judta hai, koi special case nahi.

Jab ek list khatam ho, doosri ka bacha hua hissa already sorted aur linked hai: `tail.next = rest`, ek assignment, koi loop nahi.

#### Dry run
`list1 = 1 -> 2 -> 4`, `list2 = 1 -> 3 -> 4`. (Tie pe `<=` ki wajah se list1 ka node pehle.)

| Step | list1 at | list2 at | Picked | Result (dummy ke baad) |
|---|---|---|---|---|
| 1 | 1 | 1 | list1 ka 1 (tie → list1) | 1 |
| 2 | 2 | 1 | list2 ka 1 | 1 -> 1 |
| 3 | 2 | 3 | list1 ka 2 | 1 -> 1 -> 2 |
| 4 | 4 | 3 | list2 ka 3 | 1 -> 1 -> 2 -> 3 |
| 5 | 4 | 4 | list1 ka 4 | 1 -> 1 -> 2 -> 3 -> 4 |
| 6 | null | 4 | loop khatam, `tail.next = list2` | 1 -> 1 -> 2 -> 3 -> 4 -> 4 |

Return `dummy.next`.

#### Java code
Iterative:

```java
class Solution {
    public ListNode mergeTwoLists(ListNode list1, ListNode list2) {
        ListNode dummy = new ListNode(0), tail = dummy;
        while (list1 != null && list2 != null) {
            if (list1.val <= list2.val) {        // <= keeps equal values in a stable order
                tail.next = list1;
                list1 = list1.next;
            } else {
                tail.next = list2;
                list2 = list2.next;
            }
            tail = tail.next;
        }
        tail.next = (list1 != null) ? list1 : list2;   // attach the leftover part in one step
        return dummy.next;
    }
}
```

Recursive (contract: "do sorted lists ka merged head return karo"):

```java
class Solution {
    public ListNode mergeTwoLists(ListNode list1, ListNode list2) {
        if (list1 == null) return list2;
        if (list2 == null) return list1;
        if (list1.val <= list2.val) {
            list1.next = mergeTwoLists(list1.next, list2);   // smaller head goes first, trust the rest
            return list1;
        }
        list2.next = mergeTwoLists(list1, list2.next);
        return list2;
    }
}
```

#### Complexity
Time: O(m + n) — har step pe ek node judta hai. Space: O(1) iterative (sirf dummy); recursive O(m + n) stack.

#### Common mistakes
- `return dummy;` likhna: output `0 -> 1 -> 1 -> ...` ban jaata hai.
- `tail = tail.next` bhoolna: har naya node dummy ke theek baad overwrite hota rehta hai, end mein sirf ek-do node bachte hain.
- Bacha hua hissa jodna bhool jaana (ya use node-by-node loop se jodna, jo bekaar code hai).
- Dono lists khaali hone ka case alag se handle karna: dummy wale code mein woh apne aap handle hai (`dummy.next` null return hota hai).
:::

::: tutorial remove-nth-node-from-end-of-list
#### Problem (apne words mein)
Linked list aur ek number `n` diya hai. End se n-th node hata do aur head return karo. `n` hamesha valid hai (1 ≤ n ≤ length). Follow-up: ek hi pass mein.

Example: `1 -> 2 -> 3 -> 4 -> 5`, n = 2 → `1 -> 2 -> 3 -> 5`. `[1]`, n = 1 → `[]`.

#### Brute force
Do pass. Pehle length L gino. End se n-th = shuru se (L − n + 1)-th node. Use hataane ke liye usse pichhla, yaani (L − n)-th node chahiye: dummy se L − n steps chalo, phir `prev.next = prev.next.next`. Time O(L), space O(1). Ye actually achha solution hai; sirf "one pass" wala follow-up miss hota hai.

#### Optimal intuition
Pattern: **gap of n between two pointers**. Length jaane bina "end se n-th" tak pahunchne ke liye do pointers ke beech fixed gap rakho. Hamein target se **pichhla** node chahiye (delete ke liye), aur head khud bhi delete ho sakta hai (n = L). Isliye:

- Dono pointers **dummy** pe shuru.
- `fast` ko **n + 1** steps aage bhejo.
- Dono ko saath chalao jab tak `fast` null na ho.
- Ab `slow` aur `fast` (null) ke beech exactly n nodes hain, toh `slow.next` end se n-th node hai aur `slow` uska pichhla. `slow.next = slow.next.next`.

#### Dry run
`1 -> 2 -> 3 -> 4 -> 5`, n = 2. Dummy = D.

| Phase | slow | fast | Note |
|---|---|---|---|
| Start | D | D | |
| fast +1 | D | 1 | |
| fast +2 | D | 2 | |
| fast +3 (= n + 1) | D | 3 | gap ready |
| together | 1 | 4 | |
| together | 2 | 5 | |
| together | 3 | null | stop |

`slow = 3`, aur `slow.next = 4` (end se 2nd). `3.next = 5` → `1 -> 2 -> 3 -> 5`.

Edge: `1 -> 2`, n = 2. fast: D → 1 → 2 → null (3 steps). Loop chalta hi nahi, slow = D. `D.next = D.next.next` = node 2 → head delete ho gaya, aur `dummy.next` = 2. Dummy na hota toh ye case alag `if` maangta.

#### Java code
```java
class Solution {
    public ListNode removeNthFromEnd(ListNode head, int n) {
        ListNode dummy = new ListNode(0, head);
        ListNode slow = dummy, fast = dummy;
        for (int i = 0; i <= n; i++) fast = fast.next;   // n + 1 steps, so slow stops just BEFORE the target
        while (fast != null) {
            slow = slow.next;
            fast = fast.next;
        }
        slow.next = slow.next.next;                       // unlink the n-th node from the end
        return dummy.next;
    }
}
```

#### Complexity
Time: O(L) — ek pass. Space: O(1).

#### Common mistakes
- Gap n rakhna (n + 1 nahi): `slow` target pe hi ruk jaata hai, aur singly list mein node khud ko delete nahi kar sakta.
- Dummy ke bina `head` se shuru karna: n = L (head hi hatana hai) wala case alag `if` maangta hai, aur log use bhool jaate hain.
- `return head;` likhna: head hi delete hua ho toh purana head return ho jaayega. `dummy.next` return karo.
:::

::: tutorial reorder-list
#### Problem (apne words mein)
List `L0 -> L1 -> ... -> Ln` ko in place aise rearrange karo: `L0 -> Ln -> L1 -> Ln-1 -> L2 -> ...`, yaani ek aage se, ek peeche se, baari baari. Values nahi badalni, sirf nodes rewire karne hain. Function kuch return nahi karta (void).

Example: `1 -> 2 -> 3 -> 4` → `1 -> 4 -> 2 -> 3`. `1 -> 2 -> 3 -> 4 -> 5` → `1 -> 5 -> 2 -> 4 -> 3`.

#### Brute force
Saare nodes ek `ArrayList<ListNode>` mein daalo. Ab random access hai: `i = 0`, `j = n − 1` se two pointers chalao: `nodes[i].next = nodes[j]`, `nodes[j].next = nodes[i + 1]`, `i++`, `j--`. End mein jahan dono mile, us node ka `next = null`. Time O(n), space O(n). Kaam karta hai, lekin follow-up: O(1) extra space.

#### Optimal intuition
Pattern: **middle + reverse + merge**. Output ka "peeche wala" hissa (Ln, Ln−1, ...) original ka second half hai, **ulta**. Singly list mein peeche nahi chal sakte, toh second half ko ulta kar do. Teen step:

1. **Split**: slow/fast ka first-middle version (`fast.next != null && fast.next.next != null`). `slow` pehle half ka aakhri node hai, aur `slow.next` se second half shuru. Pehla half ya toh barabar hai ya ek node lamba.
2. **Reverse**: `second = reverse(slow.next)`, aur `slow.next = null` se pehla half kaato.
3. **Weave**: `first` aur `second` ko saath chalao: first ka ek node, phir second ka ek node. Dono ke `next` pehle bachao, phir jodo.

#### Dry run
`1 -> 2 -> 3 -> 4 -> 5`

**Split**: (slow, fast): (1, 1) → (2, 3) → (3, 5); `fast.next` null, stop. `slow = 3`. Pehla half `1 -> 2 -> 3`, second `4 -> 5`.

**Reverse**: second = `5 -> 4`, aur `3.next = null`.

**Weave**:

| Step | first | second | n1 (first.next) | n2 (second.next) | Links set | List ab tak (head se) |
|---|---|---|---|---|---|---|
| 1 | 1 | 5 | 2 | 4 | 1 -> 5, 5 -> 2 | 1 -> 5 -> 2 -> 3 |
| 2 | 2 | 4 | 3 | null | 2 -> 4, 4 -> 3 | 1 -> 5 -> 2 -> 4 -> 3 |
| 3 | 3 | null | – | – | loop khatam | |

`3.next` already null hai (split mein kaata tha). Result `1 -> 5 -> 2 -> 4 -> 3`.

#### Java code
```java
class Solution {
    public void reorderList(ListNode head) {
        if (head == null || head.next == null) return;
        // 1. first middle: slow ends at the last node of the first half
        ListNode slow = head, fast = head;
        while (fast.next != null && fast.next.next != null) {
            slow = slow.next;
            fast = fast.next.next;
        }
        // 2. cut, then reverse the second half
        ListNode second = reverse(slow.next);
        slow.next = null;
        // 3. weave: one node from the front half, one from the reversed back half
        ListNode first = head;
        while (second != null) {
            ListNode n1 = first.next, n2 = second.next;
            first.next = second;
            second.next = n1;
            first = n1;
            second = n2;
        }
    }

    private ListNode reverse(ListNode head) {
        ListNode prev = null;
        while (head != null) {
            ListNode next = head.next;
            head.next = prev;
            prev = head;
            head = next;
        }
        return prev;
    }
}
```

#### Complexity
Time: O(n) — middle O(n), reverse O(n/2), weave O(n/2). Space: O(1).

#### Common mistakes
- Second half reverse karke `slow.next = null` bhoolna: pehle half ka aakhri node abhi bhi purane second half ke pehle node ko point karta hai (jo ab ulti list ka tail hai), toh output mein cycle.
- Weave mein `first.next = second` karne se pehle `first.next` ko `n1` mein na bachana: pehle half ka baaki hissa kho jaata hai.
- Loop condition `first != null` rakhna: odd length pe pehla half lamba hai, `second` null hone ke baad `second.next` pe NPE. `second != null` pe chalo.
- Naya head return karne ki koshish: return type void hai, aur head (L0) waise bhi nahi badalta.
:::

::: tutorial copy-list-with-random-pointer
#### Problem (apne words mein)
Ek linked list hai jiske har node mein `val`, `next`, aur ek extra `random` pointer hai jo list ke kisi bhi node ko ya null ko point kar sakta hai. Is list ki **deep copy** banao: bilkul naye n nodes, jinke `next` aur `random` sirf naye nodes ko point karein (copy ka koi pointer original list mein nahi jaana chahiye). Copy ka head return karo.

Example: `A(1) -> B(2) -> C(3)`, randoms A → C, B → A, C → null. Output: `A'(1) -> B'(2) -> C'(3)` jismein A' → C', B' → A', C' → null, aur A', B', C' naye objects hain.

#### Brute force
Naive: pehle sirf `next` wali copy banao. Phir har original node X ke liye gino ki X.random head se kitne steps pe hai (O(n)), aur copy mein head se utne steps chal ke X'.random set karo. Time O(n²), extra space O(1).

Behtar (aur interview ka pehla jawab): **HashMap<old, new>**, do pass. Pass 1 mein har node ki copy banao aur map mein daalo. Pass 2 mein `map(X).next = map(X.next)` aur `map(X).random = map(X.random)`. `map.get(null)` null deta hai, toh null pointers apne aap handle ho jaate hain. Time O(n), space O(n).

#### Optimal intuition
Pattern: **interleave copies** (O(1) extra space). HashMap ka kaam sirf ye batana tha ki "X ki copy kahan hai?". Wahi kaam list khud kar de: har copy ko uske original ke theek baad ghusa do.

1. **Weave**: `A -> A' -> B -> B' -> C -> C'`. Ab X ki copy = `X.next`.
2. **Random set**: har original X ke liye `X.next.random = (X.random == null) ? null : X.random.next`. (X.random ki copy uske theek baad baithi hai.)
3. **Unweave**: dono lists alag karo: `X.next = X'.next` (original wapas apne agle original pe), `X'.next = X'.next.next` (copy apne agle copy pe). Original list waisi hi ho jaati hai jaisi mili thi.

Teeno pass O(n), aur extra sirf kuch pointers.

#### Dry run
`A(1) -> B(2) -> C(3)`, randoms A → C, B → A, C → null.

| Phase | Kya hua | State |
|---|---|---|
| Start | | A -> B -> C |
| 1. Weave | har node ke baad uski copy | A -> A' -> B -> B' -> C -> C' |
| 2. X = A | A.random = C → A'.random = C.next | A'.random = C' |
| 2. X = B | B.random = A → B'.random = A.next | B'.random = A' |
| 2. X = C | C.random = null | C'.random = null |
| 3. X = A | A.next = A'.next (B); A'.next = B.next (B') | A -> B ..., A' -> B' ... |
| 3. X = B | B.next = C; B'.next = C' | |
| 3. X = C | C.next = null; C'.next = null | |
| Result | | Original A -> B -> C (bilkul pehle jaisa); copy A' -> B' -> C' |

#### Java code
HashMap version (pehle yahi bolo):

```java
class Solution {
    public Node copyRandomList(Node head) {
        Map<Node, Node> copy = new HashMap<>();
        for (Node cur = head; cur != null; cur = cur.next) copy.put(cur, new Node(cur.val));
        for (Node cur = head; cur != null; cur = cur.next) {
            copy.get(cur).next = copy.get(cur.next);        // get(null) returns null: fine
            copy.get(cur).random = copy.get(cur.random);
        }
        return copy.get(head);
    }
}
```

Interleaving version (O(1) extra space):

```java
class Solution {
    public Node copyRandomList(Node head) {
        if (head == null) return null;
        // 1. weave: A -> A' -> B -> B' -> ...
        for (Node cur = head; cur != null; cur = cur.next.next) {
            Node copy = new Node(cur.val);
            copy.next = cur.next;
            cur.next = copy;
        }
        // 2. the copy of X.random sits right after X.random
        for (Node cur = head; cur != null; cur = cur.next.next) {
            cur.next.random = (cur.random == null) ? null : cur.random.next;
        }
        // 3. unweave: restore the original list and pull out the copy
        Node newHead = head.next;
        for (Node cur = head; cur != null; cur = cur.next) {
            Node copy = cur.next;
            cur.next = copy.next;                                        // original skips its copy
            copy.next = (copy.next == null) ? null : copy.next.next;     // copy skips the next original
        }
        return newHead;
    }
}
```

#### Complexity
HashMap: Time O(n), Space O(n) map ke liye. Interleaving: Time O(n) (teen pass), Space O(1) extra (output ke nodes ke alaawa).

#### Common mistakes
- Shallow copy: `copy.random = cur.random` likhna, jo original list ke node ko point karta hai. Checker turant pakad leta hai.
- Ek hi pass mein `next` aur `random` dono set karne ki koshish: `random` kisi aage wale node ko point kar sakta hai jiski copy abhi bani hi nahi.
- Interleaving mein `cur.random.next` likhna bina `cur.random` ke null check ke.
- Unweave mein original list restore na karna: LeetCode original list ko bhi check karta hai, badli hui chhodi toh error aata hai.
:::

::: practice linked-list-cycle-ii
@hint
Pehle Floyd se meeting point nikaalo. Phir upar wala distance argument yaad karo: a = (k − 1)·c + (c − b). Meeting point se cycle start tak kitni doori hai?
@approach
Floyd, do phases. Phase 1: slow 1 step, fast 2 step; fast null tak pahunch gaya toh cycle nahi, `null` return. Milte hi phase 2: ek pointer head pe, doosra meeting point pe, dono **1-1 step**. Distance argument ki wajah se dono exactly `a` steps baad cycle start pe milte hain. Cycle head se hi shuru ho (a = 0) toh phase 2 turant head return karta hai.

HashSet wala version bhi chalta hai (pehla repeat node hi start hai), lekin O(n) space.

Time: O(n). Space: O(1).

```java
class Solution {
    public ListNode detectCycle(ListNode head) {
        ListNode slow = head, fast = head;
        while (fast != null && fast.next != null) {
            slow = slow.next;
            fast = fast.next.next;
            if (slow == fast) {                 // phase 1 done: both are inside the cycle
                ListNode p = head;
                while (p != slow) {             // phase 2: both walk exactly a steps
                    p = p.next;
                    slow = slow.next;
                }
                return p;                       // cycle start
            }
        }
        return null;
    }
}
```
:::

::: practice palindrome-linked-list
@hint
O(1) space mein: pehla half aage chalta hai, lekin doosra half peeche se chahiye. Kya doosre half ko ulta kar sakte ho?
@approach
Split + reverse + compare. Slow/fast (second-middle version) se `slow` nikaalo: odd length pe exact middle, even pe second half ka pehla node. `slow` se aage ki list reverse karo. Ab `head` aur reversed half ko saath chalao jab tak reversed half khatam na ho; koi bhi value mismatch toh false. Odd length ka middle node dono taraf aata hai (khud se compare), koi dikkat nahi. Achhi aadat: end mein second half ko dobara reverse karke list restore karo.

Aasaan alternative: values ArrayList mein daal ke two pointers, O(n) space.

Time: O(n). Space: O(1).

```java
class Solution {
    public boolean isPalindrome(ListNode head) {
        ListNode slow = head, fast = head;
        while (fast != null && fast.next != null) {
            slow = slow.next;
            fast = fast.next.next;
        }
        ListNode second = reverse(slow);              // second half, reversed
        boolean ok = true;
        for (ListNode p = head, q = second; q != null; p = p.next, q = q.next) {
            if (p.val != q.val) {
                ok = false;
                break;
            }
        }
        reverse(second);                              // put the input back the way it was
        return ok;
    }

    private ListNode reverse(ListNode head) {
        ListNode prev = null;
        while (head != null) {
            ListNode next = head.next;
            head.next = prev;
            prev = head;
            head = next;
        }
        return prev;
    }
}
```
:::

::: practice intersection-of-two-linked-lists
@hint
Lengths alag hain, isliye saath chalne pe pointers intersection pe ek saath nahi pahunchte. Kya dono pointers ko **barabar total doori** chalwa sakte ho?
@approach
Switch heads trick. Pointer `a` headA se, `b` headB se. `a` null ho jaaye toh headB pe jump karo; `b` null ho toh headA pe. Ab dono `lenA + lenB` doori chalte hain, toh intersection node pe ek saath pahunchte hain. Intersection nahi hai toh dono ek saath null pe pahunchte hain (`a == b == null`), loop ruk jaata hai aur null return hota hai. Comparison node identity se (`a != b`), value se nahi.

Alternative: dono lengths gino, lambi list ke pointer ko farak jitna aage bhejo, phir saath chalao.

Time: O(m + n). Space: O(1).

```java
class Solution {
    public ListNode getIntersectionNode(ListNode headA, ListNode headB) {
        ListNode a = headA, b = headB;
        while (a != b) {                              // identity, not value
            a = (a == null) ? headB : a.next;         // after A, walk B
            b = (b == null) ? headA : b.next;         // after B, walk A
        }
        return a;                                     // the meeting node, or null
    }
}
```
:::

::: practice add-two-numbers
@hint
Digits ulte order mein hain, yaani units digit pehle. School wala addition bhi isi order mein chalta hai: units se shuru, carry ke saath.
@approach
Dummy + tail se nayi list banao. Jab tak `l1` ya `l2` ya `carry` mein se kuch bhi bacha hai: `sum = carry + (l1 ka digit, ho toh) + (l2 ka digit, ho toh)`, naya node `sum % 10`, `carry = sum / 10`. Loop condition mein `carry != 0` daalne se aakhri carry (jaise 5 + 5 = 10) ka extra node apne aap ban jaata hai. Lists alag length ki ho sakti hain, isliye dono ka null check alag.

Time: O(max(m, n)). Space: O(1) extra (output list ke alaawa).

```java
class Solution {
    public ListNode addTwoNumbers(ListNode l1, ListNode l2) {
        ListNode dummy = new ListNode(0), tail = dummy;
        int carry = 0;
        while (l1 != null || l2 != null || carry != 0) {
            int sum = carry;
            if (l1 != null) { sum += l1.val; l1 = l1.next; }
            if (l2 != null) { sum += l2.val; l2 = l2.next; }
            tail.next = new ListNode(sum % 10);
            tail = tail.next;
            carry = sum / 10;
        }
        return dummy.next;
    }
}
```
:::

::: practice reverse-linked-list-ii
@hint
Positions `left` se `right` tak ka hissa ulta karna hai. `left` se pichhla node pakdo (left = 1 ho toh kya? dummy), phir us hisse ke nodes ko ek ek karke hisse ke shuru mein uthao.
@approach
Dummy + head insertion, ek pass. `before` = position left − 1 ka node (dummy se left − 1 steps). `tail = before.next`: ye node reversal ke baad hisse ka aakhri node banega, aur khud kabhi move nahi hota. Ab `right − left` baar: `tail` ke theek baad wala node (`move`) uthao aur `before` ke theek baad daal do. Har baar hissa ek node aur ulta ho jaata hai.

`1 2 3 4 5`, left 2, right 4: before = 1, tail = 2. 3 ko uthao → `1 3 2 4 5`. 4 ko uthao → `1 4 3 2 5`.

Time: O(n). Space: O(1).

```java
class Solution {
    public ListNode reverseBetween(ListNode head, int left, int right) {
        ListNode dummy = new ListNode(0, head);
        ListNode before = dummy;
        for (int i = 1; i < left; i++) before = before.next;   // node at position left - 1
        ListNode tail = before.next;                            // ends up as the last node of the reversed part
        for (int i = 0; i < right - left; i++) {
            ListNode move = tail.next;                          // take the node after tail...
            tail.next = move.next;
            move.next = before.next;                            // ...and put it right after before
            before.next = move;
        }
        return dummy.next;
    }
}
```
:::

::: practice sort-list
@hint
O(n log n) aur linked list: kaunsa sort random access ke bina kaam karta hai? Merge step tum Merge Two Sorted Lists mein likh hi chuke ho.
@approach
Linked list pe merge sort. Base: 0 ya 1 node, already sorted. First-middle version se `slow` (pehle half ka aakhri node) nikaalo, `right = slow.next`, aur `slow.next = null` se kaato. Dono halves recursively sort karo, phir merge. Arrays ki tarah temporary array nahi chahiye; merge sirf relinking hai.

Trap: second-middle version lo toh 2 node ki list pe `slow` doosre node pe rukta hai, right half khaali aur left half phir se 2 node: infinite recursion. Follow-up "O(1) space": bottom-up merge sort (size 1, 2, 4, ... ke chunks merge karo, bina recursion).

Time: O(n log n). Space: O(log n) stack.

```java
class Solution {
    public ListNode sortList(ListNode head) {
        if (head == null || head.next == null) return head;
        ListNode slow = head, fast = head;
        while (fast.next != null && fast.next.next != null) {   // first middle
            slow = slow.next;
            fast = fast.next.next;
        }
        ListNode right = slow.next;
        slow.next = null;                                        // cut into two halves
        return merge(sortList(head), sortList(right));
    }

    private ListNode merge(ListNode a, ListNode b) {
        ListNode dummy = new ListNode(0), tail = dummy;
        while (a != null && b != null) {
            if (a.val <= b.val) { tail.next = a; a = a.next; }
            else { tail.next = b; b = b.next; }
            tail = tail.next;
        }
        tail.next = (a != null) ? a : b;
        return dummy.next;
    }
}
```
:::

::: practice merge-k-sorted-lists
@hint
Do lists merge karna aata hai. k lists ko ek ek karke merge karoge toh shuru wali list ke nodes kitni baar chalenge? Merge sort ki tarah pairs mein karo, ya har list ka head ek min-heap mein rakho.
@approach
N = total nodes. Ek ek karke merge karna O(N·k) hai (ab tak ka result har merge mein phir se chalta hai).

Divide & conquer: `mergeRange(lo, hi)` = `lists[lo..hi]` ka merged result. `lo == hi` → wahi list; warna mid pe todo, dono halves ka result merge karo. log k levels, har level pe total N kaam → O(N log k), recursion depth O(log k).

Min-heap ([Heap](#/topic/dsa-14) topic ka preview): har list ka pehla node `PriorityQueue` mein (`val` pe compare). Har baar sabse chhota node nikaalo, tail pe lagao, aur uska `next` heap mein daalo. Heap mein kabhi k se zyada node nahi hote: O(N log k) time, O(k) space.

Khaali array (`lists.length == 0`) aur null lists ka dhyan rakho.

```java
class Solution {
    public ListNode mergeKLists(ListNode[] lists) {
        if (lists.length == 0) return null;
        return mergeRange(lists, 0, lists.length - 1);
    }

    // Contract: merged list of lists[lo..hi].
    private ListNode mergeRange(ListNode[] lists, int lo, int hi) {
        if (lo == hi) return lists[lo];
        int mid = lo + (hi - lo) / 2;
        return merge(mergeRange(lists, lo, mid), mergeRange(lists, mid + 1, hi));
    }

    private ListNode merge(ListNode a, ListNode b) {
        ListNode dummy = new ListNode(0), tail = dummy;
        while (a != null && b != null) {
            if (a.val <= b.val) { tail.next = a; a = a.next; }
            else { tail.next = b; b = b.next; }
            tail = tail.next;
        }
        tail.next = (a != null) ? a : b;
        return dummy.next;
    }
}
```

Heap version:

```java
class Solution {
    public ListNode mergeKLists(ListNode[] lists) {
        PriorityQueue<ListNode> pq = new PriorityQueue<>((x, y) -> Integer.compare(x.val, y.val));
        for (ListNode head : lists) if (head != null) pq.offer(head);
        ListNode dummy = new ListNode(0), tail = dummy;
        while (!pq.isEmpty()) {
            ListNode node = pq.poll();                   // smallest current head
            tail.next = node;
            tail = node;
            if (node.next != null) pq.offer(node.next);
        }
        return dummy.next;
    }
}
```
:::

::: practice reverse-nodes-in-k-group
@hint
Har group se pehle check karo ki k nodes bache hain ya nahi. Group reverse karte waqt `prev` ko null se nahi, **agle group ke pehle node** se shuru karo; reversed group ka tail apne aap aage jud jaayega.
@approach
Dummy + `groupPrev` (pichhle group ka aakhri node, shuru mein dummy). Loop: `groupPrev` se k steps chal ke `kth` dhoondho; null mila toh k se kam nodes bache hain, ruk jao (woh waise hi rehte hain). `groupNext = kth.next`. Ab group ko standard 3-pointer se reverse karo, lekin `prev = groupNext` se shuru karke aur `cur != groupNext` tak. Reverse ke baad group ka purana pehla node (`groupPrev.next`) ab group ka aakhri hai: `groupPrev.next = kth` (naya pehla), aur `groupPrev` = purana pehla node.

Time: O(n) — har node ek baar gina jaata hai aur ek baar reverse hota hai. Space: O(1). (Recursive version bhi chalta hai, lekin O(n/k) stack.)

```java
class Solution {
    public ListNode reverseKGroup(ListNode head, int k) {
        ListNode dummy = new ListNode(0, head);
        ListNode groupPrev = dummy;
        while (true) {
            ListNode kth = groupPrev;
            for (int i = 0; i < k && kth != null; i++) kth = kth.next;
            if (kth == null) break;                     // fewer than k nodes left: keep them as they are
            ListNode groupNext = kth.next;
            ListNode prev = groupNext, cur = groupPrev.next;
            while (cur != groupNext) {                  // reverse; the group's old head links to groupNext
                ListNode next = cur.next;
                cur.next = prev;
                prev = cur;
                cur = next;
            }
            ListNode oldFirst = groupPrev.next;         // now the last node of this group
            groupPrev.next = kth;
            groupPrev = oldFirst;
        }
        return dummy.next;
    }
}
```
:::

::: practice find-the-duplicate-number
@hint
Array mein n + 1 numbers hain, sab 1..n mein. Har index i ko ek node maano jiska `next` = `nums[i]`. Ye "list" kaisi dikhegi, aur duplicate value is graph mein kya banegi?
@approach
Floyd on index graph. Edge i → nums[i]. Index 0 pe koi edge nahi aata (values 1..n hain), toh 0 se chalna ek linked list ke head se chalne jaisa hai. n + 1 nodes aur har node ka ek outgoing edge, toh cycle pakki hai. Cycle ke start node pe do edges aate hain: ek bahar (tail) se, ek cycle ke andar se. Matlab do alag indices ka value same hai, yaani **cycle ka start = duplicate number**.

Bilkul Linked List Cycle II: phase 1 (`slow = nums[slow]`, `fast = nums[nums[fast]]`) jab tak mil na jaayein; phase 2 mein ek pointer 0 se aur doosra meeting point se, 1-1 step; jahan milein wahi answer. Array modify nahi hota aur extra space O(1): dono constraints poore.

Time: O(n). Space: O(1).

```java
class Solution {
    public int findDuplicate(int[] nums) {
        int slow = 0, fast = 0;                 // index 0 is the "head": nothing points to it
        do {
            slow = nums[slow];
            fast = nums[nums[fast]];
        } while (slow != fast);
        int p = 0;
        while (p != slow) {                     // phase 2: meet at the cycle start
            p = nums[p];
            slow = nums[slow];
        }
        return p;
    }
}
```
:::

::: practice odd-even-linked-list
@hint
Do chains banao: odd positions wali aur even positions wali (positions, values nahi). End mein odd chain ke tail ko even chain ke head se jodo.
@approach
`odd = head`, `even = head.next`, aur `evenHead = even` yaad rakho. Jab tak `even` aur `even.next` dono hain: `odd.next = even.next; odd = odd.next; even.next = odd.next; even = even.next;`. Loop ke baad `odd.next = evenHead`. Even chain apne aap null pe khatam hoti hai (aakhri `even.next = odd.next` ne null diya, ya `even` khud null hai), toh cycle ka darr nahi.

Time: O(n). Space: O(1).

```java
class Solution {
    public ListNode oddEvenList(ListNode head) {
        if (head == null) return null;
        ListNode odd = head, even = head.next, evenHead = even;
        while (even != null && even.next != null) {
            odd.next = even.next;       // next odd node
            odd = odd.next;
            even.next = odd.next;       // next even node
            even = even.next;
        }
        odd.next = evenHead;            // odds first, then evens
        return head;
    }
}
```
:::

::: practice rotate-list
@hint
k list ki length se bahut bada ho sakta hai. Right rotate by k ka matlab: aakhri k nodes aage aa jaate hain. Naya tail kaunsa node hai?
@approach
Ek pass mein length n aur tail nikaalo. `k %= n`; k == 0 toh list waisi hi. Tail ko head se jod ke ring banao. Naya tail = shuru se (n − k)-th node, naya head = uska next. Naye tail ka `next = null` karke ring kaato.

`1 2 3 4 5`, k = 2: n = 5, naya tail = 3rd node (3), naya head = 4 → `4 5 1 2 3`.

Time: O(n). Space: O(1). k baar ek-ek rotate simulate mat karna: k 2 × 10^9 tak hai, TLE.

```java
class Solution {
    public ListNode rotateRight(ListNode head, int k) {
        if (head == null || head.next == null) return head;
        int n = 1;
        ListNode tail = head;
        while (tail.next != null) {
            tail = tail.next;
            n++;
        }
        k %= n;
        if (k == 0) return head;
        tail.next = head;                                   // make a ring
        ListNode newTail = head;
        for (int i = 1; i < n - k; i++) newTail = newTail.next;   // (n - k)-th node
        ListNode newHead = newTail.next;
        newTail.next = null;                                // cut the ring
        return newHead;
    }
}
```
:::

::: practice remove-linked-list-elements
@hint
Head khud bhi delete ho sakta hai, shayad lagataar kai baar (`7 7 7 2`). Dummy lo, aur hamesha ek node peeche khade raho.
@approach
Dummy + `cur` (shuru mein dummy). Jab tak `cur.next` hai: `cur.next.val == val` toh `cur.next = cur.next.next` (delete, aur `cur` wahi rakho kyunki naya `cur.next` bhi match kar sakta hai); warna `cur = cur.next`. Return `dummy.next`.

Time: O(n). Space: O(1).

```java
class Solution {
    public ListNode removeElements(ListNode head, int val) {
        ListNode dummy = new ListNode(0, head), cur = dummy;
        while (cur.next != null) {
            if (cur.next.val == val) cur.next = cur.next.next;   // delete; check the new next again
            else cur = cur.next;
        }
        return dummy.next;
    }
}
```
:::

::: practice remove-duplicates-from-sorted-list
@hint
List sorted hai, toh duplicates hamesha padosi hain. Har node ko uske next se compare karo.
@approach
Head kabhi delete nahi hota (har value ka pehla occurrence rehta hai), toh dummy ki zaroorat nahi. `cur = head`; jab tak `cur` aur `cur.next` hain: same value toh `cur.next = cur.next.next` (`cur` wahi rakho, teesra duplicate bhi ho sakta hai), warna `cur = cur.next`.

Time: O(n). Space: O(1).

```java
class Solution {
    public ListNode deleteDuplicates(ListNode head) {
        ListNode cur = head;
        while (cur != null && cur.next != null) {
            if (cur.next.val == cur.val) cur.next = cur.next.next;   // skip the duplicate, stay here
            else cur = cur.next;
        }
        return head;
    }
}
```
:::

::: practice remove-duplicates-from-sorted-list-ii
@hint
Ab duplicate value ka **har** node jaana hai, pehla bhi. Toh head bhi ja sakta hai (dummy). Run se pehle wala node pakad ke rakho aur poora run ek saath skip karo.
@approach
Dummy + `prev` (aakhri node jo pakka rahega). Loop: `cur = prev.next`. Agar `cur.next` same value ka hai, toh ye value duplicate hai: `cur` ko tab tak aage badhao jab tak value same hai, phir `prev.next = cur` (poora run gayab; `prev` wahi rehta hai, kyunki naya `prev.next` bhi kisi duplicate run ka start ho sakta hai). Warna `cur` unique hai: `prev = cur`.

`1 2 3 3 4 4 5` → `1 2 5`. `1 1 1 2 3` → `2 3` (head gaya, dummy ne bachaya).

Time: O(n). Space: O(1).

```java
class Solution {
    public ListNode deleteDuplicates(ListNode head) {
        ListNode dummy = new ListNode(0, head), prev = dummy;
        while (prev.next != null) {
            ListNode cur = prev.next;
            if (cur.next != null && cur.next.val == cur.val) {
                int dup = cur.val;
                while (cur != null && cur.val == dup) cur = cur.next;   // skip the whole run
                prev.next = cur;
            } else {
                prev = cur;                                             // cur is unique: keep it
            }
        }
        return dummy.next;
    }
}
```
:::

::: practice delete-node-in-a-linked-list
@hint
Tumhe head nahi mila, sirf woh node jo hatana hai (aur woh tail nahi hai). Pichhla node milega hi nahi. Toh kya ye node **kisi aur ka roop** le sakta hai?
@approach
Is node ko delete nahi kar sakte (pichhle node ka `next` badalna padta), lekin iske **agle node** ko kar sakte ho. Agle node ki value apne mein copy karo, phir agle node ko skip karo: `node.val = node.next.val; node.next = node.next.next;`. Ab list mein woh value dikhti hi nahi jo hatani thi.

Isiliye question guarantee deta hai ki node tail nahi hai: tail ka koi agla node nahi jiski value le sake. Interview mein ye discussion bhi aata hai ki ye "asli" delete nahi hai: node object wahi hai, bas uski value badli; agar kisi ke paas agle node ka reference tha, toh woh node ab list se bahar hai.

Time: O(1). Space: O(1).

```java
class Solution {
    public void deleteNode(ListNode node) {
        node.val = node.next.val;          // become the next node...
        node.next = node.next.next;        // ...and drop it
    }
}
```
:::

::: practice swap-nodes-in-pairs
@hint
Har pair (a, b) ke liye teen links badalne hain: pair se pichhle node ka, a ka, aur b ka. Pehla pair head ko badal deta hai, toh dummy.
@approach
Dummy + `prev` (pair se pichhla node). Jab tak `prev.next` aur `prev.next.next` hain: `a = prev.next`, `b = a.next`. Rewire: `a.next = b.next` (a agle pair se judta hai), `b.next = a`, `prev.next = b`. Phir `prev = a` (a ab is pair ka doosra node hai). Values swap karna allowed nahi, nodes hi swap karne hain.

Recursive version bhi chhota hai: `next = b.next; b.next = a; a.next = swapPairs(next); return b;` (O(n) stack).

Time: O(n). Space: O(1).

```java
class Solution {
    public ListNode swapPairs(ListNode head) {
        ListNode dummy = new ListNode(0, head), prev = dummy;
        while (prev.next != null && prev.next.next != null) {
            ListNode a = prev.next, b = a.next;
            a.next = b.next;        // a links to the next pair
            b.next = a;             // b comes before a
            prev.next = b;          // the previous part links to b
            prev = a;               // a is now the second node of this pair
        }
        return dummy.next;
    }
}
```
:::

::: practice partition-list
@hint
Do chains banao: `< x` wale aur `>= x` wale, dono apne original order mein. End mein jodo. Ek line bhoole toh output mein cycle aayegi.
@approach
Do dummies (`lessDummy`, `geDummy`) aur dono ke tail pointers. List pe chalo, har node ko uski chain ke tail pe lagao. End mein `ge.next = null` (**zaroori**: `>= x` chain ka aakhri node abhi bhi original list ke kisi node ko point kar sakta hai), phir `less.next = geDummy.next`. Return `lessDummy.next`. Dono groups mein relative order bacha rehta hai kyunki nodes original order mein hi lagaaye.

Time: O(n). Space: O(1).

```java
class Solution {
    public ListNode partition(ListNode head, int x) {
        ListNode lessDummy = new ListNode(0), geDummy = new ListNode(0);
        ListNode less = lessDummy, ge = geDummy;
        for (ListNode cur = head; cur != null; cur = cur.next) {
            if (cur.val < x) { less.next = cur; less = cur; }
            else { ge.next = cur; ge = cur; }
        }
        ge.next = null;                 // cut: the last >= node may still point into the old list
        less.next = geDummy.next;
        return lessDummy.next;
    }
}
```
:::

::: practice convert-binary-number-in-a-linked-list-to-integer
@hint
Most significant bit pehle aata hai. Bit by bit padhte hue number kaise banaoge, length jaane bina?
@approach
Decimal string ko number banane jaisa: wahan `num = num * 10 + digit`, yahan `num = num * 2 + bit`, ya bit operations mein `num = (num << 1) | bit`. Ek pass, length jaanne ki zaroorat nahi. Max 30 nodes hain, toh `int` mein fit.

Time: O(n). Space: O(1).

```java
class Solution {
    public int getDecimalValue(ListNode head) {
        int num = 0;
        for (ListNode cur = head; cur != null; cur = cur.next) num = (num << 1) | cur.val;   // shift left, add bit
        return num;
    }
}
```
:::

::: practice design-linked-list
@hint
Apni node class banao, aur ek dummy head + `size` rakho. Har operation "index se pichhle node tak chalo" pe aa jaata hai.
@approach
Dummy head + size. `get(i)`: invalid index (`i < 0 || i >= size`) → −1, warna `dummy.next` se i steps. `addAtIndex(i, val)`: `i > size` ho toh kuch mat karo; warna dummy se i steps chal ke `prev` (index i se pichhla node) lo aur uske baad insert karo. `addAtHead` = `addAtIndex(0, ...)`, `addAtTail` = `addAtIndex(size, ...)`. `deleteAtIndex(i)`: valid ho toh `prev` tak chal ke `prev.next = prev.next.next`. Har insert/delete pe size update.

Dummy ki wajah se index 0 ka koi special case nahi. Follow-ups: tail pointer rakho toh `addAtTail` O(1); doubly linked + paas wale end se chalo toh `get` ~n/2.

Time: O(i) per operation (head pe O(1)). Space: O(n).

```java
class MyLinkedList {
    private static class Cell {
        int val;
        Cell next;
        Cell(int val) { this.val = val; }
    }

    private final Cell dummy = new Cell(0);   // dummy.next is index 0
    private int size = 0;

    public MyLinkedList() {}

    public int get(int index) {
        if (index < 0 || index >= size) return -1;
        Cell cur = dummy.next;
        for (int i = 0; i < index; i++) cur = cur.next;
        return cur.val;
    }

    public void addAtHead(int val) { addAtIndex(0, val); }

    public void addAtTail(int val) { addAtIndex(size, val); }

    public void addAtIndex(int index, int val) {
        if (index < 0 || index > size) return;
        Cell prev = dummy;
        for (int i = 0; i < index; i++) prev = prev.next;   // node just before position index
        Cell node = new Cell(val);
        node.next = prev.next;
        prev.next = node;
        size++;
    }

    public void deleteAtIndex(int index) {
        if (index < 0 || index >= size) return;
        Cell prev = dummy;
        for (int i = 0; i < index; i++) prev = prev.next;
        prev.next = prev.next.next;
        size--;
    }
}
```
:::

::: practice add-two-numbers-ii
@hint
Ab most significant digit pehle hai, lekin addition units digit se shuru hota hai. Digits ko ulte order mein kaise padhoge, input lists reverse kiye bina? (Follow-up input modify karne se mana karta hai.)
@approach
Do stacks: dono lists ke digits push karo, top pe units digit aayega. Ab Add Two Numbers jaisa: dono stacks aur carry khatam hone tak `sum = carry + pop + pop`. Result bhi units se ban raha hai, toh naya node list ke **aage** lagao: `head = new ListNode(sum % 10, head)`. Isse result ko alag se reverse nahi karna padta.

Input modify karna allowed ho: dono lists reverse karo, Add Two Numbers chalao, result reverse karo. O(1) extra space.

Time: O(m + n). Space: O(m + n) stacks.

```java
class Solution {
    public ListNode addTwoNumbers(ListNode l1, ListNode l2) {
        Deque<Integer> s1 = new ArrayDeque<>(), s2 = new ArrayDeque<>();
        for (ListNode c = l1; c != null; c = c.next) s1.push(c.val);
        for (ListNode c = l2; c != null; c = c.next) s2.push(c.val);
        ListNode head = null;
        int carry = 0;
        while (!s1.isEmpty() || !s2.isEmpty() || carry != 0) {
            int sum = carry;
            if (!s1.isEmpty()) sum += s1.pop();
            if (!s2.isEmpty()) sum += s2.pop();
            head = new ListNode(sum % 10, head);     // prepend: digits come out units-first
            carry = sum / 10;
        }
        return head;
    }
}
```
:::

::: practice delete-the-middle-node-of-a-linked-list
@hint
Middle (0-based index n / 2, yaani even length pe second middle) delete karna hai, toh `slow` ko middle pe nahi, **middle se ek pehle** rokna hai. Slow ko ek node peeche se shuru karo.
@approach
Slow & fast, lekin `slow` dummy se aur `fast` head se. Dummy ek node ka offset deta hai, toh loop (`fast != null && fast.next != null`) ke baad `slow` middle se theek pehle hai: `slow.next = slow.next.next`. Ek node wali list pe `slow` dummy pe hi rehta hai aur `dummy.next` null ho jaata hai: sahi answer, bina special case ke.

Time: O(n). Space: O(1).

```java
class Solution {
    public ListNode deleteMiddle(ListNode head) {
        ListNode dummy = new ListNode(0, head);
        ListNode slow = dummy, fast = head;           // slow trails one node behind the usual middle
        while (fast != null && fast.next != null) {
            slow = slow.next;
            fast = fast.next.next;
        }
        slow.next = slow.next.next;                   // drop the middle
        return dummy.next;
    }
}
```
:::

::: practice maximum-twin-sum-of-a-linked-list
@hint
Twin pairs = pehla node aakhri ke saath, doosra second-last ke saath. Palindrome Linked List wala combo yahan bhi lagta hai.
@approach
Length even hai. Slow/fast (second-middle version) se `slow` = second half ka pehla node. Second half reverse karo. Ab `head` aur reversed half ko saath chalao; har step pe `a.val + b.val` ka max lo. Ye exactly twin pairs hain.

Aasaan alternative: values ArrayList mein daal ke `max(v[i] + v[n − 1 − i])`, O(n) space.

Time: O(n). Space: O(1).

```java
class Solution {
    public int pairSum(ListNode head) {
        ListNode slow = head, fast = head;
        while (fast != null && fast.next != null) {
            slow = slow.next;
            fast = fast.next.next;
        }
        ListNode prev = null;                       // reverse the second half (starts at slow)
        while (slow != null) {
            ListNode next = slow.next;
            slow.next = prev;
            prev = slow;
            slow = next;
        }
        int best = 0;
        for (ListNode a = head, b = prev; b != null; a = a.next, b = b.next) {
            best = Math.max(best, a.val + b.val);   // a and b are twins
        }
        return best;
    }
}
```
:::

::: practice flatten-a-multilevel-doubly-linked-list
@hint
Jis node ka `child` hai, uske baad pehle child wali poori (flattened) list aani chahiye, phir original `next`. Child list ko recursion se flatten karo aur uska **tail** wapas lo, taaki splice O(1) mein ho.
@approach
DFS on child pointers. Helper `flattenTail(head)`: list ko in place flatten karta hai aur uska aakhri node return karta hai. List pe chalo; har node pe pehle `next` bachao. Agar `child` hai: `childTail = flattenTail(child)` (bharosa), phir splice: `cur.next = child`, `child.prev = cur`, `cur.child = null`, `childTail.next = next`, aur `next` null na ho toh `next.prev = childTail`. Phir `cur = next` se aage chalo. Doubly linked hai, toh har link ke dono direction (`next` aur `prev`) set karne hain, aur `child` ko null karna mat bhoolna (checker child pointers null maangta hai).

Time: O(n) — har node ek baar. Space: O(depth) recursion stack.

```java
class Solution {
    public Node flatten(Node head) {
        flattenTail(head);
        return head;
    }

    // Flattens the list starting at head in place and returns its last node.
    private Node flattenTail(Node head) {
        Node cur = head, last = null;
        while (cur != null) {
            Node next = cur.next;
            if (cur.child != null) {
                Node child = cur.child;
                Node childTail = flattenTail(child);   // trust: child level is flat now
                cur.next = child;                      // splice: cur <-> child ... childTail <-> next
                child.prev = cur;
                cur.child = null;
                childTail.next = next;
                if (next != null) next.prev = childTail;
                last = childTail;
            } else {
                last = cur;
            }
            cur = next;
        }
        return last;
    }
}
```
:::

::: practice insertion-sort-list
@hint
Ek nayi sorted list (dummy se shuru) banao. Original list se ek ek node uthao aur sorted list mein sahi jagah daalo: pehle node se pehle jiski value badi ho.
@approach
`dummy` = sorted list ka head (shuru mein khaali). Har node `cur` ke liye: `next = cur.next` bachao; `prev = dummy` se tab tak chalo jab tak `prev.next != null && prev.next.val <= cur.val`; phir `cur.next = prev.next; prev.next = cur`; aur `cur = next`. `<=` se equal values ka order stable rehta hai.

Chhota optimisation: `cur.val` sorted list ke aakhri inserted node se bada ho toh shuru se mat chalo. Worst case phir bhi O(n²).

Time: O(n²). Space: O(1).

```java
class Solution {
    public ListNode insertionSortList(ListNode head) {
        ListNode dummy = new ListNode(0);              // head of the sorted part, empty at first
        ListNode cur = head;
        while (cur != null) {
            ListNode next = cur.next;
            ListNode prev = dummy;
            while (prev.next != null && prev.next.val <= cur.val) prev = prev.next;
            cur.next = prev.next;                      // insert cur after prev
            prev.next = cur;
            cur = next;
        }
        return dummy.next;
    }
}
```
:::

::: practice split-linked-list-in-parts
@hint
Pehle length n nikaalo. Har part ka size `n / k`, aur pehle `n % k` parts ko ek extra node. Har part ke end pe list kaatni hai.
@approach
`base = n / k`, `extra = n % k`. Part i ka size = `base + (i < extra ? 1 : 0)`. List pe chalo: `parts[i] = cur`, size − 1 steps chal ke part ka aakhri node, uska `next` bachao, `next = null` se kaato, aur aage badho. k > n ho toh baaki parts null rehte hain (array ka default), koi alag handling nahi.

Time: O(n + k). Space: O(k) output array.

```java
class Solution {
    public ListNode[] splitListToParts(ListNode head, int k) {
        int n = 0;
        for (ListNode c = head; c != null; c = c.next) n++;
        int base = n / k, extra = n % k;                 // the first `extra` parts get one more node
        ListNode[] parts = new ListNode[k];
        ListNode cur = head;
        for (int i = 0; i < k && cur != null; i++) {
            parts[i] = cur;
            int size = base + (i < extra ? 1 : 0);
            for (int j = 1; j < size; j++) cur = cur.next;   // cur = last node of this part
            ListNode next = cur.next;
            cur.next = null;                             // cut
            cur = next;
        }
        return parts;
    }
}
```
:::

::: practice swapping-nodes-in-a-linked-list
@hint
Shuru se k-th node seedha mil jaata hai. End se k-th ek pass mein kaise milega? Nth-from-end wala gap trick.
@approach
`first` = shuru se k-th node (head se k − 1 steps). Ab `fast = first` aur `second = head`: dono ke beech k − 1 ka gap hai. Dono ko saath chalao jab tak `fast.next != null`; tab `second` end se k-th node hai. Dono ki values swap karo (ye question values swap karne deta hai). Agar dono same node hain (odd length ka middle), toh swap kuch nahi badalta, jo sahi hai.

Time: O(n). Space: O(1).

```java
class Solution {
    public ListNode swapNodes(ListNode head, int k) {
        ListNode first = head;
        for (int i = 1; i < k; i++) first = first.next;     // k-th from the start
        ListNode fast = first, second = head;
        while (fast.next != null) {                          // keep a gap of k - 1
            fast = fast.next;
            second = second.next;
        }                                                    // second = k-th from the end
        int t = first.val;
        first.val = second.val;
        second.val = t;
        return head;
    }
}
```
:::

::: practice remove-nodes-from-linked-list
@hint
Node tab hatega jab uske **right** mein koi strictly bada value ho. Right se left padhna aasaan hota: ulti list pe "ab tak ka max" track karo.
@approach
Reverse + running max. List reverse karo; ab kisi node ke "right wale" nodes woh hain jo usse pehle aa chuke. Pehla node (original aakhri) hamesha rehta hai; `max` = uski value. Aage har node: `max` se chhota toh delete (`cur.next = cur.next.next`), warna rakho aur `max` update karo. End mein list wapas reverse karo. Result ki values non-increasing hongi.

Recursive version (`removeNodes(head.next)` pe bharosa, phir head rakho ya hatao) bhi sahi hai, lekin 10^5 nodes pe Java stack ka risk. Monotonic stack wala version Stack & Queue topic mein aayega.

Time: O(n). Space: O(1).

```java
class Solution {
    public ListNode removeNodes(ListNode head) {
        ListNode rev = reverse(head);
        int max = rev.val;
        ListNode cur = rev;                          // cur is always a kept node
        while (cur.next != null) {
            if (cur.next.val < max) {
                cur.next = cur.next.next;            // something to its right is bigger: drop it
            } else {
                cur = cur.next;
                max = cur.val;
            }
        }
        return reverse(rev);
    }

    private ListNode reverse(ListNode head) {
        ListNode prev = null;
        while (head != null) {
            ListNode next = head.next;
            head.next = prev;
            prev = head;
            head = next;
        }
        return prev;
    }
}
```
:::

::: practice merge-in-between-linked-lists
@hint
Do nodes chahiye: index a se pichhla aur index b se agla. Bas list2 ka head aur tail unke beech jod do.
@approach
`before` = index a − 1 ka node (list1 ke head se a − 1 steps). `after` = index b + 1 ka node (`before` se b − a + 2 steps). `tail2` = list2 ka aakhri node. Rewire: `before.next = list2`, `tail2.next = after`. Constraints mein 1 ≤ a ≤ b < n − 1 hai, toh `before` aur `after` hamesha exist karte hain aur head nahi badalta.

Time: O(n + m). Space: O(1).

```java
class Solution {
    public ListNode mergeInBetween(ListNode list1, int a, int b, ListNode list2) {
        ListNode before = list1;
        for (int i = 0; i < a - 1; i++) before = before.next;     // node a - 1
        ListNode after = before;
        for (int i = a - 1; i <= b; i++) after = after.next;      // node b + 1
        ListNode tail2 = list2;
        while (tail2.next != null) tail2 = tail2.next;
        before.next = list2;
        tail2.next = after;
        return list1;
    }
}
```
:::

::: quiz
@q List `1 -> 2 -> 3 -> null` hai aur `head` node 1 pe hai. Ye code chalne ke baad list (naye `head` se) kaisi dikhegi?
```java nocheck
ListNode a = head.next;
head.next = a.next;
a.next = head;
head = a;
```
@options
- 2 -> 1 -> 3 -> null
- 1 -> 3 -> null
- 2 -> 1 -> 2 -> 1 ... (cycle)
- 2 -> 3 -> null
@answer 1
@explain `a` = 2. `head.next = a.next` se 1 → 3. `a.next = head` se 2 → 1. `head = a` se naya head 2. Result: 2 -> 1 -> 3 -> null. Ye ek pair swap hai, aur order isliye sahi tha kyunki 3 ka reference pehli assignment ne hi `head.next` mein bacha liya.
:::

::: quiz
@q Ye function `1 -> 2 -> 3 -> 4` pe kya return karega?
```java nocheck
ListNode reverse(ListNode head) {
    ListNode prev = null, cur = head;
    while (cur != null) {
        ListNode next = cur.next;
        cur.next = prev;
        prev = cur;
        cur = next;
    }
    return cur;
}
```
@options
- 4 -> 3 -> 2 -> 1
- null
- 1 -> null
- Infinite loop
@answer 2
@explain Reversal bilkul sahi hua, lekin loop tab rukta hai jab `cur == null`. Naya head `prev` (4) hai; `return cur;` null deta hai, aur caller ko lagta hai list khaali hai.
:::

::: quiz
@q `1 -> 2 -> 3 -> 4 -> 5 -> 6` pe slow aur fast dono head se shuru, aur loop `while (fast != null && fast.next != null) { slow = slow.next; fast = fast.next.next; }`. Loop ke baad `slow` kahan hai?
@options
- 3
- 4
- 5
- NullPointerException aayega
@answer 2
@explain (1, 1) → (2, 3) → (3, 5) → (4, null). `fast` null hote hi loop rukta hai, `slow` = 4, yaani even length ka **second** middle. First middle (3) chahiye toh condition `fast.next != null && fast.next.next != null` lo.
:::

::: quiz
@q Floyd mein slow 1 step aur fast 2 step chalta hai. Dono cycle ke andar hain aur fast slow se `d` steps peeche hai. Fast slow ko jump karke cross kyun nahi kar sakta?
@options
- Kyunki fast hamesha slow se aage hota hai
- Kyunki har step mein gap exactly 1 kam hota hai, toh woh 0 ko skip nahi kar sakta
- Kyunki cycle ki length hamesha even hoti hai
- Kar sakta hai, isliye Floyd kabhi kabhi cycle miss kar deta hai
@answer 2
@explain Har step pe slow +1 aur fast +2, toh relative speed 1 hai. Gap d, d − 1, ..., 1, 0: ek ek karke ghatta hai, toh 0 pe pahunchna pakka hai. Fast 3 step chalta toh gap 2-2 ghatta aur odd gap pe woh cross kar sakta tha.
:::

::: quiz
@q Ek list mein head se cycle ke start tak ki doori 4 hai (a = 4) aur cycle ki length 6 hai. Floyd ke phase 1 ke baad ek pointer head pe aur doosra meeting point pe rakha, dono 1-1 step chalte hain. Kitne steps mein milenge?
@options
- 2
- 4
- 6
- Meeting point pe depend karta hai
@answer 2
@explain Distance argument: a = (k − 1)·c + (c − b). Meeting point se `a` steps chalne pe pointer cycle start pe hota hai, aur head wala bhi `a` steps mein wahin. Toh phase 2 hamesha exactly `a` = 4 steps leta hai, meeting point kahin bhi ho.
:::

::: quiz
@q "Ek hi pass mein linked list ka end se k-th node do, length pata nahi." Kaunsa pattern?
@options
- Slow 1 step, fast 2 step
- Do pointers, beech mein k nodes ka fixed gap
- Pehle reverse, phir k steps
- HashMap mein index → node
@answer 2
@explain Fast ko k steps aage bhejo, phir dono saath chalao. Fast null pe pahunche tab slow end se k-th pe hai, kyunki gap kabhi nahi badla. Reverse bhi kaam karta hai lekin list badalta hai aur do pass leta hai; HashMap O(n) space leta hai.
:::

::: quiz
@q `[1, 3]` aur `[2]` merge karne ke liye ye code likha. Output kya aayega?
```java nocheck
ListNode dummy = new ListNode(0), tail = dummy;
while (l1 != null && l2 != null) {
    if (l1.val <= l2.val) { tail.next = l1; l1 = l1.next; }
    else { tail.next = l2; l2 = l2.next; }
    tail = tail.next;
}
tail.next = (l1 != null) ? l1 : l2;
return dummy;
```
@options
- [1, 2, 3]
- [0, 1, 2, 3]
- [1, 3, 2]
- [0]
@answer 2
@explain Merge sahi hua, lekin `dummy` khud return ho gaya, jiski value 0 hai. Hamesha `return dummy.next;`.
:::

::: quiz
@q List `3 -> 1 -> 4 -> 2`, x = 3. Nodes ko do chains mein baanta: `< 3` (1 -> 2) aur `>= 3` (3 -> 4), aur `<` chain ke tail ko `>=` chain ke head se joda. Lekin `>=` chain ke tail pe `next = null` karna bhool gaye. Kya hoga?
@options
- Sahi output: 1 -> 2 -> 3 -> 4
- Output 1 -> 2, baaki nodes gayab
- Cycle: 4 abhi bhi apne purane `next` (2) ko point karta hai, toh 1 -> 2 -> 3 -> 4 -> 2 -> 3 -> ...
- NullPointerException
@answer 3
@explain Original list mein 4 ka `next` 2 tha, aur kisi ne use badla nahi. Ab 2 → 3 → 4 → 2 cycle ban gayi. Jab bhi nodes ko nayi chains mein jodo, nayi list ke aakhri node pe `next = null` explicitly karo.
:::

::: quiz
@q k sorted lists hain, total N nodes. Pehli list ko doosri se merge kiya, phir result ko teesri se, aise aakhri tak. Time complexity?
@options
- O(N log k)
- O(N·k)
- O(N + k)
- O(k log N)
@answer 2
@explain Har merge mein ab tak ka poora result phir se chalta hai. Lists barabar size (N/k) ki hon toh i-th merge ~i·N/k kaam karta hai, total ~N·k/2 = O(N·k). Pairs mein merge (divide & conquer) ya min-heap se O(N log k).
:::

::: quiz
@q `java.util.LinkedList<Integer> list` mein n elements hain. `for (int i = 0; i < list.size(); i++) sum += list.get(i);` ki time complexity kya hai?
@options
- O(n)
- O(n log n)
- O(n²)
- O(1) per get, toh total O(n)
@answer 3
@explain `LinkedList.get(i)` random access nahi hai: woh paas wale end se nodes chal ke i tak pahunchta hai, O(n). n baar call → O(n²). For-each ya `Iterator` se ghumao, O(n).
:::

::: drill w-ll-array-to-list
@problem
Ek `int[]` array diya hai. Usse ek singly linked list banao (array ka order same rehna chahiye) aur list ko `1 -> 2 -> 3` format mein print karo. Agar array khaali hai toh list `null` hogi, tab `empty` print karo.

| Input | Output |
|---|---|
| [1, 2, 3, 4] | 1 -> 2 -> 3 -> 4 |
| [7] | 7 |
| [] | empty |
@hint
Ek `tail` pointer saath rakho. Har naya node `tail.next` pe lagao aur `tail` aage badhao, taaki har insert O(1) ho.
@solution
Pehla element `head` banta hai, aur `tail` bhi wahi hai. Baaki har element ke liye naya node banao, `tail.next` mein jodo, aur `tail = tail.next`. Trap: har baar head se end tak chal ke insert karoge toh O(n²) ho jaayega, isliye tail pointer zaroori hai. Print karte waqt `head` ko mat badlo, ek alag `cur` pointer chalao.

```java run
public class Main {
    static class Node {
        int data;
        Node next;
        Node(int data) { this.data = data; }
    }

    static Node fromArray(int[] arr) {
        if (arr.length == 0) return null;
        Node head = new Node(arr[0]);
        Node tail = head;
        for (int i = 1; i < arr.length; i++) {
            tail.next = new Node(arr[i]); // attach at the end in O(1)
            tail = tail.next;
        }
        return head;
    }

    static String show(Node head) {
        if (head == null) return "empty";
        StringBuilder sb = new StringBuilder();
        for (Node cur = head; cur != null; cur = cur.next) {
            if (sb.length() > 0) sb.append(" -> ");
            sb.append(cur.data);
        }
        return sb.toString();
    }

    public static void main(String[] args) {
        System.out.println(show(fromArray(new int[]{1, 2, 3, 4})));
        System.out.println(show(fromArray(new int[]{7})));
        System.out.println(show(fromArray(new int[]{})));
    }
}
```

```output
1 -> 2 -> 3 -> 4
7
empty
```

Time: O(n), har element ek baar. Space: O(n) nodes ke liye (wahi toh output hai), extra O(1).
:::

::: drill w-ll-length-search
@problem
Ek singly linked list ka `head` diya hai. Do kaam karo:
1. List ki length (nodes ki ginti) return karo.
2. Ek value `x` search karo aur uska 0-based index return karo; nahi mile toh `-1`.

| List | Kaam | Output |
|---|---|---|
| 5 -> 8 -> 2 -> 9 | length | 4 |
| 5 -> 8 -> 2 -> 9 | search 2 | 2 |
| 5 -> 8 -> 2 -> 9 | search 7 | -1 |
| empty | length | 0 |
@hint
Dono kaam ek hi traversal pattern hain: `cur = head; while (cur != null) { ...; cur = cur.next; }`. Search mein ek index counter saath chalao.
@solution
Length: `cur` ko head se `null` tak chalao aur har node pe count++ karo. Search: wahi loop, plus ek `index`; jaise hi `cur.data == x` mile, index return. Loop khatam matlab nahi mila, `-1`. Trap: `while (cur.next != null)` likhoge toh last node chhoot jaayega aur empty list pe NullPointerException aayega.

```java run
public class Main {
    static class Node {
        int data;
        Node next;
        Node(int data, Node next) { this.data = data; this.next = next; }
    }

    static int length(Node head) {
        int count = 0;
        for (Node cur = head; cur != null; cur = cur.next) count++;
        return count;
    }

    static int search(Node head, int x) {
        int index = 0;
        for (Node cur = head; cur != null; cur = cur.next, index++) {
            if (cur.data == x) return index;
        }
        return -1;
    }

    public static void main(String[] args) {
        Node head = new Node(5, new Node(8, new Node(2, new Node(9, null))));
        System.out.println("Length: " + length(head));
        System.out.println("Search 2: " + search(head, 2));
        System.out.println("Search 7: " + search(head, 7));
        System.out.println("Length of empty list: " + length(null));
    }
}
```

```output
Length: 4
Search 2: 2
Search 7: -1
Length of empty list: 0
```

Time: O(n) dono ke liye. Space: O(1).
:::

::: drill w-ll-insert
@problem
Singly linked list mein teen tarah ke insert likho. Har function naya `head` return kare (kyunki head badal sakta hai):
- `insertHead(head, x)`: shuru mein jodo.
- `insertTail(head, x)`: end mein jodo.
- `insertAt(head, k, x)`: naya node **k-th position** (1-based) pe aaye. `k` 1 se `length + 1` tak valid hai.

| Start | Operation | Result |
|---|---|---|
| 10 -> 20 -> 30 | insertHead 5 | 5 -> 10 -> 20 -> 30 |
| 5 -> 10 -> 20 -> 30 | insertTail 40 | 5 -> 10 -> 20 -> 30 -> 40 |
| 5 -> 10 -> 20 -> 30 -> 40 | insertAt k=3, x=15 | 5 -> 10 -> 15 -> 20 -> 30 -> 40 |
| empty | insertAt k=1, x=99 | 99 |
@hint
Position k pe daalne ke liye (k-1)-th node tak ruko, phir `node.next = prev.next; prev.next = node;`. `k == 1` alag case hai.
@solution
- Head: `new Node(x, head)` hi naya head hai.
- Tail: list khaali hai toh naya node hi head; warna last node tak jao aur uske `next` mein lagao.
- Position k: `k == 1` toh insertHead. Warna `prev` ko (k-1) th node tak le jao, phir pehle `node.next = prev.next`, uske baad `prev.next = node`. Trap: ye do lines ulti likh di toh baaki list kho jaayegi.

```java run
public class Main {
    static class Node {
        int data;
        Node next;
        Node(int data, Node next) { this.data = data; this.next = next; }
    }

    static Node insertHead(Node head, int x) {
        return new Node(x, head);
    }

    static Node insertTail(Node head, int x) {
        Node node = new Node(x, null);
        if (head == null) return node;
        Node cur = head;
        while (cur.next != null) cur = cur.next;
        cur.next = node;
        return head;
    }

    // k is 1-based: the new node becomes the k-th node.
    static Node insertAt(Node head, int k, int x) {
        if (k == 1) return insertHead(head, x);
        Node prev = head;
        for (int i = 1; i < k - 1 && prev != null; i++) prev = prev.next;
        if (prev == null) return head; // k is out of range, list unchanged
        Node node = new Node(x, prev.next); // link to the rest first
        prev.next = node;                    // then hook it in
        return head;
    }

    static String show(Node head) {
        if (head == null) return "empty";
        StringBuilder sb = new StringBuilder();
        for (Node cur = head; cur != null; cur = cur.next) {
            if (sb.length() > 0) sb.append(" -> ");
            sb.append(cur.data);
        }
        return sb.toString();
    }

    public static void main(String[] args) {
        Node head = new Node(10, new Node(20, new Node(30, null)));
        head = insertHead(head, 5);
        System.out.println(show(head));
        head = insertTail(head, 40);
        System.out.println(show(head));
        head = insertAt(head, 3, 15);
        System.out.println(show(head));
        System.out.println(show(insertAt(null, 1, 99)));
    }
}
```

```output
5 -> 10 -> 20 -> 30
5 -> 10 -> 20 -> 30 -> 40
5 -> 10 -> 15 -> 20 -> 30 -> 40
99
```

Time: head O(1), tail O(n), position k O(k). Space: O(1).
:::

::: drill w-ll-delete
@problem
Singly linked list mein delete ke chaar functions likho, har ek naya `head` return kare:
- `deleteHead(head)`, `deleteTail(head)`
- `deleteAt(head, k)`: k-th node (1-based) hatao.
- `deleteValue(head, x)`: pehla node jiski value `x` hai, use hatao (nahi mila toh list same).

| Start | Operation | Result |
|---|---|---|
| 1 -> 2 -> 3 -> 4 -> 5 -> 6 | deleteHead | 2 -> 3 -> 4 -> 5 -> 6 |
| 2 -> 3 -> 4 -> 5 -> 6 | deleteTail | 2 -> 3 -> 4 -> 5 |
| 2 -> 3 -> 4 -> 5 | deleteAt k=2 | 2 -> 4 -> 5 |
| 2 -> 4 -> 5 | deleteValue 5 | 2 -> 4 |
| 8 | deleteTail | empty |
@hint
Kisi node ko hatane ke liye uske **pichhle** node pe khade hona padta hai: `prev.next = prev.next.next`.
@solution
- Head: `return head.next` (empty list pe `null`).
- Tail: ek hi node hai toh `null`. Warna second-last tak jao (`cur.next.next != null`) aur `cur.next = null`.
- Position k: `k == 1` toh deleteHead. Warna (k-1)-th node `prev` tak jao, aur `prev.next = prev.next.next`.
- Value: head hi match kare toh `head.next`. Warna `prev` chalao jab tak `prev.next.data != x`.

Trap: empty list aur single-node list ke cases sabse pehle sambhalo, warna `cur.next.next` pe NullPointerException.

```java run
public class Main {
    static class Node {
        int data;
        Node next;
        Node(int data) { this.data = data; }
    }

    static Node deleteHead(Node head) {
        return head == null ? null : head.next;
    }

    static Node deleteTail(Node head) {
        if (head == null || head.next == null) return null;
        Node cur = head;
        while (cur.next.next != null) cur = cur.next; // stop at the second-last node
        cur.next = null;
        return head;
    }

    static Node deleteAt(Node head, int k) {
        if (head == null) return null;
        if (k == 1) return head.next;
        Node prev = head;
        for (int i = 1; i < k - 1 && prev != null; i++) prev = prev.next;
        if (prev == null || prev.next == null) return head; // k out of range
        prev.next = prev.next.next;
        return head;
    }

    static Node deleteValue(Node head, int x) {
        if (head == null) return null;
        if (head.data == x) return head.next;
        Node prev = head;
        while (prev.next != null && prev.next.data != x) prev = prev.next;
        if (prev.next != null) prev.next = prev.next.next;
        return head;
    }

    static Node fromArray(int... arr) {
        Node dummy = new Node(0), tail = dummy;
        for (int v : arr) { tail.next = new Node(v); tail = tail.next; }
        return dummy.next;
    }

    static String show(Node head) {
        if (head == null) return "empty";
        StringBuilder sb = new StringBuilder();
        for (Node cur = head; cur != null; cur = cur.next) {
            if (sb.length() > 0) sb.append(" -> ");
            sb.append(cur.data);
        }
        return sb.toString();
    }

    public static void main(String[] args) {
        Node head = fromArray(1, 2, 3, 4, 5, 6);
        head = deleteHead(head);
        System.out.println(show(head));
        head = deleteTail(head);
        System.out.println(show(head));
        head = deleteAt(head, 2);
        System.out.println(show(head));
        head = deleteValue(head, 5);
        System.out.println(show(head));
        head = deleteValue(head, 9);
        System.out.println(show(head));
        System.out.println(show(deleteTail(fromArray(8))));
    }
}
```

```output
2 -> 3 -> 4 -> 5 -> 6
2 -> 3 -> 4 -> 5
2 -> 4 -> 5
2 -> 4
2 -> 4
empty
```

Time: head O(1), baaki O(n). Space: O(1). (Java mein hataaya hua node garbage collector khud saaf kar deta hai.)
:::

::: drill w-dll-build-insert
@problem
Doubly linked list (har node mein `prev` aur `next`) banao:
- `fromArray(arr)`: array se DLL.
- `insertHead(head, x)`, `insertTail(head, x)`.
- `insertAt(head, k, x)`: naya node k-th position (1-based) pe aaye.

Har step ke baad list aage se print karo (`5 <-> 10 <-> 20`). End mein list ko **peeche se** bhi print karo, taaki pata chale `prev` links sahi jude hain.

| Steps | Output |
|---|---|
| build [10, 20, 30] | 10 <-> 20 <-> 30 |
| insertHead 5, insertTail 40 | 5 <-> 10 <-> 20 <-> 30 <-> 40 |
| insertAt k=3, x=15 | 5 <-> 10 <-> 15 <-> 20 <-> 30 <-> 40 |
| backward | 40 <-> 30 <-> 20 <-> 15 <-> 10 <-> 5 |
@hint
DLL mein har insert pe **chaar** links set hote hain: naye node ke `prev` aur `next`, aur dono padosiyon ka ek-ek link.
@solution
Build: tail pointer ke saath, `tail.next = node; node.prev = tail; tail = node`. Head insert: `node.next = head; head.prev = node`. Position k: (k-1)-th node `prev` tak jao, `next = prev.next`, phir `node.prev = prev; node.next = next; prev.next = node;` aur agar `next != null` toh `next.prev = node`. Trap: `next.prev` update bhool jaana. Aage se print sahi aayega, lekin peeche se print galat aayega, isiliye backward print se test karte hain.

```java run
public class Main {
    static class Node {
        int data;
        Node prev, next;
        Node(int data) { this.data = data; }
    }

    static Node fromArray(int... arr) {
        Node head = null, tail = null;
        for (int v : arr) {
            Node node = new Node(v);
            if (head == null) head = node;
            else { tail.next = node; node.prev = tail; }
            tail = node;
        }
        return head;
    }

    static Node insertHead(Node head, int x) {
        Node node = new Node(x);
        node.next = head;
        if (head != null) head.prev = node;
        return node;
    }

    static Node insertTail(Node head, int x) {
        Node node = new Node(x);
        if (head == null) return node;
        Node cur = head;
        while (cur.next != null) cur = cur.next;
        cur.next = node;
        node.prev = cur;
        return head;
    }

    static Node insertAt(Node head, int k, int x) {
        if (k == 1) return insertHead(head, x);
        Node prev = head;
        for (int i = 1; i < k - 1 && prev != null; i++) prev = prev.next;
        if (prev == null) return head; // k out of range
        Node next = prev.next;
        Node node = new Node(x);
        node.prev = prev;
        node.next = next;
        prev.next = node;
        if (next != null) next.prev = node; // the link people forget
        return head;
    }

    static String forward(Node head) {
        StringBuilder sb = new StringBuilder();
        for (Node cur = head; cur != null; cur = cur.next) {
            if (sb.length() > 0) sb.append(" <-> ");
            sb.append(cur.data);
        }
        return sb.length() == 0 ? "empty" : sb.toString();
    }

    static String backward(Node head) {
        if (head == null) return "empty";
        Node tail = head;
        while (tail.next != null) tail = tail.next;
        StringBuilder sb = new StringBuilder();
        for (Node cur = tail; cur != null; cur = cur.prev) {
            if (sb.length() > 0) sb.append(" <-> ");
            sb.append(cur.data);
        }
        return sb.toString();
    }

    public static void main(String[] args) {
        Node head = fromArray(10, 20, 30);
        System.out.println(forward(head));
        head = insertHead(head, 5);
        head = insertTail(head, 40);
        System.out.println(forward(head));
        head = insertAt(head, 3, 15);
        System.out.println(forward(head));
        System.out.println("Backward: " + backward(head));
    }
}
```

```output
10 <-> 20 <-> 30
5 <-> 10 <-> 20 <-> 30 <-> 40
5 <-> 10 <-> 15 <-> 20 <-> 30 <-> 40
Backward: 40 <-> 30 <-> 20 <-> 15 <-> 10 <-> 5
```

Time: build O(n), head O(1), tail O(n) (tail pointer rakhoge toh O(1)), position k O(k). Space: O(1) extra.
:::

::: drill w-dll-delete
@problem
Doubly linked list mein delete likho: `deleteHead`, `deleteTail` aur `deleteAt(head, k)` (k-th node, 1-based). Har function naya head return kare. Har step ke baad list aage se print karo, aur end mein peeche se bhi.

| Steps (start: 1 <-> 2 <-> 3 <-> 4 <-> 5) | Output |
|---|---|
| deleteHead | 2 <-> 3 <-> 4 <-> 5 |
| deleteTail | 2 <-> 3 <-> 4 |
| deleteAt k=2 | 2 <-> 4 |
| backward | 4 <-> 2 |
@hint
DLL mein node khud jaanta hai uska pichhla kaun hai. Node `cur` ko hatane ke liye `cur.prev.next = cur.next` aur `cur.next.prev = cur.prev`, null checks ke saath.
@solution
Head: `newHead = head.next`, aur agar woh null nahi toh `newHead.prev = null`. Tail: last node pe jao, `tail.prev.next = null`. Position k: k-th node `cur` tak jao aur use dono taraf se unlink karo; agar `cur` head tha toh naya head `cur.next` hai. Trap: naye head ka `prev` null na karna. Aage se print theek aayega, par peeche se chalne pe purana node dikh jaayega.

```java run
public class Main {
    static class Node {
        int data;
        Node prev, next;
        Node(int data) { this.data = data; }
    }

    static Node deleteHead(Node head) {
        if (head == null || head.next == null) return null;
        Node newHead = head.next;
        newHead.prev = null;
        head.next = null;
        return newHead;
    }

    static Node deleteTail(Node head) {
        if (head == null || head.next == null) return null;
        Node tail = head;
        while (tail.next != null) tail = tail.next;
        tail.prev.next = null;
        tail.prev = null;
        return head;
    }

    static Node deleteAt(Node head, int k) {
        Node cur = head;
        for (int i = 1; i < k && cur != null; i++) cur = cur.next;
        if (cur == null) return head; // k out of range
        if (cur.prev != null) cur.prev.next = cur.next;
        else head = cur.next;         // deleting the head
        if (cur.next != null) cur.next.prev = cur.prev;
        return head;
    }

    static Node fromArray(int... arr) {
        Node head = null, tail = null;
        for (int v : arr) {
            Node node = new Node(v);
            if (head == null) head = node;
            else { tail.next = node; node.prev = tail; }
            tail = node;
        }
        return head;
    }

    static String forward(Node head) {
        StringBuilder sb = new StringBuilder();
        for (Node cur = head; cur != null; cur = cur.next) {
            if (sb.length() > 0) sb.append(" <-> ");
            sb.append(cur.data);
        }
        return sb.length() == 0 ? "empty" : sb.toString();
    }

    static String backward(Node head) {
        if (head == null) return "empty";
        Node tail = head;
        while (tail.next != null) tail = tail.next;
        StringBuilder sb = new StringBuilder();
        for (Node cur = tail; cur != null; cur = cur.prev) {
            if (sb.length() > 0) sb.append(" <-> ");
            sb.append(cur.data);
        }
        return sb.toString();
    }

    public static void main(String[] args) {
        Node head = fromArray(1, 2, 3, 4, 5);
        head = deleteHead(head);
        System.out.println(forward(head));
        head = deleteTail(head);
        System.out.println(forward(head));
        head = deleteAt(head, 2);
        System.out.println(forward(head));
        System.out.println("Backward: " + backward(head));
    }
}
```

```output
2 <-> 3 <-> 4 <-> 5
2 <-> 3 <-> 4
2 <-> 4
Backward: 4 <-> 2
```

Time: head O(1), tail O(n), position k O(k). Space: O(1).
:::

::: drill w-dll-reverse
@problem
Ek doubly linked list ko ulta karo aur naya head return karo. Peeche se print karke bhi check karo ki `prev` links sahi hain.

| Input | Output |
|---|---|
| 1 <-> 2 <-> 3 <-> 4 | 4 <-> 3 <-> 2 <-> 1 |
| 7 | 7 |
| empty | empty |
@hint
Har node ke `prev` aur `next` ko aapas mein swap kar do. Swap ke baad "aage" jaane ke liye `cur.prev` use karna padega.
@solution
Har node pe `prev` aur `next` swap karo. Swap ke baad original next ab `cur.prev` mein hai, toh `cur = cur.prev` se aage badho. Jo node last mein process hua (original tail), wahi naya head hai. Trap: swap ke baad `cur = cur.next` likhna. Woh tumhe wapas peeche le jaayega aur loop galat chalega.

```java run
public class Main {
    static class Node {
        int data;
        Node prev, next;
        Node(int data) { this.data = data; }
    }

    static Node reverse(Node head) {
        Node cur = head, newHead = head;
        while (cur != null) {
            Node tmp = cur.prev;   // swap prev and next
            cur.prev = cur.next;
            cur.next = tmp;
            newHead = cur;         // the last node we touch becomes the head
            cur = cur.prev;        // cur.prev now holds the old next
        }
        return newHead;
    }

    static Node fromArray(int... arr) {
        Node head = null, tail = null;
        for (int v : arr) {
            Node node = new Node(v);
            if (head == null) head = node;
            else { tail.next = node; node.prev = tail; }
            tail = node;
        }
        return head;
    }

    static String forward(Node head) {
        StringBuilder sb = new StringBuilder();
        for (Node cur = head; cur != null; cur = cur.next) {
            if (sb.length() > 0) sb.append(" <-> ");
            sb.append(cur.data);
        }
        return sb.length() == 0 ? "empty" : sb.toString();
    }

    static String backward(Node head) {
        if (head == null) return "empty";
        Node tail = head;
        while (tail.next != null) tail = tail.next;
        StringBuilder sb = new StringBuilder();
        for (Node cur = tail; cur != null; cur = cur.prev) {
            if (sb.length() > 0) sb.append(" <-> ");
            sb.append(cur.data);
        }
        return sb.toString();
    }

    public static void main(String[] args) {
        Node head = reverse(fromArray(1, 2, 3, 4));
        System.out.println(forward(head));
        System.out.println("Backward: " + backward(head));
        System.out.println(forward(reverse(fromArray(7))));
        System.out.println(forward(reverse(null)));
    }
}
```

```output
4 <-> 3 <-> 2 <-> 1
Backward: 1 <-> 2 <-> 3 <-> 4
7
empty
```

Time: O(n), ek pass. Space: O(1). (Stack mein values daal ke wapas likhna bhi chalta hai, par woh O(n) space leta hai.)
:::

::: drill w-dll-delete-all-key
@problem
Doubly linked list aur ek `key` diya hai. Jitne bhi nodes ki value `key` hai, sab hatao aur naya head return karo.

| Input | key | Output |
|---|---|---|
| 2 <-> 2 <-> 10 <-> 8 <-> 4 <-> 2 <-> 5 <-> 2 | 2 | 10 <-> 8 <-> 4 <-> 5 |
| 3 <-> 3 <-> 3 | 3 | empty |
| 1 <-> 4 <-> 6 | 9 | 1 <-> 4 <-> 6 |
@hint
Ek hi pass mein chalo. Match mile toh node ko dono taraf se unlink karo, aur agar woh head tha toh head aage khisko.
@solution
`cur` ko head se chalao. `cur.data == key` ho toh: `next = cur.next` pehle save karo, phir `cur.prev.next = cur.next` (ya head = next agar cur head tha) aur `cur.next.prev = cur.prev` (agar next hai). Uske baad `cur = next`. Match na ho toh bas `cur = cur.next`. Trap: unlink ke baad `cur.next` pe jaana. Agar tumne cur ke links null kar diye toh traversal wahin toot jaayega, isliye `next` pehle save karo.

```java run
public class Main {
    static class Node {
        int data;
        Node prev, next;
        Node(int data) { this.data = data; }
    }

    static Node deleteAll(Node head, int key) {
        Node cur = head;
        while (cur != null) {
            Node next = cur.next; // save before unlinking
            if (cur.data == key) {
                if (cur.prev != null) cur.prev.next = next;
                else head = next;          // removing the current head
                if (next != null) next.prev = cur.prev;
                cur.prev = cur.next = null;
            }
            cur = next;
        }
        return head;
    }

    static Node fromArray(int... arr) {
        Node head = null, tail = null;
        for (int v : arr) {
            Node node = new Node(v);
            if (head == null) head = node;
            else { tail.next = node; node.prev = tail; }
            tail = node;
        }
        return head;
    }

    static String forward(Node head) {
        StringBuilder sb = new StringBuilder();
        for (Node cur = head; cur != null; cur = cur.next) {
            if (sb.length() > 0) sb.append(" <-> ");
            sb.append(cur.data);
        }
        return sb.length() == 0 ? "empty" : sb.toString();
    }

    static String backward(Node head) {
        if (head == null) return "empty";
        Node tail = head;
        while (tail.next != null) tail = tail.next;
        StringBuilder sb = new StringBuilder();
        for (Node cur = tail; cur != null; cur = cur.prev) {
            if (sb.length() > 0) sb.append(" <-> ");
            sb.append(cur.data);
        }
        return sb.toString();
    }

    public static void main(String[] args) {
        Node head = deleteAll(fromArray(2, 2, 10, 8, 4, 2, 5, 2), 2);
        System.out.println(forward(head));
        System.out.println("Backward: " + backward(head));
        System.out.println(forward(deleteAll(fromArray(3, 3, 3), 3)));
        System.out.println(forward(deleteAll(fromArray(1, 4, 6), 9)));
    }
}
```

```output
10 <-> 8 <-> 4 <-> 5
Backward: 5 <-> 4 <-> 8 <-> 10
empty
1 <-> 4 <-> 6
```

Time: O(n). Space: O(1).
:::

::: drill w-dll-pairs-sum
@problem
Ek **sorted** doubly linked list hai jismein saari values distinct hain, aur ek `target` diya hai. Saare pairs `(a, b)` print karo jinka sum `target` hai, `a < b`, chhote `a` wale pehle. Koi pair nahi mila toh `none` print karo.

| List | target | Output |
|---|---|---|
| 1 <-> 2 <-> 4 <-> 5 <-> 6 <-> 8 <-> 9 | 7 | (1, 6) (2, 5) |
| 1 <-> 2 <-> 4 <-> 5 <-> 6 <-> 8 <-> 9 | 10 | (1, 9) (2, 8) (4, 6) |
| 1 <-> 2 <-> 4 <-> 5 <-> 6 <-> 8 <-> 9 | 100 | none |
@hint
Sorted array wala two-pointer yahan bhi chalega. `left` head pe, `right` tail pe. DLL mein `prev` hai, toh right peeche aa sakta hai.
@solution
Pehle `right` ko tail tak le jao. Jab tak `left.data < right.data`: sum barabar hai toh pair note karo aur dono pointers andar khiskao; sum chhota hai toh `left = left.next`; bada hai toh `right = right.prev`. Trap: loop condition `left != right` rakhna. Even length pe dono pointers ek doosre ko cross kar jaate hain bina kabhi barabar hue, toh woh condition kabhi false nahi hoti. Values distinct aur sorted hain, isliye `left.data < right.data` sahi condition hai.

```java run
import java.util.*;

public class Main {
    static class Node {
        int data;
        Node prev, next;
        Node(int data) { this.data = data; }
    }

    static List<int[]> pairsWithSum(Node head, int target) {
        List<int[]> out = new ArrayList<>();
        if (head == null) return out;
        Node left = head, right = head;
        while (right.next != null) right = right.next; // start right at the tail
        while (left.data < right.data) {
            int sum = left.data + right.data;
            if (sum == target) {
                out.add(new int[]{left.data, right.data});
                left = left.next;
                right = right.prev;
            } else if (sum < target) {
                left = left.next;   // need a bigger sum
            } else {
                right = right.prev; // need a smaller sum
            }
        }
        return out;
    }

    static Node fromArray(int... arr) {
        Node head = null, tail = null;
        for (int v : arr) {
            Node node = new Node(v);
            if (head == null) head = node;
            else { tail.next = node; node.prev = tail; }
            tail = node;
        }
        return head;
    }

    static String show(List<int[]> pairs) {
        if (pairs.isEmpty()) return "none";
        StringBuilder sb = new StringBuilder();
        for (int[] p : pairs) {
            if (sb.length() > 0) sb.append(' ');
            sb.append('(').append(p[0]).append(", ").append(p[1]).append(')');
        }
        return sb.toString();
    }

    public static void main(String[] args) {
        Node head = fromArray(1, 2, 4, 5, 6, 8, 9);
        System.out.println(show(pairsWithSum(head, 7)));
        System.out.println(show(pairsWithSum(head, 10)));
        System.out.println(show(pairsWithSum(head, 100)));
    }
}
```

```output
(1, 6) (2, 5)
(1, 9) (2, 8) (4, 6)
none
```

Time: O(n), dono pointers milke list ek baar chalte hain. Space: O(1) extra (output list ke alawa).
:::

::: drill w-dll-remove-duplicates
@problem
Ek **sorted** doubly linked list mein duplicates hain. Har value ka sirf ek node rakho, baaki hatao, aur head return karo.

| Input | Output |
|---|---|
| 1 <-> 1 <-> 1 <-> 2 <-> 3 <-> 3 <-> 4 | 1 <-> 2 <-> 3 <-> 4 |
| 5 <-> 5 | 5 |
| 2 <-> 6 | 2 <-> 6 |
@hint
Sorted hai, toh duplicates hamesha saath-saath honge. Har node se aage chalo jab tak value same hai, phir seedha pehle alag node se jodo.
@solution
`cur` pe khade raho. `nxt = cur.next` ko tab tak aage badhao jab tak `nxt.data == cur.data`. Phir `cur.next = nxt`, aur agar `nxt != null` toh `nxt.prev = cur`. Ab `cur = nxt`. Trap: `nxt.prev = cur` bhool jaana. Aage se list sahi dikhegi, peeche se hata hua node wapas aa jaayega.

```java run
public class Main {
    static class Node {
        int data;
        Node prev, next;
        Node(int data) { this.data = data; }
    }

    static Node removeDuplicates(Node head) {
        Node cur = head;
        while (cur != null) {
            Node nxt = cur.next;
            while (nxt != null && nxt.data == cur.data) nxt = nxt.next; // skip the whole run
            cur.next = nxt;
            if (nxt != null) nxt.prev = cur;
            cur = nxt;
        }
        return head;
    }

    static Node fromArray(int... arr) {
        Node head = null, tail = null;
        for (int v : arr) {
            Node node = new Node(v);
            if (head == null) head = node;
            else { tail.next = node; node.prev = tail; }
            tail = node;
        }
        return head;
    }

    static String forward(Node head) {
        StringBuilder sb = new StringBuilder();
        for (Node cur = head; cur != null; cur = cur.next) {
            if (sb.length() > 0) sb.append(" <-> ");
            sb.append(cur.data);
        }
        return sb.length() == 0 ? "empty" : sb.toString();
    }

    static String backward(Node head) {
        if (head == null) return "empty";
        Node tail = head;
        while (tail.next != null) tail = tail.next;
        StringBuilder sb = new StringBuilder();
        for (Node cur = tail; cur != null; cur = cur.prev) {
            if (sb.length() > 0) sb.append(" <-> ");
            sb.append(cur.data);
        }
        return sb.toString();
    }

    public static void main(String[] args) {
        Node head = removeDuplicates(fromArray(1, 1, 1, 2, 3, 3, 4));
        System.out.println(forward(head));
        System.out.println("Backward: " + backward(head));
        System.out.println(forward(removeDuplicates(fromArray(5, 5))));
        System.out.println(forward(removeDuplicates(fromArray(2, 6))));
    }
}
```

```output
1 <-> 2 <-> 3 <-> 4
Backward: 4 <-> 3 <-> 2 <-> 1
5
2 <-> 6
```

Time: O(n), har node ek baar dekha. Space: O(1).
:::

::: tutorial c-ll-add-one
#### Problem (apne words mein)
Ek number ke digits linked list mein rakhe hain, **most significant digit pehle** (head pe sabse bada place value). Number mein 1 jodo aur nayi list ka head return karo. Digits 0–9 hain, aur leading zero nahi hai (sirf number 0 khud `0` ho sakta hai).

Example: `1 -> 5 -> 9` (159) → `1 -> 6 -> 0` (160). `9 -> 9 -> 9` → `1 -> 0 -> 0 -> 0`.

#### Brute force
List ko ek `long` number mein convert karo, 1 jodo, phir wapas list banao. Dikkat: list mein 100 digits bhi ho sakte hain, jo `long` (sirf ~19 digits) mein fit hi nahi honge. Overflow ho jaayega, answer galat.

#### Optimal intuition
Jodna hamesha **last digit** se shuru hota hai aur carry baayein jaata hai. Singly list mein peeche nahi ja sakte, toh do raaste hain:

1. **Recursion**: recursion pehle list ke end tak jaata hai, aur wapas lautte waqt (unwinding) nodes ulte order mein milte hain, yaani last digit pehle. Base case (`null`) carry = 1 lautata hai (yahi woh "+1" hai). Har node `sum = data + carry` karta hai, `data = sum % 10` rakhta hai, aur `sum / 10` upar bhejta hai.
2. **Reverse, add, reverse**: list ulti karo, aage se carry ke saath jodo, phir wapas ulti karo. Isme O(1) extra space lagta hai.

Sabse upar tak carry 1 bacha (jaise 999 mein) toh naya node `1` head ke aage lagao.

#### Dry run
`1 -> 5 -> 9`, recursion unwind hote waqt:

| Node | carry andar aaya | sum | naya data | carry upar gaya |
|---|---|---|---|---|
| null (base) | – | – | – | 1 |
| 9 | 1 | 10 | 0 | 1 |
| 5 | 1 | 6 | 6 | 0 |
| 1 | 0 | 1 | 1 | 0 |

Top pe carry 0 hai, toh head wahi rehta hai: `1 -> 6 -> 0`.

#### Java code
```java run
public class Main {
    static class Node {
        int data;
        Node next;
        Node(int data) { this.data = data; }
    }

    // Returns the carry that comes out of this node after adding 1 at the end of the list.
    static int addCarry(Node node) {
        if (node == null) return 1;          // the "+1" enters at the very end
        int sum = node.data + addCarry(node.next);
        node.data = sum % 10;
        return sum / 10;
    }

    static Node addOne(Node head) {
        int carry = addCarry(head);
        if (carry == 0) return head;
        Node newHead = new Node(carry);      // e.g. 999 + 1 needs an extra digit
        newHead.next = head;
        return newHead;
    }

    static Node fromArray(int... arr) {
        Node dummy = new Node(0), tail = dummy;
        for (int v : arr) { tail.next = new Node(v); tail = tail.next; }
        return dummy.next;
    }

    static String show(Node head) {
        StringBuilder sb = new StringBuilder();
        for (Node cur = head; cur != null; cur = cur.next) {
            if (sb.length() > 0) sb.append(" -> ");
            sb.append(cur.data);
        }
        return sb.toString();
    }

    public static void main(String[] args) {
        System.out.println(show(addOne(fromArray(1, 5, 9))));
        System.out.println(show(addOne(fromArray(9, 9, 9))));
        System.out.println(show(addOne(fromArray(4))));
        System.out.println(show(addOne(fromArray(0))));
    }
}
```

```output
1 -> 6 -> 0
1 -> 0 -> 0 -> 0
5
1
```

#### Complexity
Time: O(n), har node ek baar. Space: O(n) recursion stack. Reverse-add-reverse wala tareeka O(1) space mein karta hai, agar interviewer stack space pe sawaal kare toh woh batao.

#### Common mistakes
- Number ko `int`/`long` mein convert karna. 20+ digits pe overflow.
- All-9 case (`9 -> 9 -> 9`) bhool jaana. Carry top tak aata hai aur naya head chahiye.
- Base case mein 0 lautana. Tab +1 kabhi jud hi nahi paayega. "+1" ko base case ka carry maan ke chalo.
- Reverse wale tareeke mein end mein list wapas reverse karna bhool jaana.
:::

::: tutorial c-ll-sort-012
#### Problem (apne words mein)
Ek singly linked list mein sirf 0, 1 aur 2 values hain. List ko sort karo, yaani pehle saare 0, phir 1, phir 2. Node ka `data` mat badlo, **links badal ke** sort karo, aur naya head return karo.

Example: `1 -> 0 -> 2 -> 1 -> 0 -> 2 -> 1` → `0 -> 0 -> 1 -> 1 -> 1 -> 2 -> 2`.

#### Brute force
- Saari values ek array mein daalo, sort karo, phir wapas likho: O(n log n) time, O(n) space.
- Counting: ek pass mein count0, count1, count2 gino, doosre pass mein data overwrite karo. O(n) time aur O(1) space hai, lekin isme data overwrite hota hai. Agar nodes mein aur bhi fields hon (jaise ek poora object) toh ye galat hai. Interviewer aksar "data mat badlo" bolta hai.

#### Optimal intuition
Pattern: **dummy heads / partition**. Teen alag chhoti lists banao: zeros, ones, twos. Har list ke liye ek dummy head aur ek tail pointer. Original list ek baar chalo aur har node ko uski value ke hisaab se sahi list ke tail pe jodo. End mein teeno ko joddo: zeros ka tail → ones ka pehla node (ones khaali hai toh twos ka pehla node), ones ka tail → twos ka pehla node, aur twos ke tail ka `next = null`.

Dummy nodes ka fayda: kisi list ke khaali hone pe alag if-else nahi likhna padta.

#### Dry run
`1 -> 0 -> 2 -> 1 -> 0 -> 2 -> 1`

| Node | Kis list mein gaya | zeros | ones | twos |
|---|---|---|---|---|
| 1 | ones | – | 1 | – |
| 0 | zeros | 0 | 1 | – |
| 2 | twos | 0 | 1 | 2 |
| 1 | ones | 0 | 1, 1 | 2 |
| 0 | zeros | 0, 0 | 1, 1 | 2 |
| 2 | twos | 0, 0 | 1, 1 | 2, 2 |
| 1 | ones | 0, 0 | 1, 1, 1 | 2, 2 |

Jodne ke baad: `0 -> 0 -> 1 -> 1 -> 1 -> 2 -> 2`.

#### Java code
```java run
public class Main {
    static class Node {
        int data;
        Node next;
        Node(int data) { this.data = data; }
    }

    static Node sort012(Node head) {
        Node zeroDummy = new Node(-1), oneDummy = new Node(-1), twoDummy = new Node(-1);
        Node zero = zeroDummy, one = oneDummy, two = twoDummy;
        for (Node cur = head; cur != null; cur = cur.next) {
            if (cur.data == 0) { zero.next = cur; zero = cur; }
            else if (cur.data == 1) { one.next = cur; one = cur; }
            else { two.next = cur; two = cur; }
        }
        // Stitch: zeros -> ones (or twos if there are no ones) -> twos -> null
        zero.next = (oneDummy.next != null) ? oneDummy.next : twoDummy.next;
        one.next = twoDummy.next;
        two.next = null; // the last node may still point into the old list
        return zeroDummy.next;
    }

    static Node fromArray(int... arr) {
        Node dummy = new Node(0), tail = dummy;
        for (int v : arr) { tail.next = new Node(v); tail = tail.next; }
        return dummy.next;
    }

    static String show(Node head) {
        StringBuilder sb = new StringBuilder();
        for (Node cur = head; cur != null; cur = cur.next) {
            if (sb.length() > 0) sb.append(" -> ");
            sb.append(cur.data);
        }
        return sb.length() == 0 ? "empty" : sb.toString();
    }

    public static void main(String[] args) {
        System.out.println(show(sort012(fromArray(1, 0, 2, 1, 0, 2, 1))));
        System.out.println(show(sort012(fromArray(2, 2, 0))));
        System.out.println(show(sort012(fromArray(1))));
    }
}
```

```output
0 -> 0 -> 1 -> 1 -> 1 -> 2 -> 2
0 -> 2 -> 2
1
```

#### Complexity
Time: O(n), ek pass + O(1) jodna. Space: O(1), sirf 3 dummy nodes aur 3 tail pointers.

#### Common mistakes
- `two.next = null` bhool jaana. Twos list ka last node purani list ke kisi node ko point kar sakta hai, aur cycle ban jaati hai.
- Ones khaali hone pe `zero.next = oneDummy.next` likhna. Woh `null` hoga aur saare 2 kho jaayenge.
- `zeroDummy` khud return kar dena, `zeroDummy.next` ki jagah.
- Counting wala tareeka dena jab interviewer ne "links badlo, data nahi" bola ho.
:::

::: tutorial c-ll-flatten
#### Problem (apne words mein)
Ek khaas linked list hai jisme har node ke do pointer hain: `next` (agla column) aur `bottom` (isi column mein neeche). Har column (bottom se jude nodes) **sorted** hai, aur column ke heads bhi left se right sorted hain. Poori structure ko ek single sorted list mein flatten karo jo sirf `bottom` pointers se judi ho (sabka `next` null).

Example:
```text
5 -> 10 -> 19 -> 28
|     |     |     |
7    20    22    35
|           |     |
8          50    40
|                 |
30               45
```
Output (bottom se): `5 -> 7 -> 8 -> 10 -> 19 -> 20 -> 22 -> 28 -> 30 -> 35 -> 40 -> 45 -> 50`

#### Brute force
Saare nodes ki values ek list mein daalo, sort karo, aur ek nayi bottom-list banao. Time O(N log N), space O(N), jahan N total nodes hain. Ye nayi list banata hai, purane nodes reuse nahi karta, aur interviewer "column sorted hain" wali hint ka use dekhna chahta hai.

#### Optimal intuition
Har column ek sorted list hai, toh ye problem asal mein "k sorted lists merge karo" hai. Sabse seedha tareeka: **right se left merge karo**. Recursion se pehle `head.next` wala hissa flatten karwa lo (leap of faith: woh ek sorted bottom-list ban ke aayega), phir current column ko us result ke saath **merge two sorted lists** se jod do. Merge wahi purana dummy-node wala merge hai, bas `next` ki jagah `bottom` use karo, aur har node ka `next` null kar do.

(Agar columns bahut zyada hon toh min-heap se k-way merge karo: O(N log k). Interview mein pehle simple wala bolo, phir heap ka follow-up.)

#### Dry run
Right se merge hote hue:

| Step | Merge kya hua | Result |
|---|---|---|
| 1 | column 28 (aakhri, as is) | 28 -> 35 -> 40 -> 45 |
| 2 | column 19 + step 1 | 19 -> 22 -> 28 -> 35 -> 40 -> 45 -> 50 |
| 3 | column 10 + step 2 | 10 -> 19 -> 20 -> 22 -> 28 -> 35 -> 40 -> 45 -> 50 |
| 4 | column 5 + step 3 | 5 -> 7 -> 8 -> 10 -> 19 -> 20 -> 22 -> 28 -> 30 -> 35 -> 40 -> 45 -> 50 |

#### Java code
```java run
public class Main {
    static class Node {
        int data;
        Node next, bottom;
        Node(int data) { this.data = data; }
    }

    // Merge two bottom-linked sorted lists; every node of the result has next = null.
    static Node merge(Node a, Node b) {
        Node dummy = new Node(-1), tail = dummy;
        while (a != null && b != null) {
            Node take;
            if (a.data <= b.data) { take = a; a = a.bottom; }
            else { take = b; b = b.bottom; }
            take.next = null;
            tail.bottom = take;
            tail = take;
        }
        Node rest = (a != null) ? a : b;
        for (Node cur = rest; cur != null; cur = cur.bottom) cur.next = null;
        tail.bottom = rest;
        return dummy.bottom;
    }

    static Node flatten(Node head) {
        if (head == null || head.next == null) return head;
        Node right = flatten(head.next); // everything to the right, already flat and sorted
        return merge(head, right);
    }

    // Helper: builds one column linked through bottom and returns its top node.
    static Node column(int... vals) {
        Node top = new Node(vals[0]), cur = top;
        for (int i = 1; i < vals.length; i++) { cur.bottom = new Node(vals[i]); cur = cur.bottom; }
        return top;
    }

    static Node row(Node... tops) {
        for (int i = 0; i + 1 < tops.length; i++) tops[i].next = tops[i + 1];
        return tops[0];
    }

    static String show(Node head) {
        StringBuilder sb = new StringBuilder();
        for (Node cur = head; cur != null; cur = cur.bottom) {
            if (sb.length() > 0) sb.append(" -> ");
            sb.append(cur.data);
        }
        return sb.toString();
    }

    public static void main(String[] args) {
        Node head = row(column(5, 7, 8, 30), column(10, 20), column(19, 22, 50), column(28, 35, 40, 45));
        System.out.println(show(flatten(head)));
        Node small = row(column(2, 9), column(4, 6), column(7));
        System.out.println(show(flatten(small)));
    }
}
```

```output
5 -> 7 -> 8 -> 10 -> 19 -> 20 -> 22 -> 28 -> 30 -> 35 -> 40 -> 45 -> 50
2 -> 4 -> 6 -> 7 -> 9
```

#### Complexity
Time: O(N · k) worst case, jahan N total nodes aur k columns hain: har merge already-merged hisse ko dobara chalta hai. Space: O(k) recursion stack. Min-heap wala k-way merge O(N log k) time aur O(k) heap space leta hai.

#### Common mistakes
- Merge mein `next` ki jagah `bottom` use na karna, ya result mein `next` pointers chhod dena. Output mein sirf `bottom` chain honi chahiye, sab `next` null.
- Merge ke baad bachi hui list (`rest`) ke nodes ka `next` null na karna. Ek column head ka `next` agle column pe point karta reh jaayega.
- Left se right merge karna aur `head.next` pehle hi null kar dena. Baaki columns kho jaate hain. Pehle `head.next` ko recursion mein bhejo, phir merge karo.
- Single column (`head.next == null`) wala base case bhool jaana.
:::
