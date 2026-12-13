# Resume, referrals & offers

Interview clear karna aadhi kahaani hai. Baaki aadhi interview se **pehle** (resume shortlist ho, referral mile, interviews sahi time pe lagein) aur **baad** mein hoti hai (offer samajhna, negotiate karna, notice period aur background check sambhalna). SDE-2 level pe yahi phase sabse zyada paisa aur level decide karta hai: ek accha negotiation ya sahi level (L4 vs L5) agle 3–4 saal ki earning pe lakhs ka farak daal deta hai, aur ek galat step (signed offer ke bina resign, CTC mein jhooth, offer accept karke ghost) poori switch bigaad sakta hai. Is chapter mein: SDE-2 resume ka structure, experience bullets ka formula aur Kabir ke kaam se 10 before → after rewrites, ATS ka sach aur myths, Kabir ka poora sample resume, referrals kaise maange (English message templates ke saath), applications ko batch karna taaki offers ek saath aayein, India ka notice period game, CTC ke components (joining bonus clawback, RSU vesting, ESOPs, PF/gratuity aur naye labour codes), do fictional offers ka worked comparison, negotiation scripts, down-levelling, counter-offers, background verification aur offer letter checklist. Stories kaise banti hain woh [beh-01](#/topic/beh-01) (STAR) aur [beh-04](#/topic/beh-04) (story bank) mein hai, aur resume pe likhe project ki gehri padtaal [beh-05](#/topic/beh-05) mein; yahan unhi stories ko resume bullets aur offer-stage ki baaton mein badalte hain.

Is chapter ka example candidate wahi **Kabir** hai jo poore Behavioral track mein hai: 4.5 saal ka backend engineer (Java 21, Spring Boot, Kafka, PostgreSQL, Docker, Kubernetes on AWS), abhi **Tealcart (ek fictional company)** mein Software Engineer II (Orders & Payments integration, 7 engineers ki team), aur usse pehle 2 saal **Ledgerly (fictional fintech SaaS)** mein. Saare numbers, companies aur contact details fictional hain.

## Recruiter 30 second mein kya dekhta hai

Pehle sach samjho: tumhara resume padha nahi jaata, **scan** hota hai. Recruiter ke paas ek role ke liye sau-do sau applications hain, aur pehli nazar mein woh bas chaar sawaal ka jawab dhoondhta hai:

1. **Level fit**: kitne saal ka experience, kis title pe, kis scope ka kaam? SDE-2 role ke liye 3–6 saal aur "feature/service owner" wala kaam dikhna chahiye.
2. **Stack fit**: JD mein jo core cheezein hain (Java, Spring Boot, distributed systems, Kafka, SQL) woh dikhti hain kya, aur kaam mein use hui dikhti hain, sirf skills list mein nahi?
3. **Impact**: kuch measurable kiya hai kya, ya sirf "worked on" likha hai?
4. **Red flags**: unexplained gaps, har 6 mahine mein job change, bina dates ke entries, 4 page ka resume, typos.

Hiring manager aur interviewers baad mein resume ko alag nazar se padhte hain: woh dhoondhte hain ki **kya poochhein**. Har bullet ek potential interview question hai. Isliye resume pe sirf woh likho jiske follow-ups ke liye tum ready ho ([beh-05](#/topic/beh-05) yahi prep karata hai).

::: tip
Resume ka kaam job dilana nahi, **interview dilana** hai. Aur interview mein resume ka kaam hai sahi questions trigger karna. Har bullet ko is nazar se dekho: "Agar interviewer is line pe 10 minute poochhe, toh kya main ready hoon?"
:::

## SDE-2 resume ka structure

### Length

4–5 saal ke experience pe **1 page** common advice hai, aur zyada tar recruiters isi ko prefer karte hain. 2 page tabhi jab sach mein bharne layak kaam ho (6+ saal, kai companies). 3 page SDE-2 ke liye kabhi nahi. Page bhar ke dikhane ke chakkar mein purane college projects, "hobbies" aur 20 tools ki list mat bharo: Tealcart ke 6 strong bullets college ke 3 projects se zyada bolte hain.

### Section order

| Order | Section | Kya likho | Note |
|---|---|---|---|
| 1 | Header | Naam, role headline, city, email, phone, LinkedIn, GitHub (agar kuch dikhane layak hai) | Ek-do lines |
| 2 | Summary (optional) | 2 lines: kitne saal, kya banate ho, kis scale pe | Generic summary se behtar hai kuch na likhna |
| 3 | Experience | Reverse chronological, har role mein 3–6 bullets | Resume ka 70–80% hissa |
| 4 | Skills | Grouped: languages, frameworks, data/messaging, cloud/infra, testing | Sirf woh jo interview mein defend kar sako |
| 5 | Projects (optional) | Sirf agar experience se kuch alag dikhate hain (open source, side project with users) | 4+ saal pe zyada tar log skip karte hain |
| 6 | Education | Degree, college, saal | Experienced candidate ke liye neeche; CGPA optional |
| 7 | Achievements (optional) | Competitive programming rating, patents, talks, awards | Sirf strong cheezein |

Fresher ka resume education se shuru hota hai; 4.5 saal pe **experience upar**. Education ko neeche bhejo, aur 10th/12th ke marks hata do.

### Header: kya daalo, kya bilkul mat daalo

Indian resumes mein ek purani aadat chali aa rahi hai jo product companies mein ulta asar karti hai:

| Daalo | Mat daalo | Kyun |
|---|---|---|
| Naam | Photo | Recruiter ko zaroorat nahi; bias ka risk; ATS parsing bigad sakti hai |
| City (aur "open to relocation" agar sach hai) | Poora ghar ka address | City kaafi hai |
| Ek professional email | Date of birth, age | Irrelevant, aur age bias invite karta hai |
| Phone (country code ke saath) | Marital status, father's name, religion, nationality, gender | Job se koi lena dena nahi |
| LinkedIn URL | "Declaration: I hereby declare that the above information is true..." | Purana sarkari format; jagah barbaad |
| GitHub, agar kuch dikhane layak ho | "Curriculum Vitae" ya "Resume" heading | Sabko pata hai ye resume hai |
| | Passport number, PAN, Aadhaar | Privacy risk: kabhi resume pe mat likho |

Email ka naam bhi dekho: `coolboy_99@...` jaisa email recruiter ko pehli line pe hi casual lagta hai. Naam pe based ek simple email rakho.

### Summary: likho toh kaam ka likho

Zyada tar summaries kuch nahi bolti. Dekho:

```text
BEFORE
Hardworking and passionate software engineer with excellent communication skills,
looking for a challenging role in a reputed organization where I can grow.
```

Problem: "hardworking", "passionate", "excellent communication" har resume pe likha hai, aur prove kuch nahi hota. "Looking for a challenging role" company ke baare mein nahi, tumhare baare mein hai. Recruiter is line ko skip karega.

```text
AFTER
Backend engineer, 4.5 years, Java 21 / Spring Boot / Kafka / PostgreSQL on AWS.
Own order and payment flows for an e-commerce marketplace with ~8M monthly users;
led an event-driven order platform handling ~1,200 orders/min at sale peak.
```

Ab 2 lines mein level, stack, domain aur scale teeno hain. Agar aisi summary nahi ban rahi, toh summary skip kar do; experience khud bol dega.

## Experience bullets ka formula

Har bullet is shape mein:

> **Action verb** + **kya kiya** + **kaise kiya (tech/approach)** + **measurable result**

Ise aksar "X-Y-Z formula" bhi kehte hain: *Accomplished [X] as measured by [Y], by doing [Z]*. Order tum badal sakte ho; chaaron cheezein honi chahiye.

### Achhe action verbs (aur kab kaunsa)

| Tumhara role | Verbs | Example |
|---|---|---|
| Tumne lead kiya, decisions tumhare the | Led, Designed, Drove, Owned, Proposed | "Led a 3-engineer migration..." |
| Tumne banaya | Built, Implemented, Shipped, Migrated, Automated | "Built a scheduled job that..." |
| Tumne sudhara | Reduced, Cut, Improved, Fixed, Replaced | "Cut flaky builds from ~12% to <1%..." |
| Tumne doosron ko aage badhaya | Mentored, Onboarded, Introduced, Drove adoption | "Onboarded 2 new graduates..." |
| Team ka kaam, tumhara hissa | Contributed, Co-designed, Partnered with | "Co-designed the checkout retry policy with..." |

**Sabse important rule: verb tumhare asli role se match kare.** Agar tum 3 logon ki team mein ek the, toh "Led" mat likho. Interviewer pehla follow-up yahi karega: "Team kitni badi thi, aur decisions kaun le raha tha?" Agar answer verb se match nahi karta, toh baaki resume pe bhi bharosa ghat jaata hai. Ulta galti bhi hoti hai: Indian candidates kai baar khud ke kaam ko "Was part of the team that..." likh dete hain jabki unhone use drive kiya tha. Dono galat hain: **jo kiya, wahi likho, na kam, na zyada.**

### Numbers kahan se laayein

"Mere paas numbers nahi hain" sabse common bahana hai. Kahan dhoondho:

- **Dashboards aur alerts**: latency (p95/p99), error rate, throughput, CPU/memory, cost (AWS bill).
- **Postmortems aur incident tickets**: kitna time, kitne users/orders affected, kab mitigate hua.
- **CI/CD**: build time, flaky rate, deploy frequency.
- **Support tickets aur ops metrics**: ticket volume kitna gira.
- **Team metrics**: review time, onboarding time, incidents per quarter.
- **Adoption**: kitni teams ne tumhara tool/process apnaya.

Exact number nahi pata toh honest approximation chalega ("~18%", "about 2 GB"), par **jo number likho, uska source tumhe pata ho** aur interview mein bata sako ki kaise measure hua. Ek bhi "made-up" number pakda gaya toh poora resume shaky lagta hai. Aur har bullet mein number zaroori nahi: kuch bullets scope batate hain ("Built and maintained invoicing REST APIs..."), woh bhi theek hai, bas zyada tar bullets mein result ho.

::: warn
Resume pe likha har number interview mein follow-up ka target hai, aur kuch companies background verification mein references bhi le sakti hain. Number fabricate karna ya ek team ki achievement ko akele ki bana dena sirf unethical nahi, practical bhi nahi: "18% kaise measure kiya? baseline kya tha? aur kya badla tha us mahine?" jaise do follow-ups mein bana hua number toot jaata hai. Sirf apne asli kaam ko achhe se shape karo; fabricate kabhi nahi.
:::

## 10 before → after rewrites (Kabir ke kaam se)

Ye section is chapter ka sabse useful hissa hai. Har rewrite mein: weak version, woh weak kyun hai, aur better version. Stories ki poori detail [beh-04](#/topic/beh-04) ke story bank (S1–S10) mein hai; yahan sirf resume ka angle.

### Rewrite 1: incident handling (S1)

```text
BEFORE
Responsible for checkout service and handled production issues.
```

Kyun weak: "Responsible for" duty batata hai, kaam nahi. "Handled production issues" har backend engineer ka kaam hai. Na scale, na result, na tumhara specific contribution.

```text
AFTER
Drove root-cause analysis of a sale-day incident (payment-confirmation p99 350 ms -> 4.1 s,
~2.3% payments timing out): found an N+1 query and a missing composite index; flipped a
feature flag 25 min after the alert (errors back to ~0.4% within 6 min), then shipped a
batched query + online index migration (p99 380 ms, load-tested at 3x sale traffic).
```

Ab interviewer ko teen follow-ups ka material mil gaya (N+1 kaise pakda, online migration kaise ki, 3x load test kaise kiya), aur sab Kabir ke paas hain.

### Rewrite 2: "worked on Kafka" (P1, S2)

```text
BEFORE
Worked on Kafka and microservices.
```

Kyun weak: Kafka ek tool hai, achievement nahi. "Worked on" se pata nahi chalta tumne producer ka ek config badla ya poora platform banaya.

```text
AFTER
Led a 3-engineer project moving order-placed side effects (loyalty, notifications,
analytics) from synchronous calls to Kafka events with a transactional outbox, idempotent
consumers and a DLQ with replay tooling; ~1,200 orders/min at sale peak on 12 partitions.
Checkout stayed unaffected during a 40-minute loyalty-service outage.
```

"Led a 3-engineer project" honest scope deta hai. Aakhri line business impact hai: downstream gira, checkout nahi gira. Ye bullet poore deep-dive round ka entry point hai ([beh-05](#/topic/beh-05)).

### Rewrite 3: cost aur simplification (S6)

```text
BEFORE
Improved search performance and reduced costs.
```

Kyun weak: kitna improve? kitna cost? kaise? "Improved" bina number ke kuch nahi bolta.

```text
AFTER
Replaced a self-managed 3-node Elasticsearch cluster with PostgreSQL full-text search +
trigram indexes for invoice search (p95 45 ms vs 60 ms on ES for our query shapes);
migrated behind a flag over 3 weeks, saving ~Rs 3.5 lakh/month and one on-call runbook.
```

"For our query shapes" chhota sa phrase hai par important: ye claim nahi karta ki Postgres hamesha ES se fast hai. Interviewer trade-off poochhega toh Kabir ke paas jawab hai (fuzzy relevance ranking chahiye toh ES wapas aayega).

### Rewrite 4: flaky tests (S9)

```text
BEFORE
Fixed flaky test cases and improved CI.
```

```text
AFTER
Cut flaky CI builds from ~12% to <1% and median CI time from 19 to 11 min by fixing
3 root causes (shared test DB state, sleep-based async tests, time-zone-dependent dates)
with Testcontainers per test class, polling assertions and an injected Clock; added a
quarantine process so new flaky tests get fixed within a sprint.
```

Kyun better: "3 root causes" dikhata hai ki ye guesswork nahi tha, data se aaya. Quarantine process batata hai ki fix tika rahe, ye senior signal hai.

### Rewrite 5: mentoring (S5)

```text
BEFORE
Mentored juniors.
```

Kyun weak: kitne? kaise? kya hua? Har SDE-2 resume pe ye line hoti hai.

```text
AFTER
Onboarded 2 new graduates with a "first 30 days" runbook (Docker Compose setup,
architecture map, 10 ranked starter tickets) and twice-weekly pairing; both shipped to
production in week 3, one joined on-call in week 6 (team average ~12 weeks).
Runbook later reused by 2 other teams.
```

### Rewrite 6: ambiguous ask se product (S4)

```text
BEFORE
Created a dashboard for the operations team.
```

```text
AFTER
Turned a vague "delayed orders report" request into an at-risk orders job + dashboard
(flags orders past 80% of their promised delivery time) after shadowing ops agents;
"where is my order" tickets fell 18% in the first month, and ops requested it for
2 more regions.
```

Dhyan do: story mein ops ne "two more regions mein maanga" tha, "rollout ho gaya" nahi. Bullet wahi bolta hai jo hua.

### Rewrite 7: influence across teams (S8)

```text
BEFORE
Implemented contract testing.
```

```text
AFTER
Proposed consumer-driven contract tests in CI across Orders, Payments and Catalog via an
RFC, a working setup on my own service and pairing sessions; 4 teams adopted it within a
quarter and breaking-change incidents fell from 6 to 1 per quarter.
```

"Implemented" chhota lagta hai. Asli kaam doosri teams ko bina authority ke manana tha. "4 teams adopted" wahi L5-type influence signal hai jo SDE-2 resume ko upar dikhata hai.

### Rewrite 8: deadline aur scope cut (S7)

```text
BEFORE
Worked on e-invoicing feature under a tight deadline.
```

```text
AFTER
Delivered government reference numbers on e-invoices for a compliance deadline in
5 weeks against an 8-week estimate by splitting must-haves (generate/store/print,
idempotent retries, manual fallback) from later work; shipped 2 days early with zero
compliance misses, and the deferred scope in the next 4 weeks.
```

### Rewrite 9: process improvement (S10)

```text
BEFORE
Good team player. Did code reviews.
```

Kyun weak: "team player" ek adjective hai, evidence nahi. Code reviews sab karte hain.

```text
AFTER
Co-created a PR checklist, a ~400-line PR size guideline and a shared 24-hour review
SLA; review turnaround fell from ~3.5 days to under 1 day.
```

Dhyan do: bullet mein peer ke saath conflict ki kahaani nahi hai. Woh behavioral round ka material hai ([beh-04](#/topic/beh-04)), resume ka nahi. Resume pe sirf outcome.

### Rewrite 10: overclaim ko theek karna (ulta galti)

Ab ek aisa bullet jo **zyada** bolta hai:

```text
BEFORE
Single-handedly re-architected the entire order system, saving crores and making
checkout 10x faster.
```

Kyun khatarnaak: "single-handedly" jhooth hai (3 engineers the, aur staff engineer ke saath design decision hua), "crores" ka koi source nahi, "10x faster" kisi metric se nahi aaya. Interviewer ka pehla follow-up ("10x kis metric pe?") hi ise gira dega, aur phir baaki bullets pe bhi shak hoga.

```text
AFTER
(Rewrite 2 hi sahi version hai: "Led a 3-engineer project...", with the real numbers.)
```

### Bonus: failure story resume pe kaise aaye (S3)

S3 (double-discount bug, ~1,900 orders, ~₹2.1 lakh) ek failure story hai. Failure khud resume pe nahi jaata; resume achievements ka document hai. Par us failure ke baad Kabir ne jo **sudhaar** kiye woh ek honest bullet ban sakte hain:

```text
Added property-based tests for coupon-stacking rules, a 5% canary for config changes
and a discount-per-order outlier dashboard.
```

Interview mein agar koi poochhe "ye kyun kiya?", toh Kabir khul ke S3 sunata hai: galti meri thi, maine khud raise kiya, ye fixes uske baad aaye. Yahi honesty behavioral round mein points deti hai ([beh-02](#/topic/beh-02), Earn Trust).

::: interview
**"Walk me through your resume."** Ye pehle 2–3 minute ka sawaal almost har loop mein aata hai. Resume ko line by line mat padho. Structure: current role aur scope (1 line) → 2 best achievements (1–2 lines each, numbers ke saath) → pichhli company ek line mein → kyun is role mein interest hai. Example: "I'm a backend engineer at Tealcart, on a 7-person team that owns order and payment integration. Two things I'm proudest of: I led the move of order side effects to Kafka events with an outbox, which kept checkout up during a 40-minute loyalty outage, and I drove the fix for a sale-day latency incident. Before that I spent two years at a fintech SaaS company, where I replaced an Elasticsearch cluster with Postgres search. I'm looking for a role with larger-scale distributed systems, which is why this team interests me." Isme 60–90 second lagte hain, aur har line ek achha follow-up kholti hai.
:::

## Skills, projects aur education

### Skills section

- **Group karo**, laundry list mat banao: Languages / Frameworks / Data and messaging / Cloud and infra / Testing.
- **Sirf woh jo defend kar sako.** Skills mein "Go, Rust, Kotlin, Scala" likh diya aur interviewer ne Rust mein code karne ko bol diya toh? Rule: jis skill pe 15 minute ke sawaal ka jawab nahi de sakte, woh hata do ya "familiar" section mein daalo.
- **Rating bars aur percentages mat lagao** ("Java ★★★★☆", "Spring 85%"). Inka koi matlab nahi, aur ATS parse nahi kar pata.
- MS Word, Excel, Windows, "Eclipse", "Git" jaisi basic cheezein SDE-2 pe likhne ki zaroorat nahi (Git sab jaante hain).

### Projects

4+ saal pe projects section tab hi rakho jab woh kuch **naya** dikhaye: koi open-source contribution jo merge hua, koi side project jise log use karte hain, koi tool jo team ke bahar gaya. "To-do app in React" ya "Library management system" 4.5 saal ke experience ke saath sirf jagah leta hai.

### Education aur achievements

Degree, college, saal. CGPA likhna optional hai (achha hai toh rakho). Achievements mein sirf strong cheezein: competitive programming mein achhi rating, publication, patent, conference talk. "Employee of the month" ya "spot award" ek line mein experience ke andar ja sakta hai agar uske saath kaam ka context hai, warna skip.

## ATS: kya sach hai, kya myth

**ATS (Applicant Tracking System)** woh software hai jisme company applications store aur manage karti hai. Bahut saari myths hain, toh pehle samjho ki ye asal mein karta kya hai:

1. **Store aur track**: har candidate ka record, kis stage pe hai, kisne kya feedback diya.
2. **Parse**: resume PDF se naam, email, companies, titles, dates, skills nikaal ke fields mein daalta hai. Agar parsing toot gayi (do columns, tables, text images mein), toh recruiter ki screen pe tumhara profile adhoora ya garbled dikhega.
3. **Search aur filter**: recruiter "Java AND Kafka AND Spring" jaise keywords se search karta hai, ya experience/location se filter karta hai. Tumhara resume tabhi dikhega jab usme woh words hon.
4. **Knockout questions**: application form ke sawaal ("Notice period?", "Willing to relocate?", "Work authorization?") se kuch systems seedha reject kar dete hain agar answer requirement se match nahi karta. Ye sabse asli "auto-reject" hai.

### Aaj ka context: AI aur applications ki baadh

- LinkedIn ne report kiya ki platform pe **lagbhag 11,000 applications per minute** aa rahi thi, ek saal mein **45% zyada**, aur iska link GenAI tools se joda gaya (New York Times, June 2025 ke hawale se). Matlab recruiters ke paas pehle se zyada, aur pehle se zyada ek jaisi dikhti applications hain.
- LinkedIn ka **Hiring Assistant** (recruiters ke liye AI agent, Oct 2024 launch, Sept 2025 se English mein globally available) profiles, resumes aur screening answers ko recruiter ki define ki hui qualifications se match karta hai; LinkedIn kehta hai recruiter hamesha loop mein rahega.
- Amazon publicly kehta hai ki woh hiring mein AI/ML use karta hai (assessments, transcription, candidates ko roles se match karna).

Iska practical matlab: pehli screening mein software ka role badh raha hai, aur ek generic, AI-generated resume ki value gir rahi hai kyunki sab waisa hi bhej rahe hain. Jo cheez alag dikhti hai: **JD se match karta hua specific kaam, asli numbers, aur ek referral** jo tumhe insaan ki nazar tak pahunchaye.

### Myths vs reality

| Myth | Reality |
|---|---|
| "ATS 75% resumes khud reject kar deta hai" | Ye number bina reliable source ke ghoomta hai. Zyada tar rejection insaan karta hai (recruiter), ya knockout questions. ATS ka asli asar: galat parsing aur keyword search mein na dikhna. |
| "White font mein JD ke keywords chhupa do" | Parser ise text ki tarah padh leta hai aur recruiter ko dikh sakta hai. Pakde gaye toh seedha credibility khatam. Kabhi mat karo. |
| "Fancy template se resume alag dikhega" | Do columns, icons, progress bars, text boxes parsing tod dete hain. Simple single-column hi safe hai. |
| "Har job ke liye bilkul naya resume chahiye" | Ek strong base resume + har JD ke liye 10–15 minute ka tailoring (summary, bullet order, keywords jo tumne sach mein use kiye) kaafi hai. |
| "PDF ATS nahi padh sakta, Word bhejo" | Text-selectable PDF (Word/Docs se export, scan nahi) aaj ke systems aaram se parse karte hain. Agar portal Word maange tabhi Word. |
| "Keywords jitne zyada utna achha" | Recruiter ko keyword soup dikhta hai toh resume spam lagta hai. Keyword wahi jo kaam ke bullet mein naturally aaye. |

### Safe formatting checklist

- Single column, standard section headings: **Experience, Skills, Education, Projects**. "My Journey" ya "Where I've Been" jaise creative headings parser ko confuse karte hain.
- Contact info body mein, page header/footer mein nahi (kuch parsers header/footer skip karte hain).
- Dates ek consistent format mein: "Jun 2024 – Present".
- Koi table, text box, image, icon ya graphic important info ke liye nahi.
- Font simple (Calibri, Arial, Helvetica, Garamond, ya LaTeX ka default), size 10–11.
- PDF export karo aur check karo: PDF mein se text select karke Notepad mein paste karo. Agar order aur words sahi aate hain, parser bhi padh lega.
- File name: `Kabir-Backend-Engineer-Resume.pdf` jaisa, `resume_final_v3_new.pdf` nahi.

### JD ke hisaab se tailoring (bina keyword stuffing ke)

Ek JD lo aur teen cheezein karo:

1. **JD ke must-haves highlight karo** (jaise "Java, Spring Boot, event-driven systems, PostgreSQL, ownership of services in production").
2. **Apne bullets ka order badlo** taaki jo match karta hai woh upar aaye. Kafka-heavy role hai toh P1 wala bullet pehle; reliability/SRE-flavoured role hai toh S1 aur S9 pehle.
3. **Jo tumne sach mein kiya uske liye JD ke words use karo.** JD "event-driven architecture" bolta hai aur tumhare bullet mein "Kafka events" hai, toh "event-driven" word add karna honest hai. JD "Go" maangta hai aur tumne Go kabhi nahi likha, toh Go add karna jhooth hai.

::: tip
AI tools se resume ki language polish karna theek hai, par output ka har shabd padho aur khud se poochho: "Kya maine ye sach mein kiya, aur kya main iske 3 follow-ups ka jawab de sakta hoon?" AI aksar "spearheaded", "revolutionized", "seamlessly" jaise phoole hue shabd aur bina source ke numbers daal deta hai. Aur interview rooms mein AI ka use tabhi jab recruiter ne us round ke liye likh ke bola ho ([ai-01](#/topic/ai-01)).
:::

## Kabir ka poora sample resume

Ye ek page ka resume hai, single column, plain text structure jo ATS aur insaan dono padh lein. Saari details fictional hain (contact info bhi `.test` domain aur `90000-00000` jaisa fake number). Real resume mein poora naam likhna.

```text
KABIR
Backend Engineer | Java, Spring Boot, Kafka, PostgreSQL, AWS
Bengaluru, India (open to relocation) | kabir.example@email.test | +91-90000-00000
linkedin.com/in/<your-handle> | github.com/<your-handle>

SUMMARY
Backend engineer with 4.5 years building order, payment and invoicing systems in
Java and Spring Boot. Own order and payment flows for an e-commerce marketplace with
~8M monthly users; led an event-driven order platform handling ~1,200 orders/min at
sale peak.

EXPERIENCE

Software Engineer II, Tealcart (e-commerce marketplace)          Jun 2024 – Present
Orders & Payments integration team (7 engineers)
- Led a 3-engineer project moving order-placed side effects (loyalty, notifications,
  analytics) from synchronous calls to Kafka events with a transactional outbox,
  idempotent consumers and a DLQ with replay tooling; ~1,200 orders/min at sale peak
  on 12 partitions. Checkout stayed unaffected during a 40-minute loyalty-service outage.
- Drove root-cause analysis of a sale-day incident (payment-confirmation p99 350 ms ->
  4.1 s, ~2.3% payments timing out): found an N+1 query and a missing composite index;
  flipped a feature flag 25 min after the alert (errors back to ~0.4% within 6 min),
  then shipped a batched query and an online index migration (p99 380 ms, load-tested
  at 3x sale traffic).
- Turned a vague "delayed orders report" request into an at-risk orders job and
  dashboard after shadowing ops agents; "where is my order" tickets fell 18% in the
  first month, and ops requested it for 2 more regions.
- Proposed consumer-driven contract tests across Orders, Payments and Catalog via an
  RFC and pairing sessions; 4 teams adopted them within a quarter and breaking-change
  incidents fell from 6 to 1 per quarter.
- Cut flaky CI builds from ~12% to <1% and median CI time from 19 to 11 min
  (Testcontainers per test class, polling assertions, injected Clock).
- Onboarded 2 new graduates with a 30-day runbook and pairing; both shipped to
  production in week 3, one joined on-call in week 6 (team average ~12 weeks).

Software Engineer, Ledgerly (invoicing SaaS for small businesses)   Jun 2022 – May 2024
- Replaced a self-managed 3-node Elasticsearch cluster with PostgreSQL full-text search
  and trigram indexes for invoice search (p95 45 ms vs 60 ms on ES for our queries);
  saved ~Rs 3.5 lakh/month and one on-call runbook.
- Delivered government reference numbers on e-invoices for a compliance deadline in
  5 weeks against an 8-week estimate by splitting must-haves from later work; shipped
  2 days early with zero compliance misses.
- Built and maintained invoicing REST APIs in Spring Boot and PostgreSQL.

SKILLS
Languages: Java (8-21), SQL
Frameworks: Spring Boot, Spring Data JPA / Hibernate
Data and messaging: PostgreSQL, Kafka
Cloud and infra: AWS, Docker, Kubernetes
Testing and quality: JUnit 5, Testcontainers, consumer-driven contract tests,
property-based tests, load testing

EDUCATION
B.Tech, Computer Science and Engineering, Example Institute of Technology    2018 – 2022
```

Is resume ke baare mein kuch observations:

- **Tealcart ko 6 bullets, Ledgerly ko 3**: recent aur bada kaam zyada jagah leta hai.
- Har Tealcart bullet ek alag strength dikhata hai: design (P1), debugging (S1), product sense (S4), influence (S8), quality (S9), mentoring (S5). Ek jaise 6 bullets ("built API X", "built API Y") se behtar.
- Company ke saath ek line ka context ("e-commerce marketplace") isliye ki recruiter shayad company ka naam na jaane.
- Koi photo, DOB, declaration, rating bar nahi. Education sabse neeche.
- Agar ek line bhi interview mein defend nahi hoti, use hatao. Ek page ki limit isme madad karti hai: sirf best cheezein bachti hain.

::: note
India mein kai recruiters Naukri ya LinkedIn profile se bhi search karte hain. Profile aur resume ke dates, titles aur companies **bilkul match** karne chahiye. Mismatch (LinkedIn pe "Senior Engineer", resume pe "Software Engineer II") background check aur recruiter dono ko confuse karta hai. Title wahi likho jo company ke records (offer letter, payslip) mein hai; agar internal title alag hai toh bracket mein equivalent de sakte ho: "Software Engineer II (SDE-2 equivalent)".
:::

## Job search strategy

### Channels compare karo

| Channel | Response rate (general experience) | Effort | Kab use karo |
|---|---|---|---|
| **Referral** (employee internally refer kare) | Sabse achha: recruiter ki nazar guaranteed ke kareeb | Medium: logon tak pahunchna, message likhna | Har target company ke liye pehli koshish |
| **Recruiter inbound** (recruiter ne LinkedIn/Naukri pe contact kiya) | Achha: role already open hai aur tum fit lage | Kam | Profile updated aur searchable rakho |
| **Direct apply on careers page** | Kam, par zero nahi | Kam | Jab referral na mile; tailored resume ke saath |
| **Hiring events / drives** | Process tez (ek din mein kai rounds) | Ek poora din | Jab kisi company ka drive tumhare level ke liye ho |
| **"Easy apply" spray** (sau jagah ek click) | Bahut kam | Kam, par time barbaad | Avoid: noise mein noise add karta hai |

### Referral asal mein kya karta hai

Referral tumhe interview **nahi** dilata; woh tumhare resume ko ek recruiter ki **nazar** dilata hai. Employee ek chhota form bharta hai (tumhara resume, job id, kabhi kabhi "candidate ko kaise jaante ho"), aur application ek alag queue mein jaati hai jise recruiter dekhta hai. Uske baad tumhara resume hi decide karta hai. Isliye:

- Referral + weak resume = jaldi rejection.
- Referral + specific job id + strong resume = sabse achha chance.
- "Kisi bhi role ke liye refer kar do" wala referral aksar galat role pe chala jaata hai.

### Referrer kaise dhoondho

1. **Ex-colleagues** (sabse strong): jo log Ledgerly/Tealcart se pehle hi target company jaa chuke hain. Ye tumhara kaam jaante hain.
2. **College alumni**: LinkedIn pe company page → People → college ka filter. Same college ka naam ek turant connection banata hai.
3. **Communities**: meetups, open-source projects, tech communities jahan tum active ho.
4. **Cold LinkedIn**: same team ya same stack wale engineers. Response rate kam, par sahi message ke saath kaam karta hai.

Referral maangne se pehle **sahi role dhoondh lo** (careers page pe job id ke saath). Referrer ka kaam aasaan karo: unhe sochna na pade.

### Referral message templates (English)

Teen principles har message mein: **short** (phone pe ek screen), **specific** (job id + link), aur **easy to say no** (pressure mat do). Hinglish commentary ke saath templates neeche hain.

**1. Cold LinkedIn message** (stranger, same stack):

```text
Hi Ananya, I'm a backend engineer (4.5 yrs, Java/Spring Boot/Kafka) and I saw the
SDE-2 Backend opening on the Payments team (Job ID 12345, link below). Your post on
your team's outbox migration was really useful; I led a similar Kafka + outbox project
at my current company. Would you be open to referring me? I've attached my resume and
a 3-line summary of fit. Completely understand if not. Thanks!

Job link: <careers-page-link>
Fit:
- Led an outbox + Kafka order-events platform (~1,200 orders/min at peak)
- Drove a sale-day latency incident fix (p99 4.1 s -> 380 ms)
- Day-to-day: Java 21, Spring Boot, PostgreSQL, Kubernetes on AWS
```

Kyun kaam karta hai: pehli line mein kaun ho, doosri mein kaunsa role, phir ek **personal connection** (unki post padhi, sach mein), phir 3-line fit jo referrer seedha form mein paste kar sake. "Completely understand if not" pressure hata deta hai. (Naam "Ananya" sirf example hai.)

**2. Alumni message:**

```text
Hi Rahul, I'm Kabir, also from Example Institute of Technology (2022 batch). I'm a
backend engineer at Tealcart and I'm applying for the Senior Software Engineer role on
your Orders platform team (Job ID 67890). Would you be comfortable referring me, or
sharing 10 minutes on what the team looks for? Resume and the job link are below.
Happy to return the favour any time.
```

Alumni ke saath "10 minutes on what the team looks for" ek alag, chhota ask hai: kai log refer karne se pehle tumse ek baar baat karna chahte hain.

**3. Ex-colleague message:**

```text
Hey Priya, hope things are going well at the new place! I'm starting to look around and
saw an SDE-2 backend role on your org's checkout team (Job ID 24680, link below). Since
you know my work from the Ledgerly search migration, would you be okay referring me? My
updated resume is attached. Also happy to hear your honest take on the team.
```

Ex-colleague ko context yaad dilao (kaunsa kaam saath kiya tha), taaki referral form mein woh confidently likh sakein.

**4. Follow-up (ek hafte baad, ek hi baar):**

```text
Hi Ananya, just following up on my note from last week about the SDE-2 Backend role
(Job ID 12345). No worries if you're busy or it's not a fit. Thanks either way!
```

Ek follow-up theek hai; teen follow-ups spam hai. Aur referral ke baad, result jo bhi ho, **thank-you message** bhejo, aur select ho jao toh zaroor batao: referrer ko aksar referral bonus milta hai aur unhe jaanna achha lagta hai.

::: warn
Galtiyan jo referral maangte waqt log karte hain: sirf "Hi" bhejna aur reply ka wait karna; bina job id ke "please refer me"; resume ka Google Drive link jo "request access" maangta hai; ek hi company mein 10 logon ko ek saath same message; aur referral milne ke baad interview ki taiyari na karna (referrer ki reputation bhi tumhare saath judi hai).
:::

### Batching: offers ek saath aayein

Negotiation ki sabse badi taakat ek **competing offer** hai, aur woh tabhi kaam karta hai jab offers ek hi 2–3 hafte ki window mein aayein. Agar Company A ka offer week 2 mein aa gaya aur B ka process week 8 mein khatam hoga, toh A ka deadline nikal jaayega aur tum ek offer ke saath negotiate karoge.

Plan:

1. **Prep pehle, apply baad mein.** DSA, system design, behavioral stories ready hone ke baad hi applications bhejo ([beh-04](#/topic/beh-04) story bank). Pehla interview "practice" mat banao kisi dream company ka.
2. **Slow processes pehle start karo.** Badi companies ke processes candidates aksar 4–8 hafte ke batate hain (referral → recruiter call → OA/phone screen → onsite/loop → hiring committee/debrief → offer). Chhoti companies aur startups kabhi 1–2 hafte mein khatam kar dete hain. Isliye badi companies ko pehle wave mein, tez wali ko 2–3 hafte baad.
3. **Ek-do "warm-up" interviews** un companies mein jahan tum jaana toh chahoge par top choice nahi: real interview ka nervousness pehle wahin nikal jaaye.
4. **Recruiter ko timeline batao.** "I'm in later stages with a couple of other companies" (sirf sach ho tab) recruiter ko process tez karne ki wajah deta hai. Ulta, "I'd need until the 20th to decide" slow wali company ka time khareedta hai.

```mermaid
flowchart LR
    P["Prep: resume, stories, DSA"] --> W1["Wave 1: slow processes"]
    W1 --> W2["Wave 2: fast processes"]
    W2 --> O["Offers in a 2-3 week window"]
    O --> N["Negotiate"]
    N --> S["Sign offer"]
    S --> B["BGV clears"]
    B --> R["Resign and serve notice"]
```

### Pipeline track karo

Ek simple sheet rakho (Excel/Notion, kuch bhi). Example (fictional companies):

| Company | Role / level | Channel | Referrer | Applied | Stage | Next step | Notes |
|---|---|---|---|---|---|---|---|
| Company A | SDE-2 Backend (L4) | Referral | Ex-colleague | 2 Sep | Loop done | HM debrief, ~1 week | Asked about outbox design deeply |
| Company B | Senior SWE | Recruiter inbound | – | 9 Sep | Offer | Reply by 3 Oct | Base negotiable, ESOPs |
| Company C | SDE-2 Platform | Alumni referral | College senior | 5 Sep | Rejected after phone screen | – | Weak on DP: revise |
| Company D | Backend Engineer II | Careers page | – | 15 Sep | OA scheduled | 22 Sep | 90-min OA |
| Company E | SDE-2 | Hiring drive | – | 20 Sep | Onsite | 28 Sep | Machine coding round |

"Notes" column sabse kaam ka hai: har round ke baad 2 lines likho ki kya poocha aur kahan atke. Yahi tumhara revision list banta hai, aur negotiation mein "which team, which level" yaad rehta hai.

## Notice period strategy (India)

### Ground reality

- Private sector mein notice period **contractual** hai: koi central law ise fix nahi karta. Indian IT/product companies mein **60–90 din** common hai, aur kai service companies mein 90 din.
- Naye employer ko aksar jaldi chahiye (30–45 din). Isi gap mein bahut saari switches atak jaati hain.
- **Buyout**: notice ke bache din ke paise de kar jaldi chhootna. Common practice ka formula: (monthly salary / 30) × unserved days. Kis salary pe (gross fixed ya basic) aur buyout allow hoga ya nahi, ye tumhare contract aur employer ki marzi pe hai: ye koi universal rule nahi.
- **Early release**: kai baar manager/HR, knowledge transfer ho jaane ke baad, bina buyout ke jaldi chhod dete hain. Ye maangna padta hai, aur achhe handover se milta hai.

### Buyout ka example

Kabir ka current fixed salary ₹26 L per year hai (monthly ₹2,16,667). Notice 90 din, naya employer 45 din mein join karwana chahta hai, toh 45 din unserved:

| Step | Calculation | Amount |
|---|---|---|
| Monthly fixed | ₹26,00,000 / 12 | ₹2,16,667 |
| Per day (30-day convention) | ₹2,16,667 / 30 | ₹7,222 |
| Buyout for 45 days | ₹7,222.22 × 45 | **₹3,25,000** |

Agar company basic pe buyout calculate kare toh amount kam hoga; contract padho. Ye ₹3.25 L woh number hai jo Kabir negotiation mein **joining bonus** ke roop mein naye employer se maang sakta hai (neeche scripts).

### Joining date negotiate karna

- Offer ke time pe hi joining date clear karo. "I have a 90-day notice period. I'll request an early release after handover and can likely join in 45–60 days; the latest would be 90 days."
- Bahut saari companies 60–90 din wait karti hain, khaaskar senior roles ke liye. Kuch nahi karti; tab buyout ya early release ka plan unke saath share karo.
- Joining date commit karne se pehle current manager se early release ka rough idea le lo (resignation ke baad).

### Notice ke dauraan offers: ethics

India mein ek common pattern hai: resign karo, notice ke 90 din mein interviews do, aur offers ko ek doosre ke against use karo. Kuch baatein:

- **Resign karne se pehle signed offer haath mein ho**, aur ideal case mein background verification (BGV) clear ho chuka ho. Offers revoke hote hain: May 2026 mein Oracle ne global layoffs ke baad IITs/NITs ke kuch campus offers revoke kiye, aur IIT placement bodies ne companies se offers honour karne ya compensation dene ko kaha. Lateral hires ke revoke hone ki kahaaniyan anecdotal hain, par risk zero nahi. Saari communication email pe rakho.
- **Ek offer accept karke doosre interviews dena** legal hai, par transparent raho: jis company ka offer accept kiya hai, agar tum doosri jagah jaate ho toh unhe jaldi aur politely batao, joining date ke ek din pehle nahi.
- **Accept karke back out karna (ya ghost karna)**: legally aam taur pe bada asar nahi hota (offer letter mein kuch specific clause ho toh alag), par recruiter community chhoti hai, aur kuch companies aise candidates ko future mein consider nahi karti (ye commonly reported hai, policy har jagah alag). Back out karna hi hai toh jitna jaldi ho, email pe, sorry ke saath.
- **Offer sirf current company se counter lene ke liye** (jaane ka koi irada nahi) hiring team ka bahut time barbaad karta hai. Agar tum genuinely confused ho, woh alag baat hai.

Decline email template:

```text
Subject: Offer for SDE-2 Backend – Kabir

Hi Meera,

Thank you for the offer and for how smoothly the process went. After a lot of thought,
I've decided to accept another offer that is a closer fit for what I want to work on
next, so I'll have to decline this one.

I really enjoyed meeting the team, especially the discussion on the payments ledger
design, and I hope our paths cross again.

Best regards,
Kabir
```

Short, grateful, bina excuses ke, aur jaldi. Bridge mat jalao: wahi recruiter do saal baad kisi aur company mein ho sakta hai.

### Resign karne ka sahi tareeka

1. Signed offer (aur ideally BGV clearance) ke baad hi.
2. Pehle manager se 1:1 mein baat karo, phir email (email formal record hai).
3. Last working day, handover plan, early release ka request ek saath.
4. Notice ke dauraan kaam serious rakho: wahi manager tumhara reference hai, aur relieving letter wahi company degi.

```text
Subject: Resignation – Kabir

Hi Vikram,

As discussed in our 1:1 today, I'm resigning from my role as Software Engineer II.
As per my 90-day notice period, my last working day would be <date>. I'd like to
request an early release after handover, ideally around <date>.

I'll prepare a handover document for the order-events platform and the at-risk orders
job, and I'm happy to pair with whoever picks them up. Thank you for the support and
the opportunities over the last two and a half years.

Regards,
Kabir
```

Exit pe ye documents lena mat bhoolo: **relieving letter, experience letter, last 3 payslips, Form 16**, aur PF transfer ke liye UAN details. Naye employer ka BGV inhi se hoga.

## Offer samajhna: CTC ke components

India mein "CTC" (cost to company) ek number hai jo bahut kuch chhupata hai. Do offers ka "₹50 L CTC" bilkul alag cheez ho sakta hai. Har component ko alag samjho:

| Component | Kya hai | Guaranteed? | Dhyan dene wali baat |
|---|---|---|---|
| **Base / fixed** | Monthly salary ka saalana total | Haan | Sabse important: aage ke hikes, bonus %, aur aksar buyout isi pe |
| **Variable / performance bonus** | Target % of base, rating aur company performance pe | Nahi | "Target 10%" ka matlab 10% milega, ye guarantee nahi; past payout % poochho |
| **Joining / sign-on bonus** | Ek baar ka cash, kabhi year 1 aur 2 mein split | Haan, par **clawback** ke saath | Jaldi chhoda toh wapas dena pad sakta hai |
| **Relocation** | Shifting ka kharcha ya lump sum | Aksar clawback ke saath | Kabhi reimbursement (bills chahiye), kabhi lump sum |
| **RSUs** | Listed company ke shares, vesting schedule pe milte hain | Shares milenge; **value** stock price pe | Vesting schedule aur stock price risk |
| **ESOPs** | Options: ek fixed strike price pe shares khareedne ka haq | Bahut kam | Liquidity, strike price, exercise window |
| **Retention bonus** | Kuch time rukne pe milne wala cash | Condition pe | Kab aur kis condition pe, likha hona chahiye |
| **Benefits** | Health insurance (family, parents), meal, wellness, learning budget | Haan | Parents ka insurance asli paisa bachata hai |
| **PF (employer share)** | Retirement fund mein employer ka contribution, CTC mein jud ke dikhta hai | Haan | Take-home mein nahi aata |
| **Gratuity** | Lambe service pe milta hai (permanent employees: 5 saal) | Condition pe | Kai CTCs mein jud ke dikhta hai, jabki 5 saal se pehle chhoda toh kuch nahi |

Seekh: **CTC ko "in-hand", "guaranteed cash" aur "maybe" mein todo.** Do offers ko kabhi sirf headline CTC se compare mat karo.

### Joining bonus aur clawback

Joining bonus aksar is shart ke saath aata hai ki ek fixed time (12 ya 24 mahine) se pehle chhoda toh wapas karna padega. Do common patterns:

- **Full clawback**: 12 mahine se pehle chhoda toh poora bonus wapas.
- **Pro-rata**: har poore mahine ke saath kam hota jaata hai. Kuch offers mein likha hota hai jaise "less 8.33% for each full month of work completed", yaani har mahine 1/12.

Example: ₹8,00,000 joining bonus, pro-rata over 12 months, Kabir 7 poore mahine baad chhodta hai: wapas dena = ₹8,00,000 × 5/12 = **₹3,33,333**. Full clawback hota toh poore ₹8 L.

Clawback signed offer mein likha ho toh aam taur pe enforceable maana jaata hai. Exact terms (full ya pro-rata, gross ya after-tax amount, kitne mahine) offer letter mein padho aur samajh na aaye toh HR se likh ke poochho.

### RSUs aur vesting schedules

RSU (Restricted Stock Unit) = company tumhe ek fixed number (ya value) ke shares deti hai jo time ke saath **vest** hote hain (tumhare ho jaate hain). Vest hone pe India mein ye aam taur pe salary income (perquisite) ki tarah taxed hote hain, aur kai companies TDS ke liye kuch shares bech deti hain ("sell to cover"). Tax details apne CA se confirm karo.

Vesting schedules **company ki public policy nahi hain**: koi bhi company inhe officially publish nahi karti. Levels.fyi aur Blind jaise sources pe candidates jo **commonly report** karte hain:

| Company | Commonly reported schedule (4 years) | Shape |
|---|---|---|
| Amazon | 5% / 15% / 40% / 40% | Back-loaded; pehle 2 saal ka gap sign-on cash se bharte hain |
| Google | 38% / 32% / 20% / 10%, monthly, no cliff (recent reports) | Front-loaded; purane schedules 33/33/22/12 ya 25×4 bhi reported, aur new grads ke liye alag ho sakta hai |
| Meta | 25% per year, quarterly, no 1-year cliff | Even |
| Microsoft | 25% per year (pehla 25% aksar 1 saal baad, phir quarterly; reports conflicting) | Even |

**Tumhara offer letter / grant agreement hi asli authority hai.** Schedule badal sakte hain, level ke hisaab se alag ho sakte hain, aur ye sirf reported patterns hain. Isliye do practical rules:

1. **Year-by-year compare karo, 4-year total se nahi.** 5/15/40/40 aur 25×4 ka 4-year total same hai, par pehle saal mein bahut farak hai, aur bahut log 4 saal pure nahi rukte.
2. **Refreshers ka guess mat lagao.** Saal 3–4 mein naye grants ("refreshers") milte hain ya nahi, ye performance aur company pe hai. Offer compare karte waqt unhe zero maano.

Aur yaad rakho: RSU grant aksar **rupees ya dollars ki value** mein likha jaata hai jo grant ke time ke stock price se shares mein convert hota hai. Stock price gira toh vest hone wale shares ki value giregi; US-listed stock ho toh USD-INR rate bhi asar daalta hai.

### ESOP vs RSU

| | RSU | ESOP |
|---|---|---|
| Kya milta hai | Shares (vest hone pe) | **Option**: shares ko fixed **strike price** pe khareedne ka haq |
| Paisa lagta hai? | Nahi (tax ke alawa) | Haan: exercise karte waqt strike price × options (plus tax) |
| Liquidity | Listed company: vest hote hi bech sakte ho (trading window ke andar) | Private company: tab tak bech nahi sakte jab tak IPO, acquisition ya company ka buyback na ho |
| Value | Stock price × shares | (Share ki value − strike price) × options; share ki value private company mein sirf "last round" ka estimate |
| Downside | Stock gira toh value kam, zero nahi | Company fail hui ya exit nahi hua toh zero |
| Chhodne pe | Unvested gaye, vested tumhare | Unvested gaye; vested ko ek **exercise window** mein exercise karna padta hai (plan mein dekho; kuch companies chhota window deti hain, kuch saalon ka) |
| Tax (India, broadly) | Vest pe perquisite | Exercise pe perquisite (value − strike), bechne pe capital gains; details CA se |

Seekh: ESOPs ko "lottery ticket with a nice story" ki tarah treat karo. Offer compare karte waqt unhe alag line mein rakho, aur cash se compare karte waqt unki value **zero se paper value** ki range mein socho. ESOP offer pe ye sawaal zaroor poochho: kitne options, strike price, last round ki valuation per share, vesting aur cliff, exit window chhodne ke baad, aur company ne pehle kabhi buyback kiya hai kya.

### PF, gratuity aur naye labour codes

**Classic setup**: Indian companies salary structure mein basic ko kam (CTC ka 30–40%) aur allowances ko zyada rakhti thi, kyunki PF aur gratuity basic pe calculate hote hain. Isse employer ka cost kam aur employee ka take-home zyada dikhta tha.

**Kya badla (21 Nov 2025 se, final Central Rules 8 May 2026 ko notify hue)**: chaar labour codes (Code on Wages 2019, Industrial Relations Code 2020, Code on Social Security 2020, OSH & Working Conditions Code 2020) 21 November 2025 se lagu hain, aur 29 purane laws ko consolidate karte hain. Is chapter ke liye kaam ki baatein:

- **"Wages" ki ek uniform definition aur "50% rule"**: ye "basic 50% hona hi chahiye" wala rule nahi hai, balki exclusions pe **cap** hai. Jo components "wages" se bahar rakhe jaate hain (jaise HRA, conveyance, bonus, overtime, commissions), agar woh total remuneration ke 50% se zyada hain, toh **zyada wala hissa wapas "wages" mein jud jaata hai**. Practice mein companies structure badal rahi hain taaki basic + DA (+ retaining allowance) kam se kam ~50% ho.
- **Asar**: PF (jahan PF actual wages pe katta hai), gratuity, leave encashment aur bonus ka base badh sakta hai; retirement benefits badhenge, aur **take-home thoda gir sakta hai**. Exact PF asar tumhare structure pe depend karta hai (jaise company PF statutory wage ceiling pe deti hai ya actual wages pe); is interplay pe abhi clear rules confirm nahi hain.
- **Fixed-term employees** ko ab **1 saal** continuous service ke baad gratuity (pro rata) milti hai; permanent employees ke liye 5 saal wala rule same hai.
- **Exit pe wages 2 working days ke andar**: resignation ya termination pe "wages" do working days mein dene honge (gratuity ka apna alag clock hai, aur leave encashment pe interpretation pe bahas hai). Kuch sources ise 1 April 2026 se bataate hain; zyada tar 21 Nov 2025 se.
- **Appointment letter mandatory** hai sabhi workers ke liye.
- **IT/ITES** mein salary har mahine ki **7 tareekh tak** deni hai (legal commentary ke hisaab se agle mahine ki 7 tareekh tak).
- State rules alag se aate hain aur kuch states mein peeche ho sakte hain.

Ek simple example (monthly, illustrative): total remuneration ₹2,00,000. Basic ₹70,000 (35%), aur woh components jo wages definition se bahar hain (HRA aur aise allowances) ₹1,30,000 (65%).

| Step | Calculation | Amount |
|---|---|---|
| 50% of total remuneration | ₹2,00,000 × 50% | ₹1,00,000 |
| Exclusions jo 50% se upar hain | ₹1,30,000 − ₹1,00,000 | ₹30,000 |
| "Wages" for benefits | ₹70,000 + ₹30,000 | **₹1,00,000** |

Matlab gratuity jaise benefits ab ₹70,000 ki jagah ₹1,00,000 ke base pe banenge (43% zyada base). Offer compare karte waqt HR se seedha poochho: **"Could you share the salary breakup as per the new labour codes, and the expected monthly take-home?"**

::: note
Labour codes ka implementation abhi naya hai: state rules, PF ka exact interplay aur kuch timelines pe sources mein chhote conflicts hain. Is section ko ek "kya poochhna hai" guide maano, final jawab nahi. Apne offer ka breakup HR/payroll se likh ke lo, aur zaroorat ho toh CA ya labour-law expert se confirm karo.
:::

## Worked example: do offers compare karna

Kabir ke paas do fictional offers hain, dono SDE-2 level, Bengaluru. Saare numbers ₹ lakh mein, **pre-tax**, aur illustrative hain.

**Company A** (listed company, RSUs, back-loaded vesting jaisa reported patterns mein dikhta hai):

- Base: ₹36 L per year (recruiter ne bola ye level ke band ka top hai)
- Joining bonus: ₹8 L year 1, ₹6 L year 2 (har ek pro-rata clawback ke saath)
- RSUs: ₹40 L grant value, vesting 5% / 15% / 40% / 40% (offer letter ke mutabik)
- Koi variable bonus nahi

**Company B** (late-stage private company, ESOPs):

- Base: ₹42 L per year
- Variable: target 10% of base = ₹4.2 L (rating pe depend)
- Joining bonus: ₹3 L year 1 (full clawback agar 12 mahine se pehle chhoda)
- ESOPs: 8,000 options, strike ₹100, last funding round pe share ki value ₹600; paper value = (₹600 − ₹100) × 8,000 = ₹40 L, 4 saal mein vest (1-year cliff pe 25%, phir quarterly)

### Headline CTC (jo recruiter bolega)

- A: base 36 + year-1 joining 8 + RSU per year (40 / 4 = 10) = **₹54 L**
- B: base 42 + variable 4.2 + joining 3 + ESOP per year (40 / 4 = 10) = **₹59.2 L**

Headline se B ₹5.2 L aage lagta hai. Ab saal-dar-saal todte hain.

### Company A, year by year

| Year | Base | Joining bonus | RSU vest | Total |
|---|---|---|---|---|
| 1 | 36 | 8 | 2 (5% of 40) | **46** |
| 2 | 36 | 6 | 6 (15% of 40) | **48** |
| 3 | 36 | 0 | 16 (40% of 40) | **52** |
| 4 | 36 | 0 | 16 (40% of 40) | **52** |
| 4-year total | 144 | 14 | 40 | **198** |

Year-1 **cash** (base + joining) = 36 + 8 = **₹44 L**. 4-year average = 198 / 4 = **₹49.5 L**.

### Company B, year by year (variable at 100% payout)

| Year | Base | Variable | Joining bonus | Cash total | ESOP paper value vested | Total incl. ESOP paper |
|---|---|---|---|---|---|---|
| 1 | 42 | 4.2 | 3 | **49.2** | 10 | 59.2 |
| 2 | 42 | 4.2 | 0 | **46.2** | 10 | 56.2 |
| 3 | 42 | 4.2 | 0 | **46.2** | 10 | 56.2 |
| 4 | 42 | 4.2 | 0 | **46.2** | 10 | 56.2 |
| 4-year total | 168 | 16.8 | 3 | **187.8** | 40 | 227.8 |

4-year cash average = 187.8 / 4 = **₹46.95 L**; ESOP paper value ke saath = 227.8 / 4 = **₹56.95 L**.

### Side by side

| Metric | Company A | Company B | Kaun aage |
|---|---|---|---|
| Headline CTC | 54 | 59.2 | B (+5.2) |
| Year-1 cash | 44 | 49.2 | B (+5.2) |
| Year-1 total (A: RSU vest included; B: cash only, ESOP illiquid) | 46 | 49.2 | B (+3.2) |
| 4-year total, liquid only (A's RSUs liquid; B's ESOP = 0) | 198 | 187.8 | A (+10.2) |
| 4-year total, B's ESOP at full paper value | 198 | 227.8 | B (+29.8) |
| 4-year total, A's stock falls 20% | 190 | 187.8 | A (+2.2) |

Kuch observations:

- **Break-even**: B ko A ke barabar (liquid comparison mein) aane ke liye ESOPs ki realised value ₹198 L − ₹187.8 L = **₹10.2 L** honi chahiye, yaani ₹40 L paper value ka ~26%. Kabir ko khud se poochhna hai: "Kya mujhe lagta hai ki 4 saal mein B ka liquidity event hoga aur share value kam se kam itni tikegi?"
- **Stock risk**: agar A ka stock 20% gire, toh RSU value 40 → 32 aur A ka 4-year total 198 → 190. Phir bhi liquid comparison mein A aage hai (B ka 187.8), par sirf ₹2.2 L se.
- **Variable risk**: B ka variable sirf 80% pay hua toh har saal ₹0.84 L kam, 4-year cash ₹184.44 L.
- **ESOP ka cash**: B ke saare options exercise karne ke liye 8,000 × ₹100 = **₹8 L** strike price dena padega, plus exercise pe perquisite tax (value − strike pe). Paper value ka matlab "mere bank mein" nahi.
- **Bahut log 4 saal nahi rukte.** Agar Kabir 2 saal mein switch karne ka soch raha hai: A ka 2-year total 46 + 48 = 94, B ka cash 49.2 + 46.2 = 95.4 (aur 2 saal ke vested options jinhe exercise karna ho toh ₹4 L strike). 2 saal ke horizon pe dono almost barabar.
- **Base ka compounding**: B ka base ₹6 L zyada hai, aur agla hike (aur next switch ka negotiation) aksar base pe hota hai. Ye table mein nahi dikhta, par lambe time mein farak daalta hai.

Paisa sirf ek axis hai. Team, kaam ka scope, level (L4 vs L5 ka promotion path), manager, stability, aur commute bhi utne hi bade factors hain. Ek simple rule: pehle decide karo ki kaunsa **kaam** chahiye, phir paise ka farak dekho; agar farak 10–15% se kam hai, toh kaam aur growth ko jeetne do.

::: warn
Ye saari arithmetic pre-tax hai aur illustrative numbers pe hai. Asli offer mein: RSU grant ka conversion price aur date, ESOP ka exact strike aur valuation, clawback terms, aur salary breakup (new labour codes ke baad) offer letter / grant agreement se lo. Tax treatment (RSU vest, ESOP exercise aur sale) ke liye CA se baat karo.
:::

## Negotiation

### Kab negotiate karein

- **Offer aane ke baad, sign karne se pehle.** Yahi sabse strong moment hai: company ne tumhe chun liya hai aur ab tak bahut time invest kar chuki hai.
- **Interview ke beech mein nahi.** Recruiter screen pe "expected CTC" aata hai, uska jawab neeche hai; par actual bargaining offer ke baad.
- **Sign karne ke baad nahi.** Sign karke "actually mujhe aur chahiye" bolna trust todta hai.

### Principles

1. **Pehle range aur structure samjho.** "Could you walk me through the band for this level and how the components are split?" Kai companies band bata deti hain.
2. **Data se anchor karo.** Levels.fyi, peers, aur tumhare competing offers. "I feel I deserve more" se "Based on my competing offer and market data for this level..." kahin strong hai.
3. **Competing offers sirf sach.** Kai companies offer letter ka proof maangti hain. Jhooth pakda gaya toh offer bhi ja sakta hai.
4. **Ek baar, clearly, poore package ke liye maango.** Har din ek naya demand ("aur joining bonus", phir "aur RSU", phir "aur leave") recruiter ko thakata hai. Ek email mein poora ask.
5. **Jo nahi hilta, uske bajaye kya hil sakta hai.** Base band ke top pe hai? Toh joining bonus, RSU, ya level maango.
6. **Polite aur positive raho.** Recruiter tumhara opponent nahi; woh tumhare liye hiring manager aur comp team se ladne wala insaan hai, agar tum use reason do.
7. **Ultimatum sirf tab jab follow karne ko ready ho.** "Match karo warna main nahi aaunga" bolke phir bhi join karna, ya bluff pakda jaana, dono kharab.

### Kya negotiable hai

| Item | Kitna flexible (general experience) | Kaise maango |
|---|---|---|
| Base | Band ke andar | Competing offer ya market data |
| Joining bonus | Aksar sabse flexible | "To cover my notice buyout / unvested equity / clawback" |
| RSUs / ESOPs | Kai companies mein flexible | Competing offer ka equity component dikhao |
| Level | Kam, par possible | Scope ke evidence ke saath (neeche section) |
| Joining date | Aksar flexible | Notice period aur early release plan |
| Relocation, remote days, start team | Kabhi kabhi | Specific ask |
| Variable % | Aam taur pe fixed (policy) | Zyada mat dhakelo |

### "Current CTC aur expected CTC" (India)

India mein recruiter pehli call pe hi poochhta hai. Galat jawab do tarah ke hote hain: number chhupana jabki baad mein payslips se BGV hoga, ya current pe "30% hike" maang ke khud ko current salary se baandh lena.

**Current CTC**: sach bolo, aur breakup ke saath. BGV mein payslips/Form 16 maange ja sakte hain, toh yahan jhooth sabse aasaani se pakda jaata hai.

**Expected CTC**: current pe percentage mat bolo; **role aur market** pe anchor karo, aur range do jiska neeche wala number bhi tumhe khush kare.

```text
BAD
Recruiter: What's your expected CTC?
Candidate: Whatever is the company standard. Maybe a 30% hike on my current?
```

Problem: "company standard" bolke tumne negotiation chhod diya, aur "30% on current" ne tumhe purani salary se baandh diya, chahe role ka band kitna bhi upar ho.

```text
BETTER
Recruiter: What's your current and expected CTC?
Kabir: My current fixed is 26 lakh with a 10% variable. For this role, given the scope
and what I'm seeing in the market for SDE-2 backend roles, I'm looking at a fixed of
around 40 to 45 lakh, and I'm open on how the total is split between fixed, joining
bonus and stock. Could you share the band for this level?
```

Sach bataya, range market pe anchor ki, flexibility dikhayi, aur band poochh ke information wapas li.

### Script 1: offer milne pe (turant haan mat bolo)

```text
Thank you, I'm really excited about this team and the role. Could you send the full
breakup in writing, including the vesting schedule and the joining-bonus terms? I'd
like to review it properly and get back to you by Thursday.
```

Turant accept ya turant reject mat karo. 2–3 din lena normal hai.

### Script 2: counter email (competing offer ke saath)

Context: Company B ne pehle base ₹38 L aur zero joining bonus offer kiya tha. Kabir ke paas Company A ka **original** offer hai (base ₹36 L, joining ₹6 L + ₹6 L, RSU ₹32 L: year-1 total ₹43.6 L, 4-year ₹188 L; A ke saath negotiation abhi baaki hai, Script 3 dekho) aur use 45 din ka buyout (~₹3.25 L) dena hoga.

```text
Subject: SDE-2 Backend offer – follow-up

Hi Meera,

Thank you again for the offer. I'm genuinely excited about the payments platform and
the team, and Company B is my first choice.

I do have a competing offer at the same level with a first-year total of about 43.6 lakh
and a four-year total of about 1.88 crore, which I'm happy to share. I'll also need to
pay a notice-period buyout of about 3.25 lakh to join by your preferred date.

If we can get the fixed to 44 lakh and add a joining bonus to cover the buyout, I'd be
ready to sign this week.

Best,
Kabir
```

Kyun achha: pehle enthusiasm (aur sach mein first choice hai toh hi bolo), competing offer ke **sachche** numbers aur proof dene ki willingness, ek concrete ask, aur "ready to sign this week" jo recruiter ko comp team se baat karne ka reason deta hai. Result (illustrative): B ne base ₹42 L aur ₹3 L joining bonus diya; wahi numbers upar ke comparison mein hain.

### Script 3: base nahi hil raha (band ke top pe)

Company A ke recruiter ne bola base ₹36 L band ka top hai. Kabir ne doosre lever maange:

```text
I understand the base is at the top of the band. Could we look at the RSU grant and
the first-year joining bonus instead? My competing offer is ahead mainly in the first
year, and a higher joining bonus would close most of that gap.
```

Result (illustrative): A ne RSU grant ₹32 L se ₹40 L aur year-1 joining bonus ₹6 L se ₹8 L kiya.

### Bad negotiation → better

```text
BAD
I have three other offers, all above 60 lakh. Match 60 or I'm not joining.
```

Problems: "three offers" agar sach nahi hai toh proof maangte hi khel khatam; "above 60" vague hai; ultimatum ke baad agar company ne mana kiya aur tumne phir bhi join karna chaha toh tumhari baat ka wazan khatam. Aur recruiter ko comp team ke paas le jaane ke liye koi data nahi diya.

```text
BETTER
I'd love to make this work. I have one competing offer with a first-year total of
46 lakh, and I can share the letter. Is there flexibility on the fixed or the joining
bonus to bring the first year closer to that?
```

::: interview
**"Do you have any other offers?"** Sach bolo, bina dramatize kiye. Offer hai: "Yes, I have one offer at the same level and I'm in the final stage with another company. This team is my first choice, so I'd like to see if we can make the numbers work." Koi offer nahi: "I'm in the final stages with a couple of companies. I'm focused on finding the right team, and I expect to decide in the next two to three weeks." Kabhi bhi ek aisa offer mat banao jo exist nahi karta: proof maange jaane pe tumhara current offer bhi khatre mein aa sakta hai.
:::

## Down-levelling: L4 vs L5

Kabhi loop ke baad company bolti hai: "We'd like to offer you the role, but at L3 / SDE-1 instead of SDE-2." Ya Kabir L5 (senior) ke liye interview deta hai aur L4 offer aata hai. Ye common hai, aur iska matlab "fail" nahi.

### Level kaise decide hota hai (general pattern)

| Signal | L4 / SDE-2 | L5 / Senior |
|---|---|---|
| Scope | Feature / service owner, team ke andar | Kai services ya team-level direction, team ke bahar influence |
| Ambiguity | Clear problem, tum solution design karte ho | Vague problem, tum problem define karte ho |
| System design | Achha design, guidance ke saath trade-offs | Interviewer ko drive karte ho, deep dives khud chunte ho |
| Influence | Apni team | Doosri teams (S8 jaisa), RFCs, standards |
| Mentoring | Kuch logon ko help | Team ke level ko upar uthana, hiring |

Down-level aksar system design ya behavioral rounds se aata hai jahan scope "team ke andar" dikha. Isliye [beh-05](#/topic/beh-05) ka deep dive aur story bank ke influence stories (S2, S8) seniority dikhane mein itne zaroori hain.

### Kaise respond karein

1. **Turant reaction mat do.** "Thank you, can I take a day to think about it?"
2. **Feedback poochho.** "Could you share which signals led to this level? It would help me understand the gap."
3. **Re-level ka raasta poochho.** "What would a promotion to SDE-2 look like here, and what's the typical timeline?" Kuch companies kabhi ek extra round de deti hain level ke liye; ye maangna theek hai, guarantee nahi.
4. **Paisa level ke band ke top pe le jao.** Down-level accept kar rahe ho toh compensation lower band ke top pe hona chahiye.
5. **Decide karo**: brand, kaam aur learning ke liye ek level neeche jaana kabhi kabhi sahi hai (khaaskar agar comp current se upar hai aur promotion path clear hai). Par title aur level agli switch mein bhi anchor bante hain, toh soch ke.

```text
Thank you for the offer. I was hoping for SDE-2, given that I currently own the order
events platform end to end and led a cross-team contract-testing rollout. Could you
share which signals pointed to SDE-1? If there's an option for an additional round to
assess SDE-2, I'd welcome it. If the level stays, I'd like to understand the promotion
path and see if the compensation can be at the top of the SDE-1 band.
```

## Counter-offer: current company rokne ki koshish kare

Resign kiya aur manager bola: "Ruk jao, hum 20% raise dete hain." Is pe koi reliable recent data nahi hai ki counter-offer lene walon ka kya hota hai, toh general practice pe socho:

- **Pehle khud se poochho: main jaa kyun raha tha?** Agar wajah sirf paisa thi, toh counter-offer sach mein solve kar sakta hai. Agar wajah kaam, growth, manager, ya tech thi, toh paisa use nahi badlega, aur kuch mahine mein wahi feeling wapas aayegi.
- **Trust ka sawaal**: kai jagah resign karne wale ko "flight risk" maana jaata hai. Ye har jagah sach nahi, par socho.
- **Resignation ko negotiation tool ki tarah mat use karo** jab tak tum sach mein jaane ko ready na ho. Agar company ne "theek hai, jao" bol diya toh?
- Counter-offer accept kiya toh **naye employer ko turant, politely bata do**. Unka hiring process aur doosre candidates tumhare wait mein the.

```text
Thank you, I really appreciate it, and it means a lot that the team wants me to stay.
I've thought about it carefully, and my decision is driven by the kind of work I want
to do next rather than compensation, so I'll be going ahead with the move. I'll make
sure the handover is thorough.
```

## Background verification (BGV)

Offer ke baad (aksar joining se pehle, kabhi baad mein) company ek third-party agency se BGV karwati hai. General practice mein ye check hota hai:

- **Employment history**: har company ke dates, designation, aur kai baar last CTC (payslips, relieving/experience letter, kabhi HR se seedha). PF/UAN history se bhi employment dates aksar match ki jaati hain.
- **Education**: degree aur saal, college/university se.
- **Identity aur address**, kabhi criminal record check.
- **References**: kabhi ex-managers ya HR se.

Kya galat hota hai: dates mein 2–3 mahine ka "adjust", designation badha dena, CTC badha ke batana, ek chhoti job chhupa dena, ya degree ka saal galat. Inme se kuch bhi pakda gaya toh **offer withdraw ho sakta hai, joining ke baad bhi**. Aur agar tum tab tak resign kar chuke ho, toh dono naukriyan gayi.

Practical rules:

- Resume, LinkedIn, application form aur documents mein dates aur titles **ek jaise** hon.
- Gap hai toh sach bolo ("Jan–Apr 2024: career break for family reasons / upskilling"). Gap se zyada nuksaan gap chhupane ka hai.
- CTC ka breakup payslips se match kare: "26 fixed + 2.6 variable" bolo, "30 L" round karke mat bolo.
- Relieving letter, experience letter, payslips aur Form 16 sambhal ke rakho, har job ke.

## Offer letter checklist (sign karne se pehle)

Sign karne se pehle offer letter (aur saath ke documents) mein ye sab check karo:

| Item | Kya dekhna hai |
|---|---|
| Designation aur level | Jo baat hui thi wahi likha hai (SDE-2 / L4), sirf "Software Engineer" nahi |
| Location, remote/hybrid | City, office, kitne din office |
| Base / fixed | Annual number, aur monthly breakup (new labour codes ke baad wala) |
| Variable | Target %, kis pe depend, kab pay hota hai, pro-rata pehle saal |
| Joining bonus | Amount, kab milega (first salary ke saath ya 30 din baad), clawback terms (full/pro-rata, kitne mahine) |
| RSU / ESOP | Number ya value, conversion price aur date, vesting schedule, cliff, ESOP strike price aur exit window |
| Relocation | Amount, reimbursement ya lump sum, clawback |
| Joining date | Jo agree hua woh, aur shift hone pe kya process |
| Notice period (naye job ka) | Probation mein aur uske baad |
| Probation | Kitne mahine, kya badalta hai |
| Benefits | Insurance (spouse, kids, parents), leave policy |
| Restrictive clauses | Non-compete, non-solicit, IP assignment, moonlighting policy: samjho, kuch galat lage toh poochho |
| Conditions | BGV, documents, kis condition pe offer withdraw ho sakta hai |
| Offer expiry | Kab tak sign karna hai |
| Appointment letter | Labour codes ke baad mandatory hai; joining pe milna chahiye |

Kuch bhi verbal promise hua tha ("6 mahine mein level review", "remote allowed") toh use **email pe likhwa lo**. Verbal promise recruiter badalte hi gayab ho jaata hai.

::: tip
"Exploding offer" (bahut chhoti deadline, jaise 48 ghante) pe panic mat karo. Extension maangna normal hai: "I'm very keen on this offer. I'm expecting to close another process by next Friday and want to make a fully committed decision. Would it be possible to extend the deadline to then?" Zyada tar companies kuch din de deti hain. Agar bilkul nahi dete, toh woh bhi ek signal hai.
:::

## Quick recap

- Resume scan hota hai: level, stack, impact, red flags. **1 page** (4–5 saal), experience upar, education neeche; photo, DOB, marital status, declaration nahi.
- Bullet formula: **action verb + kya + kaise + measurable result**. Verb tumhare asli role se match kare; numbers ka source pata ho; fabricate kabhi nahi.
- Har bullet ek interview question hai: sirf woh likho jiska 10 minute ka follow-up de sako.
- ATS = store, parse, keyword search, knockout questions. Single column, standard headings, text-selectable PDF; tailoring haan, keyword stuffing nahi. Applications ki baadh (LinkedIn ~11,000/min) mein referral aur specific kaam alag dikhte hain.
- Referral = recruiter ki nazar, interview nahi. Message short, specific (job id + link + 3-line fit), aur "no" bolna aasaan rakho; ek follow-up, phir thank you.
- Slow processes pehle, fast baad mein, taaki offers **2–3 hafte ki window** mein aayein. Pipeline sheet rakho.
- Notice period contractual (60–90 din common); buyout = practice, employer ki marzi. **Signed offer (aur ideally BGV) ke bina resign nahi.** Back out karna hai toh jaldi aur politely.
- CTC ko guaranteed cash, variable aur equity mein todo. Joining bonus clawback padho. RSU vesting schedules sirf "commonly reported" hain (Amazon 5/15/40/40, Google 38/32/20/10, Meta/Microsoft 25%/yr); grant agreement hi authority.
- Offers ko **saal-dar-saal** compare karo: year-1 cash, year-1 total, 4-year total, stock aur ESOP scenarios ke saath. ESOPs = zero se paper value ki range, aur exercise pe cash lagta hai.
- Labour codes (21 Nov 2025, rules 8 May 2026): exclusions 50% se upar = wages mein add, PF/gratuity base badh sakta hai, take-home gir sakta hai; fixed-term ko 1 saal pe gratuity; exit pe wages 2 working days mein. HR se post-code breakup maango.
- Negotiate offer ke baad, sign se pehle: range poochho, data aur **sachche** competing offers se anchor karo, ek email mein poora ask, base atke toh joining bonus/RSU/level.
- Down-level pe feedback aur re-level ka raasta poochho; counter-offer pe pehle "main kyun jaa raha tha" socho; BGV ke liye dates, titles, CTC sab sach aur consistent.

::: note
Is chapter ke saare numbers (salaries, offers, buyout, joining bonus, ESOP values) illustrative hain aur fictional companies ke hain. Ye financial, legal ya tax advice nahi hai. Apne offer letter, grant agreement aur employment contract ko hi authority maano, aur tax ya labour-law ke sawaalon ke liye CA ya qualified professional se baat karo.
:::

::: card
@q SDE-2 resume kitna lamba ho aur kis order mein?
@a 4–5 saal ke experience pe 1 page (2 max agar sach mein bharne layak kaam ho). Order: header → optional 2-line summary → experience (reverse chronological, resume ka 70–80%) → grouped skills → projects (sirf agar kuch naya dikhate hain) → education sabse neeche. Fresher education se shuru karta hai; experienced candidate experience se.
:::

::: card
@q Indian resumes mein kaunsi cheezein hata deni chahiye?
@a Photo, date of birth/age, marital status, father's name, religion, gender, poora ghar ka address, "Declaration: I hereby declare..." aur "Curriculum Vitae" heading. PAN, Aadhaar, passport number kabhi nahi (privacy risk). 10th/12th ke marks bhi experienced candidate ke liye hata do. Naam, city, email, phone, LinkedIn kaafi hain.
:::

::: card
@q Ek achha experience bullet kaise likhte hain?
@a Formula: action verb + kya kiya + kaise (tech/approach) + measurable result. Example: "Cut flaky CI builds from ~12% to <1% and median CI time from 19 to 11 min by fixing 3 root causes with Testcontainers, polling assertions and an injected Clock." Verb asli role se match kare (team mein the toh "Led" nahi), number ka source pata ho, aur har bullet pe 10 minute ka follow-up de sako.
:::

::: card
@q "Mere paas numbers nahi hain" toh resume ke liye numbers kahan se laaun?
@a Dashboards (p95/p99, error rate, throughput, cost), postmortems (kitna time, kitne users), CI (build time, flaky rate), support tickets (volume kitna gira), team metrics (review time, onboarding time), adoption (kitni teams ne apnaya). Exact nahi pata toh honest "~" approximation, par source pata ho. Har bullet mein number zaroori nahi; scope wale bullets bhi chalte hain.
:::

::: card
@q ATS asal mein kya karta hai?
@a Applications store aur track karta hai, resume ko fields mein parse karta hai (naam, companies, dates, skills), recruiters ko keyword search/filter deta hai, aur knockout questions (notice period, location, work authorization) pe reject kar sakta hai. "75% auto-reject" jaise numbers bina source ke hain; asli risk hai galat parsing aur keyword search mein na dikhna. Isliye single column, standard headings, text-selectable PDF.
:::

::: card
@q JD ke hisaab se resume tailor karna aur keyword stuffing mein farak?
@a Tailoring: JD ke must-haves dekho, matching bullets upar laao, aur jo kaam sach mein kiya uske liye JD ke words use karo ("Kafka events" → "event-driven" bhi likh do). Stuffing: jo skill use nahi kiya woh add karna, white font mein keywords chhupana, ya skills list mein sau tools. Stuffing parser bhi pakad leta hai aur recruiter bhi, aur interview mein follow-up pe gir jaata hai.
:::

::: card
@q Referral se kya milta hai, aur kya nahi?
@a Referral resume ko recruiter ki nazar tak pahunchata hai (alag queue), interview guarantee nahi karta; uske baad resume aur fit decide karte hain. Isliye specific job id ke saath refer karwao, resume strong rakho. "Kisi bhi role ke liye" referral aksar galat role pe chala jaata hai. Referrer ka form aasaan karo: job link + resume + 3-line fit.
:::

::: card
@q Cold LinkedIn referral message mein kya hona chahiye?
@a Short (phone ki ek screen), specific aur pressure-free. Pehli line: kaun ho (experience, stack). Phir role aur job id/link. Ek sachcha personal connection (unki post, same stack). 3-line fit jo woh form mein paste kar sakein. Aur "Completely understand if not". Ek hafte baad ek hi follow-up, aur result jo bhi ho thank you.
:::

::: card
@q Applications ko batch kyun karna chahiye?
@a Negotiation ki sabse badi taakat competing offer hai, aur woh tabhi kaam karta hai jab offers 2–3 hafte ki window mein aayein. Isliye slow processes (badi companies, candidates 4–8 hafte batate hain) pehle start karo, fast wale (startups, 1–2 hafte) baad mein. Prep pehle, apply baad mein, aur recruiters ko apni timeline sach batao taaki woh process tez ya slow kar sakein.
:::

::: card
@q India mein notice period aur buyout kaise kaam karte hain?
@a Private sector mein notice contractual hai, koi central law fix nahi karta; 60–90 din common. Buyout common practice hai: (monthly salary / 30) × unserved days, par gross pe ya basic pe aur allow hoga ya nahi, ye contract aur employer ki marzi. Example: ₹26 L fixed, 45 din unserved → ₹7,222 × 45 ≈ ₹3.25 L. Early release handover ke baad maango; buyout amount naye employer se joining bonus mein maang sakte ho.
:::

::: card
@q Resign kab karna chahiye?
@a Signed offer haath mein aane ke baad, aur ideal case mein BGV clear hone ke baad. Offers revoke hote hain (May 2026 mein Oracle ne IITs/NITs ke kuch campus offers revoke kiye), toh sab email pe rakho. Pehle manager se 1:1, phir formal email jisme last working day, handover plan aur early release ka request. Exit pe relieving letter, experience letter, payslips aur Form 16 lo.
:::

::: card
@q CTC ke components ko compare ke liye kaise todna chahiye?
@a Teen buckets: guaranteed cash (base, joining bonus with clawback), variable (performance bonus: target %, payout guaranteed nahi) aur equity (RSU: listed shares, value stock price pe; ESOP: options, liquidity event pe hi kuch). Employer PF aur gratuity CTC mein dikhte hain par take-home mein nahi. Phir saal-dar-saal compare: year-1 cash, year-1 total, 4-year total.
:::

::: card
@q Joining bonus clawback kya hota hai? Example do.
@a Agar fixed time (aksar 12–24 mahine) se pehle chhoda toh joining bonus wapas dena padta hai: full ya pro-rata. Pro-rata example: ₹8 L bonus, 12 mahine ka clawback, "1/12 per full month" kam hota hai; 7 mahine baad chhoda toh ₹8 L × 5/12 = ₹3,33,333 wapas. Signed offer mein likha ho toh aam taur pe enforceable; exact terms (gross/net, kitne mahine) offer letter mein padho.
:::

::: card
@q Big tech ke RSU vesting schedules kya hain?
@a Koi company officially publish nahi karti; Levels.fyi/Blind pe commonly reported: Amazon 5/15/40/40 (back-loaded, sign-on cash se year 1–2 ka gap), Google 38/32/20/10 monthly no cliff (recent; purane 33/33/22/12 ya 25×4), Meta 25%/yr quarterly no cliff, Microsoft 25%/yr. Offer letter / grant agreement hi authority hai. Isliye year-by-year compare karo, 4-year total se nahi, aur refreshers ko zero maano.
:::

::: card
@q ESOP aur RSU mein kya farak hai?
@a RSU = shares jo vest hone pe tumhare; listed company mein bech sakte ho; stock gire toh value kam, zero nahi; vest pe perquisite tax. ESOP = fixed strike price pe shares khareedne ka option; exercise pe strike × options ka cash aur perquisite tax; private company mein IPO/acquisition/buyback tak bech nahi sakte; fail hui toh zero. Chhodne pe vested ESOPs ko exit window mein exercise karna padta hai. ESOP ko zero se paper value ki range maano.
:::

::: card
@q New labour codes ka "50% rule" kya hai aur offer pe kya asar hai?
@a Codes 21 Nov 2025 se lagu, final Central Rules 8 May 2026. "Wages" ki uniform definition: jo components wages se bahar hain (HRA, conveyance, bonus, overtime, commissions), agar woh total remuneration ke 50% se zyada hain toh excess wages mein jud jaata hai. Ye exclusions pe cap hai, "basic 50% ho" ka literal rule nahi. Asar: PF (actual wages pe ho toh), gratuity, leave encashment ka base badh sakta hai, take-home thoda gir sakta hai. HR se post-code breakup maango.
:::

::: card
@q Expected CTC ka sawaal kaise handle karein?
@a Current CTC sach aur breakup ke saath bolo (BGV mein payslips check hote hain). Expected ko current ke % pe mat baandho; role aur market pe anchor karo aur range do jiska neeche wala number bhi theek lage: "For this role I'm looking at a fixed of around 40 to 45 lakh, and I'm open on the split." Phir band poochho. "Company standard" bolna negotiation chhod dena hai.
:::

::: card
@q Offer negotiate karne ke main rules kya hain?
@a Offer ke baad, sign se pehle. Pehle range aur structure poochho. Data aur sachche competing offers se anchor karo (proof dene ko ready raho). Ek email mein poora ask, enthusiasm ke saath. Base band ke top pe ho toh joining bonus, RSU, level ya joining date maango; buyout/clawback ko joining bonus ka reason banao. Ultimatum sirf tab jab follow karne ko ready ho; kabhi fake offer mat banao.
:::

::: card
@q Down-level offer (SDE-2 ki jagah SDE-1) aaye toh kya karein?
@a Turant react mat karo. Feedback poochho ki kaunse signals ne level decide kiya; extra round ka option poochho (guarantee nahi); promotion path aur timeline poochho; accept karna ho toh comp lower band ke top pe maango. Phir decide karo: kaam aur growth ke liye kabhi sahi hai, par title agli switch mein anchor banta hai. L5 signals: scope team ke bahar, ambiguity mein problem define karna, cross-team influence.
:::

::: card
@q Background verification mein kya check hota hai aur kya galti offer le doobti hai?
@a General practice: employment dates, designation, aur kai baar last CTC (payslips, relieving letter, PF/UAN history), education, identity/address, kabhi references. Dates "adjust" karna, designation ya CTC badhana, chhoti job ya gap chhupana pakda jaaye toh offer withdraw ho sakta hai, joining ke baad bhi. Resume, LinkedIn, forms aur documents sab consistent rakho; gap ho toh sach bolo.
:::

::: quiz
@q Kabir apne resume mein ye bullet likhta hai: "Led the migration of order side effects to Kafka, improving system reliability." Woh 3 engineers mein se main engineer tha aur loyalty outage mein checkout bacha tha. Is bullet ki sabse badi kami kya hai?
@options
- "Led" galat verb hai; use "Was part of the team that" likhna chahiye
- Kafka ka naam resume pe nahi likhna chahiye, ATS tools ke naam ignore karta hai
- Result vague hai: na scale, na team size, na koi measurable outcome jaise "checkout unaffected during a 40-minute loyalty outage"
- Bullet bahut chhota hai; har bullet kam se kam 4 lines ka hona chahiye
@answer 3
@explain "Improving system reliability" kuch prove nahi karta. Kabir sach mein main engineer tha, toh "Led a 3-engineer project" honest hai; "Was part of the team" apna kaam chhota karna hai. Kafka keyword search mein madad karta hai. Length ka koi rule nahi; kami missing scale aur outcome ki hai.
:::

::: quiz
@q Ek candidate ne apne resume ke neeche JD ke saare keywords white font mein chhupa diye taaki ATS mein match badhe. Sabse sahi assessment?
@options
- Smart trick hai, kyunki insaan ko dikhta nahi aur ATS score badhta hai
- Risky aur galat: parser hidden text bhi padhta hai aur recruiter ki screen pe dikh sakta hai; pakde gaye toh credibility khatam
- Theek hai agar keywords JD se exactly copy kiye hon
- Sirf PDF mein problem hai, Word file mein ye safe hai
@answer 2
@explain Parsed text recruiter ko plain text mein dikh sakta hai, aur hidden keywords spam jaisa lagta hai. Ye trick insaan ki nazar se bachne ka tareeka nahi, balki pakde jaane ka tareeka hai. Format (PDF/Word) se farak nahi padta. Sahi raasta: jo kaam sach mein kiya, uske bullets mein JD ke words use karo.
:::

::: quiz
@q Kabir ek stranger engineer ko LinkedIn pe referral ke liye message karna chahta hai. Kaunsa message sabse zyada kaam karega?
@options
- "Hi"
- "Hi, please refer me to your company for any suitable role. Resume attached."
- "Hi, I'm a backend engineer (4.5 yrs, Java/Kafka) applying for SDE-2 Backend (Job ID 12345, link below). I led a similar outbox + Kafka project. Would you be open to referring me? 3-line fit and resume attached. Completely understand if not."
- Ek lamba message jisme poori career history, sab projects aur salary expectations hon
@answer 3
@explain Option 3 short, specific (role + job id + link), ek relevant connection deta hai, referrer ka kaam aasaan karta hai (3-line fit) aur "no" bolna aasaan rakhta hai. Sirf "Hi" pe reply ka wait time barbaad karta hai; "any suitable role" referral ko galat role pe le jaata hai; lamba message padha hi nahi jaata, aur salary yahan irrelevant hai.
:::

::: quiz
@q Kabir ke paas 90 din ka notice hai. Company B ne verbal offer diya hai aur bola "written offer next week aayega, abhi resign kar do taaki jaldi join kar sako." Kabir ko kya karna chahiye?
@options
- Turant resign kare, kyunki verbal offer bhi commitment hai
- Signed written offer aane tak resign na kare, aur ideal case mein BGV clear hone tak; joining date ka plan (early release, buyout) B ke saath share kare
- Resign kare par manager ko na bataye ki kahan jaa raha hai
- Offer ka wait na kare, kisi aur company se offer aane tak kuch na bole B ko
@answer 2
@explain Offers revoke hote hain (May 2026 mein Oracle ne kuch campus offers revoke kiye), aur verbal offer ka koi record nahi. Signed offer (aur ideally BGV) ke baad hi resign karo, aur B ko joining plan batao taaki unki timeline bhi sambhle. Option 4 galat hai kyunki B se communication band karna process aur trust dono bigaadta hai.
:::

::: quiz
@q Company A: base ₹36 L, joining bonus ₹8 L (year 1) + ₹6 L (year 2), RSU ₹40 L vesting 5/15/40/40. Company B: base ₹42 L, variable ₹4.2 L, joining ₹3 L (year 1), ESOP paper value ₹40 L over 4 years. Kaunsa statement sahi hai (pre-tax, variable at 100%)?
@options
- B har tarah se aage hai kyunki uska headline CTC ₹59.2 L hai aur A ka ₹54 L
- A har tarah se aage hai kyunki RSU hamesha ESOP se better hai
- Year-1 cash mein B aage hai (₹49.2 L vs ₹44 L), par liquid 4-year total mein A aage hai (₹198 L vs ₹187.8 L); B tabhi aage jab ESOPs ki realised value ₹10.2 L se zyada ho
- Dono barabar hain kyunki dono ka equity ₹40 L hai
@answer 3
@explain A: 46 + 48 + 52 + 52 = 198; year-1 cash 36 + 8 = 44. B cash: 49.2 + 46.2 × 3 = 187.8. Farak 10.2, jo ESOPs ko realise karna hoga. Headline CTC year-by-year shape aur risk chhupata hai; "RSU hamesha better" bhi galat hai kyunki stock gir sakta hai aur cash component alag hai.
:::

::: quiz
@q Recruiter screen pe poochha gaya: "What's your expected CTC?" Kabir ka current fixed ₹26 L hai. Kaunsa jawab sabse achha hai?
@options
- "Whatever the company standard is."
- "A 30% hike on my current CTC."
- "My current fixed is 26 lakh with a 10% variable. For this role, based on the scope and market data, I'm looking at around 40 to 45 lakh fixed, and I'm open on the split. Could you share the band?"
- "I'd rather not share anything until I get an offer." (aur current CTC bhi chhupata hai)
@answer 3
@explain Option 3 current sach batata hai (BGV mein payslips match honge), expected ko role aur market pe anchor karta hai, flexibility dikhata hai aur band poochh ke information leta hai. "Company standard" negotiation chhod deta hai; "30% on current" purani salary se baandh deta hai; poori tarah mana karna kai Indian recruiters ke saath process hi rok deta hai.
:::

::: quiz
@q Company A ke recruiter ne bola: "Base ₹36 L is the top of the band for this level." Kabir ke competing offer ka year-1 zyada hai. Agla best move?
@options
- Base pe ada raho aur bolo "match karo warna nahi aaunga"
- Turant accept kar lo kyunki band ka top hai, kuch nahi ho sakta
- Doosre levers maango: RSU grant aur year-1 joining bonus, competing offer ke year-1 gap ko reason banake
- Bolo ki tumhare paas teen aur offers hain, chahe ek hi ho
@answer 3
@explain Band ke top pe base aksar sach mein nahi hilta, par joining bonus aur RSU aksar zyada flexible hote hain. Ultimatum tabhi jab follow karne ko ready ho, aur fake offers proof maangte hi pakde jaate hain. Turant accept karna negotiable cheezein table pe chhod dena hai.
:::

::: quiz
@q Kabir ka offer letter RSU ke baare mein bas "₹40 L RSU grant" bolta hai. Usne Blind pe padha ki is company ka vesting 25% per year hai. Sign karne se pehle sabse zaroori kya hai?
@options
- Kuch nahi; Blind pe jo likha hai wahi schedule hoga
- Grant agreement / written confirmation lo: vesting schedule, cliff, conversion price aur date, aur unvested ka kya hota hai chhodne pe
- Sirf total ₹40 L check karo, schedule se farak nahi padta
- Recruiter se phone pe confirm kar lo, likhit mein zaroori nahi
@answer 2
@explain Vesting schedules publicly official nahi hain; Blind/Levels.fyi sirf reported patterns hain aur level ya time ke saath badal sakte hain. Schedule se year-by-year pay bahut badalta hai (5/15/40/40 vs 25×4), aur conversion price tay karta hai kitne shares milenge. Verbal confirmation recruiter badalte hi gayab ho sakta hai: likhit mein lo.
:::

::: quiz
@q New labour codes ke baad ek offer ka monthly breakup: total ₹2,00,000, basic ₹70,000, aur wages definition se bahar wale components (HRA etc.) ₹1,30,000. Benefits ke liye "wages" kitne honge?
@options
- ₹70,000, kyunki sirf basic hi wages hai
- ₹1,00,000, kyunki ₹1,30,000 exclusions 50% (₹1,00,000) se ₹30,000 upar hain aur woh excess wages mein jud jaata hai
- ₹2,00,000, kyunki ab poori salary wages hai
- ₹1,30,000, kyunki allowances hi wages ban jaate hain
@answer 2
@explain 50% rule exclusions pe cap hai: exclusions ₹1,30,000 − cap ₹1,00,000 = ₹30,000 wapas jud ke wages = ₹70,000 + ₹30,000 = ₹1,00,000. Ye "poori salary wages" nahi hai, aur na hi sirf basic. Isse gratuity jaise benefits ka base badhta hai aur take-home thoda gir sakta hai; exact breakup HR se lo.
:::

::: quiz
@q Kabir ne Company B ka offer accept kar liya, phir uski current company ne 20% raise ka counter-offer diya. Kabir ne jaane ka faisla kiya tha kyunki usse large-scale distributed systems pe kaam karna tha jo Tealcart mein nahi hai. Sabse sensible approach?
@options
- Counter-offer accept karo, B ko kuch mat batao, woh khud samajh jaayenge
- Counter-offer ko B ke saath aur paisa nikalne ke liye use karo, chahe jaane ka irada ho ya na ho
- Socho ki jaane ki wajah paisa thi ya kaam; yahan wajah kaam hai jo raise se nahi badlega, toh politely counter decline karo aur B ke saath aage badho
- Dono offers ko joining date tak hold pe rakho, phir decide karo
@answer 3
@explain Counter-offer sirf paise ki problem solve karta hai; Kabir ki wajah kaam ka type hai, jo raise se nahi badlega. Agar woh counter le bhi le, toh B ko turant politely batana zaroori hai; ghost karna ya last din tak hold karna bridges jalata hai. Bina irade ke dono taraf se paisa kheenchna trust todta hai.
:::
