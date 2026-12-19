# Amazon Leadership Principles

Amazon ka loop behavioral ke hisaab se sabse "heavy" loop maana jaata hai. Doosri companies mein behavioral ek alag round hota hai; Amazon mein Leadership Principles (LPs) **har round** mein ghuse hote hain. Amazon ka apna SDE II prep page kehta hai ki conversation ka "significant portion" is baat pe hoga ki tumne pichhli jobs mein LPs kaise dikhaye, aur candidates aam taur pe report karte hain ki coding aur system design rounds mein bhi 1–2 LP questions aate hain. Upar se ek **Bar Raiser** hota hai: doosri team ka interviewer jo hiring bar ko neeche girne se rokta hai. Matlab DSA aur design strong hone ke baad bhi kamzor LP answers se offer haath se ja sakta hai. Is chapter mein: LPs kya hain aur kyun matter karte hain, SDE II ka process OA se debrief tak (kya official hai, kya sirf candidates report karte hain), interviewer LP answer ko kaise sunta hai, **saare 16 LPs ek-ek karke** (SDE-2 ke liye matlab, interviewer kya probe karta hai, typical questions, red flags, kaunsi story fit hoti hai), saat LPs ke **poore model answers** follow-ups ke saath, LPs ke beech ke tensions, ek coverage matrix, Amazon-specific traps (bad → improved rewrites), aur 2 hafte ka prep plan. STAR ka mechanics [beh-01](#/topic/beh-01) mein hai, poore story cards [beh-04](#/topic/beh-04) mein, project deep dive [beh-05](#/topic/beh-05) mein, Google/Meta/Atlassian ke rounds aur LP ↔ Googleyness mapping [beh-03](#/topic/beh-03) mein, aur Amazon offer (RSU vesting, sign-on bonus) [beh-06](#/topic/beh-06) mein. Yahan sirf Amazon ka chashma hai.

Saare examples **Kabir** ke hain (ek fictional backend engineer, 4.5 saal experience, Java 21 / Spring Boot / Kafka / PostgreSQL / AWS). Woh **Tealcart** (ek fictional mid-size Indian e-commerce marketplace, ~8 million monthly active users) mein Software Engineer II hai, 7 engineers ki team mein Orders & Payments integration own karta hai. Usse pehle 2 saal **Ledgerly** (ek fictional fintech SaaS, small businesses ke liye invoicing) mein tha. Uski das stories S1–S10 [beh-04](#/topic/beh-04) mein poore cards ki tarah likhi hain; yahan hum unhe LPs ke against map karenge aur kuch ko poore Amazon-style answer mein bolenge.

::: note
Tumhare answers **tumhari asli kahaniyon** se aane chahiye. Kabir ki stories sirf shape dikhane ke liye hain. Amazon ke interviewers ek hi story pe 4–5 follow-ups maarte hain ("exactly kya query thi?", "manager ne kya kaha?", "agar flag nahi hota toh?"); gadhi hui story teesre follow-up pe toot jaati hai, aur resume/reference ke saath mismatch background check mein pakda ja sakta hai. Kaam ki cheez ye hai: apni real kahani dhoondho aur use saaf shape do.
:::

## Leadership Principles: kya hain, kitne hain, kyun matter karte hain

### 16 principles, July 2021 se same

Amazon ke **16 Leadership Principles** hain. Pehle 14 the; **July 2021** mein do naye jode gaye: *Strive to be Earth's Best Employer* aur *Success and Scale Bring Broad Responsibility*. Uske baad (2022–2026) koi principle na juda, na rename hua. Official list aur poora text yahan hai: [aboutamazon.com: Leadership Principles](https://www.aboutamazon.com/about-us/leadership-principles). (Purane `amazon.jobs/en/principles` links ab redirect hote hain, isliye notes mein aboutamazon wala link rakho.)

Amazon khud kehta hai ki **saare LPs barabar hain** aur candidates ko inhi pe evaluate kiya jaata hai. Matlab koi "important wale 5" nahi hain jinke liye taiyari karo aur baaki chhod do.

| # | Official naam | Ek line mein (Hinglish) |
|---|---|---|
| 1 | Customer Obsession | Customer se shuru karo aur ulta kaam karo; uska trust kamao aur bachao |
| 2 | Ownership | Owner ki tarah socho: long term, poori company ke liye, "not my job" kabhi nahi |
| 3 | Invent and Simplify | Naye ideas lao aur cheezon ko simple karo; galat samjhe jaane ka risk lo |
| 4 | Are Right, A Lot | Judgement acchi ho; alag views dhoondho aur apni beliefs ko galat saabit karne ki koshish karo |
| 5 | Learn and Be Curious | Seekhna kabhi band nahi; nayi cheezein explore karo |
| 6 | Hire and Develop the Best | Har hire aur promotion se bar upar; logon ko coach aur develop karo |
| 7 | Insist on the Highest Standards | Bar lagataar upar; defects aage na jaayein; jo fix ho woh fixed rahe |
| 8 | Think Big | Bada aur bold direction socho aur logon tak pahunchao |
| 9 | Bias for Action | Speed matter karti hai; reversible decisions pe lambi study mat karo, calculated risk lo |
| 10 | Frugality | Kam mein zyada; constraints se jugaad aur invention aata hai |
| 11 | Earn Trust | Dhyaan se suno, seedha bolo, respect do; apni galti khud maano |
| 12 | Dive Deep | Har level pe kaam karo, details se jude raho; metrics aur anecdote alag hon toh shak karo |
| 13 | Have Backbone; Disagree and Commit | Respect se challenge karo, chahe uncomfortable ho; decision ho jaaye toh poora commit |
| 14 | Deliver Results | Key inputs pe focus, sahi quality aur time pe deliver; setbacks ke baad bhi |
| 15 | Strive to be Earth's Best Employer | Team ke liye safer, productive, fair, growing environment banao |
| 16 | Success and Scale Bring Broad Responsibility | Scale ke saath zimmedari: apne kaam ke secondary effects (log, community, planet) socho |

::: tip
Naam **exactly** yaad rakho, khaas kar "Are Right, A Lot" (comma ke saath), "Have Backbone; Disagree and Commit" (ek hi principle hai, do nahi) aur "Insist on the Highest Standards". Interview mein LP ka naam bolna zaroori nahi, par apne notes aur coverage matrix mein sahi naam se socho, taaki 16 mein se koi chhoote nahi.
:::

### Ye sirf interview ka theatre nahi hai

Ek common galatfehmi: "LPs bas interview ke liye ratne wali cheez hai." Asal mein Amazon in principles pe kaam karta hai: documents, design reviews, promotion discussions. **2025 mein** reports ke hisaab se (Fortune, July 2025) Amazon ne apna performance review process badla aur usme LP adherence ko ek formal input bana diya. Iska interview pe seedha asar: interviewer khud roz in principles pe judge hota hai, toh woh tumhari kahani mein unhi signals ko dhoondhta hai jo uski apni review mein count hote hain. Fake ya generic answer usse turant dikhta hai.

### Behavioral interview ka core idea

LP questions ka base simple hai: **past behaviour future behaviour ka sabse accha predictor hai**. Isliye sawaal "Tell me about a time when..." se shuru hota hai, "What would you do if..." se nahi. Interviewer tumhari opinion nahi, **evidence** collect kar raha hai: ek specific situation, tumne personally kya kiya, kyun kiya, aur kya hua (numbers ke saath). Har LP ek "lens" hai jisse woh evidence ko padhta hai.

## SDE II hiring process: OA se debrief tak

Pehle saaf kar lo ki kya **official** hai aur kya sirf **candidates report karte hain**. Amazon ka SDE II prep page (atoz.amazon pe) kuch cheezein seedhi bolta hai; baaki prep sites aur Blind/Glassdoor posts se aata hai, jo team aur saal ke hisaab se badal sakta hai.

```mermaid
flowchart LR
    A["Online Assessment"] --> B["Phone screen (often reported)"]
    B --> C["Loop: four 55-min interviews"]
    C --> D["Debrief: interviewers + hiring manager + Bar Raiser"]
    D --> E["Decision and offer"]
```

| Stage | Kya hota hai | Status |
|---|---|---|
| Online Assessment (OA) | Amazon ke page ke hisaab se: 90 minute mein 2 coding questions, 20 minute ke Systems Design scenarios, aur 8 minute ka multiple-choice **Work Style Survey** jo LPs se juda hai | Official (SDE II prep page) |
| AI-assisted task in OA | Kuch 2026 candidates ne OA mein ek AI-assisted repository/debug task report kiya (zyada tar intern/new-grad/SDE I, kuch SDE II) | **Sirf candidate reports**; official page pe nahi |
| Phone screen | Aksar ek technical phone screen (coding + 1–2 LP questions); kabhi OA ke baad seedha loop | Commonly reported; recruiter se confirm karo |
| Loop | **Chaar 55-minute interviews**; conversation ka bada hissa LPs pe; STAR use karo; metrics/data daalo | Official |
| Bar Raiser | Ek interviewer jo aam taur pe **doosri team** se hota hai, "objective third party" ki tarah, aur hiring manager ke saath decision mein madad karta hai | Official (aboutamazon, May 2024) |
| Debrief | Interviewers, hiring manager aur Bar Raiser mil ke evidence discuss karte hain aur decision lete hain | Process commonly described; details public nahi |

### OA: Work Style Survey ko halke mein mat lo

Work Style Survey 8 minute ka multiple-choice hai jo LPs se juda hai (official). Isme "sahi" answer guess karne ki koshish mat karo; apne actual kaam ke style se jawab do, bas LPs padh ke jao taaki samajh aaye ki Amazon kis cheez ko value karta hai (customer pehle, ownership, data, speed with judgement). Contradictory answers (ek jagah "main hamesha perfect hone tak wait karta hoon", doosri jagah "speed sabse zaroori") consistency pe sawaal uthate hain.

Agar OA invite mein AI-assisted task ka zikr ho, toh invite ke instructions hi final hain. Is tarah ke rounds kaise kaam karte hain aur kaise grade hote hain, woh [ai-01](#/topic/ai-01) mein hai.

### Loop: chaar 55-minute rounds

Official page bolta hai: loop mein chaar 55-minute interviews hote hain, aur conversation ka ek significant portion LPs pe hota hai. Rounds ka technical mix (DSA coding, system design / object-oriented design, ek LP-heavy round) candidates alag-alag report karte hain; recruiter se poochh lo, woh aksar bata deta hai.

Candidates ka ek **common report** (Amazon ne public mein nahi likha): har interviewer ko 2–4 LPs assign hote hain, aur har round mein 1–2 LP questions + technical part hota hai. Agar ye sach hai (aur reports kaafi consistent hain), toh iske teen practical matlab hain:

1. Har round mein **LP part ke liye ~15–20 minute** ka socho. Ek round mein coding se pehle ya baad mein do LP sawaal aa sakte hain.
2. Interviewers alag-alag LPs cover karte hain, toh poore loop mein tumse 8–12 alag LP angles pooche ja sakte hain. **Ek-do stories se kaam nahi chalega**; 8–10 ka bank chahiye ([beh-04](#/topic/beh-04)).
3. Ek interviewer ek LP pe 2 sawaal bhi pooch sakta hai ("ek aur example do"), isliye har important LP ke liye **2 stories** rakho.

### Bar Raiser: kaun hai, kya karta hai

Amazon ki apni description (aboutamazon, May 2024): Bar Raiser ek interviewer hai jo aam taur pe **doosri team** se hota hai, **objective third party** ki tarah kaam karta hai, aur hiring manager ke saath hiring decision mein madad karta hai. Har hiring team ke liye ek hota hai. Kaam ka idea naam mein hai: har naya hire team ke current average se behtar ho, bar upar jaaye.

Iska tumhare liye matlab:

- Bar Raiser tumhari team ke domain ka expert nahi bhi ho sakta, toh **jargon kam, clarity zyada**. "N+1" bola toh ek line mein samjhao kya hota hai.
- Candidates aksar report karte hain ki Bar Raiser sabse gehre follow-ups poochta hai aur LPs pe zyada time deta hai. Ek story pe 4–5 level neeche jaana normal maano.
- Tumhe pata nahi chalega kaunsa interviewer Bar Raiser hai, aur pata karne ki koshish bekaar hai. Har round ko utni hi seriousness se lo.

::: warn
"Bar Raiser ke paas **veto** hota hai": ye baat Blind, prep sites aur articles mein bahut aati hai, par Amazon ke public pages "veto" shabd use nahi karte. Ek self-described Bar Raiser ne Blind pe likha ki decision collective hota hai aur veto power "rarely used" hai. Sahi tarah se samjho: Bar Raiser **hire ko rok sakta hai**, par practice mein debrief ek group decision hota hai. Interview mein "veto" ki baat chhedne ki zaroorat nahi.
:::

### Debrief aur scoring: jitna public hai, utna hi maano

Scoring ka exact format Amazon publish nahi karta. Jo commonly described hai (ex-interviewers aur candidates ke accounts), woh itna hai: har interviewer round ke dauran detailed notes leta hai, tumhare answer se **evidence** nikaal ke usse apne assigned LPs pe map karta hai, ek hire/no-hire type vote deta hai, aur phir debrief mein sab evidence pe baat karte hain. Practical sabak teen hain:

- **Notes mein jo nahi likha gaya, woh hua hi nahi.** Agar tumne "we improved performance" bola, toh notes mein tumhara personal action aur number likhne layak kuch nahi. Specific bolo taaki interviewer quote kar sake.
- **Ek round ka weak signal doosre round ki strong evidence se balance ho sakta hai**, par ek LP pe saaf negative evidence (blame, dishonesty, customer ki parwah nahi) bahut bhaari padta hai.
- Debrief mein evidence ki **gehraai** dekhi jaati hai: kya candidate follow-ups pe tika? Isliye follow-ups ki taiyari story jitni hi zaroori hai.

### Data aur metrics culture

Official page seedha kehta hai: Amazon data-driven company hai, answers mein **metrics ya data daalo** jahan applicable ho. Amazon ke recruiters ke articles ek aur cheez repeat karte hain: **"we" nahi, "I" bolo** aur apna personal contribution batao. SDE-2 ke liye metrics kaise dikhte hain:

| Type | Example (Kabir ki stories se) |
|---|---|
| Latency / reliability | p99 350 ms se 4.1 s pe gaya; fix ke baad 380 ms. Payment failures 2.3% (normal ~0.3%) |
| Paisa | Infra mein ~₹3.5 lakh per month bachaye; bug se ~₹2.1 lakh ka extra discount gaya |
| Customer / ops | "Where is my order" tickets 18% kam |
| Engineering health | Flaky builds ~12% se under 1%; median CI time 19 se 11 minute |
| Adoption / scale | 4 teams ne ek quarter mein adopt kiya; incidents 6 se 1 |
| Time | Deadline se 2 din pehle ship; review time ~3.5 din se under 1 din |

::: tip
Exact number yaad nahi? **Jhooth mat bolo, approximate bolo aur batao ki approximate hai**: "roughly 2%", "about 20 minutes", "around one in eight builds". Agar number tha hi nahi, toh before/after ka qualitative fark aur yeh bolo ki ab tum kya measure karte: "We didn't measure it at the time; today I'd track X." Interviewers ko gadha hua precise number ("exactly 37.4%") follow-up pe toot-ta hua zyada bura lagta hai.
:::

### 2021–2026 mein kya badla

| Change | Kab | Status | Tumhare liye matlab |
|---|---|---|---|
| 14 → 16 LPs (Earth's Best Employer, Success and Scale jode) | July 2021 | Confirmed | Do naye LPs ke liye bhi stories rakho; bahut candidates inhe skip karte hain |
| LPs performance reviews ka formal input | 2025 | Reported (Fortune, July 2025) | LPs Amazon ke andar roz use hote hain; generic answers aur bhi kamzor lagte hain |
| Interview mein GenAI tools mana, jab tak explicitly allowed na ho; violation pe disqualification ho sakta hai | Feb 2025 | Reported (internal guidelines, Business Insider ne report kiya; Dec 2026 mein bhi lagu hain ya nahi, verified nahi: ai-facts A2) | Behavioral round mein bhi koi AI helper/second screen nahi; jab tak invite khud AI allow na kare, maan ke chalo ki mana hai |
| Technical assessment mein built-in AI assistant | Jan 2026 | Confirmed (Amazon ka 22 Jan 2026 post, ai-facts A1); task ka exact format sirf candidate reports | OA invite dhyaan se padho; [ai-01](#/topic/ai-01) |
| Entry-level SDE loops se Bar Raiser hataya gaya | 2021 | Uncertain (BI via Dice; Amazon ne confirm nahi kiya) | SDE II ke liye irrelevant: wahan Bar Raiser hota hai |

::: warn
Amazon ki recruiting guidelines (Business Insider ne Feb 2025 mein report ki): "please do not use GenAI tools during your interview unless explicitly permitted". Iska matlab: STAR notes ke liye ChatGPT doosri screen pe, live transcription helper, ya "AI se answer polish" interview ke dauran **nahi**. Tum ye zaroor bata sakte ho ki pichhli job mein GenAI tools kaise use kiye. Prep ke waqt AI se mock interview lena alag baat hai; interview ke andar nahi.
:::

## Interviewer LP answer ko kaise sunta hai

LP round ek conversation lagta hai, par interviewer ke dimaag mein ek checklist chal rahi hoti hai. Usse samjhoge toh answers khud tight ho jaayenge.

### Paanch cheezein jo woh dhoondhta hai

1. **Ek specific situation.** "Tell me about a time" ka jawab "I usually..." ya "In general, I believe..." nahi hai. Ek din, ek project, ek incident. Generic answer pe interviewer bolega "Can you give me a specific example?", aur tumhara ek minute gaya.
2. **"I" — tumhara personal action.** Team ne kya kiya, woh context hai. Score tumhare decisions aur actions pe hota hai. Har important sentence ka subject "I" ho: "I proposed", "I benchmarked", "I wrote".
3. **Kyun — tumhari reasoning.** "I turned off the flag" se zyada "I turned off the flag because it was reversible and stopped the bleeding, while the real fix needed a migration" score karta hai. Reasoning hi judgement dikhati hai.
4. **Result, numbers ke saath, aur learning.** Kya hua, kitna hua, aur tumne kya seekha / ab kya alag karte ho.
5. **Follow-ups pe tikna.** Amazon interviewers ek story pe neeche khodte hain: "What exactly did you do?", "What did your manager say?", "What would you do differently?", "What was the data?". Ise aksar "peeling the onion" kaha jaata hai. Jitna gehra tum ja sako, utni strong evidence.

### Answer ki length

Pehla answer **2–3 minute** ka rakho (STAR ka balance: Situation + Task ~20%, Action ~60%, Result ~20%; detail [beh-01](#/topic/beh-01) mein). Phir ruko aur interviewer ko khodne do. 6 minute ka monologue interviewer ke baaki LPs ka time kha jaata hai, aur woh beech mein rok dega. Agar woh beech mein rokta hai, toh bura mat maano: ye usually achha sign hai, use kuch specific chahiye.

::: interview
**Interviewer beech mein bolta hai: "Let me stop you there. What did *you* do, specifically?"** Ye signal hai ki tum "we" mein bah gaye ya context pe zyada time laga diya. Seedha Action pe aao: "Specifically, I did three things. First, I ... Second, I ... Third, I ..." Teen numbered actions interviewer ke notes mein saaf utarte hain.
:::

### SDE II level pe kya expect hota hai

Amazon mein SDE II ka internal level **L5** commonly reported hai (SDE I = L4, SDE III / Senior = L6). Isliye "L5" sun ke ghabrao mat: Amazon ka L5 = SDE II, Google ke L4 ke aas-paas maana jaata hai. Level ka farak stories ke **scope** mein dikhta hai:

| Signal | SDE I jaisa | SDE II jaisa (target) | SDE III / senior jaisa |
|---|---|---|---|
| Scope | Ek task/feature, kisi ne define kiya | Apni service ya ek poora feature end to end; kabhi 1–2 teams ke saath | Multiple teams, org-level problem, direction set karna |
| Ambiguity | Clear ticket mila | Vague ask ko khud clear kiya (S4) | Problem khud dhoonda jo kisi ne poocha hi nahi |
| Influence | Apni team ke andar | Bina authority ke doosri teams ko convince kiya (S8) | Org ke standards/architecture badle |
| Mentoring | Seekh raha hai | Juniors ko onboard aur grow kiya (S5) | Logon ko promote hone mein madad, hiring bar |
| Failure handling | Galti maani | Galti maani + system fix kiya (S3) | Pattern pehchaana, kai teams ke liye mechanism banaya |

L6 jaisi ek-do stories (S8 jaisi cross-team) SDE II loop mein plus point hain, par har story ko senior dikhane ke liye scope mat badhao. Inflated scope follow-ups mein pakda jaata hai ("tumhari team mein 7 log the, toh org-wide kaise?").

## 16 LPs, ek-ek karke

Har LP ke liye same structure: official pehli line (chhota quote, poora text [aboutamazon](https://www.aboutamazon.com/about-us/leadership-principles) pe padho), SDE-2 ke liye uska asli matlab, interviewer kya probe karta hai, typical questions (common forms, paraphrased), red flags, aur Kabir ki kaunsi story fit hoti hai. Questions ki wording har interviewer ki alag hogi; pattern pehchanna seekho, ratna nahi.

### 1. Customer Obsession

**Official pehli line:** "Leaders start with the customer and work backwards."

**SDE-2 ke liye matlab.** Backend engineer ka "customer" sirf end user nahi hai. Internal customers bhi hain: ops team, doosri teams jo tumhari API use karti hain, on-call engineer jo tumhara runbook padhega. "Work backwards" ka matlab: pehle samjho customer ki asli problem kya hai, phir solution design karo. Request aksar ek proposed solution hota hai ("ek report bana do"); asli need ek level neeche hoti hai. Customer Obsession ka matlab ye bhi hai ki tum metrics ke saath-saath customer ka experience dekho: 2.3% payment failures sirf ek graph nahi, hazaaron log hain jinka paisa atka.

**Interviewer kya probe karta hai**
- Tumne customer ki need kaise samjhi: poocha, dekha, data padha, ya assume kiya?
- Customer aur kisi doosri cheez (deadline, cost, team ki suvidha) mein trade-off aaya toh tumne kya choose kiya, aur kyun?
- Tumhare kaam ka customer pe measurable asar kya hua?

**Typical questions**
- Tell me about a time you went above and beyond for a customer.
- Tell me about a time you had to understand what a customer really needed, not just what they asked for.
- Describe a time you made a decision that was unpopular internally but right for the customer.
- Tell me about a time you used customer feedback or data to change a product or design.

**Red flags**
- Customer ko blame karna ("ops ko pata hi nahi tha unhe kya chahiye").
- "Customer" sirf naam ke liye: story asal mein tech upgrade ki hai, customer impact zero.
- Customer ki baat sunke bina sochhe sab kuch bana dena (obsession ≠ har request pe haan).

**Kabir ki stories:** **S4** (vague "delayed orders" report → at-risk orders list, tickets 18% kam) primary. Backup: **S1** (sale-day payment failures; pehle customers ka bleeding roka) aur **S3** (double-discount bug: affected orders identify kiye, business ne honour kiye).

### 2. Ownership

**Official pehli line:** "Leaders are owners."

**SDE-2 ke liye matlab.** Owner long term sochta hai aur short-term win ke liye long-term value nahi bechta. Owner apni team ki boundary pe ruk nahi jaata: problem dikhi toh "ye mera on-call nahi hai" nahi bolta. SDE-2 level pe Ownership ke teen roop dikhte hain: (1) problem dekh ke khud uthana, bina kisi ke bole; (2) kaam ko poora karna, sirf ship nahi: monitoring, docs, follow-ups, postmortem; (3) apni galti ki zimmedari lena. Ownership ka matlab "sab akele karna" nahi hai: sahi logon ko loop mein rakhna (on-call, manager) bhi owner ka kaam hai.

**Interviewer kya probe karta hai**
- Kya tumne initiative liya, ya kaam assign hua tha?
- Ship ke baad kya kiya: recurrence kaise roka, kya mechanism banaya?
- Tumhari role vs team ki role: tum exactly kis cheez ke owner the?

**Typical questions**
- Tell me about a time you took on something significant outside your area of responsibility.
- Tell me about a time you saw a problem and fixed it even though it wasn't your job.
- Describe a time you made a short-term sacrifice for a long-term benefit.
- Tell me about a project you owned end to end.

**Red flags**
- "Mujhe kisi ne bola nahi isliye nahi kiya" type reasoning.
- Hero story jismein doosron ko bypass kiya (on-call ko bataye bina production change, manager ko pata hi nahi).
- Ship karke bhool gaye: koi follow-up, monitoring ya learning nahi.

**Kabir ki stories:** **S1** primary (on call nahi tha, phir bhi investigation drive ki, fix aur postmortem tak). Backup: **S3** (apni galti khud raise ki, postmortem owner) aur **S5** (freshers ka onboarding volunteer kiya).

### 3. Invent and Simplify

**Official pehli line:** "Leaders expect and require innovation and invention from their teams and always find ways to simplify."

**SDE-2 ke liye matlab.** SDE-2 se "naya algorithm invent karo" expect nahi hota. Yahan sabse strong evidence aksar **simplify** wala hota hai: ek moving part hatana, ek complex system ko simple tool se replace karna, ek process ko automate karna. "Not invented here" se bachna bhi isi ka hissa hai: kisi aur team ka ya open-source solution use karna invention se kam nahi. Principle ye bhi kehta hai ki naye idea ke saath kuch der galat samjhe jaane ke liye taiyaar raho.

**Interviewer kya probe karta hai**
- Purana tarika kya tha, usme kya complex ya mehenga tha?
- Tumhara idea kahan se aaya, aur tumne use kaise prove kiya (benchmark, prototype)?
- Trade-offs: simplify karne se kya khoya, aur kab purana approach wapas laana padega?

**Typical questions**
- Tell me about a time you found a simple solution to a complex problem.
- Tell me about something you invented or improved that made your team more effective.
- Describe a time you removed complexity from a system or process.
- Tell me about a time you challenged the way things had always been done.

**Red flags**
- "Simplify" ke naam pe naya complex framework laana (resume-driven development).
- Benchmark/data ke bina "naya tool behtar tha" claim.
- Trade-offs pe chup: koi solution free nahi hota.

**Kabir ki stories:** **S6** primary (3-node Elasticsearch hata ke PostgreSQL full-text search + trigram index). Backup: **S4** (bade report ki jagah 2 hafte ka MVP) aur **S8** (contract tests se cross-team breakages ka simple mechanism).

### 4. Are Right, A Lot

**Official pehli line:** "Leaders are right a lot."

**SDE-2 ke liye matlab.** Ye "hamesha sahi hona" nahi hai. Principle ka asli point hai strong judgement aur achhi instincts, **alag perspectives dhoondhna**, aur **apni beliefs ko disconfirm karne ki koshish**. Engineering mein iska matlab: decision se pehle data/prototype, assumption test karna, aur jab saamne wala sahi ho toh maan lena. Sabse strong evidence woh story hai jismein tumne apni opinion data se check ki, ya jismein tumne maana ki tumhara ek hissa galat tha.

**Interviewer kya probe karta hai**
- Decision kis information pe liya? Incomplete data mein kaise decide kiya?
- Kya tumne opposite view dhoondha? Kisi ne tumhe galat saabit kiya toh?
- Decision ke baad pata chala ki sahi tha ya galat? Kaise measure kiya?

**Typical questions**
- Tell me about a time you made a decision with incomplete data.
- Tell me about a time you were wrong.
- Describe a time your judgement was different from others' and you turned out to be right (or wrong).
- Tell me about a time you changed your mind after hearing a different perspective.

**Red flags**
- Har story mein tum sahi, baaki sab galat.
- "Gut feeling se kiya" bina kisi validation ke.
- Galat hone wali story mein bhi koi learning nahi.

**Kabir ki stories:** **S2** primary (2-day prototype se apna view test kiya; aur maana ki inventory reservation synchronous rehna chahiye, staff engineer sahi tha). Backup: **S6** (switch se pehle benchmark: p95 45 ms vs 60 ms).

### 5. Learn and Be Curious

**Official pehli line:** "Leaders are never done learning and always seek to improve themselves."

**SDE-2 ke liye matlab.** Do angle: (1) kuch naya tezi se seekh ke kaam mein lagana (naya domain, naya tool); (2) curiosity se "kyun" poochte rehna jab tak asli wajah na mile. Failure se seekhna bhi yahan fit hota hai, par failure ka main LP aksar Earn Trust/Ownership hota hai. Weak answer: "Maine Udemy course kiya". Strong answer: "Is problem ke liye mujhe X samajhna pada, maine aise seekha, aur usse ye result aaya."

**Interviewer kya probe karta hai**
- Kya seekha, kaise seekha, kitne time mein?
- Seekhi hui cheez kaam mein kahan lagi, kya fark pada?
- Tum curiosity se kahan tak gaye: kya tumne woh sawaal poocha jo baaki nahi pooch rahe the?

**Typical questions**
- Tell me about a time you had to learn something new quickly to solve a problem.
- Tell me about a time curiosity led you to an improvement nobody asked for.
- What is the most important thing you learned from a mistake?
- How do you keep your technical skills current? Give a recent example.

**Red flags**
- Sirf certificates/courses ki list, koi application nahi.
- "Main sab jaanta tha" tone.
- Learning ka koi behaviour change nahi ("seekha... aur phir kuch nahi badla").

**Kabir ki stories:** **S3** primary (failure se seekh: "a default value is a behaviour change; review config diffs like code", aur us learning se property-based tests aur canary aaye). Backup: **S4** (ops team ke saath do half-days baith ke unka kaam samjha) aur **S6** (PostgreSQL full-text search aur trigram index seekh ke benchmark kiya).

### 6. Hire and Develop the Best

**Official pehli line:** "Leaders raise the performance bar with every hire and promotion."

**SDE-2 ke liye matlab.** Tum manager nahi ho, toh "hire" wala hissa chhota hai (kabhi interview panel pe baithe ho toh woh bhi gino). Develop wala hissa bada hai: juniors ko onboard karna, pairing, code review se sikhana, runbooks/docs jo logon ko independent banaye, kisi ko stretch kaam dilana. Strong evidence woh hai jismein doosra insaan measurably grow hua, aur tumhara mechanism (runbook, checklist) baad mein doosron ke kaam aaya.

**Interviewer kya probe karta hai**
- Tumne specifically kya kiya, aur samne wale ki growth kaise measure ki?
- Kisi struggling teammate ko kaise handle kiya?
- Kya tumhara mentoring scale hua (doc, process) ya sirf one-off help tha?

**Typical questions**
- Tell me about a time you mentored someone. What was the result?
- Tell me about a time you helped a struggling teammate improve.
- Describe a time you gave someone difficult feedback.
- Tell me about a time you helped raise the bar in hiring or onboarding.

**Red flags**
- "Maine unka kaam kar diya" (doing ≠ developing).
- Mentoring ka koi outcome nahi.
- Junior ke baare mein neeche dekhne wali tone.

**Kabir ki stories:** **S5** primary (do freshers: "first 30 days" runbook, week 3 mein production change, ek ne week 6 mein independent on-call, team average ~12 weeks tha; runbook do aur teams ne reuse kiya). Backup: **S10** (review checklist jo peer ke saath likhi) aur **S8** (har team ke saath pehla contract pair karke banaya).

### 7. Insist on the Highest Standards

**Official pehli line:** "Leaders have relentlessly high standards—many people may think these standards are unreasonably high."

**SDE-2 ke liye matlab.** Bar ko lagataar upar le jaana, defects ko aage na jaane dena, aur jo problem fix ho woh **fixed rahe**. Engineering mein ye mechanisms ki kahani hai: tests, CI checks, alerts, review checklists, quality gates. "Main bahut careful hoon" standards nahi hai; "Maine ek check banaya jo ab har PR pe chalta hai" standards hai. Standards ka matlab perfectionism bhi nahi hai: sahi jagah bar uncha, aur jahan speed zaroori hai wahan judgement (neeche tension section dekho).

**Interviewer kya probe karta hai**
- Bar kya tha, tumne kya naya bar set kiya, aur kaise enforce kiya?
- Kya tumne doosron ka kaam bhi us bar tak pahunchaya, aur bina team ko naraaz kiye?
- Kab tumne standards ke liye kuch delay kiya, aur kab "good enough" chuna?

**Typical questions**
- Tell me about a time you refused to compromise on quality.
- Tell me about a time you raised the quality bar for your team.
- Describe a time you were not satisfied with the status quo and improved it.
- Tell me about a time you had to deliver something you weren't fully happy with. What did you do?

**Red flags**
- Standards = doosron ki PRs reject karna, bina madad ya mechanism ke.
- Perfectionism jo deadline/customer ko nuksaan pahunchaye.
- Fix "is baar" ka, recurrence rokne ka koi mechanism nahi.

**Kabir ki stories:** **S9** primary (flaky CI: ~12% builds bina code wajah ke fail, 3 root causes fix, quarantine label, flaky rate under 1%, median CI 19 → 11 min). Backup: **S3** ke fixes (property-based tests, config changes feature flag + 5% canary ke peeche, outlier dashboard) aur **S1** ke follow-ups (query-count check integration tests mein).

### 8. Think Big

**Official pehli line:** "Thinking small is a self-fulfilling prophecy."

**SDE-2 ke liye matlab.** SDE-2 se company ka vision expect nahi hota. Expect hota hai ki tum apni ticket se bada dekho: ek local fix ko poori team ya kai teams ke liye mechanism bana do, ek baar ki problem ko pattern ki tarah pehchano, aur use logon tak communicate karo (RFC, demo). Think Big ka doosra hissa hai "bold direction **communicate** karna": bina authority ke logon ko saath laana.

**Interviewer kya probe karta hai**
- Original problem kitni chhoti thi, aur tumne use kitna bada socha?
- Tumne doosron ko kaise convince kiya? Kitne log/teams ne adopt kiya?
- Bade idea ko chhote, deliver ho sakne wale steps mein kaise toda?

**Typical questions**
- Tell me about a time you proposed a bold idea or a big change.
- Tell me about your most ambitious project.
- Describe a time you looked beyond your immediate task and solved a bigger problem.
- Tell me about a time you convinced people to adopt a new direction.

**Red flags**
- Bada vision, par kuch deliver nahi hua.
- Ambition ke naam pe dusron ke kaam/area pe kabza.
- Sirf idea, influence aur adoption ki koi kahani nahi.

**Kabir ki stories:** **S8** primary (ek quarter mein 6 breaking-change incidents → consumer-driven contract tests ka RFC, apni service pe pehle setup, 4 teams ne adopt kiya, agle quarter incidents 1). Backup: **S2** (sync calls ki jagah event-driven direction, jisse P1 order-events platform bana).

### 9. Bias for Action

**Official pehli line:** "Speed matters in business."

**SDE-2 ke liye matlab.** Principle khud kehta hai ki bahut saare decisions aur actions **reversible** hote hain aur unke liye lambi study nahi chahiye; calculated risk taking ko value milta hai. Engineering mein: incident mein pehle reversible mitigation (feature flag, rollback), root cause baad mein; debate ki jagah 2 din ka prototype; perfect data ka wait na karna. Lekin Bias for Action ≠ laaparwahi: tumhe dikhana hai ki tumne risk socha tha aur action reversible tha.

**Interviewer kya probe karta hai**
- Tumne kya risk liya, aur kyun woh calculated tha?
- Agar galat hota toh kya hota? Rollback plan kya tha?
- Kisse permission li, kisko inform kiya?

**Typical questions**
- Tell me about a time you had to make a quick decision without all the information.
- Tell me about a time you took a calculated risk.
- Describe a situation where speed was critical. What did you do?
- Tell me about a time you acted when others were waiting.

**Red flags**
- Irreversible action bina soche (production data delete, bina review ke migration).
- Speed ke naam pe process/log bypass, aur result ka koi zikr nahi.
- Story mein kabhi koi risk tha hi nahi.

**Kabir ki stories:** **S1** primary angle (10:05 pm pe existing feature flag se offers enrichment band, manager ki approval ke saath; 6 minute mein error rate 0.4%). Backup: **S2** (meetings mein bahas ki jagah 2-day prototype) aur **S7** (scope cut ka decision jaldi lena).

### 10. Frugality

**Official pehli line:** "Accomplish more with less."

**SDE-2 ke liye matlab.** Kam resources (paisa, log, time, infra) mein zyada result. Constraints se jugaad aur invention aata hai. Engineering mein: infra cost kam karna, ek system/runbook kam karna, existing tool reuse karna, extra headcount maange bina deliver karna. Frugality ka matlab **sasta = behtar** nahi hai: customer experience ya reliability ki keemat pe cost cut karna Frugality nahi, galat judgement hai.

**Interviewer kya probe karta hai**
- Kitna bachaya (paisa, time, effort), aur customer pe koi bura asar toh nahi hua?
- Kya tumne extra resources maange bina deliver kiya? Kaise?
- Kya cheez tumne jaan-boojh ke nahi banayi, aur kyun?

**Typical questions**
- Tell me about a time you delivered with limited resources.
- Tell me about a time you saved your team or company money.
- Describe a time you had to be resourceful to get something done.
- Tell me about a time you decided not to spend on something others wanted.

**Red flags**
- Cost cut jisne customers ya on-call ko nuksaan pahunchaya.
- Bina measurement ke "humne kaafi paisa bachaya".
- Kanjoosi jo team ko slow kare (jaise zaroori tooling na lena).

**Kabir ki stories:** **S6** primary (~₹3.5 lakh per month infra bacha, ek on-call runbook kam, aur p95 bhi behtar). Backup: **S7** (8-week estimate wale feature ke must-haves 5 hafte mein, bina extra logon ke, scope cut se; baaki agle 4 hafte mein).

### 11. Earn Trust

**Official pehli line:** "Leaders listen attentively, speak candidly, and treat others respectfully."

**SDE-2 ke liye matlab.** Principle aage kehta hai ki leaders **vocally self-critical** hote hain, chahe woh awkward ya embarrassing ho, aur apne aap ko aur apni team ko best se benchmark karte hain. Do common question families yahan aati hain: (1) **apni galti** (failure story) jo tumne khud raise ki aur fix ki; (2) **mushkil rishta** (peer, stakeholder) jismein tumne sun ke, seedha bol ke, respect se trust banaya. Trust ka core: tumne bura news chhupaya nahi.

**Interviewer kya probe karta hai**
- Galti tumne khud batayi, ya kisi ne pakdi? Kitni jaldi?
- Kya tumne doosre ki perspective sach mein samjhi (unka optimisation kya tha)?
- Trust wapas kaise bana, aur aage ke liye kya mechanism?

**Typical questions**
- Tell me about a time you made a mistake. How did you handle it?
- Tell me about a time you had to deliver bad news.
- Tell me about a time you had a conflict with a peer. How did you resolve it?
- Describe a time you received critical feedback. What did you do?

**Red flags**
- Failure story jo asal mein humblebrag hai ("I care too much").
- Galti doosre pe daalna, ya chhupane ki koshish.
- Conflict story mein seedha manager ke paas escalation, khud baat kiye bina.

**Kabir ki stories:** **S3** primary (double-discount bug: ~1,900 orders, ~₹2.1 lakh; khud incident channel mein raise kiya, 8 minute mein rollback, postmortem owner). Backup: **S10** (harsh reviewer peer: pehle apni PRs dekhi, private 1:1, checklist + 24-hour review SLA).

### 12. Dive Deep

**Official pehli line:** "Leaders operate at all levels, stay connected to the details, audit frequently, and are skeptical when metrics and anecdote differ."

**SDE-2 ke liye matlab.** Koi kaam itna chhota nahi ki tum details mein na jao. Engineering mein ye debugging aur root-cause ki kahaniyan hain: dashboards se traces, traces se queries, queries se `EXPLAIN` plan tak. Doosra angle: **jab metric aur real experience match na karein toh shak karo** (dashboard "sab green" dikha raha hai par support tickets badh rahe hain). Interviewer yahan sabse zyada khodta hai, toh technical details tumhe khud ko pata honi chahiye, sirf team ko nahi.

**Interviewer kya probe karta hai**
- Investigation ke steps: kya dekha, kya hypothesis bani, kaise test kiya?
- Root cause kya tha, technical level pe? (Yahan woh tumhe jargon samjhane ko bolega.)
- Kya tumne kabhi data pe shak kiya, aur kyun?

**Typical questions**
- Tell me about the most difficult problem you debugged.
- Tell me about a time you had to dig into data to find the root cause.
- Describe a time the metrics said one thing but customers said another.
- Tell me about a time you found a problem others had missed.

**Red flags**
- "Team ne root cause dhoonda" (tum kahan the?).
- Root cause ko surface pe chhodna ("server slow tha").
- Follow-up pe technical detail nahi pata.

**Kabir ki stories:** **S1** primary angle (p99 spike → N+1 offers query + `order_items` pe `(order_id, status)` composite index missing). Backup: **S9** (2 hafte flaky failures track karke 3 root causes: shared test DB state, `Thread.sleep` timing, time-zone dependent tests).

### 13. Have Backbone; Disagree and Commit

**Official pehli line:** "Leaders are obligated to respectfully challenge decisions when they disagree, even when doing so is uncomfortable or exhausting."

**SDE-2 ke liye matlab.** Ye **ek** principle hai jiske do hisse hain, aur dono dikhane hain. Pehla: jab tum asehmat ho toh **respectfully** challenge karo, social cohesion ke liye chup mat raho, conviction ke saath (aur data ke saath). Doosra: decision ho gaya toh **poora commit** karo, chahe tumhari baat na maani gayi ho; peeth peeche "maine toh pehle hi kaha tha" nahi. Senior (staff engineer, manager) ke saath disagreement ki story yahan sabse strong hoti hai.

**Interviewer kya probe karta hai**
- Tumne disagreement kaise express kiya: data, prototype, 1:1, document?
- Tum kahan galat the, ya kahan compromise kiya?
- Decision tumhare khilaaf gaya toh commit kaisa dikha?

**Typical questions**
- Tell me about a time you disagreed with your manager or a senior engineer.
- Tell me about a time you challenged a decision and were overruled. What did you do?
- Describe a time you stood firm on something you believed in.
- Tell me about a time you committed to a decision you didn't agree with.

**Red flags**
- Disagreement jo personal attack ya ego clash ban gaya.
- Disagree kiya, haar gaye, phir aadhe mann se kaam kiya (commit nahi).
- Kabhi disagree hi nahi kiya ("main hamesha agree karta hoon": Backbone zero).

**Kabir ki stories:** **S2** primary (staff engineer ka sync-calls proposal; prototype numbers: sync mein checkout p99 2.6 s, events ke saath ~310 ms; inventory sync rakhne pe commit). Backup: **S10** (peer ke review style pe seedha par private baat).

### 14. Deliver Results

**Official pehli line:** "Leaders focus on the key inputs for their business and deliver them with the right quality and in a timely fashion."

**SDE-2 ke liye matlab.** Setbacks ke bawajood deliver karna, aur "key inputs" pe focus: kya sach mein zaroori hai aur kya baad mein ho sakta hai. Engineering mein sabse common shape: tight deadline + scope negotiation + debt ko document karke baad mein khatam karna. Strong answer mein teen cheezein: kya deliver hua (number/date), kya trade-off kiya, aur jo chhoda use kaise handle kiya.

**Interviewer kya probe karta hai**
- Obstacle kya tha (time, log, technical surprise)?
- Scope ka decision kaise liya, aur stakeholders ko kaise bataya?
- Quality kahan compromise nahi hone di?

**Typical questions**
- Tell me about a time you delivered a project under a tight deadline.
- Tell me about a time you faced a major obstacle and still delivered.
- Describe a time you had to cut scope to meet a deadline.
- Tell me about a time you missed a deadline. What happened?

**Red flags**
- "Weekend lagake sab kar diya" bina kisi prioritisation ke (heroics ≠ results).
- Quality chhod ke deadline meet karna, phir incidents.
- Result ka number/date nahi.

**Kabir ki stories:** **S7** primary (compliance deadline 5 hafte, estimate 8 hafte; must-haves deadline se 2 din pehle, zero compliance misses, baaki agle 4 hafte mein). Backup: **S4** (2 hafte mein MVP) aur **S9** (flaky rate under 1%).

### 15. Strive to be Earth's Best Employer

**Official pehli line:** "Leaders work every day to create a safer, more productive, higher performing, more diverse, and more just work environment."

**SDE-2 ke liye matlab.** Ye July 2021 mein juda, aur bahut candidates iske liye koi story nahi rakhte. Principle empathy, logon ki growth aur ek aisa environment banane ki baat karta hai jismein log productive aur khush rahein (principle khud poochta hai: kya mere colleagues grow kar rahe hain, empowered hain, aage ke liye ready hain?). SDE-2 ke level pe stories: team ka load fair karna, on-call ko kam painful banana, onboarding behtar karna, kisi naye ya underrepresented teammate ko support karna, burnout ko pehchaanna aur kuch karna.

**Interviewer kya probe karta hai**
- Tumne team ke environment ke liye kya kiya jo tumhari job description mein nahi tha?
- Doosron pe asar: kaun grow hua, kya easier hua?
- Kya tumne kisi teammate ki struggle pehchaani aur madad ki?

**Typical questions**
- Tell me about a time you made your team a better place to work.
- Tell me about a time you helped a teammate who was struggling or overloaded.
- Describe something you did to make a new team member feel included and productive.
- Tell me about a time you improved a process that was causing frustration on your team.

**Red flags**
- "Ye manager ka kaam hai."
- Sirf team lunch/party organise karna as the whole story.
- Teammates ke baare mein judgemental tone.

**Kabir ki stories:** Kabir ke bank mein is LP ki dedicated primary story **nahi** hai ([beh-04](#/topic/beh-04) ke gap analysis mein bhi yahi dikhta hai). Sabse nazdeeki angle **S5** (freshers ka onboarding jisse woh jaldi confident hue). Baaki angles: **S10** (overloaded reviewer peer: 24-hour review SLA poori team mein bata ke load spread kiya) aur **S9** (flaky CI se roz ki frustration khatam, CI time 19 → 11 min).

### 16. Success and Scale Bring Broad Responsibility

**Official pehli line:** "We started in a garage, but we're not there anymore."

**SDE-2 ke liye matlab.** Ye bhi July 2021 wala principle hai. Iska point: jab company bahut badi ho, toh tumhare kaam ke **secondary effects** bhi bade hote hain: customers ki privacy aur data, security, accessibility, sellers/delivery partners jaise partners pe asar, infra ka waste aur energy, local communities. Principle chahta hai ki leaders humble aur thoughtful rahein in effects ke baare mein, aur cheezon ko jaisa mila usse behtar chhod ke jaayein. SDE-2 ke liye realistic stories: logs se PII hatana/mask karna, ek security issue pehchaan ke fix karwana, accessibility bug ko priority dilana, kisi feature ka partners pe bura asar pakad ke design badalna, bekaar infra band karna.

**Interviewer kya probe karta hai**
- Kya tumne apne kaam ka asar direct users ke bahar bhi socha?
- Kya tumne koi risk (privacy, security, fairness) pehchaana jo kisi ne nahi socha tha?
- Tumne short-term convenience ke upar sahi cheez kab chuni?

**Typical questions**
- Tell me about a time you considered the broader impact of a technical decision.
- Tell me about a time you raised a concern about privacy, security or safety.
- Describe a time you made a decision that was right for users or society even though it cost your team something.
- Tell me about a time you left a system or process better than you found it.

**Red flags**
- Is LP ke liye koi story hi nahi (sabse common).
- Sirf CSR/volunteering ki baat jo kaam se judi nahi (theek hai, par engineering judgement wali story zyada strong).
- Data/privacy ko "legal ka kaam" kehke chhod dena.

**Kabir ki stories:** Yahan Kabir ka bank **kamzor** hai. **S6** ka ek hissa (bekaar chal raha 3-node cluster band karna: waste kam) partial fit hai, bas. Ye ek **gap** hai, aur neeche coverage matrix section mein dikhaya hai ki gap kaise bharte hain: apne kaam mein privacy, security, accessibility ya partners wali **asli** story dhoondho. Gadhna nahi.

## Model answers: saat LPs, poore STAR mein

Neeche saat answers hain jaisa Kabir interview mein bolega: English mein, 2–3 minute, STAR shape. Har answer ke baad: kyun kaam karta hai, aur likely follow-ups ke jawab. Inhe rato mat; structure aur "I + reasoning + numbers" ki density dekho, phir apni story pe lagao.

::: note
S1 do baar aata hai (Ownership aur Dive Deep). Ye jaan-boojh ke hai: ek hi story do angles se kaise bolte hain. **Real loop mein** S1 ek interviewer ko Ownership ke liye aur (zaroorat ho toh) doosre interviewer ko Dive Deep ke liye bolo, same interviewer ko kabhi do baar nahi. Behtar: Dive Deep ke liye S9 rakho aur S1 ko ek hi baar use karo.
:::

### Customer Obsession: S4, "delayed orders" report

Sawaal: *"Tell me about a time you had to understand what a customer really needed, not just what they asked for."*

```text
Situation: At Tealcart, an e-commerce marketplace with about 8 million monthly active
users, our operations lead asked my team for "a report of delayed orders". It was a
one-line request: no definition of "delayed", no format, no deadline.

Task: I picked it up. Before building anything, I wanted to understand what the ops team
would actually do with the report, because a report nobody acts on is wasted work.

Action: I asked to sit with the ops team, and I spent two half-days watching how the
agents worked. What I noticed was that by the time an order looked "delayed", the
customer had usually already raised a "where is my order" ticket. So the agents were
always reacting. The real need was not a list of orders that were already late; it was
a daily list of orders that were about to miss their delivery promise, so agents could
act before the customer complained.

I went back to the ops lead with that reframing, and they agreed it was the actual
problem. Then I deliberately kept the first version small. I built a scheduled job
that marks an order "at risk" once 80% of its promised delivery time is used, and a
simple dashboard that lists those orders for the agents. I left out nice-to-haves like
charts and email digests, because I wanted the agents using something within weeks,
not months. The MVP took two weeks.

Result: In the first month, "where is my order" support tickets went down by 18%, and
the ops team asked us to roll it out to two more regions. What I took away is that the
first request is often a proposed solution. The customer's real problem is usually one
level deeper, and I find it fastest by watching people work rather than guessing from
my desk.
```

**Kyun kaam karta hai.** Customer ke do layers saaf hain (ops agents = internal customer, shoppers = end customer). "Work backwards" dikhta hai: solution se pehle problem. Action mein "I" har jagah hai, aur ek conscious scope decision hai (charts chhode). Result measurable hai aur "ops ne aur regions maange" adoption ka proof hai. Learning ek line ki hai, lecture nahi.

**Likely follow-ups**

| Follow-up | Kaise answer karein |
|---|---|
| "Why not just build what was asked? It would have been faster." | "A report of late orders would have told us what already went wrong. The agents couldn't act on it, so it wouldn't have reduced tickets. Two half-days of shadowing was cheap compared to building the wrong thing." |
| "Why 80%?" | Sach bolo ki threshold kaise chuna. Agar ops ke saath milke ek starting point tha, toh woh bolo, aur add karo: "I would tune it with data: how many at-risk orders actually turned late." Agar yaad nahi, "I don't remember the exact reasoning" bolna gadhne se behtar hai. |
| "How do you know the 18% drop came from your tool?" | Ye Dive Deep wala jaal hai. Imaandari: "I can't fully isolate it. The drop was in the region using it, and ops saw agents contacting customers before they complained. If I did it again, I'd roll out region by region so we'd have a comparison." Overclaim mat karo. |
| "What would you do differently?" | Jo sach mein alag karte, woh bolo. Ek achha shape: "I'd agree the success metric with ops in writing on day one, so we judge the result against a goal we set before building, not one we pick afterwards." |

### Ownership: S1, sale-day checkout incident

Sawaal: *"Tell me about a time you took ownership of a problem that wasn't strictly yours."*

```text
Situation: During Tealcart's biggest festive sale, at 9:40 pm, the p99 latency of our
payment-confirmation API jumped from around 350 milliseconds to 4.1 seconds, and about
2.3% of payments were failing with timeouts. Normally that failure rate is around 0.3%.
I was not on call that night, but I saw the alert in our team channel.

Task: The on-call engineer was already handling the alert and the communication with
other teams. Payments is our team's area and I knew the order flow well, so I joined
and offered to take the investigation, so the on-call engineer could focus on
coordination. They agreed.

Action: I first checked what had changed recently, and the traces pointed at database
time on the order path. I found that a new "order offers" enrichment was running one
query per line item, an N+1 pattern, and the query filtered on order_id and status
in the order_items table without a matching composite index. Under sale traffic that
was enough to saturate the database.

The proper fix needed a code change and a migration, which I did not want to rush at
10 pm on a sale night. But the enrichment already sat behind a feature flag, and
turning it off was reversible and only removed an offers display. I proposed that to
my manager, who approved it, and I flipped the flag at 10:05 pm. Within 6 minutes the
error rate was back to 0.4%.

The next day I replaced the N+1 with one batched query, added the composite index on
(order_id, status) through an online migration, and load-tested the path at three
times sale traffic before turning the enrichment back on.

Result: p99 settled at 380 milliseconds. To stop it happening again, I added a p99
alert per endpoint and a "queries per request" check in our integration tests, so an
N+1 now fails the build. I also wrote the blameless postmortem. The lesson I took was
that ownership doesn't end at mitigation: the incident is closed only when the same
class of bug can't reach production again.
```

**Kyun kaam karta hai.** "Not on call" se initiative dikhta hai, par woh **on-call ko bypass nahi karta** (comms unke paas, flag flip manager ki approval se). Short-term (flag) aur long-term (batched query, index, load test, alerts, test check, postmortem) dono hain: Ownership ka long-term angle. Numbers poore aur consistent hain.

**Likely follow-ups**

| Follow-up | Kaise answer karein |
|---|---|
| "Weren't you stepping on the on-call engineer's toes?" | "I asked before taking anything. We split it: they owned comms and the incident channel, I owned the investigation. I kept posting what I found in the channel so they always had the latest." |
| "Who wrote the offers query? Did you talk to them?" | Blame nahi: "It was a recent change on our team. In the postmortem we treated it as a gap in our checks, not a person's mistake: nothing in our pipeline would have caught an N+1. That's why I added the query-count check." |
| "Why not fix it properly that night?" | "A migration on a hot table during peak traffic was the riskier option. The flag was reversible and stopped the failures in minutes. I preferred a safe mitigation that night and a tested fix the next day." |
| "What if there had been no feature flag?" | "Then I'd have looked at rolling back the release that introduced the enrichment. If rollback wasn't possible, I'd have discussed a temporary rate limit on the enrichment with my manager. And after the incident, I'd push for new enrichments to ship behind flags." |

### Dive Deep: S1, wahi incident, investigation ka angle

Sawaal: *"Tell me about the hardest production problem you debugged. Walk me through how you found the root cause."*

Same story, par ab **Situation chhota** aur **Action ka investigation wala hissa bada**. Fix aur follow-ups ek-do line mein.

```text
Situation: On a festive sale night at Tealcart, our payment-confirmation API's p99 went
from about 350 milliseconds to 4.1 seconds, and about 2.3% of payments were timing out,
against a normal 0.3%.

Task: I took the investigation while the on-call engineer handled communication.

Action: I worked from the outside in. First, scope: the dashboards showed only the
payment-confirmation endpoint was slow, not the whole service, so it wasn't CPU or
a bad node. Second, the traces for slow requests showed almost all the time in
database calls, and the number of queries per request grew with the number of items
in the cart. That pattern is an N+1, so I looked at what was new on that path, and
found the "order offers" enrichment shipped that week. It loaded offers with one
query per line item. Third, I checked the plan for that query. It filtered order_items
by order_id and status, and there was no composite index on those two columns, so
each of those many queries was doing far more work than it should.

So there were two causes stacking up: too many queries, and each one expensive. Sale
traffic multiplied both. I also kept one doubt open: after we turned the enrichment off
with its feature flag at 10:05 pm, the error rate came back to 0.4% in 6 minutes. That
was close to our normal 0.3% but not equal, so I treated it as "mitigated", not
"fixed", until we had the real fix and a load test.

Result: The next day I replaced the N+1 with one batched query and added the
(order_id, status) index with an online migration. A load test at three times sale
traffic passed, and p99 settled at 380 milliseconds. I added a "queries per request"
check to our integration tests so this pattern fails the build now.
```

**Kyun kaam karta hai.** Investigation ka **method** dikhta hai: scope → traces → pattern → recent change → query plan. "Two causes stacking up" gehri samajh hai. "Mitigated vs fixed" wala doubt seedha principle ke "skeptical when metrics and anecdote differ" se juda hai. Bar Raiser yahan poochega "N+1 kya hota hai?": ek line mein samjhao ("one query to load the order, then one more query per item, so 30 items means 31 queries").

**Likely follow-ups**
- *"How did you confirm the index was the problem and not just the N+1?"* Imaandari se bolo tumne kya dekha (query plan, index add karne ke baad ka load test). Agar dono ek saath fix kiye the, toh maano: "I fixed both together, so I can't split the credit exactly; the load test showed the combined effect."
- *"Why didn't your tests catch the N+1?"* "Our tests checked correctness, not query counts. That's exactly the gap the query-count check closes." Detail chahiye toh N+1 aur indexes ki theory [spring-08](#/topic/spring-08) aur [sql-12](#/topic/sql-12) mein.

### Have Backbone; Disagree and Commit: S2, sync calls vs Kafka events

Sawaal: *"Tell me about a time you disagreed with a senior engineer or your manager."*

```text
Situation: At Tealcart, we were redesigning what happens when an order is placed. A
staff engineer proposed that the Orders service call four downstream
services synchronously at checkout: inventory, loyalty points, notifications and
analytics.

Task: I was going to build a large part of it, and I disagreed with part of the
design. My concern was that if any of those services became slow, checkout itself
would become slow or fail, during the exact moments when traffic is highest.

Action: I didn't want it to become my opinion against a staff engineer's opinion, so I
spent two days building a prototype of both approaches. In the event-based version,
Orders writes an OrderPlaced event to an outbox table in the same transaction as the
order, and a publisher sends it to Kafka, so loyalty, notifications and analytics
consume it in their own time. Then I simulated a 2-second slowdown in the loyalty
service. With synchronous calls, checkout p99 went to 2.6 seconds. With events, checkout
p99 stayed around 310 milliseconds.

I shared the numbers with the staff engineer one to one first, before the design
review, so they weren't surprised in front of the team. In the review they agreed on
loyalty, notifications and analytics, but they insisted inventory reservation stay
synchronous, because checkout needs an immediate yes or no on stock. When I thought
about it, they were right: an asynchronous reservation would mean accepting orders we
might not be able to fulfil. So I dropped that part of my proposal and built the
synchronous inventory call with proper timeouts, with the same care as the event path.

Result: We shipped the event-based path for the three non-critical services and kept
inventory synchronous. Two months later the loyalty service had a 40-minute outage,
and checkout was not affected at all. What I learned is that disagreement goes better
with a prototype than with an argument, and that committing fully to the part I lost
was as important as winning the part I won.
```

**Kyun kaam karta hai.** Backbone (data ke saath challenge, senior ke saamne) **aur** Commit (inventory pe haar maani, aur poore mann se banaya) dono hisse saaf hain. Disagreement respectful hai: pehle 1:1, public ambush nahi. "They were right" bolna Are Right, A Lot ka signal bhi hai.

**Likely follow-ups**

| Follow-up | Kaise answer karein |
|---|---|
| "What if they had rejected your proposal completely?" | "I'd have asked what evidence would change their mind, made sure my concern was written in the design doc, and then built the synchronous version properly, with timeouts and a fallback for the slow services. Disagree and commit means I don't keep reopening it." |
| "Why the outbox table? Why not publish to Kafka directly?" | "Writing the order and publishing to Kafka are two systems. If the order commits and the publish fails, the event is lost. With the outbox, the event is part of the same database transaction, and the publisher retries until it's sent." Theory: [hld-19](#/topic/hld-19). |
| "What do customers see if loyalty points are delayed?" | Trade-off maano: "Points can show up a little later than the order. We judged that acceptable because points aren't needed to complete checkout; stock is, which is why inventory stayed synchronous." |
| "How did the staff engineer react to being challenged?" | Sirf wahi bolo jo hua; drama mat banao. Focus: tumne relationship kaise bachaya (1:1 pehle, credit dena ki inventory pe woh sahi the). |

### Earn Trust: S3, double-discount bug (failure story)

Sawaal: *"Tell me about a time you made a mistake at work."*

```text
Situation: At Tealcart I refactored how coupons stack on a cart. As part of the
refactor I changed a default value in the coupon configuration, and I didn't realise
it changed behaviour: for some carts, one coupon type started applying twice.

Task: It was my change, so it was my job to stop the damage, be open about it, and
make sure it couldn't happen the same way again.

Action: The bug ran for 38 minutes before customer support saw a spike in odd
discounts. As soon as I saw the spike being discussed, I posted in the incident channel
that my coupon change was the likely cause, and I rolled it back within 8 minutes of
noticing. Then I worked with finance to identify every affected order: about 1,900
orders had received the extra discount, roughly 2.1 lakh rupees in total. The business
decided to honour those orders rather than charge customers again.

I wrote the postmortem myself and was direct that the root cause was my change and our
review process, not bad luck. I then fixed the gaps: I added property-based tests for
the coupon rules, so combinations we never thought of get generated automatically; we
moved configuration changes behind feature flags with a 5% canary; and I built a
dashboard for discount-per-order outliers, so a spike like this is visible in minutes.

Result: The bad discount stopped within 8 minutes of my noticing it, and every
configuration change now goes out behind a flag with a 5% canary and the outlier
dashboard watching it. The biggest lesson for me was that a default value is a
behaviour change, so I now review configuration diffs as carefully as code.
```

**Kyun kaam karta hai.** Galti **badi aur real** hai (₹2.1 lakh, ~1,900 orders), chhupayi nahi gayi, aur tumne khud announce ki. Response mein speed (8 minute) + cleanup (finance ke saath) + mechanism (tests, canary, dashboard) hai. "My change and our review process" mein accountability hai par self-flagellation nahi. Learning ek yaad rehne wali line hai.

::: warn
Failure story ke Result mein "and it never happened again" bolne ka mann karta hai. Ye tabhi bolo jab sach mein pata ho. Warna upar jaisa verifiable claim bolo: kaunse mechanisms ab har change pe chalte hain. Gadha hua "zero issues since" sabse aam jhooth hai, aur interviewer "how do you know?" pooch ke use tod deta hai.
:::

**Likely follow-ups**
- *"Why didn't your tests catch it?"* "The unit tests covered the cases I thought of, and the bug was in a combination I didn't think of. That's why the fix was property-based tests, not more hand-written cases."
- *"How did your manager react?"* Jo hua woh bolo. Point ye dikhana hai ki tumne pehle bataya, kisi ke poochne se pehle.
- *"Would you have done anything differently in the first hour?"* "I'd have had the canary from the start: with 5% of traffic, the same bug would have hit far fewer orders and the outlier would have stood out."

### Deliver Results: S7, compliance deadline with a scope cut

Sawaal: *"Tell me about a time you had to deliver under a deadline that looked impossible."*

```text
Situation: At my previous company, Ledgerly, a fintech SaaS for small-business
invoicing, a compliance rule required every e-invoice to carry a government-issued
reference number by a fixed date. We had 5 weeks, and the estimate for the full
feature was 8 weeks.

Task: I was driving the engineering side of the feature. Missing the date would have meant our
customers' invoices were non-compliant, so moving the deadline was not an option. The
scope had to move instead.

Action: I listed everything in the feature and asked one question for each item: does
a customer fail compliance without it on day one? That split it into two groups. The
must-haves were generating the reference number, storing it and printing it on the
invoice; retries with idempotency keys, because the government system could be slow
and we couldn't create duplicate references; and a manual fallback screen, so support
could fix any invoice by hand if the integration failed. The rest, bulk re-sync for old
invoices and analytics, could wait.

I took this split to my manager and the product owner with the risk of each cut
written down, and they agreed. I documented the deferred work as explicit debt with a
plan, so it wouldn't be forgotten. During the build I kept the idempotency and retry
path at full quality, because that's where a shortcut would have caused duplicate
references in production.

Result: We shipped the must-haves 2 days before the deadline, with zero compliance
misses. The deferred items shipped in the following 4 weeks, as planned. My takeaway
was that when the date is fixed, the most useful thing an engineer can do is make the
scope negotiable, with clear reasons, instead of quietly working nights and hoping.
```

**Kyun kaam karta hai.** "Key inputs" ka seedha example: customer ke liye kya zaroori hai, uske hisaab se scope. Quality kahan non-negotiable thi (idempotency) woh bhi bataya. Debt documented aur deliver hua (4 hafte), toh "scope cut = kaam chhod diya" wala doubt khatam. Note: ye Ledgerly ki story hai, 2.5 saal se zyada purani; isliye "At my previous company" se saaf bata diya.

**Likely follow-ups**
- *"How did you decide what 'must-have' meant?"* Upar wala ek-sawaal test dohrao: "does a customer fail compliance without it on day one?"
- *"What would you have done if even the must-haves didn't fit in 5 weeks?"* "I'd have raised it in week one, not week four, with options: more people on the integration, a manual process for the first weeks, or asking compliance experts about the minimum acceptable version."
- *"How did idempotency keys work there?"* Ek line: "Each invoice sends the same key on every retry, so the government system or our own layer returns the existing reference instead of creating a second one." Detail: [hld-17](#/topic/hld-17).

### Invent and Simplify (aur Frugality): S6, Elasticsearch → PostgreSQL

Sawaal: *"Tell me about a time you simplified a complex system."* (Same story Frugality ke liye bhi chalti hai: "Tell me about a time you saved money" — tab ₹3.5 lakh pehle aur zyada detail mein bolo.)

```text
Situation: At Ledgerly, we ran a self-managed, three-node Elasticsearch cluster. When I
looked at what it was actually used for, it served only invoice search by customer
name and invoice number: about three query shapes over 2 GB of data. But it needed
frequent upgrades, and it had failed twice in one quarter, each time paging the on-call
engineer.

Task: I wasn't asked to touch it, but it looked like a lot of cost and risk for a very
small job, so I wanted to check whether something simpler could do the same work.

Action: I proposed using PostgreSQL, which already held the invoices: full-text search
for names, plus a trigram index for partial matches on invoice numbers. Instead of
arguing for it, I benchmarked our real query shapes on a copy of the data. PostgreSQL
gave a p95 of 45 milliseconds, against 60 milliseconds on Elasticsearch for the same
queries. I wrote up the proposal with the numbers and the trade-off: if we ever needed
fuzzy relevance ranking across many fields, Elasticsearch would be the right tool
again.

Once the team agreed, I migrated behind a feature flag over 3 weeks, so we could
compare results and switch back at any time, and only then removed the cluster.

Result: We saved about 3.5 lakh rupees a month in infrastructure, removed one on-call
runbook entirely, and search got slightly faster. The main thing I learned is to ask
what a system is actually used for today, not what it was set up for years ago.
```

**Kyun kaam karta hai.** Simplify ka seedha evidence (ek poora system aur runbook kam), invention kam aur judgement zyada. Benchmark se claim prove kiya (Are Right, A Lot). Feature flag se migration (Bias for Action ke saath safety). Trade-off khud bola, interviewer ke poochne se pehle: maturity ka signal. Frugality version mein ₹3.5 lakh/month aur "no new tool, used what we had" ko upar rakho.

**Likely follow-ups**
- *"Why was Postgres faster than Elasticsearch?"* Imaandari se, aur sirf utna jitna tum sach mein jaante ho: "My understanding is that for our three simple query shapes on 2 GB, the data fit in memory and the indexes matched the queries exactly; we also removed a network hop to a separate cluster. I wouldn't claim Postgres is faster than Elasticsearch in general." Overclaim karne se bacho.
- *"What did you lose?"* "Relevance ranking and fuzzy matching across many fields. We didn't use them, and we wrote down when we'd go back."
- *"How did you make sure search results were the same?"* Jo kiya woh bolo (flag ke peeche dono ka comparison). Agar sample-based check tha, toh "sample-based" hi bolo.

## LPs ke beech tension: judgement kaise dikhayein

Kuch LPs ek-doosre ke against kheenchte hain. Amazon ko ye pata hai; interviewers aksar follow-up se tumhe tension mein daalte hain ("tumne jaldi kiya, quality ka kya?"). Jawab "dono balance kiye" nahi hai; jawab hai **kis cheez ne decide kiya ki is situation mein kaunsa LP aage**.

### Bias for Action vs Insist on the Highest Standards

Speed chahiye, par quality bhi. Deciding factor: **action reversible hai ya nahi**, aur customer ko abhi kitna nuksaan ho raha hai. Bias for Action principle khud kehta hai ki reversible decisions ko lambi study nahi chahiye.

- S1 mein feature flag band karna reversible tha aur customers ke payments fail ho rahe the: turant kiya. Index migration aur query rewrite risky the: agle din, load test ke saath. Ek hi incident mein dono LPs, alag decisions pe.
- Bolne layak line: *"I split the decision: the reversible mitigation went out that night, and everything that touched the schema waited for a tested fix the next day."*

### Frugality vs Customer Obsession

Cost cut karna hai, par customer ka experience nahi girna chahiye. Deciding factor: **customer pe asar measure karo**. S6 isliye strong hai: cost kam hua aur p95 behtar hua. Agar Postgres slow hota, toh Frugality ke naam pe switch karna galat hota.

- Bolne layak line: *"The saving only made sense because the benchmark showed customers wouldn't lose anything; if search had got slower, I wouldn't have proposed it."*

### Have Backbone vs Earn Trust

Challenge karna hai, par rishta nahi todna. Deciding factor: **kaise aur kahan challenge kiya**. S2 mein pehle 1:1, data ke saath, phir design review; S10 mein private 1:1, escalation sirf backup. Backbone ka matlab public mein kisi ko galat saabit karna nahi hai.

- Bolne layak line: *"I took the numbers to them privately first, so the design review was a discussion, not a surprise."*

### Think Big vs Deliver Results

Bada idea, par deliver bhi karna hai. Deciding factor: **bade vision ka pehla chhota step**. S8 mein cross-team contract tests ka bada idea tha, par shuruaat apni service pe setup aur ek 30-minute demo se hui, phir har team ke saath pehla contract pair karke.

- Bolne layak line: *"I didn't ask four teams to change their process on day one; I made it work on my service first and offered to pair with each team for their first contract."*

### Ownership vs "apni lane mein raho"

Owner ki tarah kaam karna hai, par doosron ke kaam pe kabza nahi. S1 mein Kabir ne on-call se poochha, comms unke paas chhodi, aur flag flip pe manager ki approval li. Ownership ≠ akele hero banna.

::: interview
**"You moved fast there. Did you ever worry about quality?"** Ye tension wala follow-up hai. Dono taraf ka decision bolo: "Yes, which is why I separated the two. Turning off the flag was reversible, so speed mattered more. The schema change wasn't, so it waited for a load test at three times sale traffic." Ek LP ko doosre ke liye qurbaan karne wali kahani mat sunao.
:::

## LP coverage matrix aur story reuse rules

### Matrix: S1–S10 × 16 LPs

**P** = is LP ke liye pehli choice, **✓** = backup angle, **~** = kamzor/partial fit. Aim: har LP ke liye kam se kam **2 stories** (ek interviewer "another example?" pooch sakta hai).

| LP | S1 | S2 | S3 | S4 | S5 | S6 | S7 | S8 | S9 | S10 | Stories |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Customer Obsession | ✓ | | ✓ | P | | | | | | | 3 |
| Ownership | P | | ✓ | | ✓ | | | | | | 3 |
| Invent and Simplify | | | | ✓ | | P | | ✓ | | | 3 |
| Are Right, A Lot | | P | | | | ✓ | | | | | 2 |
| Learn and Be Curious | | | P | ✓ | | ✓ | | | | | 3 |
| Hire and Develop the Best | | | | | P | | | ✓ | | ✓ | 3 |
| Insist on the Highest Standards | ✓ | | ✓ | | | | | | P | | 3 |
| Think Big | | ✓ | | | | | | P | | | 2 |
| Bias for Action | P | ✓ | | | | | ✓ | | | | 3 |
| Frugality | | | | | | P | ✓ | | | | 2 |
| Earn Trust | | | P | | | | | | | ✓ | 2 |
| Dive Deep | P | | | | | | | | ✓ | | 2 |
| Have Backbone; Disagree and Commit | | P | | | | | | | | ✓ | 2 |
| Deliver Results | | | | ✓ | | | P | | ✓ | | 3 |
| Strive to be Earth's Best Employer | | | | | ✓ | | | | ✓ | ✓ | 3 (koi P nahi) |
| Success and Scale Bring Broad Responsibility | | | | | | ~ | | | | | **gap** |

### Matrix padhna seekho

- **Row count:** 15 LPs pe 2+ stories hain. Success and Scale pe sirf ek partial fit hai: ye **gap** hai, aur ise bharna Kabir ka agla kaam hai.
- **Column load:** S1 teen LPs pe "P" hai (Ownership, Bias for Action, Dive Deep). Ye ek risk hai: ek loop mein S1 ko **ek** (max do, alag interviewers) baar use karo. Isliye Dive Deep ke liye S9 aur Bias for Action ke liye S2/S7 backup ready rakho.
- **Recency:** S6 aur S7 Ledgerly ke hain, 2.5 saal se zyada purane. Ek-do purani stories theek hain agar strong hon, par majority current job se ho. Purani story ko saaf label karo ("At my previous company...").
- **Mix:** bank mein ek failure (S3), do conflicts (S2 senior ke saath, S10 peer ke saath), ek mentoring (S5), ek cross-team influence (S8), ek ambiguity (S4) hai. Agar tumhare matrix mein failure ya conflict wala column khaali hai, toh pehle wahi bharo: Amazon ke loops mein ye lagbhag hamesha poochhe jaate hain.

### Gap kaise bharein (bina gadhe)

Success and Scale jaise gap ke liye apne kaam mein ye sawaal poochho:

- Kya kabhi logs, events ya analytics mein **PII** (phone, address, card data) dikha aur tumne mask/hataya?
- Kya kabhi koi **security** issue pakda (open endpoint, hard-coded secret, bina auth ka admin API)?
- Kya kisi feature ka **partners** (sellers, delivery partners, support agents) pe ulta asar dekha aur design badalwaya?
- Kya **accessibility** ya low-end devices/slow networks wale users ke liye kuch theek kiya?
- Kya bekaar chal rahe **infra** (idle clusters, oversized instances, forgotten environments) ko band karwaya?

Inme se jo **sach mein hua** usse ek chhoti STAR story banao. Agar kuch bhi nahi mila, toh gadhna nahi: interview mein us LP pe sabse nazdeeki real story lo aur angle saaf bolo (Kabir ke liye S6: "the cluster was burning money and on-call time for a job a database we already ran could do; leaving that running felt wasteful"). Story mining ke 25+ prompts [beh-04](#/topic/beh-04) mein hain.

### Reuse rules

1. **Ek interviewer, ek story ek hi baar.** Agar woh doosre LP ke liye poochhe aur tumhari best story wahi hai, toh doosri lo, ya bolo "I could use the same incident from a different angle, or I have another example" aur unhe choose karne do.
2. **Alag interviewers ko same story chal sakti hai**, par alag angle se (S1 Ownership ke liye ek round mein, Dive Deep ke liye doosre mein). Debrief mein same story kai baar aaye toh bank patla lagta hai; isliye poore loop mein ek story max 2 baar.
3. **Angle ke hisaab se Action ka hissa badlo**, facts nahi. Numbers aur events har baar same; sirf kya zoom karte ho woh badalta hai.
4. **Opening line LP ke hisaab se.** Ownership: "I wasn't on call, but..."; Dive Deep: "The hard part was finding why..."; Bias for Action: "We had customers failing to pay, and I had a reversible option..."

## Amazon-specific traps: bad → improved

Ye galtiyan Amazon loop mein sabse zyada mehngi padti hain, kyunki LP notes evidence pe chalte hain. Har ek ke saath ek rewrite.

### Trap 1: "We" answers

```text
BAD:
"We noticed the payment API was slow during the sale, so we investigated and found an
N+1 query. We turned off the feature and then we fixed the query and added an index.
After that, the latency was fine."
```

Kyun weak: interviewer ke notes mein tumhara ek bhi action nahi. "We" mein tum on-call bhi ho sakte ho, observer bhi. Amazon ke recruiters khud kehte hain: "I" pe focus karo.

```text
IMPROVED:
"I wasn't on call, but I joined and took the investigation so the on-call engineer
could handle communication. I traced the slowdown to an N+1 in a new offers query and
a missing composite index. I proposed turning the enrichment off with its feature
flag; my manager approved it, I flipped it at 10:05 pm, and the error rate was back to
0.4% within 6 minutes. The next day I shipped the batched query and the index."
```

Team ka credit chhupana nahi hai: "the on-call engineer handled comms", "my manager approved" bolna imaandari aur Earn Trust dono hai. Bas tumhara hissa saaf ho.

### Trap 2: koi data nahi

```text
BAD:
"I replaced our Elasticsearch cluster with Postgres search. It was a lot cheaper and
faster and much easier to maintain."
```

Kyun weak: "a lot", "faster", "much easier": sab adjectives, koi evidence nahi. Amazon ka prep page seedha kehta hai metrics daalo.

```text
IMPROVED:
"The cluster served three query shapes over 2 GB of data and had failed twice in a
quarter. I benchmarked Postgres full-text search with a trigram index on our real
queries: p95 45 ms against 60 ms on Elasticsearch. After a 3-week migration behind a
flag, we saved about 3.5 lakh rupees a month and removed one on-call runbook."
```

### Trap 3: hypothetical answer for a past-behaviour question

```text
BAD (question: "Tell me about a time you disagreed with a senior engineer"):
"I would first try to understand their point of view, then I would gather data, and
if we still disagreed I would escalate to the manager and commit to the decision."
```

Kyun weak: sawaal "a time" ka tha, jawab "I would" ka hai. Ye theory hai, evidence nahi; interviewer sochta hai ki tumhare paas example hai hi nahi.

```text
IMPROVED:
"A staff engineer proposed calling four services synchronously at checkout. I thought
three of them should consume an event instead, so I built a 2-day prototype: with a
2-second loyalty slowdown, checkout p99 was 2.6 seconds with sync calls and about 310
milliseconds with events. They agreed on three services but kept inventory synchronous,
and I agreed that was right and built it that way."
```

### Trap 4: story mein koi conflict ya obstacle nahi

```text
BAD (question: "Tell me about a time you delivered under pressure"):
"We had a feature due in 5 weeks. I planned my work, wrote the code, tested it, and we
delivered on time. The client was happy."
```

Kyun weak: pressure kahan hai? Koi trade-off, koi decision nahi. Bina obstacle ke story mein judgement dikh hi nahi sakta.

```text
IMPROVED:
"The compliance deadline was 5 weeks away and the estimate was 8. I split the feature
into what customers needed on day one to stay compliant, and what could wait, agreed
that split with my manager and the product owner, kept retries and idempotency at full
quality, and shipped the must-haves 2 days early with zero compliance misses. The rest
shipped over the next 4 weeks."
```

### Trap 5: customer ya doosri team ko blame karna

```text
BAD:
"The ops lead gave us a really vague request. They didn't know what they wanted, so I
had to figure everything out myself."
```

Kyun weak: Customer Obsession ke round mein customer ko hi dosh dena. Vague request normal hai; use clear karna tumhara kaam tha.

```text
IMPROVED:
"The request was one line: 'a report of delayed orders'. Rather than guess, I spent two
half-days with the ops team, and found what they really needed was a list of orders
about to miss their promise, so they could act before customers complained."
```

### Trap 6: purani ya bahut chhoti stories

5–6 saal purani college/internship ki stories SDE II ke liye scope nahi dikhati. Aam salah: zyada tar stories **pichhle 2–3 saal** ki aur current job ki. Purani story strong ho toh rakho, par label karo ("At my previous company...") aur ek-do se zyada nahi. Bahut chhoti stories ("ek bug fix kiya jo ek din mein ho gaya") bhi SDE II ke liye kamzor hain: scope, stakeholder ya trade-off chahiye.

### Trap 7: do naye LPs ko ignore karna

Strive to be Earth's Best Employer aur Success and Scale Bring Broad Responsibility 2021 mein jude. Bahut candidates ke paas inke liye kuch nahi hota, aur sawaal aaye toh "uh, I organise team lunches" nikalta hai. Dono ke liye kam se kam ek real story rakho (upar gap filling dekho).

### Trap 8: failure jo asal mein failure nahi

"My biggest failure is that I work too hard" ya "I trusted my team too much" Amazon mein instantly flag hota hai: Earn Trust ka matlab hi vocally self-critical hona hai. Asli galti lo, jiska asar tha (S3 jaisa), aur dikhao ki tumne kya mechanism badla.

### Trap 9: interview mein GenAI ka sahara

Behavioral round "sirf baat-cheet" lagta hai, isliye kuch log notes ke liye AI helper khula rakhte hain. Amazon ki guidelines (Feb 2025 se reported) mein ye mana hai jab tak explicitly permitted na ho, aur disqualification ho sakta hai. Apni stories ke **paper notes** (sirf story titles) rakhne ki ijazat ke liye recruiter se poochh sakte ho; AI tool nahi.

## 2-week Amazon LP prep plan

Ye plan ~2 ghante weekdays aur 5–6 ghante weekends ke hisaab se hai, coding prep ke saath chal sakta hai. Pehle [beh-01](#/topic/beh-01) (STAR) aur [beh-04](#/topic/beh-04) (story bank) ka kaam ho chuka ho toh week 1 tez chalega.

| Day | Kaam | Output |
|---|---|---|
| 1 | aboutamazon pe 16 LPs ka poora text padho. Har LP ke liye apni Hinglish mein 1 line + "mere kaam mein ye kahan dikha?" | 16 lines, rough story ideas |
| 2 | Story bank se 8–10 stories ki list; har story ke saamne kaunse LPs fit hote hain | Pehla coverage matrix |
| 3 | Matrix ke gaps: failure, conflict with senior, peer conflict, do naye LPs. Mining prompts se real stories dhoondho | Gaps bhare ya "nearest story + angle" decide |
| 4 | Top 4 stories ke STAR bullets: har ek mein 3 numbered "I" actions aur numbers | 4 story cards |
| 5 | Baaki 4–6 stories ke STAR bullets | Poora bank |
| 6 (weekend) | Har story out loud bolo, record karo, 2–3 minute check karo. "We" ginno aur "I" se badlo | Recordings + fixes |
| 7 (weekend) | Har story ke 4–5 likely follow-ups likho aur unke answers (upar ke tables jaise). "What would you do differently?" har story ke liye | Follow-up sheet |
| 8 | Angle practice: S1 jaisi multi-LP story ke 2–3 openings (Ownership / Dive Deep / Bias for Action) | Openings list |
| 9 | Tensions: Bias for Action vs Standards, Frugality vs Customer, Backbone vs Trust. Har ek ke liye ek bolne layak line apni story se | Tension lines |
| 10 | Mock 1: dost ya peer ke saath 45–55 min sirf LPs. Use bolo har story pe 3 level khode | Mock feedback |
| 11 | Mock feedback fix karo; weak stories replace ya tighten | Updated bank |
| 12 | Mock 2 (Amazon-style): 15–20 min LPs + 35 min coding, ek hi session mein. Context switch ki practice | Timing sense |
| 13 (weekend) | Har story ka 30-second version (screening ya "another example?" ke liye). Matrix final: har interviewer ke liye alag stories plan | 1-page cheat sheet (sirf titles + numbers) |
| 14 (weekend) | Halka revision, numbers ek baar check, logistics (setup, kamra, ID). Raat ko jaldi so jao | Ready |

::: tip
Mock partner na mile toh khud ko record karo, aur is page ke **flashcards** (neeche) se random LP pick karke 2 minute mein jawab bolo. Recording wapas sunna uncomfortable hai, aur yahi uski value hai: "um", "basically" aur "we" wahi pakadte hain.
:::

## Quick recap

- Amazon ke **16 LPs** hain (14 the, July 2021 mein Strive to be Earth's Best Employer aur Success and Scale Bring Broad Responsibility jude; tab se koi badlav nahi). Amazon kehta hai sab barabar hain. Official text: aboutamazon.com.
- 2025 se (Fortune, July 2025) LPs Amazon ke apne performance reviews ka formal input hain: ye interview theatre nahi, roz ka framework hai.
- SDE II (official): OA = 2 coding questions (90 min) + Systems Design scenarios (20 min) + 8-min Work Style Survey; loop = **chaar 55-minute interviews**, bada hissa LPs; STAR; metrics daalo. AI-assisted OA task sirf candidates report karte hain.
- **Bar Raiser** (official): aam taur pe doosri team se, objective third party, hiring manager ke saath decide karta hai. "Veto" aur "har interviewer ke 2–4 LPs" commonly reported hain, Amazon ne public mein nahi likha.
- GenAI tools interview mein mana hain jab tak explicitly permitted na hon (Feb 2025 se reported); disqualification ho sakta hai.
- Interviewer evidence collect karta hai: specific situation, **"I"** actions, reasoning, numbers, learning, aur follow-ups pe tikna. Pehla answer 2–3 minute, phir khodne do.
- Har LP ka SDE-2 matlab samjho; sabse zyada fasne wale: Customer Obsession (internal customers bhi), Ownership (bina bypass kiye), Dive Deep (khud ko technical detail pata ho), Backbone (dono hisse: challenge + commit), Earn Trust (asli galti, khud raise ki).
- Tensions mein ek LP ko doosre ke liye qurbaan mat karo: **reversible vs irreversible** (Bias for Action vs Standards), customer impact measure (Frugality vs Customer), private + data ke saath challenge (Backbone vs Trust), chhota pehla step (Think Big vs Results).
- Coverage matrix: har LP ke liye 2 stories; ek story ek interviewer ko ek hi baar; loop mein max 2 baar, alag angle se; facts kabhi nahi badalte, sirf zoom badalta hai.
- Gaps (aksar Success and Scale, Earth's Best Employer) real stories se bharo: privacy, security, accessibility, partners, waste, team health. Gadhna kabhi nahi.
- Traps: "we", no data, "I would" (hypothetical), no obstacle, blame, purani/chhoti stories, naye LPs ignore, fake failure, interview mein AI.
- 2 hafte ka plan: LPs padho → matrix → STAR bullets → out-loud recording → follow-ups → angles + tensions → 2 mocks → 30-second versions → light revision.

::: card
@q Amazon ke kitne Leadership Principles hain, aur aakhri baar kab badle?
@a 16. July 2021 tak 14 the; tab do jode gaye: Strive to be Earth's Best Employer aur Success and Scale Bring Broad Responsibility. Uske baad koi naya principle ya rename nahi hua. Amazon kehta hai sab LPs barabar hain aur candidates inhi pe evaluate hote hain. Official text aboutamazon.com pe padho, kyunki purane amazon.jobs links redirect hote hain.
:::

::: card
@q LPs sirf interview ke liye hain kya?
@a Nahi. Amazon documents, design reviews aur promotions mein inhi ki bhasha bolta hai, aur 2025 mein (Fortune, July 2025 ki report) performance review process mein LP adherence formal input ban gaya. Iska matlab interviewer khud roz in signals pe judge hota hai, toh generic ya rata hua answer jaldi pakda jaata hai. Isliye real, specific evidence chahiye.
:::

::: card
@q Amazon SDE II ka loop officially kaisa hota hai?
@a Amazon ke SDE II prep page ke hisaab se: chaar 55-minute interviews, jinme conversation ka significant portion LPs pe hota hai; STAR use karo aur jahan ho sake metrics/data daalo. Usse pehle OA: 90 minute mein 2 coding questions, 20 minute Systems Design scenarios, aur 8 minute ka LP-related Work Style Survey. Rounds ka technical mix recruiter se confirm karo.
:::

::: card
@q Bar Raiser kaun hota hai? Kya uske paas veto hai?
@a Amazon ke hisaab se Bar Raiser ek interviewer hai jo aam taur pe doosri team se hota hai, objective third party ki tarah kaam karta hai aur hiring manager ke saath decision mein madad karta hai; goal hai har hire bar upar le jaaye. "Veto" widely reported hai par Amazon ke public pages ye shabd use nahi karte: sahi samajh ye hai ki woh hire rok sakta hai, par debrief practice mein group decision hai. Tumhe pata nahi chalega kaun Bar Raiser hai, toh har round seriously lo.
:::

::: card
@q "Har interviewer ke 2–4 LPs hote hain": ye fact hai? Iska prep pe kya asar?
@a Ye candidates ka consistent report hai, Amazon ne publicly nahi likha, toh "commonly reported" maano. Agar sach hai toh loop mein 8–12 alag LP angles aa sakte hain, har round mein ~15–20 minute LPs ke. Prep ka matlab: 8–10 stories ka bank, har LP ke liye 2 stories, aur ek interviewer ko ek story ek hi baar.
:::

::: card
@q LP answer mein "I" aur "we" ka kya scene hai?
@a Amazon ke apne recruiting articles kehte hain "we" nahi, "I" pe focus karo aur apna personal contribution batao. Interviewer ke notes tumhare actions pe bante hain; "we investigated" mein tumhara hissa gayab hai. Team ko context ki tarah mention karo ("the on-call engineer handled comms"), par har important action ka subject "I" ho: "I traced", "I proposed", "I benchmarked".
:::

::: card
@q Story mein exact number yaad nahi, toh kya karein?
@a Approximate bolo aur saaf bolo ki approximate hai: "roughly 2%", "about 20 minutes". Agar measure hi nahi kiya tha, toh before/after ka qualitative fark batao aur bolo aaj kya measure karte. Number kabhi gadhna mat: precise fake number follow-up ("how did you measure that?") pe toot-ta hai aur poori story ki credibility le doobta hai. Amazon metrics chahta hai, par sachche.
:::

::: card
@q Backend engineer Customer Obsession kaise dikhaye jab uska end user se seedha contact nahi?
@a Internal customers bhi customers hain: ops team, API consume karne wali teams, on-call engineer. Strong story mein tum request ke peeche ki asli need dhoondhte ho (shadowing, data, sawaal) aur uska measurable asar dikhate ho. Jaise S4: "delayed orders report" maanga gaya, do half-days ops ke saath baith ke pata chala ki at-risk orders ki list chahiye; 2 hafte ka MVP, "where is my order" tickets 18% kam.
:::

::: card
@q Ownership ki story mein sabse common galti kya hai?
@a Hero banna aur doosron ko bypass karna: on-call ko bataye bina production change, manager ko pata hi nahi. Amazon ko initiative chahiye par judgement ke saath. S1 mein Kabir on call nahi tha, phir bhi investigation li, lekin on-call se poochh ke, comms unke paas chhodi, aur flag flip manager ki approval se kiya. Doosri galti: mitigation ke baad ruk jaana; owner recurrence rokta hai (alerts, test checks, postmortem).
:::

::: card
@q Dive Deep round mein interviewer kya dhoondhta hai?
@a Investigation ka method: scope kaise narrow kiya, kaunse signals (dashboards, traces, query plans) dekhe, hypothesis kaise test ki, aur root cause technical level pe kya tha. Plus principle ka hissa: jab metrics aur anecdote match na karein toh shak karna. Tumhe khud details pata honi chahiye; "team ne root cause dhoonda" kaafi nahi. Bar Raiser jargon samjhane ko bolega, toh N+1 jaisi cheez ek line mein samjhane ki practice karo.
:::

::: card
@q Have Backbone; Disagree and Commit ki story mein kya dono dikhna chahiye?
@a Haan, ye ek principle ke do hisse hain. Backbone: respectfully, data ke saath challenge kiya, chahe saamne senior ho (S2: 2-day prototype, sync calls mein checkout p99 2.6 s vs events ke saath ~310 ms). Commit: jo hissa haare usme poore mann se kaam kiya (inventory synchronous rakhna, jo staff engineer ka sahi point tha). Sirf jeetne wali story Backbone hai, commit nahi; sirf maan lene wali story mein Backbone nahi.
:::

::: card
@q Amazon ke liye accha failure story kaisa hota hai?
@a Asli galti, real asar ke saath, jo tumne khud raise ki; phir turant damage control, imaandar postmortem, aur mechanism jo dobara hone se roke. S3: coupon refactor mein default value badli, 38 minute mein ~1,900 orders pe extra discount (~₹2.1 lakh); Kabir ne khud incident channel mein bataya, 8 minute mein rollback, finance ke saath orders identify kiye, property-based tests + 5% canary + outlier dashboard. Humblebrag ("I work too hard") Earn Trust pe seedha fail hai.
:::

::: card
@q Bias for Action aur Insist on the Highest Standards takraayein toh kaise decide karte ho?
@a Deciding sawaal: action reversible hai ya nahi, aur customer ko abhi kitna nuksaan ho raha hai. Bias for Action principle khud kehta hai ki reversible decisions ko lambi study nahi chahiye. S1 mein feature flag band karna reversible tha aur payments fail ho rahe the, toh turant kiya; schema change irreversible-type tha, toh agle din load test ke saath. Ek incident mein dono LPs, alag decisions pe.
:::

::: card
@q Frugality ki story Customer Obsession ke against kab chali jaati hai?
@a Jab cost cut customer experience, reliability ya on-call pe bura asar daale. Frugality = kam mein zyada, sasta karna nahi. Isliye customer impact measure karke dikhao: S6 mein Elasticsearch hata ke ~₹3.5 lakh per month bache, ek on-call runbook kam hua, aur p95 45 ms vs 60 ms behtar bhi hua. Agar search slow hota, toh wahi switch galat judgement hota.
:::

::: card
@q SDE-2 Think Big kaise dikhaye jab woh company ki strategy set nahi karta?
@a Apni ticket se bada dekh ke: ek baar ki problem ko pattern samjho aur kai teams ke liye mechanism banao, aur bina authority ke logon ko saath laao. S8: ek quarter mein 6 breaking-change incidents dekh ke contract tests ka RFC likha, apni service pe pehle setup kiya, 30-minute demo, har team ke saath pairing offer ki; 4 teams ne adopt kiya, agle quarter incidents 1. Bada idea + chhota pehla step.
:::

::: card
@q Manager na hote hue Hire and Develop the Best ki story kya ho?
@a Mentoring jiska measurable outcome ho, aur mechanism jo scale kare. S5: do freshers ke liye "first 30 days" runbook (Docker Compose setup, architecture map, 10 ranked starter tickets), hafte mein do baar pairing, on-call shadowing; dono ne week 3 mein production change ship kiya, ek ne week 6 mein independent on-call join kiya (team average ~12 weeks), runbook do aur teams ne reuse kiya. Interview panels pe baithe ho toh woh bhi bolo.
:::

::: card
@q Strive to be Earth's Best Employer ke liye SDE-2 kaunsi story laaye?
@a Team ko kaam karne ki behtar jagah banane wali: load fair karna, onboarding, on-call ka dard kam karna, kisi overloaded ya struggling teammate ko support. Jaise S10 mein overloaded senior reviewer ke liye 24-hour review SLA poori team mein baant diya aur review checklist saath likhi, ya S5 mein freshers ka onboarding. "Main team lunch organise karta hoon" akela kaafi nahi; growth aur fairness pe asar dikhao.
:::

::: card
@q Success and Scale Bring Broad Responsibility ke liye story nahi hai toh?
@a Pehle apne kaam mein dhoondho: logs mein PII mask kiya, security issue pakda, accessibility theek ki, kisi feature ka sellers/delivery partners pe bura asar roka, bekaar infra band karwaya. Jo sach mein hua usse chhoti STAR story banao. Kuch na mile toh gadhna nahi; nearest real story lo aur angle saaf bolo (jaise bekaar chal raha cluster band karna = waste kam). Ye 2021 wala LP bahut log skip karte hain, isliye taiyari plus point hai.
:::

::: card
@q Ek hi story ko kai LPs ke liye kaise use karein?
@a Facts aur numbers same, sirf zoom badlo. S1 Ownership ke liye: "I wasn't on call, but..." aur fix + follow-ups pe focus; Dive Deep ke liye: investigation steps (scope → traces → N+1 → missing index) pe focus; Bias for Action ke liye: reversible flag flip pe focus. Rules: ek interviewer ko ek story ek baar, poore loop mein max 2 baar alag interviewers ko, aur har heavy story ka backup ready.
:::

::: card
@q Amazon interview mein ChatGPT ya koi AI helper notes ke liye rakh sakte hain?
@a Nahi. Amazon ki recruiting guidelines (Business Insider ne Feb 2025 mein report ki) kehti hain interview mein GenAI tools use mat karo jab tak explicitly permitted na ho, aur violation pe disqualification ho sakta hai. Pichhli job mein GenAI kaise use kiya, uski baat kar sakte ho. Agar kisi OA/round mein AI allowed ho, toh woh invite mein likha hoga; default rule: koi AI nahi.
:::

::: quiz
@q Candidate ka answer: "We noticed checkout was slow, so we investigated, found an N+1 query, and we fixed it. Latency went back to normal." Amazon interviewer ke liye sabse badi problem kya hai?
@options
- Answer mein STAR ka Situation part missing hai
- Candidate ka personal contribution pata hi nahi chalta, aur koi number nahi hai
- N+1 jaisi technical baat behavioral round mein nahi bolni chahiye
- Story incident ki hai, aur incidents LP questions ke liye allowed nahi
@answer 2
@explain Notes "I" actions aur evidence pe bante hain; "we" mein candidate observer bhi ho sakta hai, aur "back to normal" mein koi metric nahi. Situation thoda chhota hai, par woh secondary problem hai. Technical detail bilkul allowed hai (Dive Deep mein toh zaroori), aur incidents best LP stories mein se hain.
:::

::: quiz
@q Interviewer: "Tell me about a time you disagreed with your manager." Candidate: "I would first understand their reasoning, then gather data, and if needed escalate respectfully." Isme sabse badi galti?
@options
- Escalation ka zikr karna Backbone ke against hai
- Answer bahut chhota hai, 2–3 minute hona chahiye tha
- Past-behaviour question ka hypothetical jawab diya; koi real situation ya evidence nahi
- Manager ke saath disagreement ki story Amazon mein risky hai, peer wali deni chahiye thi
@answer 3
@explain "Tell me about a time" evidence maangta hai; "I would" theory hai, aur interviewer maan leta hai ki example hai hi nahi. Length issue real hai par root cause nahi. Respectful escalation ka zikr galat nahi, aur manager se disagreement wali story bilkul theek hai.
:::

::: quiz
@q Bar Raiser ke baare mein kaunsa statement Amazon ke apne public description se match karta hai?
@options
- Bar Raiser hamesha hiring manager ki team ka sabse senior engineer hota hai
- Bar Raiser aam taur pe doosri team se hota hai aur objective third party ki tarah hiring manager ke saath decide karta hai
- Amazon ke official pages ke hisaab se Bar Raiser ke paas formal veto hai jo debrief override karta hai
- Bar Raiser sirf LP questions poochta hai, technical kuch nahi
@answer 2
@explain Amazon (aboutamazon, May 2024) Bar Raiser ko doosri team ka "objective third party" batata hai jo hiring manager ke saath decide karta hai. Veto widely reported hai par official pages "veto" nahi kehte, isliye option 3 tempting hai par fact ki tarah galat. Same team wala option ulta hai, aur Bar Raiser technical bhi pooch sakta hai.
:::

::: quiz
@q Loop ke round 2 mein Kabir ne S1 (sale-day incident) Ownership ke liye sunayi. Round 3 ka interviewer Dive Deep poochta hai. Kabir ke paas S9 (flaky CI root causes) bhi ready hai. Best move?
@options
- S1 dobara, same version, kyunki woh uski best story hai
- Koi bhi story mat sunao, bolo ki best example pehle hi doosre interviewer ko bata diya
- S1 ka ek naya version banao jismein kuch naye details jod do taaki alag lage
- S9 sunao; S1 ko loop mein zyada repeat karne se bachao, aur S9 Dive Deep pe strong hai
@answer 4
@explain Alag interviewer ko same story alag angle se chal sakti hai, par jab equally strong backup (S9: 2 hafte tracking, 3 root causes) ho toh bank ki gehraai dikhana behtar hai. Same version dohrana debrief mein patla bank dikhata hai. Naye details jodna gadhna hai, aur "pehle bata diya" bolna is interviewer ke notes ko khaali chhodta hai.
:::

::: quiz
@q Sale night pe payments fail ho rahe hain. Ek teammate bolta hai: "Root cause poora samajhne tak koi change mat karo, standards matter." Ek reversible feature flag available hai jo suspected feature band kar deta hai. LPs ke hisaab se sabse achha judgement?
@options
- Teammate sahi hai: Insist on the Highest Standards ke liye pehle poora root cause
- Flag band karo (approval aur on-call ko inform karke), aur root-cause fix agle din test ke saath karo
- Turant index migration chalao, kyunki wahi asli fix hai
- Feature ka code revert karke seedha production pe deploy kar do, bina kisi ko bataye
@answer 2
@explain Reversible action jo customer ka nuksaan turant roke, Bias for Action ka core hai; irreversible/risky changes (migration) baad mein test ke saath, wahi Standards ka hissa hai. Peak traffic pe migration riskier hai, aur bina bataye deploy karna Ownership ka galat roop hai. Option 1 tempting hai par customers ko failures jhelne deta hai.
:::

::: quiz
@q Frugality ke sawaal pe candidate kehta hai: "I cut our monitoring costs by 40% by turning off most of the alerting on the payments service." Interviewer kis baat pe sabse zyada shak karega?
@options
- Cost cut ne reliability aur customer impact ko risk mein daala; Frugality ka matlab customer ki keemat pe sasta karna nahi
- 40% number bahut chhota hai, Frugality ke liye kam se kam 50% chahiye
- Monitoring ka kaam SRE team ka hai, SDE ki story nahi ho sakti
- Candidate ne "I" bola, "we" bolna chahiye tha
@answer 1
@explain Payments ki alerting band karna customers aur on-call ke liye risk hai; ye Frugality vs Customer Obsession tension mein galat side hai. Strong Frugality story mein cost kam hota hai aur customer impact neutral ya behtar (jaise S6 mein p95 bhi improve hua). Koi magic percentage nahi hota, monitoring SDE ka kaam bhi ho sakta hai, aur "I" sahi hai.
:::

::: quiz
@q "Tell me about a time you failed" ke liye kaunsa choice Amazon loop mein sabse strong hai?
@options
- "I tend to take on too much work because I care about the team."
- Ek internship ki galti jo kisi ne notice nahi ki aur jiska koi asar nahi tha
- Ek recent galti jiska real asar tha, jo tumne khud raise ki, aur jiske baad tumne mechanism badla
- Ek project jo fail hua kyunki product manager ne requirements galat di thi
@answer 3
@explain Earn Trust ka matlab hai vocally self-critical hona: asli galti, khud announce karna, damage control aur recurrence rokna (S3 jaisa). Option 1 humblebrag hai, option 2 mein na asar hai na recency, aur option 4 failure ko doosre pe daal deta hai, jo blame red flag hai.
:::

::: quiz
@q Kabir ne disagreement ke baad prototype dikhaya. Team ne teen services ke liye events maane, par inventory synchronous rakhna tay hua, jisse woh pehle sehmat nahi tha. Kaunsa follow-up behaviour "Disagree and Commit" dikhata hai?
@options
- Inventory ka synchronous call proper timeouts ke saath poore mann se banana aur design review mein us point ko dobara na kholna
- Inventory sync banana, par team chat mein likhna ki "ye baad mein problem dega, dekh lena"
- Inventory ke liye chupke se event path bhi bana dena, backup ke liye
- Manager ke paas jaake decision overturn karwana
@answer 1
@explain Commit ka matlab hai decision ke baad usse poori quality ke saath execute karna aur baar-baar reopen na karna; S2 mein Kabir ne yeh bhi maana ki staff engineer ka point sahi tha. Option 2 aadhe mann wala commit hai jo trust todta hai, option 3 decision ko chupke se bypass karta hai, aur option 4 disagree karta rehta hai, commit nahi.
:::

::: quiz
@q Kabir ka coverage matrix dikhata hai ki Success and Scale Bring Broad Responsibility ke liye koi strong story nahi hai. Sabse sahi next step?
@options
- Is LP ko skip karo, kyunki ye 2021 mein juda aur interviewers ise nahi poochte
- S3 ko thoda badal ke bolo ki discount bug customers ki fairness ke baare mein tha
- Apne kaam mein privacy, security, accessibility, partners ya waste wali real situations dhoondho; na mile toh nearest real story ka angle saaf bolo
- Ek naya hypothetical scenario taiyar karo jo is LP pe perfectly fit ho
@answer 3
@explain Amazon kehta hai saare LPs barabar hain, toh skip karna risk hai. Story ka matlab badalna (option 2) ya scenario gadhna (option 4) follow-ups aur background checks mein pakda ja sakta hai. Sahi raasta real story mining hai, aur nahi mile toh imaandari se nearest story ka angle.
:::

::: quiz
@q Ek candidate apni Amazon behavioral round ke liye doosri screen pe ek AI tool kholna chahta hai jo live sun ke STAR points suggest kare. Amazon ki reported guidelines ke hisaab se kya sahi hai?
@options
- Theek hai, kyunki behavioral round coding round nahi hai
- Theek hai, agar AI sirf structure suggest kare aur answers candidate khud bole
- GenAI tools interview mein use nahi kar sakte jab tak explicitly permitted na ho; violation pe disqualification ho sakta hai
- Sirf Bar Raiser round mein mana hai, baaki rounds mein allowed
@answer 3
@explain Amazon ki recruiting guidelines (Business Insider, Feb 2025) kehti hain interview mein GenAI tools use mat karo unless explicitly permitted, aur round type ka koi exception nahi. Option 2 tempting lagta hai par "sirf structure" bhi outside assistance hai. Prep mein AI se mock lena alag baat hai.
:::
