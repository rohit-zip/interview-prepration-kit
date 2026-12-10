# Behavioral III: Iterator & Mediator

Patterns ka ye aakhri chapter hai. Iterator aur Mediator dikhne mein bilkul alag hain, par dono ek hi sawaal ka jawab dete hain: **objects ek doosre ke internals jaane bina kaam kaise karein?** Iterator ye *data* ke liye karta hai. Collection andar array ho, linked list ho ya tree, caller ko farak nahi padta, wo bas `next()` bolta hai. Mediator ye *communication* ke liye karta hai. Chat ke users, runway maangti flights, form ke fields ek doosre ko nahi jaante; sab ek beech wale object se baat karte hain.

Iterator tum roz use karte ho (har for-each loop mein), isliye interview mein "Iterator kya hai" kam poochha jaata hai. Poochha ye jaata hai: "apni custom collection ka iterator likho", "fail-fast kaise banaoge", "BST iterator O(h) memory mein". Mediator LLD rounds mein chat room, elevator dispatcher aur auction jaise problems mein aata hai, aur wahan asli sawaal hota hai: "Observer se kya farak hai?" Iske baad GoF catalogue ke bache hue patterns (Visitor, Memento, Interpreter, aur Bridge/Flyweight ka recap) aayenge, phir poore track ka ek-page summary, aur aakhir mein ye ki machine-coding round mein pattern kaise chunein.

## Iterator: andar jhaanke bina ek ek element

### Intent

GoF ki definition: *aggregate (collection) ke elements ko ek ek karke access karne ka tareeka do, uski andar ki representation expose kiye bina.* Do cheezein alag ho jaati hain: **collection** (data kaise store hai) aur **traversal** (kis order mein chalna hai, abhi kahan pahunche). Traversal ki state (cursor) ek alag object mein rehti hai, isliye ek hi collection pe ek saath kai independent loops chal sakte hain.

### Problem

Payments app mein "last N transactions" rakhne hain: fixed size buffer, aur naya item aaye toh sabse purana overwrite ho jaaye. Andar ek circular array hai: `head` index, `size`, aur wrap-around ke liye `% capacity`. Ab caller ko loop chahiye. Teen options hain:

| Approach | Dikkat |
|---|---|
| Array, `head`, `size` ke getters do, caller khud `(head + i) % capacity` kare | Har caller ko wrap-around ka math aana chahiye; storage badli toh har caller tootega |
| Har baar ek `List` copy karke do | Har loop pe O(n) copy aur garbage, chahe caller ko pehle do hi chahiye hon |
| **`Iterable<T>` implement karo** | Wrap-around ek hi jagah; for-each aur streams free mein; storage kal badle toh caller untouched |

### Structure

```mermaid
classDiagram
    class Iterable {
        <<interface>>
        +iterator() Iterator
    }
    class Iterator {
        <<interface>>
        +hasNext() boolean
        +next() T
        +remove()
    }
    class RingBuffer {
        -items
        -head
        -size
        -modCount
        +add(item)
        +iterator() Iterator
    }
    class Itr {
        -visited
        -expectedModCount
        +hasNext() boolean
        +next() T
    }
    Iterable <|.. RingBuffer
    Iterator <|.. Itr
    RingBuffer ..> Itr : creates
    Client ..> Iterable
    Client ..> Iterator
```

Java mein ye pattern language ka hissa hai: `Iterable<T>` aggregate hai (ek method, `iterator()`), aur `Iterator<T>` cursor hai (`hasNext()`, `next()`, optional `remove()`). For-each loop compiler ke liye `iterator()` + `hasNext()`/`next()` ka shortcut hai ([java-06](#/topic/java-06) mein desugaring dekhi thi). Toh `Iterable` implement karte hi tumhari class for-each mein chal jaati hai. Ek chhupi hui baat: `iterator()` khud **Factory Method** hai. `ArrayList` apna `Itr` banata hai, `HashMap` ka key set apna iterator; caller ko sirf `Iterator` interface dikhta hai.

### Implementation: ring buffer

```java
import java.util.*;
import java.util.stream.*;

public class RingBufferDemo {
    // Keeps only the last `capacity` items; the oldest one is overwritten when full
    static final class RingBuffer<T> implements Iterable<T> {
        private final Object[] items;
        private int head;                       // index of the oldest element
        private int size;
        private int modCount;                   // bumped on every structural change

        RingBuffer(int capacity) {
            if (capacity <= 0) throw new IllegalArgumentException("capacity must be positive");
            items = new Object[capacity];
        }

        void add(T item) {
            int tail = (head + size) % items.length;
            items[tail] = item;
            if (size < items.length) size++;
            else head = (head + 1) % items.length;    // full: drop the oldest
            modCount++;
        }

        int size() { return size; }

        @Override public Iterator<T> iterator() {
            return new Itr();                   // a fresh cursor every time
        }

        // Inner (non-static) class: it can read the buffer's private fields
        private final class Itr implements Iterator<T> {
            private int visited = 0;            // logical position: 0 = oldest
            private final int expectedModCount = modCount;

            @Override public boolean hasNext() {
                return visited < size;          // no side effects: safe to call many times
            }

            @SuppressWarnings("unchecked")
            @Override public T next() {
                if (modCount != expectedModCount) throw new ConcurrentModificationException();
                if (!hasNext()) throw new NoSuchElementException();
                T item = (T) items[(head + visited) % items.length];   // wrap-around stays hidden in here
                visited++;
                return item;
            }
            // remove() is not overridden: Iterator's default throws UnsupportedOperationException
        }
    }

    public static void main(String[] args) {
        RingBuffer<String> recent = new RingBuffer<>(3);
        for (String txn : List.of("T1", "T2", "T3", "T4", "T5")) recent.add(txn);

        for (String txn : recent) System.out.print(txn + " ");          // external iteration via for-each
        System.out.println();                                            // T3 T4 T5

        recent.forEach(t -> System.out.print(t.toLowerCase() + " "));   // internal iteration
        System.out.println();                                            // t3 t4 t5

        // Any Iterable can become a Stream through its spliterator
        String joined = StreamSupport.stream(recent.spliterator(), false).collect(Collectors.joining(","));
        System.out.println(joined);                                      // T3,T4,T5

        try {
            for (String txn : recent) {
                if (txn.equals("T4")) recent.add("T6");                 // structural change mid-loop
            }
        } catch (ConcurrentModificationException e) {
            System.out.println("fail-fast: " + e.getClass().getSimpleName());
        }

        Iterator<String> it = recent.iterator();
        it.next();
        try {
            it.remove();
        } catch (UnsupportedOperationException e) {
            System.out.println("remove not supported: " + e.getMessage());   // remove
        }
    }
}
```

Output:

```text
T3 T4 T5
t3 t4 t5
T3,T4,T5
fail-fast: ConcurrentModificationException
remove not supported: remove
```

Kya dhyan dena hai:

- **Har `iterator()` call pe naya object.** Cursor iterator mein hai, collection mein nahi. Isliye do nested loops ek doosre ka cursor nahi khaate.
- **Inner (non-static) class** `Itr` buffer ke private fields seedha padh leta hai. Isse encapsulation nahi toot-ta: iterator collection ka hi hissa hai, bahar sirf `Iterator<T>` type dikhta hai.
- **`hasNext()` side-effect free hai.** 5 baar call karo, cursor nahi hilta.
- **Khatam hone pe `next()` `NoSuchElementException` deta hai, `null` nahi.** `null` ek valid element bhi ho sakta hai.
- **Fail-fast**: `modCount` har structural change pe badhta hai. Iterator banate waqt uski copy `expectedModCount` mein jaati hai, aur har `next()` pe dono compare hote hain. `ArrayList` aur `HashMap` mein yahi trick hai.
- **`remove()` override nahi kiya.** Java 8 se `Iterator.remove()` default method hai jo `UnsupportedOperationException("remove")` phenkta hai (output ki aakhri line mein wahi `"remove"` message). Read-only traversal ke liye yahi sahi hai.

### Iterator ka contract

Custom iterator likhte waqt interviewer inhi rules pe pakadta hai:

| Method | Rule | Toda toh kya hoga |
|---|---|---|
| `hasNext()` | Sirf poochta hai, state nahi badalta; baar baar call karna safe | Elements chupchaap skip honge (Trap 2) |
| `next()` | Agla element deta hai; khatam hone pe `NoSuchElementException` | `null` lautaya toh "null element" aur "khatam" mein farak nahi bachega |
| `remove()` | Optional. Har `next()` ke baad max ek baar, warna `IllegalStateException`. Support nahi toh `UnsupportedOperationException` | Galat element hatega ya structure corrupt hoga |
| `iterator()` (Iterable ka) | Har call pe naya iterator jo shuru se chale | Doosra loop khaali chalega (Trap 1) |

### `remove()` support aur AbstractCollection ka fayda

Ab ek collection jahan loop ke beech hatana zaroori hai: playlist jisme se ads nikaalne hain. Singly linked list pe `remove()` ke liye iterator ko yaad rakhna padta hai ki last returned node kaunsa tha aur usse pehle kaunsa.

```java
import java.util.*;

public class PlaylistDemo {
    // Implement iterator() + size(), and AbstractCollection gives contains, toString,
    // remove(Object), removeIf, stream()... all built on top of our iterator
    static final class Playlist<T> extends AbstractCollection<T> {
        private static final class Node<T> {
            final T value;
            Node<T> next;
            Node(T value) { this.value = value; }
        }

        private Node<T> head, tail;
        private int size;
        private int modCount;

        @Override public boolean add(T value) {
            Node<T> node = new Node<>(Objects.requireNonNull(value));
            if (head == null) head = node; else tail.next = node;
            tail = node;
            size++;
            modCount++;
            return true;
        }

        @Override public int size() { return size; }

        @Override public Iterator<T> iterator() {
            return new Iterator<>() {
                private Node<T> next = head;          // node the next call to next() returns
                private Node<T> lastReturned;         // null before next() and right after remove()
                private Node<T> beforeLast;           // predecessor of lastReturned (null = it was head)
                private int expectedModCount = modCount;

                @Override public boolean hasNext() { return next != null; }

                @Override public T next() {
                    checkForComodification();
                    if (next == null) throw new NoSuchElementException();
                    if (lastReturned != null) beforeLast = lastReturned;   // after a remove() it stays put
                    lastReturned = next;
                    next = next.next;
                    return lastReturned.value;
                }

                @Override public void remove() {
                    if (lastReturned == null) throw new IllegalStateException("next() must come before remove()");
                    checkForComodification();
                    if (beforeLast == null) head = next; else beforeLast.next = next;   // unlink
                    if (lastReturned == tail) tail = beforeLast;
                    lastReturned = null;                                 // one remove() per next()
                    size--;
                    expectedModCount = ++modCount;                       // our own change is legal
                }

                private void checkForComodification() {
                    if (modCount != expectedModCount) throw new ConcurrentModificationException();
                }
            };
        }
    }

    public static void main(String[] args) {
        Playlist<String> songs = new Playlist<>();
        songs.addAll(List.of("ad:recharge", "Kesariya", "ad:pizza", "Tum Hi Ho", "ad:loan"));

        Iterator<String> it = songs.iterator();
        while (it.hasNext()) {
            if (it.next().startsWith("ad:")) it.remove();                // safe removal while iterating
        }
        System.out.println(songs + " size=" + songs.size());             // [Kesariya, Tum Hi Ho] size=2

        songs.add("ad:shoes");
        songs.removeIf(s -> s.startsWith("ad:"));                        // free: uses our iterator's remove()
        System.out.println(songs.contains("Kesariya") + " " + songs.stream().count());   // true 2

        Iterator<String> again = songs.iterator();
        try {
            again.remove();                                              // no next() yet
        } catch (IllegalStateException e) {
            System.out.println(e.getMessage());                          // next() must come before remove()
        }
    }
}
```

Teen points:

- `remove()` ek chhoti state machine hai. `lastReturned` sirf `next()` set karta hai aur `remove()` usse clear karta hai. Isi se "next ke bina remove" aur "do baar remove" dono `IllegalStateException` dete hain, bilkul JDK ki tarah.
- Iterator ka apna `remove()` bhi `modCount` badhata hai, par saath mein `expectedModCount` sync kar leta hai. Isliye **iterator se remove legal hai, aur loop ke beech collection ka seedha remove CME deta hai.**
- `extends AbstractCollection` karke sirf `iterator()` + `size()` likhe (aur `add`, kyunki default `add` `UnsupportedOperationException` deta hai). Badle mein `contains`, `toString`, `remove(Object)`, `addAll`, `removeIf`, `stream()` sab free mile, aur sab tumhare iterator pe bane hain. Ye Template Method hai ([lld-10](#/topic/lld-10)): skeleton JDK ka, ek step tumhara. List ke liye `AbstractList` (`get` + `size`) isse bhi zyada deta hai, `modCount` field samet.

### Fail-fast: guarantee nahi, best effort

Fail-fast check **single-thread bugs** jaldi pakadne ke liye hai, concurrency ka solution nahi. Hamara `modCount` ek plain `int` hai (volatile nahi), toh doosre thread ka change dikhe ya na dikhe, koi guarantee nahi. Upar wale demo mein bhi agar `add` aakhri element (`T5`) pe hota, toh `hasNext()` false deta aur koi exception nahi aata; `ArrayList` ka "second-last element" wala case yahi hai ([java-06](#/topic/java-06)).

Concurrent access ke liye alag design chahiye: `CopyOnWriteArrayList` ke iterators **snapshot** pe chalte hain (CME kabhi nahi, par unka `remove()` `UnsupportedOperationException` deta hai), aur `ConcurrentHashMap` ke iterators **weakly consistent** hain (CME nahi, beech ke changes dikh bhi sakte hain, nahi bhi). Teeno ka poora comparison [java-09](#/topic/java-09) mein, concurrent collections [mt-09](#/topic/mt-09) mein.

### Internal vs external iteration

**External**: loop caller chalata hai (`Iterator`, for-each). **Internal**: caller sirf kaam (lambda) deta hai aur loop collection khud chalata hai (`Iterable.forEach`, streams).

| | External (`Iterator`, for-each) | Internal (`forEach`, streams) |
|---|---|---|
| Loop kiske haath mein | Caller | Collection / stream |
| Beech mein rukna | `break` / `return` | `forEach` mein `break` nahi; streams mein `findFirst`, `anyMatch`, `takeWhile` short-circuit karte hain |
| Do sources ek saath (merge, zip) | Aasaan: do iterators, dono ko apni marzi se aage badhao | Mushkil |
| Checked exception | Normal `try/catch` | Lambda checked exception bahar nahi phenk sakta |
| Parallelism | Khud karo | `parallel()` (splitting library karti hai) |

Rule of thumb: simple "har element pe ye karo" ke liye internal (padhne mein saaf). Pause, resume, lockstep ya stateful traversal ke liye external. Neeche merge wala example dekho.

### Lazy aur infinite iterators

Iterator ka sabse underrated fayda: values **tab banti hain jab maangi jaayein**. Collection memory mein hona zaroori hi nahi.

```java
import java.util.*;
import java.util.stream.*;

public class LazyIterators {
    // 1. A range: O(1) memory, values are computed on demand
    record Range(int from, int toExclusive, int step) implements Iterable<Integer> {
        Range {
            if (step <= 0) throw new IllegalArgumentException("step must be positive");
        }

        @Override public Iterator<Integer> iterator() {
            return new Iterator<>() {
                private int current = from;
                @Override public boolean hasNext() { return current < toExclusive; }
                @Override public Integer next() {
                    if (!hasNext()) throw new NoSuchElementException();
                    int value = current;
                    current += step;
                    return value;
                }
            };
        }
    }

    // 2. An infinite iterator: hasNext() is always true, the caller decides when to stop
    static Iterator<String> orderIds(String prefix) {
        return new Iterator<>() {
            private long seq = 1;
            @Override public boolean hasNext() { return true; }
            @Override public String next() { return prefix + "-" + seq++; }
        };
    }

    // 3. In-order iterator over a BST: the "paused recursion" from the DSA BST chapter
    static final class Bst<T extends Comparable<T>> implements Iterable<T> {
        private static final class Node<T> {
            final T value;
            Node<T> left, right;
            Node(T value) { this.value = value; }
        }
        private Node<T> root;

        void insert(T value) { root = insert(root, value); }
        private Node<T> insert(Node<T> node, T value) {
            if (node == null) return new Node<>(value);
            if (value.compareTo(node.value) < 0) node.left = insert(node.left, value);
            else node.right = insert(node.right, value);
            return node;
        }

        @Override public Iterator<T> iterator() {
            return new Iterator<>() {
                private final Deque<Node<T>> stack = new ArrayDeque<>();
                { pushLeftSpine(root); }                    // O(h) memory, not O(n)

                private void pushLeftSpine(Node<T> node) {
                    for (; node != null; node = node.left) stack.push(node);
                }
                @Override public boolean hasNext() { return !stack.isEmpty(); }
                @Override public T next() {
                    if (stack.isEmpty()) throw new NoSuchElementException();
                    Node<T> node = stack.pop();
                    pushLeftSpine(node.right);              // the next smaller values live here
                    return node.value;
                }
            };
        }
    }

    // External iteration: walk two sorted sources in lockstep (forEach cannot do this)
    static List<Integer> mergeSorted(Iterator<Integer> a, Iterator<Integer> b) {
        List<Integer> out = new ArrayList<>();
        Integer x = a.hasNext() ? a.next() : null;
        Integer y = b.hasNext() ? b.next() : null;
        while (x != null || y != null) {
            if (y == null || (x != null && x <= y)) {
                out.add(x);
                x = a.hasNext() ? a.next() : null;
            } else {
                out.add(y);
                y = b.hasNext() ? b.next() : null;
            }
        }
        return out;
    }

    public static void main(String[] args) {
        for (int x : new Range(0, 10, 3)) System.out.print(x + " ");
        System.out.println();                                               // 0 3 6 9

        Iterator<String> ids = orderIds("ORD");
        for (int i = 0; i < 3; i++) System.out.print(ids.next() + " ");
        System.out.println();                                               // ORD-1 ORD-2 ORD-3

        // The stream version of an infinite source: always put limit()/takeWhile() on it
        System.out.println(Stream.iterate(1, n -> n * 2).limit(6).toList());   // [1, 2, 4, 8, 16, 32]

        Bst<Integer> tree = new Bst<>();
        for (int v : List.of(50, 30, 70, 20, 40, 60, 80)) tree.insert(v);
        Iterator<Integer> sorted = tree.iterator();
        System.out.println(sorted.next() + " " + sorted.next());            // 20 30  (stopped early)

        System.out.println(mergeSorted(new Range(1, 8, 3).iterator(), tree.iterator()));
        // [1, 4, 7, 20, 30, 40, 50, 60, 70, 80]
    }
}
```

- `Range(0, 1_000_000_000, 1)` bhi O(1) memory leta hai. Wahi values list mein bharte toh ek arab boxed `Integer` objects aur unka reference array, yaani kai GB.
- Infinite iterator mein `hasNext()` hamesha `true` hai. Rukne ki zimmedari caller ki hai (`limit`, counter, `takeWhile`). Bhool gaye toh program kabhi khatam nahi hoga (Trap 4).
- BST iterator wahi "controlled inorder" hai jo [DSA: BST](#/topic/dsa-13) mein LeetCode 173 ke liye dekha tha: stack mein sirf left spine, memory O(h), har `next()` amortised O(1). Yahan wo generic `Iterable<T>` ban gaya, toh for-each mein bhi chalega.
- `mergeSorted` external iteration ki asli taakat hai: do sources haath mein, jo chhota ho usse aage badhao. Isi idea pe LeetCode ke iterator-design sawaal bane hain, jaise [Peeking Iterator](https://leetcode.com/problems/peeking-iterator/) (ek element aage dekhna) aur [Flatten Nested List Iterator](https://leetcode.com/problems/flatten-nested-list-iterator/) (stack se nested structure lazily kholna).

### Spliterator aur streams, ek paragraph mein

`Spliterator` (Java 8) "splittable iterator" hai, streams isi pe chalte hain. Iske teen kaam hain: `tryAdvance(action)` ek element process karta hai (hasNext + next ek call mein), `trySplit()` bacha hua kaam do hisson mein todta hai taaki parallel stream doosre thread ko de sake, aur `characteristics()` batata hai ki source `SIZED`, `ORDERED`, `SORTED`, `DISTINCT`, `NONNULL`, `IMMUTABLE` waghera hai, jisse library optimise karti hai. `Iterable` ka default `spliterator()` tumhare iterator ko `Spliterators.spliteratorUnknownSize(iterator(), 0)` mein lapet deta hai, aur `StreamSupport.stream(iterable.spliterator(), false)` se kisi bhi `Iterable` ka stream ban jaata hai (ring buffer demo mein kiya). Par size unknown hai, toh split bahut kharab hota hai aur `parallel()` ka fayda kam. `Collection` ka default `Spliterators.spliterator(this, 0)` size jaanta hai. Machine coding mein custom `Spliterator` almost kabhi nahi likhna padta.

### Real examples

- **JDK**: har `Collection` ka `iterator()`; `ListIterator` (dono directions, `set`, `add`); `Scanner implements Iterator<String>`; `BufferedReader.lines()` aur `Files.lines()` (lazy streams); `DirectoryStream`, jo jaan-boojh ke single-use `Iterable` hai: doosri baar `iterator()` maango toh `IllegalStateException` milta hai, chupchaap khaali loop nahi.
- **Spring / libraries**: Spring Data ka `Slice`/`Page` `Streamable` extend karta hai, jo `Iterable` hai, isliye `for (User u : page)` chalta hai. Kafka ka `ConsumerRecords` `Iterable<ConsumerRecord<K, V>>` hai. JDBC `ResultSet` `Iterator` implement nahi karta, par idea wahi hai: cursor, `next()`, andar ka buffering chhupa hua.

### Kab use karo, kab nahi

- **Use karo** jab structure list nahi hai (tree, ring, grid, graph, paged API), jab data bada ya infinite hai aur lazy chahiye, ya jab order custom hai (in-order, round-robin, spiral, priority).
- **Mat likho** jab andar already ek `List`/`Map` hai. Bas `List.copyOf(...)` ya `Collections.unmodifiableList(...)` lautao ([lld-01](#/topic/lld-01) wali encapsulation), ya andar wali collection ka iterator forward karo. Machine coding mein custom iterator ka code time khaata hai; tabhi likho jab wo kuch chhupa raha ho.

::: warn
Agar andar ki list ka iterator seedha bahar diya (`return list.iterator();`), toh `it.remove()` se bahar wala tumhari list badal sakta hai aur invariant tod sakta hai. Read-only chahiye toh `Collections.unmodifiableList(list).iterator()` do.
:::

### Pitfalls

1. `Iterable.iterator()` mein `return this` (single-use iterable): doosra loop kuch nahi karta (Trap 1).
2. `hasNext()` mein cursor aage badhana: elements skip (Trap 2). Lookahead chahiye toh ek buffered `peeked` field rakho jo sirf khaali hone pe fill ho.
3. Khatam hone pe `null` lautana `NoSuchElementException` ki jagah.
4. Loop ke beech collection ka seedha `add`/`remove`: CME, ya usse bhi bura, chupchaap skip ([java-06](#/topic/java-06)).
5. Iterator ko threads ke beech share karna. Iterator thread-safe nahi hota, aur fail-fast koi lock nahi hai.
6. Infinite iterator/stream pe `toList()` ya `count()` bina `limit`/`takeWhile` ke.

### Machine-coding mein Iterator

- **Parking lot** ([lld-m01](#/topic/lld-m01)): `ParkingFloor implements Iterable<ParkingSpot>`, toh andar spots 2D grid mein hon ya type-wise maps mein, `for (ParkingSpot s : floor)` wahi rehta hai.
- **Turn order** ([Snake & Ladder](#/topic/lld-m06), [Tic-Tac-Toe](#/topic/lld-m07)): players ka round-robin. Sabse simple tareeka `Deque` rotation hai (`poll` karo, chal ke wapas `offer` karo). Jab "skip turn" ya "reverse direction" jaise rules aayein, tab ek custom `Iterator<Player>` un rules ko ek jagah rakhta hai.
- **Paged ya badi sources**: logs padhna, API pages, DB batches. Ek iterator jo next page tabhi fetch kare jab current khatam ho, caller ke liye sab ek seedhi list jaisa dikhta hai.

## Mediator: sabki baat ek beech wale ke through

### Intent

GoF: *ek object define karo jo encapsulate kare ki objects ka ek set aapas mein kaise interact karta hai. Mediator loose coupling laata hai, kyunki objects ek doosre ko seedha refer nahi karte, aur unka interaction alag se badla ja sakta hai.* Jo objects mediator se baat karte hain unhe GoF **colleagues** kehta hai.

### Problem

Office chat ke 4 users. Agar har user baaki sab ko seedha message bheje, toh har user ke paas baaki sab ke references chahiye: n users mein n(n-1)/2 rishte. Upar se rules: muted user message nahi bhej sakta, naya user aaye toh sabko khabar, private message sirf room ke andar. Ye rules kahan likhoge? Har user class mein copy, aur naya rule (slow mode, profanity filter) = har jagah badlav.

```mermaid
flowchart LR
    subgraph noHub["Bina mediator: har koi har kisi ko jaanta hai"]
        A1[Asha] --- B1[Ravi]
        A1 --- C1[Meera]
        A1 --- D1[Kabir]
        B1 --- C1
        B1 --- D1
        C1 --- D1
    end
    subgraph hub["Mediator ke saath: sab sirf room ko jaante hain"]
        A2[Asha] --- R((ChatRoom))
        B2[Ravi] --- R
        C2[Meera] --- R
        D2[Kabir] --- R
    end
```

Mediator ke saath rishte n(n-1)/2 se n ho jaate hain, aur saare coordination rules ek class mein aa jaate hain.

### Structure

```mermaid
classDiagram
    class ChatMediator {
        <<interface>>
        +join(p)
        +send(from, text)
        +sendPrivate(from, toName, text)
    }
    class ChatRoom {
        -Map members
        -Set muted
        +mute(name)
    }
    class Participant {
        -String name
        -ChatMediator room
        +say(text)
        +whisper(to, text)
        +receive(from, text)
    }
    ChatMediator <|.. ChatRoom
    Participant --> ChatMediator : talks only to
    ChatRoom o-- Participant : members
```

### Implementation 1: chat room

```java
import java.util.*;

public class ChatRoomDemo {
    // The mediator contract: the only thing a participant knows about the rest of the room
    interface ChatMediator {
        void join(Participant p);
        void send(Participant from, String text);
        void sendPrivate(Participant from, String toName, String text);
    }

    // Colleague: holds a reference to the mediator, never to other participants
    static final class Participant {
        private final String name;
        private ChatMediator room;

        Participant(String name) { this.name = Objects.requireNonNull(name); }

        void enter(ChatMediator room) {
            this.room = Objects.requireNonNull(room);
            room.join(this);
        }

        void say(String text)                   { room().send(this, text); }
        void whisper(String to, String text)    { room().sendPrivate(this, to, text); }

        void receive(String from, String text) {
            System.out.println("  [" + name + "] " + from + ": " + text);
        }

        String name() { return name; }

        private ChatMediator room() {
            if (room == null) throw new IllegalStateException(name + " is not in a room");
            return room;
        }
    }

    // Concrete mediator: every routing rule lives here, in one place
    static final class ChatRoom implements ChatMediator {
        private final Map<String, Participant> members = new LinkedHashMap<>();
        private final Set<String> muted = new HashSet<>();

        @Override public void join(Participant p) {
            if (members.putIfAbsent(p.name(), p) != null) {
                throw new IllegalArgumentException("name taken: " + p.name());
            }
            deliverToAllExcept(p, "system", p.name() + " joined");
        }

        @Override public void send(Participant from, String text) {
            if (muted.contains(from.name())) {
                from.receive("system", "you are muted");            // feedback only to the sender
                return;
            }
            deliverToAllExcept(from, from.name(), text);
        }

        @Override public void sendPrivate(Participant from, String toName, String text) {
            Participant to = members.get(toName);
            if (to == null) {
                from.receive("system", "no user called " + toName);
                return;
            }
            to.receive(from.name() + " (private)", text);
        }

        void mute(String name) { muted.add(name); }                  // a moderator action

        private void deliverToAllExcept(Participant sender, String fromLabel, String text) {
            for (Participant p : List.copyOf(members.values())) {   // snapshot: safe if someone leaves mid-loop
                if (p != sender) p.receive(fromLabel, text);
            }
        }
    }

    public static void main(String[] args) {
        ChatRoom room = new ChatRoom();
        Participant asha = new Participant("Asha");
        Participant ravi = new Participant("Ravi");
        Participant meera = new Participant("Meera");

        System.out.println("joins:");
        asha.enter(room);
        ravi.enter(room);
        meera.enter(room);

        System.out.println("broadcast:");
        asha.say("standup in 5 min");

        System.out.println("private + unknown user:");
        ravi.whisper("Meera", "join from your phone?");
        ravi.whisper("Kabir", "hello?");

        System.out.println("muted:");
        room.mute("Meera");
        meera.say("spam spam");
    }
}
```

Output:

```text
joins:
  [Asha] system: Ravi joined
  [Asha] system: Meera joined
  [Ravi] system: Meera joined
broadcast:
  [Ravi] Asha: standup in 5 min
  [Meera] Asha: standup in 5 min
private + unknown user:
  [Meera] Ravi (private): join from your phone?
  [Ravi] system: no user called Kabir
muted:
  [Meera] system: you are muted
```

- `Participant` ke paas sirf `ChatMediator` ka reference hai. Asha ko nahi pata room mein kaun kaun hai. Isliye participant ko test karne ke liye ek fake mediator kaafi hai.
- Saare rules (unique naam, join announcement, mute, unknown user ka feedback) `ChatRoom` mein hain. Kal "slow mode" ya "links block karo" aaye toh sirf `ChatRoom` badlegi, `Participant` nahi.
- `deliverToAllExcept` `List.copyOf` pe loop karta hai. Agar koi `receive` ke andar room chhod de toh live map pe loop CME deta (Trap 5).
- Real chat server mein `members` `ConcurrentHashMap` hoga aur delivery har user ki queue se async hogi. Interview mein ye bolna kaafi hai; demo single-threaded rakho.

### Implementation 2: air-traffic control

Chat mostly routing hai. Mediator ka doosra roop zyada dilchasp hai: ek **shared resource ka coordinator**. Flights ek doosre se baat nahi karti ("tum pehle utro"); sab tower se baat karti hain, aur tower runway, queue aur priority ke rules rakhta hai.

```java
import java.util.*;

public class ControlTowerDemo {
    interface ControlTower {
        void requestLanding(Flight flight);
        void runwayVacated(Flight flight);
    }

    // Flights never talk to each other; they only talk to the tower
    static final class Flight {
        private final String code;
        private final boolean emergency;
        private final ControlTower tower;

        Flight(String code, boolean emergency, ControlTower tower) {
            this.code = code;
            this.emergency = emergency;
            this.tower = tower;
        }

        void approach()                    { tower.requestLanding(this); }
        void landedAndTaxiedOff()          { tower.runwayVacated(this); }
        void clearedToLand(String runway)  { System.out.println(code + ": cleared to land on " + runway); }
        void hold(int position)            { System.out.println(code + ": holding, position " + position); }
        boolean emergency()                { return emergency; }
        @Override public String toString() { return code; }
    }

    // The mediator owns the shared resource (runways) and the coordination rules
    static final class Tower implements ControlTower {
        private final Deque<String> freeRunways;
        private final Deque<Flight> holding = new ArrayDeque<>();
        private final Map<Flight, String> onRunway = new HashMap<>();

        Tower(String... runways) { freeRunways = new ArrayDeque<>(List.of(runways)); }

        @Override public void requestLanding(Flight f) {
            String runway;
            int position = 0;
            synchronized (this) {                                   // decide under the lock...
                runway = freeRunways.poll();
                if (runway != null) {
                    onRunway.put(f, runway);
                } else if (f.emergency()) {
                    holding.offerFirst(f);                          // rule: emergencies jump the queue
                    position = 1;
                } else {
                    holding.offerLast(f);
                    position = holding.size();
                }
            }
            if (runway != null) f.clearedToLand(runway);            // ...call colleagues outside it
            else f.hold(position);
        }

        @Override public void runwayVacated(Flight f) {
            String runway;
            Flight next;
            synchronized (this) {
                runway = onRunway.remove(f);
                if (runway == null) throw new IllegalStateException(f + " is not on a runway");
                next = holding.pollFirst();
                if (next != null) onRunway.put(next, runway);
                else freeRunways.offer(runway);
            }
            if (next != null) next.clearedToLand(runway);
        }
    }

    public static void main(String[] args) {
        Tower tower = new Tower("09L");
        Flight first = new Flight("AI101", false, tower);
        Flight second = new Flight("6E202", false, tower);
        Flight medical = new Flight("QP303", true, tower);

        first.approach();
        second.approach();
        medical.approach();              // arrives last, but it is an emergency
        first.landedAndTaxiedOff();
        medical.landedAndTaxiedOff();
    }
}
```

Output:

```text
AI101: cleared to land on 09L
6E202: holding, position 1
QP303: holding, position 1
QP303: cleared to land on 09L
6E202: cleared to land on 09L
```

- "Emergency pehle" ek rule hai jo **sirf tower** mein likha hai. Kal "fuel kam ho toh pehle" ya "do runways, heavy aircraft sirf lambe runway pe" aaye, toh bhi `Flight` untouched rahegi.
- Mediator coordination ka ek natural **lock point** hai: runway aur queue ka state ek hi jagah hai, toh ek lock kaafi. Par dhyan do: decision lock ke andar liya, aur colleagues ke callbacks (`clearedToLand`, `hold`) lock ke **bahar** call kiye. Lock ke andar callback dheema chala toh baaki saari flights us lock pe atki rahengi; aur callback koi doosra lock pakde jo koi aur thread tower ke lock ke saath maang raha ho, toh deadlock ([mt-11](#/topic/mt-11)). Alien method ko lock ke andar call na karna general rule hai.
- Ye chat se alag hai: tower broadcast nahi karta, wo **decide** karta hai ki kis colleague ko kya karna hai. Observer se farak samajhne ke liye yahi example yaad rakho.

### Aur kahan dikhta hai

- **UI forms / dialogs** (GoF ka original example): "billing address same hai" checkbox shipping fields disable karta hai, country badalne pe state list aur pincode validation badalti hai, submit tabhi enable jab sab valid ho. Har widget sirf `form.changed(this)` bolta hai; kaunsa field kisko affect karta hai, ye form mediator jaanta hai.
- **Auction house**: bidders ek doosre ko nahi jaante. Auction bid validate karta hai (current se kam se kam increment zyada), purane highest bidder ko "outbid" batata hai, aur deadline pe auction band karta hai.
- **Spring MVC `DispatcherServlet`**: ise front controller kehte hain, par andar ka role mediator jaisa hai. `HandlerMapping`, `HandlerAdapter`, `ViewResolver`, exception resolvers ek doosre ko nahi jaante; `DispatcherServlet` unhe sahi order mein chalata hai.
- **Game object** (Chess, Tic-Tac-Toe): player doosre player ko call nahi karta. `Game` turn, board aur win-check coordinate karta hai.

### Mediator vs Observer vs Facade

Interview ka favourite sawaal. Teeno mein "beech mein ek object" hai, par kaam alag hai:

| | Observer | Mediator | Facade |
|---|---|---|---|
| Shape | One-to-many: ek subject, kai subscribers | Many-to-many ko hub-and-spoke mein badalta hai | Client → facade → subsystem |
| Decision kaun leta hai | Har subscriber khud; subject ko nahi pata wo kya karenge | Mediator: kisko, kab, kya karna hai | Koi nahi; facade sirf simplify/forward karta hai |
| Kaun kisko jaanta hai | Subject sirf listener interface jaanta hai | Colleagues mediator ko, mediator colleagues aur unke roles ko | Subsystem classes facade ko nahi jaanti |
| Direction | Ek taraf (subject → observers) | Do taraf (colleague ↔ mediator) | Ek taraf (bahar se andar) |
| Category | Behavioral | Behavioral | Structural |
| Example | Order placed → email, SMS, analytics | Runway allocation, chat moderation, form fields | `BookingService.book()` jo seat, payment, ticket services ko chalata hai |

Short mein: **Observer broadcast hai, Mediator directed coordination hai, Facade bahar walon ke liye ek simple darwaza hai.** Dono behavioral patterns aksar saath aate hain. Colleagues mediator ko observer-style events bhejte hain, aur mediator decide karta hai ki aage kya ho. GoF khud ye combination suggest karta hai.

### Event bus aur command bus: mediator jaise

Spring mein `ApplicationEventPublisher.publishEvent(event)` karo, aur koi bhi bean `@EventListener` method se sun le. Publisher ko listeners ka pata nahi, listeners ko publisher ka. Topology mediator jaisi hai (sab ek hub se jude hain, Spring ka event multicaster), par semantics observer / pub-sub wale hain: hub koi decision nahi leta, event type se match hone wale har listener ko event de deta hai. Isliye ise "mediator" sirf loosely keh sakte ho. Interview mein do baatein kaam aati hain:

1. Default mein `@EventListener` **synchronous** chalta hai, publisher ke hi thread mein (aur uske transaction ke andar). Listener ka exception `publishEvent` se bahar publisher tak aata hai (Trap 6). Async chahiye toh `@Async` (+ `@EnableAsync`).
2. `@TransactionalEventListener` (default phase `AFTER_COMMIT`) listener ko transaction commit hone ke baad chalata hai. Transaction active hi na ho toh by default listener chalta hi nahi, jab tak `fallbackExecution = true` na ho.

**Command bus** (CQRS style, jaise Axon Framework ka `CommandBus`) mediator ke zyada kareeb hai: har command **exactly ek** handler tak route hoti hai, aur sender handler ko nahi jaanta. Routing ek decision hai, broadcast nahi. .NET ki popular library MediatR ka naam isi idea se aaya hai.

### God mediator ka khatra

Mediator coupling ko colleagues se nikaal ke ek jagah rakh deta hai, aur wo jagah dheere dheere moti ho jaati hai. 2000 line ka `ChatRoomManager` jisme moderation, billing, analytics, notifications sab hai, wahi god class hai jisse [lld-01](#/topic/lld-01) mein bachna seekha tha. Bachav:

- **Ek mediator per context**, ek global nahi: har room ka apna `ChatRoom`, har dialog ka apna form mediator.
- **Colleague ka apna data, colleague ka apna rule.** "Flight ka fuel kitna bacha" `Flight` jaane; tower sirf order decide kare (Information Expert).
- **Rules ko policies mein nikaalo**: `LandingPriorityPolicy`, `MessageFilter` (Strategy / Chain of Responsibility). Mediator unhe sirf call kare.
- Warning sign: mediator mein `if (colleague instanceof X)` ki lambi chain, ya har naya feature mediator mein hi jaana.

### Kab use karo, kab nahi

- **Use karo** jab kai objects ek doosre ki state pe react karte hain aur rishte many-to-many ban rahe hain, ya jab coordination rules (priority, mute, enable/disable) ek jagah dikhne chahiye.
- **Mat lagao** jab sirf do objects hain (seedha call karo), ya jab bas "X hua, sabko batao" hai aur koi coordination nahi (woh Observer hai).

### Pitfalls

1. **Re-entrancy**: mediator broadcast kar raha hai, colleague callback ke andar room chhod deta hai ya wapas message bhejta hai. Live collection pe loop CME deta hai, ya chupchaap kisi ko skip karta hai (Trap 5). Snapshot pe loop karo ya `CopyOnWriteArrayList` lo.
2. **Echo loops**: do auto-reply bots ek doosre ko jawab dete rahe toh recursion `StackOverflowError` tak jaayegi. Delivery queue mein daal doge toh stack overflow ki jagah infinite loop milega. Asli fix ek rule hai: bots, bots ko reply nahi karte, ya har message pe hop count / TTL.
3. **Lock ke andar callbacks** call karna (upar ATC wala point).
4. **Leaks**: mediator colleagues ke references pakde rehta hai. `leave()` / unregister bhoole toh objects kabhi GC nahi honge.

### Machine-coding mein Mediator

- **Elevator** ([lld-m02](#/topic/lld-m02)): floor buttons elevators ko nahi jaante. `ElevatorController` request leta hai aur car choose karta hai; kaunsi car, ye ek scheduling Strategy ho sakti hai jo controller ke andar plug hoti hai.
- **Pub-Sub queue** ([lld-m11](#/topic/lld-m11)): broker publishers aur subscribers ke beech hai. Topology mediator ki, delivery semantics observer ke.
- **Cab booking** ([lld-m14](#/topic/lld-m14)), **food delivery** ([lld-m15](#/topic/lld-m15)): rider/customer aur driver/partner ek doosre ko seedha nahi dhoondhte; matcher ya dispatcher coordinate karta hai.
- **Games** ([lld-m06](#/topic/lld-m06), [lld-m07](#/topic/lld-m07), [lld-m08](#/topic/lld-m08)): `Game` object players, board aur turn ke beech ka mediator hai.
- Standalone sawaal jaise "chat room design karo" ya "auction system" mein ye seedha central pattern hai.

::: interview
"Mediator aur Observer mein farak?" Strong answer: "Observer one-to-many broadcast hai: subject ko nahi pata subscribers kya karenge, har subscriber khud decide karta hai. Mediator many-to-many coupling ko ek hub mein le aata hai aur **decision bhi wahi leta hai**, jaise ATC tower decide karta hai kaunsi flight utregi. Dono saath bhi chalte hain: colleagues mediator ko events bhejte hain. Risk ye hai ki mediator god class ban jaaye, toh main use per context rakhta hoon aur rules ko policies mein nikaalta hoon."
:::

## The rest of the GoF catalogue

GoF mein 23 patterns hain: 5 creational, 7 structural, 11 behavioral. Is track mein 18 detail mein ho gaye. Bache hue paanch interview mein kam aate hain, par naam aur ek example pata hona chahiye, taaki "aur kaunse patterns jaante ho?" pe tum atko nahi.

### Visitor: naya operation, purani classes untouched

**Intent**: ek object structure ke elements pe naya operation jodo, un elements ki classes badle bina.

Problem: cart mein `Book`, `Phone`, `Grocery` hain, aur operations badhte ja rahe hain: tax, shipping, export, discount. Har operation ke liye har class mein ek method jodna padega. Visitor har operation ko ek alag class mein rakhta hai. Trick **double dispatch** hai: `item.accept(visitor)` pehla dynamic dispatch item ki actual class pe karta hai, aur `accept` ke andar `visitor.visit(this)` mein `this` ka static type concrete hai (`Book`), toh compiler sahi overload chunta hai. Seedha `visitor.visit(item)` likhte (jab `item` ka declared type `CartItem` ho) toh overload compile time pe isi static type se chuna jaata: yahan `visit(CartItem)` hai hi nahi, toh compile error, aur hota toh har item pe wahi generic version chalta (Trap 7).

```java
import java.util.*;

public class VisitorDemo {
    // Classic GoF visitor: one visit() overload per element type
    interface CartVisitor<R> {
        R visit(Book b);
        R visit(Phone p);
        R visit(Grocery g);
    }

    interface CartItem {
        <R> R accept(CartVisitor<R> v);
    }

    record Book(String title, long price) implements CartItem {
        public <R> R accept(CartVisitor<R> v) { return v.visit(this); }   // 'this' is a Book here
    }

    record Phone(String model, long price) implements CartItem {
        public <R> R accept(CartVisitor<R> v) { return v.visit(this); }
    }

    record Grocery(String name, long pricePerKg, int kg) implements CartItem {
        public <R> R accept(CartVisitor<R> v) { return v.visit(this); }
    }

    // A new operation = a new visitor class; the item classes are not touched
    static final class TaxVisitor implements CartVisitor<Long> {        // rates are illustrative
        public Long visit(Book b)    { return 0L; }
        public Long visit(Phone p)   { return p.price() * 18 / 100; }
        public Long visit(Grocery g) { return g.pricePerKg() * g.kg() * 5 / 100; }
    }

    static final class ShippingVisitor implements CartVisitor<Long> {
        public Long visit(Book b)    { return 40L; }
        public Long visit(Phone p)   { return 0L; }                     // free for electronics
        public Long visit(Grocery g) { return 20L * g.kg(); }
    }

    // Modern Java: sealed type + exhaustive pattern switch, no accept() boilerplate
    sealed interface Item permits Pen, Laptop {}
    record Pen(long price) implements Item {}
    record Laptop(long price, boolean refurbished) implements Item {}

    static long tax(Item item) {
        return switch (item) {
            case Pen p -> p.price() * 12 / 100;
            case Laptop l when l.refurbished() -> l.price() * 5 / 100;
            case Laptop l -> l.price() * 18 / 100;
        };                                                              // add a type: compile error here until handled
    }

    public static void main(String[] args) {
        List<CartItem> cart = List.of(new Book("Clean Code", 500), new Phone("P1", 20_000), new Grocery("Rice", 60, 5));
        TaxVisitor tax = new TaxVisitor();
        ShippingVisitor shipping = new ShippingVisitor();
        long totalTax = 0, totalShipping = 0;
        for (CartItem item : cart) {
            totalTax += item.accept(tax);                               // double dispatch
            totalShipping += item.accept(shipping);
        }
        System.out.println("tax=" + totalTax + " shipping=" + totalShipping);   // tax=3615 shipping=140

        System.out.println(tax(new Pen(100)) + " " + tax(new Laptop(50_000, true)));   // 12 2500
    }
}
```

**Trade-off**: naya operation sasta (ek visitor class), par naya element type mehenga, kyunki har visitor mein naya `visit` chahiye. Ye wahi expression problem hai jo [lld-01](#/topic/lld-01) mein dekha tha. **Modern alternative**: `sealed` interface + exhaustive pattern-matching `switch` ([java-13](#/topic/java-13)). Trade-off same hai, par `accept()` ki ceremony nahi, guards (`when`) milte hain, aur naya type jodte hi compiler har adhoora `switch` pakad leta hai. Naye Java code mein closed hierarchy ke liye yahi pehli choice hai. Classic visitor tab, jab hierarchy sealed nahi ho sakti, ya traversal bhi structure ke andar chhupana ho (Composite tree pe `accept` jo children pe recurse kare).

**Kahan milega**: `Files.walkFileTree(start, visitor)` ke saath `FileVisitor` / `SimpleFileVisitor` (visitor-style callbacks: `preVisitDirectory`, `visitFile`, `postVisitDirectory`), annotation processing ka `javax.lang.model` `ElementVisitor`, compilers aur bytecode libraries (ASM ka `ClassVisitor`). Machine coding mein rare hai: tax/discount ya report export jaise "kai operations, fixed types" wale cases mein.

### Memento: undo ke liye snapshot

**Intent**: encapsulation tode bina object ki internal state ka snapshot lo, taaki baad mein usi state pe restore ho sake.

Teen roles hain: **Originator** (jiski state hai, yahan `Editor`), **Memento** (snapshot), aur **Caretaker** (snapshots sambhalta hai, yahan `History`). Caretaker snapshot ko store karta hai par uske andar nahi jhaankta.

```java
import java.util.*;

public class MementoDemo {
    interface Memento {}                                   // opaque to everyone except the editor

    // Originator: the only class that can create and read its snapshots
    static final class Editor {
        private final StringBuilder text = new StringBuilder();
        private int cursor;

        private record Snapshot(String text, int cursor) implements Memento {}   // immutable

        void type(String s) {
            text.insert(cursor, s);
            cursor += s.length();
        }

        void moveCursor(int pos) { cursor = Math.max(0, Math.min(pos, text.length())); }

        Memento save() { return new Snapshot(text.toString(), cursor); }   // String copy, not the builder

        void restore(Memento m) {
            if (!(m instanceof Snapshot s)) throw new IllegalArgumentException("foreign memento");
            text.setLength(0);
            text.append(s.text());
            cursor = s.cursor();
        }

        @Override public String toString() { return text + " (cursor " + cursor + ")"; }
    }

    // Caretaker: stores snapshots, never looks inside them
    static final class History {
        private final Deque<Memento> undo = new ArrayDeque<>();
        private final int limit;

        History(int limit) { this.limit = limit; }

        void push(Memento m) {
            undo.push(m);
            if (undo.size() > limit) undo.removeLast();    // cap memory: drop the oldest
        }

        Optional<Memento> pop() { return Optional.ofNullable(undo.poll()); }
    }

    public static void main(String[] args) {
        Editor editor = new Editor();
        History history = new History(50);

        history.push(editor.save());
        editor.type("Hello");
        history.push(editor.save());
        editor.type(" World");
        editor.moveCursor(5);
        editor.type(",");
        System.out.println(editor);                        // Hello, World (cursor 6)

        history.pop().ifPresent(editor::restore);
        System.out.println(editor);                        // Hello (cursor 5)
        history.pop().ifPresent(editor::restore);
        System.out.println(editor);                        //  (cursor 0)
        System.out.println(history.pop().isPresent());     // false: nothing left to undo
    }
}
```

- `Memento` ek khaali marker interface hai. `History` sirf `Memento` dekhta hai, andar ka `text` nahi padh sakta. `Snapshot` `Editor` ke andar `private` hai (asli code mein `Editor` apni file mein hoga, tab ye sach mein bahar se invisible hai).
- Snapshot **immutable aur deep** hona chahiye: `text.toString()` naya `String` deta hai. Agar `StringBuilder` ya live `List` ka reference rakh liya toh snapshot asal mein snapshot nahi raha (Trap 8).
- History ki limit rakho. Har keystroke pe poore document ka snapshot memory kha jaayega.

**Memento vs Command-based undo** ([lld-10](#/topic/lld-10)): Command har operation ke saath uska ulta (inverse) rakhta hai. Memory kam lagti hai, par har command ko undo karna aana chahiye, aur kuch operations ka inverse mushkil hai. Memento poori state ka snapshot leta hai: simple aur robust, par badi state pe mehenga. Practical mix: command execute hone se pehle sirf affected hisse ka memento rakh le. **Kahan milega**: editor undo/redo, game checkpoints, form drafts, multi-step wizard ka "back". Chess ([lld-m08](#/topic/lld-m08)) mein undo ke liye move (Command) aur board snapshot (Memento) dono discuss ho sakte hain.

### Interpreter: chhoti language, classes ka tree

**Intent**: ek chhoti language ka grammar classes mein represent karo, aur har class apne hisse ko interpret (evaluate) kare.

Har grammar rule ek class banta hai, aur expression ek tree (Composite, [lld-08](#/topic/lld-08)) jise recursively evaluate karte hain. Example: offer engine ka rule "cart 499 se zyada AND (city BLR OR pehla order) AND NOT COD".

```java
import java.util.*;

public class OfferRules {
    // Grammar:  expr := field > number | field == value | expr AND expr | expr OR expr | NOT expr
    interface Expr {
        boolean interpret(Map<String, Object> ctx);
    }

    record GreaterThan(String field, long value) implements Expr {
        public boolean interpret(Map<String, Object> ctx) {
            return ((Number) ctx.getOrDefault(field, 0)).longValue() > value;
        }
    }

    record Equals(String field, Object value) implements Expr {
        public boolean interpret(Map<String, Object> ctx) { return value.equals(ctx.get(field)); }
    }

    record And(Expr left, Expr right) implements Expr {
        public boolean interpret(Map<String, Object> ctx) { return left.interpret(ctx) && right.interpret(ctx); }
    }

    record Or(Expr left, Expr right) implements Expr {
        public boolean interpret(Map<String, Object> ctx) { return left.interpret(ctx) || right.interpret(ctx); }
    }

    record Not(Expr inner) implements Expr {
        public boolean interpret(Map<String, Object> ctx) { return !inner.interpret(ctx); }
    }

    public static void main(String[] args) {
        // cartValue > 499 AND (city == "BLR" OR firstOrder == true) AND NOT (paymentMode == "COD")
        Expr flat100Off = new And(
                new And(new GreaterThan("cartValue", 499),
                        new Or(new Equals("city", "BLR"), new Equals("firstOrder", true))),
                new Not(new Equals("paymentMode", "COD")));

        System.out.println(flat100Off.interpret(Map.of("cartValue", 650, "city", "PUN", "firstOrder", true, "paymentMode", "UPI")));  // true
        System.out.println(flat100Off.interpret(Map.of("cartValue", 650, "city", "BLR", "firstOrder", false, "paymentMode", "COD"))); // false
        System.out.println(flat100Off.interpret(Map.of("cartValue", 300, "city", "BLR", "firstOrder", true, "paymentMode", "UPI")));  // false
    }
}
```

Interpreter sirf **representation + evaluation** hai. String (`"cartValue > 499 AND ..."`) se ye tree banana, yaani parsing, alag kaam hai, aur bade grammar ke liye ANTLR jaisa parser generator use hota hai. **Kahan milega**: `java.util.regex.Pattern` regex ko compile karke andar ek node tree banata hai jise matcher chalata hai; Spring Expression Language (SpEL), jo `@Value("#{...}")` aur `@PreAuthorize("hasRole('ADMIN')")` ke peeche hai, expression parse karke AST evaluate karta hai; rule engines, feature-flag targeting, search filters. Machine coding mein tabhi jab problem khud rule engine ya calculator ho.

### Bridge aur Flyweight: recap

Ye do structural patterns [lld-08](#/topic/lld-08) ke end mein aaye the. Yaad taaza karne ke liye ek ek chhota example.

**Bridge**: abstraction aur implementation ko do alag hierarchies mein rakho, taaki dono independently badal sakein. Notification ke types (OTP, reminder) × channels (SMS, email) ke liye har combination ki subclass (`OtpSms`, `OtpEmail`, ...) m × n classes bana deti hai; Bridge mein m + n.

```java
public class BridgeDemo {
    // Implementation side: how a message travels
    interface Channel { void deliver(String to, String body); }

    static final class Sms implements Channel {
        public void deliver(String to, String body) { System.out.println("SMS to " + to + ": " + body); }
    }

    static final class Email implements Channel {
        public void deliver(String to, String body) { System.out.println("Email to " + to + ": " + body); }
    }

    // Abstraction side: what kind of message it is; holds a Channel (the bridge)
    abstract static class Notification {
        protected final Channel channel;
        Notification(Channel channel) { this.channel = channel; }
        abstract void send(String to);
    }

    static final class OtpAlert extends Notification {
        private final String otp;
        OtpAlert(Channel channel, String otp) { super(channel); this.otp = otp; }
        void send(String to) { channel.deliver(to, "Your OTP is " + otp); }
    }

    static final class PaymentReminder extends Notification {
        private final long dueRupees;
        PaymentReminder(Channel channel, long dueRupees) { super(channel); this.dueRupees = dueRupees; }
        void send(String to) { channel.deliver(to, "Rs " + dueRupees + " due tomorrow"); }
    }

    public static void main(String[] args) {
        // 2 kinds x 2 channels with 4 small classes, not 4 combined subclasses (OtpSms, OtpEmail, ...)
        new OtpAlert(new Sms(), "4821").send("98xxxxxx01");
        new PaymentReminder(new Email(), 1200).send("asha@example.com");
    }
}
```

Structure Strategy jaisa dikhta hai (field mein ek interface), par intent alag hai. Strategy ek algorithm swap karti hai; Bridge do poori hierarchies ko shuru se alag rakhta hai taaki dono lambe samay tak independently badhein. Classic JDK example **JDBC** hai: tumhara code `java.sql` interfaces pe likha hai, aur har database ka driver implementation side hai.

**Flyweight**: lakhon similar objects ka **shared (intrinsic)** state ek baar rakho, aur sirf **per-object (extrinsic)** state alag rakho.

```java
import java.util.*;

public class FlyweightDemo {
    // Intrinsic state (shared, immutable): what every Standard seat has in common
    record SeatType(String name, long priceRupees, String colour) {}

    // Extrinsic state (per object): where the seat is and whether it is booked
    record Seat(char row, int number, SeatType type) {}

    static final class SeatTypes {                               // the flyweight factory
        private static final Map<String, SeatType> CACHE = new HashMap<>();
        static SeatType of(String name, long price, String colour) {
            return CACHE.computeIfAbsent(name, n -> new SeatType(n, price, colour));
        }
    }

    public static void main(String[] args) {
        List<Seat> seats = new ArrayList<>();
        for (char row = 'A'; row <= 'J'; row++) {
            for (int n = 1; n <= 20; n++) {
                SeatType type = row >= 'H' ? SeatTypes.of("Recliner", 450, "red")
                                           : SeatTypes.of("Standard", 220, "blue");
                seats.add(new Seat(row, n, type));
            }
        }
        Set<SeatType> shared = Collections.newSetFromMap(new IdentityHashMap<>());   // count objects, not values
        seats.forEach(s -> shared.add(s.type()));
        System.out.println(seats.size() + " seats, " + shared.size() + " SeatType objects");   // 200 seats, 2 SeatType objects

        // The JDK does the same for small boxed integers
        Integer a = 127, b = 127, c = 128, d = 128;
        System.out.println((a == b) + " " + (c == d));             // true false
    }
}
```

Flyweight **immutable** hona chahiye, warna ek seat ka price badla toh sab Standard seats ka badal jaayega. JDK mein `Integer.valueOf` -128 se 127 tak cached objects deta hai (upper limit JVM option se badh sakti hai, isliye boxed `==` pe kabhi bharosa mat karo), aur string literals pool se share hote hain. BookMyShow ([lld-m05](#/topic/lld-m05)) mein seat types, ya Chess mein piece types, flyweight ke natural candidates hain.

## Poore track ka pattern summary

Ek page mein saare 23 patterns. Revision ke liye ye table kaafi hai; detail ke liye naam pe click karo.

**Creational**: object kaise bane.

| Pattern | Intent (ek line) | Java / Spring mein | Machine-coding use |
|---|---|---|---|
| [Singleton](#/topic/lld-05) | Ek hi instance, ek global access point | `Runtime.getRuntime()`; Spring beans default singleton scope (per container) | System entry point, ID generator, config. Static singleton ki jagah ek instance banao aur pass karo |
| [Factory Method](#/topic/lld-05) | Kaunsi concrete class bane, ye ek method (ya subclass) decide kare | `Collection.iterator()`; Spring `FactoryBean` | `VehicleFactory`, `PaymentProcessorFactory`, type string se object |
| [Abstract Factory](#/topic/lld-06) | Related objects ki poori family ek saath banao | JAXP `DocumentBuilderFactory` | UI theme ke widgets, region-wise tax + payment + shipping family |
| [Builder](#/topic/lld-06) | Bahut saare optional parts wala object step by step, readable aur immutable | `HttpRequest.newBuilder()`, `StringBuilder`; Spring `UriComponentsBuilder`, `RestClient.builder()` | `Order`, `RideRequest`, `Pizza`, search filters |
| [Prototype](#/topic/lld-06) | Naya object kisi configured object ko copy karke | Copy constructor (`new ArrayList<>(list)`), `clone()`. Spring ka `prototype` scope sirf naam ka rishtedaar hai: wo naya bean banata hai, clone nahi | Board/level templates, screen ka seat layout template |

**Structural**: objects aur classes kaise jude.

| Pattern | Intent (ek line) | Java / Spring mein | Machine-coding use |
|---|---|---|---|
| [Adapter](#/topic/lld-07) | Ek interface ko doosre expected interface mein convert karo | `Arrays.asList`, `InputStreamReader`; Spring MVC `HandlerAdapter` | Third-party payment / SMS SDK ko apne interface ke peeche rakhna |
| [Bridge](#/topic/lld-08) | Abstraction aur implementation alag hierarchies, dono independently badlein | JDBC API vs drivers | Notification type × channel, shape × renderer |
| [Composite](#/topic/lld-08) | Tree ke part aur whole ko ek jaisa treat karo | AWT `Container` / `Component`; Spring `CompositeCacheManager` | File system, org chart, menu, combo/bundle orders |
| [Decorator](#/topic/lld-07) | Same interface wrap karke behaviour jodo, runtime pe | `BufferedInputStream`, `Collections.unmodifiableList`; Spring `ContentCachingRequestWrapper` | Coffee/pizza add-ons ki pricing, logger formatters, retry/metrics wrappers |
| [Facade](#/topic/lld-08) | Complex subsystem ke liye ek simple entry point | SLF4J; Spring `JdbcTemplate` | `BookingService` / `ParkingLotService` jo use cases expose kare |
| [Flyweight](#/topic/lld-08) | Bahut saare objects ka common state share karo | `Integer.valueOf` cache, string pool | Seat types, chess piece types, map markers |
| [Proxy](#/topic/lld-07) | Asli object ka stand-in jo access control kare (lazy, cache, security, remote) | `java.lang.reflect.Proxy`; Spring AOP (`@Transactional`, `@Cacheable`), Hibernate lazy proxies | Caching proxy, access-control proxy, rate-limited client |

**Behavioral**: objects kaise baat karein aur zimmedari kaise baantein.

| Pattern | Intent (ek line) | Java / Spring mein | Machine-coding use |
|---|---|---|---|
| [Chain of Responsibility](#/topic/lld-10) | Request handlers ki chain se guzre, jo sambhal sake wo sambhale | Servlet `FilterChain`; Spring Security filter chain, `HandlerInterceptor` | ATM note dispenser (2000 → 500 → 100), validation pipeline, approval workflow, log levels |
| [Command](#/topic/lld-10) | Request ko object banao: queue, log, undo kar sako | `Runnable` / `Callable` + `ExecutorService` | Undo/redo, task scheduler jobs, chess moves, elevator requests |
| Interpreter (yahi chapter) | Chhoti language ka grammar classes mein, har class apna hissa evaluate kare | `java.util.regex.Pattern`; Spring SpEL | Offer / rule engine, calculator (rare) |
| Iterator (yahi chapter) | Collection ke elements ek ek karke, internals chhupa ke | `Iterator` / `Iterable`, for-each, `Scanner`; Spring Data `Slice` / `Page` | Custom structures (floor ke spots, tree), round-robin turns, paged sources |
| Mediator (yahi chapter) | Many-to-many communication ko ek coordinator ke through | Spring `DispatcherServlet` (mediator-jaisa coordinator); event bus loosely | Chat room, elevator controller, ATC, auction, game controller |
| Memento (yahi chapter) | Encapsulation tode bina state snapshot aur restore | JDK/Spring mein seedhi textbook class nahi | Editor undo, game checkpoints, chess undo |
| [Observer](#/topic/lld-09) | State badle toh saare subscribers ko khabar | `PropertyChangeListener` (`java.util.Observer` Java 9 se deprecated); Spring `@EventListener` | Order status alerts, low-stock alert, pub-sub, display panels |
| [State](#/topic/lld-09) | State ke hisaab se behaviour badle; har state ek object | Spring Statemachine (alag project) | Vending machine, ATM, order lifecycle, elevator |
| [Strategy](#/topic/lld-09) | Algorithms interchangeable, runtime pe chuno | `Comparator`; Spring Security `PasswordEncoder` | Pricing, split types (Splitwise), slot allocation, rate-limit algorithm |
| [Template Method](#/topic/lld-10) | Algorithm ka skeleton base mein, kuch steps subclass mein | `AbstractList`, `HttpServlet.service()` → `doGet`; Spring `OncePerRequestFilter` | Game turn skeleton, payment flow (validate → debit → notify), report export |
| Visitor (yahi chapter) | Fixed type hierarchy pe naye operations, double dispatch se | `Files.walkFileTree` + `FileVisitor`, `javax.lang.model` visitors | Tax / export over item types (rare); modern Java mein sealed + `switch` |

## Machine-coding round mein pattern kaise chunein (aur kab nahi)

Pattern design se nikalta hai, design pattern se nahi. Interviewer ko "maine 7 patterns lagaye" se farak nahi padta. Farak padta hai jab tum bolo: "pricing badal sakti hai, isliye Strategy; ab weekend rate ek nayi class hai."

**Process** (time budget ke saath poora flow [lld-04](#/topic/lld-04) mein hai):

1. Requirements clear karo, entities aur unke rules nikaalo ([lld-01](#/topic/lld-01)).
2. Poocho **"kya badlega?"** Har axis likho: pricing, notification channel, allocation, states.
3. Har axis ke liye neeche wali table se pattern socho. Total 2–4 patterns ek round ke liye kaafi hain.
4. Pehle ek end-to-end scenario `main` mein chalao, phir extensions.
5. Pattern ka naam tabhi lo jab use kiya ho, aur ek line mein "kyun" bolo.

**Agar ye suno → ye socho**:

| Requirement mein ye sunai de | Socho |
|---|---|
| "Kai algorithms / policies, aage aur aayenge" (pricing, split, matching) | Strategy |
| "Status ke hisaab se allowed actions alag", transitions | State |
| "Jab X ho toh A, B, C ko batao", subscribe | Observer |
| "Undo/redo", "queue karo", "baad mein chalao", "retry/log" | Command (+ Memento snapshots ke liye) |
| "Series of checks/handlers", denominations, approval levels | Chain of Responsibility |
| "Steps same, ek do step alag" | Template Method |
| "Type ke hisaab se object banao" | Factory |
| "Bahut saare optional fields", immutable request | Builder |
| "Third-party API ka interface alag hai" | Adapter |
| "Add-ons ke combinations", runtime pe features jodo | Decorator |
| "Tree / hierarchy / folder-file / bundle" | Composite |
| "Access control, caching, lazy load" | Proxy |
| "Kai services ke upar ek simple entry point" | Facade |
| "Bahut saare objects aapas mein coordinate karein" | Mediator |
| "Custom structure pe traversal, ya lazy data" | Iterator |
| "Do dimensions independently badlein" | Bridge |
| "Lakhon similar objects, memory tight" | Flyweight |

**Kab nahi lagana**:

- Ek hi implementation hai aur koi variation nahi bola gaya: interface + Strategy mat banao. Concrete class rakho; zaroorat pe baad mein extract karna aasaan hai.
- Do-teen states, simple transitions: `enum` (methods ke saath) kaafi hai. Full State pattern tab, jab har state mein kai actions ka behaviour alag ho.
- Observer jisme hamesha ek hi listener hai: seedha method call.
- Singleton "global access" ke liye: hidden global state testing ko mushkil banati hai. Ek instance `main` mein banao aur pass karo ([lld-05](#/topic/lld-05)).
- Visitor, Interpreter, Abstract Factory: 90 minute ke round mein almost kabhi nahi, jab tak problem khud wahi na maange.
- Class naam mein pattern ka naam (`PaymentStrategyFactoryManager`) mat bharo. Naam role pe rakho.

::: tip
Agar ek pattern lagaane mein 15 minute lag rahe hain aur requirement mein uska koi axis nahi hai, toh wo overengineering hai. Interviewer ko bolo: "Abhi simple rakh raha hoon; agar X ke naye types aaye toh yahan Strategy nikaal dunga." Ye sentence pattern lagaane jitna hi score karta hai, aur time bachata hai.
:::

**Problems aur unme aksar fit hone wale patterns** (problem chapters [lld-m01](#/topic/lld-m01) se shuru):

| Problem | Patterns jo naturally fit hote hain |
|---|---|
| [Parking Lot](#/topic/lld-m01) | Strategy (pricing, slot allocation), Factory (vehicle/spot), Facade entry point |
| [Elevator](#/topic/lld-m02) | State (car ki movement), Strategy (scheduling), Mediator (controller), Observer (displays) |
| [Vending Machine](#/topic/lld-m03) | State |
| [Splitwise](#/topic/lld-m04) | Strategy (equal / exact / percent split), Factory |
| [BookMyShow](#/topic/lld-m05) | Facade, Strategy (pricing), Flyweight (seat types), seat locking ki concurrency |
| [Snake & Ladder](#/topic/lld-m06) | Turn order (queue / iterator), Builder ya Factory (board), Strategy (dice) |
| [Tic-Tac-Toe](#/topic/lld-m07) | Strategy (player: human/bot), game controller as mediator |
| [Chess](#/topic/lld-m08) | Piece-wise movement rules (polymorphism / Strategy), Command (moves + undo), Memento, Factory |
| [LRU Cache](#/topic/lld-m09) | Asli kaam data structure ka (HashMap + doubly linked list); eviction policy Strategy agar poocha jaaye |
| [Logger](#/topic/lld-m10) | Chain of Responsibility (levels), Strategy / Observer (sinks), Decorator (formatting), Singleton |
| [Pub-Sub Queue](#/topic/lld-m11) | Observer, broker as mediator |
| [Rate Limiter](#/topic/lld-m12) | Strategy (token bucket, sliding window), Factory, Proxy / Decorator wrapper |
| [ATM](#/topic/lld-m13) | State (flow), Chain of Responsibility (note dispensing) |
| [Cab Booking](#/topic/lld-m14) | Strategy (matching, pricing), Observer (ride updates), dispatcher as mediator |
| [Food Delivery](#/topic/lld-m15) | State (order lifecycle), Observer, Strategy (partner assignment) |
| [Library Management](#/topic/lld-m16) | Strategy (fine policy), Observer (reservation available), Facade |
| [Hotel Booking](#/topic/lld-m17) | Strategy (pricing), Builder (booking request), Facade, room locking |
| [BNPL](#/topic/lld-m18) | State (loan / bill lifecycle), Strategy (interest, late fee), Observer (reminders) |
| [Task Scheduler](#/topic/lld-m19) | Command (tasks), Strategy (scheduling policy) |
| [Inventory System](#/topic/lld-m20) | Observer (low-stock alert), Strategy (warehouse selection) |

Ye table guess karne ke liye nahi, **sochne ke liye** hai. Har problem chapter mein requirements se shuru karke dekhenge ki kaunsa pattern kyun aaya.

## Interview traps

### Trap 1: Iterable jo khud hi iterator hai

```java
import java.util.*;

public class Trap1 {
    static final class Countdown implements Iterable<Integer>, Iterator<Integer> {
        private int n;
        Countdown(int n) { this.n = n; }

        @Override public Iterator<Integer> iterator() { return this; }   // hands out itself
        @Override public boolean hasNext() { return n > 0; }
        @Override public Integer next() {
            if (n <= 0) throw new NoSuchElementException();
            return n--;
        }
    }

    public static void main(String[] args) {
        Countdown launch = new Countdown(3);
        for (int x : launch) System.out.print(x + " ");
        System.out.println("| sum = " + sum(launch));
    }

    static int sum(Iterable<Integer> values) {
        int total = 0;
        for (int v : values) total += v;
        return total;
    }
}
```

**Answer: `3 2 1 | sum = 0`.** Pehle loop ne cursor khatam kar diya. `sum` ka for-each phir `iterator()` maangta hai aur wahi thaka hua object milta hai, jiska `hasNext()` false hai. Koi exception nahi, bas galat answer. Fix: `iterator()` har baar naya iterator lautaye, aur cursor (`n`) uske andar ho. JDK ka `DirectoryStream` jaan-boojh ke single-use hai, par wo doosri baar `IllegalStateException` deta hai, chupchaap khaali loop nahi.

### Trap 2: `hasNext()` jo aage badh jaata hai

```java
import java.util.*;

public class Trap2 {
    // Wraps a queue of log lines as an Iterator
    static final class LineIterator implements Iterator<String> {
        private final Queue<String> source;
        private String current;
        LineIterator(Queue<String> source) { this.source = source; }

        @Override public boolean hasNext() {
            current = source.poll();             // fetches the next line
            return current != null;
        }

        @Override public String next() { return current; }
    }

    public static void main(String[] args) {
        Iterator<String> it = new LineIterator(new ArrayDeque<>(List.of("a", "b", "c", "d")));
        StringBuilder out = new StringBuilder();
        while (it.hasNext()) {
            String line = it.next();
            out.append(line).append(it.hasNext() ? ", " : "");   // peek to choose the separator
        }
        System.out.println("[" + out + "]");
    }
}
```

**Answer: `[a, c, ]`.** Separator decide karne wala `hasNext()` bhi ek line `poll` kar gaya, toh `b` aur `d` kha liye gaye. `hasNext()` ko idempotent hona chahiye. Fix: lookahead ko tabhi fill karo jab wo khaali ho (`if (current == null) current = source.poll();`), aur `next()` mein use clear karo. Yahi Peeking Iterator ka idea hai.

### Trap 3: `remove()` ke do surprises

```java
import java.util.*;

public class Trap3 {
    public static void main(String[] args) {
        List<String> fixed = Arrays.asList("a", "b", "c");
        Iterator<String> it = fixed.iterator();
        it.next();
        try {
            it.remove();
        } catch (RuntimeException e) {
            System.out.println("1: " + e.getClass().getSimpleName());
        }

        List<String> list = new ArrayList<>(fixed);
        Iterator<String> it2 = list.iterator();
        it2.next();
        it2.remove();
        try {
            it2.remove();
        } catch (RuntimeException e) {
            System.out.println("2: " + e.getClass().getSimpleName());
        }
        System.out.println("3: " + list);
    }
}
```

**Answer**:

```text
1: UnsupportedOperationException
2: IllegalStateException
3: [b, c]
```

`Arrays.asList` fixed-size list hai (array ka adapter), toh size badalne wala har kaam, iterator ka `remove()` bhi, `UnsupportedOperationException` deta hai. `ArrayList` ke iterator pe ek `next()` ke baad doosra `remove()` `IllegalStateException` deta hai: contract hai "har `next()` ke baad max ek remove". Pehla remove kaam kar gaya, isliye list `[b, c]` hai.

### Trap 4: Infinite stream aur overflow

```java
Stream.iterate(1, x -> x * 2)
      .filter(x -> x < 100)
      .forEach(x -> System.out.print(x + " "));
```

Kya print hoga, aur program kab khatam hoga?

**Answer: kabhi nahi.** Output `1 2 4 8 16 32 64 -2147483648 0 0 0 0 ...` aur `0` hamesha chalta rehta hai. `filter` short-circuit nahi karta: 64 ke baad bhi stream aage badhti hai. `int` overflow se 2^31 negative ban jaata hai (`< 100`, toh print), uska double `0` hai, aur `0 * 2` hamesha `0`. Fix: `takeWhile(x -> x < 100)` (Java 9) ya teen-argument `Stream.iterate(1, x -> x < 100, x -> x * 2)`; dono `[1, 2, 4, 8, 16, 32, 64]` dete hain. Infinite source pe hamesha rukne wala operation lagao.

### Trap 5: Broadcast ke beech koi chala gaya

```java
import java.util.*;

public class Trap5 {
    static final class Room {
        private final List<User> users = new ArrayList<>();
        void join(User u)  { users.add(u); }
        void leave(User u) { users.remove(u); }

        void broadcast(User from, String text) {
            for (User u : users) {
                if (u != from) u.receive(text);
            }
        }
    }

    static final class User {
        private final String name;
        private final Room room;
        User(String name, Room room) { this.name = name; this.room = room; room.join(this); }

        void receive(String text) {
            System.out.println(name + " got: " + text);
            if (text.equals("office closing")) room.leave(this);   // reacts by leaving the room
        }
    }

    public static void main(String[] args) {
        Room room = new Room();
        User admin = new User("Admin", room);
        new User("Ravi", room);
        new User("Meera", room);
        new User("Kabir", room);
        room.broadcast(admin, "office closing");
    }
}
```

**Answer**: `Ravi got: office closing`, phir `ConcurrentModificationException`. Ravi ne `receive` ke andar room chhoda, yaani mediator ke for-each ke beech list structurally badal gayi. Agla `next()` CME deta hai, aur Meera, Kabir ko message nahi milta. Isse bhi bura: Kabir na hota (3 users), toh koi exception nahi aata aur Meera chupchaap skip ho jaati (second-last element wala case). Fix: snapshot pe loop (`List.copyOf(users)`), ya colleague list ke liye `CopyOnWriteArrayList` (listener lists ka standard choice, kyunki reads zyada aur writes kam hote hain).

### Trap 6: Email listener ne order rollback kara diya

```java nocheck
@Service
class OrderService {
    private final OrderRepository repo;
    private final ApplicationEventPublisher events;

    OrderService(OrderRepository repo, ApplicationEventPublisher events) {
        this.repo = repo;
        this.events = events;
    }

    @Transactional
    public void placeOrder(Order order) {
        repo.save(order);
        events.publishEvent(new OrderPlaced(order.id()));
    }
}

@Component
class EmailOnOrderPlaced {
    @EventListener
    void on(OrderPlaced event) {
        throw new IllegalStateException("SMTP server down");
    }
}
```

Email server down hai. Order DB mein save hoga?

**Answer: nahi.** Default `@EventListener` synchronous hai: `publishEvent` ke andar, usi thread aur usi transaction mein chalta hai. `IllegalStateException` `publishEvent` se bahar, phir `placeOrder` se bahar jaata hai, aur `@Transactional` unchecked exception pe rollback karta hai. Ek side-effect (email) ne core kaam (order) gira diya. Fix: `@TransactionalEventListener` (default `AFTER_COMMIT`), jo commit ke baad chalta hai, toh listener ka failure order ko rollback nahi kar sakta. Email ko bhi reliable chahiye toh `@Async` / retry, ya outbox pattern (HLD track mein).

### Trap 7: Overloading se visitor nahi banta

```java
import java.util.*;

public class Trap7 {
    interface Shape {}
    record Circle(double r) implements Shape {}
    record Square(double side) implements Shape {}

    static String describe(Shape s)  { return "some shape"; }
    static String describe(Circle c) { return "circle of radius " + c.r(); }
    static String describe(Square s) { return "square of side " + s.side(); }

    public static void main(String[] args) {
        List<Shape> shapes = List.of(new Circle(1), new Square(2));
        for (Shape s : shapes) System.out.println(describe(s));
    }
}
```

**Answer**: dono baar `some shape`. Overloading **compile time** pe argument ke static type (`Shape`) se resolve hoti hai, runtime object se nahi. Sirf overriding dynamic hai. Isi liye Visitor ko `accept()` chahiye: pehla dispatch `s.accept(v)` override se, doosra `accept` ke andar `v.visit(this)` mein, jahan `this` ka static type `Circle` hai. Modern fix: `sealed interface Shape` + `switch (s) { case Circle c -> ...; case Square q -> ...; }`.

### Trap 8: Memento jo snapshot tha hi nahi

```java
import java.util.*;

public class Trap8 {
    static final class Doc {
        private final List<String> lines = new ArrayList<>();

        record Snapshot(List<String> lines) {}

        Snapshot save()            { return new Snapshot(lines); }
        void restore(Snapshot s)   { lines.clear(); lines.addAll(s.lines()); }
        void write(String line)    { lines.add(line); }
        @Override public String toString() { return lines.toString(); }
    }

    public static void main(String[] args) {
        Doc doc = new Doc();
        doc.write("title");
        Doc.Snapshot checkpoint = doc.save();
        doc.write("typo");
        doc.restore(checkpoint);
        System.out.println(doc);
    }
}
```

**Answer: `[]`**, `[title]` nahi. Snapshot ne live list ka reference rakha, copy nahi. `write("typo")` snapshot mein bhi dikha, aur `restore` mein `lines.clear()` ne **usi** list ko khaali kar diya jo snapshot ke andar thi, toh `addAll` ke paas jodne ko kuch bacha hi nahi. Undo ne document hi uda diya. Fix: `new Snapshot(List.copyOf(lines))`. Record sirf shallow immutable hai ([lld-01](#/topic/lld-01)); memento mein mutable cheez hamesha copy karke rakho.

::: card
@q Iterator pattern kya hai, aur Java mein kaise dikhta hai?
@a Collection ke elements ek ek karke access karne ka tareeka, uski andar ki representation (array, linked list, tree) expose kiye bina. Traversal ki state (cursor) ek alag iterator object mein rehti hai. Java mein `Iterable<T>` (aggregate, `iterator()` factory method) aur `Iterator<T>` (`hasNext`, `next`, optional `remove`). For-each loop isi pe chalta hai, aur `Iterable` implement karte hi tumhari class for-each aur streams mein use ho sakti hai.
:::

::: card
@q Iterable aur Iterator mein farak? Ek hi class dono implement kare toh kya dikkat?
@a Iterable collection hai jo har call pe naya iterator deta hai; Iterator ek cursor hai jo ek baar chal ke khatam ho jaata hai. Class dono ho aur `iterator()` mein `this` lautaye, toh wo single-use ban jaati hai: pehle loop ke baad doosra loop chupchaap kuch nahi karta, aur nested loops ek hi cursor share karte hain. Cursor hamesha alag object mein rakho.
:::

::: card
@q Custom iterator ke contract rules kya hain?
@a `hasNext()` side-effect free aur baar baar call karne pe safe. `next()` khatam hone pe `NoSuchElementException`, `null` nahi. `remove()` optional: har `next()` ke baad max ek baar, warna `IllegalStateException`; support nahi toh `UnsupportedOperationException` (Java 8 ka default method yahi karta hai). `iterator()` har call pe naya iterator jo shuru se chale.
:::

::: card
@q Fail-fast iterator kaise implement karoge?
@a Collection mein ek `modCount` counter rakho jo har structural change (add/remove/clear) pe badhe. Iterator banate waqt uski copy `expectedModCount` mein lo, aur har `next()` (aur `remove()`) pe compare karo; mismatch pe `ConcurrentModificationException`. Iterator ka apna `remove()` `modCount` badha ke `expectedModCount` bhi update kare, taaki wo legal rahe. Ye best effort hai: single-thread bugs pakadne ke liye, thread-safety ke liye nahi.
:::

::: card
@q Loop ke andar `iterator.remove()` safe kyun hai aur `list.remove(x)` kyun nahi?
@a Iterator ka remove cursor ko adjust karta hai aur apna `expectedModCount` sync kar leta hai, toh agla `next()` sahi element deta hai. Collection ka seedha remove iterator ki peeth peeche structure badalta hai: `modCount` mismatch se CME aata hai, ya second-last element wale case mein loop chupchaap ek element skip kar deta hai. Java 8+ mein `removeIf` sabse saaf tareeka hai.
:::

::: card
@q Fail-fast, snapshot (fail-safe) aur weakly consistent iterators mein farak?
@a Fail-fast (`ArrayList`, `HashMap`): beech mein structural change dikha toh best-effort CME. Snapshot (`CopyOnWriteArrayList`): iterator banate waqt ke array pe chalta hai, CME kabhi nahi, baad ke changes nahi dikhte, aur iterator ka `remove()` unsupported hai. Weakly consistent (`ConcurrentHashMap`): CME nahi; iterator bante waqt jo elements the wo exactly ek baar milte hain, baad ke changes dikh bhi sakte hain, nahi bhi. Concurrent code mein fail-fast pe kabhi bharosa mat karo.
:::

::: card
@q Internal aur external iteration mein farak?
@a External mein caller loop chalata hai (`Iterator`, for-each): beech mein rukna, pause/resume, do sources lockstep mein (merge, zip) aasaan, aur checked exceptions normal handle hote hain. Internal mein caller sirf lambda deta hai aur collection loop chalata hai (`forEach`, streams): code saaf, library optimise ya parallelise kar sakti hai, par `forEach` mein `break` nahi aur lambda checked exception bahar nahi phenk sakta.
:::

::: card
@q Lazy aur infinite iterators ka fayda aur khatra?
@a Fayda: values maangne pe banti hain, toh memory O(1) ya O(h) (range, ID generator, BST in-order iterator, paged API), aur caller jaldi ruk sakta hai. Khatra: infinite source pe `toList()`/`count()` ya non-short-circuit `filter` kabhi khatam nahi hota; `limit`/`takeWhile` lagao. Lazy source (file, DB cursor) ko close karna bhi yaad rakho.
:::

::: card
@q Spliterator kya hai? Apni Iterable ka stream kaise banaoge?
@a Java 8 ka "splittable iterator", jis pe streams chalte hain: `tryAdvance` ek element process karta hai, `trySplit` kaam ko parallel ke liye todta hai, aur `characteristics` (SIZED, ORDERED, SORTED, DISTINCT...) se library optimise karti hai. `Iterable` ka default `spliterator()` iterator ko unknown-size spliterator mein lapet deta hai; stream banane ke liye `StreamSupport.stream(iterable.spliterator(), false)`. Size unknown ho toh parallel splitting kharab hoti hai.
:::

::: card
@q Custom collection banana ho toh minimum kya likhoge?
@a `AbstractCollection` extend karke sirf `iterator()` aur `size()` (aur modifiable chahiye toh `add`). Badle mein `contains`, `toString`, `remove(Object)`, `addAll`, `removeIf`, `stream()` free milte hain, sab tumhare iterator pe bane. List ke liye `AbstractList` (`get` + `size`) iterator bhi khud de deta hai aur `modCount` field bhi. Ye Template Method pattern ka JDK example hai.
:::

::: card
@q Mediator pattern kya hai, aur kab use karoge?
@a Ek object jo objects ke set ka aapas ka interaction encapsulate kare. Colleagues ek doosre ko refer nahi karte, sirf mediator se baat karte hain, toh n(n-1)/2 rishte n ban jaate hain aur coordination rules ek jagah aa jaate hain. Use karo jab kai objects ek doosre ki state pe react karte hon: chat room, ATC, auction, form fields, elevator controller. Do objects ke beech ya simple broadcast ke liye mat lagao.
:::

::: card
@q Mediator vs Observer?
@a Observer one-to-many broadcast hai: subject ko nahi pata subscribers kya karenge, har subscriber khud decide karta hai, aur flow ek taraf hai. Mediator many-to-many ko hub-and-spoke banata hai aur decision bhi leta hai (kis colleague ko kya karna hai), flow do taraf hai. Example: order placed → email/SMS/analytics Observer hai; runway allocation ya chat moderation Mediator. Dono saath chalte hain: colleagues mediator ko events bhejte hain.
:::

::: card
@q Mediator vs Facade?
@a Facade bahar ke client ke liye subsystem ka simple entry point hai; subsystem classes facade ko nahi jaanti, aur facade naya behaviour nahi jodta, sirf simplify karta hai (structural). Mediator andar ke peers ke beech coordinate karta hai; colleagues mediator ko jaante hain aur mediator coordination rules rakhta hai (behavioral). Facade bahar se andar ek taraf; mediator do taraf.
:::

::: card
@q God mediator ka risk kya hai, aur kaise bachoge?
@a Mediator saari coupling ek jagah le aata hai, toh wo god class ban sakta hai jisme har feature ka logic ho. Bachav: ek mediator per context (har room, har dialog), colleague ka apna data aur rule colleague mein hi (Information Expert), coordination rules ko chhoti policies (Strategy, Chain) mein nikaalo, aur `instanceof` chains ya "har feature mediator mein" ko warning sign maano. Callbacks lock ke bahar call karo.
:::

::: card
@q Spring ka ApplicationEventPublisher mediator hai ya observer?
@a Topology mediator jaisi hai (publisher aur listeners ek doosre ko nahi jaante, sab ek hub se jude), par semantics observer / pub-sub ke: hub decide nahi karta, matching type ke har `@EventListener` ko event de deta hai. Default mein listener synchronous chalta hai, publisher ke thread aur transaction mein, toh uska exception publisher tak aata hai aur rollback kara sakta hai. `@TransactionalEventListener` default `AFTER_COMMIT` pe chalta hai. Command bus (ek command → ek handler) mediator ke zyada kareeb hai.
:::

::: card
@q Visitor pattern aur double dispatch kya hai? Modern Java mein alternative?
@a Visitor fixed element hierarchy pe naye operations jodne deta hai: har operation ek visitor class, har element `accept(v)` mein `v.visit(this)` call karta hai. Double dispatch: pehla dynamic dispatch element pe (`accept` override), doosra overload resolution `this` ke concrete static type pe. Zaroori kyunki overloading compile time pe static type se chunti hai. Naya operation sasta, naya type mehenga. Modern Java mein sealed interface + exhaustive pattern-matching `switch` same kaam kam boilerplate mein karta hai, compiler-checked.
:::

::: card
@q Memento kya hai? Command-based undo se kaise alag hai?
@a Encapsulation tode bina state ka snapshot lena aur baad mein restore karna. Originator snapshot banata aur padhta hai; caretaker (history) sirf store karta hai, andar nahi jhaankta (opaque `Memento` type); snapshot immutable aur deep copy hona chahiye. Command undo har operation ka inverse rakhta hai: memory kam, par har command ko undo aana chahiye. Memento poori state copy karta hai: simple aur robust, par badi state pe mehenga. Mix bhi common hai.
:::

::: card
@q Interpreter pattern kab, aur kahan dikhta hai?
@a Jab ek chhoti language ya rule syntax ko evaluate karna ho: har grammar rule ek class, expression ek Composite tree jise recursively `interpret(context)` karte hain. Parsing (string se tree) alag kaam hai. JDK mein `java.util.regex.Pattern` compile karke node tree banata hai; Spring mein SpEL. Machine coding mein sirf rule engine (offers, eligibility) ya calculator jaise problems mein; bade grammar ke liye parser generator.
:::

::: card
@q Bridge aur Flyweight ek line mein, examples ke saath?
@a Bridge: abstraction aur implementation ki do alag hierarchies jo independently badlein; m × n subclasses ki jagah m + n (notification type × channel; JDBC API vs drivers). Strategy se structure milta hai par intent alag: Strategy ek algorithm swap karti hai. Flyweight: bahut saare objects ka shared immutable (intrinsic) state ek baar rakho, per-object (extrinsic) state alag (seat types, chess pieces; `Integer.valueOf` cache, string pool).
:::

::: card
@q Machine-coding round mein design pattern kaise chunoge, aur kab nahi lagaoge?
@a Pehle requirements aur entities, phir "kya badlega?" ke axes. Har axis ka smell → pattern: kai algorithms → Strategy, status-based behaviour → State, notify → Observer, undo/queue → Command, handlers chain → CoR, type se creation → Factory, coordination → Mediator. 2–4 patterns kaafi, aur naam ke saath "kyun" bolo. Nahi lagaoge jab ek hi implementation ho aur variation na bola gaya ho, do-teen simple states hon (enum kaafi), ek hi listener ho, ya Visitor/Interpreter jaisa pattern problem maang hi na raha ho.
:::

::: quiz
@q Custom collection ka `iterator()` method har call pe kya return kare?
@options
- Ek shared iterator field, taaki memory bache
- Naya iterator object jo shuru se chale
- `this`, agar class `Iterator` bhi implement karti hai
- Collection khaali ho toh `null`
@answer 2
@explain Cursor iterator ke andar hona chahiye aur har loop ka apna. Shared iterator ya `this` lautane se doosra loop khaali chalta hai aur nested loops ek doosre ka cursor kha jaate hain. Khaali collection pe bhi ek iterator do jiska `hasNext()` false ho, `null` nahi.
:::

::: quiz
@q Ye kya print karega?
```java
import java.util.*;

public class Q2 {
    public static void main(String[] args) {
        List<Integer> nums = new ArrayList<>(List.of(1, 2, 3, 4));
        Iterator<Integer> it = nums.iterator();
        while (it.hasNext()) {
            if (it.next() % 2 == 0) it.remove();
        }
        System.out.println(nums);
    }
}
```
@options
- `[1, 3]`
- `ConcurrentModificationException`
- `[1, 2, 3, 4]`
- `IllegalStateException`
@answer 1
@explain Iterator ka apna `remove()` legal hai: wo cursor adjust karta hai aur `expectedModCount` sync kar leta hai. Har `next()` ke baad ek hi remove hai, toh `IllegalStateException` bhi nahi. CME tab aata jab loop ke andar `nums.remove(...)` seedha call hota.
:::

::: quiz
@q Fail-fast iterators ke baare mein kaunsa statement sahi hai?
@options
- Multi-threaded code mein concurrent modification pe CME ki guarantee dete hain
- Best effort hain: single-thread bugs jaldi pakadne ke liye; program ki correctness inke bharose nahi honi chahiye
- Iterator ka apna `remove()` bhi hamesha CME deta hai
- `ConcurrentHashMap` ke iterators fail-fast hain
@answer 2
@explain `modCount` check koi lock ya memory guarantee nahi hai, aur aakhri element pe change pakda bhi nahi jaata. Iterator ka `remove()` legal hai. `ConcurrentHashMap` ke iterators weakly consistent hain, CME nahi dete.
:::

::: quiz
@q Do sorted sources ko ek sorted output mein merge karna hai, bina poora data list mein copy kiye. Kaunsa tareeka natural hai?
@options
- Dono pe `Iterable.forEach` chalao
- External iteration: dono `Iterator` haath mein, chhota element lo aur usi iterator ko aage badhao
- Dono ko `HashSet` mein daal ke print karo
- `parallelStream()` dono pe
@answer 2
@explain Lockstep traversal ke liye cursor caller ke haath mein hona chahiye, jo external iteration deta hai. `forEach` mein loop collection chalata hai, toh do sources ko interleave nahi kar sakte. `HashSet` order aur duplicates dono bigaadta hai.
:::

::: quiz
@q Food delivery app: order status badle toh customer app, restaurant dashboard aur analytics ko bas khabar deni hai, aur har ek khud decide karta hai ki kya karna hai. Sabse sahi pattern?
@options
- Mediator
- Observer
- Visitor
- Memento
@answer 2
@explain Ye one-to-many broadcast hai: subject (order) ko nahi pata subscribers kya karenge, aur koi coordination decision nahi lena. Mediator tab hota jab ek central object decide karta ki kis component ko kya karna hai.
:::

::: quiz
@q Airport pe flights ek doosre ko nahi jaanti. Ek central object runway allot karta hai, holding queue rakhta hai aur emergency ko pehle utaarta hai. Ye kaunsa pattern hai, aur us object ka sabse bada risk kya hai?
@options
- Observer; memory leak
- Mediator; god class ban jaana
- Facade; slow performance
- Singleton; testing mushkil
@answer 2
@explain Colleagues (flights) sirf tower se baat karte hain aur tower coordination decide karta hai: Mediator. Saare rules ek jagah aane se mediator god class ban sakta hai; per-context mediator aur policy objects se bachao.
:::

::: quiz
@q Visitor pattern mein `accept(visitor)` kyun chahiye? Seedha `visitor.visit(item)` kyun nahi, jab `item` ka declared type `CartItem` ho?
@options
- `accept` performance ke liye hai
- Overload compile time pe argument ke static type se chuna jaata hai; `accept` ke andar `this` ka static type concrete hota hai, toh sahi `visit` overload chalta hai
- `visit` methods private hote hain
- Generics ki wajah se `visit` direct call nahi ho sakta
@answer 2
@explain Overloading static hai, sirf overriding dynamic. `visitor.visit(item)` `CartItem` wala overload chunega (ya compile hi nahi hoga). `accept` ek dynamic dispatch karta hai, phir `this` ke concrete type se doosra: double dispatch.
:::

::: quiz
@q Memento pattern mein caretaker (jaise `History`) ko kya karne ki permission honi chahiye?
@options
- Snapshot ke andar ki state padh ke diff dikhana
- Snapshot store karna aur baad mein originator ko lautana, andar jhaanke bina
- Snapshot ki state edit karke restore karna
- Originator ke private fields seedha set karna
@answer 2
@explain Memento ka poora point encapsulation bachana hai: snapshot sirf originator padh aur bana sakta hai. Caretaker ke liye wo ek opaque token hai jise wo stack mein rakhta aur wapas deta hai.
:::

::: quiz
@q ATM machine coding: card insert → PIN verify → amount select → cash, aur har step pe allowed actions alag hain. Cash 2000, 500, 100 ke notes mein dena hai. Sabse natural combination?
@options
- Singleton + Visitor
- State (ATM flow) + Chain of Responsibility (note dispensers)
- Observer + Interpreter
- Bridge + Flyweight
@answer 2
@explain Step ke hisaab se allowed actions badalna State pattern hai. Notes dena ek chain hai: 2000 wala dispenser jitna de sake de, baaki agle (500, phir 100) ko pass kare. Baaki combinations is problem ke kisi axis se match nahi karte.
:::

::: quiz
@q Spring mein `@EventListener` method default mein kaise chalta hai?
@options
- Alag thread pool mein, async
- Publisher ke thread mein synchronous; listener ka exception `publishEvent` ke caller tak aata hai
- Sirf transaction commit hone ke baad
- Sirf tab jab `@EnableAsync` laga ho
@answer 2
@explain Default delivery synchronous hai, publisher ke thread (aur transaction) mein. Async ke liye `@Async` + `@EnableAsync` chahiye; commit ke baad chalane ke liye `@TransactionalEventListener` (default phase `AFTER_COMMIT`).
:::
