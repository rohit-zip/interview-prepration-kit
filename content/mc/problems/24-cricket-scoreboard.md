# Machine coding: Cricket Scoreboard

Cricket scoreboard sunne mein "bas runs jodna hai" lagta hai, aur yahi iska trap hai. Interviewer ko code se zyada **rules ki accuracy** dekhni hoti hai, aur rules mein bahut saare chhote kone hain:

1. **Legal vs illegal delivery**: wide aur no-ball over mein count nahi hote. Wide batter ki ball bhi nahi hai, par no-ball batter ki ball hai. Ek line galat aur overs "3.7" dikhne lagte hain.
2. **Kiske runs kiske khate mein**: byes aur leg-byes team ko milte hain, batter ko nahi, aur bowler ke against bhi nahi. Wide aur no-ball bowler ke against hain. Isi se maiden aur economy decide hote hain.
3. **Strike**: odd runs pe batters end badalte hain, over khatam hone pe bhi. Wicket pe naya batter strike pe. Last ball pe 1 run = agle over mein wahi batter strike pe.
4. **Bowler rules**: ek bowler lagatar do overs nahi daal sakta, aur har bowler ka overs quota hota hai.
5. **Display maths**: overs "4.3" decimal nahi hai (4 overs + 3 balls), toh economy = runs × 6 / balls, `runs / 4.3` nahi.

Upar se concurrency: ek scorer likh raha hai, hazaron viewers padh rahe hain. Viewer ko kabhi "runs 36 par batters ke runs 32" jaisa aadha-update scorecard nahi dikhna chahiye. Ye chapter [lld-04](#/topic/lld-04) ke process se poora solution banata hai; `java.time`, exceptions aur records ka toolkit [mc-02](#/topic/mc-02) mein hai, yahan dobara nahi.

## Problem statement

> Ek limited-overs cricket match ka live scoreboard banao. Do teams, har team ek innings batting karti hai. Scorer har delivery ka event deta hai ("1", "4", "W", "Wd", "Nb+4", "B2"...). System team ka score, wickets, overs, striker / non-striker, batting scorecard, bowling figures, extras aur fall of wickets maintain kare. Doosri innings target chase karti hai; match khatam hone pe result dikhao. In-memory, `main` se demo. 90 minute.

### Must-haves

1. **Ball events parse karo**: `0`–`6` (runs off the bat), `W` (wicket), `Wd` / `Wd+N` (wide, N runs bhaage), `Nb` / `Nb+N` (no-ball, N runs bat se), `B1`–`B6` (byes), `Lb1`–`Lb6` (leg byes). Galat event clearly reject.
2. **Team score**: runs/wickets aur overs "4.3" format mein.
3. **Striker / non-striker**: odd runs pe swap, over end pe swap, wicket pe batting order ka agla batter strike pe.
4. **Batting scorecard**: runs, balls, 4s, 6s, strike rate (2 decimals), dismissal ya "not out".
5. **Bowling figures**: overs, maidens, runs conceded, wickets, economy (2 decimals).
6. **Extras breakdown** (b, lb, w, nb) aur **fall of wickets** ("2-15 (a1, 1.4 ov)").
7. **Bowler rules**: har over se pehle bowler set karo; same bowler lagatar do overs nahi; overs quota per bowler.
8. **Innings end**: all out (10 wickets) ya overs khatam. Doosri innings target (first + 1) chase kare; target paar hote hi match khatam.
9. **Result**: "Team B won by 8 wickets", "Team A won by 12 runs", ya "Match tied".
10. **Concurrency**: ek scorer thread likhe, kai viewer threads padhein; viewer ko hamesha consistent scorecard dikhe.

### Good-to-haves

- **Free hit** no-ball ke baad (agli ball pe sirf run-out ho sakta hai).
- Dismissal types (caught, lbw, run out, stumped) aur fielder ka naam.
- Live listeners: commentary, push notifications.
- Undo last ball (scorer ki galti).
- Run rate, required run rate, partnership.

### Input format

Method calls: `match.startOver("b1")`, phir har delivery ke liye `match.ball("Nb+4")`, aur reads ke liye `match.snapshot()`. Demo mein ek over ek line hai:

```text
OVER b1: 1 4 Wd 0 Nb+4 2 W Lb1
OVER b2: 0 B1 0 W 0 0
OVER b3: 6 Wd+2 3 1 4 B2 1
```

Token ka grammar chhota hai, isliye parser alag class (`BallParser`) mein, jo string ko ek `Ball` value object mein badalta hai. Baaki system kabhi raw string nahi dekhta.

## Clarifying questions

Cricket ke rules interview mein **bol ke confirm karo**. Interviewer ko pata hai rules kitne hain; wo dekhta hai ki tum kaunse poochte ho.

| Sawaal | Humari assumption |
|---|---|
| Wide ka hisaab? | 1 run penalty (extras: wides), legal delivery **nahi** (over aage nahi badhta), batter ki ball **nahi**, bowler ke against. `Wd+2` = batters 2 bhaage = 3 wides. |
| No-ball ka hisaab? | 1 run penalty (extras: nb), legal delivery nahi. Par batter ne ball **face ki**: batter ki ball count hoti hai, aur `Nb+4` ke 4 runs batter ke (aur ek four). Bowler ke against 1 + 4 = 5. |
| Byes / leg byes? | Legal delivery, batter ki ball count (usne face ki), par runs **extras** mein, batter ke nahi, aur **bowler ke against nahi**. |
| Strike kab badalti hai? | Bhaage gaye runs odd hon (1, 3, 5) toh, chahe wo bat se hon, byes hon ya wide pe. Boundary (4, 6) pe nahi. Over ki 6th legal ball ke baad hamesha swap. |
| Wicket pe kya? | `W` = bowler ka wicket (bowled, caught, lbw...), batter 0 runs, ball count. Naya batter batting order se aata hai aur **strike pe** aata hai (crossing ke rules ignore). Run out extension mein. |
| Maiden kya hai? | Bowler ka poora over (6 legal balls) jisme bowler ke against 0 runs. Byes/leg byes chalte hain; wide ya no-ball ho gaya toh maiden nahi. |
| Overs aur economy? | Overs = `legalBalls / 6 + "." + legalBalls % 6`. Economy = runs × 6 / legal balls (2 decimals, HALF_UP). Strike rate = runs × 100 / balls faced. 0 balls pe "-". |
| Bowler ke rules? | Har over se pehle `startOver(bowler)`. Pichhle over wala bowler reject. Quota `maxOversPerBowler` (T20 mein 4, demo ke 3-over match mein 1). |
| Innings kab khatam? | 10 wickets (players − 1), ya overs poore, ya (doosri innings mein) target paar. |
| Result kaise likhein? | Chase jeeti: "won by (10 − wickets) wickets", balls bache hon toh "(2 balls left)". Defend kiya: "won by X runs". Barabar: "Match tied". Singular/plural sahi ("1 run"). |
| Rain, DLS, super over? | Out of scope. Super over extension mein bol sakte ho. |
| Time / timestamps? | Scoring ke liye time nahi chahiye. Commentary mein time chahiye ho toh injected `Clock` ([mc-02](#/topic/mc-02)), `now()` nahi. |
| Concurrency? | Ek match ka ek scorer (writer), bahut saare viewers (readers). Do scorers ho toh bhi data corrupt na ho. |

::: warn
Sabse common bug: wide ko batter ki ball gin lena, ya no-ball ko **na** ginna. Wide pe batter ne ball khel hi nahi sakta tha (pahunch se bahar), isliye uske balls nahi badhte. No-ball usne khela, isliye badhte hain. Strike rate isi pe tikta hai.
:::

## Entities and relationships

| Class | Bucket | Zimmedari |
|---|---|---|
| `BallParser` | Utility (parser) | `"Nb+4"` → `Ball`; galat token pe `ScoringException` |
| `Ball` + `BallType` | Value object (record + enum) | Ek delivery: legal hai ya nahi, batter runs, extras, bowler runs, strike swap |
| `MatchConfig` | Value object (record) | Overs, players per side, overs per bowler; validation |
| `Team` | Value object (record) | Naam + batting order |
| `BatterStats`, `BowlerStats` | Entity (mutable, private to innings) | Running counters |
| `Innings` | Aggregate | Score, wickets, legal balls, strike, current bowler, extras, FoW; saare rules yahan |
| `Match` | Service / aggregate root | Do innings, target, result, lock, snapshot publish, listeners |
| `Scorecard`, `InningsCard`, `BatterLine`, `BowlerLine`, `Extras`, `FallOfWicket` | Read model (records) | Immutable views; SR, economy, overs **computed** |
| `ScoreListener`, `HighlightsPrinter` | Observer | Har ball ke baad notify (commentary, push) |
| `ScoringException` | Exception | Rule violation ya galat input |

```mermaid
classDiagram
    class ScoreListener
    <<interface>> ScoreListener
    Match "1" *-- "1..2" Innings
    Match ..> BallParser : parses tokens
    BallParser ..> Ball : creates
    Match --> Scorecard : volatile snapshot
    Match o-- ScoreListener
    ScoreListener <|.. HighlightsPrinter
    Innings "1" *-- "2..11" BatterStats
    Innings "1" *-- "1..*" BowlerStats
    Innings ..> Ball : applies
    Innings ..> InningsCard : builds
    Scorecard "1" *-- "1..2" InningsCard
    Innings --> Team : batting and bowling
```

Do alag duniya hain: **write side** (`Innings` + mutable stats, sirf scorer chhoota hai) aur **read side** (`Scorecard` records, immutable, koi bhi thread padhe). Bahar ka koi code `BatterStats` ko seedha nahi dekhta.

## Design decisions and patterns

### 1. Parse once: token → `Ball` value object

`BallParser.parse("Nb+4")` ek `Ball(NO_BALL, 4)` deta hai. Iske baad saara "ye ball kya hai" ka gyaan `Ball` ke chhote methods mein hai:

| Method | RUNS | WICKET | WIDE | NO_BALL | BYE / LEG_BYE |
|---|---|---|---|---|---|
| `legal()` | ✓ | ✓ | ✗ | ✗ | ✓ |
| `facedByBatter()` | ✓ | ✓ | ✗ | ✓ | ✓ |
| `batterRuns()` | runs | 0 | 0 | runs | 0 |
| `extras()` | 0 | 0 | 1 + runs | 1 | runs |
| `bowlerRuns()` | runs | 0 | 1 + runs | 1 + runs | 0 |

Ye table hi poora rulebook hai. `Innings.apply` mein koi `if (type == WIDE && ...)` ka jungle nahi: wo bas `b.legal()`, `b.facedByBatter()`, `b.bowlerRuns()` poochta hai. Naya delivery type (penalty runs, `Nb` pe byes) = enum mein ek value + table mein ek column; `apply` almost untouched. `switch` exhaustive hai (koi `default` nahi), toh naya enum value daalte hi compiler `extras()` aur `code()` mein error dega: bhoolna mushkil.

Parser pure function hai: koi state nahi padhta. Isliye `Match.ball` usse **lock ke bahar** chalata hai.

### 2. `Innings` aggregate: rules ek jagah

Ek ball ek saath kai cheezein badalta hai: team total, extras, batter ke runs/balls/4s/6s, bowler ke runs/balls, strike, wickets, FoW, over end, maiden, innings end. Ye sab `Innings.apply(Ball)` mein ek fixed order mein hota hai:

1. Guard: bowler set hai?
2. Label ("1.4") pehle hi nikaal lo, kyunki ball ke baad `legalBalls` badal jaayega.
3. Runs aur extras, bowler runs, batter ki ball (agar faced), legal ball count.
4. Wicket → FoW, naya batter strike pe. Warna odd runs → swap.
5. Over complete (legal ball aur `legalBalls % 6 == 0`) → maiden check, swap, `lastOverBowler = bowler`, `bowler = null`.
6. Innings end: all out, target, ya overs.

Order matter karta hai: wicket aur over-end same ball pe ho (6th ball pe W), toh naya batter pehle striker end pe aata hai, phir over-end swap use non-striker bana deta hai. Real cricket mein bhi yahi hota hai.

`ballsInOver` alag field nahi rakha: wo hamesha `legalBalls % 6` hai. Do jagah ek hi sach rakhoge toh kabhi na kabhi drift hoga.

### 3. Read model computed, stored nahi

Strike rate, economy, overs string, extras total: ye sab `InningsCard`/`BatterLine`/`BowlerLine` ke **methods** hain jo counters se compute hote hain. Stored "strikeRate" field hota toh har ball pe update karna padta aur ek jagah bhoole toh galat. Counters (runs, balls) source of truth, baaki derived. Rates `BigDecimal.divide(x, 2, RoundingMode.HALF_UP)` se banti hain: `double` ke "33.333333333333336" ya rounding surprises nahi.

### 4. Immutable snapshot via volatile reference

Har write (ball ya `startOver`) ke baad `Match.publish()` poora `Scorecard` (records + `toList()` wali unmodifiable lists) banata hai aur **ek volatile write** se publish karta hai. Readers `snapshot()` se reference padhte hain: koi lock nahi, koi copy nahi, aur jo mila wo poora consistent hai kyunki wo kabhi badlega hi nahi. Detail Concurrency section mein.

Cost: har ball pe ~30 chhote objects. Ek real match mein ball har ~30 second mein aati hai; ye kuch bhi nahi hai. Aur readers ki taadaad (lakhon) se writer pe koi asar nahi.

### 5. Observer for live listeners

`ScoreListener.onBall(BallEvent)` ([Observer](#/topic/lld-09)). Demo ka `HighlightsPrinter` sirf FOUR / SIX / OUT print karta hai. Kal push notification, websocket broadcast ya commentary generator chahiye: nayi listener class, `Match` untouched (OCP). `BallEvent` mein label, bowler, batter, ball aur score-after hai, toh listener ko `Match` ke internals nahi chahiye.

### Jo humne jaan-boojh ke nahi kiya

- **`Ball` ki class hierarchy** (`WideBall extends Ball`...): behaviour ek chhoti table hai, enum + switch kaafi hai. Hierarchy tab jab har type ka behaviour bada ho.
- **State pattern for innings** (`NotStarted`, `InProgress`, `Complete` classes): states teen hain aur transitions do; ek `complete` flag aur `bowler == null` ("over ke beech nahi") kaafi saaf hain. Interviewer pooche toh bolo kab badloge: free hit, drinks break, rain delay jaise states aayein.
- **Getters pe `synchronized`** (live stats seedha padhna): har reader lock lega, aur alag-alag getters ke beech ball aa gayi toh torn read phir bhi.
- **Global singleton scoreboard**: `Match` instance per match, `main` mein banaya aur pass kiya.
- **`println` domain mein**: printing sirf `Main` aur listener (jo presentation adapter hai) mein.

### SOLID notes

- **SRP**: parsing `BallParser` mein, ball ki accounting `Ball` mein, rules `Innings` mein, publish/locking/result `Match` mein, formatting `Main` mein.
- **OCP**: naya listener = nayi class; naya delivery type = enum value + table.
- **DIP**: `Match` sirf `ScoreListener` interface jaanta hai.

## Java code

Poora solution ek file mein. Demo ek 3-over match khelta hai (har bowler 1 over), phir do 1-over matches (all out + win by runs, aur tie), phir ek 20-over match pe concurrency.

```java run
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.*;
import java.util.concurrent.*;

public class Main {

    // ========== errors ==========
    static class ScoringException extends RuntimeException {
        ScoringException(String message) { super(message); }
    }

    // ========== setup: config and teams ==========
    record MatchConfig(int overs, int playersPerSide, int maxOversPerBowler) {
        MatchConfig {
            if (overs < 1) throw new ScoringException("overs must be >= 1, got " + overs);
            if (playersPerSide < 2) throw new ScoringException("need at least 2 players a side");
            if (maxOversPerBowler < 1) throw new ScoringException("maxOversPerBowler must be >= 1");
        }
        int maxBalls() { return overs * 6; }
        int maxWickets() { return playersPerSide - 1; }       // the last batter cannot bat alone
    }

    record Team(String name, List<String> players) {          // players in batting order
        Team {
            players = List.copyOf(players);
            if (new HashSet<>(players).size() != players.size()) throw new ScoringException("duplicate player in " + name);
        }

        static Team of(String name, String prefix, int size) {
            List<String> p = new ArrayList<>();
            for (int i = 1; i <= size; i++) p.add(prefix + i);
            return new Team(name, p);
        }
    }

    // ========== one delivery: value object + parser ==========
    enum BallType { RUNS, WICKET, WIDE, NO_BALL, BYE, LEG_BYE }

    // runs = runs off the bat (RUNS, NO_BALL), runs run on a wide (beyond the 1 penalty), or byes / leg byes
    record Ball(BallType type, int runs) {
        boolean legal() { return type != BallType.WIDE && type != BallType.NO_BALL; }
        boolean facedByBatter() { return type != BallType.WIDE; }       // a no-ball IS a ball faced
        boolean wicket() { return type == BallType.WICKET; }
        int batterRuns() { return type == BallType.RUNS || type == BallType.NO_BALL ? runs : 0; }

        int extras() {
            return switch (type) {
                case WIDE -> 1 + runs;
                case NO_BALL -> 1;
                case BYE, LEG_BYE -> runs;
                case RUNS, WICKET -> 0;
            };
        }

        int total() { return batterRuns() + extras(); }
        int bowlerRuns() { return type == BallType.BYE || type == BallType.LEG_BYE ? 0 : total(); }
        boolean swapsStrike() { return runs % 2 == 1; }                 // batters crossed an odd number of times

        String code() {
            return switch (type) {
                case RUNS -> String.valueOf(runs);
                case WICKET -> "W";
                case WIDE -> runs == 0 ? "Wd" : "Wd+" + runs;
                case NO_BALL -> runs == 0 ? "Nb" : "Nb+" + runs;
                case BYE -> "B" + runs;
                case LEG_BYE -> "Lb" + runs;
            };
        }
    }

    static final class BallParser {                    // "4", "W", "Wd", "Wd+2", "Nb+4", "B2", "Lb1"
        private BallParser() {}

        static Ball parse(String token) {
            String t = token == null ? "" : token.trim();
            if (t.equals("W")) return new Ball(BallType.WICKET, 0);
            if (t.startsWith("Wd")) return new Ball(BallType.WIDE, plus(t.substring(2), token));
            if (t.startsWith("Nb")) return new Ball(BallType.NO_BALL, plus(t.substring(2), token));
            if (t.startsWith("Lb")) return new Ball(BallType.LEG_BYE, digit(t.substring(2), 1, token));
            if (t.startsWith("B")) return new Ball(BallType.BYE, digit(t.substring(1), 1, token));
            return new Ball(BallType.RUNS, digit(t, 0, token));
        }

        private static int plus(String rest, String token) {          // "" or "+N"
            if (rest.isEmpty()) return 0;
            if (!rest.startsWith("+")) throw bad(token);
            return digit(rest.substring(1), 0, token);
        }

        private static int digit(String s, int min, String token) {
            if (s.length() != 1 || !Character.isDigit(s.charAt(0))) throw bad(token);
            int r = s.charAt(0) - '0';
            if (r < min || r > 6) throw bad(token);
            return r;
        }

        private static ScoringException bad(String token) { return new ScoringException("unknown event: " + token); }
    }

    // ========== read-side views: immutable, computed from state ==========
    static String overs(int balls) { return balls / 6 + "." + balls % 6; }     // 22 balls -> "3.4"

    static String rate(int runs, int balls, int per) {                         // per 100 balls (SR) or per 6 (economy)
        if (balls == 0) return "-";
        return BigDecimal.valueOf((long) runs * per)
                .divide(BigDecimal.valueOf(balls), 2, RoundingMode.HALF_UP).toPlainString();
    }

    static String plural(int n, String word) { return n + " " + word + (n == 1 ? "" : "s"); }

    record BatterLine(String name, String status, int runs, int balls, int fours, int sixes) {
        String strikeRate() { return rate(runs, balls, 100); }
        boolean out() { return !status.equals("not out"); }
    }

    record BowlerLine(String name, int balls, int maidens, int runs, int wickets) {
        String overs() { return Main.overs(balls); }
        String economy() { return rate(runs, balls, 6); }                    // runs per 6 legal balls
    }

    record Extras(int byes, int legByes, int wides, int noBalls) {
        int total() { return byes + legByes + wides + noBalls; }
        @Override public String toString() {
            return total() + " (b " + byes + ", lb " + legByes + ", w " + wides + ", nb " + noBalls + ")";
        }
    }

    record FallOfWicket(int wicket, int score, String batter, String overs) {
        @Override public String toString() { return wicket + "-" + score + " (" + batter + ", " + overs + " ov)"; }
    }

    record InningsCard(int number, String team, int runs, int wickets, int legalBalls, int maxBalls, int maxWickets,
                       int target, String striker, String nonStriker, String bowler, List<BatterLine> batters,
                       List<BowlerLine> bowlers, Extras extras, List<FallOfWicket> fallOfWickets, boolean complete) {
        String overs() { return Main.overs(legalBalls); }
        String score() { return team + " " + runs + "/" + wickets + " (" + overs() + " ov)" + (wickets == maxWickets ? " all out" : ""); }
        int ballsLeft() { return maxBalls - legalBalls; }
        int need() { return target - runs; }
        BatterLine batter(String name) {
            return batters.stream().filter(b -> b.name().equals(name)).findFirst().orElseThrow();
        }
    }

    record Scorecard(long version, List<InningsCard> innings, String result) {
        InningsCard current() { return innings.get(innings.size() - 1); }
        boolean matchOver() { return result != null; }
    }

    // ========== Observer: live listeners (commentary, push, websockets) ==========
    record BallEvent(int innings, String label, String bowler, String batter, Ball ball, String score) {}

    interface ScoreListener { void onBall(BallEvent e); }

    static final class HighlightsPrinter implements ScoreListener {   // prints only boundaries and wickets
        @Override public void onBall(BallEvent e) {
            Ball b = e.ball();
            String what = b.wicket() ? "OUT" : b.batterRuns() == 6 ? "SIX" : b.batterRuns() == 4 ? "FOUR" : null;
            if (what != null)
                System.out.println("  " + e.label() + " " + e.bowler() + " to " + e.batter() + ": " + what
                        + " (" + b.code() + "), " + e.score());
        }
    }

    // ========== write side: mutable stats, owned by one Innings ==========
    static final class BatterStats {
        final String name;
        int runs, balls, fours, sixes;
        String dismissal;                                    // null = not out
        BatterStats(String name) { this.name = name; }
        BatterLine line() { return new BatterLine(name, dismissal == null ? "not out" : dismissal, runs, balls, fours, sixes); }
    }

    static final class BowlerStats {
        final String name;
        int balls, maidens, runs, wickets;                   // balls = legal deliveries only
        BowlerStats(String name) { this.name = name; }
        BowlerLine line() { return new BowlerLine(name, balls, maidens, runs, wickets); }
    }

    // ========== aggregate: one innings applies balls and enforces the rules ==========
    static final class Innings {
        final int number, target;                            // target 0 = first innings
        final Team batting, bowling;
        final MatchConfig cfg;
        private final Map<String, BatterStats> batters = new LinkedHashMap<>();   // in order of coming in
        private final Map<String, BowlerStats> bowlers = new LinkedHashMap<>();   // in order of first over
        private final List<FallOfWicket> fallOfWickets = new ArrayList<>();
        private String striker, nonStriker, bowler, lastOverBowler;
        private int nextBatter = 2, runs, wickets, legalBalls, overRuns, byes, legByes, wides, noBalls;
        private boolean complete;

        Innings(int number, Team batting, Team bowling, MatchConfig cfg, int target) {
            this.number = number; this.batting = batting; this.bowling = bowling; this.cfg = cfg; this.target = target;
            striker = comeIn(0);
            nonStriker = comeIn(1);
        }

        private String comeIn(int index) {
            String p = batting.players().get(index);
            batters.put(p, new BatterStats(p));
            return p;
        }

        void startOver(String name) {
            if (bowler != null) throw new ScoringException(bowler + " is bowling over " + (legalBalls / 6 + 1));
            if (!bowling.players().contains(name)) throw new ScoringException(name + " is not in " + bowling.name());
            if (name.equals(lastOverBowler)) throw new ScoringException(name + " bowled the previous over");
            BowlerStats s = bowlers.get(name);
            int done = s == null ? 0 : s.balls / 6;
            if (done >= cfg.maxOversPerBowler())
                throw new ScoringException(name + " has already bowled " + done + " of " + cfg.maxOversPerBowler() + " overs");
            bowlers.computeIfAbsent(name, BowlerStats::new);
            bowler = name;
            overRuns = 0;
        }

        BallEvent apply(Ball b) {
            if (bowler == null) throw new ScoringException("no bowler: call startOver first");
            String label = legalBalls / 6 + "." + (legalBalls % 6 + 1);   // a wide shares the next ball's label
            String batterName = striker, bowlerName = bowler;
            BatterStats bat = batters.get(striker);
            BowlerStats bowl = bowlers.get(bowler);

            runs += b.total();
            switch (b.type()) {
                case WIDE -> wides += b.extras();
                case NO_BALL -> noBalls += 1;                        // runs off the bat go to the batter
                case BYE -> byes += b.runs();
                case LEG_BYE -> legByes += b.runs();
                case RUNS, WICKET -> { }
            }
            bowl.runs += b.bowlerRuns();                            // byes and leg byes are not the bowler's fault
            overRuns += b.bowlerRuns();
            if (b.facedByBatter()) {
                bat.balls++;
                bat.runs += b.batterRuns();
                if (b.batterRuns() == 4) bat.fours++;
                if (b.batterRuns() == 6) bat.sixes++;
            }
            if (b.legal()) {
                legalBalls++;
                bowl.balls++;
            }
            if (b.wicket()) {
                wickets++;
                bowl.wickets++;
                bat.dismissal = "b " + bowlerName;
                fallOfWickets.add(new FallOfWicket(wickets, runs, batterName, overs(legalBalls)));
                striker = wickets < cfg.maxWickets() ? comeIn(nextBatter++) : null;   // new batter takes strike
            } else if (b.swapsStrike()) {
                swapStrike();
            }
            if (b.legal() && legalBalls % 6 == 0) {                   // over complete
                if (overRuns == 0) bowl.maidens++;
                swapStrike();
                lastOverBowler = bowler;
                bowler = null;                                       // next over needs startOver(...)
            }
            complete = wickets == cfg.maxWickets() || (target > 0 && runs >= target) || legalBalls == cfg.maxBalls();
            return new BallEvent(number, label, bowlerName, batterName, b, batting.name() + " " + runs + "/" + wickets);
        }

        private void swapStrike() {
            String t = striker;
            striker = nonStriker;
            nonStriker = t;
        }

        InningsCard card() {
            return new InningsCard(number, batting.name(), runs, wickets, legalBalls, cfg.maxBalls(), cfg.maxWickets(),
                    target, striker, nonStriker, bowler,
                    batters.values().stream().map(BatterStats::line).toList(),
                    bowlers.values().stream().map(BowlerStats::line).toList(),
                    new Extras(byes, legByes, wides, noBalls), List.copyOf(fallOfWickets), complete);
        }
    }

    // ========== the match: single writer (lock), many readers (volatile immutable snapshot) ==========
    static final class Match {
        private final Team first, second;
        private final MatchConfig cfg;
        private final List<Innings> innings = new ArrayList<>();                 // guarded by this
        private final List<ScoreListener> listeners = new CopyOnWriteArrayList<>();
        private long version;                                                     // guarded by this
        private volatile Scorecard snapshot;                                      // readers never lock

        Match(Team first, Team second, MatchConfig cfg) {
            for (Team t : List.of(first, second))
                if (t.players().size() != cfg.playersPerSide())
                    throw new ScoringException(t.name() + " has " + t.players().size() + " players, need " + cfg.playersPerSide());
            if (!Collections.disjoint(first.players(), second.players())) throw new ScoringException("a player is in both teams");
            this.first = first; this.second = second; this.cfg = cfg;
            innings.add(new Innings(1, first, second, cfg, 0));
            publish();
        }

        void addListener(ScoreListener l) { listeners.add(l); }

        Scorecard snapshot() { return snapshot; }                                 // lock-free, always consistent

        synchronized void startOver(String bowler) {
            requireLive();
            current().startOver(bowler);
            publish();
        }

        void ball(String token) {
            Ball b = BallParser.parse(token);                                      // pure: outside the lock
            synchronized (this) {
                requireLive();
                Innings inn = current();
                BallEvent e = inn.apply(b);
                if (inn.complete && innings.size() == 1) innings.add(new Innings(2, second, first, cfg, inn.runs + 1));
                publish();
                for (ScoreListener l : listeners) l.onBall(e);                    // in ball order (see Concurrency)
            }
        }

        private Innings current() { return innings.get(innings.size() - 1); }

        private void requireLive() { if (result() != null) throw new ScoringException("match is over: " + result()); }

        private String result() {
            if (innings.size() < 2 || !innings.get(1).complete) return null;
            Innings one = innings.get(0), two = innings.get(1);
            if (two.runs > one.runs) {
                int left = cfg.maxBalls() - two.legalBalls;
                return two.batting.name() + " won by " + plural(cfg.maxWickets() - two.wickets, "wicket")
                        + (left > 0 ? " (" + plural(left, "ball") + " left)" : "");
            }
            if (one.runs > two.runs) return one.batting.name() + " won by " + plural(one.runs - two.runs, "run");
            return "Match tied";
        }

        private void publish() {                     // build the whole immutable card, then one volatile write
            snapshot = new Scorecard(++version, innings.stream().map(Innings::card).toList(), result());
        }
    }

    // ========== driver ==========
    public static void main(String[] args) throws Exception {
        Match m = new Match(Team.of("Team A", "a", 11), Team.of("Team B", "b", 11), new MatchConfig(3, 11, 1));
        m.addListener(new HighlightsPrinter());

        System.out.println("-- innings 1: Team A bats, 3 overs, 1 over per bowler (listener prints highlights)");
        over(m, "b1", "1 4 Wd 0 Nb+4 2 W Lb1");
        over(m, "b2", "0 B1 0 W 0 0");
        System.out.println("  rule check before over 3:");
        attempt(() -> m.startOver("b2"));
        over(m, "b3", "6 Wd+2 3 1 4 B2 1");
        System.out.println("-- scorecard, innings 1");
        printCard(m.snapshot().innings().get(0));

        InningsCard chase = m.snapshot().current();
        System.out.println("-- innings 2: " + chase.team() + " need " + chase.need() + " off " + chase.ballsLeft() + " balls");
        over(m, "a10", "4 6 1 W 2 1");
        over(m, "a11", "Nb 4 W 1 6 Wd 1 0");
        System.out.println("  live view: " + live(m.snapshot().current()));
        System.out.println("  rule checks before over 3:");
        attempt(() -> m.ball("4"));
        attempt(() -> m.startOver("a11"));
        attempt(() -> m.startOver("a10"));
        attempt(() -> m.startOver("z9"));
        m.startOver("a9");
        attempt(() -> m.startOver("a8"));
        attempt(() -> m.ball("X7"));
        attempt(() -> m.ball("Nb+9"));
        for (String t : "Lb1 4 2 1".split(" ")) m.ball(t);
        System.out.println("-- scorecard, innings 2");
        printCard(m.snapshot().innings().get(1));
        System.out.println("-- result: " + m.snapshot().result());
        attempt(() -> m.ball("1"));
        attempt(() -> new MatchConfig(0, 11, 4));

        System.out.println("-- short matches: 1 over, 3 players a side (2 wickets = all out)");
        quickMatch("6 W 1 W", "4 1 0 W 0 1");
        quickMatch("6 W 1 W", "6 0 0 0 0 1");

        System.out.println("-- concurrency: 1 scorer thread, 4 reader threads, a 20-over match");
        concurrencyDemo();
    }

    static void over(Match m, String bowler, String balls) {
        m.startOver(bowler);
        for (String t : balls.split(" ")) m.ball(t);
    }

    static void quickMatch(String first, String second) {
        Match m = new Match(Team.of("Team C", "c", 3), Team.of("Team D", "d", 3), new MatchConfig(1, 3, 1));
        over(m, "d1", first);
        over(m, "c1", second);
        Scorecard s = m.snapshot();
        System.out.println("  " + s.innings().get(0).score() + " | " + s.innings().get(1).score() + " -> " + s.result());
    }

    // Fixed ball sequence; bowlers rotate through players 7..11 of the fielding side (4 overs each).
    static final String[] PATTERN = "1 0 4 2 Wd 0 6 1 B1 0 3 1 Lb2 0 W 2 Nb+1 1".split(" ");

    static void score(Match m) {
        int i = 0;
        Scorecard s;
        while (!(s = m.snapshot()).matchOver()) {
            InningsCard c = s.current();
            if (c.bowler() == null) m.startOver((c.number() == 1 ? "b" : "a") + (7 + c.legalBalls() / 6 % 5));
            else m.ball(PATTERN[i++ % PATTERN.length]);
        }
    }

    static void concurrencyDemo() throws Exception {
        MatchConfig t20 = new MatchConfig(20, 11, 4);
        Match live = new Match(Team.of("Team A", "a", 11), Team.of("Team B", "b", 11), t20);
        CountDownLatch go = new CountDownLatch(1);
        List<Future<Boolean>> readers = new ArrayList<>();
        try (ExecutorService pool = Executors.newFixedThreadPool(5)) {
            for (int r = 0; r < 4; r++) {
                readers.add(pool.submit(() -> {
                    go.await();
                    long last = 0;
                    boolean ok = true;
                    while (true) {
                        Scorecard s = live.snapshot();
                        if (s.version() < last || !consistent(s)) ok = false;
                        last = s.version();
                        if (s.matchOver()) return ok;
                        Thread.onSpinWait();
                    }
                }));
            }
            pool.submit(() -> { go.await(); score(live); return null; });
            go.countDown();
        }                                                                   // close() waits for all tasks
        boolean allOk = true;
        for (Future<Boolean> f : readers) allOk &= f.get();

        Match replay = new Match(Team.of("Team A", "a", 11), Team.of("Team B", "b", 11), t20);
        score(replay);
        Scorecard s = live.snapshot();
        System.out.println("  " + s.innings().get(0).score() + " | " + s.innings().get(1).score());
        System.out.println("  result: " + s.result() + ", snapshots published: " + s.version());
        System.out.println("  4 readers saw only consistent, in-order snapshots: " + allOk);
        System.out.println("  final snapshot equals single-threaded replay: " + s.equals(replay.snapshot()));
    }

    // Invariants every published snapshot must satisfy.
    static boolean consistent(Scorecard s) {
        for (InningsCard c : s.innings()) {
            int batRuns = c.batters().stream().mapToInt(BatterLine::runs).sum();
            int bowlerBalls = c.bowlers().stream().mapToInt(BowlerLine::balls).sum();
            long outs = c.batters().stream().filter(BatterLine::out).count();
            if (c.runs() != batRuns + c.extras().total() || c.legalBalls() != bowlerBalls
                    || c.wickets() != c.fallOfWickets().size() || c.wickets() != outs) return false;
        }
        return true;
    }

    static String live(InningsCard c) {
        BatterLine s = c.batter(c.striker()), n = c.batter(c.nonStriker());
        return c.score() + " | " + s.name() + "* " + s.runs() + "(" + s.balls() + "), " + n.name() + " " + n.runs()
                + "(" + n.balls() + ") | need " + c.need() + " off " + c.ballsLeft() + " balls";
    }

    static void printCard(InningsCard c) {
        System.out.println("  " + c.score());
        System.out.printf("  %-7s %-8s %3s %3s %3s %3s %7s%n", "batter", "", "R", "B", "4s", "6s", "SR");
        for (BatterLine b : c.batters())
            System.out.printf("  %-7s %-8s %3d %3d %3d %3d %7s%n", b.name(), b.status(), b.runs(), b.balls(), b.fours(), b.sixes(), b.strikeRate());
        System.out.println("  extras " + c.extras());
        StringJoiner fow = new StringJoiner(", ");
        c.fallOfWickets().forEach(f -> fow.add(f.toString()));
        System.out.println("  fall of wickets: " + fow);
        System.out.printf("  %-7s %5s %3s %3s %3s %7s%n", "bowler", "O", "M", "R", "W", "Econ");
        for (BowlerLine b : c.bowlers())
            System.out.printf("  %-7s %5s %3d %3d %3d %7s%n", b.name(), b.overs(), b.maidens(), b.runs(), b.wickets(), b.economy());
    }

    static void attempt(Runnable action) {
        try {
            action.run();
            System.out.println("  ok");
        } catch (ScoringException e) {
            System.out.println("  ScoringException - " + e.getMessage());
        }
    }
}
```

```output
-- innings 1: Team A bats, 3 overs, 1 over per bowler (listener prints highlights)
  0.2 b1 to a2: FOUR (4), Team A 5/0
  0.4 b1 to a2: FOUR (Nb+4), Team A 11/0
  0.5 b1 to a2: OUT (W), Team A 13/1
  1.4 b2 to a1: OUT (W), Team A 15/2
  rule check before over 3:
  ScoringException - b2 bowled the previous over
  2.1 b3 to a3: SIX (6), Team A 21/2
  2.4 b3 to a3: FOUR (4), Team A 32/2
-- scorecard, innings 1
  Team A 35/2 (3.0 ov)
  batter             R   B  4s  6s      SR
  a1      b b2       1   3   0   0   33.33
  a2      b b1      10   5   2   0  200.00
  a3      not out   14   8   1   1  175.00
  a4      not out    1   3   0   0   33.33
  extras 9 (b 3, lb 1, w 4, nb 1)
  fall of wickets: 1-13 (a2, 0.5 ov), 2-15 (a1, 1.4 ov)
  bowler      O   M   R   W    Econ
  b1        1.0   0  13   1   13.00
  b2        1.0   1   0   1    0.00
  b3        1.0   0  18   0   18.00
-- innings 2: Team B need 36 off 18 balls
  0.1 a10 to b1: FOUR (4), Team B 4/0
  0.2 a10 to b1: SIX (6), Team B 10/0
  0.4 a10 to b2: OUT (W), Team B 11/1
  1.1 a11 to b3: FOUR (4), Team B 19/1
  1.2 a11 to b3: OUT (W), Team B 19/2
  1.4 a11 to b1: SIX (6), Team B 26/2
  live view: Team B 28/2 (2.0 ov) | b1* 18(5), b4 1(2) | need 8 off 6 balls
  rule checks before over 3:
  ScoringException - no bowler: call startOver first
  ScoringException - a11 bowled the previous over
  ScoringException - a10 has already bowled 1 of 1 overs
  ScoringException - z9 is not in Team A
  ScoringException - a9 is bowling over 3
  ScoringException - unknown event: X7
  ScoringException - unknown event: Nb+9
  2.2 a9 to b4: FOUR (4), Team B 33/2
-- scorecard, innings 2
  Team B 36/2 (2.4 ov)
  batter             R   B  4s  6s      SR
  b1      not out   18   6   1   2  300.00
  b2      b a10      0   1   0   0    0.00
  b3      b a11      7   5   1   0  140.00
  b4      not out    8   5   1   0  160.00
  extras 3 (b 0, lb 1, w 1, nb 1)
  fall of wickets: 1-11 (b2, 0.4 ov), 2-19 (b3, 1.2 ov)
  bowler      O   M   R   W    Econ
  a10       1.0   0  14   1   14.00
  a11       1.0   0  14   1   14.00
  a9        0.4   0   7   0   10.50
-- result: Team B won by 8 wickets (2 balls left)
  ScoringException - match is over: Team B won by 8 wickets (2 balls left)
  ScoringException - overs must be >= 1, got 0
-- short matches: 1 over, 3 players a side (2 wickets = all out)
  Team C 7/2 (0.4 ov) all out | Team D 6/1 (1.0 ov) -> Team C won by 1 run
  Team C 7/2 (0.4 ov) all out | Team D 7/0 (1.0 ov) -> Match tied
-- concurrency: 1 scorer thread, 4 reader threads, a 20-over match
  Team A 205/7 (20.0 ov) | Team B 200/8 (20.0 ov)
  result: Team A won by 5 runs, snapshots published: 311
  4 readers saw only consistent, in-order snapshots: true
  final snapshot equals single-threaded replay: true
```

Output check karo (ye numbers haath se verify kiye hain, neeche dry run bhi hai):

- **Innings 1 total**: batters 1 + 10 + 14 + 1 = 26, extras 9 → 35. Bowlers 13 + 0 + 18 = 31, plus byes 3 aur leg byes 1 (jo bowler ke nahi) → 35. Dono hisaab milte hain.
- **Strike rates**: a1 1 × 100 / 3 = 33.33, a2 10 × 100 / 5 = 200.00, a3 14 × 100 / 8 = 175.00.
- **Maiden**: b2 ke over mein `B1` se team ko 1 run mila, par bowler ke against 0, toh 1.0-1-0-1 (wicket maiden).
- **Wides**: `Wd` = 1, `Wd+2` = 3, total w 4. `Nb+4`: nb 1 extras mein, 4 a2 ke (a2 ke do fours mein se ek), bowler ke against 5.
- **Innings 2**: target 36. a9 ne 4 legal balls (0.4) mein 7 diye: economy 7 × 6 / 4 = 10.50 (galat formula `7 / 0.4` = 17.50 hota). Batters 18 + 0 + 7 + 8 = 33, extras 3 → 36.
- **b3 ki balls**: 2, 1, `Nb`, 4, W = 5 balls, kyunki no-ball face ki hui ball hai. SR 7 × 100 / 5 = 140.00.
- **Result**: 10 − 2 = 8 wickets, 18 − 16 = 2 balls left.
- **Short matches**: 3 players a side, toh 2 wickets = all out (aakhri batter akela nahi khelta). Team C 7/2 all out 0.4 overs mein; Team D 6 pe ruki → "won by 1 run" (singular). Doosre mein 7 = 7 → tie.
- **Concurrency**: 311 snapshots = 1 (match banne pe) + 40 `startOver` + 270 deliveries. Team A 205/7, Team B 200/8: fixed sequence hai, toh har run mein same. Reader threads kitni baar padhte hain ye har run alag hai, isliye wo print nahi hota; sirf guaranteed aggregates.

## Walkthrough

### Over 1 ka dry run (`b1: 1 4 Wd 0 Nb+4 2 W Lb1`)

Start: striker a1, non-striker a2.

| # | Event | Label | Striker | Batter effect | Team | b1 runs | Legal balls | Strike after |
|---|---|---|---|---|---|---|---|---|
| 1 | `1` | 0.1 | a1 | a1 1(1) | 1/0 | 1 | 1 | odd → a2 |
| 2 | `4` | 0.2 | a2 | a2 4(1), 4s 1 | 5/0 | 5 | 2 | a2 |
| 3 | `Wd` | 0.3 | a2 | koi ball nahi | 6/0 | 6 | 2 | a2 |
| 4 | `0` | 0.3 | a2 | a2 4(2) | 6/0 | 6 | 3 | a2 |
| 5 | `Nb+4` | 0.4 | a2 | a2 8(3), 4s 2 | 11/0 | 11 | 3 | a2 |
| 6 | `2` | 0.4 | a2 | a2 10(4) | 13/0 | 13 | 4 | a2 |
| 7 | `W` | 0.5 | a2 | a2 out 10(5) | 13/1 | 13 | 5 | a3 (naya, strike pe) |
| 8 | `Lb1` | 0.6 | a3 | a3 0(1) | 14/1 | 13 | 6 | odd → a1, over end → a3 |

Dekho: wide aur no-ball ke baad label aage nahi badha (0.3 do baar, 0.4 do baar), kyunki label agli legal ball ka number hai. Over 8 deliveries ka tha par 6 legal. Last ball `Lb1` pe do swaps hue (odd run, phir over end), toh a3 hi agle over mein strike pe aaya. FoW "1-13 (a2, 0.5 ov)": wicket ke waqt team 13 aur 5 legal balls.

### Over 2: wicket maiden with a bye

`b2: 0 B1 0 W 0 0`. `B1` pe a3 ki ball count hui (usne face ki), team ko 1 run, a3 ke runs 0, strike badli (odd). Bowler ka `overRuns` 0 hi raha, toh 6th legal ball pe `bowl.maidens++`. Agar is over mein ek `Wd` hota, toh `overRuns` 1 hota aur maiden nahi.

### Bowler rules

Over 2 ke baad `startOver("b2")` → "b2 bowled the previous over", kyunki `lastOverBowler` b2 hai. Innings 2 mein over 3 se pehle chaar checks ek saath dikhte hain:

1. `ball("4")` bina bowler ke: over khatam hote hi `bowler = null` hua tha. Scorer ko har over explicitly shuru karna padta hai, warna galat bowler ke khate mein ball chali jaayegi.
2. `a11`: pichhla over usi ka.
3. `a10`: quota 1 over, already 1 (balls / 6 = 1).
4. `z9`: fielding team (Team A) mein hai hi nahi.

Phir a9 ne over shuru kiya, aur beech mein `startOver("a8")` → "a9 is bowling over 3". Galat token (`X7`, `Nb+9`) parser hi rok deta hai, lock tak pahunchte hi nahi.

### Innings change aur result

`Match.ball` mein: ball apply hone ke baad pehli innings complete hui toh turant `new Innings(2, second, first, cfg, runs + 1)` ban jaata hai. Target 36. Doosri innings mein har ball ke baad `runs >= target` check hota hai, isliye 2.4 pe b4 ka single lagte hi innings (aur match) khatam. `result()` sirf state se nikalta hai: chase jeeti toh `maxWickets − wickets` aur bache balls; warna runs ka farak; barabar toh tie. Match khatam hone ke baad koi bhi write: "match is over: ...".

### Live view

`live(card)`: "Team B 28/2 (2.0 ov) | b1* 18(5), b4 1(2) | need 8 off 6 balls". Ye poora snapshot se banta hai: striker ka naam card mein hai, uski line `batter(name)` se. Over 2 ki last ball (`0` by b4) ke baad over-end swap se b1 strike pe aaya.

### Har class kyun hai

- `Ball` taaki ek delivery ka matlab ek jagah ho (table upar); `Innings` ko token ka format nahi pata.
- `BatterStats`/`BowlerStats` mutable aur private: sirf `Innings` badalta hai. Bahar sirf `BatterLine`/`BowlerLine` jaate hain.
- `Innings` aggregate: ek ball ke saare effects ek method mein, ek order mein.
- `Match`: do innings ko jodta hai (target, result), aur concurrency ka ek hi darwaza hai.
- `Scorecard` records: readers ke liye; `equals` free (replay check isi se hota hai).

## Concurrency

### Kya bigad sakta hai

Scorer thread ek ball apply kar raha hai, aur viewer thread usi waqt scorecard padh raha hai. Agar viewer live `Innings` ke fields seedha padhe:

1. **Torn read**: team runs 36 ho chuke, par batter ke runs abhi 32 → 33 nahi hue. Viewer ko "36 = 33 + 3" ka hisaab nahi milta.
2. **Visibility**: plain fields hain; bina happens-before ke viewer thread purani value dekhta rahe, ya ek field nayi aur doosri purani ([mt-03](#/topic/mt-03)).
3. **Corrupt structure**: scorer `LinkedHashMap` mein naya batter daal raha hai aur viewer usi map pe iterate kar raha hai → `ConcurrentModificationException` ya ajeeb state.
4. **Do scorers** (backup device): dono ek saath `ball()` karein toh counters ka lost update, ya ek ball do baar.

### Humara fix: single writer lock + immutable snapshot

| Concern | Mechanism |
|---|---|
| Ek ball ke saare effects atomic | `Match.ball` / `startOver` ka body `synchronized (this)` mein |
| Readers ko lock nahi chahiye | `publish()` poora `Scorecard` banata hai, phir `volatile` field mein **ek** write |
| Visibility | Volatile write → baad ka volatile read: happens-before. Reader ko poora bana hua object dikhta hai |
| Snapshot kabhi na badle | Records (final fields) + `toList()` / `List.copyOf` (unmodifiable). Mutable stats kabhi bahar nahi jaate |
| Versions order mein | `version` lock ke andar badhta hai aur ek hi volatile variable mein publish hota hai; ek variable ke writes ka order sab readers ko same dikhta hai |
| Parsing | Pure function, lock ke bahar |
| Listeners | `CopyOnWriteArrayList`; ball ke order mein notify |

Demo isko prove karta hai: 4 reader threads lagatar `snapshot()` padhte hain aur har snapshot pe invariants check karte hain (team runs = batter runs + extras, legal balls = bowlers ki balls ka sum, wickets = FoW = out batters, version kabhi peeche nahi). Saath mein final snapshot ko ek fresh match pe single-threaded replay se `equals` karte hain. Ye sab har run mein `true` hona **guaranteed** hai, timing chahe jo ho. Agar `publish` ki jagah readers live `Innings.card()` bina lock ke bulaate, toh invariant check kabhi-kabhi fail hota (flaky, jo concurrency bug ki pehchaan hai).

::: tip
Is pattern ka naam bolo: **"copy-on-write snapshot"** ya "immutable snapshot published through a volatile reference". Single writer, many readers wale har problem (config reload, routing table, leaderboard top-10) mein yahi kaam aata hai.
:::

### Listener lock ke andar kyun?

Listeners `synchronized` block ke andar notify hote hain, taaki unhe balls **usi order** mein milein jisme apply hue (commentary mein "OUT" se pehle "FOUR" ulta na aaye). Trade-off: slow listener scorer ko rokega. Production mein listener ke andar sirf event ko ek queue mein daalo (per-listener single-thread executor), jo order bhi rakhta hai aur scorer ko block bhi nahi karta. Lock ke bahar notify karna chaho toh do scorer threads ke beech order ki guarantee khatam: tab `BallEvent` mein version daalo aur consumer reorder kare.

### Do scorers: last-writer-wins nahi chahiye

`synchronized` data corrupt nahi hone deta, par **semantics** ka sawaal bachta hai: do devices ne same ball do baar bheji toh do balls lag jaayengi. Fix: optimistic concurrency. API `ball(token, expectedVersion)`: lock ke andar `if (version != expectedVersion) throw new ScoringException("stale scorer")`. Jo device purane version pe tha, wo reject hoga aur refresh karega. HTTP mein yahi `If-Match` / ETag hai; idempotency ka bada version [hld-17](#/topic/hld-17) mein.

### Alternatives

| Approach | Pros | Cons |
|---|---|---|
| Volatile immutable snapshot (humara) | Readers lock-free, kabhi block nahi; snapshot ko cache/serialize karna aasaan | Har write pe naya object graph (yahan sasta) |
| `ReentrantReadWriteLock` | Readers parallel; write pe copy nahi | Har read lock leta hai aur phir bhi copy karni padti hai (lock ke bahar use karna hai toh); bahut readers pe writer starvation ka risk (non-fair mode) |
| `StampedLock` optimistic read | Read path pe almost zero cost | Code tricky (validate, retry, sab fields local mein copy); fields kai hain toh galti aasaan ([mt-04](#/topic/mt-04)) |
| Single writer thread + queue | Scorer devices sirf events queue mein daalein; ek thread apply kare, koi lock nahi | Async API; scorer ko result baad mein milta hai |
| Har counter `AtomicInteger` | Har counter sahi | Multi-field invariant (runs = batters + extras) phir bhi toot-ta hai; torn reads wahi |

::: interview
"Ye scoreboard 5 crore log dekh rahe hain, kaise scale karoge?" Scorer ka write ek service pe (per match ek partition, toh per match single writer). Har ball ke baad naya snapshot version ke saath ek pub-sub topic pe ([hld-18](#/topic/hld-18)); edge servers usse websockets / SSE se clients tak push karte hain ([hld-03](#/topic/hld-03)). Polling clients ke liye snapshot ko version ke saath CDN pe 1–2 second cache ([hld-06](#/topic/hld-06)). Client ke paas version hai, toh purana (out-of-order) update ignore kar deta hai. Yahi wo immutable snapshot hai, bas network ke paar.
:::

## Extensions the interviewer will ask for

### 1. "Free hit add karo"

No-ball ke baad agli delivery free hit hai: us pe batter sirf run out ho sakta hai. Aur agar free-hit ball khud wide ya no-ball ho, toh free hit agli ball pe bhi chalta hai. `Innings` mein ek `freeHit` flag:

```java nocheck
// inside Innings.apply, before anything changes:
if (freeHit && b.wicket() && !b.isRunOut())
    throw new ScoringException("free hit: only a run out is allowed");
// ... apply the ball as before ...
// after it: a no-ball starts a free hit; a legal ball uses it up; a wide keeps it alive
if (b.type() == BallType.NO_BALL) freeHit = true;
else if (b.legal()) freeHit = false;
```

`BallEvent` mein `freeHit` daalo taaki commentary "FREE HIT" dikha sake. Ye naya state hai; agar aise states badhein (drinks, review pending), tab State pattern ki baat karo.

### 2. "Dismissal types aur run outs"

`W` ki jagah `W:c:b5` (caught by b5), `W:lbw`, `W:ro:ns:1` (non-striker run out, 1 run poora hua). `Ball` mein ek `Dismissal(Kind kind, String fielder, boolean nonStriker)`. Rules: run out ka wicket **bowler ko nahi** milta; run out pe out batter non-striker bhi ho sakta hai, aur completed runs batter ke khate mein jaate hain; stumping wide pe bhi ho sakti hai. `apply` mein `bowl.wickets++` sirf `kind.creditsBowler()` pe, aur out batter = `nonStriker ? nonStriker : striker`. FoW aur scorecard status ("c b5 b b3", "run out (b7)") `Dismissal` se banenge.

### 3. "Scorer ne galat ball daal di, undo karo"

Mutable counters ko ulta chalana (har field ka reverse) bug-prone hai. Better: `Match` har applied token ek **event log** mein rakhe. Undo = log se aakhri event hatao aur innings ko shuru se **replay** karo (deterministic hai, demo ka replay check yahi prove karta hai). Ek innings max ~150 deliveries ki hai, replay microseconds ka. Ye event sourcing ka chhota roop hai ([hld-19](#/topic/hld-19)): log source of truth, scorecard derived. Undo ke baad naya snapshot naye version ke saath publish, aur listeners ko `onUndo` event.

### 4. "Live commentary aur notifications"

Nayi `ScoreListener` classes: `CommentaryWriter` (har ball ki line), `PushNotifier` (sirf wickets, 50s, 100s, result). Milestone detect karne ke liye listener ko batter ke runs chahiye: `BallEvent` mein snapshot ka reference daal do (immutable hai, safe). Slow listeners ko async executor pe chalao (Concurrency section). `Match` mein zero change.

### 5. "Run rate, required rate, partnerships"

Sab read model mein: `InningsCard.runRate()` = runs × 6 / legalBalls, `requiredRate()` = need × 6 / ballsLeft (2 decimals, same `rate()` helper). Partnership: FoW ke beech ka farak (current score − last FoW score), ya `Innings` mein `partnershipRuns/Balls` jo wicket pe reset ho. Koi naya rule nahi, sirf views.

### 6. "Tie pe super over"

`MatchConfig(overs = 1, playersPerSide = 3, ...)` ke saath ek naya mini `Match` (2 wickets = all out, yahi demo ke short matches hain). Bas batting order ulta (jo team doosre batting karti thi wo pehle) aur `result()` mein "won the super over". Code reuse isi liye hua kyunki overs aur players config mein hain, hardcoded 20 aur 11 nahi.

## Common mistakes

- **Wide ko batter ki ball ginna**, ya no-ball ko **na** ginna. Strike rate galat.
- **Wide/no-ball ko legal ball ginna**: overs "0.7" ya over 7 balls pe khatam.
- **Byes/leg byes batter ko de dena** ya bowler ke runs mein jodna. Maiden aur economy dono galat.
- **Maiden = team ne 0 runs diye**: nahi, bowler ke against 0 runs. Bye wala over bhi maiden ho sakta hai; wide wala nahi.
- **Economy = runs / 4.3**: overs decimal nahi hai. Runs × 6 / balls.
- **Over end pe strike swap bhool jaana**, ya wicket pe naya batter non-striker end pe bhejna.
- **Next over ke bowler ka check nahi**: same bowler lagatar, ya quota se zyada.
- **Target pe `>` ki jagah `>=`** (ya ulta): target = first innings + 1, aur `runs >= target` pe match khatam. Barabar score = tie, jeet nahi.
- **"won by 10 − wickets" ko hardcode** karna jab players per side config hai; aur "1 runs" jaisa plural.
- **Strike rate / economy ko field mein store karna**: ek jagah update bhoole toh galat. Counters se compute.
- **Readers ko live mutable objects dena**: torn reads. Immutable snapshot do.
- **`double` se rates**: "33.333333333333336". `BigDecimal` HALF_UP 2 decimals, ya integer maths.

## Quick recap

- Token → `BallParser` → `Ball(type, runs)`; ek chhoti table batati hai legal, faced, batter runs, extras, bowler runs.
- Wide: 1 + N extras, not legal, not faced, bowler ke against. No-ball: 1 extra, not legal, **faced**, bat ke runs batter ke, sab bowler ke against. Byes/leg byes: legal, faced, extras mein, bowler ke nahi.
- Odd runs pe swap; over end pe swap; wicket pe naya batter strike pe.
- Maiden = 6 legal balls, bowler runs 0. Economy = runs × 6 / balls. SR = runs × 100 / balls. Overs = balls / 6 "." balls % 6.
- Bowler: har over `startOver`, lagatar do nahi, quota.
- Innings end: all out (players − 1), overs, ya target (first + 1). Result: wickets bache, runs ka farak, ya tie.
- `Innings` aggregate mein saare rules; `Match` mein lock, innings change, result, publish.
- Single writer + many readers: immutable `Scorecard` volatile reference se publish; readers lock-free aur hamesha consistent.
- Listeners (Observer) ball ke order mein; slow wale async.

::: card
@q Wide aur no-ball mein scoring ka farak kya hai?
@a Dono illegal deliveries hain: over aage nahi badhta, 1 run penalty extras mein, aur dono bowler ke against. Farak batter pe: wide batter ki ball **nahi** hai (pahunch se bahar), no-ball batter ne face ki, toh uski ball count hoti hai aur `Nb+4` ke 4 runs (aur four) batter ke. `Wd+2` = 3 wides, sab extras.
:::

::: card
@q Byes aur leg byes kahan jaate hain?
@a Team total aur extras mein. Batter ke runs mein nahi (bat se nahi lage), par ball batter ki count hoti hai. Bowler ke runs conceded mein **nahi** (wicketkeeper/fielding ki galti maani jaati hai). Isliye `B4` wala over bhi bowler ka maiden ho sakta hai. Odd byes pe strike badalti hai.
:::

::: card
@q Strike kab badalti hai?
@a Jab batters odd number of runs bhaagein (1, 3, 5), chahe bat se, byes, leg byes ya wide pe. Boundary (4, 6) pe nahi. Har over ki 6th legal ball ke baad hamesha swap. Wicket pe naya batter striker end pe. Last ball pe single = wahi batter agle over mein bhi strike pe (do swaps).
:::

::: card
@q Maiden over kya hai aur kaise check karte ho?
@a Bowler ka poora over (6 legal balls) jisme bowler ke against 0 runs. Byes/leg byes count nahi hote; wide ya no-ball ho toh maiden nahi (wo bowler ke runs hain). Code mein `overRuns` (sirf `bowlerRuns()`) over shuru pe 0, aur 6th legal ball pe `overRuns == 0` → maidens++.
:::

::: card
@q Overs notation aur economy kaise nikalte ho?
@a Sirf legal balls gino. Overs = `balls / 6 + "." + balls % 6` (22 balls = "3.4"). Ye decimal nahi hai, isliye economy = runs × 6 / balls (7 runs off 4 balls = 10.50), `runs / 0.4` nahi. Strike rate = runs × 100 / balls faced. Dono 2 decimals, `BigDecimal` HALF_UP, 0 balls pe "-".
:::

::: card
@q Result kaise decide karte ho?
@a Target = first innings + 1. Chase karti team ne `runs >= target` kiya toh "won by (players − 1 − wickets) wickets", aur bache balls. Chase poora nahi hua (overs khatam ya all out) toh pehli team "won by (r1 − r2) runs". Barabar toh "Match tied". Singular/plural sahi ("1 run").
:::

::: card
@q Bowler ke kaunse rules enforce karte ho?
@a Har over se pehle `startOver(bowler)`; over ke beech doosra startOver reject. Bowler fielding team ka ho. Pichhle over wala bowler lagatar nahi (`lastOverBowler`). Quota: `balls / 6 >= maxOversPerBowler` toh reject (T20 mein 4). Over khatam hote hi `bowler = null`, toh bina bowler ke ball reject.
:::

::: card
@q Is design mein kaunse classes aur kyun?
@a `BallParser` token ko `Ball` value object banata hai (legal, faced, batterRuns, extras, bowlerRuns). `Innings` aggregate ek ball ke saare effects ek order mein lagata hai (rules ek jagah). `Match` do innings, target, result, lock aur publish sambhalta hai. `Scorecard` records read model hain jisme SR, economy, overs computed. `ScoreListener` Observer.
:::

::: card
@q Ek scorer, lakhon viewers: concurrency kaise handle ki?
@a Writes `synchronized` (ek ball ke saare effects atomic). Har write ke baad poora immutable `Scorecard` banake ek `volatile` field mein publish. Readers sirf reference padhte hain: lock-free, kabhi block nahi, aur volatile ki happens-before guarantee se poora bana object dikhta hai. Snapshot kabhi badalta nahi, toh torn read impossible.
:::

::: card
@q `ReadWriteLock` ke bajaye volatile snapshot kyun?
@a RW lock mein har reader lock leta hai, aur data lock ke bahar use karna ho toh copy phir bhi karni padti hai; bahut readers pe writer starve ho sakta hai. Snapshot mein copy ek baar (write pe) banti hai aur saare readers share karte hain. Writes kam (ek ball per ~30 s), reads bahut: copy-on-write snapshot best fit. Writes bahut zyada aur state badi ho tab RW lock ya StampedLock socho.
:::

::: card
@q Scorer ki galti undo kaise karoge?
@a Applied tokens ka event log rakho. Undo = aakhri event hatao aur innings shuru se replay karo (deterministic, ~150 deliveries, microseconds). Counters ko haath se ulta karna bug-prone hai. Log source of truth, scorecard derived: event sourcing ka chhota roop. Undo ke baad naya version publish aur listeners ko undo event.
:::

::: quiz
@q Over ki deliveries: `1 Wd 4 Nb 0 2`. Is over ke baad bowler ke overs (pehle 0.0 the) kya dikhenge?
@options
- 1.0
- 0.6
- 0.4
- 0.5
@answer 3
@explain Legal balls sirf `1`, `4`, `0`, `2` = 4. Wide aur no-ball count nahi hote. Overs = 4 / 6 = 0, remainder 4 → "0.4". "0.6" kabhi dikhta hi nahi: 6th legal ball pe "1.0" ho jaata hai.
:::

::: quiz
@q Ek bowler ne 0.4 overs (4 legal balls) mein 7 runs diye. Economy?
@options
- 17.50
- 7.00
- 10.50
- 1.75
@answer 3
@explain Economy = runs × 6 / legal balls = 42 / 4 = 10.50. `7 / 0.4` = 17.50 galat hai kyunki "0.4" ka matlab 4 balls hai, 0.4 over nahi (asal mein 4/6 = 0.667 over).
:::

::: quiz
@q Kaunsa over bowler ka maiden hai?
@options
- `0 0 Wd 0 0 0 0`
- `0 0 B4 0 0 0`
- `0 0 Nb 0 0 0 0`
- `0 0 0 0 0` (innings khatam, 5 balls)
@answer 2
@explain Byes bowler ke against nahi, toh `B4` wale over mein bowler runs 0 aur 6 legal balls: maiden. Wide aur no-ball bowler ke runs hain, toh wo maiden nahi. Aur maiden ke liye poora over (6 legal balls) chahiye.
:::

::: quiz
@q Striker a2 ne `Nb+4` khela. Kya sahi hai?
@options
- a2: 4 runs, 0 balls; extras 5; bowler 1 run
- a2: 4 runs, 1 ball, 1 four; extras nb 1; bowler ke against 5; legal ball count nahi badha
- a2: 0 runs; extras 5; bowler 5 runs
- a2: 5 runs, 1 ball; bowler 5 runs; legal ball count badha
@answer 2
@explain No-ball batter ki face ki hui ball hai, aur bat ke runs batter ke (four bhi). Penalty 1 extras (nb) mein. Bowler ke against 1 + 4 = 5. Par delivery legal nahi, toh over aage nahi badhta.
:::

::: quiz
@q Over ki 6th legal ball: striker a1, non-striker a2, a1 ne 1 run liya. Agle over ki pehli ball kaun khelega?
@options
- a2
- a1
- Naya batter
- Jo bowler chune
@answer 2
@explain Single pe swap (a2 strike pe), phir over end pe swap (a1 wapas strike pe). Do swaps ek doosre ko cancel karte hain.
:::

::: quiz
@q Team A ne 150 banaye. Team B ne 7 wickets khoke 19.2 overs mein 151 bana liye (20-over match, 11 players). Result?
@options
- Team B won by 7 wickets
- Team B won by 1 run
- Team B won by 3 wickets (4 balls left)
- Team B won by 4 balls
@answer 3
@explain Chase jeeti toh wickets mein: 10 − 7 = 3. Bache balls: 120 − 116 = 4. "Won by runs" sirf tab jab pehle batting karne wali team defend kare.
:::

::: quiz
@q Scorer har ball ke baad naya immutable `Scorecard` banake `volatile` field mein daalta hai. Viewer thread bina lock ke `snapshot()` padhta hai. Kya guaranteed hai?
@options
- Kuch nahi, bina lock ke read hamesha unsafe hai
- Viewer ko ya purana ya naya poora snapshot milta hai, kabhi aadha nahi; aur volatile se latest publish dikhta hai
- Viewer har ball ka snapshot zaroor dekhega
- Sirf `AtomicReference` se ye safe hota, `volatile` se nahi
@answer 2
@explain Volatile write → read happens-before deta hai, aur object publish se pehle poora bana aur kabhi badalta nahi, toh torn read impossible. Par viewer beech ke snapshots skip kar sakta hai (wo jab padhta hai tab ka latest milta hai). `AtomicReference` andar se yahi volatile semantics hai; CAS ki zaroorat tab jab kai writers hon.
:::
