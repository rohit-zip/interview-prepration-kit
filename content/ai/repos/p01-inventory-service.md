# Practice repo: Inventory Service

Ek chhota stock service: maal warehouse mein **receive** hota hai, order ke liye **reserve** hota hai, phir order **confirm** (ship) hota hai ya **release** (cancel). Repo mein 9 Java files aur ek plain-JDK `TestMain` hai. Abhi 6 tests pass aur 8 fail ho rahe hain. Teen parts hain, bilkul waise jaise AI-assisted round mein milte hain: ek bug, ek feature, ek optimisation.

Upar se **starter** download karo, IntelliJ mein AI assistant ke saath kholo, aur 60 minute ka timer lagao. Round ka format [ai-01](#/topic/ai-01) mein, naye code ko padhne ka tareeka [ai-02](#/topic/ai-02) mein, AI se kaam lene ka tareeka [ai-03](#/topic/ai-03) mein, aur debugging method [ai-04](#/topic/ai-04) mein hai.

| Minute | Kya karna hai |
|---|---|
| 0–8 | Tests chalao, repo ka map banao, interviewer ko bolo |
| 8–25 | Part 1: failing tests se cause tak, fix, sab tests dobara |
| 25–42 | Part 2: expiry feature |
| 42–55 | Part 3: `available()` ko O(1) |
| 55–60 | Kya kiya, kya risk hai, aage kya karte |

## Setup aur pehle 8 minute

1. Zip kholo, IntelliJ mein **Open** → folder, `src` pe right-click → **Mark Directory as** → **Sources Root**. `TestMain` run karo. Terminal se:

   ```text
   javac -d out $(find src -name "*.java") && java -cp out inventory.TestMain
   ```

2. Output padho, abhi code nahi. Kaun se tests fail ho rahe hain aur **kaise**: `AssertionError` (galat value), exception (code phat gaya), ya `UnsupportedOperationException` (feature hai hi nahi)? Ye teen alag kahaniyan hain.
3. Repo ka map, ek-ek line mein, zor se bolo:
   - `model/`: do records, `Product` (sku, name, threshold) aur `Reservation` (kis order ne kitna hold kiya, kab).
   - `repo/`: interface + in-memory implementation; products, on-hand stock, reservations, aur order ke hisaab se index.
   - `service/InventoryService`: saare rules; har public method `synchronized`.
   - `support/`: `MutableClock` (test time ko control karta hai), `Metrics` (query ne kitne reservation records padhe).
   - `TestMain`: tests ke groups ke comments hi task ke parts batate hain.
4. Ek invariant dhoondo jo sab kuch bandhta hai: **available = onHand - reserved**. Reserved kahan se aata hai? `repo.reservedQty(sku)`. Ye line Part 3 mein kaam aayegi.

::: tip
AI ko pehla prompt dene se pehle ye map tumhare dimaag (aur interviewer ke kaan) mein hona chahiye. "Repo explain karo" jaisa prompt time bachata nahi; tumhara khud ka 3 minute ka skim ek accha narrow prompt likhne layak context deta hai.
:::

## Part 1: failing tests pass karao

::: interview
"Teen tests fail ho rahe hain: `confirm_ships_reserved_stock`, `release_returns_every_line`, `low_stock_includes_items_at_threshold`. Inhe theek karo. Public API mat badalna."
:::

Do alag symptoms dikhenge: `confirm_ships_reserved_stock` pe `ConcurrentModificationException`, aur `release_returns_every_line` pe "mice after release: expected 10 but was 7", yaani order ki doosri line release hi nahi hui. Low-stock wala test alag aur simple hai.

<details class="disclosure"><summary>Hint</summary>

Pehle do failures ka cause ek hi hai. `release()` aur `confirm()` jis list pe loop chala rahe hain, wo list kahan se aati hai, aur loop ke andar `removeReservation` usi list ke saath kya karta hai? Ek line wale order aur do line wale order pe `ArrayList` ka iterator alag-alag behave karta hai.

</details>

### Good prompts to try

```text
Here is a failing test and its output:
  FAIL release_returns_every_line: AssertionError: mice after release: expected 10 but was 7
The test reserves 2 lines for one order and then calls release(orderId).
Below are InventoryService.release and InMemoryInventoryRepository.reservationsForOrder/removeReservation.
List the 2-3 most likely causes, ranked, and what you would check for each. Do not write a fix yet.
```

```text
Why can iterating an ArrayList with for-each and removing from the same list inside the loop
(a) throw ConcurrentModificationException for a 1-element list but
(b) finish silently and skip an element for a 2-element list?
Explain with the iterator's cursor and size.
```

### Where the AI tends to be almost right

- **Symptom fix in the service.** AI aksar `release()` mein `new ArrayList<>(repo.reservationsForOrder(orderId))` likh dega. Test pass ho jaata hai, par `confirm()` mein wahi bug reh jaata hai, aur kal koi teesra caller phir phasega. Cause repository hai: wo apni **andar ki live list** bahar de raha hai. Fix wahin karo (`List.copyOf`), phir dono callers apne aap theek.
- **`try/catch (ConcurrentModificationException)`.** Exception nigal lena "fix" nahi hai; do-line wala case abhi bhi chupchap galat hai.
- **`Iterator.remove()` suggest karna.** Service ke paas list ka iterator hai, par asli removal repository ke teen maps se hona hai; iterator se sirf ek list badlegi aur `reservations` map mein record reh jaayega.
- Low-stock pe AI threshold ko `<= threshold` ki jagah `< threshold + 1` kar de toh int ke liye sahi hai, par padhne mein bura; spec "at or below" hai, wahi likho.

<details class="disclosure"><summary>Solution walkthrough</summary>

**Cause 1: leaky live list.** `InMemoryInventoryRepository.reservationsForOrder` seedha `byOrder.getOrDefault(orderId, List.of())` lauta raha tha, yaani repository ki apni andar ki `ArrayList`. `release()` us pe for-each chalata hai, aur loop ke andar `removeReservation(r)` usi list pe `list.remove(r)` karta hai:

- Ek line: `next()` ke baad cursor 1, remove ke baad size 0. `hasNext()` `cursor != size` check karta hai → `1 != 0` → true, aur `next()` modCount ka badlav pakad leta hai → `ConcurrentModificationException`.
- Do lines: pehle `next()` ke baad cursor 1, remove ke baad size 1. `hasNext()` → `1 != 1` → false. Loop **chupchap** khatam, doosri line kabhi release hi nahi hui.

Fix source pe karo, taaki har caller safe ho:

```java nocheck
@Override
public List<Reservation> reservationsForOrder(String orderId) {
    return List.copyOf(byOrder.getOrDefault(orderId, List.of()));
}
```

**Cause 2: off-by-one.** "At or below the threshold" ka matlab `<=` hai:

```java nocheck
if (available(p.sku()) <= p.lowStockThreshold()) out.add(p.sku());
```

Saare tests dobara chalao: ab 9 pass, 5 fail (Part 2 aur Part 3 wale). Saying it aloud: "Do symptoms ka ek cause tha: repository apni internal list leak kar rahi thi. Maine fix repository mein kiya, service mein nahi, taaki `confirm` aur future callers bhi safe rahein."

</details>

## Part 2: reservation expiry

::: interview
"Customers cart mein maal reserve karke chhod dete hain. Har hold 15 minute ka hai: jo hold time `t` pe bana, wo `t + reservationTtl` pe expire ho jaata hai. `expireStale()` implement karo, jo batata hai kitne holds release hue, aur dhyaan rakho ki stale holds naye order ko block na karein."
:::

Tests: `expire_releases_stale_reservations`, `expire_keeps_fresh_reservations`, `reserve_ignores_stale_holds`. Time `MutableClock` se aata hai, `Instant.now()` se nahi; service ko constructor mein `Clock` mil raha hai.

<details class="disclosure"><summary>Hint</summary>

Boundary test dhyaan se padho: hold ke exactly 15 minute baad wo expired maana gaya hai. Aur "stale holds naye order ko block na karein" ka seedha matlab: `reserve()` availability check se pehle expiry chalaye.

</details>

### Good prompts to try

```text
Implement InventoryService.expireStale(). Context:
- Reservation is a record (id, orderId, sku, qty, createdAt).
- The service has Clock clock and Duration reservationTtl fields.
- InventoryRepository has allReservations() and removeReservation(Reservation).
Rule: a hold created at t is expired when now >= t + ttl. Return how many holds were released.
Return only the method, Java 21, no new dependencies, keep it synchronized like the other methods.
```

```text
Here is my expireStale() and the test expire_keeps_fresh_reservations. Walk through the test with the clock
values (10:00, 10:10, 10:15) and tell me which holds my code releases. Do not change the code.
```

### Where the AI tends to be almost right

- **`isAfter` boundary.** `now.isAfter(createdAt.plus(ttl))` likhega; exactly 15 minute pe hold zinda rehta hai aur `expire_releases_stale_reservations` fail hota hai. Rule "`now >= t + ttl`" hai, yaani `!now.isBefore(...)`.
- **`Instant.now()`** use karna, injected `clock` ko ignore karke. Test ka clock 2026 mein hai, toh sab kuch turant "expire" dikhega ya kabhi nahi.
- **Map pe iterate karte hue remove**: agar wo `reservations.values()` pe seedha loop chalaye aur andar remove kare, wahi Part 1 wali bimaari. `allReservations()` copy deta hai, usi pe loop karo.
- `reserve()` mein `expireStale()` jodna bhool jaana: pehle do tests pass, teesra fail.

<details class="disclosure"><summary>Solution walkthrough</summary>

```java nocheck
/** Holds qty units of sku for an order. Stale holds are expired first so they never block a new order. */
public synchronized long reserve(String orderId, String sku, int qty) {
    requireProduct(sku);
    if (qty <= 0) throw new IllegalArgumentException("qty must be positive");
    expireStale();
    int available = available(sku);
    if (available < qty) throw new InsufficientStockException(sku, qty, available);
    Reservation r = new Reservation(ids.incrementAndGet(), orderId, sku, qty, clock.instant());
    repo.addReservation(r);
    return r.id();
}

public synchronized int expireStale() {
    Instant now = clock.instant();
    int released = 0;
    for (Reservation r : repo.allReservations()) {          // a copy: safe to remove inside the loop
        if (!now.isBefore(r.createdAt().plus(reservationTtl))) {
            repo.removeReservation(r);
            released++;
        }
    }
    return released;
}
```

`expireStale()` ko `reserve()` ke andar se bulaaya gaya hai; dono same object pe `synchronized` hain aur Java ke locks reentrant hain, isliye deadlock nahi. `available()` khud kuch expire nahi karta: read ko state nahi badalni chahiye, aur tests expiry sirf `expireStale()` aur `reserve()` se maangte hain. Ye choice zor se bolo; production mein ek scheduled job har minute `expireStale()` chalayega.

</details>

## Part 3: `available()` ko fast banao

::: interview
"Sale ke din hazaaron reservations khule hote hain aur `available()` dheema ho jaata hai. Har call constant number of records padhe. Koi aur test nahi tootna chahiye."
:::

Test `available_reads_constant_records` 5,000 reservations banata hai aur `available("KB-01")` ko 100 baar bulata hai. `Metrics` gin raha hai ki kitne reservation records padhe gaye: abhi 500,000, target 100 ya kam. `reserved_totals_stay_correct_on_every_path` check karta hai ki naya tareeka reserve, release, confirm **aur** expiry, sab raaston pe sahi total de.

<details class="disclosure"><summary>Hint</summary>

`reservedQty(sku)` har call pe saare reservations scan karta hai. Ek running total per SKU rakho. Sawaal ye hai ki use kahan-kahan update karna hai: un sab jagah jahan reservation **aata** ya **jaata** hai. Kitni jagah hain wo?

</details>

### Good prompts to try

```text
InMemoryInventoryRepository.reservedQty(sku) scans every reservation (O(R) per call).
I want O(1): keep a Map<String, Integer> reservedBySku in the repository.
Show the changes to addReservation, removeReservation and reservedQty only.
Keep metrics.recordRead() called once per reservedQty call.
```

```text
List every code path in this repo that adds or removes a Reservation
(check InventoryService.reserve, release, confirm, expireStale and the repository).
For each, say whether it goes through addReservation/removeReservation.
```

### Where the AI tends to be almost right

- **Total service mein rakhna**, `reserve()` mein `+qty` aur `release()` mein `-qty`. `confirm()` aur `expireStale()` bhool jaata hai, aur `reserved_totals_stay_correct_on_every_path` pakad leta hai. Total wahin rakho jahan reservations ki zindagi hai: repository ke `addReservation` / `removeReservation`, jo har raasta use karta hai.
- **Double removal.** `removeReservation` ko do baar bulaane pe (jaise expiry aur release ek hi hold pe) total do baar ghat jaayega. Solution mein `reservations.remove(id) == null` pe early return isko rokta hai.
- **Cache with TTL suggest karna** (`available` ka result 1 second ke liye cache karo). Test pass ho sakta hai, par galat stock dikhega aur oversell ho sakta hai. Exactness chahiye, speed ke saath.
- `metrics.recordRead()` hata dena "kyunki ab scan nahi hai": test ka contract "at most 100 reads" hai, zero nahi; counter ko jhooth mat bolne do.

<details class="disclosure"><summary>Solution walkthrough</summary>

```java nocheck
private final Map<String, Integer> reservedBySku = new HashMap<>();

@Override
public void addReservation(Reservation r) {
    reservations.put(r.id(), r);
    byOrder.computeIfAbsent(r.orderId(), k -> new ArrayList<>()).add(r);
    reservedBySku.merge(r.sku(), r.qty(), Integer::sum);
}

@Override
public void removeReservation(Reservation r) {
    if (reservations.remove(r.id()) == null) return;        // already gone: don't subtract twice
    List<Reservation> list = byOrder.get(r.orderId());
    list.remove(r);
    if (list.isEmpty()) byOrder.remove(r.orderId());
    reservedBySku.merge(r.sku(), -r.qty(), Integer::sum);
}

@Override
public int reservedQty(String sku) {
    metrics.recordRead();
    return reservedBySku.getOrDefault(sku, 0);
}
```

Ab saare 14 tests pass. Zor se bolo: "Reservation sirf do jagah se aata-jaata hai, `addReservation` aur `removeReservation`. Total wahin update kiya, isliye confirm, release aur expiry teeno apne aap sahi. Trade-off: ek extra map, aur ye invariant ki koi reservation in methods ke bina add/remove na ho."

Agla step jo bol sakte ho: `expireStale()` abhi bhi har call pe O(R) hai, kyunki wo har hold scan karta hai. Expiry time se ordered `PriorityQueue` (ya `TreeMap<Instant, ...>`) se ye k expired holds ke liye O(k log R) ho jaata hai.

</details>

## What the interviewer grades here

| Kya dekhte hain | Strong signal | Weak signal |
|---|---|---|
| Orientation | Tests pehle chalaye, failure types alag kiye, map bola | Seedha AI se "fix all tests" |
| Root cause | Repository ki leaky list pakdi, fix wahin | Service mein copy, `confirm` abhi bhi toota |
| AI use | Narrow prompts, ranked hypotheses maange, diff padha | Poori files paste, bada diff bina padhe accept |
| Verification | Har part ke baad saare tests, boundary pe dhyaan | Sirf target test chalaya |
| Design sense | Total repository mein, double-removal guard | Total service mein, ek raasta chhoot gaya |
| Communication | Har fix ka cause aur trade-off ek line mein | Chup-chaap typing |

## Quick recap

- Pehle tests chalao aur failure ka **type** padho: wrong value, exception, ya missing feature.
- Part 1: ek cause, do symptoms. Repository apni live list leak kar rahi thi; fix source pe (`List.copyOf`), service mein patch nahi.
- `ArrayList` pe for-each ke andar remove: 1 element → CME, 2 elements → chupchap skip.
- Part 2: boundary "`now >= t + ttl`" = `!now.isBefore(...)`; time injected `Clock` se; `reserve()` pehle expire kare.
- Part 3: running total wahan rakho jahan data ki zindagi hai (`addReservation` / `removeReservation`), taaki har raasta cover ho.
- AI ka "almost right": symptom fix, `isAfter` boundary, service-level counter jo `confirm`/expiry bhool jaaye.

::: card
@q Ek order ki do lines release karne pe sirf pehli line kyun release hui, bina exception ke?
@a `release()` repository ki live `ArrayList` pe for-each chala raha tha aur `removeReservation` usi list se remove kar raha tha. Pehle remove ke baad cursor 1 aur size 1, toh `hasNext()` false: loop chupchap khatam. Ek line wale case mein cursor 1, size 0, `hasNext()` true aur `next()` pe CME.
:::

::: card
@q Part 1 ka fix service mein `new ArrayList<>(...)` se kyun nahi karna chahiye?
@a Kyunki cause repository hai: wo internal mutable list bahar de rahi hai. Service mein copy se `release` theek hota hai par `confirm` aur future callers abhi bhi phasenge. `reservationsForOrder` se `List.copyOf` lauto, sab callers safe.
:::

::: card
@q "Hold 15 minute mein expire hota hai" ko code mein kaise likhoge?
@a `!now.isBefore(createdAt.plus(ttl))`, yaani `now >= t + ttl`. `isAfter` likha toh exactly 15 minute pe hold zinda rahega, aur boundary test fail.
:::

::: card
@q `expireStale()` ko `reserve()` ke andar bulaana deadlock kyun nahi karta?
@a Dono `synchronized` methods same object pe hain aur Java ke intrinsic locks reentrant hain: jo thread lock pakde hai wo dobara le sakta hai.
:::

::: card
@q `available()` ko O(1) banane ke liye reserved total kahan rakhoge aur kyun?
@a Repository ke `addReservation` / `removeReservation` mein, kyunki har raasta (reserve, release, confirm, expiry) inhi se guzarta hai. Service mein rakha toh koi ek raasta (aksar confirm ya expiry) update karna bhool jaoge.
:::

::: card
@q Running total ke saath `removeReservation` mein kaunsa guard zaroori hai?
@a Agar record pehle hi hat chuka hai (`reservations.remove(id) == null`) toh kuch mat karo. Warna do baar remove hone pe total do baar ghat jaayega aur available badha hua dikhega.
:::

::: card
@q Is repo mein AI ka "almost right" Part 3 suggestion kaun sa hai jo tests pakadte hain?
@a Reserved counter service mein rakhna: `reserve` pe plus, `release` pe minus, par `confirm` aur `expireStale` bhool jaana. `reserved_totals_stay_correct_on_every_path` isi ke liye hai.
:::

::: card
@q Repo kholte hi pehle 8 minute mein kya karte ho?
@a Tests chalao, failures ke types alag karo (assertion, exception, unsupported), packages ka ek-line map bolo, aur core invariant dhoondo: available = onHand - reserved.
:::

::: quiz
@q Starter mein ek-line order pe `confirm()` `ConcurrentModificationException` deta hai, par do-line order pe `release()` sirf pehli line release karta hai. Sabse sahi explanation?
@options
- Do alag bugs hain, ek `confirm` mein aur ek `release` mein
- Ek hi cause: live list pe iterate karte hue usi list se remove; size aur cursor ke hisaab se kabhi CME, kabhi silent skip
- `synchronized` ki wajah se threads clash kar rahe hain
- `HashMap` ka iteration order random hai
@answer 2
@explain `ArrayList` iterator `cursor != size` se `hasNext` decide karta hai aur `next()` mein modCount check karta hai. 1 element: cursor 1, size 0 → `next()` → CME. 2 elements: cursor 1, size 1 → loop khatam, doosra element chhoot gaya.
:::

::: quiz
@q Hold 10:00 pe bana, TTL 15 minute. 10:15:00 pe `expireStale()` chala. Sahi behaviour (spec: `now >= t + ttl`)?
@options
- Hold zinda rehta hai, 10:15:01 pe expire hoga
- Hold expire hota hai
- Depends on the time zone
- Hold tabhi expire hoga jab `available()` bulaya jaaye
@answer 2
@explain `now` = 10:15 aur `t + ttl` = 10:15, toh `now >= t + ttl` true. `isAfter` wala code yahan galat jawab deta.
:::

::: quiz
@q Part 3 ke liye in mein se kaun sa change sabse safe hai?
@options
- `available()` ka result 1 second ke liye cache karo
- Service mein `reserved` counter, `reserve` pe plus aur `release` pe minus
- Repository ke `addReservation`/`removeReservation` mein per-SKU running total, `reservedQty` usse padhe
- `Metrics.recordRead()` hata do
@answer 3
@explain Har raasta inhi do methods se guzarta hai, toh total kabhi out of sync nahi hota. Cache galat stock dikhata hai, service counter raaste bhoolta hai, aur metric hatana test ko dhokha dena hai.
:::

::: quiz
@q AI ne `release()` ke liye ye fix diya: loop ko `try { ... } catch (ConcurrentModificationException e) { }` mein wrap karo. Problem?
@options
- Kuch nahi, test pass ho jaayega
- Exception nigal liya, aur do-line wala silent-skip bug abhi bhi hai; cause (live list) theek nahi hua
- `catch` checked exception ke liye hi hota hai
- Performance kharab hogi
@answer 2
@explain Symptom chhupa, cause wahi. Do-line case mein exception aata hi nahi, wahan bhi line chhoot rahi hai.
:::

::: quiz
@q `expireStale()` mein `repo.allReservations()` pe loop karke andar `removeReservation` bulaana safe kyun hai?
@options
- `allReservations()` ek copy (`List.copyOf`) lautata hai, toh loop wali list badalti nahi
- `LinkedHashMap` concurrent modification allow karta hai
- `synchronized` method mein CME nahi aata
- Kyunki reservations kam hain
@answer 1
@explain Copy pe iterate karo, original se remove karo: iterator ko kuch pata hi nahi chalta. `synchronized` threads ke beech ki baat hai, same thread ke andar ki CME se uska koi lena-dena nahi.
:::

::: quiz
@q Part 3 ke baad bhi kaunsa method har call pe saare reservations scan karta hai?
@options
- `available()`
- `reservedQty()`
- `expireStale()`
- `lowStock()`
@answer 3
@explain `expireStale()` har hold check karta hai, aur `reserve()` use har baar bulata hai. Agla sudhaar: expiry time ke hisaab se `PriorityQueue` ya `TreeMap`, taaki sirf expired holds dekhe jaayein.
:::
