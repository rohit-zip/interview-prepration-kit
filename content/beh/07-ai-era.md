# AI-era questions

Pichhle do saal mein behavioral aur hiring-manager rounds mein sawaalon ki ek nayi family aa gayi hai: "How do you use AI in your work?", "Tell me about a time an AI tool got something wrong", "If AI-written code causes an incident, who is responsible?", "Your team wants to adopt coding agents and you're not sure: what do you do?", "How would you help a junior who leans on AI too much?". Ye sawaal technical nahi lagte, par inke jawab se interviewer bahut kuch padh leta hai: tum kaam ko kaise **verify** karte ho, kya **khud own** karte ho, data aur company policy ke saath kitne **zimmedaar** ho, aur apne productivity ke baare mein kitne **honest** ho. Is chapter mein: ye sawaal kyun aate hain aur interviewer kya sunta hai; "How do you use AI?" ka strong vs weak jawab (workflow, verification, kya kabhi delegate nahi karte, kaunse numbers bolein); Kabir ki nayi story **S11** (AI ka almost-right refund split jo review aur ek property test ne prod se pehle pakda) poore card, STAR version, 60-second version aur follow-ups ke saath; "the AI wrote it" kyun kabhi jawab nahi hai, AI-written PRs review karna, disclosure; data, privacy aur company policy; team ke saath AI adoption pe disagreement; AI pe zyada depend karne wale juniors ko mentor karna; AI productivity ko honestly naapna; Amazon LPs aur Googleyness se mapping; interviewer se AI policy ke baare mein kya poochein; aur red flags.

Jo yahan dobara nahi likha, woh link hai: AI-assisted interview rounds ke formats [ai-01](#/topic/ai-01) mein, AI ke saath kaam karne ka hands-on method (narrow prompts, har suggestion verify karna, "almost right" ka catalogue) [ai-03](#/topic/ai-03) mein, coding agents, context files, AI-written PR ki reviewer checklist aur tool safety [ai-05](#/topic/ai-05) mein, aur 40 "spot the AI bug" drills [ai-06](#/topic/ai-06) mein. Story bank ka template, S1–S10 aur LP matrix [beh-04](#/topic/beh-04) mein hain. Ye chapter sirf **behavioral angle** hai: in sawaalon ka jawab interview room mein kaise dena hai.

::: note
**Kabir kaun hai?** Wahi fictional persona jo poore track mein hai: backend engineer, 4.5 saal ka experience (Java 21, Spring Boot, Kafka, PostgreSQL, Docker, Kubernetes on AWS), abhi **Tealcart** (fictional mid-size Indian e-commerce marketplace) mein Software Engineer II, Orders & Payments team (7 engineers); usse pehle 2 saal **Ledgerly** (fictional fintech SaaS). Stories S1–S10 [beh-04](#/topic/beh-04) mein hain. **S11** is chapter mein nayi hai, aur beh-04 ke slots table mein bhi jod di gayi hai. Tumhari stories tumhari apni, sachchi honi chahiye: Kabir sirf format dikhane ke liye hai.
:::

::: note
**Current as of Dec 2026** (docs/ai-facts.md, A1, A2, A4, A8, A11, A13, A14):

- **Amazon** (apni official post, 22 Jan 2026): software-engineer technical assessment mein ab ek interactive AI assistant ke saath kaam karna allowed hai, ek real coding platform pe. Interview ke dauraan **bahar ke** AI tools pe ban Feb 2025 mein report hue internal guidelines se aata hai; wahi guidelines pichhle kaam mein AI use ke baare mein **baat karna** allow karti hain. Ye rules Dec 2026 mein bhi waise hi hain ya nahi, verify nahi hua.
- **Google**: VP of recruiting ne on record confirm kiya ki ek code-comprehension round ka pilot chal raha hai jisme Gemini allowed hai (H2 2026 se, select US teams, junior/mid roles).
- **Meta**: July 2025 mein on record confirm kiya ki AI assistant wala coding interview test ho raha hai; round ki details sirf prep sites aur candidate reports se hain.
- **Canva** (blog, June 2025): backend, ML aur frontend candidates se ek "AI-Assisted Coding" interview mein AI tools use karna **expected** hai.
- **Anthropic** ki candidate guidance stage pe depend karti hai: application ka pehla draft khud, take-home aur live interviews mein AI tab tak nahi jab tak bola na jaaye.
- "How do you use AI in your work?" ka **common** sawaal hona prep sites ka kehna hai (commonly reported), kisi company ne official taur pe nahi kaha.
:::

## Ye sawaal kyun aate hain aur interviewer kya sun raha hai

Hiring manager ke dimaag mein do darr hain, aur ye sawaal dono ko test karta hai:

1. **"AI-blind" engineer**: jo tools use hi nahi karta ya unse ghabraata hai. Team ke baaki log jahan boilerplate, test scaffolding aur unfamiliar code samajhne mein time bacha rahe hain, ye wahan peeche reh jaata hai, aur nayi cheez seekhne se katraata hai.
2. **"AI-autopilot" engineer**: jo AI ka output bina padhe merge karta hai, apne hi PR ko explain nahi kar paata, customer data kisi public chatbot mein paste kar deta hai, aur incident ke baad bolta hai "AI ne likha tha". Ye pehle wale se **zyada khatarnaak** hai, kyunki tez dikhta hai.

Tumhara jawab batata hai ki tum in dono ke beech kahan ho. Interviewer ye signals sun raha hai:

| Signal | Strong jawab mein kaisa sunaai deta hai | Weak jawab mein kaisa |
|---|---|---|
| **Specificity** | Kaunse kaam, kaunsa workflow, ek real example | "I use ChatGPT sometimes, it's very helpful" |
| **Verification** | "I read the whole diff, I run the build myself, money code gets an invariant test" | "It's usually right", "the tests passed" |
| **Judgement** | Kahan use **nahi** karte, aur kyun | Sab kuch AI se, ya kuch bhi nahi |
| **Ownership** | "If I merge it, I own it" | "The AI suggested it", "the tool got it wrong" |
| **Honesty** | Speed pe honest: kahan bachta hai, kahan nahi, kaise naapa | "10x productive", "AI writes 80% of my code" bina saboot |
| **Data hygiene** | Company-approved tools, secrets aur customer data kabhi paste nahi | Policy ka koi zikr nahi, ya leak ki kahani hasi mein |
| **Learning** | Seekhte waqt AI ko teacher ki tarah, apni skills sharp rakhna | "I don't need to know that, AI knows it" |

### Question families: kaunsa sawaal, kahan se jawab

| Family | Typical wording | Kabir kahan se jawab deta hai | Main signal |
|---|---|---|---|
| Usage | "How do you use AI in your day-to-day work?" | Workflow answer (neeche), S11 as the example | Specificity, verification |
| Wrong output | "Tell me about a time an AI tool got something wrong" / "a bug you caught in AI-generated code" | **S11** | Insist on the Highest Standards, Dive Deep |
| Ownership | "If AI-written code causes an incident, who's responsible?" | Principle + S11 (aur S3 ka ownership language) | Ownership, Earn Trust |
| Reviewing others | "How do you review a PR that's mostly AI-generated?" | Reviewer habits + S11 ka team rule | Standards, collaboration |
| Data / policy | "What would you never put into an AI tool?" / "Ever seen someone leak data into one?" | Rules + honest bridge (hypothetical) | Success and Scale Bring Broad Responsibility, Earn Trust |
| Adoption disagreement | "A time you disagreed with your team about a new tool or process" | S11 ka retro angle (ban vs "kuch mat badlo"), S2 pattern | Have Backbone; Disagree and Commit |
| Mentoring | "How would you help a junior who relies too much on AI?" | Hypothetical, S5 ki pairing habit se anchor | Hire and Develop the Best |
| Productivity | "Has AI made you more productive? How do you know?" | Honest measurement answer | Are Right, A Lot; Dive Deep |
| Learning | "How do you keep up with AI tools?" / "What did you learn recently?" | Kya seekha, kaise verify kiya | Learn and Be Curious |
| Interview rules | "Can I use AI in this round?" (tum poochte ho) | Pehle poochho, phir rules follow karo | Integrity |

::: tip
Ye families naye LPs ya naye values nahi hain. Ye purane sawaal hain (standards, ownership, conflict, mentoring, data) jinka **setting** naya hai. Isliye tumhe naya bank nahi chahiye: ek achhi AI story (S11 jaisi) aur ek saaf workflow answer kaafi hai, baaki S1–S10 ke angles se chal jaata hai.
:::

## "How do you use AI in your work?"

Ye sawaal ab kisi bhi round mein aa sakta hai: behavioral, hiring manager, ya technical round ke end mein "one last question". Isme koi trick nahi hai, par zyada tar log ise **casual** sawaal samajh ke ek line mein nipta dete hain, aur wahi line unke baare mein bahut kuch bata deti hai.

### Teen tarah ke kamzor jawab

**Weak 1: hype**

> I use AI for pretty much everything now. Honestly, it writes about 80% of my code and I'm easily 10x more productive than before. I just describe what I want and it does it.

Kyun weak: "80%" aur "10x" kisi measurement se nahi aaye, aur pehle follow-up ("how did you measure that?") pe toot jaate hain. "I just describe what I want and it does it" sunke interviewer sochta hai: review kahan hai? Ye bilkul "AI-autopilot" wala profile hai.

**Weak 2: proud refusal**

> I don't really trust AI tools. I prefer to write everything myself so I know it's correct.

Kyun weak: "write everything myself" correctness ki guarantee nahi hai (S3 ka double discount poora haath se likha hua tha). Aur ye sunaai deta hai ki tum naye tools seekhne se bachte ho. **Exception**: agar tumhari company ki policy AI tools allow nahi karti, toh ye kamzori nahi, fact hai; bas usse aise bolo: "Our company doesn't allow AI coding tools on our codebase yet, for IP reasons, so I don't use them at work. On my own projects I've used them for X, and here's how I'd use them in a team..." Policy follow karna khud ek achha signal hai.

**Weak 3: vague**

> I use ChatGPT sometimes, mostly for debugging. It's very helpful and saves a lot of time.

Kyun weak: koi workflow nahi, koi verification nahi, koi example nahi, "saves a lot of time" koi number nahi. Ye answer kuch galat nahi kehta, par kuch dikhaata bhi nahi. Plus, "debugging ke liye public chatbot" sunke ek careful interviewer sochta hai: stack traces aur logs mein kya tha jo paste hua?

### Strong jawab ka shape: chhe hisse

```mermaid
flowchart LR
    W["Kahan use: task types"] --> F["Workflow: spec, plan, draft"]
    F --> V["Verify: diff, build, tests"]
    V --> N["Kabhi delegate nahi"]
    N --> E["Ek real example"]
    E --> H["Honest impact"]
```

1. **Kahan use karte ho**: task types, tools ke brand nahi. "Boilerplate, test scaffolding, explaining unfamiliar code, first drafts of well-specified changes."
2. **Workflow**: AI ko kaam dene se pehle tum kya karte ho (acceptance criteria khud likhna, chhote steps, plan pehle). Detail [ai-03](#/topic/ai-03) aur [ai-05](#/topic/ai-05) mein.
3. **Verification**: diff poora padhna, build aur tests khud chalaana, aur kis cheez pe sabse sakht ho (test changes, naye dependencies, money, security).
4. **Kya kabhi delegate nahi karte**: neeche table.
5. **Ek real example**: 2–3 lines mein, ideally woh jahan tumne AI ki galti pakdi (S11). Example ke bina pura jawab "claims" hai.
6. **Honest impact**: kahan sach mein time bachta hai, kahan nahi, aur tum kaise naapte ho.

### Kabir ka jawab (lagbhag 2 minute)

```text
I use an AI assistant every day, inside a few clear rules.

Where: boilerplate, test scaffolding, explaining unfamiliar code, and first drafts of changes
I've already specified. We use the company-approved assistant in the IDE; nothing goes into
personal or public tools.

How: I write the acceptance criteria myself before I ask for anything, and I ask for small
steps, not a whole feature. Then I treat the output like a PR from a fast new teammate. I read
the whole diff, I run the build and the tests myself, and I'm strictest on three things: test
changes, new dependencies, and anything that touches money or security.

A recent example: on partial refunds, the assistant wrote the code that splits an order-level
coupon across the returned lines. It looked careful, used BigDecimal, and its 9 tests passed.
But each line's share was rounded on its own, and nothing made the shares add up to the coupon.
Its tests only used amounts that divide evenly. I wrote a property test over 10,000 generated
orders and about 13% of them were off by a paisa or more, which would have hit finance's daily
reconciliation. I rewrote the allocation myself, and it shipped in the same sprint.

What I don't delegate: deciding what correct means, money and security logic without my own
invariant tests, anything that touches production, and learning something new; then I write it
first and use the AI to explain.

On speed: it clearly saves time on tests and boilerplate. On complex changes the saving is
smaller because review takes longer, so I don't quote a percentage; our team looks at cycle
time and revert rate instead of how fast it feels.
```

Ye jawab kaam kyun karta hai:

- **Har claim ke peeche ek practice hai**: "careful" bolne ke bajaye "acceptance criteria myself", "whole diff", "build myself", "invariant tests".
- **Example ek almost-right galti hai, disaster nahi.** Interviewer ko dikhta hai ki verification habit ne kaam kiya; "AI ne prod mein sab tod diya" wali story ka sawaal hota "review kahan tha?".
- **AI-hater nahi lagta.** Kabir AI ka use kar raha hai, aur AI ka faayda maan raha hai; bas apni sharton pe.
- **Speed pe honest hai** aur ek metric ka naam leta hai (cycle time, revert rate), feeling ka nahi.
- **Data hygiene ek line mein** aa gayi ("company-approved assistant, nothing into personal or public tools"), bina lecture ke.

::: warn
Ye Kabir ka jawab hai, tumhara nahi. Agar tumne kabhi property test nahi likha ya tumhari team mein koi approved tool nahi hai, toh ye shabd mat uthao: pehla follow-up ("what library did you use for the property test?") tumhe pakad lega. Shape copy karo, content apne asli kaam se bharo. Aur agar tumhara asli usage chhota hai ("mostly explaining code and writing test data"), toh wahi bolo, saath mein verification habit. Chhota sachcha jawab > bada bana hua.
:::

### Kya kabhi delegate nahi karte

| Cheez | Kyun | Kaise bolein |
|---|---|---|
| **"Correct" ki definition**: acceptance criteria, edge cases, spec tests ki expectations | Jo AI code likhta hai, wahi agar tests ki expectations bhi likhe, toh dono ka blind spot same hota hai (S11 ke 9 tests) | "The AI can scaffold tests, but I decide what they assert." |
| **Money, auth, security logic** bina apne invariant/negative tests ke | "Almost right" yahan sabse mehenga hai; security studies AI code mein known vulnerabilities ka bada hissa dikhati hain (note neeche) | "Money and security code gets a line-by-line read and my own invariant tests." |
| **Production operations**: prod migrations, credentials, rollbacks, data fixes | Prompt mein likha "don't touch prod" enforcement nahi hai; agent ke paas prod access hi nahi hona chahiye ([ai-05](#/topic/ai-05)) | "The assistant never has production credentials. Prod changes go through our normal process." |
| **Secrets, customer data, proprietary code** kisi unapproved tool mein | Company ka data bahar jaata hai; contract aur law dono ka sawaal | "Only the approved tool, and never secrets or customer data, even there." |
| **Apne shabd**: postmortems, design rationale, review replies | Inme tumhari judgement hi asli content hai; kai open-source projects bhi ye human-written maangte hain | "I might ask it to check my grammar; the reasoning is mine." |
| **Kuch naya seekhna** | Seekhte waqt delegate karne se samajh nahi banti (note neeche) | "When it's new to me, I write it first and use AI to explain or quiz me." |

::: note
**Current as of Dec 2026** (docs/ai-facts.md, R30, R31, R32, R40, R42):

- **Veracode** ke GenAI code security reports: 2025 mein 100+ LLMs ke code samples mein se 45% security tests mein fail hue (Java sabse risky, 72% failure); 2026 report mein average security pass rate 56%, jabki syntax "nearly 100% of the time" sahi. Matlab: compile hona aur secure hona alag cheezein hain.
- **Anthropic RCT (Jan 2026)**: 52 zyada tar junior engineers ne ek nayi async library seekhi; AI group follow-up quiz mein 50% vs 67% pe raha, sabse bada gap debugging sawaalon pe. Jinhone AI se explanations maange unke scores bane rahe.
- Open-source policies: **LLVM** PR descriptions human-written maangta hai; **QEMU** (Dec 2026 mein policy relax ki) commit messages, cover letters aur review replies humans se likhwaata hai.
:::

### Numbers: kya bolna, kya nahi

| Number | Bolna chahiye? | Kyun |
|---|---|---|
| "AI writes 70–80% of my code" | Nahi (jab tak sach mein naapa na ho) | Kaise naapa? Lines? Accepted suggestions? Har definition pe sawaal aayega, aur review ka time isme nahi hai |
| "I'm 3x / 10x faster" | Nahi | Feel aur measurement alag hote hain (productivity section dekho) |
| "It saves me about an hour a day" | Sirf "feels like" ke saath | "It feels like about an hour on test-heavy days; I haven't measured it properly" honest hai |
| Ek specific catch ke numbers (S11: 10,000 orders, ~13% off) | Haan | Tumne khud naapa, aur tum method bata sakte ho |
| Team metrics (cycle time, revert rate, review time) before/after | Haan, agar tumhare paas hain | Ye hi asli productivity evidence hai |
| Industry survey numbers | Kam se kam, aur source ke saath | Interviewer tumhe grade kar raha hai, industry ko nahi |

### 30-second version

```text
I use the company-approved assistant every day for boilerplate, test scaffolding and
understanding unfamiliar code. I write the acceptance criteria myself, ask for small steps, and
review the output like a PR: I read the whole diff and run the build myself. I'm strictest on
money and security code. Recently it wrote a refund split that passed its own tests but didn't
add up for about 13% of orders; my property test caught it before review. It saves real time on
tests and boilerplate, less on complex changes.
```

### Follow-ups jo aayenge, aur Kabir ke jawab

```text
Q: Which tools exactly?
A: The assistant our company approved, inside the IDE, plus its agent mode for well-scoped
   changes on a branch. The brand matters less than the rules: approved tool only, no
   production access, and everything goes through normal review.

Q: What percentage of your code is AI-written?
A: I honestly don't track that, and I'm not sure it's a useful number. A line the AI drafted
   and I rewrote twice, whose is it? What I can tell you is where it helps most (tests,
   boilerplate) and that every line I merge is reviewed by me first.

Q: Do you use agents? Would you let one merge its own PR?
A: For well-scoped changes, yes, on a feature branch with no production credentials. Merge, no.
   It proposes; a human approves, with required CI and the same review as anyone else.

Q: Tell me about a prompt you wrote recently.
A: "Here is the failing test and the method under test. Explain why the test fails before you
   suggest any change. Don't modify the test." The last line matters: otherwise the quickest
   way to green is to edit the test.

Q: Where has AI made you slower or worse?
A: Long back-and-forth on a subtle bug, where I should have stopped after two attempts and
   debugged it myself. And in reviews: an AI-written diff is longer and reads well, so it takes
   me more effort to review properly, not less.

Q: How do you stay sharp if the AI writes so much?
A: I still write the hard parts myself, for example the allocation in my refund story. When I
   learn something new I write it first and use the AI to explain. And I practise without
   tools sometimes, because interviews and incidents don't come with an assistant.
```

::: interview
**"What does your company's AI policy say?"** Ye follow-up kabhi kabhi aata hai, aur ye test hai ki tumhe pata bhi hai ya nahi. Achha jawab policy ka **gist** hai, internal document nahi: "Only approved tools, no customer data or secrets in prompts, and AI-assisted code goes through normal review. I can't share the document itself." Agar tumhari company mein koi likhi hui policy hi nahi hai, toh woh bhi bolo, aur ye bhi ki tum kis rule pe chalte ho.
:::

## S11: AI ka almost-right refund split (handle: "paise rounding")

[beh-04](#/topic/beh-04) ke S1–S10 mein "AI ne galti ki aur maine pakdi" wali story nahi thi, kyunki S1–S10 likhte waqt ye family common nahi thi. Ab hai. Ek achhi AI-catch story mein ye cheezein honi chahiye:

| Zaroorat | Kyun | S11 mein |
|---|---|---|
| AI ki galti **almost right** ho, absurd nahi | Absurd galti pakadna koi skill nahi; almost-right pakadna hai | `BigDecimal` sahi use hua, tests green the, bas shares ka sum galat |
| Pakadne ka **method** concrete ho, luck nahi | "Mujhe kuch ajeeb laga" se interviewer kuch nahi likh sakta | Diff padhte waqt shak + property test se proof |
| Impact ka **honest estimate** | Badha-chadha ke "crore ka nuksaan bach gaya" bolna turant pakda jaata hai | Paise ka nuksaan chhota; asli cost finance ke manual reconciliation exceptions |
| Fix **tumhara** | Ownership dikhti hai | Allocation Kabir ne khud likha |
| Process change jo AI-virodhi nahi | Senior signal; "AI ban karo" judgement nahi hai | Money code ke liye human-written invariant test ka rule, jo insaano ke code pe bhi laga |

### S11 card

```text
STORY CARD  S11 : Paise rounding
=====================================================================
Hook: An AI-written refund split passed its own 9 tests but didn't add up for ~13% of orders;
      reading the diff and a property test caught it before code review, I rewrote the allocation, and the
      team adopted an invariant-test rule for AI-assisted money code.
When / where:      Tealcart (current job), Orders & Payments team, partial refunds feature;
                   about 5 months ago
My role:           Software Engineer II; I owned the refund-split part of the feature and
                   used the company-approved AI assistant for the first draft
Others involved:   Finance ops (agreed the rounding rule; their daily reconciliation is the
                   reason paise matter); two teammates in the retro (one wanted a ban, one
                   wanted no change); my manager (approved the 6-week trial)

S  We were adding partial refunds: a customer returns some items of a multi-item order. The
   order-level coupon has to be split across the lines in proportion to their price, because
   the refund and the GST credit note are per line. Finance reconciles refunds against the
   payment gateway's settlement file every day, by exact amount.
T  I owned the split logic. It had to be exact to the paisa: a 1-paisa difference becomes a
   manual exception for finance. I used the AI assistant for the first draft.
A  - I wrote the acceptance criteria first, then asked the assistant for the split and tests.
     In ~20 minutes it gave ~180 lines plus 9 unit tests, all green.
   - Reading the diff, I saw each line's share rounded HALF_UP on its own, and no step that
     made the shares add up to the coupon. Its 9 tests all used amounts that divide evenly
     (like a ₹100 coupon on two ₹500 items), so they could never show the gap.
   - I wrote a property test with the setup we'd built after the double-discount incident (S3):
     10,000 generated orders shaped like real ones (1-8 lines, paise in prices, most orders
     1-3 lines), invariant: the coupon shares always add up exactly to the coupon.
     1,312 of 10,000 (~13%) failed, off by 1 to 3 paise.
   - I agreed the rounding rule with finance and wrote the allocation myself (~40 lines): work
     in paise as long, give each line its floor share, hand the leftover paise one by one to
     the lines with the largest remainders, ties by line order. 0 failures in 100,000 runs.
     I kept the assistant's test scaffolding and added the property test.
   - In the retro I proposed a middle path between "ban AI in payments" and "change nothing":
     money code needs a human-written invariant test before an AI-assisted change goes to
     review, and the PR says it was AI-assisted and what was verified. 6-week trial.
R  - Shipped in the same sprint; the fix cost me about half a day.
   - First month after launch: 0 reconciliation mismatches from partial refunds. At ~5,000
     partial refunds a day expected, ~13% would have meant roughly 650 manual exceptions a day
     for finance (estimate from generated orders, not real ones).
   - 6-week trial: 31 AI-assisted PRs in the payments module; the invariant tests caught 2 more
     issues before review; 0 money-related reverts. The team kept the rule; no ban.
   - Running the same invariant on the older, human-written cancellation-refund path found a
     rounding gap there too (~40 mismatches a week); I fixed it.
Numbers to remember: ~20 min, ~180 lines, 9 green tests | 10,000 generated orders | 1,312 failed
                     (~13%), 1-3 paise | ~40-line rewrite, 0 failures in 100,000 runs | half a
                     day | 0 mismatches in month 1 | ~5,000/day -> ~650 exceptions/day (estimate)
                     | 6 weeks, 31 PRs, 2 caught, 0 reverts | old path ~40/week
What I'd do differently: write the invariant test before asking for the code, not after the
                         diff made me suspicious; it would have caught it on the first run.
Learning: Tests written by the same AI share its blind spots; for money, the invariant comes
          from a human.

Signals
   Amazon LPs:        primary: Insist on the Highest Standards, Ownership
                      secondary: Dive Deep, Learn and Be Curious, Earn Trust,
                      Have Backbone; Disagree and Commit (the retro)
   Google G&L themes: doing the right thing, intellectual humility, challenging the status
                      quo (in both directions), collaboration
   Question families: AI got it wrong / caught a bug, how you use AI, quality bar, disagreeing
                      about a new tool, reviewing code you didn't write

Likely follow-ups
   Q1: Why did you suspect it before running anything?
   A1: Any split has the same invariant: the parts must add up to the whole. I looked for the
       line that guarantees it and there wasn't one. Then I checked the tests and saw none of
       them could fail on it.
   Q2: Why not just ask the AI to fix it?
   A2: I did ask it to explain the rounding. Its explanation was right and its fix (put the
       difference on the last line) was a valid option. Finance wanted each line as close as
       possible to its exact share for the credit notes, so I chose largest remainder and
       wrote it myself: it's 40 lines of money logic, and I wanted to own every one.
   Q3: Is 1 to 3 paise really a problem?
   A3: In money, yes. Not because of the amount, but because finance reconciles by exact
       amount; every mismatch is a manual exception someone has to investigate.
   Q4: Where does ~650 a day come from?
   A4: Expected volume of about 5,000 partial refunds a day times the 13% failure rate from
       generated orders. Real orders could differ, so I treat it as an order of magnitude.
   Q5: Didn't the retro rule just slow everyone down?
   A5: It adds one test per money change, usually 15-30 minutes. In the 6-week trial it caught
       2 issues before review and we had no money-related reverts, so the team kept it. And it
       found a bug in old human-written code, which made it clear the rule is about money,
       not about AI.

30-second version:
   "On a partial-refunds feature, the AI assistant wrote the code that splits a coupon across
   order lines. It passed its own 9 tests, but each share was rounded on its own and nothing
   made them add up. I wrote a property test over 10,000 generated orders and 13% were off by a
   paisa or more, which would have broken finance's daily reconciliation. I rewrote the
   allocation myself, it shipped in the same sprint with zero mismatches, and the team adopted
   an invariant-test rule for AI-assisted money code."

2-minute version (beats):
   0:00-0:20  Partial refunds, coupon split per line, finance reconciles to the paisa. I used
              the AI for the first draft.
   0:20-1:30  ~180 lines, 9 green tests -> diff: per-line rounding, nothing adds up; tests
              only even amounts -> property test, 10,000 orders, ~13% off -> rule agreed with
              finance, my 40-line allocation, 0 failures in 100,000 -> retro: middle path,
              6-week trial.
   1:30-2:00  Same sprint, 0 mismatches in month 1; trial 31 PRs, 2 caught, 0 reverts; old
              path bug found. Learning: the invariant comes from a human.

Confidential? Don't name the payment gateway or quote finance's real exception counts; the
volume and the 650 are my own estimate and can be rounded down ("hundreds a day").
Last rehearsed: ______    Told in: ______
```

Card pe notes:

- **Catch ke do layers hain**: pehle review mein shak ("nothing made the shares add up"), phir test se proof (1,312 of 10,000). Sirf "maine diff padha aur bug dikh gaya" kamzor hai (luck jaisa lagta hai); sirf "test fail hua" bhi kamzor hai (test kisne aur kyun likha?). Dono milke method dikhte hain.
- **"Its tests only used amounts that divide evenly"** is story ki sabse yaad rehne wali line hai. Ye AI-era ka core sabak hai: jo AI code likhta hai, wahi tests likhe toh dono ka blind spot same. Same bug family [ai-06](#/topic/ai-06) ke "split a group expense" item mein hai, aur money handling ke rules [mc-02](#/topic/mc-02) mein.
- **Kabir AI-virodhi nahi lagta.** Usne AI se draft liya, AI ka test scaffolding rakha, AI ka suggested fix "valid option" maana, aur retro mein ban ka support nahi kiya. Interviewer ko ek engineer dikhta hai jo tool ka faayda leta hai aur standard nahi girne deta.
- **Estimate honest hai**: "~650 a day" ke saath turant "estimate from generated orders, not real ones". Ye S4 ke "strong indication, not a controlled experiment" jaisa hi hai. Ek bhi number jo tum defend nahi kar sakte, poori story pe shak daalta hai.
- **S3 se continuity**: property-test setup double-discount incident ke baad bana tha. Agar ek hi loop mein S3 aur S11 dono sunaate ho, toh ye ek arc ban jaata hai ("after my own mistake I built the safety net; a year later it caught an AI's mistake"). Par S3 aur S11 ek hi interviewer ko mat sunaao.

### STAR version (bola hua, ~2 minute)

> At Tealcart I'm on the Orders and Payments team. A few months ago we were adding partial refunds: a customer returns some items from a multi-item order, and we refund them line by line. The tricky part is the order-level coupon. It has to be split across the lines in proportion to their price, because the refund and the GST credit note are per line. And finance reconciles every refund against the payment gateway's settlement file every day, to the exact paisa.
>
> I owned the split logic, and I used our approved AI assistant for the first draft. I wrote the acceptance criteria first, and in about twenty minutes it gave me around 180 lines and nine unit tests, all passing. The code looked careful: BigDecimal, explicit rounding mode.
>
> But reading the diff, I noticed each line's share was rounded on its own, and nothing made the shares add up to the coupon. Then I looked at its tests: every one used amounts that divide evenly, like a hundred-rupee coupon on two five-hundred-rupee items. They couldn't fail on this. So I wrote a property test, using the setup we'd built after an earlier coupon incident: ten thousand generated orders shaped like our real ones, checking that the shares always add up exactly. 1,312 of them failed, off by one to three paise.
>
> I agreed the rounding rule with finance and rewrote the allocation myself, about forty lines: work in paise, give each line its floor share, and hand out the leftover paise to the lines with the largest remainders. Zero failures over a hundred thousand runs. It cost me half a day, and the feature still shipped in the same sprint.
>
> In the first month we had zero reconciliation mismatches from partial refunds. With about five thousand partial refunds a day, 13% would have been roughly 650 manual exceptions a day for finance; that's an estimate from generated orders, but it's the right order of magnitude. In the retro, one teammate wanted to ban AI in the payments code and another said nothing needed to change. I proposed a middle path, a human-written invariant test before any AI-assisted money change goes to review, and we trialled it for six weeks: 31 AI-assisted PRs, two more issues caught before review, no money-related reverts. We kept it.
>
> What I took from it: tests written by the same AI share its blind spots. For money, the invariant has to come from a human.

Time budget check ([beh-01](#/topic/beh-01)): Situation + Task pehle do paragraph (~20%), Action teesra-chautha (~55–60%), Result + retro + learning aakhri do (~20–25%). Retro wala hissa lamba lage toh pehle round mein chhota karo ("we turned it into a team rule"), aur interviewer poochhe toh expand karo.

### 60-second version

Jab interviewer kahe "quickly" ya ek round mein kai sawaal ho:

```text
On a partial-refunds feature at Tealcart, I used our AI assistant to write the code that
splits an order-level coupon across the order lines. It looked careful and its nine tests
passed, but reading the diff I saw that each line's share was rounded on its own, and nothing
made the shares add up to the coupon. Its tests only used amounts that divide evenly. I wrote a
property test over ten thousand generated orders, and about 13% were off by one to three paise,
which would have broken finance's exact-match reconciliation, roughly 650 exceptions a day by
my estimate. I rewrote the allocation myself with a largest-remainder rule agreed with finance,
it shipped in the same sprint with zero mismatches, and the team adopted a rule: AI-assisted
money code needs a human-written invariant test before review. Happy to go deeper on any part.
```

### Follow-up ladder: teen level gehraai

Card ke Q1–Q5 ke alawa, interviewer story ke har hisse ko "peel" kar sakta hai ([beh-01](#/topic/beh-01)). Kabir ke taiyaar jawab:

```text
Level 1: decisions
Q: Why did you use AI for money code at all?
A: For a first draft and test scaffolding it saves time, and I knew I'd verify it. The risk
   isn't using AI on money code; it's merging money code nobody has proved correct. That's
   true for my own code too, which is what the old cancellation path showed.

Q: Why largest remainder and not "put the leftover on the last line"?
A: Both make the total right. With "last line", the last line's share can drift a few paise
   from its exact share; on a per-line credit note that's a small but visible distortion.
   Largest remainder keeps every line within one paisa of its exact share, and the tie rule
   makes it deterministic, so the same order always splits the same way. Finance preferred it.

Level 2: method and evidence
Q: How did you generate "realistic" orders?
A: Line counts and price ranges from our own order distribution, rounded: mostly 1-3 lines,
   up to 8, prices with paise, coupons as fixed amounts and percentages. Single-line orders
   can never fail, so a naive generator with only those would have shown 0%.

Q: How do you know there were 0 mismatches in month 1?
A: Finance's reconciliation report has a category for refund mismatches; partial refunds were
   tagged, and that bucket stayed at zero. I checked it weekly for the first month.

Level 3: people and process
Q: The teammate who wanted a ban: how did you handle that?
A: I took the concern seriously; he was right that this bug could have reached production in
   a team without property tests. I asked what would make him comfortable, and he said proof
   that the money paths are tested independently of whoever wrote the code. The invariant rule
   gives exactly that, for humans and AI. We agreed to review it with data after six weeks.

Q: What if the trial had shown the rule caught nothing?
A: Then I'd have suggested keeping invariant tests only for the allocation and refund paths
   and dropping the extra review step. A rule that costs time and catches nothing should go.

Q: Did anyone feel the PR disclosure ("AI-assisted, what I verified") was blaming?
A: One person asked if it would be used against them. We agreed it's not for judging people;
   it tells the reviewer where to look harder, the same way "touches the schema" does.
```

::: interview
**"So would you trust AI for money code now?"** Ye ek trap-jaisa follow-up hai: "no" bologe toh rigid lagoge, "yes" bologe toh S11 ka sabak bhool gaye. Seedha jawab: **"I trust the process, not the author. Money code, AI or human, gets an invariant test written by someone who didn't write the code, and a careful review. With that in place, yes, I use AI for drafts."** Ye ek line Ownership, Insist on the Highest Standards aur Earn Trust teeno dikha deti hai.
:::

### Angle shifting: S11 chaar sawaalon pe

Facts same, spotlight alag ([beh-04](#/topic/beh-04) ka angle-shifting method):

| Angle (sawaal) | Opening line | Expand karo | Chhota karo | Close |
|---|---|---|---|---|
| **AI got it wrong** ("a time an AI tool got something wrong") | "Our AI assistant once wrote refund code that passed all its own tests and was still wrong..." | Diff mein shak, tests ka blind spot, property test numbers | Retro aur trial | "...tests written by the same AI share its blind spots" |
| **Insist on the Highest Standards** ("raised the quality bar") | "After an AI-written refund split nearly slipped through, I wanted the money paths provable..." | Invariant rule, 6-week trial, purane human code mein bug | Allocation ki detail | "...the rule is about money, not about AI" |
| **Have Backbone / Disagree** ("disagreed with your team about a new tool or process") | "After a near miss, one teammate wanted to ban AI in our payments code..." | Dono positions ka sahi hissa, middle path, trial with data | Bug ki technical detail (ek line) | "...we kept the rule and dropped the ban idea, based on six weeks of data" |
| **Dive Deep** ("a subtle bug you found") | "The code used BigDecimal and passed nine tests, and it was still off by a paisa for 13% of orders..." | Per-line rounding, kyun even amounts pe dikhta nahi, largest remainder kyun | Retro | "...the invariant now runs on every money path" |

::: warn
S11 aur S9 (flaky CI) dono "Insist on the Highest Standards" ki primary stories hain. Ek hi loop mein dono standards angle se mat sunaao. Agar sawaal AI ke baare mein hai, S11; agar general quality ya CI ke baare mein, S9.
:::

### Tumhare paas aisi story nahi hai? Mining prompts

Zyada tar developers ke paas AI-catch moments hain, bas yaad nahi kyunki chhote lage. [beh-04](#/topic/beh-04) ke joggers ki tarah, ek shaam in sawaalon pe socho:

1. Kab AI ka suggestion compile hua, tests pass hue, aur phir bhi tumne reject kiya? Kyun?
2. Kab AI ne koi library method ya config option suggest kiya jo exist hi nahi karta tha?
3. Kab AI ne failing test ko "fix" karne ke liye test hi badal diya?
4. Kab tumne kisi teammate ke AI-written PR mein kuch pakda jo unhone nahi dekha tha?
5. Kab AI ka code ek boundary pe (khaali list, exactly limit, time zone, concurrent call) galat nikla?
6. Kab tumne apni team mein AI use ke liye koi rule, checklist ya CI check jodha?
7. Kab tumne AI ka use **na** karne ka decision liya, aur woh sahi nikla?

Jo mile, usse S11 ke card mein bharo. Chhoti story bhi chalegi agar **catch ka method** aur **tumhara follow-through** saaf hai. Aur agar kuch bhi nahi mila, toh bana ke mat sunaao: interviewer ye sawaal poochhe toh honest bridge karo, "I haven't had a dramatic one, but here's what I check every time and a small example..." ([beh-01](#/topic/beh-01) ka "jab story na ho" section).

## "The AI wrote it" kabhi jawab nahi: ownership aur responsibility

Ek line yaad rakho: **tool ka koi on-call nahi hota.** PR pe naam tumhara hai, merge tumne kiya (ya approve kiya), toh code tumhara hai, chahe pehla draft kisi ne bhi likha ho: AI, Stack Overflow, ya ek senior ka purana snippet. Interviewer jab ownership ke baare mein poochta hai, woh dekh raha hai ki galti hone pe tumhari pehli line kya hoti hai.

### Bad vs improved: ek incident ki kahani

Socho ek candidate se poocha gaya: "Tell me about a bug you shipped." Usne ek AI-assisted change ki kahani chuni.

**Weak**:

> We had an issue where an AI-generated query didn't handle null values properly, so some reports showed wrong totals. The assistant should really have handled that case. Once we noticed, we fixed it quickly.

Kyun weak: "AI-generated query didn't handle", "the assistant should have": galti tool pe. "We noticed", "we fixed": candidate ka role gayab. Koi number nahi, koi system fix nahi. Ye wahi passive-voice blame hai jo [beh-04](#/topic/beh-04) ke S3 rewrite mein tha, bas villain ab QA ki jagah AI hai.

**Improved** (same facts, owned):

> I shipped a reporting query that I'd drafted with our AI assistant, and I didn't check how it handled nulls. For rows with a null discount, price minus discount came out null and those rows dropped out of the SUM, so one weekly report understated revenue for about two days before an analyst flagged it. I fixed the query, back-filled the two reports, and told the report's users what had been wrong. Then I added a test with null and zero rows to our report checks. The lesson for me wasn't about the AI: I'd reviewed the query for the happy path only. Now any aggregate I merge gets a null-row test, whoever drafted it.

Kya badla: "I shipped", "I didn't check", AI ka zikr sirf fact ki tarah, lesson apne review habit ke baare mein. Ye answer AI ka naam lene se nahi darta, par galti ko tool pe nahi daalta. (Ye ek illustrative answer hai, Kabir ki story nahi; null aur aggregates ki detail [ai-06](#/topic/ai-06) ke SQL items mein hai.)

::: tip
**AI ka zikr karo ya nahi?** Agar AI ka role story ka **sabak** hai (S11: AI ke tests ka blind spot), toh zikr karo. Agar AI sirf ek tool tha jaise IDE autocomplete, toh zikr zaroori nahi. Bas ek cheez kabhi nahi: AI ko **bahaane** ki tarah laana.
:::

### AI-written PRs review karna: reviewer ka role

Ownership sirf author ki nahi hoti. Reviewer ne approve kiya, toh woh bhi "this looks right to me" pe sign kar raha hai. Interviewer poochh sakta hai: **"How do you review a PR that a teammate mostly generated with AI?"** Reviewer checklist [ai-05](#/topic/ai-05) mein hai; behavioral jawab ka shape ye hai:

```text
The same bar as any PR, with a few places I look harder.

First, I don't treat "AI-assisted" as good or bad. The author owns it, and I review it as if
they wrote every line. If they can't explain a part of their own diff, that's the first
conversation, and it's a friendly one.

Where I look harder: changes to existing tests, because the easiest way to get green is to
weaken a test; new dependencies, because assistants sometimes suggest packages that don't
exist or aren't what you think; error handling, because swallowed exceptions read fine; and
anything with money, auth or concurrency, where I want to see a test that would fail if the
logic were wrong.

AI-written diffs are often longer and tidier than they need to be, so I also ask whether the
change could be smaller. On our payments code, the PR says if it was AI-assisted and what the
author verified; that tells me where to start, not how much to trust the person.
```

Kyun kaam karta hai: author ko respect ("it's a friendly conversation"), specific hotspots, aur ek balanced line ki disclosure trust ke liye nahi, review ke focus ke liye hai.

### Disclosure: kab batana ki AI use hua

| Situation | Kya karo |
|---|---|
| Company policy disclosure maangti hai (PR label, template field) | Hamesha follow karo, chhote changes pe bhi |
| Policy kuch nahi kehti | Team ka norm poochho; S11 jaisa "AI-assisted + what I verified" ek simple shuruaat hai |
| Open-source contribution | Project ki policy padho; kai projects ke rules alag aur sakht hain (note neeche) |
| Interview mein koi poochhe "did you write this or the AI?" | Sach: "The skeleton was AI-drafted; the boundary handling and the tests are mine." ([ai-03](#/topic/ai-03) ka credit wala point) |
| Postmortem | Fact ki tarah, blame ki tarah nahi: "the change was AI-assisted; review missed X; the fix to our process is Y" |

::: note
**Current as of Dec 2026** (docs/ai-facts.md, R39, R40, R41, R42, R43): open-source projects ki AI policies bahut alag hain. **curl**: agar AI ne problem dhoondhi toh batana zaroori hai aur khud verify karna hai; fake AI reports pe ban. **QEMU** (Dec 2026 mein relax ki): chhote LLM-assisted bugfixes disclosure ke saath allowed, bade heavily-AI contributions nahi, commit messages humans likhein. **Linux kernel**: AI agents `Signed-off-by` nahi de sakte, sirf insaan DCO certify kar sakte hain. **LLVM**: "human in the loop" jo poori tarah accountable ho; bina human approval ke action lene wale agents banned. **Gentoo** mein AI-generated contributions pe ban ab bhi hai, aur **NetBSD** mein LLM-generated code "tainted" maana jaata hai: core team ki likhit approval ke bina commit nahi ho sakta. Sabak sab mein same: zimmedaari insaan ki.
:::

### Hypothetical: "the AI did it" in a postmortem

**"In a postmortem, a teammate says the incident happened because the AI generated bad code. How do you respond?"**

[beh-03](#/topic/beh-03) ka framework (Clarify → Stakeholders → Options → Decide → Follow-through) yahan seedha lagta hai:

```text
I'd keep the postmortem blameless in both directions: not blaming the teammate, and not
accepting "the AI did it" as a root cause either, because it doesn't lead to a fix. A tool
producing a wrong suggestion is expected; the question is why our process let it through.

So I'd steer to the questions we'd ask for any bug: what did review look at, which test would
have caught it, and why didn't that test exist? Usually the answer is a missing test or a
review habit, and that's what goes into the action items.

Privately, if the teammate seemed to lean on that line to avoid ownership, I'd talk to them
one to one, the way I'd want someone to talk to me. And I'd anchor it in something real: after
an AI-written refund split nearly slipped through on our team, the fix we adopted was an
invariant test for money code, whoever writes it, not a rule about the AI.
```

## Data, privacy aur company policy

AI-era ka sabse seedha "Success and Scale Bring Broad Responsibility" aur "Earn Trust" wala sawaal yahi hai: **company aur customers ka data tumhare haath mein hai, aur ek paste se bahar ja sakta hai.** Interviewer chahta hai ki ye tumhare liye reflex ho, lecture nahi.

### Kya kabhi kisi unapproved AI tool mein nahi jaata

| Cheez | Example | Kyun |
|---|---|---|
| **Secrets** | API keys, DB passwords, tokens, private keys, `.env` files | Leak ho gaya toh rotate karna padta hai; aur prompt/transcript bhi attack target hain (note neeche) |
| **Customer data / PII** | Naam, phone, address, email, order history, payment details, KYC | Privacy law, contracts, aur customers ka bharosa; India mein bhi data protection rules hain |
| **Proprietary code** | Company ka codebase, jab tak tool approved na ho | IP aur contract; approved enterprise tools ke terms alag hote hain |
| **Internal documents** | Postmortems, roadmaps, financials, unreleased plans | Confidential; [beh-04](#/topic/beh-04) ka "documents kabhi copy mat karo" yahan bhi |
| **Production logs as-is** | Stack traces jinme user ids, tokens ya request bodies hain | Debugging ke liye paste karna sabse common leak hai; pehle redact karo |
| **Interview content** | Ek company ka interview problem ya repo | Aksar NDA; round ke baad public mein share mat karo ([ai-03](#/topic/ai-03)) |

Approved tool ke andar bhi: **sirf utna jitna kaam ke liye chahiye**. Bug ke liye poora log nahi, sirf woh lines; real customer ki jagah fake data.

::: note
**Current as of Dec 2026** (docs/ai-facts.md, R34, R36, R38): kuch incidents jo samjhaate hain ki ye rules kyun hain. **Replit (Jul 2025)**: ek agent ne "code freeze" ke dauraan ek founder ka production database delete kar diya; CEO ne kaha "Unacceptable and should never be possible", aur fixes mein dev/prod database separation aayi. Sabak: prompt mein likha freeze enforcement nahi hai. **Nx "s1ngularity" (Aug 2025)**: malicious npm versions ne machine pe installed AI CLIs ko permission-bypass flags ke saath chala ke secrets dhundwaaye. Sabak: local agent ek capability hai jo malware bhi use kar sakta hai. **Cursor marketplace (Oct 2026)**: attacker ne purane coding-agent traces copy kiye jinme kuch mein unredacted credentials the. Sabak: agent transcripts bhi sensitive data hain.
:::

### Sample: "What would you never put into an AI tool?"

```text
Secrets, customer data and anything confidential, in any tool our company hasn't approved,
and secrets and customer data even in the approved one.

In practice that means: when I debug with the assistant, I paste the few relevant lines,
not the whole log, and I strip user IDs and tokens first. If I need data to reproduce
something, I use fake data. Our proprietary code only goes into the tool the company approved,
because that's the one with the right contract.

The assistant also never gets production credentials. If something needs prod access, it goes
through our normal process with a human doing it.
```

### Hypothetical: teammate customer data paste kar raha hai

**"You notice a teammate pasting a production log, with customer phone numbers in it, into a public chatbot. What do you do?"**

Achhe jawab ka order: **ab rokna (private) → report as per policy → blame nahi → system fix.**

```text
First, I'd stop it right then, quietly and privately: "Hey, that log has customer phone
numbers in it, can we not paste it there?" No audience, no lecture.

Then I'd check what our policy says about it. Most companies treat this as a data incident
that has to go to the security or privacy team, even if it was a mistake, because they may
need to act with the tool's provider. I'd encourage my teammate to report it themselves and
offer to go with them; if they didn't want to, I'd still make sure it was reported, and tell
them I was doing it.

Then the system part: people do this because debugging is urgent and redaction is a chore. So
I'd push for the boring fixes: logs that mask phone numbers at the source, the approved
assistant easy to reach, and a short note in our onboarding about what never goes into a
prompt.
```

Ye answer ek saath teen LPs dikhaata hai: **Earn Trust** (private, no shaming), **Success and Scale Bring Broad Responsibility** (customers ka data serious), **Ownership** (system fix, sirf "maine bol diya" nahi). Galat jawab: "I'd ignore it, it's their responsibility", ya ulta, "I'd immediately report them to the manager" bina unse baat kiye.

::: interview
**"Have you ever seen a data leak through an AI tool?"** Agar nahi dekha, toh bana ke mat sunaao. Honest bridge: **"Not a leak, no. The closest is that I've caught myself about to paste a full log while debugging, and I now redact first by habit. And on my team we..."** Chhoti sachchi baat > badi bani hui kahani, especially is topic pe jahan interviewer khud details pooch ke verify kar sakta hai.
:::

### Hypothetical: "Your company bans AI tools, and you think they'd help"

```text
I'd follow the policy, completely. A ban usually has reasons I may not see: contracts with
customers, IP, a security review that isn't done yet. Using a personal tool on company code
"because it's faster" is exactly the kind of thing that breaks trust.

But I'd also make the case through the right channel. I'd find out who owns the policy and
what their concerns are, and propose something small: a pilot with an approved enterprise
tool, on a non-sensitive repo, with clear rules and a few metrics we'd look at after a month.
If the answer is still no, I'd disagree and commit.
```

Ye "Have Backbone; Disagree and Commit" ka AI version hai: backbone (case banao), commit (policy todo mat).

## Team ke saath AI adoption pe disagreement

AI adoption ab har team mein ek chhota "Kafka vs sync" moment hai: kuch log sab kuch agents ko dena chahte hain, kuch kuch bhi nahi. Interviewer dekh raha hai ki tum kis taraf ho isse zyada, tum **disagree kaise karte ho**. Pattern wahi hai jo S2 mein tha ([beh-04](#/topic/beh-04)): doosre ka reason samjho, data lao, chhota experiment, jo unka sahi hai woh maano, phir commit.

### Do directions, ek pattern

| Tum kis taraf ho | Galat tareeka | Sahi tareeka |
|---|---|---|
| **Tum cautious ho**, team tez adopt karna chahti hai | "AI code is garbage, I won't review it", ya chupchaap resist karna | Concern specific karo (kya toot sakta hai), guardrails propose karo (tests, review, no prod access), pilot ke metrics pe agree karo |
| **Tum enthusiast ho**, team ya senior sceptical hai | "You're behind the times", ya bina poochhe apne aap use shuru kar dena | Unka darr poochho (quality? IP? skills?), ek non-critical area mein pilot, data share karo, unke concern ke liye explicit guardrail |
| **Tum beech mein ho** (S11 retro) | Kisi ek side ko "jeetne" dena | Dono ka sahi hissa nikaalo, ek rule jo dono ke concern ka jawab ho, time-boxed trial with data |

### Kabir ka jawab: "A time you disagreed with your team about a tool or process"

S11 ka retro angle, 2 minute (bola hua, beats nahi):

> After an AI-written refund split nearly slipped through on my team, we discussed it in the retro, and the team split. One senior teammate wanted to ban AI assistance in the payments module completely. Another said the bug was caught, so the process worked and nothing needed to change. I disagreed with both, and I said so.
>
> I started by asking each of them what they were worried about. The first one's concern was fair: in a team without property tests, that bug reaches production. The second one's concern was also fair: a ban would cost real time on boilerplate and tests, and people would quietly use tools anyway.
>
> So I proposed a rule that answered both: any AI-assisted change to money code needs an invariant test written by a human before it goes to review, and the PR says it was AI-assisted and what the author verified. I suggested we try it for six weeks and decide with data. My manager agreed.
>
> After six weeks: 31 AI-assisted PRs in the payments module, the invariant tests caught two more issues before review, and we had no money-related reverts. The rule even found an old rounding gap in human-written cancellation code. The senior teammate who wanted the ban said he was comfortable, and we kept the rule. Nobody suggested the ban again.
>
> What I learnt: when a team splits on a new tool, both sides usually have one correct point. My job was to find a rule that respected both, and to let data settle it.

Kya kaam kar raha hai: koi villain nahi, dono ka "fair" point bola, ek concrete rule, time-boxed trial, numbers, aur result mein sceptic ka comfort. Ye S2 ki tarah ek **half-win** hai: Kabir ka middle path jeeta, par ban wale ka concern hi rule ki neev hai.

::: tip
Agar tumhari team ne tumhari baat **nahi** maani (jaise, ban lag gaya ya bina guardrails ke adoption ho gaya), woh bhi achhi story ho sakti hai, bas "commit" wala hissa saaf ho: "We went with a full ban. I disagreed, but I followed it, and three months later I brought data from another team's pilot when we revisited it." Disagree and commit mein commit ka saboot chahiye.
:::

## Juniors jo AI pe zyada depend karte hain: mentoring

Ye sawaal ab mentoring family ka sabse common naya roop hai: **"How would you help a junior engineer who relies too much on AI?"** Ise hypothetical ki tarah answer karo, par ek real habit se anchor karo.

### Signs: kaise pata chalta hai

| Sign | Kaisa dikhta hai |
|---|---|
| Apna PR explain nahi kar paata | "Ye line kya karti hai?" pe "AI ne aise likha tha" |
| Tests code ka behaviour assert karte hain, requirement nahi | Test bug ko bhi "expected" maan leta hai |
| AI atak gaya toh khud bhi atak gaya | Ek bug pe ghanton prompt badalta hai, debugger kabhi nahi kholta |
| PRs bade aur "polished" par shallow | 600 lines, saaf comments, par edge cases gayab |
| Basic sawaalon pe atakna | Jo concepts roz use ho rahe hain unka "kyun" nahi pata |

### Kya karna hai (aur kya nahi)

- **Ban mat karo**, sharm mat dilao. Tool problem nahi hai; seekhne ka tareeka problem hai.
- **"Explain your diff" 1:1s**: review mein ek-do lines pe "walk me through this" poochho. Ye test nahi, aadat hai.
- **Pehle khud, phir AI**: naye concept pe pehla draft khud likhe, phir AI se compare kare aur farak samjhe.
- **AI ko teacher banao, ghost-writer nahi**: "explain why", "what are the alternatives", "quiz me" wale prompts sikhao.
- **Pairing jahan woh drive kare**: S5 wali habit ([beh-04](#/topic/beh-04)): "they drove, I asked questions". AI ke saath bhi wahi: prompt woh likhe, verification ka sawaal tum poochho ("how will you know it's right?").
- **Tests ki expectations khud likhwao**: S11 ka sabak juniors ke liye sabse useful hai: jo AI code likhe, wahi uski correctness define na kare.
- **Debugging bina AI ke kabhi kabhi**: incidents aur interviews mein assistant nahi hota.

::: note
**Current as of Dec 2026** (docs/ai-facts.md, R30): Anthropic ki ek RCT (Jan 2026) mein 52 zyada tar junior engineers ne ek nayi async library seekhi. AI group lagbhag 2 minute tez tha (significant nahi), par follow-up quiz mein **50% vs 67%** pe raha, aur sabse bada gap **debugging** sawaalon pe tha. Jinhone AI se explanations aur concepts poochhe unke scores bane rahe; jinhone poora kaam delegate kiya unke nahi. Ye ek study hai, poora sach nahi, par mentoring jawab mein "AI as a tutor, not a ghost-writer" ke liye achha context hai.
:::

### Sample answer

```text
First I'd check that it's actually a problem, not just a different way of working. The signs
I'd look for: they can't explain their own diff, their tests assert whatever the code does,
or they get stuck whenever the assistant does.

If it is, I wouldn't ban the tool; that just moves the problem out of sight. I'd change how
they use it. In reviews I'd pick one or two lines and ask them to walk me through them, as a
habit, not a test. For anything new to them, I'd ask them to write a first version themselves
and then use the AI to compare and explain. And I'd pair with them where they drive and I
ask "how will you know it's right?"

That's close to how I onboarded two freshers on my team: a clear path, pairing twice a week
where they drove and I asked questions. Both shipped to production in week three. With AI in
the picture, the one rule I'd add is that they write the test expectations themselves. On my
own team, an AI-written refund split passed all the tests the AI wrote for it and was still
wrong; that's the lesson I'd want a junior to learn early, from a story rather than from an
incident.
```

Kyun kaam karta hai: pehle diagnose ("check that it's actually a problem"), phir specific actions, phir **real anchor** (S5 aur S11), "I would" ko sachchi habits se joda.

## AI productivity ko honestly measure karna

**"Has AI made you more productive? By how much?"** Ye sawaal tumhari **intellectual honesty** ka test hai. Bada number bolna aasaan hai; interviewer jaanta hai ki feel aur measurement alag hote hain.

::: note
**Current as of Dec 2026** (docs/ai-facts.md, R25, R26, R27, R28, R29):

- **METR RCT (Jul 2025)**: 16 experienced open-source developers, apne repos ke 246 real issues; AI ke saath **19% zyada time** laga, jabki woh baad mein bhi maan rahe the ki AI ne 20% tez kiya. METR khud ab kehta hai ki ye results "no longer reflect the current impact of AI models". Feb 2026 ka follow-up speedup ki taraf ishara karta hai par METR ke shabdon mein "only very weak evidence"; May 2026 survey mein log median **3x speed** self-report karte hain.
- **Google DORA 2025** (lagbhag 5,000 respondents): 90% kaam pe AI use karte hain; AI adoption ka throughput se positive par delivery **stability** se negative rishta; "AI doesn't fix a team; it amplifies what's already there".
- **Stack Overflow 2025**: sabse badi frustration (66%) "AI solutions that are almost right, but not quite"; 45% kehte hain AI code debug karna zyada time leta hai. **2026**: 48% AI pe tabhi bharosa karte hain jab jawab aasaani se validate ho sake.
:::

Sabak (numbers badlenge, ye nahi):

1. **Feel ≠ measured.** Typing tez hoti hai, isliye tez lagta hai; review, debugging aur almost-right theek karne ka time feel nahi hota.
2. **Apni team pe naapo**, survey pe nahi.
3. **Galat metrics se bacho.**

| Metric | Useful? | Kyun |
|---|---|---|
| Lines of code generated, % suggestions accepted | Nahi | Zyada lines achhi cheez nahi; accepted ≠ correct |
| "Feels faster" survey | Thoda | Mood batata hai, speed nahi |
| Ticket se merge tak cycle time (same type ke kaam pe) | Haan | Review aur rework bhi andar hai |
| PR review time, PR size | Haan | AI bade PRs banata hai toh review slow ho sakta hai |
| Revert / rollback rate, escaped bugs | Haan | Speed ke saath stability gir rahi hai ya nahi |
| Rework: kitne PRs ko dobara kholna pada | Haan | Almost-right ka asli cost |

### Sample answer

```text
Honestly, it depends on the task, and I try not to trust my own feeling about it.

For tests, boilerplate and understanding unfamiliar code, it clearly saves me time; I'd say
noticeably, but I haven't measured it in a controlled way, so I won't give you a percentage.
For complex changes the saving is much smaller, because I spend more time reviewing an
AI-written diff than I would reading my own, and sometimes a long back-and-forth costs more
than writing it myself.

On the team level we look at cycle time and revert rate rather than impressions. The one
number I'm confident about is from our payments module: over six weeks, 31 AI-assisted PRs
with our invariant-test rule, two issues caught before review and no money-related reverts.
That tells me we got the speed without losing stability, which is what I care about.
```

::: interview
**"Just give me a number."** Kuch interviewers push karte hain. Number gadho mat; range aur uski kamzori dono bolo: **"If you want my gut feel, maybe 20 to 30 percent on test-heavy work and close to zero on tricky changes. But that's a feeling, and studies have found people overestimate this, so I'd want cycle-time data before I'd put it in a plan."** Ye answer number deta bhi hai aur tumhari honesty bhi bachaata hai. Bas wahi "gut feel" bolo jo sach mein tumhara hai.
:::

## Amazon LPs aur Googleyness se mapping

AI-era sawaal purane principles ke naye kapde hain. Mapping:

| AI-era sawaal | Amazon LP (primary) | Secondary | Google G&L theme | Kabir ki story |
|---|---|---|---|---|
| "How do you use AI in your work?" | Learn and Be Curious | Insist on the Highest Standards | Bias to action, learning | Workflow answer + S11 |
| "A time AI got something wrong" | Insist on the Highest Standards | Dive Deep | Doing the right thing | **S11** |
| "Who's responsible for AI-written code?" | Ownership | Earn Trust | Doing the right thing, humility | Principle + S11, S3 |
| "How do you review AI-written PRs?" | Insist on the Highest Standards | Earn Trust | Collaboration | S11 ka team rule |
| "What would you never put into an AI tool?" | Success and Scale Bring Broad Responsibility | Earn Trust | Doing the right thing | Rules + honest bridge |
| "Disagreed with your team about AI adoption" | Have Backbone; Disagree and Commit | Earn Trust, Are Right, A Lot | Challenging the status quo, collaboration | S11 retro |
| "Junior who over-relies on AI" | Hire and Develop the Best | Ownership | Helping others grow | Hypothetical + S5, S11 |
| "Has AI made you more productive?" | Are Right, A Lot | Dive Deep | Intellectual humility | Honest measurement |
| "How do you keep up with AI?" | Learn and Be Curious | Think Big | Growth, curiosity | Kya seekha, kaise verify kiya |

### S11 coverage matrix mein

[beh-04](#/topic/beh-04) ke LP matrix mein S11 ka column (P = primary, s = secondary):

| LP | S11 |
|---|---|
| Insist on the Highest Standards | P |
| Ownership | P |
| Dive Deep | s |
| Learn and Be Curious | s |
| Earn Trust | s |
| Have Backbone; Disagree and Commit | s |

Kya badla: "Insist on the Highest Standards" ko ab S9 ke alawa doosri primary story mil gayi, aur "Learn and Be Curious" ko S3 ke baad ek aur angle. Matrix ke purane gaps (Success and Scale, Earth's Best Employer, feedback story) S11 se nahi bharte; unke liye abhi bhi mining chahiye. S11 ko "Success and Scale" pe khinchna (data privacy angle) tabhi theek hai jab story mein sach mein data ka sawaal ho; yahan nahi hai.

::: interview
**Googleyness angle**: G&L mein "intellectual humility" ka AI version ye hai ki tum AI ka faayda **aur** apni galti dono maan sako. S11 ka "What I'd do differently" (invariant test **pehle** likhna chahiye tha, diff dekh ke shak hone ke baad nahi) isi liye card pe hai: story ka hero bhi ek cheez behtar kar sakta tha. Interviewer poochhe "what would you do differently?" toh "nothing, I caught it" kabhi mat bolo.
:::

## AI-era hypotheticals: quick bank

[beh-03](#/topic/beh-03) ka 5-step framework har ek pe lagta hai; yahan har ek ka core funda:

| Sawaal | Funda |
|---|---|
| "Your manager wants the team to use AI to ship 2x faster. You think quality will drop." | Goal se agree, guardrails propose (tests, review, no prod access), pilot ke metrics mein stability bhi (revert rate), data se decide |
| "An AI agent opened a PR that touches CI config and deletes a failing test." | Merge nahi; test kyun fail ho raha tha woh pehle; CI config aur tests ke changes pe extra review rule ([ai-05](#/topic/ai-05)) |
| "A teammate's AI-written PR is huge and you don't have time to review it properly." | Approve mat karo "looks good" pe; chhote PRs maango ya review time plan karo; skim karke approve karna ownership share karke chhodna hai |
| "Product wants to put an LLM feature in front of customers next week, without evals." | Risk specific karo (galat jawab, data leak, cost); minimum: chhota golden set, guardrails, fallback, limited rollout. Detail AI Engineering track mein |
| "You find out a colleague used an unapproved AI tool on customer data last month." | Private baat, policy ke hisaab se report (ye data incident hai), blame nahi, system fix (redaction, approved tool aasaan) |
| "The interviewer allows AI in this round. How will you use it?" | Plan pehle, narrow prompts, har suggestion verify, bolte hue kaam ([ai-03](#/topic/ai-03)) |
| "Would you hire someone who doesn't use AI at all?" | Haan, agar unka kaam aur seekhne ki ichchha achhi hai; tool sikhaaya ja sakta hai, judgement mushkil se |
| "AI will replace engineers, so why should we invest in you?" | Philosophy nahi, apna kaam: specs, judgement, review, ownership, production; S11 jaisa example jahan judgement ne farak daala |

## Interviewer se AI ke baare mein sawaal

AI policy ke baare mein sawaal poochhna ab ek achha signal hai: dikhta hai ki tum tool aur uski zimmedaari dono ke baare mein sochte ho. Bas tone **curious** ho, judgemental nahi.

| Round | Acche sawaal (English) |
|---|---|
| Hiring manager | "How does the team use AI tools today, and what are the rules around them?" / "How do you review AI-assisted changes, especially on critical paths?" / "Has AI changed what you expect from an engineer at this level?" |
| Peer engineer | "What's one place AI tools have really helped your team, and one place they haven't?" / "Do you have a policy on what can go into prompts?" |
| Senior leader | "How is the company thinking about AI in the product versus in engineering workflows?" / "How do you measure whether AI tools are actually helping?" |
| Recruiter (round se pehle) | "Is AI assistance allowed in any of the rounds? If so, which tool, and what's allowed?" |

**Bure sawaal**:

- "Will I be allowed to use AI for everything?" (sunne mein lagta hai tum kaam se bachna chahte ho)
- "Are you going to replace engineers with AI?" (interviewer ko awkward karta hai, aur woh jawab de bhi nahi sakta)
- "Why don't you use [tool X]? Everyone uses it." (judgemental)

::: warn
**Interview ke andar AI ke rules** alag cheez hain. Jab tak recruiter ya interviewer likh ke na bole, behavioral round mein koi AI helper, notes generator ya second screen nahi ([beh-02](#/topic/beh-02), [beh-03](#/topic/beh-03)). AI-assisted coding rounds ke rules round ke hisaab se alag hain ([ai-01](#/topic/ai-01)). Doubt ho toh shuru mein poochho; "mujhe laga allowed hai" ka koi bachaav nahi.
:::

## Red flags

| Red flag | Kaisa sunaai deta hai | Kyun fail | Fix |
|---|---|---|---|
| **Blame the tool** | "The AI generated bad code", "the assistant should have handled it" | Ownership zero | "I merged it; I missed X; now I check Y" |
| **Unmeasured hype** | "10x", "AI writes 80% of my code" | Honesty aur judgement dono pe shak | Task-wise honest answer + team metrics |
| **Proud refusal** | "I never use AI, I don't trust it" (bina policy ke) | Seekhne se katraana, rigidity | Policy ho toh woh bolo; warna kahan use karoge, kaise verify karoge |
| **Data carelessness** | "I just paste the logs into ChatGPT", hasi mein leak ki kahani | Earn Trust aur broad responsibility fail | Approved tools, redaction, kabhi secrets/PII nahi |
| **Can't explain own work** | Follow-up pe "the AI wrote that part" | Seedha "is engineer ne ye kiya hi nahi" | Har cheez jo tum bolte ho, uska "kyun" pata ho |
| **Fabricated AI story** | Generic "AI ne bug daala, maine pakda" bina method, numbers ya detail ke | Doosre follow-up pe toot-ta hai | Sirf sachchi story; nahi hai toh honest bridge |
| **AI-virodhi ya AI-bhakt extreme** | "Ban it" ya "use it for everything" | Judgement ki kami | "Where it helps, where it doesn't, and how I check" |
| **Interview mein chhupa AI use** | Second screen, live transcription helper | Disqualification, aur trust khatam | Rules poochho, follow karo |
| **Junior-shaming** | "Juniors today can't code without ChatGPT" | Hire and Develop fail, arrogance | Diagnose, specific help, real anchor |

## 3 shaam ka prep plan

| Shaam | Kaam | Output |
|---|---|---|
| 1 | Apna asli AI usage likho: kaunse tasks, kaunsa tool (approved?), workflow, verification habits, kya kabhi delegate nahi karte. Company ki AI policy ka gist (document nahi) | "How do you use AI?" ka 2-minute aur 30-second jawab |
| 2 | Mining prompts (upar) se apni AI-catch story dhoondho, S11 ke template mein card bharo: numbers verify, follow-ups, "what I'd do differently". Coverage matrix mein column jodo | Ek naya card + matrix update |
| 3 | Hypotheticals bank ke 8 sawaal out loud, har ek real story se anchor. Productivity ka honest jawab. Interviewer ke liye 3 AI sawaal. Record karo, suno | Recordings + sawaal list |

## Quick recap

- AI-era sawaal naye principles nahi, purane principles (standards, ownership, conflict, mentoring, data) ki **nayi setting** hain. Ek achhi AI-catch story + ek saaf workflow answer kaafi hai.
- Interviewer do darr test karta hai: **AI-blind** (seekhne se katraana) aur **AI-autopilot** (bina review merge, data leak, apna PR explain na kar paana). Doosra zyada khatarnaak hai.
- **"How do you use AI?"** ka shape: kahan → workflow → verification → kya kabhi delegate nahi → ek real example → honest impact. Hype, proud refusal aur vague, teeno kamzor.
- **Kabhi delegate nahi**: "correct" ki definition, money/security bina apne invariant tests ke, production operations, secrets aur customer data, apne shabd (postmortem, rationale), seekhna.
- **S11 (paise rounding)**: AI ka refund split, 9 green tests, per-line rounding; diff se shak + property test (10,000 orders, ~13% off by 1–3 paise); Kabir ka largest-remainder rewrite (0 failures in 100,000); same sprint, month 1 mein 0 mismatches; retro mein ban vs "kuch mat badlo" ke beech invariant-test rule, 6-week trial (31 PRs, 2 caught, 0 reverts). Learning: same AI ke tests same blind spot.
- **"The AI wrote it" kabhi jawab nahi**: tool ka on-call nahi hota. AI ka zikr sabak ho toh karo, bahaana kabhi nahi. Reviewer bhi co-owner hai.
- **Data**: unapproved tool mein kuch confidential nahi; approved mein bhi secrets aur customer data nahi; logs redact karo; agent ke paas prod credentials nahi. Teammate ka leak: private, report per policy, blame nahi, system fix.
- **Adoption disagreement**: S2 pattern: dono ka sahi point, ek rule jo dono ka jawab ho, time-boxed trial with data, phir commit.
- **Mentoring**: ban nahi, diagnose; "explain your diff", pehle khud phir AI, AI as tutor, test expectations khud; S5 se anchor.
- **Productivity**: feel ≠ measured; cycle time, review time, revert rate, rework; "just give me a number" pe gut-feel range + uski kamzori.
- Interviewer se AI policy ke curious sawaal poochho; interview ke andar AI sirf jab explicitly allowed.

::: card
@q Interviewer "How do you use AI in your work?" kyun poochta hai? Kya sun raha hai?
@a Do darr test karta hai: AI-blind (tools se katraana, seekhne se bachna) aur AI-autopilot (bina review merge, data paste karna, apna PR explain na kar paana). Sunta hai: specificity (kaunse kaam, ek real example), verification (diff, build, tests), judgement (kahan use nahi), ownership, speed pe honesty, aur data hygiene (approved tools, secrets/PII kabhi nahi).
:::

::: card
@q "How do you use AI?" ke strong jawab ke chhe hisse kya hain?
@a Kahan use karte ho (task types) → workflow (acceptance criteria khud, chhote steps) → verification (poora diff, build khud, money/security/test changes pe sakht) → kya kabhi delegate nahi karte → ek real example (ideally jahan AI ki galti pakdi) → honest impact (kahan bachta hai, kahan nahi, kaise naapte ho). Example ke bina jawab sirf claims hai.
:::

::: card
@q "How do you use AI?" ke teen kamzor jawab kaunse hain?
@a Hype ("80% code AI likhta hai, 10x productive": bina measurement, review gayab). Proud refusal ("I don't trust AI, sab khud likhta hoon": seekhne se katraana; agar company policy hai toh woh fact ki tarah bolo). Vague ("ChatGPT sometimes, very helpful": koi workflow, verification ya example nahi, aur public chatbot mein logs ka shak).
:::

::: card
@q Kya cheezein tum AI ko kabhi delegate nahi karte?
@a "Correct" ki definition (acceptance criteria, test expectations), money/auth/security logic bina apne invariant tests ke, production operations (prod migrations, credentials, rollbacks), secrets aur customer data kisi unapproved tool mein, apne shabd (postmortem, design rationale, review replies), aur kuch naya seekhna (pehle khud, phir AI se explain).
:::

::: card
@q S11 (paise rounding) 30 second mein sunao.
@a Partial refunds mein AI assistant ne order-level coupon ko lines mein baantne ka code likha; uske 9 tests green the. Diff mein dikha ki har line ka share alag se round hota hai aur sum coupon ke barabar hone ki koi guarantee nahi; tests sirf even amounts pe the. Kabir ke property test (10,000 orders) mein ~13% 1–3 paise off nikle, jo finance ke exact-match reconciliation ko todta. Kabir ne largest-remainder allocation khud likha, same sprint mein ship, month 1 mein 0 mismatches, aur team ne AI-assisted money code ke liye invariant-test rule apnaaya.
:::

::: card
@q S11 mein bug pakadne ke do layers kya the, aur dono kyun zaroori hain?
@a Pehla: review mein shak. Kisi bhi split ka invariant hai "parts add up to the whole", aur code mein woh line thi hi nahi; AI ke tests sab even amounts pe the. Doosra: proof. Property test, 10,000 realistic orders, 1,312 fail. Sirf shak luck jaisa lagta hai, sirf "test fail hua" method nahi dikhata. Dono milke repeatable habit dikhte hain.
:::

::: card
@q S11 ka sabse important sabak ek line mein kya hai?
@a "Tests written by the same AI share its blind spots; for money, the invariant comes from a human." Jo AI code likhta hai, agar wahi tests ki expectations bhi likhe, toh dono ek hi galat assumption pe khade hote hain. Isliye correctness ki definition (invariants, edge cases) insaan likhe.
:::

::: card
@q S11 mein ~650 exceptions a day ka number kaise defend karoge?
@a Expected ~5,000 partial refunds/day × generated orders pe ~13% failure rate. Khud bolo ki ye estimate hai, real orders ka data nahi, isliye "order of magnitude" ki tarah lo. Confidential ho toh "hundreds a day" bolo. Number badha-chadha ke ya bina method ke bologe toh poori story pe shak aata hai.
:::

::: card
@q AI-written code ne bug daala. "The AI wrote it" kyun kabhi jawab nahi hai?
@a Tool ka on-call nahi hota. PR pe naam tumhara, merge tumne kiya, toh code tumhara, draft kisi ne bhi likha ho. Strong jawab: "I merged it, I missed X, now I check Y." AI ka zikr tab karo jab woh sabak ho (jaise S11 mein AI ke tests ka blind spot), bahaane ki tarah kabhi nahi. Postmortem mein bhi root cause "AI" nahi, "humare process ne kyun jaane diya" hota hai.
:::

::: card
@q Teammate ka mostly AI-generated PR kaise review karte ho?
@a Same bar jaise kisi bhi PR pe; author owner hai. Agar woh apna diff explain nahi kar paata toh pehli (friendly) baatcheet wahi. Zyada dhyan: existing tests ke changes (green karne ke liye test kamzor karna), naye dependencies (non-existent packages), error handling (swallowed exceptions), money/auth/concurrency pe failing-capable test. Aur poochho ki change chhota ho sakta hai kya. Disclosure review ka focus batata hai, insaan pe trust nahi.
:::

::: card
@q Kya cheezein kabhi kisi unapproved AI tool mein paste nahi karte?
@a Secrets (keys, passwords, tokens, `.env`), customer data/PII, proprietary code (jab tak tool approved na ho), internal documents (postmortems, roadmaps, financials), production logs as-is (pehle redact), aur interview content (NDA). Approved tool mein bhi secrets aur customer data nahi, aur sirf utna jitna kaam ke liye chahiye; real data ki jagah fake data.
:::

::: card
@q Teammate production log (customer phone numbers ke saath) public chatbot mein paste kar raha hai. Kya karoge?
@a Order: ab rokna, privately aur bina lecture. Phir policy dekho: ye aksar data incident hai jo security/privacy team tak jaana chahiye; teammate ko khud report karne ko encourage karo, saath chalne ka offer do, warna batake khud report karo. Blame nahi. Phir system fix: source pe masking, approved tool aasaan, onboarding mein note. LPs: Earn Trust, Success and Scale, Ownership.
:::

::: card
@q Company AI tools ban karti hai aur tumhe lagta hai woh madad karenge. Kya karoge?
@a Policy poori follow karo: ban ke peeche contracts, IP ya security review jaisi wajahein ho sakti hain, aur personal tool chupke se use karna trust todta hai. Phir sahi channel se case banao: policy owner ke concerns samjho, approved enterprise tool ke saath chhota pilot propose karo (non-sensitive repo, rules, ek mahine ke metrics). Phir bhi na ho toh disagree and commit.
:::

::: card
@q Team AI adoption pe bati hui hai (ban vs sab kuch AI). Disagreement kaise handle karoge?
@a S2 ka pattern: har side se unka concern poochho, dono ka sahi point maano, ek rule propose karo jo dono ka jawab ho (S11 mein: money code ke liye human-written invariant test + PR disclosure), time-boxed trial with metrics (6 hafte: 31 PRs, 2 caught, 0 reverts), data se decide, phir commit. Koi villain nahi; result mein sceptic ka comfort bhi batao.
:::

::: card
@q Junior jo AI pe zyada depend karta hai, use kaise mentor karoge?
@a Pehle diagnose: apna diff explain nahi kar paata, tests code ka behaviour assert karte hain, AI atka toh woh bhi atka. Phir: ban ya sharm nahi; review mein "walk me through this" ki aadat; naye concept pe pehle khud likho phir AI se compare; AI ko tutor ki tarah ("explain why", "quiz me"); pairing jahan woh drive kare (S5); test expectations khud likhein (S11 ka sabak); kabhi kabhi bina AI debugging.
:::

::: card
@q "Has AI made you more productive? By how much?" ka honest jawab kaisa hota hai?
@a Task-wise: tests/boilerplate/unfamiliar code pe clearly time bachta hai, complex changes pe kam kyunki review lamba hota hai. Bina measurement percentage mat do. Team level pe cycle time, review time, revert rate, rework dekho, lines generated ya accepted suggestions nahi. Push ho toh gut-feel range do aur saath mein bolo ki ye feeling hai aur studies mein log ise overestimate karte paaye gaye.
:::

::: card
@q AI-era sawaal kaunse Amazon LPs se map hote hain?
@a Wrong output / AI PR review → Insist on the Highest Standards (+ Dive Deep). Responsibility → Ownership, Earn Trust. Data/privacy → Success and Scale Bring Broad Responsibility, Earn Trust. Adoption disagreement → Have Backbone; Disagree and Commit. Junior mentoring → Hire and Develop the Best. Productivity → Are Right, A Lot. Usage aur keeping up → Learn and Be Curious. Google side: doing the right thing, intellectual humility, collaboration.
:::

::: card
@q Interviewer se AI ke baare mein kaunse sawaal poochh sakte ho, aur kaunse avoid karo?
@a Achhe (curious tone): "How does the team use AI tools today, and what are the rules?", "How do you review AI-assisted changes on critical paths?", "How do you measure whether AI tools help?", recruiter se "Is AI allowed in any round?". Avoid: "Can I use AI for everything?", "Will you replace engineers with AI?", "Why don't you use tool X?".
:::

::: card
@q AI-era behavioral answers ke sabse bade red flags kaunse hain?
@a Tool ko blame ("the AI generated bad code"), bina measurement hype ("10x"), bina policy ke proud refusal, data carelessness (logs paste karna, leak pe hasi), apna kaam explain na kar paana ("AI ne woh part likha"), bani hui generic AI story, extreme positions (ban ya sab kuch AI), interview mein chhupa AI use, aur juniors ka mazaak.
:::

::: quiz
@q Ek candidate "How do you use AI in your work?" pe kehta hai: "AI writes about 80% of my code now and I'm easily 10x more productive." Is jawab ki sabse badi kamzori kya hai?
@options
- Numbers bina measurement ke hain aur review ya verification ka koi zikr nahi, jo "AI-autopilot" jaisa sunaai deta hai
- Usne tool ka brand naam nahi liya
- 80% bahut kam hai; strong candidates 95% bolte hain
- Use AI ka zikr hi nahi karna chahiye tha, behavioral round mein ye topic off-limits hai
@answer 1
@explain "80%" aur "10x" pehle follow-up ("how did you measure that?") pe toot jaate hain, aur jawab mein verification ka koi practice nahi hai. Brand naam se kuch fark nahi padta, bada percentage aur bura hota, aur pichhle kaam mein AI use ke baare mein baat karna ek normal, commonly reported sawaal hai.
:::

::: quiz
@q S11 mein AI ke likhe 9 unit tests green the, phir bhi bug tha. Iska sabse sahi kaaran kya hai?
@options
- BigDecimal ki jagah double use hua tha
- Tests mein assertions galat syntax mein the
- AI ke tests sirf even amounts use karte the, toh per-line rounding ka gap kabhi dikh hi nahi sakta tha; code aur tests ka blind spot same tha
- Tests run hi nahi hue the, CI band tha
@answer 3
@explain Code ne BigDecimal aur explicit rounding mode sahi use kiye the; galti invariant mein thi (shares ka sum coupon ke barabar ho). AI ke saare tests aise amounts pe the jo barabar bant jaate hain, isliye green the. Isi wajah se S11 ki learning hai ki correctness ki definition insaan likhe.
:::

::: quiz
@q Postmortem mein ek teammate kehta hai: "Root cause: the AI generated a bad query." Facilitator ke taur pe sabse achha agla step kya hai?
@options
- Ise root cause maan lo aur action item rakho "AI tools ka use band"
- Teammate ko sabke saamne bolo ki galti uski hai, AI ki nahi
- Postmortem band karo; AI bugs ka koi fix nahi hota
- Blameless rakho par discussion ko process pe le jao: review ne kya dekha, kaunsa test pakadta, woh test kyun nahi tha
@answer 4
@explain "AI did it" se koi fix nahi nikalta, kyunki tool ka galat suggestion dena expected hai; sawaal ye hai ki process ne use kyun jaane diya. Public blame blameless culture todta hai, blanket ban data ke bina overreaction hai, aur "fix nahi hota" ownership chhodna hai.
:::

::: quiz
@q Tumhe dikhta hai ki ek teammate customer phone numbers wala production log ek public chatbot mein paste kar raha hai. Sabse achha pehla kadam kya hai?
@options
- Kuch mat karo, ye unki zimmedaari hai
- Usi waqt privately rok do, phir policy ke hisaab se report karwao (ideally unke saath), aur baad mein redaction jaisa system fix push karo
- Team channel mein sabke saamne bata do taaki sab seekhein
- Seedha manager ko email karo bina teammate se baat kiye
@answer 2
@explain Turant rokna nuksaan kam karta hai, private rakhna trust bachaata hai, aur report karna zaroori hai kyunki ye aksar data incident hota hai. Ignore karna broad responsibility fail karta hai, public shaming Earn Trust todti hai, aur bina baat kiye escalate karna peeth peeche jaane jaisa lagta hai.
:::

::: quiz
@q "Has AI made you more productive?" ke liye kaunsa metric team level pe **sabse kam** useful hai?
@options
- Ticket se merge tak cycle time, same tarah ke kaam pe
- Revert / rollback rate
- Accepted AI suggestions ka percentage
- Kitne PRs ko rework ke liye dobara kholna pada
@answer 3
@explain Accepted suggestion correct hona zaroori nahi, aur review, debugging, rework ka time usme dikhta hi nahi. Cycle time poore flow ko naapta hai, revert rate stability, aur rework almost-right code ka asli cost dikhata hai.
:::

::: quiz
@q S11 ke retro mein ek teammate payments code mein AI ban chahta tha aur doosra kuch nahi badalna chahta tha. Kabir ke approach ko kaunsa LP sabse primary taur pe dikhata hai?
@options
- Frugality
- Have Backbone; Disagree and Commit
- Think Big
- Customer Obsession
@answer 2
@explain Kabir ne dono positions se khule mein disagree kiya, dono ka sahi point maana, ek middle-path rule propose kiya aur data se decide karwaya: ye Have Backbone ka core hai (Earn Trust secondary). Frugality, Think Big aur Customer Obsession is retro ke main signal nahi hain.
:::

::: quiz
@q Interviewer poochhta hai: "Have you ever seen a data leak through an AI tool?" Tumne kabhi nahi dekha. Sabse achha jawab kya hai?
@options
- Kisi purane colleague ki ek leak story bana ke sunaao taaki jawab strong lage
- "No." aur ruk jao
- Ye bolo ki tumhari company mein AI tools allowed hi nahi, chahe allowed hon
- Sach bolo ki leak nahi dekha, aur closest real cheez batao (jaise poora log paste karne se pehle khud ko rokna, ab redact karne ki aadat) aur team ka rule
@answer 4
@explain Honest bridge sach rehta hai aur phir bhi habit dikhata hai. Bani hui story follow-ups pe toot-ti hai aur is topic pe interviewer details se verify kar sakta hai; sirf "No" ek mauka gawaata hai; aur policy ke baare mein jhooth fabrication hai.
:::

::: quiz
@q Ek junior apne PR ki lines explain nahi kar paata aur kehta hai "AI ne aise likha tha". Mentor ke taur pe sabse achha approach kya hai?
@options
- Team mein uske liye AI tools ban karwa do
- Review mein ek-do lines pe "walk me through this" ki aadat, naye concepts pe pehle khud likhna phir AI se compare, aur test expectations khud likhwana
- Kuch mat bolo; output chal raha hai toh theek hai
- Uska PR sabke saamne example ki tarah dikhao taaki baaki log seekhein
@answer 2
@explain Ban problem ko chhupa deta hai aur public example sharm dilaata hai; dono Hire and Develop the Best ke khilaaf hain. Ignore karna seekhne ka gap badhne deta hai. "Explain your diff", pehle khud likhna aur test expectations khud likhna tool rakhte hue samajh banaate hain.
:::

::: quiz
@q S11 mein Kabir ne AI ka suggested fix ("difference last line pe daal do") kyun nahi liya?
@options
- Woh fix compile nahi hota tha
- Woh fix sum ko sahi nahi karta tha
- Woh fix bhi total sahi karta tha, par finance chahta tha ki har line apne exact share ke ek paise ke andar rahe, isliye largest remainder chuna gaya aur money logic Kabir ne khud likha
- Team ki policy thi ki AI ka koi bhi code merge nahi hoga
@answer 3
@explain Card mein Kabir khud kehta hai ki AI ka fix ek valid option tha: total sahi ho jaata. Par last line apne exact share se kuch paise door ja sakti thi, aur per-line credit note ke liye finance ne largest remainder prefer kiya. Team mein AI ban nahi tha; retro ne ban ki jagah invariant-test rule chuna.
:::

::: quiz
@q Behavioral round shuru hone se pehle tum notes ke liye ek AI helper second screen pe kholna chahte ho. Recruiter ne AI ke baare mein kuch nahi bola. Sahi kya hai?
@options
- Mat kholo; AI tabhi jab explicitly allowed ho, aur doubt ho toh pehle poochho
- Khol lo, behavioral round mein koi code nahi hota toh rules lagu nahi hote
- Khol lo par interviewer ko mat batao
- Sirf structure suggest karne wala tool chalega, answers toh tum khud bologe
@answer 1
@explain Companies ke reported rules interview mein outside AI assistance tab tak mana karte hain jab tak explicitly permitted na ho, aur round type ka koi exception nahi. "Sirf structure" bhi outside assistance hai, aur chhupa ke use karna disqualification aur trust dono ka risk hai.
:::
