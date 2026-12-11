# Practice repo: Log Parser

Ek chhota log analyzer: application ki log lines (`2026-12-11 14:05:09.120 ERROR payments latency=230ms msg="..."`) **parse** hoti hain, store hoti hain, aur do sawaalon ka jawab milta hai: har service ka **report** (requests, errors, error rate %, p50/p95 latency) aur **find** (time range + level filter). Jo line parse nahi hoti wo "malformed" gini jaati hai aur skip hoti hai, batch rukta nahi. Repo mein 9 Java files aur ek plain-JDK `TestMain` hai. Abhi 7 tests pass aur 8 fail ho rahe hain. Teen parts: do bugs, ek feature, ek optimisation.

Upar se **starter** download karo, IntelliJ mein AI assistant ke saath kholo, aur 60 minute ka timer lagao. Round ka format [ai-01](#/topic/ai-01) mein, naye code ko padhne ka tareeka [ai-02](#/topic/ai-02) mein, AI se kaam lene ka tareeka [ai-03](#/topic/ai-03) mein, aur debugging method [ai-04](#/topic/ai-04) mein hai. `java.time` ka refresher [mc-02](#/topic/mc-02) mein milega.

| Minute | Kya karna hai |
|---|---|
| 0–8 | Tests chalao, repo ka map banao, interviewer ko bolo |
| 8–25 | Part 1: timestamp aur error rate, dono ka cause, fix, sab tests dobara |
| 25–42 | Part 2: multi-line entries (stack traces) |
| 42–55 | Part 3: report har baar sort na kare |
| 55–60 | Kya kiya, kya risk hai, aage kya karte |

## Setup aur pehle 8 minute

1. Zip kholo, IntelliJ mein **Open** → folder, `src` pe right-click → **Mark Directory as** → **Sources Root**. `TestMain` run karo. Terminal se:

   ```text
   javac -d out $(find src -name "*.java") && java -cp out logs.TestMain
   ```

2. Output padho, abhi code nahi. Is repo mein ek khaas baat hai: **koi bhi test exception se nahi phat raha** (sirf `continuation_lines_are_recognised` ka `UnsupportedOperationException`, jo missing feature hai). Baaki sab `AssertionError` hain: "malformed lines: expected 0 but was 2", "expected [...] but was []", "errorRate=0.0%". Matlab code chal raha hai par **galat jawab** de raha hai, aur kahin koi exception chupchap nigla ja raha hai. Ye pehla clue hai.
3. Repo ka map, ek-ek line mein, zor se bolo:
   - `model/`: `Level` enum (DEBUG < INFO < WARN < ERROR) aur `LogEntry` record (timestamp, level, service, latency, message, `detail`).
   - `parse/`: `LogParser` ek batch of lines ko `ParseResult` (entries + malformed count) mein badalta hai. Regex pehle, phir timestamp, level aur latency ki parsing; koi bhi fail ho toh line malformed.
   - `store/LogStore`: saari entries, aur har service ke counters + latencies. Har method `synchronized`.
   - `report/ReportService`: entry point. `ingest`, `report`, `find`. `ServiceStats.line()` report row ka text banata hai.
   - `support/Metrics`: kitne sorts chale aur unhone kitni values sort kin. Part 3 isi se check hota hai.
4. Do invariants dhoondo jo sab kuch bandhte hain:
   - **Har non-blank line kahin na kahin jaati hai**: ya ek entry banti hai, ya kisi entry ki `detail` mein jaati hai (Part 2 ke baad), ya malformed count mein. Chupchap gayab kuch nahi hota.
   - **Report sirf stored data ka function hai**: same data, same report. Part 3 mein ye line kaam aayegi.

::: tip
"Malformed" counter ek safety net hai, par wahi net bugs bhi chhupa leta hai: `catch` block exception ko pakad ke sirf `malformed++` kar deta hai. Jab "malformed" ka number unexpected ho, pehla kadam hai us exception ko dekhna (ek temporary `System.out.println(e)` ya debugger breakpoint), andaza lagana nahi.
:::

## Part 1: failing tests pass karao

::: interview
"Teen tests fail ho rahe hain: `parses_afternoon_timestamps`, `time_range_finds_lunch_hour_entries`, `error_rate_is_a_percentage`. Inhe theek karo. Public API mat badalna, aur malformed lines abhi bhi fatal nahi honi chahiye."
:::

Symptoms: dopahar 2 baje aur raat 11:59 wali lines malformed gini ja rahi hain; 12:00 se 13:00 ki search khaali aati hai, jabki 12:00:30 aur 12:45 ki lines malformed bhi nahi hain; aur 3 mein se 1 error ka rate `0.0%` dikh raha hai. Pehle do symptoms ka cause ek hai, teesra alag aur chhota hai.

<details class="disclosure"><summary>Hint</summary>

`LogParser.parseLine` ke `catch` mein ek line `System.out.println(e)` jod ke test chalao: 14:05 wali line ka exception message padho. Phir socho: agar 14:05 parse nahi hota toh 12:00:30 parse kaise ho gaya, aur kis time pe? `find` ke bajaye poore din ki entries print karo. Timestamp pattern ka har letter Java docs mein dekho: `hh` aur `HH` alag cheezein hain.

Error rate ke liye: `errors` aur `requests` ka type kya hai, aur Java `/` pehle chalata hai ya `* 100`?

</details>

### Good prompts to try

```text
In Java's DateTimeFormatter, what is the difference between the pattern letters hh and HH?
This formatter is built with appendPattern("yyyy-MM-dd hh:mm:ss.SSS") and parseDefaulting(ChronoField.AMPM_OF_DAY, 0).
What LocalDateTime does it produce for "2026-12-11 12:00:30.000", and what happens for "2026-12-11 14:05:09.120"?
Answer for each input separately. Do not suggest a fix yet.
```

```text
Here is a failing test and ReportService.report():
  FAIL error_rate_is_a_percentage: expected errorRate=33.3% but was errorRate=0.0%
errors and requests are both int. Explain step by step how Java evaluates
  double errorRate = errors / requests * 100;
for errors = 1, requests = 3, then give the one-line fix.
```

### Where the AI tends to be almost right

- **Sirf `hh` → `HH`, `parseDefaulting` wahin chhod diya.** Ab har dopahar ki line pe "Conflict found: Field AmPmOfDay 1 differs from AmPmOfDay 0" aata hai: 24-hour field se Java PM nikaalta hai, aur default AM se takraata hai. Subah ki lines pass, baaki sab malformed, pehle se bhi bura. `parseDefaulting` us `hh` ka jugaad tha; cause hatao toh jugaad bhi hatao.
- **`ResolverStyle.LENIENT` ya pattern mein `a` jodna.** Lenient `hh` bina AM/PM ke abhi bhi LocalDateTime nahi bana paata, aur `a` jodne se har line fail hogi kyunki logs mein "AM"/"PM" likha hi nahi hai. Format 24-hour hai, pattern bhi 24-hour hona chahiye.
- **`catch` hata ke exception throw karwana** "taaki bug dikhe". Debugging ke liye theek, par spec kehta hai malformed lines fatal nahi; `malformed_lines_are_counted_and_skipped` toot jaayega.
- **Error rate pe aadha fix.** `(double) (errors / requests) * 100` cast division ke *baad* lagata hai, abhi bhi 0. `errors * 100 / requests` 33 deta hai, decimal kho jaata hai ("33.0%"). Sahi: `100.0 * errors / requests`. Aur formatting `line()` mein `Locale.ROOT` ke saath hi rehne do; bina locale ke `String.format` kuch machines pe "33,3" likhta hai.

<details class="disclosure"><summary>Solution walkthrough</summary>

**Cause 1: 12-hour pattern.** `hh` ka matlab hai *clock hour of AM/PM*, range 1–12. Sirf `hh` se Java LocalDateTime bana hi nahi sakta (AM ya PM?), isliye kisi ne `parseDefaulting(AMPM_OF_DAY, 0)` jod diya, yaani "sab AM maan lo". Subah ke tests pass hue aur code ship ho gaya:

| Log mein time | `hh` + AM default | `HH` |
|---|---|---|
| 09:15:02 | 09:15:02 | 09:15:02 |
| 12:00:30 | 00:00:30 (chupchap galat) | 12:00:30 |
| 14:05:09 | exception: 14 range 1–12 ke bahar → malformed | 14:05:09 |

Isliye do alag symptoms: 13:00 ke baad ki lines malformed, aur 12 baje wali lines aadhi raat pe shift, isliye 12–13 ki search khaali. Fix:

```java nocheck
private static final DateTimeFormatter TIMESTAMP = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss.SSS");
```

`DateTimeFormatterBuilder` aur `ChronoField` ke imports bhi hata do.

**Cause 2: integer division.** `errors / requests * 100` mein `1 / 3` int division se `0` hota hai, phir `0 * 100 = 0`, phir double mein `0.0`. Variable ka `double` hona kuch nahi bachata, kyunki right side poori int mein chal chuki hai:

```java nocheck
double errorRate = 100.0 * errors / requests;
```

`100.0` pehle aata hai, toh `100.0 * errors` double hai aur division bhi double mein hota hai. (`requests` kabhi 0 nahi hota: service ka row tabhi banta hai jab uski kam se kam ek entry ho. Ye bhi bol do.)

Saare tests dobara chalao: ab 10 pass, 5 fail (Part 2 aur Part 3 wale). Zor se bolo: "Timestamp bug do symptoms de raha tha kyunki `hh` ke saath 12 baje wali line AM default se 00 ban jaati hai aur 13 ke baad wali range se bahar jaake exception deti hai, jo `catch` chupa raha tha. Maine jugaad (`parseDefaulting`) aur cause (`hh`) dono hataye."

</details>

## Part 2: multi-line entries

::: interview
"Production mein jab koi request fail hoti hai, logger error line ke neeche stack trace likhta hai, har line tab ya space se shuru. Abhi ye saari lines malformed gini ja rahi hain aur alert bajta hai. Aisi line pichhli entry ki `detail` mein jaani chahiye, leading whitespace hata ke. Agar pichhli entry hai hi nahi, batch ki pehli line ya kisi malformed line ke baad, toh wo malformed hai."
:::

Tests: `continuation_lines_are_recognised` (abhi `UnsupportedOperationException`), `stack_trace_attaches_to_previous_entry`, `orphan_continuation_lines_are_malformed`. `LogEntry` mein `detail` field pehle se hai, bas kabhi bhara nahi jaata.

<details class="disclosure"><summary>Hint</summary>

Ab parser ko **state** chahiye: "abhi kaunsi entry khuli hai" aur "uski detail lines". Entry ko list mein kab daaloge? Jab agli entry line aaye, jab malformed line aaye, aur batch khatam ho. Teesra moka sabse aasaani se chhoot jaata hai. Aur malformed line ke baad "khuli entry" kya honi chahiye?

</details>

### Good prompts to try

```text
LogParser.parse(List<String> lines) currently parses each line on its own.
New rule: a line starting with a space or a tab continues the previous entry; add it (stripped) to that
entry's detail. If there is no previous entry (first line, or the previous line was malformed), count it
as malformed. Blank lines are still ignored. LogEntry is an immutable record; its constructor copies detail.
Write isContinuation and the new parse loop only. Java 21, no new classes.
```

```text
Here is my new parse loop. Trace it on these 5 lines and tell me the entries (with detail) and the
malformed count it returns. Do not change the code.
  "\tat orphan.Start.main(Start.java:1)"
  "2026-12-11 10:00:00.000 ERROR orders latency=40ms msg=\"boom\""
  "\tat ok.Frame.run(Frame.java:2)"
  "this line is garbage"
  "\tat lost.Frame.run(Frame.java:3)"
```

### Where the AI tends to be almost right

- **Aakhri entry bhool jaana.** Loop ke andar entry tab add hoti hai jab agli entry line aaye; loop ke baad ek baar aur "flush" na kiya toh batch ki aakhri entry gayab. `stack_trace_attaches_to_previous_entry` "entries added: expected 2 but was 1" se pakadta hai.
- **Malformed line ke baad purani entry khuli rehna.** AI `current` ko sirf naye entry pe badalta hai, malformed pe `null` nahi karta. Tab "lost" wali frame upar wali "boom" entry se jud jaati hai, jo galat entry ki stack trace hai. Orphan test isi ke liye hai.
- **Record ko mutate karna.** `entries.get(entries.size() - 1).detail().add(...)` likhega; `List.copyOf` wali list immutable hai, `UnsupportedOperationException`. Phir AI constructor se `List.copyOf` hata dene ko kahega, jo record ko chupke se mutable bana deta hai. Detail ek alag list mein jama karo aur entry ek baar banao.
- **`trim().startsWith("at ")` se pehchaanna.** Pehli line `\tjava.net.SocketTimeoutException: ...` "at" se shuru nahi hoti, wo malformed reh jaayegi. Spec "leading space ya tab" hai, wahi check karo, aur continuation check **regex se pehle** karo.

<details class="disclosure"><summary>Solution walkthrough</summary>

```java nocheck
public ParseResult parse(List<String> lines) {
    List<LogEntry> entries = new ArrayList<>();
    int malformed = 0;
    LogEntry current = null;                     // the entry that continuation lines attach to
    List<String> detail = new ArrayList<>();
    for (String line : lines) {
        if (line.isBlank()) continue;
        if (isContinuation(line)) {
            if (current == null) malformed++;    // nothing to attach to: first line, or after a malformed line
            else detail.add(line.strip());
            continue;
        }
        if (current != null) entries.add(withDetail(current, detail));
        detail.clear();
        current = parseLine(line).orElse(null);
        if (current == null) malformed++;
    }
    if (current != null) entries.add(withDetail(current, detail));
    return new ParseResult(entries, malformed);
}

public static boolean isContinuation(String line) {
    return !line.isEmpty() && (line.charAt(0) == ' ' || line.charAt(0) == '\t');
}

private static LogEntry withDetail(LogEntry e, List<String> detail) {
    if (detail.isEmpty()) return e;
    return new LogEntry(e.timestamp(), e.level(), e.service(), e.latencyMs(), e.message(), detail);
}
```

Teen baatein bolo. Ek: checks ka order hai blank → continuation → entry line; continuation pehle isliye, kyunki stack trace line regex pe waise bhi fail hoti aur malformed gini jaati. Do: malformed line `current` ko `null` kar deti hai (`orElse(null)`), isliye uske baad ki trace lines orphan hain. Teen: `detail.clear()` ek hi list ko reuse karta hai, ye sirf isliye safe hai kyunki `LogEntry` ka constructor `List.copyOf` karta hai. Agar record copy na karta, toh `clear()` pichhli entry ki stack trace bhi mita deta.

Follow-up jo interviewer pooch sakta hai: "Agar stack trace do batches mein toot jaaye?" Abhi har `parse` call alag hai, toh agle batch ki pehli trace line orphan ginegi. Streaming ke liye parser ko `current` aur `detail` batches ke beech yaad rakhne padenge, aur aakhri entry tab flush hogi jab agla batch ya ek timeout aaye.

</details>

## Part 3: report har baar sort na kare

::: interview
"Ops dashboard har 5 second mein `report()` bulata hai. Lakhon lines pe ye dheema hai, kyunki har report har service ki saari latencies dobara sort karta hai. Jab data nahi badla, sort mat karo; aur jab ek service ki nayi lines aayein, sirf usi ko dobara sort karo. Numbers bilkul same rehne chahiye."
:::

`Metrics` gin raha hai kitni values sort hui. `repeated_reports_sort_each_service_once`: 3 services × 2,000 lines, 50 reports. Abhi 300,000 values sort ho rahi hain, target 6,000 ya kam. `new_lines_resort_only_their_service`: ek report ke baad payments ki 10 nayi lines, agla report abhi 6,010 values sort karta hai, target 2,010 ya kam. `report_sees_lines_added_after_a_report` abhi pass hai aur pass hi rehna chahiye: ye "cache jo kabhi refresh nahi hota" ko pakadta hai.

<details class="disclosure"><summary>Hint</summary>

Sorted list tab tak valid hai jab tak us service mein naya data nahi aata. Toh sawaal do hain: sorted copy kahan rakhoge, aur kis jagah use "stale" mark karoge? Wo jagah wahi honi chahiye jahan se har nayi latency andar aati hai. `LogStore` mein kitni jagah latency add hoti hai?

</details>

### Good prompts to try

```text
LogStore.sortedLatencies(service) copies and sorts the service's latencies on every call.
I want to cache the sorted list per service and invalidate it only when that service gets a new entry.
ServiceLog.add(LogEntry) is the only place latencies are added. Show the changes to ServiceLog and
sortedLatencies only. Keep metrics.recordSort(n) on every real sort, and return a read-only list.
```

```text
My cache is cleared in ServiceLog.add. List every code path that adds a latency to a service
(check ReportService.ingest, LogStore.addAll and ServiceLog) and say whether each one clears the cache.
Also: is it safe that sortedLatencies writes the cache while report() only reads? Which lock protects it?
```

### Where the AI tends to be almost right

- **`ReportService` mein `Map<String, List<Integer>>` cache, bina invalidation ke.** Pehle do tests pass, par `report_sees_lines_added_after_a_report` mein p95 500 hi reh jaata hai jabki 900 hona chahiye. Cache wahan rakho jahan data aata hai (`ServiceLog.add`), taaki stale hone ka moka hi na rahe.
- **Ek global "dirty" flag**, ya `ingest` pe poora cache saaf. Repeated reports ab sasti, par payments ki 10 lines teeno services ko dobara sort karwati hain: `new_lines_resort_only_their_service` 6,010 pe fail. Invalidation per service chahiye.
- **Har `add` pe sort karke list hamesha sorted rakhna.** Report sasta, par ingest 2,000 lines pe 2,000 sorts karta hai, kaam report se ingest mein shift hua, kam nahi hua. Binary search se sahi jagah insert karna behtar hai (koi sort nahi), par `ArrayList` mein har insert O(n) shift hai; ye trade-off bolke batao.
- **Cached list seedhi bahar dena.** Agar caller (ya AI ka agla change) us list ko sort/modify kare toh cache kharab. `Collections.unmodifiableList` lautao. Aur cache ka write `report()` jaise "read" ke andar hota hai: abhi `LogStore` ke `synchronized` methods ise bachate hain, par read-lock wale `ReadWriteLock` pe shift kiya toh yahan race hogi.

<details class="disclosure"><summary>Solution walkthrough</summary>

```java nocheck
private static final class ServiceLog {
    int requests;
    int errors;
    final List<Integer> latencies = new ArrayList<>();   // arrival order
    List<Integer> sorted;                                // cached ascending copy; null when stale

    void add(LogEntry e) {
        requests++;
        if (e.isError()) errors++;
        latencies.add(e.latencyMs());
        sorted = null;
    }
}

public synchronized List<Integer> sortedLatencies(String service) {
    ServiceLog log = log(service);
    if (log.sorted == null) {                    // sort only when new latencies arrived since the last sort
        List<Integer> copy = new ArrayList<>(log.latencies);
        Collections.sort(copy);
        metrics.recordSort(copy.size());
        log.sorted = Collections.unmodifiableList(copy);
    }
    return log.sorted;
}
```

Ab saare 15 tests pass. Zor se bolo: "Latency sirf ek jagah se andar aati hai, `ServiceLog.add`. Cache wahin invalidate kiya, isliye stale ho hi nahi sakta, aur sirf usi service ka jiska data badla. Pehli report har service ko ek baar sort karti hai, uske baad jab tak nayi line na aaye, zero sort. Trade-off: har service ke liye latencies ki ek extra copy memory mein."

Agle steps jo bol sakte ho: (1) nayi lines aane pe poora re-sort na karke sirf naye k values sort karo aur purani sorted list ke saath merge karo: O(n + k log k). (2) Bade scale pe raw latencies rakhna hi band karo: fixed latency buckets (histogram) se p50/p95 approx nikalte hain, memory constant rehti hai, aur buckets machines ke beech add ho sakte hain. Ye [hld-22](#/topic/hld-22) (observability) aur [hld-d21](#/topic/hld-d21) (metrics system) ki duniya hai.

</details>

## What the interviewer grades here

| Kya dekhte hain | Strong signal | Weak signal |
|---|---|---|
| Orientation | Tests pehle chalaye, notice kiya ki exceptions `catch` mein chup rahe hain | Seedha AI se "fix all tests" |
| Root cause | `hh` + AM default ko ek cause maana, dono symptoms usse samjhaaye | Sirf `hh` → `HH`, `parseDefaulting` chhod diya |
| AI use | Narrow prompts, har input ka alag jawab maanga, trace karwaya | Poori files paste, bada diff bina padhe accept |
| Verification | Har part ke baad saare tests; boundary (12:00, aakhri entry) pe dhyaan | Sirf target test chalaya |
| Design sense | Cache invalidation wahan jahan data aata hai, per service | Global cache ya kabhi refresh na hone wala cache |
| Communication | Har fix ka cause aur trade-off ek line mein | Chup-chaap typing |

## Quick recap

- Pehle tests chalao aur failure ka **type** padho. Yahan koi crash nahi, sab galat values hain: matlab kahin exception nigla ja raha hai.
- `hh` = 12-hour clock (1–12), `HH` = 24-hour (0–23). AM default ke saath 12:xx → 00:xx (silent) aur 13+ → exception → "malformed".
- Cause ke saath uska jugaad bhi hatao: `HH` + `parseDefaulting(AMPM_OF_DAY, 0)` har dopahar ki line pe conflict deta hai.
- `int / int` pehle chalta hai: `errors / requests * 100` = 0. Likho `100.0 * errors / requests`.
- Part 2: parser ko state chahiye; flush teen jagah (agli entry, malformed line, batch end); malformed ke baad `current = null`.
- Part 3: sorted copy cache karo aur use wahin invalidate karo jahan latency aati hai, per service. Har real sort `Metrics` mein gino.

::: card
@q Log mein `14:05:09` hai aur parser use malformed gin raha hai, jabki `09:15:02` theek parse hota hai. Pehla shaq kya?
@a Timestamp pattern mein `hh` (clock hour of AM/PM, 1–12) hona. 14 range ke bahar hai, `DateTimeParseException` aata hai, aur `catch` use malformed bana deta hai. 24-hour logs ke liye `HH` chahiye.
:::

::: card
@q `hh` ke saath `parseDefaulting(AMPM_OF_DAY, 0)` lagaya ho toh `12:00:30` kya banta hai?
@a `00:00:30`. 12 AM aadhi raat hai. Line malformed bhi nahi ginti, bas chupchap galat time pe chali jaati hai, isliye 12–13 ki search khaali aati hai.
:::

::: card
@q `double rate = errors / requests * 100;` 1 error aur 3 requests pe kya deta hai, aur kyun?
@a `0.0`. Dono int hain, toh `1 / 3` = 0 (int division), phir `0 * 100` = 0, phir double. Fix: `100.0 * errors / requests`, taaki pehla operation hi double ho.
:::

::: card
@q "Malformed lines counted and skipped" wala design bugs kaise chhupa sakta hai?
@a `catch` har exception ko `malformed++` bana deta hai, toh pattern ka bug bhi "bad input" jaisa dikhta hai. Jab malformed count unexpected ho, exception print karo ya breakpoint lagao, catch ke andar dekho.
:::

::: card
@q Multi-line parser mein entry ko list mein kab-kab daalna hai?
@a Teen jagah: jab agli entry line aaye, jab malformed line aaye (us se pehle wali entry band), aur batch ke end pe. End wala flush sabse zyada bhoola jaata hai, aur aakhri entry gayab ho jaati hai.
:::

::: card
@q Malformed line ke baad aane wali stack trace line ko kya karna chahiye, aur kyun?
@a Malformed ginna chahiye. Malformed line ke baad koi khuli entry nahi hai (`current = null`); agar purani entry se jod diya toh wo galat entry ki stack trace ban jaayegi.
:::

::: card
@q Report ke sorted latencies cache ko kahan invalidate karoge?
@a Wahan jahan latency andar aati hai: `ServiceLog.add`, aur sirf usi service ke liye. Tab cache stale ho hi nahi sakta, aur ek service ki nayi lines doosri services ko re-sort nahi karwatin.
:::

::: card
@q Lakhon requests pe p95 nikalna ho toh raw latencies sort karne ki jagah kya karoge?
@a Fixed latency buckets ka histogram: har request bas ek bucket ka counter badhati hai, p95 buckets ko chalke milta hai (approx). Memory constant, aur machines ke histograms add ho sakte hain. Exact chahiye toh sorted cache + incremental merge.
:::

::: quiz
@q Starter ka formatter `appendPattern("yyyy-MM-dd hh:mm:ss.SSS")` + `parseDefaulting(AMPM_OF_DAY, 0)` hai. `12:45:10.500` wali line ka kya hota hai?
@options
- `DateTimeParseException`, line malformed gini jaati hai
- `12:45:10.500` sahi parse hota hai
- `00:45:10.500` ban jaata hai, bina kisi error ke
- `NullPointerException`
@answer 3
@explain `hh` mein 12 ka matlab "12 baje", aur AM default ke saath 12 AM = 00. Exception nahi aata, isliye ye bug malformed count mein bhi nahi dikhta, sirf time-range search mein.
:::

::: quiz
@q AI ne sirf `hh` ko `HH` kiya, `parseDefaulting(AMPM_OF_DAY, 0)` wahin chhod diya. Ab `14:05:09.120` ka kya hota hai?
@options
- Sahi parse hota hai
- Conflict exception: 24-hour field se PM nikalta hai, default AM se takraata hai, line malformed
- `02:05:09.120` ban jaata hai
- Compile error
@answer 2
@explain Java resolver `HOUR_OF_DAY = 14` se `AMPM_OF_DAY = 1` nikaalta hai aur default 0 se cross-check karta hai: "Conflict found". Cause hatao toh uska jugaad bhi hatao.
:::

::: quiz
@q In mein se kaun sa error rate sahi `33.3%` deta hai (errors = 1, requests = 3, dono int)?
@options
- `(double) (errors / requests) * 100`
- `errors * 100 / requests`
- `100.0 * errors / requests`
- `errors / requests * 100.0`
@answer 3
@explain Options 1, 2 aur 4 mein division int mein hi hota hai (0, 33 aur 0; doosra "33.0%" dikhata hai). `100.0 * errors` pehle double banata hai, phir division double mein.
:::

::: quiz
@q Part 2 ke parse loop mein loop ke baad wala `if (current != null) entries.add(...)` hata diya. Kya hoga?
@options
- Kuch nahi, loop ke andar sab add ho chuka hai
- Har batch ki aakhri entry (aur uski stack trace) gayab ho jaayegi
- Aakhri entry do baar add hogi
- Saari continuation lines malformed ginengi
@answer 2
@explain Loop ke andar entry tab add hoti hai jab agli entry line aaye. Aakhri entry ke baad koi entry line nahi aati, toh use loop ke baad flush karna padta hai.
:::

::: quiz
@q Part 3 mein AI ne `ingest()` pe poora sorted cache saaf karne ka suggest kiya. Kaunsa test fail hoga?
@options
- `repeated_reports_sort_each_service_once`
- `new_lines_resort_only_their_service`
- `report_sees_lines_added_after_a_report`
- Koi nahi
@answer 2
@explain Repeated reports ab sasti hain aur data fresh hai, par payments ki 10 lines teeno services ko re-sort karwati hain: 6,010 values, limit 2,010. Invalidation per service honi chahiye.
:::

::: quiz
@q `parse` mein `detail.clear()` se ek hi `ArrayList` reuse ho rahi hai. Ye safe kyun hai?
@options
- `ArrayList.clear()` purane references ko copy kar deta hai
- `LogEntry` ka compact constructor `List.copyOf(detail)` karta hai, toh entry ke paas apni alag copy hai
- `synchronized` ki wajah se
- Safe nahi hai, ye bug hai
@answer 2
@explain Record apni list copy kar leta hai, isliye baad ka `clear()` usse touch nahi karta. Agar constructor copy na karta, toh pichhli entry ki stack trace bhi mit jaati.
:::
