# AWS core services cheat sheet

> System design interview mein AWS naam lene se pehle requirement bolo ("mujhe durable queue chahiye with retries"), phir service ("isliye SQS + DLQ"). Service yaad rakhna aasan hai, **kyun** wala part hi marks dilata hai.

Basics: **Region** (e.g. `ap-south-1` Mumbai) = alag geographic area; har region mein multiple **Availability Zones** (AZ = isolated data centers, low-latency link). High availability = kam se kam 2 AZ. **Edge locations** = CloudFront / Route 53 ke PoPs.

## 1. Which service for what

| Need | Service |
|---|---|
| Virtual servers | EC2 |
| Containers | ECS (AWS-native) / EKS (Kubernetes); Fargate = serverless compute for both |
| Event-driven functions | Lambda |
| Object storage (files, images, backups, data lake) | S3 |
| Disk for one EC2 / shared NFS file system | EBS / EFS |
| Managed relational DB | RDS, Aurora |
| NoSQL key-value at any scale | DynamoDB |
| In-memory cache | ElastiCache (Valkey, Redis OSS, Memcached) |
| Queue (decouple, buffer, retries) | SQS |
| Pub/sub fan-out (push) | SNS |
| Event bus with content-based routing, SaaS events, schedules | EventBridge |
| Ordered real-time streams with replay | Kinesis Data Streams / MSK (managed Kafka) |
| Workflow orchestration (saga, retries, waits) | Step Functions |
| CDN | CloudFront |
| DNS | Route 53 |
| Load balancing | ELB: ALB / NLB / GWLB |
| HTTP / WebSocket API front door | API Gateway |
| Permissions / end-user sign-in | IAM / Cognito |
| Secrets, config / encryption keys | Secrets Manager, SSM Parameter Store / KMS |
| Metrics, logs, alarms / tracing / API audit | CloudWatch / X-Ray / CloudTrail |
| Infrastructure as code | CloudFormation, CDK |
| SQL on files in S3 / data warehouse / search | Athena / Redshift / OpenSearch |
| Web firewall / DDoS protection | WAF / Shield |

## 2. EC2

- **Families:** General purpose `M`, burstable `T` (CPU credits), Compute `C`, Memory `R` / `X`, Storage `I` / `D`, Accelerated `P` / `G` / `Inf` / `Trn`.
- **Name decode:** `m7g.large` → family `m`, generation `7`, `g` = Graviton (ARM, better price-performance), size `large`. Other letters: `a` AMD, `i` Intel, `d` local NVMe, `n` extra network.
- AMI = image; user data = boot script; **instance profile** = IAM role for the instance (never put access keys on a box); use **IMDSv2** (token-based metadata, blocks SSRF tricks).

| Pricing | Commitment | Discount | Use for |
|---|---|---|---|
| On-Demand | none, per second (Linux) | — | spiky, short, unknown workloads |
| Reserved Instances | 1 or 3 years, specific instance family | up to ~72% | steady baseline |
| Savings Plans | 1 or 3 years of $/hour spend | Compute SP up to ~66% (also Fargate, Lambda); EC2 Instance SP up to ~72% | steady baseline, more flexible than RIs |
| Spot | none; AWS can reclaim with a **2-minute warning** | up to ~90% | stateless, batch, CI, fault-tolerant workers |
| Dedicated Hosts | physical server | — | licensing / compliance |

## 3. S3

- Bucket (globally unique name, lives in one region) + key → object. Object max **5 TB**; single PUT max 5 GB; use **multipart upload** above ~100 MB.
- Durability 11 nines (99.999999999%). Performance: ~3,500 writes/s and ~5,500 reads/s **per prefix** → spread keys across prefixes for scale.
- **Consistency:** strong read-after-write for PUT, DELETE and LIST since Dec 2020. Concurrent writers → last writer wins; conditional writes (`If-None-Match` / `If-Match`) give optimistic concurrency.
- **Presigned URL:** time-limited URL signed with the creator's credentials → browser uploads/downloads directly to S3, your server stays out of the data path.
- **Lifecycle rules:** transition (Standard → IA after 30 days → Glacier) and expiration; also "abort incomplete multipart uploads".
- Versioning, replication (CRR / SRR, needs versioning), Object Lock (WORM), event notifications → Lambda / SQS / SNS / EventBridge.
- Security: Block Public Access is on by default, all new objects encrypted (SSE-S3) by default. Bucket policy + IAM decide access.

| Storage class | Access | Notes |
|---|---|---|
| Standard | frequent, ms | ≥ 3 AZs |
| Intelligent-Tiering | unknown / changing | auto-moves objects between tiers; small monitoring fee |
| Standard-IA | infrequent, ms | retrieval fee, min 30 days |
| One Zone-IA | infrequent, ms | single AZ → only for re-creatable data |
| Express One Zone | very frequent, single-digit ms | single AZ, directory buckets |
| Glacier Instant Retrieval | ~once a quarter, ms | archive, min 90 days |
| Glacier Flexible Retrieval | minutes to hours | min 90 days |
| Glacier Deep Archive | hours (~12 h standard) | cheapest, min 180 days |

## 4. EBS vs EFS vs S3

| | EBS | EFS | S3 |
|---|---|---|---|
| Type | Block device | File system (NFS) | Object store (HTTP API) |
| Attach | One EC2 at a time (Multi-Attach only for io1/io2) | Thousands of EC2 / containers / Lambdas together | Anyone with permission, from anywhere |
| Scope | Single AZ | Regional (multi-AZ) | Regional |
| Size | You provision (can grow) | Grows automatically | Unlimited |
| Latency | Lowest (sub-ms) | Low ms | Higher (tens of ms) |
| Use | Boot disk, database disk | Shared files, CMS uploads | Static assets, backups, data lake |

EBS types: `gp3` (default SSD; 3,000 IOPS + 125 MB/s baseline regardless of size), `io2` (high IOPS DBs), `st1` / `sc1` (HDD, throughput / cold). Snapshots are incremental and stored in S3. Instance store = ephemeral, data lost on stop.

## 5. RDS vs Aurora

| | RDS | Aurora |
|---|---|---|
| Engines | MySQL, PostgreSQL, MariaDB, Oracle, SQL Server, Db2 | MySQL- and PostgreSQL-compatible |
| Storage | EBS volume per instance | Shared distributed storage: 6 copies across 3 AZs, auto-grows |
| Read scaling | Async read replicas | Up to 15 replicas on the same storage, low lag |
| HA | Multi-AZ standby with sync replication; failover ~1–2 min | Replica promoted, failover typically under ~30 s |
| Extras | — | Serverless v2, Global Database (cross-region), fast cloning |
| Cost | Cheaper for small workloads | Costs more, better throughput and HA |

Multi-AZ = **availability** (standby, not for reads in the classic setup). Read replicas = **read scaling**. Lambda / many short connections → **RDS Proxy** (connection pooling).

## 6. DynamoDB

- Serverless key-value + document DB, single-digit ms at any scale. Item max **400 KB**.
- **Primary key:** partition key only, or partition key + sort key. Partition key decides the physical partition (hash); sort key orders items inside it.
- `Query` = by partition key (+ sort key condition), efficient. `Scan` = reads whole table, avoid.
- Reads: eventually consistent (default) or strongly consistent. Transactions (`TransactWriteItems`) and conditional writes (optimistic locking with a version attribute).

| | GSI | LSI |
|---|---|---|
| Key | Any partition key + optional sort key | Same partition key, different sort key |
| Create | Anytime | Only at table creation |
| Consistency | Eventual only | Eventual or strong |
| Capacity | Its own | Shares the table's |
| Limit | 20 per table (default quota) | 5 per table; 10 GB per partition key value |

- **Capacity modes:** On-demand = pay per request, no planning (good default for new / spiky traffic). Provisioned = set RCU / WCU (+ auto scaling), cheaper for steady load. 1 RCU = 1 strong read/s of up to 4 KB (or 2 eventual); 1 WCU = 1 write/s of up to 1 KB.
- **Hot partitions:** one partition handles ~3,000 RCU / 1,000 WCU. Low-cardinality key (e.g. `status`, today's date) = hot key. Fix: high-cardinality keys, write sharding (`key#0..N` suffix), caching (DAX).
- **DynamoDB Streams:** ordered per-item change log, kept 24 h → Lambda triggers, CDC, materialized views.
- **TTL:** epoch-seconds attribute; expired items are deleted in the background, not exactly on time (can take days) → filter them out in queries. TTL deletes show up in Streams.

## 7. ElastiCache

- Engines: **Valkey / Redis OSS** (data structures, replication, persistence options, cluster mode sharding, Multi-AZ auto-failover) vs **Memcached** (simple, multi-threaded, no replication or persistence). Serverless option available.
- Patterns: cache-aside (lazy loading) + TTL, write-through. Session store, leaderboards (sorted sets), rate limiting counters.

## 8. SQS vs SNS vs EventBridge vs Kinesis

| | SQS | SNS | EventBridge | Kinesis Data Streams |
|---|---|---|---|---|
| Model | Queue, consumers **pull** | Pub/sub, **push** to subscribers | Event bus + rules (content filtering) | Ordered stream (shards), consumers pull |
| Who gets a message | One consumer (competing consumers) | Every subscriber gets a copy | Every matching rule target | Every consuming app reads everything |
| Retention | 4 days default, up to 14 days | None (delivery retries) | None (retries; optional archive & replay) | 24 h default, up to 365 days |
| Ordering | FIFO queues (per message group) | FIFO topics | No | Per shard (partition key) |
| Replay | No | No | Archive & replay | Yes, re-read from any position |
| Best for | Work queues, buffering, decoupling | Fan-out (SNS → many SQS), email / SMS / mobile push | AWS / SaaS event routing, cron schedules | Clickstream, logs, real-time analytics |

**SQS details**
- **Standard:** at-least-once, best-effort ordering, nearly unlimited throughput. **FIFO:** strict order per `MessageGroupId`, exactly-once processing via 5-minute dedup window, queue name ends with `.fifo`, lower throughput.
- **Visibility timeout** (default 30 s, max 12 h): received message hidden from others; delete it after processing, else it reappears and is retried. Set it longer than processing time.
- **DLQ:** redrive policy `maxReceiveCount` → poison messages move to a DLQ; DLQ redrive can send them back.
- **Long polling:** `WaitTimeSeconds` up to 20 s → fewer empty responses, lower cost. Delay queues 0–15 min.
- Classic fan-out: **SNS topic → multiple SQS queues** (each service gets its own durable copy).

## 9. Lambda

- **Limits:** timeout max **15 min**; memory 128 MB – **10,240 MB** (CPU scales with memory); `/tmp` 512 MB – 10 GB; zip package 50 MB zipped / 250 MB unzipped; container image up to 10 GB; sync payload 6 MB.
- **Concurrency:** default 1,000 concurrent executions per region per account (soft limit). Reserved concurrency = cap + guarantee for one function. Provisioned concurrency = pre-warmed environments (no cold start, costs money).
- **Cold start:** new environment → download code, start runtime, run init code. Java + Spring = slowest. Fixes: **SnapStart** (snapshots the initialized environment when you publish a version, restores from it; works on published versions / aliases), provisioned concurrency, smaller jars, less reflection / classpath scanning, GraalVM native image, ARM.
- SnapStart gotcha: everything created during init (random seeds, unique ids, open connections) is shared by every restored copy → re-create them in an after-restore runtime hook.
- **Invocation:** sync (API Gateway, ALB), async (S3, SNS, EventBridge: built-in retries + on-failure destination / DLQ), event source mapping (Lambda polls SQS, Kinesis, DynamoDB Streams, Kafka).
- Pricing: requests + GB-seconds (1 ms billing).

## 10. API Gateway, CloudFront, Route 53

**API Gateway:** REST API (feature-rich: API keys, usage plans, request validation, caching), HTTP API (cheaper, lower latency, JWT authorizers), WebSocket API. Auth: IAM, Cognito, Lambda authorizer, JWT. Default integration timeout 29 s, throttling per account / stage / method.

**CloudFront:** CDN in front of S3 / ALB / any HTTP origin. Keep the S3 bucket private with **Origin Access Control (OAC)**. Cache by TTL / `Cache-Control`, invalidations, signed URLs / cookies, CloudFront Functions & Lambda@Edge, WAF + Shield. ACM certificate for CloudFront must be in **us-east-1**.

| Route 53 policy | Use |
|---|---|
| Simple | One record (can hold several values, returned in random order); no health checks |
| Weighted | Split by weight: canary, A/B, blue-green |
| Latency-based | Send user to the region with lowest latency |
| Failover | Active-passive using health checks |
| Geolocation | By user's continent / country (compliance, localisation) |
| Geoproximity | By distance, with a bias to shift traffic |
| Multivalue answer | Up to 8 healthy records, random (simple client-side LB) |
| IP-based | By client IP range (CIDR) |

**Alias** record: free, points to AWS resources (ALB, CloudFront, S3 website), works at the zone apex (`example.com`). CNAME cannot be used at the apex.

## 11. Load balancers & Auto Scaling

| | ALB | NLB | GWLB |
|---|---|---|---|
| Layer | 7: HTTP/HTTPS, gRPC, WebSocket | 4: TCP, UDP, TLS | 3: IP packets (GENEVE) |
| Routing | Path, host, header, query, method | Port / flow hash | To virtual appliances (firewall, IDS) |
| IPs | DNS name, IPs change | Static IP per AZ (Elastic IP possible), preserves client IP | — |
| Speed | Good | Very high throughput, ultra-low latency | — |
| Targets | Instances, IPs, Lambda, containers | Instances, IPs, ALB | Appliances |
| Extras | OIDC / Cognito auth, redirects, fixed responses, sticky sessions | PrivateLink endpoint services | — |

**Auto Scaling Group:** min / desired / max, launch template, health checks (EC2 or ELB), multi-AZ. Policies: **target tracking** (e.g. keep CPU at 50%, the default choice), step, scheduled, predictive. Lifecycle hooks, warm-up, instance refresh for rolling AMI updates.

## 12. IAM

| Concept | Meaning |
|---|---|
| User | Person / app with long-term credentials (avoid access keys for apps) |
| Group | Set of users sharing policies (no nesting) |
| Role | Identity **assumed** for temporary credentials: EC2 / Lambda / ECS task roles, cross-account, SSO / federation |
| Policy | JSON: `Effect`, `Action`, `Resource`, `Condition` (+ `Principal` in resource-based policies) |
| Identity-based vs resource-based | Attached to user / role vs attached to the resource (S3 bucket policy, SQS policy, KMS key policy) |
| STS | Issues temporary credentials: `AssumeRole`, `AssumeRoleWithWebIdentity` (OIDC: EKS pods, GitHub Actions) |

- **Evaluation:** default deny → explicit `Allow` needed → explicit `Deny` always wins. SCPs (Organizations), permission boundaries and session policies only **limit** max permissions.
- **Least privilege:** start minimal, scope `Resource` ARNs, add conditions, avoid `*`; IAM Access Analyzer can generate policies from real activity.
- Root user: MFA, no access keys, never for daily work. Humans → IAM Identity Center (SSO).

## 13. VPC basics

- **VPC** = your private network in a region (CIDR like `10.0.0.0/16`). **Subnet** = slice of it in **one AZ**. AWS reserves 5 IPs per subnet.
- **Public subnet:** route table has `0.0.0.0/0 → Internet Gateway`; instances need a public IP.
- **Private subnet:** no IGW route. Outbound internet via **NAT Gateway** placed in a public subnet (one per AZ for HA; charged per hour + per GB). Inbound from the internet is not possible.
- **VPC endpoints:** Gateway endpoints for S3 and DynamoDB (free), Interface endpoints (PrivateLink) for other services → reach AWS without NAT.
- Connect VPCs: peering (non-transitive), Transit Gateway (hub). On-prem: Site-to-Site VPN, Direct Connect.

| | Security Group | Network ACL |
|---|---|---|
| Applies to | Instance / ENI | Subnet |
| Rules | Allow only | Allow and deny |
| State | **Stateful**: return traffic auto-allowed | **Stateless**: allow return traffic explicitly (ephemeral ports 1024–65535) |
| Evaluation | All rules together | In rule-number order, first match wins |
| Default | New SG: no inbound, all outbound | Default NACL allows all; a new custom NACL denies all |
| Can reference | Other security groups | CIDR ranges only |

## 14. Observability

- **CloudWatch Metrics:** EC2 basic = 5-min, detailed = 1-min; memory / disk need the CloudWatch agent; custom metrics. **Alarms** → SNS, Auto Scaling, EC2 actions.
- **CloudWatch Logs:** log groups + retention, Logs Insights queries, metric filters (turn log patterns into metrics).
- **X-Ray:** distributed tracing (service map, traces, segments, sampling; header `X-Amzn-Trace-Id`). For new code prefer OpenTelemetry (AWS Distro for OpenTelemetry).
- **CloudTrail** = who called which API (audit). CloudWatch = how the system is performing.

## 15. Classic interview Q&As

**Q1. App ko highly available kaise banaoge?** Stateless app servers in an ASG across ≥ 2 AZs behind an ALB; session state in ElastiCache / DynamoDB; RDS Multi-AZ or Aurora; static files on S3 + CloudFront; Route 53 health checks / failover for multi-region.

**Q2. Private subnet ki EC2 ko internet se patches chahiye.** NAT Gateway in a public subnet + route `0.0.0.0/0 → NAT` in the private route table. AWS services (S3, DynamoDB) ke liye VPC endpoints: sasta aur private.

**Q3. EC2 pe app ko S3 access kaise doge?** IAM role via instance profile with a least-privilege policy for that bucket/prefix. Access keys hard-code kabhi nahi. Optional: bucket policy + gateway endpoint condition.

**Q4. Users 2 GB videos upload karenge.** Backend presigned URL (multipart) deta hai, browser seedha S3 pe upload karta hai; S3 event → SQS / Lambda → processing pipeline; CloudFront se delivery.

**Q5. SQS vs SNS vs Kinesis?** One consumer per message, buffering → SQS. Fan-out to many → SNS (usually into SQS queues). Ordered stream, many readers, replay → Kinesis / MSK.

**Q6. Java Lambda cold start kam karo.** SnapStart, provisioned concurrency for critical paths, smaller deployment, lazy init, avoid heavy reflection frameworks, more memory (= more CPU), ARM.

**Q7. DynamoDB hot partition?** Better key design (high cardinality), write sharding with suffixes, DAX / cache for hot reads, on-demand mode for bursts.

**Q8. Security group vs NACL?** SG stateful, instance level, allow-only; NACL stateless, subnet level, allow + deny, ordered rules. Block a specific bad IP → NACL deny.

**Q9. AWS bill kam karo.** Right-size, Graviton, Savings Plans for the baseline, Spot for stateless workers, S3 lifecycle / Intelligent-Tiering, delete idle EBS / old snapshots, VPC endpoints instead of NAT data charges, CloudFront caching.
