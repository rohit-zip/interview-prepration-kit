# Spot the AI bug

AI-assisted rounds mein ([ai-01](#/topic/ai-01)) sabse zyada points us moment pe milte ya katte hain jab AI ek change deta hai aur tumhe decide karna hota hai: accept, reject, ya fix. Jo code compile nahi hota ya test fail karta hai, wo khud pakda jaata hai; usme tumhara koi kamaal nahi. Khatarnaak wo code hai jo **almost right** hai: compile hota hai, padhne mein saaf lagta hai, confident comment ke saath aata hai, visible tests bhi pass karta hai, aur phir ek boundary pe, ek concurrent call pe, ek naye input pe ya production ki kisi setting (time zone, data ka size, ek NULL row) pe toot jaata hai.

Interviewer exactly yahi dekhta hai: tumne diff padha ya sirf green tick dekha? Tumne woh input socha jo test mein nahi tha? Tumne bola "ye exactly ₹500 pe galat hai" ya "lagta toh theek hai"? Ye page usi skill ki drill hai, chapter nahi. **40 chhote items**: har item mein developer ne AI ko kya bola (prompt) aur AI ne kya change kiya. Tumhara kaam answer kholne se pehle bug dhoondhna, bolna ki kab dikhega, aur fix batana hai. Socho isko code review ke flash cards.

Theory yahan repeat nahi karenge. "Almost right" patterns ki list aur unke runnable demos [ai-03](#/topic/ai-03) ke "Almost right AI output ka catalogue" section mein hain. Bug ko method se pakadna (reproduce, isolate, hypothesis, fix, regression test) aur Java bug families [ai-04](#/topic/ai-04) mein. Review round ka method, severity labels aur smells ki checklist [mc-04](#/topic/mc-04) mein, aur coding agents ke bade PRs kaise review karein, wo [ai-05](#/topic/ai-05) mein. Ye page un sabko practice mein badalta hai.

Har bug ek chhote scratch harness mein reproduce karke likha gaya hai (JDK 25, SQL items SQLite pe). Answers mein jo exception messages, counts aur numbers quote kiye hain, wo wahi hain jo run ne print kiye.

## Is page ko kaise use karein

Har item pe chaar sawaal, isi order mein:

| # | Sawaal | Kya dhoondte ho |
|---|---|---|
| 1 | **Kya maanga gaya tha?** | Prompt ka exact wording: "or more", "both inclusive", "per tenant", "never die", "thread-safe". Requirement ka har shabd ek test case hai |
| 2 | **Change ne asal mein kya badla?** | Diff line by line. Kaunsi file badli (test file? build file?), kya hata, naye `import`, aur comment kya claim karta hai |
| 3 | **Kaunsa input, timing ya environment ise todega?** | Boundary (0, 1, exactly limit, last item), `null`, duplicate, do threads ek saath, doosra time zone, bada data, failure path, malicious input |
| 4 | **Kaunsa test ya review sawaal ise pakadta?** | Ek concrete test (input + expected) ya ek line ka PR comment |

Kuch rules:

- **Har item pe 2–3 minute.** Timer lagao. Real round mein bhi itna hi time milta hai ek suggestion judge karne ko.
- **Jawab bolke do**, jaise interviewer saamne ho: "Bug ye hai, is input pe dikhega, fix ye hai, aur ye test ise pakdega." Tab hi answer kholo.
- **Score likho.** Teen cheezein: bug mila? trigger sahi bataya? fix sahi tha? Jo miss hue unhe ek hafte baad dobara karo.
- Items 4 rounds mein hain. **Round 1** mein ek line ke bugs hain, **Round 4** mein subtle wale (concurrency, security, kamzor kiya gaya test, refactor mein chhupa behaviour change). Har round mein families mixed hain aur heading family ka naam nahi batati: pattern khud pehchaanna hai, jaise round mein. Family ka naam answer mein hai, aur end mein ek index table.

Answer ka format har item mein same hai: **Bug** (kya galat hai), **Kab dikhega** (exact input ya condition aur kya hota hai), **Fix**, **Kaise pakdoge** (test ya review sawaal), **Family**.

::: interview
Round mein jawab ka shape yahi rakho, 20 second mein: "Ye change visible test pass karega, par exactly ₹500 ke cart pe galat hai, kyunki comparison strict hai. Main `>= 0` karunga aur 499.99, 500.00, 500.01 ke teen tests jodunga." Symptom, trigger, fix, test. Interviewer ko isse zyada kuch nahi chahiye, aur isse kam pe wo aage sawaal poochega.
:::

## Round 1

Warm-up. Zyada tar bugs ek line ke hain. Agar koi item 3 minute mein na khule, toh chaar sawaalon mein se teesra (kaunsa input?) dobara poochho.

### 1. Free shipping from 500

**Prompt to the AI:**

```text
Orders of Rs 500 or more get free shipping. Add that rule to ShippingCalculator.
```

`ShippingCalculator` ab tak har order pe flat ₹49 leta tha. AI ka diff:

```diff
 public BigDecimal shippingFor(BigDecimal cartTotal) {
+    // Free shipping for orders of Rs 500 or more
+    if (cartTotal.compareTo(FREE_SHIPPING_THRESHOLD) > 0) {
+        return BigDecimal.ZERO;
+    }
     return FLAT_FEE;
 }
```

<details class="disclosure"><summary>Answer</summary>

**Bug:** Comment "500 or more" bolta hai, code "500 se zyada" karta hai. `compareTo(...) > 0` strict hai, toh exactly ₹500 wala cart abhi bhi shipping deta hai.

**Kab dikhega:** cart total exactly 500.00. Harness: 499.99 → 49.00, **500.00 → 49.00**, 500.01 → 0. Ye wahi customer hai jisne banner dekh ke jaan-boojh ke ₹500 ka cart banaya, aur checkout pe ₹49 dekh ke complaint karega. (`compareTo` scale ignore karta hai, toh `500` aur `500.00` dono pe same galti.)

**Fix:**

```diff
-    if (cartTotal.compareTo(FREE_SHIPPING_THRESHOLD) > 0) {
+    if (cartTotal.compareTo(FREE_SHIPPING_THRESHOLD) >= 0) {
```

**Kaise pakdoge:** Requirement mein "or more", "at least", "up to", "within" dikhe toh teen tests: limit se thoda kam, exactly limit, thoda zyada (499.99 / 500.00 / 500.01). Review mein operator ko requirement ke shabd se milao, comment se nahi.

**Family:** Off-by-one / boundary

</details>

### 2. Import the users CSV

**Prompt to the AI:**

```text
Parse each line of the users CSV export: name,email,phone,city. Phone and city are optional and can be empty.
```

AI ka naya method:

```java nocheck
record UserRow(String name, String email, String phone, String city) {}

UserRow parseLine(String line) {
    String[] cols = line.split(",");
    return new UserRow(
            cols[0],
            cols[1],
            cols[2].isEmpty() ? null : cols[2],   // optional
            cols[3].isEmpty() ? null : cols[3]);  // optional
}
```

<details class="disclosure"><summary>Answer</summary>

**Bug:** `String.split(regex)` **trailing empty strings hata deta hai**. AI ne `isEmpty()` se optional columns handle karte hue dikhaya, par jab khaali column aakhri ho, wo array mein hota hi nahi.

**Kab dikhega:** city khaali ho: `"Ravi,ravi@tealcart.test,9800000002,"` → 3 elements → `ArrayIndexOutOfBoundsException: Index 3 out of bounds for length 3`. Phone aur city dono khaali: `"Kabir,kabir@tealcart.test,,"` → `Index 2 out of bounds for length 2`. Beech wala khaali column (`"Meera,meera@tealcart.test,,Pune"`) theek chalta hai, isliye "phone optional" wala test pass ho jaata hai.

**Fix:**

```java nocheck
String[] cols = line.split(",", -1);              // limit -1 keeps trailing empty strings
if (cols.length != 4) {
    throw new IllegalArgumentException("Expected 4 columns, got " + cols.length + ": " + line);
}
```

Aur interviewer se poochho: data mein quoted commas (`"Pune, MH"`) aa sakte hain? Tab `split` kaafi nahi, proper CSV parsing chahiye.

**Kaise pakdoge:** Optional fields ke tests har position pe: beech mein khaali, aakhir mein khaali, sab khaali. Review sawaal: "`split` ka limit kya hai, aur trailing empty columns ka kya hoga?"

**Family:** Java API traps

</details>

### 3. Add GST to the invoice

**Prompt to the AI:**

```text
Add 18% GST to the invoice amount, rounded to paise.
```

AI ne method aur ek test (`100.00` → `118.00`, pass) dono likhe:

```java nocheck
private static final BigDecimal GST_RATE = new BigDecimal("0.18");

BigDecimal withGst(BigDecimal amount) {
    BigDecimal gst = amount.multiply(GST_RATE).setScale(2);   // round to paise
    return amount.add(gst);
}
```

<details class="disclosure"><summary>Answer</summary>

**Bug:** `setScale(2)` bina `RoundingMode` ke **round nahi karta**. Agar value 2 decimals mein exactly fit nahi hoti, toh exception deta hai. Comment "round to paise" jhooth bol raha hai.

**Kab dikhega:** jab bhi GST ke teesre-chauthe decimal non-zero hon. `99.99 × 0.18 = 17.9982` → `ArithmeticException: Rounding necessary`. "Round" amounts pe chalta hai: 100.00 (18.0000), 250.00 (45.0000), 149.50 (26.9100). Isliye visible test green hai aur pehla real invoice crash.

**Fix:**

```java nocheck
BigDecimal gst = amount.multiply(GST_RATE).setScale(2, RoundingMode.HALF_UP);
```

99.99 ka total ab 117.99. Rounding mode business/tax rule hai (HALF_UP, ya HALF_EVEN jaisa [mc-02](#/topic/mc-02) samjhata hai; line-level ya invoice-level rounding): poochho, aur ek named constant mein rakho.

**Kaise pakdoge:** Money tests mein ek "ugly" amount hamesha rakho (99.99, 0.01, 333.33). Review: har `setScale` aur `divide` pe dekho `RoundingMode` diya hai ya nahi.

**Family:** Time, money and numbers

</details>

### 4. Page X of Y

**Prompt to the AI:**

```text
Show "Page X of Y" under the order list. Page size is 20.
```

```java nocheck
int totalPages(int totalItems, int pageSize) {
    return totalItems / pageSize + 1;
}
```

<details class="disclosure"><summary>Answer</summary>

**Bug:** "Divide karo aur 1 jodo" ceiling nahi hai. Jab `totalItems` page size ka exact multiple ho, ek extra khaali page ban jaata hai, aur zero items pe bhi 1 page.

**Kab dikhega:** 40 orders → "Page 1 of 3", aur page 3 khaali. 20 → 2, 0 → 1. Baaki values sahi aati hain (21 → 2, 45 → 3), isliye random test data mein ye aksar pass hota hai.

**Fix:**

```java nocheck
int totalPages(int totalItems, int pageSize) {
    if (pageSize <= 0) {
        throw new IllegalArgumentException("pageSize must be positive");
    }
    return Math.ceilDiv(totalItems, pageSize);   // Java 18+; or (totalItems + pageSize - 1) / pageSize
}
```

40 → 2, 0 → 0. Zero orders pe UI "Page 1 of 1" dikhaye ya "No orders yet", ye product ka decision hai: poochho.

**Kaise pakdoge:** Boundaries: 0, 1, exactly pageSize, pageSize + 1, 2 × pageSize.

**Family:** Off-by-one / boundary

</details>

### 5. Don't crash when preferences are down

**Prompt to the AI:**

```text
The profile page crashes when the preferences service is down. Make it degrade gracefully.
```

`PreferenceService.forUser()` ko profile page bhi call karta hai aur raat ka marketing campaign job bhi (`if (prefs.forUser(id).marketingEmails()) send(...)`). `Preferences.defaults()` naye sign-ups ke liye hai: sab ON.

```diff
 public Preferences forUser(String userId) {
-    return client.fetch(userId);
+    try {
+        return client.fetch(userId);
+    } catch (Exception e) {
+        // Degrade gracefully: fall back to defaults if the service is unavailable
+        return Preferences.defaults();
+    }
 }
```

<details class="disclosure"><summary>Answer</summary>

**Bug:** Fallback **shared method** mein daal diya, aur default ka matlab "marketing ON" hai. Profile page ke liye ye theek lagta hai, par campaign job ke liye "service down" ab "user ne haan bola" ban gaya. Upar se `catch (Exception e)` programming bugs (NPE) bhi nigal leta hai, aur kuch log nahi hota.

**Kab dikhega:** campaign ke waqt preference service ka timeout. Harness: u-7 ne marketing band kiya hai; service up → `marketingEmails = false`, service down → `true`. Ek network blip aur opted-out users ko marketing email: consent ka mamla, sirf bug nahi. Client ke andar ka NPE bhi chupchaap "defaults" ban gaya.

**Fix:** Fallback caller ka decision hai. `forUser` failure ko specific exception ki tarah bahar jaane de, aur har caller apna safe default chune:

```java nocheck
// Profile page: show a notice, keep the cause in the logs
try {
    model.put("prefs", preferenceService.forUser(userId));
} catch (PreferencesUnavailableException e) {
    log.warn("Preferences unavailable for {}", userId, e);
    model.put("prefsUnavailable", true);
}

// Campaign job: when we don't know, we don't send
```

**Kaise pakdoge:** Har naye `catch` pe sawaal: "Is method ko aur kaun call karta hai, aur unke liye ye default safe hai?" IntelliJ mein Find Usages (Alt+F7 / Option+F7) chala ke callers dekho. Test: client throw kare toh campaign send nahi karta.

**Family:** Swallowed exceptions

</details>

### 6. Fix the failing invoice test

**Prompt to the AI:**

```text
InvoiceTest.totalIncludesGst started failing after my refactor. Please fix it.
```

Refactor mein GST ki rounding ab ek shared `Money.toPaise()` helper se hoti hai (jo pehle sirf discounts ke liye tha). AI ne ye diff diya:

```diff
 @Test
 void totalIncludesGst() {
     Invoice invoice = new Invoice(List.of(line("Notebook", "249.85", 3)));
-    assertEquals(new BigDecimal("884.47"), invoice.totalWithGst());
+    // Expected value was off by one paisa due to rounding; updated to match the calculation
+    assertEquals(new BigDecimal("884.46"), invoice.totalWithGst());
 }
```

<details class="disclosure"><summary>Answer</summary>

**Bug:** Test sahi tha, code galat hai. 249.85 × 3 = 749.55, GST = 749.55 × 0.18 = 134.9190. Tax rule (HALF_UP) se 134.92, total **884.47**. `Money.toPaise()` discounts ke liye DOWN round karta hai, toh 134.91 aur 884.46. AI ne test ko bug ke hisaab se badal diya, aur comment ne ise "rounding ka chhota farak" bana ke pesh kiya.

**Kab dikhega:** har invoice jiska GST teesre decimal pe non-zero ho: tax ek paisa kam. Lakhon invoices pe filed tax galat, aur ab test is bug ko "expected behaviour" bana ke lock kar chuka hai, toh agla developer ise theek karega toh test fail hoga.

**Fix:** test revert karo. GST ke liye tax wali rounding explicit rakho (`gstRaw.setScale(2, RoundingMode.HALF_UP)` ya ek alag `Money.roundTax()`); discount ka helper tax pe mat lagao.

**Kaise pakdoge:** Diff mein test file aaye toh **pehle wahi padho**. Sawaal: "Expected value kisne aur kis rule se decide ki thi? Kya requirement badli hai?" Nahi badli, toh test nahi, code badlega. Expected value ek baar haath se calculate karo (134.919 → 134.92).

**Family:** Tests that lie

</details>

### 7. Faster login lookup

**Prompt to the AI:**

```text
Login lookups are slow because we scan the whole user list. Build a map from email to user once at startup.
```

```diff
-    Optional<User> findByEmail(String email) {
-        return users.stream().filter(u -> u.email().equalsIgnoreCase(email)).findFirst();
-    }
+    private final Map<String, User> byEmail;
+
+    UserDirectory(List<User> users) {
+        // Emails are case-insensitive, so normalize the key
+        this.byEmail = users.stream()
+                .collect(Collectors.toMap(u -> u.email().toLowerCase(Locale.ROOT), Function.identity()));
+    }
+
+    Optional<User> findByEmail(String email) {
+        return Optional.ofNullable(byEmail.get(email.toLowerCase(Locale.ROOT)));
+    }
```

<details class="disclosure"><summary>Answer</summary>

**Bug:** `Collectors.toMap` bina merge function ke **duplicate key pe throw** karta hai. Purane data mein `Ravi@Tealcart.test` (u-2) aur `ravi@tealcart.test` (u-3) do alag accounts hain; lowercase karte hi dono ek key ban gaye. Purana code pehla match deta tha, naya code startup pe hi phat jaata hai.

**Kab dikhega:** constructor (app start) pe: `IllegalStateException: Duplicate key ravi@tealcart.test (attempted merging values User[id=u-2, email=Ravi@Tealcart.test] and User[id=u-3, email=ravi@tealcart.test])`. Matlab ek user ke data issue se **kisi ka bhi login nahi**. Aur exception message ne dono users ke records log mein daal diye.

**Fix:** Pehle decide karo duplicate ka matlab kya hai, phir rule explicit likho. Purane behaviour jaisa "first match wins":

```java nocheck
this.byEmail = users.stream().collect(Collectors.toMap(
        u -> u.email().toLowerCase(Locale.ROOT),
        Function.identity(),
        (first, second) -> first,      // same rule as the old scan
        HashMap::new));
```

Saath mein startup pe duplicates ki list (sirf ids) warn karo, aur long term `lower(email)` pe unique constraint.

**Kaise pakdoge:** Har `toMap` pe sawaal: "Key sach mein unique hai, ya hum maan rahe hain?" Key normalize ho (lowercase, trim) toh uniqueness aur kam hoti hai. Test: do users jinke emails sirf case mein alag hain. `toMap` ka contract [ai-02](#/topic/ai-02) ke Streams section aur [java-12](#/topic/java-12) mein.

**Family:** Java API traps

</details>

### 8. Count requests from every thread

**Prompt to the AI:**

```text
The requestCount metric is updated from all request threads. Make it thread-safe.
```

```diff
-    private int requestCount;
+    private volatile int requestCount;   // volatile makes updates visible and thread-safe

     void onRequest() {
         requestCount++;
     }
```

<details class="disclosure"><summary>Answer</summary>

**Bug:** `volatile` visibility deta hai, atomicity nahi. `requestCount++` teen steps hain (read, add, write); do threads same value padh ke same value likhte hain aur increments kho jaate hain. Comment ka "thread-safe" claim galat hai.

**Kab dikhega:** load pe. Harness: 8 threads × 100,000 `onRequest()` ke baad 800,000 ki jagah ek run mein 202,924 aaya, doosre mein 129,627 (har run alag number). Dashboard traffic ko kam dikhata hai aur alert threshold kabhi trigger nahi hota.

**Fix:**

```java nocheck
private final LongAdder requestCount = new LongAdder();   // built for hot counters

void onRequest() {
    requestCount.increment();
}

long requestCount() {
    return requestCount.sum();
}
```

Same harness pe har run 800,000. `AtomicLong.incrementAndGet()` bhi sahi hai; bahut threads wale hot counter pe `LongAdder` kam contention deta hai.

**Kaise pakdoge:** "Thread-safe" claim pe dekho operation ek step hai ya read-modify-write. `volatile` + `++` / `+=` = red flag. Test: N threads × M calls, `join()` ke baad exact total. Detail [mt-03](#/topic/mt-03) (volatile) aur [mt-05](#/topic/mt-05) (atomics).

**Family:** Race / check-then-act

</details>

### 9. November revenue report

**Prompt to the AI:**

```text
Monthly report: number of orders and revenue for November 2026.
```

`orders.created_at` mein `'YYYY-MM-DD HH:MM:SS'` timestamps hain.

```sql
SELECT COUNT(*) AS orders, SUM(amount) AS revenue
FROM orders
WHERE created_at BETWEEN '2026-11-01' AND '2026-11-30';
```

<details class="disclosure"><summary>Answer</summary>

**Bug:** `BETWEEN` dono ends inclusive hai, par `'2026-11-30'` ka matlab 30 Nov ka **00:00:00** hai (string compare mein bhi, timestamp cast mein bhi). 30 Nov ko midnight ke baad ka har order bahar.

**Kab dikhega:** Test table: orders 1 Nov 09:15 (1200), 18 Nov 19:40 (800), 30 Nov 14:05 (450), 1 Dec 00:10 (300). AI query: **2 orders, 2000**. Sahi jawab: 3 orders, 2450. Mahine ka aakhri din (aksar sale ya salary day) report se gayab, aur koi error nahi.

**Fix:** half-open range:

```sql
SELECT COUNT(*) AS orders, SUM(amount) AS revenue
FROM orders
WHERE created_at >= '2026-11-01'
  AND created_at <  '2026-12-01';
```

Ye har mahine, leap year aur fractional seconds pe sahi hai. `'2026-11-30 23:59:59'` wala patch mat lagao: `23:59:59.500` jaisi values phir bhi chhoot jaati hain.

**Kaise pakdoge:** Test data mein last day ka shaam wala row rakho. Review: timestamp column pe `BETWEEN` dikhe toh upper bound ka time poochho. [sql-01](#/topic/sql-01) ka BETWEEN section dono ends inclusive batata hai; dates ke saath trap yahi hai.

**Family:** SQL traps

</details>

### 10. Lock out after 3 wrong OTPs

**Prompt to the AI:**

```text
Lock the user out after 3 wrong OTP attempts.
```

```java nocheck
private static final int MAX_FAILED_ATTEMPTS = 3;
private final Map<String, Integer> failures = new HashMap<>();

public boolean verify(String userId, String code) {
    int failed = failures.getOrDefault(userId, 0);
    if (failed > MAX_FAILED_ATTEMPTS) {
        throw new AccountLockedException(userId);
    }
    if (otpStore.matches(userId, code)) {
        failures.remove(userId);
        return true;
    }
    failures.put(userId, failed + 1);
    return false;
}
```

<details class="disclosure"><summary>Answer</summary>

**Bug:** Check `failed > 3` hai. Teen galat attempts ke baad `failed = 3`, aur `3 > 3` false, toh **chautha guess bhi verify hota hai**. Lock 5th call pe lagta hai.

**Kab dikhega:** Harness: 3 galat codes, phir 4th call mein sahi code → `true`, login ho gaya. 4 galat → 5th call pe locked. Attacker ko 3 ki jagah 4 guesses. Fixed version mein 3 galat ke baad 4th call (sahi code ke saath bhi) locked.

**Fix:**

```diff
-    if (failed > MAX_FAILED_ATTEMPTS) {
+    if (failed >= MAX_FAILED_ATTEMPTS) {
```

**Kaise pakdoge:** Test: exactly 3 failures, phir sahi code: expect locked. Har limit wale code pe limit - 1, limit, limit + 1. Do bonus review comments (alag issues, alag comments): plain `HashMap` concurrent verify calls pe race karega, aur lock kabhi expire nahi hota.

**Family:** Off-by-one / boundary

</details>

## Round 2

Ab bugs ek line se thode bade hain, aur kuch mein code "careful" dikhta hai (`BigDecimal`, `ConcurrentHashMap`, retry). Careful dikhna careful hona nahi hai.

### 11. Attendance report for a date range

**Prompt to the AI:**

```text
Attendance report: one row per day from startDate to endDate, both inclusive.
```

```java nocheck
List<DayRow> report(String employeeId, LocalDate startDate, LocalDate endDate) {
    return startDate.datesUntil(endDate)
            .map(d -> new DayRow(d, attendance.statusOn(employeeId, d)))
            .toList();
}
```

<details class="disclosure"><summary>Answer</summary>

**Bug:** `LocalDate.datesUntil(end)` end ko **exclude** karta hai (half-open, jaise `IntStream.range`). Prompt ne "both inclusive" bola tha.

**Kab dikhega:** 1–7 Dec ki report mein 6 rows, aakhri row 6 Dec; 7 Dec gayab. Ek din ki report (start == end) → **0 rows**. Aur start 7 Dec, end 1 Dec ho toh `IllegalArgumentException: 2026-12-01 < 2026-12-07`, jo user ko kuch nahi samjhata.

**Fix:**

```java nocheck
List<DayRow> report(String employeeId, LocalDate startDate, LocalDate endDate) {
    if (endDate.isBefore(startDate)) {
        throw new IllegalArgumentException("endDate " + endDate + " is before startDate " + startDate);
    }
    return startDate.datesUntil(endDate.plusDays(1))      // plusDays(1): make the end inclusive
            .map(d -> new DayRow(d, attendance.statusOn(employeeId, d)))
            .toList();
}
```

1–7 Dec → 7 rows, 7–7 Dec → 1 row.

**Kaise pakdoge:** Har range API pe poochho "end inclusive ya exclusive?" (IntelliJ Quick Documentation: Ctrl+Q, macOS pe F1). Tests: single-day range, aur multi-day range ki **last** row.

**Family:** Off-by-one / boundary

</details>

### 12. Split a group expense

**Prompt to the AI:**

```text
Split a group expense equally among the members. Amounts are in rupees with 2 decimals.
```

```java nocheck
Map<String, BigDecimal> split(BigDecimal total, List<String> members) {
    BigDecimal share = total.divide(BigDecimal.valueOf(members.size()), 2, RoundingMode.HALF_UP);
    Map<String, BigDecimal> result = new LinkedHashMap<>();
    for (String m : members) {
        result.put(m, share);
    }
    return result;
}
```

<details class="disclosure"><summary>Answer</summary>

**Bug:** Har member ko same rounded share. Total members se exactly divide ho, zaroori nahi, toh shares ka sum total se nahi milta: kabhi ek paisa kam, kabhi ek paisa zyada. `BigDecimal` aur `RoundingMode` dono sahi use hue, isliye code careful dikhta hai; galti rounding mein nahi, **invariant** mein hai.

**Kab dikhega:** AI version aur fix, teen totals pe:

```java run
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

public class Main {
    // The AI version: everyone gets the same rounded share.
    static Map<String, BigDecimal> splitAi(BigDecimal total, List<String> members) {
        BigDecimal share = total.divide(BigDecimal.valueOf(members.size()), 2, RoundingMode.HALF_UP);
        Map<String, BigDecimal> result = new LinkedHashMap<>();
        for (String m : members) {
            result.put(m, share);
        }
        return result;
    }

    // Fixed: work in paise, give the leftover paise to the first members, one each.
    static Map<String, BigDecimal> split(BigDecimal total, List<String> members) {
        long totalPaise = total.movePointRight(2).longValueExact(); // throws if total has more than 2 decimals
        int n = members.size();
        long base = totalPaise / n;
        long leftover = totalPaise % n;
        Map<String, BigDecimal> result = new LinkedHashMap<>();
        for (int i = 0; i < n; i++) {
            long paise = base + (i < leftover ? 1 : 0);
            result.put(members.get(i), BigDecimal.valueOf(paise, 2));
        }
        return result;
    }

    static BigDecimal sum(Map<String, BigDecimal> shares) {
        return shares.values().stream().reduce(BigDecimal.ZERO, BigDecimal::add);
    }

    public static void main(String[] args) {
        List<String> members = List.of("Asha", "Ravi", "Meera");
        for (String t : List.of("90.00", "100.00", "200.00")) {
            BigDecimal total = new BigDecimal(t);
            Map<String, BigDecimal> ai = splitAi(total, members);
            Map<String, BigDecimal> fixed = split(total, members);
            System.out.println("total " + t);
            System.out.println("  AI    " + ai + " sum=" + sum(ai));
            System.out.println("  Fixed " + fixed + " sum=" + sum(fixed));
        }
    }
}
```

```output
total 90.00
  AI    {Asha=30.00, Ravi=30.00, Meera=30.00} sum=90.00
  Fixed {Asha=30.00, Ravi=30.00, Meera=30.00} sum=90.00
total 100.00
  AI    {Asha=33.33, Ravi=33.33, Meera=33.33} sum=99.99
  Fixed {Asha=33.34, Ravi=33.33, Meera=33.33} sum=100.00
total 200.00
  AI    {Asha=66.67, Ravi=66.67, Meera=66.67} sum=200.01
  Fixed {Asha=66.67, Ravi=66.67, Meera=66.66} sum=200.00
```

₹100.00 teen logon mein: 33.33 × 3 = 99.99, ek paisa kisi ne nahi diya. ₹200.00: 66.67 × 3 = 200.01, group ne ek paisa zyada diya. ₹90.00 pe sab theek, isliye "90 ka split" wala test green. Production mein settle-up kabhi zero pe nahi aata aur reconciliation roz mismatch dikhata hai.

**Fix:** upar wala `split`: paise mein kaam karo, base share sabko, bache hue paise pehle members ko ek-ek. Kisko extra paisa milega (payer, list order), ye rule bolke rakho. Invariant: shares ka sum hamesha total.

**Kaise pakdoge:** Allocation/split ka test hamesha invariant check kare: `sum(shares) == total`, aise total pe jo divisible nahi (100.00 / 3). Money ke rules [mc-02](#/topic/mc-02) mein.

**Family:** Time, money and numbers

</details>

### 13. Hide the Cancel button

**Prompt to the AI:**

```text
Hide the Cancel button for orders in a terminal status: DELIVERED, CANCELLED, REFUNDED.
```

Is codebase mein draft orders (checkout abhi hua nahi) ka `status` `null` hota hai: purani convention.

```java nocheck
private static final Set<Status> TERMINAL = Set.of(Status.DELIVERED, Status.CANCELLED, Status.REFUNDED);

boolean canCancel(Order order) {
    return !TERMINAL.contains(order.status());
}
```

<details class="disclosure"><summary>Answer</summary>

**Bug:** `Set.of(...)` (aur `List.of`, `Map.of`) wale immutable collections `contains(null)` pe **`NullPointerException`** dete hain, `false` nahi. `HashSet` ya `EnumSet` pe wahi call `false` deta.

**Kab dikhega:** jis user ke paas ek draft order hai, uska order list page. Harness: `java.lang.NullPointerException` at `ImmutableCollections$SetN.contains` (andar `Objects.requireNonNull`). Message bhi khaali hai: helpful NPE message nahi aata, kyunki null check JDK ne khud kiya. Ek draft order aur poora page 500.

**Fix:** null ka matlab code mein decide karo, collection ke bharose mat chhodo:

```java nocheck
boolean canCancel(Order order) {
    Status status = order.status();
    if (status == null) {
        return false;            // draft: nothing to cancel yet (confirm with product)
    }
    return !TERMINAL.contains(status);
}
```

Long term: draft ke liye `Status.DRAFT`, null nahi.

**Kaise pakdoge:** `Set.of` / `List.of` / `Map.of` ke saath `contains`, `indexOf`, `containsKey` dikhe toh poochho "argument null ho sakta hai?" Test: null status wala order.

**Family:** Java API traps

</details>

### 14. Unique usernames

**Prompt to the AI:**

```text
Two users must never get the same username. Add a uniqueness check to register().
```

```diff
 private final Map<String, Account> byUsername = new ConcurrentHashMap<>();

 public Account register(String username, String email) {
     String key = username.toLowerCase(Locale.ROOT);
+    if (byUsername.containsKey(key)) {
+        throw new UsernameTakenException(username);
+    }
     Account account = new Account(ids.incrementAndGet(), username, email);
     byUsername.put(key, account);
     return account;
 }
```

<details class="disclosure"><summary>Answer</summary>

**Bug:** Check-then-act. `containsKey` aur `put` dono akele atomic hain, saath mein nahi. Do signups ek saath ("kabir" aur "Kabir"): dono check pass karte hain, dono `put` karte hain, aur doosra pehle ko overwrite kar deta hai.

**Kab dikhega:** Harness mein interleaving force kiya (dono threads ke check ke baad hi koi `put` kare): dono requests ko success (`ok 1`, `ok 2`), map mein sirf **1** entry. Pehle user ko response mein account mila, par directory se wo gayab hai: wo kabhi login nahi kar paayega. Single-thread tests kabhi fail nahi hote.

**Fix:** check aur insert ek atomic step:

```java nocheck
public Account register(String username, String email) {
    String key = username.toLowerCase(Locale.ROOT);
    Account candidate = new Account(ids.incrementAndGet(), username, email);
    Account existing = byUsername.putIfAbsent(key, candidate);   // atomic check + insert
    if (existing != null) {
        throw new UsernameTakenException(username);
    }
    return candidate;
}
```

Harness: 8 threads same naam ke saath, har run mein exactly 1 success aur 7 `UsernameTakenException`. Database ho toh `lower(username)` pe unique index final guard hai.

**Kaise pakdoge:** `containsKey`/`get` ke baad `put` = red flag, map chahe `ConcurrentHashMap` ho. Ye [ai-03](#/topic/ai-03) catalogue ka pattern 8 hai, aur race ko barrier se reproduce karna [ai-04](#/topic/ai-04) mein.

**Family:** Race / check-then-act

</details>

### 15. Retry the inventory call

**Prompt to the AI:**

```text
Calls to the inventory service fail sometimes. Add a retry around reserve().
```

```diff
 public Reservation reserve(String sku, int qty) {
-    return inventory.reserve(sku, qty);
+    for (int attempt = 1; attempt <= 3; attempt++) {
+        try {
+            return inventory.reserve(sku, qty);
+        } catch (Exception e) {
+            log.warn("Reserve failed (attempt {}), retrying", attempt);
+        }
+    }
+    return null;
 }
```

<details class="disclosure"><summary>Answer</summary>

**Bug:** Teen cheezein ek saath. (1) `catch (Exception e)` har failure retry karta hai, business errors bhi (`OutOfStockException`), jo teesri baar bhi wahi rahenge. (2) Teen failures ke baad `null` return: asli error caller tak pahunchta hi nahi. (3) Warn log mein exception pass nahi hua, toh cause kahin record nahi.

**Kab dikhega:** SKU out of stock ho. Harness: inventory ko 3 calls, teen "retrying" warnings, result `null`, phir caller mein `NullPointerException: Cannot invoke "Reservation.id()" because "reservation" is null` (ye message debug info ke saath compile hone pe aata hai, jo Maven/Gradle default karte hain; bina `-g` ke variable ka naam `"<local2>"` jaisa dikhta hai). Customer ko "out of stock" ki jagah 500 error, aur on-call engineer ko logs mein out-of-stock ka zikr tak nahi.

**Fix:**

```java nocheck
public Reservation reserve(String sku, int qty) {
    TransientInventoryException last = null;
    for (int attempt = 1; attempt <= 3; attempt++) {
        try {
            return inventory.reserve(sku, qty);
        } catch (TransientInventoryException e) {    // timeouts, 503s: worth retrying
            last = e;
            log.warn("Reserve {} failed (attempt {})", sku, attempt, e);
            backoff.pause(attempt);                   // injected, so tests don't wait
        }
        // OutOfStockException and other business errors propagate on the first call
    }
    throw new InventoryUnavailableException(sku, last);
}
```

Ek aur sawaal zaroor poochho: `reserve` idempotent hai? Timeout ke baad retry se double reservation ho sakta hai (item 40 jaisa); request id bhejo.

**Kaise pakdoge:** Retry code pe teen sawaal: kaunse errors retryable hain, aakhri failure ke baad kya hota hai, aur retry safe hai? Test: business error pe exactly 1 call aur wahi exception bahar. Retries ka design [hld-21](#/topic/hld-21) mein.

**Family:** Swallowed exceptions

</details>

### 16. Product names in order history

**Prompt to the AI:**

```text
The order history page should show the product name for every line item.
```

```java nocheck
List<OrderLineView> linesFor(Order order) {
    List<OrderLineView> lines = new ArrayList<>();
    for (OrderLine line : order.lines()) {
        Product p = productRepository.findById(line.productId()).orElseThrow();
        lines.add(new OrderLineView(p.name(), line.qty(), line.price()));
    }
    return lines;
}
```

<details class="disclosure"><summary>Answer</summary>

**Bug:** N+1 query: har line item ke liye alag `findById`, yaani alag database round trip. Tests in-memory repository ke saath 2–3 lines pe chalte hain, toh tez aur green. Saath mein ek chhupa behaviour: koi product delete ho chuka ho toh `orElseThrow()` poori history page tod deta hai.

**Kab dikhega:** B2B order jisme 120 line items hain: harness ke counting repository mein **120 queries**. History page pe 20 orders × 10 lines = 200 round trips ek request mein. Load badhte hi page slow aur DB connections khatam.

**Fix:** ids ikatthe karo, ek batch query, phir map lookup:

```java nocheck
List<OrderLineView> linesFor(Order order) {
    Set<String> ids = order.lines().stream().map(OrderLine::productId).collect(Collectors.toSet());
    Map<String, Product> byId = productRepository.findAllById(ids).stream()
            .collect(Collectors.toMap(Product::id, Function.identity()));
    return order.lines().stream()
            .map(l -> {
                Product p = byId.get(l.productId());
                String name = p == null ? "Product removed" : p.name();   // decided, not a crash
                return new OrderLineView(name, l.qty(), l.price());
            })
            .toList();
}
```

Harness: 1 query.

**Kaise pakdoge:** Loop ke andar repository, HTTP ya cache call = red flag. Test mein query counter (counting fake, ya Hibernate statistics) aur assert "queries <= 2". JPA ke lazy loading se yahi pattern chupke se aata hai: [spring-08](#/topic/spring-08).

**Family:** Scope and behaviour changes

</details>

### 17. Make CI green

**Prompt to the AI:**

```text
CI is red because of OrderCutoffTest. Get the build green, I need to merge today.
```

Rule: 2 PM (IST) se pehle aaya order aaj dispatch hota hai. Test developers ke laptops pe pass hai, CI pe fail. AI ne sirf test file badli:

```diff
+    @Disabled("Flaky on CI: timing dependent, passes locally")
     @Test
     void orderAt1500IstMissesSameDayCutoff() {
         Instant placedAt = ZonedDateTime.of(2026, 12, 3, 15, 0, 0, 0, ZoneId.of("Asia/Kolkata")).toInstant();
         assertFalse(dispatch.isSameDay(placedAt));
     }
```

Production code (AI ne nahi chhua):

```java nocheck
boolean isSameDay(Instant placedAt) {
    return LocalTime.ofInstant(placedAt, ZoneId.systemDefault()).isBefore(CUTOFF);   // CUTOFF = 14:00
}
```

<details class="disclosure"><summary>Answer</summary>

**Bug:** Test flaky nahi hai, **deterministic** fail hai, aur sach bol raha hai. Code `ZoneId.systemDefault()` use karta hai: laptops IST pe hain, CI (aur shayad production servers) UTC pe. 15:00 IST = 09:30 UTC, jo 14:00 se pehle hai. AI ne asli bug ke akele gawah ko chup kara diya.

**Kab dikhega:** Harness, same code do baar: `-Duser.timezone=Asia/Kolkata` → `isSameDay = false` (sahi); `-Duser.timezone=UTC` → `true`. UTC server pe do windows galat hain: 14:00 se 19:29 IST tak ke orders ko "aaj dispatch" ka promise (jo warehouse poora nahi karega), aur 00:00 se 05:29 IST ke orders ko bina wajah agle din ka.

**Fix:** `@Disabled` hatao. Business zone config se inject karo aur use karo; "abhi" chahiye toh injected `Clock` ([mc-02](#/topic/mc-02)):

```java nocheck
boolean isSameDay(Instant placedAt) {
    return LocalTime.ofInstant(placedAt, businessZone).isBefore(CUTOFF);   // businessZone = Asia/Kolkata
}
```

**Kaise pakdoge:** "Flaky" claim verify karo: CI pe 10 baar chalao. 10/10 fail = flaky nahi, environment-dependent. Locally `-Duser.timezone=UTC` se reproduce. `@Disabled`, test delete, ya assertion hatana kabhi "fix" nahi; agar sach mein disable karna pade toh ticket aur wajah ke saath, aur PR mein saaf likha hua. [ai-04](#/topic/ai-04) ka "Mere machine pe toh chal raha hai" section.

**Family:** Tests that lie

</details>

### 18. Log declined payments

**Prompt to the AI:**

```text
Add a warning log when a payment is declined, with enough detail to debug it.
```

`PaymentRequest` ek record hai: `record PaymentRequest(String orderId, String cardNumber, String expiry, String cvv, BigDecimal amount)`.

```diff
     } catch (DeclinedException e) {
+        log.warn("Payment declined for order {}: request={}, reason={}",
+                request.orderId(), request, e.reason());
         throw new PaymentFailedException(request.orderId(), e);
     }
```

<details class="disclosure"><summary>Answer</summary>

**Bug:** Diff mein kahin "card" nahi likha, par `request` ek record hai, aur record ka auto-generated `toString()` **saare fields** print karta hai, card number aur CVV samet.

**Kab dikhega:** har declined payment pe. Harness ki log line (test card number ke saath): `Payment declined for order o-1042: request=PaymentRequest[orderId=o-1042, cardNumber=4111111111111111, expiry=12/29, cvv=123, amount=499.00], reason=DO_NOT_HONOR`. Logs aggregator, support dashboards aur backups mein jaate hain, aur bahut log unhe padh sakte hain. Card data aur CVV logs mein aana PCI DSS ka seedha violation hai.

**Fix:** sirf debug ke liye zaroori fields, masked:

```java nocheck
log.warn("Payment declined for order {}: last4={}, amount={}, reason={}",
        request.orderId(), last4(request.cardNumber()), request.amount(), e.reason());
```

Aur `PaymentRequest` ka `toString()` override karke sensitive fields mask karo, taaki kal koi aur jagah galti se pura object na chhape. Behtar design: app tak raw card aaye hi nahi (gateway ka token).

**Kaise pakdoge:** Log mein pura object (`request`, `user`, `dto`) dikhe toh poochho "iska `toString()` kya print karta hai?" Records aur Lombok `@Data` sab fields print karte hain. Test: log capture karke assert karo ki card number nahi hai. [mc-04](#/topic/mc-04) ki security checklist.

**Family:** Security

</details>

### 19. Customers with their 2026 order count

**Prompt to the AI:**

```text
Report: every customer with the number of orders they placed in 2026. Customers with no orders should show 0.
```

```sql
SELECT c.id, c.name, COUNT(o.id) AS orders_2026
FROM customers c
LEFT JOIN orders o ON o.customer_id = c.id
WHERE o.created_at >= '2026-01-01' AND o.created_at < '2027-01-01'
GROUP BY c.id, c.name
ORDER BY c.id;
```

<details class="disclosure"><summary>Answer</summary>

**Bug:** `LEFT JOIN` ne bina 2026 orders wale customers ko NULL columns ke saath row di, par `WHERE o.created_at >= ...` NULL pe UNKNOWN hai, toh wo rows filter ho gayi. Query effectively INNER JOIN ban gayi, aur "show 0" chupchaap toot gaya.

**Kab dikhega:** Test data: Asha (2 orders 2026 mein), Ravi (2), Meera (sirf Dec 2025 ka order). Result: Asha 2, Ravi 2. **Meera gayab**. Jis customer ka koi order hi nahi, wo bhi gayab.

**Fix:** right table ki condition `ON` mein:

```sql
SELECT c.id, c.name, COUNT(o.id) AS orders_2026
FROM customers c
LEFT JOIN orders o
       ON o.customer_id = c.id
      AND o.created_at >= '2026-01-01' AND o.created_at < '2027-01-01'
GROUP BY c.id, c.name
ORDER BY c.id;
```

Result: Asha 2, Ravi 2, Meera 0. `COUNT(o.id)` hi rakhna: `COUNT(*)` NULL wali row bhi ginta hai, aur Meera ko 1 deta (run karke dekha).

**Kaise pakdoge:** `LEFT JOIN` + `WHERE` mein right table ka column (sirf `IS NULL` check ke alawa) = red flag. Test data mein ek customer bina matching rows ke hamesha rakho. [sql-03](#/topic/sql-03) ka "ON vs WHERE" section.

**Family:** SQL traps

</details>

### 20. Fit the SMS in 160 characters

**Prompt to the AI:**

```text
Our SMS provider rejects messages over 160 characters. Truncate long messages and add "..." so users know it was cut.
```

```java nocheck
static final int MAX_SMS_LENGTH = 160;

String fitSms(String text) {
    if (text.length() > MAX_SMS_LENGTH) {
        return text.substring(0, MAX_SMS_LENGTH) + "...";
    }
    return text;
}
```

<details class="disclosure"><summary>Answer</summary>

**Bug:** 160 characters kaat ke `"..."` joda, toh result **163** characters: wahi limit jiske liye function bana tha, phir se paar.

**Kab dikhega:** 161 ya usse lamba koi bhi message → length 163 (harness: 161 → 163, 200 → 163; 159 aur 160 unchanged). Provider reject karta hai, aur OTP/alert SMS jaata hi nahi. Tests aksar sirf "short message unchanged" aur "long message ends with ..." check karte hain, length nahi.

**Fix:**

```java nocheck
return text.substring(0, MAX_SMS_LENGTH - "...".length()) + "...";   // total stays at 160
```

Interviewer se do aur sawaal: limit characters mein hai ya encoding pe depend karti hai (non-Latin text pe SMS limit alag hoti hai)? Aur `substring` ek emoji ke surrogate pair ko beech se kaat sakta hai (harness mein kata hua aakhri char ek akela high surrogate tha).

**Kaise pakdoge:** Truncation ka test hamesha output ki length assert kare: `fitSms(long).length() <= 160`, aur exactly 160 aur 161 pe.

**Family:** Off-by-one / boundary

</details>

## Round 3

Yahan bug ek line mein nahi dikhta; use dekhne ke liye API ka contract, data ka shape ya production ka environment sochna padta hai.

### 21. Newest notifications first

**Prompt to the AI:**

```text
Sort the notifications newest first.
```

```diff
 List<Notification> inbox(String userId) {
     List<Notification> notifications = repository.forUser(userId);
+    notifications.sort((a, b) -> (int) (b.createdAtMillis() - a.createdAtMillis()));
     return notifications;
 }
```

<details class="disclosure"><summary>Answer</summary>

**Bug:** `long` difference ko `int` mein cast kiya. 2^31 milliseconds (lagbhag 24.8 din) se bada farak `int` mein wrap hota hai aur **sign badal sakta hai** (24.8 se 49.7 din ka farak hamesha ulta), aur tab comparator ulta jawab deta hai.

**Kab dikhega:** inbox mein ek mahine purana notification bhi ho:

```java run
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;

public class Main {
    record Notification(String id, long createdAtMillis) {}

    public static void main(String[] args) {
        long now = 1_796_000_000_000L;            // a fixed "now" in epoch millis
        long minute = 60_000L;
        long day = 86_400_000L;

        List<Notification> recent = List.of(
                new Notification("a", now - 2 * minute),
                new Notification("b", now),
                new Notification("c", now - minute));
        List<Notification> mixed = List.of(
                new Notification("old", now - 30 * day),
                new Notification("new", now),
                new Notification("mid", now - 5 * minute));

        Comparator<Notification> ai = (x, y) -> (int) (y.createdAtMillis() - x.createdAtMillis());
        Comparator<Notification> fixed = Comparator.comparingLong(Notification::createdAtMillis).reversed();

        System.out.println("minutes apart, AI:    " + ids(recent, ai));
        System.out.println("30 days apart, AI:    " + ids(mixed, ai));
        System.out.println("30 days apart, fixed: " + ids(mixed, fixed));
        System.out.println("30 days in ms = " + 30 * day + ", as int = " + (int) (30 * day));
    }

    static List<String> ids(List<Notification> input, Comparator<Notification> order) {
        List<Notification> copy = new ArrayList<>(input);
        copy.sort(order);
        return copy.stream().map(Notification::id).toList();
    }
}
```

```output
minutes apart, AI:    [b, c, a]
30 days apart, AI:    [old, new, mid]
30 days apart, fixed: [new, mid, old]
30 days in ms = 2592000000, as int = -1702967296
```

Minutes ke farak wale visible test mein order sahi hai. 30 din ka farak `(int)` ke baad -1,702,967,296 ban gaya, toh "old" sabse upar. Aur jab comparator kuch pairs pe ulta ho, TimSort contract todne pe throw bhi kar sakta hai: ek saal mein faile 2,000 timestamps ki list ko is comparator se 50 baar sort kiya, 7 baar `IllegalArgumentException: Comparison method violates its general contract!` aaya. Inbox kabhi galat order, kabhi 500.

**Fix:**

```java nocheck
notifications.sort(Comparator.comparingLong(Notification::createdAtMillis).reversed());
// or: (a, b) -> Long.compare(b.createdAtMillis(), a.createdAtMillis())
```

**Kaise pakdoge:** Comparator mein subtraction ya cast = red flag (`a - b`, `(int) (x - y)`). Test data mein time ka spread bada rakho: minutes nahi, mahine. [ai-04](#/topic/ai-04) ka "Comparator jo contract todta hai" section.

**Family:** Time, money and numbers

</details>

### 22. Get or create the active cart

**Prompt to the AI:**

```text
Return the user's active cart, or create one if they don't have it yet.
```

```java nocheck
public Cart activeCart(String userId) {
    return cartRepository.findActiveByUser(userId)
            .orElse(cartRepository.save(Cart.newFor(userId)));
}
```

<details class="disclosure"><summary>Answer</summary>

**Bug:** `orElse(x)` ka argument **hamesha** evaluate hota hai, Optional bhara ho tab bhi. Toh `save(...)` har call pe chalta hai: har baar ek naya khaali "active" cart insert.

**Kab dikhega:** jis user ke paas cart already hai, uske har page load pe. Harness (in-memory repo): 3 calls, teeno baar cart 1 return hua, par u-1 ke cart rows 1 → 2 → 3. Real DB mein ab ek user ke kai active carts hain: jo query "ek active cart" maanti hai wo ab ek se zyada rows dekhti hai, aur items ek cart mein jaa sakte hain jabki checkout doosre se ho.

**Fix:**

```java nocheck
public Cart activeCart(String userId) {
    return cartRepository.findActiveByUser(userId)
            .orElseGet(() -> cartRepository.save(Cart.newFor(userId)));   // runs only when empty
}
```

Harness: 3 calls, 1 row. Do concurrent requests phir bhi do carts bana sakti hain; uske liye DB mein "ek user ka ek active cart" unique constraint, aur conflict pe dobara find.

**Kaise pakdoge:** `orElse(` ke andar method call (khaaskar `save`, `insert`, remote fetch, mehenga `new`) = red flag. Test: existing cart wale user pe `save` ka call count 0. `orElse` vs `orElseGet`: [ai-02](#/topic/ai-02) aur [java-12](#/topic/java-12).

**Family:** Java API traps

</details>

### 23. Always release the import lock

**Prompt to the AI:**

```text
Make sure the import lock is always released, even if the import fails.
```

`importLock` ek `ReentrantLock` hai. Purana code `lock()`, import, `unlock()` tha, bina `try`. AI ne timeout bhi jod diya (jo maanga nahi tha):

```diff
 public void runImport(Path file) throws Exception {
-    importLock.lock();
-    importer.importFile(file);
-    importLock.unlock();
+    try {
+        if (!importLock.tryLock(5, TimeUnit.SECONDS)) {
+            throw new IllegalStateException("Another import is running");
+        }
+        importer.importFile(file);
+    } finally {
+        importLock.unlock();   // always release the lock
+    }
 }
```

<details class="disclosure"><summary>Answer</summary>

**Bug:** Lock lene ki koshish `try` ke **andar** hai. Jab `tryLock` fail hota hai (lock kisi aur thread ke paas hai), `finally` phir bhi `unlock()` chalata hai, aur jo thread lock ka owner nahi, uske `unlock()` pe `IllegalMonitorStateException` aata hai. Ye exception `finally` se nikalta hai aur asli exception ("Another import is running") ko **replace** kar deta hai.

**Kab dikhega:** do imports overlap karein. Harness: caller ko `java.lang.IllegalMonitorStateException` milta hai, bina message, aur original exception suppressed list mein bhi nahi (suppressed count 0). Ops ko lagta hai locking code mein bug hai, jabki asli baat sirf "doosra import chal raha hai" thi.

**Fix:** acquire `try` ke bahar; `try` sirf us kaam ko ghere jo lock ke saath hota hai:

```java nocheck
public void runImport(Path file) throws Exception {
    if (!importLock.tryLock(5, TimeUnit.SECONDS)) {
        throw new IllegalStateException("Another import is running");
    }
    try {
        importer.importFile(file);
    } finally {
        importLock.unlock();
    }
}
```

Harness: caller ab `IllegalStateException: Another import is running` dekhta hai.

**Kaise pakdoge:** `finally` mein jo bhi call hai, poochho "ye throw kar sakta hai? aur kya `try` ka pehla statement khud fail ho sakta hai?" Lock idiom yaad rakho: pehle acquire, phir `try`. Test: lock pehle se held ho, tab exception ka type aur message assert karo. [java-05](#/topic/java-05) (exceptions, suppressed), [mt-04](#/topic/mt-04) (locks).

**Family:** Swallowed exceptions

</details>

### 24. Notify price-alert subscribers

**Prompt to the AI:**

```text
Users subscribe to price alerts from many request threads. Make the subscriber list thread-safe.
```

```diff
-    private final List<Subscriber> subscribers = new ArrayList<>();
+    private final List<Subscriber> subscribers = Collections.synchronizedList(new ArrayList<>());

     void subscribe(Subscriber s) {
         subscribers.add(s);
     }

     void onPriceDrop(String sku) {
         for (Subscriber s : subscribers) {
             s.notifyPriceDrop(sku);
         }
     }
```

<details class="disclosure"><summary>Answer</summary>

**Bug:** `synchronizedList` har single call (`add`, `get`) ko lock karta hai, par for-each loop ka iterator kai calls mein chalta hai aur unsynchronized hai. Javadoc saaf kehta hai: iterate karte waqt list pe **khud** synchronize karo. Loop ke beech koi subscribe kare toh `ConcurrentModificationException`.

**Kab dikhega:** sale ke time: price drop ka notify chal raha hai aur log subscribe kar rahe hain. Harness (ek thread lagataar subscribe karta raha): 200 notify runs mein se lagbhag har run pe `ConcurrentModificationException` (ek run mein 198, doosre mein 200; ginti timing pe depend karti hai). Aur jis run mein loop toota, uske baad wale subscribers ko alert gaya hi nahi.

**Fix:** lock ke andar snapshot, slow kaam (notify = network) lock ke bahar:

```java nocheck
void onPriceDrop(String sku) {
    List<Subscriber> snapshot;
    synchronized (subscribers) {               // the same lock synchronizedList uses
        snapshot = new ArrayList<>(subscribers);
    }
    for (Subscriber s : snapshot) {
        s.notifyPriceDrop(sku);
    }
}
```

Ya `CopyOnWriteArrayList`, agar iterations bahut aur writes kam hain. Harness: 200/200 runs bina exception.

**Kaise pakdoge:** `synchronizedList` / `synchronizedMap` dikhe toh har for-each loop, iterator aur stream dhoondo. Ye rule aur teeno options [mt-09](#/topic/mt-09) mein.

**Family:** Race / check-then-act

</details>

### 25. Fix the flaky welcome-email test

**Prompt to the AI:**

```text
WelcomeEmailTest fails randomly on CI. Fix the flakiness.
```

`register()` welcome email ek executor pe async bhejta hai.

```diff
 @Test
 void sendsWelcomeEmailAfterSignup() throws Exception {
     signupService.register("asha@tealcart.test");
+    Thread.sleep(500); // give the async sender time to finish
     assertEquals(1, fakeMailer.sent().size());
 }
```

<details class="disclosure"><summary>Answer</summary>

**Bug:** Sleep race ko theek nahi karta, sirf uski probability badalta hai. 500 ms ka andaza laptop pe kaafi hai, busy CI pe nahi. Aur har aisa test suite ko aadha second dheema karta hai.

**Kab dikhega:** CI pe load ho. Harness: sender 50 ms leta hai → PASS; sender 700 ms leta hai (dheema CI) → `sent=0`, FAIL. Same test, same code, sirf machine ki speed alag.

**Fix:** async boundary ko test ke control mein lao. Sabse achha: `SignupService` mein `Executor` inject karo, aur test mein direct executor do, jisse kaam usi thread pe ho jaata hai:

```java nocheck
SignupService signupService = new SignupService(fakeMailer, Runnable::run);   // direct executor in tests
```

Ya mailer pe latch ke saath bounded wait, jo kaam hote hi lautta hai: `assertTrue(fakeMailer.awaitSent(1, Duration.ofSeconds(5)))`. Harness: latch ke saath 50 ms aur 700 ms dono PASS.

**Kaise pakdoge:** Test diff mein `Thread.sleep` = red flag. Poochho "hum kis event ka wait kar rahe hain, aur uska signal kya hai?" [ai-04](#/topic/ai-04): `Thread.sleep` fix nahi hai.

**Family:** Tests that lie

</details>

### 26. Sort the admin table by any column

**Prompt to the AI:**

```text
Let the admin customers table sort by whatever column the user clicks. Use a PreparedStatement.
```

```java nocheck
List<CustomerRow> list(long tenantId, String sortColumn, String direction) throws SQLException {
    // Uses a PreparedStatement, so this is safe from SQL injection
    String sql = "SELECT id, name, email FROM customers WHERE tenant_id = ? ORDER BY "
            + sortColumn + " " + direction;
    try (PreparedStatement ps = connection.prepareStatement(sql)) {
        ps.setLong(1, tenantId);
        return mapRows(ps.executeQuery());
    }
}
```

<details class="disclosure"><summary>Answer</summary>

**Bug:** `?` placeholders sirf **values** ke liye hote hain; column names aur `ASC`/`DESC` bind nahi ho sakte, isliye AI ne unhe string mein jod diya. `PreparedStatement` ka naam safety ka bharosa deta hai, par `sortColumn` user ka raw input hai. Comment jhoota hai.

**Kab dikhega:** `sortColumn` = `(CASE WHEN (SELECT substr(password_hash, 1, 1) FROM admins WHERE id = 1) = '$' THEN name ELSE email END)`. SQLite pe chala ke dekha: guess sahi (`'$'`) → rows name order mein (Asha, Ravi); guess galat (`'x'`) → email order mein (Ravi, Asha). Har request ek yes/no bit leak karti hai, toh ek script admin ka password hash character by character nikaal sakti hai (blind SQL injection), aur kisi bhi table ya tenant ka data.

**Fix:** allow-list. User input kabhi SQL text nahi banta:

```java nocheck
private static final Map<String, String> SORTABLE = Map.of(
        "name", "name",
        "email", "email",
        "created", "created_at");

String column = SORTABLE.get(sortColumn);
if (column == null) {
    throw new IllegalArgumentException("Unsupported sort column: " + sortColumn);
}
String dir = "desc".equalsIgnoreCase(direction) ? "DESC" : "ASC";
String sql = "SELECT id, name, email FROM customers WHERE tenant_id = ? ORDER BY " + column + " " + dir;
```

**Kaise pakdoge:** SQL string mein `+` ke saath koi bhi variable dikhe: "ye value kahan se aati hai?" `PreparedStatement` hona kaafi nahi; dekho kya bind hua aur kya concatenate. Security test: sort param mein `name; --` ya subquery bhejo, expect 400. [mc-04](#/topic/mc-04) ki security checklist.

**Family:** Security

</details>

### 27. Weekend orders ship on Monday

**Prompt to the AI:**

```text
dispatchDateForSaturdayOrder is failing. Weekend orders should be dispatched on Monday. Fix it.
```

```diff
 LocalDate dispatchDate(LocalDate orderDate) {
+    if (orderDate.getDayOfWeek() == DayOfWeek.SATURDAY) {
+        return orderDate.plusDays(2);
+    }
     return orderDate;
 }
```

<details class="disclosure"><summary>Answer</summary>

**Bug:** AI ne requirement ("weekend") nahi, failing test ka input ("Saturday") fix kiya. Sunday ka order abhi bhi Sunday ko hi dispatch.

**Kab dikhega:** Harness, hafte ke saaton din: Sat 12 Dec → Mon 14 Dec (sahi), **Sun 13 Dec → Sun 13 Dec** (warehouse band). Suite green, kyunki test sirf Saturday ka hai.

**Fix:**

```java nocheck
LocalDate dispatchDate(LocalDate orderDate) {
    DayOfWeek day = orderDate.getDayOfWeek();
    if (day == DayOfWeek.SATURDAY || day == DayOfWeek.SUNDAY) {
        return orderDate.with(TemporalAdjusters.next(DayOfWeek.MONDAY));
    }
    return orderDate;
}
```

Agla interviewer sawaal: holidays aur configurable weekend. Tab ek `BusinessCalendar` inject karo; [mc-f01](#/topic/mc-f01) ka SLA tracker yahi design banata hai.

**Kaise pakdoge:** Fix ko ek aise input pe chalao jo failing test mein nahi tha (yahan Sunday). Date logic ka test hafte ke saaton din pe. Diff ke `if` mein test ka exact input (`SATURDAY`, `"SKU-42"`, `99.99`) dikhe = red flag.

**Family:** Scope and behaviour changes

</details>

### 28. Route users to shards

**Prompt to the AI:**

```text
Route each user to one of our 10 database shards by hashing the user id.
```

```java nocheck
private static final int SHARD_COUNT = 10;
private final List<DataSource> shards;     // 10 entries, in a fixed order

DataSource shardFor(String userId) {
    int index = Math.abs(userId.hashCode()) % SHARD_COUNT;
    return shards.get(index);
}
```

<details class="disclosure"><summary>Answer</summary>

**Bug:** `Math.abs(Integer.MIN_VALUE)` khud `Integer.MIN_VALUE` hai (negative), kyunki +2,147,483,648 `int` mein fit nahi hota. Jis id ka `hashCode()` MIN_VALUE hai, uska index negative.

**Kab dikhega:** user id `user-7459849758` (harness ne dhoondha; iska `hashCode()` = -2147483648): `Math.abs` → -2147483648, `% 10` → -8, aur `ArrayList` pe `shards.get(-8)` → `IndexOutOfBoundsException: Index -8 out of bounds for length 10`. Rare hai (har 2^32 hash values mein ek), par deterministic: wo user **hamesha** fail hoga, aur random test data kabhi nahi pakdega.

**Fix:**

```java nocheck
int index = Math.floorMod(userId.hashCode(), SHARD_COUNT);   // always 0..9 (2 for that id)
```

Dhyaan do: agar purana function production mein chal chuka hai, toh `floorMod` saare negative hashes ka shard badal deta hai (`Math.abs(-7) % 10 = 7`, `Math.floorMod(-7, 10) = 3`): data galat shard pe dhoondha jaayega. Tab sirf MIN_VALUE wala case alag handle karo, ya migration plan banao. Shards badhane ka sawaal aaye toh [hld-12](#/topic/hld-12) (consistent hashing).

**Kaise pakdoge:** `Math.abs(x) % n` dikhte hi `floorMod` bolo. Test mein ek MIN_VALUE hash wala input rakho (pehle se dhoondh ke). [ai-04](#/topic/ai-04) ka integer overflow section.

**Family:** Time, money and numbers

</details>

### 29. Products never ordered

**Prompt to the AI:**

```text
Find products that have never been ordered, so we can archive them.
```

`order_items.product_id` nullable hai: gift wrap jaise custom line items ka koi product nahi hota.

```sql
SELECT p.id, p.name
FROM products p
WHERE p.id NOT IN (SELECT oi.product_id FROM order_items oi);
```

<details class="disclosure"><summary>Answer</summary>

**Bug:** Subquery ki list mein ek bhi NULL ho toh `p.id NOT IN (...)` kabhi TRUE nahi hota (`x <> NULL` UNKNOWN hai), toh query **zero rows** deti hai, bina kisi error ke.

**Kab dikhega:** pehla "Gift wrap" line item (product_id NULL) aate hi. Test table: Desk lamp aur Stapler kabhi order nahi hue; AI query → 0 rows. Archive job roz "kuch archive karne ko nahi" report karta hai, aur koi notice nahi karta.

**Fix:**

```sql
SELECT p.id, p.name
FROM products p
WHERE NOT EXISTS (
    SELECT 1 FROM order_items oi WHERE oi.product_id = p.id
)
ORDER BY p.id;
```

Result: Desk lamp, Stapler. (Ya subquery mein `WHERE oi.product_id IS NOT NULL`; same result.)

**Kaise pakdoge:** `NOT IN (subquery)` dikhe toh schema mein dekho column nullable hai ya nahi; default choice `NOT EXISTS`. Test data mein ek NULL row. [sql-04](#/topic/sql-04) ka "NOT IN vs NOT EXISTS vs LEFT JOIN: NULL trap".

**Family:** SQL traps

</details>

### 30. Parse durations from config

**Prompt to the AI:**

```text
Our config has durations like PT15M and P1DT2H. Parse them into java.time.Duration.
```

AI ne do files badli:

```diff
 // build.gradle.kts
 dependencies {
+    implementation("io.github.isoduration:iso8601-duration-parser:2.3.1")
 }

 // TimeoutConfig.java
+import io.github.isoduration.IsoDurationParser;
+
 Duration requestTimeout() {
-    return Duration.ofSeconds(30);
+    return IsoDurationParser.parse(config.get("request.timeout"));
 }
```

<details class="disclosure"><summary>Answer</summary>

**Bug:** Ye kaam JDK already karta hai: `Duration.parse("PT15M")` → `PT15M`, `Duration.parse("P1DT2H")` → `PT26H`. Upar se AI ne ek library jodi jiska naam real lagta hai par jo usne khud gadh li hai (is example ka naam bhi fictional hai): na tumne ye package kabhi dekha, na kisi ne registry pe verify kiya. Ye sirf "extra dependency" nahi, **supply-chain risk** hai.

**Kab dikhega:** Achha case: build dependency resolve hi nahi kar paata, aur developer naam thoda badal ke koi milta-julta package try karta hai. Bura case: kisi ne ye naam pehle hi register kar liya hai. Attackers wahi naam register kar sakte hain jo AI assistants baar baar invent karte hain (typosquatting jaisa), aur unka code tumhare build aur production mein tumhari permissions ke saath chalta hai.

**Fix:** dependency hatao, JDK use karo, aur galat config pe startup pe saaf error do:

```java nocheck
Duration requestTimeout() {
    String raw = config.get("request.timeout");
    if (raw == null) throw new IllegalStateException("Missing request.timeout");
    try {
        return Duration.parse(raw);                 // ISO-8601: PT15M, P1DT2H
    } catch (DateTimeParseException e) {
        throw new IllegalStateException("Invalid request.timeout: " + raw, e);
    }
}
```

(`"15m"` jaisi value pe `Duration.parse` `DateTimeParseException: Text cannot be parsed to a Duration` deta hai.)

**Kaise pakdoge:** Diff mein build file aur naye `import` **sabse pehle** padho. Har nayi dependency pe teen sawaal: JDK ya existing dependencies mein ye hai? Registry pe exist karti hai, maintainer kaun, kitni purani, kitne users? Version pinned hai aur lockfile/checksum update hua? [ai-03](#/topic/ai-03) ka "Jo API exist hi nahi karti" section, aur agents ke saath tool safety [ai-05](#/topic/ai-05) mein.

**Family:** Security

</details>

## Round 4

Subtle round. Yahan ke changes review mein "LGTM" ke laayak dikhte hain: sahi classes, sahi naam, confident comments, tests green. Bug concurrency, security, ek kamzor test ya refactor ke chhupe behaviour change mein hai. Har item pe teesra sawaal (kaunsi timing ya environment?) sabse zaroori hai.

### 31. Never oversell the last unit

**Prompt to the AI:**

```text
Make reserve() thread-safe. Stock must never go negative.
```

```diff
-    private int available = 10;
+    private final AtomicInteger available = new AtomicInteger(10);

     boolean reserve(int qty) {
-        if (available >= qty) {
-            available -= qty;
+        if (available.get() >= qty) {          // enough stock?
+            available.addAndGet(-qty);         // atomic, so this is thread-safe
             return true;
         }
         return false;
     }
```

<details class="disclosure"><summary>Answer</summary>

**Bug:** Har call atomic hai, par check (`get`) aur update (`addAndGet`) do alag steps hain. Last unit pe dono threads `1 >= 1` dekh lete hain aur dono decrement karte hain. "Atomic class use ki hai" aur "method atomic hai" do alag baatein hain.

**Kab dikhega:** last unit pe do customers ek saath. Harness (check aur update ke beech ek test seam + barrier, taaki dono threads check kar lein tab hi update ho): **2 successful reservations, `available = -1`**. Bina seam ke stress run mein bhi 200 mein se lagbhag ek chauthai runs negative pe khatam hue (ek run mein 49, doosre mein 47; ginti har baar alag). Ek customer ko wo item bika jo hai hi nahi.

**Fix:** check aur update ek atomic step, CAS loop se:

```java nocheck
boolean reserve(int qty) {
    while (true) {
        int current = available.get();
        if (current < qty) {
            return false;
        }
        if (available.compareAndSet(current, current - qty)) {
            return true;                  // nobody changed it between our read and our write
        }
        // someone else won the race: read again and retry
    }
}
```

Harness: 8 threads × 50 attempts, 100 units pe: har run mein exactly 100 success aur `available = 0`. Simple alternative: `synchronized` method. Database mein yahi idea: `UPDATE stock SET available = available - ? WHERE sku = ? AND available >= ?`, aur affected rows check.

**Kaise pakdoge:** Ek `if` mein atomic class ke do calls = check-then-act. Poochho "in do lines ke beech doosra thread aa jaaye toh?" CAS ka detail [mt-05](#/topic/mt-05) mein.

**Family:** Race / check-then-act

</details>

### 32. A worker that never dies

**Prompt to the AI:**

```text
Write a worker that keeps taking jobs from the queue and processes them. It must never die because of an error.
```

```java nocheck
public void run() {
    while (true) {
        try {
            Job job = queue.poll(1, TimeUnit.SECONDS);
            if (job != null) {
                handle(job);
            }
        } catch (InterruptedException e) {
            log.warn("Interrupted while polling, continuing", e);
        } catch (Exception e) {
            log.error("Job failed, continuing", e);
        }
    }
}
```

<details class="disclosure"><summary>Answer</summary>

**Bug:** Java mein interrupt hi thread ko "ruk jao" bolne ka tareeka hai. `InterruptedException` throw hote hi interrupt flag clear ho jaata hai; AI ne log karke loop chalu rakha, toh "never die" **shutdown pe bhi** lagu ho gaya. `while (true)` ka koi exit nahi.

**Kab dikhega:** har deploy ya shutdown pe. Harness: `executor.shutdownNow()` ke baad `awaitTermination(3, SECONDS)` → **`false`**; worker ne ek warning log ki aur poll karta raha. Real app mein graceful shutdown atak jaata hai, platform grace period ke baad process ko kill karta hai, aur jo job beech mein tha wo adhoora reh jaata hai.

**Fix:** errors ko job ke level pe pakdo, aur interrupt ko stop signal maano:

```java nocheck
public void run() {
    while (!Thread.currentThread().isInterrupted()) {
        Job job;
        try {
            job = queue.poll(1, TimeUnit.SECONDS);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();    // restore the flag for the thread's owner
            return;                                // shutdown was requested
        }
        if (job == null) {
            continue;
        }
        try {
            handle(job);
        } catch (RuntimeException e) {
            log.error("Job {} failed, continuing", job.id(), e);   // one bad job must not kill the worker
        }
    }
}
```

Harness: `awaitTermination` → `true`.

**Kaise pakdoge:** `catch (InterruptedException e)` ke andar dekho: ya to rethrow, ya `Thread.currentThread().interrupt()` + exit. Sirf log = bug. Test: worker start karo, `shutdownNow()`, assert `awaitTermination(...)` true. [mt-01](#/topic/mt-01) (interruption), [mt-06](#/topic/mt-06) (executor shutdown).

**Family:** Swallowed exceptions

</details>

### 33. Test that overdraft is rejected

**Prompt to the AI:**

```text
Add a test that withdraw() rejects amounts above the balance.
```

```java nocheck
@Test
void rejectsOverdraft() {
    Wallet wallet = new Wallet(new BigDecimal("100.00"));
    try {
        wallet.withdraw(new BigDecimal("150.00"));
        fail("Expected InsufficientFundsException");
    } catch (Throwable expected) {
        // expected
    }
}
```

<details class="disclosure"><summary>Answer</summary>

**Bug:** `fail(...)` ek `AssertionError` throw karta hai (JUnit 5 mein `AssertionFailedError`, jo `AssertionError` ka subclass hai), aur `catch (Throwable ...)` use bhi pakad leta hai. Ye test **kabhi fail ho hi nahi sakta**.

**Kab dikhega:** jis din koi `withdraw` se balance check hata de. Harness (plain-Java `fail` jo `AssertionError` deta hai): sahi wallet → PASS; check hata diya → test **phir bhi PASS**, aur balance -50.00. Green test, toota code.

**Fix:**

```java nocheck
@Test
void rejectsOverdraft() {
    Wallet wallet = new Wallet(new BigDecimal("100.00"));

    assertThrows(InsufficientFundsException.class,
            () -> wallet.withdraw(new BigDecimal("150.00")));
    assertEquals(0, wallet.balance().compareTo(new BigDecimal("100.00")));   // nothing was taken
}
```

Harness mein broken wallet pe ab ye FAIL hota hai.

**Kaise pakdoge:** "Test the test": code ko jaan-boojh ke todo (check comment out karo) aur test chalao; green raha toh test bekaar hai. Test mein `catch (Throwable` ya `catch (AssertionError` = red flag. JUnit 5 assertions [spring-17](#/topic/spring-17) mein.

**Family:** Tests that lie

</details>

### 34. Download an invoice by file name

**Prompt to the AI:**

```text
Add an endpoint to download an invoice PDF by file name. Make sure nobody can read files outside the invoices folder.
```

```java nocheck
private static final Path INVOICE_DIR = Path.of("/srv/tealcart/invoices");

public byte[] download(String fileName) throws IOException {
    Path file = INVOICE_DIR.resolve(fileName);
    if (!file.startsWith(INVOICE_DIR)) {               // blocks path traversal
        throw new SecurityException("Invalid file name");
    }
    return Files.readAllBytes(file);
}
```

<details class="disclosure"><summary>Answer</summary>

**Bug:** `Path.startsWith` path ke **elements** compare karta hai, `..` ko resolve nahi karta. `/srv/tealcart/invoices/../config/application.yml` ke pehle teen elements `srv`, `tealcart`, `invoices` hi hain, toh check pass ho jaata hai, aur file system `..` resolve karke folder ke bahar ki file de deta hai.

**Kab dikhega:** `fileName = "../config/application.yml"` (ya koi encoded variant, agar framework decode karta hai):

```java run
import java.nio.file.Path;
import java.util.List;

public class Main {
    static final Path INVOICE_DIR = Path.of("/srv/tealcart/invoices");

    public static void main(String[] args) {
        for (String name : List.of("INV-1042.pdf", "../config/application.yml", "../../../etc/passwd")) {
            Path raw = INVOICE_DIR.resolve(name);
            Path normalized = raw.normalize();
            System.out.println(name);
            System.out.println("  AI check:    " + raw + " -> allowed=" + raw.startsWith(INVOICE_DIR));
            System.out.println("  fixed check: " + normalized + " -> allowed=" + normalized.startsWith(INVOICE_DIR));
        }
    }
}
```

```output
INV-1042.pdf
  AI check:    /srv/tealcart/invoices/INV-1042.pdf -> allowed=true
  fixed check: /srv/tealcart/invoices/INV-1042.pdf -> allowed=true
../config/application.yml
  AI check:    /srv/tealcart/invoices/../config/application.yml -> allowed=true
  fixed check: /srv/tealcart/config/application.yml -> allowed=false
../../../etc/passwd
  AI check:    /srv/tealcart/invoices/../../../etc/passwd -> allowed=true
  fixed check: /etc/passwd -> allowed=false
```

Absolute path (`/etc/passwd`) resolve hote hi `/etc/passwd` ban jaata hai aur check use rok leta hai, isliye "maine absolute path try kiya, blocked" wala manual test pass ho jaata hai. `../` wala nahi rukta: config file (DB password samet) download.

**Fix:** pehle normalize, phir check (symlinks ka risk ho toh `toRealPath()`):

```java nocheck
Path file = INVOICE_DIR.resolve(fileName).normalize();
if (!file.startsWith(INVOICE_DIR)) {
    throw new SecurityException("Invalid file name");
}
```

Behtar design: user se file name lo hi mat. Invoice id lo, check karo ki ye invoice isi user ka hai, aur path server khud banaye. Abhi ka code koi bhi user kisi aur ka invoice naam guess karke le sakta hai: wo ek alag authorization bug hai, alag comment.

**Kaise pakdoge:** Path ya URL ka check `normalize()` se pehle = red flag. Security tests ke inputs: `../`, encoded variants, absolute path, symlink. [mc-04](#/topic/mc-04) ki security checklist.

**Family:** Security

</details>

### 35. Apply IntelliJ's toList() suggestion

**Prompt to the AI:**

```text
IntelliJ suggests replacing collect(Collectors.toList()) with toList(). Apply it across the reporting module.
```

AI ne 14 files mein ye change kiya; poora test suite green. Ek hunk:

```diff
 List<ReportRow> rowsFor(Month month) {
     return sales.stream()
             .filter(s -> s.month() == month)
             .map(ReportRow::from)
-            .collect(Collectors.toList());
+            .toList();
 }
```

Ek doosri file mein (diff mein nahi, kyunki wo badli hi nahi) ye caller hai:

```java nocheck
List<ReportRow> rows = reportService.rowsFor(month);
rows.add(ReportRow.total(rows));                 // append the TOTAL row for the CSV export
return csvWriter.write(rows);
```

<details class="disclosure"><summary>Answer</summary>

**Bug:** Dono "same" nahi hain. `Stream.toList()` **unmodifiable** list deta hai. `Collectors.toList()` aaj ek `ArrayList` deta hai (spec ise guarantee nahi karta, par callers us pe depend karte hain). Mass refactor ne behaviour badla, aur jo caller list mutate karta tha wo runtime pe tootega. Tests green isliye, kyunki CSV export ka koi test nahi tha.

**Kab dikhega:** CSV export chalate hi. Harness: pehle list class `java.util.ArrayList`, TOTAL row judke 3 rows; baad mein `java.lang.UnsupportedOperationException` (list class `ImmutableCollections$ListN`). Caller `rows.sort(...)` karta toh bhi wahi exception.

**Fix:** jahan result mutate hota hai wahan mutability explicit karo: caller copy kare (`new ArrayList<>(reportService.rowsFor(month))`), ya us method mein `Collectors.toCollection(ArrayList::new)` rakho. Mass refactor se pehle har badle method ke callers dekho (Find Usages) aur un pe `add`, `remove`, `sort`, `set` dhoondo. Ek PR mein ek tarah ka chhota change.

**Kaise pakdoge:** "Behaviour-preserving" refactor ka claim check karo: return value ki mutability, ordering (`HashMap` vs `LinkedHashMap`), null handling, exceptions. Diff jitna bada, untested callers ke tootne ka risk utna zyada. [ai-03](#/topic/ai-03) ka "Over-broad refactor" aur "Behaviour change jo tests cover nahi karte".

**Family:** Scope and behaviour changes

</details>

### 36. Orders today tile

**Prompt to the AI:**

```text
Dashboard tile: number of orders placed today. Use the injected Clock so it's testable.
```

Business India mein hai; orders ke `placedAt` `Instant` mein stored hain.

```java nocheck
long ordersToday() {
    Instant startOfDay = clock.instant().truncatedTo(ChronoUnit.DAYS);
    return orders.stream()
            .filter(o -> !o.placedAt().isBefore(startOfDay))
            .count();
}
```

<details class="disclosure"><summary>Answer</summary>

**Bug:** `Instant` ka koi time zone nahi hota; `truncatedTo(DAYS)` **UTC** midnight pe kaatta hai. UTC midnight = 05:30 IST. AI ne `Clock` use kiya, toh code testable aur "sahi" dikhta hai, par "today" ki definition galat hai.

**Kab dikhega:** Harness, fixed clock 3 Dec 10:00 IST, orders (IST) 2 Dec 21:00, 3 Dec 00:40, 3 Dec 04:15, 3 Dec 09:30: AI count = **1** (sirf 09:30 wala), sahi = 3. Raat 02:00 IST pe ulta hota hai: start = 2 Dec 05:30 IST, toh kal raat 21:00 ka order bhi "aaj" gina gaya. Agar test UTC-based data se likha gaya ho toh green rehta hai.

**Fix:**

```java nocheck
private static final ZoneId BUSINESS_ZONE = ZoneId.of("Asia/Kolkata");

long ordersToday() {
    LocalDate today = LocalDate.now(clock.withZone(BUSINESS_ZONE));
    Instant start = today.atStartOfDay(BUSINESS_ZONE).toInstant();
    Instant end = today.plusDays(1).atStartOfDay(BUSINESS_ZONE).toInstant();
    return orders.stream()
            .filter(o -> !o.placedAt().isBefore(start) && o.placedAt().isBefore(end))
            .count();
}
```

Harness: 3.

**Kaise pakdoge:** "Today", "this month", "daily" dikhe toh poochho "kis zone mein?" Boundary tests: business midnight se ek minute pehle aur baad, aur UTC midnight ke aas paas (05:29 aur 05:31 IST). `Clock` aur `ZoneId` ka toolkit [mc-02](#/topic/mc-02) mein.

**Family:** Time, money and numbers

</details>

### 37. Cache the dashboard summary

**Prompt to the AI:**

```text
The dashboard summary query is slow. Cache it per tenant for 60 seconds.
```

```java nocheck
private final Map<String, CachedSummary> cache = new ConcurrentHashMap<>();

// Cached per tenant for 60 seconds
public Summary summary(String tenantId, YearMonth month) {
    String key = "summary:" + month;
    CachedSummary cached = cache.get(key);
    if (cached != null && cached.loadedAt().plusSeconds(60).isAfter(clock.instant())) {
        return cached.summary();
    }
    Summary fresh = repository.loadSummary(tenantId, month);
    cache.put(key, new CachedSummary(fresh, clock.instant()));
    return fresh;
}
```

<details class="disclosure"><summary>Answer</summary>

**Bug:** Comment "per tenant" bolta hai, key mein tenant hai hi nahi. Jo tenant pehle aaya, 60 second tak uska summary **sabko** milta hai.

**Kab dikhega:** Harness (`MutableClock`): 10:00:00 ExamplePay → revenue 4210000.00; 10:00:20 Ledgerly → **ExamplePay ka** summary (4210000.00); 10:01:05 Ledgerly → apna (18500.00). Ek company doosri company ka revenue dekh rahi hai: data leak, multi-tenant SaaS ka sabse bura incident. Har test ek hi tenant se chalta tha, isliye green.

**Fix:** key mein har wo cheez jo result badalti hai: tenant, aur agar data user ki permissions se filter hota hai toh user ya role bhi.

```java nocheck
record SummaryKey(String tenantId, YearMonth month) {}

private final Map<SummaryKey, CachedSummary> cache = new ConcurrentHashMap<>();

public Summary summary(String tenantId, YearMonth month) {
    SummaryKey key = new SummaryKey(tenantId, month);
    // ... same lookup and load as before
}
```

Record key se string jodne ki galti hi band ho jaati hai. Aur map ka size bound karo: tenants × months ke saath ye badhta hi jaayega.

**Kaise pakdoge:** Har cache pe sawaal: "Loader ke kaun se inputs hain, aur kya sab key mein hain?" Test hamesha do tenants ke saath: A load kare, B ko A ka data na mile. Caching ka design [hld-13](#/topic/hld-13) aur [hld-d04](#/topic/hld-d04) mein.

**Family:** Security

</details>

### 38. Create the PDF renderer lazily

**Prompt to the AI:**

```text
Creating the PdfRenderer is expensive. Create it lazily on first use and reuse it.
```

`InvoiceService` ek singleton bean hai; saare request threads use share karte hain.

```diff
-    private final PdfRenderer renderer = new PdfRenderer(fontCache);
+    private PdfRenderer renderer;   // created on first use
+
+    private PdfRenderer renderer() {
+        if (renderer == null) {
+            renderer = new PdfRenderer(fontCache);   // loads fonts, starts a worker pool
+        }
+        return renderer;
+    }
```

<details class="disclosure"><summary>Answer</summary>

**Bug:** `if (renderer == null)` check-then-act hai. Cold start pe do requests ek saath aayein toh dono null dekhte hain aur **do renderers** bante hain: fonts do baar load, do worker pools, aur ek pool ka reference kho jaata hai, jo kabhi shutdown nahi hoga (thread leak). Upar se bina `volatile` ya lock ke Java Memory Model ye guarantee nahi deta ki doosra thread poora bana hua object dekhe ([mt-03](#/topic/mt-03)); wo hissa test mein reproduce karna lagbhag namumkin hai, isliye aur khatarnaak.

**Kab dikhega:** deploy ke turant baad pehle burst pe. Harness (constructor mein barrier: dono threads aage tabhi badhein jab dono constructor ke andar hon, yaani dono ne null dekha): **2 renderers bane**, alag instances. Single-thread tests mein hamesha 1.

**Fix:** sabse simple: eager hi rakho (purana code, cost startup pe). Lazy chahiye toh double-checked locking `volatile` ke saath:

```java nocheck
private volatile PdfRenderer renderer;

private PdfRenderer renderer() {
    PdfRenderer r = renderer;
    if (r == null) {
        synchronized (this) {
            r = renderer;
            if (r == null) {
                r = new PdfRenderer(fontCache);
                renderer = r;
            }
        }
    }
    return r;
}
```

Harness: same barrier timeout ho jaata hai, kyunki doosra thread constructor tak pahunchta hi nahi; 1 renderer. Static singleton ho toh holder idiom ([mt-14](#/topic/mt-14)). Aur renderer ka worker pool app shutdown pe close karo.

**Kaise pakdoge:** "Lazy" + mutable field + shared object dikhe toh poochho "do threads pehli baar ek saath aayein toh?" [mt-14](#/topic/mt-14) ki singleton comparison table.

**Family:** Race / check-then-act

</details>

### 39. Unit test for placeOrder

**Prompt to the AI:**

```text
Write a unit test for CheckoutService.placeOrder: it should charge the card and return the receipt.
```

```java nocheck
@Test
void placeOrderChargesCard() {
    PaymentGateway gateway = mock(PaymentGateway.class);
    CheckoutService checkout = new CheckoutService(gateway, new InMemoryOrders());
    when(gateway.charge("o-1", new BigDecimal("499.00")))
            .thenReturn(new Receipt("r-1", "o-1"));

    Receipt receipt = gateway.charge("o-1", new BigDecimal("499.00"));

    assertEquals("r-1", receipt.id());
    verify(gateway).charge("o-1", new BigDecimal("499.00"));
}
```

<details class="disclosure"><summary>Answer</summary>

**Bug:** Test class under test ko call hi nahi karta. `checkout` banaya, par `charge(...)` seedha mock pe chala diya: test sirf ye prove karta hai ki Mockito ka stub kaam karta hai. `verify` bhi green, kyunki call test ne khud kiya. Mockito ki strict stubs bhi nahi pakadti, kyunki stub use hua (test ne hi kiya).

**Kab dikhega:** kabhi nahi, aur yahi problem hai. Harness (hand-rolled stub, same logic): `placeOrder` jo `UnsupportedOperationException` deta hai, uske saath bhi test **PASS**. Coverage report mein `placeOrder` lal hai, par suite green.

**Fix:** "Act" step class under test pe:

```java nocheck
Receipt receipt = checkout.placeOrder(cartFor("o-1", "499.00"));

assertEquals("r-1", receipt.id());
verify(gateway).charge("o-1", new BigDecimal("499.00"));
```

Harness: broken `placeOrder` pe ab FAIL.

**Kaise pakdoge:** Test ka Act step dekho: kya wo class under test ka method call karta hai? IntelliJ `checkout` ko unused (grey) dikhata hai: grey variable test mein = red flag. Mutation check: `placeOrder` ki body hata ke test chalao. Stub vs mock aur strictness [spring-17](#/topic/spring-17) mein.

**Family:** Tests that lie

</details>

### 40. Retry the seller payout

**Prompt to the AI:**

```text
The bank payout API sometimes times out. Add retries so seller payouts don't fail.
```

```diff
 public PayoutResult payout(String sellerId, BigDecimal amount) {
-    return bank.transfer(accountOf(sellerId), amount);
+    for (int attempt = 1; attempt <= 3; attempt++) {
+        try {
+            return bank.transfer(accountOf(sellerId), amount);
+        } catch (SocketTimeoutException e) {
+            if (attempt == 3) {
+                throw new PayoutFailedException(sellerId, e);
+            }
+        }
+    }
+    throw new IllegalStateException("unreachable");
 }
```

<details class="disclosure"><summary>Answer</summary>

**Bug:** Timeout ka matlab "fail hua" nahi, **"pata nahi"** hai. Bank ne transfer kar diya ho aur sirf response raste mein kho gaya ho, toh retry ek **doosra transfer** hai. Code dekhne mein achha hai (sirf timeout retry, 3 attempts, cause preserved), isliye ye item last mein hai: catch block sahi hai, galti design mein hai.

**Kab dikhega:** bank dheema ho aur response client timeout ke baad aaye. Harness ka fake bank pehli call pe paisa bhejta hai, phir timeout deta hai: 2 calls, seller ko ₹25,000 ki jagah **₹50,000**. Double payout, manual recovery, aur seller se sharminda baat.

**Fix:** payout ka idempotency key ek baar bane (payout id, pehli call se pehle stored), aur har attempt mein wahi jaaye; bank same key pe pehla result lautata hai. Bank support na kare toh retry se pehle reference se status poochho.

```java nocheck
public PayoutResult payout(Payout payout) {        // payout.id() is created and stored once
    for (int attempt = 1; attempt <= 3; attempt++) {
        try {
            return bank.transfer(accountOf(payout.sellerId()), payout.amount(), payout.id());
        } catch (SocketTimeoutException e) {
            if (attempt == 3) {
                throw new PayoutFailedException(payout.sellerId(), e);
            }
        }
    }
    throw new IllegalStateException("unreachable");
}
```

Harness, same fake bank, key ke saath: 2 calls, ₹25,000 sirf ek baar.

Teeno attempts timeout hon toh bhi outcome "pata nahi" hi hai, "failed" nahi: `PayoutFailedException` pe caller payout ko FAILED maan ke naye id se dobara bheje toh double payout wapas aa jaata hai. Aise payout ko PENDING/UNKNOWN rakho aur same id se status check ya reconciliation karo.

**Kaise pakdoge:** Har retry pe poochho "agar pehli call server pe kaamyab ho chuki thi, toh retry kya karega?" Paisa, email, SMS, inventory: sab default mein non-idempotent hain. Test: ek fake jo kaam karke timeout de. Idempotency keys [hld-17](#/topic/hld-17) mein, retries [hld-21](#/topic/hld-21) mein.

**Family:** Scope and behaviour changes

</details>

## Bug families: index

Jo items miss hue, unki family dekho aur us family ke baaki items dobara karo. Har family ke saath woh ek review sawaal jo use pakadta hai: ye sawaal PR comment ya round mein bolne ke liye ready rakho.

| Family | Items | Review sawaal jo pakadta hai |
|---|---|---|
| Off-by-one / boundary | 1, 4, 10, 11, 20 | "Exactly limit pe kya hota hai? Range inclusive hai ya exclusive? Empty, single aur last pe?" |
| Swallowed exceptions | 5, 15, 23, 32 | "Is failure pe caller ko kya dikhega? Ye default kis caller ke liye galat hai? `finally` khud throw kar sakta hai?" |
| Race / check-then-act | 8, 14, 24, 31, 38 | "In do lines ke beech doosra thread aa jaaye toh? Ye operation ek step hai ya read-modify-write?" |
| Tests that lie | 6, 17, 25, 33, 39 | "Ye test fail ho sakta hai? Code tod ke dekha? Test class under test ko call karta hai?" |
| Time, money and numbers | 3, 12, 21, 28, 36 | "Kis zone mein? Rounding kaun decide karta hai? Shares ka sum total hai? Overflow ya cast?" |
| Java API traps | 2, 7, 13, 22 | "Is API ka contract kya hai: nulls, duplicates, eager ya lazy, trailing empties?" |
| Security | 18, 26, 30, 34, 37 | "Ye input kahan se aaya, ye output kaun dekhega, aur ye code kiska hai?" |
| Scope and behaviour changes | 16, 27, 35, 40 | "Ye change aur kya badalta hai jo maanga nahi gaya? Naye input pe, poore data pe, retry pe kya hoga?" |
| SQL traps | 9, 19, 29 | "NULL rows, boundary timestamps aur bina match wali rows pe ye query kya karti hai?" |

Concepts ke liye: boundary, overflow, time zones, comparator aur races [ai-04](#/topic/ai-04) ke "Common Java bug families" mein; exception swallowing, thread-safety claims, behaviour change aur over-broad refactor [ai-03](#/topic/ai-03) ke catalogue mein; SQL traps [sql-03](#/topic/sql-03) aur [sql-04](#/topic/sql-04) mein.

## AI ke "tells"

40 items mein kuch aadatein baar baar dikhi. Ye AI-written changes ke "tells" hain: inhe dekhte hi dhyaan tez karo. Har tell ke saath ek reviewer habit jo use counter karti hai.

| Tell | Items | Reviewer habit |
|---|---|---|
| **Broadly catch karo, default return karo** | 5, 15, 32 | Har naye `catch` pe: kaunsa exception yahan expected hai, aur ye default kis caller ko galat decision dilayega? Default value business decision hai, AI ka nahi |
| **Code ki jagah test badlo** (expected value, `@Disabled`, `sleep`) | 6, 17, 25 | Diff mein test file sabse pehle padho. Test tabhi badle jab requirement badli ho, aur ye PR mein likha ho |
| **Nayi dependency jodo** | 30 | Build file aur naye `import` pehle. JDK mein hai? Registry pe exist karti hai? Maintainer, umar, version pin |
| **Thread safety ka claim** (comment, `volatile`, `ConcurrentHashMap`, `AtomicInteger`) | 8, 14, 24, 31 | Claim proof nahi hai. Har check-then-act pe poochho "do lines ke beech doosra thread?" aur ek forced-interleaving ya stress test maango |
| **Failing input ko special-case karo** | 27 | Fix ko ek aise input pe chalao jo test mein nahi tha. `if` mein test ka literal dikhe = red flag |
| **Diff ko renames aur mass changes se chauda karo** | 35 | Diff ka size maange gaye kaam se milao. Har badle method ke callers dekho; unasked changes revert karwao |
| **Comment jo code se zyada promise kare** | 1, 3, 26, 37 | Comment ko claim maano, requirement nahi. "or more", "round to paise", "safe from SQL injection", "per tenant": har ek ko code se verify karo |

Ek pattern sab ke neeche hai: AI ka success criterion aksar "visible test pass ho jaaye" hota hai, aur "almost right" code exactly wahin rukta hai. Isliye tumhara kaam wo input dhoondhna hai jo visible test mein nahi tha: exactly limit, aakhri din, NULL row, doosra tenant, doosra thread, dheemi machine, UTC server. [ai-05](#/topic/ai-05) mein yahi habits bade agent-written PRs pe lagti hain: spec, plan, aur verify.

::: tip
Practice ka agla step: [ai-p01](#/topic/ai-p01) se practice repos mein AI ke suggestions ko isi nazar se dekho. Har accepted suggestion ke liye ek line likho: "maine kaunsa input socha jo test mein nahi tha". Interview mein yahi line bolni hai.
:::

## Quick recap

- **Almost right** = compile hota hai, saaf dikhta hai, visible tests pass, aur ek boundary, concurrent call, naye input ya production setting pe tootta hai. Rounds isi ko pakadne ki skill grade karte hain.
- Har item pe **chaar sawaal**: kya maanga tha, diff ne asal mein kya badla, kaunsa input/timing/environment todega, kaunsa test ya review sawaal pakadta.
- **Boundary**: exactly limit (`>` vs `>=`), half-open APIs (`datesUntil`, `subList`, `range`), ceiling division, truncation + suffix ki length.
- **Exceptions**: catch-all + default shared method mein, business errors ko retry karna, `null` lautana, `finally` jo asli exception nigal le, `InterruptedException` pe flag restore + exit.
- **Races**: `volatile ++`, `containsKey` + `put`, atomic `get` + `addAndGet`, `synchronizedList` ka iteration, lazy init. Fix: ek atomic step (`putIfAbsent`, CAS, `LongAdder`, lock), aur barrier se reproduce.
- **Tests that lie**: expected value bug ke hisaab se, `@Disabled("flaky")`, `Thread.sleep`, `catch (Throwable)` around `fail()`, mock ko khud call karna. Habit: test the test.
- **Numbers aur time**: `setScale` bina rounding mode, split ka invariant, `(int)` cast of `long` diff, `Math.abs(MIN_VALUE)`, `truncatedTo(DAYS)` = UTC midnight, `systemDefault()`.
- **API traps**: `split` trailing empties, `toMap` duplicates, `Set.of(...).contains(null)`, `orElse` eager.
- **Security**: record `toString` logs mein, `ORDER BY` concatenation, invented dependency, `startsWith` before `normalize`, cache key bina tenant.
- **Scope**: N+1 in a loop, failing input special-case, mass refactor jo mutability badle, non-idempotent call ko retry.
- **SQL**: `BETWEEN` on timestamps, `LEFT JOIN` + `WHERE` on the right table, `NOT IN` + NULL.

::: card
@q "Almost right" AI code kya hota hai, aur AI rounds mein ye itna important kyun hai?
@a Wo code jo compile hota hai, padhne mein saaf hai, visible tests pass karta hai, aur phir ek boundary, concurrent call, naye input ya production setting (zone, data size, NULL row) pe tootta hai. Toota hua code khud pakda jaata hai; almost right code sirf reviewer pakadta hai. Interviewer yahi dekhta hai ki maine diff padha aur woh input socha jo test mein nahi tha.
:::

::: card
@q AI ka diff review karte waqt kaunse chaar sawaal poochte ho?
@a 1) Kya maanga gaya tha (prompt ka exact wording: "or more", "inclusive", "per tenant")? 2) Diff ne asal mein kya badla (test file, build file, imports, comments ke claims)? 3) Kaunsa input, timing ya environment ise todega? 4) Kaunsa test ya review sawaal ise pakadta? Phir bolke jawab: bug, trigger, fix, test.
:::

::: card
@q Boundary bugs ke liye kaunse inputs test karte ho?
@a Limit se thoda kam, exactly limit, thoda zyada (499.99 / 500.00 / 500.01); empty, single element, last item/page/day; exact multiple (40 items, page size 20); range ka end inclusive hai ya exclusive (`datesUntil`, `subList` half-open hain). Truncation mein output ki length bhi assert karta hoon.
:::

::: card
@q `catch (Exception e) { return defaults; }` kab galat hai?
@a Jab method shared ho aur default kisi caller ke liye galat decision ban jaaye (preferences down = marketing ON), jab business errors bhi retry ya hide ho jaayein, jab `null` lauta ke failure door kisi NPE mein badle, aur jab cause log na ho. Fallback caller ka decision hai; specific exception pakdo, cause ke saath log ya wrap karo.
:::

::: card
@q `InterruptedException` pakadne ke baad kya karna chahiye?
@a Interrupt "ruk jao" ka signal hai, aur exception throw hote hi flag clear ho jaata hai. Ya toh exception aage throw karo, ya `Thread.currentThread().interrupt()` se flag restore karke kaam band karo (loop se return). Sirf log karke loop chalu rakhna shutdown todta hai: `shutdownNow()` ke baad `awaitTermination` false.
:::

::: card
@q `ConcurrentHashMap` ya `AtomicInteger` use karne ke baad bhi race kaise hoti hai?
@a Har single call atomic hai, par do calls ka sequence nahi: `containsKey` phir `put`, `get` phir `addAndGet`. Do threads dono check pass kar lete hain. Fix: ek atomic operation (`putIfAbsent`, `merge`, `compute`, CAS loop with `compareAndSet`) ya lock. `volatile` sirf visibility deta hai, `++` phir bhi race hai.
:::

::: card
@q "Test the test" ka kya matlab hai, aur kaunse tests lie karte hain?
@a Code ko jaan-boojh ke todo (check hatao, body khaali karo) aur test chalao: green raha toh test bekaar hai. Lie karne wale tests: expected value bug ke hisaab se badla, `@Disabled("flaky")`, `Thread.sleep`, `catch (Throwable)` jo `fail()` ka `AssertionError` bhi pakad le, aur test jo class under test ki jagah mock ko khud call kare.
:::

::: card
@q AI ka diff test file badle toh kya karte ho?
@a Test file sabse pehle padhta hoon. Sawaal: expected value kisne aur kis rule se decide ki thi, aur kya requirement badli hai? Nahi badli toh test revert, code fix. `@Disabled` ya sleep ke liye "flaky" claim verify karta hoon (CI pe repeat, local pe CI ka zone/locale); deterministic fail flaky nahi hota.
:::

::: card
@q Paisa split ya allocate karte waqt kaunsa invariant check karte ho?
@a Shares ka sum exactly total ke barabar. Har member ko same rounded share dena (100.00 / 3 = 33.33 × 3 = 99.99) ek paisa kho deta hai. Fix: paise mein kaam, base share sabko, bache paise pehle members ko ek-ek, rule bolke. Saath mein `setScale` aur `divide` pe hamesha `RoundingMode`.
:::

::: card
@q Path traversal check ka sahi tareeka kya hai?
@a `base.resolve(name).normalize()` pehle, phir `startsWith(base)`. Bina normalize ke `Path.startsWith` elements compare karta hai aur `..` resolve nahi karta, toh `invoices/../config/app.yml` pass ho jaata hai. Symlinks ka risk ho toh `toRealPath()`. Behtar: user se file name lo hi mat, id lo aur ownership check karo.
:::

::: card
@q Retry kab safe hai, aur timeout ke baad retry kyun khatarnaak ho sakta hai?
@a Retry sirf transient errors pe aur sirf idempotent operations pe safe hai. Timeout ka matlab "pata nahi" hai: server ne kaam kar diya ho aur response kho gaya ho, toh retry doosra charge/payout hai. Fix: operation ka idempotency key ek baar banao, har attempt mein wahi bhejo; ya retry se pehle status query.
:::

::: card
@q AI ek nayi dependency jode toh kya check karte ho?
@a Pehle: kya JDK ya existing dependencies mein ye kaam hai (`Duration.parse` already ISO durations parse karta hai)? Phir: registry pe package exist karta hai, maintainer kaun, kitna purana, kitne users, version pinned, lockfile/checksum. AI naam invent kar sakta hai, aur attackers aise naam register kar sakte hain, toh unknown package = supply-chain risk.
:::

::: card
@q SQL ke teen classic "almost right" traps?
@a `BETWEEN '2026-11-01' AND '2026-11-30'` timestamps pe aakhri din ka 00:00 ke baad ka data chhod deta hai (half-open range lo). `LEFT JOIN` ke baad right table pe `WHERE` NULL rows hata ke inner join bana deta hai (condition `ON` mein). `NOT IN (subquery)` mein ek NULL aur zero rows (`NOT EXISTS` lo).
:::

::: card
@q Cache code review karte waqt sabse pehla sawaal kya hai?
@a "Loader ke kaun se inputs hain, aur kya sab key mein hain?" Tenant, user ya role key se chhoot gaya toh ek customer doosre ka data dekhta hai. Test hamesha do tenants ke saath: A load kare, B ko A ka data na mile. Phir TTL aur size bound.
:::

::: quiz
@q `private static final Set<Status> TERMINAL = Set.of(Status.DELIVERED, Status.CANCELLED);` Ek draft order ka status `null` hai. `TERMINAL.contains(order.status())` kya karega?
@options
- `false` return karega
- `true` return karega
- `NullPointerException` throw karega
- Compile hi nahi hoga
@answer 3
@explain `Set.of`, `List.of` aur `Map.of` wale immutable collections null ko reject karte hain, `contains(null)` pe bhi, aur message khaali NPE aata hai. `HashSet` ya `EnumSet` yahi call pe `false` dete. Null ka matlab code mein explicitly decide karo.
:::

::: quiz
@q AI ka likha test: `try { wallet.withdraw(new BigDecimal("150.00")); fail("Expected exception"); } catch (Throwable expected) { }`. Isme kya problem hai?
@options
- `fail()` ka `AssertionError` bhi `catch (Throwable)` mein pakda jaata hai, toh ye test kabhi fail nahi hota
- `Throwable` pakadna Java mein compile error hai
- Ye test sirf tab pass hota hai jab koi exception na aaye
- Kuch galat nahi, ye standard JUnit pattern hai
@answer 1
@explain `fail()` ek `AssertionError` (JUnit 5 mein `AssertionFailedError`) throw karta hai, jo `Throwable` hai. Balance check hata do tab bhi test green. `assertThrows(InsufficientFundsException.class, ...)` lo aur balance unchanged assert karo.
:::

::: quiz
@q `"Ravi,ravi@tealcart.test,9800000002,".split(",").length` kya hoga?
@options
- 4
- 5
- `ArrayIndexOutOfBoundsException`
- 3
@answer 4
@explain `split(regex)` trailing empty strings hata deta hai, toh khaali city wala aakhri column array mein aata hi nahi. `split(",", -1)` 4 deta. Isliye optional aakhri column wala CSV parser `cols[3]` pe crash karta hai.
:::

::: quiz
@q `AtomicInteger stock = new AtomicInteger(1);` Do threads ek saath chalate hain: `if (stock.get() >= 1) { stock.decrementAndGet(); }`. Worst case mein `stock` ki final value?
@options
- 0, kyunki `AtomicInteger` thread-safe hai
- -1
- 1
- `IllegalStateException`
@answer 2
@explain Dono calls akele atomic hain, par check aur update ke beech doosra thread aa sakta hai. Dono `1 >= 1` dekhte hain, dono decrement karte hain: -1. Fix: `compareAndSet` loop ya lock, taaki check aur update ek step ho.
:::

::: quiz
@q `SELECT id FROM products WHERE id NOT IN (SELECT product_id FROM order_items);` aur `order_items.product_id` mein ek row NULL hai. Result?
@options
- NULL wali row ignore hoti hai, baaki result sahi aata hai
- Error: NULL ke saath comparison allowed nahi
- Saare products
- Zero rows
@answer 4
@explain `x NOT IN (a, b, NULL)` ka matlab `x <> a AND x <> b AND x <> NULL`, aur aakhri hissa UNKNOWN hai, toh poori condition kabhi TRUE nahi hoti. Koi error nahi, bas khaali result. `NOT EXISTS` NULL se safe hai.
:::

::: quiz
@q Bank payout API kabhi kabhi timeout deti hai. Retry jodna hai. Sahi approach kaunsa hai?
@options
- Payout ke liye ek idempotency key ek baar banao, store karo, aur har attempt mein wahi key bhejo
- Retries 3 se badha ke 5 kar do
- Timeout 60 second kar do aur retry hata do
- Har attempt pe naya idempotency key banao taaki bank use naya request samjhe
@answer 1
@explain Timeout ka matlab "pata nahi" hai: bank ne paisa bhej diya ho sakta hai. Same key se bank duplicate pehchaan ke pehla result lautata hai. Har attempt pe naya key ka matlab koi protection nahi; zyada retries risk badhate hain; lamba timeout unknown outcome ko khatam nahi karta.
:::

::: quiz
@q CI pe ek test har baar fail hota hai, laptops pe pass. AI ne `@Disabled("Flaky on CI")` laga ke build green kar diya. Sabse achha response?
@options
- Accept karo, merge ke baad dekh lenge
- Test mein `Thread.sleep(500)` daal do
- "Flaky" claim check karo (CI pe repeat, local pe CI ka timezone/locale), aur environment-dependent code (jaise `ZoneId.systemDefault()`) fix karo
- Test delete kar do kyunki wo unreliable hai
@answer 3
@explain Har baar fail hona flaky nahi, deterministic hai, aur aksar environment ka farak dikhata hai (UTC CI vs IST laptop). Test asli bug ka gawah hai. Disable, sleep ya delete bug ko chhupate hain.
:::

::: quiz
@q `Path base = Path.of("/srv/inv");` `base.resolve("../cfg/app.yml").startsWith(base)` kya deta hai?
@options
- `false`, kyunki `..` folder ke bahar le jaata hai
- `true`, kyunki `startsWith` path elements compare karta hai aur `..` resolve nahi karta
- `InvalidPathException`
- `SecurityException`
@answer 2
@explain Resolved path `/srv/inv/../cfg/app.yml` ke pehle elements `srv`, `inv` hain, toh `true`. File system baad mein `..` resolve karke `/srv/cfg/app.yml` padhta hai. Check se pehle `normalize()` karo.
:::

::: quiz
@q Failing test Saturday ke order ka tha. AI ka fix: `if (orderDate.getDayOfWeek() == DayOfWeek.SATURDAY) return orderDate.plusDays(2);`. Sabse kaam ka review sawaal?
@options
- "Sunday ke order ka kya hoga? Is fix ko ek aise input pe chalao jo test mein nahi tha."
- "Ise stream se likh sakte ho?"
- "`plusDays(2)` ki jagah `plusDays(1)` kyun nahi?"
- "Ye method `static` kyun nahi hai?"
@answer 1
@explain AI ne requirement (weekend) ki jagah failing input (Saturday) fix kiya. Naya input (Sunday) chalate hi bug dikhta hai. Baaki sawaal style ya galat direction ke hain.
:::

::: quiz
@q Business India (IST) mein hai. `clock.instant().truncatedTo(ChronoUnit.DAYS)` IST mein kaunsa time dikhata hai?
@options
- 00:00 IST
- Server ke default time zone ki midnight
- Pichhle din 18:30 IST
- 05:30 IST
@answer 4
@explain `Instant` ka zone nahi hota, toh truncation UTC midnight pe hota hai, jo 05:30 IST hai. "Today" ke liye `LocalDate.now(clock.withZone(zone)).atStartOfDay(zone)` lo. (18:30 wala number ulti conversion se aata hai: IST midnight UTC mein pichhle din 18:30Z hoti hai.)
:::

::: quiz
@q Per-tenant dashboard cache ki key `"summary:" + month` hai. Kaunsa test is bug ko pakdega?
@options
- Ek tenant ke saath cache hit aur miss ka test
- `MutableClock` se 60 second TTL expiry ka test
- Do tenants: A load kare, phir 60 second ke andar B ko A ka data nahi milna chahiye
- 1,000 requests ka load test
@answer 3
@explain Bug tabhi dikhta hai jab do alag tenants same key pe aayein. Ek tenant ke tests, TTL test aur load test sab green rehte hain. Key mein har wo input rakho jo result badalta hai (record `SummaryKey(tenantId, month)`).
:::
