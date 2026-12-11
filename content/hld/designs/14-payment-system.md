# Design: Payment System

Flipkart ya Swiggy pe "Pay ₹499" dabate ho, UPI app khulta hai, PIN daalte ho, aur order confirm. Peeche ek **payment system** hai jo PSP (Payment Service Provider: Razorpay, Stripe, Adyen, PayU jaisa) se baat karta hai, paise ka hisaab rakhta hai, aur ensure karta hai ki ek order ke liye customer se **ek hi baar** paisa kate. Yeh design baaki designs se alag hai: yahan QPS chhota hai par **galti ki keemat bahut badi** hai. Feed mein ek post miss ho jaaye toh koi notice nahi karta; ek payment double charge ho jaaye toh customer support ticket, chargeback, aur trust khatam.

Is chapter mein hum ek e-commerce company ka **pay-in** flow design karenge (customer se paisa lena, PSP ke through): payment state machine, idempotency keys end to end, PSP integration (hosted page, tokens, webhooks), double-entry ledger, PSP settlement files ke saath reconciliation, retries aur "unknown" states, aur PCI scope. [hld-16](#/topic/hld-16) (Saga), [hld-17](#/topic/hld-17) (idempotency) aur [hld-19](#/topic/hld-19) (outbox) yahan seedha kaam aate hain.

## Problem and scope

Hum ek marketplace ke andar ka **Payment service** bana rahe hain. Order service bolta hai "order 101 ke ₹499 lo". Payment service PSP ke saath payment create karta hai, customer ko PSP ke hosted page / SDK pe bhejta hai (card, UPI, netbanking, wallet), result webhook se leta hai, ledger mein entries likhta hai, order service ko batata hai, aur roz PSP ke settlement report se apna hisaab milata hai.

Clarifying questions:

- **Pay-in ya payout bhi?** Assume: pay-in (customer → hum). Seller payouts aur refunds high level pe.
- **Card data hum handle karenge?** Assume: **nahi**. PSP ka hosted checkout / SDK card details leta hai; hum sirf tokens aur references dekhte hain (PCI scope chhota).
- **Kitne PSPs?** Assume: ek primary, ek backup (failover / routing).
- **Currency?** Assume: INR primary, design multi-currency ready.
- **Scale?** Assume: ~5M payments/day, big sale pe 10x peak.
- **Consistency?** Paisa ka hisaab strongly consistent aur auditable; "exactly once charge" business requirement.

## Requirements

### Functional

- Order ke liye payment create karo, customer ko PSP checkout pe bhejo, result track karo.
- Payment status: succeeded / failed / pending, aur order service ko notify karo.
- **Double charge kabhi nahi**: retries, double clicks, network timeouts ke bawajood.
- Refunds (full / partial).
- Har paise ki movement **double-entry ledger** mein, immutable.
- Daily **reconciliation** PSP settlement files ke saath; mismatches flag.
- Payment history aur audit trail (kisne kab kya badla).

### Non-functional

| Property | Target |
|---|---|
| Correctness | Zero double charges; ledger hamesha balanced; har PSP transaction ka internal record |
| Consistency | Payment state aur ledger ke liye strong (ACID); downstream notifications eventually |
| Availability | 99.99% for create-payment path (checkout ruke = revenue ruke) |
| Latency | Create payment p99 < 500 ms (PSP call excluded ya timeout-bounded) |
| Durability | Koi acknowledged payment record lose nahi; multi-AZ sync replication |
| Auditability | Append-only history, kuch bhi delete/overwrite nahi |
| Security | PCI scope minimal, secrets vault mein, webhooks signature verified |

### Out of scope

- PSP khud banana (card network, bank integration, UPI switch).
- Fraud/risk scoring ka ML (ek hook rakhenge).
- Seller payouts ki details, tax/invoicing, currency conversion.

## Back-of-the-envelope estimates

| Quantity | Math | Result |
|---|---|---|
| Payments/day | given | 5M |
| Avg TPS | 5M / 10^5 s | **~50 TPS** |
| Peak TPS (sale) | ~10–20× | **~500–1,000 TPS** |
| Payment attempts | retries, method switch: ~1.5 attempts/payment | ~75 attempts/s avg |
| Webhooks in | ~2–3 per payment (authorized, captured, ...) | ~150/s avg, ~2–3K/s peak |
| Ledger entries | ~3–4 postings/payment × 5M | ~20M rows/day |
| Ledger row size | ~200 B with indexes | ~4 GB/day → **~1.5 TB/year** |
| Payment rows | 5M × ~1 KB (with history) | ~5 GB/day |

Isse kya pata chala:

- 50–1,000 TPS ek achhe Postgres/MySQL primary ke liye bhi manageable hai. **Scale problem nahi hai; correctness problem hai.** Isliye relational DB with transactions, unique constraints aur strong consistency natural choice hai.
- Ledger ~1.5 TB/year: kuch saal baad partitioning (by month) aur archive chahiye, par sharding din 1 pe zaroori nahi.
- Peak sale pe PSP ki apni rate limits aur latency bottleneck ban sakte hain, hamara DB nahi.

## API design

**Create payment** (order service ya client call karta hai):

```http
POST /v1/payments
Idempotency-Key: 7c1e4b9a-order-101-attempt-1
Authorization: Bearer <service token>
{ "orderId": "order-101", "amount": 49900, "currency": "INR",
  "customerId": "cust_42", "returnUrl": "https://shop.example/orders/101/status" }

201 Created
{ "paymentId": "pay_9xk2", "status": "REQUIRES_ACTION",
  "next": { "type": "redirect", "url": "https://psp.example/checkout/cs_abc" },
  "expiresAt": "2026-12-11T09:29:00Z" }
```

- `amount` **minor units** mein (paise): 49900 = ₹499.00. Kabhi `double` mein paisa mat rakho.
- **Same `Idempotency-Key` dobara aaye**: same response return, naya payment nahi. Same key + alag body = `422` (galat use).

**Status**:

```http
GET /v1/payments/pay_9xk2
200 OK
{ "paymentId": "pay_9xk2", "orderId": "order-101", "status": "SUCCEEDED",
  "amount": 49900, "currency": "INR", "method": "upi", "pspRef": "psp_pi_77Q" }
```

**PSP webhook** (PSP hamein call karta hai):

```http
POST /v1/webhooks/psp-a
PSP-Signature: t=1765444443,v1=5257a869e7...
{ "eventId": "evt_1Q9", "type": "payment.captured",
  "data": { "pspRef": "psp_pi_77Q", "merchantRef": "pay_9xk2", "amount": 49900 } }

200 OK          # only after the event is durably stored
```

**Refund**:

```http
POST /v1/payments/pay_9xk2/refunds
Idempotency-Key: refund-order-101-item-3
{ "amount": 19900, "reason": "item_returned" }
202 Accepted  { "refundId": "rf_31", "status": "PENDING" }
```

## Data model

Relational DB (Postgres/MySQL), multi-AZ synchronous replication. Kyun: ACID transactions (payment state + ledger + outbox ek transaction mein), unique constraints (idempotency ka asli guard), aur auditing ke liye mature tooling.

| Table | Main columns | Keys / indexes |
|---|---|---|
| `payments` | `payment_id, order_id, amount_minor, currency, status, psp, psp_ref, method, version, created_at, updated_at` | PK `payment_id`; unique `(psp, psp_ref)`; index `order_id` |
| `payment_events` | `payment_id, seq, from_status, to_status, reason, source (api/webhook/poller/recon), created_at` | PK `(payment_id, seq)`, append-only |
| `idempotency_keys` | `key, scope (client id), request_hash, status (IN_PROGRESS/DONE), response_json, created_at` | PK `(scope, key)`, TTL ~24 h–7 d |
| `webhook_inbox` | `psp, event_id, payload, received_at, processed_at` | PK `(psp, event_id)` = webhook dedupe |
| `ledger_transactions` | `txn_id, type (PAYMENT/REFUND/FEE/SETTLEMENT), ref_id, created_at` | PK `txn_id`; unique `(type, ref_id)` |
| `ledger_entries` | `entry_id, txn_id, account_id, direction (DEBIT/CREDIT), amount_minor, currency` | index `(account_id, created_at)`; append-only |
| `accounts` | `account_id, type (asset/liability/revenue/expense), owner, currency` | PK |
| `outbox` | `id, aggregate_id, event_type, payload, created_at, published_at` | [hld-19](#/topic/hld-19) pattern |
| `recon_items` | `date, psp, psp_ref, our_amount, psp_amount, fee, status (MATCHED/MISSING_OURS/MISSING_PSP/AMOUNT_MISMATCH)` | index `(date, status)` |

Rules jo DB level pe enforce hain:

- `ledger_entries` pe sirf INSERT (app user ke paas UPDATE/DELETE grant hi nahi). Galti sudhaarni ho toh **reversal entry**.
- `payments.status` update hamesha **optimistic lock** ke saath: `UPDATE ... SET status = ?, version = version + 1 WHERE payment_id = ? AND version = ?` ([sql-15](#/topic/sql-15)).
- Shard key (jab zaroorat ho): `merchant_id` ya `payment_id`. Ledger ke liye `account_id` se partition, time se archive.

## High-level design

```mermaid
flowchart LR
    C["Customer app"] -->|"place order"| OS["Order service"]
    OS -->|"create payment + idempotency key"| PS["Payment service"]
    PS -->|"create PSP payment"| PSP["PSP (hosted checkout)"]
    C -->|"redirect / SDK: card, UPI"| PSP
    PSP -->|"webhook (signed)"| WH["Webhook receiver"]
    WH --> PS
    PS --> DB[("Payments + ledger + outbox: SQL")]
    DB --> K["Kafka via outbox relay"]
    K --> OS
    K --> N["Notifications, analytics"]
    REC["Reconciliation job"] -->|"settlement file"| PSP
    REC --> DB
```

**Write path (happy path):**

1. Order service `POST /v1/payments` with `Idempotency-Key` bhejta hai. Payment service idempotency table check karta hai; naya hai toh `payments` row `CREATED` mein + key `IN_PROGRESS` ek transaction mein.
2. Payment service PSP API se payment/checkout session create karta hai, apna `paymentId` PSP ko **merchant reference + PSP-side idempotency key** ke roop mein deta hai. Status `REQUIRES_ACTION`, response (redirect URL) idempotency row mein save.
3. Customer PSP ke hosted page / SDK pe card ya UPI se pay karta hai. **Card details hamare servers ko chhoote hi nahi.**
4. PSP webhook bhejta hai `payment.captured`. Webhook receiver signature verify karta hai, `webhook_inbox` mein `(psp, event_id)` insert karta hai (duplicate = ignore), `200` return.
5. Processor ek DB transaction mein: payment `SUCCEEDED` (optimistic lock), `payment_events` row, **balanced ledger postings**, aur `outbox` event. Commit.
6. Outbox relay Kafka pe `PaymentSucceeded` publish karta hai; order service order confirm karta hai.

**Read path:** client ka return URL pe aana sirf UI hai; client hamare `GET /payments/{id}` ya order status poll karta hai. **Redirect ke query params pe bharosa nahi**; truth webhook / PSP status API se aata hai.

## Deep dives

### 1. Payment state machine

Payment ek state machine hai, aur har transition explicit, validated aur logged hona chahiye. "Status string kahin bhi update kar do" wala code hi double-processing aur ulte transitions (SUCCEEDED → FAILED) ka source hai.

```mermaid
stateDiagram-v2
    [*] --> CREATED
    CREATED --> REQUIRES_ACTION: PSP session created
    REQUIRES_ACTION --> PROCESSING: customer submitted
    PROCESSING --> SUCCEEDED: captured webhook
    PROCESSING --> FAILED: declined
    REQUIRES_ACTION --> EXPIRED: timeout, no attempt
    PROCESSING --> UNKNOWN: PSP call timed out
    UNKNOWN --> SUCCEEDED: status check or webhook
    UNKNOWN --> FAILED: status check or webhook
    SUCCEEDED --> PARTIALLY_REFUNDED: refund
    SUCCEEDED --> REFUNDED: full refund
    PARTIALLY_REFUNDED --> REFUNDED: rest refunded
```

Rules:

- **Terminal states** (`FAILED`, `EXPIRED`, `REFUNDED`) se koi transition nahi. `SUCCEEDED` se sirf refund wale.
- Transitions ek allowed-table se validate: `(from, event) → to`. Invalid transition = log + alert, ignore (out-of-order webhooks normal hain: `captured` pehle aa gaya, `authorized` baad mein, toh `authorized` ko ignore karo).
- Har transition `payment_events` mein append, saath mein `source` (api, webhook, poller, recon). Audit ke liye sona.
- Cards mein **authorize** aur **capture** alag ho sakte hain (pehle hold, shipping pe capture). UPI mostly direct success/failure. Model ko dono ke liye flexible rakho.

### 2. Idempotency keys end to end

Network har jagah fail ho sakta hai: client → us, us → PSP, PSP → us (webhook). Isliye **har hop pe idempotency**. Exactly-once delivery distributed system mein possible nahi; hum **at-least-once delivery + idempotent processing = effectively once** banate hain ([hld-17](#/topic/hld-17)).

| Hop | Duplicate kaise aata hai | Guard |
|---|---|---|
| Client/order service → Payment service | Double click, retry after timeout | `Idempotency-Key` header, `(scope, key)` unique; stored response replay |
| Payment service → PSP | Hamara retry after timeout | PSP-side idempotency key (zyada tar PSPs support karte hain) = hamara `paymentId` + attempt; merchant reference |
| PSP → Webhook | PSP retries till `2xx` | `webhook_inbox` unique `(psp, event_id)` |
| Payment processing | Webhook + poller dono same result laaye | State machine: already `SUCCEEDED` = no-op; optimistic lock |
| Ledger | Same event do baar process | `ledger_transactions` unique `(type, ref_id)` |
| Outbox → Kafka → Order service | Relay retry | Consumer side dedupe on `eventId` |

Idempotency key ka flow:

1. Request aayi → `INSERT (scope, key, request_hash, IN_PROGRESS)`. Unique violation = key pehle se hai.
2. Pehle se hai aur `DONE` → stored response return. `IN_PROGRESS` → `409 Conflict` ("pehli request abhi chal rahi hai, thodi der baad retry"). `request_hash` alag → `422`.
3. Kaam khatam → response save, `DONE`.
4. Crash beech mein hua aur key `IN_PROGRESS` mein atak gayi → lock timeout ke baad recovery job ya next retry PSP se status pooch ke aage badhata hai.

Neeche ek chhota demo: idempotent payment service + double-entry ledger. Retry pe same payment milta hai, PSP sirf ek baar call hota hai, aur ledger ka total hamesha zero (balanced).

```java run
enum Side { DEBIT, CREDIT }

record Posting(String account, Side side, long amount) {}

class Ledger {
    private final List<List<Posting>> journal = new ArrayList<>();
    private final Map<String, Long> balances = new TreeMap<>(); // debit = +, credit = -

    void post(String txnId, List<Posting> postings) {
        long debits = 0, credits = 0;
        for (Posting p : postings) {
            if (p.amount() <= 0) throw new IllegalArgumentException("amount must be positive");
            if (p.side() == Side.DEBIT) debits += p.amount(); else credits += p.amount();
        }
        if (debits != credits) {
            throw new IllegalStateException(txnId + " unbalanced: debits=" + debits + " credits=" + credits);
        }
        journal.add(List.copyOf(postings)); // append-only, never updated
        for (Posting p : postings) {
            long signed = p.side() == Side.DEBIT ? p.amount() : -p.amount();
            balances.merge(p.account(), signed, Long::sum);
        }
    }

    Map<String, Long> balances() { return balances; }
    int entries() { return journal.size(); }
    long total() { return balances.values().stream().mapToLong(Long::longValue).sum(); }
}

class FakePsp {
    int calls = 0;
    String charge(String idempotencyKey, long amount) {
        calls++;
        return "psp_" + idempotencyKey;
    }
}

record Payment(String id, String orderId, long amount, String status) {}

class PaymentService {
    private final Map<String, Payment> byKey = new LinkedHashMap<>(); // idempotency key -> result
    private final Ledger ledger;
    private final FakePsp psp;
    private int seq = 0;

    PaymentService(Ledger ledger, FakePsp psp) { this.ledger = ledger; this.psp = psp; }

    synchronized Payment pay(String idempotencyKey, String orderId, long amount) {
        Payment existing = byKey.get(idempotencyKey);
        if (existing != null) return existing; // retry: same answer, no second charge
        String paymentId = "pay_" + (++seq);
        psp.charge(idempotencyKey, amount);
        long fee = amount * 2 / 100; // 2% platform fee
        ledger.post(paymentId, List.of(
                new Posting("psp_receivable", Side.DEBIT, amount),
                new Posting("merchant_payable", Side.CREDIT, amount - fee),
                new Posting("fee_revenue", Side.CREDIT, fee)));
        Payment p = new Payment(paymentId, orderId, amount, "SUCCEEDED");
        byKey.put(idempotencyKey, p);
        return p;
    }
}

class Main {
    public static void main(String[] args) {
        Ledger ledger = new Ledger();
        FakePsp psp = new FakePsp();
        PaymentService service = new PaymentService(ledger, psp);

        Payment first = service.pay("key-order-101", "order-101", 50_000);   // amounts in paise
        Payment retry = service.pay("key-order-101", "order-101", 50_000);   // client timed out and retried
        Payment other = service.pay("key-order-102", "order-102", 20_000);

        System.out.println("first = " + first);
        System.out.println("retry = " + retry);
        System.out.println("same payment on retry: " + (first == retry));
        System.out.println("other = " + other);
        System.out.println("PSP charge calls: " + psp.calls);
        System.out.println("journal entries: " + ledger.entries());
        System.out.println("balances: " + ledger.balances());
        System.out.println("sum of all balances: " + ledger.total());

        try {
            ledger.post("bad_txn", List.of(
                    new Posting("psp_receivable", Side.DEBIT, 1_000),
                    new Posting("merchant_payable", Side.CREDIT, 900)));
        } catch (IllegalStateException e) {
            System.out.println("rejected: " + e.getMessage());
        }
    }
}
```

```output
first = Payment[id=pay_1, orderId=order-101, amount=50000, status=SUCCEEDED]
retry = Payment[id=pay_1, orderId=order-101, amount=50000, status=SUCCEEDED]
same payment on retry: true
other = Payment[id=pay_2, orderId=order-102, amount=20000, status=SUCCEEDED]
PSP charge calls: 2
journal entries: 2
balances: {fee_revenue=-1400, merchant_payable=-68600, psp_receivable=70000}
sum of all balances: 0
rejected: bad_txn unbalanced: debits=1000 credits=900
```

Demo mein `synchronized` aur in-memory map hai; production mein yahi guarantee **DB unique constraint** deta hai (do app instances pe bhi), aur PSP call ke beech crash ho toh recovery PSP status API se hoti hai (deep dive 5).

### 3. PSP integration: hosted page, tokens, webhooks

**Card data ko chhoona hi mat.** Teen common integration styles:

| Style | Card data kahan jaata hai | PCI scope |
|---|---|---|
| Redirect / hosted checkout page | Seedha PSP ke page pe | Sabse chhota |
| Embedded fields / iframe / mobile SDK | Customer device se seedha PSP | Chhota (page hamara, fields PSP ke) |
| Direct API (hum card number receive karein) | Hamare servers se hoke | Bahut bada (full PCI DSS audit) |

Hum hosted page / SDK lete hain. Saved cards ke liye PSP ek **token** deta hai (`tok_...` ya network token); hum sirf token store karte hain. India mein RBI ke card-on-file tokenization rules ke baad merchants actual card numbers store hi nahi kar sakte, toh tokens hi raasta hain.

**Webhooks** truth ka main source hain:

- **Signature verify** (HMAC with shared secret, timestamp ke saath taaki replay na ho sake). Fail = `400`, process mat karo.
- Pehle **durably store** (`webhook_inbox`), phir `200`. Processing async (worker). PSP ko jaldi `200` chahiye, warna woh retry karega.
- Duplicates aur **out-of-order** normal hain; dedupe `event_id` se, order state machine se handle.
- Webhook pe bhi pura bharosa na karo for amounts: important events pe PSP API se payment fetch karke amount/currency verify karo.
- Webhook kabhi aaye hi nahi (PSP outage) → **poller**: jo payments `PROCESSING`/`UNKNOWN` mein X minute se atke hain, unka PSP status API se pata karo.

**Multiple PSPs**: ek routing layer (method, success rate, cost ke hisaab se) aur PSP adapter interface. Ek PSP down ho toh naye payments doosre pe. Par **ek payment attempt ek hi PSP pe**; mid-flight switch = double charge ka risk.

### 4. Double-entry ledger

Ledger ka rule sau saal purana accounting rule hai: **har transaction mein debits ka total = credits ka total**. Paisa kabhi "paida" ya "gayab" nahi hota, sirf ek account se doosre mein move hota hai. Isse:

- Har point pe `sum(all balances) = 0` check kar sakte ho: bug turant pakda jaata hai.
- Har balance ka poora audit trail (kaunsi entries se bana).
- Refund, fee, chargeback sab naye balanced transactions hain; kuch update nahi hota.

₹500 payment, 2% platform fee ke saath:

| Account | Type | Debit | Credit |
|---|---|---|---|
| `psp_receivable` (PSP hamein dega) | asset | 50000 | |
| `merchant_payable` (seller ko dena hai) | liability | | 49000 |
| `fee_revenue` (hamari kamai) | revenue | | 1000 |

Jab PSP settlement karta hai (bank mein paisa aata hai, PSP ki apni fee kaat ke):

| Account | Debit | Credit |
|---|---|---|
| `bank_cash` | 49400 | |
| `psp_fee_expense` | 600 | |
| `psp_receivable` | | 50000 |

Ab `psp_receivable` us payment ke liye zero ho gaya: matlab PSP ne poora settle kar diya. Jo receivable zero nahi hua, woh **reconciliation ka sawaal** hai.

Implementation points:

- Amounts `long` minor units mein, currency har entry pe; ek transaction ke andar mixed currency nahi (FX ek alag transaction).
- Ledger write **payment state change ke saath same DB transaction** mein (ya ek ledger service jo idempotent `txn_id` leta hai). Dono alag DBs mein hain toh outbox + idempotent ledger consumer.
- Balances: hot accounts (jaise `fee_revenue`) pe har entry pe balance row update = lock contention. Balance ko entries se compute karo / periodic snapshot + delta, ya per-account sharded counters.

### 5. Reconciliation, retries aur unknown states

**Unknown state** payment ka sabse khatarnaak hissa hai. Hamne PSP ko "charge" bola aur **timeout** aa gaya. Paisa kata ya nahi? Pata nahi.

Galat jawab: "fail maan lo aur customer ko dobara try karne do" → agar pehla actually succeed hua tha, toh double charge.

Sahi jawab:

1. Status `UNKNOWN` set karo (customer ko "processing" dikhao, fail nahi).
2. Retry **same PSP idempotency key** ke saath (PSP duplicate nahi banayega, pehle wala result dega), ya PSP ka "get payment by merchant reference" call karo.
3. Poller exponential backoff ke saath ([hld-21](#/topic/hld-21)) tab tak poochhe jab tak terminal state na mile; webhook bhi aa sakta hai, jo pehle aaye.
4. Ek deadline ke baad bhi unknown → ops queue + reconciliation pakad lega.

**Reconciliation** (roz, aur bade merchants ke liye intraday): PSP ek settlement file / report deta hai (SFTP ya API): kaunse transactions settle hue, kitna amount, kitni fee. Job teen sources milata hai:

```mermaid
flowchart LR
    A[("Our payments + ledger")] --> M["Matcher by psp_ref"]
    B["PSP settlement file"] --> M
    C["Bank statement"] --> M
    M --> OK["MATCHED"]
    M --> X["Breaks: missing ours, missing PSP, amount mismatch"]
    X --> Q["Ops review + auto-fix rules"]
```

- **MISSING_OURS**: PSP ke paas successful payment hai, hamare paas `FAILED` ya `UNKNOWN` = webhook miss hua. Auto-fix: status update + ledger entries (ya auto-refund agar order cancel ho chuka).
- **MISSING_PSP**: hamare paas `SUCCEEDED`, PSP ke paas nahi = serious; investigate.
- **AMOUNT_MISMATCH**: fee alag, partial capture, currency issue.
- Breaks ka count aur age dashboard pe; "zero unexplained breaks" finance team ka daily goal hota hai.

Reconciliation hi woh **safety net** hai jo baaki saari guarantees ke peeche khada hai. Webhook miss ho, bug ho, ya PSP galti kare: din ke end tak pakda jaayega.

### 6. PCI scope (high level)

PCI DSS card industry ka security standard hai. Jitna card data tumhare systems se guzarta hai, utna bada audit aur compliance kaam.

- Hosted page / SDK + tokens = hamare servers pe raw card number (PAN) kabhi nahi aata, scope bahut chhota.
- Logs mein kabhi card number, CVV, PSP secrets ya auth tokens nahi (log scrubbing).
- PSP API keys, webhook secrets vault mein (KMS), rotation.
- Payment service ko alag network segment / account mein rakho, least-privilege access.

## Trade-offs and alternatives

| Decision | Option A | Option B | Hum kya chunte hain aur kyun |
|---|---|---|---|
| Database | Relational (ACID) | NoSQL (scale) | Relational: transactions, unique constraints; TPS chhota hai |
| Card capture | Direct API (hum card lein) | Hosted page / SDK + tokens | Hosted/SDK: PCI scope minimal |
| Source of truth for result | Client redirect | Webhook + PSP status API | Webhook + API: client redirect forge ho sakta hai |
| Duplicate protection | Best effort checks | Idempotency key + DB unique constraint at every hop | Har hop pe: at-least-once + idempotent = effectively once |
| Timeout handling | Mark failed | Mark UNKNOWN, query PSP | UNKNOWN: fail maana toh double charge ka risk |
| Money model | Single `balance` column update | Double-entry immutable ledger | Double-entry: audit, self-check (sum = 0), no lost updates |
| Downstream notify | Direct call after commit | Outbox → Kafka | Outbox: DB commit aur event atomic ([hld-19](#/topic/hld-19)) |
| Order + payment consistency | 2PC | Saga with compensation (refund) | Saga: PSP 2PC support nahi karta ([hld-16](#/topic/hld-16)) |

## Failures, bottlenecks and scaling

- **Sale day 10–20x**: hamara DB 1,000 TPS sambhal lega; pehle PSP rate limits aur latency hit honge. Multiple PSPs ke beech routing, timeouts tight, aur checkout pe circuit breaker ([hld-21](#/topic/hld-21)).
- **PSP outage**: naye payments backup PSP pe route; in-flight wale `UNKNOWN`, poller aur recon sambhalenge. Customer ko clear message.
- **Webhook flood / delay**: inbox table + async workers; backlog alert. Webhook endpoint stateless aur horizontally scaled.
- **DB primary failover**: sync replica (RPO ~0). Failover ke beech writes fail → client retries with same idempotency key, safe.
- **Hot ledger accounts**: platform revenue account pe har payment = contention. Balance on-read ya sharded sub-accounts.
- **Order cancelled but payment succeeded** (customer ne 20 min baad pay kiya, order expire): auto-refund compensation (Saga step).
- **Bug ne galat entries likh di**: ledger immutable hai, toh **reversal entries** + correct entries; history intact.

Alerts jo matter karte hain: payment success rate by PSP/method (sudden drop = PSP issue), `UNKNOWN` count aur age, webhook lag, idempotency `409` spikes, ledger imbalance (kabhi bhi ≠ 0 = page ops), recon breaks count/age, refund failure rate.

## How to run this in a 45-minute interview

| Minutes | Kya karna hai |
|---|---|
| 0–5 | Scope: pay-in via PSP, card data nahi chhoonge, refunds, scale |
| 5–8 | Estimates: chhota TPS, "correctness > scale" bolo |
| 8–13 | APIs: create payment with Idempotency-Key, webhook, status, refund |
| 13–18 | Data model: payments, events, idempotency, webhook inbox, ledger, outbox |
| 18–25 | HLD + happy path sequence (create → hosted page → webhook → ledger → outbox) |
| 25–40 | Deep dives: state machine, idempotency har hop, unknown/timeout, double-entry, reconciliation |
| 40–45 | Failures (PSP down, webhook miss), PCI, monitoring |

**L4 answer must cover**: PSP integration with hosted page, idempotency key on create payment, webhook handling, payment states, basic ledger, retries without double charge.

**L5 extras**: idempotency at every hop (table), UNKNOWN state + PSP status polling, double-entry with balanced postings and immutability, reconciliation with settlement files and break types, outbox + saga with refund compensation, hot account contention, PCI scope reasoning, multi-PSP routing.

Common follow-ups:

- **"Customer ne Pay do baar dabaya?"** Same idempotency key (order + attempt se derived), doosri request ko stored response ya `409`. PSP pe bhi same key.
- **"PSP call timeout ho gayi, ab?"** UNKNOWN, same key se retry ya status API, poller; kabhi blind fail nahi.
- **"Webhook aaya hi nahi?"** Poller stuck payments ko PSP se check karta hai; recon din ke end tak pakad leta hai.
- **"Exactly-once kaise?"** Network pe exactly-once delivery nahi hota; at-least-once delivery + har jagah idempotent processing = effectively once.
- **"Ledger mein galat entry?"** Delete/update nahi; reversal transaction + sahi transaction.

## Quick recap

- Payments mein QPS chhota, **correctness sab kuch**: relational DB, transactions, unique constraints.
- Payment ek **state machine** hai: explicit transitions, terminal states, har transition append-only log mein.
- **Idempotency har hop pe**: client key, PSP key, webhook event_id, ledger txn unique, consumer dedupe.
- PSP integration: hosted page/SDK + tokens (PCI scope chhota), **webhooks signed + stored-then-200**, poller backup.
- Timeout = **UNKNOWN**, fail nahi; PSP se status poochho.
- **Double-entry ledger**: har txn balanced, immutable, galti = reversal; `sum(balances) = 0` self-check.
- **Reconciliation** with PSP settlement files: matched vs breaks; yeh final safety net hai.
- Order aur payment Saga se jude: late success + cancelled order = auto-refund.

::: card
@q Payment system mein sabse important non-functional requirement kya hai, aur iska design pe kya asar?
@a Correctness: zero double charges, ledger hamesha balanced, har paise ka audit. TPS chhota hai (hazaaron mein), isliye relational DB with ACID transactions aur unique constraints, strong consistency, append-only history. Scale baad mein, correctness pehle.
:::

::: card
@q Idempotency key payment flow mein kahan kahan lagti hai?
@a Har hop pe: client se create-payment pe Idempotency-Key header (unique (scope, key)), PSP call pe PSP-side idempotency key, webhook pe event_id unique in inbox, ledger pe unique (type, ref_id), aur Kafka consumers pe eventId dedupe. At-least-once + idempotent = effectively once.
:::

::: card
@q Idempotency key ke saath concurrent duplicate request aaye toh?
@a Pehli request ne key IN_PROGRESS insert ki hai. Doosri ko unique violation milta hai: DONE ho toh stored response replay, IN_PROGRESS ho toh 409 (baad mein retry), aur same key alag body ho toh 422. Crash mein atki key ko timeout ke baad recovery PSP status se complete karti hai.
:::

::: card
@q PSP call timeout ho gaya. Payment ko failed kyun nahi maarte?
@a Ho sakta hai PSP ne actually charge kar diya ho aur sirf response lost hua. Fail maan ke customer ko retry karne diya toh double charge. Isliye status UNKNOWN, same idempotency key se retry ya PSP status API, poller with backoff, aur aakhir mein reconciliation.
:::

::: card
@q Double-entry ledger kya hai aur kyun?
@a Har transaction mein debits ka total = credits ka total; paisa ek account se doosre mein move hota hai, paida ya gayab nahi. Entries immutable, galti pe reversal. Fayde: sum(all balances) = 0 se bugs turant pakde jaate hain, poora audit trail, aur lost-update wali balance column problem nahi.
:::

::: card
@q Webhooks ko safely kaise handle karte ho?
@a Signature verify (HMAC + timestamp), pehle webhook_inbox mein (psp, event_id) unique ke saath durably store, phir 200 return, processing async. Duplicates aur out-of-order normal hain: dedupe event_id se, ordering state machine se. Important events pe PSP API se amount verify. Webhook na aaye toh poller.
:::

::: card
@q Client redirect ke "status=success" pe order confirm kyun nahi karte?
@a Redirect URL client ke haath mein hai, forge ho sakta hai, ya user tab band kar de toh aata hi nahi. Truth server-to-server signals se aata hai: signed webhook ya PSP status API. Redirect sirf UI ke liye.
:::

::: card
@q Reconciliation kya hai aur kaunse breaks milte hain?
@a Roz PSP ki settlement file (aur bank statement) ko apne payments/ledger se psp_ref pe match karna. Breaks: MISSING_OURS (PSP pe success, hamare paas fail/unknown: webhook miss), MISSING_PSP (hamare paas success, PSP pe nahi: serious), AMOUNT_MISMATCH (fee, partial capture). Yeh final safety net hai.
:::

::: card
@q PCI scope chhota kaise rakhte ho?
@a Card data hamare servers ko chhoona hi nahi chahiye: PSP ka hosted checkout ya embedded fields/SDK, aur saved cards ke liye sirf tokens. Logs scrub karo, secrets vault mein, payment service ko alag network segment mein. Direct card API lena = full PCI DSS audit.
:::

::: card
@q Order expire ho gaya par customer ne baad mein pay kar diya. Kya karoge?
@a Yeh Saga ka compensation case hai: payment SUCCEEDED aaya par order cancel hai, toh order service ya payment service auto-refund trigger karta hai (apni idempotency key ke saath) aur ledger mein refund transaction. Customer ko notify karo.
:::

::: card
@q Payment state machine kyun zaroori hai?
@a Explicit allowed transitions (from, event → to) ke bina out-of-order webhooks ya duplicate events SUCCEEDED ko FAILED bana sakte hain ya do baar process kar sakte hain. Terminal states lock ho jaate hain, invalid transitions log hote hain, har change append-only events table mein audit ke liye.
:::

::: card
@q Ledger mein galat entry chali gayi. Kaise theek karoge?
@a Update ya delete kabhi nahi; ledger immutable hai. Ek reversal transaction likho jo galat entries ko ulta kare (balanced), phir sahi transaction. History intact rehti hai aur audit ko pata chalta hai kya hua aur kab sudhara.
:::

::: quiz
@q Payment create karte waqt PSP ka response timeout ho gaya. Sahi next step?
@options
- Payment FAILED mark karo aur customer ko dobara pay karne do
- Payment ko UNKNOWN rakho aur same idempotency key se retry ya PSP status API se pata karo
- Naya PSP payment naye key ke saath bana do
- Kuch mat karo, customer khud support ko bolega
@answer 2
@explain Timeout ka matlab "pata nahi". Fail maana toh double charge ka risk. Same key se retry PSP ko duplicate banane se rokta hai, aur status API se asli result milta hai.
:::

::: quiz
@q Double-entry ledger mein ek ₹500 payment (2% platform fee) ke postings kya honge?
@options
- Debit psp_receivable 500; credit merchant_payable 490; credit fee_revenue 10
- Debit psp_receivable 500; credit merchant_payable 500; credit fee_revenue 10
- Sirf merchant balance column mein +490
- Credit psp_receivable 500; credit merchant_payable 490
@answer 1
@explain Debits (500) = credits (490 + 10). Option 2 unbalanced hai (510 credits), option 3 double-entry nahi, option 4 mein sirf credits hain.
:::

::: quiz
@q PSP webhook handler mein sahi order kya hai?
@options
- Process karo, ledger likho, phir signature check
- Signature verify, inbox mein (psp, event_id) unique ke saath store, 200 return, async process
- Turant 200 return karo bina store kiye, phir process
- Webhook ignore karo, sirf client redirect pe bharosa
@answer 2
@explain Verify pehle (fake webhooks), durable store phir 200 (taaki crash mein event lose na ho aur PSP retry rok de), dedupe event_id se.
:::

::: quiz
@q "Exactly-once" payment processing practically kaise achieve hota hai?
@options
- Network ko reliable bana ke
- 2PC across PSP and our DB
- At-least-once delivery + har hop pe idempotent processing
- Sirf ek server rakh ke
@answer 3
@explain Distributed systems mein exactly-once delivery possible nahi. Retries (at-least-once) + idempotency keys / unique constraints = effect sirf ek baar.
:::

::: quiz
@q Reconciliation mein "MISSING_OURS" break ka sabse likely reason?
@options
- PSP ne fee galat kaati
- Webhook miss hua ya process nahi hua, toh hamare paas payment FAILED/UNKNOWN hai jabki PSP pe success
- Customer ne refund maanga
- Ledger balanced nahi hai
@answer 2
@explain PSP ke paas successful transaction hai par hamara record match nahi karta. Fix: status update + ledger entries, ya order cancel ho chuka ho toh auto-refund.
:::

::: quiz
@q Payment service ke liye database choice ka sabse strong reason relational DB ke favour mein?
@options
- Bahut high write QPS
- Schema-less flexibility
- ACID transactions aur unique constraints jo state + ledger + outbox ko atomic aur duplicates ko impossible banate hain
- Built-in full text search
@answer 3
@explain Payments ka TPS chhota hai; asli zaroorat correctness ki hai. Ek transaction mein state change, ledger aur outbox, aur unique keys se idempotency.
:::

::: quiz
@q Card details ke liye PCI scope minimum kaise hota hai?
@options
- Card numbers encrypt karke apne DB mein rakho
- PSP ka hosted page / embedded SDK use karo aur sirf tokens store karo
- Card numbers sirf logs mein rakho
- CVV bhi store karo taaki repeat payment fast ho
@answer 2
@explain Raw card data hamare servers se guzra hi nahi toh audit scope bahut chhota. Encrypt karke store karna bhi full PCI scope mein aata hai, aur CVV store karna allowed hi nahi.
:::
