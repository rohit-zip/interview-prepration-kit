# Docker basics

Docker tum roz chalate ho: `docker compose up`, image build, `docker logs`. Interview mein "Docker kya hai" koi nahi poochta. Poochte hain: container asal mein Linux pe kya hai, image ka layer cache kab toot-ta hai, `docker stop` ke baad Spring app ne graceful shutdown kyun nahi kiya, heap limit se kam hone par bhi pod `OOMKilled` kyun hua, aur `localhost` container ke andar kya matlab rakhta hai. Ye chapter yahi parts gehraai se karta hai: namespaces + cgroups v2 + overlayfs, engine ka stack (dockerd → containerd → runc), images aur digests, build cache, Spring Boot ka production-grade Dockerfile, PID 1 aur signals, JVM in containers, `docker run` ke flags, networking aur storage, ek Compose dev stack (app + Postgres + Redis + Kafka), image security, aur 8 traps. Saare `java run` programs JDK 25 pe chalaye gaye hain; Docker ke command outputs `text` blocks mein realistic transcripts hain. Kubernetes [misc-07](#/topic/misc-07) mein hai, aur JVM memory ka poora naksha [java-15](#/topic/java-15) mein.

## Container asal mein kya hai

Ek line ka jawab: **container ek normal Linux process hai** jise kernel ne teen cheezein di hain: ek alag "view" (namespaces), resources ki limit (cgroups), aur ek alag root filesystem (image layers ka overlay mount). Koi "container" naam ka kernel object nahi hai. Host pe `ps aux` chalao toh tumhara Spring Boot container ek `java` process ki tarah dikhega.

### VM vs container

| | Virtual machine | Container |
|---|---|---|
| Kya virtualize hota hai | Hardware (hypervisor: KVM, Hyper-V, Firecracker) | OS view (kernel features) |
| Kernel | Har VM ka apna guest kernel | Host ka kernel shared |
| Startup | Seconds se minutes (OS boot) | Milliseconds (bas process start) |
| Size | GBs (poora OS) | MBs (sirf userland + app) |
| Isolation | Strong (alag kernel) | Weaker (ek kernel bug sab pe asar daalta hai) |
| Doosra OS | Linux host pe Windows VM chal sakta hai | Linux container ko Linux kernel chahiye |

Mac ya Windows pe Docker Desktop isi liye ek chhota Linux VM chalata hai: containers us VM ke kernel pe chalte hain. Cloud mein dono saath hote hain: EC2 VM ke andar containers, ya AWS Lambda jaisi services jo har workload ko ek Firecracker microVM mein daalti hain taaki multi-tenant isolation VM-level ka ho.

### Namespaces: process ko kya dikhta hai

Namespace kernel ka ek resource "view" hai. Container ke process ko apna alag view milta hai:

| Namespace | Kya alag hota hai | Container mein asar |
|---|---|---|
| `pid` | Process IDs | Container ka pehla process **PID 1** hai; host ke processes dikhte hi nahi |
| `net` | Network stack: interfaces, IPs, routes, ports | Apna `eth0`, apna `localhost`, port 8080 har container mein free |
| `mnt` | Mount points | Apna root filesystem (image), host ka `/` nahi dikhta |
| `uts` | Hostname | `hostname` = container ID ya jo tum do |
| `ipc` | Shared memory, semaphores | Doosre containers ki shared memory nahi dikhti |
| `user` | UID/GID mapping | Container ka root host pe unprivileged user ho sakta hai (rootless, userns-remap) |
| `cgroup` | `/sys/fs/cgroup` ka view | Container ko apni hi cgroup tree dikhti hai |
| `time` | Boot/monotonic clock offsets | Docker default mein use nahi karta |

Docker default mein `user` namespace **use nahi karta**: container ka root (UID 0) host pe bhi UID 0 hai, bas capabilities kam hain. Isiliye non-root `USER` itna zaroori hai (security section).

```text
$ docker run --rm alpine:3.23 ps
PID   USER     TIME  COMMAND
    1 root      0:00 ps

$ docker run --rm --hostname orders-1 alpine:3.23 hostname
orders-1
```

`ps` khud PID 1 hai, kyunki container mein wahi pehla (aur akela) process hai. PID 1 hone ke side effects bade hain (signals, zombies): unpe aage ek poora section hai.

### cgroups v2: kitna milta hai

Namespace batata hai process kya **dekh** sakta hai; cgroup batata hai kitna **use** kar sakta hai. Docker ke flags seedha cgroup v2 files mein likhe jaate hain:

| `docker run` flag | cgroup v2 file | Value | Limit cross hui toh |
|---|---|---|---|
| `--memory=512m` | `memory.max` | `536870912` | Kernel OOM killer process ko `SIGKILL` (exit 137) |
| `--cpus=1.5` | `cpu.max` | `150000 100000` (quota, period µs) | Process **throttle** hota hai: har 100 ms mein 150 ms CPU time, phir wait |
| `--cpu-shares=512` | `cpu.weight` | relative weight | Sirf contention pe matter karta hai, hard limit nahi |
| `--pids-limit=256` | `pids.max` | `256` | Naya thread/process banana fail (`unable to create native thread`) |

```text
$ docker run --rm --memory=512m --cpus=1.5 alpine:3.23 \
    cat /sys/fs/cgroup/memory.max /sys/fs/cgroup/cpu.max
536870912
150000 100000
```

Do baatein jo log bhool jaate hain:

- **Memory limit hard hai, CPU limit soft.** Memory zyada li toh process mara. CPU zyada maanga toh process mara nahi, bas slow hua (throttled). Throttling `cpu.stat` mein dikhta hai (`nr_throttled`, `throttled_usec`): latency spikes ka chhupa hua reason.
- **cgroup v1 ab purana hai.** Docker Engine 29 ne cgroup v1 deprecate kiya, systemd 258 sirf v2 support karta hai, aur Kubernetes 1.35 ka kubelet v1 nodes pe by default start hi nahi hota. Naye answers mein "cgroup v2" bolo; files ke naam (`memory.max`, `cpu.max`) v2 ke hain, v1 ke `memory.limit_in_bytes` jaise nahi.

### Layered filesystem: overlayfs

Image read-only layers ka stack hai. Container start hone pe Docker (asal mein containerd ka snapshotter) ek **overlay mount** banata hai:

- `lowerdir`: image ki layers, read-only, saare containers mein shared.
- `upperdir`: is container ki apni **writable layer**.
- `merged`: dono ka combined view, jo container ka `/` hai.

Read pe kernel upar se neeche dekhta hai, pehli layer jisme file mili wahi jeet-ti hai. Lower layer ki file **modify** karo toh poori file pehle upper mein copy hoti hai (**copy-up**), phir likhi jaati hai. **Delete** karo toh lower layer se file hat nahi sakti (read-only hai), isliye upper mein ek **whiteout** marker banta hai jo use chhupa deta hai. Ek toy overlay:

```java run
import java.util.*;

public class Main {
    static final String WHITEOUT = "<whiteout>";

    // A toy overlay mount: read-only lower layers (image) + one writable upper layer (container)
    static class Overlay {
        final List<Map<String, String>> lowers;               // index 0 = topmost image layer
        final Map<String, String> upper = new TreeMap<>();
        int copyUps = 0;

        Overlay(List<Map<String, String>> lowers) { this.lowers = lowers; }

        String read(String path) {
            if (upper.containsKey(path)) return WHITEOUT.equals(upper.get(path)) ? null : upper.get(path);
            for (Map<String, String> layer : lowers) {         // first layer that has it wins
                if (layer.containsKey(path)) return WHITEOUT.equals(layer.get(path)) ? null : layer.get(path);
            }
            return null;
        }

        void append(String path, String text) {               // modify = copy the whole file up, then write
            String current = read(path);
            if (current == null) throw new IllegalStateException("no such file " + path);
            if (!upper.containsKey(path)) copyUps++;
            upper.put(path, current + text);
        }

        void delete(String path) { upper.put(path, WHITEOUT); }  // lower layers are read-only: hide it

        SortedMap<String, String> merged() {
            SortedMap<String, String> view = new TreeMap<>();
            for (int i = lowers.size() - 1; i >= 0; i--) view.putAll(lowers.get(i));
            view.putAll(upper);
            view.values().removeIf(WHITEOUT::equals);
            return view;
        }
    }

    static int bytes(Map<String, String> layer) {
        return layer.values().stream().filter(v -> !WHITEOUT.equals(v)).mapToInt(String::length).sum();
    }

    public static void main(String[] args) {
        Map<String, String> base = Map.of("/etc/os-release", "ubuntu 24.04", "/opt/java/bin/java", "JRE-binary-bytes");
        Map<String, String> deps = Map.of("/app/lib/spring-core.jar", "jar-bytes-0123456789", "/tmp/installer.tar", "BIG-INSTALLER-FILE-0123456789");
        Map<String, String> cleanup = Map.of("/tmp/installer.tar", WHITEOUT);   // "RUN rm /tmp/installer.tar" in a later layer
        Map<String, String> app = Map.of("/app/application.jar", "app-bytes", "/app/application.yml", "port: 8080");
        List<Map<String, String>> image = List.of(app, cleanup, deps, base);

        int imageBytes = 0;
        for (Map<String, String> layer : image) imageBytes += bytes(layer);
        System.out.println("image bytes, rm in a later RUN : " + imageBytes + " (installer still shipped, only hidden)");
        System.out.println("image bytes, rm in the same RUN: " + (imageBytes - deps.get("/tmp/installer.tar").length()));

        Overlay c1 = new Overlay(image);
        Overlay c2 = new Overlay(image);                      // a second container from the same image
        c1.append("/app/application.yml", ", debug: true");
        c1.delete("/etc/os-release");
        c1.upper.put("/tmp/session.dat", "abc");

        System.out.println("c1 merged view                 : " + c1.merged().keySet());
        System.out.println("c1 upper (writable) layer      : " + c1.upper);
        System.out.println("c1 copy-ups                    : " + c1.copyUps);
        System.out.println("c2 sees application.yml        : " + c2.read("/app/application.yml"));
        System.out.println("c2 sees os-release             : " + c2.read("/etc/os-release"));
        System.out.println("lower layers changed?          : " + !app.get("/app/application.yml").equals("port: 8080"));
    }
}
```

```output
image bytes, rm in a later RUN : 96 (installer still shipped, only hidden)
image bytes, rm in the same RUN: 67
c1 merged view                 : [/app/application.jar, /app/application.yml, /app/lib/spring-core.jar, /opt/java/bin/java, /tmp/session.dat]
c1 upper (writable) layer      : {/app/application.yml=port: 8080, debug: true, /etc/os-release=<whiteout>, /tmp/session.dat=abc}
c1 copy-ups                    : 1
c2 sees application.yml        : port: 8080
c2 sees os-release             : ubuntu 24.04
lower layers changed?          : false
```

Is output se chaar interview points nikalte hain:

1. **Later layer mein `rm` se image chhoti nahi hoti.** `/tmp/installer.tar` deps layer mein abhi bhi hai (96 bytes); whiteout sirf chhupata hai. Download, use aur delete **ek hi `RUN`** mein karo (67 bytes). Isi wajah se `apt-get update && apt-get install ... && rm -rf /var/lib/apt/lists/*` ek line mein likha jaata hai.
2. **Container ki writes uski apni upper layer mein jaati hain.** `c2` ko `c1` ki edit ya delete nahi dikhi, aur image (lower layers) bilkul nahi badli. Container hataya (`docker rm`) toh upper layer bhi gayi: jo data bachana hai woh volume mein rakho.
3. **Copy-up poori file ka hota hai.** 2 GB ki file mein ek byte likho toh pehle 2 GB copy. Databases ka data isiliye kabhi container layer mein nahi, hamesha volume pe.
4. Ek image se 50 containers chalao toh lower layers disk pe **ek hi baar** hain. Containers sasti isi wajah se hain.

### Engine ka stack: CLI se `runc` tak

`docker run` type karne ke baad kaun kya karta hai:

```mermaid
flowchart LR
    CLI["docker CLI"] -->|"REST over /var/run/docker.sock"| D["dockerd"]
    D -->|gRPC| C["containerd"]
    C --> S["containerd-shim-runc-v2"]
    S --> R["runc"]
    R -->|"clone + namespaces + cgroups, then exec"| P["your process (PID 1)"]
    K["kubelet"] -->|"CRI gRPC"| C
```

- **docker CLI**: sirf ek client. Docker socket (`/var/run/docker.sock`) pe dockerd ki REST API call karta hai. Isiliye socket kisi container mein mount karna = us container ko host ka root dena.
- **dockerd**: Docker ka daemon. Images build (BuildKit), networks, volumes, logs, aur API. Container khud nahi chalata, containerd ko bolta hai.
- **containerd**: container lifecycle aur images (pull, store, snapshots). Kubernetes bhi seedha isi se CRI ke through baat karta hai; uske liye Docker hai hi nahi ([misc-07](#/topic/misc-07)).
- **containerd-shim**: har container ke liye ek chhota parent process. Iski wajah se dockerd/containerd restart ho jaayein toh bhi containers chalte rehte hain, aur exit code/stdio sambhale jaate hain.
- **runc**: OCI runtime. Namespaces aur cgroups set karta hai, root filesystem pivot karta hai, phir tumhara command `exec` karke **khud exit** ho jaata hai.

Teen **OCI specs** is stack ko interchangeable banate hain: **runtime-spec** (container kaise chalao: `config.json`), **image-spec** (image ka format: manifest, config, layers), **distribution-spec** (registry API). Isiliye Docker se bani image Kubernetes pe containerd, CRI-O ya Podman, sab pe chalti hai.

::: note
**Docker Engine 29.x** (current; 29.10.2 as of Dec 2026) ke notable changes: fresh installs pe **containerd image store default** (images ab containerd mein store hoti hain, multi-platform images natively), daemon ko kam se kam API v1.44 chahiye (Docker 25+ clients), **cgroup v1 deprecated**, nftables firewall backend experimental, aur Docker Content Trust CLI se hata diya. Release tags ab `docker-v29.x` hain, aur Go module `github.com/moby/moby/client` / `api` mein split ho gaya.
:::

::: interview
"Container aur VM mein kya farak hai? Container ko isolated kaun banata hai?" Crisp jawab: "VM hardware virtualize karta hai, har VM ka apna kernel hai. Container ek normal Linux process hai jo host kernel share karta hai; use isolated banate hain **namespaces** (kya dikhta hai: pid, net, mnt, uts, ipc, user, cgroup), **cgroups v2** (kitna use kar sakta hai: memory.max, cpu.max, pids.max), aur ek **overlay filesystem** (image ki read-only layers + container ki writable layer). Isiliye container milliseconds mein start hota hai par isolation VM se kamzor hai: ek kernel exploit sab containers ko chhoo sakta hai. Strong multi-tenant isolation ke liye microVMs (Firecracker) ya gVisor jaise sandboxes."
:::

## Images: layers, digests aur tags

### Content addressing: naam nahi, hash

Image ka har hissa uske content ke **SHA-256 hash** (digest) se pehchana jaata hai: har layer (tar), image config (JSON), aur manifest. Hash content se aata hai, toh same content = same digest, chahe kisi bhi machine pe bana ho. Ek byte badla toh poora naya digest:

```java run
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.HexFormat;

public class Main {
    static String sha256(String s) throws Exception {
        byte[] hash = MessageDigest.getInstance("SHA-256").digest(s.getBytes(StandardCharsets.UTF_8));
        return "sha256:" + HexFormat.of().formatHex(hash);
    }

    static String shortId(String digest) {               // docker shows the first 12 hex chars
        return digest.substring(7, 19);
    }

    public static void main(String[] args) throws Exception {
        // 1. Sanity check against the published FIPS 180-2 test vector for "abc"
        System.out.println("sha256(\"abc\") = " + sha256("abc"));

        // 2. Two versions of the same layer content: one byte differs (0 -> 1)
        String layerV1 = "/app/application.yml\nserver.port: 8080\n";
        String layerV2 = "/app/application.yml\nserver.port: 8081\n";
        String d1 = sha256(layerV1), d2 = sha256(layerV2);
        int same = 0;
        for (int i = 7; i < d1.length(); i++) if (d1.charAt(i) == d2.charAt(i)) same++;
        System.out.println("layer v1 = " + d1);
        System.out.println("layer v2 = " + d2);
        System.out.println("hex chars in the same position: " + same + " of 64");

        // 3. The image config lists its layers by digest, so the image digest changes too
        String base = sha256("ubuntu rootfs + JRE files");
        String configV1 = "{\"rootfs\":{\"type\":\"layers\",\"diff_ids\":[\"" + base + "\",\"" + d1 + "\"]}}";
        String configV2 = "{\"rootfs\":{\"type\":\"layers\",\"diff_ids\":[\"" + base + "\",\"" + d2 + "\"]}}";
        System.out.println("base layer  : " + shortId(base) + " (unchanged, reused from cache and registry)");
        System.out.println("image v1 id : " + shortId(sha256(configV1)));
        System.out.println("image v2 id : " + shortId(sha256(configV2)));
    }
}
```

```output
sha256("abc") = sha256:ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad
layer v1 = sha256:a5fa45f116879b5f4a3c25faa77b6191fe52a23583aa7eb558b7ad663142b225
layer v2 = sha256:0ea68700af95916d30eb019bffd4ae112fbbfad2ceaf52adb43e33901ae0518b
hex chars in the same position: 3 of 64
base layer  : 81c360298fd1 (unchanged, reused from cache and registry)
image v1 id : 5618c850a090
image v2 id : dfd4691840cd
```

Pehli line FIPS 180-2 ka official test vector hai (`ba7816bf...15ad`), toh `MessageDigest` wahi SHA-256 hai jo Docker aur registries use karte hain (`shasum -a 256` bhi yahi deta hai). Port 8080 → 8081, ek character ka farak, aur 64 mein se sirf 3 hex characters same position pe bache: itna to random chance se bhi milta (64/16 = 4). Ye **avalanche effect** hai. Aur kyunki image config layers ko digest se list karta hai, layer badli toh image ka ID bhi badla, jabki base layer ka digest wahi raha. Registry push/pull isi pe chalta hai: jo layer digest registry ke paas pehle se hai, woh dobara upload/download nahi hoti.

### Manifest, config aur multi-arch index

Registry mein ek image teen tarah ke objects hai. **Manifest** batata hai config kaunsa hai aur layers kaunsi (sab digest se):

```json
{
  "schemaVersion": 2,
  "mediaType": "application/vnd.oci.image.manifest.v1+json",
  "config": {
    "mediaType": "application/vnd.oci.image.config.v1+json",
    "digest": "sha256:5618c850a090e1b2d6a3f4c7b8e9d0a1f2c3b4a5d6e7f8091a2b3c4d5e6f7a8b",
    "size": 6214
  },
  "layers": [
    {
      "mediaType": "application/vnd.oci.image.layer.v1.tar+gzip",
      "digest": "sha256:81c360298fd1c4ab2e7f90d3b6a51e8c7d24f9a0b3e6c1d8f2a5b7c9e0d4f613",
      "size": 29724688
    },
    {
      "mediaType": "application/vnd.oci.image.layer.v1.tar+gzip",
      "digest": "sha256:a5fa45f116879b5f4a3c25faa77b6191fe52a23583aa7eb558b7ad663142b225",
      "size": 412
    }
  ]
}
```

Multi-arch image ke liye ek level upar **image index** (Docker ki bhasha mein "manifest list") hota hai: har platform ka alag manifest. `docker pull eclipse-temurin:25-jre` Mac M-series pe `arm64` wala manifest laata hai aur Intel server pe `amd64` wala, tag same:

```json
{
  "schemaVersion": 2,
  "mediaType": "application/vnd.oci.image.index.v1+json",
  "manifests": [
    {
      "mediaType": "application/vnd.oci.image.manifest.v1+json",
      "digest": "sha256:3b1f0a9c8d7e6f5a4b3c2d1e0f9a8b7c6d5e4f3a2b1c0d9e8f7a6b5c4d3e2f1a",
      "size": 1043,
      "platform": { "architecture": "amd64", "os": "linux" }
    },
    {
      "mediaType": "application/vnd.oci.image.manifest.v1+json",
      "digest": "sha256:7c2e5d8a1b4f6e9c3a0d2b5e8f1c4a7d0e3b6f9c2a5d8e1b4c7f0a3d6e9b2c5f",
      "size": 1043,
      "platform": { "architecture": "arm64", "os": "linux", "variant": "v8" }
    }
  ]
}
```

Do IDs confuse karte hain: layer ka **digest** compressed tar ka hash hai (registry yahi store karti hai), jabki config ke `diff_ids` **uncompressed** tar ke hash hain (disk pe extract ki hui layer). Aur `docker images` ka "IMAGE ID" classic store mein config ka digest tha; Docker 29 ke containerd image store mein ye index/manifest ka digest dikhata hai. Interview mein bas itna bolo: "sab content-addressed hai, aur tag ek mutable pointer hai digest ki taraf."

### Tags vs digests

**Tag ek mutable naam hai**, digest immutable. `eclipse-temurin:25-jre` aaj jis digest pe hai, agle hafte security patch ke baad doosre pe hoga. `latest` koi magic nahi: bas wo tag jo tumne naam na diya toh default lag jaata hai. "Newest" ki koi guarantee nahi.

```bash
# What does the tag point to right now? (index digest + per-platform manifests)
docker buildx imagetools inspect eclipse-temurin:25-jre

# Pin by digest: the same bytes on every machine, forever
docker pull eclipse-temurin:25-jre@sha256:<digest>

# Tag and push your own image with an immutable version (plus the git sha)
docker tag orders-service:dev registry.example.com/shop/orders-service:1.4.2
docker push registry.example.com/shop/orders-service:1.4.2
```

Production rule: deploy **immutable version tags** (`1.4.2`, ya `1.4.2-3f9c2ab` git sha ke saath) ya digests; `latest` kabhi nahi. Dockerfile ke `FROM` mein `tag@sha256:...` likho toh build reproducible hota hai, aur Renovate/Dependabot jaise tools digest update ka PR khol dete hain. Tag likhna padhne mein aasaan hai, digest likhna bharose mein.

### Multi-arch: `exec format error`

Mac (Apple Silicon) pe `docker build` by default **arm64** image banata hai. Wo image amd64 Kubernetes node pe chalao toh container turant mar jaata hai:

```text
exec /opt/java/openjdk/bin/java: exec format error
```

Fix: dono platforms ke liye build karo (BuildKit QEMU emulation ya native builders use karta hai) aur ek index push karo:

```bash
docker buildx build \
  --platform linux/amd64,linux/arm64 \
  -t registry.example.com/shop/orders-service:1.4.2 \
  --push .
```

Java yahan aasaan hai: jar platform-independent hai, sirf base image (JRE) ka platform badalta hai, aur official JRE images dono arch ke liye aati hain. AWS Graviton (arm64) instances sasti padti hain, toh multi-arch image hona aaj default expectation hai.

### Build cache: kab toot-ta hai

BuildKit har instruction ke liye ek **cache key** banata hai: pichhle step ki key + instruction ka text + (`COPY`/`ADD` ke liye) copy hone wali files ka checksum. Key match hui toh step skip ("CACHED"). Ek step miss hua toh uski key badli, aur kyunki agle step ki key pichhli key pe depend karti hai, **uske baad ka har step dobara chalta hai**. Ye chain ek toy mein:

```java run
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.*;

public class Main {
    // A toy BuildKit-style cache: key(step) = hash(key(previous step) + instruction + hash of copied files)
    static String sha(String s) throws Exception {
        byte[] h = MessageDigest.getInstance("SHA-256").digest(s.getBytes(StandardCharsets.UTF_8));
        return HexFormat.of().formatHex(h);
    }

    // The files a COPY source matches: "." = everything, "src/" = a prefix, otherwise one exact file
    static String filesHash(String src, SortedMap<String, String> context) throws Exception {
        StringBuilder sb = new StringBuilder();
        for (var e : context.entrySet()) {
            String path = e.getKey();
            boolean match = src.equals(".") || (src.endsWith("/") ? path.startsWith(src) : path.equals(src));
            if (match) sb.append(path).append('=').append(sha(e.getValue())).append(';');
        }
        return sha(sb.toString());
    }

    static void build(String label, List<String> dockerfile, SortedMap<String, String> context,
                      Set<String> cache) throws Exception {
        System.out.println(label);
        String parent = "";
        for (String step : dockerfile) {
            String key = parent + "|" + step;
            if (step.startsWith("COPY ")) key += "|" + filesHash(step.split(" ")[1], context);
            key = sha(key);
            boolean hit = cache.contains(key);
            cache.add(key);
            System.out.printf("  %-6s %s%n", hit ? "CACHED" : "BUILD", step);
            parent = key;
        }
    }

    public static void main(String[] args) throws Exception {
        SortedMap<String, String> context = new TreeMap<>(Map.of(
                "pom.xml", "<dependencies>spring-boot-starter-web 4.2.0</dependencies>",
                "src/main/java/OrderService.java", "class OrderService { int version = 1; }",
                "src/main/resources/application.yml", "server.port: 8080"));

        List<String> naive = List.of(
                "FROM eclipse-temurin:25-jdk",
                "WORKDIR /workspace",
                "COPY . .",
                "RUN ./mvnw dependency:go-offline",
                "RUN ./mvnw package");
        List<String> ordered = List.of(
                "FROM eclipse-temurin:25-jdk",
                "WORKDIR /workspace",
                "COPY pom.xml .",
                "RUN ./mvnw dependency:go-offline",
                "COPY src/ src/",
                "RUN ./mvnw package");

        Set<String> naiveCache = new HashSet<>(), orderedCache = new HashSet<>();
        build("naive, first build:", naive, context, naiveCache);
        build("ordered, first build:", ordered, context, orderedCache);

        context.put("src/main/java/OrderService.java", "class OrderService { int version = 2; }"); // one code edit
        build("naive, after a code change:", naive, context, naiveCache);
        build("ordered, after a code change:", ordered, context, orderedCache);

        context.put("pom.xml", "<dependencies>spring-boot-starter-web 4.2.1</dependencies>");   // dependency bump
        build("ordered, after a pom.xml change:", ordered, context, orderedCache);
    }
}
```

```output
naive, first build:
  BUILD  FROM eclipse-temurin:25-jdk
  BUILD  WORKDIR /workspace
  BUILD  COPY . .
  BUILD  RUN ./mvnw dependency:go-offline
  BUILD  RUN ./mvnw package
ordered, first build:
  BUILD  FROM eclipse-temurin:25-jdk
  BUILD  WORKDIR /workspace
  BUILD  COPY pom.xml .
  BUILD  RUN ./mvnw dependency:go-offline
  BUILD  COPY src/ src/
  BUILD  RUN ./mvnw package
naive, after a code change:
  CACHED FROM eclipse-temurin:25-jdk
  CACHED WORKDIR /workspace
  BUILD  COPY . .
  BUILD  RUN ./mvnw dependency:go-offline
  BUILD  RUN ./mvnw package
ordered, after a code change:
  CACHED FROM eclipse-temurin:25-jdk
  CACHED WORKDIR /workspace
  CACHED COPY pom.xml .
  CACHED RUN ./mvnw dependency:go-offline
  BUILD  COPY src/ src/
  BUILD  RUN ./mvnw package
ordered, after a pom.xml change:
  CACHED FROM eclipse-temurin:25-jdk
  CACHED WORKDIR /workspace
  BUILD  COPY pom.xml .
  BUILD  RUN ./mvnw dependency:go-offline
  BUILD  COPY src/ src/
  BUILD  RUN ./mvnw package
```

(Toy mein `mvnw` aur `.mvn/` files chhod di hain; asli Dockerfile neeche hai.) Naive Dockerfile mein ek Java file badli aur `COPY . .` miss hua, toh **saari dependencies dobara download** hui: CI pe har build minutes kha jaata hai. Ordered version mein code edit pe dependency step cached raha. Aakhri build dekho: sirf `pom.xml` badla, par `COPY src/ src/` bhi rebuild hua, jabki `src/` same thi. Kyunki uski key pichhle step ki key pe tiki hai. Rules:

- **Kam badalne wali cheezein upar, zyada badalne wali neeche**: base image → OS packages → build files (`pom.xml`, `build.gradle`, wrapper) → dependency download → source → build.
- `COPY . .` jitna late ho sake, aur `.dockerignore` ke saath (warna `.git` ya `target/` ka har change cache tod dega).
- `RUN` ka cache key **sirf command text** hai, uska network result nahi. `RUN apt-get update` mahino purane cache se aa sakta hai; isliye `update` aur `install` ek hi `RUN` mein.
- BuildKit ka **cache mount** (`RUN --mount=type=cache,target=/root/.m2`) layer cache se alag hai: `pom.xml` badalne pe step dobara chalega, par `~/.m2` builds ke beech bacha rahega, toh sirf nayi dependencies download hongi. CI mein layer cache ko registry mein export karna (`--cache-to`/`--cache-from type=registry`) bhi common hai.

## Spring Boot ka Dockerfile, sahi tareeke se

### Poora Dockerfile

Ek `orders-service` (Spring Boot 4.x, Maven, Java 25) ke liye production-grade Dockerfile. Har line ke peeche ek interview sawaal hai, isliye neeche line-by-line "kyun" bhi hai:

```dockerfile
# syntax=docker/dockerfile:1

# ---------- stage 1: build the jar with the full JDK ----------
FROM eclipse-temurin:25-jdk AS build
WORKDIR /workspace

# 1. Build files first: this layer changes only when dependencies change
COPY mvnw pom.xml ./
COPY .mvn/ .mvn/
RUN --mount=type=cache,target=/root/.m2 ./mvnw -B -q dependency:go-offline

# 2. Source next: a code edit rebuilds only from here
COPY src/ src/
RUN --mount=type=cache,target=/root/.m2 ./mvnw -B -q package -DskipTests

# 3. Split the fat jar into layers (Spring Boot 3.3+ "tools" jar mode)
RUN cp target/*.jar application.jar \
    && java -Djarmode=tools -jar application.jar extract --layers --destination extracted

# 4. A tiny health-check client: the JRE image ships without curl or wget
COPY docker/HealthCheck.java docker/
RUN javac -d hc docker/HealthCheck.java

# ---------- stage 2: runtime image with only a JRE ----------
FROM eclipse-temurin:25-jre
RUN groupadd --system --gid 10001 app \
    && useradd --system --uid 10001 --gid app --no-create-home app
WORKDIR /app

# Least-changing layers first, so a code change re-ships only the last one
COPY --from=build /workspace/extracted/dependencies/ ./
COPY --from=build /workspace/extracted/spring-boot-loader/ ./
COPY --from=build /workspace/extracted/snapshot-dependencies/ ./
COPY --from=build /workspace/extracted/application/ ./
COPY --from=build /workspace/hc/ /opt/hc/

USER app
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 \
  CMD ["java", "-Xmx16m", "-XX:TieredStopAtLevel=1", "-cp", "/opt/hc", "HealthCheck", "http://localhost:8080/actuator/health/readiness"]

# Exec form: java is PID 1 and receives SIGTERM directly
ENTRYPOINT ["java", "-XX:MaxRAMPercentage=75", "-XX:+ExitOnOutOfMemoryError", "-jar", "application.jar"]
```

Health check client (`docker/HealthCheck.java`), sirf JDK ka `HttpClient`:

```java
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;

public class HealthCheck {
    public static void main(String[] args) {
        try {
            HttpClient client = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(2)).build();
            HttpRequest request = HttpRequest.newBuilder(URI.create(args[0])).timeout(Duration.ofSeconds(2)).build();
            int status = client.send(request, HttpResponse.BodyHandlers.discarding()).statusCode();
            System.exit(status == 200 ? 0 : 1);          // 0 = healthy, 1 = unhealthy
        } catch (Exception e) {
            System.exit(1);
        }
    }
}
```

Aur `.dockerignore` (build context se kya bahar rahe):

```text
.git
.idea
*.iml
target/
build/
**/*.log
.env
docker-compose.override.yml
```

### Line by line: kyun

- **`# syntax=docker/dockerfile:1`**: BuildKit ko latest stable 1.x Dockerfile frontend use karne ko bolta hai (Dec 2026 mein 1.29). Cache mounts, secret mounts, heredocs, `COPY --link` jaise features isi frontend se aate hain, Docker Engine ke version se nahi.
- **Multi-stage**: build stage mein JDK, Maven, source code, `~/.m2`; runtime stage mein sirf JRE + extracted app. Final image mein compiler, build tools aur source nahi jaate: chhoti image, kam CVEs. `COPY --from=build` sirf zaroori files laata hai. `docker build --target build .` se sirf pehla stage bhi bana sakte ho (CI mein tests chalane ke liye).
- **Build files pehle, source baad mein**: upar wala cache toy. `dependency:go-offline` saari dependencies ek layer mein le aata hai, toh code edit pe woh step cached rehta hai. Cache mount ke saath `~/.m2` builds ke beech bhi bacha rehta hai.
- **`-DskipTests`**: tests CI ke pipeline step mein chalao (ya ek alag `test` stage mein), image build mein nahi. Tests Docker/Testcontainers maangte hain ([spring-17](#/topic/spring-17)), jo build container ke andar aasaan nahi.
- **`jarmode=tools extract --layers`**: Spring Boot ka fat jar ek blob hai: ek line code badli toh poora 60 MB jar naya layer. Extract karne se chaar folders bante hain: `dependencies` (release jars, mahino nahi badalte), `spring-boot-loader`, `snapshot-dependencies` (`-SNAPSHOT` jars), `application` (tumhara code, har build badalta hai). Har folder ek alag `COPY`, toh har alag layer. Normal release mein registry ko sirf `application` layer (kuch sau KB) push hoti hai, aur nodes sirf wahi pull karte hain. Ye Boot 3.3+ ka tareeka hai; purana `-Djarmode=layertools` deprecated hai. Extracted layout mein `application.jar` sirf tumhara code aur `lib/` ke references rakhta hai, isliye `java -jar application.jar` hi chalate hain, fat jar nahi.
- **`eclipse-temurin:25-jre`**: JDK nahi, JRE. Runtime pe `javac` ki zaroorat nahi. Ubuntu-based hai (glibc), toh native libraries (Netty tcnative, Snappy) bina jhanjhat chalti hain.
- **Non-root `USER`**: Docker default mein user namespace use nahi karta, toh container ka root host kernel ki nazar mein UID 0 hai. Container escape bug + root = host compromise. UID 10001 fixed rakha taaki Kubernetes ka `runAsNonRoot` aur volume permissions predictable rahein. App files root ke owned hain aur `app` user unhe sirf padh sakta hai: attacker app ka code overwrite nahi kar sakta.
- **`EXPOSE 8080`**: sirf documentation hai. Port publish nahi karta; woh `-p` karta hai.
- **`HEALTHCHECK`**: Docker aur Compose container ko `healthy`/`unhealthy` mark karte hain (`docker ps` mein dikhta hai, Compose ka `depends_on: condition: service_healthy` isi pe chalta hai). Temurin JRE image mein `curl`/`wget` nahi hain (unke Dockerfile mein install ke baad purge ho jaate hain), toh `CMD curl ...` wala health check **hamesha fail** hoga. Yahan ek chhoti compiled Java class hai; `-Xmx16m` isliye kyunki health check ka JVM bhi **usi container ki memory limit** mein chalta hai. **Kubernetes `HEALTHCHECK` ko ignore karta hai** aur apne probes use karta hai ([misc-07](#/topic/misc-07)); image sirf K8s pe jaani ho toh ise hata bhi sakte ho.
- **Exec-form `ENTRYPOINT`**: `java` khud PID 1 banta hai aur `docker stop` ka `SIGTERM` seedha JVM ko milta hai, jisse Spring ka graceful shutdown chalta hai. Agla section isi pe hai.
- **JVM flags `ENTRYPOINT` mein, `JAVA_TOOL_OPTIONS` mein nahi**: exec form mein `$JAVA_OPTS` jaisa variable expand **nahi** hota (shell hai hi nahi). Runtime pe flags badalne hon toh `JAVA_TOOL_OPTIONS` env do; JVM use khud padhta hai. Par dhyan: woh container ke **har** JVM pe lagta hai, health check wale pe bhi.

::: tip
Java 25+ pe startup tez karne ke liye Spring Boot docs ek **AOT cache** training run suggest karte hain: runtime stage mein `RUN java -XX:AOTCacheOutput=app.aot -Dspring.context.exit=onRefresh -jar application.jar`, phir `ENTRYPOINT ["java", "-XX:AOTCache=app.aot", "-jar", "application.jar"]`. Context refresh ke baad app exit ho jaati hai, aur loaded/linked classes cache file mein aa jaati hain. Java 24 se pehle iska purana roop CDS (`-XX:ArchiveClassesAtExit`) tha. Extracted layout isi liye "AOT cache friendly" kaha jaata hai.
:::

### Build aur run

```bash
# Build (BuildKit is the default builder since Engine 23)
docker build -t orders-service:1.4.2 .

# Run: publish the port, cap memory and CPU, remove the container on exit
docker run --rm --name orders -p 8080:8080 --memory=1g --cpus=2 \
  -e SPRING_PROFILES_ACTIVE=prod orders-service:1.4.2

# What did each layer add, and how big is it?
docker history orders-service:1.4.2
```

```text
$ docker history orders-service:1.4.2
IMAGE          CREATED         CREATED BY                                      SIZE      COMMENT
3f2a9c1d7b40   2 minutes ago   ENTRYPOINT ["java" "-XX:MaxRAMPercentage=75"…   0B        buildkit.dockerfile.v0
<missing>      2 minutes ago   HEALTHCHECK &{["CMD" "java" "-Xmx16m" "-XX:T…   0B        buildkit.dockerfile.v0
<missing>      2 minutes ago   EXPOSE map[8080/tcp:{}]                         0B        buildkit.dockerfile.v0
<missing>      2 minutes ago   USER app                                        0B        buildkit.dockerfile.v0
<missing>      2 minutes ago   COPY /workspace/hc/ /opt/hc/ # buildkit         8.19kB    buildkit.dockerfile.v0
<missing>      2 minutes ago   COPY /workspace/extracted/application/ ./ #…    214kB     buildkit.dockerfile.v0
<missing>      3 days ago      COPY /workspace/extracted/snapshot-dependenc…   0B        buildkit.dockerfile.v0
<missing>      3 days ago      COPY /workspace/extracted/spring-boot-loader…   460kB     buildkit.dockerfile.v0
<missing>      3 days ago      COPY /workspace/extracted/dependencies/ ./ #…   58.3MB    buildkit.dockerfile.v0
<missing>      3 days ago      WORKDIR /app                                    0B        buildkit.dockerfile.v0
<missing>      3 days ago      RUN /bin/sh -c groupadd --system --gid 10001…   4.1kB     buildkit.dockerfile.v0
<missing>      2 weeks ago     ...base image layers (Ubuntu 24.04 + Temurin JRE 25)...
```

"3 days ago" wali layers is build mein cache se aayin: teen din se dependencies nahi badlin. Is release mein registry ko sirf ~214 kB ki `application` layer push hui.

### Instructions jo confuse karte hain

**CMD vs ENTRYPOINT**: dono milke container ka command banate hain. `ENTRYPOINT` = executable, `CMD` = uske default arguments.

| Dockerfile | `docker run img` | `docker run img --debug` |
|---|---|---|
| `CMD ["java", "-jar", "app.jar"]` | `java -jar app.jar` | `--debug` (CMD poora replace, aur `--debug` command nahi hai: fail) |
| `ENTRYPOINT ["java", "-jar", "app.jar"]` | `java -jar app.jar` | `java -jar app.jar --debug` (args append) |
| `ENTRYPOINT ["java", "-jar", "app.jar"]` + `CMD ["--server.port=8080"]` | `java -jar app.jar --server.port=8080` | `java -jar app.jar --debug` (CMD replace hua) |

`ENTRYPOINT` ko runtime pe badalne ke liye `docker run --entrypoint sh img` chahiye. App images ke liye `ENTRYPOINT` (exec form) + optional default args `CMD` mein: ye standard pattern hai.

**Shell form vs exec form**:

| | Shell form | Exec form |
|---|---|---|
| Likhte kaise | `ENTRYPOINT java -jar app.jar` | `ENTRYPOINT ["java", "-jar", "app.jar"]` |
| Asal mein chalta hai | `/bin/sh -c "java -jar app.jar"` | `java -jar app.jar` seedha |
| PID 1 kaun | `sh` (jab tak shell khud `exec` na kare) | `java` |
| `$VAR` expand | Haan (shell karta hai) | Nahi |
| `SIGTERM` | Shell ko jaata hai, aksar JVM tak nahi pahunchta | JVM ko seedha |
| `docker run img extra-args` | Args ignore hote hain | Args append hote hain |

Exec form JSON array hai, toh **double quotes** zaroori: `['java']` (single quotes) JSON nahi hai, Docker use chupchaap shell form maan leta hai.

**Baaki jodiyaan:**

- **`COPY` vs `ADD`**: `COPY` sirf local files copy karta hai. `ADD` extra magic karta hai: local tar archive auto-extract, aur remote URL/Git repo fetch. Magic surprise deta hai, toh default `COPY`; `ADD` sirf jab tar extract chahiye ya checksum ke saath URL (`ADD --checksum=sha256:... https://...`).
- **`ARG` vs `ENV`**: `ARG` sirf **build time** pe hai (`docker build --build-arg VERSION=1.4.2`), final container mein nahi. `ENV` image mein bake hota hai aur runtime pe bhi rehta hai (`docker run -e` se override). **Dono mein secrets kabhi mat daalo**: dono `docker history`/`docker inspect` mein dikh jaate hain (security section).
- **`WORKDIR`** directory bana deta hai; `RUN cd /app` agle `RUN` tak nahi tikta (har `RUN` naya shell hai).
- **`COPY --link`**: layer ko pichhli layers se independent banata hai, toh base image badalne pe bhi woh layer dobara nahi banti (rebase). Multi-stage `COPY --from` ke saath kaam ka hai.
- **Heredocs** (`RUN <<EOF ... EOF`): lambe shell scripts bina `&& \` ki seedhi ke. Ek heredoc = ek layer.
- **`STOPSIGNAL`**: `docker stop` ka signal badalta hai (default `SIGTERM`). Java ke liye default theek hai.

### PID 1, signals aur zombies

`docker stop orders` ye karta hai: container ke **PID 1** ko `SIGTERM` bhejo, 10 second (default, `--time`/`-t` se badlo) intezaar karo, phir `SIGKILL`. Kubernetes bhi yahi karta hai (`terminationGracePeriodSeconds`, default 30 s). Toh poora graceful shutdown is baat pe tika hai ki **SIGTERM JVM tak pahunche**. JVM `SIGTERM` pe shutdown hooks chalata hai, aur Spring Boot ka graceful shutdown (requests drain karna, Kafka consumer band karna, Hikari pool close) usi hook se chalta hai. Teen scenarios, asli processes ke saath:

```java run
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.util.concurrent.TimeUnit;

public class Main {
    // The "app" we stop: registers a shutdown hook (Spring's graceful shutdown hangs off the same JVM hook)
    static final String APP = """
            public class App {
                public static void main(String[] args) throws Exception {
                    Runtime.getRuntime().addShutdownHook(new Thread(() ->
                            System.out.println("app: shutdown hook ran (drain requests, close pools, flush logs)")));
                    System.out.println("app: started");
                    Thread.sleep(60_000);                   // pretend to serve traffic
                }
            }
            """;
    static final String JAVA = Path.of(System.getProperty("java.home"), "bin", "java").toString();

    static BufferedReader output(Process p) {
        return new BufferedReader(new InputStreamReader(p.getInputStream(), StandardCharsets.UTF_8));
    }

    // Exec form: the JVM itself receives the signal
    static void stopJvm(Path src, boolean kill) throws Exception {
        Process p = new ProcessBuilder(JAVA, src.toString()).redirectErrorStream(true).start();
        BufferedReader out = output(p);
        System.out.println("  " + out.readLine());          // wait until the app is up
        if (kill) p.toHandle().destroyForcibly();            // SIGKILL
        else p.toHandle().destroy();                         // SIGTERM
        for (String line; (line = out.readLine()) != null; ) System.out.println("  " + line);
        p.waitFor(10, TimeUnit.SECONDS);
        System.out.println("  exit code = " + p.exitValue());
    }

    // Shell form without exec: the shell gets the signal, the JVM never does
    static void stopThroughShell(Path src) throws Exception {
        Process sh = new ProcessBuilder("/bin/sh", "-c", JAVA + " " + src + "; echo 'shell: java exited'")
                .redirectErrorStream(true).start();
        BufferedReader out = output(sh);
        System.out.println("  " + out.readLine());
        ProcessHandle jvm = sh.toHandle().children().findFirst().orElseThrow();
        sh.toHandle().destroy();                             // SIGTERM to the shell only
        sh.waitFor(10, TimeUnit.SECONDS);
        System.out.println("  shell exit code = " + sh.exitValue() + ", JVM still running = " + jvm.isAlive());
        jvm.destroyForcibly();                               // what docker does after the grace period
        for (String line; (line = out.readLine()) != null; ) System.out.println("  " + line);
        jvm.onExit().get(10, TimeUnit.SECONDS);
        System.out.println("  JVM killed with SIGKILL, shutdown hook never ran");
    }

    public static void main(String[] args) throws Exception {
        Path dir = Files.createTempDirectory("signals");
        Path src = dir.resolve("App.java");
        Files.writeString(src, APP);

        System.out.println("1. SIGTERM to the JVM (docker stop + exec-form ENTRYPOINT):");
        stopJvm(src, false);
        System.out.println("2. SIGKILL to the JVM (grace period over, or the OOM killer):");
        stopJvm(src, true);
        System.out.println("3. SIGTERM to a shell that started java without exec:");
        stopThroughShell(src);

        Files.delete(src);
        Files.delete(dir);
    }
}
```

```output
1. SIGTERM to the JVM (docker stop + exec-form ENTRYPOINT):
  app: started
  app: shutdown hook ran (drain requests, close pools, flush logs)
  exit code = 143
2. SIGKILL to the JVM (grace period over, or the OOM killer):
  app: started
  exit code = 137
3. SIGTERM to a shell that started java without exec:
  app: started
  shell exit code = 143, JVM still running = true
  JVM killed with SIGKILL, shutdown hook never ran
```

Program child JVMs start karke unhe asli signals bhejta hai (`ProcessHandle.destroy()` = `SIGTERM`, `destroyForcibly()` = `SIGKILL`). Exit codes ka formula: **signal se mara = 128 + signal number**. `SIGTERM` = 15 → **143**, `SIGKILL` = 9 → **137**. Toh `docker ps -a` ya `kubectl describe pod` mein 137 dikhe toh process ko kisi ne `SIGKILL` maara: OOM killer, ya grace period khatam. 143 matlab `SIGTERM` pe saaf band hua.

Scenario 3 asli bug hai. Signal shell ko gaya, shell mar gaya, JVM ko pata hi nahi chala, aur aakhir mein `SIGKILL` se mara: in-flight requests beech mein kati, Kafka offsets commit nahi hue. Container mein ye aur bura hai, kyunki wahan shell **PID 1** hai. Linux PID 1 ko woh signals deliver hi nahi karta jinka usne handler install nahi kiya, toh `sh` `SIGTERM` ko seedha **ignore** kar deta hai. Result: `docker stop` hamesha poore 10 s atakta hai, phir 137.

Ye kab hota hai:

- **Shell-form `ENTRYPOINT`/`CMD`**. Kuch shells (bash, naya dash) `sh -c` ka akela command khud `exec` kar dete hain, toh kabhi-kabhi "chal jaata hai". Par `&&` ya `;` laga, ya base image ka shell alag nikla, toh nahi. Is pe bharosa mat karo.
- **Entrypoint script jo `java` ko `exec` ke bina chalata hai.** Fix: aakhri line mein `exec`:

```bash
#!/bin/sh
set -eu
# Read secrets or compute flags here, then hand PID 1 over to the JVM
export JAVA_TOOL_OPTIONS="-XX:MaxRAMPercentage=${HEAP_PERCENT:-75}"
exec java -jar /app/application.jar "$@"
```

`exec` shell process ko `java` se **replace** kar deta hai: PID wahi rehta hai (1), ab woh JVM hai.

**Zombies aur `--init`**: PID 1 ka ek aur kaam hai: orphan child processes ko "reap" karna (`wait()` karke unka exit status lena). Warna woh **zombie** ban ke process table mein pade rehte hain. JVM ye kaam nahi karta. Normal Spring app child processes nahi banata, toh farak nahi padta. Par agar app `ProcessBuilder` se scripts chalaati hai, ya ek shell wrapper hai, toh `docker run --init` do (ya Compose mein `init: true`): Docker ek chhota init (`tini`) PID 1 banata hai jo signals forward karta hai aur zombies reap karta hai. Kubernetes mein `--init` nahi hai; wahan image mein `tini` daalo ya `shareProcessNamespace` ke saath pause container reaper ban jaata hai.

::: interview
"`docker stop` ke baad meri Spring app 10 second atakti hai aur logs mein graceful shutdown nahi dikhta. Kyun?" Jawab: "Sabse common reason: JVM PID 1 nahi hai. Shell-form `CMD java -jar app.jar` ya entrypoint script bina `exec` ke chalaya, toh PID 1 shell hai. Docker `SIGTERM` PID 1 ko bhejta hai, shell use forward nahi karta (aur PID 1 hone ki wajah se ignore bhi kar deta hai), 10 s baad `SIGKILL`, exit code 137, shutdown hooks nahi chale. Fix: exec-form `ENTRYPOINT ["java", ...]`, ya script mein `exec java ...`, ya `--init`. Check karne ke liye `docker exec orders ps -o pid,comm` mein dekho PID 1 kaun hai, aur `docker inspect` mein exit code."
:::

## JVM in containers

JVM memory ka poora naksha (heap vs Metaspace vs stacks vs direct buffers, `-Xmx` = limit kyun galat hai, NMT) [java-15](#/topic/java-15) mein hai, aur GC selection [java-16](#/topic/java-16) mein. Yahan sirf container wala hissa, khaaskar CPU, jo kam discuss hota hai.

### JVM kya dekhti hai

JDK 10 se `-XX:+UseContainerSupport` default on hai (8u191 mein backport): Linux pe JVM cgroup v1/v2 files padh ke "machine" ki jagah **container ki limits** maanti hai. Ek chhota program jo ye dikhata hai:

```java
import java.lang.management.ManagementFactory;
import java.util.concurrent.ForkJoinPool;

public class WhatJvmSees {
    public static void main(String[] args) {
        Runtime rt = Runtime.getRuntime();
        System.out.println("availableProcessors = " + rt.availableProcessors());
        System.out.println("max heap (MB)       = " + rt.maxMemory() / 1024 / 1024);
        System.out.println("commonPool parallel = " + ForkJoinPool.getCommonPoolParallelism());
        System.out.println("GC                  = " + ManagementFactory.getGarbageCollectorMXBeans().get(0).getName());
    }
}
```

Docker yahan available nahi tha, toh same limits JDK 25 pe `-XX:ActiveProcessorCount` aur `-XX:MaxRAM` se simulate kiye (container mein inki jagah cgroup values aati hain):

```text
limits                    availableProcessors  max heap (MB)  commonPool parallel  GC
--cpus=1 --memory=1g      1                    247            1                    Copy (Serial)
--cpus=2 --memory=2g      2                    512            1                    G1 Young Generation
--cpus=4 --memory=4g      4                    1024           3                    G1 Young Generation
```

Isse chaar baatein:

- **Default heap = limit ka 25%** (`MaxRAMPercentage=25`). 2 GB ke container mein 512 MB heap, aur baaki 1.5 GB khaali pada rehta hai. Isliye `-XX:MaxRAMPercentage=75` (heap 60–75%, baaki non-heap ke liye). `-Xmx` = limit rakhoge toh non-heap memory ki wajah se OOMKilled (Trap 4).
- **`availableProcessors` = CPU quota ka ceiling**: `--cpus=1.5` (quota 150000/100000) → **2**. Ye number poori JVM ko size karta hai: GC threads, JIT compiler threads, `ForkJoinPool.commonPool()` (cores − 1, toh 2 CPU pe sirf 1!), parallel streams, Netty event loops, aur bahut se libraries ke default pools.
- **1 CPU pe JDK 25 Serial GC chunti hai**, G1 nahi. HotSpot "server-class machine" (2+ CPUs aur lagbhag 2 GB+ memory, asal mein 1792 MB) pe hi G1 default karti hai, aur container ki limits hi uski "machine" hain. Toh `--cpus=2 --memory=1g` wala container bhi Serial pe jaayega (ye upar simulate nahi hua, kyunki `-XX:MaxRAM` sirf heap sizing badalta hai, server-class check nahi). Chhote pods pe isliye `-XX:+UseG1GC` explicitly do, ya pod ko 2 CPU do. (JDK 27 ka JEP 523 G1 ko har environment mein default bana deta hai, par LTS JDK 25 pe ye rule abhi bhi hai.)
- **CPU limit nahi di toh JVM host ke saare cores dekhti hai.** 64-core node pe limit-less container 64 GC threads aur 63-thread common pool bana lega, jabki use 2 cores ka hissa mil raha hai. Kubernetes ke CPU **requests** (`cpu.weight`) naye JDKs (19+, aur purane LTS ke updates) count nahi karte; sirf **limits** (`cpu.max`) karte hain. Limit na do toh `-XX:ActiveProcessorCount=N` se batao. Ye Kubernetes mein bada topic hai ([misc-07](#/topic/misc-07)).

### Throttling: CPU limit ka chhupa hua cost

`--cpus=2` ka matlab "2 cores" nahi, balki "**har 100 ms period mein 200 ms CPU time**". Ek GC cycle mein 8 GC threads parallel kaam karein toh woh 200 ms ka quota 25 ms mein khatam, aur baaki 75 ms **poora container ruka** rehta hai (throttled). Request latency mein ye 75 ms ka spike dikhta hai, jabki CPU graph pe average usage 40% hi dikhta hai. `cat /sys/fs/cgroup/cpu.stat` mein `nr_throttled` aur `throttled_usec` badhte dikhein toh yahi ho raha hai. Fix: GC/thread pools ko quota ke hisaab se size karo (`availableProcessors` sahi ho), ya CPU limit badhao/hatao.

### 137 ka postmortem

```text
$ docker ps -a --filter name=orders
CONTAINER ID   IMAGE                  COMMAND                  CREATED          STATUS                       PORTS     NAMES
9c41e2b7d0a3   orders-service:1.4.2   "java -XX:MaxRAMPerc…"   14 minutes ago   Exited (137) 2 minutes ago             orders

$ docker inspect orders --format '{{.State.ExitCode}} OOMKilled={{.State.OOMKilled}}'
137 OOMKilled=true
```

`OOMKilled=true` + 137 = kernel ka OOM killer: container ki **total** memory (heap + non-heap + health check JVM + koi bhi child process) `memory.max` cross kar gayi. Java ka `OutOfMemoryError` alag cheez hai: woh JVM ki apni limit (heap, Metaspace) pe aata hai, aur `-XX:+ExitOnOutOfMemoryError` ke saath exit code 3 deta hai. `OOMKilled=false` + 137 = kisi ne `SIGKILL` bheja (grace period khatam, `docker kill`). Debug: [java-15](#/topic/java-15) ka NMT section.

::: interview
"Container mein JVM tune kaise karoge?" Jawab: "Teen cheezein. Memory: `-Xmx` hardcode nahi, `-XX:MaxRAMPercentage=70-75` taaki limit badle toh heap bhi badle, aur 25-30% non-heap ke liye; `-XX:+ExitOnOutOfMemoryError` aur heap dump path. CPU: JVM `availableProcessors` CPU **limit** (quota) se nikalti hai, requests se nahi; limit na ho toh host ke saare cores dekhegi, toh `-XX:ActiveProcessorCount` do. 1 CPU pe JDK 25 Serial GC choose karti hai, toh G1 chahiye toh explicitly. Aur throttling dekho: zyada GC threads + chhota quota = latency spikes, `cpu.stat` ka `nr_throttled` check karo. Startup ke liye Java 25 ka AOT cache."
:::

## `docker run` aur roz ke commands

### Flags jo matter karte hain

| Flag | Kya karta hai | Yaad rakhne wali baat |
|---|---|---|
| `-p 8080:8080` | Host port → container port publish | Default `0.0.0.0` pe bind (poore network pe khula); local-only ke liye `-p 127.0.0.1:8080:8080` |
| `-e KEY=value`, `--env-file .env` | Environment variables | Spring relaxed binding: `SPRING_DATASOURCE_URL` → `spring.datasource.url` |
| `-v name:/path`, `-v ./dir:/path` | Volume ya bind mount | Data container ke baad bhi bachta hai |
| `--rm` | Exit pe container delete | Dev/one-off ke liye; logs bhi chale jaate hain |
| `-d`, `--name orders` | Background mein, fixed naam | Naam se `logs`, `exec`, aur network DNS |
| `--memory=1g` | `memory.max` | Hard limit: cross = OOMKilled (137). `--memory-swap` na diya toh swap = memory ke barabar aur |
| `--cpus=2` | `cpu.max` = `200000 100000` | Soft limit: cross = throttle |
| `--network app-net` | Kaunse network pe | User-defined network pe container-naam se DNS |
| `--restart unless-stopped` | Crash/reboot pe restart | `no`, `on-failure[:N]`, `always`, `unless-stopped` |
| `--init` | `tini` PID 1 | Signals forward + zombie reaping |
| `--read-only`, `--tmpfs /tmp` | Root fs read-only | Java ko `/tmp` chahiye (hsperfdata, Tomcat temp) |
| `--user 10001:10001` | Process ka UID/GID | Image ke `USER` ko override |

### Storage: volumes vs bind mounts vs tmpfs

Container ki writable layer **temporary** hai: `docker rm` ke saath gayi, aur copy-up ki wajah se slow bhi. Jo data bachana hai uske teen raaste:

| | Named volume | Bind mount | tmpfs |
|---|---|---|---|
| Syntax | `-v pgdata:/var/lib/postgresql/data` | `-v ./config:/app/config:ro` | `--tmpfs /tmp` |
| Kahan rehta hai | Docker manage karta hai (`/var/lib/docker/volumes/...`) | Host ka koi bhi path | RAM mein |
| Lifecycle | Container se independent; `docker volume rm` tak | Host file jaisi | Container stop = gayab |
| Kab use | DB data, persistent state | Dev mein source code/config mount, host file share | Scratch, secrets jo disk pe na jaayein |
| Gotcha | Khaali volume mount ho toh image ki files usme copy hoti hain | Host ka content image ki directory ko **chhupa** deta hai; UID/permission mismatch | Memory limit mein count hota hai |

Mac/Windows pe bind mounts VM boundary cross karte hain, isliye bahut saari chhoti files (jaise `node_modules`, `.m2`) pe slow lagte hain; wahan named volume behtar.

### Networking

```mermaid
flowchart LR
    H["Host: curl localhost:8080"] -->|"-p 8080:8080 (NAT)"| A
    subgraph N["user-defined bridge network app-net"]
        A["orders (172.18.0.3)"] -->|"DNS: postgres:5432"| P["postgres (172.18.0.2)"]
        A -->|"DNS: redis:6379"| R["redis (172.18.0.4)"]
    end
    DNS["Embedded DNS 127.0.0.11"] -.-> A
```

| Network mode | Kya milta hai | Kab |
|---|---|---|
| default `bridge` | Har container ko private IP, NAT se bahar; **naam se DNS nahi** | Purana default, avoid karo |
| User-defined bridge (`docker network create app-net`) | Same, plus **container naam se DNS** (embedded DNS `127.0.0.11`), aur isolation | Multi-container apps; Compose yahi banata hai |
| `host` | Container host ka network stack use karta hai, `-p` bekaar | Max network performance, Linux only |
| `none` | Sirf loopback | Batch jobs jo network na chahein |

Teen cheezein jo interview mein aati hain:

- **`localhost` container ke andar container khud hai**, host nahi (alag `net` namespace). App container mein `jdbc:postgresql://localhost:5432` likha toh connection refused: `postgres:5432` likho (service/container naam). Host pe chal rahi cheez tak pahunchna ho toh Docker Desktop pe `host.docker.internal`; Linux pe `--add-host=host.docker.internal:host-gateway`.
- **`-p` ke bina container ka port host se nahi khulta**, par same network ke containers aapas mein kisi bhi port pe baat kar sakte hain. `EXPOSE` kuch publish nahi karta.
- **Published port default `0.0.0.0` pe hai.** Laptop pe `-p 5432:5432` = coffee shop ke Wi-Fi pe tumhara Postgres. Linux server pe Docker ke iptables/nftables rules host firewall (jaise `ufw`) se pehle lagte hain, toh firewall bhi nahi bachata. Dev DBs `127.0.0.1:` pe bind karo.

```bash
docker network create app-net
docker run -d --name postgres --network app-net -e POSTGRES_PASSWORD=devpass postgres:17
docker run -d --name orders --network app-net -p 127.0.0.1:8080:8080 \
  -e SPRING_DATASOURCE_URL=jdbc:postgresql://postgres:5432/postgres orders-service:1.4.2

# Name resolution from inside the app container (getent exists in the Ubuntu-based JRE image)
docker exec orders getent hosts postgres
```

```text
$ docker exec orders getent hosts postgres
172.18.0.2      postgres
```

### Debugging toolkit

```bash
docker ps -a                                  # running and exited containers, with exit codes
docker logs -f --tail 100 orders              # stdout/stderr of PID 1 (log to stdout, not files)
docker exec -it orders sh                     # a shell inside (if the image has one)
docker inspect orders --format '{{.State.Status}} {{.State.ExitCode}} {{.State.OOMKilled}} {{.RestartCount}}'
docker stats --no-stream                      # live CPU / memory per container
docker events --since 10m                     # start, die, oom, health_status events
docker system df                              # disk used by images, containers, volumes, build cache
docker image prune -a                         # remove unused images (careful on shared hosts)
```

```text
$ docker ps
CONTAINER ID   IMAGE                  COMMAND                  CREATED         STATUS                   PORTS                      NAMES
9c41e2b7d0a3   orders-service:1.4.2   "java -XX:MaxRAMPerc…"   3 minutes ago   Up 3 minutes (healthy)   127.0.0.1:8080->8080/tcp   orders
4e8b1f62c9d5   postgres:17            "docker-entrypoint.s…"   4 minutes ago   Up 4 minutes             5432/tcp                   postgres

$ docker stats --no-stream
CONTAINER ID   NAME       CPU %     MEM USAGE / LIMIT   MEM %     NET I/O           BLOCK I/O         PIDS
9c41e2b7d0a3   orders     1.84%     412.6MiB / 1GiB     40.29%    1.21MB / 860kB    0B / 4.1kB        41
4e8b1f62c9d5   postgres   0.12%     38.7MiB / 7.66GiB   0.49%     612kB / 1.02MB    0B / 48.2MB       7
```

`postgres` ki limit 7.66 GiB dikh rahi hai, yaani koi limit nahi di (VM/host ki poori RAM). `orders` ke 41 PIDs threads hain (Linux mein thread bhi task hai, `pids.max` mein count). Distroless ya hardened images mein shell nahi hota, wahan `docker exec ... sh` fail hoga; `docker debug` (Docker Desktop) ya ek debug sidecar container (`--pid container:orders --network container:orders`) use karo.

::: tip
**Logs stdout pe likho, files mein nahi.** Docker (aur Kubernetes) PID 1 ka stdout/stderr pakad ke log driver ko dete hain. Container ke andar `logs/app.log` likhoge toh woh writable layer mein jaayega, disk bharega, aur container hatte hi gayab. Spring Boot default mein console pe hi log karta hai; JSON structured logging (`logging.structured.format.console=ecs`) Boot 3.4+ mein built-in hai.
:::

## Docker Compose: local dev stack

Compose ek YAML file se multi-container app chalata hai. Aaj ka Compose **`docker compose`** (CLI plugin, Go mein) hai; purana Python `docker-compose` (v1) retired hai. Compose v5.0 (Dec 2025) se version numbers 3/4 skip hue, taaki file format ke purane "version 3" se confusion na ho. Aur file mein top-level **`version:` key obsolete** hai: Compose Specification rolling hai, `version: "3.8"` ab sirf warning deta hai. File ka preferred naam `compose.yaml`.

Ek Spring Boot app + Postgres + Redis + Kafka (KRaft, single node) ka dev stack:

```yaml
name: orders-dev

services:
  app:
    build:
      context: .
    image: orders-service:dev
    ports:
      - "127.0.0.1:8080:8080"
    env_file:
      - .env
    environment:
      SPRING_DATASOURCE_URL: jdbc:postgresql://postgres:5432/orders
      SPRING_DATASOURCE_USERNAME: app
      SPRING_DATA_REDIS_HOST: redis
      SPRING_KAFKA_BOOTSTRAP_SERVERS: kafka:9092
    depends_on:
      postgres:
        condition: service_healthy
      redis:
        condition: service_healthy
      kafka:
        condition: service_healthy
    restart: unless-stopped

  postgres:
    image: postgres:17
    environment:
      POSTGRES_DB: orders
      POSTGRES_USER: app
      POSTGRES_PASSWORD: ${POSTGRES_PASSWORD:?set POSTGRES_PASSWORD in .env}
    volumes:
      - pgdata:/var/lib/postgresql/data
    ports:
      - "127.0.0.1:5432:5432"
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U app -d orders"]
      interval: 5s
      timeout: 3s
      retries: 10

  redis:
    image: redis:8.12
    command: ["redis-server", "--appendonly", "yes"]
    volumes:
      - redisdata:/data
    healthcheck:
      test: ["CMD", "redis-cli", "ping"]
      interval: 5s
      timeout: 3s
      retries: 10

  kafka:
    image: apache/kafka:4.4.0
    ports:
      - "127.0.0.1:29092:29092"
    environment:
      CLUSTER_ID: "4L6g3nShT-eMCtK--X86sw"
      KAFKA_NODE_ID: 1
      KAFKA_PROCESS_ROLES: "broker,controller"
      KAFKA_CONTROLLER_QUORUM_VOTERS: "1@kafka:9093"
      KAFKA_LISTENERS: "PLAINTEXT://:9092,CONTROLLER://:9093,PLAINTEXT_HOST://:29092"
      KAFKA_ADVERTISED_LISTENERS: "PLAINTEXT://kafka:9092,PLAINTEXT_HOST://localhost:29092"
      KAFKA_LISTENER_SECURITY_PROTOCOL_MAP: "CONTROLLER:PLAINTEXT,PLAINTEXT:PLAINTEXT,PLAINTEXT_HOST:PLAINTEXT"
      KAFKA_CONTROLLER_LISTENER_NAMES: "CONTROLLER"
      KAFKA_INTER_BROKER_LISTENER_NAME: "PLAINTEXT"
      KAFKA_OFFSETS_TOPIC_REPLICATION_FACTOR: 1
      KAFKA_TRANSACTION_STATE_LOG_REPLICATION_FACTOR: 1
      KAFKA_TRANSACTION_STATE_LOG_MIN_ISR: 1
      KAFKA_SHARE_COORDINATOR_STATE_TOPIC_REPLICATION_FACTOR: 1
      KAFKA_SHARE_COORDINATOR_STATE_TOPIC_MIN_ISR: 1
      KAFKA_GROUP_INITIAL_REBALANCE_DELAY_MS: 0
    healthcheck:
      test: ["CMD-SHELL", "/opt/kafka/bin/kafka-broker-api-versions.sh --bootstrap-server localhost:9092 > /dev/null 2>&1"]
      interval: 10s
      timeout: 10s
      retries: 10
      start_period: 20s

  adminer:
    image: adminer:5
    profiles: ["tools"]
    ports:
      - "127.0.0.1:8081:8080"
    depends_on:
      - postgres

volumes:
  pgdata:
  redisdata:
```

`.env` (git mein **commit mat karo**, `.gitignore` aur `.dockerignore` dono mein):

```text
POSTGRES_PASSWORD=devpass
SPRING_DATASOURCE_PASSWORD=devpass
SPRING_PROFILES_ACTIVE=local
```

Is file ki khaas baatein:

- **Service naam = DNS naam.** Compose ek project network (`orders-dev_default`) banata hai, toh app `postgres:5432`, `redis`, `kafka:9092` se baat karti hai. Host pe IntelliJ se chal rahi app ke liye ports `127.0.0.1` pe published hain.
- **Kafka ke do listeners**: containers ke liye `PLAINTEXT://kafka:9092`, host ke liye `PLAINTEXT_HOST://localhost:29092`. Kafka client bootstrap ke baad broker ka **advertised** address use karta hai; ek hi listener `localhost:9092` advertise kiya toh app container khud ko hi dhoondhega aur fail. Ye sabse common Kafka-in-Docker bug hai ([misc-01](#/topic/misc-01) mein listeners). KRaft single node (broker + controller ek process mein) Kafka 4.x mein ZooKeeper ke bina chalta hai; replication factors 1 isliye kyunki ek hi broker hai.
- **`depends_on` + `condition: service_healthy`**: sirf `depends_on: [postgres]` start **order** deta hai, readiness nahi. Postgres container start ho gaya matlab DB connections accept kar raha hai, ye zaroori nahi. Healthcheck + condition se app tab start hoti hai jab `pg_isready` pass ho. App ka apna healthcheck image ke `HEALTHCHECK` se aata hai, Compose file mein dobara likhne ki zaroorat nahi.
- **`${POSTGRES_PASSWORD:?...}`**: variable `.env` (ya shell) se interpolate hota hai; na mile toh Compose error deta hai, khaali password se chupchaap nahi chalta.
- **Named volumes** (`pgdata`, `redisdata`): `docker compose down` ke baad bhi data bachta hai. `docker compose down -v` volumes bhi uda deta hai (fresh DB). Kafka ka data yahan container ke andar hai: dev stack ke liye theek, `down` pe topics reset.
- **`profiles: ["tools"]`**: `adminer` normal `up` mein start nahi hota; `docker compose --profile tools up` pe hota hai. Optional tools (UI, load generator) ke liye.

```bash
docker compose up -d --build            # build the app image and start everything
docker compose ps                       # status and health of each service
docker compose logs -f app              # follow one service
docker compose exec postgres psql -U app -d orders
docker compose --profile tools up -d    # also start adminer
docker compose down                     # stop and remove containers and network (volumes stay)
docker compose down -v                  # ... and delete the named volumes too
```

```text
$ docker compose ps
NAME                  IMAGE                COMMAND                  SERVICE    CREATED          STATUS                    PORTS
orders-dev-app-1      orders-service:dev   "java -XX:MaxRAMPerc…"   app        41 seconds ago   Up 12 seconds (healthy)   127.0.0.1:8080->8080/tcp
orders-dev-kafka-1    apache/kafka:4.4.0   "/__cacert_entrypoin…"   kafka      41 seconds ago   Up 40 seconds (healthy)   127.0.0.1:29092->29092/tcp, 9092/tcp
orders-dev-postgres-1 postgres:17          "docker-entrypoint.s…"   postgres   41 seconds ago   Up 40 seconds (healthy)   127.0.0.1:5432->5432/tcp
orders-dev-redis-1    redis:8.12           "docker-entrypoint.s…"   redis      41 seconds ago   Up 40 seconds (healthy)   6379/tcp
```

App 41 second pehle *create* hui par 12 second pehle *start* hui: Compose ne Kafka ke healthy hone ka intezaar kiya (Kafka ka healthcheck sabse late pass hota hai).

Java devs ke liye do shortcuts: **Spring Boot Docker Compose support** (`spring-boot-docker-compose` dependency) app start hone pe `compose.yaml` khud `up` karta hai aur connection details (URL, user, password) automatically wire karta hai. Aur tests ke liye **Testcontainers** har test run pe fresh containers deta hai ([spring-17](#/topic/spring-17)). Compose ka `develop: watch` source change pe container sync/rebuild karta hai, jo frontend ke liye zyada kaam ka hai.

## Image hygiene aur security

### Base image chunna

| Base image | Kya hai | Size (order of magnitude) | Kab |
|---|---|---|---|
| `eclipse-temurin:25-jdk` | Ubuntu + full JDK | Bada (~ several hundred MB) | Sirf build stage |
| `eclipse-temurin:25-jre` | Ubuntu + JRE | Medium (~ 100-200 MB compressed range) | Default runtime choice |
| `eclipse-temurin:25-jre-alpine` | Alpine (musl libc) + JRE | Chhota | Size zaroori ho aur native libs musl pe test ho chuki hon |
| `gcr.io/distroless/java25-debian13` | Sirf JRE + glibc + CA certs; **no shell, no package manager** | Chhota | Hardened prod; debugging mushkil |
| Docker Hardened Images (DHI) | Minimal, low-CVE, signed images (Debian/Alpine based) | Chhota | Security-focused teams; Dec 2025 se free aur open source |
| `jlink` custom runtime | Sirf zaroori JDK modules | Sabse chhota JRE | Jab har MB maayne rakhta ho |

Alpine ka gotcha: musl libc. Kuch native libraries (Netty tcnative, gRPC, Snappy, kuch JDBC drivers) glibc maangti hain, aur DNS resolution ka behaviour bhi alag hai. Java ke liye glibc base (Ubuntu/Debian/distroless) safe default hai. Chhoti image ke fayde: kam pull time (autoscaling pe naye nodes jaldi ready), kam attack surface, kam CVE noise.

### Secrets: layers kabhi nahi bhoolti

```dockerfile
# BAD: the token ends up in the image metadata and history
FROM eclipse-temurin:25-jdk AS build
ARG REPO_TOKEN
ENV MAVEN_OPTS="-Drepo.token=${REPO_TOKEN}"
COPY . .
RUN ./mvnw -B package
```

```text
$ docker history --no-trunc orders-service:bad | grep -o 'REPO_TOKEN=[^ ]*'
REPO_TOKEN=s3cr3t-token-123

$ docker inspect orders-service:bad --format '{{.Config.Env}}'
[PATH=/opt/java/openjdk/bin:/usr/local/sbin:... MAVEN_OPTS=-Drepo.token=s3cr3t-token-123 ...]
```

Build arg `RUN` ke history record mein aata hai, aur `ENV` image config mein hamesha ke liye. Image registry pe gayi toh jiske paas pull access hai uske paas token. Aur `COPY .env .` + baad mein `RUN rm .env` bhi kaam nahi karta: overlay toy wali baat, file purani layer mein padi hai. Sahi tareeka **BuildKit secret mount**: secret sirf us ek `RUN` ke dauraan ek tmpfs file ki tarah dikhta hai, kisi layer mein nahi jaata:

```dockerfile
# syntax=docker/dockerfile:1
FROM eclipse-temurin:25-jdk AS build
WORKDIR /workspace
COPY . .
RUN --mount=type=secret,id=maven_settings,target=/root/.m2/settings.xml \
    --mount=type=cache,target=/root/.m2/repository \
    ./mvnw -B -q package -DskipTests
```

```bash
docker build --secret id=maven_settings,src="$HOME/.m2/settings.xml" -t orders-service:1.4.2 .
```

**Runtime** secrets (DB password) image mein nahi, deploy ke waqt aate hain: Compose ka `secrets:`, Kubernetes Secret ya external secret store (Vault, AWS Secrets Manager), env ya file ke roop mein. Env vars bhi `docker inspect` mein dikhte hain, isliye files (mounted secrets) thoda behtar hain.

### Runtime hardening

```bash
docker run -d --name orders \
  --user 10001:10001 \
  --read-only --tmpfs /tmp:rw,size=64m \
  --cap-drop ALL \
  --security-opt no-new-privileges \
  --pids-limit 512 \
  --memory 1g --cpus 2 \
  -p 127.0.0.1:8080:8080 \
  orders-service:1.4.2
```

- **`--read-only`**: attacker file drop nahi kar sakta; app ke liye sirf `/tmp` tmpfs (JVM ki `hsperfdata`, Tomcat ki temp directory isi mein jaati hai, warna startup fail).
- **`--cap-drop ALL`**: Linux capabilities (jaise `NET_ADMIN`, `SYS_ADMIN`) root ki shaktiyon ke tukde hain. Port 8080 pe sunne wali Java app ko ek bhi nahi chahiye. (1024 se neeche ka port bind karna ho tab `NET_BIND_SERVICE`.)
- **`no-new-privileges`**: setuid binaries se privilege badhana band.
- **`--privileged` kabhi nahi**, aur `/var/run/docker.sock` mount kabhi nahi (dono = host root). Kubernetes mein yahi sab `securityContext` mein jaata hai ([misc-07](#/topic/misc-07)).
- **Rootless Docker** / user namespaces: daemon khud non-root, container ka root host pe unprivileged UID. Podman default mein rootless hai.

### Scanning aur supply chain

`docker scout cves orders-service:1.4.2` ya `trivy image orders-service:1.4.2` image ki OS packages aur Java jars (SBOM se) ko known CVEs se match karte hain; CI mein HIGH/CRITICAL pe build fail karo. Spring Boot `jarmode=tools` ka `sbom` command bhi SBOM deta hai. Images ko sign/verify karne ke liye Sigstore `cosign` aaj ka common tareeka hai (Docker Content Trust Engine 29 mein CLI se hat gaya). Aur base image regularly rebuild karo: tumhara code na badle tab bhi base image mein CVE fixes aate rehte hain.

### Docker Hub limits aur Desktop licensing

- **Docker Hub pull limits** (current docs): unauthenticated **100 pulls / 6 ghante** per IPv4 address (ya IPv6 /64), authenticated free (Personal) **200 / 6 ghante**, paid plans unlimited. CI runners ek shared IP se pull karte hain, toh `toomanyrequests` error aata hai: login karo, ya registry mirror/pull-through cache (ECR, Artifactory, Harbor) rakho.
- **Docker Desktop license**: personal use, education, non-commercial open source, aur **250 se kam employees AND $10M se kam annual revenue** wali companies ke liye free; baaki ko paid subscription. Docker Engine (Linux pe) aur CLI open source hain; license sirf Desktop app ka hai. Alternatives: Rancher Desktop, Podman Desktop, Colima.

::: note
**What's new (2025–2026), ek nazar mein:** Docker Engine 29 (containerd image store default, cgroup v1 deprecated), Compose v5 (Go SDK, builds Bake ko delegate), Docker Hardened Images free + open source (Apache 2.0, Dec 2025), Dockerfile frontend 1.29, `docker init` (project dekh ke Dockerfile + compose + .dockerignore generate karta hai). Interview mein core mechanisms hi poochhe jaate hain; ye sirf "current ho" dikhane ke liye.
:::

## Interview traps: kya hoga?

### Trap 1: container turant exit

```dockerfile
FROM ubuntu:24.04
RUN apt-get update && apt-get install -y --no-install-recommends nginx && rm -rf /var/lib/apt/lists/*
CMD ["service", "nginx", "start"]
```

`docker run -d web` ke baad `docker ps` khaali, `docker ps -a` mein `Exited (0)`. Kyun?

**Answer:** container tab tak chalta hai jab tak **PID 1** chalta hai. `service nginx start` nginx ko background (daemon) mein start karke khud exit ho jaata hai, PID 1 khatam, container khatam. Fix: process ko foreground mein chalao (`CMD ["nginx", "-g", "daemon off;"]`). Java mein ye kam hota hai kyunki `java -jar` foreground hi hai; par koi wrapper script jo `java ... &` chalake khatam ho jaaye, wahi bug hai. Debug: `docker logs`, aur `docker inspect --format '{{.State.ExitCode}}'`.

### Trap 2: `latest` se deploy

Teen nodes pe `orders-service:latest` chal raha hai. Naya build push hua, phir ek node restart hua. Kya hoga?

**Answer:** restart hua node (pull policy ke hisaab se) naya `latest` pull kar sakta hai, baaki do purana chalate rahenge: **ek hi "version" ke do alag code**, bina kisi ko pata chale. Rollback bhi mushkil, kyunki "pichhla latest" ka koi naam nahi. Immutable tags (`1.4.2`, git sha) ya digest se deploy karo. Kubernetes mein `latest` + `imagePullPolicy` ka extra twist [misc-07](#/topic/misc-07) mein hai.

### Trap 3: shell form aur graceful shutdown

`CMD java -jar app.jar --spring.profiles.active=prod && echo stopped` wali image `docker stop` pe kya karegi?

**Answer:** `&&` ki wajah se shell `exec` nahi kar sakta, toh `/bin/sh` PID 1 hai aur `java` uska child. `SIGTERM` shell ko gaya (PID 1 hone ki wajah se ignore hua), JVM tak nahi pahuncha. 10 s baad `SIGKILL`: exit 137, Spring ka graceful shutdown nahi chala, in-flight requests kat gayi. Fix: exec-form `ENTRYPOINT` (upar ka signals demo, scenario 3).

### Trap 4: heap limit se kam, phir bhi OOMKilled

`docker run --memory=1g -e JAVA_TOOL_OPTIONS=-Xmx1g orders-service:1.4.2`. Load test ke 20 minute baad container `Exited (137)`, `OOMKilled=true`, aur logs mein koi `OutOfMemoryError` nahi. Kyun?

**Answer:** limit **poore process** ki memory pe hai, heap sirf ek hissa hai. Heap 1 GB tak ja sakta hai, aur uske upar Metaspace, thread stacks (200 Tomcat threads), code cache, GC structures, direct buffers. Total 1 GB cross, kernel ka OOM killer `SIGKILL`: na Java exception, na heap dump. Fix: `-XX:MaxRAMPercentage=75` (ya `-Xmx700m`), aur NMT se non-heap naapo ([java-15](#/topic/java-15)).

### Trap 5: "secret toh baad mein delete kar diya"

```dockerfile
FROM eclipse-temurin:25-jre
COPY credentials.json /tmp/credentials.json
RUN java -jar /opt/tools/setup.jar /tmp/credentials.json
RUN rm /tmp/credentials.json
```

Final container mein `/tmp/credentials.json` nahi hai. Image safe hai?

**Answer:** nahi. `COPY` wali layer mein file abhi bhi hai; `rm` ne bas upar ki layer mein whiteout banaya. `docker save` karke us layer ka tar kholo, file mil jaayegi. Same kahani `ARG`/`ENV` ki (history aur config mein). Fix: `RUN --mount=type=secret,...`, aur runtime secrets runtime pe.

### Trap 6: ek line ka change, 6 minute ka build

```dockerfile
FROM eclipse-temurin:25-jdk
WORKDIR /workspace
COPY . .
RUN ./mvnw -B package -DskipTests
```

Ek log statement badla, aur CI build phir se saari dependencies download kar raha hai. Kyun?

**Answer:** `COPY . .` ka cache key context ki saari files ke checksum se banta hai; ek `.java` file badli toh woh step miss, aur uske baad ka `RUN` bhi (chain). Fix: `pom.xml` + wrapper pehle copy, `dependency:go-offline`, phir `src/`; `.dockerignore` mein `.git` aur `target/`; aur `RUN --mount=type=cache,target=/root/.m2`.

### Trap 7: `localhost` pe Postgres

Compose mein `app` aur `postgres` services hain. App ka `SPRING_DATASOURCE_URL=jdbc:postgresql://localhost:5432/orders`. Laptop pe IntelliJ se chalao toh kaam karta hai, `docker compose up` se `Connection refused`. Kyun?

**Answer:** container ka `localhost` uska apna network namespace hai; app container mein port 5432 pe koi nahi sun raha. IntelliJ se chalane pe host ka `localhost` tha, jahan Postgres ka port published tha. Container mein service naam use karo: `jdbc:postgresql://postgres:5432/orders`. (Ulta case: container se host ki service = `host.docker.internal`.)

### Trap 8: Mac pe bani image, server pe crash

Developer ne M-series Mac pe `docker build -t registry.example.com/shop/orders-service:1.4.3 .` karke push kiya. Production (x86 nodes) pe pod start hote hi mar jaata hai. Log?

**Answer:** `exec /opt/java/openjdk/bin/java: exec format error`. Image `linux/arm64` ki bani, node `amd64` hai, aur JRE binary dusre CPU architecture ki hai. Fix: `docker buildx build --platform linux/amd64,linux/arm64 ... --push` (multi-arch index), ya CI se build karo jo target arch pe chalta ho. Images laptop se push karna waise bhi bura idea hai.

## Quick recap

- Container = normal Linux process + **namespaces** (kya dikhta hai) + **cgroups v2** (kitna milta hai: `memory.max` hard, `cpu.max` throttle) + **overlayfs** (read-only image layers + writable container layer, copy-up, whiteouts).
- Stack: CLI → dockerd → containerd → shim → runc (OCI runtime spec). Kubernetes seedha containerd se CRI pe baat karta hai. Docker Engine 29: containerd image store default, cgroup v1 deprecated.
- Image = content-addressed: layers, config, manifest, multi-arch index sab SHA-256 digest se. Tag mutable pointer hai; prod mein immutable tag ya digest.
- Build cache chain hai: ek step miss = baad ke sab rebuild. Build files → dependencies → source. `.dockerignore`. Cache mounts. Later layer ka `rm` image chhoti nahi karta.
- Spring Boot Dockerfile: multi-stage (JDK build → JRE runtime), `jarmode=tools extract --layers`, non-root `USER`, exec-form `ENTRYPOINT`, JRE image mein curl nahi (health check apna), Java 25 pe AOT cache.
- `docker stop` = `SIGTERM` to PID 1, 10 s, phir `SIGKILL`. 143 = TERM, 137 = KILL (OOM ya timeout). Shell form/script bina `exec` = JVM ko signal nahi. Zombies ke liye `--init`.
- JVM: limits ko machine maanti hai. Heap default 25% → `MaxRAMPercentage=75`. `availableProcessors` = CPU **limit** ka ceiling (requests nahi). 1 CPU pe JDK 25 Serial GC. Throttling = latency spikes.
- Networking: user-defined bridge pe naam se DNS; `localhost` = container khud; `-p` default `0.0.0.0`. Storage: named volume (data), bind mount (dev), tmpfs (scratch).
- Compose: `docker compose`, no `version:`, healthcheck + `condition: service_healthy`, Kafka ke do advertised listeners, profiles, `.env` commit nahi.
- Security: chhota base (JRE/distroless/DHI), secret mounts, `--read-only`, `--cap-drop ALL`, non-root, scanning. Docker Hub: 100/200 pulls per 6 h. Desktop: <250 employees AND <$10M free.

::: card
@q Container asal mein kya hai, Linux ke level pe?
@a Ek normal Linux process jise kernel teen cheezein deta hai: namespaces (pid, net, mnt, uts, ipc, user, cgroup) se alag view, cgroups v2 se resource limits (memory.max, cpu.max, pids.max), aur overlayfs se alag root filesystem (image layers + writable layer). Koi "container" kernel object nahi hai; host pe `ps` mein woh bas ek process dikhta hai, aur host ka kernel share hota hai.
:::

::: card
@q Container aur VM mein kya farak hai?
@a VM hardware virtualize karta hai, har VM ka apna kernel, boot seconds-minutes, GBs. Container host kernel share karta hai, sirf process isolation hai, milliseconds mein start, MBs. Trade-off isolation ka hai: ek kernel bug saare containers ko chhoo sakta hai, isliye multi-tenant platforms containers ko Firecracker jaise microVMs mein daalte hain.
:::

::: card
@q `docker run` se `runc` tak kaun kya karta hai?
@a CLI socket pe dockerd ki REST API call karta hai. dockerd images/networks/volumes/builds sambhalta hai aur containerd ko gRPC se container chalane ko bolta hai. containerd har container ke liye ek shim banata hai, shim runc chalata hai. runc namespaces + cgroups set karke process exec karta hai aur exit ho jaata hai; shim parent bana rehta hai, isliye daemon restart pe containers nahi marte. Kubernetes seedha containerd se CRI pe baat karta hai.
:::

::: card
@q overlayfs mein copy-up aur whiteout kya hain?
@a Image layers read-only lowerdir hain, container ki writable upperdir. Lower layer ki file modify karo toh poori file pehle upper mein copy hoti hai (copy-up), phir write. Delete karo toh lower se hat nahi sakti, upper mein whiteout marker use chhupa deta hai. Isliye later `RUN rm` image chhoti nahi karta, aur DB data container layer pe nahi, volume pe rakhte hain.
:::

::: card
@q Image digest aur tag mein kya farak hai? Prod mein kya use karoge?
@a Digest content ka SHA-256 hash hai: immutable, same bytes = same digest. Tag ek mutable naam hai jo kisi digest ki taraf point karta hai, aur kabhi bhi badal sakta hai; `latest` bas default tag hai, "newest" nahi. Prod mein immutable version tags (1.4.2 + git sha) ya digest pinning, taaki har node same code chalaye aur rollback ka naam ho.
:::

::: card
@q Docker build cache kab invalidate hota hai?
@a Har step ki key = pichhle step ki key + instruction text + COPY/ADD ke liye files ka checksum. Ek step miss hua toh uske baad ke sab steps rebuild, kyunki keys chained hain. RUN ka key sirf command text hai, network result nahi. Isliye build files aur dependency download pehle, source baad mein, `COPY . .` jitna late ho sake, aur `.dockerignore`.
:::

::: card
@q Multi-stage build kyun?
@a Build stage mein JDK, Maven, source aur `.m2`; runtime stage mein sirf JRE + app, `COPY --from=build` se. Final image chhoti, kam CVEs, compiler/source leak nahi. Bonus: `--target` se specific stage (tests), aur BuildKit independent stages parallel banata hai.
:::

::: card
@q Spring Boot ka layered jar Docker mein kaise madad karta hai?
@a Fat jar ek blob hai: ek line badli toh poora jar naya layer. `java -Djarmode=tools -jar app.jar extract --layers` use dependencies, spring-boot-loader, snapshot-dependencies aur application folders mein todta hai; har folder alag COPY = alag layer. Release pe sirf chhoti application layer push/pull hoti hai. Boot 3.3+ mein `tools` mode hai, purana `layertools` deprecated; extracted `application.jar` ko `java -jar` se chalate hain.
:::

::: card
@q CMD aur ENTRYPOINT mein kya farak hai?
@a ENTRYPOINT executable hai, CMD uske default arguments. `docker run img args` CMD ko replace karta hai aur ENTRYPOINT ke baad append hota hai; ENTRYPOINT badalne ke liye `--entrypoint` chahiye. App images ke liye exec-form `ENTRYPOINT ["java", ..., "-jar", "app.jar"]` + optional default args CMD mein.
:::

::: card
@q Shell form vs exec form, aur signals ka kya lena-dena?
@a Shell form `/bin/sh -c "..."` chalata hai, toh PID 1 shell hai (jab tak woh exec na kare), `$VAR` expand hota hai, par SIGTERM shell ko jaata hai aur JVM tak nahi pahunchta. Exec form JSON array hai, binary seedha PID 1, signal seedha JVM ko, par variable expansion nahi. Java ke liye exec form; script chahiye toh aakhri line `exec java ...`.
:::

::: card
@q `docker stop` exactly kya karta hai, aur 137 vs 143 ka matlab?
@a PID 1 ko SIGTERM (ya STOPSIGNAL), default 10 s wait, phir SIGKILL. Signal se mare process ka exit code 128 + signal: SIGTERM (15) = 143 matlab saaf band hua, SIGKILL (9) = 137 matlab zabardasti maara gaya: OOM killer ya grace period khatam. `docker inspect` mein `OOMKilled=true` ho toh memory limit, warna timeout ya kill.
:::

::: card
@q PID 1 container mein special kyun hai?
@a Do wajah. Kernel PID 1 ko woh signals deliver nahi karta jinka handler install nahi hai, toh bina handler wala shell SIGTERM ignore kar deta hai. Aur PID 1 ko orphan processes reap karne padte hain, warna zombies jamte hain. JVM reaping nahi karta. Fix: exec-form ENTRYPOINT taaki JVM PID 1 ho, aur child processes hon toh `--init` (tini).
:::

::: card
@q Container mein JVM ka default heap kitna hota hai, aur kaise set karoge?
@a Container support (JDK 10+) cgroup limit ko RAM maanta hai, aur default `MaxRAMPercentage=25`: 2 GB container mein 512 MB heap. `-Xmx` hardcode karne ki jagah `-XX:MaxRAMPercentage=70-75`, taaki limit ke saath heap scale ho, aur 25-30% non-heap (Metaspace, stacks, code cache, direct buffers) ke liye bache. `-Xmx` = limit rakhoge toh OOMKilled.
:::

::: card
@q JVM ko kitne CPUs dikhte hain container mein?
@a `availableProcessors` = CPU quota (cpu.max) ka ceiling: `--cpus=1.5` pe 2. CPU shares/Kubernetes requests naye JDKs count nahi karte; limit na ho toh host ke saare cores dikhte hain, aur GC threads, JIT threads, commonPool (cores - 1) sab usi se size hote hain. Limit-less pod mein `-XX:ActiveProcessorCount` do. 1 CPU (ya ~1.8 GB se kam memory) pe JDK 25 Serial GC chunti hai.
:::

::: card
@q CPU throttling kya hai aur kaise pakdoge?
@a `--cpus=2` = har 100 ms period mein 200 ms CPU time. Bahut saare threads (jaise GC) quota period ke shuru mein hi kha gaye toh baaki period container ruka rehta hai: latency spikes jabki average CPU kam dikhta hai. `/sys/fs/cgroup/cpu.stat` mein `nr_throttled`/`throttled_usec` badhna isi ka sign hai. Fix: thread pools/GC threads quota ke hisaab se, ya limit badhao.
:::

::: card
@q Volume, bind mount aur tmpfs mein kya farak hai?
@a Named volume Docker manage karta hai, container se independent lifecycle: DB data ke liye. Bind mount host ka path container mein: dev mein code/config, par image ki directory chhupa deta hai aur UID mismatch hota hai. tmpfs RAM mein, container ke saath khatam: scratch ya `--read-only` containers ka `/tmp`. Writable layer pe data container hatte hi gaya.
:::

::: card
@q Container networking: `localhost`, naam se DNS aur port publishing?
@a Har container ka apna net namespace, toh `localhost` = container khud. User-defined bridge network (Compose ka default) pe embedded DNS se container/service naam resolve hote hain; default bridge pe nahi. Same network ke containers kisi bhi port pe baat kar sakte hain; host se sirf `-p` wale ports, jo default 0.0.0.0 pe bind hote hain, isliye dev DBs `127.0.0.1:` pe. EXPOSE sirf documentation.
:::

::: card
@q Compose mein `depends_on` app ke start hone se pehle DB ready hone ki guarantee deta hai?
@a Short form sirf start order deta hai, readiness nahi: container start ho gaya matlab DB connections accept kar raha hai, ye zaroori nahi. `depends_on: {postgres: {condition: service_healthy}}` + Postgres pe healthcheck (`pg_isready`) se app tab start hoti hai jab check pass ho. Phir bhi app mein connection retry rakho, kyunki runtime pe bhi DB restart ho sakta hai.
:::

::: card
@q Docker image mein secrets kaise handle karoge?
@a ARG aur ENV kabhi nahi (history aur config mein dikhte hain), aur `COPY` + baad mein `rm` bhi nahi (file purani layer mein rehti hai). Build-time secrets ke liye BuildKit `RUN --mount=type=secret,id=...` + `docker build --secret`: sirf us RUN ke dauraan tmpfs file, kisi layer mein nahi. Runtime secrets deploy ke waqt: Compose/Kubernetes secrets, Vault, Secrets Manager.
:::

::: quiz
@q Ek Dockerfile mein `RUN curl -o /tmp/big.tar https://example.com/big.tar && tar -xf /tmp/big.tar -C /opt` ke baad ek alag line `RUN rm /tmp/big.tar` hai. Image size pe kya asar hoga?
@options
- Image se `big.tar` ka size ghat jaayega
- Koi asar nahi: tar pichhli layer mein hai, `rm` sirf whiteout banata hai
- Build fail hoga kyunki pichhli layer read-only hai
- `big.tar` sirf runtime pe dikhega
@answer 2
@explain Layers additive hain. Later layer ka delete ek whiteout hai jo file ko merged view se chhupata hai, par bytes pichhli layer mein ship hote rehte hain. Download, use aur delete ek hi RUN mein karo.
:::

::: quiz
@q `docker run --cpus=1.5 --memory=4g` container mein JDK 25 ka `Runtime.availableProcessors()` kya return karega?
@options
- 1
- 1.5 round down karke 1, aur Serial GC
- Host ke saare cores
- 2
@answer 4
@explain JVM cgroup v2 ka `cpu.max` (150000/100000) padh ke quota/period ka ceiling leti hai: 1.5 → 2. Host cores tab dikhte jab koi CPU limit na hoti.
:::

::: quiz
@q Dockerfile ki aakhri line `CMD java -jar app.jar` hai aur `docker stop` 10 second atak ke container ko `Exited (137)` kar deta hai. Sabse likely reason?
@options
- JVM ka shutdown hook 10 second se lamba chala
- Shell form ki wajah se `/bin/sh` PID 1 hai; SIGTERM JVM tak nahi pahuncha aur 10 s baad SIGKILL hua
- Container ki memory limit cross hui
- `STOPSIGNAL` set nahi tha
@answer 2
@explain Shell form `/bin/sh -c` chalata hai. Agar shell exec nahi karta toh woh PID 1 hai, aur PID 1 bina handler ke SIGTERM ignore karta hai. Timeout ke baad SIGKILL = 137. Exec form `ENTRYPOINT ["java", ...]` fix hai. STOPSIGNAL ka default SIGTERM theek hai.
:::

::: quiz
@q Container `--memory=1g` ke saath chal raha hai aur JVM ko `-Xmx1g` diya hai. Load pe container mar jaata hai, `OOMKilled=true`, logs mein koi `OutOfMemoryError` nahi. Kyun?
@options
- Heap 1 GB pe pahunchte hi JVM ne `System.exit` kiya
- Docker ne heap dump lene ke liye container roka
- Heap ke upar non-heap memory (Metaspace, stacks, code cache, direct buffers) se process ki total memory limit cross hui, aur kernel ne SIGKILL bheja
- `-Xmx` containers mein ignore hota hai
@answer 3
@explain cgroup limit poore process pe hai. Java ka `OutOfMemoryError` sirf JVM ki apni limits pe aata hai; container limit cross hone pe kernel ka OOM killer bina warning SIGKILL bhejta hai (exit 137). Heap ko limit ka ~70-75% rakho.
:::

::: quiz
@q Compose mein `app` aur `postgres` services ek hi project mein hain. App container se DB ka sahi JDBC URL kya hai?
@options
- `jdbc:postgresql://postgres:5432/orders`
- `jdbc:postgresql://localhost:5432/orders`
- `jdbc:postgresql://127.0.0.1:5432/orders`
- `jdbc:postgresql://0.0.0.0:5432/orders`
@answer 1
@explain Compose ek user-defined network banata hai jahan service naam DNS naam hai. `localhost`/`127.0.0.1` app container ka apna loopback hai, jahan Postgres nahi sun raha. `0.0.0.0` bind address hai, connect address nahi.
:::

::: quiz
@q Naive Dockerfile `COPY . .` phir `RUN ./mvnw package` hai. Ek `.java` file badli. Kya hoga?
@options
- Sirf woh class recompile hogi, dependencies cache se
- `COPY . .` cache se aayega kyunki instruction ka text nahi badla
- Poora build fail hoga
- `COPY . .` ka cache miss hoga aur uske baad ka `RUN` bhi, toh saari dependencies dobara download hongi
@answer 4
@explain COPY ka cache key copied files ke checksum se banta hai, sirf text se nahi. Ek step miss hua toh chain ki wajah se baad ke sab steps miss. Build files pehle copy karke dependencies alag layer mein lo.
:::

::: quiz
@q Build ke dauraan private Maven repo ka password chahiye. Sabse safe tareeka?
@options
- `ARG REPO_PASSWORD` aur `docker build --build-arg`
- `ENV REPO_PASSWORD=...` aur build ke baad `unset`
- `RUN --mount=type=secret,id=maven_settings,target=/root/.m2/settings.xml` aur `docker build --secret`
- `COPY settings.xml` aur agli line mein `RUN rm settings.xml`
@answer 3
@explain Secret mount sirf us RUN ke dauraan ek tmpfs file ki tarah hota hai aur kisi layer ya metadata mein nahi jaata. ARG `docker history` mein, ENV image config mein, aur COPY wali file pichhli layer mein reh jaati hai.
:::

::: quiz
@q M-series Mac pe banayi image x86 Kubernetes node pe `exec format error` deti hai. Sahi fix?
@options
- `docker buildx build --platform linux/amd64,linux/arm64 ... --push` se multi-arch image
- Base image ko `latest` pe karo
- Node pe Rosetta install karo
- JAR ko dobara compile karo, kyunki bytecode arch-specific hai
@answer 1
@explain Java bytecode platform-independent hai; problem base image ke JRE binary ki architecture hai (arm64 vs amd64). Buildx dono platforms ke manifests ek index mein push karta hai, aur har node apne arch wala pull karta hai.
:::

::: quiz
@q `eclipse-temurin:25-jre` based image mein `HEALTHCHECK CMD curl -f http://localhost:8080/actuator/health || exit 1` likha hai. Kya hoga?
@options
- Container healthy mark hoga
- Kubernetes is check ko liveness probe ki tarah use karega
- Container hamesha unhealthy rahega, kyunki JRE image mein `curl` installed nahi hai
- Docker build fail ho jaayega
@answer 3
@explain Temurin JRE image install ke baad `curl`/`wget` purge kar deta hai, toh command "not found" se fail hota hai aur check kabhi pass nahi hota. Build fail nahi hota kyunki HEALTHCHECK runtime pe chalta hai. Kubernetes Docker HEALTHCHECK ignore karta hai.
:::

::: quiz
@q Docker container ke process ko `SIGKILL` mila. `docker inspect` mein exit code kya dikhega?
@options
- 9
- 137
- 143
- 1
@answer 2
@explain Signal se mare process ka exit code 128 + signal number hota hai: SIGKILL (9) = 137. SIGTERM (15) pe saaf exit 143 hota.
:::
