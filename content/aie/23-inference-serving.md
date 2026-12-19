# Inference and serving

API pe model chalana ek HTTP call hai. Open-weight model **khud serve** karna ek alag duniya hai: GPU ki memory, bandwidth aur FLOPs ka hisaab, ek scheduler jo har few milliseconds mein decide karta hai kaunsa request aage badhega, KV cache ka memory manager, quantised weights, aur ek cluster jo traffic ke saath badhe aur ghate. Interview mein ye sawaal aise aate hain: "vLLM itna tez kyun hai?", "70B model ko kam GPUs pe kaise chalaoge?", "batch badhaya toh users ko slow kyun laga?", "speculative decoding kab kaam karta hai, kab nahi?", "autoscaling kis metric pe?". Ye chapter in sawaalon ke peeche ke **mechanisms** sikhata hai.

Kya pehle se aa chuka hai, aur yahan dobara nahi aayega: prefill vs decode aur KV cache ka formula [aie-01](#/topic/aie-01) mein; self-host karna hai ya nahi (fayde, keemat, licence, break-even) [aie-03](#/topic/aie-03) mein; aur **saara estimation maths** (weights memory, KV per token, decode step time, prefill time, GPUs for a target load, cost per million tokens vs utilisation) [gsd-02](#/topic/gsd-02) mein. Yahan hum un formulas ke peeche ka "kyun" aur serving engine ke andar ki machinery dekhenge, aur jahan number chahiye wahan gsd-02 ka hi convention use karenge: illustrative **H100-class GPU, 80 GB, 3.35 TB/s, ~1,000 dense BF16 TFLOPS (~2,000 dense FP8), $6 per GPU-hour**. Asli specs aur products sirf dated note boxes mein. LoRA, QLoRA aur fine-tuning ka decision [aie-22](#/topic/aie-22) mein hai; yahan sirf ye ki fine-tuned adapters serve kaise hote hain. User ko latency kaisi dikhti hai (streaming UX, TTFT budget) [aie-20](#/topic/aie-20) mein.

Order: GPU basics aur roofline → ek request engine ke andar → KV cache aur PagedAttention → continuous batching → chunked prefill aur prefix caching → quantization → speculative decoding → parallelism aur disaggregation → engines aur orchestration → autoscaling aur cold start → multi-LoRA serving → self-host vs API ka ek worked example → interview traps. Saare demos plain JDK pe chalte hain: koi GPU, network ya model nahi, sirf deterministic simulations.

## GPU basics: teen numbers jo sab decide karte hain

### Capacity, bandwidth, FLOPS

Ek engineer ke liye GPU teen numbers hai:

| Number | Kya hai | Serving mein kya decide karta hai |
|---|---|---|
| **HBM capacity** (GB) | GPU ki apni memory | Weights fit honge ya nahi, aur bachi memory mein KV cache, yaani kitne sequences ek saath |
| **HBM bandwidth** (TB/s) | Memory se compute units tak data kitni tezi se aata hai | Decode speed: har token pe weights aur KV padhne padte hain |
| **FLOPS** (dense, precision ke hisaab se) | Ek second mein kitne floating-point operations | Prefill speed, aur bade batch pe decode |

Teeno alag-alag scale karte hain: kuch naye GPUs sirf memory aur bandwidth badhate hain aur FLOPS same rakhte hain (note box mein H100 vs H200), jabki agli generation (B200) teeno badhati hai. Isliye "kaunsa GPU behtar" ka jawab workload pe depend karta hai: decode-heavy chat ko bandwidth chahiye, lambe prompts ka prefill FLOPS maangta hai.

### Roofline: memory-bound ya compute-bound?

Har operation ke do kharche hain: kitne FLOPs, aur kitne bytes memory se padhne. In dono ka ratio **arithmetic intensity** hai (FLOPs per byte). GPU ka apna ratio hota hai: peak FLOPS / bandwidth. Illustrative GPU pe 1,000 TFLOPS / 3.35 TB/s ≈ **300 FLOPs per byte** (ye "ridge point" hai; gsd-02 mein bhi yahi ~300 aaya tha). Rule:

- Operation ki intensity ridge se **kam** → GPU data ka intezaar karta hai: **memory-bound**. Speed = intensity × bandwidth.
- Ridge se **zyada** → GPU ke compute units bhare hue: **compute-bound**. Speed = peak FLOPS.

LLM ka zyaadatar kaam matrix multiplication hai: T tokens ki activations × ek d × d weight matrix. Weights ek baar padhne padte hain chahe T ek ho ya hazaar, toh T badhne se intensity lagbhag T ke saath badhti hai. Decode mein T = batch size (har sequence ka ek naya token), prefill mein T = prompt ke tokens. Neeche ek 8B-class model ki ek projection (4,096 × 4,096, BF16) alag-alag T pe:

```java run
import java.util.*;

public class Main {
    // Illustrative H100-class GPU, same numbers as gsd-02: dense BF16, not the sparse headline figure.
    static final double PEAK_TFLOPS = 1_000;   // dense BF16
    static final double HBM_TBS = 3.35;        // HBM bandwidth
    static final int D = 4_096;                // hidden size of an 8B-class model: one d x d projection

    public static void main(String[] args) {
        double ridge = PEAK_TFLOPS * 1e12 / (HBM_TBS * 1e12);   // FLOPs the GPU can do per byte it reads
        System.out.printf(Locale.ROOT, "ridge point: %.0f TFLOPS / %.2f TB/s = %.0f FLOPs per byte%n%n",
                PEAK_TFLOPS, HBM_TBS, ridge);
        System.out.println("one 4096 x 4096 BF16 projection, T tokens multiplied together");
        System.out.println("     T   FLOPs/byte  attainable TFLOPS  % of peak  time (us)  bound");
        for (int t : new int[] {1, 8, 64, 256, 512, 2_048, 8_192}) {
            double flops = 2.0 * t * D * D;                      // multiply-accumulate = 2 FLOPs
            double bytes = 2.0 * D * D + 2.0 * 2 * t * D;        // weights once + activations in and out
            double intensity = flops / bytes;
            double attainable = Math.min(PEAK_TFLOPS * 1e12, intensity * HBM_TBS * 1e12);
            double micros = flops / attainable * 1e6;
            System.out.printf(Locale.ROOT, "%6d %12.1f %18.1f %9.1f%% %10.1f  %s%n", t, intensity,
                    attainable / 1e12, 100 * attainable / (PEAK_TFLOPS * 1e12), micros,
                    intensity < ridge ? "memory" : "compute");
        }
        System.out.println();
        System.out.println("decode with batch B multiplies B tokens; prefill of a P-token prompt multiplies P tokens");
    }
}
```

```output
ridge point: 1000 TFLOPS / 3.35 TB/s = 299 FLOPs per byte

one 4096 x 4096 BF16 projection, T tokens multiplied together
     T   FLOPs/byte  attainable TFLOPS  % of peak  time (us)  bound
     1          1.0                3.3       0.3%       10.0  memory
     8          8.0               26.7       2.7%       10.1  memory
    64         62.1              207.9      20.8%       10.3  memory
   256        227.6              762.3      76.2%       11.3  memory
   512        409.6             1000.0     100.0%       17.2  compute
  2048       1024.0             1000.0     100.0%       68.7  compute
  8192       1638.4             1000.0     100.0%      274.9  compute

decode with batch B multiplies B tokens; prefill of a P-token prompt multiplies P tokens
```

Output padho:

- **T = 1 (batch 1 decode)**: intensity ~1 FLOP per byte, GPU apne peak ka **0.3%** use karta hai. Ye [aie-01](#/topic/aie-01) wali baat ka number hai: decode memory-bound hai.
- **T = 1 se 256 tak time lagbhag same (~10 µs)**: weights padhne ka time hi sab kuch hai, toh 256 tokens ka kaam 1 token ke daam pe. **Batching isi "free lunch" ka naam hai**: decode mein kai sequences ko ek saath chalao, weights ek baar padho.
- **T ≥ 512**: compute-bound. Ek 2,000-token prompt ka prefill yahan hai: GPU poora busy, aur time tokens ke saath linearly badhta hai (2,048 pe 69 µs, 8,192 pe 275 µs).

Ek catch: ye sirf **weights** ki baat hai. Decode mein har sequence apna **KV cache** bhi padhta hai, aur woh doosre sequences ke saath share nahi hota. Attention ka kaam us KV pe chhota hai: har K/V value pe sirf utne multiply-adds jitne query heads us KV head ko share karte hain (MHA mein ~1 FLOP per byte, GQA mein 8 query heads per KV head ho toh ~8). Toh batch badhane se weights ka kharcha bant jaata hai, **KV ka nahi**. Isliye bade batch aur lambe contexts pe decode step ka time KV reads se badhta hai, aur per-user speed girti hai ([gsd-02](#/topic/gsd-02) ka batch sweep: batch 1 pe 103 tokens/s per user, 198 pe 23).

### FlashAttention: wahi maths, kam memory traffic

Agar bottleneck memory traffic hai, toh algorithm ko bhi bytes ke hisaab se likhna padta hai. Naive attention poora attention-score matrix (tokens × tokens) HBM mein likhta aur wapas padhta hai. **FlashAttention** use tiles mein todta hai jo GPU ki chhoti on-chip SRAM mein fit hon, softmax tile-by-tile chalata hai, aur bada matrix HBM mein kabhi likhta hi nahi. Result **exact** hai (approximation nahi), bas HBM reads/writes bahut kam. Engineer ke liye sabak: "same FLOPs, kam bytes" bhi optimisation hai, aur ye har serious serving engine mein default hai. Tumhe kernel likhna nahi, par ye samajhna hai ki lambe context pe attention ka kharcha kahan se aata hai.

::: note
**Current as of Dec 2026** (docs/ai-facts.md S1, S2, S3, S4, S6, S8, V25, V26): **H100 SXM** 80 GB HBM3, 3.35 TB/s, datasheet BF16 1,979 aur FP8 3,958 TFLOPS dono "with sparsity", toh dense ~989 / ~1,979. **H200** 141 GB, 4.8 TB/s, FLOPS H100 jitne hi: decode aur KV-heavy serving mein fayda, prefill mein nahi. **B200** per GPU (hamara arithmetic) ~180 GB, 8 TB/s, ~4.5 PFLOPS dense FP8, ~9 dense FP4. **Blackwell Ultra** GB300: 288 GB per GPU, 8 TB/s; air-cooled HGX B300 ka INT8 sirf 3 POPS (HGX B200: 72), toh INT8-quantised models ko B300 pe koi fayda nahi. **AMD MI355X** 288 GB, 8 TB/s. **Google TPU7x (Ironwood)** 192 GiB per chip, ~7.37 TB/s. **FlashAttention** (Dao et al., 2022): IO-aware exact attention, tiling se HBM traffic kam. **FlashAttention-3** (2024, Hopper ke liye): FlashAttention-2 H100 pe sirf ~35% utilisation tak pahunchta tha; FA3 FP16 mein ~75% (740 TFLOPs/s) tak.
:::

## Ek request serving engine ke andar

Engine (vLLM, SGLang, TensorRT-LLM jaise) ek loop chalata hai jo har **iteration** (ek forward pass) pe decide karta hai ki GPU pe kya jaayega:

```mermaid
flowchart LR
    A["request arrives"] --> W["waiting queue"]
    W -->|"KV blocks free?"| P["prefill: whole prompt, fills KV"]
    P --> D["running: one decode step per iteration"]
    D -->|"next token"| D
    D -->|"EOS or max_tokens"| F["finished: free KV blocks"]
    D -->|"KV full"| X["preempted"]
    X --> W
```

Har iteration mein scheduler:

1. Running sequences ke liye agle token ki KV jagah pakki karta hai (nahi mili toh kisi ko **preempt** karta hai).
2. Waiting queue se naye requests admit karta hai, agar KV memory aur token budget allow kare.
3. Ek forward pass chalata hai: naye requests ka prefill (ya uska ek chunk) aur running requests ka ek-ek decode token, **ek hi batch mein**.
4. Naye tokens stream karta hai, aur khatam hue sequences ki KV memory free karta hai.

User ke do latency numbers isi loop se nikalte hain: **TTFT** = queue mein wait + prefill, aur **TPOT** (time per output token) = ek iteration ka time jab woh running hai. Total ≈ TTFT + output tokens × TPOT. Har section neeche is loop ke ek hisse ko behtar banata hai: KV memory (PagedAttention), admission (continuous batching), lambe prefills (chunked prefill), repeated prefixes (prefix caching), bytes per step (quantization), aur tokens per step (speculative decoding).

## KV cache aur PagedAttention

### Problem: worst case ke liye memory pakadna

Har running sequence ka KV cache har token ke saath badhta hai, aur pehle se pata nahi hota ki output kitna lamba hoga. Purane serving systems har request ke liye **prompt + max_tokens** ki ek contiguous jagah pehle se reserve kar lete the (jaise `malloc` worst case ka). Do nuksaan:

- **Internal fragmentation**: request ne 512 tokens maange, 60 pe khatam ho gaya: 452 tokens ki jagah poori life reserved rahi, koi aur use nahi kar saka.
- **External fragmentation**: requests alag-alag time pe khatam hote hain, toh free memory chhote-chhote tukdon mein bikhar jaati hai. Kul free memory kaafi hai, par ek bhi tukda itna bada nahi ki naya request aaye.

Dono ka asar ek hi hai: GPU memory "bhari" dikhti hai, batch chhota rehta hai, aur jaisa roofline mein dekha, chhota batch = GPU ka bandwidth bekaar.

### PagedAttention: OS paging, KV ke liye

PagedAttention (vLLM paper) operating system ki virtual memory wala idea lagata hai ([misc-10](#/topic/misc-10)):

- KV memory ko fixed-size **blocks** mein baanto (har block kuch tokens ka K/V rakhta hai, jaise 16).
- Har sequence ka ek **block table** hai: logical block 0, 1, 2... → physical block id. Physical blocks memory mein kahin bhi ho sakte hain; attention kernel table dekh ke unhe padhta hai.
- Block **lazily** milta hai: jab sequence ka aakhri block bhar jaaye tabhi naya. Waste sirf aakhri, aadha bhara block.
- Sequence khatam → uske blocks free list mein wapas. External fragmentation hi nahi, kyunki har block ek size ka hai.
- **Sharing** muft mein: do sequences ka same prefix ho (ek prompt ke kai samples, ya common system prompt) toh dono ke block tables same physical blocks ki taraf point kar sakte hain, reference count ke saath. Prefix caching isi pe bana hai (aage).

Neeche ek chhoti simulation: 4,096 token slots ki KV memory (jaan-boojh ke chhoti), 48 requests (prompt 100–599 tokens, asli output 20–399, sab `max_tokens` 512 maangte hain), har step pe har running sequence ek token banata hai. Teen allocators: contiguous worst-case reservation (first fit), paged (16-token blocks), aur paged with a 10% free-block reserve. Paged mein jab kisi sequence ko naya block na mile, sabse naya admit hua request **preempt** hota hai: uske blocks free, aur woh baad mein shuru se dobara (recompute).

```java run
import java.util.*;

public class Main {
    static final int CAPACITY = 4_096;   // KV cache slots, in tokens, left after the weights (tiny on purpose)
    static final int BLOCK = 16;         // tokens per KV block in the paged allocator
    static final int MAX_TOKENS = 512;   // every request asks for up to 512 output tokens

    static final class Req {
        final int id, prompt, output;    // output = tokens it will really generate before EOS
        int generated, start = -1;       // start = slot offset (contiguous) ; generated tokens so far
        final List<Integer> blocks = new ArrayList<>();   // block table (paged)
        Req(int id, int prompt, int output) { this.id = id; this.prompt = prompt; this.output = output; }
        int tokens() { return prompt + generated; }
    }

    static List<Req> workload() {
        Random rnd = new Random(2026);                  // fixed seed: same workload every run
        List<Req> list = new ArrayList<>();
        for (int i = 0; i < 48; i++) list.add(new Req(i, 100 + rnd.nextInt(500), 20 + rnd.nextInt(380)));
        return list;
    }

    interface Allocator {
        boolean admit(Req r);               // reserve memory for a new request
        boolean grow(Req r);                // room for one more token; false = out of memory
        void free(Req r);
        int allocated();                    // slots handed out
    }

    // Contiguous: reserve prompt + MAX_TOKENS in one piece, first fit, like malloc of the worst case.
    static final class Contiguous implements Allocator {
        final boolean[] used = new boolean[CAPACITY];
        int fragmentedRefusals;             // enough free slots in total, but no single hole big enough
        public boolean admit(Req r) {
            int need = r.prompt + MAX_TOKENS, run = 0, free = 0;
            for (int i = 0; i < CAPACITY; i++) {
                if (used[i]) { run = 0; continue; }
                free++;
                if (++run == need) {
                    r.start = i - need + 1;
                    Arrays.fill(used, r.start, i + 1, true);
                    return true;
                }
            }
            if (free >= need) fragmentedRefusals++;
            return false;
        }
        public boolean grow(Req r) { return true; }     // already reserved for the worst case
        public void free(Req r) { Arrays.fill(used, r.start, r.start + r.prompt + MAX_TOKENS, false); }
        public int allocated() { int n = 0; for (boolean u : used) if (u) n++; return n; }
    }

    // Paged: a free list of fixed-size blocks; a request gets a new block only when its last one is full.
    static final class Paged implements Allocator {
        final Deque<Integer> freeBlocks = new ArrayDeque<>();
        final int reserve;                  // admit only if this many blocks stay free (headroom for growth)
        Paged(int reserve) { this.reserve = reserve; for (int b = 0; b < CAPACITY / BLOCK; b++) freeBlocks.add(b); }
        boolean take(Req r, int n) {
            if (freeBlocks.size() < n) return false;
            for (int i = 0; i < n; i++) r.blocks.add(freeBlocks.poll());
            return true;
        }
        public boolean admit(Req r) {                                  // prompt + first token
            int need = (r.prompt + 1 + BLOCK - 1) / BLOCK;
            return freeBlocks.size() - need >= reserve && take(r, need);
        }
        public boolean grow(Req r) { return r.tokens() + 1 <= r.blocks.size() * BLOCK || take(r, 1); }
        public void free(Req r) { freeBlocks.addAll(r.blocks); r.blocks.clear(); }
        public int allocated() { return CAPACITY - freeBlocks.size() * BLOCK; }
    }

    static void run(String name, Allocator alloc) {
        Deque<Req> waiting = new ArrayDeque<>(workload());
        List<Req> running = new ArrayList<>();
        long steps = 0, batchSum = 0, usedSum = 0, allocSum = 0;
        int preemptions = 0;
        long recomputed = 0;
        while (!waiting.isEmpty() || !running.isEmpty()) {
            steps++;
            // 1. grow: every running request needs room for its next token; preempt the newest on failure
            for (int i = 0; i < running.size(); i++) {
                Req r = running.get(i);
                while (!alloc.grow(r)) {
                    Req victim = running.remove(running.size() - 1);
                    alloc.free(victim);
                    recomputed += victim.tokens();
                    victim.generated = 0;                    // recompute: its KV is thrown away
                    waiting.addFirst(victim);
                    preemptions++;
                    if (victim == r) { i--; break; }
                }
            }
            // 2. admit waiting requests in arrival order (first come, first served)
            while (!waiting.isEmpty() && alloc.admit(waiting.peek())) running.add(waiting.poll());
            // 3. one decode step: every running request produces one token
            for (Req r : running) r.generated++;
            batchSum += running.size();
            for (Req r : running) usedSum += r.tokens();
            allocSum += alloc.allocated();
            // 4. finished requests give their memory back
            for (Iterator<Req> it = running.iterator(); it.hasNext(); ) {
                Req r = it.next();
                if (r.generated == r.output) { alloc.free(r); it.remove(); }
            }
        }
        System.out.printf(Locale.ROOT, "%-17s %6d %10.1f %12.1f%% %12d %11d%n", name, steps, (double) batchSum / steps,
                100.0 * usedSum / allocSum, preemptions, recomputed);
        if (alloc instanceof Contiguous c)
            System.out.println("  contiguous: on " + c.fragmentedRefusals
                    + " steps the head request had enough free slots in total, but no hole big enough");
    }

    public static void main(String[] args) {
        List<Req> w = workload();
        int out = w.stream().mapToInt(r -> r.output).sum();
        System.out.printf("48 requests, prompts 100-599 tokens, real outputs 20-399 (total %d), max_tokens %d%n", out, MAX_TOKENS);
        System.out.printf("KV cache: %d token slots; paged blocks of %d tokens%n%n", CAPACITY, BLOCK);
        System.out.println("allocator          steps  avg batch  slots really used  preemptions  KV tokens recomputed");
        run("contiguous", new Contiguous());
        run("paged", new Paged(0));
        run("paged, 10% kept", new Paged(CAPACITY / BLOCK / 10));
    }
}
```

```output
48 requests, prompts 100-599 tokens, real outputs 20-399 (total 9670), max_tokens 512
KV cache: 4096 token slots; paged blocks of 16 tokens

allocator          steps  avg batch  slots really used  preemptions  KV tokens recomputed
contiguous          2874        3.4         55.4%            0           0
  contiguous: on 1462 steps the head request had enough free slots in total, but no hole big enough
paged               1461        7.1         98.4%           50       15099
paged, 10% kept     1495        6.6         98.4%            2        1163
```

Output padho:

- **Contiguous**: average batch sirf 3.4, aur reserved memory ka sirf 55% asli tokens ke kaam aaya. Baaki internal fragmentation (max_tokens ki jagah jo kabhi bhari nahi) aur external fragmentation: 1,462 steps pe queue ke pehle request ke liye kul free slots kaafi the, par ek bhi hole itna bada nahi tha.
- **Paged**: memory ka 98% asli tokens pe, average batch **2x** (7.1), aur saare requests **lagbhag aadhe steps** mein khatam (1,461 vs 2,874). Same GPU, same model: sirf memory management se throughput double.
- **Keemat: preemption**. Paged optimistic hai: aaj jitna chahiye utna deta hai, kal ka pata nahi. Jab sab sequences badhte hain aur blocks khatam, kisi ko nikalna padta hai: 50 preemptions, 15,099 tokens ka KV phenka gaya. Simulation pessimistic hai: preempted request apna output bhi shuru se dobara banata hai (vLLM ka recompute already generated tokens rakhta hai aur sirf unka KV ek prefill mein dobara banata hai; aisa karo toh paged 1,461 ki jagah ~1,380 steps), aur prefill free maana hai. Asli GPU pe recompute ek aur prefill hai (GPU time), aur preempted user ko latency ka jhatka lagta hai.
- **Reserve (watermark)**: admission pe 10% blocks khaali chhodo, toh preemptions 50 se 2, recompute 15,099 se 1,163, aur cost sirf ~2% zyada steps. Ye wahi trade-off hai jo har engine ke config mein hai: zyada aggressive admission = zyada throughput aur zyada preemption.

Interview line: "PagedAttention KV cache ko fixed-size blocks aur per-sequence block table mein rakhta hai, OS paging ki tarah. Memory sirf asli tokens ki lagti hai, fragmentation lagbhag khatam, isliye batch bada aur throughput zyada; plus prefix sharing. Keemat: memory khatam ho toh preemption, jise admission headroom se control karte hain."

::: note
**Current as of Dec 2026** (docs/ai-facts.md B11, S20, V24): PagedAttention / vLLM: Kwon et al., arXiv 2309.06180 (Sep 2023), KV cache fixed-size blocks mein, OS paging jaisa. vLLM docs: KV cache khatam hone pe vLLM requests preempt karta hai; V1 ka default **RECOMPUTE** hai, jo end-to-end latency ko nuksaan karta hai. KV cache ko quantise karna doosra lever hai: KIVI (2024) tuning-free 2-bit KV cache (keys per-channel, values per-token), "up to 4x larger batch size" aur 2.35x–3.47x throughput report karta hai.
:::

## Continuous batching

### Static batching ki problem

Seedha tareeka: 4 requests ikattha karo, saath chalao, jab **sab** khatam ho jaayein tab agla batch. Problem: batch utna hi lamba chalta hai jitna uska sabse lamba request. 4-token wala jawab turant khatam ho gaya, par uski slot khaali baithi rahi jab tak 30-token wala chal raha hai, aur naye requests queue mein wait karte rahe.

**Continuous batching** (Orca paper, "iteration-level scheduling"): batch ka faisla har **iteration** pe hota hai, request ke level pe nahi. Koi sequence khatam hua toh agle hi step uski slot mein queue ka agla request aa jaata hai. Upar wale engine loop ka step 2 yahi hai.

Neeche 10 requests, alag arrival times aur output lengths, 4 slots, ek token per running sequence per step. Dono policies same loop se chalti hain; farak sirf itna ki static naya batch tabhi leta hai jab purana poora khaali ho:

```java run
import java.util.*;

public class Main {
    static final int SLOTS = 4;   // max sequences per decode step (memory or TPOT limit)

    record Req(String id, int arrival, int outputTokens) {}

    static final List<Req> WORKLOAD = List.of(
            new Req("A", 0, 30), new Req("B", 0, 4), new Req("C", 0, 6), new Req("D", 0, 25),
            new Req("E", 2, 5), new Req("F", 3, 8), new Req("G", 5, 3), new Req("H", 8, 20),
            new Req("I", 10, 4), new Req("J", 12, 6));

    // One loop for both policies. Each step every running sequence emits one token (the admission step
    // emits the first token: prefill is folded into it to keep the model small).
    static void simulate(String name, boolean continuous) {
        Deque<Req> queue = new ArrayDeque<>();
        Map<Req, Integer> left = new LinkedHashMap<>();           // running request -> tokens still to emit
        Map<String, int[]> times = new TreeMap<>();               // id -> {first token step, finish step}
        int next = 0, step = 0, busySlotSteps = 0;
        while (times.size() < WORKLOAD.size() || !left.isEmpty()) {
            while (next < WORKLOAD.size() && WORKLOAD.get(next).arrival() <= step) queue.add(WORKLOAD.get(next++));
            boolean mayAdmit = continuous || left.isEmpty();      // static: a new batch only when the old one is done
            while (mayAdmit && left.size() < SLOTS && !queue.isEmpty()) {
                Req r = queue.poll();
                left.put(r, r.outputTokens());
                times.put(r.id(), new int[] {step, -1});
            }
            busySlotSteps += left.size();
            for (Iterator<Map.Entry<Req, Integer>> it = left.entrySet().iterator(); it.hasNext(); ) {
                Map.Entry<Req, Integer> e = it.next();
                e.setValue(e.getValue() - 1);
                if (e.getValue() == 0) { times.get(e.getKey().id())[1] = step; it.remove(); }
            }
            step++;
            if (left.isEmpty() && queue.isEmpty() && next == WORKLOAD.size()) break;
        }
        int tokens = WORKLOAD.stream().mapToInt(Req::outputTokens).sum();
        double waitSum = 0, doneSum = 0;
        StringBuilder waits = new StringBuilder();
        for (Req r : WORKLOAD) {
            int[] t = times.get(r.id());
            waitSum += t[0] - r.arrival();
            doneSum += t[1] + 1 - r.arrival();
            waits.append(String.format(Locale.ROOT, " %s:%d", r.id(), t[0] - r.arrival()));
        }
        System.out.printf(Locale.ROOT, "%-11s %5d %13.2f %12.0f%% %16.1f %17.1f%n", name, step, (double) tokens / step,
                100.0 * busySlotSteps / (step * SLOTS), waitSum / WORKLOAD.size(), doneSum / WORKLOAD.size());
        System.out.println("            wait per request (steps):" + waits);
    }

    public static void main(String[] args) {
        System.out.println("10 requests, " + SLOTS + " slots, one token per running sequence per step");
        System.out.println("policy      steps  tokens/step  slots busy  avg wait (steps)  avg latency (steps)");
        simulate("static", false);
        simulate("continuous", true);
    }
}
```

```output
10 requests, 4 slots, one token per running sequence per step
policy      steps  tokens/step  slots busy  avg wait (steps)  avg latency (steps)
static         56          1.98           50%             18.0              29.1
            wait per request (steps): A:0 B:0 C:0 D:0 E:28 F:27 G:25 H:22 I:40 J:38
continuous     32          3.47           87%              2.3              13.4
            wait per request (steps): A:0 B:0 C:0 D:0 E:2 F:3 G:4 H:4 I:4 J:6
```

- **Throughput**: static 1.98 tokens/step (slots 50% busy), continuous 3.47 (87% busy). Same 111 tokens, 56 vs 32 steps.
- **Wait**: static mein E (step 2 pe aaya) ko 28 steps wait karna pada, kyunki A ka 30-token jawab poore batch ko roke hue tha. Continuous mein sabse lamba wait 6 steps. Average latency 29.1 se 13.4 steps.
- Yahi wajah hai ki "static batch size 32" wala purana serving code GPU hone ke bawajood slow lagta tha: **head-of-line blocking** batch ke andar.

Continuous batching ke saath batch size ek knob ban jaata hai, aur use do cheezein rokti hain: KV memory (PagedAttention section) aur **TPOT SLO**: batch bada = har step lamba = har user slow. [gsd-02](#/topic/gsd-02) ka estimator yahi "SLO batch" nikaalta hai (8B pe TPOT ≤ 40 ms ne batch 180 pe roka, memory 198 allow karti thi).

::: note
**Current as of Dec 2026** (docs/ai-facts.md S19): Orca (Yu et al., OSDI 2022): "iteration-level scheduling" plus "selective batching"; usse pehle "requests that have finished earlier than other requests in a batch cannot return to the client". GPT-3 175B pe FasterTransformer ke against same latency pe **36.9x throughput** report kiya. Aaj har major engine (vLLM, SGLang, TensorRT-LLM) continuous batching default karta hai.
:::

::: interview
"vLLM jaisa engine ek plain `model.generate()` loop se kai guna zyada throughput kaise deta hai, same GPU pe?" Strong answer: "Teen cheezein milke. Pehli, continuous batching: batch har iteration pe refill hota hai, toh khatam hue requests ki slots khaali nahi baithti aur naye requests intezaar nahi karte. Doosri, PagedAttention: KV cache blocks mein, sirf asli tokens ki memory, toh worst-case reservation aur fragmentation nahi, aur ek saath kai guna zyada sequences fit hote hain. Decode memory-bound hai, toh bada batch matlab weights ek baar padh ke zyada tokens: aggregate throughput upar. Teesri, optimised kernels (FlashAttention, fused ops, quantised matmuls) aur extras jaise prefix caching aur chunked prefill. Plain generate loop ek-ek request ya fixed batch chalata hai, aur max length ki memory pakadta hai, isliye GPU ka zyaadatar bandwidth bekaar."
:::

## Chunked prefill aur prefix caching

### Lamba prefill sabko rokta hai

Continuous batching mein prefill aur decode ek hi GPU share karte hain. Ab ek 32k-token prompt aaya. [gsd-02](#/topic/gsd-02) ke formula se 8B model pe uska prefill (50% efficiency) ~1 s ka compute hai, attention term ke saath ~1.6 s. Agar engine ise ek hi iteration mein chalaye, toh us poore waqt **har running user ka next token ruka rahega**: unka TPOT 40 ms se achanak ek second se upar. Stream mein ek ajeeb atkaav.

**Chunked prefill**: lamba prefill tukdon mein todo (har iteration ek **token budget** tak, jaise 2,048 tokens), aur har iteration mein running sequences ke decode tokens bhi saath daalo. Roofline se samjho kyun ye sasta hai: decode memory-bound hai (weights padhne ka time), prefill chunk compute-bound; ek hi pass mein dono, toh weights ek baar padhe aur compute bhi bhara. 2,048-token chunk ~66 ms ka compute hai (2 × 8e9 × 2,048 / 0.5 PFLOPS), toh har iteration ~70 ms ke aaspaas: running users ka TPOT 40 se ~70 ms hua (TPOT SLO 40 ms hai toh budget aur chhota rakho, jaise 512–1,024), par ek second ka atkaav gaya. Lambe prompt ka TTFT thoda badhta hai (16 chunks), bas.

Budget ek trade-off hai:

| Token budget per iteration | Running users (TPOT, inter-token latency) | Naye requests (TTFT) | Throughput |
|---|---|---|---|
| Chhota (jaise 2,048) | Behtar: chhote steps | Lambe prompts ka TTFT zyada | Kam |
| Bada (8,192 se upar) | Steps lambe | TTFT behtar | Zyada |

Chat jaisa interactive product chhota budget chahta hai; offline batch job bada. Aur agar ye trade-off bhi kaafi na ho, toh prefill aur decode ko alag GPUs pe le jao (disaggregation, aage).

### Prefix caching: same shuruaat, prefill ek baar

Bahut se requests ka shuru ka hissa same hota hai: system prompt, tool schemas, few-shot examples, ek bada document jis pe kai sawaal, ya chat ki pichhli history. Unka KV cache har baar dobara compute karna barbaadi hai. **Automatic prefix caching**: PagedAttention ke blocks ko ek hash se pehchano, aur naye request ke blocks ka hash cache mein mile toh wahi physical block reuse karo (refcount ke saath), prefill skip.

Chaal hash mein hai: block ka hash sirf uske tokens ka nahi, **parent block ke hash + apne tokens** ka hota hai. Isliye block 5 tabhi match hoga jab blocks 0–4 bhi bilkul same hon (KV har token ke pichhle saare tokens pe depend karta hai, toh beech ka ek token badla toh aage ka har KV alag). API wala prompt caching ([aie-07](#/topic/aie-07)) andar se yahi mechanism hai. Neeche 4-token blocks (chhota, taaki output padha jaa sake) aur SHA-256 chain:

```java run
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.*;

public class Main {
    static final int BLOCK = 4;   // tokens per block (real engines use larger blocks; 4 keeps the output short)

    // Block hash = hash(parent block hash + this block's tokens + salt): a block is reusable only if
    // everything before it is identical too.
    static String hash(String parent, List<String> tokens, String salt) throws Exception {
        MessageDigest sha = MessageDigest.getInstance("SHA-256");
        byte[] d = sha.digest((parent + "|" + String.join(" ", tokens) + "|" + salt).getBytes(StandardCharsets.UTF_8));
        return HexFormat.of().formatHex(d, 0, 4);
    }

    static final Map<String, Integer> cache = new HashMap<>();   // block hash -> physical block id
    static final Map<Integer, Integer> refs = new HashMap<>();   // physical block id -> requests using it
    static int nextBlock = 0;

    static void serve(String name, String prompt, String salt) throws Exception {
        List<String> tokens = List.of(prompt.split(" "));
        String parent = "root";
        StringBuilder line = new StringBuilder();
        int hits = 0, full = tokens.size() / BLOCK;
        for (int b = 0; b < full; b++) {
            String h = hash(parent, tokens.subList(b * BLOCK, (b + 1) * BLOCK), salt);
            Integer block = cache.get(h);
            if (block != null) { hits++; line.append(" hit#").append(block); }
            else { block = nextBlock++; cache.put(h, block); line.append(" new#").append(block); }
            refs.merge(block, 1, Integer::sum);
            parent = h;
        }
        int tail = tokens.size() - full * BLOCK;           // a partial last block is never shared
        System.out.printf(Locale.ROOT, "%-10s %2d tokens, prefill skipped for %2d:%s%s%n", name, tokens.size(),
                hits * BLOCK, line, tail > 0 ? " +" + tail + " in a private block" : "");
    }

    public static void main(String[] args) throws Exception {
        String system = "You are the support bot of ExamplePay . Answer only from the policy below . Policy : refunds within 7 days";
        serve("user A", system + " . Q : where is my refund", "");
        serve("user B", system + " . Q : how do I change my UPI PIN", "");
        String edited = system.replace("7 days", "10 days");
        serve("edited", edited + " . Q : where is my refund", "");
        String dated = "Today is 19 Dec . " + system;
        serve("date 1st", dated + " . Q : where is my refund", "");
        serve("tenant X", system + " . Q : where is my refund", "tenant-x");
        System.out.println();
        System.out.println("blocks in cache: " + cache.size() + ", most shared block #0 used by " + refs.get(0) + " requests");
    }
}
```

```output
user A     28 tokens, prefill skipped for  0: new#0 new#1 new#2 new#3 new#4 new#5 new#6
user B     31 tokens, prefill skipped for 24: hit#0 hit#1 hit#2 hit#3 hit#4 hit#5 new#7 +3 in a private block
edited     28 tokens, prefill skipped for 16: hit#0 hit#1 hit#2 hit#3 new#8 new#9 new#10
date 1st   33 tokens, prefill skipped for  0: new#11 new#12 new#13 new#14 new#15 new#16 new#17 new#18 +1 in a private block
tenant X   28 tokens, prefill skipped for  0: new#19 new#20 new#21 new#22 new#23 new#24 new#25

blocks in cache: 26, most shared block #0 used by 3 requests
```

- **User B**: system prompt + ". Q :" (24 tokens, 6 blocks) user A se mila, sirf apna sawaal prefill hua. Aakhri adhoora block (3 tokens) kabhi share nahi hota.
- **Edited**: policy mein "7 days" ko "10 days" kiya (21 mein se 20th token). Pehle 4 blocks (16 tokens) hit, uske baad **sab miss**, chahe baaki text same ho. Prompt ke beech ki chhoti si change uske baad ke poore cache ko tod deti hai.
- **Date first**: "Today is 19 Dec" prompt ke **shuru** mein daala: ek bhi block hit nahi. Dynamic cheezein (date, user name, request id) hamesha prompt ke **end** mein, stable cheezein shuru mein. Ye [aie-07](#/topic/aie-07) ka rule hai, aur yahan dikhta hai kyun.
- **Tenant X**: same text, alag `salt`: koi hit nahi. Multi-tenant server pe ye jaan-boojh ke hai: agar tenant A ka cached prefix tenant B ke liye tez aaye, toh B latency naap ke andaza laga sakta hai ki A ke prompt mein kya hai (timing side channel). Per-tenant salt reuse ko tenant ke andar rakhta hai.

Self-hosted RAG ya agent stack pe prefix caching TTFT aur GPU dono bachata hai, bilkul API ki tarah. Routing bhi isse judti hai: same prefix wale requests ko **usi replica** pe bhejo jahan woh prefix cache mein hai (prefix-aware routing, orchestration section).

::: note
**Current as of Dec 2026** (docs/ai-facts.md S20, S21, S22): vLLM chunked prefill: "In V1, chunked prefill is enabled by default whenever possible", decodes pehle schedule hote hain; knob `max_num_batched_tokens`: chhota (jaise 2048) behtar inter-token latency, bada behtar TTFT, throughput ke liye 8192 se upar. vLLM automatic prefix caching: block hash = tokens + parent block ka hash (plus LoRA ids, image hashes, cache salts), "a prompt that differs at one token recomputes that block and every block after it"; v0.11 se sha256 default, LRU eviction; per-request `cache_salt` "prevents timing-based attacks". SGLang (Zheng et al., 2023): **RadixAttention** prefixes ko radix tree mein rakhta hai, agent, few-shot, JSON, RAG aur multi-turn workloads pe "up to 6.4x higher throughput".
:::

## Quantization: kam bits, kam bytes

### Kya quantise hota hai, aur kyun fayda

Decode bandwidth-bound hai, toh **bytes kam = tokens tez**. Quantization numbers ko kam bits mein rakhta hai: BF16 (2 bytes) se FP8/INT8 (1 byte) ya 4-bit (~0.5 byte). Teen cheezein quantise ho sakti hain, aur teeno ka fayda alag hai:

| Kya | Fayda | Example families |
|---|---|---|
| **Weights only** (activations BF16 mein) | Weights memory aur decode bytes 2–4x kam; kam GPUs per replica | GPTQ, AWQ, GGUF k-quants, NVFP4/MXFP4 weights |
| **Weights + activations** (W8A8, FP8) | Upar wala plus tez matmuls (low-precision tensor cores), prefill bhi tez | SmoothQuant (W8A8), FP8 |
| **KV cache** | Har sequence ki memory kam: zyada sequences, lambe contexts, decode mein kam KV bytes | FP8 KV, KIVI (2-bit) |

[gsd-02](#/topic/gsd-02) ka result yaad karo: same 70B model, BF16 pe 4 GPUs per replica, FP8 (weights + KV) pe 2: **50 req/s ke liye 56 GPUs se 28**. Quantization serving ka sabse bada cost lever hai, *agar* quality bachi rahe.

### Scale aur groups: outlier sab bigaadta hai

Simplest scheme: symmetric round-to-nearest. Ek group ke liye `scale = max|w| / qmax` (int8 ka qmax 127, int4 ka 7), `q = round(w / scale)`, wapas `w' = q × scale`. Ek scale poore tensor ke liye (**per-tensor**) ho sakta hai, ya har chhote group (jaise 32 ya 128 weights) ka apna (**per-group**). Problem: LLM weights aur activations mein kuch **outliers** hote hain, bahut bade values. Ek outlier poore group ka scale bada kar deta hai, aur baaki chhote weights 0 pe round ho jaate hain. Neeche 256 "weights" (normal, std 0.02, fixed seed), phir wahi ek 0.60 ke outlier ke saath:

```java run
import java.util.*;

public class Main {
    // Symmetric round-to-nearest quantisation: q = round(w / scale), scale = max|w| / qmax, w' = q * scale.
    // groupSize = n means one scale for the whole tensor (per-tensor); smaller groups get their own scale.
    static double[] roundTrip(double[] w, int bits, int groupSize) {
        int qmax = (1 << (bits - 1)) - 1;                  // int8: 127, int4: 7
        double[] out = new double[w.length];
        for (int g = 0; g < w.length; g += groupSize) {
            double maxAbs = 0;
            for (int i = g; i < g + groupSize; i++) maxAbs = Math.max(maxAbs, Math.abs(w[i]));
            double scale = maxAbs / qmax;
            for (int i = g; i < g + groupSize; i++) {
                long q = Math.max(-qmax, Math.min(qmax, Math.round(w[i] / scale)));
                out[i] = q * scale;
            }
        }
        return out;
    }

    static void report(String label, double[] w, int bits, int groupSize) {
        double[] r = roundTrip(w, bits, groupSize);
        double errSq = 0, sigSq = 0;
        int zeroed = 0;
        for (int i = 0; i < w.length; i++) {
            errSq += (w[i] - r[i]) * (w[i] - r[i]);
            sigSq += w[i] * w[i];
            if (r[i] == 0 && w[i] != 0) zeroed++;
        }
        double bitsPerWeight = bits + 16.0 / groupSize;    // one FP16 scale per group
        System.out.printf(Locale.ROOT, "%-22s %6.2f %13.1f%% %13d %9.0f%%%n", label, bitsPerWeight,
                100 * Math.sqrt(errSq / sigSq), zeroed, 100.0 * bitsPerWeight / 16);
    }

    public static void main(String[] args) {
        Random rnd = new Random(42);                       // fixed seed: the same "weights" every run
        int n = 256;
        double[] clean = new double[n];
        for (int i = 0; i < n; i++) clean[i] = rnd.nextGaussian() * 0.02;
        double[] outlier = clean.clone();
        outlier[37] = 0.60;                                // one large weight, as real layers often have

        for (double[] w : List.of(clean, outlier)) {
            System.out.println(w == clean ? "256 weights, normal(0, 0.02)" : "same weights + one outlier of 0.60");
            System.out.println("scheme                 bits/wt  relative error  rounded to 0  vs BF16");
            report("int8 per-tensor", w, 8, n);
            report("int4 per-tensor", w, 4, n);
            report("int4 group 128", w, 4, 128);
            report("int4 group 32", w, 4, 32);
            report("int4 group 16", w, 4, 16);
            System.out.println();
        }
    }
}
```

```output
256 weights, normal(0, 0.02)
scheme                 bits/wt  relative error  rounded to 0  vs BF16
int8 per-tensor          8.06           0.6%             1        50%
int4 per-tensor          4.06          11.0%            37        25%
int4 group 128           4.13          10.1%            34        26%
int4 group 32            4.50           9.1%            30        28%
int4 group 16            5.00           8.1%            23        31%

same weights + one outlier of 0.60
scheme                 bits/wt  relative error  rounded to 0  vs BF16
int8 per-tensor          8.06           3.1%            18        50%
int4 per-tensor          4.06          47.1%           245        25%
int4 group 128           4.13          33.0%           146        26%
int4 group 32            4.50          19.1%            57        28%
int4 group 16            5.00          13.6%            35        31%
```

- **Bina outlier**: int8 per-tensor lagbhag perfect (0.6% error). Int4 pe 11% error; groups chhote karne se thoda behtar (16 pe 8%).
- **Ek outlier ke saath**: int4 per-tensor mein **256 mein se 245 weights 0** ho gaye, error 47%: layer practically khatam. Group 32 pe sirf us group ka nuksaan: error 19%, 57 zero. Int8 per-tensor pe bhi zeroes 1 se 18.
- **Bits per weight**: har group ka ek FP16 scale bhi store hota hai, toh int4 group 32 = 4.5 bits, group 16 = 5 bits. Isliye "4-bit" model ka file asli mein ~4.5–5 bits per weight hota hai (note box mein ek published Q4_K_M ka 4.89).

Asli methods isi problem ke alag ilaaj hain, sirf round-to-nearest nahi:

- **GPTQ**: weights ek-ek karke quantise karta hai aur har step ki rounding error ko baaki (abhi quantise na hue) weights mein adjust karta hai, approximate second-order information se. One-shot, post-training, 3–4 bits.
- **AWQ**: activations dekh ke pata karta hai kaunse ~1% weight channels "salient" hain (jinke saath bade activations aate hain), aur unhe quantization se pehle scale karke bachata hai. Weight-only, bina backprop.
- **SmoothQuant**: activations mein outliers hote hain, weights mein kam. Ek mathematically equivalent scaling se outlier ki "difficulty" activations se weights mein shift karta hai, taaki dono 8-bit mein jaa sakein (W8A8).
- **LLM.int8()**: outlier feature dimensions ko 16-bit mein chhodta hai, baaki 99.9% values 8-bit mein (mixed precision).
- **FP8 / FP4 formats**: integer ki jagah chhote floating-point numbers, plus block-level scales (NVFP4: har 16 values ka ek FP8 scale; MXFP4: har 32 ka ek power-of-two scale). Hardware support naye GPUs pe.
- **GGUF** (llama.cpp): ek single-file format jisme weights quantised (k-quants jaise Q4_K_M) aur metadata dono; laptops aur CPUs pe local inference ka common format.

Rule wahi jo gsd-02 mein tha: **quantised model ko apne eval set pe chalao** ([aie-15](#/topic/aie-15)). Vendor ka "1% drop" kisi aur model aur task pe naapa gaya tha. Hinglish, maths, code aur lambe-context tasks aksar pehle tootte hain. Aur hardware dekho: koi format sirf tab tez hai jab GPU ke paas uske kernels/tensor cores hon.

::: note
**Current as of Dec 2026** (docs/ai-facts.md V20, V21, V22, V23, V45, V46, V47, S27, S4): **LLM.int8()** (2022): inference memory aadhi, 175B tak full-precision performance, outlier dimensions 16-bit mein. **GPTQ** (ICLR 2023): 175B model ~4 GPU hours mein 3–4 bits per weight, "negligible accuracy degradation", A100 pe ~3.25x speedup vs FP16. **SmoothQuant** (ICML 2023): training-free W8A8, "up to 1.56x speedup and 2x memory reduction". **AWQ** (MLSys 2024 best paper): "Protecting only 1% salient weights", salient channels activations se chune. **NVFP4**: 4-bit E2M1 + FP8 scale per 16 values + FP32 per-tensor scale; FP16 se ~3.5x aur FP8 se ~1.8x kam memory; NVIDIA ek model family pe "1% or less" drop report karta hai par apni table mein plain FP4/MXFP4 pe "noticeable accuracy drop" ka risk likhta hai. **llama.cpp** (Llama 3.1 8B): F16 16 bits/weight 14.96 GiB, Q8_0 8.5 bpw 7.95 GiB, **Q4_K_M 4.89 bpw 4.58 GiB**, aur text generation 29 → 51 → 72 tokens/s jaise bits girte hain (hardware stated nahi): decode bandwidth-bound hai. **Tools**: `llmcompressor` 0.16.0 aur `gptqmodel` 7.15.0 active hain; `auto-gptq` (last release Mar 2024) aur `autoawq` (May 2025) stale, recommend mat karo. HGX B300 ka INT8 sirf 3 POPS: INT8 models wahan tez nahi honge.
:::

::: interview
"Hamare paas 70B model hai aur sirf 2 GPUs ka budget per replica hai. Kaise chalaoge?" Strong answer: "BF16 mein weights hi 140 GB hain, do 80 GB GPUs pe KV ke liye ~4 GB bachta hai: kaam ka nahi. Toh FP8 weights aur FP8 KV: weights 70 GB, KV ke liye ~74 GB, TP = 2 ek node ke andar. Quantization method aisa jo outliers sambhale (per-group/per-channel scales, ya GPTQ/AWQ-style weight-only agar hardware pe FP8 nahi), aur pehle apne eval set pe BF16 vs FP8 compare karunga, khaas kar Hinglish aur lambe-context cases. Phir load test: SLO batch (TPOT ≤ target) pe req/s per replica, aur usse fleet size. Agar quality nahi bachti, toh 4 GPUs per replica ya chhota model with routing."
:::

## Speculative decoding

### Idea: guess sasta, verify ek pass mein

Decode memory-bound hai: batch 1 pe GPU ek token ke liye poore weights padhta hai, aur roofline demo ne dikhaya ki 1 token aur 8 tokens ka pass lagbhag same time leta hai. Toh agar humare paas agle kuch tokens ka **guess** ho, bada (target) model un sabko **ek hi forward pass** mein check kar sakta hai.

1. Ek sasta **draft** (chhota model, ya target ke andar extra heads, ya prompt se n-gram lookup) agle γ tokens propose karta hai.
2. Target model ek pass mein saare γ positions ke apne probabilities nikaalta hai.
3. Left se right: har drafted token ko ek rule se accept ya reject karo. Pehla reject: wahan ruko, aur us position pe ek naya token lo, target aur draft ke **residual** distribution `max(0, p − q)` (normalised) se (agla section). Isi se output exactly target jaisa rehta hai. Sab accept: target ek bonus token aur deta hai.

Har target pass ab 1 se γ + 1 tokens deta hai. Aur sabse zaroori: acceptance rule aisa hai ki output ka distribution **bilkul target model jaisa** rehta hai. Ye approximation nahi, **lossless** hai: same quality, sirf tez.

### Acceptance rule, aur expected speedup

Rule (Leviathan et al.): draft ne token x probability q(x) se chuna, target ki probability p(x) hai. Accept with probability min(1, p(x) / q(x)). Reject hua toh naya token `max(0, p − q)` (normalise karke) se sample karo. Neeche part 1 ek 4-token vocabulary pe exactly ginta hai ki har token ki final probability kitni banti hai, part 2 tokens per target pass ka formula aur 100,000 passes ki seeded simulation compare karta hai:

```java run
import java.util.*;

public class Main {
    // Part 1: the acceptance rule keeps the target's distribution exactly.
    // Draft proposes x ~ q; accept with min(1, p(x)/q(x)); on rejection sample from max(0, p - q), normalised.
    static void exactness() {
        String[] vocab = {"the", "a", "refund", "order"};
        double[] p = {0.50, 0.20, 0.20, 0.10};   // target model's next-token distribution
        double[] q = {0.30, 0.40, 0.10, 0.20};   // draft model's guess
        double rejectMass = 0, residualSum = 0;
        double[] residual = new double[p.length];
        for (int i = 0; i < p.length; i++) {
            rejectMass += q[i] * (1 - Math.min(1, p[i] / q[i]));
            residual[i] = Math.max(0, p[i] - q[i]);
            residualSum += residual[i];
        }
        System.out.println("token    target p  draft q  via accept  via resample  total");
        for (int i = 0; i < p.length; i++) {
            double viaAccept = q[i] * Math.min(1, p[i] / q[i]);
            double viaResample = rejectMass * residual[i] / residualSum;
            System.out.printf(Locale.ROOT, "%-8s %8.2f %8.2f %11.2f %13.2f %6.2f%n", vocab[i], p[i], q[i],
                    viaAccept, viaResample, viaAccept + viaResample);
        }
        double alpha = 0;
        for (int i = 0; i < p.length; i++) alpha += Math.min(p[i], q[i]);
        System.out.printf(Locale.ROOT, "acceptance rate alpha = sum of min(p, q) = %.2f%n%n", alpha);
    }

    // Part 2: tokens per target pass. Each drafted token is accepted with probability alpha (independently);
    // the first rejection stops the run; the target pass always adds one token of its own.
    static double simulate(double alpha, int gamma, Random rnd, int passes) {
        long tokens = 0;
        for (int i = 0; i < passes; i++) {
            int accepted = 0;
            while (accepted < gamma && rnd.nextDouble() < alpha) accepted++;
            tokens += accepted + 1;
        }
        return (double) tokens / passes;
    }

    public static void main(String[] args) {
        exactness();
        Random rnd = new Random(7);                         // fixed seed: same simulation every run
        double draftCost = 0.05;                            // one draft step = 5% of one target step (assumption)
        System.out.println("alpha  gamma  tokens/pass formula  simulated  speedup (draft cost 5%)");
        for (double alpha : new double[] {0.5, 0.7, 0.9})
            for (int gamma : new int[] {2, 4, 8}) {
                double formula = (1 - Math.pow(alpha, gamma + 1)) / (1 - alpha);
                double sim = simulate(alpha, gamma, rnd, 100_000);
                double speedup = formula / (gamma * draftCost + 1);
                System.out.printf(Locale.ROOT, "%5.1f %6d %20.2f %10.2f %10.2fx%n", alpha, gamma, formula, sim, speedup);
            }
    }
}
```

```output
token    target p  draft q  via accept  via resample  total
the          0.50     0.30        0.30          0.20   0.50
a            0.20     0.40        0.20          0.00   0.20
refund       0.20     0.10        0.10          0.10   0.20
order        0.10     0.20        0.10          0.00   0.10
acceptance rate alpha = sum of min(p, q) = 0.70

alpha  gamma  tokens/pass formula  simulated  speedup (draft cost 5%)
  0.5      2                 1.75       1.74       1.59x
  0.5      4                 1.94       1.94       1.61x
  0.5      8                 2.00       2.00       1.43x
  0.7      2                 2.19       2.19       1.99x
  0.7      4                 2.77       2.78       2.31x
  0.7      8                 3.20       3.20       2.28x
  0.9      2                 2.71       2.71       2.46x
  0.9      4                 4.10       4.10       3.41x
  0.9      8                 6.13       6.13       4.38x
```

- **Part 1**: "the" ko draft ne kam probability di (0.30 vs 0.50): accept path se 0.30 aaya, baaki 0.20 rejection ke baad resample se. "a" ko draft ne zyada di (0.40 vs 0.20): aadhi baar reject hua, total phir bhi 0.20. Har row ka total = target p. Isliye spec decoding quality nahi badalta. Acceptance rate α = Σ min(p, q) = 0.70: draft target ke jitna paas, utna zyada.
- **Part 2**: simulation formula se match karti hai: expected tokens per pass = (1 − α^(γ+1)) / (1 − α). α = 0.9, γ = 4 pe 4.10 tokens per pass.
- **Speedup** = tokens per pass / (γ × draft cost + 1), jahan draft cost = ek draft step ka time / ek target step ka time (yahan 5% maana). α = 0.5 pe γ = 8 lene se speedup **ghata** (1.61x se 1.43x): kharab draft ke saath lamba guess sirf draft ka time barbaad karta hai. α = 0.9 pe γ = 8 tak 4.4x.
- Ye formula maanta hai ki γ + 1 tokens verify karna 1 token jitna hi mehenga hai: **memory-bound regime**, yaani chhota batch.

### Kab kaam karta hai, kab nahi

- **Low batch / low QPS pe best**: GPU ke compute units khaali hain, toh extra tokens verify karna lagbhag free. Bade batch pe decode pehle se compute ki taraf jaa raha hai (roofline: T = 256 pe 76% peak), toh verify ke extra tokens asli kharcha bante hain aur gain sikudta hai. Throughput-maximised offline job ko kam fayda; interactive, latency-sensitive traffic ko zyada.
- **α workload pe depend karta hai**: code editing, structured JSON, ya jahan output input se copy hota hai (RAG answer mein quotes, document edit) wahan draft aasaani se sahi guess karta hai; creative text pe kam. Isliye apne traffic pe acceptance rate napo.
- **Draft ke flavours**: alag chhota model (same tokenizer chahiye); target ke upar extra prediction heads (Medusa, EAGLE) jo alag model nahi maangte; model mein built-in multi-token prediction (MTP) heads; aur n-gram / prompt lookup (koi model hi nahi, prompt ke andar se copy). Engine ke config ka choice.
- **Sampling temperature** ke saath bhi rule lossless hai, par α aksar girta hai.

::: note
**Current as of Dec 2026** (docs/ai-facts.md B11, S25, S26, S30, V29): Speculative decoding: Leviathan et al., arXiv 2211.17192. vLLM docs: target "inter-token latency under medium-to-low QPS ... memory-bound workloads"; methods EAGLE, MTP, separate draft model, n-gram, suffix decoding; EAGLE aur MTP low QPS pe "High gain", high QPS pe "Medium to high gain"; standard rejection sampler "theoretically lossless up to the precision limits of hardware numerics", jabki ek relaxed variant (FLy) "is not distribution preserving". **EAGLE-3** (2025): speedup "up to 6.5x", SGLang mein batch 64 pe sirf 1.38x throughput gain: batch badhne pe gain ghatta hai. **Medusa** (2024): extra decoding heads + tree attention, Medusa-1 "over 2.2x", Medusa-2 "2.3-3.6x". MLPerf Inference v6.1 ne interactive scenario mein speculative decoding allow kiya.
:::

## Parallelism aur disaggregation

### Ek model, kai GPUs: chaar tareeke

| Tareeka | Kya baanta | Communication | Kab |
|---|---|---|---|
| **Data parallel (replicas)** | Kuch nahi: har replica poora model | Koi nahi (load balancer) | Throughput badhana; HA ke liye kam se kam 2 |
| **Tensor parallel (TP)** | Har layer ke matrices GPUs mein | Har layer ke baad all-reduce: bahut, aur latency-sensitive | Model ek GPU mein na aaye, ya per-user speed chahiye; ek node ke andar, tez interconnect (NVLink) pe |
| **Pipeline parallel (PP)** | Layers ke groups alag GPUs/nodes pe | Sirf stage boundary pe activations | Model ek node mein bhi na aaye; nodes ke beech |
| **Expert parallel (EP)** | MoE ke experts alag GPUs pe | Har MoE layer pe tokens ko unke experts tak bhejna aur wapas (all-to-all) | Bade MoE models: memory total parameters ki, compute active ki ([gsd-02](#/topic/gsd-02)) |

Sochne ka tareeka: **TP latency ke liye, PP capacity ke liye, replicas throughput ke liye**. TP do GPUs pe bandwidth bhi jod deta hai (dono apne hisse ke weights parallel padhte hain), toh decode tez; par har layer pe sync, isliye nodes ke beech (slow network) TP bura idea hai. PP mein ek request ek stage se doosre stage jaata hai, toh pipeline bhari rakhne ke liye kai requests (micro-batches) saath chahiye; per-request latency nahi ghatti. Aam production shape: ek node ke andar TP, zaroorat ho toh nodes ke beech PP, aur upar se replicas.

### MoE serving: experts ka load balance

MoE model mein har token ke liye router kuch experts chunta hai ([gsd-02](#/topic/gsd-02): memory total parameters ki, compute active ki). Expert parallel mein experts alag GPUs pe hain, toh do nayi problems aati hain:

- **Communication**: har MoE layer pe tokens apne experts wale GPU tak jaate hain aur result wapas aata hai (all-to-all). Isliye EP bhi tez interconnect maangta hai, aur chhote batch pe ye overhead bhaari padta hai.
- **Load imbalance**: router har expert ko barabar tokens nahi deta. Kisi batch mein ek "hot" expert ke GPU pe zyada tokens aaye toh baaki GPUs uska intezaar karte hain: poora step sabse busy GPU jitna lamba. Isliye kuch engines popular experts ki copies rakhte hain ya experts ko GPUs pe dobara baant dete hain.

Interview mein bas itna kaafi: "MoE = kam FLOPs per token, par poori memory, plus all-to-all communication aur expert load balance ka extra kaam."

### Disaggregated prefill aur decode

Chunked prefill ek GPU pe prefill aur decode ko milata hai. Doosra raasta ulta hai: unhe **alag GPUs** pe chalao.

```mermaid
flowchart LR
    R["router"] --> PF["prefill pool: compute-bound, sized for TTFT"]
    PF -->|"KV cache transfer"| DC["decode pool: bandwidth-bound, sized for TPOT"]
    DC --> S["token stream to user"]
```

- Prefill compute-bound hai, decode bandwidth-bound: ek hi GPU pe dono ek doosre ko rokte hain (lamba prefill decode ko atkata hai, decode batch prefill ka compute leta hai).
- Alag pools har phase ko apne SLO ke liye size karne dete hain: prefill pool **TTFT** ke liye, decode pool **TPOT** ke liye. Decode ko latest GPU ke FLOPs ki zaroorat bhi nahi, toh woh sasta hardware ho sakta hai.
- Keemat: prompt ka poora KV cache prefill GPU se decode GPU tak network pe jaata hai. Ye tabhi chalta hai jab interconnect tez ho; aur system complex hai (do pools, KV transfer, routing). Chhote deployments pe chunked prefill kaafi hai; bade, SLO-tight fleets disaggregation ki taraf jaate hain.

::: note
**Current as of Dec 2026** (docs/ai-facts.md V27, V28, S23, S24, S18): **Megatron-LM** (2019): intra-layer (tensor) model parallelism, pipeline ke saath "orthogonal and complimentary"; serving mein TP = ek node ke GPUs mein har layer baanto (NVLink chahiye). **GPipe** (2018): layers ke groups alag accelerators pe, micro-batches ke saath pipelining. **DistServe** (OSDI 2024): prefill aur decode alag GPUs pe, TTFT aur TPOT ke liye alag sizing: "7.4x more requests or 12.6x tighter SLO". **Splitwise** (2023): token generation ko latest GPUs ki compute nahi chahiye; KV state back-plane pe move: "1.4x higher throughput at 20% lower cost". MoE example: gpt-oss-120b, 117B total / 5.1B active, 128 experts mein se 4 per token.
:::

## Engines aur orchestration

Do layers alag samjho:

- **Inference engine** ek replica chalata hai: model load, kernels (FlashAttention, quantised matmuls), KV cache manager (paged), scheduler (continuous batching, chunked prefill, prefix caching), speculative decoding, TP/PP, aur ek HTTP server jo aam taur pe **OpenAI-compatible** endpoint deta hai (taaki tumhara app aur gateway same shape bolein, [gsd-d05](#/topic/gsd-d05)).
- **Orchestration layer** kai replicas ke upar: routing (sirf round-robin nahi, **KV/prefix-aware**: jis replica ke cache mein prompt ka prefix hai wahan bhejo), autoscaling, disaggregated prefill/decode pools, multi-tier KV caching (GPU → CPU memory → disk), aur Kubernetes integration ([misc-07](#/topic/misc-07)).

Ek aur engine feature jo interview mein aata hai: **structured output / constrained decoding**. API pe JSON schema mode ([aie-05](#/topic/aie-05)) ke peeche yahi hai: engine JSON schema ya grammar ko ek state machine mein badalta hai, aur har decode step pe un tokens ke logits ko mask kar deta hai jo us state mein valid nahi (jaise `{"amount":` ke baad sirf number shuru karne wale tokens). Model ka output syntax ke hisaab se valid rehta hai, par **meaning** ka guarantee nahi: values galat ho sakti hain, toh validation phir bhi ([aie-05](#/topic/aie-05)). Naive masking har step pe poore vocabulary pe chalti hai, isliye engines state machine ko pehle se compile aur compress karte hain; jahan schema ek hi raasta chhodta hai (jaise fixed keys) wahan kai tokens ek saath likhe ja sakte hain.

Laptop ya ek machine pe local inference ke liye alag duniya: llama.cpp (GGUF files, CPU/GPU, memory-mapped weights), aur uske upar Ollama jaise wrappers. Development aur offline use ke liye badhiya, high-concurrency production serving ke liye nahi.

Choose karte waqt kya poochho: kya engine tumhara model aur quantization format support karta hai (aur tumhara GPU)? Structured output, tool calling, multi-LoRA, speculative decoding chahiye? Metrics kya expose karta hai (queue length, KV usage, TTFT/TPOT)? Licence kya hai? Aur upgrade cadence: ye projects har kuch hafte release karte hain, toh version pin karo aur upgrade se pehle apna load test aur eval dobara chalao.

::: note
**Current as of Dec 2026** (docs/ai-facts.md S28, S29, V48, V49, V50): Engines: **vLLM** v0.35.0 (8 Dec 2026, Apache-2.0, abhi bhi 0.x), **SGLang v1.0.0** (4 Dec 2026, Apache-2.0, TPU7x pe bhi), **TensorRT-LLM** v1.3.0 (20 Nov 2026; Apache-2.0, kuch kernel directories NVIDIA licence pe). **Hugging Face TGI maintenance mode mein aur repo archived** (last release v3.3.7, Dec 2025); HF khud vLLM, SGLang, llama.cpp, MLX recommend karta hai. Orchestration: **NVIDIA Dynamo** v1.8.0, "the orchestration layer above inference engines" (disaggregated prefill/decode, KV-aware routing, multi-tier KV caching, autoscaling); **llm-d** v1.1.0, Kubernetes-native, CNCF sandbox project; README "3x higher output throughput and 2x faster TTFT with prefix-cache-aware routing vs round-robin" claim karta hai (ek partner benchmark). **KServe** v0.21.0, **vLLM production-stack** 0.1.14. Local: **llama.cpp v1.2.0** (ab semver releases, `llama-server` OpenAI- aur Anthropic-style endpoints), **Ollama** v0.40.24, LM Studio ab "LM Studio Bionic" (MLX aur llama.cpp under the hood).
:::

## Serving metrics aur load test

Roofline aur gsd-02 ka estimator **upper bound** dete hain. Asli capacity number load test se aata hai, aur production mein wahi metrics dashboards pe chahiye. Engine aur orchestration layer ye sab expose karte hain; kya dekhna hai:

| Metric | Kya batata hai | Kab chinta |
|---|---|---|
| TTFT p50 / p95 / p99 | Queue + prefill: user ko pehla token kab | Queue badh rahi, ya lambe prompts bina chunked prefill |
| TPOT / inter-token latency p95 | Ek iteration ka time: stream kitni smooth | Batch SLO se bada, prefill interference |
| Output tokens/s per replica (aggregate) | Asli throughput | Load-tested capacity se kam: batch chhota kyun? |
| Waiting requests (queue depth) | Capacity se zyada load | Lagataar badh rahi = scale-out |
| KV cache usage %, preemptions | Memory pressure | 90% ke paas, ya preemptions shuru |
| Prefix cache hit rate | Prompt layout aur routing sahi hai ya nahi | Gira = kisi ne prompt ke shuru mein dynamic cheez daali |
| Speculative acceptance rate | Draft kitna kaam ka | Gira = draft is traffic pe bekaar, gain negative ho sakta hai |
| Errors, timeouts, client cancels | User ka asli dard | Cancel ke baad bhi generation chal rahi? (abort upstream, [aie-20](#/topic/aie-20)) |

**Load test kaise karo** (ek replica pe, phir fleet pe):

1. **Asli request shape**: production (ya expected) prompts ki length distribution aur output lengths, sirf ek fixed "2,000 in / 300 out" nahi. Shared prefix ka hissa bhi asli rakho, warna prefix caching ka fayda galat dikhega.
2. **Arrivals realistic**: requests random (Poisson-jaise) gaps pe bhejo, ek saath burst mein nahi; MLPerf ke server scenarios bhi yahi karte hain.
3. **Load dheere badhao** (req/s ya concurrency), har level pe TTFT aur TPOT ka p95/p99 likho.
4. **Capacity = sabse zyada req/s jahan SLO abhi bhi pass hai** (jaise TTFT p95 ≤ 2 s, TPOT p95 ≤ 40 ms). Usse aage throughput thoda badhta hai par latency bina limit ke: queue phatne lagti hai.
5. Is number ko [gsd-02](#/topic/gsd-02) ke recipe mein daalo (busy replicas = peak req/s / per-replica capacity, plus 30% headroom), aur har engine upgrade, model change ya quantization change pe test dobara.

## Autoscaling aur cold start

### Kis metric pe scale karein

Web service CPU pe scale hoti hai. LLM replica pe CPU kuch nahi batata, aur "GPU utilisation" wala common metric bhi dhoka deta hai: woh sirf ye batata hai ki koi kernel chal raha tha ya nahi, ye nahi ki bandwidth ya compute kitna bhara. Ek replica batch 4 pe bhi "100% busy" dikh sakta hai. Behtar signals, jo engine khud expose karte hain:

- **Queue depth / waiting requests**: sabse seedha leading indicator. Queue badh rahi = capacity kam.
- **KV cache usage %**: 90% ke paas = jaldi preemptions shuru.
- **TTFT aur TPOT p95** (SLO ke against): user ka asli experience, par lagging.
- **Tokens/s per replica** vs us replica ki load-tested capacity ([gsd-02](#/topic/gsd-02) ka method).

Scale-in dheere karo (ek running stream ko beech mein mat kaato: drain, phir hatao), aur HA ke liye minimum 2 replicas.

### Cold start: naya replica kitni der mein

Naye replica ka time: container schedule aur start + **weights GPU tak laana** (weights size / read bandwidth) + engine warm-up. Weights hi aksar sabse bada aur sabse variable hissa hai. Neeche har number ek **assumption** hai (container 40 s, warm-up 30 s, object store 10 Gbit/s, NVMe 3 GB/s, host RAM 10 GB/s; naya GPU node 5 minute): apne stack pe napo. Doosra table: load har minute 5% ya 20% badh raha hai, toh replicas ko kitne utilisation pe scale-out shuru karna chahiye taaki naya replica 90% saturation se **pehle** ready ho (`trigger = 0.9 / (1 + growth)^(minutes)`):

```java run
import java.util.*;

public class Main {
    // Every number here is an assumption for illustration; measure your own stack.
    static final double CONTAINER_S = 40;   // schedule the pod, pull the (cached) image, start the process
    static final double WARMUP_S = 30;      // engine start-up after the weights are in GPU memory (assumption)
    static final double NEW_NODE_S = 300;   // no free GPU node: the cloud must provision one first (assumption)

    record Source(String name, double gbPerSecond) {}
    record Weights(String name, double gb) {}

    public static void main(String[] args) {
        List<Source> sources = List.of(new Source("object store, 10 Gbit/s", 1.25),
                new Source("local NVMe", 3.0), new Source("host RAM cache", 10.0));
        List<Weights> models = List.of(new Weights("8B BF16", 16), new Weights("70B FP8", 70), new Weights("70B BF16", 140));

        System.out.println("cold start = container + weights / read bandwidth + warm-up (seconds)");
        System.out.printf("%-10s", "weights");
        for (Source s : sources) System.out.printf("%25s", s.name());
        System.out.println();
        Map<String, Double> coldStart = new LinkedHashMap<>();
        for (Weights m : models) {
            System.out.printf(Locale.ROOT, "%-10s", m.name());
            for (Source s : sources) {
                double t = CONTAINER_S + m.gb() / s.gbPerSecond() + WARMUP_S;
                coldStart.put(m.name() + " / " + s.name(), t);
                System.out.printf(Locale.ROOT, "%25.0f", t);
            }
            System.out.println();
        }

        // Scale-out must start early enough that the new replica is ready before the old ones saturate.
        // Load grows g per minute; ready in T minutes; saturation at 90% busy => trigger at 0.9 / (1 + g)^T.
        System.out.println();
        System.out.println("scale-out trigger (utilisation) so a new replica is ready before 90% busy");
        System.out.println("replica                                    ready in   load +5%/min   load +20%/min");
        Map<String, Double> cases = new LinkedHashMap<>();
        cases.put("8B BF16, warm node, local NVMe", coldStart.get("8B BF16 / local NVMe"));
        cases.put("70B FP8, warm node, local NVMe", coldStart.get("70B FP8 / local NVMe"));
        cases.put("70B FP8, warm node, object store", coldStart.get("70B FP8 / object store, 10 Gbit/s"));
        cases.put("70B FP8, new GPU node, object store", coldStart.get("70B FP8 / object store, 10 Gbit/s") + NEW_NODE_S);
        for (Map.Entry<String, Double> c : cases.entrySet()) {
            double minutes = c.getValue() / 60;
            System.out.printf(Locale.ROOT, "%-40s %7.0f s %13.0f%% %14.0f%%%n", c.getKey(), c.getValue(),
                    100 * 0.9 / Math.pow(1.05, minutes), 100 * 0.9 / Math.pow(1.20, minutes));
        }
    }
}
```

```output
cold start = container + weights / read bandwidth + warm-up (seconds)
weights     object store, 10 Gbit/s               local NVMe           host RAM cache
8B BF16                          83                       75                       72
70B FP8                         126                       93                       77
70B BF16                        182                      117                       84

scale-out trigger (utilisation) so a new replica is ready before 90% busy
replica                                    ready in   load +5%/min   load +20%/min
8B BF16, warm node, local NVMe                75 s            85%             72%
70B FP8, warm node, local NVMe                93 s            83%             68%
70B FP8, warm node, object store             126 s            81%             61%
70B FP8, new GPU node, object store          426 s            64%             25%
```

- 8B model chhota hai, toh container aur warm-up hi zyaadatar time hain; 70B BF16 (140 GB) object store se 112 s sirf weights ka.
- Weights local NVMe ya host RAM pe pehle se rakho (ya node ke saath cache karo), toh 70B FP8 126 s se 77–93 s.
- **Sabse bada jhatka: GPU node hi nahi hai.** Naya node maangna pade toh 7 minute, aur 20%/min ke ramp pe scale-out ko 25% utilisation pe hi trigger karna padega: matlab practically pehle se capacity. GPUs ki availability bhi guaranteed nahi.
- Isliye LLM fleets mein: **warm pool** (khaali par chalu replicas ya kam se kam ready nodes), scale on queue/KV (leading), scale-to-zero sirf internal ya batch workloads ke liye jahan minute ka cold start chalta hai, aur predictable peaks (salary day, shaam) ke liye **scheduled scaling**. Aur overload pe [gsd-01](#/topic/gsd-01) ki degradation ladder: chhota model, chhota jawab, queue, ya hosted API pe spill-over.

::: interview
"Hamara self-hosted 70B model peak pe 429s aur 10-second TTFT de raha hai. Autoscaling laga hai phir bhi. Kya dekhoge?" Strong answer: "Pehle autoscaler ka signal: agar woh GPU utilisation pe hai toh woh bekaar hai, kyunki chhote batch pe bhi GPU 'busy' dikhta hai; queue depth aur KV usage pe scale karna chahiye. Phir cold start napunga: weights kahan se load ho rahe hain, aur kya naya GPU node maangna pad raha hai. Agar ready hone mein 5–7 minute lagte hain toh trigger bahut der se hai: warm pool aur predictable peaks ke liye scheduled scale-up. Engine side: KV cache full hone se preemption to nahi ho raha (metrics), chunked prefill on hai ya nahi (lambe prompts doosron ko rok rahe), aur prefix caching hit rate (system prompt shuru mein stable hai?). Aur overload pe graceful degradation: queue ke saath 429 + retry-after, chhota model ya hosted API pe spill-over."
:::

## Multi-LoRA serving

Fine-tuning ka common shape LoRA hai: base weights frozen, har task ka ek chhota adapter (do low-rank matrices) ([aie-22](#/topic/aie-22)). Serving mein do options:

- **Merge**: W + BA ek baar compute karke normal model ki tarah serve karo. Zero extra latency, par har adapter = ek poora model copy, ek alag deployment.
- **Unmerged, multi-LoRA**: ek base model GPU pe, adapters chhote hain (MBs) aur alag rakhe jaate hain. Har request batata hai kaunsa adapter; special kernels ek hi batch mein **alag-alag adapters** wale requests chala lete hain. 100 tenants ke 100 adapters = ek base model + 100 chhoti files, ek fleet.

Isliye "har customer ke liye fine-tuned model" ka cost GPU fleet ka 100x nahi hota, agar unmerged serving use karo. Keemat: adapter ka chhota extra compute per token, ek batch mein kitne adapters (aur kitna rank) ki limit, aur adapter management (versioning, kaun sa tenant kaunsa adapter, eval per adapter). Security: runtime pe adapters load karne wala endpoint sirf trusted, isolated environment mein khulna chahiye: adapter bhi model ka code-jaisa hissa hai.

::: note
**Current as of Dec 2026** (docs/ai-facts.md V2, V30, V31, V51): LoRA paper khud kehta hai ki merged weights ke saath "it is not straightforward to batch inputs to different tasks with different A and B in a single forward pass"; GPT-3 175B pe 100 adapters = "350GB + 35MB * 100 ≈ 354GB" vs 100 full copies ≈ 35TB. **S-LoRA** (2023): "thousands of LoRA adapters on a single GPU", adapters host memory mein, "Unified Paging" adapter weights aur KV cache ke liye, HF PEFT / naive vLLM LoRA se "up to 4 times" throughput. **Punica** (2023): ek CUDA kernel jo alag LoRA models ke operations batch karta hai, "12x higher throughput", "2ms latency per token" extra. **vLLM**: `vllm serve <base> --enable-lora --lora-modules name=path`, adapter request ke `model` field se chuna jaata hai; knobs `max_loras`, `max_lora_rank`, `max_cpu_loras`; runtime loading (`/v1/load_lora_adapter`) sirf `VLLM_ALLOW_RUNTIME_LORA_UPDATING=True` ke saath, aur docs warn karte hain: "should not be used in production unless it is an isolated, fully trusted environment".
:::

## Self-host vs API: ek worked example

Poora method [gsd-02](#/topic/gsd-02) mein hai (aur decision ke non-cost reasons [aie-03](#/topic/aie-03) mein). Yahan sirf ek example, gsd-02 ke hi numbers se, taaki mechanisms aur maths jud jaayein. Reference request: 2,000 input / 300 output tokens, TPOT ≤ 40 ms, illustrative GPU at $6 per GPU-hour, 50% of peak bandwidth aur FLOPS:

```text
8B BF16, one GPU per replica (gsd-02 estimator)
  weights 16 GB, KV 128 KiB per token -> 198 sequences fit; TPOT <= 40 ms caps the batch at 180
  decode at batch 180 ~ 4,519 tokens/s; prefill 2,000 tokens ~ 0.064 s
  GPU-seconds per request = 0.064 + 300 / 4,519 = 0.1304
  cost per request at 100% busy = 0.1304 x $6 / 3,600 = $0.000217 -> / 2,300 tokens = $0.094 per M tokens
  at 30% average utilisation (sized for a 3x peak)    = $0.315 per M tokens
  illustrative small API ($0.20 in / $1.00 out)       = $0.304 per M tokens blended -> break-even ~31% utilisation
```

Is chapter ke mechanisms is hisaab mein kahan hain:

- **Continuous batching + PagedAttention** hi "batch 180" ko possible banate hain. Static batching aur worst-case reservation pe batch kuch dozen hota, aur GPU-seconds per request kai guna.
- **Prefix caching**: agar 2,000 mein se 1,500 tokens shared system prompt hain, prefill ka zyaadatar hissa skip; TTFT aur GPU-seconds dono kam.
- **Quantization**: 70B pe FP8 ne gsd-02 mein GPUs aadhe kiye (50 req/s pe 56 se 28), quality eval pass ho toh.
- **Speculative decoding**: low traffic ke ghanton mein per-user speed badhata hai; peak pe (bada batch) kam.
- **Utilisation**: GPU ka bill har ghante; autoscaling aur warm pool ka balance hi decide karta hai ki average 30% hai ya 60%. 100% se 10% pe per-token cost 10x.

Conclusion jo gsd-02 ne nikaala, wahi: small hosted API ke against self-hosting ka cost argument kamzor hai; bade model (70B FP8) ka mid-tier API ke against GPU-cost break-even kam utilisation pe aata hai, par ops, on-call, HA aur **quality eval** alag se. Self-host ka asli reason aksar data control, fine-tuned adapters, ya latency control hota hai.

::: note
**Current as of Dec 2026** (docs/ai-facts.md S9, S11, S31, S32): Illustrative $6 per GPU-hour ke peeche: AWS on-demand (US East) H100 ~$6.88 per GPU-hour, H200 ~$7.91, B200 ~$14.24; CoreWeave H100 ~$8.07, Lambda H100 $4.59: same GPU pe clouds ke beech ~2x farak. MLPerf ke latency bounds achhe default SLOs hain (99th percentile, TTFT / TPOT): Llama3.1-8B 2,000 / 100 ms (conversational) aur 500 / 30 ms (interactive), Llama2-70B 2,000 / 200 aur 450 / 40. MLPerf v6.1 ke per-GPU throughput (jaise Llama2-70B 8x B200 ≈ 12,800 tokens/s per GPU) bahut saare streams ka aggregate hai, ek user ki speed nahi.
:::

## Interview traps: "kya hoga?"

Pehle khud socho, phir answer.

### Trap 1: "GPU 100% busy hai, toh capacity full"

Dashboard pe GPU utilisation 100% hai, team kehti hai "aur GPUs chahiye". Kya check karoge?

**Answer**: Common "GPU utilisation" metric sirf batata hai ki kernel chal raha tha, ye nahi ki bandwidth ya compute kitna use hua. Batch 4 pe bhi 100% dikh sakta hai, jabki roofline ke hisaab se batch kai guna badh sakta hai. Asli signals: batch size, KV cache usage, queue depth, tokens/s per replica vs load-tested capacity, aur TTFT/TPOT p95. Pehle dekho batch chhota kyun hai (static batching? KV fragmentation? `max_tokens` bahut bada reserve?).

### Trap 2: "batch badhao, sab tez hoga"

Throughput badhane ke liye max batch 64 se 256 kar diya. Users shikayat karte hain ki stream slow ho gayi. Kyun?

**Answer**: Batch weights ka kharcha baant deta hai, toh **aggregate** tokens/s badhta hai, par har step mein har sequence ka KV padhna padta hai, toh step lamba aur **per-user** speed kam. Batch ko TPOT SLO se bandho, sirf memory se nahi; latency-sensitive aur batch traffic ko alag pools ya priorities do.

### Trap 3: prompt ke shuru mein timestamp

Self-hosted RAG mein prefix caching on hai, par hit rate ~0%. System prompt 1,500 tokens ka same hai. Kya ho sakta hai?

**Answer**: Prompt ke shuru mein kuch dynamic hai: date/time, request id, user ka naam, ya documents ka random order. Block hash parent chain pe hai, toh pehle block ka farak aage ke saare blocks ko miss kara deta hai. Stable content pehle, dynamic end mein. Aur multi-replica pe prefix-aware routing, warna same prefix alag replicas pe bikhar jaata hai.

### Trap 4: "INT4 kar diya, memory aadhi se bhi kam, ship"

Team ne 70B model ko simple per-tensor INT4 mein convert kiya, ek-do sample prompts theek lage, deploy. Kya risk hai?

**Answer**: Outliers: per-tensor scale ek bade value se bigadta hai aur chhote weights 0 pe round ho jaate hain (demo mein 256 mein se 245). Per-group scales ya GPTQ/AWQ jaise methods use karo, aur **apne eval set** pe compare karo (Hinglish, maths, lambe context alag se). Hardware bhi dekho: format ke kernels nahi hain toh memory bachegi par speed nahi.

### Trap 5: speculative decoding se 3x, hamesha

Benchmark mein speculative decoding ne 3x diya. Peak traffic pe production mein lagbhag kuch farak nahi. Kyun?

**Answer**: Speedup memory-bound regime ka hai: chhote batch pe extra tokens verify karna free hai. Peak pe batch bada, decode compute ki taraf, toh verify ka kharcha asli aur gain chhota (EAGLE-3 ka khud ka number batch 64 pe 1.38x). Aur acceptance rate workload pe depend karta hai. Low-QPS ya latency-critical traffic pe on rakho, apne traffic pe α aur speedup napo.

### Trap 6: tensor parallel across nodes

"70B ek node mein nahi aaya, TP = 16 kar do, do nodes pe." Kya problem hai?

**Answer**: TP har layer ke baad all-reduce karta hai: ise ek node ke andar tez interconnect (NVLink) chahiye. Nodes ke beech network pe har layer ka sync per-token latency maar dega. Pehle quantization (FP8 pe 70B ek node mein aaram se), phir node ke andar TP aur nodes ke beech PP, aur throughput ke liye replicas.

### Trap 7: autoscaling scale-to-zero on GPU utilisation

LLM service ko CPU-style autoscaling di: GPU utilisation 80% pe scale-out, raat ko zero replicas. Subah pehle users ko kya milega?

**Answer**: Cold start: naya GPU node + weights load + warm-up = minutes (demo mein 7 min tak). Pehle users ko timeouts. Aur GPU utilisation lagging aur misleading signal hai. Queue depth / KV usage pe scale karo, warm pool rakho, predictable peaks ke liye scheduled scaling, aur user-facing service ko zero tak mat le jao.

### Trap 8: "PagedAttention hai, memory ki chinta khatam"

"vLLM use kar rahe hain, KV memory waste nahi hota, toh 128k context wale requests bhi aaram se." Kya chhoota?

**Answer**: PagedAttention waste kam karta hai, KV ka size nahi. 70B pe 32k context ka ek sequence ~10 GiB KV hai ([gsd-02](#/topic/gsd-02)); 128k pe chaar guna. Lambe contexts concurrency khaate hain, aur memory khatam hone pe preemption (recompute) latency uchhaalta hai. Lambe-context traffic ke liye alag pool, KV quantization (FP8), `max_model_len` ki limit, aur admission headroom.

### Trap 9: load test ek hi prompt pe

"Humne ek 500-token prompt 1,000 baar bheja, replica ne 40 req/s sambhale, toh production ke liye 40 req/s per replica." Kya galat hai?

**Answer**: Same prompt baar-baar = prefix cache pe ~100% hit, prefill lagbhag free, aur saare outputs ek jaise lambe. Production mein prompt lengths ka distribution, lambe outputs aur cache misses hote hain, toh asli capacity kaafi kam ho sakti hai. Load test asli length distribution, realistic shared-prefix share aur random arrivals ke saath karo, aur capacity woh req/s lo jahan TTFT/TPOT p95 SLO ke andar hain.

## Quick recap

- GPU = capacity (kya fit hoga), bandwidth (decode speed), FLOPS (prefill speed). Roofline: intensity < ~300 FLOPs/byte = memory-bound. Batch 1 decode ~1 FLOP/byte (0.3% peak); 1 se 256 tokens ka matmul lagbhag same time: batching ka "free lunch". Batching weights ka kharcha baant deta hai, KV ka nahi.
- FlashAttention: exact attention, tiles mein, HBM traffic kam.
- Engine loop: har iteration pe KV jagah, admission, ek pass (prefill chunks + decode tokens), stream, free. TTFT = queue + prefill, TPOT = iteration time.
- PagedAttention: fixed-size KV blocks + block table, lazy allocation, sharing; demo mein contiguous ke 55% vs 98% memory use, 2x batch. Keemat: preemption (recompute), admission headroom se control.
- Continuous batching: batch har iteration pe; demo mein throughput 1.98 → 3.47 tokens/step, average wait 18 → 2.3 steps. Batch ki limit memory aur TPOT SLO.
- Chunked prefill: lamba prefill tukdon mein, decode ke saath; token budget = TPOT vs TTFT trade-off. Prefix caching: chained block hashes; ek token ka farak aage sab miss; dynamic content end mein; per-tenant salt; prefix-aware routing.
- Quantization: weights-only (GPTQ, AWQ, GGUF), W8A8/FP8 (SmoothQuant), KV (FP8, KIVI). Outliers per-tensor scale bigaadte hain; per-group scales (4-bit ≈ 4.5–5 bits/weight). Hamesha apne evals pe.
- Speculative decoding: draft γ tokens, target ek pass mein verify, rule min(1, p/q) + residual resample = lossless. Tokens per pass = (1 − α^(γ+1)) / (1 − α); speedup low batch pe, high batch pe ghatta hai.
- Parallelism: replicas (throughput), TP (node ke andar, latency), PP (nodes ke beech, capacity), EP (MoE). Disaggregation: prefill pool TTFT ke liye, decode pool TPOT ke liye, KV transfer ki keemat.
- Engine (ek replica: kernels, KV, scheduler) vs orchestration (routing, autoscaling, disaggregation). Versions note box mein; pin karo, upgrade pe load test + eval.
- Autoscaling: queue depth, KV usage, TTFT/TPOT p95 pe; GPU util pe nahi. Cold start = container + weights / bandwidth + warm-up; naya GPU node minutes. Warm pool, scheduled scaling, degradation ladder.
- Multi-LoRA: ek base + kai unmerged adapters ek batch mein; merge = zero latency par alag deployment. Self-host vs API ka maths [gsd-02](#/topic/gsd-02) mein; utilisation sab kuch hai.

::: card
@q Serving ke liye GPU ke kaunse teen numbers matter karte hain, aur har ek kya decide karta hai?
@a HBM capacity: weights fit honge ya nahi, aur bachi memory mein KV cache, yaani kitne sequences ek saath. HBM bandwidth: decode speed, kyunki har token pe weights aur KV padhne padte hain. FLOPS (dense): prefill speed aur bade batch pe decode. Kuch upgrades (jaise H100 → H200) sirf memory aur bandwidth badhate hain, FLOPS nahi: decode-heavy workload ko fayda, prefill ko nahi.
:::

::: card
@q Roofline model kya hai, aur decode memory-bound kyun hai?
@a Arithmetic intensity = FLOPs / bytes padhe. GPU ka ridge = peak FLOPS / bandwidth (illustrative ~300 FLOPs/byte). Intensity ridge se kam = memory-bound, zyada = compute-bound. Decode mein batch 1 pe ek matmul har weight ke liye sirf ek multiply-add karta hai: ~1 FLOP per byte, yaani peak ka ~0.3%. Prefill hazaaron tokens saath karta hai, isliye compute-bound.
:::

::: card
@q Batch badhane se decode mein kya sasta hota hai aur kya nahi?
@a Weights har step ek baar padhe jaate hain aur batch ke saare sequences share karte hain, toh weights ka kharcha bant jaata hai: 1 se 256 tokens ka matmul lagbhag same time. Par har sequence apna KV cache padhta hai, jo share nahi hota, toh KV ka kharcha batch ke saath badhta hai. Isliye aggregate throughput badhta hai, per-user speed girti hai.
:::

::: card
@q FlashAttention kya karta hai, aur kya ye approximation hai?
@a Attention ko tiles mein todta hai jo on-chip SRAM mein fit hon, softmax tile-by-tile chalata hai, aur bada tokens × tokens score matrix HBM mein kabhi likhta nahi. HBM reads/writes kam, FLOPs utne hi. Result exact hai, approximation nahi. Sabak: memory-bound duniya mein "same maths, kam bytes" bhi bada optimisation hai.
:::

::: card
@q Serving engine ka scheduler loop har iteration mein kya karta hai?
@a Running sequences ke agle token ke liye KV jagah pakki karta hai (nahi toh preempt), waiting queue se naye requests admit karta hai (KV aur token budget dekh ke), ek forward pass chalata hai jisme prefill (ya uska chunk) aur running sequences ke decode tokens saath hote hain, tokens stream karta hai, aur khatam hue sequences ki memory free karta hai. TTFT = queue + prefill, TPOT = iteration ka time.
:::

::: card
@q Contiguous KV allocation mein kaunsi do fragmentation problems hain?
@a Internal: har request prompt + max_tokens ki jagah pehle se pakadta hai, output chhota nikla toh baaki jagah bekaar reserved rehti hai. External: requests alag time pe khatam hote hain, free memory tukdon mein bikhar jaati hai, kul free kaafi par koi tukda bada nahi. Demo mein sirf 55% reserved memory asli tokens ke kaam aayi aur average batch 3.4 raha.
:::

::: card
@q PagedAttention kaise kaam karta hai?
@a KV cache fixed-size blocks mein (jaise 16 tokens), har sequence ka ek block table (logical → physical block), OS virtual memory jaisa. Block tabhi milta hai jab pichhla bhar jaaye, toh waste sirf aakhri block mein; sab blocks ek size ke, toh external fragmentation nahi; same prefix wale sequences physical blocks share kar sakte hain (refcount). Demo mein memory use 55% se 98%, batch 2x.
:::

::: card
@q KV memory khatam ho jaaye toh engine kya karta hai, aur ise kaise control karte ho?
@a Kisi running request ko preempt karta hai: uske blocks free, aur woh baad mein dobara chalta hai, ya toh KV recompute karke (vLLM V1 ka default) ya CPU pe swap karke. Recompute GPU time aur us user ki latency khaata hai. Control: admission pe free blocks ka reserve (watermark), `max_model_len`/`max_tokens` limits, KV quantization, aur lambe-context traffic ka alag pool. Demo mein 10% reserve ne preemptions 50 se 2 kiye.
:::

::: card
@q Static aur continuous batching mein kya farak hai?
@a Static: batch tab tak chalta hai jab tak sabse lamba request khatam na ho; khatam hue requests ki slots khaali, naye queue mein. Continuous (Orca, iteration-level scheduling): har iteration pe khatam hue nikalte hain aur naye judte hain. Demo mein 10 requests: throughput 1.98 se 3.47 tokens/step, average wait 18 se 2.3 steps, sabse bura wait 28 se 6.
:::

::: card
@q Chunked prefill kya problem solve karta hai, aur token budget ka trade-off kya hai?
@a Lamba prefill (jaise 32k tokens) ek iteration mein chale toh us waqt saare running users ka agla token ruka rehta hai: TPOT ek second se upar. Chunked prefill use budget-sized tukdon mein todta hai aur har iteration mein decode tokens bhi daalta hai; memory-bound decode aur compute-bound prefill ek pass mein, weights ek baar. Chhota budget = behtar inter-token latency, bada = behtar TTFT aur throughput.
:::

::: card
@q Prefix caching kaise kaam karta hai, aur prompt design pe uska kya asar hai?
@a KV blocks ko hash se pehchaana jaata hai, aur har block ka hash parent block ke hash + apne tokens se banta hai. Naye request ke blocks ka hash cache mein mile toh wahi block reuse, prefill skip. Chain ki wajah se beech mein ek token badla toh uske baad ke saare blocks miss. Isliye stable content (system prompt, tools, documents) shuru mein, dynamic (date, user, sawaal) end mein. Multi-tenant pe per-tenant salt, taaki timing se doosre ka prompt guess na ho.
:::

::: card
@q Quantization mein kya-kya quantise ho sakta hai, aur har ek ka fayda?
@a Weights only (GPTQ, AWQ, GGUF): weights memory aur decode bytes kam, kam GPUs per replica. Weights + activations (W8A8 SmoothQuant, FP8): upar wala plus low-precision tensor cores pe tez matmuls, prefill bhi tez. KV cache (FP8, KIVI): har sequence ki memory kam, zyada sequences aur lamba context. gsd-02 mein 70B FP8 ne GPUs 56 se 28 kiye.
:::

::: card
@q Per-tensor vs per-group scales: outlier kya karta hai?
@a Symmetric quantization mein scale = max|w| / qmax. Ek bada outlier per-tensor scale ko bada kar deta hai, toh baaki chhote weights 0 pe round: demo mein int4 per-tensor pe 256 mein se 245 weights zero, 47% error. Per-group (jaise 32 weights ka ek scale) nuksaan us group tak rokta hai: 19%. Keemat: har group ka scale store hota hai, toh int4 group 32 = 4.5 bits per weight.
:::

::: card
@q GPTQ, AWQ aur SmoothQuant ek line mein kaise alag hain?
@a GPTQ: weights ek-ek karke quantise karta hai aur rounding error ko baaki weights mein adjust karta hai (approximate second-order info), post-training, 3–4 bits. AWQ: activations dekh ke ~1% salient channels pehchaanta hai aur scaling se unhe bachata hai, weight-only. SmoothQuant: activation outliers ki difficulty equivalent scaling se weights mein shift karta hai taaki W8A8 ho sake.
:::

::: card
@q Speculative decoding kaise kaam karta hai, aur ye lossless kyun hai?
@a Ek sasta draft agle γ tokens guess karta hai; target model ek hi pass mein saare positions verify karta hai. Har drafted token min(1, p/q) probability se accept; pehle reject pe max(0, p − q) se ek naya token sample; sab accept toh ek bonus token. Ye rule har token ki final probability ko exactly target ki p ke barabar rakhta hai, isliye quality same, sirf tez.
:::

::: card
@q Speculative decoding ka expected gain kaise nikalte ho, aur ye kab kaam nahi karta?
@a Tokens per target pass = (1 − α^(γ+1)) / (1 − α), α = acceptance rate; speedup = woh / (γ × draft cost + 1). α = 0.9, γ = 4 pe ~4.1 tokens per pass. Ye maanta hai ki γ + 1 tokens verify karna 1 jitna sasta hai, jo sirf memory-bound (chhota batch) pe sach hai. Bade batch pe gain ghatta hai (EAGLE-3: batch 64 pe 1.38x), aur kharab draft (α kam) pe bada γ ulta nuksaan.
:::

::: card
@q Tensor, pipeline, expert aur data parallelism kab use karte ho?
@a Data parallel = replicas, throughput aur HA ke liye. Tensor parallel = har layer GPUs mein baanto, har layer ke baad all-reduce: ek node ke andar NVLink pe, jab model ek GPU mein na aaye ya per-user speed chahiye. Pipeline parallel = layers ke groups alag GPUs/nodes pe, nodes ke beech, capacity ke liye. Expert parallel = MoE ke experts alag GPUs pe, tokens all-to-all se apne experts tak.
:::

::: card
@q Disaggregated prefill/decode kya hai, aur kab worth it hai?
@a Prefill (compute-bound) aur decode (bandwidth-bound) alag GPU pools pe: prefill pool TTFT ke liye sized, decode pool TPOT ke liye, aur dono ek doosre ko rokte nahi. Prompt ka KV cache prefill GPU se decode GPU tak transfer hota hai, toh tez interconnect aur zyada complexity chahiye. Bade, SLO-tight fleets ke liye; chhote deployments pe chunked prefill kaafi.
:::

::: card
@q LLM replicas ko autoscale kis metric pe karte ho, aur cold start ka kya karte ho?
@a Queue depth (leading), KV cache usage, aur TTFT/TPOT p95 vs SLO; GPU utilisation pe nahi, kyunki woh sirf "kernel chal raha tha" batata hai. Cold start = container + weights / read bandwidth + warm-up, aur naya GPU node ho toh minutes. Isliye weights local NVMe/RAM pe cache, warm pool, predictable peaks pe scheduled scaling, user-facing service scale-to-zero nahi, aur overload pe degradation ladder.
:::

::: card
@q Multi-LoRA serving kya hai, aur merged adapter se kab behtar hai?
@a Ek base model GPU pe, kai chhote LoRA adapters unmerged; har request apna adapter chunta hai, aur special kernels ek batch mein alag-alag adapters chala lete hain. Kai tenants/tasks ke liye ek fleet, adapter MBs ke. Merge (W + BA) zero extra latency deta hai par har adapter ek alag full model deployment. Bahut adapters, kam traffic each: multi-LoRA; ek adapter, bahut traffic: merge.
:::

::: quiz
@q Illustrative GPU ka ridge point ~300 FLOPs per byte hai. Batch 1 pe decode ke dauraan ek 4,096 × 4,096 BF16 projection ki arithmetic intensity kitni hai, aur iska matlab?
@options
- ~1 FLOP per byte: memory-bound, GPU peak compute ka ~0.3% use karta hai
- ~300 FLOPs per byte: GPU bilkul balanced hai
- ~4,096 FLOPs per byte: compute-bound, isliye decode slow hai
- Intensity batch pe depend nahi karti, sirf model size pe
@answer 1
@explain Ek token ke liye har weight (2 bytes) pe ek multiply-add (2 FLOPs): ~1 FLOP per byte, ridge se 300x neeche, toh GPU data ka intezaar karta hai. Batch ya prompt length badhne se intensity lagbhag tokens ke saath badhti hai, kyunki weights ek baar padhe jaate hain; isliye batching kaam karti hai.
:::

::: quiz
@q Ek team static batching (batch 8) chala rahi hai. Kuch jawab 10 tokens ke hain, kuch 800 ke. Continuous batching pe switch karne se sabse bada fayda kya hoga?
@options
- Har token ka compute sasta ho jaayega
- KV cache ka size per token aadha ho jaayega
- Khatam hue requests ki slots agle hi iteration pe naye requests ko milengi, toh throughput badhega aur queue wait ghatega
- Model ka output quality behtar hoga
@answer 3
@explain Static batch sabse lambe request jitna chalta hai: 10-token wale ki slot 790 steps khaali, aur queue wait karti hai. Iteration-level scheduling har step pe slots refill karti hai. Per-token compute, KV size aur quality waise hi rehte hain.
:::

::: quiz
@q PagedAttention seedhe kis problem ko solve karta hai?
@options
- Decode ko compute-bound bana deta hai
- KV cache ki fragmentation aur worst-case reservation, taaki memory sirf asli tokens ki lage aur batch bada ho
- Model weights ko 4-bit mein compress karta hai
- Prefill aur decode ko alag GPUs pe le jaata hai
@answer 2
@explain Fixed-size blocks, per-sequence block table aur lazy allocation se internal aur external fragmentation lagbhag khatam, plus prefix sharing. Demo mein memory use 55% se 98% aur batch 2x. Weight compression quantization hai, alag GPUs disaggregation hai, aur decode phir bhi memory-bound rehta hai.
:::

::: quiz
@q Self-hosted stack pe prefix caching on hai, par hit rate lagbhag zero hai. Har prompt is format mein hai: "Request id: <uuid>. Today: <date>." + 2,000-token stable system prompt + user ka sawaal. Sabse sahi fix?
@options
- Block size bada kar do
- Prefix caching band karke dobara on karo
- Har replica ki GPU memory badhao
- Request id aur date ko prompt ke end mein le jao, taaki stable system prompt shuru mein ho
@answer 4
@explain Block hash parent chain pe banta hai: pehle block mein uuid har request alag, toh uske baad ke saare blocks miss, chahe system prompt same ho. Stable content pehle, dynamic content end mein. Block size ya memory badhane se ye chain ka farak nahi jaata.
:::

::: quiz
@q Ek weight matrix mein ek bada outlier hai. Int4 quantization ke kaunse setup mein quality sabse zyada girne ka risk hai?
@options
- Int8 per-tensor
- Int4 with per-group scales (group 32)
- Int4 with AWQ-style salient channel protection
- Int4 with one scale for the whole tensor
@answer 4
@explain Scale = max|w| / 7, toh outlier poore tensor ka scale bada kar deta hai aur zyaadatar chhote weights 0 pe round ho jaate hain (demo mein 256 mein se 245). Per-group scales nuksaan ek group tak rokte hain, AWQ salient channels bachata hai, aur int8 mein 127 levels hain, toh nuksaan kaafi kam.
:::

::: quiz
@q Speculative decoding mein acceptance rate α = 0.8 aur draft length γ = 4 hai. Ek target pass mein expected kitne tokens milenge?
@options
- ~3.36
- 5
- ~4.0
- 0.8 × 4 = 3.2
@answer 1
@explain Formula (1 − α^(γ+1)) / (1 − α) = (1 − 0.8^5) / 0.2 = (1 − 0.32768) / 0.2 ≈ 3.36. 5 tabhi jab har draft token hamesha accept ho; 3.2 pehle reject pe rukne aur target ke apne ek token dono ko ignore karta hai.
:::

::: quiz
@q Speculative decoding ne low traffic pe 2.5x diya, par peak pe (bade batch) sirf ~1.2x. Sabse sahi wajah?
@options
- Peak pe draft model ki accuracy gir jaati hai
- Acceptance rule peak pe lossy ho jaata hai
- Bade batch pe decode memory-bound kam rehta hai, toh extra tokens verify karna free nahi; gain sikudta hai
- Bade batch pe KV cache share hone lagta hai
@answer 3
@explain Speedup is baat pe tika hai ki γ + 1 tokens verify karna ek token jitna sasta ho, jo sirf memory-bound (chhota batch) pe sach hai. Bade batch pe compute asli kharcha banta hai. Acceptance rule hamesha lossless hai, aur draft ki accuracy load pe depend nahi karti.
:::

::: quiz
@q 70B model ek 8-GPU node mein fit karna hai, aur bahut zyada throughput chahiye. Kaunsa plan sabse sensible hai?
@options
- Tensor parallel 16, do nodes ke beech
- Node ke andar TP (jitna weights + KV ke liye chahiye, jaise FP8 pe 2), aur throughput ke liye kai replicas
- Pipeline parallel har layer ke liye ek GPU
- Sirf ek replica, batch size maximum
@answer 2
@explain TP ka all-reduce har layer pe hota hai, toh use tez intra-node link pe rakho aur sirf utna jitna fit ke liye zaroori. Throughput replicas se aata hai. Nodes ke beech TP per-token latency maarta hai, har layer pe PP stage bahut bubbles aur latency deta hai, aur ek replica mein HA nahi.
:::

::: quiz
@q Self-hosted LLM service ka autoscaler GPU utilisation > 80% pe scale-out karta hai. Naya replica (naye GPU node ke saath) 7 minute mein ready hota hai. Traffic spike pe kya hoga, aur behtar kya hai?
@options
- Spike ke pehle minutes mein queue aur timeouts; queue depth / KV usage pe scale karo, warm pool rakho, aur predictable peaks pe scheduled scaling
- Kuch nahi, 80% kaafi headroom hai
- Scale-out turant hoga kyunki GPU metric real-time hai
- Problem sirf CPU ki hai, CPU pe scale karo
@answer 1
@explain GPU utilisation misleading aur lagging hai, aur 7 minute ke cold start mein tez ramp 80% se saturation tak pahunch jaata hai (demo: 20%/min pe trigger 25% chahiye tha). Leading signals (queue, KV) aur ready capacity chahiye. CPU LLM replica ka bottleneck nahi hai.
:::

::: quiz
@q Ek SaaS ke 200 customers ke apne-apne LoRA adapters hain, har customer ka traffic kam hai. Serving ka sabse cost-effective tareeka?
@options
- Har adapter ko base mein merge karke 200 alag deployments
- Har request pe adapter merge karo, phir unmerge
- Sab customers ke liye bina adapter ke base model, fine-tuning ka fayda chhod do
- Ek base model ki fleet, adapters unmerged, multi-LoRA serving se alag adapters ek hi batch mein
@answer 4
@explain Multi-LoRA ek base model ko share karta hai aur alag adapters wale requests ek batch mein chala leta hai, toh 200 kam-traffic tenants ek fleet pe. 200 merged deployments = 200 full model copies, zyaadatar khaali. Har request pe merge/unmerge bahut mehenga hai, aur adapters chhodna quality chhodna hai.
:::
