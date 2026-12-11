# Live feature: Snake Game

Snake ek "game" lagta hai, par live round mein ye ek saaf state-machine problem hai: ek grid, ek moving entity, rules jo har tick pe chalte hain, aur time jo bahar se aata hai. Isi wajah se interviewers ise pasand karte hain: Level 1 dus minute ka kaam dikhta hai, par har level pe ek chhupa trap hai. Ulta turn (RIGHT pe chalte hue LEFT), `List` mein body rakh ke har tick O(n) scan, apni hi tail ke peechhe chalna (legal hai ya nahi?), aur end mein clock se chalne wala game loop jo pause ke baad ya speed badalne pe galat ticks chala deta hai. Koi UI nahi banana: sirf engine, aur demo mein board ek text grid ki tarah print hota hai. LeetCode pe bhi ek premium problem hai, [Design Snake Game](https://leetcode.com/problems/design-snake-game/), jo isi engine ka ek chhota single-shot version hai; yahan hum use live round ki tarah level-by-level badhayenge. Round kaise chalta hai, wo [mc-03](#/topic/mc-03) mein hai; injected `Clock`, `MutableClock`, enums with behaviour aur custom exceptions [mc-02](#/topic/mc-02) mein.

## Problem

::: interview
"Ek Snake game ka engine banao, UI nahi chahiye. W×H ka board hai, snake ek di hui cell se shuru hota hai, length 1, RIGHT ki taraf. Har `tick()` pe ek cell aage jaata hai, `turn()` se direction badalti hai. Deewar se takraaye toh game khatam. Demo mein board print karke dikhao."
:::

Bas itna. Jaan-boojh ke vague hai: coordinates kaise hain (UP matlab y ghatna ya badhna?), RIGHT pe chalte hue LEFT dabaya toh kya hoga, deewar se takraane pe snake deewar ke andar dikhega ya pichhli cell pe, game khatam hone ke baad `tick()` aaye toh kya, ye sab tumhe poochna hai. Interviewer chahta hai ki Level 1 15 minute ke andar chal jaaye, phir wo food, collisions aur speed laayega.

Ek 60 minute ke round ka rough budget:

| Minute | Kya karna hai |
|---|---|
| 0–5 | Clarifying questions: coordinates, reversal rule, wall rule, OVER ke baad kya |
| 5–17 | Level 1: `Direction`, `Cell`, `Board`, `SnakeGame.tick/turn`, text render |
| 17–29 | Level 2: food source, growth, score, `Deque` + `Set` |
| 29–41 | Level 3: self-collision, tail wala edge case, obstacles, OVER ke baad reject |
| 41–55 | Level 4: levels aur speed, clock se catch-up loop, pause/resume |
| 55–60 | Turn buffering aur multiplayer scale ki baat |

45 minute ho toh Level 3 tak chalta hua code achha result hai; Level 4 ka catch-up loop aur pause ka maths board pe samjha do.

## Clarifying questions

Pehle 3–5 minute sawaal. Jahan interviewer bole "tum decide karo", wahan rule bol ke code ke comment mein ya `main` ke pehle print mein likh do.

| Sawaal | Hum kya assume kar rahe hain |
|---|---|
| Coordinates kaise hain? | (0,0) top-left. x right ki taraf badhta hai, y neeche ki taraf. UP = y - 1. Render row-by-row, upar se neeche. |
| RIGHT pe chalte hue LEFT diya (ulta turn)? | **Ignore**: `turn()` `false` return karta hai, kisi bhi length pe. Same direction bhi no-op (`false`). Rule length pe depend nahi karta, taaki snake bada hone pe behaviour na badle. |
| Ulta kis ke against check hoga? | Pichhle **asli move** ke against (`lastMoved`), sirf maangi gayi heading ke against nahi. Kyun, wo Turn buffering section mein. |
| Deewar se takraaye toh? | Game OVER. Snake deewar mein nahi ghusta, apni pichhli cell pe rukta hai. Wrap-around nahi (wo extension hai). |
| Tick kaun chalata hai? | Level 1 mein caller `tick()` call karta hai. Timing (har 500 ms) engine ka kaam baad mein hai, rules ka nahi. |
| OVER ke baad `tick()` / `turn()`? | Abhi chupchaap ignore. (Level 3 mein interviewer bolega "reject karo", tab exception.) |
| Invalid input? | Board kam se kam 1×1, start board ke andar, `null` direction pe turant `NullPointerException`. |
| Input aur tick alag threads se? | Ho sakte hain. Demo single-threaded rahega; game state ek lock ke peeche Level 4 mein. |

::: tip
Doosra aur teesra sawaal ("ulta turn ignore ya game over?", "kis ke against check?") interviewer ko turant dikhate hain ki tumne game khela bhi hai aur edge cases bhi socha hai. Jo bhi rule choose karo, demo mein reversal wala case print karo.
:::

## Level 1: board, move, turn, wall

::: interview
"Board W×H, snake length 1, start cell di hui, RIGHT ki taraf. `tick()` ek cell aage. `turn()` direction badle, par ulta nahi ho sakta. Deewar se takkar = game over. State RUNNING ya OVER."
:::

### Design

- `Direction` ek enum hai jisme `dx`, `dy` aur `opposite()` hain. Behaviour enum ke andar ([mc-02](#/topic/mc-02) "enums with behaviour"), kahin `switch` pe `if (dir == "UP") y--` nahi.
- `Cell` ek `record (x, y)` hai: value equality aur `hashCode` free mein. Level 2 mein yahi `HashSet` ki key banega, isliye record se shuru karna seam hai.
- `Board` ek `record (width, height)` hai jo `contains(cell)` jaanta hai. Deewar ka rule board ka hai, snake ka nahi.
- `SnakeGame` ke paas do directions hain: `heading` (agla tick kidhar jaayega) aur `lastMoved` (pichhla tick kidhar gaya tha). Reversal `lastMoved.opposite()` se check hota hai. Abhi length 1 pe ye do fields ek jaisi lagti hain, par Turn buffering section mein dikhega ki ek hi field rakhna kaise snake ko apni gardan mein ghusa deta hai.
- Deewar pe `state = OVER`, `overReason` mein kaaran, aur head **nahi** badalta. Render mein snake wahin dikhta hai jahan tha.
- Abhi koi `Clock` nahi: `tick()` sirf rules hai ("ek step aage"), kab chalna hai ye caller ka kaam. Level 4 mein timing ek alag method mein aayegi, `tick()` ko chhue bina. Ye pehli seam hai: **rules aur scheduling alag**.

::: warn
Grid wale problems ka sabse common bug: x/y ya row/column ulta. `grid[x][y]` likha aur render `for row … for col` se kiya, toh snake "UP" dabane pe left jaata dikhta hai. Ek baar bol do "x column hai, y row hai, UP = y - 1", aur render mein bahar wala loop `y` ka rakho.
:::

```java run
import java.util.*;

public class Main {

    /** x grows to the right, y grows downward, so UP is y - 1. */
    enum Direction {
        UP(0, -1), DOWN(0, 1), LEFT(-1, 0), RIGHT(1, 0);

        final int dx, dy;

        Direction(int dx, int dy) { this.dx = dx; this.dy = dy; }

        Direction opposite() {
            return switch (this) {
                case UP -> DOWN;
                case DOWN -> UP;
                case LEFT -> RIGHT;
                case RIGHT -> LEFT;
            };
        }
    }

    record Cell(int x, int y) {
        Cell move(Direction d) { return new Cell(x + d.dx, y + d.dy); }

        @Override public String toString() { return "(" + x + "," + y + ")"; }
    }

    record Board(int width, int height) {
        Board {
            if (width < 1 || height < 1) throw new IllegalArgumentException("Board must be at least 1x1, got " + width + "x" + height);
        }

        boolean contains(Cell c) { return c.x() >= 0 && c.y() >= 0 && c.x() < width && c.y() < height; }
    }

    enum GameState { RUNNING, OVER }

    static final class SnakeGame {
        private final Board board;
        private Cell head;
        private Direction heading = Direction.RIGHT;   // where the next tick goes
        private Direction lastMoved = Direction.RIGHT; // where the last tick went
        private GameState state = GameState.RUNNING;
        private String overReason = "";
        private int ticks;

        SnakeGame(Board board, Cell start) {
            this.board = Objects.requireNonNull(board, "board");
            Objects.requireNonNull(start, "start");
            if (!board.contains(start)) throw new IllegalArgumentException("Start " + start + " is outside the board");
            this.head = start;
        }

        /** Returns true if the heading changed. Reversing the last move is ignored, at any length. */
        boolean turn(Direction d) {
            Objects.requireNonNull(d, "direction");
            if (state == GameState.OVER) return false;
            if (d == heading || d == lastMoved.opposite()) return false;
            heading = d;
            return true;
        }

        GameState tick() {
            if (state == GameState.OVER) return state;   // Level 1: ignored (Level 3 turns this into an error)
            Cell next = head.move(heading);
            if (!board.contains(next)) {
                state = GameState.OVER;
                overReason = "WALL at " + next;          // the snake stays where it was
                return state;
            }
            head = next;
            lastMoved = heading;
            ticks++;
            return state;
        }

        GameState state() { return state; }

        String status() {
            return "tick " + ticks + " head " + head + " heading " + heading + " " + state
                    + (state == GameState.OVER ? " (" + overReason + ")" : "");
        }

        String render() {
            StringBuilder sb = new StringBuilder();
            for (int y = 0; y < board.height(); y++) {
                for (int x = 0; x < board.width(); x++) sb.append(head.equals(new Cell(x, y)) ? 'H' : '.');
                sb.append('\n');
            }
            return sb.toString();
        }
    }

    static void attempt(String name, Runnable action) {
        try {
            action.run();
            System.out.println(name + ": no error (unexpected)");
        } catch (RuntimeException e) {
            System.out.println(name + ": " + e.getClass().getSimpleName() + " - " + e.getMessage());
        }
    }

    public static void main(String[] args) {
        SnakeGame game = new SnakeGame(new Board(5, 3), new Cell(1, 1));
        System.out.println("== Start ==");
        System.out.println(game.status());
        System.out.print(game.render());

        System.out.println("== Two ticks right ==");
        game.tick();
        game.tick();
        System.out.println(game.status());
        System.out.print(game.render());

        System.out.println("== Turns ==");
        System.out.println("turn LEFT  -> " + game.turn(Direction.LEFT) + "  (reversal, ignored)");
        System.out.println("turn RIGHT -> " + game.turn(Direction.RIGHT) + "  (already heading RIGHT)");
        System.out.println("turn UP    -> " + game.turn(Direction.UP));
        game.tick();
        System.out.println(game.status());
        System.out.print(game.render());

        System.out.println("== Into the top wall ==");
        game.tick();
        System.out.println(game.status());
        System.out.print(game.render());
        game.tick();
        System.out.println("tick after OVER -> " + game.status());
        System.out.println("turn after OVER -> " + game.turn(Direction.LEFT));

        System.out.println("== Validation ==");
        attempt("0x3 board", () -> new Board(0, 3));
        attempt("start outside", () -> new SnakeGame(new Board(5, 3), new Cell(5, 1)));
        attempt("null direction", () -> game.turn(null));
    }
}
```

```output
== Start ==
tick 0 head (1,1) heading RIGHT RUNNING
.....
.H...
.....
== Two ticks right ==
tick 2 head (3,1) heading RIGHT RUNNING
.....
...H.
.....
== Turns ==
turn LEFT  -> false  (reversal, ignored)
turn RIGHT -> false  (already heading RIGHT)
turn UP    -> true
tick 3 head (3,0) heading UP RUNNING
...H.
.....
.....
== Into the top wall ==
tick 3 head (3,0) heading UP OVER (WALL at (3,-1))
...H.
.....
.....
tick after OVER -> tick 3 head (3,0) heading UP OVER (WALL at (3,-1))
turn after OVER -> false
== Validation ==
0x3 board: IllegalArgumentException - Board must be at least 1x1, got 0x3
start outside: IllegalArgumentException - Start (5,1) is outside the board
null direction: NullPointerException - direction
```

### Walkthrough

- Start (1,1), do ticks RIGHT → (3,1). Board 5 columns × 3 rows ka hai, isliye har row mein 5 characters.
- `turn LEFT` ulta hai (pichhla move RIGHT tha) → `false`, heading wahi rahi. `turn RIGHT` already heading hai → `false`. `turn UP` → `true`.
- UP se (3,0), phir agla UP (3,-1) board ke bahar hai: OVER, reason `WALL at (3,-1)`, aur head (3,0) pe hi hai. Tick counter 3 pe ruka, kyunki wall wala step hua hi nahi.
- OVER ke baad `tick()` aur `turn()` kuch nahi karte. Ye Level 1 ka rule hai; Level 3 mein badlega.
- `null` direction state check se pehle pakda gaya: invalid input hamesha error hai, game chahe khatam ho ya nahi.

## Level 2: food, growth, score

::: interview
"Ab board pe khaana aayega. Snake khaaye toh ek cell lamba ho aur score badhe. Khaana kahan aayega, wo hum decide karenge, tumhara engine use le le. Khaana snake ke upar nahi aana chahiye."
:::

### Kya badla aur kyun

1. **Body ab ek `Deque<Cell>`** (head aage, tail peeche) aur saath mein **`Set<Cell> occupied`**. Har tick pe sirf do kaam hote hain: aage ek cell jodo (`addFirst`), peeche se ek hatao (`removeLast`). `ArrayDeque` mein dono O(1). `occupied` usi body ki copy hai sirf lookup ke liye, aur invariant ye hai ki dono mein hamesha same cells hon.

   `List<Cell>` kyun trap hai:

   | Kaam | `ArrayList<Cell>` | `Deque` + `HashSet` |
   |---|---|---|
   | Head jodna + tail hatana | Ek end hamesha O(n): head index 0 pe toh `add(0, c)`, head end pe toh tail ke liye `remove(0)` | `addFirst` + `removeLast`: O(1) |
   | "Ye cell snake pe hai?" | `contains`: O(n) scan | `contains`: O(1) average |
   | Food ki jagah check (har candidate pe) | O(n) har baar | O(1) har baar |

   Ek 100×100 board pe snake 5,000 cells ka ho aur game 20 ticks/sec chale, toh `List` har second ~1 lakh comparisons karta hai sirf collision ke liye. Interviewer ye sawaal zaroor poochta hai: "length n ho toh tick ka cost?" Jawab: O(1).

2. **`FoodSource` interface inject hota hai**: `Optional<Cell> next()`. Demo mein `SequenceFoodSource` ek fixed list deta hai, production mein seeded `Random`. Engine ke andar `new Random()` nahi, warna demo har run alag. Rule: agla position snake pe ho ya board ke bahar, toh **skip karke agla lo**; source khatam ho jaaye toh `food = null` aur game chalta rehta hai.
3. **Growth `pendingGrowth` counter se.** Khaana khaane pe score turant +10, aur `pendingGrowth++`. **Agle tick pe** tail apni jagah rukti hai (length +1). Boolean kyun nahi: kal "golden food = +3 cells" aaye toh counter bas 3 se badhta hai.
4. **Self-hit ka simple check**: `occupied.contains(next)` toh OVER. Ye abhi jaan-boojh ke seedha hai; Level 3 mein interviewer iska ek galat case pakdega.

Jo **nahi** badla: `Direction`, `Cell`, `Board` aur `turn()` bilkul wahi. `head` field ab `body.peekFirst()` hai.

```java run
import java.util.*;

public class Main {

    /** x grows to the right, y grows downward, so UP is y - 1. */
    enum Direction {
        UP(0, -1), DOWN(0, 1), LEFT(-1, 0), RIGHT(1, 0);

        final int dx, dy;

        Direction(int dx, int dy) { this.dx = dx; this.dy = dy; }

        Direction opposite() {
            return switch (this) {
                case UP -> DOWN;
                case DOWN -> UP;
                case LEFT -> RIGHT;
                case RIGHT -> LEFT;
            };
        }
    }

    record Cell(int x, int y) {
        Cell move(Direction d) { return new Cell(x + d.dx, y + d.dy); }

        @Override public String toString() { return "(" + x + "," + y + ")"; }
    }

    record Board(int width, int height) {
        Board {
            if (width < 1 || height < 1) throw new IllegalArgumentException("Board must be at least 1x1, got " + width + "x" + height);
        }

        boolean contains(Cell c) { return c.x() >= 0 && c.y() >= 0 && c.x() < width && c.y() < height; }
    }

    enum GameState { RUNNING, OVER }

    /** Where food appears next. Injected, so the demo is deterministic; production would use a seeded Random. */
    interface FoodSource {
        Optional<Cell> next();
    }

    static final class SequenceFoodSource implements FoodSource {
        private final Iterator<Cell> cells;

        SequenceFoodSource(List<Cell> cells) { this.cells = List.copyOf(cells).iterator(); }

        @Override public Optional<Cell> next() { return cells.hasNext() ? Optional.of(cells.next()) : Optional.empty(); }
    }

    static final class SnakeGame {
        private static final int POINTS_PER_FOOD = 10;

        private final Board board;
        private final FoodSource foodSource;
        private final Deque<Cell> body = new ArrayDeque<>();   // head first, tail last
        private final Set<Cell> occupied = new HashSet<>();    // same cells as body, for O(1) lookups
        private Direction heading = Direction.RIGHT;
        private Direction lastMoved = Direction.RIGHT;
        private GameState state = GameState.RUNNING;
        private String overReason = "";
        private Cell food;            // null when the source has nothing left
        private int pendingGrowth;    // ticks on which the tail stays put
        private int score;
        private int ticks;

        SnakeGame(Board board, Cell start, FoodSource foodSource) {
            this.board = Objects.requireNonNull(board, "board");
            this.foodSource = Objects.requireNonNull(foodSource, "foodSource");
            Objects.requireNonNull(start, "start");
            if (!board.contains(start)) throw new IllegalArgumentException("Start " + start + " is outside the board");
            body.addFirst(start);
            occupied.add(start);
            food = nextFood();
        }

        /** Skips positions that are on the snake or off the board; null when the source runs dry. */
        private Cell nextFood() {
            Optional<Cell> c;
            while ((c = foodSource.next()).isPresent()) {
                Cell cell = c.get();
                if (board.contains(cell) && !occupied.contains(cell)) return cell;
            }
            return null;
        }

        Cell head() { return body.peekFirst(); }

        boolean turn(Direction d) {
            Objects.requireNonNull(d, "direction");
            if (state == GameState.OVER) return false;
            if (d == heading || d == lastMoved.opposite()) return false;
            heading = d;
            return true;
        }

        GameState tick() {
            if (state == GameState.OVER) return state;
            Cell next = head().move(heading);
            if (!board.contains(next)) return end("WALL at " + next);
            if (occupied.contains(next)) return end("SELF at " + next);   // simple check, Level 3 refines it
            if (pendingGrowth > 0) {
                pendingGrowth--;                       // growing: the tail stays where it is
            } else {
                occupied.remove(body.removeLast());    // O(1): the tail leaves
            }
            body.addFirst(next);
            occupied.add(next);
            lastMoved = heading;
            ticks++;
            if (next.equals(food)) {
                score += POINTS_PER_FOOD;
                pendingGrowth++;                       // length +1 on the next tick
                food = nextFood();
            }
            return state;
        }

        private GameState end(String reason) {
            state = GameState.OVER;
            overReason = reason;
            return state;
        }

        String status() {
            return "tick " + ticks + " head " + head() + " len " + body.size() + " score " + score
                    + " food " + (food == null ? "none" : food) + " " + state
                    + (state == GameState.OVER ? " (" + overReason + ")" : "");
        }

        String render() {
            StringBuilder sb = new StringBuilder();
            for (int y = 0; y < board.height(); y++) {
                for (int x = 0; x < board.width(); x++) {
                    Cell c = new Cell(x, y);
                    if (c.equals(head())) sb.append('H');
                    else if (occupied.contains(c)) sb.append('o');
                    else if (c.equals(food)) sb.append('*');
                    else sb.append('.');
                }
                sb.append('\n');
            }
            return sb.toString();
        }
    }

    static void attempt(String name, Runnable action) {
        try {
            action.run();
            System.out.println(name + ": no error (unexpected)");
        } catch (RuntimeException e) {
            System.out.println(name + ": " + e.getClass().getSimpleName() + " - " + e.getMessage());
        }
    }

    public static void main(String[] args) {
        // (4,1) will be under the snake when its turn comes, (9,9) is off the board: both are skipped.
        FoodSource foods = new SequenceFoodSource(List.of(
                new Cell(2, 1), new Cell(4, 1), new Cell(3, 1), new Cell(9, 9), new Cell(3, 0)));
        SnakeGame game = new SnakeGame(new Board(6, 3), new Cell(0, 1), foods);
        System.out.println("== Start ==");
        System.out.println(game.status());
        System.out.print(game.render());

        System.out.println("== Eat at (2,1) ==");
        game.tick();
        game.tick();
        System.out.println(game.status());
        game.tick();
        System.out.println(game.status() + "   <- grew this tick");
        System.out.print(game.render());

        System.out.println("== Eat at (4,1), next food (3,1) is under the snake ==");
        game.tick();
        System.out.println(game.status());
        System.out.print(game.render());

        System.out.println("== Up and around to (3,0) ==");
        game.turn(Direction.UP);
        game.tick();
        game.turn(Direction.LEFT);
        game.tick();
        System.out.println(game.status() + "   <- source is empty now");
        game.tick();
        System.out.println(game.status());
        System.out.print(game.render());

        System.out.println("== Validation ==");
        attempt("null food source", () -> new SnakeGame(new Board(6, 3), new Cell(0, 1), null));
    }
}
```

```output
== Start ==
tick 0 head (0,1) len 1 score 0 food (2,1) RUNNING
......
H.*...
......
== Eat at (2,1) ==
tick 2 head (2,1) len 1 score 10 food (4,1) RUNNING
tick 3 head (3,1) len 2 score 10 food (4,1) RUNNING   <- grew this tick
......
..oH*.
......
== Eat at (4,1), next food (3,1) is under the snake ==
tick 4 head (4,1) len 2 score 20 food (3,0) RUNNING
...*..
...oH.
......
== Up and around to (3,0) ==
tick 6 head (3,0) len 3 score 30 food none RUNNING   <- source is empty now
tick 7 head (2,0) len 4 score 30 food none RUNNING
..Hoo.
....o.
......
== Validation ==
null food source: NullPointerException - foodSource
```

### Walkthrough

- Start pe hi pehla food (2,1) rakh diya gaya. Tick 2 pe khaaya: score 10, par length abhi bhi 1. Tick 3 pe tail ruki, length 2 ("grew this tick").
- Tick 4 pe (4,1) khaaya. Source ka agla position (3,1) us waqt snake ki body pe hai → skip. Uske baad (9,9) board ke bahar → skip. Phir (3,0) → yahi naya food.
- UP, LEFT ke baad tick 6 pe (3,0) khaaya, source khaali: `food none`, game RUNNING. Khaana khatam hona game over nahi hai.
- Tick 7 pe length 4: tick 5 (UP) pe bhi tail ruki thi (tick 4 ka khaana) aur tick 7 pe bhi (tick 6 ka khaana).

::: tip
Random food source ke saath "skip karke agla lo" loop board lagbhag bhar jaane pe bahut der chal sakta hai (ya hamesha, agar board poora bhar gaya). Production version free cells mein se hi chunta hai, ya snake ne poora board bhar diya toh game WON. Ye clarifying ya extension mein ek line bol do.
:::

## Level 3: self-collision, the tail edge case, obstacles

::: interview
"Snake apne aap se takraaye toh game over. Board pe kuch cells pe deewaren (obstacles) bhi hongi. Aur game khatam hone ke baad koi bhi action aaye toh use reject karo, chupchaap ignore nahi."
:::

### Kya badla aur kyun

1. **Tail wala edge case.** Head jis cell mein ja raha hai, wahan abhi tail hai. Legal hai ya nahi? Depend karta hai ki tail **isi tick** hat rahi hai ya nahi:

   | Is tick pe | Tail hilti hai? | Head tail ki cell mein jaaye |
   |---|---|---|
   | Grow nahi ho raha | Haan, tail wo cell khaali kar rahi hai | **Legal** (snake apni tail ke peechhe ghoom sakta hai) |
   | Grow ho raha hai (`pendingGrowth > 0`) | Nahi, tail wahi rukti hai | **SELF collision** |

   Level 2 ka seedha `occupied.contains(next)` pehle case ko bhi game over bol deta. Ab check hai: `occupied.contains(next) && !(next == tail && !growing)`.

2. **Order: pehle tail hatao, phir head jodo.** Jab `next == tail` aur grow nahi ho raha, tab ulta order (`occupied.add(next)` phir `occupied.remove(tail)`) Set se head ki cell hi mita deta hai, kyunki dono same cell hain. `body` mein cell hai, `occupied` mein nahi: invariant toot gaya, aur agla collision check galat. Ye bug demo mein nahi dikhta, teen tick baad dikhta hai.
3. **Obstacles `Board` mein.** `Board` record mein `Set<Cell> obstacles` juda. Purana `new Board(w, h)` ek extra constructor se ab bhi chalta hai, toh Level 1–2 ke call sites nahi badle. Validation: obstacle board ke andar, start obstacle pe nahi. Food source ka obstacle wala position bhi skip.
4. **`OverReason` enum** (WALL, OBSTACLE, SELF) string ki jagah.
5. **OVER ke baad `tick()`/`turn()` → `GameOverException`** (`IllegalStateException` ka subclass). Chupchaap ignore karne se caller ka bug chhup jaata hai, jaise ek loop jo game khatam hone ke baad bhi tick bhejta rahe.

Jo **nahi** badla: `Direction`, `Cell`, `FoodSource`, `SequenceFoodSource`, score aur growth ka logic. `render()` mein ek line juda (`#`).

```java run
import java.util.*;

public class Main {

    /** x grows to the right, y grows downward, so UP is y - 1. */
    enum Direction {
        UP(0, -1), DOWN(0, 1), LEFT(-1, 0), RIGHT(1, 0);

        final int dx, dy;

        Direction(int dx, int dy) { this.dx = dx; this.dy = dy; }

        Direction opposite() {
            return switch (this) {
                case UP -> DOWN;
                case DOWN -> UP;
                case LEFT -> RIGHT;
                case RIGHT -> LEFT;
            };
        }
    }

    record Cell(int x, int y) {
        Cell move(Direction d) { return new Cell(x + d.dx, y + d.dy); }

        @Override public String toString() { return "(" + x + "," + y + ")"; }
    }

    /** Level 3: obstacles are part of the board. The old two-argument constructor still works. */
    record Board(int width, int height, Set<Cell> obstacles) {
        Board {
            if (width < 1 || height < 1) throw new IllegalArgumentException("Board must be at least 1x1, got " + width + "x" + height);
            obstacles = Set.copyOf(obstacles);
            for (Cell o : obstacles)
                if (o.x() < 0 || o.y() < 0 || o.x() >= width || o.y() >= height)
                    throw new IllegalArgumentException("Obstacle " + o + " is outside the board");
        }

        Board(int width, int height) { this(width, height, Set.of()); }

        boolean contains(Cell c) { return c.x() >= 0 && c.y() >= 0 && c.x() < width && c.y() < height; }

        boolean isObstacle(Cell c) { return obstacles.contains(c); }
    }

    enum GameState { RUNNING, OVER }

    enum OverReason { WALL, OBSTACLE, SELF }

    static final class GameOverException extends IllegalStateException {
        GameOverException(String message) { super(message); }
    }

    /** Where food appears next. Injected, so the demo is deterministic; production would use a seeded Random. */
    interface FoodSource {
        Optional<Cell> next();
    }

    static final class SequenceFoodSource implements FoodSource {
        private final Iterator<Cell> cells;

        SequenceFoodSource(List<Cell> cells) { this.cells = List.copyOf(cells).iterator(); }

        @Override public Optional<Cell> next() { return cells.hasNext() ? Optional.of(cells.next()) : Optional.empty(); }
    }

    static final class SnakeGame {
        private static final int POINTS_PER_FOOD = 10;

        private final Board board;
        private final FoodSource foodSource;
        private final Deque<Cell> body = new ArrayDeque<>();   // head first, tail last
        private final Set<Cell> occupied = new HashSet<>();    // same cells as body, for O(1) lookups
        private Direction heading = Direction.RIGHT;
        private Direction lastMoved = Direction.RIGHT;
        private GameState state = GameState.RUNNING;
        private String overReason = "";
        private Cell food;            // null when the source has nothing left
        private int pendingGrowth;    // ticks on which the tail stays put
        private int score;
        private int ticks;

        SnakeGame(Board board, Cell start, FoodSource foodSource) {
            this.board = Objects.requireNonNull(board, "board");
            this.foodSource = Objects.requireNonNull(foodSource, "foodSource");
            Objects.requireNonNull(start, "start");
            if (!board.contains(start)) throw new IllegalArgumentException("Start " + start + " is outside the board");
            if (board.isObstacle(start)) throw new IllegalArgumentException("Start " + start + " is on an obstacle");
            body.addFirst(start);
            occupied.add(start);
            food = nextFood();
        }

        /** Skips positions that are on the snake or off the board; null when the source runs dry. */
        private Cell nextFood() {
            Optional<Cell> c;
            while ((c = foodSource.next()).isPresent()) {
                Cell cell = c.get();
                if (board.contains(cell) && !board.isObstacle(cell) && !occupied.contains(cell)) return cell;
            }
            return null;
        }

        Cell head() { return body.peekFirst(); }

        boolean turn(Direction d) {
            Objects.requireNonNull(d, "direction");
            ensureRunning("turn");
            if (d == heading || d == lastMoved.opposite()) return false;
            heading = d;
            return true;
        }

        GameState tick() {
            ensureRunning("tick");
            Cell next = head().move(heading);
            if (!board.contains(next)) return end(OverReason.WALL, next);
            if (board.isObstacle(next)) return end(OverReason.OBSTACLE, next);
            boolean growing = pendingGrowth > 0;
            // The tail cell is free this tick only if the tail actually moves, i.e. we are not growing.
            boolean intoLeavingTail = next.equals(body.peekLast()) && !growing;
            if (occupied.contains(next) && !intoLeavingTail) return end(OverReason.SELF, next);
            if (growing) {
                pendingGrowth--;                       // the tail stays where it is
            } else {
                occupied.remove(body.removeLast());    // remove the tail BEFORE adding the head
            }
            body.addFirst(next);
            occupied.add(next);
            lastMoved = heading;
            ticks++;
            if (next.equals(food)) {
                score += POINTS_PER_FOOD;
                pendingGrowth++;                       // length +1 on the next tick
                food = nextFood();
            }
            return state;
        }

        private void ensureRunning(String action) {
            if (state == GameState.OVER) throw new GameOverException("Cannot " + action + ": game is over (" + overReason + ")");
        }

        private GameState end(OverReason reason, Cell at) {
            state = GameState.OVER;
            overReason = reason + " at " + at;   // the snake stays where it was
            return state;
        }

        String status() {
            return "tick " + ticks + " head " + head() + " len " + body.size() + " score " + score
                    + " food " + (food == null ? "none" : food) + " " + state
                    + (state == GameState.OVER ? " (" + overReason + ")" : "");
        }

        String render() {
            StringBuilder sb = new StringBuilder();
            for (int y = 0; y < board.height(); y++) {
                for (int x = 0; x < board.width(); x++) {
                    Cell c = new Cell(x, y);
                    if (c.equals(head())) sb.append('H');
                    else if (board.isObstacle(c)) sb.append('#');
                    else if (occupied.contains(c)) sb.append('o');
                    else if (c.equals(food)) sb.append('*');
                    else sb.append('.');
                }
                sb.append('\n');
            }
            return sb.toString();
        }
    }

    static void attempt(String name, Runnable action) {
        try {
            action.run();
            System.out.println(name + ": no error (unexpected)");
        } catch (RuntimeException e) {
            System.out.println(name + ": " + e.getClass().getSimpleName() + " - " + e.getMessage());
        }
    }

    /** Plays a script of moves: a letter turns (U/D/L/R) and then ticks; '.' ticks straight on. */
    static void play(SnakeGame game, String moves) {
        for (char m : moves.toCharArray()) {
            switch (m) {
                case 'U' -> game.turn(Direction.UP);
                case 'D' -> game.turn(Direction.DOWN);
                case 'L' -> game.turn(Direction.LEFT);
                case 'R' -> game.turn(Direction.RIGHT);
                default -> { }
            }
            if (game.tick() == GameState.OVER) return;
        }
    }

    static SnakeGame squareSnake(Cell fourthFood) {
        // Three foods in a row grow the snake to length 4 in a 2x2 square: head (2,1), tail (2,0).
        FoodSource foods = new SequenceFoodSource(List.of(new Cell(1, 0), new Cell(2, 0), new Cell(3, 0), fourthFood));
        SnakeGame game = new SnakeGame(new Board(6, 4), new Cell(0, 0), foods);
        play(game, "...DL");
        return game;
    }

    public static void main(String[] args) {
        System.out.println("== A: chase the tail, not growing ==");
        SnakeGame a = squareSnake(new Cell(5, 3));
        System.out.println(a.status());
        System.out.print(a.render());
        play(a, "URDL");                      // four moves, each into the cell the tail is leaving
        System.out.println(a.status() + "   <- full lap, still alive");

        System.out.println("== B: same move, but growing ==");
        SnakeGame b = squareSnake(new Cell(2, 1)); // the last move of the setup eats this food
        System.out.println(b.status());
        play(b, "U");
        System.out.println(b.status());
        System.out.print(b.render());

        System.out.println("== C: obstacles ==");
        Board walled = new Board(6, 3, Set.of(new Cell(3, 1), new Cell(4, 1)));
        FoodSource foods = new SequenceFoodSource(List.of(new Cell(4, 1), new Cell(2, 1)));
        SnakeGame c = new SnakeGame(walled, new Cell(0, 1), foods); // (4,1) is an obstacle: skipped
        System.out.println(c.status());
        play(c, "...");                      // eats at (2,1), then runs into (3,1)
        System.out.println(c.status());
        System.out.print(c.render());

        System.out.println("== D: self-collision ==");
        FoodSource five = new SequenceFoodSource(List.of(new Cell(1, 1), new Cell(2, 1), new Cell(3, 1), new Cell(4, 1)));
        SnakeGame d = new SnakeGame(new Board(7, 4), new Cell(0, 1), five);
        play(d, ".....DLU");
        System.out.println(d.status());
        System.out.print(d.render());

        System.out.println("== After OVER and validation ==");
        attempt("tick", d::tick);
        attempt("turn", () -> d.turn(Direction.RIGHT));
        attempt("obstacle off board", () -> new Board(4, 4, Set.of(new Cell(4, 0))));
        attempt("start on obstacle", () -> new SnakeGame(walled, new Cell(3, 1), foods));
    }
}
```

```output
== A: chase the tail, not growing ==
tick 5 head (2,1) len 4 score 30 food (5,3) RUNNING
..oo..
..Ho..
......
.....*
tick 9 head (2,1) len 4 score 30 food (5,3) RUNNING   <- full lap, still alive
== B: same move, but growing ==
tick 5 head (2,1) len 4 score 40 food none RUNNING
tick 5 head (2,1) len 4 score 40 food none OVER (SELF at (2,0))
..oo..
..Ho..
......
......
== C: obstacles ==
tick 0 head (0,1) len 1 score 0 food (2,1) RUNNING
tick 2 head (2,1) len 1 score 10 food none OVER (OBSTACLE at (3,1))
......
..H##.
......
== D: self-collision ==
tick 7 head (4,2) len 5 score 40 food none OVER (SELF at (4,1))
.......
...ooo.
....Ho.
.......
== After OVER and validation ==
tick: GameOverException - Cannot tick: game is over (SELF at (4,1))
turn: GameOverException - Cannot turn: game is over (SELF at (4,1))
obstacle off board: IllegalArgumentException - Obstacle (4,0) is outside the board
start on obstacle: IllegalArgumentException - Start (3,1) is on an obstacle
```

### Walkthrough

- Setup `...DL`: teen foods se snake length 4 ka hota hai aur 2×2 square mein baith jaata hai: head (2,1), tail (2,0). Board pe `oo` upar, `Ho` neeche.
- **A**: `URDL`, har move us cell mein jo tail isi tick khaali kar rahi hai. Poora chakkar, tick 9, snake zinda aur wapas same jagah. Level 2 ka check yahan pehle hi move pe game over bol deta.
- **B**: same setup, par chautha food (2,1) pe tha, jo setup ke aakhri `L` ne khaaya: `pendingGrowth = 1`. Ab UP (2,0) mein: tail is tick nahi hilegi → `SELF at (2,0)`. Tick counter 5 pe hi hai, kyunki takkar wala move hua hi nahi.
- **C**: food source ka pehla position (4,1) obstacle hai → skip, food (2,1). Khaane ke baad agla move (3,1) obstacle mein → `OBSTACLE at (3,1)`.
- **D**: length 5 ka snake neeche, left, phir UP apni body ke beech (4,1) mein. Ye tail nahi hai → SELF.
- OVER ke baad `tick` aur `turn` dono `GameOverException`, message mein kaaran ke saath.

::: warn
Tail wala case galat karne ke do tareeke hain aur dono common hain: (1) har `occupied` cell ko collision maan lena, jisse tail-chase game over ho jaata hai; (2) tail ko hamesha free maan lena, jisse grow karte hue snake apni hi tail mein ghus jaata hai aur `Set` aur `Deque` alag ho jaate hain. Dono cases demo mein print karo, interviewer exactly yahi dekhna chahta hai.
:::

## Level 4: levels, speed and a clock-driven loop

::: interview
"Har 3 khaane pe level badhe aur game tez ho: 500 ms ka tick, har level pe 50 ms kam, par 200 ms se neeche nahi. Game asli time pe chalna chahiye, aur pause/resume bhi chahiye. Pause ka time game mein count nahi hona chahiye."
:::

### Kya badla aur kyun

1. **`SpeedPolicy` record (data, code nahi)**: `level = 1 + foods / 3`, `interval = max(200, 500 - 50 × (level - 1))`. Kal "har 5 khaane pe level" ya "100 ms floor" aaye toh sirf naya policy object.

   | Level | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8+ |
   |---|---|---|---|---|---|---|---|---|
   | Tick interval (ms) | 500 | 450 | 400 | 350 | 300 | 250 | 200 | 200 |

2. **`Clock` inject hota hai, aur naya method `advanceTo(Instant now)`.** Game loop (production mein ek `ScheduledExecutorService` jo har ~16 ms `update()` bulata hai) sirf bolta hai "abhi time ye hai". Engine khud gin leta hai ki kitne ticks due hain aur sab chala deta hai (**catch-up loop**):

   ```java nocheck
   while (state == RUNNING) {
       Instant due = lastTickAt.plus(interval());   // re-read every time: a level-up changes the gap
       if (due.isAfter(now)) break;
       lastTickAt = due;                            // step by the schedule, not to 'now'
       tick();
   }
   ```

   Teen baatein jo interviewer dhoondhta hai:
   - `interval()` **har iteration pe dobara** padho. Catch-up ke beech mein 3rd food khaaya toh agla tick 450 ms baad, 500 baad nahi.
   - `lastTickAt = due`, **`now` nahi**. `now` likha toh har update ka jitter (16 ms frame, GC pause) schedule mein judta jaata hai (drift), aur ek lamba gap aane pe sirf ek tick chalta hai.
   - `due == now` pe tick chalta hai (`!due.isAfter(now)`). Boundary bolo aur demo mein dikhao.
3. **Pause/resume**: `pause()` pehle `advanceTo(now)` karta hai (jo ticks pause se pehle due the, wo ho jaayein), phir `pausedAt = now`. `resume()` pe `lastTickAt += (now - pausedAt)`: pause ka stretch "hua hi nahi". Isse pause se pehle ka partial progress bhi bachta hai: 450 ms ke tick mein 150 ms guzre the, toh resume ke 300 ms baad agla tick.
4. **Rules**: paused game pe `turn()` ignore (`false`), taaki pause mein moves line up na hon. `advanceTo()` paused ya OVER game pe khaali list deta hai, error nahi, kyunki time ka guzarna player ka action nahi hai; game loop use bina soche bulata rehta hai. `pause`/`resume`/`turn` OVER ke baad `GameOverException`; do baar `pause` ya bina pause ke `resume` → `IllegalStateException`.
5. **Thread safety: ek lock.** Ab input thread `turn()` bulata hai aur game-loop thread `update()`. Har public method `synchronized` hai, yaani game object ka monitor hi ek lock hai. `ConcurrentHashMap` ya `ConcurrentLinkedDeque` kyun nahi: invariant kai fields mein phaila hai (`body`, `occupied`, `food`, `pendingGrowth`, `state`, `heading`). Har collection alag se thread-safe ho, tab bhi "tail hatao + head jodo + food check" ek saath atomic nahi hota. Demo single-threaded hai, taaki output deterministic rahe.

Jo **nahi** badla: `Direction`, `Cell`, `Board`, `FoodSource`, aur `tick()` ke saare collision rules. `tick()` ab bhi "ek step ke rules" hai; `advanceTo()` sirf decide karta hai ki kab aur kitni baar. Isi seam ki wajah se Level 4 ek naya method hai, `tick()` ka rewrite nahi. `tick()` mein bas `foodsEaten++` juda, jisse level nikalta hai.

```java run
import java.time.*;
import java.util.*;

public class Main {

    /** x grows to the right, y grows downward, so UP is y - 1. */
    enum Direction {
        UP(0, -1), DOWN(0, 1), LEFT(-1, 0), RIGHT(1, 0);

        final int dx, dy;

        Direction(int dx, int dy) { this.dx = dx; this.dy = dy; }

        Direction opposite() {
            return switch (this) {
                case UP -> DOWN;
                case DOWN -> UP;
                case LEFT -> RIGHT;
                case RIGHT -> LEFT;
            };
        }
    }

    record Cell(int x, int y) {
        Cell move(Direction d) { return new Cell(x + d.dx, y + d.dy); }

        @Override public String toString() { return "(" + x + "," + y + ")"; }
    }

    /** Level 3: obstacles are part of the board. The old two-argument constructor still works. */
    record Board(int width, int height, Set<Cell> obstacles) {
        Board {
            if (width < 1 || height < 1) throw new IllegalArgumentException("Board must be at least 1x1, got " + width + "x" + height);
            obstacles = Set.copyOf(obstacles);
            for (Cell o : obstacles)
                if (o.x() < 0 || o.y() < 0 || o.x() >= width || o.y() >= height)
                    throw new IllegalArgumentException("Obstacle " + o + " is outside the board");
        }

        Board(int width, int height) { this(width, height, Set.of()); }

        boolean contains(Cell c) { return c.x() >= 0 && c.y() >= 0 && c.x() < width && c.y() < height; }

        boolean isObstacle(Cell c) { return obstacles.contains(c); }
    }

    enum GameState { RUNNING, OVER }

    enum OverReason { WALL, OBSTACLE, SELF }

    static final class GameOverException extends IllegalStateException {
        GameOverException(String message) { super(message); }
    }

    /** Where food appears next. Injected, so the demo is deterministic; production would use a seeded Random. */
    interface FoodSource {
        Optional<Cell> next();
    }

    static final class SequenceFoodSource implements FoodSource {
        private final Iterator<Cell> cells;

        SequenceFoodSource(List<Cell> cells) { this.cells = List.copyOf(cells).iterator(); }

        @Override public Optional<Cell> next() { return cells.hasNext() ? Optional.of(cells.next()) : Optional.empty(); }
    }

    /** Level 4: speed rules as data. Every 3 foods is a level; each level is 50 ms faster, never below 200 ms. */
    record SpeedPolicy(Duration start, Duration step, Duration floor, int foodsPerLevel) {
        SpeedPolicy {
            if (foodsPerLevel < 1) throw new IllegalArgumentException("foodsPerLevel must be at least 1");
            if (step.isNegative()) throw new IllegalArgumentException("step cannot be negative");
            if (floor.isZero() || floor.isNegative() || start.compareTo(floor) < 0)
                throw new IllegalArgumentException("Need 0 < floor <= start");
        }

        static SpeedPolicy classic() {
            return new SpeedPolicy(Duration.ofMillis(500), Duration.ofMillis(50), Duration.ofMillis(200), 3);
        }

        int level(int foodsEaten) { return 1 + foodsEaten / foodsPerLevel; }

        Duration interval(int level) {
            Duration d = start.minus(step.multipliedBy(level - 1));
            return d.compareTo(floor) < 0 ? floor : d;
        }
    }

    /**
     * One lock (this object's monitor) guards all game state: an input thread calls turn() while the game-loop
     * thread calls update(). body, occupied, food and state change together, so they need one lock, not
     * thread-safe collections.
     */
    static final class SnakeGame {
        private static final int POINTS_PER_FOOD = 10;

        private final Board board;
        private final FoodSource foodSource;
        private final Deque<Cell> body = new ArrayDeque<>();   // head first, tail last
        private final Set<Cell> occupied = new HashSet<>();    // same cells as body, for O(1) lookups
        private Direction heading = Direction.RIGHT;
        private Direction lastMoved = Direction.RIGHT;
        private GameState state = GameState.RUNNING;
        private String overReason = "";
        private Cell food;            // null when the source has nothing left
        private int pendingGrowth;    // ticks on which the tail stays put
        private int score;
        private int ticks;
        private int foodsEaten;
        private final Clock clock;
        private final SpeedPolicy speed;
        private Instant lastTickAt;   // when the last tick was due (not when update() happened to run)
        private Instant pausedAt;     // null while not paused

        SnakeGame(Board board, Cell start, FoodSource foodSource, Clock clock, SpeedPolicy speed) {
            this.board = Objects.requireNonNull(board, "board");
            this.foodSource = Objects.requireNonNull(foodSource, "foodSource");
            this.clock = Objects.requireNonNull(clock, "clock");
            this.speed = Objects.requireNonNull(speed, "speed");
            this.lastTickAt = clock.instant();
            Objects.requireNonNull(start, "start");
            if (!board.contains(start)) throw new IllegalArgumentException("Start " + start + " is outside the board");
            if (board.isObstacle(start)) throw new IllegalArgumentException("Start " + start + " is on an obstacle");
            body.addFirst(start);
            occupied.add(start);
            food = nextFood();
        }

        /** Skips positions that are on the snake or off the board; null when the source runs dry. */
        private Cell nextFood() {
            Optional<Cell> c;
            while ((c = foodSource.next()).isPresent()) {
                Cell cell = c.get();
                if (board.contains(cell) && !board.isObstacle(cell) && !occupied.contains(cell)) return cell;
            }
            return null;
        }

        Cell head() { return body.peekFirst(); }

        int level() { return speed.level(foodsEaten); }

        Duration interval() { return speed.interval(level()); }

        /** Input while paused is ignored, so a player cannot line up moves during a pause. */
        synchronized boolean turn(Direction d) {
            Objects.requireNonNull(d, "direction");
            ensureRunning("turn");
            if (pausedAt != null) return false;
            if (d == heading || d == lastMoved.opposite()) return false;
            heading = d;
            return true;
        }

        /** The rules of one step. update()/advanceTo() decide when to call it. */
        synchronized GameState tick() {
            ensureRunning("tick");
            Cell next = head().move(heading);
            if (!board.contains(next)) return end(OverReason.WALL, next);
            if (board.isObstacle(next)) return end(OverReason.OBSTACLE, next);
            boolean growing = pendingGrowth > 0;
            // The tail cell is free this tick only if the tail actually moves, i.e. we are not growing.
            boolean intoLeavingTail = next.equals(body.peekLast()) && !growing;
            if (occupied.contains(next) && !intoLeavingTail) return end(OverReason.SELF, next);
            if (growing) {
                pendingGrowth--;                       // the tail stays where it is
            } else {
                occupied.remove(body.removeLast());    // remove the tail BEFORE adding the head
            }
            body.addFirst(next);
            occupied.add(next);
            lastMoved = heading;
            ticks++;
            if (next.equals(food)) {
                score += POINTS_PER_FOOD;
                foodsEaten++;                          // may raise the level: the next interval is shorter
                pendingGrowth++;                       // length +1 on the next tick
                food = nextFood();
            }
            return state;
        }

        /** Runs every tick that has fallen due by 'now', at the speed in force for each one. */
        synchronized List<Instant> advanceTo(Instant now) {
            List<Instant> ran = new ArrayList<>();
            if (state == GameState.OVER || pausedAt != null) return ran;   // time passing is not an action: no error
            while (state == GameState.RUNNING) {
                Instant due = lastTickAt.plus(interval());   // re-read: a level-up mid-way changes the gap
                if (due.isAfter(now)) break;
                lastTickAt = due;                            // step by the schedule, not to 'now': no drift
                tick();
                ran.add(due);
            }
            return ran;
        }

        List<Instant> update() { return advanceTo(clock.instant()); }

        synchronized void pause() {
            ensureRunning("pause");
            if (pausedAt != null) throw new IllegalStateException("Already paused");
            Instant now = clock.instant();
            advanceTo(now);                        // ticks that were due before the pause still happen
            if (state == GameState.RUNNING) pausedAt = now;
        }

        synchronized void resume() {
            ensureRunning("resume");
            if (pausedAt == null) throw new IllegalStateException("Not paused");
            Instant now = clock.instant();
            lastTickAt = lastTickAt.plus(Duration.between(pausedAt, now));   // the paused stretch never happened
            pausedAt = null;
        }

        synchronized Instant nextTickDue() { return lastTickAt.plus(interval()); }

        private void ensureRunning(String action) {
            if (state == GameState.OVER) throw new GameOverException("Cannot " + action + ": game is over (" + overReason + ")");
        }

        private GameState end(OverReason reason, Cell at) {
            state = GameState.OVER;
            overReason = reason + " at " + at;   // the snake stays where it was
            return state;
        }

        synchronized String status() {
            return "tick " + ticks + " head " + head() + " len " + body.size() + " score " + score
                    + " level " + level() + " (" + interval().toMillis() + "ms)"
                    + " " + (pausedAt != null ? "PAUSED" : state)
                    + (state == GameState.OVER ? " (" + overReason + ")" : "");
        }

        synchronized String render() {
            StringBuilder sb = new StringBuilder();
            for (int y = 0; y < board.height(); y++) {
                for (int x = 0; x < board.width(); x++) {
                    Cell c = new Cell(x, y);
                    if (c.equals(head())) sb.append('H');
                    else if (board.isObstacle(c)) sb.append('#');
                    else if (occupied.contains(c)) sb.append('o');
                    else if (c.equals(food)) sb.append('*');
                    else sb.append('.');
                }
                sb.append('\n');
            }
            return sb.toString();
        }
    }

    static void attempt(String name, Runnable action) {
        try {
            action.run();
            System.out.println(name + ": no error (unexpected)");
        } catch (RuntimeException e) {
            System.out.println(name + ": " + e.getClass().getSimpleName() + " - " + e.getMessage());
        }
    }

    /** A clock the demo moves by hand. Production code passes Clock.systemUTC(). */
    static final class MutableClock extends Clock {
        private volatile Instant now;
        private final ZoneId zone;

        MutableClock(Instant start, ZoneId zone) { this.now = start; this.zone = zone; }

        synchronized void advance(Duration d) {
            if (d.isNegative()) throw new IllegalArgumentException("time only moves forward: " + d);
            now = now.plus(d);
        }

        @Override public ZoneId getZone() { return zone; }
        @Override public Clock withZone(ZoneId z) { return new MutableClock(now, z); }
        @Override public Instant instant() { return now; }
    }

    static final Instant T0 = Instant.parse("2026-12-11T10:00:00Z");

    static String at(Instant t) { return "+" + Duration.between(T0, t).toMillis() + "ms"; }

    /** Moves the clock to T0 + ms and lets the game catch up. */
    static void updateAt(MutableClock clock, SnakeGame game, long ms) {
        clock.advance(Duration.between(clock.instant(), T0.plusMillis(ms)));
        List<String> ran = game.update().stream().map(Main::at).toList();
        System.out.println("update at " + at(clock.instant()) + ": ticks " + ran + " -> " + game.status());
    }

    public static void main(String[] args) {
        System.out.println("== Speed table ==");
        SpeedPolicy classic = SpeedPolicy.classic();
        StringBuilder table = new StringBuilder();
        for (int level = 1; level <= 8; level++) table.append("L").append(level).append('=').append(classic.interval(level).toMillis()).append(' ');
        System.out.println(table.toString().trim());

        MutableClock clock = new MutableClock(T0, ZoneOffset.UTC);
        List<Cell> row = new ArrayList<>();
        for (int x = 1; x <= 7; x++) row.add(new Cell(x, 1));          // food on every cell ahead
        SnakeGame game = new SnakeGame(new Board(10, 3), new Cell(0, 1), new SequenceFoodSource(row), clock, classic);
        System.out.println(game.status());

        System.out.println("== Catch-up ==");
        updateAt(clock, game, 499);
        updateAt(clock, game, 1200);
        updateAt(clock, game, 2000);                                  // 3rd food at +1500 -> next gap is 450
        System.out.println("next tick due " + at(game.nextTickDue()));

        System.out.println("== Pause ==");
        clock.advance(Duration.ofMillis(100));
        game.pause();
        System.out.println("paused at " + at(clock.instant()) + " -> " + game.status());
        updateAt(clock, game, 9000);
        System.out.println("turn DOWN while paused -> " + game.turn(Direction.DOWN));
        attempt("pause again", game::pause);
        game.resume();
        System.out.println("resumed at " + at(clock.instant()) + ", next tick due " + at(game.nextTickDue()));
        updateAt(clock, game, 9299);
        updateAt(clock, game, 9300);                                  // exactly due: the tick runs
        attempt("resume while running", game::resume);

        System.out.println("== Run into the wall ==");
        updateAt(clock, game, 20000);
        System.out.print(game.render());

        System.out.println("== After OVER ==");
        updateAt(clock, game, 30000);
        attempt("turn", () -> game.turn(Direction.UP));
        attempt("pause", game::pause);
        attempt("resume", game::resume);
        attempt("bad policy", () -> new SpeedPolicy(Duration.ofMillis(100), Duration.ofMillis(50), Duration.ofMillis(200), 3));
    }
}
```

```output
== Speed table ==
L1=500 L2=450 L3=400 L4=350 L5=300 L6=250 L7=200 L8=200
tick 0 head (0,1) len 1 score 0 level 1 (500ms) RUNNING
== Catch-up ==
update at +499ms: ticks [] -> tick 0 head (0,1) len 1 score 0 level 1 (500ms) RUNNING
update at +1200ms: ticks [+500ms, +1000ms] -> tick 2 head (2,1) len 2 score 20 level 1 (500ms) RUNNING
update at +2000ms: ticks [+1500ms, +1950ms] -> tick 4 head (4,1) len 4 score 40 level 2 (450ms) RUNNING
next tick due +2400ms
== Pause ==
paused at +2100ms -> tick 4 head (4,1) len 4 score 40 level 2 (450ms) PAUSED
update at +9000ms: ticks [] -> tick 4 head (4,1) len 4 score 40 level 2 (450ms) PAUSED
turn DOWN while paused -> false
pause again: IllegalStateException - Already paused
resumed at +9000ms, next tick due +9300ms
update at +9299ms: ticks [] -> tick 4 head (4,1) len 4 score 40 level 2 (450ms) RUNNING
update at +9300ms: ticks [+9300ms] -> tick 5 head (5,1) len 5 score 50 level 2 (450ms) RUNNING
resume while running: IllegalStateException - Not paused
== Run into the wall ==
update at +20000ms: ticks [+9750ms, +10150ms, +10550ms, +10950ms, +11350ms] -> tick 9 head (9,1) len 8 score 70 level 3 (400ms) OVER (WALL at (10,1))
..........
..oooooooH
..........
== After OVER ==
update at +30000ms: ticks [] -> tick 9 head (9,1) len 8 score 70 level 3 (400ms) OVER (WALL at (10,1))
turn: GameOverException - Cannot turn: game is over (WALL at (10,1))
pause: GameOverException - Cannot pause: game is over (WALL at (10,1))
resume: GameOverException - Cannot resume: game is over (WALL at (10,1))
bad policy: IllegalArgumentException - Need 0 < floor <= start
```

### Walkthrough

- Food har agli cell pe hai, toh har tick ek khaana. +499 ms pe kuch due nahi. +1200 pe +500 aur +1000 wale do ticks ek saath (catch-up).
- +2000 pe: +1500 wala tick teesra khaana khaata hai → level 2, interval 450. Isliye agla tick +2000 nahi, **+1950** pe due tha, aur wo bhi isi update mein chala. Agla due +2400.
- +2100 pe pause (koi tick due nahi tha). +9000 tak update kuch nahi chalata; paused mein `turn DOWN` ignore; dobara pause → error.
- +9000 pe resume: pause 6900 ms ka tha, toh `lastTickAt` 1950 → 8850, agla due 8850 + 450 = **+9300**. Pause se pehle 150 ms guzre the, baaki 300 resume ke baad.
- +9299 pe kuch nahi, +9300 pe exactly due tick chala (boundary).
- +20000 ka ek update paanch ticks chalata hai: +9750 pe chhatha khaana → level 3, toh agle gaps 400 ms: +10150, +10550, +10950, aur +11350 pe (10,1) deewar → OVER. Loop wahin ruk gaya, +11750 wala tick nahi chala.
- OVER ke baad update khaali list deta hai; `turn`, `pause`, `resume` sab `GameOverException`.

::: tip
"Laptop 10 minute sleep mein raha, wapas aaya toh?" Catch-up loop 1,200 ticks ek saath chala dega aur snake deewar mein. Production mein ek cap rakho (ek update mein max 5 ticks, phir `lastTickAt = now`), ya gap bada ho toh auto-pause. Ye trade-off bolna strong signal hai; code mein bas ek counter hai.
:::

## Follow-up: turn buffering

::: interview
"Ek player ne do keys bahut jaldi dabayi, dono ek hi tick ke beech: pehle UP, phir LEFT. Snake RIGHT ja raha tha. Kya hoga?"
:::

Player ka matlab saaf hai: "upar mud, phir left". Teen implementations, teen alag nateeje:

| Strategy | UP | LEFT | Nateeja |
|---|---|---|---|
| `OVERWRITE`: reversal ko maangi gayi `heading` ke against check karo | heading = UP | LEFT, UP ka ulta nahi → heading = LEFT | Agla tick seedha LEFT, yaani **pichhle move ka ulta**: head apni gardan mein, SELF collision |
| `CHECK_LAST_MOVE`: `lastMoved` ke against (hamare Level 1–4) | heading = UP | RIGHT ka ulta → **ignore** | Safe, par LEFT kho gaya; snake seedha upar jaata rehta hai |
| `BUFFERED`: turns ki queue | queue [UP] | UP ke against check → queue [UP, LEFT] | Tick 1 UP, tick 2 LEFT: wahi jo player chahta tha |

Fix ek chhoti `InputBuffer` class hai:

- `offer(d, current)`: naya turn **queue ke aakhri turn** ke against check hota hai (queue khaali ho toh current heading ke against). Same ya ulta → reject.
- Capacity chhoti (2–3). Key mash karne pe 10 turns queue mein jama ho jaayein toh snake player ke haath se nikal jaata hai; extra presses drop.
- Har tick `nextHeading()` **ek hi** turn nikaalta hai.

```java run
import java.util.*;

public class Main {

    enum Direction {
        UP(0, -1), DOWN(0, 1), LEFT(-1, 0), RIGHT(1, 0);

        final int dx, dy;

        Direction(int dx, int dy) { this.dx = dx; this.dy = dy; }

        Direction opposite() {
            return switch (this) {
                case UP -> DOWN;
                case DOWN -> UP;
                case LEFT -> RIGHT;
                case RIGHT -> LEFT;
            };
        }
    }

    record Cell(int x, int y) {
        Cell move(Direction d) { return new Cell(x + d.dx, y + d.dy); }

        @Override public String toString() { return "(" + x + "," + y + ")"; }
    }

    /** The fix: queue turns between ticks; validate each one against the turn queued before it. */
    static final class InputBuffer {
        private final Deque<Direction> queue = new ArrayDeque<>();
        private final int capacity;

        InputBuffer(int capacity) { this.capacity = capacity; }

        /** 'current' is the heading the snake will keep if nothing is queued. */
        boolean offer(Direction d, Direction current) {
            Direction last = queue.isEmpty() ? current : queue.peekLast();
            if (d == last || d == last.opposite()) return false;   // no-op or a reversal of the previous turn
            if (queue.size() == capacity) return false;            // mashing keys: drop the extra presses
            queue.addLast(d);
            return true;
        }

        /** Called once per tick: at most one queued turn is applied. */
        Direction nextHeading(Direction current) { return queue.isEmpty() ? current : queue.pollFirst(); }

        List<Direction> pending() { return List.copyOf(queue); }
    }

    enum TurnMode { OVERWRITE, CHECK_LAST_MOVE, BUFFERED }

    /** Just enough snake to compare the three input strategies: no food, no walls. */
    static final class MiniSnake {
        private final TurnMode mode;
        private final Deque<Cell> body = new ArrayDeque<>();
        private final Set<Cell> occupied = new HashSet<>();
        private final InputBuffer buffer = new InputBuffer(2);
        private Direction heading = Direction.RIGHT;
        private Direction lastMoved = Direction.RIGHT;
        private String over;

        MiniSnake(TurnMode mode, List<Cell> headFirst) {
            this.mode = mode;
            for (Cell c : headFirst) { body.addLast(c); occupied.add(c); }
        }

        boolean turn(Direction d) {
            return switch (mode) {
                case OVERWRITE -> {                       // bug: checks against the last *requested* heading
                    if (d == heading || d == heading.opposite()) yield false;
                    heading = d;
                    yield true;
                }
                case CHECK_LAST_MOVE -> {                 // safe, but the second quick turn is lost
                    if (d == heading || d == lastMoved.opposite()) yield false;
                    heading = d;
                    yield true;
                }
                case BUFFERED -> buffer.offer(d, heading);
            };
        }

        void tick() {
            if (over != null) return;
            if (mode == TurnMode.BUFFERED) heading = buffer.nextHeading(heading);
            Cell next = body.peekFirst().move(heading);
            if (occupied.contains(next) && !next.equals(body.peekLast())) {
                over = "SELF at " + next;
                return;
            }
            occupied.remove(body.removeLast());
            body.addFirst(next);
            occupied.add(next);
            lastMoved = heading;
        }

        String status() { return "head " + body.peekFirst() + (over == null ? "" : " OVER (" + over + ")"); }
    }

    public static void main(String[] args) {
        List<Cell> start = List.of(new Cell(3, 2), new Cell(2, 2), new Cell(1, 2));   // heading RIGHT
        for (TurnMode mode : TurnMode.values()) {
            MiniSnake s = new MiniSnake(mode, start);
            boolean up = s.turn(Direction.UP);
            boolean left = s.turn(Direction.LEFT);              // both pressed before the next tick
            s.tick();
            String first = s.status();
            s.tick();
            System.out.printf("%-15s UP %-5s LEFT %-5s | tick 1: %s | tick 2: %s%n", mode, up, left, first, s.status());
        }

        System.out.println("== Buffer rules ==");
        InputBuffer b = new InputBuffer(2);
        System.out.println("UP    -> " + b.offer(Direction.UP, Direction.RIGHT) + " " + b.pending());
        System.out.println("DOWN  -> " + b.offer(Direction.DOWN, Direction.RIGHT) + " " + b.pending() + "  (reverses the queued UP)");
        System.out.println("LEFT  -> " + b.offer(Direction.LEFT, Direction.RIGHT) + " " + b.pending());
        System.out.println("DOWN  -> " + b.offer(Direction.DOWN, Direction.RIGHT) + " " + b.pending() + "  (buffer full)");
        System.out.println("tick uses " + b.nextHeading(Direction.RIGHT) + ", then " + b.nextHeading(Direction.UP)
                + ", then " + b.nextHeading(Direction.LEFT));
    }
}
```

```output
OVERWRITE       UP true  LEFT true  | tick 1: head (3,2) OVER (SELF at (2,2)) | tick 2: head (3,2) OVER (SELF at (2,2))
CHECK_LAST_MOVE UP true  LEFT false | tick 1: head (3,1) | tick 2: head (3,0)
BUFFERED        UP true  LEFT true  | tick 1: head (3,1) | tick 2: head (2,1)
== Buffer rules ==
UP    -> true [UP]
DOWN  -> false [UP]  (reverses the queued UP)
LEFT  -> true [UP, LEFT]
DOWN  -> false [UP, LEFT]  (buffer full)
tick uses UP, then LEFT, then LEFT
```

- `OVERWRITE`: dono turns accept, tick 1 pe head (2,2) mein, jo gardan hai (tail nahi) → game over. Ye bug sirf tab dikhta hai jab do keys ek tick ke andar aayein, isliye manual testing mein aksar chhoot jaata hai.
- `CHECK_LAST_MOVE`: LEFT `false`, snake (3,1), (3,0): safe par player ka input kho gaya.
- `BUFFERED`: (3,1) phir (2,1).
- Buffer rules: queued UP ke baad DOWN ulta hai → reject; LEFT accept; queue full hone pe DOWN drop. Ticks UP, LEFT nikaalte hain, phir queue khaali toh heading wahi rehti hai.

Hamare `SnakeGame` mein ye do line ka badlav hai, aur buffer game ke lock ke andar hi rehta hai (input aur tick alag threads se aate hain):

```java nocheck
synchronized boolean turn(Direction d) {
    ensureRunning("turn");
    return pausedAt == null && input.offer(d, heading);   // input = new InputBuffer(2)
}

// first line inside tick(), before computing next:
heading = input.nextHeading(heading);
```

## What the interviewer grades

| Kya dekhte hain | Strong signal | Weak signal |
|---|---|---|
| Clarifying | Coordinates, reversal rule, wall rule, OVER ke baad kya, sab pooch ke likha | Seedha code, "UP matlab y++ ya y--?" pe beech mein atke |
| Data structures | `Deque` + `Set`, O(1) tick bol ke justify kiya | `ArrayList` + `contains`, "length n pe cost?" pe chup |
| Collision rules | Tail-chase legal, grow karte hue tail = collision, dono demo mein | Har body cell collision, ya tail hamesha free |
| Invariants | `body` aur `occupied` sync, tail pehle hatao phir head jodo | Order ulta, Set aur Deque alag ho gaye |
| Seams | `FoodSource` aur `Clock` inject, `SpeedPolicy` data, `tick()` aur scheduling alag | `new Random()` aur `System.currentTimeMillis()` engine ke andar, `Thread.sleep` loop |
| Time handling | Catch-up loop, interval har iteration pe, `lastTickAt += interval`, pause shift | Ek update = ek tick, `lastTickAt = now`, pause ka time game mein gina |
| Edge cases | Reversal, food snake pe, source khaali, exact due boundary, OVER ke baad actions | Sirf happy path |
| Concurrency | Ek lock, kyun concurrent collections kaafi nahi, demo deterministic | Har collection concurrent, ya koi lock nahi |
| Communication | Har level pe "kya badla, kya nahi badla" bola | 15 minute chup typing |

## Common mistakes

- Reversal ko maangi gayi heading ke against check karna: do quick keys (UP, LEFT) mein snake apni gardan mein ghus jaata hai. `lastMoved` ya input buffer ke against check karo.
- Body `ArrayList` mein aur har tick `contains`: O(n) tick, aur head ko index 0 pe rakho toh `add(0, …)` bhi O(n).
- `body` aur `occupied` ko alag-alag update karna aur order ulta: `next == tail` wale tick pe Set se head ki cell gayab.
- Tail-chase ko collision maan lena, ya grow karte hue tail ko free maan lena.
- Food position check na karna: khaana snake ke upar ya obstacle pe paida ho jaata hai. Ya source khaali hone pe `NoSuchElementException` aur game crash.
- x/y ka confusion: `grid[x][y]` aur render `[row][col]`, snake UP pe left jaata dikhta hai.
- Engine ke andar `new Random()`, `System.currentTimeMillis()` ya `Thread.sleep(interval)`: demo deterministic nahi, test ke liye asli wait.
- Catch-up mein interval ek baar padhna (level-up ke baad bhi purani speed), ya `lastTickAt = now` (drift, aur lamba gap = sirf ek tick).
- Pause ke baad `lastTickAt` shift na karna: resume hote hi pause ke saare "missed" ticks ek saath chal jaate hain aur snake deewar mein.
- OVER ke baad actions chupchaap ignore karna jab interviewer ne reject maanga, ya ulta, game loop ke `update()` pe bhi exception phenk dena.

## Scale follow-up: multiplayer snake on a server

::: interview
"Ab ye online multiplayer game hai: ek room mein 10 players, lakhon rooms ek saath, aur ek global leaderboard. Kya badlega?"
:::

1. **Server authoritative hai.** Game state sirf server pe; client sirf inputs bhejta hai (`turn` + ek sequence number), apni position kabhi nahi, warna cheating aasaan. Har room ka ek tick loop server pe chalta hai (jaise 10 ticks/sec), wahi `advanceTo(clock.instant())` jo humne Level 4 mein likha, bas `Clock.systemUTC()` ke saath. Har player ka apna `InputBuffer`; late input agle tick pe lagta hai. Collision ab players ke beech bhi hai: ek tick mein saare heads ek saath move, phir collisions resolve (do heads ek cell mein = dono out), taaki result input order pe depend na kare.
2. **Transport: WebSockets.** Inputs aur updates dono taraf, low latency mein, isliye WebSocket ([Real-time: WebSockets, SSE & long polling](#/topic/hld-03)). Har tick poora board nahi, sirf **diff** bhejo: har snake ka naya head, hati hui tail, naya food. Join ya reconnect pe ek full snapshot, phir diffs; har message pe tick number taaki client gap pakad ke snapshot maang sake. Client beech ke frames interpolate karta hai.
3. **Rooms shard by game id.** Ek room hamesha **ek** server pe, ek thread pe (actor jaisa), toh cross-machine lock ki zaroorat hi nahi; Level 4 ka ek lock bas us process ke andar hai. Room → server mapping consistent hashing se ([Consistent hashing](#/topic/hld-12), [Sharding & partitioning](#/topic/hld-11)). Players ka WebSocket gateway layer pe connection, jo room id dekh ke sahi game server tak route karta hai ([Load balancers & API gateway](#/topic/hld-05)); connection gateway ka pattern [Chat App](#/topic/hld-d05) design mein detail mein hai.
4. **Input spam aur abuse**: per-player input rate limit (ek tick mein 2–3 se zyada turns ka matlab nahi), sequence number se duplicate/purane inputs drop ([Rate limiting](#/topic/hld-20)).
5. **Leaderboard**: game khatam hone pe server ek `GameFinished(gameId, playerId, score)` event Kafka pe daalta hai ([Message queues, Kafka & pub-sub](#/topic/hld-18)). Leaderboard service Redis sorted set mein score update karta hai ([Design: Leaderboard](#/topic/hld-d16)); `gameId` se idempotent, taaki retry pe score do baar na jude ([Idempotency & unique IDs](#/topic/hld-17)).
6. **Failure**: game server crash = us server ke rooms khatam. Casual game ke liye ye trade-off accept hai (players ko "match ended" dikhao); ranked game ho toh har kuch second ka snapshot aur input log, taaki doosra server replay karke room chala sake. Ye trade-off khud bolo.

## Quick recap

- Pehle poocho: coordinates (UP = y - 1), ulta turn ignore ya over, wall pe snake kahan rukta hai, OVER ke baad kya.
- Reversal pichhle **asli move** ke against check karo; quick double turns ke liye chhoti input queue.
- Body = `Deque<Cell>` (head aage), plus `Set<Cell> occupied` O(1) lookup ke liye. Tick O(1); `List` scan O(n) trap hai.
- `FoodSource` inject: snake pe ya board ke bahar wala position skip, source khaali = no food, game chalta rehta hai.
- Growth `pendingGrowth` se: khaane ke agle tick pe tail rukti hai.
- Tail ki cell mein jaana legal hai jab tail hil rahi ho (grow nahi), aur collision jab grow ho raha ho. Pehle tail hatao, phir head jodo.
- OVER ke baad player actions → `GameOverException`; time ka guzarna (`advanceTo`) error nahi.
- Level 4: `SpeedPolicy` data hai; `advanceTo` catch-up loop interval har iteration pe padhta hai aur `lastTickAt += interval` karta hai; pause pe `lastTickAt` ko pause jitna shift.
- Ek lock (game ka monitor) poori state ke liye; scale pe ek room = ek server, authoritative tick loop, WebSocket diffs.

::: card
@q RIGHT ja rahe snake pe `turn(LEFT)` aaye toh kya karte ho, aur kyun?
@a Ignore karte hain (`false` return), kisi bhi length pe, taaki snake bada hone pe rule na badle. Check pichhle asli move (`lastMoved`) ke against hota hai, sirf maangi gayi heading ke against nahi, warna do quick keys se reversal ho jaata hai.
:::

::: card
@q Snake ki body ke liye `ArrayList` kyun nahi?
@a Har tick pe "ye cell snake pe hai?" `contains` se O(n) scan, aur head ko index 0 pe jodna bhi O(n) shift. `Deque<Cell>` mein head jodna aur tail hatana O(1), aur saath mein `Set<Cell> occupied` se lookup O(1). Tick ka cost length pe depend nahi karta.
:::

::: card
@q `body` (Deque) aur `occupied` (Set) ko sync kaise rakhte ho?
@a Dono sirf `tick()` mein ek jagah badalte hain, ek hi lock ke andar. Order: pehle tail hatao (`occupied.remove(body.removeLast())`), phir head jodo. Ulta order mein `next == tail` wale tick pe Set se head ki cell hi mit jaati hai.
:::

::: card
@q Head us cell mein ja raha hai jahan abhi tail hai. Legal hai?
@a Agar is tick pe snake grow nahi ho raha, toh haan: tail isi tick wo cell khaali kar rahi hai, snake apni tail ke peechhe ghoom sakta hai. Agar grow ho raha hai (`pendingGrowth > 0`), toh tail rukti hai aur ye SELF collision hai.
:::

::: card
@q Food positions engine mein kaise aate hain?
@a Ek injected `FoodSource` se (`Optional<Cell> next()`): demo mein fixed sequence, production mein seeded Random. Agla position snake, obstacle ya board ke bahar ho toh skip karke agla. Source khaali toh no food, game chalta rehta hai. Engine ke andar `new Random()` nahi, warna demo deterministic nahi.
:::

::: card
@q Growth boolean flag ki jagah `pendingGrowth` counter kyun?
@a Khaane pe counter badhta hai, aur har tick jab counter > 0 ho toh tail nahi hilti aur counter ghatta hai. "Golden food = +3 cells" jaisa extension bas counter 3 se badhata hai, koi naya branch nahi.
:::

::: card
@q Game over ke baad `tick()` ya `turn()` aaye toh?
@a `GameOverException` (`IllegalStateException` ka subclass), message mein kaaran. Chupchaap ignore karna caller ka bug chhupata hai. Par `advanceTo(now)` khaali list deta hai, kyunki time ka guzarna player ka action nahi; game loop use bina check ke bulata rehta hai.
:::

::: card
@q Clock-driven game loop mein catch-up loop kaise likhte ho?
@a `while (running) { due = lastTickAt + interval(); if (due > now) break; lastTickAt = due; tick(); }`. Interval har iteration pe dobara padho (beech mein level-up ho sakta hai), aur `lastTickAt = due` rakho, `now` nahi, warna drift aur lamba gap = sirf ek tick.
:::

::: card
@q Pause aur resume ka time maths?
@a Pause pe pehle due ticks chala do, phir `pausedAt = now`. Resume pe `lastTickAt += (now - pausedAt)`. Pause ka stretch hua hi nahi, aur pause se pehle ka partial progress (jaise 450 mein se 150 ms) bhi bacha rehta hai.
:::

::: card
@q Input aur tick alag threads se aate hain. Thread safety kaise?
@a Ek lock: game ke saare public methods `synchronized`. Concurrent collections kaafi nahi, kyunki ek tick kai fields ek saath badalta hai (body, occupied, food, pendingGrowth, state, heading); har collection alag se safe ho tab bhi ye combined update atomic nahi hota.
:::

::: card
@q Do quick turns (UP phir LEFT) ek tick ke andar aayein toh kya hona chahiye?
@a Dono player ke intent hain. Ek chhoti input queue (capacity 2–3): har naya turn queue ke aakhri turn ke against check hota hai (same ya ulta reject), aur har tick ek hi turn nikalta hai. Tick 1 UP, tick 2 LEFT. Overwrite karoge toh reversal, `lastMoved` check sirf karoge toh LEFT kho jaata hai.
:::

::: card
@q Multiplayer snake server pe kaise scale karoge?
@a Server authoritative: clients sirf inputs bhejte hain, har room ka tick loop ek server ke ek thread pe. WebSocket pe per-tick diffs aur join pe snapshot. Rooms game id se shard (consistent hashing), gateway route karta hai. Game end ka event Kafka pe, leaderboard Redis sorted set mein, game id se idempotent.
:::

::: quiz
@q Snake length 3, pichhla move RIGHT. `turn(LEFT)` call hua. Hamare rule se kya hoga?
@options
- Game OVER, kyunki snake apni body mein jaayega
- Heading LEFT ho jaayegi
- Ignore: `turn` `false` return karega aur heading RIGHT rahegi
- `IllegalArgumentException`
@answer 3
@explain Ulta turn kisi bhi length pe ignore hota hai (clarifying mein tay kiya). Game over ya exception rule ho sakte the, par humne "ignore" chuna kyunki player ka galat key press game nahi khatam karna chahiye.
:::

::: quiz
@q Snake length 4, head (2,1), tail (2,0). Is tick pe grow nahi ho raha. Head UP jaata hai, yaani (2,0) mein. Kya hoga?
@options
- Legal move, tail isi tick (2,0) khaali kar rahi hai
- SELF collision
- Move ignore hoga
- Tail aur head dono (2,0) pe rahenge
@answer 1
@explain Grow nahi ho raha toh tail hil rahi hai, aur wo cell is tick khaali ho jaati hai. Snake apni tail ke peechhe ghoom sakta hai. Demo A mein yahi poora chakkar chala.
:::

::: quiz
@q Same position, par pichhle tick pe khaana khaaya tha (`pendingGrowth = 1`). Head (2,0) mein jaata hai. Kya hoga?
@options
- Legal move
- Snake length 5 ho jaata hai aur chalta rehta hai
- Move ignore
- SELF collision, kyunki grow karte hue tail apni jagah rukti hai
@answer 4
@explain Grow ho raha hai toh tail nahi hilti, (2,0) bhara hi rahega. Demo B: `OVER (SELF at (2,0))`.
:::

::: quiz
@q Level 2 (450 ms). Aakhri tick +1500 ms pe chala aur usi mein teesra khaana khaaya. Ab `advanceTo(+2000 ms)`. Kaunse ticks chalenge?
@options
- Koi nahi, kyunki 1500 + 500 = 2000 se pehle kuch due nahi
- Sirf +1950 ms
- +1950 aur +2000
- Sirf +2000
@answer 2
@explain Level 2 ka interval 450 ms hai, toh agla due 1500 + 450 = 1950 <= 2000: ek tick. Uske baad 2400, jo 2000 ke baad hai.
:::

::: quiz
@q Interval 450 ms, aakhri tick +1950 ms. Game +2100 pe pause hua aur +9000 pe resume. Agla tick kab due hai?
@options
- +9000 ms, turant
- +9450 ms
- +9300 ms
- +2400 ms, isliye resume hote hi ek tick
@answer 3
@explain `lastTickAt` ko pause jitna (6900 ms) shift: 1950 → 8850, phir + 450 = 9300. Pause se pehle 150 ms guzre the, baaki 300 resume ke baad.
:::

::: quiz
@q Snake length n hai. Body `Deque<Cell>` + `Set<Cell> occupied` ke saath ek tick ka cost?
@options
- O(1) average: head jodo, tail hatao, Set lookup
- O(n), kyunki collision ke liye body scan karni padti hai
- O(n log n)
- O(W × H), poora board check
@answer 1
@explain Deque ke dono end O(1), aur collision ek Set lookup hai. O(n) tab hota hai jab body `List` ho aur `contains` se scan karo.
:::

::: quiz
@q Snake RIGHT ja raha hai, length 3. Ek tick ke andar player ne UP phir LEFT dabaya. Input buffer (capacity 2) ke saath agle do ticks mein head kidhar jaayega?
@options
- Pehle LEFT, phir UP
- Pehle UP, phir LEFT
- Sirf UP, LEFT reject
- Game over, kyunki LEFT ulta hai
@answer 2
@explain LEFT queue ke aakhri turn (UP) ke against check hota hai, RIGHT ke against nahi, isliye valid hai. Har tick ek turn: pehle UP, phir LEFT.
:::
