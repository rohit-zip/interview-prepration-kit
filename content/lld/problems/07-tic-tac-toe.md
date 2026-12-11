# Machine coding: Tic-Tac-Toe

Tic-Tac-Toe itna chhota game hai ki log sochte hain "isme design kya hai?". Interviewer ka asli test yahin hai: 3x3 ka hardcoded solution 15 minute mein likh doge, par jaise hi wo bolta hai "ab N x N karo, 3 players, undo chahiye, aur ek bot bhi", toh dikhta hai ki code ne pehle se socha tha ya nahi. Is problem ke teen classic sawaal hain: **win check O(1) mein kaise**, **undo kaise** (Command pattern), aur **player ka input kahan se aaye** (Strategy).

Is chapter mein [lld-04](#/topic/lld-04) ke process se ek N x N, multi-player, undo-capable engine banayenge, jisme human aur bot ek hi interface ke peeche hain, aur draw ko jaldi detect bhi karte hain.

## Problem statement

> Tic-Tac-Toe game banao. Board N x N, do ya zyada players, har player ka ek symbol. Jo pehle poori row, column ya diagonal bhare wo jeeta. Board bhar gaya aur koi nahi jeeta toh draw.
>
> Plain Java, in-memory. `main` mein demo, output deterministic.

### Must-haves

1. **Board N x N** (N ≥ 3), **2+ players** with unique symbols, fixed turn order.
2. **Move validation**: board ke bahar, bhari hui cell, galat player ki baari, game khatam hone ke baad move: sab reject.
3. **Win check O(1) per move**: har move ke baad poora board scan nahi.
4. **Draw detection**.
5. **Undo** last move (multiple levels).
6. **Pluggable player strategy**: human (input se), simple bot. Demo mein human input ek script se simulate.

### Good-to-haves

- Early draw: jab koi bhi line ab jeet hi nahi sakti, game wahin draw.
- K-in-a-row (Gomoku jaisa: 15x15 board, 5 in a row).
- Online play: do devices se moves, server pe game.

## Clarifying questions

- **Win condition N x N pe?** Poori line (N in a row). K-in-a-row extension hai.
- **Kitne players?** 2 ya zyada, har ek ka unique symbol. Teen players mein bhi rule same: kisi ek ki poori line.
- **Undo kaun kar sakta hai?** Demo mein koi bhi; undo ke baad jisne wo move kiya tha, wahi dobara khelega. Jeeta hua game undo ho sakta hai (status wapas IN_PROGRESS).
- **Invalid human input pe?** Error dikhao aur dobara poochho, game crash nahi.
- **Bot kitna smart?** Simple aur deterministic: jeet sakta hai toh jeeto, warna opponent ki jeet block karo, warna centre, warna pehli khaali cell. Minimax extension hai.
- **Draw kab?** Default: board full. Option: early draw jab har line mein do alag players ke marks hon.
- **Concurrency?** Ek local game mein nahi. Online game mein ek hi turn ke liye do requests (double click, do devices) aa sakti hain: exactly ek accept honi chahiye.

## Entities and relationships

| Class | Bucket | Kya hai |
|---|---|---|
| `Cell` | Value object (record) | Row, col |
| `Player` | Value object (record) | Naam, symbol, `MoveStrategy` |
| `GameStatus` | Enum | IN_PROGRESS, WON, DRAW |
| `Board` | Entity | Grid + **line counters**; place/remove O(1) |
| `BoardView` | Interface | Read-only view jo strategies ko milta hai |
| `MoveStrategy` | Strategy | `ScriptedHuman`, `SimpleBot` |
| `Command` / `MoveCommand` | Command | Ek move: execute + undo |
| `Game` | Aggregate | Board, players, turn, status, history (undo stack) |
| `InvalidMoveException` | Exception | Saare move-level errors |

```mermaid
classDiagram
    class Game
    class Board
    class BoardView
    <<interface>> BoardView
    class MoveStrategy
    <<interface>> MoveStrategy
    class Command
    <<interface>> Command
    class MoveCommand
    class Player
    Game --> Board
    Game "1" o-- "2..*" Player
    Game "1" *-- "0..*" MoveCommand : history
    Player --> MoveStrategy
    BoardView <|.. Board
    MoveStrategy ..> BoardView : reads
    MoveStrategy <|.. ScriptedHuman
    MoveStrategy <|.. SimpleBot
    Command <|.. MoveCommand
    MoveCommand --> Board
```

## Design decisions and patterns

### 1. O(1) win check: line counters

Naive approach: har move ke baad poora board scan, O(N²). Ya sirf us cell ki row, column aur diagonals check karo, O(N). Behtar: **har player ke liye har line ka counter**.

- Lines: N rows + N columns + 2 diagonals = `2N + 2`. Index: row `r` → `r`, column `c` → `N + c`, main diagonal → `2N`, anti-diagonal → `2N + 1`.
- `count[player][line]`: us line mein us player ke kitne marks hain.
- Cell `(r, c)` pe move: uski 2 se 4 lines ke counters `++`. Koi counter `N` ho gaya → jeet.
- Cell main diagonal pe hai agar `r == c`, anti-diagonal pe agar `r + c == N - 1`.

Har move pe max 4 counters badalte hain: **O(1) time**, aur memory O(players × N). Undo mein wahi counters `--`.

Demo ke pehle game pe dry run (3x3, lines: row0..row2, col0..col2, diag, anti):

| Move | Cell | Lines jo touch hui | Counters ke baad |
|---|---|---|---|
| Asha X | (0,0) | row0, col0, diag | X: row0=1, col0=1, diag=1 |
| Ravi O | (0,1) | row0, col1 | O: row0=1, col1=1. row0 mein ab X aur O dono: **dead** |
| Asha X | (1,1) | row1, col1, diag, anti | X: row1=1, col1=1, diag=2, anti=1. col1 dead |
| Ravi O | (0,2) | row0, col2, anti | O: row0=2, col2=1, anti=1. anti dead |
| Asha X | (2,2) | row2, col2, diag | X: diag=**3 = N**, jeet |

Har row mein 2–4 updates, koi scan nahi. Aur dhyan do: (0,2) anti-diagonal pe hai kyunki 0 + 2 = N - 1, aur centre (1,1) dono diagonals pe.

::: tip
Sirf 2 players ho toh ek aur purani trick: ek hi `int[] lines`, player 1 ke liye `+1`, player 2 ke liye `-1`. `abs(lines[i]) == N` matlab jeet. Interview mein ye bolna achha hai, par 3+ players pe ye kaam nahi karta, isliye hamara code per-player counters rakhta hai.
:::

### 2. Early draw: "dead lines"

Ek line tab "dead" hai jab usme **do alag players** ke marks hon: ab koi use poora nahi kar sakta. Har line ke liye `distinct[line]` (kitne alag players ka mark hai) rakhte hain. Jab kisi player ka counter us line pe 0 → 1 hota hai, `distinct++`; distinct 2 hua toh `deadLines++`. Saari `2N + 2` lines dead → koi jeet nahi sakta → draw. Ye bhi O(1) per move hai, aur undo mein exactly ulta chalta hai. Demo mein early rule ne 8 moves pe draw bola, plain rule ne 9 pe.

### 3. Undo = Command pattern ([lld-10](#/topic/lld-10))

Har move ek `MoveCommand` object hai jo jaanta hai ki khud ko kaise `execute()` aur `undo()` karna hai. `Game` ek `Deque<MoveCommand>` stack rakhta hai: move pe `push`, undo pe `pop` + `undo()`. Undo ke baad turn usi player ko jaata hai jisne move kiya tha, aur status IN_PROGRESS. Redo chahiye toh doosra stack (extensions dekho).

Undo ke liye poore board ki copy (snapshot) bhi rakh sakte the. Par N x N board aur 100 moves pe wo O(N²) memory per move hai; command sirf ek cell aur player rakhta hai, aur counters ko reverse karna O(1) hai.

### 4. Player input = Strategy ([lld-09](#/topic/lld-09))

`MoveStrategy.nextMove(BoardView view, int me)`. Human ka input console se aaye, test script se, ya network se: sab implementations. `SimpleBot` bhi wahi interface. `Game.autoPlay()` ko farak nahi padta ki saamne insaan hai ya bot.

Strategy ko `Board` nahi, **`BoardView`** milta hai: ek read-only interface jisme `isEmpty`, `wouldWin`, `size` hain. Bot galti se (ya cheat karke) board pe directly `place()` nahi kar sakta. Ye Interface Segregation ([lld-02](#/topic/lld-02)) ka chhota sa use hai.

### 5. Validation `Game` aur `Board` mein, strategy mein nahi

Strategy galat move de sakti hai (human ne bhari cell type ki). `Game.play()` validate karta hai aur `InvalidMoveException` phenkta hai; `autoPlay()` use pakad ke "asking again" log karta hai aur usi player se dobara poochta hai. Demo ke pehle section mein Ravi ne (0,0) type kiya jo bhari thi, aur game ne dobara poocha.

**Jo nahi kiya**: `Cell` objects ka grid jisme har cell ek class ho (int grid kaafi hai), State pattern for game status (teen states, behaviour mein farak sirf "move allowed ya nahi"), aur `Piece` hierarchy (Tic-Tac-Toe mein piece ka koi behaviour nahi, sirf symbol).

## Java code

```java run
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;

// ===================== value objects / enums =====================
enum GameStatus { IN_PROGRESS, WON, DRAW }

record Cell(int row, int col) {
    @Override public String toString() { return "(" + row + "," + col + ")"; }
}

// ===================== exceptions =====================
class InvalidMoveException extends RuntimeException {
    InvalidMoveException(String message) { super(message); }
}

// ===================== read-only view that strategies get =====================
interface BoardView {
    int size();
    boolean isEmpty(int row, int col);
    boolean wouldWin(int playerIndex, int row, int col);   // O(1) "what if" using the counters
    int playerCount();
}

// ===================== player strategies =====================
interface MoveStrategy { Cell nextMove(BoardView view, int me); }

class ScriptedHuman implements MoveStrategy {               // simulates typed input like "1 1"
    private final Iterator<String> input;
    ScriptedHuman(String... lines) { this.input = List.of(lines).iterator(); }
    @Override public Cell nextMove(BoardView view, int me) {
        if (!input.hasNext()) throw new IllegalStateException("no more input");
        String[] parts = input.next().trim().split("\\s+");
        return new Cell(Integer.parseInt(parts[0]), Integer.parseInt(parts[1]));
    }
}

class SimpleBot implements MoveStrategy {                    // win > block > centre > first free (deterministic)
    @Override public Cell nextMove(BoardView v, int me) {
        int n = v.size();
        for (int r = 0; r < n; r++) for (int c = 0; c < n; c++)
            if (v.isEmpty(r, c) && v.wouldWin(me, r, c)) return new Cell(r, c);
        for (int p = 0; p < v.playerCount(); p++) {
            if (p == me) continue;
            for (int r = 0; r < n; r++) for (int c = 0; c < n; c++)
                if (v.isEmpty(r, c) && v.wouldWin(p, r, c)) return new Cell(r, c);
        }
        if (v.isEmpty(n / 2, n / 2)) return new Cell(n / 2, n / 2);
        for (int r = 0; r < n; r++) for (int c = 0; c < n; c++)
            if (v.isEmpty(r, c)) return new Cell(r, c);
        throw new IllegalStateException("board is full");
    }
}

record Player(String name, char symbol, MoveStrategy strategy) {}

// ===================== board with O(1) win check =====================
final class Board implements BoardView {
    private final int n, players;
    private final int[][] grid;                  // -1 = empty, else player index
    private final int[][] count;                 // count[player][line]; lines: rows 0..n-1, cols n..2n-1, diag 2n, anti 2n+1
    private final int[] distinct;                // how many different players own a mark on each line
    private int deadLines;                       // lines with 2+ players: nobody can complete them
    private int filled;

    Board(int n, int players) {
        if (n < 3) throw new IllegalArgumentException("board must be at least 3x3");
        if (players < 2) throw new IllegalArgumentException("need at least 2 players");
        this.n = n; this.players = players;
        grid = new int[n][n];
        for (int[] row : grid) Arrays.fill(row, -1);
        count = new int[players][2 * n + 2];
        distinct = new int[2 * n + 2];
    }

    private int[] linesOf(int r, int c) {         // 2 to 4 lines pass through a cell
        List<Integer> ls = new ArrayList<>(List.of(r, n + c));
        if (r == c) ls.add(2 * n);
        if (r + c == n - 1) ls.add(2 * n + 1);
        return ls.stream().mapToInt(Integer::intValue).toArray();
    }

    void validate(int r, int c) {
        if (r < 0 || r >= n || c < 0 || c >= n) throw new InvalidMoveException("cell (" + r + "," + c + ") is off the board");
        if (grid[r][c] != -1) throw new InvalidMoveException("cell (" + r + "," + c + ") is taken");
    }

    /** Places a mark and returns true if this move wins. */
    boolean place(int p, int r, int c) {
        grid[r][c] = p;
        filled++;
        boolean win = false;
        for (int line : linesOf(r, c)) {
            if (count[p][line]++ == 0 && ++distinct[line] == 2) deadLines++;
            if (count[p][line] == n) win = true;
        }
        return win;
    }

    void remove(int r, int c) {                   // exact reverse of place(): used by undo
        int p = grid[r][c];
        grid[r][c] = -1;
        filled--;
        for (int line : linesOf(r, c))
            if (--count[p][line] == 0 && distinct[line]-- == 2) deadLines--;
    }

    boolean noLineWinnable() { return deadLines == 2 * n + 2; }
    boolean full() { return filled == n * n; }

    @Override public int size() { return n; }
    @Override public int playerCount() { return players; }
    @Override public boolean isEmpty(int r, int c) { return grid[r][c] == -1; }
    @Override public boolean wouldWin(int p, int r, int c) {
        for (int line : linesOf(r, c)) if (count[p][line] == n - 1) return true;
        return false;
    }

    String render(List<Player> ps) {
        StringBuilder sb = new StringBuilder();
        for (int[] row : grid) {
            for (int c = 0; c < n; c++) sb.append(row[c] == -1 ? '.' : ps.get(row[c]).symbol()).append(c < n - 1 ? " " : "");
            sb.append('\n');
        }
        return sb.toString().stripTrailing();
    }
}

// ===================== Command pattern for moves =====================
interface Command { void execute(); void undo(); }

final class MoveCommand implements Command {
    final int player; final Cell cell;
    private final Board board;
    boolean won;
    MoveCommand(Board board, int player, Cell cell) { this.board = board; this.player = player; this.cell = cell; }
    @Override public void execute() { won = board.place(player, cell.row(), cell.col()); }
    @Override public void undo() { board.remove(cell.row(), cell.col()); }
}

// ===================== game =====================
final class Game {
    private final Board board;
    private final List<Player> players;
    private final boolean earlyDraw;
    private final Deque<MoveCommand> history = new ArrayDeque<>();
    private int current;                                // index of the player to move
    private GameStatus status = GameStatus.IN_PROGRESS;
    private Player winner;

    Game(int n, List<Player> players, boolean earlyDraw) {
        Set<Character> symbols = new HashSet<>();
        for (Player p : players) if (!symbols.add(p.symbol())) throw new IllegalArgumentException("duplicate symbol " + p.symbol());
        this.board = new Board(n, players.size());
        this.players = List.copyOf(players);
        this.earlyDraw = earlyDraw;
    }

    synchronized GameStatus play(String playerName, int r, int c) {
        if (status != GameStatus.IN_PROGRESS) throw new InvalidMoveException("game is over: " + describe());
        Player p = players.get(current);
        if (!p.name().equals(playerName)) throw new InvalidMoveException("not " + playerName + "'s turn");
        board.validate(r, c);
        MoveCommand cmd = new MoveCommand(board, current, new Cell(r, c));
        cmd.execute();
        history.push(cmd);
        if (cmd.won) { status = GameStatus.WON; winner = p; }
        else if (board.full() || (earlyDraw && board.noLineWinnable())) status = GameStatus.DRAW;
        else current = (current + 1) % players.size();
        return status;
    }

    synchronized void undo() {
        if (history.isEmpty()) throw new InvalidMoveException("nothing to undo");
        MoveCommand last = history.pop();
        last.undo();
        current = last.player;                          // the player who made it moves again
        status = GameStatus.IN_PROGRESS;
        winner = null;
    }

    /** Asks the current player's strategy for moves until the game ends. */
    synchronized void autoPlay(List<String> log) {
        while (status == GameStatus.IN_PROGRESS) {
            Player p = players.get(current);
            Cell cell = p.strategy().nextMove(board, current);
            try {
                play(p.name(), cell.row(), cell.col());
                log.add(p.name() + " " + p.symbol() + " -> " + cell);
            } catch (InvalidMoveException e) {
                log.add(p.name() + " tried " + cell + ": " + e.getMessage() + ", asking again");
            }
        }
    }

    synchronized String describe() {
        return switch (status) {
            case WON -> winner.name() + " (" + winner.symbol() + ") won in " + history.size() + " moves";
            case DRAW -> "draw after " + history.size() + " moves";
            case IN_PROGRESS -> players.get(current).name() + " to move";
        };
    }
    synchronized String render() { return board.render(players); }
    synchronized int moves() { return history.size(); }
}

// ===================== driver =====================
public class Main {
    static void attempt(String label, Runnable action) {
        try {
            action.run();
            System.out.println(label + " -> ok");
        } catch (InvalidMoveException | IllegalArgumentException e) {
            System.out.println(label + " -> rejected: " + e.getMessage());
        }
    }

    public static void main(String[] args) throws Exception {
        System.out.println("-- 1. two humans (scripted input), X wins on the diagonal");
        Game g = new Game(3, List.of(
                new Player("Asha", 'X', new ScriptedHuman("0 0", "1 1", "2 2")),
                new Player("Ravi", 'O', new ScriptedHuman("0 1", "0 0", "0 2"))), false);
        List<String> log = new ArrayList<>();
        g.autoPlay(log);
        log.forEach(System.out::println);
        System.out.println(g.render());
        System.out.println(g.describe());

        System.out.println("-- 2. invalid moves");
        attempt("move after the game ended", () -> g.play("Ravi", 2, 0));
        Game fresh = new Game(3, List.of(new Player("A", 'X', null), new Player("B", 'O', null)), false);
        attempt("B moves first", () -> fresh.play("B", 0, 0));
        attempt("A plays off the board", () -> fresh.play("A", 3, 0));
        attempt("A plays (1,1)", () -> fresh.play("A", 1, 1));
        attempt("B plays the same cell", () -> fresh.play("B", 1, 1));
        attempt("two players with symbol X", () -> new Game(3, List.of(new Player("A", 'X', null),
                new Player("B", 'X', null)), false));

        System.out.println("-- 3. undo the winning move (Command pattern)");
        g.undo();
        System.out.println(g.describe());
        g.play("Asha", 2, 0);
        System.out.println(g.render());
        System.out.println(g.describe());

        System.out.println("-- 4. human vs bot: bot blocks, then wins");
        Game hb = new Game(3, List.of(
                new Player("Asha", 'X', new ScriptedHuman("0 0", "0 1", "2 2")),
                new Player("Bot", 'O', new SimpleBot())), false);
        List<String> log2 = new ArrayList<>();
        hb.autoPlay(log2);
        log2.forEach(System.out::println);
        System.out.println(hb.render());
        System.out.println(hb.describe());

        System.out.println("-- 5. draw: full board vs early detection");
        String[] xs = {"0 0", "0 2", "1 0", "2 1"}, os = {"1 1", "0 1", "1 2", "2 0"};
        Game full = new Game(3, List.of(new Player("A", 'X', new ScriptedHuman("0 0", "0 2", "1 0", "2 1", "2 2")),
                new Player("B", 'O', new ScriptedHuman(os))), false);
        full.autoPlay(new ArrayList<>());
        System.out.println("plain rule: " + full.describe());
        Game early = new Game(3, List.of(new Player("A", 'X', new ScriptedHuman(xs)),
                new Player("B", 'O', new ScriptedHuman(os))), true);
        early.autoPlay(new ArrayList<>());
        System.out.println("early rule: " + early.describe());
        System.out.println(early.render());

        System.out.println("-- 6. 5x5, three bots");
        Game bots = new Game(5, List.of(new Player("B1", 'X', new SimpleBot()),
                new Player("B2", 'O', new SimpleBot()), new Player("B3", 'Z', new SimpleBot())), true);
        bots.autoPlay(new ArrayList<>());
        System.out.println(bots.render());
        System.out.println(bots.describe());

        System.out.println("-- 7. race: 10 requests try to play Asha's turn at once");
        Game online = new Game(5, List.of(new Player("Asha", 'X', null), new Player("Ravi", 'O', null)), false);
        AtomicInteger accepted = new AtomicInteger(), rejected = new AtomicInteger();
        CountDownLatch start = new CountDownLatch(1);
        try (ExecutorService pool = Executors.newFixedThreadPool(10)) {
            for (int i = 0; i < 10; i++) {
                int cell = i;
                pool.submit(() -> {
                    try {
                        start.await();
                        online.play("Asha", cell / 5, cell % 5);
                        accepted.incrementAndGet();
                    } catch (InvalidMoveException e) {
                        rejected.incrementAndGet();
                    } catch (InterruptedException e) {
                        Thread.currentThread().interrupt();
                    }
                });
            }
            start.countDown();
        }
        System.out.println("accepted: " + accepted.get() + ", rejected: " + rejected.get()
                + ", marks on board: " + online.moves() + ", " + online.describe());
    }
}
```

```output
-- 1. two humans (scripted input), X wins on the diagonal
Asha X -> (0,0)
Ravi O -> (0,1)
Asha X -> (1,1)
Ravi tried (0,0): cell (0,0) is taken, asking again
Ravi O -> (0,2)
Asha X -> (2,2)
X O O
. X .
. . X
Asha (X) won in 5 moves
-- 2. invalid moves
move after the game ended -> rejected: game is over: Asha (X) won in 5 moves
B moves first -> rejected: not B's turn
A plays off the board -> rejected: cell (3,0) is off the board
A plays (1,1) -> ok
B plays the same cell -> rejected: cell (1,1) is taken
two players with symbol X -> rejected: duplicate symbol X
-- 3. undo the winning move (Command pattern)
Asha to move
X O O
. X .
X . .
Ravi to move
-- 4. human vs bot: bot blocks, then wins
Asha X -> (0,0)
Bot O -> (1,1)
Asha X -> (0,1)
Bot O -> (0,2)
Asha X -> (2,2)
Bot O -> (2,0)
X X O
. O .
O . X
Bot (O) won in 6 moves
-- 5. draw: full board vs early detection
plain rule: draw after 9 moves
early rule: draw after 8 moves
X O X
X O O
O X .
-- 6. 5x5, three bots
O Z X O Z
X O Z X O
Z X X O Z
X O Z X O
Z X . . .
draw after 22 moves
-- 7. race: 10 requests try to play Asha's turn at once
accepted: 1, rejected: 9, marks on board: 1, Ravi to move
```

Section 4 pe dhyan do: bot ne pehle centre liya, phir Asha ke (0,0), (0,1) ke baad (0,2) pe **block** kiya, aur jab Asha ne (2,2) khela toh bot ne dekha ki (2,0) pe uski anti-diagonal poori hoti hai, aur **jeet** gaya. Ye saare decisions `wouldWin()` ke O(1) counters se hue, bot ne board scan nahi kiya (bas khaali cells pe loop).

## Walkthrough

### `play(playerName, r, c)`

1. Game IN_PROGRESS nahi → reject ("game is over: ...").
2. Current player ka naam match nahi → reject ("not B's turn"). Online game mein yahi check double-requests rokta hai.
3. `board.validate(r, c)`: range aur khaali cell.
4. `MoveCommand` banao, `execute()` (andar `board.place()` counters update karke batata hai jeet hui ya nahi), history pe push.
5. Jeet → WON + winner. Board full, ya early-draw on aur saari lines dead → DRAW. Warna turn agle player ko (`(current + 1) % players`).

### `undo()`

History se last command pop, `undo()` (cell khaali, counters aur dead-line count ulte), `current = command.player`, status IN_PROGRESS. Demo section 3 mein jeeta hua game undo hua ("Asha to move"), Asha ne doosri jagah khela aur game aage badha.

### `autoPlay(log)`

Loop: current player ki strategy se `nextMove`, `play()` try karo, invalid ho toh log karke dobara. Print nahi karta, `log` list mein likhta hai; driver decide karta hai kya dikhana hai.

### `SimpleBot`

Priority order: (1) apni jeet wali cell, (2) kisi opponent ki jeet wali cell (block), (3) centre, (4) row-major pehli khaali cell. Har step deterministic order mein, isliye demo ka output fixed hai. 3x3 pe ye bot fork (do threats ek saath) nahi samajhta; perfect play ke liye minimax chahiye (extension).

### Tests jo likhne chahiye

Time bache toh JUnit 5 ke chaar-paanch focused tests. Ye block JUnit classpath maangta hai, isliye yahan compile check nahi hota:

```java nocheck
import static org.junit.jupiter.api.Assertions.*;

import java.util.List;
import org.junit.jupiter.api.Test;

class GameTest {
    private Game twoPlayer(int n, boolean earlyDraw) {
        return new Game(n, List.of(new Player("A", 'X', null), new Player("B", 'O', null)), earlyDraw);
    }

    @Test void antiDiagonalWinOn4x4() {
        Game g = twoPlayer(4, false);
        g.play("A", 0, 3); g.play("B", 0, 0);
        g.play("A", 1, 2); g.play("B", 1, 0);
        g.play("A", 2, 1); g.play("B", 2, 0);
        assertEquals(GameStatus.WON, g.play("A", 3, 0));            // 3 + 0 == N - 1
    }

    @Test void undoRestoresCountersSoNoGhostWin() {
        Game g = twoPlayer(3, false);
        g.play("A", 0, 0); g.play("B", 1, 0);
        g.play("A", 0, 1); g.undo();                  // A's (0,1) is gone
        g.play("A", 2, 2); g.play("B", 1, 1);
        assertEquals(GameStatus.IN_PROGRESS, g.play("A", 0, 2));   // row 0 has only (0,0) and (0,2): no win
    }

    @Test void moveAfterWinIsRejected() {
        Game g = twoPlayer(3, false);
        g.play("A", 0, 0); g.play("B", 1, 0); g.play("A", 0, 1); g.play("B", 1, 1);
        assertEquals(GameStatus.WON, g.play("A", 0, 2));
        assertThrows(InvalidMoveException.class, () -> g.play("B", 1, 2));
    }
}
```

Teen cheezein test hui: anti-diagonal (sabse zyada off-by-one wala case), undo ke baad counters (ghost win nahi), aur game over ke baad move. Ek test early draw ke liye bhi likho: wahi 8 moves aur assert `DRAW` with earlyDraw on, `IN_PROGRESS` with off.

## Concurrency

Local game mein ek hi thread moves chalata hai, concurrency ka sawaal nahi. Online game mein situation alag hai: Asha ke do devices (ya double click) se ek hi turn ke liye do requests aa sakti hain. Bina lock:

1. Thread T1 check karta hai "Asha ki baari hai?" → haan.
2. Thread T2 bhi check karta hai → haan (turn abhi badla nahi).
3. Dono `place()` kar dete hain. Asha ke do marks, turn ek hi baar aage badha, aur counters bhi race mein galat ho sakte hain (`count[p][line]++` atomic nahi).

Fix: `Game` ke public methods (`play`, `undo`, `autoPlay`, `describe`) `synchronized` hain. Turn check, validation, place aur turn change ek hi critical section mein, toh doosri request ko turn badla hua milta hai aur wo "not Asha's turn" se reject hoti hai. Lock per game hai, toh alag games parallel chalte hain. Demo section 7: 10 threads ne ek saath Asha ki taraf se alag-alag cells pe khelne ki koshish ki, result `accepted: 1, rejected: 9, marks on board: 1`.

`Board` khud thread-safe nahi hai, aur hona bhi nahi chahiye: wo sirf `Game` ke andar, `Game` ke lock ke under use hota hai (thread confinement via the owner). Strategies ko `BoardView` milta hai, aur `autoPlay` bhi lock ke andar chalta hai, isliye bot ke reads bhi consistent hain.

| Alternative | Kab |
|---|---|
| `synchronized` per game (hamara) | Simple, game pe contention bahut kam |
| Optimistic: request mein `moveNumber`, server tab hi accept kare jab match ho | Stateless/multi-instance server, retries aur duplicates ke liye idempotent |
| Single-thread actor per game | Websocket server, bahut saare games, koi lock nahi |
| DB row per game with `version` column | Game state persist karna ho, server restart pe bhi |

::: interview
"Bot slow hai (minimax 2 second leta hai), toh lock pakad ke rakhoge?" Nahi. Bot ko board ka **snapshot** do, lock ke bahar move calculate karne do, phir `play(name, r, c)` lock ke andar validate karega. Agar beech mein state badal gayi (undo hua), toh move reject hoga aur bot dobara sochega. Slow kaam lock ke bahar, commit lock ke andar.
:::

## Extensions the interviewer will ask for

### 1. "K-in-a-row (Gomoku: 15x15, 5 in a row)"

Line counters ab kaam nahi karte, kyunki jeet "poori line" nahi, "line mein lagatar K" hai. Move ke baad us cell se chaar directions (horizontal, vertical, do diagonals) mein dono taraf same symbol gino: O(K) per move, jo practically constant hai. `Board` ke andar `WinChecker` strategy bana do: `FullLineChecker` (counters) aur `KInARowChecker`. `Game` nahi badlega.

```java
class KInARow {
    // Counts same-symbol cells through (r, c) in one direction pair; grid[r][c] already holds player p.
    static boolean wins(int[][] grid, int r, int c, int p, int k) {
        int[][] dirs = {{0, 1}, {1, 0}, {1, 1}, {1, -1}};
        for (int[] d : dirs) {
            int run = 1;
            run += count(grid, r, c, d[0], d[1], p);
            run += count(grid, r, c, -d[0], -d[1], p);
            if (run >= k) return true;
        }
        return false;
    }

    private static int count(int[][] g, int r, int c, int dr, int dc, int p) {
        int n = 0;
        for (int i = r + dr, j = c + dc; i >= 0 && j >= 0 && i < g.length && j < g.length && g[i][j] == p; i += dr, j += dc) n++;
        return n;
    }
}
```

### 2. "Redo bhi chahiye"

Doosra stack `redoStack`. Undo pe command `redoStack` mein push; redo pe pop + `execute()` + history mein push. Naya move aate hi `redoStack.clear()` (warna branch ho chuki history redo ho jaayegi). Command pattern ka yahi fayda hai: undo/redo dono ek object ke do methods.

### 3. "Unbeatable bot"

`MinimaxBot implements MoveStrategy`. 3x3 pe poora game tree chhota hai, minimax + alpha-beta turant chalta hai. Bot ko `Board` ki copy chahiye jisme wo try karke undo kar sake: hamare `place`/`remove` O(1) hain, toh minimax unhi ko use kar sakta hai (copy ke upar). Bade boards pe depth-limited search + heuristic.

### 4. "Timer per move"

Clock inject karo ([lld-04](#/topic/lld-04)), `Game` har turn ka `turnStartedAt` rakhe. Time nikal gaya toh "skip turn" ya "lose", ye ek `TimeoutPolicy` strategy. Real timer ke liye `ScheduledExecutorService`, par test mein manual clock.

### 5. "Move history save karke replay"

History already commands ki list hai. Har command ko `(player, row, col)` record mein serialize karo; replay = naye game pe same moves `play()` karna. Spectator mode ke liye Observer ([lld-09](#/topic/lld-09)): `GameListener.onMove(...)`, lock chhodne ke baad notify.

## Common mistakes

- **Har move pe poora board scan** win check ke liye, ya hardcoded 8 winning lines jo sirf 3x3 pe chalti hain.
- **Diagonal condition galat**: anti-diagonal `r + c == N - 1` hai, `r == N - c` nahi (off by one).
- **Undo ke liye counters reverse karna bhool jaana**: cell khaali ho gayi par `count` wahi, toh agla move galat jeet dikhayega.
- **Undo ke baad turn galat player ko**: undo ke baad wahi player khelega jisne wo move kiya tha.
- **Status check bhool jaana**: jeet ke baad bhi moves accept, ya draw check jeet check se pehle (aakhri cell pe jeet hui toh draw bol diya).
- **Bot ko poora `Board` dena**: wo directly mutate kar sakta hai. Read-only `BoardView` do.
- **Invalid input pe crash**: human ne galat cell di toh exception se program band. Pakdo aur dobara poochho.
- **2-player `+1/-1` trick 3 players pe lagana**: wahan per-player counters chahiye.

## Quick recap

- Line counters: `2N + 2` lines, `count[player][line]`, move pe max 4 increments, counter `N` = jeet. O(1) per move.
- Early draw: line dead jab usme 2+ players ke marks; saari lines dead = draw.
- Undo = Command: `MoveCommand.execute()/undo()`, `Game` mein stack; undo ke baad wahi player khelta hai.
- Player input = Strategy (`ScriptedHuman`, `SimpleBot`), strategies ko read-only `BoardView`.
- Validation `Game.play()` mein: game over, galat turn, off-board, taken cell.
- Online: per-game `synchronized` (ya move number check) taaki ek turn ke liye ek hi request jeete.
- K-in-a-row ke liye counters nahi, cell se chaar directions mein count: `WinChecker` strategy.

::: card
@q Tic-Tac-Toe mein O(1) win check kaise karte ho?
@a Har player ke liye har line ka counter: N rows, N columns, 2 diagonals = 2N+2 lines. Move pe us cell ki 2–4 lines ke counters badhao; koi counter N ho gaya toh jeet. Main diagonal `r == c`, anti-diagonal `r + c == N - 1`.
:::

::: card
@q Do players ke liye ek array wali trick kya hai?
@a Ek `int[2N+2]`, player 1 ke move pe +1, player 2 pe -1. `abs(value) == N` matlab jeet. 3+ players pe kaam nahi karta, wahan per-player counters chahiye.
:::

::: card
@q Early draw kaise detect karoge?
@a Line "dead" hai jab usme do alag players ke marks hon. Har line pe distinct-player count rakho; 2 hote hi dead count badhao. Saari 2N+2 lines dead toh koi jeet nahi sakta, draw. O(1) per move, aur undo mein ulta.
:::

::: card
@q Undo ke liye Command pattern kyun, snapshot kyun nahi?
@a Command sirf cell aur player rakhta hai aur `undo()` O(1) mein counters ulte karta hai. Snapshot har move pe poore N x N board ki copy hai: O(N²) memory per move. Command se redo aur replay bhi free mein milte hain.
:::

::: card
@q Undo ke baad turn kiska?
@a Usi player ka jisne undo hua move kiya tha. `MoveCommand` player index rakhta hai, `undo()` ke baad `current = command.player` aur status IN_PROGRESS (jeeta hua game bhi wapas chalu).
:::

::: card
@q Human aur bot ko ek jaisa kaise treat kiya?
@a Dono `MoveStrategy` implement karte hain: `nextMove(BoardView, me)`. Game sirf strategy se cell maangta hai aur `play()` se validate karta hai. Console, script, network ya AI, sab nayi implementations.
:::

::: card
@q Strategy ko `Board` ki jagah `BoardView` kyun diya?
@a Read-only interface (`isEmpty`, `wouldWin`, `size`). Bot board ko directly mutate nahi kar sakta; har move `Game.play()` se validate hoke hi lagta hai. Interface segregation ka chhota use.
:::

::: card
@q Simple bot ki priority kya hai?
@a Apni jeet wali cell, warna opponent ki jeet block, warna centre, warna pehli khaali cell. Deterministic order taaki demo/test fixed rahe. Fork nahi samajhta; perfect play ke liye minimax.
:::

::: card
@q Online game mein ek turn ke liye do requests aayi. Kya hoga?
@a `play()` synchronized hai: turn check, validation, place aur turn change ek critical section mein. Pehli request jeetegi, doosri ko turn badla hua milega aur "not your turn" se reject. Multi-instance pe move number ke saath optimistic check.
:::

::: card
@q N x N pe K-in-a-row (Gomoku) mein counters kyun kaam nahi karte?
@a Counters "poori line mein kitne marks" ginte hain, lagatar run nahi. K-in-a-row ke liye last move ki cell se chaar directions mein dono taraf same symbol gino, O(K). Ise `WinChecker` strategy banao.
:::

::: card
@q Slow bot (minimax) ko lock ke andar chalana chahiye?
@a Nahi. Board ka snapshot do, move lock ke bahar calculate karo, phir `play()` lock ke andar validate karega. Beech mein state badli toh move reject aur bot dobara sochega.
:::

::: quiz
@q 4x4 board pe cell (1, 2) kaunsi lines pe hai?
@options
- Row 1, column 2, main diagonal
- Row 1, column 2, anti-diagonal
- Row 1, column 2, dono diagonals
- Sirf row 1 aur column 2
@answer 2
@explain Main diagonal ke liye `r == c` chahiye (1 ≠ 2). Anti-diagonal ke liye `r + c == N - 1`: 1 + 2 = 3 = 4 - 1. Toh row, column aur anti-diagonal.
:::

::: quiz
@q Line counters ke saath har move pe win check ki time complexity?
@options
- O(N²)
- O(N)
- O(1)
- O(log N)
@answer 3
@explain Ek cell max 4 lines pe hoti hai (row, column, 2 diagonals), toh max 4 counter updates aur comparisons. Board size se independent.
:::

::: quiz
@q Undo implement kiya par counters reverse karna bhool gaye. Kya bug aayega?
@options
- Koi bug nahi, grid hi source of truth hai
- Cell khaali dikhegi par counters purane rahenge, toh baad mein galat jeet detect ho sakti hai
- Compile error
- Undo ke baad game hamesha draw
@answer 2
@explain Win check sirf counters dekhta hai. Undo ke baad counter ek zyada raha toh us line pe ek kam mark se hi "N" ho jaayega aur galat jeet milegi.
:::

::: quiz
@q 3 players ke saath `+1/-1` single-array trick kyun fail hoti hai?
@options
- Kyunki 3 players pe board bada chahiye
- Kyunki teesre player ka koi sign nahi, aur alag players ke marks ek doosre ko cancel kar dete hain
- Kyunki diagonals 3 ho jaate hain
- Wo fail nahi hoti
@answer 2
@explain Do players mein +1 aur -1 alag pehchaan dete hain. Teen players mein koi teesra unique value ho bhi toh sum se pata nahi chalta ki line ek hi player ki hai. Per-player counters chahiye.
:::

::: quiz
@q Bot ki priority "apni jeet > block > centre > first free" mein, agar bot aur opponent dono ek move mein jeet sakte hain, bot kya karega?
@options
- Block karega
- Apni jeet wali cell khelega aur jeet jaayega
- Centre lega
- Random cell
@answer 2
@explain Apni jeet sabse pehle check hoti hai. Jeet gaye toh block ka sawaal hi nahi.
:::

::: quiz
@q Online game mein `play()` synchronized hai. 10 threads ek saath Asha ki baari mein alag cells pe khelte hain. Result?
@options
- 10 marks, kyunki cells alag hain
- 1 accepted, 9 "not Asha's turn" se reject
- 0 accepted, deadlock
- 5-5, alternate
@answer 2
@explain Pehla thread turn check karke move lagata hai aur turn Ravi ko de deta hai, sab ek lock ke andar. Baaki threads ko turn Ravi ka milta hai. Cells alag hone se farak nahi padta.
:::

::: quiz
@q Redo support karte waqt naya move aane pe redo stack ka kya karna chahiye?
@options
- Kuch nahi
- Clear kar do
- Redo stack ke saare moves execute kar do
- Naya move redo stack mein daal do
@answer 2
@explain Naya move history ki nayi branch bana deta hai; purane undone moves ab valid future nahi hain. Text editors bhi yahi karte hain.
:::
