# Redis data structures & use cases

HLD interview mein "yahan Redis laga denge" bolna aasaan hai. Asli test uske baad aata hai: "Leaderboard mein rank O(log n) mein kaise milta hai? Lock expire ho gaya aur kaam abhi chal raha hai toh? `KEYS *` se production kyun ruk gaya? Cluster mein `MGET` pe `CROSSSLOT` error kyun aaya? AOF `everysec` pe crash hua toh kitna data gaya?" SDE-2 level pe interviewer chahta hai ki tum Redis ko ek **data structure server** ki tarah samjho, sirf cache ki tarah nahi. [hld-13](#/topic/hld-13) mein caching strategies aur eviction policies, [hld-20](#/topic/hld-20) mein rate limiting ki Lua scripts, aur [hld-23](#/topic/hld-23) mein HyperLogLog/Bloom ki theory ho chuki hai. Is chapter mein Redis khud: single-threaded execution model aur uske side effects, wire protocol (RESP), har data structure ke commands + internal encoding + complexity + interview use case, expiry ka andar ka mechanism, persistence (RDB/AOF) mein kitna data jaata hai, replication/Sentinel/Cluster (hash slots, `MOVED`/`ASK`), atomicity (`MULTI` vs Lua vs functions vs pipelining), patterns (distributed lock + fencing, idempotency keys, reliable queue, leaderboard), aur Java side (Lettuce vs Jedis, Spring Data Redis). Paanch runnable toys hain: RESP parser, skiplist leaderboard, rate limiters, hash slot calculator, aur lock + fencing token.

## Redis aaj: kya hai, kaunsa version, kaunsa fork

Redis ek **in-memory data structure server** hai: keys strings hain, values strings, lists, hashes, sets, sorted sets, streams, aur aur bhi types ho sakte hain. Har type ke apne server-side commands hain, isliye "counter badhao", "top 10 nikalo", "set mein hai kya" jaise kaam ek round trip mein, server pe atomically ho jaate hain. Data RAM mein rehta hai; disk pe persistence optional hai.

Licensing aur forks ki kahani interview mein ek line mein aani chahiye:

| Kab | Kya hua |
|---|---|
| 2024 (Redis 7.4) | License BSD-3 se badal ke dual RSALv2 / SSPLv1 (source-available, OSI open source nahi) |
| Mar 2024 | Linux Foundation ke under **Valkey** fork bana (Redis 7.2.4 se, BSD-3). AWS ElastiCache/MemoryDB aur Google Memorystore Valkey offer karte hain |
| May 2025 (Redis 8.0) | **AGPLv3** teesra option bana: Redis phir se OSI open source (tri-license RSALv2 / SSPLv1 / AGPLv3). Redis Stack ke modules core mein aa gaye: JSON, Time Series, probabilistic types (Bloom, Cuckoo, Count-min, Top-K, t-digest), Redis Query Engine (search + vector), aur naya **vector set** type |

Dec 2026 tak latest: **Redis 8.12** (Nov 2026) aur **Valkey 9.2** (Nov 2026). Is chapter mein "Redis" dono ke liye hai: core commands, protocol aur data structures same hain. Jahan koi command sirf Redis 8.x ya sirf Valkey mein hai, wahan bataya hai.

::: note
**What's new (2025–2026), ek nazar mein.** Redis 8.x: hash field expiry ke naye commands (`HGETEX`, `HSETEX`, `HGETDEL`), `SET ... IFEQ` aur `DELEX ... IFEQ` (compare-and-set / compare-and-delete, 8.4), atomic slot migration (`CLUSTER MIGRATION`, 8.4), stream idempotency (`XADD ... IDMP`, 8.6), `HOTKEYS` (8.6), LRM eviction policies (8.6), set-member expiry `SEXPIRE` (8.12). Valkey 9.x: hash field expiry, atomic slot migration, cluster mode mein numbered databases, forkless snapshots (opt-in). Interview mein core mechanisms poochhe jaate hain; ye sab "aur naye versions mein ye bhi hai" wali line ke liye hai.
:::

## Single-threaded execution model

### Event loop: ek thread, hazaaron connections

Redis ka core ek **event loop** hai (`ae` library): Linux pe `epoll`, macOS pe `kqueue`. Ek main thread saare client sockets ko watch karta hai. Jis socket pe data aaya, uska command parse hua, **execute hua**, reply buffer mein gaya, aur loop agle ready socket pe. Ek waqt mein sirf ek command execute hota hai. Isi se do badi properties aati hain:

1. **Har single command atomic hai.** `INCR` ke beech koi doosra command nahi ghusta. Locks ki zaroorat hi nahi; data structures lock-free simple C code hain.
2. **Ek slow command sabko rokta hai.** 2 second ka command chala toh us 2 second mein baaki saare clients ka har command queue mein wait karega.

```mermaid
flowchart LR
    C1["client 1"] --> EP["epoll_wait: kaunse sockets ready?"]
    C2["client 2"] --> EP
    C3["client N"] --> EP
    EP --> R["read + parse RESP"]
    R --> X["execute command on main thread, one at a time"]
    X --> W["write reply to client buffer"]
    W --> EP
    X -. "lazy free, AOF fsync, close" .-> BIO["background threads"]
    X -. "BGSAVE, AOF rewrite" .-> F["fork: child process"]
```

"Single-threaded" poora sach nahi, "**mostly** single-threaded" sahi shabd hai:

- **Background threads (bio)**: AOF ka `fsync`, files close karna, aur `UNLINK`/lazy free wali memory chhodna main thread se bahar hota hai.
- **I/O threads**: Redis 6 se `io-threads` config hai. Socket se padhna, RESP parse karna aur replies likhna extra threads pe ho sakta hai; Redis 8 mein iska implementation aur behtar hua. Par **command execution ab bhi ek hi thread pe** hai, isliye atomicity wali guarantee same hai.
- **Fork**: RDB snapshot aur AOF rewrite ke liye Redis `fork()` karta hai; child process disk pe likhta hai (persistence section).

### Redis itna fast kyun hai

- **Sab RAM mein**: disk seek nahi. Ek `GET` server ke andar microseconds se bhi kam leta hai; asli latency network round trip ki hai (same AZ mein ~0.2–1 ms).
- **Locks aur context switches nahi**: ek thread, koi contention nahi.
- **I/O multiplexing**: `epoll` se ek thread hazaaron idle connections sambhal leta hai.
- **Compact encodings**: chhote hashes/sets/zsets `listpack` jaise contiguous memory blocks mein rehte hain, CPU cache friendly.
- **Simple protocol (RESP)**: parse karna sasta (agla section).

Practical throughput: ek Redis process lakhon simple ops/sec tak jaata hai, pipelining ke saath aur zyada. Ek core pe bound hai, isliye CPU ke hisaab se scale karna ho toh **zyada processes/shards** (Cluster), zyada threads nahi.

### Slow commands: `KEYS`, big `DEL`, `SMEMBERS`

Kaunse commands khatarnak hain? Jinki complexity O(N) hai aur N bada hai:

| Command | Complexity | Kyun dangerous |
|---|---|---|
| `KEYS pattern` | O(N), N = poore DB ki keys | 5 crore keys pe seconds tak server frozen |
| `SMEMBERS`, `HGETALL`, `LRANGE 0 -1` | O(N) of that key | Big key pe sab kuch block, aur network pe MBs |
| `DEL bigkey` | O(N) elements free karna | 1 crore member ka set delete = main thread pe lamba free |
| `SINTER`/`SUNION` bade sets pe | O(N*M) worst | Analytics jaisa kaam online path pe |
| `FLUSHALL` (sync) | O(N) | `FLUSHALL ASYNC` use karo |
| Lua script jo loop chalaye | Script jitna | Script ke dauran poora server ruka (atomicity ki keemat) |

Fixes:

- **`SCAN` instead of `KEYS`**: cursor-based iteration. Har call thodi keys deta hai aur ek naya cursor; cursor `0` wapas aaye toh iteration poori. `MATCH` filter keys nikalne ke **baad** lagta hai, isliye kisi page mein khali result aa sakta hai; iteration tab bhi chalu rakho. `COUNT` sirf hint hai. Guarantees: jo key poore scan ke dauran present thi woh kam se kam ek baar milegi; **duplicates aa sakte hain** (app side dedupe karo); scan ke beech add/remove hui keys mil bhi sakti hain, nahi bhi. Same idea collections ke liye: `SSCAN`, `HSCAN`, `ZSCAN`.
- **`UNLINK` instead of `DEL`**: key turant keyspace se hat jaati hai (O(1) main thread pe), memory background thread chhodta hai. `lazyfree-lazy-user-del yes` se plain `DEL` bhi aise hi behave karta hai.
- **`SLOWLOG GET`**: server ke andar execution time ke hisaab se slow commands ka log (network time shamil nahi). `LATENCY DOCTOR` aur `redis-cli --bigkeys` / `--memkeys` big keys dhoondhne ke liye.

```text
127.0.0.1:6379> SCAN 0 MATCH session:* COUNT 100
1) "1792"
2) 1) "session:9f2c"
   2) "session:01ab"
127.0.0.1:6379> SCAN 1792 MATCH session:* COUNT 100
1) "0"
2) 1) "session:77de"
127.0.0.1:6379> UNLINK leaderboard:2025
(integer) 1
127.0.0.1:6379> SLOWLOG GET 1
1) 1) (integer) 14
   2) (integer) 1797148812
   3) (integer) 2310457
   4) 1) "KEYS"
      2) "*"
   5) "10.0.3.17:51544"
   6) ""
```

`SLOWLOG` entry mein: id, Unix time, **microseconds** mein duration (yahan ~2.3 second ka `KEYS *`), command, client address, client name.

::: interview
**"Redis single-threaded hai, phir bhi itna fast kaise? Aur multi-core machine pe kaise scale karoge?"** Model answer: "Command execution ek thread pe hai, isliye har command atomic hai aur locks/context switches ka kharcha nahi. Data RAM mein hai, `epoll` se ek thread hazaaron connections handle karta hai, aur chhote objects compact encodings mein hain. Bottleneck aam taur pe network ya ek CPU core hota hai. Redis 6+ ke I/O threads socket read/write parallel karte hain, par commands ek hi thread pe chalte hain. Cores use karne ke liye sharding: Redis Cluster mein multiple masters, har ek ek core. Iska ulta side: O(N) command (`KEYS`, big key ka `DEL`/`HGETALL`, lambi Lua script) sabko block karta hai, isliye `SCAN`, `UNLINK` aur `SLOWLOG` monitoring."
:::

## RESP: Redis ka wire protocol

Client aur server **RESP** (REdis Serialization Protocol) bolte hain, TCP port 6379 pe. Text-based hai par binary-safe: har bulk string pe uski **byte length** pehle aati hai, toh value mein `\r\n` ya koi bhi bytes ho sakte hain. Request hamesha **bulk strings ka array** hota hai. Reply ka pehla byte type batata hai:

| Pehla byte | Type | Example | Version |
|---|---|---|---|
| `+` | Simple string | `+OK\r\n` | RESP2 |
| `-` | Error | `-ERR syntax error\r\n` | RESP2 |
| `:` | Integer | `:42\r\n` | RESP2 |
| `$` | Bulk string | `$5\r\nalice\r\n`, null = `$-1\r\n` | RESP2 |
| `*` | Array | `*2\r\n...` | RESP2 |
| `_` | Null | `_\r\n` | RESP3 |
| `,` | Double | `,3.25\r\n` | RESP3 |
| `#` | Boolean | `#t\r\n` | RESP3 |
| `%` | Map | `%2\r\n...` | RESP3 |
| `>` | Push (out-of-band) | pub/sub messages, client-side caching invalidations | RESP3 |

RESP3 Redis 6 se hai; connection `HELLO 3` bhej ke upgrade hota hai. Zyada tar clients default RESP2 pe hi rehte hain; RESP3 ka bada fayda typed replies (map, double) aur **push messages** hain, jinke bina client-side caching ke invalidation messages ek normal connection pe nahi aa sakte. Ek toy encoder + parser:

```java run
import java.nio.charset.StandardCharsets;
import java.util.*;

public class Main {
    // Client -> server: every command is a RESP array of bulk strings
    static String encode(String... args) {
        StringBuilder sb = new StringBuilder("*").append(args.length).append("\r\n");
        for (String a : args) {
            int len = a.getBytes(StandardCharsets.UTF_8).length;   // length is in BYTES, not chars
            sb.append('$').append(len).append("\r\n").append(a).append("\r\n");
        }
        return sb.toString();
    }

    // A tiny RESP2 + RESP3 reply parser over one buffer (enough for this demo)
    static final class Parser {
        private final String buf;
        private int pos;
        Parser(String buf) { this.buf = buf; }

        boolean hasMore() { return pos < buf.length(); }

        private String line() {
            int end = buf.indexOf("\r\n", pos);
            String s = buf.substring(pos, end);
            pos = end + 2;
            return s;
        }

        Object next() {
            char type = buf.charAt(pos++);
            switch (type) {
                case '+': return line();                                   // simple string
                case '-': return "(error) " + line();                      // error
                case ':': return Long.parseLong(line());                   // integer
                case ',': return Double.parseDouble(line());               // RESP3 double
                case '#': return line().equals("t");                       // RESP3 boolean
                case '_': line(); return null;                             // RESP3 null
                case '$': {                                                // bulk string
                    int len = Integer.parseInt(line());
                    if (len == -1) return null;                            // RESP2 null bulk
                    String s = buf.substring(pos, pos + len);
                    pos += len + 2;                                        // skip payload + CRLF
                    return s;
                }
                case '*': {                                                // array
                    int n = Integer.parseInt(line());
                    if (n == -1) return null;                              // RESP2 null array
                    List<Object> items = new ArrayList<>();
                    for (int i = 0; i < n; i++) items.add(next());
                    return items;
                }
                case '%': {                                                // RESP3 map
                    int n = Integer.parseInt(line());
                    Map<Object, Object> m = new LinkedHashMap<>();
                    for (int i = 0; i < n; i++) m.put(next(), next());
                    return m;
                }
                default: throw new IllegalStateException("unknown type byte " + type);
            }
        }
    }

    static String visible(String s) { return s.replace("\r\n", "\\r\\n"); }

    public static void main(String[] args) {
        System.out.println("== requests (client -> server)");
        System.out.println(visible(encode("SET", "user:1", "alice")));
        System.out.println(visible(encode("INCR", "page:views")));
        System.out.println(visible(encode("SET", "city", "Pune ₹")) + "  <- '₹' is 3 bytes in UTF-8");

        System.out.println("== replies (server -> client)");
        String[] replies = {
                "+OK\r\n",
                ":42\r\n",
                "$5\r\nalice\r\n",
                "$-1\r\n",
                "_\r\n",
                "-ERR syntax error\r\n",
                "*3\r\n$1\r\na\r\n:7\r\n$-1\r\n",
                "%2\r\n+server\r\n$5\r\nredis\r\n+proto\r\n:3\r\n",
                ",3.25\r\n",
                "#t\r\n"
        };
        for (String r : replies) {
            System.out.printf("%-48s -> %s%n", visible(r), new Parser(r).next());
        }

        // Pipelining: three replies arrive back to back in ONE read; the parser just keeps going
        System.out.println("== pipelined buffer: 3 replies in one TCP read");
        Parser p = new Parser("+OK\r\n:1\r\n$5\r\nalice\r\n");
        int i = 1;
        while (p.hasMore()) System.out.println("reply " + i++ + " = " + p.next());
    }
}
```

```output
== requests (client -> server)
*3\r\n$3\r\nSET\r\n$6\r\nuser:1\r\n$5\r\nalice\r\n
*2\r\n$4\r\nINCR\r\n$10\r\npage:views\r\n
*3\r\n$3\r\nSET\r\n$4\r\ncity\r\n$8\r\nPune ₹\r\n  <- '₹' is 3 bytes in UTF-8
== replies (server -> client)
+OK\r\n                                          -> OK
:42\r\n                                          -> 42
$5\r\nalice\r\n                                  -> alice
$-1\r\n                                          -> null
_\r\n                                            -> null
-ERR syntax error\r\n                            -> (error) ERR syntax error
*3\r\n$1\r\na\r\n:7\r\n$-1\r\n                   -> [a, 7, null]
%2\r\n+server\r\n$5\r\nredis\r\n+proto\r\n:3\r\n -> {server=redis, proto=3}
,3.25\r\n                                        -> 3.25
#t\r\n                                           -> true
== pipelined buffer: 3 replies in one TCP read
reply 1 = OK
reply 2 = 1
reply 3 = alice
```

Is toy se teen cheezein dikhti hain:

- **Length bytes mein hai, characters mein nahi**: `"Pune ₹"` 6 characters hai par `$8`. Toy ka parser `String` pe chalta hai (demo ke liye ASCII replies); asli client bytes pe parse karta hai.
- **RESP2 vs RESP3 null**: RESP2 mein null bulk `$-1`, RESP3 mein `_`. Typed map (`%`) RESP3 mein; RESP2 mein `HGETALL` flat array deta hai aur client use map banata hai.
- **Pipelining protocol level pe free hai**: client 3 commands bina reply ka wait kiye bhej de, server 3 replies ek ke baad ek likh deta hai, aur parser bas padhta jaata hai. Har reply apni length khud batata hai, isliye framing ke liye kuch extra nahi chahiye. 10,000 commands = 10,000 round trips ki jagah kuch hi round trips.

`redis-cli` se khud dekh sakte ho ki wire pe kya jaata hai:

```bash
printf '*3\r\n$3\r\nSET\r\n$6\r\nuser:1\r\n$5\r\nalice\r\n' | nc -q 1 127.0.0.1 6379
redis-cli --pipe < commands.resp
redis-cli -3 HGETALL user:1
```

## Data structures: commands, encoding, complexity, use case

Interview mein har type ke liye chaar cheezein bolni chahiye: **kaunse commands, andar kaise stored (encoding), complexity, aur kis problem ke liye**. `OBJECT ENCODING key` se encoding dekh sakte ho. Ek pattern har jagah hai: **chhota object compact encoding mein (listpack/intset: ek contiguous memory block, O(n) scan par n chhota), bada hone pe real data structure mein convert** (hashtable/skiplist/quicklist). Thresholds config se aate hain:

| Config (Redis 7+) | Default | Matlab |
|---|---|---|
| `hash-max-listpack-entries` / `-value` | 128 / 64 bytes | Is se bada hash → hashtable |
| `set-max-intset-entries` | 512 | Sirf integers wala chhota set → intset |
| `set-max-listpack-entries` / `-value` | 128 / 64 bytes | Chhota non-integer set → listpack (7.2+) |
| `zset-max-listpack-entries` / `-value` | 128 / 64 bytes | Is se bada zset → skiplist + hashtable |
| `list-max-listpack-size` | -2 (8 KB per node) | Quicklist ka har node kitna bada |

Conversion one-way hai: bada hone ke baad element hatane se wapas compact encoding nahi banti (key ko dobara likhna padta hai). Purane articles `ziplist` bolte hain; Redis 7 mein uski jagah **listpack** aa gaya.

### Strings: counters, flags, locks, bitmaps

String sabse basic type hai: binary-safe value, max **512 MB** (practically KBs mein rakho). Encodings: `int` (number ho toh 8 byte integer), `embstr` (≤ 44 bytes, object header ke saath ek hi allocation), `raw`.

| Command | Complexity | Use |
|---|---|---|
| `SET k v [NX\|XX] [EX s\|PX ms\|KEEPTTL] [GET]` | O(1) | Cache entry, lock, idempotency marker |
| `GET`, `MGET k1 k2 ...` | O(1), O(N) | Read; `MGET` = ek round trip mein bahut keys |
| `INCR`, `INCRBY`, `DECR`, `INCRBYFLOAT` | O(1) | Atomic counters: page views, rate limit, ID generation |
| `SETBIT`, `GETBIT`, `BITCOUNT`, `BITOP` | O(1), O(N) | Bitmaps: daily active users, feature flags per user id |
| `APPEND`, `GETRANGE`, `STRLEN` | O(1)/O(N) | Kam use hote hain |

```text
127.0.0.1:6379> SET views:article:42 0
OK
127.0.0.1:6379> INCR views:article:42
(integer) 1
127.0.0.1:6379> INCRBY views:article:42 10
(integer) 11
127.0.0.1:6379> OBJECT ENCODING views:article:42
"int"
127.0.0.1:6379> SET lock:order:7 9f1c2e NX PX 30000
OK
127.0.0.1:6379> SET lock:order:7 77aa01 NX PX 30000
(nil)
127.0.0.1:6379> SETBIT dau:2026-12-13 1000 1
(integer) 0
127.0.0.1:6379> SETBIT dau:2026-12-13 4096 1
(integer) 0
127.0.0.1:6379> BITCOUNT dau:2026-12-13
(integer) 2
```

- **Counters**: `INCR` atomic hai, isliye do app servers ek saath badhayein toh bhi count sahi. "Pehle `GET`, phir app mein +1, phir `SET`" race hai (lost update).
- **`SET NX PX`** = "agar key nahi hai toh set karo, TTL ke saath" ek hi atomic command mein. Lock aur idempotency ka base yahi hai (patterns section). Purane `SETNX` + `EXPIRE` do commands the, beech mein crash = TTL-less key.
- **Bitmaps**: user id = bit offset. 1 crore users ka DAU = 1.25 MB ka ek bitmap. `BITOP AND dau:mon dau:tue` = dono din active users. Bit offset sparse ho (user id 10^9) toh bitmap bada ban jaata hai; tab set ya HyperLogLog. Redis 8.12 mein Roaring compressed bitmaps (opt-in) aaye hain jo sparse bitmaps ki memory kam karte hain.
- **Redis 8.4+**: `SET key new IFEQ old` (compare-and-set) aur `DELEX key IFEQ value` (compare-and-delete). Ye wahi kaam hai jo pehle chhoti Lua script karti thi.

### Lists: queues aur "latest N"

List = insertion order wali strings ki sequence. Encoding: chhoti list ek **listpack**, badi list **quicklist** (listpacks ki doubly linked list), isliye dono ends pe O(1).

| Command | Complexity | Use |
|---|---|---|
| `LPUSH`/`RPUSH`, `LPOP`/`RPOP` | O(1) per element | Queue / stack |
| `BLPOP`/`BRPOP key timeout` | O(1) | Blocking consumer: element aane tak connection pe wait |
| `LMOVE src dst LEFT RIGHT`, `BLMOVE` | O(1) | Reliable queue: atomically "processing" list mein move |
| `LRANGE key 0 9` | O(S+N) | Latest 10 items |
| `LTRIM key 0 99` | O(N removed) | Capped list: sirf latest 100 rakho |
| `LINDEX`, `LINSERT`, `LREM` | O(N) | Beech ka access: list array nahi hai |

**Reliable queue pattern**: `BRPOP` se message nikala aur worker crash ho gaya toh message gaya. Fix: `BLMOVE jobs jobs:processing:w1 RIGHT LEFT 5` se message atomically ek processing list mein jaata hai; kaam khatam hone pe `LREM jobs:processing:w1 1 <msg>`. Ek reaper processing lists mein bahut der se pade messages wapas `jobs` mein daalta hai. Ye at-least-once hai, toh consumer idempotent ho. Agar ye sab khud likhna pad raha hai toh **Streams** behtar hain (consumer groups, pending list, claim: sab built-in).

**Activity feed**: `LPUSH feed:user:7 <postId>` + `LTRIM feed:user:7 0 499` = har user ki latest 500 posts, memory bounded.

### Hashes: objects aur field-level TTL

Hash = ek key ke andar field → value map. Object store karne ka natural tareeka: `user:42` → `{name, email, plan}`. Chhota hash listpack mein (bahut memory efficient), bada hone pe hashtable.

| Command | Complexity | Use |
|---|---|---|
| `HSET k f v [f v ...]`, `HGET`, `HMGET` | O(1) per field | Object ke fields |
| `HINCRBY k f n` | O(1) | Per-field counters (cart quantities, per-day stats) |
| `HGETALL`, `HKEYS`, `HVALS` | O(N) | Poora object; bade hash pe avoid |
| `HDEL`, `HEXISTS`, `HLEN` | O(1) | |
| `HEXPIRE k s FIELDS n f ...`, `HTTL`, `HPERSIST` | O(N fields) | Field-level TTL (7.4+) |
| `HGETEX`, `HSETEX`, `HGETDEL` | O(N fields) | Get/set + TTL ek command mein (8.0+) |

**Hash vs JSON string**: user object ko JSON string mein `SET` karo ya hash mein? Hash: ek field update/read bina poora object laaye, `HINCRBY`, aur chhote objects listpack mein compact. JSON string: nested data, ek shot mein poora read, client side serialization simple. Nested aur partial update dono chahiye toh Redis 8 ka built-in JSON type (`JSON.SET user:42 $.address.city '"Pune"'`).

**Field TTL** (7.4+) ka classic use: ek session hash mein kuch fields (jaise OTP) ki chhoti expiry, baaki session lambi. Pehle iske liye alag keys banani padti thi.

```text
127.0.0.1:6379> HSET session:ab12 user_id 42 plan pro otp 913377
(integer) 3
127.0.0.1:6379> HEXPIRE session:ab12 120 FIELDS 1 otp
1) (integer) 1
127.0.0.1:6379> HTTL session:ab12 FIELDS 2 otp plan
1) (integer) 120
2) (integer) -1
127.0.0.1:6379> OBJECT ENCODING session:ab12
"listpack"
```

`HTTL` ka `-1` = field hai par TTL nahi, `-2` = field hi nahi.

### Sets: uniqueness aur set algebra

Set = unique strings, order nahi. Encodings: sirf integers aur chhota → **intset** (sorted integer array, binary search), chhota → listpack, bada → hashtable.

| Command | Complexity | Use |
|---|---|---|
| `SADD`, `SREM`, `SISMEMBER`, `SMISMEMBER` | O(1) per element | Tags, "already seen", online users |
| `SCARD` | O(1) | Count |
| `SINTER`, `SUNION`, `SDIFF` (+ `STORE`) | O(N*M) / O(N) | Mutual friends, common interests |
| `SRANDMEMBER`, `SPOP` | O(1) (count ke saath O(N)) | Random winner, lottery |
| `SMEMBERS` | O(N) | Poora set; bade set pe `SSCAN` |

Use cases: "is user ne ye post like kiya?" (`SISMEMBER likes:post:9 user:42`), mutual friends (`SINTER friends:a friends:b`), unique visitors exact chahiye aur count chhota hai. Count crore mein hai aur ~1% error chalta hai toh set ki jagah **HyperLogLog** (12 KB fixed). Redis 8.12 mein individual set members pe expiry (`SEXPIRE`) bhi aayi hai.

### Sorted sets: leaderboard, priority, time-indexed data

Sorted set (zset) = unique members, har member ka ek `double` score, score ke order mein sorted (tie pe member ke lexicographic order se). Redis ka sabse zyada interview wala type, kyunki leaderboard, rate limiter, delayed jobs, aur "last N minutes ke events" sab isi se bante hain.

| Command | Complexity | Use |
|---|---|---|
| `ZADD k score member` (`NX`/`XX`/`GT`/`LT`) | O(log N) | Insert / score update |
| `ZINCRBY k delta member` | O(log N) | Score badhao (game points) |
| `ZSCORE k member` | O(1) | Member ka score |
| `ZRANK` / `ZREVRANK` | O(log N) | Member ki position |
| `ZRANGE k 0 9 REV WITHSCORES` | O(log N + M) | Top 10 |
| `ZRANGE k min max BYSCORE LIMIT 0 50` | O(log N + M) | Score range: "is time window ke events" |
| `ZREMRANGEBYSCORE`, `ZREM` | O(log N + M) | Purane entries saaf karo |
| `ZPOPMIN`, `BZPOPMIN` | O(log N) | Priority queue / delayed jobs |
| `ZUNIONSTORE`, `ZINTERSTORE` | O(N log N) | Weekly board = daily boards ka sum |

Redis 6.2 se `ZRANGE` hi `REV`, `BYSCORE`, `BYLEX`, `LIMIT` le leta hai; `ZREVRANGE`, `ZRANGEBYSCORE` purane naam hain (abhi bhi chalte hain, par docs inhe deprecated maanti hain).

**Andar kya hai?** Chhota zset listpack mein. Bada hone pe **do structures ek saath**: ek **hashtable** (member → score, isliye `ZSCORE` O(1)) aur ek **skiplist** (score order, isliye range aur rank O(log N)). Skiplist = sorted linked list jiske upar "express lanes" ke levels hain; har node ka level random (Redis mein promotion probability 1/4, max 32 levels). Rank O(log N) kaise? Har forward pointer ke saath ek **span** store hota hai: ye pointer kitne nodes jump karta hai. Top level se neeche aate hue spans jodte jao, rank mil jaata hai. Ye toy wahi karta hai:

```java run
import java.util.*;

public class Main {
    // A Redis-style sorted set: skiplist (ordered by score, then member) + hash map (member -> score).
    // Each forward link stores a "span" (how many nodes it jumps), which is what makes ZRANK O(log n).
    static final class SortedSet {
        static final int MAX_LEVEL = 32;
        static final double P = 0.25;                       // same promotion probability Redis uses

        static final class Node {
            final String member;
            final double score;
            final Node[] next;
            final int[] span;
            Node(String member, double score, int level) {
                this.member = member;
                this.score = score;
                this.next = new Node[level];
                this.span = new int[level];
            }
        }

        private final Node head = new Node(null, 0, MAX_LEVEL);
        private final Map<String, Double> dict = new HashMap<>();   // ZSCORE in O(1)
        private final Random random = new Random(42);               // fixed seed: deterministic levels
        private int level = 1;
        private int length = 0;

        private int randomLevel() {
            int lvl = 1;
            while (lvl < MAX_LEVEL && random.nextDouble() < P) lvl++;
            return lvl;
        }

        // (score, member) ordering: lower score first; equal scores ordered by member, like Redis
        private static boolean before(Node n, double score, String member) {
            return n.score < score || (n.score == score && n.member.compareTo(member) < 0);
        }

        /** ZADD: returns 1 if a new member was added, 0 if an existing score was updated. */
        int zadd(String member, double score) {
            Double old = dict.get(member);
            if (old != null) {
                if (old == score) return 0;
                delete(member, old);                                  // update = delete + re-insert
            }
            insert(member, score);
            dict.put(member, score);
            return old == null ? 1 : 0;
        }

        double zincrby(String member, double delta) {
            double s = dict.getOrDefault(member, 0.0) + delta;
            zadd(member, s);
            return s;
        }

        Double zscore(String member) { return dict.get(member); }

        private void insert(String member, double score) {
            Node[] update = new Node[MAX_LEVEL];
            int[] rank = new int[MAX_LEVEL];
            Node x = head;
            for (int i = level - 1; i >= 0; i--) {
                rank[i] = (i == level - 1) ? 0 : rank[i + 1];
                while (x.next[i] != null && before(x.next[i], score, member)) {
                    rank[i] += x.span[i];
                    x = x.next[i];
                }
                update[i] = x;
            }
            int lvl = randomLevel();
            if (lvl > level) {
                for (int i = level; i < lvl; i++) {
                    rank[i] = 0;
                    update[i] = head;
                    update[i].span[i] = length;
                }
                level = lvl;
            }
            Node n = new Node(member, score, lvl);
            for (int i = 0; i < lvl; i++) {
                n.next[i] = update[i].next[i];
                update[i].next[i] = n;
                n.span[i] = update[i].span[i] - (rank[0] - rank[i]);
                update[i].span[i] = (rank[0] - rank[i]) + 1;
            }
            for (int i = lvl; i < level; i++) update[i].span[i]++;
            length++;
        }

        private void delete(String member, double score) {
            Node[] update = new Node[MAX_LEVEL];
            Node x = head;
            for (int i = level - 1; i >= 0; i--) {
                while (x.next[i] != null && before(x.next[i], score, member)) x = x.next[i];
                update[i] = x;
            }
            x = x.next[0];                                            // the node to remove
            for (int i = 0; i < level; i++) {
                if (update[i].next[i] == x) {
                    update[i].span[i] += x.span[i] - 1;
                    update[i].next[i] = x.next[i];
                } else {
                    update[i].span[i]--;
                }
            }
            while (level > 1 && head.next[level - 1] == null) level--;
            length--;
        }

        /** ZRANK: 0-based position in ascending order, walking spans from the top level down. */
        int lastHops;                                                 // nodes visited by the last ZRANK

        Integer zrank(String member) {
            Double score = dict.get(member);
            if (score == null) return null;
            int rank = 0;
            lastHops = 0;
            Node x = head;
            for (int i = level - 1; i >= 0; i--) {
                while (x.next[i] != null && (before(x.next[i], score, member) || x.next[i].member.equals(member))) {
                    rank += x.span[i];
                    x = x.next[i];
                    lastHops++;
                }
                if (member.equals(x.member)) return rank - 1;
            }
            return null;
        }

        Integer zrevrank(String member) {
            Integer r = zrank(member);
            return r == null ? null : length - 1 - r;
        }

        /** ZRANGE key start stop REV WITHSCORES (ranks are inclusive, highest score first). */
        List<String> zrevrangeWithScores(int start, int stop) {
            List<String> all = new ArrayList<>();
            for (Node x = head.next[0]; x != null; x = x.next[0]) all.add(x.member + "=" + (long) x.score);
            Collections.reverse(all);
            return all.subList(start, Math.min(stop, length - 1) + 1);
        }

        int size() { return length; }
        int levels() { return level; }
    }

    public static void main(String[] args) {
        SortedSet board = new SortedSet();
        String[] players = {"alice", "bob", "carol", "dave", "erin", "frank", "grace", "heidi"};
        int[] scores = {1200, 950, 1500, 1100, 950, 700, 1350, 1250};
        int added = 0;
        for (int i = 0; i < players.length; i++) added += board.zadd(players[i], scores[i]);
        System.out.println("ZADD x8 -> added " + added + ", ZCARD = " + board.size());
        System.out.println("top 3 (ZRANGE lb 0 2 REV WITHSCORES): " + board.zrevrangeWithScores(0, 2));
        System.out.println("ZREVRANK alice = " + board.zrevrank("alice") + "  (0-based, so rank #" + (board.zrevrank("alice") + 1) + ")");
        System.out.println("ZRANK bob = " + board.zrank("bob") + ", ZRANK erin = " + board.zrank("erin")
                + "  (tie on 950: ordered by member name)");

        System.out.println("ZINCRBY lb 400 dave -> " + (long) board.zincrby("dave", 400));
        System.out.println("ZADD lb 1000 frank -> " + board.zadd("frank", 1000) + " (0 = existing member updated)");
        System.out.println("top 3 now: " + board.zrevrangeWithScores(0, 2));
        System.out.println("ZREVRANK dave = " + board.zrevrank("dave") + ", ZSCORE frank = " + board.zscore("frank").longValue());
        System.out.println("full board: " + board.zrevrangeWithScores(0, 99));

        // Bigger board: 100,000 members. Check every span-based rank against a plain sorted list.
        SortedSet big = new SortedSet();
        List<String> names = new ArrayList<>();
        for (int i = 0; i < 100_000; i++) {
            String name = "p" + i;
            names.add(name);
            big.zadd(name, (i * 7919L) % 100_003);                   // scattered, distinct scores
        }
        names.sort(Comparator.comparingDouble((String n) -> big.zscore(n)).thenComparing(n -> n));
        boolean ok = true;
        long totalHops = 0;
        for (int i = 0; i < names.size(); i++) {
            ok &= big.zrank(names.get(i)) == i;
            totalHops += big.lastHops;
        }
        System.out.println("100000 members: ranks correct = " + ok + ", levels = " + big.levels()
                + ", avg nodes visited per ZRANK = " + totalHops / names.size());
    }
}
```

```output
ZADD x8 -> added 8, ZCARD = 8
top 3 (ZRANGE lb 0 2 REV WITHSCORES): [carol=1500, grace=1350, heidi=1250]
ZREVRANK alice = 3  (0-based, so rank #4)
ZRANK bob = 1, ZRANK erin = 2  (tie on 950: ordered by member name)
ZINCRBY lb 400 dave -> 1500
ZADD lb 1000 frank -> 0 (0 = existing member updated)
top 3 now: [dave=1500, carol=1500, grace=1350]
ZREVRANK dave = 0, ZSCORE frank = 1000
full board: [dave=1500, carol=1500, grace=1350, heidi=1250, alice=1200, frank=1000, erin=950, bob=950]
100000 members: ranks correct = true, levels = 11, avg nodes visited per ZRANK = 20
```

Output check karo:

- Ascending order: frank 700, bob 950, erin 950, dave 1100, alice 1200, heidi 1250, grace 1350, carol 1500. Isliye `ZRANK bob = 1`, `erin = 2` (tie pe "bob" < "erin"), aur descending mein alice chautha (index 3).
- `ZINCRBY dave 400` ke baad dave = carol = 1500. Ascending mein tie pe "carol" < "dave", toh `REV` mein dave pehle. Redis bhi bilkul aise hi karta hai.
- 1 lakh members pe har `ZRANK` average ~20 nodes visit karta hai (linear list mein average 50,000 hota). Levels 11, kyunki p = 1/4 pe expected levels ~log4(100000) ≈ 8.3, aur random tail thoda upar le jaata hai.

**Skiplist kyun, balanced tree kyun nahi?** antirez ka jawab: implement aur debug karna simple, range scans natural (level 0 pe linked list walk), span jodna aasaan, aur memory tree jitni hi. Ye interview mein accha follow-up hai.

**Tie-breaking ka trap**: leaderboard mein do players ka same score ho toh Redis member name se order karta hai, jo business ke liye galat ho sakta hai ("jo pehle pahuncha woh upar"). Fix: composite score, jaise `score * 10^7 + (MAX_TS - reachedAtSeconds)`. Par score `double` hai: sirf **2^53 tak integers exact** hote hain. Composite itna bada mat banao ki precision chali jaaye. Leaderboard ka poora system design [hld-d16](#/topic/hld-d16) mein.

### Streams: append-only log with consumer groups

Stream = append-only log of entries, har entry ek chhota field-value map, ID `<millisecondsTime>-<sequence>`. Andar radix tree of listpacks. Ye Kafka jaisa hai par ek key ke andar, RAM mein:

| Command | Kya karta hai |
|---|---|
| `XADD orders * item 42 qty 2` | Entry append, `*` = server ID generate kare. `MAXLEN ~ 100000` se trim |
| `XRANGE`, `XREVRANGE` | ID range read (history) |
| `XREAD BLOCK 5000 STREAMS orders $` | Naye entries ka blocking read (sab readers ko sab entries) |
| `XGROUP CREATE orders billing $ MKSTREAM` | Consumer group |
| `XREADGROUP GROUP billing c1 COUNT 10 STREAMS orders >` | Group ke naye entries, consumers mein baante hue |
| `XACK orders billing <id>` | Processing complete |
| `XPENDING orders billing` | **PEL** (Pending Entries List): deliver hue par ack nahi hue |
| `XCLAIM` / `XAUTOCLAIM ... min-idle-time` | Dead consumer ke pending entries kisi aur ko do |

```text
127.0.0.1:6379> XGROUP CREATE orders billing $ MKSTREAM
OK
127.0.0.1:6379> XADD orders * order_id 501 amount 1299
"1797148800000-0"
127.0.0.1:6379> XADD orders * order_id 502 amount 450
"1797148800003-0"
127.0.0.1:6379> XREADGROUP GROUP billing c1 COUNT 1 STREAMS orders >
1) 1) "orders"
   2) 1) 1) "1797148800000-0"
         2) 1) "order_id"
            2) "501"
            3) "amount"
            4) "1299"
127.0.0.1:6379> XREADGROUP GROUP billing c2 COUNT 1 STREAMS orders >
1) 1) "orders"
   2) 1) 1) "1797148800003-0"
         2) 1) "order_id"
            2) "502"
            3) "amount"
            4) "450"
127.0.0.1:6379> XACK orders billing 1797148800003-0
(integer) 1
127.0.0.1:6379> XPENDING orders billing
1) (integer) 1
2) "1797148800000-0"
3) "1797148800000-0"
4) 1) 1) "c1"
      2) "1"
127.0.0.1:6379> XAUTOCLAIM orders billing c2 60000 0-0 COUNT 10
1) "0-0"
2) (empty array)
3) (empty array)
```

Kya hua: group ne do entries do consumers (c1, c2) mein baanti. c2 ne ack kiya, c1 ne nahi, toh 501 PEL mein pada hai. `XAUTOCLAIM` ne kuch nahi uthaya kyunki 501 ko abhi 60 s idle nahi hue. c1 mar gaya ho toh 60 s baad `XAUTOCLAIM` 501 ko c2 ko de dega (at-least-once). `XPENDING` extended form (`XPENDING orders billing - + 10`) har entry ka **delivery count** bhi deta hai: woh 3–5 se upar jaaye toh poison message, use dead-letter stream mein daalo.

**Streams vs Kafka** (Kafka [misc-01](#/topic/misc-01) mein): stream ek key hai, toh ek shard/ek node pe; partitioning khud karni padti hai (multiple stream keys). RAM mein, toh retention chhoti (`MAXLEN`/`MINID` se trim). Ordering per stream; group mein consumers entries ek-ek karke lete hain (Kafka ki tarah partition-per-consumer nahi). Chhote se medium event pipelines, job queues aur "Kafka laane layak scale nahi hai" ke liye accha. Redis 8.x ne streams mein kaafi joda: `XADD ... IDMP` se idempotent append (8.6), `XREADGROUP ... CLAIM` (8.4), `XACKDEL`/`XDELEX` (8.2), `XNACK` (8.8).

### Pub/sub: fire and forget

`SUBSCRIBE channel` / `PUBLISH channel msg`. Message us waqt connected subscribers ko push hota hai, **store nahi hota**. Subscriber down tha, ya slow tha aur uska output buffer limit cross hua (Redis connection kaat deta hai) toh message gaya. `PUBLISH` ka reply batata hai kitne subscribers ko mila. Cluster mein classic pub/sub har message saare nodes pe broadcast karta hai; Redis 7 ka **sharded pub/sub** (`SSUBSCRIBE`/`SPUBLISH`) channel ko slot ke hisaab se ek shard pe rakhta hai.

| | Pub/sub | Streams | List (`BLMOVE`) |
|---|---|---|---|
| Message store hota hai | ✗ | ✓ (trim tak) | ✓ (pop tak) |
| Subscriber offline → baad mein mile | ✗ | ✓ | ✓ |
| Har subscriber ko har message | ✓ | ✓ (alag groups) | ✗ (ek consumer) |
| Consumer groups, ack, redelivery | ✗ | ✓ | Khud banao |
| Use | Cache invalidation broadcast, live notifications jahan loss chalta hai | Event log, job queue, at-least-once | Simple work queue |

### HyperLogLog, geo, aur naye types

- **HyperLogLog**: `PFADD visitors:2026-12-13 user42`, `PFCOUNT`, `PFMERGE`. Har key max **12 KB**, standard error **0.81%**, chahe crore unique items hon. Algorithm aur merge ki theory [hld-23](#/topic/hld-23) mein. Bloom/Cuckoo filters bhi Redis 8 core mein hain (`BF.ADD`, `BF.EXISTS`).
- **Geo**: `GEOADD`, `GEOSEARCH`, `GEODIST`. Andar ye ek **sorted set** hai jiska score 52-bit geohash hai (isliye `ZRANGE`/`ZREM` bhi chalte hain). Geohash aur quadtree [hld-24](#/topic/hld-24) mein.
- **Naye types (Redis 8)**: JSON (`JSON.SET`/`JSON.GET` with JSONPath), Time Series, vector sets (`VADD`/`VSIM`, similarity search), aur Query Engine (`FT.CREATE`/`FT.SEARCH`, secondary indexes, vector search). Redis 8.8 ne ek Array type bhi joda hai. Interview mein bas itna bolo ki ye ab core mein hain aur RAG/semantic cache ([hld-d30](#/topic/hld-d30)) jaise use cases ke liye Redis vector store ban sakta hai.

```text
127.0.0.1:6379> GEOADD stores 73.8567 18.5204 store:1 73.8077 18.5590 store:2 73.9300 18.5600 store:3 73.7898 18.6298 store:4
(integer) 4
127.0.0.1:6379> GEOSEARCH stores FROMLONLAT 73.85 18.53 BYRADIUS 6 km ASC
1) "store:1"
2) "store:2"
127.0.0.1:6379> TYPE stores
zset
```

(Order: lon pehle, lat baad mein. Ye ulta likhna common bug hai.)

### Ek table mein sab

| Type | Encoding (chhota → bada) | Key ops | Interview use case |
|---|---|---|---|
| String | int / embstr / raw | `GET`/`SET` O(1), `INCR` O(1) | Cache, counter, lock, idempotency key, bitmap DAU |
| List | listpack → quicklist | push/pop O(1), index O(N) | Queue, capped feed |
| Hash | listpack → hashtable | field ops O(1) | Object, session, per-field counters |
| Set | intset / listpack → hashtable | add/ismember O(1) | Tags, likes, mutual friends |
| Sorted set | listpack → skiplist + hashtable | add/rank O(log N), score O(1) | Leaderboard, sliding-window limiter, delayed jobs |
| Stream | radix tree of listpacks | add O(1) | Event log, job queue with acks |
| HyperLogLog | sparse → dense (12 KB) | add/count O(1) | Unique counts approx |
| Geo | sorted set | search O(N+log M) | Nearby stores/drivers |

## Expiry: TTL andar se kaise kaam karta hai

TTL har key pe hota hai (aur 7.4+ se hash fields pe). Commands aur unke gotchas:

```text
127.0.0.1:6379> SET otp:42 913377 EX 300
OK
127.0.0.1:6379> TTL otp:42
(integer) 300
127.0.0.1:6379> SET otp:42 551204
OK
127.0.0.1:6379> TTL otp:42
(integer) -1
127.0.0.1:6379> TTL missing:key
(integer) -2
127.0.0.1:6379> SET otp:42 551204 EX 300
OK
127.0.0.1:6379> SET otp:42 600112 KEEPTTL
OK
127.0.0.1:6379> EXPIRE otp:42 600 GT
(integer) 1
```

- `TTL` = **-1**: key hai par expiry nahi. **-2**: key nahi hai.
- **Plain `SET` purana TTL hata deta hai.** Ek cache key pe kisi ne bina `EX` ke `SET` kiya toh woh hamesha ke liye reh gayi. `KEEPTTL` (6.0+) TTL bachata hai. `INCR`, `HSET`, `LPUSH` jaise commands TTL nahi chhoote.
- `EXPIRE` ke `NX`/`XX`/`GT`/`LT` options (7.0+): "sirf tab set karo jab TTL nahi hai / pehle se hai / naya bada hai / chhota hai".

**Expired keys delete kab hoti hain?** Do tareeke, dono saath:

1. **Lazy (passive)**: koi command key ko touch kare, Redis pehle check karta hai ki expire ho chuki hai kya; ho chuki toh delete karke "nahi hai" bolta hai. Client ko kabhi expired value nahi milti.
2. **Active**: ek periodic cycle (default 10 baar per second) TTL wali keys mein se ek random **sample** (20 keys) leta hai, expired wali delete karta hai, aur agar sample ka 25% se zyada expired tha toh dobara chalata hai. Isliye kabhi na padhi jaane wali expired keys bhi aakhir mein memory chhod deti hain.

Consequences jo interview mein poochhe jaate hain:

- **Lakhon keys ek hi second pe expire** (sabko same `EXPIREAT` diya) → active cycle baar-baar repeat → latency spike. Plus cache avalanche: sab ek saath miss. Fix: **TTL mein jitter** (`3600 + random(0..300)`).
- **Replicas khud expire nahi karti**: master expire karke replica ko `DEL` bhejta hai. Replica pe logically expired key read karo toh nil milta hai (3.2+), par memory master ke `DEL` tak rehti hai.
- Expiry absolute time ke roop mein replicate/AOF mein jaati hai, toh replica pe relative TTL drift nahi hota.

## Eviction: `maxmemory` bhar gaya toh

Policy table aur "cache ke liye `allkeys-lru`/`allkeys-lfu`, default `noeviction` galat hai" [hld-13](#/topic/hld-13) mein hai. Yahan andar ki baat:

- Eviction **write ke waqt** hota hai: koi command memory badhane wala aaya aur used memory `maxmemory` se upar hai, toh Redis policy ke hisaab se keys nikalta hai jab tak neeche na aa jaaye. `noeviction` pe write command error leta hai: `-OOM command not allowed when used memory > 'maxmemory'.` Reads chalte rehte hain.
- **Approximated LRU**: har object pe 24-bit ka "last access" clock. Redis poori LRU list nahi rakhta (har access pe linked list update = memory + CPU). Instead `maxmemory-samples` (default 5) random keys dekhta hai aur unhe ek chhote **eviction pool** (16 candidates) mein daalta hai; pool mein sabse purana evict. Samples 10 karo toh lagbhag exact LRU, par CPU zyada.
- **LFU** (4.0+): wahi 24 bits do hisson mein: 8-bit **logarithmic counter** (Morris counter: jitna bada counter, utni kam probability ki agla access use badhaye; 255 pe saturate) aur 16-bit last-decrement time. Counter time ke saath ghatta hai (`lfu-decay-time`, minutes mein), taaki kal ki hot key aaj bhi hot na maani jaaye. Nayi key counter 5 se shuru hoti hai, taaki aate hi evict na ho. `OBJECT FREQ key` se counter dikhta hai (LFU policy pe).
- Redis 8.6 ke `allkeys-lrm`/`volatile-lrm`: least recently **modified** (access nahi, modification ke hisaab se). Write-heavy workloads jahan reads "garam" dikhati hain par data purana hai. Redis 8.12 ka `BLESS` keys ko eviction se bachata hai.

::: warn
Eviction aur expiry **cache semantics** hain. Agar Redis kisi data ka source of truth hai (sessions, rate-limit counters, job queue), toh `allkeys-*` policy chupchaap tumhara queue ya lock hata sakti hai. Mixed use ke liye alag Redis instances rakho: ek cache (`allkeys-lfu`), ek data store (`noeviction` + persistence + alerts on memory).
:::

## Persistence: RDB, AOF aur crash pe kitna data gaya

Redis RAM mein hai; restart pe data kahan se aaye? Teen options:

**RDB (snapshot)**: `BGSAVE` (ya config `save 3600 1 300 100 60 10000` = "1 ghante mein 1 change, 5 min mein 100, 1 min mein 10000" mein se jo pehle ho) pe Redis **`fork()`** karta hai. Child process us pal ke memory ki ek compact binary file likhta hai. Parent requests serve karta rehta hai. **Copy-on-write**: fork ke baad parent aur child same physical pages share karte hain; parent jis page ko likhta hai, sirf woh copy hota hai. Write-heavy instance pe snapshot ke dauran memory 2x tak ja sakti hai, aur bade instance pe `fork` khud milliseconds le sakta hai (page tables copy hote hain: 24 GB instance ka page table ~48 MB). Isliye Redis docs Transparent Huge Pages band karne ko kehte hain (huge page pe ek byte likha toh 2 MB copy). OS wala page/COW detail [misc-10](#/topic/misc-10) mein.

**AOF (append-only file)**: har write command file mein append. `appendfsync` decide karta hai kab `fsync` ho:

| Setting | `fsync` kab | Crash pe kitna loss | Speed |
|---|---|---|---|
| `always` | Har write ke baad (batch karke) | ~kuch nahi | Sabse slow |
| `everysec` (default) | Har second, background thread | ~1 second (worst case ~2 s) | Accha balance |
| `no` | OS jab chahe (Linux pe ~30 s) | OS buffer jitna | Fastest |

AOF badhta jaata hai (`INCR` 1000 baar = 1000 lines), toh **rewrite** (`BGREWRITEAOF`, bhi fork se) current state ko minimal commands mein likh deta hai. Redis 7 se **multi-part AOF**: ek base file + incremental files + ek manifest, ek directory (`appenddirname`) mein.

**Hybrid** (`aof-use-rdb-preamble yes`, default): AOF ki base file RDB format mein, upar incremental commands. Fast restart (RDB load) + kam loss (AOF tail).

| Setup | Crash pe loss | Restart speed | Kab |
|---|---|---|---|
| Kuch nahi | Sab | Instant (khali) | Pure cache, DB se warm ho sakta hai |
| RDB only (open-source default config) | Last snapshot ke baad ka sab (minutes) | Fast | Cache + backups |
| AOF `everysec` + RDB preamble | ~1 s | Medium | Sessions, queues, counters |
| AOF `always` | Lagbhag nahi | Slow writes | Rarely; tab socho ki Redis sahi store hai bhi ya nahi |

::: interview
**"Redis ko primary database ki tarah use kar sakte hain?"** Model answer: "Kuch use cases mein haan, par trade-offs samajh ke. Durability: AOF `everysec` pe crash mein ~1 second ka data ja sakta hai, `always` slow hai. Replication async hai, toh failover pe acknowledged writes bhi ja sakte hain; `WAIT` aur `WAITAOF` sirf replicas/disk tak pahunchne ka intezaar karte hain, strong consistency nahi dete. Saara data RAM mein hona chahiye, jo mehenga hai, aur query flexibility key-based hai (secondary indexes chahiye toh Query Engine ya manual index sets). Isliye sessions, counters, leaderboards, rate limits, ephemeral state jaise data ke liye primary store theek hai; payments, orders jaise data ka source of truth relational/durable DB ho, Redis uske aage."
:::

## Replication, Sentinel aur Cluster

### Replication: async by default

Replica master se connect karke `PSYNC <replid> <offset>` bhejti hai. Pehli baar **full sync**: master RDB banata hai (ya diskless socket pe stream karta hai), replica load karti hai, phir master ka buffered write stream. Uske baad master har write command replicas ko stream karta hai. Chhota disconnect hua toh **partial resync**: master ke **replication backlog** (circular buffer, default 1 MB, production mein badhao) mein se missing offset se aage. Backlog se bahar gaye toh dobara full sync (bade dataset pe mehenga).

- **Async**: master client ko `OK` pehle deta hai, replica tak baad mein pahunchta hai. Master crash = last few writes replica tak nahi pahunche = failover ke baad gaye.
- `WAIT 1 100` = "kam se kam 1 replica ne ye writes le liye, 100 ms tak wait karo", aur kitni replicas ne ack kiya woh count deta hai. Loss ka window chhota karta hai, par Redis ko strongly consistent nahi banata (failover mein woh replica promote na ho jo ack kar chuki thi, aisa bhi ho sakta hai).
- **Replica reads stale hain**: replica pe read = replication lag jitna purana data. "Write ke turant baad apna hi data padhna" (read-your-writes) chahiye toh woh read master pe.

### Sentinel: failover for a single master

Sentinel processes (kam se kam 3, alag machines/AZs) master aur replicas ko monitor karte hain. Ek sentinel ko master unreachable lage toh **SDOWN** (subjectively down); `quorum` sentinels agree karein toh **ODOWN**. Phir sentinels mein ek leader elect hota hai (majority se), woh sabse up-to-date replica ko promote karta hai aur baaki replicas ko naye master pe point karta hai. Clients master ka address hardcode nahi karte; Sentinel se poochhte hain (`SENTINEL get-master-addr-by-name mymaster`), aur Lettuce/Jedis ye khud karte hain. Sentinel = HA, sharding nahi: data ek master mein fit hona chahiye.

### Redis Cluster: 16,384 hash slots

Cluster data ko shards mein baantta hai. Keyspace **16,384 hash slots** mein bata hai: `HASH_SLOT = CRC16(key) mod 16384`. Har master kuch slots ka owner, har master ke replicas. Nodes aapas mein ek **cluster bus** (gossip) pe health aur slot map share karte hain; master gira toh baaki masters ki majority uski replica ko promote karti hai. Consistent hashing se farak: yahan virtual nodes ki jagah fixed slots hain, aur slot → node mapping explicit hai ([hld-12](#/topic/hld-12)).

**Hash tags**: key mein `{...}` ho toh sirf braces ke andar wala hissa hash hota hai. `{user1000}.following` aur `{user1000}.followers` ek hi slot mein, isliye ek hi node pe, isliye unpe multi-key command ya Lua script chal sakti hai. Ye toy CRC16 aur slot rules exact implement karta hai, aur Redis cluster spec ke test vector se match karta hai:

```java run
import java.nio.charset.StandardCharsets;

public class Main {
    // CRC16-CCITT (XModem variant): poly 0x1021, init 0x0000, no reflection. This is what Redis Cluster uses.
    static int crc16(byte[] bytes) {
        int crc = 0x0000;
        for (byte b : bytes) {
            crc ^= (b & 0xFF) << 8;
            for (int i = 0; i < 8; i++) {
                crc = (crc & 0x8000) != 0 ? (crc << 1) ^ 0x1021 : crc << 1;
                crc &= 0xFFFF;
            }
        }
        return crc;
    }

    // HASH_SLOT = CRC16(key) mod 16384, but if the key has a non-empty {...} only that part is hashed.
    static String hashedPart(String key) {
        int open = key.indexOf('{');
        if (open == -1) return key;
        int close = key.indexOf('}', open + 1);
        if (close == -1 || close == open + 1) return key;     // no '}' or empty "{}": hash the whole key
        return key.substring(open + 1, close);
    }

    static int hashSlot(String key) {
        return crc16(hashedPart(key).getBytes(StandardCharsets.UTF_8)) & 16383;   // same as % 16384
    }

    public static void main(String[] args) {
        System.out.printf("CRC16(\"123456789\") = 0x%04X   (spec test vector: 0x31C3)%n",
                crc16("123456789".getBytes(StandardCharsets.UTF_8)));
        System.out.println("HASH_SLOT(\"foo\")   = " + hashSlot("foo") + "     (redis-cli CLUSTER KEYSLOT foo: 12182)");
        System.out.println();

        String[] keys = {
                "user:1000:following", "user:1000:followers",        // no tag: different slots
                "{user1000}.following", "{user1000}.followers",      // tag: same slot
                "foo{}{bar}",                                        // first {} is empty -> whole key hashed
                "foo{{bar}}zap",                                     // hashed part is "{bar"
                "foo{bar}{zap}"                                      // only the FIRST tag counts -> "bar"
        };
        for (String k : keys) {
            System.out.printf("%-22s hashed part %-22s slot %5d%n", k, "\"" + hashedPart(k) + "\"", hashSlot(k));
        }
        System.out.println();

        // 3 masters with an even split: 0-5460, 5461-10922, 10923-16383
        String[] owners = {"A", "B", "C"};
        for (String k : new String[]{"foo", "bar", "{user1000}.following"}) {
            int slot = hashSlot(k);
            int node = slot <= 5460 ? 0 : slot <= 10922 ? 1 : 2;
            System.out.println("GET " + k + " -> slot " + slot + " -> master " + owners[node]);
        }
    }
}
```

```output
CRC16("123456789") = 0x31C3   (spec test vector: 0x31C3)
HASH_SLOT("foo")   = 12182     (redis-cli CLUSTER KEYSLOT foo: 12182)

user:1000:following    hashed part "user:1000:following"  slot  9657
user:1000:followers    hashed part "user:1000:followers"  slot  1139
{user1000}.following   hashed part "user1000"             slot  3443
{user1000}.followers   hashed part "user1000"             slot  3443
foo{}{bar}             hashed part "foo{}{bar}"           slot  8363
foo{{bar}}zap          hashed part "{bar"                 slot  4015
foo{bar}{zap}          hashed part "bar"                  slot  5061

GET foo -> slot 12182 -> master C
GET bar -> slot 5061 -> master A
GET {user1000}.following -> slot 3443 -> master A
```

Check: spec kehta hai `CRC16("123456789") = 0x31C3` (XModem variant), aur `CLUSTER KEYSLOT foo` real Redis pe 12182 deta hai; toy dono match karta hai. Hash tag rules bhi spec ke examples jaise hain: sirf **pehla** `{` aur uske baad ka pehla `}` dekha jaata hai, aur `{}` khali ho toh poori key hash hoti hai.

**Client routing: `MOVED` aur `ASK`**. Smart client (Lettuce, Jedis) slot → node map cache karta hai aur key ka slot nikal ke seedha sahi node pe bhejta hai. Map purana ho toh:

```mermaid
sequenceDiagram
    participant C as Client
    participant A as Node A, slots 0-5460
    participant B as Node B, slots 5461-10922
    C->>A: GET bar (slot 5061)
    A-->>C: value
    Note over A,B: Slot 5061 is now migrating from A to B
    C->>A: GET bar
    A-->>C: -ASK 5061 10.0.1.12:6379, key already moved
    C->>B: ASKING then GET bar
    B-->>C: value (one-time redirect, map unchanged)
    Note over A,B: Migration done, B owns slot 5061
    C->>A: GET bar
    A-->>C: -MOVED 5061 10.0.1.12:6379
    C->>B: GET bar (client updates its slot map)
```

- **`MOVED`**: slot permanently doosre node ka hai. Client apna slot map update kare (aam taur pe poora `CLUSTER SHARDS` dobara padhta hai).
- **`ASK`**: slot migrate ho raha hai aur ye key naye node pe ja chuki hai. Sirf is ek request ke liye naye node pe `ASKING` + command bhejo; map mat badlo.
- **Multi-key commands** (`MGET`, `SUNION`, `RENAME`, transactions, Lua scripts) tabhi chalte hain jab saari keys **ek slot** mein hon, warna `-CROSSSLOT Keys in request don't hash to the same slot`. Design time pe hi hash tags socho. Par sab kuch ek tag mein mat daalo: woh slot hot ho jaayega.
- **Resharding**: slots ek node se doosre pe move hote hain (`redis-cli --cluster reshard`, purane tareeke mein key-by-key `MIGRATE`). Redis 8.4 aur Valkey 9 mein **atomic slot migration** hai, jo poora slot ek saath move karta hai. Cluster mode mein classic Redis sirf database 0 support karta hai (Valkey 9 ne numbered databases joda).

**16384 hi kyun?** Har node heartbeat mein apne slots ka bitmap bhejta hai: 16384 bits = 2 KB. 65536 slots = 8 KB har heartbeat, jo gossip traffic ke liye bada hai. Aur cluster ~1000 masters se zyada ke liye design nahi hua, toh 16384 slots kaafi hain.

### Client-side caching

Hot keys ke liye app apne process mein bhi copy rakh sakta hai. Problem: Redis mein value badli toh local copy stale. Redis 6 ka **server-assisted client-side caching**: `CLIENT TRACKING ON` ke baad Redis yaad rakhta hai ki is client ne kaunsi keys padhi, aur unme se koi badle toh RESP3 **push** message se invalidation bhejta hai. Broadcast mode mein prefix ke hisaab se. Lettuce isse support karta hai. Ye [hld-13](#/topic/hld-13) ke L1 + L2 cache wale design ka "pub/sub se invalidate" ka built-in version hai.

## Atomicity: `MULTI`, Lua, functions, pipelining

Ek command atomic hai. Kai commands ko ek unit banana ho toh chaar options hain, aur interviewer inka farak poochhta hai:

**`MULTI`/`EXEC` (transaction)**: commands queue hote hain (`QUEUED`), `EXEC` pe ek saath bina interleaving chalte hain. Par:

- **Rollback nahi hai.** Ek command runtime pe fail ho (jaise list pe `INCR`, `WRONGTYPE`) toh baaki commands phir bhi apply hote hain. Sirf queue karte waqt syntax error ho toh poora `EXEC` abort (`EXECABORT`).
- Transaction ke beech tum kisi command ka **result use nahi kar sakte** (sab `EXEC` pe hi chalte hain). "Padho, decide karo, likho" ke liye **`WATCH`**: optimistic locking. `WATCH balance:7` ke baad kisi aur ne key badli toh `EXEC` nil deta hai, retry karo.

```text
127.0.0.1:6379> SET counter 10
OK
127.0.0.1:6379> LPUSH mylist a
(integer) 1
127.0.0.1:6379> MULTI
OK
127.0.0.1:6379(TX)> INCR counter
QUEUED
127.0.0.1:6379(TX)> INCR mylist
QUEUED
127.0.0.1:6379(TX)> INCR counter
QUEUED
127.0.0.1:6379(TX)> EXEC
1) (integer) 11
2) (error) WRONGTYPE Operation against a key holding the wrong kind of value
3) (integer) 12
```

Doosra command fail hua, par pehla aur teesra apply ho gaye: `counter` ab 12 hai. Ye "MULTI is not rollback" trap hai.

**Lua scripts (`EVAL`/`EVALSHA`)**: poori script server pe atomically chalti hai, aur script ke andar results pe if/else kar sakte ho. Keys `KEYS[]` mein pass karo (cluster ko pata chale kaunsa slot), arguments `ARGV[]` mein. `EVALSHA sha1` se script dobara bhejni nahi padti; server restart ke baad `NOSCRIPT` error aaye toh client `EVAL` se reload kare (Spring/Lettuce ye khud karte hain). Script lambi chali toh poora server ruka; `busy-reply-threshold` (default 5 s) ke baad baaki clients ko `BUSY` error, aur `SCRIPT KILL` sirf tab jab script ne abhi tak kuch likha na ho.

```lua
-- Atomic "transfer points if enough balance": read, decide, write in one step.
-- KEYS[1] = from, KEYS[2] = to, ARGV[1] = amount
local amount = tonumber(ARGV[1])
local balance = tonumber(redis.call('GET', KEYS[1]) or '0')
if balance < amount then
  return 0
end
redis.call('DECRBY', KEYS[1], amount)
redis.call('INCRBY', KEYS[2], amount)
return 1
```

Cluster mein `KEYS[1]` aur `KEYS[2]` same slot mein hone chahiye: `points:{u42}` aur `points:{u42}:bonus` theek, do alag users ke keys nahi (tab do-step saga ya ek hi shard design).

**Functions (Redis 7+)**: Lua scripts ka "stored procedure" version. `FUNCTION LOAD` se ek library register hoti hai, `FCALL name numkeys ...` se call. Server ke data ka hissa hain: RDB/AOF mein persist aur replicas pe replicate, isliye `NOSCRIPT` wala jhanjhat nahi.

**Pipelining**: sirf network optimization. Client bahut commands bina reply ka wait kiye bhejta hai. **Atomic nahi**: doosre clients ke commands beech mein aa sakte hain. Cluster mein client har node ke liye alag pipeline banata hai.

| | Atomic | Beech ke result pe logic | Round trips | Rollback |
|---|---|---|---|---|
| Pipelining | ✗ | ✗ | 1 (bahut commands) | ✗ |
| `MULTI`/`EXEC` | ✓ (isolation) | ✗ (`WATCH` se optimistic retry) | 1 (pipeline ke saath) | ✗ |
| Lua `EVAL` | ✓ | ✓ | 1 | ✗ (khud handle karo) |
| Functions `FCALL` | ✓ | ✓ | 1 | ✗ |

::: interview
**"Redis transactions ACID hain?"** Model answer: "Nahi, bas isolated aur all-queued. `MULTI`/`EXEC` ke commands bina interleaving chalte hain, par rollback nahi: runtime pe ek fail hua toh baaki apply ho jaate hain. Beech ke results pe decision nahi le sakte, uske liye `WATCH` (optimistic, conflict pe `EXEC` nil) ya Lua script. Durability persistence config pe depend karti hai (`everysec` = ~1 s loss), aur replication async hai. Read-decide-write logic ke liye main Lua ya Redis 7 functions use karta hoon; sirf round trips bachane ho toh pipelining, jo atomic nahi hai."
:::

## Patterns jo interview mein aate hain

### Cache-aside, TTL jitter aur stampede

Cache-aside ka flow, delete-vs-update aur race conditions [hld-13](#/topic/hld-13) mein hain; Spring ka `@Cacheable` [spring-16](#/topic/spring-16) mein. Redis-specific teen baatein:

- **TTL jitter**: `SET product:42 <json> EX 3600` sab keys pe ek saath warm-up ke baad sab ek saath expire = avalanche. `EX (3600 + random 0..360)`.
- **Stampede lock**: hot key miss pe sirf ek request DB jaaye: `SET lock:product:42 <token> NX PX 5000`. Jise lock mila woh DB se laake cache bhare; baaki thoda ruk ke cache dobara padhein, ya purani (stale) value serve karein. Stale serve karne ke liye value ke saath "soft expiry" time bhi store karo aur Redis TTL usse lamba rakho.
- **Probabilistic early refresh** (XFetch): har read pe thodi probability se expiry se pehle hi refresh, jo expiry ke paas badhti jaati hai: refresh karo agar `now - delta * beta * ln(random()) >= expiry` (delta = recompute time, beta ≈ 1). Lock ki zaroorat nahi, aur hot key kabhi ek saath expire nahi hoti.

### Distributed lock: `SET NX PX`, safe unlock, fencing tokens

Basic lock:

```text
SET lock:invoice-7 <random-token> NX PX 30000      -> OK = lock mila, nil = kisi aur ke paas
... critical section ...
unlock: delete ONLY if the value is still my token
```

Teen galtiyan jo sab karte hain:

1. **TTL nahi diya**: holder crash hua toh lock kabhi nahi khulega.
2. **Plain `DEL` se unlock**: A ka lock expire hua, B ne le liya, A ne kaam khatam karke `DEL` kiya → B ka lock uda diya. Fix: random token store karo aur **compare-and-delete** karo, atomically:

```lua
-- KEYS[1] = lock key, ARGV[1] = my token
if redis.call('GET', KEYS[1]) == ARGV[1] then
  return redis.call('DEL', KEYS[1])
end
return 0
```

   Redis 8.4+ pe yahi ek command mein: `DELEX lock:invoice-7 IFEQ <token>`. Lock extend karna ho (watchdog) toh `SET lock:invoice-7 <token> IFEQ <token> PX 30000`, ya purane versions pe Lua mein `GET` compare + `PEXPIRE`.

3. **Lock expire ho gaya par kaam chal raha hai**: GC pause, slow DB call, network stall. A sochta hai lock uske paas hai, par woh 30 s pe expire ho chuka aur B ke paas hai. Dono critical section mein. Compare-and-delete isse nahi bachata. Fix: **fencing token**: lock ke saath ek monotonically badhta number, aur protected resource (DB, storage) purane number wale writes reject kare.

```mermaid
sequenceDiagram
    participant A as Worker A
    participant R as Redis
    participant B as Worker B
    participant S as Storage
    A->>R: SET lock tokA NX PX 30000, INCR fence = 1
    Note over A: GC pause 45 s
    Note over R: t=30 s, lock expires
    B->>R: SET lock tokB NX PX 30000, INCR fence = 2
    B->>S: write with token 2
    S-->>B: accepted, highest = 2
    A->>S: write with token 1
    S-->>A: rejected, 1 is older than 2
```

```java run
import java.util.*;

public class Main {
    // A toy single-node "Redis": string keys with an expiry, driven by a manual clock.
    static final class ToyRedis {
        long now = 0;                                              // manual clock (ms)
        private final Map<String, String> values = new HashMap<>();
        private final Map<String, Long> expiresAt = new HashMap<>();

        private void expireIfDue(String key) {                     // lazy expiry on access
            Long at = expiresAt.get(key);
            if (at != null && now >= at) {
                values.remove(key);
                expiresAt.remove(key);
            }
        }

        /** SET key value NX PX ttl -> "OK" or null */
        String setNxPx(String key, String value, long ttlMs) {
            expireIfDue(key);
            if (values.containsKey(key)) return null;
            values.put(key, value);
            expiresAt.put(key, now + ttlMs);
            return "OK";
        }

        long incr(String key) {
            expireIfDue(key);
            long v = Long.parseLong(values.getOrDefault(key, "0")) + 1;
            values.put(key, Long.toString(v));
            return v;
        }

        /** Plain DEL: deletes whatever is there. */
        int del(String key) {
            expireIfDue(key);
            expiresAt.remove(key);
            return values.remove(key) != null ? 1 : 0;
        }

        /** Compare-and-delete: the Lua unlock script, or DELEX key IFEQ token on Redis 8.4+. */
        int delIfEquals(String key, String expected) {
            expireIfDue(key);
            if (!expected.equals(values.get(key))) return 0;
            return del(key);
        }

        String get(String key) {
            expireIfDue(key);
            return values.get(key);
        }
    }

    // The protected resource checks fencing tokens: it rejects any token older than the newest it has seen.
    static final class Storage {
        long highestToken = 0;
        final List<String> rows = new ArrayList<>();

        boolean write(String who, long token, String row) {
            if (token < highestToken) {
                System.out.println("  storage: REJECT " + who + " (token " + token + " < " + highestToken + ")");
                return false;
            }
            highestToken = token;
            rows.add(row);
            System.out.println("  storage: accept " + who + " token " + token + " -> " + row);
            return true;
        }
    }

    public static void main(String[] args) {
        ToyRedis redis = new ToyRedis();
        Storage storage = new Storage();
        long ttl = 30_000;

        System.out.println("t=0      A: SET lock:invoice-7 tokA NX PX 30000 -> " + redis.setNxPx("lock:invoice-7", "tokA", ttl));
        long fenceA = redis.incr("fence:invoice-7");
        System.out.println("t=0      A: INCR fence -> " + fenceA + ", then A hits a 45 s GC pause");

        redis.now = 31_000;                                        // A's lock expired at t=30000
        System.out.println("t=31000  B: SET lock:invoice-7 tokB NX PX 30000 -> " + redis.setNxPx("lock:invoice-7", "tokB", ttl));
        long fenceB = redis.incr("fence:invoice-7");
        System.out.println("t=31000  B: INCR fence -> " + fenceB);
        storage.write("B", fenceB, "invoice-7 paid by B");

        redis.now = 45_000;                                        // A wakes up, still believes it holds the lock
        System.out.println("t=45000  A wakes up and writes");
        storage.write("A", fenceA, "invoice-7 paid by A");

        System.out.println("t=45000  A: unlock with compare-and-delete(tokA) -> " + redis.delIfEquals("lock:invoice-7", "tokA")
                + ", lock now = " + redis.get("lock:invoice-7"));
        System.out.println("t=45000  A: unlock with plain DEL               -> " + redis.del("lock:invoice-7")
                + ", lock now = " + redis.get("lock:invoice-7") + "  <- B's lock is gone");
        System.out.println("rows written: " + storage.rows);
    }
}
```

```output
t=0      A: SET lock:invoice-7 tokA NX PX 30000 -> OK
t=0      A: INCR fence -> 1, then A hits a 45 s GC pause
t=31000  B: SET lock:invoice-7 tokB NX PX 30000 -> OK
t=31000  B: INCR fence -> 2
  storage: accept B token 2 -> invoice-7 paid by B
t=45000  A wakes up and writes
  storage: REJECT A (token 1 < 2)
t=45000  A: unlock with compare-and-delete(tokA) -> 0, lock now = tokB
t=45000  A: unlock with plain DEL               -> 1, lock now = null  <- B's lock is gone
rows written: [invoice-7 paid by B]
```

Timeline: A ka lock t=30000 pe expire hua, B ne t=31000 pe liya (token 2) aur likha. A 45 s ke pause se jaaga aur token 1 ke saath likhne gaya: storage ne reject kiya kyunki woh 2 dekh chuka hai. Last do lines unlock ka farak dikhati hain: compare-and-delete ne B ka lock chhoda, plain `DEL` ne uda diya.

Real code mein `SET NX` aur fencing `INCR` ek hi Lua script mein hone chahiye (toy mein alag commands hain, simplicity ke liye). Aur fencing sirf tab kaam karta hai jab resource token check kar sake: DB mein `UPDATE ... WHERE fence_token < :token` ya ek `version` column. Agar resource check nahi kar sakta (koi third-party API), toh Redis lock sirf **efficiency** ke liye hai (do workers ek hi kaam na karein), **correctness** ke liye nahi.

**Redlock debate, do line mein**: Redlock N (jaise 5) independent Redis masters pe majority se lock leta hai, taaki ek node ka failover lock na tode. Martin Kleppmann ki critique: ye timing assumptions (bounded pauses, clock drift) pe tika hai aur fencing tokens nahi deta, toh correctness ke liye unsafe; antirez ka jawab ki practical systems mein assumptions theek hain. Interview mein balanced bolo: "Efficiency locks ke liye single Redis + TTL + token-based unlock kaafi hai. Correctness critical ho (paise, inventory) toh fencing tokens wala resource, ya ZooKeeper/etcd jaisa consensus-based lock jo monotonic version deta hai, ya DB row lock / unique constraint."

### Idempotency keys

Client har payment request ke saath ek `Idempotency-Key` bhejta hai ([hld-17](#/topic/hld-17)). Server:

```text
SET idem:{key} PROCESSING NX EX 86400
  OK   -> pehli baar: process karo, phir SET idem:{key} '<status + response json>' XX EX 86400
  nil  -> GET idem:{key}: PROCESSING hai toh 409 / retry-after, warna stored response wapas do
```

`NX` atomic hai, isliye do parallel retries mein se sirf ek process karega. Par Redis ka async replication yaad rakho: failover pe ye marker ja sakta hai. Paise ke liye final guarantee DB ka unique constraint (`idempotency_key` column) ho; Redis fast path hai.

### Session store, leaderboard, rate limiter, queue

- **Session store**: `HSET session:<id> user_id 42 roles admin` + `EXPIRE session:<id> 1800`, har request pe `EXPIRE` dobara (sliding expiry). Spring Session Redis yahi karta hai. Sticky sessions ki zaroorat khatam, app stateless ([hld-04](#/topic/hld-04)).
- **Leaderboard**: sorted set (upar wala toy). Daily/weekly: `lb:2026-12-13` keys + `ZUNIONSTORE lb:week:50 7 ...`. Top-N `ZRANGE ... REV`, "mera rank" `ZREVRANK`, "mere aas-paas" = `ZREVRANK` ± 5 se `ZRANGE ... REV`.
- **Delayed jobs**: `ZADD delayed <runAtMillis> <jobId>`; poller `ZRANGE delayed 0 <now> BYSCORE LIMIT 0 100` + `ZREM` (Lua mein ek saath, taaki do pollers ek job na uthayein).
- **Rate limiter**: Lua scripts (fixed window, sliding log, token bucket) [hld-20](#/topic/hld-20) mein hain. Neeche ka toy dikhata hai ki fixed window boundary pe kyun double burst allow karta hai aur sliding log kyun nahi.

```java run
import java.util.*;

public class Main {
    // Fixed window: what "INCR rl:{user}:<window>" + "EXPIRE" does in Redis.
    static final class FixedWindow {
        final int limit;
        final long windowMs;
        final Map<String, Integer> counters = new HashMap<>();   // key = user:windowIndex
        FixedWindow(int limit, long windowMs) { this.limit = limit; this.windowMs = windowMs; }

        boolean allow(String user, long now) {
            String key = user + ":" + (now / windowMs);
            int count = counters.merge(key, 1, Integer::sum);       // INCR returns the new value
            return count <= limit;                                  // increment first, then compare
        }
    }

    // Sliding window log: what a sorted set per user does (ZREMRANGEBYSCORE + ZCARD + ZADD).
    static final class SlidingLog {
        final int limit;
        final long windowMs;
        final Map<String, TreeMap<Long, Integer>> logs = new HashMap<>(); // timestamp -> count at that ms
        int stored;                                                       // entries kept, i.e. memory
        SlidingLog(int limit, long windowMs) { this.limit = limit; this.windowMs = windowMs; }

        boolean allow(String user, long now) {
            TreeMap<Long, Integer> log = logs.computeIfAbsent(user, u -> new TreeMap<>());
            var old = log.headMap(now - windowMs, true);                  // ZREMRANGEBYSCORE key 0 now-window
            for (int c : old.values()) stored -= c;
            old.clear();
            int inWindow = log.values().stream().mapToInt(Integer::intValue).sum(); // ZCARD
            if (inWindow >= limit) return false;
            log.merge(now, 1, Integer::sum);                              // ZADD key now <unique-id>
            stored++;
            return true;
        }
    }

    public static void main(String[] args) {
        // Limit: 5 requests per 10 s. A client sends a burst at the end of one window and the start of the next.
        long[] times = {8_000, 8_500, 9_000, 9_500, 9_900, 10_000, 10_100, 10_200, 10_300, 10_400, 10_500, 18_100, 19_000};
        FixedWindow fixed = new FixedWindow(5, 10_000);
        SlidingLog sliding = new SlidingLog(5, 10_000);
        int fixedOk = 0, slidingOk = 0;
        long fixedFirst = -1, fixedLast = -1;
        System.out.println("  t(ms)  window  fixed   sliding-log");
        for (long t : times) {
            boolean f = fixed.allow("u1", t);
            boolean s = sliding.allow("u1", t);
            if (f) {
                fixedOk++;
                if (fixedFirst < 0) fixedFirst = t;
                fixedLast = t;
            }
            if (s) slidingOk++;
            System.out.printf("%7d  %6d  %-6s  %s%n", t, t / 10_000, f ? "ALLOW" : "deny", s ? "ALLOW" : "deny");
        }
        System.out.println("allowed in total: fixed = " + fixedOk + ", sliding-log = " + slidingOk);

        System.out.printf(Locale.ROOT, "fixed window: %d requests allowed between t=%d and t=%d, i.e. in %.1f s (limit: 5 per 10 s)%n",
                fixedOk, fixedFirst, fixedLast, (fixedLast - fixedFirst) / 1000.0);
        System.out.println("sliding log entries stored for u1 = " + sliding.stored + " (memory grows with the limit)");
    }
}
```

```output
  t(ms)  window  fixed   sliding-log
   8000       0  ALLOW   ALLOW
   8500       0  ALLOW   ALLOW
   9000       0  ALLOW   ALLOW
   9500       0  ALLOW   ALLOW
   9900       0  ALLOW   ALLOW
  10000       1  ALLOW   deny
  10100       1  ALLOW   deny
  10200       1  ALLOW   deny
  10300       1  ALLOW   deny
  10400       1  ALLOW   deny
  10500       1  deny    deny
  18100       1  deny    ALLOW
  19000       1  deny    ALLOW
allowed in total: fixed = 10, sliding-log = 7
fixed window: 10 requests allowed between t=8000 and t=10400, i.e. in 2.4 s (limit: 5 per 10 s)
sliding log entries stored for u1 = 4 (memory grows with the limit)
```

Kya hua: limit 5 per 10 s. Fixed window ne window 0 (8000–9900) mein 5 aur window 1 (10000–10400) mein 5 allow kiye: **2.4 second mein 10 requests**, limit ka double. Sliding log har request pe "pichhle 10 s mein kitne" ginta hai, toh 10000 se 10500 tak sab deny. 18100 pe window `(8100, 18100]` mein sirf 4 purane bache (8000 nikal gaya), toh allow; 19000 pe 8500 aur 9000 bhi nikle. Keemat: sliding log har allowed request ka timestamp rakhta hai (sorted set mein ek member), memory = O(limit) per user. Beech ka raasta sliding window counter hai (do counters ka weighted sum), jo [hld-20](#/topic/hld-20) mein hai. Redis 8.8 ka `INCREX` window counter ko ek atomic command bana deta hai.

## Java side: Lettuce, Jedis, Spring Data Redis

| | Lettuce | Jedis |
|---|---|---|
| Model | Netty-based, non-blocking; sync, async (`RedisFuture`) aur reactive API | Blocking, simple sync API |
| Thread safety | Ek connection thread-safe, bahut threads share karte hain (multiplexing) | Ek connection ek waqt ek thread; `JedisPool` chahiye |
| Spring Boot default | ✓ (`spring-boot-starter-data-redis`) | Opt-in: Lettuce exclude karke Jedis add |
| Cluster / Sentinel | ✓, topology refresh | ✓ |
| Pool kab chahiye | Sirf blocking commands (`BLPOP`), transactions, ya bahut bade payloads | Hamesha |

Lettuce ka ek shared connection zyada tar workloads ke liye kaafi hai, kyunki Redis khud ek thread pe commands serialize karta hai. Ek command ka bada reply (big key) baaki sabke replies ke peeche lag jaata hai, toh big keys yahan bhi nuksaan karte hain.

```properties
spring.data.redis.host=redis.internal
spring.data.redis.port=6379
spring.data.redis.timeout=500ms
spring.data.redis.connect-timeout=1s
# Only if you use blocking commands or MULTI heavily (needs commons-pool2):
spring.data.redis.lettuce.pool.enabled=true
spring.data.redis.lettuce.pool.max-active=16
# Cluster: refresh the slot map when MOVED/ASK show up and periodically
spring.data.redis.lettuce.cluster.refresh.adaptive=true
spring.data.redis.lettuce.cluster.refresh.period=30s
```

Spring Data Redis se lock, leaderboard aur pipelining:

```java nocheck
import java.time.Duration;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.ZSetOperations.TypedTuple;
import org.springframework.data.redis.core.script.RedisScript;
import org.springframework.stereotype.Service;

@Service
class RedisPatterns {
    private static final RedisScript<Long> UNLOCK = RedisScript.of(
            "if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) end return 0",
            Long.class);

    private final StringRedisTemplate redis;          // String keys and values: no JDK serialization surprises

    RedisPatterns(StringRedisTemplate redis) { this.redis = redis; }

    /** Returns the token if the lock was acquired, null otherwise. */
    String tryLock(String name, Duration ttl) {
        String token = UUID.randomUUID().toString();
        Boolean ok = redis.opsForValue().setIfAbsent("lock:" + name, token, ttl);   // SET NX PX
        return Boolean.TRUE.equals(ok) ? token : null;
    }

    boolean unlock(String name, String token) {
        Long deleted = redis.execute(UNLOCK, List.of("lock:" + name), token);       // EVALSHA, EVAL on NOSCRIPT
        return deleted != null && deleted == 1L;
    }

    void addPoints(String board, String player, double points) {
        redis.opsForZSet().incrementScore(board, player, points);                  // ZINCRBY
    }

    Set<TypedTuple<String>> top(String board, int n) {
        return redis.opsForZSet().reverseRangeWithScores(board, 0, n - 1);        // ZRANGE ... REV WITHSCORES
    }

    List<Object> pageViews(List<String> articleIds) {
        return redis.executePipelined((org.springframework.data.redis.core.RedisCallback<Object>) conn -> {
            for (String id : articleIds) {
                conn.stringCommands().incr(("views:article:" + id).getBytes());     // one round trip for all
            }
            return null;                                                            // results come from the pipeline
        });
    }
}
```

**Serialization pitfall**: `RedisTemplate<Object, Object>` ka default serializer JDK serialization hai. Key `"user1"` Redis mein `"\xac\xed\x00\x05t\x00\x05user1"` jaisi dikhegi; `redis-cli GET user1` nil dega, doosri language ki service padh nahi payegi, aur class badalne pe purani values deserialize nahi hongi. Keys hamesha `StringRedisSerializer` (ya `StringRedisTemplate`), values JSON. Spring cache ke liye serializer setup [spring-16](#/topic/spring-16) mein hai. Spring Boot 4 mein Redis auto-configuration naye module package (`org.springframework.boot.data.redis.autoconfigure`) mein hai; custom config mein imports usi hisaab se.

::: tip
Har Redis call pe **timeout** set karo (`spring.data.redis.timeout`). Default bahut lamba ho sakta hai, aur Redis atka toh tumhare saare request threads atak jaayenge. Cache read fail ho toh DB pe fallback (Spring mein `CacheErrorHandler`), aur circuit breaker ([hld-21](#/topic/hld-21)).
:::

## Interview traps: "kya hoga?"

**1. Production mein debugging ke liye `KEYS user:*` chala diya, 3 crore keys hain.** Server seconds tak koi command serve nahi karega (single thread O(N) scan), health checks fail, Sentinel failover bhi trigger ho sakta hai. `SCAN 0 MATCH user:* COUNT 1000` loop use karo, replica pe chalao, aur ACL se `KEYS` ko app users ke liye block karo (`-keys`).

**2. Lock TTL 10 s, kaam kabhi-kabhi 15 s leta hai.** 10 s pe lock expire, doosra worker andar, dono ek saath kaam kar rahe hain. Aur pehla plain `DEL` kare toh teesra bhi aa jaayega. Fix: compare-and-delete unlock, watchdog jo TTL extend kare (Redisson yahi karta hai), aur correctness ke liye fencing token jo resource check kare.

**3. Product price update: pehle cache update, phir DB.** DB write fail ho toh cache mein galat price, aur do concurrent updates mein order ulta ho toh cache aur DB permanently alag. Standard: DB update phir cache **delete** (update nahi), plus TTL safety net; races ki detail [hld-13](#/topic/hld-13).

**4. Ek hash mein 50 lakh fields (`cart:all`), aur ek celebrity ki profile key pe 2 lakh reads/sec.** Pehla **big key**: `HGETALL`/`DEL` main thread block karta hai, migration mein slot move slow, memory ek node pe. Fix: per-user keys mein todo (`cart:{userId}`), `HSCAN`, `UNLINK`. Doosra **hot key**: ek slot = ek node, sharding madad nahi karti. Fix: app mein L1 local cache (kuch seconds), replicas se reads (stale chal jaaye toh), ya key ko N copies mein (`profile:42:#0..#9`) baanto aur random copy padho. Redis 8.6 ka `HOTKEYS` aur `redis-cli --hotkeys` (LFU policy pe) inhe dhoondhte hain.

**5. `MULTI` mein `DECRBY stock:7 1` aur `LPUSH orders ...`; doosra command `WRONGTYPE` se fail hua.** Stock ghat gaya, order nahi bana. Redis rollback nahi karta. Check-and-act logic Lua mein likho, aur types pehle se sahi rakho.

**6. App writes master pe karta hai aur turant replica se padhta hai; user ko apna naya profile nahi dikhta.** Replication async hai, replica milliseconds (load pe seconds) peeche ho sakti hai. Read-your-writes wale reads master pe; replica reads sirf jahan staleness chalti hai.

**7. Order service `PUBLISH order-events` karti hai; email service 2 minute ke deploy mein down thi.** Un 2 minutes ke saare messages gaye: pub/sub store nahi karta. Durable delivery chahiye toh Streams + consumer group (ya Kafka), jahan consumer wapas aake apne last ack se padhe.

**8. Cluster mein `MGET user:1 user:2 user:3` pe `CROSSSLOT` error.** Teen keys teen alag slots mein. Ya toh client har slot ke liye alag call kare (Lettuce cluster client `MGET` ko slot-wise tod deta hai), ya related keys hash tag ke saath design karo (`{team7}:user:1`). Lua scripts aur `MULTI` pe bhi yahi rule.

## Quick recap

- Redis = in-memory **data structure server**. Redis 8 (AGPLv3 option, modules core mein) aur Valkey (BSD fork) dono same core bolte hain. Dec 2026: Redis 8.12, Valkey 9.2.
- Commands **ek thread** pe chalte hain: har command atomic, par ek O(N) command (`KEYS`, big key `DEL`/`HGETALL`, lambi Lua) sabko rokta hai. `SCAN`, `UNLINK`, `SLOWLOG`. I/O threads sirf network I/O ke liye.
- **RESP**: length-prefixed, binary-safe; request = bulk strings ka array. RESP3 (`HELLO 3`) typed replies aur push messages deta hai. Pipelining = bahut commands, kam round trips, atomic nahi.
- Encodings: chhota object **listpack/intset**, bada **hashtable/skiplist/quicklist**. Sorted set = skiplist (rank/range O(log N), spans se rank) + hashtable (score O(1)).
- Use cases: string (counter, `SET NX PX` lock, bitmap), list (queue, `BLMOVE` reliable queue, capped feed), hash (object, field TTL), set (membership, `SINTER`), zset (leaderboard, sliding log, delayed jobs), stream (consumer groups, PEL, `XAUTOCLAIM`), HLL (12 KB unique counts), geo (zset + geohash).
- Expiry: lazy + active sampling; plain `SET` TTL hata deta hai; jitter lagao. Eviction approximated LRU/LFU sampling; data-store Redis pe `noeviction`.
- Persistence: RDB (fork + COW, minutes ka loss), AOF `everysec` (~1 s), hybrid default preamble. Replication async; `WAIT` loss window chhota karta hai, strong consistency nahi.
- Cluster: `CRC16(key) mod 16384`, hash tags `{...}`, `MOVED` (map update) vs `ASK` (one-time), `CROSSSLOT` for multi-key. Sentinel = single-master HA.
- Atomicity: `MULTI` (no rollback, `WATCH` optimistic), Lua/functions (read-decide-write), pipelining (no atomicity).
- Lock: `SET k token NX PX`, compare-and-delete unlock (Lua ya `DELEX IFEQ`), fencing tokens for correctness; Redlock controversial.
- Java: Lettuce default (thread-safe shared connection), Jedis needs pool; `StringRedisTemplate`/JSON, JDK serializer avoid; timeouts hamesha.

::: card
@q Redis single-threaded hai toh fast kaise, aur ye kab problem banta hai?
@a Commands ek main thread pe `epoll` event loop se chalte hain: locks aur context switches nahi, data RAM mein, compact encodings. Network round trip hi asli latency hai. Problem: har command serially chalta hai, toh ek O(N) command (`KEYS *`, big key ka `DEL`/`HGETALL`, lambi Lua script) us dauran sab clients ko block karta hai. Fix: `SCAN`, `UNLINK`, `SLOWLOG` monitoring, big keys todna. Cores use karne ke liye Cluster sharding; I/O threads sirf socket read/write parallel karte hain.
:::

::: card
@q `KEYS` aur `SCAN` mein farak? `SCAN` ki guarantees kya hain?
@a `KEYS pattern` poore keyspace ko ek command mein O(N) scan karta hai aur server block karta hai; sirf debugging ke liye. `SCAN cursor MATCH p COUNT n` incremental hai: har call thodi keys aur naya cursor, cursor 0 = khatam. Guarantees: poore scan ke dauran present key kam se kam ek baar milegi; duplicates aa sakte hain; beech mein add/delete hui keys mil bhi sakti hain nahi bhi. `MATCH` fetch ke baad lagta hai, isliye khali pages normal hain.
:::

::: card
@q `DEL` aur `UNLINK` mein kya farak hai?
@a Dono key hatate hain. `DEL` memory bhi main thread pe free karta hai: 1 crore element ke set pe ye lamba block hai. `UNLINK` key ko keyspace se O(1) mein hatata hai aur memory background thread pe free karta hai. Big keys ke liye hamesha `UNLINK` (ya `lazyfree-lazy-user-del yes` taaki `DEL` bhi lazy ho). Same idea `FLUSHALL ASYNC`.
:::

::: card
@q RESP kya hai aur RESP3 kya add karta hai?
@a Redis ka wire protocol: type-prefixed, length-prefixed, binary-safe. Request = bulk strings ka array (`*3\r\n$3\r\nSET...`), reply ka pehla byte type batata hai (`+` simple, `-` error, `:` integer, `$` bulk, `*` array). RESP3 (Redis 6+, `HELLO 3`) typed replies (map `%`, double `,`, boolean `#`, null `_`) aur out-of-band push messages (`>`) deta hai, jinpe pub/sub aur client-side caching invalidations aate hain.
:::

::: card
@q Sorted set andar kaise implement hai aur `ZRANK` O(log N) kaise hai?
@a Chhota zset listpack mein. Bada hone pe do structures: hashtable (member → score, `ZSCORE` O(1)) aur skiplist (score, phir member ke order mein). Skiplist ke har forward pointer pe span store hota hai: kitne nodes jump hote hain. Top level se neeche aate hue spans jodne se rank milta hai, O(log N) expected. Range queries level 0 pe linked list walk hain: O(log N + M).
:::

::: card
@q Leaderboard Redis mein kaise banaoge, aur tie kaise todoge?
@a Sorted set: `ZINCRBY lb points player`, top N `ZRANGE lb 0 N-1 REV WITHSCORES`, mera rank `ZREVRANK lb player` (+1), mere aas-paas `ZRANGE` on rank ± 5. Daily/weekly alag keys aur `ZUNIONSTORE`. Tie pe Redis member name ka lexicographic order use karta hai; "jo pehle pahuncha woh upar" chahiye toh composite score (score * 10^k + (MAX_TS - ts)), par double sirf 2^53 tak exact hai, toh range ka dhyan rakho.
:::

::: card
@q Redis list se reliable queue kaise banaoge?
@a `BRPOP` mein message pop hote hi worker crash hua toh message gaya. `BLMOVE jobs jobs:processing:w1 RIGHT LEFT timeout` se message atomically processing list mein jaata hai; kaam khatam hone pe `LREM`. Ek reaper purane processing messages wapas main queue mein daalta hai. At-least-once hai, toh consumer idempotent ho. Ye sab built-in chahiye (ack, pending list, claim, delivery count) toh Streams + consumer groups.
:::

::: card
@q Redis Streams mein consumer group, PEL aur `XAUTOCLAIM` kya hain?
@a Consumer group stream ki entries apne consumers mein baantta hai (`XREADGROUP ... >`), har entry group mein ek consumer ko. Deliver hui par ack nahi hui entries Pending Entries List (PEL) mein rehti hain, delivery count ke saath. `XACK` se nikalti hain. Consumer mar gaya toh `XAUTOCLAIM key group me min-idle-time 0-0` idle pending entries doosre consumer ko de deta hai. Delivery count zyada = poison message, dead-letter stream mein daalo.
:::

::: card
@q Pub/sub aur Streams mein kab kya?
@a Pub/sub fire-and-forget hai: message sirf us waqt connected subscribers ko, store nahi hota, slow subscriber ka buffer limit cross hua toh disconnect. Cache invalidation broadcast ya live UI updates jahan loss chalta hai. Streams messages store karte hain, consumer groups, ack, redelivery deti hain: offline consumer wapas aake padh sakta hai. Durable events, job queues ke liye Streams (ya Kafka bade scale pe).
:::

::: card
@q Redis expired keys ko kab delete karta hai?
@a Do tareeke. Lazy: key access hone pe expiry check, expired ho toh delete aur "nahi hai" reply. Active: periodic cycle (10 baar/sec) TTL wali keys ka random sample (20) leta hai, expired delete karta hai, aur sample ka 25% se zyada expired tha toh repeat. Isliye ek saath bahut keys expire hon toh latency spike: TTL mein jitter lagao. Replicas khud expire nahi karti, master ka `DEL` aata hai, par replica pe expired key read nil deta hai.
:::

::: card
@q Redis ka LRU exact kyun nahi hai, aur LFU kaise kaam karta hai?
@a Exact LRU ke liye har access pe linked list update chahiye: memory aur CPU dono. Redis har object pe 24-bit access clock rakhta hai, eviction pe `maxmemory-samples` (default 5) random keys dekhta hai aur 16 candidates ke pool se sabse purani nikalta hai. LFU unhi 24 bits mein 8-bit logarithmic counter (probabilistic increment, 255 pe saturate) aur last-decay time rakhta hai; counter time ke saath ghatta hai (`lfu-decay-time`), nayi key 5 se shuru hoti hai.
:::

::: card
@q RDB aur AOF mein farak, aur crash pe kitna data jaata hai?
@a RDB: `fork` karke child point-in-time snapshot likhta hai (copy-on-write); compact file, fast restart, par last snapshot ke baad ka sab gaya (minutes). AOF: har write command append; `appendfsync everysec` (default) pe ~1 s loss, `always` pe lagbhag nahi par slow, `no` pe OS ke flush tak. AOF rewrite file chhoti karta hai. Hybrid (`aof-use-rdb-preamble yes`): RDB base + AOF tail, fast restart aur kam loss.
:::

::: card
@q RDB snapshot ke dauran memory kyun badhti hai?
@a `fork` ke baad parent aur child same physical pages share karte hain (copy-on-write). Parent jis page pe likhta hai, kernel us page ki copy banata hai. Write-heavy instance pe snapshot ke dauran bahut pages copy hote hain, memory 2x tak ja sakti hai. Transparent Huge Pages on ho toh ek chhota write 2 MB page copy karata hai, isliye Redis THP band karne ko kehta hai. Bade instance pe `fork` khud bhi page table copy karne mein milliseconds leta hai.
:::

::: card
@q Redis replication async hai: iska practical matlab kya hai?
@a Master client ko `OK` pehle deta hai, replica ko baad mein bhejta hai. Master crash = last writes replica tak nahi pahunche, failover ke baad gaye. Replica reads stale ho sakte hain (lag). `WAIT n timeout` kam se kam n replicas ke ack ka intezaar karta hai, loss window chhota karta hai, par strong consistency nahi deta. Disconnect ke baad replica backlog se partial resync karti hai, backlog se bahar gayi toh full sync.
:::

::: card
@q Redis Cluster mein key kis node pe jaati hai, aur hash tag kya hai?
@a `HASH_SLOT = CRC16(key) mod 16384`; har master kuch slots ka owner. Key mein `{...}` ho (non-empty, pehla `{` aur uske baad ka pehla `}`) toh sirf andar wala hissa hash hota hai: `{user1000}.following` aur `{user1000}.followers` same slot. Multi-key commands, transactions aur Lua scripts sirf same-slot keys pe chalte hain, warna `CROSSSLOT`. Ek tag mein bahut keys = hot slot.
:::

::: card
@q `MOVED` aur `ASK` redirect mein farak?
@a `MOVED slot host:port`: slot permanently doosre node ka hai; client apna slot map update kare aur aage se seedha wahan bheje. `ASK slot host:port`: slot migrate ho raha hai aur ye key naye node pe ja chuki hai; client sirf is request ke liye naye node pe `ASKING` + command bheje, map na badle. Migration khatam hone pe `MOVED` aane lagta hai.
:::

::: card
@q `MULTI`/`EXEC`, Lua script aur pipelining mein farak?
@a Pipelining: sirf round trips bachata hai, atomic nahi, doosre clients ke commands beech mein aa sakte hain. `MULTI`/`EXEC`: queued commands bina interleaving chalte hain, par rollback nahi (runtime error ke baad baaki apply), aur beech ke results pe logic nahi; `WATCH` se optimistic retry. Lua (`EVAL`) / functions (`FCALL`, 7+): atomic aur script ke andar read-decide-write logic. Cluster mein teeno ki keys same slot mein.
:::

::: card
@q Redis distributed lock sahi kaise banaoge?
@a Acquire: `SET lock:x <random-token> NX PX ttl` (atomic, TTL ke saath). Release: compare-and-delete, sirf apna token ho toh delete (Lua `GET`+`DEL`, ya Redis 8.4+ `DELEX key IFEQ token`), warna expire ke baad kisi aur ka lock uda doge. Lamba kaam: watchdog TTL extend kare. Correctness ke liye fencing token: monotonically badhta number jo resource check kare aur purane token ke writes reject kare, kyunki GC pause ke baad lock expire hokar doosre ke paas ho sakta hai.
:::

::: card
@q Lettuce aur Jedis mein kya farak hai, Spring Boot kaunsa use karta hai?
@a Lettuce Netty-based, non-blocking, ek connection thread-safe aur sab threads share karte hain; sync/async/reactive API; Spring Boot ka default. Jedis blocking hai, connection ek waqt ek thread ka, isliye `JedisPool` chahiye. Lettuce mein pool sirf blocking commands (`BLPOP`), transactions ya bade payloads ke liye. Dono cluster aur Sentinel support karte hain; Lettuce cluster topology refresh configure karo.
:::

::: card
@q `RedisTemplate` ke saath keys ajeeb `\xac\xed...` jaisi kyun dikhti hain?
@a `RedisTemplate<Object, Object>` ka default serializer JDK serialization hai, toh `"user1"` ke aage Java serialization header bytes lag jaate hain. `redis-cli` se key nahi milti, doosri services padh nahi paati, class badalne pe purani values `SerializationException` deti hain. Keys ke liye `StringRedisSerializer` (ya `StringRedisTemplate`), values ke liye JSON serializer aur DTOs.
:::

::: quiz
@q Ek Redis instance pe 4 crore keys hain. Ops engineer `KEYS order:*` chalata hai. Kya hoga?
@options
- Sirf usi client ka connection slow hoga, baaki clients pe asar nahi
- Redis is command ko background I/O thread pe chalayega
- Command khatam hone tak saare clients ke commands ruk jaayenge, kyunki commands ek main thread pe serially chalte hain
- Redis command reject karega kyunki 1 crore se zyada keys pe `KEYS` allowed nahi
@answer 3
@explain Command execution single-threaded hai, toh O(N) `KEYS` poore server ko block karta hai. I/O threads sirf socket read/write karte hain, command execution nahi. Koi built-in limit nahi hai; ACL se `KEYS` block kar sakte ho. Sahi tareeka `SCAN`.
:::

::: quiz
@q Redis 7 pe in commands ke baad `TTL cfg` kya dega? `SET cfg v1 EX 600`, phir `SET cfg v2`.
@options
- 600 ke aas-paas
- -2
- 0
- -1
@answer 4
@explain Plain `SET` purana TTL discard karta hai, toh key ab bina expiry ke hai: `TTL` -1. -2 ka matlab key hi nahi hai. TTL bachana ho toh `SET cfg v2 KEEPTTL`.
:::

::: quiz
@q `MULTI`, `INCR a`, `LPUSH a x`, `INCR b`, `EXEC` chalaya. `a` pehle se string "5" tha. Result kya hai?
@options
- Poora transaction rollback, `a` = 5 aur `b` nahi bana
- `INCR a` aur `INCR b` apply hue (`a` = 6, `b` = 1), `LPUSH` ne `WRONGTYPE` error diya
- `EXEC` `EXECABORT` deta hai kyunki `LPUSH` galat type pe hai
- Sirf `INCR a` chala; error ke baad baaki skip
@answer 2
@explain Redis transactions mein rollback nahi hai: runtime error (WRONGTYPE) sirf us command ka reply hai, baaki commands apply hote hain. `EXECABORT` sirf tab jab queue karte waqt hi error ho (syntax, unknown command).
:::

::: quiz
@q Redis Cluster mein kaunsa key pair guaranteed same hash slot mein hai?
@options
- `user:42:cart` aur `user:42:orders`
- `{user42}:cart` aur `{user42}:orders`
- `user{}:42:cart` aur `user{}:42:orders`
- `{user}{42}:cart` aur `{42}:orders`
@answer 2
@explain Sirf pehle `{` aur uske baad ke pehle `}` ke beech ka non-empty hissa hash hota hai: dono mein "user42". Option 1 mein poori keys hash hongi (alag). Option 3 mein `{}` khali hai, toh poori keys hash hongi. Option 4 mein pehli key ka tag "user" hai aur doosri ka "42".
:::

::: quiz
@q Client ko `-ASK 5061 10.0.1.12:6379` reply mila. Sahi behaviour kya hai?
@options
- Naye node pe `ASKING` bhejo, phir yahi command; slot map mat badlo
- Slot map update karo aur aage se slot 5061 ki saari requests naye node pe bhejo
- Thodi der wait karke purane node pe hi retry karo
- `CLUSTER RESET` karke poora topology dobara banao
@answer 1
@explain `ASK` slot migration ke dauran one-time redirect hai: ye key naye node pe ja chuki hai, par slot abhi officially purane node ka hai. Permanent move `MOVED` se signal hota hai, tab map update hota hai.
:::

::: quiz
@q AOF `appendfsync everysec` ke saath master crash hua. Typically kitna acknowledged data ja sakta hai (persistence ke hisaab se)?
@options
- Kuch nahi, AOF har write sync karta hai
- Last RDB snapshot ke baad ka sab
- Last AOF rewrite ke baad ka sab
- Lagbhag last 1 second ke writes
@answer 4
@explain `everysec` har second background thread pe `fsync` karta hai, toh ~1 s (worst case ~2 s) ke writes OS buffer mein ho sakte hain. Har write sync `always` mein hota hai. AOF rewrite sirf file compact karta hai, loss window se lena-dena nahi.
:::

::: quiz
@q Worker A ne `SET lock:job tokA NX PX 10000` se lock liya, 15 s ke GC pause mein chala gaya. Is beech B ne lock le liya. A jaag ke `DEL lock:job` karta hai. Kya hoga?
@options
- A ka `DEL` fail hoga kyunki lock uska nahi hai
- Redis A ko `-LOCKED` error dega
- B ka lock delete ho jaayega aur teesra worker bhi andar aa sakta hai
- Kuch nahi, kyunki lock already expire ho chuka tha
@answer 3
@explain Plain `DEL` value check nahi karta: jo bhi key hai use delete kar deta hai, aur ab woh B ka lock hai. Fix compare-and-delete (Lua `GET`==token phir `DEL`, ya `DELEX key IFEQ tokA`). Phir bhi A aur B dono ne critical section mein kaam kiya: uske liye fencing token chahiye.
:::

::: quiz
@q Order service events `PUBLISH` karti hai. Analytics consumer 5 minute down raha. Wapas aane pe use kya milega, aur kya use karna chahiye tha?
@options
- Kuch nahi milega; durable delivery ke liye Streams + consumer group (ya Kafka)
- Down time ke saare messages; pub/sub messages 24 ghante store karta hai
- Sirf aakhri message
- Saare messages, agar subscriber ne `PSUBSCRIBE` use kiya ho
@answer 1
@explain Pub/sub fire-and-forget hai: message sirf us waqt connected subscribers ko jaata hai, kahin store nahi hota. `PSUBSCRIBE` sirf pattern matching hai. Streams entries store karti hain aur group ka last-delivered ID yaad rakhti hain, toh consumer wahin se aage padhta hai.
:::

::: quiz
@q Sorted set mein 1 crore members hain. Kaunsa operation O(1) hai?
@options
- `ZSCORE lb player42`
- `ZREVRANK lb player42`
- `ZADD lb 500 player42`
- `ZRANGE lb 0 9 REV`
@answer 1
@explain Bade zset mein member → score hashtable bhi hota hai, toh `ZSCORE` O(1). `ZRANK`/`ZREVRANK` skiplist spans se O(log N), `ZADD` skiplist insert O(log N), `ZRANGE` O(log N + M).
:::

::: quiz
@q Spring Boot 4 app mein `spring-boot-starter-data-redis` add kiya, koi aur config nahi. Kaunsa client aur connection model milega?
@options
- Jedis, har request pe naya connection
- Jedis with `JedisPool`
- Lettuce, har thread ka apna connection
- Lettuce, ek thread-safe shared connection jo sab threads use karte hain
@answer 4
@explain Spring Boot ka default Redis client Lettuce hai (Netty-based, thread-safe), aur Spring Data Redis default se ek shared native connection use karta hai. Jedis opt-in hai (Lettuce exclude karke). Pooling Lettuce mein optional hai (`spring.data.redis.lettuce.pool.enabled`).
:::
