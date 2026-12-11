# Machine coding: Library Management

Library Management sunne mein "college project" lagta hai, isliye log ise halke mein lete hain aur wahi galti karte hain jo interviewer dhoondh raha hota hai: **book aur book copy ko ek hi class bana dena**. "Effective Java" ek book hai; library ki shelf pe uski teen physical copies hain, har ek ka apna barcode, apna status, apna borrower. Ye ek modelling decision poore design ko seedha ya ulta kar deta hai.

Iske baad asli maza: borrowing limits, issue/return/renew, **reservation queue** (copy wapas aaye toh agle member ke liye hold), **fines** jo ek strategy se calculate hon aur ek manual clock se test hon, search, aur ek concurrency sawaal jo pakka aata hai: **"aakhri copy do members ek saath issue karein toh?"** Process wahi [lld-04](#/topic/lld-04) wala. Patterns: Strategy (fines, [lld-09](#/topic/lld-09)), aggregate + per-title lock, aur member limit ke liye CAS ([mt-05](#/topic/mt-05)).

## Problem statement

> Ek library ka software banao. Library mein books hain, har book ki ek ya zyada copies. Members books issue karte hain, return karte hain, renew karte hain. Copy na ho toh reserve kar sakte hain; copy wapas aane pe queue ke pehle member ke liye kuch din hold rahe. Late return pe fine. Members title, author ya subject se search kar sakein. In-memory, `main` se demo.

### Must-haves

1. **Book vs BookItem**: catalog entry (ISBN, title, author, subject) aur physical copies (barcode, status).
2. **Members** with type-based limits: STUDENT max 2 books, 14 din; FACULTY max 5, 30 din.
3. **Issue / return / renew.** Renew max 2 baar, overdue loan renew nahi, aur agar us book pe reservations hain toh renew nahi.
4. **Reservations**: copy available na ho toh FIFO queue. Return pe copy queue ke pehle member ke liye **hold** (3 din). Hold expire ho toh agle member ko, queue khaali ho toh shelf pe.
5. **Fines**: late return pe, strategy se (aaj per day per member type, ek cap ke saath). Unpaid fine ho toh naya issue nahi.
6. **Manual clock**: din aage badha ke late return, hold expiry test ho.
7. **Search** by title, author, subject (words se, case-insensitive).
8. **Concurrency**: aakhri copy pe do members ek saath issue karein toh ek hi ko mile; ek member parallel requests se limit cross na kare.

### Good-to-haves

- Notifications (hold ready, due date reminder).
- Lost/damaged book, uska fine.
- Librarian/admin roles.
- Multiple branches.

## Clarifying questions

- **Reserve kab allowed hai?** Sirf jab koi copy AVAILABLE na ho. Copy shelf pe hai toh "issue kar lo". Ek member ek book pe ek hi baar queue mein.
- **Hold kitne din?** 3 din (config). Is beech sirf wahi member wo copy issue kar sakta hai; doosre ko "on hold for another member".
- **Hold expire hone pe check kaun karega?** Lazy: jab bhi us title pe koi operation ho (issue, reserve, status), pehle expired holds process hote hain. Real system mein ek nightly job bhi chalega; dono same method call karenge.
- **Renew ka naya due date?** Purani due date + loan period (renew ke din se nahi), taaki same din do baar renew karne se kuch ajeeb na ho. Overdue loan renew nahi: pehle return aur fine.
- **Fine ka rule?** STUDENT Rs 10/din, FACULTY Rs 5/din, cap Rs 500 per loan. Fine rupees mein (`long`), paise nahi chahiye. Strategy interface ke peeche, kyunki library committee isko badalti rehti hai.
- **Fine hone pe kya block hota hai?** Koi bhi unpaid fine ho toh naya issue nahi. Return aur renew allowed.
- **Search ka matlab?** Query ke saare words us field mein hone chahiye (AND), case-insensitive. Results title se sorted. Partial word (prefix) good-to-have.
- **Date kahan se?** `LibraryClock` interface; demo mein `ManualClock` jo 1 Jan 2026 se shuru hota hai aur `advanceDays` se aage badhta hai.
- **Ek member ek hi book ki do copies le sakta hai?** Assume nahi karega; demo mein check nahi kiya, extension mein ek line.

```text
ASSUMPTIONS
1. Single JVM, in-memory. Book = catalog entry (ISBN); BookItem = physical copy (barcode).
2. STUDENT: 2 books, 14 days, Rs 10/day. FACULTY: 5 books, 30 days, Rs 5/day. Fine cap Rs 500 per loan.
3. Reserve only when no copy is AVAILABLE; FIFO queue per ISBN; a returned copy is held 3 days for the head.
4. Expired holds are processed lazily on any operation on that title.
5. Renew: max 2, not when overdue, not when the title has reservations; due += loan period.
6. Any unpaid fine blocks new issues.
OUT OF SCOPE: lost/damaged books, notifications, branches, payments.
```

## Entities and relationships

| Class | Bucket | Zimmedari |
|---|---|---|
| `Book` | Value object (record) | ISBN, title, author, subject: catalog ki entry |
| `BookItem` | Entity | Ek physical copy: barcode, status, hold kiske liye aur kab tak |
| `Holdings` | Aggregate (entity) | Ek ISBN ki saari copies + reservation queue, ek lock ke neeche |
| `CopyStatus`, `SearchField` | Enums | AVAILABLE / ISSUED / ON_HOLD; TITLE / AUTHOR / SUBJECT |
| `MemberType` | Enum with data | Max books, loan days |
| `Member` | Entity | Active loans (CAS), fine due |
| `Loan` | Entity | Copy, member, due date, renewals |
| `ReturnReceipt` | Value object | Days late, fine, hold kiske liye |
| `Catalog` | Index | ISBN → Book, aur har field ka word → ISBNs index |
| `FinePolicy` / `PerDayCappedFine` | Strategy | Fine ka rule |
| `LibraryClock` / `ManualClock` | Strategy | "Aaj kaunsa din hai" |
| `LibraryService` | Service | Issue, return, renew, reserve, search; steps ka order aur undo |

```mermaid
classDiagram
    class FinePolicy
    <<interface>> FinePolicy
    class LibraryClock
    <<interface>> LibraryClock
    LibraryService --> Catalog
    LibraryService o-- Holdings
    LibraryService o-- Member
    LibraryService o-- Loan
    LibraryService --> FinePolicy
    LibraryService --> LibraryClock
    Catalog o-- Book
    Holdings --> Book
    Holdings *-- BookItem
    Loan --> Member
    Loan ..> BookItem : barcode
    Member --> MemberType
    FinePolicy <|.. PerDayCappedFine
```

### Book vs BookItem: kyun alag

| | `Book` | `BookItem` |
|---|---|---|
| Kya hai | Catalog entry, "Effective Java, 3rd ed." | Shelf pe ek copy, barcode `EJ-1` |
| Identity | ISBN | Barcode |
| Badalta hai? | Nahi (immutable record) | Haan: status, hold |
| Search kispe? | Book pe | Nahi |
| Issue kispe? | Nahi | Copy pe |

Ek hi class rakhte toh ya toh har copy ke liye title/author duplicate hota, ya ek "Book" ke andar `int availableCopies` hota, aur tab "kaunsi copy kiske paas hai, kab wapas aayegi, kaunsi kharab hai" ka jawab hi nahi milta. Interviewer is distinction ko pehle 10 minute mein dekhna chahta hai.

## Design decisions and patterns

### `Holdings`: ek title ka aggregate

Ek ISBN ki copies aur us ISBN ki reservation queue **saath badalti hain**: copy return hui toh queue ka head nikla aur copy uske liye ON_HOLD hui. Ye do objects ka ek invariant hai ("agar queue khaali nahi, toh koi copy AVAILABLE nahi hogi"), isliye dono ek class (`Holdings`) mein, **ek lock** ke neeche. Ye DDD ka "aggregate" idea hai: jo cheezein ek saath consistent rehni chahiye, unka ek boundary aur ek entry point.

Faayda: issue ka "copy chuno" step, return ka "next ko hold do" step aur hold expiry, teeno `Holdings` ke synchronized methods hain. Alag titles ka kaam parallel chalta hai, kyunki lock per title hai, global nahi.

`BookItem` ke fields package-private aur mutable hain, par ye sirf `Holdings` ke andar badalte hain (uske lock ke neeche). Bahar koi `BookItem` ka reference leta hi nahi; service ko barcode string milti hai. Ye encapsulation aggregate ke level pe hai, har chhoti class pe getter/setter ki rasm nahi.

### Member limit: CAS, lock nahi

Member ki limit (`activeLoans < maxBooks`) ek integer pe invariant hai, toh `AtomicInteger` pe CAS loop: padho, check karo, `compareAndSet(n, n + 1)`. Issue ka flow:

1. `member.takeSlot()` (limit ka slot lo, CAS).
2. `holdings.checkout(...)` (copy chuno, title lock).
3. Step 2 fail ho toh `member.releaseSlot()` (undo).

Do alag locks (member aur title) **nested nahi** hain. Agar hum member lock ke andar title lock lete aur kahin aur title lock ke andar member lock, toh deadlock ka darwaza khul jaata ([mt-11](#/topic/mt-11)). "Slot pehle lo, fail pe wapas do" wala chhota compensation us risk ko hata deta hai.

### Fines: Strategy + clock

`FinePolicy.fine(daysLate, memberType)` interface. Aaj `PerDayCappedFine`: rate member type se, cap Rs 500. Kal committee bole "pehle 7 din Rs 5, uske baad Rs 20" (slab), ya "exam ke hafte mein double", toh nayi class, `main` ki ek line. Fine ka calculation **return ke din** hota hai: `daysLate = due se aaj tak ke din`, aur wo din `LibraryClock` se aata hai. `LocalDate.now()` code mein kahin nahi; isliye "17 din baad return" ek line ka `clock.advanceDays(17)` hai.

### Search: chhota inverted index

`Catalog` har field ke liye `word → set of ISBNs` map rakhta hai (`addBook` pe words lowercase karke). Query ke har word ka set nikaal ke intersection (AND). Ye wahi inverted index hai jo search engines ka base hai ([hld-25](#/topic/hld-25)), bas chhota. Kuch sau books ke liye stream filter bhi chalta, par index dikhata hai ki tum scale ke baare mein soch rahe ho, aur code utna hi hai.

### Rules kahan rehte hain

| Rule | Class |
|---|---|
| Kisi aur ke hold wali copy issue nahi | `Holdings.checkout` |
| Reserve sirf jab koi copy available na ho | `Holdings.reserve` |
| Return pe next member ko hold, expiry pe aage | `Holdings.passOn`, `expireHolds` |
| Max books | `Member.takeSlot` (CAS) |
| Renew: max 2, overdue nahi | `Loan.renew` |
| Renew: reservations ho toh nahi | `LibraryService.renew` (do aggregates ko dekhta hai) |
| Unpaid fine pe issue nahi | `LibraryService.issue` |
| Fine kitna | `FinePolicy` |

### Jo jaan-boojh ke nahi kiya

- **State pattern for BookItem**: copy ke 3 states hain aur transitions `Holdings` ke chaar private methods mein hain. State classes yahan overkill hain. LOST/DAMAGED/IN_REPAIR aayein aur har state ka behaviour alag ho, tab socho.
- **Observer for "hold ready" notification**: return receipt mein `heldFor` aata hai; notification ek listener ban sakta hai (extension).
- **Repository interfaces**: sab `ConcurrentHashMap` service ke andar. "DB pe le jao" pucha jaaye toh `LoanRepository` jaise interfaces nikaalna seedha hai.

## Java code

Ek file. Round mein `catalog/`, `circulation/` (Holdings, Loan), `member/`, `fine/`, `service/` packages.

```java run
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;

// ========== exceptions ==========
class LibraryException extends RuntimeException {
    LibraryException(String message) { super(message); }
}

class NoCopyAvailableException extends LibraryException {
    NoCopyAvailableException(String title) { super("no copy of " + title + " available; reserve it"); }
}

class LimitReachedException extends LibraryException {
    LimitReachedException(String member, int max) { super(member + " reached the limit of " + max + " books"); }
}

// ========== clock ==========
interface LibraryClock { LocalDate today(); }

final class ManualClock implements LibraryClock {
    private final AtomicReference<LocalDate> today;
    ManualClock(LocalDate start) { today = new AtomicReference<>(start); }
    public LocalDate today() { return today.get(); }
    void advanceDays(long days) { today.updateAndGet(d -> d.plusDays(days)); }
}

// ========== catalog: books (titles) ==========
record Book(String isbn, String title, String author, String subject) {}

enum SearchField { TITLE, AUTHOR, SUBJECT }

final class Catalog {
    private final Map<String, Book> byIsbn = new ConcurrentHashMap<>();
    private final Map<SearchField, Map<String, Set<String>>> index = new EnumMap<>(SearchField.class);

    Catalog() { for (SearchField f : SearchField.values()) index.put(f, new ConcurrentHashMap<>()); }

    void add(Book b) {
        byIsbn.put(b.isbn(), b);
        addTokens(SearchField.TITLE, b.title(), b.isbn());
        addTokens(SearchField.AUTHOR, b.author(), b.isbn());
        addTokens(SearchField.SUBJECT, b.subject(), b.isbn());
    }

    // Every word of the query must match (AND); results sorted by title.
    List<Book> search(SearchField field, String query) {
        Set<String> hits = null;
        for (String token : tokens(query)) {
            Set<String> isbns = index.get(field).getOrDefault(token, Set.of());
            if (hits == null) hits = new HashSet<>(isbns); else hits.retainAll(isbns);
        }
        if (hits == null) return List.of();
        return hits.stream().map(byIsbn::get).sorted(Comparator.comparing(Book::title)).toList();
    }

    Book book(String isbn) {
        Book b = byIsbn.get(isbn);
        if (b == null) throw new LibraryException("unknown isbn " + isbn);
        return b;
    }

    private void addTokens(SearchField f, String text, String isbn) {
        for (String t : tokens(text)) index.get(f).computeIfAbsent(t, k -> ConcurrentHashMap.newKeySet()).add(isbn);
    }

    private static List<String> tokens(String text) {
        return Arrays.stream(text.toLowerCase(Locale.ROOT).split("[^a-z0-9]+")).filter(s -> !s.isEmpty()).toList();
    }
}

// ========== copies, holds and the reservation queue of one title ==========
enum CopyStatus { AVAILABLE, ISSUED, ON_HOLD }

final class BookItem {                                                  // one physical copy, guarded by its Holdings
    final String barcode;
    CopyStatus status = CopyStatus.AVAILABLE;
    String heldFor;
    LocalDate holdUntil;

    BookItem(String barcode) { this.barcode = barcode; }
}

final class Holdings {                                                  // aggregate: copies + queue share one lock
    private final Book book;
    private final int holdDays;
    private final List<BookItem> copies = new ArrayList<>();
    private final Deque<String> waiting = new ArrayDeque<>();          // member ids, FIFO

    Holdings(Book book, int holdDays) { this.book = book; this.holdDays = holdDays; }

    synchronized void addCopy(String barcode) { copies.add(new BookItem(barcode)); }

    // Pick a copy for this member: their own hold first, else a free copy. Never someone else's hold.
    synchronized String checkout(String memberId, LocalDate today) {
        expireHolds(today);
        for (BookItem c : copies) {
            if (c.status == CopyStatus.ON_HOLD && memberId.equals(c.heldFor)) return issue(c);
        }
        for (BookItem c : copies) {
            if (c.status == CopyStatus.AVAILABLE) return issue(c);
        }
        boolean heldForOthers = copies.stream().anyMatch(c -> c.status == CopyStatus.ON_HOLD);
        if (heldForOthers) throw new LibraryException(book.title() + " is on hold for another member");
        throw new NoCopyAvailableException(book.title());
    }

    // Returns the member the copy is now held for, if any.
    synchronized Optional<String> checkIn(String barcode, LocalDate today) {
        BookItem c = copy(barcode);
        if (c.status != CopyStatus.ISSUED) throw new LibraryException(barcode + " is not issued");
        return passOn(c, today);
    }

    synchronized int reserve(String memberId, LocalDate today) {
        expireHolds(today);
        if (copies.stream().anyMatch(c -> c.status == CopyStatus.AVAILABLE))
            throw new LibraryException(book.title() + " is available; issue it instead");
        if (waiting.contains(memberId)) throw new LibraryException(memberId + " already reserved " + book.title());
        waiting.addLast(memberId);
        return waiting.size();
    }

    synchronized int waitingCount() { return waiting.size(); }

    synchronized void expireHolds(LocalDate today) {
        for (BookItem c : copies) {
            if (c.status == CopyStatus.ON_HOLD && today.isAfter(c.holdUntil)) passOn(c, today);
        }
    }

    synchronized String describe(LocalDate today) {
        expireHolds(today);
        StringBuilder sb = new StringBuilder(book.title()).append(": ");
        for (BookItem c : copies) {
            sb.append(c.barcode).append('=').append(c.status);
            if (c.status == CopyStatus.ON_HOLD) sb.append("(").append(c.heldFor).append(" until ").append(c.holdUntil).append(")");
            sb.append(' ');
        }
        return sb.append("queue=").append(waiting).toString();
    }

    synchronized long availableCount() { return copies.stream().filter(c -> c.status == CopyStatus.AVAILABLE).count(); }

    private String issue(BookItem c) {
        c.status = CopyStatus.ISSUED;
        c.heldFor = null;
        c.holdUntil = null;
        return c.barcode;
    }

    private Optional<String> passOn(BookItem c, LocalDate today) {       // next in queue gets a hold, else shelf
        String next = waiting.pollFirst();
        if (next == null) {
            c.status = CopyStatus.AVAILABLE;
            c.heldFor = null;
            c.holdUntil = null;
            return Optional.empty();
        }
        c.status = CopyStatus.ON_HOLD;
        c.heldFor = next;
        c.holdUntil = today.plusDays(holdDays);
        return Optional.of(next);
    }

    private BookItem copy(String barcode) {
        return copies.stream().filter(c -> c.barcode.equals(barcode)).findFirst()
                .orElseThrow(() -> new LibraryException("unknown copy " + barcode));
    }

    Book book() { return book; }
}

// ========== members and loans ==========
enum MemberType {
    STUDENT(2, 14), FACULTY(5, 30);

    final int maxBooks;
    final int loanDays;
    MemberType(int maxBooks, int loanDays) { this.maxBooks = maxBooks; this.loanDays = loanDays; }
}

final class Member {
    private final String id;
    private final String name;
    private final MemberType type;
    private final AtomicInteger activeLoans = new AtomicInteger();
    private final AtomicLong fineDue = new AtomicLong();               // rupees

    Member(String id, String name, MemberType type) { this.id = id; this.name = name; this.type = type; }

    // CAS: check the limit and take a slot in one atomic step.
    void takeSlot() {
        while (true) {
            int n = activeLoans.get();
            if (n >= type.maxBooks) throw new LimitReachedException(name, type.maxBooks);
            if (activeLoans.compareAndSet(n, n + 1)) return;
        }
    }

    void releaseSlot() { activeLoans.decrementAndGet(); }
    void addFine(long rupees) { fineDue.addAndGet(rupees); }
    long payFine() { return fineDue.getAndSet(0); }
    long fineDue() { return fineDue.get(); }
    int activeLoans() { return activeLoans.get(); }
    String id() { return id; }
    String name() { return name; }
    MemberType type() { return type; }
}

final class Loan {
    private final String id;
    private final String barcode;
    private final String isbn;
    private final Member member;
    private LocalDate due;                                              // guarded by this
    private int renewals;

    Loan(String id, String barcode, String isbn, Member member, LocalDate due) {
        this.id = id;
        this.barcode = barcode;
        this.isbn = isbn;
        this.member = member;
        this.due = due;
    }

    synchronized void renew(LocalDate today, int maxRenewals) {
        if (today.isAfter(due)) throw new LibraryException("loan " + id + " is overdue; return it first");
        if (renewals >= maxRenewals) throw new LibraryException("loan " + id + " already renewed " + renewals + " times");
        renewals++;
        due = due.plusDays(member.type().loanDays);                    // extend from the current due date
    }

    synchronized LocalDate due() { return due; }
    String id() { return id; }
    String barcode() { return barcode; }
    String isbn() { return isbn; }
    Member member() { return member; }
}

// ========== fines: Strategy ==========
interface FinePolicy { long fine(long daysLate, MemberType type); }

final class PerDayCappedFine implements FinePolicy {
    private final Map<MemberType, Long> perDay;
    private final long cap;

    PerDayCappedFine(Map<MemberType, Long> perDay, long cap) { this.perDay = Map.copyOf(perDay); this.cap = cap; }

    public long fine(long daysLate, MemberType type) {
        if (daysLate <= 0) return 0;
        return Math.min(cap, daysLate * perDay.get(type));
    }
}

record ReturnReceipt(String barcode, long daysLate, long fine, Optional<String> heldFor) {}

// ========== service ==========
final class LibraryService {
    private final Catalog catalog = new Catalog();
    private final Map<String, Holdings> holdings = new ConcurrentHashMap<>();
    private final Map<String, Member> members = new ConcurrentHashMap<>();
    private final Map<String, Loan> activeLoanByBarcode = new ConcurrentHashMap<>();
    private final AtomicLong loanSeq = new AtomicLong();
    private final LibraryClock clock;
    private final FinePolicy finePolicy;
    private final int maxRenewals = 2;

    LibraryService(LibraryClock clock, FinePolicy finePolicy) { this.clock = clock; this.finePolicy = finePolicy; }

    void addBook(Book b, String... barcodes) {
        catalog.add(b);
        Holdings h = holdings.computeIfAbsent(b.isbn(), k -> new Holdings(b, 3));
        for (String code : barcodes) h.addCopy(code);
    }

    void addMember(Member m) { members.put(m.id(), m); }

    List<Book> search(SearchField field, String query) { return catalog.search(field, query); }

    Loan issue(String memberId, String isbn) {
        Member m = member(memberId);
        Holdings h = holdingsOf(isbn);
        if (m.fineDue() > 0) throw new LibraryException(m.name() + " has unpaid fines of Rs " + m.fineDue());
        m.takeSlot();                                                   // 1. member limit (CAS)
        String barcode;
        try {
            barcode = h.checkout(memberId, clock.today());              // 2. pick a copy (title lock)
        } catch (RuntimeException e) {
            m.releaseSlot();                                            // undo step 1
            throw e;
        }
        Loan loan = new Loan("L" + loanSeq.incrementAndGet(), barcode, isbn, m, clock.today().plusDays(m.type().loanDays));
        activeLoanByBarcode.put(barcode, loan);
        return loan;
    }

    ReturnReceipt returnBook(String barcode) {
        Loan loan = activeLoanByBarcode.remove(barcode);                // atomic: a second return finds nothing
        if (loan == null) throw new LibraryException(barcode + " is not on loan");
        LocalDate today = clock.today();
        long late = Math.max(0, ChronoUnit.DAYS.between(loan.due(), today));
        long fine = finePolicy.fine(late, loan.member().type());
        loan.member().addFine(fine);
        loan.member().releaseSlot();
        Optional<String> heldFor = holdingsOf(loan.isbn()).checkIn(barcode, today);
        return new ReturnReceipt(barcode, late, fine, heldFor);
    }

    LocalDate renew(String barcode) {
        Loan loan = activeLoanByBarcode.get(barcode);
        if (loan == null) throw new LibraryException(barcode + " is not on loan");
        Holdings h = holdingsOf(loan.isbn());
        int waiting = h.waitingCount();
        if (waiting > 0) throw new LibraryException(h.book().title() + " has " + waiting + " reservation(s); cannot renew");
        loan.renew(clock.today(), maxRenewals);
        return loan.due();
    }

    int reserve(String memberId, String isbn) {
        member(memberId);
        return holdingsOf(isbn).reserve(memberId, clock.today());
    }

    long payFine(String memberId) { return member(memberId).payFine(); }
    String status(String isbn) { return holdingsOf(isbn).describe(clock.today()); }
    long available(String isbn) { return holdingsOf(isbn).availableCount(); }

    Member member(String id) { return Optional.ofNullable(members.get(id)).orElseThrow(() -> new LibraryException("unknown member " + id)); }
    private Holdings holdingsOf(String isbn) {
        Holdings h = holdings.get(isbn);
        if (h == null) throw new LibraryException("unknown isbn " + isbn);
        return h;
    }
}

// ========== driver ==========
public class Main {
    public static void main(String[] args) throws Exception {
        ManualClock clock = new ManualClock(LocalDate.of(2026, 1, 1));
        FinePolicy fines = new PerDayCappedFine(Map.of(MemberType.STUDENT, 10L, MemberType.FACULTY, 5L), 500);
        LibraryService lib = new LibraryService(clock, fines);
        lib.addBook(new Book("ISBN-1", "Clean Code", "Robert C. Martin", "Software Engineering"), "CC-1", "CC-2");
        lib.addBook(new Book("ISBN-2", "Effective Java", "Joshua Bloch", "Java"), "EJ-1");
        lib.addBook(new Book("ISBN-3", "Java Concurrency in Practice", "Brian Goetz", "Java"), "JC-1");
        lib.addBook(new Book("ISBN-4", "Designing Data-Intensive Applications", "Martin Kleppmann", "Distributed Systems"), "DD-1");
        lib.addMember(new Member("M1", "Asha", MemberType.STUDENT));
        lib.addMember(new Member("M2", "Ravi", MemberType.STUDENT));
        lib.addMember(new Member("M3", "Meera", MemberType.FACULTY));

        System.out.println("-- search");
        System.out.println("title 'java'   : " + titles(lib.search(SearchField.TITLE, "java")));
        System.out.println("author 'martin': " + titles(lib.search(SearchField.AUTHOR, "martin")));
        System.out.println("title 'clean java': " + titles(lib.search(SearchField.TITLE, "clean java")));

        System.out.println("-- issue, last copy, reservations (" + clock.today() + ")");
        Loan ej = lib.issue("M1", "ISBN-2");
        System.out.println("Asha got " + ej.barcode() + ", due " + ej.due());
        attempt(() -> lib.issue("M2", "ISBN-2"));
        System.out.println("Ravi reserves, position " + lib.reserve("M2", "ISBN-2"));
        System.out.println("Meera reserves, position " + lib.reserve("M3", "ISBN-2"));
        attempt(() -> lib.renew("EJ-1"));
        attempt(() -> lib.reserve("M1", "ISBN-1"));

        System.out.println("-- borrowing limit");
        Loan cc = lib.issue("M1", "ISBN-1");
        System.out.println("Asha got " + cc.barcode() + ", active loans " + lib.member("M1").activeLoans());
        attempt(() -> lib.issue("M1", "ISBN-3"));

        clock.advanceDays(17);
        System.out.println("-- late return and hold (" + clock.today() + ")");
        System.out.println(lib.returnBook("EJ-1"));
        System.out.println(lib.status("ISBN-2"));
        attempt(() -> lib.issue("M3", "ISBN-2"));
        attempt(() -> lib.returnBook("EJ-1"));

        System.out.println("-- fines block issuing");
        attempt(() -> lib.issue("M1", "ISBN-3"));
        System.out.println("Asha pays Rs " + lib.payFine("M1"));
        Loan jc = lib.issue("M1", "ISBN-3");
        System.out.println("Asha got " + jc.barcode() + ", due " + jc.due());

        clock.advanceDays(4);
        System.out.println("-- hold expires, passes to the next member (" + clock.today() + ")");
        System.out.println(lib.status("ISBN-2"));
        attempt(() -> lib.issue("M2", "ISBN-2"));
        Loan ej2 = lib.issue("M3", "ISBN-2");
        System.out.println("Meera got " + ej2.barcode() + ", due " + ej2.due());

        System.out.println("-- renew");
        attempt(() -> lib.renew("CC-1"));
        System.out.println("JC-1 renewed, new due " + lib.renew("JC-1"));
        System.out.println("JC-1 renewed, new due " + lib.renew("JC-1"));
        attempt(() -> lib.renew("JC-1"));
        System.out.println(lib.returnBook("CC-1"));
        System.out.println(lib.status("ISBN-1"));

        System.out.println("-- concurrency: 10 members, last copy");
        LibraryService rush = new LibraryService(clock, fines);
        rush.addBook(new Book("ISBN-9", "The Pragmatic Programmer", "Hunt and Thomas", "Software Engineering"), "PP-1");
        for (int i = 1; i <= 10; i++) rush.addMember(new Member("S" + i, "Student" + i, MemberType.STUDENT));
        AtomicInteger issued = new AtomicInteger(), noCopy = new AtomicInteger();
        runTogether(10, i -> {
            try {
                rush.issue("S" + (i + 1), "ISBN-9");
                issued.incrementAndGet();
            } catch (NoCopyAvailableException e) {
                noCopy.incrementAndGet();
            }
        });
        System.out.println("issued: " + issued.get() + ", no copy: " + noCopy.get() + ", available now: " + rush.available("ISBN-9"));

        System.out.println("-- concurrency: one student, 5 different books at once");
        for (int i = 1; i <= 5; i++) rush.addBook(new Book("ISBN-B" + i, "Book " + i, "Author", "Misc"), "B" + i);
        rush.addMember(new Member("S99", "Greedy", MemberType.STUDENT));
        AtomicInteger got = new AtomicInteger(), limited = new AtomicInteger();
        runTogether(5, i -> {
            try {
                rush.issue("S99", "ISBN-B" + (i + 1));
                got.incrementAndGet();
            } catch (LimitReachedException e) {
                limited.incrementAndGet();
            }
        });
        System.out.println("issued: " + got.get() + ", limit hit: " + limited.get() + ", active loans: " + rush.member("S99").activeLoans());
    }

    static List<String> titles(List<Book> books) { return books.stream().map(Book::title).toList(); }

    interface Task { void run(int i) throws Exception; }

    static void runTogether(int n, Task task) throws Exception {
        CountDownLatch go = new CountDownLatch(1);
        try (ExecutorService pool = Executors.newFixedThreadPool(n)) {
            for (int i = 0; i < n; i++) {
                int idx = i;
                pool.submit(() -> {
                    go.await();
                    task.run(idx);
                    return null;
                });
            }
            go.countDown();
        }
    }

    static void attempt(Runnable action) {
        try {
            action.run();
            System.out.println("ok");
        } catch (LibraryException e) {
            System.out.println("rejected: " + e.getMessage());
        }
    }
}
```

```output
-- search
title 'java'   : [Effective Java, Java Concurrency in Practice]
author 'martin': [Clean Code, Designing Data-Intensive Applications]
title 'clean java': []
-- issue, last copy, reservations (2026-01-01)
Asha got EJ-1, due 2026-01-15
rejected: no copy of Effective Java available; reserve it
Ravi reserves, position 1
Meera reserves, position 2
rejected: Effective Java has 2 reservation(s); cannot renew
rejected: Clean Code is available; issue it instead
-- borrowing limit
Asha got CC-1, active loans 2
rejected: Asha reached the limit of 2 books
-- late return and hold (2026-01-18)
ReturnReceipt[barcode=EJ-1, daysLate=3, fine=30, heldFor=Optional[M2]]
Effective Java: EJ-1=ON_HOLD(M2 until 2026-01-21) queue=[M3]
rejected: Effective Java is on hold for another member
rejected: EJ-1 is not on loan
-- fines block issuing
rejected: Asha has unpaid fines of Rs 30
Asha pays Rs 30
Asha got JC-1, due 2026-02-01
-- hold expires, passes to the next member (2026-01-22)
Effective Java: EJ-1=ON_HOLD(M3 until 2026-01-25) queue=[]
rejected: Effective Java is on hold for another member
Meera got EJ-1, due 2026-02-21
-- renew
rejected: loan L2 is overdue; return it first
JC-1 renewed, new due 2026-02-15
JC-1 renewed, new due 2026-03-01
rejected: loan L3 already renewed 2 times
ReturnReceipt[barcode=CC-1, daysLate=7, fine=70, heldFor=Optional.empty]
Clean Code: CC-1=AVAILABLE CC-2=AVAILABLE queue=[]
-- concurrency: 10 members, last copy
issued: 1, no copy: 9, available now: 0
-- concurrency: one student, 5 different books at once
issued: 2, limit hit: 3, active loans: 2
```

## Walkthrough

### Issue: aakhri copy aur queue

1 Jan ko Asha ne "Effective Java" (ek hi copy, `EJ-1`) issue ki:

1. `LibraryService.issue("M1", "ISBN-2")`: Asha ka fine 0, toh aage.
2. `member.takeSlot()`: 0 < 2, CAS se 1.
3. `holdings.checkout("M1", today)`: pehle `expireHolds`, phir Asha ke liye koi hold? Nahi. Koi AVAILABLE copy? `EJ-1`, ISSUED kar do, barcode return.
4. `Loan L1` bana, due = 1 Jan + 14 = 15 Jan, `activeLoanByBarcode` mein.

Ravi ne try kiya: slot mila, `checkout` mein koi copy nahi, `NoCopyAvailableException`, aur service ne Ravi ka slot wapas kiya. Ravi ne reserve kiya (position 1), Meera ne bhi (position 2). Asha ne renew try kiya: 2 reservations hain, reject. Clean Code pe reserve try hua: copy shelf pe hai, "issue it instead".

### Limit

Asha ne Clean Code liya (2 books), phir JCIP: `takeSlot` mein 2 ≥ 2, `LimitReachedException`. Copy ko chhua bhi nahi gaya.

### Late return, fine, hold

17 din baad (18 Jan) Asha ne `EJ-1` lautaya:

- `activeLoanByBarcode.remove("EJ-1")`: atomic, toh do baar return (demo ki "EJ-1 is not on loan" line) second call ko kuch nahi milta.
- daysLate = 15 Jan se 18 Jan = 3, fine = 3 × Rs 10 = **Rs 30**.
- Asha ka slot release.
- `holdings.checkIn`: queue ka head Ravi (M2), copy ON_HOLD for M2 until 21 Jan. Receipt mein `heldFor=Optional[M2]`.

Meera ne turant issue try kiya: copy Ravi ke hold pe hai, reject. Asha ne JCIP try kiya: unpaid Rs 30, reject; fine bhara, phir JCIP mil gayi (due 1 Feb).

### Hold expiry

Ravi 21 Jan tak nahi aaya. 22 Jan ko `status` call hua → `expireHolds`: `22 Jan > 21 Jan`, toh `passOn`: queue ka next Meera, hold for M3 until 25 Jan. Ab Ravi try kare toh "on hold for another member" (uski baari chali gayi). Meera ne issue kiya: FACULTY, due 22 Jan + 30 = 21 Feb.

### Renew

- `CC-1` (due 15 Jan, aaj 22 Jan): overdue, "return it first".
- `JC-1` (due 1 Feb): pehla renew → 15 Feb, doosra → 1 Mar, teesra → "already renewed 2 times". Due date purani due date se badhti hai, isliye same din do renew bhi meaningful hain.
- `CC-1` return: 7 din late, Rs 70. Clean Code ki queue khaali, toh copy shelf pe AVAILABLE.

## Concurrency

### Race 1: aakhri copy, do (ya das) members

Naive code:

```java nocheck
BookItem copy = findAvailableCopy(isbn);   // both threads find EJ-1
copy.setStatus(ISSUED);                     // both set it
loans.add(new Loan(copy, member));          // two loans for one physical book
```

Hamara fix: copy chunna aur ISSUED karna `Holdings.checkout` mein, jo `synchronized` hai. Ek waqt mein us title ka ek hi thread copies dekhta aur badalta hai. Demo: 10 students, 1 copy → **1 issued, 9 no copy, available 0**, har run.

Lock per **title** kyun, per copy kyun nahi? Copy chunna poore set ka kaam hai ("koi bhi free copy, par pehle mera hold"), aur queue bhi us decision mein shaamil hai. Per-copy locks se "kaunsi copy free hai" dekhna phir se check-then-act ban jaata. Per-library global lock bhi galat: alag books ke issues ek doosre ka wait karte.

### Race 2: ek member, paanch parallel issues

Ek student do browser tabs (ya script) se 5 alag books ek saath issue kare. Naive `if (member.loans < 2) { ...; member.loans++; }` mein paanchon check pass kar lete hain. Hamara `takeSlot` CAS loop hai: check aur increment ek atomic step. Demo: **2 issued, 3 limit hit, active loans 2**. Alag titles hain, toh title locks kuch nahi rokte; member ka CAS hi guard hai.

### Race 3: return vs return, return vs renew

- Do baar return (scanner double-beep): `activeLoanByBarcode.remove(barcode)` atomic hai, ek hi ko loan milta hai. Fine do baar nahi lagta, slot do baar release nahi hota.
- Renew aur return ek saath: renew ko `get` se loan mila, return ne usi waqt `remove` kiya. Worst case: ek already returned loan ki due date badh gayi, jo harmless hai (loan map mein hai hi nahi). Strict chahiye toh `Loan` mein `returned` flag aur `renew`/`close` dono loan ke lock pe.

### Race 4: renew vs reserve

Renew `waitingCount()` dekhta hai (title lock), phir `loan.renew` (loan lock). Beech mein koi reserve kar le toh renew ho jaayega jabki ab ek reservation hai. Ye "time-of-check to time-of-use" gap hai. Is domain mein ye acceptable hai (reservation ek millisecond baad aaya, renew pehle maana gaya). Strict chahiye toh renew ka check aur update dono `Holdings` ke lock mein karo: `holdings.renewIfNoQueue(loan, today)`.

::: interview
"Ye sab DB pe kaise hoga?" Copy issue: `UPDATE book_item SET status='ISSUED', member_id=? WHERE barcode=? AND status='AVAILABLE'` (rows affected 1 = mila), ya title row pe `SELECT ... FOR UPDATE` transaction ke andar. Member limit: `UPDATE member SET active_loans = active_loans + 1 WHERE id=? AND active_loans < ?`. Holds expiry: nightly job + lazy check. JVM locks ka kaam DB ka row lock / conditional update karta hai.
:::

### Lock ordering

Code mein kabhi ek lock pakad ke doosra nahi liya jaata: `takeSlot` (lock-free CAS), `checkout` (title lock), `releaseSlot` (atomic), `Loan.renew` (loan lock) alag-alag steps hain. Isliye deadlock possible hi nahi. Agar kabhi do lock nest karne padein (jaise strict renew), toh hamesha ek fixed order (title → loan) mein lo.

## Extensions the interviewer will ask for

### 1. "Slab fine: pehle 7 din Rs 5/din, uske baad Rs 20/din"

Nayi `FinePolicy`, `main` mein swap. Service, Loan, Holdings untouched:

```java
import java.util.*;

class SlabFineDemo {
    enum MemberType { STUDENT, FACULTY }

    interface FinePolicy { long fine(long daysLate, MemberType type); }

    // First `slabDays` days at a low rate, every day after that at a higher rate
    record SlabFine(long slabDays, long lowRate, long highRate) implements FinePolicy {
        public long fine(long daysLate, MemberType type) {
            if (daysLate <= 0) return 0;
            long low = Math.min(daysLate, slabDays);
            return low * lowRate + (daysLate - low) * highRate;
        }
    }

    public static void main(String[] args) {
        FinePolicy p = new SlabFine(7, 5, 20);
        System.out.println(p.fine(3, MemberType.STUDENT));    // 15
        System.out.println(p.fine(10, MemberType.STUDENT));   // 35 + 60 = 95
    }
}
```

### 2. "Hold ready hone pe member ko SMS/email"

Observer ([lld-09](#/topic/lld-09)): `CirculationListener` with `onHoldReady(memberId, book, holdUntil)` aur `onOverdue(loan)`. `Holdings.passOn` lock ke andar hai, toh wahan se seedha listener call mat karo: `passOn` jo member return karta hai, service lock ke bahar uske liye event publish kare. Hold expiry (lazy) se bhi naya hold banta hai; uske liye `expireHolds` naye holds ki list return kare.

### 3. "Book lost ho gayi"

`CopyStatus.LOST`. `LibraryService.reportLost(barcode)`: loan close, member pe book ki price + processing fee (ek `LostBookPolicy` strategy), copy ko `Holdings` se LOST mark (issue/hold mein skip). Agar queue mein log the aur ab koi copy hi nahi, unhe batao. Ab copy ke states 4 hue aur behaviour bhi alag (LOST copy ko return karna = "found"), toh ye State pattern ki taraf pehla kadam ho sakta hai.

### 4. "Multiple branches, inter-branch transfer"

`BookItem` ko `branchId`. `Holdings` per (ISBN, branch) ho, ya per ISBN rahe aur copy chunne mein member ki branch prefer ho (ek `CopySelectionStrategy`). Reservation queue library-wide, aur hold wali copy transfer pe "IN_TRANSIT" state. Bada badlav, par `Book`, `Member`, `FinePolicy` same.

### 5. "Search mein prefix aur typo"

Prefix: index ke words ko `TreeMap` mein rakho aur `subMap(prefix, prefix + Character.MAX_VALUE)`; ya trie. Typo tolerance: edit distance 1 ke candidates, ya production mein Elasticsearch/OpenSearch ka fuzzy query ([hld-25](#/topic/hld-25)). `Catalog` ke andar ka badlav, service ka `search` signature same.

### 6. "Ek member same book ki do copies na le"

`LibraryService.issue` mein check: member ke active loans mein ye ISBN hai? Iske liye `Map<memberId, Set<isbn>>` (`ConcurrentHashMap` + `newKeySet`), aur `add` ka return value hi atomic check hai: `if (!loansOf(member).add(isbn)) throw ...`, fail/return pe remove. Same CAS-jaisi soch: check aur mark ek step.

## Common mistakes

- **Book aur BookItem ek class.** `availableCopies` counter se kaun, kaunsi copy, kab tak ka jawab nahi milta. Do classes: catalog entry aur physical copy.
- **Copy dhoondhna aur ISSUED karna alag steps, bina lock.** Do members ko same copy. Ek title-level lock mein dono.
- **Member limit `if (count < max) ... count++`.** Parallel requests limit cross karti hain. CAS loop ya member lock.
- **Return pe copy seedha AVAILABLE.** Queue mein wait karne wale member ki baari koi aur le jaata hai. Queue ho toh ON_HOLD.
- **Hold kabhi expire nahi hota.** Member nahi aaya toh copy hamesha ke liye atki. Expiry (lazy + job) aur next member ko pass.
- **`LocalDate.now()` fine logic mein.** "17 din baad" test karne ke liye 17 din ruk nahi sakte. Clock inject karo.
- **Fine ka formula `if-else` mein service ke andar.** Rules har saal badalte hain. `FinePolicy` strategy.
- **Nested locks bina order ke.** Member lock ke andar title lock aur kahin ulta: deadlock. Locks nest mat karo, ya fixed order.
- **Search ke liye har query pe saari books pe `contains`.** Chhote data pe chalega, par index ka zikr na karna scale ka signal miss karna hai.

## Quick recap

- `Book` (ISBN, immutable) vs `BookItem` (barcode, status, hold): sabse pehla modelling decision.
- `Holdings` = ek ISBN ki copies + reservation queue, ek aggregate, ek lock. Copy chunna, return pe hold dena, hold expiry, sab wahin.
- Issue: unpaid fine check → `member.takeSlot()` (CAS) → `holdings.checkout()` (title lock) → fail pe slot wapas. Locks nested nahi, deadlock nahi.
- Return: `activeLoanByBarcode.remove` (atomic, double return safe) → fine (strategy + clock) → slot release → copy ON_HOLD for queue head ya AVAILABLE.
- Renew: max 2, overdue nahi, reservations ho toh nahi; due += loan period.
- Hold expiry lazy (har operation pe) + nightly job; expired hold queue ke next member ko.
- Search: field-wise inverted index, words ka AND, title se sorted.
- Demo: 10 members, 1 copy → 1 issued; ek student 5 parallel issues → 2 issued (limit). DB pe conditional updates same guarantee dete hain.

::: card
@q Library design mein Book aur BookItem alag kyun?
@a Book catalog entry hai (ISBN, title, author), immutable, search isi pe hota hai. BookItem shelf ki physical copy hai (barcode, status, hold, borrower), jo badalti rehti hai aur issue isi ka hota hai. Ek class mein `availableCopies` counter se ye pata hi nahi chalta ki kaunsi copy kiske paas hai.
:::

::: card
@q `Holdings` aggregate kya hai aur copies aur reservation queue ek lock mein kyun?
@a Ek ISBN ki copies aur uski queue ek saath badalti hain: return pe queue ka head nikla aur copy uske liye ON_HOLD. Invariant do cheezon pe hai, isliye dono ek class mein, ek lock ke neeche. Lock per title hai, toh alag books ke operations parallel.
:::

::: card
@q Aakhri copy pe do members ek saath issue karein toh kya hota hai?
@a Copy chunna aur ISSUED karna `Holdings.checkout` mein hai, jo title ke lock pe synchronized hai. Pehla thread copy le leta hai, doosre ko koi AVAILABLE copy nahi milti aur `NoCopyAvailableException`, aur service uska limit slot wapas kar deti hai. DB pe: `UPDATE ... WHERE barcode=? AND status='AVAILABLE'`.
:::

::: card
@q Member ki borrowing limit parallel requests mein kaise enforce ki?
@a `Member.takeSlot()` `AtomicInteger` pe CAS loop: count padho, limit check, `compareAndSet(n, n + 1)`. Check aur increment ek atomic step. Copy na mile toh `releaseSlot()`. Ek student 5 parallel issues kare toh sirf 2 pass hote hain.
:::

::: card
@q Issue flow mein member slot aur title lock ko nest kyun nahi kiya?
@a Nested locks alag jagah alag order mein liye gaye toh deadlock. Isliye steps alag: pehle slot (lock-free CAS), phir title lock mein copy, fail pe slot wapas (compensation). Koi thread ek lock pakad ke doosra nahi maangta.
:::

::: card
@q Reservation aur hold ka flow samjhao.
@a Copy available na ho tab hi reserve, FIFO queue per ISBN. Copy return hui aur queue mein koi hai toh copy ON_HOLD for queue head, kuch din (3) ke liye; sirf wahi issue kar sakta hai. Hold expire ho toh agle member ko, queue khaali ho toh AVAILABLE.
:::

::: card
@q Hold expiry kaun check karta hai?
@a Lazy: us title ke har operation (issue, reserve, status) se pehle `expireHolds(today)`. Saath mein ek nightly job jo saare titles pe same method chalaye, taaki jin titles ko koi chhoota nahi unke holds bhi aage badhein. Dono injected clock ka "today" use karte hain.
:::

::: card
@q Fine calculation ko testable aur badalne layak kaise banaya?
@a `FinePolicy` strategy (aaj per-day rate by member type + cap, kal slab ya exam-week double) aur `LibraryClock` inject. Return ke din `daysLate = due se today`, phir policy. Test mein `clock.advanceDays(17)`, `LocalDate.now()` kahin nahi.
:::

::: card
@q Renew ke rules kya rakhe aur kahan?
@a Max 2 renewals aur overdue pe renew nahi: `Loan.renew` mein (loan ka data). Title pe reservations ho toh renew nahi: service mein, kyunki ye `Holdings` aur `Loan` dono ko dekhta hai. Naya due = purana due + loan period. Strict atomicity chahiye toh check aur update dono title lock mein.
:::

::: card
@q Return do baar scan ho gaya (double beep). Fine do baar lagega?
@a Nahi. `activeLoanByBarcode.remove(barcode)` atomic hai: pehli call ko loan milta hai, doosri ko `null` aur "not on loan". Fine, slot release aur hold sirf ek baar.
:::

::: card
@q Title/author/subject search kaise implement kiya?
@a `Catalog` har field ke liye `word → ISBNs` inverted index rakhta hai (lowercase tokens). Query ke har word ka set leke intersection (AND), results title se sorted. Prefix ke liye `TreeMap.subMap` ya trie, typo ke liye fuzzy search; production mein search engine.
:::

::: quiz
@q Library mein "Effective Java" ki 3 copies hain. Best model kya hai?
@options
- Ek `Book` class jisme `int copies = 3`
- Ek `Book` (ISBN, title, author) aur teen `BookItem` (barcode, status), har copy alag
- Teen `Book` objects, har ek mein title duplicate
- `Map<String, Integer>` title se count
@answer 2
@explain Catalog entry aur physical copy alag concepts hain. Copy ka status, hold, borrower, condition sab per copy hai; search aur metadata per book.
:::

::: quiz
@q STUDENT ka limit 2 hai. Ek student ek saath 5 alag books ke issue requests bhejta hai, aur `Member.takeSlot()` CAS loop hai. Kitne issue honge?
@options
- 5, kyunki alag books ke locks alag hain
- Exactly 2
- 0, CAS conflict se sab fail
- Kabhi 2, kabhi 3
@answer 2
@explain Title locks alag hain, toh wo kuch nahi rokte; guard member ka CAS hai. Check aur increment ek atomic step, toh sirf do threads slot le paate hain.
:::

::: quiz
@q Copy return hui aur us ISBN ki queue mein Ravi aur Meera hain. Copy ka kya hona chahiye?
@options
- AVAILABLE, jo pehle aaye le jaaye
- ON_HOLD for Ravi kuch din ke liye; expire ho toh Meera ko
- Ravi aur Meera dono ko issue
- Queue clear karke AVAILABLE
@answer 2
@explain Reservation ka matlab hi ye hai ki queue ke head ko pehla haq mile. Hold ek time limit ke saath, taaki na aane wale member ki wajah se copy atki na rahe.
:::

::: quiz
@q STUDENT ka fine Rs 10/din, cap Rs 500. Book ki due date 15 Jan thi, return 18 Jan ko hui. Fine?
@options
- Rs 0
- Rs 30
- Rs 40
- Rs 500
@answer 2
@explain 15 se 18 Jan = 3 din late, 3 × 10 = Rs 30, cap se kam.
:::

::: quiz
@q Issue flow: pehle member slot (CAS), phir title lock mein copy. Copy nahi mili. Ab?
@options
- Kuch nahi, slot rehne do
- `releaseSlot()` se slot wapas, phir exception
- Member ko block kar do
- Title lock pakad ke member lock lo
@answer 2
@explain Slot lene ka step compensate karna zaroori hai, warna member ke paas book nahi par limit ghat gayi. Locks nest karne ki zaroorat nahi.
:::

::: quiz
@q Fine ke logic mein `LocalDate.now()` seedha use karne mein sabse badi dikkat?
@options
- `LocalDate` thread-safe nahi hai
- Late return, hold expiry jaise cases test karne ke liye asli din guzarne padenge; tests deterministic nahi rehte
- `LocalDate.now()` deprecated hai
- Timezone hamesha UTC hota hai
@answer 2
@explain Injected `LibraryClock` se demo/test mein `advanceDays(17)` aur exact boundary test ho jaata hai. `LocalDate` immutable aur thread-safe hai; dikkat testability ki hai.
:::

::: quiz
@q Renew mein "title pe reservations ho toh renew nahi" check service mein `waitingCount()` se hota hai, aur update `Loan.renew` mein. Beech mein koi reserve kar le toh?
@options
- Deadlock
- Renew ho jaata hai jabki ab ek reservation hai: time-of-check to time-of-use gap
- `ConcurrentModificationException`
- Reservation reject ho jaata hai
@answer 2
@explain Check aur update alag locks mein hain. Domain mein ye acceptable hai (renew pehle maana gaya). Strict chahiye toh dono ek hi lock (title lock) mein karo.
:::
