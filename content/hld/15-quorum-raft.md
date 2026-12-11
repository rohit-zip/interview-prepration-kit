# Quorum & consensus (Raft basics)

[hld-10](#/topic/hld-10) mein leaderless replication ka N, W, R dekha tha, aur [hld-14](#/topic/hld-14) mein samjha ki "consistent" ke kai level hote hain. Ab do bade sawaal:

1. **Quorum** (Cassandra, Dynamo style): "R + W > N rakh do, latest mil jaayega" kitna sach hai? Kab tootta hai, aur replicas wapas sync kaise hote hain?
2. **Consensus** (Raft, Paxos): jab kai machines ko **ek hi faisle pe pakka agree** karna ho (kaun leader hai, log ki agli entry kya hai, lock kiske paas hai), aur machines crash hon, network messages kho jaayein, tab bhi do sach na banein, yeh kaise hota hai?

Yeh chapter dono ko beginner level se build karta hai. End tak tum interview mein Raft ka election aur log replication whiteboard pe samjha paoge, aur yeh bhi bata paoge ki etcd, Kafka KRaft, CockroachDB andar se kya kar rahe hain.

## Quorum ka idea, ek baar phir

Ek key ki **N** copies hain (replication factor). Write tab "success" jab **W** replicas ACK karein. Read **R** replicas se, aur jo sabse naya version mile woh return.

Agar **W + R > N**, toh write set aur read set mein kam se kam **ek replica common** hoga (pigeonhole principle). Woh common replica latest write dekh chuka hai, toh read mein latest version aayega.

```mermaid
flowchart LR
    subgraph N3 ["N = 3 replicas"]
        A[("A: v2")]
        B[("B: v2")]
        C[("C: v1")]
    end
    W["Write set (W=2): A, B"] --> A
    W --> B
    R["Read set (R=2): B, C"] --> B
    R --> C
```

B dono sets mein hai, toh read v2 dikhega. N, W, R ke saath khelna:

| N | W | R | W + R > N? | Kitne nodes down tolerate (write / read) | Character |
|---|---|---|---|---|---|
| 3 | 2 | 2 | ✓ | 1 / 1 | Balanced, sabse common (Cassandra `QUORUM`) |
| 3 | 3 | 1 | ✓ | 0 / 2 | Fast reads, ek node down = writes band |
| 3 | 1 | 3 | ✓ | 2 / 0 | Fast writes, reads mehengi aur fragile |
| 3 | 1 | 1 | ✗ | 2 / 2 | Sabse fast aur available, stale reads |
| 5 | 3 | 3 | ✓ | 2 / 2 | Zyada fault tolerance, zyada copies |

Majority quorum ka formula yaad rakho: **N = 2f + 1 nodes, f failures tolerate**. 3 nodes = 1 failure, 5 nodes = 2 failures. Isliye clusters aksar odd size ke hote hain: 4 nodes bhi sirf 1 failure tolerate karte hain (majority = 3), toh 4th node sirf cost badhata hai.

## R + W > N linearizability kyun nahi hai

Yeh interview ka favourite trap hai. Overlap guarantee **"read latest dekhega"** jaisa lagta hai, lekin practically kai edge cases hain jahan anomalies aati hain ([hld-14](#/topic/hld-14) ki language mein: yeh linearizable nahi hai).

1. **Failed write phir bhi dikh sakti hai.** Write ne W = 2 maange, sirf 1 replica pe hui, client ko "failed" mila. Par woh 1 replica pe pada hai, rollback nahi hota. Ab kuch reads use dekhenge (agar woh replica read set mein aaya), kuch nahi. Client ne socha write fail hui, par woh "aadhi zinda" hai.
2. **Write chal rahi hai aur reads beech mein.** Write abhi sirf A pe pahunchi (B, C baaki). Reader 1 ne A, B padha: naya value. Reader 2 ne baad mein B, C padha: purana. Reader 1 ke baad wala reader purana dekh raha hai, jo linearizability todta hai. (Fix: read repair ko read ke andar synchronously karna, Cassandra yahi karta hai, par woh bhi har case nahi bachata.)
3. **Concurrent writes + last-write-wins.** Do clients ne same key alag replicas pe ek saath likhi. Kaun jeeta? Timestamp se. Clocks skewed hain toh "baad wali" write haar sakti hai (neeche LWW section).
4. **Sloppy quorum.** Home replicas down the, write kisi doosre node pe gayi (neeche). Ab read set aur write set ka overlap hi guaranteed nahi.
5. **Replica replace / restore.** Ek replica ka disk gaya aur woh khaali restore hua. Usne jo writes ACK ki thi, woh ab us pe nahi. Agla overlap shayad isi replica pe ho.

### Java demo: quorum writes, reads aur read repair

Neeche ek chhota leaderless store hai: coordinator har write ko version deta hai, saare zinda replicas pe likhta hai, aur W ACKs se kam mile toh client ko "fail" bolta hai. Read R replicas se poochta hai, sabse bada version return karta hai, aur purane replicas ko repair karta hai.

```java run
import java.util.*;

// Leaderless quorum store: N replicas, write waits for W acks, read asks R replicas,
// returns the highest version and repairs stale replicas (read repair).
record Versioned(long version, String value) {}

class QuorumStore {
    private final List<Map<String, Versioned>> replicas = new ArrayList<>();
    private final boolean[] up;
    private long clock = 0;                        // coordinator-assigned versions

    QuorumStore(int n) {
        for (int i = 0; i < n; i++) replicas.add(new HashMap<>());
        up = new boolean[n];
        Arrays.fill(up, true);
    }

    void setUp(int replica, boolean isUp) { up[replica] = isUp; }

    boolean write(String key, String value, int w) {
        Versioned v = new Versioned(++clock, value);
        int acks = 0;
        for (int i = 0; i < replicas.size(); i++) {
            if (up[i]) {
                replicas.get(i).put(key, v);
                acks++;
            }
        }
        return acks >= w;                          // success only if W replicas acked
    }

    String read(String key, int... askReplicas) {
        Versioned newest = null;
        List<Integer> answered = new ArrayList<>();
        for (int i : askReplicas) {
            if (!up[i]) continue;
            answered.add(i);
            Versioned v = replicas.get(i).get(key);
            if (v != null && (newest == null || v.version() > newest.version())) newest = v;
        }
        if (newest == null) return "not found";
        int repaired = 0;
        for (int i : answered) {                   // read repair: push the newest to laggards
            Versioned v = replicas.get(i).get(key);
            if (v == null || v.version() < newest.version()) {
                replicas.get(i).put(key, newest);
                repaired++;
            }
        }
        return newest.value() + " v" + newest.version() + " (asked " + answered + ", repaired " + repaired + ")";
    }
}

class Main {
    public static void main(String[] args) {
        QuorumStore store = new QuorumStore(3);   // N = 3
        System.out.println("write v1 ok: " + store.write("cart:7", "[book]", 2));

        store.setUp(2, false);                     // replica 2 is down during the next write
        System.out.println("write v2 ok: " + store.write("cart:7", "[book, pen]", 2));
        store.setUp(2, true);                      // it comes back with stale data

        // R = 1 from the stale replica: W + R = 3, not > N, so a stale read is possible
        System.out.println("R=1 read: " + store.read("cart:7", 2));

        // R = 2: W + R = 4 > 3, the two sets must overlap in at least one replica
        System.out.println("R=2 read: " + store.read("cart:7", 1, 2));
        System.out.println("R=1 again: " + store.read("cart:7", 2));

        store.setUp(1, false);
        store.setUp(2, false);                     // two of three down
        System.out.println("write v3 ok: " + store.write("cart:7", "[pen]", 2));
        store.setUp(1, true);
        store.setUp(2, true);

        // The "failed" write still landed on replica 0. What a reader sees now
        // depends on which replicas it happens to ask.
        System.out.println("read {1,2}: " + store.read("cart:7", 1, 2));
        System.out.println("read {0,1}: " + store.read("cart:7", 0, 1));
    }
}
```

```output
write v1 ok: true
write v2 ok: true
R=1 read: [book] v1 (asked [2], repaired 0)
R=2 read: [book, pen] v2 (asked [1, 2], repaired 1)
R=1 again: [book, pen] v2 (asked [2], repaired 0)
write v3 ok: false
read {1,2}: [book, pen] v2 (asked [1, 2], repaired 0)
read {0,1}: [pen] v3 (asked [0, 1], repaired 1)
```

Kya hua, line by line:

- Replica 2 down tha jab v2 likha gaya. W = 2 phir bhi mil gaya (replica 0, 1), toh write success.
- R = 1 sirf replica 2 se: W + R = 3, N se bada nahi, toh **stale** v1 mila.
- R = 2 (replica 1, 2): overlap guaranteed, v2 mila, aur replica 2 **repair** ho gaya. Ab R = 1 bhi v2 deta hai.
- v3 ke time do replicas down: sirf 1 ACK, client ko **fail**. Lekin replica 0 pe v3 pada hai! Ab {1, 2} se padho toh v2, {0, 1} se padho toh v3 (aur read repair use phaila bhi deta hai). Client ke hisaab se fail hui write, system mein jeet gayi. Yahi edge case #1 hai.

::: interview
"W + R > N toh strong consistency?" ka balanced jawab: "Overlap se zyada tar reads latest dekhti hain, isliye ise aksar 'strong-ish' bolte hain. Par yeh linearizable nahi hai: partially failed writes dikh sakti hain, in-flight writes ke beech reads flip-flop kar sakti hain, aur concurrent writes LWW timestamps se resolve hoti hain. Agar mujhe compare-and-set ya unique claim chahiye, toh consensus chahiye: Cassandra LWT (Paxos), ya etcd / DB transaction."
:::

## Replicas ko wapas sync rakhna

Leaderless system mein koi leader nahi jo sabko log bheje. Toh jo replica down tha ya message miss kar gaya, woh catch up kaise kare? Teen mechanisms, alag time scales pe:

### 1. Hinted handoff (minutes)

Replica C down hai. Coordinator C ki write ek **hint** ke roop mein apne paas (ya kisi aur node pe) rakh leta hai: "jab C wapas aaye, use yeh dena". C lauta, hint deliver, done.

- Cassandra mein hints ek window tak hi rakhe jaate hain (`max_hint_window`, default 3 ghante). Node usse zyada down raha toh hints band, aur full repair chahiye.
- Hints sirf transient failures ke liye hain. Hint rakhne wala node khud mar gaya toh hint gaya.

### 2. Read repair (har read pe)

Read ke time coordinator ne dekha ki R replicas mein se kisi ke paas purana version hai, toh naya version us pe likh deta hai (upar Java demo mein yahi). Jo data baar baar padha jaata hai, woh khud theek hota rehta hai. **Kamzori**: jo data kabhi padha nahi jaata (purane records), woh kabhi repair nahi hota.

### 3. Anti-entropy with Merkle trees (background)

Background process jo do replicas ka **poora data** compare karke differences sync karta hai. Problem: 1 TB data ko network pe compare karna? Bahut mehenga. Solution: **Merkle tree** (hash tree).

- Data ko key ranges mein baanto. Har leaf = ek range ke saare rows ka hash.
- Har parent = apne children ke hashes ka hash. Root = poore data ka "fingerprint".
- Do replicas pehle **sirf root hash** compare karein. Same? Poora data same, kuch transfer nahi. Alag? Children compare karo, aur sirf mismatch wali branch mein neeche jao.

```mermaid
flowchart TD
    R1["Root: H(H12, H34)"] --> L1["H12 = H(H1, H2)"]
    R1 --> L2["H34 = H(H3, H4)"]
    L1 --> K1["H1: keys 0-249"]
    L1 --> K2["H2: keys 250-499"]
    L2 --> K3["H3: keys 500-749 (mismatch)"]
    L2 --> K4["H4: keys 750-999"]
```

1 crore keys mein sirf ek range alag hai toh `log` levels ke hashes compare karke sirf woh range bhejte hain, poora data nahi. Dynamo paper aur Cassandra (`nodetool repair`) yahi karte hain. Cassandra mein repair **operational zimmedari** hai: regularly chalana padta hai (tombstones ke `gc_grace_seconds`, default 10 din, ke andar), warna deleted data "zombie" ban ke wapas aa sakta hai. Git aur blockchains bhi Merkle trees use karte hain, same idea: chhota hash, bada data verify.

| Mechanism | Kab chalta hai | Kya cover karta hai | Kya miss karta hai |
|---|---|---|---|
| Hinted handoff | Node wapas aate hi | Chhoti downtime ki writes | Lambi downtime, hint holder ka crash |
| Read repair | Har read pe (ya probability se) | Hot data | Kabhi na padha gaya data |
| Anti-entropy (Merkle) | Background, scheduled | Sab kuch | Mehenga (CPU, I/O), slow |

### Sloppy quorum

N home replicas mein se itne down hain ki W poora nahi ho raha. Strict quorum: write **fail**. **Sloppy quorum** (Dynamo paper, Riak): write ko kisi aur healthy node pe likh do jo is key ka home nahi hai, aur hint ke saath; baad mein home replica ko handoff.

- Fayda: **write availability** bahut badh jaati hai. Shopping cart ke liye "add to cart kabhi fail nahi hona chahiye" (Amazon ka original goal).
- Nuksaan: W "galat" nodes pe hai, toh W + R > N ka overlap guarantee **khatam**. Read home replicas se karoge toh latest miss ho sakta hai.
- Cassandra sloppy quorum nahi karta: hints consistency level mein count nahi hote (sirf `ANY` level ko chhod ke).

## Conflicts: last-write-wins vs vector clocks

Leaderless (aur multi-leader) mein do clients same key ko **concurrently** likh sakte hain, alag replicas pe. Replicas sync hote waqt dono versions milte hain. Kaun sahi?

### Last-write-wins (LWW)

Har write ke saath timestamp. Sabse bada timestamp jeetega, baaki **chupchaap discard**. Cassandra yahi karta hai (cell level pe).

- Fayda: simple, har replica independently same faisla leta hai, storage mein ek hi version.
- Nuksaan 1: **concurrent writes mein ek ka data chupchaap gayab**. Dono clients ko "OK" mila tha.
- Nuksaan 2: **clock skew**. Node A ki ghadi 2 second aage hai. B pe jo write sach mein baad mein hui, uska timestamp chhota, toh woh haar gayi. NTP sync milliseconds tak laata hai par guarantee nahi deta, aur VM pause, leap second, galat NTP server sab hota hai.

LWW kab theek: data immutable hai (har write naya unique key, jaise `event_id`, toh conflict hi nahi), ya loss chalta hai ("last seen", cache entries).

### Vector clocks / version vectors

Idea: timestamp ki jagah har version ke saath track karo **"kis replica ne is key ko kitni baar update kiya"**. Isse pata chalta hai ki do versions mein se ek doosre ka **descendant** hai (toh purana discard), ya dono **concurrent** hain (toh dono rakho, "siblings", aur merge karo).

Example: shopping cart, do replicas X aur Y.

| Step | Kya hua | Version | Vector |
|---|---|---|---|
| 1 | Phone se "book" add, X pe | `[book]` | {X:1} |
| 2 | Laptop ne {X:1} padha, "pen" add, X pe | `[book, pen]` | {X:2} |
| 3 | Partition. Phone ne {X:2} padha, "lamp" add, Y pe | `[book, pen, lamp]` | {X:2, Y:1} |
| 4 | Laptop ne {X:2} padha, "pen" hataya, X pe | `[book]` | {X:3} |

Ab {X:2, Y:1} aur {X:3} compare:

- {X:3} mein X = 3 > 2, par Y = 0 < 1. {X:2, Y:1} mein Y bada, X chhota. **Koi bhi doosre se poori tarah bada nahi** → concurrent. Dono rakho (siblings).
- Agar {X:2} vs {X:3} hota toh X:3 har component mein ≥, toh {X:3} descendant, purana discard.

Merge kaun karega? Application (agle read pe dono siblings milte hain, app merge karke likhti hai). Cart ke liye "union" ek simple rule hai, par isme hataya hua "pen" wapas aa sakta hai, jo Amazon Dynamo paper mein mana gaya famous anomaly hai ("deleted items can resurface"). Better merge ke liye CRDTs ([hld-10](#/topic/hld-10)).

| | LWW (timestamps) | Vector clocks / version vectors |
|---|---|---|
| Concurrent writes | Ek jeetta, baaki chupchaap lost | Detect hote hain, dono rakhe jaate hain |
| Clock dependency | Haan (skew = galat winner) | Nahi (logical counters) |
| App complexity | Zero | App ko siblings merge karne padte hain |
| Metadata | Ek timestamp | Har replica / client ka counter (badh sakta hai, pruning chahiye) |
| Used by | Cassandra, DynamoDB global tables (default) | Dynamo (paper), Riak (dotted version vectors) |

::: note
Naam ka chhota fark: **vector clock** saare events (processes ke beech messages) ka causal order track karta hai. **Version vector** sirf ek data item ke replicas ka version track karta hai. Databases mein asal mein version vectors use hote hain, par log dono naam mix karte hain. Interview mein "vector clock" bolna chalega.
:::

## Consensus kyun chahiye

Quorums aur LWW ke saath bhi ek cheez nahi milti: **sab nodes ka ek hi faisle pe pakka agreement, jo kabhi palte nahi**. Yeh kahan chahiye:

- **Leader election**: do nodes khud ko leader na samjhein (split brain, [hld-10](#/topic/hld-10)).
- **Distributed lock / lease**: ek waqt pe ek hi owner.
- **Unique constraint / compare-and-set**: username "priya" sirf ek ko mile; seat ek ko mile.
- **Atomic commit**: ek transaction saare shards pe commit ya saare pe abort ([hld-16](#/topic/hld-16)).
- **Cluster config / membership**: "abhi cluster mein kaun kaun hai, kaunsa shard kahan hai" sab ek hi maanein.
- **Totally ordered log**: saare replicas same operations same order mein apply karein (replicated state machine).

Formally, consensus ke teen promises:

1. **Agreement**: koi do nodes alag value decide nahi karte.
2. **Validity**: decide hui value kisi ne propose ki thi (jaadu se nahi aayi).
3. **Termination**: jo node crash nahi hua, woh kabhi na kabhi decide karega.

Mushkil kyun hai? Network messages delay ho sakte hain, aur ek slow node aur ek dead node mein farak karna namumkin hai. **FLP result** (Fischer, Lynch, Paterson, 1985) kehta hai ki purely asynchronous network mein (koi time bound nahi), agar ek bhi node crash ho sakta hai, toh koi deterministic algorithm **hamesha** terminate hone ki guarantee nahi de sakta. Practical systems isse timeouts se bachte hain: **safety** (agreement) kabhi nahi tootti, aur **liveness** (progress) tab milti hai jab network "kaafi der tak theek" ho.

**History ek paragraph mein**: Leslie Lamport ka **Paxos** (1990 ke aas paas likha gaya, 1998 mein publish hua; "Paxos Made Simple" 2001) pehla famous solution tha. Google Chubby aur Spanner Paxos pe hain. Paxos correct hai par samajhna aur poora system banana (Multi-Paxos) notoriously mushkil. 2014 mein Diego Ongaro aur John Ousterhout ne **Raft** diya, jiska explicit goal tha **"understandability"**. Aaj zyada tar naye systems Raft use karte hain. ZooKeeper ka **Zab** aur purana **Viewstamped Replication** same family ke hain.

## Raft: big picture

Raft ek **replicated log** banata hai. Har node ke paas ek log (commands ki list) aur ek **state machine** (jaise key-value map). Agar saare nodes **same commands same order** mein apply karein, toh sab ki state same hogi. Yahi **replicated state machine** hai.

```mermaid
flowchart LR
    C[Client] -->|"SET x=5"| L["Leader: log + state machine"]
    L -->|AppendEntries| F1["Follower 1: log + state machine"]
    L -->|AppendEntries| F2["Follower 2: log + state machine"]
    L -->|"commit after majority, then reply"| C
```

Raft problem ko teen hisson mein todta hai: **leader election**, **log replication**, **safety**.

### Roles aur terms

Har node teen mein se ek role mein:

- **Leader**: saari client requests leta hai, log entries followers ko bhejta hai, regular heartbeats bhejta hai. Ek term mein max **ek** leader.
- **Follower**: passive. Leader ki baat maanta hai, votes deta hai.
- **Candidate**: follower jo leader se sunna band hone pe election lad raha hai.

```mermaid
stateDiagram-v2
    [*] --> Follower
    Follower --> Candidate: election timeout, no heartbeat
    Candidate --> Leader: votes from majority
    Candidate --> Follower: sees leader or higher term
    Candidate --> Candidate: split vote, timeout again
    Leader --> Follower: sees higher term
```

**Term** = Raft ki "logical clock". Ek badhta number (1, 2, 3...). Har term ek election se shuru hota hai. Har message mein term hota hai, aur rules simple hain:

- Kisi ne mujhe **bada term** dikhaya → main turant us term pe aa jaata hoon aur follower ban jaata hoon (chahe main leader tha).
- Kisi ne **chhota term** wala message bheja → reject. Purana leader isi se pakda jaata hai.

Term hi aage chalke **fencing token** ka kaam karta hai.

## Raft leader election

1. Har follower ka ek **election timeout** hai, **randomized** (Raft paper mein example 150–300 ms; etcd ke defaults heartbeat 100 ms aur election timeout 1 s hain). Leader ka heartbeat aata rahe toh timer reset hota rehta hai.
2. Heartbeat nahi aaya, timeout hua: follower **candidate** banta hai, `term++`, khud ko vote deta hai, aur sabko **RequestVote** bhejta hai.
3. Har node **ek term mein sirf ek vote** deta hai (pehle aao pehle pao), aur woh vote disk pe persist karta hai (restart pe do baar vote na de).
4. **Election restriction**: node sirf us candidate ko vote deta hai jiska log **kam se kam utna up-to-date** ho jitna uska apna. "Up-to-date" = pehle last entry ka term compare (bada jeeta), term barabar toh log ki length (lamba jeeta).
5. **Majority votes** mile → leader. Turant heartbeats bhejta hai taaki koi aur election na ho.
6. Koi aur leader (same ya bada term) dikh gaya → follower ban jao. Kisi ko majority nahi mili (**split vote**) → timeout ke baad naya term, naya election. Randomized timeouts ki wajah se aksar ek node pehle jaagta hai aur jeet jaata hai.

Kyun ek term mein do leaders impossible? Leader ko majority chahiye, aur har node ek term mein ek hi vote deta hai. Do majorities kabhi disjoint nahi ho sakti (5 mein 3 + 3 = 6 > 5), toh do candidates dono majority nahi le sakte.

### Java demo: RequestVote rule aur fencing token

Neeche 5 nodes hain. Purane leader (term 2) ne entry 4 sirf S1, S2, S3 tak pahunchayi thi (yaani majority pe, toh woh **committed** hai). S5 ka log sabse peeche hai. Dekho kya hota hai jab S5 pehle election lade, aur phir purana leader GC pause se jaag ke write kare.

```java run
import java.util.*;

// Raft's RequestVote rule in miniature: one vote per term, and only for a candidate
// whose log is at least as up-to-date as the voter's (compare last term, then length).
class RaftNode {
    final String id;
    long currentTerm;
    String votedFor;                       // who got my vote in currentTerm
    final List<Long> log;                  // term of each entry

    RaftNode(String id, long term, Long... entryTerms) {
        this.id = id;
        this.currentTerm = term;
        this.log = new ArrayList<>(List.of(entryTerms));
    }

    long lastTerm() { return log.isEmpty() ? 0 : log.get(log.size() - 1); }

    boolean requestVote(long term, String candidate, long candLastTerm, int candLastIndex) {
        if (term < currentTerm) return false;              // stale candidate
        if (term > currentTerm) {                          // newer term: step down, forget old vote
            currentTerm = term;
            votedFor = null;
        }
        boolean upToDate = candLastTerm > lastTerm()
                || (candLastTerm == lastTerm() && candLastIndex >= log.size());
        if ((votedFor == null || votedFor.equals(candidate)) && upToDate) {
            votedFor = candidate;
            return true;
        }
        return false;
    }
}

// Storage that accepts a write only if its fencing token (leader term) is not older
// than the highest token it has already seen.
class FencedStorage {
    private long highestToken = 0;
    final List<String> accepted = new ArrayList<>();

    boolean write(long token, String data) {
        if (token < highestToken) return false;
        highestToken = token;
        accepted.add(data + "@term" + token);
        return true;
    }
}

class Main {
    static String election(List<RaftNode> cluster, RaftNode candidate) {
        candidate.currentTerm++;
        candidate.votedFor = candidate.id;
        List<String> votes = new ArrayList<>(List.of(candidate.id));
        for (RaftNode n : cluster) {
            if (n != candidate && n.requestVote(candidate.currentTerm, candidate.id,
                    candidate.lastTerm(), candidate.log.size())) {
                votes.add(n.id);
            }
        }
        boolean won = votes.size() > cluster.size() / 2;
        return candidate.id + " term " + candidate.currentTerm + " votes " + votes
                + (won ? " -> LEADER" : " -> lost");
    }

    public static void main(String[] args) {
        // Five nodes. The old leader (term 2) replicated entry 4 to S1, S2, S3 only.
        RaftNode s1 = new RaftNode("S1", 2, 1L, 1L, 2L, 2L);
        RaftNode s2 = new RaftNode("S2", 2, 1L, 1L, 2L, 2L);
        RaftNode s3 = new RaftNode("S3", 2, 1L, 1L, 2L, 2L);
        RaftNode s4 = new RaftNode("S4", 2, 1L, 1L, 2L);
        RaftNode s5 = new RaftNode("S5", 2, 1L, 1L);
        List<RaftNode> cluster = List.of(s1, s2, s3, s4, s5);

        // S5 times out first, but its log is behind: the committed entry 4 must survive.
        System.out.println(election(cluster, s5));
        // S2 times out next with a higher term and a complete log.
        System.out.println(election(cluster, s2));

        // Fencing: the old term-2 leader wakes up from a long GC pause and tries to write.
        FencedStorage storage = new FencedStorage();
        System.out.println("new leader write ok: " + storage.write(s2.currentTerm, "x=1"));
        System.out.println("old leader write ok: " + storage.write(2, "x=0"));
        System.out.println("storage has: " + storage.accepted);
    }
}
```

```output
S5 term 3 votes [S5] -> lost
S2 term 4 votes [S2, S1, S3, S4, S5] -> LEADER
new leader write ok: true
old leader write ok: false
storage has: [x=1@term4]
```

Samjho:

- S5 ka last entry term 1 hai, baaki sabka term 2. Election restriction ki wajah se koi use vote nahi deta. Agar S5 jeet jaata toh committed entry 4 (jo S1–S3 pe hai) kho jaati. **Yahi rule committed data ko bachata hai**: committed entry majority pe hai, aur jeetne ke liye bhi majority chahiye, toh kam se kam ek voter ke paas woh entry hogi aur woh incomplete log wale candidate ko vote nahi dega.
- S2 ka log complete hai, toh sab vote dete hain (S4 ka log chhota hai, S5 ka purana). S2 term 4 ka leader.
- Purana term-2 leader jaaga aur storage pe likhne aaya. Storage term 4 dekh chuka hai, toh term 2 wali write **reject**. Yeh fencing hai (neeche detail).

## Raft log replication

Leader ban gaye. Ab client ne `SET x = 5` bheja:

1. Leader entry apne log mein **append** karta hai: `(index 7, term 4, SET x=5)`. Abhi apply nahi.
2. Leader **AppendEntries** RPC sab followers ko bhejta hai (yahi heartbeat bhi hai, khaali entries ke saath).
3. Jaise hi entry **majority** (leader khud bhi count) ke log mein durable ho jaaye, entry **committed**. Leader `commitIndex = 7` karta hai, entry state machine pe **apply** karta hai, client ko reply deta hai.
4. Agle AppendEntries mein leader `commitIndex` bhejta hai, followers bhi apply kar lete hain.

```mermaid
sequenceDiagram
    participant C as Client
    participant L as Leader
    participant F1 as Follower 1
    participant F2 as Follower 2
    C->>L: SET x=5
    L->>L: append (idx 7, term 4)
    L->>F1: AppendEntries(prev 6/4, entry 7)
    L->>F2: AppendEntries(prev 6/4, entry 7)
    F1-->>L: ok
    Note over L: 2 of 3 have it: committed
    L-->>C: OK
    F2-->>L: ok (late is fine)
```

### Consistency check: logs kabhi diverge kaise nahi rehte

Har AppendEntries ke saath leader bhejta hai: "nayi entry se **just pehle wali** entry ka index aur term" (`prevLogIndex`, `prevLogTerm`). Follower check karta hai: "kya mere log mein us index pe wahi term hai?"

- **Haan** → append karo (aur agar us jagah koi conflicting entry thi toh use aur uske baad ki sab hatao).
- **Nahi** → reject. Leader us follower ke liye `nextIndex` ek peeche karke dobara try karta hai, jab tak matching point na mil jaaye. Phir wahan se aage leader ka log overwrite.

Is induction se **Log Matching Property** milti hai: do logs mein agar kisi index pe same term ki entry hai, toh us index tak dono logs poore same hain. Leader kabhi apna log delete / overwrite nahi karta; followers ka log leader ke hisaab se theek hota hai.

### Commit rule ki ek subtlety

Naya leader purane terms ki entries ko "majority pe hai" dekh ke **directly commit nahi** karta. Raft paper ka famous "Figure 8" scenario dikhata hai ki aisa karne se ek committed lagne wali entry baad mein overwrite ho sakti hai. Rule: leader sirf **apne current term ki entry** ko majority count se commit karta hai; jab woh commit hoti hai, toh usse pehle ki saari entries (purane terms ki bhi) automatically commit maani jaati hain. Isliye practical implementations naye term ki shuruaat mein ek **no-op entry** append karte hain, taaki purani entries jaldi commit ho jaayein.

### Safety ek line mein

**Committed entry kabhi nahi khoti**: woh majority pe hai, aur koi bhi naya leader majority votes se banta hai jinme se kam se kam ek ke paas woh entry hai, aur election restriction incomplete log wale ko jeetne nahi deti. Isliye har future leader ke log mein woh entry hogi.

## Raft ke practical hisse

### Reads: leader se padha toh bhi stale?

Haan, ho sakta hai! Leader ko partition ne alag kar diya, naya leader ban gaya, aur purana leader abhi bhi khud ko leader samajh ke apni local state se read de raha hai. Linearizable read ke tareeke:

- **Read ko log se guzaaro**: read bhi ek log entry. Correct par mehenga (har read pe disk write + majority).
- **ReadIndex** (etcd): leader apna current commitIndex note karta hai, ek heartbeat round se confirm karta hai ki majority abhi bhi use leader maanti hai, phir state machine us index tak apply hone ka wait karke read deta hai. Disk write nahi, ek network round trip.
- **Lease read**: leader maan leta hai ki election timeout ke andar koi naya leader nahi ban sakta, toh lease ke andar bina round trip ke padhta hai. Fastest, par **clock drift** pe depend karta hai.
- **Follower / serializable read**: kisi bhi node se local read. Fast, scalable, par stale ho sakta hai (etcd ka `--consistency=s`).

### Membership changes

3 node cluster ko 5 ka karna hai. Agar har node alag waqt pe naya config dekhe, toh ek pal aisa aa sakta hai jab purane config ki majority aur naye config ki majority **alag alag leaders** chun lein. Raft ke do tareeke:

- **Joint consensus** (paper): beech mein ek "joint" config jahan har faisle ko **purani aur nayi dono majorities** chahiye. Phir naya config.
- **Single-server changes** (Ongaro ki thesis): ek waqt mein sirf ek node add / remove. Ek node ke fark mein purani aur nayi majorities hamesha overlap karti hain, toh safe.

Practical extras: **learner / non-voting members** (etcd 3.4 se): naya node pehle bina vote ke catch up kare, phir voter bane, taaki catch-up ke dauran quorum kamzor na ho. **Pre-vote**: network se kata hua node baar baar term badha ke wapas aane pe healthy leader ko disturb na kare; pehle "kya main jeet sakta hoon?" poochta hai.

### Log compaction: snapshots

Log hamesha badhta rahega. Isliye har node time time pe state machine ka **snapshot** leta hai aur us point tak ka log delete karta hai. Koi follower itna peeche hai ki leader ke paas woh entries hi nahi, toh leader poora snapshot bhejta hai (**InstallSnapshot**).

## Split brain aur fencing tokens

[hld-10](#/topic/hld-10) mein split brain dekha: purana leader mara nahi tha, sirf kata hua tha ya lamba GC pause mein tha, aur naye leader ke saath woh bhi writes kar raha hai. Raft cluster ke **andar** yeh nahi hone deta (purana leader majority ke bina commit hi nahi kar sakta). Lekin cluster ke **bahar** ka resource?

Classic example: ek distributed lock (etcd / ZooKeeper / Redis lease) lo, aur lock holder S3 / DB / file storage pe likhe:

1. Client 1 ne lock liya (lease 10 s).
2. Client 1 ka **GC pause** 15 s ka. Lease expire.
3. Client 2 ne lock liya, storage pe likha.
4. Client 1 jaaga. Use lagta hai uske paas abhi bhi lock hai. Storage pe purana data likh diya. **Corruption.**

Lock service ne kuch galat nahi kiya. Problem: client ko pata hi nahi ki woh "time mein peeche" hai, aur storage ko pata nahi ki yeh write purane owner ki hai.

**Fencing token** fix: lock service har grant pe ek **monotonically badhta number** deta hai (Raft term, etcd ka revision, ZooKeeper ka zxid). Client har write ke saath token bhejta hai. Storage ab tak dekha gaya **sabse bada token** yaad rakhta hai aur chhote token wali write reject karta hai (Java demo ka `FencedStorage`).

```mermaid
sequenceDiagram
    participant C1 as Client 1
    participant L as Lock service
    participant C2 as Client 2
    participant S as Storage
    C1->>L: acquire
    L-->>C1: ok, token 33
    Note over C1: long GC pause, lease expires
    C2->>L: acquire
    L-->>C2: ok, token 34
    C2->>S: write (token 34)
    S-->>C2: ok, highest = 34
    C1->>S: write (token 33)
    S-->>C1: rejected, 33 < 34
```

Martin Kleppmann ne 2016 mein Redis ke **Redlock** algorithm ki isi basis pe critique ki thi: Redlock tokens nahi deta aur timing assumptions pe chalta hai, toh correctness wale locks ke liye kaafi nahi. Simple rule:

- **Efficiency lock** (do workers same kaam na karein, kabhi kabhi duplicate chal jaaye toh bas thoda waste): Redis `SET NX PX` theek.
- **Correctness lock** (do owners = data corruption / double payment): consensus-based store (etcd, ZooKeeper) + **fencing tokens**, aur storage side pe token check. Ya behtar: storage ka apna conditional write / transaction use karo.

## Raft (aur cousins) kahan use hote hain

| System | Kya consensus se karta hai |
|---|---|
| **etcd** | Poora key-value store Raft pe. Kubernetes ki saari cluster state isi mein |
| **Consul** | Server nodes Raft se catalog / KV / config replicate karte hain (membership gossip se alag) |
| **Kafka (KRaft mode)** | Cluster metadata (topics, partitions, leaders) ek controller quorum mein Raft-variant se. Kafka 4.0 (2025) se ZooKeeper mode poori tarah hata diya gaya. Note: partitions ka data replication ISR model se hota hai, Raft se nahi ([hld-18](#/topic/hld-18)) |
| **CockroachDB, TiDB (TiKV), YugabyteDB** | Har range / region / tablet ka alag Raft group. Hazaron chhote Raft groups ek cluster mein |
| **MongoDB replica sets** | Election protocol Raft se inspired |
| **RabbitMQ quorum queues, Redpanda, NATS JetStream** | Queue / partition data Raft se replicate |
| **ZooKeeper** | Zab (Raft jaisa, alag protocol) |
| **Google Spanner, Chubby** | Paxos (Multi-Paxos) |

Pattern dekho: **chhota, critical metadata** (config, leader info, locks) ke liye ek dedicated consensus store (etcd / ZooKeeper / KRaft controllers), aur **bade data** ke liye ya toh per-shard Raft groups (CockroachDB style) ya simpler replication (ISR, async) jiska leader consensus store chunta hai.

## Consensus ki keemat

Consensus free nahi hai. Design mein yeh numbers aur limits yaad rakho (approximate):

- **Har write = leader se majority tak ek round trip + disk fsync.** Ek AZ / region mein ~1–10 ms. Cross-region cluster mein ~100+ ms per write.
- **Throughput leader pe bound hai.** Saari writes ek leader se guzarti hain. Scale chahiye toh data ko shards mein baanto, har shard ka alag Raft group (CockroachDB, TiKV).
- **Size**: 3 ya 5 voters typical. 5 se zyada voters = har write pe zyada ACKs ka wait, faayda kam. Read scale ke liye learners / follower reads.
- **Majority chahiye**: 5 mein se 3 gaye toh cluster **read-only ya band** (CP!). Isliye nodes ko alag AZs mein rakho: 3 AZ mein 3 ya 5 nodes, taaki ek AZ jaane pe majority bachi rahe.
- **etcd ko bada database mat banao**: uska recommended data size kuch GB tak hai (default backend quota 2 GB, configurable). Yeh config / metadata ke liye hai, user data ke liye nahi.

| Question | Quorum (leaderless) | Consensus (Raft) |
|---|---|---|
| Leader? | Nahi | Haan, ek per term |
| Write availability | Bahut high (W replicas kaafi, sloppy bhi) | Majority + leader zaroori |
| Ordering | Per-key timestamps / vectors | Total order (ek log) |
| Linearizable? | Nahi (by default) | Haan (leader + ReadIndex reads) |
| Conflicts | Ho sakte hain (LWW / siblings) | Nahi hote |
| Kahan | Cassandra, Riak, Dynamo-style stores | etcd, Consul, KRaft, CockroachDB, Spanner (Paxos) |

## Interview angle

Consensus interview mein do tarah aata hai: (a) design mein "leader kaise chunoge / lock kaise loge / metadata kahan rakhoge", aur (b) seedha "Raft samjhao".

**(a) Design mein**, ek line kaafi hai, par sahi line:

- "Shard → node mapping aur leader info etcd / ZooKeeper mein rakhenge, jo Raft / Zab se majority pe replicated hai. Workers lease lete hain aur fencing token ke saath likhte hain."
- "Job scheduler mein ek hi scheduler active hona chahiye: etcd lease se leader election, aur DB writes mein term number check" ([hld-d17](#/topic/hld-d17)).
- "KV store design mein ([hld-d03](#/topic/hld-d03)): consistent hashing + N = 3, tunable W / R, hinted handoff, read repair, Merkle tree anti-entropy, aur conflict ke liye LWW ya vector clocks: trade-off batao."

**(b) "Raft samjhao"** ka 2-minute structure:

1. Goal: replicated log, taaki saare nodes same order mein commands apply karein.
2. Roles + terms. Election: randomized timeout, RequestVote, ek vote per term, majority, election restriction.
3. Replication: AppendEntries with prevIndex / prevTerm check, majority pe committed, phir apply.
4. Safety: committed entry har future leader ke paas hogi (majority overlap + election restriction).
5. Practical: 2f + 1 nodes, leader bottleneck, ReadIndex reads, snapshots, membership changes.

Common follow-ups:

- **"Network partition mein Raft cluster ka kya hota hai?"** → Majority wali side naya leader chun ke chalti hai. Minority side ka purana leader writes commit nahi kar sakta (majority ACK nahi milega), toh clients ko timeout. Partition theek hone pe purana leader bada term dekh ke follower ban jaata hai, aur uske uncommitted entries overwrite ho jaati hain.
- **"Even number of nodes kyun nahi?"** → 4 nodes ki majority 3 hai, toh 4 bhi sirf 1 failure tolerate karta hai, 3 jitna; aur 2–2 partition mein koi side majority nahi. Extra node sirf cost.
- **"Redis lock kaafi hai?"** → Efficiency ke liye haan. Correctness ke liye consensus-backed lock + fencing token, kyunki GC pause / clock drift mein do owners ho sakte hain.

::: interview
Senior signal: consensus ko **chhota rakhne** ki baat karo. "Har request ko Raft se guzaarna mehenga hai, isliye sirf metadata aur leadership consensus store mein rakhunga; bulk data shards mein, har shard ka leader us store se chuna jaayega. Aur jahan bhi lock ke peeche external write hai, wahan fencing token check." Yeh dikhata hai ki tum algorithm hi nahi, uski cost aur boundaries bhi samajhte ho.
:::

## Quick recap

- Quorum: N copies, W write ACKs, R read replies. **W + R > N** = read aur write sets overlap. Majority = 2f + 1 nodes, f failures; odd cluster sizes.
- R + W > N **linearizable nahi**: partially failed writes dikhti hain, in-flight writes pe reads flip-flop, LWW clock skew, sloppy quorum, replica restore.
- Sync mechanisms: **hinted handoff** (chhoti downtime, Cassandra window 3 h), **read repair** (hot data), **anti-entropy with Merkle trees** (sab data, background; Cassandra repair regularly chalao).
- **Sloppy quorum**: home replicas down hon toh doosre nodes pe likho; availability badhti, overlap guarantee jaati. Dynamo / Riak haan, Cassandra nahi.
- Conflicts: **LWW** (simple, concurrent writes chupchaap lost, clock skew) vs **vector clocks / version vectors** (concurrent detect, siblings, app merge).
- Consensus = agreement + validity + termination. Leader election, locks, unique claims, atomic commit, config ke liye. FLP: async mein guaranteed termination nahi, isliye timeouts; safety hamesha.
- **Raft**: replicated log. Roles (leader, follower, candidate), **terms**. Election: randomized timeout, RequestVote, ek vote per term, majority, **election restriction** (last term, phir length).
- Replication: AppendEntries + prevLogIndex / prevLogTerm check, **majority pe committed**, phir apply. Sirf current-term entry count se commit (no-op entry).
- Reads: log read, **ReadIndex**, lease read (clock pe depend), follower read (stale). Membership: joint consensus ya single-server changes, learners, pre-vote. Snapshots se log compaction.
- **Fencing token**: badhta number (term / revision); storage chhota token reject kare. GC pause wala purana owner corruption nahi kar paata.
- Raft users: etcd (Kubernetes), Consul, Kafka KRaft (metadata), CockroachDB / TiKV / YugabyteDB (per-range groups), RabbitMQ quorum queues. Paxos: Spanner, Chubby. Zab: ZooKeeper.

::: card
@q Quorum mein W + R > N ka matlab kya hai aur kyun kaam karta hai?
@a N copies, write W replicas ke ACK pe success, read R replicas se aur sabse naya version return. W + R > N ho toh pigeonhole se write set aur read set mein kam se kam ek replica common hoga, jisne latest write dekhi hai. N = 3, W = 2, R = 2 balanced setting hai: ek node down hone pe reads aur writes dono chalte hain.
:::

::: card
@q R + W > N hone ke bawajood linearizability kyun nahi milti?
@a Edge cases: (1) W se kam replicas pe hui "failed" write rollback nahi hoti, kuch reads use dekhti hain kuch nahi; (2) write in-flight ho toh ek reader naya aur baad wala reader purana dekh sakta hai; (3) concurrent writes LWW timestamps se resolve, clock skew galat winner chunta hai; (4) sloppy quorum overlap tod deta hai; (5) replica khaali restore hua toh uski ACKed writes gayab. CAS ke liye consensus (Cassandra LWT / Paxos) chahiye.
:::

::: card
@q 2f + 1 rule kya hai aur clusters odd size ke kyun hote hain?
@a Majority quorum ke saath f failures tolerate karne ke liye 2f + 1 nodes chahiye: 3 nodes = 1 failure, 5 = 2. 4 nodes ki majority 3 hai, toh woh bhi sirf 1 failure tolerate karta hai, aur 2–2 split mein kisi side ko majority nahi milti. Even node sirf cost aur latency badhata hai.
:::

::: card
@q Hinted handoff, read repair aur anti-entropy mein fark?
@a Hinted handoff: down replica ki writes coordinator hint ke roop mein rakhta hai aur wapas aane pe deliver karta hai; chhoti downtime ke liye (Cassandra window default 3 ghante). Read repair: read ke time purane replicas ko naya version likh dena; sirf padhe jaane wale data ko theek karta hai. Anti-entropy: background mein Merkle trees se replicas compare karke sab data sync; complete par mehenga.
:::

::: card
@q Merkle tree anti-entropy mein kaise madad karta hai?
@a Data ko key ranges mein baanto, har leaf = range ka hash, har parent = children ke hashes ka hash. Do replicas pehle sirf root compare karte hain: same toh poora data same. Alag toh sirf mismatch wali branch mein neeche jaate hain, aur sirf alag ranges transfer karte hain. Poora data network pe compare karne ki jagah log(levels) hashes.
:::

::: card
@q Sloppy quorum kya hai aur iski keemat kya hai?
@a Jab key ke home replicas itne down hon ki W poora na ho, toh write ko kisi aur healthy node pe hint ke saath likh do, baad mein handoff. Write availability badhti hai (Dynamo ka cart use case). Keemat: write "galat" nodes pe hai toh W + R > N overlap guarantee nahi rehta, stale reads possible. Dynamo / Riak karte hain; Cassandra mein hints consistency level mein count nahi hote (sirf ANY).
:::

::: card
@q Last-write-wins ke do bade nuksaan kya hain?
@a (1) Concurrent writes mein ek write chupchaap discard ho jaati hai, jabki dono clients ko OK mila tha. (2) Clock skew: jis node ki ghadi aage hai uski purani write bhi jeet sakti hai, aur sach mein baad wali write haar jaati hai. LWW tab theek jab data immutable ho (har write naya key) ya loss chal jaaye.
:::

::: card
@q Vector clock (version vector) se concurrent writes kaise detect hote hain?
@a Har version ke saath per-replica counters: {X:2, Y:1}. Agar ek vector har component mein doosre se ≥ hai toh woh descendant hai, purana discard. Agar koi bhi doosre ko poori tarah dominate nahi karta (jaise {X:3} vs {X:2, Y:1}), toh writes concurrent hain: dono versions siblings ke roop mein rakho aur app merge kare (cart ke liye union, ya CRDT).
:::

::: card
@q Consensus problem ke teen properties kya hain, aur yeh kahan chahiye?
@a Agreement (do nodes alag value decide nahi karte), validity (decided value kisi ne propose ki thi), termination (non-crashed nodes kabhi decide karenge). Chahiye: leader election, distributed locks, unique claims / compare-and-set, atomic commit, cluster membership / config, aur totally ordered replicated log.
:::

::: card
@q FLP impossibility kya kehta hai, aur practical systems isse kaise deal karte hain?
@a Fischer, Lynch, Paterson (1985): purely asynchronous network mein agar ek bhi node crash ho sakta hai, toh koi deterministic consensus algorithm hamesha terminate hone ki guarantee nahi de sakta (slow aur dead node mein farak nahi kar sakte). Practical systems (Raft, Paxos) timeouts use karte hain: safety (agreement) kabhi nahi tootti, liveness tab milti hai jab network kaafi der stable ho.
:::

::: card
@q Raft mein term kya hai aur kya rules hain?
@a Term ek badhta logical number hai; har term ek election se shuru hota hai aur usme max ek leader. Har message mein term hota hai. Bada term dekha toh turant us term pe aao aur follower bano (leader bhi step down karta hai). Chhote term ka message reject. Isi se purana leader pakda jaata hai, aur term hi fencing token ki tarah kaam karta hai.
:::

::: card
@q Raft leader election step by step batao.
@a Follower ka randomized election timeout (jaise 150–300 ms) bina heartbeat ke khatam hua: candidate bano, term++, khud ko vote, sabko RequestVote. Har node ek term mein ek hi vote deta hai (persisted), aur sirf us candidate ko jiska log kam se kam utna up-to-date ho. Majority mili toh leader, turant heartbeats. Split vote hua toh random timeout ke baad naya term.
:::

::: card
@q Raft ka election restriction kya hai aur kyun zaroori hai?
@a Voter sirf us candidate ko vote deta hai jiska log uske jitna ya zyada up-to-date ho: pehle last entry ka term compare, barabar ho toh log length. Committed entry majority pe hoti hai, aur leader banne ke liye bhi majority chahiye, toh kam se kam ek voter ke paas woh entry hogi aur woh peeche wale candidate ko vote nahi dega. Isse committed data kabhi nahi khota.
:::

::: card
@q Raft log replication aur commit kaise hota hai?
@a Leader entry append karta hai aur AppendEntries bhejta hai jisme prevLogIndex aur prevLogTerm hote hain. Follower tabhi append karta hai jab us index pe uske paas wahi term ho; warna reject, aur leader nextIndex peeche karke retry karta hai jab tak logs match na hon. Entry majority ke log mein durable ho gayi toh committed: leader apply karke client ko reply deta hai, followers agle message mein commitIndex dekh ke apply karte hain.
:::

::: card
@q Raft leader se read karna bhi stale kaise ho sakta hai? Fix?
@a Partitioned purana leader khud ko leader samajh ke local state se read de sakta hai, jabki naya leader writes le chuka hai. Fixes: read ko log entry banao (mehenga), ReadIndex (commitIndex note karo, heartbeat round se majority se leadership confirm karo, apply hone tak wait, phir read), ya lease read (clock drift pe depend). Stale chal jaaye toh follower reads.
:::

::: card
@q Raft cluster membership change mein kya risk hai aur kaise safe karte hain?
@a Agar nodes alag waqt pe naya config dekhein, toh purane config ki majority aur naye config ki majority alag leaders chun sakti hain. Raft paper joint consensus deta hai (beech ke config mein dono majorities chahiye); thesis single-server changes (ek baar mein ek node, majorities hamesha overlap). Practical: naye node ko pehle learner (non-voting) bana ke catch up karao.
:::

::: card
@q Fencing token kya hai? Example do.
@a Lock / lease service har grant pe badhta number deta hai (Raft term, etcd revision, ZooKeeper zxid). Client har write ke saath token bhejta hai, aur storage ab tak ka sabse bada token yaad rakh ke chhote token wali writes reject karta hai. Example: client 1 ka GC pause, lease expire, client 2 ko token 34 mila aur likha; client 1 jaag ke token 33 se likhe toh reject. Split brain ka external damage rokta hai.
:::

::: card
@q Raft kahan kahan use hota hai? Kafka mein Raft ka role kya hai?
@a etcd (Kubernetes state), Consul servers, CockroachDB / TiKV / YugabyteDB (har range ka alag Raft group), RabbitMQ quorum queues, Redpanda; MongoDB election Raft-inspired. Kafka KRaft mode mein cluster metadata controller quorum Raft-variant se replicate karta hai, aur Kafka 4.0 se ZooKeeper hat gaya. Partition data replication phir bhi ISR model se hota hai, Raft se nahi.
:::

::: card
@q Consensus ki performance cost kya hai aur scale kaise karte hain?
@a Har write = leader se majority tak round trip + fsync: ek region mein ms, cross-region 100+ ms. Saari writes ek leader se, toh throughput leader pe bound. Voters 3 ya 5 rakho. Scale ke liye data ko shards mein baanto aur har shard ka alag Raft group (CockroachDB, TiKV), reads ke liye learners / follower reads. Consensus store (etcd) ko sirf metadata ke liye rakho.
:::

::: quiz
@q N = 3, W = 1, R = 1. Kaunsa statement sahi hai?
@options
- Har read latest write dikhayega
- W + R > N nahi hai, toh stale reads possible hain, par availability sabse zyada
- Ek node down hone pe saari writes fail hongi
- Yeh setting linearizable hai
@answer 2
@explain 1 + 1 = 2, N = 3 se bada nahi, toh read set aur write set overlap nahi bhi kar sakte. Badle mein do nodes down hon tab bhi reads aur writes chalte hain.
:::

::: quiz
@q Ek write ko W = 2 chahiye tha par sirf 1 replica ne ACK kiya, client ko "failed" mila. Leaderless store mein aage kya ho sakta hai?
@options
- Write automatically rollback ho jaati hai, koi read use nahi dekhega
- Woh 1 replica pe padi rehti hai; kuch reads use dekhengi, aur read repair use phaila bhi sakta hai
- Saare replicas pe write retry hoti hai jab tak success na ho
- Cluster band ho jaata hai
@answer 2
@explain Leaderless quorum mein partial writes rollback nahi hoti. Isliye R + W > N bhi linearizability nahi deta: client ke hisaab se failed write system mein jeet sakti hai.
:::

::: quiz
@q Kaunsa mechanism un records ko bhi theek karta hai jo kabhi padhe nahi jaate?
@options
- Read repair
- Hinted handoff
- Anti-entropy repair with Merkle trees
- Sloppy quorum
@answer 3
@explain Read repair sirf padhe gaye data ko theek karta hai, hinted handoff sirf chhoti downtime ki writes deliver karta hai. Background anti-entropy (Merkle trees se compare) saara data sync karta hai.
:::

::: quiz
@q Versions ke vectors {X:3} aur {X:2, Y:1} ke baare mein kya sahi hai?
@options
- {X:3} newer hai, doosra discard
- {X:2, Y:1} newer hai, kyunki usme do entries hain
- Dono concurrent hain: koi bhi doosre ko har component mein dominate nahi karta, toh siblings rakho aur merge karo
- Dono same hain
@answer 3
@explain X mein pehla bada hai, Y mein doosra. Koi bhi doosre ka descendant nahi, toh yeh concurrent writes hain. LWW hota toh ek chupchaap lost ho jaati.
:::

::: quiz
@q Raft mein ek term mein do leaders kyun nahi ban sakte?
@options
- Kyunki leader ka IP fixed hota hai
- Kyunki har node ek term mein ek hi vote deta hai aur leader ko majority chahiye; do majorities hamesha overlap karti hain
- Kyunki clocks synchronized hain
- Kyunki ZooKeeper leader assign karta hai
@answer 2
@explain 5 nodes mein majority 3; do candidates ko 3 + 3 = 6 votes chahiye honge, jo ek vote per node per term ke saath impossible hai.
:::

::: quiz
@q S5 ka last log entry term 1 ka hai, baaki nodes ka term 2. S5 election ladta hai. Kya hoga?
@options
- S5 jeet jaayega kyunki usne sabse pehle timeout kiya
- S5 ko votes nahi milenge, kyunki election restriction kehta hai ki voter sirf utne ya zyada up-to-date log wale candidate ko vote de
- S5 jeet ke baaki logs ko apne log se overwrite karega
- Cluster permanently band ho jaayega
@answer 2
@explain Voters last entry ka term compare karte hain; term 2 wale nodes term 1 wale candidate ko vote nahi denge. Isi se committed entries future leaders ke log mein bachi rehti hain.
:::

::: quiz
@q Raft mein entry "committed" kab maani jaati hai?
@options
- Jab leader use apne log mein likhta hai
- Jab saare followers ACK kar dein
- Jab current term ki woh entry majority nodes ke log mein durable ho jaaye
- Jab client ko reply chala jaaye
@answer 3
@explain Majority (leader samet) pe durable = committed; phir leader apply karke reply deta hai. Purane terms ki entries current-term entry ke commit ke saath indirectly commit hoti hain.
:::

::: quiz
@q Client ne lock liya, 20 second ke GC pause mein lease expire hui, doosre client ne lock le ke storage pe likha. Pehla client jaag ke likhne aaya. Kya chiz corruption rokegi?
@options
- Lock ka TTL lamba karna
- Fencing token: storage chhote token wali write reject kare
- Redis ka `SET NX`
- Client pe NTP sync
@answer 2
@explain Lock service sahi kaam kar rahi thi; problem yeh hai ki purana client nahi jaanta ki uska lease gaya. Badhte token ki storage-side check hi purani write ko rok sakti hai. TTL lamba karne se pause ka risk khatam nahi hota.
:::

::: quiz
@q Kafka 4.0 aur KRaft ke baare mein kaunsa statement sahi hai?
@options
- Kafka ab partition data bhi Raft se replicate karta hai, ISR khatam
- KRaft mein cluster metadata controller quorum Raft-variant se manage hota hai, aur 4.0 se ZooKeeper mode hata diya gaya; partition data ISR se replicate hota hai
- Kafka ab Paxos use karta hai
- KRaft ka matlab hai Kafka ab ZooKeeper ke andar chalta hai
@answer 2
@explain KRaft metadata ke liye hai (topics, partitions, leaders). Partition data ki replication abhi bhi leader + in-sync replicas model se hoti hai.
:::

::: quiz
@q 4-node Raft cluster ke baare mein kya sahi hai?
@options
- 2 failures tolerate karta hai
- Sirf 1 failure tolerate karta hai (majority 3), 3-node cluster jitna, par cost aur write latency zyada
- 3 failures tolerate karta hai
- Even nodes pe Raft chal hi nahi sakta
@answer 2
@explain Majority of 4 = 3, toh sirf 1 node ja sakta hai. Isliye 3 ya 5 voters recommend hote hain; 2–2 partition mein to koi side majority nahi banati.
:::
