# Live feature: Battleship

Battleship ek purana pencil-and-paper game hai: do log apne-apne grid pe jahaz chhupate hain aur baari-baari se ek-ek cell pe "fire" karte hain. Live round mein ye isliye aata hai kyunki chhota sa game hai par har level pe ek clean-code test chhupa hai: coordinate parsing ka off-by-one, off-board aur overlap checks, ek hi cell pe do baar fire karke jahaz "sink" kar dena, turn ka check jo do threads mein race karta hai, aur sabse mazedaar: opponent ke jahaz galti se client ko dikha dena. Round kaise chalta hai wo [mc-03](#/topic/mc-03) mein hai, aur enums, records, custom exceptions aur `main` wala test harness [mc-02](#/topic/mc-02) mein. Yahan koi UI nahi: sirf ek engine jo text grid print karta hai. Classic game problems ka doosra flavour [Tic-Tac-Toe](#/topic/lld-m07) aur [Snake & Ladder](#/topic/lld-m06) mein hai.

## Problem

::: interview
"Battleship ka engine bana do. N×N board hai, default 10×10, coordinates 'A5' jaise. Jahaz place karne hain: naam, length, start cell aur direction. Galat placement reject hona chahiye. Board ko text mein print karke dikhao."
:::

Bas itna. Jaan-boojh ke vague hai: "A5" mein A row hai ya column, numbers 0 se shuru ya 1 se, do jahaz chipak ke baith sakte hain ya nahi, board ka size kitna tak, ye sab tumhe poochna hai. Interviewer chahta hai ki Level 1 (parse + place + render) 15 minute mein chal jaaye, kyunki asli game (fire, sink, do players) uske upar banega.

Ek 60 minute ke round ka rough budget:

| Minute | Kya karna hai |
|---|---|
| 0–5 | Clarifying questions: coordinate format, touching rule, repeated shot ka behaviour |
| 5–18 | Level 1: `Cell.parse`, `Board.place` with checks, `render()` |
| 18–28 | Level 2: `fire()` → MISS / HIT / ALREADY_FIRED, shot grid |
| 28–40 | Level 3: `Ship` ke hits, SUNK, ALL_SUNK, game over |
| 40–55 | Level 4: do players, turns, fleet rules, fog of war, history, lock |
| 55–60 | AI opponent ya online multiplayer pe baat |

45 minute ho toh Level 3 tak poora chalna achha result hai; Level 4 ka `Game` class bol ke design karo (turn check + fleet check + fog view) aur jitna ho sake likho.

## Clarifying questions

Pehle 3–5 minute sawaal. Jahan interviewer bole "tum decide karo", wahan assumption bol ke `main` ke upar comment mein likh do.

| Sawaal | Hum kya assume kar rahe hain |
|---|---|
| "A5" mein letter kya hai, number kya? | Letter = row (A upar), number = column, 1 se shuru. "A5" = row 0, col 4. Lowercase aur aage-peeche ke spaces chalenge. |
| Board ka size? | Default 10. Configurable, par 2 se 26 tak (row letters A–Z hi hain). |
| Do jahaz ek doosre ko chhoo sakte hain? | Overlap kabhi nahi. Touching default mein allowed; ek `PlacementRules` flag se NO_TOUCHING (diagonal bhi) on ho sakta hai. |
| Placement random hogi? | Nahi, placement explicit di jaayegi. Random placement extension hai (seed wala `Random` inject karke). |
| Ek hi cell pe dobara fire? | Exception nahi, ek normal jawab: `ALREADY_FIRED`. Do players wale game mein iska turn bhi nahi jaata. |
| Galat coordinate ("Z9", "5A")? | Exception (`InvalidCoordinateException`), kuch nahi badalta. |
| UI chahiye? | Nahi. Engine + text render; UI baad mein isi engine ko call karega. |
| Kitne players? | Level 1–3 mein ek board pe fire. Do players Level 4 mein (seam: har player ka apna `Board` object). |

::: tip
Pehla sawaal ("A5 mein A row hai ya column?") chhota lagta hai, par yahi off-by-one aur row/col swap ke bugs ki jad hai. Jo bhi tay karo, demo mein "A5 -> row 0, col 4" print karo, taaki interviewer ek nazar mein convention dekh le.
:::

## Level 1: board, coordinates, placement, render

::: interview
"10×10 board. 'A5' jaise coordinates. Ship place karo: naam, length, start aur HORIZONTAL ya VERTICAL. Board se bahar ya doosre ship ke upar placement reject. Board print karke dikhao."
:::

### Design

- `Cell(row, col)` ek `record` hai: value object, `equals`/`hashCode` free, isliye `Map` ki key ban sakta hai. Parsing (`Cell.parse(text, size)`) aur printing (`toString()` = "A5") dono isi mein. Baaki code kabhi string coordinates se nahi khelta.
- `Orientation` enum with behaviour: HORIZONTAL ka step `(0, +1)`, VERTICAL ka `(+1, 0)`. Ship ke cells `start.step(orientation, k)` se bante hain, koi `if (horizontal)` nahi.
- `PlacementRules(shipsMayTouch)` ek chhota config record. Touching rule ek `boolean` field hai, `Board` ke andar hard-coded `if` nahi. Interviewer bole "hamare rules mein ships touch nahi kar sakte", toh naya object pass karo, code nahi badlo.
- `Board` ke paas `Map<Cell, Ship> shipAt` hai. Abhi ye overlap check O(1) karta hai; Level 3 mein yahi map "is cell pe kaunsa ship hai" ka O(1) jawab dega. Ships ki ek `List` bhi hai, placement order mein print karne ke liye.
- `place()` pehle saare checks karta hai (name, length, bounds, overlap, touching), aur **sab pass hone ke baad hi** map mein likhta hai. Aadha ship place karke exception phenkna (ek cell map mein, baaki nahi) common bug hai.

### Parsing ke traps

`"A5"` parse karna 3 line ka kaam lagta hai, par edge cases zyada hain: khaali string, sirf "B", "5A" (ulta), "A0", "A11", "K1" (10×10 pe K row nahi hai), "A-3", aur bahut lambe digits jo `Integer.parseInt` ko overflow kar dein. Isliye digits ko pehle check karte hain (sirf `0-9`, max 2 characters) aur phir range. `Character.isDigit` mat use karo: wo doosri scripts ke digits ko bhi digit maanta hai.

```java run
import java.util.*;

public class Main {

    static final class InvalidCoordinateException extends RuntimeException {
        InvalidCoordinateException(String message) { super(message); }
    }

    static final class PlacementException extends RuntimeException {
        PlacementException(String message) { super(message); }
    }

    enum Orientation {
        HORIZONTAL(0, 1), VERTICAL(1, 0);

        final int dRow, dCol;

        Orientation(int dRow, int dCol) { this.dRow = dRow; this.dCol = dCol; }
    }

    /** One square. Row 0 is letter A, column 0 is number 1, so "A5" = (0, 4). */
    record Cell(int row, int col) {
        static Cell parse(String text, int size) {
            if (text == null || text.isBlank()) throw new InvalidCoordinateException("Coordinate is empty");
            String s = text.trim().toUpperCase(Locale.ENGLISH);
            char letter = s.charAt(0);
            String digits = s.substring(1);
            boolean digitsOk = !digits.isEmpty() && digits.length() <= 2
                    && digits.chars().allMatch(ch -> ch >= '0' && ch <= '9');
            if (letter < 'A' || letter > 'Z' || !digitsOk)
                throw new InvalidCoordinateException("Bad coordinate '" + text + "', expected a letter and a number like A5");
            int row = letter - 'A', col = Integer.parseInt(digits) - 1;
            if (row >= size || col < 0 || col >= size)
                throw new InvalidCoordinateException(s + " is off the " + size + "x" + size + " board");
            return new Cell(row, col);
        }

        Cell step(Orientation o, int k) { return new Cell(row + o.dRow * k, col + o.dCol * k); }

        @Override public String toString() { return "" + (char) ('A' + row) + (col + 1); }
    }

    /** Placement rules are data: whether two ships may sit next to each other (diagonals included). */
    record PlacementRules(boolean shipsMayTouch) {
        static final PlacementRules TOUCHING_ALLOWED = new PlacementRules(true);
        static final PlacementRules NO_TOUCHING = new PlacementRules(false);
    }

    record Ship(String name, List<Cell> cells) {
        int length() { return cells.size(); }
        char symbol() { return Character.toUpperCase(name.charAt(0)); }
    }

    static final class Board {
        private final int size;
        private final PlacementRules rules;
        private final Map<Cell, Ship> shipAt = new HashMap<>();   // O(1): which ship sits on a cell
        private final List<Ship> ships = new ArrayList<>();       // placement order, for printing

        Board(int size, PlacementRules rules) {
            if (size < 2 || size > 26) throw new IllegalArgumentException("Board size must be 2..26, got " + size);
            this.size = size;
            this.rules = Objects.requireNonNull(rules, "rules");
        }

        Cell cell(String text) { return Cell.parse(text, size); }

        boolean inBounds(Cell c) { return c.row() >= 0 && c.row() < size && c.col() >= 0 && c.col() < size; }

        Ship place(String name, int length, String start, Orientation orientation) {
            Objects.requireNonNull(orientation, "orientation");
            if (name == null || name.isBlank()) throw new PlacementException("Ship name is required");
            if (length < 1 || length > size) throw new PlacementException(name + ": length " + length + " does not fit a " + size + "x" + size + " board");
            for (Ship s : ships)
                if (s.name().equalsIgnoreCase(name)) throw new PlacementException(name + " is already placed");
            Cell first = cell(start);

            List<Cell> cells = new ArrayList<>();
            for (int k = 0; k < length; k++) {
                Cell c = first.step(orientation, k);
                if (!inBounds(c)) throw new PlacementException(name + " (" + length + ") from " + first + " " + orientation + " runs off the board at " + c);
                cells.add(c);
            }
            for (Cell c : cells) {
                Ship other = shipAt.get(c);
                if (other != null) throw new PlacementException(name + " overlaps " + other.name() + " at " + c);
            }
            if (!rules.shipsMayTouch()) {
                for (Cell c : cells)
                    for (int dr = -1; dr <= 1; dr++)
                        for (int dc = -1; dc <= 1; dc++) {
                            Ship other = shipAt.get(new Cell(c.row() + dr, c.col() + dc));
                            if (other != null) throw new PlacementException(name + " touches " + other.name() + " next to " + c);
                        }
            }
            Ship ship = new Ship(name, List.copyOf(cells));
            ships.add(ship);
            for (Cell c : cells) shipAt.put(c, ship);
            return ship;
        }

        List<Ship> ships() { return List.copyOf(ships); }

        String render() {
            StringBuilder sb = new StringBuilder("  ");
            for (int c = 1; c <= size; c++) sb.append(String.format("%3d", c));
            sb.append('\n');
            for (int r = 0; r < size; r++) {
                sb.append((char) ('A' + r)).append(' ');
                for (int c = 0; c < size; c++) {
                    Ship s = shipAt.get(new Cell(r, c));
                    sb.append("  ").append(s == null ? '.' : s.symbol());
                }
                sb.append('\n');
            }
            return sb.toString();
        }
    }

    static void expectError(String label, Runnable action) {
        try {
            action.run();
            System.out.println(label + ": no error (unexpected)");
        } catch (RuntimeException e) {
            System.out.println(label + ": " + e.getClass().getSimpleName() + " - " + e.getMessage());
        }
    }

    public static void main(String[] args) {
        System.out.println("== Parsing ==");
        for (String s : List.of("A1", "a5", " J10 ", "C7")) {
            Cell c = Cell.parse(s, 10);
            System.out.println("'" + s + "' -> " + c + " = row " + c.row() + ", col " + c.col());
        }
        for (String s : List.of("K1", "A11", "A0", "5A", "B", "", "A-3"))
            expectError("'" + s + "'", () -> Cell.parse(s, 10));

        System.out.println("== Placing a fleet on 10x10, touching allowed ==");
        Board board = new Board(10, PlacementRules.TOUCHING_ALLOWED);
        board.place("Carrier", 5, "B2", Orientation.HORIZONTAL);
        board.place("Battleship", 4, "D9", Orientation.VERTICAL);
        board.place("Frigate", 3, "F1", Orientation.HORIZONTAL);
        board.place("Submarine", 3, "G1", Orientation.HORIZONTAL);   // touches the Frigate: allowed here
        board.place("Destroyer", 2, "J5", Orientation.HORIZONTAL);
        for (Ship s : board.ships()) System.out.println(s.name() + " " + s.cells());
        System.out.print(board.render());

        System.out.println("== Rejected placements ==");
        expectError("off the board", () -> board.place("Tug", 3, "H9", Orientation.HORIZONTAL));
        expectError("off the bottom", () -> board.place("Tug", 3, "I3", Orientation.VERTICAL));
        expectError("overlap", () -> board.place("Tug", 3, "A4", Orientation.VERTICAL));
        expectError("same name", () -> board.place("carrier", 2, "A10", Orientation.VERTICAL));
        expectError("length 0", () -> board.place("Raft", 0, "A10", Orientation.VERTICAL));
        expectError("bad start", () -> board.place("Tug", 2, "Z1", Orientation.VERTICAL));

        System.out.println("== Same pair of ships, NO_TOUCHING rule ==");
        Board strict = new Board(10, PlacementRules.NO_TOUCHING);
        strict.place("Frigate", 3, "F1", Orientation.HORIZONTAL);
        expectError("side by side", () -> strict.place("Submarine", 3, "G1", Orientation.HORIZONTAL));
        expectError("diagonal", () -> strict.place("Submarine", 3, "G4", Orientation.HORIZONTAL));
        strict.place("Submarine", 3, "H1", Orientation.HORIZONTAL);
        System.out.println("one empty row between them: ok, ships = " + strict.ships().size());
    }
}
```

```output
== Parsing ==
'A1' -> A1 = row 0, col 0
'a5' -> A5 = row 0, col 4
' J10 ' -> J10 = row 9, col 9
'C7' -> C7 = row 2, col 6
'K1': InvalidCoordinateException - K1 is off the 10x10 board
'A11': InvalidCoordinateException - A11 is off the 10x10 board
'A0': InvalidCoordinateException - A0 is off the 10x10 board
'5A': InvalidCoordinateException - Bad coordinate '5A', expected a letter and a number like A5
'B': InvalidCoordinateException - Bad coordinate 'B', expected a letter and a number like A5
'': InvalidCoordinateException - Coordinate is empty
'A-3': InvalidCoordinateException - Bad coordinate 'A-3', expected a letter and a number like A5
== Placing a fleet on 10x10, touching allowed ==
Carrier [B2, B3, B4, B5, B6]
Battleship [D9, E9, F9, G9]
Frigate [F1, F2, F3]
Submarine [G1, G2, G3]
Destroyer [J5, J6]
    1  2  3  4  5  6  7  8  9 10
A   .  .  .  .  .  .  .  .  .  .
B   .  C  C  C  C  C  .  .  .  .
C   .  .  .  .  .  .  .  .  .  .
D   .  .  .  .  .  .  .  .  B  .
E   .  .  .  .  .  .  .  .  B  .
F   F  F  F  .  .  .  .  .  B  .
G   S  S  S  .  .  .  .  .  B  .
H   .  .  .  .  .  .  .  .  .  .
I   .  .  .  .  .  .  .  .  .  .
J   .  .  .  .  D  D  .  .  .  .
== Rejected placements ==
off the board: PlacementException - Tug (3) from H9 HORIZONTAL runs off the board at H11
off the bottom: PlacementException - Tug (3) from I3 VERTICAL runs off the board at K3
overlap: PlacementException - Tug overlaps Carrier at B4
same name: PlacementException - carrier is already placed
length 0: PlacementException - Raft: length 0 does not fit a 10x10 board
bad start: InvalidCoordinateException - Z1 is off the 10x10 board
== Same pair of ships, NO_TOUCHING rule ==
side by side: PlacementException - Submarine touches Frigate next to G1
diagonal: PlacementException - Submarine touches Frigate next to G4
one empty row between them: ok, ships = 2
```

### Walkthrough

- `" J10 "` trim aur uppercase hokar J10 = row 9, col 9 bana. "A0" aur "A11" format mein sahi hain par range mein nahi, isliye message "off the 10x10 board" hai; "5A" aur "A-3" format hi galat hain.
- Frigate (F1–F3) aur Submarine (G1–G3) ek doosre ke bilkul neeche hain. `TOUCHING_ALLOWED` board pe ye theek hai.
- "off the board" message batata hai kaunsa cell bahar gaya (H11), sirf "invalid" nahi. Tug A4 VERTICAL ka B4 Carrier pe padta hai, isliye overlap.
- Naam case-insensitive unique hai: "carrier" reject hua kyunki "Carrier" pehle se hai.
- `NO_TOUCHING` board pe wahi Submarine G1 pe reject hua, aur G4 pe bhi: G4 ka diagonal F3 Frigate hai. Beech mein ek khaali row (H1) chhodi toh chal gaya.

::: warn
Row aur column ka swap is problem ka sabse common bug hai: `parse` mein `row = digit`, `render` mein `row = letter`. Ek hi jagah (`Cell`) parse aur print dono karo, aur demo mein ek asymmetric ship (horizontal Carrier) print karke aankh se check karo ki wo sach mein row B mein left se right hai.
:::

## Level 2: fire, MISS / HIT, repeated shots, shot grid

::: interview
"Ab fire karne do. `fire("C3")` batayega MISS ya HIT. Same cell pe dobara fire kiya toh? Galat coordinate pe? Aur ek shot grid bhi dikhao jisme sirf hits aur misses hon."
:::

### Kya badla aur kyun

Badlav **sirf `Board` ke andar** hai:

- Naya field `Set<Cell> fired`: yahi shot grid hai. `fired.add(target)` `false` lautaye toh cell pe pehle fire ho chuka hai. Ek hi operation check bhi hai aur update bhi.
- `fire(String)` → `ShotResult` enum: MISS, HIT, ALREADY_FIRED. Coordinate parse karne ke liye wahi `cell()` → `Cell.parse` jo Level 1 mein placement ke liye tha, isliye invalid coordinate ka error message bhi wahi hai.
- `render()` ab `render(boolean showShips)` hai. `true` = owner ka board (ship letters, `X` hit, `o` miss). `false` = shot grid, jisme ships chhupe hain. Level 4 mein yahi `false` wala view opponent ka "fog of war" ban jaayega, bina naye code ke.

`Cell`, `Orientation`, `PlacementRules`, `Ship` aur `place()` ek line bhi nahi badle.

### ALREADY_FIRED: exception ya result?

Humne **result** chuna. Reason: dobara fire karna player ka ek normal action hai (galat click, bhool gaya), program ka bug nahi. Exception un cheezon ke liye rakho jo caller ki galti hain: board se bahar ka coordinate, null. Rule yaad rakho: *expected outcome = return value, contract violation = exception*. Bonus: Level 4 mein ALREADY_FIRED pe turn nahi jaata aur history mein kuch nahi likha jaata, aur wo ek `if` hai, `try/catch` nahi.

```java run
import java.util.*;

public class Main {

    static final class InvalidCoordinateException extends RuntimeException {
        InvalidCoordinateException(String message) { super(message); }
    }

    static final class PlacementException extends RuntimeException {
        PlacementException(String message) { super(message); }
    }

    /** Level 2: what a shot did. A repeated shot is a normal answer, not an exception. */
    enum ShotResult { MISS, HIT, ALREADY_FIRED }

    enum Orientation {
        HORIZONTAL(0, 1), VERTICAL(1, 0);

        final int dRow, dCol;

        Orientation(int dRow, int dCol) { this.dRow = dRow; this.dCol = dCol; }
    }

    /** One square. Row 0 is letter A, column 0 is number 1, so "A5" = (0, 4). */
    record Cell(int row, int col) {
        static Cell parse(String text, int size) {
            if (text == null || text.isBlank()) throw new InvalidCoordinateException("Coordinate is empty");
            String s = text.trim().toUpperCase(Locale.ENGLISH);
            char letter = s.charAt(0);
            String digits = s.substring(1);
            boolean digitsOk = !digits.isEmpty() && digits.length() <= 2
                    && digits.chars().allMatch(ch -> ch >= '0' && ch <= '9');
            if (letter < 'A' || letter > 'Z' || !digitsOk)
                throw new InvalidCoordinateException("Bad coordinate '" + text + "', expected a letter and a number like A5");
            int row = letter - 'A', col = Integer.parseInt(digits) - 1;
            if (row >= size || col < 0 || col >= size)
                throw new InvalidCoordinateException(s + " is off the " + size + "x" + size + " board");
            return new Cell(row, col);
        }

        Cell step(Orientation o, int k) { return new Cell(row + o.dRow * k, col + o.dCol * k); }

        @Override public String toString() { return "" + (char) ('A' + row) + (col + 1); }
    }

    /** Placement rules are data: whether two ships may sit next to each other (diagonals included). */
    record PlacementRules(boolean shipsMayTouch) {
        static final PlacementRules TOUCHING_ALLOWED = new PlacementRules(true);
        static final PlacementRules NO_TOUCHING = new PlacementRules(false);
    }

    record Ship(String name, List<Cell> cells) {
        int length() { return cells.size(); }
        char symbol() { return Character.toUpperCase(name.charAt(0)); }
    }

    static final class Board {
        private final int size;
        private final PlacementRules rules;
        private final Map<Cell, Ship> shipAt = new HashMap<>();   // O(1): which ship sits on a cell
        private final List<Ship> ships = new ArrayList<>();       // placement order, for printing
        private final Set<Cell> fired = new HashSet<>();          // Level 2: the shot grid

        Board(int size, PlacementRules rules) {
            if (size < 2 || size > 26) throw new IllegalArgumentException("Board size must be 2..26, got " + size);
            this.size = size;
            this.rules = Objects.requireNonNull(rules, "rules");
        }

        Cell cell(String text) { return Cell.parse(text, size); }

        boolean inBounds(Cell c) { return c.row() >= 0 && c.row() < size && c.col() >= 0 && c.col() < size; }

        Ship place(String name, int length, String start, Orientation orientation) {
            Objects.requireNonNull(orientation, "orientation");
            if (name == null || name.isBlank()) throw new PlacementException("Ship name is required");
            if (length < 1 || length > size) throw new PlacementException(name + ": length " + length + " does not fit a " + size + "x" + size + " board");
            for (Ship s : ships)
                if (s.name().equalsIgnoreCase(name)) throw new PlacementException(name + " is already placed");
            Cell first = cell(start);

            List<Cell> cells = new ArrayList<>();
            for (int k = 0; k < length; k++) {
                Cell c = first.step(orientation, k);
                if (!inBounds(c)) throw new PlacementException(name + " (" + length + ") from " + first + " " + orientation + " runs off the board at " + c);
                cells.add(c);
            }
            for (Cell c : cells) {
                Ship other = shipAt.get(c);
                if (other != null) throw new PlacementException(name + " overlaps " + other.name() + " at " + c);
            }
            if (!rules.shipsMayTouch()) {
                for (Cell c : cells)
                    for (int dr = -1; dr <= 1; dr++)
                        for (int dc = -1; dc <= 1; dc++) {
                            Ship other = shipAt.get(new Cell(c.row() + dr, c.col() + dc));
                            if (other != null) throw new PlacementException(name + " touches " + other.name() + " next to " + c);
                        }
            }
            Ship ship = new Ship(name, List.copyOf(cells));
            ships.add(ship);
            for (Cell c : cells) shipAt.put(c, ship);
            return ship;
        }

        List<Ship> ships() { return List.copyOf(ships); }

        /** Level 2: invalid coordinates throw (caller bug); a repeated shot is an answer (player action). */
        ShotResult fire(String coordinate) {
            Cell target = cell(coordinate);
            if (!fired.add(target)) return ShotResult.ALREADY_FIRED;
            return shipAt.containsKey(target) ? ShotResult.HIT : ShotResult.MISS;
        }

        int shotsFired() { return fired.size(); }

        /**
         * showShips = true: the owner's view (ship letters, X = hit, o = miss).
         * showShips = false: the shot grid only, what the shooter knows.
         */
        String render(boolean showShips) {
            StringBuilder sb = new StringBuilder("  ");
            for (int c = 1; c <= size; c++) sb.append(String.format("%3d", c));
            sb.append('\n');
            for (int r = 0; r < size; r++) {
                sb.append((char) ('A' + r)).append(' ');
                for (int c = 0; c < size; c++) {
                    Cell cell = new Cell(r, c);
                    Ship s = shipAt.get(cell);
                    char ch;
                    if (fired.contains(cell)) ch = s == null ? 'o' : 'X';
                    else ch = (showShips && s != null) ? s.symbol() : '.';
                    sb.append("  ").append(ch);
                }
                sb.append('\n');
            }
            return sb.toString();
        }
    }

    static void expectError(String label, Runnable action) {
        try {
            action.run();
            System.out.println(label + ": no error (unexpected)");
        } catch (RuntimeException e) {
            System.out.println(label + ": " + e.getClass().getSimpleName() + " - " + e.getMessage());
        }
    }

    public static void main(String[] args) {
        Board board = new Board(6, PlacementRules.TOUCHING_ALLOWED);
        board.place("Frigate", 3, "B2", Orientation.HORIZONTAL);
        board.place("Destroyer", 2, "D5", Orientation.VERTICAL);
        board.place("Submarine", 3, "F1", Orientation.HORIZONTAL);

        System.out.println("== Shots on a 6x6 board ==");
        for (String shot : List.of("A1", "B3", "B3", "b4", "D5", "C3", "F6", "a1"))
            System.out.println(String.format("%-3s", shot) + " -> " + board.fire(shot));

        System.out.println("== Invalid shots ==");
        expectError("G1", () -> board.fire("G1"));
        expectError("A7", () -> board.fire("A7"));
        expectError("blank", () -> board.fire(" "));
        expectError("null", () -> board.fire(null));
        System.out.println("distinct shots recorded: " + board.shotsFired());

        System.out.println("== Owner's board ==");
        System.out.print(board.render(true));
        System.out.println("== Shot grid (shooter's view) ==");
        System.out.print(board.render(false));
    }
}
```

```output
== Shots on a 6x6 board ==
A1  -> MISS
B3  -> HIT
B3  -> ALREADY_FIRED
b4  -> HIT
D5  -> HIT
C3  -> MISS
F6  -> MISS
a1  -> ALREADY_FIRED
== Invalid shots ==
G1: InvalidCoordinateException - G1 is off the 6x6 board
A7: InvalidCoordinateException - A7 is off the 6x6 board
blank: InvalidCoordinateException - Coordinate is empty
null: InvalidCoordinateException - Coordinate is empty
distinct shots recorded: 6
== Owner's board ==
    1  2  3  4  5  6
A   o  .  .  .  .  .
B   .  F  X  X  .  .
C   .  .  o  .  .  .
D   .  .  .  .  X  .
E   .  .  .  .  D  .
F   S  S  S  .  .  o
== Shot grid (shooter's view) ==
    1  2  3  4  5  6
A   o  .  .  .  .  .
B   .  .  X  X  .  .
C   .  .  o  .  .  .
D   .  .  .  .  X  .
E   .  .  .  .  .  .
F   .  .  .  .  .  o
```

### Walkthrough

- B3 doosri baar → ALREADY_FIRED. "a1" (lowercase) bhi A1 hi hai, isliye wo bhi ALREADY_FIRED.
- Chaar invalid shots ke baad bhi "distinct shots recorded: 6" hai: A1, B3, B4, D5, C3, F6. Exception wale shots ne state nahi chhua, aur repeat shots dobara gine nahi gaye.
- Owner ke board pe B2 abhi bhi `F` hai (Frigate ka bacha hua hissa), shot grid mein wahi cell `.` hai: shooter ko pata hi nahi ki wahan jahaz hai.
- Abhi B2–B4 Frigate ke do cells hit hain, par engine nahi bata sakta ki ship kitna bacha. Ye Level 3 ka kaam hai.

::: tip
Parse pehle, state baad mein. `fire()` ki pehli line `cell(coordinate)` hai; wo throw kare toh `fired` set ko chhua hi nahi gaya. "Validate karo, phir mutate karo" ka order har level pe yahi rahega, aur Level 4 mein turn bhi tabhi badlega jab shot valid ho.
:::

## Level 3: sink detection, ALL_SUNK, game over

::: interview
"Jab kisi ship ke saare cells hit ho jaayein toh 'You sank my Destroyer' jaisa jawab chahiye. Aur jab saare ships doob jaayein toh game over. Ek poora sequence chala ke dikhao jo har ship ko dubo de."
:::

### Kya badla aur kyun

1. **`Ship` record se class bana**, kyunki ab uska state badalta hai (hits). Accessors wahi rakhe (`name()`, `cells()`, `length()`, `symbol()`), isliye `place()` aur `render()` ka ek bhi call site nahi badla. Andar `Set<Cell> cells` (LinkedHashSet: O(1) `contains`, order bhi bana rahe) aur `Set<Cell> hits`. `isSunk()` = `hits.size() == cells.size()`.
2. **Hit lookup O(1)**: Level 1 ka `shipAt` map, jo overlap check ke liye bana tha, ab batata hai ki target cell pe kaunsa ship hai. Saare ships pe loop chala ke "kaun is cell ko contain karta hai" dekhna O(ships × length) hai, aur map isi liye shuru se rakha tha.
3. **Result ab data carry karta hai**: SUNK ke saath ship ka naam chahiye. Isliye `fire()` ab `ShotOutcome(cell, result, shipName)` record lautata hai; `ShotResult` enum andar bacha aur usme SUNK aur ALL_SUNK jude. `isHit()` enum pe method hai (HIT, SUNK, ALL_SUNK), Level 4 ka "extra turn on hit" isi se chalega.
4. **Game over** ek counter se: `afloat` placement pe badhta hai, har sink pe ghatata hai. 0 hua toh is shot ka result ALL_SUNK, aur uske baad `fire()` `GameOverException` deta hai. Saare ships ko har shot pe scan karna bhi chalta (5 ships), par counter O(1) hai aur bolne mein saaf.

`Cell`, `Orientation`, `PlacementRules`, `place()` aur `render()` Level 2 jaise hi hain.

```java run
import java.util.*;

public class Main {

    static final class InvalidCoordinateException extends RuntimeException {
        InvalidCoordinateException(String message) { super(message); }
    }

    static final class PlacementException extends RuntimeException {
        PlacementException(String message) { super(message); }
    }

    static final class GameOverException extends RuntimeException {
        GameOverException(String message) { super(message); }
    }

    /** Level 3 adds SUNK and ALL_SUNK. A repeated shot is still a normal answer, not an exception. */
    enum ShotResult {
        MISS, HIT, SUNK, ALL_SUNK, ALREADY_FIRED;

        boolean isHit() { return this == HIT || this == SUNK || this == ALL_SUNK; }
    }

    /** Level 3: a result can now carry the name of the ship that went down. */
    record ShotOutcome(Cell cell, ShotResult result, String shipName) {
        @Override public String toString() {
            return cell + " " + result + (shipName == null ? "" : " " + shipName);
        }
    }

    enum Orientation {
        HORIZONTAL(0, 1), VERTICAL(1, 0);

        final int dRow, dCol;

        Orientation(int dRow, int dCol) { this.dRow = dRow; this.dCol = dCol; }
    }

    /** One square. Row 0 is letter A, column 0 is number 1, so "A5" = (0, 4). */
    record Cell(int row, int col) {
        static Cell parse(String text, int size) {
            if (text == null || text.isBlank()) throw new InvalidCoordinateException("Coordinate is empty");
            String s = text.trim().toUpperCase(Locale.ENGLISH);
            char letter = s.charAt(0);
            String digits = s.substring(1);
            boolean digitsOk = !digits.isEmpty() && digits.length() <= 2
                    && digits.chars().allMatch(ch -> ch >= '0' && ch <= '9');
            if (letter < 'A' || letter > 'Z' || !digitsOk)
                throw new InvalidCoordinateException("Bad coordinate '" + text + "', expected a letter and a number like A5");
            int row = letter - 'A', col = Integer.parseInt(digits) - 1;
            if (row >= size || col < 0 || col >= size)
                throw new InvalidCoordinateException(s + " is off the " + size + "x" + size + " board");
            return new Cell(row, col);
        }

        Cell step(Orientation o, int k) { return new Cell(row + o.dRow * k, col + o.dCol * k); }

        @Override public String toString() { return "" + (char) ('A' + row) + (col + 1); }
    }

    /** Placement rules are data: whether two ships may sit next to each other (diagonals included). */
    record PlacementRules(boolean shipsMayTouch) {
        static final PlacementRules TOUCHING_ALLOWED = new PlacementRules(true);
        static final PlacementRules NO_TOUCHING = new PlacementRules(false);
    }

    /** Level 3: the ship now has state (its hits), so it is a class. Same accessors as the old record. */
    static final class Ship {
        private final String name;
        private final Set<Cell> cells;                    // LinkedHashSet: O(1) contains, keeps bow-to-stern order
        private final Set<Cell> hits = new HashSet<>();   // a Set, so a cell can never count twice

        Ship(String name, List<Cell> cells) {
            this.name = name;
            this.cells = new LinkedHashSet<>(cells);
        }

        String name() { return name; }
        List<Cell> cells() { return List.copyOf(cells); }
        int length() { return cells.size(); }
        char symbol() { return Character.toUpperCase(name.charAt(0)); }

        void registerHit(Cell c) {
            if (!cells.contains(c)) throw new IllegalArgumentException(c + " is not part of " + name);
            hits.add(c);
        }

        boolean isSunk() { return hits.size() == cells.size(); }
    }

    static final class Board {
        private final int size;
        private final PlacementRules rules;
        private final Map<Cell, Ship> shipAt = new HashMap<>();   // O(1): which ship sits on a cell
        private final List<Ship> ships = new ArrayList<>();       // placement order, for printing
        private final Set<Cell> fired = new HashSet<>();          // Level 2: the shot grid
        private int afloat;                                       // Level 3: ships not yet sunk

        Board(int size, PlacementRules rules) {
            if (size < 2 || size > 26) throw new IllegalArgumentException("Board size must be 2..26, got " + size);
            this.size = size;
            this.rules = Objects.requireNonNull(rules, "rules");
        }

        Cell cell(String text) { return Cell.parse(text, size); }

        boolean inBounds(Cell c) { return c.row() >= 0 && c.row() < size && c.col() >= 0 && c.col() < size; }

        Ship place(String name, int length, String start, Orientation orientation) {
            Objects.requireNonNull(orientation, "orientation");
            if (name == null || name.isBlank()) throw new PlacementException("Ship name is required");
            if (length < 1 || length > size) throw new PlacementException(name + ": length " + length + " does not fit a " + size + "x" + size + " board");
            for (Ship s : ships)
                if (s.name().equalsIgnoreCase(name)) throw new PlacementException(name + " is already placed");
            Cell first = cell(start);

            List<Cell> cells = new ArrayList<>();
            for (int k = 0; k < length; k++) {
                Cell c = first.step(orientation, k);
                if (!inBounds(c)) throw new PlacementException(name + " (" + length + ") from " + first + " " + orientation + " runs off the board at " + c);
                cells.add(c);
            }
            for (Cell c : cells) {
                Ship other = shipAt.get(c);
                if (other != null) throw new PlacementException(name + " overlaps " + other.name() + " at " + c);
            }
            if (!rules.shipsMayTouch()) {
                for (Cell c : cells)
                    for (int dr = -1; dr <= 1; dr++)
                        for (int dc = -1; dc <= 1; dc++) {
                            Ship other = shipAt.get(new Cell(c.row() + dr, c.col() + dc));
                            if (other != null) throw new PlacementException(name + " touches " + other.name() + " next to " + c);
                        }
            }
            Ship ship = new Ship(name, List.copyOf(cells));
            ships.add(ship);
            for (Cell c : cells) shipAt.put(c, ship);
            afloat++;
            return ship;
        }

        List<Ship> ships() { return List.copyOf(ships); }

        /** Invalid coordinates throw (caller bug); a repeated shot is an answer (player action). */
        ShotOutcome fire(String coordinate) {
            if (isDefeated()) throw new GameOverException("All ships are sunk, the game is over");
            Cell target = cell(coordinate);
            if (!fired.add(target)) return new ShotOutcome(target, ShotResult.ALREADY_FIRED, null);
            Ship ship = shipAt.get(target);                       // O(1) lookup, no scan over ships
            if (ship == null) return new ShotOutcome(target, ShotResult.MISS, null);
            ship.registerHit(target);
            if (!ship.isSunk()) return new ShotOutcome(target, ShotResult.HIT, null);
            afloat--;
            return new ShotOutcome(target, afloat == 0 ? ShotResult.ALL_SUNK : ShotResult.SUNK, ship.name());
        }

        boolean isDefeated() { return !ships.isEmpty() && afloat == 0; }

        int shipsAfloat() { return afloat; }

        int shotsFired() { return fired.size(); }

        /**
         * showShips = true: the owner's view (ship letters, X = hit, o = miss).
         * showShips = false: the shot grid only, what the shooter knows.
         */
        String render(boolean showShips) {
            StringBuilder sb = new StringBuilder("  ");
            for (int c = 1; c <= size; c++) sb.append(String.format("%3d", c));
            sb.append('\n');
            for (int r = 0; r < size; r++) {
                sb.append((char) ('A' + r)).append(' ');
                for (int c = 0; c < size; c++) {
                    Cell cell = new Cell(r, c);
                    Ship s = shipAt.get(cell);
                    char ch;
                    if (fired.contains(cell)) ch = s == null ? 'o' : 'X';
                    else ch = (showShips && s != null) ? s.symbol() : '.';
                    sb.append("  ").append(ch);
                }
                sb.append('\n');
            }
            return sb.toString();
        }
    }

    static void expectError(String label, Runnable action) {
        try {
            action.run();
            System.out.println(label + ": no error (unexpected)");
        } catch (RuntimeException e) {
            System.out.println(label + ": " + e.getClass().getSimpleName() + " - " + e.getMessage());
        }
    }

    public static void main(String[] args) {
        Board board = new Board(6, PlacementRules.TOUCHING_ALLOWED);
        board.place("Frigate", 3, "B2", Orientation.HORIZONTAL);
        board.place("Destroyer", 2, "D5", Orientation.VERTICAL);
        board.place("Submarine", 3, "F1", Orientation.HORIZONTAL);

        System.out.println("== Sinking every ship on the 6x6 board ==");
        List<String> shots = List.of("A1", "B3", "B3", "B4", "D5", "C3", "B2", "B2",
                "E5", "F6", "F2", "F1", "F3");
        for (String shot : shots) {
            ShotOutcome o = board.fire(shot);
            System.out.println(String.format("%-22s", o) + " afloat " + board.shipsAfloat());
        }
        System.out.println("defeated: " + board.isDefeated() + ", shots taken: " + board.shotsFired());

        System.out.println("== After the last ship ==");
        expectError("fire again", () -> board.fire("A2"));
        expectError("repeat on a sunk ship", () -> board.fire("B2"));

        System.out.println("== Final board ==");
        System.out.print(board.render(true));

        System.out.println("== Edge: a board with no ships is not 'already lost' ==");
        Board empty = new Board(3, PlacementRules.TOUCHING_ALLOWED);
        System.out.println("defeated: " + empty.isDefeated() + ", A1 -> " + empty.fire("A1"));
    }
}
```

```output
== Sinking every ship on the 6x6 board ==
A1 MISS                afloat 3
B3 HIT                 afloat 3
B3 ALREADY_FIRED       afloat 3
B4 HIT                 afloat 3
D5 HIT                 afloat 3
C3 MISS                afloat 3
B2 SUNK Frigate        afloat 2
B2 ALREADY_FIRED       afloat 2
E5 SUNK Destroyer      afloat 1
F6 MISS                afloat 1
F2 HIT                 afloat 1
F1 HIT                 afloat 1
F3 ALL_SUNK Submarine  afloat 0
defeated: true, shots taken: 11
== After the last ship ==
fire again: GameOverException - All ships are sunk, the game is over
repeat on a sunk ship: GameOverException - All ships are sunk, the game is over
== Final board ==
    1  2  3  4  5  6
A   o  .  .  .  .  .
B   .  X  X  X  .  .
C   .  .  o  .  .  .
D   .  .  .  .  X  .
E   .  .  .  .  X  .
F   X  X  X  .  .  o
== Edge: a board with no ships is not 'already lost' ==
defeated: false, A1 -> A1 MISS
```

### Walkthrough

- B3 aur B4 hit hone ke baad B2 pe Frigate ka teesra cell laga: `SUNK Frigate`, afloat 3 → 2.
- B2 dobara → ALREADY_FIRED, aur afloat 2 hi raha. `fired` set ne ise ship tak pahunchne hi nahi diya, aur ship ke `hits` bhi `Set` hain, toh ek cell kabhi do baar nahi gin sakta.
- F3 Submarine ka aakhri cell aur fleet ka bhi aakhri: result ALL_SUNK (SUNK nahi), naam ke saath. 13 shots mein se 11 distinct the.
- Game over ke baad koi bhi fire `GameOverException`, chahe cell naya ho (A2) ya purana (B2). Game-over check coordinate parse se bhi pehle hai.
- Bina ships wala board "already lost" nahi hai: `isDefeated()` mein `!ships.isEmpty()` check hai. Warna `afloat == 0` khaali board ko shuru se hi haara hua maan leta.

::: warn
Hits ko `int hitCount` mein ginna aur `hitCount == length` pe SUNK bolna classic bug hai: same cell pe do baar fire karo, counter 2 ho gaya, aur 2-length Destroyer ek hi cell se doob gaya. Repeat shot ko board level pe rokna (ALREADY_FIRED) aur ship ke andar `Set<Cell>` rakhna, dono guards lagao.
:::

## Level 4: two players, turns, fleet rules, fog of war, history

::: interview
"Ab do players. Dono ka apna board, aur har player ko opponent ka sirf wo dikhe jo usne fire karke jaana hai. Turn se khelna hai; galat player ki baari pe fire reject. Ek rule ho 'hit pe extra turn', default off. Standard fleet 5, 4, 3, 3, 2 hai, uske bina game start nahi hona chahiye. Winner batao, game khatam hone ke baad koi move nahi, aur moves ki history chahiye. Aur ye multi-threaded server mein chalega."
:::

### Kya badla aur kyun

**`Board` ka ek bhi line nahi badla.** Level 1–3 ka poora engine ek player ka board hai; Level 4 uske upar ek naya `Game` aggregate hai:

1. **`Game`** ke paas do players (`List.of(first, second)`, index 0 pehle khelta hai), har player ka apna `Board`, `Phase` (SETUP, IN_PROGRESS, FINISHED), `turn` index, `winner` aur `List<Move> history`.
2. **Rules data hain**: `GameRules(boardSize, placement, fleet, extraTurnOnHit)`. `FleetSpec` lengths ko sorted rakhta hai, isliye "5,4,3,3,2" aur "2,3,3,4,5" ek hi fleet hai. `start()` dono players ke ships ke lengths compare karta hai; galat ho toh exact message: kya hai aur kya chahiye.
3. **`fire(player, coordinate)` ka order** fix hai, aur yahi is level ka dil hai:
   unknown player → phase check (SETUP/FINISHED) → turn check → opponent ke board pe `fire` (invalid coordinate yahin throw karta hai) → ALREADY_FIRED ho toh wahi lauta do (turn nahi gaya, history mein kuch nahi) → history mein `Move` → ALL_SUNK ho toh FINISHED + winner, warna turn switch (jab tak `extraTurnOnHit && isHit()` na ho).
4. **Fog of war** Level 2 ke `render(false)` se: `trackingView(player)` = opponent ka board, ships chhupe hue. Player ko opponent ka `Board` object kabhi nahi milta, sirf string view.
5. **History mein time**: `Move(number, player, outcome, at)`, aur `at` injected `Clock` se aata hai (demo mein `MutableClock` jo har shot pe 20 second aage badhta hai). Game logic time pe depend nahi karta, par jab "turn timeout" jaisa requirement aayega, clock pehle se injected hai.
6. **Ek lock per game**: `Game` ke saare public methods `synchronized` hain. `Board` khud thread-safe nahi hai, aur zaroorat bhi nahi: wo `Game` ke bahar kabhi jaata hi nahi (thread confinement by ownership). Turn check aur turn switch ek hi critical section mein hain, isliye do requests ek hi turn ke liye race karein toh ek hi jeetega.

| Phase | `place` | `start` | `fire` |
|---|---|---|---|
| SETUP | allowed | fleet check, phir IN_PROGRESS | `GameStateException`: has not started |
| IN_PROGRESS | `GameStateException` | `GameStateException`: already started | turn check, phir shot |
| FINISHED | `GameStateException` | `GameStateException` | `GameStateException`: is over, X won |

Exceptions bhi alag-alag hain, kyunki caller unpe alag kaam karega: `NotYourTurnException` (UI: "wait karo"), `GameStateException` (galat phase), `InvalidCoordinateException` (input galat), `NoSuchElementException` (unknown player).

```java run
import java.time.*;
import java.time.format.DateTimeFormatter;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;

public class Main {

    static final class InvalidCoordinateException extends RuntimeException {
        InvalidCoordinateException(String message) { super(message); }
    }

    static final class PlacementException extends RuntimeException {
        PlacementException(String message) { super(message); }
    }

    static final class GameOverException extends RuntimeException {
        GameOverException(String message) { super(message); }
    }

    static final class GameStateException extends RuntimeException {
        GameStateException(String message) { super(message); }
    }

    static final class NotYourTurnException extends RuntimeException {
        NotYourTurnException(String message) { super(message); }
    }

    /** Level 3 adds SUNK and ALL_SUNK. A repeated shot is still a normal answer, not an exception. */
    enum ShotResult {
        MISS, HIT, SUNK, ALL_SUNK, ALREADY_FIRED;

        boolean isHit() { return this == HIT || this == SUNK || this == ALL_SUNK; }
    }

    /** Level 3: a result can now carry the name of the ship that went down. */
    record ShotOutcome(Cell cell, ShotResult result, String shipName) {
        @Override public String toString() {
            return cell + " " + result + (shipName == null ? "" : " " + shipName);
        }
    }

    enum Orientation {
        HORIZONTAL(0, 1), VERTICAL(1, 0);

        final int dRow, dCol;

        Orientation(int dRow, int dCol) { this.dRow = dRow; this.dCol = dCol; }
    }

    /** One square. Row 0 is letter A, column 0 is number 1, so "A5" = (0, 4). */
    record Cell(int row, int col) {
        static Cell parse(String text, int size) {
            if (text == null || text.isBlank()) throw new InvalidCoordinateException("Coordinate is empty");
            String s = text.trim().toUpperCase(Locale.ENGLISH);
            char letter = s.charAt(0);
            String digits = s.substring(1);
            boolean digitsOk = !digits.isEmpty() && digits.length() <= 2
                    && digits.chars().allMatch(ch -> ch >= '0' && ch <= '9');
            if (letter < 'A' || letter > 'Z' || !digitsOk)
                throw new InvalidCoordinateException("Bad coordinate '" + text + "', expected a letter and a number like A5");
            int row = letter - 'A', col = Integer.parseInt(digits) - 1;
            if (row >= size || col < 0 || col >= size)
                throw new InvalidCoordinateException(s + " is off the " + size + "x" + size + " board");
            return new Cell(row, col);
        }

        Cell step(Orientation o, int k) { return new Cell(row + o.dRow * k, col + o.dCol * k); }

        @Override public String toString() { return "" + (char) ('A' + row) + (col + 1); }
    }

    /** Placement rules are data: whether two ships may sit next to each other (diagonals included). */
    record PlacementRules(boolean shipsMayTouch) {
        static final PlacementRules TOUCHING_ALLOWED = new PlacementRules(true);
        static final PlacementRules NO_TOUCHING = new PlacementRules(false);
    }

    /** Level 3: the ship now has state (its hits), so it is a class. Same accessors as the old record. */
    static final class Ship {
        private final String name;
        private final Set<Cell> cells;                    // LinkedHashSet: O(1) contains, keeps bow-to-stern order
        private final Set<Cell> hits = new HashSet<>();   // a Set, so a cell can never count twice

        Ship(String name, List<Cell> cells) {
            this.name = name;
            this.cells = new LinkedHashSet<>(cells);
        }

        String name() { return name; }
        List<Cell> cells() { return List.copyOf(cells); }
        int length() { return cells.size(); }
        char symbol() { return Character.toUpperCase(name.charAt(0)); }

        void registerHit(Cell c) {
            if (!cells.contains(c)) throw new IllegalArgumentException(c + " is not part of " + name);
            hits.add(c);
        }

        boolean isSunk() { return hits.size() == cells.size(); }
    }

    static final class Board {
        private final int size;
        private final PlacementRules rules;
        private final Map<Cell, Ship> shipAt = new HashMap<>();   // O(1): which ship sits on a cell
        private final List<Ship> ships = new ArrayList<>();       // placement order, for printing
        private final Set<Cell> fired = new HashSet<>();          // Level 2: the shot grid
        private int afloat;                                       // Level 3: ships not yet sunk

        Board(int size, PlacementRules rules) {
            if (size < 2 || size > 26) throw new IllegalArgumentException("Board size must be 2..26, got " + size);
            this.size = size;
            this.rules = Objects.requireNonNull(rules, "rules");
        }

        Cell cell(String text) { return Cell.parse(text, size); }

        boolean inBounds(Cell c) { return c.row() >= 0 && c.row() < size && c.col() >= 0 && c.col() < size; }

        Ship place(String name, int length, String start, Orientation orientation) {
            Objects.requireNonNull(orientation, "orientation");
            if (name == null || name.isBlank()) throw new PlacementException("Ship name is required");
            if (length < 1 || length > size) throw new PlacementException(name + ": length " + length + " does not fit a " + size + "x" + size + " board");
            for (Ship s : ships)
                if (s.name().equalsIgnoreCase(name)) throw new PlacementException(name + " is already placed");
            Cell first = cell(start);

            List<Cell> cells = new ArrayList<>();
            for (int k = 0; k < length; k++) {
                Cell c = first.step(orientation, k);
                if (!inBounds(c)) throw new PlacementException(name + " (" + length + ") from " + first + " " + orientation + " runs off the board at " + c);
                cells.add(c);
            }
            for (Cell c : cells) {
                Ship other = shipAt.get(c);
                if (other != null) throw new PlacementException(name + " overlaps " + other.name() + " at " + c);
            }
            if (!rules.shipsMayTouch()) {
                for (Cell c : cells)
                    for (int dr = -1; dr <= 1; dr++)
                        for (int dc = -1; dc <= 1; dc++) {
                            Ship other = shipAt.get(new Cell(c.row() + dr, c.col() + dc));
                            if (other != null) throw new PlacementException(name + " touches " + other.name() + " next to " + c);
                        }
            }
            Ship ship = new Ship(name, List.copyOf(cells));
            ships.add(ship);
            for (Cell c : cells) shipAt.put(c, ship);
            afloat++;
            return ship;
        }

        List<Ship> ships() { return List.copyOf(ships); }

        /** Invalid coordinates throw (caller bug); a repeated shot is an answer (player action). */
        ShotOutcome fire(String coordinate) {
            if (isDefeated()) throw new GameOverException("All ships are sunk, the game is over");
            Cell target = cell(coordinate);
            if (!fired.add(target)) return new ShotOutcome(target, ShotResult.ALREADY_FIRED, null);
            Ship ship = shipAt.get(target);                       // O(1) lookup, no scan over ships
            if (ship == null) return new ShotOutcome(target, ShotResult.MISS, null);
            ship.registerHit(target);
            if (!ship.isSunk()) return new ShotOutcome(target, ShotResult.HIT, null);
            afloat--;
            return new ShotOutcome(target, afloat == 0 ? ShotResult.ALL_SUNK : ShotResult.SUNK, ship.name());
        }

        boolean isDefeated() { return !ships.isEmpty() && afloat == 0; }

        int shipsAfloat() { return afloat; }

        int shotsFired() { return fired.size(); }

        /**
         * showShips = true: the owner's view (ship letters, X = hit, o = miss).
         * showShips = false: the shot grid only, what the shooter knows.
         */
        String render(boolean showShips) {
            StringBuilder sb = new StringBuilder("  ");
            for (int c = 1; c <= size; c++) sb.append(String.format("%3d", c));
            sb.append('\n');
            for (int r = 0; r < size; r++) {
                sb.append((char) ('A' + r)).append(' ');
                for (int c = 0; c < size; c++) {
                    Cell cell = new Cell(r, c);
                    Ship s = shipAt.get(cell);
                    char ch;
                    if (fired.contains(cell)) ch = s == null ? 'o' : 'X';
                    else ch = (showShips && s != null) ? s.symbol() : '.';
                    sb.append("  ").append(ch);
                }
                sb.append('\n');
            }
            return sb.toString();
        }
    }

    /** Level 4: the fleet is config. Lengths are kept sorted so "5,4,3,3,2" and "2,3,3,4,5" are the same fleet. */
    record FleetSpec(List<Integer> lengths) {
        static final FleetSpec STANDARD = of(5, 4, 3, 3, 2);

        FleetSpec {
            if (lengths.isEmpty() || lengths.stream().anyMatch(n -> n < 1)) throw new IllegalArgumentException("Bad fleet " + lengths);
            lengths = lengths.stream().sorted(Comparator.reverseOrder()).toList();
        }

        static FleetSpec of(Integer... lengths) { return new FleetSpec(List.of(lengths)); }

        static List<Integer> lengthsOf(List<Ship> ships) {
            return ships.stream().map(Ship::length).sorted(Comparator.reverseOrder()).toList();
        }

        boolean matches(List<Ship> ships) { return lengths.equals(lengthsOf(ships)); }
    }

    record GameRules(int boardSize, PlacementRules placement, FleetSpec fleet, boolean extraTurnOnHit) {
        static GameRules standard() { return new GameRules(10, PlacementRules.TOUCHING_ALLOWED, FleetSpec.STANDARD, false); }
    }

    enum Phase { SETUP, IN_PROGRESS, FINISHED }

    record Move(int number, String player, ShotOutcome outcome, Instant at) {}

    /** One lock per game: every public method is synchronized on the Game, and the boards never leave it. */
    static final class Game {
        private final String id;
        private final GameRules rules;
        private final Clock clock;
        private final List<String> players;                       // index 0 moves first
        private final Map<String, Board> boards = new HashMap<>();
        private final List<Move> history = new ArrayList<>();
        private Phase phase = Phase.SETUP;
        private int turn;                                         // index into players
        private String winner;

        Game(String id, GameRules rules, Clock clock, String first, String second) {
            if (first.equals(second)) throw new IllegalArgumentException("Two different players are needed");
            this.id = id;
            this.rules = Objects.requireNonNull(rules, "rules");
            this.clock = Objects.requireNonNull(clock, "clock");
            this.players = List.of(first, second);
            for (String p : players) boards.put(p, new Board(rules.boardSize(), rules.placement()));
        }

        private Board boardOf(String player) {
            Board b = boards.get(player);
            if (b == null) throw new NoSuchElementException("No player " + player + " in " + id);
            return b;
        }

        private String opponentOf(String player) { return players.get(0).equals(player) ? players.get(1) : players.get(0); }

        synchronized Ship place(String player, String ship, int length, String start, Orientation o) {
            Board b = boardOf(player);
            if (phase != Phase.SETUP) throw new GameStateException(id + ": ships can only be placed before the start");
            return b.place(ship, length, start, o);
        }

        synchronized void start() {
            if (phase != Phase.SETUP) throw new GameStateException(id + " has already started");
            for (String p : players) {
                List<Ship> ships = boards.get(p).ships();
                if (!rules.fleet().matches(ships))
                    throw new GameStateException(p + "'s fleet " + FleetSpec.lengthsOf(ships) + " does not match " + rules.fleet().lengths());
            }
            phase = Phase.IN_PROGRESS;
        }

        synchronized ShotOutcome fire(String player, String coordinate) {
            boardOf(player);                                       // unknown player fails first
            if (phase == Phase.SETUP) throw new GameStateException(id + " has not started");
            if (phase == Phase.FINISHED) throw new GameStateException(id + " is over, " + winner + " won");
            String toMove = players.get(turn);
            if (!toMove.equals(player)) throw new NotYourTurnException("It is " + toMove + "'s turn, not " + player + "'s");

            ShotOutcome o = boards.get(opponentOf(player)).fire(coordinate);  // a bad coordinate throws, turn unchanged
            if (o.result() == ShotResult.ALREADY_FIRED) return o;              // no turn used, nothing recorded
            history.add(new Move(history.size() + 1, player, o, clock.instant()));
            if (o.result() == ShotResult.ALL_SUNK) {
                phase = Phase.FINISHED;
                winner = player;
            } else if (!(rules.extraTurnOnHit() && o.result().isHit())) {
                turn = 1 - turn;
            }
            return o;
        }

        synchronized String toMove() { return phase == Phase.IN_PROGRESS ? players.get(turn) : "-"; }
        synchronized Optional<String> winner() { return Optional.ofNullable(winner); }
        synchronized List<Move> history() { return List.copyOf(history); }
        synchronized String ownView(String player) { return boardOf(player).render(true); }

        /** Fog of war: the opponent's board with ships hidden, only this player's hits and misses. */
        synchronized String trackingView(String player) { return boardOf(opponentOf(player)).render(false); }
    }

    static final class MutableClock extends Clock {
        private Instant now;
        private final ZoneId zone;

        MutableClock(Instant start, ZoneId zone) { this.now = start; this.zone = zone; }

        void advance(Duration d) { now = now.plus(d); }

        @Override public ZoneId getZone() { return zone; }
        @Override public Clock withZone(ZoneId z) { return new MutableClock(now, z); }
        @Override public Instant instant() { return now; }
    }

    static final ZoneId IST = ZoneId.of("Asia/Kolkata");
    static final DateTimeFormatter HMS = DateTimeFormatter.ofPattern("HH:mm:ss", Locale.ENGLISH);
    static final MutableClock CLOCK = new MutableClock(LocalDateTime.parse("2026-12-11T21:00").atZone(IST).toInstant(), IST);

    static void expectError(String label, Runnable action) {
        try {
            action.run();
            System.out.println(label + ": no error (unexpected)");
        } catch (RuntimeException e) {
            System.out.println(label + ": " + e.getClass().getSimpleName() + " - " + e.getMessage());
        }
    }

    /** Each shot happens 20 seconds after the previous one, so the history has readable timestamps. */
    static void shoot(Game g, String player, String coordinate) {
        CLOCK.advance(Duration.ofSeconds(20));
        try {
            ShotOutcome o = g.fire(player, coordinate);
            System.out.println(String.format("%-5s %-3s -> %-22s next: %s", player, coordinate, o, g.toMove()));
        } catch (RuntimeException e) {
            System.out.println(String.format("%-5s %-3s -> ", player, coordinate) + e.getClass().getSimpleName() + " - " + e.getMessage());
        }
    }

    static Game quickGame(String id, boolean extraTurnOnHit) {
        GameRules quick = new GameRules(5, PlacementRules.NO_TOUCHING, FleetSpec.of(3, 2), extraTurnOnHit);
        Game g = new Game(id, quick, CLOCK, "alice", "bob");
        g.place("alice", "Frigate", 3, "A1", Orientation.HORIZONTAL);
        g.place("alice", "Destroyer", 2, "C5", Orientation.VERTICAL);
        g.place("bob", "Frigate", 3, "B2", Orientation.VERTICAL);
        g.place("bob", "Destroyer", 2, "E4", Orientation.HORIZONTAL);
        g.start();
        return g;
    }

    public static void main(String[] args) throws Exception {
        System.out.println("== G-1 setup: standard fleet " + FleetSpec.STANDARD.lengths() + " on 10x10 ==");
        Game g1 = new Game("G-1", GameRules.standard(), CLOCK, "alice", "bob");
        g1.place("bob", "Carrier", 5, "A1", Orientation.HORIZONTAL);
        g1.place("bob", "Battleship", 4, "C3", Orientation.VERTICAL);
        g1.place("bob", "Frigate", 3, "J8", Orientation.HORIZONTAL);
        g1.place("bob", "Submarine", 3, "E6", Orientation.HORIZONTAL);
        g1.place("bob", "Destroyer", 2, "H1", Orientation.VERTICAL);
        g1.place("alice", "Carrier", 5, "B2", Orientation.HORIZONTAL);
        g1.place("alice", "Battleship", 4, "D9", Orientation.VERTICAL);
        g1.place("alice", "Frigate", 3, "F1", Orientation.HORIZONTAL);
        expectError("fire before start", () -> g1.fire("alice", "A1"));
        expectError("start with 3 ships", g1::start);
        g1.place("alice", "Submarine", 3, "G1", Orientation.HORIZONTAL);
        g1.place("alice", "Tug", 1, "J1", Orientation.HORIZONTAL);
        expectError("start, wrong lengths", g1::start);
        expectError("unknown player", () -> g1.place("carol", "Tug", 1, "A1", Orientation.VERTICAL));

        System.out.println("== G-2: 5x5, fleet [3, 2], extra turn on hit OFF ==");
        Game g2 = quickGame("G-2", false);
        expectError("place after start", () -> g2.place("alice", "Raft", 1, "E1", Orientation.VERTICAL));
        shoot(g2, "alice", "B2");
        shoot(g2, "alice", "C2");
        shoot(g2, "bob", "A1");
        shoot(g2, "alice", "C2");
        shoot(g2, "bob", "E5");
        shoot(g2, "alice", "C2");
        shoot(g2, "alice", "Z9");
        shoot(g2, "alice", "D2");
        System.out.println("-- alice's own board --");
        System.out.print(g2.ownView("alice"));
        System.out.println("-- alice's tracking view of bob (fog of war) --");
        System.out.print(g2.trackingView("alice"));
        shoot(g2, "bob", "A2");
        shoot(g2, "alice", "E4");
        shoot(g2, "bob", "A3");
        shoot(g2, "alice", "E5");
        System.out.println("winner: " + g2.winner().orElse("-"));
        shoot(g2, "bob", "C5");
        shoot(g2, "carol", "A1");
        System.out.println("-- history --");
        for (Move m : g2.history())
            System.out.println("#" + m.number() + " " + HMS.format(m.at().atZone(IST)) + " " + m.player() + " " + m.outcome());

        System.out.println("== G-3: same fleets, extra turn on hit ON ==");
        Game g3 = quickGame("G-3", true);
        for (String move : "alice B2,alice C2,alice D2,alice A1,bob C5,bob D5,bob D1,alice E4,alice E5".split(",")) {
            String[] m = move.split(" ");
            shoot(g3, m[0], m[1]);
        }
        System.out.println("winner: " + g3.winner().orElse("-") + " after " + g3.history().size() + " moves");

        System.out.println("== G-4: 8 threads fire for alice at the same moment ==");
        Game g4 = quickGame("G-4", false);
        List<String> targets = List.of("A1", "A2", "A3", "A4", "A5", "B1", "B3", "B4");
        CountDownLatch go = new CountDownLatch(1);
        AtomicInteger accepted = new AtomicInteger(), notYourTurn = new AtomicInteger();
        ExecutorService pool = Executors.newFixedThreadPool(targets.size());
        for (String t : targets) {
            pool.submit(() -> {
                go.await();
                try { g4.fire("alice", t); accepted.incrementAndGet(); }
                catch (NotYourTurnException e) { notYourTurn.incrementAndGet(); }
                return null;
            });
        }
        go.countDown();
        pool.shutdown();
        pool.awaitTermination(5, TimeUnit.SECONDS);
        System.out.println("accepted " + accepted.get() + ", rejected (not your turn) " + notYourTurn.get()
                + ", history " + g4.history().size() + ", next: " + g4.toMove());
    }
}
```

```output
== G-1 setup: standard fleet [5, 4, 3, 3, 2] on 10x10 ==
fire before start: GameStateException - G-1 has not started
start with 3 ships: GameStateException - alice's fleet [5, 4, 3] does not match [5, 4, 3, 3, 2]
start, wrong lengths: GameStateException - alice's fleet [5, 4, 3, 3, 1] does not match [5, 4, 3, 3, 2]
unknown player: NoSuchElementException - No player carol in G-1
== G-2: 5x5, fleet [3, 2], extra turn on hit OFF ==
place after start: GameStateException - G-2: ships can only be placed before the start
alice B2  -> B2 HIT                 next: bob
alice C2  -> NotYourTurnException - It is bob's turn, not alice's
bob   A1  -> A1 HIT                 next: alice
alice C2  -> C2 HIT                 next: bob
bob   E5  -> E5 MISS                next: alice
alice C2  -> C2 ALREADY_FIRED       next: alice
alice Z9  -> InvalidCoordinateException - Z9 is off the 5x5 board
alice D2  -> D2 SUNK Frigate        next: bob
-- alice's own board --
    1  2  3  4  5
A   X  F  F  .  .
B   .  .  .  .  .
C   .  .  .  .  D
D   .  .  .  .  D
E   .  .  .  .  o
-- alice's tracking view of bob (fog of war) --
    1  2  3  4  5
A   .  .  .  .  .
B   .  X  .  .  .
C   .  X  .  .  .
D   .  X  .  .  .
E   .  .  .  .  .
bob   A2  -> A2 HIT                 next: alice
alice E4  -> E4 HIT                 next: bob
bob   A3  -> A3 SUNK Frigate        next: alice
alice E5  -> E5 ALL_SUNK Destroyer  next: -
winner: alice
bob   C5  -> GameStateException - G-2 is over, alice won
carol A1  -> NoSuchElementException - No player carol in G-2
-- history --
#1 21:00:20 alice B2 HIT
#2 21:01:00 bob A1 HIT
#3 21:01:20 alice C2 HIT
#4 21:01:40 bob E5 MISS
#5 21:02:40 alice D2 SUNK Frigate
#6 21:03:00 bob A2 HIT
#7 21:03:20 alice E4 HIT
#8 21:03:40 bob A3 SUNK Frigate
#9 21:04:00 alice E5 ALL_SUNK Destroyer
== G-3: same fleets, extra turn on hit ON ==
alice B2  -> B2 HIT                 next: alice
alice C2  -> C2 HIT                 next: alice
alice D2  -> D2 SUNK Frigate        next: alice
alice A1  -> A1 MISS                next: bob
bob   C5  -> C5 HIT                 next: bob
bob   D5  -> D5 SUNK Destroyer      next: bob
bob   D1  -> D1 MISS                next: alice
alice E4  -> E4 HIT                 next: alice
alice E5  -> E5 ALL_SUNK Destroyer  next: -
winner: alice after 9 moves
== G-4: 8 threads fire for alice at the same moment ==
accepted 1, rejected (not your turn) 7, history 1, next: bob
```

### Walkthrough

- G-1: fleet incomplete (sirf 3 ships) pe start reject. Phir alice ne 5 ships kar diye, par ek Tug (1) tha, Destroyer (2) nahi: count sahi hai, lengths nahi, toh phir reject. Count compare karna kaafi nahi, poori sorted list compare karo. (Real app mein `remove`/`reposition` hota; yahan G-1 sirf setup rules dikhata hai.)
- G-2: alice ne B2 hit kiya, turn bob ka. Alice ka turant doosra shot `NotYourTurnException`. Hit pe turn gaya kyunki `extraTurnOnHit` off hai.
- C2 dobara → ALREADY_FIRED, "next: alice": turn nahi gaya. Z9 invalid → exception, turn phir bhi alice ka. Isliye D2 alice ka hi shot hai.
- Fog of war: alice ke apne board pe uske ships (`F`, `D`) aur bob ke shots (A1 `X`, E5 `o`) hain. Alice ke tracking view mein bob ke board pe sirf uske apne teen `X`. Bob ka Destroyer (E4–E5) wahan `.` hai.
- E5 pe ALL_SUNK: winner alice, `next: -`. Uske baad bob ka shot `is over, alice won`, aur carol ka "No player" (unknown player check sabse pehle hai).
- History mein sirf 9 accepted moves hain. Rejected, ALREADY_FIRED aur invalid shots nahi. Timestamps mein gaps (21:00:20 → 21:01:00) wahi rejected attempts hain, kyunki demo har attempt pe clock badhata hai.
- G-3 mein same fleets, extra turn ON: alice ne B2, C2, D2 lagataar maare (SUNK bhi hit hai, `isHit()`), A1 miss pe turn gaya. Bob ka bhi same. 9 moves, par alice ki chaal ka pattern bilkul alag.
- G-4: 8 threads ek latch pe ruke, phir ek saath alice ke liye fire. Jo pehle lock pe pahuncha uska shot hua aur turn bob ka ho gaya; baaki 7 ko `NotYourTurnException`. Har run pe yahi aggregate aata hai, kyunki check aur switch ek hi lock ke andar hain.

::: warn
Turn check ko lock ke bahar rakhna (`if (game.toMove().equals(p)) game.fire(p, c)`) check-then-act race hai: do threads dono "haan, alice ki baari" padh lete hain aur alice ko ek turn mein do shots mil jaate hain. Check aur act ek hi `synchronized` method mein hon. Isi wajah se `fire()` khud turn check karta hai, caller pe bharosa nahi karta.
:::

::: note
Lock **per game** hai, global nahi. Ek server pe hazaaron games chal rahe hon toh G-2 ka shot G-3 ko block nahi karta. Games ko ek `ConcurrentHashMap<String, Game>` mein rakho; map thread-safe hai, aur har game apna lock khud rakhta hai.
:::

## Follow-up: a smarter AI opponent

::: interview
"Ek computer player banao. Random shots nahi chahiye, deterministic ho taaki test kar sakein. Kuch smart karo."
:::

Do ideas, dono random-free:

- **Hunt with parity**: sabse chhota ship 2 cells ka hai, toh har ship kam se kam ek aise cell ko cover karta hai jiska `(row + col)` even ho (checkerboard ka ek rang). Hunt mode mein sirf un 50 cells pe fire karo. Ship dhoondhne ke liye aadhe shots kaafi.
- **Target**: HIT mila toh uske 4 neighbours (up, down, left, right) ek queue mein daalo aur hunt se pehle unhe try karo. SUNK aaya toh queue khaali, wapas hunt.

Design: ek `TargetingStrategy` interface (`next()`, `learn(outcome)`), Strategy pattern ([lld-09](#/topic/lld-09)). Strategy ko `Board` nahi milta, sirf apne shots ke outcomes, yaani wahi fog of war jo insaan player ko milta hai. Level 4 mein AI player bas ek loop hai: `game.fire("bot", ai.next().toString())` aur result `ai.learn()` ko. Neeche ka program Level 3 ka engine reuse karta hai (classes same hain) aur 3 fixed layouts pe row-by-row sweep se compare karta hai.

```java run
import java.util.*;

public class Main {

    static final class InvalidCoordinateException extends RuntimeException {
        InvalidCoordinateException(String message) { super(message); }
    }

    static final class PlacementException extends RuntimeException {
        PlacementException(String message) { super(message); }
    }

    static final class GameOverException extends RuntimeException {
        GameOverException(String message) { super(message); }
    }

    /** Level 3 adds SUNK and ALL_SUNK. A repeated shot is still a normal answer, not an exception. */
    enum ShotResult {
        MISS, HIT, SUNK, ALL_SUNK, ALREADY_FIRED;

        boolean isHit() { return this == HIT || this == SUNK || this == ALL_SUNK; }
    }

    /** Level 3: a result can now carry the name of the ship that went down. */
    record ShotOutcome(Cell cell, ShotResult result, String shipName) {
        @Override public String toString() {
            return cell + " " + result + (shipName == null ? "" : " " + shipName);
        }
    }

    enum Orientation {
        HORIZONTAL(0, 1), VERTICAL(1, 0);

        final int dRow, dCol;

        Orientation(int dRow, int dCol) { this.dRow = dRow; this.dCol = dCol; }
    }

    /** One square. Row 0 is letter A, column 0 is number 1, so "A5" = (0, 4). */
    record Cell(int row, int col) {
        static Cell parse(String text, int size) {
            if (text == null || text.isBlank()) throw new InvalidCoordinateException("Coordinate is empty");
            String s = text.trim().toUpperCase(Locale.ENGLISH);
            char letter = s.charAt(0);
            String digits = s.substring(1);
            boolean digitsOk = !digits.isEmpty() && digits.length() <= 2
                    && digits.chars().allMatch(ch -> ch >= '0' && ch <= '9');
            if (letter < 'A' || letter > 'Z' || !digitsOk)
                throw new InvalidCoordinateException("Bad coordinate '" + text + "', expected a letter and a number like A5");
            int row = letter - 'A', col = Integer.parseInt(digits) - 1;
            if (row >= size || col < 0 || col >= size)
                throw new InvalidCoordinateException(s + " is off the " + size + "x" + size + " board");
            return new Cell(row, col);
        }

        Cell step(Orientation o, int k) { return new Cell(row + o.dRow * k, col + o.dCol * k); }

        @Override public String toString() { return "" + (char) ('A' + row) + (col + 1); }
    }

    /** Placement rules are data: whether two ships may sit next to each other (diagonals included). */
    record PlacementRules(boolean shipsMayTouch) {
        static final PlacementRules TOUCHING_ALLOWED = new PlacementRules(true);
        static final PlacementRules NO_TOUCHING = new PlacementRules(false);
    }

    /** Level 3: the ship now has state (its hits), so it is a class. Same accessors as the old record. */
    static final class Ship {
        private final String name;
        private final Set<Cell> cells;                    // LinkedHashSet: O(1) contains, keeps bow-to-stern order
        private final Set<Cell> hits = new HashSet<>();   // a Set, so a cell can never count twice

        Ship(String name, List<Cell> cells) {
            this.name = name;
            this.cells = new LinkedHashSet<>(cells);
        }

        String name() { return name; }
        List<Cell> cells() { return List.copyOf(cells); }
        int length() { return cells.size(); }
        char symbol() { return Character.toUpperCase(name.charAt(0)); }

        void registerHit(Cell c) {
            if (!cells.contains(c)) throw new IllegalArgumentException(c + " is not part of " + name);
            hits.add(c);
        }

        boolean isSunk() { return hits.size() == cells.size(); }
    }

    static final class Board {
        private final int size;
        private final PlacementRules rules;
        private final Map<Cell, Ship> shipAt = new HashMap<>();   // O(1): which ship sits on a cell
        private final List<Ship> ships = new ArrayList<>();       // placement order, for printing
        private final Set<Cell> fired = new HashSet<>();          // Level 2: the shot grid
        private int afloat;                                       // Level 3: ships not yet sunk

        Board(int size, PlacementRules rules) {
            if (size < 2 || size > 26) throw new IllegalArgumentException("Board size must be 2..26, got " + size);
            this.size = size;
            this.rules = Objects.requireNonNull(rules, "rules");
        }

        Cell cell(String text) { return Cell.parse(text, size); }

        boolean inBounds(Cell c) { return c.row() >= 0 && c.row() < size && c.col() >= 0 && c.col() < size; }

        Ship place(String name, int length, String start, Orientation orientation) {
            Objects.requireNonNull(orientation, "orientation");
            if (name == null || name.isBlank()) throw new PlacementException("Ship name is required");
            if (length < 1 || length > size) throw new PlacementException(name + ": length " + length + " does not fit a " + size + "x" + size + " board");
            for (Ship s : ships)
                if (s.name().equalsIgnoreCase(name)) throw new PlacementException(name + " is already placed");
            Cell first = cell(start);

            List<Cell> cells = new ArrayList<>();
            for (int k = 0; k < length; k++) {
                Cell c = first.step(orientation, k);
                if (!inBounds(c)) throw new PlacementException(name + " (" + length + ") from " + first + " " + orientation + " runs off the board at " + c);
                cells.add(c);
            }
            for (Cell c : cells) {
                Ship other = shipAt.get(c);
                if (other != null) throw new PlacementException(name + " overlaps " + other.name() + " at " + c);
            }
            if (!rules.shipsMayTouch()) {
                for (Cell c : cells)
                    for (int dr = -1; dr <= 1; dr++)
                        for (int dc = -1; dc <= 1; dc++) {
                            Ship other = shipAt.get(new Cell(c.row() + dr, c.col() + dc));
                            if (other != null) throw new PlacementException(name + " touches " + other.name() + " next to " + c);
                        }
            }
            Ship ship = new Ship(name, List.copyOf(cells));
            ships.add(ship);
            for (Cell c : cells) shipAt.put(c, ship);
            afloat++;
            return ship;
        }

        List<Ship> ships() { return List.copyOf(ships); }

        /** Invalid coordinates throw (caller bug); a repeated shot is an answer (player action). */
        ShotOutcome fire(String coordinate) {
            if (isDefeated()) throw new GameOverException("All ships are sunk, the game is over");
            Cell target = cell(coordinate);
            if (!fired.add(target)) return new ShotOutcome(target, ShotResult.ALREADY_FIRED, null);
            Ship ship = shipAt.get(target);                       // O(1) lookup, no scan over ships
            if (ship == null) return new ShotOutcome(target, ShotResult.MISS, null);
            ship.registerHit(target);
            if (!ship.isSunk()) return new ShotOutcome(target, ShotResult.HIT, null);
            afloat--;
            return new ShotOutcome(target, afloat == 0 ? ShotResult.ALL_SUNK : ShotResult.SUNK, ship.name());
        }

        boolean isDefeated() { return !ships.isEmpty() && afloat == 0; }

        int shipsAfloat() { return afloat; }

        int shotsFired() { return fired.size(); }

        /**
         * showShips = true: the owner's view (ship letters, X = hit, o = miss).
         * showShips = false: the shot grid only, what the shooter knows.
         */
        String render(boolean showShips) {
            StringBuilder sb = new StringBuilder("  ");
            for (int c = 1; c <= size; c++) sb.append(String.format("%3d", c));
            sb.append('\n');
            for (int r = 0; r < size; r++) {
                sb.append((char) ('A' + r)).append(' ');
                for (int c = 0; c < size; c++) {
                    Cell cell = new Cell(r, c);
                    Ship s = shipAt.get(cell);
                    char ch;
                    if (fired.contains(cell)) ch = s == null ? 'o' : 'X';
                    else ch = (showShips && s != null) ? s.symbol() : '.';
                    sb.append("  ").append(ch);
                }
                sb.append('\n');
            }
            return sb.toString();
        }
    }

    /** Follow-up: the AI sees only what it learned from its own shots (fog of war), never the Board. */
    interface TargetingStrategy {
        String name();
        Cell next();
        void learn(ShotOutcome outcome);
        String mode();
    }

    /** Baseline: A1, A2, A3 ... row by row. */
    static final class RowSweep implements TargetingStrategy {
        private final int size;
        private int i;

        RowSweep(int size) { this.size = size; }

        public String name() { return "row sweep"; }
        public Cell next() { Cell c = new Cell(i / size, i % size); i++; return c; }
        public void learn(ShotOutcome outcome) { }
        public String mode() { return "sweep"; }
    }

    /**
     * Hunt: fire only at cells where (row + col) is even. Every ship of length >= 2 covers one of them.
     * Target: after a HIT, try the 4 neighbours before hunting again. A SUNK ends the chase.
     */
    static final class HuntTarget implements TargetingStrategy {
        private final int size;
        private final Set<Cell> fired = new HashSet<>();
        private final Deque<Cell> targets = new ArrayDeque<>();
        private String mode = "hunt";

        HuntTarget(int size) { this.size = size; }

        public String name() { return "hunt/target"; }
        public String mode() { return mode; }

        public Cell next() {
            while (!targets.isEmpty()) {
                Cell c = targets.pollFirst();
                if (!fired.contains(c)) { mode = "target"; return c; }
            }
            mode = "hunt";
            for (int parity = 0; parity <= 1; parity++)          // odd cells only as a fallback
                for (int r = 0; r < size; r++)
                    for (int c = 0; c < size; c++)
                        if ((r + c) % 2 == parity && !fired.contains(new Cell(r, c))) return new Cell(r, c);
            throw new IllegalStateException("Every cell has been fired at");
        }

        public void learn(ShotOutcome o) {
            fired.add(o.cell());
            switch (o.result()) {
                case HIT -> {
                    int[][] around = {{-1, 0}, {1, 0}, {0, -1}, {0, 1}};   // up, down, left, right
                    for (int[] d : around) {
                        Cell n = new Cell(o.cell().row() + d[0], o.cell().col() + d[1]);
                        boolean inside = n.row() >= 0 && n.row() < size && n.col() >= 0 && n.col() < size;
                        if (inside && !fired.contains(n) && !targets.contains(n)) targets.addLast(n);
                    }
                }
                case SUNK, ALL_SUNK -> targets.clear();             // fine when ships may not touch
                default -> { }
            }
        }
    }

    /** Plays one strategy against one board until every ship is sunk; returns the number of shots. */
    static int play(Board board, TargetingStrategy ai, int traceShots) {
        int shots = 0;
        while (true) {
            Cell c = ai.next();
            ShotOutcome o = board.fire(c.toString());
            ai.learn(o);
            shots++;
            if (shots <= traceShots) System.out.println(String.format("%2d %-6s %s", shots, ai.mode(), o));
            if (o.result() == ShotResult.ALL_SUNK) return shots;
        }
    }

    static Board layout(int n) {
        Board b = new Board(10, PlacementRules.NO_TOUCHING);
        switch (n) {
            case 1 -> {
                b.place("Carrier", 5, "B2", Orientation.HORIZONTAL);
                b.place("Battleship", 4, "D9", Orientation.VERTICAL);
                b.place("Frigate", 3, "E2", Orientation.VERTICAL);
                b.place("Submarine", 3, "I4", Orientation.HORIZONTAL);
                b.place("Destroyer", 2, "J9", Orientation.HORIZONTAL);
            }
            case 2 -> {
                b.place("Carrier", 5, "F10", Orientation.VERTICAL);
                b.place("Battleship", 4, "A3", Orientation.HORIZONTAL);
                b.place("Frigate", 3, "H2", Orientation.HORIZONTAL);
                b.place("Submarine", 3, "D5", Orientation.VERTICAL);
                b.place("Destroyer", 2, "C1", Orientation.VERTICAL);
            }
            default -> {
                b.place("Carrier", 5, "J1", Orientation.HORIZONTAL);
                b.place("Battleship", 4, "A10", Orientation.VERTICAL);
                b.place("Frigate", 3, "F7", Orientation.HORIZONTAL);
                b.place("Submarine", 3, "B2", Orientation.VERTICAL);
                b.place("Destroyer", 2, "G4", Orientation.HORIZONTAL);
            }
        }
        return b;
    }

    public static void main(String[] args) {
        System.out.println("== hunt/target on layout 1, first 17 shots ==");
        play(layout(1), new HuntTarget(10), 17);

        System.out.println("== shots needed to sink the whole fleet ==");
        int sweepTotal = 0, smartTotal = 0;
        for (int n = 1; n <= 3; n++) {
            int sweep = play(layout(n), new RowSweep(10), 0);
            int smart = play(layout(n), new HuntTarget(10), 0);
            sweepTotal += sweep;
            smartTotal += smart;
            System.out.println("layout " + n + ": row sweep " + sweep + ", hunt/target " + smart);
        }
        System.out.println("total: row sweep " + sweepTotal + ", hunt/target " + smartTotal);
    }
}
```

```output
== hunt/target on layout 1, first 17 shots ==
 1 hunt   A1 MISS
 2 hunt   A3 MISS
 3 hunt   A5 MISS
 4 hunt   A7 MISS
 5 hunt   A9 MISS
 6 hunt   B2 HIT
 7 target A2 MISS
 8 target C2 MISS
 9 target B1 MISS
10 target B3 HIT
11 target C3 MISS
12 target B4 HIT
13 target A4 MISS
14 target C4 MISS
15 target B5 HIT
16 target C5 MISS
17 target B6 SUNK Carrier
== shots needed to sink the whole fleet ==
layout 1: row sweep 100, hunt/target 69
layout 2: row sweep 100, hunt/target 58
layout 3: row sweep 95, hunt/target 66
total: row sweep 295, hunt/target 193
```

- Shots 1–5 hunt mein sirf even-parity cells (A1, A3, A5 ...) pe gaye. B2 pe HIT ke baad target mode: A2, C2, B1 miss, B3 hit, aur aise hi B6 pe Carrier SUNK.
- Teeno layouts pe hunt/target ne 295 ki jagah 193 shots liye. Row sweep ko aakhri row ke ship ke liye lagbhag poora board saaf karna padta hai.
- Trace mein kamzori bhi dikh rahi hai: B3 hit ke baad bhi C3, A4, C4, C5 jaise perpendicular cells try hue. Agla sudhaar: do hits ek line mein mil gaye toh sirf us line ke dono siron pe chalo. Aur parity ko "sabse chhota **bacha hua** ship" se nikaalo: Destroyer doob gaya aur sabse chhota ab 3 hai, toh har teesra cell kaafi hai.
- `targets.clear()` on SUNK tab safe hai jab ships touch nahi karte (isliye layouts `NO_TOUCHING` hain). Touching allowed ho toh queue mein doosre ship ke hits ke neighbours bhi ho sakte hain; tab "unresolved hits" ka set rakho aur unhe clear mat karo.

::: tip
Determinism yahan bhi rule hai. Randomness chahiye (jaise hunt order shuffle karna), toh `new Random(seed)` constructor mein inject karo, `Math.random()` andar nahi. Test aur demo dono same seed se same game khelenge.
:::

## What the interviewer grades

| Kya dekhte hain | Strong signal | Weak signal |
|---|---|---|
| Clarifying | "A5" ka convention, touching rule, repeat shot, board size pooche | Seedha `int[][]` aur 0-based input maan liya |
| Modelling | `Cell` record, `Orientation` enum with steps, `ShotOutcome`, `Phase` | `String` coordinates har jagah, `boolean isHorizontal` pe if-else |
| Correctness | Off-board, overlap, touching (diagonal bhi), repeat shot double count nahi | Aadha ship place hokar exception, int hit counter |
| Absorbing change | Level 4 mein `Board` untouched; fog view = Level 2 ka `render(false)` | `Board` mein player, turn, winner sab ghus gaye |
| Rules as config | `PlacementRules`, `FleetSpec`, `GameRules.extraTurnOnHit` | `if (extraTurn)` constants code mein bikhre hue |
| Edge cases | Wrong turn, fire before start / after end, ALREADY_FIRED pe turn nahi jaata, invalid coordinate pe state nahi badalta | Sirf happy path game |
| Concurrency | Lock per game, turn check + switch ek critical section mein | Lock nahi, ya ek global lock saare games pe |
| Demo | Har level ka `main` chalta hai, pura game ek sequence mein khatam hota hai | "Ye sink logic likha hai par chala ke nahi dekha" |

## Common mistakes

- Row aur column swap: "A5" ko (4, 0) bana dena, ya parse aur render mein alag convention.
- Coordinate parse mein sirf happy path: "A0", "A11", "5A", khaali string, ya lambe digits pe `NumberFormatException` crash.
- Placement mein pehle kuch cells map mein likh dena aur phir overlap mile toh exception: board aadha corrupt.
- Touching rule mein diagonals bhool jaana, ya rule ko `Board` mein hard-code karna.
- Hits ko `int` counter se ginna: same cell pe do shots se ship doob jaata hai.
- ALREADY_FIRED pe exception phenkna, ya do-player game mein us pe turn kha jaana (decide karo aur bolo; humne "turn nahi jaata" chuna).
- Saare ships pe loop chala ke target cell ka ship dhoondhna, jab `Map<Cell, Ship>` O(1) de sakta hai.
- `Board` ko hi game bana dena (turn, players, winner sab ek class mein), jisse Level 4 pe rewrite.
- Tracking view ke liye opponent ka poora `Board` object player ko de dena: fog of war sirf UI ka bharosa reh jaata hai.
- Turn check lock ke bahar: double-submit pe ek turn mein do shots.

## Scale follow-up: online multiplayer

::: interview
"Isko online banao: log apne phone se random opponent ke saath khelenge, lakhon games ek saath. Kya badlega?"
:::

1. **Server-authoritative state.** `Game` server pe rehta hai. Client sirf "fire A5" bhejta hai aur jawab mein sirf `ShotOutcome` aur apne views (`ownView`, `trackingView`) paata hai. Opponent ke ships ka position kabhi client tak nahi jaata, warna browser ke dev tools se cheat ho jaata. Level 4 ka design yahi tha: player ko `Board` object nahi, sirf fog view milta hai.
2. **Real-time push.** Opponent ka move aur "ab tumhari baari" server push karta hai, polling nahi. Har player ka ek WebSocket connection ([Real-time: WebSockets, SSE & long polling](#/topic/hld-03)); connection kis server pe hai uski registry chat jaisi hoti hai ([Chat App](#/topic/hld-d05)).
3. **Game state per game id, stateless app servers.** Do raaste: (a) game ek server ki memory mein, aur load balancer `gameId` se sticky routing kare (consistent hashing, [hld-12](#/topic/hld-12)); (b) app servers stateless ([hld-04](#/topic/hld-04), [hld-05](#/topic/hld-05)) aur game state Redis/DB mein, har move ek optimistic version check (`moveNumber`) ke saath, jo hamare per-game lock ka distributed roop hai. Single-writer per game sabse simple rehta hai.
4. **Matchmaking.** Waiting players ek queue mein (rating bucket ke hisaab se); matcher do players uthata hai, `gameId` banata hai aur dono ko push karta hai. Queues aur pub-sub [hld-18](#/topic/hld-18) mein; ratings ka leaderboard [Leaderboard](#/topic/hld-d16) design mein.
5. **Reconnects aur idempotency.** Mobile network girta rehta hai. Har move ke saath client `moveNumber` (ya `clientMoveId`) bhejta hai; server same id dobara aaye toh pichla result lautata hai, dobara fire nahi karta ([hld-17](#/topic/hld-17)). Reconnect pe client "last seen move #7" bhejta hai, server snapshot (dono views) + baaki moves deta hai. Turn timeout ("60 second mein fire nahi kiya toh forfeit") ke liye injected `Clock` aur ek scheduler ([Distributed Job Scheduler](#/topic/hld-d17)).
6. **History as an event log.** `Move` list ko append-only log ki tarah store karo: game state = moves ka replay. Crash recovery, replays aur cheating ki jaanch sab isi se ([Event sourcing](#/topic/hld-19)).

## Quick recap

- Pehle poocho: "A5" ka convention (letter = row, number 1 se), board size, touching rule, repeat shot ka behaviour.
- `Cell` record parse + print dono karta hai; `Orientation` enum steps deta hai; `PlacementRules` touching ko config banata hai.
- `place()`: saare checks pehle (name, length, bounds, overlap, touching), map mein likhna baad mein.
- `fire()`: parse → `fired.add()` → `shipAt` se O(1) ship → `Set<Cell>` hits → SUNK / ALL_SUNK. ALREADY_FIRED result hai, exception nahi.
- Level 3 ka game over ek `afloat` counter hai; game over ke baad har fire exception.
- Level 4: `Board` untouched, naya `Game` aggregate: phase, turn, fleet check, history, winner. Fog of war = `render(false)`.
- Ek lock per game; turn check aur switch ek critical section mein, isliye racing double-submit mein ek hi jeetta hai.
- AI: parity hunt + neighbour targeting, `TargetingStrategy` ke peeche, sirf apne outcomes dekhta hai.
- Online: server-authoritative, WebSockets, state per game id, idempotent moves, reconnect pe snapshot.

::: card
@q "A5" ko row/col mein kaise parse kiya, aur kaunse inputs reject hote hain?
@a Letter row hai (A = 0), number column hai, 1 se shuru, toh A5 = (0, 4). Trim aur uppercase karke letter aur digits alag karte hain; digits sirf 0-9 aur max 2 characters. Khaali, "5A", "B", "A-3" format errors hain; "A0", "A11", "K1" (10×10 pe) range errors.
:::

::: card
@q Ship placement mein kaunse checks hain aur kis order mein?
@a Name required aur unique, length 1..size, start coordinate valid, har cell board ke andar, kisi cell pe doosra ship nahi, aur NO_TOUCHING rule ho toh 8 neighbours (diagonal bhi) khaali. Saare checks pass hone ke baad hi `shipAt` map aur list mein likhte hain, taaki aadha ship kabhi na bache.
:::

::: card
@q Touching rule ko kaise model kiya?
@a `PlacementRules(shipsMayTouch)` record, constructor mein `Board` ko diya jaata hai. `TOUCHING_ALLOWED` aur `NO_TOUCHING` do constants. Board ke andar sirf `if (!rules.shipsMayTouch())` ke neeche neighbour check. Naya rule matlab naya config object, code nahi.
:::

::: card
@q Same cell pe dobara fire: exception ya result? Kyun?
@a Result, `ALREADY_FIRED`. Ye player ka normal action hai (galat click), program ka bug nahi. Exception caller ki galti ke liye: off-board ya null coordinate. Do-player game mein ALREADY_FIRED pe turn nahi jaata aur history mein kuch nahi likha jaata.
:::

::: card
@q Sink detection O(1) kaise?
@a `Map<Cell, Ship> shipAt` se target cell ka ship O(1) mein milta hai. Ship ke paas `Set<Cell> hits` hai; `isSunk()` = `hits.size() == cells.size()`. Board ek `afloat` counter rakhta hai jo har sink pe ghatata hai; 0 hua toh ALL_SUNK.
:::

::: card
@q Hits ko `int` counter se ginne mein kya bug hai?
@a Same cell pe do baar fire karo toh counter do baar badhta hai, aur 2-length ship ek hi cell se doob jaata hai. Isliye board pe `fired` set repeat shot ko ALREADY_FIRED bana deta hai, aur ship ke andar bhi hits ek `Set<Cell>` hain.
:::

::: card
@q Level 4 mein `Board` kyun nahi badla?
@a Board ek player ka grid hai: place, fire, render. Players, turn, phase, fleet rules aur winner ek naye `Game` aggregate mein gaye jo do `Board` rakhta hai. Fog of war Level 2 ka `render(false)` hi hai. Har class ka ek kaam, isliye naya requirement naya class laya, purane ka rewrite nahi.
:::

::: card
@q `Game.fire()` mein checks ka order kya hai?
@a Unknown player → phase (not started / over) → turn → opponent ke board pe fire (invalid coordinate yahin throw) → ALREADY_FIRED ho toh return (turn same) → history mein move → ALL_SUNK pe FINISHED + winner, warna turn switch jab tak extra-turn-on-hit lagu na ho. Sab validate karne ke baad hi state badalti hai.
:::

::: card
@q Fleet composition ka check kaise kiya?
@a `FleetSpec` required lengths ko sorted (desc) rakhta hai, jaise [5, 4, 3, 3, 2]. `start()` har player ke ships ke lengths sort karke compare karta hai. Sirf count compare karna galat hai: [5, 4, 3, 3, 1] ka count bhi 5 hai.
:::

::: card
@q Do requests ek hi turn ke liye race karein toh kya hota hai?
@a `Game` ke methods `synchronized` hain, ek lock per game. Turn check aur turn switch ek hi critical section mein hain, toh pehla request shot leta hai aur turn opponent ka ho jaata hai; doosra `NotYourTurnException` paata hai. Demo mein 8 threads: 1 accepted, 7 rejected.
:::

::: card
@q Online version mein opponent ke ships client se kaise chhupaoge?
@a Server-authoritative state: game server pe, client sirf "fire A5" bhejta hai aur sirf apna board aur fog view (hits/misses) paata hai. Opponent ka board data kabhi wire pe nahi jaata, isliye client-side cheat ka koi raasta nahi.
:::

::: quiz
@q 10×10 board, hamara convention (letter = row, number = column, 1 se). "C7" kis (row, col) pe hai?
@options
- (6, 2)
- (2, 6)
- (3, 7)
- (2, 7)
@answer 2
@explain C = row 2 (A = 0), 7 = column index 6 (1-based number se 1 ghatao). (6, 2) row/col swap ka bug hai, (2, 7) off-by-one ka.
:::

::: quiz
@q 10×10 board pe Carrier (length 5) ko H8 se HORIZONTAL place kiya. Kya hoga?
@options
- Place ho jaayega, H8 se H12
- Wrap hokar agli row mein chala jaayega
- Reject, kyunki H11 board se bahar hai
- Reject, kyunki H8 invalid coordinate hai
@answer 3
@explain Cells H8, H9, H10, H11, H12 banenge; H11 pe column 11 hai jo 10×10 pe nahi. Pehla bahar wala cell H11 message mein aata hai, aur kuch bhi place nahi hota.
:::

::: quiz
@q Destroyer B3–B4 pe hai. Shots: B3, B3, B4. Teeno ke results?
@options
- HIT, HIT, SUNK
- HIT, SUNK, ALREADY_FIRED
- HIT, ALREADY_FIRED, SUNK Destroyer
- HIT, ALREADY_FIRED, HIT
@answer 3
@explain Doosra B3 repeat hai, ALREADY_FIRED, aur ship ke hits nahi badhte. B4 pe dono cells hit ho gaye, toh SUNK Destroyer. "HIT, SUNK" int counter wala bug hai.
:::

::: quiz
@q `extraTurnOnHit = true`. Alice ka shot SUNK aata hai (par fleet ka aakhri ship nahi). Agla turn kiska?
@options
- Bob ka, kyunki ship doob gaya
- Alice ka, kyunki SUNK bhi ek hit hai
- Game khatam
- Bob ka, extra turn sirf HIT pe milta hai
@answer 2
@explain `isHit()` HIT, SUNK aur ALL_SUNK teeno pe true hai. Extra turn rule on hai, toh alice phir khelti hai. Aakhri ship hota toh ALL_SUNK aata aur game FINISHED.
:::

::: quiz
@q Fleet rule [5, 4, 3, 3, 2] hai. Bob ne [5, 4, 3, 2, 2] place kiya. `start()` pe kya hoga?
@options
- Start ho jaayega, kyunki 5 ships hain
- Start ho jaayega, total cells 16 vs 17 ka farak chhota hai
- Sirf warning
- `GameStateException`: bob ka fleet [5, 4, 3, 2, 2] required [5, 4, 3, 3, 2] se match nahi karta
@answer 4
@explain Check poori sorted lengths list ka hai, sirf count ka nahi. Ek 3 ki jagah 2 hai, toh mismatch, aur message dono lists dikhata hai.
:::

::: quiz
@q Alice ki baari hai, extra-turn rule off. Uske do fire requests (double tap) ek saath server pe aaye, dono naye valid cells pe. Lock per game ke saath result?
@options
- Ek shot accept, doosra `NotYourTurnException`; turn bob ka
- Dono accept, alice ko do shots
- Dono reject
- Deadlock
@answer 1
@explain Turn check aur switch ek `synchronized` method mein hain. Pehla shot hote hi turn bob ka; doosra request lock milne pe turn check mein fail hota hai.
:::

::: quiz
@q Hunt/target AI ke hunt mode mein sirf `(row + col)` even cells pe fire kyun?
@options
- Kyunki even cells pe ships zyada hote hain
- Sabse chhota ship 2 cells ka hai, toh har ship ek even aur ek odd cell zaroor cover karta hai; aadhe cells se har ship mil jaata hai
- Kyunki odd cells pe fire karna rules ke khilaaf hai
- Random se behtar dikhne ke liye
@answer 2
@explain Checkerboard pe 2+ length ka har ship dono rangon ko chhoota hai. Isliye hunt ke liye ek rang kaafi hai; HIT milte hi target mode neighbours try karta hai.
:::
