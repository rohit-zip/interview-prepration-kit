# Project deep-dive prep

SDE-2 loop mein ek sawaal lagbhag pakka aata hai: **"Tell me about a project you're proud of. Walk me through the architecture."** Sunne mein aasaan lagta hai (apna hi toh project hai!), par yahi round sabse zyada candidates ko down-level ya reject karwata hai. Wajah: interviewer tumhare diagram ke har arrow pe ungli rakh ke poochta hai "yeh fail hua toh?", "yeh number kahan se aaya?", "tumne kiya ya team ne?", "aaj dobara banate toh kya badalte?". Paanch-chhe level neeche jaate hi pata chal jaata hai ki candidate ne system **banaya tha** ya sirf uske paas **baitha tha**. Is chapter mein: deep dive kahan-kahan aata hai aur kya grade hota hai; "Tell me about yourself" ka 60–90 second pitch; project kaise chunein; ek preparation sheet (template); Kabir ka poora project P1 (Kafka + transactional outbox) architecture, numbers, decisions aur failure modes ke saath; ek realistic drill-down transcript jo 7 level neeche jaata hai; "I don't know" aur "woh doosri team ka tha" honestly kaise bolein; red flags; confidentiality; levelling (wahi project SDE-2 jaisa vs senior jaisa); aur whiteboard ke saath 45-minute round ka flow. STAR ka structure [beh-01](#/topic/beh-01) mein hai aur poora story bank (S1–S10) [beh-04](#/topic/beh-04) mein; yahan unhe repeat nahi kiya, sirf jahan zaroori hai link kiya hai. P1 ki technical neev ke liye [hld-18](#/topic/hld-18) (queues aur Kafka), [hld-19](#/topic/hld-19) (outbox), [hld-17](#/topic/hld-17) (idempotency), [misc-01](#/topic/misc-01) aur [misc-02](#/topic/misc-02) (Kafka andar se) dekho.

Is chapter ka persona wahi hai jo poore track mein hai: **Kabir** (ek fictional backend engineer, 4.5 saal ka experience, Java 21 / Spring Boot / Kafka / PostgreSQL / Docker / Kubernetes on AWS). Abhi woh **Tealcart** (ek fictional company: mid-size Indian e-commerce marketplace, ~8 million monthly active users) mein "Software Engineer II" hai, 7 engineers ki team mein jo Orders & Payments integration own karti hai. Usse pehle 2 saal **Ledgerly** (fictional fintech SaaS, small businesses ke liye invoicing) mein tha. Saare naam, numbers aur kahaniyan invented hain; tumhe apne **real** project pe yahi process chalana hai.

## Deep dive kya hai aur kahan-kahan aata hai

Project deep dive ek alag round bhi ho sakta hai aur kisi round ke andar 15–20 minute ka hissa bhi. Format alag-alag naam se aata hai, par andar ka game same hai: **tumhara banaya hua system, tumhari zubaani, interviewer ke follow-ups ke saath.**

| Kahan | Kaisa dikhta hai | Kya extra dhyan rakhna hai |
|---|---|---|
| Indian product companies ka hiring-manager (HM) / techno-managerial round | Candidates report karte hain: ~45–60 minute, past project ka deep dive + behavioral + "why us". Kuch loops mein HM ka feedback technical rounds clear hone ke baad bhi reject kar sakta hai (candidate reports, koi official page nahi) | HM future manager hai: woh ownership, clarity, team ke saath kaam aur "isko kitna bada kaam de sakte hain" dekhta hai |
| Amazon ke loop rounds | Har round mein Leadership Principles ke sawaal; "most complex project" ya "a time you went deep" aksar Dive Deep, Ownership, Invent and Simplify ke liye project tak le jaate hain | LP ke hisaab se project ka *ek hissa* batao, poora tour nahi ([beh-02](#/topic/beh-02)) |
| Google ka Googleyness & Leadership (G&L) round | Classic: behavioral. **Reported pilot (H2 2026):** Business Insider ne May 2026 mein ek internal Google document report kiya jiske hisaab se select US teams (junior/mid roles) ke liye G&L round mein ek **past project ka technical design discussion** joda ja raha hai | Pilot US teams tak reported hai; India mein lagu hai ya nahi, confirmed nahi. Par signal saaf hai: behavioral round mein bhi project technically defend karna padega ([beh-03](#/topic/beh-03)) |
| Meta behavioral (45 min) | Conflict, growth, feedback; level **scope of impact** se judge hota hai | Project ka scope (team vs org) clearly batao |
| Atlassian manager interview | Official page ke hisaab se "who you are today—and who you want to be at Atlassian": career, kaam karne ka tareeka, projects | Project ke saath apna growth arc bhi |
| System design round ka opening | "Before we start, design something you've built" ya "how would you scale your current system 10x" | Yahan depth HLD jaisi chahiye ([hld-26](#/topic/hld-26)) |
| Phone screen / recruiter screen | "Tell me about yourself" + "current project in 2 minutes" | Short version tayyar rakho |

::: note
Google wala pilot ek **reported** baat hai (Business Insider, May 2026, ek internal document ke basis pe; Entrepreneur jaise outlets ne aage report kiya). Google ka koi public page ise describe nahi karta, aur scope (kaunse teams, kaunse countries) badal sakta hai. Interview se pehle recruiter se seedha poochho: "Will the G&L round include a technical discussion of a past project?" Yeh sawaal bilkul normal hai.
:::

Kuch companies isko alag naam dete hain: "project discussion", "experience round", "techno-managerial", "HM round", "past work deep dive". Naam jo bhi ho, preparation ek hi hai, aur yeh chapter wahi preparation hai.

## Interviewer asal mein kya grade karta hai

Interviewer ko tumhare project mein interest nahi hai; usse **tumhare baare mein signal** chahiye, aur project bas ek zariya hai. Debrief mein woh in cheezon pe evidence likhta hai:

| Signal | Interviewer kya dhoondhta hai | Strong evidence | Weak evidence |
|---|---|---|---|
| Ownership | Tumne kya drive kiya, kya decide kiya, kya khud follow up kiya | "I wrote the design doc, built the relay, and ran the rollout" | "We were asked to migrate to Kafka" |
| Depth | Do-teen level neeche jaake bhi sahi, specific jawab | Exact failure mode + kaise handle hua + kaise test kiya | Buzzwords: "Kafka handles that", "it's scalable" |
| Trade-offs | Alternatives socha, kyun reject kiya, kya keemat chukayi | "We chose polling over CDC; cost was 200 ms extra latency and table cleanup" | "Outbox is the best practice" |
| Impact | Business aur engineering numbers, before/after | "Checkout p99 stayed ~310 ms during a 2 s loyalty slowdown, vs 2.6 s with sync calls" | "It improved performance a lot" |
| Communication | Structure, clear diagram, interviewer ko saath le ke chalna | 90 second ka overview, phir "where would you like me to go deeper?" | 15 minute monologue, phir interviewer ka sawaal sun ke confusion |
| Self-awareness | Kya galat hua, kya badloge, kahan limit thi | "Our first DLQ design sent everything to DLQ during an outage; here's what we changed" | "Everything went smoothly" |
| Level | Scope, ambiguity, influence, mentoring | Cross-team design, unclear problem ko shape kiya, doosron ko unblock kiya | Sirf assigned ticket implement kiye |

Interviewer ki ek simple technique hai: **jo bhi tumne bola, uske neeche ek "kyun" ya "kaise" lagao.** "We used Kafka" → kyun? "Because it's durable" → SQS bhi durable hai, toh kyun Kafka? "Because we needed replay and multiple consumers" → replay kabhi kiya? kaise? Har "kyun" pe tumhara jawab ya toh **specific aur tumhara apna** hota hai, ya generic aur kitaabi. Teen generic jawab = "candidate ne shayad system nahi banaya, ya samjha nahi."

::: interview
Interviewers ka common follow-up pattern: woh tumhare diagram ka **ek arrow** chunte hain aur poochte hain "what happens if this fails?" Phir agla: "how did you find out it failed?" (monitoring), phir "how did you test that?" Har arrow ke liye teen jawab tayyar rakho: **failure mode, detection, recovery.**
:::

### SDE-1 vs SDE-2 vs senior: same project, alag expectation

| | SDE-1 | SDE-2 / L4 | Senior / L5 |
|---|---|---|---|
| Scope | Ek component ya feature | Ek poora service ya ek end-to-end feature, design se production tak | Kai services / teams, ya poore system ki direction |
| Ambiguity | Clear task mila | Thoda vague problem ko clear design mein badla | Problem khud dhoonda ya define kiya, "kya banana chahiye" tak |
| Trade-offs | "Humne X use kiya" | Alternatives + kyun X, kya cost | Alternatives + org-level cost (ops load, team skills, long-term ownership) |
| Influence | Apni team | Apni team + 1–2 adjacent teams, design review mein convince kiya | Doosri teams ne tumhara pattern apnaya, standards set kiye |
| Failure handling | Bugs fix kiye | Failure modes socha, monitoring lagayi, incident handle kiya | Failure classes ke liye system/process badla (runbooks, guardrails) |
| People | Seekha | Juniors ko review/pair kiya | Mentoring + hiring + team ki capability badhayi |

SDE-2 ke liye bar yeh hai: **ek meaningful system ka end-to-end owner, jo trade-offs aur failure modes khud samjha sake.** L5 ka chance tab banta hai jab tumhare project mein cross-team influence aur ambiguity dikhe. Levelling pe detail neeche "Levelling" section mein.

## "Tell me about yourself": 60–90 second pitch

Deep dive aksar isi sawaal se shuru hota hai, aur yahi tumhara **trailer** hai: jo yahan bologe, interviewer usi mein se agla sawaal uthayega. Isliye pitch mein woh project zaroor daalo jiska deep dive tum karna chahte ho. Interviewer ko tumhara poora resume nahi sunna; woh resume pehle hi padh chuka hai (ya 30 second mein scan kar lega).

### Structure: present → past highlights → why this role

| Part | Time | Kya bolna hai |
|---|---|---|
| Present | 20–30 s | Abhi kya role, kaunsi company (ek line mein woh kya karti hai), team kya own karti hai, tumhara stack |
| Highlight 1 | 15–20 s | Sabse strong project, ek line problem + ek line impact (yahi deep dive ka hook hai) |
| Past | 15–20 s | Pichli company + ek highlight (agar relevant ho) |
| Why this role | 10–15 s | Tum kya dhoondh rahe ho aur yeh role usse kaise match karta hai |

Total 60–90 second. Isse lamba = interviewer beech mein tokega ya bore hoga. Isse chhota (20 second) = tumne mauka gawa diya trailer dikhane ka.

### Bad version

```text
So, I did my B.Tech in computer science, graduating in 2022. In college I did a project on
machine learning and I was part of the coding club. Then I joined Ledgerly as a
fresher where I worked on many things like invoicing, search, APIs, and I learnt
Java and Spring Boot. After two years I moved to Tealcart. At Tealcart I work on
orders. We use microservices, Kafka, Kubernetes, AWS, PostgreSQL, Redis, Docker.
I have worked on a lot of projects there. I'm a quick learner and a team player
and I'm looking for a challenging role where I can grow.
```

Kya galat hai:

- **Chronological biography**: college se shuru kiya, jo 4.5 saal ke experienced engineer ke liye sabse kam relevant hai.
- **Tech ka dher, kaam zero**: "microservices, Kafka, Kubernetes, AWS..." sirf ek list hai. Kisi bhi cheez se kya banaya, pata nahi.
- **"Many things", "a lot of projects"**: koi ek bhi concrete cheez nahi jispe interviewer sawaal pooche.
- **"Quick learner, team player"**: har candidate yahi bolta hai; bina evidence ke yeh zero signal hai.
- **Hook nahi**: interviewer ke paas aage poochne ko kuch nahi, toh woh apni marzi ka (shayad kamzor) topic chunega.

### Good version (Kabir)

```text
I'm a backend engineer with about four and a half years of experience, mostly Java
and Spring Boot on AWS. Right now I'm a Software Engineer II at Tealcart, an
e-commerce marketplace with around 8 million monthly users. My team of seven owns
order placement and the integration with payments.

The project I'm proudest of there: I led the move of our order-placed side effects,
like loyalty points, notifications and analytics, from synchronous calls to Kafka
events using a transactional outbox. We handle about 1,200 orders a minute at sale
peaks, and after the change a 40-minute outage in the loyalty service had zero
impact on checkout.

Before Tealcart I spent two years at Ledgerly, a fintech SaaS for invoicing, where
I replaced a self-managed Elasticsearch cluster with Postgres full-text search,
which saved about 3.5 lakh rupees a month in infrastructure.

I'm now looking for a role where I own the design of larger distributed systems,
which is why this backend role on your payments platform interests me.
```

Kyun kaam karta hai:

- **Present pehle**, aur company ka ek line context ("e-commerce marketplace with around 8 million monthly users"), kyunki interviewer ne Tealcart ka naam nahi suna hoga.
- **Ek strong hook**: outbox + Kafka + ek concrete number (1,200 orders/minute) + ek outcome (40-minute outage, zero checkout impact). 90% chance agla sawaal yahi hoga: "Tell me more about that outbox project." Yahi toh chahiye tha.
- **Past mein ek hi highlight**, number ke saath. Baaki resume mein hai.
- **Why this role specific hai** (payments platform), generic "challenging role" nahi. Company ke hisaab se last line badlo.
- Lagbhag 75 second mein bol jaata hai (shaant pace pe).

::: tip
Pitch ko **script ki tarah ratto mat**; 4 bullet points yaad rakho (present, hook, past, why) aur har baar thoda alag bolo. Rata hua pitch robotic lagta hai aur ek word bhoolte hi atak jaata hai. Phone pe 2 minute ka timer laga ke 5 baar bolo, record karo, sunno.
:::

### Variants

| Situation | Pitch kaise badlo |
|---|---|
| Recruiter / HR screen | Thoda chhota (45–60 s), "why this role" aur notice period / location jaisi practical baatein tayyar |
| Hiring-manager round | Hook ke baad ek line "how I work": "I usually start by talking to the people who'll use the thing", kyunki HM working style dekhta hai |
| Amazon | Hook ko LP-friendly rakho: ownership aur customer impact wale number |
| Senior / L5 ke liye try kar rahe ho | Hook mein influence: "...and the outbox and idempotent-consumer pattern was later adopted by other teams" (sirf agar sach ho) |
| Career gap / switch | Ek honest line, bina sorry ke: "I took six months off for family reasons and used part of it to go deep on distributed systems" |

"Tell me about yourself" ke baad interviewer aksar bolega "Pick one project and walk me through it." Yahan se asli deep dive shuru hota hai, aur tumhara project pehle se chuna hua aur tayyar hona chahiye.

## Project kaise chunein

Galat project chunna sabse common galti hai: log "sabse bada" ya "sabse latest" project chun lete hain, chahe usme unka role chhota tha. Criteria:

| Criteria | Kyun | Kabir ke P1 pe |
|---|---|---|
| Tumhara role central tha | Deep dive mein "tumne kya kiya" pe sab tikta hai | ✓ main engineer, 3 mein se |
| Technical depth hai | Interviewer 5–6 level neeche jaayega; CRUD form pe 2 level mein khatam | ✓ outbox, idempotency, ordering, DLQ |
| Real trade-offs the | Alternatives aur keemat batane ko kuch ho | ✓ sync vs events, polling vs CDC |
| Numbers hain | Scale, latency, before/after | ✓ 1,200 orders/min, p99, outage |
| Kuch galat hua aur seekha | Self-awareness ka evidence | ✓ DLQ misclassification, schema change |
| Recent hai (2–3 saal ke andar) | Details yaad hain, aur tumhara current level dikhata hai | ✓ |
| Target role se relevant | Backend role ke liye backend system | ✓ |
| Explain karne layak, confidential nahi | Bina secret bataye samjha sako | ✓ anonymise karke |

### Do project tayyar rakho

1. **Primary (P1)**: sabse strong, sabse deep. Kabir ke liye Tealcart order-events platform.
2. **Backup**: alag flavour ka, taaki interviewer "tell me about another one" bole ya primary pehle hi kisi aur round mein discuss ho chuka ho. Kabir ke liye **Ledgerly ka Elasticsearch → PostgreSQL full-text search migration** (story S6): chhota system, par clear trade-off, benchmark aur paisa bachaya. Doosra option S7 (compliance deadline, scope cut) hai, par woh delivery story zyada hai, design story kam.

::: warn
Ek hi loop mein agar do interviewers ne "tell me about a project" poocha, toh **dono ko same project** dena theek hai agar angle alag ho (ek ko architecture, doosre ko rollout ya conflict). Par debrief mein sab notes ek saath padhe jaate hain: agar dono jagah ek hi cheez ek hi tarah boli, toh tumne doosra data point gawa diya. Backup project isi ke liye hai.
:::

### Kaunse projects avoid karo

- Jahan tum sirf "kuch tickets" pe the aur design kisi aur ne kiya.
- Jo itna confidential hai ki bina secret bataye samjha nahi sakte.
- 5 saal purana college ya first-job project (jab tak woh sach mein tumhara best na ho).
- "Humne microservices mein migrate kiya" jaisa bada program jahan tumhara hissa clear nahi.
- Jisme tumhe khud aadha samajh nahi aaya. Interviewer wahi aadha poochhega.

::: note
Agar tumhe lagta hai "mere paas aisa koi bada project hai hi nahi", toh scope ki jagah **depth** dhoondho. Ek chhota sa caching layer, ek flaky-test cleanup (S9 jaisa), ek migration: jahan tumne problem samjhi, options tole, measure kiya aur result dikhaya, woh kaafi hai. SDE-2 deep dive mein "bada" se zyada "tumhara aur gehra" kaam karta hai. Project chunne ke liye apne kaam ko mine karne ka tareeka [beh-04](#/topic/beh-04) mein hai.
:::

## Preparation sheet: template

Har project ke liye ek page ka sheet banao. Yeh **script nahi** hai; yeh tumhara reference hai jise interview se pehle 10 minute mein revise kar sako. Jo khaana tum bhar nahi pa rahe, wahi tumhari kamzori hai: wahin interviewer pakdega.

```text
PROJECT DEEP-DIVE SHEET

1. One-line summary (what + why, under 25 words):

2. Business problem: what was broken or missing, for whom, and what it cost
   (money, incidents, customer pain, engineer time)?

3. Users / consumers: who calls it, who depends on it?

4. Scale numbers: requests or events per second (average and peak), data size,
   latency targets, number of services or teams involved.

5. Architecture: boxes and arrows you can draw in 2 minutes. List every arrow.

6. My role vs the team's: team size; what I designed, built, decided, drove;
   what others owned (name the role, not the person).

7. Key decisions (3-5), each with: options considered -> what we chose -> why ->
   what it cost us.

8. Hardest technical problem: what made it hard, how I found the answer.

9. Failures / incidents: what broke (in testing or production), how we detected
   it, how we fixed it, what we changed so it can't repeat.

10. Metrics before / after: latency, error rate, cost, incidents, time saved.
    How was each one measured?

11. What I'd change if I built it again today (2-3 things, honest).

12. What I learnt (technical + working with people).

13. Follow-up drill: for every arrow in (5): failure mode / detection / recovery.

14. 10x question: what breaks first at 10x load, and what would I do?

15. Confidentiality check: which numbers do I round, which names do I replace?
```

::: tip
Khaana 7 (decisions) aur 13 (har arrow ka failure mode) sabse zyada marks dilaate hain aur sabse zyada log khaali chhodte hain. Agar sirf ek ghanta hai, toh inhi do pe lagao.
:::

## P1 in full: Tealcart order-events platform

Ab Kabir ka sheet bhar ke dekhte hain, poori technical depth ke saath. Yahi woh level hai jo SDE-2 deep dive mein chahiye. Tum apne project ke liye isi detail tak jaao.

### 1. Summary aur business problem

**One line:** "I led moving our order-placed side effects from synchronous calls to Kafka events with a transactional outbox, so a slow downstream service can no longer fail or slow down checkout."

**Background (yeh story S2 se nikla, [beh-04](#/topic/beh-04)):** Tealcart mein ek staff engineer ka proposal tha ki order place hote hi Orders service chaar downstream services ko **synchronously** call kare: inventory, loyalty points, notifications, analytics. Kabir ka argument tha ki loyalty, notifications aur analytics ko checkout ke raaste mein hona hi nahi chahiye; woh ek `OrderPlaced` Kafka event consume karein (outbox table ke saath), taaki koi slow downstream checkout ko fail na kar sake. Usne 2 din ka prototype banaya aur numbers dikhaye: sync calls ke saath, loyalty service mein 2 s slowdown se **checkout p99 2.6 s** ho gaya; events ke saath **checkout p99 ~310 ms** raha. Team ne loyalty, notifications aur analytics ke liye events apnaye; staff engineer ne inventory reservation ko synchronous rakhne pe zor diya (checkout ko turant jawab chahiye ki stock hai ya nahi), aur Kabir ne mana ki woh point sahi tha aur uspe poori tarah commit kiya.

Is decision ke baad jo system bana, woh P1 hai. Kabir uska **main engineer** tha; team mein **3 engineers** the.

**Cost of the old way (business problem):** sync chain mein har downstream ka latency aur failure checkout mein jud jaata. Sale ke din (yahi woh din hain jab loyalty aur notifications pe load bhi sabse zyada hota hai) ek service ki dikkat poore checkout ko gira sakti thi.

### 2. Users / consumers

- **Producer:** Orders service (Spring Boot), order placement ka owner.
- **Consumers (3 consumer groups):** loyalty (points credit/reversal), notifications (order confirmation SMS/email/push), analytics (events ko warehouse tak le jaana).
- **Inventory** sync hi raha: Order API reservation ke liye inventory ko call karti hai, aur reservation fail ho toh order place hi nahi hota.
- **Platform team** Kafka cluster chalati thi (Tealcart mein Kafka pehle se tha); Orders team topics aur apne consumers own karti thi.

### 3. Numbers

| Number | Value | Note |
|---|---|---|
| Peak orders | ~1,200 orders/minute on sale days | ≈ 20 orders/second |
| Topic | `order-events`, **12 partitions**, key = `orderId` | Replication factor 3, `min.insync.replicas` 2 (platform defaults) |
| Retention | 7 days on `order-events`, 30 days on DLQ topics | Neeche "Retention" decision dekho |
| Relay | Poll every 200 ms, batch up to 500 rows | Single active instance |
| End-to-end latency | Outbox insert → consumer, typically ~300 ms, p99 under 1 s | Polling interval dominate karta hai |
| Checkout p99 (prototype) | 2.6 s with sync calls during a 2 s loyalty slowdown; ~310 ms with events | S2 ke numbers |
| Real outcome | Two months later, a 40-minute loyalty-service outage: **zero checkout impact** | Lag bana, phir drain hua |

::: note
20 events/second Kafka ke liye bahut chhota load hai. Achha interviewer yeh pakdega ("12 partitions for 20 events a second?"). Iska honest jawab drill-down section mein hai: partitions throughput ke liye nahi, **consumer parallelism aur future headroom** ke liye chune the, aur keyed topic mein partitions baad mein badhana mehenga hai. Apne project mein bhi aise "ajeeb lagne wale" numbers pehle se pakdo aur unka kaaran tayyar rakho.
:::

### 4. Architecture

```mermaid
flowchart LR
    API["Order API (Spring Boot)"] -->|"sync reserve"| INV[Inventory service]
    API -->|"one DB transaction"| DB[("Postgres: orders + outbox")]
    DB --> RELAY["Outbox relay (polling publisher)"]
    RELAY -->|"key = orderId"| K[("Kafka: order-events, 12 partitions")]
    K --> L[Loyalty consumer]
    K --> N[Notification consumer]
    K --> A[Analytics consumer]
    L -.->|"record errors"| DLQ[("Per-consumer DLQ topics")]
    N -.-> DLQ
    A -.-> DLQ
    DLQ -.->|"replay tool"| RP[("Per-consumer replay topics")]
```

Flow, ek order ke liye:

1. Order API inventory ko sync call karke stock reserve karti hai. Fail → order nahi banta, user ko turant jawab.
2. Order API **ek hi local Postgres transaction** mein `orders` table mein order aur `outbox` table mein `OrderPlaced` event ki row likhti hai. Kafka ko koi call nahi. Commit = order + event dono durable; rollback = dono gaye.
3. **Outbox relay** (ek alag Spring Boot deployment, 2 replicas, par ek hi active) har 200 ms mein unpublished rows padhta hai, `orderId` key ke saath Kafka pe bhejta hai, **saare acks aane ke baad** rows ko published mark karta hai.
4. Teen consumer groups (loyalty, notifications, analytics) apni speed se `order-events` padhte hain. Har consumer **idempotent** hai: `processed_events` table se duplicate events skip.
5. Kisi record pe **record-specific error** (validation fail, unknown schema version, deserialization) aaye toh kuch retries ke baad woh **us consumer ke DLQ topic** mein jaata hai (`order-events.loyalty.DLT`, `order-events.notifications.DLT`, `order-events.analytics.DLT`).
6. **Replay tool** DLQ se chune hue records (event id, time range ya error type se filter) us consumer ke apne replay topic pe dobara bhejta hai, jise sirf wahi consumer padhta hai.

Har box aur arrow ka matlab tumhe 2 minute mein whiteboard pe bolna aana chahiye. Is diagram mein 11 arrows hain; drill-down mein inme se kisi pe bhi sawaal aa sakta hai.

### 5. Kabir ka role vs team ka

| Kaam | Kisne kiya |
|---|---|
| Sync vs events prototype aur numbers, design doc | Kabir |
| Outbox schema, relay (polling, leader lock, batching, cleanup) | Kabir |
| Idempotent-consumer helper (`processed_events` + same-transaction insert), DLQ classification, replay tool | Kabir (replay tool ka UI ek teammate ke saath) |
| Notifications aur analytics consumers ka migration | Teammate 1 |
| Dashboards aur alerts (lag, outbox age, DLQ rate) | Teammate 2, Kabir ne alert thresholds review kiye |
| Loyalty consumer | Loyalty team ka service; Kabir ne unke saath pair karke pehla consumer likha |
| Kafka cluster, topic defaults | Platform team |
| Design review | Staff engineer (wahi jisse S2 mein disagreement tha) aur team lead |

Yeh table interview mein bolne ke liye nahi, **tumhare dimaag mein saaf rehne** ke liye hai. Jab interviewer pooche "did you build the dashboards?", toh jawab ready ho: "No, a teammate built them; I defined what we alert on and the thresholds." Yeh "we" ki dhundh se kahin zyada strong hai.

### 6. Key decisions

Har decision ko ek hi shape mein rakho: **options → choice → kyun → keemat.** Interview mein bhi isi shape mein bolo.

#### Decision 1: Sync calls vs events (S2)

- **Options:** (a) chaaron services sync call; (b) sab async events; (c) inventory sync, baaki events.
- **Choice:** (c).
- **Kyun:** loyalty, notifications, analytics ko checkout ka jawab nahi chahiye; unhe bas "order hua" pata hona chahiye. Inventory ko turant haan/na chahiye, warna oversell. Prototype numbers: sync mein 2 s loyalty slowdown → checkout p99 2.6 s; events ke saath ~310 ms.
- **Keemat:** **eventual consistency**: order ke turant baad loyalty points ek second tak dikhte nahi; notifications thoda late; naya infra (relay, DLQ, monitoring) aur event contracts ka maintenance.

#### Decision 2: Outbox vs dual write

**Dual write** matlab: DB mein order save karo, phir Kafka pe event bhejo. Do alag systems, koi shared transaction nahi ([hld-19](#/topic/hld-19)):

| Kya hua | Result |
|---|---|
| DB commit hua, Kafka send fail ya pod crash | Order hai, event nahi: loyalty points kabhi nahi mile, confirmation SMS nahi gaya. **Silent loss.** |
| Kafka send pehle, DB commit fail | Ek aise order ka event jo exist hi nahi karta: ghost SMS, ghost points |
| `send()` transaction ke andar, commit baad mein | Event chala gaya, phir rollback: wahi ghost event |

- **Options:** (a) dual write with retries; (b) 2PC/XA; (c) transactional outbox; (d) Kafka transactions.
- **Choice:** (c) outbox.
- **Kyun:** (a) mein retry karne wala process hi crash ho jaaye toh retry kaun karega? (b) Kafka XA support nahi karta aur 2PC slow + fragile hai ([hld-16](#/topic/hld-16)). (d) Kafka transactions sirf Kafka ke andar atomic hain (consume-transform-produce), Postgres ko us transaction mein shaamil nahi kar sakte ([misc-02](#/topic/misc-02)). Outbox mein event **usi local Postgres transaction** mein row ki tarah jaata hai, toh "order commit hua aur event nahi" possible hi nahi.
- **Keemat:** ek extra table + relay process, aur delivery **at-least-once** (relay double publish kar sakta hai), toh consumers ko idempotent banana pada.

#### Decision 3: Polling publisher vs CDC (Debezium)

| | Polling publisher (chosen) | CDC with Debezium |
|---|---|---|
| Latency | Poll interval (~200 ms) + publish | Milliseconds (WAL padhta hai) |
| DB load | Har 200 ms ek indexed query | Logical replication slot, polling query nahi |
| Infra | Sirf ek Spring Boot app | Kafka Connect + Debezium + Postgres logical replication config |
| Ordering | Single active relay chahiye (ya hash-partitioned relays) | Commit order naturally |
| Failure gotcha | Outbox table bloat, double publish | Connector down → replication slot WAL hold karta hai → disk bhar sakti hai |

- **Choice:** polling publisher.
- **Kyun:** (1) Tealcart mein Kafka Connect chal hi nahi raha tha; platform team use support karne ko tayyar nahi thi, aur 3 logon ki team ke liye naya stateful infra chalana risky tha. (2) 20 events/second pe polling ka DB load negligible hai. (3) Loyalty, notifications, analytics ke liye 200–500 ms extra latency bilkul theek thi.
- **Keemat:** outbox table ki safai (cleanup job), single-active relay ka leader lock, aur ~200 ms latency. "Agar volume 50x ho ya platform team Kafka Connect support kare, toh CDC pe jaana sahi hoga" (yeh 10x wale sawaal mein kaam aata hai).

Relay ka core loop, pseudo-SQL mein (interview mein bolne layak detail):

```text
every 200 ms, only on the instance holding the leader lock:
  rows = SELECT id, event_id, aggregate_id, event_type, payload
         FROM outbox WHERE published_at IS NULL
         ORDER BY id LIMIT 500
  for each row: producer.send(topic = "order-events", key = aggregate_id, value = payload)
  wait until Kafka acks every send (acks=all, idempotent producer)
  UPDATE outbox SET published_at = now() WHERE id IN (rows)
cleanup job (nightly): DELETE published rows older than 3 days
```

Leader lock ke liye Postgres **advisory lock** (`pg_try_advisory_lock`) use kiya: 2 relay replicas, jiske paas lock hai wahi poll karta hai. Lock DB session se bandha hai, toh active relay ka pod mare ya uska DB connection toote, lock apne aap chhoot jaata hai aur doosra replica le leta hai.

::: tip
Polling publisher ka ek subtle point jo deep dive mein bahut impress karta hai: `BIGSERIAL` id **insert ke time** milta hai, commit ke time nahi. Transaction A ko id 101 mila, B ko 102, par B pehle commit hua. Agar relay "last seen id ke baad wali rows" padhta (`WHERE id > 101`), toh A hamesha ke liye skip ho jaata. Isliye relay `published_at IS NULL` pe padhta hai, id pe nahi: A agle poll mein utha liya jaata hai, bas B ke baad. Yeh alag-alag orders hain, toh per-order ordering pe asar nahi. Ek hi order ke do events (placed, phir cancelled) alag transactions mein hote hain aur doosra tabhi banta hai jab pehla commit ho chuka, toh unka id order sahi rehta hai.
:::

#### Decision 4: Key = `orderId`, 12 partitions

- **Ordering:** Kafka **ek partition ke andar** order guarantee karta hai, partitions ke beech nahi ([misc-02](#/topic/misc-02)). Requirement sirf **per-order** ordering ki thi (ek order ka `OrderPlaced` uske `OrderCancelled` se pehle). Key = `orderId` → ek order ke saare events ek partition mein → order bacha. Alag orders ka aapas mein order kisi consumer ko nahi chahiye tha.
- **Kyun `orderId`, `customerId` nahi:** key jitni granular, load utna barabar aur hot partition ka risk utna kam. Per-customer ordering ki zaroorat nahi thi.
- **Kyun 12 partitions:** throughput ke liye nahi (20 events/s ek partition bhi sambhal leta). Wajah: (1) consumer group mein **parallelism ka ceiling = partition count**; notifications consumer external providers ko call karta hai (~200 ms per event), toh ek thread ~5 events/s karta hai, aur 12 threads ~60/s: aaj ke 20/s peak se 3x headroom; (2) keyed topic mein partitions **baad mein badhane se key → partition mapping badal jaati hai** ([misc-01](#/topic/misc-01)), toh shuru mein headroom rakha; (3) 12 bahut numbers se divide hota hai (1, 2, 3, 4, 6, 12 consumers pe barabar bantwara).

#### Decision 5: At-least-once + idempotent consumers

- **Kahan se duplicates aate hain:** relay Kafka ack ke baad aur `published_at` update se pehle crash (row dobara publish); consumer ne kaam kiya par offset commit se pehle crash ya **rebalance**; DLQ se replay.
- **Fix (inbox / processed-events pattern, [hld-17](#/topic/hld-17), [hld-19](#/topic/hld-19)):**

```text
table processed_events (consumer_group, event_id)  primary key on both

in ONE local DB transaction of the consumer:
  INSERT INTO processed_events (consumer_group, event_id) VALUES ('loyalty', :eventId)
    ON CONFLICT DO NOTHING
  if 0 rows inserted -> duplicate, skip
  else -> apply business effect (credit points)
commit DB transaction, THEN commit Kafka offset
```

- Crash DB commit se pehle → dono rollback, event dobara aayega, process hoga. Crash DB commit ke baad, offset commit se pehle → event dobara aayega, insert conflict, skip. Dono cases mein points **ek hi baar**. Yeh "exactly-once delivery" nahi, **effectively-once processing** hai, aur interview mein yahi shabd sahi hai.
- **Dedup window:** `processed_events` ki rows 14 din rakhi, jo topic retention (7 din) se zyada hai, taaki retention ke andar ka koi bhi redelivered ya replayed event dedup ho sake.
- **Notifications ka honest exception:** SMS/email bhejna ek **external side effect** hai; woh Postgres transaction ka hissa nahi ban sakta. Agar provider ne SMS bhej diya aur `processed_events` commit se pehle pod crash hua, toh SMS dobara jaa sakta hai. Jahan provider idempotency key support karta tha, event id bheji; baaki mein product ke saath tay kiya ki rare duplicate confirmation SMS acceptable hai, missing SMS nahi.

#### Decision 6: DLQ + replay, aur kaunsa error DLQ mein jaaye

- **Per-consumer DLQ** (ek shared DLQ nahi): failure event ki nahi, **consumer** ki hoti hai. Loyalty ka fail hua event notifications ke liye bilkul theek ho sakta hai. Replay bhi sirf usi consumer ko chahiye; main topic pe dobara publish karte toh teeno groups ko event dobara milta (idempotency bachati, par bekaar ka load aur risk).
- **Error classification** (yeh lesson production se pehle staging mein seekha, neeche "failures" mein):
  - **Record-specific** (validation fail, unknown `schemaVersion`, deserialization): 3 attempts ke baad DLQ. Inka retry se kuch nahi badlega.
  - **Infrastructure** (consumer ka apna DB down, connection timeout): DLQ **nahi**. Consumer backoff ke saath retry karta rehta hai (partition ruka rehta hai, order bacha rehta hai), lag ka alert bajta hai. Dhyan: retry loop `max.poll.interval.ms` ke andar rehna chahiye, isliye consumer container ko **pause** karke backoff kiya, taaki poll chalta rahe aur rebalance storm na ho ([misc-02](#/topic/misc-02), [spring-15](#/topic/spring-15)).
- **Replay tool:** ek internal admin command: DLQ records ko event id / time range / exception type se filter karo, dry-run mein count dikhao, phir us consumer ke replay topic pe bhejo. DLQ headers mein original topic, partition, offset aur exception rakhe.
- **Ordering ka trade-off:** agar order-42 ka `OrderPlaced` loyalty DLQ mein gaya aur `OrderCancelled` aage process ho gaya, toh loyalty ko "unknown order ka cancel" milta hai. Loyalty consumer aise cancel ko ek **pending reversal** ki tarah store karta hai aur jab placed event replay hota hai tab dono apply hote hain. Events mein order ka `version` bhi hota hai, toh purana ya duplicate version ignore hota hai.

#### Decision 7: Retention

- `order-events` retention **7 din**: kisi consumer ka bug fix karke offsets reset karke replay karne ka time (ek long weekend + fix + deploy). Platform ke disk budget mein bhi fit.
- DLQ topics **30 din**: DLQ records insaan dekhta hai, aur woh kaam slow hota hai.
- Outbox rows published ke **3 din** baad delete (debugging ke liye thodi history).
- Rule: **worst-case consumer lag hamesha retention se kaafi kam rehna chahiye**, warna data padhe jaane se pehle delete ho jaayega. Alert time-lag pe tha, isi wajah se.

### 7. Hardest technical problem

Kabir ka jawab: **"Making the consumers correct under duplicates and reordering without making every team an expert in Kafka."** Teen consumer teams the; har ek ko idempotency, DLQ classification aur replay khud likhna padta toh teen alag bugs bante. Kabir ne ek chhoti shared library banayi: `processed_events` insert + business callback ek transaction mein, error classifier (record vs infra), aur DLQ headers ka standard. Har team ka consumer bas ek handler likhta tha. Isse hardest problem technical ke saath "adoption" ka bhi ban gaya, aur yahi SDE-2 se upar ka signal hai.

### 8. Failures aur incidents

| Kya hua | Kaise pata chala | Fix | Kya badla |
|---|---|---|---|
| Staging chaos test: loyalty DB band kiya, 2 minute mein saare events loyalty DLQ mein | Test khud isi ke liye tha; DLQ count dashboard | Error classification: infra errors → pause + backoff, sirf record errors → DLQ | Har naye consumer ke liye "kill your DB" test checklist mein |
| Analytics consumer: producer side pe ek field rename hua, analytics ke events DLQ mein jaane lage | DLQ rate alert | Consumer fix, phir replay tool se DLQ replay; data loss nahi | Event schema mein `schemaVersion`, sirf additive changes ka rule, contract tests (S8 se juda) |
| Rolling deploys pe consumer lag spikes | Lag dashboard mein har deploy pe spike | Cooperative sticky assignor + static membership (`group.instance.id`) | Deploy ke time lag spike chhota |
| Outbox table bloat (DELETE se dead tuples, vacuum pressure) | DB team ne table size aur autovacuum activity flag ki | Cleanup chhote batches mein, autovacuum tuning | "What I'd change" list mein: daily partitions aur partition drop |

::: interview
"Tell me about something that went wrong in this project" pe **"Nothing major went wrong"** sabse kamzor jawab hai. Har real project mein kuch toota hota hai. Staging mein pakdi gayi galti bhi achha jawab hai, kyunki woh dikhati hai ki tumne failure test kiya. Pattern: kya toota → kaise pata chala → turant fix → permanent fix → kya seekha.
:::

### 9. Metrics before / after

| Metric | Before | After | Kaise measure hua |
|---|---|---|---|
| Checkout p99 during a 2 s loyalty slowdown | 2.6 s (prototype, sync) | ~310 ms (prototype, events) | Load test, same traffic, loyalty mein injected delay |
| Checkout impact of a downstream outage | Sync design mein checkout fail hota | 40-minute loyalty outage, zero checkout impact (two months after launch) | Checkout error rate aur p99 dashboards us window mein |
| Event delivery | — | p99 under 1 s outbox → consumer | Event mein `occurredAt`, consumer pe latency metric |
| Lost side effects | Sync design mein failed calls ka koi systematic hisaab nahi tha | Reconciliation job ne zero missing events report kiye | Daily job: orders vs `processed_events` per consumer |

Last row important hai: "lost events zero" ka claim tabhi karo jab tumne **measure** kiya. Kabir ne ek daily reconciliation job rakha jo orders table ko har consumer ke processed events se match karta tha. Bina measurement ke "zero data loss" bolna = interviewer ka agla sawaal "how do you know?" aur tum fas jaaoge.

### 10. What I'd change today

1. **Event contracts pehle din se:** schema registry ya kam se kam versioned schemas aur contract tests, rename wala incident hota hi nahi.
2. **Outbox table ko daily partitions mein**, aur cleanup `DELETE` ki jagah purane partitions ka `DROP`: bloat aur vacuum ka dard khatam.
3. **DLQ classification pehle din se**, staging test ke baad nahi.
4. Volume bahut badhe ya platform Kafka Connect support kare toh **Debezium CDC** evaluate karna; aur naye Kafka 4.x consumers pe naya consumer group protocol (`group.protocol=consumer`, KIP-848) jisme rebalances incremental hain ([misc-02](#/topic/misc-02)).

### 11. What I learnt

- Technical: "at-least-once + idempotent consumer" ek pattern nahi, ek **contract** hai jo har consumer ko samajhna padta hai; library + checklist se hi scale hota hai.
- Failure modes sochna design ka hissa hai: "kill the DB" test ne production incident bachaya.
- People: disagreement mein prototype aur numbers debate se zyada kaam karte hain; aur jab doosre ka point sahi ho (inventory sync), use maan lena trust banata hai (S2).

### Backup project ka mini-sheet: S6

Backup ke liye poora sheet bhi banao, par kam se kam yeh bharo:

```text
One line: Replaced a self-managed 3-node Elasticsearch cluster used only for invoice
search with PostgreSQL full-text search plus a trigram index, at Ledgerly.
Problem: ES needed frequent upgrades and failed twice in a quarter, for ~3 query
shapes over ~2 GB of data.
Decision: Postgres FTS + trigram vs managed ES vs keep self-managed ES.
Evidence: benchmark on our queries, p95 45 ms (Postgres) vs 60 ms (ES).
Rollout: behind a flag over 3 weeks.
Impact: ~3.5 lakh rupees a month saved in infra, one on-call runbook removed.
Trade-off: if search needs grow (fuzzy relevance ranking across many fields),
ES comes back.
```

Iska drill-down alag hoga: "trigram index kaise kaam karta hai?", "benchmark kaise kiya, data kaisa tha?", "flag ke peeche migration mein consistency kaise rakhi?", "kab ES wapas laaoge?" Inke jawab bhi sheet mein likho.

## The drill-down ladder: ek realistic transcript

Ab asli round. Interviewer ne Kabir ka 2 minute ka overview suna, diagram dekha, aur ab neeche jaata hai. Har level ke baad commentary: jawab kya signal deta hai, aur kahan candidates aam taur pe fisalte hain. Jawab English mein hain (interview mein aise hi bologe); padhte waqt dhyan do ki har jawab **seedha jawab pehle**, phir kaaran, phir agar ho toh trade-off.

### Level 1: Why Kafka?

```text
Interviewer: Why Kafka? You could have just made those three calls asynchronous
             with a thread pool inside the Orders service.

Kabir: We considered that. An in-process async call doesn't survive a pod restart:
       if the pod dies after the order commits but before the loyalty call runs,
       that work is just gone, and there's no retry or replay. It also keeps the
       Orders service coupled to all three downstreams: their timeouts, their
       retries, their deploys. With an event in Kafka, the work is durable, each
       consumer reads at its own speed, and we can replay from offsets if a
       consumer has a bug.

Interviewer: Why not SQS or RabbitMQ then?

Kabir: Honestly, SNS fan-out to SQS queues would have worked too. Two things tipped
       it: Tealcart already ran Kafka with a platform team behind it, so there was
       no new infrastructure to own, and we wanted several independent consumer
       groups on the same stream plus replay by resetting offsets, which a log
       gives us naturally. If the company hadn't had Kafka, I'd have looked hard
       at SNS plus SQS for this volume.
```

**Kya signal mila:** Kabir ne alternative ko seriously liya ("SNS fan-out to SQS would have worked too") aur decision ko **context** se joda (Kafka pehle se tha, replay chahiye tha), "Kafka is the best" se nahi. Yeh **Are Right, A Lot / judgement** ka evidence hai. Kamzor candidate yahan bolta: "Kafka is highly scalable and fault tolerant." Interviewer ka next: "so is SQS." Game over. Queue vs log ka farak [hld-18](#/topic/hld-18) mein hai.

### Level 2: Why the outbox?

```text
Interviewer: Why the outbox table? Why not save the order and then publish to
             Kafka right after the commit?

Kabir: That's a dual write: two systems with no shared transaction. If the DB
       commits and the pod crashes before the publish, we have an order with no
       event, so the customer silently gets no loyalty points and no
       confirmation. If we publish first and the commit fails, consumers act on an
       order that doesn't exist. With the outbox, the event is just another row in
       the same local Postgres transaction as the order, so either both exist or
       neither does. A separate relay moves rows to Kafka later.

Interviewer: Couldn't Kafka transactions solve that?

Kabir: Not across Postgres. Kafka transactions make writes to several Kafka
       partitions atomic, and with consumer offsets they give exactly-once for a
       consume-transform-produce loop inside Kafka. Postgres can't join that
       transaction, so the order row and the event still wouldn't be atomic.
```

**Kya signal mila:** dual-write ke **dono** failure directions (lost event aur ghost event), aur Kafka transactions ki **sahi limit**. Bahut log "exactly-once" sun ke maan lete hain ki Kafka DB ke saath bhi atomic hai; yeh classic trap hai ([misc-02](#/topic/misc-02), [spring-15](#/topic/spring-15)).

### Level 3: The relay crashes

```text
Interviewer: Your relay sends a batch to Kafka, Kafka acks it, and the relay
             crashes before it marks those rows as published. What happens?

Kabir: The rows still have published_at as null, so the next relay instance picks
       them up and publishes them again. So consumers see duplicates; delivery is
       at-least-once, by design. We don't try to prevent that on the producer
       side, we make every consumer idempotent.

Interviewer: And what if two relay instances run at the same time?

Kabir: Only one is active. Both replicas try a Postgres advisory lock and only the
       holder polls. The lock belongs to the DB session, so if the active pod dies
       or loses its connection, the lock is released and the other replica takes
       over within a poll cycle. If somehow both ran, the result is still only
       duplicates, plus possible reordering between instances, which is why we
       keep it single-active rather than relying on SKIP LOCKED with many workers.

Interviewer: How would you know the relay is stuck?

Kabir: We alert on the age of the oldest unpublished outbox row. Normally it's
       under a second; above 60 seconds pages the on-call. Lag on the outbox is
       the one signal that catches "relay dead", "Kafka unreachable" and "relay
       slow" with a single metric.
```

**Kya signal mila:** Kabir ne duplicate ko "bug" nahi, **design ka known consequence** bataya, aur uska jawab consumer side pe diya. Phir split-brain wale sawaal pe usne mechanism (advisory lock, session-bound) aur worst case (sirf duplicates + reorder) dono bataye. Aur detection: **ek metric jo teen failures pakadta hai**. Yeh "failure mode, detection, recovery" wala teen-part jawab hai jo upar recommend kiya tha.

### Level 4: Duplicates

```text
Interviewer: Walk me through how a consumer deduplicates.

Kabir: Every event carries a UUID event id, set when the outbox row is written, so
       a re-published event has the same id. Each consumer has a processed_events
       table with a primary key on consumer group plus event id. In the same local
       transaction as the business change, say crediting points, the consumer
       inserts that row with ON CONFLICT DO NOTHING. If nothing was inserted, it's
       a duplicate and we skip. We commit the DB transaction first and the Kafka
       offset after, so a crash in between just means a redelivery that gets
       skipped.

Interviewer: Does that work for the notification consumer too?

Kabir: Not perfectly, and we were explicit about it. Sending an SMS is an external
       side effect, it can't be in our DB transaction. If the provider sends it and
       we crash before committing, the retry can send it again. Where the provider
       accepts an idempotency key we pass the event id. For the rest, product
       agreed that a rare duplicate confirmation is acceptable and a missing one
       isn't, so we chose at-least-once there knowingly.

Interviewer: Why not dedupe on the Kafka offset instead of an event id?

Kabir: Because a duplicate doesn't always arrive at the same offset. A re-published
       outbox row or a replay from the DLQ is a new record with a new offset. Only
       the event id is stable.
```

**Kya signal mila:** do cheezein jo SDE-2 ko SDE-1 se alag karti hain: (1) **ordering of commits** (DB pehle, offset baad mein) aur kyun; (2) **honest limit**: notifications pe exactly-once possible nahi, aur yeh trade-off **product ke saath** tay kiya. "Perfect" claim karne ki jagah limit batana interviewer ka bharosa badhata hai. Offset wala trick question bhi aksar aata hai ([hld-17](#/topic/hld-17)).

### Level 5: Ordering across partitions

```text
Interviewer: You have 12 partitions. How do you make sure a cancellation isn't
             processed before the order it cancels?

Kabir: The key is the order id, so every event for one order goes to the same
       partition, and Kafka keeps order within a partition. We never needed order
       across different orders, so 12 partitions don't hurt us.

Interviewer: Can that ordering still break?

Kabir: Yes, in a few places, and we handled each one. One: two relay instances
       publishing at once could reorder, which is why the relay is single-active.
       Two: producer retries can reorder batches, but the idempotent producer with
       acks=all keeps per-partition order even with several requests in flight.
       Three, the real one: if a placed event goes to the loyalty DLQ and the
       cancel for the same order succeeds, loyalty sees a cancel for an order it
       doesn't know. Loyalty stores that as a pending reversal and applies both
       when the placed event is replayed. Events also carry the order's version,
       so a stale or duplicate version is ignored.

Interviewer: 12 partitions for 20 events a second sounds like a lot.

Kabir: It is, for throughput. We sized for consumer parallelism. The notification
       consumer calls external providers, about 200 ms per event, so one thread
       does about 5 a second and 12 give us around 60, three times today's peak.
       And on a keyed topic, adding partitions later changes which partition a key
       maps to, which breaks per-order ordering during the switch, so we preferred
       headroom up front. 12 also splits evenly across 2, 3, 4 or 6 consumers.
```

**Kya signal mila:** "ordering guaranteed hai" bol ke ruk jaana kamzor hai; Kabir ne **teen jagah** bataayi jahan guarantee toot sakti hai aur har ek ka fix. Aur "12 partitions zyada nahi?" pe usne defensive hone ki jagah **maan liya** ("It is, for throughput") aur asli kaaran diya, arithmetic ke saath. Yeh calibration (apne hi design pe objective rehna) senior signal hai. Ordering ki poori list [misc-02](#/topic/misc-02) mein hai.

### Level 6: A consumer is slow or down for hours

```text
Interviewer: Say the loyalty consumer is down for three hours on a sale day.
             What happens?

Kabir: Checkout is unaffected; that was the whole point. Events keep landing in
       Kafka and loyalty's lag grows. At 1,200 orders a minute that's about
       216,000 events in three hours. Retention is 7 days, so nothing is lost.
       We alert on per-partition lag and on time lag, not just the total, because
       one stuck partition hides inside a sum.

Interviewer: Does it all end up in the DLQ?

Kabir: It did in our first version, in staging. We killed the loyalty database in a
       test and within two minutes everything was in the DLQ, because we sent any
       failure there after three attempts. We changed it: infrastructure errors,
       like our own DB being down, never go to the DLQ; the consumer pauses and
       retries with backoff while the lag alert fires. Only record-specific errors,
       like an unknown schema version, go to the DLQ. That fix was in place when
       loyalty had a real 40-minute outage two months after launch: checkout was
       unaffected, lag peaked at roughly 20,000 events and drained in about a
       minute after recovery.

Interviewer: Why only a minute?

Kabir: The loyalty handler is one small DB transaction, around 25 ms, so each of the
       12 consumer threads does about 40 events a second, close to 480 a second in
       total, versus maybe 8 a second of new traffic at that hour.

Interviewer: What if processing were slow enough to block the poll loop?

Kabir: Then we'd hit max.poll.interval.ms, the consumer gets kicked out, the group
       rebalances, and the same batch gets redelivered to someone else: a rebalance
       storm. That's why retries happen with the container paused, so polling
       continues, and why max.poll.records is small enough that a batch finishes
       well inside the interval.
```

**Kya signal mila:** back-of-envelope (1,200 × 180 = 216,000), retention ke saath compare, per-partition alerting, aur ek **real seekhi hui galti** jo design mein fix hui. Drain time ka arithmetic dikhata hai ki numbers yaad nahi kiye, **samjhe** hain (25 ms → 40/s per thread → 480/s). Rebalance storm wala point Kafka ke andar ki samajh hai ([misc-01](#/topic/misc-01) trap 4). Estimation ka tareeka [hld-07](#/topic/hld-07) mein.

::: warn
Transcript ke numbers dekho: 216,000 (3 ghante sale peak pe, hypothetical) aur ~20,000 (asli 40-minute outage, us waqt kam traffic). Dono consistent hain kyunki traffic alag time ka hai. Apne project mein bhi jab hypothetical aur real numbers dono bolo, toh saaf bolo kaunsa kaunsa hai ("on a sale day that would be...", "the real outage was at a quieter hour..."). Interviewer numbers likh leta hai aur mismatch pakadta hai.
:::

### Level 7: 10x

```text
Interviewer: Traffic grows 10x. What breaks first and what would you change?

Kabir: 10x is about 200 events a second at peak. Kafka itself is nowhere near its
       limits. In order, I'd look at:

       First, the notification consumer. At 200 ms per event, 12 threads give about
       60 a second, so it falls behind. Options: a key-based worker pool inside the
       consumer, so the same order id always goes to the same worker and ordering
       holds; or a new topic with more partitions and a planned migration, since
       just adding partitions remaps keys. Notifications don't really need strict
       ordering, so on a recent Kafka I'd also evaluate share groups, which let
       more consumers than partitions work on one topic.

       Second, the outbox table. More inserts and deletes mean more bloat; I'd move
       to daily partitions and drop old ones instead of deleting rows.

       Third, the relay. A single relay polling 500 rows every 200 ms tops out
       around 2,500 a second, so it's fine at 10x, but at much more than that, or
       if we needed lower latency, I'd move to Debezium CDC, if the platform team
       would support Kafka Connect.

       And the orders database itself would need attention before Kafka does, but
       that's a separate conversation.
```

**Kya signal mila:** "Kafka scales" bolne ki jagah Kabir ne **bottlenecks ko order mein** rakha, har ek ka arithmetic diya, aur fix ke saath uski keemat (partitions badhane se keys remap) bhi. Share groups ko "on a recent Kafka I'd evaluate" bol ke hedge kiya: naye feature ko production mein bina try kiye "use karunga" bolna risky hai ([misc-02](#/topic/misc-02) mein share groups ki detail hai). Last line ("orders database would need attention before Kafka") dikhata hai ki woh poore system ko dekh raha hai, sirf apne hisse ko nahi.

### Ladder ka pattern

| Level | Sawaal ka type | Woh kya test karta hai |
|---|---|---|
| 1 | Why this tech? | Alternatives aur context-based judgement |
| 2 | Why this pattern? | Core concept ki samajh (dual write) |
| 3 | Component X fail hua toh? | Failure modes, detection, recovery |
| 4 | Consequence ko kaise sambhala? | Correctness reasoning, honest limits |
| 5 | Guarantee kahan toot-ti hai? | Edge cases, calibration ("haan, zyada hai") |
| 6 | Long outage / slow consumer | Operations, estimation, seekhi hui galti |
| 7 | 10x | Bottleneck thinking, trade-offs, system-wide nazar |

Apne project ke liye yahi 7 sawaal khud se poochho aur jawab sheet ke khaana 13–14 mein likho. Ek dost (ya rubber duck, ya recorder) ke saath bolke practice karo: likha hua jawab aur bola hua jawab bahut alag nikalte hain.

## "I don't know" aur "woh doosri team ka tha"

Deep dive mein aisa sawaal zaroor aayega jiska jawab tumhe nahi pata. Wahi moment honesty test karta hai. Galat tareeke:

- **Guess ko fact ki tarah bolna.** Interviewer agla sawaal usi guess pe poochhega, aur tum gehre gadde mein.
- **Lambi ghumavdaar baat** jisme jawab hi nahi. Interviewer samajh jaata hai.
- **"That was another team's thing"** bol ke ruk jaana, bina kuch add kiye. Yeh curiosity ki kami lagti hai.

Sahi tareeka: **jo pata hai woh bolo, jo nahi pata woh saaf bolo, aur kaise pata karoge ya kya reason karoge woh bolo.**

```text
Interviewer: What replication factor and min.insync.replicas did the topic use,
             and why?

Weak:   We used the best settings for durability.

Better: The platform team owns those defaults. I believe it was replication factor
        3 with min.insync.replicas 2, so with acks=all a write survives one broker
        failure, but I'd want to confirm the exact values rather than guess. What I
        did own was the producer side: acks=all and idempotence on.
```

```text
Interviewer: How does Postgres decide which dead tuples autovacuum cleans up first?

Better: I don't know the internals at that level. What I know from this project is
        that our deletes on the outbox table created a lot of dead tuples and
        autovacuum struggled to keep up; the DB team tuned it for that table. If I
        had to reason about it, I'd start from the autovacuum thresholds per table,
        but I'd be guessing past that point.
```

### "What we did" vs "what I'd do"

Interviewers dhyan se sunte hain ki tum **asli history** bata rahe ho ya **ideal design**. Dono mix kiye toh trust jaata hai (aur reference check ya agla interviewer mismatch pakad sakta hai). Saaf label lagao:

| Phrase | Kab use karo |
|---|---|
| "What we actually did was..." | Asli implementation |
| "In hindsight, I'd..." / "If I built it today..." | Improvement jo tumne kiya nahi |
| "I proposed X, the team chose Y because..." | Tumhari baat nahi maani gayi, aur yeh bilkul theek hai |
| "That part was owned by the platform team; my understanding is..." | Doosri team ka hissa |
| "I didn't measure that directly; the closest number I have is..." | Number nahi hai, proxy hai |

::: warn
Kabhi bhi doosri team ka kaam apna mat batao, ya woh design jo kabhi bana hi nahi "humne banaya" mat bolo. Deep dive ka poora point hi yeh hai ki follow-ups usse pakad lein, aur aksar pakad lete hain: "how did you test that?" pe nakli kahani toot jaati hai. Upar se, background verification aur reference checks mein role/title ki mismatch offer cancel karwa sakti hai. Chhota par sach, bada par jhooth se hamesha behtar hai.
:::

## Red flags: aur unke rewrites

| Red flag | Interviewer kya sochta hai | Kya karo |
|---|---|---|
| Buzzwords ("highly scalable", "fault tolerant", "event-driven microservices") | Kitaab se padha, khud nahi kiya | Har adjective ki jagah ek number ya mechanism |
| Inflated scale ("millions of requests per second") | Number check karega; galat nikla toh sab pe shak | Asli numbers, round karke; peak aur average alag |
| Koi number nahi | Impact pata hi nahi, ya measure nahi kiya | Kam se kam scale, latency, before/after |
| Apna diagram explain nahi kar paana | Diagram kisi aur ka hai | Khud 10 baar draw karo, har arrow ka matlab |
| "We" har jagah | Tumhara hissa kya tha? | Team ke kaam ke liye "we", apne decisions/kaam ke liye "I" |
| "I" har jagah, team ka zikr nahi | Credit le raha hai, ya team player nahi | Doosron ka role naam (role) se credit karo |
| Doosron ko blame karna ("the staff engineer didn't get it") | Conflict mein mature nahi | Disagreement ko data aur outcome se batao, insaan pe nahi |
| "Nothing went wrong" | Self-awareness nahi, ya chhota project | Ek real failure + seekh |
| 15 minute ka monologue | Communication, interviewer ko saath nahi le raha | 2 minute overview, phir "where should I go deeper?" |
| Har sawaal pe "it depends" bina decision ke | Decision nahi le sakta | "It depends on X; in our case X was..., so we chose..." |

### Rewrite 1: buzzwords → mechanism

```text
Weak:   We built a highly scalable, fault-tolerant event-driven architecture using
        Kafka, which made the system very reliable.

Better: Order placement writes the order and an event row in one Postgres
        transaction; a relay publishes those rows to a 12-partition Kafka topic,
        and three consumer groups process them idempotently. The practical result:
        a 40-minute loyalty outage didn't touch checkout.
```

Pehla version 5 adjectives aur 0 facts hai. Doosra mechanism + ek outcome hai, aur interviewer ke paas aage poochne ko 5 concrete cheezein hain.

### Rewrite 2: "we" → "I" (bina team ko mitaaye)

```text
Weak:   We decided to use an outbox, and we built a relay and a DLQ, and we rolled
        it out.

Better: I proposed the outbox in the design doc and built the relay and the shared
        idempotency library. A teammate migrated the notification and analytics
        consumers, another built the dashboards, and I paired with the loyalty team
        on their consumer. I ran the rollout: analytics first, then notifications,
        then loyalty.
```

### Rewrite 3: inflated → honest scale

```text
Weak:   The system processes millions of events every day at massive scale.

Better: Peak is about 1,200 orders a minute on sale days, so around 20 events a
        second. Kafka-wise that's small; the hard part wasn't throughput, it was
        correctness: duplicates, ordering and not losing events.
```

Chhota number bolne mein sharm mat karo. "Throughput chhota tha, correctness mushkil thi" ek **strong** statement hai: dikhata hai ki tum samajhte ho ki tumhare system mein asli challenge kya tha. Inflated number pe interviewer ek estimation sawaal poochega ("so how many brokers?") aur sab khul jaayega.

### Rewrite 4: blame → disagreement with data

```text
Weak:   The staff engineer wanted synchronous calls, which was obviously wrong, so I
        had to prove him wrong.

Better: A staff engineer proposed calling all four services synchronously. I thought
        three of them didn't belong in the checkout path, so I built a two-day
        prototype: with a 2 second loyalty slowdown, sync calls pushed checkout p99
        to 2.6 seconds; with events it stayed around 310 ms. We went with events for
        those three, and he was right that inventory had to stay synchronous; I
        committed to that.
```

Conflict kahani ka poora structure [beh-01](#/topic/beh-01) aur S2/S10 ke saath [beh-04](#/topic/beh-04) mein hai.

### Rewrite 5: "nothing went wrong" → real failure

```text
Weak:   It went pretty smoothly, no major issues.

Better: Our first DLQ design was wrong. We sent any failure to the DLQ after three
        attempts, and in a staging test where we killed the loyalty database,
        everything landed in the DLQ in two minutes. We split errors into
        infrastructure errors, which pause and retry, and record errors, which go
        to the DLQ. Since then every new consumer gets a kill-your-DB test before
        launch.
```

## Confidentiality: kya bata sakte ho, kya nahi

Tumhari current company ka NDA aur confidentiality policy interview mein bhi lagu hai. Deep dive mein **design aur reasoning** share karna normal hai; **secrets** nahi.

| Generally theek (anonymise karke) | Mat batao |
|---|---|
| Architecture ka shape (boxes, arrows, patterns) | Source code, internal docs, screenshots |
| Open-source tech choices (Kafka, Postgres, Spring Boot) | Unreleased products, roadmap, launch dates |
| Rounded scale numbers ("about 1,200 orders a minute at peak") | Exact revenue, GMV, margins, financials jo public nahi |
| Latency, error rates, before/after (relative bhi chalega) | Customer names, customer data, kisi user ki info |
| Apne decisions aur trade-offs | Security details: vulnerabilities, keys, internal hostnames, auth design ke weak points |
| Incidents ka general nature aur seekh | Incident ki aisi details jo company ko legal/PR risk mein daalein |

**Anonymise karne ke tareeke:**

- Internal service names ki jagah role: "the loyalty service", "an internal job scheduler".
- Numbers round karo ya relative bolo: "about 1,200", "roughly 3x", "cut by about a fifth".
- Agar company ka naam bhi sensitive lage (rare), toh "a mid-size e-commerce marketplace in India".
- Interviewer ko pehle se bata do: "I'll keep some numbers approximate because of confidentiality." Yeh professional lagta hai, evasive nahi.

::: interview
Agar interviewer kuch aisa pooche jo tum share nahi kar sakte ("what's your company's monthly GMV?"), toh seedha aur politely: *"I'm not able to share that number, but I can tell you the order volume we designed for, which is what drove the architecture."* Interviewer yahi chahta hai: woh tumhari judgement dekh raha hai, aur NDA ka respect bhi ek signal hai. Jo candidate pichli company ke secrets khule mein bata de, uspe naya employer kaise bharosa kare?
:::

## Levelling: wahi project, SDE-2 jaisa vs senior jaisa

Same P1, do tarah se sunaya ja sakta hai. Level ka farak project ke size se kam, **tumhare kaam ki shape** se zyada aata hai.

| Dimension | SDE-2 version | Senior / L5 version |
|---|---|---|
| Problem | "We were moving side effects to Kafka; I built the outbox and relay" | "I saw that checkout was coupled to services that didn't belong in its path, prototyped the alternative and got the decision made" |
| Ambiguity | Design diya gaya, implement kiya | Problem ko define kiya, options aur numbers se direction tay ki |
| Influence | Apni team ke andar | Staff engineer ke saath disagreement data se resolve; loyalty team ke saath pair kiya; library doosri teams ke liye |
| Technical | Outbox, idempotency sahi implement | Plus failure classes (DLQ classification, reconciliation job) aur operability (alerts jo teen failures ek metric se pakdein) |
| People | Code reviews | Doosri teams ko pattern sikhaya, checklist banayi ("kill your DB" test) |
| Reflection | "In hindsight, partitioned outbox table" | Plus org-level: "next time I'd get event contracts and a schema policy agreed across teams first" |

Kabir ka actual P1 SDE-2 se thoda upar ki taraf jaata hai (prototype se decision, shared library, doosri team ke saath pairing). Agar tumhare project mein aisa kuch hai, toh use **explicitly** bolo; interviewer apne aap nahi samjhega. Par jo nahi kiya, use senior dikhne ke liye mat jodo.

::: tip
Senior signal ke liye chhote, sach waale phrases: "I wrote the design doc and ran the review", "I got buy-in from the loyalty team by pairing on their first consumer", "I made the failure test part of our launch checklist", "two other teams reused the library". Har ek ke peeche ek follow-up ka jawab ready hona chahiye ("which teams? what did the review change?").
:::

## Whiteboard tips aur 45-minute round ka flow

### Diagram kaise banao

- **Left se right, request ke flow mein:** client/API → DB → relay → Kafka → consumers. Interviewer aankh se flow follow kar sake.
- **Pehle 5–7 boxes, detail baad mein.** Shuru mein DLQ, replay, monitoring sab mat bharo; jab poochhe tab jodo. Bhara hua diagram padhna mushkil hai.
- **Har arrow pe label:** "sync", "one DB transaction", "key = orderId". Unlabelled arrow pe interviewer ka pehla sawaal yahi hoga ki yeh kya hai.
- **Numbers diagram pe likho:** "12 partitions", "~20 events/s peak". Baad mein reference karna aasaan.
- **Apna hissa highlight karo** (alag rang ya ek star), taaki "tumne kya banaya" diagram se hi dikhe.
- **Virtual whiteboard** (Excalidraw, Miro, Google Drawings, ya jo tool company de) pe pehle se practice karo: shapes aur arrows banane mein time waste na ho. Kuch interviewers shared doc mein text diagram bhi accept karte hain:

```text
Order API --(one DB tx)--> Postgres [orders + outbox]
                                |
                         relay (poll 200 ms, single active)
                                |
                        Kafka order-events (12 partitions, key=orderId)
                         /            |              \
                   loyalty      notifications     analytics
                      \______________|______________/
                                     |
                         per-consumer DLQ --> replay tool
```

- **Bolte raho jab draw karo:** chup chaap 3 minute draw karna awkward hai. "I'll draw the write path first, then the consumers."

### 45-minute flow

| Minute | Kya hota hai | Tumhara goal |
|---|---|---|
| 0–5 | Intro, "tell me about yourself" | 60–90 s pitch, hook mein project |
| 5–10 | Project overview | 2 minute: problem, scale, architecture diagram, tumhara role. Phir: "Where would you like me to go deeper?" |
| 10–30 | Drill-down | Seedhe jawab, numbers, trade-offs, failure modes. Har jawab 1–2 minute, lamba nahi |
| 30–38 | Behavioral angle | "What went wrong?", "a disagreement in this project?", "what would you change?" |
| 38–45 | Tumhare sawaal | Team, scale, on-call, tech debt, kaise success measure hoti hai |

::: note
Overview ke baad interviewer se direction poochhna ("Would you like me to go into how we guaranteed delivery, or the operational side?") bahut kaam ka hai: tum control mein ho, aur interviewer apni rubric ke hisaab se time bacha leta hai. Par yeh question tabhi poochho jab tumhare paas dono raaston pe depth ho.
:::

### Interview se pehle ka checklist

- [ ] Pitch 5 baar bola, 90 second ke andar.
- [ ] Primary aur backup dono ke sheets bhare, khaana 7 aur 13 khaas karke.
- [ ] Diagram blank paper pe 3 minute mein bana sakte ho.
- [ ] Har number ka source pata hai (measured, estimated, ya platform default).
- [ ] 7 ladder sawaal (why tech, why pattern, component fail, consequence, guarantee breaks, long outage, 10x) bole hue.
- [ ] 1 failure story project ke andar ki.
- [ ] Confidentiality check: kaunse naam/numbers round karne hain.
- [ ] Company ke liye "why this role" line.

## Ek hafte ka practice plan

| Din | Kaam (30–60 min) |
|---|---|
| 1 | Project chuno (primary + backup), sheet ke khaane 1–6 bharo |
| 2 | Khaane 7–12 (decisions, hardest problem, failures, metrics, change, learnt) |
| 3 | Diagram 3 baar draw karo, har arrow ka failure mode / detection / recovery likho (khaana 13) |
| 4 | Ladder ke 7 sawaal bolke record karo; sunke kamzor jawab theek karo |
| 5 | Pitch finalize, 5 baar timer ke saath |
| 6 | Dost ke saath mock: unhe bolo har jawab pe "why?" poochte raho, kam se kam 5 level |
| 7 | Backup project ka short drill, aur checklist |

Mock mein dost ko yeh chapter ka ladder de do. Jo sawaal pe tum atke, wahi sheet mein add karo. STAR practice ka method [beh-01](#/topic/beh-01) mein aur stories ke cards [beh-04](#/topic/beh-04) mein hain.

## Quick recap

- Project deep dive HM/techno-managerial rounds (commonly reported at Indian product companies), Amazon LP rounds, Meta behavioral, Atlassian manager interview aur system design openings mein aata hai. Google ka **reported pilot** (H2 2026, select US teams) G&L round mein past project ka technical design discussion jodta hai.
- Grade hota hai: ownership, depth, trade-offs, impact, communication, self-awareness aur level. Interviewer har jawab ke neeche "kyun" aur "kaise" lagata hai.
- "Tell me about yourself" = 60–90 s: present → ek strong hook (deep-dive project + number + outcome) → past highlight → why this role. Biography aur tech-list nahi.
- Project: tumhara role central, depth, real trade-offs, numbers, ek failure, recent, relevant. Do tayyar rakho (primary + backup).
- Preparation sheet ke 15 khaane; sabse zaroori: decisions (options → choice → kyun → keemat) aur har arrow ka failure mode / detection / recovery.
- P1: inventory sync; order + event ek Postgres transaction (outbox); single-active polling relay (advisory lock) → `order-events` (12 partitions, key `orderId`); 3 idempotent consumer groups; per-consumer DLQ + replay.
- Outbox dual write ko hatata hai (lost event aur ghost event dono). Kafka transactions Postgres ko include nahi karte.
- Delivery at-least-once; consumers `processed_events` (group + event id) se same DB transaction mein dedup, DB commit pehle aur offset baad mein. External side effects (SMS) pe exactly-once nahi: honestly bolo.
- Ordering sirf partition ke andar: key = entity id. Toot sakti hai: multiple relays, retries/DLQ, partition count badalna. Version check aur pending reversal se sambhala.
- Infra errors DLQ mein nahi (pause + backoff + lag alert); sirf record errors DLQ mein. Lag per-partition aur time mein; worst-case lag retention se kaafi kam.
- Red flags: buzzwords, inflated scale, no numbers, apna diagram na samjhana, sab "we", blame, "nothing went wrong". "What we did" aur "what I'd do" alag label karo; "I don't know, here's how I'd find out" theek hai.
- Confidentiality: design aur rounded numbers share karo, code/financials/customers/security nahi. Level ka farak scope, ambiguity, influence aur mentoring se aata hai, aur wahi bolo jo sach mein kiya.

::: card
@q Tell me about yourself (SDE-2 backend role). Iska structure kya hona chahiye?
@a 60–90 second: (1) present: role, company ek line mein, team kya own karti hai, stack; (2) ek strong hook: deep-dive wala project, ek line problem + ek number + ek outcome; (3) past: pichli company ka ek highlight; (4) why this role, company-specific. College se biography ya tech ki list nahi. Hook isliye daalo ki interviewer ka agla sawaal wahi ho jahan tum strong ho.
:::

::: card
@q Project deep dive mein interviewer asal mein kya grade karta hai?
@a Ownership (tumne kya drive kiya), depth (5–6 level neeche bhi specific jawab), trade-offs (alternatives aur keemat), impact (before/after numbers), communication (structure, diagram, interviewer ko saath le ke chalna), self-awareness (kya galat hua, kya badloge) aur level (scope, ambiguity, influence). Project sirf zariya hai; signal tumhare baare mein chahiye.
:::

::: card
@q Deep dive ke liye project kaise chunoge?
@a Jahan mera role central tha, technical depth aur real trade-offs the, numbers hain, kuch galat hua aur seekha, 2–3 saal ke andar ka hai, target role se relevant hai, aur bina confidential cheezein bataye explain ho sakta hai. "Sabse bada" nahi, "sabse mera aur sabse gehra". Ek primary aur ek alag flavour ka backup tayyar rakhta hoon.
:::

::: card
@q Dual write kya hai aur outbox use kaise solve karta hai?
@a Dual write = DB mein save aur Kafka pe publish, do systems bina shared transaction ke. DB commit ke baad crash → event lost; publish pehle aur commit fail → ghost event. Outbox mein event usi local DB transaction mein ek table row ki tarah likha jaata hai, toh dono saath commit ya saath rollback. Ek relay baad mein rows ko Kafka pe le jaata hai. Keemat: at-least-once delivery, toh consumers idempotent chahiye.
:::

::: card
@q Polling publisher vs Debezium CDC: kab kya chunoge?
@a Polling: sirf app code + ek indexed query, latency poll interval jitni (~100 ms–1 s), table cleanup aur single-active relay chahiye. CDC: WAL padhta hai, milliseconds latency, commit order naturally, par Kafka Connect + Debezium + replication slot chalana padta hai (connector down → WAL disk bhar sakta hai). Chhota/medium volume aur Connect infra nahi → polling; high volume, low latency, platform support → CDC.
:::

::: card
@q Relay ne Kafka pe batch bheja, ack aaya, aur rows published mark karne se pehle crash. Kya hoga?
@a Rows abhi bhi unpublished hain, toh agla relay unhe dobara publish karega: consumers ko duplicates milenge. Yeh at-least-once ka expected nateeja hai, bug nahi. Fix consumer side pe: event id (outbox row likhte waqt set, republish pe same) se idempotent processing. Detection ke liye "oldest unpublished outbox row age" pe alert.
:::

::: card
@q Idempotent consumer ka processed-events pattern step by step batao.
@a Table `processed_events` (consumer_group, event_id) primary key. Consumer ek local DB transaction mein pehle `INSERT ... ON CONFLICT DO NOTHING`, 0 rows = duplicate, skip; warna business change. DB commit pehle, Kafka offset commit baad mein. Crash commit se pehle → sab rollback, redelivery process hogi; commit ke baad → redelivery conflict pe skip. Rows topic retention se lambi rakho (jaise 14 din vs 7).
:::

::: card
@q Kafka offset pe dedup kyun nahi kar sakte?
@a Kyunki duplicate hamesha same offset pe nahi aata. Relay ka republish ya DLQ se replay ek naya record hai, naye offset ke saath, par wahi business event. Sirf producer ka diya hua event id stable hai. Offset sirf "kahan tak padha" batata hai, "yeh event pehle process hua ya nahi" nahi.
:::

::: card
@q 12 partitions, key = orderId. Ordering ki guarantee kya hai aur kahan toot sakti hai?
@a Ek partition ke andar order guaranteed, toh ek order ke saare events sequence mein. Alag orders ka aapas mein order nahi, aur chahiye bhi nahi tha. Toot sakti hai: kai relay instances parallel publish karein, producer retries (idempotent producer bachata hai), ek event DLQ/retry mein aur agla aage process ho, ya partition count badalne se key ka partition badle. Fixes: single-active relay, idempotent producer, version check / pending state, partitions pehle se socho.
:::

::: card
@q 20 events/second ke liye 12 partitions kyun? Zyada nahi?
@a Throughput ke liye zyada hai, maan lo. Sizing consumer parallelism se: consumer group mein parallelism ka ceiling partition count hai; 200 ms per event wala consumer ek thread pe ~5/s karta hai, 12 pe ~60/s (3x headroom). Keyed topic mein partitions baad mein badhane se keys remap hoti hain, toh headroom pehle. 12 kai numbers se divide hota hai (2, 3, 4, 6 consumers).
:::

::: card
@q Consumer ka apna DB 40 minute down hai. Events DLQ mein jaane chahiye?
@a Nahi. Infra errors (apna DB down, connection timeout) har record pe fail karenge, toh DLQ mein daalna = poora stream DLQ mein. Consumer ko pause karke backoff ke saath retry karo, partition ruka rahe (order bacha), lag alert baje. DLQ sirf record-specific errors ke liye: validation, deserialization, unknown schema version. Dhyan: retry ke dauraan poll chalta rahe, warna max.poll.interval.ms cross → rebalance storm.
:::

::: card
@q DLQ ek shared rakhoge ya per consumer group? Replay kaise karoge?
@a Per consumer group, kyunki failure event ki nahi, consumer ki hoti hai: loyalty ka fail event notifications ke liye theek ho sakta hai. Replay tool DLQ records ko event id / time / exception se filter karta hai, dry-run count dikhata hai, phir us consumer ke apne replay topic pe bhejta hai. Main topic pe republish karte toh saare groups ko event dobara milta. Headers mein original topic, partition, offset, exception.
:::

::: card
@q Consumer kai ghante down rahe toh kya check karoge?
@a Checkout/producer pe asar nahi (decoupling ka point). Lag kitna banega: rate × time (1,200/min × 180 min = 216,000). Retention (7 din) se kaafi kam hai, toh loss nahi. Recovery ke baad drain time: consumer capacity − incoming rate (jaise ~480/s vs ~8/s). Alerts per-partition max lag aur time lag pe, sirf total pe nahi.
:::

::: card
@q 10x traffic pe kya pehle tootega? (P1 jaise system mein)
@a Kafka nahi; pehle slow consumers. 200 ms per event wala consumer 12 partitions pe ~60/s karta hai, 10x (~200/s) pe peeche. Fix: key-based worker pool (same key same worker), ya zyada partitions wala naya topic + migration, ya ordering nahi chahiye toh share groups evaluate karo. Phir outbox table bloat (daily partitions + drop), aur bahut zyada volume ya low latency pe polling se CDC. Orders DB bhi dekhna padega.
:::

::: card
@q Deep dive mein aisa sawaal aaya jiska jawab nahi pata. Kya karoge?
@a Guess ko fact mat banao. Jo pata hai woh bolo, jo nahi pata woh saaf bolo, aur kaise pata karta ya kaise reason karta woh batao: "The platform team owned that; I believe it was X, but I'd confirm rather than guess. What I owned was..." Doosri team ka kaam apna mat batao. Honest "I don't know" + reasoning ek strong signal hai; pakda gaya guess sab kuch gira deta hai.
:::

::: card
@q "We" aur "I" ka balance deep dive mein kaise rakhoge?
@a Team ke outcome aur shared kaam ke liye "we", apne decisions aur kaam ke liye "I", aur doosron ka hissa role se credit karo: "I proposed the outbox and built the relay; a teammate migrated two consumers; the platform team runs the cluster." Sab "we" = tumhara hissa gayab; sab "I" = credit chor ya team player nahi.
:::

::: card
@q Confidentiality: deep dive mein kya share kar sakte ho aur kya nahi?
@a Share: architecture ka shape, open-source tech choices, rounded scale aur latency numbers, apne decisions, incidents ki general seekh. Nahi: code, internal docs, unreleased products, non-public financials, customer data, security weaknesses, internal hostnames. Service names role se replace karo, numbers round karo, aur pehle bata do "I'll keep some numbers approximate". NDA ka respect bhi signal hai.
:::

::: card
@q Same project SDE-2 jaisa vs senior jaisa kaise sunai deta hai?
@a SDE-2: diya gaya design end-to-end implement kiya, trade-offs aur failure modes samjhe, apni team mein kaam. Senior: problem khud define kiya, prototype/numbers se decision karwaya, cross-team influence (doosri team ke saath pairing, shared library, checklist), failure classes ke liye process badla. Farak project size se kam, kaam ki shape se zyada. Jo kiya wahi bolo, explicitly.
:::

::: card
@q Project mein "what went wrong?" pe kya bologe?
@a Ek real failure, pattern ke saath: kya toota → kaise pata chala → turant fix → permanent fix → kya badla. Jaise: "Our first DLQ design sent any failure to the DLQ; a staging test that killed the loyalty DB put everything there in two minutes. We split infra errors (pause and retry) from record errors (DLQ), and every new consumer now gets a kill-your-DB test." "Nothing went wrong" sabse kamzor jawab hai.
:::

::: quiz
@q Candidate ka "Tell me about yourself": "I did my B.Tech in 2022, was in the coding club, then joined a fintech as a fresher and worked on many things. Now I work on orders using microservices, Kafka, Kubernetes, AWS, PostgreSQL and Redis. I'm a quick learner and a team player." Sabse badi problem kya hai?
@options
- Bahut chhota hai; kam se kam 5 minute ka hona chahiye
- Tech stack mein Java ka naam nahi liya
- Koi concrete kaam, number ya project ka hook nahi; college se biography aur tech ki list hai
- "Team player" bolna mana hai
@answer 3
@explain Pitch ka kaam ek trailer dena hai: present role, ek strong project ka hook number ke saath, aur why this role. Yahan "many things" aur tech list hai, interviewer ke paas aage poochne ko kuch concrete nahi. 5 minute bahut lamba hai (60–90 s sahi); "team player" mana nahi, bas bina evidence ke zero signal hai.
:::

::: quiz
@q Interviewer poochta hai "Why not just save the order and publish to Kafka right after the commit?" Kaunsa jawab sabse strong hai?
@options
- "That's a dual write. If the pod crashes after the commit, the event is lost; if we publish first and the commit fails, consumers act on an order that doesn't exist. The outbox writes the event in the same DB transaction, and a relay publishes it later."
- "Because Kafka is asynchronous, so it can't be used after a commit."
- "We'd wrap both in a Kafka transaction: begin it before the DB write and commit it after the DB commit, so the order row and the event become atomic together."
- "We used an outbox because it is the industry best practice for event-driven systems."
@answer 1
@explain Strong jawab dual-write ke dono failure directions batata hai aur outbox ka mechanism bhi. Option 3 tempting hai par galat: Kafka transactions sirf Kafka ke andar atomic hain, Postgres unka hissa nahi banta. DB commit ke baad aur Kafka commit se pehle crash hua toh order hai par event abort: wahi dual write, bas naye kapdon mein. Option 4 "best practice" bina kaaran ke hai: interviewer agla "kyun" poochega.
:::

::: quiz
@q Polling relay ne batch publish kiya, Kafka ne ack kiya, aur `published_at` update se pehle relay crash ho gaya. Candidate kya bole?
@options
- "This can't happen because Kafka acks are synchronous."
- "The events are lost, so we run a nightly job to find them."
- "Nothing, because the idempotent producer is on: the broker recognises the batch it already wrote and drops the second copy automatically."
- "The rows are still unpublished, so the next relay instance publishes them again. Consumers get duplicates; delivery is at-least-once by design and consumers dedupe on the event id."
@answer 4
@explain Rows DB mein unpublished hi hain, toh republish hoga: events lost nahi, duplicate hote hain. Option 3 tempting hai: idempotent producer sirf ek producer session ke andar ke retries dedupe karta hai; crash ke baad naya relay wahi rows naye records ki tarah bhejta hai, toh duplicates consumer tak aate hain. Isliye event id se consumer-side dedup.
:::

::: quiz
@q Loyalty consumer: `processed_events` insert aur points credit ek DB transaction mein. Kaunsa order sahi hai?
@options
- Pehle Kafka offset commit, phir DB transaction
- Offset commit karo hi mat; har restart pe shuru se padho
- Dono ka order matter nahi karta kyunki dedup table hai
- Pehle DB transaction commit, phir Kafka offset commit
@answer 4
@explain DB pehle: agar offset commit se pehle crash hua toh event dobara aayega aur processed_events ka conflict use skip karega. Offset pehle commit kiya aur DB transaction se pehle crash hua toh event kabhi dobara nahi aayega: points lost (at-most-once). Dedup table duplicates sambhalti hai, lost events nahi, isliye order matter karta hai.
:::

::: quiz
@q Interviewer: "12 partitions for 20 events a second sounds like a lot." Sabse achha jawab?
@options
- "No, 12 is the standard number of partitions for any topic."
- "It's needed for throughput: a partition is served by one broker thread, so at sale peaks we needed 12 partitions to keep producer latency low."
- "You're right that it's more than throughput needs. We sized it for consumer parallelism and headroom: a 200 ms-per-event consumer gets about 60 a second on 12 threads, and adding partitions later remaps keys and breaks per-order ordering during the change."
- "We wanted to make the system highly scalable for the future."
@answer 3
@explain Calibrated jawab: objection maano, asli kaaran do (parallelism ceiling = partitions, key remapping), aur arithmetic dikhao. Option 2 galat hai: ek partition hazaaron events/s sambhal leta hai, 20/s ke liye ek hi kaafi tha. Option 4 buzzword hai, aur "standard number" jaisa kuch nahi hota.
:::

::: quiz
@q Pehle version mein har failure 3 attempts ke baad DLQ mein jaata tha. Consumer ka apna DB 10 minute down hua. Kya hoga, aur sahi design kya hai?
@options
- 10 minute ke saare events DLQ mein pahunch jaayenge; infra errors pe pause + backoff + lag alert karo, sirf record-specific errors DLQ mein bhejo
- Kuch nahi hoga, Kafka khud retry karta hai
- Events lost ho jaayenge kyunki retention khatam ho jaayegi
- Sirf ek event DLQ mein jaayega, baaki partition atka rahega
@answer 1
@explain DB down hai toh har record fail hoga, aur "3 attempts ke baad DLQ" rule poora stream DLQ mein daal dega. Infra errors transient hain: partition rok ke backoff se retry karo. Retention (7 din) 10 minute se kahin zyada hai, toh lost nahi hote. Kafka consumer group mein khud koi per-record retry nahi karta; yeh client/framework ka kaam hai.
:::

::: quiz
@q Interviewer ne topic ka `min.insync.replicas` poocha, jo platform team set karti thi aur candidate ko pakka yaad nahi. Best jawab?
@options
- "It was 3, for maximum durability." (confidently, guess karke)
- "That's not my area, I don't know."
- "We used the best settings for durability."
- "The platform team owns that; I believe it was 2 with replication factor 3, but I'd confirm rather than guess. What I owned was the producer: acks=all and idempotence on."
@answer 4
@explain Jo pata hai, jo nahi pata, aur apna hissa: teeno saaf. Confident guess (option 1) pe interviewer agla sawaal poochhega aur galat nikla toh baaki jawabon pe bhi shak hoga. Option 2 curiosity ki kami lagta hai, option 3 buzzword hai.
:::

::: quiz
@q Candidate: "We built the outbox, we built the relay, we built the DLQ, and we rolled it out." Interviewer ke notes mein sabse likely kya likha jaayega?
@options
- Strong teamwork signal
- Unclear what the candidate personally did
- Strong ownership signal
- Candidate is too humble, hire
@answer 2
@explain Sab "we" hone se debrief mein candidate ka apna contribution dikhta hi nahi, aur aksar yeh "no data" ban jaata hai. Sahi: "I proposed the outbox and built the relay; a teammate migrated two consumers; another built the dashboards." Teamwork tab dikhta hai jab doosron ka role bhi specific ho, sirf "we" se nahi.
:::

::: quiz
@q Interviewer pichli company ka monthly GMV poochta hai, jo public nahi hai. Kya karna chahiye?
@options
- Number bata do, interviewer ne poocha hai toh theek hai
- Ek bada number guess karke bata do taaki project impressive lage
- Politely mana karo aur design ko drive karne wala number do: "I can't share that, but the system was designed for about 1,200 orders a minute at peak."
- Interview wahin rok do aur recruiter ko complain karo
@answer 3
@explain Non-public financials NDA ke andar aate hain; unhe share karna khud ek negative signal hai (naya employer bhi tumpe bharosa karega?). Interviewer ko asal mein woh number chahiye jo architecture ko drive karta hai, aur woh rounded form mein dena theek hai. Number banana (option 2) seedha jhooth hai.
:::

::: quiz
@q Do candidates ne same outbox project sunaya. Kaunsi line sabse saaf senior-level signal deti hai (agar sach ho)?
@options
- "I implemented the relay exactly as the design doc said."
- "I saw checkout was coupled to services that didn't belong in its path, built a two-day prototype with numbers to settle the debate, and paired with the loyalty team so they could adopt the pattern."
- "I used Kafka, Spring Boot, PostgreSQL and Kubernetes."
- "I fixed several tricky bugs during the rollout and worked late nights to make sure we hit the launch date."
@answer 2
@explain Senior signal = problem khud pehchana (ambiguity), data se decision karwaya (influence), doosri team ko enable kiya (cross-team). Option 1 achha SDE-1/SDE-2 execution hai par scope diya hua hai. Option 3 sirf tech list hai, aur option 4 mein na scope hai na impact.
:::
