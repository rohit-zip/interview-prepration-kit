# The code review round

Ab tak ke rounds mein code tum likhte the. Is round mein code kisi aur ka hai: ek class, ya 3–4 files, jo "ek junior ne PR raise kiya hai" ya "ye production service hai, isme issues hain" bolke di jaati hai. Kaam: bugs aur smells dhoondo, unhe priority mein lagao, har ek ka impact aur fix samjhao, aur aksar end mein usi code pe ek naya feature jodo. 45–60 minute, interviewer saamne baitha sun raha hai.

Ye round dikhne mein aasaan lagta hai ("galtiyan hi toh nikaalni hain"), par yahan log do tarah se fail hote hain: 15 minute formatting aur naming pe bolte rehte hain aur asli money bug ya race condition chhoot jaata hai, ya "main poora rewrite kar deta hoon" bol dete hain. Interviewer dekhna chahta hai ki tum **ek senior reviewer** ki tarah sochte ho: pehle kya production tod sakta hai, phir kya maintain karna mushkil banayega, aur sabse aakhir mein style.

Round types ka overview [mc-01](#/topic/mc-01) mein hai, aur jo Java toolkit (`Clock`, `BigDecimal`, custom exceptions) yahan fixes mein baar baar aayega wo [mc-02](#/topic/mc-02) mein. Is chapter mein: round kaise chalta hai, ek review method jo har baar kaam kare, Java smells ki checklist, comments kaise likhein aur bolein, 7 practice snippets (code, planted issues, fixed version, runnable demos), aur "ab isme feature jodo" wala part.

## Round kaise chalta hai

Format company aur team ke hisaab se badalta hai, par shape lagbhag yahi hoti hai:

- **Input**: ek ya kuch Java files. Kabhi shared IDE / CoderPad mein, kabhi GitHub-style PR diff mein, kabhi sirf screen pe ya printout pe. Kabhi saath mein tests hote hain, kabhi nahi.
- **Instruction**: "Review this as if it's a PR from a teammate" ya "This service has production issues, find them". Kabhi seedha: "Find the bugs, then add feature X."
- **Kaam ke teen hisse**: (1) review: issues dhoondo aur bolo, (2) fix: top issues ka fix likho ya samjhao, (3) extend: naya requirement usi code pe.
- **Viva style beech mein**: "Ye kitna serious hai?", "Production mein kaise pata chalega?", "Iska test kaise likhoge?"

| Minute (60 min round) | Kya karna hai |
|---|---|
| 0–5 | Intent samjho: code kya karta hai, kaun call karta hai, kitne threads, kya data. Sawaal poochho. |
| 5–25 | Passes mein padho (neeche wala method), har issue ek line mein note karo, severity ke saath |
| 25–35 | Prioritised list bolo: pehle blockers, impact + fix ke saath |
| 35–55 | Blockers fix karo, ek-do checks likho, phir extension |
| 55–60 | Wrap up: kya bacha hai, aage kya karte (tests, monitoring, follow-up PR) |

45 minute ho toh review 15 minute, present 7, fix + extend 18, baaki buffer.

::: interview
Shuruaat mein ye bolna bahut achha signal hai: "Main pehle 2 minute ye samajhta hoon ki code kya karna chahta hai aur kaun isko call karta hai, phir correctness se shuru karke style tak jaaunga. Agar time kam pada toh blockers pehle." Isse interviewer ko pata chal jaata hai ki tumhare paas method hai.
:::

## Kya grade hota hai

| Signal | Achha dikhta hai | Bura dikhta hai |
|---|---|---|
| Real bugs pehle | Money, race, security, data loss pehle 5 minute mein | Indentation, braces, Javadoc se shuru |
| Prioritisation | Har issue pe severity label, blockers alag | 20 issues ki flat list, sab barabar |
| Impact samjhana | "Do requests ek saath aayi toh balance negative ho jaayega" | "Ye thread-safe nahi hai" (bas) |
| Concrete fix | "`ConcurrentHashMap.compute` mein poora check+update" | "Isko theek karna padega" |
| Intent ka respect | Pehle poochha "back-to-back booking allowed hai?" | Apni assumption ko bug bol diya |
| Tone | Kind, specific, code ke baare mein, author ke baare mein nahi | "Ye kisne likha?", sarcasm |
| Safe extension | Pehle blockers fix, check likha, phir chhota change | Bina fix kiye feature, ya poora rewrite |
| Communication | Sochte hue bolte ho, interviewer ko saath lekar chalte ho | 15 minute chup, phir list padh di |

::: tip
Interviewer ke paas aksar ek "planted issues" ki list hoti hai, typically 8–15 items. Sab dhoondna zaroori nahi. Zaroori ye hai ki **top 3–4 serious wale zaroor milein**, aur jo mile unhe sahi severity di jaaye. Ek miss hua blocker 5 extra nits se zyada bhaari padta hai.
:::

## Review method: pehle intent, phir passes

### Step 0: intent samjho

Code padhne se pehle ye 30 second ke sawaal poochho (ya khud code se nikaalo):

- **Kaun call karta hai?** Ek CLI? HTTP controller? Agar Spring bean hai toh wo singleton hai, matlab **har request thread same object** use karta hai. Ye ek line poore concurrency pass ko decide karti hai.
- **Data kya hai?** Paisa? Personal info (email, phone, password)? Time? In teeno ke apne standard bugs hote hain.
- **Kitna data, kitne users?** 100 orders ya 10 lakh? N+1 aur overflow wale issues isi pe depend karte hain.
- **Behaviour ka intent?** "Expiry date inclusive hai?", "Back-to-back booking allowed?", "Coupon cart dekhte waqt count ho ya order pe?" Jab code aur comment alag baat kahein, wahi bug ka shak hai, par pehle poochho.

Public API (method names, Javadoc), tests aur `main` pehle padho: wo batate hain author kya *chahta* tha. Phir implementation padho aur dekho kya *karta* hai. Bug = dono ka farak.

### Passes ka order

Ek hi baar mein sab kuch dekhne ki koshish mat karo, dimaag beech mein atak jaata hai. Har pass ek sawaal ke saath padho:

| Pass | Sawaal | Kyun is order mein |
|---|---|---|
| 1. Correctness | Kya happy path sahi answer deta hai? | Galat answer = sab bekaar |
| 2. Edge cases | Empty, null, zero, negative, boundary, duplicate? | Production bugs zyadatar yahin |
| 3. Error handling | Failure pe kya hota hai? Exception kahan jaata hai? | Chupke se fail hona sabse mehenga |
| 4. Concurrency | Do threads ek saath aaye toh? | Sabse zyada miss hone wala bug |
| 5. Security | Input trusted hai? Secrets kahan jaate hain? | Ek line ka bug, company-level damage |
| 6. Design / coupling | Naya requirement aaye toh kitna hilega? | Extension part isi pe tikta hai |
| 7. Naming / readability | Naya banda 5 minute mein samjhega? | Maintainability |
| 8. Testability | Isko bina DB/clock ke test kar sakte ho? | Fix ko prove karne ke liye |
| 9. Performance / resources | Loop mein remote call? Leak? | Scale pe hi dikhte hain, par dikhte zaroor hain |

Pass 1–5 se blockers/majors aate hain, 6–9 se zyadatar minors aur nits (N+1 aur resource leak jaise exceptions ke saath).

### Checklist: typical Java smells, category-wise

**Correctness aur edge cases**

| Smell | Kyun dikkat | Fix |
|---|---|---|
| Paisa `double`/`float` mein | `0.1 + 0.2 != 0.3`, balance checks galat | `BigDecimal` (compare with `compareTo`) ya `long` paise |
| `a / 100 * b` integer division | `20 / 100 = 0`, discount gayab | Pehle multiply: `b * a / 100`, ya `BigDecimal` |
| Off-by-one at boundary (`>` vs `>=`, `<=` vs `<`) | Limit + 1 requests, expiry day pe coupon band | Boundary pe ek example likh ke check karo |
| `int` sum / product | Overflow chupchap galat number deta hai | `long`, `Math.addExact`, `Math.multiplyExact` |
| Division by `list.size()` | Empty list pe `ArithmeticException` | Empty case pehle handle |
| `equals` bina `hashCode` | HashMap/HashSet mein duplicates, lookup fail | Dono saath, ya `record` |
| Mutable field `hashCode` mein, object HashSet/HashMap key | Field badla toh `remove`/`contains` fail, entry leak | Keys immutable rakho (record), ya id pe key karo |
| `BigDecimal.equals` | `10.0` aur `10.00` equal nahi | `compareTo(...) == 0` ya `signum()` |
| `Integer`/`Long` pe `==` | 127 ke baad reference compare | `equals` |
| Null return "not found" ke liye | Caller bhool gaya toh NPE kahin door | `Optional`, ya exception with reason |

**Error handling**

| Smell | Kyun dikkat | Fix |
|---|---|---|
| `catch (Exception e) {}` ya sirf `printStackTrace()` | Failure chhup gaya, caller ko success laga | Specific exception pakdo, ya wrap karke cause ke saath rethrow |
| `catch` karke `return null` / `false` | "Duplicate" aur "DB down" ek jaise dikhte hain | Alag exceptions ya result type with reason |
| `new RuntimeException("error")` bina cause | Stack trace mein asli wajah gayab | `new X("context", e)` |
| Input validation nahi (negative amount, `start > end`) | Galat state system mein ghus jaata hai | Constructor / method entry pe fail fast |

**Concurrency** ([mt-02](#/topic/mt-02), [mt-05](#/topic/mt-05), [mt-09](#/topic/mt-09))

| Smell | Kyun dikkat | Fix |
|---|---|---|
| Singleton service mein `HashMap` / `ArrayList` field | Concurrent writes mein data corrupt, lost updates | `ConcurrentHashMap` + atomic ops, ya lock |
| Check-then-act (`if (!map.containsKey) put`) | Do threads dono check pass karte hain | `putIfAbsent`, `computeIfAbsent`, ya ek lock ke andar dono |
| Read-modify-write (`count++`, `put(get()+1)`) | Updates kho jaate hain | `AtomicLong`, `LongAdder`, `merge`, `compute` |
| Do objects pe lock, alag order mein | Deadlock (A→B aur B→A transfer) | Locks hamesha ek fixed order mein (id se sort) |
| `static` mutable state | Saare instances aur tests share karte hain | Instance field, dependency inject |
| Lock ke andar slow I/O | Saare threads wait karte hain | I/O bahar, ya per-key locking |

**Security**

| Smell | Kyun dikkat | Fix |
|---|---|---|
| String-concatenated SQL | SQL injection | `PreparedStatement` with `?` |
| Password plain text ya fast hash (MD5/SHA-1) mein | Leak hua toh sab passwords gaye | bcrypt / Argon2 / PBKDF2 (slow, salted) |
| Logs mein password, token, card, full PII | Logs bahut logon tak jaate hain | Mask karo, sirf ids log karo |
| User input se file path / class name | Path traversal, arbitrary access | Allow-list, normalise + check |

**Design, naming, readability**

| Smell | Kyun dikkat | Fix |
|---|---|---|
| God class (validation + DB + email + formatting ek class mein) | Har change sab kuch chhoota hai | Responsibilities alag (SRP, [lld-02](#/topic/lld-02)) |
| Boolean flag parameter (`apply(code, 500, true)`) | Call site pe `true` ka matlab nahi pata | Enum, ya alag method |
| Magic numbers (`+ 100`, `86400000`) | Matlab aur unit nahi pata | Named constant with unit, `Duration` |
| Internal mutable list/map return karna | Caller tumhari state badal deta hai | `List.copyOf`, unmodifiable view |
| Public mutable fields | Invariants koi bhi tod sakta hai | Private + immutable (record) |
| Naam jo jhooth bole (`getUser()` jo DB mein insert bhi karta hai) | Reader galat assume karta hai | Naam = kaam |

**Testability, performance, resources**

| Smell | Kyun dikkat | Fix |
|---|---|---|
| `LocalDate.now()`, `new Date()`, `System.currentTimeMillis()` logic ke andar | Time-based bugs test hi nahi ho sakte | `Clock` inject karo (test mein `Clock.fixed`) |
| `new` se dependency banana (`new SmtpClient()` method ke andar) | Fake nahi laga sakte | Constructor injection |
| Loop mein remote/DB call (N+1) | 1000 orders = 1000 network calls | Batch fetch (`findByIds`), phir map lookup |
| Stream/Connection/File bina try-with-resources | Exception pe leak, connections khatam | `try (var r = ...)` ([java-05](#/topic/java-05)) |
| Loop mein `String +=` | O(n²) copying | `StringBuilder` ya seedha writer mein |
| Cache/map jo kabhi shrink nahi hota | Memory leak, OOM ([java-17](#/topic/java-17)) | Eviction, TTL, bounded size |

::: note
`equals`/`hashCode` ka contract [java-03](#/topic/java-03) mein detail mein hai, HashMap ke andar kya hota hai wo [java-07](#/topic/java-07) mein. Concurrency fixes ke liye [mt-04](#/topic/mt-04) (locks) aur [mt-05](#/topic/mt-05) (atomics/CAS) dekh lo. [lld-04](#/topic/lld-04) ke "Interview traps" section mein aur chhote "kya galat hai" puzzles hain; yahan wale bade, multi-issue snippets hain.
:::

## Review comments kaise likhein aur bolein

### Severity labels

| Label | Matlab | Example |
|---|---|---|
| **Blocker** | Merge nahi ho sakta. Galat result, data/paisa loss, security hole, crash on normal input | Race se balance negative, SQL injection, discount hamesha 0 |
| **Major** | Real bug ya bada risk, par kam common path pe, ya maintainability pe bhaari | Off-by-one at limit, N+1, swallowed exception, untestable time |
| **Minor** | Kaam karta hai, par fragile ya unclear | Boolean flag param, magic number, internal list return |
| **Nit** | Taste / style, ignore bhi kar sakte ho | Naam thoda better, extra blank line, `final` missing |

Har comment ka format teen hisson ka: **what** (kya galat hai, kis line pe) → **why it matters** (concrete scenario ya impact) → **suggested fix** (exact API ya chhota snippet).

### Achhe aur bure comments

| Vague (bura) | Specific (achha) |
|---|---|
| "Thread safety issue." | "**Blocker:** `transfer` mein balance read aur write alag steps hain, aur ye singleton bean hai. Do concurrent transfers dono purana balance padh ke likhenge, ek debit kho jaayega aur wallet overdraw ho sakta hai. Fix: dono wallets pe id ke order mein lock lo, phir check + update ek saath." |
| "Don't use double." | "**Blocker:** paisa `double` mein hai. ₹0.30 wala user ₹0.10 ke teen transfer nahi kar paata kyunki teesre pe balance `0.0999…` hai. Fix: `BigDecimal` with scale 2, compare with `compareTo`." |
| "Bad naming." | "**Nit:** `apply` final payable return karta hai, discount nahi. `payableAfter(...)` ya result object return karo, warna caller galat field use karega." |
| "Why is this here??" | "**Question:** ye `+ 100` kya hai? Agar first-order bonus ₹100 hai toh `FIRST_ORDER_BONUS_PAISE` constant bana do, aur confirm kar lo ki ye max-discount cap ke andar aana chahiye ya bahar." |

::: tip
Tone ka rule: **code ke baare mein bolo, author ke baare mein nahi** ("this method reads..." / "ye method..." na ki "tumne galat likha"). Jahan sure nahi ho, sawaal ki tarah likho: "Kya back-to-back bookings allowed hain? Agar haan, toh line 14 unhe reject kar degi." Ek achhi cheez bhi bolo agar sach mein achhi hai ("validation constructor mein hai, ye achha hai") — ye fake politeness nahi, reviewer ka balance dikhata hai.
:::

### Round mein bolna kaise hai

Jab issues present karne ka time aaye, ek structure follow karo:

1. **Summary ek line mein**: "Code ka intent clear hai, par 3 blockers hain: money `double` mein, transfer race-prone hai, aur negative amount allowed hai. Baaki 4 majors aur kuch nits."
2. **Blockers ek ek karke**, har ek ke liye: line dikhao → scenario bolo ("agar do requests ek saath…") → fix bolo.
3. **Majors** thoda tez.
4. **Minors aur nits** ek saath, ek line mein: "Naming aur magic numbers ke kuch nits hain, wo main comments mein chhod deta hoon."
5. **Pucho**: "Kya main blockers ka fix likh ke dikhaun, ya pehle extension pe chalein?"

Scenario bolna sabse powerful cheez hai. "Thread-safe nahi hai" theory hai; "Thread T1 ne 100 padha, T2 ne bhi 100 padha, dono ne apna debit likha, ek debit gaayab" proof hai.

## Practice 1: Wallet transfer service

Context: ye ek Spring `@Service` hai (singleton). Har HTTP request apne thread pe `transfer` call karti hai.

```java
import java.util.HashMap;
import java.util.Map;

public class WalletService {
    private final Map<String, Double> balances = new HashMap<>();

    public void createWallet(String userId, double openingBalance) {
        balances.put(userId, openingBalance);
    }

    /** Moves money between two wallets. Returns false if the sender cannot afford it. */
    public boolean transfer(String fromUser, String toUser, double amount) {
        double fromBalance = balances.get(fromUser);
        if (fromBalance < amount) {
            return false;
        }
        balances.put(fromUser, fromBalance - amount);
        balances.put(toUser, balances.get(toUser) + amount);
        return true;
    }

    public double balanceOf(String userId) {
        return balances.get(userId);
    }
}
```

Padhne se pehle khud 5 issues dhoondo, phir neeche dekho.

### Issues (severity order)

| # | Severity | Issue | Impact | Fix |
|---|---|---|---|---|
| 1 | Blocker | Read-modify-write race on shared `HashMap` | Lost debit, overdraft, HashMap corruption | Per-wallet lock, dono locks id ke order mein |
| 2 | Blocker | Money as `double` | Rounding se galat "insufficient funds" aur drift | `BigDecimal` scale 2 |
| 3 | Blocker | `amount` negative / zero allowed | `transfer(b, a, -100)` = b ne a se paisa le liya | `amount > 0` validate |
| 4 | Major | `createWallet` existing wallet overwrite karta hai | Dobara call = balance reset | `putIfAbsent`, duplicate pe exception |
| 5 | Major | Unknown user pe `NullPointerException` (unboxing) | Confusing 500 error | Lookup helper with clear exception |
| 6 | Minor | `from == to` allowed | Pointless transfer, audit mein noise | Reject |
| 7 | Minor | `false` return: kyun fail hua pata nahi | Caller user ko sahi message nahi de sakta | `InsufficientFundsException` |

Race ka scenario (issue 1) interviewer ko table se dikhao. Asha ke paas ₹100 hai, do requests (₹70 aur ₹50) ek saath aati hain:

| Step | Thread T1 (₹70) | Thread T2 (₹50) | Map mein asha |
|---|---|---|---|
| 1 | `fromBalance = 100` | | 100 |
| 2 | | `fromBalance = 100` | 100 |
| 3 | `100 < 70`? nahi | `100 < 50`? nahi | 100 |
| 4 | `put(asha, 30)` | | 30 |
| 5 | | `put(asha, 50)` | **50** |

₹120 nikal gaye, balance ₹50 dikhta hai. Ek debit gaayab; sahi code mein doosra transfer "insufficient funds" pe reject hota (₹30 bache the, ₹50 maange). Ye random nahi hai: real traffic mein ek din zaroor hoga.

Issues 2, 3 aur 4 ka deterministic demo (same buggy class, `Main` ke andar copy):

```java run
import java.util.HashMap;
import java.util.Map;

public class Main {
    static class WalletService {
        private final Map<String, Double> balances = new HashMap<>();

        public void createWallet(String userId, double openingBalance) {
            balances.put(userId, openingBalance);
        }

        public boolean transfer(String fromUser, String toUser, double amount) {
            double fromBalance = balances.get(fromUser);
            if (fromBalance < amount) {
                return false;
            }
            balances.put(fromUser, fromBalance - amount);
            balances.put(toUser, balances.get(toUser) + amount);
            return true;
        }

        public double balanceOf(String userId) {
            return balances.get(userId);
        }
    }

    public static void main(String[] args) {
        WalletService w = new WalletService();
        w.createWallet("asha", 0.30);
        w.createWallet("ravi", 0.00);
        for (int i = 1; i <= 3; i++) {
            System.out.println("transfer #" + i + " of 0.10: " + w.transfer("asha", "ravi", 0.10));
        }
        System.out.println("asha has " + w.balanceOf("asha"));

        System.out.println("ravi sends -100: " + w.transfer("ravi", "asha", -100));
        System.out.println("asha " + w.balanceOf("asha") + ", ravi " + w.balanceOf("ravi"));

        w.createWallet("ravi", 0.00);
        System.out.println("after createWallet again, ravi has " + w.balanceOf("ravi"));
    }
}
```

```output
transfer #1 of 0.10: true
transfer #2 of 0.10: true
transfer #3 of 0.10: false
asha has 0.09999999999999998
ravi sends -100: true
asha -99.9, ravi 100.2
after createWallet again, ravi has 0.0
```

Teen line mein teen blockers: ₹0.30 wala user ₹0.10 ke teen transfer nahi kar paaya, negative amount se ravi ne asha ke ₹100 le liye, aur `createWallet` ne ravi ka balance mita diya.

### Fixed version

Per-wallet `ReentrantLock`, locks hamesha wallet id ke order mein (warna A→B aur B→A ek saath deadlock kar sakte hain, [mt-11](#/topic/mt-11)), `BigDecimal`, validation, aur clear exceptions. Concurrency demo sirf wo aggregates print karta hai jo join ke baad guaranteed hain: kul paisa same rehna chahiye.

```java run
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.Map;
import java.util.NoSuchElementException;
import java.util.Objects;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.locks.ReentrantLock;

public class Main {
    static final class InsufficientFundsException extends RuntimeException {
        InsufficientFundsException(String walletId, BigDecimal amount) {
            super("wallet " + walletId + " cannot pay " + amount);
        }
    }

    static final class Wallet {
        final String id;
        final ReentrantLock lock = new ReentrantLock();
        BigDecimal balance;                       // guarded by lock

        Wallet(String id, BigDecimal balance) {
            this.id = id;
            this.balance = balance;
        }
    }

    static final class WalletService {
        private final Map<String, Wallet> wallets = new ConcurrentHashMap<>();

        void createWallet(String id, BigDecimal opening) {
            Objects.requireNonNull(id, "id");
            if (opening.signum() < 0) throw new IllegalArgumentException("opening balance cannot be negative");
            Wallet fresh = new Wallet(id, opening.setScale(2, RoundingMode.UNNECESSARY));
            if (wallets.putIfAbsent(id, fresh) != null) throw new IllegalStateException("wallet exists: " + id);
        }

        void transfer(String fromId, String toId, BigDecimal amount) {
            if (amount == null || amount.signum() <= 0) throw new IllegalArgumentException("amount must be positive");
            if (fromId.equals(toId)) throw new IllegalArgumentException("cannot transfer to the same wallet");
            Wallet from = find(fromId);
            Wallet to = find(toId);
            Wallet first = from.id.compareTo(to.id) < 0 ? from : to;     // fixed lock order: no deadlock
            Wallet second = first == from ? to : from;
            first.lock.lock();
            try {
                second.lock.lock();
                try {
                    if (from.balance.compareTo(amount) < 0) throw new InsufficientFundsException(fromId, amount);
                    from.balance = from.balance.subtract(amount);
                    to.balance = to.balance.add(amount);
                } finally {
                    second.lock.unlock();
                }
            } finally {
                first.lock.unlock();
            }
        }

        BigDecimal balanceOf(String id) {
            Wallet w = find(id);
            w.lock.lock();
            try {
                return w.balance;
            } finally {
                w.lock.unlock();
            }
        }

        private Wallet find(String id) {
            Wallet w = wallets.get(id);
            if (w == null) throw new NoSuchElementException("unknown wallet: " + id);
            return w;
        }
    }

    public static void main(String[] args) throws InterruptedException {
        WalletService s = new WalletService();
        s.createWallet("asha", new BigDecimal("0.30"));
        s.createWallet("ravi", new BigDecimal("0.00"));
        for (int i = 0; i < 3; i++) s.transfer("asha", "ravi", new BigDecimal("0.10"));
        System.out.println("asha " + s.balanceOf("asha") + ", ravi " + s.balanceOf("ravi"));

        try {
            s.transfer("ravi", "asha", new BigDecimal("-100"));
        } catch (IllegalArgumentException e) {
            System.out.println("rejected: " + e.getMessage());
        }
        try {
            s.createWallet("ravi", BigDecimal.ZERO);
        } catch (IllegalStateException e) {
            System.out.println("rejected: " + e.getMessage());
        }

        // 4 threads move 1.00 back and forth 1000 times each, in both directions at once
        s.createWallet("acc-a", new BigDecimal("10000.00"));
        s.createWallet("acc-b", new BigDecimal("10000.00"));
        AtomicInteger done = new AtomicInteger();
        Thread[] threads = new Thread[4];
        for (int t = 0; t < threads.length; t++) {
            boolean aToB = t % 2 == 0;
            threads[t] = new Thread(() -> {
                for (int i = 0; i < 1000; i++) {
                    if (aToB) s.transfer("acc-a", "acc-b", BigDecimal.ONE);
                    else s.transfer("acc-b", "acc-a", BigDecimal.ONE);
                    done.incrementAndGet();
                }
            });
            threads[t].start();
        }
        for (Thread t : threads) t.join();
        BigDecimal a = s.balanceOf("acc-a"), b = s.balanceOf("acc-b");
        System.out.println("transfers=" + done.get() + " a=" + a + " b=" + b + " total=" + a.add(b));
    }
}
```

```output
asha 0.00, ravi 0.30
rejected: amount must be positive
rejected: wallet exists: ravi
transfers=4000 a=10000.00 b=10000.00 total=20000.00
```

Dono directions ke 2000-2000 transfers net zero hain, aur balance kabhi 8000 se neeche nahi ja sakta, isliye ye output har run pe same hai. Lock order na hota toh yahi program kabhi kabhi hang ho jaata.

::: interview
Follow-up aata hai: "Ye ek hi JVM ke liye hai. Do instances hon toh?" Jawab: in-memory locks kaam nahi karenge. DB mein `UPDATE wallet SET balance = balance - ? WHERE id = ? AND balance >= ?` (atomic conditional update, affected rows check karo), ya row locks (`SELECT ... FOR UPDATE`) id order mein, aur har transfer ek transaction + idempotency key ke saath. HLD ke payment design mein ye detail mein hai.
:::

## Practice 2: Coupon applier

Context: checkout service cart total pe coupon lagata hai. `apply` cart page pe bhi call hota hai (preview) aur order place hone pe bhi.

```java
import java.time.LocalDate;
import java.util.HashMap;
import java.util.Map;

public class CouponService {
    public static class Coupon {
        public String code;
        public int percentOff;      // e.g. 20 for 20%
        public int maxDiscount;     // rupees
        public LocalDate expiry;    // last day the coupon can be used
        public int usageLimit;
        public int used;
    }

    private final Map<String, Coupon> coupons = new HashMap<>();

    public void add(Coupon coupon) {
        coupons.put(coupon.code, coupon);
    }

    /** Returns the amount the customer pays, in rupees. */
    public int apply(String code, int cartTotal, boolean firstOrder) {
        Coupon c = coupons.get(code);
        if (c == null) {
            return cartTotal;
        }
        if (!LocalDate.now().isBefore(c.expiry)) {
            return cartTotal;
        }
        if (c.used > c.usageLimit) {
            return cartTotal;
        }
        int discount = cartTotal * (c.percentOff / 100);
        if (firstOrder) {
            discount += 100;
        }
        if (discount > c.maxDiscount) {
            discount = c.maxDiscount;
        }
        c.used++;
        return cartTotal - discount;
    }
}
```

### Issues (severity order)

| # | Severity | Issue | Fix |
|---|---|---|---|
| 1 | Blocker | `percentOff / 100` integer division: 20/100 = 0, discount hamesha 0 (100% ko chhod ke) | `cartTotal * percentOff / 100` (pehle multiply), ya `BigDecimal` |
| 2 | Major | `used > usageLimit`: limit 1 wala coupon 2 baar chalta hai | `used >= usageLimit` |
| 3 | Major | Comment kehta hai expiry "last day it can be used", par `!now.isBefore(expiry)` usi din reject karta hai | `today.isAfter(lastValidDay)`; intent confirm karo |
| 4 | Major | Payable negative ho sakta hai (cart ₹60, bonus ₹100) | Discount ko cart total pe cap karo |
| 5 | Major | `LocalDate.now()` logic mein: expiry ka koi test deterministic nahi, aur server ka timezone use hota hai | `Clock` inject karo |
| 6 | Major | `used++` preview pe bhi hota hai, aur race-prone hai | Alag `preview` / `redeem`; redeem atomic |
| 7 | Minor | Invalid / expired / limit: sab pe silently full price. User ko "coupon expired" nahi bata sakte | Result type with status |
| 8 | Minor | `boolean firstOrder` flag + magic `100` | Enum `CustomerType`, named constant with unit |
| 9 | Minor | Public mutable fields, `add` duplicate code overwrite karta hai | Immutable record + validation, duplicate reject |
| 10 | Nit | `int` rupees: paise ka scope nahi | `long` paise ya `BigDecimal` |

Demo: expiry 2099 rakha hai taaki `now()` output ko na chhuye. (Expiry wala bug is code mein test hi nahi ho sakta bina system date badle, yahi issue 5 hai.)

```java run
import java.time.LocalDate;
import java.util.HashMap;
import java.util.Map;

public class Main {
    static class CouponService {
        static class Coupon {
            String code;
            int percentOff;
            int maxDiscount;
            LocalDate expiry;
            int usageLimit;
            int used;
        }

        private final Map<String, Coupon> coupons = new HashMap<>();

        void add(Coupon coupon) {
            coupons.put(coupon.code, coupon);
        }

        int apply(String code, int cartTotal, boolean firstOrder) {
            Coupon c = coupons.get(code);
            if (c == null) return cartTotal;
            if (!LocalDate.now().isBefore(c.expiry)) return cartTotal;
            if (c.used > c.usageLimit) return cartTotal;
            int discount = cartTotal * (c.percentOff / 100);
            if (firstOrder) discount += 100;
            if (discount > c.maxDiscount) discount = c.maxDiscount;
            c.used++;
            return cartTotal - discount;
        }
    }

    static CouponService.Coupon coupon(String code, int pct, int max, int limit) {
        CouponService.Coupon c = new CouponService.Coupon();
        c.code = code;
        c.percentOff = pct;
        c.maxDiscount = max;
        c.expiry = LocalDate.of(2099, 12, 31);
        c.usageLimit = limit;
        return c;
    }

    public static void main(String[] args) {
        CouponService svc = new CouponService();
        CouponService.Coupon save20 = coupon("SAVE20", 20, 200, 1);
        svc.add(save20);
        svc.add(coupon("WELCOME", 10, 150, 1000));

        System.out.println("cart 1000 + SAVE20 -> pays " + svc.apply("SAVE20", 1000, false));
        System.out.println("again        -> pays " + svc.apply("SAVE20", 1000, false));
        System.out.println("SAVE20 used " + save20.used + " times, limit " + save20.usageLimit);
        System.out.println("cart 60 + WELCOME, first order -> pays " + svc.apply("WELCOME", 60, true));
    }
}
```

```output
cart 1000 + SAVE20 -> pays 1000
again        -> pays 1000
SAVE20 used 2 times, limit 1
cart 60 + WELCOME, first order -> pays -40
```

20% coupon ne ek paisa nahi kaata, limit 1 wala 2 baar use hua, aur ek order pe company customer ko ₹40 de rahi hai.

### Fixed version

Fixes ki list. Poora fixed code neeche "Extend" section mein hai, jahan isi version pe naya feature banta hai, toh yahan dobara nahi likha:

- `Clock` constructor mein inject; check `LocalDate.now(clock).isAfter(lastValidDay)`, matlab last day inclusive.
- `long` paise, aur `cartPaise * percentOff / 100` (pehle multiply, phir divide).
- `record Coupon` with compact-constructor validation (percent 1..100, limit kam se kam 1); duplicate code pe exception.
- `enum Status { APPLIED, UNKNOWN_CODE, EXPIRED, LIMIT_REACHED }` aur `record Quote(status, discountPaise, payablePaise)`, taaki UI sahi message dikha sake.
- `timesUsed >= usageLimit` pe reject; count sirf APPLIED pe badhta hai; `redeem` `synchronized` (in-memory ke liye kaafi, multi-instance mein DB pe conditional update).
- Discount `min(discount, maxDiscount, cart)` pe cap: payable kabhi negative nahi.
- `boolean firstOrder` ki jagah `enum CustomerType { NEW, RETURNING }`, aur `NEW_CUSTOMER_BONUS_PAISE = 100_00`.
- Cart page ke preview ke liye alag `quote(...)` jo count na kare.

Timezone ka ek chhupa trap bhi hai: server UTC pe chale aur code `LocalDate.now()` use kare, toh IST mein 1 Jan 00:00 se 05:30 tak coupon chalta rahega, kyunki UTC mein abhi 31 Dec hi hai. Clock ka zone business ka zone (yahan `Asia/Kolkata`) hona chahiye. Extend section ke checks mein ye case pinned hai. Ye sawaal bhi review mein poochho: "expiry kis timezone mein?"

::: warn
Payable 0 (cart ₹60, bonus ₹100) bhi ek product decision hai. Code ne ab negative hona roka hai, par "kya order free ho sakta hai?" product se poochna hai. Review mein aise points ko **question** label do, bug nahi.
:::

## Practice 3: Rate limiter

Context: API gateway ka filter har request pe `allow(clientId)` call karta hai. Limit: 5 requests per minute per client.

```java
import java.util.HashMap;
import java.util.Map;

public class RateLimiter {
    private final int limit;
    private final long windowMillis;
    private final Map<String, Long> windowStart = new HashMap<>();
    private final Map<String, Integer> counts = new HashMap<>();

    public RateLimiter(int limit, long windowMillis) {
        this.limit = limit;
        this.windowMillis = windowMillis;
    }

    public boolean allow(String clientId) {
        long now = System.currentTimeMillis();
        Long start = windowStart.get(clientId);
        if (start == null || now - start > windowMillis) {
            windowStart.put(clientId, now);
            counts.put(clientId, 0);
        }
        int count = counts.get(clientId);
        if (count > limit) {
            return false;
        }
        counts.put(clientId, count + 1);
        return true;
    }
}
```

### Issues (severity order)

| # | Severity | Issue | Fix |
|---|---|---|---|
| 1 | Blocker | Do `HashMap`, har request thread se read-modify-write. Lost updates (limit se zyada pass), HashMap resize ke beech corrupt | Ek `ConcurrentHashMap<String, Window>` aur `compute` mein poora decision |
| 2 | Major | `count > limit`: 5 ki jagah 6 requests pass | `count >= limit` pe reject |
| 3 | Major | `System.currentTimeMillis()` andar: window reset ka test sleep ke bina nahi; wall clock NTP se peeche bhi ja sakta hai | `LongSupplier` / `Clock` inject (prod mein monotonic `nanoTime` based) |
| 4 | Major | Maps kabhi shrink nahi hote: har naya client/IP hamesha ke liye memory mein | Idle windows ki periodic cleanup, ya bounded cache with expiry |
| 5 | Minor | `now - start > windowMillis`: window `windowMillis + 1` lambi | `>=` |
| 6 | Minor | Ek concept (window) do parallel maps mein: dono ko sync rakhna padta hai | Ek immutable `record Window(start, count)` |
| 7 | Minor | `limit <= 0`, `windowMillis <= 0` validate nahi | Constructor mein fail fast |
| 8 | Question | Fixed window boundary pe 2x burst deta hai (59th second pe 5, 61st pe 5) | Intent pucho; chahiye toh sliding window / token bucket ([lld-m12](#/topic/lld-m12)) |

Demo: buggy version (7 requests ek saath, ek hi minute mein) aur fixed version (manual clock, boundary, cleanup, aur 8 threads jinka sirf aggregate print hota hai):

```java run
import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;
import java.util.function.LongSupplier;

public class Main {
    static class OldRateLimiter {
        private final int limit;
        private final long windowMillis;
        private final Map<String, Long> windowStart = new HashMap<>();
        private final Map<String, Integer> counts = new HashMap<>();

        OldRateLimiter(int limit, long windowMillis) {
            this.limit = limit;
            this.windowMillis = windowMillis;
        }

        boolean allow(String clientId) {
            long now = System.currentTimeMillis();
            Long start = windowStart.get(clientId);
            if (start == null || now - start > windowMillis) {
                windowStart.put(clientId, now);
                counts.put(clientId, 0);
            }
            int count = counts.get(clientId);
            if (count > limit) return false;
            counts.put(clientId, count + 1);
            return true;
        }
    }

    static final class RateLimiter {
        private record Window(long startMillis, int count) {}

        private final int limit;
        private final long windowMillis;
        private final LongSupplier clock;
        private final ConcurrentHashMap<String, Window> windows = new ConcurrentHashMap<>();

        RateLimiter(int limit, long windowMillis, LongSupplier clock) {
            if (limit < 1 || windowMillis < 1) throw new IllegalArgumentException("limit and window must be positive");
            this.limit = limit;
            this.windowMillis = windowMillis;
            this.clock = clock;
        }

        boolean allow(String clientId) {
            boolean[] allowed = new boolean[1];
            windows.compute(clientId, (id, w) -> {                  // atomic per key
                long now = clock.getAsLong();
                if (w == null || now - w.startMillis() >= windowMillis) {
                    allowed[0] = true;
                    return new Window(now, 1);
                }
                allowed[0] = w.count() < limit;
                return allowed[0] ? new Window(w.startMillis(), w.count() + 1) : w;
            });
            return allowed[0];
        }

        /** Call from a scheduled task so idle clients do not stay in memory forever. */
        void evictIdle() {
            long now = clock.getAsLong();
            windows.entrySet().removeIf(e -> now - e.getValue().startMillis() >= windowMillis);
        }

        int trackedClients() {
            return windows.size();
        }
    }

    static int countAllowed(int calls, java.util.function.BooleanSupplier call) {
        int ok = 0;
        for (int i = 0; i < calls; i++) if (call.getAsBoolean()) ok++;
        return ok;
    }

    public static void main(String[] args) throws InterruptedException {
        OldRateLimiter old = new OldRateLimiter(5, 60_000);
        System.out.println("old: allowed " + countAllowed(7, () -> old.allow("c1")) + " of 7, limit 5");

        AtomicLong now = new AtomicLong(0);
        RateLimiter rl = new RateLimiter(5, 60_000, now::get);
        System.out.println("new: allowed " + countAllowed(7, () -> rl.allow("c1")) + " of 7, limit 5");
        now.set(59_999);
        System.out.println("t=59999 allowed? " + rl.allow("c1"));
        now.set(60_000);
        System.out.println("t=60000 allowed? " + rl.allow("c1"));
        rl.allow("c2");
        now.set(130_000);
        rl.evictIdle();
        System.out.println("tracked after cleanup: " + rl.trackedClients());

        RateLimiter shared = new RateLimiter(50, 60_000, () -> 0L);
        AtomicInteger allowed = new AtomicInteger();
        Thread[] threads = new Thread[8];
        for (int t = 0; t < threads.length; t++) {
            threads[t] = new Thread(() -> {
                for (int i = 0; i < 100; i++) if (shared.allow("hot-client")) allowed.incrementAndGet();
            });
            threads[t].start();
        }
        for (Thread t : threads) t.join();
        System.out.println("8 threads x 100 calls, limit 50 -> allowed " + allowed.get());
    }
}
```

```output
old: allowed 6 of 7, limit 5
new: allowed 5 of 7, limit 5
t=59999 allowed? false
t=60000 allowed? true
tracked after cleanup: 0
8 threads x 100 calls, limit 50 -> allowed 50
```

Purane version pe 8 threads chalate toh number har run pe alag aata (aur 50 se zyada), isliye wo print nahi kiya; fixed version mein `compute` per key atomic hai, toh exactly 50 guaranteed hai.

::: tip
`compute` ke lambda ke andar sirf in-memory kaam karo. Wahan DB call ya logging over network daala toh us key (aur kabhi same bin ki doosri keys) pe saare threads ruk jaayenge. Ye bhi ek achha review comment hai jab koi `compute` ke andar slow kaam kare.
:::

## Practice 4: User registration service

Context: sign-up API. `Connection` app start pe ek baar banta hai aur saare requests share karte hain.

```java
import java.sql.Connection;
import java.sql.ResultSet;
import java.sql.Statement;
import java.util.logging.Logger;

public class UserRegistrationService {
    private static final Logger log = Logger.getLogger("users");
    private final Connection conn;

    public UserRegistrationService(Connection conn) {
        this.conn = conn;
    }

    /** Creates the user and returns the new id, or null if the email is taken. */
    public Long register(String email, String password, String name) {
        log.info("Registering user " + email + " with password " + password);
        try {
            Statement st = conn.createStatement();
            ResultSet rs = st.executeQuery("SELECT id FROM users WHERE email = '" + email + "'");
            if (rs.next()) {
                return null;
            }
            st.executeUpdate("INSERT INTO users(email, password, name) VALUES ('"
                    + email + "', '" + password + "', '" + name + "')");
            ResultSet keys = st.executeQuery("SELECT MAX(id) FROM users");
            keys.next();
            return keys.getLong(1);
        } catch (Exception e) {
            e.printStackTrace();
            return null;
        }
    }
}
```

### Issues (severity order)

| # | Severity | Issue | Impact |
|---|---|---|---|
| 1 | Blocker | SQL string concatenation | `email = "x' OR '1'='1"` ya `name` mein `'); DROP ...`: SQL injection |
| 2 | Blocker | Password plain text store | DB leak = saare users ke passwords (aur wo doosri sites pe bhi reuse karte hain) |
| 3 | Blocker | Password (aur email) logs mein | Logs aggregator, support team, backups: sab jagah secret |
| 4 | Major | `SELECT MAX(id)` se apna id | Do sign-ups ek saath: dono ko same (galat) id mil sakta hai |
| 5 | Major | Check-then-insert race, aur DB pe unique constraint ka zikr nahi | Same email ke do accounts |
| 6 | Major | `catch (Exception)` + `printStackTrace` + `return null` | "Email taken" aur "DB down" dono `null`; caller user ko galat message deta hai |
| 7 | Major | `Statement` / `ResultSet` kabhi close nahi | Cursor / resource leak, kuch ghante baad DB errors |
| 8 | Major | Ek shared `Connection` saare threads mein | JDBC connection thread-safe nahi; `DataSource` (pool) se per-call connection lo |
| 9 | Minor | Email normalise nahi (`A@x.com` vs `a@x.com`), koi validation nahi | Duplicate accounts, khaali password |
| 10 | Minor | `Long` nullable return | Caller NPE; exception ya result type |

### Fixed version

```java
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.SQLIntegrityConstraintViolationException;
import java.sql.Statement;
import java.util.Arrays;
import java.util.Locale;
import java.util.Objects;
import java.util.logging.Logger;
import javax.sql.DataSource;

public class UserRegistrationService {
    /** Slow, salted hash (bcrypt / Argon2 / PBKDF2) lives behind this interface. */
    public interface PasswordHasher {
        String hash(char[] password);
    }

    public static class DuplicateEmailException extends RuntimeException {
        public DuplicateEmailException(String email) {
            super("email already registered: " + email);
        }
    }

    // Schema: CREATE UNIQUE INDEX ux_users_email ON users(email);  -- emails are stored lower-case
    private static final String INSERT_SQL = "INSERT INTO users(email, password_hash, name) VALUES (?, ?, ?)";
    private static final Logger log = Logger.getLogger(UserRegistrationService.class.getName());

    private final DataSource dataSource;
    private final PasswordHasher hasher;

    public UserRegistrationService(DataSource dataSource, PasswordHasher hasher) {
        this.dataSource = Objects.requireNonNull(dataSource);
        this.hasher = Objects.requireNonNull(hasher);
    }

    public long register(String rawEmail, char[] password, String name) {
        String email = normaliseEmail(rawEmail);
        if (password == null || password.length < 8) throw new IllegalArgumentException("password too short");
        if (name == null || name.isBlank()) throw new IllegalArgumentException("name is required");
        try (Connection c = dataSource.getConnection();
             PreparedStatement ps = c.prepareStatement(INSERT_SQL, Statement.RETURN_GENERATED_KEYS)) {
            ps.setString(1, email);
            ps.setString(2, hasher.hash(password));
            ps.setString(3, name.strip());
            ps.executeUpdate();                              // the unique index decides duplicates, atomically
            try (ResultSet keys = ps.getGeneratedKeys()) {
                if (!keys.next()) throw new IllegalStateException("no id returned for new user");
                long id = keys.getLong(1);
                log.info(() -> "registered user id=" + id);  // no email, no password
                return id;
            }
        } catch (SQLIntegrityConstraintViolationException e) {
            throw new DuplicateEmailException(email);
        } catch (SQLException e) {
            throw new IllegalStateException("could not register user", e);   // keep the cause
        } finally {
            Arrays.fill(password, '\0');
        }
    }

    private static String normaliseEmail(String raw) {
        if (raw == null || !raw.contains("@")) throw new IllegalArgumentException("invalid email");
        return raw.strip().toLowerCase(Locale.ROOT);
    }
}
```

::: note
`SQLIntegrityConstraintViolationException` har driver nahi phenkta (PostgreSQL driver generic `SQLException` deta hai with SQLState `23505`). Spring mein ye `DuplicateKeyException` ban ke aata hai. Interview mein bas itna bolo: "duplicate ka faisla DB ki unique constraint kare, code sirf us error ko `DuplicateEmailException` mein translate kare." Pehle SELECT karke check karna race-prone hai, constraint nahi.
:::

## Practice 5: Room booking service

Context: meeting rooms ki booking, ek in-memory service. Booking half-open hai ya closed, ye code mein likha nahi hai.

```java
import java.time.LocalDateTime;
import java.util.HashSet;
import java.util.Objects;
import java.util.Set;

public class RoomBookingService {
    public static class Booking {
        private final String room;
        private LocalDateTime start;
        private LocalDateTime end;

        public Booking(String room, LocalDateTime start, LocalDateTime end) {
            this.room = room;
            this.start = start;
            this.end = end;
        }

        public void reschedule(LocalDateTime newStart, LocalDateTime newEnd) {
            this.start = newStart;
            this.end = newEnd;
        }

        @Override
        public boolean equals(Object o) {
            if (!(o instanceof Booking b)) return false;
            return room.equals(b.room) && start.equals(b.start) && end.equals(b.end);
        }

        @Override
        public int hashCode() {
            return Objects.hash(room, start, end);
        }
    }

    private final Set<Booking> bookings = new HashSet<>();

    public boolean book(Booking request) {
        for (Booking b : bookings) {
            boolean overlaps = !request.start.isAfter(b.end) && !request.end.isBefore(b.start);
            if (b.room.equals(request.room) && overlaps) {
                return false;
            }
        }
        bookings.add(request);
        return true;
    }

    public boolean cancel(Booking booking) {
        return bookings.remove(booking);
    }

    public Set<Booking> getBookings() {
        return bookings;
    }
}
```

### Issues (severity order)

| # | Severity | Issue | Fix |
|---|---|---|---|
| 1 | Blocker | `reschedule` HashSet ke andar baithe object ka `hashCode` badal deta hai: uske baad `cancel` (`remove`) fail, booking hamesha ke liye atki | Immutable booking + id; reschedule service ke through (remove old, add new) |
| 2 | Blocker | `reschedule` conflict check bypass karta hai: koi bhi booking kisi bhi occupied slot pe chali jaati hai | Reschedule service method, wahi overlap check |
| 3 | Major | Closed-interval overlap: 10–11 ke baad 11–12 reject (back-to-back) | Half-open: `start < other.end && other.start < end`; intent confirm |
| 4 | Major | `start >= end` validate nahi: 15:00–14:00 accept ho jaata hai | Constructor mein check |
| 5 | Major | Not thread-safe: check-then-add race = double booking | `synchronized` methods (ya per-room lock) |
| 6 | Minor | `getBookings()` internal set return karta hai | `List.copyOf(...)` |
| 7 | Minor | Har booking pe saari rooms ki saari bookings scan (O(n)) | Per room `TreeMap<start, Booking>`, O(log n) neighbour check |

Buggy code pe ye sequence chalao (maine `Main` mein chala ke dekha hai):

| Call | Buggy result | Hona chahiye |
|---|---|---|
| `book` R1 10:00–11:00 | `true` | `true` |
| `book` R1 11:00–12:00 | `false` | `true` (back-to-back) |
| `standup.reschedule(14:00, 15:00)`, phir `cancel(standup)` | `false`, set mein abhi bhi 1 booking | `true`, set khaali |
| `book` R2 15:00–14:00 | `true` | validation error |

`remove` fail isliye hua kyunki HashSet ne booking ko purane hash wale bucket mein rakha tha; naye hash se dhoondhne pe wo milti hi nahi. Ye wahi bug hai jo [java-03](#/topic/java-03) "mutable key" bolta hai, bas realistic kapdon mein.

### Fixed version

```java run
import java.time.LocalDateTime;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.NoSuchElementException;
import java.util.Objects;
import java.util.Optional;
import java.util.TreeMap;

public class Main {
    record Booking(String id, String room, LocalDateTime start, LocalDateTime end) {
        Booking {
            Objects.requireNonNull(id, "id");
            Objects.requireNonNull(room, "room");
            Objects.requireNonNull(start, "start");
            Objects.requireNonNull(end, "end");
            if (!start.isBefore(end)) throw new IllegalArgumentException("start must be before end");
        }

        boolean overlaps(Booking other) {                       // half-open [start, end)
            return start.isBefore(other.end) && other.start.isBefore(end);
        }
    }

    static final class RoomBookingService {
        private final Map<String, Booking> byId = new HashMap<>();
        private final Map<String, TreeMap<LocalDateTime, Booking>> byRoom = new HashMap<>();
        private int nextId = 1;

        synchronized Optional<Booking> book(String room, LocalDateTime start, LocalDateTime end) {
            Booking candidate = new Booking("B" + nextId, room, start, end);   // validates input
            if (conflicts(candidate)) return Optional.empty();
            nextId++;
            store(candidate);
            return Optional.of(candidate);
        }

        synchronized Optional<Booking> reschedule(String id, LocalDateTime start, LocalDateTime end) {
            Booking old = find(id);
            Booking moved = new Booking(id, old.room(), start, end);
            remove(old);
            if (conflicts(moved)) {
                store(old);                                       // put it back unchanged
                return Optional.empty();
            }
            store(moved);
            return Optional.of(moved);
        }

        synchronized boolean cancel(String id) {
            Booking b = byId.get(id);
            if (b == null) return false;
            remove(b);
            return true;
        }

        synchronized List<Booking> bookingsFor(String room) {
            TreeMap<LocalDateTime, Booking> slots = byRoom.get(room);
            return slots == null ? List.of() : List.copyOf(slots.values());
        }

        private boolean conflicts(Booking b) {
            TreeMap<LocalDateTime, Booking> slots = byRoom.get(b.room());
            if (slots == null) return false;
            Map.Entry<LocalDateTime, Booking> before = slots.floorEntry(b.start());
            Map.Entry<LocalDateTime, Booking> after = slots.ceilingEntry(b.start());
            return (before != null && before.getValue().overlaps(b))
                    || (after != null && after.getValue().overlaps(b));
        }

        private void store(Booking b) {
            byId.put(b.id(), b);
            byRoom.computeIfAbsent(b.room(), r -> new TreeMap<>()).put(b.start(), b);
        }

        private void remove(Booking b) {
            byId.remove(b.id());
            byRoom.get(b.room()).remove(b.start());
        }

        private Booking find(String id) {
            Booking b = byId.get(id);
            if (b == null) throw new NoSuchElementException("no booking " + id);
            return b;
        }
    }

    static LocalDateTime at(int hour, int minute) {
        return LocalDateTime.of(2026, 12, 14, hour, minute);
    }

    static String show(Optional<Booking> b) {
        return b.map(x -> x.id() + " " + x.start().toLocalTime() + "-" + x.end().toLocalTime()).orElse("rejected");
    }

    public static void main(String[] args) {
        RoomBookingService s = new RoomBookingService();
        System.out.println("R1 10:00-11:00 -> " + show(s.book("R1", at(10, 0), at(11, 0))));
        System.out.println("R1 11:00-12:00 -> " + show(s.book("R1", at(11, 0), at(12, 0))));
        System.out.println("R1 10:30-11:30 -> " + show(s.book("R1", at(10, 30), at(11, 30))));
        System.out.println("move B1 to 14:00-15:00 -> " + show(s.reschedule("B1", at(14, 0), at(15, 0))));
        System.out.println("move B2 to 14:30-15:30 -> " + show(s.reschedule("B2", at(14, 30), at(15, 30))));
        System.out.println("cancel B1 -> " + s.cancel("B1"));
        System.out.println("R1 now: " + s.bookingsFor("R1").stream().map(Booking::id).toList());
        try {
            s.book("R2", at(15, 0), at(14, 0));
        } catch (IllegalArgumentException e) {
            System.out.println("R2 15:00-14:00 -> " + e.getMessage());
        }
    }
}
```

```output
R1 10:00-11:00 -> B1 10:00-11:00
R1 11:00-12:00 -> B2 11:00-12:00
R1 10:30-11:30 -> rejected
move B1 to 14:00-15:00 -> B1 14:00-15:00
move B2 to 14:30-15:30 -> rejected
cancel B1 -> true
R1 now: [B2]
R2 15:00-14:00 -> start must be before end
```

Sirf `floorEntry` aur `ceilingEntry` check karna kaafi kyun hai? Ek room ki bookings aapas mein overlap nahi karti aur start se sorted hain. Naye slot se takra sakti hai sirf wo jo usse just pehle shuru hui (floor) ya just baad (ceiling); ceiling wali agar `end` ke baad shuru hoti hai toh uske aage wali bhi baad mein hi hongi.

## Practice 6: Monthly sales report

Context: month-end job. `CustomerClient` ek doosri service ko HTTP call karta hai (~20 ms per call). Ek month mein ~2 lakh orders.

```java
import java.io.FileWriter;
import java.io.IOException;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

public class SalesReportGenerator {
    public record Order(String id, String customerId, int amountPaise) {}
    public record Customer(String id, String name, String city) {}

    public interface OrderRepository {
        List<Order> findByMonth(String month);
    }

    public interface CustomerClient {
        Customer findById(String customerId);
    }

    private final OrderRepository orders;
    private final CustomerClient customers;

    public SalesReportGenerator(OrderRepository orders, CustomerClient customers) {
        this.orders = orders;
        this.customers = customers;
    }

    public void generate(String month, String path) throws IOException {
        List<Order> list = orders.findByMonth(month);
        Map<String, Integer> totalByCity = new HashMap<>();
        int grandTotal = 0;
        for (Order o : list) {
            Customer c = customers.findById(o.customerId());
            totalByCity.put(c.city(), totalByCity.getOrDefault(c.city(), 0) + o.amountPaise());
            grandTotal += o.amountPaise();
        }
        FileWriter w = new FileWriter(path);
        String out = "";
        for (String city : totalByCity.keySet()) {
            out += city + "," + totalByCity.get(city) + "\n";
        }
        out += "TOTAL," + grandTotal + "\n";
        out += "AVG," + grandTotal / list.size() + "\n";
        w.write(out);
        w.close();
    }
}
```

### Issues (severity order)

| # | Severity | Issue | Impact |
|---|---|---|---|
| 1 | Blocker | `int` totals: ₹2.14 crore (2^31 paise) ke baad overflow | Report chupchap galat number dikhata hai, negative bhi nahi hota zaroori |
| 2 | Major | N+1: har order pe ek HTTP call, same customer baar baar | 2 lakh × 20 ms ≈ 67 minute; batch `findByIds` |
| 3 | Major | Empty month: `grandTotal / list.size()` → `ArithmeticException` | Job crash |
| 4 | Major | `FileWriter` try-with-resources mein nahi | `write` fail hua toh file handle leak |
| 5 | Major | Customer delete ho gaya (`null`) → NPE, poora job fail | `UNKNOWN` bucket, warning log |
| 6 | Minor | `HashMap` iteration order: rows har run alag order mein | `TreeMap` ya sort; diff/test stable |
| 7 | Minor | Loop mein `String +=`: O(n²) | Seedha `BufferedWriter` mein likho |
| 8 | Minor | Calculation aur file writing ek method mein: test ke liye file padhni padti hai | Pure `summarize()` + chhota `write()` |
| 9 | Nit | City mein comma ho toh CSV toot jaata hai | Quote/escape |

### Fixed version with demo

Demo ek fake client use karta hai jo calls ginta hai. Pehle review wala loop (same logic), phir fixed `summarize`:

```java run
import java.io.BufferedWriter;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.stream.Collectors;

public class Main {
    record Order(String id, String customerId, int amountPaise) {}
    record Customer(String id, String name, String city) {}
    record CityTotal(String city, long totalPaise) {}
    record Summary(List<CityTotal> cities, long grandTotalPaise, long averagePaise) {}

    interface CustomerClient {
        Customer findById(String customerId);
        Map<String, Customer> findByIds(Set<String> customerIds);       // one batched call
    }

    static final class FakeCustomerClient implements CustomerClient {
        private final Map<String, Customer> db = Map.of(
                "C1", new Customer("C1", "Acme Traders", "Pune"),
                "C2", new Customer("C2", "Globex Foods", "Indore"));
        int calls = 0;

        public Customer findById(String id) {
            calls++;
            return db.get(id);
        }

        public Map<String, Customer> findByIds(Set<String> ids) {
            calls++;
            return db.entrySet().stream().filter(e -> ids.contains(e.getKey()))
                    .collect(Collectors.toMap(Map.Entry::getKey, Map.Entry::getValue));
        }
    }

    // The loop from the code under review
    static int oldGrandTotal(List<Order> list, CustomerClient customers) {
        Map<String, Integer> totalByCity = new HashMap<>();
        int grandTotal = 0;
        for (Order o : list) {
            Customer c = customers.findById(o.customerId());
            totalByCity.put(c.city(), totalByCity.getOrDefault(c.city(), 0) + o.amountPaise());
            grandTotal += o.amountPaise();
        }
        return grandTotal;
    }

    static Summary summarize(List<Order> orders, CustomerClient customers) {
        Set<String> ids = orders.stream().map(Order::customerId).collect(Collectors.toSet());
        Map<String, Customer> byId = ids.isEmpty() ? Map.of() : customers.findByIds(ids);
        Map<String, Long> byCity = new TreeMap<>();                      // stable, sorted rows
        long grand = 0;
        for (Order o : orders) {
            Customer c = byId.get(o.customerId());
            String city = c == null ? "UNKNOWN" : c.city();
            byCity.merge(city, (long) o.amountPaise(), Long::sum);
            grand = Math.addExact(grand, o.amountPaise());               // fail loudly, never wrap
        }
        long average = orders.isEmpty() ? 0 : grand / orders.size();
        List<CityTotal> rows = byCity.entrySet().stream()
                .map(e -> new CityTotal(e.getKey(), e.getValue())).toList();
        return new Summary(rows, grand, average);
    }

    static String render(Summary s) {
        StringBuilder sb = new StringBuilder();
        for (CityTotal row : s.cities()) sb.append(row.city()).append(',').append(row.totalPaise()).append('\n');
        sb.append("TOTAL,").append(s.grandTotalPaise()).append('\n');
        sb.append("AVG,").append(s.averagePaise()).append('\n');
        return sb.toString();
    }

    static void write(Summary s, Path path) throws IOException {
        try (BufferedWriter w = Files.newBufferedWriter(path)) {         // closed even if write fails
            w.write(render(s));
        }
    }

    public static void main(String[] args) {
        List<Order> month = List.of(
                new Order("O1", "C1", 900_000_000), new Order("O2", "C2", 900_000_000),
                new Order("O3", "C1", 900_000_000), new Order("O4", "C2", 900_000_000),
                new Order("O5", "C1", 900_000_000), new Order("O6", "C3", 900_000_000));

        FakeCustomerClient oldClient = new FakeCustomerClient();
        try {
            System.out.println("old total: " + oldGrandTotal(month.subList(0, 5), oldClient)
                    + " after " + oldClient.calls + " calls");
            oldGrandTotal(month, oldClient);
        } catch (NullPointerException e) {
            System.out.println("old job crashed on deleted customer C3");
        }

        FakeCustomerClient client = new FakeCustomerClient();
        Summary s = summarize(month, client);
        System.out.print(render(s));
        System.out.println("customer calls: " + client.calls);
        System.out.print(render(summarize(List.of(), client)));
    }
}
```

```output
old total: 205032704 after 5 calls
old job crashed on deleted customer C3
Indore,1800000000
Pune,2700000000
UNKNOWN,900000000
TOTAL,5400000000
AVG,900000000
customer calls: 1
TOTAL,0
AVG,0
```

Paanch orders × ₹90 lakh = ₹4.5 crore, par purana code ₹20.5 lakh (205032704 paise) bata raha hai: positive aur "reasonable" dikhne wala galat number. Overflow bugs isliye khatarnaak hain, koi alarm nahi bajta. Fixed version mein `Math.addExact` overflow pe exception phenkta, aur `long` mein yahan zaroorat hi nahi padi.

## Practice 7: Product cache ("LRU")

Context: product page ke liye cache, `loader` DB se product laata hai. Kai request threads `get` call karte hain. Author ne PR description mein likha: "LRU cache with capacity N".

```java
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.function.Function;

public class ProductCache {
    private final Function<String, String> loader;
    private final Map<String, String> map;

    public ProductCache(int capacity, Function<String, String> loader) {
        this.loader = loader;
        this.map = new LinkedHashMap<>(16, 0.75f) {
            @Override
            protected boolean removeEldestEntry(Map.Entry<String, String> eldest) {
                return size() >= capacity;
            }
        };
    }

    public String get(String productId) {
        String value = map.get(productId);
        if (value == null) {
            value = loader.apply(productId);
            map.put(productId, value);
        }
        return value;
    }

    public Map<String, String> snapshot() {
        return map;
    }
}
```

### Issues (severity order)

| # | Severity | Issue | Fix |
|---|---|---|---|
| 1 | Blocker | `LinkedHashMap(16, 0.75f)` insertion order hai: ye FIFO hai, LRU nahi. Hot product bhi evict hota hai | Teesra argument `accessOrder = true` |
| 2 | Major | `size() >= capacity`: sirf `capacity - 1` entries rehti hain (capacity 1 pe cache hi nahi) | `size() > capacity` |
| 3 | Major | Not thread-safe, aur access-order mein `get` bhi list ko **modify** karta hai: concurrent reads bhi corrupt kar sakte hain | `synchronized` (ya Caffeine jaisi library) |
| 4 | Major | Missing product pe `loader` `null` deta hai: `null` store hota hai, har baar DB hit (cache penetration) | `Optional` return; chahiye toh short-TTL negative caching |
| 5 | Minor | `snapshot()` live internal map deta hai | `List.copyOf(map.keySet())` / copy |
| 6 | Minor | `capacity <= 0` validate nahi | Constructor mein check |
| 7 | Question | Do threads same missing key pe dono load karte hain (duplicate DB call) | Lock ke andar load = simple par slow; per-key `CompletableFuture` = complex. Scale pucho |

```java run
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.function.Function;

public class Main {
    static class OldProductCache {
        private final Function<String, String> loader;
        private final Map<String, String> map;

        OldProductCache(int capacity, Function<String, String> loader) {
            this.loader = loader;
            this.map = new LinkedHashMap<>(16, 0.75f) {
                @Override
                protected boolean removeEldestEntry(Map.Entry<String, String> eldest) {
                    return size() >= capacity;
                }
            };
        }

        String get(String productId) {
            String value = map.get(productId);
            if (value == null) {
                value = loader.apply(productId);
                map.put(productId, value);
            }
            return value;
        }

        List<String> keys() {
            return List.copyOf(map.keySet());
        }
    }

    static final class ProductCache {
        private final Function<String, String> loader;
        private final LinkedHashMap<String, String> map;

        ProductCache(int capacity, Function<String, String> loader) {
            if (capacity < 1) throw new IllegalArgumentException("capacity must be at least 1");
            this.loader = loader;
            this.map = new LinkedHashMap<>(16, 0.75f, true) {         // access order = LRU
                @Override
                protected boolean removeEldestEntry(Map.Entry<String, String> eldest) {
                    return size() > capacity;
                }
            };
        }

        synchronized Optional<String> get(String productId) {
            String value = map.get(productId);
            if (value != null) return Optional.of(value);
            value = loader.apply(productId);
            if (value == null) return Optional.empty();               // do not cache "missing" here
            map.put(productId, value);
            return Optional.of(value);
        }

        synchronized List<String> keys() {
            return List.copyOf(map.keySet());
        }
    }

    public static void main(String[] args) {
        int[] oldLoads = {0};
        OldProductCache old = new OldProductCache(2, id -> { oldLoads[0]++; return "product-" + id; });
        for (String id : List.of("A", "B", "A", "C")) old.get(id);
        System.out.println("old: loads=" + oldLoads[0] + " keys=" + old.keys());

        int[] loads = {0};
        ProductCache cache = new ProductCache(2, id -> { loads[0]++; return "product-" + id; });
        for (String id : List.of("A", "B", "A", "C")) cache.get(id);
        System.out.println("new: loads=" + loads[0] + " keys=" + cache.keys());
        cache.get("B");
        System.out.println("after get(B): loads=" + loads[0] + " keys=" + cache.keys());
    }
}
```

```output
old: loads=4 keys=[C]
new: loads=3 keys=[A, C]
after get(B): loads=4 keys=[C, B]
```

Capacity 2 ka cache purane code mein ek hi entry rakhta tha, aur `A` ko dobara padhne ke baad bhi evict kar deta tha. Fixed mein `A` recently used tha isliye bacha, `B` evict hua. Poora LRU design (HashMap + doubly linked list) [lld-m09](#/topic/lld-m09) mein hai.

## Extend: review ke baad naya feature

Review ke baad interviewer aksar kehta hai: "Theek hai, ab isme ek feature add karo." Yahan wo dekhta hai ki tum apne hi review ko follow karte ho ya nahi. Order hamesha yahi:

1. **Blockers pehle fix karo** (ya kam se kam bolo "main pehle X aur Y fix kar raha hoon, warna naya feature bhi galat discount dega"). Toote base pe feature banana = do bugs.
2. **Current behaviour ko checks mein pin karo.** JUnit na ho toh `main` mein ek chhota `check(name, actual, expected)` helper. 3–5 checks: happy path, limit, expiry, edge case. Ye tumhara safety net hai.
3. **Chhota change, sahi jagah.** Jo cheez badal rahi hai sirf use ek abstraction ke peeche lao. Baaki code mat chhedo.
4. **Naye checks** naye behaviour ke liye, aur purane checks dobara chalao.
5. **Bolo kya nahi kiya**: "Per-customer limit ke liye `used` map ki key `(code, customerId)` banegi, wo next step hai."

### Example: coupon service mein flat coupons

Practice 2 ka fixed coupon service lo (upar wali list ke saare fixes ke saath). Interviewer: *"Marketing ko flat coupons bhi chahiye: FLAT150 matlab ₹150 off, par sirf ₹999 ya usse bade cart pe. Chhota cart ho toh user ko batao ki coupon eligible nahi."*

Kya badalta hai: sirf "discount kitna" ka formula. Isliye `int percentOff` ki jagah ek `sealed interface Discount` aata hai (Strategy, [lld-09](#/topic/lld-09)), jiske do implementations hain: `PercentOff` aur `FlatOff`. Ek naya status `NOT_ELIGIBLE`. `redeem` mein sirf do lines badalti hain; expiry, limit, cap, clock sab waise hi rehte hain. Pehle wale checks bina change ke pass hone chahiye. Neeche ke code mein Practice 2 ka fixed version hai, aur extension ke changes `// new` / `// changed` se marked hain.

```java run
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.HashMap;
import java.util.Map;
import java.util.Objects;

public class Main {
    enum CustomerType { NEW, RETURNING }
    enum Status { APPLIED, UNKNOWN_CODE, EXPIRED, LIMIT_REACHED, NOT_ELIGIBLE }    // new: NOT_ELIGIBLE

    // New: the only thing that varies between coupon kinds
    sealed interface Discount permits PercentOff, FlatOff {
        default boolean eligible(long cartPaise) {
            return true;
        }

        long amountFor(long cartPaise);
    }

    record PercentOff(int percent) implements Discount {
        PercentOff {
            if (percent < 1 || percent > 100) throw new IllegalArgumentException("percent must be 1..100");
        }

        public long amountFor(long cartPaise) {
            return cartPaise * percent / 100;
        }
    }

    record FlatOff(long amountPaise, long minCartPaise) implements Discount {
        FlatOff {
            if (amountPaise <= 0 || minCartPaise < 0) throw new IllegalArgumentException("bad flat coupon");
        }

        public boolean eligible(long cartPaise) {
            return cartPaise >= minCartPaise;
        }

        public long amountFor(long cartPaise) {
            return amountPaise;
        }
    }

    // Changed: int percentOff -> Discount discount. Everything else is the same.
    record Coupon(String code, Discount discount, long maxDiscountPaise, LocalDate lastValidDay, int usageLimit) {
        Coupon {
            Objects.requireNonNull(code, "code");
            Objects.requireNonNull(discount, "discount");
            Objects.requireNonNull(lastValidDay, "lastValidDay");
            if (maxDiscountPaise < 0 || usageLimit < 1) throw new IllegalArgumentException("bad limits for " + code);
        }
    }

    record Quote(Status status, long discountPaise, long payablePaise) {}

    static final class CouponService {
        static final long NEW_CUSTOMER_BONUS_PAISE = 100_00;

        private final Clock clock;
        private final Map<String, Coupon> coupons = new HashMap<>();
        private final Map<String, Integer> used = new HashMap<>();

        CouponService(Clock clock) {
            this.clock = Objects.requireNonNull(clock, "clock");
        }

        synchronized void add(Coupon c) {
            if (coupons.putIfAbsent(c.code(), c) != null) throw new IllegalStateException("duplicate coupon " + c.code());
        }

        synchronized Quote redeem(String code, long cartPaise, CustomerType type) {
            if (cartPaise < 0) throw new IllegalArgumentException("cart total cannot be negative");
            Coupon c = coupons.get(code);
            if (c == null) return new Quote(Status.UNKNOWN_CODE, 0, cartPaise);
            if (LocalDate.now(clock).isAfter(c.lastValidDay())) return new Quote(Status.EXPIRED, 0, cartPaise);
            int timesUsed = used.getOrDefault(code, 0);
            if (timesUsed >= c.usageLimit()) return new Quote(Status.LIMIT_REACHED, 0, cartPaise);
            if (!c.discount().eligible(cartPaise)) return new Quote(Status.NOT_ELIGIBLE, 0, cartPaise); // new

            long discount = c.discount().amountFor(cartPaise);                                         // changed
            if (type == CustomerType.NEW) discount += NEW_CUSTOMER_BONUS_PAISE;
            discount = Math.min(discount, Math.min(c.maxDiscountPaise(), cartPaise));
            used.put(code, timesUsed + 1);
            return new Quote(Status.APPLIED, discount, cartPaise - discount);
        }
    }

    static int failures = 0;

    static void check(String name, Object actual, Object expected) {
        boolean ok = Objects.equals(actual, expected);
        if (!ok) failures++;
        System.out.println((ok ? "PASS " : "FAIL ") + name + (ok ? "" : " (expected " + expected + ", got " + actual + ")"));
    }

    public static void main(String[] args) {
        Clock clock = Clock.fixed(Instant.parse("2026-12-20T06:30:00Z"), ZoneId.of("Asia/Kolkata"));
        LocalDate dec31 = LocalDate.of(2026, 12, 31);
        CouponService svc = new CouponService(clock);
        svc.add(new Coupon("SAVE20", new PercentOff(20), 200_00, dec31, 1));
        svc.add(new Coupon("WELCOME", new PercentOff(10), 150_00, dec31, 1000));
        svc.add(new Coupon("OLD", new PercentOff(10), 150_00, LocalDate.of(2026, 12, 19), 1000));
        svc.add(new Coupon("FLAT150", new FlatOff(150_00, 999_00), 150_00, dec31, 1000));

        // Behaviour pinned before the change
        check("percent coupon", svc.redeem("SAVE20", 1000_00, CustomerType.RETURNING).payablePaise(), 800_00L);
        check("usage limit", svc.redeem("SAVE20", 1000_00, CustomerType.RETURNING).status(), Status.LIMIT_REACHED);
        check("never negative", svc.redeem("WELCOME", 60_00, CustomerType.NEW).payablePaise(), 0L);
        check("expired", svc.redeem("OLD", 500_00, CustomerType.RETURNING).status(), Status.EXPIRED);
        check("unknown code", svc.redeem("NOPE", 500_00, CustomerType.NEW).status(), Status.UNKNOWN_CODE);
        ZoneId ist = ZoneId.of("Asia/Kolkata");
        CouponService lastMinute = new CouponService(Clock.fixed(Instant.parse("2026-12-31T18:29:00Z"), ist));
        CouponService newYear = new CouponService(Clock.fixed(Instant.parse("2026-12-31T18:30:00Z"), ist));
        lastMinute.add(new Coupon("WELCOME", new PercentOff(10), 150_00, dec31, 1000));
        newYear.add(new Coupon("WELCOME", new PercentOff(10), 150_00, dec31, 1000));
        check("valid at 23:59 IST on last day", lastMinute.redeem("WELCOME", 500_00, CustomerType.RETURNING).status(), Status.APPLIED);
        check("expired at 00:00 IST next day", newYear.redeem("WELCOME", 500_00, CustomerType.RETURNING).status(), Status.EXPIRED);

        // New feature
        check("flat on big cart", svc.redeem("FLAT150", 1200_00, CustomerType.RETURNING).payablePaise(), 1050_00L);
        check("flat at exact minimum", svc.redeem("FLAT150", 999_00, CustomerType.RETURNING).payablePaise(), 849_00L);
        check("flat below minimum", svc.redeem("FLAT150", 998_00, CustomerType.RETURNING).status(), Status.NOT_ELIGIBLE);
        check("flat capped by max", svc.redeem("FLAT150", 1200_00, CustomerType.NEW).discountPaise(), 150_00L);
        System.out.println(failures == 0 ? "all checks passed" : failures + " checks failed");
    }
}
```

```output
PASS percent coupon
PASS usage limit
PASS never negative
PASS expired
PASS unknown code
PASS valid at 23:59 IST on last day
PASS expired at 00:00 IST next day
PASS flat on big cart
PASS flat at exact minimum
PASS flat below minimum
PASS flat capped by max
all checks passed
```

Dhyan do: "flat capped by max" check ne ek **product question** khola. New customer ko ₹100 bonus + ₹150 flat milna chahiye tha, par `maxDiscountPaise` ne ₹150 pe rok diya. Code wahi kar raha hai jo pehle karta tha (bonus cap ke andar), par flat coupon ke saath ye surprising ho sakta hai. Interview mein ye bolna: "Maine existing rule rakha hai; agar bonus cap ke bahar hona chahiye toh ek line ka change hai, par ye business decision hai." Yahi senior signal hai.

::: interview
Interviewer pooch sakta hai: "`switch` on coupon type kyun nahi?" Jawab: abhi do types hain toh `switch` bhi chalta, par `redeem` ko har naye type pe kholna padta. Sealed interface se naya type = naya record; compiler bhi batata hai agar kahin exhaustive `switch` hai jo naya case miss kar raha. Aur ye change review ke fixes ke **upar** bana, isliye checks ne turant bata diya ki purana behaviour safe hai.
:::

## Common mistakes in this round

- **Formatting se shuru karna.** Pehle 10 minute braces, imports aur Javadoc pe gaye, aur money/race wala blocker bolne ka time hi nahi bacha. Nits ko end mein ek line mein samet do.
- **Sab kuch rewrite karna.** "Main isko scratch se likhta hoon" = review skill nahi dikhi, aur time khatam. Minimal, targeted fixes karo; bada refactor ho toh "follow-up PR" bolo.
- **Vague comments.** "Thread safety issue", "bad design". Har comment mein scenario + concrete fix chahiye.
- **Concurrency miss karna.** Sabse zyada miss hone wala blocker. Jaise hi "service", "bean", "controller", "handler" dikhe, poochho "kitne threads isko call karte hain?" aur har shared `HashMap`/counter pe ruko.
- **Intent nahi poochna.** Apni assumption ko bug bol dena ("back-to-back booking galat hai") jabki wo product rule ho sakta hai. Doubt ho toh question label do.
- **Sab issues ko ek jaisa bolna.** Severity ke bina 15 issues ki list interviewer ko batati hai ki tum prioritise nahi kar sakte.
- **Fix ka proof nahi.** "Ye theek ho jaayega" bolne se achha ek chhota check ya demo chala do.
- **Extension pe blockers bhool jaana.** Naya feature toote base pe banaya toh interviewer ka agla sawaal hoga "aur jo blocker tumne khud bola tha?"
- **Tone.** Author pe comment ("kisne likha ye?") ya sarcasm. Reviewer ka kaam code ko better banana hai, kisi ko chhota dikhana nahi.

## Quick recap

- Round: kisi aur ka code → issues dhoondo → prioritise → explain + fix → aksar extend. 45–60 min.
- Pehle intent: kaun call karta hai (singleton = multi-threaded), data kya hai (money / PII / time), scale kitna, behaviour ka intent.
- Passes: correctness → edge cases → error handling → concurrency → security → design → naming → testability → performance.
- Severity labels: blocker / major / minor / nit (+ question). Comment = what → why it matters (scenario) → fix.
- Top Java smells: money as `double`, integer division, off-by-one, `int` overflow, mutable HashMap keys, check-then-act races, swallowed exceptions, `now()` in logic, SQL concat, secrets in logs, N+1, leaks, unbounded maps.
- Concurrency demo deterministic rakho: buggy interleaving table se samjhao, fixed version ke sirf guaranteed aggregates print karo.
- Extend: blockers fix → current behaviour checks se pin → chhota change sahi abstraction ke peeche → naye checks → bolo kya baaki hai.

::: card
@q Code review round mein kya grade hota hai?
@a Real bugs (money, race, security, data loss) style se pehle milte hain ya nahi, har issue ki sahi severity, impact ek concrete scenario se, concrete fix, intent ke baare mein sahi sawaal, kind aur specific tone, aur extend karte waqt pehle blockers fix karke chhota safe change.
:::

::: card
@q Review shuru karne se pehle kaunse sawaal poochte ho?
@a Kaun call karta hai (Spring bean = singleton = multi-threaded?), data kya hai (paisa, PII, time), scale kitna (N+1 aur overflow isi se), aur behaviour ka intent (expiry inclusive? back-to-back booking allowed?). Public API, tests aur main pehle padhta hoon taaki pata chale author kya chahta tha.
:::

::: card
@q Review passes ka order kya rakhte ho aur kyun?
@a Correctness → edge cases → error handling → concurrency → security → design/coupling → naming → testability → performance. Pehle wo jo production tod de ya paisa/data kho de, phir maintainability, aur style sabse aakhir. Ek pass mein ek hi sawaal, taaki dimaag na bhatke.
:::

::: card
@q Blocker, major, minor, nit mein farak?
@a Blocker: merge nahi ho sakta (galat result, data/paisa loss, security hole, normal input pe crash). Major: real bug ya bada risk par kam common path pe (off-by-one at limit, N+1, swallowed exception). Minor: chalta hai par fragile/unclear (flag param, magic number). Nit: taste. Doubt ho toh "question" label.
:::

::: card
@q Ek achha review comment kaisa dikhta hai?
@a Teen hisse: what (kis line pe kya galat), why it matters (concrete scenario, jaise "do requests ek saath aayi toh ek debit gaayab"), suggested fix (exact API ya snippet). Code ke baare mein, author ke baare mein nahi. Unsure ho toh sawaal ki tarah.
:::

::: card
@q Paisa `double` mein rakhne mein kya dikkat hai? Fix?
@a Binary floating point 0.1 ko exactly represent nahi karta: ₹0.30 se ₹0.10 ke teen transfer ke baad balance 0.0999… bachta hai aur teesra "insufficient funds" fail hota hai, aur sums drift karte hain. Fix: `BigDecimal` (string constructor, fixed scale, `compareTo` se compare) ya `long` paise.
:::

::: card
@q `BigDecimal` compare karte waqt `equals` kyun nahi?
@a `equals` value ke saath scale bhi compare karta hai: `new BigDecimal("10.0").equals(new BigDecimal("10.00"))` false hai. Amount compare ke liye `compareTo(...) == 0`, zero/negative check ke liye `signum()`.
:::

::: card
@q `cartTotal * (percentOff / 100)` mein kya bug hai?
@a Integer division: `20 / 100 = 0`, toh discount hamesha 0 (sirf 100% pe kaam karta hai). Pehle multiply phir divide: `cartTotal * percentOff / 100`, overflow se bachne ke liye `long`, ya `BigDecimal`.
:::

::: card
@q Wallet transfer mein race condition kaise samjhaoge?
@a Interleaving table se: T1 ne balance 100 padha, T2 ne bhi 100 padha, dono ka check pass, T1 ne 30 likha, T2 ne 50 likha. ₹120 nikle, balance 50 dikhta hai, ek debit gaayab. Fix: dono wallets pe lock (id ke order mein, warna deadlock), check + debit + credit ek critical section mein. Multi-instance mein DB conditional update.
:::

::: card
@q Do accounts pe lock lena ho toh deadlock kaise rokte ho?
@a Hamesha ek global order mein lock lo, jaise wallet id ke sort order mein. A→B aur B→A dono pehle smaller id lock karenge, toh circular wait nahi banta. Alternative: `tryLock` with timeout aur retry.
:::

::: card
@q Mutable object ko HashSet/HashMap key banane mein kya dikkat hai?
@a Insert ke waqt hash ke hisaab se bucket mein jaata hai. Agar baad mein wo field badla jo `hashCode` mein hai, toh `contains`/`remove` naye hash se dhoondhte hain aur entry milti hi nahi: cancel fail, entry leak. Keys immutable rakho (record), ya stable id pe key karo.
:::

::: card
@q Logic ke andar `LocalDate.now()` / `System.currentTimeMillis()` kyun smell hai?
@a Time-based behaviour (expiry day, window reset) ka test bina sleep ya system date badle nahi ho sakta, aur server ka default timezone chupke se use hota hai. `Clock` (ya `LongSupplier`) inject karo; test mein `Clock.fixed`, prod mein `Clock.system(zone)`.
:::

::: card
@q Registration code mein security ke teen common blockers?
@a String-concatenated SQL (injection, fix: `PreparedStatement`), plain-text ya fast-hash password (fix: bcrypt/Argon2/PBKDF2), aur logs mein password/PII (fix: sirf ids log karo, mask karo). Saath mein duplicate email ka faisla DB unique constraint kare, pehle SELECT wala check nahi.
:::

::: card
@q `catch (Exception e) { e.printStackTrace(); return null; }` mein kya galat hai?
@a Failure chhup gayi: caller ko "email taken" aur "DB down" ek jaise `null` dikhte hain, aur stack trace stdout pe kho jaata hai. Specific exceptions pakdo, domain exception mein translate karo, ya cause ke saath wrap karke rethrow karo.
:::

::: card
@q N+1 kya hai aur review mein kaise pakadte ho?
@a Ek query se N items laaye, phir loop mein har item ke liye ek aur DB/HTTP call: N+1 calls. Loop ke andar repository/client call dikhe toh ruko. Fix: ids collect karo, ek batched `findByIds`, phir map lookup. 2 lakh × 20 ms ≈ 67 minute vs ek call.
:::

::: card
@q Fixed-window rate limiter review mein kya kya dhoondte ho?
@a Shared HashMap pe non-atomic count (lost updates), `>` vs `>=` off-by-one (limit + 1), window boundary off-by-one, `currentTimeMillis` andar (untestable, clock jumps), kabhi shrink na hone wale maps (memory leak), aur boundary pe 2x burst (algorithm question). Fix: `ConcurrentHashMap.compute` mein poora decision, injected clock, idle eviction.
:::

::: card
@q LinkedHashMap se LRU banate waqt common bugs?
@a `accessOrder = true` (teesra constructor argument) bhool jaana, toh ye FIFO ban jaata hai; `removeEldestEntry` mein `>=` likhna (ek entry kam); aur ye bhoolna ki access order mein `get` bhi structure badalta hai, toh concurrent reads ke liye bhi synchronization chahiye.
:::

::: card
@q Review ke baad "feature add karo" bola jaaye toh steps?
@a Pehle blockers fix (ya clearly bolo), phir current behaviour ko 3–5 checks mein pin karo, phir jo badal raha hai sirf use ek abstraction (jaise sealed `Discount`) ke peeche lao, naye checks likho, purane dobara chalao, aur bolo kya baaki hai. Rewrite nahi.
:::

::: card
@q Code review round ki sabse common galtiyan?
@a Formatting se shuru karna, poora rewrite, vague comments, concurrency bug miss karna, intent na poochna aur apni assumption ko bug bolna, severity ke bina flat list, fix ka proof na dena, aur extend karte waqt apne hi blockers bhool jaana.
:::

::: quiz
@q Ye method ek Spring singleton service mein hai. Sabse serious issue kaunsa hai?
```java nocheck
private final Map<String, Integer> stock = new HashMap<>();

boolean reserve(String sku, int qty) {
    int available = stock.get(sku);
    if (available < qty) return false;
    stock.put(sku, available - qty);
    return true;
}
```
@options
- `Integer` ki jagah `int[]` hona chahiye
- Concurrent requests ka check-then-act race: dono reserve pass karke stock oversell kar dete hain
- Method name `reserve` ki jagah `tryReserve` hona chahiye
- `HashMap` ka initial capacity set nahi hai
@answer 2
@explain Singleton = saare request threads same map. Do threads ek hi `available` padhte hain, dono check pass, ek update kho jaata hai aur stock oversell hota hai. Ye blocker hai. Fix: `stock.compute(...)` ke andar check + decrement (`ConcurrentHashMap`), ya lock. Unknown sku pe NPE bhi hai, par wo major hai. Naming nit hai.
:::

::: quiz
@q Review mein tumhe ye chaar issues mile. Kaunsa sabse pehle bologe?
@options
- Ek method 60 lines ka hai
- Class mein Javadoc nahi hai
- Ek variable ka naam `tmp2` hai
- Search query user input ko string concatenate karke SQL banati hai
@answer 4
@explain String-concatenated SQL = SQL injection, security blocker. Baaki teen maintainability / nit level ke hain. Blockers pehle, style aakhir mein.
:::

::: quiz
@q Is code ka sabse serious issue?
```java nocheck
int discountPaise = cartPaise * (percentOff / 100);
```
@options
- `percentOff / 100` integer division hai, toh 1–99% ke liye discount hamesha 0
- Variable naam mein unit nahi hona chahiye
- Multiplication slow hai
- Brackets ki zaroorat nahi
@answer 1
@explain `20 / 100` int mein 0 hai, toh discount 0. Pehle multiply karo (`cartPaise * percentOff / 100`, `long` mein) ya `BigDecimal` use karo. Naam mein unit (`Paise`) achhi cheez hai, smell nahi.
:::

::: quiz
@q Is comparison ke saath kya dikkat hai?
```java nocheck
if (wallet.getBalance().equals(BigDecimal.ZERO)) {
    closeWallet(wallet);
}
```
@options
- `BigDecimal.ZERO` thread-safe nahi hai
- Koi dikkat nahi, `equals` value compare karta hai
- `equals` scale bhi compare karta hai: balance `0.00` ho toh condition false, wallet band nahi hoga
- `equals` ki jagah `==` hona chahiye
@answer 3
@explain `new BigDecimal("0.00").equals(BigDecimal.ZERO)` false hai kyunki scale alag hai. `signum() == 0` ya `compareTo(BigDecimal.ZERO) == 0` use karo. `==` reference compare karega, aur bura hai.
:::

::: quiz
@q Meeting room code mein overlap check ye hai. Interviewer kehta hai back-to-back meetings allowed hain. Kya hoga?
```java nocheck
boolean overlaps = !req.start.isAfter(b.end) && !req.end.isBefore(b.start);
```
@options
- Overlapping meetings allow ho jaayengi
- 10–11 ke baad 11–12 ki booking reject hogi, kyunki touching intervals ko bhi overlap maana gaya
- Har booking reject hogi
- Code compile nahi hoga
@answer 2
@explain Ye closed interval check hai: `11:00` `isAfter(11:00)` false hai, toh touching meetings conflict ban jaati hain. Half-open `[start, end)` ke liye `req.start.isBefore(b.end) && b.start.isBefore(req.end)`.
:::

::: quiz
@q Kaunsa change is code ko sabse zyada testable banayega?
```java nocheck
boolean isExpired(Coupon c) {
    return LocalDate.now().isAfter(c.lastValidDay());
}
```
@options
- `LocalDate` ki jagah `Date` use karo
- Method ko `static` bana do
- `isAfter` ki jagah `compareTo` use karo
- Constructor mein `Clock` inject karo aur `LocalDate.now(clock)` use karo
@answer 4
@explain `now()` andar ho toh "expiry ke din" aur "agle din" wale cases test karne ke liye system date badalni padti hai, aur server ka timezone chupke se lagta hai. Injected `Clock` test mein `Clock.fixed` aur prod mein system clock deta hai.
:::

::: quiz
@q Report job ke is loop ka sabse bada problem kya hai jab ek month mein 2 lakh orders hon aur `findById` ek HTTP call ho?
```java nocheck
for (Order o : orders) {
    Customer c = customerClient.findById(o.customerId());
    totals.merge(c.city(), (long) o.amountPaise(), Long::sum);
}
```
@options
- `merge` thread-safe nahi hai
- N+1: har order pe ek remote call, same customer baar baar; ids collect karke ek batched call karo
- `Long::sum` ki jagah lambda likhna chahiye
- `for-each` ki jagah index loop tez hai
@answer 2
@explain 2 lakh × ~20 ms ≈ 67 minute sirf network pe. Customer ids ka `Set` banao, ek `findByIds` call, phir map lookup. Deleted customer (`null`) bhi handle karo. Job single-threaded hai, toh `merge` ka thread-safety yahan issue nahi.
:::

::: quiz
@q Ye "LRU" cache capacity 2 ke saath `get(A), get(B), get(A), get(C)` ke baad kaunsi keys rakhega?
```java nocheck
map = new LinkedHashMap<>(16, 0.75f) {
    protected boolean removeEldestEntry(Map.Entry<String, String> e) {
        return size() > 2;
    }
};
```
@options
- `[B, C]`, kyunki insertion order hai aur A sabse purana tha
- `[A, C]`
- `[A, B, C]`
- `[C]`
@answer 1
@explain Teesra argument (`accessOrder = true`) nahi diya, toh order insertion ka hai aur `get(A)` order nahi badalta. C aane pe sabse purani A evict hoti hai: `[B, C]`. Ye FIFO hai. Sahi LRU mein A recently used thi, toh `[A, C]` bachte.
:::

::: quiz
@q Review ke baad interviewer naya feature maangta hai. Tumne do blockers note kiye the. Sabse achha pehla kadam?
@options
- Feature seedha add karo, blockers baad mein dekhenge
- Poori class scratch se dobara likho taaki dono kaam ek saath ho jaayein
- Blockers fix karo (ya clearly bolo), current behaviour ko kuch checks se pin karo, phir chhota change karo
- Interviewer se bolo ki pehle saare nits theek karne padenge
@answer 3
@explain Toote base pe feature = do bugs. Blockers fix + checks ek safety net deta hai, phir minimal change sahi abstraction ke peeche. Rewrite time khaata hai aur review skill nahi dikhata; nits extension ko block nahi karte.
:::

::: quiz
@q Is code mein sabse serious issue kaunsa hai?
```java nocheck
public void resetPassword(String email, String newPassword) {
    log.info("Password reset for " + email + " new=" + newPassword);
    userRepo.updatePassword(email, passwordEncoder.encode(newPassword));
}
```
@options
- String concatenation ki jagah `String.format` use karna chahiye
- Naya password plain text mein logs mein likha ja raha hai
- `log.info` ki jagah `log.debug` hona chahiye
- Method ko `boolean` return karna chahiye
@answer 2
@explain Logs bahut logon aur systems tak jaate hain (aggregator, support, backups). Password plain text mein wahan likhna security blocker hai, chahe DB mein hash ho. Fix: password kabhi log mat karo; email bhi mask karo ya user id log karo. `debug` level karna fix nahi hai.
:::
