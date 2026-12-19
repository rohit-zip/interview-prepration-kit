# Practice repo: Log Parser (Python)

Ye [ai-p03](#/topic/ai-p03) wale Java Log Parser ka **Python port** hai: wahi domain, wahi 15 tests, wahi teen parts. Application ki log lines (`2026-12-11 14:05:09.120 ERROR payments latency=230ms msg="..."`) **parse** hoti hain, store hoti hain, aur do sawaalon ka jawab milta hai: har service ka **report** (requests, errors, error rate %, p50/p95 latency) aur **find** (time range + level filter). Jo line parse nahi hoti wo "malformed" gini jaati hai aur skip hoti hai, batch rukta nahi. Repo mein 8 module files (`logs/` package) aur ek hand-rolled `test_main.py` hai, sirf Python standard library, koi pytest ya pip nahi. Abhi 7 tests pass aur 8 fail ho rahe hain.

Bugs ki **family** Java wali hi hai (12-hour clock, integer maths), par Python mein wo alag tarah se aate hain, aur AI ki "almost right" galtiyan bhi alag hain: `strptime` bina bataye AM maan leta hai, `/` aur `//` alag operators hain, `"" in " \t"` `True` deta hai, aur `functools.lru_cache` ek aisa cache hai jo kabhi stale hona nahi jaanta. Agar Java version kar chuke ho, toh is baar dhyaan in Python-specific traps pe rakho.

Python round mein ek farq aur hai: koi compiler nahi hai jo galat type ya missing import pehle pakad le. AI ka suggestion "chal toh gaya" ka matlab sirf itna hai ki wo line execute hui; har change ke baad **poora** `test_main.py` chalana Java se bhi zyada zaroori hai. Round ka format [ai-01](#/topic/ai-01) mein, naye code ko padhne ka tareeka [ai-02](#/topic/ai-02) mein, AI se kaam lene ka tareeka [ai-03](#/topic/ai-03) mein, aur debugging method [ai-04](#/topic/ai-04) mein hai.

| Minute | Kya karna hai |
|---|---|
| 0–8 | Tests chalao, repo ka map banao, interviewer ko bolo |
| 8–25 | Part 1: timestamp aur error rate, dono ka cause, fix, sab tests dobara |
| 25–42 | Part 2: multi-line entries (stack traces) |
| 42–55 | Part 3: report har baar sort na kare |
| 55–60 | Kya kiya, kya risk hai, aage kya karte |

## Setup aur pehle 8 minute

1. Zip kholo, folder IntelliJ (Python plugin) ya PyCharm mein kholo, ya seedha terminal se. Python 3.10 ya naya chahiye. Variant folder ke andar se:

   ```text
   python3 test_main.py
   ```

   `test_main.py` folder ke root pe hai, isliye `logs` package bina kisi setup ke import ho jaata hai. Kisi aur folder se chalaoge toh `ModuleNotFoundError: No module named 'logs'` aayega; wo bug nahi, working directory ka mamla hai.

2. Output padho, abhi code nahi. Java version jaisa hi pattern: **koi test crash nahi kar raha** (sirf `continuation_lines_are_recognised` ka `NotImplementedError`, jo missing feature hai). Baaki sab `AssertionError` hain: "malformed lines: expected 0 but was 2", "expected [...] but was []", "errorRate=33.0%". Code chal raha hai par **galat jawab** de raha hai, aur `except` kahin exception chupchap nigal raha hai. Ye pehla clue hai.
3. Repo ka map, ek-ek line mein, zor se bolo:
   - `logs/model.py`: `Level` (`IntEnum`: DEBUG < INFO < WARN < ERROR, isliye `level >= Level.WARN` seedha chalta hai) aur `LogEntry` (frozen dataclass: timestamp, level, service, latency, message, `detail` tuple).
   - `logs/parser.py`: `LogParser.parse` ek batch of lines ko `ParseResult` (entries + malformed count) mein badalta hai. Regex pehle, phir `strptime`, `Level[name]` aur `int()`; koi bhi `ValueError`/`KeyError` de toh line malformed. `is_continuation` abhi stub hai.
   - `logs/store.py`: `LogStore`, saari entries aur har service ka `_ServiceLog` (counters + latencies). Har public method `threading.Lock` ke andar.
   - `logs/report.py`: `ReportService`, entry point: `ingest`, `report`, `find`, `malformed_lines` (property). `logs/stats.py` ka `ServiceStats.line()` report row ka text banata hai.
   - `logs/support/metrics.py`: kitne sorts chale aur unhone kitni values sort kin. Part 3 isi se check hota hai, stopwatch se nahi.
4. Do invariants dhoondo jo sab kuch bandhte hain:
   - **Har non-blank line kahin na kahin jaati hai**: ya ek entry banti hai, ya kisi entry ki `detail` mein jaati hai (Part 2 ke baad), ya malformed count mein. Chupchap gayab kuch nahi hota.
   - **Report sirf stored data ka function hai**: same data, same report. Part 3 mein ye line kaam aayegi.

::: tip
`except (ValueError, KeyError): return None` ek safety net hai, par wahi net bugs bhi chhupa leta hai. Jab "malformed" ka number unexpected ho, us `except` mein ek temporary `print(repr(e))` daalo (ya `except ... as e: raise` karke ek baar dekho), andaza mat lagao. Python mein `ValueError` bahut kuch cover karta hai: galat date, galat int, aur `LogEntry.__post_init__` ka validation bhi.
:::

## Part 1: failing tests pass karao

::: interview
"Teen tests fail ho rahe hain: `parses_afternoon_timestamps`, `time_range_finds_lunch_hour_entries`, `error_rate_is_a_percentage`. Inhe theek karo. Public API mat badalna, aur malformed lines abhi bhi fatal nahi honi chahiye."
:::

Symptoms: dopahar 2 baje aur raat 11:59 wali lines malformed gini ja rahi hain; 12:00 se 13:00 ki search khaali aati hai, jabki 12:00:30 aur 12:45 ki lines malformed bhi nahi hain; aur 3 mein se 1 error ka rate `33.0%` dikh raha hai, `33.3%` nahi. Pehle do symptoms ka cause ek hai, teesra alag aur chhota hai.

<details class="disclosure"><summary>Hint</summary>

`_parse_line` ke `except` mein `print(repr(e))` jod ke test chalao: 14:05 wali line ka message padho. Phir socho: agar 14:05 parse nahi hota toh 12:00:30 kaise parse ho gaya, aur kis time pe? `find` ke bajaye poore din ki entries print karo. Format string ka har directive Python docs ki `strftime() and strptime() Format Codes` table mein dekho: `%I` aur `%H` alag cheezein hain.

Error rate ke liye: `//` kya karta hai, aur `33` ko `.1f` se format karo toh kya dikhega?

</details>

### Good prompts to try

```text
In Python's datetime.strptime, what is the difference between %I and %H?
The format is "%Y-%m-%d %I:%M:%S.%f" and there is no %p.
What datetime does it return for "2026-12-11 12:00:30.000", and what happens for "2026-12-11 14:05:09.120"?
Answer for each input separately. Do not suggest a fix yet.
```

```text
Here is a failing test and the line in ReportService.report():
  FAIL error_rate_is_a_percentage: ... expected errorRate=33.3% but was errorRate=33.0%
  error_rate = errors * 100 // requests
errors = 1, requests = 3, both int. Evaluate it step by step in Python 3, show what
f"{error_rate:.1f}" prints, then give the one-line fix.
```

### Where the AI tends to be almost right

- **Fallback format.** AI ka pasandida jugaad: "pehle `%I` try karo, `ValueError` aaye toh `%H` se dobara". 14:05 aur 23:59 ab parse ho jaate hain, `parses_afternoon_timestamps` pass. Par 12:00:30 `%I` se hi bina error ke parse hota hai, 00:00:30 banke, toh fallback kabhi chalta hi nahi: lunch test abhi bhi khaali list deta hai. Ek format, sahi format: `%H`.
- **`%p` jodna** "kyunki `%I` ko AM/PM chahiye". Logs mein "AM"/"PM" likha hi nahi hai, toh ab **har** line malformed: starter pe sirf 2 pass, 13 fail. Format 24-hour hai, directive bhi 24-hour hona chahiye.
- **`except` hata ke exception aane dena** "taaki bug dikhe". Debugging ke liye theek, par spec kehta hai malformed lines fatal nahi; `malformed_lines_are_counted_and_skipped` toot jaayega.
- **Error rate pe aadha fix.** `round(errors / requests, 1) * 100` pehle round karta hai: `0.3 * 100` = `30.0%`. `errors // requests * 100` toh `0.0%` deta hai. Sahi: `100 * errors / requests`; Python 3 mein `/` hamesha true division hai, `float()` cast ki zaroorat nahi. Rounding sirf display pe, `ServiceStats.line()` ke `:.1f` mein.

<details class="disclosure"><summary>Solution walkthrough</summary>

**Cause 1: 12-hour directive.** `%I` ka matlab hai 12-hour clock ka ghanta, range 01–12. Format mein `%p` nahi hai, toh CPython ka `strptime` bina kisi warning ke **AM maan leta hai** (aur AM mein 12 ka matlab aadhi raat, hour 0). Java mein ye galti karne ke liye kisi ko `parseDefaulting(AMPM_OF_DAY, 0)` khud likhna padta tha; Python ye default chupchap deta hai, isliye ye bug Python mein aur aasaani se ship hota hai. Subah ke tests pass hue aur code chala gaya:

| Log mein time | `%I`, bina `%p` | `%H` |
|---|---|---|
| 09:15:02 | 09:15:02 | 09:15:02 |
| 12:00:30 | 00:00:30 (chupchap galat) | 12:00:30 |
| 14:05:09 | `ValueError: time data ... does not match format` → malformed | 14:05:09 |

Isliye do alag symptoms: 13:00 ke baad ki lines malformed, aur 12 baje wali lines aadhi raat pe shift, isliye 12–13 ki search khaali. Fix ek character ka:

```python nocheck
_TIMESTAMP_FORMAT = "%Y-%m-%d %H:%M:%S.%f"
```

(`%f` 1 se 6 digits leta hai aur microseconds banata hai: `.120` → 120000 µs, isliye test `millis * 1000` se compare karta hai.)

**Cause 2: floor division.** `errors * 100 // requests` = `100 // 3` = `33`, ek `int`. `ServiceStats` us `33` ko `33.0%` format karta hai: decimal pehle hi kho chuka tha. Type hint `error_rate_percent: float` kuch enforce nahi karta, Python runtime pe annotations check nahi karta. Ye Java ke `int / int` wale bug ki hi family hai, bas Python mein ise `//` likh ke "jaan boojh ke" laaya jaata hai (aksar Java se port karte waqt "counts int hain toh int maths" soch ke):

```python nocheck
error_rate = 100 * errors / requests
```

(`requests` kabhi 0 nahi hota: service ka `_ServiceLog` tabhi banta hai jab uski kam se kam ek entry ho. Ye bhi bol do.)

Saare tests dobara chalao: ab 10 pass, 5 fail (Part 2 aur Part 3 wale). Zor se bolo: "Timestamp bug do symptoms de raha tha kyunki `%I` bina `%p` ke AM maanta hai: 12 baje wali line 00 ban jaati hai aur 13 ke baad wali `ValueError` deti hai, jo `except` chupa raha tha. Error rate mein `//` decimal kaat raha tha."

</details>

## Part 2: multi-line entries

::: interview
"Production mein jab koi request fail hoti hai, logger error line ke neeche stack trace likhta hai, har line tab ya space se shuru. Abhi ye saari lines malformed gini ja rahi hain aur alert bajta hai. Aisi line pichhli entry ki `detail` mein jaani chahiye, leading whitespace hata ke. Agar pichhli entry hai hi nahi, batch ki pehli line ya kisi malformed line ke baad, toh wo malformed hai."
:::

Tests: `continuation_lines_are_recognised` (abhi `NotImplementedError`), `stack_trace_attaches_to_previous_entry`, `orphan_continuation_lines_are_malformed`. `LogEntry` mein `detail` field pehle se hai (default `()`), bas kabhi bhara nahi jaata.

<details class="disclosure"><summary>Hint</summary>

Parser ko ab **state** chahiye: "abhi kaunsi entry khuli hai" aur "uski detail lines". Entry ko list mein kab daaloge? Jab agli entry line aaye, jab malformed line aaye, aur batch khatam ho. Teesra moka sabse aasaani se chhoot jaata hai. Malformed line ke baad "khuli entry" kya honi chahiye? Aur `LogEntry` frozen hai: bani hui entry mein detail jodne ka tareeka kya hai?

</details>

### Good prompts to try

```text
LogParser.parse(lines) in logs/parser.py currently parses each line on its own.
New rule: a line starting with a space or a tab continues the previous entry; add it (stripped) to that
entry's detail. If there is no previous entry (first line, or the previous line was malformed), count it
as malformed. Blank lines are still ignored. LogEntry is a frozen dataclass with detail: tuple[str, ...].
Write is_continuation and the new parse loop only. Python 3.10, standard library, no new classes.
```

```text
Here is my new parse loop. Trace it on these 5 lines and tell me the entries (with detail) and the
malformed count it returns. Do not change the code.
  "\tat orphan.Start.main(Start.java:1)"
  '2026-12-11 10:00:00.000 ERROR orders latency=40ms msg="boom"'
  "\tat ok.Frame.run(Frame.java:2)"
  "this line is garbage"
  "\tat lost.Frame.run(Frame.java:3)"
```

### Where the AI tends to be almost right

- **`line[:1] in " \t"`.** Dikhne mein smart one-liner, par `""` (empty string) har string ka substring hai: `"" in " \t"` `True` deta hai. `continuation_lines_are_recognised` "empty line: expected False but was True" pe pakadta hai. `line[0] in " \t"` empty line pe `IndexError` deta hai. Sahi aur saaf: `line.startswith((" ", "\t"))`, `startswith` tuple leta hai.
- **Aakhri entry bhool jaana.** Entry loop ke andar tab add hoti hai jab agli entry line aaye; loop ke baad "flush" na kiya toh har batch ki aakhri entry gayab. Python version mein ye bahut zor se phatta hai (11 tests fail), kyunki ek-line wale batches ki **ikloti** entry bhi aakhri hoti hai.
- **Malformed line pe `current` na badalna.** AI likhta hai `entry = self._parse_line(line); if entry: current = entry else: malformed += 1`. Ab malformed line ke baad purani entry khuli rehti hai: "lost" wali frame "boom" se judti hai, aur wahi entry agli baar dobara flush hoti hai (duplicate entries, `malformed_lines_are_counted_and_skipped` mein 2 ki jagah 6). Sahi: `current = self._parse_line(line)`, jo malformed pe khud `None` ho jaata hai.
- **Frozen entry ko mutate karna.** `entries[-1].detail.append(...)` tuple pe `AttributeError` deta hai; `entries[-1].detail += (...)` `FrozenInstanceError`. Phir AI `frozen=True` hata ke `detail: list = []` suggest karta hai, jo class banate hi `ValueError: mutable default <class 'list'> for field detail is not allowed: use default_factory` deta hai. Detail alag list mein jama karo aur entry `dataclasses.replace` se ek baar banao.

<details class="disclosure"><summary>Solution walkthrough</summary>

```python nocheck
def is_continuation(line: str) -> bool:
    """A continuation line starts with a space or a tab."""
    return line.startswith((" ", "\t"))


class LogParser:
    def parse(self, lines: Iterable[str]) -> ParseResult:
        entries: list[LogEntry] = []
        malformed = 0
        current: LogEntry | None = None  # the entry that continuation lines attach to
        detail: list[str] = []
        for line in lines:
            if not line.strip():
                continue
            if is_continuation(line):
                if current is None:
                    malformed += 1  # nothing to attach to: first line, or right after a malformed line
                else:
                    detail.append(line.strip())
                continue
            if current is not None:
                entries.append(_with_detail(current, detail))
            detail = []
            current = self._parse_line(line)
            if current is None:
                malformed += 1
        if current is not None:
            entries.append(_with_detail(current, detail))
        return ParseResult(tuple(entries), malformed)


def _with_detail(entry: LogEntry, detail: list[str]) -> LogEntry:
    return replace(entry, detail=tuple(detail)) if detail else entry
```

Teen baatein bolo. Ek: checks ka order hai blank → continuation → entry line; continuation pehle isliye, kyunki stack trace line regex pe waise bhi fail hoti aur malformed gini jaati. Do: malformed line `current` ko `None` kar deti hai, isliye uske baad ki trace lines orphan hain. Teen: `detail = []` har entry ke liye **nayi** list banata hai. Agar `detail.clear()` likho, toh ye sirf isliye safe hai kyunki `LogEntry.__post_init__` detail ko `tuple(...)` mein copy karta hai. Wo copy hata do aur list seedhi pass karo, toh `clear()` pichhli entry ki stack trace bhi mita deta hai (dono Part 2 tests "but was []" pe fail). Python mein variables references hain: ek list do jagah, ek hi object.

`dataclasses.replace` frozen dataclass ki nayi copy banata hai aur `__init__` + `__post_init__` dobara chalata hai, toh validation bhi dobara hoti hai.

Follow-up jo interviewer pooch sakta hai: "Agar stack trace do batches mein toot jaaye?" Abhi har `parse` call alag hai, toh agle batch ki pehli trace line orphan ginegi. Streaming ke liye parser ko `current` aur `detail` batches ke beech yaad rakhne padenge (ya `parse` ko generator bana do jo ek lambi stream padhta hai), aur aakhri entry tab flush hogi jab agla batch ya ek timeout aaye.

</details>

## Part 3: report har baar sort na kare

::: interview
"Ops dashboard har 5 second mein `report()` bulata hai. Lakhon lines pe ye dheema hai, kyunki har report har service ki saari latencies dobara sort karta hai. Jab data nahi badla, sort mat karo; aur jab ek service ki nayi lines aayein, sirf usi ko dobara sort karo. Numbers bilkul same rehne chahiye."
:::

`Metrics` gin raha hai kitni values sort hui. `repeated_reports_sort_each_service_once`: 3 services × 2,000 lines, 50 reports. Abhi 300,000 values sort ho rahi hain, target 6,000 ya kam. `new_lines_resort_only_their_service`: ek report ke baad payments ki 10 nayi lines, agla report abhi 6,010 values sort karta hai, target 2,010 ya kam. `report_sees_lines_added_after_a_report` abhi pass hai aur pass hi rehna chahiye: ye "cache jo kabhi refresh nahi hota" ko pakadta hai.

<details class="disclosure"><summary>Hint</summary>

Sorted tuple tab tak valid hai jab tak us service mein naya data nahi aata. Toh sawaal do hain: sorted copy kahan rakhoge, aur kis jagah use "stale" mark karoge? Wo jagah wahi honi chahiye jahan se har nayi latency andar aati hai. `store.py` mein `latencies.append` kitni jagah hai?

</details>

### Good prompts to try

```text
LogStore.sorted_latencies(service) in logs/store.py sorts the service's latencies on every call.
I want to cache the sorted tuple per service and invalidate it only when that service gets a new entry.
_ServiceLog.add(entry) is the only place latencies are added. Show the changes to _ServiceLog and
sorted_latencies only. Keep self._metrics.record_sort(n) on every real sort. Do not use functools.
```

```text
My cache is reset in _ServiceLog.add. List every code path that appends a latency
(check ReportService.ingest, LogStore.add_all and _ServiceLog) and say whether each one resets the cache.
Also: sorted_latencies writes the cache inside a method that callers think of as a read.
Which lock protects that write, and what would break if report() ran without it?
```

### Where the AI tends to be almost right

- **`@functools.lru_cache` on `sorted_latencies`.** Python mein sabse pehla suggestion yahi aata hai, aur pehle do tests pass ho jaate hain. Par `lru_cache` sirf arguments (`self`, `service`) dekhta hai, data nahi: nayi lines ke baad bhi purana tuple lautata hai. `report_sees_lines_added_after_a_report` "p50 after: expected 500 but was 300" pe fail (requests 10 dikhte hain, percentiles 5 values ke). Upar se method pe `lru_cache` `self` ko hamesha ke liye pakad ke rakhta hai, ek memory leak. Explicit cache aur explicit invalidation likho.
- **Ek global "dirty" flag**, ya `add_all` pe saari services ka cache saaf. Repeated reports ab sasti, par payments ki 10 lines teeno services ko dobara sort karwati hain: `new_lines_resort_only_their_service` 6,010 pe fail. Invalidation per service chahiye.
- **Har `add` pe `bisect.insort` ya sort karke list hamesha sorted rakhna.** Koi sort nahi gina jaata, tests pass, par `insort` har insert pe list shift karta hai (O(n)), aur 2,000 lines pe kaam report se ingest mein chala jaata hai. Chalega, par ye trade-off bolke batao; "free" nahi hai.
- **Cached `list` seedhi bahar dena.** Agar caller (ya AI ka agla change) usko `.sort()` ya `.append()` kare toh cache kharab. Isiliye tuple lautao. Aur cache ka write `report()` jaise "read" ke andar hota hai: abhi `LogStore` ka `threading.Lock` ise bachata hai. "Python mein GIL hai, lock ki zaroorat nahi" wala AI ka claim galat hai: GIL ek bytecode ko atomic rakhta hai, "check `None` → sort → assign" jaise check-then-act ko nahi.

<details class="disclosure"><summary>Solution walkthrough</summary>

```python nocheck
@dataclass
class _ServiceLog:
    requests: int = 0
    errors: int = 0
    latencies: list[int] = field(default_factory=list)  # arrival order
    sorted_cache: tuple[int, ...] | None = None  # ascending copy of latencies; None when stale

    def add(self, entry: LogEntry) -> None:
        self.requests += 1
        if entry.is_error:
            self.errors += 1
        self.latencies.append(entry.latency_ms)
        self.sorted_cache = None


# in LogStore
def sorted_latencies(self, service: str) -> tuple[int, ...]:
    with self._lock:
        log = self._log(service)
        if log.sorted_cache is None:  # sort only when new latencies arrived since the last sort
            log.sorted_cache = tuple(sorted(log.latencies))
            self._metrics.record_sort(len(log.sorted_cache))
        return log.sorted_cache
```

Ab saare 15 tests pass. Zor se bolo: "Latency sirf ek jagah se andar aati hai, `_ServiceLog.add`. Cache wahin invalidate kiya, isliye stale ho hi nahi sakta, aur sirf usi service ka jiska data badla. Pehli report har service ko ek baar sort karti hai, uske baad jab tak nayi line na aaye, zero sort. Tuple lautaya taaki koi caller cache badal na sake. Trade-off: har service ke liye latencies ki ek extra copy memory mein."

`field(default_factory=list)` pe bhi ek line bolo: `latencies: list[int] = []` dataclass mein allowed hi nahi hai (wahi "mutable default" `ValueError`), aur plain class ya function default mein ek hi list saare objects mein share ho jaati.

Agle steps jo bol sakte ho: (1) nayi lines aane pe poora re-sort na karke sirf naye k values sort karo aur purane sorted tuple ke saath `heapq.merge` karo: O(n + k log k). (2) Bade scale pe raw latencies rakhna hi band karo: fixed latency buckets (histogram) se p50/p95 approx nikalte hain, memory constant rehti hai, aur buckets machines ke beech add ho sakte hain. Ye [hld-22](#/topic/hld-22) (observability) aur [hld-d21](#/topic/hld-d21) (metrics system) ki duniya hai.

</details>

## What the interviewer grades here

| Kya dekhte hain | Strong signal | Weak signal |
|---|---|---|
| Orientation | Tests pehle chalaye, notice kiya ki exceptions `except` mein chup rahe hain | Seedha AI se "fix all tests" |
| Root cause | `%I` bina `%p` = AM default, dono symptoms usse samjhaaye | Fallback format, jo 12 baje wala bug chhod deta hai |
| AI use | Narrow prompts, har input ka alag jawab maanga, trace karwaya, `functools` mana kiya | Poori files paste, bada diff bina padhe accept |
| Verification | Har part ke baad poora `test_main.py`; boundary (12:00, aakhri entry, empty string) pe dhyaan | Sirf target test, "chal gaya toh sahi hai" |
| Python sense | `/` vs `//`, frozen dataclass + `replace`, tuple lautana, GIL ka sahi matlab | `frozen` hatana, `lru_cache` se kaam chalana |
| Communication | Har fix ka cause aur trade-off ek line mein | Chup-chaap typing |

## Quick recap

- Pehle tests chalao aur failure ka **type** padho. Yahan koi crash nahi, sab galat values hain: matlab kahin `except` exception nigal raha hai.
- `%I` = 12-hour (01–12), `%H` = 24-hour (00–23). Bina `%p` ke `strptime` chupchap AM maanta hai: 12:xx → 00:xx (silent) aur 13+ → `ValueError` → "malformed".
- Fallback format ("pehle `%I`, phir `%H`") aadha fix hai: 12 baje wali line pehle hi format se galat parse ho jaati hai.
- `//` floor division hai: `100 // 3` = 33 → "33.0%". Likho `100 * errors / requests`; rounding sirf display pe.
- Part 2: parser ko state chahiye; flush teen jagah (agli entry, malformed line, batch end); malformed ke baad `current = None`; `line.startswith((" ", "\t"))`, kyunki `"" in " \t"` `True` hai.
- Part 3: sorted tuple cache karo aur use wahin invalidate karo jahan latency aati hai, per service. `lru_cache` data badalna nahi jaanta. GIL check-then-act ko atomic nahi banata.

::: card
@q `datetime.strptime("2026-12-11 12:00:30.000", "%Y-%m-%d %I:%M:%S.%f")` kya lautata hai?
@a `2026-12-11 00:00:30`. `%I` 12-hour clock hai aur format mein `%p` nahi, toh Python bina warning ke AM maanta hai; 12 AM aadhi raat hai. Koi exception nahi, isliye ye bug malformed count mein bhi nahi dikhta.
:::

::: card
@q Java ke `hh` bug aur Python ke `%I` bug mein kya farq hai?
@a Java mein `hh` ke saath LocalDateTime banane ke liye kisi ko AM ka default (`parseDefaulting`) khud likhna padta hai. Python ka `strptime` AM ka default chupchap khud deta hai, isliye Python mein ye bug aur aasaani se ship hota hai. Fix dono jagah 24-hour directive (`HH` / `%H`).
:::

::: card
@q `errors * 100 // requests` 1 error aur 3 requests pe kya deta hai, aur `:.1f` ke baad kya dikhta hai?
@a `33` (int, floor division), jo `33.0%` dikhta hai. Decimal format se pehle hi kho gaya. Fix: `100 * errors / requests`, Python 3 mein `/` hamesha true division hai.
:::

::: card
@q `line[:1] in " \t"` continuation check ke liye kyun galat hai?
@a Empty string pe `line[:1]` = `""`, aur `""` har string mein "contained" hai, toh `True` aata hai. `line.startswith((" ", "\t"))` likho: empty pe `False`, aur `startswith` tuple of prefixes leta hai.
:::

::: card
@q Frozen dataclass `LogEntry` mein detail kaise jodoge?
@a Alag list mein lines jama karo, phir `dataclasses.replace(entry, detail=tuple(detail))` se nayi entry banao. `replace` `__init__` aur `__post_init__` dobara chalata hai. `frozen` hatana ya tuple pe `append` dono galat raste hain.
:::

::: card
@q Dataclass mein `detail: list = []` likha toh kya hota hai?
@a Class banate hi `ValueError: mutable default ... is not allowed: use default_factory`. Dataclass ye isliye rokta hai kyunki ek hi list saare objects mein share ho jaati. List chahiye toh `field(default_factory=list)`, immutable chahiye toh `tuple` aur default `()`.
:::

::: card
@q Part 3 mein `@functools.lru_cache` kyun galat cache hai?
@a Wo sirf arguments (`self`, `service`) pe key karta hai, data pe nahi, toh nayi lines ke baad bhi purana sorted tuple lautata hai (stale p50/p95). Method pe lagao toh `self` ko hamesha ke liye pakad ke rakhta hai. Explicit `sorted_cache` jo `_ServiceLog.add` mein `None` ho.
:::

::: card
@q "Python mein GIL hai, toh `sorted_latencies` mein lock nahi chahiye." Sahi?
@a Nahi. GIL ek bytecode instruction ko atomic rakhta hai, "cache `None` hai? → sort → assign" jaisa check-then-act nahi. Do threads dono sort kar sakte hain, ya ek `add` beech mein aake invalidation kho sakta hai. Lock rakho.
:::

::: quiz
@q Starter ka format `"%Y-%m-%d %I:%M:%S.%f"` hai. `12:45:10.500` wali line ka kya hota hai?
@options
- `ValueError`, line malformed gini jaati hai
- `12:45:10.500` sahi parse hota hai
- `00:45:10.500` ban jaata hai, bina kisi error ke
- `KeyError`, kyunki `%p` missing hai
@answer 3
@explain `%I` mein 12 ka matlab "12 baje", aur bina `%p` ke Python AM maanta hai: 12 AM = 00. Exception nahi aata, isliye ye bug malformed count mein nahi dikhta, sirf time-range search mein.
:::

::: quiz
@q AI ne fix diya: "pehle `%I` se parse karo, `ValueError` aaye toh `%H` se". Ab kya hota hai?
@options
- 14:05 aur 23:59 theek ho jaate hain, par 12 baje wali lines abhi bhi 00 pe parse hoti hain, lunch test fail
- Saare Part 1 tests pass
- Har line malformed ho jaati hai
- 09:15 wali line ab 21:15 ban jaati hai
@answer 1
@explain 12:00:30 `%I` se hi bina error ke (galat) parse ho jaata hai, toh fallback kabhi chalta nahi. Fallback sirf un inputs ko bachata hai jo phat jaate hain, chupchap galat wale ko nahi.
:::

::: quiz
@q Kaun sa expression 1 error, 3 requests (dono `int`) pe `33.3%` dikhata hai jab `f"{rate:.1f}%"` se format ho?
@options
- `errors * 100 // requests`
- `round(errors / requests, 1) * 100`
- `errors // requests * 100`
- `100 * errors / requests`
@answer 4
@explain `100 * errors / requests` true division hai: 33.33..., jo `.1f` pe 33.3 dikhta hai. Floor division wale 33 aur 0 dete hain, aur pehle round karne se 0.3 * 100 = 30.0 aata hai.
:::

::: quiz
@q `is_continuation` ko `return line[:1] in " \t"` likha. Kaun sa test fail hoga?
@options
- `stack_trace_attaches_to_previous_entry`, kyunki tab wali lines pehchaani nahi jaati
- `orphan_continuation_lines_are_malformed`
- `continuation_lines_are_recognised`, empty string pe `True` aata hai
- Koi nahi, ye sahi hai
@answer 3
@explain `""[:1]` = `""`, aur empty string har string mein contained maani jaati hai. `parse` ke andar blank lines pehle hi skip hoti hain, isliye sirf direct test pakadta hai: "empty line: expected False but was True".
:::

::: quiz
@q Part 3 mein AI ne `sorted_latencies` pe `@functools.lru_cache(maxsize=None)` laga diya. Kya hoga?
@options
- Koi test fail nahi, ye sahi solution hai
- `report_sees_lines_added_after_a_report` fail: nayi lines ke baad bhi purane percentiles
- `repeated_reports_sort_each_service_once` fail: cache hit nahi hota
- `TypeError`, kyunki `self` hashable nahi
@answer 2
@explain `lru_cache` arguments pe key karta hai aur data badalne ko nahi dekhta. Requests 10 dikhte hain par p50 purane 5 values se aata hai (300, 500 nahi). Normal objects default se hashable hote hain, isliye `TypeError` nahi aata.
:::

::: quiz
@q Part 2 ke loop mein `detail = []` ki jagah `detail.clear()` likha. Ye kab safe hai?
@options
- Jab `LogEntry` apni detail ki alag copy (`tuple(...)`) rakhta ho, jaisa `__post_init__` karta hai
- Hamesha, kyunki `clear()` nayi list banata hai
- Kabhi nahi, `clear()` frozen dataclass pe `FrozenInstanceError` deta hai
- Sirf jab `ReportService` ka lock pakda ho
@answer 1
@explain `clear()` usi list object ko khaali karta hai. Agar entry ne wahi list rakhi hoti, toh pichhli entry ki stack trace bhi mit jaati. `__post_init__` ka `tuple(self.detail)` copy hi ise safe banata hai.
:::
