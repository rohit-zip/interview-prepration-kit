# Kubernetes basics

[misc-06](#/topic/misc-06) mein ek container banaya aur chalaya. Production mein sawaal ye hai: 30 containers, 6 machines, ek machine raat ko mar gayi, naya version bina downtime ke kaise jaaye, load badhe toh pods kaun badhaye. Kubernetes (K8s) yahi kaam karta hai, aur SDE-2 interview mein uske sawaal "YAML yaad hai?" wale nahi hote. Poochte hain: reconciliation kya hai, `kubectl apply` se pod chalne tak kya hota hai, rolling update mein kitne pods down hote hain, liveness probe mein DB check kyun bura hai, pod `Pending` kyun hai, `OOMKilled` aur throttling ka farak, aur deploy ke dauraan 502 kyun aate hain. Ye chapter wahi cover karta hai: architecture, core objects (sab YAML validator-checked, current apiVersions), Spring Boot ke liye poora manifest set, probes aur graceful shutdown, requests/limits aur QoS, HPA ka formula, scheduling, networking, sidecars, RBAC, `kubectl` se debugging, aur traps. Teen `java run` toys mechanisms dikhate hain: reconcile loop, rolling update, aur HPA. Kubernetes 1.37 (Aug 2026) is waqt latest release hai, aur 1.38 16 Dec 2026 ko planned hai; running prose mein "1.3x" likha hai.

## Core idea: desired state aur reconciliation

Kubernetes ko tum **kya chahiye** batate ho ("orders ke 3 pods, image 1.4.2, har ek ko 1 GiB"), **kaise karna hai** nahi. Ye desired state API server ke through etcd mein store hota hai. Phir bahut saare **controllers** ek hi loop chalaate hain:

```text
loop forever:
    desired  = read spec from the API server
    observed = read actual state (pods, nodes, endpoints)
    if observed != desired: take one step to move closer
```

Ise **reconciliation** kehte hain. Ye level-triggered hai, event-triggered nahi: controller "kya event hua" pe nahi, "abhi farak kitna hai" pe kaam karta hai. Isliye ek event miss ho jaaye, ya controller restart ho, tab bhi agla loop sab theek kar deta hai. ReplicaSet controller ka ek toy:

```java run
import java.util.*;

public class Main {
    static class Pod {
        final String name, node;
        int restarts = 0;
        Pod(String name, String node) { this.name = name; this.node = node; }
        public String toString() { return name + "@" + node + (restarts > 0 ? " (restarts=" + restarts + ")" : ""); }
    }

    // The ReplicaSet controller's world: desired count vs pods it can observe through the API server
    static int desired = 3;
    static final Map<String, Boolean> nodeReady = new TreeMap<>(Map.of("node-a", true, "node-b", true, "node-c", true));
    static final List<Pod> pods = new ArrayList<>();
    static final String[] SUFFIX = {"x7k2p", "m4q9z", "c8w3n", "r2t6v", "h5j1d", "b9f4s", "q3n8k", "z6p2w"};
    static int created = 0;
    static long now = 0;                                       // manual clock, seconds

    static String pickNode() {                                 // a toy scheduler: ready node with the fewest pods
        String best = null;
        long bestCount = Long.MAX_VALUE;
        for (var e : nodeReady.entrySet()) {
            if (!e.getValue()) continue;
            long count = pods.stream().filter(p -> p.node.equals(e.getKey())).count();
            if (count < bestCount) { best = e.getKey(); bestCount = count; }
        }
        return best;
    }

    static void reconcile(String trigger) {
        System.out.printf("t=%3ds  %s%n        desired=%d observed=%d", now, trigger, desired, pods.size());
        List<String> actions = new ArrayList<>();
        while (pods.size() < desired) {                        // too few: create
            Pod p = new Pod("orders-6f9c7d8b4-" + SUFFIX[created++], pickNode());
            pods.add(p);
            actions.add("create " + p.name + " on " + p.node);
        }
        while (pods.size() > desired) {                        // too many: delete (toy rule: newest first)
            Pod p = pods.remove(pods.size() - 1);
            actions.add("delete " + p.name);
        }
        System.out.println(actions.isEmpty() ? " -> nothing to do" : " -> " + String.join(", ", actions));
    }

    public static void main(String[] args) {
        reconcile("Deployment created (replicas=3)");

        now = 40;                                              // a container crashes: kubelet restarts it in place
        pods.get(1).restarts++;
        reconcile("container in " + pods.get(1).name + " crashed");
        System.out.println("        kubelet restarted it in place: " + pods.get(1));

        now = 90;                                              // someone deletes a pod: the API object is gone
        Pod deleted = pods.remove(0);
        reconcile("kubectl delete pod " + deleted.name);

        now = 120;                                             // node-b stops heartbeating
        nodeReady.put("node-b", false);
        reconcile("node-b NotReady (pods not evicted yet)");
        now = 420;                                             // after the 300 s not-ready toleration: eviction
        int before = pods.size();
        pods.removeIf(p -> p.node.equals("node-b"));
        reconcile("evicted " + (before - pods.size()) + " pod(s) from node-b");

        now = 600;
        desired = 5;
        reconcile("kubectl scale --replicas=5");
        now = 660;
        desired = 2;
        reconcile("kubectl scale --replicas=2");
        System.out.println("final pods: " + pods);
    }
}
```

```output
t=  0s  Deployment created (replicas=3)
        desired=3 observed=0 -> create orders-6f9c7d8b4-x7k2p on node-a, create orders-6f9c7d8b4-m4q9z on node-b, create orders-6f9c7d8b4-c8w3n on node-c
t= 40s  container in orders-6f9c7d8b4-m4q9z crashed
        desired=3 observed=3 -> nothing to do
        kubelet restarted it in place: orders-6f9c7d8b4-m4q9z@node-b (restarts=1)
t= 90s  kubectl delete pod orders-6f9c7d8b4-x7k2p
        desired=3 observed=2 -> create orders-6f9c7d8b4-r2t6v on node-a
t=120s  node-b NotReady (pods not evicted yet)
        desired=3 observed=3 -> nothing to do
t=420s  evicted 1 pod(s) from node-b
        desired=3 observed=2 -> create orders-6f9c7d8b4-h5j1d on node-a
t=600s  kubectl scale --replicas=5
        desired=5 observed=3 -> create orders-6f9c7d8b4-b9f4s on node-c, create orders-6f9c7d8b4-q3n8k on node-a
t=660s  kubectl scale --replicas=2
        desired=2 observed=5 -> delete orders-6f9c7d8b4-q3n8k, delete orders-6f9c7d8b4-b9f4s, delete orders-6f9c7d8b4-h5j1d
final pods: [orders-6f9c7d8b4-c8w3n@node-c, orders-6f9c7d8b4-r2t6v@node-a]
```

Teen alag failures, teen alag "kaun theek karta hai":

- **Container crash** (t=40): pod object wahi hai, toh ReplicaSet ko kuch nahi dikhta. **kubelet** usi pod mein container restart karta hai (`restartPolicy: Always`), `RESTARTS` badhta hai. Baar baar crash ho toh restarts ke beech exponential backoff aata hai: yahi `CrashLoopBackOff` hai. Naya pod nahi banta, aur naye node pe bhi nahi jaata.
- **Pod delete/evict** (t=90): API object gaya, toh observed < desired, aur ReplicaSet controller naya pod (naya naam, shayad naya node) banata hai.
- **Node dead** (t=120 → 420): node controller node ko `NotReady` mark karta hai aur uspe taints lagata hai, par pods turant nahi hat-te. Har pod ko default **300 s** ki toleration milti hai (`node.kubernetes.io/not-ready` / `unreachable`), shayad network blip ho. Tab tak woh pods "observed" mein gine jaate hain, jabki asal mein serve nahi kar rahe (readiness fail hone se Service unhe traffic nahi bhejti). 5 minute baad eviction, phir replacement. Isiliye ek node ka marna kuch minute ke liye capacity kam karta hai; replicas ≥ 2 aur zones mein spread zaroori hai.

Ek chhota detail: toy ne `orders-6f9c7d8b4-...` naam diye. Asli naam bhi aise hi hote hain: Deployment ka naam + **pod-template-hash** (pod template ka hash, har version ka alag ReplicaSet) + 5 random characters.

## Architecture

```mermaid
flowchart LR
    U["kubectl / CI / GitOps"] -->|"HTTPS + RBAC"| API["kube-apiserver"]
    subgraph CP["Control plane"]
        API <--> E[("etcd")]
        S["kube-scheduler"] -->|watch + bind| API
        CM["kube-controller-manager"] -->|watch + update| API
        CCM["cloud-controller-manager"] -->|watch| API
    end
    subgraph W["Worker node"]
        K["kubelet"] -->|"CRI gRPC"| CR["containerd"]
        KP["kube-proxy or eBPF CNI"]
    end
    K -->|"watch pods for this node, report status"| API
    KP -->|watch Services and EndpointSlices| API
```

| Component | Kaam | Yaad rakhne wali baat |
|---|---|---|
| **kube-apiserver** | Akela gateway: authn, authz (RBAC), admission, validation, aur etcd mein read/write | Baaki sab components sirf API server se baat karte hain, etcd se seedha nahi. Horizontally scale hota hai (stateless) |
| **etcd** | Cluster ka saara state (Raft-based consistent KV store) | Quorum chahiye: 3 members 1 failure jhelte hain, 5 members 2. Iska backup = cluster ka backup |
| **kube-scheduler** | Har naye pod (jiska `nodeName` khaali hai) ke liye node chunta hai: filter (fit hota hai?) phir score (sabse achha kaunsa?) | Sirf decision leta hai (pod ko node pe "bind"), pod chalata nahi |
| **kube-controller-manager** | Built-in controllers: Deployment, ReplicaSet, StatefulSet, Job, Node, EndpointSlice, ServiceAccount... | Sab reconcile loops; leader election se ek hi active |
| **cloud-controller-manager** | Cloud se jude controllers: `LoadBalancer` Service ke liye cloud LB, node lifecycle, routes | EKS/GKE/AKS pe provider chalata hai |
| **kubelet** (har node) | Is node ke pods ko container runtime se chalata hai, probes chalata hai, status report karta hai | Static pods bhi chalata hai (control plane khud aksar static pods hai) |
| **container runtime** | containerd 2.x ya CRI-O, **CRI** interface se | dockershim 1.24 mein hata; Docker se bani images OCI hain toh chalti rehti hain ([misc-06](#/topic/misc-06)) |
| **kube-proxy** (har node) | Service ke virtual IP ko pods tak route karne ke rules (iptables default; nftables mode 1.33 mein GA; IPVS 1.35 mein deprecated) | Cilium jaise eBPF CNIs kube-proxy ko poora replace kar sakte hain |

Har cheez **watch** pe chalti hai: components API server pe long-lived watch khol ke changes ka intezaar karte hain, polling nahi karte. Isi se poora system loosely coupled hai: scheduler ko pata nahi Deployment kya hai, woh bas "bina node wale pods" dekhta hai.

### `kubectl apply` se running pod tak

```mermaid
sequenceDiagram
    participant U as kubectl
    participant A as kube-apiserver
    participant D as Deployment controller
    participant R as ReplicaSet controller
    participant S as Scheduler
    participant K as kubelet on node-a
    U->>A: apply Deployment orders
    A->>A: authn, RBAC, admission, validate, store in etcd
    D->>A: sees new Deployment, creates ReplicaSet
    R->>A: sees ReplicaSet wants 3, creates 3 Pods (no node)
    S->>A: sees unscheduled Pods, binds each to a node
    K->>A: sees a Pod bound to node-a
    K->>K: pull image, create sandbox, start containers via containerd
    K->>A: status Running, then Ready after the readiness probe
```

Har step pe sirf API server mein ek object badla, aur agla controller watch se jaag gaya. Koi component doosre ko seedha call nahi karta.

::: interview
"`kubectl apply -f deployment.yaml` ke baad pod chalne tak kya hota hai?" Jawab: "kubectl manifest API server ko bhejta hai. API server authenticate, RBAC authorize, admission controllers (mutating, validating) chalata hai aur object etcd mein save karta hai. Deployment controller watch se dekhta hai aur naye pod template ke liye ReplicaSet banata hai; ReplicaSet controller replicas jitne Pod objects banata hai, jinka abhi koi node nahi. Scheduler un unscheduled pods ke liye nodes filter aur score karke binding karta hai. Us node ka kubelet dekhta hai ki pod uske naam hai, CRI se containerd ko bolta hai: image pull, pod sandbox (network namespace, CNI se IP), init containers, phir app containers. Probes pass hone pe pod Ready, aur EndpointSlice controller use Service ke endpoints mein daal deta hai. Har step ek watch + reconcile loop hai."
:::

## Core objects

Saare manifests mein `apiVersion` + `kind` + `metadata` + `spec`. Current apiVersions: Pod, Service, ConfigMap, Secret, PVC, Namespace `v1`; Deployment, StatefulSet, DaemonSet, ReplicaSet `apps/v1`; Job, CronJob `batch/v1`; Ingress, NetworkPolicy `networking.k8s.io/v1`; HPA `autoscaling/v2`; PDB `policy/v1`; Gateway, HTTPRoute `gateway.networking.k8s.io/v1`. Purane tutorials ke `extensions/v1beta1` ya `autoscaling/v2beta2` ab exist hi nahi karte.

### Pod

Pod = ek ya zyada containers jo ek network namespace (ek IP, ek `localhost`), volumes aur lifecycle share karte hain, aur hamesha ek hi node pe saath schedule hote hain. Kubernetes ki sabse chhoti scheduling unit container nahi, pod hai.

```yaml
apiVersion: v1
kind: Pod
metadata:
  name: debug-curl
  namespace: shop
  labels:
    app.kubernetes.io/name: debug-curl
spec:
  restartPolicy: Never
  containers:
    - name: curl
      image: curlimages/curl:8.24.0
      command: ["curl", "-sS", "http://orders.shop.svc.cluster.local/actuator/health"]
```

Pod khud se **mortal** hai: node mara ya pod delete hua toh koi use wapas nahi laata. Isliye app pods hamesha kisi controller (Deployment, StatefulSet, Job) se banao. Akela pod sirf debugging ya one-off kaam ke liye.

### Labels aur selectors

Labels key-value tags hain; selectors unhe query karte hain. Yahi poore Kubernetes ki "wiring" hai: Deployment apne pods labels se pehchanta hai, Service apne endpoints labels se, NetworkPolicy aur PDB bhi. Recommended keys: `app.kubernetes.io/name`, `app.kubernetes.io/version`, `app.kubernetes.io/component`, `app.kubernetes.io/part-of`.

```bash
kubectl get pods -n shop -l app.kubernetes.io/name=orders
kubectl get pods -n shop -l 'app.kubernetes.io/name=orders,app.kubernetes.io/version!=1.4.2'
kubectl get pods -n shop --show-labels
```

Do rules: Deployment ka `spec.selector.matchLabels` pod template ke labels se **match hona chahiye** (API reject karta hai warna), aur Deployment ka selector create ke baad **immutable** hai. Service selector galat likha toh koi error nahi aata: Service bas zero endpoints ke saath baithi rehti hai (Trap 5).

### Deployment aur ReplicaSet

**ReplicaSet** "N copies chalao" rakhta hai. **Deployment** ReplicaSets ko manage karta hai: har naya pod template (nayi image, naya env) = naya ReplicaSet, aur rolling update purane ko dheere-dheere ghata ke naye ko badhata hai. Tum ReplicaSet seedha kabhi nahi banate.

```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: orders
  namespace: shop
spec:
  replicas: 4
  revisionHistoryLimit: 5
  selector:
    matchLabels:
      app.kubernetes.io/name: orders
  strategy:
    type: RollingUpdate
    rollingUpdate:
      maxSurge: 1
      maxUnavailable: 1
  template:
    metadata:
      labels:
        app.kubernetes.io/name: orders
    spec:
      containers:
        - name: app
          image: registry.example.com/shop/orders-service:1.4.2
          ports:
            - name: http
              containerPort: 8080
```

**Rolling update ke do knobs**: `maxSurge` = desired se kitne **extra** pods ban sakte hain, `maxUnavailable` = desired mein se kitne **kam** available ho sakte hain. Dono number ya percentage ho sakte hain (default 25%/25%), aur percentage pe rounding alag hai: **surge upar round hota hai, unavailable neeche** (safe side). Dono 0 nahi ho sakte, warna rollout shuru hi nahi ho sakta. Deployment controller ka loop toy mein:

```java run
import java.util.*;

public class Main {
    // Percentages resolve like the Deployment controller: maxSurge rounds UP, maxUnavailable rounds DOWN
    static int resolve(String v, int replicas, boolean roundUp) {
        if (!v.endsWith("%")) return Integer.parseInt(v);
        double exact = replicas * Integer.parseInt(v.substring(0, v.length() - 1)) / 100.0;
        return (int) (roundUp ? Math.ceil(exact) : Math.floor(exact));
    }

    static void rollout(int replicas, String surgeSpec, String unavailableSpec) {
        int surge = resolve(surgeSpec, replicas, true);
        int maxUnavailable = resolve(unavailableSpec, replicas, false);
        System.out.printf("replicas=%d maxSurge=%s -> %d, maxUnavailable=%s -> %d%n",
                replicas, surgeSpec, surge, unavailableSpec, maxUnavailable);
        if (surgeSpec.equals("0") && unavailableSpec.equals("0")) {
            System.out.println("  rejected by API validation: both cannot be 0 (the rollout could never start)");
            return;
        }
        if (surge == 0 && maxUnavailable == 0) {               // percentages rounded both to 0
            maxUnavailable = 1;
            System.out.println("  both resolved to 0, so the controller uses maxUnavailable = 1");
        }
        int oldPods = replicas, newReady = 0, newStarting = 0, step = 0, minAvailable = replicas - maxUnavailable;
        System.out.printf("  %-6s %4s %10s %13s %6s %10s%n", "step", "old", "new ready", "new starting", "total", "available");
        while (oldPods > 0 || newReady < replicas) {
            // 1. scale up the new ReplicaSet, never above replicas + maxSurge pods in total
            int newTotal = newReady + newStarting;
            int create = Math.max(0, Math.min(replicas - newTotal, replicas + surge - (oldPods + newTotal)));
            newStarting += create;
            // 2. scale down the old ReplicaSet, never below replicas - maxUnavailable available pods
            int all = oldPods + newReady + newStarting;
            int remove = Math.max(0, Math.min(oldPods, all - minAvailable - newStarting));
            oldPods -= remove;
            step++;
            System.out.printf("  %-6d %4d %10d %13d %6d %10d   (+%d new, -%d old)%n",
                    step, oldPods, newReady, newStarting, oldPods + newReady + newStarting, oldPods + newReady, create, remove);
            // 3. time passes: every starting pod passes its readiness probe
            newReady += newStarting;
            newStarting = 0;
        }
        System.out.printf("  done: %d new pods ready after %d steps%n", newReady, step);
    }

    public static void main(String[] args) {
        rollout(4, "1", "1");
        rollout(4, "1", "0");
        rollout(10, "25%", "25%");
        rollout(3, "0%", "25%");
        rollout(2, "0", "0");
    }
}
```

```output
replicas=4 maxSurge=1 -> 1, maxUnavailable=1 -> 1
  step    old  new ready  new starting  total  available
  1         3          0             1      4          3   (+1 new, -1 old)
  2         2          1             1      4          3   (+1 new, -1 old)
  3         1          2             1      4          3   (+1 new, -1 old)
  4         0          3             1      4          3   (+1 new, -1 old)
  done: 4 new pods ready after 4 steps
replicas=4 maxSurge=1 -> 1, maxUnavailable=0 -> 0
  step    old  new ready  new starting  total  available
  1         4          0             1      5          4   (+1 new, -0 old)
  2         3          1             0      4          4   (+0 new, -1 old)
  3         3          1             1      5          4   (+1 new, -0 old)
  4         2          2             0      4          4   (+0 new, -1 old)
  5         2          2             1      5          4   (+1 new, -0 old)
  6         1          3             0      4          4   (+0 new, -1 old)
  7         1          3             1      5          4   (+1 new, -0 old)
  8         0          4             0      4          4   (+0 new, -1 old)
  done: 4 new pods ready after 8 steps
replicas=10 maxSurge=25% -> 3, maxUnavailable=25% -> 2
  step    old  new ready  new starting  total  available
  1         8          0             3     11          8   (+3 new, -2 old)
  2         5          3             2     10          8   (+2 new, -3 old)
  3         3          5             3     11          8   (+3 new, -2 old)
  4         0          8             2     10          8   (+2 new, -3 old)
  done: 10 new pods ready after 4 steps
replicas=3 maxSurge=0% -> 0, maxUnavailable=25% -> 0
  both resolved to 0, so the controller uses maxUnavailable = 1
  step    old  new ready  new starting  total  available
  1         2          0             0      2          2   (+0 new, -1 old)
  2         2          0             1      3          2   (+1 new, -0 old)
  3         1          1             0      2          2   (+0 new, -1 old)
  4         1          1             1      3          2   (+1 new, -0 old)
  5         0          2             0      2          2   (+0 new, -1 old)
  6         0          2             1      3          2   (+1 new, -0 old)
  done: 3 new pods ready after 6 steps
replicas=2 maxSurge=0 -> 0, maxUnavailable=0 -> 0
  rejected by API validation: both cannot be 0 (the rollout could never start)
```

Har step mein do invariants dikhte hain: `total ≤ replicas + maxSurge` aur `available ≥ replicas − maxUnavailable`. (Toy mein ek "step" = ek reconcile + naye pods ka ready hona; asal mein ye readiness probe aur `minReadySeconds` pe depend karta hai.) Kya chunna hai:

- **`maxSurge: 1, maxUnavailable: 0`**: capacity kabhi kam nahi hoti (zero-downtime ka safest), par slow (8 steps) aur ek extra pod ki jagah chahiye. Chhote replica counts wali APIs ke liye best.
- **`1/1`**: do guna tez, par rollout ke dauraan 25% capacity kam. Load peak pe deploy kiya toh baaki pods pe pressure.
- **`25%/25%`** (default): 10 replicas pe surge 3 (2.5 upar), unavailable 2 (2.5 neeche).
- **Rounding trap**: `maxSurge: 0%` aur 3 replicas pe `25%` → dono 0 ho gaye, toh controller khud `maxUnavailable = 1` le leta hai, warna rollout atak jaata.

Naya ReplicaSet tabhi aage badhta hai jab naye pods **Ready** hon. Readiness probe nahi hai toh container start hote hi "ready" maana jaata hai, aur rollout bina warm-up ke purane pods hata deta hai (Trap 2). Naya version crash karta rahe toh rollout atak jaata hai (purane pods `maxUnavailable` se zyada nahi hat-te), aur `progressDeadlineSeconds` (default 600) ke baad Deployment `ProgressDeadlineExceeded` condition dikhata hai. Ye khud rollback nahi karta: tumhe ya tumhari CD pipeline ko karna hai.

```bash
kubectl set image deployment/orders app=registry.example.com/shop/orders-service:1.4.3 -n shop
kubectl rollout status deployment/orders -n shop --timeout=5m
kubectl rollout history deployment/orders -n shop
kubectl rollout undo deployment/orders -n shop                 # back to the previous ReplicaSet
kubectl rollout undo deployment/orders -n shop --to-revision=3
kubectl rollout restart deployment/orders -n shop              # new pods, same spec (e.g. to pick up a Secret)
```

Rollback sasta hai kyunki purana ReplicaSet (0 replicas pe) pada hai; `revisionHistoryLimit` batata hai kitne rakhne hain. Deployment sirf `RollingUpdate` aur `Recreate` (sab purane hatao, phir naye; downtime, par do versions kabhi saath nahi) jaanta hai. Blue-green aur canary ke liye Argo Rollouts/Flagger jaise tools, ya Gateway API ke weighted routes.

### Service: pods ke saamne ek stable address

Pods aate-jaate hain aur har naye pod ka IP naya hota hai. **Service** ek stable virtual IP (ClusterIP) + DNS naam deta hai, aur traffic label selector se match hone wale **Ready** pods mein baant-ta hai. Teen + ek types:

```yaml
apiVersion: v1
kind: Service
metadata:
  name: orders
  namespace: shop
spec:
  type: ClusterIP
  selector:
    app.kubernetes.io/name: orders
  ports:
    - name: http
      port: 80
      targetPort: http
---
apiVersion: v1
kind: Service
metadata:
  name: orders-nodeport
  namespace: shop
spec:
  type: NodePort
  selector:
    app.kubernetes.io/name: orders
  ports:
    - name: http
      port: 80
      targetPort: 8080
      nodePort: 30080
---
apiVersion: v1
kind: Service
metadata:
  name: orders-public
  namespace: shop
spec:
  type: LoadBalancer
  selector:
    app.kubernetes.io/name: orders
  ports:
    - name: https
      port: 443
      targetPort: 8080
```

| Type | Kya milta hai | Kab |
|---|---|---|
| `ClusterIP` (default) | Cluster ke andar virtual IP + DNS `orders.shop.svc.cluster.local` | Service-to-service; 90% cases |
| `NodePort` | ClusterIP + **har node** pe ek port (default range 30000–32767) | Bahar ka LB khud lagana ho; dev clusters |
| `LoadBalancer` | NodePort + cloud ka external load balancer (cloud-controller-manager banata hai) | Ek service ko seedha internet/VPC pe; har Service = ek alag LB (mehnga) |
| Headless (`clusterIP: None`) | Koi virtual IP nahi; DNS seedha **har pod ka IP** deta hai | StatefulSets, client-side load balancing, gRPC |

`port` = Service ka port, `targetPort` = container ka port (number ya naam; naam use karo taaki container port badle toh Service na toote). Bahut saari HTTP services ko ek hi external LB se expose karna ho toh har ek ko `LoadBalancer` mat banao: Ingress ya Gateway API.

### Ingress aur Gateway API

**Ingress** (`networking.k8s.io/v1`) L7 routing rules ka purana standard hai: host/path → Service. Rules sirf data hain; asli kaam ek **Ingress controller** karta hai (NGINX, Traefik, HAProxy, cloud LBs).

```yaml
apiVersion: networking.k8s.io/v1
kind: Ingress
metadata:
  name: shop
  namespace: shop
spec:
  ingressClassName: example-lb
  tls:
    - hosts: ["api.example.com"]
      secretName: api-example-com-tls
  rules:
    - host: api.example.com
      http:
        paths:
          - path: /orders
            pathType: Prefix
            backend:
              service:
                name: orders
                port:
                  name: http
```

::: warn
**Ingress NGINX (kubernetes/ingress-nginx) 24 March 2026 ko retire ho gaya**: na nayi releases, na security fixes. Chalte installs chalte rahenge, par naye clusters pe "ingress-nginx install karo" ab purani advice hai. Ingress **API** deprecated nahi hai (doosre controllers use support karte hain), par Kubernetes project ki recommended direction **Gateway API** hai, aur migration ke liye Ingress2Gateway 1.0 tool hai. Interview mein ye bolna ki "ingress-nginx retire ho gaya, hum Gateway API pe ja rahe hain" tumhe current dikhata hai.
:::

**Gateway API** (`gateway.networking.k8s.io/v1`, GA since v1.0; latest v1.7 as of Dec 2026) roles ko alag karta hai: platform team `GatewayClass` aur `Gateway` (listeners, TLS, kaunse namespaces attach kar sakte hain) sambhalti hai, app team apne namespace mein `HTTPRoute` likhti hai. Header matching, traffic splitting (canary), redirects, timeouts sab spec mein hain, annotations ki jungle mein nahi:

```yaml
apiVersion: gateway.networking.k8s.io/v1
kind: Gateway
metadata:
  name: public
  namespace: infra
spec:
  gatewayClassName: example-gateway-class
  listeners:
    - name: https
      protocol: HTTPS
      port: 443
      hostname: "api.example.com"
      tls:
        mode: Terminate
        certificateRefs:
          - name: api-example-com-tls
      allowedRoutes:
        namespaces:
          from: All
---
apiVersion: gateway.networking.k8s.io/v1
kind: HTTPRoute
metadata:
  name: orders
  namespace: shop
spec:
  parentRefs:
    - name: public
      namespace: infra
  hostnames: ["api.example.com"]
  rules:
    - matches:
        - path:
            type: PathPrefix
            value: /orders
      backendRefs:
        - name: orders
          port: 80
          weight: 90
        - name: orders-canary
          port: 80
          weight: 10
```

Ek line mein farak: Ingress = ek resource, sirf HTTP host/path, baaki sab controller-specific annotations; Gateway API = role-oriented (infra vs app), portable features (weights, headers, gRPC/TCP routes), cross-namespace attach ke explicit rules.

### ConfigMap aur Secret

Config image ke bahar rakho, taaki ek hi image dev/stage/prod pe chale (12-factor). **ConfigMap** non-sensitive key-values ya files; **Secret** sensitive data.

```yaml
apiVersion: v1
kind: ConfigMap
metadata:
  name: orders-config
  namespace: shop
data:
  SPRING_PROFILES_ACTIVE: "prod"
  ORDERS_MAX_ITEMS: "50"
  FEATURE_NEW_CHECKOUT: "true"
  application-prod.yml: |
    spring:
      kafka:
        bootstrap-servers: kafka.messaging.svc.cluster.local:9092
---
apiVersion: v1
kind: Secret
metadata:
  name: orders-db
  namespace: shop
type: Opaque
stringData:
  username: orders_app
  password: change-me-in-the-secret-store
```

ConfigMap `data` ki values **strings** hoti hain: `50` ya `true` bina quotes ke likha toh YAML number/boolean banega aur API reject karega. Secret mein `stringData` likho, API server khud base64 karke `data` mein rakhta hai.

**Secret secret nahi hai, by default.** `data` sirf **base64-encoded** hai, encrypted nahi:

```text
$ kubectl get secret orders-db -n shop -o jsonpath='{.data.password}'
Y2hhbmdlLW1lLWluLXRoZS1zZWNyZXQtc3RvcmU=

$ kubectl get secret orders-db -n shop -o jsonpath='{.data.password}' | base64 -d
change-me-in-the-secret-store
```

Jiske paas Secret `get` karne ki RBAC permission hai (ya namespace mein pod banane ki, kyunki pod Secret mount kar sakta hai), woh password padh sakta hai. Asli protection: etcd **encryption at rest** (KMS provider), tight RBAC, Git mein plain Secret kabhi nahi (Sealed Secrets/SOPS), aur aksar **External Secrets Operator** ya CSI driver se Vault/AWS Secrets Manager.

Pod mein do tareeke se aate hain, aur farak interview mein poochha jaata hai:

| | Env vars (`envFrom`, `valueFrom`) | Volume mount (files) |
|---|---|---|
| Update pe | **Kabhi update nahi** hote; pod restart chahiye (`kubectl rollout restart`) | Files kuch der mein (kubelet sync, ~ek minute tak) update hoti hain, `subPath` mount ko chhod ke |
| Leak ka risk | `/proc/<pid>/environ`, crash dumps, child processes, `kubectl describe` jaise tools | Kam: file permissions se control |
| Spring | `SPRING_DATASOURCE_URL` relaxed binding se seedha | `spring.config.import=configtree:/etc/secrets/` |

### Baaki workloads aur storage

**Namespace**: resources ke naam ka scope aur RBAC, quotas (`ResourceQuota`, `LimitRange`) aur NetworkPolicy ki boundary. Security boundary *nahi* hai: same node pe sab pods kernel share karte hain.

**StatefulSet**: databases, Kafka, ZooKeeper jaise stateful apps ke liye. Deployment se teen farak: **stable naam** (`kafka-0`, `kafka-1`, ...; restart ke baad bhi wahi), **har pod ka apna PVC** (`volumeClaimTemplates`; pod reschedule ho toh wahi disk wapas milti hai), aur **ordered** start/stop/update (`kafka-0` pehle). Saath mein ek headless Service, jisse har pod ka stable DNS naam milta hai: `kafka-0.kafka-headless.messaging.svc.cluster.local`.

```yaml
apiVersion: v1
kind: Service
metadata:
  name: kafka-headless
  namespace: messaging
spec:
  clusterIP: None
  selector:
    app.kubernetes.io/name: kafka
  ports:
    - name: broker
      port: 9092
    - name: controller
      port: 9093
---
apiVersion: apps/v1
kind: StatefulSet
metadata:
  name: kafka
  namespace: messaging
spec:
  serviceName: kafka-headless
  replicas: 3
  selector:
    matchLabels:
      app.kubernetes.io/name: kafka
  template:
    metadata:
      labels:
        app.kubernetes.io/name: kafka
    spec:
      containers:
        - name: kafka
          image: apache/kafka:4.4.0
          ports:
            - name: broker
              containerPort: 9092
            - name: controller
              containerPort: 9093
          volumeMounts:
            - name: data
              mountPath: /var/lib/kafka/data
  volumeClaimTemplates:
    - metadata:
        name: data
      spec:
        accessModes: ["ReadWriteOnce"]
        storageClassName: fast-ssd
        resources:
          requests:
            storage: 100Gi
```

(Asli Kafka ke liye env/config bhi chahiye; production mein log aksar Strimzi jaisa **operator** use karte hain, jo CRDs + custom controllers se upgrades, rebalancing aur failover sambhalta hai. Operator = "ek human operator ka gyaan ek reconcile loop mein".)

**DaemonSet**: har (ya selected) node pe exactly ek pod: log shippers (Fluent Bit), node exporters, CNI agents, kube-proxy khud. Naya node aaya toh pod apne aap.

**Job / CronJob**: complete hone wala kaam. Job pod ko success tak chalata hai (`backoffLimit` retries, `completions`/`parallelism`, `activeDeadlineSeconds`). CronJob schedule pe Jobs banata hai:

```yaml
apiVersion: batch/v1
kind: CronJob
metadata:
  name: orders-cleanup
  namespace: shop
spec:
  schedule: "30 2 * * *"
  timeZone: "Asia/Kolkata"
  concurrencyPolicy: Forbid
  startingDeadlineSeconds: 600
  successfulJobsHistoryLimit: 3
  failedJobsHistoryLimit: 3
  jobTemplate:
    spec:
      backoffLimit: 2
      activeDeadlineSeconds: 1800
      template:
        spec:
          restartPolicy: OnFailure
          containers:
            - name: cleanup
              image: registry.example.com/shop/orders-service:1.4.2
              args: ["--spring.main.web-application-type=none", "--app.job=cleanup-expired-carts"]
```

`concurrencyPolicy: Forbid`: pichhla run chal raha ho toh naya skip. CronJob "at least once" type hai (kabhi miss, kabhi do baar ho sakta hai), toh job **idempotent** likho. Ek distributed scheduler ka poora design [hld-d17](#/topic/hld-d17) mein hai.

**Storage**: **PersistentVolume (PV)** asli disk hai (EBS volume, NFS share), **PersistentVolumeClaim (PVC)** pod ki "mujhe 100 Gi RWO chahiye" request, aur **StorageClass** batata hai disk kaise banao (provisioner, type, `reclaimPolicy`, `volumeBindingMode: WaitForFirstConsumer` taaki disk usi zone mein bane jahan pod schedule hua). Aaj kal PVs haath se nahi banate: PVC + StorageClass se **dynamic provisioning** (CSI driver) hota hai.

```yaml
apiVersion: storage.k8s.io/v1
kind: StorageClass
metadata:
  name: fast-ssd
provisioner: ebs.csi.aws.com
parameters:
  type: gp3
reclaimPolicy: Retain
volumeBindingMode: WaitForFirstConsumer
allowVolumeExpansion: true
---
apiVersion: v1
kind: PersistentVolumeClaim
metadata:
  name: reports
  namespace: shop
spec:
  accessModes: ["ReadWriteOnce"]
  storageClassName: fast-ssd
  resources:
    requests:
      storage: 20Gi
```

Access modes: `ReadWriteOnce` (ek node mount kar sakta hai; EBS jaise block disks), `ReadWriteOncePod` (sirf ek pod), `ReadWriteMany` (bahut nodes; EFS/NFS jaise file systems). `reclaimPolicy: Retain` = PVC delete hone pe disk nahi mitti (databases ke liye safe), `Delete` = saath mein gayi.

## Spring Boot on Kubernetes

### Poora manifest set

[misc-06](#/topic/misc-06) wali `orders-service:1.4.2` image ke liye ek service ka production-shaped set: ConfigMap + Deployment + Service + HPA + PodDisruptionBudget. Ek file, `---` se alag documents:

```yaml
apiVersion: v1
kind: ConfigMap
metadata:
  name: orders-config
  namespace: shop
data:
  SPRING_PROFILES_ACTIVE: "prod"
  SPRING_DATASOURCE_URL: "jdbc:postgresql://orders-db.shop.svc.cluster.local:5432/orders"
  JAVA_TOOL_OPTIONS: "-XX:ActiveProcessorCount=2"
  SPRING_LIFECYCLE_TIMEOUTPERSHUTDOWNPHASE: "30s"
---
apiVersion: apps/v1
kind: Deployment
metadata:
  name: orders
  namespace: shop
  labels:
    app.kubernetes.io/name: orders
spec:
  # no "replicas" here: the HPA owns the replica count
  revisionHistoryLimit: 5
  selector:
    matchLabels:
      app.kubernetes.io/name: orders
  strategy:
    type: RollingUpdate
    rollingUpdate:
      maxSurge: 1
      maxUnavailable: 0
  template:
    metadata:
      labels:
        app.kubernetes.io/name: orders
        app.kubernetes.io/version: "1.4.2"
    spec:
      terminationGracePeriodSeconds: 45
      securityContext:
        runAsNonRoot: true
        runAsUser: 10001
        seccompProfile:
          type: RuntimeDefault
      topologySpreadConstraints:
        - maxSkew: 1
          topologyKey: topology.kubernetes.io/zone
          whenUnsatisfiable: ScheduleAnyway
          labelSelector:
            matchLabels:
              app.kubernetes.io/name: orders
      containers:
        - name: app
          image: registry.example.com/shop/orders-service:1.4.2
          imagePullPolicy: IfNotPresent
          ports:
            - name: http
              containerPort: 8080
          envFrom:
            - configMapRef:
                name: orders-config
          env:
            - name: SPRING_DATASOURCE_USERNAME
              valueFrom:
                secretKeyRef:
                  name: orders-db
                  key: username
            - name: SPRING_DATASOURCE_PASSWORD
              valueFrom:
                secretKeyRef:
                  name: orders-db
                  key: password
          resources:
            requests:
              cpu: "1"
              memory: 1Gi
            limits:
              memory: 1Gi
          startupProbe:
            httpGet:
              path: /actuator/health/liveness
              port: http
            periodSeconds: 5
            failureThreshold: 36
          livenessProbe:
            httpGet:
              path: /actuator/health/liveness
              port: http
            periodSeconds: 10
            timeoutSeconds: 2
            failureThreshold: 3
          readinessProbe:
            httpGet:
              path: /actuator/health/readiness
              port: http
            periodSeconds: 5
            timeoutSeconds: 2
            failureThreshold: 2
          lifecycle:
            preStop:
              sleep:
                seconds: 10
          securityContext:
            allowPrivilegeEscalation: false
            readOnlyRootFilesystem: true
            capabilities:
              drop: ["ALL"]
          volumeMounts:
            - name: tmp
              mountPath: /tmp
      volumes:
        - name: tmp
          emptyDir:
            sizeLimit: 128Mi
---
apiVersion: v1
kind: Service
metadata:
  name: orders
  namespace: shop
spec:
  selector:
    app.kubernetes.io/name: orders
  ports:
    - name: http
      port: 80
      targetPort: http
---
apiVersion: autoscaling/v2
kind: HorizontalPodAutoscaler
metadata:
  name: orders
  namespace: shop
spec:
  scaleTargetRef:
    apiVersion: apps/v1
    kind: Deployment
    name: orders
  minReplicas: 3
  maxReplicas: 12
  metrics:
    - type: Resource
      resource:
        name: cpu
        target:
          type: Utilization
          averageUtilization: 60
  behavior:
    scaleDown:
      stabilizationWindowSeconds: 300
---
apiVersion: policy/v1
kind: PodDisruptionBudget
metadata:
  name: orders
  namespace: shop
spec:
  minAvailable: 2
  selector:
    matchLabels:
      app.kubernetes.io/name: orders
```

Har hissa kisi interview sawaal ka jawab hai; neeche ek-ek karke. Saath mein do baatein jo file se nahi dikhti: `replicas` jaan-boojh ke nahi likha (HPA aur `kubectl apply`/GitOps ek doosre ka replica count overwrite karte rehte, Trap 8), aur `readOnlyRootFilesystem` + `/tmp` ka `emptyDir` wahi pattern hai jo Docker mein `--read-only --tmpfs /tmp` tha. Ek aur hardening option: user namespaces (1.36 mein GA) ke liye pod spec mein `hostUsers: false`, jisse container ka root host pe ek unprivileged UID ban jaata hai.

### Probes: liveness vs readiness vs startup

Spring ka side (availability states, health groups, `/actuator/health/liveness` aur `/readiness`, aur liveness mein DB kyun nahi) [spring-04](#/topic/spring-04) mein detail mein hai. Yahan Kubernetes ka side: kubelet probe fail hone pe kya karta hai, aur timing ka hisaab.

| Probe | Sawaal | Fail hone pe kubelet | Spring endpoint |
|---|---|---|---|
| **startup** | "App start ho chuki?" | `failureThreshold` × `periodSeconds` ke baad container restart. Jab tak pass na ho, liveness/readiness **chalte hi nahi** | `/actuator/health/liveness` |
| **liveness** | "Process atka hua (deadlock, broken state) hai, restart se theek hoga?" | Container **restart** | `/actuator/health/liveness` (sirf internal state) |
| **readiness** | "Abhi traffic le sakta hoon?" | Pod EndpointSlices se **hat-ta hai** (restart nahi); pass hone pe wapas | `/actuator/health/readiness` |

Timing ka hisaab upar wale manifest se:

- **Startup budget** = 36 × 5 s = **180 s**. Slow JVM startup (Flyway migrations, cache warm-up) ke liye startup probe hi sahi jagah hai. Purana tareeka tha liveness pe bada `initialDelaySeconds`, jo har restart pe bhi wait karata tha aur app atki ho toh bhi der se pakadta tha.
- **Liveness**: 3 × 10 s = ~30 s tak fail ho tab restart. Bahut aggressive (1 failure, 1 s timeout) rakha toh ek lamba GC pause = restart = baaki pods pe load = unke GC pause = **cascading restarts**.
- **Readiness**: 2 × 5 s = ~10 s mein traffic se bahar. Ye tez hona chahiye, aur ye restart nahi karta, toh ise thoda sensitive rakhna safe hai.
- Probe defaults (jab na likho): `periodSeconds` 10, `timeoutSeconds` 1, `failureThreshold` 3, `successThreshold` 1. Default 1 s timeout GC-heavy JVM pe chhota pad sakta hai.

Kubernetes pe chalne ka pata chalte hi (env mein `KUBERNETES_SERVICE_HOST`) Spring Boot liveness/readiness groups khud enable kar deta hai.

### Graceful shutdown aur endpoint removal race

Rolling update ya scale-down pe pod delete hota hai. Do kaam **parallel** mein shuru hote hain, aur yahi problem hai:

```mermaid
sequenceDiagram
    participant API as kube-apiserver
    participant K as kubelet
    participant App as JVM (Spring)
    participant EP as EndpointSlice controller
    participant P as kube-proxy / LB (every node)
    API->>K: pod marked Terminating
    API->>EP: pod marked Terminating
    K->>K: preStop sleep 10s
    EP->>P: remove pod IP from endpoints
    P->>P: rules updated (takes a few seconds)
    K->>App: SIGTERM after preStop
    App->>App: stop accepting, finish in-flight (up to 30s)
    App->>K: exit 143
    Note over K,App: SIGKILL if still running at terminationGracePeriodSeconds (45s)
```

Bina `preStop` ke: kubelet turant `SIGTERM` bhejta hai, Spring naye connections lena band karta hai, par kuch nodes ke kube-proxy rules aur bahar ka load balancer abhi bhi is pod IP pe traffic bhej rahe hain (unhe update hone mein seconds lagte hain). Result: har deploy pe kuch **connection refused / 502**. Fix ki teen parts:

1. **`preStop` sleep** (5–15 s): `SIGTERM` ko der se bhejo, taaki endpoint removal poore cluster mein pahunch jaaye. Built-in `sleep` action image mein `sleep` binary nahi maangta (distroless pe bhi chalta hai); purana tareeka `exec: ["sh", "-c", "sleep 10"]` tha.
2. **App-side graceful shutdown**: Spring Boot 3.4+ mein **default on** hai (pehle `server.shutdown=graceful` likhna padta tha): naye requests band, in-flight requests ko `spring.lifecycle.timeout-per-shutdown-phase` (default 30 s) tak poora hone do, phir context close (Kafka consumers, Hikari pool).
3. **`terminationGracePeriodSeconds` ≥ preStop + app shutdown + buffer**. Grace period preStop ke **shuru** se ginta hai: 10 + 30 + 5 = 45. Default 30 rakha aur preStop 10 + Spring 30 maanga, toh 30 s pe `SIGKILL` (137) beech shutdown mein.

Aur [misc-06](#/topic/misc-06) wali baat: ye sab tabhi kaam karta hai jab JVM PID 1 ho (exec-form `ENTRYPOINT`), warna `SIGTERM` JVM tak pahunchta hi nahi.

::: interview
"Har deployment pe kuch seconds ke liye 502 aate hain, kyun aur kaise theek karoge?" Jawab: "Pod delete hone pe do cheezein parallel hoti hain: kubelet container ko SIGTERM bhejta hai, aur EndpointSlice controller pod ko endpoints se hatata hai, jiske baad har node ka kube-proxy aur bahar ka LB update hota hai. Dusra kaam slow hai, toh app band hone ke baad bhi kuch traffic purane pod pe aata hai. Fix: `preStop` sleep 5-10 s taaki SIGTERM endpoint removal ke baad aaye; app mein graceful shutdown (Boot 3.4+ default) taaki in-flight requests poore hon; `terminationGracePeriodSeconds` ko preStop + shutdown timeout se bada rakho; aur readiness probe + `maxUnavailable: 0` taaki naye pods ready hue bina purane na hat-ein. Saath mein JVM PID 1 ho, aur PDB taaki node drain ek saath saare pods na nikaale."
:::

### Requests vs limits, aur QoS

| | `requests` | `limits` |
|---|---|---|
| Matlab | "Mujhe kam se kam itna chahiye" (guaranteed reservation) | "Isse zyada kabhi nahi" |
| Kaun use karta hai | **Scheduler**: node pe sirf tab rakhega jab allocatable − baaki pods ke requests ≥ ye requests | **Kernel (cgroups)** runtime pe |
| CPU | `cpu.weight` (contention pe hissa) | `cpu.max` quota: cross karne pe **throttle**, process zinda |
| Memory | Node memory pressure pe eviction order | `memory.max`: cross karne pe **OOMKilled** (137), container restart |

Teen QoS classes, requests/limits se khud nikalti hain:

| QoS class | Condition | Node memory pressure pe |
|---|---|---|
| **Guaranteed** | Har container mein CPU aur memory dono ke requests = limits | Sabse aakhir mein evict |
| **Burstable** | Kam se kam ek request/limit hai, par Guaranteed nahi | Beech mein (jo request se zyada use kar rahe, pehle) |
| **BestEffort** | Koi request/limit nahi | Sabse pehle evict |

Upar ka manifest **Burstable** hai: memory request = limit (1 GiB), CPU request 1 aur **koi CPU limit nahi**. Ye common JVM recipe hai, aur iske peeche ka reasoning interview mein poochha jaata hai:

- **Memory request = limit**: memory compressible nahi hai. Request < limit ka matlab node pe overcommit, aur jab sab pods ek saath badhein toh node-level OOM/eviction. JVM ka heap waise bhi `MaxRAMPercentage` se limit ke hisaab se fixed hai.
- **CPU limit nahi (ya generous)**: CPU limit throttling laati hai (GC threads quota jaldi kha jaate hain, latency spikes; [misc-06](#/topic/misc-06)). Request se fairness aur scheduling mil jaati hai; idle CPU ho toh pod burst kar sakta hai. Startup pe JIT + Spring context ke liye ye burst kaafi madad karta hai.
- **Par JVM ko CPU count batao**: CPU limit nahi hai toh JVM node ke saare cores dekhegi (64-core node pe 63-thread common pool, bahut GC threads). Isliye ConfigMap mein `-XX:ActiveProcessorCount=2`. Kuch teams iske ulat Guaranteed (CPU limit = request) chunti hain, predictability ke liye: dono valid hain, trade-off bolna zaroori hai.
- **Limits without requests**: request na likho toh Kubernetes request = limit set kar deta hai. Aur namespace mein `LimitRange` ho toh defaults wahan se aate hain.

Memory limit cross = **OOMKilled**, CPU limit cross = **slow**. Pod ka `Last State: Terminated, Reason: OOMKilled, Exit Code: 137` dikhe toh [java-15](#/topic/java-15) aur misc-06 ka hisaab: heap + non-heap > limit.

## Scaling

### HPA: Horizontal Pod Autoscaler

HPA (`autoscaling/v2`) har ~15 s metrics dekh ke Deployment ka `replicas` set karta hai. Core formula:

```text
desiredReplicas = ceil( currentReplicas * currentMetricValue / targetMetricValue )
```

CPU utilization ka matlab **requests ka percentage** hai, limit ka nahi: request 1 CPU aur pod 0.6 CPU use kare toh 60%. Isliye HPA ke liye CPU **request likhna zaroori** hai (warna HPA utilization calculate hi nahi kar sakta). Teen refinements: ratio 1.0 ke **10% tolerance** ke andar ho toh kuch nahi (flapping rokne ke liye; 1.37 se per-HPA configurable), result `minReplicas`/`maxReplicas` mein clamp, aur **scale-down stabilization window** (default 300 s): pichhle 5 minute ki sabse badi recommendation li jaati hai, toh scale down dheere hota hai jabki scale up turant (scale-up window default 0). Toy:

```java run
import java.util.*;

public class Main {
    static final int MIN = 3, MAX = 12;
    static final double TARGET = 60.0;                   // target average CPU utilization, % of requests
    static final double TOLERANCE = 0.10;                // default: ignore ratios within 10% of 1.0
    static final long WINDOW = 300;                      // scaleDown.stabilizationWindowSeconds (default 300)

    record Recommendation(long at, int replicas) {}

    public static void main(String[] args) {
        int replicas = 3;
        Deque<Recommendation> history = new ArrayDeque<>();
        long[] times = {0, 60, 120, 180, 240, 300, 360, 420, 480, 540};
        double[] cpu = {90, 63, 95, 130, 30, 25, 28, 20, 20, 20};  // observed average utilization

        System.out.println("  t  replicas  cpu%  ratio  raw  after-tolerance  clamped  stabilized");
        for (int i = 0; i < times.length; i++) {
            long now = times[i];
            double ratio = cpu[i] / TARGET;
            int raw = (int) Math.ceil(replicas * ratio);             // desired = ceil(current * metric / target)
            int afterTolerance = Math.abs(ratio - 1.0) <= TOLERANCE ? replicas : raw;
            int clamped = Math.max(MIN, Math.min(MAX, afterTolerance));

            // scale-down stabilization: use the highest recommendation seen in the last WINDOW seconds
            history.addLast(new Recommendation(now, clamped));
            while (history.peekFirst().at() <= now - WINDOW) history.removeFirst();
            int stabilized = clamped;
            if (clamped < replicas) {
                for (Recommendation r : history) stabilized = Math.max(stabilized, r.replicas());
                stabilized = Math.min(stabilized, replicas);         // the window only slows scale-down
            }
            System.out.printf("%3d  %8d  %4.0f  %5.2f  %3d  %15d  %7d  %10d%n",
                    now, replicas, cpu[i], ratio, raw, afterTolerance, clamped, stabilized);
            replicas = stabilized;
        }
    }
}
```

```output
  t  replicas  cpu%  ratio  raw  after-tolerance  clamped  stabilized
  0         3    90   1.50    5                5        5           5
 60         5    63   1.05    6                5        5           5
120         5    95   1.58    8                8        8           8
180         8   130   2.17   18               18       12          12
240        12    30   0.50    6                6        6          12
300        12    25   0.42    5                5        5          12
360        12    28   0.47    6                6        6          12
420        12    20   0.33    4                4        4          12
480        12    20   0.33    4                4        4           6
540         6    20   0.33    2                2        3           6
```

Row by row hisaab: t=0 pe 3 × 90/60 = 4.5 → **5**. t=60 pe ratio 1.05 tolerance ke andar, toh raw 6 hote hue bhi 5 hi raha. t=120 pe 5 × 95/60 = 7.92 → 8. t=180 pe 8 × 130/60 = 17.3 → 18, par max 12. t=240 pe load gira (recommendation 6), par window mein t=180 ka 12 hai, toh 12 hi raha; t=420 tak yahi. t=480 pe t=180 wali recommendation window (`at > 180`) se bahar gayi, aur bachi recommendations (6, 5, 6, 4, 4) ka max **6**. t=540 pe raw 2 → min 3, par window ka max ab bhi 6. Toy mein scale policies default maani hain (scale down pe 100% per 15 s tak allowed); `behavior.scaleDown.policies` se "har minute max 2 pods" jaisi rate limit bhi laga sakte ho.

Kuch aur baatein jo poochhi jaati hain:

- **Metrics kahan se**: CPU/memory ke liye metrics-server (Metrics API `metrics.k8s.io`, 1.37 mein v1 GA). Custom/external metrics (Kafka consumer lag, RPS, queue depth) ke liye Prometheus Adapter ya **KEDA** (jo Kafka lag pe scale karta hai aur 0 tak bhi le ja sakta hai).
- **JVM aur CPU-based HPA**: startup pe JIT + Spring init CPU spike deta hai; naye pods ka high CPU HPA ko aur scale karne pe uksa sakta hai. HPA not-yet-ready pods ke CPU ko kuch der ignore karta hai, phir bhi warm-up aur startup probe sahi rakho. I/O-bound services pe CPU accha signal nahi: RPS ya latency pe scale karo.
- **Memory pe HPA JVM ke liye bekaar** hai: JVM heap GC ke baad bhi OS ko memory aksar wapas nahi deti, toh memory utilization ghatti nahi aur HPA scale down nahi karta.

### VPA, cluster autoscaling, in-place resize

- **VPA (Vertical Pod Autoscaler)**: pods ke requests/limits khud adjust karta hai (history dekh ke). Same metric (CPU/memory) pe HPA ke saath mat chalao: dono ladenge. Aksar "recommendation mode" mein requests tune karne ke liye use hota hai.
- **Cluster Autoscaler / Karpenter**: HPA pods badhata hai; agar unke requests kisi node pe fit nahi hote toh pods `Pending` rehte hain. Cluster Autoscaler node groups (ASGs) mein nodes jodta/hatata hai; **Karpenter** (AWS se shuru hua, ab Kubernetes SIG project) pending pods ki zaroorat dekh ke seedha sahi size/type ka instance launch karta hai aur consolidation se underused nodes khaali karta hai. Chain yaad rakho: **load ↑ → HPA → pods Pending → node autoscaler → naya node → pods Running**. Naya node aane mein minutes lagte hain, isliye thoda headroom rakho.
- **In-place pod resize** (1.35 mein GA): running pod ke CPU/memory requests/limits **bina restart** badle ja sakte hain (`resize` subresource). JVM ke liye CPU badalna kaam ka hai; memory badhane se heap apne aap nahi badhta (heap startup pe fix hua tha), toh `resizePolicy` mein memory ke liye `RestartContainer` rakhna sensible hai.

## Scheduling

Scheduler har pod ke liye pehle **filter** karta hai (kaunse nodes pe fit hota hai), phir **score** (unme best kaunsa), phir bind. Filter ke main sawaal:

- **Resources**: node ka allocatable − us node ke pods ke **requests** ≥ is pod ke requests? Actual usage nahi, requests dekhe jaate hain. Isliye node 20% CPU pe chal raha ho tab bhi pod `Pending` (Insufficient cpu) ho sakta hai, agar requests bhare hain.
- **nodeSelector / node affinity**: "sirf `arm64` nodes", "sirf `gpu=true`". `required...` (hard) ya `preferred...` (soft).
- **Taints aur tolerations**: node pe taint = "yahan koi nahi aayega, jab tak tolerate na kare". Dedicated nodes (Kafka, GPU) aur control plane nodes aise bachte hain. Toleration sirf **ijazat** hai, pod ko wahan **bhejti** nahi; wahan bhejna ho toh affinity bhi chahiye.
- **Pod affinity / anti-affinity**: "orders ke do pods ek node pe nahi" (anti-affinity), "cache ke paas schedule karo" (affinity).
- **Topology spread constraints**: pods ko zones/nodes mein barabar baanto (`maxSkew`). Upar ke manifest mein zones ke across spread hai, taaki ek AZ girne pe saare pods na jaayein.

```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: orders-arm
  namespace: shop
spec:
  replicas: 3
  selector:
    matchLabels:
      app.kubernetes.io/name: orders-arm
  template:
    metadata:
      labels:
        app.kubernetes.io/name: orders-arm
    spec:
      nodeSelector:
        kubernetes.io/arch: arm64
      tolerations:
        - key: dedicated
          operator: Equal
          value: backend
          effect: NoSchedule
      affinity:
        podAntiAffinity:
          preferredDuringSchedulingIgnoredDuringExecution:
            - weight: 100
              podAffinityTerm:
                topologyKey: kubernetes.io/hostname
                labelSelector:
                  matchLabels:
                    app.kubernetes.io/name: orders-arm
      containers:
        - name: app
          image: registry.example.com/shop/orders-service:1.4.2
          resources:
            requests:
              cpu: 500m
              memory: 1Gi
            limits:
              memory: 1Gi
```

**PodDisruptionBudget (PDB)**: **voluntary** disruptions (node drain upgrade ke liye, Karpenter consolidation, cluster autoscaler scale-down) ke dauraan "kam se kam 2 pods available rehne chahiye" (`minAvailable`) ya "ek baar mein max 1 hate" (`maxUnavailable`). `kubectl drain` eviction API use karta hai jo PDB respect karti hai. PDB **involuntary** disruptions (node crash, OOMKill) nahi rokta, aur Deployment ke rolling update pe bhi nahi lagta (wahan `maxUnavailable` hai). Trap: `minAvailable` = replicas rakha (3 pods, minAvailable 3) toh drain kabhi poora nahi hoga, node upgrade atak jaayega.

**Priority aur preemption**: `PriorityClass` wale important pods ke liye scheduler kam-priority pods ko evict karke jagah bana sakta hai. `Pending` event mein "preemption: ..." wali line isi ki hai.

## Networking

Kubernetes networking model ke teen rules: **har pod ka apna IP**, har pod bina NAT ke har doosre pod se baat kar sakta hai (kisi bhi node pe), aur node ke agents us node ke saare pods tak pahunch sakte hain. Is model ko implement karna **CNI plugin** ka kaam hai (AWS VPC CNI pods ko seedha VPC IPs deta hai; Calico, Cilium overlay ya routing use karte hain). Pod ke andar containers ek hi network namespace share karte hain, toh sidecar `localhost:8080` pe app tak pahunchta hai.

**Service ka traffic kaise pahunchta hai:**

1. Service ka ClusterIP ek **virtual IP** hai: kisi interface pe nahi hai, koi process us pe sun nahi raha.
2. EndpointSlice controller selector se match hone wale **Ready** pods ke IP:port **EndpointSlices** (`discovery.k8s.io/v1`) mein likhta hai. (Purana `Endpoints` API 1.33 se deprecated hai.)
3. Har node pe **kube-proxy** Services + EndpointSlices watch karke kernel rules banata hai (iptables default; nftables mode GA; IPVS deprecated). Pod ka packet ClusterIP pe jaata hai, kernel use ek random backend pod IP pe DNAT kar deta hai. Cilium jaise eBPF CNIs yahi kaam eBPF programs se karte hain.
4. **Cluster DNS** (CoreDNS): `orders` (same namespace), `orders.shop`, ya full `orders.shop.svc.cluster.local` → ClusterIP. Headless Service pe DNS seedha pod IPs deta hai.

```text
$ kubectl get endpointslices -n shop -l kubernetes.io/service-name=orders
NAME           ADDRESSTYPE   PORTS   ENDPOINTS                             AGE
orders-8xk2d   IPv4          8080    10.244.2.17,10.244.0.31,10.244.1.52   2d

$ kubectl exec -n shop orders-6f9c7d8b4-c8w3n -- getent hosts orders.shop.svc.cluster.local
10.96.142.7     orders.shop.svc.cluster.local
```

Do practical baatein: kube-proxy ka load balancing **per connection** hai, per request nahi. HTTP/1.1 keep-alive ya **gRPC (HTTP/2, ek lambi connection)** ke saath ek client ki saari requests ek hi pod pe jaati hain, aur naye pods ko traffic nahi milta. gRPC ke liye headless Service + client-side load balancing, ya service mesh/L7 proxy. Aur Pod ke `resolv.conf` mein `ndots:5` hota hai: `api.example.com` jaisa external naam pehle `api.example.com.shop.svc.cluster.local` jaise search domains pe try hota hai, extra DNS queries. Hot paths mein FQDN ke end mein `.` lagao ya `ndots` kam karo.

**NetworkPolicy**: by default **sab pods sab se baat kar sakte hain**. Jaise hi koi NetworkPolicy kisi pod ko select karti hai, us pod ke liye (us direction mein) sirf allowed traffic chalega. Enforcement CNI karta hai: jo CNI NetworkPolicy support nahi karta, us pe ye YAML chupchaap kuch nahi karti.

```yaml
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: default-deny-ingress
  namespace: shop
spec:
  podSelector: {}
  policyTypes: ["Ingress"]
---
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: orders-allow
  namespace: shop
spec:
  podSelector:
    matchLabels:
      app.kubernetes.io/name: orders
  policyTypes: ["Ingress"]
  ingress:
    - from:
        - namespaceSelector:
            matchLabels:
              kubernetes.io/metadata.name: infra
        - podSelector:
            matchLabels:
              app.kubernetes.io/name: checkout
      ports:
        - protocol: TCP
          port: 8080
```

Pehli policy namespace ke saare pods ka ingress band karti hai; doosri `orders` pe 8080 sirf `infra` namespace (gateway) aur `checkout` pods se kholti hai. Egress policy lagao toh DNS (UDP/TCP 53 to kube-system) allow karna mat bhoolna, warna har naam resolve fail.

## Init containers, native sidecars, RBAC

**Init containers** app containers se pehle, ek-ek karke, completion tak chalte hain: DB migration, config render, kisi dependency ka intezaar. Ek fail hua toh pod aage nahi badhta.

**Native sidecars** (1.33 mein GA): init container ke saath `restartPolicy: Always`. Ye app se **pehle start** hota hai (aur startup probe ho toh uske pass hone tak app ruki rehti hai), app ke saath **chalta rehta** hai, aur app containers ke **baad** band hota hai. Purane "sidecar = ek aur normal container" pattern ki do problems isse gayi: startup order ka koi control nahi tha (app ka pehla request proxy ke ready hone se pehle), aur Jobs kabhi complete nahi hote the kyunki sidecar chalta rehta tha.

```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: orders-with-sidecar
  namespace: shop
spec:
  replicas: 2
  selector:
    matchLabels:
      app.kubernetes.io/name: orders-with-sidecar
  template:
    metadata:
      labels:
        app.kubernetes.io/name: orders-with-sidecar
    spec:
      serviceAccountName: orders
      initContainers:
        - name: migrate
          image: registry.example.com/shop/orders-migrations:1.4.2
          args: ["migrate"]
        - name: log-shipper
          image: fluent/fluent-bit:5.2.1
          restartPolicy: Always
          volumeMounts:
            - name: logs
              mountPath: /var/log/app
      containers:
        - name: app
          image: registry.example.com/shop/orders-service:1.4.2
          volumeMounts:
            - name: logs
              mountPath: /var/log/app
      volumes:
        - name: logs
          emptyDir: {}
```

**RBAC aur ServiceAccounts**: har pod ek ServiceAccount ki identity se chalta hai (default: namespace ka `default`). Kubelet us SA ka short-lived token pod mein mount karta hai, jisse pod API server se baat kar sakta hai. Permissions **Role** (namespace ke andar) / **ClusterRole** (poore cluster) mein, aur **RoleBinding**/**ClusterRoleBinding** unhe kisi user/group/SA se jodte hain. RBAC sirf allow karta hai, deny rules nahi hote. Example: Spring Cloud Kubernetes ya leader election ke liye ConfigMaps padhne aur Leases likhne ki permission:

```yaml
apiVersion: v1
kind: ServiceAccount
metadata:
  name: orders
  namespace: shop
automountServiceAccountToken: true
---
apiVersion: rbac.authorization.k8s.io/v1
kind: Role
metadata:
  name: orders-config-reader
  namespace: shop
rules:
  - apiGroups: [""]
    resources: ["configmaps"]
    verbs: ["get", "list", "watch"]
  - apiGroups: ["coordination.k8s.io"]
    resources: ["leases"]
    verbs: ["get", "create", "update"]
---
apiVersion: rbac.authorization.k8s.io/v1
kind: RoleBinding
metadata:
  name: orders-config-reader
  namespace: shop
subjects:
  - kind: ServiceAccount
    name: orders
    namespace: shop
roleRef:
  apiGroup: rbac.authorization.k8s.io
  kind: Role
  name: orders-config-reader
```

Jis app ko API server se kuch nahi chahiye (zyaadatar apps), uske liye `automountServiceAccountToken: false`. Cloud permissions (S3, SQS) ke liye pod mein access keys nahi: ServiceAccount ko cloud IAM role se jodo (EKS pe IRSA ya EKS Pod Identity; [misc-04](#/topic/misc-04)). `kubectl auth can-i list secrets --as=system:serviceaccount:shop:orders -n shop` se check karo.

## `kubectl` aur debugging

### Commands jo aane chahiye

```bash
kubectl config get-contexts                     # which cluster am I pointing at?
kubectl get pods -n shop -o wide                # status, restarts, IP, node
kubectl get deploy,rs,svc,hpa,pdb -n shop
kubectl describe pod <pod> -n shop              # events at the bottom: the first place to look
kubectl logs <pod> -n shop -c app --tail=200 -f
kubectl logs <pod> -n shop --previous           # logs of the crashed (previous) container
kubectl exec -it <pod> -n shop -- sh
kubectl debug -it <pod> -n shop --image=busybox:1.38 --target=app   # ephemeral debug container
kubectl port-forward svc/orders 8080:80 -n shop
kubectl top pods -n shop                        # needs metrics-server
kubectl get events -n shop --sort-by=.lastTimestamp
kubectl rollout status deployment/orders -n shop
kubectl apply --dry-run=server -f k8s/          # validate against the real API server
kubectl diff -f k8s/                            # what would change
```

`kubectl debug --target` tab kaam aata hai jab image distroless hai (shell nahi): ek ephemeral container usi pod mein, app ke process namespace ke saath, jodta hai.

### Debugging flows

Pehli command hamesha same: `kubectl get pods`, phir `kubectl describe pod`. STATUS column batata hai kis raste pe jaana hai.

```text
$ kubectl get pods -n shop
NAME                      READY   STATUS             RESTARTS      AGE
orders-6f9c7d8b4-c8w3n    1/1     Running            0             2d
orders-6f9c7d8b4-r2t6v    1/1     Running            0             2d
orders-7b5d6c9f8-k4m2q    0/1     CrashLoopBackOff   5 (82s ago)   6m
orders-7b5d6c9f8-p9w2x    0/1     ImagePullBackOff   0             6m
orders-7b5d6c9f8-t3v8n    0/1     Pending            0             6m
```

**`CrashLoopBackOff`**: container start hota hai aur mar jaata hai, kubelet backoff ke saath restart kar raha hai. Reason pichhle container ke logs mein hai, current mein nahi:

```text
$ kubectl describe pod orders-7b5d6c9f8-k4m2q -n shop
...
    State:          Waiting
      Reason:       CrashLoopBackOff
    Last State:     Terminated
      Reason:       Error
      Exit Code:    1
...
$ kubectl logs orders-7b5d6c9f8-k4m2q -n shop --previous
...
***************************
APPLICATION FAILED TO START
***************************

Description:

Failed to configure a DataSource: 'url' attribute is not specified and no embedded datasource could be configured.
```

Exit code se pehla hint: **1** = app ne khud exit kiya (config error, missing env/Secret key, migration fail), **137** = SIGKILL (OOMKilled, ya liveness ne maara), **143** = SIGTERM. Yahan ConfigMap mein `SPRING_DATASOURCE_URL` nahi pahuncha: `kubectl get cm orders-config -o yaml` aur `envFrom` ka naam check karo.

**`ImagePullBackOff` / `ErrImagePull`**: image nahi mil rahi. Events:

```text
Events:
  Type     Reason   Age                From     Message
  ----     ------   ----               ----     -------
  Warning  Failed   12s (x3 over 54s)  kubelet  Failed to pull image "registry.example.com/shop/orders-service:1.4.3": rpc error: code = NotFound desc = failed to pull and unpack image "registry.example.com/shop/orders-service:1.4.3": failed to resolve reference "registry.example.com/shop/orders-service:1.4.3": registry.example.com/shop/orders-service:1.4.3: not found
  Warning  Failed   12s (x3 over 54s)  kubelet  Error: ErrImagePull
  Normal   BackOff  1s (x4 over 53s)   kubelet  Back-off pulling image "registry.example.com/shop/orders-service:1.4.3"
  Warning  Failed   1s (x4 over 53s)   kubelet  Error: ImagePullBackOff
```

Reasons: tag galat ya push hi nahi hua (`not found`), private registry ka `imagePullSecrets`/node IAM missing (`unauthorized`), Docker Hub rate limit (`toomanyrequests`), ya node se registry tak network nahi. Arm64-only image amd64 node pe ho toh pull ho jaata hai par container `exec format error` se crash karta hai (misc-06 Trap 8): woh CrashLoopBackOff mein dikhega.

**`Pending`**: scheduler ko node nahi mila. Event exact reason deta hai:

```text
Events:
  Type     Reason            Age   From               Message
  ----     ------            ----  ----               -------
  Warning  FailedScheduling  18s   default-scheduler  0/3 nodes are available: 1 node(s) had untolerated taint {dedicated: kafka}, 2 Insufficient cpu. preemption: 0/3 nodes are available: 1 Preemption is not helpful for scheduling, 2 No preemption victims found for incoming pod.
```

"Insufficient cpu/memory" = **requests** fit nahi ho rahe (usage nahi). Options: requests kam/sahi karo, node autoscaler check karo (max size pe toh nahi?), ya nodes badhao. Doosre common reasons: nodeSelector/affinity match nahi, taint tolerate nahi, PVC kisi aur zone mein bound hai (`volume node affinity conflict`), ya ResourceQuota bhar gaya (tab pod banta hi nahi, ReplicaSet ke events mein error).

**`OOMKilled`**:

```text
$ kubectl describe pod orders-6f9c7d8b4-r2t6v -n shop
...
    State:          Running
      Started:      Sun, 13 Dec 2026 10:42:17 +0530
    Last State:     Terminated
      Reason:       OOMKilled
      Exit Code:    137
      Started:      Sun, 13 Dec 2026 09:58:03 +0530
      Finished:     Sun, 13 Dec 2026 10:42:15 +0530
    Ready:          True
    Restart Count:  1
    Limits:
      memory:  1Gi
    Requests:
      cpu:     1
      memory:  1Gi
```

Container ki memory (heap + non-heap) limit cross hui, kernel ne maara, kubelet ne restart kiya. Heap ka hissa (`MaxRAMPercentage`) aur non-heap (thread count, direct buffers) check karo; [java-15](#/topic/java-15) ka NMT. Agar `Reason: Error` + 137 hai aur events mein `Liveness probe failed` hai, toh OOM nahi, **liveness ne maara** tha.

**Readiness fail** (pod `Running` par `0/1` READY, Service ke peeche nahi):

```text
Events:
  Type     Reason     Age                From     Message
  ----     ------     ----               ----     -------
  Warning  Unhealthy  4s (x12 over 59s)  kubelet  Readiness probe failed: HTTP probe failed with statuscode: 503
```

`kubectl port-forward pod/<pod> 8080:8080` karke `curl localhost:8080/actuator/health/readiness` dekho kaunsa component DOWN hai (DB? readiness group mein jo daala hai). Saare pods ek saath unready hon toh Service ke peeche zero endpoints, aur upstream ko 503: readiness group mein kya daala hai, ye isi liye soch samajh ke ([spring-04](#/topic/spring-04)).

::: interview
"Pod CrashLoopBackOff mein hai. Kaise debug karoge?" Jawab: "Pehle `kubectl describe pod`: Last State ka exit code aur reason, aur neeche events. Exit 1 matlab app khud band hui, toh `kubectl logs --previous` se crashed container ke logs (current container ke logs aksar khaali hote hain). Typical: missing env ya Secret key, DB unreachable, migration fail. Exit 137 + OOMKilled matlab memory limit, toh heap percentage aur non-heap dekho. Exit 137 + liveness failure events matlab probe ne maara: startup probe nahi hai ya liveness bahut aggressive hai. `exec format error` matlab image ka architecture galat. Image distroless ho toh `kubectl debug` se ephemeral container. Fix ke baad `kubectl rollout status`, aur zaroorat ho toh `rollout undo`."
:::

## Interview traps: kya hoga?

### Trap 1: liveness probe mein DB check

Liveness `/actuator/health` pe hai (jo DB health bhi include karta hai). DB 2 minute ke liye failover mein gaya. Kya hoga?

**Answer:** saare pods ka liveness fail, kubelet **saare pods restart** karta hai. Restart ke baad bhi DB nahi hai, toh startup/liveness phir fail: CrashLoopBackOff ka cascade, aur jab DB wapas aata hai tab bhi saare pods backoff mein soye hain. DB ki problem ko tumne apni poori service ka outage bana diya. Liveness sirf app ki internal state (deadlock, broken context); external dependencies readiness mein (soch samajh ke) ya bilkul nahi.

### Trap 2: readiness probe hi nahi

Deployment mein koi readiness probe nahi, Spring app ko warm-up mein 40 s lagte hain. Rolling update pe kya hoga?

**Answer:** readiness probe na ho toh container start hote hi pod **Ready** maana jaata hai. Service turant traffic bhejti hai jabki Tomcat abhi port pe sun bhi nahi raha (connection refused) ya caches thande hain (timeouts), aur rolling update "naya pod ready hai" maan ke purane pods hata deta hai. Readiness probe (+ startup probe) do, aur `maxUnavailable: 0`.

### Trap 3: `latest` + `IfNotPresent`

Image `orders-service:latest`, `imagePullPolicy: IfNotPresent`. Naya `latest` push karke `kubectl rollout restart` kiya. Kya hoga?

**Answer:** jin nodes pe `latest` pehle se cached hai, wahan purani image hi chalegi; naye nodes pe nayi. Ek hi Deployment ke pods alag code chala rahe hain, aur rollback ke liye koi version naam nahi. (Explicit `imagePullPolicy` na likho toh `:latest` tag pe default `Always` hota hai aur baaki tags pe `IfNotPresent`, isliye ye combination aksar explicitly likha hua milta hai.) Immutable tags ya digests use karo; tab `IfNotPresent` safe aur fast hai.

### Trap 4: limits hain, requests nahi

Container mein sirf `limits: {cpu: "2", memory: 2Gi}` likha. Scheduling pe kya asar?

**Answer:** Kubernetes requests = limits set kar deta hai, toh har pod scheduler ki nazar mein 2 CPU + 2 GiB reserve karta hai (aur pod Guaranteed QoS ban jaata hai). Agar app asal mein 300m CPU use karti hai toh nodes "full" dikhenge jabki khaali hain: pods `Pending`, aur node autoscaler bekaar nodes jodega. Requests ko asli usage (p95 ke aas paas) pe set karo, limits alag soch ke.

### Trap 5: selector aur label mein typo

Service ka selector `app: order` hai, pods ka label `app: orders`. `kubectl apply` successful. Kya hoga?

**Answer:** koi error nahi, kyunki Service ka selector kuch bhi ho sakta hai. Service ke **zero endpoints** honge, aur callers ko connection refused/timeouts. Check: `kubectl get endpointslices -l kubernetes.io/service-name=<svc>` khaali, ya `kubectl describe svc` mein `Endpoints: <none>`. (Deployment ke selector/template mismatch ko API reject karta hai; Service ke ko nahi.)

### Trap 6: "Secret mein daal diya, ab safe hai"

**Answer:** Secret ka `data` base64 hai, encryption nahi: `base64 -d` se padh lo. Namespace mein jo Secret `get` kar sakta hai ya pod bana sakta hai, woh padh sakta hai. etcd encryption at rest (KMS), tight RBAC, Git mein plain Secrets nahi, aur external secret store chahiye. Env vars ke through diya toh `kubectl describe` aur crash dumps mein bhi leak ho sakta hai.

### Trap 7: Postgres ek Deployment mein

Postgres ko `replicas: 1` Deployment + ek PVC ke saath chalaya. Kya galat ho sakta hai?

**Answer:** Deployment pods ko interchangeable maanta hai. Rolling update (default `maxSurge` 25% → 1) pe naya pod purane ke saath hi ban jaata hai, aur `ReadWriteOnce` disk dono ko chahiye: naya pod atak jaata hai, ya RWX storage pe **do Postgres ek hi data directory pe** (corruption). Pod ka naam/identity stable nahi, aur replicas badhane pe sab ek hi PVC share karenge. Stateful ke liye StatefulSet (stable identity, per-pod PVC, ordered updates), aur aksar ek operator, ya seedha managed DB (RDS/Aurora, [misc-03](#/topic/misc-03)).

### Trap 8: HPA aur `replicas` ki ladaai

Deployment YAML mein `replicas: 3` hai aur HPA ne load pe 10 kar diye. CI ne agle commit pe wahi YAML `kubectl apply` kiya. Kya hoga?

**Answer:** apply `replicas` ko wapas **3** kar deta hai: 7 pods turant band, aur peak load pe baaki 3 pe saara traffic. Phir HPA dobara 10 karega: flapping. HPA-managed Deployments ke manifest se `replicas` hata do (pehli baar create pe default 1 aata hai, HPA `minReplicas` tak le jaata hai), ya GitOps tool mein us field ko ignore karo.

## Quick recap

- Kubernetes = desired state + controllers ke **reconcile loops** (level-triggered). Container crash → kubelet restart (same pod); pod delete/evict → ReplicaSet naya pod; node dead → ~300 s toleration ke baad eviction.
- Control plane: apiserver (sab ka gateway, etcd ka akela user), etcd (Raft, quorum), scheduler (filter + score + bind), controller-manager, cloud-controller-manager. Node: kubelet + containerd (CRI) + kube-proxy (iptables/nftables, IPVS deprecated) ya eBPF CNI. Sab kuch watch pe.
- Deployment → ReplicaSet → Pods. Rolling update: `total ≤ replicas + maxSurge`, `available ≥ replicas − maxUnavailable`; percent pe surge round up, unavailable round down; dono 0 nahi. `rollout undo` purane RS se.
- Service: ClusterIP/NodePort/LoadBalancer/headless; selector → EndpointSlices (sirf Ready pods) → kube-proxy. DNS `svc.ns.svc.cluster.local`. Per-connection load balancing (gRPC trap).
- Ingress API zinda hai, **ingress-nginx March 2026 mein retire**; naya standard **Gateway API** (Gateway + HTTPRoute, v1).
- ConfigMap/Secret: Secret base64 hai, encrypted nahi; env vars update nahi hote, volume files hote hain.
- StatefulSet (stable naam, per-pod PVC, headless service), DaemonSet (har node), Job/CronJob (idempotent), PVC + StorageClass (dynamic provisioning, `WaitForFirstConsumer`).
- Spring Boot: startup probe (slow start), liveness (sirf internal), readiness (traffic). Shutdown race: `preStop` sleep + graceful shutdown (Boot 3.4+ default) + `terminationGracePeriodSeconds` ≥ dono ka sum.
- Requests = scheduling + fairness, limits = enforcement. Memory limit → OOMKilled, CPU limit → throttle. QoS: Guaranteed / Burstable / BestEffort. JVM: memory request = limit, CPU limit soch ke, `ActiveProcessorCount`.
- HPA: `ceil(current × metric / target)`, 10% tolerance, min/max clamp, scale-down window 300 s; CPU % requests ka hota hai. Karpenter/Cluster Autoscaler nodes ke liye. In-place resize 1.35 GA.
- Scheduling: requests pe filter, nodeSelector/affinity, taints/tolerations, topology spread, PDB (voluntary disruptions only).
- NetworkPolicy: default allow-all, policy select kare tab restrict; CNI support chahiye. Native sidecars (1.33 GA) = init container + `restartPolicy: Always`. RBAC allow-only; SA token; cloud IAM via IRSA/Pod Identity.
- Debug: `get` → `describe` (events) → `logs --previous`. Exit 1 = app, 137 = OOM/liveness kill, ImagePullBackOff = tag/auth/rate limit, Pending = requests/taints/affinity.

::: card
@q Kubernetes mein reconciliation loop kya hai?
@a Har controller ek loop chalata hai: API server se desired state (spec) padho, actual state observe karo, farak ho toh use kam karne ka ek step lo. Ye level-triggered hai: event miss ho ya controller restart ho, agla loop phir bhi farak dekh ke theek kar deta hai. Deployment, ReplicaSet, Node, EndpointSlice, HPA, aur operators sab isi pattern pe hain.
:::

::: card
@q Control plane ke components aur unke kaam?
@a kube-apiserver: akela entry point, authn/RBAC/admission/validation, etcd mein state likhta hai. etcd: Raft-based consistent KV store, cluster ka saara state, quorum chahiye. kube-scheduler: unscheduled pods ke liye node filter + score karke bind. kube-controller-manager: built-in controllers (Deployment, ReplicaSet, Node, Job...). cloud-controller-manager: cloud LB, node lifecycle. Node pe kubelet (pods chalata, probes), containerd (CRI), kube-proxy (Service rules).
:::

::: card
@q Container crash, pod delete aur node failure mein recovery kaun karta hai?
@a Container crash: kubelet usi pod mein container restart karta hai (restartCount badhta hai, baar baar ho toh CrashLoopBackOff), ReplicaSet ko pata bhi nahi. Pod delete/evict: ReplicaSet controller naya pod banata hai. Node down: node controller NotReady + taints lagata hai, pods ki default 300 s toleration ke baad eviction, phir ReplicaSet doosre nodes pe naye pods.
:::

::: card
@q `maxSurge` aur `maxUnavailable` kya hain, aur percentages kaise round hote hain?
@a maxSurge = desired se kitne extra pods ban sakte hain, maxUnavailable = desired se kitne kam available reh sakte hain. Default 25%/25%. Percentage pe surge round up, unavailable round down: 10 replicas pe 3 aur 2. Dono 0 nahi ho sakte; percent rounding se dono 0 ho jaayein toh controller unavailable = 1 le leta hai. Zero-downtime ke liye maxSurge 1, maxUnavailable 0.
:::

::: card
@q Liveness, readiness aur startup probe mein farak?
@a Liveness fail = container restart, sirf internal stuck state ke liye (external dependency kabhi nahi). Readiness fail = pod EndpointSlices se hat-ta hai, restart nahi; startup, overload ya shutdown pe traffic rokne ke liye. Startup probe pass hone tak baaki do chalte nahi; slow JVM startup ke liye budget = failureThreshold × periodSeconds, bina liveness ko dheela kiye.
:::

::: card
@q Deploy ke dauraan 502 kyun aate hain aur preStop kaise madad karta hai?
@a Pod terminate hone pe kubelet SIGTERM aur endpoint removal parallel chalte hain. Endpoint removal ko har node ke kube-proxy aur bahar ke LB tak pahunchne mein seconds lagte hain, tab tak traffic band hote pod pe aata hai. preStop sleep (5-10 s) SIGTERM ko late karta hai; Spring graceful shutdown in-flight requests poore karta hai; terminationGracePeriodSeconds dono ke sum se bada rakho, warna SIGKILL.
:::

::: card
@q Requests aur limits mein kya farak hai?
@a Requests scheduler use karta hai (node pe jagah reserve) aur contention pe CPU share decide karte hain. Limits kernel enforce karta hai: CPU limit cross = throttling (process zinda, slow), memory limit cross = OOMKilled (137). Request na likho aur limit likho toh request = limit. HPA ka CPU % requests ka hota hai.
:::

::: card
@q QoS classes kaunsi hain aur kaise banti hain?
@a Guaranteed: har container mein CPU aur memory dono ke requests = limits; sabse aakhir mein evict. Burstable: kuch requests/limits hain par Guaranteed nahi. BestEffort: kuch nahi; node memory pressure pe sabse pehle evict. Ye class khud requests/limits se nikalti hai, alag se set nahi hoti.
:::

::: card
@q JVM app ke liye resources kaise set karoge?
@a Memory request = limit (memory compressible nahi, overcommit se OOM), heap `MaxRAMPercentage` ~75. CPU: request asli usage pe; limit lagaoge toh throttling aur latency spikes, na lagao toh JVM node ke saare cores dekhegi, isliye `-XX:ActiveProcessorCount`. Guaranteed (CPU limit = request) predictable hai, Burstable startup pe burst deta hai; trade-off bolo. Startup probe aur memory pe HPA mat lagao.
:::

::: card
@q HPA replicas kaise calculate karta hai?
@a desired = ceil(current × currentMetric / target), jaise 3 pods 90% CPU pe target 60% → ceil(4.5) = 5. Ratio 1.0 ke 10% ke andar ho toh change nahi (tolerance). Result min/max mein clamp. Scale down pe stabilization window (default 300 s) pichhli recommendations ka max leta hai, toh scale up turant aur scale down dheere. CPU utilization requests ke relative hai.
:::

::: card
@q HPA, VPA, Cluster Autoscaler aur Karpenter mein kya farak hai?
@a HPA pods ki ginti badhata-ghatata hai metrics pe. VPA pods ke requests/limits adjust karta hai; same metric pe HPA ke saath mat chalao. Cluster Autoscaler node groups mein nodes jodta/hatata hai jab pods Pending hon ya nodes underused. Karpenter pending pods ke hisaab se seedha sahi instance type launch karta hai aur consolidation karta hai. Chain: load → HPA → Pending → node autoscaler → naya node.
:::

::: card
@q Service ka traffic pod tak kaise pahunchta hai?
@a ClusterIP ek virtual IP hai. EndpointSlice controller selector match karne wale Ready pods ke IP:port EndpointSlices mein likhta hai. Har node ka kube-proxy (iptables default, nftables GA, IPVS deprecated) ya eBPF CNI kernel rules banata hai jo ClusterIP ka traffic kisi backend pod IP pe DNAT karte hain. CoreDNS `svc.namespace.svc.cluster.local` ko ClusterIP deta hai. Balancing per connection hai.
:::

::: card
@q Headless Service kya hai aur kab chahiye?
@a `clusterIP: None`: koi virtual IP nahi, DNS seedha har Ready pod ka IP deta hai. StatefulSet ke saath har pod ka stable naam milta hai (`kafka-0.kafka-headless.ns.svc.cluster.local`), jo Kafka/DB clients ko chahiye. gRPC jaise long-lived connections ke liye client-side load balancing bhi isi se hota hai.
:::

::: card
@q Ingress aur Gateway API mein kya farak hai, aur ingress-nginx ka kya hua?
@a Ingress ek resource mein host/path routing deta hai, baaki features controller-specific annotations se. Gateway API role-oriented hai: platform team GatewayClass/Gateway (listeners, TLS), app team HTTPRoute; weights, header matching, gRPC/TCP routes spec mein. Ingress NGINX project March 2026 mein retire hua (koi security fixes nahi); Ingress API deprecated nahi, par recommended direction Gateway API hai.
:::

::: card
@q StatefulSet Deployment se kaise alag hai?
@a Stable identity (pod-0, pod-1 naam restart ke baad bhi), har pod ka apna PVC (volumeClaimTemplates; reschedule pe wahi disk), ordered create/update/delete, aur headless Service se per-pod DNS. Deployment pods ko interchangeable maanta hai aur rolling update pe purane-naye saath chalte hain, jo databases ke liye khatarnak hai.
:::

::: card
@q Kubernetes Secret kitna secure hai?
@a By default sirf base64 encoded, encrypted nahi; RBAC se `get secrets` ya namespace mein pod create karne wala padh sakta hai. Secure karne ke liye etcd encryption at rest (KMS), least-privilege RBAC, Git mein plain Secrets nahi (Sealed Secrets/SOPS), aur External Secrets Operator ya CSI driver se Vault/Secrets Manager. Env vars se zyada file mounts behtar.
:::

::: card
@q PodDisruptionBudget kya protect karta hai aur kya nahi?
@a Voluntary disruptions: node drain (upgrades), autoscaler scale-down, Karpenter consolidation, jo eviction API use karte hain. minAvailable ya maxUnavailable se kitne pods ek saath hat sakte hain. Involuntary (node crash, OOMKill) aur Deployment rolling update pe nahi lagta. minAvailable = replicas rakha toh drain kabhi poora nahi hoga.
:::

::: card
@q Native sidecar containers kya hain?
@a 1.33 mein GA: init container jiska `restartPolicy: Always` hai. App containers se pehle start hota hai (startup probe ho toh ready hone ka intezaar), saath chalta rehta hai, aur app ke baad band hota hai. Isse proxy/log-shipper sidecars ka startup order theek hua aur Jobs complete ho paate hain, jo purane normal-container sidecars mein atak jaate the.
:::

::: card
@q Pod Pending hai. Kya check karoge?
@a `kubectl describe pod` ka FailedScheduling event exact reason deta hai. Insufficient cpu/memory = requests fit nahi (usage nahi): requests sahi karo ya node autoscaler dekho. Untolerated taint, nodeSelector/affinity mismatch, topology spread, PVC ka zone conflict, ya ResourceQuota. Preemption line batati hai ki kam-priority pods hata ke jagah ban sakti hai ya nahi.
:::

::: quiz
@q Deployment mein 10 replicas aur default rolling update settings (25% / 25%) hain. Rollout ke dauraan maximum kitne pods ho sakte hain aur minimum kitne available rahenge?
@options
- Max 12, min available 8
- Max 13, min available 8
- Max 13, min available 7
- Max 12, min available 7
@answer 2
@explain maxSurge 25% of 10 = 2.5, jo upar round hoke 3; maxUnavailable 2.5 neeche round hoke 2. Toh total ≤ 13 aur available ≥ 8.
:::

::: quiz
@q Ek pod ka container 5 baar crash ho chuka hai aur STATUS `CrashLoopBackOff` dikha raha hai. Kya sahi hai?
@options
- ReplicaSet har crash pe naya pod doosre node pe bana raha hai
- Pod Pending hai kyunki node pe jagah nahi
- Kubelet usi pod mein container ko exponential backoff ke saath restart kar raha hai; crash ka reason `kubectl logs --previous` mein milega
- Image pull fail ho rahi hai
@answer 3
@explain Container crash pe pod object wahi rehta hai, kubelet in-place restart karta hai aur restarts ke beech backoff badhta jaata hai. ReplicaSet tab hi naya pod banata jab pod object delete/evict hota.
:::

::: quiz
@q Liveness probe `/actuator/health` pe hai jo DB health bhi include karta hai. DB 3 minute ke liye down hota hai. Sabse likely result?
@options
- Kuch nahi, kyunki liveness sirf process dekhta hai
- Saare pods restart hote hain aur CrashLoopBackOff mein ja sakte hain, DB outage poori service ka outage ban jaata hai
- Pods sirf Service endpoints se hat-te hain, restart nahi hote
- HPA naye pods bana deta hai
@answer 2
@explain Liveness fail = container restart. DB sab pods ke liye down hai, toh sab restart, aur DB ke bina restart ke baad bhi fail. Endpoints se hatana readiness ka kaam hai. Liveness mein external dependencies nahi.
:::

::: quiz
@q HPA target CPU 60% hai. 4 pods ka average CPU utilization 90% hai, `maxReplicas` 10. HPA kitne replicas set karega?
@options
- 5
- 7
- 10
- 6
@answer 4
@explain ceil(4 × 90 / 60) = ceil(6.0) = 6. Ratio 1.5 tolerance (10%) se bahar hai aur 6 max 10 ke andar hai.
:::

::: quiz
@q Container mein `resources.limits` = `{cpu: "2", memory: 2Gi}` hai aur `requests` likhe hi nahi. Kya hoga?
@options
- Requests 0 maane jaayenge aur pod BestEffort hoga
- Pod reject ho jaayega
- Requests limits ke barabar set ho jaayenge, pod Guaranteed QoS hoga, aur scheduler har pod ke liye 2 CPU + 2 GiB reserve karega
- Requests limits ke aadhe set honge
@answer 3
@explain Request na ho aur limit ho toh API server request = limit default kar deta hai. Asli usage kam ho toh nodes "bhare" dikhenge aur pods Pending, isliye requests asli usage pe likho.
:::

::: quiz
@q Pod terminate hone pe kubelet ke SIGTERM aur EndpointSlice se pod hatne ke baare mein kya sahi hai?
@options
- Pehle pod endpoints se hat-ta hai, poore cluster mein propagate hota hai, phir SIGTERM; isliye koi race nahi
- Dono parallel shuru hote hain; endpoint removal ko kube-proxy/LB tak pahunchne mein time lagta hai, isliye preStop sleep chahiye
- SIGTERM sirf tab jaata hai jab readiness probe fail ho jaaye
- Endpoint removal tab hota hai jab container exit kar chuka ho
@answer 2
@explain Deletion pe kubelet (preStop phir SIGTERM) aur endpoints controller ek saath kaam shuru karte hain. Rules har node tak der se pahunchte hain, toh band hote pod ko kuch requests mil sakti hain. preStop sleep SIGTERM ko utni der rok deta hai.
:::

::: quiz
@q Service ka selector `app: order` hai jabki Deployment ke pods ka label `app: orders` hai. `kubectl apply` ke baad kya hoga?
@options
- Service ke zero endpoints honge; apply successful hoga par callers ko connection errors milenge
- `kubectl apply` validation error dega
- Service saare namespace ke pods ko select karegi
- Deployment ke pods ka label automatically badal jaayega
@answer 1
@explain Service selector free-form hai, API use validate nahi karta. Matching Ready pods nahi hain, toh EndpointSlices khaali. `kubectl get endpointslices -l kubernetes.io/service-name=...` se turant pakda jaata hai.
:::

::: quiz
@q NetworkPolicy ke baare mein kaunsa statement sahi hai?
@options
- By default saara pod-to-pod traffic blocked hota hai
- NetworkPolicy kube-proxy enforce karta hai, isliye har cluster pe kaam karti hai
- NetworkPolicy mein deny rules likhe jaate hain
- By default sab allowed hai; jab koi policy kisi pod ko select karti hai tab us pod ke liye sirf allowed traffic chalta hai, aur enforcement CNI karta hai
@answer 4
@explain Policies allow-lists hain aur additive hain. Koi policy pod ko select na kare toh sab allowed. Enforcement CNI plugin ka kaam hai; jo CNI support nahi karta wahan policy ka koi asar nahi.
:::

::: quiz
@q `kubectl describe pod` mein `Last State: Terminated, Reason: OOMKilled, Exit Code: 137` dikha. Iska matlab?
@options
- Container ki total memory uski memory limit se zyada hui aur kernel ne use SIGKILL kiya
- JVM ne `OutOfMemoryError: Java heap space` phenka
- Liveness probe ne container ko restart kiya
- CPU limit cross hui
@answer 1
@explain OOMKilled cgroup memory limit cross hone pe kernel ka SIGKILL hai (128 + 9 = 137); heap ke saath non-heap memory bhi count hoti hai. Java ka OutOfMemoryError JVM ki apni limit pe aata hai. CPU limit cross hone pe sirf throttling hoti hai.
:::

::: quiz
@q Postgres ko `replicas: 1` wale Deployment mein ReadWriteOnce PVC ke saath chalaya hai. Sabse badi problem kya hai?
@options
- Deployment PVC mount kar hi nahi sakta
- Postgres ko ClusterIP Service nahi mil sakti
- Rolling update pe naya pod purane ke saath ban sakta hai aur same disk/data directory maangta hai, aur pod identity stable nahi; StatefulSet ya managed DB chahiye
- Deployment ek se zyada replica nahi chala sakta
@answer 3
@explain Deployment pods ko interchangeable maanta hai: default maxSurge se naya pod purane ke hote hue banta hai, RWO disk pe atakta hai ya shared storage pe do instances ek data dir pe likhte hain. StatefulSet stable identity, per-pod PVC aur ordered updates deta hai.
:::
