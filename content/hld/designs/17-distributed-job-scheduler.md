# Design: Distributed Job Scheduler

Har company mein kahin na kahin ek cron chal raha hota hai: raat 2 baje report banao, har 5 minute mein stuck payments check karo, signup ke 24 ghante baad "complete your profile" email bhejo, 30 minute mein payment nahi aaya toh order cancel karo. Ek machine pe Linux `cron` ya Spring ka `@Scheduled` kaafi hai. Problem tab shuru hoti hai jab woh machine mar jaaye (job chala hi nahi), ya tum 3 instances deploy karo (job **teen baar** chala, customer ko teen emails), ya jobs crore mein ho jaayein. "Design a distributed job scheduler" isi ka interview version hai: crore jobs, sahi time pe, **ek hi baar** (ya kam se kam "ek baar jaisa"), machines girne ke baad bhi.

Is problem ki jaan teen sawaalon mein hai: (1) "abhi kaun se jobs due hain" ye sasta kaise nikle, (2) kaun scheduler kaunse jobs uthaye taaki duplicate na ho aur single point of failure bhi na ho, (3) worker beech mein mar jaaye toh kya. Kafka [hld-18](#/topic/hld-18), idempotency [hld-17](#/topic/hld-17), retries [hld-21](#/topic/hld-21) aur Raft/leases [hld-15](#/topic/hld-15) ke concepts yahan use honge, dobara nahi padhayenge.

## Problem and scope

Ek multi-tenant scheduler service banana hai jisme company ki doosri teams jobs register karti hain: **recurring** (cron expression, jaise "har din 02:00 IST") aur **one-off delayed** ("ye kaam 30 minute baad karo" ya "2026-12-25T00:00Z pe karo"). Due time aane pe scheduler job ko trigger karta hai: ek HTTP callback ya ek Kafka message, aur result track karta hai (success, failure, retries).

Clarifying sawaal:

- **Job khud kya karta hai?** Scheduler sirf trigger karta hai (callback / message bhejta hai); asli business logic owner service mein. Hum "arbitrary code chalane wala platform" (Airflow jaisa DAG engine) nahi bana rahe.
- **Scale?** ~5 crore (50M) recurring jobs + ~20 crore (200M) one-off jobs per day.
- **Timing precision?** Due time ke ~1–2 second ke andar trigger ho jaaye (p99 under 5 s). Millisecond precision nahi chahiye.
- **Guarantee?** Kabhi miss nahi hona chahiye (at-least-once), aur duplicates bahut rare hon; owners ko idempotency key milegi.
- **Retries?** Haan, per-job policy: max attempts, exponential backoff.
- **Scheduler down raha toh missed runs?** Per-job misfire policy.
- **Dependencies between jobs (DAGs)?** Out of scope.

## Requirements

### Functional

1. Create / update / pause / resume / delete a job: cron schedule (with timezone) ya one-off `runAt`.
2. Due time pe target trigger karo: HTTP callback (POST) ya Kafka topic message, with an `executionId`.
3. Retries with exponential backoff + jitter, max attempts, phir dead-letter + alert to owner.
4. Execution history: har run ka status, attempts, start/end time, error.
5. Misfire policy (scheduler down tha toh missed runs ka kya) aur overlap policy (pichla run abhi chal raha hai toh?).

### Non-functional

| Property | Target |
|---|---|
| Trigger delay | p99 < 5 s after due time (normal load) |
| Reliability | Koi job silently miss na ho; at-least-once trigger |
| Duplicates | Rare (sirf failover/zombie cases), har trigger pe unique `executionId` |
| Availability | 99.99% for triggering (kisi ek node ke girne se kuch na ruke) |
| Scale | ~500M executions/day, top-of-the-hour bursts 20–50× avg |
| API latency | Create job p99 < 100 ms |

### Out of scope

- DAG / workflow orchestration (Airflow, Temporal jaisa), job ke andar ka code chalana (sandboxing).
- Sub-second precision timers (HFT jaisa).
- Billing per tenant.

## Back-of-the-envelope estimates

| Quantity | Calculation | Result (approx) |
|---|---|---|
| Recurring jobs | given | 50M |
| Avg runs per recurring job/day | mix of hourly, daily, weekly | ~5 |
| Recurring executions/day | 50M × 5 | 250M |
| One-off executions/day | given | 200M |
| Total executions/day | | **~500M** (round) |
| Avg trigger rate | 500M / 10^5 s | **~5K/s** |
| Peak (top of hour, cron alignment) | 20–50× avg for a few seconds | **~100K–250K/s** burst |
| Job definition size | cron + target URL + payload + policy | ~1 KB |
| Job store | (50M recurring + ~1B pending one-off over a few days) × 1 KB | **~1 TB** (sharded) |
| Execution row | ids, times, status, attempt, error | ~300 B |
| Execution history | 500M/day × 300 B | ~150 GB/day, 30 days hot ≈ **4.5 TB**, then archive |

Decisions jo nikle:

- 5K/s avg ek bade Postgres pe bhi possible hai, par **burst 100K+/s** aur ~1 TB store ka matlab: job store **sharded** hona chahiye, aur dispatching parallel.
- Top-of-hour burst asli dushman hai: log `0 * * * *` aur `0 0 * * *` likhte hain. **Jitter** aur pre-loading (deep dive) zaroori.
- Execution history bahut badi hai: write-heavy, time-ordered, TTL → Cassandra/DynamoDB jaisa store, ya time-partitioned SQL tables jo purane partitions drop karein.

## API design

```http
POST /v1/jobs
Authorization: Bearer <service-token>
Idempotency-Key: billing-svc:monthly-invoice:tenant-77
Content-Type: application/json

{
  "name": "monthly-invoice-tenant-77",
  "schedule": { "type": "CRON", "expr": "0 2 1 * *", "timezone": "Asia/Kolkata" },
  "target": { "type": "HTTP", "url": "https://billing.internal/jobs/invoice", "method": "POST",
              "body": { "tenantId": 77 } },
  "retry": { "maxAttempts": 5, "initialBackoffSec": 10, "maxBackoffSec": 600 },
  "timeoutSec": 120,
  "misfirePolicy": "FIRE_ONCE",
  "overlapPolicy": "SKIP"
}
```

One-off job: `"schedule": { "type": "ONCE", "runAt": "2026-12-11T19:30:00Z" }`, ya `"delaySec": 1800`.

```json
{ "jobId": "job_01JF3K9X2Q", "status": "ACTIVE", "nextRunAt": "2027-01-01T02:00:00+05:30" }
```

Baaki endpoints:

```http
GET    /v1/jobs/{jobId}
PATCH  /v1/jobs/{jobId}            { "status": "PAUSED" }
DELETE /v1/jobs/{jobId}
GET    /v1/jobs/{jobId}/executions?cursor=<opaque>&limit=50
POST   /v1/executions/{executionId}/complete   { "status": "SUCCEEDED" }   (for async targets)
```

Trigger ka shape (scheduler → target):

```http
POST https://billing.internal/jobs/invoice
X-Job-Id: job_01JF3K9X2Q
X-Execution-Id: job_01JF3K9X2Q:2027-01-01T02:00:00+05:30
X-Attempt: 1

{ "tenantId": 77 }
```

`X-Execution-Id` = `jobId + scheduledTime`. Ye **deterministic** hai: same scheduled run ka retry ya duplicate trigger same id ke saath aayega, toh target service usse dedup kar sakti hai ([hld-17](#/topic/hld-17)). Create API pe `Idempotency-Key` taaki client retry pe do jobs na ban jaayein. Executions list cursor-based pagination (scheduled time ke order mein).

## Data model

**Jobs table** (definition, sharded by `job_id`):

| Column | Note |
|---|---|
| job_id (PK) | ULID / Snowflake ([hld-17](#/topic/hld-17)) |
| tenant_id, name | owner |
| schedule_type, cron_expr, timezone, run_at | CRON ya ONCE |
| target (JSON) | HTTP url/method/body ya Kafka topic/key |
| retry_policy, timeout_sec, misfire_policy, overlap_policy | |
| status | ACTIVE, PAUSED, DELETED, COMPLETED |
| next_run_at | UTC, har run ke baad recompute |
| shard_id | `hash(job_id) % 1024`, scheduler partitioning ke liye |
| version | optimistic locking |

**Due-jobs index**: `(shard_id, next_run_at) WHERE status = 'ACTIVE'` (partial index). Scheduler ka main query isi pe chalta hai.

**Executions table** (history + lease), partition by `job_id`, cluster by `scheduled_time DESC`:

| Column | Note |
|---|---|
| execution_id | `job_id:scheduled_time`, UNIQUE → ek run ka ek hi row |
| job_id, scheduled_time | |
| status | PENDING, RUNNING, SUCCEEDED, FAILED, RETRY_WAIT, DEAD |
| attempt | 1, 2, 3... (fencing token ka kaam bhi karta hai) |
| worker_id, lease_until | kaun chala raha hai, kab tak |
| next_attempt_at | retry ke liye |
| started_at, finished_at, error | |

DB choice: jobs table ke liye **sharded Postgres/MySQL** (ya CockroachDB / Spanner jaisa distributed SQL), kyunki humein `FOR UPDATE SKIP LOCKED`, conditional updates aur secondary index chahiye. Execution history ke liye **Cassandra / DynamoDB** (write heavy, TTL 30 days) ya Postgres time-partitioned tables. Near-term timer ke liye optional **Redis sorted sets** (deep dive 2).

## High-level design

```mermaid
flowchart LR
    C["Client services"] --> API["Job API"]
    API --> JDB[("Jobs DB, sharded")]
    CO["Coordinator (etcd leases)"] -.->|"shard ownership"| SCH["Scheduler nodes"]
    SCH -->|"due-jobs query"| JDB
    SCH --> Q[["Kafka: ready-executions"]]
    Q --> W["Worker pool"]
    W -->|"lease, heartbeat, result"| EDB[("Executions DB")]
    W -->|"HTTP callback or message"| T["Target services"]
    W -->|"retry, DLQ"| Q
```

**Write path (create job):**

1. Client `POST /v1/jobs`. API cron expression validate karta hai, timezone ke hisaab se `next_run_at` (UTC) compute karta hai, `shard_id = hash(job_id) % 1024`.
2. Jobs DB mein insert (idempotency key se dedup). Response mein `nextRunAt`.

**Trigger path:**

1. Har scheduler node kuch shards ka **owner** hai (coordinator lease se, deep dive 3). Har ~1 second woh apne shards pe due query chalata hai: `next_run_at <= now + lookahead`.
2. Har due job ke liye execution row banata hai (`execution_id = job_id:scheduled_time`, UNIQUE, toh duplicate insert fail hoga) aur job ka `next_run_at` agle cron slot pe advance karta hai. **Dono ek hi DB transaction** mein (same shard).
3. Execution ko Kafka `ready-executions` topic pe publish karta hai (outbox pattern se, taaki DB commit aur publish atomic jaisa ho, [hld-19](#/topic/hld-19)).
4. Worker message uthata hai, executions row pe **lease** leta hai (`status=RUNNING, attempt, lease_until = now + timeout`), target ko call karta hai `X-Execution-Id` ke saath.
5. Lambe jobs ke liye worker har ~10 s **heartbeat** karke lease badhata hai.
6. Success → `SUCCEEDED`. Failure → `RETRY_WAIT` with `next_attempt_at = now + backoff`; retries ka sweeper unhe dobara ready topic pe daalta hai. Max attempts ke baad `DEAD` + owner ko alert.
7. Ek **reaper** periodically `status=RUNNING AND lease_until < now` wali executions dhoondta hai (worker mar gaya) aur unhe retry ke liye wapas bhejta hai.

## Deep dives

### 1. Job store aur "due jobs" query

Naive approach: har second saare 5 crore jobs padho aur cron evaluate karo. Bilkul nahi. Trick: **har job ka `next_run_at` pehle se compute karke store karo**, aur us pe index. Ab "due jobs" ek range scan hai:

```sql
SELECT job_id, next_run_at
FROM jobs
WHERE shard_id = ANY(:myShards)
  AND status = 'ACTIVE'
  AND next_run_at <= now() + interval '5 seconds'
ORDER BY next_run_at
LIMIT 500
FOR UPDATE SKIP LOCKED;
```

- Index `(shard_id, next_run_at) WHERE status = 'ACTIVE'`: query sirf due entries touch karti hai, chahe table mein 5 crore rows hon.
- Job fire hote hi `next_run_at` agle slot pe (cron) ya job `COMPLETED` (one-off). Toh index mein "front" hamesha aage badhta rehta hai.
- `LIMIT 500` + loop: burst mein bhi ek transaction chhota rehta hai.
- `FOR UPDATE SKIP LOCKED`: agar do scheduler nodes galti se same shard scan karein (failover ke waqt), toh ek ke locked rows doosra skip karega, block nahi hoga aur duplicate nahi uthayega (deep dive 4).

**Next run compute karna (cron + timezone)**: cron expression ko job ke timezone mein evaluate karo, phir UTC mein store karo. DST ka dhyan: "02:30 roz" us din exist nahi karta jab clock 02:00 se 03:00 jump karti hai, aur fall-back wale din 01:30 do baar aata hai. Policy define karo (gap mein next valid time pe chalao, overlap mein sirf pehli baar). India (IST) mein DST nahi hai, par global platform pe ye bugs real hain. Java mein `ZonedDateTime` + ek cron library (Spring ka `CronExpression` ya Quartz) ye handle karti hai.

**Two-tier storage**: one-off jobs mahino aage ke bhi ho sakte hain. Unhe bhi same index mein rakhna theek hai (index unhe touch nahi karega jab tak due na hon). Par bahut high scale pe ek **pre-loader** pattern common hai: DB long-term store, aur har minute agle ~5–10 minute ke due jobs ek fast in-memory/Redis timer structure mein load karo. Dispatch wahan se, millisecond precision ke saath, aur DB pe sirf minute-level scans.

### 2. Time-bucketing aur timer structures

SQL index ki jagah NoSQL (Cassandra/DynamoDB) use karo toh range query "saare shards pe `next_run_at <= now`" nahi chalti, kyunki partition key pe equality chahiye. Solution: **time buckets**.

```text
partition key:  (minute_bucket, shard)     e.g. ("2026-12-11T19:30", 17)
clustering key: (run_at, job_id)
```

- Job ka run time 19:30:42 hai → bucket `19:30`, shard `hash(job_id) % 64`.
- Scheduler har minute ke liye 64 partitions padhta hai (har shard ek alag node se parallel). Ek partition ek minute ka chhota sa slice hai, hot nahi hota kyunki shard se spread hai.
- Bucket padh liya aur sab dispatch ho gaya toh bucket "done" mark karo (checkpoint). Crash ke baad last checkpoint se aage padho, kuch miss nahi hoga.
- Cassandra mein bahut purane buckets TTL se khud saaf.

**Redis sorted set as delay queue**: `ZADD due:{shard} <runAtEpochMs> <executionId>`. Dispatcher loop: `ZRANGEBYSCORE due:{shard} -inf <now> LIMIT 0 100`, phir har item ko `ZREM` karke claim (jo `ZREM` mein 1 paaye wahi owner; ya Lua script mein dono atomic). Simple aur tez, par Redis durability limited hai, toh DB truth rahe aur Redis sirf near-term cache.

**Timing wheel**: memory mein ek circular array of slots (e.g. 60 slots of 1 s each); job `runAt` ke slot mein jaata hai, pointer har second ek slot aage badhta hai. Insert O(1), fire O(1) per job. Lambe delays ke liye hierarchical wheels (seconds, minutes, hours). Kafka khud delayed operations ke liye hierarchical timing wheel use karta hai. Java ka `DelayQueue` / `ScheduledThreadPoolExecutor` heap-based hain (O(log n)), lakhon timers tak theek.

Neeche ka demo ek **delay queue scheduler** hai with a manual clock: min-heap on `nextRunAt`, retries with exponential backoff, dead-letter, aur "fire once, skip missed runs" misfire policy.

```java run
import java.util.*;
import java.util.function.*;

class Job {
    final String id;
    final long intervalSec;          // 0 = one-off job
    final IntPredicate action;       // gets the attempt number, returns true on success
    final int maxAttempts;
    long nextRunAt;
    int attempt = 1;

    Job(String id, long firstRunAt, long intervalSec, int maxAttempts, IntPredicate action) {
        this.id = id;
        this.nextRunAt = firstRunAt;
        this.intervalSec = intervalSec;
        this.maxAttempts = maxAttempts;
        this.action = action;
    }
}

class Scheduler {
    // Min-heap on nextRunAt: the head is always the next due job (like a DelayQueue).
    private final PriorityQueue<Job> queue =
            new PriorityQueue<>(Comparator.comparingLong((Job j) -> j.nextRunAt).thenComparing(j -> j.id));
    private final List<String> log = new ArrayList<>();
    private long now = 0; // manual clock, in seconds

    void schedule(Job job) { queue.add(job); }

    // Move the clock forward and run everything that is due.
    void advanceTo(long t) {
        now = t;
        while (!queue.isEmpty() && queue.peek().nextRunAt <= now) {
            Job job = queue.poll();
            boolean ok = job.action.test(job.attempt);
            log.add("t=" + now + " " + job.id + " attempt " + job.attempt + (ok ? " OK" : " FAILED"));
            if (!ok && job.attempt < job.maxAttempts) {
                long backoff = 5L << (job.attempt - 1); // 5s, 10s, 20s ...
                job.attempt++;
                job.nextRunAt = now + backoff;
                queue.add(job);
                continue;
            }
            if (!ok) log.add("t=" + now + " " + job.id + " -> dead-letter");
            if (job.intervalSec > 0) {
                // Misfire policy "fire once, then skip missed runs": next slot strictly after now.
                long next = job.nextRunAt + job.intervalSec;
                if (next <= now) {
                    long missed = (now - next) / job.intervalSec + 1;
                    log.add("t=" + now + " " + job.id + " skipped " + missed + " missed run(s)");
                    next += missed * job.intervalSec;
                }
                job.nextRunAt = next;
                job.attempt = 1;
                queue.add(job);
            }
        }
    }

    List<String> log() { return log; }
}

public class Main {
    public static void main(String[] args) {
        Scheduler s = new Scheduler();
        s.schedule(new Job("report", 60, 60, 1, a -> true));            // every 60s
        s.schedule(new Job("email-42", 30, 0, 3, a -> a >= 3));         // one-off, fails twice
        s.schedule(new Job("cleanup", 90, 0, 2, a -> false));           // always fails

        for (long t : new long[]{30, 35, 45, 60, 90, 95, 300}) s.advanceTo(t);
        s.log().forEach(System.out::println);
    }
}
```

```output
t=30 email-42 attempt 1 FAILED
t=35 email-42 attempt 2 FAILED
t=45 email-42 attempt 3 OK
t=60 report attempt 1 OK
t=90 cleanup attempt 1 FAILED
t=95 cleanup attempt 2 FAILED
t=95 cleanup -> dead-letter
t=300 report attempt 1 OK
t=300 report skipped 3 missed run(s)
```

Last do lines dekho: clock 95 se seedha 300 pe gaya (socho scheduler 3.5 minute down tha). `report` ka 120 wala run late fire hua (ek baar), aur 180, 240, 300 wale slots skip; next run 360 pe. Yahi "FIRE_ONCE" misfire policy hai.

::: note
Real system mein ye heap ek JVM ki memory mein nahi reh sakta (crash = sab gaya). Isliye truth DB mein `next_run_at` ke roop mein, aur in-memory heap / timing wheel sirf agle kuch minutes ke liye cache.
:::

### 3. Kaun scan karega: single leader vs partitioned schedulers

Agar 3 scheduler nodes teeno same due-jobs query chalayein aur sab fire karein, toh har job 3 baar. Teen approaches:

**A. Single active leader (leader election)**

Saare nodes etcd / ZooKeeper mein ek lease lene ki koshish karte hain; jisko mila woh leader, sirf woh scan aur dispatch karta hai. Baaki standby. Leader mara → lease expire (~10 s) → naya leader. Ye Raft-backed coordination service ka classic use hai ([hld-15](#/topic/hld-15)).

- Fayda: simple reasoning, ek hi dispatcher.
- Nuksaan: throughput ek node tak limited (100K/s burst mushkil), failover ke 10–15 s mein kuch nahi chalta, aur "do leaders ek saath" (GC pause ke baad purana leader soch raha hai woh abhi bhi leader hai) ka risk, jiske liye **fencing token** chahiye.

**B. Partitioned schedulers (shard ownership)**

Jobs 1024 shards mein (`hash(job_id) % 1024`). Coordinator har scheduler node ko shards assign karta hai (etcd leases, ya Kafka consumer-group jaisa rebalance, ya consistent hashing [hld-12](#/topic/hld-12)). Har node sirf apne shards scan karta hai.

- Fayda: horizontal scale (nodes badhao, shards bant jaayenge), ek node gira toh sirf uske shards ka thoda delay.
- Nuksaan: rebalance ke waqt ek shard thodi der do nodes ke paas ho sakta hai → `SKIP LOCKED` + unique execution_id isko bhi safe banaate hain.

**C. Leaderless, DB as coordinator**

Saare nodes saare shards pe `FOR UPDATE SKIP LOCKED` query chalayein; DB khud row locks se kaam baant deta hai. Coordinator ki zaroorat nahi. Medium scale (few thousand/s, ek DB) pe best: db-scheduler, Quartz clustered mode, JobRunr jaisi Java libraries yahi idea use karti hain. Badi scale pe saare nodes saare shards pe lock contention karte hain, toh B behtar.

| | A. Single leader | B. Partitioned | C. SKIP LOCKED, leaderless |
|---|---|---|---|
| Throughput | Ek node | Linear with nodes | Ek DB tak |
| Failover gap | Lease timeout (~10 s) | Sirf ek node ke shards | Almost zero |
| Complexity | Coordinator + fencing | Coordinator + rebalance | Sabse kam |
| Duplicate risk | Two-leader window | Rebalance window | DB locks se bahut kam |

**Hamara choice: B + C ka combo.** Shards assign karo (B) taaki scale ho, aur har shard ke andar query `SKIP LOCKED` rakho (C) taaki ownership overlap ke waqt bhi duplicate na ho. Plus unique `execution_id` last line of defence.

### 4. Exactly-once-ish execution: leases, locks, heartbeats

Distributed system mein **exactly-once trigger guarantee nahi kar sakte**: worker ne target ko call kiya, target ne kaam kar diya, aur response aane se pehle worker mar gaya. Scheduler ko kabhi pata nahi chalega kaam hua ya nahi; retry karega toh duplicate, nahi karega toh miss ka risk. Isliye promise hai: **at-least-once trigger + idempotency key** = effectively exactly-once effect.

Layers of defence:

1. **Unique execution row**: `execution_id = job_id:scheduled_time` UNIQUE. Ek scheduled run ke do rows ban hi nahi sakte, chahe do schedulers race karein.
2. **Claim with SKIP LOCKED / conditional update**: worker claim karta hai:

```sql
UPDATE executions
SET status = 'RUNNING', worker_id = :me, attempt = attempt + 1,
    lease_until = now() + interval '60 seconds'
WHERE execution_id = :id
  AND (status = 'PENDING' OR (status = 'RUNNING' AND lease_until < now()))
RETURNING attempt;
```

   0 rows updated = kisi aur ke paas hai, chhod do. `attempt` naya **fencing token** ban jaata hai.
3. **Heartbeat**: lamba job? Har ~1/3 lease time pe `lease_until` badhao, sirf `WHERE worker_id = :me AND attempt = :myAttempt`. Heartbeat fail (0 rows) = lease kisi aur ko mil chuki, kaam ruk jaao.
4. **Fencing on completion**: result likhte waqt bhi `WHERE attempt = :myAttempt`. Purana "zombie" worker (GC pause se jaaga) ka late result reject ho jaata hai.
5. **Idempotent target**: target `X-Execution-Id` ko apni dedup table mein rakhe. Ye final guarantee hai, kyunki scheduler ki taraf se duplicate kabhi kabhi hoga hi.

```mermaid
sequenceDiagram
    participant W1 as Worker 1
    participant DB as Executions DB
    participant W2 as Worker 2
    participant T as Target service
    W1->>DB: claim exec-42 (attempt 1, lease 60s)
    W1->>T: POST with X-Execution-Id exec-42
    Note over W1: GC pause / crash, no heartbeat
    W2->>DB: reaper sees lease expired, claim exec-42 (attempt 2)
    W2->>T: POST again, same X-Execution-Id
    T-->>W2: already done (dedup), 200
    W2->>DB: complete where attempt = 2, ok
    W1->>DB: complete where attempt = 1, rejected (fenced)
```

::: interview
"Exactly once guarantee karoge?" ka sahi jawab: "Network failure ke saath pure exactly-once delivery possible nahi. Main at-least-once trigger deta hoon, har run ka deterministic execution ID, leases + fencing se duplicate window chhoti karta hoon, aur target idempotent hota hai. Effect exactly-once." Ye line seedha L5 signal hai.
:::

### 5. Retries, missed runs aur overlap

**Retries with exponential backoff + jitter** ([hld-21](#/topic/hld-21)): `delay = min(maxBackoff, initial × 2^(attempt−1))`, phir random jitter (e.g. 0–100% "full jitter"). Bina jitter ke, ek downstream outage ke baad hazaron jobs ek saath retry karke use dobara gira dete hain. Max attempts ke baad `DEAD` + dead-letter topic + owner ko alert. Retry kab nahi: 4xx (bad request) pe retry bekaar; 5xx, timeout, 429 pe retry.

**Timeout**: har job ka `timeoutSec`. Worker target call pe timeout lagaye; lease time > timeout + buffer.

**Missed runs (misfire)**: scheduler 2 ghante down raha, hourly job ke 2 runs chhoot gaye. Policy per job (Quartz ke "misfire instructions" jaisa idea):

| Policy | Behaviour | Use case |
|---|---|---|
| FIRE_ONCE | Ek baar abhi chalao, baaki skip, next normal slot | Cleanup, sync, "latest state" jobs |
| FIRE_ALL | Har missed slot ka ek run (catch-up), scheduled_time ke saath | Hourly billing / reports jahan har slot chahiye |
| SKIP | Missed sab skip, next slot pe chalo | Notifications jinka time nikal gaya ("good morning" shaam ko bekaar) |

Detection simple hai: dispatch ke time `now − next_run_at > misfireThreshold` (e.g. 60 s) toh misfire.

**Overlap**: har 5 minute wala job 7 minute chala, agla run due. Policy: `SKIP` (pichla chal raha hai toh ye skip), `QUEUE` (khatam hone pe chalao), `ALLOW` (parallel chalne do). Check: koi execution `RUNNING` hai is job ka? Default SKIP safest hai.

**Thundering herd at :00**: lakhon jobs `0 * * * *` pe. Options: job create karte waqt deterministic jitter suggest/apply karo (e.g. `hash(job_id) % 60` seconds offset, jab owner "exact time" flag na de), pre-load next minute ka bucket pehle se, aur workers ko autoscale karo top-of-hour se pehle (predictable peak).

## Trade-offs and alternatives

| Decision | Option A | Option B | What we chose and why |
|---|---|---|---|
| Who scans | Single leader | Partitioned shards | Partitioned + SKIP LOCKED: scale bhi, failover gap chhota, duplicate-safe. Leader sirf chhote setup pe. |
| Due-job lookup | Scan all + evaluate cron | Precomputed `next_run_at` + index | Precomputed: query sirf due rows touch karti hai. |
| Store | SQL (SKIP LOCKED, transactions) | NoSQL time buckets | Jobs: sharded SQL. History: NoSQL/partitioned with TTL. Bahut badi scale pe jobs bhi time-bucketed NoSQL. |
| Dispatch | Scheduler seedha target call kare | Scheduler → Kafka → workers | Kafka: burst buffer, workers alag scale, slow targets scheduler ko block nahi karte. |
| Guarantee | At-most-once (never duplicate) | At-least-once + idempotency key | At-least-once: missed job zyada bura hai, duplicate ko target dedup karta hai. |
| Near-term timers | DB poll every second | Redis ZSET / timing wheel pre-loader | DB poll by default; pre-loader jab precision ya burst demand kare. |
| Misfire | One global rule | Per-job policy | Per-job: billing ko catch-up chahiye, notification ko skip. |

## Failures, bottlenecks and scaling

**10x pe kya tootega:**

- **Top-of-hour burst** (1M+/s for seconds): DB due query aur Kafka publish dono. Fix: jitter, pre-loading next minute, more shards, Kafka partitions badhao; trigger delay SLO "p99 < 5 s" isi burst ke liye hai.
- **Hot tenant**: ek team ne 1 crore jobs ek hi minute pe daale. Per-tenant quotas aur rate limits ([hld-20](#/topic/hld-20)), aur per-tenant Kafka topics/priorities taaki ek tenant baaki ko starve na kare.
- **Slow targets**: target service 30 s le rahi hai, workers ki threads phans gayi. Per-target concurrency limits, timeouts, circuit breaker (target down hai toh retries jaldi mat jalaao).
- **Execution history growth**: 150 GB/day. TTL / time partitions drop karo, cold data object storage mein.

**Failure scenarios:**

| Failure | What happens | Recovery |
|---|---|---|
| Scheduler node dies | Uske shards ka scan ruk gaya | Lease expire → shards doosre nodes ko; jobs `next_run_at` mein safe hain, misfire policy se fire |
| Worker dies mid-job | Execution RUNNING phansa | Reaper lease expiry pe re-queue, attempt+1 (fencing) |
| Kafka down | Dispatch ruk gaya | Outbox table mein pending; Kafka wapas aane pe drain |
| DB shard down | Us shard ke jobs late | Replica failover; scheduler due query wapas chalayega, kuch miss nahi |
| Clock skew between nodes | Jobs thoda jaldi/der se | `now()` DB ka use karo (ek source of time), NTP monitor |
| Target down for hours | Retries khatam → DEAD | DLQ + owner alert + "replay from DLQ" API |

**Monitoring jo matter karta hai:**

- **Trigger lag** (actual dispatch − scheduled time), p50/p99, per shard. Ye main SLO hai.
- **Overdue count**: `next_run_at < now − 1 min` wali ACTIVE jobs. Non-zero aur badh raha hai = scheduler peeche.
- Kafka consumer lag, worker utilisation, lease expiries/min (worker crashes ka signal), DLQ rate per tenant, duplicate-claim conflicts.
- "Dead man's switch": ek synthetic canary job har minute chalao; na chale toh page.

## How to run this in a 45-minute interview

| Minutes | What to do |
|---|---|
| 0–5 | Clarify: trigger-only vs run code, cron + one-off, scale, precision, guarantees, misfire |
| 5–9 | Estimates: ~500M/day, ~5K/s avg, top-of-hour 20–50× burst, ~1 TB jobs, 150 GB/day history |
| 9–13 | API: create job (cron + tz, target, retry), executions list, deterministic execution ID |
| 13–18 | Data model: jobs with `next_run_at` + partial index, executions with lease fields |
| 18–26 | HLD: API → DB → schedulers (shards) → Kafka → workers → targets; reaper |
| 26–40 | Deep dives: due query + SKIP LOCKED, leader vs partitioned, leases/fencing/idempotency, retries + misfire |
| 40–45 | Burst handling, failures, trigger-lag monitoring |

**L4 (SDE-2) answer must cover:** precomputed `next_run_at` with index, avoiding duplicate firing across nodes (leader or SKIP LOCKED), worker leases + reaper, retries with backoff, at-least-once + idempotent targets, execution history.

**L5 extras:** partitioned shard ownership with rebalance + fencing tokens, deterministic execution IDs, time-bucketed NoSQL alternative, timing wheel / pre-loader for precision, misfire and overlap policies, top-of-hour jitter, DST, per-tenant isolation, trigger-lag SLO.

**Common follow-ups:**

- *"Job ko cancel karna hai jab woh queue mein hai?"* Job status `DELETED`/`PAUSED` set karo; worker claim karte waqt job status check kare aur skip kare. Already running ko cancel = target ko cancel API.
- *"Exactly 1 second precision chahiye?"* Pre-loader: agle 5 minute ke jobs memory timing wheel mein, dispatch wahan se; DB sirf durability.
- *"Priority jobs?"* Alag Kafka topics (high/normal/low) aur workers high ko pehle consume karein; per-tenant quotas.
- *"Cron ko UTC mein store karoge?"* Expression + timezone store karo, `next_run_at` UTC mein compute. Sirf UTC cron rakha toh DST wale users ka "9 AM" khisak jaayega.
- *"Kafka ke bina?"* Workers seedha DB se `SKIP LOCKED` se claim karein (db-scheduler style). Chhote scale pe simpler; burst buffer aur fan-out ke liye Kafka.

## Quick recap

- Scheduler = jobs DB + "due jobs" finder + dispatcher + workers + retry/reaper. Logic target service mein, scheduler sirf trigger karta hai.
- **`next_run_at` precompute + partial index** `(shard_id, next_run_at) WHERE ACTIVE`; due query range scan, `LIMIT` + `FOR UPDATE SKIP LOCKED`.
- NoSQL mein time buckets `(minute_bucket, shard)` partitions; near-term ke liye Redis ZSET / timing wheel pre-loader.
- Duplicate firing se bachne ke liye: single leader (lease, fencing) ya **partitioned shards** + SKIP LOCKED + unique `execution_id`.
- Exactly-once possible nahi: **at-least-once + deterministic execution ID + leases/heartbeats/fencing + idempotent targets**.
- Retries: exponential backoff + jitter, max attempts, DLQ. Misfire policies: FIRE_ONCE / FIRE_ALL / SKIP. Overlap: SKIP / QUEUE / ALLOW.
- Top-of-hour burst: jitter, pre-load, autoscale. Main metric: trigger lag aur overdue count.

::: card
@q Scheduler "abhi kaun se jobs due hain" efficiently kaise nikaalta hai?
@a Har job ka `next_run_at` pehle se compute karke store karta hai aur `(shard_id, next_run_at) WHERE status='ACTIVE'` pe partial index rakhta hai. Due query = `next_run_at <= now` range scan with LIMIT, toh sirf due rows touch hoti hain. Fire hone pe `next_run_at` agle cron slot pe advance. Saare jobs scan karke cron evaluate karna kabhi nahi.
:::

::: card
@q `FOR UPDATE SKIP LOCKED` scheduler mein kyun useful hai?
@a Do nodes same due rows uthane ki koshish karein toh pehla rows lock karta hai, doosra unhe block hue bina skip karke agle rows uthata hai. Duplicate claim nahi, waiting nahi. Isse DB khud work queue ban jaata hai; db-scheduler / Quartz clustered isi idea pe chalte hain.
:::

::: card
@q Single leader scheduler vs partitioned schedulers?
@a Leader: etcd/ZooKeeper lease, ek node scan karta hai; simple, par throughput ek node tak, failover gap (lease timeout), two-leader risk ke liye fencing. Partitioned: jobs shards mein, coordinator har node ko shards deta hai; horizontal scale, ek node ka failure sirf uske shards ko late karta hai. Badi scale pe partitioned + SKIP LOCKED.
:::

::: card
@q Exactly-once job execution guarantee kar sakte ho?
@a Pure exactly-once nahi: worker ne target call kiya aur response se pehle mar gaya toh pata hi nahi chalega. Isliye at-least-once trigger + deterministic `execution_id = job_id:scheduled_time` + leases aur fencing se duplicate window chhoti, aur target idempotent (execution ID pe dedup). Effect exactly-once.
:::

::: card
@q Worker lease aur heartbeat kaise kaam karte hain?
@a Worker execution claim karta hai: `status=RUNNING, attempt+1, lease_until=now+60s`, sirf tab jab PENDING ho ya purani lease expire ho chuki ho. Lambe job mein har ~20 s heartbeat se lease badhata hai (WHERE attempt = mine). Worker mara toh lease expire, reaper ya doosra worker reclaim karta hai with attempt+1.
:::

::: card
@q Fencing token scheduler mein kya problem solve karta hai?
@a Zombie worker: GC pause se jaaga worker sochta hai lease abhi uski hai aur late result likhta hai. `attempt` number fencing token hai: result aur heartbeat `WHERE attempt = myAttempt` ke saath, toh purane attempt ka write reject ho jaata hai kyunki naye worker ne attempt badha diya.
:::

::: card
@q Cassandra/DynamoDB mein due jobs kaise store karoge?
@a Time-bucketing: partition key `(minute_bucket, shard)`, clustering `(run_at, job_id)`. Scheduler har minute ke saare shard partitions parallel padhta hai, dispatch karke bucket checkpoint karta hai. Shard se ek minute ka load spread hota hai, aur crash ke baad last checkpoint se resume.
:::

::: card
@q Misfire policies kaun si hain?
@a Scheduler down tha aur runs chhoot gaye: FIRE_ONCE (ek baar abhi chalao, baaki skip; sync/cleanup), FIRE_ALL (har missed slot ka catch-up run; billing/hourly reports), SKIP (sab chhodo, next slot; time-sensitive notifications). Per job configurable.
:::

::: card
@q Retries mein jitter kyun zaroori hai?
@a Bina jitter ke, downstream outage ke baad saare failed jobs same backoff schedule pe ek saath retry karte hain aur recover hoti service ko phir gira dete hain (thundering herd). Exponential backoff + random jitter retries ko time mein phaila deta hai. Saath mein max attempts, DLQ, aur 4xx pe retry nahi.
:::

::: card
@q Top-of-the-hour burst kaise handle karoge?
@a Bahut log `0 * * * *` likhte hain, toh :00 pe 20–50× load. Jahan exact time zaroori nahi wahan `hash(job_id) % 60` seconds ka deterministic jitter, next minute ke due jobs pehle se pre-load, Kafka buffer, aur predictable peak se pehle workers autoscale. SLO bhi "p99 trigger lag < 5 s" jaisa realistic rakho.
:::

::: card
@q Cron job timezone aur DST ke saath kaise store karoge?
@a Cron expression + IANA timezone (Asia/Kolkata) store karo, aur har run ke baad agla `next_run_at` us timezone mein compute karke UTC mein save karo. DST gap (02:30 exist nahi karta) aur overlap (01:30 do baar) ke liye policy: gap mein next valid time, overlap mein ek hi baar.
:::

::: quiz
@q 5 crore jobs mein se "abhi due" jobs dhoondhne ka sahi tareeka?
@options
- Har second saare jobs padho aur cron expression evaluate karo
- `next_run_at` precompute karke index karo, aur `next_run_at <= now` range query with LIMIT
- Har job ke liye ek alag thread jo sleep karta hai
- Har job ko Redis mein TTL ke saath daalo aur expiry event pe chalao
@answer 2
@explain Precomputed `next_run_at` + index se query sirf due rows touch karti hai. Full scan crore rows pe impossible hai. Redis keyspace expiry events best-effort hain aur expiry exact time pe guarantee nahi hoti, toh trigger mechanism ke liye unreliable.
:::

::: quiz
@q Teen scheduler nodes ek saath due-jobs query chalate hain. Duplicate firing rokne ke liye sabse simple DB-level tool?
@options
- SELECT ... FOR UPDATE SKIP LOCKED
- SERIALIZABLE isolation har query pe
- Teeno nodes ko alag alag time pe chalao
- SELECT ... LOCK IN SHARE MODE
@answer 1
@explain SKIP LOCKED se ek node ke locked rows doosre nodes skip karte hain, block nahi hote. Unique execution_id ke saath duplicate claim practically khatam.
:::

::: quiz
@q Worker ne target ko call kiya, target ne kaam kar diya, response aane se pehle worker crash. Scheduler kya karega aur duplicate effect kaise rukega?
@options
- Scheduler kuch nahi karega, job miss ho jaayegi
- Lease expire hone pe retry karega; target same execution ID pe dedup karega
- Scheduler target se poochhega ki kaam hua ya nahi, hamesha
- Kafka exactly-once mode is case ko handle kar leta hai
@answer 2
@explain At-least-once: lease expiry ke baad reaper re-queue karta hai. Duplicate effect target side pe deterministic execution ID dedup se rukta hai. Kafka transactions target ke HTTP side-effect ko cover nahi karte.
:::

::: quiz
@q Fencing token (attempt number) ka kaam kya hai?
@options
- Retries ki ginti karna, aur kuch nahi
- Purane (zombie) worker ke late heartbeat ya result write ko reject karna
- Job ki priority set karna
- Cron expression validate karna
@answer 2
@explain Naya worker claim karte waqt attempt badhata hai. Purana worker apne purane attempt ke saath write karega toh `WHERE attempt = ?` match nahi karega, write reject.
:::

::: quiz
@q Scheduler 3 ghante down tha. Ek hourly billing job jiske har slot ka run chahiye, uske liye kaunsi misfire policy?
@options
- SKIP
- FIRE_ONCE
- FIRE_ALL (catch-up har missed slot ke liye)
- Job delete karke naya banao
@answer 3
@explain Billing jaise jobs mein har slot ka kaam zaroori hai, toh har missed scheduled_time ka ek run (catch-up). Cleanup jaise jobs ke liye FIRE_ONCE kaafi, aur time-sensitive notifications ke liye SKIP.
:::

::: quiz
@q Cassandra jaise store mein due jobs ke liye partition key kya achhi hai?
@options
- Sirf job_id
- Sirf run_at timestamp
- (minute_bucket, shard), clustering by run_at
- tenant_id
@answer 3
@explain Cassandra mein partition key pe equality chahiye. Minute bucket se "is minute ke jobs" ek jagah aate hain, aur shard us minute ke load ko kai partitions/nodes mein baant deta hai taaki hot partition na bane.
:::

::: quiz
@q Single-leader scheduler ki sabse badi kamzori kya hai?
@options
- Duplicates kabhi nahi hote, toh koi kamzori nahi
- Throughput ek node tak limited aur failover ke time lease timeout tak koi job fire nahi hoti
- Leader election possible hi nahi hai
- Isme cron expressions support nahi hote
@answer 2
@explain Ek hi node sab dispatch karta hai, toh burst mein bottleneck, aur leader marne pe naye leader tak (lease timeout) gap. Plus GC pause wale purane leader ke liye fencing chahiye.
:::
