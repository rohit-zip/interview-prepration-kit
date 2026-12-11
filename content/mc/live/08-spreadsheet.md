# Live feature: Spreadsheet with Formulas

"Excel jaisa kuch bana do" live rounds ka ek favourite hai, kyunki ek hi problem mein chaar alag skills test ho jaati hain: string parsing (A1, AA3), ek chhota recursive-descent parser, ek dependency graph jisko topological order mein chalana hai, aur cycle detection. Har level chhota dikhta hai, par har level ke andar ek classic bug chhupa hai: column letters ka "base 26" jo asal mein base 26 nahi hai, `2-3-4` ka galat associativity, diamond dependency mein ek cell ka do baar recompute, aur cycle jo pakda hi nahi gaya. Round kaise chalta hai, wo [mc-03](#/topic/mc-03) mein hai; custom exceptions aur records [mc-02](#/topic/mc-02) mein, aur sealed types + pattern-matching `switch` [java-13](#/topic/java-13) mein. Yahan ek hi `Sheet` Level 1 se Level 4 tak badhega, aur har level pe dikhayenge ki pichhla code kaise bacha raha.

## Problem

::: interview
"Ek chhota spreadsheet engine banao. Cells ke address A1, B12, AA3 jaise hote hain. Kisi cell mein number ya text daal sako, uski value padh sako, aur ek chhota region grid ki tarah print ho jaaye."
:::

Bas itna. Formulas ka naam bhi nahi liya, par interviewer ke dimaag mein Level 2 (formulas), Level 3 (dependants recalculate) aur Level 4 (cycles, autofill) pehle se hain. Vague cheezein tumhe poochni hain: kitne columns, galat address pe kya, "12d" number hai ya text, value `double` ho ya `BigDecimal`. Level 1 10–15 minute mein chala ke dikhao, kyunki asli kaam Level 2 se shuru hota hai.

Ek 60 minute ke round ka rough budget:

| Minute | Kya karna hai |
|---|---|
| 0–5 | Clarifying questions, assumptions bol ke likh do |
| 5–15 | Level 1: `CellRef` parse, `Sheet` (sparse map), grid print |
| 15–32 | Level 2: grammar bolo, parser + evaluator, error values |
| 32–46 | Level 3: dependency graph, topological recompute |
| 46–57 | Level 4: cycle check pehle, autofill jitna ho sake |
| 57–60 | Kya bacha, recalculation cost, scale pe kya badlega |

45 minute ho toh Level 3 tak pahunchna achha result hai. Agar Level 3 aadha reh jaaye, toh cycle detection ko kam se kam bol ke samjhao (Level 4 ka pehla hissa), kyunki "cycle ka kya karoge?" ye sawaal almost hamesha aata hai.

## Clarifying questions

Pehle 3–5 minute sawaal. Jahan interviewer bole "tum decide karo", wahan assumption bol ke code ke upar comment mein likh do.

| Sawaal | Hum kya assume kar rahe hain |
|---|---|
| Kitne columns aur rows? | Excel jaisa: A se XFD (16,384 columns), 1,048,576 rows. Address case-insensitive (`a1` = `A1`), leading zero (`A01`) galat. |
| Galat address pe kya? | `InvalidCellRefException`, message ke saath. Chupke se ignore nahi. |
| Value ka type? | `double`, display 15 significant digits tak round karke. Interviewer "ye ledger hai, paisa exact chahiye" bole toh `BigDecimal` (neeche discussion). |
| "12d", "1e3", "NaN" number hain? | Nahi: strict regex `-?\d+(\.\d+)?`, baaki sab text. `'007` (apostrophe) zabardasti text. |
| Formula mein khaali cell? | 0. Par SUM/MIN/MAX ke range mein khaali aur text cells skip hote hain. |
| Arithmetic mein text? | `#VALUE!`. `"5"` ko number mein auto-convert nahi karte. |
| Galti exception hai ya value? | Formula ka text galat (`=A1+`): set pe hi reject, cell purana rehta hai. Calculation ki galti (`#DIV/0!`): value hai, aage dependants tak bahti hai. |
| Concurrency? | Ek sheet ek aggregate: saare public methods `synchronized`. Multi-user editing scale section mein. |

::: tip
Saatwa sawaal sabse zaroori hai: "galti exception hai ya value?". Isse tumhara poora error design tay hota hai. Input galat hai toh caller ko turant pata chale (exception); data se nikla result galat hai toh wo sheet ka hissa hai (error value), jaise asli spreadsheet mein `#DIV/0!` dikhta hai aur baaki sheet chalti rehti hai.
:::

## Level 1: addresses, values, grid

::: interview
"Address parse karo: A1, B12, AA3. Galat address pe error. Cell mein number ya text set karo, value lo, aur 'A1 se D4' jaisa region grid mein print karo."
:::

### Design

- `CellRef` ek `record (col, row)`: column 0-based (A = 0), row 1-based (jaisa sheet pe dikhta hai). `parse("aa3")` aur `toString()` dono yahin. Compact constructor bounds check karta hai, isliye galat `CellRef` ban hi nahi sakta. `Comparable` row-major (A1, B1, C1, A2 ...): aage jahan bhi cells print ya iterate honge, order deterministic rahega.
- `Value` ek **sealed interface**: `Num`, `Text`, `Empty`. Level 2 mein `Err` judega, aur tab compiler khud batayega ki kis `switch` mein naya case chahiye. Sealed type ka yahi fayda hai ([java-13](#/topic/java-13)).
- `Cell(raw, value)`: `raw` wahi jo user ne type kiya. Level 2 mein formula ka text dikhane ke liye, aur Level 4 mein autofill ke liye isi ki zaroorat padegi.
- `Sheet` ke andar `Map<CellRef, Cell>`, 2D array nahi. 16,384 × 1,048,576 = 17 billion cells; array mein ye socha bhi nahi ja sakta. Map sparse hai: sirf bhare hue cells jagah lete hain.
- `Fmt`: number dikhane ka ek hi rule, ek hi jagah.

### Column letters: base 26 jo base 26 nahi hai

Columns `A..Z, AA..AZ, BA..` hain. Isme **zero digit nahi hai** (A = 1, Z = 26), isliye ye "bijective base 26" hai. Normal base 26 maan ke `A = 0` rakho toh `AA` aur `A` dono 0 ban jaate hain. Sahi tarika:

- Letters → index: `n = n * 26 + (c - 'A' + 1)` har letter pe, end mein `n - 1`.
- Index → letters: `n = index + 1`; jab tak `n > 0`: digit `(n - 1) % 26`, phir `n = (n - 1) / 26`. Ye `- 1` hi trick hai.

| Letters | Index | Kyun |
|---|---|---|
| A | 0 | 1 − 1 |
| Z | 25 | 26 − 1 |
| AA | 26 | 1·26 + 1 − 1 |
| AZ | 51 | 1·26 + 26 − 1 |
| BA | 52 | 2·26 + 1 − 1 |
| ZZ | 701 | 26·26 + 26 − 1 |
| AAA | 702 | 1·676 + 1·26 + 1 − 1 |
| XFD | 16383 | aakhri column |

Demo saare 16,384 columns ka round trip check karta hai. Interview mein bhi aisa hi ek loop likh do; 3 line ka hai aur off-by-one wale bug ko turant pakadta hai.

### `double` ya `BigDecimal`?

Spreadsheets classically IEEE 754 `double` use karte hain, aur hum bhi wahi lenge:

- Formulas mein division, average, percentages aate hain. `BigDecimal` mein har division pe `MathContext` aur rounding decide karni padti hai (`1/3` exact hai hi nahi), jo engine ko bhaari bana deta hai.
- `double` fast hai aur `Math.min/max` jaise saare tools seedhe kaam karte hain.
- Problem sirf **dikhane** mein hai: `0.1 + 0.2` andar `0.30000000000000004` hai. Isliye `Fmt.num` value ko 15 significant digits tak round karke trailing zeros hata deta hai: `0.3`. Output deterministic, aur user wahi dekhta hai jo spreadsheet mein dekhne ka aadi hai.

Trade-off khud bolo: "Agar ye invoice ya ledger sheet hai jahan paisa paise tak exact chahiye, toh `Num` ke andar `BigDecimal` rakhenge. Value sealed type ke peeche hai, isliye badlav `Num`, `Fmt` aur arithmetic tak simit rahega." Paise ke liye `BigDecimal` kyun, wo [mc-02](#/topic/mc-02) mein hai.

### Code

```java run
import java.math.BigDecimal;
import java.math.MathContext;
import java.math.RoundingMode;
import java.util.*;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

public class Main {

    static final class InvalidCellRefException extends RuntimeException {
        InvalidCellRefException(String message) { super(message); }
    }

    /** A cell address. col is 0-based (A = 0), row is 1-based, as the sheet shows it. */
    record CellRef(int col, int row) implements Comparable<CellRef> {
        static final int MAX_COLS = 16_384;      // A .. XFD
        static final int MAX_ROWS = 1_048_576;
        private static final Pattern A1 = Pattern.compile("([A-Z]{1,3})([1-9][0-9]{0,6})");

        CellRef {
            if (col < 0 || col >= MAX_COLS) throw new InvalidCellRefException("Column index out of range: " + col);
            if (row < 1 || row > MAX_ROWS) throw new InvalidCellRefException("Row out of range: " + row);
        }

        static CellRef parse(String text) {
            if (text == null) throw new InvalidCellRefException("Cell address is null");
            Matcher m = A1.matcher(text.trim().toUpperCase(Locale.ROOT));
            if (!m.matches()) throw new InvalidCellRefException("Not a cell address: '" + text + "'");
            int col = columnIndex(m.group(1));
            int row = Integer.parseInt(m.group(2));
            if (col >= MAX_COLS) throw new InvalidCellRefException("Column " + m.group(1) + " is beyond XFD");
            if (row > MAX_ROWS) throw new InvalidCellRefException("Row " + row + " is beyond " + MAX_ROWS);
            return new CellRef(col, row);
        }

        /** Bijective base 26: there is no zero digit. A = 0, Z = 25, AA = 26, AZ = 51, BA = 52. */
        static int columnIndex(String letters) {
            int n = 0;
            for (char c : letters.toCharArray()) n = n * 26 + (c - 'A' + 1);
            return n - 1;
        }

        static String columnName(int index) {
            StringBuilder sb = new StringBuilder();
            for (int n = index + 1; n > 0; n = (n - 1) / 26) sb.append((char) ('A' + (n - 1) % 26));
            return sb.reverse().toString();
        }

        /** Row-major order: A1, B1, C1, A2 ... Used wherever we print or iterate cells. */
        @Override public int compareTo(CellRef o) {
            return row != o.row ? Integer.compare(row, o.row) : Integer.compare(col, o.col);
        }

        @Override public String toString() { return columnName(col) + row; }
    }

    /** What a cell holds after evaluation. Level 1: a number, some text, or nothing. */
    sealed interface Value {}
    record Num(double value) implements Value {}
    record Text(String value) implements Value {}
    record Empty() implements Value {}

    static final Value EMPTY = new Empty();

    /** raw = exactly what the user typed; value = what the sheet shows. */
    record Cell(String raw, Value value) {}

    /** Display rules live in one place, so every level prints numbers the same way. */
    static final class Fmt {
        private static final MathContext SHOWN = new MathContext(15, RoundingMode.HALF_UP);

        static String num(double d) {
            return new BigDecimal(d).round(SHOWN).stripTrailingZeros().toPlainString();
        }

        static String show(Value v) {
            return switch (v) {
                case Num n -> num(n.value());
                case Text t -> t.value();
                case Empty e -> "";
            };
        }
    }

    static final class Sheet {
        private static final Pattern NUMBER = Pattern.compile("-?\\d+(\\.\\d+)?");
        private final Map<CellRef, Cell> cells = new HashMap<>();   // sparse: only non-empty cells

        synchronized void set(String address, String input) {
            CellRef ref = CellRef.parse(address);
            if (input == null || input.isEmpty()) { cells.remove(ref); return; }
            cells.put(ref, new Cell(input, literal(input)));
        }

        /** Strict number syntax. A leading apostrophe forces text, as in real spreadsheets. */
        static Value literal(String input) {
            if (input.startsWith("'")) return new Text(input.substring(1));
            String t = input.trim();
            if (NUMBER.matcher(t).matches()) return new Num(Double.parseDouble(t));
            return new Text(input);
        }

        synchronized Value get(String address) { return valueOf(CellRef.parse(address)); }

        private Value valueOf(CellRef ref) {
            Cell c = cells.get(ref);
            return c == null ? EMPTY : c.value();
        }

        synchronized String show(String address) { return Fmt.show(get(address)); }

        synchronized int size() { return cells.size(); }

        /** Prints the rectangle from..to as a text grid: numbers right-aligned, text left-aligned. */
        synchronized String render(String from, String to) {
            CellRef a = CellRef.parse(from), b = CellRef.parse(to);
            StringJoiner lines = new StringJoiner("\n");
            StringBuilder line = new StringBuilder("  ");
            for (int c = a.col(); c <= b.col(); c++) line.append(String.format(" | %-8s", CellRef.columnName(c)));
            lines.add(line.toString().stripTrailing());
            for (int r = a.row(); r <= b.row(); r++) {
                line = new StringBuilder(String.format("%2d", r));
                for (int c = a.col(); c <= b.col(); c++) {
                    Value v = valueOf(new CellRef(c, r));
                    line.append(String.format(v instanceof Num ? " | %8s" : " | %-8s", Fmt.show(v)));
                }
                lines.add(line.toString().stripTrailing());
            }
            return lines.toString();
        }
    }

    static void expectError(String name, Runnable action) {
        try {
            action.run();
            System.out.println(name + ": no error (unexpected)");
        } catch (RuntimeException e) {
            System.out.println(name + ": " + e.getClass().getSimpleName() + " - " + e.getMessage());
        }
    }

    public static void main(String[] args) {
        System.out.println("== Column letters <-> index ==");
        StringJoiner cols = new StringJoiner(", ");
        for (String s : List.of("A", "Z", "AA", "AZ", "BA", "ZZ", "AAA", "XFD")) cols.add(s + "=" + CellRef.columnIndex(s));
        System.out.println(cols);
        boolean roundTrip = true;
        for (int i = 0; i < CellRef.MAX_COLS; i++) roundTrip &= CellRef.columnIndex(CellRef.columnName(i)) == i;
        System.out.println("round trip for all " + CellRef.MAX_COLS + " columns: " + roundTrip);

        System.out.println("== Address parsing ==");
        for (String s : List.of("a1", " b12 ", "AA3", "XFD1048576")) System.out.println("'" + s + "' -> " + CellRef.parse(s));
        for (String s : List.of("A0", "1A", "A", "A1B", "A01", "XFE1", "A1048577", "")) expectError("'" + s + "'", () -> CellRef.parse(s));
        expectError("null", () -> CellRef.parse(null));

        System.out.println("== Values ==");
        Sheet sheet = new Sheet();
        sheet.set("A1", "Item");     sheet.set("B1", "Qty");  sheet.set("C1", "Price");
        sheet.set("A2", "Pen");      sheet.set("B2", "10");   sheet.set("C2", "2.5");
        sheet.set("A3", "Notebook"); sheet.set("B3", "3");    sheet.set("C3", "45.00");
        sheet.set("A4", "'007");     sheet.set("B4", "12d");  sheet.set("C4", "-0.75");
        sheet.set("D2", "NaN");
        System.out.println(sheet.render("A1", "D4"));
        System.out.println("B2 " + sheet.get("B2") + ", B4 " + sheet.get("B4") + ", A4 " + sheet.get("A4") + ", E9 " + sheet.get("E9"));
        sheet.set("D2", "");
        System.out.println("after clearing D2: '" + sheet.show("D2") + "', non-empty cells = " + sheet.size());
        expectError("set ZZZZ1", () -> sheet.set("ZZZZ1", "5"));

        System.out.println("== Number formatting ==");
        double sum = 0.1 + 0.2;
        System.out.println("0.1 + 0.2 raw double = " + sum + ", shown = " + Fmt.num(sum));
        System.out.println("1 / 3 shown = " + Fmt.num(1.0 / 3) + ", 2 / 3 shown = " + Fmt.num(2.0 / 3));
        System.out.println("45.00 shown = " + Fmt.num(45.00) + ", 1e20 shown = " + Fmt.num(1e20));
    }
}
```

```output
== Column letters <-> index ==
A=0, Z=25, AA=26, AZ=51, BA=52, ZZ=701, AAA=702, XFD=16383
round trip for all 16384 columns: true
== Address parsing ==
'a1' -> A1
' b12 ' -> B12
'AA3' -> AA3
'XFD1048576' -> XFD1048576
'A0': InvalidCellRefException - Not a cell address: 'A0'
'1A': InvalidCellRefException - Not a cell address: '1A'
'A': InvalidCellRefException - Not a cell address: 'A'
'A1B': InvalidCellRefException - Not a cell address: 'A1B'
'A01': InvalidCellRefException - Not a cell address: 'A01'
'XFE1': InvalidCellRefException - Column XFE is beyond XFD
'A1048577': InvalidCellRefException - Row 1048577 is beyond 1048576
'': InvalidCellRefException - Not a cell address: ''
null: InvalidCellRefException - Cell address is null
== Values ==
   | A        | B        | C        | D
 1 | Item     | Qty      | Price    |
 2 | Pen      |       10 |      2.5 | NaN
 3 | Notebook |        3 |       45 |
 4 | 007      | 12d      |    -0.75 |
B2 Num[value=10.0], B4 Text[value=12d], A4 Text[value=007], E9 Empty[]
after clearing D2: '', non-empty cells = 12
set ZZZZ1: InvalidCellRefException - Not a cell address: 'ZZZZ1'
== Number formatting ==
0.1 + 0.2 raw double = 0.30000000000000004, shown = 0.3
1 / 3 shown = 0.333333333333333, 2 / 3 shown = 0.666666666666667
45.00 shown = 45, 1e20 shown = 100000000000000000000
```

### Walkthrough

- `XFD1048576` sabse aakhri valid cell hai; `XFE1` aur `A1048577` ek-ek kadam bahar hain, aur message batata hai kya galat hai.
- `A01` reject: regex `[1-9][0-9]*` leading zero nahi maanta. Ye ek decision hai; jo bhi lo, bolo.
- `B4 = "12d"` text raha. `Double.parseDouble("12d")` isko 12.0 bana deta, aur `"NaN"`, `"Infinity"`, `"0x1p3"` bhi number ban jaate. Isliye strict regex.
- `'007` ka apostrophe hat gaya aur value text `007` hai, number 7 nahi.
- Grid mein numbers right-aligned, text left-aligned. `45.00` ka display `45` hai, kyunki raw text alag se `Cell.raw` mein bacha hai.
- `D2` clear karne pe map se entry hat gayi (12 cells bache). Khaali cell ka matlab "map mein nahi", `Cell("")` nahi.

::: warn
Do classic bugs: (1) column letters ko normal base 26 maan lena, jisse `Z` ke baad `BA` aa jaata hai ya `AA` = `A` ho jaata hai; (2) number check ke liye `try { Double.parseDouble(s) } catch` likhna, jo `"NaN"`, `"Infinity"`, `"1e3"` aur `"12d"` sab ko number maan leta hai.
:::

## Level 2: formulas with references

::: interview
"Ab cells mein formulas bhi aa sakte hain: `=A1+B2*2`, `=(A1-B1)/2`, `=SUM(A1:A3)`. Khaali cell 0 maana jaayega. Text pe arithmetic ho toh cell mein `#VALUE!`, zero se divide ho toh `#DIV/0!`."
:::

### Kya badla aur kyun

1. **`Value` mein `Err(code)` juda.** `Fmt.show` ka `switch` turant compile hona band ho gaya jab tak `Err` ka case nahi likha: sealed interface ne kaam kar diya. Error ek **value** hai: `E3 = #DIV/0!` hai toh `E4 = E3 + 1` bhi `#DIV/0!` hai, koi exception nahi udta, aur baaki sheet chalti rehti hai.
2. **Formula ka AST**: ek aur sealed interface `Expr`, uske records `Lit`, `Ref`, `Neg`, `BinOp`, `Call`, `Range`. Formula ek baar parse hota hai (set pe), aur evaluation tree pe hota hai, string pe nahi. Tree mein node ke andar node: ye Composite pattern hai ([lld-08](#/topic/lld-08)).
3. **`Parser`**: recursive descent, har grammar rule ek method. Precedence nesting se aata hai, koi precedence table nahi.
4. **`Evaluator`**: ek pure function `eval(Expr, Function<CellRef, Value> read)`. Isko pata hi nahi ki cells kahan rakhe hain; bas "cell padhne ka tarika" milta hai. Level 3 mein yahi seam kaam aayega.
5. **`Sheet.set`** pehle parse karta hai, phir map mein likhta hai. Parse fail hua toh cell purana hi rehta hai. `valueOf` ab formula ho toh evaluate karta hai (har read pe).

Kya nahi badla: `CellRef`, `Fmt.num`, `render` (wo `valueOf` se padhta hai, toh formula cells apne aap evaluate hokar dikhte hain), `literal`. Level 1 mein `get` ko `valueOf` ke through route kiya tha; Level 2 mein sirf `valueOf` ka body badla.

### Grammar

```java nocheck
// expression := term (('+' | '-') term)*            lowest precedence, left-associative
// term       := factor (('*' | '/') factor)*
// factor     := '-' factor | number | cell | function | '(' expression ')'
// function   := NAME '(' argument (',' argument)* ')'
// argument   := cell ':' cell | expression           a range is only legal here
private Expr expression() {
    Expr left = term();
    while (true) {
        if (accept('+')) left = new BinOp('+', left, term());       // loop, not recursion:
        else if (accept('-')) left = new BinOp('-', left, term());  // 2-3-4 = (2-3)-4
        else return left;
    }
}
```

`*` ko `+` se zyada mazboot banane ke liye `term` ko `expression` ke andar call karo: `A1+B2*2` mein `B2*2` pehle ek `term` ban jaata hai. Associativity loop se aati hai: `expression := term ('-' expression)?` jaisa recursive rule likha toh `2-3-4` = `2-(3-4)` = 3 ho jaayega, jabki sahi jawab -5 hai.

Errors ke rules:

| Situation | Result |
|---|---|
| Koi operand `Err` hai | Wahi error (left pehle) |
| Operand `Text` hai (`=E1*2`) | `#VALUE!` |
| `x / 0` | `#DIV/0!` |
| Result infinite (overflow) | `#NUM!` |
| Bare reference text pe (`=E1`) | Text hi dikhao, arithmetic nahi hua |
| SUM/MIN/MAX mein referenced text ya khaali cell | Skip; koi number nahi toh 0 |
| SUM/MIN/MAX ke kisi input mein `Err` | Wahi error |

```java run
import java.math.BigDecimal;
import java.math.MathContext;
import java.math.RoundingMode;
import java.util.*;
import java.util.function.Function;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

public class Main {

    static final class InvalidCellRefException extends RuntimeException {
        InvalidCellRefException(String message) { super(message); }
    }

    /** Bad formula text. Thrown at set time, so the cell keeps its old content. */
    static final class FormulaException extends RuntimeException {
        FormulaException(String message) { super(message); }
    }

    record CellRef(int col, int row) implements Comparable<CellRef> {
        static final int MAX_COLS = 16_384;      // A .. XFD
        static final int MAX_ROWS = 1_048_576;
        private static final Pattern A1 = Pattern.compile("([A-Z]{1,3})([1-9][0-9]{0,6})");

        CellRef {
            if (col < 0 || col >= MAX_COLS) throw new InvalidCellRefException("Column index out of range: " + col);
            if (row < 1 || row > MAX_ROWS) throw new InvalidCellRefException("Row out of range: " + row);
        }

        static CellRef parse(String text) {
            if (text == null) throw new InvalidCellRefException("Cell address is null");
            Matcher m = A1.matcher(text.trim().toUpperCase(Locale.ROOT));
            if (!m.matches()) throw new InvalidCellRefException("Not a cell address: '" + text + "'");
            int col = columnIndex(m.group(1));
            int row = Integer.parseInt(m.group(2));
            if (col >= MAX_COLS) throw new InvalidCellRefException("Column " + m.group(1) + " is beyond XFD");
            if (row > MAX_ROWS) throw new InvalidCellRefException("Row " + row + " is beyond " + MAX_ROWS);
            return new CellRef(col, row);
        }

        static int columnIndex(String letters) {
            int n = 0;
            for (char c : letters.toCharArray()) n = n * 26 + (c - 'A' + 1);
            return n - 1;
        }

        static String columnName(int index) {
            StringBuilder sb = new StringBuilder();
            for (int n = index + 1; n > 0; n = (n - 1) / 26) sb.append((char) ('A' + (n - 1) % 26));
            return sb.reverse().toString();
        }

        @Override public int compareTo(CellRef o) {
            return row != o.row ? Integer.compare(row, o.row) : Integer.compare(col, o.col);
        }

        @Override public String toString() { return columnName(col) + row; }
    }

    // ---- values: Level 2 adds Err. An error is a value that flows through formulas, not an exception ----
    sealed interface Value {}
    record Num(double value) implements Value {}
    record Text(String value) implements Value {}
    record Empty() implements Value {}
    record Err(String code) implements Value {}

    static final Value EMPTY = new Empty();
    static final Value ZERO = new Num(0);
    static final Value VALUE_ERR = new Err("#VALUE!");
    static final Value DIV_ZERO = new Err("#DIV/0!");
    static final Value NUM_ERR = new Err("#NUM!");

    // ---- the formula AST ----
    sealed interface Expr {}
    record Lit(double value) implements Expr {}
    record Ref(CellRef cell) implements Expr {}
    record Neg(Expr operand) implements Expr {}
    record BinOp(char op, Expr left, Expr right) implements Expr {}
    record Call(String name, List<Expr> args) implements Expr {}
    record Range(CellRef from, CellRef to) implements Expr {
        /** Every cell in the rectangle, row-major. A3:A1 means the same as A1:A3. */
        List<CellRef> cells() {
            List<CellRef> out = new ArrayList<>();
            for (int r = Math.min(from.row(), to.row()); r <= Math.max(from.row(), to.row()); r++)
                for (int c = Math.min(from.col(), to.col()); c <= Math.max(from.col(), to.col()); c++)
                    out.add(new CellRef(c, r));
            return out;
        }
    }

    /** raw = what the user typed. Literal cells keep their value; formula cells keep the parsed AST. */
    record Cell(String raw, Expr formula, Value value) {}

    /**
     * Recursive descent, one method per grammar rule:
     *   expression := term (('+' | '-') term)*
     *   term       := factor (('*' | '/') factor)*
     *   factor     := '-' factor | number | cell | function | '(' expression ')'
     *   function   := NAME '(' argument (',' argument)* ')'      argument := cell ':' cell | expression
     */
    static final class Parser {
        private static final Set<String> FUNCTIONS = Set.of("SUM", "MIN", "MAX");
        private static final int MAX_RANGE_CELLS = 10_000;
        private final String src;
        private int pos;

        private Parser(String src) { this.src = src; }

        static Expr parse(String body) {
            Parser p = new Parser(body);
            p.skipSpaces();
            if (p.atEnd()) throw new FormulaException("Empty formula");
            Expr e = p.expression();
            p.skipSpaces();
            if (!p.atEnd() && p.peek() == ':') throw new FormulaException("A range like A1:A3 is only allowed inside SUM, MIN or MAX");
            if (!p.atEnd()) throw p.error("Unexpected '" + p.peek() + "'");
            return e;
        }

        private Expr expression() {
            Expr left = term();
            while (true) {
                skipSpaces();
                if (accept('+')) left = new BinOp('+', left, term());
                else if (accept('-')) left = new BinOp('-', left, term());
                else return left;
            }
        }

        private Expr term() {
            Expr left = factor();
            while (true) {
                skipSpaces();
                if (accept('*')) left = new BinOp('*', left, factor());
                else if (accept('/')) left = new BinOp('/', left, factor());
                else return left;
            }
        }

        private Expr factor() {
            skipSpaces();
            if (atEnd()) throw new FormulaException("Unexpected end of formula");
            if (accept('-')) return new Neg(factor());
            if (accept('(')) {
                Expr inner = expression();
                expect(')');
                return inner;
            }
            char c = peek();
            if (Character.isDigit(c)) return number();
            if (Character.isLetter(c)) return nameOrCell();
            throw error("Unexpected '" + c + "'");
        }

        private Expr number() {
            int start = pos;
            while (!atEnd() && Character.isDigit(peek())) pos++;
            if (accept('.')) {
                if (atEnd() || !Character.isDigit(peek())) throw error("Expected a digit after '.'");
                while (!atEnd() && Character.isDigit(peek())) pos++;
            }
            return new Lit(Double.parseDouble(src.substring(start, pos)));
        }

        private Expr nameOrCell() {
            int start = pos;
            while (!atEnd() && Character.isLetter(peek())) pos++;
            if (!atEnd() && peek() == '(') return call(src.substring(start, pos).toUpperCase(Locale.ROOT));
            pos = start;
            return new Ref(cell());
        }

        private CellRef cell() {
            int start = pos;
            while (!atEnd() && Character.isLetterOrDigit(peek())) pos++;
            if (start == pos) throw error("Expected a cell");
            try {
                return CellRef.parse(src.substring(start, pos));
            } catch (InvalidCellRefException e) {
                throw new FormulaException(e.getMessage());
            }
        }

        private Expr call(String name) {
            if (!FUNCTIONS.contains(name)) throw new FormulaException("Unknown function " + name);
            expect('(');
            skipSpaces();
            if (!atEnd() && peek() == ')') throw new FormulaException(name + " needs at least one argument");
            List<Expr> args = new ArrayList<>();
            do {
                args.add(argument());
                skipSpaces();
            } while (accept(','));
            expect(')');
            return new Call(name, List.copyOf(args));
        }

        private Expr argument() {
            Expr e = expression();
            skipSpaces();
            if (e instanceof Ref from && accept(':')) {
                skipSpaces();
                Range r = new Range(from.cell(), cell());
                long area = (long) (Math.abs(r.from().row() - r.to().row()) + 1) * (Math.abs(r.from().col() - r.to().col()) + 1);
                if (area > MAX_RANGE_CELLS) throw new FormulaException("Range too large: " + area + " cells");
                return r;
            }
            return e;
        }

        private void expect(char c) {
            skipSpaces();
            if (atEnd()) throw new FormulaException("Expected '" + c + "' but the formula ended");
            if (!accept(c)) throw error("Expected '" + c + "' but found '" + peek() + "'");
        }

        private boolean accept(char c) {
            if (!atEnd() && src.charAt(pos) == c) { pos++; return true; }
            return false;
        }

        private void skipSpaces() { while (!atEnd() && src.charAt(pos) == ' ') pos++; }
        private boolean atEnd() { return pos >= src.length(); }
        private char peek() { return src.charAt(pos); }

        /** Position counted in the full input, where 1 is the '='. */
        private FormulaException error(String message) { return new FormulaException(message + " at position " + (pos + 2)); }
    }

    /** Pure function of (AST, how to read a cell). It never touches the sheet directly. */
    static final class Evaluator {
        static Value eval(Expr e, Function<CellRef, Value> read) {
            return switch (e) {
                case Lit l -> new Num(l.value());
                case Ref r -> {
                    Value v = read.apply(r.cell());
                    yield v instanceof Empty ? ZERO : v;     // empty cell counts as 0
                }
                case Neg n -> arith('-', ZERO, eval(n.operand(), read));
                case BinOp b -> arith(b.op(), eval(b.left(), read), eval(b.right(), read));
                case Call c -> call(c, read);
                case Range r -> throw new IllegalStateException("Range outside a function: parser bug");
            };
        }

        static Value arith(char op, Value a, Value b) {
            if (a instanceof Err) return a;                  // the first error wins and flows on
            if (b instanceof Err) return b;
            if (!(a instanceof Num(double x)) || !(b instanceof Num(double y))) return VALUE_ERR;
            if (op == '/' && y == 0) return DIV_ZERO;
            double r = switch (op) {
                case '+' -> x + y;
                case '-' -> x - y;
                case '*' -> x * y;
                case '/' -> x / y;
                default -> throw new IllegalStateException("Unknown operator " + op);
            };
            return Double.isFinite(r) ? new Num(r) : NUM_ERR;
        }

        /** SUM/MIN/MAX: referenced text and empty cells are skipped; any error in the inputs is the result. */
        static Value call(Call c, Function<CellRef, Value> read) {
            List<Double> nums = new ArrayList<>();
            for (Expr arg : c.args()) {
                List<Value> values = switch (arg) {
                    case Range r -> r.cells().stream().map(read).toList();
                    case Ref r -> List.of(read.apply(r.cell()));
                    default -> List.of(eval(arg, read));
                };
                for (Value v : values) {
                    if (v instanceof Err) return v;
                    if (v instanceof Num(double d)) nums.add(d);
                }
            }
            if (nums.isEmpty()) return ZERO;
            double r = nums.get(0);
            for (int i = 1; i < nums.size(); i++) {
                double d = nums.get(i);
                r = switch (c.name()) {
                    case "SUM" -> r + d;
                    case "MIN" -> Math.min(r, d);
                    case "MAX" -> Math.max(r, d);
                    default -> throw new IllegalStateException("Unknown function " + c.name());
                };
            }
            return Double.isFinite(r) ? new Num(r) : NUM_ERR;
        }
    }

    static final class Fmt {
        private static final MathContext SHOWN = new MathContext(15, RoundingMode.HALF_UP);

        static String num(double d) {
            return new BigDecimal(d).round(SHOWN).stripTrailingZeros().toPlainString();
        }

        static String show(Value v) {
            return switch (v) {
                case Num n -> num(n.value());
                case Text t -> t.value();
                case Empty e -> "";
                case Err e -> e.code();
            };
        }
    }

    static final class Sheet {
        private static final Pattern NUMBER = Pattern.compile("-?\\d+(\\.\\d+)?");
        private final Map<CellRef, Cell> cells = new HashMap<>();
        private long evaluations;

        synchronized void set(String address, String input) {
            CellRef ref = CellRef.parse(address);
            if (input == null || input.isEmpty()) { cells.remove(ref); return; }
            if (input.startsWith("=")) {
                Expr formula = Parser.parse(input.substring(1));   // throws before anything changes
                cells.put(ref, new Cell(input, formula, null));
            } else {
                cells.put(ref, new Cell(input, null, literal(input)));
            }
        }

        static Value literal(String input) {
            if (input.startsWith("'")) return new Text(input.substring(1));
            String t = input.trim();
            if (NUMBER.matcher(t).matches()) return new Num(Double.parseDouble(t));
            return new Text(input);
        }

        synchronized Value get(String address) { return valueOf(CellRef.parse(address)); }

        synchronized String show(String address) { return Fmt.show(get(address)); }

        synchronized String raw(String address) {
            Cell c = cells.get(CellRef.parse(address));
            return c == null ? "" : c.raw();
        }

        synchronized long evaluations() { return evaluations; }

        /** Level 2: evaluate on every read. Always fresh, no cache, but a chain is re-evaluated each time. */
        private Value valueOf(CellRef ref) {
            Cell c = cells.get(ref);
            if (c == null) return EMPTY;
            if (c.formula() == null) return c.value();
            evaluations++;
            return Evaluator.eval(c.formula(), this::valueOf);
        }

        /** Prints the rectangle from..to as a text grid: numbers right-aligned, text left-aligned. */
        synchronized String render(String from, String to) {
            CellRef a = CellRef.parse(from), b = CellRef.parse(to);
            StringJoiner lines = new StringJoiner("\n");
            StringBuilder line = new StringBuilder("  ");
            for (int c = a.col(); c <= b.col(); c++) line.append(String.format(" | %-8s", CellRef.columnName(c)));
            lines.add(line.toString().stripTrailing());
            for (int r = a.row(); r <= b.row(); r++) {
                line = new StringBuilder(String.format("%2d", r));
                for (int c = a.col(); c <= b.col(); c++) {
                    Value v = valueOf(new CellRef(c, r));
                    line.append(String.format(v instanceof Num ? " | %8s" : " | %-8s", Fmt.show(v)));
                }
                lines.add(line.toString().stripTrailing());
            }
            return lines.toString();
        }
    }

    static void expectError(String name, Runnable action) {
        try {
            action.run();
            System.out.println(name + ": no error (unexpected)");
        } catch (RuntimeException e) {
            System.out.println(name + ": " + e.getClass().getSimpleName() + " - " + e.getMessage());
        }
    }

    public static void main(String[] args) {
        Sheet s = new Sheet();
        s.set("A1", "10");    s.set("A2", "20");  s.set("A3", "30.5");
        s.set("B1", "4");     s.set("B2", "3");
        s.set("D1", "0.1");   s.set("D2", "0.2");
        s.set("E1", "hello");

        System.out.println("== Parse tree ==");
        System.out.println("A1+B2*2   -> " + Parser.parse("A1+B2*2"));
        System.out.println("(A1-B1)/2 -> " + Parser.parse("(A1-B1)/2"));

        System.out.println("== Formulas ==");
        Map<String, String> formulas = new LinkedHashMap<>();
        formulas.put("C1", "=A1+B2*2");
        formulas.put("C2", "=(A1-B1)/2");
        formulas.put("C3", "=SUM(A1:A3)");
        formulas.put("C4", "= -A1 + 2*(B1-B2)");
        formulas.put("C5", "=MAX(A1:A3, B1*10)");
        formulas.put("C6", "=min(b2:a1)");
        formulas.put("C7", "=2-3-4");
        formulas.put("D3", "=D1+D2");
        formulas.put("E2", "=E1*2");
        formulas.put("E3", "=A1/(B1-4)");
        formulas.put("E4", "=E3+1");
        formulas.put("E5", "=SUM(A1:A3, E1)");
        formulas.put("E6", "=SUM(E1:E4)");
        formulas.put("F1", "=Z99+1");
        formulas.put("F2", "=E1");
        formulas.forEach(s::set);
        formulas.forEach((cell, f) -> System.out.printf("%-3s %-20s -> %s%n", cell, f, s.show(cell)));

        System.out.println("== Grid A1:F3 ==");
        System.out.println(s.render("A1", "F3"));

        System.out.println("== Bad formulas are rejected, the cell keeps its content ==");
        for (String bad : List.of("=A1+", "=2**3", "=SUM(A1:A3", "=FOO(A1)", "=A0+1", "=A1:A3", "=", "=SUM()", "=1.+2", "=SUM(A1:Z1000)"))
            expectError("C1 " + bad, () -> s.set("C1", bad));
        System.out.println("C1 is still " + s.raw("C1") + " -> " + s.show("C1"));

        System.out.println("== Reads are always fresh, but every read re-evaluates ==");
        s.set("B2", "5");
        System.out.println("B2 = 5 -> C1 = " + s.show("C1") + ", C4 = " + s.show("C4"));
        s.set("G1", "1");
        for (int r = 2; r <= 6; r++) s.set("G" + r, "=G" + (r - 1) + "*2");
        long before = s.evaluations();
        System.out.println("G6 = " + s.show("G6") + ", formulas evaluated for one read: " + (s.evaluations() - before));
    }
}
```

```output
== Parse tree ==
A1+B2*2   -> BinOp[op=+, left=Ref[cell=A1], right=BinOp[op=*, left=Ref[cell=B2], right=Lit[value=2.0]]]
(A1-B1)/2 -> BinOp[op=/, left=BinOp[op=-, left=Ref[cell=A1], right=Ref[cell=B1]], right=Lit[value=2.0]]
== Formulas ==
C1  =A1+B2*2             -> 16
C2  =(A1-B1)/2           -> 3
C3  =SUM(A1:A3)          -> 60.5
C4  = -A1 + 2*(B1-B2)    -> -8
C5  =MAX(A1:A3, B1*10)   -> 40
C6  =min(b2:a1)          -> 3
C7  =2-3-4               -> -5
D3  =D1+D2               -> 0.3
E2  =E1*2                -> #VALUE!
E3  =A1/(B1-4)           -> #DIV/0!
E4  =E3+1                -> #DIV/0!
E5  =SUM(A1:A3, E1)      -> 60.5
E6  =SUM(E1:E4)          -> #VALUE!
F1  =Z99+1               -> 1
F2  =E1                  -> hello
== Grid A1:F3 ==
   | A        | B        | C        | D        | E        | F
 1 |       10 |        4 |       16 |      0.1 | hello    |        1
 2 |       20 |        3 |        3 |      0.2 | #VALUE!  | hello
 3 |     30.5 |          |     60.5 |      0.3 | #DIV/0!  |
== Bad formulas are rejected, the cell keeps its content ==
C1 =A1+: FormulaException - Unexpected end of formula
C1 =2**3: FormulaException - Unexpected '*' at position 4
C1 =SUM(A1:A3: FormulaException - Expected ')' but the formula ended
C1 =FOO(A1): FormulaException - Unknown function FOO
C1 =A0+1: FormulaException - Not a cell address: 'A0'
C1 =A1:A3: FormulaException - A range like A1:A3 is only allowed inside SUM, MIN or MAX
C1 =: FormulaException - Empty formula
C1 =SUM(): FormulaException - SUM needs at least one argument
C1 =1.+2: FormulaException - Expected a digit after '.' at position 4
C1 =SUM(A1:Z1000): FormulaException - Range too large: 26000 cells
C1 is still =A1+B2*2 -> 16
== Reads are always fresh, but every read re-evaluates ==
B2 = 5 -> C1 = 20, C4 = -12
G6 = 32, formulas evaluated for one read: 5
```

### Walkthrough

- Parse tree mein `A1+B2*2` ka root `+` hai aur `*` uska right child: precedence sahi. `(A1-B1)/2` mein brackets ne `-` ko neeche dhakel diya.
- `C4 = -A1 + 2*(B1-B2)` = −10 + 2·1 = −8. Unary minus `factor` mein hai, isliye `2*-3` jaisi cheezein bhi chalti hain.
- `C6 = min(b2:a1)`: lowercase aur ulta range dono theek; `Range.cells()` min/max se normalize karta hai. A1, B1, A2, B2 = 10, 4, 20, 3, toh 3.
- `C7 = 2-3-4 = -5`: left-associative.
- `D3 = D1+D2` andar `0.30000000000000004` hai, dikhta `0.3` hai.
- `E5 = SUM(A1:A3, E1)` = 60.5: referenced text skip hua. Par `E6 = SUM(E1:E4)` mein `E2` ka `#VALUE!` hai, toh pura result `#VALUE!`.
- `F1 = Z99+1` = 1 (khaali = 0), `F2 = E1` = `hello` (bare reference).
- Galat formulas ke messages position batate hain (`=2**3` mein position 4 dusra `*` hai, `=` ko 1 gin ke). `=SUM(A1:Z1000)` 26,000 cells ka range hai, demo limit 10,000 hai; ye limit kyun, wo scale section mein.
- Aakhri line: `G6` padhne ke liye G2..G6, paanch formulas evaluate hue. Har read pe yahi kharcha, chahe kuch badla ho ya nahi. Level 3 isi ko theek karta hai.

::: warn
Is level pe `A1 = B1` aur `B1 = A1` set kar do toh `valueOf` ek-doosre ko recursively bulata rahega aur `StackOverflowError` aayega. Interview mein ye khud bolo: "Abhi cycle handle nahi ki, Level 4 mein set pe hi reject karunga." Chup rahoge toh interviewer yahi test chala dega.
:::

## Level 3: recalculate only the dependants

::: interview
"Sheet badi ho rahi hai, har read pe pura chain evaluate karna mehenga hai. Values cache karo. Jab ek cell badle, toh sirf wahi cells recompute hon jo us pe depend karte hain, sahi order mein, aur har cell sirf ek baar."
:::

### Kya badla aur kyun

1. **`Cell` mein `precedents` (ye formula kin cells ko padhta hai) aur cached `value` aaye.** Precedents parse ke turant baad AST se nikaale jaate hain (`precedentsOf`); range `H1:H3` teen alag cells ban jaata hai.
2. **Reverse edges: `dependents` map** (cell → wo cells jo isko padhte hain). Change hone pe neeche ki taraf jaana hai, isliye ye direction chahiye. Ye map **address** pe keyed hai, cell ke hone pe nahi: `G1 = SUM(H1:H3)` likhte hi H1, H2, H3 ke dependants mein G1 hai, chahe H2 abhi khaali ho.
3. **`set` ka flow**: parse (fail hua toh kuch nahi badla) → purane formula ke edges hatao → naye edges jodo → is cell ki value compute karo → dependants recalculate karo. Purane edges hatana bhool gaye toh `C1 = A1+10` ko `C1 = A2+10` karne ke baad bhi A1 badalne pe C1 recompute hoga.
4. **Recalculation do step mein**:
   - Changed cell ke saare transitive dependants iterative DFS se ikatthe karo (`affected`). Recursion nahi, kyunki 10,000 cells ki chain stack uda degi.
   - Us subgraph pe **Kahn's algorithm**: har affected cell ke kitne precedents abhi pending hain (`affected` ke andar wale). Pending 0 hai toh ready. Ready queue ek `PriorityQueue` (row-major) hai, taaki order deterministic print ho. Topological sort ki detail [dsa-19](#/topic/dsa-19) mein hai.
5. **`valueOf` ab sirf map lookup** hai. Read free, kaam write pe.

Kya nahi badla: `CellRef`, `Value`, AST records, `Parser`, `Evaluator`, `Fmt`, `render`. `Evaluator` ko bas alag `read` function mila: Level 2 mein wo recursively evaluate karta tha, ab cached value deta hai. Seam wahi, behaviour alag.

Naive tareeka "har dependant ko recompute karo aur uske dependants pe recurse karo" kyun galat hai, demo ki diamond se:

| Cell | Formula | Padhta hai | Isko padhte hain |
|---|---|---|---|
| A1 | 1 → 5 | | B1, C1 |
| B1 | `=A1*2` | A1 | D1 |
| C1 | `=A1+10` | A1 | D1 |
| D1 | `=B1+C1` | B1, C1 | E1 |
| E1 | `=D1/2` | D1 | |

Naive DFS: B1, **D1**, E1, C1, **D1**, E1. D1 aur E1 do-do baar, aur pehli baar D1 naya B1 aur **purana** C1 dekh ke galat value banata hai (ek "glitch"). Topological order (B1, C1, D1, E1) mein D1 tabhi chalta hai jab B1 aur C1 dono taaze hon: ek baar, sahi value ke saath.

```java run
import java.math.BigDecimal;
import java.math.MathContext;
import java.math.RoundingMode;
import java.util.*;
import java.util.function.Function;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

public class Main {

    static final class InvalidCellRefException extends RuntimeException {
        InvalidCellRefException(String message) { super(message); }
    }

    /** Bad formula text. Thrown at set time, so the cell keeps its old content. */
    static final class FormulaException extends RuntimeException {
        FormulaException(String message) { super(message); }
    }

    record CellRef(int col, int row) implements Comparable<CellRef> {
        static final int MAX_COLS = 16_384;      // A .. XFD
        static final int MAX_ROWS = 1_048_576;
        private static final Pattern A1 = Pattern.compile("([A-Z]{1,3})([1-9][0-9]{0,6})");

        CellRef {
            if (col < 0 || col >= MAX_COLS) throw new InvalidCellRefException("Column index out of range: " + col);
            if (row < 1 || row > MAX_ROWS) throw new InvalidCellRefException("Row out of range: " + row);
        }

        static CellRef parse(String text) {
            if (text == null) throw new InvalidCellRefException("Cell address is null");
            Matcher m = A1.matcher(text.trim().toUpperCase(Locale.ROOT));
            if (!m.matches()) throw new InvalidCellRefException("Not a cell address: '" + text + "'");
            int col = columnIndex(m.group(1));
            int row = Integer.parseInt(m.group(2));
            if (col >= MAX_COLS) throw new InvalidCellRefException("Column " + m.group(1) + " is beyond XFD");
            if (row > MAX_ROWS) throw new InvalidCellRefException("Row " + row + " is beyond " + MAX_ROWS);
            return new CellRef(col, row);
        }

        static int columnIndex(String letters) {
            int n = 0;
            for (char c : letters.toCharArray()) n = n * 26 + (c - 'A' + 1);
            return n - 1;
        }

        static String columnName(int index) {
            StringBuilder sb = new StringBuilder();
            for (int n = index + 1; n > 0; n = (n - 1) / 26) sb.append((char) ('A' + (n - 1) % 26));
            return sb.reverse().toString();
        }

        @Override public int compareTo(CellRef o) {
            return row != o.row ? Integer.compare(row, o.row) : Integer.compare(col, o.col);
        }

        @Override public String toString() { return columnName(col) + row; }
    }

    // ---- values: Level 2 adds Err. An error is a value that flows through formulas, not an exception ----
    sealed interface Value {}
    record Num(double value) implements Value {}
    record Text(String value) implements Value {}
    record Empty() implements Value {}
    record Err(String code) implements Value {}

    static final Value EMPTY = new Empty();
    static final Value ZERO = new Num(0);
    static final Value VALUE_ERR = new Err("#VALUE!");
    static final Value DIV_ZERO = new Err("#DIV/0!");
    static final Value NUM_ERR = new Err("#NUM!");

    // ---- the formula AST ----
    sealed interface Expr {}
    record Lit(double value) implements Expr {}
    record Ref(CellRef cell) implements Expr {}
    record Neg(Expr operand) implements Expr {}
    record BinOp(char op, Expr left, Expr right) implements Expr {}
    record Call(String name, List<Expr> args) implements Expr {}
    record Range(CellRef from, CellRef to) implements Expr {
        /** Every cell in the rectangle, row-major. A3:A1 means the same as A1:A3. */
        List<CellRef> cells() {
            List<CellRef> out = new ArrayList<>();
            for (int r = Math.min(from.row(), to.row()); r <= Math.max(from.row(), to.row()); r++)
                for (int c = Math.min(from.col(), to.col()); c <= Math.max(from.col(), to.col()); c++)
                    out.add(new CellRef(c, r));
            return out;
        }
    }

    /** Level 3: a formula cell also keeps what it reads (precedents) and its cached value. */
    record Cell(String raw, Expr formula, Set<CellRef> precedents, Value value) {}

    /**
     * Recursive descent, one method per grammar rule:
     *   expression := term (('+' | '-') term)*
     *   term       := factor (('*' | '/') factor)*
     *   factor     := '-' factor | number | cell | function | '(' expression ')'
     *   function   := NAME '(' argument (',' argument)* ')'      argument := cell ':' cell | expression
     */
    static final class Parser {
        private static final Set<String> FUNCTIONS = Set.of("SUM", "MIN", "MAX");
        private static final int MAX_RANGE_CELLS = 10_000;
        private final String src;
        private int pos;

        private Parser(String src) { this.src = src; }

        static Expr parse(String body) {
            Parser p = new Parser(body);
            p.skipSpaces();
            if (p.atEnd()) throw new FormulaException("Empty formula");
            Expr e = p.expression();
            p.skipSpaces();
            if (!p.atEnd() && p.peek() == ':') throw new FormulaException("A range like A1:A3 is only allowed inside SUM, MIN or MAX");
            if (!p.atEnd()) throw p.error("Unexpected '" + p.peek() + "'");
            return e;
        }

        private Expr expression() {
            Expr left = term();
            while (true) {
                skipSpaces();
                if (accept('+')) left = new BinOp('+', left, term());
                else if (accept('-')) left = new BinOp('-', left, term());
                else return left;
            }
        }

        private Expr term() {
            Expr left = factor();
            while (true) {
                skipSpaces();
                if (accept('*')) left = new BinOp('*', left, factor());
                else if (accept('/')) left = new BinOp('/', left, factor());
                else return left;
            }
        }

        private Expr factor() {
            skipSpaces();
            if (atEnd()) throw new FormulaException("Unexpected end of formula");
            if (accept('-')) return new Neg(factor());
            if (accept('(')) {
                Expr inner = expression();
                expect(')');
                return inner;
            }
            char c = peek();
            if (Character.isDigit(c)) return number();
            if (Character.isLetter(c)) return nameOrCell();
            throw error("Unexpected '" + c + "'");
        }

        private Expr number() {
            int start = pos;
            while (!atEnd() && Character.isDigit(peek())) pos++;
            if (accept('.')) {
                if (atEnd() || !Character.isDigit(peek())) throw error("Expected a digit after '.'");
                while (!atEnd() && Character.isDigit(peek())) pos++;
            }
            return new Lit(Double.parseDouble(src.substring(start, pos)));
        }

        private Expr nameOrCell() {
            int start = pos;
            while (!atEnd() && Character.isLetter(peek())) pos++;
            if (!atEnd() && peek() == '(') return call(src.substring(start, pos).toUpperCase(Locale.ROOT));
            pos = start;
            return new Ref(cell());
        }

        private CellRef cell() {
            int start = pos;
            while (!atEnd() && Character.isLetterOrDigit(peek())) pos++;
            if (start == pos) throw error("Expected a cell");
            try {
                return CellRef.parse(src.substring(start, pos));
            } catch (InvalidCellRefException e) {
                throw new FormulaException(e.getMessage());
            }
        }

        private Expr call(String name) {
            if (!FUNCTIONS.contains(name)) throw new FormulaException("Unknown function " + name);
            expect('(');
            skipSpaces();
            if (!atEnd() && peek() == ')') throw new FormulaException(name + " needs at least one argument");
            List<Expr> args = new ArrayList<>();
            do {
                args.add(argument());
                skipSpaces();
            } while (accept(','));
            expect(')');
            return new Call(name, List.copyOf(args));
        }

        private Expr argument() {
            Expr e = expression();
            skipSpaces();
            if (e instanceof Ref from && accept(':')) {
                skipSpaces();
                Range r = new Range(from.cell(), cell());
                long area = (long) (Math.abs(r.from().row() - r.to().row()) + 1) * (Math.abs(r.from().col() - r.to().col()) + 1);
                if (area > MAX_RANGE_CELLS) throw new FormulaException("Range too large: " + area + " cells");
                return r;
            }
            return e;
        }

        private void expect(char c) {
            skipSpaces();
            if (atEnd()) throw new FormulaException("Expected '" + c + "' but the formula ended");
            if (!accept(c)) throw error("Expected '" + c + "' but found '" + peek() + "'");
        }

        private boolean accept(char c) {
            if (!atEnd() && src.charAt(pos) == c) { pos++; return true; }
            return false;
        }

        private void skipSpaces() { while (!atEnd() && src.charAt(pos) == ' ') pos++; }
        private boolean atEnd() { return pos >= src.length(); }
        private char peek() { return src.charAt(pos); }

        /** Position counted in the full input, where 1 is the '='. */
        private FormulaException error(String message) { return new FormulaException(message + " at position " + (pos + 2)); }
    }

    /** Pure function of (AST, how to read a cell). It never touches the sheet directly. */
    static final class Evaluator {
        static Value eval(Expr e, Function<CellRef, Value> read) {
            return switch (e) {
                case Lit l -> new Num(l.value());
                case Ref r -> {
                    Value v = read.apply(r.cell());
                    yield v instanceof Empty ? ZERO : v;     // empty cell counts as 0
                }
                case Neg n -> arith('-', ZERO, eval(n.operand(), read));
                case BinOp b -> arith(b.op(), eval(b.left(), read), eval(b.right(), read));
                case Call c -> call(c, read);
                case Range r -> throw new IllegalStateException("Range outside a function: parser bug");
            };
        }

        static Value arith(char op, Value a, Value b) {
            if (a instanceof Err) return a;                  // the first error wins and flows on
            if (b instanceof Err) return b;
            if (!(a instanceof Num(double x)) || !(b instanceof Num(double y))) return VALUE_ERR;
            if (op == '/' && y == 0) return DIV_ZERO;
            double r = switch (op) {
                case '+' -> x + y;
                case '-' -> x - y;
                case '*' -> x * y;
                case '/' -> x / y;
                default -> throw new IllegalStateException("Unknown operator " + op);
            };
            return Double.isFinite(r) ? new Num(r) : NUM_ERR;
        }

        /** SUM/MIN/MAX: referenced text and empty cells are skipped; any error in the inputs is the result. */
        static Value call(Call c, Function<CellRef, Value> read) {
            List<Double> nums = new ArrayList<>();
            for (Expr arg : c.args()) {
                List<Value> values = switch (arg) {
                    case Range r -> r.cells().stream().map(read).toList();
                    case Ref r -> List.of(read.apply(r.cell()));
                    default -> List.of(eval(arg, read));
                };
                for (Value v : values) {
                    if (v instanceof Err) return v;
                    if (v instanceof Num(double d)) nums.add(d);
                }
            }
            if (nums.isEmpty()) return ZERO;
            double r = nums.get(0);
            for (int i = 1; i < nums.size(); i++) {
                double d = nums.get(i);
                r = switch (c.name()) {
                    case "SUM" -> r + d;
                    case "MIN" -> Math.min(r, d);
                    case "MAX" -> Math.max(r, d);
                    default -> throw new IllegalStateException("Unknown function " + c.name());
                };
            }
            return Double.isFinite(r) ? new Num(r) : NUM_ERR;
        }
    }

    static final class Fmt {
        private static final MathContext SHOWN = new MathContext(15, RoundingMode.HALF_UP);

        static String num(double d) {
            return new BigDecimal(d).round(SHOWN).stripTrailingZeros().toPlainString();
        }

        static String show(Value v) {
            return switch (v) {
                case Num n -> num(n.value());
                case Text t -> t.value();
                case Empty e -> "";
                case Err e -> e.code();
            };
        }
    }

    static final class Sheet {
        private static final Pattern NUMBER = Pattern.compile("-?\\d+(\\.\\d+)?");
        private final Map<CellRef, Cell> cells = new HashMap<>();
        /** cell -> the cells whose formulas read it. Keyed by address, so empty cells can have dependants. */
        private final Map<CellRef, Set<CellRef>> dependents = new HashMap<>();
        private long evaluations;

        /** Sets a cell and recalculates its dependants. Returns them in the order they were recomputed. */
        synchronized List<CellRef> set(String address, String input) {
            CellRef ref = CellRef.parse(address);
            Cell next = toCell(input);                        // parse first: a bad formula changes nothing
            Cell old = cells.get(ref);
            if (old != null) for (CellRef p : old.precedents()) unlink(p, ref);
            if (next == null) {
                cells.remove(ref);
            } else {
                for (CellRef p : next.precedents()) dependents.computeIfAbsent(p, k -> new TreeSet<>()).add(ref);
                cells.put(ref, next.formula() == null ? next : withValue(next));
            }
            return recalculateDependentsOf(ref);
        }

        private Cell toCell(String input) {
            if (input == null || input.isEmpty()) return null;
            if (!input.startsWith("=")) return new Cell(input, null, Set.of(), literal(input));
            Expr formula = Parser.parse(input.substring(1));
            return new Cell(input, formula, precedentsOf(formula), null);
        }

        private void unlink(CellRef precedent, CellRef dependent) {
            Set<CellRef> ds = dependents.get(precedent);
            ds.remove(dependent);
            if (ds.isEmpty()) dependents.remove(precedent);
        }

        /** Evaluates a formula against the cached values of its precedents. No recursion into other formulas. */
        private Cell withValue(Cell c) {
            evaluations++;
            return new Cell(c.raw(), c.formula(), c.precedents(), Evaluator.eval(c.formula(), this::valueOf));
        }

        /**
         * 1. Collect every transitive dependant of the changed cell (iterative DFS).
         * 2. Kahn's algorithm on that subgraph: a cell is ready when none of its precedents is still pending.
         *    The ready queue is ordered (row-major), so the printed order is deterministic.
         */
        private List<CellRef> recalculateDependentsOf(CellRef changed) {
            Set<CellRef> affected = new HashSet<>();
            Deque<CellRef> stack = new ArrayDeque<>(dependentsOf(changed));
            while (!stack.isEmpty()) {
                CellRef c = stack.pop();
                if (affected.add(c)) stack.addAll(dependentsOf(c));
            }
            Map<CellRef, Integer> pending = new HashMap<>();
            PriorityQueue<CellRef> ready = new PriorityQueue<>();
            for (CellRef c : affected) {
                int n = 0;
                for (CellRef p : cells.get(c).precedents()) if (affected.contains(p)) n++;
                pending.put(c, n);
                if (n == 0) ready.add(c);
            }
            List<CellRef> order = new ArrayList<>();
            while (!ready.isEmpty()) {
                CellRef c = ready.poll();
                cells.put(c, withValue(cells.get(c)));
                order.add(c);
                for (CellRef d : dependentsOf(c)) if (pending.merge(d, -1, Integer::sum) == 0) ready.add(d);
            }
            return order;
        }

        private Set<CellRef> dependentsOf(CellRef c) { return dependents.getOrDefault(c, Set.of()); }

        static Set<CellRef> precedentsOf(Expr e) {
            Set<CellRef> out = new TreeSet<>();
            collect(e, out);
            return out;
        }

        private static void collect(Expr e, Set<CellRef> out) {
            switch (e) {
                case Lit l -> { }
                case Ref r -> out.add(r.cell());
                case Range r -> out.addAll(r.cells());
                case Neg n -> collect(n.operand(), out);
                case BinOp b -> { collect(b.left(), out); collect(b.right(), out); }
                case Call c -> c.args().forEach(a -> collect(a, out));
            }
        }

        static Value literal(String input) {
            if (input.startsWith("'")) return new Text(input.substring(1));
            String t = input.trim();
            if (NUMBER.matcher(t).matches()) return new Num(Double.parseDouble(t));
            return new Text(input);
        }

        synchronized Value get(String address) { return valueOf(CellRef.parse(address)); }

        synchronized String show(String address) { return Fmt.show(get(address)); }

        synchronized String raw(String address) {
            Cell c = cells.get(CellRef.parse(address));
            return c == null ? "" : c.raw();
        }

        synchronized Set<CellRef> dependentsOf(String address) { return new TreeSet<>(dependentsOf(CellRef.parse(address))); }

        synchronized long evaluations() { return evaluations; }

        /** Level 3: a read is a map lookup. The value was computed when something it depends on changed. */
        private Value valueOf(CellRef ref) {
            Cell c = cells.get(ref);
            return c == null ? EMPTY : c.value();
        }

        /** Prints the rectangle from..to as a text grid: numbers right-aligned, text left-aligned. */
        synchronized String render(String from, String to) {
            CellRef a = CellRef.parse(from), b = CellRef.parse(to);
            StringJoiner lines = new StringJoiner("\n");
            StringBuilder line = new StringBuilder("  ");
            for (int c = a.col(); c <= b.col(); c++) line.append(String.format(" | %-8s", CellRef.columnName(c)));
            lines.add(line.toString().stripTrailing());
            for (int r = a.row(); r <= b.row(); r++) {
                line = new StringBuilder(String.format("%2d", r));
                for (int c = a.col(); c <= b.col(); c++) {
                    Value v = valueOf(new CellRef(c, r));
                    line.append(String.format(v instanceof Num ? " | %8s" : " | %-8s", Fmt.show(v)));
                }
                lines.add(line.toString().stripTrailing());
            }
            return lines.toString();
        }
    }

    /** The bug to avoid: recurse into each dependant. Diamonds get recomputed, and once with a stale input. */
    static void naiveOrder(Sheet s, String cell, List<String> out) {
        for (CellRef d : s.dependentsOf(cell)) {
            out.add(d.toString());
            naiveOrder(s, d.toString(), out);
        }
    }

    static void change(Sheet s, String cell, String input) {
        long before = s.evaluations();
        List<CellRef> order = s.set(cell, input);
        System.out.printf("set %s = %-15s recalculated %s, evaluations %d%n", cell, "'" + input + "'", order, s.evaluations() - before);
    }

    static void show(Sheet s, String... cells) {
        StringJoiner j = new StringJoiner("  ");
        for (String c : cells) j.add(c + "=" + s.show(c));
        System.out.println("  " + j);
    }

    static void expectError(String name, Runnable action) {
        try {
            action.run();
            System.out.println(name + ": no error (unexpected)");
        } catch (RuntimeException e) {
            System.out.println(name + ": " + e.getClass().getSimpleName() + " - " + e.getMessage());
        }
    }

    public static void main(String[] args) {
        Sheet s = new Sheet();
        System.out.println("== Diamond: B1 and C1 read A1, D1 reads both, E1 reads D1 ==");
        s.set("A1", "1");
        s.set("B1", "=A1*2");
        s.set("C1", "=A1+10");
        s.set("D1", "=B1+C1");
        s.set("E1", "=D1/2");
        s.set("F1", "=A2+1");
        show(s, "A1", "B1", "C1", "D1", "E1", "F1");
        System.out.println("dependents: A1 " + s.dependentsOf("A1") + ", B1 " + s.dependentsOf("B1") + ", D1 " + s.dependentsOf("D1"));
        List<String> naive = new ArrayList<>();
        naiveOrder(s, "A1", naive);
        System.out.println("naive DFS would recompute " + naive + " (" + naive.size() + " evaluations)");
        change(s, "A1", "5");
        show(s, "B1", "C1", "D1", "E1", "F1");

        System.out.println("== Only the affected cells ==");
        change(s, "A2", "7");
        show(s, "F1");
        change(s, "E1", "=D1/4");

        System.out.println("== Editing a formula rewires the graph ==");
        change(s, "C1", "=A2+10");
        System.out.println("dependents: A1 " + s.dependentsOf("A1") + ", A2 " + s.dependentsOf("A2"));
        change(s, "A1", "6");
        show(s, "B1", "C1", "D1", "E1");

        System.out.println("== Empty cells can have dependants ==");
        change(s, "G1", "=SUM(H1:H3)");
        System.out.println("dependents: H3 " + s.dependentsOf("H3"));
        change(s, "H2", "4");
        show(s, "G1");
        change(s, "A2", "");
        show(s, "C1", "D1", "E1", "F1");

        System.out.println("== Errors flow through the recalculation ==");
        change(s, "A1", "oops");
        show(s, "B1", "D1", "E1");
        change(s, "A1", "2");
        show(s, "B1", "D1", "E1");

        System.out.println("== Reads are free now ==");
        long before = s.evaluations();
        for (int i = 0; i < 1000; i++) s.get("E1");
        System.out.println("1000 reads of E1, evaluations " + (s.evaluations() - before));
        expectError("bad formula", () -> s.set("B1", "=A1*"));
        System.out.println("B1 still " + s.raw("B1") + " -> " + s.show("B1") + ", dependents of A1 " + s.dependentsOf("A1"));
    }
}
```

```output
== Diamond: B1 and C1 read A1, D1 reads both, E1 reads D1 ==
  A1=1  B1=2  C1=11  D1=13  E1=6.5  F1=1
dependents: A1 [B1, C1], B1 [D1], D1 [E1]
naive DFS would recompute [B1, D1, E1, C1, D1, E1] (6 evaluations)
set A1 = '5'             recalculated [B1, C1, D1, E1], evaluations 4
  B1=10  C1=15  D1=25  E1=12.5  F1=1
== Only the affected cells ==
set A2 = '7'             recalculated [F1], evaluations 1
  F1=8
set E1 = '=D1/4'         recalculated [], evaluations 1
== Editing a formula rewires the graph ==
set C1 = '=A2+10'        recalculated [D1, E1], evaluations 3
dependents: A1 [B1], A2 [C1, F1]
set A1 = '6'             recalculated [B1, D1, E1], evaluations 3
  B1=12  C1=17  D1=29  E1=7.25
== Empty cells can have dependants ==
set G1 = '=SUM(H1:H3)'   recalculated [], evaluations 1
dependents: H3 [G1]
set H2 = '4'             recalculated [G1], evaluations 1
  G1=4
set A2 = ''              recalculated [C1, D1, E1, F1], evaluations 4
  C1=10  D1=22  E1=5.5  F1=1
== Errors flow through the recalculation ==
set A1 = 'oops'          recalculated [B1, D1, E1], evaluations 3
  B1=#VALUE!  D1=#VALUE!  E1=#VALUE!
set A1 = '2'             recalculated [B1, D1, E1], evaluations 3
  B1=4  D1=14  E1=3.5
== Reads are free now ==
1000 reads of E1, evaluations 0
bad formula: FormulaException - Unexpected end of formula
B1 still =A1*2 -> 4, dependents of A1 [B1]
```

### Walkthrough

- `A1 = 5`: recalculated `[B1, C1, D1, E1]`, 4 evaluations. D1 ek hi baar; naive DFS 6 karta. F1 (jo A2 padhta hai) chhua bhi nahi gaya.
- `E1 = D1/4` set kiya: E1 ki apni ek evaluation, dependants koi nahi, toh list khaali.
- `C1 = A2+10` ke baad A1 ke dependants sirf `[B1]` hain aur A2 ke `[C1, F1]`: purana edge hata, naya juda. Ab `A1 = 6` sirf B1, D1, E1 chalata hai.
- `G1 = SUM(H1:H3)` jab H1..H3 khaali the, tab bhi H3 ke dependants mein G1 hai. Isliye `H2 = 4` hote hi G1 = 4. Agar edges sirf maujood cells ke liye banate, G1 hamesha 0 dikhata.
- `A2` clear kiya: C1, F1 aur unke neeche ke sab recompute, kyunki khaali cell ab 0 hai. Order `[C1, D1, E1, F1]`: D1 ready hote hi queue mein F1 se aage aaya (row-major mein D1 < F1).
- `A1 = "oops"` (text): `#VALUE!` B1 se D1, E1 tak baha. `A1 = 2` pe sab theek: errors bhi bas values hain, sheet "atakti" nahi.
- 1000 reads, 0 evaluations. Aur galat formula wale set ke baad B1 ka formula aur A1 ke dependants dono wahi rahe: parse fail hua, graph ko haath nahi laga.

::: warn
Cycle abhi bhi handle nahi hai, aur ab bug chupchaap hai: `A1 = B1`, `B1 = A1` mein dono ek-doosre ke pending hain, Kahn unhe kabhi ready nahi paata, aur dono purani values dikhate rehte hain. Koi crash nahi, bas galat data. Level 4 isi ko set pe rokta hai, aur ek defensive check bhi jodta hai: `order.size() != affected.size()` matlab cycle andar aa gayi.
:::

## Level 4: cycles and autofill

::: interview
"Agar koi `A1 = B1` aur `B1 = A1` set kare, ya lambi chain se loop bane, toh set reject karo aur batao kaun sa loop bana; purana content wahi rahe. Aur autofill chahiye: ek cell ka formula neeche ya side ke range mein copy karo, relative references khiskein (A1 → A2), par `$A$1`, `$A1`, `A$1` mein `$` wala hissa fix rahe."
:::

### Kya badla aur kyun

1. **`checkCycle` mutation se pehle.** Naya formula target ke liye `reads` set deta hai. Loop tabhi banega jab target pehle se hi `reads` mein se kisi cell ka (transitive) precedent ho. Toh `reads` se shuru karke precedents ke edges pe **BFS** chalao; target mil gaya toh `cameFrom` se path banao aur `CycleException("Cycle: A1 -> C1 -> B1 -> A1")` phenko. Ye check parse ke baad aur edges badalne se pehle hai, isliye reject hone pe kuch bhi nahi badla: na formula, na graph. Pehle validate, phir mutate.
   - Self reference (`D1 = D1+1`) aur range ke andar khud (`A5 = SUM(A1:A5)`) apne aap pakde jaate hain: `reads` mein target khud hai.
   - BFS isliye ki message mein sabse chhota loop aaye; DFS bhi sahi hai par lamba path de sakta hai.
2. **`Ref` mein `absCol`, `absRow` aaye**, aur parser ka `cell()` ab `ref()` hai jo `$` padhta hai. `Range` ab do `Ref` rakhta hai (dono ends ke apne `$`). `Evaluator` ne `r.cell()` hi use kiya tha, isliye wo nahi badla.
3. **`Formulas.print`**: AST se wapas text. Brackets sirf jahan zaroori: left child ki precedence kam ho toh, right child ki kam ya barabar ho toh (`A1-(B1-C1)` ke brackets bachne chahiye, `(A1-B1)-C1` ke nahi).
4. **`Formulas.shift(expr, dRow, dCol)`**: har `Ref` mein jo hissa `$` se fixed nahi, wo offset se khisakta hai. Sheet se bahar gaya (row 0) toh `FormulaException`.
5. **`fill(source, range)`**: pehle **saare** naye formulas banao. Koi reference sheet se bahar gaya toh poora fill reject, kuch nahi likha gaya. Phir har target pe normal `set`, jisse parse, cycle check aur recalculation sab free mein mil gaye. Beech mein fail hua (jaise cycle) toh jo likh chuke the, ulte order mein purane raw text se wapas.

Kya nahi badla: `CellRef`, `Value`, `Evaluator`, `Fmt`, `render`, aur Level 3 ka poora recalculation. `set` ke andar ek line judi (cycle check), `set(CellRef, String)` ka ek private overload bana jo `fill` bhi use karta hai, aur ek defensive check Kahn ke end mein.

| Reference | Neeche fill (row +1) | Right fill (col +1) | Kab use hota hai |
|---|---|---|---|
| `A1` | `A2` | `B1` | Normal: "is row ka qty" |
| `$A$1` | `$A$1` | `$A$1` | Ek constant cell: tax rate |
| `$A1` | `$A2` | `$A1` | Column fixed: row headers |
| `A$1` | `A$1` | `B$1` | Row fixed: column headers |

```java run
import java.math.BigDecimal;
import java.math.MathContext;
import java.math.RoundingMode;
import java.util.*;
import java.util.function.Function;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

public class Main {

    static final class InvalidCellRefException extends RuntimeException {
        InvalidCellRefException(String message) { super(message); }
    }

    /** Bad formula text. Thrown at set time, so the cell keeps its old content. */
    static final class FormulaException extends RuntimeException {
        FormulaException(String message) { super(message); }
    }

    /** Level 4: setting this formula would close a loop. Thrown before anything changes. */
    static final class CycleException extends RuntimeException {
        CycleException(String message) { super(message); }
    }

    record CellRef(int col, int row) implements Comparable<CellRef> {
        static final int MAX_COLS = 16_384;      // A .. XFD
        static final int MAX_ROWS = 1_048_576;
        private static final Pattern A1 = Pattern.compile("([A-Z]{1,3})([1-9][0-9]{0,6})");

        CellRef {
            if (col < 0 || col >= MAX_COLS) throw new InvalidCellRefException("Column index out of range: " + col);
            if (row < 1 || row > MAX_ROWS) throw new InvalidCellRefException("Row out of range: " + row);
        }

        static CellRef parse(String text) {
            if (text == null) throw new InvalidCellRefException("Cell address is null");
            Matcher m = A1.matcher(text.trim().toUpperCase(Locale.ROOT));
            if (!m.matches()) throw new InvalidCellRefException("Not a cell address: '" + text + "'");
            int col = columnIndex(m.group(1));
            int row = Integer.parseInt(m.group(2));
            if (col >= MAX_COLS) throw new InvalidCellRefException("Column " + m.group(1) + " is beyond XFD");
            if (row > MAX_ROWS) throw new InvalidCellRefException("Row " + row + " is beyond " + MAX_ROWS);
            return new CellRef(col, row);
        }

        static int columnIndex(String letters) {
            int n = 0;
            for (char c : letters.toCharArray()) n = n * 26 + (c - 'A' + 1);
            return n - 1;
        }

        static String columnName(int index) {
            StringBuilder sb = new StringBuilder();
            for (int n = index + 1; n > 0; n = (n - 1) / 26) sb.append((char) ('A' + (n - 1) % 26));
            return sb.reverse().toString();
        }

        @Override public int compareTo(CellRef o) {
            return row != o.row ? Integer.compare(row, o.row) : Integer.compare(col, o.col);
        }

        @Override public String toString() { return columnName(col) + row; }
    }

    // ---- values: Level 2 adds Err. An error is a value that flows through formulas, not an exception ----
    sealed interface Value {}
    record Num(double value) implements Value {}
    record Text(String value) implements Value {}
    record Empty() implements Value {}
    record Err(String code) implements Value {}

    static final Value EMPTY = new Empty();
    static final Value ZERO = new Num(0);
    static final Value VALUE_ERR = new Err("#VALUE!");
    static final Value DIV_ZERO = new Err("#DIV/0!");
    static final Value NUM_ERR = new Err("#NUM!");

    // ---- the formula AST ----
    sealed interface Expr {}
    record Lit(double value) implements Expr {}
    /** Level 4: '$' pins the column and/or the row, so autofill leaves that part alone. */
    record Ref(CellRef cell, boolean absCol, boolean absRow) implements Expr {
        Ref shift(int dRow, int dCol) {
            int col = absCol ? cell.col() : cell.col() + dCol;
            int row = absRow ? cell.row() : cell.row() + dRow;
            try {
                return new Ref(new CellRef(col, row), absCol, absRow);
            } catch (InvalidCellRefException e) {
                throw new FormulaException(text() + " shifted by (" + dRow + ", " + dCol + ") is off the sheet");
            }
        }

        String text() {
            return (absCol ? "$" : "") + CellRef.columnName(cell.col()) + (absRow ? "$" : "") + cell.row();
        }
    }
    record Neg(Expr operand) implements Expr {}
    record BinOp(char op, Expr left, Expr right) implements Expr {}
    record Call(String name, List<Expr> args) implements Expr {}
    record Range(Ref from, Ref to) implements Expr {
        /** Every cell in the rectangle, row-major. A3:A1 means the same as A1:A3. */
        List<CellRef> cells() {
            CellRef from = this.from.cell(), to = this.to.cell();
            List<CellRef> out = new ArrayList<>();
            for (int r = Math.min(from.row(), to.row()); r <= Math.max(from.row(), to.row()); r++)
                for (int c = Math.min(from.col(), to.col()); c <= Math.max(from.col(), to.col()); c++)
                    out.add(new CellRef(c, r));
            return out;
        }
    }

    /** Level 3: a formula cell also keeps what it reads (precedents) and its cached value. */
    record Cell(String raw, Expr formula, Set<CellRef> precedents, Value value) {}

    /**
     * Recursive descent, one method per grammar rule:
     *   expression := term (('+' | '-') term)*
     *   term       := factor (('*' | '/') factor)*
     *   factor     := '-' factor | number | cell | function | '(' expression ')'
     *   function   := NAME '(' argument (',' argument)* ')'      argument := cell ':' cell | expression
     */
    static final class Parser {
        private static final Set<String> FUNCTIONS = Set.of("SUM", "MIN", "MAX");
        private static final int MAX_RANGE_CELLS = 10_000;
        private final String src;
        private int pos;

        private Parser(String src) { this.src = src; }

        static Expr parse(String body) {
            Parser p = new Parser(body);
            p.skipSpaces();
            if (p.atEnd()) throw new FormulaException("Empty formula");
            Expr e = p.expression();
            p.skipSpaces();
            if (!p.atEnd() && p.peek() == ':') throw new FormulaException("A range like A1:A3 is only allowed inside SUM, MIN or MAX");
            if (!p.atEnd()) throw p.error("Unexpected '" + p.peek() + "'");
            return e;
        }

        private Expr expression() {
            Expr left = term();
            while (true) {
                skipSpaces();
                if (accept('+')) left = new BinOp('+', left, term());
                else if (accept('-')) left = new BinOp('-', left, term());
                else return left;
            }
        }

        private Expr term() {
            Expr left = factor();
            while (true) {
                skipSpaces();
                if (accept('*')) left = new BinOp('*', left, factor());
                else if (accept('/')) left = new BinOp('/', left, factor());
                else return left;
            }
        }

        private Expr factor() {
            skipSpaces();
            if (atEnd()) throw new FormulaException("Unexpected end of formula");
            if (accept('-')) return new Neg(factor());
            if (accept('(')) {
                Expr inner = expression();
                expect(')');
                return inner;
            }
            char c = peek();
            if (Character.isDigit(c)) return number();
            if (Character.isLetter(c) || c == '$') return nameOrCell();
            throw error("Unexpected '" + c + "'");
        }

        private Expr number() {
            int start = pos;
            while (!atEnd() && Character.isDigit(peek())) pos++;
            if (accept('.')) {
                if (atEnd() || !Character.isDigit(peek())) throw error("Expected a digit after '.'");
                while (!atEnd() && Character.isDigit(peek())) pos++;
            }
            return new Lit(Double.parseDouble(src.substring(start, pos)));
        }

        private Expr nameOrCell() {
            int start = pos;
            while (!atEnd() && Character.isLetter(peek())) pos++;
            if (pos > start && !atEnd() && peek() == '(') return call(src.substring(start, pos).toUpperCase(Locale.ROOT));
            pos = start;
            return ref();
        }

        /** [$]LETTERS[$]DIGITS, e.g. A1, $A$1, $A1, A$1. */
        private Ref ref() {
            boolean absCol = accept('$');
            int start = pos;
            while (!atEnd() && Character.isLetter(peek())) pos++;
            int lettersEnd = pos;
            boolean absRow = accept('$');
            int digitsStart = pos;
            while (!atEnd() && Character.isDigit(peek())) pos++;
            if (start == lettersEnd || digitsStart == pos) throw error("Expected a cell");
            String address = src.substring(start, lettersEnd) + src.substring(digitsStart, pos);
            try {
                return new Ref(CellRef.parse(address), absCol, absRow);
            } catch (InvalidCellRefException e) {
                throw new FormulaException(e.getMessage());
            }
        }

        private Expr call(String name) {
            if (!FUNCTIONS.contains(name)) throw new FormulaException("Unknown function " + name);
            expect('(');
            skipSpaces();
            if (!atEnd() && peek() == ')') throw new FormulaException(name + " needs at least one argument");
            List<Expr> args = new ArrayList<>();
            do {
                args.add(argument());
                skipSpaces();
            } while (accept(','));
            expect(')');
            return new Call(name, List.copyOf(args));
        }

        private Expr argument() {
            Expr e = expression();
            skipSpaces();
            if (e instanceof Ref from && accept(':')) {
                skipSpaces();
                Range r = new Range(from, ref());
                CellRef a = r.from().cell(), b = r.to().cell();
                long area = (long) (Math.abs(a.row() - b.row()) + 1) * (Math.abs(a.col() - b.col()) + 1);
                if (area > MAX_RANGE_CELLS) throw new FormulaException("Range too large: " + area + " cells");
                return r;
            }
            return e;
        }

        private void expect(char c) {
            skipSpaces();
            if (atEnd()) throw new FormulaException("Expected '" + c + "' but the formula ended");
            if (!accept(c)) throw error("Expected '" + c + "' but found '" + peek() + "'");
        }

        private boolean accept(char c) {
            if (!atEnd() && src.charAt(pos) == c) { pos++; return true; }
            return false;
        }

        private void skipSpaces() { while (!atEnd() && src.charAt(pos) == ' ') pos++; }
        private boolean atEnd() { return pos >= src.length(); }
        private char peek() { return src.charAt(pos); }

        /** Position counted in the full input, where 1 is the '='. */
        private FormulaException error(String message) { return new FormulaException(message + " at position " + (pos + 2)); }
    }

    /** Pure function of (AST, how to read a cell). It never touches the sheet directly. */
    static final class Evaluator {
        static Value eval(Expr e, Function<CellRef, Value> read) {
            return switch (e) {
                case Lit l -> new Num(l.value());
                case Ref r -> {
                    Value v = read.apply(r.cell());
                    yield v instanceof Empty ? ZERO : v;     // empty cell counts as 0
                }
                case Neg n -> arith('-', ZERO, eval(n.operand(), read));
                case BinOp b -> arith(b.op(), eval(b.left(), read), eval(b.right(), read));
                case Call c -> call(c, read);
                case Range r -> throw new IllegalStateException("Range outside a function: parser bug");
            };
        }

        static Value arith(char op, Value a, Value b) {
            if (a instanceof Err) return a;                  // the first error wins and flows on
            if (b instanceof Err) return b;
            if (!(a instanceof Num(double x)) || !(b instanceof Num(double y))) return VALUE_ERR;
            if (op == '/' && y == 0) return DIV_ZERO;
            double r = switch (op) {
                case '+' -> x + y;
                case '-' -> x - y;
                case '*' -> x * y;
                case '/' -> x / y;
                default -> throw new IllegalStateException("Unknown operator " + op);
            };
            return Double.isFinite(r) ? new Num(r) : NUM_ERR;
        }

        /** SUM/MIN/MAX: referenced text and empty cells are skipped; any error in the inputs is the result. */
        static Value call(Call c, Function<CellRef, Value> read) {
            List<Double> nums = new ArrayList<>();
            for (Expr arg : c.args()) {
                List<Value> values = switch (arg) {
                    case Range r -> r.cells().stream().map(read).toList();
                    case Ref r -> List.of(read.apply(r.cell()));
                    default -> List.of(eval(arg, read));
                };
                for (Value v : values) {
                    if (v instanceof Err) return v;
                    if (v instanceof Num(double d)) nums.add(d);
                }
            }
            if (nums.isEmpty()) return ZERO;
            double r = nums.get(0);
            for (int i = 1; i < nums.size(); i++) {
                double d = nums.get(i);
                r = switch (c.name()) {
                    case "SUM" -> r + d;
                    case "MIN" -> Math.min(r, d);
                    case "MAX" -> Math.max(r, d);
                    default -> throw new IllegalStateException("Unknown function " + c.name());
                };
            }
            return Double.isFinite(r) ? new Num(r) : NUM_ERR;
        }
    }

    /** Level 4: turn an AST back into text, and shift its relative references for autofill. */
    static final class Formulas {
        static String print(Expr e) {
            return switch (e) {
                case Lit l -> Fmt.num(l.value());
                case Ref r -> r.text();
                case Range r -> r.from().text() + ":" + r.to().text();
                case Neg n -> "-" + wrap(n.operand(), precedence(n.operand()) < 3);
                case BinOp b -> wrap(b.left(), precedence(b.left()) < precedence(b))
                        + b.op() + wrap(b.right(), precedence(b.right()) <= precedence(b));
                case Call c -> c.name() + "(" + String.join(", ", c.args().stream().map(Formulas::print).toList()) + ")";
            };
        }

        /** 1 for + and -, 2 for * and /, 3 for everything that never needs brackets. */
        private static int precedence(Expr e) {
            if (e instanceof BinOp b) return b.op() == '+' || b.op() == '-' ? 1 : 2;
            return 3;
        }

        private static String wrap(Expr e, boolean brackets) { return brackets ? "(" + print(e) + ")" : print(e); }

        static Expr shift(Expr e, int dRow, int dCol) {
            return switch (e) {
                case Lit l -> l;
                case Ref r -> r.shift(dRow, dCol);
                case Range r -> new Range(r.from().shift(dRow, dCol), r.to().shift(dRow, dCol));
                case Neg n -> new Neg(shift(n.operand(), dRow, dCol));
                case BinOp b -> new BinOp(b.op(), shift(b.left(), dRow, dCol), shift(b.right(), dRow, dCol));
                case Call c -> new Call(c.name(), c.args().stream().map(a -> shift(a, dRow, dCol)).toList());
            };
        }
    }

    static final class Fmt {
        private static final MathContext SHOWN = new MathContext(15, RoundingMode.HALF_UP);

        static String num(double d) {
            return new BigDecimal(d).round(SHOWN).stripTrailingZeros().toPlainString();
        }

        static String show(Value v) {
            return switch (v) {
                case Num n -> num(n.value());
                case Text t -> t.value();
                case Empty e -> "";
                case Err e -> e.code();
            };
        }
    }

    static final class Sheet {
        private static final Pattern NUMBER = Pattern.compile("-?\\d+(\\.\\d+)?");
        private final Map<CellRef, Cell> cells = new HashMap<>();
        /** cell -> the cells whose formulas read it. Keyed by address, so empty cells can have dependants. */
        private final Map<CellRef, Set<CellRef>> dependents = new HashMap<>();
        private long evaluations;

        /** Sets a cell and recalculates its dependants. Returns them in the order they were recomputed. */
        synchronized List<CellRef> set(String address, String input) {
            return set(CellRef.parse(address), input);
        }

        private List<CellRef> set(CellRef ref, String input) {
            Cell next = toCell(input);                        // parse first: a bad formula changes nothing
            if (next != null) checkCycle(ref, next.precedents());   // then look for a loop: still nothing changed
            Cell old = cells.get(ref);
            if (old != null) for (CellRef p : old.precedents()) unlink(p, ref);
            if (next == null) {
                cells.remove(ref);
            } else {
                for (CellRef p : next.precedents()) dependents.computeIfAbsent(p, k -> new TreeSet<>()).add(ref);
                cells.put(ref, next.formula() == null ? next : withValue(next));
            }
            return recalculateDependentsOf(ref);
        }

        /**
         * target's new formula reads `reads`. A loop appears exactly when target is already reachable from one of
         * them by following precedents. BFS, so the reported path is a shortest one.
         */
        private void checkCycle(CellRef target, Set<CellRef> reads) {
            Map<CellRef, CellRef> cameFrom = new HashMap<>();
            Deque<CellRef> queue = new ArrayDeque<>();
            for (CellRef r : reads) { cameFrom.put(r, null); queue.add(r); }
            while (!queue.isEmpty()) {
                CellRef c = queue.poll();
                if (c.equals(target)) {
                    LinkedList<String> path = new LinkedList<>();
                    for (CellRef at = c; at != null; at = cameFrom.get(at)) path.addFirst(at.toString());
                    throw new CycleException("Cycle: " + target + " -> " + String.join(" -> ", path));
                }
                Cell cell = cells.get(c);
                if (cell == null) continue;
                for (CellRef p : cell.precedents()) {
                    if (!cameFrom.containsKey(p)) { cameFrom.put(p, c); queue.add(p); }
                }
            }
        }

        /**
         * Copies source into every cell of the target range, shifting relative references by the offset.
         * All shifted formulas are built first, so a reference falling off the sheet changes nothing. A failure
         * half-way (a cycle) undoes the cells already written, newest first.
         */
        synchronized void fill(String source, String targetRange) {
            CellRef src = CellRef.parse(source);
            Cell cell = cells.get(src);
            Map<CellRef, String> inputs = new LinkedHashMap<>();
            for (CellRef t : rangeOf(targetRange)) {
                if (t.equals(src)) continue;
                if (cell == null || cell.formula() == null) { inputs.put(t, cell == null ? "" : cell.raw()); continue; }
                try {
                    inputs.put(t, "=" + Formulas.print(Formulas.shift(cell.formula(), t.row() - src.row(), t.col() - src.col())));
                } catch (FormulaException e) {
                    throw new FormulaException("Fill to " + t + ": " + e.getMessage());
                }
            }
            Deque<Map.Entry<CellRef, String>> undo = new ArrayDeque<>();
            for (Map.Entry<CellRef, String> e : inputs.entrySet()) {
                String before = rawOf(e.getKey());
                try {
                    set(e.getKey(), e.getValue());
                } catch (RuntimeException ex) {             // a cycle, or a range that grew too large
                    while (!undo.isEmpty()) { Map.Entry<CellRef, String> u = undo.pop(); set(u.getKey(), u.getValue()); }
                    throw ex;
                }
                undo.push(Map.entry(e.getKey(), before));
            }
        }

        private static List<CellRef> rangeOf(String range) {
            String[] ends = range.split(":");
            if (ends.length != 2) throw new InvalidCellRefException("Not a range: '" + range + "'");
            return new Range(new Ref(CellRef.parse(ends[0]), false, false), new Ref(CellRef.parse(ends[1]), false, false)).cells();
        }

        private String rawOf(CellRef ref) {
            Cell c = cells.get(ref);
            return c == null ? "" : c.raw();
        }

        private Cell toCell(String input) {
            if (input == null || input.isEmpty()) return null;
            if (!input.startsWith("=")) return new Cell(input, null, Set.of(), literal(input));
            Expr formula = Parser.parse(input.substring(1));
            return new Cell(input, formula, precedentsOf(formula), null);
        }

        private void unlink(CellRef precedent, CellRef dependent) {
            Set<CellRef> ds = dependents.get(precedent);
            ds.remove(dependent);
            if (ds.isEmpty()) dependents.remove(precedent);
        }

        /** Evaluates a formula against the cached values of its precedents. No recursion into other formulas. */
        private Cell withValue(Cell c) {
            evaluations++;
            return new Cell(c.raw(), c.formula(), c.precedents(), Evaluator.eval(c.formula(), this::valueOf));
        }

        /**
         * 1. Collect every transitive dependant of the changed cell (iterative DFS).
         * 2. Kahn's algorithm on that subgraph: a cell is ready when none of its precedents is still pending.
         *    The ready queue is ordered (row-major), so the printed order is deterministic.
         */
        private List<CellRef> recalculateDependentsOf(CellRef changed) {
            Set<CellRef> affected = new HashSet<>();
            Deque<CellRef> stack = new ArrayDeque<>(dependentsOf(changed));
            while (!stack.isEmpty()) {
                CellRef c = stack.pop();
                if (affected.add(c)) stack.addAll(dependentsOf(c));
            }
            Map<CellRef, Integer> pending = new HashMap<>();
            PriorityQueue<CellRef> ready = new PriorityQueue<>();
            for (CellRef c : affected) {
                int n = 0;
                for (CellRef p : cells.get(c).precedents()) if (affected.contains(p)) n++;
                pending.put(c, n);
                if (n == 0) ready.add(c);
            }
            List<CellRef> order = new ArrayList<>();
            while (!ready.isEmpty()) {
                CellRef c = ready.poll();
                cells.put(c, withValue(cells.get(c)));
                order.add(c);
                for (CellRef d : dependentsOf(c)) if (pending.merge(d, -1, Integer::sum) == 0) ready.add(d);
            }
            if (order.size() != affected.size()) throw new IllegalStateException("Cycle slipped past checkCycle");
            return order;
        }

        private Set<CellRef> dependentsOf(CellRef c) { return dependents.getOrDefault(c, Set.of()); }

        static Set<CellRef> precedentsOf(Expr e) {
            Set<CellRef> out = new TreeSet<>();
            collect(e, out);
            return out;
        }

        private static void collect(Expr e, Set<CellRef> out) {
            switch (e) {
                case Lit l -> { }
                case Ref r -> out.add(r.cell());
                case Range r -> out.addAll(r.cells());
                case Neg n -> collect(n.operand(), out);
                case BinOp b -> { collect(b.left(), out); collect(b.right(), out); }
                case Call c -> c.args().forEach(a -> collect(a, out));
            }
        }

        static Value literal(String input) {
            if (input.startsWith("'")) return new Text(input.substring(1));
            String t = input.trim();
            if (NUMBER.matcher(t).matches()) return new Num(Double.parseDouble(t));
            return new Text(input);
        }

        synchronized Value get(String address) { return valueOf(CellRef.parse(address)); }

        synchronized String show(String address) { return Fmt.show(get(address)); }

        synchronized String raw(String address) { return rawOf(CellRef.parse(address)); }

        synchronized Set<CellRef> dependentsOf(String address) { return new TreeSet<>(dependentsOf(CellRef.parse(address))); }

        synchronized long evaluations() { return evaluations; }

        /** Level 3: a read is a map lookup. The value was computed when something it depends on changed. */
        private Value valueOf(CellRef ref) {
            Cell c = cells.get(ref);
            return c == null ? EMPTY : c.value();
        }

        /** Prints the rectangle from..to as a text grid: numbers right-aligned, text left-aligned. */
        synchronized String render(String from, String to) {
            CellRef a = CellRef.parse(from), b = CellRef.parse(to);
            StringJoiner lines = new StringJoiner("\n");
            StringBuilder line = new StringBuilder("  ");
            for (int c = a.col(); c <= b.col(); c++) line.append(String.format(" | %-8s", CellRef.columnName(c)));
            lines.add(line.toString().stripTrailing());
            for (int r = a.row(); r <= b.row(); r++) {
                line = new StringBuilder(String.format("%2d", r));
                for (int c = a.col(); c <= b.col(); c++) {
                    Value v = valueOf(new CellRef(c, r));
                    line.append(String.format(v instanceof Num ? " | %8s" : " | %-8s", Fmt.show(v)));
                }
                lines.add(line.toString().stripTrailing());
            }
            return lines.toString();
        }
    }

    static void change(Sheet s, String cell, String input) {
        long before = s.evaluations();
        List<CellRef> order = s.set(cell, input);
        System.out.printf("set %s = %-15s recalculated %s, evaluations %d%n", cell, "'" + input + "'", order, s.evaluations() - before);
    }

    static void show(Sheet s, String... cells) {
        StringJoiner j = new StringJoiner("  ");
        for (String c : cells) j.add(c + "=" + s.show(c));
        System.out.println("  " + j);
    }

    static void expectError(String name, Runnable action) {
        try {
            action.run();
            System.out.println(name + ": no error (unexpected)");
        } catch (RuntimeException e) {
            System.out.println(name + ": " + e.getClass().getSimpleName() + " - " + e.getMessage());
        }
    }

    static void formulas(Sheet s, String... cells) {
        for (String c : cells) System.out.println(String.format("  %-3s %-20s -> %s", c, s.raw(c), s.show(c)).stripTrailing());
    }

    public static void main(String[] args) {
        Sheet s = new Sheet();
        System.out.println("== Cycles are rejected, the old content stays ==");
        s.set("A1", "1");
        s.set("B1", "=A1+1");
        s.set("C1", "=B1+1");
        expectError("A1 =C1", () -> s.set("A1", "=C1"));
        formulas(s, "A1", "B1", "C1");
        System.out.println("dependents: A1 " + s.dependentsOf("A1") + ", C1 " + s.dependentsOf("C1"));
        expectError("D1 =D1+1", () -> s.set("D1", "=D1+1"));
        expectError("A5 =SUM(A1:A5)", () -> s.set("A5", "=SUM(A1:A5)"));
        s.set("E1", "=F1");
        expectError("F1 =E1*2", () -> s.set("F1", "=E1*2"));
        s.set("G1", "=B1*10");
        s.set("G2", "=G1+C1");
        expectError("B1 =G2", () -> s.set("B1", "=G2"));
        change(s, "A1", "5");
        formulas(s, "B1", "C1", "D1", "G2");

        System.out.println("== AST back to text (needed by autofill) ==");
        for (String f : List.of("= $a$1 + -(b2 - 3) * 2", "=(A1-B1)-(C1-D1)", "=A1/(B1*C1)", "=sum( a$1 : $B2 , 0.5 )"))
            System.out.printf("%-24s -> %s%n", f, Formulas.print(Parser.parse(f.substring(1))));

        System.out.println("== Autofill: relative refs move, $ parts stay ==");
        Sheet t = new Sheet();
        t.set("A1", "qty");  t.set("B1", "price"); t.set("C1", "total"); t.set("D1", "running"); t.set("E1", "tax");
        t.set("A2", "2");    t.set("B2", "50");    t.set("E2", "0.18");
        t.set("A3", "1");    t.set("B3", "120");
        t.set("A4", "5");    t.set("B4", "9.99");
        t.set("C2", "=A2*B2*(1+$E$2)");
        t.set("D2", "=SUM($C$2:C2)");
        t.fill("C2", "C3:C4");
        t.fill("D2", "D3:D4");
        formulas(t, "C2", "C3", "C4", "D2", "D3", "D4");
        System.out.println(t.render("A1", "E4"));
        change(t, "E2", "0.05");
        formulas(t, "C4", "D4");

        System.out.println("== Mixed refs: $A7 keeps the column, B$6 keeps the row ==");
        for (int i = 1; i <= 3; i++) {
            t.set("A" + (6 + i), String.valueOf(i));
            t.set(CellRef.columnName(i) + "6", String.valueOf(10 * i));
        }
        t.set("B7", "=$A7*B$6");
        t.fill("B7", "B7:D9");
        formulas(t, "C8", "D9");
        System.out.println(t.render("A6", "D9"));

        System.out.println("== Fill edge cases ==");
        t.set("J5", "=J4*2");
        expectError("fill J5 -> J1:J4", () -> t.fill("J5", "J1:J4"));
        System.out.println("J2 after the failed fill: '" + t.raw("J2") + "'");
        t.set("K1", "=$K$4+1");
        expectError("fill K1 -> K2:K4", () -> t.fill("K1", "K2:K4"));
        System.out.println("K2 and K3 after the rollback: '" + t.raw("K2") + "', '" + t.raw("K3") + "', K4 dependents " + t.dependentsOf("K4"));
        t.fill("E2", "F2:G2");
        System.out.println("a constant is copied as it is: F2 = " + t.show("F2") + ", G2 = " + t.show("G2"));
    }
}
```

```output
== Cycles are rejected, the old content stays ==
A1 =C1: CycleException - Cycle: A1 -> C1 -> B1 -> A1
  A1  1                    -> 1
  B1  =A1+1                -> 2
  C1  =B1+1                -> 3
dependents: A1 [B1], C1 []
D1 =D1+1: CycleException - Cycle: D1 -> D1
A5 =SUM(A1:A5): CycleException - Cycle: A5 -> A5
F1 =E1*2: CycleException - Cycle: F1 -> E1 -> F1
B1 =G2: CycleException - Cycle: B1 -> G2 -> C1 -> B1
set A1 = '5'             recalculated [B1, C1, G1, G2], evaluations 4
  B1  =A1+1                -> 6
  C1  =B1+1                -> 7
  D1                       ->
  G2  =G1+C1               -> 67
== AST back to text (needed by autofill) ==
= $a$1 + -(b2 - 3) * 2   -> $A$1+-(B2-3)*2
=(A1-B1)-(C1-D1)         -> A1-B1-(C1-D1)
=A1/(B1*C1)              -> A1/(B1*C1)
=sum( a$1 : $B2 , 0.5 )  -> SUM(A$1:$B2, 0.5)
== Autofill: relative refs move, $ parts stay ==
  C2  =A2*B2*(1+$E$2)      -> 118
  C3  =A3*B3*(1+$E$2)      -> 141.6
  C4  =A4*B4*(1+$E$2)      -> 58.941
  D2  =SUM($C$2:C2)        -> 118
  D3  =SUM($C$2:C3)        -> 259.6
  D4  =SUM($C$2:C4)        -> 318.541
   | A        | B        | C        | D        | E
 1 | qty      | price    | total    | running  | tax
 2 |        2 |       50 |      118 |      118 |     0.18
 3 |        1 |      120 |    141.6 |    259.6 |
 4 |        5 |     9.99 |   58.941 |  318.541 |
set E2 = '0.05'          recalculated [C2, D2, C3, D3, C4, D4], evaluations 6
  C4  =A4*B4*(1+$E$2)      -> 52.4475
  D4  =SUM($C$2:C4)        -> 283.4475
== Mixed refs: $A7 keeps the column, B$6 keeps the row ==
  C8  =$A8*C$6             -> 40
  D9  =$A9*D$6             -> 90
   | A        | B        | C        | D
 6 |          |       10 |       20 |       30
 7 |        1 |       10 |       20 |       30
 8 |        2 |       20 |       40 |       60
 9 |        3 |       30 |       60 |       90
== Fill edge cases ==
fill J5 -> J1:J4: FormulaException - Fill to J1: J4 shifted by (-4, 0) is off the sheet
J2 after the failed fill: ''
fill K1 -> K2:K4: CycleException - Cycle: K4 -> K4
K2 and K3 after the rollback: '', '', K4 dependents [K1]
a constant is copied as it is: F2 = 0.05, G2 = 0.05
```

### Walkthrough

- `A1 = C1` reject: C1 → B1 → A1 pehle se chain hai. Message mein poora loop `A1 -> C1 -> B1 -> A1`. A1 abhi bhi `1`, aur C1 ke dependants khaali: graph ko haath nahi laga.
- `D1 = D1+1` aur `A5 = SUM(A1:A5)`: dono self-loop, dono pakde gaye. Range wala case interview mein sabse zyada miss hota hai.
- `B1 = G2`: G2 do raaste se B1 tak pahunchta hai (G1 aur C1 se), dono 2 kadam. BFS sorted precedents mein pehle C1 dekhta hai, isliye `B1 -> G2 -> C1 -> B1`.
- Itne rejections ke baad `A1 = 5` normal chala: `[B1, C1, G1, G2]`, aur G2 = 60 + 7 = 67. D1 khaali hai, kyunki reject hua formula kabhi likha hi nahi gaya tha.
- AST → text: `-(b2 - 3)` ke brackets bache, `(A1-B1)-(C1-D1)` mein sirf right wale bache, spaces aur lowercase normalize hue.
- Tax sheet: C2 ka `$E$2` teeno rows mein wahi raha, `A2*B2` khiske. C4 = 5 × 9.99 × 1.18 = 58.941. Running total `SUM($C$2:C2)` ka start fixed hai aur end khiskta hai: 118, 259.6, 318.541.
- Tax 0.05 kiya: `[C2, D2, C3, D3, C4, D4]`. D2 ready hote hi (C2 ke baad) row-major queue mein C3 se aage hai. C4 = 49.95 × 1.05 = 52.4475, D4 = 105 + 126 + 52.4475 = 283.4475.
- Multiplication table: ek formula `$A7*B$6`, `B7:D9` mein fill (source khud skip). D9 = `$A9*D$6` = 3 × 30 = 90.
- `J5 = J4*2` ko J1:J4 mein fill: J1 ke liye J4 chaar row upar jaata hai, row 0. Poora fill reject, J2 bhi khaali, kyunki formulas pehle banaye, likhe baad mein.
- `K1 = $K$4+1` ko K2:K4 mein fill: K2, K3 likh gaye, K4 khud ko padhta hai → cycle → K3, K2 wapas khaali. K4 ka dependant sirf K1 bacha.

::: tip
Interviewer pooche "fill partial apply ho jaaye toh?", toh do options bolo: (a) jo humne kiya, purane raw text ka undo stack; (b) pehle ek "dry run" graph pe saare naye edges daal ke ek baar cycle check. (b) zyada fast hai, (a) seedha aur `set` ka saara validation reuse karta hai. Live round mein (a) likho, (b) bolo.
:::

## Follow-up: recalculation cost

::: interview
"Ek cell ki value badalne pe kitna kaam hota hai? Aur agar user ek cell mein 50 baar type kare, ya 10,000 cells paste kare, toh?"
:::

**Level 3 ka kharcha.** `A` = affected cells, `E` = unke andar ke edges. Collect karna O(A + E), Kahn O(A + E) plus priority queue ka O(A log A) (sirf deterministic order ke liye; plain `ArrayDeque` se O(A + E)). Har evaluation apne formula ke size jitna. Do cheezein chupke se mehengi hain:

- **Range edges.** `SUM(A1:A10000)` ke 10,000 edges bante hain. Isliye demo mein range ki limit hai. Asli engine range ko ek edge ki tarah rakhta hai aur "H2 kin ranges ke andar hai" ek spatial index se poochta hai (scale section).
- **Har keystroke pe eager recompute.** 50 edits × 999 dependants = 49,950 evaluations, jabki user ne beech ki values kabhi dekhi hi nahi.

**Teen strategies**:

| Strategy | Write pe | Read pe | Kab theek |
|---|---|---|---|
| Eager (Level 3) | Saare dependants topological order mein | Map lookup | Chhoti sheets; har value hamesha taazi chahiye (alerts, export) |
| Dirty marking + lazy | Sirf dependants pe "dirty" flag; pehle se dirty mile toh ruk jao | Dirty hai toh inputs pehle compute, phir khud; flag hatao | Bade sheets, bahut edits, kam reads; sirf screen pe dikhne wale cells compute |
| Dirty + background recalc | Dirty mark, phir ek batch job saare dirty cells ek topological pass mein | Lookup (thoda purana ho sakta hai) | UI responsive rakhna; paste ke baad ek hi pass |

Dirty marking ka invariant: **dirty cell ke saare dependants bhi dirty hain**. Isi wajah se doosra edit pehle hi dirty cell pe ruk jaata hai, O(1). Neeche ka demo ek 1000-cell chain pe dono ko compare karta hai (toy engine, har formula = 1 + inputs ka sum):

```java run
import java.util.*;

public class Main {

    /** A toy sheet to count work: a formula cell's value = 1 + the sum of the cells it reads. */
    abstract static class Engine {
        final Map<String, List<String>> reads = new HashMap<>();
        final Map<String, List<String>> readers = new HashMap<>();
        final Map<String, Double> values = new HashMap<>();
        long evaluations, visits;

        void formula(String cell, String... inputs) {
            reads.put(cell, List.of(inputs));
            for (String in : inputs) readers.computeIfAbsent(in, k -> new ArrayList<>()).add(cell);
        }

        List<String> readersOf(String cell) { return readers.getOrDefault(cell, List.of()); }

        double compute(String cell) {
            evaluations++;
            double v = 1;
            for (String in : reads.get(cell)) v += valueOf(in);
            return v;
        }

        abstract void setNumber(String cell, double v);
        abstract double valueOf(String cell);
    }

    /** Level 3 style: every edit recomputes all dependants at once, in topological order. */
    static final class Eager extends Engine {
        @Override void formula(String cell, String... inputs) {
            super.formula(cell, inputs);
            values.put(cell, compute(cell));
        }

        @Override void setNumber(String cell, double v) {
            values.put(cell, v);
            Set<String> affected = new HashSet<>();
            Deque<String> stack = new ArrayDeque<>(readersOf(cell));
            while (!stack.isEmpty()) {
                String c = stack.pop();
                visits++;
                if (affected.add(c)) stack.addAll(readersOf(c));
            }
            Map<String, Integer> pending = new HashMap<>();
            Deque<String> ready = new ArrayDeque<>();
            for (String c : affected) {
                int n = 0;
                for (String p : reads.get(c)) if (affected.contains(p)) n++;
                pending.put(c, n);
                if (n == 0) ready.add(c);
            }
            while (!ready.isEmpty()) {
                String c = ready.poll();
                values.put(c, compute(c));
                for (String d : readersOf(c)) if (pending.merge(d, -1, Integer::sum) == 0) ready.add(d);
            }
        }

        @Override double valueOf(String cell) { return values.getOrDefault(cell, 0.0); }
    }

    /**
     * Dirty marking: an edit only marks dependants dirty, and stops at a cell that is already dirty
     * (invariant: every dependant of a dirty cell is dirty too). A read computes what it needs, once.
     */
    static final class Lazy extends Engine {
        private final Set<String> dirty = new HashSet<>();

        @Override void formula(String cell, String... inputs) {
            super.formula(cell, inputs);
            dirty.add(cell);
        }

        @Override void setNumber(String cell, double v) {
            values.put(cell, v);
            Deque<String> stack = new ArrayDeque<>(readersOf(cell));
            while (!stack.isEmpty()) {
                String c = stack.pop();
                visits++;
                if (dirty.add(c)) stack.addAll(readersOf(c));
            }
        }

        @Override double valueOf(String cell) {
            if (dirty.remove(cell)) values.put(cell, compute(cell));   // inputs get computed first, by recursion
            return values.getOrDefault(cell, 0.0);
        }
    }

    /** A1 is a number; A2 = 1 + A1, A3 = 1 + A2, ... A1000. Then 50 edits to A1. */
    static void run(Engine e, String name, String readCell) {
        e.setNumber("A1", 0);
        for (int r = 2; r <= 1000; r++) e.formula("A" + r, "A" + (r - 1));
        e.valueOf("A1000");
        e.evaluations = 0;
        e.visits = 0;
        for (int edit = 1; edit <= 50; edit++) e.setNumber("A1", edit);
        double v = e.valueOf(readCell);
        System.out.printf("%-6s read %-5s = %4.0f  evaluations %5d  graph visits %5d%n", name, readCell, v, e.evaluations, e.visits);
    }

    public static void main(String[] args) {
        System.out.println("Chain of 1000 cells, 50 edits to A1, then one read");
        run(new Eager(), "eager", "A1000");
        run(new Lazy(), "lazy", "A1000");
        run(new Eager(), "eager", "A10");
        run(new Lazy(), "lazy", "A10");
    }
}
```

```output
Chain of 1000 cells, 50 edits to A1, then one read
eager  read A1000 = 1049  evaluations 49950  graph visits 49950
lazy   read A1000 = 1049  evaluations   999  graph visits  1048
eager  read A10   =   59  evaluations 49950  graph visits 49950
lazy   read A10   =   59  evaluations     9  graph visits  1048
```

- Eager: 50 × 999 = 49,950 evaluations, chahe koi read kare ya na kare.
- Lazy: pehla edit 999 cells dirty karta hai, baaki 49 edits A2 pe hi ruk jaate hain (1 visit each) = 1,048 visits. Ek read = 999 evaluations, har cell ek baar.
- Sirf A10 padha (jo screen pe hai): 9 evaluations. Neeche ke 990 cells dirty hi rahe, jab tak koi scroll karke unhe na dekhe.

Lazy ke trade-offs bhi bolo: read ka latency badh gaya (pehla read poora chain chalata hai), recursive compute lambi chain pe stack uda sakta hai (iterative karo), aur **cycle detection phir bhi set pe hi chahiye**, warna lazy read infinite recursion mein jaayega. `NOW()`, `RAND()` jaise volatile functions har recalc pe dirty maane jaate hain. Paste/bulk edit pe saare changed cells ko ek saath multi-source Kahn mein do: ek pass, har dependant ek baar.

## What the interviewer grades

| Kya dekhte hain | Strong signal | Weak signal |
|---|---|---|
| Clarifying | Limits, number syntax, empty cell, "error exception ya value" pooche | Seedha code, `"NaN"` number ban gaya |
| Parsing | Column letters ka bijective base 26 sahi, address validation, grammar pehle bola | `charAt(0) - 'A'` sirf single letter, `split("+")` se formula "parse" |
| Modelling | Sealed `Value` aur `Expr`, AST ek baar parse, errors as values | Har read pe string parse, `Object value` + `instanceof` ka jungle |
| Absorbing change | Level 3 mein `Evaluator` aur `Parser` nahi badle, sirf `read` function badla | Har level pe `Sheet` ka rewrite |
| Graph | Reverse edges, empty cells ke edges, purane edges hatana, topological order | Har change pe poori sheet recompute, ya naive DFS (diamond double) |
| Cycles | Set pe hi reject, path ke saath, purana content safe, range self-loop bhi | `StackOverflowError` ko catch karke "cycle", ya mutation ke baad detect |
| Edge cases | Off-sheet fill, partial fill rollback, `A3:A1`, divide by zero, text in SUM | Sirf happy path |
| Communication | "Abhi cycle handle nahi, Level 4 mein" khud bola; complexity boli | Interviewer ne cycle test kiya tab pata chala |

## Common mistakes

- Column letters ko normal base 26 maanna: `Z` ke baad `BA`, ya `AA` = `A`.
- Number check ke liye `Double.parseDouble` + catch: `"NaN"`, `"Infinity"`, `"12d"` sab number ban jaate hain.
- 2D array `new Cell[16384][1048576]`, ya rows/cols ki choti fixed limit jo kabhi bataayi nahi.
- Formula ko har read pe string se evaluate karna, ya `split` / regex se "parse" karna; brackets aur precedence wahin toot jaate hain.
- `expression := term ('-' expression)` jaisa right-recursive rule: `2-3-4` = 3.
- Errors ke liye exceptions: ek `#DIV/0!` poori sheet ka render rok deta hai. Errors values hain, wo propagate hote hain.
- Dependency graph ka sirf ek direction rakhna (precedents), aur change pe poori sheet scan karke "kaun mujhe padhta hai" dhoondhna.
- Formula badalne pe purane edges na hatana: cell un cells pe bhi recompute hota rehta hai jinhe wo ab padhta hi nahi.
- Edges sirf maujood cells ke liye banana: `=SUM(H1:H3)` baad mein H2 bharne pe update nahi hota.
- Cycle detection mutation ke baad, ya bilkul nahi; aur range ke andar self-reference (`A5 = SUM(A1:A5)`) miss karna.

## Scale follow-up: huge sheets and many editors

::: interview
"Ab ye ek online spreadsheet hai: sheets mein lakhon bhare cells, aur ek hi sheet pe 20 log saath mein edit kar rahe hain. Kya badlega?"
:::

1. **Sparse storage pehle se sahi hai, ab chunks mein.** `Map<CellRef, Cell>` theek tha; badi sheet pe cells ko row-blocks ya column-chunks (jaise 1000 rows ka block) mein rakho taaki "A1:Z200 dikhao" sirf kuch blocks load kare. Storage mein raw input aur formula rakho; computed values cache hain, unhe dobara banaya ja sakta hai.
2. **Range dependencies compress karo.** `SUM(A1:A100000)` ke 1 lakh edges nahi: ek range-edge, aur ek spatial index (interval tree / R-tree jaisa, ya per-column sorted intervals) jo bataye "A500 kin ranges mein aata hai". Geo indexing wale ideas ([hld-24](#/topic/hld-24)) yahan bhi lagte hain, bas 2D grid pe.
3. **Collaborative editing = operations.** Client "cell set karo", "row 5 insert karo" jaise operations bhejta hai. Do log alag cells badlein toh koi conflict nahi. Ek hi cell pe do edit: server ka sequence number jeetta hai (last writer wins, per cell). Asli mushkil structural ops hain: kisi ne row 5 insert ki aur doosre ne saath mein B7 set kiya, toh doosre ka op B8 pe transform hona chahiye, aur saare formulas ke references bhi khisakne chahiye. Ye operational transformation wahi idea hai jo [Collaborative Editor](#/topic/hld-d11) design mein hai; live updates ke liye WebSockets ([hld-03](#/topic/hld-03)).
4. **Recompute server pe ya client pe?** Dono. Server ek sheet ka single sequencer hai (ek sheet ek owner/partition, [hld-11](#/topic/hld-11)): ops ko order deta hai, authoritative recompute karta hai, aur results broadcast karta hai. Client apna op turant locally apply karke dikhata hai (optimistic), aur server ka version aane pe reconcile karta hai. Consistency ki baat [hld-14](#/topic/hld-14) mein.
5. **Op log + snapshots.** Har op ek append-only log mein (version history aur undo free mein), aur har N ops pe snapshot taaki sheet kholne pe poora log replay na karna pade. Ye event sourcing hai ([hld-19](#/topic/hld-19)). Op ki unique id se retry pe duplicate apply nahi hota ([hld-17](#/topic/hld-17)).
6. **Recalc as a job.** Bade recalc (10 lakh dependants) request thread pe nahi: dirty mark karo, worker topological pass chalaye, aur pehle wo cells jo kisi ki screen pe hain. Results versioned hon taaki purana recalc naye ko overwrite na kare.

## Quick recap

- Pehle poocho: limits, number syntax, empty cell = 0, text in arithmetic, aur "error exception ya value".
- `CellRef(col, row)` + bijective base 26 (`n - 1` trick); `Map<CellRef, Cell>` sparse storage; `double` + 15-digit display, ledger ho toh `BigDecimal`.
- Sealed `Value` (`Num`, `Text`, `Empty`, `Err`) aur sealed `Expr` AST: compiler batata hai naya case kahan handle karna hai.
- Recursive descent: `expression → term → factor`, loops se left-associativity. Formula set pe ek baar parse; galat text = exception, cell unchanged.
- Calculation errors values hain: `#VALUE!`, `#DIV/0!` dependants tak bahte hain.
- Level 3: reverse edges (address pe keyed), purane edges hatao, affected subgraph pe Kahn. Diamond mein har cell ek baar.
- Level 4: set se pehle BFS cycle check, path ke saath; autofill = AST shift + print, `$` fixed; pehle saare formulas banao, phir likho, fail pe rollback.
- Cost: eager O(affected) har edit pe; dirty marking + lazy read sirf zaroori kaam karta hai.
- Scale: chunks + range index, ops + sequencer + OT for structural edits, op log + snapshots.

::: card
@q Column letters ko index mein kaise badloge, aur normal base 26 kyun galat hai?
@a Columns mein zero digit nahi hai (A = 1 ... Z = 26), ye bijective base 26 hai. Letters → index: `n = n*26 + (c - 'A' + 1)`, end mein `n - 1`. Index → letters: `n = index + 1`, phir loop mein digit `(n-1) % 26` aur `n = (n-1) / 26`. Normal base 26 mein A = 0 maano toh AA aur A dono 0 ho jaate hain.
:::

::: card
@q Spreadsheet value ke liye `double` ya `BigDecimal`?
@a Default `double`: formulas mein division aur averages hain, `BigDecimal` mein har jagah `MathContext` lagana padta. Problem sirf display ki hai, toh 15 significant digits tak round karke dikhao (`0.1+0.2` → 0.3). Ledger jaisa exact-money use case ho toh `Num` ke andar `BigDecimal`; value sealed type ke peeche hai, isliye change chhota rehta hai.
:::

::: card
@q Formula errors exception hon ya value?
@a Dono, alag cheezon ke liye. Formula ka text galat (`=A1+`) toh set pe exception, cell purana rehta hai. Calculation ki galti (`#DIV/0!`, `#VALUE!`) ek value hai jo dependants tak bahti hai; ek cell ki galti se poori sheet ka render nahi rukta.
:::

::: card
@q Recursive descent parser mein precedence aur associativity kaise aati hai?
@a Precedence nesting se: `expression` `term` ko bulata hai, `term` `factor` ko, toh `*` `+` se pehle bandhta hai. Left-associativity loop se: `left = term(); while (accept('-')) left = new BinOp('-', left, term())`. Right-recursive rule likha toh `2-3-4` = 3 ho jaata hai, sahi -5 hai.
:::

::: card
@q Formula ko AST mein kyun parse karte ho, string ko har baar evaluate kyun nahi?
@a Parse ek baar set pe hota hai aur syntax errors wahin pakde jaate hain. AST se precedents nikaalna (dependency graph ke liye), autofill ke liye references shift karna, aur wapas text banana, teeno aasaan ho jaate hain. String pe ye sab regex ka jugaad banta.
:::

::: card
@q Dependency graph ka kaun sa direction store karte ho?
@a Dono. Har formula cell apne precedents rakhta hai (kya padhta hai), aur sheet ek reverse map `dependents` rakhti hai (mujhe kaun padhta hai), jo change hone pe neeche jaane ke liye chahiye. Reverse map address pe keyed hai, taaki khaali cell ke bhi dependants hon.
:::

::: card
@q Diamond dependency (B1, C1 dono A1 padhte hain, D1 dono ko) mein recompute kaise karoge?
@a Pehle A1 ke saare transitive dependants collect karo, phir us subgraph pe Kahn's algorithm: cell tabhi chale jab uske saare affected precedents ho chuke hon. Order B1, C1, D1, aur D1 ek hi baar. Naive DFS D1 ko do baar chalata hai aur pehli baar purane C1 ke saath galat value banata hai.
:::

::: card
@q Cycle detection kahan aur kaise?
@a `set` mein, parse ke baad aur koi bhi edge badalne se pehle. Naye formula ke precedents se precedents ke edges pe BFS chalao; target mil gaya toh loop banega. `cameFrom` se path banake `CycleException` (jaise `A1 -> C1 -> B1 -> A1`), aur kuch bhi mutate nahi hua, isliye purana content safe.
:::

::: card
@q Autofill mein `$` kaise kaam karta hai?
@a Fill ka offset (dRow, dCol) har reference pe lagta hai, sirf us hisse pe jo `$` se fixed nahi. `A1` dono khiskte hain, `$A$1` kuch nahi, `$A1` sirf row, `A$1` sirf column. Implementation: AST shift karo, wapas text print karo, aur normal `set` se likho taaki validation aur recalculation reuse ho.
:::

::: card
@q Eager recompute aur dirty marking mein kya farak hai?
@a Eager har edit pe saare dependants turant recompute karta hai: reads free, par 50 edits = 50 poore passes. Dirty marking edit pe sirf flag lagata hai (already dirty mila toh ruk jaata hai), aur read pe sirf zaroori cells compute hote hain. Bade sheets aur tez typing ke liye dirty marking; cycle check phir bhi set pe hi.
:::

::: card
@q Multi-user online spreadsheet mein conflicts kaise handle hote hain?
@a Client operations bhejta hai, server ek sheet ke ops ko sequence karta hai. Alag cells pe edits mein conflict nahi; same cell pe server order (last writer wins). Row/column insert jaise structural ops pe concurrent ops aur formulas ke references transform karne padte hain (operational transformation). Client optimistic apply karta hai, server authoritative recompute karke broadcast karta hai.
:::

::: quiz
@q Column "AB" ka 0-based index kya hai (A = 0)?
@options
- 2
- 28
- 27
- 53
@answer 3
@explain A = 1, B = 2 (bijective digits): 1·26 + 2 = 28, minus 1 = 27. Normal base 26 (A = 0) wala 1 deta, jo galat hai.
:::

::: quiz
@q `=2-3-4` ka result, agar grammar `expression := term ('-' expression)?` (right-recursive) likha ho?
@options
- 3, aur ye bug hai; sahi -5 hai
- -5, sahi
- -9
- Parse error
@answer 1
@explain Right-recursive rule `2-(3-4)` = 3 banata hai. Subtraction left-associative hai: loop wala rule `(2-3)-4` = -5 deta hai.
:::

::: quiz
@q E1 = "hello" (text), A1 = 10. `=E1*2` aur `=SUM(A1, E1)` kya dikhayenge (hamari assumptions ke saath)?
@options
- 0 aur 10
- `#VALUE!` aur `#VALUE!`
- Exception aur 10
- `#VALUE!` aur 10
@answer 4
@explain Arithmetic mein text `#VALUE!` deta hai. SUM/MIN/MAX referenced text cells ko skip karte hain, isliye 10.
:::

::: quiz
@q B1 = A1*2, C1 = A1+10, D1 = B1+C1, E1 = D1/2. A1 badla. Topological recompute kitni evaluations karega?
@options
- 3
- 4
- 6
- 5
@answer 2
@explain B1, C1, D1, E1, har ek ek baar = 4. Naive DFS (B1, D1, E1, C1, D1, E1) 6 karta, aur beech mein D1 galat value bhi deta.
:::

::: quiz
@q B1 = A1+1, C1 = B1+1. Ab `A1 = C1` set kiya. Kya hona chahiye?
@options
- A1 = 3 ho jaata hai
- `CycleException` "A1 -> C1 -> B1 -> A1", aur A1 ka purana content wahi rehta hai
- `StackOverflowError`
- A1 set ho jaata hai, B1 aur C1 `#REF!` ho jaate hain
@answer 2
@explain C1 → B1 → A1 pehle se chain hai, toh A1 → C1 loop banata. Check mutation se pehle hai, isliye reject pe kuch nahi badla.
:::

::: quiz
@q C2 = `=A2*B2*(1+$E$2)` ko C5 tak fill kiya. C5 ka formula?
@options
- `=A2*B2*(1+$E$2)`
- `=A5*B5*(1+$E$5)`
- `=A5*B5*(1+$E$2)`
- `=A5*B5*(1+E5)`
@answer 3
@explain Offset 3 rows. `A2`, `B2` relative hain, toh A5, B5. `$E$2` dono taraf fixed, wahi rehta hai.
:::

::: quiz
@q B7 = `=$A7*B$6` ko D9 tak fill kiya. D9 ka formula?
@options
- `=$A9*D$6`
- `=$A7*D$6`
- `=$C9*D$8`
- `=$A9*B$6`
@answer 1
@explain Offset (2 rows, 2 cols). `$A7`: column fixed, row 7 → 9. `B$6`: row fixed, column B → D.
:::
