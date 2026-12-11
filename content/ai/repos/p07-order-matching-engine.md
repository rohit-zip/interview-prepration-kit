# Practice repo: Order Matching Engine

Ek instrument ka chhota **limit order book**: traders BUY ya SELL limit orders bhejte hain (price `BigDecimal` mein, quantity `int` mein), aur engine unhe **price-time priority** se match karta hai: pehle sabse achha opposite price, aur ek hi price pe pehle aane wala order pehle. Trade hamesha **resting** order ke price pe hota hai, order partly fill ho sakta hai, aur jo bacha wo book pe rest karta hai. Repo mein 10 Java files aur ek plain-JDK `TestMain` hai. Abhi 6 tests pass aur 9 fail ho rahe hain. Teen parts hain: do bugs, ek feature (cancel), ek optimisation (TreeMap).

Upar se **starter** download karo, IntelliJ mein AI assistant ke saath kholo, aur 60 minute ka timer lagao. Round ka format [ai-01](#/topic/ai-01) mein, anjaan code padhne ka tareeka [ai-02](#/topic/ai-02) mein, AI ke saath kaam [ai-03](#/topic/ai-03) mein, aur debugging method [ai-04](#/topic/ai-04) mein hai. Poore exchange ka system design [hld-d27](#/topic/hld-d27) mein hai; yahan uska dil, yaani matching engine, haath mein hai.

| Minute | Kya karna hai |
|---|---|
| 0–8 | Tests chalao, repo ka map banao, invariant bolo |
| 8–25 | Part 1: do bugs, ek time priority ka, ek partial fill ka |
| 25–40 | Part 2: `cancel(orderId)` |
| 40–55 | Part 3: price levels ko `TreeMap` mein |
| 55–60 | Kya kiya, kya risk hai, aage kya karte |

## Setup aur pehle 8 minute

1. Zip kholo, IntelliJ mein **Open** → folder, `src` pe right-click → **Mark Directory as** → **Sources Root**. `TestMain` run karo. Terminal se:

   ```text
   javac -d out $(find src -name "*.java") && java -cp out matching.TestMain
   ```

2. Output padho, abhi code nahi. Teen tarah ke failures dikhenge:
   - `AssertionError` with galat trades ya depth (`expected [buy#3 sell#1 ...] but was [buy#3 sell#2 ...]`): logic bug.
   - `UnsupportedOperationException: TODO (Part 2)`: feature hai hi nahi.
   - `AssertionError: 200 matching sells visited 760200 price levels`: code sahi hai par dheema. Ye counter se naapa gaya hai, stopwatch se nahi.
3. Repo ka map, ek-ek line mein, zor se bolo:
   - `model/`: `Side` (enum: `opposite()`, `priceOrder()`, `crosses()`), `Order` (mutable class: `remaining` trade ke saath ghatta hai), `Trade` (record).
   - `book/`: `OrderBook` (har side ke price levels), `PriceLevel` (ek price ke orders, ek `ArrayDeque` mein), `Level` (depth ka read-only snapshot).
   - `engine/MatchingEngine`: matching loop, `cancel`, best bid/ask, depth; har public method `synchronized`.
   - `support/Metrics`: book ne kitne price levels dekhe. Part 3 ka test isi ko ginta hai.
   - `TestMain`: tests ke groups ke comments hi task ke parts batate hain. Order ids 1, 2, 3... ek counter se aate hain, toh test mein `#3` matlab teesra submit.
4. Invariants dhoondo jo sab kuch bandhte hain, aur bolo:
   - Book pe har order ka `remaining > 0` hai, aur koi price level khaali nahi hai.
   - Ek level ke andar orders arrival order mein hain: head sabse purana, wahi pehle trade karega.
   - Har order ke liye: trades mein bika hua + book pe resting = original quantity.

::: tip
Matching engine ka core loop sirf 10 lines ka hai (`MatchingEngine.submit`). Pehle use haath se ek chhote example pe chalao: SELL 10 @ 100, phir BUY 4 @ 100. Kis object ka kaunsa field badla? Ye dry run AI ke kisi bhi jawab se tez bug dikha dega.
:::

## Part 1: failing tests pass karao

::: interview
"Teen tests fail ho rahe hain: `same_price_fills_oldest_first`, `partial_fill_keeps_remainder_on_book`, `partially_filled_order_keeps_its_place`. Inhe theek karo. Public API mat badalna, aur batao ki har bug kahan se aaya."
:::

Do alag symptoms hain. Pehla: same price pe do sells, aur buy **naye** wale se trade karta hai (`sell#2`, `sell#1` nahi). Doosra: SELL 10 pe BUY 4 ke baad depth abhi bhi `100.00x10(1)` dikhata hai, jaise kuch bika hi nahi. Teesra test dono bugs ko saath pakadta hai.

<details class="disclosure"><summary>Hint</summary>

Pehla symptom data structure ka hai: `PriceLevel` mein order `ArrayDeque` ke kis end pe jaata hai, aur `peek()` / `pop()` kis end se padhte hain? Javadoc of `Deque.push` padho. Doosra symptom matching loop ka hai: `submit` ke loop mein `incoming.fill(qty)` hai. Resting order ka `remaining` kaun ghata raha hai?

</details>

### Good prompts to try

```text
Here is a failing test and its output:
  FAIL same_price_fills_oldest_first: expected [buy#3 sell#1 5@101.00] but was [buy#3 sell#2 5@101.00]
Two sells rest at 101.00 (#1 first, then #2), then a buy for 5 arrives.
Below is PriceLevel (an ArrayDeque with add/first/removeFirst) and OrderBook.peekBest.
List the 2-3 most likely causes, ranked, and what you would check for each. Do not write a fix yet.
```

```text
Here is MatchingEngine.submit. Dry-run it on this input and show incoming.remaining and resting.remaining
after every loop iteration: SELL 10 @ 100.00 rests, then BUY 4 @ 100.00 arrives, then BUY 8 @ 100.00.
Do not change the code; just tell me where the numbers go wrong.
```

### Where the AI tends to be almost right

- **Sirf read wala end badalna.** AI aksar `first()` mein `peek()` ko `peekLast()` kar deta hai, kyunki "oldest is at the tail". Ab trade sabse purane order se hota hai, par `removeFirst()` abhi bhi `pop()` (head, yaani newest) hata raha hai: trade ek order se, removal doosre ka. Fix ek jagah karo: `push` ko `addLast`, taaki head hamesha oldest ho aur `peek`/`pop` dono sahi.
- **Engine mein time priority patch.** "Best level ke saare orders scan karo aur sabse chhoti id wala lo." Test pass, par data structure ab bhi jhooth bol raha hai, `cancel` aur depth jaise future callers galat order dekhenge, aur har match O(level size) ho gaya.
- **`resting.fill(qty)` jodna par condition wahi chhod dena.** `if (qty == resting.remaining())` ab fill **ke baad** chalta hai, jab `remaining` pehle hi 0 ho chuka. Fully filled order book pe 0 quantity ke saath reh jaata hai, aur agla match `fill(0)` pe `IllegalArgumentException` deta hai. Condition `resting.isFilled()` honi chahiye.
- **Partial fill ko "remove karo, chhota order wapas add karo" se theek karna.** Quantity sahi ho jaati hai, par order apne level ki **back** mein chala gaya aur apni time priority kho baitha. `partially_filled_order_keeps_its_place` isi ke liye hai: partial fill order ko in place badalta hai.

<details class="disclosure"><summary>Solution walkthrough</summary>

**Cause 1: level queue nahi, stack thi.** `ArrayDeque.push(e)` ka matlab `addFirst(e)` hai, aur `peek()` = `peekFirst()`, `pop()` = `removeFirst()`. Teeno head pe kaam karte hain, toh level LIFO ban gaya: jo order sabse baad aaya wahi pehle trade hua. Naam "push" sunke lagta hai "add kar do", par Deque mein push ka matlab stack wala push hai. Fix ek word ka hai, add ko tail pe le jao:

```java nocheck
void add(Order order) {
    orders.addLast(order);          // was orders.push(order): push adds at the head
}

Order first() {
    return orders.peekFirst();      // the oldest order
}

Order removeFirst() {
    return orders.removeFirst();
}
```

**Cause 2: resting order kabhi ghata hi nahi.** Loop incoming ko `fill` karta tha, aur resting ko sirf tab hataata tha jab `qty == resting.remaining()`. Agar resting bada ho (SELL 10 vs BUY 4), toh koi branch uska `remaining` nahi ghatati: book pe 10 hi dikhte hain, aur agla buyer 8 kharid leta hai jabki sirf 6 bache the. Dono orders ko fill karo, phir `isFilled()` se decide karo:

```java nocheck
int qty = Math.min(incoming.remaining(), resting.remaining());
trades.add(trade(incoming, resting, qty));
incoming.fill(qty);
resting.fill(qty);                  // was missing: only the incoming side went down
if (resting.isFilled()) {
    book.removeBest(opposite);
}
```

`Order` mutable hai aur level mein wahi object pada hai, toh in-place `fill` se order apni jagah (level ka head) pe rehta hai. Saare tests dobara chalao: ab 9 pass, 6 fail (Part 2 aur Part 3 wale). Saying it aloud: "Do bugs the. Level stack ki tarah behave kar raha tha kyunki `push` head pe daalta hai; maine `addLast` kiya. Aur partial fill mein resting order ka remaining kabhi ghatta nahi tha; ab dono fill hote hain aur removal `isFilled()` pe hai. Teesra test dono ko saath pakadta tha."

</details>

## Part 2: order cancel karna

::: interview
"Traders ko order cancel karna hai. `cancel(orderId)` implement karo: resting order, ya partly filled order ka bacha hua hissa, book se hat jaaye. Agar uske hatne se price level khaali ho jaaye toh level bhi hate. Jo order fill ho chuka, pehle cancel ho chuka, ya exist hi nahi karta, uske liye `false`."
:::

Tests: `cancel_removes_resting_order`, `cancel_cleans_up_empty_level`, `cancel_returns_false_for_filled_or_unknown`. `PriceLevel` mein `remove(Order)` pehle se hai; tumhe order dhoondhna hai, sirf id se.

<details class="disclosure"><summary>Hint</summary>

Id se order tak kaise pahunchoge bina har level ke har order ko scan kiye? Ek `Map<Long, Order>` index. Sawaal ye hai ki use kahan update karna hai: order book pe kahan **aata** hai aur kahan se **jaata** hai? Ek fully filled order bhi book se jaata hai, cancel se nahi.

</details>

### Good prompts to try

```text
I want to add cancel(long orderId) to this order book. Context:
- OrderBook has add(Order), peekBest(Side), removeBest(Side); each side is a List<PriceLevel>.
- PriceLevel has remove(Order) and isEmpty().
- A cancelled or fully filled order must not be cancellable again (return false).
Propose where an id -> Order index should live and every method that must update it.
Do not write the code yet.
```

```text
Here is my OrderBook.cancel and the test cancel_cleans_up_empty_level.
Walk through the test step by step and tell me what bestBid() returns after the cancel
and which level peekBest(BUY) looks at. Do not change the code.
```

### Where the AI tends to be almost right

- **Index engine mein, cleanup bhool jaana.** AI `MatchingEngine` mein `Map<Long, Order>` rakh ke `submit` mein put kar dega, par jab order **match se** fully fill hota hai (`removeBest`) tab index se nahi hatata. Filled order ka cancel `true` lautata hai. Index wahan rakho jahan order ki zindagi hai: `OrderBook.add` aur `removeBest`.
- **Level khaali chhod dena.** Order hata diya, par empty `PriceLevel` list mein pada raha. Ab `bestBid()` ek "ghost" price 100.00 dikhata hai jahan kuch nahi, aur `peekBest` us khaali level ka `first()` (null) lauta ke engine ko lagta hai side hi khaali hai: 99.00 wala bid kabhi match nahi hota.
- **Lazy delete: `remaining` ko 0 kar do aur order ko level mein hi chhod do.** Production engines ye karte hain, par tab `peekBest` ko dead orders skip karne padte hain. Yahan nahi karta, toh 0-quantity order head pe aata hai aur `fill(0)` exception deta hai.
- **Har level, har order scan karke id dhoondhna.** Chalta hai, par O(N) hai, aur agar loop `metrics.recordVisit()` nahi bulata toh Part 3 ka counter jhooth bolega. Index se seedha order milta hai.

<details class="disclosure"><summary>Solution walkthrough</summary>

Index `OrderBook` mein, kyunki order sirf do jagah se book pe aata-jaata hai: `add` (rest karna) aur `removeBest` (poora fill). Cancel teesra raasta hai, aur wo bhi index se hi shuru hota hai. Starter ki list-based book pe:

```java nocheck
private final Map<Long, Order> byId = new HashMap<>();

public void add(Order order) {
    PriceLevel level = findLevel(order.side(), order.price());   // the scan add() already did, pulled out
    if (level == null) {
        level = new PriceLevel(order.price());
        levels(order.side()).add(level);
    }
    level.add(order);
    byId.put(order.id(), order);
}

public void removeBest(Side side) {
    PriceLevel best = bestLevel(side);
    if (best == null) throw new NoSuchElementException("no " + side + " orders");
    Order gone = best.removeFirst();
    byId.remove(gone.id());                     // a fully filled order can no longer be cancelled
    if (best.isEmpty()) levels(side).remove(best);
}

public boolean cancel(long orderId) {
    Order order = byId.remove(orderId);         // remove, not get: a second cancel returns false
    if (order == null) return false;
    PriceLevel level = findLevel(order.side(), order.price());
    level.remove(order);
    if (level.isEmpty()) levels(order.side()).remove(level);
    return true;
}
```

Engine sirf delegate karta hai: `return book.cancel(orderId);`, aur method `synchronized` hai, toh cancel aur match kabhi ek saath book nahi chhoote. Partly filled order index mein hi rehta hai (wo abhi bhi rest kar raha hai), isliye uska cancel `true` aur bacha hua hissa hatta hai. `PriceLevel.remove(order)` O(level size) hai; ye zor se bolo, aur ye bhi ki production mein iske liye intrusive doubly linked list hoti hai (order khud apne prev/next jaanta hai, O(1) unlink).

</details>

## Part 3: price levels ko fast banao

::: interview
"Market khulte hi book mein hazaaron price levels ho jaate hain, aur har order pe engine saare levels scan karta hai. Best level aur kisi price ka level dhoondhna sasta banao. Koi aur test nahi tootna chahiye."
:::

`matching_touches_few_levels` 2,000 bid levels banata hai, phir 200 sells bhejta hai jo har ek top bid se match hote hain: abhi 760,200 level visits, limit 2,000. `resting_orders_touch_few_levels` 2,000 asks rest karata hai jo cross nahi karte: abhi 5,999,000 visits, limit 10,000. `same_price_different_scale_is_one_level` abhi pass hai aur pass hi rehna chahiye: `100.0`, `100.00` aur `100` ek hi level hain.

<details class="disclosure"><summary>Hint</summary>

Do kaam baar-baar ho rahe hain: "is side ka best level kaunsa?" aur "is price ka level kaunsa?". Ek sorted map dono ka jawab O(log L) mein deta hai, agar bids ka order ulta (highest first) ho. Aur sochna: `BigDecimal` key ke liye kaunsa map `compareTo` use karta hai aur kaunsa `equals`?

</details>

### Good prompts to try

```text
OrderBook keeps each side as a List<PriceLevel> and scans it in bestLevel() and add().
Replace it with a NavigableMap<BigDecimal, PriceLevel> per side so that the best level is firstEntry()
on both sides. Bids must be highest-first. Keep metrics.recordVisit() once per level lookup.
Show only the changed fields and methods of OrderBook; keep the public API the same.
```

```text
Is BigDecimal a safe key for HashMap and for TreeMap in an order book where clients may send
100.0, 100.00 and 100? Explain equals vs compareTo for each map with this exact example.
```

### Where the AI tends to be almost right

- **`HashMap<BigDecimal, PriceLevel>`.** O(1) lookup lagta hai, par `BigDecimal.equals` scale bhi compare karta hai: `new BigDecimal("100.0").equals(new BigDecimal("100.00"))` false hai. Ek price ke do levels ban jaate hain aur `same_price_different_scale_is_one_level` fail. Upar se HashMap best level bata hi nahi sakta. `TreeMap` keys ko `compareTo` se milata hai, wahi chahiye.
- **Bids ke liye natural order wala `TreeMap`.** `firstEntry()` ab **lowest** bid dega: sell sabse sasti bid se trade karega. Ya to `TreeMap<>(Comparator.reverseOrder())` (yahan `Side.BUY.priceOrder()`), ya bids pe `lastEntry()` aur depth ke liye `descendingMap()`. Ek choose karo aur depth wala test chalao.
- **Ek `PriorityQueue<Order>` per side** (price, phir id se). Best order O(log n) mein, par cancel O(n), depth ke liye poori queue sort karni padti hai (PriorityQueue ka iterator sorted nahi hota), aur levels ka concept hi gaya.
- **Empty level ko map mein chhod dena.** `removeBest` ya `cancel` ke baad khaali level `firstEntry()` pe baitha rahega aur `peekBest` null lautayega, jaise side khaali ho. Jab level khaali ho, map se `remove` karo.

<details class="disclosure"><summary>Solution walkthrough</summary>

```java nocheck
// TreeMap compares keys with compareTo, so 100.0 and 100.00 are the same level.
private final NavigableMap<BigDecimal, PriceLevel> bids = new TreeMap<>(Side.BUY.priceOrder());   // highest first
private final NavigableMap<BigDecimal, PriceLevel> asks = new TreeMap<>(Side.SELL.priceOrder());  // lowest first

public void add(Order order) {
    metrics.recordVisit();
    levels(order.side()).computeIfAbsent(order.price(), PriceLevel::new).add(order);
    byId.put(order.id(), order);
}

public boolean cancel(long orderId) {
    Order order = byId.remove(orderId);
    if (order == null) return false;
    metrics.recordVisit();
    NavigableMap<BigDecimal, PriceLevel> levels = levels(order.side());
    PriceLevel level = levels.get(order.price());
    level.remove(order);
    if (level.isEmpty()) levels.remove(level.price());
    return true;
}

public List<Level> depth(Side side, int maxLevels) {
    List<Level> out = new ArrayList<>();
    for (PriceLevel level : levels(side).values()) {      // already best first: no sort
        if (out.size() == maxLevels) break;
        out.add(level.snapshot());
    }
    return out;
}

private PriceLevel bestLevel(Side side) {
    metrics.recordVisit();
    Map.Entry<BigDecimal, PriceLevel> first = levels(side).firstEntry();
    return first == null ? null : first.getValue();
}
```

`removeBest` mein `levels(side).remove(best)` ab `levels(side).remove(best.price())` ban jaata hai. Ab 200 matching sells 400 visits lete hain (har sell: ek `peekBest`, ek `removeBest`) aur 2,000 resting sells 4,000. Saare 15 tests pass. Zor se bolo: "Dono sides `TreeMap` hain, best-first comparator ke saath, toh best level `firstEntry()` hai aur price ka level `get`: O(log L). `TreeMap` `compareTo` use karta hai, isliye 100.0 aur 100.00 ek level; `HashMap` yahan galat hota. Trade-off: har level lookup log L, depth ab free mein sorted."

Agla step jo bol sakte ho: real engines best level ko cache karte hain (top of book O(1)), aur price ticks ke hisaab se array-indexed levels use karte hain jab price range chhoti ho. Aur `BigDecimal` ki jagah price ko `long` ticks (paise) mein rakhna hot path ko aur tez karta hai; [mc-02](#/topic/mc-02) mein money ke rules hain, aur `TreeMap` ke andar ki baat [java-08](#/topic/java-08) mein.

</details>

## What the interviewer grades here

| Kya dekhte hain | Strong signal | Weak signal |
|---|---|---|
| Orientation | Tests pehle chalaye, failure types alag kiye, matching loop ka dry run bola | Seedha AI se "fix all tests" |
| Root cause | `push` = `addFirst` pakda, fix `PriceLevel` mein; resting `fill` jodke `isFilled()` pe removal | Engine mein id-scan patch, ya remove + re-add jisse time priority gayi |
| AI use | Narrow prompts, dry run maanga, `equals` vs `compareTo` khud poocha | Poori files paste, HashMap wala diff bina padhe accept |
| Verification | Har part ke baad saare tests; scale wala aur depth wala test dekha | Sirf target test chalaya |
| Design sense | Index book mein (add/removeBest), khaali level hataya, bids reverse order | Index engine mein, filled orders index mein reh gaye |
| Communication | Har fix ka cause aur trade-off ek line mein | Chup-chaap typing |

## Quick recap

- Pehle tests chalao aur failure ka **type** padho: galat trades/depth, missing feature, ya counter wala performance fail.
- `ArrayDeque.push` head pe daalta hai; `peek`/`pop` bhi head se. Queue chahiye toh `addLast` + `peekFirst`/`removeFirst`.
- Partial fill mein **dono** orders ka `remaining` ghatao; resting ko `isFilled()` pe hatao; in-place update se time priority bachi rehti hai.
- Cancel ke liye id index wahan rakho jahan order ki zindagi hai (`add`, `removeBest`, `cancel`), aur khaali level hamesha hatao.
- Price levels: `TreeMap` per side, bids reverse order, best = `firstEntry()`. `BigDecimal` key ke liye `compareTo` wala map, `HashMap` nahi.
- AI ka "almost right": sirf read end badalna, fill ke baad purani condition, HashMap with `BigDecimal`, bids natural order.

::: card
@q Same price pe naya order purane se pehle trade ho raha tha. Cause kya tha?
@a `PriceLevel` `ArrayDeque.push` se add kar raha tha, jo `addFirst` hai, aur `peek`/`pop` bhi head se padhte hain. Level LIFO stack ban gaya. Fix: `addLast`, taaki head hamesha sabse purana order ho.
:::

::: card
@q `ArrayDeque` mein `push`, `pop`, `peek` aur `offer`, `poll` mein kya farak hai?
@a `push` = `addFirst`, `pop` = `removeFirst`, `peek` = `peekFirst`: stack API, sab head pe. `offer` = `offerLast` (tail pe add), `poll` = `pollFirst`. Queue (FIFO) ke liye tail pe add karo aur head se nikalo.
:::

::: card
@q Partial fill bug kaise dikhta hai, aur fix kya hai?
@a SELL 10 pe BUY 4 ke baad bhi book pe 10 dikhte hain, kyunki loop sirf incoming ko `fill` karta tha. Fix: `resting.fill(qty)` bhi karo, aur resting ko `isFilled()` pe hatao, `qty == remaining` pe nahi.
:::

::: card
@q Partially filled order ko remove karke chhota order wapas add karna galat kyun hai?
@a Wo level ki back mein chala jaata hai aur time priority kho deta hai. Price-time priority mein partial fill order ki jagah nahi badalta; isliye order in place update hota hai.
:::

::: card
@q Cancel ke liye id index kahan rakhoge aur kahan-kahan update karoge?
@a `OrderBook` mein: `add` pe put, `removeBest` pe remove (fully filled order), `cancel` pe remove. Engine mein rakha toh match se fill hue orders index mein reh jaate hain aur unka cancel `true` lautata hai.
:::

::: card
@q Cancel ke baad khaali price level chhod diya toh kya toot-ta hai?
@a `bestBid()` ek ghost price dikhata hai, aur `peekBest` khaali level ka `first()` yaani null lautata hai, toh engine sochta hai side khaali hai aur neeche wale levels kabhi match nahi hote.
:::

::: card
@q Order book mein `BigDecimal` price ke liye `HashMap` ya `TreeMap`?
@a `TreeMap`: wo `compareTo` use karta hai, toh 100.0 aur 100.00 ek key hain, aur sorted hai toh best level `firstEntry()` hai. `HashMap` `equals` use karta hai jo scale bhi dekhta hai, toh ek price ke do levels ban jaate hain.
:::

::: card
@q Bids aur asks dono ke liye best level `firstEntry()` kaise banaoge?
@a Asks natural order (lowest first), bids `Comparator.reverseOrder()` ke saath (highest first). Phir dono sides ka code same rehta hai, aur depth bhi `values()` pe seedha loop hai.
:::

::: quiz
@q `ArrayDeque<Order> q`; `q.push(a); q.push(b); q.peek();` kya lautata hai?
@options
- `a`, kyunki wo pehle aaya
- `b`, kyunki `push` head pe add karta hai aur `peek` head padhta hai
- `null`, kyunki `push` sirf stack ke liye hai
- Exception, kyunki `peek` khaali deque pe chalta hai
@answer 2
@explain `push` = `addFirst`, `peek` = `peekFirst`. Dono head pe, toh ye LIFO hai. Time priority ke liye `addLast` chahiye.
:::

::: quiz
@q AI ne partial fill fix kiya: `incoming.fill(qty); resting.fill(qty); if (qty == resting.remaining()) book.removeBest(opposite);`. Kya hoga?
@options
- Sab sahi, tests pass
- Fully filled resting order hatega nahi (remaining ab 0 hai, qty nahi), book pe 0 quantity ke saath rahega, aur agla match `fill(0)` pe exception dega
- Partial fill pe order hat jaayega
- Trade galat price pe hoga
@answer 2
@explain Condition fill ke baad chalti hai, jab `remaining` pehle hi ghat chuka. Sahi check `resting.isFilled()` hai.
:::

::: quiz
@q SELL #1 10 @ 100 aur SELL #2 5 @ 100 rest kar rahe hain. BUY 4 aaya, phir BUY 8. Price-time priority mein doosre buy ke trades?
@options
- sell#2 se 5, sell#1 se 3
- sell#1 se 8
- sell#1 se 6, sell#2 se 2
- sell#2 se 8
@answer 3
@explain Pehla buy sell#1 se 4 leta hai, sell#1 ke 6 bache aur wo head pe hi rehta hai. Doosra buy pehle sell#1 ke 6, phir sell#2 se 2.
:::

::: quiz
@q `new BigDecimal("100.0").equals(new BigDecimal("100.00"))` aur `compareTo` ka result?
@options
- `true` aur `0`
- `false` aur `0`
- `false` aur `-1`
- `true` aur `-1`
@answer 2
@explain `equals` value aur scale dono dekhta hai (1000 scale 1 vs 10000 scale 2), `compareTo` sirf value. Isliye `HashMap<BigDecimal, ...>` ek price ke do levels bana deta hai aur `TreeMap` nahi.
:::

::: quiz
@q Bids ko `new TreeMap<>()` (natural order) mein rakha aur best bid `firstEntry()` se liya. Kya galat hoga?
@options
- Kuch nahi
- Best bid sabse **kam** price wali bid aayegi, toh incoming sell sabse sasti bid se trade karega
- `TreeMap` duplicate prices allow nahi karta
- Depth khaali aayegi
@answer 2
@explain Natural order mein first = lowest. Bids ke liye reverse comparator chahiye, ya `lastEntry()` + `descendingMap()`.
:::

::: quiz
@q Cancel ke liye id index engine mein rakha, `submit` pe put aur `cancel` pe remove. Kaunsa test fail hoga?
@options
- `cancel_removes_resting_order`
- `cancel_returns_false_for_filled_or_unknown`, kyunki match se fully fill hua order index mein reh gaya aur uska cancel `true` lautata hai
- `depth_lists_best_levels_first`
- Koi nahi
@answer 2
@explain Order book se do raaste jaata hai: cancel aur poora fill. Index ko dono pe update hona chahiye, isliye wo `OrderBook.removeBest` ke paas rehta hai.
:::
