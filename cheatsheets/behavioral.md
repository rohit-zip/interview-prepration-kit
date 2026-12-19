# Behavioral cheat sheet

> Behavioral round mein teen cheezein tumhe pass karaati hain: **real story** (tumhari apni, recent, tumhara role saaf), **specifics** (system ke naam, numbers, dates; "I" zyada, "we" kam), aur **learning** (kya badla tumhare kaam karne ke tareeke mein). Baaki sab inke baad.

Details: STAR [beh-01](#/topic/beh-01), Amazon LPs [beh-02](#/topic/beh-02), Googleyness + general questions [beh-03](#/topic/beh-03), story bank [beh-04](#/topic/beh-04), project deep dive [beh-05](#/topic/beh-05), resume, referrals aur offers [beh-06](#/topic/beh-06), AI-era questions [beh-07](#/topic/beh-07).

## 1. STAR in 2–3 minutes

| Part | Share | Kya bolna hai | Galti |
|---|---|---|---|
| Situation | ~10% | Do line: company type, team, stakes (numbers) | 1 minute ka background |
| Task | ~10% | Tumhari zimmedari, kya ambiguous/mushkil tha | Team ka goal, tumhara role gayab |
| Action | ~60% | 3–4 concrete steps, **kyun** wo choice, kisse baat ki | "We did...", tools ki list, koi decision nahi |
| Result | ~20% | Number (before → after), business impact, learning | "It went well", result hi nahi |

Openers jo time bachate hain: "Two lines of context first...", "There were three things I did...", "The result was...".
Learning add karo (STAR-L): "What I do differently now is..."

## 2. Follow-up ladder (har story ke liye 3 level tayyar)

1. **Why**: "Why that approach? What else did you consider?"
2. **Others**: "What did your manager / the other team think? Who disagreed?"
3. **Depth**: "How exactly did you find the root cause? What did the data show?"
4. **Hindsight**: "What would you do differently? What did you learn?"
5. **Scope**: "What was your part vs the team's?"

Jawab nahi pata ya yaad nahi: "I don't remember the exact number; it was roughly X, and here is how we measured it." Kabhi invent mat karo.

## 3. Story bank: 10 slots

| Slot | Kyun chahiye | Example (fictional Kabir) |
|---|---|---|
| Production incident you owned | Ownership, Dive Deep, pressure | S1 sale-day checkout p99 4.1 s → 380 ms |
| Disagreement with a senior | Backbone, disagree and commit | S2 sync calls vs Kafka events |
| Failure / mistake | Earn Trust, learning | S3 double discount, ₹2.1 lakh, own postmortem |
| Vague requirement | Customer Obsession, ambiguity | S4 "delayed orders report" → at-risk list, tickets −18% |
| Mentoring | Hire and Develop | S5 two freshers, on-call in week 6 |
| Simplification / cost | Invent and Simplify, Frugality | S6 Elasticsearch → Postgres, ₹3.5 lakh/month |
| Deadline + scope cut | Deliver Results, Bias for Action | S7 compliance in 5 weeks vs 8-week estimate |
| Influence without authority | Think Big, cross-team | S8 contract tests, 4 teams, incidents 6 → 1 |
| Quality bar | Insist on Highest Standards | S9 flaky builds 12% → <1% |
| Conflict with a peer | Earn Trust, conflict | S10 review delays 3.5 days → <1 day |
| AI got it wrong (AI-era) | Insist on Highest Standards, Ownership | S11 AI refund split: 9 green tests, ~13% of orders off by paise; property test caught it |

Rule: har Amazon LP ke liye kam se kam 2 stories; ek hi interviewer ko ek story do baar nahi.

## 4. Amazon: 16 Leadership Principles

Customer Obsession · Ownership · Invent and Simplify · Are Right, A Lot · Learn and Be Curious · Hire and Develop the Best ·
Insist on the Highest Standards · Think Big · Bias for Action · Frugality · Earn Trust · Dive Deep ·
Have Backbone; Disagree and Commit · Deliver Results · Strive to be Earth's Best Employer ·
Success and Scale Bring Broad Responsibility

Amazon ki official SDE II guidance: STAR use karo, metrics do, "I" bolo. Bar Raiser doosri team se aata hai. Interview mein GenAI tabhi jab explicitly allowed ho.

## 5. Company quick map

| Company | Round | Kya dekhte hain |
|---|---|---|
| Amazon | Har round mein LP questions | 16 LPs, data, ownership |
| Google | Googleyness & Leadership | Comfort with ambiguity, intellectual humility, feedback lena (aur commonly reported: collaboration, doing the right thing); past + hypothetical questions; hiring committee + team match |
| Meta | Behavioral (45 min) | Conflict, growth, feedback, apni idea ke liye push karna; level = impact ka scope (khud ka area / team / org, as reported) |
| Microsoft | 2–4 conversations; last round aksar senior (historically "As Appropriate") | Respect, integrity, accountability, growth mindset |
| Atlassian | Values interview (hiring team ke bahar ka interviewer) | 5 values; independent hiring committee |
| Indian product cos | Hiring manager / culture round (commonly reported) | Project depth, ownership, why switch, notice period |

## 6. Hypothetical questions ("What would you do if...")

Clarify → stakeholders aur unke goals → 2–3 options with trade-offs → decide (values/data se) → follow-through aur kisko inform karoge → "Something similar happened when..." (real story se anchor).

## 7. Classic questions, ek line ka funda

| Question | Funda |
|---|---|
| Tell me about yourself | 60–90 s: abhi kya karte ho (scope + 1 number) → 2 highlights → yeh role kyun |
| Why leave? | Aage kya chahiye (scope, domain, scale); purane employer ki burai kabhi nahi |
| Weakness | Real, kaam se juda, aur kya kar rahe ho usko theek karne ke liye (proof ke saath) |
| Failure | Tumhari galti, tumne khud flag kiya, fix kiya, system badla |
| Conflict | Villain nahi; doosre ka goal samjha, data se baat ki, commit kiya |
| Why us? | Company ka product/engineering problem + tumhara relevant kaam |
| Questions for me? | Team ke problems, success in 6 months, on-call, how decisions get made |

## 8. Project deep dive prep sheet

One-line summary · business problem aur users · scale (QPS, data, latency) · architecture diagram (tum bana sako 2 minute mein) · **mera role vs team** · 3 key decisions + alternatives · hardest problem · ek incident · before/after metrics · aaj kya badlunga · kya seekha. 5–6 level "why" ke liye tayyar raho.

## 9. Resume (SDE-2, India)

- 1 page (5 saal se kam experience), single column, standard headings, text-selectable PDF.
- Photo, DOB, marital status, "Declaration" nahi.
- Bullet = **action verb + kya + kaise (tech) + impact (number)**: "Cut checkout p99 from 4.1 s to 380 ms by batching an N+1 query and adding a composite index".
- Har JD ke liye top 3 bullets aur skills reorder karo; keyword stuffing nahi.

## 10. Referral message (LinkedIn)

```text
Hi <name>, I'm a backend engineer (4.5 yrs, Java/Spring Boot/Kafka) and I'm applying for <role> (<job link>).
I've built <one relevant thing with a number>. Would you be open to referring me? My resume is attached;
happy to send a 3-line summary for the referral form. Thanks either way!
```

## 11. Offers (India)

- CTC = fixed + variable (target, guaranteed nahi) + joining bonus (clawback padho) + RSU/ESOP + benefits. **Fixed aur year-1 cash** compare karo, sirf CTC nahi.
- RSU vesting company se publish nahi hota; Levels.fyi/Blind pe reported schedules hain. Offer letter/grant agreement hi authority hai.
- Labour codes (21 Nov 2025 se in force): allowances 50% se zyada hue toh "wages" mein jud jaate hain, PF/gratuity base badh sakta hai, take-home badal sakta hai. HR/payroll se confirm karo.
- Negotiation: offer ke baad, sign se pehle; range poochho, data se anchor karo, competing offers sirf sach wale; base, joining bonus, RSUs, level, joining date sab negotiable.
- Notice period 60–90 din: buyout/early release ki baat pehle se; offers ek 2–3 hafte ki window mein laao.

> Numbers illustrative hain; financial, legal ya tax advice nahi.
