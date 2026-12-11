# Machine coding: Snake & Ladder

Snake & Ladder machine-coding rounds mein aksar "warm-up" problem ki tarah aata hai: rules sabko pata hain, isliye requirements samajhne mein time nahi jaata, aur interviewer seedha dekhta hai ki tum **saaf modelling, validation, pluggable rules aur deterministic testing** kar paate ho ya nahi. Galti ye hoti hai ki log ise 40 line ke `while` loop mein likh dete hain jisme `Random`, board aur printing sab ek saath ho. Wo chal toh jaata hai, par "dice badlo", "exact 100 ka rule hatao", "isko test karke dikhao" pe toot jaata hai.

Is chapter mein [lld-04](#/topic/lld-04) ke process se ek extensible solution banayenge: validated board (Builder), dice aur end-rule Strategies, turn order, game state, aur ek game server jo bahut saare games ko ek doosre se alag rakhta hai.

## Problem statement

> Snake & Ladder game ka engine banao. Board pe snakes aur ladders configure ho sakte hain, N players baari baari dice phenkte hain, aur jo pehle last cell pe pahunche wo jeetta hai.
>
> Plain Java, in-memory, `main` mein demo. Output deterministic hona chahiye.

### Must-haves

1. **Board**: size configurable (default 100), snakes (head → tail, neeche) aur ladders (bottom → top, upar).
2. **Validation**: snake upar nahi ja sakta, ladder neeche nahi; ek cell pe do jumps nahi; jump cell 1 ya last cell se shuru nahi; **koi cycle ya chain nahi** (ladder ka top kisi snake ka head na ho).
3. **Players**: 2 ya zyada, fixed turn order. Sab cell 0 (board ke bahar) se shuru.
4. **Dice**: pluggable. Real game mein random, test/demo mein scripted ya seeded.
5. **Winning rule configurable**: exact landing chahiye (overshoot pe wahin ruko), ya overshoot bhi jeet, ya bounce back.
6. **Six pe extra turn** (configurable).
7. **Game state**: NOT_STARTED / IN_PROGRESS / FINISHED, har turn ka record, game khatam hone ke baad move reject.

### Good-to-haves

- Do dice, ya "teen six lagatar = turn cancel" rule.
- Game khatam hone ke baad bhi baaki players ke ranks.
- Game server jo bahut saare games ek saath chalaye.

## Clarifying questions

- **Start position?** Cell 0, yani board ke bahar. Pehli roll se hi board pe aate hain (kuch variants mein "6 aane pe hi shuru", wo extension hai).
- **Exact landing?** Configurable. Default: exact chahiye; 97 pe 5 aaya toh wahin ruko.
- **Ek cell pe do players?** Allowed, koi "kaatna" nahi (Ludo nahi hai).
- **Snake/ladder chain?** Nahi. Jump ke end pe doosra jump shuru nahi ho sakta. Isse cycles (ladder 10→30, snake 30→10) bhi apne aap ruk jaate hain, aur har move mein maximum ek jump hota hai.
- **Game kab khatam?** Pehla winner aate hi (ranks extension hai).
- **Six pe extra turn aur phir ladder?** Haan, jump lagne ke baad bhi extra turn milta hai. Winning move pe extra turn ka sawaal hi nahi.
- **Concurrency?** Ek game turn-based hai, ek waqt pe ek hi move. Concurrency tab aati hai jab server pe hazaaron games ek saath chalein: tab games ko ek doosre se isolate karna hai.

::: note
Is problem mein shared mutable state bahut kam hai. Ye bolna bhi ek signal hai: "Ek game ke andar concurrency relevant nahi, kyunki turns sequential hain. Server pe har game apna state rakhta hai aur ek game ek waqt pe ek hi thread pe chalta hai." Bina wajah har method pe `synchronized` lagana utna hi kamzor signal hai jitna race ko ignore karna.
:::

## Entities and relationships

| Class | Bucket | Kya hai |
|---|---|---|
| `Jump` | Value object (record) | Type (SNAKE/LADDER), from, to |
| `Player` | Value object (record) | Naam. Position player mein nahi, game mein hai |
| `TurnResult` | Value object (record) | Ek turn ka record: kisne, kitna roll, kahan se kahan, kya hua |
| `JumpType`, `GameStatus` | Enum | Closed sets |
| `Board` + `Board.Builder` | Immutable entity + builder | Size + jumps; validation builder mein |
| `Dice` | Strategy | `RandomDice(seed)`, `ScriptedDice(...)` |
| `EndRule` | Strategy | `ExactLanding`, `OvershootWins`, `BounceBack` |
| `Game` | Entity / aggregate | Turn order, positions, history, status, winner |
| `GameServer` | Service | Games banana aur id se dhoondhna |

Ek modelling point: **position `Player` mein nahi, `Game` mein hai.** Ek hi player (user account) ek saath do games khel sakta hai; uski position har game ke liye alag hai. Player identity hai, position game ki state.

```mermaid
classDiagram
    class Game
    class Board
    class Jump
    class Player
    class Dice
    <<interface>> Dice
    class EndRule
    <<interface>> EndRule
    class GameServer
    GameServer "1" o-- "0..*" Game
    Game --> Board
    Game --> Dice
    Game --> EndRule
    Game "1" o-- "2..*" Player
    Board "1" *-- "0..*" Jump
    Dice <|.. RandomDice
    Dice <|.. ScriptedDice
    EndRule <|.. ExactLanding
    EndRule <|.. OvershootWins
    EndRule <|.. BounceBack
```

## Design decisions and patterns

**1. Builder for a validated, immutable board** ([lld-06](#/topic/lld-06)). `Board.builder(100).ladder(4, 14).snake(17, 7)...build()`. Har `snake()`/`ladder()` call local rules turant check karta hai (direction, range, duplicate start), aur `build()` global rule (koi jump doosre jump pe land na kare). Builder ke bina constructor mein 20 jumps ka list aata aur validation kahin aur bikhra hota. `build()` ke baad `Board` immutable (`Map.copyOf`), toh ek board object kai games share kar sakte hain bina kisi lock ke.

**2. Dice = Strategy** ([lld-09](#/topic/lld-09)). `interface Dice { int roll(); }`. `RandomDice(seed)` fixed seed ke saath reproducible hai (same seed = same game, debugging ke liye sona). `ScriptedDice(3, 6, 5, ...)` demo aur tests ke liye: tum exactly wahi scenario bana sakte ho jo dikhana hai (snake, ladder, overshoot, six). Do dice, loaded dice, ya network se aane wali dice: sab naye implementations.

**3. End rule = Strategy.** `EndRule.target(from, roll, size)` decide karta hai ki last cell ke paas kya hota hai. Teen implementations, `Game` mein koi `if (exactRule)` nahi. Six pe extra turn ek simple boolean flag hai, kyunki uska koi teesra variant nahi. Jab variants badhenge (teen six = cancel), tab use bhi `TurnRule` strategy bana denge. Pehle se nahi.

**4. Game ek aggregate hai.** Turn order ek `ArrayDeque<Player>`: `poll()` se current player, normal turn pe `addLast`, six pe `addFirst` (wahi player dobara). Index arithmetic (`(i + 1) % n`) se ye zyada saaf hai, aur "player beech mein leave kare" bhi easy ho jaata hai (bas deque se hatao).

**5. `playTurn()` print nahi karta,** `TurnResult` return karta hai. Driver decide karta hai ki use console pe dikhana hai, UI pe ya websocket pe. Service/aggregate mein `System.out` [lld-04](#/topic/lld-04) wala classic mistake hai.

**6. Exceptions**: `InvalidBoardException` (config galat), `GameOverException` (khatam game pe move). Programming errors ke liye `IllegalArgumentException` (do se kam players, duplicate player).

**Jo nahi kiya**: `Cell` class jisme har cell ka object ho (100 objects jinka koi behaviour nahi; `Map<Integer, Jump>` kaafi hai), `Snake` aur `Ladder` alag classes (dono ka behaviour same hai: "yahan aaye toh wahan jao"; ek `Jump` + type enum kaafi). Agar interviewer "har snake ka alag behaviour" maange (jaise poison snake jo ek turn skip karwaye), tab `Jump` ko interface banao.

## Java code

```java run
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicLong;

// ===================== enums / value objects =====================
enum JumpType { SNAKE, LADDER }
enum GameStatus { NOT_STARTED, IN_PROGRESS, FINISHED }

record Jump(JumpType type, int from, int to) {}
record Player(String name) {}
record TurnResult(Player player, int roll, int from, int to, String note) {
    @Override public String toString() {
        return String.format("%-5s rolled %d: %3d -> %3d%s", player.name(), roll, from, to, note.isEmpty() ? "" : "  (" + note + ")");
    }
}

// ===================== exceptions =====================
class InvalidBoardException extends RuntimeException {
    InvalidBoardException(String message) { super(message); }
}
class GameOverException extends RuntimeException {
    GameOverException(String message) { super(message); }
}

// ===================== board (immutable, validated by its builder) =====================
final class Board {
    private final int size;
    private final Map<Integer, Jump> jumps;                 // start cell -> jump

    private Board(int size, Map<Integer, Jump> jumps) { this.size = size; this.jumps = Map.copyOf(jumps); }

    int size() { return size; }
    Optional<Jump> jumpAt(int cell) { return Optional.ofNullable(jumps.get(cell)); }

    static Builder builder(int size) { return new Builder(size); }

    static final class Builder {
        private final int size;
        private final Map<Integer, Jump> jumps = new TreeMap<>();

        Builder(int size) {
            if (size < 10) throw new InvalidBoardException("board needs at least 10 cells");
            this.size = size;
        }

        Builder snake(int head, int tail) {
            if (head <= tail) throw new InvalidBoardException("snake " + head + "->" + tail + " must go down");
            return add(new Jump(JumpType.SNAKE, head, tail));
        }

        Builder ladder(int bottom, int top) {
            if (bottom >= top) throw new InvalidBoardException("ladder " + bottom + "->" + top + " must go up");
            return add(new Jump(JumpType.LADDER, bottom, top));
        }

        private Builder add(Jump j) {
            if (j.from() <= 1 || j.from() >= size) throw new InvalidBoardException("jump cannot start at " + j.from());
            if (j.to() < 1 || j.to() > size) throw new InvalidBoardException("jump cannot end at " + j.to());
            if (jumps.containsKey(j.from())) throw new InvalidBoardException("cell " + j.from() + " already has a jump");
            jumps.put(j.from(), j);
            return this;
        }

        Board build() {
            // No chains: a jump may not land on the start of another jump.
            // That also rules out cycles (ladder 10->30 + snake 30->10) and keeps one jump per move.
            for (Jump j : jumps.values())
                if (jumps.containsKey(j.to()))
                    throw new InvalidBoardException(j.type() + " " + j.from() + "->" + j.to() + " lands on another jump");
            return new Board(size, jumps);
        }
    }
}

// ===================== strategies =====================
interface Dice { int roll(); }

class RandomDice implements Dice {
    private final Random random;
    RandomDice(long seed) { this.random = new Random(seed); }     // fixed seed = reproducible game
    @Override public int roll() { return random.nextInt(6) + 1; }
}

class ScriptedDice implements Dice {                                // for demos and tests
    private final Deque<Integer> values = new ArrayDeque<>();
    ScriptedDice(int... rolls) { for (int r : rolls) values.add(r); }
    @Override public int roll() {
        if (values.isEmpty()) throw new IllegalStateException("script ran out of rolls");
        return values.poll();
    }
}

interface EndRule {                                                 // what happens near the last cell
    int target(int from, int roll, int size);
    String name();
}

class ExactLanding implements EndRule {
    @Override public int target(int from, int roll, int size) { return from + roll > size ? from : from + roll; }
    @Override public String name() { return "exact"; }
}

class OvershootWins implements EndRule {
    @Override public int target(int from, int roll, int size) { return Math.min(from + roll, size); }
    @Override public String name() { return "overshoot"; }
}

class BounceBack implements EndRule {
    @Override public int target(int from, int roll, int size) {
        int t = from + roll;
        return t > size ? size - (t - size) : t;
    }
    @Override public String name() { return "bounce"; }
}

// ===================== game (one aggregate, confined to one thread at a time) =====================
final class Game {
    private final String id;
    private final Board board;
    private final Dice dice;
    private final EndRule endRule;
    private final boolean extraTurnOnSix;
    private final Deque<Player> turnOrder = new ArrayDeque<>();
    private final Map<Player, Integer> positions = new LinkedHashMap<>();
    private final List<TurnResult> history = new ArrayList<>();
    private GameStatus status = GameStatus.NOT_STARTED;
    private Player winner;

    Game(String id, Board board, List<Player> players, Dice dice, EndRule endRule, boolean extraTurnOnSix) {
        if (players.size() < 2) throw new IllegalArgumentException("need at least 2 players");
        if (new HashSet<>(players).size() != players.size()) throw new IllegalArgumentException("duplicate player");
        this.id = id; this.board = board; this.dice = dice; this.endRule = endRule; this.extraTurnOnSix = extraTurnOnSix;
        for (Player p : players) { turnOrder.add(p); positions.put(p, 0); }   // 0 = off the board
    }

    synchronized TurnResult playTurn() {
        if (status == GameStatus.FINISHED) throw new GameOverException("game " + id + " is over, winner " + winner.name());
        status = GameStatus.IN_PROGRESS;
        Player p = turnOrder.poll();
        int roll = dice.roll();
        int from = positions.get(p);
        int to = endRule.target(from, roll, board.size());
        String note = to == from ? "needs exact roll" : "";
        Optional<Jump> jump = board.jumpAt(to);
        if (jump.isPresent()) {
            note = (jump.get().type() == JumpType.SNAKE ? "snake to " : "ladder to ") + jump.get().to();
            to = jump.get().to();
        }
        positions.put(p, to);
        if (to == board.size()) {
            status = GameStatus.FINISHED;
            winner = p;
            note = note.isEmpty() ? "WINS" : note + ", WINS";
        } else if (roll == 6 && extraTurnOnSix) {
            turnOrder.addFirst(p);                                   // same player goes again
            note = note.isEmpty() ? "six, roll again" : note + ", six, roll again";
        } else {
            turnOrder.addLast(p);
        }
        TurnResult r = new TurnResult(p, roll, from, to, note);
        history.add(r);
        return r;
    }

    synchronized Player playToEnd(int maxTurns) {
        while (status != GameStatus.FINISHED) {
            if (history.size() >= maxTurns) throw new IllegalStateException("no winner in " + maxTurns + " turns");
            playTurn();
        }
        return winner;
    }

    synchronized GameStatus status() { return status; }
    synchronized int turnsPlayed() { return history.size(); }
    synchronized Map<String, Integer> positions() {
        Map<String, Integer> m = new LinkedHashMap<>();
        positions.forEach((p, pos) -> m.put(p.name(), pos));
        return m;
    }
    String id() { return id; }
}

// ===================== many games on one server =====================
final class GameServer {
    private final Map<String, Game> games = new ConcurrentHashMap<>();
    private final AtomicLong seq = new AtomicLong();

    Game create(Board board, List<Player> players, Dice dice, EndRule rule) {
        String id = "G-" + seq.incrementAndGet();
        Game g = new Game(id, board, players, dice, rule, true);
        games.put(id, g);
        return g;
    }

    Game get(String id) {
        Game g = games.get(id);
        if (g == null) throw new NoSuchElementException("no game " + id);
        return g;
    }
}

// ===================== driver =====================
public class Main {
    static void attempt(String label, Runnable action) {
        try {
            action.run();
            System.out.println(label + " -> ok");
        } catch (InvalidBoardException | IllegalArgumentException | GameOverException e) {
            System.out.println(label + " -> rejected: " + e.getMessage());
        }
    }

    static Board classicBoard() {
        return Board.builder(100)
                .ladder(4, 14).ladder(9, 31).ladder(21, 42).ladder(28, 84).ladder(51, 67).ladder(72, 91).ladder(80, 99)
                .snake(17, 7).snake(54, 34).snake(62, 19).snake(64, 60).snake(87, 36).snake(93, 73).snake(95, 75).snake(98, 79)
                .build();
    }

    public static void main(String[] args) throws Exception {
        System.out.println("-- 1. board validation");
        attempt("snake going up", () -> Board.builder(100).snake(10, 40));
        attempt("snake on the last cell", () -> Board.builder(100).snake(100, 5));
        attempt("two jumps on cell 30", () -> Board.builder(100).ladder(30, 50).snake(30, 2));
        attempt("ladder 10->30 + snake 30->10", () -> Board.builder(100).ladder(10, 30).snake(30, 10).build());
        attempt("classic board", Main::classicBoard);

        System.out.println("-- 2. scripted game on a 30-cell board, exact landing, six = extra turn");
        Board small = Board.builder(30).ladder(3, 22).ladder(11, 26).snake(27, 1).snake(21, 9).snake(17, 4).build();
        Player asha = new Player("Asha"), ravi = new Player("Ravi");
        Game g = new Game("demo", small, List.of(asha, ravi),
                new ScriptedDice(3, 6, 5, 5, 5, 2, 2, 6, 2), new ExactLanding(), true);
        while (g.status() != GameStatus.FINISHED) System.out.println(g.playTurn());
        System.out.println("final positions: " + g.positions());
        attempt("one more turn", g::playTurn);

        System.out.println("-- 3. end rules from cell 97 with a roll of 5");
        for (EndRule rule : List.of(new ExactLanding(), new OvershootWins(), new BounceBack()))
            System.out.println(rule.name() + " -> " + rule.target(97, 5, 100));

        System.out.println("-- 4. seeded random game on the classic board");
        Game seeded = new Game("seeded", classicBoard(),
                List.of(new Player("Asha"), new Player("Ravi"), new Player("Meera")),
                new RandomDice(42), new ExactLanding(), true);
        Player w = seeded.playToEnd(1_000);
        System.out.println("winner " + w.name() + " after " + seeded.turnsPlayed() + " turns, positions " + seeded.positions());

        System.out.println("-- 5. game server: 8 games in parallel, each confined to its own task");
        GameServer server = new GameServer();
        List<Game> games = new ArrayList<>();
        for (int i = 1; i <= 8; i++)
            games.add(server.create(classicBoard(), List.of(new Player("P1"), new Player("P2"), new Player("P3")),
                    new RandomDice(1000 + i), new ExactLanding()));
        Map<String, String> parallel = new ConcurrentHashMap<>();
        try (ExecutorService pool = Executors.newFixedThreadPool(4)) {
            for (Game game : games)
                pool.submit(() -> parallel.put(game.id(), game.playToEnd(10_000).name() + " in " + game.turnsPlayed()));
        }
        Map<String, String> sequential = new TreeMap<>();               // same seeds, one thread
        for (int i = 1; i <= 8; i++) {
            Game again = new Game("G-" + i, classicBoard(), List.of(new Player("P1"), new Player("P2"), new Player("P3")),
                    new RandomDice(1000 + i), new ExactLanding(), true);
            sequential.put(again.id(), again.playToEnd(10_000).name() + " in " + again.turnsPlayed());
        }
        System.out.println("finished games: " + parallel.size());
        System.out.println("parallel results == sequential results: " + new TreeMap<>(parallel).equals(sequential));
        System.out.println("G-1: " + parallel.get("G-1") + ", G-8: " + parallel.get("G-8"));
    }
}
```

```output
-- 1. board validation
snake going up -> rejected: snake 10->40 must go down
snake on the last cell -> rejected: jump cannot start at 100
two jumps on cell 30 -> rejected: cell 30 already has a jump
ladder 10->30 + snake 30->10 -> rejected: LADDER 10->30 lands on another jump
classic board -> ok
-- 2. scripted game on a 30-cell board, exact landing, six = extra turn
Asha  rolled 3:   0 ->  22  (ladder to 22)
Ravi  rolled 6:   0 ->   6  (six, roll again)
Ravi  rolled 5:   6 ->  26  (ladder to 26)
Asha  rolled 5:  22 ->   1  (snake to 1)
Ravi  rolled 5:  26 ->  26  (needs exact roll)
Asha  rolled 2:   1 ->  22  (ladder to 22)
Ravi  rolled 2:  26 ->  28
Asha  rolled 6:  22 ->  28  (six, roll again)
Asha  rolled 2:  28 ->  30  (WINS)
final positions: {Asha=30, Ravi=28}
one more turn -> rejected: game demo is over, winner Asha
-- 3. end rules from cell 97 with a roll of 5
exact -> 97
overshoot -> 100
bounce -> 98
-- 4. seeded random game on the classic board
winner Asha after 92 turns, positions {Asha=100, Ravi=84, Meera=82}
-- 5. game server: 8 games in parallel, each confined to its own task
finished games: 8
parallel results == sequential results: true
G-1: P1 in 73, G-8: P2 in 122
```

Output ka scripted section ek baar line by line padho: Asha ki pehli roll 3 se ladder pe 22 (ladder ka bottom 3 hai). Ravi ko 6 aaya toh dobara khela aur 11 ke ladder se 26. Asha 27 pe gayi aur snake ne 1 pe bheja. Ravi 26 pe tha, 5 aaya, 31 board se bahar, toh exact rule mein wahin raha. Aakhir mein Asha ne 6 (extra turn) aur phir 2 se exactly 30 pe jeeta. Ye saare cases ek hi chhote script se cover ho gaye: yahi scripted dice ka fayda hai.

## Walkthrough

### Board banana

`Board.builder(size)` → `snake()`/`ladder()` har call pe direction aur range check → `add()` duplicate start check → `build()` mein chain/cycle check → immutable `Board`. Cycle check ke liye graph algorithm nahi chahiye: kyunki rule hai "jump ka end kabhi kisi jump ka start nahi", har move mein zyada se zyada ek jump lagta hai, aur cycle banne ka raasta hi band. Ladder 10→30 + snake 30→10 wala case demo mein reject hua.

::: tip
Agar interviewer chains allow kare (ladder ka top snake ka head ho sakta hai), toh jumps ek directed graph hain (har node ki out-degree max 1) aur cycle check simple hai: har start se `to` follow karo, visited set rakho, dobara wahi node aaye toh cycle. Move ke time bhi loop chalana padega, aur ek limit rakhni padegi.
:::

### Ek turn (`playTurn`)

1. Game FINISHED hai toh `GameOverException`.
2. `turnOrder.poll()` se current player, `dice.roll()`.
3. `endRule.target(from, roll, size)` se naya cell (exact rule mein overshoot pe `from` hi).
4. `board.jumpAt(to)` se snake/ladder, ho toh `to = jump.to()`.
5. Position update. Last cell → FINISHED + winner. Six aur extra-turn flag → `addFirst`. Warna `addLast`.
6. `TurnResult` history mein, aur return.

Sab kuch ek method mein, aur sab state `Game` ke andar. `playToEnd(maxTurns)` ek safety limit ke saath loop hai: bounce-back ya bahut snakes wale board pe game theoretically bahut lamba chal sakta hai, aur test mein infinite loop se behtar hai ek clear exception.

### Seeded random game

`new RandomDice(42)` ke saath game har baar same chalta hai: `java.util.Random` ka algorithm (linear congruential generator) Java spec mein fixed hai, isliye same seed same sequence deta hai, har JVM pe. Isliye output mein "winner Asha after 92 turns" hamesha same aayega. Production mein seed nahi denge (ya secure random lenge), par bug report ke saath seed log karoge toh poora game replay ho sakta hai.

### Is problem ka 60–90 minute budget

| Minute | Kya | Output |
|---|---|---|
| 0–6 | Rules clarify: start cell, exact landing, six, chains, game end | Assumptions comment |
| 6–12 | Entities + diagram | `Jump`, `Player`, `Board`, `Game`, `Dice`, `EndRule` |
| 12–30 | `Board.Builder` + validation, `ScriptedDice`, `ExactLanding` | Board ban raha hai, galat configs reject |
| 30–50 | `Game.playTurn()`, turn order, status, `TurnResult` | Scripted game chal raha hai (vertical slice) |
| 50–65 | Baaki `EndRule`s, `RandomDice(seed)`, `playToEnd` | Demo sections 3 aur 4 |
| 65–80 | `GameServer`, isolation demo, edge cases | Demo poora |
| 80–90 | Cleanup, assumptions update, extension plan | Review ke liye ready |

Minute 30–50 sabse important hai: scripted dice ke saath ek poora game chalna chahiye, chahe abhi sirf exact rule ho. Baaki rules us working slice pe nayi classes hain.

### Tests jo likhne chahiye

Scripted dice ki wajah se tests ek line mein exact scenario bana dete hain. JUnit 5 ho toh (classpath chahiye, isliye yahan compile check nahi):

```java nocheck
import static org.junit.jupiter.api.Assertions.*;

import java.util.List;
import org.junit.jupiter.api.Test;

class GameTest {
    private final Board board = Board.builder(30).ladder(3, 22).snake(27, 1).build();
    private final Player a = new Player("A"), b = new Player("B");

    private Game game(EndRule rule, int... rolls) {
        return new Game("t", board, List.of(a, b), new ScriptedDice(rolls), rule, true);
    }

    @Test void ladderAtTheBottomCellIsClimbed() {
        assertEquals(22, game(new ExactLanding(), 3).playTurn().to());
    }

    @Test void snakeSendsThePlayerDown() {
        Game g = game(new ExactLanding(), 3, 1, 5);         // A: 22, B: 1, A: 27 -> snake to 1
        for (int i = 0; i < 3; i++) g.playTurn();
        assertEquals(1, g.positions().get("A"));
    }

    @Test void overshootKeepsThePlayerInPlaceUnderExactRule() {
        Game g = game(new ExactLanding(), 3, 1, 6, 5);      // A: 22, B: 1, A: 28 (six), A: 33 > 30 -> stays
        for (int i = 0; i < 4; i++) g.playTurn();
        assertEquals(28, g.positions().get("A"));
    }

    @Test void sixGivesTheSamePlayerAnotherTurn() {
        Game g = game(new ExactLanding(), 6, 2);
        assertEquals(a, g.playTurn().player());
        assertEquals(a, g.playTurn().player());
    }

    @Test void chainedJumpIsRejected() {
        assertThrows(InvalidBoardException.class, () -> Board.builder(30).ladder(3, 22).snake(22, 2).build());
    }
}
```

Har test ek rule pe hai, aur koi test `Random` pe depend nahi karta. Seeded game ka test bhi likh sakte ho ("seed 42 → Asha 92 turns mein"), par wo regression test hai: rules badle toh number badlega, aur ye theek hai.

## Concurrency

Ek game ke andar concurrency **relevant nahi hai**: turns sequential hain, aur rules hi kehte hain ki ek waqt pe ek player. Isliye design ka focus ye hai ki concurrency ki zaroorat hi na pade:

- `Board` **immutable** hai. Kai games ek board object share karein toh bhi koi race nahi.
- `Player`, `Jump`, `TurnResult` records hain: immutable.
- Saari mutable state (`positions`, `turnOrder`, `history`, `status`) ek `Game` object ke andar hai, kisi `static` field mein nahi.

### Server pe bahut saare games

Ab socho ek game server hai jisme 10,000 games ek saath chal rahe hain, aur players HTTP/websocket se moves bhejte hain. Do cheezein chahiye:

1. **Games ek doosre se isolate**: game A ka state game B ke thread ko kabhi na dikhe. Hamare design mein har `Game` apna state rakhta hai, `GameServer` sirf `ConcurrentHashMap<String, Game>` mein unhe id se rakhta hai ([mt-09](#/topic/mt-09)), aur ids `AtomicLong` se ([mt-05](#/topic/mt-05)).
2. **Ek game ke andar moves serialise**: ek player ne "roll" do baar click kiya, ya do devices se request aayi. `playTurn()` `synchronized` hai, toh ek game pe ek waqt pe ek hi turn chalega. Lock per game hai, isliye game A ka lock game B ko nahi rokta.

Demo ka section 5 yahi dikhata hai: 8 games 4 threads pe parallel chale, aur result **exactly wahi** aaya jo same seeds ke saath sequential chalane pe aata (`parallel results == sequential results: true`). Agar games ne koi state share kiya hota (jaise `static Random` ya `static Map<Player, Integer> positions`), toh results seeds se match nahi karte aur har run alag aata. Isolation ka test yahi hai.

### Alternatives for the server

| Approach | Kaise | Kab |
|---|---|---|
| Lock per game (hamara) | `synchronized` methods on `Game` | Simple, games kam contention wale |
| Thread confinement / actor | Har game ka ek single-thread executor ya queue; moves us queue mein submit | Bahut games, fairness, koi lock nahi |
| Sharding by game id | `hash(gameId) % N` → N single-thread workers, har worker apne games chalaye | Lakhs games, predictable latency |
| Stateless server + store | State Redis/DB mein, move = read-modify-write with version check | Multi-instance, server restart pe game na khoye |

::: interview
"Agar dice server pe roll hota hai aur client sirf button dabata hai, toh cheating kaise rokoge?" Dice server-side hi rakho (client ka bheja number kabhi trust mat karo), aur move request mein `turnNumber` bhejo: server tab hi move le jab `turnNumber` current turn se match kare. Duplicate click/request same turn number ke saath aayega aur reject ho jaayega (idempotency).
:::

## Extensions the interviewer will ask for

### 1. "Do dice"

Nayi `Dice` implementation, `Game` mein zero change:

```java
import java.util.Random;

interface Dice { int roll(); }

class TwoDice implements Dice {
    private final Random random;
    TwoDice(long seed) { this.random = new Random(seed); }
    @Override public int roll() { return (random.nextInt(6) + 1) + (random.nextInt(6) + 1); }
}
```

Dhyan do: "six pe extra turn" ab "double pe extra turn" ban sakta hai. Tab `roll()` ko `int` ki jagah `Roll(int total, boolean bonus)` record return karna chahiye, taaki bonus ka faisla dice kare, game nahi.

### 2. "Teen six lagatar = turn cancel"

`Game` mein per-player consecutive-six counter, ya behtar: ek `TurnRule` strategy jo `(player, roll, history)` dekh ke bataye `EXTRA_TURN`, `NORMAL` ya `CANCEL_AND_PASS`. Cancel pe player ko teeno moves se pehle wali position pe wapas bhejna padega, toh history se wo position nikal sakte ho.

### 3. "Sab players ke ranks, sirf winner nahi"

Winner ko `turnOrder` se hata do aur `List<Player> ranking` mein jodo; game tab FINISHED jab sirf ek player bache. `status` aur `playTurn` ka end-condition badlega, baaki sab same.

### 4. "Special cells: skip a turn, teleport"

`Jump` ko interface `CellEffect` bana do: `apply(GameContext ctx, Player p)`. Snake/ladder ek implementation, `SkipTurn` doosra, `Teleport` teesra. `Board` `Map<Integer, CellEffect>` rakhe. Validation (chain/cycle) sirf position badalne wale effects pe lagegi.

### 5. "Game ko pause karke kal continue karna hai"

`Game` ka state (positions, turn order, status, dice seed + rolls used) ek snapshot record mein serialize karo (Memento-type idea). `ScriptedDice` jaisa approach replay ke liye bhi kaam aata hai: saare rolls store karo aur game ko dobara build karo.

### 6. "Undo last move"

`TurnResult` mein pehle se `from` aur `to` hai. Undo: last result pop, player ki position `from` pe, turn order wapas (extra turn tha toh `addFirst` ka ulta). Ye Command pattern ([lld-10](#/topic/lld-10)) ka chhota roop hai; poora version [Tic-Tac-Toe](#/topic/lld-m07) mein hai.

## Common mistakes

- **Ek `while` loop mein sab**: `Random`, board, rules aur printing ek method mein. Test nahi ho sakta, rule badla toh poora loop.
- **`new Random()` bina seed, demo mein**: har run alag output, interviewer bug reproduce nahi kar sakta. Dice inject karo.
- **Position `Player` class mein**: ek user do games mein nahi khel sakta, aur `Player` mutable ho jaata hai.
- **Board validation nahi**: snake 100 pe, ladder neeche, ek cell pe do jumps, ya ladder 10→30 + snake 30→10 se infinite loop.
- **Snake aur Ladder ki alag class hierarchy** jinme koi alag behaviour nahi. Ek `Jump` record + enum kaafi hai.
- **Overshoot rule hardcode**: `if (pos + roll > 100) continue;` andar dabaa diya. Variants aate hi `if-else` ka jungle.
- **`static` state**: `static int[] positions`. Server pe do games ek doosre ki positions badal denge.
- **Har method pe `synchronized` bina reason ke**, aur phir bhi `static` shared state. Lock aur data dono per-game hone chahiye.

## Quick recap

- Entities: `Board` (immutable, Builder se validated), `Jump` (record + type enum), `Player` (identity), `Game` (positions, turn order, history, status).
- Validation: direction, range, duplicate start, aur "jump kabhi doosre jump pe land na kare", jo cycles aur chains dono rokta hai.
- Dice aur end rule Strategies hain: `RandomDice(seed)`, `ScriptedDice` (deterministic demo/tests), `ExactLanding` / `OvershootWins` / `BounceBack`.
- Turn order `ArrayDeque`: normal turn `addLast`, six pe `addFirst`.
- `playTurn()` `TurnResult` return karta hai, print nahi karta.
- Ek game ke andar concurrency relevant nahi; server pe games isolated (koi shared mutable state nahi), har game pe apna lock, registry `ConcurrentHashMap`.
- Parallel run = sequential run (same seeds) isolation ka proof hai.

::: card
@q Snake & Ladder mein snakes aur ladders ko kaise model karoge?
@a Ek `Jump` record (type, from, to) aur `JumpType` enum. Dono ka behaviour same hai: "is cell pe aaye toh wahan jao". Alag `Snake`/`Ladder` classes tab jab unka behaviour alag ho. Board `Map<Integer, Jump>` rakhta hai, start cell se lookup O(1).
:::

::: card
@q Board validation mein kya kya check karoge?
@a Snake neeche jaaye, ladder upar; jump cell 1 ya last cell se shuru na ho; ek cell pe ek hi jump; aur koi jump doosre jump ke start pe land na kare. Aakhri rule chains aur cycles (ladder 10→30 + snake 30→10) dono rokta hai.
:::

::: card
@q Board ke liye Builder kyun?
@a Bahut saare jumps step by step add hote hain, har step pe local validation, aur `build()` pe global validation (chains). Result immutable `Board` hai jo kai games safely share kar sakte hain. Constructor mein list dene se validation bikhar jaata.
:::

::: card
@q Dice ko interface kyun banaya?
@a Taaki randomness bahar se inject ho. `RandomDice(seed)` reproducible games deta hai, `ScriptedDice` demo/tests mein exact scenario (snake, ladder, overshoot) banata hai. Do dice ya server-side dice bhi nayi class hai, `Game` nahi badalta.
:::

::: card
@q "Exact 100 chahiye ya nahi" ko configurable kaise banaya?
@a `EndRule` strategy: `target(from, roll, size)`. `ExactLanding` overshoot pe `from` lautata hai, `OvershootWins` `min(from+roll, size)`, `BounceBack` `size - (from+roll-size)`. Game mein koi `if` nahi.
:::

::: card
@q Player ki position `Player` class mein kyun nahi?
@a Position game ki state hai, player ki identity nahi. Ek user do games mein ho sakta hai, har game mein alag position. Isliye `Game` mein `Map<Player, Integer>`, aur `Player` immutable record.
:::

::: card
@q Six pe extra turn turn-order mein kaise implement kiya?
@a Turn order ek `ArrayDeque<Player>`. Current player `poll()` se nikalta hai; normal turn pe `addLast`, six pe `addFirst`, toh wahi player agla. Index arithmetic se saaf, aur player leave kare toh bas deque se hatao.
:::

::: card
@q Snake & Ladder mein concurrency kahan relevant hai?
@a Ek game ke andar nahi, turns sequential hain. Server pe hazaaron games ho toh: games ke beech koi shared mutable state nahi (board immutable, state per game), registry `ConcurrentHashMap`, aur ek game ke moves per-game lock ya single-thread queue se serialise, taaki double-click do turns na chala de.
:::

::: card
@q Seeded `Random` ka kya fayda hai?
@a Same seed se same sequence, har JVM pe (algorithm Java spec mein fixed hai). Bug report ke saath seed log karo toh poora game replay ho jaata hai, aur demo ka output fixed rehta hai.
:::

::: card
@q Ye kaise prove karoge ki games isolated hain?
@a Same seeds ke saath games ko thread pool pe parallel chalao aur phir sequentially; results match hone chahiye. Kahin `static` shared state hota toh parallel results seeds se match nahi karte.
:::

::: card
@q `playTurn()` void hona chahiye aur andar print kare, ya kuch return kare?
@a `TurnResult` record return kare (player, roll, from, to, note). Printing driver ka kaam hai. Isse engine console, UI ya websocket sabke saath chalta hai aur tests result pe assert kar sakte hain.
:::

::: quiz
@q Board pe ladder 10→30 aur snake 30→10 hain. Hamara `build()` kya karega?
@options
- Allow karega, game mein player 10 aur 30 ke beech ghoomta rahega
- Reject karega, kyunki ek jump doosre jump ke start pe land kar raha hai
- Snake ko ignore karega
- Sirf runtime pe infinite loop detect karega
@answer 2
@explain Rule "jump ka end kisi jump ka start nahi ho sakta" chains aur cycles dono ko build time pe hi rok deta hai, aur har move mein max ek jump guarantee karta hai.
:::

::: quiz
@q Player cell 97 pe hai, roll 5 aaya, board 100 ka hai. `BounceBack` rule mein player kahan jaayega (koi jump nahi)?
@options
- 97
- 100
- 98
- 2
@answer 3
@explain 97 + 5 = 102, jo 100 se 2 zyada hai, toh 100 se 2 wapas: 98. `ExactLanding` mein 97 hi rehta, `OvershootWins` mein 100.
:::

::: quiz
@q Demo ko deterministic rakhne ka sahi tareeka?
@options
- `Math.random()` aur output ko sort karna
- `Dice` interface inject karna: `ScriptedDice` ya `RandomDice(fixedSeed)`
- `Thread.sleep` se timing control karna
- Har run ke baad output ko manually check karna
@answer 2
@explain Randomness ek dependency hai; use inject karo. Scripted dice exact scenario deti hai, fixed seed reproducible random game.
:::

::: quiz
@q Server pe 10,000 games chal rahe hain. Kaunsa design galat hai?
@options
- Har game ka apna state, registry `ConcurrentHashMap<String, Game>`
- Har game pe `synchronized playTurn()`
- `static Map<Player, Integer> positions` jo saare games share karein
- Har game id ko ek single-thread worker pe hash karna
@answer 3
@explain Static shared map mein ek player do games mein ho toh positions ek doosre ko overwrite karengi, aur sab games ek hi shared state pe race karenge. Baaki teeno valid isolation approaches hain.
:::

::: quiz
@q Turn order ke liye `ArrayDeque<Player>` mein six aane pe kya karte hain?
@options
- `addLast(player)`
- `addFirst(player)`
- Player ko hata dete hain
- Deque ko reverse karte hain
@answer 2
@explain `poll()` se current player nikla tha; `addFirst` use wapas aage rakh deta hai, toh agla `poll()` wahi player dega. Normal turn pe `addLast`.
:::

::: quiz
@q Snake aur Ladder ke liye alag classes kab banana theek hai?
@options
- Hamesha, kyunki OOP mein har noun ek class hai
- Jab unka behaviour alag ho, jaise poison snake jo turn skip karwaye
- Kabhi nahi
- Jab board 100 se bada ho
@answer 2
@explain Sirf data (from, to) alag ho toh ek record + enum kaafi hai. Behaviour alag hone lage toh `CellEffect` jaisa interface aur alag implementations.
:::

::: quiz
@q Do devices se same player ka "roll" request ek saath aaya. Double turn rokne ka sabse simple tareeka (single JVM)?
@options
- Client pe button disable karna
- `playTurn()` ko per-game lock (`synchronized`) se serialise karna aur request mein turn number check karna
- `Random` ko `ThreadLocalRandom` se badalna
- Board ko `volatile` banana
@answer 2
@explain Per-game lock ek waqt pe ek turn chalata hai, aur turn number check duplicate request ko reject karta hai (idempotency). Client-side disable kabhi kaafi nahi.
:::
