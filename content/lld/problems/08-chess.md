# Machine coding: Chess

Chess machine-coding ka "boss level" problem hai. Rules sabko roughly pata hain, par code mein utaarte hi teen mushkil cheezein saamne aati hain: **har piece ka alag movement** (polymorphism ka textbook case), **"apne king ko check mein chhodne wala move illegal hai"** (jo ek piece ke rules se nahi, poore board se decide hota hai), aur **special moves** (castling, en passant, promotion) jo normal "from → to" model ko todte hain. Upar se checkmate vs stalemate ka farak aur undo.

90 minute mein poora FIDE rulebook koi expect nahi karta. Interviewer dekhta hai ki tumhara core model (Board, Piece hierarchy, Move, Game) itna saaf hai ki special moves aur naye rules **bina design tode** jud sakein. Is chapter mein [lld-04](#/topic/lld-04) ke process se ek working engine banayenge jo legal moves generate karta hai, check/checkmate/stalemate detect karta hai, castling, promotion aur en passant karta hai, undo support karta hai, aur Fool's mate ko exact output ke saath khelta hai.

## Problem statement

> Do players ke liye chess game banao. Moves text mein aayenge (jaise `e2e4`), system validate karega, board update karega, aur bataega ki check, checkmate ya stalemate hua ya nahi.
>
> Plain Java, in-memory, koi UI nahi. `main` mein ek scripted game.

### Must-haves

1. **Board 8x8**, standard starting position, White pehle.
2. **Pieces**: King, Queen, Rook, Bishop, Knight, Pawn, har ek ka apna movement rule. Sliding pieces (Q, R, B) doosre piece ke aage nahi ja sakte; Knight kood sakta hai.
3. **Move validation**: apni hi piece capture nahi; galat player ki baari; khaali square se move; aur **koi move jo apne king ko check mein chhode, illegal** (pinned piece, king ka attacked square pe jaana).
4. **Check, checkmate, stalemate** detection aur game status.
5. **Special moves**: castling aur pawn promotion zaroor; en passant implement karo ya explain.
6. **Move history aur undo**.
7. Demo: ek chhota scripted game jo known checkmate pe khatam ho.

### Good-to-haves

- Draw rules: threefold repetition, fifty-move rule, insufficient material.
- Standard Algebraic Notation (SAN) output, PGN export.
- Clocks (blitz), resign, draw offer.
- Online play: do clients, server pe game.

## Clarifying questions

- **Input format?** Coordinate notation: `e2e4`, promotion ke liye 5th character `e7e8q` (default queen agar nahi diya). SAN (`Nf3`, `exd5`) parse karna extension hai, kyunki usme ambiguity resolve karni padti hai.
- **Output?** Readable long notation: `e2-e4`, `Ng1-f3`, `e5xd6 e.p.`, `O-O`, `a7-a8=Q+`, aur `#` checkmate pe.
- **Kitne special moves?** Castling, promotion aur en passant teeno implement karenge (en passant 15 line ka kaam hai). Draw rules sirf explain.
- **Undo kitne levels?** Unlimited, history stack se.
- **Game khatam kab?** Checkmate (jisne mate kiya wo jeeta) ya stalemate (draw). Resign/timeout extension.
- **AI opponent?** Nahi. Bot ek `MoveStrategy` extension hoga.
- **Concurrency?** Ek board pe ek waqt pe ek move. Online mein ek player ke do clients ek hi turn pe alag moves bhej sakte hain: exactly ek accept.

## Entities and relationships

| Class | Bucket | Kya hai |
|---|---|---|
| `Position` | Value object (record) | File (a–h), rank (1–8); `parse("e4")` |
| `Color`, `PieceType`, `GameStatus` | Enum | Closed sets |
| `Piece` (abstract) | Entity | Color, `moved` flag; **`attacks()` aur `moves()` polymorphic** |
| `King`, `Queen`, `Rook`, `Bishop`, `Knight`, `Pawn` | Subclasses | Apna movement rule |
| `Move` | Entity-ish | From, to, piece, captured, special flags, aur **undo ke liye purani state** |
| `Board` | Entity | 8x8 grid, en passant target, `make`/`unmake`, `isAttacked` |
| `Game` | Aggregate | Board, turn, history, status; legal move filter |
| `IllegalMoveException` | Exception | Har reject ka clear reason |

```mermaid
classDiagram
    class Game
    class Board
    class Move
    class Piece
    <<abstract>> Piece
    class Position
    Game --> Board
    Game "1" *-- "0..*" Move : history
    Board "1" o-- "0..32" Piece
    Move --> Piece
    Move --> Position
    Piece <|-- King
    Piece <|-- Queen
    Piece <|-- Rook
    Piece <|-- Bishop
    Piece <|-- Knight
    Piece <|-- Pawn
```

Piece ki position `Piece` ke andar nahi, `Board` ke grid mein hai. Agar dono jagah rakhte toh har move pe do jagah update karna padta, aur undo mein ek bhi bhool gaye toh board aur piece alag-alag kahani sunaate. Ek source of truth: grid.

## Design decisions and patterns

### 1. Polymorphic move generation, do levels mein

Har piece do cheezein batata hai:

- **`attacks(board, from)`**: wo squares jinpe ye piece hamla karta hai. Check detection isi se hota hai.
- **`moves(board, from)`**: pseudo-legal moves, yani piece ke rules follow karte hain par king safety abhi check nahi hui. Default implementation: attacked squares jahan khaali ya opponent ho.

Zyada tar pieces ke liye dono same hain, isliye `Piece.moves()` default hai aur sirf do classes override karti hain:

- **Pawn**: attack diagonal mein karta hai, par chalta seedha. Seedha aage sirf khaali square pe, start rank se do step, diagonal sirf capture pe, en passant, aur last rank pe promotion (4 moves: Q, R, B, N).
- **King**: normal 8 squares + castling.

Ye alag rakhna kyun zaroori hai? Castling check karne ke liye King ko jaanna hai ki beech ke squares attacked hain ya nahi. Agar `isAttacked` doosre pieces ke `moves()` pe chalta, toh opponent King ka `moves()` bhi castling check karta, jo phir `isAttacked` bulata... infinite recursion. `attacks()` mein castling hai hi nahi, toh loop toot jaata hai. Doosra fayda: pawn seedha aage capture nahi karta, toh "e5 pe pawn e6 ko attack karta hai?" ka jawab `attacks()` sahi deta hai (nahi).

Sliding pieces ka common code `slide(board, from, directions)` aur jumping pieces ka `step(from, deltas)` base class mein hai. Queen = `slide(ALL)`, Rook = `slide(ORTHO)`, Bishop = `slide(DIAG)`. Ye Template-jaisa reuse hai, koi `switch (type)` nahi.

### 2. Legal = pseudo-legal + "king safe after the move"

Pin, discovered check, king ka attacked square pe jaana, en passant ke baad rank pe khula king: ye sab alag-alag rules likhne ki jagah ek hi general trick:

```text
for each pseudo-legal move m:
    board.make(m)
    if my king is not attacked: m is legal
    board.unmake(m)
```

Ye "make-unmake" approach simple aur correct hai. Cost: har move ke liye poora `isAttacked` (64 squares × attacks). Ek LLD game ke liye kaafi tez hai; chess engines bitboards aur incremental attack maps use karte hain.

### 3. `Move` object undo ka saara data rakhta hai (Command-jaisa, [lld-10](#/topic/lld-10))

`Board.make(m)` move lagane se pehle `m.pieceWasMoved` aur `m.prevEnPassant` save karta hai. `unmake(m)` exactly ulta: piece wapas, `moved` flag wapas, captured piece apni jagah (en passant mein capture square `to` nahi hota, isliye `capturedAt` alag field hai), castling mein rook bhi wapas, en passant target wapas. `Game.undo()` bas history stack se pop karke `unmake`. Wahi `make/unmake` legal-move filter bhi use karta hai, toh undo apne aap har move pe test hota rehta hai.

### 4. Special moves factories ke through

`Move.normal`, `Move.promotion`, `Move.castle`, `Move.enPassant`: static factory methods ([lld-05](#/topic/lld-05)) jo sahi flags ke saath object banate hain. Constructor private hai, toh "castle bhi aur en passant bhi" jaisa invalid combination ban hi nahi sakta. Inheritance (`CastleMove extends Move`) bhi option tha, par `make/unmake` mein phir `instanceof` chain aati; flags + ek jagah ka logic yahan saaf hai.

### 5. Game status

Har move ke baad opponent ke legal moves gino: zero hain aur check mein hai → CHECKMATE; zero aur check nahi → STALEMATE; warna ACTIVE. Ye ek hi `updateStatus()` mein hai. Teen states aur behaviour mein farak sirf "move allowed ya nahi", toh State pattern nahi lagaya.

### 6. Readable errors

Reject hone pe reason: "no piece on a3", "e7 holds a BLACK piece", "it is WHITE's turn", "g1g3 is not a legal knight move", "e2d3 would leave the king in check". Last do ko alag karne ke liye: agar piece ke pseudo-legal moves mein `to` hai par legal mein nahi, toh king safety ka masla hai.

**Jo nahi kiya**: `Square` class (record `Position` + grid kaafi), har piece ke liye `MoveValidator` strategy (polymorphism already wahi kaam karta hai), Singleton `Board`.

## Java code

```java run
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;

// ===================== enums / value objects =====================
enum Color {
    WHITE, BLACK;
    Color opposite() { return this == WHITE ? BLACK : WHITE; }
}

enum PieceType {
    KING('K'), QUEEN('Q'), ROOK('R'), BISHOP('B'), KNIGHT('N'), PAWN('P');
    final char letter;
    PieceType(char letter) { this.letter = letter; }
}

enum GameStatus { ACTIVE, CHECKMATE, STALEMATE }

record Position(int file, int rank) {                 // file 0..7 = a..h, rank 0..7 = 1..8
    static boolean onBoard(int f, int r) { return f >= 0 && f < 8 && r >= 0 && r < 8; }
    static Position parse(String s) {
        if (s.length() != 2) throw new IllegalMoveException("bad square: " + s);
        int f = s.charAt(0) - 'a', r = s.charAt(1) - '1';
        if (!onBoard(f, r)) throw new IllegalMoveException("bad square: " + s);
        return new Position(f, r);
    }
    @Override public String toString() { return "" + (char) ('a' + file) + (rank + 1); }
}

class IllegalMoveException extends RuntimeException {
    IllegalMoveException(String message) { super(message); }
}

// ===================== pieces: polymorphic move generation =====================
abstract class Piece {
    static final int[][] ORTHO = {{1, 0}, {-1, 0}, {0, 1}, {0, -1}};
    static final int[][] DIAG = {{1, 1}, {1, -1}, {-1, 1}, {-1, -1}};
    static final int[][] ALL = {{1, 0}, {-1, 0}, {0, 1}, {0, -1}, {1, 1}, {1, -1}, {-1, 1}, {-1, -1}};
    static final int[][] JUMPS = {{1, 2}, {2, 1}, {2, -1}, {1, -2}, {-1, -2}, {-2, -1}, {-2, 1}, {-1, 2}};

    final Color color;
    boolean moved;                                    // needed for castling and the pawn double step

    Piece(Color color) { this.color = color; }

    abstract PieceType type();

    /** Squares this piece attacks (used for check detection). No castling, no pawn pushes. */
    abstract List<Position> attacks(Board b, Position from);

    /** Pseudo-legal moves: follow piece rules, may still leave the own king in check. */
    List<Move> moves(Board b, Position from) {
        List<Move> out = new ArrayList<>();
        for (Position to : attacks(b, from)) {
            Piece target = b.at(to);
            if (target == null || target.color != color) out.add(Move.normal(from, to, this, target));
        }
        return out;
    }

    char symbol() { return color == Color.WHITE ? type().letter : Character.toLowerCase(type().letter); }

    protected List<Position> slide(Board b, Position from, int[][] dirs) {
        List<Position> out = new ArrayList<>();
        for (int[] d : dirs) {
            int f = from.file() + d[0], r = from.rank() + d[1];
            while (Position.onBoard(f, r)) {
                Position p = new Position(f, r);
                out.add(p);
                if (b.at(p) != null) break;           // blocked: the blocker itself is attacked
                f += d[0]; r += d[1];
            }
        }
        return out;
    }

    protected List<Position> step(Position from, int[][] deltas) {
        List<Position> out = new ArrayList<>();
        for (int[] d : deltas) {
            int f = from.file() + d[0], r = from.rank() + d[1];
            if (Position.onBoard(f, r)) out.add(new Position(f, r));
        }
        return out;
    }

    static Piece of(PieceType type, Color c) {
        return switch (type) {
            case KING -> new King(c);
            case QUEEN -> new Queen(c);
            case ROOK -> new Rook(c);
            case BISHOP -> new Bishop(c);
            case KNIGHT -> new Knight(c);
            case PAWN -> new Pawn(c);
        };
    }
}

class Rook extends Piece {
    Rook(Color c) { super(c); }
    @Override PieceType type() { return PieceType.ROOK; }
    @Override List<Position> attacks(Board b, Position from) { return slide(b, from, ORTHO); }
}

class Bishop extends Piece {
    Bishop(Color c) { super(c); }
    @Override PieceType type() { return PieceType.BISHOP; }
    @Override List<Position> attacks(Board b, Position from) { return slide(b, from, DIAG); }
}

class Queen extends Piece {
    Queen(Color c) { super(c); }
    @Override PieceType type() { return PieceType.QUEEN; }
    @Override List<Position> attacks(Board b, Position from) { return slide(b, from, ALL); }
}

class Knight extends Piece {
    Knight(Color c) { super(c); }
    @Override PieceType type() { return PieceType.KNIGHT; }
    @Override List<Position> attacks(Board b, Position from) { return step(from, JUMPS); }
}

class King extends Piece {
    King(Color c) { super(c); }
    @Override PieceType type() { return PieceType.KING; }
    @Override List<Position> attacks(Board b, Position from) { return step(from, ALL); }

    @Override List<Move> moves(Board b, Position from) {
        List<Move> out = super.moves(b, from);
        if (!moved && from.file() == 4 && !b.isAttacked(from, color.opposite())) {
            tryCastle(b, from, 7, new int[]{5, 6}, new int[]{5, 6}, out);       // king side: O-O
            tryCastle(b, from, 0, new int[]{1, 2, 3}, new int[]{3, 2}, out);    // queen side: O-O-O
        }
        return out;
    }

    private void tryCastle(Board b, Position from, int rookFile, int[] mustBeEmpty, int[] mustBeSafe, List<Move> out) {
        Piece rook = b.at(new Position(rookFile, from.rank()));
        if (!(rook instanceof Rook) || rook.color != color || rook.moved) return;
        for (int f : mustBeEmpty) if (b.at(new Position(f, from.rank())) != null) return;
        for (int f : mustBeSafe) if (b.isAttacked(new Position(f, from.rank()), color.opposite())) return;
        out.add(Move.castle(from, new Position(rookFile == 7 ? 6 : 2, from.rank()), this));
    }
}

class Pawn extends Piece {
    Pawn(Color c) { super(c); }
    @Override PieceType type() { return PieceType.PAWN; }
    private int dir() { return color == Color.WHITE ? 1 : -1; }

    @Override List<Position> attacks(Board b, Position from) {
        return step(from, new int[][]{{1, dir()}, {-1, dir()}});
    }

    @Override List<Move> moves(Board b, Position from) {
        List<Move> out = new ArrayList<>();
        int r1 = from.rank() + dir();
        if (Position.onBoard(from.file(), r1) && b.at(new Position(from.file(), r1)) == null) {
            addWithPromotion(from, new Position(from.file(), r1), null, out);
            int r2 = r1 + dir();
            boolean onStartRank = from.rank() == (color == Color.WHITE ? 1 : 6);
            if (onStartRank && b.at(new Position(from.file(), r2)) == null)
                out.add(Move.normal(from, new Position(from.file(), r2), this, null));
        }
        for (Position to : attacks(b, from)) {
            Piece target = b.at(to);
            if (target != null && target.color != color) addWithPromotion(from, to, target, out);
            else if (to.equals(b.enPassantTarget())) {                   // the pawn to capture sits behind "to"
                Position victimAt = new Position(to.file(), from.rank());
                out.add(Move.enPassant(from, to, this, b.at(victimAt), victimAt));
            }
        }
        return out;
    }

    private void addWithPromotion(Position from, Position to, Piece captured, List<Move> out) {
        if (to.rank() == 7 || to.rank() == 0) {
            for (PieceType t : List.of(PieceType.QUEEN, PieceType.ROOK, PieceType.BISHOP, PieceType.KNIGHT))
                out.add(Move.promotion(from, to, this, captured, t));
        } else {
            out.add(Move.normal(from, to, this, captured));
        }
    }
}

// ===================== move (also carries what undo needs) =====================
final class Move {
    final Position from, to, capturedAt;
    final Piece piece, captured;
    final PieceType promotion;          // null unless promoting
    final boolean castle, enPassant;
    // filled by Board.make() so that Board.unmake() can restore the exact previous state
    boolean pieceWasMoved;
    Position prevEnPassant;
    String notation;

    private Move(Position from, Position to, Piece piece, Piece captured, Position capturedAt,
                 PieceType promotion, boolean castle, boolean enPassant) {
        this.from = from; this.to = to; this.piece = piece; this.captured = captured; this.capturedAt = capturedAt;
        this.promotion = promotion; this.castle = castle; this.enPassant = enPassant;
    }

    static Move normal(Position f, Position t, Piece p, Piece cap) { return new Move(f, t, p, cap, t, null, false, false); }
    static Move promotion(Position f, Position t, Piece p, Piece cap, PieceType to) { return new Move(f, t, p, cap, t, to, false, false); }
    static Move castle(Position f, Position t, Piece king) { return new Move(f, t, king, null, null, null, true, false); }
    static Move enPassant(Position f, Position t, Piece p, Piece cap, Position at) { return new Move(f, t, p, cap, at, null, false, true); }
}

// ===================== board =====================
final class Board {
    private final Piece[][] squares = new Piece[8][8];      // [file][rank]
    private Position enPassantTarget;                        // square a pawn just skipped over

    Piece at(Position p) { return squares[p.file()][p.rank()]; }
    void put(Position p, Piece piece) { squares[p.file()][p.rank()] = piece; }
    Position enPassantTarget() { return enPassantTarget; }

    static Board fromRows(String... rows) {                  // rows[0] is rank 8, uppercase = white
        Board b = new Board();
        for (int i = 0; i < 8; i++) {
            int rank = 7 - i;
            for (int f = 0; f < 8; f++) {
                char ch = rows[i].charAt(f);
                if (ch == '.') continue;
                Color c = Character.isUpperCase(ch) ? Color.WHITE : Color.BLACK;
                PieceType t = Arrays.stream(PieceType.values()).filter(x -> x.letter == Character.toUpperCase(ch))
                        .findFirst().orElseThrow();
                Piece p = Piece.of(t, c);
                int home = c == Color.WHITE ? 0 : 7, pawnHome = c == Color.WHITE ? 1 : 6;
                boolean atHome = switch (t) {
                    case PAWN -> rank == pawnHome;
                    case KING -> rank == home && f == 4;
                    case ROOK -> rank == home && (f == 0 || f == 7);
                    default -> rank == home;
                };
                p.moved = !atHome;
                b.put(new Position(f, rank), p);
            }
        }
        return b;
    }

    static Board standard() {
        return fromRows("rnbqkbnr", "pppppppp", "........", "........", "........", "........", "PPPPPPPP", "RNBQKBNR");
    }

    Position kingOf(Color c) {
        for (int f = 0; f < 8; f++) for (int r = 0; r < 8; r++) {
            Piece p = squares[f][r];
            if (p instanceof King && p.color == c) return new Position(f, r);
        }
        throw new IllegalStateException("no " + c + " king");
    }

    boolean isAttacked(Position target, Color by) {
        for (int f = 0; f < 8; f++) for (int r = 0; r < 8; r++) {
            Piece p = squares[f][r];
            if (p != null && p.color == by && p.attacks(this, new Position(f, r)).contains(target)) return true;
        }
        return false;
    }

    List<Move> pseudoLegalMoves(Color c) {
        List<Move> out = new ArrayList<>();
        for (int r = 0; r < 8; r++) for (int f = 0; f < 8; f++) {
            Piece p = squares[f][r];
            if (p != null && p.color == c) out.addAll(p.moves(this, new Position(f, r)));
        }
        return out;
    }

    void make(Move m) {
        m.prevEnPassant = enPassantTarget;
        m.pieceWasMoved = m.piece.moved;
        if (m.captured != null) put(m.capturedAt, null);
        put(m.from, null);
        put(m.to, m.promotion == null ? m.piece : promoted(m));
        m.piece.moved = true;
        if (m.castle) {
            Position[] rk = rookSquares(m);
            Piece rook = at(rk[0]);
            put(rk[0], null); put(rk[1], rook); rook.moved = true;
        }
        boolean doubleStep = m.piece instanceof Pawn && Math.abs(m.to.rank() - m.from.rank()) == 2;
        enPassantTarget = doubleStep ? new Position(m.from.file(), (m.from.rank() + m.to.rank()) / 2) : null;
    }

    void unmake(Move m) {
        put(m.to, null);
        put(m.from, m.piece);
        m.piece.moved = m.pieceWasMoved;
        if (m.captured != null) put(m.capturedAt, m.captured);
        if (m.castle) {
            Position[] rk = rookSquares(m);
            Piece rook = at(rk[1]);
            put(rk[1], null); put(rk[0], rook); rook.moved = false;
        }
        enPassantTarget = m.prevEnPassant;
    }

    private Piece promoted(Move m) {
        Piece p = Piece.of(m.promotion, m.piece.color);
        p.moved = true;
        return p;
    }

    private static Position[] rookSquares(Move m) {           // {rook from, rook to}
        int rank = m.from.rank();
        return m.to.file() == 6
                ? new Position[]{new Position(7, rank), new Position(5, rank)}
                : new Position[]{new Position(0, rank), new Position(3, rank)};
    }

    String render() {
        StringBuilder sb = new StringBuilder();
        for (int r = 7; r >= 0; r--) {
            sb.append(r + 1).append(' ');
            for (int f = 0; f < 8; f++) {
                Piece p = squares[f][r];
                sb.append(p == null ? '.' : p.symbol()).append(f < 7 ? " " : "");
            }
            sb.append('\n');
        }
        return sb.append("  a b c d e f g h").toString();
    }
}

// ===================== game =====================
final class Game {
    private final Board board;
    private final Deque<Move> history = new ArrayDeque<>();
    private Color turn;
    private GameStatus status = GameStatus.ACTIVE;

    Game(Board board, Color toMove) { this.board = board; this.turn = toMove; updateStatus(); }
    static Game standard() { return new Game(Board.standard(), Color.WHITE); }

    private List<Move> legalMoves(Color c) {
        List<Move> legal = new ArrayList<>();
        for (Move m : board.pseudoLegalMoves(c)) {
            board.make(m);
            if (!board.isAttacked(board.kingOf(c), c.opposite())) legal.add(m);   // own king must be safe
            board.unmake(m);
        }
        return legal;
    }

    /** uci-style input: "e2e4", promotion "e7e8q". Returns the move in readable notation. */
    synchronized String move(Color player, String uci) {
        if (status != GameStatus.ACTIVE) throw new IllegalMoveException("game over: " + describe());
        if (player != turn) throw new IllegalMoveException("it is " + turn + "'s turn");
        if (uci.length() != 4 && uci.length() != 5) throw new IllegalMoveException("bad input: " + uci);
        Position from = Position.parse(uci.substring(0, 2)), to = Position.parse(uci.substring(2, 4));
        PieceType promo = uci.length() == 5 ? promotionType(uci.charAt(4)) : PieceType.QUEEN;
        Piece p = board.at(from);
        if (p == null) throw new IllegalMoveException("no piece on " + from);
        if (p.color != turn) throw new IllegalMoveException(from + " holds a " + p.color + " piece");

        Optional<Move> chosen = legalMoves(turn).stream()
                .filter(m -> m.from.equals(from) && m.to.equals(to))
                .filter(m -> m.promotion == null || m.promotion == promo)
                .findFirst();
        if (chosen.isEmpty()) {
            boolean followsPieceRules = p.moves(board, from).stream().anyMatch(m -> m.to.equals(to));
            throw new IllegalMoveException(uci + (followsPieceRules ? " would leave the king in check"
                    : " is not a legal " + p.type().name().toLowerCase() + " move"));
        }
        Move m = chosen.get();
        String base = notation(m);
        board.make(m);
        history.push(m);
        turn = turn.opposite();
        updateStatus();
        m.notation = base + (status == GameStatus.CHECKMATE ? "#" : inCheck() ? "+" : "");
        return m.notation;
    }

    synchronized String undo() {
        if (history.isEmpty()) throw new IllegalMoveException("nothing to undo");
        Move m = history.pop();
        board.unmake(m);
        turn = turn.opposite();
        status = GameStatus.ACTIVE;                   // a finished game had no moves after the last one
        return m.notation;
    }

    private void updateStatus() {
        if (!legalMoves(turn).isEmpty()) status = GameStatus.ACTIVE;
        else status = inCheck() ? GameStatus.CHECKMATE : GameStatus.STALEMATE;
    }

    private boolean inCheck() { return board.isAttacked(board.kingOf(turn), turn.opposite()); }

    private static PieceType promotionType(char c) {
        return switch (Character.toLowerCase(c)) {
            case 'q' -> PieceType.QUEEN;
            case 'r' -> PieceType.ROOK;
            case 'b' -> PieceType.BISHOP;
            case 'n' -> PieceType.KNIGHT;
            default -> throw new IllegalMoveException("cannot promote to " + c);
        };
    }

    private static String notation(Move m) {
        if (m.castle) return m.to.file() == 6 ? "O-O" : "O-O-O";
        String letter = m.piece instanceof Pawn ? "" : String.valueOf(m.piece.type().letter);
        return letter + m.from + (m.captured != null ? "x" : "-") + m.to
                + (m.promotion != null ? "=" + m.promotion.letter : "") + (m.enPassant ? " e.p." : "");
    }

    synchronized String describe() {
        return switch (status) {
            case CHECKMATE -> "checkmate, " + turn.opposite() + " wins";
            case STALEMATE -> "stalemate, draw";
            case ACTIVE -> turn + " to move" + (inCheck() ? " (in check)" : "");
        };
    }

    synchronized Color turn() { return turn; }
    synchronized GameStatus status() { return status; }
    synchronized int moveCount() { return history.size(); }
    synchronized String render() { return board.render(); }
    synchronized int legalMoveCount() { return legalMoves(turn).size(); }
}

// ===================== driver =====================
public class Main {
    static void play(Game g, String... moves) {
        StringBuilder line = new StringBuilder();
        for (String uci : moves) line.append(g.move(g.turn(), uci)).append(' ');
        System.out.println(line.toString().trim());
    }

    static void attempt(String label, Runnable action) {
        try {
            action.run();
        } catch (IllegalMoveException e) {
            System.out.println(label + " -> rejected: " + e.getMessage());
        }
    }

    public static void main(String[] args) throws Exception {
        System.out.println("-- 1. opening position");
        Game start = Game.standard();
        System.out.println("white has " + start.legalMoveCount() + " legal moves");
        attempt("e2e5", () -> start.move(Color.WHITE, "e2e5"));
        attempt("g1g3", () -> start.move(Color.WHITE, "g1g3"));
        attempt("black moves first", () -> start.move(Color.BLACK, "e7e5"));
        attempt("a3a4", () -> start.move(Color.WHITE, "a3a4"));
        attempt("e7e5 as white", () -> start.move(Color.WHITE, "e7e5"));

        System.out.println("-- 2. Fool's mate");
        Game fool = Game.standard();
        play(fool, "f2f3", "e7e5", "g2g4", "d8h4");
        System.out.println(fool.render());
        System.out.println(fool.describe());
        attempt("white plays on", () -> fool.move(Color.WHITE, "a2a3"));

        System.out.println("-- 3. undo the mate, block instead");
        System.out.println("undone: " + fool.undo() + ", " + fool.describe());
        play(fool, "d8e7");
        System.out.println(fool.describe());

        System.out.println("-- 4. castling and undo");
        Game castle = Game.standard();
        play(castle, "e2e4", "e7e5", "g1f3", "b8c6", "f1c4", "f8c5", "e1g1");
        System.out.println("rank 1 after O-O:  " + castle.render().lines().skip(7).findFirst().orElse(""));
        castle.undo();
        System.out.println("rank 1 after undo: " + castle.render().lines().skip(7).findFirst().orElse(""));

        System.out.println("-- 5. pin and king safety");
        Game pin = new Game(Board.fromRows(
                "k...r...", "........", "........", "........", "........", "...b....", "....B..r", "....K..."), Color.WHITE);
        attempt("pinned bishop e2d3", () -> pin.move(Color.WHITE, "e2d3"));
        attempt("king steps onto the rook's rank e1f2", () -> pin.move(Color.WHITE, "e1f2"));
        System.out.println("white has " + pin.legalMoveCount() + " legal moves");
        System.out.println(pin.move(Color.WHITE, "e1d2") + ", " + pin.describe());

        System.out.println("-- 6. promotion");
        Game promo = new Game(Board.fromRows(
                ".......k", "P.......", "........", "........", "........", "........", "........", "....K..."), Color.WHITE);
        System.out.println("pawn on a7 has " + promo.legalMoveCount() + " legal moves (king 5 + 4 promotions)");
        System.out.println(promo.move(Color.WHITE, "a7a8q") + ", " + promo.describe());
        promo.undo();
        System.out.println(promo.move(Color.WHITE, "a7a8n") + ", " + promo.describe());

        System.out.println("-- 7. en passant");
        Game ep = Game.standard();
        play(ep, "e2e4", "a7a6", "e4e5", "d7d5", "e5d6");
        System.out.println("rank 6: " + ep.render().lines().skip(2).findFirst().orElse("")
                + " | rank 5: " + ep.render().lines().skip(3).findFirst().orElse(""));

        System.out.println("-- 8. stalemate");
        Game stale = new Game(Board.fromRows(
                ".......k", ".....K..", "........", "......Q.", "........", "........", "........", "........"), Color.WHITE);
        System.out.println(stale.move(Color.WHITE, "g5g6") + ", " + stale.describe());

        System.out.println("-- 9. race: 8 white clients submit different first moves at once");
        Game online = Game.standard();
        AtomicInteger accepted = new AtomicInteger(), rejected = new AtomicInteger();
        CountDownLatch go = new CountDownLatch(1);
        try (ExecutorService pool = Executors.newFixedThreadPool(8)) {
            for (char file = 'a'; file <= 'h'; file++) {
                String uci = file + "2" + file + "3";
                pool.submit(() -> {
                    try {
                        go.await();
                        online.move(Color.WHITE, uci);
                        accepted.incrementAndGet();
                    } catch (IllegalMoveException e) {
                        rejected.incrementAndGet();
                    } catch (InterruptedException e) {
                        Thread.currentThread().interrupt();
                    }
                });
            }
            go.countDown();
        }
        System.out.println("accepted: " + accepted.get() + ", rejected: " + rejected.get()
                + ", moves played: " + online.moveCount() + ", " + online.describe());
    }
}
```

```output
-- 1. opening position
white has 20 legal moves
e2e5 -> rejected: e2e5 is not a legal pawn move
g1g3 -> rejected: g1g3 is not a legal knight move
black moves first -> rejected: it is WHITE's turn
a3a4 -> rejected: no piece on a3
e7e5 as white -> rejected: e7 holds a BLACK piece
-- 2. Fool's mate
f2-f3 e7-e5 g2-g4 Qd8-h4#
8 r n b . k b n r
7 p p p p . p p p
6 . . . . . . . .
5 . . . . p . . .
4 . . . . . . P q
3 . . . . . P . .
2 P P P P P . . P
1 R N B Q K B N R
  a b c d e f g h
checkmate, BLACK wins
white plays on -> rejected: game over: checkmate, BLACK wins
-- 3. undo the mate, block instead
undone: Qd8-h4#, BLACK to move
Qd8-e7
WHITE to move
-- 4. castling and undo
e2-e4 e7-e5 Ng1-f3 Nb8-c6 Bf1-c4 Bf8-c5 O-O
rank 1 after O-O:  1 R N B Q . R K .
rank 1 after undo: 1 R N B Q K . . R
-- 5. pin and king safety
pinned bishop e2d3 -> rejected: e2d3 would leave the king in check
king steps onto the rook's rank e1f2 -> rejected: e1f2 would leave the king in check
white has 3 legal moves
Ke1-d2, BLACK to move
-- 6. promotion
pawn on a7 has 9 legal moves (king 5 + 4 promotions)
a7-a8=Q+, BLACK to move (in check)
a7-a8=N, BLACK to move
-- 7. en passant
e2-e4 a7-a6 e4-e5 d7-d5 e5xd6 e.p.
rank 6: 6 p . . P . . . . | rank 5: 5 . . . . . . . .
-- 8. stalemate
Qg5-g6, stalemate, draw
-- 9. race: 8 white clients submit different first moves at once
accepted: 1, rejected: 7, moves played: 1, BLACK to move
```

Fool's mate: 1. f3 e5 2. g4 Qh4#. White ne f aur g pawns hila ke e1–h4 diagonal khol diya, queen h4 pe check deti hai, aur White ke paas koi legal move nahi: king ke squares (f2 attacked, d1/d2/e2/f1 apne pieces se bhare), beech ke squares g3 aur f2 pe koi white piece nahi pahunch sakta (f2 pe sirf king ja sakta hai, aur wo attacked hai), aur queen ko koi capture nahi kar sakta. Status CHECKMATE, BLACK wins. Phir undo se mate hataya aur black ne doosra move khela: history aur board dono theek wapas aaye.

## Walkthrough

### `move(player, "e2e4")`

1. Status ACTIVE nahi → "game over". `player != turn` → "it is X's turn".
2. Input parse: `Position.parse` (galat square pe exception), optional promotion char.
3. `from` pe piece hai? Apne color ka hai?
4. `legalMoves(turn)` mein se wo move dhoondho jiska `from`, `to` (aur promotion) match kare.
5. Nahi mila → reason decide karo (piece rule ya king safety) aur `IllegalMoveException`.
6. Mila → notation banao (capture abhi pata hai), `board.make(m)`, history push, turn badlo, `updateStatus()`, notation mein `+` ya `#` jodo, return.

### `Board.make(m)` ke andar

| Move type | Extra kaam |
|---|---|
| Normal / capture | Captured piece `to` se hata, piece `from` → `to` |
| Promotion | `to` pe pawn ki jagah naya `Queen/Rook/Bishop/Knight` (`Piece.of(type, color)`) |
| Castling | King e → g/c, saath mein rook h → f ya a → d |
| En passant | Captured pawn `to` pe nahi, `(to.file, from.rank)` pe hai: wahan se hatao |
| Pawn double step | `enPassantTarget` = beech wala square (sirf agle ek move ke liye valid) |

### Castling ke rules (`King.tryCastle`)

King aur us side ka rook dono **kabhi move nahi hue** (`moved == false`), beech ke squares khaali, king abhi check mein nahi, aur jin squares se king guzarta/pahunchta hai (f1, g1 ya d1, c1) wo attacked nahi. Queen-side pe b1 khaali hona chahiye par attacked ho sakta hai (king wahan se nahi guzarta). Demo section 4 mein Italian opening ke baad `e1g1` ne `O-O` kiya, aur undo ne king aur rook dono ko wapas e1/h1 pe rakha, `moved` flags ke saath, taaki castling dobara possible rahe.

### Promotion

Pawn last rank pe pahunche toh chaar alag `Move` objects bante hain. Isliye a7 wale pawn ke 4 legal moves hain (+ king ke 5 = 9, demo section 6). `a7a8q` ne queen banayi aur h8 king ko rank 8 pe check diya (`a7-a8=Q+`). Undo karke `a7a8n` (under-promotion) khela: knight a8 se h8 ko check nahi deta.

### En passant

Black ne `d7d5` khela toh `enPassantTarget = d6`. White ka e5 pawn d6 pe "capture" karta hai aur d5 wala black pawn hatta hai. Demo section 7 ka output dikhata hai: rank 6 pe white pawn d6 pe, rank 5 khaali. Target sirf ek move ke liye hai: agla koi bhi move `make()` mein use reset kar deta hai.

### Check, pin, stalemate

Section 5: e-file pe black rook e8, white bishop e2, white king e1. Bishop pinned hai: `e2d3` (bishop ko capture karna) se e-file khul jaati, toh "would leave the king in check". `e1f2` rank 2 pe black rook ke attack mein hai. White ke sirf 3 legal moves bache (Kd1, Kd2, Kf1). Section 8: `Qg5-g6` ke baad black king h8 check mein nahi, par g8, g7, h7 sab attacked: legal moves zero, toh STALEMATE (draw), checkmate nahi.

## Concurrency

Ek game ka board ek waqt pe ek hi move se badalna chahiye, aur `legalMoves()` board pe temporarily `make/unmake` karta hai. Matlab **read operations bhi board ko kuch pal ke liye badalte hain**. Agar ek thread legal moves gin raha hai aur doosra usi waqt `move()` kar de, toh doosra thread ek "aadha-banaya" board dekh sakta hai. Isliye `Game` ke saare public methods (`move`, `undo`, `describe`, `render`, `legalMoveCount`) `synchronized` hain: board `Game` ke lock ke andar hi chhua jaata hai (owner ke through confinement).

Online race: White ke do clients (phone + laptop) ek saath alag first moves bhejte hain. Lock ke andar pehla move turn ko BLACK kar deta hai, doosre ko "it is BLACK's turn" milta hai. Demo section 9: 8 threads, 8 alag pawn moves, result `accepted: 1, rejected: 7, moves played: 1`.

| Alternative | Kab |
|---|---|
| `synchronized` per game (hamara) | Ek server, games independent |
| Move ke saath `expectedMoveNumber` (optimistic) | Retries, duplicate requests, multi-instance; mismatch pe reject |
| Single-thread actor per game | Websocket server, lakhs games, lock-free game logic |
| Legal moves ko copy pe compute karna | Agar reads (move hints, analysis) bahut hon aur writers ko block na karna ho |

::: interview
"Spectators ko live board dikhana hai, 10,000 log dekh rahe hain." Har spectator request pe `synchronized render()` lena theek nahi. Har move ke baad lock ke andar ek immutable snapshot (FEN string ya board ka copy) banao aur use `volatile` field ya Observer ([lld-09](#/topic/lld-09)) se publish karo. Spectators snapshot padhein, game lock ko kabhi na chhuein.
:::

## Extensions the interviewer will ask for

### 1. Draw rules

- **Fifty-move rule**: `halfmoveClock` counter, pawn move ya capture pe 0, warna +1. 100 half-moves (50 har side) pe draw claim ho sakta hai. `Move` mein purana counter save karo taaki undo kaam kare.
- **Threefold repetition**: har position ka key (pieces + turn + castling rights + en passant square) `Map<String, Integer>` mein gino. Teen baar same → draw claim. Key ke liye FEN-jaisi string ya Zobrist hash.
- **Insufficient material**: sirf K vs K, K+B vs K, K+N vs K → draw. Pieces gin ke check.

Status enum mein `DRAW_REPETITION`, `DRAW_FIFTY_MOVES` jaise values aur `updateStatus()` mein checks. Piece classes nahi badlengi.

### 2. "SAN input (`Nf3`, `exd5`, `Rad1`)"

Ek alag `SanParser` jo SAN string ko legal moves ki list ke against resolve kare: piece type, destination, aur disambiguation (file/rank). `Game` ke andar nahi, bahar ek Adapter ([lld-07](#/topic/lld-07)) jo SAN ko `e2e4`-style mein badal ke `move()` call kare.

### 3. "Chess clock"

`Clock` inject karo. `Game` har side ka remaining time rakhe, `move()` mein elapsed ghatao, zero pe status `TIMEOUT`. Increment/delay modes ek `TimeControl` strategy.

### 4. "Fairy chess: naya piece Archbishop (Bishop + Knight)"

Nayi class, kuch nahi badla. Yahi polymorphism ka fayda hai:

```java nocheck
class Archbishop extends Piece {
    Archbishop(Color c) { super(c); }
    @Override PieceType type() { return PieceType.ARCHBISHOP; }   // new enum constant
    @Override List<Position> attacks(Board b, Position from) {
        List<Position> out = new ArrayList<>(slide(b, from, DIAG));
        out.addAll(step(from, JUMPS));
        return out;
    }
}
```

`PieceType` enum mein ek constant aur `Piece.of()` factory mein ek case. Move legality, check detection, undo: sab apne aap kaam karte hain kyunki wo `attacks()`/`moves()` pe chalte hain.

### 5. "AI opponent"

`MoveStrategy` interface (jaise [Tic-Tac-Toe](#/topic/lld-m07) mein): `Move choose(Game snapshot)`. Minimax + alpha-beta hamare `make/unmake` pe seedha chal sakta hai. Bot ko live game nahi, **copy** do, aur bot ka move phir `game.move()` se validate ho.

### 6. "Resign, draw offer, PGN export"

Resign aur draw offer = naye status values + `Game` pe methods. PGN = history ke moves ko SAN mein likhna + headers. History already `Move` objects ki list hai jinme notation stored hai.

## Common mistakes

- **Ek bada `switch (pieceType)`** move validation ke liye. Naya piece ya rule = poora switch. Polymorphism use karo.
- **King safety bhool jaana**: sirf piece ke rules check kiye, pinned piece hil gaya ya king attacked square pe chala gaya.
- **Pawn ka attack aur move ek maan lena**: pawn seedha capture karne lagta hai, ya diagonal pe khaali square pe chala jaata hai, ya check detection mein seedhe aage wala square attacked maana jaata hai.
- **Checkmate vs stalemate**: "koi legal move nahi" dono mein hai; farak sirf "abhi check mein hai ya nahi".
- **Castling ki shartein adhoori**: king/rook pehle hil chuke, beech ka square attacked, ya king check mein hote hue castling.
- **Undo mein `moved` flag wapas nahi**: undo ke baad castling hamesha ke liye band, ya pawn double step nahi kar paata.
- **En passant target reset nahi**: do moves baad bhi en passant allowed.
- **Position `Piece` aur `Board` dono mein**: do sources of truth, undo mein out-of-sync.
- **Recursion**: castling ke liye `isAttacked`, jo opponent king ke `moves()` (castling ke saath) bulata hai. `attacks()` alag rakho.

## Quick recap

- `Piece` abstract: `attacks()` (check detection ke liye) aur `moves()` (pseudo-legal). Pawn aur King `moves()` override karte hain; sliders `slide()`, jumpers `step()` reuse karte hain.
- Legal move = pseudo-legal + make → "mera king attacked nahi" → unmake. Pins, discovered checks, en passant edge cases sab isi se.
- `Move` undo ka data rakhta hai (`pieceWasMoved`, `prevEnPassant`, `capturedAt`); `make/unmake` exact reverse.
- Castling: king + rook unmoved, beech khaali, king check mein nahi, guzarne wale squares safe. Promotion: chaar alag moves. En passant: target square sirf ek move ke liye.
- Status: opponent ke legal moves zero + check = CHECKMATE, zero + no check = STALEMATE.
- Board sirf `Game` ke lock ke andar; online mein ek turn ke liye ek hi request jeetegi.
- Naya piece = nayi subclass + enum constant; draw rules = counters aur position history.

::: card
@q Chess mein polymorphism kahan aur kaise use hua?
@a Abstract `Piece` ke `attacks()` aur `moves()` har subclass apne rule se deti hai. Sliders base class ke `slide(directions)` ko reuse karte hain, Knight/King `step(deltas)` ko. Pawn aur King `moves()` override karte hain (pushes/promotion/en passant, castling). Koi `switch (type)` nahi.
:::

::: card
@q `attacks()` aur `moves()` alag kyun rakhe?
@a Check detection ko sirf "kaunse squares pe hamla" chahiye. Pawn diagonal pe attack karta hai par seedha chalta hai, aur King ki castling attack nahi hai. Agar `isAttacked` `moves()` pe chalta toh castling → isAttacked → opponent king moves → castling... infinite recursion.
:::

::: card
@q "Move apne king ko check mein na chhode" kaise check karte ho?
@a Har pseudo-legal move ko board pe `make` karo, dekho apna king attacked hai ya nahi, phir `unmake`. Pins, discovered checks, king ka attacked square pe jaana aur en passant ke ajeeb cases sab ek general check se pakde jaate hain.
:::

::: card
@q Checkmate aur stalemate mein farak code mein?
@a Dono mein side-to-move ke legal moves zero hain. King abhi check mein hai toh CHECKMATE, nahi hai toh STALEMATE (draw).
:::

::: card
@q Castling legal hone ki shartein?
@a King aur us side ka rook kabhi nahi hile, beech ke squares khaali, king abhi check mein nahi, aur jin squares se king guzarta aur jahan pahunchta hai wo attacked nahi. Queen side pe b-file ka square khaali hona chahiye par attacked ho sakta hai.
:::

::: card
@q Promotion ko move generation mein kaise model kiya?
@a Pawn last rank pe pahunche toh ek nahi, chaar `Move` objects: Q, R, B, N. Input `e7e8n` se under-promotion chuni jaati hai, default queen. `make()` pawn ki jagah naya piece rakhta hai, `unmake()` pawn wapas.
:::

::: card
@q En passant ke liye board ko kya yaad rakhna padta hai?
@a Pichhle move mein pawn ne double step kiya ho toh beech wala square (`enPassantTarget`). Sirf agle ek move ke liye valid; koi bhi move use reset karta hai. Capture square `to` nahi, `(to.file, from.rank)` hai.
:::

::: card
@q Undo ke liye `Move` mein kya save karna padta hai?
@a Captured piece aur uska square, piece ka purana `moved` flag, purana en passant target, aur special flags (castling mein rook bhi wapas). `unmake` exact reverse; wahi `make/unmake` legal move filter bhi use karta hai.
:::

::: card
@q Piece ki position `Piece` class mein kyun nahi?
@a Board grid hi single source of truth hai. Dono jagah rakhte toh har move aur undo pe do jagah update karna padta, aur ek bhool se board aur piece alag position bolte.
:::

::: card
@q Chess game ko thread-safe kaise banaya, aur reads ko bhi lock kyun chahiye?
@a `Game` ke public methods synchronized hain. Legal moves ginna bhi board pe temporary `make/unmake` karta hai, toh bina lock ke ek reader doosre thread ko aadha badla board dikha sakta hai. Spectators ke liye har move ke baad immutable snapshot publish karo.
:::

::: card
@q Naya fairy piece (Archbishop = Bishop + Knight) add karna ho toh kya badlega?
@a Nayi subclass jo `attacks()` mein `slide(DIAG)` aur `step(JUMPS)` jode, `PieceType` mein ek constant, `Piece.of()` mein ek case. Legality, check, undo sab unchanged, kyunki wo polymorphic methods pe chalte hain.
:::

::: card
@q Threefold repetition kaise detect karoge?
@a Har move ke baad position key (pieces + side to move + castling rights + en passant square) banao, FEN-jaisi string ya Zobrist hash, aur `Map<key, count>` mein gino. Count 3 → draw claim. Undo pe count ghatao.
:::

::: quiz
@q Fool's mate (1. f3 e5 2. g4 Qh4#) mein white ke paas legal moves kitne hain?
@options
- 1, king f2 pe ja sakta hai
- 0, aur king check mein hai, isliye checkmate
- 0, par king check mein nahi, isliye stalemate
- 2, g3 pe pawn block kar sakta hai
@answer 2
@explain Queen h4 se e1 pe diagonal check hai. f2 attacked hai, baaki king squares apne pieces se bhare, beech mein koi piece nahi aa sakta aur queen ko koi capture nahi kar sakta. Legal moves zero + check = checkmate.
:::

::: quiz
@q Pawn e5 pe hai (white). Check detection ke liye ye pawn kaunse squares attack karta hai?
@options
- e6
- e6 aur e7
- d6 aur f6
- d6, e6, f6
@answer 3
@explain Pawn sirf diagonal aage attack karta hai. Seedha aage chalta hai par capture nahi karta, isliye `attacks()` aur `moves()` pawn ke liye alag hain.
:::

::: quiz
@q White ka king e1, bishop e2, black rook e8. White `e2d3` khelta hai. Hamara engine kya kahega?
@options
- Legal, bishop diagonal pe chal sakta hai
- "would leave the king in check", kyunki bishop pinned hai
- "not a legal bishop move"
- Check de dega black ko
@answer 2
@explain Bishop ke rule se move pseudo-legal hai, par make karne ke baad e-file khulti hai aur rook e1 ko attack karta hai. Legal filter use reject karta hai, aur message batata hai ki masla king safety ka hai.
:::

::: quiz
@q Castling ke liye kaunsi condition zaroori NAHI hai?
@options
- King pehle kabhi nahi hila
- King abhi check mein nahi
- Queen-side castling mein b1 square attacked na ho
- Jin squares se king guzarta hai wo attacked na hon
@answer 3
@explain Queen-side mein king e1 → c1 jaata hai, d1 aur c1 se guzarta hai. b1 sirf khaali hona chahiye (rook wahan se guzarta hai); attacked ho toh bhi castling legal hai.
:::

::: quiz
@q Undo ke baad castling hamesha ke liye band ho gayi, jabki king ne castling se pehle kabhi move nahi kiya tha. Sabse likely bug?
@options
- `unmake` mein piece ka purana `moved` flag restore nahi kiya
- En passant target reset nahi hua
- `Position` record immutable hai
- Board ka grid 8x8 nahi
@answer 1
@explain `make` king aur rook ka `moved = true` karta hai. Undo mein purana flag (`pieceWasMoved`) wapas na lagaya toh engine sochta hai king hil chuka hai.
:::

::: quiz
@q Pawn a7 pe, white ka sirf king e1 aur ye pawn, black king h8. White ke kitne legal moves hain?
@options
- 6
- 9
- 5
- 8
@answer 2
@explain King e1 ke 5 squares (d1, d2, e2, f2, f1) aur pawn ke a8 pe chaar promotion moves (Q, R, B, N) = 9.
:::

::: quiz
@q `isAttacked()` ko pieces ke `moves()` pe chalaane se kya problem aati?
@options
- Kuch nahi, bas thoda slow
- King ka `moves()` castling ke liye `isAttacked()` bulata hai, jo opponent king ke `moves()` bulata, jo phir `isAttacked()`... infinite recursion, aur pawn ke seedhe moves galti se "attack" gine jaate
- Knight ke moves galat aate
- Promotion kaam nahi karta
@answer 2
@explain Isliye `attacks()` alag hai: usme castling nahi aur pawn ke sirf diagonal squares hain. Check detection hamesha `attacks()` pe chalta hai.
:::

::: quiz
@q Online game mein White ke do clients ek saath `a2a3` aur `h2h3` bhejte hain. `move()` synchronized hai. Kya hoga?
@options
- Dono moves lag jaayenge
- Ek move lagega, doosra "it is BLACK's turn" se reject
- Dono reject
- Board corrupt ho jaayega
@answer 2
@explain Turn check, validation, make aur turn change ek hi lock ke andar hain. Pehla move turn BLACK kar deta hai, doosre ko wahi milta hai.
:::
