# Networking I: TCP/UDP & the TLS handshake

[hld-01](#/topic/hld-01) mein tumne DNS, HTTP aur TLS ka "bird's eye view" dekha tha. Interview mein SDE-2 pe sawaal ek level neeche jaate hain: "TIME_WAIT kya hai aur tumhari service ke ports kyun khatam ho gaye?", "CLOSE_WAIT badhte ja rahe hain, bug kahan hai?", "har request pe 40 ms extra kyun lag rahe hain?", "TLS 1.3 ka handshake message by message samjhao", "Java mein `PKIX path building failed` aaye toh kya karoge?". Ye chapter wahi neeche wala level hai: layers aur sockets, TCP ka header, handshake, state machine aur TIME_WAIT, reliability, flow control vs congestion control (cwnd ka simulation), Nagle aur delayed ACK, keepalive, UDP aur MTU, connection pooling ke numbers, phir TLS 1.3 ka poora handshake, ECDHE aur HKDF (RFC test vector ke saath), 0-RTT, post-quantum key exchange, certificates, mTLS, aur Java ka `SSLContext` + debugging. HTTP/1.1 vs 2 vs 3, DNS aur "URL type karke Enter" [misc-09](#/topic/misc-09) mein hain. Saare `java run` examples JDK 25 pe chalaye gaye hain.

## Layers: OSI vs TCP/IP, aur L4/L7 kahan baithte hain

Interviewer OSI ke 7 layers ratwane ke liye nahi poochta. Woh ye dekhta hai ki tum bata pao ki **kaun sa component kaunsi layer tak dekhta hai**, kyunki isi se debugging aur design decisions nikalte hain.

| OSI layer | TCP/IP model | Unit (PDU) | Examples | Kaun dekhta hai |
|---|---|---|---|---|
| 7 Application | Application | message | HTTP, gRPC, DNS, SMTP, Kafka protocol | L7 LB, API gateway, WAF, service mesh proxy |
| 6 Presentation | Application | | TLS (practically yahin), encoding | |
| 5 Session | Application | | | |
| 4 Transport | Transport | segment (TCP) / datagram (UDP) | TCP, UDP, QUIC (UDP ke upar) | L4 LB (AWS NLB), firewall, NAT, `iptables` |
| 3 Network | Internet | packet | IPv4, IPv6, ICMP | Router, VPC route table |
| 2 Data link | Link | frame | Ethernet, Wi-Fi, ARP | Switch |
| 1 Physical | Link | bits | Cable, radio | |

TCP/IP model real duniya ka model hai (4 layers); OSI vocabulary ke liye kaam aata hai ("L4 LB", "L7 routing"). TLS kis layer pe hai, is pe log ladte hain: practically woh TCP ke upar aur HTTP ke neeche baithta hai, toh "between 4 and 7" bolna safe hai.

### Encapsulation: ek HTTP request wire pe kaisa dikhta hai

Har layer apna header aage jodti hai:

```text
| Ethernet 14 B | IPv4 20 B | TCP 20-60 B | TLS record 5 B + ciphertext ... | Ethernet FCS 4 B |
                 <-------------------- IP packet, max 1500 B (MTU) ------------------->
                             <---------- TCP payload, max 1460 B (MSS) ---------->
```

- Ethernet ka **MTU** 1500 bytes hai (IP packet ka max size). IPv4 header 20 aur TCP header 20 hataao toh **MSS** (max segment size, TCP payload) = 1460. TCP timestamps option on ho (Linux pe default) toh 12 bytes aur jaate hain: 1448.
- UDP header sirf 8 bytes ka hai, isliye IPv4 pe bina fragmentation ke max UDP payload 1500 − 20 − 8 = 1472.

### L4 vs L7 load balancer

| | L4 (AWS NLB, kube-proxy, HAProxy TCP mode) | L7 (AWS ALB, Nginx, Envoy, Spring Cloud Gateway) |
|---|---|---|
| Kya dekhta hai | IP + port + protocol (5-tuple) | Poora HTTP: path, headers, cookies, body |
| Routing | Connection level: ek connection ek backend pe | Request level: same connection ki requests alag backends pe ja sakti hain |
| TLS | Passthrough (backend terminate kare) ya terminate | Terminate karta hai (decrypt kiye bina path kaise padhega?) |
| Cost | Bahut kam CPU, millions of connections | Parsing, TLS, buffering: zyada CPU |
| Kab | Non-HTTP (Kafka, DB, MQTT), extreme throughput, static IP chahiye | Path/host routing, canary, auth, retries, gRPC per-request balancing |

Detail aur algorithms [hld-05](#/topic/hld-05) mein. Yahan ka takeaway: **gRPC (HTTP/2) ke saath L4 LB lagaoge toh ek client ka saara traffic ek hi backend pe jaayega**, kyunki HTTP/2 ek long-lived connection pe sab multiplex karta hai aur L4 sirf connection balance karta hai. Ye classic production bug hai.

::: interview
"L4 aur L7 load balancer mein kya farak hai, aur gRPC ke liye kaunsa?" Model answer: "L4 sirf IP/port dekhta hai aur poora TCP connection ek backend ko de deta hai; fast hai, protocol-agnostic hai. L7 HTTP parse karta hai, isliye path/header routing, retries aur per-request balancing kar sakta hai, par TLS terminate karna padta hai aur CPU zyada lagta hai. gRPC HTTP/2 pe ek long-lived connection use karta hai, toh L4 pe saari RPCs ek pod pe chipak jaati hain. gRPC ke liye L7 (Envoy, ALB with gRPC) ya client-side load balancing chahiye."
:::

## IP addressing, NAT aur sockets: jitna zaroori hai

### Address ranges jo pehchaan ne chahiye

| Range | Kya hai | Kahan dikhta hai |
|---|---|---|
| `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16` | Private (RFC 1918) | VPC, office, ghar |
| `100.64.0.0/10` | Carrier-grade NAT (shared address space) | Mobile/ISP CGNAT, kuch Kubernetes CNIs |
| `127.0.0.0/8`, `::1` | Loopback | `localhost` |
| `169.254.0.0/16` | Link-local | Cloud metadata endpoint `169.254.169.254` |
| `192.0.2.0/24`, `198.51.100.0/24`, `203.0.113.0/24` | Documentation (RFC 5737) | Is chapter ke examples |
| `fc00::/7`, `fe80::/10` | IPv6 unique-local, link-local | |

CIDR ka refresher: `/n` matlab pehle n bits network ke, baaki host ke. `/24` = 2^8 = 256 addresses, `/20` = 4096, `/16` = 65,536. Subnet calculator aur AWS ke 5 reserved addresses [misc-04](#/topic/misc-04) mein hain.

### NAT: connection tracking table

[hld-01](#/topic/hld-01) mein NAT ka basic idea tha. Backend dev ke liye important part ye hai ki **NAT ek stateful table** hai: har outgoing connection ke liye `(private ip, private port, dest ip, dest port, proto) → (public ip, public port)` mapping. Teen practical consequences:

1. **Port exhaustion at NAT**: ek public IP ke paas ~64K ports hain. AWS NAT gateway ek unique destination (IP + port + protocol) ke liye ~55,000 simultaneous connections tak support karta hai; usse zyada pe `ErrorPortAllocation` metric badhta hai. Ek service jo har request pe naya connection kholti hai aur ek hi third-party API ko call karti hai, yahin atakti hai.
2. **Idle timeout**: NAT ya LB idle mapping ko kuch der baad bhool jaata hai (AWS NAT gateway ~350 s). Uske baad us connection pe bheja gaya packet RST paata hai ya drop hota hai. Isi se pooled connections pe random `Connection reset` aate hain (keepalive section dekho).
3. **Inbound nahi**: NAT ke peeche wali machine pe bahar se connection shuru nahi ho sakta. P2P apps (video calls) isliye STUN/TURN use karti hain, aur ye UDP pe hi aasaan hai.

### Socket, 4-tuple, 5-tuple aur ephemeral port

- **Socket** = OS ka ek endpoint object (file descriptor). Do tarah ke hain: **listening socket** (`ServerSocket`, sirf naye connections accept karta hai) aur **connected socket** (`accept()` se mila, ek specific client ke liye).
- Ek TCP connection **4-tuple** se uniquely pehchana jaata hai: `(src IP, src port, dst IP, dst port)`. Protocol bhi jod do toh **5-tuple** (firewalls, conntrack, L4 LB hashing ye use karte hain).
- Client side pe OS ek **ephemeral port** deta hai. Linux ka default range `32768–60999` (28,232 ports) hai (`net.ipv4.ip_local_port_range`), Windows/macOS ka `49152–65535`.

Isse ek classic interview question nikalta hai:

::: interview
"Server sirf port 443 pe hai. Woh 1 lakh clients ko ek saath kaise serve karta hai, ports toh 65K hi hain?" Model answer: "65K ki limit ek IP ke **local ports** ki hai, connections ki nahi. Server ka har connection 4-tuple se alag hai: dst IP aur port same hain, par client ka IP:port har connection ka alag hai. Toh server side pe ek hi port pe lakhs connections ho sakte hain; asli limits file descriptors (`ulimit -n`), memory (har socket ke buffers) aur CPU hain. Port exhaustion **client side** ki problem hai, jab ek client ek hi destination IP:port pe bahut saare connections khole."
:::

Linux pe live connections dekhne ka tareeka (`ss`, purane `netstat` ka replacement):

```bash
ss -tan                              # all TCP sockets, numeric
ss -tlnp                             # listening TCP sockets + owning process
ss -tan state time-wait | wc -l      # how many sockets sit in TIME_WAIT
ss -ti dst 198.51.100.20             # per-connection internals: rtt, cwnd, retransmits
```

```text
$ ss -ti dst 198.51.100.20
State  Recv-Q  Send-Q  Local Address:Port    Peer Address:Port
ESTAB  0       0       192.0.2.10:51544      198.51.100.20:443
	 cubic wscale:7,7 rto:244 rtt:40.3/1.2 ato:40 mss:1448 pmtu:1500 rcvmss:1448 advmss:1448 cwnd:10 bytes_sent:2609 bytes_acked:2609 bytes_received:6122 segs_out:14 segs_in:12 send 2.87Mbps lastsnd:5260 lastrcv:5220 lastack:5220 pacing_rate 5.75Mbps delivery_rate 1.1Mbps rcv_space:14480 minrtt:39.8
```

Is ek line mein is chapter ka aadha syllabus hai: congestion control algorithm (`cubic`), window scale (`wscale:7,7`), retransmission timeout (`rto:244` ms), smoothed RTT aur variance (`rtt:40.3/1.2`), delayed-ACK timeout (`ato:40`), MSS 1448 (timestamps ke saath), aur congestion window (`cwnd:10`, initial window). Aage har cheez samjhenge.

## TCP: header aur connection ka lifecycle

TCP ka promise: **reliable, ordered, byte stream** ek connection pe, dono directions mein. Iske liye har byte ko ek number milta hai (sequence number), aur receiver batata hai ki kahan tak sab mil gaya (ACK).

### Header ke fields jo kaam ke hain

| Field | Size | Kaam |
|---|---|---|
| Source / destination port | 16 + 16 bit | Kaunsa process (4-tuple ka half) |
| Sequence number | 32 bit | Is segment ke **pehle data byte** ka number |
| Acknowledgment number | 32 bit | **Agla byte jiski ummeed hai** (cumulative: isse pehle sab mil gaya) |
| Data offset | 4 bit | Header length (20–60 bytes, options ki wajah se) |
| Flags | 8 bit | `SYN` (start), `ACK`, `FIN` (main ne bhejna band kiya), `RST` (abort), `PSH`, `URG`, `ECE`/`CWR` (ECN) |
| Window | 16 bit | Receive window: "abhi itne bytes aur bhej sakte ho" (flow control) |
| Checksum | 16 bit | Header + data ki integrity |
| Options | 0–40 B | MSS, window scale, SACK-permitted / SACK blocks, timestamps |

16-bit window field max 65,535 bytes bata sakta hai, jo aaj ke networks ke liye bahut kam hai. Isliye **window scale** option (handshake mein negotiate) window ko 2^scale se multiply karta hai; `wscale:7` matlab ×128.

### 3-way handshake

```mermaid
sequenceDiagram
    participant C as Client 192.0.2.10:51544
    participant S as Server 198.51.100.20:443
    C->>S: SYN seq=1000, MSS=1460, wscale=7, SACK ok
    S->>C: SYN+ACK seq=5000 ack=1001
    C->>S: ACK seq=1001 ack=5001
    Note over C,S: ESTABLISHED, 1 RTT gaya
    C->>S: data seq=1001, 517 bytes
    S->>C: ACK ack=1518
    C->>S: FIN seq=1518
    S->>C: ACK ack=1519
    S->>C: FIN seq=5001
    C->>S: ACK ack=5002
```

1. **SYN**: client apna **initial sequence number (ISN)** bhejta hai, aur options (MSS, window scale, SACK, timestamps). ISN random hota hai (RFC 6528) taaki attacker kisi connection mein fake segment inject na kar sake.
2. **SYN+ACK**: server apna ISN bhejta hai aur `ack = client ISN + 1`. **SYN ek sequence number consume karta hai** (data na hote hue bhi), isliye +1.
3. **ACK**: client `ack = server ISN + 1`. Dono side ESTABLISHED. Client ACK ke saath hi data bhej sakta hai.

**3 hi kyun, 2 kyun nahi?** Dono directions ke ISN confirm hone chahiye: client ka ISN server ne ACK kiya (step 2), server ka ISN client ne ACK kiya (step 3). Do steps mein server ko pata hi nahi chalega ki uska SYN pahuncha ya nahi, aur network mein atka koi purana duplicate SYN server pe bekaar ka connection khol dega.

**Cost**: data bhejne se pehle 1 RTT. Mumbai se us-east-1 (~200 ms RTT) pe ye 200 ms sirf "hello" mein gaye, aur TLS ka ek RTT alag. Isi liye connection reuse itna important hai.

Real wire pe ye `tcpdump` mein aisa dikhta hai (client ka ClientHello yahan do segments mein gaya, kyunki post-quantum key share wala ClientHello ~1.7 KB ka hai, ek MSS se bada; TLS section dekho):

```text
$ sudo tcpdump -i eth0 -nn 'host 198.51.100.20 and port 443'
10:15:02.100112 IP 192.0.2.10.51544 > 198.51.100.20.443: Flags [S], seq 2851163021, win 64240, options [mss 1460,sackOK,TS val 1873201 ecr 0,nop,wscale 7], length 0
10:15:02.140398 IP 198.51.100.20.443 > 192.0.2.10.51544: Flags [S.], seq 940211377, ack 2851163022, win 65160, options [mss 1460,sackOK,TS val 3310045 ecr 1873201,nop,wscale 7], length 0
10:15:02.140455 IP 192.0.2.10.51544 > 198.51.100.20.443: Flags [.], ack 1, win 502, options [nop,nop,TS val 1873241 ecr 3310045], length 0
10:15:02.140790 IP 192.0.2.10.51544 > 198.51.100.20.443: Flags [.], seq 1:1449, ack 1, win 502, options [nop,nop,TS val 1873241 ecr 3310045], length 1448
10:15:02.140801 IP 192.0.2.10.51544 > 198.51.100.20.443: Flags [P.], seq 1449:1786, ack 1, win 502, options [nop,nop,TS val 1873241 ecr 3310045], length 337
...
10:15:07.402113 IP 192.0.2.10.51544 > 198.51.100.20.443: Flags [F.], seq 2610, ack 6123, win 501, options [nop,nop,TS val 1878503 ecr 3315262], length 0
10:15:07.442390 IP 198.51.100.20.443 > 192.0.2.10.51544: Flags [F.], seq 6123, ack 2611, win 509, options [nop,nop,TS val 3315304 ecr 1878503], length 0
10:15:07.442431 IP 192.0.2.10.51544 > 198.51.100.20.443: Flags [.], ack 6124, win 501, options [nop,nop,TS val 1878543 ecr 3315304], length 0
```

Padhna seekho:

- `[S]` = SYN, `[S.]` = SYN+ACK (`.` matlab ACK flag), `[P.]` = PSH+ACK (data), `[F.]` = FIN+ACK.
- Handshake ke baad tcpdump **relative** sequence numbers dikhata hai (`ack 1`, `seq 1:1449`), asli 32-bit numbers nahi. SYN aur SYN+ACK ke beech ka time (~40 ms) hi RTT hai.
- `win 502` scaled hai: 502 × 128 = 64,256 bytes. SYN mein `win 64240` unscaled hota hai, kyunki scaling handshake ke baad hi lagti hai.
- Close mein sirf **3 segments** dikhe: server ne apna ACK aur FIN ek hi segment mein bhej diya. "4-way close" logically 4 messages hai, wire pe aksar 3.

### 4-way close, half-close aur RST

TCP **full-duplex** hai: har direction alag se band hoti hai. `FIN` ka matlab hai "main aur nahi bhejunga", "main nahi sununga" nahi. Isliye close mein do FIN aur do ACK:

1. Client `close()` → FIN. Client ab FIN_WAIT_1.
2. Server ka kernel turant ACK karta hai. Server ab CLOSE_WAIT: **"peer ne band kar diya, ab app ki baari hai ki woh `close()` kare"**.
3. Server app `close()` karta hai → FIN. Server LAST_ACK.
4. Client ACK karta hai → client TIME_WAIT, server CLOSED.

**Half-close**: Java mein `socket.shutdownOutput()` sirf FIN bhejta hai, padhna chalu rehta hai. Protocol "request bhejo, EOF se batao ki request khatam, phir response padho" mein kaam aata hai.

**RST** (reset) graceful nahi, abort hai: koi TIME_WAIT nahi, buffered data gaya. Kab aata hai: band port pe SYN (Java: `ConnectException: Connection refused`), crash hua process, NAT/LB ne mapping bhool di aur purane connection pe packet aaya, ya app ne unread data ke saath socket close kiya. Java mein padhte waqt RST = `SocketException: Connection reset`.

### TCP state machine

```mermaid
stateDiagram-v2
    [*] --> CLOSED
    CLOSED --> LISTEN : server listen
    CLOSED --> SYN_SENT : client connect, send SYN
    LISTEN --> SYN_RECEIVED : recv SYN, send SYN+ACK
    SYN_SENT --> ESTABLISHED : recv SYN+ACK, send ACK
    SYN_RECEIVED --> ESTABLISHED : recv ACK
    ESTABLISHED --> FIN_WAIT_1 : close, send FIN
    ESTABLISHED --> CLOSE_WAIT : recv FIN, send ACK
    FIN_WAIT_1 --> FIN_WAIT_2 : recv ACK
    FIN_WAIT_1 --> CLOSING : recv FIN, send ACK
    FIN_WAIT_2 --> TIME_WAIT : recv FIN, send ACK
    CLOSING --> TIME_WAIT : recv ACK
    CLOSE_WAIT --> LAST_ACK : close, send FIN
    LAST_ACK --> CLOSED : recv ACK
    TIME_WAIT --> CLOSED : 2 MSL timeout
```

Left side (FIN_WAIT_1 → FIN_WAIT_2 → TIME_WAIT) **active closer** ka raasta hai: jo pehle `close()` kare. Right side (CLOSE_WAIT → LAST_ACK) **passive closer** ka. Neeche ek toy jo dono endpoints ko segments bhejwa ke states chalata hai: pehle normal open/close, phir **simultaneous close** (dono ne ek saath `close()` kiya, FINs raste mein cross ho gaye), jahan dono CLOSING se guzarte hain aur **dono** TIME_WAIT mein jaate hain.

```java run
import java.util.*;

public class Main {
    enum State { CLOSED, LISTEN, SYN_SENT, SYN_RECEIVED, ESTABLISHED,
                 FIN_WAIT_1, FIN_WAIT_2, CLOSING, TIME_WAIT, CLOSE_WAIT, LAST_ACK }

    record Segment(String from, String flags, long seq, long ack) {
        @Override public String toString() {
            return from + " sends " + flags + " seq=" + seq + (ack >= 0 ? " ack=" + ack : "");
        }
    }

    static final List<Segment> wire = new ArrayList<>();   // segments in flight, delivered in order

    static class Endpoint {
        final String name;
        State state = State.CLOSED;
        long sndNxt;      // next sequence number we will use
        long rcvNxt;      // next sequence number we expect from the peer (= the ack we send)

        Endpoint(String name, long iss) { this.name = name; this.sndNxt = iss; }

        void move(State next, String why) {
            System.out.printf("  %-6s %-12s -> %-12s %s%n", name, state, next, why);
            state = next;
        }

        void send(String flags) {
            wire.add(new Segment(name, flags, sndNxt, flags.contains("ACK") ? rcvNxt : -1));
            if (flags.contains("SYN") || flags.contains("FIN")) sndNxt++;   // SYN and FIN use one seq number
        }

        void listen()  { move(State.LISTEN, "(app called listen)"); }
        void connect() { send("SYN"); move(State.SYN_SENT, "(app called connect, SYN sent)"); }

        void close() {
            if (state == State.ESTABLISHED) { send("FIN+ACK"); move(State.FIN_WAIT_1, "(app called close, FIN sent)"); }
            else if (state == State.CLOSE_WAIT) { send("FIN+ACK"); move(State.LAST_ACK, "(app called close, FIN sent)"); }
            else throw new IllegalStateException(name + " cannot close in " + state);
        }

        void receive(Segment s) {
            boolean syn = s.flags().contains("SYN"), fin = s.flags().contains("FIN"), ack = s.flags().contains("ACK");
            boolean ourFinAcked = ack && s.ack() == sndNxt;
            switch (state) {
                case LISTEN -> {
                    if (syn) { rcvNxt = s.seq() + 1; send("SYN+ACK"); move(State.SYN_RECEIVED, "(SYN+ACK sent)"); }
                }
                case SYN_SENT -> {
                    if (syn && ack) { rcvNxt = s.seq() + 1; send("ACK"); move(State.ESTABLISHED, "(ACK sent)"); }
                }
                case SYN_RECEIVED -> { if (ack) move(State.ESTABLISHED, "(our SYN was ACKed)"); }
                case ESTABLISHED -> {
                    if (fin) { rcvNxt = s.seq() + 1; send("ACK"); move(State.CLOSE_WAIT, "(ACK sent, waiting for app to close)"); }
                }
                case FIN_WAIT_1 -> {
                    if (fin) { rcvNxt = s.seq() + 1; send("ACK"); }
                    if (fin && ourFinAcked) move(State.TIME_WAIT, "(peer FIN + ACK of ours)");
                    else if (fin) move(State.CLOSING, "(peer FIN crossed ours, ACK sent)");
                    else if (ourFinAcked) move(State.FIN_WAIT_2, "(our FIN ACKed, peer still open)");
                }
                case FIN_WAIT_2 -> {
                    if (fin) { rcvNxt = s.seq() + 1; send("ACK"); move(State.TIME_WAIT, "(ACK sent, 2*MSL timer started)"); }
                }
                case CLOSING -> { if (ourFinAcked) move(State.TIME_WAIT, "(our FIN ACKed, 2*MSL timer started)"); }
                case LAST_ACK -> { if (ourFinAcked) move(State.CLOSED, "(our FIN ACKed, socket freed)"); }
                default -> { }
            }
        }

        void timerFires() { if (state == State.TIME_WAIT) move(State.CLOSED, "(2*MSL timer fired)"); }
    }

    static void deliver(Endpoint a, Endpoint b) {
        List<Segment> batch = new ArrayList<>(wire);   // everything sent so far is in flight together
        wire.clear();
        for (Segment s : batch) System.out.println("  wire: " + s);
        for (Segment s : batch) (s.from().equals(a.name) ? b : a).receive(s);
    }

    public static void main(String[] args) {
        System.out.println("== Scenario 1: open, client closes first ==");
        Endpoint client = new Endpoint("client", 1000), server = new Endpoint("server", 5000);
        server.listen();
        client.connect();
        deliver(client, server);   // SYN
        deliver(client, server);   // SYN+ACK
        deliver(client, server);   // ACK
        client.close();
        deliver(client, server);   // FIN
        deliver(client, server);   // ACK of FIN
        server.close();
        deliver(client, server);   // server FIN
        deliver(client, server);   // last ACK
        client.timerFires();

        System.out.println("== Scenario 2: simultaneous close ==");
        Endpoint a = new Endpoint("a", 300), b = new Endpoint("b", 700);
        b.listen();
        a.connect();
        deliver(a, b); deliver(a, b); deliver(a, b);
        a.close();
        b.close();                 // both FINs are on the wire at the same time
        deliver(a, b);             // FINs cross
        deliver(a, b);             // the two ACKs cross
        a.timerFires();
        b.timerFires();
    }
}
```

```output
== Scenario 1: open, client closes first ==
  server CLOSED       -> LISTEN       (app called listen)
  client CLOSED       -> SYN_SENT     (app called connect, SYN sent)
  wire: client sends SYN seq=1000
  server LISTEN       -> SYN_RECEIVED (SYN+ACK sent)
  wire: server sends SYN+ACK seq=5000 ack=1001
  client SYN_SENT     -> ESTABLISHED  (ACK sent)
  wire: client sends ACK seq=1001 ack=5001
  server SYN_RECEIVED -> ESTABLISHED  (our SYN was ACKed)
  client ESTABLISHED  -> FIN_WAIT_1   (app called close, FIN sent)
  wire: client sends FIN+ACK seq=1001 ack=5001
  server ESTABLISHED  -> CLOSE_WAIT   (ACK sent, waiting for app to close)
  wire: server sends ACK seq=5001 ack=1002
  client FIN_WAIT_1   -> FIN_WAIT_2   (our FIN ACKed, peer still open)
  server CLOSE_WAIT   -> LAST_ACK     (app called close, FIN sent)
  wire: server sends FIN+ACK seq=5001 ack=1002
  client FIN_WAIT_2   -> TIME_WAIT    (ACK sent, 2*MSL timer started)
  wire: client sends ACK seq=1002 ack=5002
  server LAST_ACK     -> CLOSED       (our FIN ACKed, socket freed)
  client TIME_WAIT    -> CLOSED       (2*MSL timer fired)
== Scenario 2: simultaneous close ==
  b      CLOSED       -> LISTEN       (app called listen)
  a      CLOSED       -> SYN_SENT     (app called connect, SYN sent)
  wire: a sends SYN seq=300
  b      LISTEN       -> SYN_RECEIVED (SYN+ACK sent)
  wire: b sends SYN+ACK seq=700 ack=301
  a      SYN_SENT     -> ESTABLISHED  (ACK sent)
  wire: a sends ACK seq=301 ack=701
  b      SYN_RECEIVED -> ESTABLISHED  (our SYN was ACKed)
  a      ESTABLISHED  -> FIN_WAIT_1   (app called close, FIN sent)
  b      ESTABLISHED  -> FIN_WAIT_1   (app called close, FIN sent)
  wire: a sends FIN+ACK seq=301 ack=701
  wire: b sends FIN+ACK seq=701 ack=301
  b      FIN_WAIT_1   -> CLOSING      (peer FIN crossed ours, ACK sent)
  a      FIN_WAIT_1   -> CLOSING      (peer FIN crossed ours, ACK sent)
  wire: b sends ACK seq=702 ack=302
  wire: a sends ACK seq=302 ack=702
  a      CLOSING      -> TIME_WAIT    (our FIN ACKed, 2*MSL timer started)
  b      CLOSING      -> TIME_WAIT    (our FIN ACKed, 2*MSL timer started)
  a      TIME_WAIT    -> CLOSED       (2*MSL timer fired)
  b      TIME_WAIT    -> CLOSED       (2*MSL timer fired)
```

Ye output kya dikhata hai:

- **Sequence numbers ka hisaab**: client ISN 1000, SYN ne ek number khaaya, toh server ka `ack=1001`. Client ka FIN `seq=1001` pe gaya (beech mein data nahi bheja) aur FIN ne bhi ek number khaaya, toh server ne `ack=1002` kiya. Server ka FIN `seq=5001`, uska ACK `5002`.
- **CLOSE_WAIT tab tak rehta hai jab tak app `close()` na kare.** Kernel FIN ka ACK khud kar deta hai, par apna FIN tabhi jaata hai jab tumhara code socket band kare. Production mein hazaaron CLOSE_WAIT = tumhari app sockets leak kar rahi hai (Trap 2).
- Scenario 2 mein dono ke FIN ka `ack` peer ke FIN ko cover nahi karta (`a` ne `ack=701` bheja, jabki `b` ka FIN 701 pe hai aur use cover karne ke liye 702 chahiye), isliye dono FIN_WAIT_1 se seedha **CLOSING** jaate hain, aur ACKs aane pe **dono** TIME_WAIT. Simultaneous close rare hai, par state machine ka ye branch interview mein poocha jaata hai.

### TIME_WAIT: kyun hai, kitni der, kisko milta hai

Jo side **pehle close karti hai** (active closer), woh aakhri ACK bhejne ke baad **TIME_WAIT** mein 2 × MSL (Maximum Segment Lifetime) rukti hai. Linux pe ye fixed **60 seconds** hai (kernel constant, sysctl se nahi badalta). Do wajah:

1. **Aakhri ACK kho jaaye toh**: peer (LAST_ACK mein) apna FIN dobara bhejega. Agar humne state bhula di hoti, toh us FIN ka jawab RST hota aur peer ko lagta ki close graceful nahi hua. TIME_WAIT mein hum dobara ACK kar dete hain.
2. **Purane duplicate segments mar jaayein**: network mein atka koi purana segment baad mein pahunche aur tab tak **same 4-tuple** ka naya connection ban chuka ho, toh woh segment naye connection ke data mein ghus sakta hai. 2 × MSL ruk ke ensure hota hai ki purane connection ka har segment expire ho chuka hai.

TIME_WAIT khud bug nahi hai, ye TCP ka safety feature hai. Problem tab hoti hai jab **ek client ek hi destination ko bahut tezi se naye connections** khole aur band kare:

- Har closed connection ek local port 60 s ke liye "reserve" karta hai (us destination ke liye).
- 28,232 ports / 60 s ≈ **470 naye connections per second** ek destination IP:port ke liye. Usse zyada pe `connect()` fail: Linux error `EADDRNOTAVAIL` ("Cannot assign requested address").
- Ye classic hota hai: bina pooling ke HTTP client, ya load test tool jo har request pe naya connection khole, ya ek reverse proxy jo upstream ke saath keep-alive na kare.

```text
$ ss -tan | awk 'NR>1 {print $1}' | sort | uniq -c | sort -rn
  28190 TIME-WAIT
    212 ESTAB
     14 LISTEN
      3 SYN-SENT
```

Fixes, best se worst:

| Fix | Kya karta hai | Note |
|---|---|---|
| **Connection pooling / keep-alive** | Connections reuse, close hi kam hote hain | Asli fix. HTTP client pool, HikariCP, Lettuce |
| Server ko pehle close karne do | TIME_WAIT server pe jaata hai, jahan har client ka 4-tuple alag hai | HTTP/1.1 mein server `Connection: close` bheje |
| `net.ipv4.tcp_tw_reuse=1` | Outgoing connection ke liye TIME_WAIT port reuse, agar timestamps se safe ho | Linux default `2` = sirf loopback ke liye |
| Port range badhao, zyada source IPs | Zyada ports | Sirf time khareedta hai |
| `SO_LINGER` 0 se close | FIN ki jagah RST, TIME_WAIT hi nahi | Hack: data loss aur peer pe errors |

`tcp_tw_recycle` naam ki ek purani setting thi jo NAT ke peeche clients ko tod deti thi; Linux 4.12 mein hata di gayi. Koi blog ye suggest kare toh samajh jao blog purana hai.

::: warn
`SO_REUSEADDR` alag cheez hai: ye **server** ko restart ke baad turant usi port pe `bind` karne deta hai jab purane connections abhi TIME_WAIT mein hon ("Address already in use" se bachne ke liye). Tomcat aur Netty apne server sockets pe ise on karte hain, aur Java ka `ServerSocket` bhi Linux/macOS pe aam taur pe.  Ye client ke ephemeral port exhaustion ka fix nahi hai.
:::

### SYN backlog, accept queue aur SYN flood

Server pe har listening socket ki do queues hoti hain:

1. **SYN queue** (incomplete): SYN aaya, SYN+ACK gaya, ACK ka intezaar (SYN_RECEIVED).
2. **Accept queue** (complete): handshake poora, par app ne abhi `accept()` nahi kiya. Size = `listen(backlog)` ka backlog, capped by `net.core.somaxconn` (Linux 5.4 se default 4096).

Java mein `new ServerSocket(port, backlog)`; Spring Boot Tomcat mein `server.tomcat.accept-count` (default 100). Saare worker threads busy hon aur accept queue bhar jaaye, toh naye SYN/ACK drop hote hain aur client ko connect timeout ya bahut slow connect dikhta hai, jabki server "up" hai.

```text
$ ss -ltn 'sport = :8080'
State   Recv-Q  Send-Q  Local Address:Port  Peer Address:Port
LISTEN  101     100     *:8080              *:*
```

LISTEN socket ke liye `Recv-Q` = accept queue mein abhi kitne connections hain, `Send-Q` = backlog limit. 101 / 100 matlab queue full hai (Linux backlog + 1 tak allow karta hai): app `accept()` itni tez nahi kar pa rahi. `nstat -az TcpExtListenOverflows` ka counter badhta dikhega.

**SYN flood**: attacker spoofed IPs se lakhs SYN bhejta hai, SYN queue bhar jaati hai aur asli clients ka connection nahi banta. **SYN cookies** (`net.ipv4.tcp_syncookies=1`, Linux default on) defense hai: queue full hone pe server state store hi nahi karta, balki connection ki info (4-tuple, MSS, time) ko ek hash ke roop mein apne ISN mein encode kar deta hai. Asli client ka ACK `ack = ISN + 1` laata hai, server use verify karke connection bana leta hai. Spoofed IP waala kabhi ACK nahi bhejta, toh kuch store nahi hua. Bade attacks pe defense network edge pe hota hai (AWS Shield, Cloudflare).

## TCP reliability: sequence numbers, ACKs aur retransmission

### Cumulative ACK, duplicate ACK aur SACK

Har byte ka number hai. Receiver `ack = N` bhejta hai matlab "N se pehle ke saare bytes mil gaye, ab N chahiye". Maan lo segments 1, 2, 3, 4, 5 bheje (har ek 1000 bytes) aur segment 2 kho gaya:

| Receiver ko mila | ACK bheja | Matlab |
|---|---|---|
| seg 1 (bytes 1–1000) | 1001 | sab theek |
| seg 3 (2001–3000) | 1001 | duplicate ACK #1: "1001 abhi bhi chahiye" |
| seg 4 (3001–4000) | 1001 | duplicate ACK #2 |
| seg 5 (4001–5000) | 1001 | duplicate ACK #3 → sender **fast retransmit** karta hai seg 2 |
| seg 2 (retransmit) | 5001 | gap bhar gaya, ek jump mein 5001 |

- **Fast retransmit**: 3 duplicate ACKs = "ek segment kho gaya, baaki pahunch rahe hain". Sender timeout ka wait kiye bina turant resend karta hai.
- **SACK** (selective ACK, handshake mein negotiate): receiver batata hai "1001 chahiye, par 2001–5000 mere paas hai". Sender sirf missing hole bhejta hai, sab kuch dobara nahi. Linux pe default on.
- Segments 3, 4, 5 receiver ke buffer mein pade hain par **app ko nahi diye ja sakte**, kyunki TCP ordered byte stream ka promise karta hai. Ye **TCP-level head-of-line blocking** hai: ek lost packet uske peeche ka sab rok deta hai. HTTP/2 ke saath ye kyun dard deta hai aur QUIC ise kaise hatata hai, [misc-09](#/topic/misc-09) mein.

### Retransmission timeout (RTO)

Agar dup ACKs bhi na aayein (jaise aakhri segment hi kho gaya, ya poora network gaya), toh **RTO** timer fire hota hai. RTO RTT ke measurements se banta hai (RFC 6298): smoothed RTT (SRTT) aur uska variance (RTTVAR), `RTO = SRTT + 4 × RTTVAR`. RFC minimum 1 s kehta hai, Linux 200 ms use karta hai (upar `ss` mein `rto:244`). Har consecutive timeout pe RTO **double** (exponential backoff).

Connect pe bhi yahi: SYN ka jawab na aaye toh Linux `tcp_syn_retries` (default 6) baar retry karta hai: 1 + 2 + 4 + 8 + 16 + 32 + 64 = **~127 seconds** baad `connect()` fail. Isliye Java mein **hamesha connect timeout aur read timeout set karo** (`socket.connect(addr, 2000)`, `HttpClient.Builder.connectTimeout`, `HttpRequest.Builder.timeout`). Default "infinite" read timeout wala thread ek dead peer pe hamesha ke liye atak sakta hai.

### TCP byte stream hai, messages nahi

TCP message boundaries **preserve nahi karta**. Tumne do baar `write("AB")` aur `write("CD")` kiya, receiver ek `read()` mein `"ABCD"` pa sakta hai, ya `"A"` phir `"BCD"`. Isliye har TCP protocol framing khud karta hai: newline (Redis inline, SMTP), length prefix (Kafka, gRPC message, TLS record), ya header (HTTP `Content-Length` / chunked). UDP mein ek `receive()` = ek poora datagram, boundaries bachti hain.

## Flow control vs congestion control

Dono "kitna bhejun" ka jawab dete hain, par alag cheez se bachaate hain:

| | Flow control | Congestion control |
|---|---|---|
| Kisko bachata hai | **Receiver** ko (uska buffer na bhare) | **Network** ko (routers ke queues na bharein) |
| Signal | Receiver ka advertised window (`rwnd`, header mein) | Packet loss, RTT badhna, ECN marks (sender khud andaaza lagata hai) |
| Variable | `rwnd` | `cwnd` (congestion window, sender ke paas) |
| Kaun decide karta hai | Receiver | Sender ka algorithm (CUBIC, BBR) |

Sender ek waqt mein **`min(cwnd, rwnd)`** bytes unacknowledged rakh sakta hai.

### Flow control aur bandwidth-delay product

Receiver har ACK mein `window` bhejta hai: "mere buffer mein itni jagah hai". App dheere padhe toh window chhota hota jaata hai, aur 0 hone pe (**zero window**) sender ruk jaata hai aur beech beech mein "window probe" bhejta hai.

Ek link ko poora bharne ke liye pipe mein **bandwidth × RTT** (bandwidth-delay product, BDP) jitna data hona chahiye. 1 Gbit/s × 100 ms = 12.5 MB. Window scaling ke bina max window 64 KB hai, toh 100 ms RTT pe throughput ~5.2 Mbit/s pe atak jaata hai, link kitna bhi bada ho (neeche ke numbers wale program mein ye calculation hai). Linux receive buffer ko auto-tune karta hai (`tcp_rmem`); `SO_RCVBUF` manually set karne se auto-tuning band ho jaati hai, isliye bina measure kiye mat chhuo.

### Congestion control: slow start, AIMD, fast recovery

Sender ko network ki capacity nahi pata, toh woh probe karta hai:

1. **Slow start**: `cwnd` chhota shuru (Linux pe 10 segments, RFC 6928) aur **har RTT pe double** (har ACK pe +1 MSS). Naam "slow" hai par growth exponential hai.
2. **ssthresh** (slow start threshold) pe pahunchne ke baad **congestion avoidance**: har RTT pe sirf +1 MSS (additive increase).
3. **Loss via 3 dup ACKs** (halka congestion, packets abhi bhi ja rahe hain): `ssthresh = cwnd / 2`, `cwnd = ssthresh` (multiplicative decrease) aur seedha congestion avoidance. Ye **fast recovery** hai (Reno).
4. **Loss via timeout** (serious: kuch bhi nahi pahunch raha): `ssthresh = cwnd / 2`, `cwnd = 1` aur dobara slow start.

Ye **AIMD** (additive increase, multiplicative decrease) hai, aur isi se ek link share kar rahe kai flows dheere dheere fair share pe aa jaate hain. Simulation (textbook Reno, cwnd segments mein, ek line per RTT; textbook ki tarah `cwnd = 1` se shuru):

```java run
import java.util.*;

public class Main {
    // Textbook TCP Reno, counted in MSS-sized segments, one line per RTT.
    public static void main(String[] args) {
        int cwnd = 1;            // textbook start; real Linux starts at 10 segments (RFC 6928)
        int ssthresh = 16;
        Map<Integer, String> lossAt = Map.of(9, "3 dup ACKs", 13, "timeout");
        long totalSent = 0;

        System.out.println("RTT  cwnd  ssthresh  phase                 event");
        for (int rtt = 1; rtt <= 18; rtt++) {
            String phase = cwnd < ssthresh ? "slow start" : "congestion avoidance";
            String event = lossAt.getOrDefault(rtt, "");
            System.out.printf("%3d  %4d  %8d  %-20s  %-10s  %s%n",
                    rtt, cwnd, ssthresh, phase, event, "#".repeat(cwnd));
            totalSent += cwnd;

            if (event.equals("3 dup ACKs")) {          // fast retransmit + fast recovery
                ssthresh = Math.max(cwnd / 2, 2);
                cwnd = ssthresh;                       // halve, skip slow start
            } else if (event.equals("timeout")) {      // RTO fired: assume the worst
                ssthresh = Math.max(cwnd / 2, 2);
                cwnd = 1;                              // back to slow start
            } else if (cwnd < ssthresh) {
                cwnd = Math.min(cwnd * 2, ssthresh);   // exponential growth, capped at ssthresh
            } else {
                cwnd += 1;                             // additive increase: +1 MSS per RTT
            }
        }
        System.out.println("segments sent in 18 RTTs: " + totalSent);
    }
}
```

```output
RTT  cwnd  ssthresh  phase                 event
  1     1        16  slow start                        #
  2     2        16  slow start                        ##
  3     4        16  slow start                        ####
  4     8        16  slow start                        ########
  5    16        16  congestion avoidance              ################
  6    17        16  congestion avoidance              #################
  7    18        16  congestion avoidance              ##################
  8    19        16  congestion avoidance              ###################
  9    20        16  congestion avoidance  3 dup ACKs  ####################
 10    10        10  congestion avoidance              ##########
 11    11        10  congestion avoidance              ###########
 12    12        10  congestion avoidance              ############
 13    13        10  congestion avoidance  timeout     #############
 14     1         6  slow start                        #
 15     2         6  slow start                        ##
 16     4         6  slow start                        ####
 17     6         6  congestion avoidance              ######
 18     7         6  congestion avoidance              #######
segments sent in 18 RTTs: 171
```

Ye output kya dikhata hai:

- RTT 1–5: 1, 2, 4, 8, 16, har RTT double. 16 = ssthresh, toh RTT 6 se +1 wali linear growth.
- RTT 9 pe 3 dup ACKs: `ssthresh = 20 / 2 = 10`, `cwnd = 10`. Slow start nahi hua, seedha linear (fast recovery). Ye "sawtooth" pattern hai.
- RTT 13 pe timeout: `ssthresh = 13 / 2 = 6`, `cwnd = 1`. RTT 16 pe doubling 4 → 8 ki jagah 6 pe cap hui (`min(2 × cwnd, ssthresh)`), phir linear.
- Total 171 segments. Timeout kitna mehenga hai dekho: RTT 14–16 mein sirf 7 segments gaye, jabki RTT 13 akele mein 13.

**Practical lesson**: naya connection slow start se shuru hota hai, toh fresh connection pe bada response kai RTTs leta hai, jabki warm (pooled) connection ka `cwnd` pehle se bada hota hai. Linux idle connection ka cwnd bhi kuch der baad reset karta hai (`tcp_slow_start_after_idle`, default on). Connection reuse ka ek aur fayda.

### CUBIC vs BBR

| | CUBIC | BBR |
|---|---|---|
| Model | **Loss-based**: loss = congestion | **Model-based**: bottleneck bandwidth aur min RTT measure karke usi rate pe bhejta hai |
| Growth | Loss ke baad cubic function se window badhata hai (Reno se tez recovery on high-BDP links) | Pacing rate ≈ estimated bandwidth, cwnd ≈ 2 × BDP |
| Strength | Default, fair, sab jagah tested | Lossy links (mobile, long distance) pe bahut behtar, buffers kam bharta hai (kam latency) |
| Weakness | Bade buffers bhar deta hai ("bufferbloat"), random loss pe bekaar backoff | v1 CUBIC flows ke saath unfair ho sakta hai |
| Status (Dec 2026) | **Linux ka default** | Mainline Linux ka `tcp_bbr` abhi bhi **BBRv1**; BBRv3 Google ke out-of-tree branch aur IETF draft mein |

```bash
sysctl net.ipv4.tcp_congestion_control             # usually: cubic
sysctl net.ipv4.tcp_available_congestion_control
sudo sysctl -w net.ipv4.tcp_congestion_control=bbr  # needs the tcp_bbr module; often paired with the fq qdisc
```

Interview mein itna kaafi hai: "Linux default CUBIC hai, loss-based. BBR bandwidth aur RTT ka model banata hai, lossy aur long-haul links pe better throughput aur kam queueing deta hai; Google ne apne servers pe ise use kiya. Congestion control **sender side** ka decision hai, toh server ka algorithm download speed decide karta hai." QUIC userspace mein chalta hai, toh har QUIC stack apna congestion control khud choose karta hai.

## Nagle, delayed ACK aur `TCP_NODELAY`

Do achhi optimizations jo saath milke latency bug banati hain:

- **Nagle's algorithm** (sender): agar pehle bheja hua data abhi unACKed hai, toh naya **chhota** segment (MSS se kam) mat bhejo, jama karte raho jab tak ACK na aaye ya poora MSS na ban jaaye. Telnet ke zamane ka idea: har keystroke pe 41-byte packet na jaaye.
- **Delayed ACK** (receiver): har segment ka turant ACK mat bhejo, thoda ruko (Linux ~40 ms, kuch OS 200 ms tak) taaki ACK response data ke saath chale ya do segments ka ek ACK jaaye.

Ab ek client socho jo request ko do `write()` mein bhejta hai (pehle header, phir body) aur phir response ka wait karta hai:

```mermaid
sequenceDiagram
    participant C as Client (Nagle on)
    participant S as Server (delayed ACK)
    C->>S: write 1 - header, 200 bytes
    Note over C: write 2 - body ready, par Nagle roke hue hai, header unACKed hai
    Note over S: Request adhoori hai, response nahi bana sakta. ACK delay ho raha hai
    S-->>C: ~40 ms baad delayed ACK
    C->>S: write 2 - body, 300 bytes
    S->>C: response
```

Dono ek doosre ka wait kar rahe hain, aur har request pe ~40 ms (ya 200 ms) ka extra delay aata hai. Symptom: "localhost pe 0.1 ms, production pe har call exactly ~40 ms". Fix:

1. **`TCP_NODELAY`** (Nagle band): Java mein `socket.setTcpNoDelay(true)`. Netty-based clients aur zyada tar DB/cache drivers ise default on rakhte hain; apne client ka doc check karo.
2. Ya behtar: **ek hi `write()` mein poora message** bhejo (`BufferedOutputStream` + `flush()` ek baar). Nagle se ladne ki zaroorat hi nahi padti.

::: interview
"Hamari service ke p50 latency mein har call pe ~40 ms kyun dikh raha hai?" Model answer: "Ek strong suspect Nagle + delayed ACK interaction hai: client request ko do writes mein bhej raha hai, Nagle doosra chhota write tab tak rokta hai jab tak pehle ka ACK na aaye, aur server delayed ACK ki wajah se 40 ms baad ACK karta hai. `tcpdump` mein ye exactly 40 ms ka gap dikhega. Fix: `TCP_NODELAY` on karo, ya poora request ek buffered write mein bhejo."
:::

## Keepalive: TCP keepalive vs HTTP keep-alive

Naam same hai, cheez alag:

| | TCP keepalive | HTTP keep-alive (persistent connection) |
|---|---|---|
| Layer | TCP (kernel) | HTTP (application) |
| Kaam | Idle connection pe probe bhejke check karna ki peer zinda hai | Ek connection pe kai requests, har request pe naya connection nahi |
| Default | Off; on ho toh Linux pe **2 ghante** idle ke baad probes (`tcp_keepalive_time=7200`, 75 s interval, 9 probes) | HTTP/1.1 mein default on |
| Java | `socket.setKeepAlive(true)`, fine tuning `jdk.net.ExtendedSocketOptions.TCP_KEEPIDLE` | HTTP client ka connection pool |

**Production problem**: tumhare pool mein ek idle connection pada hai. Beech mein NAT gateway (~350 s), AWS ALB (default 60 s idle timeout) ya koi firewall ne us connection ki entry chupchaap hata di. Ab pool use connection deta hai, tum request bhejte ho, aur jawab mein **RST** ya kuch nahi: `SocketException: Connection reset` ya read timeout. Defaults (2 ghante keepalive) is middlebox timeout se bahut lambe hain.

Fixes:

- Pool ka **idle timeout / max lifetime beech ke sabse chhote idle timeout se kam** rakho. HikariCP mein `maxLifetime` DB/infra ke timeout se kuch seconds kam rakhne ki salah isi wajah se hai ([spring-10](#/topic/spring-10)).
- Long-lived connections (DB, Kafka, gRPC) pe TCP keepalive ya application-level ping (gRPC keepalive, Redis `PING`) idle timeout se chhota.
- Idempotent requests pe stale-connection error ke baad ek retry.

```java
import java.io.IOException;
import java.net.*;
import jdk.net.ExtendedSocketOptions;

public class TunedSocket {
    static Socket open(String host, int port) throws IOException {
        Socket s = new Socket();
        s.setTcpNoDelay(true);                                    // no Nagle for request/response traffic
        s.setKeepAlive(true);                                     // turn on TCP keepalive probes ...
        s.setOption(ExtendedSocketOptions.TCP_KEEPIDLE, 60);      // ... after 60 s idle (Linux/macOS)
        s.setOption(ExtendedSocketOptions.TCP_KEEPINTERVAL, 10);  // then every 10 s
        s.setOption(ExtendedSocketOptions.TCP_KEEPCOUNT, 3);      // give up after 3 missed probes
        s.connect(new InetSocketAddress(host, port), 2_000);      // connect timeout: never wait ~127 s
        s.setSoTimeout(5_000);                                    // read timeout: never block forever
        return s;
    }
}
```

## UDP: jab TCP ki guarantees nahi chahiye

UDP IP ke upar bas ports aur checksum jodta hai. Header 8 bytes: source port, destination port, length, checksum. Na connection, na handshake, na ordering, na retransmission, na flow/congestion control.

Fir kyun use karein? Kyunki **kabhi kabhi TCP ki guarantees nuksaan karti hain**:

| Use case | UDP kyun |
|---|---|
| DNS | Ek chhota sawaal, ek chhota jawab. Handshake ka RTT bachao; jawab na aaye toh client khud retry kare |
| Voice/video call, live streaming, games | 200 ms purana audio packet retransmit hoke aaye toh bekaar hai. Naya data purane se zyada important |
| QUIC / HTTP/3 | Reliability aur streams userspace mein, TCP ke HOL blocking aur kernel ki rigidity ke bina ([misc-09](#/topic/misc-09)) |
| Metrics (StatsD), syslog, NTP, DHCP | Fire and forget, ek-aadh packet gaya toh chalega |
| Multicast/broadcast | TCP point-to-point hai |

"UDP unreliable hai" ka sahi matlab: **UDP reliability ka kaam application pe chhodta hai**. QUIC, DNS retries, game netcode (sequence numbers + sirf zaroori cheezon ka resend) sab reliability khud banate hain, apni zaroorat ke hisaab se.

### MTU, fragmentation aur MTU blackhole

- IP packet MTU (Ethernet 1500) se bada ho toh **fragment** hota hai. Ek fragment bhi kho jaaye toh poora datagram gaya, aur kai firewalls fragments drop karte hain. IPv6 mein routers fragment karte hi nahi.
- TCP MSS negotiate karke fragmentation se bachta hai. **Path MTU discovery**: packet pe "Don't Fragment" bit lagao; beech ka link chhota ho toh router ICMP "fragmentation needed / packet too big" bhejta hai aur sender size chhota karta hai.
- **MTU blackhole**: kisi firewall ne saare ICMP block kar diye. Ab bade packets chupchaap drop hote hain aur sender ko pata hi nahi chalta. Symptom bahut ajeeb hota hai: TCP handshake ho jaata hai (chhote packets), chhote requests chalte hain, par **bada response ya TLS certificate wala packet hang** ho jaata hai. VPN, tunnels aur overlay networks (jinka MTU 1500 se kam hai) pe common. Fix: ICMP "packet too big" allow karo, ya router pe **MSS clamping**.
- UDP apps ko ye khud sambhalna padta hai: DNS EDNS0 ke liye ~1232 bytes buffer recommended hai, aur QUIC har packet kam se kam 1200 bytes ka maan ke chalta hai (IPv6 ka minimum MTU 1280 hai).

### Localhost pe asli TCP aur UDP

Ab ek real program: `ServerSocket(0)` (OS free port deta hai) pe ek echo server, uske saath asli TCP handshake, ek connection pe do messages, band port pe connect (RST), aur UDP ping/pong. Output deterministic hai kyunki sirf payload aur booleans print ho rahe hain.

```java run
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;

public class Main {
    public static void main(String[] args) throws Exception {
        InetAddress lo = InetAddress.getLoopbackAddress();

        // ---- TCP: a real 3-way handshake on localhost ----
        try (ServerSocket server = new ServerSocket(0, 50, lo)) {      // port 0 = let the OS pick a free port
            int port = server.getLocalPort();
            Thread echo = new Thread(() -> {
                try (Socket conn = server.accept();                     // returns once the handshake is done
                     BufferedReader in = new BufferedReader(new InputStreamReader(conn.getInputStream(), StandardCharsets.UTF_8));
                     PrintWriter out = new PrintWriter(new OutputStreamWriter(conn.getOutputStream(), StandardCharsets.UTF_8), true)) {
                    String line;
                    while ((line = in.readLine()) != null) out.println("echo: " + line.toUpperCase());
                } catch (IOException e) {
                    throw new UncheckedIOException(e);
                }
            });
            echo.start();

            try (Socket s = new Socket()) {
                s.setTcpNoDelay(true);                                   // small request/response: disable Nagle
                s.connect(new InetSocketAddress(lo, port), 1000);
                BufferedReader in = new BufferedReader(new InputStreamReader(s.getInputStream(), StandardCharsets.UTF_8));
                PrintWriter out = new PrintWriter(new OutputStreamWriter(s.getOutputStream(), StandardCharsets.UTF_8), true);
                out.println("hello tcp");
                System.out.println(in.readLine());
                out.println("second message, same connection");
                System.out.println(in.readLine());
                System.out.println("client port is ephemeral (> 1023): " + (s.getLocalPort() > 1023));
                System.out.println("server port == listening port: " + (s.getPort() == port));
            }                                                            // close() sends FIN; server readLine() gets null
            echo.join();
        }

        // ---- TCP to a port where nobody listens: the peer answers with RST ----
        int closedPort;
        try (ServerSocket tmp = new ServerSocket(0, 50, lo)) { closedPort = tmp.getLocalPort(); }
        try (Socket s = new Socket()) {
            s.connect(new InetSocketAddress(lo, closedPort), 1000);
        } catch (ConnectException e) {
            System.out.println("TCP connect to closed port: " + e.getClass().getSimpleName() + " (peer answered SYN with RST)");
        }

        // ---- UDP: no handshake, one datagram each way ----
        try (DatagramSocket server = new DatagramSocket(0, lo); DatagramSocket client = new DatagramSocket(0, lo)) {
            client.setSoTimeout(1000);
            byte[] ping = "ping".getBytes(StandardCharsets.UTF_8);
            client.send(new DatagramPacket(ping, ping.length, lo, server.getLocalPort()));

            DatagramPacket req = new DatagramPacket(new byte[1500], 1500);
            server.receive(req);                                         // one receive = one whole datagram
            String got = new String(req.getData(), 0, req.getLength(), StandardCharsets.UTF_8);
            byte[] pong = ("pong for " + got).getBytes(StandardCharsets.UTF_8);
            server.send(new DatagramPacket(pong, pong.length, req.getSocketAddress()));

            DatagramPacket resp = new DatagramPacket(new byte[1500], 1500);
            client.receive(resp);
            System.out.println("UDP reply: " + new String(resp.getData(), 0, resp.getLength(), StandardCharsets.UTF_8));

            byte[] lost = "anyone there?".getBytes(StandardCharsets.UTF_8);
            client.send(new DatagramPacket(lost, lost.length, lo, closedPort));
            System.out.println("UDP send to closed port: returned normally, no error");
        }
    }
}
```

```output
echo: HELLO TCP
echo: SECOND MESSAGE, SAME CONNECTION
client port is ephemeral (> 1023): true
server port == listening port: true
TCP connect to closed port: ConnectException (peer answered SYN with RST)
UDP reply: pong for ping
UDP send to closed port: returned normally, no error
```

Ye output kya dikhata hai:

- `server.accept()` tab return karta hai jab kernel handshake poora kar chuka hota hai; app kabhi SYN/ACK dekhti hi nahi. Do messages ek hi connection pe gaye (keep-alive ka chhota version).
- Client ka port OS ne diya (ephemeral), server ka port listening port hi raha: accepted socket ka local port bhi wahi hai, alag connection 4-tuple se pehchana jaata hai.
- Band TCP port pe peer RST bhejta hai, toh `connect` turant fail hota hai. **UDP mein koi handshake nahi**, toh band port pe `send()` khushi khushi return ho gaya; datagram bas gayab hua. (Connected UDP socket pe kabhi kabhi ICMP "port unreachable" agle call pe `PortUnreachableException` ban ke aata hai, par uspe bharosa mat karo.)

## TCP vs UDP, aur connection pooling kyun

| | TCP | UDP |
|---|---|---|
| Connection | Haan, 3-way handshake (1 RTT) | Nahi |
| Reliability | ACK + retransmission | Nahi (app khud kare) |
| Ordering | Ordered byte stream | Koi guarantee nahi |
| Message boundaries | Nahi (stream), framing app karta hai | Haan, ek datagram = ek message |
| Flow + congestion control | Haan (kernel mein) | Nahi (app ki zimmedari, QUIC karta hai) |
| Header | 20–60 bytes | 8 bytes |
| HOL blocking | Haan, ek loss sab rokta hai | Nahi |
| Server state | Har connection ka state (buffers, timers) | Stateless |
| Examples | HTTP/1.1, HTTP/2, gRPC, JDBC, Kafka, Redis, SSH | DNS, QUIC/HTTP/3, VoIP, games, StatsD, NTP |

### Naya connection kitna mehenga hai

Back-of-envelope numbers jo design discussion mein kaam aate hain (TIME_WAIT budget, window size, aur first byte tak kitne RTT):

```java run
public class Main {
    static void line(String label, String value) { System.out.printf("%-44s %s%n", label, value); }

    public static void main(String[] args) {
        // 1. TIME_WAIT vs ephemeral ports (one client IP talking to ONE server ip:port)
        int lo = 32768, hi = 60999;                       // Linux default net.ipv4.ip_local_port_range
        int ports = hi - lo + 1;
        int timeWaitSec = 60;                             // Linux keeps TIME_WAIT for a fixed 60 s
        line("ephemeral ports (32768-60999)", String.valueOf(ports));
        line("max new conns/sec to one ip:port", String.valueOf(ports / timeWaitSec));
        line("same, with 4 backend IPs", String.valueOf(4 * ports / timeWaitSec));
        line("same, port range widened to 1024-65535", String.valueOf((65535 - 1024 + 1) / timeWaitSec));

        // 2. Bandwidth-delay product: how much data must be in flight to fill the pipe
        double rttSec = 0.100;
        double windowNoScaling = 65_535;                  // 16-bit window field, no window scaling
        double mbps = windowNoScaling * 8 / rttSec / 1_000_000;
        line("max throughput, 64 KB window, 100 ms RTT", String.format("%.2f Mbit/s", mbps));
        double bdpBytes = 1_000_000_000.0 / 8 * rttSec;   // 1 Gbit/s link
        line("window needed for 1 Gbit/s at 100 ms", String.format("%.1f MB", bdpBytes / 1_000_000));

        // 3. Round trips before the first response byte arrives (RTT = 80 ms)
        int rttMs = 80;
        // {TCP handshake, TLS handshake, request/response}; QUIC does transport + TLS in one round trip
        int[][] setups = { {1, 2, 1}, {1, 1, 1}, {1, 0, 1}, {0, 1, 1}, {0, 0, 1}, {0, 0, 1} };
        String[] names = { "new TCP + TLS 1.2 + request", "new TCP + TLS 1.3 + request",
                           "TCP + TLS 1.3 0-RTT resumption + request", "new QUIC (TLS 1.3 inside) + request",
                           "QUIC 0-RTT resumption + request", "pooled keep-alive connection + request" };
        for (int i = 0; i < names.length; i++) {
            int rtts = setups[i][0] + setups[i][1] + setups[i][2];
            line(names[i], rtts + " RTT = " + rtts * rttMs + " ms");
        }
    }
}
```

```output
ephemeral ports (32768-60999)                28232
max new conns/sec to one ip:port             470
same, with 4 backend IPs                     1882
same, port range widened to 1024-65535       1075
max throughput, 64 KB window, 100 ms RTT     5.24 Mbit/s
window needed for 1 Gbit/s at 100 ms         12.5 MB
new TCP + TLS 1.2 + request                  4 RTT = 320 ms
new TCP + TLS 1.3 + request                  3 RTT = 240 ms
TCP + TLS 1.3 0-RTT resumption + request     2 RTT = 160 ms
new QUIC (TLS 1.3 inside) + request          2 RTT = 160 ms
QUIC 0-RTT resumption + request              1 RTT = 80 ms
pooled keep-alive connection + request       1 RTT = 80 ms
```

- 28,232 / 60 = 470.5, integer division se 470. Chaar backend IPs pe har IP ka apna 4-tuple space hai: 4 × 28,232 / 60 = 1,882.
- 65,535 bytes × 8 / 0.1 s = 5.24 Mbit/s. Window scaling ke bina 100 ms RTT pe itna hi milega.
- Pooled connection pe sirf request ka 1 RTT. Naye TCP + TLS 1.3 connection pe 3 RTT, yaani 80 ms RTT pe 160 ms sirf setup mein, aur upar se fresh connection slow start mein hai. TLS handshake ka CPU (signature verify, key exchange) alag.

Isiliye har serious client pool karta hai: **HikariCP** DB connections ke liye ([spring-10](#/topic/spring-10)), **Lettuce** ek hi multiplexed connection pe saari Redis commands bhejta hai ([misc-05](#/topic/misc-05)), HTTP clients (JDK `HttpClient`, Apache HttpClient, Reactor Netty) keep-alive pools rakhte hain. HTTP/1.1 keep-alive vs HTTP/2 multiplexing [misc-09](#/topic/misc-09) mein.

::: interview
"Har request pe naya connection kholne mein kya problem hai? Pool kyun?" Model answer: "Teen costs. Latency: TCP handshake 1 RTT + TLS 1.3 ka 1 RTT, aur naya connection slow start se shuru hota hai, toh bade response pe aur RTTs. CPU: TLS ka asymmetric crypto mehenga hai, dono side. Resources: client pe har close hua connection 60 s TIME_WAIT mein ek ephemeral port rokta hai, toh ek destination pe ~470 connections/sec ke baad ports khatam; NAT gateway pe bhi port allocation errors. Pool in sab ko amortize karta hai. Pool ke saath bas idle timeout ko LB/NAT ke idle timeout se chhota rakhna padta hai, warna stale connections pe resets aate hain."
:::

## TLS 1.3: handshake message by message

TLS ke teen goals (confidentiality, integrity, authentication) aur symmetric vs asymmetric crypto ka basic [hld-01](#/topic/hld-01) mein hai. Yahan har message ka kaam, keys kaise banti hain, aur woh details jo senior interviews mein poochi jaati hain.

```mermaid
sequenceDiagram
    participant C as Client
    participant S as Server
    C->>S: ClientHello - random, cipher suites, supported_versions, key_share, SNI, ALPN
    Note over S: Group choose, ECDHE shared secret, handshake keys derive
    S->>C: ServerHello - random, chosen suite, key_share
    Note over C,S: Iske baad sab encrypted (handshake traffic keys)
    S->>C: EncryptedExtensions - ALPN h2
    S->>C: CertificateRequest - sirf mTLS mein
    S->>C: Certificate - leaf + intermediates
    S->>C: CertificateVerify - transcript pe signature
    S->>C: Finished - transcript ka HMAC
    Note over C: Chain verify, signature verify, Finished verify
    C->>S: Certificate + CertificateVerify - sirf mTLS mein
    C->>S: Finished
    C->>S: Application data - pehli HTTP request
    S->>C: NewSessionTicket - resumption ke liye
```

### ClientHello: client kya kya bolta hai

| Field / extension | Kya hai |
|---|---|
| `random` (32 B) | Fresh randomness, key derivation mein jaata hai (replay se bachav) |
| `cipher_suites` | TLS 1.3 suites sirf AEAD + hash batate hain: `TLS_AES_128_GCM_SHA256`, `TLS_AES_256_GCM_SHA384`, `TLS_CHACHA20_POLY1305_SHA256` |
| `supported_versions` | Asli version negotiation ("1.3, 1.2"). Purana `legacy_version` field middleboxes ke liye 1.2 pe fixed rehta hai |
| `supported_groups` | Key exchange groups: `X25519MLKEM768`, `x25519`, `secp256r1`, ... |
| `key_share` | Client ka **public key(s)**, ek ya do groups ke liye. Client **guess** karta hai ki server kya choose karega, isi se 1-RTT possible hai |
| `signature_algorithms` | Server ke certificate signature ke liye kya chalega: `ecdsa_secp256r1_sha256`, `rsa_pss_rsae_sha256`, `ed25519`, ... |
| `server_name` (SNI) | Kaunsa hostname chahiye. Ek IP pe hazaaron sites (CDN, shared LB), server isi se sahi certificate chunta hai |
| ALPN | Kaunsa application protocol: `h2`, `http/1.1`. HTTP/2 isi se negotiate hota hai, extra RTT ke bina |
| `pre_shared_key`, `psk_key_exchange_modes`, `early_data` | Resumption aur 0-RTT (neeche) |

### ServerHello aur encrypted flight

- **ServerHello**: server ek suite chunta hai, apna `key_share` (public key) bhejta hai, aur `supported_versions` mein "1.3". Ab dono ke paas ECDHE shared secret hai, toh **iske baad ka har handshake message encrypted** hai. TLS 1.2 mein certificate plaintext mein jaata tha; 1.3 mein nahi.
- **EncryptedExtensions**: baaki negotiated cheezein (jaise ALPN = `h2`).
- **CertificateRequest**: sirf tab jab server client ka certificate maange (mTLS).
- **Certificate**: leaf + intermediate certificates (root nahi; woh client ke trust store mein hai).
- **CertificateVerify**: server apni certificate wali **private key se poore transcript ke hash pe signature** karta hai. Ye proof hai ki certificate ka asli owner yahi hai (certificate public hai, koi bhi copy kar sakta hai; private key nahi).
- **Finished**: transcript ka HMAC, handshake keys se. Koi beech mein ek byte bhi badle (jaise kamzor cipher force karne ki koshish), toh Finished match nahi karega.
- Client verify karke apna **Finished** bhejta hai, aur **usi flight mein pehli HTTP request**. Total: TCP ke baad **1 RTT**.

Agar client ka guess galat tha (jaise client ne sirf `x25519` share bheja aur server sirf `secp256r1` chahta hai), server **HelloRetryRequest** bhejta hai: "is group ke saath dobara aao". Ek extra RTT. Isliye clients popular groups ke shares pehle se bhejte hain.

::: note
`curl -v` mein TLS 1.3 ke beech ek "Change cipher spec" message dikhta hai. TLS 1.3 ko iski zaroorat nahi; ye sirf purane middleboxes ko "ye normal TLS 1.2 jaisa dikhe" ke liye bheja jaata hai (middlebox compatibility mode). Ignore karo.
:::

### ECDHE aur forward secrecy

**ECDHE** = Elliptic Curve Diffie-Hellman **Ephemeral**. Har connection pe dono side ek **naya** key pair banati hain, sirf public keys bhejti hain, aur dono apni private key + doosre ki public key se **same shared secret** nikaal leti hain. Wire pe secret kabhi nahi jaata. Handshake ke baad ephemeral private keys phenk di jaati hain.

**Forward secrecy** isi "ephemeral" se aati hai: kal server ki certificate private key leak ho jaaye, toh bhi aaj record kiya traffic decrypt nahi hoga, kyunki traffic keys ephemeral ECDHE se bani thi, certificate key se nahi. Certificate key sirf **sign** karti hai (authentication). TLS 1.2 ke **RSA key exchange** mein client secret ko server ki RSA public key se encrypt karke bhejta tha, toh private key leak = saara purana recorded traffic decrypt. TLS 1.3 ne RSA key exchange hata diya.

Neeche Java mein asli X25519 key agreement (keys random hain, isliye sirf lengths aur "equal" print), phir **HKDF-SHA256** khud `Mac` se implement karke **RFC 5869 ke test case 1** se match kiya hai, aur JDK 25 ke naye `KDF` API (JEP 510) se cross-check:

```java run
import java.security.*;
import java.util.*;
import javax.crypto.*;
import javax.crypto.spec.*;

public class Main {
    static byte[] hmac(byte[] key, byte[] data) throws GeneralSecurityException {
        Mac mac = Mac.getInstance("HmacSHA256");
        mac.init(new SecretKeySpec(key, "HmacSHA256"));
        return mac.doFinal(data);
    }

    // HKDF-Extract (RFC 5869): PRK = HMAC(salt, IKM)
    static byte[] extract(byte[] salt, byte[] ikm) throws GeneralSecurityException {
        return hmac(salt, ikm);
    }

    // HKDF-Expand (RFC 5869): T(i) = HMAC(PRK, T(i-1) | info | i), OKM = first L bytes of T(1) | T(2) | ...
    static byte[] expand(byte[] prk, byte[] info, int length) throws GeneralSecurityException {
        byte[] okm = new byte[length];
        byte[] t = new byte[0];
        int filled = 0;
        for (int i = 1; filled < length; i++) {
            byte[] input = new byte[t.length + info.length + 1];
            System.arraycopy(t, 0, input, 0, t.length);
            System.arraycopy(info, 0, input, t.length, info.length);
            input[input.length - 1] = (byte) i;
            t = hmac(prk, input);
            int n = Math.min(t.length, length - filled);
            System.arraycopy(t, 0, okm, filled, n);
            filled += n;
        }
        return okm;
    }

    static byte[] range(int from, int toInclusive) {
        byte[] b = new byte[toInclusive - from + 1];
        for (int i = 0; i < b.length; i++) b[i] = (byte) (from + i);
        return b;
    }

    public static void main(String[] args) throws Exception {
        // ---- 1. ECDHE with X25519: each side has a fresh key pair, only public keys travel ----
        KeyPairGenerator kpg = KeyPairGenerator.getInstance("X25519");
        KeyPair client = kpg.generateKeyPair();     // client's key_share in ClientHello
        KeyPair server = kpg.generateKeyPair();     // server's key_share in ServerHello

        KeyAgreement ka = KeyAgreement.getInstance("X25519");
        ka.init(client.getPrivate());
        ka.doPhase(server.getPublic(), true);
        byte[] clientSecret = ka.generateSecret();  // client: my private key + server's public key

        ka.init(server.getPrivate());
        ka.doPhase(client.getPublic(), true);
        byte[] serverSecret = ka.generateSecret();  // server: my private key + client's public key

        System.out.println("X25519 public key (X.509 encoded) bytes: " + client.getPublic().getEncoded().length);
        System.out.println("shared secret bytes: " + clientSecret.length);
        System.out.println("secrets equal: " + Arrays.equals(clientSecret, serverSecret));

        // ---- 2. HKDF-SHA256, RFC 5869 Appendix A, test case 1 ----
        byte[] ikm = new byte[22];
        Arrays.fill(ikm, (byte) 0x0b);
        byte[] salt = range(0x00, 0x0c);
        byte[] info = range(0xf0, 0xf9);
        HexFormat hex = HexFormat.of();

        byte[] prk = extract(salt, ikm);
        byte[] okm = expand(prk, info, 42);
        System.out.println("PRK = " + hex.formatHex(prk));
        System.out.println("OKM = " + hex.formatHex(okm));
        String rfcOkm = "3cb25f25faacd57a90434f64d0362f2a2d2d0a90cf1a5a4c5db02d56ecc4c5bf34007208d5b887185865";
        System.out.println("matches RFC 5869 test case 1: " + hex.formatHex(okm).equals(rfcOkm));

        // ---- 3. Same thing with the JDK's KDF API (JEP 510, final in JDK 25) ----
        KDF hkdf = KDF.getInstance("HKDF-SHA256");
        HKDFParameterSpec spec = HKDFParameterSpec.ofExtract().addIKM(ikm).addSalt(salt).thenExpand(info, 42);
        byte[] okm2 = hkdf.deriveData(spec);
        System.out.println("KDF API gives the same OKM: " + Arrays.equals(okm, okm2));
    }
}
```

```output
X25519 public key (X.509 encoded) bytes: 44
shared secret bytes: 32
secrets equal: true
PRK = 077709362c2e32df0ddc3f0dc47bba6390b6c73bb50f9c3122ec844ad7c2b3e5
OKM = 3cb25f25faacd57a90434f64d0362f2a2d2d0a90cf1a5a4c5db02d56ecc4c5bf34007208d5b887185865
matches RFC 5869 test case 1: true
KDF API gives the same OKM: true
```

Ye output kya dikhata hai:

- X25519 ki raw public key 32 bytes ki hai; Java use X.509 `SubjectPublicKeyInfo` mein wrap karke deta hai (12 byte header + 32 = 44). Wire pe TLS `key_share` mein sirf 32 raw bytes jaate hain.
- Dono sides ne alag private keys se **same 32-byte secret** nikala, bina secret bheje. Ye ECDHE ka poora jaadu hai.
- PRK aur OKM **RFC 5869 Appendix A ke test case 1 ke published values se byte-for-byte match** karte hain, aur JDK ka `KDF` API bhi wahi deta hai. Matlab ye toy asli HKDF hai.

### Key schedule: HKDF se saari keys

ECDHE se mila raw secret seedha key nahi banta. TLS 1.3 **HKDF** (HMAC-based Extract-and-Expand) se ek "key schedule" chalata hai:

```text
           PSK (or zeros) -> HKDF-Extract -> Early Secret      -> 0-RTT keys, PSK binder
                                    | Derive-Secret("derived")
 (EC)DHE shared secret -> HKDF-Extract -> Handshake Secret  -> "c hs traffic", "s hs traffic"
                                    | Derive-Secret("derived")
                 zeros -> HKDF-Extract -> Master Secret     -> "c ap traffic", "s ap traffic",
                                                               exporter, resumption master secret
```

**Extract** input ko ek uniform random key (PRK) mein "concentrate" karta hai; **Expand** us PRK se label aur context ke hisaab se jitni chahiye utni keys nikaalta hai. TLS 1.3 har derivation mein label (`"tls13 c hs traffic"`) aur **transcript hash** (ab tak ke saare handshake messages ka hash) daalta hai, toh har key us exact handshake se bandhi hai. Client aur server ki keys alag hain (har direction ki apni), aur handshake keys aur application keys alag. Itna interview mein bolna kaafi hai: "ECDHE secret + transcript hash HKDF mein jaate hain, usse direction-wise handshake aur application traffic keys nikalti hain; data AEAD (AES-GCM / ChaCha20-Poly1305) se encrypt aur authenticate hota hai."

### Session resumption aur 0-RTT

Handshake ke baad server **NewSessionTicket** bhejta hai (ek PSK identity). Agli baar client ClientHello mein `pre_shared_key` bhejta hai:

- **PSK + ECDHE resumption** (normal): certificate dobara bhejne/verify karne ki zaroorat nahi (CPU bachta hai), forward secrecy bhi bachti hai kyunki naya ECDHE bhi hota hai. Abhi bhi 1 RTT.
- **0-RTT (early data)**: client PSK se derived key se **pehli hi flight mein request** bhej deta hai. TCP ke upar 0 extra RTT for TLS (QUIC mein total 0 RTT).

0-RTT ki do kamiyaan:

1. **Replay**: attacker early data wale packet ko record karke dobara (ya doosre server pe) bhej sakta hai. Server ke paas guarantee se rokne ka sasta tareeka nahi hai, kyunki ye server ka koi fresh input (jaise server random) use nahi karta.
2. Early data ki forward secrecy weak hai (sirf PSK pe depend karti hai).

Isliye RFC 8446 kehta hai: 0-RTT sirf **idempotent / safe** requests ke liye (`GET /products`), `POST /payments` ke liye kabhi nahi. CDNs aur proxies aksar 0-RTT sirf safe methods pe allow karte hain, aur backend ko `Early-Data: 1` header bhejte hain; backend replay ka risk na le sake toh **425 Too Early** (RFC 8470) return karta hai, aur client full handshake ke baad retry karta hai.

### TLS 1.2 vs TLS 1.3

| | TLS 1.2 | TLS 1.3 |
|---|---|---|
| Full handshake | 2 RTT | **1 RTT** |
| Resumption | 1 RTT (session ID / ticket) | 1 RTT, ya **0-RTT** early data |
| Key exchange | RSA (no forward secrecy), DHE, ECDHE | **Sirf (EC)DHE** (ya PSK + ECDHE). RSA key exchange removed |
| Cipher suites | Bahut saare, CBC, RC4, 3DES jaise kamzor bhi | Sirf 5 AEAD suites (3 commonly used) |
| Certificate | Plaintext mein jaata hai | **Encrypted** |
| Removed | | Compression, renegotiation, static RSA/DH, custom DHE groups, MD5/SHA-1 signatures |
| Downgrade protection | Kamzor | ServerHello random ke last 8 bytes mein downgrade sentinel; Finished poora transcript cover karta hai |

TLS 1.0 aur 1.1 deprecated hain (RFC 8996), modern JDKs mein default disabled. TLS 1.2 abhi bhi zinda hai (purane clients, kuch enterprise systems), toh servers aam taur pe 1.2 + 1.3 dono allow karte hain, 1.2 mein sirf ECDHE + AEAD suites.

::: interview
"TLS 1.3 mein 1.2 se kya better hai?" Model answer: "Teen cheezein. Speed: client ClientHello mein hi key share bhej deta hai, toh full handshake 1 RTT ka hai (1.2 mein 2), aur resumption pe 0-RTT possible hai (sirf idempotent requests ke liye, replay risk ki wajah se). Security: RSA key exchange aur saare non-AEAD ciphers hata diye, toh har connection forward secret hai; certificate bhi encrypted jaata hai. Simplicity: sirf kuch suites, renegotiation aur compression gayab, toh misconfiguration ki jagah kam."
:::

### Post-quantum hybrid key exchange

Khatra: "**harvest now, decrypt later**". Koi aaj ka encrypted traffic record kar le aur 10–15 saal baad ek bada quantum computer aaye, toh ECDHE (X25519) toot sakta hai aur purana traffic padha ja sakta hai. Isliye key exchange abhi se post-quantum ho raha hai (signatures ka khatra sirf future ke live attacks ka hai, isliye woh baad mein).

- Group: **`X25519MLKEM768`** = classical X25519 **aur** ML-KEM-768 (NIST FIPS 203, lattice-based KEM) dono. Shared secret dono ko combine karke banta hai, toh attacker ko **dono** todne padenge. Agar naya ML-KEM mein koi bug nikla, X25519 abhi bhi bachata hai; isliye "hybrid".
- Standard: **RFC 10024** (Aug 2026) ne `X25519MLKEM768`, `SecP256r1MLKEM768`, `SecP384r1MLKEM1024` define kiye.
- Kaun use karta hai (Dec 2026): Chrome/Edge 131+, Firefox 132+, Safari 26+ mein default; OpenSSL 3.5 ka default key share; Cloudflare ke mutabik browser traffic ka bada hissa (~70%) ab PQ hai, par origins (servers) ka sirf ~15%.
- **Java**: JDK 27 (JEP 527) TLS 1.3 mein `X25519MLKEM768` ko default named groups mein pehle rakhta hai. JDK 25 LTS ka JSSE abhi classical groups (X25519 etc.) pe hai.
- **Size ka asar**: X25519 key share 32 bytes ka hai, ML-KEM-768 ki encapsulation key 1,184 bytes, toh hybrid client share 1,216 bytes (server ka 32 + 1,088 byte ciphertext = 1,120). ClientHello ek packet se bada ho jaata hai (upar `tcpdump` mein do segments). Kuch purane middleboxes jo "ClientHello ek packet mein hoga" maante the, isi pe toote.

### SNI aur Encrypted Client Hello (ECH)

TLS 1.3 ne certificate encrypt kar diya, par **ClientHello abhi bhi plaintext** hai, toh SNI (`api.example.com`) beech wala dekh sakta hai: ISP, corporate firewall, censor. **ECH** (RFC 9849, March 2026) asli ClientHello ("inner") ko server ki public key se encrypt karke ek "outer" ClientHello ke andar bhejta hai, jiska SNI ek shared public name hota hai (jaise CDN ka). Server ki ECH public key **HTTPS DNS record** se milti hai (DNS ka hissa [misc-09](#/topic/misc-09) mein). Practically ECH CDN-fronted sites pe hi kaam ka hai, jahan hazaaron sites ek public name ke peeche hon.

## Certificates: chain, validation, revocation, lifetimes

Chain of trust ka diagram [hld-01](#/topic/hld-01) mein hai. Yahan woh details jo production bugs aur interviews mein aati hain.

### Certificate mein kya hota hai aur client kya check karta hai

- **Subject Alternative Name (SAN)**: woh hostnames (aur IPs) jinke liye cert valid hai, jaise `api.example.com`, `*.example.com`. Browsers aur modern clients **sirf SAN** dekhte hain, purana CN field nahi. Wildcard sirf ek label cover karta hai: `*.example.com` `a.example.com` ko cover karta hai, `a.b.example.com` ko nahi, aur `example.com` ko bhi nahi.
- Public key, validity (`NotBefore`, `NotAfter`), issuer, key usage / **extended key usage** (`serverAuth`, `clientAuth`), aur issuer ka signature.

Client ka validation, order mein:

1. **Chain build**: leaf → intermediate(s) → ek root jo local **trust store** mein ho. Har link ka signature verify.
2. Har cert ka **validity period** (aaj ki date beech mein ho; isliye galat system clock bhi TLS tod deta hai).
3. **Hostname** SAN se match.
4. Key usage / EKU sahi (server cert pe `serverAuth`).
5. **Revocation** (policy ke hisaab se, neeche).
6. Browsers mein Certificate Transparency: cert public CT logs mein logged hona chahiye (signed timestamps).

**Missing intermediate** sabse common misconfiguration hai: server sirf leaf bhejta hai. Browser aksar phir bhi chal jaata hai (intermediate cache mein hota hai ya AIA URL se download kar leta hai), par **Java, curl, Python, Go clients fail** karte hain. Symptom: "browser mein theek, hamari Java service mein `PKIX path building failed`". Fix server pe hai: full chain (leaf + intermediates) serve karo.

### Revocation: CRL, OCSP aur aaj ka scene

Private key leak hui toh cert ko expiry se pehle "cancel" karna padta hai:

- **CRL**: CA ki signed list of revoked serial numbers; client download karta hai.
- **OCSP**: client CA se live poochta hai "ye serial valid hai?". Problems: latency, privacy (CA ko pata chalta hai tum kaunsi site khol rahe ho), aur OCSP server down ho toh browsers "soft-fail" karke chal dete the, toh security bhi kam. **OCSP stapling** mein server khud fresh signed OCSP response handshake mein chipka deta hai.
- **Ab kya badla**: Let's Encrypt ne 2025 mein apni OCSP service band kar di aur revocation ke liye CRLs pe aa gaya; browsers apne compressed revocation sets use karte hain (Chrome CRLSets, Firefox CRLite). **OLD**: "revocation = OCSP stapling" → **NOW**: CRLs + **short-lived certificates**. Jo cert kuch hi din chalta hai, use revoke karne ki zaroorat kam padti hai.
- Java default mein revocation check nahi karta (PKIX revocation checking off hota hai jab tak enable na karo).

### Lifetimes chhote ho rahe hain

CA/Browser Forum ballot SC-081v3 (April 2025): public TLS certs ki max validity **398 din se 15 March 2026 ke baad issue hue certs ke liye 200 din**, 15 March 2027 se **100 din**, aur 15 March 2029 se **47 din**. Let's Encrypt pehle se 90-day certs deta hai aur 6-day "shortlived" profile bhi.

Matlab: **manual renewal ka zamana khatam, automation zaroori**. ACME protocol (certbot, Kubernetes mein cert-manager, AWS ACM managed renewal). Interview mein "cert expire ho gaya aur outage hua" ka jawab "calendar reminder" nahi, "ACME automation + expiry alerting (jaise 30 din pehle alert)" hai.

### mTLS: service-to-service

Normal TLS mein sirf server apni identity prove karta hai. **mTLS** (mutual TLS) mein server `CertificateRequest` bhejta hai aur client bhi apna certificate + `CertificateVerify` deta hai. Use:

- **Service-to-service auth** in zero-trust setups: service mesh (Istio, Linkerd) har pod ke sidecar ko short-lived cert deta hai (aksar SPIFFE ID ke saath, `spiffe://cluster.local/ns/orders/sa/orders-service`), aur mesh har call pe mTLS karta hai bina app code change ke.
- B2B APIs, payment gateways, bank integrations jahan partner ko cert diya jaata hai.

Client certs **private CA** se aate hain, public CA se nahi. Let's Encrypt ne 2026 mein default certs se `clientAuth` EKU hata diya, toh public CA certs ko client auth ke liye use karne ka raasta waise bhi band ho raha hai.

::: interview
"Load balancer pe TLS terminate kiya, andar plain HTTP chal raha hai. Theek hai?" Model answer: "Depends on threat model. LB pe terminate karne se cert management ek jagah, L7 routing, aur backend ka CPU bachta hai. Par andar ka traffic plaintext hai: VPC ke andar koi compromised host ya galat configured mirror sab padh sakta hai, aur compliance (PCI-DSS, healthcare) aksar end-to-end encryption maangta hai. Options: LB se backend tak re-encrypt (TLS bridging), ya service mesh se mTLS jo service identity bhi deta hai. Default answer: sensitive data ho toh andar bhi encrypt karo; mesh ho toh mTLS sasta hai."
:::

## Java angle: SSLContext, keystore, truststore aur debugging

### Keystore vs truststore

| | Keystore | Truststore |
|---|---|---|
| Kya rakhta hai | **Meri** private key + mera certificate chain | **Jin CAs pe main bharosa karta hoon** unke certificates |
| Kab chahiye | Server (apna cert dikhane ke liye), mTLS client | Har TLS client (server ka cert verify karne ke liye), mTLS server |
| JSSE class | `KeyManager` | `TrustManager` |
| JVM flags | `-Djavax.net.ssl.keyStore=...` | `-Djavax.net.ssl.trustStore=...` |
| Default | Koi nahi | JDK ka `lib/security/cacerts` |

Format: **PKCS12** (`.p12`) Java 9 se default hai; purana JKS legacy hai. Spring Boot server ka cert `server.ssl.*` se keystore mein jaata hai, aur outbound calls ka trust JDK cacerts se, jab tak custom truststore na do.

```java
import java.io.InputStream;
import java.net.http.HttpClient;
import java.nio.file.*;
import java.security.KeyStore;
import java.time.Duration;
import javax.net.ssl.*;

public class TlsClientSetup {
    // mTLS client: our cert + key go in the KEYSTORE, the CAs we trust go in the TRUSTSTORE
    static SSLContext mtlsContext(Path keystore, char[] keyPass, Path truststore, char[] trustPass) throws Exception {
        KeyStore ks = KeyStore.getInstance("PKCS12");
        try (InputStream in = Files.newInputStream(keystore)) {
            ks.load(in, keyPass);
        }
        KeyManagerFactory kmf = KeyManagerFactory.getInstance(KeyManagerFactory.getDefaultAlgorithm());
        kmf.init(ks, keyPass);                         // proves who WE are (sent if the server asks)

        KeyStore ts = KeyStore.getInstance("PKCS12");
        try (InputStream in = Files.newInputStream(truststore)) {
            ts.load(in, trustPass);
        }
        TrustManagerFactory tmf = TrustManagerFactory.getInstance(TrustManagerFactory.getDefaultAlgorithm());
        tmf.init(ts);                                  // decides whether we believe the SERVER's chain

        SSLContext ctx = SSLContext.getInstance("TLS");
        ctx.init(kmf.getKeyManagers(), tmf.getTrustManagers(), null);
        return ctx;
    }

    static HttpClient client(SSLContext ctx) {
        SSLParameters params = new SSLParameters();
        params.setProtocols(new String[] {"TLSv1.3", "TLSv1.2"});   // never 1.0 / 1.1
        return HttpClient.newBuilder()
                .sslContext(ctx)
                .sslParameters(params)                 // hostname verification stays ON (the default)
                .connectTimeout(Duration.ofSeconds(2))
                .build();
    }
}
```

Dhyan do: custom truststore dene se JDK ke default CAs **replace** ho jaate hain, add nahi hote. Agar service ko public APIs bhi call karni hain, toh ya to truststore mein public roots bhi daalo, ya alag `SSLContext` rakho.

Spring Boot 3.1+ mein ye sab properties se ho jaata hai (**SSL bundles**), PEM files ke saath:

```properties
spring.ssl.bundle.pem.partner-api.keystore.certificate=classpath:certs/client.crt
spring.ssl.bundle.pem.partner-api.keystore.private-key=classpath:certs/client.key
spring.ssl.bundle.pem.partner-api.truststore.certificate=classpath:certs/partner-ca.pem
```

Phir bundle ko naam se use karo: server ke liye `server.ssl.bundle=partner-api`, ya `SslBundles` bean se `RestClient`/`WebClient` builder mein.

### Common errors aur fix

| Error (Java) | Matlab | Fix |
|---|---|---|
| `PKIX path building failed ... unable to find valid certification path to requested target` | Chain kisi trusted root tak nahi pahunchi | Server full chain bheje (missing intermediate); private/corporate CA ho toh truststore mein uska root daalo; TLS-inspecting corporate proxy ho toh uska root |
| `No subject alternative DNS name matching api.internal.example.com found` | Hostname cert ke SAN mein nahi | Sahi hostname se call karo ya cert mein SAN add karo. IP se call kiya toh cert mein IP SAN chahiye |
| `PKIX path validation failed ... validity check failed` (cause `CertificateExpiredException`) | Cert expire (ya machine ki clock galat) | Renew + automation; NTP check |
| `Received fatal alert: handshake_failure` | Common protocol/cipher/group nahi mila, ya server ko SNI chahiye tha | Dono side ke protocols aur suites dekho; bahut purana JDK ya server |
| `Received fatal alert: certificate_required` / `bad_certificate` | mTLS: client ne cert nahi bheja ya server ne reject kiya | Client keystore configure karo; server ka truststore client CA pe bharosa kare |
| `SSLHandshakeException: Remote host terminated the handshake` | Peer ne beech mein connection band kiya | Aksar plain HTTP port pe TLS, ya LB/firewall issue |

::: warn
"Trust all certificates" wala `TrustManager` (ya `HostnameVerifier` jo hamesha `true` de) Stack Overflow ka sabse khatarnaak copy-paste hai. Isse TLS ka authentication khatam: koi bhi man-in-the-middle apna cert dikha ke traffic padh lega. Kabhi production code mein nahi; test mein bhi Testcontainers / local CA use karo.
:::

### Debugging tools

```bash
# JVM handshake trace (very verbose: send it to a file)
java -Djavax.net.debug=ssl:handshake -jar app.jar 2> tls-debug.log

# Add a private CA to a truststore
keytool -importcert -alias corp-root -file corp-root.pem \
  -keystore truststore.p12 -storetype PKCS12 -storepass changeit -noprompt
keytool -list -keystore truststore.p12 -storepass changeit

# What does the server actually send? (chain, protocol, group)
openssl s_client -connect api.example.com:443 -servername api.example.com -brief </dev/null
openssl s_client -connect api.example.com:443 -servername api.example.com -showcerts </dev/null
openssl x509 -in leaf.pem -noout -subject -issuer -dates -ext subjectAltName

# Client view of TCP + TLS + HTTP in one go
curl -v https://api.example.com/health
curl -sv --tls-max 1.2 https://api.example.com/health -o /dev/null   # does it still speak TLS 1.2?
```

`curl -v` ka transcript (curl 8.x, OpenSSL 3.5; names shortened):

```text
$ curl -v https://api.example.com/health
* Host api.example.com:443 was resolved.
* IPv4: 198.51.100.20
*   Trying 198.51.100.20:443...
* Connected to api.example.com (198.51.100.20) port 443
* ALPN: curl offers h2,http/1.1
* TLSv1.3 (OUT), TLS handshake, Client hello (1):
* TLSv1.3 (IN), TLS handshake, Server hello (2):
* TLSv1.3 (IN), TLS handshake, Encrypted Extensions (8):
* TLSv1.3 (IN), TLS handshake, Certificate (11):
* TLSv1.3 (IN), TLS handshake, CERT verify (15):
* TLSv1.3 (IN), TLS handshake, Finished (20):
* TLSv1.3 (OUT), TLS change cipher, Change cipher spec (1):
* TLSv1.3 (OUT), TLS handshake, Finished (20):
* SSL connection using TLSv1.3 / TLS_AES_128_GCM_SHA256 / X25519MLKEM768 / id-ecPublicKey
* ALPN: server accepted h2
* Server certificate:
*  subject: CN=api.example.com
*  start date: Oct  2 00:00:00 2026 GMT
*  expire date: Apr 20 23:59:59 2027 GMT
*  subjectAltName: host "api.example.com" matched cert's "api.example.com"
*  issuer: C=US; O=Example Trust; CN=Example Issuing CA R2
*  SSL certificate verify ok.
* using HTTP/2
> GET /health HTTP/2
> Host: api.example.com
> User-Agent: curl/8.17.0
> Accept: */*
>
< HTTP/2 200
< content-type: application/json
< content-length: 15
<
{"status":"UP"}
```

Har line handshake ke ek step se map hoti hai: ClientHello → ServerHello → encrypted flight (EncryptedExtensions, Certificate, CertificateVerify, Finished) → client Finished. `X25519MLKEM768` = post-quantum hybrid group negotiate hua, `id-ecPublicKey` = server ka cert ECDSA key ka hai, ALPN se `h2` chuna gaya. Cert 2 Oct 2026 se 20 Apr 2027 tak valid hai: exactly 200 din, aaj ki max limit.

Java ki `javax.net.debug` output bahut lambi hoti hai; kaam ki lines ye dikhti hain (trimmed):

```text
javax.net.ssl|DEBUG|21|main|2026-12-13 10:15:02.101 IST|ClientHello.java:639|Produced ClientHello handshake message (
"ClientHello": {
  "client version"      : "TLSv1.2",
  "cipher suites"       : "[TLS_AES_256_GCM_SHA384(0x1302), TLS_AES_128_GCM_SHA256(0x1301), TLS_CHACHA20_POLY1305_SHA256(0x1303), ...]",
  "extensions"          : [
    "server_name (0)": { type=host_name (0), value=api.example.com },
    "supported_versions (43)": { [TLSv1.3, TLSv1.2] },
    "key_share (51)": { "client_shares": [ { "named group": x25519 ... }, { "named group": secp256r1 ... } ] },
    ...
javax.net.ssl|DEBUG|21|main|2026-12-13 10:15:02.143 IST|ServerHello.java:888|Consuming ServerHello handshake message (
  "cipher suite"        : "TLS_AES_128_GCM_SHA256(0x1301)",
  "server version"      : "TLSv1.3",
javax.net.ssl|ERROR|21|main|2026-12-13 10:15:02.151 IST|TransportContext.java:375|Fatal (CERTIFICATE_UNKNOWN): PKIX path building failed: sun.security.provider.certpath.SunCertPathBuilderException: unable to find valid certification path to requested target
```

Padhne ka tareeka: `client version: TLSv1.2` dekh ke ghabrao mat, woh `legacy_version` field hai; asli versions `supported_versions` mein hain. JDK 25 client ne `x25519` aur `secp256r1` shares bheje (PQ group nahi, woh JDK 27 mein aaya). Aakhri line batati hai ki handshake **certificate verify** pe toota, network pe nahi: truststore ya chain ka issue.

## Interview traps: "kya hoga?"

### Trap 1: server pe 30,000 TIME_WAIT

API server pe `ss` mein 30,000 sockets TIME_WAIT mein. Junior bolta hai "server leak kar raha hai, `tcp_tw_recycle` on karo".

**Answer**: aksar koi problem hi nahi. TIME_WAIT active closer pe hota hai; server ne close kiya (jaise HTTP/1.1 `Connection: close` ya idle timeout) toh TIME_WAIT server pe hai, aur server pe har client ka 4-tuple alag hai, toh ports khatam nahi hote. Har TIME_WAIT socket ki memory bahut kam hai. Problem tab hai jab **client side** (ek destination ko tez connections) pe TIME_WAIT badhe: tab ephemeral ports khatam. `tcp_tw_recycle` Linux 4.12 mein hata diya gaya tha (NAT ke peeche clients todta tha).

### Trap 2: CLOSE_WAIT badhte ja rahe hain

Service ke sockets CLOSE_WAIT mein jama ho rahe hain, kabhi khatam nahi hote, aur kuch ghanton baad `Too many open files`.

**Answer**: ye **tumhare code ka bug** hai, network ka nahi. CLOSE_WAIT matlab peer ne FIN bheja, kernel ne ACK kar diya, par tumhari app ne `close()` kabhi call nahi kiya. Typical: HTTP response body consume/close nahi kiya (connection pool ko wapas nahi gaya), `try-with-resources` miss, exception path pe stream band nahi. Fix: har socket/stream/response close karo. Kernel tuning isse theek nahi hoti.

### Trap 3: "UDP unreliable hai, kabhi use mat karo"

**Answer**: galat. UDP reliability nahi deta, toh app apni zaroorat ke hisaab se reliability bana sakti hai. DNS (chhota query, client retry), live video aur voice (purana packet bekaar, retransmit se latency badhti hai), games, aur HTTP/3 ka QUIC sab UDP pe hain. QUIC ne UDP ke upar TCP se **behtar** reliability banayi (per-stream, no HOL blocking). Sahi answer: "jab latency freshness zyada important ho, ya apni reliability/streams chahiye, UDP".

### Trap 4: 0-RTT aur `POST /payments`

CDN pe TLS 1.3 0-RTT on hai. Mobile app reconnect pe `POST /payments` 0-RTT mein bhejti hai.

**Answer**: attacker early data record karke replay kar sakta hai, toh payment do baar ho sakta hai. 0-RTT sirf safe/idempotent requests ke liye. Server/CDN ko non-idempotent methods pe 0-RTT reject karna chahiye (`425 Too Early`), aur payment API ko idempotency key se waise bhi dedupe karna chahiye ([hld-17](#/topic/hld-17)).

### Trap 5: certificate expired vs untrusted

Do services fail ho rahi hain: ek pe `CertificateExpiredException`, doosri pe `unable to find valid certification path`.

**Answer**: pehli mein chain trusted thi par cert (ya koi intermediate) ki validity khatam ho gayi, ya client machine ki clock galat hai: renew karo aur automation lagao. Doosri mein chain kisi trusted root tak bani hi nahi: server intermediate nahi bhej raha, ya cert private CA ka hai jo client ke truststore mein nahi. Fix alag-alag jagah hai: pehli server/CA side (renewal), doosri server config (full chain) ya client truststore.

### Trap 6: MTU blackhole

VPN ke through ek internal API: `curl` connect ho jaata hai, chhote endpoints chalte hain, par ek bada JSON response aur kuch HTTPS sites (bada certificate chain) hang ho jaate hain. Timeout aata hai.

**Answer**: classic **MTU blackhole**. Tunnel ka MTU 1500 se kam hai, bade packets ko fragment hona chahiye ya sender ko chhota karna chahiye, par beech ka firewall ICMP "fragmentation needed" block kar raha hai, toh Path MTU discovery kaam nahi karti aur bade packets chupchaap drop hote hain. Handshake chhote packets se ho jaata hai isliye "connect ho gaya" dikhta hai. Fix: ICMP type 3 code 4 (IPv6: Packet Too Big) allow karo, ya tunnel/router pe MSS clamping.

### Trap 7: har call pe exactly 40 ms

Custom TCP protocol wali internal service: localhost pe 1 ms, staging pe har request ~41 ms, CPU idle.

**Answer**: Nagle + delayed ACK. Client request ko do chhote writes mein bhejta hai; Nagle doosra write tab tak rokta hai jab tak pehle ka ACK na aaye, aur server ka delayed ACK ~40 ms baad aata hai. Fix: `setTcpNoDelay(true)`, ya request ek buffered write mein. (Localhost pe effect kam dikhta hai kyunki loopback ka behaviour aur timing alag hota hai.)

### Trap 8: pooled connection pe random "Connection reset"

Service har kuch minute mein ek-aadh `SocketException: Connection reset` deti hai, hamesha kuch der idle rehne ke baad pehli request pe.

**Answer**: pool mein pada idle connection beech ke kisi middlebox (NAT gateway, LB, firewall) ne apne idle timeout pe bhula diya, aur ab us connection pe gaya packet RST paata hai. Fix: pool ka idle timeout / max lifetime us middlebox ke idle timeout se chhota karo, TCP/app-level keepalive usse chhote interval pe, aur idempotent calls pe ek retry.

## Quick recap

- Layers: L4 (IP + port, connection-level) vs L7 (HTTP, request-level). gRPC + L4 LB = ek backend pe saara traffic.
- Connection = 4-tuple. Server ek port pe lakhs connections le sakta hai; port exhaustion client side ki problem hai (28,232 Linux ephemeral ports / 60 s TIME_WAIT ≈ 470 conns/sec per destination).
- 3-way handshake: SYN (ISN) → SYN+ACK (`ack = ISN+1`) → ACK. SYN aur FIN ek sequence number khaate hain. Cost: 1 RTT.
- Close: FIN/ACK har direction ke liye. Active closer → FIN_WAIT_1/2 → **TIME_WAIT (2 MSL, Linux 60 s)**. Passive closer → **CLOSE_WAIT (app ke `close()` ka wait)** → LAST_ACK. Bahut saare CLOSE_WAIT = socket leak in your code.
- Accept queue full (`ss -ltn` Recv-Q > Send-Q) = app accept nahi kar pa rahi. SYN cookies SYN flood se bachate hain.
- Reliability: cumulative ACK, 3 dup ACKs → fast retransmit, SACK, RTO with exponential backoff. TCP byte stream hai: framing app karti hai. Ek loss peeche ka sab rokta hai (HOL).
- Flow control = receiver (`rwnd`), congestion control = network (`cwnd`). Slow start (double per RTT) → ssthresh → AIMD; dup ACKs pe half, timeout pe 1. Linux default CUBIC; BBR model-based.
- Nagle + delayed ACK = ~40 ms stalls; `TCP_NODELAY` ya single write. TCP keepalive (kernel, 2 hr default) ≠ HTTP keep-alive (reuse). Pool idle timeout < middlebox idle timeout.
- UDP: 8-byte header, no connection/order/retransmit; DNS, media, games, QUIC. MTU 1500, MSS 1460; ICMP block = MTU blackhole.
- TLS 1.3: ClientHello (key_share guess, SNI, ALPN) → ServerHello → encrypted EncryptedExtensions, Certificate, CertificateVerify, Finished → client Finished + data. 1 RTT; HRR pe 2.
- ECDHE = forward secrecy; HKDF key schedule (Early → Handshake → Master secrets, transcript-bound labels). 0-RTT replayable: sirf idempotent requests, warna 425 Too Early.
- PQ hybrid `X25519MLKEM768` (RFC 10024) browsers aur OpenSSL 3.5 mein default, JDK 27 mein default; bada ClientHello. ECH (RFC 9849) SNI chhupata hai.
- Certs: SAN, full chain bhejo (missing intermediate → Java fails, browser chal jaata hai). OCSP se door, CRLs + short-lived certs. Max validity 200 din (Mar 2026), 47 din tak jaayegi: ACME automation.
- Java: keystore = meri identity, truststore = kis pe bharosa. `-Djavax.net.debug=ssl:handshake`, `openssl s_client`, `curl -v`. Trust-all kabhi nahi.

::: card
@q TCP 3-way handshake step by step samjhao. 2-way kyun nahi?
@a SYN (client ka random ISN) → SYN+ACK (server ka ISN, `ack = clientISN + 1`) → ACK (`ack = serverISN + 1`). SYN ek sequence number consume karta hai isliye +1. Teen steps se dono directions ke ISN confirm hote hain; do steps mein server ko pata nahi chalega ki uska SYN pahuncha, aur purane duplicate SYN se bekaar connections khul jaayenge. Cost 1 RTT.
:::

::: card
@q TIME_WAIT kya hai, kisko milta hai, aur kyun zaroori hai?
@a Active closer (jo pehle `close()` kare) aakhri ACK ke baad 2 × MSL rukta hai, Linux pe fixed 60 s. Do wajah: aakhri ACK kho jaaye toh peer ke retransmitted FIN ka jawab de sake, aur purane connection ke delayed segments same 4-tuple wale naye connection mein na ghusein. Ye bug nahi, safety feature hai; dard tab deta hai jab client ek destination ko bahut tez naye connections khole.
:::

::: card
@q Client pe ephemeral port exhaustion kab hota hai aur fix kya hai?
@a Linux default 28,232 ephemeral ports hain aur har closed connection 60 s TIME_WAIT mein port rokta hai, toh ek destination IP:port pe ~470 naye connections/sec ke baad `connect()` "Cannot assign requested address" deta hai. Asli fix connection pooling / keep-alive. Baaki: `tcp_tw_reuse`, port range badhana, zyada destination/source IPs. `tcp_tw_recycle` hat chuka hai, `SO_LINGER 0` hack hai.
:::

::: card
@q Production mein hazaaron CLOSE_WAIT sockets ka matlab?
@a Peer ne FIN bheja, kernel ne ACK kiya, par humari app ne `close()` nahi kiya. Ye app ka socket leak hai: response body consume/close nahi kiya, try-with-resources miss, exception path pe close nahi. Aakhir mein file descriptors khatam ("Too many open files"). Fix code mein hai, kernel tuning mein nahi.
:::

::: card
@q Server ek hi port 443 pe lakhs connections kaise handle karta hai?
@a Connection 4-tuple (src IP, src port, dst IP, dst port) se pehchana jaata hai. Server ka IP:port sab connections ke liye same hai, client ka IP:port alag, toh har connection unique hai. 65K limit ek IP ke local ports ki hai, jo client side pe lagti hai. Server ki asli limits file descriptors, memory (socket buffers) aur CPU hain.
:::

::: card
@q Flow control aur congestion control mein farak?
@a Flow control receiver ko bachata hai: receiver header mein `rwnd` advertise karta hai ki uske buffer mein kitni jagah hai. Congestion control network ko bachata hai: sender khud `cwnd` maintain karta hai loss/RTT signals se (slow start, AIMD). Sender ek waqt mein `min(cwnd, rwnd)` unACKed data rakh sakta hai.
:::

::: card
@q Slow start, congestion avoidance aur fast recovery explain karo.
@a Slow start mein cwnd har RTT double hota hai (Linux pe 10 segments se shuru) jab tak ssthresh na aaye. Phir congestion avoidance: har RTT +1 MSS. 3 duplicate ACKs pe fast retransmit + fast recovery: ssthresh = cwnd/2, cwnd = ssthresh, aur linear growth chalu. Timeout pe ssthresh = cwnd/2 aur cwnd = 1, dobara slow start. Ye AIMD hai, jo flows ke beech fairness laata hai.
:::

::: card
@q CUBIC aur BBR mein kya farak hai?
@a CUBIC loss-based hai (loss = congestion), Linux ka default, loss ke baad cubic curve se window badhata hai. BBR model-based hai: bottleneck bandwidth aur min RTT measure karke usi rate pe pace karta hai, toh lossy/long-haul links pe better throughput aur buffers kam bharta hai. Mainline Linux mein BBRv1 hai; BBRv3 out-of-tree. Congestion control sender decide karta hai.
:::

::: card
@q Nagle's algorithm aur delayed ACK milke kya problem karte hain?
@a Nagle sender pe chhote segments rokta hai jab tak pehle ka data unACKed hai; delayed ACK receiver pe ACK ~40 ms (kuch OS 200 ms) rokta hai. Request do writes mein gayi toh doosra write ACK ka wait karta hai aur ACK delay ho raha hai: har request pe ~40 ms. Fix `TCP_NODELAY` (Java `setTcpNoDelay(true)`) ya poora message ek write mein.
:::

::: card
@q TCP keepalive aur HTTP keep-alive same hain?
@a Nahi. TCP keepalive kernel feature hai jo idle connection pe probes bhejke dekhta hai ki peer zinda hai (Linux default 2 ghante idle ke baad, by default off). HTTP keep-alive (persistent connection) ka matlab ek TCP connection pe kai HTTP requests. Production tip: pool ka idle timeout NAT/LB ke idle timeout se chhota rakho, warna stale connection pe `Connection reset`.
:::

::: card
@q UDP kab choose karoge?
@a Jab handshake ka RTT bachana ho aur reply chhota ho (DNS), jab purana data bekaar ho aur retransmission latency badhaye (voice, video, games), jab apni reliability aur streams banani ho (QUIC/HTTP/3), ya fire-and-forget telemetry (StatsD, syslog). UDP reliability app pe chhodta hai; "unreliable" ka matlab "kabhi mat use karo" nahi.
:::

::: card
@q MTU blackhole kya hai aur kaise pehchanoge?
@a Path ka MTU chhota hai, par firewall ICMP "fragmentation needed / packet too big" block karta hai, toh Path MTU discovery fail aur bade DF packets chupchaap drop. Symptom: handshake aur chhote requests chalte hain, bade responses ya bada cert chain hang. VPN/tunnels pe common. Fix: ICMP allow karo ya MSS clamping.
:::

::: card
@q TLS 1.3 handshake ke messages order mein batao.
@a ClientHello (random, suites, supported_versions, key_share, SNI, ALPN) → ServerHello (chosen suite, key_share) → ab encrypted: EncryptedExtensions, (CertificateRequest agar mTLS), Certificate, CertificateVerify (transcript pe signature), Finished (transcript ka HMAC) → client (Certificate + CertificateVerify agar mTLS) Finished + pehli request. 1 RTT. Server baad mein NewSessionTicket bhejta hai.
:::

::: card
@q Forward secrecy kya hai aur TLS 1.3 ise kaise guarantee karta hai?
@a Forward secrecy = server ki long-term private key baad mein leak ho toh bhi purana recorded traffic decrypt na ho. TLS 1.3 sirf ephemeral (EC)DHE key exchange allow karta hai: har connection ki nayi key pair, kaam ke baad phenk di. Certificate key sirf sign karti hai. TLS 1.2 ka RSA key exchange (secret ko server ki RSA key se encrypt) 1.3 mein hata diya.
:::

::: card
@q 0-RTT kya hai aur iska risk kya hai?
@a Resumption pe client pichhle session ke PSK se pehli flight mein hi request (early data) bhej deta hai, toh TLS ka extra RTT zero. Risk: early data replay ho sakta hai, aur uski forward secrecy kamzor hai. Isliye sirf idempotent requests (GET); non-idempotent pe server `425 Too Early` de aur client full handshake ke baad retry kare.
:::

::: card
@q Post-quantum hybrid key exchange kya hai aur kyun abhi se?
@a "Harvest now, decrypt later": aaj ka recorded traffic future ka quantum computer ECDHE tod ke padh sakta hai. `X25519MLKEM768` X25519 aur ML-KEM-768 dono ka secret combine karta hai, toh attacker ko dono todne padenge. RFC 10024 (2026), Chrome/Firefox/Safari aur OpenSSL 3.5 mein default, Java mein JDK 27 (JEP 527) se default. Cost: ~1.2 KB bada key share, ClientHello ek packet se bada.
:::

::: card
@q Java mein `PKIX path building failed` aaye toh kya check karoge?
@a Matlab chain trusted root tak nahi bani. Check: (1) server full chain bhej raha hai ya sirf leaf (`openssl s_client -showcerts`); missing intermediate browser mein chal jaata hai par Java mein fail. (2) Cert private/corporate CA ka hai toh uska root truststore mein import karo (`keytool -importcert`). (3) TLS-inspecting proxy beech mein hai toh uska root. Kabhi trust-all TrustManager nahi.
:::

::: card
@q Keystore aur truststore mein farak?
@a Keystore mein meri private key + mera cert chain: server ko apni identity dikhane ke liye, aur mTLS client ko. Truststore mein un CAs ke certs jin pe main bharosa karta hoon: server ka cert verify karne ke liye (aur mTLS server pe client cert verify karne ke liye). Java default truststore `cacerts` hai; custom truststore dene pe defaults replace hote hain, add nahi.
:::

::: card
@q Certificate revocation aaj kaise hota hai, aur cert lifetimes ka kya scene hai?
@a Classic: CRL aur OCSP (stapling ke saath). Ab Let's Encrypt ne OCSP band kar diya (2025), revocation CRLs se, browsers apne sets (CRLSets, CRLite) use karte hain, aur trend short-lived certs ka hai. CA/B Forum: max validity 15 Mar 2026 se 200 din, 2027 se 100, 2029 se 47. Isliye ACME automation (cert-manager, ACM) + expiry alerts zaroori.
:::

::: quiz
@q Ek client service ek hi upstream IP:port ko har request pe naya TCP connection khol ke band karti hai. Linux defaults pe (ephemeral range 32768–60999, TIME_WAIT 60 s) roughly kitne naye connections per second ke baad `connect()` fail hone lagega?
@options
- ~65,000
- ~1,075
- ~470
- Koi limit nahi, TIME_WAIT server pe hota hai
@answer 3
@explain 28,232 ports / 60 s ≈ 470. 65K total port space hai, per-second rate nahi; 1,075 tab hota jab range 1024–65535 hoti. Client khud active closer hai, toh TIME_WAIT client pe hi hai.
:::

::: quiz
@q Server ke logs normal hain par `ss` mein hazaaron sockets CLOSE_WAIT state mein jama hain. Sabse likely wajah?
@options
- Network mein packet loss
- Application peer ka FIN aane ke baad socket `close()` nahi kar rahi
- TIME_WAIT timeout bahut bada hai
- SYN flood attack
@answer 2
@explain CLOSE_WAIT ka matlab kernel ne peer ke FIN ka ACK kar diya aur app ke `close()` ka wait hai; ye app ka socket leak hai. TIME_WAIT active closer ki state hai, SYN flood SYN_RECEIVED/accept queue bharta hai, packet loss CLOSE_WAIT nahi banata.
:::

::: quiz
@q TCP Reno mein cwnd = 20 segments hai aur sender ko 3 duplicate ACKs milte hain. Uske baad cwnd aur ssthresh kya honge?
@options
- cwnd = 1, ssthresh = 10
- cwnd = 10, ssthresh = 20
- cwnd = 20, ssthresh = 10
- cwnd = 10, ssthresh = 10
@answer 4
@explain 3 dup ACKs = fast retransmit + fast recovery: ssthresh = cwnd/2 = 10 aur cwnd = ssthresh = 10, phir linear growth. cwnd = 1 timeout pe hota hai, 3 dup ACKs pe nahi.
:::

::: quiz
@q Receiver ka advertised window (`rwnd`) kis cheez ko protect karta hai?
@options
- Receiver ke buffer ko overflow hone se
- Network ke routers ki queues ko
- Sender ke CPU ko
- TLS handshake ko replay se
@answer 1
@explain `rwnd` flow control hai: receiver batata hai uske buffer mein kitni jagah hai. Network ko congestion control (`cwnd`) bachata hai, jo sender khud loss/RTT se decide karta hai.
:::

::: quiz
@q Ek internal RPC client har request ke header aur body ko do alag chhote `write()` calls mein bhejta hai, aur har call pe ~40 ms ka extra delay dikhta hai. Sabse seedha fix?
@options
- TCP keepalive on karna
- Receive buffer (`SO_RCVBUF`) bada karna
- `TCP_NODELAY` on karna ya poora request ek buffered write mein bhejna
- Congestion control CUBIC se BBR karna
@answer 3
@explain Ye Nagle + delayed ACK ka deadlock-jaisa wait hai. Keepalive idle connections ke liye hai, buffer size aur congestion algorithm is 40 ms stall ko nahi chhoote.
:::

::: quiz
@q TLS 1.3 ka full handshake (bina resumption) TCP handshake ke baad kitne RTT leta hai, aur client ka key share kis message mein jaata hai?
@options
- 2 RTT, ClientKeyExchange mein
- 1 RTT, ClientHello mein
- 0 RTT, ClientHello mein
- 1 RTT, client Finished mein
@answer 2
@explain TLS 1.3 mein client ClientHello mein hi `key_share` bhej deta hai, toh 1 RTT. ClientKeyExchange aur 2 RTT TLS 1.2 ke hain. 0-RTT sirf resumption pe early data ke saath hota hai.
:::

::: quiz
@q TLS 1.3 mein 0-RTT early data ke liye kaun si request sabse suitable hai?
@options
- `POST /payments`
- `DELETE /orders/42`
- `POST /login`
- `GET /products?page=2`
@answer 4
@explain Early data replay ho sakta hai, toh sirf safe/idempotent requests. Payment, login aur delete jaise state-changing requests replay hone pe nuksaan karti hain.
:::

::: quiz
@q Forward secrecy kis cheez se aati hai?
@options
- Certificate ki validity chhoti hone se
- Har connection ke liye ephemeral (EC)DHE key pair, jo handshake ke baad discard ho jaata hai
- Server ki RSA public key se pre-master secret encrypt karne se
- OCSP stapling se
@answer 2
@explain Ephemeral key exchange ki wajah se traffic keys long-term certificate key pe depend nahi karti. RSA key exchange ulta hai: private key leak = purana traffic decrypt. Cert lifetime aur OCSP authentication/revocation ke baare mein hain.
:::

::: quiz
@q Ek Spring Boot service ek partner API ko call karti hai. Browser mein partner ki site bilkul theek khulti hai, par Java mein `PKIX path building failed` aata hai. Sabse likely wajah?
@options
- Partner ka server intermediate certificate nahi bhej raha
- Java TLS 1.3 support nahi karta
- Partner ka certificate expire ho gaya hai
- Client ka connect timeout bahut chhota hai
@answer 1
@explain Browsers missing intermediate ko cache/AIA se bhar lete hain, Java nahi, toh "browser OK, Java fail" missing chain ka classic sign hai. Expired cert browser mein bhi error deta; Java 11+ TLS 1.3 support karta hai; timeout alag exception deta hai.
:::

::: quiz
@q `X25519MLKEM768` ke baare mein kaunsa statement sahi hai?
@options
- Ye certificate signatures ko post-quantum bana deta hai
- Ye sirf ML-KEM use karta hai, X25519 hata diya gaya hai
- Ye hybrid key exchange hai: X25519 aur ML-KEM-768 dono ka secret combine hota hai, taaki "harvest now, decrypt later" se bacha ja sake
- Isse ClientHello chhota ho jaata hai
@answer 3
@explain Ye key exchange group hai, signatures nahi; dono algorithms milke secret banate hain taaki ek tootne pe bhi doosra bachaye. ML-KEM-768 ki encapsulation key ~1.2 KB hai, toh ClientHello bada hota hai.
:::
