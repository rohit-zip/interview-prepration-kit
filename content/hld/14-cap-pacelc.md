# CAP, PACELC & consistency models

[hld-10](#/topic/hld-10) mein humne data ki copies banayi (replication), [hld-11](#/topic/hld-11) mein data ko tukdon mein baanta (sharding). Jaise hi ek hi data ki **do copies do alag machines pe** hoti hain, ek sawaal hamesha khada rehta hai: "Agar dono copies ek doosre se baat na kar paayein, ya baat karne mein time lage, toh user ko kya dikhaayein?" Purana data dikha dein (fast, available), ya ruk jaayein jab tak copies agree na karein (correct, par slow ya error)?

Yeh chapter is sawaal ki poori vocabulary deta hai: **CAP** (partition ke waqt kya chunoge), **PACELC** (normal din mein kya chunoge), aur **consistency models** (linearizable, sequential, causal, read-your-writes, eventual), jo batate hain ki "consistent" ka matlab exactly kya hai. Interview mein "Yeh system CP hai ya AP?" sunte hi jo log seedha ek akshar bol dete hain, unse alag dikhne ke liye yeh chapter hai.

## Pehle problem samjho: copies aur network

Ek simple setup socho. Tumhare paas ek bank-like "wallet" service hai. Balance do servers pe copy hai: ek **Mumbai** mein, ek **Delhi** mein (replication, taaki ek gire toh doosra chale). Normal din mein Mumbai pe write aati hai, woh Delhi ko bhejta hai, dono same.

Ab ek din Mumbai aur Delhi ke beech ki fiber cut ho gayi. Dono servers zinda hain, dono ke paas users aa rahe hain, par **ek doosre se baat nahi kar sakte**. Ise **network partition** kehte hain.

```mermaid
flowchart LR
    U1["Users (west)"] --> M[("Mumbai copy: balance 500")]
    U2["Users (north)"] --> D[("Delhi copy: balance 500")]
    M -.-x|"link cut (partition)"| D
```

Ab ek user Mumbai pe 300 rupaye nikalta hai. Mumbai mein balance 200. Delhi ko pata nahi chala. Usi waqt koi Delhi pe balance poochhe, ya 400 nikaalne ki koshish kare, toh Delhi ke paas sirf do raaste hain:

1. **Jawab do, jo tumhare paas hai**: "500 hai, 400 nikal lo." User khush, system "available", lekin data **galat** (overdraft ho gaya).
2. **Mana kar do**: "Abhi Mumbai se confirm nahi ho pa raha, baad mein try karo." Data galat nahi hua, lekin us user ke liye system **unavailable**.

Teesra raasta nahi hai. Network kata hai, Delhi jaadu se Mumbai ki baat nahi jaan sakta. **Yahi CAP theorem ka poora saar hai.** Baaki sab is kahani ki precise language hai.

## CAP theorem: sahi statement

Eric Brewer ne 2000 mein yeh idea ek conjecture ke roop mein diya, aur 2002 mein Seth Gilbert aur Nancy Lynch ne ise formally prove kiya. Teen letters:

| Letter | Popular matlab | **Asli (theorem wala) matlab** |
|---|---|---|
| **C**: Consistency | "Data sahi hai" | **Linearizability**: system aisa behave kare jaise data ki sirf **ek** copy ho, aur har operation ek pal mein atomically hua ho. Write complete hone ke baad har read naya value dikhaaye |
| **A**: Availability | "System up hai, 99.99%" | **Har non-failed node** jo request paaye, usse (error nahi, asli) **response** de, kabhi na kabhi. "Kuch nodes jawab dein" kaafi nahi |
| **P**: Partition tolerance | "Network fail handle karta hai" | Nodes ke beech messages kitne bhi drop ya delay hon, system apni guarantees ke saath chalta rahe |

Aur theorem ka **sahi** statement:

> Jab network partition ho, tab ek system **linearizable consistency** aur **total availability** dono ek saath nahi de sakta. Usse ek chunna padega.

Popular version "teen mein se koi do chuno" misleading hai, aur interviewer ise jaanta hai. Kyun? Agla section.

### Partition optional nahi hai

"CA system" ka matlab hoga: "Main partition tolerate nahi karunga." Lekin partition koi feature nahi jo tum band kar do. Network cable katti hai, switch reboot hota hai, GC pause mein ek node 30 second tak chup ho jaata hai (baaki nodes ke liye yeh partition jaisa hi dikhta hai), cloud mein do AZs ke beech packet loss hota hai. Jaise hi data ek se zyada machine pe hai aur beech mein network hai, **partition hoga hi**, sirf "kab" ka sawaal hai.

Toh asli choice sirf yeh hai: **partition hone pe C chhodoge ya A?**

- **CP**: partition ke waqt consistency bachao. Jo side majority / leader se baat nahi kar paa rahi, woh error ya timeout degi.
- **AP**: partition ke waqt availability bachao. Har side apne paas jo hai usse jawab degi, chahe stale ho, aur baad mein copies ko milaya jaayega (conflict resolution).

"CA" sirf ek single-node system ke liye meaningful hai (ek Postgres box, koi replica nahi). Woh "partition tolerate karta hai" nahi, balki usme partition ka sawaal hi nahi, kyunki copy hi ek hai. Par woh machine gayi toh sab gaya, toh yeh distributed system ka jawab nahi hai.

::: interview
Interviewer: "Kya hum CA system bana sakte hain?" Achha jawab: "Distributed system mein partitions avoid nahi kar sakte, toh P chhodna option nahi hai. Real choice yeh hai ki partition ke time consistency chhodein ya availability. Partition nahi hai tab dono mil sakte hain, aur us waqt ka trade-off latency vs consistency hai, jise PACELC batata hai."
:::

### Partition ke waqt: CP vs AP, ek worked example

Wahi wallet. Partition hua. Dekho dono designs kaise behave karte hain:

| Event | CP design | AP design |
|---|---|---|
| Mumbai pe withdraw 300 | Mumbai ko majority / Delhi ka ACK chahiye. Nahi mila: **error** ("try later"), ya agar Mumbai majority side pe hai toh success | Mumbai local copy update karke **success** (balance 200) |
| Delhi pe "balance?" | Minority side: error ya timeout | **500** dikhata hai (stale) |
| Delhi pe withdraw 400 | Error | **Success** (Delhi copy 100) |
| Partition theek hua | Kuch nahi karna, copies kabhi alag hui hi nahi | Do conflicting histories: total 700 nikal gaye, 500 the. **Reconcile** karna padega (overdraft, manual fix, ya business rule) |

Ab socho kaunsa sahi hai. **Bank balance**: CP, kyunki galat paisa dena aur baad mein wasoolna mehenga aur illegal-ish hai. **Shopping cart**: AP, kyunki partition mein "cart add nahi hua" bolna sale khona hai, aur baad mein do carts ka union le lo (Amazon ke Dynamo paper ki famous example yahi thi). **Likes count**: AP, 5 second purana count kisi ko farak nahi padta.

Yahi asli lesson hai: **CP ya AP database ki property kam, data aur operation ki property zyada hai.** Ek hi app mein payment CP chahiye, product reviews AP chal jaayenge.

### Real systems: kaun kis taraf jhukta hai

| System | Partition pe default behaviour | Kyun |
|---|---|---|
| **etcd, ZooKeeper, Consul** | CP | Raft / Zab majority: minority side writes reject karti hai. Inka kaam hi leader election aur config jaisa "sach" store karna hai ([hld-15](#/topic/hld-15)) |
| **Google Spanner, CockroachDB, YugabyteDB, TiDB** | CP | Har shard ka Raft / Paxos group; majority ke bina writes nahi |
| **HBase** | CP | Ek region ek hi RegionServer pe; woh gaya toh region reassign hone tak unavailable |
| **MongoDB (default settings)** | CP-leaning | Writes sirf primary pe; partition mein minority side ka primary step down karta hai, election tak writes band |
| **Cassandra, ScyllaDB, Riak** | AP (tunable) | Leaderless; `ONE` level pe koi bhi zinda replica jawab de deta hai. `QUORUM` pe zyada C, kam A |
| **DynamoDB (default reads)** | AP-leaning | Eventually consistent reads default; strongly consistent read option alag se |
| **Amazon S3** | Strong read-after-write (December 2020 se) | Pehle new objects ke liye read-after-write tha par overwrite/delete eventually consistent the; ab strong |
| **DNS, CDN caches** | AP | Purana record / cached copy dena error se behtar; TTL pe converge |

## CAP ki common galatfehmiyan

Interviews mein CAP ke saath sabse zyada galat baatein bolte hain. Ek list bana lo:

1. **"Teen mein se do chuno."** Nahi. P chunna-na-chunna tumhare haath mein nahi. Choice sirf partition ke dauran C vs A hai.
2. **"Humara DB CP hai, toh hamesha consistent hai."** CAP ka C sirf **linearizability** hai, aur ek single object (register) ke baare mein hai. Transactions, multi-row invariants, isolation levels ([sql-14](#/topic/sql-14)) CAP ke scope mein hi nahi.
3. **"AP matlab consistency bilkul nahi."** AP sirf yeh kehta hai ki partition ke waqt linearizability nahi milegi. Eventual, causal, read-your-writes jaise kamzor par useful guarantees phir bhi mil sakte hain (neeche).
4. **"CAP ki availability = 99.99% uptime."** Nahi. CAP ki A bahut strict hai: **har** non-failed node ko jawab dena hai. Ek CP system (jaise Spanner) practically 99.999% available ho sakta hai, kyunki partitions rare hain aur majority side chalti rehti hai. Brewer ne 2017 mein Spanner ke baare mein yahi likha: technically CP, par itna available ki users ke liye "effectively CA".
5. **"CAP latency ke baare mein kuch nahi bolta, toh latency irrelevant hai."** Ulta: zyada tar time partition **nahi** hota, aur us waqt bhi consistency ki keemat latency mein chukani padti hai. Isi gap ko PACELC bharta hai.
6. **"Ek database ko ek label do."** Kai databases ki behaviour config, consistency level aur operation pe depend karti hai. Martin Kleppmann ka 2015 ka blog "Please stop calling databases CP or AP" isi pe hai. Better hai bolo: "Cassandra `QUORUM` read + `QUORUM` write ke saath, partition mein minority side pe requests fail hongi."
7. **"Partition = poora data center gaya."** Partition chhota bhi hota hai: ek node ka NIC kharab, ek rack switch, asymmetric partition (A, B tak pahunch sakta hai par B, A tak nahi), ya bas itna lamba GC pause ki doosre maan lein node mar gaya.

::: warn
"CAP mein Consistency" aur "ACID mein Consistency" bilkul alag cheezein hain. ACID ka C = transaction ke baad DB ke invariants (constraints, foreign keys, business rules) valid rahein. CAP ka C = linearizability (ek copy jaisa behaviour). Interview mein dono ko mix karna turant pakda jaata hai.
:::

## PACELC: jab partition nahi hai tab bhi trade-off

CAP sirf partition ke time ki baat karta hai, jo saal mein shayad kuch minutes hota hai. Baaki 99.9% time kya? Daniel Abadi ne 2010 mein (blog) aur 2012 mein (IEEE Computer paper) **PACELC** diya:

> **if P**artition: choose **A**vailability or **C**onsistency;
> **E**lse (normal operation): choose **L**atency or **C**onsistency.

Normal din mein latency kyun? Kyunki strong consistency ke liye write ko **doosri copies tak pahunchna aur ACK aana** padega, ya read ko leader / majority se confirm karna padega. Copy doosre region mein hai toh har write pe ek cross-region round trip (Mumbai ↔ Virginia ~200 ms). Agar yeh nahi chahiye toh local copy se turant jawab do, par woh stale ho sakti hai.

```mermaid
flowchart TD
    Q{"Partition hai?"} -->|Haan| PA["A: har side jawab de (stale ho sakta hai)"]
    Q -->|Haan| PC["C: minority side error de"]
    Q -->|Nahi| EL["L: local copy se turant jawab"]
    Q -->|Nahi| EC["C: majority / leader se confirm, phir jawab"]
```

### PACELC classification

| System | P → ? | E → ? | Label | Note |
|---|---|---|---|---|
| Dynamo (paper), Cassandra, Riak | A | L | **PA/EL** | Default low-consistency levels; tunable |
| DynamoDB (default reads) | A | L | PA/EL | Strongly consistent read option se EC jaisa |
| Spanner, CockroachDB, etcd, VoltDB, HBase | C | C | **PC/EC** | Har write majority ke saath; latency ki keemat |
| MongoDB (Abadi ki 2012 classification) | A | C | PA/EC | Normal mein primary se reads (C); purane versions mein failover pe unreplicated writes rollback ho sakti thi. Modern defaults (`w: "majority"`) isse PC ki taraf le jaate hain |
| Yahoo PNUTS | C | L | PC/EL | Har record ka master; local reads stale ho sakti hain |

Is table ko ratna nahi hai. Point yeh hai ki **PC/EC systems** (Spanner type) har request pe coordination ki latency dete hain, aur **PA/EL systems** (Cassandra type) har request pe fast hain par staleness dete hain. Aur zyada tar modern DBs **tunable** hain, toh label query-level pe badal sakta hai.

### Numbers mein latency ki keemat

Approximate numbers ([hld-07](#/topic/hld-07) ke latency table se):

| Setup | Strong write ki extra latency | Weak / local write |
|---|---|---|
| Ek AZ ke andar 3 replicas | ~0.5–2 ms (ek round trip) | ~0.1–0.5 ms |
| Ek region, 3 AZs | ~1–3 ms | ~0.5 ms |
| 3 regions (India, Europe, US) | ~100–250 ms (majority tak round trip) | ~1 ms local |

Ek region ke andar strong consistency lagbhag "free" hai (kuch milliseconds). **Multi-region mein woh mehengi ho jaati hai.** Isliye global apps aksar ek hybrid karte hain: user ka data uske "home region" mein strong, aur cross-region copies async (EL).

::: tip
PACELC ka E wala hissa interview mein zyada kaam aata hai, kyunki design discussion 95% normal operation ka hota hai. Bolo: "Profile reads ke liye local replica (EL), staleness kuch seconds. Payment ke liye leader / quorum (EC), ~2 ms extra theek hai."
:::

## Consistency models: ek spectrum

"Consistent" ya "inconsistent" do hi options nahi hain. Beech mein kai levels hain. Har level ek **promise** hai ki reader ko kya dikh sakta hai aur kya kabhi nahi dikhega. Strong se weak:

```mermaid
flowchart TD
    L["Linearizable (strongest single-object)"] --> S[Sequential]
    S --> C[Causal]
    C --> SG["Session guarantees: read-your-writes, monotonic reads"]
    SG --> E["Eventual (weakest useful)"]
```

Upar wala = programmer ke liye aasaan (ek copy jaisa), par mehenga (coordination, latency, partition pe unavailability). Neeche wala = fast aur available, par app ko anomalies khud handle karni padti hain.

Sab examples ek register (ek key) `x` pe socho. Shuru mein `x = 0`.

### Linearizability (strong consistency)

Promise: **system aisa lagta hai jaise data ki ek hi copy hai, aur har operation apne start aur end ke beech kisi ek pal mein atomically hua.** Do practical consequences:

1. **Real-time order respect hota hai**: write `x = 1` complete ho gaya (client ko OK mila), uske baad shuru hua koi bhi read, kisi bhi client ka, `1` (ya usse naya) dekhega.
2. **Time mein peeche nahi jaata**: ek baar kisi read ne naya value `1` dekh liya, toh uske baad shuru hone wala koi read `0` nahi dekh sakta, chahe doosra client ho.

Violation ka classic example (leader + lagging replica):

```mermaid
sequenceDiagram
    participant W as Writer
    participant L as Leader
    participant F as Follower
    participant A as Alice
    participant B as Bob
    W->>L: x = 1
    L-->>W: OK
    A->>L: read x
    L-->>A: 1
    B->>F: read x (after Alice's read)
    F-->>B: 0 (stale!)
```

Alice ne score "1" dekha, phir Bob ko bataya, Bob ne refresh kiya aur "0" dekha. Har copy apne aap mein theek hai, par system "ek copy" jaisa behave nahi kar raha. Yeh linearizability todta hai.

**Kahan zaroori hai**: leader election aur distributed locks (do log ek saath leader na samjhein), unique constraints (username "priya" do baar register na ho), account balance check, seat booking ka final check. Yeh sab "ek hi sach" maangte hain.

**Kaise milti hai**: single leader se saare reads aur writes (aur leader confirm kare ki woh abhi bhi leader hai), ya consensus (Raft / Paxos) se, ya Spanner jaisa TrueTime. **Async replica se read karke kabhi nahi.**

**Keemat**: har operation ko majority / leader se coordinate karna = latency, aur partition mein minority side unavailable (CAP).

### Sequential consistency

Promise: saare operations ek **single total order** mein dikhte hain jo **har client ke apne program order** ko respect karta hai, aur **sab clients same order** dekhte hain. Par yeh order real time se match karna zaroori nahi.

Fark samjho: Alice ne 10:00:00 pe `x = 1` likha aur OK mila. Bob ne 10:00:05 pe padha aur `0` mila. Linearizability ke hisaab se galat. Sequential ke hisaab se theek, agar system ka total order "Bob ka read, phir Alice ka write" maana jaaye aur **sabko** yahi order dikhe. Koi client "pehle 1 phir 0" nahi dekh sakta.

Real world: ZooKeeper ke reads isi tarah ke hain: writes linearizable hain (leader ke through), par reads local server se hote hain aur thode peeche ho sakte hain, jabki har client ka apna order safe rehta hai. Fresh read chahiye toh read se pehle `sync()` call karo. Multi-core CPUs ke memory models bhi isi family ke concepts pe bane hain (Java Memory Model, [mt-03](#/topic/mt-03)).

### Causal consistency

Promise: jo operations **causally related** hain (ek doosre pe depend karte hain), unhe **sab clients same order** mein dekhenge. Jo **concurrent** hain (ek doosre se anjaan), unka order alag alag clients ko alag dikh sakta hai.

"Causally related" kab? Agar B ne A dekh ke kuch likha, toh A → B. Classic example, group chat:

- Priya: "Kal party pe aa rahe ho?"
- Rahul (Priya ka message padh ke): "Haan, 8 baje aaunga."

Agar Neha ko Rahul ka jawab **pehle** dikhe aur Priya ka sawaal baad mein, toh "Haan, 8 baje aaunga" bina context ke ajeeb hai. Causal consistency yeh hone nahi deti. Lekin agar Amit ne usi waqt alag se "Main late ho jaaunga" likha (Priya ka message dekhe bina), toh Amit aur Rahul ke messages ka order Neha aur Karan ko alag dikh sakta hai. Chalta hai.

Kyun important: causal consistency **partition ke waqt bhi available** reh sakti hai (har side apne causal history ke saath kaam karti hai), aur research ne dikhaya hai ki always-available systems ke liye causal ke aas-paas ke models hi sabse strong practical option hain. Implementation mein dependency tracking lagti hai (vector clocks / version vectors, [hld-15](#/topic/hld-15)). MongoDB ke **causally consistent sessions** (3.6 se) iska practical example hain: session ek "operation time" carry karta hai, aur secondary tab tak read hold karta hai jab tak woh us point tak na pahunch jaaye.

### Eventual consistency

Promise (bas itna): **agar nayi writes aana band ho jaayein, toh kabhi na kabhi saari copies same value pe aa jaayengi.** Kitni der mein? Koi guarantee nahi (practically milliseconds se seconds). Beech mein? Kuch bhi: purana value, naya value, phir purana (alag replicas se padhne pe), writes ulte order mein.

Kahan theek hai: likes / view counts, "last seen", product reviews, search index, DNS, CDN, recommendation results. Jahan "thodi der purana" se koi nuksaan nahi.

**Strong eventual consistency** ek level upar: jin replicas ne **same set of updates** receive kiye, woh turant same state mein honge, chahe updates kisi bhi order mein aaye hon. **CRDTs** (G-Counter, OR-Set, [hld-10](#/topic/hld-10)) yahi dete hain, isliye conflict resolution ka jhanjhat nahi.

### Ek table mein

| Model | Kya guarantee | Kya ho sakta hai (anomaly) | Partition pe available? | Example |
|---|---|---|---|---|
| Linearizable | Ek copy jaisa, real-time order | Kuch nahi | Nahi (minority side) | etcd, Spanner, single-leader reads from leader |
| Sequential | Sab ek hi order dekhte, per-client order safe | Real time se peeche (stale par consistent) | Nahi | ZooKeeper reads |
| Causal | Cause → effect order sab ke liye same | Concurrent writes ka order alag | Haan (mostly) | MongoDB causal sessions, COPS (research) |
| Read-your-writes, monotonic reads | Per-session promises | Doosre users ke writes der se dikhein | Haan (sticky routing ke saath) | Session tokens, Cosmos DB "Session" |
| Eventual | Akhir mein converge | Stale reads, time mein peeche jaana | Haan | Cassandra `ONE`, DynamoDB default reads, DNS |

## Session guarantees: users ko dikhne wale bugs ka ilaaj

Upar ke models "system-centric" hain: saare clients milke kya dekhte hain. Practice mein bahut saari complaints **ek hi user** ki hoti hain: "Maine abhi profile update kiya aur refresh pe purana dikh raha hai!" Iske liye 1994 ke Bayou research project (Terry et al.) ne chaar **session guarantees** define ki. Inme se pehle do [hld-10](#/topic/hld-10) mein replication lag ke context mein dekhe the; yahan poori list:

| Guarantee | Promise (ek session ke andar) | Tootne pe user ko kya dikhta hai |
|---|---|---|
| **Read-your-writes** | Tumne jo likha, tumhe apne baad ke reads mein dikhega | "Maine comment post kiya, refresh kiya, gayab!" |
| **Monotonic reads** | Ek baar naya version dekha, toh kabhi purana nahi dikhega | Refresh pe comment dikhta, agle refresh pe gayab, phir wapas (alag replicas) |
| **Monotonic writes** | Tumhari writes usi order mein apply hongi jisme tumne ki | Pehle "password badla", phir "naya password se login" fail, kyunki replica pe order ulta |
| **Writes-follow-reads** | Tumne jo padh ke likha, woh tumhari write se pehle apply hoga | Kisi ka post dekh ke reply kiya, doosre replica pe reply dikha par original post nahi |

Achhi baat: yeh **saste** hain. Poore system ko strong banane ki zaroorat nahi; sirf ek user ke requests ko smartly route karna hai.

Implementation ke common tareeke:

- **Sticky routing**: ek user ke saare reads ek hi replica pe (user id ka hash). Monotonic reads mil jaata hai. Woh replica gira toh guarantee bhi gayi.
- **Recent writers ko leader se padhao**: user ne pichhle ~10 second mein kuch likha hai (cookie / cache mein timestamp), toh uske reads leader se, baaki ke replicas se. Simple aur bahut common.
- **Session token / version**: write ke response mein ek version (log position, LSN, timestamp) client ko do. Client agli read ke saath bheje, aur sirf woh replica jawab de jo us version tak pahunch chuka hai; warna leader se padho ya thoda wait karo. Azure Cosmos DB ka **session consistency** (default level) aur MongoDB ke causal sessions isi idea pe hain.

### Java demo: session token se read-your-writes aur monotonic reads

Neeche ek leader aur do async followers ka simulation hai. Replication haath se chalaate hain (`replicateTo`), taaki lag ko kisi bhi pal "freeze" karke dekh sakein ki reader ko kya dikhta hai. Pehle ek naive client (koi bhi follower), phir ek session-aware client jo apna `minVersion` yaad rakhta hai.

```java run
import java.util.*;

// A leader with two async followers. Replication is driven by hand (replicateTo),
// so we can freeze the "lag" at any point and see what a reader observes.
class Replica {
    final String name;
    final List<String> log = new ArrayList<>();   // applied writes, index + 1 = version

    Replica(String name) { this.name = name; }

    long version() { return log.size(); }

    String read() { return log.isEmpty() ? "(none)" : log.get(log.size() - 1); }
}

class Cluster {
    final Replica leader = new Replica("leader");
    final Map<String, Replica> followers = new LinkedHashMap<>();

    Cluster(String... names) {
        for (String n : names) followers.put(n, new Replica(n));
    }

    long write(String value) {
        leader.log.add(value);
        return leader.version();                  // version acts as the session token
    }

    void replicateTo(String follower, long upToVersion) {
        Replica f = followers.get(follower);
        while (f.version() < upToVersion) {
            f.log.add(leader.log.get((int) f.version()));
        }
    }
}

// Session guarantees: remember the highest version this client wrote or saw,
// and only read from a replica that has applied at least that version.
class Session {
    private final Cluster cluster;
    private long minVersion = 0;

    Session(Cluster cluster) { this.cluster = cluster; }

    void write(String value) {
        minVersion = Math.max(minVersion, cluster.write(value));
    }

    String read(String preferredFollower) {
        Replica r = cluster.followers.get(preferredFollower);
        if (r.version() < minVersion) {
            r = cluster.leader;                   // follower too stale: fall back to the leader
        }
        minVersion = Math.max(minVersion, r.version());
        return r.read() + " (from " + r.name + ")";
    }
}

class Main {
    public static void main(String[] args) {
        Cluster c = new Cluster("f1", "f2");
        c.write("name=Priya");
        c.replicateTo("f1", 1);
        c.replicateTo("f2", 1);

        // 1. Naive client: write to leader, read from any follower.
        c.write("name=Priya S");                  // version 2, not replicated yet
        System.out.println("naive read after write: " + c.followers.get("f2").read());

        c.replicateTo("f1", 2);                   // f1 catches up, f2 still lags
        System.out.println("naive read 1 (f1): " + c.followers.get("f1").read());
        System.out.println("naive read 2 (f2): " + c.followers.get("f2").read());

        // 2. Session-aware client on a fresh cluster with the same lag pattern.
        Cluster c2 = new Cluster("f1", "f2");
        Session s = new Session(c2);
        s.write("name=Priya");
        c2.replicateTo("f1", 1);
        c2.replicateTo("f2", 1);
        s.write("name=Priya S");
        System.out.println("session read after write: " + s.read("f2"));
        c2.replicateTo("f1", 2);
        System.out.println("session read 1: " + s.read("f1"));
        System.out.println("session read 2: " + s.read("f2"));
        c2.replicateTo("f2", 2);
        System.out.println("session read 3: " + s.read("f2"));
    }
}
```

```output
naive read after write: name=Priya
naive read 1 (f1): name=Priya S
naive read 2 (f2): name=Priya
session read after write: name=Priya S (from leader)
session read 1: name=Priya S (from f1)
session read 2: name=Priya S (from leader)
session read 3: name=Priya S (from f2)
```

Output padho:

- Naive client ne naam badla aur turant purana naam dekha (**read-your-writes** toota). Phir f1 se naya, f2 se purana: time mein peeche gaya (**monotonic reads** toota).
- Session client har read pe check karta hai "is replica ne mera dekha hua version apply kiya hai?". Nahi kiya toh leader pe fallback. Jaise hi f2 catch up karta hai, wapas follower se padhta hai, toh leader pe load bhi kam rehta hai.

Real systems mein `version` ki jagah Postgres ka WAL LSN, MySQL ka GTID, ya MongoDB ka cluster time hota hai, aur token cookie / response header mein client ke paas rehta hai.

## Linearizability vs serializability

Yeh do shabd milte-julte hain aur interview mein sabse zyada confuse hote hain. Bilkul alag cheezein hain:

| | Linearizability | Serializability |
|---|---|---|
| Kiske baare mein | **Ek object** (ek key / register) pe single operations | **Transactions** (kai objects pe kai operations ka group) |
| Promise | Ek copy jaisa, aur **real-time order** respect | Result aisa jaise transactions **kisi** serial order mein ek-ek karke chale. Woh order real time se match karna zaroori nahi |
| Field | Distributed systems, replication | Databases, isolation levels ([sql-14](#/topic/sql-14)) |
| Tootne ka example | Write complete hone ke baad bhi stale read | Write skew: do doctors dono "on call" se hat gaye kyunki dono ne dekha ki doosra on call hai |

Dono saath ho toh: **strict serializability** (transactions serializable **aur** real-time order respect). Google Spanner yahi deta hai, aur ise "external consistency" kehta hai. CockroachDB serializable isolation deta hai par poori strict serializability ka claim nahi karta (uski apni documentation mein "no stale reads" jaise narrower guarantees hain), isliye interview mein Spanner ko strict serializability ka standard example bolo.

::: note
Spanner yeh kaise karta hai, ek line mein: Google ke data centers mein GPS aur atomic clocks se **TrueTime** API milti hai, jo "abhi ka time" ek chhote uncertainty interval ke saath deti hai. Commit ke baad Spanner jaan-boojh ke uncertainty jitna (kuch milliseconds) wait karta hai ("commit wait"), taaki jo transaction baad mein shuru ho uska timestamp guaranteed bada ho. Clock pe paisa lagaake latency aur consistency dono kharide.
:::

## Tunable consistency: har query apna level chune

Modern databases ek global "CP/AP" switch nahi dete. Woh har request pe chune dete hain. Isse ek hi DB mein payment ka read strong aur feed ka read fast ho sakta hai.

### Cassandra / ScyllaDB

Har query pe **consistency level**:

| Level | Write ke liye ACKs | Read ke liye replicas | Use |
|---|---|---|---|
| `ONE` / `TWO` / `THREE` | Itne replicas | Itne replicas | Fast, stale possible |
| `QUORUM` | Majority of all replicas (RF 3 pe 2) | Majority | Read + write dono QUORUM = overlap, latest dikhega |
| `LOCAL_QUORUM` | Local data center ki majority | Local DC majority | Multi-DC mein common default: strong-ish locally, cross-DC wait nahi |
| `EACH_QUORUM` | Har DC ki majority (writes) | — | Cross-DC strong writes, mehenga |
| `ALL` | Saare replicas | Saare | Ek bhi down toh fail |
| `ANY` | Koi bhi node (hint bhi chalega) | — | Sirf writes, sabse available, sabse kamzor |

Rule: `R + W > RF` toh read aur write sets overlap karte hain. Lekin yeh bhi **linearizability nahi** hai (edge cases [hld-15](#/topic/hld-15) mein). Compare-and-set jaisa linearizable operation chahiye toh Cassandra ke **lightweight transactions** (`INSERT ... IF NOT EXISTS`, `UPDATE ... IF balance = 500`), jo andar Paxos chalate hain aur kai round trips lete hain.

### DynamoDB

- **Reads**: default **eventually consistent**. `ConsistentRead = true` se **strongly consistent read** (latest committed write), jo read capacity double khaata hai aur sirf base table / local secondary index pe milta hai (global secondary indexes hamesha eventually consistent).
- **Writes**: leader replica pe, durable copies ke saath; conditional writes (`ConditionExpression`) aur transactions (`TransactWriteItems`) ek region ke andar.
- **Global tables** (multi-region): default async replication aur last-writer-wins. AWS ne 2025 mein multi-region strong consistency (MRSC) mode bhi diya, region setup aur features ki limitations ke saath; strong ka matlab har write pe cross-region coordination, toh latency zyada.

### MongoDB

Do knobs:

- **writeConcern**: write kitne members pe durable ho tab ACK. `w: 1` (sirf primary) ya `w: "majority"` (MongoDB 5.0 se default). Majority ke bina ACK hui write failover pe **rollback** ho sakti hai.
- **readConcern**: `"local"` (jo hai do, rollback ho sakta hai), `"majority"` (sirf majority-committed data), `"linearizable"` (primary se, aur confirm karke ki woh abhi bhi primary hai; slow). Aur **readPreference** (`primary`, `secondary`, `nearest`) decide karta hai kahan se padhna hai.
- **Causal consistency sessions**: read-your-writes, monotonic reads/writes aur writes-follow-reads, secondaries se padhte hue bhi (majority read/write concern ke saath).

### Azure Cosmos DB: paanch named levels

Cosmos DB ne spectrum ko seedha product mein daal diya: **Strong**, **Bounded staleness** (max K versions ya T seconds purana), **Session** (default; read-your-writes, monotonic), **Consistent prefix** (writes ka order kabhi ulta nahi dikhega, bas peeche ho sakte ho), **Eventual**. Interview mein "bounded staleness" ek achha shabd hai: "max 5 second purana, guarantee ke saath".

::: interview
"Tunable consistency" ka matlab interview mein ek line mein: "Main har operation ke liye alag level chunta hoon. Cart add Cassandra `LOCAL_ONE` pe (fast, AP), order placement `LOCAL_QUORUM` read + write pe, aur inventory decrement lightweight transaction / conditional write se, kyunki wahan compare-and-set chahiye."
:::

## Real databases: kaunsa model kahan milta hai

| Database / system | Default | Strong option | Kya dhyan rakhna |
|---|---|---|---|
| Postgres / MySQL (single primary + async replicas) | Primary se padho toh linearizable-like; replica se eventual | Saare critical reads primary se; sync replica | Replica reads pe read-your-writes khud implement karo |
| etcd | Linearizable reads (ReadIndex ke through) | — | Serializable (local, stale) read option bhi hai, faster |
| ZooKeeper | Writes linearizable, reads sequential (stale ho sakte) | Read se pehle `sync()` | Watches ke saath order guarantees |
| Cassandra | `ONE` (driver default aksar `LOCAL_ONE`) | `QUORUM` / `LOCAL_QUORUM`, LWT (Paxos) | `R + W > N` linearizable nahi; LWW clock skew |
| DynamoDB | Eventually consistent reads | `ConsistentRead`, transactions, MRSC global tables | GSIs eventually consistent |
| MongoDB | Primary reads, `w: majority` | `readConcern: linearizable`, causal sessions | Secondary reads stale |
| Redis (replicas / Cluster) | Async replication | `WAIT` command (sirf durability help, linearizable nahi) | Failover pe acknowledged writes kho sakti hain |
| Spanner | Strict serializable (external consistency) | Stale reads option latency ke liye | TrueTime, commit wait |
| CockroachDB | Serializable | Follower reads option (stale, fast) | Multi-region latency |
| S3 | Strong read-after-write (2020 se) | — | Cross-region replication async |
| Kafka | Partition ke andar order; `acks=all` + `min.insync.replicas` | — | Consumers ko committed data hi milta hai ([hld-18](#/topic/hld-18)) |

## Kaise choose karein: business se shuru karo

Consistency level ka faisla technology se nahi, **galat data ki keemat** se hota hai. Har data / operation ke liye teen sawaal:

1. **Stale ya galat data dikhne se nuksaan kya hai?** Paisa gaya? Double booking? Ya bas ek purana like count?
2. **Kya decision is read pe based hai?** Sirf display (staleness chalti hai) ya "isse dekh ke write karenge" (check-then-act: strong chahiye).
3. **Kya user apni write turant dekhne ki ummeed karta hai?** Toh kam se kam read-your-writes.

Ek e-commerce app pe lagao:

| Data / operation | Level | Kyun |
|---|---|---|
| Product catalog, reviews, ratings | Eventual (cache + replicas) | Kuch seconds purana chalega |
| User ka apna profile / cart | Read-your-writes (session) | User ko apni change turant dikhni chahiye |
| Order history | Read-your-writes + monotonic reads | Order place kiya aur list mein nahi dikha = support ticket |
| Inventory display ("5 left") | Eventual | Display hai, decision nahi |
| Inventory decrement at checkout | Linearizable (conditional write / row lock) | Overselling nahi hona chahiye |
| Payment, wallet balance | Linearizable / serializable transactions | Paisa |
| Unique username / coupon redemption | Linearizable (unique constraint, CAS) | Do log same cheez claim na karein |
| Analytics, recommendations | Eventual, minutes bhi chalega | Batch / stream |

**Escape hatches** jo weak consistency ko safe banaate hain: idempotent operations ([hld-17](#/topic/hld-17)), compensations ([hld-16](#/topic/hld-16)), CRDTs, aur "apologise later" business process (overbooked flight pe voucher). Airlines jaan-boojh ke overbooking karti hain: availability (bechna) consistency (exact seats) se zyada keemti hai, aur conflict ka business resolution pehle se tay hai.

## Interview angle

Jab bhi design mein replicated data aaye, consistency ki baat **khud** shuru karo, interviewer ke poochhne se pehle. Ek structure:

1. **Data ko categorize karo**: "Yahan teen tarah ka data hai: money / inventory (strong), user-owned data (read-your-writes), aur public / aggregated data (eventual)."
2. **Har category ke liye level aur mechanism**: "Wallet Postgres primary pe, serializable / row lock. Profile reads replicas se, par recent writers leader se. Feed eventual, cache + async fan-out."
3. **Partition ke waqt behaviour batao (CAP)**: "Region partition mein payments minority side pe fail honge (CP), feed purana dikhega (AP)."
4. **Normal time ki latency batao (PACELC)**: "Ek region ke andar quorum ~2 ms, theek. Cross-region strong writes ~150 ms, isliye user ko home region mein pin karenge."
5. **Anomaly aur uska mitigation**: "Async replicas ki wajah se user apna comment gayab dekh sakta hai; session token se fix."

Common follow-ups:

- **"Cassandra CP hai ya AP?"** → "Tunable hai. `ONE` pe AP aur PA/EL. `QUORUM` read + write pe partition ki minority side fail karti hai, aur stale reads kam hoti hain, par phir bhi poori linearizability nahi, jab tak LWT use na karo."
- **"Strong consistency multi-region mein kyun mehengi hai?"** → "Har write ko majority regions tak pahunchna padta hai, toh speed of light: ~100–250 ms per write. Isliye Spanner jaise systems leader placement aur read-only stale reads se latency kam karte hain."
- **"Eventual consistency mein user ko kya problems dikh sakti hain?"** → Apni write gayab (read-your-writes), refresh pe data peeche jaana (monotonic reads), reply bina original post ke (causal). Har ek ka session-level fix batao.
- **"Linearizable aur serializable mein fark?"** → Upar wali table: ek object + real time vs transactions + koi bhi serial order. Dono = strict serializability (Spanner).

::: interview
Senior signal: "consistency" shabd bolte hi specify karo **kaunsi**. "Yahan mujhe linearizable chahiye kyunki check-then-act hai" ya "Yahan read-your-writes kaafi hai, poora system strong banane ki zaroorat nahi." Ek shabd ki precision se interviewer ko pata chalta hai ki tum trade-off samajhte ho, sirf buzzword nahi.
:::

## Quick recap

- Data ki do copies + network = jab copies baat na kar paayein (partition), toh **stale jawab do (A) ya error do (C)**. Teesra raasta nahi.
- **CAP** (Brewer 2000, proof Gilbert & Lynch 2002): C = **linearizability**, A = **har non-failed node** response de, P = message loss / delay ke bawajood chalna. Partition optional nahi, toh real choice sirf partition ke dauran **C vs A**. "CA" sirf single node.
- CP examples: etcd, ZooKeeper, Spanner, CockroachDB, HBase. AP-leaning: Cassandra (`ONE`), DynamoDB default reads, DNS, CDN. Labels config aur operation pe depend karte hain.
- Galatfehmiyan: "teen mein do chuno", CAP C = ACID C, CAP A = uptime %, ek DB ko ek label.
- **PACELC** (Abadi): Partition → A ya C; **Else → Latency ya Consistency**. PA/EL (Cassandra, Dynamo), PC/EC (Spanner, etcd). Ek region mein strong lagbhag sasta, multi-region mein ~100–250 ms per write.
- Spectrum: **linearizable** (ek copy, real time) → **sequential** (sab ek order, real time nahi) → **causal** (cause → effect order) → **session guarantees** → **eventual** (akhir mein converge).
- Session guarantees (Bayou): read-your-writes, monotonic reads, monotonic writes, writes-follow-reads. Saste: sticky routing, recent writers leader se, ya **session token / version**.
- Linearizability (ek object, real time) ≠ serializability (transactions, koi bhi serial order). Dono = strict serializability (Spanner, TrueTime).
- Tunable: Cassandra consistency levels + LWT, DynamoDB `ConsistentRead`, MongoDB read/write concern + causal sessions, Cosmos DB ke 5 levels.
- Choose by business: galat data ki keemat, check-then-act hai ya nahi, user ko apni write dikhni chahiye ya nahi.

::: card
@q CAP theorem ko sahi tarike se state karo.
@a Jab network partition ho, tab ek distributed system linearizable consistency aur total availability (har non-failed node response de) dono ek saath nahi de sakta; ek chunna padega. "Teen mein se do chuno" galat framing hai, kyunki partitions hote hi hain, P optional nahi. Real choice: partition ke waqt CP (minority side error de) ya AP (har side stale jawab de, baad mein reconcile).
:::

::: card
@q CAP mein C, A aur P ka exact matlab kya hai?
@a C = linearizability: system ek hi copy jaisa behave kare, completed write ke baad har read naya value dikhaaye. A = har non-failed node jo request paaye, error nahi, asli response de. P = nodes ke beech messages drop ya delay hon tab bhi system chalta rahe. CAP ki A uptime percentage nahi hai aur C ACID ka C nahi hai.
:::

::: card
@q "CA system" kyun nahi hota distributed world mein?
@a CA ka matlab hoga partitions tolerate na karna, par network cut, switch failure, lamba GC pause sab partition jaisa hai aur avoid nahi ho sakta. Jaise hi data ek se zyada machine pe hai, partition hoga. "CA" sirf single-node DB (bina replica) pe meaningful hai, jahan copy hi ek hai, par woh machine gayi toh sab gaya.
:::

::: card
@q CP aur AP ka ek real example do aur batao kab kaunsa chunoge.
@a CP: etcd / ZooKeeper / Spanner: minority side partition mein writes reject karti hai, kyunki leader election, locks, balances mein do sach nahi chal sakte. AP: Cassandra `ONE`, DNS, shopping cart: har side jawab deti hai, baad mein merge. Chunav data pe: paisa, inventory decrement, unique claims = CP; likes, carts, feeds, reviews = AP.
:::

::: card
@q PACELC kya hai aur CAP se zyada useful kyun hai?
@a Abadi ka extension: if Partition → Availability vs Consistency; Else (normal time) → Latency vs Consistency. CAP sirf rare partition ki baat karta hai, jabki strong consistency ki keemat har normal request pe latency mein dikhti hai (majority / leader tak round trip, multi-region mein 100–250 ms). Cassandra PA/EL, Spanner/etcd PC/EC.
:::

::: card
@q Linearizability kya hai? Ek violation ka example do.
@a Har operation apne start aur end ke beech ek pal mein atomically hua lagta hai, aur system ek copy jaisa: completed write ke baad koi bhi read naya value de, aur ek baar kisi ne naya value dekha toh baad ka koi read purana nahi de sakta. Violation: Alice ne leader se score 1 padha, Bob ne uske baad lagging follower se 0 padha.
:::

::: card
@q Sequential consistency linearizability se kaise alag hai?
@a Sequential mein saare operations ek single total order mein dikhte hain jo har client ka program order respect karta hai aur sabko same dikhta hai, par woh order real time se match karna zaroori nahi. Toh complete hui write ke baad bhi read purana de sakta hai, bas koi client "naya phir purana" nahi dekhega. ZooKeeper reads isi type ke hain; fresh read ke liye `sync()`.
:::

::: card
@q Causal consistency kya guarantee karti hai? Example?
@a Jo operations causally related hain (B ne A dekh ke likha), unhe sab clients same order mein dekhte hain; concurrent operations ka order alag ho sakta hai. Example: chat mein "Party aa rahe ho?" ke jawab "Haan" ko koi bhi sawaal se pehle nahi dekhega. Partition mein bhi available reh sakti hai; MongoDB causal sessions iska practical form hain.
:::

::: card
@q Eventual consistency aur strong eventual consistency mein fark?
@a Eventual: nayi writes band ho jaayein toh kabhi na kabhi saari copies converge karengi; beech mein stale reads, time mein peeche jaana, sab possible. Strong eventual: jin replicas ne same set of updates paaye hain, woh turant same state mein hain, update order se farak nahi padta. CRDTs (G-Counter, OR-Set) strong eventual consistency dete hain, toh conflict resolution ki zaroorat nahi.
:::

::: card
@q Chaar session guarantees kaunsi hain?
@a Read-your-writes (apni write apne baad ke reads mein dikhe), monotonic reads (naya dekh liya toh purana kabhi nahi), monotonic writes (meri writes mere order mein apply hon), writes-follow-reads (jo padh ke likha, woh meri write se pehle apply ho). Bayou project (1994) se aayi, aur ek user ke perspective se sabse zyada dikhne wale bugs inhi se aate hain.
:::

::: card
@q Read-your-writes kaise implement karoge jab reads async replicas se hoti hain?
@a Teen tareeke: (1) user ne pichhle N seconds mein write kiya hai toh uske reads leader se; (2) write ke response mein version / LSN token do, client agli read pe bheje, aur sirf woh replica jawab de jo us version tak pahunch chuka hai, warna leader; (3) sticky routing (same user same replica), jo monotonic reads bhi deta hai par replica gire toh guarantee jaati hai.
:::

::: card
@q Linearizability aur serializability mein kya fark hai?
@a Linearizability ek object pe single operations ki guarantee hai: ek copy jaisa aur real-time order respect. Serializability transactions ki guarantee hai: result aisa jaise transactions kisi serial order mein chale, woh order real time se match na kare toh bhi chalega. Dono saath = strict serializability, jo Spanner "external consistency" naam se deta hai.
:::

::: card
@q Cassandra mein QUORUM read + QUORUM write se linearizability milti hai?
@a Nahi. R + W > N se read aur write sets overlap karte hain toh zyada tar latest dikhta hai, par edge cases bachte hain: partially failed write kuch replicas pe reh jaati hai, concurrent writes LWW timestamps (clock skew) se resolve hoti hain, read repair timing. Compare-and-set jaisa linearizable kaam chahiye toh lightweight transactions (`IF NOT EXISTS` / `IF col = x`), jo Paxos chalate hain.
:::

::: card
@q DynamoDB ki consistency options kya hain?
@a Reads default eventually consistent; `ConsistentRead = true` se strongly consistent read (double read capacity, sirf base table / LSI, GSIs hamesha eventual). Conditional writes aur transactions ek region mein. Global tables default async aur last-writer-wins; 2025 mein multi-region strong consistency mode aaya, cross-region latency aur kuch limitations ke saath.
:::

::: card
@q MongoDB mein writeConcern aur readConcern kya control karte hain?
@a writeConcern: write kitne members pe durable ho tab ACK; `w: "majority"` (5.0 se default) failover pe rollback se bachata hai, `w: 1` fast par risky. readConcern: `local` (jo hai, rollback ho sakta hai), `majority` (sirf majority-committed), `linearizable` (primary confirm karke, slow). readPreference batata hai kahan se padhna; causal sessions secondaries pe bhi read-your-writes dete hain.
:::

::: card
@q Spanner strict serializability kaise deta hai?
@a TrueTime: GPS aur atomic clocks se "abhi ka time" ek chhote uncertainty interval ke saath. Commit timestamp lene ke baad Spanner uncertainty jitna (kuch ms) wait karta hai (commit wait), taaki baad mein shuru hone wali har transaction ka timestamp bada ho. Saath mein Paxos replication aur 2PC. Result: transactions serializable aur real-time order mein (external consistency).
:::

::: card
@q Brewer ne Spanner ko "effectively CA" kyun kaha, jabki CA hota hi nahi?
@a Spanner technically CP hai: partition mein minority side unavailable. Par Google ka private network itna redundant hai ki partitions bahut rare hain, aur majority side chalti rehti hai, toh users ko practically 99.999% availability dikhti hai. Point: CAP ki A ek strict theoretical property hai, uptime percentage nahi; CP system bhi bahut highly available ho sakta hai.
:::

::: card
@q Ek e-commerce design mein consistency levels kaise assign karoge?
@a Data ko galat hone ki keemat se baanto: catalog, reviews, "5 left" display = eventual (cache, replicas). User ka cart, profile, order history = read-your-writes + monotonic reads (session token / leader for recent writers). Inventory decrement, payment, coupon redemption, unique username = linearizable (conditional write, row lock, unique constraint), kyunki check-then-act hai.
:::

::: card
@q Azure Cosmos DB ke paanch consistency levels kya hain?
@a Strong (linearizable), Bounded staleness (max K versions ya T time peeche, guarantee ke saath), Session (default; read-your-writes, monotonic reads/writes ek session mein), Consistent prefix (writes ka order kabhi ulta nahi dikhta, bas peeche ho sakte ho), Eventual. Ye spectrum ka seedha product version hai, interview mein "bounded staleness" achha term hai.
:::

::: quiz
@q CAP theorem ka sahi interpretation kya hai?
@options
- Consistency, Availability, Partition tolerance mein se koi bhi do chuno
- Partition ke dauran linearizable consistency aur har non-failed node ki availability dono ek saath nahi mil sakti
- Distributed system hamesha ya toh slow hota hai ya inconsistent
- Partition tolerance chhod ke CA system banana best practice hai
@answer 2
@explain Partitions avoid nahi ho sakte, toh P optional nahi. Theorem sirf itna kehta hai ki partition ke time C (linearizability) aur A (har non-failed node response de) mein se ek chhodna padega.
:::

::: quiz
@q CAP ke "C" ka exact matlab kya hai?
@options
- ACID wali consistency: constraints aur invariants valid rahein
- Eventual consistency
- Linearizability: system ek copy jaisa behave kare, real-time order ke saath
- Saare replicas pe same schema
@answer 3
@explain CAP ka C linearizability hai, ek single object pe. ACID ka C database invariants ke baare mein hai, bilkul alag concept.
:::

::: quiz
@q PACELC ka "ELC" hissa kya kehta hai?
@options
- Partition ke waqt latency ya consistency chuno
- Partition na ho tab bhi latency aur consistency ke beech trade-off hai
- Eventual consistency hamesha low latency deti hai
- Leader election consistency deta hai
@answer 2
@explain Else (normal operation) → Latency vs Consistency. Strong consistency ke liye majority / leader se coordinate karna padta hai, jo har request pe latency jodta hai, khaas kar multi-region mein.
:::

::: quiz
@q Alice ne leader se naya score 3 padha. Uske baad Bob ne ek lagging follower se purana score 2 padha. Kaunsi guarantee tooti?
@options
- Linearizability
- Eventual consistency
- Monotonic writes
- Serializability
@answer 1
@explain Linearizability mein ek baar kisi read ne naya value dekha, toh uske baad shuru hone wala koi bhi read (kisi bhi client ka) purana value nahi de sakta. Eventual consistency mein yeh allowed hai.
:::

::: quiz
@q User ne profile photo badli aur refresh pe purani photo dikhi, kyunki read lagging replica se aayi. Kaunsa sabse sasta targeted fix hai?
@options
- Poore system ko linearizable bana do
- Read-your-writes: recent writers ke reads leader se, ya version token ke saath replica choose karo
- Replicas hata do
- TTL badha do
@answer 2
@explain Problem sirf us user ki apni write ki hai. Session guarantee (read-your-writes) kaafi hai; poore system ko strong banana mehenga aur zaroorat se zyada hai.
:::

::: quiz
@q Group chat mein kisi ko jawab "Haan, aa raha hoon" sawaal se pehle dikh raha hai. Kaunsa model yeh rokta hai jabki partition mein available bhi reh sakta hai?
@options
- Linearizability
- Causal consistency
- Eventual consistency
- Strict serializability
@answer 2
@explain Jawab sawaal pe causally depend karta hai, aur causal consistency guarantee karti hai ki aise related operations sabko same order mein dikhein. Linearizability bhi rokti par partition mein available nahi rehti.
:::

::: quiz
@q Kaunsa pair sahi PACELC classification hai?
@options
- Cassandra: PC/EC, Spanner: PA/EL
- Cassandra: PA/EL, Spanner: PC/EC
- Dono PA/EL
- Dono PC/EC
@answer 2
@explain Cassandra (default levels) partition pe available aur normal time pe low latency chunta hai. Spanner har write majority ke saath coordinate karta hai: partition pe minority unavailable, normal time pe latency ki keemat.
:::

::: quiz
@q Linearizability aur serializability ke baare mein kaunsa statement sahi hai?
@options
- Dono same cheez hain
- Linearizability transactions ke baare mein hai, serializability single operations ke
- Linearizability ek object pe real-time order guarantee hai; serializability transactions ka kisi serial order jaisa result hai
- Serializability hamesha linearizability imply karti hai
@answer 3
@explain Linearizability = single object, real time. Serializability = multi-object transactions, koi bhi serial order (real time zaroori nahi). Dono saath = strict serializability.
:::

::: quiz
@q Cassandra, RF = 3, QUORUM read aur QUORUM write. Kaunsa statement sabse sahi hai?
@options
- Ab poori linearizability guaranteed hai
- Read aur write sets overlap karte hain toh zyada tar latest dikhega, par edge cases ki wajah se linearizability guaranteed nahi; CAS ke liye lightweight transactions
- Ek node down hone pe saari queries fail hongi
- QUORUM ka matlab saare 3 replicas
@answer 2
@explain 2 + 2 > 3 se overlap milta hai, par partial writes, LWW timestamps aur concurrency ke edge cases bachte hain. Linearizable compare-and-set ke liye LWT (Paxos). RF 3 pe QUORUM = 2, toh ek node down chal jaata hai.
:::

::: quiz
@q Checkout pe "stock > 0 hai toh decrement karo" operation ke liye kaunsa consistency level chahiye?
@options
- Eventual, kyunki inventory baad mein reconcile ho jaayegi
- Linearizable (conditional write / row lock / CAS), kyunki check-then-act hai
- Monotonic reads kaafi hai
- Koi bhi, cache se padh lo
@answer 2
@explain Read pe based decision (check-then-act) stale data pe ho toh overselling hoti hai. Iske liye ek copy jaisa behaviour chahiye: conditional update, row lock ya CAS. Display wala "5 left" eventual chal jaata hai.
:::
