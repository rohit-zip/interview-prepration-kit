# Reading unfamiliar code fast

AI-assisted aur code-comprehension rounds mein sabse pehla kaam code likhna nahi hota. Pehla kaam hota hai **kisi aur ka code padhna**: ek multi-file repo jo tumne pehle kabhi nahi dekha, 5–10 files, kuch packages, kuch tests, aur ek task ("ye test fail ho raha hai, theek karo", "ek naya feature jodo", "ye path slow hai"). Jo candidate pehle 10 minute mein repo ka naksha bana leta hai, wo baaki 50 minute mein AI ko sahi sawaal poochhta hai aur uska galat jawab pakad leta hai. Jo seedha AI se "fix the bug" bolta hai, wo aksar ek "almost right" patch le leta hai jo galat file mein galat cheez badal deta hai.

Ye chapter ek **repeatable method** deta hai: kisi bhi unfamiliar Java repo mein pehle 10 minute kya karna hai, kaunse grep aur IntelliJ shortcuts time bachate hain, mental model kaise banao aur bolo, invariants aur patterns kaise jaldi pehchaano, Java ke records/streams/Optional/generics ko tez kaise padho, aur AI ko reading ke liye kab aur kaise use karo. End mein ek worked example (ek chhota "order discount" codebase) aur ek practice exercise hai.

Rounds ka format aur grading [ai-01](#/topic/ai-01) mein hai, AI assistant ke saath kaam karne ka tareeka [ai-03](#/topic/ai-03) mein, aur debugging method [ai-04](#/topic/ai-04) mein. Code review round ([mc-04](#/topic/mc-04)) mein bhi kisi aur ka code padhna hota hai, par wahan focus bugs aur smells dhoondhna hai; yahan focus hai **jaldi samajhna**, taaki tum sahi jagah pe sahi change kar sako.

## Ye skill round kyun decide karti hai

Reports ke mutabik, late 2025 se Meta ek AI-enabled coding round chala raha hai: lagbhag 60 minute, ek multi-file repo, ek multi-part task, aur editor ke andar ek AI assistant. Google ke baare mein report hua hai ki wo ek code-comprehension round pilot kar raha hai jisme AI assistant available hota hai (unfamiliar codebase mein bug dhoondo, feature jodo, optimize karo). Candidates ye bhi report karte hain ki Amazon ke SDE II online assessment mein ek AI-assisted repo/debug type task aata hai. Format tezi se badal rahe hain, isliye apne recruiter se current format zaroor confirm karo.

In sab rounds mein ek cheez common hai: **AI tumhare liye code likh sakta hai, par code samajhna tumhe hi padega.** Reported grading signals mein ye sab aata hai:

| Signal | Achha dikhta hai | Bura dikhta hai |
|---|---|---|
| Prompt se pehle padhna | Pehle 5–10 minute repo samjha, tests chalaye, phir AI ko narrow sawaal | Minute 1 pe poora task AI ko paste kar diya |
| Sahi jagah pe change | Bug ka root cause wahi file/method jahan invariant toot raha hai | Symptom ke paas ek `if` jod diya |
| AI output verify karna | "Ye suggestion `status` field ko ek aur jagah se bhi likh raha hai, wo galat hai" | AI ka patch bina padhe accept |
| Tests chalana | Har change ke baad tests, failing test ko samajh ke | Sirf "compile ho gaya" pe ruk gaye |
| Bolte hue sochna | "Ye 3-layer service hai, discount logic yahan hai, main yahan se trace karta hoon" | Lambi khamoshi, phir achanak ek bada diff |

::: interview
Interviewer ke liye sabse strong early signal ye hota hai ki tum 5–8 minute ke andar repo ko apne words mein summarise kar do: "Ye ek order pricing service hai, entry point `CheckoutService.checkout` hai, discount rules strategy pattern mein hain, aur 30% cap ek hi jagah enforce hota hai. Failing test cap wale case ka hai, toh main `DiscountService` se shuru karunga." Is ek paragraph se pata chal jaata hai ki tum andhere mein nahi chal rahe.
:::

## Pehle 10 minute ka method

Har unfamiliar repo pe yahi sequence chalao. Har step ka ek chhota output hai jo tum likhte ho (ek scratch file ya comment mein) aur bolte ho.

| Minute | Step | Output |
|---|---|---|
| 0–1 | README aur task padho | Task ek line mein: "Part 1: failing tests pass karo" |
| 1–3 | Build karo, tests chalao | Kaunse tests fail, kis message ke saath |
| 3–4 | Entry points dhoondo | `main`, controllers, public API ki list |
| 4–5 | Packages skim karo, layers ka naam do | "api → service → domain → store" |
| 5–7 | Types/interfaces padho, implementation baad mein | Core nouns aur unke contracts |
| 7–9 | Ek request end to end trace karo | Data kaise flow karta hai, kahan badalta hai |
| 9–10 | 5-line map likho aur bolo | Mental model, open questions |

```mermaid
flowchart LR
    A["Task + README"] --> B["Build and run tests"]
    B --> C["Entry points"]
    C --> D["Packages and layers"]
    D --> E["Types first"]
    E --> F["Trace one request"]
    F --> G["5-line map, say it aloud"]
```

10 minute bahut lagte hain jab clock chal rahi ho. Par ye 10 minute baaki 50 ko sasta bana dete hain: har AI prompt narrow hota hai, har change sahi file mein jaata hai, aur tum AI ke galat jawab ko pehchaan paate ho kyunki tumhe pata hai sahi kya dikhna chahiye.

### Step 1: README aur task pehle

Code kholne se pehle task statement aur README padho. Do cheezein dhoondho:

- **Kaam kya hai, kitne parts hain.** "Part 1: make the failing tests pass. Part 2: add X. Part 3: make Y faster." Parts ka order aksar dependency batata hai: Part 2 ka feature Part 1 ke fix ke upar banta hai.
- **Kaise run hota hai.** Build command, test command, koi special flag. Plain-JDK repo mein ye aksar `javac` + `java TestMain` jaisa kuch hota hai. Practice repos ([ai-p01](#/topic/ai-p01) se) isi shape ke hain.

README nahi hai? Toh directory listing hi tumhara README hai. Top-level folders, file names aur test folder ka naam padh ke 30 second mein andaaza lagao.

::: tip
Task ki ek line apne words mein likh lo aur interviewer ko bolo: "Toh Part 1 mein mujhe `DiscountServiceTest` ke 2 failing tests pass karne hain bina baaki tests tode, sahi?" Galat samjha hua task sabse mehenga bug hai.
:::

### Step 2: Build karo, tests chalao

Padhne se pehle chalao. Ye ulta lagta hai, par failing test tumhe **seedha batata hai kahan dekhna hai**:

- Test ka naam = intended behaviour ("capsDiscountAtThirtyPercent").
- Assertion message = expected vs actual ("expected 60.00 but was 100.00").
- Stack trace ka pehla frame jo repo ke apne package mein hai = shuruaat ki jagah.

Agar build hi fail ho raha hai, wo bhi information hai: compile error kis file mein hai? Kabhi kabhi starter repo jaan-boojh ke adhoora hota hai (ek method `throw new UnsupportedOperationException("TODO")` hai), aur wahi Part 2 ka kaam hai.

```bash
# plain-JDK repo with a hand-rolled test runner
javac -d out $(find src test -name "*.java")
java -cp out TestMain
```

Output ko note karo: kitne tests, kitne fail, har fail ka ek-line reason. Ye list tumhara to-do bhi hai aur baad mein regression check bhi.

### Step 3: Entry points dhoondo

Entry point = jahan se control repo mein aata hai. Inhe dhoondho, kyunki trace yahin se shuru hoga:

| Kya | Kaise pehchaano |
|---|---|
| CLI / demo | `public static void main(String[] args)` |
| HTTP | `@RestController`, `@GetMapping`, ya plain `HttpHandler` / router class |
| Messaging / jobs | `@KafkaListener`, `@Scheduled`, `Runnable` jo executor ko diya gaya |
| Library | `public` classes aur methods jo package ke bahar use hote hain; aksar ek facade (`Cache`, `RateLimiter`, `SearchIndex`) |
| Tests | `TestMain` ya test classes: ye bhi entry points hain, aur sabse useful wale |

Library-style repo (LRU cache, search index) mein `main` nahi hota; wahan **public API hi entry point hai**. Us class ke public methods ki list bana lo: wahi poore repo ka contract hai.

### Step 4: Packages skim karo, layers ka naam do

Folder structure padho jaise kisi building ka floor plan. Har package ko ek role do:

```text
com.example.orders
  api/        -> HTTP or CLI layer: parses input, calls services
  service/    -> orchestration: loads things, applies rules, saves
  domain/     -> records, enums, value objects, rules (no I/O)
  store/      -> repositories: in-memory maps or DB access
  util/       -> helpers (often where hidden business logic sneaks in)
```

Ab ek sentence bolo: "Ye ek 3-layer service hai: api → service → store, aur domain types sab share karte hain." Agar layers saaf nahi dikh rahi (sab ek package mein), toh class names se andaaza lagao: `*Controller`, `*Service`, `*Repository`/`*Store`, `*Rule`/`*Policy`/`*Strategy`, `*Factory`, `*Listener`.

::: warn
`util` / `helper` / `common` packages ko ignore mat karo. Business logic wahan chhupna pasand karti hai: ek `DateUtils.addBusinessDays` ya `PriceUtils.round` jo poore repo ka behaviour decide karta hai. Bug aksar wahin milta hai.
:::

### Step 5: Types aur interfaces pehle, implementation baad mein

Implementation padhne se pehle **nouns aur contracts** padho:

- **Records, enums, value objects**: domain ke nouns. `record Order(String id, List<OrderLine> lines)` padh ke tumhe data ka shape mil jaata hai.
- **Interfaces**: contracts. `interface DiscountRule { long discountPaise(Order o, Customer c); }` batata hai ki "rule" ka matlab kya hai, bina ye jaane ki kitne rules hain.
- **Constructors**: dependencies. `CheckoutService(OrderRepo, CustomerRepo, DiscountService)` se pata chalta hai ki ye class kis kis pe depend karti hai. Ye ek mini dependency graph hai.
- **Method signatures**: return types bahut kuch bolte hain. `Optional<Order> find(...)` = "nahi mila" normal case hai. `Order get(...)` jo throw karta hai = "nahi mila" ek error hai.

Har method body padhne ki zaroorat nahi. Signature + naam + ek line ka comment aksar kaafi hai, jab tak trace tumhe us method ke andar na le jaaye.

### Step 6: Ek request end to end trace karo

Ab ek concrete input lo (best: failing test ka input) aur uska raasta follow karo, entry point se output tak. Har hop pe teen sawaal:

1. **Data ka shape kya hai** yahan? (raw string, parsed record, entity)
2. **Kya badla?** (validate hua, enrich hua, save hua, ek field likha gaya)
3. **Kaun decide karta hai?** (yahan koi rule, branch ya config hai?)

Trace ko ek chhoti list mein likho:

```text
TestMain.capsDiscount
  -> CheckoutService.checkout("O3")       loads Order + Customer (Optional.orElseThrow)
  -> DiscountService.price(order, cust)   asks every rule, keeps the max
     -> FirstOrderRule: 100.00
     -> BulkRule: 0, LoyaltyRule: 0
  -> cap = 30% of 200.00 = 60.00          min(100.00, 60.00)
  -> new Receipt(..., discount = 60.00)
```

Sirf **ek** request trace karo, poora repo nahi. Ek accha trace 80% architecture dikha deta hai. Baaki paths baad mein, jab task unhe chhoye.

### Step 7: 5-line map likho aur bolo

Ab sab kuch 5 lines mein compress karo. Ye map tumhari scratch file ke top pe rahega aur har AI prompt ka context bhi banega:

```text
1. What:   prices an order -> Receipt (subtotal, best discount, cap)
2. Entry:  CheckoutService.checkout(orderId); TestMain calls it
3. Layers: CheckoutService -> DiscountService -> DiscountRule impls; InMemoryRepo = storage
4. Rules:  qty > 0 (OrderLine ctor); discount <= 30% of subtotal (DiscountService only)
5. Open:   rules don't stack, intended? who updates pastOrders?
```

Aur bolo, ek paragraph mein. Template:

> "Ye ek **[kya karta hai]** hai. Entry point **[class.method]** hai. Flow **[A → B → C]** hai. Main logic **[class]** mein hai, aur **[invariant]** **[jagah]** pe enforce hota hai. Failing test **[kya]** check karta hai, toh main **[yahan]** se shuru karunga. Ek sawaal: **[open question]**."

## Tests as documentation

Tests ek repo ka sabse honest documentation hain, kyunki wo **chal ke dikhate hain** ki author kya chahta tha. README purana ho sakta hai, comments jhooth bol sakte hain, par ek passing test aaj ka behaviour batata hai.

Ek test ko aise padho:

| Test ka hissa | Kya batata hai |
|---|---|
| Naam | Intended behaviour, ek sentence mein (`expiredHoldCannotBeConfirmed`) |
| Setup (given) | Objects kaise banaye jaate hain, kaunsi dependencies chahiye, fake clock kaise inject hota hai |
| Action (when) | Public API ka asli use, kis order mein calls |
| Assertion (then) | Exact expected output, boundary values, kaunsa exception |

```java nocheck
// A test from a hand-rolled runner: read it as a spec, not as code.
static void expiredHoldCannotBeConfirmed() {
    MutableClock clock = new MutableClock(1_000);
    ReservationService svc = new ReservationService(new Inventory(Map.of("PEN", 5)), new MapHoldStore(), clock);
    Hold h = svc.hold("PEN", 2, 500).orElseThrow();   // expires at 1500
    clock.set(1_500);                                  // exactly at expiry
    expectThrows(IllegalStateException.class, () -> svc.confirm(h.id()));
}
```

Is ek test se tumne seekha: (1) `ReservationService` ke 3 dependencies hain, (2) time ek injected clock se aata hai, (3) TTL millis mein hai, (4) **expiry ka exact moment already expired maana jaata hai** (`>=`, `>` nahi). Chauthi baat code mein dhoondhne mein 5 minute lagte; test ne 10 second mein bata di.

Tips:

- **Failing test pehle padho, poori test file nahi.** Failing test tumhara spec hai.
- **Passing tests ko guard rails samjho.** Fix ke baad ye bhi pass hone chahiye. Kaunsa test kis behaviour ko lock karta hai, ye jaanna tumhe galat fix se bachata hai.
- **Test helpers padho** (`newOrder(...)`, `fixedClock()`): ye batate hain ki objects "normally" kaise bante hain.
- **Missing test bhi signal hai.** Kisi branch ka test nahi hai? Wahi jagah jahan bug ya Part 2 ka feature baitha ho sakta hai.

## Grep strategies

IDE na ho (browser editor, CoderPad-style) ya ho bhi, text search tumhara sabse fast tool hai. Kuch patterns jo baar baar kaam aate hain:

| Sawaal | Search | Note |
|---|---|---|
| Ye method kahan use hota hai? | `grep -rnw "price" src` | `-w` = whole word, `priceOf` match nahi hoga |
| Ye field kahan **likha** jaata hai? | `grep -rnE "status\s*=[^=]\|setStatus\(\|withStatus\(" src` | Reads ignore karo, writes dhoondho; records ke liye `new Hold(` bhi |
| Ye error message kahan se aaya? | `grep -rn "hold not active" src` | Test output ka exact text copy karo, quotes ke andar ka hissa |
| Is interface ke implementations? | `grep -rn "implements DiscountRule" src` | Lambdas miss honge, toh `DiscountRule` ke usages bhi dekho |
| Is class ka object kaun banata hai? | `grep -rn "new DiscountService(" src test` | Wiring (composition root) dikhegi |
| Entry points? | `grep -rnE "static void main\|@RestController\|@Scheduled" .` | |
| Ye class kaunse tests mein hai? | `grep -rln "DiscountService" test` | `-l` = sirf file names |
| Author ke notes? | `grep -rnE "TODO\|FIXME\|HACK\|XXX" src` | Planted bugs ke paas kabhi kabhi hint hota hai |

`git grep -n` (repo ke tracked files mein, tez) aur `rg` (ripgrep, aur bhi tez, `.gitignore` respect karta hai) same kaam karte hain. Interview machine pe jo ho, wahi use karo.

::: tip
**Error message search sabse underrated trick hai.** Test output mein "unknown customer C7" dikha? `grep -rn "unknown customer"` seedha us `throw` pe le jaayega jahan se ye aaya. Ab wahan se upar ki taraf (callers) chalo. Stack trace na ho tab bhi ye kaam karta hai.
:::

::: warn
"Field kahan likha jaata hai" wala sawaal bugs ka sabse bada source hai. Agar ek field 3 jagah se likha jaata hai aur sirf ek jagah validation hai, toh invariant baaki 2 jagah se toot sakta hai. Har write location ki list banao.
:::

## IntelliJ se padhna

Apne IDE mein ho toh grep se bhi tez tools hain, kyunki IDE code ko **samajhta** hai (types, overloads, inheritance), sirf text nahi. Ye default keymap ke shortcuts hain (macOS pe "macOS" keymap); Help → Keyboard Shortcuts PDF ya Settings → Keymap mein apne version ke confirm kar lo.

| Action | macOS | Windows / Linux | Kab use karo |
|---|---|---|---|
| Search Everywhere | Shift Shift | Shift Shift | Kuch bhi naam se dhoondo |
| Go to Class | Cmd+O | Ctrl+N | Class ka naam pata hai |
| Go to File | Cmd+Shift+O | Ctrl+Shift+N | README, config, test file |
| Go to Symbol | Cmd+Option+O | Ctrl+Alt+Shift+N | Method ya field naam se |
| Find in Files | Cmd+Shift+F | Ctrl+Shift+F | Error message, string literal |
| Go to Declaration | Cmd+B (ya Cmd+Click) | Ctrl+B (ya Ctrl+Click) | Ye method/type kahan define hai |
| Go to Implementation(s) | Cmd+Option+B | Ctrl+Alt+B | Interface method ke asli implementations |
| Go to Super Method | Cmd+U | Ctrl+U | Override kis method ko kar raha hai |
| Find Usages | Option+F7 | Alt+F7 | Saare callers; field ke liye "Value read" / "Value write" alag dikhte hain |
| Show Usages popup | Cmd+Option+F7 | Ctrl+Alt+F7 | Jaldi wali list, panel khole bina |
| Highlight usages in file | Cmd+Shift+F7 | Ctrl+Shift+F7 | Is file mein variable kahan kahan |
| Call Hierarchy | Ctrl+Option+H | Ctrl+Alt+H | Kaun call karta hai, uske callers kaun (tree) |
| Type Hierarchy | Ctrl+H | Ctrl+H | Interface ke saare implementors, class ke parents |
| File Structure popup | Cmd+F12 | Ctrl+F12 | Lambi file ke methods/fields ki list |
| Structure tool window | Cmd+7 | Alt+7 | File ka outline side mein khula rakho |
| Quick Definition | Option+Space | Ctrl+Shift+I | Jump kiye bina body dekho |
| Quick Documentation | F1 (ya Ctrl+J) | Ctrl+Q | Javadoc, type, parameter info |
| Back / Forward | Cmd+[ / Cmd+] | Ctrl+Alt+Left / Ctrl+Alt+Right | Trace mein jahan se aaye wahan wapas |
| Recent Files | Cmd+E | Ctrl+E | Trace ke files ke beech switch |
| Run test / main at caret | Ctrl+Shift+R | Ctrl+Shift+F10 | Sirf ek test chalao |
| Rerun last | Cmd+R | Ctrl+F5 | Fix ke baad turant |
| Debug last configuration | Ctrl+D | Shift+F9 | Wahi test debugger mein |
| Toggle Breakpoint | Cmd+F8 | Ctrl+F8 | Line pe breakpoint |
| Step Over / Step Into | F8 / F7 | F8 / F7 | Line by line chalna |
| Resume | Cmd+Option+R | F9 | Agle breakpoint tak |
| Evaluate Expression | Option+F8 | Alt+F8 | Paused state mein koi bhi expression chalao |

Kuch combos jo reading ko bahut tez karte hain:

- **Trace karne ka loop**: Cmd+B / Ctrl+B se andar jao, padho, Cmd+[ / Ctrl+Alt+Left se wapas. Mouse se files kholne se 3 guna tez.
- **Interface pe atak gaye?** `discounts.price(...)` pe Cmd+B tumhe interface pe le jaata hai. Cmd+Option+B / Ctrl+Alt+B se asli implementation pe jao. Type Hierarchy (Ctrl+H) se saare rules ek saath dikh jaate hain.
- **Field ke writes**: field pe Find Usages, phir result panel mein "Value write" group kholo. Yahi grep wala "kahan likha jaata hai" sawaal hai, par bina false matches ke. Analyze → Data Flow to Here (default shortcut nahi hai) ye bhi dikhata hai ki ek value kahan kahan se aa sakti hai.
- **Debugger as reader**: failing test pe ek breakpoint lagao, Debug se chalao, aur Variables panel mein actual objects dekho. 5 minute ke code-padhne ko 30 second mein replace kar deta hai, khaaskar streams aur deep call chains mein. Evaluate Expression se `order.subtotalPaise()` jaisa kuch bhi paused state mein chala sakte ho.

::: note
Interview environment hamesha IntelliJ nahi hota. Browser-based editor mein ye shortcuts nahi milenge; wahan grep wala section kaam aayega. Agar apna IDE allowed hai (practice repos zip download karke IntelliJ mein kholne ke liye hi bane hain), toh pehle se in shortcuts ki muscle memory bana lo. Round ke beech shortcut yaad karna time waste hai.
:::

## Mental model banana aur bolna

Mental model = repo ka ek chhota version jo tumhare dimaag mein chal sake. Usme sirf ye hona chahiye:

- **Kya karta hai** (ek line)
- **Kahan se shuru hota hai** (entry points)
- **Kaun kisko call karta hai** (layers, dependencies ki direction)
- **Kahan state rehti hai** (repos, maps, caches) aur **kaun use badalta hai**
- **Kya hamesha sach hona chahiye** (invariants) aur **kahan check hota hai**

Isko bolna kyun zaroori hai? Teen wajah:

1. Interviewer ko pata chalta hai tum kahan ho. Agar tumhara model galat hai, wo jaldi correct kar sakta hai ("actually, discounts stack karte hain"), jo 15 minute bacha deta hai.
2. Bolte hue gaps dikhte hain. "Aur `pastOrders` ko... hmm, kaun update karta hai?" Yahi sawaal bug tak le jaata hai.
3. Wahi paragraph tumhare AI prompts ka context ban jaata hai ([ai-03](#/topic/ai-03)).

::: interview
Ek strong opening kuch aisi sunai deti hai: "Main 2 minute mein jo samjha wo bolta hoon, galat ho toh rok dena. Ye ek 3-layer service hai: `OrderController` request parse karta hai, `CheckoutService` order aur customer load karke `DiscountService` ko deta hai, aur discount rules ek `List<DiscountRule>` hain, strategy pattern. Storage in-memory `ConcurrentHashMap` hai. Do tests fail ho rahe hain, dono cap ke around, toh main `DiscountService.price` se shuru karunga."
:::

Model ko pakka mat maano. Har naya fact (ek test, ek grep result) usse confirm ya correct karta hai. Jab kuch "fit nahi ho raha", wahi sabse interesting jagah hai: ya toh tumhara model galat hai, ya code mein bug hai. Dono case mein wahan dhyaan do.

## Invariants: kya hamesha sach rehna chahiye, aur kaun enforce karta hai

Invariant = ek rule jo system ki har valid state mein sach ho. "Stock kabhi negative nahi", "discount subtotal ke 30% se zyada nahi", "ek hold sirf HELD state se CONFIRMED ban sakta hai", "order ki lines checkout ke baad nahi badalti". Unfamiliar code mein bugs ka bada hissa **invariants ke tootne** se aata hai, isliye inhe jaldi pehchaano.

### Kahan dhoondho

| Jagah | Kaise dikhta hai |
|---|---|
| Constructor / compact record constructor | `if (qty <= 0) throw new IllegalArgumentException(...)`, `Objects.requireNonNull(...)` |
| Factory method + private constructor | `static Money of(String amount)` jo validate karta hai; `new` bahar se possible hi nahi |
| Immutability | `final` fields, `record`, `List.copyOf(...)`: "ye baad mein nahi badlega" |
| State transition methods | `if (status != HELD) throw new IllegalStateException(...)` |
| Ek central service method | `Math.min(best, cap)`: rule sirf yahan lagta hai |
| Locks | `synchronized` / lock ke andar check + update: "check aur act ke beech koi nahi ghusega" |
| Tests | Assertion jo boundary check karti hai |

### Teen sawaal har invariant pe

1. **Kahan enforce hota hai?** Ek jagah ya kayi jagah?
2. **Kya koi raasta use bypass kar sakta hai?** Public setter, mutable list return karna, ek doosra method jo same field likhta hai, ya caller jo rule ko seedha call kare (service ko skip karke).
3. **Concurrent access mein bhi sach hai?** Check aur update ek atomic step mein hain ya beech mein gap hai?

::: tip
Agar ek invariant **sirf ek jagah** enforce hota hai aur us field ke saare writes usi jagah se guzarte hain, design achha hai: naya code (ek naya rule, ek naya feature) usse tod nahi sakta. Agar writes kayi jagah se hain, toh tumhara naya code bhi ek naya "bypass" ban sakta hai. Part 2 (feature jodna) mein ye sabse common galti hai, aur AI-generated code isme khaaskar fisalta hai.
:::

## Patterns jaldi pehchaano

Pattern pehchaan liya toh poora section padhne ki zaroorat nahi: tumhe pata hai pieces kaise judte hain aur naya kaam kahan jaayega. Details LLD track mein hain ([lld-05](#/topic/lld-05) se [lld-11](#/topic/lld-11)); yahan sirf "code mein kaise dikhta hai" wala shortcut:

| Pattern | Code mein signal | Reading shortcut |
|---|---|---|
| Repository | `*Repository`/`*Store`/`*Dao`, methods `find`/`save`/`findBy...`, andar `Map` ya DB | Storage ka boundary. Business logic yahan nahi honi chahiye; ho toh note karo |
| Strategy | Ek interface + kayi chhoti implementations, `List<Rule>` ya `Map<Type, Handler>` jo loop mein call hota hai | Naya behaviour = nayi class. Selection logic (max? first? sab?) dhoondo, wahi asli decision hai |
| Observer / listener | `addListener`, `subscribe`, `List<Listener>`, `onX(...)`, events | Side effects yahan chhupte hain. "Save ke baad kya kya hota hai?" ka jawab listeners ki list |
| Builder | `X.builder().a(..).b(..).build()`, inner static `Builder` | Validation aksar `build()` mein hoti hai: invariant wahan dhoondo |
| Factory | `static of(...)`, `create(...)`, `XFactory`, `switch` on type jo `new` karta hai | Naya type = factory mein ek case. Private constructor = factory hi ek raasta |
| Decorator | Class jo same interface implement kare aur constructor mein wahi interface le | Wrapping order matter karta hai (logging(caching(store))) |
| Template method | Abstract class, ek `final` method jo abstract steps call kare | Flow parent mein, variation child mein |
| State | `enum Status` + transitions, ya har state ek class | Allowed transitions ki table banao, illegal wala bug dhoondo |

Pattern names zor se bolo: "Ye rules strategy pattern mein hain, selection `DiscountService` karta hai." Interviewer ko pata chal jaata hai ki tumne structure pakda, aur AI ko prompt dete waqt bhi ye vocabulary kaam aati hai ("add a new DiscountRule implementation, don't change DiscountService").

## Java code tez padhna

Modern Java dense hota hai. Ek line ka stream 15 line ke loop jitna kaam karta hai. Kuch reading rules:

### Records

`record Order(String id, List<OrderLine> lines) { ... }` padh ke turant ye samjho:

- Fields `private final`, accessors `id()` aur `lines()` (getter `getId()` nahi), `equals`/`hashCode`/`toString` auto-generated, **value equality**.
- **Compact constructor** (`Order { ... }`) = validation aur normalisation ki jagah. Invariants yahin dhoondho. `lines = List.copyOf(lines)` = defensive copy, list baad mein nahi badlegi.
- "Badalna" = naya record banana (`withStatus(...)`). Toh agar koi `hold.withStatus(EXPIRED)` karke **save karna bhool gaya**, kuch nahi badla. Ye ek common bug hai.

Details: [java-13](#/topic/java-13).

### Streams

Pipeline ko ek English sentence ki tarah padho: **source → har intermediate op ek phrase → terminal op = kya milta hai.**

```text
tickets.stream()                      "for each ticket"
  .filter(t -> t.status() == OPEN)    "that is open"
  .filter(t -> t.ageHours() > 24)     "and older than a day"
  .collect(groupingBy(Ticket::team,   "group by team"
           TreeMap::new, counting())) "in team order, and count"
```

Dhyaan dene wali jagahein:

- **Terminal op return type** pe nazar rakho: `toList()` (unmodifiable), `collect(toList())`, `count()`, `findFirst()` (Optional), `anyMatch` (boolean).
- `Collectors.toMap(k, v)` **duplicate key pe throw** karta hai (`IllegalStateException`). Merge function ho toh uska matlab padho: `(a, b) -> a` = pehla jeetega.
- `groupingBy(f)` default mein `HashMap` deta hai: order guaranteed nahi. Printed output mein order chahiye toh `TreeMap::new` ya sort.
- `sorted(...).reversed()` jaisa chain dhyaan se: `.reversed()` poore comparator pe lagta hai.
- Streams **lazy** hain: terminal op ke bina kuch nahi chalta. `peek` ya `map` ke andar side effects ek smell hai.

### Optional

- `find(...)` `Optional` return kare = "nahi mila" normal case hai. Dekho caller kya karta hai: `orElseThrow` (error), `orElse(default)`, `map(...)` (transform), `isPresent()` + `get()` (purana style, smell).
- `orElse(x)` mein `x` **hamesha evaluate hota hai**, value present ho tab bhi. `orElseGet(() -> x)` sirf zaroorat pe. Agar `x` ek expensive call ya side effect hai (DB call, counter++), ye farak bug ban sakta hai.
- `Optional<Optional<T>>` ya `map` jahan `flatMap` chahiye: type padho, compiler ka error bhi yahi bolega.

Details: [java-12](#/topic/java-12).

Ye demo upar ki teen baatein chala ke dikhata hai:

```java run
import java.util.*;
import java.util.stream.*;

public class Main {
    record Ticket(String id, String team, String status, int ageHours) {}

    static int lookups = 0;

    static String expensiveDefault() {
        lookups++;
        return "default-team";
    }

    public static void main(String[] args) {
        List<Ticket> tickets = List.of(
                new Ticket("T-1", "payments", "OPEN", 30),
                new Ticket("T-2", "search", "OPEN", 5),
                new Ticket("T-3", "payments", "CLOSED", 50),
                new Ticket("T-4", "payments", "OPEN", 26),
                new Ticket("T-5", "search", "OPEN", 40));

        // Read it as a sentence: "for open tickets older than a day,
        // group by team (sorted), and count them".
        Map<String, Long> staleOpenByTeam = tickets.stream()
                .filter(t -> t.status().equals("OPEN"))
                .filter(t -> t.ageHours() > 24)
                .collect(Collectors.groupingBy(Ticket::team, TreeMap::new, Collectors.counting()));
        System.out.println("stale open by team: " + staleOpenByTeam);

        // "ids of the 2 oldest open tickets, oldest first"
        List<String> oldest = tickets.stream()
                .filter(t -> t.status().equals("OPEN"))
                .sorted(Comparator.comparingInt(Ticket::ageHours).reversed())
                .limit(2)
                .map(Ticket::id)
                .toList();
        System.out.println("two oldest open: " + oldest);

        // orElse evaluates its argument even when the value is present; orElseGet does not.
        Optional<String> team = Optional.of("payments");
        String a = team.orElse(expensiveDefault());
        String b = team.orElseGet(Main::expensiveDefault);
        System.out.println(a + " " + b + ", default computed " + lookups + " time(s)");

        // toMap without a merge function throws on a duplicate key.
        try {
            Map<String, String> byTeam = tickets.stream()
                    .collect(Collectors.toMap(Ticket::team, Ticket::id));
            System.out.println(byTeam);
        } catch (IllegalStateException e) {
            System.out.println("toMap failed: " + e.getClass().getSimpleName());
        }
        Map<String, String> firstIdByTeam = tickets.stream()
                .collect(Collectors.toMap(Ticket::team, Ticket::id, (first, second) -> first, TreeMap::new));
        System.out.println("first id by team: " + firstIdByTeam);
    }
}
```

```output
stale open by team: {payments=2, search=1}
two oldest open: [T-5, T-1]
payments payments, default computed 1 time(s)
toMap failed: IllegalStateException
first id by team: {payments=T-1, search=T-2}
```

`orElse` ne value present hone ke baad bhi `expensiveDefault()` ek baar chala diya (counter 1), `orElseGet` ne nahi. Aur bina merge function ke `toMap` "payments" ki duplicate key pe phat gaya.

### Generics

Generic signatures dar ke skip mat karo, unhe phrase mein padho:

| Signature | Padho aise |
|---|---|
| `class InMemoryRepo<T>` | "kisi bhi type ka repo" |
| `<T extends Comparable<? super T>> void sort(List<T> list)` | "T apne aap se (ya parent se) compare ho sakta ho" |
| `void addAll(Collection<? extends Rule> rules)` | "Rule ya uske subtypes se padhunga" (producer extends) |
| `void drainTo(Collection<? super Event> sink)` | "Event ya uske supertypes mein likhunga" (consumer super) |
| `Function<? super T, ? extends R>` | "T lo (ya parent), R do (ya child)" |

PECS aur erasure ki details [java-10](#/topic/java-10) mein. Reading ke liye itna kaafi hai: `extends` = padhne ke liye, `super` = likhne ke liye.

### Aur chhoti cheezein

- **Method references**: `Ticket::team` = `t -> t.team()`. `Main::expensiveDefault` = static method. `this::handle` = instance method.
- **`var`**: type right side se aata hai. Confusion ho toh IntelliJ mein variable pe Ctrl+Shift+P (Type Info, macOS aur Windows/Linux dono pe) ya hover type dikha deta hai.
- **Sealed interfaces + `switch` pattern matching**: `sealed interface Event permits Created, Paid, Cancelled` + `switch (e) { case Paid p -> ... }` = closed set of cases. Naya case jodo toh compiler har switch pe chillayega, jo achhi baat hai.
- **Lambdas in fields** (`Map<String, Function<Order, Long>>`): ye bhi strategy pattern hai, bas classes ke bina.

## Reading ke liye AI kab use karein

AI reading mein tez helper hai, par **summary ek claim hai, fact nahi**. Rule simple hai: AI se poochho, phir har claim ko code ki ek line se match karo.

### Achhe uses

- **Ek file ka summary**: "Summarise what this class does, its public methods, and which other classes it calls. Point to line numbers."
- **Ek dense stream pipeline ya regex explain karana**: "Explain this stream pipeline step by step and say what it returns for an empty list."
- **Unfamiliar API**: "What does `Collectors.toMap` do with duplicate keys?" (phir Javadoc / Quick Documentation se confirm)
- **Checklist banwana**: "List every place in this file that writes to the `status` field."

```text
Here is DiscountService.java (pasted below). In 5 bullet points: what does price() return,
how is the best rule chosen (max, first, sum?), where is the 30% cap applied, and what happens
when two rules give the same discount? Quote the exact line for each answer.
```

"Quote the exact line" wala hissa important hai: isse tumhe verify karne ke liye jagah mil jaati hai, aur AI ka guess karna mushkil ho jaata hai.

### Kahan AI aksar "almost right" hota hai

- **Tie-breaking aur boundaries**: "picks the highest discount" sahi hai, par `>` vs `>=` ki wajah se tie pe pehla rule jeetta hai ya aakhri, ye AI aksar galat bolta hai.
- **Jo file usne nahi dekhi**: agar tumne sirf ek file di, AI doosri files ke baare mein guess karega ("the repository probably validates..."). Ye guess confident lagta hai.
- **Naming se behaviour assume karna**: `validate()` naam ka method shayad sirf log karta ho. AI naam pe bharosa karta hai, tum code pe karo.
- **Callers ki list**: AI ko poora repo nahi dikha toh callers miss karega. Iske liye Find Usages / grep use karo, AI nahi.

::: warn
Minute 1 pe "explain this whole repo" mat poochho. Tumhare paas verify karne ka base nahi hoga, aur AI ka summary tumhara mental model ban jaayega, galtiyon ke saath. Pehle khud 5–7 minute ka method chalao, phir AI se **specific files aur specific sawaal** poochho, aur jawab ko apne model se compare karo. Jahan dono alag hain, wahan code padho. Poora AI workflow [ai-03](#/topic/ai-03) mein hai.
:::

## Worked example: order discount codebase

Maan lo repo mein ye 5–6 types hain (yahan readability ke liye ek file mein nested; asli repo mein ye alag files aur packages mein honge): `OrderLine`, `Order`, `Customer`, `Receipt` (records), `DiscountRule` + teen rules, `DiscountService`, `InMemoryRepo`, `CheckoutService`, aur `main` mein ek chhota test harness. Pehle poora code dekho, phir method se padhte hain.

```java run
import java.util.*;

public class Main {

    // ---- domain ----
    record OrderLine(String sku, int qty, long unitPricePaise) {
        OrderLine {
            if (qty <= 0) throw new IllegalArgumentException("qty must be positive: " + qty);
            if (unitPricePaise < 0) throw new IllegalArgumentException("price must be >= 0");
        }
        long totalPaise() { return qty * unitPricePaise; }
    }

    record Order(String id, String customerId, List<OrderLine> lines) {
        Order {
            lines = List.copyOf(lines); // defensive copy: nobody can add lines later
        }
        long subtotalPaise() {
            return lines.stream().mapToLong(OrderLine::totalPaise).sum();
        }
    }

    record Customer(String id, int pastOrders, boolean loyaltyMember) {}

    record Receipt(String orderId, long subtotalPaise, long discountPaise, String ruleName) {
        long totalPaise() { return subtotalPaise - discountPaise; }
    }

    // ---- discount rules (strategy) ----
    interface DiscountRule {
        String name();
        long discountPaise(Order order, Customer customer);
    }

    static class FirstOrderRule implements DiscountRule {
        public String name() { return "FIRST_ORDER"; }
        public long discountPaise(Order order, Customer customer) {
            return customer.pastOrders() == 0 ? 100_00 : 0; // flat Rs 100
        }
    }

    static class BulkRule implements DiscountRule {
        public String name() { return "BULK_10"; }
        public long discountPaise(Order order, Customer customer) {
            long subtotal = order.subtotalPaise();
            return subtotal >= 5_000_00 ? subtotal * 10 / 100 : 0; // 10% from Rs 5000
        }
    }

    static class LoyaltyRule implements DiscountRule {
        public String name() { return "LOYALTY_5"; }
        public long discountPaise(Order order, Customer customer) {
            return customer.loyaltyMember() ? order.subtotalPaise() * 5 / 100 : 0;
        }
    }

    // ---- services ----
    static class DiscountService {
        static final int MAX_DISCOUNT_PERCENT = 30;
        private final List<DiscountRule> rules;

        DiscountService(List<DiscountRule> rules) { this.rules = List.copyOf(rules); }

        // Picks the single best rule (rules do not stack), then applies the cap.
        Receipt price(Order order, Customer customer) {
            long subtotal = order.subtotalPaise();
            long best = 0;
            String bestName = "NONE";
            for (DiscountRule rule : rules) {
                long d = rule.discountPaise(order, customer);
                if (d > best) { best = d; bestName = rule.name(); }
            }
            long cap = subtotal * MAX_DISCOUNT_PERCENT / 100;
            return new Receipt(order.id(), subtotal, Math.min(best, cap), bestName);
        }
    }

    static class InMemoryRepo<T> {
        private final Map<String, T> byId = new LinkedHashMap<>();
        void save(String id, T value) { byId.put(id, value); }
        Optional<T> find(String id) { return Optional.ofNullable(byId.get(id)); }
    }

    static class CheckoutService {
        private final InMemoryRepo<Order> orders;
        private final InMemoryRepo<Customer> customers;
        private final DiscountService discounts;

        CheckoutService(InMemoryRepo<Order> orders, InMemoryRepo<Customer> customers, DiscountService discounts) {
            this.orders = orders;
            this.customers = customers;
            this.discounts = discounts;
        }

        Receipt checkout(String orderId) {
            Order order = orders.find(orderId)
                    .orElseThrow(() -> new NoSuchElementException("unknown order " + orderId));
            Customer customer = customers.find(order.customerId())
                    .orElseThrow(() -> new NoSuchElementException("unknown customer " + order.customerId()));
            return discounts.price(order, customer);
        }
    }

    // ---- tiny test harness ----
    static int passed = 0, failed = 0;

    static void check(String name, boolean ok) {
        if (ok) passed++; else failed++;
        System.out.println((ok ? "PASS " : "FAIL ") + name);
    }

    static String rupees(long paise) { return String.format("%d.%02d", paise / 100, paise % 100); }

    public static void main(String[] args) {
        InMemoryRepo<Order> orders = new InMemoryRepo<>();
        InMemoryRepo<Customer> customers = new InMemoryRepo<>();
        customers.save("C1", new Customer("C1", 0, false));   // brand new
        customers.save("C2", new Customer("C2", 7, true));    // loyal regular
        orders.save("O1", new Order("O1", "C1", List.of(new OrderLine("PEN", 2, 250_00))));
        orders.save("O2", new Order("O2", "C2", List.of(new OrderLine("CHAIR", 1, 6_000_00))));
        orders.save("O3", new Order("O3", "C1", List.of(new OrderLine("CABLE", 1, 200_00))));

        DiscountService discounts = new DiscountService(
                List.of(new FirstOrderRule(), new BulkRule(), new LoyaltyRule()));
        CheckoutService checkout = new CheckoutService(orders, customers, discounts);

        for (String id : List.of("O1", "O2", "O3")) {
            Receipt r = checkout.checkout(id);
            System.out.println(id + " subtotal=" + rupees(r.subtotalPaise()) + " discount=" + rupees(r.discountPaise())
                    + " rule=" + r.ruleName() + " total=" + rupees(r.totalPaise()));
        }

        check("first order gets flat 100", checkout.checkout("O1").discountPaise() == 100_00);
        check("bulk beats loyalty for a big loyal order", checkout.checkout("O2").ruleName().equals("BULK_10"));
        check("cap: flat 100 on a 200 order is cut to 30%", checkout.checkout("O3").discountPaise() == 60_00);
        try {
            new OrderLine("PEN", 0, 100);
            check("zero qty rejected", false);
        } catch (IllegalArgumentException e) {
            check("zero qty rejected", true);
        }
        try {
            checkout.checkout("O9");
            check("unknown order rejected", false);
        } catch (NoSuchElementException e) {
            check("unknown order rejected: " + e.getMessage(), true);
        }
        System.out.println(passed + " passed, " + failed + " failed");
    }
}
```

```output
O1 subtotal=500.00 discount=100.00 rule=FIRST_ORDER total=400.00
O2 subtotal=6000.00 discount=600.00 rule=BULK_10 total=5400.00
O3 subtotal=200.00 discount=60.00 rule=FIRST_ORDER total=140.00
PASS first order gets flat 100
PASS bulk beats loyalty for a big loyal order
PASS cap: flat 100 on a 200 order is cut to 30%
PASS zero qty rejected
PASS unknown order rejected: unknown order O9
5 passed, 0 failed
```

### Step 1–2: task aur tests

Maan lo task tha "Part 1: tests pass karo" aur sab pass ho rahe hain (5 passed). Toh tests ab **spec** hain: unke naam padho.

- `first order gets flat 100`: naya customer = ₹100 flat.
- `bulk beats loyalty for a big loyal order`: **sirf ek rule lagta hai**, stack nahi hote, aur bada jeetta hai.
- `cap: flat 100 on a 200 order is cut to 30%`: ek cap hai, aur wo rule ke baad lagta hai.
- `zero qty rejected`, `unknown order rejected`: validation kahan hai, iska hint.

Code padhne se pehle hi tests ne business rules ka 70% bata diya.

### Step 3–5: entry points, layers, types

- **Entry point**: `CheckoutService.checkout(orderId)`. `main` aur saare checks isi ko call karte hain.
- **Layers**: `CheckoutService` (orchestration: load + delegate) → `DiscountService` (pricing policy) → `DiscountRule` implementations (strategy). `InMemoryRepo<T>` storage hai (repository pattern, generic). Records domain hain.
- **Types**: `OrderLine` mein paisa `long` paise mein hai (double nahi, achha). `Order` ka compact constructor `List.copyOf` karta hai. `Receipt.totalPaise()` derived hai, stored nahi.

### Step 6: traced flow (O3)

| Hop | Kahan | Data | Kya hua |
|---|---|---|---|
| 1 | `CheckoutService.checkout("O3")` | order id | `orders.find` → `Optional<Order>`, `orElseThrow` |
| 2 | same | `Order(O3, C1, [CABLE x1 @ 200.00])` | `customers.find("C1")` → `Customer(C1, pastOrders=0, loyal=false)` |
| 3 | `DiscountService.price` | order + customer | subtotal = 200.00 |
| 4 | loop over rules | | FIRST_ORDER = 100.00, BULK_10 = 0 (subtotal < 5000), LOYALTY_5 = 0 |
| 5 | `if (d > best)` | | best = 100.00, name = FIRST_ORDER |
| 6 | cap | 200.00 × 30 / 100 | cap = 60.00, `Math.min(100.00, 60.00)` = 60.00 |
| 7 | `new Receipt(...)` | | discount 60.00, total 140.00, rule name still FIRST_ORDER |

### Step 7: the 5-line map

```text
1. What:   prices an order: subtotal, best single discount rule, 30% cap -> Receipt
2. Entry:  CheckoutService.checkout(orderId)
3. Layers: CheckoutService -> DiscountService -> DiscountRule impls (strategy); InMemoryRepo<T> (repository)
4. Rules:  qty > 0, price >= 0 (OrderLine ctor); lines immutable (Order ctor);
           discount <= 30% of subtotal (DiscountService.price, the only place)
5. Open:   rules never stack; ties -> first rule in list wins (d > best); pastOrders never updated
```

### Ek invariant, aur use kaun tod sakta hai

**Invariant**: discount kabhi subtotal ke 30% se zyada nahi, isliye total kabhi negative nahi.

- **Kahan enforce**: sirf `DiscountService.price` mein, `Math.min(best, cap)`. Rules ko cap ka pata hi nahi (`FirstOrderRule` ₹200 ke order pe bhi 100 return karta hai).
- **Achhi baat**: naya rule jodne wala cap tod nahi sakta, kyunki saare rules ek hi gate se guzarte hain.
- **Bypass risk**: koi naya code agar `rule.discountPaise(...)` seedha call karke receipt bana de (jaise ek naya "quote" endpoint), cap skip ho jaayega. `Receipt` ka constructor ise check nahi karta. Ek option: `Receipt` ke compact constructor mein `0 <= discount <= subtotal` validate karna, taaki invariant data ke saath chale.

### Sawaal jo tum interviewer se poochoge

Trace karte hue ek cheez fit nahi hui: **O3 bhi C1 ka order hai, aur usko bhi FIRST_ORDER mila.** `pastOrders` kaun update karta hai? Grep karo:

```bash
grep -rnE "pastOrders" src
```

Sirf `Customer` record ka declaration aur `FirstOrderRule` ka read milega. Koi write nahi: `checkout` ke baad customer ka count kabhi nahi badhta. Toh har order "first order" hai jab tak koi aur system ye field update na kare.

> "Main dekh raha hoon ki `pastOrders` checkout ke baad update nahi hota, toh C1 ke dono orders ko first-order discount mil raha hai. Kya ye count kisi aur service se aata hai, ya ye bug hai jo Part 1 mein fix karna hai?"

Ye sawaal bug report se zyada strong hai, kyunki tum intent poochh rahe ho (maybe count bahar se sync hota hai), aur saath mein evidence de rahe ho. Doosre achhe sawaal: "Tie pe pehla rule jeetna intended hai, ya ek priority honi chahiye?" aur "Receipt mein rule name FIRST_ORDER dikhta hai, chahe cap ne usse 60 kar diya ho. Customer ko kya dikhana hai?"

::: interview
Is example ka spoken summary, 30 second mein: "Ye ek pricing service hai. `CheckoutService.checkout` order aur customer load karta hai aur `DiscountService` ko deta hai. Rules strategy pattern mein hain, sirf best ek lagta hai, phir 30% cap. Cap sirf `DiscountService` mein hai, toh agar koi naya path rules ko seedha call kare toh cap toot sakta hai. Ek sawaal: `pastOrders` kahin update nahi hota, toh first-order discount repeat ho raha hai. Intended hai?"
:::

## Practice exercise: padho aur 5 sawaalon ka jawab do

Neeche ek chhota reservation module hai (stock ko kuch time ke liye "hold" karna, phir confirm ya expire). Timer lagao: **6 minute**. Code chalaye bina, sirf padh ke jawab do. Phir answers wala callout kholo.

```java
import java.util.*;
import java.util.function.LongSupplier;

enum HoldStatus { HELD, CONFIRMED, EXPIRED }

record Hold(String id, String sku, int qty, long expiresAtMillis, HoldStatus status) {
    Hold withStatus(HoldStatus next) {
        return new Hold(id, sku, qty, expiresAtMillis, next);
    }
}

interface HoldStore {
    Optional<Hold> find(String id);
    void save(Hold hold);
    List<Hold> all();
}

class Inventory {
    private final Map<String, Integer> available = new HashMap<>();

    Inventory(Map<String, Integer> initial) {
        available.putAll(initial);
    }

    synchronized boolean take(String sku, int qty) {
        int have = available.getOrDefault(sku, 0);
        if (qty <= 0 || have < qty) return false;
        available.put(sku, have - qty);
        return true;
    }

    synchronized void giveBack(String sku, int qty) {
        available.merge(sku, qty, Integer::sum);
    }

    synchronized int available(String sku) {
        return available.getOrDefault(sku, 0);
    }
}

class ReservationService {
    private final Inventory inventory;
    private final HoldStore store;
    private final LongSupplier clock;
    private long seq = 0;

    ReservationService(Inventory inventory, HoldStore store, LongSupplier clock) {
        this.inventory = inventory;
        this.store = store;
        this.clock = clock;
    }

    Optional<Hold> hold(String sku, int qty, long ttlMillis) {
        if (!inventory.take(sku, qty)) return Optional.empty();
        Hold h = new Hold("H-" + (++seq), sku, qty, clock.getAsLong() + ttlMillis, HoldStatus.HELD);
        store.save(h);
        return Optional.of(h);
    }

    Hold confirm(String holdId) {
        Hold h = store.find(holdId)
                .orElseThrow(() -> new IllegalStateException("no such hold " + holdId));
        if (h.status() != HoldStatus.HELD) throw new IllegalStateException("hold not active: " + holdId);
        if (clock.getAsLong() >= h.expiresAtMillis()) throw new IllegalStateException("hold expired: " + holdId);
        Hold confirmed = h.withStatus(HoldStatus.CONFIRMED);
        store.save(confirmed);
        return confirmed;
    }

    int expireDue() {
        long now = clock.getAsLong();
        List<Hold> due = store.all().stream()
                .filter(h -> h.status() == HoldStatus.HELD)
                .filter(h -> now >= h.expiresAtMillis())
                .toList();
        for (Hold h : due) {
            inventory.giveBack(h.sku(), h.qty());
            store.save(h.withStatus(HoldStatus.EXPIRED));
        }
        return due.size();
    }
}
```

**Sawaal**

1. Public API kya hai, aur kaunsi call stock ko actually kam karti hai? `confirm` stock ko chhoota hai?
2. `available` map kahan kahan **likha** jaata hai? (grep ya Find Usages wala sawaal)
3. Ek invariant batao, aur wo kahan enforce hota hai. Kya koi raasta use bypass karta hai?
4. `expireDue()` ko ek English sentence mein padho. Ek hold jiska `expiresAtMillis` exactly `now` ke barabar hai, wo expire hoga?
5. Agar `confirm("H-1")` aur `expireDue()` do alag threads se ek saath chalein, kya galat ho sakta hai? Interviewer se tum kya poochoge?

::: note
**Answers**

1. Public API: `hold(sku, qty, ttlMillis)`, `confirm(holdId)`, `expireDue()`. Stock sirf `hold` mein kam hota hai (`inventory.take`). `confirm` stock ko nahi chhoota, sirf status HELD → CONFIRMED karke save karta hai. `expireDue` stock wapas deta hai (`giveBack`).
2. `available` teen jagah likha jaata hai: constructor (`putAll`), `take` (`put(sku, have - qty)`) aur `giveBack` (`merge`). Teeno `Inventory` ke andar hain aur map `private` hai, toh bahar se koi nahi likh sakta. Ye ek achha sign hai.
3. Invariant: stock kabhi negative nahi. Enforce `Inventory.take` mein: `qty <= 0 || have < qty` pe `false`, aur method `synchronized` hai toh check aur update atomic hain. Ek gap: `giveBack` `qty` validate nahi karta (negative qty stock ghata degi), par wo abhi sirf `expireDue` se call hota hai, jahan `qty` ek valid hold se aata hai. Doosra invariant: hold sirf HELD se CONFIRMED/EXPIRED ban sakta hai; `confirm` ise check karta hai, `expireDue` HELD filter se.
4. "Saare HELD holds jinka expiry time aa chuka hai: unka stock wapas do, unhe EXPIRED mark karo, aur kitne the wo count return karo." Haan, `now >= expiresAtMillis` hai, toh exact expiry moment pe hold expire hoga. `confirm` bhi `>=` use karta hai, toh dono boundary pe consistent hain.
5. `ReservationService` mein koi lock nahi hai (`Inventory` mein hai, service mein nahi). Ek interleaving: `confirm` HELD padhta hai aur time check pass karta hai, usi waqt `expireDue` same hold ko HELD dekh ke stock wapas de deta hai aur EXPIRED save karta hai, phir `confirm` CONFIRMED save kar deta hai. Result: hold confirmed hai **aur** stock bhi wapas aa gaya, yaani oversell. `++seq` bhi atomic nahi hai, toh do concurrent `hold` calls ko same id mil sakti hai. Sawaal: "Kya service multiple threads se call hoti hai? Agar haan, toh status transition atomic chahiye (per-hold lock, ya store mein compare-and-set jaisa `replace(id, expectedHeld, confirmed)`), aur ids `AtomicLong` se." Pattern bonus: `HoldStore` repository hai, aur clock `LongSupplier` ke through inject hota hai, isliye tests deterministic ho sakte hain.
:::

## Common mistakes

- **Pehle AI, baad mein padhna.** AI ka summary tumhara model ban jaata hai, galtiyon ke saath, aur tumhare paas usse check karne ka base nahi hota.
- **Tests chalaye bina code padhna.** Failing test seedha jagah batata hai; usko skip karke tum poora repo padhte reh jaate ho.
- **Har file top se bottom padhna.** Types aur signatures pehle; body tabhi jab trace wahan le jaaye.
- **Poora repo trace karna.** Ek request, end to end. Baaki zaroorat pe.
- **`util` aur listeners ignore karna.** Hidden business logic aur side effects wahin hote hain.
- **Sirf reads dhoondhna.** Bugs writes mein hote hain: "ye field kahan kahan likha jaata hai" poochho.
- **Chup chaap padhna.** 8 minute ki khamoshi interviewer ko kuch nahi batati. Jo samjha, bolte jao.
- **Naam pe bharosa.** `validate()` validate karta hai, ye maan ke mat chalo. Body dekho.
- **Model ko pakka maan lena.** Jo fact fit nahi hota, use ignore mat karo; wahi bug ya galat assumption hai.

## Quick recap

- Pehle 10 minute ka method: task/README → build + tests → entry points → packages aur layers → types pehle → ek request trace → 5-line map, bola hua.
- Failing test sabse achha map hai: naam = intended behaviour, assertion = expected vs actual, stack trace ka pehla apna frame = shuruaat.
- Tests ko spec ki tarah padho: setup dependencies batata hai, assertion boundaries.
- Grep: `-w` se usages, writes ke liye assignment/setter/`with...`/`new X(`, error message ka exact text, `implements`, `new Service(` se wiring.
- IntelliJ: Cmd+B / Ctrl+B andar, Cmd+[ / Ctrl+Alt+Left wapas, Cmd+Option+B / Ctrl+Alt+B implementations, Option+F7 / Alt+F7 usages (Value write group), Ctrl+Option+H / Ctrl+Alt+H callers, Ctrl+H type hierarchy, debugger se actual objects dekho.
- Invariants: kahan enforce, kaun bypass kar sakta hai, concurrent mein bhi sach hai?
- Patterns ko signals se pehchaano: repository, strategy, observer, builder, factory, decorator, state.
- Java: records = immutable + compact constructor mein validation; stream = sentence; `toMap` duplicate pe throw; `orElse` eager; `extends` padhne ke liye, `super` likhne ke liye.
- AI reading ke liye achha hai (file summary, stream explain), par har claim ko line se verify karo, aur callers ke liye IDE/grep use karo.

::: card
@q Unfamiliar repo mein pehle 10 minute ka method kya hai?
@a Task aur README padho → build karo aur tests chalao → entry points dhoondo → packages skim karke layers ka naam do → types/interfaces pehle padho → ek request end to end trace karo → 5-line map likho aur bolo. Har step ka ek chhota output hota hai jo tum note karte ho.
:::

::: card
@q Code padhne se pehle tests kyun chalate ho?
@a Failing test seedha batata hai kahan dekhna hai: test ka naam intended behaviour hai, assertion message expected vs actual, aur stack trace ka pehla frame jo repo ke package mein hai wo shuruaat ki jagah. Passing tests guard rails hain jo fix ke baad bhi pass hone chahiye.
:::

::: card
@q Entry points kaise dhoondhte ho?
@a `public static void main`, `@RestController`/`@GetMapping`, `@Scheduled`/`@KafkaListener`, executor ko diye `Runnable`, aur tests. Library-style repo mein main nahi hota: wahan public API (facade class ke public methods) hi entry point hai.
:::

::: card
@q Implementation se pehle types aur interfaces kyun padhte ho?
@a Records/enums domain ke nouns batate hain, interfaces contracts, constructors dependencies (mini dependency graph), aur return types intent (`Optional` = "nahi mila" normal hai). Har method body padhne ki zaroorat nahi, jab tak trace wahan na le jaaye.
:::

::: card
@q Ek request trace karte waqt har hop pe kya poochhte ho?
@a Teen sawaal: data ka shape kya hai yahan, kya badla (validate, enrich, save, field write), aur kaun decide karta hai (rule, branch, config). Sirf ek request trace karo, ideally failing test ka input.
:::

::: card
@q 5-line map mein kya hota hai?
@a What (ek line mein kya karta hai), Entry (entry points), Layers (kaun kisko call karta hai, patterns), Rules (invariants aur kahan enforce), Open (open questions). Ye scratch file ke top pe rehta hai aur AI prompts ka context bhi banta hai.
:::

::: card
@q Ek test ko documentation ki tarah kaise padhte ho?
@a Naam = intended behaviour, setup = objects kaise bante hain aur dependencies (fake clock etc.), action = public API ka asli use, assertion = exact expected output aur boundary (jaise `>=` vs `>`). Test helpers batate hain normal objects kaise bante hain; missing test bhi signal hai.
:::

::: card
@q "Ye field kahan likha jaata hai" kaise dhoondhte ho?
@a Grep: `field\s*=[^=]`, `setField(`, `withField(`, aur records ke liye `new X(`. IntelliJ: field pe Find Usages (Option+F7 / Alt+F7) aur "Value write" group, ya Analyze → Data Flow to Here. Har write location ki list banao, kyunki invariant ek jagah check ho aur write teen jagah, toh baaki do bypass hain.
:::

::: card
@q Error message search ka trick kya hai?
@a Test output ya log ka exact text (jaise "unknown customer") copy karke `grep -rn` ya Find in Files (Cmd+Shift+F / Ctrl+Shift+F) karo. Seedha us `throw` pe pahunchoge, phir callers ki taraf upar chalo. Stack trace na ho tab bhi kaam karta hai.
:::

::: card
@q IntelliJ mein trace karne ka fastest loop kya hai?
@a Go to Declaration (Cmd+B / Ctrl+B) se andar jao, padho, Back (Cmd+[ / Ctrl+Alt+Left) se wapas. Interface pe atke toh Go to Implementation (Cmd+Option+B / Ctrl+Alt+B). Callers ke liye Call Hierarchy (Ctrl+Option+H / Ctrl+Alt+H), saare implementors ke liye Type Hierarchy (Ctrl+H).
:::

::: card
@q Debugger reading mein kaise madad karta hai?
@a Failing test pe breakpoint (Cmd+F8 / Ctrl+F8), Debug se chalao, Variables panel mein actual objects dekho, Step Over/Into (F8/F7), aur Evaluate Expression (Option+F8 / Alt+F8) se paused state mein koi bhi expression chalao. Deep call chains aur streams mein 5 minute ka padhna 30 second mein ho jaata hai.
:::

::: card
@q Mental model ko zor se kyun bolte ho?
@a Interviewer jaldi correct kar sakta hai agar model galat hai, bolte hue gaps dikhte hain ("pastOrders kaun update karta hai?"), aur wahi paragraph AI prompts ka context ban jaata hai. Template: kya karta hai, entry point, flow, main logic kahan, invariant kahan, kahan se shuru karoge, ek open question.
:::

::: card
@q Invariant pe kaunse teen sawaal poochhte ho?
@a Kahan enforce hota hai (ek jagah ya kayi)? Kya koi raasta bypass karta hai (public setter, mutable list return, doosra method jo same field likhe, service skip karke direct call)? Concurrent access mein bhi sach hai (check aur update atomic hain)?
:::

::: card
@q Code mein strategy aur observer pattern kaise pehchaante ho?
@a Strategy: ek interface + kayi chhoti implementations, `List<Rule>` ya `Map<Type, Handler>` jo loop mein call ho; asli decision selection logic mein hai (max, first, sab). Observer: `addListener`/`subscribe`, `List<Listener>`, `onX(...)`; side effects yahan chhupte hain, toh "save ke baad kya hota hai" ka jawab listeners ki list hai.
:::

::: card
@q Record padhte hi kya samajh lete ho?
@a Fields private final, accessors `id()` style, value equality (auto equals/hashCode). Compact constructor validation aur normalisation ki jagah hai (invariants yahin). "Update" = naya record (`withStatus`), toh save karna bhoole toh kuch nahi badla.
:::

::: card
@q Stream pipeline padhne ka tareeka aur do common traps?
@a Source → har intermediate op ek phrase → terminal op = kya milta hai, jaise ek English sentence. Traps: `Collectors.toMap` duplicate key pe `IllegalStateException` throw karta hai (merge function chahiye), aur `groupingBy` default `HashMap` deta hai jiska order guaranteed nahi.
:::

::: card
@q `orElse` aur `orElseGet` mein kya farak hai?
@a `orElse(x)` ka argument hamesha evaluate hota hai, value present ho tab bhi; `orElseGet(supplier)` sirf empty hone pe call karta hai. Agar default expensive hai ya side effect hai (DB call, counter, log), `orElse` bug ban sakta hai.
:::

::: card
@q Reading ke liye AI kab use karna theek hai, aur kaise verify karte ho?
@a Apna 5–7 minute ka method chalane ke baad: ek specific file ka summary, ek dense stream ya regex explain, unfamiliar API. Prompt mein "quote the exact line" bolo, phir har claim ko code se match karo. Callers ki list ke liye AI nahi, Find Usages/grep, kyunki AI ne poora repo nahi dekha.
:::

::: card
@q Reading mein AI kahan "almost right" hota hai?
@a Tie-breaking aur boundaries (`>` vs `>=`), jo file usne dekhi nahi uske baare mein confident guess, method ke naam se behaviour assume karna (`validate()` jo sirf log kare), aur callers ki adhoori list.
:::

::: quiz
@q Unfamiliar repo mila, 60 minute ka round hai, task hai "make the failing tests pass". Sabse achha pehla kadam kya hai?
@options
- AI ko poora task paste karke fix maangna
- `src` ki har file top se bottom padhna
- Task/README padh ke build karna aur tests chalana, taaki pata chale kya fail ho raha hai aur kis message ke saath
- Seedha sabse badi class kholke refactor shuru karna
@answer 3
@explain Failing test ka naam, assertion message aur stack trace seedha batate hain kahan dekhna hai. AI pehle use karne se tumhare paas verify karne ka base nahi hoga, aur har file padhna time waste hai.
:::

::: quiz
@q Ek library-style repo (LRU cache) mein `main` nahi hai. Entry point kya maanoge?
@options
- Facade class ke public methods (jaise `get`, `put`) aur tests
- Sabse lambi private method
- `util` package ki pehli file
- Koi entry point nahi hai, toh trace nahi ho sakta
@answer 1
@explain Library mein public API hi entry point hai, aur tests use usi tarah call karte hain jaise ek user karega. Wahin se trace shuru karo.
:::

::: quiz
@q Tumhe pata karna hai ki `Ticket.status` kahan kahan **badalta** hai. Sabse achha tareeka?
@options
- `grep -rn "status"` aur saari lines padhna
- AI se poochhna "where is status changed?" bina koi file diye
- Sirf `Ticket` class padhna
- IntelliJ mein field pe Find Usages karke "Value write" group dekhna, ya grep mein assignment/setter/`with...`/`new Ticket(` patterns
@answer 4
@explain Writes dhoondhne hain, reads nahi. Find Usages writes alag group karta hai; grep mein assignment aur setter patterns. Plain "status" grep sau reads laayega, aur AI bina repo dekhe guess karega.
:::

::: quiz
@q Ye pipeline kya return karti hai?
```java nocheck
orders.stream()
    .filter(o -> o.total() > 1000)
    .collect(Collectors.groupingBy(Order::city, TreeMap::new, Collectors.counting()));
```
@options
- Saare orders ki list, city ke hisaab se sorted
- Har city ke liye 1000 se bade orders ka count, cities sorted order mein
- 1000 se bade orders ka total amount
- Pehli city jahan order 1000 se bada hai
@answer 2
@explain Sentence: "orders jinka total 1000 se zyada hai, city se group karo (TreeMap = sorted keys), aur count karo". Result `Map<String, Long>`.
:::

::: quiz
@q `Optional<User> u = repo.find(id); User x = u.orElse(createGuestUserAndSaveToDb());` Isme kya dikkat hai?
@options
- `orElse` compile nahi hoga
- `find` hamesha empty return karta hai
- `createGuestUserAndSaveToDb()` hamesha chalega, user mila ho tab bhi, toh har call pe guest DB mein save hoga
- Koi dikkat nahi, ye idiomatic hai
@answer 3
@explain `orElse` ka argument eagerly evaluate hota hai. Side effect wale default ke liye `orElseGet(() -> createGuestUserAndSaveToDb())` chahiye.
:::

::: quiz
@q `DiscountService` 30% cap lagata hai, aur saare rules usi se call hote hain. Ek naya "quote" endpoint `rule.discountPaise(...)` seedha call karke receipt bana raha hai. Ye kis cheez ka example hai?
@options
- Invariant bypass: cap sirf ek jagah enforce hai, aur naya path us gate ko skip kar raha hai
- Strategy pattern ka sahi use
- Observer pattern
- Performance problem
@answer 1
@explain Invariant ek hi jagah enforce ho toh har naya path us jagah se guzarna chahiye. Fix: naye path ko bhi `DiscountService` se le jao, ya invariant ko data ke saath rakho (`Receipt` constructor mein check).
:::

::: quiz
@q Code mein dikha: ek interface `Notifier`, implementations `EmailNotifier`, `SmsNotifier`, aur `OrderService` mein `List<Notifier>` jo `orderPlaced(...)` ke baad loop mein call hoti hai. "Order place hone ke baad kya kya hota hai?" ka jawab kahan milega?
@options
- `OrderService` ke constructor ke parameters mein sirf
- README mein
- `Notifier` list ki wiring mein (kahan `new OrderService(...)` ya listeners register hote hain) aur har implementation mein
- Kahin nahi, ye runtime pe hi pata chalega
@answer 3
@explain Ye observer/listener shape hai. Side effects listeners mein hote hain, aur kaunse listeners lage hain ye wiring (composition root) batati hai: `grep -rn "new OrderService("` ya Find Usages.
:::

::: quiz
@q AI ne ek file ka summary diya: "`price()` picks the highest discount; on a tie, the last rule wins." Code mein `if (d > best) { best = d; ... }` hai. Sahi kya hai?
@options
- AI sahi hai, tie pe last rule jeetta hai
- Tie pe pehla rule jeetta hai, kyunki `>` strict hai aur barabar discount best ko replace nahi karta
- Tie pe dono rules ka sum lagta hai
- Tie pe exception aata hai
@answer 2
@explain Strict `>` ka matlab barabar value pe update nahi hota, toh list mein pehle wala rule jeetta hai. Boundaries aur tie-breaking wahi jagah hai jahan AI summaries aksar "almost right" hoti hain: line se verify karo.
:::

::: quiz
@q Tum IntelliJ (macOS keymap) mein `discounts.price(...)` pe Cmd+B dabate ho aur ek interface method pe pahunchte ho. Asli implementation pe jaane ke liye?
@options
- Cmd+E
- Cmd+F12
- Cmd+7
- Cmd+Option+B
@answer 4
@explain Cmd+Option+B (Windows/Linux: Ctrl+Alt+B) Go to Implementation(s) hai. Cmd+E recent files, Cmd+F12 file structure popup, Cmd+7 structure tool window.
:::

::: quiz
@q Minute 2 pe tumne AI se "explain this whole repo" poocha aur ek confident summary mili. Isme sabse badi dikkat kya hai?
@options
- AI repo ko explain kar hi nahi sakta
- Interviewer AI use karne pe marks kaatega
- Summary bahut lambi hogi
- Tumhare paas verify karne ka base nahi hai, toh AI ki galtiyaan (guessed files, boundaries) seedha tumhara mental model ban jaati hain
@answer 4
@explain AI reading mein madad karta hai, par summary ek claim hai. Pehle khud ka 5–7 minute ka method, phir specific files pe specific sawaal, aur har claim ko line se verify.
:::
