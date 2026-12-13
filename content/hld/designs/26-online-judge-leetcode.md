# Design: Online Judge (LeetCode)

Online judge ek aisa system hai jahan **duniya bhar ke anjaan log apna code bhejte hain aur hum use apne servers pe chalate hain**. Ye sentence padh ke hi security wale log pareshan ho jaate hain, aur sahi bhi hai. Baaki design (problems ki list, submission history, leaderboard) normal CRUD jaisa hai. Asli interview teen jagah jeeta jaata hai: (1) untrusted code ko **safely** chalana, (2) seconds lene wale jobs ko **queue + worker pool** se handle karna, aur (3) contest shuru hote hi aane wale **spike** ko jhelna. Is chapter mein hum yahi teen cheezein gehraai se dekhenge, saath mein test-case storage, verdict delivery aur plagiarism.

Pehle ke chapters yahan kaam aayenge: queues [hld-18](#/topic/hld-18), idempotency [hld-17](#/topic/hld-17), rate limiting [hld-20](#/topic/hld-20), real-time delivery [hld-03](#/topic/hld-03) aur caching [hld-13](#/topic/hld-13).

## Problem and scope

Hum LeetCode jaisa platform bana rahe hain: user problem padhta hai, browser editor mein code likhta hai, **Run** (sample ya custom input pe) ya **Submit** (saare hidden test cases pe) dabata hai, aur kuch seconds mein verdict dekhta hai: Accepted, Wrong Answer, Time Limit Exceeded, wagairah. Weekly contests bhi hote hain jinme hazaaron log ek saath same problems solve karte hain aur live leaderboard dekhte hain.

Interviewer se ye clarifying questions poochho:

- **Kitni languages?** Maan lo ~15–20 (Java, C++, Python, JavaScript, Go...). Har language ka apna compiler/runtime image.
- **Problem style?** LeetCode style: user sirf ek function likhta hai (`class Solution`), hum driver code se input/output karte hain. Competitive style (stdin/stdout) bhi support karna hai? Maan lo dono, par LeetCode style primary.
- **Contests?** Haan, weekly contest, ~30–50 hazaar participants (approx), 90 minute, 4 problems, live leaderboard.
- **Verdict kitni jaldi?** Normal time pe p50 ~2–3 second, p99 under ~10–15 second. Contest peak pe thoda zyada chalega, par queue mein submission kabhi khona nahi chahiye.
- **Plagiarism?** Contest ke baad detect karna hai, high level pe.
- **Discuss forum, premium, editorials?** Out of scope.

## Requirements

### Functional

1. Problems browse karna (list, filter by difficulty/tag) aur ek problem ka statement dekhna.
2. **Run**: code ko sample ya custom input pe chalana aur output dikhana.
3. **Submit**: code ko saare hidden test cases pe chalana, verdict dena (AC, WA, TLE, MLE, RE, CE), runtime aur memory ke saath. Pehla failing test case (agar public ho) dikhana.
4. Submission history: user ki har problem ki purani submissions.
5. Contests: register, timer, contest-only problems jo start se pehle secret hain, live leaderboard, contest ke baad final ranking aur rating update.
6. Plagiarism detection (contest ke baad, offline).

### Non-functional

| Property | Target | Kyun |
|---|---|---|
| Security | Untrusted code host, network, doosre users ke data ya test cases tak kabhi na pahunche | Ye system ka **number 1** requirement hai |
| Verdict latency | p50 ~2–3 s, p99 < ~15 s (normal load) | User editor pe wait kar raha hai |
| Durability | Accepted submission kabhi lose na ho, har submission exactly ek final verdict paaye | Contest fairness, history |
| Fairness | Same code ko har baar lagbhag same runtime mile (TLE flaky na ho) | Galat TLE = user ka gussa |
| Availability | Problem pages aur submit API 99.9%+; judge kuch der slow ho sakta hai par down nahi | Contest ke beech outage = contest cancel |
| Leaderboard freshness | Kuch seconds ka lag theek hai | Live feel chahiye, strong consistency nahi |
| Scale | Contest start pe 5–10x spike | Neeche estimates |

### Out of scope

- Discuss forum, comments, editorial authoring tools.
- Payments / premium subscription.
- Mock interview product, company-tagged lists.
- Problem setter ka internal tool (test case generator, validator) sirf ek line mein.

## Back-of-the-envelope estimates

Saare numbers **approximate** hain, design decisions ke liye ([hld-07](#/topic/hld-07) style).

| Quantity | Assumption | Result |
|---|---|---|
| DAU | ~10 lakh (1M) daily active users | |
| Executions per user per day | ~3 Run + ~2 Submit | ~5M executions/day |
| Avg execution QPS | 5M / 10^5 s | **~50/s** |
| Normal peak | 3x average | **~150/s** |
| Contest | 40K users × ~20 runs+submits each in 90 min | ~8 lakh executions in 5,400 s ≈ 150/s avg |
| Contest burst | Pehle 15–20 minute mein easy problem pe 4–5x | **~600–800/s** |
| Design target | contest burst + normal traffic | **~1,000 executions/s** |

Ab asli number: **CPU**. Ek execution = compile (Java/C++ ka 1–2 s tak) + 50–100 test cases chalana. Average maan lo ~2 CPU-seconds per execution.

```text
CPU-seconds needed per second = 1,000 executions/s x 2 CPU-s = 2,000 cores busy
8-vCPU worker machine, ~80% usable  -> ~6 cores each -> ~330 machines at contest peak
Normal day: 150/s x 2 = 300 cores   -> ~50 machines
```

Isse do conclusions nikalte hain: (1) judge fleet **autoscale** honi chahiye, aur contest se pehle **pre-scale** (autoscaling 2,000 cores ko 2 minute mein nahi la sakti); (2) compile time bachaana (cache) seedha paisa bachaata hai.

Storage:

| Data | Math | Per year |
|---|---|---|
| Submissions (Submit only, Run persist nahi karte) | 2M/day × ~3 KB (code + metadata) = 6 GB/day | **~2 TB/year** |
| Run results | Redis/short TTL, 1 din | Negligible |
| Test cases | ~3,500 problems × ~10 MB avg (kuch bade, kuch chhote) | **~35 GB total** (puri set ek worker ki disk pe fit) |
| Problem statements | 3,500 × ~10 KB | ~35 MB, CDN/cache mein |

Write QPS (submissions table): 2M/day ≈ 25/s avg, contest peak ~500/s. Ye ek achhe Postgres primary ke liye bhi manageable hai. Matlab yahan DB bottleneck nahi hai; **compute (judge fleet) bottleneck hai**. Interview mein ye line zaroor bolo.

## API design

Auth: session cookie / JWT, gateway pe verify. Submit pe per-user rate limit ([hld-20](#/topic/hld-20)): e.g. ek user ke max 2–3 pending submissions, aur ek submit per kuch seconds.

```http
GET /api/v1/problems?difficulty=MEDIUM&tag=graph&cursor=eyJpZCI6MTIwfQ&limit=50
GET /api/v1/problems/{slug}
```

```http
POST /api/v1/submissions
Idempotency-Key: 6f1c2b9e-...      (client generates per click)
Content-Type: application/json

{
  "problemId": 1,
  "language": "java",
  "mode": "SUBMIT",                 // or "RUN"
  "code": "class Solution { ... }",
  "customInput": null,              // only for RUN
  "contestId": 412                  // optional
}
```

```http
HTTP/1.1 202 Accepted
{ "submissionId": "7301948812231680", "status": "QUEUED", "pollAfterMs": 800 }
```

`202 Accepted` kyunki kaam abhi hua nahi, sirf queue mein gaya. Double click ya network retry pe same `Idempotency-Key` aaya toh wahi `submissionId` wapas ([hld-17](#/topic/hld-17)): ek click = ek submission, contest penalty galat nahi lagegi.

```http
GET /api/v1/submissions/7301948812231680
```

```jsonc
{
  "submissionId": "7301948812231680",
  "status": "DONE",                  // QUEUED | COMPILING | RUNNING | DONE
  "verdict": "WRONG_ANSWER",
  "passed": 41, "total": 63,
  "runtimeMs": 12, "memoryKb": 44120,
  "failedCase": { "input": "[2,7,11,15]\n9", "expected": "[0,1]", "actual": "[1,0]" },
  "beatsRuntimePct": null
}
```

```http
GET /api/v1/users/me/submissions?problemId=1&cursor=...&limit=20
GET /api/v1/contests/412/leaderboard?page=3&size=25
GET /api/v1/contests/412/leaderboard/me
```

Optional push channel: `GET /api/v1/submissions/{id}/events` (SSE) ya ek WebSocket. Neeche deep dive mein dekhenge ki iski zaroorat kitni hai.

## Data model

| Store | Kya rakhta hai | Kyun |
|---|---|---|
| **Postgres** (problems, users, contests, submissions metadata) | Relational, chhota-medium volume, joins (contest × user × problem) | ~25–500 writes/s Postgres ke liye aaram se |
| **Object store (S3-like)** | Test cases, bade statements/images, archived code | Immutable files, sasta, versioned |
| **Redis** | Submission status (hot), Run results (TTL), contest leaderboard (sorted set), rate-limit counters | Fast, TTL, sorted sets |
| **Queue** (SQS / RabbitMQ jaisa work queue) | Execution jobs | Burst absorb, retries, priorities |

```sql
CREATE TABLE problems (
  id               BIGINT PRIMARY KEY,
  slug             TEXT UNIQUE NOT NULL,
  title            TEXT NOT NULL,
  difficulty       TEXT NOT NULL,          -- EASY | MEDIUM | HARD
  time_limit_ms    INT  NOT NULL,          -- base limit, per-language multiplier applied by judge
  memory_limit_mb  INT  NOT NULL,
  test_set_version INT  NOT NULL,          -- bump when test cases change
  checker          TEXT NOT NULL,          -- EXACT | FLOAT_1E6 | CUSTOM
  is_public        BOOLEAN NOT NULL        -- false for unreleased contest problems
);

CREATE TABLE submissions (
  id            BIGINT PRIMARY KEY,        -- Snowflake-style, time-ordered
  user_id       BIGINT NOT NULL,
  problem_id    BIGINT NOT NULL,
  contest_id    BIGINT,
  language      TEXT   NOT NULL,
  code          TEXT   NOT NULL,           -- capped at ~64 KB by the API
  status        TEXT   NOT NULL,           -- QUEUED | RUNNING | DONE
  verdict       TEXT,
  passed        INT, total INT,
  runtime_ms    INT, memory_kb INT,
  test_set_version INT,
  created_at    TIMESTAMPTZ NOT NULL,
  judged_at     TIMESTAMPTZ
);
CREATE INDEX idx_sub_user_problem ON submissions (user_id, problem_id, id DESC);
CREATE INDEX idx_sub_contest      ON submissions (contest_id, id) WHERE contest_id IS NOT NULL;
```

Test cases object store mein immutable layout ke saath:

```text
s3://judge-tests/{problemId}/v{testSetVersion}/manifest.json   (case list + SHA-256 per file)
s3://judge-tests/{problemId}/v{testSetVersion}/0001.in
s3://judge-tests/{problemId}/v{testSetVersion}/0001.out
```

Scale badhe toh `submissions` ko `user_id` pe shard karo ([hld-11](#/topic/hld-11)): sabse common query "meri submissions" hai. Contest ke queries ke liye contest service apna alag read model (Redis + `contest_scores` table) rakhti hai, toh cross-shard query nahi chahiye. Purani submissions (1 saal+) ka code object store mein archive kar sakte ho.

## High-level design

```mermaid
flowchart LR
    U[Browser editor] --> CDN["CDN (problem pages)"]
    U --> GW["API gateway (auth, rate limit)"]
    GW --> PS[Problem service]
    GW --> SS[Submission service]
    SS --> DB[("Postgres")]
    SS --> Q[["Job queues (contest / submit / run / rejudge)"]]
    Q --> W["Judge workers (sandboxed)"]
    T[("Test case store (S3)")] --> W
    W --> RQ[["Results queue"]]
    RQ --> RS[Result service]
    RS --> DB
    RS --> R[("Redis: status, leaderboard")]
    GW --> R
    RQ --> CS[Contest service]
    CS --> R
```

**Write path (Submit):**

1. Browser `POST /submissions` bhejta hai. Gateway auth check karta hai, per-user rate limit lagata hai.
2. Submission service idempotency key check karti hai, Snowflake id banati hai, `submissions` mein row `QUEUED` status ke saath likhti hai, Redis mein status `QUEUED` set karti hai.
3. Job (submissionId, problemId, language, testSetVersion, code ya code ka pointer) sahi queue mein jaata hai: contest submissions ki apni high-priority queue, Run ki alag, normal Submit ki alag, rejudge sabse low.
4. Client ko `202` + submissionId turant milta hai.
5. Ek judge worker job uthata hai, status `RUNNING` karta hai, test cases local disk cache se (ya S3 se) laata hai, sandbox mein compile karta hai, har test case chalata hai, verdict banata hai.
6. Worker result ko results queue pe publish karta hai aur job ko ack karta hai.
7. Result service DB row update karti hai (conditional: sirf agar abhi `DONE` nahi hai), Redis status update karti hai. Contest service usi result event se leaderboard update karti hai.

**Read path:**

1. Problem page: statement CDN / Redis cache se (public problems almost static hain).
2. Verdict: client `GET /submissions/{id}` poll karta hai; gateway/submission service pehle Redis se status padhti hai (DB tak shayad hi jaana pade).
3. Leaderboard: Redis sorted set se page, 5–10 second ke liye cached snapshot.

## Deep dives

### 1. Submission queue aur worker pool

**Async kyun?** Ek execution 1–10 second leta hai. Agar HTTP request thread usse block karke baithe, toh contest peak pe 1,000/s × 5 s = 5,000 threads sirf wait karte rahenge, aur judge slow hua toh API bhi gir jaayegi. Queue beech mein rakhne se API fast rehti hai, aur burst queue mein **jama** hota hai, judges apni speed se khaate hain ([hld-18](#/topic/hld-18)).

**Kaunsi queue?** Yahan semantics "job queue" wale chahiye: har message independent hai, koi ordering nahi chahiye, har job ka alag ack, retry, aur slow job doosre ko block na kare.

| Option | Fit | Dikkat |
|---|---|---|
| **Work queue** (SQS, RabbitMQ) | Per-message ack, visibility timeout, DLQ, priorities via separate queues | Replay/analytics ke liye nahi |
| Kafka | High throughput, replay | Partition ke andar ek slow job (10 s TLE) uske peeche ke jobs rokta hai (head-of-line blocking); per-message retry awkward |
| DB table as queue (`SELECT ... FOR UPDATE SKIP LOCKED`) | Simple, chhote scale pe theek | 1,000/s pe DB pe extra load |

Hum **work queue** chunte hain. Kafka ko results/events ke liye rakh sakte ho (analytics, leaderboard, plagiarism pipeline sab consume karein), jahan replay kaam ka hai.

**Priority lanes:** ek hi queue rakhoge toh rejudge ke 2 lakh jobs contest ke submissions ke aage aa jaayenge. Isliye alag queues: `contest` > `run` (user editor pe baitha hai) > `submit` > `rejudge`. Workers weighted polling karte hain (e.g. contest queue se pehle, khaali ho toh agla). Contest peak pe practice traffic ko jaan-boojh ke slow hone do (load shedding): banner "contest chal raha hai, practice verdicts slow ho sakte hain".

**Per-language pools:** har worker image mein 20 languages ke compilers daalne se image bahut bada hota hai aur warm-up mushkil. Common choice: per-language (ya language-group) pools, jaise `java-pool`, `cpp-pool`, `python-pool`, apni-apni queue ke saath. Java pool ko zyada memory chahiye, Python pool chhote containers pe chal jaata hai.

**At-least-once aur idempotency:** worker beech mein mar gaya (OOM, host reboot), toh visibility timeout ke baad job doosre worker ko milega. Matlab ek submission **do baar chal sakta hai**. Isliye result likhna idempotent hona chahiye:

```sql
UPDATE submissions
SET status = 'DONE', verdict = :v, runtime_ms = :rt, memory_kb = :mem, judged_at = now()
WHERE id = :id AND status <> 'DONE';     -- the first result wins, a duplicate is a no-op
```

Contest service bhi "pehli baar AC" ko submissionId se dedupe karti hai, taaki ek AC do baar score na de. Jo job 3 baar worker crash karaye (poison job), woh **DLQ** mein jaata hai aur user ko "Internal Error, rejudge hoga" dikhta hai, poora fleet crash-loop mein nahi phansta.

**Autoscaling:** CPU% se scale karna galat signal hai (workers hamesha busy dikhte hain). Sahi signal: **queue depth / oldest message ki age**. "Contest queue mein oldest job 5 s se purana" = aur workers laao. Aur contests scheduled hote hain, toh **scheduled pre-scaling**: start se 30 minute pehle fleet ko peak size pe le aao, images pull kar lo, test cases warm kar lo.

### 2. Secure sandboxing

Pehle threat model bolo, phir defense. User ka code ye sab kar sakta hai:

| Attack | Example | Defense |
|---|---|---|
| Infinite loop | `while(true){}` | CPU time limit + wall-clock timeout, process kill |
| Memory bomb | Bada array allocate | cgroup memory limit, OOM kill → MLE |
| Fork bomb | Thread/process spawn karte raho | cgroup `pids.max` limit |
| Disk fill | Bahut bada output ya file | Read-only root fs, chhota tmpfs, output size cap |
| Test case chori | Hidden `.out` files padhna | Expected output sandbox ke andar mount hi nahi; comparison bahar hota hai |
| Network | Answer download karna, crypto mining pool, internal services pe attack | Network namespace bina interface ke, aur VPC level pe egress block |
| Kernel exploit / escape | Syscall bug se host pe pahunchna | seccomp syscall filter, user-space kernel (gVisor) ya microVM (Firecracker) |
| Compiler attack | C++ template bomb, `#include "/dev/random"` | Compile bhi sandbox mein, compile ka bhi time/memory limit |

**Isolation ke levels** (kamzor se mazboot):

| Technique | Kaise isolate karta hai | Overhead | Comment |
|---|---|---|---|
| Plain process + `setrlimit` + seccomp | Same kernel, sirf limits | Sabse kam | Purane judges; ek kernel bug = escape |
| nsjail / isolate jaise tools | Linux namespaces + cgroups + seccomp | Kam | Competitive programming judges mein common |
| Container (Docker/runc) | Namespaces + cgroups, shared host kernel | Kam | Default config akele untrusted code ke liye kaafi nahi maana jaata |
| **gVisor** | User-space "kernel" jo app ke syscalls intercept karke khud handle karta hai; host kernel ka attack surface chhota | Syscall-heavy code pe kuch slowdown | Container jaisa UX, zyada mazboot boundary |
| **Firecracker microVM** | Hardware virtualization (KVM), har job ka apna guest kernel | Boot fast (fraction of a second), memory overhead thoda | Serverless platforms isi tarah ki tech use karte hain |

Hum kya chunenge: **defense in depth**. Har execution ek fresh sandbox mein (container under gVisor, ya pre-warmed microVM pool), uske andar bhi non-root user, all capabilities drop, seccomp profile, read-only root, no network. Aur judge hosts pe koi secret nahi (no DB credentials, no cloud keys), alag VPC/subnet jiska egress band. Agar kabhi escape ho bhi jaaye, attacker ko ek khaali, isolated machine mile.

::: warn
Sandbox ko ek user se doosre user ke liye **reuse mat karo** bina reset ke. Pichle user ki `/tmp` file ya background process agle user ka output padh sakta hai. Har job ke baad ya toh sandbox destroy, ya snapshot se restore (microVM snapshot restore fast hota hai).
:::

**Resource limits concrete:** 1 dedicated CPU core (cpuset), memory = problem limit + language overhead (JVM ko extra chahiye), `pids.max` ~64, wall-clock = 2–3x CPU limit (sleep/IO wale code ke liye), stdout cap ~few MB, total job timeout (compile + saare cases) ~30–60 s.

**Fairness aur timing:** TLE ka faisla **CPU time** se karo, wall time se nahi, warna noisy neighbour ki wajah se TLE flaky hoga. Phir bhi cache aur memory bandwidth share hote hain, isliye: ek core pe ek hi job, CPU overcommit nahi, turbo/frequency scaling ko stable rakho, aur language ke hisaab se multiplier (Python ko zyada time; JVM startup ko measure se bahar rakho, driver ke andar sirf solution ka time lo). Borderline TLE ko ek baar dobara chala ke confirm karna bhi common trick hai.

### 3. Test-case storage aur execution

**Storage:** test cases chhote hain (poora set ~35 GB), immutable aur versioned. Object store source of truth hai; har worker ke paas local SSD pe **LRU disk cache** keyed by `(problemId, version)`. Manifest ke SHA-256 se corruption check. Contest problems ke tests start se pehle saare contest workers pe **pre-push** kar do, taaki T0 pe 600 workers ek saath S3 se same files na kheenchein.

Test set badla (setter ne naya edge case daala)? Naya version `v4` upload, `problems.test_set_version = 4`. Purani submissions `v3` ke verdict ke saath record rehti hain; chaaho toh low-priority rejudge queue mein daal do.

**Hidden tests ki secrecy:** sandbox mein sirf `.in` jaata hai (ya driver ke through input). Expected output sandbox ke bahar worker process ke paas hota hai, comparison bahar hota hai. User ko sirf pehla failing case dikhta hai, aur woh bhi tab jab problem ke tests "public" mark ho (contest ke dauraan hidden tests bilkul nahi dikhte).

**LeetCode-style driver:** user `class Solution { int[] twoSum(int[] nums, int target) }` likhta hai. Har problem × language ke liye ek **generated harness** hota hai jo input parse karta hai, `new Solution()` banata hai, method call karta hai, output serialize karta hai. Do tarike:

| Approach | Fayda | Nuksaan |
|---|---|---|
| Har test case alag process | Perfect isolation, static state leak nahi | JVM startup × 60 cases = bahut slow |
| **Ek process, saare cases** (fresh `Solution` object har case) | Fast, startup ek baar | Static fields cases ke beech leak ho sakte hain |

Function-style problems ke liye ek process chunte hain (practical platforms aisa hi karte dikhte hain), har case pe naya object, aur per-case time harness ke andar measure. Stdin/stdout style problems ke liye per-case process theek hai kyunki wahan startup cost compiled languages mein kam hai.

**Comparison / checker:** exact match (trailing whitespace ignore), floating point tolerance (`1e-6`), ya **custom checker** jab kai sahi answers ho sakte hain ("koi bhi valid order lautao"). Checker trusted code hai (setter ne likha) par phir bhi alag process mein chalao.

**Fail-fast:** pehle failing case pe ruk jao (WA/TLE/RE). Isse average CPU kam hota hai, kyunki zyada submissions galat hi hoti hain. Runtime/memory "beats X%" ke liye har (problem, language) ka histogram rakho (e.g. 1 ms buckets), AC aane pe bucket increment; percentile nikalna O(buckets), poori table scan nahi.

**Compile cache:** same code dobara submit hota hai (Run ke baad Submit, ya retry). Key = `hash(language, compilerVersion, code)`, value = compiled artifact. Java/C++ ke 1–2 second bachte hain. Cache entry bhi untrusted data hai, isliye sirf usi language pool ke sandbox mein use ho.

### 4. Result delivery: polling vs WebSocket

User Submit dabake 2–10 second wait karta hai. Verdict usse kaise pahunchaayein? ([hld-03](#/topic/hld-03) ke options.)

| Option | Kaise | Fayda | Nuksaan |
|---|---|---|---|
| **Short polling** | Client har ~1 s `GET /submissions/{id}` | Stateless, simple, LB/gateway friendly, retry free | Kuch wasted requests, ~0.5 s extra latency |
| Long polling | Server request hold karta hai jab tak result na aaye (max 20 s) | Kam requests | Server pe pending requests ka state |
| SSE / WebSocket | Server push karta hai | Instant, status steps (Compiling → Running 12/63) dikha sakte ho | Stateful connections, sticky routing, reconnect logic, result service ko pata hona chahiye kaunsa connection kis gateway pe hai |

Math karo: contest peak pe 1,000 submissions/s, har ek avg 5 s wait, 1 poll/s → **~5,000 polls/s**, aur har poll ek Redis GET hai. Ye almost free hai. Verdict ek **single, short-lived event** hai; iske liye persistent connection ka infra kharcha justify nahi hota.

Hum chunenge: **short polling with backoff** (pehla poll ~800 ms baad, phir 1 s, phir 2 s), status Redis se. Server response mein `pollAfterMs` bhejta hai, taaki overload mein server khud polling slow kar sake. Agar product "live progress bar" maange toh SSE add kar sakte ho, par fallback polling hi rahe.

```mermaid
sequenceDiagram
    participant B as Browser
    participant API as Submission API
    participant Q as Job queue
    participant W as Judge worker
    participant R as Redis
    B->>API: POST /submissions (Idempotency-Key)
    API->>Q: enqueue job
    API-->>B: 202 submissionId
    W->>Q: receive job
    W->>R: status RUNNING
    B->>API: GET /submissions/id
    API->>R: read status
    API-->>B: RUNNING, pollAfterMs 1000
    W->>W: compile + run tests in sandbox
    W->>R: status DONE, verdict AC
    B->>API: GET /submissions/id
    API-->>B: DONE, ACCEPTED, 12 ms
```

### 5. Contest spikes aur leaderboard

Contest ka load profile ajeeb hai: **T0 pe sab log ek saath** problem page kholte hain, aur pehle 10–20 minute mein easy problem pe submissions ki baarish.

**T0 problem page spike:** 40K users × 4 problems = 1.6 lakh requests kuch seconds mein, same 4 objects ke liye. Statements secret hain jab tak contest start na ho, toh CDN pe pehle se public nahi rakh sakte. Options:

- Statements pehle se Redis/app memory mein load kar do (sirf 4 chhote documents), aur `contest.start_time` aate hi API serve karna shuru kare. 4 hot keys ko local in-process cache mein rakho ([hld-13](#/topic/hld-13) hot key fix).
- Ya encrypted bundle pehle hi CDN pe, T0 pe sirf chhoti si decryption key API se. Load CDN pe chala jaata hai.
- Client side **jitter** (0–3 s random delay) taaki sab ek millisecond pe na aayein.

**Submission spike:** contest queue sabse upar priority pe, fleet pre-scaled, practice traffic shed. Per-user limit (contest mein e.g. ek submit per 5–10 s) se spam bhi rukta hai.

**Leaderboard:** scoring rule ek example: har problem ke points, tie-break = kam total time (last AC ka time + har wrong attempt pe 5 minute penalty). Ise ek number mein encode karo taaki **Redis sorted set** seedha rank de sake:

```text
score = points x 10^7 - penaltySeconds        (higher is better)
ZADD   contest:412 <score> <userId>          on every first-AC event
ZREVRANGE contest:412 50 74 WITHSCORES       page 3 of the leaderboard
ZREVRANK  contest:412 <userId>               my rank, O(log N)
```

40–50K members ek sorted set mein trivial hain. Updates sirf **AC events** pe aate hain (contest service results stream consume karti hai, dedupe ke saath). Reads zyada hain (sab refresh daba rahe hain), toh top pages ka **snapshot har 5–10 s** cache karo; "my rank" direct Redis se.

Redis source of truth nahi hai. Har AC event `contest_scores` table mein bhi jaata hai; Redis gaya toh table/submissions se rebuild. Contest ke baad: plagiarism wale users hatao, final ranking freeze, rating (Elo/Glicko-type) offline batch job se calculate.

### 6. Plagiarism (high level)

Contest ke baad offline pipeline, real-time nahi:

1. **Normalize**: comments, whitespace hatao, identifiers ko generic tokens mein badlo (`int a = b` aur `int x = y` same dikhein), common template code (fast IO, macros) whitelist.
2. **Fingerprint**: token k-grams ke hashes, phir winnowing jaisa technique (MOSS ka idea) se chhota fingerprint set.
3. **Candidate pairs**: same problem ki 30K submissions ka all-pairs O(n²) mehenga hai; MinHash + LSH se sirf similar-looking pairs compare karo.
4. **Signals combine karo**: code similarity + submission time ka pattern (same minute mein) + same IP/device + account age.
5. **Human review** flagged cases pe, phir penalty. Automatic ban sirf bahut strong evidence pe.

AI-generated code ka detection abhi bhi mushkil aur noisy hai; platforms zyada tar behaviour signals aur contest rules pe depend karte hain. Interview mein yahi honestly bolo.

## Trade-offs and alternatives

| Decision | Option A | Option B | Humne kya chuna aur kyun |
|---|---|---|---|
| Execution model | Sync HTTP (request ke andar run) | Async queue + workers | **Async**: seconds-long jobs, bursts absorb, API independent rehti hai |
| Queue | Kafka | Work queue (SQS/RabbitMQ) | **Work queue** jobs ke liye (per-message ack, no head-of-line blocking); Kafka sirf result events ke liye |
| Isolation | Plain containers | gVisor / Firecracker microVM | **gVisor ya microVM** + seccomp + no network: untrusted code ke liye shared kernel kaafi nahi |
| Test execution | Process per test case | One process, all cases | **One process** function-style problems ke liye (JVM startup bachao), fresh object per case |
| Verdict delivery | WebSocket / SSE | Short polling | **Polling with backoff**: single short event, ~5K Redis GETs/s free hai; SSE optional add-on |
| Leaderboard | SQL `ORDER BY` har request | Redis sorted set | **Sorted set** + snapshot cache; DB sirf durable record |
| Contest load | Reactive autoscale | Scheduled pre-scale | **Pre-scale** + priority queues + practice load shedding |
| Submissions DB | NoSQL from day one | Postgres, shard later by user_id | **Postgres**: ~25–500 writes/s, relational queries; shard jab zaroorat ho |

## Failures, bottlenecks and scaling

**10x pe kya tootega:**

- **Judge fleet** sabse pehle: 10x contest = ~20K cores. Pre-scaling, compile cache, fail-fast, aur practice shedding. Region-wise fleets bhi (worker kahin bhi chal sakta hai, latency matter nahi karti).
- **Test case fetch storm**: naye workers ek saath S3 hit karte hain. Pre-push + local disk cache + peer-to-peer ya regional cache.
- **Leaderboard reads**: snapshot cache; zyada scale pe top-N pages CDN pe 5 s TTL ke saath.
- Submissions DB: `user_id` shard, purana code archive.

**Failure scenarios:**

| Failure | Kya hota hai | Recovery |
|---|---|---|
| Worker crash mid-job | Job ack nahi hua | Visibility timeout ke baad redeliver; idempotent result write |
| Poison submission | Har worker ko crash karata hai | 3 attempts ke baad DLQ, verdict "Internal Error", on-call alert |
| Naye language image mein bug | Ek language ke saare CE/RE | Canary rollout per pool, CE rate spike alert, rollback image |
| Queue backlog | Verdict latency badhti hai | Scale out, practice shed, UI pe "queue position" dikhao |
| Redis down | Status/leaderboard nahi dikhta | Status DB se fallback; leaderboard `contest_scores` se rebuild |
| Sandbox escape | Worker host compromise | Host pe koi secret nahi, egress block, short-lived hosts (har N jobs ke baad recycle), alerts on unexpected syscalls/egress |
| Timing drift (noisy host) | Flaky TLE | Dedicated cores, bad hosts ko runtime-benchmark se detect karke drain, borderline TLE re-run |

**Monitoring jo matter karta hai:** queue-wise oldest message age, submit → verdict latency (p50/p99), worker utilization, verdict distribution per language (achanak CE/TLE spike = infra issue, users ki galti nahi), sandbox kill reasons (OOM, pids, timeout), DLQ size, contest leaderboard update lag ([hld-22](#/topic/hld-22)).

## How to run this in a 45-minute interview

| Minute | Kya karna hai |
|---|---|
| 0–5 | Scope: languages, Run vs Submit, contests, verdict latency. Security ko turant number 1 NFR bolo |
| 5–9 | Estimates: executions/s, **CPU cores** (asli bottleneck), storage chhota hai, DB bottleneck nahi |
| 9–13 | APIs: `POST /submissions` → 202 + idempotency key, `GET` status, leaderboard |
| 13–17 | Data model: Postgres + object store for tests + Redis |
| 17–25 | HLD diagram: gateway → submission service → priority queues → sandboxed workers → results → Redis/DB |
| 25–38 | Deep dives: sandbox (threat model + gVisor/microVM + limits), queue/worker semantics (at-least-once, DLQ, autoscale by queue age), contest spike + leaderboard |
| 38–43 | Failures, polling vs push, plagiarism ek minute |
| 43–45 | Recap aur trade-offs |

**L4 (SDE-2) answer mein zaroor ho:** async queue + workers, sandbox with resource limits aur no network, idempotent submit, Redis sorted set leaderboard, polling ya push ka reasoned choice.

**L5 signal:** threat model table khud se, isolation levels ka trade-off (container vs gVisor vs microVM), CPU-based capacity math aur scheduled pre-scaling, priority lanes + load shedding, at-least-once execution ka idempotent result write, timing fairness (CPU time, dedicated cores), test-case pre-push.

**Common follow-ups:**

- *"User ka code `Thread.sleep(100000)` kare toh?"* CPU time kam hai par wall-clock timeout (2–3x CPU limit) use maar dega; verdict TLE.
- *"Java aur Python ka same time limit fair hai?"* Nahi; per-language multiplier ya language-wise limits, aur JVM startup ko measurement se bahar rakhte hain.
- *"Test cases update hue toh purane AC ka kya?"* Version bump; purane verdict apne version ke saath valid; optional low-priority rejudge, contest ke baad ranking freeze.
- *"Ek submission do baar chal gaya toh?"* At-least-once delivery ka natija; conditional `UPDATE ... WHERE status <> 'DONE'` aur contest service mein dedupe se koi farak nahi padta.
- *"Leaderboard 10 lakh participants ka ho toh?"* Sorted set phir bhi chalega (O(log N)); reads ke liye top pages ka snapshot CDN pe, "my rank" direct.

## Quick recap

- Online judge = untrusted code chalane ki service. **Security number 1 NFR**, phir fairness, phir latency.
- Bottleneck **CPU** hai, DB nahi: ~1,000 executions/s × ~2 CPU-s = ~2,000 cores at contest peak. Scheduled pre-scale + autoscale on queue age.
- Submit async: `202` + submissionId, Idempotency-Key, priority queues (contest > run > submit > rejudge), per-language worker pools.
- At-least-once execution: conditional result update, contest dedupe, poison jobs DLQ mein.
- Sandbox: fresh per job, gVisor ya Firecracker microVM, seccomp, non-root, read-only fs, no network, cgroup limits (CPU, memory, pids), wall-clock timeout, output cap. Judge hosts pe koi secret nahi.
- Tests: object store mein versioned + immutable, workers pe local disk cache, contest tests pre-push. Expected output sandbox ke bahar compare. Custom checkers for multi-answer problems.
- Verdict: polling with backoff (cheap Redis GETs) default; SSE/WebSocket sirf live progress ke liye.
- Contest: T0 statement spike (preload + local cache + jitter), Redis sorted set leaderboard (composite score), snapshot cache, DB se rebuild.
- Plagiarism: offline, normalize → fingerprint → LSH candidates → signals → human review.

::: card
@q Online judge design mein sabse important non-functional requirement kya hai, aur kyun?
@a Security. Hum anjaan logon ka arbitrary code apne servers pe chalate hain. Code host pe escape na kare, network use na kare, hidden test cases ya doosre users ka data na padhe, aur resources (CPU, memory, processes, disk) khatam na kare. Baaki sab (latency, leaderboard) iske baad aata hai.
:::

::: card
@q Online judge mein asli bottleneck kya hai: DB ya kuch aur?
@a Compute. Submissions table pe writes sirf ~25/s avg aur contest peak ~500/s hain, jo Postgres handle kar leta hai. Par har execution ~2 CPU-seconds (compile + 50–100 test cases) leta hai, toh 1,000 executions/s = ~2,000 cores. Isliye judge fleet ka autoscaling, pre-scaling aur compile cache design ka centre hai.
:::

::: card
@q Submit API sync kyun nahi honi chahiye?
@a Execution seconds leta hai. Sync mein har request ek thread 5–10 s block karegi; contest peak pe hazaaron threads wait karenge aur judge slow hote hi API bhi gir jaayegi. Async mein API turant 202 + submissionId deti hai, job queue mein jaata hai, burst queue absorb karti hai, aur workers apni speed se khaate hain.
:::

::: card
@q Judge jobs ke liye Kafka se better work queue (SQS/RabbitMQ) kyun?
@a Jobs independent hain, ordering nahi chahiye, aur har job ka alag ack/retry/DLQ chahiye. Kafka partition mein ek slow job (10 s TLE) uske peeche wale jobs ko rokta hai aur per-message retry awkward hai. Work queue mein visibility timeout, DLQ aur priority lanes natural hain. Kafka result events ke liye theek hai (leaderboard, analytics, plagiarism replay).
:::

::: card
@q Worker job ke beech mar gaya toh kya hota hai, aur duplicate execution se kaise bachte ho?
@a Job ack nahi hua, toh visibility timeout ke baad doosre worker ko redeliver hota hai (at-least-once). Duplicate result se bachne ke liye conditional update: `UPDATE ... SET verdict ... WHERE id = ? AND status <> 'DONE'`, pehla result jeetta hai. Contest service AC events ko submissionId se dedupe karti hai. Jo job baar baar worker crash karaye, woh 3 tries ke baad DLQ mein.
:::

::: card
@q Untrusted code ke liye plain Docker container kaafi kyun nahi maana jaata? Alternatives?
@a Container host kernel share karta hai; ek kernel bug ya galat config = host tak escape. Mazboot options: gVisor (user-space kernel jo syscalls intercept karta hai, host kernel ka attack surface chhota) aur Firecracker microVM (KVM se har job ka apna chhota guest kernel). Saath mein seccomp, non-root, capabilities drop, read-only fs, no network aur cgroup limits: defense in depth.
:::

::: card
@q Sandbox ke resource limits kaunse lagaoge?
@a Dedicated CPU core (cpuset) aur CPU time limit, wall-clock timeout (2–3x, sleep wale code ke liye), cgroup memory limit (MLE), pids limit (fork bomb), output aur file size cap, read-only root fs + chhota tmpfs, network namespace bina interface ke, aur poore job (compile + run) ka overall timeout. Compile step bhi isi sandbox mein.
:::

::: card
@q TLE fair kaise rakhoge taaki same code kabhi pass kabhi fail na ho?
@a TLE CPU time se decide karo, wall time se nahi. Ek core pe ek hi job, CPU overcommit nahi, stable frequency. Language-wise multiplier, aur JVM startup measurement se bahar (driver ke andar sirf solution ka time). Borderline TLE ko ek baar re-run karke confirm, aur jo host benchmark mein slow nikle use drain karo.
:::

::: card
@q Hidden test cases kahan store karoge aur leak hone se kaise bachaoge?
@a Object store mein versioned, immutable folders (`problemId/vN/`) + manifest with checksums; workers pe local disk LRU cache, contest tests pehle se pre-push. Sandbox mein sirf input jaata hai; expected output worker ke paas sandbox ke bahar rehta hai aur comparison wahi hota hai. Contest mein failing hidden case user ko nahi dikhate.
:::

::: card
@q Verdict client tak pahunchane ke liye polling ya WebSocket?
@a Default short polling with backoff. Verdict ek single short-lived event hai; 1,000 submissions/s × 5 s × 1 poll/s = ~5,000 Redis GETs/s, jo bahut sasta hai. Polling stateless aur LB friendly hai. WebSocket/SSE tab jab live progress chahiye (Compiling, test 12/63), aur tab bhi polling fallback rakho.
:::

::: card
@q Contest leaderboard kaise banaoge?
@a Redis sorted set per contest. Score ek number mein encode: points × 10^7 − penalty seconds, taaki zyada points aage aur tie pe kam time aage. First-AC event pe ZADD, page ke liye ZREVRANGE, apna rank ZREVRANK (O(log N)). Top pages ka snapshot 5–10 s cache. Har AC durable table mein bhi, taaki Redis gaya toh rebuild ho jaaye.
:::

::: card
@q Contest start (T0) pe problem pages ka spike kaise handle karoge?
@a Statements start se pehle public nahi ho sakte, toh pehle se server-side cache/in-process memory mein preload (sirf 4 chhote docs), T0 pe serve shuru. Ya encrypted bundle CDN pe pehle, T0 pe sirf key API se. Client pe 0–3 s jitter. Saath mein judge fleet pre-scale aur contest tests workers pe pre-push.
:::

::: quiz
@q Contest peak pe ~1,000 executions/s aate hain aur har execution ~2 CPU-seconds leta hai. Judge fleet ko lagbhag kitne busy cores chahiye?
@options
- ~200
- ~500
- ~2,000
- ~20,000
@answer 3
@explain CPU-seconds per second = 1,000 × 2 = 2,000, matlab ~2,000 cores lagatar busy. Isi number se pre-scaling aur cost ki baat shuru hoti hai.
:::

::: quiz
@q Judge workers ke liye autoscaling ka sabse sahi signal kaunsa hai?
@options
- Workers ka CPU utilization
- API gateway ka request count
- Queue mein oldest job ki age (aur queue depth)
- Postgres connections ki sankhya
@answer 3
@explain Workers busy hon toh CPU hamesha high dikhega, isse pata nahi chalta ki kaam kitna pending hai. Queue age/depth seedha batata hai ki users kitna wait kar rahe hain.
:::

::: quiz
@q Ek worker job chalate chalate crash ho gaya aur job doosre worker ne dobara chalaya. Galat double scoring se kaun bachata hai?
@options
- Kafka ki exactly-once guarantee
- Result write ka conditional update (status <> 'DONE') aur contest service mein submissionId pe dedupe
- Har job ke saath distributed lock
- Client ka Idempotency-Key header
@answer 2
@explain Work queue at-least-once deti hai, duplicates honge. Result side pe idempotent write (pehla result jeetta hai) aur AC events ka dedupe isse safe banate hain. Idempotency-Key sirf duplicate submit requests rokta hai, duplicate execution nahi.
:::

::: quiz
@q Untrusted code ke liye kaunsi isolation sabse mazboot boundary deti hai?
@options
- Plain process with setrlimit
- Default Docker container
- Firecracker microVM (har job ka apna guest kernel)
- Alag Linux user account
@answer 3
@explain MicroVM hardware virtualization use karta hai, har job ka alag kernel. Container aur plain process host kernel share karte hain, toh kernel bug se escape possible hai. gVisor beech ka option hai (user-space kernel).
:::

::: quiz
@q TLE ka faisla kis measurement pe hona chahiye taaki noisy neighbours se verdict flaky na ho?
@options
- Wall-clock time, JVM startup ke saath
- CPU time (solution ka), wall-clock sirf safety timeout ke liye
- Client browser pe measure kiya hua time
- Queue mein wait + execution ka total time
@answer 2
@explain CPU time doosre processes ke load se kam affect hota hai. Wall-clock ko 2–3x ka safety timeout rakhte hain taaki sleep ya blocking code bhi maara jaaye.
:::

::: quiz
@q Contest leaderboard mein "zyada points, tie pe kam time" ka rank Redis sorted set se kaise nikalenge?
@options
- Do alag sorted sets aur client pe merge
- Composite score: points × 10^7 − penaltySeconds, phir ZREVRANK / ZREVRANGE
- Har request pe SQL ORDER BY points, time
- Score = time, aur points ko member name mein
@answer 2
@explain Ek hi number mein dono criteria encode kar do. Points ka weight itna bada rakho ki penalty kabhi ek point ke barabar na pahunche. Phir sorted set seedha O(log N) mein rank deta hai.
:::

::: quiz
@q Verdict delivery ke liye short polling ko default chunne ka sabse achha reason kya hai?
@options
- WebSocket browsers mein support nahi hota
- Verdict ek single short-lived event hai aur polls sirf sasti Redis reads hain; polling stateless aur LB friendly hai
- Polling ki latency WebSocket se kam hoti hai
- Polling se server pe load zero ho jaata hai
@answer 2
@explain ~5,000 Redis GETs/s peak pe bhi sasta hai. Persistent connections ka stateful infra ek event ke liye overkill hai. Push sirf live progress jaise feature ke liye add karo.
:::
