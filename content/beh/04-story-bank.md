# Build your story bank (8–10 stories)

Behavioral round mein sabse common galti STAR na aana nahi hai; galti ye hai ki candidate interview ke **andar** story dhoondhta hai. Sawaal aaya "tell me about a time you disagreed with a senior", dimaag mein 4 saal ki yaadein ghoomti hain, aur jo pehli cheez haath lagti hai (aksar galat ya kamzor) wahi sunaa di jaati hai. Iska ilaaj hai ek **story bank**: 8–10 sachchi, chuni hui, pehle se taiyaar stories, har ek ek page ke card pe, har ek 3–4 angles se sunaane layak. Is chapter mein: bank kyun (scripts kyun nahi), purani yaadon se stories kaise **mine** karein (25+ memory joggers ke saath), kaunsi story bank mein jaaye aur kaunsi nahi, 10 slots jo bharne hain, ek story card template jo tum apni practice repo mein copy karoge, aur hamare fictional persona Kabir ke **poore 10 filled cards (S1–S10)**. Phir coverage matrix aur gap analysis, ek story ko alag angles se sunaana, 30-second / 2-minute / 5-minute versions, honesty aur background checks, aur 3 hafte ka rehearsal plan. STAR ki mechanics (time budget, "I vs we", follow-ups) [beh-01](#/topic/beh-01) mein hai, har Leadership Principle ki detail [beh-02](#/topic/beh-02) mein, general question bank aur hypotheticals [beh-03](#/topic/beh-03) mein, aur project deep dive (Kabir ka order-events platform) [beh-05](#/topic/beh-05) mein. Yahan woh dobara nahi likha; yahan sirf **bank banana** hai. Resume ke bullets bhi isi bank se nikalte hain ([beh-06](#/topic/beh-06)).

::: note
**Kabir kaun hai?** Ye poora track ek fictional persona use karta hai: **Kabir**, backend engineer, 4.5 saal ka experience (Java 21, Spring Boot, Kafka, PostgreSQL, Docker, Kubernetes on AWS). Abhi woh **Tealcart** (ek fictional company, mid-size Indian e-commerce marketplace, ~80 lakh monthly active users) mein "Software Engineer II" hai, 7 engineers ki team mein jo Orders & Payments integration own karti hai. Usse pehle 2 saal **Ledgerly** (ek fictional fintech SaaS, small businesses ke liye invoicing) mein tha. Uski stories S1–S10 is chapter mein poori hain; baaki chapters inhi ko quote karte hain. Tumhari stories tumhari apni, sachchi honi chahiye: Kabir sirf format dikhane ke liye hai.
:::

## Script nahi, bank kyun

### Math: 10 stories, 40 answers

Behavioral sawaal sunne mein hazaaron lagte hain, par asal mein **15–20 question families** hain: conflict, failure, deadline, ambiguity, influence without authority, mentoring, customer focus, simplification, high standards, pressure/incident, disagreement with a senior, feedback, proudest project, data-driven decision, going beyond your role. Har achhi story 3–4 families mein fit hoti hai. Toh:

| | Scripts approach | Story bank approach |
|---|---|---|
| Kitna likhna hai | Har possible question ka alag jawab: 50+ scripts | 8–10 story cards |
| Interview mein | Question ko kisi script se match karo, ratta hua text bolo | Question → family → story → angle chuno, beats yaad hain, shabd naturally aate hain |
| Follow-up aaya | Script khatam, ab improvise (yahin log phisalte hain) | Card mein follow-ups pehle se socha hua hai |
| Sunne mein | Recited, flat, "LinkedIn post" jaisa | Natural, kyunki tum yaad nahi kar rahe, bata rahe ho |
| Naya question | Koi script match nahi, blank | Nearest story + naya angle |

10 stories × 3–4 angles = 30–40 sunaane layak answers. Ye roughly 90% behavioral sawaal cover kar deta hai. Baaki 10% ke liye [beh-01](#/topic/beh-01) ka "jab story na ho" wala section hai.

### Stress mein retrieval

Interview mein dimaag ka "search" slow ho jaata hai. Isliye bank ko **index** chahiye, bilkul database jaisa: har story ka ek 2–3 word **handle** ("sale-day N+1", "Kafka vs sync", "double discount"), aur ek table jo question family → story map karti hai. Interview se pehle tum ye table 5 minute dekhte ho, aur interview mein sawaal sunte hi handle dimaag mein aata hai, poori story nahi. Handle se beats nikalte hain, beats se shabd.

```mermaid
flowchart LR
    Q["Question suna"] --> F["Family pehchano: conflict, failure, ambiguity..."]
    F --> S["Index se story: handle yaad karo"]
    S --> A["Angle chuno: kaunsa signal dikhana hai"]
    A --> T["STAR, 2 minute"]
    T --> U["Follow-ups: card mein pehle se socha hua"]
```

::: tip
Bank ka asli faayda interview ke **pehle** milta hai: card likhte waqt tum numbers verify karte ho, apna role saaf karte ho, aur follow-ups ke jawab sochte ho. Jo story card pe nahi utar paayi, woh interview mein bhi nahi utregi.
:::

### Bank ka size: 8–10 kyun

- **8 se kam**: ek hi loop mein 4–5 behavioral rounds ho sakte hain (Amazon SDE II loop mein official 4 interviews hain, aur har ek mein Leadership Principles pe baat hoti hai). Har round mein 1–2 stories. Stories repeat karni padengi, aur debrief mein interviewers notes compare karte hain.
- **10 se zyada**: har story ke numbers aur follow-ups yaad rakhna mushkil, quality girti hai. 12 kamzor stories se 9 mazboot behtar.
- **Plus ek project** deep dive ke liye (Kabir ka P1, [beh-05](#/topic/beh-05)). Project story nahi hai: woh 20–45 minute ki technical baat hai, alag taiyaari.

## Stories kahan se nikaalein: mining

Zyada tar log bolte hain "mere paas koi achhi story nahi hai". Galat. Stories hain, bas yaad nahi. 4 saal mein tumne 200+ PRs merge kiye, dasiyon incidents dekhe, kai baar kisi se disagree kiya. Problem memory ki hai, experience ki nahi. Isliye **sources** se mine karo, dimaag se nahi.

### Sources: kahan dekhna hai aur kya dhoondhna hai

| Source | Kaise dekho | Kya dhoondho | Kabir ko kya mila |
|---|---|---|---|
| **Brag document** (agar hai) | Apni running list of wins | Sab kuch, dates ke saath | Nahi tha; ab banata hai (neeche) |
| **Git log / PR history** | `git log --author="<your name>" --since="3 years ago" --oneline`, GitHub/GitLab pe apne merged PRs filter karo | Bade PRs, refactors, migrations, "revert" commits (failure stories!), PRs jin pe 30+ comments aaye (conflict stories) | Coupon refactor ka revert (S3), contract-test setup (S8), flaky-test fixes (S9) |
| **Incident postmortems** | Confluence/Notion/Google Docs mein apna naam search karo | Incidents jahan tumne investigate kiya, fix kiya, ya jo tumhari galti se hue | Sale-day checkout incident (S1), double-discount incident (S3) |
| **On-call history** | PagerDuty/Opsgenie history, incident channel | Raat ke pages, "maine kaise debug kiya" moments | S1 (on-call nahi tha, phir bhi join kiya) |
| **Design docs / RFCs** | Docs jinke author ya reviewer tum the | Jahan tumne alternative propose kiya, kisi ko convince kiya | Sync vs Kafka prototype (S2), contract-test RFC (S8), ES replacement proposal (S6) |
| **Sprint retros** | Retro boards (Miro, Jira, Confluence) | Repeat hone wale problems jo tumne theek kiye | Flaky CI complaints har retro mein (S9), review delays (S10) |
| **Performance reviews / appraisals** | Self-review aur manager ki review (mid-year, annual) | Jo manager ne naam leke tareef ki; jo "area of improvement" tha (feedback / weakness stories) | Onboarding runbook (S5), compliance delivery (S7) |
| **Slack/Teams "wins"** | Apna naam + "thanks", "kudos", "shoutout" search karo | Doosri team ka thank-you = cross-team impact | Ops lead ka thank-you for the at-risk dashboard (S4) |
| **Jira / tickets** | Apne closed epics, sabse lambe tickets | Ambiguous asks, scope cuts, deadline fights | "Report of delayed orders" ticket (S4), compliance epic (S7) |
| **Calendar** | Pichhle 12 mahine ke recurring meetings | 1:1s jo tumne khud shuru kiye (mentoring, conflict), demos jo tumne diye | Freshers ke pairing sessions (S5), 1:1 with the reviewer (S10), contract-test demo (S8) |
| **Dashboards** | Grafana/Datadog/CloudWatch ke saved views | Before/after numbers ke liye | p99 graphs (S1), CI flaky rate (S9) |

::: warn
Company ke documents sirf **apni yaad taaza karne** ke liye dekho. Postmortem, dashboard screenshot ya internal doc apne personal notes mein copy mat karo, aur interview mein share mat karo. Card mein sirf apne shabdon mein summary aur rounded numbers likho. Confidentiality neeche detail mein hai.
:::

### 28 memory joggers

Ek shaam nikaalo, ek blank doc kholo, aur har sawaal pe 2 minute socho. Jo bhi yaad aaye, ek line likh do, judge mat karo. Selection baad mein hoga.

**Crisis aur incidents**
1. Kab koi cheez production mein toot rahi thi aur tumne kuch kiya, chahe tumhari duty nahi thi?
2. Sabse lambi debugging kaunsi thi? Root cause kya nikla?
3. Kab tumne koi risky change rollback kiya ya feature flag band kiya?
4. Kaunsa alert, dashboard ya runbook tumne banaya jo aaj bhi use hota hai?

**Galtiyan aur failures**
5. Tumhari wajah se kab production mein bug gaya? Kaise pata chala, kya kiya?
6. Kab tumhara estimate bahut galat nikla?
7. Kaunsa design decision baad mein galat sabit hua?
8. Kab tumne kisi ko galat advice di ya galat assumption pe kaam kiya?

**Conflict aur disagreement**
9. Kab tumne kisi senior, tech lead ya architect se disagree kiya? Kaise khatam hua?
10. Kab tum haare (tumhari baat nahi maani gayi) aur phir bhi poore mann se kaam kiya?
11. Kaunsa teammate ke saath kaam karna mushkil tha? Tumne kya badla?
12. Kab product/PM ki maang pe tumne "nahi" ya "abhi nahi" bola?

**Ambiguity aur customers**
13. Kab requirement itni vague thi ki pehle samajhna pada ki asli problem kya hai?
14. Kab tum seedha users/ops/support ke paas gaye unka kaam dekhne?
15. Kab tumne feature ka scope chhota karke jaldi value di?

**Quality aur simplification**
16. Kaunsi cheez tumne hatayi (code, service, tool, process) aur sab behtar ho gaya?
17. Kab tumne kisi cheez ka cost kam kiya (infra, CI time, on-call load)?
18. Kaunsa "sab log jhel rahe the" wala problem tumne finally theek kiya?
19. Kab tumne kisi PR ko quality ke liye roka, ya apna standard team pe laaya?

**Influence aur scale**
20. Kab tumne kuch aisa badla jo tumhari team ke bahar tak gaya?
21. Kab tumne bina authority ke doosri team ko kuch adopt karwaya?
22. Kaunsa RFC, design doc ya demo tumne likha/diya jisse decision badla?

**Logon ki growth**
23. Kisko onboard kiya, mentor kiya, ya interview kiya?
24. Kab kisi ki madad ki jo stuck tha, aur woh baad mein khud kar paaya?
25. Kab team ki working conditions behtar ki (on-call load, burnout, process)?

**Seekhna aur feedback**
26. Kaunsi nayi technology tumne jaldi seekh ke production mein lagayi?
27. Kaunsa feedback mila jo chubha, aur tumne usse kya badla?
28. Kab tumne kisi security, privacy, data ya compliance issue ko uthaya jo kisi ne maanga nahi tha?

::: tip
Jogger 28 aur 25 jaan-boojh ke daale hain: Amazon ke do naye Leadership Principles (**Strive to be Earth's Best Employer**, **Success and Scale Bring Broad Responsibility**, July 2021 mein jode gaye) ke liye log aksar koi story hi nahi rakhte. Detail [beh-02](#/topic/beh-02) mein.
:::

### Brag document: aage se mining ki zaroorat hi na pade

Brag document ek simple running file hai jisme har hafte 2–3 lines: kya kiya, kyun important tha, koi number. Appraisal ke time bhi kaam aata hai aur next job switch ke time bhi. Format:

```text
Week of <date>
- Sale-night incident: took the investigation though not on call; N+1 in the offers query plus
  a missing index. Flag off at 10:05 pm; failures 2.3% -> 0.4% within 6 min.
- Next day: batched query + online index migration; load test at 3x; p99 settled at 380 ms.
- Wrote the blameless postmortem; added a per-endpoint p99 alert and a query-count test.
Source of numbers: checkout API dashboard; postmortem doc (internal: don't copy it).
```

Har Friday 5 minute. Saal ke end mein tumhare paas 50+ entries hongi, aur story bank banana 1 shaam ka kaam rahega.

## Kaunsi story bank mein jaaye: selection rules

Mining se tumhare paas 30–50 lines aayengi. Unme se 8–10 chunni hain. Rules:

1. **Recent**: last 2–3 saal. Interviewer ko aaj ka tum chahiye, 2021 wala nahi. Purani story tab chalegi jab woh genuinely tumhari best hai aur tum bolo kab ki hai.
2. **Tumhara role saaf ho**: "maine kya kiya" 3–6 specific actions mein bol sako. Agar sabse bada action "main team mein tha" hai, toh woh story team ki hai, tumhari nahi.
3. **Measurable result**: number (latency, %, ₹, time, incidents) ya kam se kam ek concrete proxy (tickets kam hue, 2 aur teams ne adopt kiya, on-call runbook hata).
4. **Asli obstacle**: koi conflict, constraint, risk ya ambiguity. Bina mushkil ki story ("feature diya, chal gaya") kuch nahi dikhati.
5. **SDE-2 sized scope**: ek feature ya service se bada, ideally team-level impact, kabhi-kabhi cross-team. Typo fix ya college project nahi.
6. **3 levels deep defend kar sako**: "kyun?", "aur kya option tha?", "dobara karo toh?" in teeno ka jawab ho.

### Quick scoring: 0–2 har criterion pe

| Criterion | 0 | 1 | 2 |
|---|---|---|---|
| Recency | 4+ saal purani | 3–4 saal | Last 2–3 saal |
| Mera role | "We did it" | Main ek contributor tha | Maine drive kiya / maine decide kiya |
| Result | Koi number nahi | Proxy ya qualitative | Clear before/after number |
| Obstacle | Kuch mushkil nahi tha | Normal technical difficulty | Conflict, deadline, ambiguity, ya risk |
| Scope | Ek function / ek bug | Ek feature ya service | Team ya cross-team impact |
| Defensibility | Details bhool gaya | Kuch details yaad | Har decision ka "kyun" pata hai |

**9 ya zyada** (12 mein se) = bank mein. 7–8 = backup list. 6 se kam = chhodo, ya pehle aur details recover karo.

::: warn
Ek bhi criterion ke liye **kuch banaana nahi hai**. Agar result ka number yaad nahi, toh dashboard ya purani PR dekh ke verify karo, ya "roughly" bolo aur batao kaise measure hua. Bani hui details follow-up mein toot-ti hain (neeche "Honesty" section).
:::

### Kaunsi stories bank mein nahi jaati

| Story | Kya problem hai |
|---|---|
| "We migrated our monolith to microservices" | Team ki story; tumhara hissa saaf nahi; 2 saal lamba kaam 2 minute mein nahi aata |
| "I fixed a critical bug in one hour" | Scope chhota, koi obstacle nahi (jab tak debugging khud interesting na ho) |
| "In college we built a hackathon app" | 4.5 saal experience pe purana aur scope chhota; SDE-2 ke liye kaam ki story chahiye |
| "My manager was terrible, so I..." | Villain story. Conflict mein doosre ko bura dikhaana red flag hai ([beh-01](#/topic/beh-01)) |
| "I worked 3 weekends to hit the deadline" | Sirf mehnat, judgement nahi. Interviewer sochta hai "planning kahan thi?" |
| Ek story jo poori confidential client ke baare mein hai | Anonymise karne ke baad kuch nahi bachta |

### Mix: bank balanced hona chahiye

8–10 stories mein ye sab hona chahiye: **2–3 wins** (technical impact), **ek failure** (tumhari galti), **ek senior se conflict**, **ek peer se conflict**, **ek mentoring**, **ek cross-team / influence**, **ek ambiguity**, **ek deadline / trade-off**, **ek quality / standards**. Sirf wins wala bank sabse common kamzori hai: failure aur conflict ke sawaal har loop mein aate hain.

### Level calibration: SDE-2 vs senior

Same bank level bhi signal karta hai. Interviewers story ka **scope** dekhte hain:

| Signal | SDE-1 jaisa | SDE-2 (target) | Senior / L5 jaisa |
|---|---|---|---|
| Scope | Apna task | Apna feature/service, team-level impact | Multiple teams, org-level process |
| Ambiguity | Clear ticket mila | Vague ask ko clear kiya (S4) | Problem khud dhoondha, roadmap banaya |
| Influence | Lead ne bola, kiya | Team ko data se convince kiya (S2) | Bina authority ke kai teams ko badla (S8) |
| People | Khud seekha | Juniors ki madad ki (S5) | Hiring, mentoring program, team ka bar uthaya |
| Failure | "Bug aa gaya tha" | Own kiya, fix + prevention (S3) | System-level fix jo poori org ki class of bugs rokta hai |

Ek ex-Meta engineering manager ki public write-up bhi isi tarah level ko scope se jodti hai (IC4 ≈ apna area, IC5 ≈ poori team, IC6 ≈ multiple teams). L5 ka chance chahiye toh bank mein kam se kam 2 stories aisi rakho jinka impact tumhari team ke bahar gaya (Kabir ke liye S8, aur S5 ka runbook jo doosri teams ne reuse kiya).

## Das slots jo bharne hain

Bank ko "slots" ki tarah socho. Har slot ek question family ka jawab hai. Kabir ke bank se example:

| # | Slot | Kyun zaroori | Kabir ki story | Handle |
|---|---|---|---|---|
| 1 | Production crisis / ownership | Har company "tumne kab ownership li" poochti hai; pressure mein soch dikhti hai | S1 | Sale-day N+1 |
| 2 | Senior se disagreement, phir commit | Backbone + humility dono ek saath | S2 | Kafka vs sync |
| 3 | Apni galti / failure | Har loop mein aata hai; honesty aur learning ka test | S3 | Double discount |
| 4 | Ambiguity / customer ko samajhna | Vague ask ko product mein badalna SDE-2 ka core kaam | S4 | At-risk orders |
| 5 | Mentoring / doosron ki growth | Senior signal; Hire and Develop the Best | S5 | Freshers runbook |
| 6 | Simplify / cost kam | Invent and Simplify, Frugality; "kam se zyada" | S6 | ES to Postgres |
| 7 | Deadline / scope trade-off | Deliver Results; judgement under pressure | S7 | Compliance 5 weeks |
| 8 | Influence without authority / cross-team | Think Big; L5 ka sabse strong signal | S8 | Contract tests |
| 9 | Quality bar / high standards | "Sab jhel rahe the, maine theek kiya" | S9 | Flaky CI |
| 10 | Peer se conflict / difficult colleague | Earn Trust; bina villain ke conflict | S10 | Slow reviewer |
| + | AI-era: AI ki galti pakdi | Naya common sawaal ("a time an AI tool got something wrong"); standards + ownership | S11 | Paise rounding ([beh-07](#/topic/beh-07)) |
| + | Project deep dive | 20–45 min technical discussion, alag round | P1 | Order-events platform ([beh-05](#/topic/beh-05)) |

::: note
P1 (Tealcart order-events platform: Kafka + transactional outbox, idempotent consumers, DLQ with replay, ~1,200 orders/minute peak, 12 partitions keyed by `orderId`) wahi system hai jo S2 ke decision se bana. Isliye S2 aur P1 ek doosre ko support karte hain: behavioral round mein S2, deep dive mein P1. Detail [beh-05](#/topic/beh-05) mein.
:::

## Story card template

Ye template copy karo apni practice repo ki file `notes/behavioral/04-story-bank.md` mein (ye is topic ka notes file hai; topic page pe bhi yahi path dikhta hai). Har story ke liye ek card. Card **bullets** mein hai, script mein nahi: 30-second version ke alawa kuch bhi word-by-word mat likho.

```text
STORY CARD  S__ : <handle, 2-3 words>
=====================================================================
Hook (one line, the "headline"):
When / where:      <company, team, roughly when; how long ago>
My role:           <title then + what I owned or drove>
Others involved:   <who else, and what THEY did>

S  Situation (1-2 lines, only what the listener needs):
T  Task / stakes (what was at risk, why it mattered):
A  Actions (3-6 bullets, each starts with "I ..."):
   - I ...
   - I ...
R  Result (numbers first, then what changed afterwards):
   -
Numbers to remember (verified against: ________):
What I'd do differently:
Learning (one sentence I can say out loud):

Signals
   Amazon LPs:        primary: ____   secondary: ____
   Google G&L themes: ____
   Question families: ____

Likely follow-ups (and my honest answers)
   Q1:
   A1:
   Q2:
   A2:
   Q3:
   A3:

30-second version (write this one word for word):

2-minute version (beats with timing, NOT a script):
   0:00-0:20  S+T:
   0:20-1:30  A:
   1:30-2:00  R + learning:

Confidential? What I anonymise when telling it:
Last rehearsed: ______    Told in: ______ (company / round / angle)
```

Har field ka kaam:

| Field | Kyun |
|---|---|
| Hook | Interview ke beech story ka naam yaad aana chahiye; hook = handle + result ek line mein |
| My role vs Others involved | "I vs we" ka hisaab card pe hi saaf ho jaata hai; follow-up "aur team ne kya kiya?" ka jawab taiyaar |
| Actions "I ..." se shuru | Agar action "I" se shuru nahi ho raha, toh shayad woh tumhara action nahi |
| Numbers + verified against | Tum khud check karo ki number kahan se aaya; interview mein "how did you measure that?" aayega |
| What I'd do differently | Lagbhag har achha interviewer ye poochta hai; "kuch nahi" bura jawab hai |
| Signals | Coverage matrix isi se banta hai |
| Likely follow-ups | Interview ka asli hissa; [beh-01](#/topic/beh-01) ke "peel the onion" probes |
| 30-second version | Jab time kam ho, ya intro mein; word-for-word theek hai kyunki chhota hai |
| 2-minute beats | Default length; timing STAR budget se ([beh-01](#/topic/beh-01)) |
| Told in | Ek loop mein same story do interviewers ko na jaaye |

## Kabir ka bank: 10 filled cards (S1–S10)

Ye chapter ka dil hai. Har card upar wale template mein hai, English mein (kyunki interview English mein hoga), aur har card ke baad Hinglish mein 3–5 notes: card mein kya achha hai aur kahan dhyan dena hai. Numbers ye canonical hain: is track ke baaki chapters inhi ko quote karte hain.

Do cheezein pehle:

- 30-second version word-for-word likha hai (chhota hai, ratne mein harm nahi). 2-minute version **beats** hain, script nahi: har beat ek yaad dilaane wala note hai, shabd tum us din apne bologe. Poora bola hua 2-minute answer kaisa sunaai deta hai, woh neeche "Angle shifting" aur "Compression" sections mein hai.
- Agar interviewer India ke bahar se hai, "₹2.1 lakh" ko "about 2.1 lakh rupees" bolo aur ek baar "a lakh is a hundred thousand" add kar do. Dollar conversion apne aap mat karo: exchange rate pe atak jaaoge.

### S1. Sale-day checkout incident (handle: "sale-day N+1")

```text
STORY CARD  S1 : Sale-day N+1
=====================================================================
Hook: Not on call, I took the investigation of a sale-night payment incident, found an N+1
      query plus a missing index, and got payments healthy again; fixed it properly next day.
When / where:      Tealcart (current job), Orders & Payments team, night of a big festive sale
My role:           Software Engineer II; I drove the investigation and the fix
Others involved:   On-call engineer handled comms and status updates; my manager approved the
                   feature-flag flip; teammates reviewed the fix

S  Big festive sale, 9:40 pm. Alert in the team channel: payment-confirmation API p99 latency
   jumped from ~350 ms to 4.1 s, and ~2.3% of payments were failing with timeouts
   (normal is ~0.3%).
T  I was not on call, but every minute meant customers failing to pay at peak traffic.
   Goal: stop the bleeding first, then find and fix the root cause properly.
A  - I joined the incident channel and told the on-call engineer I'd take the investigation so
     they could focus on comms.
   - I pulled traces of slow requests: each one ran the same SELECT on order_items again and
     again, once per line item. It came from the new "order offers" enrichment: an N+1.
   - I checked the query plan: no composite index on order_items (order_id, status), so every
     one of those queries was slow too, and big sale-day carts multiplied it.
   - I proposed switching offers enrichment off with its existing feature flag: payments matter
     more than offer badges. My manager approved; flag off at 10:05 pm.
   - Next day I replaced the N+1 with one batched query, added the index with an online
     migration, and load-tested at 3x sale traffic before turning offers back on.
R  - Error rate back to 0.4% within 6 minutes of the flag flip.
   - After the fix, p99 settled at 380 ms with offers on.
   - Follow-ups I shipped: a p99 alert per endpoint, a "query count per request" check in
     integration tests, and the blameless postmortem, which I wrote.
Numbers to remember: 9:40 pm alert | p99 350 ms -> 4.1 s | 2.3% failing vs ~0.3% normal |
                     flag off 10:05 pm | 0.4% within 6 min | load test 3x | p99 380 ms
What I'd do differently: for any new query on the checkout path, review it against a
                         production-sized cart; the N+1 only hurts with real cart sizes.
Learning: Stop the bleeding with the most reversible lever first, fix properly second, then
          make the same class of bug hard to ship again.

Signals
   Amazon LPs:        primary: Ownership, Dive Deep, Customer Obsession, Bias for Action
                      secondary: Deliver Results
   Google G&L themes: bias to action, doing the right thing, collaboration
   Question families: ownership beyond your role, pressure / incident, deep debugging,
                      customer impact, proudest technical moment

Likely follow-ups
   Q1: Why switch the feature off instead of fixing it that night?
   A1: The flag was tested and fully reversible. The real fix needed a query change and an
       index on a hot table during peak traffic. Losing offer badges for a night cost far less
       than failing payments. I fixed it properly the next day, with a load test.
   Q2: How did you know it was the offers query and not the payment gateway?
   A2: Gateway latency on our dashboards was normal. Traces of slow requests showed many
       identical SELECTs on order_items per request, all from the offers code path, the newest
       change on that endpoint. The query plan confirmed the missing index.
   Q3: You weren't on call. Didn't you step on the on-call engineer's toes?
   A3: I asked first, and we split roles in the channel: they did comms and status updates,
       I investigated. Two people reading the same logs would have been slower.
   Q4: Why wasn't this caught before the sale?
   A4: Our test data had small carts, so the N+1 looked harmless. That's why I added the
       query-count check: it fails the build however small the test data is.
   Q5: How did you add an index to a hot table safely?
   A5: An online migration that builds the index without blocking writes (in PostgreSQL,
       CREATE INDEX CONCURRENTLY), run outside the peak, then I checked the plan used it.

30-second version:
   "On a festive sale night at Tealcart, our payment-confirmation API went from 350
   milliseconds to over 4 seconds at p99, and 2.3% of payments were failing. I wasn't on call,
   but I took the investigation, traced it to an N+1 query in a new offers feature plus a
   missing index, and we switched offers off with a feature flag. Errors were back to normal in
   6 minutes. The next day I fixed the query and the index, load-tested at 3x, and added alerts
   and a test that catches N+1 queries before they ship."

2-minute version (beats):
   0:00-0:20  Sale night, 9:40 pm alert, two numbers (p99 4.1 s, 2.3% failing). Not on call.
   0:20-1:30  Split roles with on-call -> traces -> N+1 in offers -> query plan, missing index
              -> most reversible lever: flag off at 10:05 with manager's OK -> next day:
              batched query, online index, 3x load test.
   1:30-2:00  0.4% in 6 min; p99 380 ms; p99 alerts, query-count test, blameless postmortem.
              Learning: reversible lever first.

Confidential? Don't name the sale event or the payment gateway; "a big festive sale" is enough.
Last rehearsed: ______    Told in: ______
```

Card pe notes:

- **Role clarity** sabse badi taakat hai: on-call ne comms kiya, manager ne flag approve kiya, Kabir ne investigate aur fix kiya. Interviewer "aur team ne kya kiya?" poochhe toh jawab card pe hai, aur ye honest bhi hai.
- Short-term (flag) aur long-term (query + index + test) fix alag hain. Ye judgement dikhata hai; sirf "maine raat bhar jaag ke fix kiya" hero story nahi.
- Q5 ek technical follow-up hai. Behavioral round mein bhi SDE-2 se itni technical depth expected hai. Index aur query plans ki detail [sql-12](#/topic/sql-12) mein, observability [hld-22](#/topic/hld-22) mein.
- Isme 4 primary LPs hain. Ek hi interview mein chaaron mat dikhao; angle chuno (neeche "Angle shifting").

### S2. Sync calls vs Kafka events (handle: "Kafka vs sync")

```text
STORY CARD  S2 : Kafka vs sync
=====================================================================
Hook: Disagreed with a staff engineer about synchronous calls on order placement, settled it
      with a 2-day prototype, and committed fully to the one part where he was right.
When / where:      Tealcart (current job), Orders & Payments team, design of order-placement
                   side effects
My role:           Software Engineer II; I wrote the counter-proposal and built the prototype
Others involved:   A staff engineer (author of the original design); the team in design review

S  A staff engineer proposed that on order placement the Orders service call 4 downstream
   services synchronously: inventory, loyalty points, notifications and analytics.
T  I believed a slow loyalty, notification or analytics service would then slow down or fail
   checkout. I had to make that case to someone much more senior, without making it personal.
A  - I first asked him what the sync design optimised for (simplicity, immediate answers), so I
     was arguing with his real reasons, not a strawman.
   - I proposed an OrderPlaced event on Kafka, written through an outbox table in the same DB
     transaction as the order; loyalty, notifications and analytics would consume it.
   - I built a 2-day prototype and measured: with sync calls, a 2 s loyalty-service slowdown
     made checkout p99 2.6 s; with events, checkout p99 stayed around 310 ms.
   - I presented it in the design review as data, not "my design vs yours".
   - He pushed back that inventory reservation needs an immediate answer. He was right; I
     agreed and committed fully to keeping inventory synchronous.
R  - The team adopted events for loyalty, notifications and analytics; inventory stayed sync.
   - Two months later the loyalty service had a 40-minute outage; checkout was unaffected.
   - The decision became the order-events platform I later led (my deep-dive project, P1).
Numbers to remember: 4 downstream services | 2-day prototype | 2 s loyalty slowdown ->
                     checkout p99 2.6 s (sync) vs ~310 ms (events) | 3 moved to events,
                     inventory stays sync | 40-minute loyalty outage, checkout unaffected
What I'd do differently: suggest the prototype while the design was still a draft, not after
                         it was written; it would have saved a review round.
Learning: Disagree with data and a prototype, not opinions, and concede quickly the part the
          other person is right about.

Signals
   Amazon LPs:        primary: Have Backbone; Disagree and Commit, Are Right, A Lot
                      secondary: Earn Trust, Customer Obsession, Think Big
   Google G&L themes: intellectual humility, challenging the status quo, collaboration
   Question families: disagreement with a senior, conflict, data-driven decision,
                      persuasion, a time you were partly wrong (the inventory part)

Likely follow-ups
   Q1: What if the prototype had shown no real difference?
   A1: Then I'd have gone with his design. Sync calls are simpler to run; events only win if
       they protect checkout. That's why I measured before arguing.
   Q2: Events are eventually consistent. Was that OK for loyalty points?
   A2: We checked with product: points showing up a few seconds later was fine. For inventory
       it wasn't, which is exactly why inventory stayed synchronous.
   Q3: How do you make sure an event isn't lost if the app crashes right after the commit?
   A3: The outbox row is written in the same transaction as the order and published to Kafka
       afterwards; delivery is at-least-once, so consumers are idempotent. That's the project
       I'd pick for a deep dive, happy to go further.
   Q4: How did the staff engineer react? Any tension afterwards?
   A4: He questioned how I measured, which was fair, and I walked him through the setup.
       Agreeing with him on inventory helped: it showed I wasn't trying to win every point.
   Q5: What does "committed fully" mean here?
   A5: When I built the platform, inventory stayed a synchronous call with proper timeouts,
       and I never tried to reopen that decision later.

30-second version:
   "A staff engineer proposed that placing an order should synchronously call four services.
   I worried a slow loyalty or notification service could break checkout, so I built a two-day
   prototype: with a 2-second loyalty slowdown, sync calls pushed checkout p99 to 2.6 seconds;
   with Kafka events it stayed around 310 milliseconds. The team moved loyalty, notifications
   and analytics to events. He was right that inventory needed an immediate answer, so that
   stayed synchronous and I committed to it. Two months later loyalty had a 40-minute outage
   and checkout didn't notice."

2-minute version (beats):
   0:00-0:20  Staff engineer's design: 4 sync calls on order placement. My worry: checkout
              depends on the slowest of them.
   0:20-1:30  Asked what he optimised for -> proposal: OrderPlaced event + outbox -> 2-day
              prototype, numbers (2.6 s vs ~310 ms) -> design review as data -> his inventory
              point, I agreed and committed.
   1:30-2:00  3 of 4 moved to events; 40-min loyalty outage, checkout fine. Learning: data
              over opinions, concede the right part fast.

Confidential? Fine as is; don't name internal service names beyond generic "loyalty service".
Last rehearsed: ______    Told in: ______
```

Card pe notes:

- Disagreement story ka sabse strong hissa **"he was right about inventory"** hai. Jo candidate har point jeetta hai, woh "Have Backbone" nahi, "difficult to work with" sunaai deta hai. Ye half-win story hi best conflict story hai.
- "I first asked him what the design optimised for": isse interviewer ko dikhta hai ki tumne pehle samjha, phir argue kiya. Google ke G&L mein ise intellectual humility ki tarah padha jaata hai ([beh-03](#/topic/beh-03)).
- Q3 se interview deep dive mein ja sakta hai: outbox [hld-19](#/topic/hld-19), idempotency [hld-17](#/topic/hld-17), Kafka delivery semantics [misc-02](#/topic/misc-02), aur P1 poora [beh-05](#/topic/beh-05) mein.
- Staff engineer ko kabhi villain mat banao: "he had good reasons, simplicity matters" bolna tumhe senior dikhata hai.

### S3. The double-discount bug (handle: "double discount")

```text
STORY CARD  S3 : Double discount
=====================================================================
Hook: My coupon refactor applied one coupon type twice; I raised it myself, rolled back within
      8 minutes of noticing, owned the postmortem, and changed how we ship config.
When / where:      Tealcart (current job), coupon stacking in checkout
My role:           Software Engineer II; author of the refactor that caused it
Others involved:   Customer support (spotted the ticket spike), finance (handled the affected
                   orders), the business (decided to honour them)

S  I shipped a refactor of coupon stacking. Part of it changed a config default, and for some
   carts one coupon type got applied twice.
T  It ran for 38 minutes before customer support saw a spike in tickets. Customers were getting
   discounts they shouldn't, and the change was mine.
A  - As soon as I connected the spike to my change, I posted in the incident channel that it
     was most likely my coupon change and that I was rolling it back.
   - I rolled back within 8 minutes of noticing.
   - I helped finance identify the affected orders: about 1,900 orders got the extra discount,
     around ₹2.1 lakh in total.
   - I wrote the postmortem and owned the mistake in plain words: I changed a default without
     treating it as a behaviour change.
   - I proposed and built the fixes below.
R  - The business decided to honour the orders, so no customer was asked to pay back.
   - Fixes: property-based tests for coupon rules; config changes behind feature flags with a
     5% canary; a dashboard for discount-per-order outliers.
Numbers to remember: ran 38 min before the support spike | rollback within 8 min of noticing |
                     ~1,900 orders | ~₹2.1 lakh | 5% canary
What I'd do differently: ship the config change behind a flag with a canary from day one, and
                         ask the reviewer to look at the config diff specifically.
Learning: "A default value is a behaviour change; review config diffs like code."

Signals
   Amazon LPs:        primary: Earn Trust, Ownership, Learn and Be Curious
                      secondary: Insist on the Highest Standards
   Google G&L themes: intellectual humility, doing the right thing, valuing feedback
   Question families: failure / mistake, a time you let someone down, learning from failure,
                      handling a crisis you caused, owning bad news

Likely follow-ups
   Q1: How did code review miss it?
   A1: The diff was mostly Java; the default was a one-line change in a config file, and
       nobody, including me, read it as a behaviour change. The flag-and-canary rule closes
       exactly that gap.
   Q2: Why did support notice before your monitoring did?
   A2: We had no metric for discount per order. That's why I added the outlier dashboard:
       the next time, a number moves before customers have to tell us.
   Q3: Were there consequences for you?
   A3: My manager's focus was on the fixes; owning it early made that conversation easy. I'd
       rather be the person who reports their own bug than the one who gets found out.
   Q4: Why did the business honour the orders?
   A4: That was their call: chasing a small amount from 1,900 customers would have cost more
       trust than it was worth. My job was to give finance an accurate list fast.
   Q5: What's a property-based test, and why here?
   A5: Instead of a few hand-picked carts, the test generates many random carts and coupon
       combinations and checks rules that must always hold, like "a coupon is never applied
       more than once". That's the kind of rule my change broke.

30-second version:
   "I refactored coupon stacking at Tealcart, and a config default I changed made one coupon
   type apply twice for some carts. It ran for 38 minutes before support saw a spike. I raised
   it myself in the incident channel, rolled back within 8 minutes, and helped finance find the
   roughly 1,900 affected orders, about 2.1 lakh rupees; the business chose to honour them. I
   wrote the postmortem owning the mistake, and we added property-based tests for coupon rules,
   feature flags with a 5% canary for config changes, and an outlier dashboard. My lesson: a
   default value is a behaviour change."

2-minute version (beats):
   0:00-0:20  My refactor, a config default, one coupon applied twice. 38 minutes.
   0:20-1:20  I raised it myself -> rollback in 8 min -> list for finance (~1,900 orders,
              ~₹2.1 lakh) -> postmortem in my own name.
   1:20-2:00  Honoured by the business; 3 fixes (property tests, flag + 5% canary, outlier
              dashboard). Learning, in one sentence.

Confidential? Discount amounts and order counts may be sensitive: "around two thousand orders"
and "a few lakh rupees" are acceptable roundings if needed.
Last rehearsed: ______    Told in: ______
```

Card pe notes:

- Failure story ka formula: **sachchi galti (tumhari) → turant khud bataya → damage control → root cause → system-level fix → ek line ki learning.** Kabir ne "QA should have caught it" ya "the config was confusing" nahi bola. Detail [beh-01](#/topic/beh-01) ke failure section mein.
- Result section mein bhi galti ka cost chhupaaya nahi (~1,900 orders, ~₹2.1 lakh). Cost chhupaoge toh interviewer khud poochega, aur tab woh defensive lagega.
- Galti chhoti-moti nahi honi chahiye ("I once forgot a semicolon"), par career-ending bhi nahi ("I deleted the production database and hid it"). Asli paise ka nuksaan + fast ownership = sahi size.
- Confidential line dekho: rounding allowed hai (**chhota** karna ya gol karna), badhana ya badalna nahi.

### S4. Vague SLA-reporting ask (handle: "at-risk orders")

```text
STORY CARD  S4 : At-risk orders
=====================================================================
Hook: Asked for "a report of delayed orders", I shadowed the ops team, found they needed to act
      before the delay, and built an at-risk list that cut "where is my order" tickets by 18%.
When / where:      Tealcart (current job); the ask came from the ops lead
My role:           Software Engineer II; I did the discovery and built the MVP
Others involved:   The ops lead (requester), ops agents (the users)

S  The ops lead asked for "a report of delayed orders". No spec, no definition of "delayed".
T  I could build exactly that, or first find out what problem the report was meant to solve.
A  - I spent two half-days sitting with the ops team, watching how they handled delays.
   - I saw that a list of already-delayed orders comes too late: by then the customer is
     already calling. What agents needed was a daily list of orders about to miss their
     delivery promise, so they could act first.
   - I played this back to the ops lead and we agreed on a definition: an order is "at risk"
     when 80% of its promised delivery time is used and it isn't delivered yet.
   - I built an MVP in 2 weeks: a scheduled job that computes at-risk orders, plus a simple
     dashboard. Nothing fancy.
R  - "Where is my order" support tickets went down 18% in the first month.
   - Ops asked for it in two more regions.
Numbers to remember: two half-days shadowing | at risk = 80% of promised time used |
                     MVP in 2 weeks | "where is my order" tickets -18% in month 1 |
                     2 more regions
What I'd do differently: roll out in one region first and keep another as a comparison, so the
                         18% would be easier to attribute.
Learning: Ask what decision the report will drive; a request is often a guess at a solution.

Signals
   Amazon LPs:        primary: Customer Obsession, Invent and Simplify
                      secondary: Dive Deep, Learn and Be Curious, Deliver Results
   Google G&L themes: comfort with ambiguity, bias to action, collaboration
   Question families: ambiguity, customer focus, working with a non-technical stakeholder,
                      going beyond the ask, simplest thing that works

Likely follow-ups
   Q1: Why not just build what was asked?
   A1: Checking was cheap, two half-days. Building the report as asked would have given ops a
       clearer view of a problem they already had, not a way to prevent it.
   Q2: Why 80%?
   A2: A starting point I agreed with the ops lead: early enough for agents to act, late enough
       that the list isn't noise. It was configurable so it could be tuned per region.
   Q3: How do you know your dashboard caused the 18% drop?
   A3: Honestly, it's a strong indication, not a controlled experiment. We compared the "where
       is my order" ticket category month over month, agents worked from the list daily, and I
       knew of no other change in that area that month. Next time I'd keep a comparison region.
   Q4: How did the job work, and would it scale?
   A4: It selected undelivered orders with their promised time, computed the share of that
       time already used, and wrote the at-risk ones for the dashboard. At much larger scale
       I'd store a due time per order, index it, and query only orders crossing the threshold.
   Q5: What did you deliberately not build?
   A5: No real-time alerts, no automatic courier escalation, no prediction model. A daily list
       was enough to prove the value; the two extra regions came because the simple version
       worked.

30-second version:
   "Our ops lead asked me for a report of delayed orders. Before building it, I spent two
   half-days with the ops team and realised a list of delayed orders is too late; they needed
   orders that were about to miss their delivery promise, so they could act first. We defined
   'at risk' as 80% of the promised time used, and I built an MVP in two weeks: a scheduled job
   and a simple dashboard. 'Where is my order' tickets dropped 18% in the first month, and ops
   asked for it in two more regions."

2-minute version (beats):
   0:00-0:20  Vague ask from ops lead: "report of delayed orders".
   0:20-1:20  Two half-days shadowing -> insight: too late, need "about to be late" -> agreed
              definition (80%) -> MVP in 2 weeks, scheduled job + dashboard, deliberately
              simple.
   1:20-2:00  -18% tickets in month 1, 2 more regions. Honest note on attribution. Learning.

Confidential? Fine; don't name the courier partners or regions.
Last rehearsed: ______    Told in: ______
```

Card pe notes:

- Ambiguity story ka core: **asked → observed → reframed → agreed → shipped small.** "Reframed" wala step sabse zaroori hai: Kabir ne jo maanga gaya uske peeche ki zaroorat dhoondhi.
- Q3 ka jawab honesty sikhata hai: "18% mere dashboard ki wajah se hi gira" claim karna easy hai, par interviewer measurement poochega. "Strong indication, not a controlled experiment" bolna tumhe zyada credible banata hai, kam nahi.
- Q4 ka scaled answer (due time store karo, index karo, scheduled job) wahi pattern hai jo Machine Coding ke SLA breach tracker [mc-f01](#/topic/mc-f01) aur job scheduler design [hld-d17](#/topic/hld-d17) mein hai.

### S5. Mentoring two new joiners (handle: "freshers runbook")

```text
STORY CARD  S5 : Freshers runbook
=====================================================================
Hook: I volunteered to onboard two freshers; with a 30-day runbook and pairing, both shipped to
      production in week 3, and one joined on-call in week 6 against a team average of ~12.
When / where:      Tealcart (current job), two freshers who joined our team in the same month
My role:           Software Engineer II; I volunteered to own their onboarding
Others involved:   My manager (agreed to the plan), on-call engineers they shadowed

S  Two freshers joined our team in the same month. Onboarding was informal: read the wiki,
   ask around.
T  I volunteered to own their onboarding: get them productive and confident quickly, without
   the rest of the team losing a month to questions.
A  - I wrote a "first 30 days" runbook: local setup with Docker Compose, an architecture map of
     our services, and 10 starter tickets ranked by difficulty.
   - I paired with them twice a week: they drove, I asked questions.
   - I had them shadow on-call so production stopped being scary.
   - Whenever they got stuck on something the runbook should have covered, I fixed the runbook.
R  - Both shipped production changes in week 3.
   - One joined the on-call rotation independently in week 6; the team average had been about
     12 weeks.
   - Two other teams later reused the runbook for their own joiners.
Numbers to remember: 2 freshers, same month | 10 starter tickets | pairing twice a week |
                     prod changes in week 3 | on-call in week 6 vs ~12 weeks |
                     runbook reused by 2 teams
What I'd do differently: plan a separate pace for each person from the start; they learn at
                         different speeds and one plan for both was a little rigid.
Learning: Onboarding is a product: a clear path plus a person to ask beats a big wiki.

Signals
   Amazon LPs:        primary: Hire and Develop the Best, Ownership
                      secondary: Strive to be Earth's Best Employer
   Google G&L themes: collaboration, helping others grow, inclusiveness
   Question families: mentoring, helping a teammate grow, going beyond your role,
                      leadership without a title, improving team process

Likely follow-ups
   Q1: And the second fresher?
   A1: Took longer to join on-call, and that was fine: our payment flows are a lot to absorb,
       so we added more shadow shifts instead of rushing. The aim was confidence, not a race.
   Q2: How did you balance this with your own work?
   A2: I told my manager upfront it would take real time in the first month, and we planned my
       sprint load around it. Pairing was a fixed slot, not constant interruptions.
   Q3: Why put freshers on on-call shadowing so early?
   A3: Production is where you learn how the system really behaves. Shadowing has no pressure,
       and it turns on-call from something scary into something familiar.
   Q4: How do you know the runbook made the difference, not just two strong freshers?
   A4: With two people I can't fully separate them. What I can point to: both followed the same
       path and both shipped in week 3, and two other teams chose to reuse it.
   Q5: What did you learn about mentoring?
   A5: Let them drive and ask questions instead of giving answers; and write down every
       question they ask, because the next joiner will ask it too.

30-second version:
   "When two freshers joined my team in the same month, I volunteered to own their onboarding.
   I wrote a first-30-days runbook with local setup on Docker Compose, an architecture map and
   ten starter tickets ranked by difficulty, paired with them twice a week, and had them shadow
   on-call. Both shipped production changes in week three, one joined the on-call rotation in
   week six when the team average had been about twelve weeks, and two other teams later
   reused the runbook."

2-minute version (beats):
   0:00-0:20  Two freshers, same month, informal onboarding. I volunteered.
   0:20-1:20  Runbook (setup, architecture map, 10 ranked tickets) -> pairing twice a week,
              they drive -> on-call shadowing -> runbook fixed after every question.
   1:20-2:00  Week 3 prod changes; week 6 on-call vs ~12; reused by 2 teams. Honest note on
              the second fresher. Learning.

Confidential? Never name the freshers. "Two new graduates" is enough.
Last rehearsed: ______    Told in: ______
```

Card pe notes:

- Mentoring story mein result **doosron ka** hota hai (unhone kya kiya), tumhara nahi. "Week 3 mein dono ne ship kiya" > "maine bahut achha runbook likha".
- Q1 ka honest jawab zaroori hai: sirf star fresher ki baat karoge toh interviewer doosre ke baare mein poochega hi. "Confidence, not a race" wali line dikhati hai ki tum logon ko numbers se zyada samajhte ho.
- Runbook ka reuse (2 aur teams) is story ko team ke bahar le jaata hai: ye L5-flavour signal hai.

### S6. Replacing an Elasticsearch cluster (handle: "ES to Postgres")

```text
STORY CARD  S6 : ES to Postgres
=====================================================================
Hook: Replaced a fragile 3-node Elasticsearch cluster that served only ~3 query shapes with
      PostgreSQL full-text + trigram search: faster p95 and about ₹3.5 lakh a month saved.
When / where:      Ledgerly (previous job, fintech SaaS for invoicing), invoice search;
                   2.5+ years ago
My role:           Software Engineer; I proposed it, benchmarked it and ran the migration
Others involved:   My tech lead and the team (design review); on-call engineers who had been
                   maintaining the cluster

S  Invoice search ran on a self-managed 3-node Elasticsearch cluster. It only served search by
   customer name and invoice number: about 3 query shapes over 2 GB of data.
T  The cluster needed frequent upgrades and failed twice in one quarter. The question nobody
   had asked: did we need it at all?
A  - I listed the real query shapes from our logs: about 3.
   - I proposed PostgreSQL full-text search for names plus a trigram index for partial names
     and invoice numbers; the data already lived in Postgres.
   - I benchmarked our actual query shapes: p95 45 ms on Postgres vs 60 ms on Elasticsearch.
   - I wrote the trade-off down: if search needs grow (fuzzy relevance ranking across many
     fields), Elasticsearch comes back.
   - I migrated behind a feature flag over 3 weeks, so we could switch back instantly.
R  - About ₹3.5 lakh per month saved in infra.
   - One on-call runbook removed, along with the upgrade work.
   - Search p95 at 45 ms (60 ms on the old cluster).
Numbers to remember: 3 nodes | ~3 query shapes | 2 GB | failed twice in a quarter |
                     p95 45 ms vs 60 ms | 3-week flagged migration | ~₹3.5 lakh/month |
                     1 runbook removed
What I'd do differently: write the "bring Elasticsearch back when..." triggers as concrete
                         numbers, not just a sentence.
Learning: Match the tool to today's real query shapes; simpler infrastructure is a feature.

Signals
   Amazon LPs:        primary: Invent and Simplify, Frugality
                      secondary: Are Right, A Lot, Dive Deep
   Google G&L themes: challenging the status quo, intellectual humility (the trade-off note)
   Question families: simplification, cost saving, data-driven decision, technical trade-off,
                      challenging an existing decision

Likely follow-ups
   Q1: Weren't you worried about extra load on the main database?
   A1: Yes, that was the main risk. 2 GB and three query shapes is small for Postgres, the
       benchmark ran our real query shapes, and the flag meant we could switch back in seconds
       if DB load rose.
   Q2: Why did the team have Elasticsearch in the first place?
   A2: It was chosen when search was expected to grow into something bigger, and that growth
       didn't happen. Not a bad decision then; just not the right one any more.
   Q3: How did you avoid wrong results during the switch?
   A3: Postgres was already the source of truth, so there was no data to move. Before moving
       traffic I compared results from both for a sample of queries, then switched behind the
       flag.
   Q4: Why trigram on top of full-text search?
   A4: Full-text search works on words; people type partial invoice numbers and half names.
       A trigram index handles those substring and near-match lookups.
   Q5: What if someone wants relevance-ranked fuzzy search tomorrow?
   A5: Then a search engine is the right tool again, and that's written in the decision doc.
       I'd rather add it back when the need is real than run it for years "just in case".

30-second version:
   "At Ledgerly we ran a three-node Elasticsearch cluster just for invoice search, about three
   query shapes over 2 GB, and it failed twice in a quarter. I proposed moving it to PostgreSQL
   full-text search with a trigram index, benchmarked it at 45 ms p95 against 60 on
   Elasticsearch, and migrated behind a feature flag over three weeks. We saved about 3.5 lakh
   rupees a month and removed an on-call runbook, and I documented when Elasticsearch should
   come back."

2-minute version (beats):
   0:00-0:20  3-node ES, only ~3 query shapes, 2 GB, failed twice in a quarter.
   0:20-1:20  Real query shapes from logs -> Postgres FTS + trigram -> benchmark 45 vs 60 ms
              -> trade-off written down -> 3-week flagged migration.
   1:20-2:00  ~₹3.5 lakh/month, 1 runbook gone. Learning: tool for today's needs.

Confidential? If infra costs are confidential, say "a six-figure rupee saving every month".
Last rehearsed: ______    Told in: ______
```

Card pe notes:

- Simplification story mein **trade-off ka note** sabse mature hissa hai. "Postgres always better hai" bolna galat aur risky hai; "hamare 3 query shapes ke liye better tha, aur ye trigger aaye toh ES wapas" bolna "Are Right, A Lot" dikhata hai.
- Ye story ~3 saal purani hai (pichhli company). Recency ke rule se ye borderline hai, par Frugality ke liye Kabir ki doosri story (S7) bhi Ledgerly ki hai. Isliye ise rakha, aur Frugality ke liye ek recent Tealcart story mine karna homework hai (neeche gap analysis).
- Postgres full-text aur indexes ki background [sql-12](#/topic/sql-12) mein, search engines [hld-25](#/topic/hld-25) mein.

### S7. Hard deadline with a scope cut (handle: "compliance in 5 weeks")

```text
STORY CARD  S7 : Compliance in 5 weeks
=====================================================================
Hook: An 8-week compliance feature had a hard 5-week deadline; I split must-haves from later,
      shipped 2 days early with zero compliance misses, and paid the debt in the next 4 weeks.
When / where:      Ledgerly (previous job), e-invoicing; 2.5+ years ago
My role:           Software Engineer; I owned the integration and proposed the scope split
Others involved:   Product manager and my manager (agreed to the split); ops (used the
                   fallback screen)

S  A compliance rule: e-invoices had to carry a government-issued reference number by a fixed
   date, 5 weeks away. Our estimate for the full feature was 8 weeks.
T  Missing the date would hurt every customer using us for invoicing. Squeezing 8 weeks of work
   into 5 with overtime was not a plan.
A  - I listed every piece of the feature and mapped each one to "the rule needs this" or
     "nice to have".
   - I kept as must-haves: generate, store and print the reference; retries with idempotency
     keys so a timeout could never create a duplicate; a manual fallback screen if the
     automatic flow failed.
   - I moved to "later": bulk re-sync of older invoices, analytics.
   - I took the split, with the mapping, to the PM and my manager, and we agreed.
   - I documented the debt: what we skipped, the risk, and when we'd do it.
R  - Shipped the must-haves 2 days before the deadline; zero compliance misses.
   - Shipped the rest in the next 4 weeks, as documented.
Numbers to remember: deadline 5 weeks away | full estimate 8 weeks | shipped 2 days early |
                     zero compliance misses | rest shipped in the next 4 weeks
What I'd do differently: add a small dashboard of failed reference generations on day one,
                         instead of relying only on people noticing the fallback screen.
Learning: Under a hard deadline, cut scope, never the quality of the must-haves, and write
          the debt down.

Signals
   Amazon LPs:        primary: Deliver Results, Bias for Action
                      secondary: Customer Obsession, Frugality
   Google G&L themes: bias to action, comfort with ambiguity, doing the right thing
   Question families: tight deadline, prioritisation, trade-offs under pressure,
                      negotiating scope, delivering with less

Likely follow-ups
   Q1: Why were idempotency keys a must-have and not "later"?
   A1: The external call could time out after a reference was created. A retry without an
       idempotency key per invoice could produce a second reference for the same invoice, and
       that is a compliance problem, not a cosmetic one.
   Q2: Did product push back on the "later" list?
   A2: The PM's main question was whether anything on it was legally required. Mapping each
       item to the rule answered that, so the conversation was short.
   Q3: What if you had still been late?
   A3: The fallback screen was the safety net: ops could handle the reference manually. And I
       would have raised it the moment a must-have slipped, not on the last day.
   Q4: Did you just work overtime?
   A4: Some long days near the end, but the plan never depended on that; the scope cut did
       the work.
   Q5: How did the debt not get forgotten?
   A5: It was written down with the risk and the plan, as tickets, and we shipped it in the
       next 4 weeks.

30-second version:
   "At Ledgerly a compliance rule said e-invoices had to carry a government-issued reference
   number by a fixed date five weeks away, and the full feature was estimated at eight weeks. I
   split it into must-haves, which were generating, storing and printing the reference,
   idempotent retries and a manual fallback, and things that could wait, like bulk re-sync and
   analytics. We shipped the must-haves two days early with zero compliance misses, and the
   rest in the next four weeks."

2-minute version (beats):
   0:00-0:20  Fixed compliance date, 5 weeks; estimate 8 weeks.
   0:20-1:20  Mapped every piece to the rule -> must-have vs later -> why idempotent retries
              and fallback were must-haves -> agreed with PM and manager -> debt documented.
   1:20-2:00  2 days early, zero misses, rest in 4 weeks. Learning: cut scope, not quality.

Confidential? Don't name the customer segment or the specific regulation beyond
"an e-invoicing rule".
Last rehearsed: ______    Told in: ______
```

Card pe notes:

- Deadline story ka trap: "humne 3 weekends kaam kiya aur deliver kar diya". Ye mehnat dikhata hai, judgement nahi. Kabir ki story ka hero **scope split** hai, overtime nahi (Q4 isi ko address karta hai).
- "Quality of must-haves cut nahi ki": idempotent retries ko must-have rakhna batata hai ki tum risk samajhte ho. Idempotency ki detail [hld-17](#/topic/hld-17) mein.
- Ye bhi pichhli company ki story hai. Deliver Results ke liye Kabir ke paas S1 aur S9 secondary hain; isliye ye theek hai.

### S8. Contract tests across teams (handle: "contract tests")

```text
STORY CARD  S8 : Contract tests
=====================================================================
Hook: Breaking API changes between three teams caused 6 incidents in a quarter; with no
      authority over the other teams, I got 4 teams to adopt consumer-driven contract tests,
      and incidents went from 6 to 1.
When / where:      Tealcart (current job), across the Orders, Payments and Catalog teams
My role:           Software Engineer II on Orders; no authority over the other teams
Others involved:   Engineers on the other teams who paired with me on their first contracts

S  Breaking API changes between Orders, Payments and Catalog caused 6 incidents in one quarter.
   Each team tested its own service; nobody tested the agreements between services.
T  I wanted consumer-driven contract tests in CI, but I couldn't tell other teams what to do.
A  - I wrote an RFC: the 6 incidents, what contract tests would have caught, the cost per team.
   - I built the setup for my own service first, so the proposal came with working code.
   - I ran a 30-minute demo: a breaking change failing the provider's build before merge.
   - I offered to pair with each team on their first contract, so getting started cost them
     very little.
R  - 4 teams adopted it within one quarter.
   - Breaking-change incidents went from 6 to 1 the next quarter.
Numbers to remember: 6 incidents in a quarter | 30-minute demo | 4 teams adopted within one
                     quarter | 6 -> 1 incidents the next quarter
What I'd do differently: bring in an engineer from another team as a co-author of the RFC from
                         the start; adoption is faster when it isn't "the Orders team's idea".
Learning: Influence without authority means making "yes" easy: a working example, a small
          first step, and my own time.

Signals
   Amazon LPs:        primary: Think Big
                      secondary: Earn Trust, Ownership, Invent and Simplify
   Google G&L themes: collaboration, challenging the status quo, bias to action
   Question families: influence without authority, cross-team work, leading a change,
                      proudest achievement, persuading people who disagree

Likely follow-ups
   Q1: Did anyone push back?
   A1: Yes: added CI time, and "who fixes a broken contract?". I showed the CI time on my own
       service, and proposed that whoever's change breaks a contract talks to the consumer
       before merging.
   Q2: What was the one incident in the next quarter?
   A2: It came through an endpoint that had no contract yet, so that became the next contract
       we wrote. Contract tests only protect what they cover.
   Q3: Why not ask the managers to mandate it?
   A3: A mandate gets compliance, not ownership; teams would write the thinnest contracts
       possible. Showing it on my service and pairing got teams that actually wanted it.
   Q4: Why contract tests and not end-to-end tests or API versioning?
   A4: End-to-end tests across three teams' services are slow and flaky. Versioning helps, but
       doesn't tell a provider that a field it's removing is still used. A consumer-driven
       contract tells the provider exactly what consumers depend on, at build time.

30-second version:
   "At Tealcart, breaking API changes between Orders, Payments and Catalog caused six incidents
   in one quarter. I had no authority over the other teams, so I wrote an RFC, built
   consumer-driven contract tests for my own service first, ran a thirty-minute demo, and
   offered to pair with each team on their first contract. Four teams adopted it within a
   quarter, and breaking-change incidents went from six to one the next quarter."

2-minute version (beats):
   0:00-0:20  6 incidents in a quarter from breaking API changes across 3 teams. No authority.
   0:20-1:30  RFC with the incidents -> my own service first -> 30-min demo (breaking change
              fails the build) -> pairing offer -> pushback on CI time and ownership, answered.
   1:30-2:00  4 teams in a quarter; 6 -> 1. The 1: an endpoint without a contract. Learning.

Confidential? Don't name internal services beyond the three domain names.
Last rehearsed: ______    Told in: ______
```

Card pe notes:

- "Influence without authority" ka formula: **data (6 incidents) → khud pe pehle (own service) → dikhao (demo) → aasaan banao (pairing) → pushback suno.** "Maine manager se bolwa diya" is story ko maar deta hai (Q3).
- Ye Kabir ki sabse "senior" story hai: impact chaar teams tak. L5 ke liye interviewer isi tarah ka scope dhoondhta hai.
- Q2 ka honest jawab ("1 incident bacha, kyunki us endpoint ka contract nahi tha") 6 → 0 ka jhooth bolne se kahin behtar hai, aur ek learning bhi deta hai.

### S9. Flaky tests and a quality bar (handle: "flaky CI")

```text
STORY CARD  S9 : Flaky CI
=====================================================================
Hook: About 12% of our builds failed for no code reason and people had stopped trusting CI; I
      found 3 root causes, got flaky failures under 1% and median CI time from 19 to 11 min.
When / where:      Tealcart (current job), the Orders service repository
My role:           Software Engineer II; I took it on and drove the fixes
Others involved:   Teammates who followed the new quarantine rule

S  About 12% of Orders builds failed for no code reason. People re-ran builds by habit and had
   started ignoring real failures.
T  A CI that nobody trusts is worse than no CI: real bugs were getting waved through. I wanted
   the signal back.
A  - I tracked every failed build for 2 weeks: test, error, and whether a re-run passed.
   - The data showed 3 root causes: shared test-database state between test classes;
     Thread.sleep timing in async tests; date tests that depended on the machine's time zone.
   - I fixed each one: a fresh Testcontainers database per test class; polling until a
     condition holds (Awaitility-style) instead of fixed sleeps; an injected Clock so tests
     control time.
   - I added a "quarantine" label: a new flaky test gets quarantined and must be fixed within a
     sprint, so the problem can't creep back.
R  - Flaky failures fell to under 1% of builds.
   - Median CI time went from 19 to 11 minutes.
Numbers to remember: ~12% flaky builds | 2 weeks of tracking | 3 root causes | under 1% |
                     median CI 19 -> 11 min
What I'd do differently: automate the flaky-test tracking in CI, so the next regression shows
                         up on a dashboard instead of after two weeks of manual tracking.
Learning: Measure before fixing, and restore trust in a signal before adding more signals.

Signals
   Amazon LPs:        primary: Insist on the Highest Standards
                      secondary: Dive Deep, Ownership, Deliver Results
   Google G&L themes: bias to action, doing the right thing, challenging the status quo
   Question families: high standards / quality, fixing something everyone tolerated,
                      data-driven decision, improving team productivity

Likely follow-ups
   Q1: Why did CI get faster with a database container per test class?
   A1: Fixed sleeps always waited their full time; polling returns as soon as the condition
       holds. And once test classes stopped sharing database state, they could run in parallel.
   Q2: How did you find time for this?
   A2: Tracking took a few minutes a day. When I showed the data in a retro, the fixes were
       planned as normal sprint work instead of a side project.
   Q3: How do you stop people from quarantining everything?
   A3: A quarantined test needs an owner and a ticket, and the rule is fixed within a sprint.
       Quarantine is a short stay, not a bin.
   Q4: Why an injected Clock for the date tests?
   A4: Tests that read the real clock depend on the machine's time and zone. With a Clock passed
       in, the test fixes the time, and the code under test doesn't change behaviour.

30-second version:
   "In our Orders repo about 12% of builds failed for no code reason, and people had started
   re-running and ignoring real failures. I tracked every failure for two weeks and found three
   causes: shared test-database state, sleep-based timing in async tests, and time-zone
   dependent date tests. I fixed them with a Testcontainers database per test class, polling
   instead of sleeps and an injected clock, and added a quarantine rule for new flaky tests.
   Flaky builds went under 1%, and median CI time went from 19 to 11 minutes."

2-minute version (beats):
   0:00-0:20  12% flaky, people ignoring real failures: the real risk.
   0:20-1:30  2 weeks of tracking -> 3 root causes -> 3 fixes (Testcontainers, polling,
              injected Clock) -> quarantine rule so it stays fixed.
   1:30-2:00  Under 1%; 19 -> 11 min median. Learning.

Confidential? Fine as is.
Last rehearsed: ______    Told in: ______
```

Card pe notes:

- "Insist on the Highest Standards" story mein standard **doosron pe thopna** nahi, ek **system** banana dikhana hai (quarantine rule). Story "maine sab ke PRs reject kiye" nahi hai.
- Pehle 2 hafte measure kiya, phir fix kiya: ye Dive Deep bhi hai. Interviewer "kaise pata chala ki yahi 3 causes hain?" poochhe toh jawab data hai.
- Techniques ki detail: Testcontainers [spring-17](#/topic/spring-17), injected `Clock` [mc-02](#/topic/mc-02).

### S10. A teammate who blocked reviews (handle: "slow reviewer")

```text
STORY CARD  S10 : Slow reviewer
=====================================================================
Hook: A senior peer's harsh, slow reviews were blocking the team; I checked my own PRs first,
      then a private 1:1 turned it into shared rules, and review time fell from ~3.5 days to
      under 1 day.
When / where:      Tealcart (current job), my own team
My role:           Software Engineer II; his peer, no authority over him
Others involved:   The senior peer; the rest of the team (agreed to the new review rules)

S  A senior peer on my team left long, sometimes harsh review comments and sat on PRs for 3-4
   days. The whole team was slowing down.
T  Fix the review bottleneck without turning it into a fight, and without going over his head
   first.
A  - I first looked at my own PRs: some were too large to review properly. That part was on me.
   - I asked him for a private 1:1 and asked what he was optimising for in reviews. He had been
     burnt by production bugs, and he was overloaded.
   - So it wasn't attitude; it was risk plus load. I proposed: PRs under ~400 lines, a review
     checklist we'd write together, and a 24-hour review SLA shared across the whole team so
     the load was spread.
   - We wrote the checklist together and the team agreed to the rules.
R  - Review time fell from ~3.5 days to under 1 day.
   - He later co-owned the checklist.
Numbers to remember: PRs waiting 3-4 days | PRs under ~400 lines | 24-hour review SLA shared
                     by the team | review time ~3.5 days -> under 1 day
What I'd do differently: have the conversation sooner; I stayed annoyed for too long before
                         asking one simple question.
Learning: Before judging someone's behaviour, ask what they're optimising for.

Signals
   Amazon LPs:        primary: Earn Trust
                      secondary: Have Backbone; Disagree and Commit,
                      Strive to be Earth's Best Employer, Insist on the Highest Standards
   Google G&L themes: collaboration, intellectual humility, valuing feedback, empathy
   Question families: conflict with a peer, difficult colleague, giving feedback,
                      improving team process, a time you changed your own behaviour

Likely follow-ups
   Q1: What if the 1:1 hadn't worked?
   A1: I'd have gone to our manager, framed as a team process problem with the review-time
       data, not as a complaint about a person.
   Q2: Why not go to the manager first?
   A2: He had never heard the concern from me directly. Escalating first would have hurt trust
       for no reason.
   Q3: How did you measure review time?
   A3: Time from PR opened to approval, from our repository's PR data, before and after.
   Q4: Were his comments actually wrong?
   A4: Mostly right, sometimes harsh in tone. The checklist moved the important points into
       something agreed up front, so comments got shorter and less personal.
   Q5: What did you change about yourself?
   A5: Smaller PRs. Some of the delay came from my own oversized PRs, so the ~400-line rule
       applied to me first.

30-second version:
   "A senior peer on my team was leaving long, sometimes harsh reviews and sitting on PRs for
   three or four days. I first checked my own PRs, and some were too big. Then I had a private
   one-on-one and asked what he was optimising for: he'd been burnt by production bugs and was
   overloaded. We agreed on PRs under about 400 lines, a review checklist we wrote together,
   and a 24-hour review SLA shared across the team. Review time fell from about three and a
   half days to under one, and he later co-owned the checklist."

2-minute version (beats):
   0:00-0:20  Senior peer, harsh + slow reviews, 3-4 days, team slowing.
   0:20-1:30  Checked my own PRs first -> private 1:1, asked what he optimises for -> burnt by
              prod bugs + overloaded -> 3 proposals (size, checklist, shared SLA) -> together.
   1:30-2:00  ~3.5 days -> under 1 day; he co-owned the checklist. Would have escalated if the
              1:1 failed. Learning.

Confidential? Never name or describe the peer in a way that identifies him.
Last rehearsed: ______    Told in: ______
```

Card pe notes:

- Peer conflict ka best structure: **pehle apni galti dekho → private baat → unki motivation poochho → system-level solution → result.** Villain koi nahi hai: peer ka concern (prod bugs) valid tha.
- Q1/Q2 zaroor taiyaar rakho: "escalate kab karte?" lagbhag har conflict story pe aata hai. Jawab: pehle seedhi baat, phir manager, aur manager ke paas bhi data ke saath, shikaayat ke saath nahi.
- Q5 ("tumne apne andar kya badla?") conflict story ka chhupa hua test hai. Kabir ka jawab (apne bade PRs) usi action se aata hai jo story ke pehle bullet mein hai, isliye natural lagta hai. Apne card mein bhi ek aisa "maine khud kya badla" point rakho, aur usme koi number tabhi daalo jab verified ho: card ka har number interview mein "fact" ban jaata hai.

## Bad card vs good card: teen rewrites

Bank ki quality card ki quality hai. Teen common tareeke jinse log card (aur phir answer) kharab karte hain, Kabir ki hi stories pe:

### Rewrite 1: vague claim (S9)

> "We had a lot of flaky tests, so I fixed them and CI became much better. Quality is very important to me and I always try to maintain high standards."

**Kyun kamzor hai:** koi number nahi (kitna flaky? kitna better?), koi root cause nahi, aur "quality is very important to me" ek claim hai, evidence nahi. Interviewer ki notes mein likha jaayega: "fixed flaky tests, no detail". Standards story mein standard **dikhana** hota hai, bolna nahi.

**Improved:**

> "In our Orders repo about 12% of builds failed for no code reason, and people had started re-running builds and ignoring real failures. I tracked every failure for two weeks and found three causes: shared test-database state, sleep-based timing in async tests, and time-zone dependent date tests. I fixed each one, and added a quarantine rule so new flaky tests get fixed within a sprint. Flaky builds went under 1%, and median CI time dropped from 19 to 11 minutes."

### Rewrite 2: team story, koi "I" nahi (S5)

> "Our team has a really good onboarding culture. When two new joiners came, we all helped them, gave them tickets and they did very well. They became productive very quickly."

**Kyun kamzor hai:** "we all helped" se interviewer ko pata hi nahi chalta ki tumne kya kiya. "Very well", "very quickly" ka koi matlab nahi. Mentoring signal zero.

**Improved:**

> "When two freshers joined my team in the same month, I volunteered to own their onboarding. I wrote a first-30-days runbook with local setup, an architecture map and ten starter tickets ranked by difficulty, paired with them twice a week, and had them shadow on-call. Both shipped production changes in week three, and one joined on-call in week six, when the team average had been about twelve weeks."

### Rewrite 3: failure jisme galti kisi aur ki hai (S3)

> "There was an incident where a configuration issue caused some extra discounts. It was really a gap in our review process, QA also didn't catch it, but we rolled back quickly and things were fine."

**Kyun kamzor hai:** passive voice ("a configuration issue caused"), blame process aur QA pe, numbers gayab, koi learning nahi. Failure question ka asli test ownership hai, aur ye answer usi mein fail hota hai. Amazon ke liye Earn Trust aur Ownership, Google ke liye intellectual humility, dono gaye.

**Improved:** S3 ka 30-second version (upar card mein): "a config default **I** changed", "**I** raised it myself", "~1,900 orders, about 2.1 lakh rupees", teen fixes, ek line ki learning.

::: warn
Card ko poora script bana dena bhi ek kharabi hai. 300 shabdon ka paragraph interview mein yaad nahi aata, aur jab aadha yaad aata hai toh tum atak jaate ho. Card pe beats + numbers + follow-ups; sirf 30-second version word-for-word.
:::

## Coverage matrix: kaunsi story kahan kaam aati hai

Cards ke "Signals" field se ek matrix banao. Ye tumhe do cheezein batata hai: (1) interview mein kis sawaal pe kaunsi story, aur (2) bank mein kya **missing** hai.

### Amazon Leadership Principles × S1–S10

**P** = primary (story isi LP ke liye bani hai), **s** = secondary (is angle se bhi sunaa sakte ho). LP names Amazon ke official naam hain (16 LPs); har LP ka matlab [beh-02](#/topic/beh-02) mein.

| Leadership Principle | S1 | S2 | S3 | S4 | S5 | S6 | S7 | S8 | S9 | S10 | Primary count |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Customer Obsession | P | s | | P | | | s | | | | 2 |
| Ownership | P | | P | | P | | | s | s | | 3 |
| Invent and Simplify | | | | P | | P | | s | | | 2 |
| Are Right, A Lot | | P | | | | s | | | | | 1 |
| Learn and Be Curious | | | P | s | | | | | | | 1 |
| Hire and Develop the Best | | | | | P | | | s | | s | 1 |
| Insist on the Highest Standards | | | s | | | | | | P | s | 1 |
| Think Big | | s | | | | | | P | | | 1 |
| Bias for Action | P | | | | | | P | | | | 2 |
| Frugality | | | | | | P | s | | | | 1 |
| Earn Trust | | s | P | | | | | s | | P | 2 |
| Dive Deep | P | | | s | | s | | | s | | 1 |
| Have Backbone; Disagree and Commit | | P | | | | | | | | s | 1 |
| Deliver Results | s | | | s | | | P | | s | | 1 |
| Strive to be Earth's Best Employer | | | | | s | | | | | s | 0 |
| Success and Scale Bring Broad Responsibility | | | | | | | | | | | 0 |

### Google G&L themes aur Meta prep list × S1–S10

Google ka Googleyness & Leadership (G&L) round jin themes ke liye commonly describe kiya jaata hai (ambiguity, humility, feedback, collaboration...; detail aur recent changes [beh-03](#/topic/beh-03) mein), aur Meta ke behavioral round ke liye ek **commonly circulated prep list**. Meta ke internal signal names public nahi hain; ye list prep material se hai, official nahi.

| Theme | Kabir ki stories | Note |
|---|---|---|
| G&L: comfort with ambiguity | S4, S7 | |
| G&L: intellectual humility | S2, S3, S10 | S2 ka "he was right about inventory" sabse strong |
| G&L: collaboration | S2, S5, S8, S10 | |
| G&L: valuing feedback | S3, S10 | Dono partial: "feedback mila aur badla" wali dedicated story nahi |
| G&L: bias to action | S1, S7, S9 | |
| G&L: doing the right thing | S1, S3 | |
| G&L: challenging the status quo | S2, S6, S8, S9 | |
| G&L: inclusiveness / helping others | S5 | Sirf ek |
| Meta prep list: conflict | S10, S2 | |
| Meta prep list: ambiguity | S4, S7 | |
| Meta prep list: growth | S3, S10 | |
| Meta prep list: drive / proactivity | S1, S8, S9 | |
| Meta prep list: communication | S8, S2 | |

### Question family index (ye page interview se pehle dekhna hai)

| Question family | Typical wording | Pehli choice | Backup | Kya stress karna hai |
|---|---|---|---|---|
| Peer se conflict | "Tell me about a conflict with a coworker" | S10 | S2 | Pehle apni galti, private 1:1, unki motivation |
| Senior/manager se disagreement | "A time you disagreed with your manager or a senior engineer" | S2 | S10 | Data, prototype, jo unka sahi tha woh maana, commit |
| Failure / mistake | "Tell me about a time you failed" | S3 | **gap** | Khud bataya, cost, fixes, learning |
| Galat the, mann badla | "A time you were wrong" | S2 (inventory part) | S3 | Kya signal mila jisse mann badla |
| Tight deadline | "A time you had to deliver under a tight deadline" | S7 | S1 | Scope cut, quality nahi |
| Production incident / pressure | "Tell me about a high-pressure situation" | S1 | S3 | Reversible lever pehle, roles saaf |
| Ambiguity | "A time requirements were unclear" | S4 | S7 | Observe, reframe, agree, ship small |
| Customer focus | "A time you went out of your way for a customer" | S4 | S1 | Customer ka asli problem |
| Influence without authority | "Convinced people who didn't report to you" | S8 | S2 | Khud pe pehle, demo, aasaan banao |
| Mentoring | "A time you helped someone grow" | S5 | S8 | Unka result, tumhara nahi |
| Simplify / innovate | "Simplified a complex system" | S6 | S4 | Real query shapes, trade-off note |
| Cost / frugality | "Did more with less" | S6 | S7 | ₹ ya effort bachaaya, kya chhoda |
| High standards | "Raised the quality bar" | S9 | S3 | Measure, fix, rule jo tike |
| Data-driven decision | "A decision you made with data" | S2 | S6 | Number kaise mila |
| Hardest bug / dive deep | "The hardest problem you debugged" | S1 | S9 | Trace → plan → root cause |
| Beyond your role | "Took on something outside your responsibilities" | S1 | S5 | Kyun kiya, kisse poochha |
| Proudest work | "What are you most proud of?" | S8 | S1 | Scope aur log |
| Feedback received | "Tough feedback you received and acted on" | **gap** | S10 (partial) | |
| Learning fast | "Learnt something new quickly" | **gap** | S6 (partial) | |
| Prioritisation | "Competing priorities" | S7 | **gap** | |

### Gap analysis: khaali column = mining homework

Kabir ka bank achha hai, par matrix saaf batata hai kahan kamzor hai. Rule: **har Amazon LP ke liye kam se kam 2 stories (primary ya secondary), jinme ek primary; har common question family ke liye ek pehli choice aur ek backup.** Kabir ke gaps:

| Gap | Kyun problem hai | Mining prompt (upar ke joggers) |
|---|---|---|
| Success and Scale Bring Broad Responsibility: koi story nahi | Amazon ka LP hai; ek interviewer ko assign ho sakta hai | Jogger 28: security, privacy, data ya compliance issue jo tumne khud uthaya |
| Strive to be Earth's Best Employer: koi primary nahi | Same | Jogger 25: on-call load, burnout, team process jo behtar kiya |
| Hire and Develop the Best: sirf S5 strong (S8, S10 mein sirf chhote angles) | Ek hi asli story; do interviewers ne poocha toh repeat | Jogger 23–24: interviews liye? kisi ki promotion mein madad? |
| Frugality: S6 aur S7, dono pichhli company ki | Recency kamzor | Jogger 17: Tealcart mein koi cost, CI time ya on-call load kam kiya? |
| Failure ka backup nahi | Failure ka sawaal ek loop mein do baar aa sakta hai ("failed" + "missed a deadline" + "wrong") | Jogger 5–8: chhoti galti bhi chalegi agar learning asli ho |
| Feedback received: dedicated story nahi | Google/Meta mein bahut common | Jogger 27 + apni appraisal ka "area of improvement" |

::: tip
Gap bharne ke liye kisi story ko **khinch-taan ke** fit mat karo. Kabir S3 ko "Success and Scale" pe force kar sakta hai ("I cared about the customers"), par interviewer turant samajh jaayega ki story us LP ke baare mein nahi hai. Sahi tareeka: joggers se ek asli, chhoti story dhoondho. Chhoti sachchi story > badi khinchi hui story.
:::

## Angle shifting: ek story, chaar sawaal

Ek achhi story 3–4 sawaalon ka jawab hai, par **same tareeke se sunaai** nahi jaati. Angle badalne ka matlab hai: kaunsa hissa expand karna hai, kaunsa 1 line mein khatam karna hai, aur kis line se shuru karna hai. Facts wahi rehte hain; spotlight badalti hai.

S1 (sale-day N+1) chaar alag sawaalon pe:

| Angle (sawaal) | Opening line | Expand karo | Chhota karo | Close |
|---|---|---|---|---|
| **Ownership**: "a time you took on something outside your responsibilities" | "I wasn't on call that night, but..." | Join karne ka decision, on-call ke saath roles split, follow-ups (alerts, test, postmortem) | Query plan ki technical detail | "...and I wrote the postmortem so it wouldn't happen again" |
| **Dive Deep**: "the hardest problem you debugged" | "Our payment API's p99 went from 350 milliseconds to over 4 seconds, and the gateway looked fine..." | Traces → identical SELECTs → N+1 → query plan → missing composite index; kaise rule out kiya | Comms, manager approval | "...the query-count check now catches this class of bug at build time" |
| **Customer Obsession**: "a time you put the customer first" | "On our biggest sale night, 2.3% of customers trying to pay were failing..." | Offers band karne ka trade-off: badge vs payment; customer-facing metric ki recovery | Index migration ki detail | "...losing offer badges for one night was the right price for working payments" |
| **Pressure / Bias for Action**: "a high-pressure situation" | "It was 9:40 at night on a sale day, and payments were failing..." | Calm process: roles, most reversible lever, 25 minutes to the flag | Next-day load test | "...reversible lever first, proper fix in daylight" |

Ownership angle ka poora 2-minute answer kuch aisa sunaai deta hai (ye bola hua version hai, card nahi):

> "This was on the night of a big festive sale at Tealcart, where I work on the Orders and Payments team. At 9:40 pm an alert came into our team channel: the payment-confirmation API's p99 latency had jumped from around 350 milliseconds to 4.1 seconds, and about 2.3% of payments were failing with timeouts, against a normal 0.3%.
>
> I wasn't on call that night. But it was peak traffic and customers were failing to pay, so I joined the incident channel and asked the on-call engineer if I could take the investigation while they handled communication.
>
> I pulled traces for the slow requests and saw the same query on our order_items table running once per line item: an N+1, coming from a new offers enrichment. The query plan showed there was no composite index on order_id and status either, so each of those queries was slow too. A real fix meant changing a query and adding an index on a hot table at peak, which I didn't want to rush. The offers feature had a flag, so I proposed switching it off; my manager approved, and we flipped it at 10:05. Within six minutes the error rate was back to 0.4%.
>
> The next day I replaced the N+1 with one batched query, added the index with an online migration, and load-tested at three times sale traffic before turning offers back on. p99 settled at 380 milliseconds. I also didn't want this class of bug to come back, so I added a p99 alert per endpoint and a query-count check in our integration tests, and I wrote the blameless postmortem.
>
> What I took from it: use the most reversible lever first, then fix it properly, then make it hard to repeat."

::: interview
**Same loop, same story?** Ek loop mein same story do interviewers ko sunaane se bacho; equally strong doosri story ho toh woh lo. Debrief mein interviewers notes compare karte hain, aur "S1 dono rounds mein aaya" ka matlab nikalta hai "bank patla hai". Isliye card pe "Told in" field hai. Majboori mein (sirf tab) poore loop mein max 2 baar, alag angle se, aur khud bol do: "I mentioned this incident to your colleague from the ownership side; here I'll focus on how I debugged it." Ek hi interviewer ke saath ek story do baar kabhi nahi. Amazon-specific reuse rules [beh-02](#/topic/beh-02) mein.
:::

## Compression: 30 seconds, 2 minutes, 5 minutes

Ek hi story ke teen size chahiye, kyunki interview ka time aur interviewer ka interest badalta rehta hai:

| Version | Kab | Kya hota hai andar |
|---|---|---|
| **30 seconds** (~70–90 words) | Time kam ho ("we have 5 minutes, quickly..."), "tell me about yourself" mein ek highlight, ya jab interviewer ek round mein 4–5 sawaal tezi se pooch raha ho | Situation 1 line, 2–3 actions, 1–2 numbers. Phir ruk jao: "Happy to go deeper into any part." |
| **2 minutes** (~250–300 words) | Default. Har behavioral sawaal ka pehla jawab | Poora STAR, time budget [beh-01](#/topic/beh-01) wala (S+T ~20%, A ~60%, R ~20%) |
| **5 minutes** | Hiring-manager rounds, "walk me through that decision in detail", project-flavoured behavioral rounds | 2-minute version + technical reasoning + alternatives + aftermath. Aksar interviewer khud beech mein sawaal pooch ke isko 5 minute bana deta hai |

Yaad rakho: default 2 minute. 5-minute version **kabhi bina poochhe** mat do; interviewer ko follow-ups ke liye jagah chahiye. Lamba bolna confident nahi, unaware lagta hai.

S2 (Kafka vs sync) teeno sizes mein. 30-second version S2 ke card mein hai. **2-minute version** (bola hua):

> "At Tealcart, a staff engineer proposed that when an order is placed, the Orders service should synchronously call four downstream services: inventory, loyalty points, notifications and analytics. My concern was that checkout would then be as slow as the slowest of those four, and a problem in something like loyalty points could fail a customer's order.
>
> Before pushing back, I asked him what the design was optimising for. His reasons were fair: it's simpler, and you get an immediate answer from every service. So I didn't want to argue opinions. I spent two days on a prototype: the order and an OrderPlaced event are written in the same database transaction, the event goes from an outbox table to Kafka, and loyalty, notifications and analytics consume it. Then I simulated a 2-second slowdown in the loyalty service. With synchronous calls, checkout p99 went to 2.6 seconds. With events, it stayed around 310 milliseconds.
>
> I presented that in the design review as data, not as my design against his. He made one strong counterpoint: inventory reservation needs an immediate yes or no, otherwise we might sell stock we don't have. He was right, so I agreed that inventory stays synchronous, and I committed to that fully.
>
> The team adopted events for the other three. Two months later the loyalty service had a 40-minute outage, and checkout wasn't affected at all. That design later became the order-events platform I led.
>
> The lesson for me: when I disagree with someone senior, I bring data, and I concede the part they're right about quickly."

**5-minute version** (beats; yahan script likhna bekaar hai kyunki interviewer beech mein todega):

```text
0:00-0:30  Context: Orders & Payments team (7 engineers), order placement is the hottest path.
           The proposal: 4 synchronous calls. Why it looked reasonable (simple, immediate answers).
0:30-1:30  My concern in one line: checkout availability = product of 4 services' availability,
           latency = the slowest one. I asked him what he was optimising for.
1:30-3:00  The prototype: order + OrderPlaced event in one DB transaction (outbox), a publisher
           sends outbox rows to Kafka. Why not "save order, then publish to Kafka" (dual write:
           crash between the two loses the event). The test: 2 s injected loyalty slowdown.
           Numbers: 2.6 s vs ~310 ms p99. What I did NOT measure (honest limits of a 2-day test).
3:00-4:00  The review: his inventory point (immediate yes/no, else overselling or compensation
           logic). Why he was right. What "commit" meant: inventory stayed a sync call with
           timeouts when I built the platform, and I never reopened it.
4:00-5:00  Aftermath: 40-min loyalty outage, checkout unaffected. It became P1 (I led it, 3
           engineers): idempotent consumers, DLQ with replay, 12 partitions keyed by orderId.
           What I'd do differently: propose the prototype at draft stage.
Likely interrupt points: "why outbox?", "what about ordering?", "what if a consumer is down
for hours?" -> these are the P1 deep-dive questions (beh-05).
```

::: note
5-minute version ka technical hissa ab sirf hiring-manager rounds tak seemit nahi hai. Reports ke hisaab se Google 2026 mein (kuch US teams ke pilot mein) apne G&L round mein **past project ki technical design discussion** jod raha hai; India ya baaki teams pe ye lagu hai ya nahi, confirm nahi hai. Matlab: behavioral round mein bhi apne decisions ko technically defend karne ke liye taiyaar raho. Project ki poori taiyaari [beh-05](#/topic/beh-05) mein.
:::

## Honesty aur verification

### Sirf sachchi stories, aur kyun

Ye track tumhe **asli** experiences ko dhoondhna aur shape karna sikhata hai, kabhi banana nahi. Practical wajah bhi hai, moral ke alawa:

- **Follow-ups 3 level deep jaate hain.** "Query plan mein exactly kya dikha?", "manager ne pehle kya bola?", "doosri team ka kaunsa engineer tha?" Bani hui story doosre level pe hi atakti hai, aur interviewer ye roz dekhta hai.
- **Notes verbatim likhe jaate hain aur debrief mein compare hote hain.** Round 2 mein "2 weeks" aur hiring-manager round mein "a month" bola, toh woh mismatch kisi ki notes mein pakda jaata hai.
- **Background verification (BGV)** employment dates, designation aur last CTC check karta hai (payslips, relieving letter). Story mein "at Tealcart I led the team" aur resume/BGV mein designation "Software Engineer II": ye mismatch offer pe sawaal uthaata hai. Dates ya CTC galat bolna offer withdraw karwa sakta hai.
- **Reference checks**: kuch companies purane manager ya colleague se baat bhi karti hain. Tumhari story ka "my manager approved the flag flip" kabhi check bhi ho sakta hai.

### Numbers: rounding haan, invention nahi

| Situation | Kya bolo |
|---|---|
| Exact number yaad hai aur verified hai | Seedha bolo: "p99 went from 350 ms to 4.1 seconds" |
| Approx yaad hai | "Roughly 12% of builds", "about 1,900 orders" aur bata do kaise measure hua |
| Number kabhi measure hi nahi hua | Proxy do: "Ops asked for it in two more regions", "the runbook was reused by two teams". Number gadho mat |
| Interviewer poochhe "how did you measure that?" | Sachcha method, aur limits bhi: "It's a month-over-month comparison, not a controlled experiment" (S4 card, Q3) |
| Number confidential hai | Range ya % do (neeche) |

Rounding hamesha **neeche ki taraf** ya "about" ke saath. 1,900 ko "2,000" bolna theek hai; "lakhs of orders" bolna jhooth hai.

### Confidential details anonymise karna

Tumhari current company ka naam batana theek hai (resume pe hai). Baaki:

| Detail | Kya karo | Example |
|---|---|---|
| Client / partner ka naam | Generic role | "a payments partner", "a large retail client" |
| Internal codenames, service names | Domain name | "our loyalty service", "the offers enrichment" |
| Revenue, costs, margins (agar confidential) | Range ya relative | "a six-figure rupee saving every month", "roughly a third fewer tickets" |
| Non-public incidents | Generic description, koi date/event naam nahi | "a big festive sale", not the event's brand name |
| Documents, dashboards, screenshots | Kabhi share mat karo, apne notes mein bhi copy mat karo | Card mein apne shabd + rounded numbers |
| Colleagues | Naam kabhi nahi; role bolo | "a staff engineer", "a senior peer on my team" |

::: interview
Interviewer koi detail poochhe jo confidential hai, toh seedha bolo: **"I can't share the exact figure, it's internal, but it was in the low lakhs per month and it came from our cloud bill."** Ye professional lagta hai. Galat lagta hai: number badha-chadha ke bolna, ya poori story pe "sorry, it's confidential" bol dena.
:::

### "I" aur "we" ka hisaab

Card ka "My role" aur "Others involved" field isi liye hai. Rule: **jo tumne kiya, uske liye "I"; jo team ne decide kiya, uske liye "we"; jo kisi aur ne kiya, uska naam (role) lo.** S1 mein Kabir on-call engineer ke comms aur manager ke approval ko credit deta hai, aur isse uski apni investigation zyada credible lagti hai, kam nahi. Doosron ka kaam apne naam karna sabse aasaani se pakda jaane wala jhooth hai: ek follow-up ("how did you do the comms?") aur story toot jaati hai.

## Rehearsal plan: 3 hafte

Story bank likhna aadha kaam hai; baaki aadha **bolna** hai. Ye plan roz ~30–45 minute ka hai, taaki DSA aur baaki prep ke saath chal sake.

| Hafta | Din | Kaam | Output |
|---|---|---|---|
| 1: Mine aur likho | 1 | Sources + 28 joggers, ek shaam: 30–50 raw lines | Raw list |
| | 2 | Scoring table (0–2 × 6), top 12 chuno, slots se match karo | Shortlist + slots |
| | 3–6 | Roz 2–3 cards template mein; har number source se verify | 10 cards |
| | 7 | Coverage matrix + gap analysis; gaps ke liye joggers dobara | Matrix + 1–2 naye cards |
| 2: Bolo aur record karo | 8–11 | Roz 3 stories: 30-second aur 2-minute dono, phone pe record, wapas suno | Recordings |
| | 12 | Angle drill: 3 stories, har ek 2 angles se | Angles card pe |
| | 13–14 | Cards fix karo jo recordings se nikla; question family index final | Final index |
| 3: Mock aur pressure | 15–17 | Random question drill: kisi ko (ya flashcards ko) random sawaal poochne do, 10 second mein story chuno, 2 minute bolo | Retrieval speed |
| | 18–19 | Do full mock behavioral rounds (45 min) kisi dost/colleague ke saath, follow-ups ke saath | Feedback list |
| | 20 | Kamzor stories ka 5-minute version + 3 follow-ups har ek ke liye | Deep versions |
| | 21 | Sirf index page padho. Cards nahi. Neend | Taaza dimaag |

### Recording sunte waqt kya check karna hai

| Check | Achha | Kharab |
|---|---|---|
| Length | 2-minute version 1:45–2:15 | 3+ minute, ya 1 minute mein khatam |
| Situation | 20 second ke andar | Pehle 1 minute sirf context |
| "I" vs "we" | Actions mein "I" | Har line "we" |
| Numbers | Har story mein 2–3 | Koi nahi, ya 10 numbers ki baarish |
| Result | Saaf, aur ek learning | Story "and then we released it" pe khatam |
| Filler | Kabhi kabhi "so" | Har line "basically", "actually", "like" |
| Tone | Baat kar rahe ho | Padh rahe ho (script ki nishaani) |

### Mock partner ke liye script

Dost ko ye de do; usse behavioral interviewer banne ke liye kuch nahi seekhna padega:

```text
1. Pick a random question from this list (or from the flashcards of beh-02 / beh-03).
2. Let them answer. Start a timer; stop them politely at 3 minutes.
3. Ask three follow-ups, one at a time:
   - "Why did you choose that approach? What else did you consider?"
   - "What did the others involved do? What exactly was your part?"
   - "If you did it again, what would you change?"
4. Give feedback on only three things:
   - Could you tell what THEY did, separate from the team?
   - Do you remember at least one number from the answer?
   - Was there a clear result at the end?
5. Repeat with a different question. 4-5 questions = one 45-minute mock.
```

::: tip
Is site ke flashcards bhi random question generator ki tarah kaam aate hain: [beh-02](#/topic/beh-02) aur [beh-03](#/topic/beh-03) ke cards kholo, sirf sawaal padho, aur jawab dene se pehle 10 second mein bolo kaunsi story (S1–S10) aur kaunsa angle. Phir card ka answer dekh ke compare karo. 10 second mein story nahi mili = index pe kaam baaki hai.
:::

### Har interview season se pehle bank refresh karo

- **Brag document se naye wins**: pichhle 6–12 mahine mein kya hua? Naya incident, naya mentoring, naya cross-team kaam.
- **Retire karo**: 3+ saal purani stories ko replace karo agar naya, utna hi strong option hai (Kabir ke liye S6/S7 pehle candidates hain).
- **Numbers update karo**: agar S8 ke baad ek aur quarter guzra aur incidents phir badhe ya ghate, toh woh bhi pata hona chahiye; interviewer "what happened after?" pooch sakta hai.
- **Re-score aur matrix dobara**: naye role ke liye kaunse slots zyada zaroori hain (lead role = mentoring aur influence; startup = ambiguity aur speed).
- **Loop ke dauraan**: har round ke baad "Told in" bharo, taaki agle round mein repeat na ho.

## Quick recap

- Story bank = 8–10 sachchi, chuni hui stories, har ek card pe, 3–4 angles se sunaane layak. 10 × 3–4 angles ≈ 30–40 answers ≈ 90% behavioral sawaal.
- Scripts nahi, **cards**: beats, numbers, follow-ups. Sirf 30-second version word-for-word.
- Stories dimaag se nahi, **sources** se mine karo: git log/PRs, postmortems, on-call history, design docs, retros, appraisals, Slack thank-yous, calendar. 28 joggers ek shaam mein.
- Selection: recent (2–3 saal), tumhara role saaf, measurable result, asli obstacle, SDE-2 scope, 3 level deep defend kar sako. 0–2 × 6 scoring, 9+ = bank mein.
- Mix zaroori: wins, ek failure, senior se conflict, peer se conflict, mentoring, cross-team influence, ambiguity, deadline, quality. Sirf wins = kamzor bank.
- Card template copy karo `notes/behavioral/04-story-bank.md` mein: hook, role vs others, STAR bullets, numbers (verified), learning, signals, follow-ups, 30-sec, 2-min beats, "Told in".
- Coverage matrix (16 LPs × stories, G&L themes, question families) se gaps dikhte hain. Gap bharne ke liye nayi asli story mine karo, purani ko khinch-taan ke fit mat karo.
- Angle shifting: facts same, spotlight alag: opening line, kya expand, kya 1 line mein.
- Teen sizes: 30 sec (time kam), 2 min (default), 5 min (sirf jab maanga jaaye; hiring-manager / project-flavoured rounds).
- Honesty: follow-ups, debrief notes, BGV aur references jhooth pakad lete hain. Rounding theek, invention kabhi nahi; confidential cheezein generic karo, badhao mat.
- Rehearsal: 3 hafte (likho → bolo aur record karo → mocks), mock partner script, flashcards se random drill; har season se pehle refresh.

::: card
@q Story bank kya hai, aur har sawaal ka script likhne se behtar kyun hai?
@a 8–10 sachchi stories, har ek ek card pe (beats, numbers, follow-ups), 3–4 angles se sunaane layak. Behavioral sawaal ~15–20 families mein aate hain aur har story 3–4 families cover karti hai, toh 10 stories ≈ 30–40 answers. Scripts ratte hue lagte hain aur pehle follow-up pe toot jaate hain; card se tum beats yaad rakhte ho aur shabd naturally aate hain.
:::

::: card
@q Bank mein kitni stories rakhni chahiye, aur kyun?
@a 8–10, plus ek deep-dive project. 8 se kam: ek loop mein kai behavioral moments hain (Amazon SDE II mein 4 interviews, har ek mein LP questions), toh stories repeat hongi aur debrief mein dikhega. 10 se zyada: har story ke numbers aur follow-ups yaad rakhna mushkil, quality girti hai. 12 kamzor stories se 9 mazboot behtar.
:::

::: card
@q "Mere paas koi achhi story nahi hai." Stories kahan se dhoondhoge?
@a Dimaag se nahi, sources se: git log aur merged PRs (reverts = failure stories, bahut comments wale PRs = conflict), incident postmortems, on-call history, design docs/RFCs, sprint retros, appraisal self-reviews, Slack/Teams thank-yous, Jira epics, calendar ke 1:1s aur demos. Ek shaam memory joggers ke saath sab likh do; judge baad mein karo.
:::

::: card
@q Kisi story ko bank mein jagah milne ke liye usme kya hona chahiye?
@a Recent (last 2–3 saal), mera role saaf (3–6 actions jo "I" se shuru hon), measurable result ya concrete proxy, asli obstacle (conflict, deadline, ambiguity, risk), SDE-2 scope (feature/service se bada, ideally team-level), aur main use 3 level deep defend kar sakun. 0–2 × 6 criteria score karo: 9+ bank mein, 7–8 backup.
:::

::: card
@q Story bank ke 10 slots kaunse hain?
@a Production crisis/ownership, senior se disagreement + commit, apni failure, ambiguity/customer, mentoring, simplify/cost, deadline/scope trade-off, influence without authority (cross-team), quality bar, peer se conflict. Plus ek project deep dive ke liye ([beh-05](#/topic/beh-05)). Sirf wins wala bank sabse common kamzori hai: failure aur conflict har loop mein poochhe jaate hain.
:::

::: card
@q Story card mein kaunse fields hone chahiye?
@a Handle + one-line hook, kab/kahan, my role vs others involved, S/T/A/R bullets (actions "I" se shuru), verified numbers, what I'd do differently, ek line ki learning, signals (LPs, G&L themes, question families), 3–5 likely follow-ups with answers, 30-second version (word for word), 2-minute beats with timing, confidential notes, aur "Told in" (kis round mein sunaayi).
:::

::: card
@q Card mein "Others involved" field kyun zaroori hai?
@a "I vs we" ka hisaab card pe hi saaf ho jaata hai, aur "team ne kya kiya?" ka jawab taiyaar rehta hai. Doosron ko credit dena (S1 mein on-call engineer ne comms kiya, manager ne flag approve kiya) tumhari apni contribution ko zyada credible banata hai. Doosron ka kaam apne naam karna ek follow-up mein pakda jaata hai.
:::

::: card
@q Angle shifting kya hai? S1 se example do.
@a Facts same, spotlight alag: opening line, kya expand karna hai, kya ek line mein. S1 Ownership ke liye "I wasn't on call that night, but..." se shuru, roles aur follow-ups expand. Dive Deep ke liye p99 numbers se shuru, traces → N+1 → missing index expand. Customer Obsession ke liye "2.3% customers pay nahi kar paa rahe the" se shuru, offer badge vs payment wala trade-off expand.
:::

::: card
@q 30-second, 2-minute aur 5-minute versions kab use karoge?
@a 2 minute default hai, har sawaal ka pehla jawab. 30 second jab time kam ho ya interviewer tezi se kai sawaal pooch raha ho; end mein "happy to go deeper" bolo. 5 minute sirf jab maanga jaaye: hiring-manager rounds, "walk me through that decision", project-flavoured rounds. Bina poochhe lamba bolna confident nahi, unaware lagta hai.
:::

::: card
@q Coverage matrix kaise banate ho aur gap analysis kya batata hai?
@a Har card ke signals se table: rows = 16 Amazon LPs (aur alag table mein G&L themes, question families), columns = stories, P/s marks. Rule: har LP ke liye kam se kam 2 stories, ek primary; har question family ke liye pehli choice + backup. Khaali row = mining homework. Kabir ke gaps: Success and Scale, Earth's Best Employer, failure ka backup, feedback story.
:::

::: card
@q Matrix mein gap mila. Kisi purani story ko us LP pe fit kar doge?
@a Nahi. Khinch-taan ke fit ki hui story interviewer turant pakadta hai (jaise S3 ko "Success and Scale" ki story bolna). Memory joggers se ek nayi, chhoti par sachchi story mine karo: chhoti sachchi story > badi khinchi hui story. Kuch bhi na mile toh interview mein nearest honest story pe bridge karo ([beh-01](#/topic/beh-01)).
:::

::: card
@q Ek hi loop mein same story do interviewers ko sunaa sakte ho?
@a Avoid karo. Debrief mein notes compare hote hain, aur repeat se signal jaata hai ki bank patla hai. "Told in" field se track karo. Majboori ho toh alag angle lo aur khud bata do: "I mentioned this incident to your colleague from the ownership side; here I'll focus on the debugging." Same interviewer ko same story kabhi nahi.
:::

::: card
@q Number yaad nahi, ya kabhi measure hi nahi hua. Kya bologe?
@a Approx yaad hai toh "roughly" + kaise measure hua. Kabhi measure nahi hua toh proxy do ("ops asked for it in two more regions", "two teams reused the runbook"). Number kabhi gadho mat: "how did you measure that?" pe toot jaata hai. Measurement ki limit bhi khud bolo: "a month-over-month comparison, not a controlled experiment".
:::

::: card
@q Confidential details story mein kaise sambhaaloge?
@a Client/partner → generic role ("a payments partner"), internal codenames → domain naam ("our loyalty service"), confidential costs → range ya % ("a six-figure rupee saving every month"), colleagues ke naam kabhi nahi. Documents aur screenshots kabhi share nahi, apne notes mein bhi copy nahi. Rounding theek hai, badhana kabhi nahi. Poochhe toh: "I can't share the exact figure, but..."
:::

::: card
@q Banaai hui ya kisi aur ki story interview mein kyun pakdi jaati hai?
@a Follow-ups 3 level deep jaate hain (exact query plan, kisne kya bola, kya alternative tha). Notes verbatim likhe jaate hain aur debrief mein rounds compare hote hain. BGV dates, designation aur CTC check karta hai, aur kuch companies references bhi leti hain. Sabse simple wajah: jo kaam tumne kiya hi nahi, uske "why" ka jawab tumhare paas nahi hota.
:::

::: card
@q Failure story bank mein kyun zaroori hai, aur S3 ek achhi failure story kyun hai?
@a Failure ka sawaal lagbhag har loop mein aata hai, kabhi do roop mein ("you failed", "you were wrong"). S3 mein galti Kabir ki hai, usne khud bataya, noticing ke 8 minute mein rollback kiya, cost nahi chhupaaya (~1,900 orders, ~₹2.1 lakh), teen system-level fixes diye, aur ek line ki learning hai. QA ya process pe blame nahi. Galti asli hai par career-ending nahi: sahi size.
:::

::: card
@q Brag document kya hai aur kaise rakhte hain?
@a Ek running file jisme har hafte 2–3 lines: kya kiya, kyun important tha, koi number, aur number ka source (dashboard, postmortem). Har Friday 5 minute. Appraisal ke self-review mein kaam aata hai, aur job switch ke time story bank ek shaam mein ban jaata hai, mining ki zaroorat hi nahi padti.
:::

::: card
@q Story 3 saal se purani hai (pichhli company ki). Bank mein rakhoge?
@a Recency rule last 2–3 saal prefer karta hai. Purani story tab rakho jab us slot ke liye wahi best ho, aur batao ki kab ki hai. Kabir ke S6 aur S7 (Ledgerly) isi wajah se bank mein hain, par Frugality ke liye ek recent story mine karna uska homework hai. Har season ke refresh mein purani stories pehle replace karo.
:::

::: card
@q Story bank ki rehearsal 3 hafte mein kaise karoge?
@a Week 1: mine, score, 10 cards likho, har number source se verify. Week 2: roz 3 stories bolo (30 sec aur 2 min), phone pe record karke suno (length, "I" vs "we", numbers, result, filler), angles practise karo. Week 3: random question drill (10 second mein story chuno), do full mocks with follow-ups. Aakhri din sirf question family index padho, cards nahi.
:::

::: card
@q SDE-2 aur senior level ka farak story bank mein kaise dikhta hai?
@a Scope se. SDE-2: apna feature/service, team-level impact, vague ask clear karna (S4), team ko data se convince karna (S2), juniors ki madad (S5). Senior/L5: multiple teams, bina authority ke kai teams ko badalna (S8), org-level process, hiring aur mentoring programs. L5 ka chance chahiye toh bank mein kam se kam 2 stories rakho jinka impact team ke bahar gaya.
:::

::: quiz
@q Ek candidate ne har possible behavioral sawaal ke liye 40 alag paragraphs likh ke ratt liye hain. Interview mein sabse bada risk kya hai?
@options
- Interviewer ko answers bahut chhote lagenge
- Pehla follow-up aate hi script khatam ho jaata hai aur jawab recited lagte hain; beats + follow-ups wale cards behtar hain
- 40 stories Amazon ke 16 LPs ke liye kam padengi
- Koi risk nahi; zyada taiyaari hamesha behtar hai
@answer 2
@explain Scripts retrieval (40 mein se sahi wala dhoondhna) aur follow-ups dono mein haarte hain, aur ratta hua text flat sunaai deta hai. "40 kam hain" galat hai: 8–10 achhi stories × 3–4 angles kaafi hain. Taiyaari zyada hai, par galat shape mein.
:::

::: quiz
@q Ek candidate apne bank ke liye 4 options score kar raha hai. Kaunsa bank mein jaane layak **sabse kam** hai?
@options
- 1 saal purana: payment retries ka bug khud reproduce kiya, root cause dhoondha, fix + test, failed payments 1.1% se 0.4%
- 2 saal purana: PM ka vague ask users se baat karke reframe kiya, 3 hafte mein MVP, 2 teams ne adopt kiya
- 1 saal purana: "We migrated our monolith to microservices over 18 months; I was part of the team."
- 6 mahine purana: ek junior ko on-call ke liye taiyaar kiya, woh 5 hafte mein rotation mein aa gaya
@answer 3
@explain Migration wali story mein candidate ka role saaf nahi ("I was part of the team"), koi result nahi, aur 18 mahine ka kaam 2 minute mein nahi samaata: "mera role" aur "result" dono pe 0. Baaki teeno mein "I" actions, ek obstacle aur ek number ya proxy hai. Bada project hona achhi story ki guarantee nahi.
:::

::: quiz
@q Kabir ki coverage matrix mein "Success and Scale Bring Broad Responsibility" ki row khaali hai. Sabse sahi agla kadam kya hai?
@options
- Memory joggers (jaise "koi security, privacy ya compliance issue jo tumne khud uthaya") se ek asli, chhoti story mine karna
- S3 ko us LP ke liye sunaana, kyunki business ne customers ke orders honour kiye the
- Ek realistic lagne wali story bana lena, kyunki interviewer use verify nahi kar sakta
- Is LP ko ignore karna, kyunki 2021 mein jode gaye LPs interviews mein nahi poochhe jaate
@answer 1
@explain Gap bharne ka sahi tareeka nayi sachchi story mine karna hai. S3 mein orders honour karne ka faisla business ka tha, Kabir ka nahi, toh woh khinch-taan hai. Bani hui story follow-ups, debrief aur references mein toot-ti hai. Aur dono naye LPs official 16 mein hain; unhe ignore karna risk hai.
:::

::: quiz
@q Round 1 mein Kabir ne S1 (sale-day N+1) Ownership ke angle se sunaayi. Round 3 ka interviewer poochta hai: "Tell me about the hardest problem you've debugged." Best choice kya hai?
@options
- S1 hi word-for-word dobara, kyunki ye uski best debugging story hai
- "I already told this to your colleague, please check their notes."
- Ek nayi debugging story jo card pe nahi hai, details wahin soch ke
- S9 (flaky CI): 2 hafte ki tracking se 3 root causes; Dive Deep is story ka secondary signal hai aur ye story is loop mein fresh hai
@answer 4
@explain Same loop mein repeat avoid karo: debrief mein dikhta hai ki bank patla hai. S9 mein Dive Deep secondary signal hai (measure, root causes), toh woh is sawaal ka achha jawab hai. Bina taiyaari ki story follow-ups mein atakti hai, aur interviewer ko colleague ke notes padhne bolna answer hi nahi hai.
:::

::: quiz
@q Failure sawaal pe ek candidate kehta hai: "A configuration issue caused some extra discounts. It was a gap in our review process and QA didn't catch it, but we rolled back quickly." Sabse badi problem kya hai?
@options
- Answer mein rupees ka number nahi hai
- Passive voice aur blame process/QA pe: ownership nahi dikhti, jo failure question ka asli test hai
- Story bahut purani lagti hai
- Rollback ka zikr nahi karna chahiye tha, isse kamzori dikhti hai
@answer 2
@explain "A configuration issue caused" aur "QA didn't catch it" se galti kisi aur ki ho gayi. Failure question ownership, honesty aur learning test karta hai. Number ki kami bhi kamzori hai, par woh doosre number pe hai; blame wala tone answer ko fail karta hai. Fast rollback toh plus point hai.
:::

::: quiz
@q S4 ke baad interviewer poochta hai: "How do you know your dashboard caused the 18% drop in tickets?" Sabse achha jawab kaunsa hai?
@options
- "The data clearly proves it; tickets dropped right after the launch."
- "I'm not really sure, maybe it was something else."
- "It's a strong indication, not a controlled experiment: we compared that ticket category month over month, agents used the list daily, and I knew of no other change in that area. Next time I'd keep a comparison region."
- "The ops lead was very happy with it, so it clearly worked."
@answer 3
@explain Teesra jawab method batata hai, limits khud maanta hai, aur agli baar ka sudhaar deta hai: credible aur mature. Pehla overclaim hai jo agle sawaal pe toot-ta hai. Doosra apne hi result ko gira deta hai. Chautha evidence nahi, opinion hai.
:::

::: quiz
@q Kabir ki pichhli company mein infra costs confidential the. S6 sunaate waqt interviewer exact monthly saving poochta hai. Best response?
@options
- "About 10 lakh a month," taaki impact bada lage
- "Sorry, that whole project is confidential," aur story wahin chhod dena
- Phone pe cloud bill ka screenshot dikha dena
- "I can't share the exact figure, but it was a six-figure rupee saving every month on our cloud bill, plus one less on-call runbook."
@answer 4
@explain Range + source + non-financial impact: confidentiality bhi bachi aur impact bhi dikha. Number badhana jhooth hai (aur ₹3.5 lakh ko 10 lakh bolna seedha invention). Poori story band karna zaroorat se zyada hai. Company ka document dikhana confidentiality todta hai.
:::

::: quiz
@q Interviewer kehta hai: "We have about three minutes left. Quickly, a time you mentored someone?" Kabir ko kya karna chahiye?
@options
- S5 ka 30-second version: runbook, pairing, week 3 aur week 6 ke numbers, phir "happy to go deeper"
- S5 ka 5-minute version, kyunki mentoring senior signal hai
- "We don't have time, let's skip it."
- S8 ka 2-minute version, kyunki cross-team kaam zyada impressive hai
@answer 1
@explain Time kam hai, isliye 30-second version bilkul isi ke liye hai: poori story, 2–3 numbers, aur deeper jaane ka offer. 5 minute time se bahar hai. S8 mentoring ka jawab nahi (pairing hai, par story influence ki hai), aur sawaal ko skip karna signal hi kho deta hai.
:::

::: quiz
@q Rehearsal mein Kabir S2 aise khatam karta hai: "...and in the end the team agreed with me on all four services." Asal mein inventory synchronous raha, kyunki staff engineer sahi tha. Ye "simplification" kyun nuksaan karti hai?
@options
- Koi nuksaan nahi, chhota version hamesha behtar hai
- Sirf isliye ki story thodi lambi ho jaati hai
- Ye sach se alag hai (follow-ups aur debrief mein pakda ja sakta hai), aur "jo unka sahi tha woh maana" wala hissa hi humility aur Disagree and Commit ka sabse strong evidence tha
- Isse interviewer Kafka ke baare mein confuse ho jaayega
@answer 3
@explain Ek chhota sa badlaav bhi fact badalta hai, aur S2 ka sabse valuable hissa (senior ki baat sahi maan ke commit karna) gayab ho jaata hai. "Sab maine jeeta" wali conflict story arrogant lagti hai. Chhota version tab behtar hai jab facts wahi rahein.
:::

::: quiz
@q Kal subah loop hai. Aaj raat story bank ke saath sabse useful kya hai?
@options
- Saare 10 cards ke 2-minute versions word-for-word ratt lena
- Sirf question family index dekhna (family → story handle → backup), "Told in" ke liye jagah rakhna, aur neend poori karna
- 5 nayi stories likhna taaki options zyada hon
- Har story ke numbers round karke thoda bada kar dena taaki yaad rahe aur impressive lagein
@answer 2
@explain Aakhri din retrieval ka index taaza karo, content nahi. Raat bhar ratna script approach hai aur thakan badhata hai. Nayi stories bina rehearsal ke follow-ups mein atakti hain. Numbers badhana invention hai; rounding sirf neeche ya "about" ke saath.
:::
