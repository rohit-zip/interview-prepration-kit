# Behavioral II: Command, Chain of Responsibility, Template Method

[Strategy, Observer aur State](#/topic/lld-09) mein tumne dekha ki behaviour ko object mein daal ke runtime pe kaise badalte hain. Is chapter ke teen patterns bhi behaviour ke baare mein hain, par har ek alag sawaal ka jawab hai:

- **Command**: ek kaam (request) ko object bana do, taaki usko queue kar sako, log kar sako, baad mein chala sako, ya undo kar sako.
- **Chain of Responsibility**: request ko handlers ki line se guzaaro, taaki bhejne wale ko pata hi na ho ki aakhir mein kaun sambhalega.
- **Template Method**: algorithm ka dhaancha (skeleton) ek jagah fix karo, aur sirf badalne wale steps subclasses bharein.

Teeno tumhare roz ke code mein pehle se hain, bas naam se nahi pehchaante. `executor.submit(task)` Command hai, Spring Security ka filter chain Chain of Responsibility hai, aur `OncePerRequestFilter` ya `AbstractList` Template Method. Interview mein naam bolna aasaan hai. Asli test ye hai ki tumhara undo/redo sahi chale, chain ke end pe request gum na ho, aur tum bata sako ki `JdbcTemplate` naam se template hai par kaam callback se karta hai.

| Pattern | Ek line mein | Machine coding mein kahan |
|---|---|---|
| Command | Request = object (data + `execute`, optional `undo`) | Undo/redo (Chess, Tic-Tac-Toe, editor), job queue (Task Scheduler), ATM transactions |
| Chain of Responsibility | Request handlers ki line se guzarti hai; koi ek sambhale ya sab process karein | ATM cash dispenser, Logger levels, approval workflows, validation pipelines |
| Template Method | Base class mein `final` skeleton, subclasses steps bharein | Game loop, data import, report generation, payment flow |

## Command: request ko object bana do

### Intent

Apne words mein: **ek request ko object mein lapet do**, jisme "kya karna hai" aur "kis data ke saath" dono ho. Phir is object ko argument ki tarah pass kar sakte ho, list mein rakh sakte ho, queue mein daal sakte ho, disk pe likh sakte ho, aur agar wo undo jaanta hai toh ulta bhi chala sakte ho.

### Problem

Text editor ka toolbar socho. "Bold" button, Ctrl+B aur menu item teeno ek hi kaam karte hain. Button ke click handler mein seedha `document.makeBold(selection)` likh diya, toh har trigger mein wahi logic copy hoga, aur undo ka koi raasta nahi, kyunki button ko yaad hi nahi ki usne kya kiya. "Last 5 actions dikhao", "ye kaam raat 2 baje chalao" jaise features ke liye bhi request ka ek record chahiye. Command pattern kehta hai: trigger (invoker) ko sirf ek `Command` object do jiska `execute()` hai. Kaam kaise hota hai, ye command aur uska receiver jaanein; invoker sirf chalata hai aur history rakhta hai.

### Structure

Paanch roles:

- **Command**: interface, `execute()` aur optional `undo()`.
- **ConcreteCommand**: ek specific request aur uska data (position, text, amount). Asli kaam receiver ko delegate karta hai.
- **Receiver**: jo sach mein kaam jaanta hai (`Document`, `Account`).
- **Invoker**: command chalata hai, history ya queue rakhta hai (`CommandManager`, toolbar button, `ExecutorService`).
- **Client**: command banata hai aur use receiver se jodta hai.

```mermaid
classDiagram
    class Command {
        <<interface>>
        +execute()
        +undo()
    }
    class CommandManager {
        -undoStack
        -redoStack
        +run(Command)
        +undo()
        +redo()
    }
    Command <|.. InsertCommand
    Command <|.. DeleteCommand
    Command <|.. MacroCommand
    MacroCommand o-- Command : steps
    CommandManager o-- Command : history
    InsertCommand --> Document
    DeleteCommand --> Document
```

### Runnable: text editor with undo/redo

```java
import java.util.*;

public class EditorCommands {
    // Receiver: does the real work, knows nothing about undo or history
    static final class Document {
        private final StringBuilder text = new StringBuilder();

        void insert(int pos, String s) { text.insert(pos, s); }

        String delete(int pos, int len) {                         // returns what it removed
            String removed = text.substring(pos, pos + len);
            text.delete(pos, pos + len);
            return removed;
        }

        @Override public String toString() { return text.toString(); }
    }

    // Command: one request as an object, carrying everything needed to run and undo it
    interface Command {
        void execute();
        void undo();
        String name();
    }

    static final class InsertCommand implements Command {
        private final Document doc;
        private final int pos;
        private final String s;

        InsertCommand(Document doc, int pos, String s) {
            this.doc = doc;
            this.pos = pos;
            this.s = s;
        }

        @Override public void execute() { doc.insert(pos, s); }
        @Override public void undo()    { doc.delete(pos, s.length()); }
        @Override public String name()  { return "insert '" + s + "'"; }
    }

    static final class DeleteCommand implements Command {
        private final Document doc;
        private final int pos, len;
        private String removed;                                   // captured in execute(), needed by undo()

        DeleteCommand(Document doc, int pos, int len) {
            this.doc = doc;
            this.pos = pos;
            this.len = len;
        }

        @Override public void execute() { removed = doc.delete(pos, len); }
        @Override public void undo()    { doc.insert(pos, removed); }
        @Override public String name()  { return "delete " + len + " chars"; }
    }

    // Macro: many commands behaving as one (a Composite of commands)
    static final class MacroCommand implements Command {
        private final String name;
        private final List<Command> steps;

        MacroCommand(String name, List<Command> steps) {
            this.name = name;
            this.steps = List.copyOf(steps);
        }

        @Override public void execute() { steps.forEach(Command::execute); }

        @Override public void undo() {
            for (int i = steps.size() - 1; i >= 0; i--) steps.get(i).undo();   // reverse order
        }

        @Override public String name() { return name; }
    }

    // Invoker: runs commands and keeps history; knows nothing about documents
    static final class CommandManager {
        private final Deque<Command> undoStack = new ArrayDeque<>();
        private final Deque<Command> redoStack = new ArrayDeque<>();
        private final int maxHistory;

        CommandManager(int maxHistory) { this.maxHistory = maxHistory; }

        void run(Command c) {
            c.execute();
            undoStack.push(c);
            if (undoStack.size() > maxHistory) undoStack.removeLast();   // forget the oldest
            redoStack.clear();                                          // a new action kills the redo branch
        }

        boolean undo() {
            Command c = undoStack.poll();
            if (c == null) return false;
            c.undo();
            redoStack.push(c);
            return true;
        }

        boolean redo() {
            Command c = redoStack.poll();
            if (c == null) return false;
            c.execute();
            undoStack.push(c);
            return true;
        }

        List<String> history() { return undoStack.stream().map(Command::name).toList(); }
    }

    public static void main(String[] args) {
        Document doc = new Document();
        CommandManager editor = new CommandManager(100);

        editor.run(new InsertCommand(doc, 0, "Hello"));
        editor.run(new InsertCommand(doc, 5, " World"));
        editor.run(new DeleteCommand(doc, 0, 6));                 // removes "Hello "
        System.out.println(doc);                                  // World

        editor.undo();
        System.out.println(doc);                                  // Hello World
        editor.undo();
        System.out.println(doc);                                  // Hello
        editor.redo();
        System.out.println(doc);                                  // Hello World

        // One user action, two edits: done and undone together
        editor.run(new MacroCommand("wrap in quotes", List.of(
                new InsertCommand(doc, 0, "\""),
                new InsertCommand(doc, 12, "\""))));
        System.out.println(doc);                                  // "Hello World"
        System.out.println("redo possible? " + editor.redo());    // false: run() cleared it
        editor.undo();
        System.out.println(doc);                                  // Hello World
        System.out.println(editor.history());                     // [insert ' World', insert 'Hello']
    }
}
```

Output:

```text
World
Hello World
Hello
Hello World
"Hello World"
redo possible? false
Hello World
[insert ' World', insert 'Hello']
```

Design ki baatein jo interviewer sunna chahta hai:

- **Undo ke liye state capture karo.** `DeleteCommand` deleted text `execute()` ke andar save karta hai, constructor mein nahi, kyunki us position pe kya hai ye execute ke time hi tay hota hai.
- **Do stacks.** Undo pe command undo stack se redo stack pe, redo pe ulta. Naya command aate hi `redoStack.clear()`, kyunki purane redo commands jis state ke liye bane the wo ab exist nahi karti (Trap 1).
- **History bounded.** `maxHistory` ke baad sabse purana command drop.
- **Macro = command of commands** (Composite, [lld-08](#/topic/lld-08)). Invoker ke liye ek action, toh ek undo mein poora macro wapas, **ulte order** mein (Trap 2).
- **Invoker ko receiver ka pata nahi.** `CommandManager` mein `Document` ka naam tak nahi; drawing canvas ke commands aayein toh bhi wahi manager chalega.

### Undo ke do tareeke

| | Inverse operation | Snapshot (Memento) |
|---|---|---|
| Kaise | Command ulta kaam karta hai: insert ka undo delete | Execute se pehle state ki copy, undo pe wahi restore |
| Memory | Kam: sirf zaroori data (deleted text) | Zyada: har command pe state ki copy |
| Kab | Har operation ka saaf inverse ho | Inverse mushkil ho (image filter, bada form), ya state chhoti ho |
| Risk | Inverse galat likha toh state dheere dheere drift | Bade objects pe memory heavy |

Paise wale systems mein "undo" purani entry mitana nahi, ek naya **compensating** command hai (refund, reversal entry), taaki audit trail bachi rahe. Distributed transactions mein Saga yahi karta hai ([HLD track](#/track/hld)).

### Commands ki queue: `Runnable` aur `Callable`

Undo Command ka sirf ek fayda hai. Doosra bada fayda: **request banane wala aur chalane wala alag ho sakte hain**, alag thread pe, alag waqt pe. Java mein ye roz hota hai. `Runnable` aur `Callable` bina undo wale command interfaces hi hain, aur `ExecutorService` invoker hai: `ThreadPoolExecutor` unhe ek `BlockingQueue<Runnable>` mein rakh ke worker threads pe chalata hai. JDK ke `Executor` interface ka signature hi `void execute(Runnable command)` hai. Thread pools ki poori kahani [mt-06](#/topic/mt-06) mein.

Neeche bank ka example. Commands immutable records hain, aur ek single-thread executor unhe FIFO order mein ek ek karke chalata hai. Worker ek hi hai, toh handler ki state pe kabhi do threads ek saath nahi aate aur lock ki zaroorat hi nahi padti (single-writer). Saath mein dekho ki command handler **event** kaise banata hai, kyunki CQRS aur event sourcing isi pe khade hain.

```java
import java.util.*;
import java.util.concurrent.*;

public class BankCommands {
    // Commands: an intent, named in the imperative. They can be rejected.
    sealed interface BankCommand permits Deposit, Withdraw {}
    record Deposit(String account, long amount) implements BankCommand {}
    record Withdraw(String account, long amount) implements BankCommand {}

    // Events: facts that already happened, named in the past tense. Never rejected, never changed.
    sealed interface BankEvent permits Deposited, Withdrawn, WithdrawalRejected {}
    record Deposited(String account, long amount) implements BankEvent {}
    record Withdrawn(String account, long amount) implements BankEvent {}
    record WithdrawalRejected(String account, long amount, String reason) implements BankEvent {}

    // Command handler: validates against current state, decides, records the event
    static final class AccountHandler {
        private final List<BankEvent> eventStore = new ArrayList<>();      // append-only log
        private final Map<String, Long> balances = new TreeMap<>();        // current state

        BankEvent handle(BankCommand cmd) {
            BankEvent event = switch (cmd) {
                case Deposit d -> {
                    if (d.amount() <= 0) throw new IllegalArgumentException("amount must be positive");
                    yield new Deposited(d.account(), d.amount());
                }
                case Withdraw w -> balances.getOrDefault(w.account(), 0L) >= w.amount()
                        ? new Withdrawn(w.account(), w.amount())
                        : new WithdrawalRejected(w.account(), w.amount(), "insufficient funds");
            };
            eventStore.add(event);
            apply(balances, event);
            return event;
        }

        static void apply(Map<String, Long> state, BankEvent e) {
            switch (e) {
                case Deposited d -> state.merge(d.account(), d.amount(), Long::sum);
                case Withdrawn w -> state.merge(w.account(), -w.amount(), Long::sum);
                case WithdrawalRejected r -> { }                   // no money moved; kept for the audit trail
            }
        }

        // Event sourcing: state = replay of all events (commands are never replayed)
        static Map<String, Long> replay(List<BankEvent> events) {
            Map<String, Long> state = new TreeMap<>();
            events.forEach(e -> apply(state, e));
            return state;
        }

        List<BankEvent> events()     { return List.copyOf(eventStore); }
        Map<String, Long> balances() { return new TreeMap<>(balances); }   // sorted snapshot
    }

    public static void main(String[] args) throws Exception {
        AccountHandler handler = new AccountHandler();
        ExecutorService queue = Executors.newSingleThreadExecutor();     // invoker: FIFO queue + one worker

        List<BankCommand> incoming = List.of(
                new Deposit("A1", 500), new Withdraw("A1", 200),
                new Withdraw("A1", 900), new Deposit("B7", 50));

        List<Future<BankEvent>> results = new ArrayList<>();
        for (BankCommand c : incoming) {
            results.add(queue.submit(() -> handler.handle(c)));          // a Callable is a command too
        }
        for (Future<BankEvent> f : results) System.out.println(f.get());
        queue.shutdown();

        System.out.println("live:     " + handler.balances());
        System.out.println("replayed: " + AccountHandler.replay(handler.events()));
    }
}
```

Output:

```text
Deposited[account=A1, amount=500]
Withdrawn[account=A1, amount=200]
WithdrawalRejected[account=A1, amount=900, reason=insufficient funds]
Deposited[account=B7, amount=50]
live:     {A1=300, B7=50}
replayed: {A1=300, B7=50}
```

- Yahan command `execute()` wali GoF shakal mein nahi, **data** (record) ki shakal mein hai, aur handler sealed `switch` se decide karta hai, jo CQRS code mein common style hai ([lld-01](#/topic/lld-01) ka sealed + `switch` rule). Pattern wahi hai: request ek object hai jo queue, log aur replay ho sakta hai.
- `queue.submit(() -> handler.handle(c))` ka lambda ek `Callable<BankEvent>` hai. `Future.get()` result ke saath happens-before bhi deta hai, isliye main thread ko worker ki likhi state sahi dikhti hai.

### Command vs Event: CQRS aur event sourcing

| | Command | Event |
|---|---|---|
| Naam | Imperative: `PlaceOrder`, `Withdraw` | Past tense: `OrderPlaced`, `Withdrawn` |
| Matlab | Intent: "ye karna chahta hoon" | Fact: "ye ho chuka hai" |
| Reject ho sakta hai? | Haan, validation fail ho toh | Nahi, ho chuka hai |
| Kitne sambhalte hain | Exactly ek handler | Zero ya zyada subscribers |
| Replay hota hai? | Nahi | Haan, state rebuild karne ke liye |

Event sourcing mein state = saare events ka replay; upar `replay()` ne wahi `{A1=300, B7=50}` banaya jo live state thi. Commands replay kyun nahi karte? Command handler mein validation aur side effects hain: replay pe email dobara jaayega, card dobara charge hoga, aur rules badal gaye hon toh aaj wahi command reject bhi ho sakta hai. Event ho chuka fact hai, uska replay deterministic hai. CQRS mein write side commands leta hai aur read side events se read models banata hai ([HLD track](#/track/hld)); Axon jaise frameworks mein `@CommandHandler` aur `@EventHandler` isi split ke naam hain.

### Command vs Strategy

Dono mein behaviour ek object mein band hai, isliye log confuse hote hain. Farak intent ka hai:

| | Strategy | Command |
|---|---|---|
| Sawaal | Ek kaam **kaise** karein | **Kya** kaam karna hai |
| Data | Context data deta hai; strategy aksar stateless | Command apna data saath le ke chalta hai |
| Lifetime | Context mein inject, baar baar call | Har request pe naya object, ek baar execute |
| Extra powers | Swap karna | Queue, log, delay, retry, undo, macro |
| Example | `PricingStrategy.price(cart)` | `new Withdraw("A1", 200)` |

Shortcut: object ko history ya queue mein rakhne ka matlab banta hai, toh Command. Wo context ka ek pluggable "tareeka" hai, toh Strategy ([lld-09](#/topic/lld-09)).

### JDK aur Spring mein

- `Runnable`, `Callable`, `TimerTask`: bina undo ke commands. `Executor.execute(Runnable command)`, `ScheduledExecutorService.schedule(command, delay, unit)`.
- `javax.swing.Action`: Swing mein button, menu item aur keyboard shortcut ek hi `Action` object share karte hain. Upar wale toolbar problem ka seedha solution.
- Spring: `TaskExecutor` aur `TaskScheduler` `Runnable` lete hain. `@Async` method ko Spring ka proxy ek task bana ke executor ko submit karta hai ([spring-16](#/topic/spring-16)), aur `@Scheduled` methods bhi `Runnable` ban ke scheduler mein register hote hain.

### Kab use karein, kab nahi

**Use karo** jab undo/redo chahiye; requests ko queue, schedule, retry ya batch karna hai; audit log ya replay chahiye; ek trigger (button, shortcut, CLI) ko alag alag actions se configure karna hai; ya kai operations ko ek unit (macro) banana hai. **Mat karo** jab kaam ek seedha method call hai, na undo, na queue, na log. Har service method ke liye `XxxCommand` class banana sirf ceremony hai; ek baar ka callback chahiye toh lambda kaafi hai.

### Pitfalls

1. **Undo ke liye state capture na karna**: deleted text save nahi kiya, toh undo ke paas wapas daalne ko kuch nahi. Isi family mein: redo clear na karna (Trap 1) aur macro ka undo seedhe order mein (Trap 2).
2. **Ek hi command object do baar run karna**: execute-time state (`removed`) overwrite ho jaati hai. Har action ka naya object.
3. **Unbounded history**: lambi session mein memory badhti hi jaati hai.
4. **Retry + non-idempotent command**: queue at-least-once deliver kare aur `Withdraw` do baar chale toh paisa do baar katega. Command mein unique id rakho, handler mein dedupe karo.
5. **Thread safety**: `CommandManager` ke stacks ek thread ke liye hain. Kai threads hon toh lock lo, ya single-thread executor se serialize karo (bank example).
6. **Command mein business rules bhar dena**: command patla rakho, rules domain object mein ([lld-01](#/topic/lld-01)).

### Machine coding mein

- **Chess / Tic-Tac-Toe** ([lld-m08](#/topic/lld-m08), [lld-m07](#/topic/lld-m07)): har chaal ek `MoveCommand` (from, to, captured piece). Undo = piece wapas aur captured piece restore. Move history bhi isi list se milti hai.
- **Task Scheduler** ([lld-m19](#/topic/lld-m19)): job = command (`Runnable` + schedule + retry policy), scheduler = invoker.
- **ATM** ([lld-m13](#/topic/lld-m13)): withdraw, deposit, balance enquiry ko `Transaction` commands banao; har ek audit log mein jaata hai.
- **Elevator** ([lld-m02](#/topic/lld-m02)): button press ek request object ban ke queue mein jaata hai, controller unhe schedule karta hai.

::: interview
"Text editor ka undo/redo design karo." Achha jawab is order mein: (1) `Command` interface with `execute`/`undo`; (2) har operation ki class jo undo ke liye zaroori state khud capture kare; (3) `CommandManager` mein do stacks, naye command pe redo clear; (4) history ki limit; (5) grouped actions ke liye macro command, undo reverse order mein; (6) jahan inverse mushkil ho wahan snapshot (Memento); (7) multi-threaded ho toh manager ko serialize karo. Phir ek chhota `main` demo chala ke dikhao.
:::

## Chain of Responsibility: request ko line se guzaaro

### Intent

Request bhejne wale ko receiver se decouple karo. Request ek **chain of handlers** mein jaati hai, aur har handler decide karta hai ki khud sambhaale ya aage bheje. Sender sirf chain ka head jaanta hai.

### Teen flavours

1. **Classic (GoF): pehla jo sambhal sake.** Wahi handle karta hai aur chain ruk jaati hai. Example: support ticket escalation, expense approval (lead, phir manager, phir director, amount ke hisaab se).
2. **Pipeline / filter: sab process karein.** Har handler request pe kuch karta hai (log, validate, enrich) aur aage bhejta hai; koi bhi beech mein rok sakta hai (short-circuit). Example: Servlet filters, Spring Security, validation pipeline.
3. **Hissa sambhalo, baaki aage.** Har handler kaam ka ek hissa karta hai aur bacha hua aage bhejta hai. Example: ATM cash dispenser.

Interview mein pehle clarify karo kaunsa flavour chahiye, kyunki code alag banta hai.

### Structure

```mermaid
classDiagram
    class SupportHandler {
        <<abstract>>
        -SupportHandler next
        +linkWith(SupportHandler) SupportHandler
        +handle(Ticket) String
        #canHandle(Ticket)*
    }
    SupportHandler <|-- FaqBot
    SupportHandler <|-- Agent
    SupportHandler <|-- Engineer
    SupportHandler <|-- IncidentManager
    Client ..> SupportHandler : sends to head
```

### Runnable 1: support ticket escalation

```java
import java.util.*;

public class SupportEscalation {
    enum Severity { LOW, MEDIUM, HIGH, CRITICAL }
    record Ticket(int id, Severity severity, String issue) {}

    // Base handler: owns the "handle it or pass it on" rule
    static abstract class SupportHandler {
        private SupportHandler next;

        SupportHandler linkWith(SupportHandler next) {            // returns next, so links read left to right
            this.next = next;
            return next;
        }

        final String handle(Ticket t) {                            // final: no subclass can skip the forwarding
            if (canHandle(t)) return name() + " resolved #" + t.id() + " (" + t.issue() + ")";
            if (next == null) throw new IllegalStateException("no handler for ticket #" + t.id());
            System.out.println("  " + name() + " passes #" + t.id() + " on");
            return next.handle(t);
        }

        protected abstract boolean canHandle(Ticket t);
        protected abstract String name();
    }

    static final class FaqBot extends SupportHandler {
        private static final Set<String> FAQ = Set.of("reset password", "download invoice");
        @Override protected boolean canHandle(Ticket t) { return FAQ.contains(t.issue()); }
        @Override protected String name() { return "FaqBot"; }
    }

    static final class Agent extends SupportHandler {
        @Override protected boolean canHandle(Ticket t) { return t.severity().compareTo(Severity.MEDIUM) <= 0; }
        @Override protected String name() { return "Agent"; }
    }

    static final class Engineer extends SupportHandler {
        @Override protected boolean canHandle(Ticket t) { return t.severity() == Severity.HIGH; }
        @Override protected String name() { return "Engineer"; }
    }

    static final class IncidentManager extends SupportHandler {   // terminal handler: accepts everything
        @Override protected boolean canHandle(Ticket t) { return true; }
        @Override protected String name() { return "IncidentManager"; }
    }

    public static void main(String[] args) {
        SupportHandler chain = new FaqBot();
        chain.linkWith(new Agent())
             .linkWith(new Engineer())
             .linkWith(new IncidentManager());

        List<Ticket> tickets = List.of(
                new Ticket(1, Severity.LOW, "reset password"),
                new Ticket(2, Severity.MEDIUM, "refund not received"),
                new Ticket(3, Severity.HIGH, "payment page 500 error"),
                new Ticket(4, Severity.CRITICAL, "all UPI payments failing"));

        for (Ticket t : tickets) System.out.println(chain.handle(t));   // the client only knows the head
    }
}
```

Output:

```text
FaqBot resolved #1 (reset password)
  FaqBot passes #2 on
Agent resolved #2 (refund not received)
  FaqBot passes #3 on
  Agent passes #3 on
Engineer resolved #3 (payment page 500 error)
  FaqBot passes #4 on
  Agent passes #4 on
  Engineer passes #4 on
IncidentManager resolved #4 (all UPI payments failing)
```

- `handle()` `final` hai: "sambhalo ya aage bhejo" ka rule base class mein ek jagah, subclasses sirf `canHandle` bharti hain. **Ye Template Method hai**, Chain of Responsibility ke andar; patterns aise hi mil ke aate hain.
- `IncidentManager` catch-all hai. Uske bina CRITICAL ticket end se gir jaata, isliye `next == null` pe exception hai (ye check na ho toh Trap 3).
- Client sirf head jaanta hai. Naya level = ek class + ek `linkWith`.

### Runnable 2: ATM cash dispenser

Har dispenser jitne notes de sakta hai deta hai, baaki amount aage bhejta hai. Do cheezein tumhe baaki candidates se alag karti hain: **limited note count**, aur **atomicity**, yaani poora amount na ban sake toh ek bhi note nahi nikalna chahiye. Isliye do phases: pehle `plan` (state nahi badalti), sab theek ho toh `commit`.

```java
import java.util.*;

public class AtmDispenser {
    // Each handler serves what it can and passes the remainder on
    static final class NoteDispenser {
        private final int note;
        private int count;
        private NoteDispenser next;

        NoteDispenser(int note, int count) {
            this.note = note;
            this.count = count;
        }

        NoteDispenser linkWith(NoteDispenser next) {
            this.next = next;
            return next;
        }

        // Phase 1: plan only, no state change. Greedy: as many big notes as possible.
        boolean plan(int amount, Map<Integer, Integer> plan) {
            int use = Math.min(amount / note, count);
            if (use > 0) plan.put(note, use);
            int rest = amount - use * note;
            if (rest == 0) return true;
            return next != null && next.plan(rest, plan);          // end of chain with money left = fail
        }

        // Phase 2: commit the plan along the same chain
        void commit(Map<Integer, Integer> plan) {
            count -= plan.getOrDefault(note, 0);
            if (next != null) next.commit(plan);
        }

        String stock() { return note + "x" + count + (next == null ? "" : " " + next.stock()); }
    }

    static final class Atm {
        private final NoteDispenser head;

        Atm(NoteDispenser head) { this.head = head; }

        synchronized Map<Integer, Integer> withdraw(int amount) {   // plan + commit as one step
            if (amount <= 0 || amount % 100 != 0) {
                throw new IllegalArgumentException("amount must be a positive multiple of 100");
            }
            Map<Integer, Integer> plan = new LinkedHashMap<>();
            if (!head.plan(amount, plan)) {
                throw new IllegalStateException("cannot dispense " + amount + " with current notes");
            }
            head.commit(plan);                                      // reached only if the full amount works
            return plan;
        }

        synchronized String stock() { return head.stock(); }
    }

    public static void main(String[] args) {
        NoteDispenser head = new NoteDispenser(2000, 2);
        head.linkWith(new NoteDispenser(500, 4))
            .linkWith(new NoteDispenser(200, 5))
            .linkWith(new NoteDispenser(100, 3));
        Atm atm = new Atm(head);

        System.out.println(atm.withdraw(4700) + " | left " + atm.stock());
        try {
            atm.withdraw(4000);                                     // only 2600 is left in the machine
        } catch (IllegalStateException e) {
            System.out.println(e.getMessage() + " | left " + atm.stock());   // nothing was taken
        }
        System.out.println(atm.withdraw(2600) + " | left " + atm.stock());
    }
}
```

Output:

```text
{2000=2, 500=1, 200=1} | left 2000x0 500x3 200x4 100x3
cannot dispense 4000 with current notes | left 2000x0 500x3 200x4 100x3
{500=3, 200=4, 100=3} | left 2000x0 500x0 200x0 100x0
```

4000 fail hua aur stock bilkul wahi raha. Naive version (seedha `count -= use` karke aage bhejna) 1500 + 800 + 300 nikal deta aur phir fail hota: notes bahar, transaction fail. `withdraw` `synchronized` hai taaki plan aur commit ke beech koi doosra thread stock na badle (check-then-act, [mt-02](#/topic/mt-02)).

::: warn
Greedy (pehle bade notes) unlimited notes ke saath Indian denominations pe theek chalta hai, par **limited** notes ke saath fail ho sakta hai. Stock 500x1, 200x3 aur 100 ka ek bhi note nahi, amount 600: greedy 500 leta hai, 100 bachta hai, fail. Jabki 200x3 se kaam ho jaata. Interview mein ye follow-up aksar aata hai.
:::

Fix: `plan` mein notes ki ginti max se 0 tak try karo (backtracking), aur plan mein entry sirf success pe daalo. Chain wahi rehti hai, sirf handler smart hota hai. Is version se wahi 600 `{200=3}` ban jaata hai (maine chala ke check kiya):

```java nocheck
boolean plan(int amount, Map<Integer, Integer> plan) {
    for (int use = Math.min(amount / note, count); use >= 0; use--) {   // try fewer notes if needed
        int rest = amount - use * note;
        if (rest == 0 || (next != null && next.plan(rest, plan))) {
            if (use > 0) plan.put(note, use);              // record only on success
            return true;
        }
    }
    return false;
}
```

### Chain kaise banayein: linked handlers vs list

| | Linked handlers (`next` field) | List + chain object |
|---|---|---|
| Aage kaun bhejta hai | Har handler khud `next.handle()` | Chain object, loop ya cursor se |
| Handler ko doosron ka pata | Haan, `next` reference | Nahi, sirf apna kaam |
| Order badalna | Wiring code badlo | List ka order badlo; Spring mein `List<Handler>` + `@Order` |
| Beech mein rukna | `next` call hi mat karo | Handler result/`boolean` lautaaye, ya chain call na kare |
| Pehle aur baad ka logic | Ho sakta hai | Cursor wale chain (`chain.doFilter`) mein natural |
| Kahan dikhta hai | GoF textbook, ATM | Servlet `FilterChain`, Spring Security, interceptors |

Machine coding mein list wala aksar zyada practical hai: handlers decoupled aur alag se testable. Spring mein `List<DiscountRule>` inject karo, saare beans `@Order`/`Ordered` ke hisaab se sorted milenge. Bina `@Order` ke order bean registration ka hota hai; us pe business logic mat tikao (Trap 5).

### Runnable 3: servlet-style filter chain

Servlet `FilterChain` ka asli model cursor wala hai: chain object ke paas filters ki list aur ek position. Har filter `chain.doFilter(req, res)` call karke aage bhejta hai, aur **uske baad** ka code response wapas aate waqt chalta hai. Ise pyaaz (onion) ki parton ki tarah socho. Tomcat ka `ApplicationFilterChain` bhi aise hi position counter rakhta hai aur end pe servlet (Spring mein `DispatcherServlet`) ko call karta hai.

```java
import java.util.*;

public class MiniFilterChain {
    record Request(String path, Map<String, String> headers) {
        Request withHeader(String k, String v) {                   // requests are immutable: copy + add
            Map<String, String> copy = new HashMap<>(headers);
            copy.put(k, v);
            return new Request(path, copy);
        }
    }

    static final class Response {
        int status = 200;
        String body = "";
    }

    interface Filter   { void doFilter(Request req, Response res, Chain chain); }
    interface Chain    { void doFilter(Request req, Response res); }
    interface Endpoint { void handle(Request req, Response res); }

    // One chain object per request: it holds a cursor, so it has state
    static final class FilterChainImpl implements Chain {
        private final List<Filter> filters;
        private final Endpoint endpoint;
        private int pos = 0;

        FilterChainImpl(List<Filter> filters, Endpoint endpoint) {
            this.filters = filters;
            this.endpoint = endpoint;
        }

        @Override public void doFilter(Request req, Response res) {
            if (pos < filters.size()) filters.get(pos++).doFilter(req, res, this);
            else endpoint.handle(req, res);                        // end of the chain: the "servlet"
        }
    }

    static final class TimingFilter implements Filter {
        @Override public void doFilter(Request req, Response res, Chain chain) {
            System.out.println("timing: start " + req.path());
            chain.doFilter(req, res);                              // lines below run on the way back
            System.out.println("timing: end, status " + res.status);
        }
    }

    static final class RequestIdFilter implements Filter {
        private int counter = 0;
        @Override public void doFilter(Request req, Response res, Chain chain) {
            chain.doFilter(req.withHeader("X-Request-Id", "req-" + (++counter)), res);   // pass a changed request
        }
    }

    static final class AuthFilter implements Filter {
        @Override public void doFilter(Request req, Response res, Chain chain) {
            if (!req.headers().containsKey("Authorization")) {
                res.status = 401;
                res.body = "login first";
                System.out.println("auth: rejected " + req.headers().get("X-Request-Id"));
                return;                                            // short-circuit: chain not called
            }
            System.out.println("auth: ok");
            chain.doFilter(req, res);
        }
    }

    public static void main(String[] args) {
        List<Filter> filters = List.of(new TimingFilter(), new RequestIdFilter(), new AuthFilter());
        Endpoint orders = (req, res) -> {
            res.body = "orders, traced as " + req.headers().get("X-Request-Id");
            System.out.println("endpoint: handled");
        };

        for (Request req : List.of(new Request("/orders", Map.of("Authorization", "Bearer t0k3n")),
                                   new Request("/orders", Map.of()))) {
            Response res = new Response();
            new FilterChainImpl(filters, orders).doFilter(req, res);   // fresh chain per request
            System.out.println("=> " + res.status + " " + res.body);
        }
    }
}
```

Output:

```text
timing: start /orders
auth: ok
endpoint: handled
timing: end, status 200
=> 200 orders, traced as req-1
timing: start /orders
auth: rejected req-2
timing: end, status 401
=> 401 login first
```

- `AuthFilter` ne `chain.doFilter` call nahi kiya, toh request endpoint tak nahi gayi (short-circuit), par `TimingFilter` ka "end" phir bhi chala kyunki wo wapas aate waqt ka code hai.
- `RequestIdFilter` ne **naya** request object aage bheja; asli filters ye `HttpServletRequestWrapper` se karte hain.
- Chain object mein `pos` ki state hai, isliye har request ka naya chain. Filter ka ek instance saari requests serve karta hai, toh `++counter` real server pe race hai: `AtomicLong` lo.

### Real duniya: Servlet filters, Spring Security, HandlerInterceptor

**Servlet `Filter`.** Spring Boot app mein har HTTP request pehle servlet container ke filter chain se guzarti hai, phir `DispatcherServlet` tak pahunchti hai:

```java nocheck
public class TimingFilter implements jakarta.servlet.Filter {
    @Override
    public void doFilter(ServletRequest req, ServletResponse res, FilterChain chain)
            throws IOException, ServletException {
        long start = System.nanoTime();
        chain.doFilter(req, res);                  // next filter, or finally the DispatcherServlet
        log.info("took {} ms", (System.nanoTime() - start) / 1_000_000);
    }
}
```

**Spring Security** chain ke andar chain hai:

1. Servlet container mein ek normal filter registered hai, `DelegatingFilterProxy`. Uska kaam sirf ek Spring bean ko delegate karna hai.
2. Wo bean `FilterChainProxy` hai (bean name `springSecurityFilterChain`). Uske paas ek ya zyada `SecurityFilterChain` hote hain.
3. `FilterChainProxy` request ke liye **pehli matching** `SecurityFilterChain` chunta hai aur uske security filters ek tay order mein chalata hai: `CsrfFilter`, `LogoutFilter`, `UsernamePasswordAuthenticationFilter`, `BearerTokenAuthenticationFilter`, `ExceptionTranslationFilter`, `AuthorizationFilter` waghaira.

```java nocheck
@Bean
@Order(1)
SecurityFilterChain api(HttpSecurity http) throws Exception {
    http.securityMatcher("/api/**")                                   // this chain only for /api/**
        .authorizeHttpRequests(auth -> auth.anyRequest().authenticated())
        .oauth2ResourceServer(o -> o.jwt(Customizer.withDefaults()))
        .addFilterAfter(new TenantFilter(), BearerTokenAuthenticationFilter.class);
    return http.build();
}

@Bean
@Order(2)
SecurityFilterChain web(HttpSecurity http) throws Exception {         // catch-all chain, last
    http.authorizeHttpRequests(auth -> auth.anyRequest().authenticated())
        .formLogin(Customizer.withDefaults());
    return http.build();
}
```

Pehli match jeetti hai, isliye specific chain (`/api/**`) pehle, catch-all last. Apna filter sahi jagah lagao: `TenantFilter` authenticated user padhta hai, toh token wale filter ke **baad**; pehle lagaya toh `SecurityContext` mein user hoga hi nahi. Kaunsa filter kab chala, ye `logging.level.org.springframework.security=TRACE` se dikhta hai. Detail [spring-11](#/topic/spring-11) mein.

**Spring MVC `HandlerInterceptor`** `DispatcherServlet` ke **andar** chalne wali chain hai, jab handler (controller method) tay ho chuka hota hai:

- `preHandle`: `true` lautaaya toh aage, `false` toh chain wahin ruk gayi aur controller nahi chalega. Response tumhe khud likhna padega.
- `postHandle`: controller ke baad, view render se pehle, **ulte order** mein. Controller exception phenke toh nahi chalta. `@ResponseBody`/`ResponseEntity` methods mein response tab tak commit ho chuka hota hai, toh yahan headers badalna kaam nahi karta (uske liye `ResponseBodyAdvice`).
- `afterCompletion`: sab khatam hone ke baad, exception aaye tab bhi, ulte order mein, aur **sirf unke liye jinka `preHandle` `true` laut chuka tha**.

```java nocheck
@Component
class ApiKeyInterceptor implements HandlerInterceptor {
    @Override
    public boolean preHandle(HttpServletRequest req, HttpServletResponse res, Object handler) throws Exception {
        if (req.getHeader("X-Api-Key") == null) {
            res.sendError(HttpServletResponse.SC_UNAUTHORIZED);
            return false;                          // stop here: the controller is not called
        }
        return true;                               // continue down the chain
    }
}

@Configuration
class WebConfig implements WebMvcConfigurer {
    private final ApiKeyInterceptor apiKey;
    WebConfig(ApiKeyInterceptor apiKey) { this.apiKey = apiKey; }

    @Override
    public void addInterceptors(InterceptorRegistry registry) {
        registry.addInterceptor(apiKey).addPathPatterns("/api/**").order(1);
    }
}
```

Filter servlet level pe hai: `DispatcherServlet` se pehle, static resources samet har request dekhta hai, aur request/response ko wrap ya replace kar sakta hai. Interceptor Spring MVC level pe hai: use handler pata hai (jaise `HandlerMethod` aur uske annotations). Dono Chain of Responsibility hain. Poora farak [spring-06](#/topic/spring-06) mein.

### JDK mein aur kahan

- **`java.util.logging`**: logger record apne handlers ko deta hai, phir (`useParentHandlers` true ho, jo default hai) parent logger ke handlers ko.
- **Class loading**: class loader pehle parent se poochta hai, parent na de paaye tab khud dhoondhta hai ([java-15](#/topic/java-15)).
- **Exception propagation**: `catch` na mile toh exception upar ke caller tak jaati hai; pehla matching `catch` sambhalta hai. Bilkul classic flavour.

Logger levels ([lld-m10](#/topic/lld-m10)) GoF ka textbook example hai: console (DEBUG) → file (INFO) → alert (ERROR). Har logger level match ho toh likhta hai aur **phir bhi aage bhejta hai**, isliye ERROR teeno jagah pahunchta hai.

### Kab use karein, kab nahi

**Use karo** jab request ke kai possible handlers hain aur kaun sambhalega ye runtime pe tay hota hai (severity, amount, type); ya cross-cutting steps (auth, logging, rate limit, validation) ki pipeline chahiye jise add, remove ya reorder karna ho. **Mat karo** jab sirf 2 fixed cases hain (`if/else` zyada readable); jab handler key se seedha mil jaata hai (`Map<Type, Handler>` lookup O(1), chain bina wajah linear scan karegi); ya jab steps ka order kabhi nahi badalta (ek method ya Template Method kaafi).

### Pitfalls

1. **Request end se gir jaana**: koi handler nahi sambhalta, na error na log (Trap 3). Fix: terminal handler, ya chain result lautaaye (`Optional`, `handled` flag), ya end pe exception.
2. **Order dependence**: discounts, auth vs rate limit. Order hi business rule hai toh explicit rakho (`@Order`, config list) aur test likho (Trap 5).
3. **Lambi chain debug karna**: kisne sambhala, kisne roka? Handler apna naam log kare ya result mein `handledBy` rakho.
4. **`next` bhoolna ya do baar call karna**: request atak gayi, ya endpoint do baar chala (Trap 4).
5. **Cycle** (A → B → A) se `StackOverflowError`; aur bahut lambi chain se hot path pe latency.
6. **Handlers mein shared mutable state**: ek instance saari requests aur threads serve karta hai.

### Machine coding mein

- **ATM** ([lld-m13](#/topic/lld-m13)): cash dispenser chain, upar wala.
- **Logger** ([lld-m10](#/topic/lld-m10)): level-based handler chain, ya appenders ki list.
- **Rate Limiter** ([lld-m12](#/topic/lld-m12)) aur API-type problems: auth → rate limit → validation pipeline.
- **Approval / escalation**: expense approval by amount, support tickets, refunds. BNPL ([lld-m18](#/topic/lld-m18)) mein credit approval checks (KYC → limit → risk) bhi chain ban sakte hain.

## Template Method: dhaancha fix, steps khule

### Intent

Algorithm ka **skeleton** base class ke ek method mein rakho, aur kuch steps subclasses pe chhod do. Subclass steps badal sakti hai, **flow nahi**. Basic version (`ReportExporter`, `final` template, hooks) tum [java-04](#/topic/java-04) mein dekh chuke ho. Yahan design wali side: hooks vs abstract steps, JDK aur Spring ke real examples, aur Strategy se comparison.

### Problem

Tumhari service mein teen importers hain: employees ki CSV, products ki pipe-separated file, vendors ka JSON. Teeno ka flow same hai: parse → validate → errors collect → save → save ke baad ka kaam. Copy-paste kiya toh 6 mahine baad ek importer empty line skip karta hai, doosra nahi; ek error mein line number deta hai, doosra nahi. Flow ek jagah chahiye, sirf format wale steps alag.

### Structure

```mermaid
classDiagram
    class DataImporter {
        <<abstract>>
        +importLines(lines) Result
        #parse(line)*
        #validate(row)*
        #hasHeader() boolean
        #shouldSave(valid, errors) boolean
        #afterSave(saved)
    }
    DataImporter <|-- EmployeeCsvImporter
    DataImporter <|-- ProductImporter
```

Base class mein chaar tarah ke methods hote hain:

| Type | Kaam | Modifier |
|---|---|---|
| Template method | Poora flow; steps ko order mein call karta hai | `public final` |
| Abstract step | Har subclass ko dena hi padega | `protected abstract` |
| Hook | Default behaviour (aksar no-op); override optional | `protected`, non-final |
| Fixed step | Sabke liye same; koi override na kare | `private` (ya `final`) |

### Runnable: data import pipeline

```java
import java.util.*;

public class DataImport {
    record Result(int saved, List<String> errors) {}

    static abstract class DataImporter<T> {
        private final List<T> table = new ArrayList<>();          // stands in for the database

        // Template method: the skeleton is fixed, and final so no subclass can reorder or skip a step
        public final Result importLines(List<String> lines) {
            List<T> valid = new ArrayList<>();
            List<String> errors = new ArrayList<>();
            for (int i = hasHeader() ? 1 : 0; i < lines.size(); i++) {
                String line = lines.get(i).strip();
                if (line.isEmpty()) continue;
                try {
                    T row = parse(line);                                     // step 1 (abstract)
                    Optional<String> problem = validate(row);                // step 2 (abstract)
                    if (problem.isPresent()) errors.add("line " + (i + 1) + ": " + problem.get());
                    else valid.add(row);
                } catch (RuntimeException e) {
                    errors.add("line " + (i + 1) + ": cannot parse (" + e.getMessage() + ")");
                }
            }
            if (!shouldSave(valid, errors)) return new Result(0, errors);   // hook
            table.addAll(valid);                                             // step 3 (shared, not overridable)
            afterSave(valid);                                                // hook
            return new Result(valid.size(), errors);
        }

        // Abstract steps: every importer must supply these
        protected abstract T parse(String line);
        protected abstract Optional<String> validate(T row);

        // Hooks: sensible defaults, override only when needed
        protected boolean hasHeader() { return true; }
        protected boolean shouldSave(List<T> valid, List<String> errors) { return !valid.isEmpty(); }
        protected void afterSave(List<T> saved) { }

        List<T> table() { return List.copyOf(table); }
    }

    record Employee(String id, String name, long salary) {}
    record Product(String sku, long pricePaise) {}

    // CSV with a header row; saves whatever is valid
    static final class EmployeeCsvImporter extends DataImporter<Employee> {
        @Override protected Employee parse(String line) {
            String[] p = line.split(",");
            return new Employee(p[0].strip(), p[1].strip(), Long.parseLong(p[2].strip()));
        }

        @Override protected Optional<String> validate(Employee e) {
            return e.salary() > 0 ? Optional.empty() : Optional.of("salary must be positive for " + e.id());
        }
    }

    // Pipe-separated, no header, all-or-nothing, refreshes a cache after saving
    static final class ProductImporter extends DataImporter<Product> {
        @Override protected Product parse(String line) {
            String[] p = line.split("\\|");
            return new Product(p[0], Long.parseLong(p[1]));
        }

        @Override protected Optional<String> validate(Product p) {
            return p.sku().startsWith("SKU-") ? Optional.empty() : Optional.of("bad sku " + p.sku());
        }

        @Override protected boolean hasHeader() { return false; }

        @Override protected boolean shouldSave(List<Product> valid, List<String> errors) {
            return errors.isEmpty();                                // strict: one bad row rejects the file
        }

        @Override protected void afterSave(List<Product> saved) {
            System.out.println("  price cache refreshed for " + saved.size() + " products");
        }
    }

    public static void main(String[] args) {
        EmployeeCsvImporter employees = new EmployeeCsvImporter();
        System.out.println(employees.importLines(List.of(
                "id,name,salary", "E1, Asha, 120000", "E2, Ravi, -5", "E3, Meera", "", "E4, Kabir, 90000")));
        System.out.println(employees.table());

        ProductImporter products = new ProductImporter();
        System.out.println(products.importLines(List.of("SKU-1|49900", "PEN-2|1000")));
        System.out.println(products.importLines(List.of("SKU-1|49900", "SKU-2|1000")));
    }
}
```

Output:

```text
Result[saved=2, errors=[line 3: salary must be positive for E2, line 4: cannot parse (Index 2 out of bounds for length 2)]]
[Employee[id=E1, name=Asha, salary=120000], Employee[id=E4, name=Kabir, salary=90000]]
Result[saved=0, errors=[line 2: bad sku PEN-2]]
  price cache refreshed for 2 products
Result[saved=2, errors=[]]
```

- `ProductImporter` ne teen hooks se behaviour kaafi badal diya (no header, all-or-nothing, cache refresh), par line numbering, empty line skip aur parse errors pakadna base mein hai, aur `final` hone se koi subclass inhe tod nahi sakti.
- Hook ka naam batata hai kab chalega (`afterSave`, `shouldSave`), aur default safe hai.
- Steps `protected` hain; bahar walon ke liye API sirf `importLines`.

Isko **Hollywood principle** kehte hain: "don't call us, we'll call you". Subclass base ko call nahi karti; base subclass ke steps ko call karti hai. Framework level pe isi ko inversion of control kehte hain.

### JDK mein: `AbstractList` aur `InputStream`

```java
import java.io.*;
import java.util.*;

public class JdkTemplates {
    // Supply get() and size(); AbstractList builds iterator, contains, indexOf, equals, subList... on them
    static final class Range extends AbstractList<Integer> {
        private final int from, to;                                // [from, to)

        Range(int from, int to) {
            if (to < from) throw new IllegalArgumentException("to < from");
            this.from = from;
            this.to = to;
        }

        @Override public Integer get(int index) {
            Objects.checkIndex(index, size());
            return from + index;
        }

        @Override public int size() { return to - from; }
    }

    // Supply read(); InputStream's read(byte[], int, int), readAllBytes... loop over it
    static final class CountingStream extends InputStream {
        private final byte[] data;
        private int pos;
        int readCalls;

        CountingStream(String s) { data = s.getBytes(); }

        @Override public int read() {
            readCalls++;
            return pos < data.length ? (data[pos++] & 0xFF) : -1;  // contract: 0..255, or -1 at the end
        }
    }

    public static void main(String[] args) throws IOException {
        List<Integer> r = new Range(10, 15);
        System.out.println(r + " " + r.contains(12) + " " + r.indexOf(14) + " " + r.subList(1, 3));
        System.out.println(r.equals(List.of(10, 11, 12, 13, 14)) + " " + r.stream().mapToInt(i -> i).sum());
        try {
            r.add(99);                                             // add(E) -> add(size(), e) -> throws
        } catch (UnsupportedOperationException e) {
            System.out.println("add: UnsupportedOperationException");
        }

        CountingStream in = new CountingStream("hello template");
        byte[] buf = new byte[8];
        int n = in.read(buf);                                      // read(byte[]) -> read(b, 0, 8) -> read() x8
        System.out.println(n + " bytes via " + in.readCalls + " read() calls: " + new String(buf, 0, n));
        System.out.println("rest: " + new String(in.readAllBytes()));
    }
}
```

Output:

```text
[10, 11, 12, 13, 14] true 4 [11, 12]
true 60
add: UnsupportedOperationException
8 bytes via 8 read() calls: hello te
rest: mplate
```

- **`AbstractList`**: sirf `get` aur `size` diye; `toString`, `contains`, `indexOf`, `equals`, `hashCode`, `subList`, `iterator` sab inhi pe bane hain. Modifiable list ke liye `set`, `add(int, E)`, `remove(int)` override karo; default implementation `UnsupportedOperationException` phenkti hai, aur `add(E)` andar `add(size(), e)` call karta hai. `AbstractMap` (sirf `entrySet()`) bhi isi family ka hai.
- **`InputStream`**: sirf `read()` abstract hai. `read(byte[])` → `read(b, 0, b.length)`, jo loop mein `read()` call karta hai (8 bytes = 8 calls). Sahi hai par slow, isliye `FileInputStream` jaise real streams `read(byte[], int, int)` bhi override karte hain: pehle minimum step do, performance chahiye toh aur override karo.
- `read()` ka contract: 0 se 255, ya end pe -1. Isliye `& 0xFF`; bhoole toh Trap 8.

Frameworks mein bhi yahi:

- **`HttpServlet.service()`** HTTP method dekh ke `doGet`, `doPost`... call karta hai. Tum sirf jo chahiye wo override karte ho; baaki ki default implementation error bhejti hai (HTTP/1.1 pe 405).
- **`OncePerRequestFilter`**: `doFilter` `final` hai, tum `doFilterInternal` likhte ho ([java-04](#/topic/java-04)). Ye Chain of Responsibility ka handler hai jo Template Method se bana hai.
- **`AbstractApplicationContext.refresh()`**: Spring context startup ka fixed sequence (bean factory banao, `BeanFactoryPostProcessor`s chalao, `BeanPostProcessor`s register karo, singletons banao...), beech mein `postProcessBeanFactory()` aur `onRefresh()` jaise hooks. Spring Boot ka servlet web application context `onRefresh()` override karke embedded web server banata hai.

### `JdbcTemplate`: naam template, kaam callback

Interview ka favourite sawaal: "JdbcTemplate Template Method pattern hai?" Jawab: **flow fix karne ka idea wahi, mechanism alag.** Classic Template Method mein base class **extend** karke steps override karte ho. `JdbcTemplate` ko koi extend nahi karta: ek shared instance pe method call karte ho aur badalne wala step **callback object** (aksar lambda) ke roop mein dete ho: `RowMapper`, `PreparedStatementSetter`, `ResultSetExtractor`, `ConnectionCallback`. Fixed hissa template ke andar: connection lena, statement chalana, `ResultSet` pe loop, `SQLException` ko unchecked `DataAccessException` hierarchy mein translate karna, resources band karna. Ise "template + callback" kehte hain: skeleton Template Method jaisa, variation Strategy jaisa (composition).

Ek chhota runnable version, bina database ke:

```java
import java.util.*;

public class CallbackTemplate {
    // Fake JDBC-like pieces so the demo runs without a database
    static final class FakeSqlException extends Exception {        // checked, like SQLException
        FakeSqlException(String msg) { super(msg); }
    }

    static final class FakeConnection implements AutoCloseable {
        private final Map<String, List<Map<String, Object>>> tables;

        FakeConnection(Map<String, List<Map<String, Object>>> tables) {
            this.tables = tables;
            System.out.println("  open connection");
        }

        List<Map<String, Object>> select(String table) throws FakeSqlException {
            List<Map<String, Object>> rows = tables.get(table);
            if (rows == null) throw new FakeSqlException("table not found: " + table);
            return rows;
        }

        @Override public void close() { System.out.println("  close connection"); }
    }

    static final class DataAccessException extends RuntimeException {   // unchecked, like Spring's
        DataAccessException(String msg, Throwable cause) { super(msg, cause); }
    }

    // The callback: the only part that changes per query (Spring's RowMapper has the same shape)
    @FunctionalInterface
    interface RowMapper<T> {
        T mapRow(Map<String, Object> row, int rowNum);
    }

    // The template: owns the fixed flow. Not abstract, never subclassed: behaviour is passed in.
    static final class MiniJdbcTemplate {
        private final Map<String, List<Map<String, Object>>> db;

        MiniJdbcTemplate(Map<String, List<Map<String, Object>>> db) { this.db = db; }

        <T> List<T> query(String table, RowMapper<T> mapper) {
            try (FakeConnection con = new FakeConnection(db)) {    // 1. acquire
                List<T> out = new ArrayList<>();
                int rowNum = 0;
                for (Map<String, Object> row : con.select(table)) {
                    out.add(mapper.mapRow(row, rowNum++));          // 2. the varying step: a callback
                }
                return out;
            } catch (FakeSqlException e) {                         // 3. translate checked -> unchecked
                throw new DataAccessException("query on " + table + " failed", e);
            }                                                       // 4. release: always, via try-with-resources
        }
    }

    record Employee(String name, long salary) {}

    public static void main(String[] args) {
        MiniJdbcTemplate jdbc = new MiniJdbcTemplate(Map.of("employees", List.of(
                Map.of("name", "Asha", "salary", 120_000L),
                Map.of("name", "Ravi", "salary", 95_000L))));

        List<Employee> all = jdbc.query("employees",
                (row, n) -> new Employee((String) row.get("name"), (Long) row.get("salary")));
        System.out.println(all);

        List<String> names = jdbc.query("employees", (row, n) -> n + ":" + row.get("name"));
        System.out.println(names);

        try {
            jdbc.query("salaries", (row, n) -> row);
        } catch (DataAccessException e) {
            System.out.println(e.getMessage() + " <- " + e.getCause().getMessage());
        }
    }
}
```

Output:

```text
  open connection
  close connection
[Employee[name=Asha, salary=120000], Employee[name=Ravi, salary=95000]]
  open connection
  close connection
[0:Asha, 1:Ravi]
  open connection
  close connection
query on salaries failed <- table not found: salaries
```

Asli Spring mein:

```java nocheck
List<Employee> rich = jdbcTemplate.query(
        "select name, salary from employees where salary > ?",
        (rs, rowNum) -> new Employee(rs.getString("name"), rs.getLong("salary")),   // RowMapper callback
        100_000);

transactionTemplate.executeWithoutResult(status -> {      // begin / commit / rollback stays fixed
    jdbcTemplate.update("update accounts set balance = balance - ? where id = ?", 500, "A1");
    jdbcTemplate.update("update accounts set balance = balance + ? where id = ?", 500, "B7");
});
```

Isi family mein `TransactionTemplate` (`TransactionCallback`), `RestTemplate` (`RequestCallback` + `ResponseExtractor`) aur `JmsTemplate` hain. Naye Spring code mein fluent APIs bhi hain (`JdbcClient`, `RestClient`; `RestTemplate` maintenance mode mein hai), par andar ka idea wahi hai: resource handling ek jagah, tumhara code sirf variable hissa.

Spring ne inheritance ki jagah callback kyun chuna? Har query ke liye ek subclass absurd hota, jabki lambda ek line hai. Configure hone ke baad `JdbcTemplate` thread-safe hai, toh ek hi bean poori app share karti hai. Ek template ke saath kai callbacks mix-and-match hote hain, aur callback alag se test ho jaata hai.

### Template Method vs Strategy

| | Template Method | Strategy |
|---|---|---|
| Mechanism | Inheritance: subclass steps override karti hai | Composition: context ek strategy object rakhta hai |
| Kya badalta hai | Algorithm ke kuch steps | Poora algorithm (ya ek step) |
| Kab tay hota hai | Object ki class se, compile time pe | Runtime pe swap ho sakta hai |
| Do axes badlein (3 formats x 2 destinations) | 6 subclasses (class explosion) | 3 parsers + 2 sinks = 5 classes, koi bhi combination |
| Coupling | Subclass base ke flow aur internals se bandhi (fragile base class) | Strategy sirf interface jaanti hai |
| Example | `AbstractList`, `HttpServlet`, `DataImporter` | `Comparator`, `PricingStrategy`, `RowMapper` |

Rule of thumb: flow stable, variations kam, hierarchy apne control mein, toh Template Method. Variations kai axes pe, runtime swap chahiye, ya steps alag se test karne hain, toh Strategy ya callbacks: "composition over inheritance" ([lld-03](#/topic/lld-03), Strategy [lld-09](#/topic/lld-09) mein). Interview mein achha move: Template Method likho, phir khud bolo "parse aur save alag alag badalne lagein toh inhe `Parser` aur `Sink` interfaces mein nikaal ke inject karunga."

### Kab use karein, kab nahi

**Use karo** jab kai classes ka flow same hai aur sirf kuch steps alag (importers, reports, payment flow: validate → reserve → charge → notify); jab flow enforce karna hai taaki koi subclass audit ya validation skip na kare; ya jab framework bana rahe ho jahan users sirf extension points bharein. **Mat karo** jab sirf ek implementation hai, jab steps runtime pe ya kai independent axes pe badalte hain (Strategy/callbacks lo), ya jab hooks itne ho gaye (10+) ki base class samajhna hi mushkil ho.

### Pitfalls

1. **Template `final` nahi**: subclass `importLines` hi override karke validation skip kar degi. Steps `public` hon toh bahar wale bhi flow bypass karte hain; steps `protected` rakho.
2. **Constructor se overridable step call karna**: base constructor subclass ke fields set hone se pehle chalta hai (Trap 7).
3. **Hook jo `super` call maangta hai**: "override karo par `super.afterSave()` mat bhoolna" fragile hai. Base apna zaroori kaam template mein khud kare, hook khaali rakhe.
4. **Gehri hierarchy**: `AbstractImporter` → `AbstractCsvImporter` → `AbstractValidatedCsvImporter`... Ek level rakho, baaki composition.
5. **Step ka contract todna**: jaise `read()` ka 0 se 255 range (Trap 8). Har step ka contract Javadoc mein likho.

### Machine coding mein

- **Snake & Ladder / Tic-Tac-Toe** ([lld-m06](#/topic/lld-m06), [lld-m07](#/topic/lld-m07)): `Game.play()` `final`: setup → jab tak winner nahi: current player → `makeMove` → `checkWinner` → agla player → result. Game-specific steps abstract.
- **Notification / payment flows**: `send()` `final`: validate → format (har channel ka alag) → deliver (alag) → audit log (fixed).
- **Report generation, data import**: upar wala example.
- **Parking Lot** ([lld-m01](#/topic/lld-m01)): fee calculation ke liye Template Method ka lalach aata hai, par pricing runtime pe badalti hai (weekend rate, flat vs hourly), toh wahan Strategy behtar hai.

## Teeno ko pehchano

| Requirement mein ye suno | Socho |
|---|---|
| "undo/redo", "history", "replay", "queue mein daalo", "baad mein chalao", "retry", "macro" | Command |
| "escalate karo", "approval levels", "pehle ye check phir wo", "filters", "middleware", "alag alag denominations" | Chain of Responsibility |
| "sab importers/reports/games ka flow same, sirf ek-do steps alag", "koi step skip na ho" | Template Method |
| "algorithm runtime pe badlo" | Strategy ([lld-09](#/topic/lld-09)), Template Method nahi |

Teeno ek saath bhi aate hain. ATM mein har transaction ek Command hai (audit log) aur cash dispense ek Chain; aur support escalation wali chain mein "sambhalo ya aage bhejo" ka logic base class ke `final handle()` mein Template Method se aata hai.

## Interview traps: "kya hoga?"

Pehle khud socho, phir answer padho. Saare outputs JDK 25 pe chala ke liye gaye hain.

### Trap 1: undo ke baad naya edit, phir redo

```java
import java.util.*;

public class CTrap1 {
    interface Command { void execute(); void undo(); }

    static final StringBuilder doc = new StringBuilder();
    static final Deque<Command> undoStack = new ArrayDeque<>();
    static final Deque<Command> redoStack = new ArrayDeque<>();

    static Command append(String s) {
        return new Command() {
            public void execute() { doc.append(s); }
            public void undo()    { doc.setLength(doc.length() - s.length()); }
        };
    }

    static void run(Command c) { c.execute(); undoStack.push(c); }      // note: redoStack is not cleared
    static void undo() { Command c = undoStack.pop(); c.undo(); redoStack.push(c); }
    static void redo() { Command c = redoStack.pop(); c.execute(); undoStack.push(c); }

    public static void main(String[] args) {
        run(append("Hi"));
        run(append(" Bob"));
        undo();                       // doc = "Hi"
        run(append(" Asha"));         // a new edit after an undo
        redo();
        System.out.println(doc);
    }
}
```

**Answer: `Hi Asha Bob`.** `run()` ne redo stack clear nahi kiya, toh " Bob" wala purana command wahan pada raha aur naye edit ke upar replay ho gaya. User ne " Bob" undo karke naya raasta chuna tha; ab document aisi state mein hai jo kisi ne type hi nahi ki. Position-based commands (insert at 5) ke saath ye exception bhi de sakta hai. Fix: `run()` mein `redoStack.clear()`.

### Trap 2: macro ka undo seedhe order mein

Upar wale `EditorCommands` mein `MacroCommand.undo()` ko reverse loop ki jagah `steps.forEach(Command::undo)` likh do. "wrap in quotes" macro ke undo pe kya hoga?

**Answer: `StringIndexOutOfBoundsException: Range [12, 13) out of bounds for length 12`.** Pehle step (position 0 pe quote) ka undo pehle chala, document ek character chhota ho gaya, aur ab doosre step ke undo ki position 12 document ke bahar hai. Upar se document aadha undo ho ke atka hua hai. Har baad wale step ne pehle wale ke result pe kaam kiya tha, isliye undo hamesha ulte order mein.

### Trap 3: chain ke end se girti request

```java
public class CTrap3 {
    static abstract class Approver {
        private Approver next;

        Approver then(Approver next) { this.next = next; return next; }

        void approve(String item, long amount) {
            if (canApprove(amount)) System.out.println(getClass().getSimpleName() + " approved " + item);
            else if (next != null) next.approve(item, amount);
        }

        abstract boolean canApprove(long amount);
    }

    static class TeamLead extends Approver { boolean canApprove(long a) { return a <= 10_000; } }
    static class Director extends Approver { boolean canApprove(long a) { return a <= 1_00_000; } }

    public static void main(String[] args) {
        Approver chain = new TeamLead();
        chain.then(new Director());
        chain.approve("laptop", 80_000);
        chain.approve("team offsite", 5_00_000);
        System.out.println("all requests processed");
    }
}
```

**Answer:**

```text
Director approved laptop
all requests processed
```

Offsite ki request chupchaap gayab. Kisi ne approve nahi kiya, koi error nahi, koi log nahi, aur caller ko lagta hai sab ho gaya. Fix: chain ke end pe terminal handler (`Cfo`, ya `Reject` jo saaf mana kare), ya `approve` result lautaaye (`Optional<Approval>`, `boolean`) aur caller check kare, ya `next == null` pe exception.

### Trap 4: filter jo `next` do baar call kare

```java
import java.util.*;

public class CTrap4 {
    interface Filter { void apply(String req, Runnable next); }

    static void run(List<Filter> filters, String req, Runnable endpoint) {
        new Object() {
            int pos = 0;
            void next() {
                if (pos < filters.size()) filters.get(pos++).apply(req, this::next);
                else endpoint.run();
            }
        }.next();
    }

    public static void main(String[] args) {
        Filter a = (req, next) -> { System.out.print("A1 "); next.run(); System.out.print("A2 "); };
        Filter b = (req, next) -> { System.out.print("B1 "); next.run(); next.run(); System.out.print("B2 "); };
        run(List.of(a, b), "/pay", () -> System.out.print("PAY "));
        System.out.println();
    }
}
```

**Answer: `A1 B1 PAY PAY B2 A2`.** Pehle onion order: har filter ka "pehle" wala hissa aage jaate waqt (A1 B1), "baad" wala wapas aate waqt ulte order mein (B2 A2). Phir bug: B ne `next` do baar call kiya. Pehli call pe cursor end tak gaya aur endpoint chala; dusri call pe cursor pehle se end pe hai, toh endpoint **phir se** chala. Payment do baar. Real servlet container mein ye duplicate side effects ya "response already committed" jaisi errors deta hai. Rule: `next` exactly ek baar (ya short-circuit pe zero baar).

### Trap 5: discount rules ka order

```java
import java.util.*;
import java.util.function.*;

public class CTrap5 {
    public static void main(String[] args) {
        UnaryOperator<Long> tenPercentOff = p -> p - p / 10;
        UnaryOperator<Long> flat100Off    = p -> Math.max(0, p - 100);

        long x = 1000, y = 1000;
        for (UnaryOperator<Long> rule : List.of(tenPercentOff, flat100Off)) x = rule.apply(x);
        for (UnaryOperator<Long> rule : List.of(flat100Off, tenPercentOff)) y = rule.apply(y);
        System.out.println(x + " " + y);
    }
}
```

**Answer: `800 810`.** 1000 pe pehle 10% (900) phir Rs 100 off = 800. Ulta: pehle Rs 100 off (900) phir 10% = 810. Same rules, alag order, alag bill. Pipeline chain mein order hi business rule hai. Spring mein `List<DiscountRule>` inject kiya aur `@Order` nahi lagaya, toh order bean registration pe chhoot gaya; kal kisi ne class rename ya move ki aur bill badal gaya. Order explicit rakho aur uska test likho.

### Trap 6: `preHandle` ne `false` lautaaya

```java nocheck
class Named implements HandlerInterceptor {
    private final String name;
    private final boolean allow;
    Named(String name, boolean allow) { this.name = name; this.allow = allow; }

    @Override public boolean preHandle(HttpServletRequest req, HttpServletResponse res, Object h) {
        System.out.println(name + ".preHandle");
        return allow;
    }
    @Override public void postHandle(HttpServletRequest req, HttpServletResponse res, Object h, ModelAndView mv) {
        System.out.println(name + ".postHandle");
    }
    @Override public void afterCompletion(HttpServletRequest req, HttpServletResponse res, Object h, Exception ex) {
        System.out.println(name + ".afterCompletion");
    }
}
// registered in this order: new Named("A", true), new Named("B", false), new Named("C", true)
```

**Answer:**

```text
A.preHandle
B.preHandle
A.afterCompletion
```

B ne chain rok di: C ka `preHandle` nahi chala, controller nahi chala, kisi ka `postHandle` nahi chala. `afterCompletion` sirf unke liye chalta hai jinka `preHandle` `true` laut chuka tha, yaani sirf A ka; B ka bhi nahi. Aur agar B ne response mein kuch nahi likha, toh client ko aksar ek khali 200 milta hai. `false` lautaane wala interceptor status aur body khud set kare.

### Trap 7: base constructor se template step

```java
import java.util.*;

public class TTrap7 {
    static abstract class Report {
        private final String title;

        Report() {
            this.title = buildTitle();                 // template step called from the constructor
        }

        protected abstract String buildTitle();

        final String render() { return "== " + title + " =="; }
    }

    static final class SalesReport extends Report {
        private final String region;
        private final List<String> lines = new ArrayList<>();

        SalesReport(String region) {
            this.region = region;
        }

        @Override protected String buildTitle() { return "Sales: " + region + " (" + lines.size() + " lines)"; }
    }

    public static void main(String[] args) {
        System.out.println(new SalesReport("South").render());
    }
}
```

**Answer: `NullPointerException: Cannot invoke "java.util.List.size()" because "this.lines" is null`.** `new SalesReport(...)` mein pehle `Report` ka constructor chalta hai, jo overridden `buildTitle()` call karta hai. Us waqt `SalesReport` ke field initializers (`lines = new ArrayList<>()`) aur constructor body (`this.region = region`) abhi chale hi nahi, toh `lines` aur `region` dono `null` hain. Rule: constructor se kabhi overridable method mat bulao. Template method ko alag call karo (`render()` ke andar lazily title banao). Java 25 ke flexible constructor bodies se `this.region = region;` ko `super()` se **pehle** likh sakte ho, par field initializers phir bhi `super()` ke baad hi chalte hain. Asli fix design ka hai, syntax ka nahi.

### Trap 8: `read()` bina `& 0xFF`

```java
import java.io.*;

public class TTrap8 {
    static final class BytesIn extends InputStream {
        private final byte[] data;
        private int pos;

        BytesIn(byte[] data) { this.data = data; }

        @Override public int read() {
            return pos < data.length ? data[pos++] : -1;
        }
    }

    public static void main(String[] args) throws IOException {
        byte[] data = { 10, 20, (byte) 0xFF, 30, 40 };
        byte[] copy = new BytesIn(data).readAllBytes();
        System.out.println(copy.length + " " + java.util.Arrays.toString(copy));
    }
}
```

**Answer: `4 [10, 20, 30, 40]`.** Byte `0xFF` signed `byte` mein -1 hai, aur `read()` ne -1 lautaaya, jiska contract mein matlab hai "stream khatam". Base class ke `read(byte[], int, int)` ne wahan loop tod diya. `readAllBytes` ne phir se padhna shuru kiya aur 30, 40 mil gaye, toh beech ka ek byte chupchaap gayab. Binary data (image, zip, encrypted bytes) corrupt. Fix: `return data[pos++] & 0xFF;`. Template Method mein base class tumhare step ke contract pe bharosa karti hai; contract toota toh skeleton ka sahi code bhi galat nateeja deta hai.

::: card
@q Command pattern kya hai aur kab use karte ho?
@a Request ko ek object bana dena, jisme action aur uska data dono hon. Fayda: invoker ko receiver ka pata nahi hota, aur request ko queue, schedule, retry, log, replay ya undo kar sakte ho. Use: undo/redo, job queues, audit log, macros, buttons/shortcuts ko actions se configure karna. Seedha method call kaafi ho (na undo, na queue) toh mat lagao.
:::

::: card
@q Command pattern ke roles kya hain?
@a Command (interface: `execute`, optional `undo`), ConcreteCommand (specific request + data, kaam receiver ko delegate karta hai), Receiver (asli kaam jaanta hai, jaise `Document`), Invoker (command chalata hai aur history/queue rakhta hai, jaise `CommandManager` ya `ExecutorService`), aur Client (command banata hai aur receiver se jodta hai).
:::

::: card
@q Undo/redo kaise implement karoge?
@a Har command `execute` aur `undo` jaane, aur undo ke liye zaroori state khud capture kare (delete ne kya hataya). Invoker mein do stacks: run pe undo stack mein push aur redo stack clear; undo pe pop, `undo()`, redo stack mein push; redo pe ulta. History ki limit rakho. Grouped actions ke liye macro command jo undo reverse order mein kare. Inverse mushkil ho toh execute se pehle snapshot (Memento).
:::

::: card
@q Naya command aane pe redo stack clear kyun karte hain?
@a Undo ke baad naya edit history ki nayi branch hai. Redo stack ke commands us state ke liye bane the jo ab exist nahi karti. Clear nahi kiya toh redo purana command naye content pe replay karega: galat document, ya position-based commands mein exception.
:::

::: card
@q Macro command kya hai, aur uska undo kis order mein hota hai?
@a Commands ki list jo khud ek `Command` hai (Composite + Command). Invoker ke liye ek action, toh ek undo mein poora macro wapas. Execute seedhe order mein, undo ulte order mein, kyunki har baad wala step pehle wale ke result pe kaam karta hai.
:::

::: card
@q Command aur Strategy mein farak?
@a Strategy batati hai kaam **kaise** karna hai: context mein inject hoti hai, baar baar call hoti hai, aksar stateless (`PricingStrategy`). Command batata hai **kya** karna hai: apna data saath le ke chalta hai, har request ka naya object, aur queue, log, retry, undo ho sakta hai (`new Withdraw("A1", 200)`). Dono behaviour ko object mein lapet-te hain, intent alag hai.
:::

::: card
@q Runnable aur Callable ko Command kyun kehte hain?
@a Dono ek kaam ko object mein band karte hain jise koi aur, kabhi aur, kisi aur thread pe chalata hai. `ExecutorService` invoker hai (`ThreadPoolExecutor` unhe `BlockingQueue` mein rakh ke workers pe chalata hai); `Executor.execute(Runnable command)` ka parameter naam hi `command` hai. Bas undo nahi hota. `Callable` result bhi lautata hai `Future` ke through.
:::

::: card
@q CQRS / event sourcing mein command aur event ka farak?
@a Command intent hai (imperative: `PlaceOrder`), validate ho ke reject ho sakta hai, aur exactly ek handler use sambhalta hai. Event fact hai (past tense: `OrderPlaced`), immutable, aur zero ya zyada subscribers sunte hain. Event sourcing state banane ke liye events replay karta hai, commands nahi, kyunki commands mein validation aur side effects (email, charge) hain aur rules badal sakte hain.
:::

::: card
@q Chain of Responsibility kya hai? Iske flavours?
@a Request handlers ki chain se guzarti hai; har handler sambhale ya aage bheje, aur sender sirf head jaanta hai. Flavours: (1) classic, pehla jo sambhal sake wahi (escalation, approvals); (2) pipeline, har handler process kare aur koi bhi short-circuit kar sake (servlet filters, Spring Security); (3) har handler hissa sambhale aur baaki aage bheje (ATM dispenser).
:::

::: card
@q Chain banane ke do tareeke? Kaunsa kab?
@a Linked: har handler ke paas `next` reference aur wo khud aage bhejta hai; simple, GoF style. List-based: ek chain object handlers ki list rakhta hai aur loop/cursor se chalata hai; handlers ek doosre ko nahi jaante, reorder aur test aasaan, Spring mein `List<Handler>` + `@Order`. Servlet `FilterChain` cursor-based hai, jisse pehle-aur-baad wala (around) logic natural ho jaata hai.
:::

::: card
@q Servlet Filter aur FilterChain kaise kaam karte hain?
@a Har request ke liye container ek chain banata hai jisme filters ki list aur position hoti hai. Filter `doFilter(req, res, chain)` mein apna kaam karke `chain.doFilter(req, res)` call karta hai, jo agla filter ya end pe servlet (`DispatcherServlet`) chalata hai. Uske baad ka code response ke raste mein chalta hai. `chain.doFilter` call na karo toh request wahin ruk jaati hai. Filter request ko wrapper se badal bhi sakta hai.
:::

::: card
@q Spring Security ka filter chain architecture samjhao.
@a Servlet container mein `DelegatingFilterProxy` registered hai jo Spring bean `FilterChainProxy` (`springSecurityFilterChain`) ko delegate karta hai. `FilterChainProxy` ke paas ek ya zyada `SecurityFilterChain` hain, aur wo request ke liye pehli matching chain chunta hai, phir uske security filters (CSRF, authentication, `ExceptionTranslationFilter`, `AuthorizationFilter`...) order mein chalata hai. Specific chains ko pehle `@Order` do, catch-all last; custom filter `addFilterBefore`/`addFilterAfter` se.
:::

::: card
@q HandlerInterceptor ke teen methods kab chalte hain? preHandle false lautaaye toh?
@a `preHandle` controller se pehle registration order mein; `false` pe chain ruk jaati hai aur controller nahi chalta. `postHandle` controller ke baad, view render se pehle, ulte order mein, aur exception pe nahi chalta. `afterCompletion` end mein, exception pe bhi, ulte order mein, par sirf un interceptors ke liye jinka `preHandle` true laut chuka. `false` lautaane wale ko response khud likhna chahiye.
:::

::: card
@q ATM cash dispenser Chain of Responsibility se kaise design karoge?
@a Har denomination ka ek handler (2000 → 500 → 200 → 100), jo apne available notes mein se jitne de sake de aur baaki amount aage bheje. Pehle amount validate (positive, 100 ka multiple). Atomicity ke liye do phases: plan (state nahi badalti), poora amount bane toh hi commit; aur plan + commit ek lock mein. Limited notes ke saath greedy fail ho sakta hai (600 with 500x1, 200x3), toh plan mein fewer notes try karo (backtracking).
:::

::: card
@q Chain of Responsibility ke common pitfalls?
@a Request end se gir jaana (koi handler nahi, koi error nahi), toh terminal handler ya result check rakho. Order dependence (discounts, auth vs rate limit), toh order explicit aur tested ho. Lambi chain debug karna mushkil, toh handler ka naam log karo. Pipeline mein `next` bhoolna (request atki) ya do baar call karna (duplicate side effects). Linked wiring mein cycle. Handlers mein shared mutable state.
:::

::: card
@q Template Method kya hai? Hooks aur abstract steps mein farak?
@a Base class ka ek `final` method algorithm ka skeleton chalata hai, aur steps subclasses bharti hain. Abstract step (`protected abstract`) har subclass ko dena hi padega. Hook (`protected`, default implementation, aksar no-op) optional extension point hai jise zaroorat pe override karo. Fixed steps `private`. Template `final` taaki koi subclass flow reorder ya step skip na kar sake.
:::

::: card
@q JDK mein Template Method ke examples?
@a `AbstractList`: sirf `get` aur `size` do, `iterator`, `contains`, `indexOf`, `equals`, `hashCode`, `subList` free; modifiable chahiye toh `set`/`add(int, E)`/`remove(int)` override, warna `UnsupportedOperationException`. `InputStream`: sirf `read()` abstract, `read(byte[], int, int)` aur `readAllBytes` usi pe loop karte hain. Servlet ka `HttpServlet.service()` jo `doGet`/`doPost` call karta hai, aur `AbstractMap` bhi.
:::

::: card
@q JdbcTemplate Template Method pattern hai?
@a Idea wahi hai, mechanism alag. Fixed flow (connection lena, statement chalana, `ResultSet` pe loop, `SQLException` ko `DataAccessException` mein translate karna, resources band karna) template mein hai, par variable step subclassing se nahi, callback object se aata hai (`RowMapper`, `PreparedStatementSetter`, `ResultSetExtractor`). Ye "template + callback" hai: composition. Isliye ek thread-safe bean poori app share karti hai aur har query bas ek lambda hai. `TransactionTemplate` aur `RestTemplate` bhi aise hi.
:::

::: card
@q Template Method vs Strategy: kab kaunsa?
@a Template Method inheritance hai: steps subclass mein, flow base mein, class se compile time pe tay. Strategy composition hai: algorithm ek injected object, runtime pe swap. Flow stable, variations kam, hierarchy apne control mein: Template Method. Kai axes pe variation (3 formats x 2 destinations = 6 subclasses vs 5 strategy classes), runtime swap ya alag testing chahiye: Strategy. Composition over inheritance ka seedha case.
:::

::: card
@q Constructor se overridable method kyun call nahi karna chahiye?
@a Base constructor subclass ke field initializers aur constructor body se pehle chalta hai. Overridden method us waqt subclass ke fields ko `null`/0 dekhega: NPE ya galat data. Template Method mein ye trap common hai jab base constructor mein hi template ya koi step chala diya jaata hai. Template ko object bante hi nahi, alag method call pe chalao.
:::

::: quiz
@q Upar wale `CommandManager` pe ye sequence chalao: `run(A)`, `run(B)`, `undo()`, `run(C)`. Ab redo stack mein kya hai?
@options
- B
- C
- Kuch nahi, stack khaali hai
- A aur B
@answer 3
@explain `undo()` ne B ko redo stack mein daala, par `run(C)` ne naya branch shuru kiya aur `redoStack.clear()` kar diya. Clear na hota toh redo B ko C ke upar replay kar deta, jo galat state hai.
:::

::: quiz
@q Food delivery app mein "order place karo" requests ko Kafka pe daal ke baad mein process karna hai, retry ho sake aur audit log rahe. Request ko kis roop mein model karoge?
@options
- Strategy object jo context mein inject ho
- Command: ek immutable request object (unique id ke saath) jise handler process kare
- Template Method wali abstract class
- Singleton jisme saari pending requests hon
@answer 2
@explain Request ko object banana taaki wo queue, retry, log aur replay ho sake, Command pattern hai. Unique id isliye taaki at-least-once delivery pe duplicate processing pakdi ja sake (idempotency).
:::

::: quiz
@q Event-sourced system mein account ki current state rebuild karne ke liye kya replay hota hai?
@options
- Saare commands, order mein
- Saare events, order mein
- Commands aur events dono
- Sirf latest command
@answer 2
@explain Events ho chuke facts hain, unka replay deterministic hai. Commands replay karoge toh validation dobara chalegi (aaj reject ho sakte hain) aur side effects (email, payment) dobara honge.
:::

::: quiz
@q Ek servlet filter ne response mein kuch nahi likha aur `chain.doFilter(req, res)` bhi call nahi kiya. Kya hoga?
@options
- Spring default handler controller ko phir bhi call kar dega
- Controller nahi chalega; client ko aksar khali 200 response milega
- Container turant 500 bhej dega
- Agla filter skip hoga par controller chalega
@answer 2
@explain `chain.doFilter` hi agle filter aur end mein `DispatcherServlet` tak le jaata hai. Call nahi kiya toh chain wahin khatam. Short-circuit karna hai toh status aur body khud set karo (jaise 401).
:::

::: quiz
@q Teen interceptors A, B, C is order mein registered hain. C ka `preHandle` `false` lautata hai. Kaunse `afterCompletion` chalenge, aur kis order mein?
@options
- A, B, C
- Sirf C
- B, phir A
- Koi nahi
@answer 3
@explain `afterCompletion` sirf un interceptors ke liye chalta hai jinka `preHandle` `true` laut chuka (A aur B), aur ulte order mein. C ka nahi chalega, aur controller aur `postHandle` bhi nahi chalenge.
:::

::: quiz
@q Template Method pattern mein base class ka skeleton method aur steps kaise declare karne chahiye?
@options
- Skeleton `public abstract`, steps `public`
- Skeleton `public final`; steps `protected abstract`, hooks `protected` default ke saath
- Skeleton `private static`, steps `public final`
- Skeleton `protected` non-final, taaki subclass flow customize kar sake
@answer 2
@explain Skeleton `final` taaki koi subclass flow reorder ya step skip na kare. Steps `protected` taaki bahar se seedhe call na hon. Abstract steps zaroori hain, hooks optional.
:::

::: quiz
@q Ye kya print karega?
```java
import java.util.*;

public class Q7 {
    static final class Squares extends AbstractList<Integer> {
        @Override public Integer get(int i) { return i * i; }
        @Override public int size() { return 4; }
    }

    public static void main(String[] args) {
        List<Integer> sq = new Squares();
        System.out.print(sq.contains(9) + " ");
        try {
            sq.set(0, 5);
            System.out.println(sq);
        } catch (UnsupportedOperationException e) {
            System.out.println("UOE");
        }
    }
}
```
@options
- `true [5, 1, 4, 9]`
- `true UOE`
- `false UOE`
- Compile error: `set` implement nahi kiya
@answer 2
@explain `contains` `AbstractList` ka template hai jo iterator aur `get` se chalta hai, toh 9 mil gaya. `set` ki default implementation `UnsupportedOperationException` phenkti hai; modifiable list chahiye toh `set` khud override karo. Compile error nahi, kyunki `set` abstract nahi hai.
:::

::: quiz
@q "Spring ka `JdbcTemplate` Template Method pattern use karta hai" — sabse sahi statement kaunsa hai?
@options
- Haan, har query ke liye `JdbcTemplate` ki subclass banake steps override karte hain
- Fixed flow template mein hai, par variable steps callbacks (`RowMapper` waghaira) se composition mein pass hote hain, subclassing se nahi
- Nahi, ye Singleton pattern hai kyunki ek bean hai
- Ye Chain of Responsibility hai kyunki queries chain hoti hain
@answer 2
@explain Skeleton (connection, statement, loop, exception translation, cleanup) fixed hai jaise Template Method mein, par variation callback objects se aata hai, jo Strategy jaisa composition hai. Ise "template + callback" kehte hain.
:::

::: quiz
@q Import flow mein 3 file formats aur 2 destinations (DB, S3) hain, aur koi bhi combination chahiye. Pure Template Method (har combination ek subclass) vs Strategy (`Parser` + `Sink` interfaces): kitni concrete classes?
@options
- Template Method 6, Strategy 5
- Template Method 5, Strategy 6
- Dono mein 6
- Template Method 3, Strategy 2
@answer 1
@explain Inheritance mein har combination ek class: 3 x 2 = 6, aur naya format aaye toh 2 aur. Composition mein 3 parsers + 2 sinks = 5, aur naya format sirf 1 class. Do axes pe variation ho toh Strategy (composition over inheritance).
:::
