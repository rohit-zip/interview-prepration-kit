# Exceptions: checked vs unchecked, try-with-resources

Spring service mein tum roz `throw new OrderNotFoundException(id)` likhte ho, aur `@ControllerAdvice` use 404 bana deta hai. Kaam chal jaata hai. Par interview mein sawaal aata hai: "checked aur unchecked ka farak compiler level pe kya hai?", "`finally` mein `return` likha toh exception ka kya hua?", "try-with-resources mein `close()` bhi fail ho gaya toh kaunsa exception milega?". Is chapter mein wahi precise rules hain: hierarchy, compiler ka "catch or declare" rule, `try`/`catch`/`finally` ka exact order, try-with-resources andar se, chaining aur logging ki sahi aadatein, custom exceptions, lambdas aur `CompletableFuture` ke saath exceptions, aur Spring se connection. End mein 8 traps.

## Hierarchy: sab kuch `Throwable` se shuru

Java mein sirf `Throwable` (ya uski subclass) ka object `throw` ho sakta hai. Uske do direct bachche hain, `Error` aur `Exception`, aur `Exception` ke neeche `RuntimeException`:

```mermaid
flowchart TD
    T["Throwable"] --> E["Error"]
    T --> X["Exception"]
    E --> VME["VirtualMachineError: OutOfMemoryError, StackOverflowError"]
    E --> LE["LinkageError: NoClassDefFoundError, ExceptionInInitializerError"]
    X --> C["checked: IOException, SQLException, InterruptedException, TimeoutException"]
    X --> R["RuntimeException"]
    R --> U["unchecked: NullPointerException, IllegalArgumentException, IllegalStateException, ClassCastException, IndexOutOfBoundsException"]
```

| Branch | Matlab kya hai | Compiler check? | Catch karna chahiye? |
|---|---|---|---|
| `Error` | JVM ya environment ki serious problem: memory khatam, stack khatam, class load/initialise fail | Nahi (unchecked) | Aam taur pe nahi. App isse sach mein recover nahi kar sakti |
| `Exception` (non-runtime) = **checked** | Expected failure jo program ke bahar se aata hai: file nahi mili, network toota, DB ne mana kiya | **Haan**: catch or declare | Haan, wahan jahan tum kuch kar sako (retry, fallback, user ko message) |
| `RuntimeException` = **unchecked** | Mostly programming bugs ya toote hue preconditions: null, galat argument, galat state | Nahi | Bug hai toh fix karo; boundary pe (request handler) pakad ke response banao |

Rule ek line mein: **`RuntimeException`, `Error` aur unki saari subclasses unchecked hain; baaki sab checked, `Exception` aur `Throwable` khud bhi.**

```java
import java.io.*;
import java.sql.*;
import java.util.*;

public class CheckedOrNot {
    static boolean isChecked(Class<? extends Throwable> c) {
        return !RuntimeException.class.isAssignableFrom(c) && !Error.class.isAssignableFrom(c);
    }

    public static void main(String[] args) {
        List<Class<? extends Throwable>> types = List.of(
                IOException.class, SQLException.class, InterruptedException.class, Exception.class, Throwable.class,
                NullPointerException.class, NumberFormatException.class, ConcurrentModificationException.class,
                OutOfMemoryError.class, StackOverflowError.class);
        for (Class<? extends Throwable> t : types) {
            System.out.printf("%-32s %s%n", t.getSimpleName(), isChecked(t) ? "checked" : "unchecked");
        }
        // IOException, SQLException, InterruptedException, Exception, Throwable -> checked
        // NullPointerException, NumberFormatException, ConcurrentModificationException,
        // OutOfMemoryError, StackOverflowError -> unchecked
    }
}
```

### `Error` ko kyun nahi pakadte

- **`OutOfMemoryError`**: heap khatam. Catch karke karoge kya? Log likhna bhi memory maangta hai, aur baaki threads beech mein adhoore kaam pe atke hain. Sahi tareeka: `-XX:+HeapDumpOnOutOfMemoryError` se heap dump lo, aur containers mein `-XX:+ExitOnOutOfMemoryError` lagao taaki process mar jaaye aur orchestrator (Kubernetes) fresh instance laaye. Leaks aur OOM [chapter 17](#/topic/java-17) mein.
- **`StackOverflowError`**: almost hamesha infinite ya bahut gehri recursion. Error upar propagate hote hue stack unwind ho jaata hai, toh technically pakad sakte ho, par bug wahi ka wahi hai. Fix: base case theek karo, ya recursion ko explicit stack se iterative banao (deep DFS mein DSA mein yahi karte hain).
- **`LinkageError`** (`NoClassDefFoundError`, `NoSuchMethodError`): deployment/classpath ki problem, jaise do library versions ka clash. Catch se theek nahi hoti, dependency tree theek karo.

`catch (Exception e)` ya `catch (Throwable t)` sirf **top-level boundaries** pe theek hai: thread ka run loop, scheduled job, message listener, request handler, jahan policy hai "kuch bhi ho, log karo aur agle kaam pe jao". Business code ke beech mein broad catch asli bugs ko chhupa deta hai.

## Checked vs unchecked: compiler ka "catch or declare" rule

Agar method body koi **checked** exception phenk sakti hai (khud `throw` karke, ya aisa method call karke jo use `throws` mein declare karta hai), toh compiler do mein se ek maangta hai: `try`/`catch` se pakdo, ya apne signature mein `throws` likho. Unchecked pe koi rok nahi.

Ulta bhi check hota hai: jo checked exception `try` body phenk hi nahi sakti, use pakadna compile error hai.

```java nocheck
import java.io.*;
import java.nio.file.*;

public class CatchOrDeclare {
    static String read(Path p) {
        return Files.readString(p);
        // error: unreported exception IOException; must be caught or declared to be thrown
    }

    static void never() {
        try {
            System.out.println("hi");
        } catch (IOException e) {
            // error: exception IOException is never thrown in body of corresponding try statement
        }
    }
}
```

`catch (Exception e)` ya `catch (Throwable t)` us jagah compile ho jaata, kyunki inme unchecked exceptions bhi aate hain jo kahin se bhi aa sakte hain.

### Ye rule sirf compiler ka hai, JVM ka nahi

Bytecode mein `throws` clause bas metadata hai; JVM runtime pe check nahi karti ki method ne undeclared checked exception phenka. Generics ke erasure se compiler ko bhi "chakma" diya ja sakta hai:

```java
import java.io.*;

public class SneakyDemo {
    @SuppressWarnings("unchecked")
    static <E extends Throwable> void sneakyThrow(Throwable t) throws E {
        throw (E) t;                                    // E is erased to Throwable: no cast check at runtime
    }

    static void loadConfig() {                          // no "throws IOException" anywhere
        SneakyDemo.<RuntimeException>sneakyThrow(new IOException("config.yml missing"));
    }

    public static void main(String[] args) {
        try {
            loadConfig();
        } catch (Exception e) {                          // catch (IOException e) would NOT compile here
            System.out.println(e.getClass().getName() + ": " + e.getMessage());
        }
        // java.io.IOException: config.yml missing
    }
}
```

Lombok ka `@SneakyThrows` yahi karta hai, aur Kotlin mein checked exceptions hote hi nahi. Isliye kabhi kabhi checked exception wahan se nikal aata hai jahan signature mein tha hi nahi, aur tum use uske type se catch bhi nahi kar paate.

### Design kyun aisa hai, aur debate kya hai

Java designers ka idea tha: recoverable failures (file, network) ke baare mein caller ko compiler ke zariye **sochne pe majboor** karo. Effective Java ka rule: recoverable conditions ke liye checked, programming errors ke liye runtime exceptions. Practice mein problems saamne aayi:

1. **Abstraction leak**: `OrderService.place() throws SQLException` likha toh service ka har caller ab JDBC jaanta hai. Storage badla toh saare callers badlo.
2. **Versioning**: public method mein naya checked exception jodna har caller ko tod deta hai.
3. **Bure workarounds**: `catch (Exception e) {}` (nigal lo) ya har jagah `throws Exception`. Dono se maqsad hi khatam.
4. **Lambdas ke saath fit nahi hote** (neeche dedicated section hai).

C#, Kotlin aur Scala ne checked exceptions rakhe hi nahi, aur JDK ne bhi naye APIs mein unchecked chuna (`UncheckedIOException`, `java.time` ka `DateTimeException`).

**Spring ka stance: exception translation.** JDBC ka har call `SQLException` (checked) phenkta hai, aur uska asli matlab vendor-specific codes mein chhupa hota hai (MySQL duplicate key = error 1062, PostgreSQL = SQLState `23505`). `JdbcTemplate` ek `SQLExceptionTranslator` se isse **unchecked** `DataAccessException` hierarchy mein badal deta hai: `DuplicateKeyException`, `DataIntegrityViolationException`, `EmptyResultDataAccessException`, `OptimisticLockingFailureException`. `@Repository` beans aur Spring Data repositories pe JPA/Hibernate exceptions ka bhi yahi translation hota hai (`PersistenceExceptionTranslationPostProcessor`). Fayde: service layer pe `throws` ka kachra nahi; type portable aur meaningful hai, vendor ka number nahi; aur sirf jo handle karna hai wahi pakdo (`DuplicateKeyException` → HTTP 409). Hierarchy mein `TransientDataAccessException` (retry se chal sakta hai, jaise lock timeout) vs `NonTransientDataAccessException` (retry bekaar) ka split retry logic mein seedha kaam aata hai.

### Apne code mein kaunsa?

| Situation | Choice |
|---|---|
| Caller ne galat argument diya (null, negative amount) | `IllegalArgumentException`, `Objects.requireNonNull` (NPE) |
| Object galat state mein hai (shipped order ko cancel) | `IllegalStateException` ya domain ka unchecked exception |
| Business rule fail, jise handler alag tarah treat karega (insufficient balance → 422) | Custom **unchecked** exception. Spring apps mein yahi default |
| Low-level library, failure expected hai aur har caller ke paas sach mein recovery option hai | Checked theek hai (JDK ka `IOException` jaisa) |
| Operation support hi nahi karte | `UnsupportedOperationException` |

Kasauti: "Kya **har** caller is failure pe kuch alag aur meaningful kar sakta hai?" Haan toh checked consider karo. Nahi, ya sirf top-level handler kuch karega, toh unchecked.

::: interview
"Checked vs unchecked?" pe sirf "compile time vs runtime" mat bolo (dono runtime pe hi phenke jaate hain!). Bolo: "Checked exceptions `Exception` ki woh subclasses hain jo `RuntimeException` nahi hain; compiler catch-or-declare enforce karta hai, JVM nahi. Unchecked = `RuntimeException` aur `Error` ki family. Checked recoverable external failures ke liye bane the, par abstraction leak, versioning aur lambdas ki wajah se modern frameworks unchecked pasand karte hain, jaise Spring `SQLException` ko unchecked `DataAccessException` mein translate karta hai. Main business errors ke liye unchecked domain exceptions use karta hoon aur unhe `@ControllerAdvice` mein map karta hoon."
:::

## `try` / `catch` / `finally`: exact order

```java
public class FlowDemo {
    static int run(int mode) {
        try {
            System.out.print("try ");
            if (mode == 1) throw new IllegalStateException("boom");
            if (mode == 2) return 2;
            if (mode == 3) throw new UnsupportedOperationException("not caught here");
            System.out.print("try-end ");
        } catch (IllegalStateException e) {
            System.out.print("catch(" + e.getMessage() + ") ");
        } finally {
            System.out.print("finally ");
        }
        System.out.print("after ");
        return 0;
    }

    public static void main(String[] args) {
        for (int mode = 0; mode <= 3; mode++) {
            try {
                System.out.println("-> " + run(mode));
            } catch (UnsupportedOperationException e) {
                System.out.println("-> propagated: " + e.getMessage());
            }
        }
        // try try-end finally after -> 0
        // try catch(boom) finally after -> 0
        // try finally -> 2
        // try finally -> propagated: not caught here
    }
}
```

- `try` ke saath kam se kam ek `catch`, ek `finally`, ya resources (try-with-resources) chahiye.
- Exception aaya toh `catch` blocks **upar se neeche** check hote hain; **pehla** matching chalta hai, baaki skip. Koi match nahi toh exception upar propagate hota hai, par `finally` pehle chalta hai.
- `finally` har exit path pe chalta hai: normal end, caught ya uncaught exception, `return`, `break`, `continue`.

### Catch order: subclass pehle

Superclass ka `catch` pehle likha toh subclass wala kabhi chal hi nahi sakta. Java mein unreachable code compile error hai:

```java nocheck
try {
    new FileReader("app.properties");
} catch (IOException e) {
    System.out.println("io");
} catch (FileNotFoundException e) {
    // error: exception FileNotFoundException has already been caught
}
```

Fix: `FileNotFoundException` wala block upar le jao.

### Multi-catch (Java 7)

Do unrelated exceptions ka handling same ho, toh ek hi block: `catch (IOException | SQLException e)`. Rules:

- `e` **implicitly final** hai. Assign kiya toh error "multi-catch parameter e may not be assigned".
- Alternatives aapas mein subclass-related nahi ho sakte: `catch (FileNotFoundException | IOException e)` pe error "Alternatives in a multi-catch statement cannot be related by subclassing". (Superclass wala already sab pakad leta.)
- `e` ka static type sab alternatives ka common supertype hai (yahan `Exception`), toh sirf usi ke methods call kar sakte ho.

### Precise rethrow (Java 7)

`catch (Exception e) { log; throw e; }` likhne pe lagta hai method ko `throws Exception` chahiye. Nahi chahiye: agar `e` effectively final hai, compiler jaanta hai ki `try` body asal mein kaunse checked exceptions phenk sakti thi, aur rethrow ko utna hi maanta hai.

```java
import java.io.*;
import java.sql.*;

public class MultiCatch {
    static void work(int n) throws IOException, SQLException {
        if (n == 1) throw new FileNotFoundException("config.yml");
        if (n == 2) throw new SQLException("deadlock detected", "40001");
    }

    static void withLogging(int n) throws IOException, SQLException {   // not "throws Exception"
        try {
            work(n);
        } catch (Exception e) {                    // catches everything...
            System.out.println("log: " + e.getClass().getSimpleName());
            throw e;                               // ...but only IOException/SQLException (or unchecked) can reach here
        }
    }

    public static void main(String[] args) {
        for (int n = 1; n <= 2; n++) {
            try {
                work(n);
            } catch (IOException | SQLException e) {   // e is implicitly final; its static type is Exception
                System.out.println("multi-catch: " + e);
            }
        }
        try {
            withLogging(2);
        } catch (SQLException e) {
            System.out.println("rethrown, SQLState " + e.getSQLState());
        } catch (IOException e) {
            System.out.println("io: " + e.getMessage());
        }
        // multi-catch: java.io.FileNotFoundException: config.yml
        // multi-catch: java.sql.SQLException: deadlock detected
        // log: SQLException
        // rethrown, SQLState 40001
    }
}
```

`catch` ke andar `e = new IOException(...)` jaisa reassign kiya toh `e` effectively final nahi raha, precise rethrow band, aur `throw e` pe error "unreported exception Exception; must be caught or declared to be thrown".

### `finally` kab nahi chalta

- `try` ya `catch` mein `System.exit()` ya `Runtime.halt()` (exit shutdown hooks chalata hai, `finally` nahi).
- JVM crash, `kill -9`, machine band.
- `try` mein infinite loop ya deadlock: `finally` tak pahunchte hi nahi.
- Daemon thread ka `finally`, jab JVM exit ho rahi ho: JVM daemon threads ka intezaar nahi karti.

### `return` aur `finally`: teen rules

[Chapter 1](#/topic/java-01) mein basic case dekha tha. Precise rules:

1. `try`/`catch` ka `return` value **pehle evaluate hoke save** hoti hai, phir `finally` chalta hai. `finally` mein primitive variable (ya `String` reference) badla toh caller ko purani saved value milti hai. Object mutate kiya (`list.add`) toh caller ko wahi mutated object milta hai, kyunki save reference hua tha (Trap 8).
2. `finally` mein `return` likha toh wo `try` ka return **override** karta hai, aur jo exception propagate ho raha tha wo bhi **chupchaap gayab** (Trap 1). `javac -Xlint:finally` warning deta hai: "finally clause cannot complete normally".
3. `finally` khud exception phenke toh original exception **kho jaata hai**, suppressed mein bhi nahi jaata (Trap 4). `break`/`continue` bhi `finally` se bahar jump karke yahi karte hain.

::: warn
`finally` mein `return` ya `throw` kabhi nahi. Cleanup code jo khud fail ho sakta hai (connection close, lock release), use apne chhote `try`/`catch` mein lapeto, ya behtar, **try-with-resources** use karo jo original exception ko bacha ke rakhta hai.
:::

## try-with-resources

Java 7 se pehle har JDBC/IO code mein `finally { if (x != null) try { x.close(); } catch (...) {} }` ka jungle hota tha, aur close ka exception original ko dabaa deta tha. try-with-resources dono problems solve karta hai: jo bhi `AutoCloseable` hai, use `try (...)` mein declare karo, compiler close ka code khud likhega.

### `AutoCloseable` vs `Closeable`

| | `AutoCloseable` | `Closeable` |
|---|---|---|
| Package, kab aaya | `java.lang`, Java 7 | `java.io`, Java 5 (Java 7 se `AutoCloseable` extend karta hai) |
| `close()` signature | `void close() throws Exception` | `void close() throws IOException` |
| Idempotent (doosri baar close ka koi asar nahi) | Zaroori nahi, par strongly recommended | **Zaroori** |
| Examples | `java.sql.Connection`, `Stream`, `ExecutorService` (Java 19+) | `InputStream`, `Reader`, `Writer`, channels |

Tumhari class `close()` override karte waqt `throws` narrow kar sakti hai (ya hata sakti hai), aur compiler resource ke **declared type** ke `close()` se decide karta hai ki kya handle karna padega. Isliye `try (AutoCloseable r = ...)` likha toh `Exception` pakadna padega: error "unreported exception Exception; must be caught or declared to be thrown / exception thrown from implicit call to close() on resource variable 'r'".

### Close order aur suppressed exceptions

```java
public class TwrDemo {
    static class Res implements AutoCloseable {
        private final String name;

        Res(String name) {
            this.name = name;
            System.out.println("open " + name);
        }

        @Override
        public void close() {                       // narrower than AutoCloseable's "throws Exception"
            System.out.println("close " + name);
            throw new IllegalStateException("close failed: " + name);
        }
    }

    public static void main(String[] args) {
        try (Res a = new Res("A"); Res b = new Res("B")) {
            System.out.println("body");
            throw new RuntimeException("body failed");
        } catch (RuntimeException e) {               // runs AFTER both resources are closed
            System.out.println("catch: " + e.getMessage());
            for (Throwable s : e.getSuppressed()) {
                System.out.println("  suppressed: " + s.getMessage());
            }
        } finally {
            System.out.println("finally");
        }
        // open A, open B, body, close B, close A,
        // catch: body failed, suppressed: close failed: B, suppressed: close failed: A, finally
    }
}
```

Is output se paanch rules:

1. Resources declaration order mein khulte hain aur **ulte order** mein band hote hain (B pehle, phir A), kyunki baad wala resource aksar pehle wale pe depend karta hai (statement connection pe).
2. Resources `catch` aur `finally` **se pehle** band ho jaate hain. `catch` mein resource already closed hai.
3. Body ne exception phenka aur `close()` ne bhi, toh **body wala primary** rehta hai; close wale `addSuppressed()` se uske andar chale jaate hain, aur `getSuppressed()` se milte hain. `printStackTrace()` inhe `Suppressed:` label ke saath print karta hai.
4. Body successful raha par `close()` fail hua, toh close ka exception hi primary banta hai (Trap 3).
5. Koi resource initialise hote hi fail ho (B ka constructor), toh jo khul chuke the (A) wo band hote hain. `null` resource pe `close()` call hi nahi hota, NPE nahi aata.

### Java 9: existing variable as resource

Java 9 se `try (reader)` likh sakte ho, agar `reader` final ya effectively final hai. Pehle `try (BufferedReader r2 = reader)` jaisa naya variable banana padta tha.

```java
import java.io.*;

public class Twr9 {
    static String firstLine(BufferedReader reader) throws IOException {
        try (reader) {                              // Java 9: an effectively final variable as the resource
            return reader.readLine();
        }
    }

    public static void main(String[] args) throws IOException {
        BufferedReader r = new BufferedReader(new StringReader("hello\nworld"));
        System.out.println(firstLine(r));           // hello
        try {
            r.readLine();
        } catch (IOException e) {
            System.out.println(e.getMessage());     // Stream closed
        }
    }
}
```

Variable ko kahin reassign kiya toh error: "variable in used as a try-with-resources resource neither final nor effectively final" (yahan `in` variable ka naam hai).

### Andar se: compiler kya likhta hai

JLS (14.20.3.1) ek resource wale try-with-resources ko conceptually aise translate karta hai. Ye code khud chalake dekh sakte ho, output dono ka same hai:

```java
public class Desugared {
    static class Res implements AutoCloseable {
        @Override
        public void close() {
            System.out.println("close");
            throw new IllegalStateException("close failed");
        }
    }

    static void work(Res r) {
        throw new IllegalArgumentException("work failed");
    }

    // Roughly what "try (Res r = new Res()) { work(r); }" becomes
    static void manual() {
        final Res r = new Res();
        Throwable primary = null;
        try {
            work(r);
        } catch (Throwable t) {
            primary = t;
            throw t;                                // precise rethrow: only unchecked types can reach here
        } finally {
            if (r != null) {
                if (primary != null) {
                    try {
                        r.close();
                    } catch (Throwable suppressed) {
                        primary.addSuppressed(suppressed);
                    }
                } else {
                    r.close();
                }
            }
        }
    }

    public static void main(String[] args) {
        try {
            manual();
        } catch (RuntimeException e) {
            System.out.println(e.getMessage() + " + suppressed: " + e.getSuppressed()[0].getMessage());
        }
        try (Res r = new Res()) {
            work(r);
        } catch (RuntimeException e) {
            System.out.println(e.getMessage() + " + suppressed: " + e.getSuppressed()[0].getMessage());
        }
        // close / work failed + suppressed: close failed   (printed twice: both forms behave the same)
    }
}
```

Multiple resources = nested translations (isliye reverse close order). Aur `catch`/`finally` wala try-with-resources = ye poora block ek **bahar wale** `try` ke andar; isliye resources `catch` se pehle band hote hain.

### Practical gotchas

- **Wrapper constructors**: `try (var in = new ObjectInputStream(new FileInputStream(f)))` mein agar `ObjectInputStream` ka constructor fail ho (wo stream header padhta hai), toh `FileInputStream` kabhi band nahi hoga, kyunki wo resource variable tha hi nahi. Dono alag declare karo: `try (var fis = new FileInputStream(f); var in = new ObjectInputStream(fis))`.
- **`Lock` `AutoCloseable` nahi hai.** `lock.lock()` `try` ke theek pehle, `unlock()` `finally` mein: yahi pattern hai.
- **`Files.lines()`** open file handle wala stream deta hai; ise bhi try-with-resources mein rakho, warna file descriptors leak.

## Exception chaining: cause kabhi mat khoo

Layer ke boundary pe low-level exception ko apne level ke exception mein lapetna theek hai (repository ka `SQLException` → service ka `OrderLoadException`), par **cause saath bhejo**:

```java
import java.sql.*;

public class ChainDemo {
    static class OrderLoadException extends RuntimeException {
        OrderLoadException(String message, Throwable cause) { super(message, cause); }
    }

    static void findOrder(long id) throws SQLException {
        throw new SQLException("connection reset");
    }

    static void loadOrder(long id) {
        try {
            findOrder(id);
        } catch (SQLException e) {
            throw new OrderLoadException("could not load order " + id, e);   // keep the cause!
        }
    }

    public static void main(String[] args) {
        try {
            loadOrder(42);
        } catch (OrderLoadException e) {
            for (Throwable t = e; t != null; t = t.getCause()) {
                System.out.println(t);
            }
        }
        // ChainDemo$OrderLoadException: could not load order 42
        // java.sql.SQLException: connection reset

        IllegalStateException legacy = new IllegalStateException("legacy API, no cause constructor");
        legacy.initCause(new ArithmeticException("root"));
        System.out.println(legacy.getCause().getMessage());          // root
        try {
            legacy.initCause(new ArithmeticException("second"));     // the cause can be set only once
        } catch (IllegalStateException e) {
            System.out.println(e.getMessage());   // Can't overwrite cause with java.lang.ArithmeticException: second
        }
    }
}
```

- `(message, cause)` constructor best tareeka hai. `initCause()` un purane exception classes ke liye jinke paas aisa constructor nahi. Cause **sirf ek baar** set hota hai, aur constructor mein cause diya (chahe `null`) toh bhi wo "set" maana jaata hai.
- Uncaught chained exception ka stack trace aisa dikhta hai (compiled class se chalaya):

```text
Exception in thread "main" TraceDemo$OrderLoadException: could not load order 42
	at TraceDemo.service(TraceDemo.java:14)
	at TraceDemo.main(TraceDemo.java:19)
Caused by: java.lang.IllegalStateException: connection reset
	at TraceDemo.repository(TraceDemo.java:7)
	at TraceDemo.service(TraceDemo.java:12)
	... 1 more
```

`... 1 more` ka matlab: neeche ke itne frames upar wale trace jaise hi hain, dobara nahi chhape. Production mein **asli wajah aksar sabse neeche wale `Caused by:` mein hoti hai**, wahan se padhna shuru karo.

### Kabhi nigalo mat

```java nocheck
try { charge(order); } catch (Exception e) { }                         // failure silently becomes "success"
try { charge(order); } catch (Exception e) { e.printStackTrace(); }    // stderr only: no context, no alerting
try { charge(order); } catch (PaymentException e) {
    throw new RuntimeException("charge failed");                       // cause lost: the root reason is gone
}
```

Teeno production debugging ke dushman hain. Agar sach mein ignore karna hai (jaise best-effort cache eviction), toh variable ka naam `ignored` rakho aur comment mein wajah likho.

`InterruptedException` special hai: pakad ke kuch na kiya toh thread ka **interrupt status kho jaata hai** aur upar wala code (executor shutdown) kabhi jaan nahi paata. Ya toh rethrow karo, ya `Thread.currentThread().interrupt()` se flag wapas set karo. Detail [Multithreading track](#/track/mt) mein.

### Log once: ya log karo ya rethrow, dono nahi

Har layer `log.error(..., e); throw e;` kare toh ek hi failure ka stack trace logs mein teen baar, teen alerts, aur on-call engineer confuse. Rule: jo layer exception ko **handle** karti hai (recover karti hai ya response banati hai), sirf wahi log kare; beech ki layers context jod ke wrap aur rethrow karein. Spring app mein ye jagah usually `@ControllerAdvice` (ya listener/job ka top-level handler) hai. Exception object last argument mein do: `log.error("Payment failed for order {}", orderId, e)`; SLF4J aakhri `Throwable` argument ko stack trace ke saath print karta hai.

### Stack traces ki keemat

`Throwable` ka constructor `fillInStackTrace()` call karta hai, jo current thread ka stack walk karke record karta hai. Cost stack ki gehraai ke hisaab se hai, aur Spring apps mein 100+ frames normal hain (`StackTraceElement[]` objects lazily, `getStackTrace()`/print pe bante hain). Jo exceptions bahut baar banti hain aur jinka trace kisi kaam ka nahi, unke liye Java 7 ka protected constructor `(message, cause, enableSuppression, writableStackTrace)` hai:

```java
public class NoTraceDemo {
    static final class RetryableSignal extends RuntimeException {
        RetryableSignal(String message) {
            super(message, null, false, false);   // no suppression, no stack trace capture
        }
    }

    public static void main(String[] args) {
        RetryableSignal cheap = new RetryableSignal("slot busy");
        RuntimeException normal = new RuntimeException("slot busy");
        System.out.println(cheap.getStackTrace().length);       // 0
        System.out.println(normal.getStackTrace().length > 0);  // true

        cheap.addSuppressed(new RuntimeException("ignored"));   // silently ignored
        System.out.println(cheap.getSuppressed().length);       // 0
    }
}
```

Purana tareeka: `fillInStackTrace()` override karke bas `this` return karo.

::: tip
Production logs mein bare `java.lang.NullPointerException`, **bina stack trace aur bina message** ke dikhe? Ye HotSpot ki optimisation hai: hot (JIT-compiled) code mein baar baar aane wale implicit exceptions (NPE, `ArithmeticException`, `ArrayIndexOutOfBoundsException`, `ClassCastException`) ke liye JVM ek pehle se bana object phenk deta hai. Flag `OmitStackTraceInFastThrow` default on hai. Pehle ke log lines mein wahi exception pure trace ke saath dhoondo, ya `-XX:-OmitStackTraceInFastThrow` lagao.
:::

### Exceptions se control flow = smell

Loop khatam karne ke liye `ArrayIndexOutOfBoundsException` pakadna, ya "user exist karta hai?" ka jawab exception se dena: confusing, slow (object + stack trace), aur asli bugs chhupata hai (expected AIOOBE ke saath kisi asli bug wala AIOOBE bhi pakda jaayega). Normal outcomes ke liye `Optional`, boolean checks (`map.containsKey`) ya result objects lo. Pragmatic exception: `Integer.parseInt` ka `NumberFormatException` pakadna theek hai, JDK mein `tryParse` jaisa kuch nahi.

## Custom exceptions

Kab banao:

- Caller ya global handler ko is failure ko **alag** handle karna hai (alag HTTP status, retry, alert).
- Domain context saath le jaana hai: account id, error code, "retryable hai ya nahi".
- Module ka ek base type chahiye taaki callers ek hi type pe catch kar sakein (`PaymentException` aur uske subtypes).

Kab nahi: jab standard exception kaafi ho. `IllegalArgumentException`, `IllegalStateException`, `UnsupportedOperationException`, `NoSuchElementException` ka meaning har Java developer ko pata hai.

Achhe custom exception ke rules:

- Naam `...Exception` pe khatam ho aur **problem** bataye (`InsufficientBalanceException`), layer nahi (`ServiceException` bahut generic hai).
- Spring apps mein `RuntimeException` extend karo; `Exception` tab, jab sach mein har caller ko majboor karna ho. `Error` ya `Throwable` kabhi directly extend mat karo.
- Kam se kam do constructors: `(message)` aur `(message, cause)`. Fields `final`.
- Message mein ids jaisa context do, par **PII aur secrets nahi** (card number, token): messages logs aur API responses tak pahunchte hain.
- Exception class **generic nahi** ho sakti: error "a generic class may not extend java.lang.Throwable". Erasure ke baad `catch (MyEx<String>)` aur `catch (MyEx<Integer>)` mein farak hi nahi bachta.
- **`serialVersionUID`**: `Throwable` `Serializable` hai, toh har exception class serializable hai, aur `javac -Xlint:serial` warning deta hai: "serializable class MyEx has no definition of serialVersionUID". `@Serial private static final long serialVersionUID = 1L;` likh do (`@Serial` Java 14 se). Non-serializable objects (jaise JPA entity) ko field mat banao; ids aur strings rakho.

```java
import java.io.Serial;

public class CustomExceptionDemo {
    enum ErrorCode {
        ACCOUNT_NOT_FOUND(404), INSUFFICIENT_BALANCE(422), GATEWAY_TIMEOUT(504);

        final int httpStatus;

        ErrorCode(int httpStatus) { this.httpStatus = httpStatus; }
    }

    static class PaymentException extends RuntimeException {
        @Serial
        private static final long serialVersionUID = 1L;

        private final ErrorCode code;

        PaymentException(ErrorCode code, String message) {
            super(message);
            this.code = code;
        }

        PaymentException(ErrorCode code, String message, Throwable cause) {
            super(message, cause);
            this.code = code;
        }

        ErrorCode code() { return code; }
    }

    static class InsufficientBalanceException extends PaymentException {
        @Serial
        private static final long serialVersionUID = 1L;

        private final long shortByPaise;

        InsufficientBalanceException(String accountId, long shortByPaise) {
            super(ErrorCode.INSUFFICIENT_BALANCE, "account " + accountId + " is short by " + shortByPaise + " paise");
            this.shortByPaise = shortByPaise;
        }

        long shortByPaise() { return shortByPaise; }
    }

    static void debit(String accountId, long balance, long amount) {
        if (amount <= 0) throw new IllegalArgumentException("amount must be positive: " + amount);   // caller bug
        if (balance < amount) throw new InsufficientBalanceException(accountId, amount - balance);   // business rule
    }

    public static void main(String[] args) {
        try {
            debit("acc-7", 5_000, 8_000);
        } catch (InsufficientBalanceException e) {
            System.out.println(e.code() + " -> " + e.code().httpStatus + ": " + e.getMessage());
        } catch (PaymentException e) {
            System.out.println("other payment failure: " + e.code());
        }
        // INSUFFICIENT_BALANCE -> 422: account acc-7 is short by 3000 paise
    }
}
```

Error code enum mein HTTP status aur client-facing code ek jagah rehte hain, toh global handler ko har exception ke liye alag mapping nahi likhni padti.

## Overriding, constructors aur static initialisers

### Overriding ka rule

[Chapter 4](#/topic/java-04) mein dekha: overriding method **same, narrower ya koi bhi nahi** checked exception declare kar sakta hai; naya ya broader nahi. Unchecked pe koi rok nahi. Wajah Liskov: caller ne parent ka signature dekh ke sirf `IOException` handle kiya tha, child use `Exception` se surprise nahi de sakta. Interface method implement karte waqt bhi yahi rule.

### Constructors: ulta rule

- Constructor `throws` declare kar sakta hai. Exception aaya toh caller ko object milta hi nahi, par jo resources constructor ne khol liye the wo leak ho sakte hain: unhe constructor ke andar hi band karo, ya bhaari kaam static factory method mein karo.
- Subclass constructor parent constructor ke checked exceptions **pakad nahi sakta**, kyunki `super(...)` call `try` ke andar nahi rakh sakte (Java 25 ke flexible constructor bodies ke baad bhi: error "explicit constructor invocation not allowed here"). Isliye subclass constructor ko same ya **broader** exception declare karna padta hai, methods ke bilkul ulta:

```java nocheck
class Base {
    Base() throws IOException {}
}

class Child extends Base {
    Child() {}       // error: unreported exception IOException; must be caught or declared to be thrown
}
```

- Instance initializer block checked exception tabhi phenk sakta hai jab class ka **har** constructor use declare kare.

### Static initialisers: `ExceptionInInitializerError` → `NoClassDefFoundError`

Static block ka koi caller nahi jo checked exception handle kare, toh wahan checked exception allowed nahi ("unreported exception"), aur unconditional `throw` pe error "initializer must be able to complete normally". Runtime exception phir bhi aa sakta hai:

```java
public class StaticInitDemo {
    static class Config {
        static final int PORT = Integer.parseInt("80a");    // blows up during class initialisation
        static int port() { return PORT; }
    }

    public static void main(String[] args) {
        for (int attempt = 1; attempt <= 2; attempt++) {
            try {
                System.out.println(Config.port());
            } catch (Throwable t) {
                System.out.println(attempt + ": " + t);
                System.out.println("   cause: " + t.getCause());
            }
        }
        // 1: java.lang.ExceptionInInitializerError
        //    cause: java.lang.NumberFormatException: For input string: "80a"
        // 2: java.lang.NoClassDefFoundError: Could not initialize class StaticInitDemo$Config
        //    cause: java.lang.ExceptionInInitializerError: Exception java.lang.NumberFormatException:
        //           For input string: "80a" [in thread "main"]
    }
}
```

Pehli baar JVM original exception ko `ExceptionInInitializerError` mein lapet ke phenkti hai aur class ko "erroneous" mark kar deti hai. Initialisation dobara **kabhi try nahi hoti**: har agli access pe `NoClassDefFoundError: Could not initialize class ...` (JDK 25 uske cause mein original error ka summary bhi deta hai, upar output dekho).

Production lesson: logs mein "Could not initialize class X" dikhe toh class missing **nahi** hai. Pehla `ExceptionInInitializerError` dhoondo, asli wajah wahan hai (missing config, bad static field). Class sach mein classpath se gayab ho toh message alag hota hai (`NoClassDefFoundError: com/foo/X`, cause `ClassNotFoundException`). Class loading [chapter 15](#/topic/java-15) mein.

## Lambdas aur streams ke saath exceptions

`Function.apply`, `Supplier.get`, `Consumer.accept` koi checked exception declare nahi karte, toh lambda body se checked exception bahar nahi ja sakta:

```java nocheck
paths.stream().map(p -> Files.readString(p)).toList();
// error: unreported exception IOException; must be caught or declared to be thrown

paths.stream().map(Files::readString).toList();
// error: incompatible thrown types IOException in functional expression
```

Chaar raaste:

1. Lambda ke andar `try`/`catch` aur unchecked mein wrap (IO ke liye JDK ka `UncheckedIOException`).
2. Ek reusable adapter: apna `ThrowingFunction` interface jo `throws Exception` declare kare, aur ek helper jo use `Function` mein badal de.
3. Ek kharab element se poora stream fail nahi karna, toh failure ko data banao: har element ka result/`Optional` return karo, aur baad mein failures alag karo.
4. Simple `for` loop. Checked exceptions wahan naturally chalte hain, aur aksar ye sabse readable hota hai.

```java
import java.io.*;
import java.util.*;
import java.util.function.*;

public class LambdaDemo {
    @FunctionalInterface
    interface ThrowingFunction<T, R> {
        R apply(T t) throws Exception;
    }

    static <T, R> Function<T, R> unchecked(ThrowingFunction<T, R> f) {
        return t -> {
            try {
                return f.apply(t);
            } catch (RuntimeException e) {
                throw e;                                     // already unchecked: pass through
            } catch (IOException e) {
                throw new UncheckedIOException(e);           // JDK's own wrapper for IOException
            } catch (Exception e) {
                if (e instanceof InterruptedException) Thread.currentThread().interrupt();
                throw new RuntimeException(e);
            }
        };
    }

    static String load(String id) throws IOException {
        if (id.isBlank()) throw new FileNotFoundException("blank id");
        return "doc-" + id;
    }

    public static void main(String[] args) {
        // Option 1: try/catch inside the lambda
        List<String> a = List.of("1", "2").stream().map(id -> {
            try {
                return load(id);
            } catch (IOException e) {
                throw new UncheckedIOException(e);
            }
        }).toList();
        System.out.println(a);                                       // [doc-1, doc-2]

        // Option 2: a reusable adapter
        System.out.println(List.of("3").stream().map(unchecked(LambdaDemo::load)).toList());   // [doc-3]

        try {
            List.of("4", " ").stream().map(unchecked(LambdaDemo::load)).toList();
        } catch (UncheckedIOException e) {
            System.out.println("unwrapped: " + e.getCause());       // unwrapped: java.io.FileNotFoundException: blank id
        }
    }
}
```

Caller side pe asli exception `getCause()` se nikaalo. Lambdas aur functional interfaces [chapter 11](#/topic/java-11) mein, streams [chapter 12](#/topic/java-12) mein.

## `CompletableFuture`: lipte hue exceptions

Async stage mein exception aaya toh wo seedha nahi milta, wrapper ke andar milta hai:

```java
import java.util.concurrent.*;

public class CfDemo {
    public static void main(String[] args) throws InterruptedException {
        CompletableFuture<Integer> price = CompletableFuture.supplyAsync(() -> {
            throw new IllegalStateException("pricing service down");
        });

        try {
            price.join();                                    // unchecked wrapper
        } catch (CompletionException e) {
            System.out.println("join: " + e.getCause());
        }

        try {
            price.get();                                     // checked wrapper
        } catch (ExecutionException e) {
            System.out.println("get: " + e.getCause());
        }

        int safe = price.exceptionally(ex -> {
            System.out.println("exceptionally sees: " + ex.getClass().getSimpleName());
            Throwable cause = ex instanceof CompletionException ? ex.getCause() : ex;
            System.out.println("real cause: " + cause.getMessage());
            return -1;
        }).join();
        System.out.println(safe);
        // join: java.lang.IllegalStateException: pricing service down
        // get: java.lang.IllegalStateException: pricing service down
        // exceptionally sees: CompletionException
        // real cause: pricing service down
        // -1
    }
}
```

- `join()` → `CompletionException` (unchecked). `get()` → `ExecutionException` (checked), saath mein `InterruptedException` bhi. Asli exception dono mein `getCause()` mein.
- `exceptionally`/`handle`/`whenComplete` ko milne wala throwable aksar `CompletionException` mein lipta hota hai (jaise upar). Par khud `completeExceptionally(ex)` karke usi future pe `exceptionally` lagaya toh raw `ex` milta hai. Isliye unwrap helper rakho.
- Related trap: `ExecutorService.submit()` ka exception `Future` mein band rehta hai; kisi ne `get()` nahi kiya toh **chupchaap gayab**. `execute()` wala exception thread ke uncaught exception handler tak jaata hai.

Poori detail [CompletableFuture chapter](#/topic/mt-08) aur [executors chapter](#/topic/mt-06) mein.

## Spring connection

### `@Transactional` checked exceptions pe rollback nahi karta

Spring ka default rule: transaction **`RuntimeException` aur `Error`** pe rollback hota hai, **checked exceptions pe nahi** (EJB ki purani convention se aaya: checked = business outcome jise caller handle karega).

```java nocheck
@Service
public class PaymentService {
    @Transactional                                     // rollback only on RuntimeException / Error
    public void pay(Order order) throws InvoiceException {
        orderRepository.save(order.markPaid());
        invoiceClient.send(order);                     // throws InvoiceException (checked) -> transaction COMMITS!
    }

    @Transactional(rollbackFor = Exception.class)      // now checked exceptions roll back too
    public void paySafely(Order order) throws InvoiceException {
        orderRepository.save(order.markPaid());
        invoiceClient.send(order);
    }
}
```

Do aur traps isi se jude hain:

- Exception method ke andar pakad ke nigal liya, toh proxy tak pahuncha hi nahi, aur transaction commit ho gaya.
- Inner `@Transactional` (propagation `REQUIRED`) method se `RuntimeException` nikla aur outer method ne pakad liya: shared transaction pehle hi rollback-only mark ho chuka hai, toh outer ke commit pe `UnexpectedRollbackException` aata hai.

Propagation, isolation aur rollback rules [@Transactional chapter](#/topic/spring-09) mein; poora [Spring Boot track](#/track/spring) alag hai.

### `@ControllerAdvice`: exceptions ko HTTP responses mein badlo

Business code bas meaningful exception phenke; HTTP status aur response body ka mapping ek central jagah ho:

```java nocheck
@RestControllerAdvice
public class ApiExceptionHandler {
    private static final Logger log = LoggerFactory.getLogger(ApiExceptionHandler.class);

    @ExceptionHandler(InsufficientBalanceException.class)
    public ProblemDetail insufficient(InsufficientBalanceException e) {
        ProblemDetail pd = ProblemDetail.forStatusAndDetail(HttpStatus.UNPROCESSABLE_ENTITY, e.getMessage());
        pd.setProperty("code", e.code().name());
        return pd;                                      // expected business outcome: no stack trace in logs
    }

    @ExceptionHandler(Exception.class)
    public ProblemDetail unexpected(Exception e) {
        log.error("Unhandled exception", e);           // the ONE place this failure is logged
        return ProblemDetail.forStatusAndDetail(HttpStatus.INTERNAL_SERVER_ERROR, "Something went wrong");
    }
}
```

`ProblemDetail` (Spring 6+) standard "Problem Details" JSON format (RFC 9457, pehle RFC 7807) deta hai. Sabse specific `@ExceptionHandler` jeetta hai, aur unknown errors pe client ko generic message milta hai, internals (SQL, stack trace) nahi. Validation errors aur poora flow [@ControllerAdvice chapter](#/topic/spring-07) mein.

## Interview traps: "ye kya print karega?"

Pehle khud socho, phir answer padho.

### Trap 1: `finally` mein `return`

```java
public class ETrap1 {
    @SuppressWarnings("finally")
    static int parse(String s) {
        try {
            return Integer.parseInt(s);
        } finally {
            return -1;
        }
    }

    public static void main(String[] args) {
        System.out.println(parse("42"));
        System.out.println(parse("abc"));
        System.out.println("done");
    }
}
```

**Answer: `-1`, `-1`, `done`.** Pehli call mein `42` save hua, par `finally` ke `return -1` ne use override kar diya. Doosri call mein `NumberFormatException` propagate ho raha tha, `finally` ke `return` ne use **nigal liya**: koi exception nahi, bas `-1`. Isiliye `javac -Xlint:finally` warning deta hai.

### Trap 2: kya ye compile hoga?

```java nocheck
import java.io.*;

public class ETrap2 {
    static void load() {
        try {
            new FileReader("app.properties");
        } catch (IOException e) {
            System.out.println("io");
        } catch (FileNotFoundException e) {
            System.out.println("missing");
        }
    }
}
```

**Answer: nahi. "exception FileNotFoundException has already been caught".** `FileNotFoundException` `IOException` ki subclass hai, toh pehla block hi use pakad leta; doosra unreachable hai. Order ulta karo: specific pehle, general baad mein.

### Trap 3: body theek, `close()` fail

```java
public class ETrap3 {
    static class Conn implements AutoCloseable {
        private final String name;

        Conn(String name) {
            this.name = name;
            System.out.println("open " + name);
        }

        @Override
        public void close() {
            System.out.println("close " + name);
            throw new IllegalStateException("close " + name + " failed");
        }
    }

    public static void main(String[] args) {
        try (Conn a = new Conn("a"); Conn b = new Conn("b")) {
            System.out.println("body ok");
        } catch (IllegalStateException e) {
            System.out.println("caught: " + e.getMessage());
            System.out.println("suppressed: " + e.getSuppressed()[0].getMessage());
        }
    }
}
```

**Answer: `open a`, `open b`, `body ok`, `close b`, `close a`, `caught: close b failed`, `suppressed: close a failed`.** Close reverse order mein. Body ne kuch nahi phenka, toh **pehla fail hone wala close (`b`) primary** bana, aur `a` ka close exception uske andar suppressed. Pehla close fail hone ke baad bhi baaki resources band kiye jaate hain.

### Trap 4: `finally` ka exception original ko kha gaya

```java
public class ETrap4 {
    static void releaseLock() {
        throw new IllegalStateException("lock not held");
    }

    static void transfer() {
        try {
            throw new IllegalStateException("debit failed");
        } finally {
            releaseLock();                     // cleanup code that itself fails
        }
    }

    public static void main(String[] args) {
        try {
            transfer();
        } catch (RuntimeException e) {
            System.out.println(e.getMessage() + ", suppressed=" + e.getSuppressed().length);
        }
    }
}
```

**Answer: `lock not held, suppressed=0`.** Asli problem ("debit failed") poori tarah gayab, logs mein sirf cleanup ka error dikhega. Plain `finally` koi suppression nahi karta; ye sirf try-with-resources ka feature hai. Fix: cleanup ko apne `try`/`catch` mein lapeto, ya resource ko `AutoCloseable` banake try-with-resources use karo.

### Trap 5: helpful NPE message

```java
public class ETrap5 {
    record Wallet(Long balance) {}
    record User(String name, Wallet wallet) {}

    static User user = new User("ravi", new Wallet(null));

    public static void main(String[] args) {
        try {
            long paise = user.wallet().balance();
            System.out.println(paise);
        } catch (NullPointerException e) {
            System.out.println(e.getMessage());
        }
    }
}
```

**Answer:** `Cannot invoke "java.lang.Long.longValue()" because the return value of "ETrap5$Wallet.balance()" is null`. Do baatein: (1) `Long` → `long` **auto-unboxing** chupke se `longValue()` call karta hai, wahi NPE ka source hai. (2) **Helpful NullPointerExceptions** (JEP 358) Java 14 mein aaye aur Java 15 se default on hain: message batata hai kaunsa expression null tha. Local variable ka naam tabhi dikhta hai jab class debug info (`javac -g`) ke saath compile hui ho, warna `"<local2>"` jaisa placeholder. Aur JIT ke fast-throw wale NPE mein message hota hi nahi.

### Trap 6: kaunsi method compile nahi hogi?

```java nocheck
public class ETrap6 {
    static void a() { try { System.out.println("a"); } catch (InterruptedException e) {} }
    static void b() { try { System.out.println("b"); } catch (Exception e) {} }
    static void c() { try { System.out.println("c"); } catch (IllegalStateException e) {} }
    static void d() { try { System.out.println("d"); } catch (Throwable t) {} }
}
```

**Answer: sirf `a()`. "exception InterruptedException is never thrown in body of corresponding try statement".** `InterruptedException` checked hai aur `println` use phenk nahi sakta. `Exception` aur `Throwable` mein unchecked bhi shaamil hain, toh compiler allow karta hai. `IllegalStateException` unchecked hai, uspe ye check lagta hi nahi.

### Trap 7: `catch (Exception e)` aur `throws IOException`

```java
import java.io.*;

public class ETrap7 {
    static void save() throws IOException {
        try {
            throw new FileNotFoundException("orders.csv");
        } catch (Exception e) {
            System.out.println("logging " + e.getMessage());
            throw e;
        }
    }

    public static void main(String[] args) {
        try {
            save();
        } catch (IOException e) {
            System.out.println("caught " + e.getClass().getSimpleName());
        }
    }
}
```

**Answer: compile hota hai. Output `logging orders.csv`, phir `caught FileNotFoundException`.** Java 7 ka **precise rethrow**: `e` effectively final hai, aur `try` body sirf `FileNotFoundException` (checked) phenk sakti thi, toh `throw e` ko compiler `IOException` ke andar maanta hai. Runtime type bhi wahi rehta hai. `catch` mein `e` ko reassign karte hi ye compile error ban jaata.

### Trap 8: `catch` ka return aur `finally` ka change

```java
public class ETrap8 {
    static int count = 0;

    static int compute() {
        try {
            count++;
            throw new RuntimeException("fail");
        } catch (RuntimeException e) {
            count += 10;
            return count;
        } finally {
            count += 100;
        }
    }

    public static void main(String[] args) {
        System.out.println(compute() + " " + count);
    }
}
```

**Answer: `11 111`.** `catch` ka `return count` us waqt ki value (11) save kar leta hai, phir `finally` chalta hai aur field ko 111 kar deta hai. Caller ko saved 11 milta hai. `compute()` pehle evaluate hota hai (left to right), phir `count` padha jaata hai jo ab 111 hai.

::: card
@q Checked aur unchecked exceptions mein kya farak hai?
@a Checked = `Exception` ki woh subclasses jo `RuntimeException` nahi hain (`IOException`, `SQLException`); compiler "catch or declare" enforce karta hai. Unchecked = `RuntimeException` aur `Error` ki family; koi compile-time requirement nahi. Ye sirf compiler ka rule hai, JVM check nahi karti; dono runtime pe hi phenke jaate hain. Checked recoverable external failures ke liye, unchecked programming errors ke liye bane the.
:::

::: card
@q Error aur Exception mein kya farak hai? OutOfMemoryError pakadna chahiye?
@a `Error` JVM/environment ki serious problem hai (OOM, StackOverflow, LinkageError) jisse app recover nahi kar sakti; `Exception` application-level failures hain. OOM pakadna aam taur pe bekaar hai: memory nahi hai, dusre threads adhoore state mein hain. Heap dump (`-XX:+HeapDumpOnOutOfMemoryError`) lo aur process ko marne do (`-XX:+ExitOnOutOfMemoryError`) taaki orchestrator fresh instance laaye.
:::

::: card
@q Spring checked exceptions ki jagah unchecked kyun use karta hai?
@a Checked exceptions abstraction leak karte hain (service ke signature mein `SQLException`), versioning todte hain, swallow/`throws Exception` jaise workarounds laate hain aur lambdas mein fit nahi hote. Spring `SQLException` ko `SQLExceptionTranslator` se unchecked `DataAccessException` hierarchy mein translate karta hai (`DuplicateKeyException`, `OptimisticLockingFailureException`): vendor-independent, meaningful types, aur sirf jo handle karna ho wahi pakdo.
:::

::: card
@q finally block kab nahi chalta?
@a `System.exit()`/`Runtime.halt()`, JVM crash ya `kill -9`, `try` mein infinite loop ya deadlock (finally tak pahunchte hi nahi), aur daemon threads jab JVM exit ho rahi ho. Baaki har exit path pe chalta hai: normal, exception, `return`, `break`, `continue`.
:::

::: card
@q finally mein return likhne se kya hota hai?
@a Wo `try`/`catch` ke return ko override karta hai, aur jo exception propagate ho raha tha use bhi chupchaap nigal leta hai, caller ko kabhi pata nahi chalta. `finally` mein `throw` bhi original exception ko replace kar deta hai. `javac -Xlint:finally` warning deta hai "finally clause cannot complete normally". Kabhi mat likho.
:::

::: card
@q try mein return x; aur finally mein x badla, toh caller ko kya milta hai?
@a Return value `finally` se pehle evaluate hoke save hoti hai. Primitive ya reassigned reference badla toh caller ko purani saved value milti hai. Agar object mutate kiya (`list.add`, `sb.append`) toh caller ko wahi mutated object milta hai, kyunki save reference hua tha, object nahi.
:::

::: card
@q Multi-catch ke rules kya hain?
@a Java 7: `catch (A | B e)`. Parameter implicitly final hai (assign karo toh compile error). Alternatives aapas mein subclass-related nahi ho sakte ("Alternatives in a multi-catch statement cannot be related by subclassing"). `e` ka static type alternatives ka common supertype hota hai. Bytecode mein ek hi handler banta hai.
:::

::: card
@q Catch blocks ka order kyun matter karta hai?
@a Catch upar se neeche check hote hain aur pehla match jeetta hai. Superclass ka catch pehle likha toh subclass wala unreachable ho jaata hai, aur Java mein ye compile error hai: "exception FileNotFoundException has already been caught". Isliye specific pehle, general baad mein.
:::

::: card
@q Precise rethrow kya hai?
@a Java 7 feature: `catch (Exception e) { log; throw e; }` mein agar `e` effectively final hai, toh compiler `throw e` ko sirf un checked exceptions ka maanta hai jo `try` body sach mein phenk sakti thi. Isliye method `throws Exception` ki jagah `throws IOException, SQLException` declare kar sakta hai. `e` reassign kiya toh ye feature band.
:::

::: card
@q try-with-resources mein resources kis order mein band hote hain, aur kab?
@a Declaration ke ulte order mein (aakhri pehle), kyunki baad wala aksar pehle wale pe depend karta hai. Aur `catch`/`finally` se pehle, kyunki compiler resource wale try ko ek bahar wale try ke andar lapet deta hai. Init mein koi resource fail ho toh pehle khul chuke resources band hote hain; `null` resource skip hota hai.
:::

::: card
@q Suppressed exceptions kya hain?
@a try-with-resources mein body ne exception phenka aur `close()` ne bhi, toh body wala primary rehta hai aur close wale `addSuppressed()` se uske andar jud jaate hain; `getSuppressed()` se milte hain aur stack trace mein `Suppressed:` ke saath print hote hain. Pre-Java-7 try/finally mein close ka exception original ko kha jaata tha. Body successful ho aur close fail ho, toh close wala hi primary hota hai.
:::

::: card
@q AutoCloseable aur Closeable mein kya farak hai?
@a `AutoCloseable` (java.lang, Java 7): `close() throws Exception`, idempotent hona zaroori nahi par recommended. `Closeable` (java.io, Java 5, ab `AutoCloseable` extend karta hai): `close() throws IOException`, idempotent hona zaroori. Dono try-with-resources mein chalte hain; compiler declared type ke `close()` ke `throws` se decide karta hai ki kya handle karna padega.
:::

::: card
@q Exception chaining kya hai aur kyun zaroori hai?
@a Low-level exception ko higher-level exception mein wrap karte waqt original ko cause ke roop mein bhejna: `new OrderLoadException("...", e)` ya purani classes ke liye `initCause()` (sirf ek baar). Stack trace mein `Caused by:` dikhta hai, aur asli root cause aksar sabse neeche wala hota hai. Cause chhoda toh root reason hamesha ke liye gaya.
:::

::: card
@q "Log or rethrow, not both" ka kya matlab hai?
@a Har layer log karke rethrow kare toh ek failure ke stack traces logs mein kai baar, duplicate alerts aur confusion. Sirf wo layer log kare jo exception ko handle karti hai (recover ya response banati hai), usually `@ControllerAdvice` ya job ka top-level handler. Beech ki layers context jod ke wrap aur rethrow karein. `InterruptedException` pakdo toh interrupt flag restore karo.
:::

::: card
@q Exceptions mehenge kyun hote hain aur kya kar sakte ho?
@a Constructor `fillInStackTrace()` call karta hai jo poora stack walk karta hai; cost stack depth ke saath badhti hai. Bahut baar banne wale control-flow exceptions ke liye `super(msg, cause, false, false)` (no suppression, no writable stack trace) ya `fillInStackTrace()` override. Par asli fix: normal outcomes ke liye exceptions use hi mat karo (`Optional`, boolean check, result object). HotSpot hot code ke repeated implicit exceptions ko bina trace/message ke phenkta hai (`OmitStackTraceInFastThrow`).
:::

::: card
@q Custom exception kab banana chahiye, aur kaise?
@a Jab caller ya global handler ko failure alag handle karna ho, ya domain context (id, error code) le jaana ho. Standard exceptions (`IllegalArgumentException`, `IllegalStateException`) kaafi hon toh naya mat banao. Naam `...Exception` pe khatam, problem bataye; Spring apps mein `RuntimeException` extend; `(message)` aur `(message, cause)` constructors; fields final; message mein PII nahi; `serialVersionUID` do. Exception class generic nahi ho sakti.
:::

::: card
@q ExceptionInInitializerError aur "NoClassDefFoundError: Could not initialize class" ka kya connection hai?
@a Static initialiser mein runtime exception aaya toh pehli access pe `ExceptionInInitializerError` (cause = original). Class erroneous mark ho jaati hai aur dobara initialise nahi hoti, toh har agli access pe `NoClassDefFoundError: Could not initialize class X`. Logs mein ye dikhe toh class missing nahi hai, pehla EIIE dhoondo. Static block checked exception phenk hi nahi sakta.
:::

::: card
@q Lambda ke andar checked exception kaise handle karte ho?
@a `Function`, `Supplier`, `Consumer` checked exceptions declare nahi karte, toh compile error aata hai. Options: lambda ke andar try/catch karke `UncheckedIOException`/custom unchecked mein wrap karo, `ThrowingFunction` jaisa apna interface aur `unchecked()` adapter banao, failures ko result object ki tarah collect karo, ya simple for loop likho. Caller side pe `getCause()` se unwrap.
:::

::: card
@q CompletableFuture mein exception kaise milta hai?
@a `join()` `CompletionException` (unchecked) phenkta hai, `get()` `ExecutionException` (checked) + `InterruptedException`; asli exception `getCause()` mein. `exceptionally`/`handle` ko bhi aksar `CompletionException` mein lipta throwable milta hai, toh unwrap karo. Aur `ExecutorService.submit()` ka exception `Future` mein band rehta hai, `get()` na karo toh chupchaap gayab.
:::

::: card
@q @Transactional kin exceptions pe rollback karta hai?
@a Default: sirf `RuntimeException` aur `Error` pe. Checked exception pe transaction **commit** hota hai. Checked pe bhi rollback chahiye toh `@Transactional(rollbackFor = Exception.class)`. Exception method ke andar nigal liya toh rollback nahi hoga, aur inner `REQUIRED` method ka exception pakad liya toh outer commit pe `UnexpectedRollbackException`.
:::

::: quiz
@q Inme se kaunsa **checked** exception hai?
@options
- `NumberFormatException`
- `InterruptedException`
- `ConcurrentModificationException`
- `StackOverflowError`
@answer 2
@explain `InterruptedException` seedha `Exception` extend karta hai, toh checked hai. `NumberFormatException` (`IllegalArgumentException` ke through) aur `ConcurrentModificationException` `RuntimeException` ki family hain, aur `StackOverflowError` ek `Error` hai: teeno unchecked.
:::

::: quiz
@q Ye kya print karega?
```java
public class Q2 {
    @SuppressWarnings("finally")
    static int f() {
        try {
            throw new IllegalStateException("x");
        } finally {
            return 7;
        }
    }

    public static void main(String[] args) {
        System.out.println(f());
    }
}
```
@options
- Stack trace with IllegalStateException
- 7
- Compile error: missing return
- 7, phir IllegalStateException
@answer 2
@explain `finally` ka `return` propagate ho rahe exception ko nigal leta hai aur method normally `7` return karta hai. Isiliye `finally` mein `return` kabhi nahi likhna chahiye.
:::

::: quiz
@q `try (A a = new A(); B b = new B()) { throw new RuntimeException("body"); }` mein dono `close()` bhi exception phenkte hain. Caller ko kya milega?
@options
- B ke close ka exception, baaki lost
- A ke close ka exception, baaki lost
- "body" wala exception, jisme B aur A ke close exceptions suppressed hain (isi order mein)
- "body" wala exception, close exceptions discard
@answer 3
@explain Body ka exception primary rehta hai. Close reverse order mein hote hain (pehle B, phir A), aur dono ke exceptions `addSuppressed()` se primary mein isi order mein judte hain; `getSuppressed()` se dono milte hain.
:::

::: quiz
@q Ye code compile hoga?
```java nocheck
try {
    new java.io.FileReader("a.txt");
} catch (java.io.IOException e) {
} catch (java.io.FileNotFoundException e) {
}
```
@options
- Haan, pehla matching catch chalega
- Haan, par warning aayegi
- Nahi: "exception FileNotFoundException has already been caught"
- Nahi: "unreported exception IOException"
@answer 3
@explain `FileNotFoundException` `IOException` ki subclass hai, toh `IOException` wala block pehle hi use pakad leta. Doosra block unreachable hai, aur Java mein ye compile error hai. Specific catch pehle likho.
:::

::: quiz
@q Spring `@Transactional` method (default settings) ek **checked** exception phenk ke bahar nikalta hai. Kya hoga?
@options
- Transaction rollback hoga
- Transaction commit hoga
- Spring exception ko `UnexpectedRollbackException` mein badal dega
- Startup pe hi error aayega
@answer 2
@explain Default rollback rule sirf `RuntimeException` aur `Error` ke liye hai. Checked exception pe transaction commit hota hai. Rollback chahiye toh `rollbackFor = Exception.class` lagao ya unchecked exception use karo.
:::

::: quiz
@q Static initialiser mein `NumberFormatException` aaya. Us class ko **doosri baar** access karne pe kya milega?
@options
- Dobara `ExceptionInInitializerError`
- `NumberFormatException`
- `NoClassDefFoundError: Could not initialize class ...`
- `ClassNotFoundException`
@answer 3
@explain Pehli baar `ExceptionInInitializerError` aata hai aur class erroneous mark ho jaati hai. Initialisation dobara try nahi hoti, toh har agli access pe `NoClassDefFoundError: Could not initialize class ...`. Asli wajah pehle EIIE ke cause mein hai.
:::

::: quiz
@q Multi-catch `catch (IOException | SQLException e)` ke baare mein kya sahi hai?
@options
- `e` ko catch block mein reassign kar sakte ho
- `catch (FileNotFoundException | IOException e)` bhi valid hai
- `e` implicitly final hai, aur alternatives subclass-related nahi ho sakte
- `e` ka type `Throwable` hota hai
@answer 3
@explain Multi-catch parameter implicitly final hai ("multi-catch parameter e may not be assigned"). Related alternatives compile error dete hain. `e` ka static type alternatives ka common supertype hai, yahan `Exception`.
:::

::: quiz
@q `CompletableFuture.supplyAsync(...)` ka supplier `IllegalStateException` phenkta hai. `future.join()` kya phenkega?
@options
- `IllegalStateException` directly
- `ExecutionException` jiska cause `IllegalStateException` hai
- `CompletionException` jiska cause `IllegalStateException` hai
- Kuch nahi, `null` return karega
@answer 3
@explain `join()` unchecked `CompletionException` phenkta hai aur `get()` checked `ExecutionException`; dono mein asli exception `getCause()` mein hota hai.
:::

::: quiz
@q Ek exception class jo bahut baar control-flow ke liye banti hai, uski stack trace cost kaise hataoge?
@options
- `serialVersionUID` hata ke
- `super(message, null, false, false)` wala protected constructor use karke
- Exception ko `Error` extend karwa ke
- `printStackTrace()` call na karke
@answer 2
@explain Java 7 ka `Throwable(String, Throwable, boolean enableSuppression, boolean writableStackTrace)` constructor `writableStackTrace = false` pe stack walk skip karta hai. Cost constructor ke `fillInStackTrace()` mein hai, print mein nahi. Behtar ye hai ki normal flow ke liye exceptions use hi na karo.
:::
