# Design: Stock Exchange

Stock exchange design interview ka "boss level" problem hai, aur interesting baat ye hai ki iska dil **distributed nahi hai**. Baaki designs mein hum sharding, eventual consistency aur horizontal scaling ki baat karte hain. Yahan ek symbol (jaise RELIANCE ya INFY) ki saari orders ko **ek hi thread, ek strict order mein** process karna padta hai, kyunki fairness ka matlab hi hai "jo pehle aaya, woh pehle bharega". Challenge ye hai ki is single-threaded dil ko microseconds mein chalao, crash ho toh ek bhi order khoye bina wapas lao, aur uska output hazaaron subscribers tak turant pahunchao.

Is chapter mein: order book aur matching engine (price-time priority), single-threaded deterministic matcher kyun, sequencer aur event log se replay, low-latency networking, market data fan-out, risk checks, aur hot standby. Concepts ke liye: Raft/leader election [hld-15](#/topic/hld-15), event sourcing [hld-19](#/topic/hld-19), idempotency [hld-17](#/topic/hld-17), queues [hld-18](#/topic/hld-18).

## Problem and scope

Hum **exchange** design kar rahe hain (NSE, NYSE, NASDAQ jaisa), broker app (Zerodha, Groww jaisa) nahi. Brokers (members) exchange se connect hote hain, buy/sell orders bhejte hain; exchange unhe match karke trades banata hai, brokers ko execution reports bhejta hai, aur poore market ko price data (market data) broadcast karta hai.

Clarifying questions:

- **Kaunse instruments?** Sirf equities (shares). Derivatives (F&O) out of scope, par design same rahega.
- **Order types?** Limit aur market orders, cancel, modify (cancel + replace). IOC/FOK ek line mein.
- **Kitne symbols aur kitna traffic?** ~10,000 symbols. Trading hours mein avg ~50K messages/s, peak ~5 lakh messages/s (algo trading ki wajah se cancel bahut zyada hote hain). Sabse hot symbol pe ~50K/s.
- **Latency target?** Order gateway se ack tak sub-millisecond, matching khud tens of microseconds. (Real exchanges ke published numbers alag alag hain; ye order of magnitude hai.)
- **Kaun connect karta hai?** Sirf registered brokers, co-location ya leased lines se. Retail users broker ke through aate hain.
- **Clearing aur settlement?** Out of scope (alag clearing corporation ka kaam, end-of-day files hum dete hain).

## Requirements

### Functional

1. Broker **new order** bhej sake: symbol, side (buy/sell), type (limit/market), price, quantity, client order id.
2. **Cancel** aur **modify** (cancel/replace) resting orders.
3. **Matching**: price-time priority. Best price pehle; same price pe jo order pehle aaya woh pehle.
4. **Execution reports**: har order ka ack, partial fill, full fill, cancel, reject, brokers ko real time mein.
5. **Market data**: trades, best bid/ask (L1), depth (L2), sabko ek saath, fairly.
6. **Pre-trade risk checks**: price bands, max order size/value, member ki credit/margin limit, kill switch.
7. End-of-day: trade files clearing ke liye, audit trail regulator ke liye.

### Non-functional

| Property | Target | Kyun |
|---|---|---|
| Matching latency | Tens of µs (engine ke andar), gateway-to-ack sub-ms | Algo traders isi pe compete karte hain |
| Fairness | Strict FIFO per price level, sabko market data ek saath | Regulatory aur trust |
| Determinism | Same input sequence → same trades, hamesha | Replay, standby, audit |
| Durability | Ack diya hua order ya trade kabhi lose nahi hona chahiye | Paisa hai, regulator hai |
| Consistency | Ek symbol ke liye ek hi total order, strong | Do engines alag trade nahi bana sakte |
| Availability | Trading hours mein failover seconds ke andar (ideal: sub-second) | Market band = news headline |
| Throughput | Peak ~5 lakh msg/s total, ~50K/s per hot symbol | Opening/closing auction aur news pe spikes |

### Out of scope

- Clearing, settlement, depository (shares ka actual transfer).
- Broker ka user app, portfolio, charts.
- Derivatives pricing, margin calculation ka exact formula.
- Auctions (pre-open session) ka detailed algorithm (ek line mein mention).

## Back-of-the-envelope estimates

Trading session ~6.25 ghante ≈ 22,500 seconds. Saare numbers **approximate** hain.

| Quantity | Math | Result |
|---|---|---|
| Messages/day | avg 50K/s × 22,500 s | **~1.1 billion** (orders + cancels + modifies) |
| Trades/day | maan lo ~5% messages trade banate hain | ~50 million |
| Peak input | opening/closing pe ~10x | **~5 lakh msg/s** |
| Event log size | 1.1B × ~100 B (binary encoding) | **~110 GB/day** → ~250 trading days → **~28 TB/year** |
| Order book memory | hot symbol: 1 lakh resting orders × ~100 B = 10 MB; saare symbols milaa ke | **few GB** → pura RAM mein |
| Market data rate | peak ~5 lakh updates/s × ~40 B | **~20 MB/s** ek feed |

Market data fan-out ka math sabse important hai:

```text
Unicast TCP: 1,000 subscribers x 20 MB/s = 20 GB/s egress from the publisher, and subscriber #1000 gets data later than #1
Multicast UDP: one 20 MB/s stream, the network switches copy it, everyone gets it at (almost) the same time
```

Conclusions: (1) poora state RAM mein fit hai, toh matching ke critical path pe **disk ya DB nahi** aayega, sirf sequential append-only log; (2) ek symbol ka 50K/s ek CPU core aaram se handle karta hai agar har order ~ microseconds le, toh **per-symbol single thread** kaafi hai; (3) market data ke liye **multicast**.

## API design

Exchanges REST/JSON use nahi karte: har message ka parsing cost aur HTTP overhead bahut zyada hai. Brokers **persistent TCP sessions** pe **FIX protocol** (industry standard tag=value format) ya exchange ka apna **binary protocol** use karte hain (fixed-size fields, parse karna almost free). Readability ke liye neeche JSON-jaisa shape dikha rahe hain; wire pe ye binary hoga.

```jsonc
// NewOrder (broker -> exchange)
{
  "msgType": "NEW_ORDER",
  "sessionSeq": 918273,             // per-session sequence, gap = lost message
  "clOrdId": "BRK42-20261211-000913", // broker's own unique id, used for idempotency
  "account": "CLIENT-7781",
  "symbol": "INFY",
  "side": "BUY",
  "type": "LIMIT",                  // LIMIT | MARKET
  "timeInForce": "DAY",             // DAY | IOC | FOK
  "price": 152035,                  // integer ticks (paise), never a double
  "qty": 100
}
```

```jsonc
// ExecutionReport (exchange -> broker)
{
  "msgType": "EXEC_REPORT",
  "clOrdId": "BRK42-20261211-000913",
  "orderId": 88120034519,           // exchange-assigned
  "execType": "PARTIAL_FILL",       // ACK | PARTIAL_FILL | FILL | CANCELLED | REJECTED
  "lastQty": 40, "lastPrice": 152030,
  "leavesQty": 60, "cumQty": 40,
  "seq": 4410938211                 // global sequence number from the sequencer
}
```

```jsonc
// Cancel (broker -> exchange)
{ "msgType": "CANCEL", "clOrdId": "BRK42-...-000914", "origClOrdId": "BRK42-20261211-000913", "symbol": "INFY" }
```

Key points:

- **Price integer mein** (paise / ticks). `double` mein 0.1 + 0.2 ka drama exchange pe nahi chalega.
- **clOrdId = idempotency key** ([hld-17](#/topic/hld-17)): broker reconnect karke same order dobara bheje, toh exchange duplicate reject karta hai, double order nahi banta.
- **Session sequence numbers**: TCP connection toota toh broker "mujhe seq 918200 ke baad ke messages chahiye" bolke replay maang sakta hai.
- Market data alag channel pe: **UDP multicast** feed (incremental updates, har packet pe sequence number) + ek **TCP snapshot / retransmission** service gaps ke liye.

## Data model

Matching ke critical path pe koi database nahi hai. State teen jagah rehta hai:

**1. In-memory order book (per symbol)**

| Structure | Kya | Operation cost |
|---|---|---|
| `bids`: price → FIFO queue, price descending | Buy side levels | Best bid O(1)/O(log P) |
| `asks`: price → FIFO queue, price ascending | Sell side levels | Best ask O(1)/O(log P) |
| `orders`: orderId → order node | Cancel ke liye direct pointer | Cancel O(1) (doubly linked list node hata do) |

Production engines `TreeMap` se bhi tez structures use karte hain (price ticks pe array index, intrusive linked lists, preallocated object pools taaki GC na ho), par logic same hai.

**2. Event log (journal): source of truth**

```text
seq | ts (from sequencer) | type      | payload
----+---------------------+-----------+------------------------------------------
101 | 09:15:00.000120     | NEW_ORDER | INFY BUY LIMIT 1520.35 x 100 clOrdId=...
102 | 09:15:00.000131     | CANCEL    | orderId=88120034511
103 | 09:15:00.000140     | NEW_ORDER | INFY SELL MARKET x 40 ...
```

Append-only, sequenced, replicated. Order book is log ka **derived state** hai: log replay karo, same book wapas ban jaayegi (event sourcing, [hld-19](#/topic/hld-19)). Periodic **snapshots** (e.g. har kuch minute / har N events) taaki recovery mein poora din replay na karna pade.

**3. Off-critical-path stores** (log se async consumers bharte hain)

- `orders` aur `trades` tables ek analytical/relational DB mein: broker queries, reports, audit. Partition by trade date + symbol.
- Clearing ke liye end-of-day trade files.
- Long-term audit archive object store mein (regulators saalon ka data maangte hain).

## High-level design

```mermaid
flowchart LR
    B["Brokers (FIX or binary over TCP)"] --> GW["Order gateways (session, validation, throttle)"]
    GW --> RK["Risk engine (pre-trade checks)"]
    RK --> SQ["Sequencer (global seq + timestamp)"]
    SQ --> LOG[("Replicated event log")]
    SQ --> ME["Matching engines (symbol shards)"]
    SQ --> SB["Hot standby engines"]
    ME --> OUT["Output events (acks, fills)"]
    OUT --> GW
    OUT --> MD["Market data publisher"]
    MD --> MC["UDP multicast feed"]
    MC --> B
    OUT --> DC["Drop copy, reporting DB, clearing files"]
```

**Write path (new order):**

1. Broker gateway pe apne TCP session pe binary `NEW_ORDER` bhejta hai.
2. **Gateway**: session auth, message format validate, per-session throttle (e.g. N orders/s per member), clOrdId duplicate check.
3. **Risk engine**: price band ke andar? quantity/value limit? member ki credit limit bachi hai? Fail → turant REJECT report.
4. **Sequencer** har input ko ek global monotonic `seq` aur timestamp deta hai. Yahi woh point hai jahan "kaun pehle aaya" decide hota hai.
5. Sequenced event **replicated log** mein durable hota hai (primary + standby/replicas tak pahunchne ka ack).
6. Us symbol ka **matching engine** event process karta hai: match ho toh trades, warna book mein rest.
7. Output events (ACK, FILL, PARTIAL_FILL) gateway ke through broker ko, aur market data publisher ko.
8. Async consumers: drop copy (broker ka backup feed), reporting DB, clearing.

**Read path (market data):**

1. Publisher engine ke output se incremental updates banata hai (book level change, trade print), har packet pe feed sequence number.
2. UDP multicast se sab subscribers ko ek saath.
3. Subscriber ko gap dikhe (seq 501 ke baad 504), toh retransmission service se 502–503 maango, ya snapshot leke dobara sync karo.

## Deep dives

### 1. Order book aur matching engine (price-time priority)

Order book do sides ki list hai: **bids** (khareedne wale, highest price sabse upar) aur **asks** (bechne wale, lowest price sabse upar). Best bid < best ask hamesha; beech ka gap **spread** hai.

```text
          ASK 101.00 x 50        <- sellers, lowest ask on the inside
          ASK 100.00 x 30, 20    <- best ask (two orders, FIFO)
---------------- spread ----------------
          BID  99.00 x 40        <- best bid
```

**Price-time priority:** naya buy order aaya. Kya woh best ask ko "cross" karta hai (buy price ≥ best ask)? Haan, toh best ask level ki **pehli** order (sabse purani) se match, uski quantity khatam toh agli order, level khatam toh agla level. Jab tak naye order ki quantity bachi hai aur cross ho raha hai, chalte raho. Trade **resting order ke price** pe hota hai (jo book mein pehle se baitha tha, uska price "quote" tha).

| Order type | Behaviour |
|---|---|
| **Limit** | "Max itne mein khareedunga." Jitna cross hota hai match; baaki book mein rest karta hai |
| **Market** | "Jo bhi best price ho." Opposite side ko sweep karta hai; liquidity khatam toh baaki cancel (book mein market order rest nahi karta) |
| IOC | Immediate-or-cancel: jitna abhi match ho, baaki turant cancel |
| FOK | Fill-or-kill: poora abhi match ho sake toh hi, warna kuch nahi |

::: warn
Market orders khatarnaak hain: patli liquidity wale symbol pe market buy poori ask side ko kha sakta hai, bahut upar ke price tak. Isliye exchanges price bands / protection limits lagate hain (market order ko ek "worst acceptable price" tak cap karna). Risk deep dive mein aayega.
:::

Neeche ek chhota deterministic matching engine hai. Har price level ek FIFO queue hai, bids descending aur asks ascending `TreeMap` mein. Input pehle sequencer se number paata hai, phir matcher ke paas jaata hai.

```java run
import java.util.*;

enum Side { BUY, SELL }

record Order(long id, Side side, long price, long qty, boolean market) {}

record Trade(long buyId, long sellId, long price, long qty) {}

class OrderBook {
    // Each price level is a FIFO queue: same price, earlier order fills first (time priority).
    private final TreeMap<Long, ArrayDeque<long[]>> bids = new TreeMap<>(Comparator.reverseOrder());
    private final TreeMap<Long, ArrayDeque<long[]>> asks = new TreeMap<>();

    // Single-threaded and deterministic: same input sequence -> same trades, every time.
    List<Trade> submit(Order o) {
        List<Trade> trades = new ArrayList<>();
        TreeMap<Long, ArrayDeque<long[]>> opposite = o.side() == Side.BUY ? asks : bids;
        long remaining = o.qty();
        while (remaining > 0 && !opposite.isEmpty()) {
            Map.Entry<Long, ArrayDeque<long[]>> best = opposite.firstEntry();
            long bestPrice = best.getKey();
            boolean crosses = o.market()
                    || (o.side() == Side.BUY ? bestPrice <= o.price() : bestPrice >= o.price());
            if (!crosses) break;
            ArrayDeque<long[]> level = best.getValue();
            long[] resting = level.peekFirst();          // {orderId, remainingQty}
            long fill = Math.min(remaining, resting[1]);
            long buyId = o.side() == Side.BUY ? o.id() : resting[0];
            long sellId = o.side() == Side.SELL ? o.id() : resting[0];
            trades.add(new Trade(buyId, sellId, bestPrice, fill)); // trade at the resting order's price
            remaining -= fill;
            resting[1] -= fill;
            if (resting[1] == 0) level.pollFirst();
            if (level.isEmpty()) opposite.pollFirstEntry();
        }
        // A limit order rests with whatever is left; an unfilled market remainder is cancelled.
        if (remaining > 0 && !o.market()) {
            TreeMap<Long, ArrayDeque<long[]>> own = o.side() == Side.BUY ? bids : asks;
            own.computeIfAbsent(o.price(), p -> new ArrayDeque<>()).addLast(new long[]{o.id(), remaining});
        }
        return trades;
    }

    String depth() {
        StringBuilder sb = new StringBuilder();
        for (var e : asks.descendingMap().entrySet()) sb.append("  ASK ").append(e.getKey()).append(" x ").append(total(e.getValue())).append('\n');
        for (var e : bids.entrySet()) sb.append("  BID ").append(e.getKey()).append(" x ").append(total(e.getValue())).append('\n');
        return sb.toString();
    }

    private static long total(ArrayDeque<long[]> level) {
        long sum = 0;
        for (long[] r : level) sum += r[1];
        return sum;
    }
}

public class Main {
    public static void main(String[] args) {
        OrderBook book = new OrderBook();
        List<Order> input = List.of(
                new Order(1, Side.SELL, 101, 50, false),
                new Order(2, Side.SELL, 100, 30, false),
                new Order(3, Side.SELL, 100, 20, false),   // same price as #2, arrived later
                new Order(4, Side.BUY, 99, 40, false),
                new Order(5, Side.BUY, 100, 40, false),    // crosses: fills #2 fully, then 10 of #3
                new Order(6, Side.BUY, 0, 70, true),       // market buy: sweeps 100 then 101
                new Order(7, Side.SELL, 98, 60, false));   // crosses bid 99, rest stays at 98
        long seq = 0;
        for (Order o : input) {
            seq++; // the sequencer stamps every input before the matcher sees it
            String kind = o.market() ? "MARKET" : "LIMIT " + o.price();
            System.out.println("seq " + seq + ": order #" + o.id() + " " + o.side() + " " + kind + " qty " + o.qty());
            long filled = 0;
            for (Trade t : book.submit(o)) {
                filled += t.qty();
                System.out.println("  TRADE buy#" + t.buyId() + " sell#" + t.sellId() + " " + t.qty() + " @ " + t.price());
            }
            if (o.market() && filled < o.qty()) System.out.println("  market remainder " + (o.qty() - filled) + " cancelled");
        }
        System.out.println("Final book:");
        System.out.print(book.depth());
    }
}
```

```output
seq 1: order #1 SELL LIMIT 101 qty 50
seq 2: order #2 SELL LIMIT 100 qty 30
seq 3: order #3 SELL LIMIT 100 qty 20
seq 4: order #4 BUY LIMIT 99 qty 40
seq 5: order #5 BUY LIMIT 100 qty 40
  TRADE buy#5 sell#2 30 @ 100
  TRADE buy#5 sell#3 10 @ 100
seq 6: order #6 BUY MARKET qty 70
  TRADE buy#6 sell#3 10 @ 100
  TRADE buy#6 sell#1 50 @ 101
  market remainder 10 cancelled
seq 7: order #7 SELL LIMIT 98 qty 60
  TRADE buy#4 sell#7 40 @ 99
Final book:
  ASK 98 x 20
```

Dekho kya hua: order #5 (buy 40 @ 100) ne pehle #2 ko poora bhara (#2 pehle aaya tha) aur phir #3 se 10 liya; ye **time priority** hai. Market order #6 ne 100 pe bacha 10 aur phir 101 pe 50 liya, 10 bachaa toh cancel. Sell #7 @ 98 ne best bid 99 pe trade kiya (resting price), aur bacha 20 book mein rest hua. Is code ko kitni bhi baar chalao, output same; yahi determinism replay aur standby ka base hai.

Real engine mein cancel O(1) ke liye `orderId → node` index aur intrusive doubly linked list hoti hai; `ArrayDeque` se beech ka order nikaalna O(n) hai.

### 2. Single-threaded deterministic matcher per symbol kyun?

Pehli soch hoti hai: "Zyada throughput chahiye, toh multi-threaded matcher banao, locks lagao." Ye galat direction hai.

- **Ordering hi correctness hai.** Ek symbol ki do orders ka order badal gaya toh trades badal jaate hain (kaun fill hua, kis price pe). Multi-threading mein order locks pe depend karega, jo nondeterministic hai.
- **Locks mehenge hain.** Contended lock = microseconds, context switches, cache lines ka ping-pong. Single thread, data L1/L2 cache mein garam, koi lock nahi: ek order ka match ~1 µs ke aas paas ho sakta hai (approx).
- **Determinism free milta hai.** Same input log → same output. Isse replay, hot standby, aur audit sab possible hain (neeche).

Scale kaise? **Symbols ke hisaab se shard karo.** Symbols ek doosre se independent hain (INFY ki order RELIANCE ki book ko touch nahi karti). 10,000 symbols ko, maan lo, 50–100 engine threads/processes mein baant do, har ek apne symbols ka single writer. Hot symbols (index heavyweights) ko apna dedicated core.

Ye pattern "**single writer principle**" kehlata hai. LMAX (ek UK trading venue) ne apna architecture publicly describe kiya tha: ek business logic thread, poora state memory mein, inputs ek ring buffer (Disruptor) se, jo pehle journal aur replicate hote hain. Matching engines ka general design yahi idea follow karta hai.

::: interview
Interviewer poochhe "per-symbol ek hi thread? single point of bottleneck nahi?" Jawab: "Bottleneck tabhi jab ek symbol ka load ek core se zyada ho. Ek core lakhon simple operations/second kar sakta hai jab koi lock, I/O ya allocation na ho. Hum symbols ko shard karte hain, aur ek symbol ke andar ordering hi requirement hai, toh parallelism wahan galat cheez hai." Ye line senior signal hai.
:::

**Determinism ke rules** (engine ke andar):

- Wall clock mat padho. Timestamp sequencer deta hai, event ke saath aata hai.
- Randomness nahi. `HashMap` iteration order pe logic nahi.
- Koi external call nahi (DB, network) business logic ke beech.
- Floating point nahi: prices aur quantities integers.

### 3. Sequencer aur event log (replay)

**Sequencer** saare inputs (gateways se aaye orders, cancels, aur admin events jaise "trading halt") ko ek **total order** deta hai: monotonically badhta `seq`. Iske baad jo kuch hota hai, woh is sequence ka deterministic function hai.

Kahan sequence? Do common designs:

| Design | Kaise | Fayda | Nuksaan |
|---|---|---|---|
| Ek global sequencer | Saare inputs ek jagah se guzarte hain | Poore exchange ka ek order, audit simple | Single choke point; bahut tez hona chahiye |
| Per-shard sequencer | Har engine shard apna sequence | Parallel, scale | Cross-symbol order (jaise market-wide halt) ka coordination |

Common approach: **per partition sequencing**, aur market-wide events (halt, session change) har partition ke stream mein inject.

**Log pehle, matching baad (ya saath saath):** sequenced event ko pehle durable karo (local disk pe append + standby/replica ko replicate) aur tab result bahar bhejo. Agar engine ne trade bata diya aur phir crash hua bina log likhe, toh recovery ke baad woh trade "hua hi nahi", jabki broker ko fill mil chuka hai. Isliye rule: **koi output bahar nahi jaata jab tak uska input durable nahi**. Matching aur journaling parallel chal sakte hain (input ka copy ek thread journal karta hai, doosra match), par output tabhi release hota hai jab journal ack ho.

**Replay:** engine crash hua? Last snapshot load karo, us snapshot ke `seq` ke baad ke saare events log se replay karo. Determinism ki wajah se book bilkul wahi ban jaati hai jo crash se pehle thi. Output events (fills) bhi wahi banenge, par unhe dobara bhejna nahi hai (broker ke paas already hain); har output ka bhi seq hai, toh dedupe aasaan.

```mermaid
sequenceDiagram
    participant G as Gateway
    participant S as Sequencer
    participant L as Replicated log
    participant P as Primary engine
    participant H as Standby engine
    G->>S: NEW_ORDER (clOrdId)
    S->>L: append seq 4410938211
    L-->>S: durable on quorum
    S->>P: event seq 4410938211
    S->>H: same event
    P->>P: match, emit FILL
    H->>H: match, same FILL (not published)
    P-->>G: EXEC_REPORT seq 4410938211
```

### 4. Low-latency networking (high level)

Interview mein yahan bas concepts chahiye, kernel tuning ki details nahi:

- **Co-location**: brokers apne servers exchange ke data centre mein rakhte hain. Fairness ke liye exchanges har colo customer ko barabar length ke cables aur same network path dene ki koshish karte hain.
- **Binary protocols**: fixed-length fields, no JSON, no text parsing.
- **Kernel bypass**: special NICs aur libraries jo packets ko OS kernel ke network stack ke bina seedha user space tak laate hain (kernel ka har layer microseconds jodta hai).
- **Busy-spin aur CPU pinning**: engine thread apne dedicated core pe hamesha spin karta hai (sleep/wake ka latency nahi), aur OS ko us core pe kuch aur schedule nahi karne dete.
- **No GC on hot path**: Java mein bhi engines bante hain (LMAX Java mein tha), par objects preallocate/pool karte hain, off-heap buffers, taaki trading hours mein GC pause na aaye. Ya C++/Rust.
- **Mechanical sympathy**: data cache-friendly layout (arrays, not pointer-heavy trees), false sharing se bachna.
- **Measure tail latency** (p99, p99.9), average nahi. Ek 10 ms GC pause algo trader ke liye disaster hai.

### 5. Market data fan-out

Market data ke levels:

| Level | Kya hai | Kaun use karta hai |
|---|---|---|
| L1 | Best bid, best ask, last trade price | Retail apps, tickers |
| L2 | Har price level ka total quantity (depth, e.g. top 5/20 levels) | Active traders |
| L3 | Har individual order (add/cancel/execute) | Algo traders, HFT |

**Distribution:** engine output → market data publisher → **UDP multicast** groups (e.g. ek group per symbol range). Multicast mein publisher ek packet bhejta hai, network switches use copy karte hain, toh 1,000 subscribers ke liye bhi publisher ka load ek stream jitna, aur sab ko lagbhag ek saath milta hai (fairness).

UDP unreliable hai, toh:

- Har packet pe **feed sequence number**. Subscriber gap detect karta hai.
- Aksar **A/B feeds**: same data do alag multicast paths pe; subscriber dono sunta hai aur jo pehle aaye use leta hai (ek path pe packet gira toh doosre se mil jaata hai).
- **Retransmission service** (TCP): "502 se 503 bhejo".
- **Snapshot service**: late join ya bada gap → poora book snapshot + uske baad ke incrementals.

Retail tak: broker multicast feed consume karta hai aur apne apps ko WebSocket pe deta hai ([hld-03](#/topic/hld-03)), **conflation** ke saath: slow mobile client ko har tick nahi, har 100–250 ms ka latest state. Slow consumer ko poore stream ke peeche latkaana galat hai.

### 6. Risk checks

Risk checks do jagah:

| Check | Kahan | Example |
|---|---|---|
| Format, session, throttle | Gateway (stateless, parallel) | Galat symbol, quantity 0, member ne 1,000 orders/s ki limit todi |
| Price band / fat finger | Gateway ya risk engine | Last price se ±X% se bahar ka limit price reject; quantity × price > max order value reject |
| Credit / margin limit | Risk engine (stateful, per member) | Member ki bachi buying power se zyada exposure |
| Self-trade prevention | Matching engine | Same account ka buy apne hi sell se match na ho |
| Kill switch | Gateway + engine | Member ke saare orders turant cancel, naye block (runaway algo) |
| Market-wide circuit breaker | Engine / control plane | Index X% gira → poore market ka trading halt |

Stateful risk engine bhi **single writer per member** hota hai aur engine ki tarah sequenced input se chalta hai, taaki position ka hisaab deterministic rahe. Latency budget mein risk check microseconds ka hona chahiye; isliye limits memory mein, DB lookup nahi.

### 7. Hot standby aur recovery

Primary engine crash ho gaya, trading hours chal rahe hain. Kya karein?

- **Hot standby**: ek ya zyada standby engines **same sequenced input** consume karte hain aur bilkul same state rakhte hain (determinism!). Unka output publish nahi hota, bas compare/discard.
- **Failover**: primary ka heartbeat ruka → leader election (Raft jaisa consensus ya ek dedicated arbiter, [hld-15](#/topic/hld-15)) → standby promote. Standby already up to date hai, toh failover milliseconds se seconds mein.
- **Fencing**: purana primary zinda nikla (network partition tha)? Usse output publish karne se rokna zaroori hai (epoch/term number; purane term ka output gateway reject kare). Do primaries = do alag trades = disaster.
- **Output dedupe**: naya primary kuch outputs dobara bana sakta hai jo purane ne bhej diye the. Output seq se gateway/broker dedupe karta hai.
- **Log replication**: log ka quorum durable hona (e.g. 3 replicas mein se 2) ack se pehle, taaki ek machine jaane se acknowledged event na khoye.
- **Disaster recovery site**: doosre shehar mein async replica. Async isliye ki door ke site ka sync replication latency badha dega; DR pe switch karna manual, rare decision hai, aur thoda data reconcile karna pad sakta hai (ye trade-off openly bolo).
- **Day boundaries**: din ke end pe good-till-day orders expire, snapshot, log archive. Agle din fresh start.

## Trade-offs and alternatives

| Decision | Option A | Option B | Humne kya chuna aur kyun |
|---|---|---|---|
| Matching concurrency | Multi-threaded with locks | Single-threaded per symbol | **Single writer per symbol**: ordering = correctness, no locks, deterministic, symbols se shard |
| State storage | DB per order (ACID) | In-memory book + append-only log | **Memory + log**: DB round trip latency budget tod deta hai; log se durability aur replay |
| Durability point | Output pehle, log async | Log durable, phir output | **Log first**: ack diya hua kabhi lose nahi; latency thodi zyada par correct |
| Standby | Cold restart from log | Hot standby on same input | **Hot standby**: trading hours mein seconds ke andar failover |
| Broker protocol | REST/JSON | FIX / binary over TCP | **Binary/FIX**: parse cost, persistent session, sequence numbers |
| Market data | TCP per subscriber | UDP multicast + retransmit/snapshot | **Multicast**: ek stream, fair delivery; gaps ke liye TCP recovery |
| Prices | double | integer ticks | **Integer**: exact, deterministic |
| DR replication | Sync to far site | Async | **Async**: sync ka WAN latency har order pe lagega; DR failover rare aur manual |
| Language/runtime | Standard Java with GC | Allocation-free Java / C++ | **Allocation-free hot path** (kisi bhi language mein); GC pause tail latency maarta hai |

## Failures, bottlenecks and scaling

**10x pe kya tootega:**

- **Hot symbol**: ek symbol ka load ek core se zyada. Pehle per-member throttles aur order-to-trade ratio limits (algo spam), phir engine ke andar optimizations (array-based book, batching outputs). Ek symbol ko split karna practically nahi hota (ordering), isliye single-thread efficiency hi scale hai.
- **Sequencer/log throughput**: batching (ek replication round trip mein kai events), faster storage, per-partition sequencers.
- **Market data bandwidth**: multicast groups ko split karo (symbol ranges), L3 alag premium feed.
- **Gateways**: stateless-ish, horizontally scale (har broker session ek gateway pe pinned).

**Failure scenarios:**

| Failure | Impact | Recovery |
|---|---|---|
| Primary engine crash | Us shard ke symbols pe matching ruk gayi | Hot standby promote, fencing by term, output dedupe |
| Gateway crash | Us gateway ke broker sessions toot gaye | Broker doosre gateway pe reconnect, session seq se resend; clOrdId duplicates rokta hai |
| Multicast packet loss | Subscriber ka book galat | A/B feed, retransmission, snapshot |
| Runaway algo (member) | Lakhon galat orders | Throttle, kill switch, price bands |
| Market crash | Panic selling | Stock-level price bands, market-wide circuit breaker halt |
| Log replica disk full / slow | Ack latency badhti hai | Monitoring, quorum (ek slow replica wait nahi karata), capacity headroom |
| Bug in engine | Galat trades | Pre-market replay testing on yesterday ka log, kill switch, trade cancellation procedures (regulatory) |

**Monitoring:** gateway-to-ack latency p99/p99.9 (per gateway, per shard), engine queue depth, sequencer lag, log replication lag, standby lag (standby ka last seq vs primary), multicast gap rate per subscriber group, reject rate per member (risk spikes), order-to-trade ratio.

## How to run this in a 45-minute interview

| Minute | Kya karna hai |
|---|---|
| 0–5 | Scope: exchange vs broker, order types, symbols, latency target, clearing out of scope |
| 5–9 | Estimates: messages/s, state RAM mein fit, multicast vs unicast math |
| 9–13 | API: FIX/binary over TCP, clOrdId, integer prices, execution reports, market data feed |
| 13–20 | HLD: gateway → risk → sequencer → log → matching engines (symbol shards) → outputs → market data |
| 20–30 | Deep dive 1: order book, price-time priority, limit vs market; single-threaded matcher kyun |
| 30–38 | Deep dive 2: sequencer + log first + replay, hot standby + fencing |
| 38–43 | Market data fan-out, risk checks, failures |
| 43–45 | Recap |

**L4 (SDE-2) answer mein zaroor ho:** order book with two sorted sides + FIFO per level, price-time priority, limit vs market, in-memory engine sharded by symbol, durable log, risk checks, idempotent clOrdId.

**L5 signal:** single-writer principle aur determinism ko replay + hot standby se jodna, "log durable before output" rule, fencing/epochs on failover, multicast with gap recovery aur conflation, tail latency + GC awareness, sync vs async DR trade-off.

**Common follow-ups:**

- *"Cancel O(1) kaise?"* orderId → node map, har level ek doubly linked list; node unlink karo. Level khaali ho toh level hatao.
- *"Do orders same microsecond mein aaye toh kaun pehle?"* Jo sequencer ne pehle number diya. Fairness ka definition sequencer ka order hai.
- *"Engine restart hua toh broker ko duplicate fills milenge?"* Har output ka seq hai; replay outputs regenerate karta hai par publish nahi karte, ya gateway seq se dedupe karta hai.
- *"Matching engine mein DB kyun nahi?"* DB round trip milliseconds, hamara budget microseconds; durability log + replicas se aati hai, DB async reporting ke liye.
- *"Retail app ko live prices kaise?"* Broker multicast consume karke WebSocket pe conflated updates deta hai.

## Quick recap

- Exchange ka dil: per-symbol **order book** (bids desc, asks asc, har level FIFO) aur **price-time priority** matching. Trade resting order ke price pe.
- Limit order rest karta hai, market order sweep karta hai aur bacha cancel. IOC/FOK variants. Market orders pe protection bands.
- **Single-threaded deterministic matcher per symbol**: ordering = correctness, no locks, ~µs per order. Scale = symbols ko engines mein shard.
- **Sequencer** total order deta hai; **event log** source of truth; book = log ka derived state. Rule: **input durable hone se pehle output nahi**.
- Replay + snapshots se recovery; **hot standby** same input pe same state; failover pe **fencing** (term/epoch) aur output dedupe.
- Low latency: co-location, binary protocols, kernel bypass, pinned busy-spin cores, allocation-free hot path, integer prices.
- Market data: L1/L2/L3, **UDP multicast** + sequence numbers + A/B feeds + retransmit/snapshot; retail ko conflated WebSocket.
- Risk: gateway (format, throttle, bands) + stateful risk engine (credit) + self-trade prevention + kill switch + circuit breakers.

::: card
@q Price-time priority kya hai?
@a Matching ka rule: pehle best price (buy side pe highest bid, sell side pe lowest ask), aur same price pe jo order pehle aaya (sequencer ka order) woh pehle bharega. Har price level ek FIFO queue hai. Trade resting order (jo book mein pehle se tha) ke price pe hota hai.
:::

::: card
@q Limit order aur market order mein kya farak hai?
@a Limit order ek price cap ke saath aata hai ("max 100 mein khareedunga"): jitna cross karta hai match, baaki book mein rest. Market order koi price nahi deta, opposite side ko best se sweep karta hai, aur liquidity khatam ho toh baaki cancel; woh book mein rest nahi karta. Market orders pe exchanges protection bands lagate hain taaki patli liquidity mein absurd price pe na bhare.
:::

::: card
@q Matching engine single-threaded per symbol kyun rakhte hain?
@a Ek symbol ke andar order hi correctness hai; multi-threading + locks se order nondeterministic hota hai aur contention microseconds kha jaata hai. Single writer, saara state memory/cache mein, koi lock nahi: har order ~µs. Determinism se replay aur hot standby free milte hain. Scale ke liye symbols ko alag engines/cores pe shard karte hain, kyunki symbols independent hain.
:::

::: card
@q Sequencer ka kya role hai?
@a Saare inputs (orders, cancels, halts) ko ek monotonic sequence number aur timestamp dena, yaani total order. "Kaun pehle aaya" ka official faisla yahi hai. Engine sirf is sequence ka deterministic function hai, toh same sequence replay karo toh same trades.
:::

::: card
@q "Input durable before output" rule kya hai aur kyun?
@a Koi fill ya ack broker ko tab tak nahi bhejte jab tak us input event ka log entry durable (quorum replicas pe) na ho jaaye. Warna engine ne trade bataya, crash hua, log mein event tha hi nahi, toh recovery ke baad trade gayab, par broker ke paas fill hai. Matching aur journaling parallel ho sakte hain, output release journal ack ke baad.
:::

::: card
@q Matching engine crash ke baad state kaise wapas laate ho?
@a Last snapshot load karo, phir snapshot ke seq ke baad ke saare events log se replay. Engine deterministic hai, toh book bilkul wahi ban jaati hai. Replay ke outputs dobara publish nahi karte (ya output seq se dedupe). Trading hours mein iske bajaye hot standby promote karte hain jo pehle se up to date hai.
:::

::: card
@q Hot standby failover mein split brain se kaise bachoge?
@a Leader election consensus (Raft jaisa) ya arbiter se, aur har leader ka ek term/epoch number. Gateway aur log sirf current term ke engine ka output accept karte hain; purana primary zinda nikla toh uska output reject (fencing). Saath mein output seq se dedupe.
:::

::: card
@q Matching engine ke critical path pe database kyun nahi?
@a Latency budget microseconds ka hai, DB round trip milliseconds. Saara state (order books) RAM mein fit hai. Durability append-only replicated log se aati hai (sequential write, batchable), aur orders/trades ka relational DB log se async bharta hai reporting ke liye.
:::

::: card
@q Market data ke liye UDP multicast kyun, aur packet loss ka kya?
@a Multicast mein publisher ek stream bhejta hai, switches copy karte hain: 1,000 subscribers ke liye bhi ek stream ka load aur sabko lagbhag ek saath data (fairness). TCP unicast mein 1,000 copies aur aakhri subscriber late. Loss ke liye har packet pe sequence number, A/B redundant feeds, TCP retransmission service, aur snapshot service.
:::

::: card
@q Pre-trade risk checks kaunse aur kahan?
@a Gateway pe stateless: format, session throttle, price band, fat-finger (max qty/value). Risk engine mein stateful: member ki credit/margin limit, single writer per member, memory mein. Engine mein self-trade prevention. Upar se kill switch (member ke saare orders cancel) aur market-wide circuit breakers.
:::

::: card
@q Prices double mein kyun nahi rakhte?
@a Floating point exact nahi hai (0.1 + 0.2 != 0.3), comparison aur sum mein galtiyan, aur platforms ke beech results alag ho sakte hain, jo determinism todta hai. Prices integer ticks (paise ya tick size ke multiples) mein, quantity bhi integer.
:::

::: quiz
@q Book mein SELL 100 x 30 (order A, pehle aaya) aur SELL 100 x 20 (order B, baad mein) hain. BUY LIMIT 100 x 40 aata hai. Kya hoga?
@options
- A se 20, B se 20
- A se 30, B se 10
- B se 20, A se 20
- Pura 40 book mein rest karega
@answer 2
@explain Same price pe time priority: A pehle aaya, toh A poora (30) bharega, phir B se bacha 10. B ke 10 book mein rehte hain.
:::

::: quiz
@q Ek symbol ke matching ko multi-threaded banana kyun galat idea hai?
@options
- Java mein threads support nahi hote
- Ek symbol ke andar orders ka sequence hi correctness hai; locks se ordering nondeterministic aur contention mehengi hoti hai
- Multi-threading se memory zyada lagti hai
- Exchanges ko throughput ki zaroorat nahi
@answer 2
@explain Price-time priority ek strict order maangta hai. Single writer deterministic hai, lock-free hai aur fast hai. Parallelism symbols ke across milta hai, ek symbol ke andar nahi.
:::

::: quiz
@q Engine ne broker ko FILL bhej diya, phir event log mein likhne se pehle crash ho gaya. Is problem ko kaunsa rule rokta hai?
@options
- Market orders ko disable karna
- Input event durable (quorum replicas) hone ke baad hi output release karna
- Har order ko DB mein sync likhna
- Brokers ko retry na karne dena
@answer 2
@explain Log first, output baad. Tab recovery ke baad bhi woh event log mein hoga aur replay same fill banayega, toh broker aur exchange ka state match karega.
:::

::: quiz
@q Hot standby engine bina koi state transfer kiye primary jaisa state kaise rakhta hai?
@options
- Primary har second apna memory dump bhejta hai
- Dono same sequenced input consume karte hain aur engine deterministic hai
- Dono ek shared database padhte hain
- Standby brokers se directly orders leta hai
@answer 2
@explain Determinism ka sabse bada fayda: same input sequence → same state. Standby bas output publish nahi karta jab tak promote na ho.
:::

::: quiz
@q Market data ko 1,000 subscribers tak fairly aur kam publisher load ke saath bhejne ka standard tareeka?
@options
- Har subscriber ko alag TCP connection
- REST polling every 100 ms
- UDP multicast with sequence numbers, plus retransmission/snapshot services
- Email digest
@answer 3
@explain Multicast ek stream bhejta hai jise network copy karta hai, sabko lagbhag ek saath milta hai. UDP loss ko sequence numbers, A/B feeds aur TCP recovery handle karte hain.
:::

::: quiz
@q Broker ka connection toota aur reconnect ke baad usne wahi order dobara bhej diya. Double order se kaun bachata hai?
@options
- Sequencer ka global seq
- Broker ka clOrdId (idempotency key) jiska duplicate gateway reject karta hai
- Market data feed
- Price band check
@answer 2
@explain clOrdId broker ka unique id hai. Exchange use track karta hai aur same clOrdId ka doosra NEW_ORDER duplicate maan ke reject karta hai.
:::

::: quiz
@q Matching engine ke andar kaunsi cheez determinism todegi?
@options
- Sequencer se aaya timestamp use karna
- Integer prices
- Engine ke andar System wall clock padhna aur HashMap iteration order pe logic
- Per-symbol single thread
@answer 3
@explain Wall clock aur hash iteration order replay pe alag ho sakte hain, toh same input se alag output aa sakta hai. Time sequencer se event ke saath aana chahiye aur data structures ordered hone chahiye.
:::
